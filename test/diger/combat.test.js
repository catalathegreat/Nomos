// Savas motoru birim testleri (shared/combat.js, docs/SPEC-v5.md 3)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  simulateBattle, detectionChance, heightFactor, coverReduction, armorFactor, haversineKm, closedFire, sightFactor, spotterFactor, mixSeed,
  CONTACT_KM, HEIGHT_MAX_BONUS, COVER_MAX, BREAK_LOSS, DETECT_MAX, CLOSED_FIRE_START, CLOSED_FIRE_MAX, PARTIAL_LOS, MAX_UNIT_COUNT,
  UNOBSERVED_FIRE,
} from '../../shared/combat.js';
import { UNIT_CATEGORIES, defaultScores } from '../../shared/units.js';

// Bir tur icin her kategoriden 50 puanli kart; kategori anahtari ayni zamanda kartin id'si
const stock = UNIT_CATEGORIES.map((c) => ({
  id: c.key, name: c.labelEn, category: c.key, scores: defaultScores(c.key), multiplier: 1, rangeKm: null, targets: null, notes: '',
}));

const flat = (over = {}) => ({
  available: true, distanceKm: 2, elevA: 100, elevB: 100, slopeDeg: 0, losClear: true, losPartial: false,
  ruggedA: 0, ruggedB: 0, urbanA: false, urbanB: false, waterA: false, waterB: false, ...over,
});

const lines = (spec) => Object.entries(spec).map(([typeId, count]) => ({ typeId, count }));

// a ve b: { typeId: sayi } ya da { lines, posture }. opts.terrain: a1|b1 cifti
function fight(a, b, opts = {}) {
  const { terrain = flat(), unitTypes = stock, seed = 7, rounds = 6, postureA = 'attack', postureB = 'defend' } = opts;
  return simulateBattle({
    sides: [
      { key: 'A', posture: postureA, units: [{ itemId: 'a1', title: 'Alfa', factionId: 'fa', lat: 33, lng: 35, lines: lines(a) }] },
      { key: 'B', posture: postureB, units: [{ itemId: 'b1', title: 'Bravo', factionId: 'fb', lat: 33.02, lng: 35, lines: lines(b) }] },
    ],
    unitTypes,
    factions: [{ id: 'fa', name: 'Alfa Ordusu' }, { id: 'fb', name: 'Bravo Ordusu' }],
    terrain: terrain ? { 'a1|b1': terrain } : {},
    rounds,
    seed,
  });
}

const lineOf = (report, side, typeId) => report.sides.find((s) => s.key === side).units
  .flatMap((u) => u.lines).find((l) => l.typeId === typeId);
const lostOf = (report, side) => report.sides.find((s) => s.key === side).units
  .flatMap((u) => u.lines).reduce((n, l) => n + l.lost, 0);
const noteHas = (report, text) => report.notes.some((n) => n.tr.includes(text));
const noteText = (report, text) => (report.notes.find((n) => n.tr.includes(text)) || { tr: '' }).tr;
// Tohumlar uzerinden ortalama: kesirli sayilar raporda olasilikla yuvarlandigi icin kucuk farklar tek tohumda gorunmez
const avg = (n, fn) => {
  let sum = 0;
  for (let seed = 1; seed <= n; seed++) sum += fn(seed);
  return sum / n;
};
const card = (id, category, scores = {}, over = {}) => ({
  id, name: id, category, scores: { ...defaultScores(category), ...scores }, multiplier: 1, rangeKm: null, targets: null, ...over,
});
// Herhangi bir sayida birlik: { id, km, lines }. Arazi kaydi yoksa konumdan olculur, duz arazi
const place = (itemId, km, spec) => ({ itemId, title: itemId, factionId: `f${itemId}`, lat: 0, lng: km / 111.19, lines: lines(spec) });
const battle = (a, b, unitTypes, opts = {}) => simulateBattle({
  sides: [{ key: 'A', posture: opts.postureA || 'attack', units: a }, { key: 'B', posture: opts.postureB || 'defend', units: b }],
  unitTypes, rounds: opts.rounds ?? 6, seed: opts.seed ?? 7, terrain: opts.terrain,
});

// Ornek ordular (SPEC 0.4)
const armyTypes = [
  { id: 'inf', name: 'Piyade', category: 'infantry', multiplier: 1, scores: { health: 55, damage: 55, speed: 50, defense: 55, morale: 65, concealment: 50 } },
  { id: 'mp', name: 'MANPADS', category: 'manpads', multiplier: 1, scores: { health: 50, damage: 60, accuracy: 70, detection: 55, concealment: 55 } },
  { id: 'at', name: 'Javelin', category: 'atgm', multiplier: 1, scores: { health: 50, damage: 85, accuracy: 80, concealment: 55 } },
  { id: 'leo', name: 'Leopard 2A4', category: 'tank', multiplier: 1, scores: { health: 70, damage: 80, armor: 75, speed: 65, accuracy: 80, defense: 65 } },
  { id: 'how', name: 'Obüs', category: 'artillery', multiplier: 1, scores: { health: 50, damage: 70, accuracy: 60, rateOfFire: 50, speed: 40 } },
  { id: 'mil', name: 'Milis', category: 'militia', multiplier: 1, scores: { health: 45, damage: 40, speed: 50, defense: 35, morale: 45, concealment: 60 } },
  { id: 'hmg', name: 'Ağır makineli', category: 'machine_gun', multiplier: 1, scores: { health: 45, damage: 55, accuracy: 45, rateOfFire: 60, concealment: 45 } },
  { id: 't55', name: 'T-55', category: 'tank', multiplier: 1, scores: { health: 50, damage: 45, armor: 35, speed: 40, accuracy: 40, defense: 35 } },
  { id: 'hv', name: 'Havan', category: 'mortar', multiplier: 1, scores: { health: 45, damage: 45, accuracy: 45, rateOfFire: 55, concealment: 50 } },
];
const armyA = { inf: 500, mp: 20, at: 50, leo: 50, how: 10 };
const armyB = { mil: 1000, hmg: 50, t55: 10, hv: 10 };

test('ayni tohum ayni sonuc, baska tohum baska sayi', () => {
  const a = fight(armyA, armyB, { unitTypes: armyTypes, seed: 42 });
  const b = fight(armyA, armyB, { unitTypes: armyTypes, seed: 42 });
  assert.deepEqual(a, b);
  const c = fight(armyA, armyB, { unitTypes: armyTypes, seed: 43 });
  assert.notDeepEqual(a.sides, c.sides);
  assert.equal(a.seed, 42);
});

test('rapor bicimi: alanlar, tam sayi kayip, sifirin altina inmez', () => {
  const r = fight(armyA, armyB, { unitTypes: armyTypes });
  assert.equal(r.applied, false);
  assert.ok(r.id);
  assert.equal(r.rounds, 6);
  assert.deepEqual(r.sides.map((s) => s.key), ['A', 'B']);
  assert.deepEqual(r.sides[0].factions, [{ id: 'fa', name: 'Alfa Ordusu' }]);
  for (const s of r.sides) {
    for (const u of s.units) {
      assert.ok(u.itemId && u.title);
      for (const l of u.lines) {
        assert.ok(l.name && l.category);
        assert.ok(Number.isInteger(l.after) && Number.isInteger(l.lost));
        assert.ok(l.after >= 0);
        assert.equal(l.before - l.after, l.lost);
      }
    }
  }
  assert.ok(['A', 'B', 'draw'].includes(r.summary.winner));
  assert.ok(r.summary.text && r.summary.textEn);
  assert.ok(r.roundsLog.length >= 1);
  for (const round of r.roundsLog) for (const e of round.events) assert.ok(e.tr && e.en);
  for (const n of r.notes) assert.ok(n.tr && n.en);
});

test('rapor faction adiyla yazar, "taraf" kelimesi gecmez', () => {
  const r = fight(armyA, armyB, { unitTypes: armyTypes });
  assert.match(r.summary.text, /Alfa Ordusu/);
  assert.match(r.summary.text, /Bravo Ordusu/);
  const all = [r.summary.text, ...r.notes.map((n) => n.tr), ...r.roundsLog.flatMap((x) => x.events.map((e) => e.tr))].join(' ');
  assert.ok(!/\btaraf/i.test(all));
});

test('satirlar girdiyle birebir: ayni tur iki satirsa iki satir, sifir sayi korunur', () => {
  const r = simulateBattle({
    sides: [
      { key: 'A', posture: 'attack', units: [{ itemId: 'a1', title: 'A', factionId: 'fa', lat: 33, lng: 35, lines: [{ typeId: 'tank', count: 5 }, { typeId: 'tank', count: 0 }, { typeId: 'tank', count: 7 }] }] },
      { key: 'B', posture: 'defend', units: [{ itemId: 'b1', title: 'B', factionId: 'fb', lat: 33.01, lng: 35, lines: [{ typeId: 'infantry', count: 100 }] }] },
    ],
    unitTypes: stock,
    terrain: { 'a1|b1': flat() },
    seed: 1,
  });
  assert.deepEqual(r.sides[0].units[0].lines.map((l) => l.before), [5, 0, 7]);
});

test('tanimsiz tur ve bos taraf cokmez', () => {
  const r = fight({ yok: 10, infantry: 100 }, {});
  assert.equal(lineOf(r, 'A', 'yok').after, 10);
  assert.equal(lineOf(r, 'A', 'yok').category, null);
  assert.ok(noteHas(r, 'Tanımsız birlik türü'));
  assert.equal(r.summary.winner, 'draw');
});

test('sayi artinca kendi kaybi azalir (mutlak ve oransal)', () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    const even = fight({ infantry: 300 }, { infantry: 300 }, { seed, postureA: 'defend' });
    const big = fight({ infantry: 600 }, { infantry: 300 }, { seed, postureA: 'defend' });
    const huge = fight({ infantry: 1200 }, { infantry: 300 }, { seed, postureA: 'defend' });
    assert.ok(lostOf(big, 'A') < lostOf(even, 'A'), `seed ${seed}: ${lostOf(big, 'A')} / ${lostOf(even, 'A')}`);
    assert.ok(lostOf(huge, 'A') < lostOf(big, 'A'));
    assert.ok(lostOf(big, 'B') > lostOf(even, 'B'));
  }
});

test('esit kuvvet makul surtunme verir: ne yok olus ne sifir', () => {
  const r = fight({ infantry: 500 }, { infantry: 500 }, { postureA: 'defend' });
  for (const k of ['A', 'B']) {
    const lost = lostOf(r, k) / 500;
    assert.ok(lost > 0.2 && lost < 0.55, `${k}: ${lost}`);
  }
  assert.equal(r.summary.winner, 'draw');
});

test('yuksekte olan daha az kayip verir', () => {
  const units = { tank: 20, infantry: 200 };
  const opts = { postureA: 'defend' };
  for (const seed of [1, 2, 3]) {
    const level = fight(units, units, { ...opts, seed });
    const high = fight(units, units, { ...opts, seed, terrain: flat({ elevA: 600, elevB: 100, slopeDeg: -14 }) });
    const low = fight(units, units, { ...opts, seed, terrain: flat({ elevA: 100, elevB: 600, slopeDeg: 14 }) });
    assert.ok(lostOf(high, 'A') < lostOf(level, 'A'));
    assert.ok(lostOf(high, 'A') < lostOf(high, 'B'));
    assert.ok(lostOf(low, 'A') > lostOf(low, 'B'));
  }
  const r = fight(units, units, { ...opts, terrain: flat({ elevA: 600, elevB: 100, slopeDeg: -14 }) });
  assert.ok(noteHas(r, 'Yükseklik avantajı: Alfa'));
  const cut = fight(units, units, { ...opts, terrain: flat({ elevA: 600, elevB: 100, slopeDeg: -14, losClear: false }) });
  assert.ok(!noteHas(cut, 'Yükseklik avantajı'), 'gorus kapaliysa yukseklik avantaji yazilmaz');
});

test('arazi anahtari ters verilse de ayni sonuc', () => {
  const pair = flat({ elevA: 500, elevB: 100, slopeDeg: -11, ruggedA: 0.1, ruggedB: 0.7, urbanB: true });
  const a = fight({ infantry: 200 }, { infantry: 200 }, { terrain: pair });
  const flipped = {
    ...pair, elevA: 100, elevB: 500, slopeDeg: 11, ruggedA: 0.7, ruggedB: 0.1, urbanA: true, urbanB: false,
  };
  const b = simulateBattle({
    sides: [
      { key: 'A', posture: 'attack', units: [{ itemId: 'a1', title: 'Alfa', factionId: 'fa', lat: 33, lng: 35, lines: lines({ infantry: 200 }) }] },
      { key: 'B', posture: 'defend', units: [{ itemId: 'b1', title: 'Bravo', factionId: 'fb', lat: 33.02, lng: 35, lines: lines({ infantry: 200 }) }] },
    ],
    unitTypes: stock,
    factions: [{ id: 'fa', name: 'Alfa Ordusu' }, { id: 'fb', name: 'Bravo Ordusu' }],
    terrain: { 'b1|a1': flipped },
    rounds: 6,
    seed: 7,
  });
  assert.deepEqual(a.sides, b.sides);
});

test('kapali goruste temasta kayip var, ates acik gorusten az; temas disinda direct ates yok, dolayli ates surer', () => {
  const closed = flat({ losClear: false });
  const armies = [{ tank: 30, infantry: 300, atgm: 20 }, { tank: 30, infantry: 300, machine_gun: 20 }];
  const r = fight(...armies, { terrain: closed });
  assert.ok(lostOf(r, 'A') > 0 && lostOf(r, 'B') > 0, 'iki dusman yan yana sifir kayip vermez');
  assert.ok(noteHas(r, 'Görüş kapalı'));
  assert.ok(noteHas(r, 'manevra'));
  assert.doesNotMatch(r.summary.text, /Kayıp olmadı/);
  const open = fight(...armies);
  assert.ok(lostOf(r, 'B') < lostOf(open, 'B'));
  const edge = fight({ infantry: 300 }, { infantry: 300 }, { terrain: flat({ losClear: false, distanceKm: CONTACT_KM }) });
  assert.ok(lostOf(edge, 'B') > 0, 'temas sinirinda da ateş var');
  const custom = stock.map((u) => (u.id === 'tank' ? { ...u, rangeKm: 40 } : u));
  const far = flat({ losClear: false, distanceKm: CONTACT_KM + 5 });
  const apart = fight({ tank: 30 }, { tank: 30 }, { terrain: far, unitTypes: custom });
  assert.equal(lostOf(apart, 'A') + lostOf(apart, 'B'), 0, 'temas disinda menzil icinde olsa da kapali gorus ates vermez');
  assert.ok(noteHas(apart, 'doğrudan ateş kesildi'));
  const art = fight({ artillery: 10 }, { infantry: 300 }, { terrain: flat({ losClear: false, distanceKm: 25 }) });
  assert.ok(lostOf(art, 'B') > 0);
});

test('kapali gorus atesi: dusuk baslar, artar, tavani gecmez; taarruz cabuk yaklasir, savunan once vurur', () => {
  assert.equal(closedFire(1, false, false), CLOSED_FIRE_START);
  assert.equal(closedFire(1, true, false), CLOSED_FIRE_START);
  for (let round = 1; round < 20; round++) {
    assert.ok(closedFire(round + 1, false, false) >= closedFire(round, false, false));
    assert.ok(closedFire(round, true, false) <= CLOSED_FIRE_MAX);
    assert.ok(closedFire(round, false, true) <= CLOSED_FIRE_MAX);
  }
  assert.equal(closedFire(20, false, false), CLOSED_FIRE_MAX);
  assert.ok(closedFire(3, true, false) > closedFire(3, false, false), 'taarruz daha cabuk yaklasir');
  assert.ok(closedFire(3, true, false, 1.3) > closedFire(3, true, false), 'hiz yaklasmayi hizlandirir');
  assert.ok(closedFire(1, false, true) > closedFire(1, true, false), 'savunan ilk atisi yapar');
  assert.equal(closedFire(4, false, true), closedFire(4, true, false), 'ilk atis ustunlugu surmez');
  const closed = flat({ losClear: false });
  const defender = avg(40, (seed) => lostOf(fight({ infantry: 5000 }, { infantry: 5000 }, { seed, terrain: closed, rounds: 1, postureB: 'attack', postureA: 'attack' }), 'A'));
  const ambushed = avg(40, (seed) => lostOf(fight({ infantry: 5000 }, { infantry: 5000 }, { seed, terrain: closed, rounds: 1, postureB: 'defend', postureA: 'attack' }), 'A'));
  assert.ok(ambushed > defender, `${ambushed} / ${defender}`);
});

test('kismi gorus ates keser ama bitirmez, ceza yuzde 20', () => {
  const open = fight({ tank: 30 }, { tank: 30 }, { postureA: 'defend' });
  const partial = fight({ tank: 30 }, { tank: 30 }, { postureA: 'defend', terrain: flat({ losClear: false, losPartial: true }) });
  assert.ok(lostOf(partial, 'A') > 0);
  assert.ok(lostOf(partial, 'A') < lostOf(open, 'A'));
  assert.ok(noteHas(partial, 'Kısmi görüş'));
  assert.equal(PARTIAL_LOS, 0.8);
  const one = (terrain) => avg(30, (seed) => lostOf(fight({ infantry: 100000 }, { infantry: 100000 }, { seed, rounds: 1, terrain, postureA: 'defend' }), 'A'));
  const ratio = one(flat({ losClear: false, losPartial: true })) / one(flat());
  assert.ok(ratio > 0.76 && ratio < 0.84, `${ratio}`);
});

test('gorus payi atesi surekli degistirir: 100 m oynayan ikon sonucu sicratmaz', () => {
  assert.equal(sightFactor(1, 0.25), 1);
  assert.equal(sightFactor(0.5, 0.25), PARTIAL_LOS);
  assert.equal(sightFactor(0, 0.25), 0.25);
  for (let i = 0; i < 100; i++) {
    const jump = Math.abs(sightFactor((i + 1) / 100, 0.25) - sightFactor(i / 100, 0.25));
    assert.ok(jump < 0.02, `${i}: ${jump}`);
  }
  const at = (losShare) => avg(20, (seed) => lostOf(fight({ infantry: 50000 }, { infantry: 50000 }, {
    seed, rounds: 1, postureA: 'defend', terrain: flat({ losClear: false, losPartial: losShare >= 0.14, losShare }),
  }), 'A'));
  assert.ok(at(0.2) < at(0.3) && at(0.3) < at(0.45), 'pay arttikca ates artar');
  assert.ok(at(0.34) / at(0.3) < 1.1, 'kucuk pay farki kucuk sonuc farki');
});

test('MANPADS karaya ates etmez, ATGM piyadeye belirgin kayip vermez', () => {
  const m = fight({ manpads: 100 }, { tank: 20, infantry: 200 });
  assert.equal(lostOf(m, 'B'), 0);
  const a = fight({ atgm: 50 }, { infantry: 500 });
  assert.ok(lostOf(a, 'B') / 500 < 0.05, `${lostOf(a, 'B')}`);
  const vs = fight({ atgm: 50 }, { tank: 20 });
  assert.ok(lostOf(vs, 'B') >= 8, `ATGM tanki vurmali: ${lostOf(vs, 'B')}`);
});

test('MG ve piyade tanka islemez, MG piyadeye odaklanir', () => {
  const r = fight({ machine_gun: 200, infantry: 500 }, { tank: 10 }, { rounds: 10 });
  assert.equal(lostOf(r, 'B'), 0);
  const inf = fight({ machine_gun: 50 }, { infantry: 200 });
  assert.ok(lostOf(inf, 'B') >= 15, `${lostOf(inf, 'B')}`);
});

test('tank karadaki her seyi hedefler', () => {
  const r = fight({ tank: 30 }, { tank: 10, infantry: 200, ifv: 10 });
  assert.ok(lineOf(r, 'B', 'tank').lost > 0);
  assert.ok(lineOf(r, 'B', 'infantry').lost > 0);
  assert.ok(lineOf(r, 'B', 'ifv').lost > 0);
});

test('ozel hedef onceligi kategori varsayilanini ezer', () => {
  const custom = stock.map((u) => (u.id === 'tank' ? { ...u, targets: { infantry: 0, vehicle: 1, air: 0, sea: 0 } } : u));
  const r = fight({ tank: 30 }, { infantry: 200 }, { unitTypes: custom });
  assert.equal(lostOf(r, 'B'), 0);
});

test('puan ve carpan sonucu degistirir', () => {
  const tuned = (over) => stock.map((u) => (u.id === 'tank' ? { ...u, ...over } : u));
  const base = fight({ tank: 20 }, { infantry: 400 }, { postureB: 'attack' });
  const strong = fight({ tank: 20 }, { infantry: 400 }, { postureB: 'attack', unitTypes: tuned({ multiplier: 3 }) });
  assert.ok(lostOf(strong, 'B') > lostOf(base, 'B'));
  const armored = stock.map((u) => (u.id === 'tank' ? { ...u, scores: { ...u.scores, armor: 100 } } : u));
  const weak = stock.map((u) => (u.id === 'tank' ? { ...u, scores: { ...u.scores, armor: 5 } } : u));
  const thick = avg(30, (seed) => lostOf(fight({ atgm: 300 }, { tank: 400 }, { seed, unitTypes: armored, rounds: 1 }), 'B'));
  const thin = avg(30, (seed) => lostOf(fight({ atgm: 300 }, { tank: 400 }, { seed, unitTypes: weak, rounds: 1 }), 'B'));
  assert.ok(thick < thin, `${thick} / ${thin}`);
});

test('menzil disi topcu ates etmez, not dusulur', () => {
  const far = flat({ distanceKm: 40 });
  const r = fight({ artillery: 20 }, { infantry: 300 }, { terrain: far });
  assert.equal(lostOf(r, 'B'), 0);
  assert.ok(noteHas(r, 'Menzil dışı kaldı'));
  const near = fight({ artillery: 20 }, { infantry: 300 }, { terrain: flat({ distanceKm: 25 }) });
  assert.ok(lostOf(near, 'B') > 0);
  const custom = stock.map((u) => (u.id === 'artillery' ? { ...u, rangeKm: 60 } : u));
  const longer = fight({ artillery: 20 }, { infantry: 300 }, { terrain: far, unitTypes: custom });
  assert.ok(lostOf(longer, 'B') > 0);
});

test('duz atis temas mesafesinde catisir, otesinde yalniz menzil', () => {
  const contact = fight({ tank: 20 }, { tank: 20 }, { terrain: flat({ distanceKm: CONTACT_KM - 1 }) });
  assert.ok(lostOf(contact, 'B') > 0);
  const apart = fight({ tank: 20 }, { tank: 20 }, { terrain: flat({ distanceKm: CONTACT_KM + 1 }) });
  assert.equal(lostOf(apart, 'B'), 0);
  const close = fight({ tank: 20 }, { tank: 20 }, { terrain: flat({ distanceKm: 2 }) });
  assert.ok(lostOf(close, 'B') > lostOf(contact, 'B'));
});

test('gozcusuz dolayli ates dusuk isabetli, radar ve yakin birlik gozcu sayilir', () => {
  const far = flat({ distanceKm: 25 });
  const blind = fight({ artillery: 30 }, { infantry: 500 }, { terrain: far });
  assert.ok(noteHas(blind, 'Gözcüsüz ateş'));
  const scoped = fight({ artillery: 30, radar: 1 }, { infantry: 500 }, { terrain: far });
  assert.ok(!noteHas(scoped, 'Gözcüsüz ateş'));
  assert.ok(lostOf(scoped, 'B') > lostOf(blind, 'B') * 2);
  const close = fight({ artillery: 30 }, { infantry: 500 }, { terrain: flat({ distanceKm: 10 }) });
  assert.ok(!noteHas(close, 'Gözcüsüz ateş'));
});

test('radar ates etmez, kapsamdaki dolayli atesi artirir', () => {
  const lone = fight({ radar: 3 }, { infantry: 100 });
  assert.equal(lostOf(lone, 'B'), 0);
  const without = fight({ artillery: 20 }, { infantry: 500 });
  const withRadar = fight({ artillery: 20, radar: 2 }, { infantry: 500 });
  assert.ok(lostOf(withRadar, 'B') > lostOf(without, 'B'));
});

test('gorulme sansi SPEC tablosu', () => {
  assert.equal(detectionChance(15), 0);
  assert.equal(detectionChance(40), 0);
  assert.ok(Math.abs(detectionChance(14) - 0.17) < 1e-9);
  assert.ok(Math.abs(detectionChance(0) - 0.45) < 1e-9);
  assert.ok(detectionChance(-10) > detectionChance(0));
  assert.equal(detectionChance(-90), DETECT_MAX);
});

const stealthTypes = (stealth, detection) => stock.map((u) => {
  if (u.id === 'fighter') return { ...u, scores: { ...u.scores, stealth } };
  if (u.id === 'radar' || u.id === 'sam') return { ...u, scores: { ...u.scores, detection } };
  return u;
});

test('gizlilik radari acik farkla asinca SAM ates etmez, ucak baskin yapar', () => {
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const r = fight({ fighter: 10 }, { radar: 2, sam: 6, infantry: 100 }, {
      seed, unitTypes: stealthTypes(90, 50), terrain: flat({ distanceKm: 40 }),
    });
    assert.equal(lineOf(r, 'A', 'fighter').lost, 0);
    assert.ok(lostOf(r, 'B') > 0);
    assert.ok(noteHas(r, 'Gizli uçuş'));
  }
});

test('gizlilik az asinca SAM bazen gorur, ayni puanda sik gorur, gorunen ucak kayip verir', () => {
  const run = (stealth, detection) => {
    let hit = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const r = fight({ fighter: 10 }, { radar: 2, sam: 6, infantry: 100 }, {
        seed, unitTypes: stealthTypes(stealth, detection), terrain: flat({ distanceKm: 40 }),
      });
      if (lineOf(r, 'A', 'fighter').lost > 0) hit++;
    }
    return hit;
  };
  const edge = run(64, 50); // fark 14: tur basina %17
  const open = run(30, 50); // fark -20
  assert.ok(edge > 0 && edge < 40, `kenar ${edge}`);
  assert.ok(open > edge, `${open} / ${edge}`);
  const r = fight({ fighter: 10 }, { radar: 2, sam: 6 }, {
    seed: 3, unitTypes: stealthTypes(30, 80), terrain: flat({ distanceKm: 40 }),
  });
  assert.ok(noteHas(r, 'Hava savunması gördü'));
});

test('gorulmeyen ucak gorunenden fazla vurur', () => {
  const hidden = fight({ fighter: 10 }, { radar: 2, infantry: 400 }, { unitTypes: stealthTypes(100, 40) });
  const plain = fight({ fighter: 10 }, { radar: 2, infantry: 400 }, { unitTypes: stealthTypes(5, 100) });
  assert.ok(lineOf(hidden, 'B', 'infantry').lost > lineOf(plain, 'B', 'infantry').lost);
});

test('MANPADS gizliligin yarisina karsi gozle gorur, kisa menzil ister', () => {
  const types = stock.map((u) => {
    if (u.id === 'fighter') return { ...u, scores: { ...u.scores, stealth: 70 } };
    if (u.id === 'manpads') return { ...u, scores: { ...u.scores, detection: 50 } };
    if (u.id === 'radar') return { ...u, scores: { ...u.scores, detection: 40 } };
    return u;
  });
  // radar 30 puan geride: ag gormez. Gozle fark 35 - 50 = -15: goruyor
  const r = fight({ fighter: 10 }, { radar: 1, manpads: 30, infantry: 100 }, { unitTypes: types });
  assert.ok(lineOf(r, 'A', 'fighter').lost > 0);
  // ucak hedefi MANPADS'ten 100 km uzakta: kapsam disi
  const far = simulateBattle({
    sides: [
      { key: 'A', posture: 'attack', units: [{ itemId: 'a1', title: 'Alfa', factionId: 'fa', lat: 33, lng: 35, lines: lines({ fighter: 10 }) }] },
      { key: 'B', posture: 'defend', units: [
        { itemId: 'b1', title: 'Hedef', factionId: 'fb', lat: 33.5, lng: 35, lines: lines({ infantry: 100 }) },
        { itemId: 'b2', title: 'Uzak', factionId: 'fb', lat: 39.9, lng: 35, lines: lines({ manpads: 30 }) },
      ] },
    ],
    unitTypes: types,
    terrain: { 'a1|b1': flat({ distanceKm: 55 }), 'a1|b2': flat({ distanceKm: 765 }) },
    seed: 3,
  });
  assert.equal(lineOf(far, 'A', 'fighter').lost, 0);
  assert.ok(lostOf(far, 'B') > 0);
});

test('manevra ve karsi tedbir SAM kaybini azaltir', () => {
  const nimble = stock.map((u) => (u.id === 'fighter' ? { ...u, scores: { ...u.scores, stealth: 0, maneuver: 100, countermeasures: 100 } } : u));
  const clumsy = stock.map((u) => (u.id === 'fighter' ? { ...u, scores: { ...u.scores, stealth: 0, maneuver: 0, countermeasures: 0 } } : u));
  let a = 0;
  let b = 0;
  for (let seed = 1; seed <= 6; seed++) {
    a += lineOf(fight({ fighter: 40 }, { sam: 10, infantry: 50 }, { seed, unitTypes: nimble }), 'A', 'fighter').lost;
    b += lineOf(fight({ fighter: 40 }, { sam: 10, infantry: 50 }, { seed, unitTypes: clumsy }), 'A', 'fighter').lost;
  }
  assert.ok(a < b, `${a} / ${b}`);
});

test('ucak menzili disindaki hedefe saldirmaz', () => {
  const r = fight({ helicopter: 10 }, { infantry: 100 }, { terrain: flat({ distanceKm: 300 }) });
  assert.equal(lostOf(r, 'B'), 0);
  assert.ok(noteHas(r, 'Menzil dışı kaldı'));
});

test('savas ucaklari birbirini vurur, bombardiman ucak vurmaz', () => {
  const dog = fight({ fighter: 20 }, { fighter: 20 }, { terrain: flat({ distanceKm: 100 }) });
  assert.ok(lostOf(dog, 'A') > 0 && lostOf(dog, 'B') > 0);
  const bomb = fight({ bomber: 20 }, { helicopter: 20 }, { terrain: flat({ distanceKm: 50 }) });
  assert.equal(lostOf(bomb, 'B'), 0);
});

test('fuze gemisi menzilindeki kara birligini vurur, denizaltiyi yalniz gemi bulur', () => {
  const ship = fight({ missile_ship: 3 }, { infantry: 500, tank: 10 }, { terrain: flat({ distanceKm: 120, waterA: true }) });
  assert.ok(lostOf(ship, 'B') > 0);
  const subRadar = fight({ fighter: 10, radar: 2 }, { submarine: 3 }, { terrain: flat({ distanceKm: 100 }) });
  assert.equal(lostOf(subRadar, 'B'), 0);
  let found = 0;
  for (let seed = 1; seed <= 10; seed++) {
    found += lostOf(fight({ warship: 6 }, { submarine: 3 }, { seed, terrain: flat({ distanceKm: 10 }) }), 'B');
  }
  assert.ok(found > 0);
});

test('siper: savunmada kayip azalir, en fazla yuzde 35; araclarin verimi duser', () => {
  assert.equal(coverReduction(0, false), 0);
  assert.equal(coverReduction(1, true), COVER_MAX);
  const open = fight({ infantry: 300 }, { infantry: 300 });
  const rough = fight({ infantry: 300 }, { infantry: 300 }, { terrain: flat({ ruggedB: 1, urbanB: true }) });
  assert.ok(lostOf(rough, 'B') < lostOf(open, 'B'));
  assert.ok(lostOf(rough, 'B') >= lostOf(open, 'B') * 0.55);
  assert.ok(noteHas(rough, 'Siper: Bravo'));
  // taarruz eden sipere girmez
  const attacking = fight({ infantry: 300 }, { infantry: 300 }, { postureB: 'attack', terrain: flat({ ruggedB: 1 }) });
  assert.ok(!noteHas(attacking, 'Siper'));
  const tanksOpen = fight({ tank: 30 }, { infantry: 300 });
  const tanksCity = fight({ tank: 30 }, { infantry: 300 }, { terrain: flat({ urbanB: true, ruggedB: 0.5 }) });
  assert.ok(lostOf(tanksCity, 'B') < lostOf(tanksOpen, 'B'));
});

test('yukseklik carpani sinirli: en fazla yuzde 25', () => {
  assert.equal(heightFactor(5000, 45), 1 + HEIGHT_MAX_BONUS);
  assert.equal(heightFactor(-5000, 45), 1 - HEIGHT_MAX_BONUS);
  assert.equal(heightFactor(0, 0), 1);
  assert.ok(heightFactor(100, 1) < heightFactor(300, 3));
});

test('zirh: asilmayan silah kareyle duser, asan tam gecer', () => {
  assert.ok(armorFactor(100, 80) > 0.7);
  assert.ok(armorFactor(10, 60) < 0.03);
  assert.equal(armorFactor(50, 0), 1);
});

test('durus: tahkimli > savunma > taarruz', () => {
  const run = (posture) => {
    let n = 0;
    for (let seed = 1; seed <= 5; seed++) {
      n += lostOf(fight({ infantry: 300 }, { infantry: 300 }, { seed, postureA: 'defend', postureB: posture }), 'B');
    }
    return n;
  };
  const dug = run('dug_in');
  const def = run('defend');
  const att = run('attack');
  assert.ok(dug < def && def < att, `${dug} ${def} ${att}`);
});

test('taarruz atilimi ilk turlarda etkili', () => {
  const first = (posture) => fight({ tank: 30, infantry: 200 }, { infantry: 500 }, { rounds: 1, postureA: posture, seed: 11 });
  assert.ok(lostOf(first('attack'), 'B') > lostOf(first('defend'), 'B'));
});

test('moral kirilmasi: kirilan cekilir, catisma biter, rapor soyler', () => {
  const r = fight({ tank: 60, infantry: 800, artillery: 20 }, { infantry: 200 }, { rounds: 20 });
  const side = r.sides.find((s) => s.key === 'B');
  assert.equal(side.broken, true);
  assert.ok(side.lossPct / 100 > BREAK_LOSS);
  assert.equal(r.summary.winner, 'A');
  assert.ok(r.roundsPlayed < 20);
  assert.ok(noteHas(r, 'Moral kırılması'));
  const log = r.roundsLog.flatMap((x) => x.events.map((e) => e.tr)).join(' ');
  assert.match(log, /kırıldı/);
  assert.ok(lineOf(r, 'B', 'infantry').after > 0, 'kalan cekilir, tamami olmez');
});

test('kirilan yan ayni turda cekilir: ertesi tur oynanmaz, karsi yan da turun kalanini vermez', () => {
  const run = (rounds) => fight({ infantry: 1500, artillery: 30 }, { infantry: 1000 }, { rounds, postureA: 'defend', seed: 4 });
  const full = run(20);
  assert.equal(full.sides[1].broken, true);
  const broke = full.roundsPlayed;
  assert.ok(broke >= 2 && broke < 20, `kirilma turu ${broke}`);
  assert.match(full.roundsLog.at(-1).events.map((e) => e.tr).join(' '), /kırıldı/, 'kirilma son turda');
  assert.deepEqual(full.sides, run(broke).sides, 'kirildigi turla sinirlanan kosu ayni sonucu verir');
  const lost = (r) => lineOf(r, 'A', 'infantry').lost;
  const before = run(broke - 1);
  assert.equal(before.sides[1].broken, false);
  const steady = lost(before) - lost(run(broke - 2 || 1));
  assert.ok(lost(full) - lost(before) <= steady * 1.05, 'kirilma turu fazladan kayip yedirmez');
});

test('uzak yedek kirilmayi ve sonucu degistirmez', () => {
  const types = [card('inf', 'infantry'), card('ship', 'warship', {}, { rangeKm: 1 }), card('jet', 'fighter', {}, { rangeKm: 10 })];
  const front = (extra) => battle([place('a', 0, { inf: 100 }), ...extra], [place('b', 1, { inf: 2000 })], types, { seed: 1, postureA: 'defend' });
  const base = front([]);
  assert.equal(base.sides[0].broken, true);
  assert.equal(base.summary.winner, 'B');
  for (const reserve of [place('far', 800, { ship: 50 }), place('far', 400, { jet: 1000 })]) {
    const r = front([reserve]);
    assert.equal(r.sides[0].broken, true, 'yedek kirilmayi engellemez');
    assert.equal(r.sides[0].lossPct, base.sides[0].lossPct, 'oran yalniz catisanlardan');
    assert.equal(r.summary.winner, 'B');
    assert.equal(r.sides[0].units[0].lines[0].after, base.sides[0].units[0].lines[0].after);
    assert.equal(r.sides[0].units[1].lines[0].lost, 0);
    assert.ok(noteHas(r, 'çatışmaya girmedi'));
  }
  const nobody = battle([place('a', 0, { inf: 10 })], [place('b', 900, { inf: 10 })], types);
  assert.equal(nobody.sides[0].lossPct, 0);
  assert.equal(nobody.summary.winner, 'draw');
  const fighting = battle([place('a', 0, { inf: 1000 }), place('jets', 300, { jet: 200 })], [place('b', 300, { inf: 3000 })], types, { seed: 2 });
  assert.ok(fighting.sides[0].lossPct < 100);
});

test('puan artinca kayip monoton: kirilma esiginde testere yok', () => {
  const sweep = (attr, category, own, foe, rounds) => {
    let previous = Infinity;
    for (let v = 20; v <= 100; v += 4) {
      const types = [card('x', category, { [attr]: v }), card('y', 'infantry')];
      const loss = avg(60, (seed) => lineOf(battle([place('a', 0, { x: own })], [place('b', 1, { y: foe })], types, { seed, rounds, postureA: 'defend' }), 'A', 'x').lost) / own;
      assert.ok(loss <= previous + 1e-3, `${attr} ${v}: ${loss} / ${previous}`);
      previous = loss;
    }
  };
  sweep('health', 'infantry', 100000, 300000, 6);
  sweep('damage', 'infantry', 100000, 200000, 6);
  sweep('morale', 'militia', 100000, 250000, 6);
  sweep('defense', 'infantry', 100000, 200000, 10);
  sweep('speed', 'infantry', 100000, 300000, 6);
});

test('her puan sonucu degistirir: butun kategoriler, savunmada ve taarruzda', () => {
  const foe = {
    Binf: 100000, Btank: 10000, Barty: 2000, Bjet: 5000, Bsub: 2000, Bship: 2000, Bsam: 2000, Bradar: 500, Bmg: 10000, Batgm: 5000,
  };
  const rest = [
    card('Ainf', 'infantry'), card('Asam', 'sam', { detection: 30 }), card('Aship', 'warship', { detection: 30 }),
    card('Binf', 'infantry'), card('Btank', 'tank', { armor: 60 }), card('Barty', 'artillery'),
    card('Bjet', 'fighter', { stealth: 60 }, { rangeKm: 300 }), card('Bsub', 'submarine', { stealth: 60 }), card('Bship', 'warship', { detection: 50 }),
    card('Bsam', 'sam', { detection: 55 }), card('Bradar', 'radar', { detection: 55 }), card('Bmg', 'machine_gun'), card('Batgm', 'atgm'),
  ];
  const measure = (tested, posture) => avg(12, (seed) => {
    const r = battle([place('a', 0, { T: 20000, Ainf: 1000, Asam: 50, Aship: 200 })], [place('b', 3, foe)], [tested, ...rest], { seed, rounds: 1, postureA: posture });
    const hurt = r.sides[1].units[0].lines.reduce((n, l) => n + l.lost / l.before, 0);
    return lineOf(r, 'A', 'T').lost * 1000 + hurt * 1e7;
  });
  for (const posture of ['defend', 'attack']) {
    for (const c of UNIT_CATEGORIES) {
      const range = c.group === 'air' ? { rangeKm: 300 } : {};
      for (const attr of c.attrs) {
        // SPEC-v8 8: ikmal kapasitesi kayba degil cephane harcamasina isler (test/ogle-savas.test.js olcer)
        if (c.key === 'logistics' && attr === 'capacity') continue;
        const low = measure(card('T', c.key, { [attr]: 0 }, range), posture);
        const high = measure(card('T', c.key, { [attr]: 100 }, range), posture);
        assert.notEqual(low, high, `${posture} ${c.key}.${attr}`);
      }
    }
  }
});

test('hiz savunmada da isler: topcudan kacar, cekilirken az kayip verir', () => {
  const fire = (speed, posture, enemy, count) => {
    const types = [card('x', 'infantry', { speed }), card('e', enemy)];
    return avg(30, (seed) => lineOf(battle([place('a', 0, { x: 100000 })], [place('b', 3, { e: count })], types, { seed, rounds: 1, postureA: posture }), 'A', 'x').lost);
  };
  for (const posture of ['defend', 'dug_in']) {
    const artillery = [0, 50, 100].map((v) => fire(v, posture, 'artillery', 2000));
    assert.ok(artillery[0] > artillery[1] && artillery[1] > artillery[2], `${posture}: ${artillery}`);
    const rifles = [0, 50, 100].map((v) => fire(v, posture, 'infantry', 50000));
    assert.ok(rifles[0] > rifles[1] && rifles[1] > rifles[2], `${posture}: ${rifles}`);
    assert.ok(artillery[0] / artillery[2] > rifles[0] / rifles[2], 'topcudan kacis duz atistan belirgin');
  }
  // Kirilan yan esikte durur: esigin ustundeki kayip cekilme kaybidir, hizli birlik onu belirgin azaltir
  const flee = (speed) => {
    const types = [card('x', 'infantry', { speed }), card('y', 'infantry')];
    return avg(30, (seed) => {
      const r = battle([place('a', 0, { x: 100000 })], [place('b', 0.5, { y: 500000 })], types, { seed, postureA: 'defend' });
      assert.equal(r.sides[0].broken, true);
      return lineOf(r, 'A', 'x').lost / 100000 - BREAK_LOSS;
    });
  };
  assert.ok(flee(0) > flee(100) * 1.3, `${flee(0)} / ${flee(100)}`);
});

test('gemi karsi tedbiri fuzeye karsi isler, karadan topa islemez', () => {
  const ship = (countermeasures, shooter, range) => {
    const types = [card('s', 'warship', { countermeasures }), card('m', shooter, {}, range)];
    return avg(30, (seed) => lineOf(battle([place('a', 0, { s: 1000 })], [place('b', 20, { m: 1000 })], types, { seed, rounds: 1, postureA: 'defend' }), 'A', 's').lost);
  };
  const missiles = [0, 50, 100].map((c) => ship(c, 'missile_ship'));
  assert.ok(missiles[0] > missiles[1] && missiles[1] > missiles[2], `${missiles}`);
  assert.equal(ship(0, 'artillery'), ship(100, 'artillery'));
});

test('kesif kademeli: IHA gozcusu 0, 1, 50, 100 ayri sonuc verir', () => {
  assert.equal(spotterFactor(0), UNOBSERVED_FIRE);
  assert.equal(spotterFactor(50), 1);
  assert.equal(spotterFactor(100, true), 1, 'radar ustunu kendi bonusundan verir');
  const fire = (detection) => {
    const types = [card('uav', 'drone', { detection, stealth: 100 }, { rangeKm: 60 }), card('art', 'artillery', {}, { rangeKm: 60 }), card('inf', 'infantry')];
    return avg(30, (seed) => lineOf(battle([place('a', 0, { art: 200, uav: 1 })], [place('b', 50, { inf: 100000 })], types, { seed, rounds: 1, postureA: 'defend' }), 'B', 'inf').lost);
  };
  const steps = [0, 1, 50, 100].map(fire);
  for (let i = 1; i < steps.length; i++) assert.ok(steps[i] > steps[i - 1], `${steps}`);
});

test('radar carpani kesfi yukseltir', () => {
  const seen = (multiplier) => {
    let hit = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const types = [card('rad', 'radar', { detection: 50 }, { multiplier }), card('sam', 'sam', { detection: 10 }), card('jet', 'fighter', { stealth: 70 })];
      const r = battle([place('a', 0, { rad: 2, sam: 200 })], [place('b', 3, { jet: 200 })], types, { seed, rounds: 1, postureA: 'defend' });
      if (lineOf(r, 'B', 'jet').lost > 0) hit++;
    }
    return hit;
  };
  assert.equal(seen(1), 0, 'fark 20: gorulmez');
  assert.ok(seen(2) > 40, 'kesif 100: fark -30');
});

test('radar yoksa gizliligi dusuk ucak goruluyor ve hafif silahla vuruluyor, gizliligi yuksek ucak baskin yapar', () => {
  const strike = (stealth) => {
    const types = [card('jet', 'fighter', { stealth }), card('inf', 'infantry')];
    return Array.from({ length: 30 }, (_, i) => battle([place('a', 0, { jet: 20 })], [place('b', 30, { inf: 5000 })], types, { seed: i + 1 }));
  };
  const sum = (reports, side, id) => reports.reduce((n, r) => n + lineOf(r, side, id).lost, 0);
  const low = strike(0);
  const high = strike(60);
  assert.ok(sum(low, 'A', 'jet') > 0, 'gozle goruldu, tufek ates acti');
  assert.equal(sum(high, 'A', 'jet'), 0);
  assert.ok(low.some((r) => noteHas(r, 'Gözle görüldü')));
  assert.ok(sum(high, 'B', 'inf') > sum(low, 'B', 'inf'), 'gorulen ucak baskin bonusunu kaybeder');
  // Kapsayan sensor varsa da goz tabani gecerli, gizlilik 35 ve ustu gozden de kacar
  const sam = [card('jet', 'fighter', { stealth: 35 }), card('sam', 'sam', { detection: 0 }), card('inf', 'infantry')];
  const unseen = Array.from({ length: 30 }, (_, i) => battle([place('a', 0, { jet: 20 })], [place('b', 300, { sam: 5, inf: 500 })], sam, { seed: i + 1 }));
  assert.equal(unseen.reduce((n, r) => n + lineOf(r, 'A', 'jet').lost, 0), 0);
  assert.ok(unseen.every((r) => noteHas(r, 'Gizli uçuş')));
});

test('gorulme tablosu goz tabanindan etkilenmez: en fazla yuzde 95', () => {
  const rate = (stealth, detection) => {
    const types = [card('rad', 'radar', { detection }), card('sam', 'sam', { detection }), card('jet', 'fighter', { stealth }), card('inf', 'infantry')];
    return avg(800, (seed) => (battle([place('a', 0, { jet: 2000 })], [place('b', 3, { rad: 200, sam: 2000, inf: 500 })], types, { seed, rounds: 1 }).notes.some((n) => n.tr.startsWith('Hava savunması gördü')) ? 1 : 0));
  };
  assert.ok(Math.abs(rate(30, 50) - 0.85) < 0.05, 'fark -20');
  assert.ok(Math.abs(rate(0, 100) - DETECT_MAX) < 0.03, 'tavan');
});

test('menzil artinca ucak kotulesmez: yakin hedefi tercih eder, uzak SAM kapsamina ucmaz', () => {
  const run = (rangeKm) => {
    const types = [card('jet', 'fighter', { stealth: 10 }, { rangeKm }), card('tank', 'tank'), card('sam', 'sam', { detection: 80 })];
    const reports = Array.from({ length: 20 }, (_, i) => battle([place('a', 0, { jet: 100 })], [place('t', 70, { tank: 100 }), place('s', 150, { sam: 30 })], types, { seed: i + 1, rounds: 3 }));
    return { own: reports.reduce((n, r) => n + lineOf(r, 'A', 'jet').lost, 0), tank: reports.reduce((n, r) => n + lineOf(r, 'B', 'tank').lost, 0), note: noteHas(reports[0], 'Yakın hedef önceliği') };
  };
  const short = run(80);
  assert.equal(short.note, false);
  for (const range of [120, 160, 200, 500, 1500]) {
    const longer = run(range);
    assert.ok(longer.own <= short.own, `${range}: ucak ${longer.own} / ${short.own}`);
    assert.ok(longer.tank >= short.tank, `${range}: tank ${longer.tank} / ${short.tank}`);
  }
  assert.equal(run(200).note, true);
});

test('ucak yakin hedefe agirlik verir, yakinlardaki ikinci hedefe de gider', () => {
  const types = [card('jet', 'fighter', {}, { rangeKm: 300 }), card('tank', 'tank')];
  const r = avg(20, (seed) => {
    const x = battle([place('a', 0, { jet: 500 })], [place('n', 40, { tank: 5000 }), place('f', 70, { tank: 5000 })], types, { seed, rounds: 1 });
    const [near, far] = x.sides[1].units.map((u) => u.lines[0].lost);
    assert.ok(far > 0, 'ikinci hedef menzilde ve yakinda');
    return near / far;
  });
  assert.ok(r > 2 && r < 4, `${r}`);
});

test('1 e 1 tank kayip uretir, kucuk sayilarda oran buyuk sayiyla tutarli', () => {
  const rate = (n, id = 'tank', seeds = 800) => avg(seeds, (seed) => lostOf(fight({ [id]: n }, { [id]: n }, { seed, postureA: 'defend' }), 'A')) / n;
  const big = rate(100000, 'tank', 30);
  assert.ok(big > 0.15 && big < 0.4, `${big}`);
  for (const n of [1, 2, 3, 5]) {
    const small = rate(n);
    assert.ok(Math.abs(small - big) < 0.05, `n=${n}: ${small} / ${big}`);
  }
  const ship = rate(1, 'warship');
  assert.ok(ship > 0.1, `gemi ${ship}`);
  const none = (seed) => (lostOf(fight({ tank: 1 }, { tank: 1 }, { seed }), 'A') + lostOf(fight({ tank: 1 }, { tank: 1 }, { seed }), 'B') === 0 ? 1 : 0);
  assert.ok(avg(100, none) < 0.9, 'her kosu kayipsiz bitmez');
});

test('ates edilmisse rapor ulasamadi demez', () => {
  let quiet = null;
  for (let seed = 1; seed <= 40 && !quiet; seed++) {
    const r = fight({ tank: 1 }, { tank: 1 }, { seed, rounds: 1 });
    if (lostOf(r, 'A') + lostOf(r, 'B') === 0) quiet = r;
  }
  assert.ok(quiet, 'kayipsiz tur bulunamadi');
  assert.match(quiet.summary.text, /ateş etti/);
  assert.doesNotMatch(quiet.summary.text, /ulaşamadı/);
  const passive = stock.map((u) => (u.id === 'tank' ? { ...u, targets: { infantry: 0, vehicle: 0, air: 0, sea: 0 } } : u));
  const mg = fight({ machine_gun: 5 }, { tank: 5 }, { rounds: 1, unitTypes: passive });
  assert.match(mg.summary.text, /etkileyemedi/);
  const apart = fight({ tank: 5 }, { tank: 5 }, { terrain: flat({ distanceKm: 100 }) });
  assert.match(apart.summary.text, /ulaşamadı/);
});

test('hedef agirligi oncelik ve sayi: can atesi cekmez, ikincil kalabalik odagi bozmaz', () => {
  const mute = { targets: { infantry: 0, vehicle: 0, air: 0, sea: 0 } };
  const types = [card('mg', 'machine_gun'), card('at', 'atgm'), card('inf', 'infantry', {}, mute), card('tk', 'tank', {}, mute)];
  const hit = (a, b, id, seeds = 30) => avg(seeds, (seed) => lineOf(battle([place('a', 0, a)], [place('b', 1, b)], types, { seed, rounds: 1, postureA: 'defend' }), 'B', id).lost);
  const alone = hit({ mg: 2000 }, { inf: 10000 }, 'inf');
  const mixed = hit({ mg: 2000 }, { inf: 10000, tk: 10000 }, 'inf');
  assert.ok(mixed / alone > 0.97, `MG odagi ${mixed} / ${alone}`);
  const tanks = hit({ at: 2000 }, { tk: 2000 }, 'tk');
  const crowd = hit({ at: 2000 }, { tk: 2000, inf: 10000 }, 'tk');
  assert.ok(crowd / tanks > 0.9, `ATGM odagi ${crowd} / ${tanks}`);
});

test('menzil disi notu hava savunmasinda da cikar, Turkce notta ondalik virgul', () => {
  const types = [card('jet', 'fighter', {}, { rangeKm: 80 }), card('sam', 'sam', { detection: 90 }), card('mp', 'manpads'), card('inf', 'infantry'), card('mg', 'machine_gun')];
  const r = battle([place('a', 0, { jet: 10 })], [place('t', 40, { inf: 100 }), place('s', 500, { sam: 5, mp: 5 })], types, { seed: 1, rounds: 3 });
  // SPEC-v11 (analiz S-2, S-9): not yan basina tek, menzilin yaninda en yakin karsi ikonun mesafesini de yazar
  assert.ok(noteHas(r, 's / sam (menzil 60 km'));
  assert.ok(noteHas(r, 's / mp (menzil 5 km'));
  const mg = battle([place('a', 0, { mg: 5 })], [place('b', 40, { inf: 5 })], types, { seed: 1, rounds: 1 });
  const note = mg.notes.find((n) => n.tr.includes('a / mg'));
  assert.ok(note.tr.includes('(menzil 1,8 km, en yakın karşı ikon 40 km)'), note.tr);
  assert.ok(note.en.includes('(range 1.8 km, nearest opposing icon 40 km)'), note.en);
});

test('zayif sensor sensorsuz halden kotu degil: goz tabani gecerli, SAM yalniz kendi sensoruyle gorunce vurur', () => {
  const lost = (extra, stealth) => {
    const types = [card('jet', 'fighter', { stealth }), card('inf', 'infantry'), card('rad', 'radar', { detection: 0 }), card('sam', 'sam', { detection: 0 })];
    return avg(300, (seed) => lineOf(battle([place('a', 0, { jet: 50 })], [place('b', 30, { inf: 5000, ...extra })], types, { seed }), 'A', 'jet').lost);
  };
  for (const stealth of [0, 30]) {
    const none = lost({}, stealth);
    assert.ok(none > 0, `gizlilik ${stealth}: goz goruyor`);
    assert.ok(lost({ rad: 3 }, stealth) > none * 0.7, `gizlilik ${stealth}: zayif radar gozu kapatmaz`);
  }
});

test('hedef secimi: kalabalik piyade karsi tanki saklamaz, tufek delemedigi tanka ates harcamaz', () => {
  const types = [card('tank', 'tank'), card('inf', 'infantry'), card('mg', 'machine_gun')];
  const tankLoss = (inf) => avg(100, (seed) => lineOf(battle([place('a', 0, { tank: 50 })], [place('b', 2, { tank: 10, inf })], types, { seed, rounds: 3 }), 'B', 'tank').lost);
  assert.ok(tankLoss(1000) > 1, 'tank atesinin bir bolumu tanka gider');
  // Karsi ates etmeyen tank: MG yani kirilip turu kesmesin, olculen yalniz ates payi olsun
  const silent = [...types, card('sessiz', 'tank', {}, { targets: { infantry: 0, vehicle: 0, air: 0, sea: 0 } })];
  const mgInf = (sessiz) => avg(100, (seed) => lineOf(battle([place('a', 0, { mg: 100 })], [place('b', 2, { inf: 1000, sessiz })], silent, { seed, rounds: 1 }), 'B', 'inf').lost);
  assert.ok(mgInf(1000) > mgInf(0) * 0.9, 'MG ates payi piyadede kalir');
  // Piyade icinde ayrim yok: ATGM ve MANPADS ekipleri tufekcilerle ayni oranda kayip verir
  const mixed = [card('inf', 'infantry'), card('atgm', 'atgm'), card('mp', 'manpads')];
  const share = (id, n) => avg(100, (seed) => lineOf(battle([place('a', 0, { inf: 500 })], [place('b', 2, { inf: 500, atgm: 50, mp: 50 })], mixed, { seed, rounds: 3 }), 'B', id).lost) / n;
  assert.ok(share('atgm', 50) < share('inf', 500) * 1.5, 'ATGM ekibi hedef miknatisi olmaz');
});

test('kucuk sayilarda rapor kendisiyle celismez: kirilan yanin kaybi gorunur, gunluk toplami tabloya esittir', () => {
  const types = [card('tank', 'tank'), card('ship', 'warship'), card('inf', 'infantry')];
  const cases = [[{ tank: 1 }, { tank: 3 }], [{ ship: 1 }, { ship: 3 }], [{ inf: 1 }, { inf: 5 }], [{ tank: 2 }, { tank: 5 }], [{ inf: 3 }, { inf: 9 }]];
  for (const [a, b] of cases) {
    for (let seed = 1; seed <= 300; seed++) {
      const r = battle([place('a', 0, a)], [place('b', 2, b)], types, { seed, rounds: 6 });
      for (const s of r.sides) {
        if (s.broken) assert.ok(s.lossPct >= 60, `kirilan yan kayipsiz gorunmez (${s.lossPct})`);
        for (const u of s.units) {
          for (const l of u.lines) {
            const needle = `${u.title} / ${l.name}: `;
            const logged = r.roundsLog.flatMap((x) => x.events)
              .filter((e) => e.tr.startsWith(needle))
              .reduce((n, e) => n + Number(e.tr.slice(needle.length).split(' ')[0]), 0);
            assert.equal(logged, l.lost, `gunluk ve tablo ayni: ${needle}`);
          }
        }
      }
      if (r.sides.some((s) => s.broken)) assert.doesNotMatch(r.summary.text, /Kayıp olmadı/);
    }
  }
});

test('agir hedef cekimi kart onceligini ters cevirmez: ucak ucagi, gemi gemiyi birakmaz', () => {
  const types = [card('jet', 'fighter'), card('tank', 'tank'), card('ship', 'warship')];
  const lost = (shooter, target, extra) => avg(100, (seed) => lineOf(battle([place('a', 0, shooter)], [place('b', 2, { ...target, ...extra })], types, { seed, rounds: 1 }), 'B', Object.keys(target)[0]).lost);
  assert.ok(lost({ jet: 100 }, { jet: 100 }, { tank: 100 }) > lost({ jet: 100 }, { jet: 100 }, {}) * 0.3, 'ucak');
  assert.ok(lost({ ship: 20 }, { ship: 20 }, { tank: 20 }) > lost({ ship: 20 }, { ship: 20 }, {}) * 0.6, 'gemi');
});

test('kayip tam esikteyken gelen ates kesilirse rapor bozulmaz', () => {
  const types = [card('tank', 'tank'), card('how', 'artillery')];
  for (let health = 0; health <= 100; health++) {
    const t2 = [card('tank', 'tank'), card('how', 'artillery', { health })];
    const near = { ...place('b1', 2, { how: 3 }) };
    const far = { ...place('b2', 25, { how: 2 }) };
    const r = battle([place('a', 0, { tank: 500 })], [near, far], t2, { seed: 7 });
    for (const s of r.sides) {
      assert.ok(Number.isFinite(s.lossPct), `can ${health}`);
      for (const u of s.units) for (const l of u.lines) assert.ok(Number.isInteger(l.after), `can ${health}: ${l.after}`);
    }
  }
  assert.ok(types.length);
});

test('yalniz gozle gorulen ucakta hava savunmasi gordu notu cikmaz', () => {
  const types = [card('jet', 'fighter', { stealth: 30 }), card('sam', 'sam', { detection: 0 }), card('inf', 'infantry')];
  let eye = 0;
  for (let seed = 1; seed <= 100; seed++) {
    const r = battle([place('a', 0, { jet: 20 })], [place('b', 30, { sam: 5, inf: 500 })], types, { seed });
    assert.equal(noteHas(r, 'Hava savunması gördü'), false);
    if (noteHas(r, 'Gözle görüldü')) eye += 1;
  }
  assert.ok(eye > 30);
});

test('kismi gorus notu uygulanan araligi, kapali gorus notu dogru nedeni yazar', () => {
  const types = [card('inf', 'infantry'), card('far', 'tank', {}, { rangeKm: 30 }), card('aa', 'aa_gun', {}, { rangeKm: 40 }), card('pasif', 'infantry', {}, { targets: { infantry: 0, vehicle: 0, air: 0, sea: 0 } })];
  const rec = (extra) => ({ available: true, losClear: false, ...extra });
  const near = battle([place('a', 0, { inf: 1000 })], [place('b', 3, { inf: 1000 })], types, { seed: 1, terrain: { 'a|b': rec({ distanceKm: 3, losPartial: true, losShare: 0.2 }) } });
  assert.match(noteText(near, 'Kısmi görüş'), /%\d+-\d+ azaldı/);
  const far = battle([place('a', 0, { far: 100 })], [place('b', 20, { inf: 1000 })], types, { seed: 1, terrain: { 'a|b': rec({ distanceKm: 20, losPartial: true, losShare: 0.2 }) } });
  assert.match(noteText(far, 'Kısmi görüş'), /%68 azaldı/);
  const half = battle([place('a', 0, { inf: 1000 })], [place('b', 3, { inf: 1000 })], types, { seed: 1, terrain: { 'a|b': rec({ distanceKm: 3, losPartial: true, losShare: 0.5 }) } });
  assert.match(noteText(half, 'Kısmi görüş'), /%20 azaldı/);
  const aa = battle([place('a', 0, { aa: 50 })], [place('b', 6, { pasif: 100 })], types, { seed: 1, terrain: { 'a|b': rec({ distanceKm: 6 }) } });
  assert.ok(noteHas(aa, 'hava savunması yerdeki hedefe'), 'yakin ucaksavar nedeni yazar');
  assert.equal(noteHas(aa, 'temas mesafesinin dışında'), false);
  const out = battle([place('a', 0, { aa: 50 })], [place('b', 16, { pasif: 100 })], types, { seed: 1, terrain: { 'a|b': rec({ distanceKm: 16 }) } });
  assert.ok(noteHas(out, 'temas mesafesinin dışında'));
});

test('kirilma duzeltmesi en az birim kalan satirdan baslar, hasar almamis satira dokunmaz; birligi kalmayan yan kazanmaz', () => {
  const kinds = ['tank', 'infantry', 'artillery', 'ifv', 'helicopter', 'warship', 'mortar'];
  const types = kinds.map((k) => card(k, k));
  let rng = 12345;
  const next = (n) => { rng = (Math.imul(rng, 1103515245) + 12345) >>> 0; return (rng >>> 16) % n; };
  const army = () => Object.fromEntries(Array.from({ length: 1 + next(3) }, () => [kinds[next(kinds.length)], 1 + next(6)]));
  for (let i = 0; i < 4000; i++) {
    const r = battle([place('a', 0, army())], [place('b', 1 + next(4), army())], types, { seed: i + 1, rounds: 1 + next(8) });
    for (const s of r.sides) {
      assert.ok(Number.isFinite(s.lossPct));
      if (s.broken) assert.ok(s.lossPct >= 60, `${i}: kirilan yan ${s.lossPct}`);
      for (const u of s.units) {
        for (const l of u.lines) {
          const needle = `${u.title} / ${l.name}: `;
          const logged = r.roundsLog.flatMap((x) => x.events).filter((e) => e.tr.startsWith(needle))
            .reduce((n, e) => n + Number(e.tr.slice(needle.length).split(' ')[0]), 0);
          assert.equal(logged, l.lost, `${i}: gunluk ve tablo`);
        }
      }
    }
    const lost = r.sides.find((s) => s.key === r.summary.winner);
    if (lost) assert.equal(lost.wiped, false, `${i}: kazananin birligi kalmali`);
  }
});

test('zirh puani kendi yaninin kaybini artirmaz', () => {
  const lossOf = (armor) => {
    const types = [card('ifv', 'ifv', { armor }), card('tank', 'tank'), card('inf', 'infantry')];
    return avg(50, (seed) => battle([place('a', 0, { ifv: 1000 })], [place('b', 2, { tank: 1000, inf: 3000 })], types, { seed }).sides[0].lossPct);
  };
  assert.ok(lossOf(100) <= lossOf(40) + 0.5);
});

test('gizli ucus notu bakan en iyi sensoru yazar, sonradan vurulsa da', () => {
  const types = [
    card('radar60', 'radar', { detection: 60, health: 0 }), card('sam50', 'sam', { detection: 50, health: 100 }), card('jet', 'fighter', { stealth: 100 }),
  ];
  for (let seed = 1; seed <= 6; seed++) {
    const r = battle([place('a', 0, { jet: 40 })], [place('b', 30, { radar60: 1, sam50: 60 })], types, { seed, rounds: 12 });
    assert.equal(lineOf(r, 'B', 'radar60').after, 0, 'radar yolda vuruldu');
    assert.ok(lineOf(r, 'B', 'sam50').after > 0, 'SAM ayakta: son turda bakan yalniz o');
    assert.match(noteText(r, 'Gizli uçuş'), /radar60 \(keşif 60\)/);
  }
});

test('sayi uc sinirda bozulmaz', () => {
  const types = [card('inf', 'infantry')];
  for (const count of [Infinity, -Infinity, NaN, 1e308, 1e12]) {
    const r = battle([place('a', 0, { inf: count })], [place('b', 1, { inf: 100 })], types, { seed: 1, rounds: 3 });
    const before = lineOf(r, 'A', 'inf').before;
    assert.ok(Number.isInteger(before) && before >= 0 && before <= MAX_UNIT_COUNT, `${count}: ${before}`);
    for (const s of r.sides) assert.ok(Number.isFinite(s.lossPct));
    assert.doesNotMatch(r.summary.text, /NaN|Infinity/);
  }
});

test('gecersiz konum ve kullanilamaz arazi kaydi mesafeyi 0 yapmaz', () => {
  const types = [card('inf', 'infantry')];
  const dead = { available: false, distanceKm: 0, losClear: true };
  const r = battle([place('a', 0, { inf: 1000 })], [place('b', 900, { inf: 1000 })], types, { seed: 1, terrain: { 'a|b': dead } });
  assert.equal(lostOf(r, 'A') + lostOf(r, 'B'), 0, '900 km uzak birlikler carpismaz');
  const lost = { ...place('b', 1, { inf: 1000 }), lat: NaN };
  const bad = battle([place('a', 0, { inf: 1000 })], [lost], types, { seed: 1, terrain: { 'a|b': { ...dead, distanceKm: null } } });
  assert.equal(lostOf(bad, 'A') + lostOf(bad, 'B'), 0, 'konumu bilinmeyen birlik temas sayilmaz');
});

test('tohum karistirilir: ardisik tohumlarin ureteci birbirine benzemez', () => {
  const bits = (v) => v.toString(2).replace(/0/g, '').length;
  let flips = 0;
  for (let seed = 1; seed <= 2000; seed++) flips += bits((mixSeed(seed) ^ mixSeed(seed + 1)) >>> 0);
  const mean = flips / 2000;
  assert.ok(mean > 15 && mean < 17, `ortalama degisen bit ${mean}`);
});

test('sirali tohumda taraf kayirmasi yok', () => {
  const types = [card('inf', 'infantry'), card('tank', 'tank'), card('arty', 'artillery')];
  const force = { inf: 1000, tank: 20, arty: 5 };
  let a = 0;
  let b = 0;
  for (let seed = 1; seed <= 10000; seed++) {
    const r = battle([place('a', 0, force)], [place('b', 0.5, force)], types, { seed, rounds: 12, postureA: 'defend' });
    if (r.summary.winner === 'A') a++;
    else if (r.summary.winner === 'B') b++;
  }
  assert.ok(a + b > 300, `${a} ${b}`);
  assert.ok(Math.abs(a - b) / Math.sqrt(a + b) < 3, `A ${a}, B ${b}`);
});

test('kirilan taraf kaybeder, kirilma esigi altinda kalan oranla karsilastirilir', () => {
  const r = fight({ infantry: 500 }, { infantry: 100 });
  assert.equal(r.summary.winner, 'A');
});

test('arazi verisi yoksa duz varsayar ve not duser', () => {
  const none = fight({ tank: 20 }, { infantry: 200 }, { terrain: null });
  assert.ok(lostOf(none, 'B') > 0);
  assert.ok(noteHas(none, 'Arazi verisi alınamadı'));
  const off = fight({ tank: 20 }, { infantry: 200 }, { terrain: { available: false, distanceKm: 3, losClear: true } });
  assert.ok(noteHas(off, 'Arazi verisi alınamadı'));
  const ok = fight({ tank: 20 }, { infantry: 200 });
  assert.ok(!noteHas(ok, 'Arazi verisi alınamadı'));
});

test('uzaklik arazi kaydi yoksa konumdan hesaplanir', () => {
  const near = haversineKm({ lat: 33, lng: 35 }, { lat: 33.02, lng: 35 });
  assert.ok(near > 2 && near < 2.5);
  const r = fight({ infantry: 100 }, { infantry: 100 }, { terrain: null });
  assert.ok(lostOf(r, 'B') > 0);
});

test('tur sayisi sinirlanir, tohumsuz girdi belirlenimci', () => {
  assert.equal(fight({ infantry: 10 }, { infantry: 10 }, { rounds: 99 }).rounds, 20);
  assert.equal(fight({ infantry: 10 }, { infantry: 10 }, { rounds: -3 }).rounds, 1);
  assert.equal(fight({ infantry: 10 }, { infantry: 10 }, { rounds: 0 }).rounds, 1);
  assert.equal(fight({ infantry: 10 }, { infantry: 10 }, { rounds: undefined }).rounds, 6);
  assert.equal(fight({ infantry: 10 }, { infantry: 10 }, { rounds: null }).rounds, 6);
  const a = fight({ infantry: 100 }, { infantry: 100 }, { seed: undefined });
  const b = fight({ infantry: 100 }, { infantry: 100 }, { seed: undefined });
  assert.deepEqual(a, b);
  const text = fight({ infantry: 100 }, { infantry: 100 }, { seed: 'abc' });
  assert.equal(text.seed, 'abc');
});

test('gunluk ve notlar sinirli kalir', () => {
  const sideUnits = (prefix, n, fac) => Array.from({ length: n }, (_, i) => ({
    itemId: `${prefix}${i}`, title: `${prefix}${i}`, factionId: fac, lat: 33 + i / 1000, lng: 35, lines: lines({ infantry: 100, tank: 5 }),
  }));
  const r = simulateBattle({
    sides: [{ key: 'A', posture: 'attack', units: sideUnits('a', 40, 'fa') }, { key: 'B', posture: 'defend', units: sideUnits('b', 40, 'fb') }],
    unitTypes: stock,
    seed: 9,
  });
  assert.ok(r.notes.length <= 40);
  for (const round of r.roundsLog) assert.ok(round.events.length <= 33);
});

test('ornek A/B ordusu makul sonuc verir', () => {
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
    const r = fight(armyA, armyB, {
      unitTypes: armyTypes,
      seed,
      terrain: flat({ distanceKm: 4, elevA: 300, elevB: 320, slopeDeg: 0.3, ruggedA: 0.2, ruggedB: 0.3 }),
    });
    assert.equal(r.summary.winner, 'A', `tohum ${seed}: ${r.summary.text}`);
    const inf = lineOf(r, 'A', 'inf');
    assert.ok(inf.lost > 20 && inf.after > 200, `piyade ${inf.after}`);
    const mil = lineOf(r, 'B', 'mil');
    assert.ok(mil.lost > 100 && mil.after > 200, `milis ${mil.after}`);
    assert.ok(lineOf(r, 'B', 't55').lost >= 8, 'ATGM ve tanklar T-55 kullanir');
    assert.ok(lineOf(r, 'A', 'leo').after >= 40, 'Leopard kitlesi ayakta kalir');
    assert.ok(lineOf(r, 'A', 'at').lost < 50);
    assert.ok(lineOf(r, 'A', 'mp').after > 0);
  }
});

test('ornek ordu kapali gorusle temasta da catisir: hedefleme gorunur', () => {
  for (const seed of [1, 2, 3, 4]) {
    const r = fight(armyA, armyB, { unitTypes: armyTypes, seed, terrain: flat({ distanceKm: 10.5, elevA: 62, elevB: 708, slopeDeg: 3.5, losClear: false, ruggedA: 0.5, ruggedB: 0.8 }) });
    assert.ok(lineOf(r, 'B', 'mil').lost > 50, `milis ${lineOf(r, 'B', 'mil').lost}`);
    assert.ok(lineOf(r, 'A', 'inf').lost > 10, `piyade ${lineOf(r, 'A', 'inf').lost}`);
    assert.ok(lineOf(r, 'B', 't55').lost > 0, 'Javelin T-55 vurur');
    assert.ok(lineOf(r, 'A', 'leo').lost <= 2, 'milis Leopard delmez, yalniz T-55 dokunabilir');
    assert.equal(r.summary.winner, 'A');
  }
});

test('ornek ordular yer degistirince sonuc ters doner: yon onyargisi yok', () => {
  const r = fight(armyB, armyA, { unitTypes: armyTypes, postureA: 'defend', postureB: 'attack', seed: 5 });
  assert.equal(r.summary.winner, 'B');
});
