// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v40 bolum 2 olcutleri: uc hazir profil (orta buyukluk),
// butun degisiklikler gercek applyOp ile (test/v40-ekonomi-ortak.js). Butun rakamlar komitenin kurgusudur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KINDS, SHOCKS, D, M, scene, country, course, read, addM, addDays, LV } from '../yardimcilar/v40-ekonomi-ortak.js';
import { applyOp, makeProfile } from '../../server/ops.js';
import { captureState, buildFullState } from '../../server/realtime.js';
import { filterStateFor } from '../../shared/visibility.js';
import { createHistory, captureHistory } from '../../server/undo.js';
import { econView, modelAnchors, rebaseCard, syncAnchors, whySum, whyValue, cashBand, LINK_BY_ID, LINKS } from '../../shared/econ-link.js';
import { settleTogether, settleCard } from '../../shared/econ-time.js';
import { driftRates, normalizeFx, FX_BYTES_MAX } from '../../shared/fx.js';
import { normalizeGov } from '../../shared/gov.js';
import { outOfLimits } from '../../shared/gov-units.js';
import { parsePasted } from '../../shared/gov-import.js';

const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps * Math.max(1, Math.abs(a), Math.abs(b));
const HOR = [1, 3, 6, 9, 12, 18, 24];
const calm = Object.fromEntries(KINDS.map((k) => [k, course(k, null, HOR)]));
const fxOf = (c) => c.s.settings.fx;
// Hazir kartin k kati kucuk kopyasi (kurulum yamasi)
function econ0(k) {
  const p = M.setupPatch({ kind: 'middle', size: 'm', currency: 'TRY', perUsd: 40 });
  for (const x of ['population', 'laborForce', 'employed', 'unemployed', 'subsistence']) p.econ[x] = Math.round(p.econ[x] * k);
  for (const x of ['gdp', 'budget', 'exports', 'imports', 'debt', 'debtDue', 'debtLimit']) p.econ[x] *= k;
  return { ...p, baseIncome: p.baseIncome * k, baseExpense: p.baseExpense * k };
}

// ---------------------------------------------------------------- E-01

test('E-01: ithalat, ihracat ya da ikisi sifirlaninca buyume duser, issizlik artar; ithalatta enflasyon artar', () => {
  for (const kind of KINDS) {
    const base = calm[kind][0];
    for (const name of ['ithalat 0', 'ihracat 0', 'ikisi 0']) {
      const [r] = course(kind, SHOCKS[name], []);
      assert.ok(r.g <= base.g - 1, `${kind} ${name}: buyume ${base.g} -> ${r.g}`);
      assert.ok(r.un > base.un + 0.5, `${kind} ${name}: issizlik`);
      if (name !== 'ihracat 0') assert.ok(r.pi >= base.pi + 4, `${kind} ${name}: enflasyon ${r.pi}`);
    }
    // artan ithalat buyumeye pay vermez ama mali bollastirir
    const [more] = course(kind, (c) => c.put('econ', { imports: c.s.govs.TUR.econ.imports * 1.5 }), []);
    assert.equal(more.g - base.g <= 0.5, true);
    assert.ok(more.pi < base.pi);
  }
});

test('E-01: gercekci abluka (liman Yok, ticaret yari): buyume en az 1 puan duser, enflasyon en az 2 puan artar, net kotulesir', () => {
  for (const kind of KINDS) {
    const rows = course(kind, SHOCKS.abluka, HOR);
    assert.ok(rows[0].g <= calm[kind][0].g - 1, `${kind} buyume ${rows[0].g}`);
    assert.ok(rows[0].pi >= calm[kind][0].pi + 2, `${kind} enflasyon ${rows[0].pi}`);
    assert.ok(rows[5].net < calm[kind][0].net, `${kind}: 12. ayda net ablukadan onceki halden kotu (${rows[5].net})`);
    rows.forEach((r, i) => assert.ok(r.net < calm[kind][i].net - 2 && r.stab <= calm[kind][i].stab, `${kind} ${i}: net ${r.net}`));
  }
  // kitlik riski: ithalat kaybi yarim agirlik; tarim ya da su da bozulunca basamak oynar
  const eq = (f) => { const c = country('middle'); f(c); return c.view().eq['health.famineRisk']; };
  assert.equal(eq(SHOCKS['ithalat 0']), 0);
  assert.equal(eq((c) => { SHOCKS['ithalat 0'](c); c.put('welfare', { water: 'low' }); }), 1);
  assert.equal(eq((c) => c.put('welfare', { water: 'low' })), 0);
});

// ---------------------------------------------------------------- E-02

test('E-02: ani nufus kaybinda net ve istikrar soksuz halden iyi olmaz; GSYIH, is gucu ve gelir ayni yonde, gider daha az', () => {
  for (const kind of KINDS) {
    for (const name of ['nufus -%50', 'nufus -%20', 'nufus -%5']) {
      const rows = course(kind, SHOCKS[name], HOR);
      rows.forEach((r, i) => {
        const b = calm[kind][i];
        assert.ok(r.net < b.net && r.netAbs < b.netAbs && r.stab <= b.stab, `${kind} ${name} ${i}: ${r.net} / ${b.net}, ${r.stab} / ${b.stab}`);
      });
      const b = calm[kind][0];
      assert.ok(rows[0].gdp < b.gdp && rows[0].lf < b.lf && rows[0].inc < b.inc);
      assert.ok(rows[0].exp / b.exp > rows[0].inc / b.inc, 'gider gelirden yavas izler');
      assert.ok(near(rows[0].un, b.un, 1e-2), 'issizlik orani nufusla birlikte oynamaz'); // SPEC-v46 O12: kuculen ekonomide borc orani yukselir, yatirimci biraz cekilir
    }
    const up = course(kind, SHOCKS['nufus +%10'], [])[0];
    assert.ok(up.inc > calm[kind][0].inc && up.gdp > calm[kind][0].gdp && up.lf > calm[kind][0].lf, `${kind}: gelir artar`);
  }
});

// ---------------------------------------------------------------- E-03

test('E-03: yuksek enflasyonda gercek GSYIH ekrandaki buyumeyle ayni oranda', () => {
  for (const pi of [100, 250, 400]) {
    const c = country('middle');
    c.put('econ', { inflation: pi });
    c.act('gov:model', { id: 'TUR', action: 'rebase' });
    const a = read(c);
    c.skip(12);
    const b = read(c);
    assert.ok(Math.abs((b.real / a.real - 1) * 100 - a.g) < 0.2, `%${pi}: ${(b.real / a.real - 1) * 100} / ${a.g}`);
  }
});

// ---------------------------------------------------------------- E-04

test('E-04: rakip ve gozlemci borc ve faiz toplamlarini okur (SPEC-v46 O5: yaklasik, kendi kopyasiyla tutarli); ekonomi ya da defter gizliyse yeni sayi gitmez', () => {
  const c = country('fragile');
  const d1 = makeProfile({ username: 'ankara', displayName: 'Ankara', role: 'delegate', passHash: c.admin.passHash });
  const d2 = makeProfile({ username: 'atina', displayName: 'Atina', role: 'delegate', passHash: c.admin.passHash });
  const obs = makeProfile({ username: 'izleyen', displayName: 'Gözlemci', role: 'observer', passHash: c.admin.passHash });
  c.s.profiles.push(d1, d2, obs);
  c.act('gov:update', { id: 'TUR', patch: { delegation: { profiles: [d1.id] } } });
  c.act('gov:loan', { id: 'TUR', action: 'record', loan: { cur: 'USD', amount: 5e9, rate: 6, due: addM(D, 5) } });
  c.put('econ', { interestRate: 30 });
  const full = (p) => filterStateFor(buildFullState(c.s), p).govs.TUR;
  const KEYS = ['totalDebt', 'debtRatio', 'debtLimitUse', 'foreignShare', 'interestMonthly', 'renewThisYear', 'dueThisYear'];
  for (const months of [0, 14]) { // 14. ayda kasa eksi
    if (months) c.skip(months);
    const a = full(d1);
    const own = c.view().calc;
    for (const p of [d2, obs]) {
      const v = full(p);
      for (const k of KEYS) {
        assert.equal(a.calc[k], own[k]);
        // kasasi bos ulkede gizli ordunun gideri ic borca yazilir: tutar kurusu kurusuna gitmez
        if (own[k]) assert.ok(Math.abs(v.calc[k] / own[k] - 1) < 0.03, `${p.username} ${k} ${v.calc[k]} ${own[k]}`); else assert.equal(v.calc[k], own[k]);
      }
      assert.equal(v.econ.debt, Number(a.econ.debt.toPrecision(3)));
      const loans = own.totalDebt - a.econ.debt - Math.max(0, -a.econ.budget);
      assert.ok(Math.abs(v.calc.totalDebt / (v.econ.debt + Math.max(0, -v.econ.budget) + loans) - 1) < 1e-6);
      assert.deepEqual(Object.keys(v.calc).sort(), KEYS.filter((k) => own[k] !== undefined).sort(), 'baska gosterge gitmez');
      for (const k of ['why', 'money', 'ledger', 'model', 'last']) assert.equal(k in v, false, k);
    }
  }
  for (const secret of [['econ'], ['ledger'], ['econ', 'ledger']]) {
    c.act('gov:update', { id: 'TUR', patch: { secret } });
    for (const p of [d2, obs]) assert.equal('calc' in full(p), false, secret.join());
    assert.ok(full(d1).calc.totalDebt > 0);
  }
});

// ---------------------------------------------------------------- E-05

test('E-05: odenemeyen borc kaybolmaz: 60 Mr $ vadesi gelince borc / GSYIH yalniz kasadan odenebilen kadar duser', () => {
  const c = country('middle');
  c.act('gov:loan', { id: 'TUR', action: 'record', loan: { cur: 'USD', amount: 60e9, rate: 5, due: addM(D, 6) } });
  c.skip(6);
  const a = read(c);
  c.setDate(addDays(addM(D, 6), 1));
  const b = read(c);
  assert.ok(Math.abs(b.budget) < 1, 'kasanin yetmedigi kisim ic borca yazilir (SPEC-v47 B2)');
  const paid = (a.budget / a.gdp) * 100;
  assert.ok(a.debt - b.debt <= paid + 0.3, `${a.debt} -> ${b.debt}, kasadan ${paid}`);
  assert.ok(a.debt - b.debt < 10, 'eskiden 24 puan dusuyordu');
  c.skip(1);
  assert.ok(read(c).net < a.net - 1, `net kotulesir ${a.net} -> ${read(c).net}`);
  // kasasi bos ulkede oran hic dusmez
  const z = country('middle', { tune: { budget: 0 } });
  z.act('gov:loan', { id: 'TUR', action: 'record', loan: { cur: 'USD', amount: 60e9, rate: 5, due: addDays(D, 10) } });
  const z0 = read(z);
  z.setDate(addDays(D, 11));
  assert.ok(read(z).debt >= z0.debt - 0.5, `${z0.debt} -> ${read(z).debt}`);
});

// SPEC-v46 Y9: eksi kasa 24 aylik gelirde durur (ustu odenmeyen gider); kotulesme bu sinira kadar olculur
test('E-05: cok eksi kasa borctur, faiz isletir ve durum ay ay kotulesir; uyari ve ucuncu kasa bandi', () => {
  for (const kind of KINDS) {
    const c = country(kind);
    c.put('econ', { budget: -7 * c.s.govs.TUR.baseIncome });
    c.top({ baseExpense: c.s.govs.TUR.baseExpense * 1.3 });
    // SPEC-v47 B2: odeyememe ay basinda belirlenir; o gune kadar acik borca yazilir, sonra borc bulunmaz ve kasadan eksilir
    const rows = [read(c)];
    for (let i = 0; i < 24; i++) { c.skip(1); rows.push(read(c)); }
    const b = c.view();
    assert.equal(b.bands.cash, 3);
    assert.ok(b.calc.defaultMonths > 6 && near(b.calc.overdraft, -c.s.govs.TUR.econ.budget));
    assert.ok(M.statusWarnings(b.card, null, [], { calc: b.calc }).some((w) => w.key === 'default' && /Borcunu ödeyemiyor/.test(w.text)));
    for (let i = 1; i < rows.length; i++) {
      assert.ok(i === 1 ? rows[1].budget <= rows[0].budget + 1 : rows[i].budget < rows[i - 1].budget, `${kind} ${i}. ay: kasa`);
      assert.ok(rows[i].months > -24.5, `${kind} ${i}. ay: sinir ${rows[i].months}`);
    }
    assert.ok(rows[24].net < rows[0].net && rows[24].stab < rows[0].stab && rows[24].g < rows[0].g, `${kind}: ${rows[1].net} -> ${rows[24].net}`);
    assert.ok(rows[24].months < rows[0].months, 'eksi kasa gelire gore de buyur');
  }
  assert.equal(cashBand(-70, -1, 10), 3);
  assert.equal(cashBand(-50, -1, 10), 2);
  assert.equal(cashBand(-50, 1, 10), 1);
  assert.equal(cashBand(-70, 1), 1, 'gelir bilinmiyorsa eski bant');
});

// ---------------------------------------------------------------- E-06

test('E-06: faiz 0, gumruk 100 ve gider yari: her biri kasaya yarar, her birinin 12 ay icinde belirgin bedeli olur', () => {
  for (const kind of KINDS) {
    const b = calm[kind][5];
    const run = (name) => course(kind, SHOCKS[name], HOR)[5];
    const rate = run('faiz 0');
    assert.ok(rate.net > b.net && rate.pi >= b.pi + 2, `${kind} faiz: net ${rate.net}, enflasyon ${rate.pi}`);
    const tariff = run('gumruk 100');
    assert.ok(tariff.net > b.net && tariff.pi >= b.pi + 5 && tariff.g < b.g && tariff.exports / tariff.gdp < (b.exports / b.gdp) * 0.8, `${kind} gumruk`);
    const cut = run('gider yari');
    assert.ok(cut.net > b.net && cut.g <= b.g - 1 && cut.soc < calm[kind][0].soc && cut.edu < calm[kind][0].edu, `${kind} gider: ${cut.g} ${cut.soc} ${cut.edu}`);
  }
});

test('E-06: ucu birden kirilgan ulkeyi 6 ayda (ve 24 ayda) Yuksek istikrara cikarmaz; faiz +20 neti bir anda cokertmez', () => {
  for (const r of course('fragile', SHOCKS['ucu birden'], HOR)) assert.ok(r.stab < LV.indexOf('high'), String(r.stab));
  const rows = course('fragile', SHOCKS['faiz +20'], [12]);
  assert.ok(rows[0].net > calm.fragile[0].net - 3, `anlik net ${rows[0].net} (eskiden -%155)`);
  assert.ok(rows[1].net < calm.fragile[5].net - 20, 'bir yilda faiz borca gecmeye baslar');
  // yilda yaklasik dortte bir
  const c = country('fragile');
  c.put('econ', { interestRate: 32 });
  c.skip(12);
  assert.ok(Math.abs(c.s.govs.TUR.model.debtRate - 17) < 0.05, String(c.s.govs.TUR.model.debtRate));
});

test('E-06: taban gider capasi yoksa (eski kart) gider kesintisi bagi calismaz; alan ilk kez dolunca ve Yeni dengede yazilir', () => {
  const c = country('middle');
  const card = { ...c.s.govs.TUR, id: 'TUR' };
  const ctx = c.ctx();
  const { exp: _e, ...anc } = card.model.anc; // eslint-disable-line no-unused-vars
  const old = { ...card, model: { ...card.model, anc } };
  const cut = { ...old, baseExpense: card.baseExpense / 2 };
  assert.equal(econView(cut, ctx).card.econ.gdpGrowth, econView(card, ctx).card.econ.gdpGrowth);
  assert.equal(econView(cut, ctx).skip.B49, 'noData');
  assert.equal('exp' in syncAnchors(old, cut, ctx).model.anc, false, 'eski karta capa uydurulmaz');
  assert.equal(rebaseCard(cut, ctx).model.anc.exp, rebaseCard(cut, ctx).baseExpense);
  const { baseExpense: _b, ...bare } = old; // eslint-disable-line no-unused-vars
  assert.equal(syncAnchors(bare, { ...bare, baseExpense: 5e9 }, ctx).model.anc.exp, 5e9);
});

// ---------------------------------------------------------------- E-08

test('E-08: kirilgan ulke %25, %60, %150 enflasyonla: dolar kisi basi gercek buyumeden yilda en cok %2 ayrilir; yuksek enflasyon istikrara yaramaz', () => {
  const rows = [25, 60, 150].map((pi) => course('fragile', null, [6, 12, 24, 36, 60], { tune: { inflation: pi } }));
  for (const r of rows) {
    for (const [i, m] of [[3, 24], [5, 60]]) {
      const y = (a, b) => ((a / b) ** (12 / m) - 1) * 100;
      const gap = Math.abs(y(r[i].usd, r[0].usd) - y(r[i].realPc, r[0].realPc));
      // SPEC-v46 Y9: borcunu odeyemeyen ulkenin parasi enflasyon farkindan hizli kayar
      if (r[i].months < -6) assert.ok(gap > 2 && gap < 18, `${m}. ay, odeyemiyor: fark ${gap}`);
      else assert.ok(gap <= 2.0001, `${m}. ay: fark ${gap}`);
    }
    assert.ok(r[3].fx > r[0].fx);
  }
  for (let i = 1; i < 6; i++) assert.ok(rows[0][i].stab >= rows[1][i].stab && rows[1][i].stab >= rows[2][i].stab, `${i}: ${rows.map((r) => r[i].stab)}`);
  // kurulum: faiz enflasyona gore dogar
  const rate = (pi) => M.setupPatch({ kind: 'fragile', currency: 'TRY', perUsd: 40, tune: { inflation: pi } }).econ.interestRate;
  assert.ok(rate(25) === 12 && rate(60) > 25 && rate(150) > rate(60) && rate(1000) <= 100 && rate(2) >= 1 && rate(2) < 12);
});

test('E-08: enflasyonun erittigi borc istikrara yaramaz (yuzde 10 ustu); ayni tipte dusuk enflasyonlu ulke hicbir ayda geride kalmaz', () => {
  for (const kind of ['middle', 'rich']) {
    const [low, ...rest] = [8, 15, 25, 60, 150].map((pi) => course(kind, null, [12, 24, 36, 60], { tune: { inflation: pi } }));
    for (const r of rest) r.forEach((x, i) => assert.ok(x.stab <= low[i].stab, `${kind} ${x.pi} ${i}: ${x.stab} > ${low[i].stab}`));
  }
  // gider kesip kasayi duzelten kirilgan ulke de enflasyon yuksekken istikrar kazanmaz
  for (const r of course('fragile', SHOCKS['gider yari'], [12, 24, 60])) assert.ok(r.stab <= 2, String(r.stab));
  // enflasyon yuzde 10'a inince kasanin ve borc yukunun duzelmesi sayilir
  const c = country('fragile');
  c.top({ baseIncome: c.s.govs.TUR.baseIncome * 2 });
  assert.equal(c.view().eq['welfare.stability'], 0);
  c.put('econ', { inflation: 9 });
  assert.ok(c.view().eq['welfare.stability'] > 0);
});

test('E-02: nufusun tam sayiya yuvarlanmasi ani nufus degisimi sayilmaz (on bin kisilik ulke, gun gun bir yil)', () => {
  const c = country('middle');
  const e = econ0(11000 / 30e6);
  c.act('gov:reset', { id: 'TUR' });
  c.act('gov:update', { id: 'TUR', patch: e });
  for (let i = 1; i <= 365; i++) c.setDate(addDays(D, i));
  assert.equal(c.view().card.econ.gdp, c.s.govs.TUR.econ.gdp);
});

test('son tarih ilerlemesi GSYIH degerini ekrandaki haliyle yazar (ani nufus kaybi payi dahil)', () => {
  const c = country('middle');
  SHOCKS['nufus -%20'](c);
  const was = c.view().card.econ.gdp;
  c.skip(3);
  const [a, b] = c.s.govs.TUR.model.last.d['econ.gdp'];
  assert.ok(near(a, was, 1e-9) && near(b, c.view().card.econ.gdp, 1e-9), `${a} ${was}`);
});

test('E-08: kur kaymasi sok sayilmaz, dovizli borcun yerel karsiligi artar; USD, kullanilmayan ve bagli ulkesi olmayan para oynamaz', () => {
  const c = country('fragile');
  c.act('gov:update', { id: 'GRC', patch: { currency: 'EUR', econ: { gdp: 1e11, inflation: 90 } } }); // bagli degil
  c.act('fx:update', { rates: { JPY: 150 } });
  c.act('gov:loan', { id: 'TUR', action: 'record', loan: { cur: 'USD', amount: 1e9, rate: 6 } });
  c.act('fx:update', { shock: { code: 'TRY', pct: -20 } });
  const eur = JSON.stringify(fxOf(c).rates.EUR);
  const e0 = fxOf(c).rates.TRY;
  const local = c.view().loans[0].local;
  c.skip(12);
  const e = fxOf(c).rates.TRY;
  assert.ok(e.perUsd > e0.perUsd * 1.2);
  assert.ok(near(e.ref / e.perUsd, e0.ref / e0.perUsd, 1e-4), 'sok referansi ayni oranda kayar');
  assert.equal(e.refAt, e0.refAt);
  assert.equal(e.drift, addM(D, 12));
  assert.ok(e.was < e.perUsd);
  assert.ok(near(c.view().loans[0].local, local * (e.perUsd / e0.perUsd), 1e-9));
  assert.equal(JSON.stringify(fxOf(c).rates.EUR), eur);
  assert.deepEqual(fxOf(c).rates.JPY, { perUsd: 150 });
  assert.equal(fxOf(c).rates.USD, undefined);
  // elle belirlenen kur gecer, aciklama alani kalkar
  c.act('fx:update', { rates: { TRY: 70 } });
  assert.deepEqual([fxOf(c).rates.TRY.perUsd, fxOf(c).rates.TRY.drift], [70, undefined]);
});

test('E-08: ayni parayi kullanan ulkeler GSYIH agirligiyla; ABD karti bagliysa dolarin enflasyonu onunki', () => {
  const fx = normalizeFx({ rates: { EUR: { perUsd: 1 } } });
  const pull = (pi, weight, days = 365) => ({ code: 'EUR', pi, days, weight });
  const r = (pulls, usd) => driftRates(fx, pulls, usd, '2026-04-01').fx.rates.EUR.perUsd;
  assert.ok(near(r([pull(10, 3), pull(50, 1)], 2), 1.2 / 1.02, 1e-5));
  assert.ok(near(r([pull(10, 0), pull(50, 0)], 2), 1.3 / 1.02, 1e-5), 'GSYIH bilinmiyorsa esit');
  assert.ok(near(r([pull(10, 1)], 21), 1.1 / 1.21, 1e-5));
  assert.equal(driftRates(fx, [pull(2, 1)], 2, '2026-04-01').fx, fx, 'fark yoksa tablo aynen');
  assert.equal(driftRates(fx, [{ ...pull(50, 1), code: 'TRY' }], 2, '2026-04-01').fx, fx, 'kuru olmayan para');
  // sunucu: ABD kartinin enflasyonu okunur
  const us = (pi) => { const c = country('middle'); country('rich', { c, id: 'USA', cur: 'USD', perUsd: 1, tune: { inflation: pi } }); c.skip(12); return fxOf(c).rates.TRY.perUsd; };
  assert.ok(us(8) < us(2) && near(us(8), 40, 1e-3), 'ayni enflasyonda kur durur');
  // dolu tabloda once aciklama alanlari birakilir
  const big = { rates: Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`${String.fromCharCode(65 + Math.floor(i / 26))}${String.fromCharCode(65 + (i % 26))}X`, { perUsd: 1.23456 }])), custom: [{ code: 'QQQ', name: 'x'.repeat(40) }] };
  const pulls = Object.keys(big.rates).map((code) => ({ code, pi: 50, days: 31, weight: 1 }));
  const full = driftRates({ ...big, pad: 'y'.repeat(8000) }, pulls, 2, '2026-04-01');
  assert.equal(full.codes.length, 200);
  assert.ok(JSON.stringify(full.fx).length < FX_BYTES_MAX + 1 && full.fx.rates.AAX.was === undefined);
});

// ---------------------------------------------------------------- zaman

// Sarsilmis bir komite: iki ulke, ayni para ve ayri para, dovizli ve vadeli borc, sok, eksi kasa, degisen faiz
function shaken() {
  const c = country('fragile');
  country('middle', { c, id: 'AZE', cur: 'TRY' });
  country('middle', { c, id: 'GRC', cur: 'EUR', perUsd: 0.9, tune: { inflation: 20 } });
  for (const [id, cur] of [['TUR', 'EUR'], ['GRC', 'TRY']]) {
    c.act('gov:loan', { id, action: 'record', loan: { cur, amount: cur === 'EUR' ? 3e9 : 4e11, rate: 7, due: addDays(D, 47) } });
    c.act('gov:loan', { id, action: 'record', loan: { cur: 'USD', amount: 2e9, rate: 7 } });
  }
  c.act('fx:update', { shock: { code: 'TRY', pct: -25 } });
  c.put('econ', { interestRate: 30, tariff: 40, budget: -2e11 });
  c.put('econ', { population: 27e6 });
  // model kapali, yalniz dovizli borcu olan ulke: faizi kayan kurla
  c.act('gov:update', { id: 'CYP', patch: { currency: 'EUR', econ: { budget: 1e9, gdp: 1e10 }, baseIncome: 1e8, baseExpense: 9e7 } });
  c.act('gov:loan', { id: 'CYP', action: 'record', loan: { cur: 'TRY', amount: 5e10, rate: 10 } });
  return c;
}
const sums = (card) => card.ledger.reduce((n, r) => n + r.amount, 0);
function same(a, b, label, eps = 1e-6) {
  for (const id of Object.keys(a.s.govs)) {
    const [x, y] = [a.s.govs[id], b.s.govs[id]];
    for (const k of Object.keys(x.econ)) assert.ok(near(x.econ[k], y.econ[k], eps), `${label} ${id} ${k}: ${x.econ[k]} ${y.econ[k]}`);
    assert.ok(near(sums(x), sums(y), eps), `${label} ${id} defter`);
    const bare = (l) => (l || []).map(({ k: _k, ...r }) => r); // eslint-disable-line no-unused-vars
    assert.deepEqual(bare(x.loans), bare(y.loans));
    if (!x.model) continue;
    assert.deepEqual(x.model.off, y.model.off, `${label} ${id} dereceler`);
    for (const k of ['price', 'wage', 'pop', 'debtRate']) assert.ok(x.model[k] === y.model[k] || near(x.model[k], y.model[k], eps), `${label} ${id} ${k}`);
  }
  assert.deepEqual(a.s.settings.fx, b.s.settings.fx, `${label} kur`);
}

test('zaman: 30 kez +1 gun = bir kez +1 ay, 24 kez +1 ay = bir kez +24 ay (kart, defter toplami, kur)', () => {
  const days = shaken();
  const once = shaken();
  for (let i = 1; i <= 61; i++) days.setDate(addDays(D, i)); // 1 Mayis
  once.skip(2);
  same(once, days, 'gun gun', 1e-5); // kisi sayilari her gun tam sayiya yuvarlanir
  const months = shaken();
  const jump = shaken();
  for (let i = 0; i < 24; i++) months.skip(1);
  jump.skip(24);
  same(jump, months, 'ay ay', 1e-5);
  // bir atlayis tek kasa satiri (vade satirlari ayri)
  assert.equal(jump.s.govs.TUR.ledger.filter((r) => r.days).length, 1);
  assert.equal(jump.s.govs.CYP.ledger.length, 1);
  assert.ok(jump.s.govs.CYP.ledger[0].src.fxi > 0);
});

test('zaman: o ayin faizi ve vadesi o ayin kuruyla; tarih geri alinip yeniden ilerleyince kur iki kez kaymaz', () => {
  const c = country('fragile');
  c.act('gov:loan', { id: 'TUR', action: 'record', loan: { cur: 'USD', amount: 1e9, rate: 6, due: addDays(addM(D, 8), 14) } });
  c.skip(12);
  const row = c.s.govs.TUR.ledger.find((r) => r.loan);
  assert.ok(row.loan.perUsd > 40 * 1.1 && row.loan.perUsd < fxOf(c).rates.TRY.perUsd, 'vade Kasim kuruyla');
  const p = country('fragile');
  p.skip(8);
  assert.equal(row.loan.perUsd, fxOf(p).rates.TRY.perUsd);
  const fx = JSON.stringify(fxOf(c));
  c.setDate(addM(D, 6));
  c.setDate(addM(D, 12));
  assert.equal(JSON.stringify(fxOf(c)), fx);
  // elle isleme kuru oynatmaz
  c.act('gov:settle', { through: addM(D, 12) });
  assert.equal(JSON.stringify(fxOf(c)), fx);
});

test('zaman: kur kaymasi tarih isleminin parcasi, ayni Ctrl+Z ile doner', () => {
  const c = country('fragile');
  const history = createHistory();
  let clock = 1e6;
  const act = (kind, payload, ctx = {}) => {
    const before = captureHistory(c.s, captureState(c.s));
    const res = applyOp(c.s, c.admin, { kind, ...payload }, ctx);
    history.record(c.s, { profile: c.admin, tab: 'sekmeAnahtari_v40eko01', op: { kind, ...payload }, res, before, now: (clock += 5000) });
    return res;
  };
  const was = JSON.stringify([c.s.govs, c.s.settings]);
  const r = act('session:update', { patch: { settings: { gameDate: addM(D, 3) } } });
  assert.deepEqual(r.data.settle.fx, ['TRY']);
  assert.equal(r.data.session.settings.fx.rates.TRY.drift, addM(D, 3), 'yanittaki oturum kayan kuru tasir');
  act('history:undo', {}, { history: history.forTab(c.s, c.admin, 'sekmeAnahtari_v40eko01') });
  assert.equal(JSON.stringify([c.s.govs, c.s.settings]), was);
});

test('zaman: sinira takilan kart kuru etkilemez; ay ortasinda acilan ekonomi yalniz islenen gun kadar kaydirir', () => {
  const c = country('fragile');
  const ok = { id: 'TUR', card: { ...c.s.govs.TUR, id: 'TUR' } };
  const huge = normalizeGov({ ...ok.card, econ: { ...ok.card.econ, gdp: 9.9e20, inflation: 900 } }, 'AZE');
  const a = settleTogether([ok], { to: addM(D, 6), fx: fxOf(c) });
  const b = settleTogether([{ id: 'AZE', card: huge }, ok], { to: addM(D, 6), fx: fxOf(c) });
  assert.deepEqual(b.results.get('AZE'), { skip: 'limit' });
  assert.deepEqual(b.fx, a.fx);
  assert.deepEqual(b.results.get('TUR').card, a.results.get('TUR').card);
  assert.deepEqual(settleCard(ok.card, { to: addM(D, 0) }), null);
  const late = country('fragile', { date: '2026-03-21' });
  late.setDate('2026-04-01');
  const full = country('fragile');
  full.setDate('2026-04-01');
  const move = (x) => Math.log(fxOf(x).rates.TRY.perUsd / 40);
  assert.ok(near(move(late) / move(full), 11 / 31, 0.01), `${move(late) / move(full)}`);
});

// ---------------------------------------------------------------- D-04, E-10, E-18

test('D-04, E-10: bu yilin anaparasi faizsiz; ilk kalem yalniz bu yilki vadesi kadar oynatir; kaleme bolunmemis pay yenilenir, kasadan dusmez', () => {
  const c = country('middle');
  const a = c.view().calc;
  assert.equal(a.dueThisYear, c.s.govs.TUR.econ.debtDue);
  assert.equal(a.renewThisYear, a.dueThisYear);
  c.act('gov:loan', { id: 'TUR', action: 'record', loan: { cur: 'USD', amount: 1e9, rate: 8 } });
  assert.equal(c.view().calc.dueThisYear, a.dueThisYear, 'vadesiz kalem oynatmaz');
  c.act('gov:loan', { id: 'TUR', action: 'record', loan: { cur: 'USD', amount: 2e9, rate: 8, due: addM(D, 6) } });
  assert.equal(c.view().calc.dueThisYear, a.dueThisYear + 2e9 * 40);
  const p = country('middle');
  const q = country('middle');
  q.put('econ', { debtDue: undefined });
  const [x, y] = [p, q].map((z) => { const g = z.view().card.econ.gdpGrowth; z.skip(1); return [g, z.s.govs.TUR.econ.budget]; });
  assert.deepEqual(x, y, 'pay kasadan dusmez');
});

test('E-18: issiz is gucunu asamaz; sinir disi deger sunucuda reddedilir, eski deger ve gorunen deger sinirdaysa gecer', () => {
  const c = country('middle');
  c.put('econ', { laborForce: 1e6 });
  const v = c.view();
  assert.equal(v.calc.unemploymentRate, 100);
  assert.equal(v.card.econ.unemployed, v.card.econ.laborForce);
  for (const r of Object.values(v.why)) assert.ok(near(whySum(r), whyValue(r), 1e-6));
  const bad = (sec, o, re) => { const was = JSON.stringify(c.s.govs); assert.throws(() => c.put(sec, o), re); assert.equal(JSON.stringify(c.s.govs), was); };
  bad('welfare', { workHours: 500 }, /Günlük çalışma saati: 4 ile 16 arasında olmalı/);
  bad('welfare', { literacy: 101 }, /Okuryazarlık/);
  bad('econ', { gdp: -1 }, /en az 0 olmalı/);
  bad('econ', { unemployed: 5e6 }, /İşsiz: 0 ile 1\.000\.000 arasında/);
  // eski kayittaki sinir disi deger: baska alan yazilirken takilmaz
  c.s.govs.TUR = normalizeGov({ ...c.s.govs.TUR, welfare: { ...c.s.govs.TUR.welfare, workHours: 24 } }, 'TUR');
  c.put('welfare', { literacy: 80 });
  // gorunen %100 yabanci pay: bag payi eksiyken taban 100'un ustunde yazilir
  const z = country('middle');
  z.put('welfare', { stability: 'none' });
  const pay = z.view().card.econ.foreignOwnership - z.s.govs.TUR.econ.foreignOwnership;
  assert.ok(pay < 0);
  z.put('econ', { foreignOwnership: 100 - pay });
  assert.equal(Math.round(z.view().card.econ.foreignOwnership), 100);
  assert.throws(() => z.put('econ', { foreignOwnership: 180 }), /Yabancı sahiplik payı/);
  // modelsiz kart
  c.act('gov:update', { id: 'GRC', patch: { econ: { laborForce: 100, unemployed: 100 } } });
  assert.throws(() => c.act('gov:update', { id: 'GRC', patch: { econ: { laborForce: 100, unemployed: 101 } } }), /İşsiz/);
  c.act('gov:update', { id: 'GRC', patch: { econ: { laborForce: 40, unemployed: 100 } } });
  assert.equal(econView({ ...c.s.govs.GRC, id: 'GRC' }, c.ctx()).calc.unemploymentRate, 100);
  assert.equal(outOfLimits('econ', 'budget', -1e12), null);
  assert.equal(outOfLimits('welfare', 'workHours', 16), null);
});

test('E-18: Excel ve yapistirmada sinir disi sayi alinmaz, on izlemede soylenir', () => {
  const r = parsePasted('Economic data\tAmount\nLabour force\t1000\nUnemployed\t5000\nInflation\t12\nLiteracy rate\t140', { kind: 'politics' });
  const econ = r.patch.econ || {};
  assert.equal(econ.laborForce, 1000);
  assert.equal(econ.unemployed, undefined);
  assert.equal(econ.inflation, 12);
  assert.equal(r.patch.welfare, undefined);
  const rows = r.rows.filter((x) => x.note && x.note.code === 'limit');
  assert.deepEqual(rows.map((x) => [x.key, x.value, x.skipped]), [['unemployed', null, true], ['literacy', null, true]]);
  assert.equal(r.warnings.filter((w) => w.code === 'limit').length, 2);
});

// ---------------------------------------------------------------- capa ilkesi ve metinler

test('capa ilkesi: hicbir deger degismemisse yeni baglar sifir; bes yil sonra da; Yeni denge neti korur', () => {
  for (const kind of KINDS) {
    const c = country(kind);
    for (const r of Object.values(c.view().why)) for (const l of r.links) assert.equal(Math.abs(l.v), 0, `${kind} ${l.id}`);
    for (const e of Object.values(c.view().eq)) assert.equal(e, 0);
    c.put('econ', { interestRate: 20, population: 25e6, imports: c.s.govs.TUR.econ.imports / 2, tariff: 30 });
    c.top({ baseExpense: c.s.govs.TUR.baseExpense * 0.8 });
    c.skip(7);
    const a = c.view();
    for (const r of Object.values(a.why)) assert.ok(near(whySum(r), whyValue(r), 1e-6));
    c.act('gov:model', { id: 'TUR', action: 'rebase' });
    const b = c.view();
    assert.ok(near(a.money.monthly, b.money.monthly, 1e-6), `${kind}: ${a.money.monthly} ${b.money.monthly}`);
    assert.ok(near(a.card.econ.gdp, b.card.econ.gdp, 1e-6) && near(a.calc.totalDebt, b.calc.totalDebt, 1e-6));
    for (const r of Object.values(b.why)) for (const l of r.links) assert.ok(Math.abs(l.v) < 1e-6 * Math.max(1, Math.abs(r.value)), `${kind} ${l.id}`);
    assert.ok(modelAnchors(c.s.govs.TUR, c.ctx()).anc.exp > 0);
  }
});

test('sakin ulke 24 ay bugunku gibi makul; yeni baglarin iki dilli cumlesi var', () => {
  for (const r of calm.middle) assert.ok(r.g === 4 && r.pi === 8 && r.stab === 3 && r.net >= 0);
  for (const r of calm.rich) assert.ok(r.g === 2 && r.pi === 2.5 && r.stab === 4 && r.net >= 7.9);
  const f = calm.fragile.at(-1);
  // SPEC-v47 B2: kirilgan ulkenin bosalan kasasi borca doner, istikrari iki yil sonra yerinde (eskiden 1)
  assert.ok(f.stab === 2 && f.g > -2 && f.pi === 25 && f.net < 0 && f.net > -30 && f.months > -0.1);
  for (const l of LINKS.slice(39)) { assert.ok(l.up.label && l.up.labelEn, l.id); assert.ok(!/["'—]/.test(l.up.label), l.id); }
  assert.equal(LINK_BY_ID.B50.when, 'T');
});
