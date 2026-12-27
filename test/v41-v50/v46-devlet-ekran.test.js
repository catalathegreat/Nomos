// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v46 3.5, 3.7 ve O18 ekran yani: haritada dogan devlet ulke
// panelini kullanir, "Ülkeler" grubunda durur, cogaltilmaz; silme onayi; odak dolgusu. Gercek moduller, sahte DOM ve soket.
import { createRequire } from 'node:module';
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { ctx, setWorld, store, map, net, modalBox, wait, delegateWorld, ui, dom } from '../yardimcilar/v25-komutanlik-ortak.js';
import { fire, FakeEl } from '../yardimcilar/v18-panel-sahte-dom.js';

const M = await import('../../public/js/panels/layers-model.js');
const PT = await import('../../public/js/province-transfer-ui.js');
const { cleanItemCopy } = await import('../../public/js/itemcopy.js');
const { t } = await import('../../shared/i18n.js');
const PUB = { mode: 'public', allowedProfiles: [], allowedGroups: [] };
const sq = (x, y, w = 1) => ({ type: 'Polygon', coordinates: [[[x, y], [x + w, y], [x + w, y + w], [x, y + w], [x, y]]] });
const STATE = { id: 'i_devlet01', type: 'polygon', kind: 'state', status: 'active', layerId: 'l1', title: 'Güney Cumhuriyeti', titleEn: '', geometry: sq(36, 36), style: { color: '#f59e0b' }, visibility: PUB, createdAt: 1, updatedAt: 1 };

let core;
let R;
before(async () => {
  globalThis.turf = createRequire(import.meta.url)('@turf/turf');
  globalThis.L.point = (a, b) => (Array.isArray(a) ? { x: a[0], y: a[1] } : typeof a === 'object' ? a : { x: a, y: b });
  map.invalidateSize = () => {};
  setWorld();
  R = await import('../../public/js/render.js');
  R.initRender(ctx());
  core = await import('../../public/js/countries-core.js');
  try { core.initCountries({ ...ctx(), map }); } catch { /* L.canvas sahnede yok */ }
});

const layer = (id, more = {}) => ({ id, name: id, order: 0, visibility: PUB, ...more });
const item = (id, layerId, more = {}) => ({ id, layerId, type: 'marker', title: id, ...more });
const view = (items, layers) => ({ layers, items, layersById: new Map(layers.map((l) => [l.id, l])) });
const opts = (more = {}) => ({ admin: true, activeId: 'A', cands: new Set(['A']), q: '', collapsed: new Set(), showAll: new Set(), countriesOpen: true, shownCountries: [],
  countryName: (c, ov) => ov.name || c, countryDraft: () => false, compare: (a, b) => a.localeCompare(b, 'tr'), canAuthor: true, isLayerShown: () => true, ...more });

test('sol liste: devlet "Ülkeler" grubunda ulkelerin arasinda, ada gore; katmaninda sayilir ama satiri yok; arama onu bulur', () => {
  const st = (id, title, layerId = 'A') => item(id, layerId, { type: 'polygon', kind: 'state', title });
  const v = view([item('a1', 'A'), st('i_b', 'Batı'), st('i_z', 'Zap', 'B')], [layer('A'), layer('B')]);
  const m = M.buildPanelModel(v, opts({ shownCountries: [['SYR', { name: 'Suriye' }], ['TUR', { name: 'Türkiye', layerId: 'A' }]] }));
  assert.deepEqual(m.blocks.map((b) => [b.layer.id, b.total, b.rows.map((r) => r.key)]), [['A', 3, ['c:TUR', 'i:a1']], ['B', 1, ['empty:B']]]);
  assert.equal(m.blocks[1].rows[0].states, 1, 'katman bos degil');
  assert.deepEqual(m.countries.rows.map((r) => [r.key, r.kind]), [['i:i_b', 'state'], ['c:SYR', 'country'], ['i:i_z', 'state']]);
  assert.deepEqual([m.countries.count, m.countries.states], [1, 2]);
  const q = M.buildPanelModel(v, opts({ q: 'zap' }));
  assert.deepEqual([q.blocks.length, q.countries.rows.map((r) => r.key), q.noMatch], [0, ['i:i_z'], false]);
  assert.equal(M.buildPanelModel(view([item('a1', 'A')], [layer('A')]), opts()).countries, null, 'devlet ve ulke yoksa grup da yok');
  assert.deepEqual(M.layerOrderIds([st('i_b', 'Batı'), item('a1', 'A'), item('a2', 'A')], 'A'), ['a1', 'a2', 'i_b']);
});

test('devlet cogaltilmaz; kopyasi siradan alandir; secince dugum duzenlemesi acilmaz', async () => {
  setWorld({ items: [STATE] });
  assert.equal(await R.duplicateItem(STATE.id), null);
  assert.equal(net.sent.filter((m) => m.kind === 'item:create').length, 0);
  assert.equal(cleanItemCopy(STATE).kind, 'region');
  assert.equal(cleanItemCopy({ ...STATE, kind: 'zone' }).kind, 'zone');
  assert.equal(R.needsVertexUnlock(STATE.id), false);
});

test('odak dolgusu: pencerenin kendi payi ile panelinki toplanmaz, buyugu alinir; yer kalmiyorsa en az 200 piksel birakilir', () => {
  const size = { x: 1366, y: 690 };
  const pad = (o, over) => { const r = core.focusPadding({ left: 0, top: 0, right: 0, bottom: 0, ...over }, o, size); return [r.paddingTopLeft.x, r.paddingTopLeft.y, r.paddingBottomRight.x, r.paddingBottomRight.y].map(Math.round); };
  assert.deepEqual(pad({ padding: [40, 40] }, {}), [40, 40, 40, 40], 'panel yokken cagiranin payi');
  assert.deepEqual(pad({ padding: [40, 40] }, { left: 320, right: 360 }), [344, 40, 384, 40]);
  assert.deepEqual(pad({ paddingTopLeft: [24, 24], paddingBottomRight: [640, 24] }, { left: 320, right: 360 }), [344, 24, 640, 24], 'il aktar: 1.000 degil 640');
  const [l, , r] = pad({ paddingTopLeft: [24, 24], paddingBottomRight: [900, 24] }, { left: 600 });
  assert.equal(size.x - l - r, 200);
});

test('yeni devletin hazir adi iki dilde; masanin yazdigi ad oldugu gibi', () => {
  assert.deepEqual(PT.newStateTitle(''), { title: 'Yeni ülke', titleEn: 'New country' });
  assert.deepEqual(PT.newStateTitle(t('Yeni ülke', 'New country')), { title: 'Yeni ülke', titleEn: 'New country' });
  assert.deepEqual(PT.newStateTitle('Cezire'), { title: 'Cezire', titleEn: '' });
});

test('devletin paneli ulke paneli: baslik, eylemler, menu; durum dugmeleri ve Çoğalt yok; yayin bekleyende durumun ne zaman gelecegi yazar; okuyanda da ulke', async () => {
  const box = new FakeEl('div');
  const host = new FakeEl('div');
  const { getElementById } = document;
  document.getElementById = (id) => (id === 'inspector' ? box : id === 'right-panel' ? host : getElementById.call(document, id));
  try {
    const I = await import('../../public/js/panels/inspector.js');
    setWorld({ items: [{ ...STATE, visibility: { mode: 'admin' } }] });
    I.initInspector({ ...ctx(), ui });
    store.select({ kind: 'item', id: STATE.id });
    await wait();
    const text = box.textContent;
    assert.match(box.querySelector('.insp-head').textContent, /Güney Cumhuriyeti.*Ülke/s);
    for (const bad of ['Hasarlı', 'Dağınık', 'Çoğalt']) assert.equal(text.includes(bad), false, bad);
    assert.match(text, /Yayınlayınca kendiliğinden gelir/);
    const acts = box.querySelector('.insp-actions').querySelectorAll('button').map((b) => b.textContent);
    assert.deepEqual(acts, ['Toprak aktar', 'Sınırı düzenle', '⋯']);
    fire(box.querySelector('.insp-more-btn'), 'click');
    const menu = dom.body.querySelectorAll('.menu-pop').at(-1).textContent;
    for (const row of ['Böl', 'Birleştir', 'İl aktar…', 'Haritada göster', 'Ülkeyi sil…']) assert.ok(menu.includes(row), row);
    store.select(null);
    delegateWorld(undefined, { items: [STATE] });
    store.select({ kind: 'item', id: STATE.id });
    await wait();
    assert.match(box.querySelector('.insp-head').textContent, /Ülke/);
    assert.equal(/Aktif|Durum:|Renk/.test(box.textContent), false);
  } finally { document.getElementById = getElementById; }
});

test('silme onayi: sinirlar yuklenmeden de acilir, onayla silinir', async () => {
  const CS = await import('../../public/js/countries-state.js');
  setWorld({ items: [STATE] });
  const p = CS.stateDeletePrompt(STATE);
  await wait();
  assert.match(modalBox().textContent, /"Güney Cumhuriyeti" silinsin mi\?/);
  fire(modalBox().querySelectorAll('button').find((b) => b.textContent === 'Sil'), 'click');
  assert.equal(await p, true);
});

test('"Ekonomiyi değiştirme" yalniz kendi hamlesini geri alir: arada baska bir hamle yapildiysa hicbir sey yollamaz', async () => {
  const { net, dom } = await import('../yardimcilar/v25-komutanlik-ortak.js');
  const { landNews } = await import('../../public/js/countries-draft.js');
  const { setHistoryState } = await import('../../public/js/undo.js');
  await import('../../public/js/countries-share.js');
  const geometry = { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] };
  setWorld();
  store.raw.countries = { SYR: { code: 'SYR', geometry, visibility: { mode: 'public' } } };
  setHistoryState({ undo: 1, undoStep: { action: 'country:update', title: 'Suriye' } });
  const step = landNews.step();
  setHistoryState({ undo: 2, undoStep: { action: 'item:update', title: 'Tümen' } });
  await landNews.borderOnly({ kind: 'country', id: 'SYR' }, geometry, step);
  assert.deepEqual(net.sent.filter((x) => JSON.stringify(x).includes('history:undo')), []);
  assert.match(dom.toasts.textContent, /başka bir değişiklik/);
  setHistoryState({ undo: 1, undoStep: { action: 'country:update', title: 'Suriye' } });
  assert.equal(landNews.step(), step);
  setHistoryState(null);
});

test('yeniden hesap satiri hazir tiple kurulmus yeni ulkede cikmaz; eski kartta ve gercek veriyle kurulanda sorulur', async () => {
  const { landStrip } = await import('../../public/js/gov-land.js');
  setWorld();
  globalThis.fetch = async () => ({ ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ({}), text: async () => '{}' });
  const card = (more) => ({ econ: { population: 3e7 }, ...more });
  const fresh = { on: true, anc: { up: 1, army: 0 } };
  assert.equal(landStrip({ owner: 'JOR', card: card({ model: fresh }) }), null);
  assert.ok(landStrip({ owner: 'JOR', card: card({ model: fresh, real: { set: 1 } }) }));
  assert.ok(landStrip({ owner: 'IRQ', card: card({}) }));
});

test('cizilen alan panelin basindaki dugmeyle ulke olur: hazir adi da degisir, masanin yazdigi ad kalir; delegede dugme yok', async () => {
  const box = new FakeEl('div');
  const { getElementById } = document;
  const host = new FakeEl('div');
  document.getElementById = (id) => (id === 'inspector' ? box : id === 'right-panel' ? host : getElementById.call(document, id));
  try {
    const I = await import('../../public/js/panels/inspector.js');
    const draw = { ...STATE, id: 'i_alan00001', kind: 'region', title: 'Yeni alan', titleEn: 'New area' };
    const named = { ...draw, id: 'i_alan00002', title: 'Cezire', titleEn: '' };
    setWorld({ items: [draw, named, { ...draw, id: 'i_alan00003', kind: 'zone' }] });
    I.initInspector({ ...ctx(), ui, op: async (kind, data) => { net.sent.push({ kind, ...data }); return {}; } });
    const make = async (id) => { store.select({ kind: 'item', id }); await wait(); return box.querySelector('[data-field="area.country"]'); };
    assert.equal(await make('i_alan00003'), null, 'askeri bolgede yok');
    for (const [id, patch] of [['i_alan00001', { kind: 'state', title: 'Yeni ülke', titleEn: 'New country' }], ['i_alan00002', { kind: 'state' }]]) {
      net.sent.length = 0;
      fire(await make(id), 'click');
      await wait();
      assert.deepEqual(net.sent.filter((m) => m.kind === 'item:update').map((m) => m.patch), [patch]);
    }
    delegateWorld(undefined, { items: [draw] });
    assert.equal(await make(draw.id), null);
  } finally { document.getElementById = getElementById; }
});
