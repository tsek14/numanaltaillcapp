// node --test webapps/altermap/tests
// Runs the generated evalscripts in Node on hand-made pixels.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const IDX = require('../js/indices.js');
const EV = require('../js/evalscript.js');

function load(opts){
  const src = EV.build(opts);
  const f = new Function(src + '\nreturn { setup, evaluatePixel, pre: typeof preProcessScenes === "function" ? preProcessScenes : null };');
  return Object.assign(f(), { src });
}
// Bare rock: no vegetation, no water.
const ROCK = { B02:0.10, B03:0.13, B04:0.18, B08:0.22, B8A:0.23, B11:0.32, B12:0.25, SCL:5, CLM:0, dataMask:1 };
const px = (o) => Object.assign({}, ROCK, o);
const sample = (s, o) => { const r = load(Object.assign({ kind:'sample' }, o)).evaluatePixel(s); return EV.decodeSample(...r); };

test('every index formula evaluates to the documented ratio', () => {
  const want = { S1:0.18/0.10, S2:0.25/0.23 + 0.13/0.18, S3:0.32/0.23, S4:0.32/0.25, S5:0.32/0.18, S6:0.25/0.32 };
  for(const d of IDX.INDICES){
    const r = sample(ROCK, { code:d.code });
    assert.equal(r.reason, 0, d.code);
    assert.ok(Math.abs(r.value - want[d.code]) < 0.0006, d.code + ' ' + r.value + ' vs ' + want[d.code]);
  }
});

test('formula text and computed expression are the same string', () => {
  for(const d of IDX.INDICES) assert.equal(d.formula, d.expr, d.code);
});

test('setup lists exactly the bands needed', () => {
  const s = load({ code:'S4' }).setup();
  assert.deepEqual(s.input[0].bands, ['B03','B04','B08','B11','B12','SCL','dataMask']);
  assert.equal(s.mosaicking, 'SIMPLE');
  const n = load({ code:'S4', maskVeg:false, maskWater:false, cloud:'clm' }).setup();
  assert.deepEqual(n.input[0].bands, ['B11','B12','CLM','dataMask']);
});

test('masks: SCL classes, NDVI threshold, NDWI, dataMask, division by zero', () => {
  for(const c of [0,1,3,6,8,9,10,11]) assert.equal(sample(px({ SCL:c }), { code:'S1' }).reason, 2, 'SCL ' + c);
  for(const c of [2,4,5,7]) assert.equal(sample(px({ SCL:c }), { code:'S1' }).reason, 0, 'SCL ' + c);
  // NDVI = (0.40-0.10)/(0.50) = 0.6
  const veg = px({ B04:0.10, B08:0.40 });
  assert.equal(sample(veg, { code:'S1' }).reason, 3);
  assert.equal(sample(veg, { code:'S1', ndviMax:0.7 }).reason, 0, 'threshold is a parameter');
  assert.equal(sample(veg, { code:'S1', maskVeg:false }).reason, 0);
  // NDWI = (0.13-0.05)/0.18 > 0
  assert.equal(sample(px({ B08:0.05 }), { code:'S1' }).reason, 4);
  assert.equal(sample(px({ dataMask:0 }), { code:'S1' }).reason, 1);
  assert.equal(sample(px({ B02:0 }), { code:'S1' }).reason, 5, 'x/0');
  assert.equal(sample(px({ B11:0, B12:0 }), { code:'S4', maskVeg:false, maskWater:false }).reason, 5, '0/0');
  assert.equal(sample(px({ CLM:1 }), { code:'S1', cloud:'clm' }).reason, 2);
  assert.equal(sample(px({ SCL:9 }), { code:'S1', cloud:'none' }).reason, 0);
});

test('index colouring: transparent when masked, ramp ends at min and max', () => {
  const f = load({ code:'S1', min:1, max:2.5 });
  assert.deepEqual(f.evaluatePixel(px({ SCL:9 })), [0,0,0,0]);
  const ramp = IDX.RAMPS.iron;
  const lo = f.evaluatePixel(px({ B02:0.36 })); // 0.5 < min → first colour
  const hi = f.evaluatePixel(px({ B02:0.06 })); // 3 > max → last colour
  assert.deepEqual(lo.map(v => Math.round(v * 255)), [...ramp[0], 255]);
  assert.deepEqual(hi.map(v => Math.round(v * 255)), [...ramp[ramp.length - 1], 255]);
  const hide = load({ code:'S1', min:1, max:2.5, belowMin:'hide' });
  assert.deepEqual(hide.evaluatePixel(px({ B02:0.36 })), [0,0,0,0]);
});

test('rgb composites stretch each channel', () => {
  for(const d of IDX.RGB){
    const v = load({ kind:'rgb', code:d.code }).evaluatePixel(ROCK);
    assert.equal(v.length, 4); assert.equal(v[3], 1, d.code);
    v.slice(0, 3).forEach(x => assert.ok(x >= 0 && x <= 1, d.code));
  }
  const tc = load({ kind:'rgb', code:'TC' }).evaluatePixel(ROCK);
  assert.ok(Math.abs(tc[0] - 0.18 / 0.3) < 1e-9);
});

test('mask view colours each reason differently', () => {
  const f = load({ kind:'mask', code:'S1' });
  const seen = [px({}), px({ dataMask:0 }), px({ SCL:8 }), px({ B04:0.1, B08:0.4 }), px({ B08:0.05 }), px({ B02:0 })]
    .map(s => JSON.stringify(f.evaluatePixel(s)));
  assert.equal(new Set(seen).size, 6);
  assert.equal(seen[0], JSON.stringify([0,0,0,0]));
});

test('median composite: months filter, cloud-free median per band', () => {
  const f = load({ code:'S4', composite:'median', months:[8,9,10] });
  assert.equal(f.setup().mosaicking, 'ORBIT');
  const orbits = ['2021-07-30','2021-08-01','2022-09-15','2023-10-31','2023-11-01'].map(d => ({ dateFrom:d + 'T00:00:00Z' }));
  const kept = f.pre({ scenes:{ orbits } }).scenes.orbits.map(o => o.dateFrom.slice(0, 10));
  assert.deepEqual(kept, ['2021-08-01','2022-09-15','2023-10-31']);
  const s = sample;
  const g = load({ kind:'sample', code:'S4', composite:'median' });
  const obs = [px({ B11:0.30 }), px({ B11:0.40 }), px({ B11:0.35 }), px({ B11:0.90, SCL:9 }), px({ dataMask:0, B11:5 })];
  const r = EV.decodeSample(...g.evaluatePixel(obs));
  assert.ok(Math.abs(r.value - 0.35 / 0.25) < 0.0006, String(r.value));
  assert.equal(EV.decodeSample(...g.evaluatePixel([px({ SCL:9 })])).reason, 2);
  assert.equal(EV.decodeSample(...g.evaluatePixel([px({ dataMask:0 })])).reason, 1);
  assert.equal(EV.decodeSample(...g.evaluatePixel([])).reason, 1);
});

test('sample packing round-trips negative and large values', () => {
  for(const v of [-12.345, 0, 0.001, 1.234, 7999.999]){
    const r = sample(px({}), { kind:'sample', expr:'B02 * 0 + ' + v, maskVeg:false, maskWater:false });
    assert.ok(Math.abs(r.value - v) < 0.0006, v + ' → ' + r.value);
  }
});

test('expressions cannot carry arbitrary code', () => {
  assert.throws(() => EV.build({ kind:'sample', expr:'B04; fetch("x")' }));
  assert.throws(() => EV.build({ kind:'sample', expr:'1 + 2' }));
  assert.throws(() => EV.build({ kind:'index', code:'S1', min:'abc' }));
  assert.throws(() => EV.build({ code:'S1', composite:'median', months:[] }));
});

test('every config entry is complete', () => {
  const codes = new Set();
  for(const d of IDX.INDICES){
    for(const k of ['code','name','en','formula','expr','detects','min','max','ramp']) assert.ok(d[k] !== undefined && d[k] !== '', d.code + '.' + k);
    assert.ok(d.min < d.max); assert.ok(IDX.RAMPS[d.ramp]); assert.ok(!codes.has(d.code)); codes.add(d.code);
  }
  for(const d of IDX.RGB){ assert.equal(d.ch.length, 3); d.ch.forEach(c => assert.ok(c.min < c.max)); }
});

test('scripts are ASCII, so btoa() can send them in the WMS URL', () => {
  for(const d of [...IDX.INDICES, ...IDX.RGB]) for(const kind of ['index','rgb','mask','sample']) for(const composite of ['leastcc','median']){
    if((kind === 'rgb') !== !!d.ch) continue;
    const src = EV.build({ kind, code:d.code, composite });
    assert.ok(/^[\x09\x0a\x20-\x7e]*$/.test(src), d.code + ' ' + kind);
  }
});
