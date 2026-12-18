// The shared plain scripts (webapps/shared) run in a sandbox, as a page would load them.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const ctx = vm.createContext({ Math, Number, String, Array, Object, JSON, isFinite, parseFloat, DOMParser: undefined });
for(const f of ['geo-area.js', 'geo-coords.js', 'geo-io.js'])
  vm.runInContext(fs.readFileSync(new URL('../../shared/' + f, import.meta.url), 'utf8'), ctx, { filename: f });

// Closed-form ellipsoid area between two parallels (reference, independent of the app code).
function bandArea(lat1, lat2, dLonDeg){
  const a = 6378137, f = 1 / 298.257223563, e2 = f * (2 - f), e = Math.sqrt(e2), b2 = a * a * (1 - e2);
  const g = (p) => { const s = Math.sin(p * Math.PI / 180); return s / (1 - e2 * s * s) + Math.log((1 + e * s) / (1 - e * s)) / (2 * e); };
  return dLonDeg * Math.PI / 180 * b2 / 2 * (g(lat2) - g(lat1));
}
const box = (x0, y0, x1, y1) => ({ type:'Polygon', coordinates:[[[x0,y0],[x1,y0],[x1,y1],[x0,y1],[x0,y0]]] });

test('geoAreaM2 matches the closed-form ellipsoid area of a small cell', () => {
  for(const lat of [0, 30, 47.5, 60]){
    const got = ctx.geoAreaM2(box(106, lat, 106.01, lat + 0.01));
    const want = bandArea(lat, lat + 0.01, 0.01);
    assert.ok(Math.abs(got / want - 1) < 1e-6, lat + ': ' + got + ' vs ' + want);
  }
});

test('holes are subtracted, collections add up', () => {
  const outer = box(106, 47, 106.1, 47.1).coordinates[0];
  const hole = box(106.02, 47.02, 106.05, 47.05).coordinates[0];
  const a = ctx.geoAreaM2({ type:'Polygon', coordinates:[outer, hole] });
  assert.ok(Math.abs(a - (ctx.geoAreaM2(box(106,47,106.1,47.1)) - ctx.geoAreaM2(box(106.02,47.02,106.05,47.05)))) < 1e-6);
  const fc = { type:'FeatureCollection', features:[{ type:'Feature', geometry:box(0,0,0.01,0.01) }, { type:'Feature', geometry:box(1,1,1.01,1.01) }] };
  assert.ok(Math.abs(ctx.geoAreaM2(fc) - ctx.geoAreaM2(box(0,0,0.01,0.01)) - ctx.geoAreaM2(box(1,1,1.01,1.01))) < 1e-6);
});

test('UTM: known values and round trip', () => {
  const eq = ctx.latLngToUTM(0, 105);
  assert.equal(eq.zone, 48); assert.ok(Math.abs(eq.easting - 500000) < 1e-6); assert.ok(Math.abs(eq.northing) < 1e-6);
  const cm = ctx.latLngToUTM(45, 105); // 0.9996 × meridian arc to 45°
  assert.ok(Math.abs(cm.northing - 4982950.4) < 1, String(cm.northing));
  for(const [lat, lng] of [[47.918, 106.917], [49.162, 107.2007], [43.5, 91.2], [-33.9, 18.4]]){
    const u = ctx.latLngToUTM(lat, lng);
    const back = ctx.utmToLatLng(u.zone, u.hemi, u.easting, u.northing);
    assert.ok(Math.abs(back.lat - lat) < 1e-7 && Math.abs(back.lng - lng) < 1e-7, lat + ',' + lng);
  }
  assert.equal(ctx.latLngToUTM(47.9, 106.9).band, 'T'); assert.equal(ctx.latLngToUTM(48.1, 106.9).band, 'U');
});

test('coordinate formats keep two-digit integer parts', () => {
  assert.equal(ctx.formatPoint({ lat:49.16207, lng:107.20067 }, 'dms', 2), '49°09′43.45″N, 107°12′02.41″E');
  assert.match(ctx.fmtDM(7.5, true, 3), /^07°30\.000′N$/);
});
