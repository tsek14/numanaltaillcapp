/* Shared by the web apps (Area calculator, Alteration mapping).
   Reading KML / GPX / GeoJSON into {name, color, points, holes} shapes, and small KML / GeoJSON writing helpers.
   Plain script: the functions are globals, so pages load this before their own scripts.
   Moved here unchanged from webapps/areacalc. */

// Rings from a GeoJSON Polygon's coordinates -> { points, holes } (rings opened).
function ringsToShapeParts(rings){
  var open = function(r){
    var pts = r.map(function(c){ return { lat:c[1], lng:c[0] }; });
    if(pts.length > 1){
      var a = pts[0], b = pts[pts.length-1];
      if(Math.abs(a.lat-b.lat) < 1e-12 && Math.abs(a.lng-b.lng) < 1e-12) pts.pop();
    }
    return pts;
  };
  var out = { points: open(rings[0]) };
  var holes = rings.slice(1).map(open).filter(function(h){ return h.length >= 3; });
  if(holes.length) out.holes = holes;
  return out;
}

function shapeFromGeoJSONGeometry(geom, name, color){
  if(!geom) return [];
  var out = [];
  function ring2pts(ring){
    // GeoJSON rings repeat the first point as the last; drop the closing
    // duplicate since shapes[] stores polygons open (see toKmlCoords/shapesToGeoJSON).
    var pts = ring.map(function(c){ return { lat:c[1], lng:c[0] }; });
    if(pts.length > 1){
      var a = pts[0], b = pts[pts.length-1];
      if(Math.abs(a.lat-b.lat) < 1e-12 && Math.abs(a.lng-b.lng) < 1e-12) pts.pop();
    }
    return pts;
  }
  switch(geom.type){
    case 'Point':
      out.push({ name:name, color:color, points:[{ lat:geom.coordinates[1], lng:geom.coordinates[0] }] });
      break;
    case 'MultiPoint':
      geom.coordinates.forEach(function(c, i){
        out.push({ name:name+(geom.coordinates.length>1?' '+(i+1):''), color:color, points:[{ lat:c[1], lng:c[0] }] });
      });
      break;
    case 'LineString':
      out.push({ name:name, color:color, isLine:true, points: geom.coordinates.map(function(c){ return { lat:c[1], lng:c[0] }; }) });
      break;
    case 'MultiLineString':
      geom.coordinates.forEach(function(line, i){
        out.push({ name:name+(geom.coordinates.length>1?' '+(i+1):''), color:color, isLine:true, points: line.map(function(c){ return { lat:c[1], lng:c[0] }; }) });
      });
      break;
    // Holes (e.g. unburned islands in a burned area) are kept on the shape.
    case 'Polygon':
      if(geom.coordinates.length && geom.coordinates[0].length){
        var one = ringsToShapeParts(geom.coordinates);
        one.name = name; one.color = color;
        out.push(one);
      }
      break;
    case 'MultiPolygon':
      geom.coordinates.forEach(function(poly, i){
        if(!poly.length || !poly[0].length) return;
        var part = ringsToShapeParts(poly);
        part.name = name+(geom.coordinates.length>1?' '+(i+1):''); part.color = color;
        out.push(part);
      });
      break;
    case 'GeometryCollection':
      (geom.geometries||[]).forEach(function(g){
        out = out.concat(shapeFromGeoJSONGeometry(g, name, color));
      });
      break;
  }
  return out;
}

function normalizeHexColor(c){
  if(!c) return null;
  c = String(c).trim();
  if(/^#[0-9a-fA-F]{6}$/.test(c)) return c;
  if(/^#[0-9a-fA-F]{3}$/.test(c)){
    return '#'+c[1]+c[1]+c[2]+c[2]+c[3]+c[3];
  }
  return null;
}

function geojsonToImportedShapes(fc){
  var features = fc.type === 'FeatureCollection' ? fc.features : (fc.type === 'Feature' ? [fc] : [{ type:'Feature', properties:{}, geometry:fc }]);
  var result = [];
  (features||[]).forEach(function(f, idx){
    var props = f.properties || {};
    var name = props.NAME || props.name || props.Name || props.title || null;
    var color = normalizeHexColor(props.COLOR || props.color || props.stroke || props['marker-color']);
    var shapes2 = shapeFromGeoJSONGeometry(f.geometry, name || ('Импорт '+(idx+1)), color);
    result = result.concat(shapes2);
  });
  return result;
}

function kmlColorToHex(kmlColor){
  // KML colors are aabbggrr; we want #rrggbb.
  if(!kmlColor || kmlColor.length < 8) return null;
  var bb = kmlColor.substr(2,2), gg = kmlColor.substr(4,2), rr = kmlColor.substr(6,2);
  return '#'+rr+gg+bb;
}

function parseKML(text){
  var xml = new DOMParser().parseFromString(text, 'application/xml');
  if(xml.querySelector('parsererror')) throw new Error('KML parse error');

  // Collect <Style id="..."> line colors so Placemarks that reference them via styleUrl pick up a color.
  var styleColors = {};
  xml.querySelectorAll('Style').forEach(function(styleEl){
    var id = styleEl.getAttribute('id');
    if(!id) return;
    var lineColor = styleEl.querySelector('LineStyle > color, PolyStyle > color');
    if(lineColor) styleColors[id] = kmlColorToHex(lineColor.textContent.trim());
  });

  var results = [];
  xml.querySelectorAll('Placemark').forEach(function(pm, idx){
    var nameEl = pm.querySelector('name');
    var name = nameEl ? nameEl.textContent.trim() : ('Импорт '+(idx+1));
    var color = null;
    var inlineColor = pm.querySelector('LineStyle > color, PolyStyle > color');
    if(inlineColor) color = kmlColorToHex(inlineColor.textContent.trim());
    if(!color){
      var styleUrl = pm.querySelector('styleUrl');
      if(styleUrl){
        var ref = styleUrl.textContent.trim().replace(/^#/, '');
        if(styleColors[ref]) color = styleColors[ref];
      }
    }

    function coordsToPts(coordText){
      return coordText.trim().split(/\s+/).filter(Boolean).map(function(tuple){
        var parts = tuple.split(',');
        return { lat: parseFloat(parts[1]), lng: parseFloat(parts[0]) };
      }).filter(function(p){ return isFinite(p.lat) && isFinite(p.lng); });
    }
    function dedupeClosingPt(pts){
      if(pts.length > 1){
        var a = pts[0], b = pts[pts.length-1];
        if(Math.abs(a.lat-b.lat) < 1e-9 && Math.abs(a.lng-b.lng) < 1e-9) pts.pop();
      }
      return pts;
    }

    pm.querySelectorAll('Point > coordinates').forEach(function(el, i){
      var pts = coordsToPts(el.textContent);
      if(pts.length) results.push({ name: name+(i>0?' '+(i+1):''), color:color, points:[pts[0]] });
    });
    pm.querySelectorAll('LineString > coordinates').forEach(function(el, i){
      var pts = coordsToPts(el.textContent);
      if(pts.length) results.push({ name: name+(i>0?' '+(i+1):''), color:color, isLine:true, points:pts });
    });
    pm.querySelectorAll('Polygon').forEach(function(polyEl, i){
      var outerEl = polyEl.querySelector('outerBoundaryIs coordinates');
      if(!outerEl) return;
      var pts = dedupeClosingPt(coordsToPts(outerEl.textContent));
      if(!pts.length) return;
      var nm = name+(i>0?' '+(i+1):'');
      var holes = [].slice.call(polyEl.querySelectorAll('innerBoundaryIs coordinates')).map(function(el){
        return dedupeClosingPt(coordsToPts(el.textContent));
      }).filter(function(h){ return h.length >= 3; });
      var kmlShape = { name: nm, color:color, points:pts };
      if(holes.length) kmlShape.holes = holes;
      results.push(kmlShape);
    });
  });
  return results;
}

function parseGPX(text){
  var xml = new DOMParser().parseFromString(text, 'application/xml');
  if(xml.querySelector('parsererror')) throw new Error('GPX parse error');
  var results = [];

  xml.querySelectorAll('wpt').forEach(function(el, idx){
    var lat = parseFloat(el.getAttribute('lat')), lng = parseFloat(el.getAttribute('lon'));
    if(!isFinite(lat) || !isFinite(lng)) return;
    var nameEl = el.querySelector('name');
    var name = nameEl ? nameEl.textContent.trim() : ('Импорт цэг '+(idx+1));
    results.push({ name:name, color:null, points:[{ lat:lat, lng:lng }] });
  });

  xml.querySelectorAll('trk').forEach(function(trkEl, idx){
    var nameEl = trkEl.querySelector('name');
    var name = nameEl ? nameEl.textContent.trim() : ('Импорт зам '+(idx+1));
    var pts = [];
    trkEl.querySelectorAll('trkpt').forEach(function(pt){
      var lat = parseFloat(pt.getAttribute('lat')), lng = parseFloat(pt.getAttribute('lon'));
      if(isFinite(lat) && isFinite(lng)) pts.push({ lat:lat, lng:lng });
    });
    if(pts.length > 1){
      // A track that ends where it started is an area; any other track is a line.
      var a = pts[0], b = pts[pts.length-1];
      var closed = pts.length >= 4 && Math.abs(a.lat-b.lat) < 1e-9 && Math.abs(a.lng-b.lng) < 1e-9;
      if(closed) pts.pop();
      results.push({ name:name, color:null, isLine:!closed, points:pts });
    } else if(pts.length === 1){
      results.push({ name:name, color:null, points:pts });
    }
  });

  xml.querySelectorAll('rte').forEach(function(rteEl, idx){
    var nameEl = rteEl.querySelector('name');
    var name = nameEl ? nameEl.textContent.trim() : ('Импорт маршрут '+(idx+1));
    var pts = [];
    rteEl.querySelectorAll('rtept').forEach(function(pt){
      var lat = parseFloat(pt.getAttribute('lat')), lng = parseFloat(pt.getAttribute('lon'));
      if(isFinite(lat) && isFinite(lng)) pts.push({ lat:lat, lng:lng });
    });
    if(pts.length) results.push({ name:name, color:null, isLine:pts.length > 1, points:pts });
  });

  return results;
}


function escapeXml(str){
  return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&apos;');
}

// Rings of one polygon with the outer ring counter-clockwise (GeoJSON, KML)
// or clockwise (Shapefile), and the holes the other way round.
function orientRings(rings, outerCcw){
  return rings.map(function(r, i){
    var sum = 0;
    for(var k=0;k<r.length-1;k++) sum += (r[k+1][0] - r[k][0]) * (r[k+1][1] + r[k][1]);
    var ccw = sum < 0, want = i === 0 ? outerCcw : !outerCcw;
    return ccw === want ? r : r.slice().reverse();
  });
}
function orientGeoJSON(fc, outerCcw){
  return { type:'FeatureCollection', features: fc.features.map(function(f){
    var g = f.geometry;
    if(g && g.type === 'Polygon') g = { type:'Polygon', coordinates: orientRings(g.coordinates, outerCcw) };
    else if(g && g.type === 'MultiPolygon') g = { type:'MultiPolygon', coordinates: g.coordinates.map(function(p){ return orientRings(p, outerCcw); }) };
    return { type:'Feature', properties: f.properties, geometry: g };
  }) };
}

function colorToKmlBgr(hex){
  hex = hex.replace('#','');
  var r = hex.substring(0,2), g = hex.substring(2,4), b = hex.substring(4,6);
  return (b+g+r).toLowerCase();
}

function toKmlCoords(pts, close){
  // Full precision: rounding to 7 decimals moved each vertex up to ~5 mm,
  // enough to change a large area by tens of m² after re-import.
  var list = pts.map(function(p){ return p.lng+','+p.lat+',0'; });
  if(close) list.push(list[0]);
  return list.join(' ');
}
