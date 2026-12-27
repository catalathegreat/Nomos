// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v46 Y8, Y9, O12-O16 ve ekonomi denetiminin kucuk bulgulari: buyuk olayin
// buyuk sonucu. Yikim uretimi o gun kucultur, odeyemeyen ulke dis borcunu oteler ve parasi kayar, borc orani yatirimciyi kacirir, dusuk faizin kazanci
// soner, cokmus ulkenin goc ve dunya talebi oteki ulkelere ulasir. Butun rakamlar komitenin kurgusudur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays, addM, army, country, D, facility, KINDS, legacy, lose, LV, M, read, scene, shake, write } from '../yardimcilar/v41-ortak.js';
import { createHistory, captureHistory } from '../../server/undo.js';
import { buildFullState, captureState } from '../../server/realtime.js';
import { applyOp } from '../../server/ops.js';
import { loadCountryNames } from '../../server/country-names.js';
import { filterStateFor } from '../../shared/visibility.js';
import { PUBLIC_VIEWER } from '../../shared/public-viewer.js';
import { upOpen, whySum, whyValue, DEFAULT, OFF_MAX } from '../../shared/econ-link.js';
import { FILL_CASH } from '../../shared/gov-real.js';
import { GOV_FIELDS } from '../../shared/gov.js';
import { driftRates, normalizeFx, ownsCurrency } from '../../shared/fx.js';
import { previewCrises } from '../../shared/crises-plan.js';
import { neighboursOf } from '../../shared/neighbours.js';

loadCountryNames();
const copy = (x) => JSON.parse(JSON.stringify(x));
const near = (a, b, e = 1e-9, note = '') => assert.ok(Math.abs(a - b) <= Math.abs(b) * e + 1e-9, `${note} ${a} ~ ${b}`);
const gov = (c, id = 'TUR') => c.s.govs[id];
const econ = (c, id = 'TUR') => c.view(id).card.econ;
const lv = (c, k, id = 'TUR') => { const [s, f] = k.split('.'); return LV.indexOf(c.view(id).card[s][f]); };
const part = (c, field, link, id = 'TUR') => { const r = c.view(id).why[field]; return r ? r.links.filter((l) => l.id === link).reduce((n, l) => n + l.v, 0) : 0; };
const real = (ids, extra = { fill: true }, date = '2026-01-01') => { const c = scene(date); c.act('gov:setup', { list: ids.map((id) => ({ id, kind: 'real', ...extra })) }); return c; };
const daily = (c, to) => { for (let d = c.s.settings.gameDate; d < to;) { d = addDays(d, 1); c.setDate(d); } };
const ALL = ['landTransport', 'rail', 'portAccess', 'energyProduction', 'energyDistribution', 'water', 'communications', 'mining', 'manufacturing', 'agriculture'];
const ruined = Object.fromEntries(ALL.map((k) => [k, 'none']));
const clean = (g) => { const { updatedAt: _u, ...x } = copy(g); return x; }; // eslint-disable-line no-unused-vars
// Masanin islemleri gercek gecmisle
function desk(c) {
  const history = createHistory();
  let clock = 1e6;
  return (kind, payload = {}) => {
    const before = captureHistory(c.s, captureState(c.s));
    const op = { kind, ...payload };
    const res = applyOp(c.s, c.admin, op, kind.startsWith('history:') ? { history: history.forTab(c.s, c.admin, 'sekme_masa1_0000001') } : {});
    history.record(c.s, { profile: c.admin, tab: 'sekme_masa1_0000001', op, res, before, now: (clock += 5000) });
    return res;
  };
}
// Eksi kasali ve dolar borclu ulke (months: kac aylik gelir kadar)
function broke(kind = 'middle', { lender = '', months = 12, date = D } = {}) {
  const c = country(kind, { date });
  if (lender) country('rich', { c, id: lender, cur: 'EUR', perUsd: 0.9 });
  c.act('gov:loan', { id: 'TUR', action: 'record', loan: { cur: 'USD', amount: 4e9, rate: 6, due: addM(date, 8), ...(lender ? { lender } : {}) } });
  c.put('econ', { budget: -months * gov(c).baseIncome });
  c.top({ baseExpense: gov(c).baseExpense * 1.3 });
  return c;
}

// ---------------------------------------------------------------- Y8

test('Y8: yikim uretimi o gun kucultur (basamak basina %1,5, en cok %40), issizlik artar, gelir ve ihracat iner; derece donunce aynen geri gelir', () => {
  for (const kind of KINDS) {
    const c = country(kind);
    const first = { ...gov(c).welfare };
    const a = read(c);
    c.put('welfare', { rail: LV[LV.indexOf(first.rail) - 1] });
    near(read(c).gdp / a.gdp, 0.985, 1e-9, kind);
    c.put('welfare', ruined);
    const b = read(c);
    const steps = ALL.reduce((n, k) => n + Math.max(0, LV.indexOf(first[k])), 0);
    near(b.gdp / a.gdp, 1 - Math.min(40, steps * 1.5) / 100, 1e-9, kind);
    assert.ok(b.un > a.un + 4 && b.inc < a.inc * 0.85 && b.exports < a.exports * 0.7, `${kind}: issizlik ${a.un} -> ${b.un}, ihracat ${b.exports / a.exports}`);
    const row = c.view().why['econ.gdp'];
    assert.ok(row.links.some((l) => l.id === 'B82' && l.v < 0));
    near(whySum(row), whyValue(row), 1e-9);
    c.put('welfare', first);
    near(read(c).gdp, a.gdp, 1e-9, 'geri gelir');
  }
});

test('Y8: "Yeni denge" yikimi tabana yazar, aylik net ve GSYIH ayni kalir; yikim tek geri al', () => {
  const c = country('middle');
  const act = desk(c);
  const was = clean(gov(c));
  act('gov:update', { id: 'TUR', patch: { welfare: { ...gov(c).welfare, ...ruined } } });
  act('history:undo');
  assert.deepEqual([clean(gov(c)).econ, clean(gov(c)).welfare, read(c).gdp], [was.econ, was.welfare, was.econ.gdp]);
  c.put('welfare', ruined);
  const [g0, n0] = [econ(c).gdp, c.view().money.monthly];
  c.act('gov:model', { id: 'TUR', action: 'rebase' });
  near(econ(c).gdp, g0, 1e-9);
  near(c.view().money.monthly, n0, 1e-6);
  assert.equal(part(c, 'econ.gdp', 'B82'), 0);
});

test('eski kart: yeni sonuclar acildigi gun hicbir sayiyi oynatmaz; ilk ay basindan isler, coktan olmus yikim GSYIH\'yi bir daha kucultmez', () => {
  const c = country('middle');
  c.put('welfare', { rail: 'none', landTransport: 'none', manufacturing: 'none', energyProduction: 'none' });
  c.put('econ', { interestRate: 2, tariff: 70 });
  legacy(c);
  const a = read(c);
  assert.equal(part(c, 'econ.gdp', 'B82'), 0);
  c.setDate(addDays(D, 1));
  assert.ok(upOpen(gov(c).model) && gov(c).model.anc.ruin === undefined);
  for (const k of ['g', 'pi', 'exports', 'imports', 'stab', 'debt']) near(read(c)[k], a[k], 3e-3, k);
  c.setDate(addM(D, 1));
  const { anc } = gov(c).model;
  assert.deepEqual([anc.ruin > 0, anc.dq > 0, anc.fac], [true, true, 0]);
  assert.equal(part(c, 'econ.gdp', 'B82'), 0, 'eski yikim taban sayilir');
  c.put('welfare', { mining: 'none' });
  assert.ok(part(c, 'econ.gdp', 'B82') < 0, 'yeni yikim sayilir');
  c.put('welfare', { mining: 'moderate', rail: 'high', landTransport: 'high' });
  assert.equal(part(c, 'econ.gdp', 'B82'), 0, 'onarim acilistan fazlasini vermez');
});

// ---------------------------------------------------------------- Y9

test('Y9: odeyemeyen ulke ay basindan sonra dis faiz ve anapara odemez; alacakli para almaz, faiz borca eklenir, vade bir yil kayar; para kayar, fiyat artar, buyume duser', () => {
  const c = broke('middle', { lender: 'DEU' });
  const calm = broke('middle', { lender: 'DEU', months: -4 });
  const lend = (x) => x.view('DEU').money.parts.lend || 0;
  assert.ok(lend(c) > 0);
  const a = read(c);
  c.skip(1);
  assert.ok(gov(c).model.unpaid > 0);
  assert.equal(lend(c), 0);
  assert.equal(c.view().money.parts.fxi, 0);
  assert.ok(c.view().calc.extInterest > 0, 'faiz yuku yine gorunur');
  const b = read(c);
  assert.ok(b.g <= a.g - 1.4 && b.pi >= a.pi + 3.9, `${a.g} -> ${b.g}, ${a.pi} -> ${b.pi}`);
  const before = gov(c).loans[0];
  c.skip(8);
  const [L] = gov(c).loans;
  assert.equal(L.due, addM(before.due, 12));
  near(L.amount, 4e9 + L.late, 1e-9);
  near(L.late, 4e9 * ((1 + 0.06 / 12) ** 8 - 1), 1e-3, 'sekiz aylik faiz borca eklendi');
  assert.ok(gov(c).ledger.some((r) => r.loan && r.loan.kind === 'late'));
  assert.equal(gov(c, 'DEU').ledger.some((r) => r.loan && r.loan.kind === 'in'), false, 'anapara da gelmedi');
  calm.skip(9);
  assert.ok(read(c).fx > read(calm).fx * 1.05, 'para enflasyon farkindan hizli kayar');
  assert.equal(gov(c).model.off['welfare.stability'], -(OFF_MAX + 1), 'istikrar bir basamak daha iner');
});

test('Y9: eksi kasa 24 aylik gelirde durur, ustu odenmeyen gider; duzelen ulke yeniden oder; gun gun, ay ay ve tek atlayis ayni', () => {
  const make = () => broke('middle', { lender: 'DEU', months: 7, date: '2026-03-15' });
  const [one, months, days] = [make(), make(), make()];
  const end = addM('2026-03-15', 12);
  one.setDate(end);
  for (let m = 1; m <= 12; m++) months.setDate(addM('2026-03-15', m));
  daily(days, end);
  for (const c of [months, days]) for (const id of ['TUR', 'DEU']) {
    near(gov(c, id).econ.gdp, gov(one, id).econ.gdp, 1e-6, `${id} gsyih`);
    assert.ok(Math.abs(gov(c, id).econ.budget - gov(one, id).econ.budget) < 1e-7 * gov(one, id).econ.gdp, `${id} kasa`);
    const kept = (x) => [(gov(x, id).loans || []).map(({ k: _k, ...l }) => l), gov(x, id).model.unpaid, gov(x, id).model.off]; // eslint-disable-line no-unused-vars
    assert.deepEqual(kept(c), kept(one));
  }
  assert.deepEqual(days.s.settings.fx, one.s.settings.fx);
  const c = make();
  c.top({ baseExpense: gov(c).baseExpense * 1.5 });
  for (let m = 1; m <= 36; m++) { c.skip(1); assert.ok(read(c).months > -DEFAULT.floor - 0.5, `${m}. ay ${read(c).months}`); }
  assert.ok(gov(c).ledger.some((r) => r.src && r.src.unp > 0));
  assert.ok(c.view().why['econ.gdpGrowth'].links.some((l) => l.id === 'B64' && l.v < 0), 'odenmeyen gider kamu harcamasini dusurur');
  c.put('econ', { budget: 0 });
  c.skip(1);
  assert.equal(gov(c).model.unpaid, undefined);
  assert.equal(gov(c).loans[0].late, undefined);
  assert.ok(c.view().money.parts.fxi > 0 && c.view('DEU').money.parts.lend > 0);
});

test('Y9: "Borcu yapılandır": dis faiz yariya, vade bes yil, eksi kasa ic borca; tek islem tek geri al; odeyebilen ulkede ve delegede reddedilir', () => {
  const c = broke('middle', { lender: 'DEU' });
  const act = desk(c);
  assert.throws(() => act('gov:ease', { id: 'DEU' }), /ödeyebiliyor/);
  c.skip(2);
  const was = clean(gov(c));
  const total = c.view().calc.totalDebt;
  act('gov:ease', { id: 'TUR' });
  const g = gov(c);
  assert.deepEqual([g.econ.budget, g.model.unpaid, g.loans[0].rate, g.loans[0].late, g.loans[0].eased], [0, undefined, 3, undefined, c.s.settings.gameDate]);
  assert.equal(g.loans[0].due, addM(was.loans[0].due, 60));
  near(c.view().calc.totalDebt, total, 1e-9, 'toplam borc ayni');
  near(g.model.debtRate, (was.model.debtRate ?? was.model.anc.i) / 2, 1e-3);
  assert.ok(g.ledger.at(-1).loan.kind === 'ease' && c.view('DEU').money.parts.lend > 0);
  act('history:undo');
  assert.deepEqual(clean(gov(c)), was);
  act('history:redo');
  assert.equal(gov(c).econ.budget, 0);
  assert.throws(() => applyOp(c.s, { ...c.admin, role: 'delegate', id: 'p_x' }, { kind: 'gov:ease', id: 'TUR' }));
});

test('Y9: "Yeni denge" odeyememeyi tabana yazmaz: ekran ayni kalir, ulke odemeye baslayinca bedel kalkar', () => {
  const d = broke();
  d.skip(2);
  const g0 = read(d).g;
  d.act('gov:model', { id: 'TUR', action: 'rebase' });
  assert.ok(gov(d).model.unpaid > 0);
  near(read(d).g, g0, 1e-6);
  d.put('econ', { budget: 0 });
  d.skip(1);
  assert.ok(read(d).g > g0 + 1);
});

// ---------------------------------------------------------------- O12

test('O12: borc orani 25 puandan cok yukselince yatirimci cekilir ve faiz artar, tavan asilinca iki kat; ilk kez dolan borc sok degildir', () => {
  const fo = (c) => part(c, 'econ.foreignOwnership', 'B84');
  const c = country('middle');
  c.put('econ', { debtLimit: null });
  c.put('econ', { debt: gov(c).econ.debt * 1.4 }); // +16 puan
  assert.equal(fo(c), 0);
  c.put('econ', { debt: gov(c).econ.debt * 3 });
  assert.ok(fo(c) < -5 && fo(c) >= -12, `${fo(c)}`);
  const d = country('middle');
  d.put('econ', { debt: gov(d).econ.debt * 2, debtLimit: null });
  const free = fo(d);
  assert.ok(free < 0);
  d.put('econ', { debtLimit: gov(d).econ.debt / 2 });
  near(fo(d), free * 2, 1e-9);
  const rate = (x) => gov(x).model.debtRate ?? gov(x).model.anc.i;
  const e = country('middle');
  for (const x of [d, e]) x.skip(6);
  assert.ok(rate(d) > rate(e) + 0.02, 'borcun ortalama faizi de artar');
  const b = country('middle');
  b.act('gov:update', { id: 'TUR', set: { 'econ.debt': null } });
  b.act('gov:model', { id: 'TUR', action: 'rebase' });
  b.act('gov:update', { id: 'TUR', set: { 'econ.debt': 8e12 } });
  assert.equal(fo(b), 0);
});

test('O12: gumrugun geliri %40 ustunde yavaslar ve tepe yapar; acilmamis eski kartta eski kural', () => {
  const tar = (n, old = false) => { const c = country('middle'); if (old) legacy(c); c.put('econ', { tariff: n }); return c.view().money.parts.tar; };
  const [t30, t40, t65, t100] = [30, 40, 65, 100].map((n) => tar(n));
  assert.ok(t30 < t40 && t40 < t65 && t100 < t65, `${[t30, t40, t65, t100]}`);
  assert.equal(tar(40, true), t40);
  assert.ok(tar(100, true) > t100 * 1.5);
});

test('O12: ust uste para krizi yarim isler, toplam kayip %80\'de durur, onizleme soyler; acilmamis eski kartta tam isler', () => {
  const start = [{ kind: 'currency', size: 3, targets: ['TUR'] }];
  const c = real(['TUR']);
  const rate = (x) => x.s.settings.fx.rates.TRY.perUsd;
  const r0 = rate(c);
  assert.deepEqual(previewCrises(c.s, start).plan.again, []);
  c.act('gov:crisis', { start });
  near(rate(c) / r0, 2, 1e-5);
  assert.deepEqual(previewCrises(c.s, start).plan.again, ['TRY']);
  c.act('gov:crisis', { start });
  near(rate(c) / r0, 2 / 0.75, 1e-5);
  for (let i = 0; i < 6; i++) c.act('gov:crisis', { start });
  near(rate(c) / r0, 5, 1e-4);
  const d = real(['TUR']);
  legacy(d);
  for (let i = 0; i < 2; i++) d.act('gov:crisis', { start });
  near(rate(d) / r0, 4, 1e-4);
});

test('O12: kur reel faizi, istikrari ve odeyememeyi yalniz parayi cikaran ulkede okur', () => {
  assert.deepEqual([['TUR', 'TRY'], ['DEU', 'EUR'], ['SEN', 'XOF'], ['KIR', 'AUD'], ['AUS', 'AUD'], ['TUR', 'QZQ']].map(([o, c]) => ownsCurrency(o, c)), [true, false, false, false, true, true]);
  const fx = normalizeFx({ rates: { TRY: { perUsd: 40 } } });
  const at = (slip) => driftRates(fx, [{ code: 'TRY', pi: 2, days: 365, weight: 1, slip }], 2, '2026-02-01').fx.rates.TRY.perUsd;
  assert.equal(at(0), 40);
  near(at(1), 40 * 1.01 ** 12, 1e-5);
  const run = (change) => { const c = country('middle'); if (change) change(c); c.skip(12); return read(c).fx; };
  const low = run((c) => c.put('welfare', { stability: 'none' }));
  assert.ok(low > run() * 1.02 && low < run() * 1.08, `${low} ${run()}`);
});

// ---------------------------------------------------------------- O13

test('O13: dusuk faizin buyume payi 15 ayda onda bire iner, enflasyon bedeli kalir; yuksek faizin bedeli sonmez; uc politikanin kazanci 1,5 puanda durur', () => {
  const g9 = (c) => part(c, 'econ.gdpGrowth', 'B9');
  const c = country('middle');
  const { pi } = read(c);
  c.put('econ', { interestRate: 0 });
  near(g9(c), 1.5, 1e-9);
  const hot = read(c).pi;
  c.skip(15);
  assert.ok(g9(c) > 0.1 && g9(c) < 0.2, `${g9(c)}`);
  assert.ok(read(c).pi >= hot - 0.1 && hot > pi + 5);
  c.skip(24);
  c.put('econ', { interestRate: 10 });
  assert.ok(g9(c) < -1.3, 'ucuz paraya alisan ekonomiye faiz artisi dokunur');
  c.skip(36);
  assert.ok(Math.abs(g9(c)) < 0.05 && !part(c, 'econ.inflation', 'B8'));
  const h = country('middle');
  h.put('econ', { interestRate: 20 });
  const cost = g9(h);
  h.skip(24);
  near(g9(h), cost, 1e-9);
  const p = country('middle');
  p.put('econ', { interestRate: 0 });
  p.top({ policy: { tax: -2, spend: 2 } });
  near(['B9', 'B61', 'B64'].reduce((n, k) => n + part(p, 'econ.gdpGrowth', k), 0), 1.5, 1e-9);
  const row = p.view().why['econ.gdpGrowth'];
  near(whySum(row), whyValue(row), 1e-9);
});

// ---------------------------------------------------------------- O14

test('O14: hukumet destegi yatirimciya surekli, istikrara iki basamakta ulasir; 30 puan bir, 45 puan iki', () => {
  const at = (to) => {
    const c = country('middle');
    const P = (a) => c.top({ parties: [{ name: 'A', support: a, inGov: true }, { name: 'B', support: 100 - a }] });
    P(60);
    P(to);
    const fo = part(c, 'econ.foreignOwnership', 'B85');
    c.skip(3);
    return [fo, read(c).stab];
  };
  near(at(50)[0], -0.5, 1e-9);
  assert.deepEqual([60, 50, 30, 15, 10].map((x) => at(x)[1]), [3, 3, 2, 1, 1]);
});

test('O14: goc kademeli: Yetersiz\'de binde bir, Yok\'ta binde uc; yalniz acilistaki dereceden dusus sayilir ve pay iki yilda yariya iner', () => {
  const calm = (c) => { c.put('econ', { popGrowth: 0 }); c.act('gov:model', { id: 'TUR', action: 'pin', key: 'econ.popGrowth' }); };
  const gone = (stability, months = 1) => {
    const c = country('middle');
    calm(c);
    c.put('welfare', { stability });
    const a = gov(c).econ.population;
    c.skip(months);
    return (a - gov(c).econ.population) / a;
  };
  near(gone('inadequate'), 0.001, 0.01);
  near(gone('none'), 0.003, 0.01);
  const c = country('middle');
  calm(c);
  c.put('welfare', { stability: 'none' });
  c.act('gov:model', { id: 'TUR', action: 'rebase' });
  const a = gov(c).econ.population;
  c.skip(1);
  assert.equal(gov(c).econ.population, a, 'acilista zaten Yok olan ulke goc vermez');
  const [y1, y2, y4] = [12, 24, 48].map((m) => gone('none', m));
  assert.ok(y2 - y1 < y1 && y4 < 1.6 * y2 && y4 < 0.09, `${[y1, y2, y4]}`);
});

// ---------------------------------------------------------------- O15

test('O15: cokmus buyuk ulke otekilerin ihracatini dusurur, komsusu daha cok etkilenir; sakin dunyada hicbir sey oynamaz; gizli bolumun cokusu iz birakmaz', () => {
  const ids = ['CHN', 'DEU', 'FRA', 'TUR', 'BRA'];
  const run = (change, months = 12) => { const c = real(ids); if (change) change(c); c.skip(months); return c; };
  const calm = run();
  for (const id of ids) assert.equal(gov(calm, id).model.demand, undefined, id);
  const big = ['CHN', 'DEU'];
  const fall = (c) => { for (const id of big) c.put('welfare', ruined, id); };
  const hit = run(fall);
  const loss = (c, id) => 1 - econ(c, id).exports / econ(calm, id).exports;
  for (const id of ['TUR', 'BRA']) assert.ok(loss(hit, id) > 0.03 && loss(hit, id) < 0.15, `${id} ${loss(hit, id)}`);
  assert.ok(neighboursOf('DEU').includes('FRA') && loss(hit, 'FRA') > loss(hit, 'BRA') * 1.2, `${loss(hit, 'FRA')} ${loss(hit, 'BRA')}`);
  assert.ok(part(hit, 'econ.exports', 'B86') < 0);
  const hide = (...secret) => (c) => { for (const id of big) c.act('gov:update', { id, patch: { secret } }); fall(c); };
  assert.equal(gov(run(hide('econ')), 'TUR').model.demand, undefined);
  // yikim gizliyse otekiler ondan etkilenmez: GSYIH'si herkese yikimsiz gorunur
  const hidden = run(hide('welfare'), 1);
  const seen = filterStateFor(buildFullState(hidden.s), PUBLIC_VIEWER).govs.CHN.econ.gdp;
  assert.ok(seen > econ(hidden, 'CHN').gdp * 1.5);
  assert.equal(gov(hidden, 'TUR').model.demand, undefined);
  // toparlaninca talep geri gelir
  for (const id of big) hit.act('gov:model', { id, action: 'rebase' });
  hit.skip(24);
  assert.ok(Math.abs(gov(hit, 'TUR').model.demand ?? 0) < 0.6);
});

test('O15: yaptirimin goturdugu ihracatin ucte biri iki yilda doner; ticaretin %30\'unu goturen yaptirim baska dertle birlikte istikrari indirir', () => {
  const ids = ['RUS', 'USA', 'DEU', 'CHN'];
  const [c, calm] = [real(ids), real(ids)];
  for (const a of ids.slice(1)) c.act('gov:tie', { a, b: 'RUS', type: 'sanction' });
  const loss = () => 1 - econ(c, 'RUS').exports / econ(calm, 'RUS').exports;
  const x0 = loss();
  assert.ok(x0 > 0.4);
  for (const x of [c, calm]) x.skip(24);
  assert.ok(loss() < x0 * 0.78 && loss() > x0 * 0.6, `${x0} -> ${loss()}`);
  // ithalati kisilan ulkede fiyatlar da artar: iki dert birlikte bir basamak
  assert.equal(lv(c, 'welfare.stability', 'RUS'), lv(calm, 'welfare.stability', 'RUS') - 1);
  assert.deepEqual(c.view('RUS').eqWhy['welfare.stability'], ['inf', 'cut']);
  const one = real(ids);
  one.act('gov:tie', { a: 'USA', b: 'RUS', type: 'sanction' });
  one.skip(12);
  assert.equal(lv(one, 'welfare.stability', 'RUS'), lv(real(ids), 'welfare.stability', 'RUS'), 'tek ulkenin yaptirimi indirmez');
});

// ---------------------------------------------------------------- O16 ve kucukler

test('O16: enerji kesintisi ihracati, imalat kaybi buyumeyi dusurur', () => {
  const c = country('middle');
  const a = read(c);
  c.put('welfare', { energyProduction: 'none', energyDistribution: 'none' });
  assert.ok(part(c, 'econ.exports', 'B87') < 0 && read(c).exports < a.exports * 0.85);
  const d = country('middle');
  d.put('welfare', { manufacturing: 'none' });
  near(part(d, 'econ.gdpGrowth', 'B88'), -0.45, 1e-9);
});

test('O16: barinan multeci once issizdir: uretim nufus kadar buyumez, uyum sagladikca calisir', () => {
  const c = country('middle');
  const free = country('middle');
  const a = read(c);
  write(c, 'TUR', (g) => ({ ...g, econ: { ...g.econ, population: g.econ.population * 1.1 }, model: { ...g.model, guests: g.econ.population * 0.1 } }));
  const b = read(c);
  assert.ok(b.gdp < a.gdp * 1.001 && b.un > a.un + 4, `${b.gdp / a.gdp} ${b.un}`);
  for (const x of [c, free]) x.skip(24);
  assert.ok(read(c).gdp / read(free).gdp > 1.03 && read(c).un < b.un - 2, 'iki yilda isini bulur');
});

test('O16: en ust dereceye cikan kitlik ve salgin can alir, toplami tarih yanitinda yazar; acilista zaten en ustte olan ulkede yazilmaz', () => {
  const [c, calm] = [country('middle'), country('middle')];
  c.put('health', { famineRisk: 'veryHigh' });
  calm.skip(1);
  const go = (m) => c.act('session:update', { patch: { settings: { gameDate: addM(D, m) } } }).data.settle.tolls;
  const [t] = go(1);
  assert.deepEqual([t.id, t.kind], ['TUR', 'health.famineRisk']);
  near(t.n, gov(calm).econ.population * 0.0005, 0.02);
  assert.ok(gov(c).econ.population < gov(calm).econ.population - t.n * 0.9);
  c.act('gov:model', { id: 'TUR', action: 'rebase' });
  assert.equal(go(2), undefined);
});

test('O16: yeni tesis GSYIH\'ye ve istihdama da yazilir, %15 ustu yarim; kaybedilen tesis uretimi de goturur; toprakla gecen tesis yeni uretim sayilmaz', () => {
  const c = country('middle');
  army(c, 'TUR');
  const a = read(c);
  const share = (n) => ({ income: (a.gdp * n) / 1200, upkeep: 0 });
  const id = facility(c, 'factory', 'TUR', [33, 39], share(10));
  near(read(c).gdp / a.gdp, 1.1, 1e-6);
  assert.ok(read(c).un < a.un - 2);
  near(c.view().money.parts.fac * 12, a.gdp * 0.1, 1e-6);
  assert.ok(read(c).inc < a.inc * 1.02, 'vergi geliri olcekle ayrica artmaz (yalniz istihdam payi)');
  facility(c, 'factory', 'TUR', [34, 39], share(20));
  near(read(c).gdp / a.gdp, 1.225, 1e-6);
  assert.ok(c.view().money.parts.fac * 12 < a.gdp * 0.25);
  c.act('item:update', { id, patch: { status: 'destroyed' } });
  near(read(c).gdp / a.gdp, 1.175, 1e-6);
  // kurulusta var olan tesis taban sayilir
  const d = scene(D);
  army(d, 'TUR');
  facility(d, 'factory', 'TUR', [33, 39], share(10));
  country('middle', { c: d });
  near(read(d).gdp, a.gdp, 1e-9);
  assert.equal(gov(d).model.anc.fac, 10);
  // toprak devri: iki ulkede de sahte uretim dogmaz
  const e = country('middle');
  country('middle', { c: e, id: 'SYR' });
  army(e, 'TUR');
  const f = facility(e, 'factory', 'TUR', [36.3, 36.5], share(5));
  e.act('gov:model', { id: 'TUR', action: 'rebase' });
  const sum = () => econ(e).gdp + econ(e, 'SYR').gdp;
  const s0 = sum();
  e.act('gov:share', { from: 'TUR', into: 'SYR', share: 0.2, items: [f] });
  near(sum(), s0, 1e-3, 'toplam GSYIH');
  for (const x of ['TUR', 'SYR']) assert.ok(Math.abs(part(e, 'econ.gdp', 'B90', x)) < s0 * 1e-6, x);
});

test('EK-24, EK-25, EK-26: azaltilan calisan issizlere gecer; egitim uc yilda gorunur; deflasyon buyumeyi dusurur', () => {
  const c = country('middle');
  const { employed, unemployed } = gov(c).econ;
  c.put('econ', { employed: employed - 1e6 });
  assert.equal(gov(c).econ.unemployed, unemployed + 1e6);
  c.put('econ', { employed, unemployed: 2e6 });
  assert.equal(gov(c).econ.unemployed, 2e6, 'ikisi birlikte yazilinca dokunulmaz');
  const e = country('middle');
  e.put('welfare', { education: 'none' });
  e.skip(36);
  assert.ok(part(e, 'econ.gdpGrowth', 'B23') <= -0.4, `${part(e, 'econ.gdpGrowth', 'B23')}`);
  const d = country('middle');
  d.put('econ', { inflation: -10 });
  near(part(d, 'econ.gdpGrowth', 'B91'), -0.5, 1e-9);
});

test('EK-05: acilistaki acigin GSYIH\'nin %10\'unu asan kismi dis destektir: kasaya girer, borca yazilmaz', () => {
  const c = real(['UKR', 'POL'], { fill: FILL_CASH });
  const { parts } = c.view('UKR').money;
  assert.ok(parts.aid > 0 && parts.aid < parts.fin);
  near(((parts.fin - parts.aid) * 12) / econ(c, 'UKR').gdp, 0.1, 1e-6);
  assert.equal(c.view('POL').money.parts.aid, undefined);
  const debt = () => gov(c, 'UKR').econ.debt + (gov(c, 'UKR').model.raised || 0);
  const was = debt();
  c.skip(12);
  assert.ok((debt() - was) / econ(c, 'UKR').gdp < 0.11);
});

// ---------------------------------------------------------------- butun olarak

test('olaysiz dunya: 24 gercek ulke 36 ay; yeni baglarin hicbiri pay yazmaz, istikrar oynamaz', () => {
  const ids = ['TUR', 'USA', 'CHN', 'RUS', 'DEU', 'SYR', 'UKR', 'EGY', 'SAU', 'IND', 'NGA', 'GRC', 'ISR', 'ETH', 'ARG', 'BRA', 'JPN', 'IRN', 'PAK', 'LBN', 'POL', 'KEN', 'VEN', 'AFG'];
  const c = real(ids, { fill: FILL_CASH });
  const was = new Map(ids.map((id) => [id, lv(c, 'welfare.stability', id)]));
  c.skip(36);
  const fresh = new Set(Array.from({ length: 10 }, (_, i) => `B${82 + i}`));
  for (const id of ids) {
    assert.equal(lv(c, 'welfare.stability', id), was.get(id), id);
    for (const [k, r] of Object.entries(c.view(id).why)) for (const l of r.links) if (fresh.has(l.id)) assert.ok(Math.abs(l.v) <= Math.abs(r.value) * 1e-6, `${id} ${k} ${l.id} ${l.v}`);
  }
});

test('kararlilik (SPEC-v39 4.9) yeni kurallarda da: bir basamak kotulesen derece 24 ayda en cok uc dereceyi oynatir, geri cevrilince hepsi doner', () => {
  const LEVELS = ['welfare', 'health'].flatMap((s) => GOV_FIELDS[s].filter((x) => x.type === 'level').map((x) => [s, x.key]));
  const all = (c) => { const v = c.view(); return LEVELS.map(([s, k]) => v.card[s][k]); };
  for (const kind of ['middle', 'rich']) {
    const calm = country(kind);
    calm.setDate(addM(D, 24));
    const [w1, r1] = [all(calm), read(calm)];
    calm.setDate(addM(D, 48));
    const w2 = all(calm);
    for (const [s, k] of LEVELS) {
      const c = country(kind);
      const from = gov(c)[s][k];
      const to = LV[LV.indexOf(from) + (M.fieldDirection(s, k) === 'bad' ? 1 : -1)];
      if (!to) continue;
      c.put(s, { [k]: to });
      c.setDate(addM(D, 24));
      const r = read(c);
      assert.ok(all(c).filter((x, i) => x !== w1[i] && LEVELS[i][1] !== k).length <= 3, `${kind} ${k}`);
      assert.ok(Math.abs(r.g - r1.g) <= 1 && Math.abs(r.pi - r1.pi) <= 1 && Math.abs(r.real / r1.real - 1) < 0.045, `${kind} ${k}: buyume ${r.g - r1.g}, gercek ${r.real / r1.real}`);
      c.put(s, { [k]: from });
      c.setDate(addM(D, 48));
      assert.deepEqual(all(c), w2, `${kind} ${k} geri gelmedi`);
    }
  }
});

test('birlikte: yikim, savas, odeyememe, yaptirim, kitlik ve tesis gun gun islenince ay ay ve tek atlayisla ayni; oteki izleyici gizli bolumun izini okumaz', () => {
  const make = () => {
    const c = real(['TUR', 'USA', 'SYR', 'LBN', 'DEU'], { fill: true }, '2026-01-15');
    army(c, 'TUR');
    c.act('gov:loan', { id: 'SYR', action: 'take', loan: { cur: 'USD', amount: 3e9, rate: 7, due: '2026-04-20', lender: 'DEU' } });
    c.put('econ', { budget: -9 * gov(c, 'SYR').baseIncome }, 'SYR');
    c.put('welfare', { ...ruined, stability: 'none' }, 'SYR');
    c.put('health', { famineRisk: 'veryHigh' }, 'SYR');
    c.act('gov:tie', { a: 'USA', b: 'TUR', type: 'sanction' });
    c.put('econ', { interestRate: 5 }, 'TUR');
    facility(c, 'factory', 'TUR', [33, 39], { income: (gov(c).econ.gdp * 0.2) / 12, upkeep: 0 });
    lose(c, { dead: 30000, civilians: 3000 }, {}, 'SYR');
    shake(c, 'crisis', 40, 'TUR');
    c.act('gov:crisis', { start: [{ kind: 'recession', size: 2, targets: [] }, { kind: 'epidemic', size: 3, targets: ['LBN'] }] });
    return c;
  };
  const [one, months, days] = [make(), make(), make()];
  one.setDate('2026-07-15');
  for (let m = 1; m <= 6; m++) months.setDate(addM('2026-01-15', m));
  daily(days, '2026-07-15');
  for (const c of [months, days]) for (const id of Object.keys(one.s.govs)) {
    const [x, y] = [gov(one, id), gov(c, id)];
    for (const k of ['gdp', 'debt', 'population']) near(y.econ[k], x.econ[k], 3e-5, `${id} ${k}`);
    assert.ok(Math.abs(y.econ.budget - x.econ.budget) < 2e-6 * x.econ.gdp, `${id} kasa ${x.econ.budget} ${y.econ.budget}`);
    for (const k of ['rateRef', 'demand', 'flee', 'unpaid']) near(y.model[k] ?? 0, x.model[k] ?? 0, 2e-3, `${id} ${k}`);
    assert.deepEqual(y.model.off, x.model.off, id);
  }
  const c = make();
  c.act('gov:update', { id: 'SYR', patch: { secret: ['welfare', 'health'] } });
  c.setDate('2026-03-01');
  const pub = filterStateFor(buildFullState(c.s), PUBLIC_VIEWER).govs.SYR;
  assert.deepEqual([pub.welfare, pub.why], [undefined, undefined]);
  assert.ok(pub.econ.gdp > econ(c, 'SYR').gdp * 1.2, 'yikimin payi gitmez');
  const [own, open] = gov(c, 'SYR').track.at(-1).split('|').map((x) => x.split(','));
  assert.ok(Number(open[4]) > Number(own[4]), 'gidiste de herkesin gordugu GSYIH');
});
