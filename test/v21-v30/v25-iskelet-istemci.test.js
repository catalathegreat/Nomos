// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v25 Asama 0: istemci noktalari. Sinananlar:
// store.js (pick, commands, selectMany dropped, bos harita tiki), render.js (cift tik, pick dali, silme metni ve silme
// penceresi kapisi), contextmenu.js (pick, yuva kaydi, menu satirlari), pick.js (durum cubugu, Esc, dagitim), modul satirlari,
// stil baglari, kap, kollarin bos govdeli modulleri. Sahte DOM: v18-panel-sahte-dom.js; Leaflet yerine kucuk sahte katman.
// Kollar modullerini doldurdukca yalniz "bos govde" testleri (adinda "bos govde" yazar) o kolda bilerek guncellenir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import { installFakeDom, FakeEl, fire } from '../yardimcilar/v18-panel-sahte-dom.js';

const ROOT = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});
const raw = (rel) => fs.readFileSync(new URL(rel, ROOT), 'utf8');
const read = (rel) => raw(rel).replace(/\r\n/g, '\n');

const { body, pane } = installFakeDom();
const docCapture = {};
document.addEventListener = (ev, fn, opt) => { if (opt === true) (docCapture[ev] ||= []).push(fn); };
globalThis.innerWidth = 1440;
globalThis.innerHeight = 900;
globalThis.getSelection = () => ({ isCollapsed: true });
for (const id of ['map-wrap', 'map', 'modal-root', 'screen-app']) { const n = new FakeEl('div'); n.id = id; body.append(n); }
const wrap = document.getElementById('map-wrap');
const mapEl = document.getElementById('map');

// ---------------------------------------------------------------- sahte Leaflet
class Layer {
  constructor(at, options) { this.at = at; this.options = options; this.h = {}; this.dragging = { enable() {}, disable() {} }; }
  on(names, fn) { for (const n of names.split(' ')) (this.h[n] ||= []).push(fn); return this; }
  off(names, fn) { for (const n of names.split(' ')) this.h[n] = (this.h[n] || []).filter((x) => x !== fn); return this; }
  fire(n, e) { for (const fn of [...(this.h[n] || [])]) fn({ target: this, ...e }); }
  bindTooltip() { return this; }
  addTo() { return this; }
  remove() { return this; }
  getElement() { return null; }
  getLatLng() { return this.at; }
  setIcon() {}
  setZIndexOffset() {}
}
class Marker extends Layer {}
class Circle extends Layer {}
const markers = [];
globalThis.L = {
  Marker, Circle,
  marker: (at, o) => { const m = new Marker(at, o); if (o.pane === 'zMarkers') markers.push(m); return m; },
  layerGroup: () => ({ addTo() { return this; }, remove() {}, clearLayers() {} }),
  divIcon: (o) => ({ options: o }),
  latLng: (a, b) => (typeof a === 'object' ? a : { lat: a, lng: b }),
  point: (x, y) => ({ x, y }),
  DomEvent: { stopPropagation() {} },
};
const mapFired = [];
const mapOn = {};
const fakeMap = {
  _loaded: false, on(names, fn) { for (const n of names.split(' ')) (mapOn[n] ||= []).push(fn); return this; }, off() {}, fire: (ev, d) => mapFired.push([ev, d]), getZoom: () => 6, getContainer: () => mapEl,
  wrapLatLng: (x) => x, mouseEventToLatLng: () => ({ lat: 3, lng: 4 }), getMaxZoom: () => 18, getSize: () => ({ x: 0, y: 0 }),
};

const { store, isMetaPatch, diffViews } = await import('../../public/js/store.js');
const R = await import('../../public/js/render.js');
const CM = await import('../../public/js/contextmenu.js');
const DR = await import('../../public/js/draw.js');
const P = await import('../../public/js/pick.js');
const SH = await import('../../public/js/shortcuts.js');
const AT = await import('../../public/js/attack.js');
const UA = await import('../../public/js/unit-actions.js');
const ui = await import('../../public/js/ui.js');
const { MULTI_MAX } = await import('../../shared/move.js');

const ADMIN = { id: 'p_admin', role: 'admin', username: 'km', displayName: 'Kriz Masası', groupIds: [] };
const DEL = { id: 'p_del', role: 'delegate', username: 'taraf', displayName: 'Taraf', groupIds: [], canEdit: true };
const at = (x, y) => ({ type: 'Point', coordinates: [x, y] });
function baseState(me = ADMIN, extra = {}) {
  const mk = (id, x, more = {}) => ({ id, layerId: 'l_pub', type: 'marker', title: id, icon: { key: 'zm:infantry' }, geometry: at(x, 1), visibility: { mode: 'inherit' }, ...more });
  return {
    session: { id: 's_v25', rev: 1, name: 'Deneme' }, me, profiles: [ADMIN, DEL], groups: [],
    layers: [{ id: 'l_pub', name: 'Açık', order: 0, visibility: { mode: 'public' } }, { id: 'l_kil', name: 'Kilitli', order: 1, locked: true, visibility: { mode: 'public' } }],
    items: [mk('i1', 1), mk('i2', 2), mk('i3', 3), mk('hq', 4, me === ADMIN ? { command: { level: 'army' } } : {}), mk('k1', 5, { layerId: 'l_kil' })],
    countries: {}, palette: [], ...extra,
  };
}
function fresh(me = ADMIN, extra = {}) {
  store.reset();
  store.setState(baseState(me, extra));
  store.connected = true;
}
const ops = [];
let confirmText = '';
const ctx = {
  store, map: fakeMap,
  op: async (kind, data) => { ops.push([kind, data]); return {}; },
  ui: { ...ui, toast() {}, guard: async (p) => p, confirmBox: async (text) => { confirmText = text; return true; } },
};
const seenOf = (ev) => { const list = []; const off = store.on(ev, (p) => list.push(p)); return { list, off }; };
function quiet(fn) {
  const orig = console.error;
  console.error = () => {};
  try { return fn(); } finally { console.error = orig; }
}

// ---------------------------------------------------------------- store: pick

test('7.4: setPick yalniz masada, Sec aracinda; kimlikler tekil; kapanirken null yayar', () => {
  fresh();
  const s = seenOf('pick');
  assert.equal(store.pick, null);
  assert.equal(store.setPick({ mode: 'attach', commandId: 'hq', ids: ['i1', 'i1', 5, 'i2'] }), true);
  assert.deepEqual(store.pick, { mode: 'attach', ids: ['i1', 'i2'], commandId: 'hq', spec: null });
  assert.equal(store.setPick({ mode: 'yok' }), false, 'bilinmeyen kip');
  assert.equal(store.pick.mode, 'attach', 'gecersiz istek acik kipi bozmaz');
  const spec = { level: 'army' };
  assert.equal(store.setPick({ mode: 'place', spec }), true);
  assert.deepEqual(store.pick, { mode: 'place', ids: [], commandId: null, spec });
  assert.equal(store.setPick(null), true);
  assert.equal(store.setPick(null), false, 'zaten kapali');
  assert.deepEqual(s.list.map((p) => p && p.mode), ['attach', 'place', null]);
  s.off();
  fresh(DEL);
  assert.equal(store.setPick({ mode: 'attack', ids: ['i1'] }), false, 'delege acamaz');
  assert.equal(store.pick, null);
});

test('7.4: arac, gozuyle bak, sunum, onizleme, rol, reset kipi kapatir; secim kalir', () => {
  const on = () => { fresh(); store.select({ kind: 'item', id: 'i1' }); assert.equal(store.setPick({ mode: 'attack', ids: ['i1'] }), true); };
  on(); store.setTool('marker'); assert.equal(store.pick, null, 'arac');
  on(); store.setViewAs('p_del'); assert.equal(store.pick, null, 'gozuyle bak');
  on(); store.setPresenting(true); assert.equal(store.pick, null, 'sunum');
  on(); store.setPreview({ key: 'r1', data: null }); assert.equal(store.pick, null, 'onizleme');
  on(); store.applyPatch({ profiles: { upsert: [{ ...ADMIN, role: 'delegate' }] } }); assert.equal(store.pick, null, 'rol');
  on(); store.reset(); assert.equal(store.pick, null, 'reset');
  on(); store.setPick(null); assert.deepEqual(store.selection, { kind: 'item', id: 'i1' }, 'secim kalir');
});

test('7.4: kayip kimlikler dusuler; kalan yoksa (saldiri) ya da komutanlik silinirse (bagla) kip kapanir', () => {
  fresh();
  store.setPick({ mode: 'attack', ids: ['i1', 'i2'] });
  const s = seenOf('pick');
  store.applyPatch({ items: { remove: ['i1'] } });
  assert.deepEqual(store.pick.ids, ['i2']);
  store.applyPatch({ log: [{ id: 'x', by: 'p' }] });
  assert.equal(s.list.length, 1, 'degismeyen kip yeniden yayilmaz');
  store.applyPatch({ items: { remove: ['i2'] } });
  assert.equal(store.pick, null);
  s.off();
  fresh();
  store.setPick({ mode: 'attach', commandId: 'hq', ids: ['i1'] });
  store.applyPatch({ items: { remove: ['i1'] } });
  assert.deepEqual(store.pick.ids, [], 'bagla kipi bos listeyle acik kalir');
  store.applyPatch({ items: { remove: ['hq'] } });
  assert.equal(store.pick, null);
  fresh();
  store.setPick({ mode: 'place' });
  store.applyPatch({ items: { remove: ['i1'] } });
  assert.equal(store.pick.mode, 'place');
});

test('7.1, 7.4: bos harita ve ulke tiki pick ve coklu kipte yutulur; place pick:map yayar; yoksa bugunku yol', () => {
  fresh();
  const s = seenOf('pick:map');
  const e = { latlng: { lat: 1, lng: 2 }, originalEvent: { shiftKey: true } };
  assert.equal(store.swallowMapClick(e), false);
  store.setPick({ mode: 'attack', ids: ['i1'] });
  assert.equal(store.swallowMapClick(e), true);
  assert.deepEqual(s.list, [], 'yalniz place');
  store.setPick({ mode: 'place' });
  assert.equal(store.swallowMapClick(e), true);
  assert.deepEqual(s.list, [{ latlng: e.latlng, shiftKey: true }]);
  store.setPick(null);
  store.setMultiAdd(true);
  assert.equal(store.swallowMapClick(e), true, 'coklu kip');
  store.setMultiAdd(false);
  assert.equal(store.swallowMapClick(e), false);
  s.off();
  const draw = read('public/js/draw.js');
  const body1 = draw.slice(draw.indexOf('function onMapClick(e) {'), draw.indexOf('function onMapDown(e) {'));
  assert.match(body1, /case 'select':\n\s*\/\/[^\n]*\n\s*if \(store\.swallowMapClick\(e\)\) break;/);
  const core = read('public/js/countries-core.js');
  const body2 = core.slice(core.indexOf('function onCountryClick(e, code) {'), core.indexOf('function onMapClickForMerge'));
  assert.match(body2, /if \(tool === 'select'\) \{\n\s*L\.DomEvent\.stopPropagation\(e\);\n\s*\/\/[^\n]*\n\s*if \(store\.swallowMapClick\(e\)\) return;/);
});

// ---------------------------------------------------------------- store: commands ve selectMany

test('5.4f: patch.commands { upsert, remove }; veri yamasidir; detail.commands; tam durum listeyi yeniden yazar', () => {
  fresh(DEL, { commands: [{ id: 'hq', level: 'army', parent: null, units: ['i1'] }] });
  assert.deepEqual(store.view().commands.map((c) => c.id), ['hq']);
  assert.equal(isMetaPatch({ commands: { upsert: [] } }), false);
  assert.equal(isMetaPatch({ log: [] }), true);
  const s = seenOf('change');
  store.applyPatch({ commands: { upsert: [{ id: 'hq', level: 'corps', parent: null, units: [] }, { id: 'h2', level: 'army', parent: 'hq', units: [] }] } });
  assert.deepEqual(store.view().commands.map((c) => [c.id, c.level]), [['hq', 'corps'], ['h2', 'army']]);
  assert.equal(s.list[0].commands, true);
  assert.equal(s.list[0].meta, false);
  store.applyPatch({ commands: { remove: ['hq'] } });
  assert.deepEqual(store.view().commands.map((c) => c.id), ['h2']);
  store.applyPatch({ items: { remove: ['i3'] } });
  assert.equal(!!s.list[2].commands, false, 'baska yamada yok');
  s.off();
  store.setState(baseState(DEL));
  assert.deepEqual(store.view().commands, [], 'alansiz tam durum bosaltir');
  fresh();
  assert.deepEqual(store.view().commands, [], 'masada bos dizi');
  store.setViewAs('p_del');
  assert.deepEqual(store.view().commands, [], 'suzulmus gorunumde alan yoksa da dizi');
  store.setViewAs(null);
});

test('5.14: gozuyle bak farki komutanlik listesini de karsilastirir', () => {
  const v = (commands) => ({ items: [], countries: {}, layers: [], palette: [], ...(commands ? { commands } : {}) });
  const d = { items: { upsert: [], remove: [] }, countries: { upsert: [], remove: [] } };
  const a = [{ id: 'hq', units: ['i1'] }];
  assert.equal(diffViews(v(a), v([{ id: 'hq', units: ['i1'] }]), d).commands, false);
  assert.equal(diffViews(v(a), v([{ id: 'hq', units: [] }]), d).commands, true);
  assert.equal(diffViews(v(), v([]), d).commands, false);
  assert.equal(diffViews(v(), v(a), { ...d, commands: false }).commands, true);
});

test('5.9: selectMany dropped { locked, over }; bugunku donus bicimi degismez', () => {
  fresh();
  const r = store.selectMany(['i1', 'k1', 'i2', 'yok', 'k1']);
  assert.deepEqual(r, {});
  assert.deepEqual(r.dropped, { locked: 1, over: 0 });
  const many = Array.from({ length: MULTI_MAX + 3 }, (_, i) => ({ id: `m${i}`, layerId: 'l_pub', type: 'marker', geometry: at(1, 1) }));
  store.applyPatch({ items: { upsert: many } });
  const q = store.selectMany(['k1', ...many.map((x) => x.id)]);
  assert.deepEqual(q, { capped: true });
  assert.deepEqual(q.dropped, { locked: 1, over: 3 });
  assert.deepEqual(store.selectMany(['i1']).dropped, { locked: 0, over: 0 });
  fresh(DEL);
  assert.deepEqual(store.selectMany(['i1', 'i2']).dropped, { locked: 0, over: 1 }, 'coklu kapaliyken tek oge');
});

// ---------------------------------------------------------------- render

let rendered = false;
function drawn(me, extra) {
  fresh(me, extra);
  if (!rendered) { R.initRender(ctx); rendered = true; }
  markers.length = 0;
  store.emit('change', { full: true });
  const of = (x) => markers.filter((m) => m.at.lng === x).at(-1);
  return { i1: of(1), i2: of(2), hq: of(4) };
}
const click = (m, o = {}) => m.fire('click', { latlng: { lat: 1, lng: 1 }, originalEvent: { detail: 1, shiftKey: false, ...o } });

test('7.4: pick acikken oge tiki pick:item yayar, secim ve coklu kip calismaz', () => {
  const m = drawn();
  store.setMultiAdd(true);
  store.setPick({ mode: 'attack', ids: ['i1'] });
  const s = seenOf('pick:item');
  const t = seenOf('multi:toggle');
  click(m.i2, { shiftKey: true });
  click(m.hq, { detail: 2 });
  assert.deepEqual(s.list, [{ id: 'i2', latlng: { lat: 1, lng: 1 }, shiftKey: true }, { id: 'hq', latlng: { lat: 1, lng: 1 }, shiftKey: false }]);
  assert.deepEqual(t.list, []);
  assert.equal(store.selection, null);
  s.off(); t.off();
});

test('5.10: komutanlikta detail 2 command:activate yayar; Shift ve coklu kipte add; oteki isaret ve tek tik bugunku gibi', () => {
  const m = drawn();
  const s = seenOf('command:activate');
  const t = seenOf('multi:toggle');
  click(m.hq);
  assert.deepEqual(store.selection, { kind: 'item', id: 'hq' });
  click(m.hq, { detail: 2 });
  click(m.hq, { detail: 2, shiftKey: true });
  store.setMultiAdd(true);
  click(m.hq, { detail: 2 });
  click(m.hq, { detail: 1 });
  click(m.i1, { detail: 2 });
  store.setMultiAdd(false);
  click(m.i1, { detail: 2, shiftKey: true });
  click(m.i1, { detail: 2 });
  assert.deepEqual(s.list, [{ id: 'hq', add: false }, { id: 'hq', add: true }, { id: 'hq', add: true }]);
  assert.deepEqual(t.list, [{ id: 'hq' }, { id: 'i1' }, { id: 'i1' }]);
  assert.deepEqual(store.selection, { kind: 'item', id: 'i1' });
  s.off(); t.off();
  const src = read('public/js/render.js');
  const fn = src.slice(src.indexOf('function onItemClick(e, id) {'), src.indexOf('// Cetvel icin yakalama'));
  assert.ok(fn.indexOf('pick:item') > 0 && fn.indexOf('pick:item') < fn.indexOf('command:activate'));
  assert.ok(fn.indexOf('command:activate') < fn.indexOf('store.multiAdd === true && store.canMultiSelect()) { store.emit'), 'var olan satirlardan once');
});

test('5.10: dblclick dinleyicisi yalniz komutanlikta; delegede listeden; liste degisince yeniden baglanir', () => {
  const m = drawn();
  assert.equal((m.hq.h.dblclick || []).length, 1);
  assert.equal((m.i1.h.dblclick || []).length, 0);
  // baska aracta cift tik haritaya gecer (cetvel bitirme); Sec aracinda yakinlastirma olmaz
  mapFired.length = 0;
  m.hq.fire('dblclick', { latlng: { lat: 1, lng: 1 } });
  assert.equal(mapFired.length, 0);
  store.setTool('ruler');
  m.hq.fire('dblclick', { latlng: { lat: 1, lng: 1 } });
  assert.deepEqual(mapFired.map((x) => x[0]), ['dblclick']);
  store.setTool('select');
  const d = drawn(DEL, { commands: [{ id: 'hq', level: 'army', parent: null, units: [] }] });
  assert.equal((d.hq.h.dblclick || []).length, 1, 'delege agacindaki komutanlik');
  const s = seenOf('command:activate');
  click(d.hq, { detail: 2 });
  click(d.hq, { detail: 2, shiftKey: true });
  assert.deepEqual(s.list, [{ id: 'hq', add: false }, { id: 'hq', add: false }], 'delegede ekleme yok');
  s.off();
  store.applyPatch({ commands: { remove: ['hq'], upsert: [{ id: 'i1', level: 'army', parent: null, units: [] }] } });
  assert.equal((d.hq.h.dblclick || []).length, 0);
  assert.equal((d.i1.h.dblclick || []).length, 1);
});

test('5.15: tekli silme metni geri almayi soyler; delegede ve cok buyuk ogede eski metin; pencere kapisi once sorulur', async () => {
  fresh();
  await R.deleteItemInteractive('i1');
  assert.equal(confirmText, `"i1" silinsin mi? ${SH.modLabel()}Z geri alır.`);
  store.applyPatch({ items: { upsert: [{ ...store.rawItem('i2'), description: 'x'.repeat(5 * 1024 * 1024) }] } });
  confirmText = '';
  await R.deleteItemInteractive('i2');
  assert.equal(confirmText, '"i2" silinsin mi? Bu işlem geri alınamaz.');
  fresh(DEL);
  store.applyPatch({ items: { upsert: [{ ...store.rawItem('i1'), mine: true }] } });
  await R.deleteItemInteractive('i1');
  assert.equal(confirmText, '"i1" silinsin mi? Bu işlem geri alınamaz.');
  // kapi: null olagan yol; soz donerse pencereyi o acar
  fresh();
  const asked = [];
  R.registerDeletePrompt((item) => { asked.push(item.id); return item.id === 'hq' ? Promise.resolve(true) : null; });
  R.registerDeletePrompt(() => { throw new Error('bozuk'); });
  confirmText = '';
  ops.length = 0;
  assert.equal(await R.deleteItemInteractive('hq'), true);
  assert.deepEqual([confirmText, ops.length, asked], ['', 0, ['hq']]);
  await quiet(() => R.deleteItemInteractive('i1'));
  assert.equal(ops[0][0], 'item:delete');
  fresh(DEL);
  asked.length = 0;
  await R.deleteItemInteractive('hq');
  assert.deepEqual(asked, [], 'yetkisiz silmede kapi sorulmaz');
});

// ---------------------------------------------------------------- sag tik

test('sag tik: yuvalar ogenin satirlarina sirayla girer; secimdeki ikonda butun secim; hata veren saglayici yutulur', () => {
  fresh();
  const rows = (id) => CM.itemRows(id, { lat: 1, lng: 2 });
  DR.initDraw(ctx); // sag tik menusunu de kurar
  const seen = [];
  CM.registerItemRows('units', (q) => { seen.push(q); return [{ label: 'BIRIM' }]; });
  CM.registerItemRows('battle', () => [{ label: 'SAVAS' }]);
  CM.registerItemRows('battle', () => { throw new Error('bozuk'); });
  CM.registerItemRows('battle', () => 'dizi degil');
  CM.registerItemRows('yok', () => [{ label: 'OLMAZ' }]);
  CM.registerItemRows('units', 'islev degil');
  CM.registerMapRows(({ latlng }) => [{ label: `HARITA ${latlng.lat}` }]);
  quiet(() => {
    // SPEC-v28 3.1: "Bultene ilistir" "Diger ›" alt menusunde; alt menu satirlari ust satirindan sonra sayilir
    const flat = (list) => list.flatMap((r) => (r ? [r.label || (r.sep ? '-' : '#'), ...(r.sub ? flat(r.sub) : [])] : []));
    const labels = flat(rows('i1'));
    assert.ok(labels.includes('SAVAS') && labels.indexOf('SAVAS') < labels.indexOf('BIRIM') && labels.indexOf('BIRIM') < labels.indexOf('Bültene iliştir'), labels.join('|'));
    assert.equal(labels.includes('OLMAZ'), false);
    assert.deepEqual([seen[0].id, seen[0].ids, seen[0].inSelection, seen[0].item.id, seen[0].latlng.lng], ['i1', ['i1'], false, 'i1', 2]);
    store.selectMany(['i1', 'i2']);
    rows('i1');
    assert.deepEqual([seen[1].ids, seen[1].inSelection], [['i1', 'i2'], true]);
    rows('i3');
    assert.deepEqual([seen[2].ids, seen[2].inSelection], [['i3'], false], 'secimin disindaki ikon');
    assert.deepEqual(store.multi, ['i1', 'i2'], 'menu secimi degistirmez');
    const onMap = () => CM.mapRows({ lat: 9, lng: 1 }).some((r) => r && r.label === 'HARITA 9');
    assert.ok(onMap());
    fresh(DEL);
    assert.equal(rows('i1').some((r) => r && (r.label === 'SAVAS' || r.label === 'BIRIM')), false, 'delegede yuva yok');
    assert.equal(onMap(), false);
    fresh();
    store.setViewAs('p_del');
    assert.equal(rows('i1').some((r) => r && r.label === 'SAVAS'), false, 'gozuyle bakarken yuva yok');
    store.setViewAs(null);
  });
});

test('7.1, 7.4: haritanin bos tiki (draw.js): pick ve coklu kipte secim kalir, yoksa bugunku gibi kalkar', () => {
  const miss = (shiftKey = false) => { for (const fn of mapOn.click) fn({ latlng: { lat: 0, lng: 0 }, originalEvent: { shiftKey } }); };
  fresh();
  store.selectMany(['i1', 'i2']);
  store.setMultiAdd(true);
  miss();
  assert.deepEqual(store.multi, ['i1', 'i2'], 'coklu kip');
  store.setMultiAdd(false);
  store.setPick({ mode: 'attack', ids: ['i1', 'i2'] });
  miss();
  assert.deepEqual(store.multi, ['i1', 'i2'], 'pick');
  assert.equal(store.pick.mode, 'attack', 'kip acik kalir');
  store.setPick(null);
  miss(true);
  assert.deepEqual(store.multi, ['i1', 'i2'], 'Shift iskasi bugunku gibi');
  miss();
  assert.deepEqual(store.multi, [], 'kip yokken bugunku gibi');
});

test('sag tik: pick acikken menu acilmaz, kip kapanir', () => {
  fresh();
  store.setPick({ mode: 'attack', ids: ['i1'] });
  fire(mapEl, 'contextmenu', { target: mapEl, clientX: 5, clientY: 5 });
  assert.equal(store.pick, null);
  assert.equal(body.querySelector('.zm-cmenu'), null, 'menu yok');
  fire(mapEl, 'contextmenu', { target: mapEl, clientX: 5, clientY: 5 });
  assert.ok(body.querySelector('.zm-cmenu'), 'sonraki sag tik bugunku gibi');
  CM.closeMenu();
});

test('12: bugunku uc savas satiri attack.js\'te battle yuvasinda, ayni ad ve kosulla; degistirici tus tek yerden', () => {
  fresh(ADMIN, { factions: [{ id: 'f1', name: 'A' }, { id: 'f2', name: 'B' }], relations: {}, unitTypes: [{ id: 't1', name: 'P', category: 'infantry' }] });
  store.applyPatch({ items: { upsert: [{ ...store.rawItem('i1'), factionId: 'f1', forces: [{ typeId: 't1', count: 3 }] }] } });
  assert.deepEqual(AT.attackRows('i1').map((r) => [r.label, !!r.disabled, typeof r.onClick]), [['Çatışma başlat…', false, 'function']]);
  // SPEC-v28 3.2: sonuk satir nedenini parantezde soyler
  assert.deepEqual(AT.attackRows('i2').map((r) => [r.label, !!r.disabled, r.onClick]), [['Çatışma başlat… (Bu ikonda savaşacak birlik yok)', true, null]]);
  AT.initAttack(ctx);
  const has = () => quiet(() => CM.itemRows('i1', { lat: 1, lng: 1 })).filter((r) => r && r.label === 'Çatışma başlat…').length;
  assert.equal(has(), 1);
  AT.initAttack(ctx);
  assert.equal(has(), 1, 'iki kez kaydedilmez');
  const cm = read('public/js/contextmenu.js');
  assert.equal(/from '\.\/battle\.js'/.test(cm), false);
  assert.equal(/Mac\|iPhone/.test(cm), false, 'kural modkey.js\'te, shortcuts.js yeniden disa aktarir');
  // SPEC-v28 3.4: sag tik rozeti kisayol tablosundan (hintOf -> keyText -> modLabel, yine modkey.js tek kaynak)
  assert.match(cm, /shortKey\('copy'\)/);
  assert.match(read('public/js/shortcuts.js'), /k === 'Mod' \? modLabel\(\)/);
  assert.equal(/^import/m.test(read('public/js/modkey.js')), false, 'yaprak modul: dongu yok');
  assert.ok(['Ctrl+', '⌘'].includes(SH.modLabel()));
});

// ---------------------------------------------------------------- pick.js

const key = (k, target = body) => {
  const e = { key: k, target, defaultPrevented: false, stopped: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() {}, stopImmediatePropagation() { this.stopped = true; } };
  for (const fn of docCapture.keydown || []) { fn(e); if (e.stopped) break; }
  return e;
};
const bar = () => wrap.querySelector('.zm-pickbar');

test('7.4: pick.js cubuk, gecerli ve gecersiz tik, harita, Esc, Kapat', () => {
  fresh();
  P.initPick(ctx);
  P.initPick(ctx);
  const got = [];
  P.registerPickMode('attack', {
    text: (p) => `Hedef seçin (${p.ids.length})`,
    problem: (p, id) => (id === 'i2' ? 'Hedef aynı tarafta' : ''),
    onItem: (p, id, e) => got.push(['item', p.mode, id, e.shiftKey]),
  });
  P.registerPickMode('place', { text: () => 'Yer seçin', onMap: (p, latlng, e) => got.push(['map', latlng, e.shiftKey]), onEnter: () => got.push(['enter']) });
  store.emit('pick:item', { id: 'i1' });
  assert.deepEqual(got, [], 'kip yokken hicbir sey');
  store.setPick({ mode: 'attack', ids: ['i1'] });
  assert.equal(bar().hidden, false);
  assert.equal(bar().getAttribute('role'), 'status');
  assert.ok(bar().textContent.includes('Hedef seçin (1)'));
  assert.ok(body.classList.contains('zm-pick-on'));
  store.emit('pick:item', { id: 'i2', shiftKey: false });
  assert.ok(bar().textContent.includes('Hedef aynı tarafta'), 'neden yazar');
  assert.equal(store.pick.mode, 'attack', 'kip acik kalir');
  store.emit('pick:item', { id: 'i3', shiftKey: true });
  assert.deepEqual(got, [['item', 'attack', 'i3', true]], 'gecersiz tik gitmez, gecerli tik bir kez');
  assert.equal(bar().textContent.includes('Hedef aynı tarafta'), false, 'gecerli tik nedeni siler');
  // Esc: yakalama evresinde; secim ve coklu kip kalir
  store.setMultiAdd(true);
  const e = key('Escape');
  assert.deepEqual([e.defaultPrevented, e.stopped, store.pick, store.multiAdd], [true, true, null, true]);
  assert.equal(bar().hidden, true);
  assert.equal(body.classList.contains('zm-pick-on'), false);
  assert.equal(key('Escape').stopped, false, 'kapaliyken Esc gecer');
  store.setMultiAdd(false);
  // acik menu Esc'i once kendisi kapatir (8.9)
  store.setPick({ mode: 'attack', ids: ['i1'] });
  for (const cls of ['menu-pop', 'zm-cmenu', 'modal-backdrop']) {
    const menu = new FakeEl('div'); menu.className = cls; body.append(menu);
    assert.equal(key('Escape').stopped, false, cls);
    menu.remove();
  }
  assert.equal(key('Escape', new FakeEl('input')).stopped, false, 'metin kutusu');
  assert.equal(key('a').stopped, false);
  // place: harita ve oge tiki ayni yola
  store.setPick({ mode: 'place' });
  got.length = 0;
  store.emit('pick:map', { latlng: { lat: 1, lng: 2 }, shiftKey: true });
  store.emit('pick:item', { id: 'i1', latlng: { lat: 5, lng: 6 }, shiftKey: false });
  assert.deepEqual(got, [['map', { lat: 1, lng: 2 }, true], ['map', { lat: 5, lng: 6 }, false]]);
  assert.equal(P.pickConfirm(), true);
  assert.deepEqual(got.at(-1), ['enter']);
  const close = bar().querySelectorAll('button').find((b) => b.textContent === 'Kapat');
  fire(close, 'click');
  assert.equal(store.pick, null);
  assert.equal(P.pickConfirm(), false);
});

test('5.7: kutu secimi kipe gider; ek dugumler her tazelemede yeniden kurulur; pickNote ve pickRefresh; hatali kip sessizce surer', () => {
  const boxes = [];
  let label = 'EK';
  P.registerPickMode('attach', { text: (p) => `${p.ids.length} birlik işaretli`, extra: () => [Object.assign(new FakeEl('b'), { textContent: label }), null], onBox: (p, ids) => boxes.push(ids) });
  fresh();
  store.setPick({ mode: 'attach', commandId: 'hq' });
  assert.ok(bar().textContent.includes('0 birlik işaretli') && bar().textContent.includes('EK'));
  assert.equal(P.pickBox(['i1', 'i2']), true);
  assert.deepEqual(boxes, [['i1', 'i2']]);
  store.setPick({ ...store.pick, ids: ['i1', 'i2'] });
  assert.ok(bar().textContent.includes('2 birlik işaretli'));
  assert.equal(bar().querySelectorAll('b').length, 1);
  label = 'YENI';
  P.pickRefresh();
  assert.ok(bar().textContent.includes('YENI'));
  P.pickNote('Bu öğe başka tarafın');
  assert.ok(bar().textContent.includes('Bu öğe başka tarafın'));
  store.setPick(null);
  assert.equal(P.pickBox(['i1']), false);
  store.setPick({ mode: 'strike', ids: ['i1'] });
  assert.equal(P.pickBox(['i1']), false, 'kaydi olmayan kip');
  assert.equal(bar().hidden, false, 'kaydi olmayan kipte de kapatma yolu var');
  quiet(() => {
    P.registerPickMode('strike', { text: () => { throw new Error('bozuk'); }, problem: () => { throw new Error('bozuk'); }, onItem: () => { throw new Error('bozuk'); } });
    P.pickRefresh();
    store.emit('pick:item', { id: 'i2' });
  });
  assert.equal(store.pick.mode, 'strike');
  store.setPick(null);
});

test('bos govde: pickStep ve openPickList adayi olmayan kipte (kol 2 doldurdu: v25-birlik-secim)', () => {
  fresh();
  store.setPick({ mode: 'attack', ids: ['i1'] });
  assert.equal(P.pickStep(1), false);
  assert.equal(P.openPickList(), false);
  store.setPick(null);
});

// ---------------------------------------------------------------- moduller, stiller, kap

const NEW_MODULES = [
  ['pick', './pick.js', 'initPick'],
  ['unit-actions', './unit-actions.js', 'initUnitActions'],
  ['command-actions', './command-actions.js', 'initCommandActions'],
  ['command-tree', './panels/command-tree.js', 'initCommandTree'],
  ['command-panel', './panels/command-panel.js', 'initCommandPanel'],
  ['commandlinks', './commandlinks.js', 'initCommandLinks'],
  ['attack', './attack.js', 'initAttack'],
  ['shortcuts', './shortcuts.js', 'initShortcuts'],
];

test('12: modul satirlari; dosyalar, baglam notu, LF, baglamsiz cagri firlatmaz; pick coklu cogaltmadan once baglanir', async () => {
  const src = read('public/js/main-panels.js');
  const block = src.slice(src.indexOf('const MODULES = ['), src.indexOf('];', src.indexOf('const MODULES = [')));
  for (const [k, p, fn] of NEW_MODULES) {
    assert.ok(block.includes(`{ key: '${k}', path: '${p}', fn: '${fn}', label: ['`), k);
    const rel = `public/js/${p.slice(2)}`;
    assert.match(raw(rel).split('\n')[0], /^\/\/ Nomos: kurgusal Model BM kriz haritasi/, rel);
    assert.equal(raw(rel).includes('\r'), false, `${rel} LF`);
    assert.equal(/[—‘’“”]/.test(raw(rel)), false, rel);
    const mod = await import(`../${rel}`);
    assert.equal(mod[fn]({}), undefined, rel);
  }
  assert.ok(block.indexOf("key: 'pick'") < block.indexOf("key: 'multisel-copy'"), 'Esc sirasi (8.9): pick once');
  assert.ok(raw('public/js/main-panels.js').split('\n').slice(0, -1).every((l) => l.endsWith('\r')), 'CRLF kalir');
});

test('12: units.css ve command.css sections.css ile party.css arasinda; kap Harita sekmesinde katman listesinin ustunde, bos ve gizli', () => {
  const html = read('public/index.html');
  const pos = ['sections.css', 'units.css', 'command.css', 'party.css', 'print.css'].map((f) => html.indexOf(`<link rel="stylesheet" href="/css/${f}">`));
  assert.ok(pos.every((i) => i > 0), JSON.stringify(pos));
  assert.deepEqual([...pos].sort((a, b) => a - b), pos);
  for (const f of ['units.css', 'command.css']) assert.match(raw(`public/css/${f}`), /^\/\* /, f);
  // v38: renk etiketi bolumu kabi (#panel-palette) kalkti
  assert.match(read('public/js/main-app.js'), /pane\.append\(el\('div#command-tree-host', \{ hidden: true \}\), el\('div#layers-host'\)\);/);
  assert.ok(pane);
});

test('12: kollarin disa aktarimlari yerinde', async () => {
  const load = (p) => import(`../public/js/${p}.js`);
  const want = [
    ['split-dialog', ['openSplitDialog']], ['merge-dialog', ['openMergeDialog']],
    ['unit-actions', ['registerUnitAction', 'unitActionNodes', 'selectVisibleUnits', 'selectPartyUnits', 'focusSelection', 'stepUnit']],
    ['command-model', ['commandTree']],
    ['command-actions', ['selectCommandUnits', 'selectCommandOfSelection', 'openCommandDialog', 'openAttachMenu', 'startAttach', 'startPlaceCommand', 'revealBlock', 'changeFactionDialog']],
    ['commandlinks', ['toggleLinks']], ['panels/command-panel', ['commandSection']],
    ['attack', ['attackRows', 'openAttackFromSelection', 'openAttackFromCommand', 'openStrikeFromSelection']],
    ['shortcuts', ['modLabel', 'isMac', 'hintOf', 'shortcutRows']],
    ['pick', ['registerPickMode', 'pickStep', 'pickConfirm', 'pickBox', 'pickNote', 'pickRefresh', 'openPickList']],
  ];
  for (const [p, names] of want) {
    const mod = await load(p);
    for (const n of names) assert.equal(typeof mod[n], 'function', `${p} ${n}`);
    assert.match(raw(`public/js/${p}.js`).split('\n')[0], /^\/\/ Nomos: kurgusal Model BM kriz haritasi/, p);
  }
  assert.ok(Array.isArray(SH.SHORTCUTS));
});

test('bos govde: kol modulleri bos durumda guvenli deger doner', () => {
  // kol 2 (split-dialog, merge-dialog, unit-actions, pick), kol 3 (komutanlik) ve kol 4 (attack, shortcuts) doldu:
  // test/v25-birlik-*, v25-komutanlik-*, v25-cephe-*
  fresh();
  assert.equal(AT.openAttackFromSelection(), false);
  assert.equal(AT.openStrikeFromSelection(), false);
  assert.equal(AT.openAttackFromCommand('hq', 'i1'), false);
  assert.equal(SH.hintOf('split'), 'D');
  assert.ok(SH.shortcutRows().length > 0, 'kisayol tablosu dolu (kol 4)');
  assert.equal(UA.selectVisibleUnits(), false);
  assert.equal(UA.selectPartyUnits('f1'), false);
  assert.equal(UA.focusSelection(), false);
  assert.equal(UA.stepUnit(1), false);
});

// kol 3 modulleri dolu: yetkisiz ve bos durumda guvenli deger doner (davranis testleri v25-komutanlik-*.test.js)
test('komutanlik modulleri: delegede ve bos durumda guvenli deger', async () => {
  const load = (p) => import(`../public/js/${p}.js`);
  const [CMo, CA, CL, CP] = await Promise.all(['command-model', 'command-actions', 'commandlinks', 'panels/command-panel'].map(load));
  fresh(DEL);
  assert.deepEqual(CMo.commandTree(), []);
  assert.equal(CA.revealBlock(['i1']), null);
  assert.equal(await CA.changeFactionDialog('hq', 'f2'), null, 'null: cagiran bugunku yoluyla surer');
  assert.equal(CA.selectCommandUnits('hq', { add: true }), false);
  assert.equal(await CA.openCommandDialog({}), false);
  assert.equal(await CA.openAttachMenu(['i1'], null), false);
  assert.equal(CA.startAttach('hq'), false);
  assert.equal(CA.startPlaceCommand({}), false);
  assert.equal(CA.selectCommandOfSelection(), false);
  assert.equal(typeof CL.toggleLinks(), 'boolean');
  assert.equal(CP.commandSection('hq'), null);
});

test('12.2: registerUnitAction siraya dizer, ayni kimlik yenisiyle degisir, hata veren ve bos donen atlanir', () => {
  const n = (x) => ({ x });
  UA.registerUnitAction({ id: 'b', order: 20, build: () => n('b') });
  UA.registerUnitAction({ id: 'a', order: 10, build: (q) => n(`a${q.ids.length}`) });
  UA.registerUnitAction({ id: 'bozuk', order: 5, build: () => { throw new Error('bozuk'); } });
  UA.registerUnitAction({ id: 'yok', order: 1, build: () => null });
  UA.registerUnitAction({ id: 'b', order: 5, build: () => n('b2') });
  UA.registerUnitAction({ id: '', build: () => n('x') });
  UA.registerUnitAction(null);
  UA.registerUnitAction({ id: 'ilk', order: 1, build: () => n('ilk') });
  quiet(() => assert.deepEqual(UA.unitActionNodes({ ids: ['i1', 'i2'], place: 'multi' }), [n('ilk'), n('b2'), n('a2')]));
});

test('5.10: komutanlik cift tiki selectCommandUnits kapisina bagli', () => {
  assert.match(read('public/js/command-actions.js'), /store\.on\('command:activate', /);
});
