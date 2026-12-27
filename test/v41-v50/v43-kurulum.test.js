// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v43 2.3, 2.4, 3, 4.1, 4.3: gercek ulkelerin kurulumu, yenileme ve
// doldurma, acilis acigi, kaynagin gizliligi, geri al, sablon, toprak ve birlesme. Gercek applyOp.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { scene, addM, addDays } from '../yardimcilar/v41-ortak.js';
import { applyOp, makeProfile } from '../../server/ops.js';
import { createHistory, captureHistory } from '../../server/undo.js';
import { buildFullState, captureState } from '../../server/realtime.js';
import { templateFromSession } from '../../server/template.js';
import { filterStateFor } from '../../shared/visibility.js';
import { PUBLIC_VIEWER } from '../../shared/public-viewer.js';
import { FILL_CASH } from '../../shared/gov-real.js';
import { loadCountryNames } from '../../server/country-names.js';
import { normalizeGov, normalizeReal, redactGov, govBytes, GOV_BYTES_MAX, LEVEL_KEYS } from '../../shared/gov.js';
import { debtRateOf, modelOf } from '../../shared/econ-link.js';

loadCountryNames();
const D = '2026-01-01';
const ALL = Object.keys(JSON.parse(fs.readFileSync(new URL('../../public/data/ulke-verisi.json', import.meta.url), 'utf8')).ulkeler).filter((id) => id !== 'CHI' && id !== 'GIB');
const copy = (x) => JSON.parse(JSON.stringify(x));
const near = (a, b, e = 1e-9, note = '') => assert.ok(Math.abs(a - b) <= Math.abs(b) * e + 1, `${note} ${a} ~ ${b}`);
const setup = (ids, extra = {}, date = D) => { const c = scene(date); c.act('gov:setup', { list: ids.map((id) => ({ id, kind: 'real', ...extra })) }); return c; };
const real = (c, list) => c.act('gov:setup', { list: list.map(([id, extra]) => ({ id, kind: 'real', ...extra })) });
const stab = (v) => LEVEL_KEYS.indexOf((v.card.welfare || {}).stability);
const rejects = (c, fn, re) => { const before = JSON.stringify(c.s.govs); assert.throws(fn, re); assert.equal(JSON.stringify(c.s.govs), before); };

test('kurulum: resmi alanlar, kaynak kaydi, bos kalan alanlar; istemciden sayi alinmaz', () => {
  const c = scene(D);
  c.act('gov:setup', { list: [{ id: 'TUR', kind: 'real', size: 'l', tune: { gdp: 5, inflation: 3 }, real: { f: {} } }, { id: 'SYR', kind: 'middle', size: 'm' }] });
  const { TUR, SYR } = c.s.govs;
  assert.equal(TUR.econ.inflation, 34.9);
  assert.equal(TUR.econ.population, 85878556);
  assert.equal(TUR.currency, 'TRY');
  assert.deepEqual([TUR.real.at, TUR.real.set], [D, '2026-12-17']);
  assert.deepEqual(TUR.real.f['econ.inflation'], [34.881, 2025, 2]);
  assert.equal(TUR.real.fill, undefined);
  for (const k of ['budget', 'minWage', 'debtLimit']) assert.equal(TUR.econ[k], undefined, k);
  assert.equal(SYR.real, undefined);
  assert.equal(TUR.relations, undefined, 'notr iliski yazilmaz (SPEC-v46 O1)');
  assert.equal(JSON.stringify(normalizeGov(TUR, 'TUR')), JSON.stringify(TUR), 'yukleme bayt bayt ayni');
  const v = c.view('TUR');
  assert.deepEqual([v.card.econ.inflation, v.card.econ.gdpGrowth], [34.9, 3.6]);
});

test('verisi olmayan ulke ve devlet ogesi reddedilir, hicbir sey yazilmaz; kuru olmayan ulke dolarla kurulur', () => {
  const c = scene(D);
  rejects(c, () => real(c, [['TUR'], ['TWN']]), /resmi veri yok/);
  assert.deepEqual(real(c, [['PRK'], ['DEU']]).data.usd, ['PRK']);
  assert.deepEqual([c.s.govs.PRK.currency, c.s.govs.DEU.currency], ['USD', 'EUR']);
});

test('acik veren ulke: ilk gun aylik net sifir, yeni borc kendi satiri; fazla verende yok; borcu bilinmeyende yalniz kasa', () => {
  const c = setup(['USA', 'NOR', 'ISR']);
  const usa = c.view('USA');
  assert.ok(Math.abs(usa.money.monthly) < 1e-6 * usa.money.parts.inc);
  assert.ok(usa.money.parts.fin > 0);
  assert.ok(Math.abs(c.s.govs.USA.model.anc.fin * 100 - (24.433 - 17.523)) < 0.01, 'acik GSYIH payi');
  assert.equal(c.s.govs.NOR.model.anc.fin, undefined);
  assert.equal(c.view('NOR').money.parts.fin, undefined);
  assert.ok(c.view('NOR').money.monthly > 0);
  const { debt } = c.s.govs.USA.econ;
  c.setDate(addDays(D, 20));
  assert.equal(c.s.govs.USA.econ.debt, debt, 'ay icinde alinan borc kartta birikir');
  const { raised } = c.s.govs.USA.model;
  assert.ok(raised > 0);
  assert.equal(c.view('USA').calc.totalDebt, debt + raised, 'toplam borc hemen gorur');
  c.setDate(addM(D, 1));
  assert.equal(c.s.govs.USA.model.raised, undefined);
  near(c.s.govs.USA.econ.debt - debt, usa.money.parts.fin, 0.01, 'ay basinda ic borca girer');
  // SPEC-v46 K4: ic borcu bilinmeyen ulkede alinan borc "başından beri" toplaminda kalir, ic borc alani bos
  assert.equal(c.s.govs.ISR.econ.debt, undefined);
  assert.ok(c.s.govs.ISR.model.raised > 0);
  assert.equal(c.view('ISR').calc.sinceStart, c.s.govs.ISR.model.raised);
  // kasasi olan ayni ulkelerde acik borcla kapanir, kasa yerinde kalir
  const f = setup(['USA', 'ISR']);
  for (const id of ['USA', 'ISR']) f.act('gov:update', { id, set: { 'econ.budget': 1e12 } });
  f.setDate(addM(D, 1));
  near(f.s.govs.USA.econ.budget, 1e12, 1e-3);
  near(f.s.govs.USA.econ.debt - debt, usa.money.parts.fin, 0.01);
  near(f.s.govs.ISR.econ.budget, 1e12, 1e-3);
  near(f.s.govs.ISR.model.raised, c.s.govs.ISR.model.raised, 0.01);
});

test('SPEC-v44 9, SPEC-v46 1: bos kasa masa tutar verene kadar bos kalir; afet ve vadesi gelen borc ic borca gecer; tutar verince aylik net birikir', () => {
  const ids = ['TUR', 'NOR'];
  const [c, d] = [setup(ids), setup(ids)];
  for (const x of [c, d]) {
    x.act('gov:update', { id: 'TUR', set: { [`loans.${x.s.govs.TUR.loans[0].k}.due`]: addDays(D, 40) } });
    x.act('gov:crisis', { start: [{ kind: 'disaster', size: 3, targets: ['TUR'] }] });
    assert.equal(x.s.govs.TUR.econ.budget, undefined, 'afet');
  }
  const debt = c.s.govs.TUR.econ.debt;
  c.setDate(addM(D, 3));
  for (let x = D; x < addM(D, 3);) { x = addDays(x, 1); d.setDate(x); }
  for (const x of [c, d]) for (const id of ids) {
    assert.equal(x.s.govs[id].econ.budget, undefined, id);
    assert.equal(x.s.govs[id].settleCarry, undefined);
    assert.equal(JSON.stringify(x.s.govs[id]).includes('null'), false);
  }
  assert.ok(c.s.govs.TUR.econ.debt > debt * 1.5, 'anapara ic borca gecti');
  assert.ok(!(c.s.govs.TUR.loans || []).length);
  near(d.s.govs.TUR.econ.debt, c.s.govs.TUR.econ.debt, 1e-6, 'gun gun ayni');
  assert.equal(c.view('TUR').bands.cash ?? null, null, 'bos kasa uyari vermez');
  c.act('gov:update', { id: 'NOR', set: { 'econ.budget': 0 } });
  c.setDate(addM(D, 4));
  assert.ok(c.s.govs.NOR.econ.budget > 0, 'tutar verilince aylik net birikir');
});

test('zaman bolunmesi: gun gun ilerlemek ay ay ilerlemekle ayni (uc ay)', () => {
  const ids = ['USA', 'UKR', 'LBN', 'TUR', 'VEN', 'TUV'];
  for (const extra of [{}, { fill: true }]) {
    const [a, b] = [setup(ids, extra), setup(ids, extra)];
    for (let m = 1; m <= 3; m++) a.setDate(addM(D, m));
    for (let d = D; d < addM(D, 3);) { d = addDays(d, 1); b.setDate(d); }
    for (const id of ids) {
      const [x, y] = [a.s.govs[id], b.s.govs[id]];
      near(y.econ.gdp, x.econ.gdp, 1e-6, id); // 10 bin kisilik Tuvalu'da gun gun yuvarlanan nufus (v39'dan beri)
      near(y.econ.debt || 0, x.econ.debt || 0, 1e-9, `${id} borc`);
      assert.ok(Math.abs((x.econ.budget || 0) - (y.econ.budget || 0)) < x.econ.gdp * (id === 'TUV' ? 2e-4 : 1e-6), `${id} kasa ${x.econ.budget} ${y.econ.budget}`);
      for (const k of ['price', 'trend', 'debtRate']) assert.ok(Math.abs((x.model[k] ?? 1) - (y.model[k] ?? 1)) < 1e-9, `${id} ${k}`);
      assert.deepEqual(y.model.off, x.model.off, id);
    }
  }
});

// SPEC-v43 3 olcutu. Doldurulan ulkede bos alanlar oyun degeridir (Somali'de kirilgan tipin kasasi erir): orada yalniz ilk ay ve odeyememe
test('olcut: verisi olan butun ulkeler olaysiz 36 ay: odeyemeyen yok; istikrar, buyume ve enflasyon yerinde', () => {
  for (const fill of [false, true]) {
    const c = setup(ALL, fill ? { fill } : {});
    const now = () => new Map(ALL.map((id) => [id, c.view(id)]));
    const v0 = now();
    for (const m of [1, 12, 24, 36]) {
      c.setDate(addM(D, m));
      for (const [id, v] of now()) {
        const a = v0.get(id);
        const note = `${id} ${m}. ay${fill ? ' dolu' : ''}`;
        assert.equal(c.s.govs[id].settledThrough, addM(D, m), `${note}: islendi`);
        assert.equal(v.calc.defaultMonths, undefined, `${note}: odeyemez`);
        if (fill && m > 1) continue;
        assert.equal(stab(v), stab(a), `${note}: istikrar`);
        for (const k of ['gdpGrowth', 'inflation']) {
          if (a.card.econ[k] !== undefined) assert.ok(Math.abs(v.card.econ[k] - a.card.econ[k]) <= 0.1, `${note}: ${k} ${a.card.econ[k]} -> ${v.card.econ[k]}`);
        }
      }
    }
    for (const id of ALL) assert.ok(govBytes(c.s.govs[id]) < GOV_BYTES_MAX, id);
  }
});

test('resmi geliri bilinmeyen ulke eksi kasada odeyemez sayilmaz; kasa capasi olmayan ulkede istikrari yalniz odeyememe oynatir', () => {
  const c = setup(['NGA', 'TUR']);
  c.act('gov:ledger', { id: 'NGA', amount: -1e15 });
  assert.equal(c.view('NGA').calc.defaultMonths, undefined);
  const { inc } = c.view('TUR').money.parts;
  c.act('gov:ledger', { id: 'TUR', amount: -inc });
  assert.equal(c.view('TUR').eq['welfare.stability'], 0);
  c.act('gov:ledger', { id: 'TUR', amount: -inc * 20 });
  assert.ok(c.view('TUR').calc.defaultMonths > 6);
  assert.ok(c.view('TUR').eq['welfare.stability'] < 0);
});

test('faiz: borcun ortalama faizi politika faizine degil onunla ayni yonde oynar', () => {
  const c = setup(['TUR']);
  const rate = () => debtRateOf(modelOf(c.s.govs.TUR));
  const r0 = rate();
  c.setDate(addM(D, 6));
  assert.ok(Math.abs(rate() - r0) < 1e-9, 'olaysiz sabit');
  c.act('gov:update', { id: 'TUR', set: { 'econ.interestRate': 67.6 } });
  c.setDate(addM(D, 18));
  assert.ok(rate() > r0 + 2 && rate() < r0 + 3, `${r0} -> ${rate()}`);
  c.act('gov:model', { id: 'TUR', action: 'rebase' });
  const r1 = rate();
  c.setDate(addM(D, 36));
  assert.ok(rate() > r1 && rate() < r0 + 10.01, 'yeni dengeden sonra ayni hedefe gider');
});

test('petrol soku: resmi petrol geliri olan ulke kazanir, alici kaybeder', () => {
  const ids = ['SAU', 'NOR', 'TUR', 'EGY'];
  const c = setup(ids);
  const was = ids.map((id) => c.view(id));
  c.act('gov:crisis', { start: [{ kind: 'oil', size: 3, targets: [] }] });
  ids.forEach((id, i) => {
    const sign = i < 2 ? 1 : -1;
    const v = c.view(id);
    assert.equal(Math.sign(v.card.econ.gdpGrowth - was[i].card.econ.gdpGrowth), sign, id);
    if (v.money.parts.inc) assert.equal(Math.sign(v.money.monthly - was[i].money.monthly), sign, `${id} net`);
  });
});

test('doldurma (kurulmus ulke): yalniz bos alanlar; net, buyume, enflasyon ve dereceler oynamaz', () => {
  for (const id of ['TUR', 'ISR', 'NGA', 'PRK', 'USA', 'SOM']) {
    const c = setup([id, 'DEU']);
    c.setDate(addM(D, 4));
    const old = copy(c.s.govs[id]);
    const a = c.view(id);
    assert.deepEqual(real(c, [[id, { fill: true }]]).data.updated, [id]);
    const g = c.s.govs[id];
    for (const s of ['econ', 'welfare', 'health', 'people']) for (const [k, v] of Object.entries(old[s] || {})) assert.equal(g[s][k], v, `${id} ${k}`);
    assert.deepEqual(g.real.f, old.real.f);
    const v = c.view(id);
    assert.ok(v.money.monthly >= a.money.monthly - Math.abs(v.money.parts.inc) * 1e-6, `${id} net ${a.money.monthly} -> ${v.money.monthly}`);
    for (const k of ['gdpGrowth', 'inflation']) if (a.card.econ[k] !== undefined) assert.ok(Math.abs(v.card.econ[k] - a.card.econ[k]) < 1e-6, `${id} ${k}`);
    for (const [k, x] of Object.entries(v.eq)) assert.equal(x, 0, `${id} ${k}: dolan alan dereceyi oynatmaz`);
    const born = setup([id], { fill: true }).s.govs[id].real.fill;
    const usual = (l) => l.filter((k) => k !== 'econ.budget').sort(); // kasa ilk ay islenince sayi oldu
    assert.deepEqual(usual(g.real.fill), usual(born), `${id}: kurulustaki doldurmayla ayni alanlar`);
    const again = JSON.stringify(c.s.govs);
    real(c, [[id, { fill: true }]]);
    assert.equal(JSON.stringify(c.s.govs), again, 'ikinci kez bir sey degismez');
    c.setDate(addM(D, 5));
    assert.equal(stab(c.view(id)), stab(v), id);
  }
});

test('tek manset doldurma: yalniz istenen alan yazilir ve oyun degeri diye isaretlenir; olaysiz ay hicbir dereceyi oynatmaz', () => {
  for (const [id, key] of [['TUR', 'econ.budget'], ['NGA', 'econ.budget'], ['PRK', 'econ.gdp'], ['TKM', 'econ.inflation'], ['CUW', 'welfare.stability']]) {
    const c = setup([id, 'DEU']);
    const old = copy(c.s.govs[id]);
    const a = c.view(id);
    assert.deepEqual(real(c, [[id, { fill: [key] }]]).data.updated, [id]);
    const g = copy(c.s.govs[id]);
    const [s, k] = key.split('.');
    assert.notEqual(g[s][k], undefined, id);
    assert.deepEqual(g.real, { ...old.real, fill: [key] });
    delete g[s][k];
    if (!Object.keys(g[s]).length) delete g[s];
    for (const x of ['econ', 'welfare', 'health', 'people', 'loans', 'baseIncome', 'baseExpense']) assert.deepEqual(g[x], old[x], `${id} ${x}`);
    const v = c.view(id);
    assert.ok(Math.abs(v.money.monthly - a.money.monthly) < 1, `${id} net`);
    for (const [f, x] of Object.entries(v.eq)) assert.equal(x, 0, `${id} ${f}`);
    c.setDate(addM(D, 2));
    assert.equal(stab(c.view(id)), stab(v), id);
  }
  const c = setup(['TUR']);
  for (const extra of [{ fill: ['econ.debt'] }, { fill: [] }, { fill: ['econ.budget'], refresh: true }]) rejects(c, () => real(c, [['TUR', extra]]), /Doldurulacak alanlar/);
});

test('yalniz kasa ve butce (SPEC-v46 K4, FILL_CASH): yeni ulke yalniz bu uc bos alani oyun degeriyle alir; resmi deger ezilmez, net acilista eksi dogmaz', () => {
  for (const id of ['TUR', 'EGY', 'JPN', 'CHN', 'NGA']) { // sonuncularin resmi geliri ya da gideri yok
    const bare = setup([id]).s.govs[id];
    const c = setup([id], { fill: [...FILL_CASH] });
    const g = c.s.govs[id];
    const empty = FILL_CASH.filter((k) => (k === 'econ.budget' ? bare.econ.budget : bare[k]) === undefined);
    assert.ok(empty.includes('econ.budget'));
    assert.deepEqual(g.real.fill, empty, id);
    assert.deepEqual(g.real.f, bare.real.f, id);
    assert.ok(g.econ.budget > 0 && g.baseIncome > 0 && g.baseExpense > 0, id);
    const { budget: _b, ...econ } = g.econ; // eslint-disable-line no-unused-vars
    assert.deepEqual(econ, bare.econ, id);
    for (const k of ['welfare', 'health', 'people', 'loans']) assert.deepEqual(g[k], bare[k], `${id} ${k}`);
    for (const k of ['baseIncome', 'baseExpense']) if (!empty.includes(k)) assert.equal(g[k], bare[k], `${id} ${k}`);
    assert.ok(c.view(id).money.monthly > -1, `${id} net ${c.view(id).money.monthly}`);
  }
  const c = setup(['TUR']);
  rejects(c, () => real(c, [['DEU', { fill: ['econ.debt'] }]]), /Doldurulacak alanlar/);
});

test('yenileme: resmi alanlar geri gelir, otekiler ve listeler kalir, yeni denge yazilir', () => {
  const c = setup(['TUR', 'GRC']);
  c.act('gov:update', { id: 'TUR', patch: { cabinet: [{ role: 'Bakan', name: 'A' }], notes: 'not' } });
  c.act('gov:update', { id: 'TUR', set: { 'econ.inflation': 80, 'econ.minWage': 28000 } });
  c.setDate(addM(D, 8));
  assert.deepEqual(real(c, [['TUR', { refresh: true }]]).data, { created: [], updated: ['TUR'] });
  const g = c.s.govs.TUR;
  assert.deepEqual([g.econ.inflation, g.econ.population, g.notes], [34.9, 85878556, 'not']);
  assert.deepEqual(g.cabinet, [{ role: 'Bakan', name: 'A' }]);
  assert.ok(g.econ.minWage > 28000, 'ekrandaki ucret tabana yazildi');
  assert.deepEqual([g.real.at, g.model.price, g.loans.length], [addM(D, 8), 1, 1]);
  assert.ok(Object.values(c.view('TUR').eq).every((x) => x === 0));
});

test('hazir tipten gercek veriye gecis: acilis acigi yeni borcla kapanir, resmi olmayan alanlar kalir; istenmeden eski kart degismez', () => {
  const c = scene(D);
  c.act('gov:setup', { list: [{ id: 'SYR', kind: 'fragile', size: 's' }, { id: 'SOM', kind: 'middle', size: 'm' }] });
  const was = copy(c.s.govs);
  assert.throws(() => real(c, [['SYR']]), /zaten var/);
  const { data } = real(c, [['SYR', { refresh: true }], ['SOM', { refresh: true }], ['DEU']]);
  assert.deepEqual([data.created, data.updated.sort()], [['DEU'], ['SOM', 'SYR']]);
  const { SYR } = c.s.govs;
  assert.deepEqual([SYR.econ.population, SYR.econ.budget, SYR.welfare.mining], [25620427, was.SYR.econ.budget, was.SYR.welfare.mining]);
  assert.ok(SYR.real.f['econ.gdp'] && !SYR.real.fill);
  for (const id of ['SYR', 'SOM']) assert.ok(c.view(id).money.monthly > -1e-6 * c.view(id).money.parts.inc, id);
  c.setDate(addM(D, 12));
  for (const id of ['SYR', 'SOM']) assert.equal(c.view(id).calc.defaultMonths, undefined, id);
});

// Sinama bulgusu: eski komitenin hazir tipli ulkesi gercek buyuklugune gecince kurgusal borc, gider ve calisan sayisi eski olcekte kaliyordu:
// Almanya'nin borcu %100 faizle isliyor, istikrari olaysiz iki basamak iniyor, 139 ulkede calisan is gucunu asiyordu
test('hazir tipten gecis: butun ulkelerde tutarlar yeni olcekte; olaysiz bir yilda odeyemeyen yok, istikrar yerinde', () => {
  const ids = ALL.filter((id) => !['ABW', 'MAC', 'NCL', 'PRK', 'PYF'].includes(id)); // parasinin kuru yok, atlanir
  for (const [kind, size] of [['middle', 's'], ['fragile', 'l']]) {
    const c = scene(D);
    c.act('gov:setup', { list: ids.map((id) => ({ id, kind, size })) });
    const was = new Map(ids.map((id) => [id, c.s.govs[id].econ]));
    real(c, ids.map((id) => [id, { refresh: true }]));
    const before = new Map(ids.map((id) => [id, c.view(id)]));
    for (const [id, v] of before) {
      const e = v.card.econ;
      const [old, note] = [was.get(id), `${id} ${kind}`];
      assert.ok(e.employed + e.unemployed + e.subsistence <= e.laborForce, `${note}: calisan is gucunu asmaz`);
      assert.equal(c.s.govs[id].econ.budget, old.budget, `${note}: kasa kalir`);
      assert.ok(debtRateOf(modelOf(c.s.govs[id])) <= 25 || c.s.govs[id].real.f['econ.debt'], `${note}: borc faizi`);
      const k = e.gdp / old.gdp;
      if (k > 2 || k < 0.5) near(e.debtLimit, old.debtLimit * k, 0.02, `${note}: borc tavani`);
    }
    for (let m = 1; m <= 12; m++) c.setDate(addM(D, m));
    for (const id of ids) {
      assert.equal(c.view(id).calc.defaultMonths, undefined, `${id} ${kind}: odeyemez`);
      assert.equal(stab(c.view(id)), stab(before.get(id)), `${id} ${kind}: istikrar`);
    }
  }
});

test('bagli ekonomi kapatilip acilinca acilis acigi yine yeni borcla kapanir, borcun faizi ve alinan borc kalir', () => {
  for (const id of ['USA', 'TUR', 'UKR', 'SAU', 'ISR']) {
    const c = setup([id]);
    c.setDate(addDays(D, 20));
    const was = copy(c.s.govs[id]);
    c.act('gov:model', { id, action: 'off' });
    assert.equal(c.s.govs[id].econ.debt, was.econ.debt === undefined ? undefined : Math.round(was.econ.debt + (was.model.raised || 0)), `${id}: ay icinde alinan borc`);
    c.act('gov:model', { id, action: 'on' });
    const { anc } = c.s.govs[id].model;
    for (const k of ['dr', 'oil']) assert.ok(Math.abs((anc[k] || 0) - (was.model.anc[k] || 0)) < 0.02, `${id} ${k} ${was.model.anc[k]} -> ${anc[k]}`);
    near(anc.fin || 0, was.model.anc.fin || 0, 0, id);
    assert.ok(c.view(id).money.monthly > -1e-6 * c.view(id).money.parts.inc, `${id}: net`);
    c.setDate(addM(D, 13));
    assert.equal(c.view(id).calc.defaultMonths, undefined, id);
    assert.equal(stab(c.view(id)), LEVEL_KEYS.indexOf(was.welfare.stability), id);
  }
});

test('kurulmus ulkenin parasinin kuru yoksa yerel tutar yazilmaz', () => {
  const c = scene(D);
  c.act('gov:update', { id: 'TUR', patch: { currency: 'Altın', econ: { budget: 100 } } });
  rejects(c, () => real(c, [['TUR', { refresh: true }]]), /kuru yok/);
  const { data } = real(c, [['TUR', { refresh: true }], ['DEU']]);
  assert.deepEqual([data.noRate, data.created], [['TUR'], ['DEU']]);
  assert.equal(c.s.govs.TUR.real, undefined);
  // tutari olmayan kartta ulkenin kendi parasi secilir
  c.act('gov:update', { id: 'GRC', patch: { currency: 'Altın', welfare: { stability: 'low' } } });
  real(c, [['GRC', { refresh: true }]]);
  assert.equal(c.s.govs.GRC.currency, 'EUR');
  assert.ok(c.s.govs.GRC.econ.gdp > 1e11);
});

test('elle ya da dosyadan degisen alan oyun degeri olmaktan cikar, resmi kaynagi kalir; yama kaynagi yazamaz', () => {
  const c = setup(['TUR'], { fill: true });
  const src = c.s.govs.TUR.real.f['econ.inflation'];
  assert.ok(c.s.govs.TUR.real.fill.includes('econ.budget'));
  c.act('gov:update', { id: 'TUR', set: { 'econ.budget': 5, 'econ.inflation': 50 } });
  assert.ok(!c.s.govs.TUR.real.fill.includes('econ.budget'));
  assert.deepEqual(c.s.govs.TUR.real.f['econ.inflation'], src);
  const n = c.s.govs.TUR.real.fill.length;
  c.act('gov:update', { id: 'TUR', import: true, imported: ['welfare.mining'], patch: { real: { f: {} }, welfare: { ...c.s.govs.TUR.welfare, mining: 'high' } } });
  assert.equal(c.s.govs.TUR.real.fill.length, n - 1);
  assert.deepEqual(c.s.govs.TUR.real.f['econ.inflation'], src);
});

test('gizlilik: gizli bolumun kaynagi ve dolu alani oteki izleyiciye gitmez; kurulus gunu ve acilis acigi hic gitmez', () => {
  const c = setup(['TUR', 'USA'], { fill: true });
  const login = (name) => { const p = makeProfile({ username: name, displayName: name, role: 'delegate', passHash: c.admin.passHash }); c.s.profiles = [...c.s.profiles, p]; return p; };
  const [own, other] = [login('turkiye'), login('yunan')];
  c.act('gov:update', { id: 'TUR', patch: { secret: ['econ'], delegation: { profiles: [own.id], groups: [] } } });
  const seen = (p, id = 'TUR') => filterStateFor(buildFullState(c.s), p).govs[id];
  for (const p of [other, PUBLIC_VIEWER]) {
    const { real: r } = seen(p);
    assert.ok(r.f['welfare.stability'] && r.f['health.doctors'] && r.fill.length);
    for (const k of ['econ.', 'baseIncome', 'baseExpense', 'loans', 'debtRate', '"oil"', '"at"']) assert.ok(!JSON.stringify(r).includes(k), k);
    assert.ok(!JSON.stringify(seen(p, 'USA')).includes('"fin"'));
  }
  assert.ok(seen(own).real.f['econ.gdp'] && seen(own).real.f.baseIncome);
  assert.equal(redactGov({ id: 'TUR', secret: ['econ', 'welfare', 'health', 'people'], real: c.s.govs.TUR.real }).real, undefined, 'hepsi gizliyse alan yok');
});

test('normalizeReal: yalniz bilinen alan ve gecerli uclu', () => {
  assert.equal(normalizeReal(null), null);
  assert.equal(normalizeReal({ f: { 'econ.bogus': [1, 2025, 0], 'econ.gdp': [NaN, 2025, 0] }, at: D }), null);
  assert.deepEqual(normalizeReal({ at: D, set: '2026-12-17', x: 1, f: { 'econ.gdp': [5, 2025, 0, 'fazla'], constructor: [1, 2025, 0], loans: [1, 1.5, 0] }, fill: ['econ.budget', 'econ.budget', 'x'] }),
    { at: D, set: '2026-12-17', f: { 'econ.gdp': [5, 2025, 0] }, fill: ['econ.budget'] });
});

test('geri al ve ileri al: kurulum, doldurma ve yenileme tek adim', () => {
  const c = scene(D);
  const history = createHistory();
  const tab = 'sekme_masa_000001';
  let now = 1e6;
  const run = (kind, payload, ctx = {}) => {
    const before = captureHistory(c.s, captureState(c.s));
    const op = { kind, ...payload };
    const res = applyOp(c.s, c.admin, op, ctx);
    history.record(c.s, { profile: c.admin, tab, op, res, before, now: (now += 5000) });
    return res;
  };
  const hist = (dir) => { const r = run(`history:${dir}`, {}, { history: history.forTab(c.s, c.admin, tab) }); assert.deepEqual(r.data.history.skipped || [], [], dir); };
  const snap = () => JSON.stringify(c.s.govs, (k, v) => (k === 'updatedAt' ? undefined : v));
  const both = (extra) => ({ list: ['TUR', 'USA'].map((id) => ({ id, kind: 'real', ...extra })) });
  run('gov:setup', both());
  const a = snap();
  run('gov:setup', both({ fill: true }));
  const b = snap();
  hist('undo');
  assert.equal(snap(), a);
  hist('redo');
  assert.equal(snap(), b);
  run('gov:update', { id: 'TUR', set: { 'econ.inflation': 60 } });
  const e = snap();
  run('gov:setup', both({ refresh: true }));
  assert.notEqual(snap(), e);
  hist('undo');
  assert.equal(snap(), e);
  for (let i = 0; i < 3; i++) hist('undo');
  assert.equal(Object.keys(c.s.govs || {}).length, 0);
});

test('sablon: kaynak ve acilis acigi yeni komiteye gelir', () => {
  const c = setup(['USA']);
  c.setDate(addDays(D, 40));
  const card = templateFromSession(c.s, { withDates: true }).doc.govs.USA;
  assert.deepEqual(card.real, c.s.govs.USA.real);
  const { at: _at, ...rest } = card.real; // eslint-disable-line no-unused-vars
  assert.deepEqual(templateFromSession(c.s, {}).doc.govs.USA.real, rest, 'tarihsiz sablonda kurulus gunu yok');
  assert.deepEqual([card.model.anc.fin, card.model.raised], [c.s.govs.USA.model.anc.fin, c.s.govs.USA.model.raised]);
});

test('toprak devri ve birlesme: alinan borc kaybolmaz, acik iki ulkenin toplami', () => {
  const c = setup(['USA', 'ESP', 'DEU']);
  c.act('gov:update', { id: 'ESP', patch: { currency: 'EUR' } });
  c.setDate(addDays(D, 45));
  assert.ok(c.s.govs.USA.model.raised > 0 && c.s.govs.ESP.model.raised > 0);
  const { perUsd } = c.s.settings.fx.rates.EUR;
  const debt = () => ['USA', 'ESP'].reduce((n, id) => n + (c.s.govs[id].econ.debt + (c.s.govs[id].model.raised || 0)) / (id === 'ESP' ? perUsd : 1), 0);
  const fin = () => ['USA', 'ESP'].reduce((n, id) => n + (c.view(id).money.parts.fin || 0) / (id === 'ESP' ? perUsd : 1), 0);
  const [d0, f0] = [debt(), fin()];
  c.act('gov:share', { from: 'USA', into: 'ESP', share: 0.2 });
  near(debt(), d0, 1e-6, 'borc toplami');
  near(fin(), f0, 0.001, 'acik toplami');
  assert.ok(c.s.govs.USA.real && c.s.govs.ESP.real);
  c.act('gov:join', { from: 'USA', into: 'ESP' });
  const g = c.s.govs.ESP;
  near((g.econ.debt + (g.model.raised || 0)) / perUsd, d0, 1e-6, 'birlesmede borc');
  near(c.view('ESP').money.parts.fin / perUsd, f0, 0.005, 'birlesmede acik');
});
