// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v46 capraz inceleme r1: bastan sona kullanirken bulunan celiski ve
// eksik gecisler. Delege isgali, el degistiren ili, yeni ulkeyi, kasasindan cikan tutari ve borcunu odeyemez oldugunu bildirimden okur; payin borcu
// dogan ulkeninkiyle ayni yazar; "artışa geçti" haberi toprak ve borctan dogmaz. Gercek moduller, sahte DOM ve soket.
import { createRequire } from 'node:module';
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { ctx, setWorld, store, map, net, wait, ui } from '../yardimcilar/v25-komutanlik-ortak.js';

const NOTE = await import('../../public/js/eco-notify.js');
const WORLD = await import('../../public/js/world-panel.js');
const M = await import('../../public/js/gov-model.js');
const S = await import('../../shared/gov-share.js');
const { econView } = await import('../../shared/econ-link.js');
const { worldInputs } = await import('../../shared/world-inputs.js');
const PUB = { mode: 'public', allowedProfiles: [], allowedGroups: [] };
const IDLIB = 'SYR-140';
let LAND;
let HELD;
let HUI;
before(async () => {
  globalThis.turf = createRequire(import.meta.url)('@turf/turf');
  const core = await import('../../public/js/countries-core.js');
  try { core.initCountries({ ...ctx(), ui, map }); } catch { /* L.canvas sahnede yok */ }
  LAND = await import('../../public/js/land-news.js');
  HELD = await import('../../public/js/held-watch.js');
  HUI = await import('../../public/js/held-ui.js');
});

const names = { SYR: 'Suriye', TUR: 'Türkiye', IRQ: 'Irak' };
const nameOf = (id) => names[id] || id;
const card = (more = {}) => ({ updatedAt: 1, currency: 'TRY', econ: { gdp: 1e12, budget: 1e10 }, ...more });
const state = (more = {}) => ({ session: { settings: { gameDate: '2026-01-15' } }, countries: {}, items: [], govs: { SYR: card() }, ...more });

test('toprak farki: isgal, biten isgal, el degistiren il, geri donen il ve haritada kurulan ulke; degisiklik yoksa null', () => {
  const snap = (s) => NOTE.landSnapshot(s);
  const a = snap(state());
  assert.equal(NOTE.landDiff(a, snap(state())), null);
  assert.equal(NOTE.landDiff(null, a), null);
  const lost = snap(state({ govs: { SYR: card({ held: { lost: [IDLIB], held: [], gain: 0 } }) } }));
  assert.deepEqual(NOTE.landDiff(a, lost), { born: [], moved: [], lost: [[IDLIB, 'SYR']], held: [], freed: [] });
  assert.deepEqual(NOTE.landDiff(lost, a).freed, [[IDLIB, 'SYR']]);
  const given = snap(state({ countries: { [IDLIB]: { owner: 'TUR' }, SYR: { name: 'x' } } }));
  assert.deepEqual(NOTE.landDiff(lost, given), { born: [], moved: [[IDLIB, 'TUR']], lost: [], held: [], freed: [] }, 'el degistiren ilde ayrica "işgal bitti" yazmaz');
  assert.deepEqual(NOTE.landDiff(given, a).moved, [[IDLIB, 'SYR']], 'sifirlanan il ulkesine doner');
  const st = { id: 'i_yeni000001', type: 'polygon', kind: 'state', title: 'Güney' };
  assert.deepEqual(NOTE.landDiff(a, snap(state({ items: [st], govs: { SYR: card(), [st.id]: { currency: 'TRY' } } }))).born, [st.id]);
  assert.equal(NOTE.landDiff(a, snap(state({ items: [st] }))), null, 'karti olmayan (yayinlanmamis) alan haber degil');
  const text = LAND.landLines({ lost: [[IDLIB, 'SYR']], held: [['IRQ-3063', 'TUR']], freed: [], moved: [] }).map((x) => x.text).join(' | ');
  assert.match(text, /işgal altında: .* buradan vergi alamıyor \| .* birlikleri elinde tutuyor: /);
});

test('delege: tarih ilerlemeden kasadan cikan ve giren tutar yazilir; masada, kucuk farkta ve tarih ilerleyince yazilmaz', () => {
  const snap = (budget, gameDate = '2026-01-15', o = {}) => NOTE.econSnapshot(state({ session: { settings: { gameDate } }, govs: { SYR: card({ econ: { gdp: 1e12, budget } }) } }), o);
  const step = (a, b, o = {}) => NOTE.econEventStep(a, b, { nameOf, ...o });
  const out = step(snap(1e10), snap(7e9));
  assert.match(out.cashText, /^Suriye kasasından .*3.*çıktı$/);
  assert.deepEqual(out.lines.map((l) => l.owner), ['SYR']);
  assert.match(step(snap(7e9), snap(1e10)).cashText, /^Suriye kasasına .* girdi$/);
  assert.equal(step(snap(1e10), snap(1e10 + 1e6)).cashText, '');
  assert.equal(step(snap(1e10), snap(7e9, '2026-02-15')).cashText, '');
  assert.equal(step(snap(1e10, undefined, { desk: true }), snap(7e9, undefined, { desk: true }), { desk: true }).cashText, '');
});

test('tarih ozeti: borcunu odeyemez olan ve kasasi tukenen ulke once ve adiyla yazilir', () => {
  const snap = (date, b, unpaid) => NOTE.econSnapshot({ session: { settings: { gameDate: date } }, govs: { IRQ: card(), LBN: card({ econ: { budget: b === 1 ? 5 : 9e9 } }), TUR: card(), SYR: card({ econ: { budget: b }, ...(unpaid ? { calc: { unpaid: 7 } } : {}) }) } }, { desk: true });
  const spent = NOTE.econEventStep(snap('2026-01-15', 1, false), snap('2026-02-15', -5e9, false), { desk: true, nameOf });
  assert.match(spent.dateText, /2026: Suriye kasası tükendi/);
  const broke = NOTE.econEventStep(snap('2026-01-15', -1e9, false), snap('2026-02-15', -5e9, true), { desk: true, nameOf });
  assert.match(broke.dateText, /2026: Suriye artık dış borcunu ödeyemiyor/);
  const back = NOTE.econEventStep(snap('2026-01-15', -5e9, true), snap('2026-02-15', -1e9, false), { desk: true, nameOf });
  assert.match(back.dateText, /Suriye dış borcunu yeniden ödüyor/);
});

test('dunya haberi: tarih ilerlemeden kasa yonu haber degil; haritada kurulan ulke haberdir', () => {
  const row = (owner, budget, dir) => ({ owner, name: nameOf(owner), stability: '', budget, budgetDir: dir });
  const base = WORLD.worldNewsStep(null, [row('TUR', 100, 'down')]).base;
  assert.deepEqual(WORLD.worldNewsStep(base, [row('TUR', 120, 'down')], { sameDay: true }).lines, [], 'toprakla gelen kasa "artışa geçti" yazmaz');
  assert.match(WORLD.worldNewsStep(base, [row('TUR', 120, 'down')]).lines[0].text, /artışa geçti/);
  const born = WORLD.worldNewsStep(base, [row('TUR', 100, 'down'), row('i_yeni000001', 5, null)], { sameDay: true });
  assert.deepEqual(born.lines.map((l) => [l.owner, l.kind]), [['i_yeni000001', 'born']]);
  assert.deepEqual(WORLD.worldNewsStep(null, [row('i_yeni000001', 5, null)]).lines, [], 'acilista haber yok');
});

test('toprak paylasiminin borcu: onizleme ic borcu ve dovizli kalemleri birlikte sayar, dogan ulkenin toplam borcuyla ayni', () => {
  const fx = { rates: { TRY: { perUsd: 40, at: '2026-01-15' } } };
  const A = { id: 'IRQ', currency: 'TRY', econ: { gdp: 1e12, population: 4e7, budget: 1e10, debt: 2e11 }, loans: [{ k: 'a1', cur: 'USD', amount: 2e9, rate: 5 }], baseIncome: 2e10, baseExpense: 2e10 };
  const s = { session: {}, settings: { fx, gameDate: '2026-01-15' }, items: [], countries: {}, factions: [], govs: { IRQ: A } };
  const plan = S.sharePlan(s, { n: 1, from: 'IRQ', into: 'i_yeni000001', share: 0.25, money: 0.25, born: true, items: [] });
  const born = { ...plan.govs.i_yeni000001, id: 'i_yeni000001' };
  const after = { ...s, govs: plan.govs };
  const total = econView(born, { fx, gameDate: '2026-01-15', world: worldInputs(after).of(born.id) }).calc.totalDebt;
  assert.ok(Math.abs(plan.owed - total) < 1e-3 * total, `${plan.owed} / ${total}`);
  assert.ok(plan.owed > plan.moved.debt * 1.2, 'dovizli kalem de icinde');
});

test('baska ulkenin yuvarlak gelen kasasi "~" ile yazilir, kendininki ve masaninki yazilmaz', () => {
  const c = { econ: { budget: 96e9 } };
  const rough = (card, o) => !!M.headlineDials(card, M.summaryOf(card, o)).find((d) => d.key === 'budget').rough;
  assert.deepEqual([rough(c), rough({ ...c, updatedAt: 5 }), rough(c, { desk: true })], [true, false, false]);
  const row = (more, o) => WORLD.worldRow({ owner: 'SYR', raw: { ...c, ...more }, card: c }, { nameOf, ...o }).budgetText;
  assert.match(row({}, { delegateEye: true }), /^~/);
  assert.doesNotMatch(row({ updatedAt: 5 }, { delegateEye: true }), /~/);
  assert.doesNotMatch(row({}, { desk: true }), /~/);
});

test('il paneli: aktarma taslakta bekliyorsa "İli aktar" dugmesi yeniden cikmaz, yayini soyler', async () => {
  const anc = { v: 1, on: true, price: 1, anc: { up: 1, army: 0, gdp: 1200 } };
  setWorld({ items: [] });
  store.raw.govs = { TUR: card({ id: 'TUR', baseIncome: 1e9, model: anc }), SYR: card({ id: 'SYR', baseIncome: 1e9, model: anc }) };
  store.raw.factions = [{ id: 'f_t', name: 'T' }];
  store.raw.relations = { 'f_s|f_t': 'hostile' };
  const held = [{ code: IDLIB, owner: 'SYR', holder: 'TUR', party: 'f_t', units: [], share: 0.02, lost: true, gain: ['TUR'] }];
  globalThis.fetch = async () => ({ ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ({ held }), text: async () => JSON.stringify({ held }) });
  await HELD.flushHeld();
  const give = () => {};
  assert.ok(HUI.provinceHeldBox(IDLIB, { give }).querySelector('button'));
  store.raw.countries = { ...store.raw.countries, [IDLIB]: { code: IDLIB, visibility: PUB, pending: { owner: 'TUR' } } };
  const box = HUI.provinceHeldBox(IDLIB, { give });
  assert.equal(box.querySelector('button'), null);
  assert.match(box.textContent, /aktarma hazır: yayınlayınca işgal biter/);
});

test('ulkesi henuz kurulmamis taraf: ad haritadaki ulkeyi bulur; kurulunca normal yol', async () => {
  const PC = await import('../../public/js/panels/party-country.js');
  assert.equal(typeof PC.plannedCountry, 'function');
  assert.equal(PC.plannedCountry(''), '');
  assert.equal(PC.plannedCountry('Boyle bir ulke yok'), '');
});
void net; void wait;
