/* Sentinel Hub (Copernicus Data Space) OGC client for the alteration map.

   - The key (instance ID) is the one the other apps use: localStorage 'iid'.
     It is only ever kept in the browser, never in the repository.
   - GetCapabilities finds the L2A, L1C and DEM layers of the instance.
   - fetchMap() retries 429/5xx (Retry-After respected, one shared pause for
     every caller) and turns other failures into Mongolian messages.
   - sampleIndex() reads real index values back (packed PNG, see
     evalscript.js), giving automatic stretch and mask statistics.
   - harmonizeCheck() looks at the darkest B02 values to tell whether the
     2022 processing-baseline offset has been removed. */
(function(root){
  'use strict';

  var EV = (typeof module !== 'undefined' && module.exports) ? require('./evalscript.js') : root.AM_EVAL;
  var OGC = 'https://sh.dataspace.copernicus.eu/ogc/wms/';
  var MAX_M_PER_PX = 190;        // the service refuses coarser than 200 m/px
  var MAX_PARALLEL = 4;

  function lsGet(k){ try{ return root.localStorage ? (root.localStorage.getItem(k) || '') : ''; }catch(e){ return ''; } }
  function lsSet(k, v){ try{ if(root.localStorage) root.localStorage.setItem(k, v); }catch(e){} }
  function getKey(){ return lsGet('iid').trim(); }
  function setKey(v){ lsSet('iid', String(v || '').trim()); }
  function validKeyShape(v){ return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(v || '').trim()); }

  // ---------- errors ----------
  function ShError(kind, message, status, detail){
    var e = new Error(message);
    e.name = 'ShError'; e.kind = kind; e.status = status || 0; e.detail = detail || '';
    return e;
  }
  function xmlText(t){
    return String(t || '').replace(/<!\[CDATA\[|\]\]>/g, ' ').replace(/<[^>]+>/g, ' ')
      .replace(/&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
      .replace(/\s+/g, ' ').trim();
  }
  // HTTP status + response text → ShError with a message a user can act on.
  function explain(status, text){
    var t = xmlText(text), low = t.toLowerCase();
    if(/processing unit|quota|exceeded|insufficient/.test(low))
      return ShError('quota', 'Sentinel Hub-ийн боловсруулалтын нэгж (PU) эсвэл хүсэлтийн хязгаар дууссан. Дараа дахин оролдох эсвэл бүсээ жижигрүүлнэ үү.', status, t);
    if(status === 401 || status === 403 || /instance|unauthori[sz]ed|forbidden/.test(low) && status >= 400 && status < 500 && !/layer/.test(low))
      return ShError('auth', 'Түлхүүр (Instance ID) буруу эсвэл энэ хаягаас хандах эрхгүй байна. Тохиргооноос түлхүүрээ шалгана уу.', status, t);
    if(status === 429)
      return ShError('rate', 'Сервер хүсэлтийг түр хязгаарлаж байна (429). Хэдэн секунд хүлээгээд дахин оролдоно уу.', status, t);
    if(/scl/.test(low) && /band|unknown|not/.test(low))
      return ShError('noscl', 'Сонгосон давхарга SCL зурвасгүй (L1C байх магадлалтай). Үүлийг CLM-ээр масклана.', status, t);
    if(/resolution|meters per pixel|too large/.test(low))
      return ShError('resolution', 'Хүссэн нарийвчлал хэт бүдүүн байна. Газрын зургийг томруулна уу.', status, t);
    if(/layer/.test(low) && /not|unknown|exist/.test(low))
      return ShError('layer', 'Давхарга олдсонгүй. Тохиргооноос давхаргаа дахин сонгоно уу.', status, t);
    if(/evalscript|script/.test(low))
      return ShError('script', 'Evalscript алдаатай байна: ' + t.slice(0, 200), status, t);
    if(status >= 500)
      return ShError('server', 'Sentinel Hub сервер алдаа өглөө (' + status + '). Дараа дахин оролдоно уу.', status, t);
    return ShError('http', 'Sentinel Hub хүсэлт амжилтгүй (' + status + '): ' + (t || '(хариу хоосон)').slice(0, 200), status, t);
  }

  // ---------- capabilities ----------
  // Only names that belong directly to a <Layer> (not the <Style> names).
  function parseCapabilities(xml){
    var re = /<Layer\b[^>]*>\s*<Name>([^<]*)<\/Name>(?:\s*<Title>([^<]*)<\/Title>)?(?:\s*<Abstract>([\s\S]*?)<\/Abstract>)?/g, m, layers = [];
    while((m = re.exec(xml))){
      var name = xmlText(m[1]);
      if(name && !layers.some(function(l){ return l.name === name; })) layers.push({ name:name, title:xmlText(m[2] || ''), abstract:xmlText(m[3] || '') });
    }
    function find(re2){ return layers.filter(function(l){ return re2.test(l.name) || re2.test(l.title) || re2.test(l.abstract); }); }
    var l2a = find(/L2A/i), l1c = find(/L1C/i).filter(function(l){ return l2a.indexOf(l) < 0; });
    var dem = find(/\bDEM\b|DEM[_ ]|HILLSHADE|TERRAIN|ELEVATION|COPERNICUS[_ ]?(30|90)/i);
    return { layers:layers, l2a:l2a, l1c:l1c, dem:dem };
  }
  // The layer the evalscripts run on: L2A preferred (it has SCL), else L1C.
  function pickLayer(caps, wanted){
    var all = caps.layers;
    if(wanted && all.some(function(l){ return l.name === wanted; })) return wanted;
    return (caps.l2a[0] || caps.l1c[0] || all[0] || {}).name || '';
  }
  function isL1C(caps, name){ return caps.l1c.some(function(l){ return l.name === name; }); }

  async function capabilities(iid, fetchFn){
    fetchFn = fetchFn || root.fetch.bind(root);
    var r;
    try{ r = await fetchFn(OGC + encodeURIComponent(iid) + '?SERVICE=WMS&REQUEST=GetCapabilities'); }
    catch(e){ throw ShError('network', 'Sentinel Hub-тэй холбогдож чадсангүй. Интернэт холболтоо шалгана уу.', 0, String(e && e.message)); }
    var text = await r.text();
    if(!r.ok) throw explain(r.status, text);
    var caps = parseCapabilities(text);
    if(!caps.layers.length) throw ShError('nolayers', 'Энэ түлхүүрт давхарга алга. Sentinel Hub Dashboard-оос Sentinel-2 L2A давхарга нэмнэ үү.', 0, '');
    return caps;
  }

  // ---------- GetMap with retry ----------
  var coolUntil = 0, active = 0, queue = [];
  function slot(){ return new Promise(function(res){ if(active < MAX_PARALLEL){ active++; res(); } else queue.push(res); }); }
  function release(){ var n = queue.shift(); if(n) n(); else active--; }
  function sleep(ms, signal){
    return new Promise(function(res, rej){
      var t = setTimeout(res, ms);
      if(signal) signal.addEventListener('abort', function(){ clearTimeout(t); rej(ShError('abort', 'Цуцлагдсан')); }, { once:true });
    });
  }
  // Base64 of the evalscript. Scripts are ASCII (tested), the fallback keeps UTF-8 safe anyway.
  function b64(s){ try{ return btoa(s); }catch(e){ return btoa(unescape(encodeURIComponent(s))); } }

  function mapParams(p){
    var q = {
      SERVICE:'WMS', VERSION:'1.1.1', REQUEST:'GetMap', LAYERS:p.layer, STYLES:'',
      SRS:p.srs || 'EPSG:4326', BBOX:p.bbox.join(','), WIDTH:p.width, HEIGHT:p.height,
      FORMAT:'image/png', TRANSPARENT:'true', SHOWLOGO:'false',
      TIME:p.time, MAXCC:p.maxcc != null ? p.maxcc : 10, EVALSCRIPT:b64(p.evalscript)
    };
    if(p.priority) q.PRIORITY = p.priority;
    if(p.geometry) q.GEOMETRY = p.geometry; // WKT in the request SRS: output outside it is transparent
    return q;
  }
  function mapUrl(iid, p){ return OGC + encodeURIComponent(iid) + '?' + new URLSearchParams(mapParams(p)).toString(); }

  async function fetchMap(iid, p, opt){
    opt = opt || {};
    var fetchFn = opt.fetch || root.fetch.bind(root), url = mapUrl(iid, p), r, tries = opt.tries || 6;
    await slot();
    try{
      for(var k = 0; k < tries; k++){
        var wait = coolUntil - Date.now();
        if(wait > 0) await sleep(wait, opt.signal);
        try{ r = await fetchFn(url, { signal:opt.signal }); }
        catch(e){
          if(e && e.name === 'AbortError') throw ShError('abort', 'Цуцлагдсан');
          if(k === tries - 1) throw ShError('network', 'Sentinel Hub-тэй холбогдож чадсангүй. Интернэт холболтоо шалгана уу.', 0, String(e && e.message));
          await sleep(1500 * (k + 1), opt.signal); continue;
        }
        if(r.ok || (r.status < 500 && r.status !== 429) || k === tries - 1) break;
        var ra = +r.headers.get('Retry-After'), d = ra > 0 ? ra * 1000 : Math.min(30000, 2000 * Math.pow(2, k));
        coolUntil = Math.max(coolUntil, Date.now() + d);
        if(opt.onRetry) opt.onRetry(r.status, d);
      }
      if(!r.ok) throw explain(r.status, await r.text());
      var type = (r.headers.get('Content-Type') || '').toLowerCase();
      // The service sends XML/JSON errors with status 200 now and then.
      if(type && !/image/.test(type)) throw explain(400, await r.text());
      return await r.blob();
    } finally { release(); }
  }

  // ---------- exact PNG reading ----------
  // The browser canvas may colour-manage or premultiply, so the packed sample
  // values are read straight from the PNG: 8-bit RGB / RGBA, not interlaced.
  async function inflate(bytes){
    var ds = new DecompressionStream('deflate');
    var out = new Response(new Blob([bytes]).stream().pipeThrough(ds));
    return new Uint8Array(await out.arrayBuffer());
  }
  async function decodePNG(buf){
    var b = new Uint8Array(buf), dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    var sig = [137,80,78,71,13,10,26,10];
    for(var i = 0; i < 8; i++) if(b[i] !== sig[i]) throw new Error('not a PNG');
    var pos = 8, w = 0, h = 0, depth = 0, ctype = 0, inter = 0, idat = [], idatLen = 0;
    while(pos < b.length){
      var len = dv.getUint32(pos), type = String.fromCharCode(b[pos+4], b[pos+5], b[pos+6], b[pos+7]), data = b.subarray(pos + 8, pos + 8 + len);
      if(type === 'IHDR'){ w = dv.getUint32(pos + 8); h = dv.getUint32(pos + 12); depth = b[pos+16]; ctype = b[pos+17]; inter = b[pos+20]; }
      else if(type === 'IDAT'){ idat.push(data); idatLen += len; }
      else if(type === 'IEND') break;
      pos += 12 + len;
    }
    if(depth !== 8 || (ctype !== 6 && ctype !== 2) || inter) throw new Error('unsupported PNG ' + depth + '/' + ctype + '/' + inter);
    var all = new Uint8Array(idatLen), o = 0;
    idat.forEach(function(c){ all.set(c, o); o += c.length; });
    var raw = await inflate(all), ch = ctype === 6 ? 4 : 3, stride = w * ch;
    var px = new Uint8Array(w * h * 4), prev = new Uint8Array(stride), cur = new Uint8Array(stride), p = 0;
    for(var y = 0; y < h; y++){
      var f = raw[p++];
      for(var x = 0; x < stride; x++){
        var v = raw[p++], a = x >= ch ? cur[x - ch] : 0, up = prev[x], c = x >= ch ? prev[x - ch] : 0;
        if(f === 1) v += a; else if(f === 2) v += up; else if(f === 3) v += (a + up) >> 1;
        else if(f === 4){ var pa = Math.abs(up - c), pb = Math.abs(a - c), pc = Math.abs(a + up - 2 * c); v += (pa <= pb && pa <= pc) ? a : (pb <= pc ? up : c); }
        cur[x] = v & 255;
      }
      for(var i2 = 0; i2 < w; i2++){
        var d = (y * w + i2) * 4, s = i2 * ch;
        px[d] = cur[s]; px[d+1] = cur[s+1]; px[d+2] = cur[s+2]; px[d+3] = ch === 4 ? cur[s+3] : 255;
      }
      var t = prev; prev = cur; cur = t;
    }
    return { width:w, height:h, data:px };
  }

  // ---------- statistics ----------
  function percentile(sorted, q){
    if(!sorted.length) return NaN;
    var x = (sorted.length - 1) * q, i = Math.floor(x), f = x - i;
    return i + 1 < sorted.length ? sorted[i] + (sorted[i + 1] - sorted[i]) * f : sorted[i];
  }
  function niceRound(v){
    if(!isFinite(v) || v === 0) return v;
    var p = Math.pow(10, Math.floor(Math.log10(Math.abs(v))) - 2);
    return Math.round(v / p) * p;
  }
  // RGBA bytes of a 'sample' image → values and mask counts.
  function summarize(rgba, lo, hi){
    var vals = [], reasons = { 0:0, 1:0, 2:0, 3:0, 4:0, 5:0 }, n = rgba.length / 4;
    for(var i = 0; i < rgba.length; i += 4){
      var s = EV.decodeSample(rgba[i], rgba[i+1], rgba[i+2], rgba[i+3]);
      reasons[s.reason in reasons ? s.reason : 1]++;
      if(s.value !== null) vals.push(s.value);
    }
    vals.sort(function(a, b){ return a - b; });
    var withData = n - reasons[1];
    return {
      n:n, valid:vals.length, reasons:reasons,
      validShare: withData ? vals.length / withData : 0,
      min:vals[0], max:vals[vals.length - 1],
      p1:percentile(vals, 0.01), p50:percentile(vals, 0.5), p99:percentile(vals, 0.99),
      lo:niceRound(percentile(vals, lo == null ? 0.02 : lo)), hi:niceRound(percentile(vals, hi == null ? 0.98 : hi)),
      values:vals
    };
  }

  // ---------- sampling the view ----------
  function metersPerDegLon(lat){ return 111320 * Math.cos(lat * Math.PI / 180); }
  // A bbox [w,s,e,n] and size that the service accepts: at most 512 px and
  // MAX_M_PER_PX; a larger view is sampled in its central part.
  function sampleWindow(bbox, maxPx){
    maxPx = maxPx || 512;
    var w = bbox[0], s = bbox[1], e = bbox[2], n = bbox[3], lat = (s + n) / 2;
    var mx = metersPerDegLon(lat), my = 110574;
    var wm = (e - w) * mx, hm = (n - s) * my, cut = false;
    var lim = maxPx * MAX_M_PER_PX;
    if(wm > lim){ var cx = (w + e) / 2, hw = lim / mx / 2; w = cx - hw; e = cx + hw; wm = lim; cut = true; }
    if(hm > lim){ var cy = (s + n) / 2, hh = lim / my / 2; s = cy - hh; n = cy + hh; hm = lim; cut = true; }
    var big = Math.max(wm, hm), px = Math.min(maxPx, Math.max(64, Math.ceil(big / 20)));
    var width = Math.max(16, Math.round(px * wm / big)), height = Math.max(16, Math.round(px * hm / big));
    return { bbox:[w, s, e, n], width:width, height:height, cut:cut, mPerPx: big / px };
  }

  async function sampleIndex(iid, o, opt){
    var win = sampleWindow(o.bbox, o.maxPx);
    var script = EV.build(Object.assign({}, o.script, { kind:'sample' }));
    var blob = await fetchMap(iid, { layer:o.layer, bbox:win.bbox, width:win.width, height:win.height,
      time:o.time, maxcc:o.maxcc, priority:o.priority, geometry:o.geometry, evalscript:script }, opt);
    var img = await decodePNG(await blob.arrayBuffer());
    var st = summarize(img.data, o.lo, o.hi);
    st.window = win;
    return st;
  }

  // Harmonized L2A: dark surfaces (shadow, water) reach B02 ≈ 0.00–0.04.
  // If the BOA_ADD_OFFSET (−1000 DN) is not removed, nothing goes below ≈ 0.1.
  function judgeHarmonize(st){
    if(st.valid < 200) return { state:'unknown', message:'Хангалттай цэвэр пиксел алга — өөр огноо эсвэл бүс сонгоод дахин шалгана уу.' };
    var d = st.p1;
    if(d < 0.06) return { state:'ok', dark:d, message:'Хэвийн: хамгийн бараан B02 ≈ ' + d.toFixed(3) + '. Offset зөв арилсан (harmonized).' };
    if(d >= 0.09) return { state:'suspect', dark:d, message:'Сэжигтэй: хамгийн бараан B02 ≈ ' + d.toFixed(3) + '. 2022 оноос хойших зурагт −0.1 offset арилаагүй байж болзошгүй — харьцааны индекс хазайна. Сүүдэр, устай бүсээр дахин шалгана уу.' };
    return { state:'unclear', dark:d, message:'Тодорхойгүй: хамгийн бараан B02 ≈ ' + d.toFixed(3) + '. Бүс тэр чигтээ гэгээлэг гадаргуутай байж болно; сүүдэртэй уулархаг бүсээр шалгана уу.' };
  }
  async function harmonizeCheck(iid, o, opt){
    var st = await sampleIndex(iid, Object.assign({}, o, { script:{ expr:'B02', cloud:o.cloud || 'scl', maskVeg:false, maskWater:false } }), opt);
    var j = judgeHarmonize(st);
    j.stats = st;
    return j;
  }

  // ---------- processing-unit estimate ----------
  // PU ≈ (pixels / 512²) × (input bands / 3) × observations; at least 0.005 a request.
  function estimatePU(o){
    var px = (o.width || 512) * (o.height || 512), tiles = o.tiles || 1;
    var bands = Math.max(1, o.bands || 3) / 3;
    var obs = o.median ? Math.max(1, (o.years || 1) * (o.months || 3) * (o.perMonth || 8)) : 1;
    return Math.max(0.005, px / (512 * 512) * bands * obs) * tiles;
  }

  var api = { OGC:OGC, MAX_M_PER_PX:MAX_M_PER_PX, getKey:getKey, setKey:setKey, validKeyShape:validKeyShape,
    explain:explain, ShError:ShError, parseCapabilities:parseCapabilities, pickLayer:pickLayer, isL1C:isL1C,
    capabilities:capabilities, mapParams:mapParams, mapUrl:mapUrl, fetchMap:fetchMap, decodePNG:decodePNG,
    summarize:summarize, percentile:percentile, sampleWindow:sampleWindow, sampleIndex:sampleIndex,
    judgeHarmonize:judgeHarmonize, harmonizeCheck:harmonizeCheck, estimatePU:estimatePU, b64:b64,
    _reset:function(){ coolUntil = 0; active = 0; queue = []; } };
  if(typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.AM_SH = api;
})(typeof window !== 'undefined' ? window : globalThis);
