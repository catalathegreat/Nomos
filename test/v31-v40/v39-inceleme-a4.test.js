// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v39 4.3: bagimsiz incelemenin buldugu baglantilar
// (docs/denetim/v39-2026-12-15/inceleme-a4.md). Butun rakamlar komitenin kurgusudur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../yardimcilar/v25-komutanlik-ortak.js'; // sahte DOM (hazir profiller public/js/gov-model.js'te)
import { econView, modelAnchors, rebaseCard, syncAnchors, whySum, whyValue } from '../../shared/econ-link.js';
import { settleCard } from '../../shared/econ-time.js';
import { normalizeFx, applyShock } from '../../shared/fx.js';
import { normalizeGov, GOV_FIELDS, FIELD_SECTIONS, LEVEL_KEYS } from '../../shared/gov.js';

const M = await import('../../public/js/gov-model.js');
const D = '2026-03-01';
const FX = normalizeFx({ rates: { TRY: { perUsd: 40 } } });
const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps * Math.max(1, Math.abs(a), Math.abs(b));
const view = (c, date = D, fx = FX) => econView(c, { fx, gameDate: date });
const open = (c) => normalizeGov({ ...c, model: modelAnchors(c, { fx: FX, gameDate: D }) }, 'TUR');
const run = (c, to, fx = FX) => normalizeGov(settleCard(c, { to, fx }).card, 'TUR');
const put = (c, k, v) => { const [s, f] = k.split('.'); return { ...c, [s]: { ...c[s], [f]: v } }; };
const at = (c, k) => { const [s, f] = k.split('.'); return c[s] ? c[s][f] : undefined; };
function card(kind = 'middle') {
  const { model: _m, ...patch } = M.setupPatch({ kind, size: 'm', currency: 'TRY', perUsd: 40 });
  return open(normalizeGov({ id: 'TUR', ...patch, settledThrough: D, relations: [{ name: 'A', score: 6 }] }, 'TUR'));
}

test('B13: buyumeyi elle degistirmek issizligi de oynatir (yalniz bag paylari degil)', () => {
  const c = card();
  const a = view(c);
  const b = view(put(c, 'econ.gdpGrowth', c.econ.gdpGrowth - 3));
  assert.ok(Math.abs(b.calc.unemploymentRate - a.calc.unemploymentRate - 1.2) < 1e-5, `${a.calc.unemploymentRate} → ${b.calc.unemploymentRate}`);
  assert.ok(b.card.econ.employed < a.card.econ.employed && b.money.parts.inc < a.money.parts.inc);
  // tesis etkisi de ayni yoldan gecer
  const f = econView(c, { fx: FX, gameDate: D, contribs: [{ id: 'f1', section: 'econ', key: 'gdpGrowth', amount: 1, factor: 1 }] });
  assert.ok(f.calc.unemploymentRate < a.calc.unemploymentRate);
});

test('B37: is gucu artinca vergi geliri dusmez; calisma cagi payi ve kayitli calisan dusunce duser', () => {
  const c = card();
  const inc = (k, f) => view(put(c, k, at(c, k) * f)).money.parts.inc;
  const base = view(c).money.parts.inc;
  assert.ok(inc('econ.laborForce', 1.2) >= base, 'is gucu artisi geliri dusuruyor');
  assert.ok(inc('econ.laborForce', 0.8) <= base, 'is gucu azalisi geliri artiriyor');
  assert.ok(inc('people.age15to64', 0.9) < base);
  assert.ok(inc('econ.employed', 0.9) < base);
});

// SPEC-v40 E-01, E-06 ile bilincli guncellendi: ithalat kaybi da buyumeyi dusurur (B41), artisi pay vermez; gumruk ihracati azaltir (B47)
test('B40, B41: ihracat, ithalat, limanlar, imalat ve dis iliskiler buyumeye ulasir; kur payi karismaz', () => {
  const c = card();
  const g = (x, fx) => view(x, D, fx).card.econ.gdpGrowth;
  const base = g(c);
  // ihracat GSYIH'nin %25'i: %10 artis 2,5 puan, buyume +0,25
  assert.ok(near(g(put(c, 'econ.exports', c.econ.exports * 1.1)) - base, 0.25, 1e-6));
  assert.ok(g(put(c, 'econ.imports', c.econ.imports * 0.9)) < base);
  assert.ok(g(put(c, 'econ.imports', c.econ.imports * 1.1)) <= base);
  for (const k of ['welfare.portAccess', 'welfare.mining', 'welfare.manufacturing']) {
    assert.ok(g(put(c, k, LEVEL_KEYS[LEVEL_KEYS.indexOf(at(c, k)) - 1])) < base, k);
  }
  assert.ok(g({ ...c, relations: [{ name: 'A', score: 1 }] }) < base, 'dis iliskiler');
  const row = view({ ...c, relations: [{ name: 'A', score: 1 }] }).why['econ.gdpGrowth'];
  assert.ok(row.links.some((l) => l.id === 'B40' && l.v < 0));
  // kur soku (SPEC 4.8: buyume yalniz enflasyonla duser) bu bagi oynatmaz; gumruk ihracattan gecer
  const b40 = (x, fx) => view(x, D, fx).why['econ.gdpGrowth'].links.find((l) => l.id === 'B40').v;
  assert.equal(b40(c, applyShock(FX, 'TRY', -20, D)), 0);
  assert.ok(b40(put(c, 'econ.tariff', 30)) < 0);
});

test('B40 ve B13: acilis, bos alanin dolmasi ve Yeni denge hicbir seyi oynatmaz', () => {
  const c = card();
  for (const r of Object.values(view(c).why)) for (const l of r.links) assert.equal(l.v, 0, l.id);
  // bes yil sonra, liman ve faiz sapmisken, ihracat ile buyume ilk kez dolar
  const late = '2031-03-01';
  const ctx = { fx: FX, gameDate: late };
  let z = card();
  for (const k of ['exports', 'imports', 'gdpGrowth']) { z = { ...z, econ: { ...z.econ } }; delete z.econ[k]; }
  const { model: _m, ...plain } = z;
  z = run(put(put(open(plain), 'welfare.portAccess', 'none'), 'econ.tariff', 25), late);
  const before = view(z, late);
  const filled = syncAnchors(z, { ...z, econ: { ...z.econ, exports: 9e11, imports: 8e11, gdpGrowth: 2 } }, ctx);
  const v = view(filled, late);
  assert.ok(near(v.card.econ.exports, 9e11, 1e-9) && near(v.card.econ.imports, 8e11, 1e-9), 'yazildigi gibi gorunur');
  assert.ok(near(v.card.econ.gdpGrowth, 2, 1e-6), `buyume ${v.card.econ.gdpGrowth}`);
  assert.ok(Math.abs(v.calc.unemploymentRate - before.calc.unemploymentRate) < 1e-4);
  // Yeni denge
  const moved = put(put(card(), 'econ.exports', 1e12), 'econ.gdpGrowth', 1);
  const a = view(moved);
  const b = view(normalizeGov(rebaseCard(moved, { fx: FX, gameDate: D }), 'TUR'));
  for (const k of FIELD_SECTIONS.flatMap((s) => GOV_FIELDS[s].map((f) => `${s}.${f.key}`))) {
    const [x, y] = [at(a.card, k), at(b.card, k)];
    assert.ok(typeof x === 'number' ? near(x, y, 1e-6) : x === y, `${k}: ${x} → ${y}`);
  }
  for (const r of Object.values(b.why)) { assert.ok(near(whySum(r), whyValue(r))); for (const l of r.links) assert.ok(Math.abs(l.v) < 1e-6, l.id); }
});

test('bos ucret alani yillar sonra dolunca sok olmaz: ucretler o gunun duzeyinde denge sayilir', () => {
  const late = '2031-03-01';
  const ctx = { fx: FX, gameDate: late };
  for (const ks of [['avgWage'], ['minWage'], ['minWage', 'avgWage']]) {
    let c = card('fragile');
    c = { ...c, econ: { ...c.econ } };
    for (const k of ks) delete c.econ[k];
    const { model: _m, ...plain } = c;
    c = run(open(plain), late);
    assert.ok(c.model.wage > 2, 'ucret endeksi buyudu');
    const a = view(c, late);
    const typed = Object.fromEntries(ks.map((k) => [k, k === 'avgWage' ? 40000 : 18000]));
    const b = view(syncAnchors(c, { ...c, econ: { ...c.econ, ...typed } }, ctx), late);
    for (const k of ks) assert.ok(near(b.card.econ[k], typed[k], 1e-9), `${k} ${b.card.econ[k]}`);
    assert.ok(near(a.card.econ.inflation, b.card.econ.inflation, 1e-6), `${ks}: enflasyon ${a.card.econ.inflation} → ${b.card.econ.inflation}`);
    assert.ok(Math.abs(a.calc.unemploymentRate - b.calc.unemploymentRate) < 1e-4, `${ks}: issizlik`);
    assert.ok(near(b.calc.purchasingPower, 1, 1e-4), `${ks}: alim gucu ${b.calc.purchasingPower}`);
    assert.equal(b.eq['welfare.workingConditions'], a.eq['welfare.workingConditions'], `${ks}: calisma kosullari`);
  }
});

test('nufus alani bosken de 30 kez +1 gun = bir kez +1 ay (nufus artisi dolu)', () => {
  const c0 = card('fragile');
  const { population: _p, ...econ } = c0.econ;
  const { model: _m, ...plain } = { ...c0, econ: { ...econ, dependents: 12e6 } };
  const c = put(open(plain), 'econ.employed', 9e6);
  const once = run(c, '2026-06-01');
  let daily = c;
  for (let i = 1; i <= 92; i++) daily = run(daily, new Date(Date.UTC(2026, 2, 1 + i)).toISOString().slice(0, 10));
  assert.equal(daily.settledThrough, '2026-06-01');
  assert.ok(near(once.econ.budget, daily.econ.budget, 1e-7), `${once.econ.budget} ${daily.econ.budget}`);
  assert.ok(near(once.model.pop, daily.model.pop, 1e-9));
});

test('bant capasi: acilista bos kalan kasa sonradan sok sayilmaz; faiz alaninin dolmasi faiz yuku bandini sicratmaz', () => {
  const c0 = card('fragile');
  const econ = { ...c0.econ };
  delete econ.budget;
  delete econ.interestRate;
  const { model: _m, ...plain } = { ...c0, econ, baseExpense: c0.baseIncome * 1.5 };
  const c = run(open(plain), '2026-05-01');
  assert.equal(c.model.anc.b.cash, undefined);
  const ctx = { fx: FX, gameDate: '2026-05-01' };
  const eq = (x) => view(x, '2026-05-01').eq;
  // ilgisiz bir alan degisince kasa bandi o gunun durumuyla capalanir
  const n = syncAnchors(c, put(c, 'econ.debtLimit', 1e12), ctx);
  assert.deepEqual(eq(n), eq(c));
  assert.equal(n.model.anc.b.cash, 2);
  const f = syncAnchors(n, put(n, 'econ.interestRate', 60), ctx);
  assert.deepEqual(eq(f), eq(n), 'ilk kez yazilan faiz denge sayilir');
  assert.ok(Object.values(eq(put(f, 'econ.interestRate', 5))).every(Number.isFinite));
});

test('tutar yazimi: bir milyonun alti tam ("$100.000"), ustu kisa; binden buyukte kurus yok, kucukte iki basamak', () => {
  const sp = (x) => x.replace(/[\u00a0\u202f]/g, ' ');
  assert.equal(sp(M.moneyText(100000, '$')), '$100.000');
  assert.equal(sp(M.moneyText(999999, '₺')), '₺999.999');
  assert.equal(sp(M.moneyText(4e6, '₺')), '₺4 Mn');
  assert.equal(sp(M.signedMoney(-19999.67, '₺')), '-₺20.000');
  assert.equal(sp(M.moneyText(12.346, '$')), '$12,35');
});

// ---------------------------------------------------------------- tarayici denemesinde bulunanlar (16 Ara): yari dolu eski kart

// v38'den gelen gibi: gelir, gider ve enflasyon var, GSYIH yok
const bare = () => open(normalizeGov({ id: 'TUR', currency: 'TRY', econ: { inflation: 20, budget: 5e6 }, baseIncome: 900000, baseExpense: 900000, settledThrough: D }, 'TUR'));

test('GSYIH bosken gelir de gider gibi fiyatlari izler: enflasyon dengeli butceyi eritmez; 365 kez +1 gun = bir kez +1 yil', () => {
  const c = bare();
  assert.equal(view(c).money.monthly, 0);
  const end = '2027-03-01';
  const one = run(c, end);
  const v = view(one, end);
  assert.ok(v.money.parts.inc > 900000 * 1.15 && near(v.money.parts.inc, v.money.parts.exp), `${v.money.parts.inc} / ${v.money.parts.exp}`);
  assert.ok(Math.abs(one.econ.budget - 5e6) <= 2, String(one.econ.budget));
  let day = c;
  const d = new Date(`${D}T00:00:00Z`);
  while (d.toISOString().slice(0, 10) < end) { d.setUTCDate(d.getUTCDate() + 1); day = run(day, d.toISOString().slice(0, 10)); }
  assert.ok(Math.abs(day.econ.budget - one.econ.budget) <= 20, `${day.econ.budget} / ${one.econ.budget}`);
  // dengesiz butce: kapali bicim ile gun gun ayni (gelir endeksi de kapali bicimde)
  const u = normalizeGov({ ...c, baseIncome: 1500000 }, 'TUR');
  let a = u;
  for (const x of ['2026-03-08', '2026-03-20', '2026-04-01', '2026-06-17', end]) a = run(a, x);
  const b = run(u, end);
  assert.ok(near(a.econ.budget, b.econ.budget, 1e-4), `${a.econ.budget} / ${b.econ.budget}`);
});

test('GSYIH yillar sonra ilk kez girilince gelir sicramaz; model kapali kartta gelir degismez', () => {
  const end = '2029-03-01';
  const z = run(bare(), end);
  const before = view(z, end).money.parts.inc;
  const filled = syncAnchors(z, put(z, 'econ.gdp', 1e9), { fx: FX, gameDate: end });
  const after = view(filled, end).money.parts.inc;
  assert.ok(near(before, after, 1e-6), `${before} → ${after}`);
  // dis ticaret doluyken de: ekrandaki ihracat, ithalat, aylik net ve buyume yerinde kalir; fiyat dort kati asmis olsa bile
  for (const [inf, to] of [[20, end], [60, '2031-03-01']]) {
    const t0 = open(normalizeGov({ id: 'TUR', currency: 'TRY', econ: { inflation: inf, budget: 5e6, exports: 2e8, imports: 3e8, tariff: 5, gdpGrowth: 3 }, baseIncome: 900000, baseExpense: 900000, settledThrough: D }, 'TUR'));
    const y = run(t0, to);
    const a = view(y, to);
    const b = view(syncAnchors(y, put(y, 'econ.gdp', 1e9), { fx: FX, gameDate: to }), to);
    assert.equal(b.card.econ.gdp, 1e9);
    for (const k of ['exports', 'imports', 'gdpGrowth', 'inflation']) assert.ok(near(a.card.econ[k], b.card.econ[k], 1e-6), `${inf} ${k}: ${a.card.econ[k]} → ${b.card.econ[k]}`);
    assert.ok(Math.abs(a.money.monthly - b.money.monthly) <= 1e-6 * a.money.parts.inc, `${inf}: net ${a.money.monthly} → ${b.money.monthly}`);
  }
  const { model: _m, ...off } = bare();
  assert.equal(view(off).money.parts.inc, 900000);
});

test('dokum kalemleri toplandiginda ekrandaki nete tutar; egilim etkin deger tabandan farkliyken "taban a -> b" yazar', () => {
  const sp = (s) => s.replace(/[  ]/g, ' ');
  assert.equal(sp(M.netItemText(-1314646, -39964, 'P')), '-P1,315 Mn');
  assert.equal(sp(M.netItemText(246e9, -1e9, '₺')), '+₺246 Mr');
  assert.equal(sp(M.netItemText(900000, -39964, 'P')), '+P900.000');
  assert.equal(sp(M.netItemText(-1314646, 0, 'P')), '-P1.314.646');
  const f = GOV_FIELDS.econ.find((x) => x.key === 'inflation');
  const tr = M.trendOf({ 'econ.inflation': 6.5 }, 'econ', 'inflation', 8.1);
  assert.equal(sp(M.trendText(f, tr, '', { section: 'econ', key: 'inflation', now: 8.1, shown: 13.5 })), 'taban %6,5 → %8,1');
  assert.equal(sp(M.trendText(f, tr, '', { section: 'econ', key: 'inflation', now: 8.1, shown: 8.1 })), 'önce %6,5 (+1,6 puan)');
});
