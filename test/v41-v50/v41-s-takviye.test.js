// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v41 3.3 takviye: buyuklukler, bedel, defter, ulkesiz taraf,
// eksikleri tamamlama, coklu secim, geri al, gizlilik. Sayilar kurgudur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { army, battle, delegate, track, unit, war } from '../yardimcilar/v41-s-ortak.js';
import { applyOp } from '../../server/ops.js';
import { missingOf, reinforcePlans } from '../../shared/reinforce.js';
import { headUsd, unitCost } from '../../shared/upkeep-cost.js';
import { filterStateFor } from '../../shared/visibility.js';
import { historyClass } from '../../server/undo.js';
import { v45Rules } from '../yardimcilar/eski-denge.js';

const item = (c, id) => c.s.items.find((x) => x.id === id);
// SPEC-v46 1: bedel birligin gider tablosundan (kadro ve alis), kisi basi GSYIH kati olarak
const price = (c, typeId, owner = 'TUR') => { const head = headUsd(c.s.govs[owner], c.s.settings.fx); return unitCost(c.s.unitTypes.find((u) => u.id === typeId), head).price / head; };
const send = (c, ids, size, extra = {}) => c.act('unit:reinforce', { ids, size, ...extra });

test('+%25 ve +%50: sayi artar, bedel turun alis tutari kadar kasadan duser, defterde ordu satiri; is gucu karta yazilmaz, payi artar', () => {
  const { c, at, gov } = war({ count: 400000 });
  const g0 = gov();
  const v0 = c.view();
  const plan = reinforcePlans(c.s, [at]);
  assert.deepEqual([plan.p25.count, plan.p50.count, plan.full.count], [100000, 200000, 0]);
  const [pay] = plan.p25.payers;
  const E = v0.card.econ;
  assert.ok(Math.abs(pay.cost - (100000 * price(c, item(c, at).forces[0].typeId) * E.gdp) / E.population) <= 1);
  const r = send(c, [at], 'p25', { stamp: plan.p25.stamp });
  assert.deepEqual(r.data, { units: 1, count: 100000, payers: [{ owner: 'TUR', cost: pay.cost }] });
  assert.equal(item(c, at).forces[0].count, 500000);
  assert.equal(gov().econ.budget, g0.econ.budget - pay.cost);
  assert.deepEqual(gov().ledger.at(-1), { date: c.s.settings.gameDate, amount: -pay.cost, src: { army: pay.cost } });
  assert.equal(gov().econ.laborForce, g0.econ.laborForce);
  const v1 = c.view();
  assert.ok(v1.card.econ.laborForce < v0.card.econ.laborForce, 'B57');
  assert.ok(v1.money.parts.army > 0 && v1.money.monthly < v0.money.monthly, 'B56');
});

test('gemi kendi tablosuyla odenir; kasa yetmezse engellenmez, plan soyler; "Savaşın ülkelere etkisi" bedeli olcekler, 0 bedelsizdir', () => {
  const { c, a, gov } = war();
  const id = unit(c, a, 4, [30, 36], { category: 'warship' });
  const one = reinforcePlans(c.s, [id]).p25;
  const E = c.view().card.econ;
  assert.equal(one.count, 1);
  assert.ok(Math.abs(one.payers[0].cost - (price(c, item(c, id).forces[0].typeId) * E.gdp) / E.population) <= 1);
  c.put('econ', { budget: 10 });
  assert.equal(reinforcePlans(c.s, [id]).p25.payers[0].after < 0, true);
  send(c, [id], 'p25');
  assert.equal(gov().econ.budget, 10 - one.payers[0].cost);
  c.act('session:balance', { patch: { economyImpact: 2 } });
  assert.equal(Math.round(reinforcePlans(c.s, [id]).p25.payers[0].cost / one.payers[0].cost), 2);
  c.act('session:balance', { patch: { economyImpact: 0 } });
  const g0 = JSON.stringify(c.s.govs);
  assert.deepEqual(reinforcePlans(c.s, [id]).p25.payers, []);
  send(c, [id], 'p50');
  assert.equal(JSON.stringify(c.s.govs), g0);
  assert.equal(item(c, id).forces[0].count, 8);
});

test('ulkesiz taraf, kartsiz ulke ve bagli ekonomisi kapali ulke bedelsiz takviye alir; elle yazilan sayi bedelsiz', () => {
  const { c, at } = war();
  const m = army(c, '-', 'Milis');
  const g = army(c, 'GRC', 'Yunan');
  const ids = [unit(c, m, 1000, [20, 40]), unit(c, g, 1000, [21, 40])];
  const g0 = JSON.stringify(c.s.govs);
  const plan = reinforcePlans(c.s, ids).p50;
  assert.deepEqual([plan.count, plan.free, plan.payers], [1000, 1000, []]);
  send(c, ids, 'p50');
  c.act('item:update', { id: at, patch: { forces: [{ ...item(c, at).forces[0], count: 150000 }] } });
  assert.equal(JSON.stringify(c.s.govs), g0);
  c.act('gov:model', { id: 'TUR', action: 'off' });
  const g1 = JSON.stringify(c.s.govs);
  send(c, [at], 'p25');
  assert.equal(JSON.stringify(c.s.govs), g1);
});

test('eksikleri tamamla: yalniz catismada verilen kayip kadar; onarimda bekleyen sayilmaz, ikinci kez eklenmez', () => {
  const { c, at, bt, gov } = war();
  v45Rules(c.s); // yarali donusu kapali: kaybin hepsi eksik sayilir
  assert.equal(reinforcePlans(c.s, [at]).full.count, 0);
  assert.throws(() => send(c, [at], 'full'), /eklenecek birim çıkmadı/);
  battle(c, [at], [bt], { [at]: { killed: 4000, wounded: 1000 } });
  battle(c, [at], [bt], { [at]: { killed: 500 } });
  battle(c, [at], [bt], { [at]: { killed: 9000 } }, { apply: false });
  assert.deepEqual(missingOf(item(c, at), c.s.battles), [{ typeId: item(c, at).forces[0].typeId, count: 5500 }]);
  const k = { ...item(c, at), recovering: [{ typeId: item(c, at).forces[0].typeId, count: 1000 }] };
  assert.equal(missingOf(k, c.s.battles)[0].count, 4500);
  const b0 = gov().econ.budget;
  send(c, [at], 'full');
  assert.equal(item(c, at).forces[0].count, 100000);
  assert.ok(gov().econ.budget < b0);
  assert.equal(reinforcePlans(c.s, [at]).full.count, 0);
});

test('coklu secim: iki ulkenin birligi tek islemde, her ulke kendi payini oder; tek geri al hepsini doner; birlik sayisi olmayan oge atlanir', () => {
  const { c, at, bt } = war();
  const id = c.act('item:create', { item: { type: 'marker', layerId: c.s.layers[0].id, title: 'Sehir', geometry: { type: 'Point', coordinates: [30, 40] } } }).data.item.id;
  const h = track(c);
  const before = JSON.stringify([c.s.govs, c.s.items]);
  const r = send(c, [at, bt, id], 'p50');
  assert.deepEqual([r.data.units, r.data.count, r.data.payers.map((p) => p.owner)], [2, 100000, ['TUR', 'SYR']]);
  assert.equal(c.s.log.at(-1).title, '2 birlik');
  h.undo();
  assert.equal(JSON.stringify([c.s.govs, c.s.items]), before);
  h.redo();
  assert.equal(item(c, bt).forces[0].count, 150000);
  assert.equal(historyClass('unit:reinforce'), 'undo');
});

test('gecersiz istek ve eski plan reddedilir, hicbir sey degismez', () => {
  const { c, a, at } = war();
  const s0 = () => JSON.stringify([c.s.items, c.s.govs, c.s.rev]);
  const { stamp } = reinforcePlans(c.s, [at]).p25;
  c.act('item:update', { id: at, patch: { forces: [{ ...item(c, at).forces[0], count: 90000 }] } });
  const planned = unit(c, a, 10, [35, 39], { status: 'planned' });
  const before = s0();
  for (const [payload, re] of [[{ ids: [], size: 'p25' }, /seçin/], [{ ids: [at], size: 'x' }, /büyüklüğü geçersiz/], [{ ids: ['i_yok'], size: 'p25' }, /bulunamadı/],
    [{ ids: [at], size: 'p25', stamp }, /bu arada değişti/], [{ ids: [planned], size: 'p25' }, /takviye alabilecek birlik yok/], [{ ids: at, size: 'p25' }, /seçin/]]) {
    assert.throws(() => c.act('unit:reinforce', payload), re);
  }
  assert.equal(s0(), before);
  c.act('layer:update', { id: c.s.layers[0].id, patch: { locked: true } });
  assert.throws(() => send(c, [at], 'p25'), /kilitli katmanda/);
});

test('gizlilik: delege takviye gonderemez; gormedigi birligin takviyesinden adini ve yerini okumaz, kendi delegasyonu yalniz defter toplamini gorur', () => {
  const { c, at } = war();
  const [own, rival] = [delegate(c, 'turkiye'), delegate(c, 'rakip')];
  c.top({ delegation: { profiles: [own.id], groups: [] } });
  assert.throws(() => applyOp(c.s, own, { kind: 'unit:reinforce', ids: [at], size: 'p25' }, {}), /yalnız Kriz Masası/);
  c.act('item:update', { id: at, patch: { title: 'GizliTugay', visibility: { mode: 'admin' } } });
  const see = (p) => filterStateFor({ ...c.s, session: { settings: c.s.settings } }, p);
  const g0 = see(rival).govs.TUR;
  send(c, [at], 'p50');
  for (const p of [own, rival]) assert.ok(!/GizliTugay|unit:reinforce/.test(JSON.stringify(see(p))));
  assert.ok(see(own).govs.TUR.ledger.at(-1).src.army > 0);
  const g1 = see(rival).govs.TUR;
  assert.equal(g1.ledger, undefined);
  assert.deepEqual(g1.econ.gdpGrowth, g0.econ.gdpGrowth, 'rakip buyumeden birligi okumaz');
});
