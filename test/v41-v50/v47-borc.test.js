// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v47 B2: bosalan kasanin acigi borca yazilir, istikrari kasanin bosalmasi
// degil borcun yuku basamak basamak indirir; borc veren kalmayinca ulke odeyememeye gider. Butun rakamlar komitenin kurgusudur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays, addM, country, D, legacy, read, scene, write } from '../yardimcilar/v41-ortak.js';
import { applyOp } from '../../server/ops.js';
import { loadCountryNames } from '../../server/country-names.js';
import { econView, LOAD, upOpen } from '../../shared/econ-link.js';
import { FILL_CASH } from '../../shared/gov-real.js';
import { normalizeGov } from '../../shared/gov.js';
import { newsDiff, newsParts } from '../../shared/gov-news.js';
import { readFileSync } from 'node:fs';

loadCountryNames();
const gov = (c, id = 'TUR') => c.s.govs[id];
const near = (a, b, e, note = '') => assert.ok(Math.abs(a - b) <= Math.abs(b) * e + 1e-6, `${note} ${a} ~ ${b}`);
const real = (ids, fill = true, date = '2026-01-01') => { const c = scene(date); c.act('gov:setup', { list: ids.map((id) => ({ id, kind: 'real', fill })) }); return c; };
const spend = (c, share, id = 'TUR') => { // GSYIH'nin share %'si kadar yillik ek gider; capasi da oynar (kamu hizmeti artisi sayilmaz)
  const more = (econView({ ...gov(c, id), id }, c.ctx ? c.ctx() : {}).card.econ.gdp * share) / 1200;
  write(c, id, (g) => ({ ...g, baseExpense: (g.baseExpense || 0) + more, model: { ...g.model, anc: { ...g.model.anc, exp: (g.baseExpense || 0) + more } } }));
};
const stab = (c, id = 'TUR') => ['none', 'inadequate', 'low', 'moderate', 'high', 'veryHigh'].indexOf(c.view(id).card.welfare.stability);

test('dolu kurulum, 60 ay: olaysiz hicbir ulke, %1,5 ek giderle en cok bes ulke istikrar kaybeder; %8 ile cogu kaybeder', () => {
  const ids = Object.keys(JSON.parse(readFileSync(new URL('../../public/data/ulke-verisi.json', import.meta.url), 'utf8')).ulkeler).filter((x, i) => i % 4 === 0 && x !== 'CHI' && x !== 'GIB');
  const run = (share) => {
    const c = real(ids);
    const was = ids.map((id) => stab(c, id));
    if (share) for (const id of ids) if (c.view(id).card.econ.gdp) spend(c, share, id);
    c.skip(60);
    return ids.filter((id, i) => stab(c, id) < was[i]).length;
  };
  assert.equal(run(0), 0);
  assert.ok(run(1.5) <= 5);
  assert.ok(run(8) > ids.length * 0.5);
});

test('yuk basamak basamak indirir: once borc, 15 puanda bir, 40 puanda iki basamak; 60 puani asinca kimse borc vermez, kasa eksiye iner, sonunda odeyemez', () => {
  const c = country('rich', { tune: { budget: 0 } });
  spend(c, 18);
  const s0 = stab(c);
  const seen = [];
  for (let m = 1; m <= 84; m++) {
    c.skip(1);
    const v = c.view();
    seen.push({ load: v.calc.debtLoad || 0, st: stab(c), cash: gov(c).econ.budget, shut: !!v.calc.noLender, unpaid: !!v.calc.unpaid });
  }
  const at = (fn) => seen.findIndex(fn);
  const [one, two, shut, broke] = [at((x) => x.st === s0 - 1), at((x) => x.st === s0 - 2), at((x) => x.shut), at((x) => x.unpaid)];
  assert.ok(one > 6 && one < two && two < shut && shut < broke, JSON.stringify([one, two, shut, broke]));
  assert.ok(seen[one].load > LOAD.steps[0] - 3 && seen[one - 1].load < LOAD.steps[0] + 3);
  assert.ok(seen[two].load > LOAD.steps[1] - 3);
  assert.ok(seen.slice(0, shut).every((x) => Math.abs(x.cash) < 1), 'borc bulunurken kasa eksiye inmez');
  assert.ok(seen[broke].cash < 0);
  assert.ok(c.view().calc.interestToIncome > 10, 'faiz yuku ekranda');
  const why = c.view().eqWhy['welfare.stability'];
  assert.ok(why.includes('cash'));
});

test('bosalan kasa tek basina istikrari ve sosyal hizmeti oynatmaz; borc toplaminda hicbir sey kaybolmaz, hareket satiri kasayi tutar', () => {
  const c = country('middle', { tune: { budget: 0 } });
  spend(c, 2);
  const was = gov(c);
  const s0 = stab(c);
  c.skip(12);
  assert.equal(stab(c), s0);
  const g = gov(c);
  assert.deepEqual(g.model.off ?? {}, {});
  assert.ok(g.econ.debt > was.econ.debt);
  const row = g.ledger.reduce((n, r) => n + r.amount, 0);
  near(g.econ.budget, was.econ.budget + row, 1e-9);
  assert.ok(g.ledger.some((r) => r.src && r.src.fin > 0), 'yeni borc satirda');
  assert.equal(c.view().money.owed, true);
});

test('gun gun, ay ay ve tek atlayis ayni: borcla tasiyan, borcu bilinmeyen, borc bulamayan ve v46 ile acilmis kartta', () => {
  const make = () => {
    const c = scene('2026-01-17');
    c.act('gov:setup', { list: [['TUR', true], ['POL', FILL_CASH], ['GRC', true], ['EGY', FILL_CASH], ['BRA', true]].map(([id, fill]) => ({ id, kind: 'real', fill })) });
    for (const id of ['TUR', 'POL', 'GRC', 'EGY', 'BRA']) { spend(c, 14, id); c.act('gov:update', { id, set: { 'econ.budget': Math.round(gov(c, id).baseIncome * (id === 'BRA' ? -3 : 0.7)) } }); }
    write(c, 'GRC', (g) => ({ ...g, model: { ...g.model, debtRef: g.model.debtRef - 59 } }));
    write(c, 'EGY', (g) => { const { debtRef: _d, ...model } = g.model; return { ...g, model }; }); // eslint-disable-line no-unused-vars
    c.act('gov:loan', { id: 'TUR', action: 'record', loan: { cur: 'USD', amount: 2e10, rate: 5, due: '2026-07-09' } });
    return c;
  };
  const end = '2027-02-11';
  const [one, months, days] = [make(), make(), make()];
  one.setDate(end);
  for (let m = 1, d; (d = addM('2026-01-17', m)) < end; m++) months.setDate(d);
  months.setDate(end);
  for (let d = '2026-01-17'; d < end;) { d = addDays(d, 1); days.setDate(d); }
  assert.ok(gov(one, 'GRC').model.shut === 1, 'borc veren kalmayan ulke de var');
  assert.ok(gov(one, 'POL').model.raised > 0 && gov(one, 'POL').econ.debt === undefined);
  for (const x of [months, days]) for (const id of ['TUR', 'POL', 'GRC', 'EGY', 'BRA']) {
    const [a, b] = [gov(x, id), gov(one, id)];
    const gdp = b.econ.gdp;
    assert.ok(Math.abs((a.econ.budget || 0) - (b.econ.budget || 0)) < 1e-6 * gdp, `${id} kasa ${a.econ.budget} ${b.econ.budget}`);
    assert.ok(Math.abs((a.econ.debt || 0) + (a.model.raised || 0) - (b.econ.debt || 0) - (b.model.raised || 0)) < 1e-6 * gdp, `${id} borc ${a.model.raised} ${b.model.raised} ${a.econ.debt} ${b.econ.debt} ${gdp}`);
    near(a.econ.gdp, gdp, 1e-6, id);
    near(a.model.debtRef, b.model.debtRef, 1e-5, `${id} alisilmis borc`);
    assert.deepEqual([a.model.off, a.model.shut, a.model.unpaid], [b.model.off, b.model.shut, b.model.unpaid], id);
  }
});

test('v46 ile acilmis kart: yuklenince ekran ayni, gun gun hicbir sayi sicramaz; eksi kasa ayda en cok bir aylik gelir kadar ic borca doner', () => {
  const c = country('middle', { tune: { budget: 0 } });
  c.put('econ', { budget: -3 * gov(c).baseIncome });
  c.top({ baseExpense: gov(c).baseExpense * 1.2 });
  const born = c.view();
  write(c, 'TUR', (g) => { const { debtRef: _d, ...model } = g.model; return { ...g, model }; }); // eslint-disable-line no-unused-vars
  assert.ok(upOpen(gov(c).model));
  const a = c.view();
  for (const k of ['money', 'calc']) assert.deepEqual({ ...a[k], debtLoad: 0, owed: 0 }, { ...born[k], debtLoad: 0, owed: 0 }, k);
  for (const k of ['econ', 'welfare', 'health']) assert.deepEqual(a.card[k], born.card[k], k);
  let was = read(c);
  const gap = was.months;
  for (let i = 1; i <= 75; i++) {
    c.setDate(addDays(D, i));
    const now = read(c);
    const ms = c.s.settings.gameDate.endsWith('-01');
    assert.ok(Math.abs(now.net - was.net) < (ms ? 2 : 0.3) && Math.abs(now.g - was.g) < 0.8 && Math.abs(now.pi - was.pi) < 0.8, `${c.s.settings.gameDate}: ${JSON.stringify(was)} ${JSON.stringify(now)}`);
    assert.ok(Math.abs(now.months - was.months) <= (ms ? 1.1 : 0.1), `${c.s.settings.gameDate} kasa ${was.months} -> ${now.months}`);
    assert.ok(Math.abs(now.stab - was.stab) <= (ms ? 1 : 0));
    was = now;
  }
  assert.ok(gap < -2.9 && was.months > -1.9, `${gap} -> ${was.months}`);
  assert.ok(gov(c).model.debtRef > 0);
});

test('v46 oncesi kart ve bagli ekonomisi kapali kart: yeni kural ilk ay basina dek islemez, acildigi gun ekran ayni', () => {
  const c = country('fragile');
  legacy(c);
  const was = read(c);
  c.setDate(addDays(D, 1));
  assert.ok(upOpen(gov(c).model));
  assert.equal(gov(c).model.debtRef, undefined);
  assert.equal(read(c).stab, was.stab);
  c.setDate(addM(D, 1));
  assert.ok(gov(c).model.debtRef >= 0);
  assert.equal(c.view().calc.debtLoad, undefined, 'o gune kadarki borc alisilmis sayilir');
});

test('alisilmis borc: acilis acigi ve fiyatlarla buyuyen dis borc yuk sayilmaz; elle alinan buyuk kredi sayilir; "Yeni denge" bugunku borcu denge yapar', () => {
  const c = real(['USA', 'LBN', 'TUR']);
  c.skip(48);
  for (const id of ['USA', 'LBN']) assert.ok((c.view(id).calc.debtLoad || 0) < 8, `${id} ${c.view(id).calc.debtLoad}`);
  const gdp = c.view('TUR').card.econ.gdp;
  c.act('gov:loan', { id: 'TUR', action: 'take', loan: { cur: 'TRY', amount: Math.round(gdp * 0.3), rate: 10, due: '2040-01-01' } });
  c.act('gov:ledger', { id: 'TUR', amount: -Math.round(gdp * 0.3), note: 'harcandi' });
  const L = c.view('TUR').calc.debtLoad;
  assert.ok(L > 20 && L < 32, String(L));
  c.act('gov:model', { id: 'TUR', action: 'rebase' });
  assert.ok((c.view('TUR').calc.debtLoad || 0) < 1);
});

test('"Borcu yapılandır" yuku LOAD.ease puana indirir ve yeniden borc bulunur; alanlar normalizeGov turunda kalir', () => {
  const c = country('middle', { tune: { budget: 0 } });
  c.act('gov:loan', { id: 'TUR', action: 'record', loan: { cur: 'USD', amount: 4e9, rate: 6, due: addM(D, 48) } });
  write(c, 'TUR', (g) => ({ ...g, econ: { ...g.econ, budget: -8 * g.baseIncome }, model: { ...g.model, debtRef: 0 } }));
  write(c, 'TUR', (g) => ({ ...g, econ: { ...g.econ, debt: Math.round(g.econ.gdp * 0.8) } }));
  c.skip(1);
  assert.deepEqual([gov(c).model.shut, gov(c).model.unpaid > 0], [1, true]);
  const back = normalizeGov(JSON.parse(JSON.stringify(gov(c))), 'TUR');
  assert.deepEqual([back.model.shut, back.model.debtRef, back.model.unpaid], [gov(c).model.shut, gov(c).model.debtRef, gov(c).model.unpaid]);
  applyOp(c.s, c.admin, { kind: 'gov:ease', id: 'TUR' }, {});
  assert.ok(c.view().calc.debtLoad <= LOAD.ease + 0.1, String(c.view().calc.debtLoad));
  assert.equal(c.view().calc.noLender, undefined);
  c.skip(2);
  assert.equal(gov(c).model.unpaid, undefined);
  assert.equal(normalizeGov({ econ: { gdp: 1 }, model: { v: 1, price: 1, debtRef: 0 } }, 'TUR').model.debtRef, 0, 'borcsuz ulkenin 0 orani gercek degerdir');
});

test('B4: bagli ekonomisi kapali, kasasi bos alacakliya donen anapara sayilir: kasasi o gun acilir; gun gun, ay ay ve tek atlayis ayni', () => {
  for (const off of [true, false]) {
    const make = () => {
      const c = real(['TUR', 'POL'], FILL_CASH);
      write(c, 'POL', (g) => { const { budget: _b, ...econ } = g.econ; return { ...g, econ }; }); // eslint-disable-line no-unused-vars
      if (off) c.act('gov:model', { id: 'POL', action: 'off' });
      c.act('gov:loan', { id: 'TUR', action: 'record', loan: { cur: 'PLN', amount: 4e9, rate: 0, due: '2026-03-18', lender: 'POL' } });
      return c;
    };
    const [one, months, days] = [make(), make(), make()];
    assert.equal(gov(one, 'POL').econ.budget, undefined);
    one.setDate('2026-03-19');
    for (const d of ['2026-02-01', '2026-03-01', '2026-03-19']) months.setDate(d);
    for (let d = '2026-01-01'; d < '2026-03-19';) { d = addDays(d, 1); days.setDate(d); }
    const b = gov(one, 'POL').econ.budget;
    assert.ok(b > 3.9e9 && b < 4.3e9, `${off}: ${b}`);
    assert.ok(gov(one, 'POL').ledger.some((r) => r.loan && r.loan.kind === 'in' && r.amount === 4e9));
    for (const x of [months, days]) assert.ok(Math.abs(gov(x, 'POL').econ.budget - b) < 2, `${off}: ${gov(x, 'POL').econ.budget} ${b}`);
  }
});

test('"Var olan borcu kaydet" senaryo kurulumudur: yuk sayilmaz, istikrar ve borc bulma oynamaz; kaydi silinince geri gelir; kasaya alinan borc silinince yuk duser', () => {
  for (const fill of [true, false]) {
    const c = real(['TUR', 'EGY'], fill);
    const usd = (id) => c.view(id).calc.gdpPerCapitaUsd * c.view(id).card.econ.population;
    const was = gov(c).model.debtRef;
    const s0 = stab(c);
    const { k } = c.act('gov:loan', { id: 'TUR', action: 'record', loan: { cur: 'USD', amount: Math.round(usd('TUR') * 0.7), rate: 1 } }).data;
    near(gov(c).model.debtRef, was + 70, 1e-3);
    assert.equal(c.view().calc.debtLoad, undefined);
    c.act('gov:loan', { id: 'TUR', action: 'remove', k });
    near(gov(c).model.debtRef, was, 1e-6);
    c.act('gov:loan', { id: 'TUR', action: 'record', loan: { cur: 'USD', amount: Math.round(usd('TUR') * 0.7), rate: 1 } });
    c.skip(6);
    assert.deepEqual([stab(c), gov(c).model.shut], [s0, undefined], String(fill));
    const L = c.act('gov:loan', { id: 'EGY', action: 'take', loan: { cur: 'USD', amount: Math.round(usd('EGY') * 0.3), rate: 1 } }).data.k;
    const up = c.view('EGY').calc.debtLoad;
    assert.ok(up > 28, String(up));
    c.act('gov:loan', { id: 'EGY', action: 'remove', k: L });
    assert.ok((c.view('EGY').calc.debtLoad || 0) < 2);
  }
});

test('kasasi hic girilmemis ulkenin acigi hep borca yazilir: "Borç veren kalmadı" denmez', () => {
  const c = real(['TUR'], false);
  write(c, 'TUR', (g) => ({ ...g, model: { ...g.model, debtRef: 0 } }));
  const gdp = c.view().card.econ.gdp;
  write(c, 'TUR', (g) => ({ ...g, econ: { ...g.econ, debt: Math.round(gdp * 0.9) } }));
  c.skip(2);
  assert.equal(gov(c).model.shut, 1);
  assert.deepEqual([c.view().calc.noLender, gov(c).econ.budget], [undefined, undefined]);
  assert.ok(c.view().calc.debtLoad > 60);
});

test('haber: kasasi biten ulke "kasa boşaldı" diye yazar', () => {
  const at = (budget) => ({ stability: 3, budget, gdp: 1e12, inflation: 5, growth: 2, rate: 1, cur: 'USD', real: true });
  const [x] = newsDiff(new Map([['TUR', at(5e9)]]), new Map([['TUR', at(0)]]));
  assert.ok(x.weight >= 60);
  assert.deepEqual([newsParts(x, false), newsParts(x, true)], [['kasa boşaldı'], ['the treasury ran out']]);
});
