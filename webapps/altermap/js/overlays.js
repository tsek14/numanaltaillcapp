/* Vector overlays (MRPAM licences, administrative units, cadastre, faults)
   and the area of interest (AOI). Plain script; exposes window.AM_OV.

   The licence / admin / cadastre files are the same ones the Area
   calculator uses, found the same way:
     1. next to the Area calculator page (../areacalc/<file>) or in data/
     2. the file the person already picked in the Area calculator — the
        handle is kept in IndexedDB 'talbaiHemjigchDB', shared by both apps
        on this site (Chrome / Edge)
     3. a file picker
   None of these files is in the repository. */
(function(){
  'use strict';

  var DB = 'talbaiHemjigchDB', STORE = 'kv';
  function idb(mode, fn){
    return new Promise(function(res, rej){
      if(!('indexedDB' in window)) return rej(new Error('no indexedDB'));
      var rq = indexedDB.open(DB, 1);
      rq.onupgradeneeded = function(){ rq.result.createObjectStore(STORE); };
      rq.onerror = function(){ rej(rq.error); };
      rq.onsuccess = function(){
        var tx = rq.result.transaction(STORE, mode), r = fn(tx.objectStore(STORE));
        tx.oncomplete = function(){ res(r && r.result); };
        tx.onerror = function(){ rej(tx.error); };
      };
    });
  }
  function idbGet(k){ return idb('readonly', function(s){ return s.get(k); }); }
  function idbSet(k, v){ return idb('readwrite', function(s){ return s.put(v, k); }); }

  function esc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]; }); }
  function fmtHa(m2){ return (m2 / 10000).toLocaleString('en-US', { maximumFractionDigits:2, minimumFractionDigits:2 }).replace(/,/g, ' ') + ' га'; }

  // ---------- parsing (in a worker when possible) ----------
  var WORKER_SRC = [
    'function bb(g){var a=[1/0,1/0,-1/0,-1/0],d={Point:0,MultiPoint:1,LineString:1,MultiLineString:2,Polygon:2,MultiPolygon:3}[g.type];if(d===undefined)return null;',
    '(function w(c,k){if(!k){if(c[0]<a[0])a[0]=c[0];if(c[1]<a[1])a[1]=c[1];if(c[0]>a[2])a[2]=c[0];if(c[1]>a[3])a[3]=c[1];}else for(var i=0;i<c.length;i++)w(c[i],k-1);})(g.coordinates,d);',
    'return isFinite(a[0])?a:null;}',
    'function parse(t){var fc=JSON.parse(t),o=[],f=fc.features||(fc.type==="Feature"?[fc]:[]);for(var i=0;i<f.length;i++){if(!f[i].geometry)continue;var b=bb(f[i].geometry);if(b)o.push({bbox:b,geometry:f[i].geometry,properties:f[i].properties||{}});}return o;}',
    'self.onmessage=function(e){try{self.postMessage({ok:true,features:parse(e.data)});}catch(x){self.postMessage({ok:false,error:String(x&&x.message||x)});}};'
  ].join('\n');
  var parseSync = new Function(WORKER_SRC.replace(/self\.onmessage[\s\S]*$/, '') + '\nreturn parse;')();
  function parseGeojsonText(text){
    return new Promise(function(res, rej){
      var w = null;
      try{ w = new Worker(URL.createObjectURL(new Blob([WORKER_SRC], { type:'application/javascript' }))); }catch(e){}
      if(!w){ try{ res(parseSync(text)); }catch(e){ rej(e); } return; }
      w.onmessage = function(e){ w.terminate(); e.data.ok ? res(e.data.features) : rej(new Error(e.data.error)); };
      w.onerror = function(e){ w.terminate(); try{ res(parseSync(text)); }catch(x){ rej(x); } };
      w.postMessage(text);
    });
  }
  function bboxHit(a, b){ return !(a[2] < b[0] || a[0] > b[2] || a[3] < b[1] || a[1] > b[3]); }

  // ---------- any vector file → GeoJSON FeatureCollection ----------
  var LIBS = {
    jszip:['https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js', 'https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js'],
    shp:['https://cdnjs.cloudflare.com/ajax/libs/shpjs/6.2.0/shp.min.js', 'https://cdn.jsdelivr.net/npm/shpjs@6.2.0/dist/shp.min.js']
  };
  var loaded = {};
  function loadLib(name, ok){
    if(ok()) return Promise.resolve();
    if(loaded[name]) return loaded[name];
    var urls = LIBS[name];
    loaded[name] = (function next(i){
      if(i >= urls.length) return Promise.reject(new Error('Сан ачаалж чадсангүй: ' + name));
      return new Promise(function(res, rej){
        var s = document.createElement('script'); s.src = urls[i]; s.async = true;
        s.onload = res; s.onerror = function(){ s.remove(); rej(); };
        document.head.appendChild(s);
      }).catch(function(){ return next(i + 1); });
    })(0);
    loaded[name].catch(function(){ delete loaded[name]; });
    return loaded[name];
  }
  // Shapes from geo-io.js ({points, holes, isLine}) → GeoJSON features.
  function shapesToFC(shapes){
    var feats = [];
    shapes.forEach(function(s){
      var ring = function(pts){ var r = pts.map(function(p){ return [p.lng, p.lat]; }); r.push(r[0]); return r; };
      var props = { name:s.name || '' };
      if(s.isLine && s.points.length >= 2) feats.push({ type:'Feature', properties:props, geometry:{ type:'LineString', coordinates:s.points.map(function(p){ return [p.lng, p.lat]; }) } });
      else if(s.points.length >= 3) feats.push({ type:'Feature', properties:props, geometry:{ type:'Polygon', coordinates:[ring(s.points)].concat((s.holes || []).map(ring)) } });
      else if(s.points.length === 1) feats.push({ type:'Feature', properties:props, geometry:{ type:'Point', coordinates:[s.points[0].lng, s.points[0].lat] } });
    });
    return { type:'FeatureCollection', features:feats };
  }
  function readFileAsFC(file){
    var name = file.name.toLowerCase();
    if(/\.(zip|shp)$/.test(name)){
      return loadLib('jszip', function(){ return !!window.JSZip; })
        .then(function(){ return loadLib('shp', function(){ return !!window.shp; }); })
        .then(function(){ return file.arrayBuffer(); })
        .then(function(buf){
          if(/\.shp$/.test(name)) return { type:'FeatureCollection', features:window.shp.parseShp(buf).map(function(g){ return { type:'Feature', properties:{}, geometry:g }; }) };
          return window.shp(buf);
        })
        .then(function(r){ return Array.isArray(r) ? { type:'FeatureCollection', features:[].concat.apply([], r.map(function(x){ return x.features; })) } : r; });
    }
    return file.text().then(function(text){
      if(/\.kml$/.test(name)) return shapesToFC(parseKML(text));
      if(/\.gpx$/.test(name)) return shapesToFC(parseGPX(text));
      var j = JSON.parse(text);
      return j.type === 'FeatureCollection' ? j : j.type === 'Feature' ? { type:'FeatureCollection', features:[j] } : { type:'FeatureCollection', features:[{ type:'Feature', properties:{}, geometry:j }] };
    });
  }
  function pickFile(accept){
    return new Promise(function(res){
      var i = document.createElement('input');
      i.type = 'file'; i.accept = accept;
      i.onchange = function(){ res(i.files[0] || null); };
      i.click();
    });
  }

  // ---------- a vector source on the map ----------
  // cfg: id, label, file, handleKey, minZoom, maxRender, style(props), popup(feat) → html, onAoi
  function VectorSource(map, cfg){
    this.map = map; this.cfg = cfg;
    this.features = null; this.visible = false; this.from = '';
    this.group = L.layerGroup();
    var self = this, t;
    map.on('moveend', function(){ clearTimeout(t); t = setTimeout(function(){ self.render(); }, 120); });
  }
  VectorSource.prototype.setData = function(features, from){
    this.features = features; this.from = from || '';
    this.render();
    if(this.onChange) this.onChange();
  };
  VectorSource.prototype.loadText = function(text, from){
    var self = this;
    return parseGeojsonText(text).then(function(f){ self.setData(f, from); return f.length; });
  };
  // Without asking the person: files next to the pages.
  VectorSource.prototype.autoLoad = function(){
    var self = this, urls = this.cfg.urls || [];
    return (function next(i){
      if(i >= urls.length) return Promise.resolve(false);
      return fetch(urls[i], { cache:'no-cache' }).then(function(r){
        if(!r.ok) throw new Error(r.status);
        return r.text();
      }).then(function(t){ return self.loadText(t, urls[i]).then(function(){ return true; }); })
        .catch(function(){ return next(i + 1); });
    })(0);
  };
  // After a click: the file remembered from the Area calculator, else a picker.
  VectorSource.prototype.loadInteractive = function(){
    var self = this, key = this.cfg.handleKey;
    var remembered = (key && window.showOpenFilePicker) ? idbGet(key).catch(function(){ return null; }) : Promise.resolve(null);
    return remembered.then(function(h){
      if(!h) return null;
      return h.queryPermission({ mode:'read' }).then(function(p){ return p === 'granted' ? p : h.requestPermission({ mode:'read' }); })
        .then(function(p){ return p === 'granted' ? h.getFile() : null; }).catch(function(){ return null; });
    }).then(function(file){
      if(file) return file;
      if(window.showOpenFilePicker){
        return window.showOpenFilePicker({ types:[{ description:'GeoJSON', accept:{ 'application/geo+json':['.geojson'], 'application/json':['.json'] } }] })
          .then(function(hs){ if(key) idbSet(key, hs[0]).catch(function(){}); return hs[0].getFile(); })
          .catch(function(e){ if(e && e.name === 'AbortError') return null; throw e; });
      }
      return pickFile('.geojson,.json');
    }).then(function(file){
      if(!file) return 0;
      return file.text().then(function(t){ return self.loadText(t, file.name); });
    });
  };
  VectorSource.prototype.setVisible = function(on){
    this.visible = !!on;
    if(on) this.group.addTo(this.map); else this.map.removeLayer(this.group);
    this.render();
  };
  VectorSource.prototype.render = function(){
    var self = this, cfg = this.cfg, map = this.map;
    this.group.clearLayers();
    this.hint = '';
    if(!this.visible || !this.features) return this.onHint && this.onHint('');
    if(map.getZoom() < (cfg.minZoom || 0)){
      this.hint = cfg.label + ': томруулна уу (≥ ' + cfg.minZoom + ')';
      return this.onHint && this.onHint(this.hint);
    }
    var b = map.getBounds(), vb = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()], n = 0, max = cfg.maxRender || 400;
    for(var i = 0; i < this.features.length; i++){
      var f = this.features[i];
      if(!bboxHit(f.bbox, vb)) continue;
      if(++n > max){ this.hint = cfg.label + ': ' + max + '-аас олон объект — томруулна уу'; break; }
      (function(f){
        var lyr = L.geoJSON({ type:'Feature', geometry:f.geometry, properties:f.properties }, {
          style:function(){ return cfg.style(f.properties); },
          pointToLayer:function(ft, ll){ return L.circleMarker(ll, Object.assign({ radius:5 }, cfg.style(f.properties))); }
        });
        lyr.on('click', function(e){
          L.DomEvent.stopPropagation(e);
          var div = document.createElement('div');
          div.className = 'am-popup';
          div.innerHTML = cfg.popup(f);
          if(self.onAoi && /Polygon/.test(f.geometry.type)){
            var bt = document.createElement('button');
            bt.type = 'button'; bt.className = 'btn sm'; bt.textContent = 'Судлах талбай (AOI) болгох';
            bt.onclick = function(){ map.closePopup(); self.onAoi(f); };
            div.appendChild(bt);
          }
          L.popup({ maxWidth:280 }).setLatLng(e.latlng).setContent(div).openOn(map);
        });
        lyr.addTo(self.group);
      })(f);
    }
    if(this.onHint) this.onHint(this.hint);
  };

  // ---------- popups ----------
  function rows(pairs){
    return '<dl>' + pairs.filter(function(p){ return p[1] !== undefined && p[1] !== null && String(p[1]).trim() !== ''; })
      .map(function(p){ return '<dt>' + esc(p[0]) + '</dt><dd>' + esc(p[1]) + '</dd>'; }).join('') + '</dl>';
  }
  function computedArea(f){ return /Polygon/.test(f.geometry.type) ? fmtHa(geoAreaM2(f.geometry)) : ''; }
  function mrpamPopup(f){
    var p = f.properties;
    return rows([
      ['Лицензийн дугаар', p.code], ['Нэр', p.name], ['Төрөл', p.type], ['Статус', p.status], ['Эзэмшигч', p.holder],
      ['Талбай (бүртгэлээр)', p.area_ha ? Number(p.area_ha).toFixed(2) + ' га' : ''],
      ['Талбай (тооцоолсон)', computedArea(f)],
      ['Аймаг / Сум', [p.aimag, p.soum].filter(Boolean).join(' / ')]
    ]);
  }
  var ADMIN_LEVEL = { aimag:'Аймаг', soum:'Сум', bag:'Баг/Хороо' };
  function adminPopup(f){
    var p = f.properties;
    return rows([[ADMIN_LEVEL[p.LEVEL] || 'Нэр', p.NAME], ['Сум', p.LEVEL === 'bag' ? p.SOUM : ''], ['Аймаг', p.LEVEL !== 'aimag' ? p.AIMAG : ''], ['Талбай', computedArea(f)]]);
  }
  function anyPopup(f){
    var p = f.properties || {}, pairs = Object.keys(p).slice(0, 14).map(function(k){ return [k, p[k]]; });
    var a = computedArea(f);
    if(a) pairs.push(['Талбай (тооцоолсон)', a]);
    if(/LineString/.test(f.geometry.type)) pairs.push(['Урт', (lineLengthM(f.geometry) / 1000).toFixed(2) + ' км']);
    return pairs.length ? rows(pairs) : '<dl><dt>Мэдээлэл</dt><dd>—</dd></dl>';
  }
  function lineLengthM(g){
    var lines = g.type === 'LineString' ? [g.coordinates] : g.coordinates, s = 0;
    lines.forEach(function(l){ for(var i = 1; i < l.length; i++){ var r = vincentyInverse(l[i-1][1], l[i-1][0], l[i][1], l[i][0]); s += r && isFinite(r.s) ? r.s : 0; } });
    return s;
  }

  var MRPAM_COLORS = ['#e0526b', '#f5a623', '#5fb3ff', '#7ee787', '#c792ea', '#ffd23f', '#ff7a3d', '#35d9b0'];
  var typeColor = {};
  function mrpamStyle(p){
    var t = p.type || '';
    if(!(t in typeColor)) typeColor[t] = MRPAM_COLORS[Object.keys(typeColor).length % MRPAM_COLORS.length];
    return { color:typeColor[t], weight:2, fillOpacity:0.06, opacity:0.95 };
  }

  function makeSources(map){
    return {
      mrpam: new VectorSource(map, { id:'mrpam', label:'MRPAM лиценз', handleKey:'mrpamGeojsonHandle', minZoom:8, maxRender:400,
        urls:['../areacalc/cmcs_licenses.geojson', 'data/cmcs_licenses.geojson'], style:mrpamStyle, popup:mrpamPopup }),
      admin: new VectorSource(map, { id:'admin', label:'Засаг захиргаа', handleKey:'adminGeojsonHandle', minZoom:5, maxRender:600,
        urls:['../areacalc/administration.geojson', 'data/administration.geojson'],
        style:function(p){ return { color:'#ffffff', weight:p.LEVEL === 'aimag' ? 2.5 : (p.LEVEL === 'soum' ? 1.5 : 0.8), dashArray:p.LEVEL === 'bag' ? '3 4' : null, fill:false, opacity:0.85 }; },
        popup:adminPopup }),
      cadastre: new VectorSource(map, { id:'cadastre', label:'Кадастр', handleKey:'cadastreGeojsonHandle', minZoom:12, maxRender:800,
        urls:['../areacalc/egazar_parcels.geojson', 'data/egazar_parcels.geojson'],
        style:function(){ return { color:'#ffd23f', weight:1, fillOpacity:0.04 }; }, popup:anyPopup }),
      faults: new VectorSource(map, { id:'faults', label:'Хагарал', minZoom:0, maxRender:3000,
        urls:['data/faults.geojson'],
        style:function(p){ return { color:p.certain === false || /inferred|таамаг/i.test(p.type || '') ? '#ff9f43' : '#ff3b3b', weight:2.2, dashArray:p.certain === false ? '6 4' : null, opacity:0.95 }; },
        popup:anyPopup })
    };
  }

  // ---------- AOI ----------
  function AOI(map){
    this.map = map; this.geom = null; this.label = '';
    this.layer = L.geoJSON(null, { style:{ color:'#35d9b0', weight:2.5, dashArray:'6 5', fill:true, fillOpacity:0.03 }, interactive:false }).addTo(map);
    this.draft = null; this.mode = null;
  }
  AOI.prototype.set = function(geom, label){
    this.cancelDraw();
    this.geom = geom; this.label = label || '';
    this.layer.clearLayers();
    if(geom) this.layer.addData({ type:'Feature', geometry:geom, properties:{} });
    if(geom) this.map.fitBounds(this.layer.getBounds(), { padding:[30, 30], maxZoom:15 });
    if(this.onChange) this.onChange();
  };
  AOI.prototype.clear = function(){ this.set(null, ''); };
  AOI.prototype.areaM2 = function(){ return this.geom ? geoAreaM2(this.geom) : 0; };
  AOI.prototype.bbox = function(){
    if(!this.geom) return null;
    var b = this.layer.getBounds();
    return [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()];
  };
  // From a FeatureCollection: every polygon joins one MultiPolygon.
  AOI.prototype.setFromFC = function(fc, label){
    var polys = [];
    (fc.features || []).forEach(function(f){
      var g = f && f.geometry;
      if(!g) return;
      if(g.type === 'Polygon') polys.push(g.coordinates);
      else if(g.type === 'MultiPolygon') polys = polys.concat(g.coordinates);
    });
    if(!polys.length) throw new Error('Файлд полигон алга. Судлах талбай нь хаалттай полигон байх ёстой.');
    this.set(polys.length === 1 ? { type:'Polygon', coordinates:polys[0] } : { type:'MultiPolygon', coordinates:polys }, label);
    return polys.length;
  };
  // Drawing: 'rect' = two taps (corners); 'poly' = taps, finish on the first
  // point, by double-click or with finishDraw().
  AOI.prototype.startDraw = function(mode){
    this.cancelDraw();
    var self = this, map = this.map, pts = [];
    this.mode = mode;
    map.getContainer().classList.add('am-drawing');
    map.doubleClickZoom.disable();
    var line = L.polyline([], { color:'#35d9b0', weight:2, dashArray:'4 4', interactive:false }).addTo(map);
    var marks = L.layerGroup().addTo(map);
    this.draft = { line:line, marks:marks, pts:pts };
    function redraw(cursor){
      var all = cursor ? pts.concat([cursor]) : pts;
      if(mode === 'rect' && all.length === 2){
        var a = all[0], b = all[1];
        line.setLatLngs([a, [a.lat, b.lng], b, [b.lat, a.lng], a]);
      } else line.setLatLngs(mode === 'poly' && all.length > 2 ? all.concat([all[0]]) : all);
    }
    this._click = function(e){
      if(mode === 'poly' && pts.length >= 3){
        var p0 = map.latLngToContainerPoint(pts[0]), pe = map.latLngToContainerPoint(e.latlng);
        if(p0.distanceTo(pe) < 14) return self.finishDraw();
      }
      pts.push(e.latlng);
      L.circleMarker(e.latlng, { radius:4, color:'#35d9b0', fillOpacity:1, interactive:false }).addTo(marks);
      if(mode === 'rect' && pts.length === 2) return self.finishDraw();
      redraw();
      if(self.onDraw) self.onDraw(pts.length);
    };
    this._move = function(e){ if(pts.length) redraw(e.latlng); };
    this._dbl = function(){ if(mode === 'poly') self.finishDraw(); };
    map.on('click', this._click).on('mousemove', this._move).on('dblclick', this._dbl);
  };
  AOI.prototype.finishDraw = function(){
    if(!this.draft) return;
    var pts = this.draft.pts, mode = this.mode, ring;
    if(mode === 'rect' && pts.length === 2){
      var a = pts[0], b = pts[1];
      ring = [[a.lng, a.lat], [b.lng, a.lat], [b.lng, b.lat], [a.lng, b.lat]];
    } else if(mode === 'poly' && pts.length >= 3){
      // A double-click also fires two clicks on the same spot: drop repeats.
      ring = [];
      pts.forEach(function(p){ var l = ring[ring.length - 1]; if(!l || Math.abs(l[0] - p.lng) > 1e-9 || Math.abs(l[1] - p.lat) > 1e-9) ring.push([p.lng, p.lat]); });
    }
    this.cancelDraw();
    if(ring && ring.length >= 3){
      ring.push(ring[0]);
      this.set({ type:'Polygon', coordinates:[ring] }, mode === 'rect' ? 'Тэгш өнцөгт' : 'Зурсан полигон');
    }
  };
  AOI.prototype.cancelDraw = function(){
    var map = this.map;
    if(this.draft){ map.removeLayer(this.draft.line); map.removeLayer(this.draft.marks); this.draft = null; }
    if(this._click){ map.off('click', this._click).off('mousemove', this._move).off('dblclick', this._dbl); this._click = null; }
    map.getContainer().classList.remove('am-drawing');
    map.doubleClickZoom.enable();
    this.mode = null;
    if(this.onDraw) this.onDraw(-1);
  };

  window.AM_OV = { makeSources:makeSources, VectorSource:VectorSource, AOI:AOI, readFileAsFC:readFileAsFC, pickFile:pickFile,
    shapesToFC:shapesToFC, parseGeojsonText:parseGeojsonText, fmtHa:fmtHa, esc:esc, lineLengthM:lineLengthM };
})();
