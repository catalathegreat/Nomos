// Nomos: kurgusal Model BM kriz haritasi; zararsiz egitim yazilimi. SPEC-v46 K7 (TO-01): cizgiyle bolunen ulkede iller aktarilabilir. Bolme
// sonucu sunucunun sakladigi bicimde (6 hane) ve kirintisizdir; kirinti il aktarmayi reddettirmez. Gercek taban ve il dosyalariyla.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import * as turfNs from '@turf/turf';

const ROOT = new URL('../../', import.meta.url);
registerHooks({ resolve: (s, c, next) => next(s.startsWith('/shared/') ? new URL(`.${s}`, ROOT).href : s, c) });
globalThis.window = globalThis;
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.addEventListener = () => {};
globalThis.document = { documentElement: {}, body: {}, head: {}, createElement: () => ({ style: {}, classList: { add() {}, remove() {} } }), getElementById: () => null, addEventListener() {} };
globalThis.turf = turfNs;
const { splitGeometry, settleBorder } = await import('../../public/js/countries-geo.js');
const { transferProvinces, polygonsOf, areaOf, CRUMB_M2 } = await import('../../public/js/province-transfer.js');
const { normalizeGeometry } = await import('../../shared/schema.js');

const json = (rel) => JSON.parse(fs.readFileSync(new URL(`public/data/${rel}`, ROOT), 'utf8'));
const BASE = new Map(json('countries-il.geojson').features.map((f) => [f.id, f.geometry]));
const saved = (g) => normalizeGeometry(g, ['Polygon', 'MultiPolygon']); // sunucunun sakladigi
const ringArea = (r) => turfNs.area(turfNs.polygon([r]));
const crumbs = (g) => polygonsOf(g).flatMap((p) => p.filter((r) => ringArea(r) < CRUMB_M2)).length;
const others = (code) => [...BASE].filter(([k]) => k !== code).map(([key, geom]) => ({ key, geom }));
const give = (f, sides, to) => transferProvinces({ provinces: [{ code: f.id, geom: f.geometry }], sides, receiver: { key: to, geom: BASE.get(to) } });

// Duzeltmeden once bu cizgilerde illerin cogu "kirinti" diye reddediliyordu (SYR 13/15, IRQ 14/18, UKR 14/25, DEU 10/16)
const LINES = [
  ['SYR', 'TUR', [[37.83643, 31], [37.83643, 34.5], [37.83643, 38]]],
  ['IRQ', 'SYR', [[44.26192, 28], [44.94247, 33], [45.62303, 38]]],
  ['DEU', 'POL', [[9.5, 46], [10.6, 51], [11.7, 56]]],
  // egik uzun cizgi: il kesilince kenarin kuresel alan olcusu oynar, cizgi boyundaki iller "alan" diye reddediliyordu
  ['HUN', 'SVK', [[14.1, 45.1], [19.4, 47.2], [24.7, 49.3]]],
];

test('cizgiyle bolunen ulke: iki parca 6 hanede kirintisiz, alan korunur; her il aktarilabilir', () => {
  for (const [code, to, line] of LINES) {
    const whole = BASE.get(code);
    const { keep, leave } = splitGeometry(whole, { type: 'LineString', coordinates: line });
    const [a, b] = [saved(keep), saved(leave)];
    for (const [x, raw] of [[a, keep], [b, leave]]) assert.deepEqual(x.coordinates, raw.coordinates, `${code}: sunucunun yuvarlamasi siniri degistirmez`);
    assert.ok(crumbs(a) + crumbs(b) <= crumbs(whole), `${code}: yeni kirinti yok`);
    assert.ok(Math.abs(areaOf(a) + areaOf(b) - areaOf(whole)) < areaOf(whole) * 1e-5, `${code} alan`); // uzun kenar bolununce kuresel alan olcusu bu kadar oynar
    const sides = [...others(code), { key: code, geom: a }, { key: 'yeni', geom: b }];
    const no = json(`admin1/${code}.json`).features.map((f) => [f.id, give(f, sides, to)]).filter(([, r]) => !r.ok).map(([id, r]) => `${id} ${r.why}`);
    assert.deepEqual(no, [], code);
  }
});

test('eski kayitta kalmis kirintili sinir da il aktarmayi kilitlemez: uzaktaki kirinti atilir, alici temiz', () => {
  // Suriye'nin guney sinirinda kendine degen 0,02 km2'lik ilmek: yeni hesapta ayri parcaya donusur
  const syr = BASE.get('SYR');
  const ring = polygonsOf(syr)[0][0];
  const i = ring.findIndex((c) => c[1] < 33 && c[0] > 37);
  const [x, y] = ring[i];
  const loop = [[x, y], [x + 0.0015, y - 0.0015], [x - 0.0015, y - 0.0015], [x, y]];
  const bad = { type: 'Polygon', coordinates: [[...ring.slice(0, i), ...loop, ...ring.slice(i + 1)]] };
  const sides = [...others('SYR'), { key: 'SYR', geom: bad }];
  const idlib = json('admin1/SYR.json').features.find((f) => f.id === 'SYR-140');
  const r = give(idlib, sides, 'TUR');
  assert.ok(r.ok, r.why);
  assert.equal(crumbs(r.receiverGeom) <= crumbs(BASE.get('TUR')), true);
  assert.equal(crumbs(r.givers.find((g) => g.key === 'SYR').geom), 0);
});

test('settleBorder: dokunulmayan parca ve kucuk adacik aynen kalir; yeni kirinti ve kirinti delik gider; hesaplanamayan sinir oldugu gibi doner', () => {
  const sq = (x, y, s) => [[x, y], [x + s, y], [x + s, y + s], [x, y + s], [x, y]];
  const base = { type: 'MultiPolygon', coordinates: [[sq(30, 30, 1)], [sq(40, 30, 0.001)]] }; // ikincisi 0,01 km2'lik eski adacik
  const next = { type: 'MultiPolygon', coordinates: [[sq(30, 30, 0.5), sq(30.2, 30.2, 0.001)], [sq(40, 30, 0.001)], [sq(45, 30, 0.001)]] };
  const out = settleBorder(next, base);
  assert.deepEqual(polygonsOf(out).map((p) => p.length), [1, 1]);
  assert.deepEqual(polygonsOf(out)[1], [sq(40, 30, 0.001).map(([a, b]) => [Math.round(a * 1e6) / 1e6, Math.round(b * 1e6) / 1e6])]);
  assert.equal(settleBorder(base, base), base);
  const broken = { type: 'Polygon', coordinates: [[[0, 0], [NaN, 1], [1, 1], [0, 0]]] };
  assert.equal(settleBorder(broken, base), broken);
});
