// Gece dogrulamasi (docs/denetim/gece-2026-11-09/dogrulama-savas.md) duzeltmeleri: motor ve sunucu. O-1 uzaktan vurus
// sarsilmisligi degistirmez; D-1..D-4 karargah notlari ve kapsami; D-6 motorda varsayilan ihtiyat turu; tarayici D-4 girmeyen
// ihtiyat icin tek not; S-1 varsayilan SPEC-v8 denge anahtarlari saklanmaz. Kurgusal Model BM kriz oyunu: kartlar oyun
// dengesidir, gercek silah verisi yoktur. Motor ve sunucu gercektir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { simulateBattle, defaultReserveRound, RESERVE_ROUND_DEFAULT, HQ_BREAKDOWN } from '../../shared/combat.js';
import { defaultScores } from '../../shared/units.js';
import { normalizeBalance, storedBalance, NEW_SESSION_BALANCE } from '../../shared/schema.js';
import { applyOp, newSessionData, makeProfile, upgradeSession } from '../../server/ops.js';
import { v45Rules } from '../yardimcilar/eski-denge.js';

const KM = 111.19; // ekvatorda bir boylam derecesi
const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const card = (id, category, scores = {}, over = {}) => ({
  id, name: id, category, scores: { ...defaultScores(category), ...scores }, multiplier: 1, rangeKm: null, targets: null, ...over,
});
const lines = (spec) => Object.entries(spec).map(([typeId, count]) => ({ typeId, count }));
const unit = (itemId, km, spec, extra = {}, north = 0) => ({
  itemId, title: itemId, factionId: `f${itemId[0]}`, lat: north / KM, lng: km / KM, lines: lines(spec), ...extra,
});
const unitOf = (r, itemId) => r.sides.flatMap((s) => s.units).find((u) => u.itemId === itemId);
const lineOf = (r, itemId, typeId) => unitOf(r, itemId).lines.find((l) => l.typeId === typeId);
const battle = (A, B, types, opts = {}) => simulateBattle({
  sides: [{ key: 'A', posture: opts.postureA || 'attack', units: A }, { key: 'B', posture: opts.postureB || 'defend', units: B }],
  unitTypes: types, rounds: opts.rounds ?? 6, seed: opts.seed ?? 1, ...opts.extra,
});
const dmg = (r, itemId, round) => r.replay.rounds[round - 1].shots.filter((s) => s.from === itemId).reduce((n, s) => n + s.dmg, 0);
const hasNote = (r, prefix) => r.notes.some((n) => n.tr.startsWith(prefix));

// ---------------------------------------------------------------- O-1: uzaktan vurus ve sarsilma

const strikeTypes = [card('how', 'artillery', {}, { rangeKm: 30 }), card('inf', 'infantry')];
const strike = (seed) => simulateBattle({
  mode: 'strike', approach: 'standoff',
  sides: [
    { key: 'A', posture: 'attack', units: [unit('gun', 0, { how: 200 }, { shaken: true })] },
    { key: 'B', posture: 'defend', units: [unit('tgt', 20, { inf: 500 }, { shaken: true })] },
  ],
  unitTypes: strikeTypes, rounds: 2, seed,
});

test('O-1: uzaktan vurus raporu ne vurani ne hedefi toparlar (recovered yok), kimseyi sarsmaz (withdrew yok)', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const r = strike(seed);
    assert.ok(lineOf(r, 'tgt', 'inf').lost > 0, 'hedef ates aldi');
    for (const u of r.sides.flatMap((s) => s.units)) {
      assert.equal('recovered' in u, false, `tohum ${seed} ${u.itemId}`);
      assert.equal('withdrew' in u, false, `tohum ${seed} ${u.itemId}`);
    }
  }
  // Sarsilmisligin ates etkisi vurusta da isler (yalniz durum degismez)
  assert.ok(strike(1).notes.some((n) => n.tr.startsWith('Sarsılmış: gun')));
});

function serverSetup() {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Gece düzeltme', admin });
  const run = (kind, payload = {}, ctx) => applyOp(s, admin, { kind, ...payload }, ctx);
  const layer = run('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).data.layer;
  const fa = run('faction:create', { faction: { name: 'Kuzey' } }).data.faction;
  const fb = run('faction:create', { faction: { name: 'Güney' } }).data.faction;
  run('faction:relation', { a: fa.id, b: fb.id, relation: 'hostile' });
  const type = (name, category, extra = {}) => run('unitType:create', { unitType: { name, category, ...extra } }).data.unitType;
  const how = type('Obüs', 'artillery', { rangeKm: 30 });
  const inf = type('Piyade', 'infantry');
  const mk = (title, factionId, km, forces) => run('item:create', {
    item: { type: 'marker', layerId: layer.id, title, factionId, forces, geometry: { type: 'Point', coordinates: [35 + km / KM, 33] } },
  }).data.item;
  return { s, run, fa, fb, how, inf, mk };
}
const itemOf = (s, id) => s.items.find((x) => x.id === id);

test('O-1: battle:strike uygulaninca sarsilmis vuran ve sarsilmis hedef sarsilmis kalir (gercek motor)', () => {
  const { s, run, fa, fb, how, inf, mk } = serverSetup();
  const gun = mk('Batarya', fa.id, 0, [{ typeId: how.id, count: 200 }]);
  const tgt = mk('Hedef', fb.id, 20, [{ typeId: inf.id, count: 500 }]);
  run('item:update', { id: gun.id, patch: { shaken: true } });
  run('item:update', { id: tgt.id, patch: { shaken: true } });
  const b = run('battle:strike', { shooters: [gun.id], target: tgt.id, seed: 3 }, { simulate: simulateBattle }).data.battle;
  assert.ok(b.sides[1].units[0].lines[0].lost > 0);
  run('battle:apply', { id: b.id });
  assert.equal(itemOf(s, gun.id).shaken, true, 'vuran toparlanmadi');
  assert.equal(itemOf(s, tgt.id).shaken, true, 'hedef toparlanmadi');
});

test('O-1: karardan once uretilmis, recovered tasiyan vurus raporu uygulanirken sarsilmislik silinmez; normal catisma raporu toparlar', () => {
  const { s, run, fa, fb, inf, mk } = serverSetup();
  const a = mk('A', fa.id, 0, [{ typeId: inf.id, count: 100 }]);
  const b = mk('B', fb.id, 1, [{ typeId: inf.id, count: 100 }]);
  run('item:update', { id: a.id, patch: { shaken: true } });
  run('item:update', { id: b.id, patch: { shaken: true } });
  const fake = (mode) => (input) => ({
    id: 'b_eskivurus', seed: input.seed, rounds: input.rounds, ...(mode ? { mode } : {}),
    sides: input.sides.map((side) => ({
      key: side.key, posture: side.posture, factions: [], broken: false,
      units: side.units.map((u) => ({
        itemId: u.itemId, title: u.title, recovered: true,
        lines: u.lines.map((l) => ({ typeId: l.typeId, name: 'x', category: 'infantry', before: l.count, after: l.count, lost: 0 })),
      })),
    })),
    summary: { winner: 'draw', text: 'Sonuç', textEn: 'Result' },
    notes: [], roundsLog: [], replay: { rounds: [{ shots: [] }], ends: [] }, applied: false,
  });
  const old = run('battle:simulate', { sideA: [a.id], sideB: [b.id] }, { simulate: fake('strike') }).data.battle;
  run('battle:apply', { id: old.id });
  assert.equal(itemOf(s, a.id).shaken, true);
  assert.equal(itemOf(s, b.id).shaken, true);
  const normal = run('battle:simulate', { sideA: [a.id], sideB: [b.id] }, { simulate: fake(null) }).data.battle;
  run('battle:apply', { id: normal.id });
  assert.equal('shaken' in itemOf(s, a.id), false, 'normal catisma toparlar');
});

// ---------------------------------------------------------------- karargah (D-1..D-4)

// Ortak duzen: karargah a0 (0,5 km kuzeyde, komuta alani 1 km) a1'i kapsar; a2 3 km guneyde, hicbir varyantta kapsamda degil,
// yanin catisan kutlesini tasir (karargah dusunce yan kirilmasin). b0 yalniz arac vurur: tek araci karargahtir, 1. turda duser.
// Kapsam 0,1 km varyanti a1'i kapsamaz; karargah rastgele sayi cekmedigi icin iki varyantin farki yalniz komuta carpanidir
const vonly = { infantry: 0, vehicle: 1, air: 0, sea: 0 };
const hqTypes = (command, hqKm = 1) => [
  card('h', 'hq', { command, health: 0, defense: 0, concealment: 0 }, { rangeKm: hqKm }),
  card('inf', 'infantry'), card('vinf', 'infantry', {}, { targets: vonly }), card('tank', 'tank'),
];
const hqA = (a1) => [unit('a0', 0, { h: 1 }, {}, 0.5), a1, unit('a2', 0, { inf: 500 }, {}, -3)];
const opts = (extra) => ({ rounds: 3, postureA: 'defend', postureB: 'attack', seed: 2, extra });

test('D-1: "ateşi +%10" notu kapsamdayken hic ates etmemis ikonu saymaz', () => {
  // a1 yalniz arac vurur: 1. turda hedefi yok; b1 tank ihtiyati 2. turda girer, a1 ilk kez karargah dusmusken ates eder
  const r = battle(hqA(unit('a1', 0, { vinf: 500 })), [unit('b0', 1, { vinf: 3000 }), unit('b1', 1, { tank: 50 }, { reserve: true })],
    hqTypes(100), opts({ reserveRound: 2 }));
  assert.equal(lineOf(r, 'a0', 'h').after, 0, 'karargah dustu');
  assert.equal(dmg(r, 'a1', 1), 0, 'a1 1. turda ates etmedi');
  assert.ok(dmg(r, 'a1', 2) > 0, 'a1 2. turda ates etti');
  assert.equal(r.notes.some((n) => n.tr.startsWith('Komuta: a0')), false, JSON.stringify(r.notes));
  assert.ok(hasNote(r, 'Komuta kopukluğu: a0 1. adımda'), 'kopukluk notu kalir');
});

test('D-2: henuz girmemis ihtiyat karargah kapsamina girmez; karargah girmeden duserse kopukluk cezasi ve notu yok', () => {
  const fight = (hqKm) => battle(hqA(unit('a1', 0, { inf: 500 }, { reserve: true })), [unit('b0', 1, { vinf: 3000 })],
    hqTypes(100, hqKm), opts({ reserveRound: 2 }));
  const x = fight(1);
  const y = fight(0.1);
  assert.equal(lineOf(x, 'a0', 'h').after, 0, 'karargah 1. turda dustu (hedef olabilir)');
  assert.equal(unitOf(x, 'a1').joinedRound, 2);
  assert.ok(dmg(x, 'a1', 2) > 0);
  assert.equal(dmg(x, 'a1', 2), dmg(y, 'a1', 2), 'girdigi turda kopukluk carpani yok');
  assert.equal(hasNote(x, 'Komuta kopukluğu'), false, JSON.stringify(x.notes));
});

test('D-2: ihtiyat girdigi turdan itibaren kapsama girer (karargah ayaktayken ateşi +%10)', () => {
  // b0 yalniz piyade vurur: karargah (arac sinifi) ayakta kalir
  const types = (hqKm) => [card('h', 'hq', { command: 100 }, { rangeKm: hqKm }), card('inf', 'infantry'),
    card('ionly', 'infantry', {}, { targets: { infantry: 1, vehicle: 0, air: 0, sea: 0 } })];
  const fight = (hqKm) => battle(
    [unit('a0', 0, { h: 1 }, {}, 0.5), unit('a1', 0, { inf: 100000 }, { reserve: true }), unit('a2', 0, { inf: 100000 }, {}, -3)],
    [unit('b0', 1, { ionly: 1000000 })], types(hqKm), { rounds: 3, postureA: 'dug_in', postureB: 'defend', seed: 5, extra: { reserveRound: 2 } },
  );
  const x = fight(1);
  const y = fight(0.1);
  assert.equal(lineOf(x, 'a0', 'h').after, 1, 'karargah ayakta');
  assert.equal(unitOf(x, 'a1').joinedRound, 2);
  const ratio = dmg(x, 'a1', 2) / dmg(y, 'a1', 2);
  assert.ok(ratio > 1.08 && ratio < 1.105, `oran ${ratio}`);
  assert.ok(hasNote(x, 'Komuta: a0 komuta alanındaki 1 ikonun'), JSON.stringify(x.notes));
});

test('D-3: komuta puani 0 olan karargah dusunce ceza getirmez, notu yazilmaz', () => {
  const fight = (command, hqKm) => battle(hqA(unit('a1', 0, { vinf: 50000 })), [unit('b0', 1, { vinf: 3000 }), unit('b1', 1, { tank: 2000 })],
    hqTypes(command, hqKm), { ...opts({ conditions: {} }), rounds: 2 });
  const x = fight(0, 1);
  const y = fight(0, 0.1);
  assert.equal(lineOf(x, 'a0', 'h').after, 0, 'karargah dustu');
  assert.ok(dmg(x, 'a1', 2) > 0);
  assert.equal(dmg(x, 'a1', 2), dmg(y, 'a1', 2), 'komuta 0: 2. turda carpan 1');
  assert.equal(hasNote(x, 'Komuta'), false, JSON.stringify(x.notes));
  // Ayni senaryo komuta 100 ile: kopukluk cezasi ve notu var (karsilastirma)
  const z = fight(100, 1);
  const ratio = dmg(z, 'a1', 2) / dmg(y, 'a1', 2);
  assert.ok(Math.abs(ratio - HQ_BREAKDOWN) < 0.002, `oran ${ratio}`);
  assert.ok(hasNote(z, 'Komuta kopukluğu: a0'));
});

test('D-4: ates etmeyen karargah "Yedek ... çatışmaya girmedi" notunda sayilmaz; komuta notu yazilir', () => {
  const types = [card('h', 'hq', { command: 100 }, { rangeKm: 60 }), card('inf', 'infantry')];
  const r = battle([unit('a0', -45, { h: 1 }), unit('a1', 0, { inf: 400 })], [unit('b0', 1, { inf: 400 })], types,
    { rounds: 2, postureA: 'defend', postureB: 'defend', seed: 3 });
  assert.equal(lineOf(r, 'a0', 'h').lost, 0, 'uzaktaki karargah ates almadi');
  assert.equal(hasNote(r, 'Yedek: '), false, JSON.stringify(r.notes));
  assert.ok(hasNote(r, 'Komuta: a0 komuta alanındaki 1 ikonun'), JSON.stringify(r.notes));
});

// ---------------------------------------------------------------- ihtiyat: tek not ve varsayilan tur

test('tarayici D-4: hic girmeyen ihtiyat tek notta ("İhtiyat"), Yedek notu yalniz ihtiyat olmayan bos satirlari sayar', () => {
  const types = [card('inf', 'infantry'), card('tank', 'tank')];
  const r = battle(
    [unit('a0', 0, { inf: 300 }), unit('a1', 0.5, { tank: 50 }, { reserve: true }), unit('a2', 900, { inf: 10 })],
    [unit('b0', 1, { inf: 300 })], types, { rounds: 1 },
  );
  const yedek = r.notes.filter((n) => n.tr.startsWith('Yedek: '));
  assert.equal(yedek.length, 1);
  assert.match(yedek[0].tr, / 1 satır çatışmaya girmedi/);
  assert.match(yedek[0].en, /^Reserves: 1 line /);
  assert.equal(r.notes.filter((n) => n.tr.startsWith('İhtiyat: a1')).length, 1, JSON.stringify(r.notes));
  assert.ok(r.notes.some((n) => n.tr === 'İhtiyat: a1 çatışmaya girmedi.'));
});

test('D-6: motorda reserveRound null/undefined/bos iken varsayilan min(3, tur sayisi) (en az 2); sayi verilince sinira cekilir', () => {
  assert.equal(defaultReserveRound(2), 2);
  assert.equal(defaultReserveRound(6), RESERVE_ROUND_DEFAULT);
  assert.equal(defaultReserveRound(1), 2);
  assert.equal(defaultReserveRound(undefined), RESERVE_ROUND_DEFAULT);
  const types = [card('inf', 'infantry'), card('tank', 'tank')];
  const rr = (rounds, reserveRound) => battle(
    [unit('a0', 0, { inf: 1000 }), unit('a1', 0.5, { tank: 50 }, { reserve: true })], [unit('b0', 1, { inf: 600 })], types,
    { rounds, postureA: 'dug_in', postureB: 'defend', extra: reserveRound === 'yok' ? {} : { reserveRound } },
  ).reserveRound;
  for (const v of [null, undefined, '', 'yok']) {
    assert.equal(rr(2, v), 2, `2 tur, ${String(v)}`);
    assert.equal(rr(6, v), 3, `6 tur, ${String(v)}`);
  }
  assert.equal(rr(6, 0), 2, '0 en aza cekilir');
  assert.equal(rr(6, 5), 5);
  // 2 turluk catismada varsayilan ihtiyat 2. turda girer
  const r = battle(
    [unit('a0', 0, { inf: 1000 }), unit('a1', 0.5, { tank: 50 }, { reserve: true })], [unit('b0', 1, { inf: 600 })], types,
    { rounds: 2, postureA: 'dug_in', postureB: 'defend', extra: { reserveRound: null } },
  );
  assert.equal(unitOf(r, 'a1').joinedRound, 2);
});

// ---------------------------------------------------------------- S-1: denge saklama

test('S-1: varsayilan cohesion ve veteranRule oturumda saklanmaz; degisince saklanir; okunan hali her zaman tam', () => {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Denge', admin });
  assert.deepEqual(normalizeBalance(s.balance), { ...NEW_SESSION_BALANCE }); // SPEC-v40 3
  v45Rules(s); // SPEC-v46 O10: yeni komitede cohesion 1 dogar; bu test varsayilan (0) halini sinar
  assert.equal('cohesion' in s.balance, false);
  assert.equal('veteranRule' in s.balance, false);
  assert.equal(s.balance.lossRate, 1, 'eski anahtarlar tam yazilir');
  const json = JSON.stringify(s);
  assert.equal(json.includes('"cohesion"') || json.includes('"veteranRule"'), false);
  // Eski (anahtarsiz) ve onceki gece surumunun (anahtar 0) dosyasi acilinca yazilmaz; 0 disi deger korunur
  for (const bal of [undefined, { lossRate: 2 }, { lossRate: 2, cohesion: 0, veteranRule: 0 }]) {
    const old = JSON.parse(JSON.stringify(s));
    if (bal === undefined) delete old.balance; else old.balance = bal;
    const up = upgradeSession(old, () => {});
    assert.equal('cohesion' in up.balance || 'veteranRule' in up.balance, false, JSON.stringify(bal));
  }
  const kept = JSON.parse(JSON.stringify(s));
  kept.balance = { cohesion: 1.5, veteranRule: 1 };
  const up = upgradeSession(kept, () => {});
  assert.equal(up.balance.cohesion, 1.5);
  assert.equal(up.balance.veteranRule, 1);
  // op: yanit tam nesne, saklanan seyrek
  const res = applyOp(s, admin, { kind: 'session:balance', patch: { cohesion: 1 } });
  assert.equal(res.data.balance.veteranRule, 0, 'yanit tam');
  assert.equal(s.balance.cohesion, 1);
  assert.equal('veteranRule' in s.balance, false);
  assert.deepEqual(storedBalance({ cohesion: 0, veteranRule: 0, lossRate: 1 }), storedBalance({}));
});
