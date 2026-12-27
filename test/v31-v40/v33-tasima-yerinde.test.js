// Nomos: kurgusal Model BM kriz haritasi; zararsiz egitim yazilimi. SPEC-v33 3.4: tek ikon tasima. Surukleme
// sirasinda ad etiketi, menzil halkalari ve presence yongasi ikonla gider; yalniz geometrisi degisen isaret ve metin yamasi
// ogeyi silip kurmaz (ayni kayit, ayni katmanlar, yerinde setLatLng); baska alan degisince ya da sunucu reddedince bugunku
// yeniden kurma. Sahne v30-oge-dikis.test.js ile ayni sahte Leaflet (merkez 178: -175 isaret 185'te cizilir).
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as turfNs from '@turf/turf';
import { FakeEl } from '../yardimcilar/v18-panel-sahte-dom.js';
import { setWorld, map, store, ui, ROOT, mapEl } from '../yardimcilar/v25-komutanlik-ortak.js';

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
const paneGroups = {};
const paneG = (name) => (paneGroups[name] ||= new FakeEl('g'));
class FLayer {
  constructor(at, o) { this.at = at; this.options = o || {}; this.h = {}; this.moves = 0; this.dragging = { enable() {}, disable() {}, moving: () => false }; }
  on(names, fn) { for (const n of names.split(' ')) (this.h[n] ||= []).push(fn); return this; }
  off(names, fn) { for (const n of names.split(' ')) this.h[n] = (this.h[n] || []).filter((x) => x !== fn); return this; }
  fire(n) { for (const fn of this.h[n] || []) fn({ target: this }); return this; }
  bindTooltip() { return this; }
  setTooltipContent() { return this; }
  addTo(g) {
    if (g && typeof g.addLayer === 'function') { g.addLayer(this); return this; }
    this.on_ = true;
    // Leaflet SVG gibi: yol her eklenmede yeni <path>, bolmenin grubunun sonuna
    if (!(this instanceof FMarker)) { this._path = new FakeEl('path'); this._path.layer = this; paneG(this.options.pane).append(this._path); }
    return this;
  }
  remove() { this.on_ = false; this.el = null; if (this._path) { this._path.remove(); this._path = null; } return this; }
  bringToFront() { return this; }
  getElement() {
    if (this.el) return this.el;
    // Leaflet divIcon gibi: kapsayicinin sinifi ikonun className'i, ilk cocuk etiket yazisi
    this.el = new FakeEl('div');
    const cls = this.options.icon && this.options.icon.options && this.options.icon.options.className;
    if (cls) { this.el.className = cls; this.el.append(new FakeEl('span')); }
    return this.el;
  }
  setIcon(i) { this.options.icon = i; this.icons = (this.icons || 0) + 1; }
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
  // Leaflet gibi: kapali halkanin tekrar eden son noktasi setLatLngs'te de atilir
  setLatLngs(v) { this.at = this.closed && Array.isArray(v) && v.length && Array.isArray(v[0]) ? openRing(v) : v; this.moves++; return this; }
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
    eachLayer(fn) { list.forEach(fn); return this; },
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
const ITEMS = [
  { ...base, id: 'u', type: 'marker', title: 'Birlik', icon: { key: 'zm:infantry' }, geometry: { type: 'Point', coordinates: [-175, 64] } },
  { ...base, id: 'yazi', type: 'label', title: 'Bering', geometry: { type: 'Point', coordinates: [-176, 63] } },
  { ...base, id: 'avrupa', type: 'marker', title: 'Avrupa', icon: { key: 'zm:infantry' }, geometry: { type: 'Point', coordinates: [30, 50] } },
];

let R;
const entryOf = (id) => R.itemEntryForTest(id);
const echo = (item) => { store.applyPatch({ items: { upsert: [structuredClone(item)] } }); return wait(); };
const rawOf = (id) => store.raw.items.find((x) => x.id === id);
const drags = [];
store.on('item:drag', (d) => drags.push(d));

before(async () => {
  setWorld({ items: ITEMS.map((x) => structuredClone(x)) });
  center = 178;
  R = await import('../../public/js/render.js');
  R.initRender(ctx);
  moveTo(178);
});

test('surukleme: ad etiketi her drag olayinda ikonla ayni noktada (meridyen kopyasinda da); item:drag farki yayinlanir', () => {
  const e = entryOf('u');
  assert.equal(e.main.getLatLng().lng, 185);
  assert.equal(e.extras.length, 1, 'ad etiketi');
  drags.length = 0;
  e.main.fire('dragstart');
  for (const [lat, lng] of [[64.2, 185.5], [64.5, 186], [64.7, 187.25]]) {
    e.main.at = { lat, lng };
    e.main.fire('drag');
    assert.deepEqual(e.extras[0].getLatLng(), { lat, lng }, `ad ${lat},${lng}`);
  }
  const last = drags.filter((d) => d.phase === 'move').pop();
  assert.deepEqual(last, { id: 'u', phase: 'move', lat: 64.7, lng: 187.25 }, 'yonga icin ikonun mutlak cizim konumu');
  e.main.at = { lat: 64, lng: 185 };
  e.main.fire('drag');
  e.main.fire('dragend');
  assert.deepEqual(drags.slice(-2).map((d) => d.phase), ['end', 'revert'], 'v49 Y-1: tam alindigi noktaya birakmak vazgecmektir; yonga kayitli yere doner');
});

test('yalniz geometri degisen isaret yamasi: ayni kayit ve katmanlar, ikon ve ad yerinde tasinir', async () => {
  moveTo(178);
  const e = entryOf('u');
  const { main } = e;
  const ad = e.extras[0];
  const moves = main.moves;
  await echo({ ...rawOf('u'), geometry: { type: 'Point', coordinates: [-174, 64.5] } });
  assert.equal(entryOf('u'), e, 'kayit silinip kurulmadi');
  assert.equal(entryOf('u').main, main);
  assert.equal(entryOf('u').extras[0], ad);
  assert.deepEqual(main.getLatLng(), { lat: 64.5, lng: 186 }, 'meridyen kopyasinda yeni yer');
  assert.deepEqual(ad.getLatLng(), { lat: 64.5, lng: 186 });
  assert.equal(main.moves, moves + 1);
  assert.deepEqual(e.item.geometry.coordinates, [-174, 64.5]);
  assert.equal(e.shift, 360);
  assert.deepEqual([e.box[0], e.box[2]], [186, 186]);
  assert.equal(e.geomKey, R.geomKey({ type: 'Point', coordinates: [-174, 64.5] }));
});

test('sunucunun her yazimda oynattigi updatedAt yerinde tasimayi bozmaz (haritada cizilmez)', async () => {
  const e = entryOf('u');
  await echo({ ...rawOf('u'), updatedAt: 1765100000000, geometry: { type: 'Point', coordinates: [-174.5, 64.5] } });
  assert.equal(entryOf('u'), e);
  assert.deepEqual(e.main.getLatLng(), { lat: 64.5, lng: 185.5 });
  assert.equal(e.item.updatedAt, 1765100000000);
});

test('metin ogesi de yerinde; avrupa kopyasizda kaydirma 0', async () => {
  const y = entryOf('yazi');
  await echo({ ...rawOf('yazi'), geometry: { type: 'Point', coordinates: [-177, 62] } });
  assert.equal(entryOf('yazi'), y);
  assert.deepEqual(y.main.getLatLng(), { lat: 62, lng: 183 });
  const a = entryOf('avrupa');
  await echo({ ...rawOf('avrupa'), geometry: { type: 'Point', coordinates: [31, 51] } });
  assert.equal(entryOf('avrupa'), a);
  assert.deepEqual(a.main.getLatLng(), { lat: 51, lng: 31 });
  assert.equal(a.shift, 0);
});

test('geometriyle birlikte baska alan degisirse (ad) bugunku gibi yeniden kurulur', async () => {
  const e = entryOf('u');
  await echo({ ...rawOf('u'), title: 'Birlik 2', geometry: { type: 'Point', coordinates: [-173, 64.5] } });
  assert.notEqual(entryOf('u'), e, 'ad degisti: yeniden kurma');
  assert.deepEqual(entryOf('u').main.getLatLng(), { lat: 64.5, lng: 187 });
  const e2 = entryOf('u');
  await echo({ ...rawOf('u'), icon: { key: 'zm:armor' } });
  assert.notEqual(entryOf('u'), e2, 'ikon degisti: yeniden kurma');
});

test('secili isaret yerinde tasininca vurgulu ikon yeniden kurulmaz', async () => {
  store.select({ kind: 'item', id: 'u' });
  await wait();
  const e = entryOf('u');
  assert.equal(e.lit, true);
  const icons = e.main.icons || 0;
  await echo({ ...rawOf('u'), geometry: { type: 'Point', coordinates: [-172, 64.5] } });
  assert.equal(entryOf('u'), e);
  assert.equal(e.main.icons || 0, icons, 'setIcon cagrilmadi');
  assert.equal(e.lit, true);
  store.select(null);
  await wait();
});

test('surukleme surerken gelen geometri yamasi ikonu elden almaz; birakis yankisi yerinde', async () => {
  const e = entryOf('u');
  const at0 = { ...e.main.getLatLng() };
  e.main.dragging = { enable() {}, disable() {}, moving: () => true };
  await echo({ ...rawOf('u'), geometry: { type: 'Point', coordinates: [-160, 60] } });
  assert.equal(entryOf('u'), e);
  assert.deepEqual(e.main.getLatLng(), at0, 'surukleyenin elindeki ikon yerinde');
  e.main.dragging = { enable() {}, disable() {}, moving: () => false };
  await echo({ ...rawOf('u'), geometry: { type: 'Point', coordinates: [-171, 64] } });
  assert.equal(entryOf('u'), e);
  assert.deepEqual(e.main.getLatLng(), { lat: 64, lng: 189 });
});

test('sunucu reddederse oge eski yerine yeniden kurulur ve item:drag revert yayinlanir', async () => {
  const e = entryOf('u');
  const old = ctx.op;
  ctx.op = async () => { throw new Error('ret'); };
  drags.length = 0;
  try {
    e.main.fire('dragstart');
    e.main.at = { lat: 66, lng: 190 };
    e.main.fire('drag');
    e.main.fire('dragend');
    await wait(10);
  } finally { ctx.op = old; }
  const now = entryOf('u');
  assert.notEqual(now, e, 'zorla yeniden kurma (hata dali degismedi)');
  assert.deepEqual(now.main.getLatLng(), { lat: 64, lng: 189 }, 'sunucudaki son yer');
  assert.deepEqual(drags.map((d) => d.phase), ['move', 'end', 'revert']);
});

test('secili topcunun menzil halkasi surukleme farkiyla tasinir (karede bir), birakista imza silinir', async () => {
  store.setState({ ...store.raw, unitTypes: [...(store.raw.unitTypes || []), { id: 't_top', name: 'Top', category: 'artillery', rangeKm: 30 }] });
  const items = [...store.raw.items, { ...base, id: 'topcu', type: 'marker', title: 'Topcu', icon: { key: 'zm:infantry' }, forces: [{ typeId: 't_top', count: 4 }], geometry: { type: 'Point', coordinates: [-175, 61] } }];
  store.setState({ ...store.raw, items });
  await wait();
  made.circles.length = 0;
  store.select({ kind: 'item', id: 'topcu' });
  await wait();
  const ring = made.circles.find((c) => c.options.className === 'zm-range-ring');
  assert.ok(ring);
  assert.deepEqual(ring.getLatLng(), { lat: 61, lng: 185 });
  const e = entryOf('topcu');
  e.main.fire('dragstart');
  e.main.at = { lat: 61.5, lng: 186 };
  e.main.fire('drag');
  e.main.at = { lat: 62, lng: 187 };
  e.main.fire('drag');
  await wait(40);
  assert.deepEqual(ring.getLatLng(), { lat: 62, lng: 187 }, 'halka ikonla');
  assert.equal(ring.moves, 1, 'iki drag, bir kare');
  e.main.fire('dragend');
  await wait(10);
  made.circles.length = 0;
  await echo({ ...rawOf('topcu'), geometry: { type: 'Point', coordinates: [-173, 62] } });
  const ring2 = made.circles.find((c) => c.options.className === 'zm-range-ring');
  assert.ok(ring2, 'yama halkayi yeni merkezden yeniden kurdu');
  assert.deepEqual(ring2.getLatLng(), { lat: 62, lng: 187 });
  store.select(null);
  await wait();
});

test('inceleme 1: renk etiketi degisince secili (suruklenebilir) isaretin ikonu yeni renkle yeniden kurulur', async () => {
  store.setState({ ...store.raw, palette: [{ id: 'c_renk01', name: 'Kirmizi', color: '#ff0000', order: 0 }] });
  const items = store.raw.items.map((x) => (x.id === 'avrupa' ? { ...x, icon: { ...x.icon, paletteId: 'c_renk01' } } : x));
  store.setState({ ...store.raw, items });
  await wait();
  store.select({ kind: 'item', id: 'avrupa' });
  await wait();
  const e = entryOf('avrupa');
  assert.match(JSON.stringify(e.main.options.icon.options), /ff0000/i, 'once eski renk');
  store.applyPatch({ palette: { upsert: [{ id: 'c_renk01', name: 'Kirmizi', color: '#00ff00', order: 0 }] } });
  await wait();
  const now = entryOf('avrupa');
  const html = (x) => JSON.stringify(x.main.options.icon && (x.main.options.icon.options || x.main.options.icon));
  assert.ok(now !== e || (now.main.icons || 0) > 0, 'ikon yeniden kuruldu');
  assert.match(html(now), /00ff00/i, 'yeni renk ikonda');
  store.select(null);
  await wait();
});

test('inceleme 2: surukleme ortasinda kayit yeniden kurulursa halka imzasi silinir ve yonga icin revert yayinlanir', async () => {
  store.select({ kind: 'item', id: 'topcu' });
  await wait();
  const e = entryOf('topcu');
  e.main.fire('dragstart');
  e.main.at = { lat: 63, lng: 190 };
  e.main.fire('drag');
  await wait(40);
  drags.length = 0;
  made.circles.length = 0;
  // baska masa ayni ogenin adini degistirir: yeniden kurma, Leaflet dragend yaymaz
  await echo({ ...rawOf('topcu'), title: 'Topcu 2' });
  assert.notEqual(entryOf('topcu'), e);
  assert.deepEqual(drags.map((d) => d.phase), ['revert']);
  const ring = made.circles.find((c) => c.options.className === 'zm-range-ring');
  assert.ok(ring, 'halkalar saklanan merkezden yeniden kuruldu');
  assert.deepEqual(ring.getLatLng(), { lat: 62, lng: 187 });
  store.select(null);
  await wait();
});

test('statik: yerinde tasima yalniz zorlanmamis yamada; hata dali upsertItem(id, true)', () => {
  const src = read('public/js/render.js');
  assert.match(src, /if \(!force && existing && moveInPlace\(existing, item\)\)/);
  assert.match(src, /upsertItem\(id, true\); \/\/ sunucudaki son hale geri don/);
  assert.match(src, /if \(!entry\.predicted && geomKey\(entry\.item\.geometry\) === key\) return false;/);
  // yonga ikonun mutlak konumuyla gider (surukleme sirasinda gelen baska yama ayirmaz)
  const pres = read('public/js/presence.js');
  assert.match(pres, /group\.eachLayer\(\(l\) => \{ if \(l\.zmPresenceId === d\.id\) l\.setLatLng\(\[d\.lat, d\.lng\]\); \}\);/);
});

test('denetci: yalniz geometrisi degisen nokta ogesinde panel bastan kurulmaz, koordinat kutulari guncellenir', () => {
  const src = read('public/js/panels/inspector.js');
  assert.match(src, /if \(!force && key === current\.key && still && still === current\.still && movePointRows\(model\)\)/);
  assert.match(src, /still \? \{ \.\.\.ent, geometry: 0, updatedAt: 0 \}/);
  assert.match(src, /lastUpdatedRow\(item\)\)\);/, 'Son guncelleme satiri yerinde yazilir');
  // gonderim obur kutunun guncel degerini kullanir (eski koordinat geri gitmez)
  assert.match(src, /numberControl\('lat', round\(lat, 6\), \(v\) => send\(v, cur\[0\]\)/);
  assert.match(src, /numberControl\('lng', round\(lng, 6\), \(v\) => send\(cur\[1\], v\)/);
  // odaktaki kutu ezilmez: bugunku yol
  assert.match(src, /if \(active && pairs\[0\]\.contains\(active\)\) return false;/);
});

// ---------------------------------------------------------------- SPEC-v33 3.5: yollar, cember, iyimser tahmin, toplu yama
const PATHS = [
  { ...base, id: 'p_cizgi', type: 'line', title: '', status: 'unverified', geometry: { type: 'LineString', coordinates: [[20, 40], [22, 41]] } },
  { ...base, id: 'p_ok', type: 'arrow', title: '', geometry: { type: 'LineString', coordinates: [[20, 42], [22, 43]] } },
  { ...base, id: 'p_alan', type: 'polygon', kind: 'state', title: 'Devlet', geometry: { type: 'Polygon', coordinates: [[[20, 44], [24, 44], [24, 46], [20, 44]]] } },
  { ...base, id: 'p_cember', type: 'circle', title: 'Menzil', radiusKm: 50, status: 'destroyed', geometry: { type: 'Point', coordinates: [21, 47] } },
];
const moveGeom = (g, dx, dy) => {
  const walk = (c) => (typeof c[0] === 'number' ? [c[0] + dx, c[1] + dy] : c.map(walk));
  return { ...g, coordinates: walk(g.coordinates) };
};
async function withPaths() {
  moveTo(20);
  const ids = new Set(PATHS.map((x) => x.id));
  store.setState({ ...store.raw, items: [...store.raw.items.filter((x) => !ids.has(x.id)), ...PATHS.map((x) => structuredClone(x))] });
  await wait();
}
const range = (layer) => {
  const out = [];
  const walk = (x) => { if (Array.isArray(x)) x.forEach(walk); else if (x && typeof x.lng === 'number') out.push(x.lng); };
  walk(layer.getLatLngs ? layer.getLatLngs() : layer.getLatLng());
  return [Math.min(...out), Math.max(...out)];
};
const lls = (l) => JSON.stringify(l.getLatLngs ? l.getLatLngs() : l.getLatLng());

test('3.5: yalniz geometrisi degisen cizgi, ok, alan ve cember yerinde tasinir; ekler (rozet, devlet adi, yaricap) da', async () => {
  await withPaths();
  const before = Object.fromEntries(PATHS.map((x) => [x.id, entryOf(x.id)]));
  const ok = entryOf('p_ok');
  const headBefore = lls(ok.heads[0]);
  const [hw0, he0] = range(ok.heads[0]);
  store.applyPatch({ items: { upsert: PATHS.map((x) => ({ ...structuredClone(x), updatedAt: 1, geometry: moveGeom(x.geometry, 2, 1) })) } });
  await wait();
  for (const x of PATHS) assert.equal(entryOf(x.id), before[x.id], `${x.id} yeniden kurulmadi`);
  assert.deepEqual(entryOf('p_cizgi').main.getLatLngs(), [{ lat: 41, lng: 22 }, { lat: 42, lng: 24 }]);
  const badge = entryOf('p_cizgi').extras[0].getLatLng();
  assert.ok(badge.lng > 22 && badge.lng < 24 && badge.lat > 41 && badge.lat < 42, `rozet cizginin ortasinda ${JSON.stringify(badge)}`);
  assert.notEqual(lls(ok.heads[0]), headBefore, 'ok basi yeni ucta');
  const [hw, he] = range(ok.heads[0]);
  assert.ok(Math.abs(hw - hw0 - 2) < 1e-9 && Math.abs(he - he0 - 2) < 1e-9, `ok basi cizgiyle ayni farkla kaydi ${hw0}..${he0} -> ${hw}..${he}`);
  const lab = entryOf('p_alan').extras[0].getLatLng();
  assert.ok(lab.lng > 22 && lab.lng < 26 && lab.lat > 45 && lab.lat < 47, `devlet adi alanin icinde ${JSON.stringify(lab)}`);
  const c = entryOf('p_cember');
  assert.deepEqual(c.main.getLatLng(), { lat: 48, lng: 23 });
  assert.deepEqual(c.extras[0].getLatLng(), { lat: 48, lng: 23 }, 'merkez isareti');
  assert.ok(c.extras[1].getLatLng().lng > 23, 'yaricap etiketi merkezin dogusunda');
  assert.deepEqual(c.extras[2].getLatLng(), { lat: 48, lng: 23 }, 'durum rozeti merkezde');
  assert.deepEqual([c.box[0], c.box[1]].map((v) => Math.round(v)), [22, 48]);
});

test('3.5: iyimser tahmin (previewMove) katmanlari tasir, store degismez; ayni geometrili yama is yapmadan benimsenir', async () => {
  await withPaths();
  const moves = PATHS.map((x) => [x.id, moveGeom(x.geometry, -3, 2)]);
  const done = R.previewMove(moves);
  assert.deepEqual(done, PATHS.map((x) => x.id));
  assert.deepEqual(entryOf('p_cizgi').main.getLatLngs(), [{ lat: 42, lng: 17 }, { lat: 43, lng: 19 }]);
  assert.deepEqual(rawOf('p_cizgi').geometry, PATHS[0].geometry, 'store degismedi');
  const counts = Object.fromEntries(PATHS.map((x) => [x.id, entryOf(x.id).main.moves]));
  const keep = Object.fromEntries(PATHS.map((x) => [x.id, entryOf(x.id)]));
  store.applyPatch({ items: { upsert: PATHS.map((x, i) => ({ ...structuredClone(x), updatedAt: 2, geometry: moves[i][1] })) } });
  await wait();
  for (const x of PATHS) {
    assert.equal(entryOf(x.id), keep[x.id], `${x.id} ayni kayit`);
    assert.equal(entryOf(x.id).main.moves, counts[x.id], `${x.id} yeniden konumlanmadi (tahmin yerinde)`);
    assert.equal(entryOf(x.id).predicted, null);
    assert.equal(entryOf(x.id).item.updatedAt, 2, 'yama benimsendi');
  }
  assert.equal(R.revertPreview(PATHS.map((x) => x.id)), 0, 'yama geldi: geri alinacak bir sey yok');
});

test('3.5: ret halinde tahmin geri alinir, katmanlar saklanan yere doner (ayni kayit)', async () => {
  await withPaths();
  const keep = entryOf('p_alan');
  const was = lls(keep.main);
  R.previewMove([['p_alan', moveGeom(rawOf('p_alan').geometry, 5, 5)], ['yok_boyle', { type: 'Point', coordinates: [0, 0] }]]);
  assert.notEqual(lls(keep.main), was);
  assert.equal(R.revertPreview(['p_alan', 'yok_boyle']), 1);
  assert.equal(entryOf('p_alan'), keep);
  assert.equal(lls(keep.main), was);
  assert.equal(keep.predicted, null);
});

test('3.5: tahminden farkli geometri gelirse (eszamanli degisiklik) gelen geometriye yerinde tasinir', async () => {
  await withPaths();
  const e = entryOf('p_cizgi');
  R.previewMove([['p_cizgi', moveGeom(rawOf('p_cizgi').geometry, 1, 1)]]);
  await echo({ ...rawOf('p_cizgi'), geometry: moveGeom(PATHS[0].geometry, 4, 0) });
  assert.equal(entryOf('p_cizgi'), e);
  assert.deepEqual(e.main.getLatLngs(), [{ lat: 40, lng: 24 }, { lat: 41, lng: 26 }]);
  assert.equal(e.predicted, null);
});

test('3.5: 200den cok yalniz geometri degisen oge tek yamada: haritayi bastan kurmaz; yapisal degisimde esik bugunku gibi', async () => {
  moveTo(20);
  const many = Array.from({ length: 230 }, (_, i) => ({ ...base, id: `m_${String(i).padStart(6, '0')}`, type: 'marker', title: '', icon: { key: 'zm:pin' }, geometry: { type: 'Point', coordinates: [10 + (i % 20) * 0.5, 30 + Math.floor(i / 20) * 0.5] } }));
  const ids = new Set(many.map((x) => x.id));
  store.setState({ ...store.raw, items: [...store.raw.items.filter((x) => !ids.has(x.id)), ...many.map((x) => structuredClone(x))] });
  await wait();
  const keep = new Map(many.map((x) => [x.id, entryOf(x.id)]));
  const other = entryOf('avrupa');
  store.applyPatch({ items: { upsert: many.map((x) => ({ ...structuredClone(x), updatedAt: 3, geometry: moveGeom(x.geometry, 1, 1) })) } });
  await wait();
  for (const x of many) assert.equal(entryOf(x.id), keep.get(x.id), `${x.id} ayni kayit`);
  assert.equal(entryOf('avrupa'), other, 'yamaya girmeyen oge de yerinde (rebuildAll yok)');
  assert.deepEqual(entryOf(many[0].id).main.getLatLng(), { lat: 31, lng: 11 });
  // yapisal: 230 ogenin adi degisir -> bugunku esik (tam yeniden kurma)
  store.applyPatch({ items: { upsert: many.map((x) => ({ ...structuredClone(x), title: 'yeni', geometry: moveGeom(x.geometry, 1, 1) })) } });
  await wait();
  assert.notEqual(entryOf('avrupa'), other, 'yapisal toplu degisim: rebuildAll');
});

test('3.5: 180de kesik bicimli cokgen ve duzenlenen yol yerinde tasinmaz (bugunku yol)', () => {
  const src = read('public/js/render.js');
  assert.match(src, /if \(entry\.offs \|\| entry\.raw\) return false;/);
  assert.match(src, /if \(item\.type === 'polygon' && drawGeomOf\(item\.geometry\) !== item\.geometry\) return false;/);
  assert.match(src, /if \(editingId === item\.id && !\(main instanceof L\.Marker\)\) return false;/);
});

// ---------------------------------------------------------------- SPEC-v33 3.6: suruklemede cozum yok, son sonuc saklanir
let resolves = 0;
const realRect = mapEl.getBoundingClientRect.bind(mapEl);
mapEl.getBoundingClientRect = () => { resolves++; return realRect(); }; // resolveCollisions'in ilk okumasi
const fire = (name) => { for (const fn of handlers[name] || []) fn({}); };

test('3.6: harita surukleniyorken moveend cozumu kosturmaz; dragend sonrasi bir kez kosar', async () => {
  let moving = true;
  map.dragging = { moving: () => moving, enable() {}, disable() {}, enabled: () => true };
  await wait(60);
  resolves = 0;
  fire('moveend'); // world-jump'in surukleme ortasi moveend'i ya da kaydirma
  fire('moveend');
  await wait(70);
  assert.equal(resolves, 0, 'surukleme surerken cozum yok');
  moving = false;
  fire('dragend'); // Leaflet: once dragend (atalette animasyon surer), sonra moveend
  await wait(70);
  assert.equal(resolves, 0, 'dragend tek basina cozum kosturmaz (atalet ortasi)');
  fire('moveend');
  await wait(70);
  assert.equal(resolves, 1, 'surukleme bitince (moveend) bir kez');
  fire('moveend');
  await wait(70);
  assert.equal(resolves, 2, 'surukleme yokken bugunku gibi');
  delete map.dragging;
});

test('3.6: isaret surukleniyorken gelen yama cozum kosturmaz; dragend sonrasi bir kez', async () => {
  moveTo(178);
  const e = entryOf('avrupa');
  let moving = true;
  // Leaflet 1.9.4 MarkerDrag gibi: moving() yok, yalniz Draggable._moving (inceleme 2b-2 #1)
  const dr = { _moving: true };
  e.main.dragging = { enable() {}, disable() {}, _draggable: dr, moved: () => true };
  Object.defineProperty(dr, '_moving', { get: () => moving });
  await wait(60);
  resolves = 0;
  e.main.fire('dragstart');
  await echo({ ...rawOf('yazi'), geometry: { type: 'Point', coordinates: [-176.5, 63] } }); // cizili ogeye dokunan yama
  await wait(70);
  assert.equal(resolves, 0);
  moving = false;
  e.main.fire('dragend');
  await wait(70);
  assert.equal(resolves, 1);
  e.main.dragging = { enable() {}, disable() {}, moving: () => false };
});

test('3.6 ve 3.4: surukleme dragend olmadan kapatilirsa (secim kalkar) ikon saklanan yere doner, revert yayinlanir, cozum kosar', async () => {
  store.select({ kind: 'item', id: 'avrupa' });
  await wait();
  const e = entryOf('avrupa');
  const home = { ...e.main.getLatLng() };
  let moving = true;
  e.main.dragging = { enable() {}, disable() { moving = false; }, _draggable: { get _moving() { return moving; } } };
  e.main.fire('dragstart');
  e.main.at = { lat: home.lat + 3, lng: home.lng + 4 };
  e.main.fire('drag');
  assert.deepEqual(e.extras[0].getLatLng(), e.main.at, 'ad ikonla');
  drags.length = 0;
  resolves = 0;
  store.select(null); // stopEditing: dragging.disable(); Leaflet dragend yaymaz
  await wait(70);
  assert.deepEqual(e.main.getLatLng(), home, 'ikon saklanan yerde');
  assert.deepEqual(e.extras[0].getLatLng(), home, 'ad da');
  assert.deepEqual(drags.map((d) => d.phase), ['revert']);
  assert.ok(resolves >= 1, 'ertelenen cozum kostu');
  e.main.dragging = { enable() {}, disable() {}, moving: () => false };
});

test('3.6: son cozum sonucu kayitta; haritadan cikip donen ogenin adi ve seviye rozeti ayni gorevde son sonucla gelir', async () => {
  const e = entryOf('avrupa');
  e.collide = { 'zm-item-title': [true, undefined] };
  // ayiklama: haritadan cik (Leaflet ikon dugumunu atar), geri gel
  R.itemEntryForTest('avrupa').group.remove();
  e.onMap = false;
  const title = e.extras[0];
  assert.equal(title.el, null, 'dugum atildi');
  const before = resolves;
  e.group.addTo(map);
  e.onMap = false;
  // attachEntry ozel; ayni yolu disa acik secimle tetikle: secili oge haritaya eklenir
  e.group.remove();
  store.select({ kind: 'item', id: 'avrupa' });
  const span = title.getElement().firstElementChild;
  assert.ok(span, 'ad dugumu yeniden kuruldu');
  assert.equal(span.classList.contains('zm-collide-hidden'), true, 'ad son sonucla gizli geldi (cozum beklenmeden)');
  assert.equal(resolves, before, 'henuz cozum kosmadi');
  store.select(null);
  await wait(70);
});

test('3.6: statik: cozum sonucu kayda yazilir, attachEntry ve setHighlight uygular; okumalar yazimdan once', () => {
  const src = read('public/js/render.js');
  assert.match(src, /applyCollideState\(entry\); \/\/ SPEC-v33 3\.6: yeniden eklenen ad ve rozet son sonucla/);
  assert.match(src, /if \(entry\.onMap\) applyCollideState\(entry\); \/\/ SPEC-v33 3\.6: yeni ikonun seviye rozeti/);
  const body = src.slice(src.indexOf('function resolveCollisions()'), src.indexOf('// ---------------------------------------------------------------- acilis'));
  const firstWrite = body.indexOf('const { hide, shifts, spots } = placeCollisions(cands);');
  assert.ok(firstWrite > 0);
  assert.equal(body.slice(0, firstWrite).search(/classList\.toggle|dataset\.pos =|setProperty\(/), -1, 'okuma evresinde DOM yazimi yok');
});

// ---------------------------------------------------------------- 2b-1 inceleme duzeltmeleri
const order = (pane) => paneG(pane).childNodes.map((n) => n.layer);

test('inceleme 2b-1 #1: ekran disindan yerinde tasinip haritaya eklenen alan katman sirasina dizilir (en uste cikmaz)', async () => {
  moveTo(20);
  const two = [
    { ...base, id: 'pa_alt', type: 'polygon', title: '', geometry: { type: 'Polygon', coordinates: [[[30, 10], [32, 10], [32, 12], [30, 10]]] } },
    { ...base, id: 'pb_ust', type: 'polygon', title: '', geometry: { type: 'Polygon', coordinates: [[[30, 13], [32, 13], [32, 15], [30, 13]]] } },
  ];
  const ids = new Set(two.map((x) => x.id));
  store.setState({ ...store.raw, items: [...store.raw.items.filter((x) => !ids.has(x.id)), ...two.map((x) => structuredClone(x))] });
  await wait();
  const a = entryOf('pa_alt');
  const b = entryOf('pb_ust');
  const rank = () => { const o = order('zRegions'); return [o.indexOf(a.main), o.indexOf(b.main)]; };
  let [ia, ib] = rank();
  assert.ok(ia >= 0 && ib >= 0 && ia < ib, `baslangicta alt once: ${ia}, ${ib}`);
  // ayiklama: alt alan ekran disinda kaldi, sonra yamayla ekrana tasindi
  a.group.remove();
  a.onMap = false;
  await echo({ ...rawOf('pa_alt'), geometry: { type: 'Polygon', coordinates: [[[30, 13.5], [32, 13.5], [32, 15.5], [30, 13.5]]] } });
  assert.equal(entryOf('pa_alt'), a, 'yerinde');
  assert.equal(a.onMap, true);
  [ia, ib] = rank();
  assert.ok(ia < ib, `alt katmandaki alan ustteki alanin altinda: ${ia}, ${ib}`);
  // iyimser tahmin de ayni
  a.group.remove();
  a.onMap = false;
  R.previewMove([['pa_alt', { type: 'Polygon', coordinates: [[[30, 14], [32, 14], [32, 16], [30, 14]]] }], ['pb_ust', rawOf('pb_ust').geometry]]);
  [ia, ib] = rank();
  assert.ok(ia < ib, `tahminde de sira: ${ia}, ${ib}`);
  R.revertPreview(['pa_alt', 'pb_ust']);
});

test('inceleme 2b-1 #2: tahmin hepsi ya da hicbiri; yerinde tasinamayan (180de kesik) oge varsa hicbiri konmaz', async () => {
  await withPaths();
  const m = entryOf('p_cizgi');
  const was = lls(m.main);
  const kesik = entryOf('p_alan');
  kesik.offs = [0]; // 180'de kesik bicimli cokgen gibi
  try {
    const done = R.previewMove([['p_cizgi', moveGeom(rawOf('p_cizgi').geometry, 1, 1)], ['p_alan', moveGeom(rawOf('p_alan').geometry, 1, 1)]]);
    assert.deepEqual(done, []);
    assert.equal(lls(m.main), was, 'cizgi de yerinde kaldi');
    assert.equal(m.predicted ?? null, null);
  } finally { kesik.offs = null; }
});

test('inceleme 2b-1 #3: yerelde gizli katmandaki 230 ogenin yalniz geometri yamasi haritayi bastan kurmaz', async () => {
  moveTo(20);
  const gizli = Array.from({ length: 230 }, (_, i) => ({ ...base, layerId: 'l_kil', id: `g_${String(i).padStart(6, '0')}`, type: 'marker', title: '', icon: { key: 'zm:pin' }, geometry: { type: 'Point', coordinates: [5 + (i % 20) * 0.5, 5 + Math.floor(i / 20) * 0.5] } }));
  const ids = new Set(gizli.map((x) => x.id));
  store.hiddenLayers = new Set(['l_kil']);
  try {
    store.setState({ ...store.raw, items: [...store.raw.items.filter((x) => !ids.has(x.id)), ...gizli.map((x) => structuredClone(x))] });
    await wait();
    assert.equal(entryOf(gizli[0].id), null, 'gizli katman cizilmez');
    const other = entryOf('avrupa');
    store.applyPatch({ items: { upsert: gizli.map((x) => ({ ...structuredClone(x), updatedAt: 9, geometry: moveGeom(x.geometry, 1, 1) })) } });
    await wait();
    assert.equal(entryOf('avrupa'), other, 'rebuildAll yok');
  } finally {
    store.hiddenLayers = new Set();
    store.setState({ ...store.raw, items: store.raw.items.filter((x) => !ids.has(x.id)) });
    await wait();
  }
});

// ---------------------------------------------------------------- 2b-2 inceleme duzeltmeleri
test('inceleme 2b-2 #1: markerDragMoving Leaflet MarkerDrag bicimini (moving() yok) tanir; surukleme surerken gelen yama ikonu elden almaz', async () => {
  assert.equal(R.markerDragMoving(null), false);
  assert.equal(R.markerDragMoving({ dragging: { _draggable: { _moving: true } } }), true);
  assert.equal(R.markerDragMoving({ dragging: { _draggable: { _moving: false } } }), false);
  assert.equal(R.markerDragMoving({ dragging: { moving: () => true } }), true);
  moveTo(178);
  const e = entryOf('u');
  const at0 = { ...e.main.getLatLng() };
  e.main.dragging = { enable() {}, disable() {}, _draggable: { _moving: true } };
  await echo({ ...rawOf('u'), geometry: { type: 'Point', coordinates: [-150, 61] } });
  assert.deepEqual(e.main.getLatLng(), at0, 'surukleyenin elindeki ikon yerinde');
  e.main.dragging = { enable() {}, disable() {}, _draggable: { _moving: false } };
  await echo({ ...rawOf('u'), geometry: { type: 'Point', coordinates: [-171, 64] } });
  assert.deepEqual(e.main.getLatLng(), { lat: 64, lng: 189 });
  e.main.dragging = { enable() {}, disable() {}, moving: () => false };
});

test('inceleme 2b-2 #2: yeni secilen isaretin seviye rozetine secilmeden onceki (gizli, kose) sonuc uygulanmaz; secim kalkinca uygulanir', async () => {
  moveTo(20);
  const e = entryOf('avrupa');
  const ech = new FakeEl('span');
  ech.className = 'zm-ic-ech';
  const root = new FakeEl('div');
  root.append(ech);
  const own = e.main.getElement;
  e.main.getElement = () => root;
  try {
    e.collide = { ech: [true, 'tr'] };
    store.select({ kind: 'item', id: 'avrupa' });
    await wait();
    assert.equal(ech.classList.contains('zm-collide-hidden'), false, 'secili: rozet gorunur');
    assert.equal(ech.dataset.pos, undefined, 'secili: ust ortada');
    store.select(null);
    await wait();
    assert.equal(ech.classList.contains('zm-collide-hidden'), true, 'secim kalkti: kayitli sonuc');
    assert.equal(ech.dataset.pos, 'tr');
  } finally {
    e.main.getElement = own;
    e.collide = null;
  }
});

test('inceleme 2b-2 #3: arac degisimiyle kesilen surukleme: menzil halkalari saklanan merkezden yeniden kurulur', async () => {
  store.select({ kind: 'item', id: 'topcu' });
  await wait();
  const e = entryOf('topcu');
  const center = { ...e.main.getLatLng() };
  let moving = true;
  e.main.dragging = { enable() {}, disable() { moving = false; }, _draggable: { get _moving() { return moving; } } };
  e.main.fire('dragstart');
  e.main.at = { lat: center.lat + 2, lng: center.lng + 3 };
  e.main.fire('drag');
  await wait(40);
  made.circles.length = 0;
  store.setTool('measure'); // Sec araci disi: stopEditing, Leaflet dragend yaymaz
  await wait();
  const ring = made.circles.find((c) => c.options.className === 'zm-range-ring');
  assert.ok(ring, 'halka yeniden kuruldu');
  assert.deepEqual(ring.getLatLng(), center, 'saklanan merkezde');
  assert.deepEqual(e.main.getLatLng(), center);
  store.setTool('select');
  store.select(null);
  await wait();
  e.main.dragging = { enable() {}, disable() {}, moving: () => false };
});

test('3.6: gorunur alan disindaki gizlenebilir dugum cozume girmez, son sonucu kalir; kayit anahtarlari silinmez', () => {
  const src = read('public/js/render.js');
  assert.match(src, /const seen = inView\(r\);\n\s+if \(!seen && !fixed\) return null;/);
  assert.match(src, /const c = read\(n, null, false, COLLIDE_PAD, base\);\n\s+if \(!c\) return;/);
  assert.match(src, /return \(\(e\.collide \|\|= \{\}\)\[key\] \|\|= \[false, undefined\]\);/);
  assert.doesNotMatch(src, /const c = cands\[cands\.length - 1\];/);
});

// ---------------------------------------------------------------- son inceleme duzeltmeleri
test('son inceleme #4: yalniz updatedAt degisen 230 oge (toplu gorunurluk) yapisal sayilir: tek rebuildAll', async () => {
  moveTo(20);
  const many = Array.from({ length: 230 }, (_, i) => ({ ...base, id: `u_${String(i).padStart(6, '0')}`, type: 'marker', title: '', icon: { key: 'zm:pin' }, geometry: { type: 'Point', coordinates: [12 + (i % 20) * 0.5, 32 + Math.floor(i / 20) * 0.5] } }));
  const ids = new Set(many.map((x) => x.id));
  store.setState({ ...store.raw, items: [...store.raw.items.filter((x) => !ids.has(x.id)), ...many.map((x) => structuredClone(x))] });
  await wait();
  const other = entryOf('avrupa');
  assert.equal(R.itemEntryForTest(many[0].id).predicted ?? null, null);
  store.applyPatch({ items: { upsert: many.map((x) => ({ ...structuredClone(x), updatedAt: 77 })) } });
  await wait();
  assert.notEqual(entryOf('avrupa'), other, 'yamaya girmeyen oge de yeniden kuruldu: rebuildAll (O10)');
  store.setState({ ...store.raw, items: store.raw.items.filter((x) => !ids.has(x.id)) });
  await wait();
});

test('son inceleme #5-#7: geri alma surukleneni elden almaz, cozum kuyruga girer, items:predicted yayilir; predictedGeometry', async () => {
  await withPaths();
  const seen = [];
  const off = store.on('items:predicted', (d) => seen.push(d));
  const g = moveGeom(rawOf('p_cizgi').geometry, 1, 1);
  R.previewMove([['p_cizgi', g]]);
  assert.deepEqual(R.predictedGeometry('p_cizgi'), g);
  assert.equal(R.predictedGeometry('p_alan'), null);
  assert.deepEqual(seen.pop(), { ids: ['p_cizgi'] });
  resolves = 0;
  R.revertPreview(['p_cizgi']);
  assert.equal(R.predictedGeometry('p_cizgi'), null);
  assert.deepEqual(seen.pop(), { ids: ['p_cizgi'] });
  await wait(70);
  assert.ok(resolves >= 1, 'geri donen ogelerin cakismasi yeniden cozuldu');
  // suruklenen isaret: tahmin geri alinsa da yerinde kalir
  moveTo(178);
  const e = entryOf('avrupa');
  const ga = { type: 'Point', coordinates: [31, 51.5] };
  R.previewMove([['avrupa', ga]]);
  e.main.dragging = { enable() {}, disable() {}, _draggable: { _moving: true } };
  e.main.at = { lat: 55, lng: 35 };
  R.revertPreview(['avrupa']);
  assert.deepEqual(e.main.getLatLng(), { lat: 55, lng: 35 }, 'surukleyenin elindeki ikon');
  e.main.dragging = { enable() {}, disable() {}, moving: () => false };
  off();
});
