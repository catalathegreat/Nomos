// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v44 1.2 (U2): kirilan birlikler geri cekilir. Yer raporda
// hazirlanir, yalniz kutu acikken uygulanir; denize ve baska bir dusmanin yanina cekilmez; tek geri al.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { theatre, KM } from '../yardimcilar/v44-savas-ortak.js';
import { normalizeBattle } from '../../shared/schema.js';
import { retreatKm, RETREAT_MIN_KM, RETREAT_MAX_KM } from '../../server/retreat.js';

const STRONG = { inf: 9000, tank: 300 };
const WEAK = { inf: 1500 };

test('kirilan birlik karsi ikondan en az 10 km uzaga, ters yone; kutusuz uygulama bugunku gibi; tek geri al', async () => {
  const w = theatre();
  const a = w.put('Kazanan', w.fa, 0, STRONG);
  const b = w.put('Kırılan', w.fb, 0.6, WEAK);
  const r = await w.simulate([a], [b]);
  assert.equal(r.sides[1].broken, true);
  const [m] = r.retreat.moves;
  assert.deepEqual([r.retreat.moves.length, r.retreat.stayed.length, m.itemId], [1, 0, b]);
  assert.ok(m.to[0] > m.from[0], 'doguya, karsi ikondan uzaga');
  const kept = JSON.stringify(w.of(b).geometry);
  assert.deepEqual(w.act('battle:apply', { id: r.id }).data.battle.retreat, r.retreat, 'alansiz istek');
  assert.equal(JSON.stringify(w.of(b).geometry), kept, 'kutusuz ikon yerinde');
  w.undo();
  assert.equal(w.act('battle:apply', { id: r.id, retreat: false }).data.battle.retreat.done, false);
  assert.equal(JSON.stringify(w.of(b).geometry), kept);
  w.undo();
  const res = w.act('battle:apply', { id: r.id, retreat: true });
  assert.equal(res.data.retreated, 1);
  assert.match(res.log.title, /1 birlik geri çekildi/);
  assert.deepEqual(w.of(b).geometry.coordinates, m.to);
  assert.ok(w.kmOf(a, b) >= RETREAT_MIN_KM, String(w.kmOf(a, b)));
  assert.equal(w.s.battles.at(-1).retreat.done, true);
  w.undo();
  assert.equal(JSON.stringify(w.of(b).geometry), kept);
  assert.equal(w.s.battles.at(-1).applied, false);
});

test('uzaklik ikon boyuyla artar, 10-40 km arasinda; kirilmayan catismada alan yok', async () => {
  assert.deepEqual([undefined, 'x', 3, 22.34, 900].map(retreatKm), [RETREAT_MIN_KM, RETREAT_MIN_KM, RETREAT_MIN_KM, 22.3, RETREAT_MAX_KM]);
  const w = theatre();
  const a = w.put('Kazanan', w.fa, 0, STRONG);
  const b = w.put('Kırılan', w.fb, 0.6, WEAK);
  const r = await w.simulate([a], [b], { retreatKm: 25 });
  w.act('battle:apply', { id: r.id, retreat: true });
  assert.ok(w.kmOf(a, b) >= 25 && w.kmOf(a, b) < 27, String(w.kmOf(a, b)));
  const even = await theatreEven();
  assert.equal('retreat' in even, false);
});
async function theatreEven() {
  const w = theatre();
  return w.simulate([w.put('A', w.fa, 0, WEAK)], [w.put('B', w.fb, 0.6, WEAK)], { rounds: 1 });
}

test('denize ve baska bir dusmanin yanina cekilmez; yer yoksa birlik yerinde kalir ve rapor soyler', async () => {
  // Dogusu deniz: geri yolu kiyi boyunca
  const coast = theatre((p) => p.lng > 35 + 3 * KM);
  const a = coast.put('Kazanan', coast.fa, 0, STRONG);
  const b = coast.put('Kıyıdaki', coast.fb, 0.6, WEAK);
  const r = await coast.simulate([a], [b]);
  coast.act('battle:apply', { id: r.id, retreat: true });
  assert.ok(coast.at(b).lng <= 35 + 3 * KM && coast.kmOf(a, b) >= 10, JSON.stringify(coast.at(b)));
  // Ada: her yan deniz
  const isle = theatre((p) => Math.abs(p.lng - 35) > 3 * KM || Math.abs(p.lat - 39) > 3 / 111);
  const c = isle.put('Kazanan', isle.fa, 0, STRONG);
  const d = isle.put('Adadaki', isle.fb, 0.6, WEAK);
  const r2 = await isle.simulate([c], [d]);
  assert.deepEqual(r2.retreat, { moves: [], stayed: [{ itemId: d, reason: 'room' }] });
  const home = JSON.stringify(isle.of(d).geometry);
  assert.equal('retreated' in isle.act('battle:apply', { id: r2.id, retreat: true }).data, false);
  assert.equal(JSON.stringify(isle.of(d).geometry), home);
  // Catismaya girmeyen dusman dogu yolunda: yon doner
  const w = theatre();
  const e = w.put('Kazanan', w.fa, 0, STRONG);
  const f = w.put('Kırılan', w.fb, 0.6, WEAK);
  const g = w.put('Doğudaki', w.fa, 14, STRONG);
  const r3 = await w.simulate([e], [f]);
  w.act('battle:apply', { id: r3.id, retreat: true });
  assert.ok(w.kmOf(f, g) >= 10 && w.kmOf(f, e) >= 10, `${w.kmOf(f, g)} ${w.kmOf(f, e)}`);
});

test('rapordan sonra varis yerine dusman gelirse birlik cekilmez, otekiler cekilir', async () => {
  const w = theatre();
  const a = w.put('Kazanan', w.fa, 0, STRONG);
  const b = w.put('Kırılan', w.fb, 0.6, WEAK);
  const r = await w.simulate([a], [b]);
  const [lng, lat] = r.retreat.moves[0].to;
  const late = w.put('Geç gelen', w.fa, 30, STRONG);
  w.act('item:update', { id: late, patch: { geometry: { type: 'Point', coordinates: [lng, lat] } } });
  const home = JSON.stringify(w.of(b).geometry);
  const { battle } = w.act('battle:apply', { id: r.id, retreat: true }).data;
  assert.deepEqual(battle.retreat, { moves: [], stayed: [{ itemId: b, reason: 'room' }], done: true });
  assert.equal(JSON.stringify(w.of(b).geometry), home);
});

test('tahkimatli birlik ve sehir ya da tesis ikonundaki garnizon cekilmez', async () => {
  const w = theatre();
  const a = w.put('Kazanan', w.fa, 0, { inf: 20000, tank: 900 });
  const fort = w.put('Siperdeki', w.fb, 0.6, WEAK, { fort: 'trench' });
  const city = w.put('Şehir', w.fb, 0.6, WEAK, { y: 0.3, icon: { key: 'mm:1546' } });
  const free = w.put('Açıktaki', w.fb, 0.6, WEAK, { y: -0.3 });
  const r = await w.simulate([a], [fort, city, free]);
  assert.deepEqual(r.retreat.moves.map((m) => m.itemId), [free]);
  assert.deepEqual(r.retreat.stayed, [{ itemId: fort, reason: 'fort' }, { itemId: city, reason: 'place' }]);
});

test('kirilan taarruz birligi yurudugu yerden cekilir; ayni tohum ayni cekilme', async () => {
  const w = theatre();
  const a = w.put('Saldıran', w.fa, 0, WEAK);
  const b = w.put('Savunan', w.fb, 40, STRONG);
  const r = await w.simulate([a], [b], { advance: true });
  assert.equal(r.sides[0].broken, true);
  assert.deepEqual(r.retreat.moves[0].from, r.moves[0].to);
  const again = await w.simulate([a], [b], { advance: true });
  assert.deepEqual(again.retreat, r.retreat);
  w.act('battle:apply', { id: r.id, retreat: true });
  assert.ok(w.kmOf(a, b) >= 10 && w.kmOf(a, b) < 25, String(w.kmOf(a, b)));
});

test('gemi denizde kalir, karaya cekilmez', async () => {
  const w = theatre((p) => p.lng > 35 + 1 * KM);
  const a = w.put('Donanma', w.fa, 6, { ship: 60 });
  const b = w.put('Filo', w.fb, 4, { ship: 12 });
  const r = await w.simulate([a], [b]);
  assert.equal(r.sides[1].broken, true);
  if (r.sides[1].units[0].withdrew) {
    for (const m of r.retreat.moves) assert.ok(m.to[0] > 35 + 1 * KM, JSON.stringify(m));
  }
});

test('kayit temizligi: bozuk alan atilir, alani olmayan rapor aynen', () => {
  const raw = { id: 'b_aaaaaaaa', sides: [{ units: [] }, { units: [] }], createdAt: 1 };
  assert.equal('retreat' in normalizeBattle(raw), false);
  assert.equal('retreat' in normalizeBattle({ ...raw, retreat: 'x' }), false);
  assert.deepEqual(normalizeBattle({ ...raw, retreat: { moves: [{ itemId: 'i1', from: [1, 2], to: [1, 999], km: 1 }, { itemId: 'i2', from: [1, 2], to: [1, 3], km: 4, z: 1 }],
    stayed: [{ itemId: 'i3', reason: 'yok' }, { itemId: 'i4', reason: 'room' }], done: 'evet' } }).retreat,
  { moves: [{ itemId: 'i2', from: [1, 2], to: [1, 3], km: 4 }], stayed: [{ itemId: 'i4', reason: 'room' }] });
});
