// SPEC-v14 6: Kriz Masasinin "Herkese acik gorunum" ile yazdirmasi gizli veriyi kagida tasimaz. Kurgusal Model BM kriz
// haritasi oyunu; zararsiz arayuz kodu. Ayri suzgec yazilmaz: yazdirma gecici setPresenting(true) ile mevcut
// PUBLIC_VIEWER suzgecini kullanir. Bu test gercek store ile hazirlik akisini kosar ve kagit blogunun kuruldugu anda
// store.view()'in gizli katmandaki ve yalniz bir tarafa acik ogeyi, onlarin renk etiketini icermedigini sinar.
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
function memoryStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } };
}
globalThis.localStorage = memoryStorage();
globalThis.localStorage.setItem('nomos.lang', 'tr');
globalThis.sessionStorage = memoryStorage();
globalThis.window = globalThis;
globalThis.addEventListener = () => {};
globalThis.removeEventListener = () => {};
globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({}) });
globalThis.document = {
  documentElement: {},
  body: { classList: { contains: () => false, add() {}, remove() {}, toggle() {} }, dataset: {} },
  addEventListener() {}, removeEventListener() {}, querySelector: () => null, getElementById: () => null,
  createElement: () => ({ style: {}, classList: { add() {} }, setAttribute() {}, append() {} }),
};

const { store } = await import('../../public/js/store.js');
const pm = await import('../../public/js/printmap.js');
const { legendEntries } = await import('../../public/js/legend.js');

function rawState() {
  const pt = { type: 'Point', coordinates: [35, 33] };
  return {
    session: { id: 's1', name: 'Kurgu Komitesi', settings: {} },
    me: { id: 'adm', role: 'admin', username: 'km', groupIds: [] },
    profiles: [{ id: 'adm', role: 'admin', username: 'km', groupIds: [] }, { id: 'pA', role: 'delegate', username: 'a', groupIds: [] }],
    groups: [],
    layers: [
      { id: 'Lpub', name: 'Açık katman', order: 0, visibility: { mode: 'public' } },
      { id: 'Lgizli', name: 'Gizli katman', order: 1, visibility: { mode: 'admin' } },
    ],
    items: [
      { id: 'i1', layerId: 'Lpub', name: 'Herkese açık öğe', geometry: pt, visibility: { mode: 'inherit' }, style: { paletteId: 'cPub' } },
      { id: 'i2', layerId: 'Lgizli', name: 'GIZLI-OGE-ADI', geometry: pt, visibility: { mode: 'inherit' }, style: { paletteId: 'cGizli' } },
      { id: 'i3', layerId: 'Lpub', name: 'TARAFA-OZEL-OGE', geometry: pt, visibility: { mode: 'custom', allowedProfiles: ['pA'], allowedGroups: [] }, style: { paletteId: 'cOzel' } },
    ],
    countries: {},
    palette: [
      { id: 'cPub', order: 0, name: 'Açık renk', fill: '#336699', public: true }, // SPEC-v38: lejant yalniz taraf satirlari
      { id: 'cGizli', order: 1, name: 'GIZLI-RENK', fill: '#993333' },
      { id: 'cOzel', order: 2, name: 'OZEL-RENK', fill: '#339933' },
    ],
    // gizli etiketler de bir tarafa bagli: lejantta taraf satiri olmalari gizliligi delmez
    factions: [{ id: 'fA', name: 'A', color: '#336699', tagId: 'cPub' }, { id: 'fG', name: 'G', color: '#993333', tagId: 'cGizli' }, { id: 'fO', name: 'O', color: '#339933', tagId: 'cOzel' }],
    bulletins: [], log: [], online: [],
  };
}

test('herkese acik yazdirma: kagit blogu kurulurken gorunumde gizli ve tarafa ozel oge, renk etiketleri yok; donuste tam gorunum', async () => {
  store.setState(rawState());
  assert.equal(store.view().items.length, 3, 'Kriz Masasi tam gorunum');
  let seen = null;
  const cls = new Set();
  const env = {
    store,
    map: { getCenter: () => ({ lat: 0, lng: 0 }), getZoom: () => 5, getBounds: () => null, invalidateSize() {}, setView() {}, fitBounds() {}, eachLayer() {} },
    tiny: false,
    body: { classList: { add: (c) => cls.add(c), remove: (c) => cls.delete(c), contains: (c) => cls.has(c) } },
    baseKey: () => 'osm', setBase() {},
    mount: () => {
      const v = store.view();
      seen = { items: v.items.map((i) => i.name), legend: legendEntries(v).map((r) => r.name), printing: cls.has('zm-printing') };
    },
    unmount() {}, busy() {}, print() {}, frame: () => Promise.resolve(), toast() {}, focusBack() {}, timeoutMs: 20,
  };
  const job = pm.createPrintJob(env, { mode: 'public', lightBase: false });
  await job.start();
  assert.ok(seen && seen.printing);
  assert.deepEqual(seen.items, ['Herkese açık öğe']);
  assert.deepEqual(seen.legend, ['Açık renk']);
  assert.equal(store.isPresenting(), true);
  job.restore();
  assert.equal(store.isPresenting(), false);
  assert.equal(store.view().items.length, 3);
});

test('tam gorunum yazdirma: gizli ogeler gorunur ve baslik modeli zorunlu uyari satirini tasir', async () => {
  store.setState(rawState());
  let seen = null;
  const env = {
    store,
    map: { getCenter: () => ({ lat: 0, lng: 0 }), getZoom: () => 5, getBounds: () => null, invalidateSize() {}, setView() {}, fitBounds() {}, eachLayer() {} },
    tiny: false,
    body: { classList: { add() {}, remove() {}, contains: () => true } },
    baseKey: () => 'osm', setBase() {},
    mount: (mode) => { seen = { mode, n: store.view().items.length }; },
    unmount() {}, busy() {}, print() {}, frame: () => Promise.resolve(), toast() {}, focusBack() {}, timeoutMs: 20,
  };
  const job = pm.createPrintJob(env, { mode: 'full', lightBase: false });
  await job.start();
  job.restore();
  assert.deepEqual(seen, { mode: 'full', n: 3 });
  const h = pm.printHeaderModel({ session: store.raw.session, me: store.raw.me, mode: 'full', now: new Date(2026, 10, 15) });
  assert.match(h.warn, /GİZLİ ÖĞELER DAHİL/);
});
