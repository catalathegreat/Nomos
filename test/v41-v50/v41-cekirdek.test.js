// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v41 cekirdek: olcut tablolari gercek motorla (applyOp ile
// kurulan hazir profiller, test/v41-ortak.js): savas, ordu, liman, buyuk tek sok, politika ve hukumet destegi. Ulkeler arasi baglar,
// alacak, goc ve zaman degismezligi test/v41-cekirdek-zaman.test.js'te. Butun rakamlar komitenin kurgusudur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { M, country, read, D, addM, addDays, KINDS, army, unit, write, lose, shake, legacy } from '../yardimcilar/v41-ortak.js';
import { econView, modelAnchors, linkPhrase, LINK_BY_ID, LINKS } from '../../shared/econ-link.js';
import { settleCard } from '../../shared/econ-time.js';
import { normalizeFx } from '../../shared/fx.js';
import { addShock, shockNow, shockScore, warFatigue, landShock, SHOCK_HALF_DAYS } from '../../shared/shocks.js';
import { applyLosses, warLoad, weightOf, ARMY_WEIGHT, ARMY_CATEGORIES, armyOf } from '../../shared/army.js';
import { UNIT_CATEGORIES } from '../../shared/units.js';
import { headUsd, unitCost } from '../../shared/upkeep-cost.js';
import { normalizeGov, govSupport, normalizePolicy, normalizeShocks, GOV_FIELDS, FIELD_SECTIONS, LEVEL_KEYS } from '../../shared/gov.js';

const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps * Math.max(1, Math.abs(a), Math.abs(b));
const linkV = (v, k, id) => { const r = v.why[k]; return r ? r.links.filter((x) => x.id === id).reduce((n, x) => n + x.v, 0) : 0; };
const govOf = (c, id = 'TUR') => c.s.govs[id];
const LEVELS = ['stab', 'soc', 'edu'];

// ---------------------------------------------------------------- savas (2)

test('savas 1: 30 milyonluk ulkede 50 asker hicbir dereceyi oynatmaz, hicbir oran 0,1 puandan cok oynamaz (24 ay)', () => {
  for (const kind of KINDS) {
    const a = country(kind);
    const b = country(kind);
    lose(b, { dead: 50 });
    for (const m of [0, 1, 6, 12, 24]) {
      if (m) for (const c of [a, b]) c.setDate(addM(D, m));
      const x = read(a);
      const y = read(b);
      for (const k of LEVELS) assert.equal(y[k], x[k], `${kind} ${m}. ay ${k}`);
      for (const k of ['g', 'pi', 'un', 'net', 'debt']) assert.ok(Math.abs(y[k] - x[k]) < 0.1, `${kind} ${m}. ay ${k}: ${x[k]} ${y[k]}`);
    }
    assert.equal(b.view().calc.warFatigue, undefined, 'bir puanin altinda yazilmaz');
  }
});

test('savas 2: 5.000 asker: yorgunluk 15-35, buyume 0,3-1 puan, istikrar tek basina dusmez (orta ve zengin)', () => {
  for (const kind of ['middle', 'rich']) {
    const c = country(kind);
    const was = read(c);
    const g0 = govOf(c);
    const fo = c.view().card.econ.foreignOwnership;
    lose(c, { dead: 2000, wounded: 2500, captured: 500 });
    const v = c.view();
    assert.ok(v.calc.warFatigue >= 15 && v.calc.warFatigue <= 35, `${kind} ${v.calc.warFatigue}`);
    const drop = was.g - read(c).g;
    assert.ok(drop >= 0.3 && drop <= 1, `${kind} buyume ${drop}`);
    assert.ok(read(c).pi > was.pi && v.card.econ.foreignOwnership < fo, 'fiyat ve yatirimci');
    assert.equal(govOf(c).econ.population, g0.econ.population - 2000, 'yalniz olenler nufustan duser');
    assert.equal(govOf(c).econ.laborForce, g0.econ.laborForce - 2000);
    for (let m = 1; m <= 6; m++) { c.skip(1); assert.equal(read(c).stab, was.stab, `${kind} ${m}. ay`); }
  }
});

test('savas 3: 30.000 asker ve 3.000 sivil: yorgunluk 45 ustu, buyume en az 1,5 puan, istikrar 2 ayda iner; 24 ay barista 10 alti, dereceler doner', () => {
  for (const kind of ['middle', 'rich']) {
    const c = country(kind);
    const was = read(c);
    lose(c, { dead: 30000, civilians: 3000 });
    assert.ok(c.view().calc.warFatigue > 45);
    assert.ok(was.g - read(c).g >= 1.5);
    c.skip(1);
    const one = read(c).stab;
    c.skip(1);
    assert.ok(Math.min(one, read(c).stab) < was.stab, kind);
    const before = c.view().calc.warFatigue;
    c.skip(10);
    assert.ok(c.view().calc.warFatigue < before);
    c.setDate(addM(D, 24));
    assert.ok((c.view().calc.warFatigue || 0) < 10);
    for (const k of LEVELS) assert.equal(read(c)[k], was[k], k);
  }
});

test('savas 4: ayni kayip tek catismada ya da 10 catismada ayni; kazanan daha az yorulur; sivil uc asker sayilir; nufus bilinmiyorsa yuk yok', () => {
  const a = country('middle');
  const b = country('middle');
  lose(a, { dead: 10000, wounded: 5000, civilians: 1000 });
  for (let i = 0; i < 10; i++) lose(b, { dead: 1000, wounded: 500, civilians: 100 });
  assert.ok(near(a.view().calc.warFatigue, b.view().calc.warFatigue, 1e-3));
  assert.equal(govOf(a).econ.population, govOf(b).econ.population);
  a.skip(3);
  b.skip(3);
  for (const k of ['g', 'pi', 'net']) assert.ok(Math.abs(read(a)[k] - read(b)[k]) < 0.01, k);
  assert.ok(near(warLoad({ dead: 300 }, 30e6), 1));
  assert.ok(near(warLoad({ civilians: 100 }, 30e6), 1));
  assert.ok(warLoad({ dead: 300 }, 30e6, { won: true }) < 1);
  assert.equal(warLoad({ dead: 300 }, undefined), null);
  const blank = normalizeGov({ id: 'TUR', welfare: { stability: 'moderate' } }, 'TUR');
  assert.equal(applyLosses(blank, { dead: 100 }, { date: D }), blank);
});

test('savas 5: bagli ekonomisi olmayan kartta yalniz stok yazilir; etki ayari 0 iken hicbir sey yazilmaz; olen asker ani nufus degisimi sayilmaz', () => {
  const plain = normalizeGov({ id: 'TUR', econ: { population: 1e6, laborForce: 5e5, employed: 4e5 } }, 'TUR');
  const hit = applyLosses(plain, { dead: 1000, civilians: 1000 }, { date: D });
  assert.equal(hit.econ.population, 998000);
  assert.equal(hit.econ.laborForce, Math.round(499000 * 0.999));
  assert.equal(hit.shocks, undefined);
  assert.equal(applyLosses(plain, { dead: 1000 }, { date: D, impact: 0 }), plain);
  const c = country('middle');
  lose(c, { dead: 100000 });
  assert.equal(linkV(c.view(), 'econ.gdp', 'B44'), 0, 'olen asker B44 oynatmaz');
  lose(c, { civilians: 300000 });
  assert.ok(linkV(c.view(), 'econ.gdp', 'B44') < 0, 'sivil kayip ani nufus degisimidir');
});

test('sarsinti: 180 gunde yariya iner, tarih yoksa sonmez, yeni kayip eklenmeden once eski deger sonuyor; gerideki tarihte buyumez', () => {
  let g = addShock({ id: 'TUR' }, 'war', 100, '2026-01-01');
  assert.deepEqual(g.shocks, { war: { v: 100, at: '2026-01-01' } });
  assert.ok(near(shockNow(g, 'war', addDays('2026-01-01', SHOCK_HALF_DAYS)), 50));
  assert.equal(shockNow(g, 'war', undefined), 100);
  assert.equal(shockNow(g, 'war', '2025-01-01'), 100);
  g = addShock(g, 'war', 10, addDays('2026-01-01', SHOCK_HALF_DAYS));
  assert.ok(near(g.shocks.war.v, 60));
  assert.deepEqual(addShock({ id: 'TUR' }, 'crisis', 20, undefined).shocks, { crisis: { v: 20 } });
  assert.equal(shockScore('war', 1e9), 100);
  assert.equal(warFatigue(g, '2026-01-01', 0), 0);
  assert.deepEqual(normalizeShocks({ war: { v: -1 }, crisis: { v: 500, at: 'x' }, baska: { v: 1 } }), { crisis: { v: 100 } });
  assert.equal(landShock(0.07), 10.5);
  assert.equal(landShock(0.9), 70);
});

// ---------------------------------------------------------------- ordu (3)

test('ordu 1: her birlik turunun agirligi var; kisi sayilan turler (raporlar gibi) 1; planlanan ve imha edilen sayilmaz', () => {
  assert.deepEqual(Object.keys(ARMY_WEIGHT).sort(), [...ARMY_CATEGORIES].sort());
  for (const x of UNIT_CATEGORIES) if (x.targetClass === 'infantry') assert.equal(weightOf(x.key), 1, x.key);
  const c = country('middle');
  const f = army(c, 'TUR');
  const id = unit(c, f, 1000);
  unit(c, f, 700, [35, 39], { status: 'planned' });
  assert.equal(armyOf(c.s, 'TUR'), 1000);
  c.act('item:update', { id, patch: { status: 'destroyed' } });
  assert.equal(armyOf(c.s, 'TUR'), 0);
});

// Ayni orta profil, 80 milyon kisilik ulke: kisi ve para tutarlari ayni oranda buyuk
function eighty(soldiers) {
  const c = country('middle');
  const g = structuredClone(govOf(c));
  const k = 80 / 30;
  for (const x of ['population', 'laborForce', 'employed', 'unemployed', 'subsistence', 'gdp', 'budget', 'exports', 'imports', 'debt', 'debtDue', 'debtLimit']) {
    if (g.econ[x]) g.econ[x] = Math.round(g.econ[x] * k);
  }
  g.baseIncome *= k;
  g.baseExpense *= k;
  c.s.govs.TUR = normalizeGov({ ...g, model: modelAnchors({ ...g, id: 'TUR' }, c.ctx()) }, 'TUR');
  const id = soldiers ? unit(c, army(c, 'TUR'), soldiers) : null;
  return { c, id };
}

test('ordu 2: 80 milyonluk ulkeye 2 milyon asker: aylik net belirgin bozulur, buyume ve is gucu duser; 10 bin askerde fark kucuk; birlik gidince doner', () => {
  const { c: calm } = eighty(0);
  assert.equal(govOf(calm).model.anc.army, 0);
  const a = read(calm);
  const { c: big, id } = eighty(2e6);
  const b = read(big);
  const v = big.view();
  assert.ok(a.net - b.net > 15, `net ${a.net} -> ${b.net}`);
  assert.ok(a.g - b.g > 0.4, `buyume ${a.g} -> ${b.g}`);
  assert.ok(b.lf < a.lf * 0.97 && b.un > a.un);
  // SPEC-v46 1: gider asker esdegerinden degil birligin tablosundan (shared/upkeep-cost.js), odeyenin kisi basi GSYIH'siyle
  const head = headUsd(govOf(big), big.s.settings.fx);
  assert.ok(near(v.money.parts.army, ((2e6 * unitCost(big.s.unitTypes[0], head).year) / head * b.gdp) / b.pop / 12, 1e-3));
  const p = v.money.parts;
  assert.ok(near(v.money.monthly, p.inc - p.exp + p.fac + p.tar - p.int - p.fxi - p.army));
  big.skip(1);
  assert.ok(govOf(big).ledger.at(-1).src.army > 0, 'defterde ordu kalemi');
  const { c: small } = eighty(1e4);
  assert.ok(Math.abs(read(small).net - a.net) < 0.5 && Math.abs(read(small).g - a.g) < 0.05);
  big.act('item:delete', { id });
  assert.equal(big.view().money.parts.army, undefined, 'ordu capaya donunce gider kalmaz');
});

test('ordu 3 (v46 oncesi kart): acilistaki ordu tabandadir; kaybedilen birlik gideri azaltir; "Yeni denge" farki tabana yazar, aylik net ayni kalir', () => {
  const c = country('middle');
  const f = army(c, 'TUR');
  const id = unit(c, f, 300000);
  const size = (count) => c.act('item:update', { id, patch: { forces: [{ typeId: c.s.unitTypes[0].id, count }] } });
  legacy(c);
  assert.equal(govOf(c).model.anc.army, 300000);
  assert.equal(c.view().money.parts.army, undefined);
  const net = c.view().money.monthly;
  size(100000);
  assert.ok(c.view().money.parts.army < 0 && c.view().money.monthly > net);
  size(900000);
  const before = c.view().money.monthly;
  c.act('gov:model', { id: 'TUR', action: 'rebase' });
  assert.equal(govOf(c).model.anc.army, 900000);
  assert.ok(near(c.view().money.monthly, before, 1e-6));
});

test('ordu 4: v41 oncesi kart: yeni baglar kapali; capa ilk tarih ilerlemesinde yazilir ve o gunku ordu bedelsizdir', () => {
  const c = country('middle');
  const f = army(c, 'TUR');
  unit(c, f, 500000);
  write(c, 'TUR', (g) => {
    const { army: _a, up: _u, ...anc } = g.model.anc; // eslint-disable-line no-unused-vars
    return { ...g, welfare: { ...g.welfare, portAccess: 'none', energyProduction: 'none' }, health: { ...g.health, epidemicRisk: 'veryHigh' }, model: { ...g.model, anc } };
  });
  const v = c.view();
  for (const id of ['B56', 'B57', 'B58', 'B59', 'B66']) for (const r of Object.values(v.why)) assert.ok(!r.links.some((l) => l.id === id), id);
  assert.equal(v.money.parts.army, undefined);
  assert.equal(v.eq['welfare.stability'], 0, 'tek buyuk sok kurali da kapali');
  c.skip(1);
  assert.equal(govOf(c).model.anc.army, 500000);
  assert.equal(c.view().money.parts.army, undefined);
  assert.ok(!linkV(c.view(), 'econ.imports', 'B59') && !linkV(c.view(), 'econ.gdpGrowth', 'B66'), 'coktan oynamis derece o gun denge sayilir');
  assert.equal(c.view().eq['welfare.stability'], 0);
  c.put('welfare', { portAccess: 'moderate' });
  assert.ok(linkV(c.view(), 'econ.imports', 'B59') > 0, 'baglar o gunden calisir');
});

// ---------------------------------------------------------------- liman ve ithalat (4.5), buyuk tek sok (5.2)

test('liman: ithalat da ihracat gibi limana bagli', () => {
  const c = country('middle');
  const a = read(c);
  c.put('welfare', { portAccess: 'none' });
  const b = read(c);
  assert.ok(b.imports < a.imports && b.exports < a.exports && b.g < a.g && b.pi > a.pi);
});

test('E-09: %30 ustu deger kaybi, uc basamak enerji kaybi ya da salgin riskinin en uste cikmasi orta ve zengin ulkede istikrari bir basamak indirir', () => {
  const shocks = {
    'kur -%50': (c) => c.act('fx:update', { shock: { code: 'TRY', pct: -50 } }),
    'kur -%31': (c) => c.act('fx:update', { shock: { code: 'TRY', pct: -31 } }),
    enerji: (c) => c.put('welfare', { energyProduction: 'none', energyDistribution: 'none' }),
    salgin: (c) => c.put('health', { epidemicRisk: 'veryHigh' }),
  };
  for (const kind of ['middle', 'rich']) {
    for (const [name, fn] of Object.entries(shocks)) {
      const c = country(kind);
      const was = read(c);
      fn(c);
      c.skip(1);
      assert.equal(read(c).stab, was.stab - 1, `${kind} ${name}`);
      c.skip(2);
      assert.equal(read(c).stab, was.stab - 1, `${kind} ${name}: tek basamak`);
      if (name === 'salgin') assert.ok(read(c).g < was.g - 0.5, 'salgin buyumeyi dusurur');
    }
    const small = country(kind);
    const was = read(small).stab;
    small.act('fx:update', { shock: { code: 'TRY', pct: -15 } });
    small.skip(1);
    assert.equal(read(small).stab, was, 'kucuk sok soner');
  }
});

// ---------------------------------------------------------------- vergi, harcama, hukumet destegi (5.1, 5.3)

test('E-07: vergi ve harcamanin her yonunun kazanci ve bedeli var; ikisini birden oynatmak bedelsiz degil (orta ve kirilgan, 24 ay)', () => {
  const MONTHS = [0, 6, 12, 24];
  const course = (kind, policy) => {
    const c = country(kind);
    if (policy) c.top({ policy });
    return MONTHS.map((m) => { if (m) c.setDate(addM(D, m)); return { ...read(c), fo: c.view().card.econ.foreignOwnership }; });
  };
  for (const kind of ['middle', 'fragile']) {
    const calm = course(kind, null);
    for (let tax = -2; tax <= 2; tax++) {
      for (let spend = -2; spend <= 2; spend++) {
        if (!tax && !spend) continue;
        let good = 0;
        let paid = 0; // bedeli gorunen olcum sayisi
        course(kind, { tax, spend }).forEach((x, i) => {
          const y = calm[i];
          let bad = 0;
          for (const k of ['g', 'fo', 'net', ...LEVELS]) { if (x[k] > y[k] + 0.05) good++; if (x[k] < y[k] - 0.05) bad++; }
          if (x.pi > y.pi + 0.05) bad++; else if (x.pi < y.pi - 0.05) good++;
          if (x.real < y.real * 0.9995) bad++; // uretim kaybi da bedeldir (SPEC-v46 Y2: kisinti kirilgan ulkenin kasasini iki yilda toparliyor, sakin ikizi dusuyor)
          if (i && bad) paid++; // hizmetlerin bedeli ay basinda gelir
        });
        assert.ok(good > 0, `${kind} vergi ${tax} harcama ${spend}: kazanci yok`);
        // SPEC-v46 O14: sakin kirilgan ulke iki yilda goc verir ve kuculur; kisinti ondan korur, bedeli o yuzden ilk yilda okunur
        assert.ok(paid >= (kind === 'middle' ? 3 : 2), `${kind} vergi ${tax} harcama ${spend}: bedeli ${paid} olcumde`);
      }
    }
  }
  const c = country('middle');
  const a = c.view();
  c.top({ policy: { tax: 2 } });
  assert.ok(c.view().money.parts.inc > a.money.parts.inc * 1.15);
  assert.equal(c.view().eq['welfare.stability'], -1);
  const shown = c.view().money.monthly;
  c.act('gov:model', { id: 'TUR', action: 'rebase' });
  assert.equal(govOf(c).model.anc.tax, 2, 'yeni denge: vergi normal sayilir');
  assert.ok(near(c.view().money.monthly, shown));
  assert.equal(c.view().eq['welfare.stability'], 0);
  c.act('gov:update', { id: 'TUR', set: { 'policy.tax': null, 'policy.spend': 1 } });
  assert.deepEqual(govOf(c).policy, { spend: 1 });
  assert.throws(() => c.act('gov:update', { id: 'TUR', set: { 'policy.tax': 3 } }));
  assert.deepEqual(normalizePolicy({ tax: 0, spend: -2, x: 1 }), { spend: -2 });
  assert.equal(normalizePolicy({ tax: 3, spend: 0.5 }), null);
});

test('siyaset: oran yoksa bag yok; ilk oran denge; destek dususu istikrari ve devlet denetimini indirir; yeni parti satiri sok degil', () => {
  const c = country('middle');
  const P = (a, b, more = []) => c.top({ parties: [{ name: 'Mavi', support: a, inGov: true }, { name: 'Sarı', support: b }, ...more] });
  c.top({ parties: [{ name: 'Mavi', inGov: true }] });
  assert.equal(govSupport(govOf(c)), null);
  assert.equal(govOf(c).model.anc.sup, undefined);
  P(60, 30);
  assert.equal(govOf(c).model.anc.sup, 60);
  assert.equal(c.view().eq['welfare.stability'], 0);
  P(15, 70);
  const v = c.view();
  assert.equal(v.eq['welfare.governmentControl'], -1);
  assert.equal(v.eq['welfare.stability'], -1);
  assert.ok(v.eqWhy['welfare.stability'].includes('parties'));
  c.skip(1);
  assert.equal(read(c).stab, 2);
  P(60, 30);
  P(60, 30, [{ name: 'Yeşil', support: 10, inGov: true }]);
  assert.equal(govSupport(govOf(c)), 70);
  assert.equal(govOf(c).model.anc.sup, 70, 'eklenen satir capayi kaydirir');
  // gov adi da okunur, kayit inGov ile durur (v35 alani)
  assert.deepEqual(normalizeGov({ id: 'TUR', parties: [{ name: 'A', gov: true, support: 140 }] }, 'TUR').parties,
    [{ name: 'A', ideology: '', members: '', inGov: true, support: 100 }]);
});

test('siyasi sarsinti: hukumet dusunce istikrar gecici iner, 24 ayda doner', () => {
  for (const kind of ['middle', 'rich']) {
    const c = country(kind);
    const was = read(c).stab;
    shake(c, 'crisis', 45);
    assert.equal(c.view().calc.crisis, 45);
    c.skip(1);
    assert.equal(read(c).stab, was - 1);
    c.setDate(addM(D, 24));
    assert.equal(read(c).stab, was);
  }
});

test('kararlilik (SPEC-v39 4.9) yeni baglar acikken: bir derece bir basamak kotulesir, 24 ayda en cok uc baska derece birer basamak, buyume en cok 1 puan; geri cevrilince doner', () => {
  const WORLD = { contribs: null, facilityNets: [], army: 0, upkeep: { army: 0, recruits: 0 }, ties: null, lends: [], impact: 1 };
  const fx = normalizeFx({ rates: { TRY: { perUsd: 40 } } });
  const view = (g, d) => econView(g, { fx, gameDate: d, world: WORLD });
  const run = (g, to) => normalizeGov(settleCard(g, { to, fx, world: WORLD }).card, 'TUR');
  const keys = FIELD_SECTIONS.flatMap((sec) => GOV_FIELDS[sec].filter((f) => f.type === 'level').map((f) => [sec, f.key]));
  const at = (g, [sec, k]) => LEVEL_KEYS.indexOf(g[sec][k]);
  for (const kind of KINDS) {
    const base = govOf(country(kind));
    assert.equal(base.model.anc.army, 0);
    const b24 = run(base, addM(D, 24));
    const v1 = view(b24, addM(D, 24)).card;
    const v2 = view(run(b24, addM(D, 48)), addM(D, 48)).card;
    for (const key of keys) {
      const [sec, k] = key;
      const step = (g, d) => ({ ...g, [sec]: { ...g[sec], [k]: LEVEL_KEYS[LEVEL_KEYS.indexOf(g[sec][k]) + d] } });
      const d = M.fieldDirection(sec, k) === 'bad' ? 1 : -1;
      const i = LEVEL_KEYS.indexOf(base[sec][k]);
      if (i < 0 || i + d < 0 || i + d > 5) continue;
      const a = run(step(base, d), addM(D, 24));
      const v = view(a, addM(D, 24)).card;
      const moved = keys.filter((x) => x !== key && at(v, x) !== at(v1, x));
      assert.ok(moved.length <= 3 && moved.every((x) => Math.abs(at(v, x) - at(v1, x)) === 1), `${kind} ${k}: ${moved}`);
      assert.ok(Math.abs(v.econ.gdpGrowth - v1.econ.gdpGrowth) <= 1 && Math.abs(v.econ.inflation - v1.econ.inflation) <= 1, `${kind} ${k}: ${v.econ.gdpGrowth - v1.econ.gdpGrowth}`);
      const z = view(run(step(a, -d), addM(D, 48)), addM(D, 48)).card;
      for (const x of keys) assert.equal(at(z, x), at(v2, x), `${kind} ${k}: ${x} geri gelmedi`);
    }
  }
});

test('yeni baglarin metni: iki dil, ulke ve birlik adi gecmez; tavanlar tabloda', () => {
  for (let i = 51; i <= 71; i++) {
    const l = LINK_BY_ID[`B${i}`];
    assert.ok(l.up.label && l.up.labelEn, l.id);
    if (l.when !== 'T' && l.id !== 'B70') assert.ok(l.cap || l.mul || l.range, `${l.id}: tavan`);
  }
  assert.equal(LINKS.length, 92); // SPEC-v42: B72-B80, SPEC-v43: B81, SPEC-v46: B82-B91, SPEC-v49: B92
  assert.equal(linkPhrase('B67', 12.345).label, 'Yaptırımlar ticareti %12,35 azalttı');
  assert.equal(linkPhrase('B51', 31).labelEn, 'War fatigue 31');
});
