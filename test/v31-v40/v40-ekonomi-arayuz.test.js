// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v40 bolum 2'nin ekran yuzu: borc panosunda anapara ve
// yenilenen pay, "Borcunu odeyemiyor" uyarisi, kur kaymasinin nedeni (tahta, kadran, bildirim) ve Neden? notlari.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { country, SHOCKS, D, addM, M } from '../yardimcilar/v40-ekonomi-ortak.js';
import { econView } from '../../shared/econ-link.js';
import { parsePasted } from '../../shared/gov-import.js';

const L = await import('../../public/js/gov-loans.js');
const W = await import('../../public/js/gov-why.js');
const FX = await import('../../public/js/fx-panel.js');
const NOTE = await import('../../public/js/eco-notify.js');
const I = await import('../../public/js/io/gov-import-ui.js');
const txt = (n) => String(n.textContent).replace(/[  ]/g, ' ');
const board = (c) => L.debtBoard({ card: c.view().card, ev: c.view(), fx: c.s.settings.fx, gameDate: c.s.settings.gameDate, unit: '₺', cardCode: 'TRY' });

test('borc panosu: aylik faiz, odenecek anapara ve yenilenecek pay ayri yazar', () => {
  const c = country('middle');
  assert.match(txt(board(c)), /Aylık faiz ₺[^·]+· bu yıl yenilenecek ₺480 Mr \(kasadan düşmez\)/);
  assert.doesNotMatch(txt(board(c)), /ödenecek/);
  c.act('gov:loan', { id: 'TUR', action: 'record', loan: { cur: 'USD', amount: 1e9, rate: 5, due: addM(D, 3) } });
  assert.match(txt(board(c)), /bu yıl ödenecek anapara ₺40 Mr · bu yıl yenilenecek ₺480 Mr/);
});

test('uyari: eksi kasa 6 aylik geliri asinca "Borcunu ödeyemiyor"; borc uyarilarinda ilk sirada', () => {
  const c = country('middle');
  assert.equal(M.debtWarnings(c.view().calc).some((w) => w.key === 'default'), false);
  SHOCKS['kasa -100 ay'](c);
  const w = M.debtWarnings(c.view().calc)[0];
  assert.deepEqual([w.key, w.tone, w.group], ['default', 'bad', 'debt']);
  assert.match(w.text, /^Borcunu ödeyemiyor: eksi kasa 100 aylık gelir kadar$/);
});

test('kur: tahta satiri, kadran ve bildirim kaymanin nedenini soyler; sok ve kalibrasyon metni degismez', () => {
  const c = country('fragile');
  const before = NOTE.econSnapshot({ govs: c.s.govs, session: { settings: c.s.settings } }, { desk: true });
  c.skip(6);
  const fx = c.s.settings.fx;
  const row = FX.boardRows({ govs: c.s.govs }, fx).find((r) => r.code === 'TRY');
  assert.equal(row.drift, addM(D, 6));
  assert.ok(row.change < 0 && row.change > -3, 'son ayin kaymasi');
  const after = NOTE.econSnapshot({ govs: c.s.govs, session: { settings: c.s.settings } }, { desk: true });
  const text = NOTE.econEventStep(before, after, {}).fxText;
  assert.match(text, /^TRY kendiliğinden %\d+(,\d)? değer kaybetti/);
  const dial = M.headlineDials(c.view().card, { currency: '₺' }, {}, { fx: { code: 'TRY', perUsd: fx.rates.TRY.perUsd, was: fx.rates.TRY.was, drift: true, sym: '₺' } }).find((x) => x.key === 'fx');
  assert.match(dial.sub.text, /son ay, kendiliğinden/);
  c.act('fx:update', { shock: { code: 'TRY', pct: -20 } });
  const shocked = NOTE.econSnapshot({ govs: c.s.govs, session: { settings: c.s.settings } }, { desk: true });
  assert.match(NOTE.econEventStep(after, shocked, {}).fxText, /^TRY %20 değer kaybetti/);
});

test('bildirim: bag motoru sonradan yuklenince taban yenilenir (ilk tarih ilerlemesinde olmamis dusus yazilmaz)', () => {
  const c = country('middle');
  SHOCKS['nufus -%20'](c);
  const snap = () => NOTE.econSnapshot({ govs: c.s.govs, items: [], session: { settings: c.s.settings } }, { desk: true });
  const seen = [];
  M.setLinkView(null);
  M.onLinkSwap((apply) => { seen.push(snap().cards.get('TUR').gdp); apply(); seen.push(snap().cards.get('TUR').gdp); });
  M.setLinkView(econView);
  M.setLinkView(econView); // ayni motor: yeniden cagrilmaz
  M.onLinkSwap(null);
  M.setLinkView(null);
  assert.deepEqual(seen, [c.s.govs.TUR.econ.gdp, c.view().card.econ.gdp]);
});

test('Excel: karttaki is gucunu asan issiz alinmaz, oteki alanlar yazilir; dosya is gucunu de veriyorsa dosyanin siniri gecer', () => {
  const c = country('middle'); // is gucu 15 Mn
  const take = (text, mode = 'replace') => I.mergeImport(c.s.govs.TUR, parsePasted(text, { kind: 'politics' }).patch, mode, 'TUR');
  const a = take('Unemployed\t90000000\nInflation\t12');
  assert.deepEqual(a.limits, ['econ.unemployed']);
  assert.deepEqual([a.patch.econ.unemployed, a.patch.econ.inflation], [c.s.govs.TUR.econ.unemployed, 12]);
  const both = 'Labour force\t120000000\nUnemployed\t90000000';
  assert.deepEqual(take(both).limits, []);
  assert.deepEqual(take(both, 'fill').patch, {}, 'dolu alan korunur');
  c.act('gov:update', { id: 'TUR', patch: a.patch, import: true });
  assert.equal(c.s.govs.TUR.econ.inflation, 12);
});

test('Neden?: yeni dugumlerin adi var; faiz kaldiraci onizlemesi aylik neti bir anda oynatmaz', () => {
  for (const k of ['baseExpense', 'calc.renewThisYear', 'calc.dueThisYear', 'calc.overdraft', 'fx']) assert.notEqual(W.nodeName(k), k);
  assert.ok(W.affectsOf('fx').from.some((x) => x.key === 'econ.inflation'), 'kur enflasyondan etkilenir');
  assert.ok(W.affectsOf('baseExpense').to.some((x) => x.key === 'econ.gdpGrowth') && W.affectsOf('baseExpense').to.some((x) => x.key === 'welfare.socialServices'));
  const c = country('fragile');
  const card = { ...c.s.govs.TUR, id: 'TUR' };
  const up = econView({ ...card, econ: { ...card.econ, interestRate: 14 } }, c.ctx());
  const r = M.viewEffects(c.view(), up, '₺', { self: 'econ.interestRate' });
  assert.deepEqual(r.rows.slice(0, 2).map((x) => x.key).sort(), ['econ.gdpGrowth', 'econ.inflation']);
  assert.ok(Math.abs(up.money.monthly - c.view().money.monthly) < 0.01 * up.money.parts.inc);
});
