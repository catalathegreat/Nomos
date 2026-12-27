// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v44 1.6 (U13): 50 raporun disina dusen uygulanmis catismanin
// toplami (tarih, taraflar, kayip) kalir; bilanco ve kronoloji eksilmez. Kayitsiz komitede hicbir sey degismez. Sayilar kurgudur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { war, battle, engine, delegate } from '../yardimcilar/v41-s-ortak.js';
import { unit } from '../yardimcilar/v41-ortak.js';
import { sanitizeContent } from '../../server/ops.js';
import { buildFullState } from '../../server/realtime.js';
import { filterStateFor } from '../../shared/visibility.js';
import { collectChronicle } from '../../server/chronicle.js';
import { compareRounds } from '../../server/bulletins.js';
import { tallyReports, reportTotal } from '../../shared/casualty.js';
import { normalizeBattle, LIMITS } from '../../shared/schema.js';
import { applyOp } from '../../server/ops.js';

const tallyOf = (c, extra = {}) => tallyReports(c.s.battles, { factions: c.s.factions, itemFactions: new Map(c.s.items.map((i) => [i.id, i.factionId])), ...extra });
const full = (c) => c.s.battles.filter((b) => !b.total);
const sums = (c) => c.s.battles.filter((b) => b.total);

function long(n) {
  const w = war({ count: 1e6 });
  const ship = unit(w.c, w.a, 50, [35.2, 38.9], { category: 'warship' });
  const gone = [];
  for (let i = 0; i < n; i++) {
    gone.push(battle(w.c, [i % 5 === 4 ? ship : w.at], [w.bt], { [w.at]: { killed: 10 + i, wounded: 5 }, [w.bt]: { killed: 20, captured: 3 } },
      { civilians: i % 2 ? [{ itemId: w.bt, casualties: 7 }] : [], strike: i % 5 === 4 }));
  }
  return { ...w, gone };
}

test('55 uygulanmis catisma: 50 rapor ve 5 toplam; bilanco hicbir sey dusmemis gibi', () => {
  const { c, a, b, gone } = long(55);
  assert.deepEqual([full(c).length, sums(c).length], [50, 5]);
  const t = tallyOf(c);
  const all = tallyReports(gone, { factions: c.s.factions });
  assert.deepEqual(t, all, 'toplam ile tam rapor ayni sayilir');
  assert.equal(t.counted, 55);
  assert.equal(t.rows.find((r) => r.factionId === a).killed, Array.from({ length: 55 }, (_, i) => (i % 5 === 4 ? 0 : 10 + i)).reduce((x, y) => x + y));
  assert.equal(t.rows.find((r) => r.factionId === b).captured, 165);
  // tarih araligi ve tek taraf suzmesi de ayni
  const date = c.s.settings.gameDate;
  for (const opts of [{ range: { kind: 'gameDate', from: date, to: date } }, { range: { kind: 'time', from: gone[1].appliedAt, to: null } }, { only: new Set([b]) }]) {
    assert.deepEqual(tallyOf(c, opts), tallyReports(gone, { factions: c.s.factions, ...opts }));
  }
});

test('toplam satiri kucuktur, ikon ve konum tasimaz; kayit ve yedekten ayni doner; bozugu temizlenir', () => {
  const { c, at, bt } = long(52);
  const x = sums(c)[1];
  const text = JSON.stringify(x);
  assert.ok(text.length < 700, `${text.length} bayt`);
  assert.ok(!text.includes(at) && !text.includes(bt) && !/lat|lng/.test(text));
  assert.deepEqual(sanitizeContent(JSON.parse(JSON.stringify(c.s))).battles.filter((b) => b.total), sums(c));
  const bad = normalizeBattle({ ...x, basis: [1], total: { rows: [{ factionId: 'f_aaaaaa1', killed: -4, personnel: 'x', vehicles: 2.7, evil: 1 }, null, { factionId: '<b>' }], joint: 'x' } });
  assert.deepEqual(bad.total, { rows: [{ factionId: 'f_aaaaaa1', vehicles: 2 }] });
  assert.equal(bad.basis, undefined);
});

test('kronoloji dusen catismayi da yazar; karsilastirma uygulanmis catismayi yeniden saymaz; delegeye gitmez', () => {
  const { c } = long(53);
  const m = collectChronicle(c.s, { scope: 'all' });
  assert.equal(m.battles.length, 53);
  assert.deepEqual([m.battleCount, m.totalCount, m.tally.counted], [50, 3, 53]);
  assert.equal(m.battles[1].civilians, 7);
  assert.ok(m.battles[0].title.includes('Kuzey'));
  assert.equal(compareRounds({ ...c.s }, c.s).battles.total, 0);
  const d = delegate(c, 'ali');
  assert.equal(filterStateFor(buildFullState(c.s), d).battles, undefined);
});

test('uygulanmamis rapor iz birakmaz; toplam acilip uygulanamaz, silinince bilancodan cikar; 50 sinirin icinde bugunku gibi', () => {
  const { c, at, bt } = long(51);
  const id = sums(c)[0].id;
  assert.throws(() => c.act('battle:apply', { id }), /zaten uygulandı/);
  for (let i = 0; i < 3; i++) applyOp(c.s, c.admin, { kind: 'battle:simulate', sideA: [at], sideB: [bt], force: true }, { simulate: engine({}) });
  assert.deepEqual([full(c).length, sums(c).length], [LIMITS.battles, 4], 'bekleyen son raporlar korunur, uygulanmis olan toplamiyla duser');
  const before = tallyOf(c).counted;
  c.act('battle:delete', { id });
  assert.equal(tallyOf(c).counted, before - 1);
  const few = long(3);
  assert.equal(sums(few.c).length, 0);
  assert.deepEqual(tallyReports([reportTotal(few.gone[0])]).counted, 1);
});
