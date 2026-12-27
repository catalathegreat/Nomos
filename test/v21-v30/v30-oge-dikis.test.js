// Nomos: kurgusal Model BM kriz haritasi; zararsiz egitim yazilimi. SPEC-v30 kol B: haritadaki ogeler 180. meridyende
// yirtilmaz. Ogeler (isaret, birlik, metin, alan, cizgi, ok, cember ve ekleri) gorunum merkezine en yakin dunya kopyasinda
// cizilir; moveend'de yalniz kaydirmasi degisen oge tasinir; surukleme ve Geoman duzenlemesi kayda saklama cercevesinde
// gider (kaydirma geri alinir); kaydirma 0 iken istek govdesi v29 ile ayni. Komutanlik baglari ve hayalet de ayni kopyada.
// Sahne: v25-komutanlik-ortak.js (sahte DOM, store, soket) ve burada kurulan sahte Leaflet (isaret, yol, cember, grup).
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
const ITEMS = [
  { ...base, id: 'u', type: 'marker', title: 'Birlik', icon: { key: 'zm:infantry' }, geometry: { type: 'Point', coordinates: [-175, 64] } },
  { ...base, id: 'isaret', type: 'marker', title: 'Isaret', icon: { key: 'zm:pin' }, geometry: { type: 'Point', coordinates: [-175, 66] } },
  { ...base, id: 'yazi', type: 'label', title: 'Bering', geometry: { type: 'Point', coordinates: [-176, 63] } },
  { ...base, id: 'cizgi', type: 'line', title: '', geometry: { type: 'LineString', coordinates: [[179, 65], [181, 65]] } },
  { ...base, id: 'ok', type: 'arrow', title: '', geometry: { type: 'LineString', coordinates: [[179, 63], [181, 63]] } },
  { ...base, id: 'alan', type: 'polygon', title: 'Alan', kind: 'state', geometry: { type: 'Polygon', coordinates: [[[175, 60], [185, 60], [185, 62], [175, 62], [175, 60]]] } },
  { ...base, id: 'cember', type: 'circle', title: 'Menzil', radiusKm: 100, geometry: { type: 'Point', coordinates: [-175, 60] } },
  { ...base, id: 'avrupa', type: 'marker', title: 'Avrupa', icon: { key: 'zm:infantry' }, geometry: { type: 'Point', coordinates: [30, 50] } },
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

// ---------------------------------------------------------------- saf yardimci
test('view-copy: kaydirma merkeze en yakin kopya, kaydirma 0 iken girdi aynen doner, geri alma saklama cercevesine yuvarlar', async () => {
  const V = await import('../../public/js/view-copy.js');
  assert.equal(V.shiftAt(178, -175), 360);
  assert.equal(V.shiftAt(-178, -175), 0);
  assert.equal(V.shiftAt(-178, 180), -360);
  assert.equal(V.shiftAt(178, 180), 0);
  assert.equal(V.shiftAt(null, -175), 0, 'merkez bilinmiyorsa kaydirma yok');
  assert.equal(V.geomCenterLng({ type: 'LineString', coordinates: [[179, 0], [181, 0]] }), 180);
  assert.equal(V.geomCenterLng({ type: 'Point', coordinates: [-175, 0] }), -175);
  const g = { type: 'Point', coordinates: [-175, 64] };
  assert.equal(V.shiftGeometry(g, 0), g);
  assert.equal(V.unshiftGeometry(g, 0), g, 'kaydirma 0: ayni nesne (istek govdesi v29 ile ayni)');
  assert.deepEqual(V.shiftGeometry(g, 360).coordinates, [185, 64]);
  assert.deepEqual(V.unshiftGeometry({ type: 'Point', coordinates: [188.123456, 64] }, 360).coordinates, [-171.876544, 64]);
  assert.deepEqual(V.unshiftGeometry({ type: 'LineString', coordinates: [[-181, 1], [-179, 2]] }, -360).coordinates, [[179, 1], [181, 2]]);
  assert.equal(V.nearLng({ getCenter: () => ({ lng: 178 }) }, -175), 185);
  assert.equal(V.nearLng(null, -175), -175);
});

// ---------------------------------------------------------------- cizim
test('merkez 178: -175 isaret 185te, 179-181 cizgi ve 175-185 alan saklandigi gibi, cember ve ekleri 185te; tek kopya', () => {
  moveTo(178);
  assert.equal(entryOf('u').main.getLatLng().lng, 185);
  assert.equal(entryOf('isaret').main.getLatLng().lng, 185);
  assert.equal(entryOf('yazi').main.getLatLng().lng, 184);
  // isaret adi (staticMarker) da ayni kopyada
  for (const x of entryOf('u').extras) assert.equal(x.getLatLng().lng, 185);
  assert.deepEqual(range(entryOf('cizgi').main), [179, 181]);
  assert.deepEqual(range(entryOf('alan').main), [175, 185]);
  const ok = entryOf('ok');
  assert.deepEqual(range(ok.main), [179, 181]);
  const [hw, he] = range(ok.heads[0]);
  assert.ok(hw < 181 && he > 181 && hw > 179, `ok basi 181 ucunda ${hw}..${he}`);
  const c = entryOf('cember');
  assert.equal(c.main.getLatLng().lng, 185);
  assert.equal(c.extras[0].getLatLng().lng, 185, 'merkez isareti');
  const edge = c.extras[1].getLatLng().lng;
  assert.ok(edge > 185 && edge < 190, `yaricap etiketi merkezin dogusunda ${edge}`);
  // devlet adi alanin etiket noktasinda (175..185 icinde)
  const lab = entryOf('alan').extras[0].getLatLng().lng;
  assert.ok(lab > 175 && lab < 185, `devlet adi ${lab}`);
  assert.equal(entryOf('avrupa').main.getLatLng().lng, 30);
});

test('merkez -178: ayni ogeler bati kopyasinda; yalniz kaydirmasi degisen oge tasinir, ikinci moveend is yapmaz', () => {
  moveTo(178);
  const before = Object.fromEntries(ITEMS.map((x) => [x.id, entryOf(x.id).main.moves]));
  moveTo(-178);
  assert.equal(entryOf('u').main.getLatLng().lng, -175);
  assert.equal(entryOf('isaret').main.getLatLng().lng, -175);
  for (const x of entryOf('u').extras) assert.equal(x.getLatLng().lng, -175);
  assert.deepEqual(range(entryOf('cizgi').main), [-181, -179]);
  assert.deepEqual(range(entryOf('alan').main), [-185, -175]);
  assert.deepEqual(range(entryOf('ok').main), [-181, -179]);
  const [hw, he] = range(entryOf('ok').heads[0]);
  assert.ok(hw < -179 && he > -179 && hw > -181, `ok basi da bati kopyasinda, -179 ucunda ${hw}..${he}`);
  const c = entryOf('cember');
  assert.equal(c.main.getLatLng().lng, -175);
  assert.equal(c.extras[0].getLatLng().lng, -175);
  const lab = entryOf('alan').extras[0].getLatLng().lng;
  assert.ok(lab > -185 && lab < -175, `devlet adi ${lab}`);
  assert.equal(entryOf('avrupa').main.moves, before.avrupa, 'Avrupa isaretinin kaydirmasi degismedi: dokunulmadi');
  assert.equal(entryOf('avrupa').main.getLatLng().lng, 30);
  const mid = Object.fromEntries(ITEMS.map((x) => [x.id, entryOf(x.id).main.moves]));
  moveTo(-178);
  moveTo(-179);
  for (const x of ITEMS) assert.equal(entryOf(x.id).main.moves, mid[x.id], `${x.id} yeniden konumlanmadi`);
  const st = R.itemSeamStats('u');
  assert.equal(st.shift, 0);
  assert.equal(st.moved, 0);
});

test('surukleme ici denetim (itemsNeedReshift): yerlesimden sonra is yok; merkez kayinca tasinacak oge varsa evet, yan etkisiz', () => {
  moveTo(178);
  assert.equal(R.itemsNeedReshift(), false, 'yeni yerlesim');
  const moves = Object.fromEntries(ITEMS.map((x) => [x.id, entryOf(x.id).main.moves]));
  center = -178; // moveend yok: surukleme suruyor
  assert.equal(R.itemsNeedReshift(), true, 'Bering ogeleri bati kopyasina gececek');
  for (const x of ITEMS) assert.equal(entryOf(x.id).main.moves, moves[x.id], `${x.id} denetimde tasinmadi`);
  center = 30; // Avrupa: Bering ogeleri ne eski ne yeni kopyada gorunur
  assert.equal(R.itemsNeedReshift(), false, 'gorunmeyen ogeler icin is yok');
  moveTo(178);
});

test('surukle birak: kaydirilmis isaret kayda saklama cercevesinde gider (-175 -> -174, 186 degil); kaydirma 0 iken govde aynen', async () => {
  moveTo(178);
  const e = entryOf('u');
  assert.equal(e.main.getLatLng().lng, 185);
  sent.length = 0;
  e.main.at = { lat: 64.5, lng: 186 };
  e.main.fire('dragend');
  await wait();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].kind, 'item:update');
  assert.deepEqual(sent[0].patch, { geometry: { type: 'Point', coordinates: [-174, 64.5] } });
  // dogu kopyasindaki isaret dogu yonunde 180'i asinca da kendi cercevesinde: -174 -> -173
  // kaydirma 0: v29 ile ayni govde
  sent.length = 0;
  const a = entryOf('avrupa');
  a.main.at = { lat: 50.25, lng: 31.1234567 };
  a.main.fire('dragend');
  await wait();
  assert.deepEqual(sent[0].patch, { geometry: { type: 'Point', coordinates: [31.123457, 50.25] } });
});

test('Geoman duzenlemesi: bati kopyasinda cizilen 175-185 alanin dugumu kayda 175-185 cercevesinde gider', async () => {
  moveTo(-178);
  const e = entryOf('alan');
  assert.deepEqual(range(e.main), [-185, -175]);
  sent.length = 0;
  const ring = e.main.getLatLngs()[0].map((p) => ({ ...p }));
  ring[1] = { lat: 60, lng: -174 }; // 185 dugumu bir derece doguya
  e.main.at = [ring];
  e.main.fire('pm:edit');
  await wait(480);
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0].patch.geometry, { type: 'Polygon', coordinates: [[[175, 60], [186, 60], [185, 62], [175, 62], [175, 60]]] });
  const l = entryOf('cizgi');
  sent.length = 0;
  l.main.at = [{ lat: 65, lng: -181 }, { lat: 65.5, lng: -178.5 }];
  l.main.fire('pm:edit');
  await wait(480);
  assert.deepEqual(sent[0].patch.geometry, { type: 'LineString', coordinates: [[179, 65], [181.5, 65.5]] }, 'cizgi 180i sureklilikle asar');
});

test('cember: suruklenen merkez ve yaricap kayda saklama cercevesinde', async () => {
  moveTo(178);
  const e = entryOf('cember');
  sent.length = 0;
  e.main.at = { lat: 60, lng: 186 };
  e.main.fire('pm:edit');
  await wait(480);
  assert.deepEqual(sent[0].patch.geometry, { type: 'Point', coordinates: [-174, 60] });
  assert.equal(sent[0].patch.radiusKm, 100);
});

test('yeni gelen ve guncellenen oge de gorunum kopyasinda dogar (yama sonrasi)', async () => {
  moveTo(178);
  const items = store.raw.items.map((x) => (x.id === 'isaret' ? { ...x, geometry: { type: 'Point', coordinates: [-172, 66] } } : x));
  store.setState({ ...store.raw, items });
  await wait();
  assert.equal(entryOf('isaret').main.getLatLng().lng, 188);
  assert.equal(R.itemSeamStats('isaret').shift, 360);
});

test('itemBounds ve odak ogenin cizildigi kopyada', () => {
  moveTo(178);
  const b = R.itemBounds(store.view().itemsById.get('u'));
  assert.equal(b.a[1], 185);
  moveTo(-178);
  assert.equal(R.itemBounds(store.view().itemsById.get('u')).a[1], -175);
});

// ---------------------------------------------------------------- oteki cizimler
test('komutanlik baglari ve halka isaretlerin kopyasinda (179 ve -179: merkez 178de 179 ile 181 arasi kisa bag)', async () => {
  localStorage.setItem('nomos.commandLinks', JSON.stringify({ all: true, off: [] }));
  const CL = await import('../../public/js/commandlinks.js');
  const items = [
    ...store.raw.items,
    { ...base, id: 'kom', type: 'marker', title: 'Komuta', icon: { key: 'zm:infantry' }, command: { level: 'army' }, factionId: 'f_blue', geometry: { type: 'Point', coordinates: [179, 61] } },
    { ...base, id: 'alt', type: 'marker', title: 'Alt', icon: { key: 'zm:infantry' }, commandId: 'kom', factionId: 'f_blue', geometry: { type: 'Point', coordinates: [-179, 61] } },
  ];
  store.setState({ ...store.raw, items });
  moveTo(178);
  made.paths.length = 0;
  CL.initCommandLinks(ctx);
  const line = made.paths.find((p) => p.options.className === 'zm-cmd-line');
  assert.ok(line, 'bag cizgisi cizildi');
  const ends = lngs(line).sort((a, b) => a - b);
  assert.deepEqual(ends, [179, 181]);
  moveTo(-178);
  assert.deepEqual(lngs(line).sort((a, b) => a - b), [-181, -179], 'moveend ile bati kopyasina gecti');
});

test('bolme hayaleti gorunum kopyasinda', async () => {
  const G = await import('../../public/js/split-ghost.js');
  G.useGhostMap({ getCenter: () => ({ lat: 60, lng: 178 }), getPane: () => null });
  made.markers.length = 0;
  G.showGhost({ parts: [{ n: 1, lat: 60, lng: -175 }], ring: { lat: 60, lng: -175.5 } });
  assert.deepEqual(made.markers.map((m) => m.getLatLng().lng), [184.5, 185]);
  G.clearGhost();
  G.useGhostMap(null);
});

// ---------------------------------------------------------------- kaynak sozlesmesi (tarayicida ayrica denenir)
test('kaynak: catisma, olcum, halka, son konum, yonga, menzil halkasi, coklu hayalet ve bulten halkasi gorunum kopyasini kullanir', () => {
  const uses = {
    'public/js/battlefx.js': /nearView\(ll, run\.cLng\)/,
    'public/js/draw.js': /map\.on\('moveend', reshiftRuler\)/,
    'public/js/pick.js': /nearLng\(ctx\.map, c0\.x\)/,
    'public/js/lastseen.js': /map\.on\('moveend', reshift\)/,
    'public/js/presence.js': /itemShift\(map, src\)/, // SPEC-v33 3.5: src = oge ya da iyimser tahmindeki hali
    'public/js/panels/war.js': /r\.lng \+ shiftAt\(c, r\.lng\)/,
    'public/js/multisel-drag.js': /itemShiftAt\(c, it\)/,
    'public/js/bulletin-place.js': /nearLng\(map, place\.lng\)/,
  };
  for (const [file, re] of Object.entries(uses)) assert.match(read(file), re, file);
  const r = read('public/js/render.js');
  assert.match(r, /const shift = center \? drawShift\(/, 'secili ogenin menzil halkasi');
  // SPEC-v33 3.8: zoomend baglantisi kalkti (Leaflet her zoomend'i moveend izler)
  assert.ok(r.indexOf("map.on('moveend resize', reshiftAll);") > 0
    && r.indexOf("map.on('moveend resize', reshiftAll);") < r.indexOf("map.on('moveend resize', () => cullNow());"), 'moveend once kaydirir sonra ayiklar');
});

// ---------------------------------------------------------------- duzeltme 2 (dogrula-kod-1 K1, K2, K3)
// K1: 180'de kesik bicimde saklanan cokgen oge (Rusya'dan bolunen yeni devlet: Cukotka -180..-170 ve 170..180) dikissiz,
// tek parca cizilir; Geoman duzenlemesi saklanan dugum yapisini korur ve kayit v29 bicimindedir.
const KESIK = {
  type: 'MultiPolygon',
  coordinates: [
    [[[-180, 64], [-170, 64], [-170, 68], [-180, 68], [-180, 64]]],
    [[[170, 62], [180, 62], [180, 68], [170, 68], [170, 62]]],
  ],
};
const segmentsOf = (layer) => {
  const out = [];
  const walkRings = (x) => {
    if (!Array.isArray(x) || !x.length) return;
    if (x[0] && typeof x[0].lng === 'number') {
      for (let i = 0; i < x.length; i++) out.push([x[i], x[(i + 1) % x.length]]);
      return;
    }
    x.forEach(walkRings);
  };
  walkRings(layer.getLatLngs());
  return out;
};
// 180 + kaydirma boylaminda, 64..68 enlemi arasinda kalan dikey kenar (ic dikis cizgisi) sayisi
const seamEdges = (layer, x) => segmentsOf(layer).filter(([a, b]) => Math.abs(a.lng - x) < 1e-9 && Math.abs(b.lng - x) < 1e-9
  && Math.max(a.lat, b.lat) > 64 && Math.min(a.lat, b.lat) < 68 && a.lat !== b.lat).length;
const pmMock = () => ({ on: false, enables: 0, enable() { this.on = true; this.enables++; }, disable() { this.on = false; }, enabled() { return this.on; } });
L.PM = { reInitLayer(l) { l.pm = pmMock(); } };
// sunucu yankisi: yama yolu (upsertItem), butun durumu yeniden kurmaz
const echo = (item) => { store.applyPatch({ items: { upsert: [structuredClone(item)] } }); return wait(); };

async function addItems(extra) {
  const ids = new Set(extra.map((x) => x.id));
  const items = [...store.raw.items.filter((x) => !ids.has(x.id)), ...extra.map((x) => structuredClone(x))];
  store.setState({ ...store.raw, items });
  await wait();
}

test('duzeltme 2 K1: kesik bicimli devlet ogesi merkez 178de 170..190, -178de -190..-170; ic dikis yok, ad ve kutu ayni kopyada', async () => {
  moveTo(178);
  await addItems([{ ...base, id: 'kesik', type: 'polygon', kind: 'state', title: 'Dogu', geometry: KESIK }]);
  const V = await import('../../public/js/view-copy.js');
  assert.equal(V.geomCenterLng(KESIK), 180, 'kesik geometrinin cizim merkezi 180 (0 degil)');
  let e = entryOf('kesik');
  assert.equal(e.shift, 0);
  assert.deepEqual(range(e.main), [170, 190]);
  assert.equal(seamEdges(e.main, 180), 0, '180 boyunca ic cizgi yok');
  let lab = e.extras[0].getLatLng().lng;
  assert.ok(lab > 170 && lab < 190, `devlet adi ${lab}`);
  assert.deepEqual([e.box[0], e.box[2]], [170, 190]);
  assert.equal(R.itemBounds(store.view().itemsById.get('kesik')).a[1], 170);
  moveTo(-178);
  e = entryOf('kesik');
  assert.equal(e.shift, -360);
  assert.deepEqual(range(e.main), [-190, -170]);
  assert.equal(seamEdges(e.main, -180), 0);
  lab = e.extras[0].getLatLng().lng;
  assert.ok(lab > -190 && lab < -170, `devlet adi ${lab}`);
  assert.deepEqual([e.box[0], e.box[2]], [-190, -170]);
});

// Devletin siniri secince degil aracla degisir (SPEC-v46 3.5): dugumu secince acilan, cizilmis alandir
const asDrawing = (id) => { for (const it of [entryOf(id).item, store.raw.items.find((x) => x.id === id)]) it.kind = 'region'; };

test('duzeltme 2 K1: kesik bicimli alanin Geoman duzenlemesi saklanan dugum yapisinda; kayit v29 bicimi, kapaninca dikissiz cizim', async () => {
  moveTo(-178);
  asDrawing('kesik');
  const e = entryOf('kesik');
  e.main.pm = pmMock();
  store.select({ kind: 'item', id: 'kesik' });
  await wait();
  assert.equal(e.main.pm.enabled(), true, 'duzenleme acildi');
  // parca basina: bati parcasi -180..-170 (ofset 360 + kaydirma -360), dogu parcasi -190..-180
  const parts = e.main.getLatLngs();
  assert.equal(parts.length, 2, 'iki parca (saklanan yapi)');
  const pr = (poly) => { const l = poly.flat().map((x) => x.lng); return [Math.min(...l), Math.max(...l)]; };
  assert.deepEqual(pr(parts[0]), [-180, -170]);
  assert.deepEqual(pr(parts[1]), [-190, -180]);
  sent.length = 0;
  // Leaflet halkasi kapanis noktasiz
  const open = (ring) => { const a = ring[0]; const b = ring[ring.length - 1]; return a.lat === b.lat && a.lng === b.lng ? ring.slice(0, -1) : ring; };
  const p0 = parts[0].map(open);
  const p1 = parts[1].map((ring) => open(ring).map((x) => ({ ...x })));
  p1[0][0] = { lat: 62, lng: -191 }; // dogu parcasinin 170 dugumu bir derece batiya
  e.main.at = [p0, p1];
  e.main.fire('pm:edit');
  await wait(480);
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0].patch.geometry, {
    type: 'MultiPolygon',
    coordinates: [
      [[[-180, 64], [-170, 64], [-170, 68], [-180, 68], [-180, 64]]],
      [[[169, 62], [180, 62], [180, 68], [170, 68], [169, 62]]],
    ],
  }, 'kayit saklanan bicimde: bati parcasi eksi boylamda, dogu parcasi 169..180');
  // yanki (sunucudan gelen ayni geometri) duzenlemeyi bozmaz: oge yeniden kurulmaz
  await echo({ ...store.raw.items.find((x) => x.id === 'kesik'), geometry: sent[0].patch.geometry });
  assert.equal(entryOf('kesik'), e, 'kendi yankimiz: katman yerinde');
  assert.equal(e.main.pm.enabled(), true);
  store.select(null);
  await wait();
  assert.equal(e.raw, false);
  assert.deepEqual(range(e.main), [-191, -170], 'duzenleme kapaninca yeni geometri dikissiz cizilir');
  assert.equal(seamEdges(e.main, -180), 0);
});

test('duzeltme 2 K3: kaydirmada ayiklama kutusu da tasinir (e.box cizim cercevesinde)', () => {
  moveTo(178);
  assert.deepEqual(entryOf('u').box, [185, 64, 185, 64]);
  moveTo(-178);
  assert.deepEqual(entryOf('u').box, [-175, 64, -175, 64]);
  assert.deepEqual([entryOf('alan').box[0], entryOf('alan').box[2]], [-185, -175]);
});

test('duzeltme 2 K3: duzenleme acikken kopya degisince duzenleme yeniden acilir; yanki sameShape ile yerinde kalir', async () => {
  moveTo(178);
  asDrawing('alan');
  const e = entryOf('alan');
  e.main.pm = pmMock();
  store.select({ kind: 'item', id: 'alan' });
  await wait();
  assert.equal(e.main.pm.enabled(), true);
  const n0 = e.main.pm.enables;
  moveTo(-178);
  assert.equal(e.shift, -360);
  assert.equal(e.main.pm.enabled(), true, 'yeni kopyada duzenleme acik');
  assert.ok(e.main.pm.enables > n0, 'duzenleme yeniden acildi');
  // kaydirilmis kopyada duzenleme ve kendi yankimiz: katman yeniden kurulmaz
  sent.length = 0;
  const ring = e.main.getLatLngs()[0].map((x) => ({ ...x }));
  ring[0] = { lat: 59.5, lng: -185 };
  e.main.at = [ring];
  e.main.fire('pm:edit');
  await wait(480);
  assert.equal(sent.length, 1);
  const g = sent[0].patch.geometry;
  assert.deepEqual(g.coordinates[0][0], [175, 59.5]);
  await echo({ ...store.raw.items.find((x) => x.id === 'alan'), geometry: g });
  assert.equal(entryOf('alan'), e, 'yanki: ayni kayit, duzenleme bozulmadi');
  store.select(null);
  await wait();
});

test('duzeltme 2 K3: geri alma 6 ondaliga yuvarlar (kayan nokta gurultusu govdeye girmez)', async () => {
  const V = await import('../../public/js/view-copy.js');
  assert.deepEqual(V.unshiftGeometry({ type: 'Point', coordinates: [185.12345678, 64] }, 360).coordinates, [-174.876543, 64]);
  const offs = [360, 0];
  const back = V.unshiftParts({ type: 'MultiPolygon', coordinates: [[[[180.12345678, 1], [181, 1], [181, 2], [180.12345678, 1]]], [[[170.3, 1], [171, 2], [170.3, 1]]]] }, offs, 0);
  assert.deepEqual(back.coordinates[0][0][0], [-179.876543, 1]);
  assert.deepEqual(back.coordinates[1][0][0], [170.3, 1], 'ofset 0 parca aynen');
});

test('duzeltme 2 K3: secili topcunun menzil halkasi isaretin kopyasinda; cember yaricap etiketi merkezin dogusunda', async () => {
  moveTo(178);
  store.setState({ ...store.raw, unitTypes: [...(store.raw.unitTypes || []), { id: 't_top', name: 'Top', category: 'artillery', rangeKm: 30 }] });
  await addItems([
    { ...base, id: 'topcu', type: 'marker', title: 'Topcu', icon: { key: 'zm:infantry' }, forces: [{ typeId: 't_top', count: 4 }], geometry: { type: 'Point', coordinates: [-175, 61] } },
    { ...base, id: 'cember2', type: 'circle', title: 'Uc', radiusKm: 100, geometry: { type: 'Point', coordinates: [179.9, 60] } },
  ]);
  made.circles.length = 0;
  store.select({ kind: 'item', id: 'topcu' });
  await wait();
  const ring = made.circles.find((c) => c.options.className === 'zm-range-ring');
  assert.ok(ring, 'menzil halkasi cizildi');
  assert.equal(ring.getLatLng().lng, 185, 'halka 185te (isaretle ayni kopya)');
  store.select(null);
  await wait();
  const edge = entryOf('cember2').extras[1].getLatLng().lng;
  assert.ok(edge > 179.9 && edge < 182, `yaricap etiketi 180i asar, -179 kopyasina sarilmaz: ${edge}`);
});

test('duzeltme 2 K2: imlecsiz yapistirma, ozgun oge cizili kopyasinda ekrandaysa onun yanina', async () => {
  const D = await import('../../public/js/draw.js');
  const bounds = (w, e) => ({ contains: (p) => p.lng >= w && p.lng <= e && p.lat >= 40 && p.lat <= 80 });
  const m = (c, w, e) => ({ getCenter: () => ({ lat: 60, lng: c }), getBounds: () => bounds(w, e) });
  assert.deepEqual(D.pasteOrigin(m(178, 160, 196), { lat: 66, lng: -175 }), { lat: 66, lng: 185 }, 'cizili kopya 185te');
  assert.deepEqual(D.pasteOrigin(m(20, 0, 40), { lat: 50, lng: 30 }), { lat: 50, lng: 30 }, 'saklanan konum ekranda: aynen (v29)');
  assert.deepEqual(D.pasteOrigin(m(20, 0, 40), { lat: 66, lng: -175 }), { lat: 60, lng: 20 }, 'hicbiri ekranda degil: ekranin ortasi');
});
