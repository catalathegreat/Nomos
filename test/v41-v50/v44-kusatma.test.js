// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v44 1.5 (U8): ikmal hatti kesik birligin cephanesi ve morali
// oyun tarihiyle erir. Eski komitede kapali, yeni komitede acik; 30 kez bir gun = bir kez 30 gun; tek geri al; delegeye gitmez.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { country, army, unit } from '../yardimcilar/v41-ortak.js';
import { delegate, track } from '../yardimcilar/v41-s-ortak.js';
import { normalizeItem, normalizeBalance, storedBalance, BALANCE_DEFAULTS, NEW_SESSION_BALANCE } from '../../shared/schema.js';
import { DEFAULT_BALANCE, BALANCE_LIMITS } from '../../shared/strike.js';
import { filterStateFor } from '../../shared/visibility.js';
import { simulateBattle } from '../../shared/combat.js';
import { mergePlan } from '../../shared/units-merge.js';
import { besiege, siegeMorale, siegeState } from '../../shared/siege.js';

const date = (c, gameDate, extra = {}) => c.act('session:update', { patch: { settings: { gameDate } }, ...extra }).data;
function scene({ drain = 1 } = {}) {
  const c = country('middle');
  date(c, '2026-03-01');
  const a = army(c, 'TUR', 'Kuzey');
  if (drain !== null) c.act('session:balance', { patch: { siegeDrain: drain } });
  const cut = unit(c, a, 3000, [30, 39], { cutOff: true });
  const open = unit(c, a, 3000, [31, 39]);
  const empty = unit(c, a, 0, [32, 39], { cutOff: true });
  const of = (id) => c.s.items.find((x) => x.id === id);
  return { c, a, cut, open, empty, of };
}

test('yeni komitede acik, alani olmayan eski komitede kapali; iki denge tablosu ayni', () => {
  assert.equal(NEW_SESSION_BALANCE.siegeDrain, 1);
  assert.equal(BALANCE_DEFAULTS.siegeDrain, 0);
  assert.equal(DEFAULT_BALANCE.siegeDrain, 0);
  assert.deepEqual(BALANCE_LIMITS.siegeDrain, [0, 3]);
  assert.equal(normalizeBalance({}).siegeDrain, 0);
  assert.equal('siegeDrain' in storedBalance({}), false, 'eski kayda alan yazilmaz');
  const x = scene({ drain: 0 });
  const before = JSON.stringify(x.c.s.items);
  const r = date(x.c, '2026-06-01');
  assert.equal(JSON.stringify(x.c.s.items), before, 'kapaliyken ikonlar bayt bayt ayni');
  assert.equal('siege' in r, false);
});

test('erime: yalniz ikmali kesik birlik; iki ay sonra cephane biter, teslim olabilir isareti bir kez bildirilir', () => {
  const x = scene();
  const r = date(x.c, '2026-03-31'); // 30 gun
  assert.deepEqual(r.siege, { units: 1, surrender: [] });
  assert.deepEqual([x.of(x.cut).ammo, x.of(x.cut).siege], [40, { days: 30, through: '2026-03-31' }]);
  assert.deepEqual(siegeState(x.of(x.cut), 1), { days: 30, morale: 70, surrender: false });
  for (const id of [x.open, x.empty]) assert.equal('siege' in x.of(id) || 'ammo' in x.of(id), false);
  const r2 = date(x.c, '2026-04-30');
  assert.deepEqual(r2.siege.surrender, [x.cut]);
  assert.equal(x.of(x.cut).ammo, 0);
  assert.deepEqual(siegeState(x.of(x.cut), 1), { days: 60, morale: 40, surrender: true });
  assert.deepEqual(date(x.c, '2026-05-10').siege, { units: 1, surrender: [] }, 'ikinci kez bildirilmez');
});

test('30 kez bir gun = bir kez 30 gun (her hizda); geri alinip ilerletilen gun iki kez sayilmaz', () => {
  for (const drain of [0.25, 0.35, 1, 1.7, 3]) {
    const one = scene({ drain });
    const many = scene({ drain });
    date(one.c, '2026-03-31');
    for (let d = 2; d <= 31; d += 1) date(many.c, `2026-03-${String(d).padStart(2, '0')}`);
    const pick = (x) => JSON.stringify([x.of(x.cut).ammo, x.of(x.cut).siege]);
    assert.equal(pick(many), pick(one), String(drain));
    date(one.c, '2026-03-10');
    date(one.c, '2026-03-31');
    assert.equal(pick(one), pick(many), 'geri ve ileri');
  }
  // "Buradan devam et": islenmis gun yeni tarihe cekilir, sonraki gunler yine islenir
  const x = scene();
  date(x.c, '2026-03-11');
  date(x.c, '2026-03-05', { fromHere: true });
  assert.deepEqual(x.of(x.cut).siege, { days: 10, through: '2026-03-05' });
  date(x.c, '2026-03-06');
  assert.deepEqual(x.of(x.cut).siege, { days: 11, through: '2026-03-06' });
});

test('tek geri al tarihi ve birligi birlikte dondurur; delege hicbir sey gormez', () => {
  const x = scene();
  const d = delegate(x.c, 'kuzey1');
  x.c.act('layer:update', { id: x.c.s.layers[0].id, patch: { visibility: { mode: 'public' } } });
  const seen = () => JSON.stringify(filterStateFor(x.c.s, d).items);
  const was = JSON.stringify(x.of(x.cut));
  const before = seen();
  assert.ok(before.includes(x.cut));
  const h = track(x.c);
  x.c.act('session:update', { patch: { settings: { gameDate: '2026-05-01' } } });
  assert.ok(x.of(x.cut).siege);
  assert.equal(seen(), before, 'delegenin gordugu ogeler bayt bayt ayni');
  h.undo();
  assert.equal(JSON.stringify(x.of(x.cut)), was);
  assert.equal(x.c.s.settings.gameDate, '2026-03-01');
});

test('hat acilinca kusatma biter, ikmal edilir; alan istekle yazilamaz; kayit temizligi', () => {
  const x = scene();
  date(x.c, '2026-03-21');
  x.c.act('item:update', { id: x.cut, patch: { siege: { days: 900, through: '2030-01-01' } } });
  assert.deepEqual(x.of(x.cut).siege, { days: 20, through: '2026-03-21' });
  x.c.act('item:update', { id: x.cut, patch: { cutOff: false } });
  assert.equal('siege' in x.of(x.cut), false);
  x.c.act('item:resupply', { ids: [x.cut] });
  assert.equal('ammo' in x.of(x.cut), false);
  const raw = { type: 'marker', geometry: { type: 'Point', coordinates: [30, 39] }, cutOff: true };
  assert.equal('siege' in normalizeItem({ ...raw, layerId: 'l1', siege: { days: 5 } }), false);
  assert.deepEqual(normalizeItem({ ...raw, layerId: 'l1', siege: { days: 5.9, through: '2026-01-01', x: 1 } }).siege, { days: 5, through: '2026-01-01' });
});

test('motor: eriyen birlik daha zayif ates eder, yani daha erken kirilir; alani tasimayan girdi bayt bayt ayni', () => {
  const types = [{ id: 'u1', name: 'Piyade', category: 'infantry' }];
  const run = (extra, seed = 7) => simulateBattle({
    seed, rounds: 10, unitTypes: types, balance: {}, sides: [
      { key: 'A', posture: 'attack', units: [{ itemId: 'a', title: 'A', factionId: 'f1', lat: 39, lng: 35, lines: [{ typeId: 'u1', count: 4000 }] }] },
      { key: 'B', posture: 'defend', units: [{ itemId: 'b', title: 'B', factionId: 'f2', lat: 39, lng: 35.005, lines: [{ typeId: 'u1', count: 4000 }], ...extra }] },
    ],
  });
  const plain = run({ cutOff: true });
  assert.equal(JSON.stringify(run({ cutOff: true, morale: 100 })), JSON.stringify(plain));
  const worn = run({ cutOff: true, morale: 40 });
  const lostOf = (r, i) => r.sides[i].units[0].lines[0].lost;
  assert.ok(lostOf(worn, 0) < lostOf(plain, 0), `${lostOf(worn, 0)} < ${lostOf(plain, 0)}`);
  assert.equal(worn.sides[1].breakPct, 48);
  assert.ok(worn.notes.some((n) => /^Kuşatma: B uzun süredir ikmalsiz, morali %40; ateşi %24/.test(n.tr)));
  assert.equal('breakPct' in plain.sides[1], false);
});

test('saf islev: sinirlar', () => {
  assert.equal(siegeMorale(1000, 1), 40);
  assert.equal(siegeMorale(1000, 0), 100);
  const it = { type: 'marker', cutOff: true, forces: [{ typeId: 'u', count: 1 }] };
  assert.equal(besiege(it, null, '2026-01-01', 1), null, 'ilk tarih: sayilacak gun yok');
  assert.equal(besiege(it, '2026-02-01', '2026-01-01', 1), null);
  assert.equal(besiege({ ...it, status: 'destroyed' }, '2026-01-01', '2026-02-01', 1), null);
  assert.equal(besiege(it, '1900-01-01', '2026-01-01', 1).siege.days, 3650);
});

test('birlesen birlik en uzun kusatmayi tasir', () => {
  const x = scene();
  date(x.c, '2026-03-11');
  const late = unit(x.c, x.a, 500, [30.01, 39], { cutOff: true });
  const plan = mergePlan(x.c.s, [x.cut, late], late);
  assert.deepEqual(plan.item.siege, { days: 10, through: '2026-03-11' });
  assert.equal(plan.item.cutOff, true);
});
