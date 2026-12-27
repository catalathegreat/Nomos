// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v48 C: GSYIH'si girilmemis ulkede borc yuku gelire (o da yoksa gidere) gore
// olculur; kasasi biten ulkenin istikrari bir anda degil basamak basamak iner. Butun rakamlar komitenin kurgusudur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays, addM, army, country, D, read, scene, unit, write } from '../yardimcilar/v41-ortak.js';
import { loadCountryNames } from '../../server/country-names.js';
import { easeCard } from '../../server/ops-gov-ease.js';
import { mergeCard } from '../../server/undo-gov.js';
import { econView, LOAD, upOpen } from '../../shared/econ-link.js';
import { FILL_CASH } from '../../shared/gov-real.js';
import { normalizeGov } from '../../shared/gov.js';
import { planPay } from '../../shared/gov-pay.js';
import { sharePlan } from '../../shared/gov-share.js';
import { upkeepBook } from '../../shared/upkeep-view.js';
import { govLinkContext, linkGovViews, viewOfGov } from '../../shared/visibility.js';
import { heldGains, linkLandHeld, worldInputs } from '../../shared/world-inputs.js';

loadCountryNames();
const LV = ['none', 'inadequate', 'low', 'moderate', 'high', 'veryHigh'];
const gov = (c, id = 'TUR') => c.s.govs[id];
const stab = (c, id = 'TUR') => LV.indexOf(c.view(id).card.welfare.stability);
const load = (c, id = 'TUR') => c.view(id).calc.debtLoad || 0;
const set = (c, o, id = 'TUR') => c.act('gov:update', { id, set: o });
const near = (a, b, e, note = '') => assert.ok(Math.abs(a - b) <= Math.abs(b) * e + 1e-6, `${note} ${a} ~ ${b}`);
const real = (ids, fill = true, date = '2026-01-01') => { const c = scene(date); c.act('gov:setup', { list: ids.map((id) => ({ id, kind: 'real', fill })) }); return c; };
const spend = (c, more, id = 'TUR') => write(c, id, (g) => ({ ...g, baseExpense: (g.baseExpense || 0) + more, model: { ...g.model, anc: { ...g.model.anc, exp: (g.baseExpense || 0) + more } } }));
// Surum 47 ile oynanan kart: gelir payi yok, alisilmis borc yok
const v47 = (c, id = 'TUR') => write(c, id, (g) => { const { debtRef: _b, rise: _r, ...model } = g.model; const { inc: _i, ...anc } = model.anc; return { ...g, model: { ...model, anc } }; }); // eslint-disable-line no-unused-vars
const IDS = ['TUR', 'USA', 'IND', 'DEU', 'EGY', 'MWI', 'LBN', 'BRA', 'NGA', 'POL', 'KEN', 'SAU', 'ARG', 'VNM'];

test('GSYIH silinince sonuc ayni: istikrar, yuk, kasa ve aylik net hem o gun hem 60 ay boyunca; GSYIH hic bilinmiyorsa da yakin', () => {
  const make = (how) => {
    const c = real(IDS);
    const gdp = Object.fromEntries(IDS.map((id) => [id, gov(c, id).econ.gdp]));
    for (const id of IDS) {
      if (how === 'bastan') c.act('gov:model', { id, action: 'off' });
      if (how !== 'tam') set(c, { 'econ.gdp': null }, id);
      if (how === 'bastan') c.act('gov:model', { id, action: 'on' });
      spend(c, (gdp[id] * 7) / 1200, id);
    }
    return c;
  };
  const [a, b, z] = ['tam', 'sil', 'bastan'].map(make);
  for (const id of IDS) {
    assert.equal(gov(b, id).econ.gdp, undefined);
    near(b.view(id).money.monthly, a.view(id).money.monthly, 1e-6, id);
    assert.equal(stab(b, id), stab(a, id));
  }
  const [was, born] = [Object.fromEntries(IDS.map((id) => [id, stab(a, id)])), Object.fromEntries(IDS.map((id) => [id, stab(z, id)]))];
  let fell = 0;
  for (let m = 12; m <= 60; m += 12) {
    for (const c of [a, b, z]) c.skip(12);
    for (const id of IDS) {
      assert.equal(stab(b, id), stab(a, id), `${id} ${m}. ay`);
      assert.ok(Math.abs(load(b, id) - load(a, id)) < 1.5, `${id} ${m}. ay yuk ${load(a, id)} ${load(b, id)}`);
      if (m === 60 && stab(a, id) < was[id]) fell++;
    }
  }
  assert.ok(fell >= 5, `deneme bos olmasin: ${fell}`);
  // hic bilinmeyen GSYIH'de gelir payi ortanca sayilir: cogunlukta en cok bir basamak oynar
  const apart = IDS.map((id) => Math.abs((stab(z, id) - born[id]) - (stab(a, id) - was[id])));
  assert.ok(apart.filter((x) => x <= 1).length >= IDS.length - 2, JSON.stringify(apart));
});

test('GSYIH girilmemis ulke: bosalan kasa tek basina indirmez, yuk 15 puanda bir, 40 puanda iki basamak; 60 puanda borc veren kalmaz; para yoktan dogmaz', () => {
  const c = country('rich', { tune: { budget: 0 } });
  c.act('gov:model', { id: 'TUR', action: 'off' });
  set(c, { 'econ.gdp': null, 'econ.interestRate': 1 });
  c.act('gov:model', { id: 'TUR', action: 'on' });
  const { anc, debtRef } = gov(c).model;
  assert.equal(anc.inc, 0.25);
  near(debtRef, (gov(c).econ.debt / (48 * gov(c).baseIncome)) * 100, 1e-9);
  assert.equal(c.view().calc.debtRatio, undefined, 'GSYIH orani uydurulmaz');
  assert.equal(c.view().calc.gdpPerCapita, undefined);
  spend(c, gov(c).baseIncome * 0.6);
  const s0 = stab(c);
  const seen = [];
  let worth = gov(c).econ.budget - gov(c).econ.debt;
  for (let m = 1; m <= 90; m++) {
    c.skip(1);
    const g = gov(c);
    const v = c.view();
    seen.push({ load: load(c), st: stab(c), shut: !!v.calc.noLender, unpaid: !!v.calc.unpaid, cash: g.econ.budget });
    const row = g.ledger.at(-1);
    const real1 = row.amount - (row.src.fin || 0); // borc disinda giren ve cikan
    near(g.econ.budget - g.econ.debt, worth + real1, 1e-9, `${m}. ay varlik`);
    worth = g.econ.budget - g.econ.debt;
    assert.equal(g.econ.gdp, undefined);
  }
  const at = (fn) => seen.findIndex(fn);
  const [one, two, shut, broke] = [at((x) => x.st === s0 - 1), at((x) => x.st === s0 - 2), at((x) => x.shut), at((x) => x.unpaid)];
  assert.ok(one > 6 && one < two && two < shut && shut < broke, JSON.stringify([one, two, shut, broke]));
  assert.ok(seen[one].load > LOAD.steps[0] - 3 && seen[one - 1].load < LOAD.steps[0] + 3, JSON.stringify(seen[one]));
  assert.ok(seen[two].load > LOAD.steps[1] - 3);
  assert.ok(seen.slice(0, shut).every((x) => Math.abs(x.cash) < 1) && seen[broke].cash < 0);
  assert.equal(c.view().calc.loadBy, 'income');
});

test('gun gun, ay ay ve tek atlayis ayni: GSYIH silinmis, hic bilinmeyen, geliri de bilinmeyen, kasasi bos, surum 47 ile oynanan ve ordulu kartta', () => {
  const make = () => {
    const c = scene('2026-01-17');
    c.act('gov:setup', { list: [['TUR', true], ['PRK', FILL_CASH], ['GRC', true], ['EGY', FILL_CASH], ['BRA', true], ['POL', true]].map(([id, fill]) => ({ id, kind: 'real', fill })) });
    for (const id of ['TUR', 'GRC', 'EGY', 'BRA', 'POL']) set(c, { 'econ.gdp': null }, id);
    for (const id of ['TUR', 'PRK', 'GRC', 'EGY', 'BRA', 'POL']) { spend(c, gov(c, id).baseIncome * 0.5, id); set(c, { 'econ.budget': Math.round(gov(c, id).baseIncome * (id === 'BRA' ? -3 : 0.7)) }, id); }
    set(c, { 'econ.budget': null }, 'EGY');
    set(c, { baseIncome: null }, 'POL');
    v47(c, 'GRC');
    unit(c, army(c, 'TUR'), 300000);
    return c;
  };
  const ids = ['TUR', 'PRK', 'GRC', 'EGY', 'BRA', 'POL'];
  const end = '2027-02-11';
  const [one, months, days] = [make(), make(), make()];
  assert.ok(one.view('TUR').money.parts.army > 0, 'silinen GSYIH orduyu bedelsiz yapmaz');
  one.setDate(end);
  for (let m = 1, d; (d = addM('2026-01-17', m)) < end; m++) months.setDate(d);
  months.setDate(end);
  for (let d = '2026-01-17'; d < end;) { d = addDays(d, 1); days.setDate(d); }
  assert.equal(one.view('POL').calc.loadBy, 'expense');
  for (const x of [months, days]) for (const id of ids) {
    const [a, b] = [gov(x, id), gov(one, id)];
    const size = 12 * (b.baseIncome || b.baseExpense);
    assert.ok(b.model.anc.inc > 0 && b.model.debtRef >= 0, id);
    assert.ok(Math.abs((a.econ.budget || 0) - (b.econ.budget || 0)) < 1e-6 * size, `${id} kasa ${a.econ.budget} ${b.econ.budget}`);
    assert.ok(Math.abs((a.econ.debt || 0) + (a.model.raised || 0) - (b.econ.debt || 0) - (b.model.raised || 0)) < 1e-6 * size, `${id} borc`);
    near(a.model.debtRef, b.model.debtRef, 1e-5, `${id} alisilmis borc`);
    near(a.model.rise || 1, b.model.rise || 1, 1e-8, `${id} gelirin buyumesi`);
    assert.deepEqual([a.model.off, a.model.shut, a.model.unpaid], [b.model.off, b.model.shut, b.model.unpaid], id);
  }
});

test('oyundaki kart: yukleme bayt bayt ayni, kural ilk ay basinda girer, gun gun hicbir sayi sicramaz; o gunku borc alisilmis sayilir', () => {
  for (const broke of [false, true]) {
    const c = country('middle', { tune: { budget: 0 } });
    set(c, { 'econ.gdp': null, 'econ.budget': broke ? Math.round(-3 * gov(c).baseIncome) : 0, baseExpense: Math.round(gov(c).baseExpense * 1.2) });
    unit(c, army(c, 'TUR'), 900000);
    v47(c);
    assert.ok(read(c).net < 30);
    const raw = JSON.stringify(gov(c));
    assert.equal(JSON.stringify(normalizeGov(JSON.parse(raw), 'TUR')), raw);
    assert.equal(c.view().calc.loadBy, undefined);
    let was = read(c);
    for (let i = 1; i <= 75; i++) {
      c.setDate(addDays(D, i));
      const now = read(c);
      const ms = c.s.settings.gameDate.endsWith('-01');
      assert.equal(gov(c).model.anc.inc === undefined, i < 31, c.s.settings.gameDate);
      assert.ok(Math.abs(now.net - was.net) < (ms ? 2 : 0.3) && Math.abs(now.g - was.g) < 0.8 && Math.abs(now.pi - was.pi) < 0.8, `${c.s.settings.gameDate}: ${JSON.stringify(was)} ${JSON.stringify(now)}`);
      assert.ok(Math.abs(now.months - was.months) <= (ms ? 1.1 : 0.1), `${c.s.settings.gameDate} kasa ${was.months} -> ${now.months}`);
      assert.ok(Math.abs(now.stab - was.stab) <= (ms ? 1 : 0));
      if (i === 31) assert.ok(load(c) < 0.1, String(load(c)));
      was = now;
    }
  }
});

test('olcu degisince eski alisilmis borc okunmaz: GSYIH si surum 47 de silinmis kart ve gelir payi kalmis GSYIH li kart ilk ay basinda o gunku borcla baslar', () => {
  const c = country('middle');
  write(c, 'TUR', (g) => { const { gdp: _g, ...econ } = g.econ; return { ...g, econ: { ...econ, debt: econ.debt * 3 } }; }); // eslint-disable-line no-unused-vars
  assert.ok(gov(c).model.debtRef > 0);
  assert.equal(c.view().calc.debtLoad, undefined);
  c.skip(2);
  assert.ok(gov(c).model.anc.inc > 0);
  assert.ok(load(c) < 1, String(load(c)));
  write(c, 'TUR', (g) => ({ ...g, econ: { ...g.econ, gdp: g.model.anc.gdp / 2 }, model: { ...g.model, rise: 1.3 } }));
  c.skip(1);
  assert.deepEqual([gov(c).model.anc.inc, gov(c).model.rise], [undefined, undefined]);
  assert.ok(load(c) < 1);
});

test('yanlis yazilmis GSYIH silinince gelir payi ondan okunmaz; "Yeni denge" silinen GSYIH nin ordusunu bedelsiz yapmaz', () => {
  const c = country('middle');
  set(c, { 'econ.gdp': gov(c).econ.gdp * 1000 });
  set(c, { 'econ.gdp': null });
  assert.equal(gov(c).model.anc.inc, 0.25);
  const b = country('middle');
  set(b, { 'econ.gdp': null });
  unit(b, army(b, 'TUR'), 300000);
  b.skip(3);
  const { parts } = b.view().money;
  assert.ok(parts.army > 0);
  b.act('gov:model', { id: 'TUR', action: 'rebase' });
  near(b.view().money.parts.army, parts.army, 0.1);
});

test('isgal: GSYIH si girilmemis ulkenin geliri buyudukce tutanin payi da buyur; tek atlayis ay ay ilerlemekle ayni', () => {
  linkLandHeld(() => [{ code: 'TR-31', owner: 'IND', holder: 'GRC', party: 'x', units: [], share: 0.004, usd: 1e9, lost: true, gain: ['GRC'] }]);
  try {
    const make = () => { const c = real(['IND', 'GRC']); set(c, { 'econ.gdp': null }, 'IND'); c.skip(1); return c; };
    const [one, months] = [make(), make()];
    one.skip(24);
    for (let i = 0; i < 24; i++) months.skip(1);
    const g = gov(one, 'IND');
    assert.ok(g.model.rise > 1.1);
    const tax = (card) => heldGains([{ owner: 'IND', share: 0.004, gain: ['GRC'] }], (id) => (id === 'IND' ? card : gov(one, id)), one.s.settings.fx).get('GRC');
    near(tax(g) / tax({ ...g, model: { ...g.model, rise: 1 } }), g.model.rise, 1e-9);
    near(gov(months, 'GRC').econ.debt, gov(one, 'GRC').econ.debt, 1e-9);
    const all = (c) => gov(c, 'GRC').ledger.reduce((n, r) => n + ((r.src && r.src.occ) || 0), 0);
    near(all(months), all(one), 1e-7, 'tutulan ilin geliri');
    const { occ } = months.view('GRC').money.parts;
    months.skip(1);
    near(gov(months, 'GRC').ledger.at(-1).src.occ, occ, 0.02, 'ekrandaki tutar islenir');
  } finally { linkLandHeld(null); }
});

test('geliri de girilmemis ulkede aylik gider olcu olur; ikisi de yoksa yuk olculmez, kasa borc yazilmadan eksiye iner', () => {
  const start = (o) => {
    const c = scene();
    c.act('gov:update', { id: 'TUR', patch: { currency: 'USD', econ: { budget: 100, debt: 2000, interestRate: 5, inflation: 2 }, welfare: { stability: 'moderate' }, ...o } });
    if (!gov(c).model) c.act('gov:model', { id: 'TUR', action: 'on' });
    assert.ok(upOpen(gov(c).model));
    return c;
  };
  const a = start({ baseExpense: 100 });
  assert.equal(a.view().calc.loadBy, 'expense');
  near(gov(a).model.debtRef, (2000 / 4800) * 100, 1e-9);
  a.skip(3);
  assert.equal(stab(a), 3, 'kasa bitti, istikrar yerinde');
  assert.ok(gov(a).econ.debt > 2100 && Math.abs(gov(a).econ.budget) < 1);
  a.skip(9);
  assert.equal(stab(a), 2);
  const b = start({ econ: { budget: 10, debt: 60000, interestRate: 5, inflation: 2 } });
  assert.deepEqual([gov(b).model.anc.inc, gov(b).model.debtRef, b.view().calc.loadBy], [undefined, undefined, undefined]);
  b.skip(6);
  assert.equal(gov(b).econ.debt, 60000, 'olculemeyen borc yazilmaz');
  assert.ok(gov(b).econ.budget < -1000);
  assert.equal(gov(b).model.anc.inc, undefined);
});

test('yazim yuku sicratmaz: GSYIH silinir ve geri yazilir, gelir degisir, ic borc ilk kez yazilir; geri yazilan GSYIH orani eskisi gibi', () => {
  const c = real(['TUR', 'EGY']);
  c.skip(14);
  const gdp = gov(c).econ.gdp;
  const [inc, card] = [c.view().money.parts.inc, gov(c)];
  c.act('gov:loan', { id: 'TUR', action: 'take', loan: { cur: 'TRY', amount: Math.round(gdp * 0.3), rate: 10, due: '2040-01-01' } });
  const L = load(c);
  assert.ok(L > 20);
  set(c, { 'econ.gdp': null });
  near(load(c), L, 1e-4, 'silince');
  near(c.view().money.parts.inc, inc, 1e-6, 'gelir');
  set(c, { baseIncome: Math.round(gov(c).baseIncome * 0.6) });
  near(load(c), L, 1e-4, 'gelir azalinca');
  set(c, { baseIncome: card.baseIncome });
  near(load(c), L, 1e-4, 'gelir donunce');
  set(c, { 'econ.gdp': gdp });
  near(load(c), L, 1e-4, 'geri yazinca');
  near(c.view().money.parts.inc, inc, 1e-6, 'gelir');
  assert.deepEqual([gov(c).model.anc.inc, gov(c).model.rise, c.view().calc.loadBy], [undefined, undefined, undefined]);
  c.skip(1);
  near(load(c), L, 0.1, 'bir ay sonra');
  // silindikten sonra gecen aylarda da: geri yazilan GSYIH gelirin ve dis ticaretin o gunku halidir
  set(c, { 'econ.gdp': null });
  c.skip(18);
  const [x, y] = [c.view(), gov(c).model.rise];
  assert.ok(Math.abs(y - 1) > 0.02, String(y));
  set(c, { 'econ.gdp': gdp * 1.5 });
  near(c.view().money.parts.inc, x.money.parts.inc, 1e-6, 'gelir');
  for (const k of ['exports', 'imports']) near(c.view().card.econ[k], x.card.econ[k], 1e-6, k);
  near(load(c), x.calc.debtLoad, 1e-4, 'yuk');
  // ic borcu bilinmeyen, GSYIH'si girilmemis ulke
  const b = real(['PRK'], FILL_CASH);
  set(b, { 'econ.debt': null }, 'PRK');
  b.skip(2);
  const was = load(b, 'PRK');
  set(b, { 'econ.debt': Math.round(gov(b, 'PRK').baseIncome * 30) }, 'PRK');
  near(load(b, 'PRK'), was, 1e-4, 'ilk borc');
  b.act('gov:loan', { id: 'PRK', action: 'record', loan: { cur: 'USD', amount: 5e9, rate: 1 } });
  near(load(b, 'PRK'), was, 1e-4, 'var olan borcu kaydet');
});

test('onizleme, yapilandirma ve toprak: odeme penceresi, "Borcu yapılandır" ve gelen toprak ayni olcuyle', () => {
  const c = real(['TUR', 'GRC', 'PRK'], FILL_CASH);
  set(c, { 'econ.gdp': null });
  const give = (amount) => { const at = (id) => ({ id, card: gov(c, id) }); return planPay({ from: at('TUR'), to: at('GRC'), amount, cur: 'TRY', fx: c.s.settings.fx, ctx: c.ctx() }).giver; };
  const m = gov(c).baseIncome;
  set(c, { 'econ.budget': Math.round(m) });
  assert.equal(give(m * 0.5).short, '');
  assert.equal(give(m * 3).short, 'later');
  c.act('gov:pay', { from: 'TUR', to: 'GRC', amount: Math.round(m * 3), cur: 'TRY', mode: 'grant' });
  assert.ok(gov(c).econ.budget < 0);
  const debt = gov(c).econ.debt;
  c.skip(3);
  assert.ok(Math.abs(gov(c).econ.budget) < 1 && gov(c).econ.debt > debt + m, 'sunucu pencerenin dedigini yapar');
  write(c, 'TUR', (g) => ({ ...g, model: { ...g.model, debtRef: 0, unpaid: 1, shut: 1 } }));
  const v = c.view();
  assert.ok(v.calc.debtLoad > 0);
  const { card } = easeCard(gov(c), { fx: c.s.settings.fx, today: c.s.settings.gameDate, load: 90 });
  near(card.model.debtRef, 90 - LOAD.ease, 1e-6);
  // GSYIH'si girilmemis ulke toprakla borc da alir: yeni borc sayilmaz
  const was = load(c, 'PRK');
  const plan = sharePlan(c.s, { from: 'GRC', into: 'PRK', share: 0.3 });
  const next = econView({ ...plan.govs.PRK, id: 'PRK' }, c.ctx());
  assert.ok(next.calc.totalDebt > (c.view('PRK').calc.totalDebt || 0));
  assert.ok(Math.abs((next.calc.debtLoad || 0) - was) < 0.1, `${next.calc.debtLoad} ${was}`);
  // ic borcu bilinmeyen ulkede basindan beri alinan borc gelirle bolunur
  write(c, 'PRK', (g) => { const { debt: _d, ...econ } = g.econ; return { ...g, econ, model: { ...g.model, raised: 1e9 } }; }); // eslint-disable-line no-unused-vars
  const north = sharePlan(c.s, { from: 'PRK', into: 'GRC', share: 0.4 }).govs.PRK;
  near(north.model.raised / 1e9, north.baseIncome / gov(c, 'PRK').baseIncome, 1e-6);
  // veren GSYIH'si girilmemis ulke: borcla gelir ayni oranda bolunur
  const gone = sharePlan(c.s, { from: 'TUR', into: 'GRC', share: 0.4 });
  near(econView({ ...gone.govs.TUR, id: 'TUR' }, c.ctx()).calc.debtLoad, v.calc.debtLoad, 1e-3);
});

test('delege: kendi ulkesinin yukunu ve neye gore olculdugunu okur; oteki izleyiciye ne yuk, ne olcu, ne gelir payi gider', () => {
  linkGovViews(econView, worldInputs);
  for (const secret of [[], ['econ'], ['ledger']]) {
    const c = real(['TUR'], FILL_CASH);
    set(c, { 'econ.gdp': null });
    spend(c, gov(c).baseIncome);
    c.skip(12);
    const card = { ...gov(c), id: 'TUR', secret, delegation: { profiles: ['d1'], groups: [] } };
    const ctx = govLinkContext(c.s.settings, c.s.items, c.s);
    const [own, other] = ['d1', 'd2'].map((id) => viewOfGov({ id, role: 'delegate', factionId: null }, card, ctx));
    const desk = c.view();
    assert.deepEqual([own.calc.debtLoad, own.calc.loadBy], [desk.calc.debtLoad, 'income']);
    assert.ok(own.calc.debtLoad > 5);
    for (const x of [own, other]) { assert.equal(x.model, undefined); assert.equal(x.econ && x.econ.gdp, undefined); }
    const text = JSON.stringify(other);
    for (const k of ['loadBy', 'debtLoad', 'debtRef', 'bulk', 'rise', '"inc"', 'debtRatio']) assert.ok(!text.includes(k), `${secret} ${k}`);
    if (secret.includes('econ')) assert.ok(!text.includes('baseIncome'));
  }
});

test('ekran: borc bolumu ve "Neden?" satiri yukun gelire ya da gidere gore olculdugunu yazar, GSYIH puani demez', async () => {
  const { modalBox, modalRoot, wait } = await import('../yardimcilar/v25-komutanlik-ortak.js');
  const LN = await import('../../public/js/gov-loans.js');
  const W = await import('../../public/js/gov-why.js');
  const board = (loadBy) => LN.debtBoard({ card: { econ: { debt: 100 } }, ev: { calc: { totalDebt: 100, debtLoad: 22, ...(loadBy ? { loadBy } : {}) } }, load: LOAD, unit: '₺' }).textContent;
  assert.match(board('income'), /Ek borç yükü: 22 puan\. GSYİH girilmediği için gelire göre ölçülür\./);
  assert.match(board('expense'), /aylık gidere göre ölçülür/);
  assert.doesNotMatch(board('income'), /GSYİH'nin/);
  assert.match(board(''), /GSYİH'nin 22 puanı/);
  const row = { base: 'moderate', fac: 0, links: [], off: -1, value: 'low' };
  const note = (loadBy) => W.whyLines('welfare.stability', row, { eqWhy: ['cash'], eq: -1, loadBy }).lines.find((l) => l.key === 'off').note;
  assert.deepEqual([note('income'), note('expense'), note('')], ['kasa ve borç yükü (gelire göre)', 'kasa ve borç yükü (gidere göre)', 'kasa ve borç yükü']);
  const page = async (key, loadBy) => {
    modalRoot.replaceChildren();
    W.openWhy({ key, pageOf: () => ({ name: 'x', row, currency: '', loadBy }) });
    await wait(5);
    return modalBox().textContent;
  };
  for (const key of ['welfare.stability', 'econ.budget']) {
    assert.match(await page(key, 'income'), /GSYİH girilmediği için borç yükü ülkenin gelirine göre ölçülür\./);
    assert.match(await page(key, 'expense'), /borç yükü aylık gidere göre ölçülür\./);
    assert.doesNotMatch(await page(key, 'income'), /GSYİH'ye|GSYİH'nin|\{m\}/);
    assert.match(await page(key, ''), /GSYİH'(ye|nin)/);
  }
});

// ---- bagimsiz sinama (docs/denetim/v48-2026-12-19/kol-c-sinama.md): GSYIH'si silinen ulke, ayni islemlerden gecen GSYIH'li ikiziyle ayni kalir
const twins = (ids, gone, fn) => [[], gone].map((del) => { const c = real(ids); for (const id of del) set(c, { 'econ.gdp': null }, id); fn(c); return c; });
const parts = (c, id) => { const { monthly, parts: p } = c.view(id).money; const { calc } = c.view(id); return { monthly, inc: p.inc, army: p.army || 0, fin: p.fin || 0, debt: calc.totalDebt || 0, load: calc.debtLoad || 0, stab: stab(c, id) }; };
const alike = (a, b, id, note, e = 0.01) => {
  const [x, y] = [parts(a, id), parts(b, id)];
  for (const k of ['monthly', 'inc', 'army', 'fin', 'debt']) assert.ok(Math.abs(x[k] - y[k]) <= e * x.inc, `${note} ${id} ${k} ${x[k]} ${y[k]}`);
  assert.ok(Math.abs(x.load - y.load) < 0.5 && x.stab === y.stab, `${note} ${id} ${JSON.stringify([x, y])}`);
};

test('geliri degisen ve "Yeni denge" denen, GSYIH si silinmis ulkede ordu, acilis acigi ve yuk gelirle birlikte buyumez', () => {
  const cases = {
    'gelir iki kat': (c, id) => { spend(c, gov(c, id).baseIncome * 1.3, id); set(c, { baseIncome: Math.round(gov(c, id).baseIncome * 2) }, id); },
    'gelir az': (c, id) => set(c, { baseIncome: Math.round(gov(c, id).baseIncome * 0.6) }, id),
    'vergi ve denge': (c, id) => { c.top({ policy: { tax: 2, spend: 2 } }, id); c.skip(14); c.act('gov:model', { id, action: 'rebase' }); spend(c, gov(c, id).baseIncome * 0.3, id); },
  };
  for (const [name, fn] of Object.entries(cases)) for (const id of ['TUR', 'DEU', 'UKR']) {
    const [a, b] = twins([id], [id], (c) => { unit(c, army(c, id), 600000); fn(c, id); });
    assert.ok(parts(a, id).army > 0);
    alike(a, b, id, name);
    for (const m of [1, 23]) { for (const c of [a, b]) c.skip(m); alike(a, b, id, `${name} +${m}`, 0.02); }
  }
  // GSYIH ile gelir ayni kayitta
  const both = real(['TUR']);
  const alone = real(['TUR']);
  const inc = Math.round(gov(both).baseIncome * 2);
  set(both, { 'econ.gdp': null, baseIncome: inc });
  set(alone, { 'econ.gdp': null });
  set(alone, { baseIncome: inc });
  near(gov(both).model.anc.inc, gov(alone).model.anc.inc, 1e-8);
  // yanlis yazilip duzeltilen gelir olcuyu bozmaz
  const c = real(['TUR']);
  set(c, { 'econ.gdp': null });
  const right = gov(c).baseIncome;
  set(c, { baseIncome: 1 });
  set(c, { baseIncome: right });
  assert.ok(gov(c).model.anc.inc >= 0.2 && gov(c).model.anc.inc <= 0.4, String(gov(c).model.anc.inc));
});

test('toprak devri: GSYIH si girilmemis alan ve veren GSYIH li ikizleriyle ayni; GSYIH li alanin yuku gelen borcla sicramaz', () => {
  const give = (c, share = 0.3) => { const r = sharePlan(c.s, { from: 'TUR', into: 'GRC', share }); for (const [id, g] of Object.entries(r.govs)) write(c, id, () => g); };
  const at = (gone) => twins(['TUR', 'GRC'], gone, (c) => { for (const id of ['TUR', 'GRC']) spend(c, gov(c, id).baseExpense * 0.2, id); unit(c, army(c, 'GRC'), 80000, [22, 39]); c.skip(24); give(c); });
  for (const gone of [['GRC'], ['TUR', 'GRC']]) {
    const [a, b] = at(gone);
    assert.ok(parts(a, 'GRC').fin > 0 && parts(a, 'GRC').army > 0);
    for (const id of ['TUR', 'GRC']) alike(a, b, id, String(gone));
    for (const c of [a, b]) c.skip(12);
    for (const id of ['TUR', 'GRC']) alike(a, b, id, `${gone} +12`);
  }
  const c = real(['TUR', 'GRC']);
  set(c, { 'econ.gdp': null });
  const was = load(c, 'GRC');
  give(c);
  assert.ok(Math.abs(load(c, 'GRC') - was) < 0.1, `${was} ${load(c, 'GRC')}`);
  // verenin GSYIH'si yanlis yazilmis (bin kati): alanin gelir payi sinira takilir, yuku yine sicramaz
  const d = real(['TUR', 'GRC']);
  set(d, { 'econ.gdp': null }, 'GRC');
  set(d, { 'econ.gdp': gov(d).econ.gdp * 1000 });
  write(d, 'TUR', (g) => ({ ...g, model: { ...g.model, debtRef: 0.03 } }));
  const held = load(d, 'GRC');
  give(d);
  assert.equal(gov(d, 'GRC').model.anc.inc, 0.25);
  assert.ok(Math.abs(load(d, 'GRC') - held) < 0.1, `${held} ${load(d, 'GRC')}`);
});

test('birlesme: ikisinin de GSYIH si girilmemisse ordu, dis destek ve alisilmis borc GSYIH li ikizindeki gibi', () => {
  for (const [from, into] of [['TUR', 'GRC'], ['GRC', 'TUR'], ['TUR', 'UKR']]) {
    const [a, b] = twins([from, into], [from, into], (c) => {
      unit(c, army(c, from), 300000);
      unit(c, army(c, into), 80000, [22, 39]);
      c.skip(6);
      c.act('country:batch', { steps: [{ kind: 'gov:join', from, into }, { kind: 'country:update', code: from, patch: { hidden: true } }] });
    });
    assert.ok(parts(a, into).army > 0 && parts(a, into).fin > 0);
    assert.equal(gov(b, into).econ.gdp, undefined);
    alike(a, b, into, 'birlesme');
    near(gov(b, into).model.debtRef, gov(a, into).model.debtRef, 1e-3);
    near(gov(b, into).model.anc.usd, gov(a, into).model.anc.usd, 0.06, 'birligin ucreti');
    for (const c of [a, b]) c.skip(12);
    alike(a, b, into, 'birlesme +12');
  }
});

test('GSYIH si silinen ulkenin ordusu her ekranda ayni gideri yazar: birligin paneli "hesaplanamıyor" demez', () => {
  const c = real(['TUR', 'PRK'], FILL_CASH);
  const id = unit(c, army(c, 'TUR'), 300000);
  const other = unit(c, army(c, 'PRK'), 300000, [127, 40]);
  const item = (x) => upkeepBook(c.s).item(c.s.items.find((i) => i.id === x));
  const was = item(id).monthly;
  set(c, { 'econ.gdp': null });
  assert.ok(was > 0);
  assert.equal(item(id).why, '');
  near(item(id).monthly, was, 1e-3);
  c.skip(5);
  near(item(id).monthly, c.view().money.parts.army, 1e-3, 'ulke penceresindeki satir');
  assert.equal(item(other).why, '', 'SPEC-v49: GSYIH hic bilinmese de gelirden, oyun hesabiyla');
  near(item(other).monthly, c.view('PRK').money.parts.army, 1e-3);
  assert.equal(c.view('PRK').calc.armyEst, 'income');
});

test('GSYIH 0 yazilan ulke surum 47 deki gibi: acigi borca yazilir, kasa ucurumu geri gelmez', () => {
  const c = country('middle', { tune: { budget: 0 } });
  set(c, { 'econ.gdp': 0 });
  const { debt } = gov(c).econ;
  c.skip(3);
  assert.ok(Math.abs(gov(c).econ.budget) < 1 && gov(c).econ.debt > debt, JSON.stringify(gov(c).econ));
});

test('iki masa: biri tarihi ilerletir, oteki GSYIH yi siler, ilki tarihi geri alir: gelir o gunku haline doner', () => {
  const c = real(['TUR']);
  c.skip(3);
  const [from, inc] = [gov(c), c.view().money.parts.inc];
  c.skip(6);
  const to = gov(c);
  set(c, { 'econ.gdp': null });
  write(c, 'TUR', (g) => mergeCard(g, to, from, { keep: true }));
  assert.equal(gov(c).econ.gdp, undefined);
  near(c.view().money.parts.inc, inc, 1e-6);
  write(c, 'TUR', (g) => mergeCard(g, from, to, { keep: true }));
  near(gov(c).model.rise, to.econ.gdp / to.model.anc.gdp / to.model.price, 1e-6, 'yinele');
});
