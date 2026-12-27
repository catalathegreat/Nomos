// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v41 cekirdek: ulkeler arasi yaptirim ve anlasma, alacak,
// goc, "Savaşın ülkelere etkisi" ayari, zaman degismezligi (gun gun, ay ay, tek atlayis) ve basarim. Butun rakamlar komitenin kurgusudur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { country, scene, read, D, addM, addDays, KINDS, army, unit, facility, write, lose, shake, world } from '../yardimcilar/v41-ortak.js';
import { econView, whySum, whyValue } from '../../shared/econ-link.js';
import { settleCard } from '../../shared/econ-time.js';
import { normalizeTies, addTie, removeTie, tradeShift } from '../../shared/ties.js';
import { neighboursOf } from '../../shared/neighbours.js';

const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps * Math.max(1, Math.abs(a), Math.abs(b));
const impact = (c, x) => c.act('session:balance', { patch: { economyImpact: x } });
const govOf = (c, id = 'TUR') => c.s.govs[id];

function four(date = '2026-03-15') {
  const c = scene(date);
  for (const [id, kind, cur, perUsd] of [['TUR', 'middle', 'TRY', 40], ['SYR', 'fragile', 'SYP', 12000], ['GRC', 'rich', 'EUR', 0.9], ['IRQ', 'fragile', 'IQD', 1300]]) {
    country(kind, { c, id, cur, perUsd });
  }
  return c;
}
const setTies = (c, ties) => { c.s.settings = { ...c.s.settings, ties: normalizeTies(ties) || undefined }; };
const lendTo = (c, id, loan) => write(c, id, (g) => ({ ...g, loans: [...(g.loans || []), loan] }));
const cash = (c, id) => govOf(c, id).econ.budget + (govOf(c, id).settleCarry || 0);

test('yaptirim ve anlasma: pay buyuklukle orantili, tavanlar; uygulayan da az kaybeder; kaldirinca geri doner; bilinmeyen buyukluk uydurulmaz', () => {
  const c = four();
  const a = { tur: read(c, 'TUR'), syr: read(c, 'SYR') };
  setTies(c, [{ a: 'TUR', b: 'SYR', kind: 'sanction' }]);
  const b = { tur: read(c, 'TUR'), syr: read(c, 'SYR') };
  const cut = (x, y) => 1 - y.exports / x.exports;
  assert.ok(cut(a.syr, b.syr) > 0.2 && cut(a.syr, b.syr) <= 0.25, `${cut(a.syr, b.syr)}`);
  assert.ok(b.syr.imports < a.syr.imports && b.syr.g < a.syr.g);
  assert.ok(cut(a.tur, b.tur) > 0 && cut(a.tur, b.tur) < 0.02);
  setTies(c, [{ a: 'GRC', b: 'TUR', kind: 'trade' }]);
  const t = read(c, 'TUR');
  assert.ok(t.exports / a.tur.exports > 1.05 && t.exports / a.tur.exports <= 1.15 + 1e-9);
  setTies(c, []);
  assert.ok(near(read(c, 'SYR').exports, a.syr.exports));
  const big = () => 0.95;
  const many = normalizeTies(['GRC', 'IRQ', 'USA', 'DEU', 'FRA'].map((x) => ({ a: x, b: 'SYR', kind: 'sanction' })));
  assert.equal(tradeShift('SYR', many, big).cut, 0.6);
  assert.equal(tradeShift('SYR', many, big, 2).cut, 0.6);
  assert.equal(tradeShift('SYR', many, () => null), null);
  assert.equal(tradeShift('SYR', many, big, 0), null);
  // baglar dengelenirken varsa o an denge sayilir
  setTies(c, [{ a: 'TUR', b: 'SYR', kind: 'sanction' }]);
  const shown = read(c, 'SYR').exports;
  c.act('gov:model', { id: 'SYR', action: 'rebase' });
  assert.ok(near(read(c, 'SYR').exports, shown, 1e-6));
  setTies(c, []);
  assert.ok(read(c, 'SYR').exports > shown * 1.2, 'yaptirim kalkinca ticaret acilir');
});

test('ties: normalize, ticaret iki yonlu tek satir, ekle ve kaldir', () => {
  assert.deepEqual(normalizeTies([{ a: 'TUR', b: 'GRC', kind: 'trade', w: 0.3 }, { a: 'GRC', b: 'TUR', kind: 'trade' }, { a: 'TUR', b: 'TUR', kind: 'sanction' },
    { a: 'TUR', b: 'SYR', kind: 'x' }]), [{ a: 'GRC', b: 'TUR', kind: 'trade', w: 0.7 }]);
  const list = addTie(addTie(null, { a: 'TUR', b: 'SYR', kind: 'sanction', at: '2026-01-01' }), { a: 'SYR', b: 'TUR', kind: 'sanction' });
  assert.equal(list.length, 2, 'yaptirim yonludur');
  assert.equal(removeTie(list, { a: 'TUR', b: 'SYR', kind: 'sanction' }).length, 1);
  assert.equal(removeTie([list[0]], list[0]), null);
});

test('alacak: faiz ve anapara iki kasada birden oynar; borclu ayni oder, alacakli tam o kadar alir; alacakli bagsiz ya da hic islenmemis olabilir', () => {
  const pair = (lender) => {
    const c = scene('2026-03-15');
    country('middle', { c, id: 'TUR' });
    country('rich', { c, id: 'AZE' });
    lendTo(c, 'TUR', { k: 'abcd', cur: 'TRY', amount: 6e11, rate: 12, due: '2026-09-10', ...(lender ? { lender } : {}) });
    c.setDate('2027-01-20');
    return c;
  };
  const a = pair('');
  const b = pair('AZE');
  assert.equal(cash(a, 'TUR'), cash(b, 'TUR'), 'borclu ayni oder');
  const got = cash(b, 'AZE') - cash(a, 'AZE');
  // 16 Mart - 10 Eylul (vade gunu dahil)
  const months = 16 / 31 + 5 + 10 / 30;
  assert.ok(Math.abs(got - (6e11 + 6e9 * months)) < 2, `${got - 6e11} ${6e9 * months}`);
  const row = govOf(b, 'AZE').ledger.find((r) => r.loan);
  assert.deepEqual([row.loan.kind, row.amount, row.date], ['in', 6e11, '2026-09-10']);
  assert.ok(govOf(b, 'AZE').ledger.at(-1).src.lend > 0);
  for (const started of [true, false]) {
    const c = scene('2026-03-15');
    country('middle', { c, id: 'TUR' });
    c.act('gov:update', { id: 'AZE', patch: { currency: 'TRY', econ: { budget: 1000 }, baseIncome: 300, baseExpense: 100 } });
    if (!started) write(c, 'AZE', (g) => { const { settledThrough: _s, ...x } = g; return x; }); // eslint-disable-line no-unused-vars
    lendTo(c, 'TUR', { k: 'abcd', cur: 'TRY', amount: 1.2e9, rate: 10, lender: 'AZE' });
    if (started) assert.equal(c.view('AZE').money.parts.lend, 1e7, 'ekrandaki aylik nette alacak faizi');
    c.setDate('2026-04-15');
    const part = 16 / 31 + 15 / 30;
    const expect = 1000 + 200 * part + 1e7 * part; // SPEC-v49: hic islenmemis kart da onceki oyun tarihinden islenir
    assert.ok(Math.abs(cash(c, 'AZE') - expect) <= 1.5, `${started} ${cash(c, 'AZE')} ${expect}`);
  }
});

test('alacak: alacakli farkli gunden islenirken de (geride kalmis kart) odenen tutar kaybolmaz; elle gov:settle tek borcluyu islerken alacakli alir', () => {
  const c = scene('2026-03-15');
  country('middle', { c, id: 'TUR' });
  country('rich', { c, id: 'AZE' });
  const twin = structuredClone(c.s);
  lendTo(c, 'TUR', { k: 'abcd', cur: 'TRY', amount: 6e10, rate: 12, lender: 'AZE' });
  for (const s of [c.s, twin]) s.govs.TUR = { ...s.govs.TUR, settledThrough: '2026-01-10' }; // borclu geride
  const solo = { ...c, s: twin };
  c.setDate('2026-04-20');
  const base = scene('2026-03-15');
  Object.assign(base.s, twin);
  base.setDate('2026-04-20');
  const months = 21 / 31 + 2 + 20 / 30;
  assert.ok(Math.abs(cash(c, 'AZE') - cash(base, 'AZE') - 6e8 * months) < 2, `${cash(c, 'AZE') - cash(base, 'AZE')} ${6e8 * months}`);
  assert.ok(solo);
  // elle isleme: yalniz borclu
  const e = scene('2026-03-15');
  country('middle', { c: e, id: 'TUR' });
  country('rich', { c: e, id: 'AZE' });
  lendTo(e, 'TUR', { k: 'abcd', cur: 'TRY', amount: 6e10, rate: 12, lender: 'AZE' });
  e.s.govs.TUR = { ...e.s.govs.TUR, settledThrough: '2026-02-15' };
  const before = cash(e, 'AZE');
  e.act('gov:settle', { ids: ['TUR'], through: '2026-03-15' });
  assert.ok(Math.abs(cash(e, 'AZE') - before - 6e8 * (13 / 28 + 15 / 31)) < 1.5);
  assert.equal(e.s.govs.AZE.settledThrough, '2026-03-15');
});

test('goc: istikrari kalmayan ulkeden komsulara; toplam nufus korunur, kartsiz komsunun payi yurt disina; ev sahibine yuk', () => {
  const c = four();
  write(c, 'SYR', (g) => ({ ...g, welfare: { ...g.welfare, stability: 'none' } }));
  for (const id of ['TUR', 'SYR', 'IRQ', 'GRC']) {
    write(c, id, (g) => ({ ...g, econ: { ...g.econ, popGrowth: 0 } }));
    c.act('gov:model', { id, action: 'pin', key: 'econ.popGrowth' });
  }
  const pop = (id) => govOf(c, id).econ.population;
  const was = Object.fromEntries(['TUR', 'SYR', 'IRQ', 'GRC'].map((id) => [id, pop(id)]));
  const r = c.act('session:update', { patch: { settings: { gameDate: '2026-04-02' } } });
  const { moves } = r.data.settle;
  const gone = was.SYR - pop('SYR');
  assert.ok(gone > 0 && gone <= Math.ceil(was.SYR * 0.005), `${gone}`);
  assert.equal(moves.filter((m) => m.from === 'SYR').reduce((n, m) => n + m.n, 0), gone);
  for (const id of ['TUR', 'IRQ']) assert.equal(pop(id) - was[id], moves.find((m) => m.to === id).n, id);
  assert.equal(pop('GRC'), was.GRC, 'komsu degil');
  const out = moves.find((m) => m.to === null);
  assert.ok(out && neighboursOf('SYR').length === 5, 'kartsiz komsular yurt disi');
  assert.equal(was.TUR + was.SYR + was.IRQ + was.GRC, pop('TUR') + pop('SYR') + pop('IRQ') + pop('GRC') + out.n);
  c.setDate('2028-04-02');
  assert.ok(govOf(c).model.guests > 0);
  const v = c.view();
  const g = structuredClone(govOf(c));
  delete g.model.guests;
  const w = econView({ ...g, id: 'TUR' }, c.ctx());
  assert.ok(v.money.parts.exp > w.money.parts.exp * 1.003, 'barinan multeciler gideri artirir');
  // (SPEC-v46 O14: yalniz dusus goc dogurur ve pay iki yilda yariya iner; iki yil sonraki yuk eskisinin ucte biri)
  // bagli olmayan komsu yalniz nufus alir
  const d = scene('2026-03-15');
  country('fragile', { c: d, id: 'SYR' });
  d.act('gov:update', { id: 'LBN', patch: { econ: { population: 5e6 }, baseIncome: 10 } });
  write(d, 'SYR', (x) => ({ ...x, welfare: { ...x.welfare, stability: 'none' } }));
  d.setDate('2026-04-01');
  assert.ok(govOf(d, 'LBN').econ.population > 5e6);
  assert.equal(govOf(d, 'LBN').settledThrough, '2026-04-01');
});

test('goc: savas yorgunlugu 60 ustunde; altinda ve etki 0 iken kimse gitmez; en cok binde bes', () => {
  const left = (score, x = 1) => {
    const c = four();
    write(c, 'TUR', (g) => ({ ...g, econ: { ...g.econ, popGrowth: 0 }, shocks: { war: { v: 15 * (10 ** (score / 52) - 1), at: '2026-04-01' } } }));
    if (x !== 1) impact(c, x);
    const r = c.act('session:update', { patch: { settings: { gameDate: '2026-04-01' } } });
    return ((r.data.settle.moves || []).filter((m) => m.from === 'TUR').reduce((n, m) => n + m.n, 0) / govOf(c).econ.population) * 1000;
  };
  assert.equal(left(55), 0);
  assert.ok(left(80) > 2 && left(80) < 5, `${left(80)}`);
  assert.ok(left(100) > 4.9 && left(100) <= 5.05);
  assert.equal(left(100, 0), 0);
});

test('etki ayari 0: ordu, yorgunluk, baglar ve goc ne hesaba girer ne karta yazilir (alacak ayardan bagimsiz); 2 iken paylar buyur', () => {
  const build = (x, full) => {
    const c = four();
    if (x !== 1) impact(c, x);
    write(c, 'SYR', (g) => ({ ...g, welfare: { ...g.welfare, stability: 'none' }, loans: [{ k: 'abcd', cur: 'USD', amount: 1e9, rate: 5, lender: 'TUR' }] }));
    if (!full) return c;
    unit(c, army(c, 'TUR'), 400000);
    write(c, 'TUR', (g) => ({ ...g, shocks: { war: { v: 100, at: '2026-03-15' } } }));
    setTies(c, [{ a: 'TUR', b: 'SYR', kind: 'sanction' }]);
    return c;
  };
  const off = build(0, true);
  const calm = build(0, false);
  assert.ok(off.view().money.parts.lend > 0);
  for (const id of ['TUR', 'SYR']) for (const k of ['g', 'pi', 'net', 'exports']) assert.ok(near(read(off, id)[k], read(calm, id)[k]), `${id} ${k}`);
  off.skip(3);
  calm.skip(3);
  for (const id of ['TUR', 'SYR']) for (const k of ['g', 'pi', 'net', 'budget', 'pop', 'exports']) assert.ok(near(read(off, id)[k], read(calm, id)[k]), `3 ay ${id} ${k}`);
  assert.equal(off.s.settings.ties[0].w, undefined, 'bag satirina da yazilmaz');
  const one = build(1, true);
  const two = build(2, true);
  assert.ok(two.view().calc.warFatigue > one.view().calc.warFatigue * 1.5);
  assert.ok(near(two.view().money.parts.army, 2 * one.view().money.parts.army, 0.05));
  const loss = (c) => 1 - read(c, 'SYR').exports / read(calm, 'SYR').exports;
  assert.ok(loss(two) > loss(one) * 1.5 && loss(one) > 0);
});

const norm = (c) => Object.fromEntries(Object.entries(c.s.govs).map(([id, g]) => {
  const x = structuredClone(g);
  for (const k of ['updatedAt', 'settleCarry', 'prev']) delete x[k];
  if (x.model) delete x.model.last;
  delete x.ledger; // kasa karsilastirilir; 365 gunluk satir defterin 300 satir tavanini asar
  return [id, x];
}));
function same(a, b, path = '') {
  for (const k of new Set([...Object.keys(a || {}), ...Object.keys(b || {})])) {
    const x = a[k];
    const y = b[k];
    if (x && typeof x === 'object') { same(x, y || {}, `${path}${k}.`); continue; }
    if (typeof x === 'number' && typeof y === 'number') {
      // kasa tam; kisi sayilari gunluk yuvarlama kadar (v39'dan beri); otekiler milyonda bir
      const tol = k === 'budget' ? Math.max(3, 1e-9 * Math.abs(x)) : /population|laborForce|employed|unemployed|subsistence|dependents|guests/.test(k) ? 400 : 1e-6 * Math.max(1, Math.abs(x));
      assert.ok(Math.abs(x - y) <= tol, `${path}${k}: ${x} | ${y}`);
    } else assert.equal(x, y, `${path}${k}`);
  }
}

test('zaman: 365 kez +1 gun = 12 kez +1 ay = bir kez +12 ay (ordu, yorgunluk, sarsinti, politika, yaptirim, alacak, goc ve isgal birlikte)', () => {
  const build = () => {
    const c = four();
    const a = army(c, 'TUR');
    const b = army(c, 'SYR');
    unit(c, a, 50000, [35, 39]);
    unit(c, b, 20000, [38, 33.5]);
    c.act('faction:relation', { a, b, relation: 'hostile' });
    facility(c, 'oil', 'SYR', [39, 35]);
    unit(c, a, 9000, [39, 35]);
    facility(c, 'port', 'SYR', [35.8, 35.5]);
    unit(c, a, 5, [35.2, 35.4], { category: 'warship' });
    setTies(c, [{ a: 'TUR', b: 'SYR', kind: 'sanction' }, { a: 'GRC', b: 'TUR', kind: 'trade' }]);
    unit(c, a, 200000, [35, 39.5]);
    write(c, 'SYR', (g) => ({ ...g, welfare: { ...g.welfare, stability: 'none' }, loans: [
      { k: 'aaaa', cur: 'USD', amount: 5e9, rate: 6, due: '2026-08-10', lender: 'TUR' }, { k: 'bbbb', cur: 'SYP', amount: 1e12, rate: 10, lender: 'GRC' }] }));
    write(c, 'GRC', (g) => ({ ...g, loans: [{ k: 'cccc', cur: 'EUR', amount: 1e9, rate: 3, lender: 'IRQ' }] }));
    lose(c, { dead: 20000, wounded: 10000, civilians: 4000 }, {}, 'SYR');
    shake(c, 'crisis', 45, 'TUR');
    c.top({ policy: { tax: 1, spend: -1 } }, 'IRQ');
    // bir kart v41 oncesi: capasi bu ilerlemede yazilir
    write(c, 'IRQ', (g) => { const { army: _a, ...anc } = g.model.anc; return { ...g, model: { ...g.model, anc } }; }); // eslint-disable-line no-unused-vars
    assert.deepEqual([...world(c).siege.map.values()].sort(), ['blockaded', 'occupied']);
    return c;
  };
  const one = build();
  one.setDate('2027-03-15');
  const months = build();
  for (let i = 1; i <= 12; i++) months.setDate(addM('2026-03-15', i));
  const days = build();
  for (let i = 1; i <= 365; i++) days.setDate(addDays('2026-03-15', i));
  same(norm(one), norm(months));
  same(norm(one), norm(days));
  assert.deepEqual(one.s.settings, months.s.settings);
  assert.deepEqual(one.s.settings, days.s.settings);
  assert.ok(one.s.settings.ties.every((t) => t.w > 0 && t.w < 1), 'buyukluk payi yazilir');
});

test('zaman katmani ve econView ayni: bir gunluk islemenin aylik karsiligi ekrandaki nettir; dokum toplamlari tutar (butun yeni baglar acik)', () => {
  const c = four('2026-04-01');
  unit(c, army(c, 'TUR'), 250000);
  setTies(c, [{ a: 'TUR', b: 'SYR', kind: 'sanction', w: 0.9 }]);
  lose(c, { dead: 20000, civilians: 2000 });
  shake(c, 'crisis', 40);
  c.top({ policy: { tax: 1, spend: 2 }, parties: [{ name: 'A', support: 70, inGov: true }] });
  write(c, 'TUR', (g) => ({ ...g, model: { ...g.model, guests: 400000 } }));
  const v = c.view();
  const r = settleCard({ ...govOf(c), id: 'TUR' }, { to: '2026-04-02', fx: c.s.settings.fx, world: world(c).of('TUR') });
  assert.ok(Math.abs((r.amount + (r.card.settleCarry || 0)) * 30 - v.money.monthly) <= 30, `${r.amount * 30} ${v.money.monthly}`);
  for (const [k, row] of Object.entries(v.why)) assert.ok(near(whySum(row), whyValue(row), 1e-9), `${k}: ${whySum(row)} ${whyValue(row)}`);
  for (const id of ['B51', 'B54', 'B58', 'B61', 'B64']) assert.ok(v.why['econ.gdpGrowth'].links.some((l) => l.id === id), id);
});

test('basarim: 40 ulke x 120 ay; hepsi bagli, baglar, alacaklar, ordular ve yorgunlukla 1,5 sn altinda', () => {
  const codes = ['TUR'];
  for (let i = 0; i < codes.length && codes.length < 40; i++) for (const n of neighboursOf(codes[i])) if (!codes.includes(n) && codes.length < 40) codes.push(n);
  const c = scene(D);
  codes.forEach((id, i) => country(KINDS[i % 3], { c, id, cur: 'USD' }));
  const f = army(c, codes[0]);
  for (let i = 0; i < 60; i++) unit(c, f, 1000 + i, [30 + i / 10, 40]);
  setTies(c, codes.slice(1).map((b, i) => ({ a: codes[0], b, kind: i % 2 ? 'trade' : 'sanction' })));
  codes.forEach((id, i) => {
    lose(c, { dead: 40000, civilians: 10000 }, {}, id);
    lendTo(c, id, { k: 'abcd', cur: 'USD', amount: 1e9, rate: 4, lender: codes[(i + 1) % codes.length] });
  });
  const raw = structuredClone(c.s);
  let best = Infinity;
  for (let i = 0; i < 4 && best > 1500; i++) {
    Object.assign(c.s, structuredClone(raw));
    const t = performance.now();
    c.setDate(addM(D, 120));
    best = Math.min(best, performance.now() - t);
  }
  console.log(`# olcum: 40 ulke x 120 ay ${Math.round(best)} ms`);
  assert.ok(best < 1500, `${best} ms`);
});
