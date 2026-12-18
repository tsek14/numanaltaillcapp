/* Alteration map — page wiring. */
(function(){
  'use strict';
  var $ = function(id){ return document.getElementById(id); };
  var IDX = window.AM_INDICES, EV = window.AM_EVAL, SH = window.AM_SH, MP = window.AM_MAP, OV = window.AM_OV;
  var tr = function(s){ return window.I18N_tr ? window.I18N_tr(s) : s; };

  // ---------- settings (kept in this browser only) ----------
  var SKEY = 'altermap.v1';
  function defaultSeason(){
    var d = new Date(), y = d.getUTCFullYear() - (d.getUTCMonth() < 10 ? 1 : 0); // Aug–Oct of the last finished season
    return { from:y + '-08-01', to:y + '-10-31', y:y };
  }
  var season = defaultSeason();
  var S = {
    from:season.from, to:season.to, maxcc:10, composite:'leastcc', yFrom:season.y - 4, yTo:season.y, months:[8, 9, 10],
    ndvi:0.3, maskVeg:true, maskWater:true, belowMin:false, basemap:'esri_imagery', hillshade:false, dem:false,
    aoiClip:true, swipe:'', layers:{}, ovl:{}
  };
  try{ var saved = JSON.parse(localStorage.getItem(SKEY) || 'null'); if(saved) Object.assign(S, saved); }catch(e){}
  function save(){ try{ localStorage.setItem(SKEY, JSON.stringify(S)); }catch(e){} }

  var ENTRIES = IDX.INDICES.map(function(d){ return { code:d.code, kind:'index', def:d }; })
    .concat(IDX.RGB.map(function(d){ return { code:d.code, kind:'rgb', def:d }; }))
    .concat([{ code:'MASK', kind:'mask', def:{ code:'MASK', name:'Маскын харагдац', en:'Mask view', formula:'Аль пиксел яагаад хасагдсаныг харуулна' } }]);
  ENTRIES.forEach(function(e){
    var st = S.layers[e.code] = Object.assign({ on:false, opacity:e.kind === 'mask' ? 0.8 : 0.85 }, S.layers[e.code] || {});
    if(e.kind === 'index'){ if(st.min == null) st.min = e.def.min; if(st.max == null) st.max = e.def.max; }
    if(e.kind === 'rgb' && !st.ch) st.ch = e.def.ch.map(function(c){ return { min:c.min, max:c.max }; });
  });
  if(!Object.keys(S.layers).some(function(k){ return S.layers[k].on; })) S.layers.S4.on = true;

  // ---------- Sentinel Hub state ----------
  var SHS = { iid:SH.getKey(), layer:'', caps:null, forceClm:false };
  try{ SHS.layer = localStorage.getItem('lay') || ''; }catch(e){}
  function cloudMode(){ return (SHS.forceClm || (SHS.caps && SH.isL1C(SHS.caps, SHS.layer))) ? 'clm' : 'scl'; }
  function lastDay(y, m){ return new Date(Date.UTC(y, m, 0)).getUTCDate(); }
  function pad(n){ return (n < 10 ? '0' : '') + n; }
  function timeRange(){
    if(S.composite === 'median'){
      var ms = S.months.slice().sort(function(a, b){ return a - b; });
      return S.yFrom + '-' + pad(ms[0]) + '-01/' + S.yTo + '-' + pad(ms[ms.length - 1]) + '-' + lastDay(S.yTo, ms[ms.length - 1]);
    }
    return S.from + '/' + S.to;
  }
  function scriptOpts(e){
    var st = S.layers[e.code], o = { kind:e.kind, code:e.def.code, cloud:cloudMode(), maskVeg:S.maskVeg, maskWater:S.maskWater,
      ndviMax:S.ndvi, composite:S.composite, months:S.months, belowMin:S.belowMin ? 'hide' : 'clamp' };
    if(e.kind === 'index'){ o.min = st.min; o.max = st.max; }
    if(e.kind === 'rgb') o.ch = e.def.ch.map(function(c, i){ return { expr:c.expr, min:st.ch[i].min, max:st.ch[i].max }; });
    if(e.kind === 'mask') o.expr = 'B11 / B12';
    return o;
  }

  // ---------- map ----------
  var map = L.map('map', { center:[46.8, 103.5], zoom:6, zoomControl:true, preferCanvas:false, maxZoom:19 });
  ['hillshade', 'indices'].forEach(function(n, i){ map.createPane(n).style.zIndex = [250, 350][i]; });
  map.getPane('indices').style.pointerEvents = 'none';
  L.control.scale({ imperial:false }).addTo(map);
  if(S.view) map.setView(S.view.c, S.view.z);
  map.on('moveend', function(){ var c = map.getCenter(); S.view = { c:[+c.lat.toFixed(5), +c.lng.toFixed(5)], z:map.getZoom() }; save(); updateHints(); updatePU(); });

  var base = null;
  var bmSel = $('basemap');
  MP.BASEMAPS.forEach(function(b){ var o = document.createElement('option'); o.value = b.id; o.textContent = b.label; bmSel.appendChild(o); });
  function setBasemap(id){
    if(base) map.removeLayer(base);
    var b = MP.BASEMAPS.filter(function(x){ return x.id === id; })[0] || MP.BASEMAPS[0];
    base = b.make(); if(base) base.addTo(map);
    S.basemap = b.id; bmSel.value = b.id; save();
  }
  bmSel.onchange = function(){ setBasemap(bmSel.value); };
  setBasemap(S.basemap);

  var hill = MP.hillshadeLayer();
  $('hillshade').checked = S.hillshade;
  $('hillshade').onchange = function(){ S.hillshade = this.checked; save(); S.hillshade ? hill.addTo(map) : map.removeLayer(hill); };
  if(S.hillshade) hill.addTo(map);

  var swipe = new MP.Swipe(map, $('mapWrap'));
  swipe.pane.style.zIndex = 360;
  swipe.pane.style.pointerEvents = 'none';

  // ---------- index layers ----------
  var layers = {}, scriptCache = {};
  function params(e){
    return function(){
      if(!SHS.iid || !SHS.layer) return null;
      var o = scriptOpts(e), k = JSON.stringify(o);
      if(!scriptCache[k]){
        try{ scriptCache[k] = EV.build(o); }catch(err){ showStatus(err.message, 'err'); return null; }
      }
      return { iid:SHS.iid, layer:SHS.layer, evalscript:scriptCache[k], time:timeRange(), maxcc:S.maxcc,
        priority:S.composite === 'median' ? null : 'leastCC', geometry3857:clipWkt('EPSG:3857') };
    };
  }
  function makeLayer(e){
    var lyr = new MP.SHLayer({ params:params(e), opacity:S.layers[e.code].opacity, pane:S.swipe === e.code ? 'swipe' : 'indices' });
    lyr.on('sherror', function(ev){ onShError(ev.error); });
    lyr.on('shretry', function(ev){ showStatus('Сервер ачаалалтай (' + ev.status + ') — ' + Math.round(ev.wait / 1000) + ' сек хүлээгээд дахин оролдоно.', 'warn'); });
    lyr.on('loading', function(){ loadingOn(e.code, true); });
    lyr.on('load', function(){ loadingOn(e.code, false); });
    return lyr;
  }
  function applyLayer(e){
    var st = S.layers[e.code], cur = layers[e.code];
    var wantPane = S.swipe === e.code ? 'swipe' : 'indices';
    if(cur && (!st.on || cur.options.pane !== wantPane)){ map.removeLayer(cur); delete layers[e.code]; loadingOn(e.code, false); cur = null; }
    if(st.on && !cur){ cur = layers[e.code] = makeLayer(e); cur.addTo(map); }
    if(cur) cur.setZIndex(100 - ENTRIES.indexOf(e));
  }
  function redrawAll(){
    scriptCache = {};
    ENTRIES.forEach(function(e){ if(layers[e.code]) layers[e.code].redraw(); });
    renderLegend(); updatePU();
  }
  var redrawSoon = (function(){ var t; return function(){ clearTimeout(t); t = setTimeout(redrawAll, 350); }; })();

  var loadingSet = {};
  function loadingOn(code, on){ if(on) loadingSet[code] = 1; else delete loadingSet[code]; $('spinner').hidden = !Object.keys(loadingSet).length; }

  // ---------- messages ----------
  var statusTimer;
  function showStatus(msg, kind){
    var el = $('status');
    el.textContent = tr(msg); el.className = 'status ' + (kind || ''); el.hidden = !msg;
    clearTimeout(statusTimer);
    if(msg && kind !== 'err') statusTimer = setTimeout(function(){ el.hidden = true; }, 9000);
  }
  $('status').onclick = function(){ this.hidden = true; };
  var lastErr = '';
  function onShError(err){
    if(err.kind === 'noscl' && !SHS.forceClm){
      SHS.forceClm = true;
      showStatus(err.message, 'warn');
      return redrawAll();
    }
    if(err.kind === 'auth'){ $('keyCard').hidden = false; }
    if(err.message !== lastErr || $('status').hidden){ lastErr = err.message; showStatus(err.message, 'err'); }
  }

  // ---------- layer list ----------
  function legendGradient(ramp){
    return 'linear-gradient(90deg,' + ramp.map(function(c, i){ return 'rgb(' + c.join(',') + ') ' + Math.round(i / (ramp.length - 1) * 100) + '%'; }).join(',') + ')';
  }
  function num(v){ return Number(v).toFixed(3).replace(/\.?0+$/, ''); }
  var MASK_LEGEND = [['#262626', 'Өгөгдөлгүй'], ['#ffffff', 'Үүл, сүүдэр, цас, ус (SCL)'], ['#1aa633', 'Ургамал (NDVI)'], ['#1a59f2', 'Ус (NDWI)'], ['#ff00ff', 'Тооцоолох боломжгүй (÷0)']];

  function buildList(){
    var ul = $('layerList'), sw = $('swipeSel');
    ul.innerHTML = '';
    ENTRIES.forEach(function(e){
      var st = S.layers[e.code], d = e.def;
      var li = document.createElement('li');
      li.className = 'layer ' + e.kind;
      var head = '<label class="lh"><input type="checkbox"' + (st.on ? ' checked' : '') + ' data-k="on"><b>' + OV.esc(e.kind === 'index' ? d.code : '') + '</b> <span>' + OV.esc(d.name) + '</span>' +
        (d.en && window.APP_LANG !== 'en' ? ' <i>(' + OV.esc(d.en) + ')</i>' : '') + '</label><button type="button" class="more" aria-label="Тохиргоо" aria-expanded="false">▾</button>';
      var body = '<div class="lb" hidden>';
      body += '<div class="formula">' + OV.esc(d.formula) + '</div>';
      if(d.detects) body += '<div class="small">Илрүүлэх: ' + OV.esc(d.detects) + '</div>';
      body += '<label class="inline">Тунгалаг байдал <input type="range" min="0.1" max="1" step="0.05" value="' + st.opacity + '" data-k="opacity"></label>';
      if(e.kind === 'index'){
        body += '<div class="legendbar" style="background:' + legendGradient(IDX.RAMPS[d.ramp]) + '"></div>';
        body += '<div class="row3"><label>min<input type="number" step="0.01" value="' + st.min + '" data-k="min"></label>' +
          '<label>max<input type="number" step="0.01" value="' + st.max + '" data-k="max"></label>' +
          '<button type="button" class="btn sm" data-a="auto">Авто</button><button type="button" class="btn sm" data-a="reset">Анхны</button></div>';
      }
      if(e.kind === 'rgb'){
        ['R', 'G', 'B'].forEach(function(c, i){
          body += '<div class="row3 rgbrow"><span class="ch ' + c + '">' + c + ' = ' + OV.esc(d.ch[i].expr) + '</span>' +
            '<label>min<input type="number" step="0.01" value="' + st.ch[i].min + '" data-k="cmin" data-i="' + i + '"></label>' +
            '<label>max<input type="number" step="0.01" value="' + st.ch[i].max + '" data-k="cmax" data-i="' + i + '"></label></div>';
        });
        body += '<div class="btns"><button type="button" class="btn sm" data-a="auto">Авто</button><button type="button" class="btn sm" data-a="reset">Анхны</button></div>';
      }
      if(e.kind === 'mask'){
        body += '<ul class="masklegend">' + MASK_LEGEND.map(function(m){ return '<li><i style="background:' + m[0] + '"></i>' + OV.esc(m[1]) + '</li>'; }).join('') + '</ul>';
        body += '<button type="button" class="btn sm" data-a="stats">Хасагдсан хувийг тооцох</button>';
      }
      if(d.note) body += '<div class="small muted">' + OV.esc(d.note) + '</div>';
      body += '<div class="small stats" data-k="stats"></div></div>';
      li.innerHTML = head + body;
      ul.appendChild(li);

      var lb = li.querySelector('.lb'), more = li.querySelector('.more');
      more.onclick = function(){ lb.hidden = !lb.hidden; more.setAttribute('aria-expanded', String(!lb.hidden)); more.textContent = lb.hidden ? '▾' : '▴'; };
      li.addEventListener('change', function(ev){
        var t = ev.target, k = t.getAttribute('data-k');
        if(k === 'on'){ st.on = t.checked; applyLayer(e); renderLegend(); updateHints(); updatePU(); }
        else if(k === 'opacity'){ st.opacity = +t.value; if(layers[e.code]) layers[e.code].setOpacity(st.opacity); }
        else if(k === 'min' || k === 'max'){
          var v = parseFloat(t.value);
          if(!isFinite(v)) return;
          st[k] = v;
          if(st.min >= st.max){ showStatus('min нь max-аас бага байх ёстой.', 'warn'); return; }
          refreshLayer(e);
        } else if(k === 'cmin' || k === 'cmax'){
          var v2 = parseFloat(t.value), i = +t.getAttribute('data-i');
          if(!isFinite(v2)) return;
          st.ch[i][k === 'cmin' ? 'min' : 'max'] = v2;
          refreshLayer(e);
        }
        save();
      });
      li.addEventListener('input', function(ev){
        if(ev.target.getAttribute('data-k') === 'opacity' && layers[e.code]) layers[e.code].setOpacity(+ev.target.value);
      });
      li.addEventListener('click', function(ev){
        var a = ev.target.getAttribute && ev.target.getAttribute('data-a');
        if(!a) return;
        if(a === 'reset'){
          if(e.kind === 'index'){ st.min = d.min; st.max = d.max; }
          else st.ch = d.ch.map(function(c){ return { min:c.min, max:c.max }; });
          save(); buildList(); refreshLayer(e);
        } else if(a === 'auto' || a === 'stats') autoStretch(e, li, ev.target, a === 'stats');
      });
    });
    var cur = S.swipe;
    sw.innerHTML = '<option value="">— унтраасан —</option>' + ENTRIES.map(function(e){
      return '<option value="' + e.code + '">' + OV.esc((e.kind === 'index' ? e.code + ' ' : '') + e.def.name) + '</option>';
    }).join('');
    sw.value = cur;
  }
  function refreshLayer(e){
    scriptCache = {};
    if(layers[e.code]) layers[e.code].redraw();
    renderLegend();
  }
  $('swipeSel').onchange = function(){
    var old = S.swipe; S.swipe = this.value;
    if(S.swipe && !S.layers[S.swipe].on){ S.layers[S.swipe].on = true; buildList(); }
    save();
    ENTRIES.forEach(function(e){ if(e.code === old || e.code === S.swipe) applyLayer(e); });
    swipe.setActive(!!S.swipe);
    if(S.swipe) showStatus('Шугамын зүүн талд «' + this.options[this.selectedIndex].textContent + '», баруун талд түүний доорх давхаргууд харагдана.', 'info');
    renderLegend();
  };

  // ---------- legend on the map ----------
  function renderLegend(){
    var el = $('legend');
    var e = ENTRIES.filter(function(x){ return x.code === S.swipe && S.layers[x.code].on; })[0] ||
      ENTRIES.filter(function(x){ return S.layers[x.code].on; })[0];
    if(!e){ el.hidden = true; return; }
    var st = S.layers[e.code], d = e.def, h = '<div class="lt"><b>' + OV.esc(e.kind === 'index' ? d.code + ' · ' : '') + OV.esc(d.name) + '</b></div>';
    if(e.kind === 'index'){
      h += '<div class="legendbar" style="background:' + legendGradient(IDX.RAMPS[d.ramp]) + '"></div>' +
        '<div class="lr"><span>' + (S.belowMin ? '≥ ' : '≤ ') + num(st.min) + '</span><span>' + OV.esc(d.formula) + '</span><span>≥ ' + num(st.max) + '</span></div>';
    } else if(e.kind === 'rgb'){
      h += '<div class="small">' + OV.esc(d.formula) + '</div>';
    } else {
      h += '<ul class="masklegend">' + MASK_LEGEND.map(function(m){ return '<li><i style="background:' + m[0] + '"></i>' + OV.esc(m[1]) + '</li>'; }).join('') + '</ul>';
    }
    var on = ENTRIES.filter(function(x){ return S.layers[x.code].on; }).length;
    if(on > 1) h += '<div class="small muted">' + on + ' давхарга асаалттай — дээд талынх нь харагдана</div>';
    el.innerHTML = h; el.hidden = false;
  }

  // ---------- hints, PU ----------
  function anyOn(){ return ENTRIES.some(function(e){ return S.layers[e.code].on; }); }
  function updateHints(){
    $('zoomHint').hidden = !(anyOn() && SHS.iid && map.getZoom() < 10);
    $('keyCard').hidden = !!(SHS.iid && SHS.layer);
  }
  function inputBandCount(){
    var n = 0;
    ENTRIES.forEach(function(e){ if(S.layers[e.code].on) n = Math.max(n, EV.bandsFor(EV.normalize(scriptOpts(e))).length + 2); });
    return n || 7;
  }
  function puEstimate(){
    var lyr = null;
    for(var k in layers){ lyr = layers[k]; break; }
    var tiles = lyr ? lyr.visibleTileCount() : 12, nOn = ENTRIES.filter(function(e){ return S.layers[e.code].on; }).length || 1;
    return SH.estimatePU({ tiles:tiles * nOn, bands:inputBandCount(), median:S.composite === 'median',
      years:S.yTo - S.yFrom + 1, months:S.months.length });
  }
  function updatePU(){
    if(S.composite !== 'median'){ $('puNote').textContent = ''; return; }
    var pu = puEstimate();
    $('puNote').textContent = 'Анхаар: медиан нь олон зураг боловсруулдаг. Одоогийн дэлгэц ≈ ' + Math.round(pu) + ' PU (боловсруулалтын нэгж). Copernicus-ийн үнэгүй эрх сард хязгаартай — бүсээ жижиг байлгана уу.';
    $('puNote').className = 'pu' + (pu > 300 ? ' high' : '');
  }

  // ---------- form controls ----------
  function bindValue(id, key, parse, after){
    var el = $(id);
    if(el.type === 'checkbox') el.checked = !!S[key]; else el.value = S[key];
    el.addEventListener('change', function(){
      var v = el.type === 'checkbox' ? el.checked : parse ? parse(el.value) : el.value;
      if(v === null || (typeof v === 'number' && !isFinite(v))){ el.value = S[key]; return; }
      S[key] = v; save();
      if(after) after(); else redrawSoon();
    });
  }
  function validDates(){
    if(!S.from || !S.to || S.from > S.to){ showStatus('Эхлэх огноо дуусах огнооноос өмнө байх ёстой.', 'warn'); return false; }
    return true;
  }
  bindValue('dFrom', 'from', null, function(){ if(validDates()) redrawSoon(); });
  bindValue('dTo', 'to', null, function(){ if(validDates()) redrawSoon(); });
  bindValue('maxcc', 'maxcc', function(v){ v = Math.round(+v); return v >= 0 && v <= 100 ? v : null; });
  bindValue('ndvi', 'ndvi', function(v){ v = +v; return v >= -1 && v <= 1 ? v : null; });
  bindValue('maskVeg', 'maskVeg');
  bindValue('maskWater', 'maskWater');
  bindValue('belowMin', 'belowMin');
  bindValue('yFrom', 'yFrom', function(v){ v = Math.round(+v); return v >= 2017 && v <= 2100 ? v : null; }, function(){ if(S.yFrom > S.yTo){ S.yTo = S.yFrom; $('yTo').value = S.yTo; } redrawSoon(); });
  bindValue('yTo', 'yTo', function(v){ v = Math.round(+v); return v >= 2017 && v <= 2100 ? v : null; }, function(){ if(S.yFrom > S.yTo){ S.yFrom = S.yTo; $('yFrom').value = S.yFrom; } redrawSoon(); });
  bindValue('composite', 'composite', null, function(){
    $('medianBox').hidden = S.composite !== 'median';
    $('dFrom').disabled = $('dTo').disabled = S.composite === 'median';
    updatePU();
    if(S.composite === 'median' && puEstimate() > 300 &&
      !confirm(tr('Медиан composite энэ дэлгэцэд ойролцоогоор ' + Math.round(puEstimate()) + ' PU зарцуулна. Үргэлжлүүлэх үү?'))){
      S.composite = 'leastcc'; $('composite').value = 'leastcc'; $('medianBox').hidden = true; $('dFrom').disabled = $('dTo').disabled = false; save(); return;
    }
    redrawSoon();
  });
  $('medianBox').hidden = S.composite !== 'median';
  $('dFrom').disabled = $('dTo').disabled = S.composite === 'median';
  (function months(){
    var box = $('months'), names = ['1','2','3','4','5','6','7','8','9','10','11','12'];
    names.forEach(function(n, i){
      var l = document.createElement('label'); l.className = 'mon';
      l.innerHTML = '<input type="checkbox" value="' + (i + 1) + '"' + (S.months.indexOf(i + 1) >= 0 ? ' checked' : '') + '>' + n;
      box.appendChild(l);
    });
    box.addEventListener('change', function(){
      var m = [].slice.call(box.querySelectorAll('input:checked')).map(function(x){ return +x.value; });
      if(!m.length){ showStatus('Дор хаяж нэг сар сонгоно уу.', 'warn'); return; }
      S.months = m; save(); updatePU(); redrawSoon();
    });
  })();

  // ---------- AOI ----------
  var aoi = new OV.AOI(map);
  function clipWkt(srs){ return (aoi.geom && S.aoiClip) ? MP.geometryToWkt(aoi.geom, srs) : null; }
  aoi.onChange = function(){
    if(aoi.geom){
      $('aoiInfo').textContent = (aoi.label ? aoi.label + ': ' : '') + OV.fmtHa(aoi.areaM2()) + ' (WGS84 эллипсоид дээр)';
      try{ S.aoi = { g:aoi.geom, l:aoi.label }; }catch(e){}
    } else { $('aoiInfo').textContent = 'Талбай сонгоогүй — харагдаж буй хэсгийг ашиглана.'; S.aoi = null; }
    save();
    if(S.aoiClip) redrawSoon();
  };
  aoi.onDraw = function(n){
    $('drawBar').hidden = n < 0;
    if(n >= 0) $('drawMsg').textContent = aoi.mode === 'rect' ? 'Хоёр булангийн цэгийг товшино уу' : (n < 3 ? 'Цэгүүдийг товшино уу (' + n + ')' : 'Эхний цэг дээр товшиж эсвэл «Дуусгах»-ыг дарж хаана (' + n + ')');
  };
  $('aoiRect').onclick = function(){ aoi.startDraw('rect'); aoi.onDraw(0); };
  $('aoiPoly').onclick = function(){ aoi.startDraw('poly'); aoi.onDraw(0); };
  $('drawDone').onclick = function(){ aoi.finishDraw(); };
  $('drawCancel').onclick = function(){ aoi.cancelDraw(); };
  $('aoiClear').onclick = function(){ aoi.clear(); };
  $('aoiFile').onclick = function(){
    OV.pickFile('.kml,.gpx,.geojson,.json,.zip,.shp').then(function(f){
      if(!f) return;
      return OV.readFileAsFC(f).then(function(fc){ aoi.setFromFC(fc, f.name); });
    }).catch(function(err){ showStatus('Файл уншиж чадсангүй: ' + (err && err.message || err), 'err'); });
  };
  bindValue('aoiClip', 'aoiClip', null, redrawSoon);
  if(S.aoi && S.aoi.g){ try{ aoi.geom = S.aoi.g; aoi.label = S.aoi.l; aoi.layer.addData({ type:'Feature', geometry:S.aoi.g, properties:{} }); aoi.onChange(); }catch(e){ S.aoi = null; } }

  // ---------- overlays ----------
  var src = OV.makeSources(map);
  var hints = {};
  function ovlHint(){ var t = Object.keys(hints).map(function(k){ return hints[k]; }).filter(Boolean).join(' · '); if(t) showStatus(t, 'info'); }
  (function ovlList(){
    var ul = $('ovlList');
    ['mrpam', 'admin', 'cadastre', 'faults'].forEach(function(id){
      var s = src[id], li = document.createElement('li');
      li.innerHTML = '<label class="chk"><input type="checkbox"> <span>' + OV.esc(s.cfg.label) + '</span> <small class="muted cnt"></small></label>' +
        '<button type="button" class="btn sm">' + (id === 'faults' ? 'Файл нэмэх' : 'Файл сонгох') + '</button>';
      ul.appendChild(li);
      var cb = li.querySelector('input'), bt = li.querySelector('button'), cnt = li.querySelector('.cnt');
      s.onChange = function(){ cnt.textContent = s.features ? '(' + s.features.length + ')' : ''; };
      s.onHint = function(h){ hints[id] = h; ovlHint(); };
      s.onAoi = function(f){
        var p = f.properties || {};
        aoi.set(f.geometry, p.code || p.NAME || p.name || s.cfg.label);
      };
      function load(interactive){
        var p = interactive ? (id === 'faults' ? importFaults() : s.loadInteractive()) : s.autoLoad();
        return p.then(function(n){
          if(interactive && !s.features) return;
          if(s.features && !s.visible){ cb.checked = true; S.ovl[id] = true; save(); s.setVisible(true); }
          if(interactive && s.features) showStatus(s.cfg.label + ': ' + s.features.length + ' объект ачааллаа.', 'info');
          return n;
        }).catch(function(err){ showStatus(s.cfg.label + ' уншиж чадсангүй: ' + (err && err.message || err), 'err'); });
      }
      function importFaults(){
        return OV.pickFile('.geojson,.json,.kml,.zip,.shp').then(function(f){
          if(!f) return 0;
          return OV.readFileAsFC(f).then(function(fc){
            var add = fc.features.filter(function(x){ return x && x.geometry && /LineString/.test(x.geometry.type); });
            if(!add.length) throw new Error('Файлд шугам алга (хагарал нь LineString байх ёстой).');
            return OV.parseGeojsonText(JSON.stringify({ type:'FeatureCollection', features:add })).then(function(feats){
              s.setData((s.features || []).concat(feats), f.name); return feats.length;
            });
          });
        });
      }
      cb.onchange = function(){
        S.ovl[id] = cb.checked; save();
        if(cb.checked && !s.features){
          s.autoLoad().then(function(ok){
            if(ok){ s.setVisible(true); return; }
            cb.checked = false;
            showStatus(s.cfg.label + ': файл олдсонгүй. «' + bt.textContent + '» товчоор сонгоно уу.', 'warn');
          });
          return;
        }
        s.setVisible(cb.checked);
      };
      bt.onclick = function(){ load(true); };
      // Faults shipped in data/ are shown at once; the others only if they were on last time.
      if(id === 'faults' || S.ovl[id]) load(false);
    });
  })();

  // ---------- instance DEM ----------
  var demLayer = null;
  function setupDem(){
    var d = SHS.caps && SHS.caps.dem[0];
    $('demRow').hidden = !d;
    if(!d) return;
    $('demName').textContent = d.title || d.name;
    $('demLayer').checked = S.dem;
    var make = function(){
      return L.tileLayer.wms(SH.OGC + encodeURIComponent(SHS.iid), { layers:d.name, format:'image/png', transparent:true, tileSize:512, minZoom:8, opacity:0.6, pane:'hillshade', attribution:'Sentinel Hub DEM' });
    };
    $('demLayer').onchange = function(){
      S.dem = this.checked; save();
      if(S.dem){ demLayer = demLayer || make(); demLayer.addTo(map); } else if(demLayer) map.removeLayer(demLayer);
    };
    if(S.dem){ demLayer = make(); demLayer.addTo(map); }
  }

  // ---------- key dialog ----------
  var dlg = $('keyDlg');
  function fillLayers(caps, want){
    var sel = $('shLayer');
    sel.innerHTML = '';
    caps.layers.forEach(function(l){
      var o = document.createElement('option'); o.value = l.name;
      o.textContent = l.name + (caps.l2a.indexOf(l) >= 0 ? ' (L2A)' : caps.l1c.indexOf(l) >= 0 ? ' (L1C)' : '');
      sel.appendChild(o);
    });
    sel.value = SH.pickLayer(caps, want);
  }
  function openKey(){
    $('iid').value = SHS.iid; $('keyMsg').textContent = '';
    if(SHS.caps) fillLayers(SHS.caps, SHS.layer);
    else { $('shLayer').innerHTML = SHS.layer ? '<option>' + OV.esc(SHS.layer) + '</option>' : ''; }
    if(dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
  }
  $('keyBtn').onclick = openKey; $('keyCardBtn').onclick = openKey;
  var checked = null;
  $('iidCheck').onclick = function(){
    var v = $('iid').value.trim(), msg = $('keyMsg');
    if(!SH.validKeyShape(v)){ msg.textContent = tr('Instance ID нь xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx хэлбэртэй байна.'); msg.className = 'small err'; return; }
    msg.textContent = tr('Шалгаж байна…'); msg.className = 'small';
    SH.capabilities(v).then(function(caps){
      checked = { iid:v, caps:caps };
      fillLayers(caps, SHS.layer);
      msg.textContent = tr(caps.layers.length + ' давхарга олдлоо.' + (caps.l2a.length ? '' : ' L2A давхарга алга — L1C дээр үүлийг CLM-ээр масклана, нарийвчлал буурна.'));
      msg.className = 'small ' + (caps.l2a.length ? 'ok' : 'warn');
    }).catch(function(err){ msg.textContent = tr(err.message); msg.className = 'small err'; });
  };
  $('keySave').onclick = function(ev){
    var v = $('iid').value.trim();
    if(!v){ ev.preventDefault(); $('keyMsg').textContent = tr('Instance ID оруулна уу.'); return; }
    SH.setKey(v); SHS.iid = v;
    SHS.layer = $('shLayer').value || SHS.layer;
    try{ localStorage.setItem('lay', SHS.layer); }catch(e){}
    if(checked && checked.iid === v) SHS.caps = checked.caps; else { SHS.caps = null; loadCaps(); }
    SHS.forceClm = false;
    setupDem(); updateHints(); redrawAll();
  };
  function loadCaps(){
    if(!SHS.iid) return;
    SH.capabilities(SHS.iid).then(function(caps){
      SHS.caps = caps;
      var pick = SH.pickLayer(caps, SHS.layer);
      if(pick !== SHS.layer){ SHS.layer = pick; try{ localStorage.setItem('lay', pick); }catch(e){} redrawAll(); }
      if(!caps.l2a.length) showStatus('Таны тохиргоонд L2A давхарга алга — L1C дээр үүлийг CLM-ээр масклана.', 'warn');
      setupDem(); updateHints();
    }).catch(function(err){ onShError(err); });
  }

  // ---------- auto stretch & checks ----------
  function sampleArea(){
    var bb = aoi.bbox(), b = map.getBounds();
    return { bbox:bb || [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()], geometry:clipWkt('EPSG:4326') };
  }
  function pct(n, d){ return d ? Math.round(n / d * 100) + '%' : '—'; }
  function statsLine(st){
    var r = st.reasons, all = st.n - r[1];
    return 'Цэвэр пиксел ' + pct(st.valid, all) + ' · үүл ' + pct(r[2], all) + ' · ургамал ' + pct(r[3], all) + ' · ус ' + pct(r[4], all) +
      (st.window.cut ? ' · (дэлгэц том тул төв хэсгээс)' : '');
  }
  function autoStretch(e, li, btn, statsOnly){
    if(!SHS.iid || !SHS.layer){ openKey(); return; }
    var out = li.querySelector('[data-k="stats"]'), st = S.layers[e.code], area = sampleArea();
    var base = scriptOpts(e);
    var exprs = e.kind === 'rgb' ? base.ch.map(function(c){ return c.expr; }) : [e.kind === 'mask' ? 'B11 / B12' : e.def.expr];
    btn.disabled = true; out.textContent = tr('Тооцоолж байна…');
    var res = [];
    exprs.reduce(function(p, expr){
      return p.then(function(){
        return SH.sampleIndex(SHS.iid, { layer:SHS.layer, bbox:area.bbox, geometry:area.geometry, time:timeRange(), maxcc:S.maxcc,
          priority:S.composite === 'median' ? null : 'leastCC',
          script:{ expr:expr, cloud:base.cloud, maskVeg:base.maskVeg, maskWater:base.maskWater, ndviMax:base.ndviMax, composite:base.composite, months:base.months } })
          .then(function(r){ res.push(r); });
      });
    }, Promise.resolve()).then(function(){
      var first = res[0];
      if(!first.valid){ out.textContent = tr('Цэвэр пиксел олдсонгүй — огноо, үүлшил, маскийн тохиргоог өөрчилнө үү. ') + tr(statsLine(first)); return; }
      if(!statsOnly){
        if(e.kind === 'index'){ st.min = first.lo; st.max = first.hi > first.lo ? first.hi : first.lo + 0.01; }
        if(e.kind === 'rgb') res.forEach(function(r, i){ if(r.valid){ st.ch[i].min = r.lo; st.ch[i].max = r.hi > r.lo ? r.hi : r.lo + 0.01; } });
        save(); buildList();
        var li2 = $('layerList').children[ENTRIES.indexOf(e)];
        li2.querySelector('.lb').hidden = false; li2.querySelector('.more').textContent = '▴';
        out = li2.querySelector('[data-k="stats"]');
        refreshLayer(e);
      }
      out.textContent = tr(statsLine(first)) + (statsOnly ? '' : tr(' · 2–98% хувь: ') + num(first.lo) + ' … ' + num(first.hi) + tr(' · медиан ') + num(first.p50));
    }).catch(function(err){ out.textContent = tr(err.message); onShError(err); })
      .then(function(){ btn.disabled = false; });
  }
  $('harmBtn').onclick = function(){
    if(!SHS.iid || !SHS.layer){ openKey(); return; }
    var b = this, out = $('harmOut'), area = sampleArea();
    b.disabled = true; out.textContent = tr('Шалгаж байна…');
    SH.harmonizeCheck(SHS.iid, { layer:SHS.layer, bbox:area.bbox, geometry:area.geometry, time:timeRange(), maxcc:S.maxcc,
      priority:S.composite === 'median' ? null : 'leastCC', cloud:cloudMode() })
      .then(function(j){ out.textContent = tr(j.message); out.className = 'small ' + ({ ok:'ok', suspect:'err', unclear:'warn' }[j.state] || ''); })
      .catch(function(err){ out.textContent = tr(err.message); out.className = 'small err'; })
      .then(function(){ b.disabled = false; });
  };

  // ---------- help ----------
  function helpHtml(){
    var rows = IDX.INDICES.map(function(d){
      return '<tr><td><b>' + d.code + '</b></td><td>' + OV.esc(d.name) + ' <i>(' + OV.esc(d.en) + ')</i></td><td><code>' + OV.esc(d.formula) + '</code></td><td>' + OV.esc(d.detects) + '</td></tr>';
    }).join('');
    var rgb = IDX.RGB.map(function(d){ return '<li><b>' + OV.esc(d.name) + '</b> <i>(' + OV.esc(d.en) + ')</i>: <code>' + OV.esc(d.formula) + '</code></li>'; }).join('');
    return '' +
      '<p class="warnline">Индекс нь эрдсийн «боломжит» шинж тэмдгийг л харуулна. Үр дүнг хээрийн ажил, дээжийн шинжилгээгээр заавал баталгаажуулна.</p>' +
      '<h3>Ашиглах дараалал</h3><ol>' +
      '<li>«Түлхүүр» товчоор Sentinel Hub Instance ID-гаа оруулж, L2A давхаргаа сонгоно.</li>' +
      '<li>Хугацаа сонгоно (Монголд 8–10 сар). Үүлшлийн дээд хэмжээ анх 10%.</li>' +
      '<li>Судлах талбайгаа зурах, файлаас оруулах эсвэл лиценз дээр товшиж сонгоно.</li>' +
      '<li>Индексээ асаагаад «Авто» товчоор тухайн бүсийн утгад тааруулж өнгөний хүрээг (stretch) тогтооно.</li>' +
      '<li>Хоёр индексийг «Харьцуулах (swipe)»-аар зэрэгцүүлж харна.</li></ol>' +
      '<h3>Индексүүд (Sentinel-2)</h3><div class="tablewrap"><table><thead><tr><th>Код</th><th>Нэр</th><th>Томьёо</th><th>Илрүүлэх</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
      '<h3>Өнгөт зураг</h3><ul>' + rgb + '</ul>' +
      '<h3>Маск</h3><ul>' +
      '<li>SCL ангилал 0, 1, 3, 6, 8, 9, 10, 11 (өгөгдөлгүй, гажигтай, сүүдэр, ус, үүл, нимгэн үүл, цас) хасагдана. L1C давхарга дээр CLM үүлний маск хэрэглэнэ.</li>' +
      '<li>NDVI = (B08 − B04)/(B08 + B04) нь босгоос (анх 0.3) их бол ургамал гэж хасна.</li>' +
      '<li>NDWI = (B03 − B08)/(B03 + B08) &gt; 0 бол ус гэж хасна.</li>' +
      '<li>Тэгээр хуваах, утгагүй (NaN) үр дүн тунгалаг болно. «Маскын харагдац» давхарга аль пиксел яагаад хасагдсаныг өнгөөр харуулна.</li></ul>' +
      '<h3>Хязгаарлалт</h3><ul>' +
      '<li>Sentinel-2-ийн SWIR зурвас 20 м, өргөн тул серицит, каолинит, алунит зэргийг хооронд нь ялгах боломжгүй — S4 нь гидроксилтой эрдсийн ерөнхий дохио.</li>' +
      '<li>Харьцааны индекс гэрэлтүүлэг, налуу, гадаргуугийн чийгэнд мэдрэмтгий. Сүүдэр, нойтон хөрс, хүний үйл ажиллагаа хуурамч аномали үүсгэж болно.</li>' +
      '<li>2022-01-25-наас хойших L2A зурагт −0.1 offset бий. Sentinel Hub үүнийг анхнаасаа арилгадаг (harmonize); «Harmonize шалгах» товчоор баталгаажуулна.</li>' +
      '<li>Sentinel Hub нь 200 м/пикселээс бүдүүн хүсэлт хүлээж авдаггүй тул индекс zoom 10-аас эхэлж харагдана.</li></ul>' +
      '<h3>Sentinel Hub түлхүүр авах</h3><ol>' +
      '<li>dataspace.copernicus.eu дээр үнэгүй бүртгүүлнэ.</li>' +
      '<li>Sentinel Hub Dashboard → Configuration Utility → New configuration (Sentinel-2 L2A загвар) үүсгэнэ.</li>' +
      '<li>Үүссэн тохиргооны Instance ID-г хуулж энд оруулна. Түлхүүр зөвхөн таны хөтөчид хадгалагдана.</li>' +
      '<li>Медиан composite олон зураг боловсруулдаг тул PU (боловсруулалтын нэгж) хурдан дуусгана.</li></ol>' +
      '<h3>Нэмэлт давхарга</h3><ul>' +
      '<li>MRPAM лиценз, засаг захиргаа, кадастрын файлыг Талбай тооцоологчтой ижил байдлаар уншина: Талбай тооцоологчид сонгосон файлыг (Chrome, Edge) энд дахин сонгох шаардлагагүй.</li>' +
      '<li>Хагарлын давхарга: GeoJSON, KML, SHP (zip) шугам. <code>webapps/altermap/data/faults.geojson</code> файл байвал автоматаар ачаална.</li></ul>';
  }
  $('helpBtn').onclick = function(){ $('helpBody').innerHTML = helpHtml(); var d = $('helpDlg'); if(d.showModal) d.showModal(); else d.setAttribute('open', ''); };
  $('helpClose').onclick = function(){ $('helpDlg').close(); };
  $('helpDlg').addEventListener('click', function(e){ if(e.target === this) this.close(); });

  // ---------- start ----------
  buildList();
  ENTRIES.forEach(applyLayer);
  swipe.setActive(!!S.swipe);
  renderLegend(); updateHints(); updatePU();
  if(SHS.iid) loadCaps(); else { $('keyCard').hidden = false; }

  window.AM_APP = { S:S, SHS:SHS, map:map, layers:layers, aoi:aoi, src:src, redrawAll:redrawAll };
})();
