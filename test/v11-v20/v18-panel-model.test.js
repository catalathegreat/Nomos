// Nomos: kurgusal Model BM kriz haritasi. SPEC-v18 5 (K3) harita paneli modeli (public/js/panels/layers-model.js),
// saf: DOM yok. Zararsiz arayuz test kodu. Sira, katman basina 150 sinir ve "daha fazla" satiri, arama suzmesi (katman
// adi eslesince butun satirlar), katlama ve aranirken acik, yetim katman, katmansiz ulkeler, taslak imzasi; ilgisiz
// alan imzayi degistirmez, ilgili her alan degistirir; savas ve meta yamasi cizim istemez.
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
globalThis.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
const M = await import('../../public/js/panels/layers-model.js');
const i18n = await import('../../shared/i18n.js');

function view({ layers, items, countries = {} }) {
  const sorted = [...layers].sort((a, b) => a.order - b.order);
  return { layers: sorted, items, countries, layersById: new Map(layers.map((l) => [l.id, l])), itemsById: new Map(items.map((i) => [i.id, i])) };
}
const it = (id, layerId, extra = {}) => ({ id, layerId, type: 'marker', title: `Öğe ${id}`, status: 'active', geometry: { type: 'Point', coordinates: [30, 30] }, ...extra });
function opts(x = {}) {
  return {
    admin: true, activeId: null, cands: new Set(), q: '', collapsed: new Set(), showAll: new Set(), countriesOpen: true,
    shownCountries: [], countryName: (code, ov) => ov.name || code, countryDraft: (code, ov) => !!ov.draftOnly,
    compare: (a, b) => a.localeCompare(b, 'tr'), canAuthor: true, isLayerShown: () => true, ...x,
  };
}
const keys = (b) => b.rows.map((r) => r.key);

test('sira: katmanlar order sirasiyla, satirlar view.items sirasiyla; ulke satirlari katmanin basinda', () => {
  const v = view({
    layers: [{ id: 'B', name: 'B', order: 1 }, { id: 'A', name: 'A', order: 0 }],
    items: [it('1', 'B'), it('2', 'A'), it('3', 'B')],
  });
  const m = M.buildPanelModel(v, opts({ shownCountries: [['TUR', { name: 'Türkiye', layerId: 'B' }]] }));
  assert.deepEqual(m.blocks.map((b) => b.key), ['L:A', 'L:B']);
  assert.deepEqual(keys(m.blocks[1]), ['c:TUR', 'i:1', 'i:3']);
  assert.equal(m.blocks[1].total, 3);
  assert.equal(m.empty, false);
  assert.equal(m.countries, null);
});

test('katman basina 150 satir ve "+ N oge daha" satiri; showAll ve arama hepsini acar', () => {
  const items = Array.from({ length: 160 }, (_, i) => it(`x${i}`, 'A'));
  const v = view({ layers: [{ id: 'A', name: 'A', order: 0 }], items });
  const b = M.buildPanelModel(v, opts()).blocks[0];
  assert.equal(b.rows.length, 151);
  assert.equal(M.ITEMS_PAGE, 150);
  const more = b.rows[150];
  assert.deepEqual([more.key, more.kind, more.n, more.sig], ['more:A', 'more', 10, '10']);
  assert.equal(M.buildPanelModel(v, opts({ showAll: new Set(['A']) })).blocks[0].rows.length, 160);
  assert.equal(M.buildPanelModel(v, opts({ q: 'öğe' })).blocks[0].rows.length, 160, 'aranirken sinir yok');
  // sinirda ekleme: "daha fazla" satirinin imzasi sayiyi icerir
  const v2 = view({ layers: [{ id: 'A', name: 'A', order: 0 }], items: [...items, it('y', 'A')] });
  assert.equal(M.buildPanelModel(v2, opts()).blocks[0].rows[150].sig, '11');
});

test('arama: oge basligi, Ingilizce basligi, aciklama ve tur adi eslesir; katman adi eslesince butun satirlar', () => {
  const v = view({
    layers: [{ id: 'A', name: 'Liman katmanı', order: 0 }, { id: 'B', name: 'Diğer', nameEn: 'Other', order: 1 }],
    items: [it('1', 'A', { title: 'Köprü' }), it('2', 'B', { title: 'Köprü başı' }), it('3', 'B', { title: 'Tepe', description: 'köprünün yanı' }),
      it('4', 'B', { title: 'X', titleEn: 'Bridge', type: 'line' }), it('5', 'B', { title: 'Ada' })],
  });
  let m = M.buildPanelModel(v, opts({ q: 'köprü' }));
  assert.deepEqual(m.blocks.map((b) => [b.key, keys(b)]), [['L:A', ['i:1']], ['L:B', ['i:2', 'i:3']]]);
  m = M.buildPanelModel(v, opts({ q: 'liman' }));
  assert.deepEqual(m.blocks.map((b) => [b.key, keys(b)]), [['L:A', ['i:1']]], 'katman adi eslesti, katmanin hepsi');
  m = M.buildPanelModel(v, opts({ q: 'other' }));
  assert.deepEqual(keys(m.blocks[0]), ['i:2', 'i:3', 'i:4', 'i:5']);
  m = M.buildPanelModel(v, opts({ q: 'bridge' }));
  assert.deepEqual(keys(m.blocks[0]), ['i:4']);
  m = M.buildPanelModel(v, opts({ q: 'çizgi' }));
  assert.deepEqual(keys(m.blocks[0]), ['i:4'], 'tur adi');
  m = M.buildPanelModel(v, opts({ q: 'yokyok' }));
  assert.deepEqual([m.blocks.length, m.noMatch], [0, true]);
});

test('katlama: katlanmis katmanin satiri yok, sayac kalir; aranirken katlama yok sayilir', () => {
  const v = view({ layers: [{ id: 'A', name: 'A', order: 0 }], items: [it('1', 'A'), it('2', 'A')] });
  const c = M.buildPanelModel(v, opts({ collapsed: new Set(['A']) })).blocks[0];
  assert.deepEqual([c.collapsed, c.rows.length, c.total, c.cls], [true, 0, 2, 'layer collapsed']);
  const s = M.buildPanelModel(v, opts({ collapsed: new Set(['A']), q: 'öğe' })).blocks[0];
  assert.deepEqual([s.collapsed, s.rows.length], [false, 2]);
  assert.notEqual(c.headSig, s.headSig);
});

test('yetim katman: katmani olmayan ogeler en sonda "Katmansiz ogeler" blogunda; blok imzasi farkli', () => {
  const v = view({ layers: [{ id: 'A', name: 'A', order: 0 }], items: [it('1', 'Lyok'), it('2', 'A'), it('3', 'Lyok')] });
  const m = M.buildPanelModel(v, opts());
  assert.deepEqual(m.blocks.map((b) => b.key), ['L:A', 'L:Lyok']);
  const o = m.blocks[1];
  assert.equal(o.layer.orphan, true);
  assert.equal(o.sig, 'orphan');
  assert.equal(m.blocks[0].sig, 'layer');
  assert.equal(o.layer.name, 'Katmansız öğeler');
  assert.deepEqual(keys(o), ['i:1', 'i:3']);
  assert.equal(o.rows[0].layerVis, null);
});

test('katmansiz ulkeler: ada gore sirali Ulkeler blogu; kapaliyken satir yok, aranirken acik; bos komite', () => {
  const v = view({ layers: [], items: [] });
  const shownCountries = [['SYR', { name: 'Suriye' }], ['GRC', { name: 'Yunanistan' }], ['BGR', { name: 'Bulgaristan', layerId: 'silinmis' }]];
  const m = M.buildPanelModel(v, opts({ shownCountries }));
  assert.equal(m.empty, true);
  assert.deepEqual(keys(m.countries), ['c:BGR', 'c:SYR', 'c:GRC']);
  assert.ok(m.countries.rows.every((r) => r.loose === true && r.layerVis === null));
  const closed = M.buildPanelModel(v, opts({ shownCountries, countriesOpen: false }));
  assert.deepEqual([closed.countries.rows.length, closed.countries.cls, closed.countries.count], [0, 'layer countries-block collapsed', 3]);
  const s = M.buildPanelModel(v, opts({ shownCountries, countriesOpen: false, q: 'suri' }));
  assert.deepEqual(keys(s.countries), ['c:SYR']);
});

test('ulke satiri imzasi: ad, taslak (yalniz Kriz Masasinda), yalniz taslak, gorunurluk, katman gorunurlugu', () => {
  const v = (ov) => view({ layers: [{ id: 'A', name: 'A', order: 0, visibility: { mode: 'public' } }], items: [], countries: {} });
  const sig = (ov, o = {}) => M.buildPanelModel(v(), opts({ shownCountries: [['TUR', ov]], ...o })).blocks[0].rows[0].sig;
  const base = { name: 'Türkiye', layerId: 'A', visibility: { mode: 'public' } };
  const s0 = sig(base);
  assert.notEqual(sig({ ...base, name: 'Turkiye' }), s0);
  assert.notEqual(sig({ ...base, draftOnly: true }), s0);
  assert.notEqual(sig(base, { countryDraft: () => true }), s0, 'yayinlanmamis taslak');
  assert.equal(sig(base, { admin: false, countryDraft: () => true }), sig(base, { admin: false }), 'delegede taslak hesaplanmaz');
  assert.notEqual(sig({ ...base, visibility: { mode: 'admin' } }), s0);
  assert.equal(sig({ ...base, geometry: { type: 'Point', coordinates: [1, 2] }, style: { color: '#f00' } }), s0, 'satirda gorunmeyen alan');
});

test('oge imzasi: ilgisiz alan (birlik, geometri, aciklama) degistirmez; satirda gorunen her alan degistirir', () => {
  const base = it('1', 'A', { title: 'Kale', titleEn: '', icon: { shape: 'circle', color: '#a00' }, style: undefined, visibility: { mode: 'inherit' }, mine: false });
  const s0 = M.itemSig(base, { mode: 'public' });
  for (const [k, v] of Object.entries({ forces: 12, geometry: { type: 'Point', coordinates: [1, 1] }, description: 'yeni', strength: 3, unitTypeId: 'u1', updatedAt: 99 })) {
    assert.equal(M.itemSig({ ...base, [k]: v }, { mode: 'public' }), s0, `ilgisiz: ${k}`);
  }
  for (const [k, v] of Object.entries({ title: 'Kule', titleEn: 'Tower', type: 'polygon', status: 'damaged', icon: { shape: 'square', color: '#a00' }, style: { color: '#000' }, visibility: { mode: 'admin' }, mine: true })) {
    assert.notEqual(M.itemSig({ ...base, [k]: v }, { mode: 'public' }), s0, `ilgili: ${k}`);
  }
  assert.notEqual(M.itemSig(base, { mode: 'admin' }), s0, 'katman gorunurlugu (kendi gorunurluk isareti)');
  assert.equal(M.itemSig(base, { mode: 'public' }), s0, 'ayni nesne icin onbellek ayni sonucu verir');
});

test('baslik imzasi: ad, Ingilizce ad, goz, katlama, etkin, aday, kilit, gorunurluk, sayac', () => {
  const layer = { id: 'A', name: 'A', nameEn: '', order: 0, visibility: { mode: 'public' } };
  const f = { shown: true, collapsed: false, active: false, candidate: true, total: 3 };
  const s0 = M.layerHeadSig(layer, f);
  for (const l of [{ name: 'B' }, { nameEn: 'Bee' }, { locked: true }, { visibility: { mode: 'admin' } }]) {
    assert.notEqual(M.layerHeadSig({ ...layer, ...l }, f), s0, JSON.stringify(l));
  }
  for (const x of [{ shown: false }, { collapsed: true }, { active: true }, { candidate: false }, { total: 4 }]) {
    assert.notEqual(M.layerHeadSig(layer, { ...f, ...x }), s0, JSON.stringify(x));
  }
  assert.equal(M.layerHeadSig({ ...layer, order: 7 }, f), s0, 'sira basligi degistirmez (blok tasinir)');
});

test('bos katman satiri: cizebilen ve aday katmanda "Bos. Arac cubugundan...", yoksa "Bos katman"', () => {
  const v = view({ layers: [{ id: 'A', name: 'A', order: 0 }], items: [] });
  assert.equal(M.buildPanelModel(v, opts({ cands: new Set(['A']) })).blocks[0].rows[0].sig, 'draw');
  assert.equal(M.buildPanelModel(v, opts({ cands: new Set() })).blocks[0].rows[0].sig, 'plain');
  assert.equal(M.buildPanelModel(v, opts({ cands: new Set(['A']), canAuthor: false })).blocks[0].rows[0].sig, 'plain');
});

test('blok sinifi: etkin, yerelde gizli, kilitli, katlanmis', () => {
  const v = view({ layers: [{ id: 'A', name: 'A', order: 0, locked: true }], items: [] });
  const b = M.buildPanelModel(v, opts({ activeId: 'A', isLayerShown: () => false, collapsed: new Set(['A']) })).blocks[0];
  assert.equal(b.cls, 'layer active hidden-local locked collapsed');
});

test('panelNeedsRender: savas, meta ve bos yama cizim istemez; oge, ulke, katman, taraf, grup, renk, oturum, onizleme ister', () => {
  const d = (x) => ({ full: false, meta: false, items: { upsert: [], remove: [] }, countries: { upsert: [], remove: [] }, layers: false, profiles: false, groups: false, session: false, ...x });
  assert.equal(M.panelNeedsRender(null), true);
  assert.equal(M.panelNeedsRender({ full: true }), true);
  assert.equal(M.panelNeedsRender(d({ meta: true, items: { upsert: ['a'], remove: [] } })), false);
  assert.equal(M.panelNeedsRender(d({ war: true })), false, 'savas yamasi');
  assert.equal(M.panelNeedsRender(d({ bulletins: true })), false, 'bulten');
  assert.equal(M.panelNeedsRender(d({ log: true, online: true })), false);
  for (const x of [{ items: { upsert: ['a'], remove: [] } }, { items: { upsert: [], remove: ['a'] } }, { countries: { upsert: ['TUR'], remove: [] } },
    { countries: { upsert: [], remove: ['TUR'] } }, { layers: true }, { profiles: true }, { groups: true }, { palette: true }, { session: true }, { preview: true }]) {
    assert.equal(M.panelNeedsRender(d(x)), true, JSON.stringify(x));
  }
});

test('genel imza: rol, dil, renk etiketi, taraf, grup, yuklu modul, taraf gozu, sunum', () => {
  const g = { admin: true, lang: 'tr', palette: [], profiles: [{ id: 'd1', displayName: 'A' }], groups: [], deps: [true, true], viewAs: '', presenting: false };
  const s0 = M.panelGlobalSig(g);
  for (const x of [{ admin: false }, { lang: 'en' }, { palette: [{ id: 'p' }] }, { profiles: [{ id: 'd1', displayName: 'B' }] }, { groups: [{ id: 'g' }] }, { deps: [true, false] }, { viewAs: 'd1' }, { presenting: true }]) {
    assert.notEqual(M.panelGlobalSig({ ...g, ...x }), s0, JSON.stringify(x));
  }
});

test('oge cesidi adlari iki dilli (TR ve EN)', () => {
  i18n.setLang('en', { reload: false });
  assert.equal(M.typeLabel('arrow'), 'Front arrow');
  i18n.setLang('tr', { reload: false });
  assert.equal(M.typeLabel('arrow'), 'Cephe oku');
  assert.equal(M.typeLabel('bilinmeyen'), 'bilinmeyen');
});
