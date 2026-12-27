// Nomos: kurgusal Model BM kriz haritasi. SPEC-v17 6 (kol D): cevrimdisi altligin karasi (public/js/offline-base.js).
// Zararsiz arayuz kodu. Kara, countries.js'in zaten ayristirdigi ozgun Natural Earth verisinin dis halkalarindan tek bir
// duz L.polygon olarak kurulur (U-19): cizgisiz, etkilesimsiz, kendi L.canvas({ pane: 'zLand' }) ciziciyle. Komite
// degisiklikleri (ilhak, bolme, gizli ulke) altliga karismaz: kaynak yalniz statik veridir. Sahte Leaflet ile sinanir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';

const ROOT = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});
const read = (rel) => fs.readFileSync(new URL(rel, ROOT), 'utf8').replace(/\r\n/g, '\n');
function memoryStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } };
}
globalThis.localStorage = memoryStorage();
globalThis.localStorage.setItem('nomos.lang', 'tr');

const OB = await import('../../public/js/offline-base.js');

const sq = (x, y, s = 1) => [[x, y], [x + s, y], [x + s, y + s], [x, y + s], [x, y]];

function fakeL() {
  const made = { canvas: [], polygon: [], group: [] };
  const L = {
    canvas(o) { const c = { kind: 'canvas', options: o }; made.canvas.push(c); return c; },
    polygon(latlngs, o) { const p = { kind: 'polygon', latlngs, options: o }; made.polygon.push(p); return p; },
    featureGroup() {
      const g = { kind: 'group', layers: [], addLayer(l) { this.layers.push(l); return this; } };
      made.group.push(g);
      return g;
    },
  };
  return { L, made };
}

test('buildLandRings: yalniz dis halkalar; Polygon ve MultiPolygon; ic halka, kisa ve gecersiz halka atlanir', () => {
  const feats = [
    { id: 'AAA', geometry: { type: 'Polygon', coordinates: [sq(0, 0, 10), sq(2, 2, 1)] } }, // ic halka (baska ulke)
    { id: 'BBB', geometry: { type: 'MultiPolygon', coordinates: [[sq(20, 0)], [sq(30, 0), sq(30.2, 0.2, 0.1)]] } },
    { id: 'CCC', geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [0, 0]]] } }, // 4 koseden kisa
    { id: 'DDD', geometry: { type: 'Point', coordinates: [1, 1] } },
    { id: 'EEE', geometry: null },
    { id: 'ATA', geometry: { type: 'Polygon', coordinates: [sq(-180, -90, 360)] } },
    { id: 'FFF', geometry: { type: 'Polygon', coordinates: [[[0, 0], ['x', 1], [1, 1], [0, 0]]] } }, // sayi olmayan kose
  ];
  const rings = OB.buildLandRings(feats);
  assert.equal(rings.length, 4);
  assert.deepEqual(rings[0], sq(0, 0, 10));
  assert.deepEqual(rings[1], sq(20, 0));
  assert.deepEqual(rings[2], sq(30, 0));
  assert.deepEqual(rings[3], sq(-180, -90, 360), 'Antarktika dahil');
  // forEachBaseFeature bicimindeki yineleyiciyi de alir
  const viaFn = OB.buildLandRings((fn) => feats.forEach((f) => fn(f, f.id)));
  assert.deepEqual(viaFn, rings);
});

test('landLatLngs: her halka ayri cokgen (cok parcali bicim), enlem-boylam sirasi', () => {
  const ll = OB.landLatLngs([sq(10, 40)]);
  assert.deepEqual(ll, [[[[40, 10], [40, 11], [41, 11], [41, 10], [40, 10]]]]);
});

test('gercek veri: 1.620 dis halka, hepsi ayni yonde (nonzero dolgu birlesim verir)', () => {
  const gj = JSON.parse(fs.readFileSync(new URL('public/data/countries-50m.geojson', ROOT), 'utf8'));
  const feats = gj.features.filter((f) => (f.id || (f.properties && f.properties.code)) && f.geometry);
  const rings = OB.buildLandRings(feats);
  let polys = 0;
  for (const f of feats) polys += f.geometry.type === 'Polygon' ? 1 : f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates.length : 0;
  assert.equal(rings.length, 1620);
  assert.equal(rings.length, polys, 'cokgen basina tek halka: ic halkalar alinmadi');
  const area = (r) => { let s = 0; for (let i = 0; i < r.length - 1; i++) s += r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1]; return s; };
  const signs = new Set(rings.map((r) => Math.sign(area(r))));
  assert.equal(signs.size, 1, 'butun halkalar ayni yonde');
});

test('landOptions: cizgisiz, etkilesimsiz, zLand bolmesi, nonzero, tek notr renk, kendi cizici', () => {
  const r = { kind: 'canvas' };
  const o = OB.landOptions(r, '#2a3140');
  assert.equal(o.pane, 'zLand');
  assert.equal(o.renderer, r);
  assert.equal(o.stroke, false);
  assert.equal(o.interactive, false);
  assert.equal(o.fill, true);
  assert.equal(o.fillOpacity, 1);
  assert.equal(o.fillColor, '#2a3140');
  assert.equal(o.fillRule, 'nonzero');
  assert.equal(o.pmIgnore, true);
  assert.equal(o.snapIgnore, true);
  assert.match(o.attribution, /Natural Earth/);
});

test('createOfflineBase: ulke verisi hazirsa tek L.polygon, kendi L.canvas({ pane: zLand }); halkalar bir kez kurulur', async () => {
  const { L, made } = fakeL();
  let loads = 0; let iter = 0;
  const feats = [{ id: 'AAA', geometry: { type: 'Polygon', coordinates: [sq(0, 0)] } }, { id: 'BBB', geometry: { type: 'Polygon', coordinates: [sq(5, 5)] } }];
  const countries = { countriesReady: () => true, forEachBaseFeature: (fn) => { iter += 1; feats.forEach((f) => fn(f, f.id)); } };
  const base = OB.createOfflineBase({ L, landColor: (v) => (v === 'dark' ? '#2a3140' : '#ecebe6'), loadCountries: async () => { loads += 1; return countries; }, onCountriesLoaded: () => () => {} });
  const [g1] = base.layers('dark');
  await base.ready();
  assert.equal(g1.kind, 'group', 'setBasemap bringToBack icin featureGroup');
  assert.equal(g1.layers.length, 1);
  const p = g1.layers[0];
  assert.equal(p.kind, 'polygon');
  // v17 duzeltme R3-7: iki halka x uc dunya kopyasi (-360, 0, +360), yine tek cokgen
  assert.equal(p.latlngs.length, 2 * OB.WORLD_SHIFTS.length, 'butun halkalar tek cokgende');
  assert.equal(p.options.fillColor, '#2a3140');
  assert.equal(made.canvas.length, 1);
  assert.equal(made.canvas[0].options.pane, 'zLand');
  assert.equal(p.options.renderer, made.canvas[0]);
  const [g2] = base.layers('light');
  await base.ready();
  assert.equal(g2.layers[0].options.fillColor, '#ecebe6');
  assert.equal(made.canvas.length, 1, 'cizici tek');
  assert.equal(iter, 1, 'ulke verisi bir kez dolasildi');
  assert.ok(loads >= 1);
});

test('createOfflineBase: ulke verisi henuz yoksa katman bos eklenir, countriesLoaded gelince dolar', async () => {
  const { L } = fakeL();
  let ready = false; let cb = null;
  const countries = { countriesReady: () => ready, forEachBaseFeature: (fn) => fn({ id: 'AAA', geometry: { type: 'Polygon', coordinates: [sq(0, 0)] } }, 'AAA') };
  const base = OB.createOfflineBase({ L, landColor: () => '#111111', loadCountries: async () => countries, onCountriesLoaded: (fn) => { cb = fn; return () => { cb = null; }; } });
  const [g] = base.layers('dark');
  await base.ready();
  assert.equal(g.layers.length, 0, 'deniz zemini zaten gorunur, kara bekler');
  assert.equal(typeof cb, 'function');
  ready = true;
  cb(1);
  await base.ready();
  assert.equal(g.layers.length, 1);
});

test('gizlilik: kara yalniz statik veriden; offline-base komite durumunu okumaz, countries.js ozgun haritayi yineler', () => {
  const src = read('public/js/offline-base.js');
  for (const bad of ['store.raw', 'getState', 'countryView', 'overrides', 'visibility', 'raw.countries', 'state.countries', 'getCountry']) assert.equal(src.includes(bad), false, bad);
  assert.equal(/_updatePath|_parts|_renderer|LandPath|extend\(/.test(src), false, 'Leaflet ic API yok (U-19)');
  // v19: countries.js bolundu. forEachBaseFeature / countriesReady countries-core.js'in sonunda; olumsuz iddialar
  // (ozgun feature degismez, features yalniz yuklemede yazilir) butun countries dosyalarinin birlesimine bakar.
  const core = read('public/js/countries-core.js');
  const c = ['countries', 'countries-core', 'countries-geo', 'countries-draft', 'countries-labels', 'countries-border',
    'countries-transfer', 'countries-splitmerge', 'countries-capitals'].map((n) => read(`public/js/${n}.js`)).join('\n');
  const fe = core.slice(core.indexOf('export function forEachBaseFeature'));
  assert.match(fe, /for \(const \[code, f\] of features\) fn\(f, code\)/);
  assert.match(fe, /export function countriesReady\(\) \{\s*return loaded;/);
  assert.equal(/features\.get\([^)]*\)\.geometry\s*=/.test(c), false, 'ozgun feature degistirilmiyor');
  assert.equal(/features\.set\(/.test(c.replace(/features\.set\(code, f\);/, '')), false, 'features yalniz yuklemede yazilir');
});

test('ulke degisikligi olan komitede kara statik veriyle ayni; delege ve Kriz Masasi ayni girdiyi verir', () => {
  // countries.js features haritasi yuklemede kurulur ve degismez; komite gecersiz kilmalari ayri tutulur (overrides).
  // Buradan, kim bakarsa baksin buildLandRings'e ayni ozgun nesneler gider: iki ayri "goz" ayni sonucu almali.
  const gj = JSON.parse(fs.readFileSync(new URL('public/data/countries-50m.geojson', ROOT), 'utf8'));
  const feats = gj.features.filter((f) => f.geometry);
  const admin = OB.buildLandRings(feats);
  const delegate = OB.buildLandRings(feats.map((f) => f));
  assert.deepEqual(delegate, admin);
  // ilhak edilip haritadan kaldirilan ulke (ornek: LBN) karadan dusmez: kara ulke listesinden degil veriden gelir
  const lbn = feats.find((f) => (f.id || f.properties.code) === 'LBN');
  assert.ok(lbn);
  const ring = lbn.geometry.type === 'Polygon' ? lbn.geometry.coordinates[0] : lbn.geometry.coordinates[0][0];
  assert.ok(admin.some((r) => r === ring || JSON.stringify(r) === JSON.stringify(ring)));
});
