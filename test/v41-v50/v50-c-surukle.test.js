// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). v50 kol C: birlik ya da komutanlik suruklenirken bag cizgisi, halka ve
// seviye rozeti ikonla gider (tek isaret, birlikte surukleme, 180 otesi); vazgecince ve sunucu reddedince kayitli yerine doner; karede
// tek cizim, yerinde duranlar yeniden cizilmez.
import test from 'node:test';
import assert from 'node:assert/strict';
import { FakeEl } from '../yardimcilar/v18-panel-sahte-dom.js';
import { drawn, map, mk, panes, sampleItems, setWorld, store, at as pt } from '../yardimcilar/v25-komutanlik-ortak.js';

const Layer = Object.getPrototypeOf(L.Marker);
Layer.prototype.setLatLng = function setLatLng(v) { this.at = v; this.moves = (this.moves || 0) + 1; return this; };
const K = 10; // 1 derece = 10 piksel
map.layerPointToLatLng = (p) => ({ lat: -p.y / K, lng: p.x / K });
map.latLngToLayerPoint = (p) => ({ x: p.lng * K, y: -p.lat * K });
map.containerPointToLayerPoint = () => ({ x: 7, y: 9 });
// Tuval: son cizimdeki halka merkezleri ve cizgi uclari (katman pikseli), her temizlikte bastan
const tuval = { rings: [], links: [], n: 0 };
let uc = null;
FakeEl.prototype.getContext = () => ({
  setTransform: (...a) => { tuval.m = a; }, clearRect: () => { Object.assign(tuval, { rings: [], links: [] }); tuval.n++; }, beginPath() {}, fill() {}, stroke() {},
  arc: (x, y) => { tuval.rings.push(`${x / K},${-y / K}`); }, moveTo: (x, y) => { uc = `${x / K},${-y / K}`; }, lineTo: (x, y) => { tuval.links.push(`${uc}>${x / K},${-y / K}`); },
});
const acik = () => { const p = panes.zCommand; return p.children.some((c) => c.className === 'zm-cmd-drag'); };
let frames = [];
globalThis.requestAnimationFrame = (fn) => { frames.push(fn); return frames.length; };
globalThis.cancelAnimationFrame = (i) => { frames[i - 1] = () => {}; };
const frame = () => { const f = frames; frames = []; for (const x of f) x(); return f.length; };

const CL = await import('../../public/js/commandlinks.js');
const kayinca = []; // 'moveend' dinleyicileri
const mapOn = map.on;
map.on = (ev, fn) => { if (ev === 'moveend') kayinca.push(fn); return mapOn ? mapOn.call(map, ev, fn) : map; };
CL.initCommandLinks({ map, ui: { toast() {} } });
map.on = mapOn;

const live = (cls) => drawn.lines.filter((l) => l.on_ && l.options.className === cls);
const xy = (p) => [Math.round(p.lng * 100) / 100, Math.round(p.lat * 100) / 100].join();
const links = () => live('zm-cmd-line').flatMap((l) => l.at.map(([a, b]) => `${xy(a)}>${xy(b)}`)).concat(acik() ? tuval.links : []).sort();
const rings = () => live('zm-cmd-ring').flatMap((l) => l.at.map((p) => xy(p[0]))).concat(acik() ? [...new Set(tuval.rings)] : []).sort();
const badges = () => Object.fromEntries(drawn.markers.filter((m) => m.on_ && m.options.pane === 'zCommandBadge').map((m) => [m.getElement().children[0].dataset.id, xy(m.at)]));
const drag = (id, phase, lng, lat) => store.emit('item:drag', { id, phase, lng, lat });
const pos = () => ({ links: links(), rings: rings(), badges: badges() });
const start = (sel, items = sampleItems()) => { setWorld({ items }); store.select(null); frame(); if (sel) store.select({ kind: 'item', id: sel }); frames = []; return pos(); };

test('bagli birlik: cizgi ve halka her karede ikonla; birakinca yankiya kadar birakilan yerde, sonra kayitli yerinde', () => {
  const eski = start('a2');
  assert.deepEqual(eski.links, ['16,10>10,10']);
  drag('a2', 'move', 16.5, 10.5);
  assert.deepEqual(links(), ['16.5,10.5>10,10'], 'ilk adim hemen');
  for (const x of [17, 18, 19]) drag('a2', 'move', x, 11);
  assert.equal(frame(), 1, 'kare basina tek cizim');
  assert.deepEqual([links(), rings()], [['19,11>10,10'], ['10,10', '19,11']]);
  drag('a2', 'move', 20, 12); // birakis karesi
  drag('a2', 'end');
  frame();
  // arada baska ogenin yamasi gelir: geri sicramaz
  store.applyPatch({ items: { upsert: [mk('a3', 18.2, { title: 'Alfa 1', commandId: 'ordu' }), mk('a2', 16, { title: 'Yeni ad', commandId: 'ordu' })] } });
  assert.deepEqual(links(), ['20,12>10,10']);
  store.applyPatch({ items: { upsert: [mk('a2', 20, { geometry: pt(20, 12), commandId: 'ordu' })] } });
  assert.deepEqual([links(), rings()], [['20,12>10,10'], ['10,10', '20,12']]);
  // yanit gelmeden harita kayar: yine birakilan yerde
  drag('a2', 'move', 21, 12); drag('a2', 'end');
  for (const fn of kayinca) fn();
  assert.deepEqual([links(), rings()], [['21,12>10,10'], ['10,10', '21,12']]);
  store.applyPatch({ items: { upsert: [mk('a2', 21, { geometry: pt(21, 12), commandId: 'ordu' })] } });
  // sonra oteki masa tasir: eski surukleme yeri tutmaz
  store.applyPatch({ items: { upsert: [mk('a2', 5, { commandId: 'ordu' })] } });
  assert.deepEqual(links(), ['5,10>10,10']);
});

test('vazgecme, reddedilme ve silinme: her sey eski yerinde', () => {
  const eski = start('a2');
  drag('a2', 'move', 30, 0); drag('a2', 'move', 31, 0);
  drag('a2', 'revert'); // Esc ya da kesilme
  frame();
  assert.deepEqual(pos(), eski);
  drag('a2', 'move', 30, 0); drag('a2', 'end'); drag('a2', 'revert'); // sunucu reddetti
  assert.deepEqual(pos(), eski);
  assert.equal(acik(), false, 'suruklerken cizilen tuval kalkti');
  drag('a2', 'move', 30, 0);
  store.applyPatch({ items: { remove: ['a2'] } });
  drag('a2', 'revert');
  frame();
  assert.deepEqual(links(), []);
});

test('komutanligin kendisi: butun cizgiler, halkasi ve seviye rozeti gider; rozet dugumu yeniden kurulmaz', () => {
  const eski = start('ordu');
  const rozet = drawn.markers.find((m) => m.on_ && m.options.pane === 'zCommandBadge' && m.getElement().children[0].dataset.id === 'ordu');
  const n = drawn.markers.length;
  drag('ordu', 'move', 1, 1); drag('ordu', 'move', 2, 2); frame();
  assert.deepEqual(links(), ['12,10>2,2', '14,10>12,10', '16,10>2,2', '18,10>2,2']);
  assert.ok(rings().includes('2,2') && !rings().includes('10,10'));
  assert.deepEqual([badges().ordu, badges().kol], ['2,2', '12,10']);
  assert.deepEqual([drawn.markers.length, rozet.on_], [n, true]);
  drag('ordu', 'revert');
  assert.deepEqual(pos(), eski);
});

test('birlikte surukleme: cizgi, halka ve rozet hayaletin yerinde; bitince eski yerinde', () => {
  const eski = start('ordu');
  const g = { at: new Map([['a2', { x: 163, y: -100 }], ['kol', { x: 120, y: -104 }]]) };
  store.emit('items:drag', { ...g, dx: 0, dy: 0 });
  store.emit('items:drag', { ...g, dx: 10, dy: -20 }); store.emit('items:drag', { ...g, dx: 20, dy: -50 });
  assert.equal(frame(), 1);
  assert.deepEqual(links(), ['14,10>14,15.4', '14,15.4>10,10', '18,10>10,10', '18.3,15>10,10']);
  assert.equal(badges().kol, '14,15.4');
  const tag = () => drawn.markers.filter((m) => m.on_).map((m) => m.getElement().children[0]).find((x) => x && x.dataset.id === 'kol');
  assert.equal(tag().dataset.held, '1', 'render.js acilma payini yazmaz');
  store.emit('items:drag', null);
  assert.equal(tag().dataset.held, undefined);
  assert.deepEqual(pos(), eski);
});

test('180 otesi: suruklenen uc haritanin gosterdigi kopyada, birakinca da', () => {
  const merkez = map.getCenter;
  map.getCenter = () => ({ lat: 10, lng: 178 });
  try {
    start('u', [mk('k', 176, { command: { level: 'army' } }), mk('u', -178, { commandId: 'k' })]);
    assert.deepEqual(links(), ['182,10>176,10']);
    drag('u', 'move', 183, 10); drag('u', 'move', 185, 11); frame();
    assert.deepEqual(links(), ['185,11>176,10']);
    drag('u', 'end');
    store.applyPatch({ items: { upsert: [mk('u', -175, { geometry: pt(-175, 11), commandId: 'k' })] } });
    assert.deepEqual(links(), ['185,11>176,10']);
  } finally { map.getCenter = merkez; }
});

test('Y acikken 500 bag: suruklerken yerinde duran cizgiler bir kez ayrilir, sonra dokunulmaz; bagsiz oge is cikarmaz', () => {
  const items = [mk('k', 0, { command: { level: 'army' } }), mk('bos', 50), ...Array.from({ length: 500 }, (_, i) => mk(`u${i}`, 1 + i / 100, { commandId: 'k' }))];
  start(null, items);
  if (!CL.linksAllOn()) CL.toggleLinks();
  try {
    const [line] = live('zm-cmd-line');
    assert.equal(line.at.length, 500);
    drag('u7', 'move', 3, 3);
    const n = line.sets;
    const m = tuval.n;
    assert.equal(line.at.length, 499);
    for (let i = 0; i < 50; i++) { drag('u7', 'move', 3 + i, 3); frame(); }
    assert.deepEqual([line.sets, tuval.n - m, tuval.links], [n, 50, ['52,3>0,10']]);
    assert.deepEqual(tuval.m, [1, 0, 0, 1, -7, -9], 'haritanin kaydigi kadar');
    drag('u7', 'revert');
    assert.deepEqual(live('zm-cmd-line').map((l) => l.at.length), [500]);
    drag('bos', 'move', 1, 1); drag('bos', 'move', 2, 2);
    assert.equal(frame(), 0);
    drag('bos', 'revert');
  } finally { CL.toggleLinks(); }
});

test('multisel-drag: hayaletle ayni noktalar yayilir, iptalde ve birakista biter', async () => {
  const { createMultiSelDrag } = await import('../../public/js/multisel-drag.js');
  const said = [];
  const items = [mk('a', 10), mk('b', 12)];
  const mk2 = (tag) => ({ tag, style: {}, children: [], classList: { add() {}, remove() {}, toggle() {} }, setAttribute() {}, appendChild(c) { this.children.push(c); c.parentNode = this; }, removeChild() {} });
  const pane = mk2('div');
  const box = { ...mk2('div'), contains: () => true };
  const px = (l) => ({ x: l.lng * K, y: -l.lat * K });
  const d = createMultiSelDrag({
    map: { getPane: () => pane, mouseEventToContainerPoint: (e) => ({ x: e.x, y: e.y }), containerPointToLatLng: (p) => ({ lat: -p.y / K, lng: p.x / K }), latLngToLayerPoint: px, latLngToContainerPoint: px, getCenter: () => ({ lat: 10, lng: 11 }) },
    store: { connected: true, canMultiSelect: () => true, hasMulti: () => true, isInMulti: () => true, selectedItemIds: () => ['a', 'b'], view: () => ({ itemsById: new Map(items.map((i) => [i.id, i])) }) },
    container: box, doc: { createElementNS: (_, n) => mk2(n) }, itemAt: () => 'a', nodesOf: () => [], isTouch: () => false, toast() {}, announce() {}, focus() {},
    move: async () => true, follow: (x) => said.push(x && { at: [...x.at].map(([id, p]) => [id, p.x, p.y]), d: [x.dx, x.dy] }),
  });
  const ev = (x, y, o = {}) => ({ button: 0, buttons: 1, x, y, target: {}, ...o });
  d.onDown(ev(100, -100)); d.onMove(ev(110, -100)); d.onMove(ev(130, -90));
  assert.deepEqual(said, [{ at: [['a', 100, -100], ['b', 120, -100]], d: [10, 0] }, { at: [['a', 100, -100], ['b', 120, -100]], d: [30, 10] }]);
  d.onKey({ key: 'Escape' });
  assert.equal(said.at(-1), null);
  d.onUp(ev(130, -90));
  const n = said.length;
  d.onDown(ev(100, -100)); d.onMove(ev(130, -90)); d.onUp(ev(130, -90));
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual([said.length, said.at(-1)], [n + 2, null]);
});
