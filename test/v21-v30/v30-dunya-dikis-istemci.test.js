// Nomos: kurgusal Model BM kriz haritasi; zararsiz egitim yazilimi. SPEC-v30 (kol A), istemci: countries-core.js ulke
// ve il poligonlarini parca basina gorunum merkezine en yakin dunya kopyasina kaydirarak cizer (180'de kesilmis halkalar
// dikissiz), moveend'de yalniz kaydirmasi degisen poligon yeniden konumlanir, secim parlamasi ayni cizimi izler,
// countryAt tiklanan boylami sarar, geometri degisince cizim tazelenir. Sahne: v25-komutanlik-ortak.js (sahte DOM ve store)
// ve burada kurulan kucuk sahte Leaflet (poligon, katman grubu, canvas).
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as turfNs from '@turf/turf';
import { ctx, setWorld, map, store } from '../yardimcilar/v25-komutanlik-ortak.js';

globalThis.turf = turfNs;
const DATA = new URL('../../public/data/', import.meta.url);
const fileText = (rel) => fs.readFileSync(new URL(rel, DATA), 'utf8');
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

// ---------------------------------------------------------------- sahte Leaflet eki (poligon ve grup)
class Poly {
  constructor(ll, options) { this.ll = ll; this.options = options || {}; this.sets = 0; this.h = {}; }
  on(n, fn) { (this.h[n] ||= []).push(fn); return this; }
  setLatLngs(ll) { this.ll = ll; this.sets++; return this; }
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

// harita: merkez ve gorunen alan testten; olay dinleyicileri tutulur
const handlers = {};
let view = { center: 30, half: 60 };
map.on = function on(names, fn) { for (const n of names.split(' ')) (handlers[n] ||= []).push(fn); return this; };
map.getCenter = () => ({ lat: 50, lng: view.center });
map.getBounds = () => ({ getWest: () => view.center - view.half, getEast: () => view.center + view.half });
map.flyToBounds = () => {};
map.fitBounds = () => {};
function moveTo(center, half = 30) {
  view = { center, half };
  for (const fn of handlers.moveend || []) fn({});
}

let core;
const lngsOf = (poly) => {
  const out = [];
  const walk = (x) => { if (Array.isArray(x)) x.forEach(walk); else if (x && typeof x.lng === 'number') out.push(x.lng); };
  walk(poly.getLatLngs());
  return out;
};
const range = (poly) => { const l = lngsOf(poly); return [Math.min(...l), Math.max(...l)]; };
const wait = (ms = 5) => new Promise((r) => { setTimeout(r, ms); });

before(async () => {
  setWorld({ items: [] });
  (await import('../../public/js/render.js')).initRender(ctx());
  core = await import('../../public/js/countries-core.js');
  core.initCountries({ ...ctx(), map });
  for (let i = 0; i < 200 && !core.countriesReady(); i++) await wait(10);
  assert.ok(core.countriesReady(), 'ulke katmani yuklendi');
});

test('Avrupa gorunumu: Rusya tek kopya 19..191 (Cukotka anakaraya bitisik), 180 boyunca dikis yok', () => {
  moveTo(30, 60);
  const rus = core.polys.get('RUS');
  const [w, e] = range(rus);
  assert.ok(w > 18 && w < 30, `bati ${w}`);
  assert.ok(e > 189 && e < 192, `dogu ${e}`);
  assert.equal(lngsOf(rus).some((x) => x < 0), false, 'Cukotka eksi boylamda (dunyanin obur ucunda) degil');
});

test('merkez -178: Rusya -360 kaydirilir, Alaska yerinde; merkez 178: Fiji ve Kiribati parcalari merkeze yakin', () => {
  moveTo(-178);
  // anakara parcasi (Kaliningrad'dan Cukotka'ya, dikissiz) -360 kopyada; gorunmeyen kucuk parcalar yerinde kalabilir
  const ru = lngsOf(core.polys.get('RUS'));
  assert.ok(ru.some((x) => x > -195 && x < -168), 'Cukotka -178 cevresinde');
  assert.ok(ru.some((x) => x < -300), 'anakara ayni kopyada');
  assert.equal(ru.some((x) => x > 185), false, 'Cukotka eski kopyada (185..191) kalmadi');
  const usa = lngsOf(core.polys.get('USA'));
  assert.ok(usa.every((x) => x > -190 && x < -60), 'ABD parcalari -178 cevresinde (Aleutlar dahil)');
  moveTo(178);
  for (const code of ['FJI', 'KIR']) {
    const l = lngsOf(core.polys.get(code));
    assert.ok(l.every((x) => Math.abs(x - 178) <= 180.5), `${code}: butun parcalar merkezin 180 derecesi icinde`);
  }
  // ABD: Alaska, Aleutlar ve Hawaii gorunen kopyada (dogu, +360); eski yerlerinde (-185..-130) hicbir sey kalmaz
  const us = lngsOf(core.polys.get('USA'));
  assert.equal(us.some((x) => x > -185 && x < -130), false);
  assert.ok(us.some((x) => x > 172 && x < 180) && us.some((x) => x > 190 && x < 220), 'Aleutlar ve Alaska yan yana');
  const fji = lngsOf(core.polys.get('FJI'));
  assert.ok(fji.some((x) => x > 180) && fji.some((x) => x < 180), 'Fiji 180 iki yaninda, tek kopyada');
});

test('moveend: yalniz kaydirmasi degisen poligon yeniden konumlanir; Avrupa icinde gezinmek hic poligon degistirmez', () => {
  moveTo(20, 30);
  moveTo(10, 40); // dolgulu cerceve -70..90: Amerika'nin dogu kiyisi gorunen alana girer
  const before0 = new Map([...core.polys].map(([c, p]) => [c, p.sets]));
  moveTo(25, 25);
  moveTo(12, 35);
  moveTo(30, 20);
  const changed = [...core.polys].filter(([c, p]) => p.sets !== before0.get(c)).map(([c]) => c);
  assert.deepEqual(changed, []);
  moveTo(178, 30);
  const after = [...core.polys].filter(([c, p]) => p.sets !== before0.get(c)).map(([c]) => c);
  assert.ok(after.length < 40, `merkez 178'e gecince degisen poligon az: ${after.length}`);
  assert.equal(after.includes('FRA'), false);
  const dbg = core.seamDebug();
  assert.equal(typeof dbg.lastMs, 'number');
  assert.equal(dbg.lastChanged, after.length);
});

test('countryAt: tiklanan boylam sarilir (185 = -175 Cukotka); kaydirilmis kopyaya tiklama dogru ulkeyi bulur', () => {
  moveTo(178);
  assert.equal(core.countryAt({ lat: 66, lng: 185 }), 'RUS');
  assert.equal(core.countryAt({ lat: 66, lng: -175 }), 'RUS');
  assert.equal(core.countryAt({ lat: 64, lng: 210 }), 'USA'); // Alaska, -150 + 360
  assert.equal(core.countryAt({ lat: 48.8, lng: 2.3 }), 'FRA');
  assert.equal(core.countryAt({ lat: 48.8, lng: 362.3 }), 'FRA');
  assert.equal(core.countryAt({ lat: 0, lng: -150 }), null);
});

test('secim parlamasi poligonla ayni kopyada ve dikissiz; gorunum degisince birlikte kayar', () => {
  moveTo(178);
  store.select({ kind: 'country', id: 'RUS' });
  const glow = core.seamDebug().glow;
  assert.ok(glow, 'parlama var');
  assert.deepEqual(range(glow), range(core.polys.get('RUS')));
  moveTo(-178);
  assert.deepEqual(range(core.seamDebug().glow), range(core.polys.get('RUS')));
  const [w] = range(core.seamDebug().glow);
  assert.ok(w < -300);
  store.select(null);
  assert.equal(core.seamDebug().glow, null);
});

test('geometri degisince (taslak, birlesim) cizim tazelenir; birlesik Rusya + Mogolistan da dikissiz', () => {
  moveTo(178);
  const base = JSON.parse(fileText('countries-50m.geojson'));
  const g = (c) => base.features.find((f) => f.id === c).geometry;
  const merged = turfNs.union(turfNs.featureCollection([turfNs.feature(g('RUS')), turfNs.feature(g('MNG'))])).geometry;
  const sets0 = core.polys.get('RUS').sets;
  store.setState({ ...store.raw, countries: { RUS: { code: 'RUS', name: 'Soviet Union', geometry: merged, style: null, visibility: { mode: 'public', allowedProfiles: [], allowedGroups: [] } } } });
  const rus = core.polys.get('RUS');
  assert.ok(rus.sets > sets0, 'yeni geometri cizildi');
  const l = lngsOf(rus);
  assert.ok(l.some((x) => x > 185), 'Cukotka bitisik');
  assert.equal(l.some((x) => x < 0), false);
  assert.equal(core.countryAt({ lat: 47, lng: 105 }), 'RUS', 'Mogolistan artik birlesik ulkede');
  store.setState({ ...store.raw, countries: {} });
  assert.equal(core.countryAt({ lat: 47, lng: 105 }), 'MNG');
});

test('kaynak: cizim world-seam.js uzerinden; ham geomToLatLngs ile ulke poligonu kurulmaz; moveend dinlenir', () => {
  const src = fs.readFileSync(new URL('../../public/js/countries-core.js', import.meta.url), 'utf8');
  assert.match(src, /from '\.\/world-seam\.js';/);
  assert.equal(/L\.polygon\(geomToLatLngs/.test(src), false);
  assert.equal(/setLatLngs\(geomToLatLngs/.test(src), false);
  assert.match(src, /map\.on\('moveend', onViewMoved\)/);
});
