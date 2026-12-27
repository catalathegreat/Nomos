// Nomos: kurgusal Model BM kriz haritasi; zararsiz egitim yazilimi. SPEC-v30 duzeltme 2 (dogrula-arayuz-1 K-1, K-3;
// dogrula-kod-1 K1, K3):
// - surukleme 180'i gecince (Leaflet worldCopyJump merkezi 360 derece atlatir) cizim katmanlari o an yeni kopyaya gecer:
//   world-jump.js atlama aninda bir kez moveend yayar; suruklemenin geri kalaninda, setView'da ve ucusta is yok.
// - 180'de kesik bicimli cokgen (seamOffsets, seamDrawGeometry) cizim icin dikissiz, saklanan geometri ayni.
// - il aktarmada Cukotka'nin alici listesi: "sinir komsusu" yalniz gercek temas; Kanada, Gronland, Iskandinavya degil.
// - kaynak sozlesmesi: map.js atlama dinleyicisini kurar; toprak aktarma onizlemesi dikissiz.
// Sahne: v25-komutanlik-ortak.js (sahte DOM ve store) ve kucuk sahte Leaflet (poligon, grup).
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as turfNs from '@turf/turf';
import { ctx, setWorld, map } from '../yardimcilar/v25-komutanlik-ortak.js';

globalThis.turf = turfNs;
const ROOT = new URL('../../', import.meta.url);
const DATA = new URL('../../public/data/', import.meta.url);
const fileText = (rel) => fs.readFileSync(new URL(rel, DATA), 'utf8');
const read = (rel) => fs.readFileSync(new URL(rel, ROOT), 'utf8').replace(/\r\n/g, '\n');
globalThis.fetch = async (url) => {
  const m = /\/data\/(countries-50m\.geojson|countries-il\.geojson|admin1\/[A-Z]{3}\.json|admin1\/index\.json)$/.exec(String(url));
  if (!m) return { ok: false, status: 404, json: async () => ({}) };
  const body = JSON.parse(fileText(m[1]));
  return { ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) };
};
globalThis.requestAnimationFrame = () => 0;
globalThis.cancelAnimationFrame = () => {};
globalThis.getComputedStyle = () => ({ getPropertyValue: () => '' });
document.head = document.head || document.createElement('head');

class Poly {
  constructor(ll, options) { this.ll = ll; this.options = options || {}; this.h = {}; }
  on(n, fn) { (this.h[n] ||= []).push(fn); return this; }
  setLatLngs(ll) { this.ll = ll; return this; }
  getLatLngs() { return this.ll; }
  setStyle(st) { this.style = st; return this; }
  bringToFront() { return this; }
}
L.canvas = () => ({});
L.polygon = (ll, o) => new Poly(ll, o);
L.layerGroup = () => {
  const s = new Set();
  return { addTo() { return this; }, addLayer(l) { s.add(l); return this; }, removeLayer(l) { s.delete(l); return this; }, hasLayer: (l) => s.has(l), clearLayers() { s.clear(); }, remove() {}, layers: s };
};
L.latLng = (a, b) => (typeof a === 'object' ? a : { lat: a, lng: b });

const handlers = {};
map.on = function on(names, fn) { for (const n of names.split(' ')) (handlers[n] ||= []).push(fn); return this; };
map.getCenter = () => ({ lat: 60, lng: 170 });
map.getBounds = () => ({ getWest: () => 140, getEast: () => 200 });
map.flyToBounds = () => {};
map.fitBounds = () => {};
const wait = (ms = 5) => new Promise((r) => { setTimeout(r, ms); });

let core;
before(async () => {
  setWorld({ items: [] });
  (await import('../../public/js/render.js')).initRender(ctx());
  core = await import('../../public/js/countries-core.js');
  core.initCountries({ ...ctx(), map });
  for (let i = 0; i < 200 && !core.countriesReady(); i++) await wait(10);
  assert.ok(core.countriesReady(), 'ulke katmani yuklendi');
});

// ---------------------------------------------------------------- K-1: surukleme sirasinda dunya atlamasi
// Leaflet benzeri olay yayan sahte harita: on/off/fire; merkez testten
function fakeMap() {
  const h = {};
  const m = {
    lng: 170,
    fired: [],
    on(n, fn) { (h[n] ||= []).push(fn); return this; },
    off(n, fn) { h[n] = (h[n] || []).filter((x) => x !== fn); return this; },
    fire(n, data = {}) { if (n === 'moveend') this.fired.push(data); for (const fn of h[n] || []) fn({ ...data, type: n }); return this; },
    getCenter() { return { lat: 60, lng: this.lng }; },
    count: (n) => (h[n] || []).length,
  };
  return m;
}

test('K-1: surukleme 180i gecince (merkez 179,5 -> -179,6) bir kez moveend; suruklemenin gerisinde, setView ve ucusta yok', async () => {
  const { installWorldJump } = await import('../../public/js/world-jump.js');
  const m = fakeMap();
  let ends = 0;
  m.on('moveend', () => { ends++; });
  const off = installWorldJump(m);
  m.fire('dragstart');
  for (const lng of [172, 175, 178.9, 179.5]) { m.lng = lng; m.fire('move'); m.fire('drag'); }
  assert.equal(ends, 0, 'atlamadan once is yok');
  m.lng = -179.6; // worldCopyJump: pan bir dunya genisligi kaydi
  m.fire('move'); m.fire('drag');
  assert.equal(ends, 1, 'atlama aninda bir kez');
  assert.equal(m.fired[0].worldJump, true);
  for (const lng of [-178, -175, -172]) { m.lng = lng; m.fire('drag'); }
  assert.equal(ends, 1, 'atlamadan sonra suruklemede is yok');
  // geri yonde ikinci gecis
  m.lng = 179.8; m.fire('drag');
  assert.equal(ends, 2);
  m.fire('dragend');
  // surukleme disi: setView ve ucus 'drag' yaymaz
  m.lng = -100; m.fire('move'); m.lng = 100; m.fire('move');
  assert.equal(ends, 2, 'setView/ucus atlama sayilmaz');
  // yeni surukleme bir onceki suruklemenin son merkezine bakmaz
  m.lng = 10; m.fire('dragstart'); m.lng = 12; m.fire('drag');
  assert.equal(ends, 2);
  off();
  assert.equal(m.count('drag'), 0, 'dinleyiciler kaldirildi');
  assert.equal(m.count('dragstart'), 0);
});

test('K-1b: atlamasiz uzun suruklemede gorunum cerceveden cikinca bir kez yeniden konumlama (Atlantik -> Pasifik)', async () => {
  const { installWorldJump, stepDeg, STEP_DEFAULT, FRAME_PAD_MAX, addReshiftCheck, reshiftChecksForTest } = await import('../../public/js/world-jump.js');
  const saved = [...reshiftChecksForTest()];
  reshiftChecksForTest().clear(); // bu sahnenin ulke katmani denetimi sahte haritaya bakmaz
  let need = true;
  const offCheck = addReshiftCheck(() => need);
  const m = fakeMap();
  let half = 88; // zoom 3, yaklasik 1000 px harita: gorunum 176 derece, pay 45
  m.getBounds = () => ({ getWest: () => m.lng - half, getEast: () => m.lng + half });
  assert.equal(stepDeg(m), FRAME_PAD_MAX * 0.9);
  half = 10; assert.equal(stepDeg(m), 9, 'yakin zoomda pay gorunumun yarisi');
  assert.equal(stepDeg({}), STEP_DEFAULT, 'sinir yoksa varsayilan');
  half = 88;
  const off = installWorldJump(m);
  m.lng = -30; m.fire('dragstart');
  for (let lng = -30; lng >= -70; lng -= 5) { m.lng = lng; m.fire('drag'); }
  assert.equal(m.fired.length, 0, '40,5 dereceye kadar is yok');
  m.lng = -71; m.fire('drag');
  assert.equal(m.fired.length, 1, 'gorunum cerceveden cikinca bir kez');
  assert.equal(m.fired[0].worldJump, true);
  for (let lng = -72; lng >= -111; lng -= 3) { m.lng = lng; m.fire('drag'); }
  assert.equal(m.fired.length, 1, 'yeni capa -71: -111e kadar is yok');
  m.lng = -112; m.fire('drag');
  assert.equal(m.fired.length, 2, 'ikinci adim');
  // degisecek bir sey yoksa (Avrupa) yayilmaz, capa yine ilerler
  need = false;
  m.lng = -160; m.fire('drag');
  assert.equal(m.fired.length, 2, 'degisiklik yoksa is yok');
  need = true;
  m.lng = -180; m.fire('drag');
  assert.equal(m.fired.length, 2, 'capa -160a ilerledi: 20 derece adim degil');
  m.lng = -201; m.fire('drag');
  assert.equal(m.fired.length, 3);
  m.fire('dragend');
  m.lng = 100; m.fire('move');
  assert.equal(m.fired.length, 3, 'surukleme disi hareket sayilmaz');
  off();
  offCheck();
  for (const fn of saved) addReshiftCheck(fn);
});

test('K-1: atlama moveendi ulke katmanini yeni kopyaya tasir (surukleme bitmeden)', async () => {
  const { installWorldJump } = await import('../../public/js/world-jump.js');
  // bu sahnenin haritasinda gercek ulke katmani dinleyicisi (countries-core onViewMoved) kayitli; atlama onu tetikler
  let lng = 179.5;
  map.getCenter = () => ({ lat: 60, lng });
  map.getBounds = () => ({ getWest: () => lng - 30, getEast: () => lng + 30 });
  map.fire = function fire(n, data = {}) { for (const fn of handlers[n] || []) fn({ ...data, type: n }); return this; };
  map.off = function off() { return this; };
  for (const fn of handlers.moveend || []) fn({});
  assert.equal(core.seamDebug().frame.center, 179.5);
  installWorldJump(map);
  map.fire('dragstart');
  lng = 178; map.fire('drag');
  assert.equal(core.seamDebug().frame.center, 179.5, 'atlamasiz suruklemede yeniden konumlama yok');
  lng = -179.6; // worldCopyJump atlamasi
  map.fire('drag');
  assert.equal(core.seamDebug().frame.center, -179.6, 'atlama aninda yeni gorunum cercevesi');
  assert.ok(core.seamDebug().lastChanged > 0, 'kaydirmasi degisen ulke poligonlari tasindi');
  map.fire('dragend');
  // surukleme ici denetim: yerlesimden hemen sonra degisiklik yok; Rusya'nin oteki kopyasi cerceveye girince var
  assert.equal(core.seamNeedsReshift(), false, 'yeni yerlesimde is yok');
  lng = -150;
  assert.equal(core.seamNeedsReshift(), true, 'merkez -150: Rusya -333..-169 kopyasi cerceveye girer');
  assert.equal(core.seamDebug().frame.center, -179.6, 'denetim yan etkisiz (cerceve ve yerlesim ayni)');
  for (const fn of handlers.moveend || []) fn({});
  assert.equal(core.seamNeedsReshift(), false, 'moveend sonrasi yine is yok');
});

// ---------------------------------------------------------------- K1: kesik bicimli cokgen
test('K1: seamOffsets ve seamDrawGeometry: bati parca +360, dikissiz tek parca; kesik olmayan geometri null', async () => {
  const W = await import('../../public/js/world-seam.js');
  const K = {
    type: 'MultiPolygon',
    coordinates: [
      [[[-180, 64], [-170, 64], [-170, 68], [-180, 68], [-180, 64]]],
      [[[170, 62], [180, 62], [180, 68], [170, 68], [170, 62]]],
      [[[100, 50], [101, 50], [101, 51], [100, 50]]],
      [[[-172.5, 64], [-172, 64], [-172, 64.5], [-172.5, 64]]], // dikise degmeyen ada (Cukotka kiyisi): anakarayla ayni kopya
    ],
  };
  assert.deepEqual(W.seamOffsets(K), [360, 0, 0, 360]);
  const d = W.seamDrawGeometry(K);
  assert.equal(d.type, 'MultiPolygon');
  assert.equal(d.coordinates.length, 3, 'iki yari birlesik; uzak parca ve ada ayri');
  const xs = d.coordinates.flat(3).filter((_, i) => i % 2 === 0);
  assert.equal(Math.min(...xs), 100);
  assert.equal(Math.max(...xs), 190);
  assert.ok(xs.includes(187.5) && !xs.includes(-172.5), 'ada 187,5te (anakaranin yaninda), -172,5te degil');
  assert.equal(W.seamDrawGeometry(K), d, 'onbellek');
  assert.equal(W.seamOffsets({ type: 'Polygon', coordinates: [[[175, 60], [185, 60], [185, 62], [175, 60]]] }), null);
  assert.equal(W.seamDrawGeometry({ type: 'LineString', coordinates: [[179, 0], [181, 0]] }), null);
  // tek bati parcasi (ortagi yok): birlesmez ama +360 kopyasinda cizilir (180..190)
  const tek = { type: 'Polygon', coordinates: [[[-180, 64], [-170, 64], [-170, 68], [-180, 68], [-180, 64]]] };
  const dt = W.seamDrawGeometry(tek);
  assert.deepEqual(dt.coordinates[0][0][0], [180, 64]);
  assert.deepEqual(tek.coordinates[0][0], [-180, 64], 'saklanan geometri degismedi');
});

test('K3: dikiste birlesen halkalarda delik en kucuk kapsayan dis halkaya gider (ic ice ada)', async () => {
  const W = await import('../../public/js/world-seam.js');
  const sq = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]];
  const hole = (x0, y0, x1, y1) => sq(x0, y0, x1, y1).reverse();
  // dikise degmeyen buyuk kare (deligi var) ve deliginin icinde, kendi deligi olan ada; birlestirmeyi baslatan dikis cifti
  const res = W.stitchPolygons([
    [sq(100, 0, 110, 10), hole(101, 1, 109, 9)],
    [sq(102, 2, 108, 8), hole(103, 3, 107, 7)],
    [sq(170, 0, 180, 5)],
    [sq(180, 0, 190, 5)],
  ]);
  assert.ok(Array.isArray(res));
  const area = (r) => Math.abs(r.reduce((a, p, i) => { const q = r[(i + 1) % r.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0) / 2);
  const big = res.find((p) => area(p[0]) === 100);
  const isl = res.find((p) => area(p[0]) === 36);
  assert.equal(big.length, 2, 'buyuk karenin tek deligi');
  assert.equal(isl.length, 2, 'adanin kendi deligi adada');
  assert.equal(area(isl[1]), 16);
});

// ---------------------------------------------------------------- K-3: il aktarma alici listesi (Cukotka)
test('K-3: Cukotka (kesik bicimli il) icin alici listesi: Kanada/Gronland/Iskandinavya sinir komsusu degil, ABD ilk siralarda', async () => {
  const T = await import('../../public/js/countries-transfer.js');
  const rus = JSON.parse(fileText('admin1/RUS.json')).features.find((f) => f.id === 'RUS-2321');
  assert.ok(rus, 'Cukotka ili');
  const list = await T.receiverChoices({ kind: 'country', id: 'RUS' }, rus.geometry);
  const touching = list.filter((s) => s.contact > 0).map((s) => s.id);
  for (const far of ['CAN', 'GRL', 'SWE', 'FIN', 'NOR', 'ISL']) assert.ok(!touching.includes(far), `${far} sinir komsusu sayilmadi (${touching.join(',')})`);
  assert.notEqual(list[0].id, 'CAN', 'varsayilan alici Kanada degil');
  const usa = list.findIndex((s) => s.id === 'USA');
  assert.ok(usa >= 0 && usa <= 1, `ABD ilk iki sirada (${list.slice(0, 4).map((s) => `${s.id}:${Math.round(s.dist)}`).join(' ')})`);
  assert.ok(list[usa].dist < 200, `ABD uzakligi Bering Bogazi kadar: ${list[usa].dist}`);
});

test('K-3: kesik olmayan parcada alici listesi eskisiyle ayni yol (tek kopya)', () => {
  const src = read('public/js/countries-transfer.js');
  assert.match(src, /const copies = crosses \? \[0, 360, -360\] : \[0\];/);
  assert.match(src, /const piece = seamDrawGeometry\(piece0\) \|\| piece0;/);
});

// ---------------------------------------------------------------- kaynak sozlesmesi
test('kaynak: map.js haritayi kurar kurmaz atlama dinleyicisini kurar; toprak aktarma onizlemesi dikissiz', () => {
  const m = read('public/js/map.js');
  assert.match(m, /import \{ installWorldJump \} from '\.\/world-jump\.js';/);
  const at = m.indexOf('installWorldJump(map);');
  assert.ok(at > m.indexOf("const map = L.map('map', {") && at < m.indexOf('map.setView(center, zoom);'), 'harita kurulunca, ilk gorunumden once');
  assert.match(m, /worldCopyJump: true,/);
  assert.match(read('public/js/countries-transfer.js'), /L\.geoJSON\(seamPlacedGeometry\(piece, viewFrameOf\(map\)\), \{/);
});
