import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const SH = require('../js/sh-client.js');
const EV = require('../js/evalscript.js');

// ---- a minimal PNG encoder (CRC is not checked by the decoder) ----
function chunk(type, data){
  const b = Buffer.alloc(12 + data.length);
  b.writeUInt32BE(data.length, 0); b.write(type, 4, 'ascii'); data.copy(b, 8);
  return b;
}
function png(w, h, rgba, ch = 4, filterOf = (y) => y % 5){
  const stride = w * ch, raw = Buffer.alloc(h * (stride + 1));
  let prev = Buffer.alloc(stride);
  for(let y = 0; y < h; y++){
    const cur = Buffer.alloc(stride);
    for(let x = 0; x < w; x++) for(let c = 0; c < ch; c++) cur[x * ch + c] = rgba[(y * w + x) * 4 + c];
    const f = filterOf(y); raw[y * (stride + 1)] = f;
    for(let i = 0; i < stride; i++){
      const a = i >= ch ? cur[i - ch] : 0, up = prev[i], c = i >= ch ? prev[i - ch] : 0;
      let pred = 0;
      if(f === 1) pred = a; else if(f === 2) pred = up; else if(f === 3) pred = (a + up) >> 1;
      else if(f === 4){ const pa = Math.abs(up - c), pb = Math.abs(a - c), pc = Math.abs(a + up - 2 * c); pred = (pa <= pb && pa <= pc) ? a : (pb <= pc ? up : c); }
      raw[y * (stride + 1) + 1 + i] = (cur[i] - pred) & 255;
    }
    prev = cur;
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = ch === 4 ? 6 : 2;
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const rnd = (n, seed = 1) => { const a = new Uint8Array(n); let s = seed; for(let i = 0; i < n; i++){ s = (s * 1103515245 + 12345) >>> 0; a[i] = s >>> 24; } return a; };

test('decodePNG reads RGBA and RGB exactly with every filter type', async () => {
  const w = 37, h = 23, src = rnd(w * h * 4);
  const out = await SH.decodePNG(png(w, h, src));
  assert.equal(out.width, w); assert.deepEqual(Buffer.from(out.data), Buffer.from(src));
  const rgb = await SH.decodePNG(png(w, h, src, 3));
  for(let i = 0; i < w * h; i++){
    assert.deepEqual([...rgb.data.subarray(i * 4, i * 4 + 3)], [...src.subarray(i * 4, i * 4 + 3)]);
    assert.equal(rgb.data[i * 4 + 3], 255);
  }
});

test('summarize: percentiles and mask counts from packed samples', () => {
  const vals = Array.from({ length:100 }, (_, i) => 1 + i / 100); // 1.00 … 1.99
  const px = [];
  for(const v of vals){ const q = Math.round(v * 1000 + 8388608); px.push(q >> 16, (q >> 8) & 255, q & 255, 255); }
  px.push(0,0,0,20, 0,0,0,30, 0,0,0,30, 0,0,0,10);
  const st = SH.summarize(new Uint8Array(px));
  assert.equal(st.valid, 100); assert.equal(st.reasons[2], 1); assert.equal(st.reasons[3], 2); assert.equal(st.reasons[1], 1);
  assert.ok(Math.abs(st.validShare - 100 / 103) < 1e-12);
  assert.ok(Math.abs(st.lo - 1.0198) < 0.002 && Math.abs(st.hi - 1.9702) < 0.002, st.lo + ' ' + st.hi);
});

test('capabilities: layer names only (not style names), L2A/L1C/DEM found', () => {
  const xml = `<WMT_MS_Capabilities><Capability><Layer><Title>Root</Title>
    <Layer queryable="1"><Name>TRUE-COLOR-L1C</Name><Title>True color L1C</Title><Style><Name>default</Name></Style></Layer>
    <Layer queryable="1"><Name>NATURAL</Name><Title>Natural</Title><Abstract>Sentinel-2 L2A based</Abstract></Layer>
    <Layer queryable="1"><Name>DEM_COPERNICUS_30</Name><Title>Hillshade</Title></Layer>
    <Layer><Name>&lt;b&gt;</Name></Layer></Layer></Capability></WMT_MS_Capabilities>`;
  const c = SH.parseCapabilities(xml);
  assert.deepEqual(c.layers.map(l => l.name), ['TRUE-COLOR-L1C', 'NATURAL', 'DEM_COPERNICUS_30', '<b>']);
  assert.deepEqual(c.l2a.map(l => l.name), ['NATURAL']);
  assert.deepEqual(c.l1c.map(l => l.name), ['TRUE-COLOR-L1C']);
  assert.deepEqual(c.dem.map(l => l.name), ['DEM_COPERNICUS_30']);
  assert.equal(SH.pickLayer(c), 'NATURAL'); assert.equal(SH.pickLayer(c, 'TRUE-COLOR-L1C'), 'TRUE-COLOR-L1C');
  assert.equal(SH.pickLayer(c, 'GONE'), 'NATURAL'); assert.ok(SH.isL1C(c, 'TRUE-COLOR-L1C'));
});

test('error messages are specific', () => {
  assert.equal(SH.explain(401, '').kind, 'auth');
  assert.equal(SH.explain(403, '<ServiceException>Forbidden</ServiceException>').kind, 'auth');
  assert.equal(SH.explain(403, 'You have exceeded your processing units').kind, 'quota');
  assert.equal(SH.explain(429, '').kind, 'rate');
  assert.equal(SH.explain(400, '<![CDATA[Script failed: unknown band SCL]]>').kind, 'noscl');
  assert.equal(SH.explain(400, 'The requested resolution is too low: 300 meters per pixel').kind, 'resolution');
  assert.equal(SH.explain(400, 'Layer FOO does not exist').kind, 'layer');
  assert.equal(SH.explain(400, 'Failed to evaluate script! ReferenceError').kind, 'script');
  assert.equal(SH.explain(502, '').kind, 'server');
  assert.match(SH.explain(401, '').message, /Instance ID/);
});

function mockFetch(seq){
  const calls = [];
  const f = async (url) => {
    calls.push(url);
    const r = seq.shift();
    if(r instanceof Error) throw r;
    const headers = new Headers(r.headers || {});
    return new Response(r.body ?? '', { status:r.status || 200, headers });
  };
  f.calls = calls;
  return f;
}

test('fetchMap retries 429 with Retry-After, then succeeds', async () => {
  SH._reset();
  const img = png(2, 2, new Uint8Array(16).fill(255));
  const f = mockFetch([{ status:429, headers:{ 'Retry-After':'0.02' } }, { status:503 , headers:{ 'Retry-After':'0.02' } }, { body:img, headers:{ 'Content-Type':'image/png' } }]);
  let retries = 0;
  const blob = await SH.fetchMap('abc', { layer:'L', bbox:[1,2,3,4], width:2, height:2, time:'2024-01-01/2024-02-01', evalscript:'//VERSION=3' }, { fetch:f, onRetry:() => retries++ });
  assert.equal(retries, 2); assert.equal(f.calls.length, 3); assert.equal(blob.size, img.length);
  const u = new URL(f.calls[0]);
  assert.equal(u.searchParams.get('BBOX'), '1,2,3,4'); assert.equal(u.searchParams.get('MAXCC'), '10');
  assert.equal(atob(u.searchParams.get('EVALSCRIPT')), '//VERSION=3');
  assert.ok(u.pathname.endsWith('/ogc/wms/abc'));
});

test('fetchMap: 401 is not retried; XML with status 200 is an error', async () => {
  SH._reset();
  const f = mockFetch([{ status:401, body:'Unauthorized' }]);
  await assert.rejects(SH.fetchMap('k', { layer:'L', bbox:[0,0,1,1], width:1, height:1, time:'x', evalscript:'' }, { fetch:f }), e => e.kind === 'auth');
  assert.equal(f.calls.length, 1);
  const g = mockFetch([{ body:'<ServiceExceptionReport><ServiceException>Layer X does not exist</ServiceException></ServiceExceptionReport>', headers:{ 'Content-Type':'application/vnd.ogc.se_xml' } }]);
  await assert.rejects(SH.fetchMap('k', { layer:'L', bbox:[0,0,1,1], width:1, height:1, time:'x', evalscript:'' }, { fetch:g }), e => e.kind === 'layer');
});

test('sampleIndex end to end with a mocked service', async () => {
  SH._reset();
  const w = 64, h = 32, px = new Uint8Array(w * h * 4);
  for(let i = 0; i < w * h; i++){
    if(i % 10 === 0){ px[i * 4 + 3] = 20; continue; } // cloud
    const v = 1 + (i % 100) / 100, q = Math.round(v * 1000 + 8388608);
    px.set([q >> 16, (q >> 8) & 255, q & 255, 255], i * 4);
  }
  const f = mockFetch([{ body:png(w, h, px), headers:{ 'Content-Type':'image/png' } }]);
  const st = await SH.sampleIndex('k', { layer:'L', bbox:[106, 47, 106.2, 47.1], time:'t', script:{ code:'S4' } }, { fetch:f });
  assert.equal(st.reasons[2], Math.ceil(w * h / 10)); assert.ok(st.lo > 1 && st.hi < 2);
  const es = atob(new URL(f.calls[0]).searchParams.get('EVALSCRIPT'));
  assert.equal(es, EV.build({ code:'S4', kind:'sample' }));
});

test('sampleWindow stays under the 200 m/px limit', () => {
  const small = SH.sampleWindow([106, 47, 106.1, 47.05]);
  assert.ok(!small.cut && small.mPerPx <= 190);
  const big = SH.sampleWindow([100, 42, 112, 50]); // whole region
  assert.ok(big.cut && big.mPerPx <= 190 && big.width <= 512 && big.height <= 512);
  const lat = (big.bbox[1] + big.bbox[3]) / 2;
  assert.ok(Math.abs((big.bbox[0] + big.bbox[2]) / 2 - 106) < 1e-9 && Math.abs(lat - 46) < 1e-9);
});

test('harmonize judgement', () => {
  const mk = (p1, valid = 1000) => ({ p1, valid });
  assert.equal(SH.judgeHarmonize(mk(0.02)).state, 'ok');
  assert.equal(SH.judgeHarmonize(mk(0.11)).state, 'suspect');
  assert.equal(SH.judgeHarmonize(mk(0.075)).state, 'unclear');
  assert.equal(SH.judgeHarmonize(mk(0.02, 10)).state, 'unknown');
});

test('PU estimate grows with the median composite', () => {
  const one = SH.estimatePU({ bands:7, tiles:12 });
  const med = SH.estimatePU({ bands:7, tiles:12, median:true, years:5, months:3 });
  assert.ok(Math.abs(one - 12 * 7 / 3) < 1e-9); assert.equal(med, one * 5 * 3 * 8);
});

test('key shape check', () => {
  assert.ok(SH.validKeyShape('0f1e2d3c-4b5a-6978-8796-a5b4c3d2e1f0'));
  assert.ok(!SH.validKeyShape('hello'));
});
