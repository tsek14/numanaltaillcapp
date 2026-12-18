  // ---------- Import: KML / GPX / SHP(zip) / GeoJSON ----------
  // Every importer below normalizes its source format down to a small list
  // of { name, color, points:[{lat,lng},...] } shapes, which then get pushed
  // onto shapes[] the same way any other shape-creation path does (pushUndo
  // + redrawAll), so imported data is fully editable afterwards.

  // Adds parsed { name, color, points } entries to shapes[] and refreshes the map.
  // A file with more than one shape becomes one batch ("багц"): its shapes
  // share batchId/batchName and are shown, styled, exported, split and
  // deleted together (see the batch section in js-04).
  function commitImportedShapes(imported, sourceLabel, fileName){
    imported = imported.filter(function(s){ return s.points && s.points.length > 0; });
    if(imported.length === 0){
      toast(sourceLabel+' файлаас дүрс олдсонгүй');
      return;
    }
    pushUndo();
    // If the only existing shape is the untouched blank starter shape, replace it instead of leaving an empty entry around.
    if(shapes.length === 1 && shapes[0].points.length === 0 && !shapes[0].name){
      shapes = [];
    }
    var isBatch = imported.length > 1;
    var batchId = isBatch ? newBatchId() : null;
    var batchName = isBatch ? ((fileName || sourceLabel).replace(/\.[^.]+$/, '') || sourceLabel) : null;
    var batchColor = isBatch ? SHAPE_COLORS[shapes.length % SHAPE_COLORS.length] : null;
    imported.forEach(function(s){
      var shape = { points: s.points };
      if(s.holes && s.holes.length) shape.holes = s.holes;
      if(s.name) shape.name = s.name;
      if(s.color) shape.color = s.color;
      if(s.isLine && s.points.length > 1) shape.isLine = true;
      if(isBatch){
        shape.batchId = batchId;
        shape.batchName = batchName;
        if(!shape.color) shape.color = batchColor;
      }
      shapes.push(shape);
    });
    if(isBatch){
      // Tap tools (centre point, GPS, remove point) write into shapes[tapShapeIndex];
      // give them a fresh empty shape so they never edit a batch member.
      shapes.push({ points: [] });
    }
    tapShapeIndex = shapes.length - 1;
    redrawAll();
    toast(isBatch
      ? sourceLabel+' импортлогдлоо — 1 багц ('+imported.length+' дүрс)'
      : sourceLabel+' импортлогдлоо ('+imported.length+' дүрс)');
  }

  function readFileAsText(file){
    return new Promise(function(resolve, reject){
      var reader = new FileReader();
      reader.onload = function(){ resolve(reader.result); };
      reader.onerror = function(){ reject(reader.error); };
      reader.readAsText(file);
    });
  }
  function readFileAsArrayBuffer(file){
    return new Promise(function(resolve, reject){
      var reader = new FileReader();
      reader.onload = function(){ resolve(reader.result); };
      reader.onerror = function(){ reject(reader.error); };
      reader.readAsArrayBuffer(file);
    });
  }

  // Show a message and let the browser paint it before heavy work, so a big
  // file reads as "working" rather than as a frozen page.
  function busyStep(msg){
    return function(v){ toast(msg); return new Promise(function(res){ setTimeout(function(){ res(v); }, 40); }); };
  }

  function importOneFile(file){
    toast('Файл уншиж байна…');
    var lowerName = file.name.toLowerCase();
    var ext = lowerName.substring(lowerName.lastIndexOf('.') + 1);

    if(ext === 'kml'){
      return readFileAsText(file).then(busyStep('Полигонуудыг боловсруулж байна…')).then(function(text){
        commitImportedShapes(parseKML(text), 'KML', file.name);
      });
    }
    if(ext === 'gpx'){
      return readFileAsText(file).then(function(text){
        commitImportedShapes(parseGPX(text), 'GPX', file.name);
      });
    }
    if(ext === 'kmz'){
      return loadScriptWithFallback([
        'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js',
        'https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js'
      ], function(){ return typeof JSZip !== 'undefined'; }).catch(function(){
        throw new Error('KMZ уншигч сан ачаалагдсангүй (интернэт холболтоо шалгана уу)');
      }).then(function(){
        return readFileAsArrayBuffer(file);
      }).then(function(buf){
        return JSZip.loadAsync(buf);
      }).then(function(zip){
        // KMZ is a zip with one main .kml file — conventionally doc.kml at
        // the root, but any top-level .kml works; prefer the shortest path
        // (root-level) if more than one is present.
        var kmlEntries = Object.keys(zip.files)
          .filter(function(name){ return /\.kml$/i.test(name) && !zip.files[name].dir; })
          .sort(function(a, b){ return a.split('/').length - b.split('/').length; });
        if(kmlEntries.length === 0) throw new Error('KMZ файлд .kml олдсонгүй');
        return zip.files[kmlEntries[0]].async('text');
      }).then(busyStep('Полигонуудыг боловсруулж байна…')).then(function(text){
        commitImportedShapes(parseKML(text), 'KMZ', file.name);
      });
    }
    if(ext === 'geojson' || ext === 'json'){
      return readFileAsText(file).then(busyStep('Полигонуудыг боловсруулж байна…')).then(function(text){
        var data = JSON.parse(text);
        commitImportedShapes(geojsonToImportedShapes(data), 'GeoJSON', file.name);
      });
    }
    if(ext === 'zip'){
      return loadScriptWithFallback([
        'https://cdnjs.cloudflare.com/ajax/libs/shpjs/6.2.0/shp.min.js',
        'https://cdn.jsdelivr.net/npm/shpjs@6.2.0/dist/shp.min.js'
      ], function(){ return typeof shp !== 'undefined'; }).catch(function(){
        throw new Error('SHP уншигч сан ачаалагдсангүй (интернэт холболтоо шалгана уу)');
      }).then(function(){
        return readFileAsArrayBuffer(file);
      }).then(function(buf){
        return shp(buf);
      }).then(busyStep('Полигонуудыг боловсруулж байна…')).then(function(data){
        // shpjs resolves to a FeatureCollection, or an array of them when the
        // zip bundles multiple layers.
        var all = [];
        var collections = Array.isArray(data) ? data : [data];
        collections.forEach(function(fc){ all = all.concat(geojsonToImportedShapes(fc)); });
        commitImportedShapes(all, 'SHP', file.name);
      });
    }

    toast('Дэмжигдэхгүй файлын төрөл: .'+ext);
    return Promise.resolve();
  }

  var btnImportFile = document.getElementById('btnImportFile');
  var importFileInput = document.getElementById('importFileInput');
  btnImportFile.addEventListener('click', function(){ importFileInput.click(); });
  importFileInput.addEventListener('change', function(){
    var files = Array.prototype.slice.call(this.files || []);
    if(files.length === 0) return;
    var chain = Promise.resolve();
    files.forEach(function(file){
      chain = chain.then(function(){ return importOneFile(file); }).catch(function(err){
        toast((err && err.message) || (file.name+' файлыг унших үед алдаа гарлаа'));
      });
    });
    importFileInput.value = ''; // allow re-selecting the same file later
  });

