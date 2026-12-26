// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi), butun sayilar oyun verisidir. GSYIH'si girilmemis ulkede ordunun gideri
// ("oyun hesabi") ve dis ticaretin buyumeyi izlemesi (docs/denetim/v49-2026-12-19/kol-k1.md 5, 6).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays, addM, army, country, scene, unit, write } from '../yardimcilar/v41-ortak.js';
import { loadCountryNames } from '../../server/country-names.js';
import { sharePlan } from '../../shared/gov-share.js';
import { reinforcePlans } from '../../shared/reinforce.js';
import { upkeepBook } from '../../shared/upkeep-view.js';
import { normalizeGov } from '../../shared/gov.js';
import { priceOf, riseOf } from '../../shared/econ-link.js';

loadCountryNames();
const copy = (x) => JSON.parse(JSON.stringify(x));
const gov = (c, id = 'TUR') => c.s.govs[id];
const set = (c, o, id = 'TUR') => c.act('gov:update', { id, set: o });
const near = (a, b, e, note = '') => assert.ok(Math.abs(a - b) <= Math.abs(b) * e + 1e-6, `${note} ${a} ~ ${b}`);
const real = (ids, fill = true, date = '2026-01-01') => { const c = scene(date); c.act('gov:setup', { list: ids.map((id) => ({ id, kind: 'real', fill })) }); return c; };
const parts = (c, id = 'TUR') => c.view(id).money.parts;
// GSYIH'si hic girilmemis ulke: bagli ekonomi GSYIH yokken acilir
const blank = (c, ...ids) => { for (const id of ids) { c.act('gov:model', { id, action: 'off' }); set(c, { 'econ.gdp': null }, id); c.act('gov:model', { id, action: 'on' }); } return c; };
// Surum 48'in yazdigi kart: yeni capalar yok
const v48 = (c, id = 'TUR') => write(c, id, (g) => { const { tb: _t, hd: _h, usd: _u, ...anc } = g.model.anc; return { ...g, model: { ...g.model, anc } }; }); // eslint-disable-line no-unused-vars
const days = (c, n) => { for (let i = 0; i < n; i++) c.act('session:update', { patch: { settings: { gameDate: addDays(c.s.settings.gameDate, 1) } } }); };

test('GSYIH\'si hic girilmemis ulkenin ordusu gider yazar: GSYIH\'si bilinen ikizine yakin, "oyun hesabi" diye isaretli, kasadan duser', () => {
  for (const id of ['TUR', 'DEU', 'EGY', 'BRA']) {
    const [a, b] = [real([id]), blank(real([id]), id)];
    const calm = blank(real([id]), id);
    for (const c of [a, b]) unit(c, army(c, id), 300000);
    const [x, y] = [a, b].map((c) => parts(c, id).army || 0);
    assert.ok(x > 0 && y > 0.4 * x && y < 2.5 * x, `${id} ${x} ${y}`);
    assert.deepEqual([a.view(id).calc.armyEst, b.view(id).calc.armyEst, calm.view(id).calc.armyEst], [undefined, 'income', undefined]);
    for (const c of [b, calm]) c.skip(3);
    const spent = (c) => (gov(c, id).econ.budget || 0) - (gov(c, id).econ.debt || 0) - (gov(c, id).model.raised || 0);
    assert.ok(spent(calm) - spent(b) > 2.5 * y, `${id} kasadan ya da borctan`);
    const P = upkeepBook(b.s).army(id);
    near(P.sum, parts(b, id).army, 1e-6, 'dokum satirla ayni');
  }
});

test('oyundaki kartta hicbir sayi acilista oynamaz; gider ilk ay basinda baslar, kur ve kasa yolunun tek atlayisi gun gun ilerlemekle ayni', () => {
  const make = () => { const c = blank(real(['TUR']), 'TUR'); unit(c, army(c, 'TUR'), 300000); v48(c); c.s.settings.gameDate = '2026-01-15'; write(c, 'TUR', (g) => ({ ...g, settledThrough: '2026-01-15' })); return c; };
  const [c, d, e] = [make(), make(), make()];
  const raw = JSON.stringify(gov(c));
  assert.equal(JSON.stringify(normalizeGov(copy(gov(c)))), raw);
  assert.equal(parts(c).army, undefined);
  assert.equal(upkeepBook(c.s).payer('TUR').why, 'soon');
  days(c, 10);
  assert.equal(parts(c).army, undefined, 'ay basi gelmedi');
  assert.equal(gov(c).model.anc.hd, undefined);
  days(c, 7);
  assert.ok(parts(c).army > 0 && gov(c).model.anc.hd > 0, 'ay basi gecti');
  assert.equal(c.view().calc.armyEst, 'income');
  days(c, 28);
  d.act('session:update', { patch: { settings: { gameDate: c.s.settings.gameDate } } });
  for (const at of ['2026-02-01', '2026-02-20', c.s.settings.gameDate]) e.act('session:update', { patch: { settings: { gameDate: at } } });
  const money = (x) => (gov(x).econ.budget || 0) - (gov(x).econ.debt || 0) - (gov(x).model.raised || 0);
  for (const x of [d, e]) {
    near(gov(x).model.anc.hd, gov(c).model.anc.hd, 1e-9, 'hd');
    near(parts(x).army, parts(c).army, 1e-6, 'ordu');
    near(money(x), money(c), 1e-6, 'para');
  }
  assert.ok(gov(d).ledger.some((r) => r.src && r.src.army < 0 || r.src && r.src.army > 0), 'defter satirinda ordu');
});

test('yalniz kasasi bilinen ulkede de gider duser; hicbir para verisi olmayan ulkede hicbir sey yazilmaz', () => {
  const make = () => {
    const c = real(['TUR']);
    c.act('gov:model', { id: 'TUR', action: 'off' });
    set(c, { 'econ.gdp': null, baseIncome: null, baseExpense: null, 'econ.budget': 5e12 });
    c.act('gov:model', { id: 'TUR', action: 'on' });
    return c;
  };
  const [c, calm] = [make(), make()];
  unit(c, army(c, 'TUR'), 100000);
  assert.equal(c.view().calc.armyEst, 'cash');
  for (const x of [c, calm]) x.skip(1);
  near(gov(calm).econ.budget - gov(c).econ.budget, parts(c).army, 0.1, 'bir aylik gider');
  const z = real(['TUR'], false);
  z.act('gov:model', { id: 'TUR', action: 'off' });
  set(z, { 'econ.gdp': null, baseIncome: null, baseExpense: null, 'econ.budget': null });
  z.act('gov:model', { id: 'TUR', action: 'on' });
  unit(z, army(z, 'TUR'), 100000);
  assert.equal(parts(z).army, undefined);
  const p = upkeepBook(z.s).payer('TUR');
  assert.equal(p.why, 'gdp');
  z.skip(6);
  assert.deepEqual([parts(z).army, gov(z).model.anc.hd, gov(z).model.raised], [undefined, undefined, undefined]);
});

test('gelir yazilinca, "Yeni denge"de, toprakta, GSYIH yazilinca gider tutarli; takviye bedeli de ayni fiyattan', () => {
  const c = blank(real(['TUR', 'GRC']), 'TUR');
  const id = unit(c, army(c, 'TUR'), 300000);
  c.skip(2);
  const was = parts(c).army;
  c.act('gov:model', { id: 'TUR', action: 'rebase' });
  near(parts(c).army, was, 1e-3, 'yeni denge');
  const plan = reinforcePlans(c.s, [id]);
  const pay = Object.values(plan).flatMap((p) => p.payers);
  assert.ok(pay.length && pay.every((p) => p.cost > 0 && p.monthly > 0));
  // topragin ucte biri gidince ordu satiri (ayni birlikler) yerinde
  const st = copy(c.s);
  const next = sharePlan(st, { from: 'TUR', into: 'GRC', share: 0.3 });
  st.govs = { ...st.govs, ...next.govs };
  const after = { ...c, s: st };
  const v = upkeepBook(after.s).army('TUR');
  near(v.sum, parts(c).army, 0.35, 'devirden sonra');
  // gelir iki kati yazilinca birligin fiyati gelirle (buyuklugu gelirden olculen ulke)
  const b = parts(c).army;
  set(c, { baseIncome: gov(c).baseIncome * 2 });
  assert.ok(parts(c).army > 1.2 * b && parts(c).army < 2.1 * b, `${b} ${parts(c).army}`);
  // GSYIH yazilinca gercek hesap: isaret kalkar
  set(c, { 'econ.gdp': 60e12 });
  assert.equal(gov(c).model.anc.hd, undefined);
  assert.equal(gov(c).model.anc.tb, undefined);
  assert.equal(c.view().calc.armyEst, undefined);
  assert.ok(parts(c).army > 0);
});

test('GSYIH silinince ihracat ve ithalat o gun yerinde kalir, sonra fiyatlari ve buyumeyi izler: GSYIH\'li ikiziyle ayni; gumruk geliri de', () => {
  const ids = ['TUR', 'DEU', 'EGY', 'IND'];
  const [a, b] = [real(ids), real(ids)];
  for (const c of [a, b]) c.skip(6);
  const read = (c, id) => { const v = c.view(id); return { ex: v.card.econ.exports, im: v.card.econ.imports, tar: v.money.parts.tar, net: v.money.monthly }; };
  for (const id of ids) set(b, { 'econ.gdp': null }, id);
  for (const id of ids) for (const k of ['ex', 'im']) near(read(b, id)[k], read(a, id)[k], 1e-9, `${id} ${k} silinince`);
  for (const c of [a, b]) for (const id of ids) set(c, { 'econ.tariff': (gov(c, id).econ.tariff || 0) + 10 }, id);
  for (const c of [a, b]) c.skip(24);
  let grew = 0;
  for (const id of ids) {
    const [x, y] = [a, b].map((c) => read(c, id));
    for (const k of ['ex', 'im', 'tar']) near(y[k], x[k], 0.02, `${id} ${k} 24 ay`);
    if (read(b, id).ex > 1.02 * gov(b, id).econ.exports) grew++;
  }
  assert.ok(grew >= 3, `deneme bos olmasin: ${grew}`);
  // GSYIH geri yazilinca tutarlar sicramaz
  for (const id of ids) {
    const was = read(b, id);
    set(b, { 'econ.gdp': a.view(id).card.econ.gdp }, id);
    for (const k of ['ex', 'im']) near(read(b, id)[k], was[k], 1e-6, `${id} ${k} geri yazinca`);
  }
});

test('GSYIH\'si hic girilmemis ya da eski surumde silinmis ulkede ticaret acilista ve ay basinda sicramaz, sonra buyur; yazilan tutar yazildigi gibi gorunur', () => {
  const c = real(['TUR']);
  c.skip(12);
  set(c, { 'econ.gdp': null });
  v48(c);
  const start = c.view().card.econ.exports;
  assert.equal(start, gov(c).econ.exports, 'surum 48 karti: olceksiz');
  days(c, 5);
  assert.equal(c.view().card.econ.exports, start);
  c.act('session:update', { patch: { settings: { gameDate: addM(c.s.settings.gameDate, 1) } } });
  const { model } = gov(c);
  assert.ok(model.anc.tb > 1);
  near(c.view().card.econ.exports / start, (priceOf(model) * riseOf(model)) / model.anc.tb, 1e-9);
  assert.ok(c.view().card.econ.exports / start < 1.05);
  const was = c.view().card.econ.exports;
  c.skip(12);
  assert.ok(c.view().card.econ.exports > 1.08 * was);
  set(c, { 'econ.exports': null });
  set(c, { 'econ.exports': 5e12 });
  near(c.view().card.econ.exports, 5e12, 1e-6, 'ilk kez yazilan');
  // "Yeni denge": ekrandaki tutar yerinde, endeks 1'den baslar
  const shown = c.view().card.econ.imports;
  c.act('gov:model', { id: 'TUR', action: 'rebase' });
  near(c.view().card.econ.imports, shown, 1e-6, 'yeni denge');
  assert.equal(gov(c).model.anc.tb, 1);
});

test('GSYIH\'si bilinen kartta yeni alan yazilmaz', () => {
  const c = country('middle');
  unit(c, army(c, 'TUR'), 100000);
  c.skip(6);
  for (const k of ['tb', 'hd']) assert.equal(gov(c).model.anc[k], undefined);
  assert.equal(gov(c).est, undefined);
});
