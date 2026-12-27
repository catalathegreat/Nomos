// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v44 1.4 (U7): denizden cikarma. Kutusuz catisma bugunkuyle
// ayni; kutuyla ilerleme sudan acilir, cikan birlik ilk adimlarda zayif, dusman gemisi kaybi artirir, dost gemi azaltir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { theatre, KM, plain, lostOf } from '../yardimcilar/v44-savas-ortak.js';
import { landingFactors, shipsNear, LANDING_STEPS } from '../../shared/landing.js';
import { normalizeBattle } from '../../shared/schema.js';
import { simulateBattle } from '../../shared/combat.js';

// 4 ile 34 km arasi deniz; savunan 36 km'de
const STRAIT = (p) => p.lng > 35 + 4 * KM && p.lng < 35 + 34 * KM;
const scene = (wet = STRAIT, at = 36) => {
  const w = theatre(wet);
  const a = w.put('Çıkan', w.fa, 0, { inf: 6000 });
  const b = w.put('Kıyıyı tutan', w.fb, at, { inf: 4000 });
  return { w, a, b };
};

test('kutusuz: ikon yerinde kalir, kutu isaretliyken suyu gecer ve rapor kutuyu tasir', async () => {
  const { w, a, b } = scene();
  const without = await w.simulate([a], [b], { advance: true });
  assert.equal(without.stayed[0].reason, 'water');
  assert.match(without.notes.find((n) => n.tr.startsWith('İlerlemedi')).tr, /ikonu elle karşı kıyıya taşıyın/);
  assert.equal('landing' in without, false);
  const r = await w.simulate([a], [b], { advance: true, landing: true });
  assert.equal(r.landing, true);
  const [m] = r.moves;
  assert.deepEqual([m.itemId, m.landing, m.waterKm > 28], [a, true, true]);
  assert.ok(m.to[0] > 35 + 34 * KM, 'karsi kiyida');
  assert.ok(lostOf(r, 1) > 0);
  assert.ok(r.notes.some((n) => /^Denizden çıkarma: Çıkan \(\d+(,\d)? km deniz\)\. İlk 3 adımda/.test(n.tr)), JSON.stringify(r.notes.map((n) => n.tr)));
  w.act('battle:apply', { id: r.id });
  assert.deepEqual(w.of(a).geometry.coordinates, m.to);
});

test('yolda su yoksa kutu sonucu degistirmez (rapor kutu isareti disinda bayt bayt ayni)', async () => {
  const { w, a, b } = scene(() => false);
  const x = plain(await w.simulate([a], [b], { advance: true }));
  const { landing, ...y } = plain(await w.simulate([a], [b], { advance: true, landing: true }));
  assert.equal(landing, true);
  assert.equal(JSON.stringify(y), JSON.stringify(x));
  // ilerleme istenmedi: kutu hicbir sey yapmaz
  assert.equal(JSON.stringify(plain(await w.simulate([a], [b], { landing: true }))), JSON.stringify(plain(await w.simulate([a], [b]))));
});

test('varis noktasi suya duserse hedefe dogru ilk kiyiya cikilir; kiyi yoksa ikon yerinde kalir ve rapor soyler', async () => {
  const near = scene((p) => p.lng > 35 + 4 * KM && p.lng < 35 + 35.3 * KM); // savunan kiyiya 700 m: 1 km'lik varis suda
  const r = await near.w.simulate([near.a], [near.b], { advance: true, landing: true });
  assert.equal(r.moves.length, 1);
  assert.ok(r.moves[0].to[0] >= 35 + 35.3 * KM, JSON.stringify(r.moves[0]));
  assert.ok(r.moves[0].gapKm < 1);
  const none = scene((p) => p.lng > 35 + 4 * KM);
  const r2 = await none.w.simulate([none.a], [none.b], { advance: true, landing: true });
  assert.equal('moves' in r2, false);
  assert.match(r2.notes.find((n) => n.tr.startsWith('İlerlemedi')).tr, /çıkılacak kara bulunamadı/);
});

test('cikan birlik ayni yerde duran birlikten cok kayip verir; dusman gemisi artirir, dost gemi azaltir', async () => {
  const total = { dry: 0, sea: 0, foe: 0, own: 0 };
  const { w, a, b } = scene();
  const runs = async (key, extra = {}) => {
    for (let seed = 1; seed <= 12; seed += 1) total[key] += lostOf(await w.simulate([a], [b], { advance: true, landing: true, seed, ...extra }), 0);
  };
  await runs('sea');
  const foe = w.put('Düşman filosu', w.fb, 20, { ship: 15 }, { y: 20 });
  await runs('foe');
  w.act('item:delete', { id: foe });
  w.put('Dost filo', w.fa, 20, { ship: 15 }, { y: 20 });
  await runs('own');
  const dry = scene(() => false);
  for (let seed = 1; seed <= 12; seed += 1) total.dry += lostOf(await dry.w.simulate([dry.a], [dry.b], { advance: true, seed }), 0);
  assert.ok(total.dry < total.own && total.own < total.sea && total.sea < total.foe, JSON.stringify(total));
});

test('kirilan cikarma birligi ciktigi kiyiya doner; denize cekilmez', async () => {
  const w = theatre(STRAIT);
  const a = w.put('Çıkan', w.fa, 0, { inf: 900 });
  const b = w.put('Kıyıyı tutan', w.fb, 36, { inf: 9000, tank: 200 });
  const r = await w.simulate([a], [b], { advance: true, landing: true });
  assert.equal(r.sides[0].broken, true);
  if (!r.retreat) return; // hepsi yok oldu
  assert.deepEqual([r.retreat.moves[0].home, r.retreat.moves[0].to], [true, w.of(a).geometry.coordinates]);
});

test('iki yan da taarruzda: A cikar, denizin ortasinda bulusulmaz', async () => {
  const { w, a, b } = scene();
  const r = await w.simulate([a], [b], { advance: true, landing: true, postureB: 'attack' });
  const m = r.moves.find((x) => x.itemId === a);
  assert.ok(m && m.landing && m.to[0] > 35 + 34 * KM, JSON.stringify(r.moves));
  for (const x of r.moves) assert.equal(STRAIT({ lng: x.to[0], lat: x.to[1] }), false);
});

test('saf: carpanlar ilk adimda en sert, uc adimda soner; gemi sayimi ve kayit temizligi', () => {
  const f = [1, 2, 3].map((i) => landingFactors({ foe: 0, own: 0 }, i));
  assert.ok(f[0].fire < f[1].fire && f[1].fire < f[2].fire && f[2].fire < 1);
  assert.ok(f[0].hit > f[1].hit && f[1].hit > f[2].hit && f[2].hit > 1);
  assert.equal(landingFactors({}, LANDING_STEPS + 1), null);
  const items = [['f1', 5, 10], ['f2', 7, 10], ['f3', 9, 10], ['f2', 100, 500]].map(([factionId, count, x]) => ({
    type: 'marker', factionId, forces: [{ typeId: 'g', count }], geometry: { type: 'Point', coordinates: [35 + x * KM, 39] } }));
  const opts = { items, unitTypes: [{ id: 'g', category: 'warship' }], relations: {}, factionId: 'f1', own: new Set(['f1']), foe: new Set(['f2']) };
  assert.deepEqual(shipsNear(opts, { lat: 39, lng: 35 }, { lat: 39, lng: 35 + 30 * KM }), { foe: 7, own: 5 });
  const raw = { id: 'b_aaaaaaaa', sides: [{ units: [] }, { units: [] }], landing: 'x', moves: [{ itemId: 'i1', from: [1, 2], to: [2, 2], km: 9, landing: true, waterKm: 5, aim: { lat: 1 } }] };
  const clean = normalizeBattle(raw);
  assert.equal('landing' in clean, false);
  assert.deepEqual(clean.moves, [{ itemId: 'i1', from: [1, 2], to: [2, 2], km: 9, landing: true, waterKm: 5 }]);
});

test('motor: landing tasimayan girdi bayt bayt ayni', () => {
  const run = (extra) => simulateBattle({ seed: 3, rounds: 6, balance: {}, unitTypes: [{ id: 'u', name: 'P', category: 'infantry' }], sides: ['a', 'b'].map((id, i) => ({
    key: id, posture: i ? 'defend' : 'attack', units: [{ itemId: id, title: id, factionId: `f${i}`, lat: 39, lng: 35 + i * 0.008, lines: [{ typeId: 'u', count: 2000 }], ...(i ? {} : extra) }] })) });
  assert.equal(JSON.stringify(run({ landing: null })), JSON.stringify(run({})));
  assert.notEqual(JSON.stringify(run({ landing: { foe: 0, own: 0 } })), JSON.stringify(run({})));
});
