// v49 kol A, H-5 ve H-10: yarim cizimde, olcumde ve kaydedilmemis sinirda Ctrl+Z ile Backspace son noktayi geri alir; haritadaki
// kayda ve secili ogeye dokunmaz. Yarim is yokken Ctrl+Z her aracta olagan calisir. Kurgusal kriz haritasi, zararsiz yazilim.
import '../yardimcilar/taraf-dom.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const { body, store, world, W, op } = await import('../yardimcilar/taraf-dom.mjs');
const app = document.createElement('div');
app.id = 'screen-app';
body.append(app);
const chain = () => new Proxy(function f() {}, { get: (_, k) => (k === 'then' ? undefined : chain()), apply: () => chain() });
globalThis.L = { latLng: (a, b) => ({ lat: a, lng: b, distanceTo: () => 0 }), layerGroup: chain, polyline: chain, circleMarker: chain, marker: chain, divIcon: chain };
globalThis.turf = { distance: () => 1 };
const on = {};
const shape = { _markers: [], _removeLastVertex() { this._markers.pop(); } };
let enabled = false;
const pm = {
  globalDrawModeEnabled: () => enabled, enableDraw() { enabled = true; shape._markers = []; }, disableDraw() { enabled = false; shape._markers = []; },
  Draw: { getActiveShape: () => 'Line', Line: shape }, setLang() {}, setGlobalOptions() {},
};
const map = {
  pm, on(ev, fn) { for (const x of ev.split(' ')) (on[x] ||= []).push(fn); return map; }, off() { return map; }, doubleClickZoom: { enable() {}, disable() {} }, dragging: { enable() {}, disable() {} },
  getContainer: () => ({ addEventListener() {}, classList: { add() {}, remove() {} }, hasAttribute: () => true, focus() {} }), getCenter: () => ({ lat: 0, lng: 0 }),
  latLngToContainerPoint: (p) => ({ distanceTo: (q) => Math.abs(p.lng - q.p.lng), p }),
};
world();
const layerId = op('layer:create', { layer: { name: 'K' } }).layer.id;
const item = op('item:create', { item: { type: 'marker', layerId, title: 'Tank', geometry: { type: 'Point', coordinates: [1, 1] } } }).item;
const ui = await import('../../public/js/ui.js');
const { op: send } = await import('../../public/js/api.js');
const D = await import('../../public/js/draw.js');
D.initDraw({ store, ui, map, op: send });
const U = await import('../../public/js/undo.js');
U.initUndo();
U.setHistoryState({ undo: 1, undoStep: { action: 'item:create', title: 'Tank' } });
const key = async (k, extra = {}) => { const e = body.fire('keydown', { key: k, code: '', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...extra }); await new Promise((r) => setTimeout(r, 5)); return e; };
const ctrlZ = () => key('z', { ctrlKey: true });
const sent = () => { const k = W.calls.map((c) => c.kind); W.calls.length = 0; return k; };

for (const tool of ['line', 'arrow', 'polygon']) {
  test(`${tool}: Ctrl+Z ve Backspace son noktayi alir, nokta kalmayinca arac acik; sonra olagan geri alma`, async () => {
    store.select({ kind: 'item', id: item.id });
    store.setTool(tool);
    sent();
    shape._markers.push(1, 2, 3);
    await ctrlZ();
    assert.equal(shape._markers.length, 2);
    await key('Backspace');
    assert.equal(shape._markers.length, 1);
    assert.equal((await key('Delete')).defaultPrevented, true);
    await key('y', { ctrlKey: true });
    assert.equal(shape._markers.length, 1, 'Delete ve ileri al yarim cizimde bir sey yapmaz');
    await ctrlZ();
    assert.deepEqual([shape._markers.length, store.tool, enabled], [0, tool, true]);
    assert.equal(document.querySelector('.modal-backdrop'), null, 'secili oge icin silme sorusu yok');
    assert.deepEqual(sent(), []);
    await ctrlZ();
    assert.deepEqual(sent(), ['history:undo']);
    store.setTool('select');
  });
}

test('Y-6 (v49 H): basili tutulan Backspace noktalar bitince secili birligin silme sorusuna gecmez', async () => {
  store.select({ kind: 'item', id: item.id });
  store.setTool('polygon');
  shape._markers.push(1, 2);
  await key('Backspace');
  for (let i = 0; i < 6; i++) assert.equal((await key('Backspace', { repeat: true })).defaultPrevented, true);
  assert.equal(shape._markers.length, 0);
  await key('Delete', { repeat: true });
  assert.equal(document.querySelector('.modal-backdrop'), null);
  store.setTool('select');
});

test('isaret aracinda yarim is yok: Ctrl+Z son konan ikonu geri alir', async () => {
  store.setTool('marker');
  sent();
  await ctrlZ();
  assert.deepEqual(sent(), ['history:undo']);
  store.setTool('select');
});

test('olcum: son nokta geri alinir, biten olcum yeniden acilir', async () => {
  store.setTool('ruler');
  sent();
  const click = (lng) => on.click.forEach((fn) => fn({ latlng: { lat: 0, lng } }));
  click(10); click(60); click(60);
  await ctrlZ();
  await key('Backspace');
  assert.deepEqual(sent(), []);
  await ctrlZ();
  assert.deepEqual(sent(), ['history:undo'], 'iki nokta iki basista bitti');
  store.setTool('select');
});

test('sinir duzenleme: her degisiklikten once adim saklanir; ipuclari ve kisayol listesi iki dilde yazar', async () => {
  const src = readFileSync(new URL('../../public/js/countries-border.js', import.meta.url), 'utf8');
  assert.equal((src.match(/keepStep\(seg\);/g) || []).length, 3, 'surukleme, silme, ekleme');
  const { SHORTCUTS } = await import('../../public/js/shortcuts.js');
  assert.match(SHORTCUTS.find((x) => x.id === 'lastPoint').label, /son noktayı geri al/);
  for (const k of ['polygon', 'line', 'arrow', 'ruler', 'transfer', 'split']) assert.match(D.TOOLS.find((x) => x.key === k).hint, /Ctrl\+Z son noktayı geri alır\.$/);
  assert.match(D.TOOLS.find((x) => x.key === 'editBorders').hint, /Ctrl\+Z son düğüm hareketini geri alır\.$/);
});
