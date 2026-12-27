// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v46 2 "İşgal" ekran yani: il panelindeki kutu ve "İli aktar", ulke
// penceresindeki serit, aylik dokumun satirlari. Gercek moduller, sahte DOM ve soket.
import { createRequire } from 'node:module';
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { ctx, setWorld, store, map, ui } from '../yardimcilar/v25-komutanlik-ortak.js';
import { fire } from '../yardimcilar/v18-panel-sahte-dom.js';

const M = await import('../../public/js/gov-model.js');

const PUB = { mode: 'public', allowedProfiles: [], allowedGroups: [] };
const HATAY = 'TUR-2289';
let W;
let U;
before(async () => {
  globalThis.turf = createRequire(import.meta.url)('@turf/turf');
  const core = await import('../../public/js/countries-core.js');
  try { core.initCountries({ ...ctx(), ui, map }); } catch { /* L.canvas sahnede yok */ }
  W = await import('../../public/js/held-watch.js');
  U = await import('../../public/js/held-ui.js');
});

const card = (id, more = {}) => ({ id, currency: 'TRY', econ: { gdp: 1200 }, baseIncome: 1e9, model: { v: 1, on: true, price: 1, anc: { up: 1, army: 0, gdp: 1200 } }, ...more });
const unit = { id: 'i_tumen0001', type: 'marker', layerId: 'l1', title: '4. Tümen', geometry: { type: 'Point', coordinates: [36.2, 36.3] }, factionId: 'f_guney', visibility: PUB, createdAt: 1, updatedAt: 1 };
const ROW = { code: HATAY, owner: 'TUR', holder: 'SYR', party: 'f_guney', units: [unit.id], share: 0.02, lost: true, gain: ['SYR'] };
// Kriz Masasinin listesi sunucudan gelir
async function desk(rows) {
  setWorld({ items: [unit] });
  store.raw.govs = { TUR: card('TUR'), SYR: card('SYR') };
  store.raw.factions = [{ id: 'f_guney', name: 'Güney' }];
  store.raw.relations = { 'f_guney|f_kuzey': 'hostile' };
  globalThis.fetch = async (url) => ({ ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => (String(url).includes('gov-held') ? { held: rows } : {}), text: async () => JSON.stringify(String(url).includes('gov-held') ? { held: rows } : {}) });
  await W.flushHeld();
}

test('il paneli: kim tutuyor, kac para, "İli aktar" hazir aliciyla acilir; tutan ulkesizse dugme yok; sahibi gormuyorsa kayip islenmez', async () => {
  await desk([ROW]);
  const asked = [];
  const box = U.provinceHeldBox(HATAY, { give: (x) => asked.push(x) });
  assert.match(box.textContent, /İşgal altında/);
  assert.match(box.textContent, /4\. Tümen/);
  assert.match(box.textContent, /ayda 20.Mn.TRY vergi alamıyor/);
  assert.match(box.textContent, /Sınır değişmedi/);
  const btn = box.querySelector('button');
  assert.match(btn.textContent, /^İli aktar → /);
  fire(btn, 'click');
  assert.deepEqual(asked, [{ province: HATAY, to: 'SYR' }]);
  assert.equal(U.provinceHeldBox(HATAY).querySelector('button'), null, 'aktarma kapaliyken (eski sinir tabani) dugme yok');
  assert.equal(U.provinceHeldBox('TUR-3016'), null);
  await desk([{ ...ROW, holder: '', gain: [], lost: false }]);
  const other = U.provinceHeldBox(HATAY, { give: () => {} });
  assert.match(other.textContent, /Güney burada daha güçlü/);
  assert.match(other.textContent, /görmüyor: kaybı işlenmiyor/);
  assert.equal(other.querySelector('button'), null);
  await desk([]);
  assert.equal(U.provinceHeldBox(HATAY), null);
});

test('ulke penceresi: elinden cikan ve tuttugu iller; delegede kendi kopyasindan; cip haritaya gider', async () => {
  await desk([ROW, { ...ROW, code: 'TUR-3016' }, { ...ROW, code: 'TUR-3018', lost: false, gain: [] }]);
  const shown = [];
  const strip = (owner, o = {}) => U.heldStrip({ owner, card: store.raw.govs[owner], desk: true, onShow: (c) => shown.push(c), ...o });
  assert.match(strip('TUR').textContent, /2 il işgal altında/);
  assert.match(strip('TUR').textContent, /görmediği birlikler .*TUR-3018.*kayıp işlenmiyor/);
  fire(strip('TUR').querySelector('.siege-chip'), 'click');
  assert.deepEqual(shown, [HATAY]);
  assert.match(strip('SYR').textContent, /2 ili elinde tutuyor/);
  assert.equal(strip('GRC', { card: null }), null);
  const mine = U.heldStrip({ owner: 'TUR', desk: false, card: { held: { lost: [HATAY], held: [], gain: 0 } }, onShow: () => {} });
  assert.match(mine.textContent, /1 il işgal altında/);
});

test('aylik dokum: isgal kalemi sayilariyla iki satir; toplam degismez; il listesi bilinmiyorsa tek satir', () => {
  const ev = { money: { monthly: 40, parts: { inc: 100, exp: 50, occ: -10 } } };
  U.withHeld(ev, { land: { n: 4, held: 2, gain: 5, lost: 0.15 } }, null);
  const { plus, minus } = M.netParts(ev.money.parts);
  assert.deepEqual(plus.map((p) => [p.label, p.value]), [['Gelir', 100], ['Elde tutulan 2 il', 5]]);
  assert.deepEqual(minus.map((p) => [p.label, p.value]), [['İşgal altındaki 4 il', -15], ['Gider', -50]]);
  assert.equal([...plus, ...minus].reduce((n, p) => n + p.value, 0), 40);
  assert.deepEqual(M.netParts({ inc: 5, occ: -1 }).minus.map((p) => p.label), ['İşgal altındaki iller']);
  const plain = { money: { monthly: 1, parts: { inc: 1 } } };
  assert.equal('land' in U.withHeld(plain, null, { held: { lost: [], held: [], gain: 0 } }).money.parts, false);
});
