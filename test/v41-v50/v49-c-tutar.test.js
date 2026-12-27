// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi), butun sayilar oyun verisidir. Aylik taban gelir ve gider bugunku tutarla yazilir,
// "Bağlı ekonomiyi kapat" tutarlari bugunun fiyatinda birakir, Excel'den gelen gelir ve gider (docs/denetim/v49-2026-12-19/kol-c.md E-1, E-3).
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { fire } from '../yardimcilar/v18-panel-sahte-dom.js';
import { field, modalBox, modalRoot, net, store, wait } from '../yardimcilar/v25-komutanlik-ortak.js';
import { scene } from '../yardimcilar/v46-toprak-ortak.js';
import { buildFullState } from '../../server/realtime.js';
import { filterStateFor } from '../../shared/visibility.js';
import { amountPresets, baseToday } from '../../shared/economy.js';
import { presetValues } from '../../shared/gov-units.js';
import { parseAmount, parsePasted } from '../../shared/gov-import.js';
import * as CU from '../../shared/currencies.js';

const GD = await import('../../public/js/gov-dialog.js');
const UI = await import('../../public/js/io/gov-import-ui.js');
GD.setGovNames({ nameOf: (c) => c, choices: () => [] });
const near = (a, b, e = 1e-9, m = '') => assert.ok(Math.abs(a - b) <= Math.abs(b) * e, `${m} ${a} ~ ${b}`);
const date = (c, gameDate) => c.act('session:update', { patch: { settings: { gameDate } } });
const parts = (c, id = 'TUR') => c.view(id).money.parts;

let c = null;
const sync = () => { const st = buildFullState(c.s); store.setState({ ...filterStateFor(st, c.admin), profiles: st.profiles }); };
const inDialog = (f) => field(modalBox(), f);
const click = (n) => { assert.ok(n, 'dugum yok'); fire(n, 'click', {}); };
const sp = (v) => String(v).replace(/[  ]/g, ' ');
async function write(part, text) {
  click(inDialog(`gov.edit.${part}`));
  const n = inDialog(`gov.${part}`);
  n.value = text ?? n.value;
  fire(n, 'input');
  fire(n, 'keydown', { key: 'Enter' });
  await wait(30);
}
beforeEach(async () => {
  GD.closeGovDialog();
  await wait(5);
  modalRoot.replaceChildren();
  await GD.govDialogReady();
  c = null;
  store.reset();
  net.sent.length = 0;
  net.answer = (kind, data) => { try { const r = c.act(kind, data); sync(); return r.data || {}; } catch (e) { return { error: e.message, errorEn: e.messageEn || e.message }; } };
});

test('E-1: kutu Durum ekranindaki geliri gosterir; yazilan bugunku tutardir; ayni yaziyi yeniden yazmak kaydirmaz', async () => {
  c = scene({ countries: ['TUR', 'SYR'], fill: true });
  c.act('gov:crisis', { start: [{ kind: 'currency', size: 2, targets: ['TUR'] }] });
  c.act('gov:update', { id: 'TUR', set: { 'policy.tax': 1 } });
  date(c, '2028-01-01');
  sync();
  store.setConnected(true);
  GD.openGovDialog('TUR', { tab: 'econ' });
  for (const [part, k] of [['baseIncome', 'inc'], ['baseExpense', 'exp']]) {
    const was = parts(c)[k];
    assert.ok(was > 1.3 * c.s.govs.TUR[part], 'iki yil gecti');
    const shown = sp(inDialog(`gov.val.${part}`).textContent);
    assert.ok(shown.includes((was / 1e12).toFixed(1).replace('.', ',')), `${shown} ${was}`);
    const raw = JSON.stringify(c.s.govs.TUR[part]);
    for (let i = 0; i < 3; i++) await write(part); // kutuyu ac, ayni yaziyla Enter
    assert.equal(JSON.stringify(c.s.govs.TUR[part]), raw, 'ac-kaydet-ac kaydirmaz');
    await write(part, '3 tn');
    near(parts(c)[k], 3e12, 1e-11, part);
    const kept = c.s.govs.TUR[part];
    for (let i = 0; i < 3; i++) await write(part, '3 tn');
    assert.equal(c.s.govs.TUR[part], kept);
    click(inDialog(`gov.step.${part}.up`));
    await wait(750);
    assert.ok(parts(c)[k] > 3e12 && parts(c)[k] < 3.4e12, `adim bugunku tutardan ${parts(c)[k]}`);
  }
});

test('E-1: bos alanin hazir tutari ve yazisi da bugunku tutardir; para ve tesis hazirlari bugunku gelirden', async () => {
  c = scene({ countries: ['TUR', 'SYR'], fill: true });
  date(c, '2028-01-01');
  c.act('gov:update', { id: 'TUR', set: { baseExpense: null } });
  sync();
  store.setConnected(true);
  GD.openGovDialog('TUR', { tab: 'econ' });
  await write('baseExpense', '4 tn');
  near(parts(c).exp, 4e12, 1e-11);
  const g = c.s.govs.TUR;
  near(baseToday(g, 'baseExpense'), parts(c).exp, 1e-6);
  const { budget: _b, ...econ } = g.econ; // eslint-disable-line no-unused-vars
  near(presetValues('econ.budget', { ...g, econ }).values[0] / presetValues('econ.budget', { ...g, econ, model: undefined }).values[0], parts(c).exp / g.baseExpense, 0.1, 'kasa hazirlari');
  const { gdp: _g, ...poor } = g.econ; // eslint-disable-line no-unused-vars
  near(amountPresets({ ...g, econ: poor }, 'mine').large, 0.3 * g.baseIncome * g.model.price, 0.01);
});

test('E-1: kapatinca hicbir tutar sicramaz: gelir, gider, ucret ve dis ticaret GSYIH ile ayni fiyatta; bag paylari kalkar; geri al aynen', () => {
  c = scene({ countries: ['TUR', 'SYR', 'DEU', 'LBN'], fill: true });
  for (const id of ['TUR', 'SYR', 'DEU', 'LBN']) {
    c.act('gov:update', { id, set: { 'econ.interestRate': (c.s.govs[id].econ.interestRate || 0) + 5 } });
    const day0 = JSON.stringify(c.s.govs[id]);
    c.act('gov:model', { id, action: 'off' });
    const flat = JSON.parse(day0);
    for (const k of ['baseIncome', 'baseExpense']) assert.equal(c.s.govs[id][k], flat[k], 'ilk gun kapatmak hicbir sey oynatmaz');
    assert.deepEqual(c.s.govs[id].econ, flat.econ);
    c.undo();
    assert.equal(JSON.stringify(c.s.govs[id]), day0);
  }
  date(c, '2028-01-01');
  for (const id of ['TUR', 'SYR', 'DEU', 'LBN']) {
    const [v, was] = [c.view(id), JSON.stringify(c.s.govs[id])];
    const { price } = c.s.govs[id].model;
    const base = { ...c.s.govs[id].econ };
    c.act('gov:model', { id, action: 'off' });
    const now = c.view(id);
    assert.equal(now.card.econ.gdp, base.gdp);
    for (const k of ['inc', 'exp']) near(now.money.parts[k], v.money.parts[k], 0.08, `${id} ${k} (yalniz bag paylari kalkar)`);
    if (base.avgWage) near(now.card.econ.avgWage, v.card.econ.avgWage, 0.05, `${id} ucret`);
    if (base.exports) near(now.card.econ.exports / now.card.econ.gdp, base.exports * (price / price) * (v.money.parts.inc / JSON.parse(was).baseIncome) / base.gdp, 0.08, `${id} ihracat`);
    assert.equal(now.card.econ.inflation, base.inflation, 'bag payi kalkti');
    // yeniden acinca ayni yerden
    c.act('gov:model', { id, action: 'on' });
    near(c.view(id).money.parts.inc, v.money.parts.inc, 0.08);
    c.undo(); c.undo();
    assert.equal(JSON.stringify(c.s.govs[id]), was);
  }
});

test('E-3: tutar yazimlari: Mr, Mn, Bn, uslu, sonda simge, parantezli eksi; iki dilde farkli olan B okunmaz', () => {
  const m = (s, type = 'money', key = 'gdp') => { const r = parseAmount(s, type, key); return r && [r.value, r.currency || '']; };
  for (const [s, v, cur = ''] of [['300 Mr', 3e11], ['300 MR.', 3e11], ['₺2,5 Mr', 2.5e9, '₺'], ['2,5 mr TL', 2.5e9, 'TL'], ['2,5 Mn', 2.5e6], ['2.5 mln', 2.5e6], ['2,5 Bn', 2.5e9], ['2.5bn', 2.5e9],
    ['1,5 trilyon', 1.5e12], ['5 MİLYAR', 5e9], ['3 mlr', 3e9], ['1,25E+12', 1.25e12], ['1.25E+12', 1.25e12], ['2E+12', 2e12], ['1,250E+12', 1.25e12], ['12,5 milyar $', 1.25e10, '$'], ['12.5 bn €', 1.25e10, '€'],
    ['12.5 € bn', 1.25e10, '€'], ['300 ₺', 300, '₺'], ['$12.5 billion', 1.25e10, '$'], ['(250.000.000)', -2.5e8], ['($250 million)', -2.5e8, '$'], ['$(250)', -250, '$']]) assert.deepEqual(m(s), [v, cur], s);
  assert.deepEqual(m('(5%)', 'percent'), [-5, '']);
  assert.deepEqual(m('(%5)', 'percent'), [-5, '']);
  assert.deepEqual(m('8,53E+07', 'count'), [85300000, '']);
  assert.deepEqual(m('300 Mr / ay', 'money', 'baseIncome'), [3e11, '']);
  for (const s of ['2,5 B', '1.5B', '$5 €', '5 $ 6', '-(5)', '12 (tahmini)', '8-12 Mr']) assert.equal(m(s), null, s);
  assert.equal(m('(2024)', 'count'), null);
});

test('E-3: "Aylık taban gelir / gider" iki dilde yerine gider; baglı ekonomide dosyadaki bugunku tutardir', () => {
  for (const [a, b] of [['Aylık taban gelir', 'Aylık taban gider'], ['Monthly base income (taxes etc.)', 'Monthly base expenses (salaries etc.)'], ['Aylık taban gelir (vergi vb.)', 'Monthly base spending']]) {
    const r = parsePasted(`Para birimi\tTL\nNüfus\t12,5 milyon\nGSYİH\t1,25E+12\n${a}\t300 Mr\n${b}\t₺280 Mr\nEnflasyon\t%45`, { currencies: CU });
    assert.deepEqual([r.patch.baseIncome, r.patch.baseExpense, r.patch.econ.gdp, r.patch.econ.population, r.patch.extra], [3e11, 2.8e11, 1.25e12, 12500000, undefined]);
    assert.equal(r.counts.fields, 5);
    assert.deepEqual(r.warnings, []);
  }
  const odd = parsePasted('GSYİH\t₺5 Mr\nAylık taban gelir\tçok\nAylık taban gider\t12 kron', {});
  assert.deepEqual([odd.patch.baseIncome, odd.patch.baseExpense, odd.patch.extra.econ.length], [undefined, undefined, 2], 'okunamayan komitenin kendi satiri olur');
  c = scene({ countries: ['TUR', 'SYR'], fill: true });
  date(c, '2028-01-01');
  const r = parsePasted('GSYİH\t100 Tn\nAylık taban gelir\t3 Tn\nAylık taban gider\t2,5 Tn', { currencies: CU });
  for (let i = 0; i < 3; i++) { // ayni dosya iki kez daha: kaymaz
    const card = c.s.govs.TUR;
    const merged = UI.mergeImport(card, r.patch, 'replace', 'TUR');
    assert.deepEqual(merged.fields.slice(0, 2), ['baseIncome', 'baseExpense']);
    c.act('gov:update', { id: 'TUR', patch: merged.patch, import: true, imported: merged.fields });
    near(parts(c).inc, 3e12, 1e-9);
    near(parts(c).exp, 2.5e12, 1e-9);
  }
  near(c.s.govs.TUR.baseExpense / c.s.govs.TUR.model.anc.exp, 1, 1e-9, 'dosyanin gideri kesinti sayilmaz');
});

test('E-3: okunamayan metin dolu sayinin ustune yazmaz; onizleme bunu soyler; bos alanda metin eskisi gibi alinir', async () => {
  c = scene({ countries: ['TUR', 'SYR'], fill: true });
  const { gdp } = c.s.govs.TUR.econ;
  const r = parsePasted('Para birimi\tTRY\nGSYİH\tçok yüksek\nEnflasyon\t%45\nİhracat\t12 kron\nBakmakla yükümlü olunan\tbelli değil', { currencies: CU });
  const merged = UI.mergeImport(c.s.govs.TUR, r.patch, 'replace', 'TUR');
  assert.deepEqual([merged.card.econ.gdp, merged.card.econ.inflation, merged.card.econ.exports], [gdp, 45, c.s.govs.TUR.econ.exports]);
  assert.deepEqual(merged.kept.filter((k) => k !== 'econ.dependents'), ['econ.gdp', 'econ.exports']);
  assert.ok(!merged.fields.includes('econ.gdp'));
  assert.equal(UI.mergeImport({ id: 'TUR', econ: { inflation: 3 } }, r.patch, 'replace', 'TUR').card.econ.gdp, 'çok yüksek');
  sync();
  store.setConnected(true);
  UI.openGovImport('TUR', { name: 'Türkiye' });
  await wait(20);
  const D = modalBox();
  const area = D.querySelector('textarea');
  area.value = 'GSYİH\tçok yüksek\nEnflasyon\t%45\nAylık taban gelir\t3 Tn';
  fire(area, 'input');
  click([...D.querySelectorAll('button')].find((b) => /Önizle/.test(b.textContent)));
  await wait(20);
  const text = sp(D.textContent);
  assert.match(text, /karttaki değer kalır/);
  assert.doesNotMatch(text, /metin olarak alındı/i);
  assert.match(text, /Aylık taban gelir/);
  assert.match(text, /3\.000\.000\.000\.000/);
});
