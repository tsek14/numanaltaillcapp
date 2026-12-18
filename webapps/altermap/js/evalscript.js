/* Builds Sentinel Hub evalscripts (version 3) from the index config.

   One builder makes every script the app sends, so the masks are the same
   for the coloured layer, the mask view and the numbers used for automatic
   stretch.

   kind
     'index'  one index, coloured with a ramp between min and max
     'rgb'    three expressions as red, green, blue
     'mask'   shows WHY pixels are hidden (cloud, vegetation, water, no data)
     'sample' the index value packed into PNG bytes so the app can read the
              real numbers back (auto stretch, harmonize check):
                value = (R·65536 + G·256 + B − 8388608) / 1000
                A = 255 valid, otherwise 10 × mask reason

   Masks, in this order (first match wins, the number is the reason code):
     1 no data (dataMask = 0)
     2 cloud: SCL 0,1,3,6,8,9,10,11 on L2A, or CLM = 1 on L1C
     3 vegetation: NDVI = (B08 − B04)/(B08 + B04) > ndviMax
     4 water: NDWI = (B03 − B08)/(B03 + B08) > 0
     5 the formula itself is not a number (division by zero, 0/0)

   composite
     'leastcc' one scene per pixel, the least cloudy (WMS PRIORITY=leastCC)
     'median'  every scene in the time range from the chosen months, the
               per-band median of the cloud-free observations, then the
               index. Much more processing units: the app warns. */
(function(root){
  'use strict';

  var IDX = (typeof module !== 'undefined' && module.exports) ? require('./indices.js') : root.AM_INDICES;

  var SCL_MASKED = [0, 1, 3, 6, 8, 9, 10, 11];
  var MASK_REASONS = { 1:'nodata', 2:'cloud', 3:'veg', 4:'water', 5:'nan' };
  var SAMPLE_OFFSET = 8388608, SAMPLE_SCALE = 1000;

  // Only band names, numbers, + − × ÷ and brackets may reach the script.
  function checkExpr(expr){
    var rest = String(expr).replace(/\bB(0[1-9]|1[0-2]|8A)\b/g, '');
    if(!/^[\d\s.+\-*\/()]*$/.test(rest) || !IDX.bandsOf(expr).length) throw new Error('Буруу томьёо: ' + expr);
    return expr;
  }
  function num(v, name){
    v = Number(v);
    if(!isFinite(v)) throw new Error('Тоо биш утга: ' + name);
    return v;
  }
  function union(lists){
    var out = [];
    lists.forEach(function(l){ l.forEach(function(b){ if(out.indexOf(b) < 0) out.push(b); }); });
    return out.sort();
  }

  function normalize(o){
    o = Object.assign({ kind:'index', cloud:'scl', maskVeg:true, maskWater:true, ndviMax:0.3,
      composite:'leastcc', months:[8,9,10], belowMin:'clamp' }, o || {});
    if(['index','rgb','mask','sample'].indexOf(o.kind) < 0) throw new Error('Unknown kind ' + o.kind);
    if(['scl','clm','none'].indexOf(o.cloud) < 0) throw new Error('Unknown cloud mask ' + o.cloud);
    if(['leastcc','median'].indexOf(o.composite) < 0) throw new Error('Unknown composite ' + o.composite);
    o.ndviMax = num(o.ndviMax, 'NDVI');
    var def = o.code ? IDX.byCode(o.code) : null;
    if(o.kind === 'rgb'){
      var ch = o.ch || (def && def.ch);
      if(!ch || ch.length !== 3) throw new Error('RGB needs three channels');
      o.ch = ch.map(function(c, i){ return { expr:checkExpr(c.expr), min:num(c.min, 'min' + i), max:num(c.max, 'max' + i) }; });
      o.exprs = o.ch.map(function(c){ return c.expr; });
    } else {
      o.expr = checkExpr(o.expr || (def && def.expr));
      o.exprs = [o.expr];
      if(o.kind === 'index'){
        o.min = num(o.min != null ? o.min : def && def.min, 'min');
        o.max = num(o.max != null ? o.max : def && def.max, 'max');
        var ramp = IDX.RAMPS[o.ramp || (def && def.ramp) || 'turbo'];
        if(!ramp) throw new Error('Unknown ramp ' + o.ramp);
        o.rampStops = ramp;
      }
    }
    o.months = (o.months || []).map(function(m){ return Math.round(num(m, 'month')); })
      .filter(function(m){ return m >= 1 && m <= 12; });
    if(o.composite === 'median' && !o.months.length) throw new Error('No months for the median composite');
    return o;
  }

  // Bands the script reads, without dataMask and the cloud band.
  function bandsFor(o){
    var lists = o.exprs.map(IDX.bandsOf);
    if(o.maskVeg) lists.push(['B04','B08']);
    if(o.maskWater) lists.push(['B03','B08']);
    return union(lists);
  }

  function build(opts){
    var o = normalize(opts);
    var bands = bandsFor(o);
    var cloudBand = o.cloud === 'scl' ? 'SCL' : (o.cloud === 'clm' ? 'CLM' : null);
    var input = bands.concat(cloudBand ? [cloudBand] : []).concat(['dataMask']);
    var median = o.composite === 'median';
    var L = [];

    L.push('//VERSION=3');
    L.push('// Хувирлын зураглал (numan.mn) — ' + o.kind + (o.code ? ' ' + o.code : '') + (median ? ', median composite' : ''));
    L.push('function setup() {');
    L.push('  return {');
    L.push('    input: [{ bands: ' + JSON.stringify(input) + ' }],');
    L.push('    output: { bands: 4, sampleType: "' + (o.kind === 'sample' ? 'UINT8' : 'AUTO') + '" },');
    L.push('    mosaicking: "' + (median ? 'ORBIT' : 'SIMPLE') + '"');
    L.push('  };');
    L.push('}');

    if(median){
      L.push('var MONTHS = ' + JSON.stringify(o.months) + ';');
      L.push('function preProcessScenes(collections) {');
      L.push('  collections.scenes.orbits = collections.scenes.orbits.filter(function (o) {');
      L.push('    return MONTHS.indexOf(new Date(o.dateFrom).getUTCMonth() + 1) >= 0;');
      L.push('  });');
      L.push('  return collections;');
      L.push('}');
    }

    if(cloudBand === 'SCL') L.push('var SCL_MASKED = ' + JSON.stringify(SCL_MASKED) + ';');
    L.push('function isCloud(s) {');
    if(cloudBand === 'SCL') L.push('  return SCL_MASKED.indexOf(s.SCL) >= 0;');
    else if(cloudBand === 'CLM') L.push('  return s.CLM === 1;');
    else L.push('  return false;');
    L.push('}');

    // Mask reason for a pixel whose bands are already cloud free.
    L.push('function surfaceMask(s) {');
    if(o.maskVeg){
      L.push('  var ndvi = (s.B08 - s.B04) / (s.B08 + s.B04);');
      L.push('  if (ndvi > ' + o.ndviMax + ') return 3;');
    }
    if(o.maskWater){
      L.push('  var ndwi = (s.B03 - s.B08) / (s.B03 + s.B08);');
      L.push('  if (ndwi > 0) return 4;');
    }
    L.push('  return 0;');
    L.push('}');

    o.exprs.forEach(function(e, i){
      L.push('function f' + i + '(s) { return ' + IDX.sampleExpr(e, 's') + '; }');
    });

    if(o.kind === 'index'){
      L.push('var RAMP = ' + JSON.stringify(o.rampStops.map(function(c){ return c.map(function(x){ return +(x / 255).toFixed(4); }); })) + ';');
      L.push('var MIN = ' + o.min + ', MAX = ' + o.max + ';');
      L.push('function colour(v) {');
      if(o.belowMin === 'hide') L.push('  if (v < MIN) return null;');
      L.push('  var t = (v - MIN) / (MAX - MIN);');
      L.push('  if (!(t > 0)) t = 0; else if (t > 1) t = 1;');
      L.push('  var x = t * (RAMP.length - 1), i = Math.min(Math.floor(x), RAMP.length - 2), f = x - i;');
      L.push('  var a = RAMP[i], b = RAMP[i + 1];');
      L.push('  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f, 1];');
      L.push('}');
    }
    if(o.kind === 'rgb'){
      L.push('var CH = ' + JSON.stringify(o.ch.map(function(c){ return [c.min, c.max]; })) + ';');
      L.push('function st(v, k) { var t = (v - CH[k][0]) / (CH[k][1] - CH[k][0]); return t > 1 ? 1 : (t > 0 ? t : 0); }');
    }
    if(o.kind === 'mask'){
      L.push('var MASK_COLOURS = [null, [0.15, 0.15, 0.15, 0.6], [1, 1, 1, 0.85], [0.1, 0.65, 0.2, 0.75], [0.1, 0.35, 0.95, 0.8], [1, 0, 1, 0.9]];');
    }

    // From a cloud-free pixel to the output.
    L.push('function render(s) {');
    L.push('  var m = surfaceMask(s);');
    if(o.kind === 'mask'){
      L.push('  if (m === 0 && !isFinite(f0(s))) m = 5;');
      L.push('  return out(m);');
    } else if(o.kind === 'rgb'){
      L.push('  if (m) return out(m);');
      L.push('  var r = f0(s), g = f1(s), b = f2(s);');
      L.push('  if (!isFinite(r) || !isFinite(g) || !isFinite(b)) return out(5);');
      L.push('  return [st(r, 0), st(g, 1), st(b, 2), 1];');
    } else {
      L.push('  if (m) return out(m);');
      L.push('  var v = f0(s);');
      L.push('  if (!isFinite(v)) return out(5);');
      if(o.kind === 'index'){
        L.push('  var c = colour(v);');
        L.push('  return c || [0, 0, 0, 0];');
      } else {
        L.push('  var q = Math.round(v * ' + SAMPLE_SCALE + ' + ' + SAMPLE_OFFSET + ');');
        L.push('  if (q < 0) q = 0; else if (q > 16777215) q = 16777215;');
        L.push('  return [Math.floor(q / 65536), Math.floor(q / 256) % 256, q % 256, 255];');
      }
    }
    L.push('}');

    // Output for a hidden pixel with reason m.
    L.push('function out(m) {');
    if(o.kind === 'mask') L.push('  return MASK_COLOURS[m] || [0, 0, 0, 0];');
    else if(o.kind === 'sample') L.push('  return [0, 0, 0, m * 10];');
    else L.push('  return [0, 0, 0, 0];');
    L.push('}');

    if(!median){
      L.push('function evaluatePixel(s) {');
      L.push('  if (!s.dataMask) return out(1);');
      L.push('  if (isCloud(s)) return out(2);');
      L.push('  return render(s);');
      L.push('}');
    } else {
      L.push('var BANDS = ' + JSON.stringify(bands) + ';');
      L.push('function median(a) {');
      L.push('  a.sort(function (x, y) { return x - y; });');
      L.push('  var n = a.length, h = n >> 1;');
      L.push('  return n % 2 ? a[h] : (a[h - 1] + a[h]) / 2;');
      L.push('}');
      L.push('function evaluatePixel(samples) {');
      L.push('  var good = [], any = false;');
      L.push('  for (var i = 0; i < samples.length; i++) {');
      L.push('    var s = samples[i];');
      L.push('    if (!s.dataMask) continue;');
      L.push('    any = true;');
      L.push('    if (!isCloud(s)) good.push(s);');
      L.push('  }');
      L.push('  if (!good.length) return out(any ? 2 : 1);');
      L.push('  var m = { dataMask: 1 };');
      L.push('  for (var b = 0; b < BANDS.length; b++) {');
      L.push('    var v = [];');
      L.push('    for (var j = 0; j < good.length; j++) v.push(good[j][BANDS[b]]);');
      L.push('    m[BANDS[b]] = median(v);');
      L.push('  }');
      L.push('  return render(m);');
      L.push('}');
    }
    return L.join('\n') + '\n';
  }

  // Inverse of the 'sample' packing: RGBA bytes → value, or null + reason.
  function decodeSample(r, g, b, a){
    if(a !== 255) return { value:null, reason: Math.round(a / 10) || 1 };
    return { value: (r * 65536 + g * 256 + b - SAMPLE_OFFSET) / SAMPLE_SCALE, reason:0 };
  }

  var api = { build:build, normalize:normalize, bandsFor:bandsFor, decodeSample:decodeSample, checkExpr:checkExpr,
    SCL_MASKED:SCL_MASKED, MASK_REASONS:MASK_REASONS };
  if(typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.AM_EVAL = api;
})(this);
