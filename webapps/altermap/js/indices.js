/* Alteration-mineral indices: the ONE place they are defined.
   Adding an index = adding an entry here; the evalscripts, the layer list,
   the legend and the help page are all built from this file.

   expr   JavaScript expression over band names (B02 … B12, B8A). It is put
          into the Sentinel Hub evalscript as is and evaluated the same way
          by the unit tests, so the formula shown and the formula computed
          cannot drift apart.
   min/max default colour stretch (can be changed in the app or set
          automatically from the area in view).
   ramp   colour scale name (see RAMPS). */
(function(root){
  'use strict';

  var INDICES = [
    { code:'S1', name:'Гурван валенттай төмөр', en:'Ferric iron, Fe³⁺',
      formula:'B04 / B02', expr:'B04 / B02',
      detects:'гематит (hematite), гётит (goethite), лимонит (limonite)',
      note:'Улаавтар, зэвэрсэн өнгөтэй исэлдсэн гадаргуу өндөр утгатай.',
      min:1.0, max:2.5, ramp:'iron' },
    { code:'S2', name:'Хоёр валенттай төмөр', en:'Ferrous iron, Fe²⁺',
      formula:'B12 / B8A + B03 / B04', expr:'B12 / B8A + B03 / B04',
      detects:'Fe²⁺ агуулсан эрдэс (ferrous minerals)',
      note:'Хоёр харьцааны нийлбэр тул утгын хүрээ бусдаас өндөр.',
      min:1.2, max:2.2, ramp:'turbo' },
    { code:'S3', name:'Төмрийн исэл', en:'Ferric oxides',
      formula:'B11 / B8A', expr:'B11 / B8A',
      detects:'исэлдсэн бүс (oxidised zone)',
      note:'Ургамалгүй гадаргуу дээр л утгатай; ургамал бага утга өгнө.',
      min:1.0, max:2.0, ramp:'iron' },
    { code:'S4', name:'Шаварлаг/гидроксилтой эрдэс', en:'Clay / hydroxyl',
      formula:'B11 / B12', expr:'B11 / B12',
      detects:'аргиллит (argillic), серицит (sericite), хлорит (chlorite) — ерөнхийд нь, хооронд нь ялгахгүй',
      note:'2.2 мкм орчмын OH шингээлт. Sentinel-2-ийн SWIR зурвас өргөн тул эрдсийг хооронд нь ялгах боломжгүй.',
      min:1.0, max:1.6, ramp:'clay' },
    { code:'S5', name:'Госсан', en:'Gossan',
      formula:'B11 / B04', expr:'B11 / B04',
      detects:'сульфидын исэлдлийн малгай (gossan)',
      note:'Төмрийн исэл ихтэй, ургамалгүй өндөрлөг гадаргуу.',
      min:1.0, max:2.5, ramp:'iron' },
    { code:'S6', name:'Төмөрлөг силикат', en:'Ferrous silicates',
      formula:'B12 / B11', expr:'B12 / B11',
      detects:'биотит (biotite), хлорит (chlorite), амфибол (amphibole)',
      note:'S4-ийн урвуу харьцаа; мафик чулуулаг, пропилит хувирал.',
      min:0.6, max:1.0, ramp:'turbo' }
  ];

  // Colour composites. Each channel is stretched between its own min and max.
  var RGB = [
    { code:'TC', name:'Байгалийн өнгө', en:'True colour',
      formula:'R = B04, G = B03, B = B02',
      ch:[ {expr:'B04', min:0, max:0.3}, {expr:'B03', min:0, max:0.3}, {expr:'B02', min:0, max:0.3} ] },
    { code:'SWIR', name:'Геологийн SWIR', en:'Geology SWIR',
      formula:'R = B12, G = B11, B = B02',
      ch:[ {expr:'B12', min:0, max:0.45}, {expr:'B11', min:0, max:0.45}, {expr:'B02', min:0, max:0.25} ] },
    { code:'RATIO', name:'Харьцааны RGB', en:'Ratio RGB',
      formula:'R = B11/B12, G = B04/B02, B = B11/B8A',
      ch:[ {expr:'B11 / B12', min:1.0, max:1.6}, {expr:'B04 / B02', min:1.0, max:2.5}, {expr:'B11 / B8A', min:1.0, max:2.0} ] }
  ];

  // Colour scales: stops from the low end (0) to the high end (1).
  var RAMPS = {
    turbo:[[48,18,59],[70,107,227],[40,187,236],[50,241,151],[164,252,60],[237,208,58],[251,128,34],[210,49,5],[122,4,3]],
    iron: [[255,255,204],[254,217,118],[253,141,60],[227,26,28],[128,0,38]],
    clay: [[247,252,253],[158,202,225],[107,174,214],[66,146,198],[8,81,156],[63,0,125]],
    gray: [[0,0,0],[255,255,255]]
  };

  var BAND_RE = /\bB(0[1-9]|1[0-2]|8A)\b/g;
  function bandsOf(expr){
    var m = String(expr).match(BAND_RE) || [];
    return m.filter(function(b, i){ return m.indexOf(b) === i; });
  }
  // The expression with band names read from a sample object, e.g. "s.B04 / s.B02".
  function sampleExpr(expr, v){ return String(expr).replace(BAND_RE, function(b){ return (v || 's') + '.' + b; }); }
  function byCode(code){
    for(var i=0;i<INDICES.length;i++) if(INDICES[i].code === code) return INDICES[i];
    for(var j=0;j<RGB.length;j++) if(RGB[j].code === code) return RGB[j];
    return null;
  }

  var api = { INDICES:INDICES, RGB:RGB, RAMPS:RAMPS, bandsOf:bandsOf, sampleExpr:sampleExpr, byCode:byCode };
  if(typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.AM_INDICES = api;
})(this);
