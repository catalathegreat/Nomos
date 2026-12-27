// v49 kol A, H-2: kesilebilen her sey yapistirilabilir. Yapistirma siniri secim siniriyla ayni (500); 4 MB'i asacak kopyalama ve
// kesme hicbir sey silmeden bastan reddedilir, sunucu ayni siniri sinar. Kurgusal Model BM kriz haritasi, zararsiz egitim yazilimi.
import '../yardimcilar/taraf-dom.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

globalThis.L = { latLng: (a, b) => (Array.isArray(a) ? { lat: a[0], lng: a[1] } : a && typeof a === 'object' ? a : { lat: a, lng: b }) };
const { store } = await import('../../public/js/store.js');
const D = await import('../../public/js/draw.js');
const M = await import('../../public/js/multisel.js');
const { MULTI_MAX, CREATE_MANY_MAX } = await import('../../shared/move.js');
const { SPLIT_MAX } = await import('../../shared/units-split.js');
const CM = await import('../../shared/create-many.js');
const ops = [];
const toasts = [];
const ui = { toast: (m, k) => toasts.push([m, k]), guard: (p) => p, errorMessage: String, el: () => ({ append() {} }) };
const map = {
  on() { return map; }, off() { return map; }, getContainer: () => ({ addEventListener() {}, classList: { add() {}, remove() {} }, hasAttribute: () => true, focus() {} }),
  getCenter: () => ({ lat: 0, lng: 0 }), pm: null,
};
const ctx = { store, ui, map, op: async (kind, body) => { ops.push([kind, body]); return { ids: (body.items || []).map((_, i) => `n${i}`), count: (body.ids || []).length }; } };
D.initDraw(ctx);
M.initMultiSel(ctx);

const me = { id: 'p_masa000001', role: 'admin', username: 'masa', displayName: 'Masa', groupIds: [] };
const item = (i, extra = {}) => ({ id: `i${i}`, layerId: 'l1', type: 'marker', title: `B${i}`, titleEn: '', status: 'active', geometry: { type: 'Point', coordinates: [i / 100, 1] }, icon: { key: 'zm:infantry', color: '#64748b' }, visibility: { mode: 'inherit' }, ...extra });
function load(items) {
  ops.length = 0; toasts.length = 0;
  store.setState({
    session: { id: 's_test000001', rev: 1, settings: {} }, me, profiles: [me], groups: [], layers: [{ id: 'l1', name: 'K', order: 0, visibility: { mode: 'public' } }], items,
    countries: {}, palette: [], factions: [], relations: {}, unitTypes: [], battles: [], bulletins: [], log: [], online: [],
  });
  store.connected = true;
  store.selectMany(items.map((x) => x.id));
}

test('yapistirma siniri secim siniriyla ayni; bolme siniri 200 kalir', () => {
  assert.equal(CREATE_MANY_MAX, MULTI_MAX);
  assert.equal(SPLIT_MAX, 200);
});

test('500 oge kesilir ve tek adimda yapisir', async () => {
  load(Array.from({ length: MULTI_MAX }, (_, i) => item(i)));
  assert.equal(await M.cutSelection(), true);
  assert.deepEqual([ops[0][0], ops[0][1].ids.length], ['items:delete', MULTI_MAX]);
  assert.equal(await D.pasteClipboard({ lat: 5, lng: 7 }), MULTI_MAX);
  assert.deepEqual([ops[1][0], ops[1][1].items.length], ['items:createMany', MULTI_MAX]);
});

test('4 MB asacaksa kesme de kopyalama da bastan durur: silinen yok, pano eskisi gibi', async () => {
  localStorage.removeItem('nomos.clipboard');
  load([item(1, { description: 'ş'.repeat(1_200_000) }), item(2, { description: 'ş'.repeat(1_200_000) })]);
  assert.equal(await M.cutSelection(), false);
  assert.equal(M.copySelection(), false);
  assert.deepEqual(ops, []);
  assert.equal(localStorage.getItem('nomos.clipboard'), null);
  assert.equal(toasts.length, 2);
  for (const [m] of toasts) assert.match(m, /4,6 MB; sınır 4 MB/);
});

test('kesme anindaki boy yapistirilacak boyun ust siniridir (kayan koordinat uzar)', () => {
  const area = item(1, { type: 'polygon', geometry: { type: 'Polygon', coordinates: [Array.from({ length: 400 }, (_, i) => [i % 7, i % 5])] } });
  const pasted = JSON.parse(JSON.stringify(area));
  pasted.geometry.coordinates = pasted.geometry.coordinates.map((r) => r.map(([x, y]) => [x - 130.123456, y - 60.654321]));
  assert.ok(CM.createManyBytes([pasted]) > CM.createManyBytes([area]));
  assert.ok(CM.pasteWorstBytes([area]) >= CM.createManyBytes([pasted]));
});
