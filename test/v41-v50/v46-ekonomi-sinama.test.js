// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v46 kol C'nin bagimsiz sinamasinda bulunanlar: bosalan kasa ucurumu, bedelsiz
// gumruk, birlesince ya da bolununce kaybolan borc, gizli derecenin kurdan okunmasi. Butun rakamlar komitenin kurgusudur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays, addM, army, country, D, facility, read, scene, unit } from '../yardimcilar/v41-ortak.js';
import { joinGovs } from '../../server/gov-join.js';
import { loadCountryNames } from '../../server/country-names.js';
import { bandsOf, whySum, whyValue } from '../../shared/econ-link.js';
import { FILL_CASH } from '../../shared/gov-real.js';

loadCountryNames();
const gov = (c, id) => c.s.govs[id];
const near = (a, b, e, note = '') => assert.ok(Math.abs(a - b) <= Math.abs(b) * e, `${note} ${a} ~ ${b}`);
const real = (ids, fill) => { const c = scene('2026-01-01'); c.act('gov:setup', { list: ids.map((id) => ({ id, kind: 'real', fill })) }); return c; };
const changes = () => ({ changed: { govs: new Set(), items: new Set(), factions: new Set() } });

test('kasa ucurumu: yuksek enflasyonun erittigi kasada, coktan sonmus hafif bir grev 60. ayda iz birakmaz', () => {
  const ids = ['ARG', 'VEN', 'SDN', 'ZWE'];
  const [c, calm] = [real(ids, FILL_CASH), real(ids, FILL_CASH)];
  c.act('gov:crisis', { start: [{ kind: 'strike', size: 1, targets: ids }] });
  for (const x of [c, calm]) x.skip(60);
  for (const id of ids) {
    assert.equal(c.view(id).card.welfare.stability, calm.view(id).card.welfare.stability, id);
    assert.deepEqual(gov(c, id).model.off ?? {}, {}, id);
  }
});

test('kasa bandi: gelirin %2\'sine kadar acik denk, yarim aylik gelirden kucuk eksi kasa bos sayilir; acilistaki banttan iyisi olmaz, buyuk acik ve odeyememe aynen', () => {
  const at = (budget, monthly, calm) => bandsOf({ budget, monthly, income: 100, calm }).cash;
  assert.deepEqual([at(-1, -1, 0), at(0, -1, 0), at(-40, -2, 0)], [0, 0, 0]);
  assert.deepEqual([at(0, -3, 0), at(-60, -1, 0), at(-60, -3, 0), at(-601, 0, 0)], [2, 1, 2, 3]);
  assert.deepEqual([at(-1, -1, 1), at(-1, -1, 2), at(1200, -100, 2)], [1, 2, 0]);
  assert.equal(at(-1, -1, null), 2, 'acilmamis eski kartta eski kural');
});

test('EK-20: gumruk artinca karsi onlem ihracati puan basina %0,6 kisar; indirim eskisi gibi', () => {
  const c = country('middle');
  const part = () => c.view().why['econ.exports'].links.find((l) => l.id === 'B47').v;
  const base = read(c).exports;
  const tar = gov(c, 'TUR').econ.tariff;
  c.put('econ', { tariff: tar + 10 });
  near(part(), -0.06 * base, 0.02);
  c.put('econ', { tariff: tar - 5 });
  near(part(), 0.015 * base, 0.02);
});

test('ic borcu bilinmeyen ulkede alinan borc: toprak devrinde GSYIH payiyla bolunur, birlesince toplanir; dunya talebi birlesmede sicramaz', () => {
  const ids = ['AUT', 'BEL'];
  const make = () => { const c = real(ids, false); c.skip(24); return c; };
  const owed = (c) => ids.map((id) => c.view(id).calc.sinceStart || 0);
  const c = make();
  const [a0, b0] = owed(c);
  assert.ok(a0 > 0 && b0 > 0 && gov(c, 'AUT').econ.debt === undefined);
  c.act('gov:share', { from: 'AUT', into: 'BEL', share: 0.4 });
  const [a1, b1] = owed(c);
  near(a1, a0 * 0.6, 1e-6);
  near(a1 + b1, a0 + b0, 1e-6);
  const d = make();
  const exports = () => ids.reduce((n, id) => n + (gov(d, id) ? d.view(id).card.econ.exports : 0), 0);
  for (const id of ids) d.s.govs[id] = { ...gov(d, id), model: { ...gov(d, id).model, demand: -15 } };
  const was = exports();
  joinGovs(d.s, changes(), 'AUT', 'BEL');
  delete d.s.govs.AUT;
  near(d.view('BEL').calc.sinceStart, a0 + b0, 1e-6);
  near(exports(), was, 1e-3, 'ihracat');
  assert.equal(gov(d, 'BEL').model.demand, -15);
});

test('gizli dereceler kurdan okunmaz: istikrari gizli ulkenin parasi herkesin gordugu halden kayar', () => {
  const run = (secret, stability) => {
    const c = country('middle');
    c.act('gov:update', { id: 'TUR', patch: { secret } });
    if (stability) c.put('welfare', { stability });
    c.setDate(addM(D, 2));
    return read(c).fx;
  };
  assert.ok(run([], 'none') > run([], ''));
  assert.equal(run(['welfare'], 'none'), run(['welfare'], ''));
});

test('EK-01: kasasi girilmemis ulkeye yardim ya da borc verince ulke yardim almayandan kotu duruma dusmez; kasa eksiye inmez, ustu borca girer; gun gun ve tek atlayis ayni', () => {
  const make = (how) => {
    const c = real(['TUR', 'DEU'], false);
    unit(c, army(c, 'TUR'), 2e6);
    if (how === 'aid') c.act('gov:crisis', { start: [{ kind: 'aid', size: 1, targets: ['TUR'] }] });
    if (how === 'loan') c.act('gov:loan', { id: 'TUR', action: 'take', loan: { cur: 'USD', amount: 1e9, rate: 5, due: '2026-08-10' } });
    return c;
  };
  const state = (c) => { const v = c.view('TUR'); return { v, stab: v.card.welfare.stability, ratio: v.calc.debtRatio, budget: gov(c, 'TUR').econ.budget }; };
  const none = make('');
  none.skip(36);
  const x = state(none);
  assert.equal(x.budget, undefined);
  for (const how of ['aid', 'loan']) {
    const c = make(how);
    assert.ok(state(c).budget > 0 && !state(c).v.money.owed);
    c.skip(36);
    const y = state(c);
    assert.deepEqual([y.stab, Math.abs(y.budget), y.v.calc.defaultMonths, y.v.money.owed], [x.stab, 0, undefined, true], how);
    near(y.ratio, x.ratio, 0.02, how);
  }
  const [one, days] = [make('loan'), make('loan')];
  one.setDate('2026-09-12');
  for (let d = '2026-01-01'; d < '2026-09-12';) { d = addDays(d, 1); days.setDate(d); }
  const total = (c) => gov(c, 'TUR').econ.debt + (gov(c, 'TUR').model.raised || 0);
  near(total(days), total(one), 1e-6);
  assert.equal(gov(days, 'TUR').econ.budget, gov(one, 'TUR').econ.budget);
  const edit = make('aid');
  edit.act('gov:update', { id: 'TUR', set: { 'econ.tariff': 5 } });
  edit.skip(12);
  assert.ok(Math.abs(gov(edit, 'TUR').econ.budget) < 1, 'baska bir alanin degismesi kurali bozmaz');
  // SPEC-v47 B2: Kriz Masasinin girdigi kasa da bosalinca acik borca yazilir (eskiden eksiye inerdi)
  const own = make('aid');
  own.act('gov:update', { id: 'TUR', set: { 'econ.budget': 1e9 } });
  own.skip(6);
  assert.ok(Math.abs(gov(own, 'TUR').econ.budget) < 1 && gov(own, 'TUR').model.anc.b.cash !== undefined);
});

test('EK-03: aylik geliri ya da gideri girilmemis ulkede vergi ve harcama kolu bedelsiz buyume vermez; gelir ve gider dolunca isler', () => {
  const c = real(['JPN', 'TUR'], false);
  assert.equal(gov(c, 'JPN').baseIncome, undefined);
  const growth = (id) => c.view(id).card.econ.gdpGrowth;
  const [j, t] = [growth('JPN'), growth('TUR')];
  for (const id of ['JPN', 'TUR']) c.act('gov:update', { id, patch: { policy: { tax: -2, spend: 2 } } });
  assert.equal(growth('JPN'), j);
  assert.ok(growth('TUR') > t + 0.8, 'geliri bilinen ulkede aynen');
  c.act('gov:setup', { list: [{ id: 'JPN', kind: 'real', fill: [...FILL_CASH] }] });
  const net = () => c.view('JPN').money.monthly;
  const n = net();
  assert.ok(growth('JPN') > j + 0.8);
  c.act('gov:update', { id: 'JPN', patch: { policy: { tax: 0, spend: 0 } } });
  assert.ok(net() > n);
});

test('hazir secim: GSYIH\'si bilinmeyen ulkeler de olaysiz 60 ay dengede kalir', () => {
  const ids = ['PRK', 'ERI', 'SDS', 'TUR'];
  const c = real(ids, FILL_CASH);
  const was = ids.map((id) => c.view(id).card.welfare.stability);
  assert.equal(gov(c, 'PRK').econ.gdp, undefined);
  for (const id of ids) assert.ok(c.view(id).money.monthly > -0.005 * c.view(id).money.parts.inc, id);
  c.skip(60);
  assert.deepEqual(ids.map((id) => c.view(id).card.welfare.stability), was);
  for (const id of ids) assert.equal(c.view(id).calc.defaultMonths, undefined, id);
});

test('EK-24: buyume ve yeni tesis isi issizlerden alir: calisan is gucunu asmaz, "Neden?" toplami tutar', () => {
  const c = country('middle');
  army(c, 'TUR');
  const { laborForce, unemployed } = gov(c, 'TUR').econ;
  c.act('gov:update', { id: 'TUR', set: { 'econ.employed': gov(c, 'TUR').econ.employed + unemployed - Math.round(laborForce * 0.01), 'econ.unemployed': Math.round(laborForce * 0.01) } });
  c.act('gov:model', { id: 'TUR', action: 'rebase' });
  const all = () => { const e = c.view().card.econ; return e.employed + e.unemployed + (e.subsistence || 0); };
  const was = all();
  facility(c, 'factory', 'TUR', [33, 39], { income: Math.round((read(c).gdp * 0.2) / 12), upkeep: 0 });
  assert.equal(c.view().card.econ.unemployed, 0);
  near(all(), was, 1e-6);
  const row = c.view().why['econ.employed'];
  near(whySum(row), whyValue(row), 1e-9);
});
