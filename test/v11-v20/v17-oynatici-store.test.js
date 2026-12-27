// Nomos: kurgusal Model BM kriz haritasi. SPEC-v17 B: store.js onizleme blogu (gercek store.js). Zararsiz arayuz
// kodu. Sinananlar: isViewingAs / isOtherEye anlam ayrimi (K-2; taraf gozu ve sunum bugunku gibi), view() onizlemede tur
// verisinden, canli yamalar raw'a yazilir ve onizlemede haritayi bozmaz, cikista harita aninda guncel; secim (tekli salt
// okunur, coklu kapali), setViewAs / setPresenting / setState / reset etkilesimi, 'preview' olayi, viewer (K-2).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

const ROOT = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});
function memStore() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } };
}
globalThis.localStorage = globalThis.localStorage || memStore();
globalThis.sessionStorage = globalThis.sessionStorage || memStore();
globalThis.window = globalThis;

const { store, PUBLIC_VIEWER } = await import('../../public/js/store.js');
const { tabViewerOf, leftTabAllowed } = await import('../../public/js/shell.js');

const point = (x, y) => ({ type: 'Point', coordinates: [x, y] });
const ADMIN = { id: 'p_admin', role: 'admin', username: 'masa' };
const DEL = { id: 'p_del', role: 'delegate', username: 'del' };
function baseState(me = ADMIN) {
  return {
    session: { id: 's1', rev: 1, name: 'Deneme', settings: { gameDate: '2027-03-01' } },
    me,
    profiles: [ADMIN, DEL],
    groups: [],
    layers: [{ id: 'l_pub', name: 'Açık', order: 0, visibility: { mode: 'public' } }],
    items: [
      { id: 'i_a', layerId: 'l_pub', type: 'marker', title: 'A', geometry: point(1, 1), visibility: { mode: 'inherit' } },
      { id: 'i_b', layerId: 'l_pub', type: 'marker', title: 'B', geometry: point(2, 2), visibility: { mode: 'admin' } },
    ],
    countries: {},
    palette: [],
  };
}
const ROUND = {
  layers: [{ id: 'l_pub', name: 'Açık', order: 0, visibility: { mode: 'public' } }],
  items: [{ id: 'i_a', layerId: 'l_pub', type: 'marker', title: 'A eski', geometry: point(5, 5), visibility: { mode: 'inherit' } }],
  countries: {},
  gameDate: '2027-01-15',
};
function capture(event) {
  const seen = [];
  const off = store.on(event, (d) => seen.push(d));
  return { seen, off };
}
function fresh(me = ADMIN) {
  store.reset();
  store.setState(baseState(me));
}

test('K-2: isViewingAs ve isOtherEye; taraf gozu ve sunum ikisi true, onizleme yalniz isViewingAs, hicbiri ve delege false', () => {
  fresh();
  assert.equal(store.isViewingAs(), false);
  assert.equal(store.isOtherEye(), false);
  store.setViewAs(DEL.id);
  assert.equal(store.isViewingAs(), true);
  assert.equal(store.isOtherEye(), true);
  store.setViewAs(null);
  store.setPresenting(true);
  assert.equal(store.isViewingAs(), true);
  assert.equal(store.isOtherEye(), true);
  store.setPresenting(false);
  store.setPreview({ key: 'snap_a', data: ROUND });
  assert.equal(store.isPreviewing(), true);
  assert.equal(store.isViewingAs(), true, 'onizleme salt okunur');
  assert.equal(store.isOtherEye(), false, 'onizlemede Kriz Masasi kendi gozuyle bakar');
  assert.equal(store.canAuthor(), false);
  assert.equal(store.canMultiSelect(), false);
  assert.equal(store.canEdit(store.rawItem('i_a')), false);
  store.setPreview(null);
  // delege: hicbiri, setPreview etkisiz
  fresh(DEL);
  assert.equal(store.setPreview({ key: 'snap_a', data: ROUND }), false);
  assert.equal(store.preview, null);
  assert.equal(store.isViewingAs(), false);
  assert.equal(store.isOtherEye(), false);
});

test('K-2: onizlemede sol sekme kurali yonetici sekmelerini gizlemez; viewer Kriz Masasinin kendisi', () => {
  fresh();
  store.setPreview({ key: 'snap_a', data: ROUND });
  const viewer = tabViewerOf(store);
  assert.deepEqual(viewer, { admin: true, viewing: false });
  assert.equal(leftTabAllowed({ key: 'history', admin: true }, viewer), true);
  assert.equal(store.view().viewer, store.raw.me);
  store.setPreview(null);
  store.setViewAs(DEL.id);
  assert.deepEqual(tabViewerOf(store), { admin: true, viewing: true }, 'taraf gozunde bugunku gibi');
  assert.equal(store.view().viewer.id, DEL.id);
  store.setViewAs(null);
});

test('view() onizlemede tur verisinden; canli yama raw a yazilir, onizlemeyi bozmaz, cikista aninda guncel', () => {
  fresh();
  const { seen, off } = capture('change');
  store.setPreview({ key: 'snap_a', data: ROUND });
  assert.deepEqual(store.view().items.map((i) => i.id), ['i_a']);
  assert.deepEqual(store.view().items[0].geometry.coordinates, [5, 5]);
  assert.equal(store.view().session.settings.gameDate, '2027-01-15');
  // giris farki: i_a degisti, i_b kalkti; tam cizim yok
  const enter = seen.at(-1);
  assert.equal(enter.full, false);
  assert.deepEqual(enter.items.upsert, ['i_a']);
  assert.deepEqual(enter.items.remove, ['i_b']);
  // delege yeni oge ekledi (canli yama)
  seen.length = 0;
  store.applyPatch({ items: { upsert: [{ id: 'i_new', layerId: 'l_pub', type: 'marker', title: 'Yeni', geometry: point(7, 7), visibility: { mode: 'inherit' } }] } });
  assert.ok(store.rawItem('i_new'), 'raw guncel');
  assert.ok(!store.view().itemsById.has('i_new'), 'onizleme degismedi');
  assert.equal(seen.length, 1);
  assert.deepEqual(seen[0].items.upsert, [], 'change olayi haritayi bozmaz');
  assert.deepEqual(seen[0].items.remove, []);
  assert.equal(seen[0].full, false);
  // "Simdi" adimi: canli durum, salt okunur
  store.setPreview({ key: 'now', data: null });
  assert.ok(store.view().itemsById.has('i_new'));
  assert.equal(store.isViewingAs(), true);
  store.setPreview({ key: 'snap_a', data: ROUND });
  // cikis: harita aninda guncel
  seen.length = 0;
  store.setPreview(null);
  assert.ok(store.view().itemsById.has('i_new'));
  assert.ok(seen.at(-1).items.upsert.includes('i_new'));
  assert.equal(store.view().session.settings.gameDate, '2027-03-01');
  off();
});

test('view onbellek anahtari onizleme kimligini icerir; ayni veriyle ikinci setPreview olay yaymaz', () => {
  fresh();
  store.setPreview({ key: 'snap_a', data: ROUND });
  const v1 = store.view();
  store.setPreview({ key: 'snap_b', data: { ...ROUND, items: [] } });
  assert.notEqual(store.view(), v1);
  assert.equal(store.view().items.length, 0);
  const { seen, off } = capture('preview');
  const data = store.preview.data;
  assert.equal(store.setPreview({ key: 'snap_b', data }), false);
  assert.equal(seen.length, 0);
  off();
  store.setPreview(null);
});

test('onizlemeye girerken secim, coklu secim ve arac temizlenir; tekli secim yapilabilir, coklu kapali', () => {
  fresh();
  store.select({ kind: 'item', id: 'i_a' });
  store.selectMany(['i_a', 'i_b']);
  assert.equal(store.multi.length, 2);
  store.setTool('marker');
  store.select({ kind: 'item', id: 'i_a' });
  assert.ok(store.selection, 'giris oncesi tekli secim acik');
  store.setPreview({ key: 'snap_a', data: ROUND });
  assert.equal(store.selection, null);
  assert.deepEqual(store.multi, []);
  assert.equal(store.tool, 'select');
  store.select({ kind: 'item', id: 'i_a' });
  assert.deepEqual(store.selection, { kind: 'item', id: 'i_a' }, 'salt okunur denetci icin tekli secim');
  store.selectMany(['i_a', 'i_b']);
  assert.deepEqual(store.multi, [], 'coklu secim kapali');
  assert.equal(store.toggleMulti('i_a').capped, undefined);
  assert.deepEqual(store.multi, []);
  store.setPreview(null);
});

test('giris ve cikista viewAs ve preview olaylari; adim degisiminde yalniz preview', () => {
  fresh();
  const va = capture('viewAs');
  const pv = capture('preview');
  store.setPreview({ key: 'snap_a', data: ROUND });
  store.setPreview({ key: 'now', data: null });
  store.setPreview(null);
  va.off(); pv.off();
  assert.equal(va.seen.length, 2);
  assert.deepEqual(pv.seen, [{ key: 'snap_a' }, { key: 'now' }, null]);
});

test('setViewAs onizlemeyi kapatir; setPresenting korur ve gorunum K-4 suzulur; setState rol dususu ve reset kapatir', () => {
  fresh();
  store.setPreview({ key: 'snap_a', data: ROUND });
  const pv = capture('preview');
  store.setViewAs(DEL.id);
  assert.equal(store.preview, null);
  assert.deepEqual(pv.seen, [null]);
  store.setViewAs(null);
  store.setPreview({ key: 'snap_a', data: { ...ROUND, items: [...ROUND.items, { id: 'i_b', layerId: 'l_pub', type: 'marker', geometry: point(2, 2), visibility: { mode: 'public' } }] } });
  store.setPresenting(true);
  assert.equal(store.isPreviewing(), true);
  // i_b turda acik ama canlida "Sadece Kriz Masasi": projeksiyonda yok (K-4)
  assert.deepEqual(store.view().items.map((i) => i.id), ['i_a']);
  assert.equal(store.view().viewer, PUBLIC_VIEWER);
  store.setPresenting(false);
  // admin durumu: onizleme surer
  store.setState(baseState());
  assert.equal(store.isPreviewing(), true);
  // rol dususu
  pv.seen.length = 0;
  store.setState(baseState(DEL));
  assert.equal(store.preview, null);
  assert.deepEqual(pv.seen, [null]);
  store.setState(baseState());
  store.setPreview({ key: 'snap_a', data: ROUND });
  store.reset();
  assert.equal(store.preview, null);
  pv.off();
});
