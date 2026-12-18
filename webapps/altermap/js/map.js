/* Map pieces for the alteration map: basemaps, the Sentinel Hub tile layer
   and the swipe comparison. Plain script; exposes window.AM_MAP. */
(function(){
  'use strict';

  var BASEMAPS = [
    { id:'esri_imagery', label:'ESRI сансрын зураг', make:function(){ return L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom:19, attribution:'© Esri' }); } },
    { id:'google_sat', label:'Google сансрын зураг', make:function(){ return L.tileLayer('https://{s}.google.com/vt/lyrs=s&x={x}&y={y}&z={z}', { subdomains:['mt0','mt1','mt2','mt3'], maxZoom:20, attribution:'© Google' }); } },
    { id:'opentopo', label:'OpenTopoMap', make:function(){ return L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', { subdomains:['a','b','c'], maxZoom:17, attribution:'© OpenTopoMap (CC-BY-SA)' }); } },
    { id:'osm', label:'OpenStreetMap', make:function(){ return L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { subdomains:['a','b','c'], maxZoom:19, attribution:'© OpenStreetMap' }); } },
    { id:'none', label:'Хоосон (саарал)', make:function(){ return null; } }
  ];
  function hillshadeLayer(){
    return L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Elevation/World_Hillshade/MapServer/tile/{z}/{y}/{x}',
      { maxZoom:19, maxNativeZoom:16, opacity:0.5, attribution:'Hillshade © Esri', pane:'hillshade' });
  }

  // Sentinel Hub output as map tiles. Tiles are fetched with fetch() rather
  // than <img src>, so the HTTP status and the error text reach the user and
  // 429 answers are retried (see AM_SH.fetchMap).
  // options.params() returns { iid, layer, evalscript, time, maxcc, priority,
  // geometry3857 } or null while the layer cannot be shown.
  var SHLayer = L.GridLayer.extend({
    options:{ tileSize:512, minZoom:10, maxZoom:20, maxNativeZoom:15, updateWhenIdle:true, keepBuffer:1, params:null },
    createTile:function(coords, done){
      var img = document.createElement('img'), self = this;
      img.alt = ''; img.setAttribute('role', 'presentation');
      var p = this.options.params && this.options.params();
      if(!p){ setTimeout(function(){ done(null, img); }, 0); return img; }
      var size = this.getTileSize(), nwse = this._tileCoordsToNwSe(coords);
      var a = L.CRS.EPSG3857.project(nwse[0]), b = L.CRS.EPSG3857.project(nwse[1]);
      var ctrl = new AbortController();
      img._amCtrl = ctrl;
      AM_SH.fetchMap(p.iid, {
        layer:p.layer, srs:'EPSG:3857', bbox:[a.x, b.y, b.x, a.y], width:size.x, height:size.y,
        time:p.time, maxcc:p.maxcc, priority:p.priority, geometry:p.geometry3857, evalscript:p.evalscript
      }, { signal:ctrl.signal, onRetry:function(status, ms){ self.fire('shretry', { status:status, wait:ms }); } })
        .then(function(blob){
          img.onload = function(){ done(null, img); };
          img.onerror = function(){ done(new Error('image'), img); };
          img._amUrl = URL.createObjectURL(blob);
          img.src = img._amUrl;
        })
        .catch(function(err){
          if(err && err.kind === 'abort') return;
          self.fire('sherror', { error:err });
          done(err, img);
        });
      return img;
    },
    onAdd:function(map){
      L.GridLayer.prototype.onAdd.call(this, map);
      this.on('tileunload', this._amUnload, this);
    },
    onRemove:function(map){
      this.off('tileunload', this._amUnload, this);
      // Abort what is still in flight.
      for(var k in this._tiles){ this._amUnload({ tile:this._tiles[k].el }); }
      L.GridLayer.prototype.onRemove.call(this, map);
    },
    _amUnload:function(e){
      var t = e.tile;
      if(t._amCtrl){ t._amCtrl.abort(); t._amCtrl = null; }
      if(t._amUrl){ URL.revokeObjectURL(t._amUrl); t._amUrl = null; }
    },
    // Tiles visible right now (for the PU estimate).
    visibleTileCount:function(){
      if(!this._map) return 0;
      var z = Math.min(this._map.getZoom(), this.options.maxNativeZoom);
      var b = this._map.getPixelBounds(), s = this.getTileSize().x * Math.pow(2, z - this._map.getZoom());
      return Math.max(1, Math.ceil((b.max.x - b.min.x) / s) + 1) * Math.max(1, Math.ceil((b.max.y - b.min.y) / s) + 1);
    }
  });

  // ---------- swipe ----------
  // The compared layer lives in its own pane; that pane is clipped to the
  // left of the slider, so what lies under it shows on the right.
  function Swipe(map, wrap){
    this.map = map;
    this.pane = map.createPane('swipe');
    this.pane.style.zIndex = 420;
    this.el = document.createElement('div');
    this.el.className = 'swipe-bar';
    this.el.innerHTML = '<div class="swipe-line"></div><button type="button" class="swipe-handle" aria-label="Харьцуулах шугамыг чирэх">⇆</button>';
    this.el.hidden = true;
    wrap.appendChild(this.el);
    this.ratio = 0.5;
    var self = this, dragging = false;
    function pos(ev){
      var r = wrap.getBoundingClientRect(), x = (ev.touches ? ev.touches[0].clientX : ev.clientX) - r.left;
      self.ratio = Math.max(0.02, Math.min(0.98, x / r.width));
      self.update();
    }
    var h = this.el.querySelector('.swipe-handle');
    function start(ev){ dragging = true; map.dragging.disable(); ev.preventDefault(); }
    function move(ev){ if(dragging) pos(ev); }
    function end(){ if(dragging){ dragging = false; map.dragging.enable(); } }
    h.addEventListener('mousedown', start); h.addEventListener('touchstart', start, { passive:false });
    document.addEventListener('mousemove', move); document.addEventListener('touchmove', move, { passive:true });
    document.addEventListener('mouseup', end); document.addEventListener('touchend', end);
    h.addEventListener('keydown', function(e){
      if(e.key === 'ArrowLeft' || e.key === 'ArrowRight'){ self.ratio = Math.max(0.02, Math.min(0.98, self.ratio + (e.key === 'ArrowLeft' ? -0.03 : 0.03))); self.update(); e.preventDefault(); }
    });
    map.on('move zoom resize viewreset zoomend', function(){ self.update(); });
  }
  Swipe.prototype.setActive = function(on){
    this.active = !!on;
    this.el.hidden = !on;
    this.update();
  };
  Swipe.prototype.update = function(){
    if(!this.active){ this.pane.style.clip = ''; return; }
    var size = this.map.getSize(), x = size.x * this.ratio;
    var nw = this.map.containerPointToLayerPoint([0, 0]), se = this.map.containerPointToLayerPoint(size);
    this.pane.style.clip = 'rect(' + [nw.y, nw.x + x, se.y, nw.x].map(function(v){ return Math.round(v) + 'px'; }).join(',') + ')';
    this.el.style.left = (this.ratio * 100) + '%';
  };

  // Polygon (lon/lat GeoJSON) → WKT in EPSG:3857 or EPSG:4326, simplified
  // so the URL stays short.
  function geometryToWkt(geom, srs, maxPts){
    maxPts = maxPts || 300;
    var polys = geom.type === 'Polygon' ? [geom.coordinates] : geom.type === 'MultiPolygon' ? geom.coordinates : [];
    var total = 0;
    polys.forEach(function(p){ p.forEach(function(r){ total += r.length; }); });
    var step = Math.max(1, Math.ceil(total / maxPts));
    function pt(c){
      if(srs === 'EPSG:3857'){ var q = L.CRS.EPSG3857.project(L.latLng(c[1], c[0])); return q.x.toFixed(1) + ' ' + q.y.toFixed(1); }
      return c[0].toFixed(6) + ' ' + c[1].toFixed(6);
    }
    function ring(r){
      var out = [];
      for(var i = 0; i < r.length - 1; i += step) out.push(pt(r[i]));
      if(out.length < 3) out = r.slice(0, -1).map(pt);
      out.push(out[0]);
      return '(' + out.join(',') + ')';
    }
    var parts = polys.map(function(p){ return '(' + p.map(ring).join(',') + ')'; });
    if(!parts.length) return '';
    return parts.length === 1 ? 'POLYGON' + parts[0] : 'MULTIPOLYGON(' + parts.join(',') + ')';
  }

  window.AM_MAP = { BASEMAPS:BASEMAPS, hillshadeLayer:hillshadeLayer, SHLayer:SHLayer, Swipe:Swipe, geometryToWkt:geometryToWkt };
})();
