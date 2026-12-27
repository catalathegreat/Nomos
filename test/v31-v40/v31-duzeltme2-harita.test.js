// Nomos: kurgusal Model BM kriz haritasi; zararsiz egitim yazilimi. SPEC-v31 duzeltme 2 B5 (kabul 7): haritadaki cizim
// sirasi panel sirasiyla degismez. Yalniz listOrder'i degisen oge yamasi (sunucudan JSON olarak gelen yeni nesneler) haritada
// hicbir katmani yeniden kurmaz, tasimaz, one getirmez; ogenin baska bir alani da degistiyse bugunku gibi yeniden cizilir.
// Sahne v30-oge-dikis.test.js ile ayni (v25-komutanlik-ortak.js ve burada kurulan sahte Leaflet).
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as turfNs from '@turf/turf';
import { FakeEl } from '../yardimcilar/v18-panel-sahte-dom.js';
import { setWorld, map, store, ui, ROOT } from '../yardimcilar/v25-komutanlik-ortak.js';

globalThis.turf = turfNs;
const read = (rel) => fs.readFileSync(new URL(rel, ROOT), 'utf8').replace(/\r\n/g, '\n');
const wait = (ms = 5) => new Promise((r) => { setTimeout(r, ms); });

// ---------------------------------------------------------------- sahte Leaflet (render.js'in kullandigi kadar)
const ll = (a, b) => {
  if (Array.isArray(a)) return { lat: a[0], lng: a[1] };
  if (a && typeof a === 'object') return { lat: a.lat, lng: a.lng };
  return { lat: a, lng: b };
};
const pt = (x, y) => ({ x, y, distanceTo(o) { return Math.hypot(o.x - x, o.y - y); }, add(o) { return pt(x + (o.x ?? o[0]), y + (o.y ?? o[1])); } });
class FLayer {
  constructor(at, o) { this.at = at; this.options = o || {}; this.h = {}; this.moves = 0; this.dragging = { enable() {}, disable() {}, moving: () => false }; }
  on(names, fn) { for (const n of names.split(' ')) (this.h[n] ||= []).push(fn); return this; }
  off(names, fn) { for (const n of names.split(' ')) this.h[n] = (this.h[n] || []).filter((x) => x !== fn); return this; }
  fire(n) { for (const fn of this.h[n] || []) fn({ target: this }); return this; }
  bindTooltip() { return this; }
  setTooltipContent() { return this; }
  addTo() { this.on_ = true; return this; }
  remove() { this.on_ = false; return this; }
  bringToFront() { return this; }
  getElement() { return (this.el ||= new FakeEl('div')); }
  setIcon(i) { this.options.icon = i; }
  setZIndexOffset() {}
  setStyle(s) { Object.assign(this.options, s); return this; }
}
class FMarker extends FLayer {
  getLatLng() { return this.at; }
  setLatLng(v) { this.at = ll(v); this.moves++; return this; }
}
class FCircle extends FLayer {
  getLatLng() { return this.at; }
  setLatLng(v) { this.at = ll(v); this.moves++; return this; }
  getRadius() { return this.options.radius; }
}
const r6 = (v) => Math.round(v * 1e6) / 1e6;
class FPath extends FLayer {
  constructor(at, o, closed) { super(at, o); this.closed = closed; }
  getLatLngs() { return this.at; }
  setLatLngs(v) { this.at = v; this.moves++; return this; }
  toGeoJSON() {
    const c = (x) => [r6(x.lng), r6(x.lat)];
    if (!this.closed) return { type: 'Feature', geometry: { type: 'LineString', coordinates: this.at.map(c) } };
    // duzeltme 2: cok parcali alan (Leaflet gibi: halka dizisi dizisi MultiPolygon olur)
    if (Array.isArray(this.at[0]) && Array.isArray(this.at[0][0])) {
      const ring = (r) => { const o = r.map(c); const a = o[0]; const b = o[o.length - 1]; return a[0] === b[0] && a[1] === b[1] ? o : [...o, a]; };
      return { type: 'Feature', geometry: { type: 'MultiPolygon', coordinates: this.at.map((poly) => poly.map(ring)) } };
    }
    return { type: 'Feature', geometry: { type: 'Polygon', coordinates: this.at.map((ring) => [...ring.map(c), c(ring[0])]) } };
  }
}
const openRing = (rings) => rings.map((r) => {
  if (!Array.isArray(r) || !r.length || Array.isArray(r[0])) return r;
  const a = r[0];
  const b = r[r.length - 1];
  return a.lat === b.lat && a.lng === b.lng ? r.slice(0, -1) : r;
});
const made = { markers: [], paths: [], circles: [] };
const toLL = (c, depth) => (depth ? c.map((x) => toLL(x, depth - 1)) : c.map((p) => ll(p[1], p[0])));
Object.assign(L, {
  Marker: FMarker,
  Circle: FCircle,
  latLng: ll,
  point: pt,
  marker: (at, o) => { const m = new FMarker(ll(at), o); made.markers.push(m); return m; },
  polyline: (at, o) => { const m = new FPath(at, o, false); made.paths.push(m); return m; },
  polygon: (at, o) => { const m = new FPath(Array.isArray(at) && at.length && Array.isArray(at[0]) ? openRing(at) : (at && at.length ? [at] : at), o, true); made.paths.push(m); return m; },
  circle: (at, o) => { const m = new FCircle(ll(at), o); made.circles.push(m); return m; },
  layerGroup: (list = []) => ({
    layers: list,
    addTo() { list.forEach((l) => l.addTo()); return this; },
    remove() { list.forEach((l) => l.remove()); return this; },
    clearLayers() { list.length = 0; },
    addLayer(l) { list.push(l); return this; },
  }),
  latLngBounds: (a, b) => ({ a, b }),
  GeoJSON: { coordsToLatLngs: (c, depth) => toLL(c, depth) },
  DomEvent: { stopPropagation() {} },
});
L.circleMarker = (at, o) => new FCircle(ll(at), o);

// harita: merkez testten; olaylar tutulur (moveend)
const handlers = {};
let center = 178;
map.on = function on(names, fn) { for (const n of names.split(' ')) (handlers[n] ||= []).push(fn); return this; };
map.off = function off() { return this; };
map.getCenter = () => ({ lat: 62, lng: center });
map.getBounds = () => ({ getWest: () => center - 30, getEast: () => center + 30, getSouth: () => 40, getNorth: () => 80 });
map.getZoom = () => 5;
map.latLngToLayerPoint = (p) => pt(p.lng * 10, -p.lat * 10);
map.layerPointToLatLng = (p) => ({ lat: -p.y / 10, lng: p.x / 10 });
function moveTo(c) {
  center = c;
  for (const fn of handlers.moveend || []) fn({});
}

// ---------------------------------------------------------------- dunya
const sent = [];
const ctx = { store, map, ui, op: async (kind, data) => { sent.push({ kind, ...data }); return {}; } };
const base = { layerId: 'l1', visibility: { mode: 'inherit' } };
// uc alan ust uste biner (dizi sirasi = haritadaki cizim sirasi), arada isaret ve cizgi
const ITEMS = [
  { ...base, id: 'alt', type: 'polygon', title: 'Alt', geometry: { type: 'Polygon', coordinates: [[[170, 60], [180, 60], [180, 66], [170, 66], [170, 60]]] } },
  { ...base, id: 'orta', type: 'polygon', title: 'Orta', geometry: { type: 'Polygon', coordinates: [[[172, 61], [182, 61], [182, 67], [172, 67], [172, 61]]] } },
  { ...base, id: 'ust', type: 'polygon', title: 'Ust', geometry: { type: 'Polygon', coordinates: [[[174, 62], [184, 62], [184, 68], [174, 68], [174, 62]]] } },
  { ...base, id: 'isaret', type: 'marker', title: 'Isaret', icon: { key: 'zm:pin' }, geometry: { type: 'Point', coordinates: [176, 64] } },
  { ...base, id: 'cizgi', type: 'line', title: '', geometry: { type: 'LineString', coordinates: [[171, 63], [183, 63]] } },
];

let R;
const entryOf = (id) => R.itemEntryForTest(id);
const lngs = (layer) => {
  const out = [];
  const walk = (x) => { if (Array.isArray(x)) x.forEach(walk); else if (x && typeof x.lng === 'number') out.push(x.lng); };
  walk(layer.getLatLngs ? layer.getLatLngs() : layer.getLatLng());
  return out;
};
const range = (layer) => { const l = lngs(layer); return [Math.min(...l), Math.max(...l)]; };

before(async () => {
  setWorld({ items: ITEMS.map((x) => structuredClone(x)) });
  center = 178;
  R = await import('../../public/js/render.js');
  R.initRender(ctx);
});


// ---------------------------------------------------------------- B5
const ids = ITEMS.map((x) => x.id);
// sahte katmanlarin one getirilmesi ve haritaya eklenmesi sayilir (cizim sirasi degisikligi bunlarla olur)
let fronts = 0;
let adds = 0;
const proto = Object.getPrototypeOf(Object.getPrototypeOf(made.paths.length ? made.paths[0] : L.polygon([[0, 0]], {})));
const origFront = proto.bringToFront;
const origAdd = proto.addTo;
proto.bringToFront = function bringToFront() { fronts++; return origFront.call(this); };
proto.addTo = function addTo(m) { adds++; return origAdd.call(this, m); };
const snap = () => ids.map((id) => { const e = entryOf(id); return [id, e && e.main, e && e.onMap]; });

test('B5: yalniz panel sirasi (listOrder) degisen oge yamasi haritada hicbir katmani yeniden kurmaz ve one getirmez', async () => {
  moveTo(178);
  await wait();
  const before = snap();
  assert.ok(before.every(([, main, on]) => main && on), 'hepsi cizili');
  const counts = { paths: made.paths.length, markers: made.markers.length };
  fronts = 0;
  adds = 0;
  // sunucu yamasi: panelde ters sira (ust en uste), JSON'dan gelen yeni nesneler
  const next = ['ust', 'orta', 'alt', 'isaret', 'cizgi'];
  store.applyPatch({ items: { upsert: JSON.parse(JSON.stringify(store.raw.items.map((it) => ({ ...it, listOrder: next.indexOf(it.id) })))) } });
  await wait(20);
  const after = snap();
  for (let i = 0; i < before.length; i++) assert.equal(after[i][1], before[i][1], `${before[i][0]}: ayni harita katmani`);
  assert.deepEqual({ paths: made.paths.length, markers: made.markers.length }, counts, 'yeni katman kurulmadi');
  assert.equal(fronts, 0, 'one getirme yok (cizim sirasi ayni)');
  assert.equal(adds, 0, 'haritaya yeniden ekleme yok');
  // ikinci siralama da ayni (sunucu gibi yalniz numarasi degisenler gelir)
  const again = ['isaret', 'cizgi', 'alt', 'orta', 'ust'];
  const moved = store.raw.items.filter((it) => it.listOrder !== again.indexOf(it.id)).map((it) => ({ ...it, listOrder: again.indexOf(it.id) }));
  assert.equal(moved.length, 4);
  store.applyPatch({ items: { upsert: JSON.parse(JSON.stringify(moved)) } });
  await wait(20);
  assert.deepEqual(snap().map((x) => x[1]), before.map((x) => x[1]));
  assert.equal(fronts + adds, 0);
});

test('B5: listOrder ile birlikte baska alan da degisirse oge bugunku gibi yeniden cizilir (suzgec yalniz siraya bakar)', async () => {
  const before = entryOf('orta').main;
  const it = store.raw.items.find((x) => x.id === 'orta');
  store.applyPatch({ items: { upsert: [JSON.parse(JSON.stringify({ ...it, listOrder: 9, title: 'Orta 2', geometry: { type: 'Polygon', coordinates: [[[172, 61], [183, 61], [183, 67], [172, 67], [172, 61]]] } }))] } });
  await wait(20);
  const e = entryOf('orta');
  const changed = e.main !== before || e.main.moves > 0;
  assert.ok(changed, 'geometri degisti: yeniden cizildi');
});
