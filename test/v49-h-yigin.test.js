// v49 kol H: yan yana acilmis (zm-apart) ikon elde tasininca birakilan yere kaydedilir, vazgecince kayit degismez; olcum kayitli yeri
// tutar, ipucu ve catisma efekti ikonun gorundugu yerdedir (Y-1, Y-2, Y-4, Z-1); oteki masanin haritasi savasa kaymaz (Z-2).
// Kurgusal Model BM kriz haritasi, zararsiz egitim yazilimi: sayilar soyut oyun verisidir.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import { FakeEl, fire } from './v18-panel-sahte-dom.js';
import { BLUE, ROOT, docCapture, map, mapEl, setWorld, store, ui, wait } from './v25-komutanlik-ortak.js';

const read = (f) => fs.readFileSync(new URL(f, ROOT), 'utf8').replace(/\r\n/g, '\n');

// ---------------------------------------------------------------- sahte Leaflet: suruklemesi gercek Draggable'in sirasiyla
const ll = (a, b) => (Array.isArray(a) ? { lat: a[0], lng: a[1] } : typeof a === 'object' ? { lat: a.lat, lng: a.lng } : { lat: a, lng: b });
const pt = (x, y) => {
  if (Array.isArray(x)) return pt(x[0], x[1]);
  if (x && typeof x === 'object') return pt(x.x, x.y);
  return { x, y, add: (o) => pt(x + (o.x ?? o[0]), y + (o.y ?? o[1])), distanceTo: (o) => Math.hypot(o.x - x, o.y - y) };
};
const K = 100; // 1 derece = 100 piksel
class FMarker {
  constructor(at, o) {
    this.at = ll(at); this.options = o || {}; this.h = {}; this.el = new FakeEl('div');
    this.dragging = { enable() {}, disable: () => { this.dragging._draggable._moving = false; }, _draggable: { _startPos: null, _startPoint: pt(0, 0), _moving: false, options: {}, _updatePosition: () => this.koy(this.d._newPos) } };
  }
  on(n, fn) { for (const x of n.split(' ')) (this.h[x] ||= []).push(fn); return this; }
  off(n, fn) { for (const x of n.split(' ')) this.h[x] = (this.h[x] || []).filter((f) => f !== fn); return this; }
  fire(n) { for (const fn of this.h[n] || []) fn({ target: this }); return this; }
  bindTooltip(_, o) { this.tip = { options: { ...o }, isOpen: () => true, update: () => { this.tips = (this.tips || 0) + 1; } }; return this; }
  getTooltip() { return this.tip; }
  setTooltipContent() { return this; }
  addTo() { return this; }
  remove() { return this; }
  getElement() { return this.el; }
  // gercekte setIcon tutamagi yeniden kurar: basili ya da suren surukleme dragend'siz biter
  setIcon(icon) { this.options.icon = icon; this.kurulan = (this.kurulan || 0) + 1; this.dragging._draggable._moving = false; this.kesik = true; }
  setZIndexOffset() {}
  getLatLng() { return this.at; }
  setLatLng(v) { this.at = ll(v); return this; }
  // Leaflet Draggable: _onDown yeri okur, ilk harekette dragstart, sonra _startPos + fark
  tut() { this.d = this.dragging._draggable; this.d._startPos = pt(map.latLngToLayerPoint(this.at)); this.basladi = this.kesik = false; return this; }
  koy(p) { this.at = map.layerPointToLatLng(p); return this.fire('drag'); }
  cek(dx, dy) {
    if (this.kesik || (!dx && !dy)) return this;
    if (!this.basladi) { this.fire('dragstart'); this.basladi = true; }
    this.d._moving = true;
    return this.koy(this.d._startPos.add([dx, dy]));
  }
  // basilan noktaya donus: Leaflet yok sayar, belge olayi yine gelir
  don() { for (const fn of docCapture.mousemove || []) fn({ clientX: 0, clientY: 0 }); return this; }
  birak() { if (this.kesik) return this; this.d._moving = false; return this.fire('dragend'); }
}
Object.assign(L, {
  Marker: FMarker, latLng: ll, point: pt, marker: (at, o) => new FMarker(at, o),
  layerGroup: (list = []) => ({ addTo() { return this; }, remove() {}, clearLayers() {}, eachLayer(fn) { list.forEach(fn); } }),
  latLngBounds: (list) => list,
});
map.getZoom = () => 7;
map.latLngToLayerPoint = map.latLngToContainerPoint = (v) => { const p = ll(v); return pt(Math.round(p.lng * K), Math.round(-p.lat * K)); };
map.layerPointToLatLng = map.containerPointToLatLng = (p) => ({ lat: -p.y / K, lng: p.x / K });
mapEl.getBoundingClientRect = () => ({ left: 0, top: 0, right: 1000, bottom: 800, width: 1000, height: 800 });

const sent = [];
const ctx = { store, map, ui, op: async (kind, data) => { sent.push({ kind, ...data }); return {}; } };
const unit = (id, lng, lat, factionId = 'f_blue') => ({
  id, layerId: 'l1', type: 'marker', title: id, icon: { key: 'zm:infantry', size: 36 }, geometry: { type: 'Point', coordinates: [lng, lat] }, visibility: { mode: 'inherit' }, factionId,
});
const stack = (n) => Array.from({ length: n }, (_, i) => unit(`u${String(i).padStart(2, '0')}`, 5, -3));
const px = (c) => [Math.round(c[0] * K), Math.round(-c[1] * K)];
let R;
const entry = (id) => R.itemEntryForTest(id);
async function scene(items, more) { setWorld({ items, ...more }); await wait(120); sent.length = 0; }
const shown = (id) => { const e = entry(id); const p = map.latLngToLayerPoint(e.main.getLatLng()); const a = e.apart || [0, 0]; return [p.x + a[0], p.y + a[1]]; };

before(async () => {
  setWorld({ items: [] });
  R = await import('../public/js/render.js');
  R.initRender(ctx);
});

for (const n of [3, 7, 12]) {
  test(`Y-1: ${n} birlikli yigindan suruklenen ikon birakildigi piksele kaydedilir`, async () => {
    await scene(stack(n));
    for (const id of ['u00', `u${String(n - 1).padStart(2, '0')}`]) {
      const from = shown(id);
      const e = entry(id);
      assert.ok(e.apart, 'acilmis');
      const chips = [];
      const off = store.on('item:drag', (d) => chips.push(d));
      e.main.tut().cek(40, 20);
      assert.deepEqual(shown(id), [from[0] + 40, from[1] + 20], 'surukleme boyunca farenin altinda');
      assert.equal(e.main.el.classList.contains('zm-apart'), false);
      e.main.cek(170, 60).birak();
      off();
      assert.deepEqual(px(sent.at(-1).patch.geometry.coordinates), [from[0] + 170, from[1] + 60]);
      assert.deepEqual(map.latLngToLayerPoint(e.extras[0].getLatLng()).x, from[0] + 170, 'ad etiketi ikonla');
      assert.equal(Math.round(chips.filter((d) => d.phase === 'move').at(-1).lng * K), from[0] + 170, 'yonga ikonla');
    }
  });
}

test('Y-1: karsi taraflari ayiran eski kayma da (apartPlan) kayda katilir', async () => {
  await scene([unit('a', 5, -3), unit('b', 5.02, -3, 'f_red')]);
  const from = shown('a');
  assert.ok(entry('a').apart && entry('b').apart);
  entry('a').main.tut().cek(-90, 30).birak();
  assert.deepEqual(px(sent[0].patch.geometry.coordinates), [from[0] - 90, from[1] + 30]);
});

test('Y-1 vazgecme: alindigi yere birakilan ya da yarida kesilen surukleme kaydi degistirmez, ikon yigindaki yerine doner', async () => {
  await scene(stack(5));
  const from = shown('u01');
  const e = entry('u01');
  e.main.tut().cek(80, 50);
  assert.equal(e.main.d.options.clickTolerance, 0, 'geri gelen ikon farenin gerisinde kalmaz');
  e.main.cek(1, 2).birak();
  assert.deepEqual(sent, []);
  assert.deepEqual(shown('u01'), from);
  assert.equal('clickTolerance' in e.main.d.options, false);
  store.select({ kind: 'item', id: 'u01' });
  await wait();
  e.main.tut().cek(80, 50);
  store.select(null); // Esc
  await wait();
  assert.deepEqual(sent, []);
  assert.deepEqual(shown('u01'), from, 'ayni karede');
});

test('Y-1 vazgecme: tam tutuldugu piksele donen ikon da kaydi degistirmez (yiginda ve tek basina)', async () => {
  await scene([...stack(3), unit('tek', 1.004, -1.004)]);
  for (const id of ['u00', 'tek']) {
    const from = shown(id);
    const e = entry(id);
    e.main.tut().cek(90, 40).don();
    assert.deepEqual(shown(id), from, `${id}: ikon farenin altinda`);
    e.main.birak();
    assert.deepEqual(sent, [], id);
    assert.deepEqual(shown(id), from);
    e.main.tut().cek(90, 40).birak();
    assert.equal(sent.length, 1, `${id}: gercek tasima kayda gider`);
    sent.length = 0;
  }
  assert.deepEqual([entry('tek').main.at.lng, store.rawItem('tek').geometry.coordinates[0]], [1.9, 1.004]);
});

// ---------------------------------------------------------------- surukleme ortasinda gelen yama (iki masa)
const yama = async (id, change) => { store.applyPatch({ items: { upsert: [{ ...store.rawItem(id), ...change }] } }); await wait(); };
test('Y-1: surukleme surerken baska oge degisince surukleme kopmaz; birakilan piksel kayda gecer', async () => {
  for (const id of ['u01', 'tek']) {
    await scene([...stack(3), unit('tek', 1, -1), unit('uzak', 9, -7)]);
    store.select({ kind: 'item', id });
    await wait();
    const from = shown(id);
    const e = entry(id);
    const { kurulan } = e.main;
    e.main.tut();
    await yama('uzak', { title: 'basili iken' });
    e.main.cek(60, 40);
    await yama('uzak', { title: 'yeni ad' });
    assert.equal(entry(id), e);
    assert.equal(e.main.kurulan, kurulan, 'ayni ikon yeniden kurulmaz');
    e.main.cek(100, 80).birak();
    assert.deepEqual(px(sent.at(-1).patch.geometry.coordinates), [from[0] + 100, from[1] + 80]);
    store.select(null);
    await wait();
  }
});

test('Y-1: eldeki birligin kendisi degisince (ad) surukleme surer, yeni ad birakinca cizilir; vazgecmede de', async () => {
  await scene([...stack(3), unit('tek', 1, -1)]);
  store.select({ kind: 'item', id: 'tek' });
  await wait();
  const from = shown('tek');
  const e = entry('tek');
  e.main.tut().cek(60, 40);
  await yama('tek', { title: 'Yeni ad', icon: { key: 'zm:armor', size: 36 } });
  assert.equal(entry('tek'), e, 'elde');
  e.main.cek(100, 80).birak();
  const { coordinates } = sent.at(-1).patch.geometry;
  assert.deepEqual(px(coordinates), [from[0] + 100, from[1] + 80]);
  await yama('tek', { geometry: { type: 'Point', coordinates } });
  assert.notEqual(entry('tek'), e, 'yankida yeni haliyle kurulur');
  assert.match(entry('tek').extras[0].options.icon.options.html, /Yeni ad/);
  const f = entry('tek');
  f.main.tut().cek(60, 40);
  await yama('tek', { title: 'Ucuncu ad' });
  f.main.don().birak();
  await wait();
  assert.equal(sent.length, 1);
  assert.match(entry('tek').extras[0].options.icon.options.html, /Ucuncu ad/, 'yanki gelmeyecek: hemen');
  assert.deepEqual(px(store.rawItem('tek').geometry.coordinates), shown('tek'));
  store.select(null);
  await wait();
});

test('Y-1: kopma kacinilmazsa (oge silindi, katman kilitlendi) ikon eski yerinde durur ve soylenir; Esc\'te soylenmez', async () => {
  const said = [];
  ctx.ui = { ...ui, toast: (m) => said.push(m) };
  try {
    for (const how of ['esc', 'kilit', 'silme', 'yenileme']) {
      await scene([unit('tek', 1, -1), unit('uzak', 9, -7)]);
      store.select({ kind: 'item', id: 'tek' });
      await wait();
      said.length = 0;
      entry('tek').main.tut().cek(60, 40);
      if (how === 'esc') store.select(null);
      else if (how === 'kilit') store.applyPatch({ layers: { upsert: [{ ...store.raw.layers.find((l) => l.id === 'l1'), locked: true }] } });
      else if (how === 'silme') store.applyPatch({ items: { remove: ['tek'] } });
      else store.emit('change', { full: true });
      await wait();
      assert.equal(said.filter((m) => /Taşıma yapılmadı/.test(m)).length, how === 'esc' ? 0 : 1, how);
      if (how !== 'silme') assert.deepEqual(shown('tek'), [100, 100], how);
      assert.deepEqual(sent, [], how);
      store.select(null);
      await wait();
    }
  } finally { ctx.ui = ui; }
});

test('Y-1: sunucu reddederse yeniden kurulan ikon yigindaki yerine acilir', async () => {
  await scene(stack(3));
  const from = shown('u02');
  const { op } = ctx;
  ctx.op = async () => { throw new Error('ret'); };
  try { entry('u02').main.tut().cek(100, 0).birak(); await wait(120); } finally { ctx.op = op; }
  assert.deepEqual(shown('u02'), from);
});

// ---------------------------------------------------------------- birden cok secili birlik
async function drag(ids, held, dx, dy) {
  const { createMultiSelDrag } = await import('../public/js/multisel-drag.js');
  const ghost = [];
  const doc = { createElement: (t) => new FakeEl(t), createElementNS: (_, t) => { const n = new FakeEl(t); ghost.push(n); return n; } };
  const panes = {};
  let moved = null;
  const api = createMultiSelDrag({
    map: { ...map, mouseEventToContainerPoint: (e) => pt(e.x, e.y), getPane: (n) => panes[n], createPane: (n) => (panes[n] = new FakeEl('div')), getCenter: map.getCenter },
    store, container: mapEl, doc, move: async (list, d) => { moved = { list, d }; return true; }, toast() {}, announce() {}, itemAt: () => held, nodesOf: () => [], focus() {}, isTouch: () => false,
    offlineText: () => '', shiftOf: R.iconShift, spreadOf: R.groupSpread, seen: R.seenItem,
  });
  store.selectMany(ids);
  const [x, y] = shown(held);
  const ev = (type, a, b) => ({ type, target: mapEl, x: a, y: b, button: 0, buttons: 1, preventDefault() {}, stopImmediatePropagation() {} });
  api.onDown(ev('mousedown', x + 5, y + 5));
  api.onMove(ev('mousemove', x + 5 + dx + 30, y + 5 + dy));
  api.onMove(ev('mousemove', x + 5 + dx, y + 5 + dy));
  api.onUp(ev('mouseup', x + 5 + dx, y + 5 + dy));
  await wait();
  const dots = ghost.filter((n) => n.getAttribute('class') === 'zm-multi-ghost-dot').map((n) => [Number(n.getAttribute('cx')) + dx, Number(n.getAttribute('cy')) + dy]);
  return { moved, dots, from: [x, y] };
}

test('Y-1: birlikte suruklenen secimde tutulan ikon birakilan yerde durur; hayalet birakinca acilacak yerleri gosterir', async () => {
  for (const [ids, held] of [[['u00', 'u01'], 'u01'], [['u00', 'u01', 'u02', 'u03', 'u04'], 'u03'], [['u02', 'tek'], 'u02'], [['u02', 'tek'], 'tek']]) {
    await scene([...stack(5), unit('tek', 1, -1)]);
    const { moved, dots, from } = await drag(ids, held, 150, -60);
    // sunucunun yazacagi yerlerle sahne yeniden kurulur
    const items = store.raw.items.map((it) => (moved.list.includes(it.id) ? { ...it, geometry: { type: 'Point', coordinates: [it.geometry.coordinates[0] + moved.d.dLng, it.geometry.coordinates[1] + moved.d.dLat] } } : it));
    await scene(items);
    const near = (a, b, why) => assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) <= 1, `${ids} / ${held} ${why}: ${a} ${b}`);
    near(shown(held), [from[0] + 150, from[1] - 60], 'tutulan');
    ids.forEach((id, i) => near(shown(id), dots[i], 'hayalet'));
  }
  await scene(stack(5));
  assert.equal((await drag(['u00', 'u01'], 'u01', 2, 1)).moved, null, 'alindigi yere birakmak vazgecmektir');
});

test('Y-1: iyimser tasimada yeni acilma ayni karede; kutu secimi ikonu gorundugu yerden alir', async () => {
  await scene(stack(5));
  R.previewMove([['u00', { type: 'Point', coordinates: [8, -5] }]]);
  assert.equal(entry('u00').apart, null);
  const it = R.seenItem(store.view().itemsById.get('u01'));
  assert.deepEqual(px(it.geometry.coordinates), shown('u01'));
});

test('Y-2: olcum acilmis ikonun her yerinden kayitli yeri tutar; acilmamis ikonda 12 piksel kurali ayni', async () => {
  await scene([...stack(7), unit('tek', 1, -1)]);
  for (const { id } of stack(7)) {
    const [x, y] = shown(id);
    for (const d of [0, 12]) assert.deepEqual(R.snapLatLng(map.layerPointToLatLng(pt(x + d, y))), { lat: -3, lng: 5 }, id);
  }
  assert.deepEqual(R.snapLatLng(map.layerPointToLatLng(pt(112, 100))), { lat: -1, lng: 1 });
  assert.equal(R.snapLatLng(map.layerPointToLatLng(pt(113, 100))), null);
});

test('Y-4: ipucu ikonun gorundugu yerde; efekt payi yalniz ikon o noktadayken okunur, delegede belirsiz noktada pay yok', async () => {
  await scene([...stack(3), unit('a', 8, -3), unit('b', 8.02, -3, 'f_red')]);
  const e = entry('u01');
  assert.deepEqual(e.main.tip.options.offset, [e.apart[0], e.apart[1] - 14]);
  assert.ok(e.main.tips >= 1, 'acik ipucu yerine gider');
  assert.deepEqual(R.shiftAtSpot('u01', [-3, 5]), e.apart);
  assert.equal(R.shiftAtSpot('u01', [-4, 5]), null);
  assert.equal(R.shiftAtSpot(null, [-3, 5]), null, 'uc ikon: hangisi oldugu belli degil');
  assert.deepEqual(R.shiftAtSpot(null, [-3, 8]), entry('a').apart);
  assert.deepEqual(R.seenLatLng('u01', { lat: -3, lng: 5 }), map.layerPointToLatLng(pt(...shown('u01'))), 'bag, halka ve yonga');
  const rev = R.spreadRev();
  await scene(stack(2));
  assert.ok(R.spreadRev() > rev);
});

// ---------------------------------------------------------------- catisma efekti (battlefx.js'in haritasi bu sahnenin haritasi)
globalThis.__harita = map;
registerHooks({
  resolve(spec, context, next) {
    if (spec === './map.js' && String(context.parentURL).split('?')[0].endsWith('/battlefx.js')) return { url: 'data:text/javascript,export const getMap = () => globalThis.__harita;', shortCircuit: true };
    return next(spec, context);
  },
});
const drawn = [];
async function fx() {
  globalThis.matchMedia = window.matchMedia = () => ({ matches: false });
  globalThis.ResizeObserver = class { observe() {} disconnect() {} };
  const g2d = new Proxy({}, { get: (_, k) => (k === 'createRadialGradient' ? (x, y) => { drawn.push([x, y]); return { addColorStop() {} }; } : () => {}), set: () => true });
  FakeEl.prototype.getContext = () => g2d;
  const frames = [];
  globalThis.requestAnimationFrame = (fn) => frames.push(fn);
  globalThis.cancelAnimationFrame = () => {};
  return { B: await import('../public/js/battlefx.js'), frames };
}

test('Y-4 ve Z-2: atis ikonun gorundugu yerden cikar; harita yalniz sonucu uygulayan oturumda savasa gider', async () => {
  const { B, frames } = await fx();
  B.initBattleFx();
  const flown = [];
  map.flyToBounds = (b) => flown.push(b);
  await scene([...stack(7), unit('h', 8, -3, 'f_red')]);
  const left = stack(7).map((u) => u.id).sort((a, b) => shown(a)[0] - shown(b)[0])[0];
  const view = (reportId) => ({
    reportId, mode: 'strike', roundMs: 2600, durationMs: 2600, ends: [],
    rounds: [{ downs: [], shots: [{ fromId: left, toId: 'h', from: [-3, 5], to: [-3, 8], fx: 'shell', power: 5, air: false, far: 0 }] }],
  });
  store.emit('battlefx', view('r1'));
  assert.equal(flown.length, 0, 'oteki masa: bant ve Goster kalir');
  const banner = document.getElementById('map-wrap').querySelector('.fx-banner');
  fire(banner.querySelectorAll('button').find((b) => /Göster/.test(b.textContent)), 'click');
  assert.equal(flown.length, 1);
  B.expectFxPlay('r2');
  store.emit('battlefx', view('r1'));
  assert.equal(flown.length, 1, 'baska masanin savasi');
  store.emit('battlefx', view('r2'));
  assert.equal(flown.length, 2);
  assert.ok(B.takeFxPlay() instanceof Promise);
  assert.equal(B.takeFxPlay(), null);
  // namlu isigi ikondan en cok 12 piksel saga sapar: kayitli noktadan (500) ciksaydi 488'in soluna hic dusmezdi
  const [x] = shown(left);
  assert.ok(x < 470);
  drawn.length = 0;
  const now = performance.now();
  for (let k = 0; k < 2400; k += 60) frames.at(-1)(now + 700 + k);
  assert.ok(Math.min(...drawn.map((p) => p[0])) <= x + 12, `${Math.min(...drawn.map((p) => p[0]))} / ${x}`);
});

test('Z-2: delege ekrani hicbir kosulda kaymaz; SPEC karari yazar', async () => {
  const { B } = await fx();
  const flown = [];
  map.flyToBounds = (b) => flown.push(b);
  setWorld({ me: BLUE, items: [] });
  B.expectFxPlay('r3');
  store.emit('battlefx', { mode: 'battle', roundMs: 900, durationMs: 900, ends: [], rounds: [{ downs: [], shots: [{ from: [-3, 5], to: [-3, 8], fx: 'shell', power: 1 }] }] });
  assert.equal(flown.length, 0);
  assert.match(read('docs/SPEC-v5.md'), /yalnız sonucu uygulayan oturumda çatışmaya gider/);
});

// ---------------------------------------------------------------- telefon (gercek olcu raporda)
test('Y-3, Y-5: oneriler kendi icinde kayar, kapali adimin yazisi numarayla hizali', () => {
  const pick = read('public/css/icons-io.css');
  const phone = pick.slice(pick.lastIndexOf('@media', pick.indexOf('.zm-force-chips { flex-wrap: nowrap')));
  assert.match(phone, /\.zm-pick-opts > \.zm-pick-force \{ flex-direction: column; flex-wrap: nowrap; align-items: stretch; \}/, 'temel kuralla ayni agirlikta');
  assert.match(read('public/css/base.css'), /@media \(max-width: 720px\) \{ \.start-pick \{ min-height: 44px; margin-block: -10px; \} \}/);
});
