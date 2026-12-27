// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v44 1.1 (U9): toplu ikmal, onarim, yarali donusu. Her biri tek
// islem ve tek Geri al; kac birligin etkilendigi ve kacinin neden atlandigi soylenir. Arayuz: hangi dugme cikar, bildirim metni.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { country, army, unit } from '../yardimcilar/v41-ortak.js';
import { delegate, track } from '../yardimcilar/v41-s-ortak.js';
import { applyOp } from '../../server/ops.js';
import { LIMITS } from '../../shared/schema.js';

// Dort birlik: hazir, gunu gelmemis, listesi dolu, bekleyeni olmayan
function scene(field) {
  const c = country('middle');
  const a = army(c, 'TUR', 'Kuzey');
  const tank = c.act('unitType:create', { unitType: { name: 'Tank', category: 'tank' } }).data.unitType.id;
  c.act('session:balance', { patch: { repairDays: 30 } });
  const today = c.s.settings.gameDate;
  const row = (readyOn) => ({ [field]: [{ typeId: tank, count: 5, readyOn }] });
  const full = Array.from({ length: LIMITS.forceLines }, (_, i) => c.act('unitType:create', { unitType: { name: `T${i}`, category: 'tank' } }).data.unitType.id);
  const ready = unit(c, a, 100, [30, 39], row(today));
  const ready2 = unit(c, a, 100, [31, 39], row(today));
  const late = unit(c, a, 100, [32, 39], row('2999-01-01'));
  const stuck = unit(c, a, 1, [33, 39], { ...row(today), forces: full.map((typeId) => ({ typeId, count: 1 })) });
  const none = unit(c, a, 100, [34, 39]);
  const of = (id) => c.s.items.find((x) => x.id === id);
  return { c, of, tank, ready, ready2, late, stuck, none, all: [ready, ready2, late, stuck, none] };
}

for (const [kind, field] of [['item:repair', 'repairs'], ['item:recover', 'recovering']]) {
  test(`${kind} { ids }: hazir olanlar doner, atlananlar nedeniyle sayilir, tek geri al`, () => {
    const x = scene(field);
    const h = track(x.c);
    const before = JSON.stringify(x.c.s.items);
    const log = x.c.s.log.length;
    const r = x.c.act(kind, { ids: [...x.all, x.ready, 'i_yok', 5] });
    assert.deepEqual(r.data, { count: 10, units: 2, waiting: 1, full: 1, first: '2999-01-01' });
    assert.equal(x.c.s.log.length, log + 1);
    for (const id of [x.ready, x.ready2]) {
      assert.equal(x.of(id)[field], undefined);
      assert.equal(x.of(id).forces.find((f) => f.typeId === x.tank).count, 5);
    }
    assert.equal(x.of(x.late)[field].length, 1);
    assert.equal(x.of(x.stuck)[field].length, 1);
    h.undo();
    assert.equal(JSON.stringify(x.c.s.items), before);
  });

  test(`${kind} { ids }: hicbiri donmezse iki dilli neden; tekli istek bugunku gibi`, () => {
    const x = scene(field);
    const boom = (p, tr) => assert.throws(() => x.c.act(kind, p), (e) => tr.test(e.message));
    boom({ ids: [x.late, x.none] }, /01\/01\/2999/);
    boom({ ids: [x.stuck] }, /dolu/);
    boom({ ids: [x.none] }, /yok/);
    boom({ ids: [] }, /seçin/);
    assert.equal(x.c.act(kind, { id: x.ready }).data.count, 5);
    const d = delegate(x.c, 'ali');
    assert.throws(() => applyOp(x.c.s, d, { kind, ids: [x.ready2] }, {}), /Kriz Masası/);
  });
}

test('arayuz: yalniz isi olan dugme; bildirim etkilenen ve atlanan birlikleri soyler', async () => {
  await import('../yardimcilar/v25-komutanlik-ortak.js');
  localStorage.setItem('nomos.lang', 'tr');
  const { store } = await import('../../public/js/store.js');
  const U = await import('../../public/js/upkeep.js');
  const x = scene('repairs');
  const dry = unit(x.c, x.of(x.ready).factionId, 10, [35, 39], { ammo: 20 });
  const cut = unit(x.c, x.of(x.ready).factionId, 10, [36, 39], { ammo: 20, cutOff: true });
  const { buildFullState } = await import('../../server/realtime.js');
  const { filterStateFor } = await import('../../shared/visibility.js');
  store.setState(filterStateFor(buildFullState(x.c.s), x.c.admin));
  const p = U.upkeepPlan([...x.all, dry, cut]);
  assert.deepEqual([p.supply.ready, p.supply.ids.length], [1, 2]);
  assert.deepEqual([p.repair.ready, p.repair.ids.length, p.recover.ids.length], [3, 4, 0]);
  assert.match(U.upkeepPlan([cut]).supply.why, /kesik/);
  assert.match(U.upkeepPlan([x.late]).repair.why, /01\/01\/2999/);
  assert.equal(U.upkeepText('supply', { count: 12, blocked: 3, full: 7 }), '12 birlik ikmal edildi. Atlanan birlikler: ikmal hattı kesik: 3.');
  assert.equal(U.upkeepText('repair', { units: 2, count: 10, waiting: 1, full: 1 }), '2 birlik: 10 araç onarıldı. Atlanan birlikler: hâlâ onarımda: 1, birlik listesi dolu: 1.');
  assert.equal(U.upkeepText('recover', { units: 1, count: 40, waiting: 0, full: 0 }), '1 birlik: 40 yaralı döndü');
});

test('arayuz: sayfadan kalkan bakim kutusu dinlemeyi birakir, hic degisiklik gormese de', async () => {
  await import('../yardimcilar/v25-komutanlik-ortak.js');
  const { store } = await import('../../public/js/store.js');
  const U = await import('../../public/js/upkeep.js');
  const on = store.on;
  const now = Date.now;
  let open = 0;
  store.on = (ev, fn) => { const off = on.call(store, ev, fn); open++; return () => { open--; off(); }; };
  try {
    for (let i = 0; i < 5; i++) U.upkeepBar(() => []); // secilip birakilan bes komutanlik: kutular sayfada degil
    store.emit('change', {});
    assert.equal(open, 5, 'yeni cizilen kutu sayfaya birazdan girer: hemen birakilmaz');
    Date.now = () => now() + 1500;
    store.emit('change', {});
    assert.equal(open, 0);
  } finally { store.on = on; Date.now = now; }
});
