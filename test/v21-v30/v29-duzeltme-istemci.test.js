// Nomos: kurgusal Model BM kriz haritasi; zararsiz egitim yazilimi. v29 duzeltme 2, istemci (dogrulama dogrula-arayuz-1 K1-K3,
// dogrula-kod-1 K-4, K-5): EN tekil/cogul, il panelinin eylem satiri sarar, dar ekranda alici satiri hizasi, sahibi silinmis
// ilin geri verilmesi ve devlet silinmeden once uyari, iki DRAFT_KEYS listesinde owner. Sahne: v25-komutanlik-ortak.js.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ctx, setWorld, store, map, net, modalBox, sampleItems, wait } from '../yardimcilar/v25-komutanlik-ortak.js';
import { fire } from '../yardimcilar/v18-panel-sahte-dom.js';

const PT = await import('../../public/js/province-transfer-ui.js');
const CS = await import('../../public/js/countries-state.js'); // SPEC-v46 3.7: silme onayi burada
const CD = await import('../../public/js/countries-draft.js');
const MP = await import('../../public/js/map.js');
const { setLang } = await import('../../shared/i18n.js');
const read = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const IL = { id: 's_k3', rev: 1, name: 'Deneme', settings: { borderBase: 'il' } };
const PUB = { mode: 'public', allowedProfiles: [], allowedGroups: [] };
const sq = (x, y, w = 1) => ({ type: 'Polygon', coordinates: [[[x, y], [x + w, y], [x + w, y + w], [x, y + w], [x, y]]] });
const STATE = { id: 'i_devlet01', type: 'polygon', kind: 'state', layerId: 'l1', title: 'Güney Cumhuriyeti', titleEn: 'Southern Republic', geometry: sq(36, 36), visibility: PUB };
const NAMED = {
  TUR: { code: 'TUR', layerId: '', name: 'Türkiye', nameEn: 'Turkey', visibility: PUB },
  'TUR-2289': { code: 'TUR-2289', layerId: '', name: 'Hatay', nameEn: 'Hatay', visibility: PUB },
};

before(async () => {
  setWorld();
  const c = ctx();
  (await import('../../public/js/render.js')).initRender(c);
  const core = await import('../../public/js/countries-core.js');
  try { core.initCountries({ ...ctx(), map }); } catch { /* L.canvas sahnede yok */ }
});

function inEn(fn) {
  setLang('en', { reload: false });
  try { return fn(); } finally { setLang('tr', { reload: false }); }
}

// ---------------------------------------------------------------- K2: EN tekil/cogul

test('K2: il aktar penceresinin sayili metinleri EN\'de 1 icin tekil; TR degismez', () => {
  assert.equal(PT.summaryText(1, '5.557', 'Türkiye', 'Suriye'), '1 il, 5.557 km²: Türkiye → Suriye');
  assert.equal(PT.resultCountText(1), '1 sonuç');
  inEn(() => {
    assert.equal(PT.summaryText(1, '5,557', 'Turkey', 'Syria'), '1 province, 5,557 km²: Turkey → Syria');
    assert.equal(PT.summaryText(3, '9,000', 'Turkey', 'Syria'), '3 provinces, 9,000 km²: Turkey → Syria');
    assert.equal(PT.resultCountText(1), '1 result');
    assert.equal(PT.resultCountText(4), '4 results');
    assert.equal(PT.selectedText(1), '1 province selected');
    assert.equal(PT.selectedText(2), '2 provinces selected');
    assert.equal(PT.ownCountText('Northern Cyprus', 1), 'Northern Cyprus: 1 province');
    assert.equal(PT.ownCountText('Turkey', 81), 'Turkey: 81 provinces');
    assert.match(PT.whyText({ why: 'crumb', check: { newHoles: 1 } }), /leave 1 small piece or hole on/);
    assert.match(PT.whyText({ why: 'crumb', check: { newParts: 1, newHoles: 1 } }), /leave 2 small pieces or holes on/);
  });
  // pencere bu yardimcilari kullanir
  const src = read('public/js/province-transfer-ui.js');
  for (const fn of ['summaryText(', 'resultCountText(', 'selectedText(', 'ownCountText(']) assert.ok(src.split(fn).length >= 3, `${fn} pencerede kullanilir`);
});

// ---------------------------------------------------------------- K1, K3: yerlesim (kaynak sozlesmesi; olcu duman s31'de)

test('K1: il panelinin eylem satiri tek satira zorlanmaz (sarar); dugme panelden genis olamaz', () => {
  const src = read('public/js/panels/inspector.js');
  const fn = src.slice(src.indexOf('function provinceActions('), src.indexOf('// ---------------------------------------------------------------- cizim / goster-gizle'));
  assert.ok(fn.length > 100);
  assert.equal(fn.includes('one-row'), false, 'il paneli one-row (nowrap) kullanmaz');
  assert.match(fn, /div\.insp-actions\.insp-pt-actions/);
  const css = read('public/css/map.css');
  assert.match(css, /\.insp-actions\.insp-pt-actions \{[^}]*flex-wrap: wrap/);
  assert.match(css, /\.insp-actions\.insp-pt-actions > \.btn \{[^}]*max-width: 100%/);
});

test('K3: dar ekranda alici satirinin etiketi ad sutununa iner (radyo sutunu genislemez)', () => {
  const css = read('public/css/map.css');
  const narrow = css.slice(css.indexOf('@media (max-width: 720px) {\n  .modal.zm-pt-modal'));
  const block = narrow.slice(0, narrow.indexOf('\n}\n'));
  assert.match(block, /\.zm-pt-opt \.zm-pt-tag \{[^}]*grid-column: 2/);
});

// ---------------------------------------------------------------- K-5: iki DRAFT_KEYS listesinde owner

test('K-5: taslaktaki owner masanin etkin halinde (countries-draft ve map.js listeleri)', () => {
  setWorld({ session: IL, countries: { 'TUR-2289': { code: 'TUR-2289', layerId: '', visibility: PUB, pending: { owner: 'SYR' } } } });
  const ov = store.rawCountry('TUR-2289');
  assert.ok(CD.draftOf(ov), 'yalniz owner tasiyan taslak bos sayilmaz');
  assert.equal(CD.countryView('TUR-2289').owner, 'SYR');
  assert.equal(MP.applyCountryDraft(ov).owner, 'SYR');
  assert.equal(MP.applyCountryDraft({ code: 'TUR-2289', owner: 'SYR', pending: { owner: null } }).owner, null, 'taslakta null geri verir');
});

// ---------------------------------------------------------------- K-4: sahibi silinmis il

test('K-4: ilin kayitli sahibi silinmis devlet ogesiyse il "sahipsiz" sayilir; gorunen ad bunu soyler', () => {
  setWorld({ session: IL, items: [...sampleItems(), STATE], countries: { ...NAMED, 'TUR-2289': { ...NAMED['TUR-2289'], owner: 'i_silindi01' } } });
  assert.equal(PT.ownersDeleted(['TUR-2289']), true);
  assert.equal(PT.ownerDisplayName('i_silindi01'), 'Hiçbir ülke (bölge silinmiş)');
  setWorld({ session: IL, items: [...sampleItems(), STATE], countries: { ...NAMED, 'TUR-2289': { ...NAMED['TUR-2289'], owner: STATE.id } } });
  assert.equal(PT.ownersDeleted(['TUR-2289']), false, 'oge var');
  assert.equal(PT.ownerDisplayName(STATE.id), 'Güney Cumhuriyeti');
  setWorld({ session: IL, countries: { ...NAMED } });
  assert.equal(PT.ownersDeleted(['TUR-2289']), false, 'ulke sahibi');
  assert.equal(PT.ownersDeleted([]), false);
});

test('K-4: veren olmayan (sahipsiz il) plan yalniz aliciyi ve ilin sahibini yazar; baslik "Hiçbir ülke" der', async () => {
  setWorld({ session: IL, countries: { ...NAMED, 'TUR-2289': { ...NAMED['TUR-2289'], owner: 'i_silindi01' } } });
  const b = await PT.buildProvincePlan(['TUR-2289'], 'country:TUR', { ok: true, area: 5.5e9, receiverGeom: sq(30, 36, 6), givers: [] });
  const steps = b.plan.steps;
  assert.ok(steps.some((s) => s.code === 'TUR' && (s.patch.geometry || (s.patch.pending && s.patch.pending.geometry))), 'alici siniri');
  const h = steps.filter((s) => s.code === 'TUR-2289');
  assert.ok(h.some((s) => s.patch.owner === null || (s.patch.pending && s.patch.pending.owner === null)), JSON.stringify(h));
  assert.equal(b.title, 'Hatay el değiştirdi: Hiçbir ülke → Türkiye');
  assert.equal(b.titleEn, 'Hatay changed hands: No country → Turkey');
});

test('K-4: illeri olan devlet silinmeden once uyarilir (iller listeli); vazgecince silinmez; ilsiz ogede olagan onay', async () => {
  setWorld({ session: IL, items: [...sampleItems(), STATE], countries: { ...NAMED, 'TUR-2289': { ...NAMED['TUR-2289'], owner: STATE.id } } });
  assert.equal(CS.stateDeletePrompt(store.view().itemsById.get('a1')), null, 'ilsiz oge');
  const p = CS.stateDeletePrompt(store.view().itemsById.get(STATE.id));
  assert.ok(p && typeof p.then === 'function');
  await wait();
  const box = modalBox();
  assert.ok(box, 'onay penceresi');
  const text = box.textContent;
  assert.match(text, /Güney Cumhuriyeti/);
  assert.match(text, /Hatay/);
  assert.match(text, /hiçbir ülkenin topraklarında kalmaz/);
  const cancel = box.querySelectorAll('button').find((b) => /Vazgeç/.test(b.textContent));
  assert.ok(cancel, 'Vazgec dugmesi');
  fire(cancel, 'click');
  assert.equal(await p, false);
  assert.equal(net.sent.filter((m) => m.kind === 'item:delete').length, 0, 'silme gitmedi');
  // olagan silme yolu (render.js deleteItemInteractive) bu kapidan gecer
  assert.match(read('public/js/countries-state.js'), /registerDeletePrompt\(stateDeletePrompt\)/);
});
