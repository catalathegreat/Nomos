// v49 kol A, H-6: menzil penceresinde "1.500" 1.500 km'dir (Ingilizcede "1,500"); okunan sayi kutunun altinda yazar, ust sinir
// asilirsa soylenir. Kurgusal Model BM kriz haritasi, zararsiz egitim yazilimi.
import '../yardimcilar/taraf-dom.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

globalThis.L = { latLng: (a, b) => ({ lat: a, lng: b }) };
const { store } = await import('../../public/js/store.js');
const D = await import('../../public/js/draw.js');
const ui = await import('../../public/js/ui.js');
const me = { id: 'p_masa000001', role: 'admin', username: 'masa', displayName: 'Masa', groupIds: [] };
store.setState({
  session: { id: 's_test000001', rev: 1, settings: {} }, me, profiles: [me], groups: [], layers: [{ id: 'l1', name: 'K', order: 0, visibility: { mode: 'public' } }], items: [],
  countries: {}, palette: [], factions: [], relations: {}, unitTypes: [], battles: [], bulletins: [], log: [], online: [],
});
store.connected = true;
const map = { on() { return map; }, off() { return map; }, getContainer: () => ({ addEventListener() {}, classList: { add() {}, remove() {} } }), getCenter: () => ({ lat: 0, lng: 0 }), pm: null };
const ops = [];
const toasts = [];
let typed = '';
let notes = [];
D.initDraw({ store, map, op: async (kind, body) => { ops.push(body.item); return {}; },
  ui: { ...ui, toast: (m) => toasts.push(m), promptBox: async (title, o) => { notes = [typed, '60000', 'abc', '0'].map(o.note); return typed; } } });
const draw = async (text) => { ops.length = 0; toasts.length = 0; typed = text; D.placeCircleAt({ lat: 1, lng: 2 }); await new Promise((r) => setTimeout(r, 5)); return ops[0]; };

test('yazilan yaricap uygulamanin yazdigi bicimle okunur', async () => {
  assert.equal((await draw('1.500')).radiusKm, 1500);
  assert.deepEqual(notes, ['1.500 km çizilecek', 'En çok 20.000 km çizilir', '', '']);
  assert.equal((await draw('1,5')).radiusKm, 1.5);
  assert.equal((await draw('2.5')).radiusKm, 2.5);
  assert.equal((await draw('300')).radiusKm, 300);
  assert.deepEqual(toasts, []);
});

test('ust sinir asilirsa soylenir; gecersiz metin cizmez', async () => {
  assert.equal((await draw('25.000')).radiusKm, 20000);
  assert.match(toasts[0], /en çok 20\.000 km olabilir/);
  assert.equal(await draw('abc'), undefined);
  assert.match(toasts[0], /Geçerli bir yarıçap/);
});
