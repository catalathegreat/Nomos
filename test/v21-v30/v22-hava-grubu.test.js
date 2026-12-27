// Nomos: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi. SPEC-v22: ucak gemisindeki hava grubunu Kriz Masasi
// secer (embarked: tur ve sayi), catisma ve uzaktan vurusta hangi hava araclarinin kalkacagini secer (sorties); secilen hava
// araclari kendi turleriyle saldirir, dusen ve batan gemiyle giden battle:apply ile kalici duser. Sema ve geri uyum, kapasite,
// sorti dogrulamasi, motor, sunucu, gizlilik, katalog uretici ve v21 ile notr esdegerlik. Kartlar ve sayilar oyun dengesidir,
// gercek silah verisi yoktur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { simulateBattle } from '../../shared/combat.js';
import { simulateBattle as v21Simulate } from '../fixtures/engine-2026-11-22/combat.js';
import { noDowned, fairInput, noCrew } from '../yardimcilar/savas-esdeger.js';
import { strikePlan, canStrikeWith } from '../../shared/strike.js';
import { normalizeForces, normalizeUnitType, normalizeItem, normalizeBattle } from '../../shared/schema.js';
import { UNIT_CATEGORIES, unitCategory, defaultScores } from '../../shared/units.js';
import {
  EMBARK_CATEGORIES, AIR_WING_MAX_DEFAULT, airWingMaxOf, wingCapacity, wingLoad, checkEmbarked, checkSorties, withSorties,
  defaultSorties, fitEmbarked, embarkedSummary, launchedOf, embarkedAfterOf,
} from '../../shared/airwing.js';
import { viewOfItem } from '../../shared/visibility.js';
import { lastSeenView } from '../../shared/lastseen.js';
import { uretKatalog } from '../../tools/uretim/katalog_uret.mjs';
import { applyOp, newSessionData, makeProfile, pruneWarRefs } from '../../server/ops.js';
import { sameForDelegates } from '../../server/ops-helpers.js';
import { captureState } from '../../server/realtime.js';
import { createHistory, captureHistory } from '../../server/undo.js';
import { scenarios } from '../yardimcilar/savas-senaryo.js';
import { v45Rules } from '../yardimcilar/eski-denge.js';

const KM = 111.19; // ekvatorda bir boylam derecesi
const card = (id, category, scores = {}, over = {}) => ({
  id, name: id, category, scores: { ...defaultScores(category), ...scores }, multiplier: 1, rangeKm: null, targets: null, ...over,
});
const unit = (itemId, km, lines, extra = {}) => ({ itemId, title: itemId, factionId: `f${itemId[0]}`, lat: 0, lng: km / KM, lines, ...extra });
const ship = (count, embarked, typeId = 'cv') => ({ typeId, count, ...(embarked ? { embarked } : {}) });
const rows = (spec) => Object.entries(spec).map(([typeId, count]) => ({ typeId, count }));
const unitOf = (r, itemId) => r.sides.flatMap((s) => s.units).find((u) => u.itemId === itemId);
const lineOf = (r, itemId, typeId) => unitOf(r, itemId).lines.find((l) => l.typeId === typeId);
const deckOf = (r, itemId = 'a0') => (r.carrier || []).find((x) => x.itemId === itemId);
const typeRow = (r, typeId, itemId = 'a0') => deckOf(r, itemId).embarked.find((e) => e.typeId === typeId);
const avg = (n, fn) => { let sum = 0; for (let i = 1; i <= n; i++) sum += fn(i); return sum / n; };

// F-35C sinifi (gizli, isabetli, guclu) ile Su-33 sinifi (gizliligi dusuk) farkli sonuc vermeli; helikopterin menzili kisa
const TYPES = [
  card('cv', 'carrier'), card('cvs', 'carrier', {}, { airWingMax: 10 }),
  card('f35', 'fighter', { damage: 80, accuracy: 80, stealth: 90, countermeasures: 70 }),
  card('su33', 'fighter', { damage: 45, accuracy: 40, stealth: 5, countermeasures: 30 }),
  card('heli', 'helicopter'), card('uav', 'drone'), card('bomb', 'bomber'), card('kam', 'loitering_munition'),
  card('tank', 'tank'), card('inf', 'infantry'), card('sam', 'sam'), card('aa', 'aa_gun'), card('radar', 'radar'),
  card('ms', 'missile_ship'), card('jet', 'fighter'),
  // Havaya onceligi tam olan helikopter: yine de savas ucagi gibi karsilama yapmaz (kategori kurali)
  card('heliaa', 'helicopter', {}, { targets: { infantry: 0.7, vehicle: 1, air: 1, sea: 0.2 } }),
];
const TARGET = rows({ tank: 20, inf: 200 });
const DEFENDED = rows({ tank: 20, inf: 200, sam: 6, aa: 4, radar: 1 });
const battle = (A, B, opts = {}) => simulateBattle({
  sides: [{ key: 'A', posture: 'attack', units: A }, { key: 'B', posture: opts.postureB || 'defend', units: B }],
  unitTypes: opts.types || TYPES, rounds: opts.rounds ?? 6, seed: opts.seed ?? 1,
});
const strike = (A, B, opts = {}) => simulateBattle({
  mode: 'strike', approach: opts.approach || 'standoff',
  sides: [{ key: 'A', posture: 'attack', units: A }, { key: 'B', posture: 'defend', units: B }],
  unitTypes: opts.types || TYPES, rounds: opts.rounds ?? 1, seed: opts.seed ?? 1,
});

// ---------------------------------------------------------------- sema ve geri uyum

test('sema: embarked yalniz dizi verilince yazilir; alan yoksa satir eskisiyle bayt bayt ayni, bos dizi korunur', () => {
  const old = [{ typeId: 'u_carrier1', count: 2 }, { typeId: 'u_tank0001', count: 5 }];
  assert.equal(JSON.stringify(normalizeForces(old)), JSON.stringify(old));
  assert.equal(JSON.stringify(normalizeForces([{ typeId: 'u_carrier1', count: 1, embarked: null }])), '[{"typeId":"u_carrier1","count":1}]');
  assert.deepEqual(normalizeForces([{ typeId: 'u_carrier1', count: 1, embarked: [] }]), [{ typeId: 'u_carrier1', count: 1, embarked: [] }]);
  const out = normalizeForces([{ typeId: 'u_carrier1', count: 1, embarked: [
    { typeId: 'u_fighter1', count: 12.7 }, { typeId: 'u_fighter1', count: 3 }, { typeId: 'BOZUK', count: 4 }, { typeId: 'u_heli0001', count: -2 }, 'x',
  ] }]);
  assert.deepEqual(out, [{ typeId: 'u_carrier1', count: 1, embarked: [{ typeId: 'u_fighter1', count: 15 }, { typeId: 'u_heli0001', count: 0 }] }]);
  // Ayni gemi turu iki satirda: sayilar ve hava gruplari toplanir
  assert.deepEqual(normalizeForces([
    { typeId: 'u_carrier1', count: 1, embarked: [{ typeId: 'u_fighter1', count: 10 }] },
    { typeId: 'u_carrier1', count: 1, embarked: [{ typeId: 'u_fighter1', count: 5 }, { typeId: 'u_heli0001', count: 2 }] },
  ]), [{ typeId: 'u_carrier1', count: 2, embarked: [{ typeId: 'u_fighter1', count: 15 }, { typeId: 'u_heli0001', count: 2 }] }]);
  const many = Array.from({ length: 20 }, (_, i) => ({ typeId: `u_type${String(i).padStart(4, '0')}`, count: 1 }));
  assert.equal(normalizeForces([{ typeId: 'u_carrier1', count: 1, embarked: many }])[0].embarked.length, 12);
  // Oge normalize edilirken de korunur
  const it = normalizeItem({ type: 'marker', geometry: { type: 'Point', coordinates: [1, 2] }, forces: [{ typeId: 'u_carrier1', count: 1, embarked: [{ typeId: 'u_fighter1', count: 4 }] }] });
  assert.deepEqual(it.forces[0].embarked, [{ typeId: 'u_fighter1', count: 4 }]);
});

test('sema: airWingMax yalniz ucak gemisi kartinda ve sayi verilince; eski kart bayt bayt ayni, sinir 0-200', () => {
  const plain = normalizeUnitType({ id: 'u_carrier1', name: 'C', category: 'carrier' });
  assert.equal('airWingMax' in plain, false);
  assert.equal(JSON.stringify(normalizeUnitType({ ...plain })), JSON.stringify(plain));
  assert.equal(normalizeUnitType({ name: 'C', category: 'carrier', airWingMax: 64.4 }).airWingMax, 64);
  assert.equal(normalizeUnitType({ name: 'C', category: 'carrier', airWingMax: 999 }).airWingMax, 200);
  assert.equal(normalizeUnitType({ name: 'C', category: 'carrier', airWingMax: -5 }).airWingMax, 0);
  for (const v of [null, '40', undefined, NaN, {}]) assert.equal('airWingMax' in normalizeUnitType({ name: 'C', category: 'carrier', airWingMax: v }), false);
  assert.equal('airWingMax' in normalizeUnitType({ name: 'T', category: 'tank', airWingMax: 40 }), false, 'gemi olmayan kart alani atar');
});

// ---------------------------------------------------------------- saf yardimcilar

test('yardimci: gemiye binen kategoriler, kapasite, yuk gostergesi, ozet, sorti varsayilani', () => {
  assert.deepEqual([...EMBARK_CATEGORIES], ['fighter', 'helicopter', 'drone']);
  assert.equal(airWingMaxOf(card('x', 'carrier')), AIR_WING_MAX_DEFAULT);
  assert.equal(airWingMaxOf(card('x', 'carrier', {}, { airWingMax: 0 })), 0);
  assert.equal(wingCapacity({ count: 2 }, card('x', 'carrier', {}, { airWingMax: 32 })), 64);
  assert.deepEqual(wingLoad({ count: 2, embarked: [{ typeId: 'f35', count: 40 }, { typeId: 'heli', count: 8 }] }, card('x', 'carrier', {}, { airWingMax: 32 })),
    { used: 48, max: 64, over: false });
  assert.deepEqual(wingLoad({ count: 1, embarked: [{ typeId: 'f35', count: 40 }] }, card('x', 'carrier', {}, { airWingMax: 32 })), { used: 40, max: 32, over: true });
  assert.deepEqual(embarkedSummary({ embarked: [{ typeId: 'f35', count: 4 }, { typeId: 'yok', count: 2 }] }, TYPES), [{ typeId: 'f35', name: 'f35', category: 'fighter', count: 4 }]);
  const item = { forces: [ship(1, [{ typeId: 'f35', count: 12 }, { typeId: 'heli', count: 4 }]), ship(1, null, 'cvs'), { typeId: 'tank', count: 3 }] };
  assert.deepEqual(defaultSorties(item, TYPES), { cv: { f35: 12, heli: 4 } });
  assert.equal(launchedOf({ count: 12 }), 12);
  assert.equal(launchedOf({ count: 12, sortie: 5 }), 5);
  assert.equal(launchedOf({ count: 12, sortie: 50 }), 12);
  assert.deepEqual(fitEmbarked([{ typeId: 'a', count: 30 }, { typeId: 'b', count: 12 }], 40), [{ typeId: 'a', count: 28 }, { typeId: 'b', count: 12 }]);
  assert.deepEqual(fitEmbarked([{ typeId: 'a', count: 3 }], 40), [{ typeId: 'a', count: 3 }]);
});

test('kapasite ve tur denetimi: yalniz ucak gemisi satiri; bombardiman ve kamikaze binemez; kapasite asilirsa iki dilli', () => {
  assert.equal(checkEmbarked([ship(2, [{ typeId: 'f35', count: 40 }, { typeId: 'heli', count: 8 }, { typeId: 'uav', count: 4 }])], TYPES), null);
  assert.equal(checkEmbarked([{ typeId: 'tank', count: 1 }, ship(1, null)], TYPES), null, 'alan yoksa denetim yok');
  assert.match(checkEmbarked([{ typeId: 'tank', count: 1, embarked: [] }], TYPES).tr, /yalnız uçak gemisi/);
  for (const bad of ['bomb', 'kam', 'tank']) {
    const e = checkEmbarked([ship(1, [{ typeId: bad, count: 1 }])], TYPES);
    assert.ok(e && /binemez/.test(e.tr) && /cannot embark/.test(e.en), bad);
  }
  assert.match(checkEmbarked([ship(1, [{ typeId: 'yok', count: 1 }])], TYPES).en, /Unit type not found/);
  const over = checkEmbarked([ship(1, [{ typeId: 'f35', count: 8 }, { typeId: 'heli', count: 3 }], 'cvs')], TYPES);
  assert.equal(over.tr, 'Hava grubu kapasiteyi aşıyor: 11/10. Gemi sayısını artırın ya da hava aracı çıkarın.');
  assert.equal(over.en, 'The air wing exceeds capacity: 11/10. Add ships or remove aircraft.');
  assert.equal(checkEmbarked([ship(2, [{ typeId: 'f35', count: 20 }], 'cvs')], TYPES), null, 'iki gemi iki kat tasir');
});

test('sorti secimi: gemide olandan fazlasi, olmayan tur ve catismada olmayan ikon reddedilir; withSorties yalniz azalani yazar', () => {
  const items = [{ id: 'i1', forces: [ship(1, [{ typeId: 'f35', count: 12 }, { typeId: 'heli', count: 4 }]), { typeId: 'tank', count: 2 }] }];
  assert.deepEqual(checkSorties(undefined, items, TYPES), { sorties: null });
  assert.deepEqual(checkSorties({}, items, TYPES), { sorties: null });
  assert.deepEqual(checkSorties({ i1: { cv: { f35: 6, heli: 4 } } }, items, TYPES), { sorties: { i1: { cv: { f35: 6, heli: 4 } } } });
  const err = (raw) => checkSorties(raw, items, TYPES).error;
  assert.match(err({ i1: { cv: { f35: 13 } } }).tr, /gemide 12 hava aracı var, 13 kalkamaz/);
  assert.match(err({ i1: { cv: { f35: 13 } } }).en, /The carrier has 12 of "f35", 13 cannot take off/);
  assert.match(err({ i1: { cv: { uav: 1 } } }).tr, /gemide yok/);
  assert.match(err({ i2: { cv: { f35: 1 } } }).tr, /çatışmada olmayan/);
  assert.match(err({ i1: { tank: { f35: 1 } } }).tr, /hava grubu olmayan/);
  for (const bad of [-1, 1.5, '3', null]) assert.ok(err({ i1: { cv: { f35: bad } } }), String(bad));
  assert.ok(err([]));
  const out = withSorties(items[0].forces, { cv: { f35: 6, heli: 4 } });
  assert.deepEqual(out[0].embarked, [{ typeId: 'f35', count: 12, sortie: 6 }, { typeId: 'heli', count: 4 }]);
  assert.equal(out[1], items[0].forces[1], 'hava grubu olmayan satir aynen');
});

// ---------------------------------------------------------------- motor

test('motor: hava grubu tanimliysa soyut hava grubu kurulmaz; hava araclari kendi turleriyle saldirir (F-35C ile Su-33 farkli)', () => {
  const run = (type, seed) => battle([unit('a0', 0, [ship(1, [{ typeId: type, count: 12 }])])], [unit('b0', 300, DEFENDED)], { seed });
  const r = run('f35', 1);
  const d = deckOf(r);
  assert.ok(d && d.embarked, 'gemi satiri tur tur');
  assert.deepEqual(d.embarked.map((e) => [e.typeId, e.aboard, e.launched]), [['f35', 12, 12]]);
  assert.equal(d.aircraft, 12, 'soyut hava grubu (6 + 0,12 x komuta) yok');
  assert.equal(r.carrier.length, 1);
  assert.ok(r.notes.some((n) => n.tr.startsWith('Uçak gemisi hava saldırısı: a0 / cv hava grubu (f35 12 kalktı) saldırdı;')
    && n.en.startsWith('Carrier air strike: a0 / cv air wing (f35 12 took off) attacked;')));
  assert.equal(unitOf(r, 'a0').lines.length, 1, 'hava araclari tabloya satir eklemez');
  const f35 = avg(8, (seed) => deckOf(run('f35', seed)).inflicted);
  const su33 = avg(8, (seed) => deckOf(run('su33', seed)).inflicted);
  const f35Lost = avg(8, (seed) => deckOf(run('f35', seed)).lost);
  const su33Lost = avg(8, (seed) => deckOf(run('su33', seed)).lost);
  assert.ok(f35 > su33 * 1.5, `F-35C ${f35} / Su-33 ${su33}`);
  assert.ok(su33Lost > f35Lost, `dusen Su-33 ${su33Lost} / F-35C ${f35Lost}`);
  // Sayi da ise yarar: 24 ucak 6 ucaktan cok vurur
  const many = avg(6, (seed) => deckOf(battle([unit('a0', 0, [ship(1, [{ typeId: 'su33', count: 24 }])])], [unit('b0', 300, TARGET)], { seed })).inflicted);
  const few = avg(6, (seed) => deckOf(battle([unit('a0', 0, [ship(1, [{ typeId: 'su33', count: 6 }])])], [unit('b0', 300, TARGET)], { seed })).inflicted);
  assert.ok(many > few * 2, `24 ucak ${many} / 6 ucak ${few}`);
});

test('motor: hava araci kendi menziliyle ucar; helikopter (80 km) 300 km uzaktaki hedefe gitmez, 50 km yakindakine gider', () => {
  const far = battle([unit('a0', 0, [ship(1, [{ typeId: 'heli', count: 8 }])])], [unit('b0', 300, TARGET)]);
  assert.equal(far.carrier, undefined, 'menzil disi: kalkan yok, satir yok');
  assert.equal(lineOf(far, 'b0', 'tank').lost + lineOf(far, 'b0', 'inf').lost, 0);
  assert.ok(far.notes.some((n) => /Menzil dışı kaldı: a0 \/ cv hava grubu: heli/.test(n.tr)));
  assert.deepEqual(lineOf(far, 'a0', 'cv').wingAfter, { heli: 8 });
  const near = battle([unit('a0', 0, [ship(1, [{ typeId: 'heli', count: 8 }])])], [unit('b0', 50, TARGET)]);
  assert.ok(typeRow(near, 'heli').launched === 8 && typeRow(near, 'heli').inflicted > 0);
});

test('motor: kalkmayan hava araci catismaya girmez; hepsi 0 ise gemi saldirmaz; bos hava grubu soyut grubu geri getirmez', () => {
  const B = [unit('b0', 300, DEFENDED)];
  const all = battle([unit('a0', 0, [ship(1, [{ typeId: 'f35', count: 12 }, { typeId: 'su33', count: 12 }])])], B);
  const half = battle([unit('a0', 0, [ship(1, [{ typeId: 'f35', count: 12, sortie: 0 }, { typeId: 'su33', count: 12 }])])], B);
  assert.deepEqual(typeRow(half, 'f35'), { typeId: 'f35', name: 'f35', category: 'fighter', aboard: 12, launched: 0, lost: 0, inflicted: 0 });
  assert.equal(typeRow(half, 'su33').launched, 12);
  assert.ok(deckOf(half).inflicted < deckOf(all).inflicted);
  assert.ok(half.notes.some((n) => n.tr.includes('(su33 12 kalktı)')));
  const part = battle([unit('a0', 0, [ship(1, [{ typeId: 'su33', count: 12, sortie: 5 }])])], B);
  assert.equal(typeRow(part, 'su33').launched, 5);
  assert.ok(typeRow(part, 'su33').lost <= 5, 'yalniz kalkan dusurulebilir');
  assert.equal(lineOf(part, 'a0', 'cv').wingAfter.su33, 12 - typeRow(part, 'su33').lost);
  const none = battle([unit('a0', 0, [ship(1, [{ typeId: 'su33', count: 12, sortie: 0 }])])], B);
  // Duzeltme U-4: gemide tutulan hava grubu tabloda kalkan 0 satiriyla gorunur
  assert.deepEqual(none.carrier.map((d) => [d.aircraft, d.embarked.map((e) => [e.typeId, e.aboard, e.launched])]), [[0, [['su33', 12, 0]]]]);
  assert.equal(lineOf(none, 'b0', 'tank').lost + lineOf(none, 'b0', 'inf').lost, 0);
  const empty = battle([unit('a0', 0, [ship(1, [])])], B);
  assert.equal(empty.carrier, undefined, 'embarked: [] soyut hava grubu kurmaz');
  assert.deepEqual(lineOf(empty, 'a0', 'cv').wingAfter, {});
  // Gecersiz tur (bombardiman) motorda yok sayilir
  const bad = battle([unit('a0', 0, [ship(1, [{ typeId: 'bomb', count: 6 }])])], B);
  assert.equal(bad.carrier, undefined);
});

test('motor: dusurulen hava araci tur tur; rapor satirinda after = gemideki - dusen; gunluk "hava aracı düştü"', () => {
  let seen = 0;
  for (let seed = 1; seed <= 8; seed++) {
    const r = battle([unit('a0', 0, [ship(1, [{ typeId: 'su33', count: 16 }, { typeId: 'uav', count: 6 }])])], [unit('b0', 120, DEFENDED)], { seed });
    const d = deckOf(r);
    const line = lineOf(r, 'a0', 'cv');
    for (const e of d.embarked) {
      assert.equal(line.wingAfter[e.typeId], e.aboard - e.lost - (e.withShip || 0));
      assert.ok(e.lost <= e.launched);
    }
    assert.equal(d.lost, d.embarked.reduce((n, e) => n + e.lost, 0));
    if (d.lost > 0) {
      seen += 1;
      const log = r.roundsLog.flatMap((x) => x.events);
      assert.ok(log.some((e) => /^a0 \/ cv hava grubu: (su33|uav): \d+ hava aracı düştü \(başlıca /.test(e.tr) && /aircraft lost \(mainly /.test(e.en)));
      assert.ok(r.notes.some((n) => /hava savunması ve karşılama \d+ hava aracını düşürdü \((su33|uav) \d+/.test(n.tr)));
    }
    // Hava araclarinin kaybi yanin kitlesinde yok: gemi saglam, yan yok edilmedi
    assert.equal(line.after, 1);
    assert.equal(r.sides[0].wiped, false);
  }
  assert.ok(seen >= 4, `dusurulen ${seen}`);
});

test('motor: batan gemi havadaki ve gemideki hava araclarini gemi kaybi oraninda goturur', () => {
  const types = [card('cvw', 'carrier', { health: 0, armor: 0 }), ...TYPES];
  let sunk = 0;
  for (let seed = 1; seed <= 8; seed++) {
    const r = battle([unit('a0', 0, [ship(1, [{ typeId: 'su33', count: 10 }, { typeId: 'heli', count: 6, sortie: 0 }], 'cvw')])],
      [unit('b0', 100, rows({ ms: 8 }))], { types, seed, postureB: 'attack' });
    const line = lineOf(r, 'a0', 'cvw');
    if (line.after !== 0) continue;
    sunk += 1;
    const heli = typeRow(r, 'heli');
    const su = typeRow(r, 'su33');
    assert.equal(heli.withShip, 6, 'kalkmayan helikopterler gemiyle gitti');
    assert.equal(heli.lost, 0);
    assert.equal(su.lost + su.withShip, 10, 'havadakiler inecek guverte bulamadi');
    assert.deepEqual(line.wingAfter, { su33: 0, heli: 0 });
    assert.ok(r.notes.some((n) => /hava aracı batan gemiyle birlikte gitti/.test(n.tr) && /went down with the sunken ship/.test(n.en)));
  }
  assert.ok(sunk >= 3, `batan ${sunk}`);
  // Iki gemiden biri batarsa yalniz yarisi gider
  const two = battle([unit('a0', 0, [ship(2, [{ typeId: 'heli', count: 10, sortie: 0 }], 'cvw')])], [unit('b0', 100, rows({ ms: 1, tank: 5 }))], { types, seed: 2, rounds: 1, postureB: 'attack' });
  const l2 = lineOf(two, 'a0', 'cvw');
  assert.equal(l2.after, 1, 'senaryo: iki gemiden biri batti');
  assert.equal(l2.wingAfter.heli, 5);
  assert.deepEqual([typeRow(two, 'heli').withShip, typeRow(two, 'heli').lost], [5, 0]);
});

test('motor: uzaktan vurus "Uçak gemisi hava saldırısı"; hedefteki geminin hava grubu kalkmaz; karsilayan gemide yalniz savas ucagi', () => {
  const r = strike([unit('a0', 0, [ship(1, [{ typeId: 'f35', count: 10 }, { typeId: 'heli', count: 4 }])])], [unit('b0', 300, TARGET)]);
  assert.equal(r.attack, 'carrier');
  assert.match(r.summary.text, /uçak gemisi hava saldırısı yaptı/);
  assert.equal(typeRow(r, 'f35').launched, 10);
  assert.equal(typeRow(r, 'heli').launched, 0, 'helikopter menzil disi');
  // Hedef gemi: hava grubu havalanmaz, gemi batarsa hava araclari gider
  let sunkTarget = 0;
  for (let seed = 1; seed <= 6; seed++) {
    const t = strike([unit('a0', 0, rows({ ms: 30 }))], [unit('b0', 100, [ship(1, [{ typeId: 'jet', count: 10 }])])], { rounds: 3, seed });
    const tl = lineOf(t, 'b0', 'cv');
    assert.ok(!deckOf(t, 'b0') || deckOf(t, 'b0').aircraft === 0, 'hedefin hava grubu kalkmaz');
    if (tl.after !== 0) { assert.equal(tl.wingAfter.jet, 10); continue; }
    sunkTarget += 1;
    assert.equal(tl.wingAfter.jet, 0);
    assert.deepEqual([typeRow(t, 'jet', 'b0').launched, typeRow(t, 'jet', 'b0').withShip], [0, 10]);
  }
  assert.ok(sunkTarget >= 1, `batan hedef ${sunkTarget}`);
  // Karsilayan gemi: savas ucaklari ucusu karsilar, helikopter ve IHA kalkmaz
  const cap = strike([unit('a0', 0, rows({ jet: 6 }))],
    [unit('b0', 300, TARGET), unit('c0', 150, [ship(1, [{ typeId: 'f35', count: 8 }, { typeId: 'heli', count: 6 }, { typeId: 'uav', count: 4 }])], { role: 'screen' })], { rounds: 3 });
  assert.ok(cap.notes.some((n) => n.tr.startsWith('Önleme: c0 / cv hava grubu: f35 uçakları karşılamaya çıktı.')));
  assert.ok(lineOf(cap, 'a0', 'jet').lost > 0, 'gemiden kalkan F-35 ucak dusurdu');
  const c = deckOf(cap, 'c0');
  assert.equal(c.role, 'screen');
  assert.deepEqual(c.embarked.map((e) => [e.typeId, e.launched]), [['f35', 8], ['heli', 0], ['uav', 0]]);
});

test('motor: kamikaze onlemesinde gemideki helikopter savas ucagi sayilmaz, savas ucagi sayilir', () => {
  // Gemi dalganin yolundan 50 km uzakta: helikopterin menzili (80 km) de yeterdi, savas ucagi olsaydi onlerdi
  const down = (wing) => (battle([unit('a0', 0, rows({ kam: 30 }))], [unit('b0', 40, rows({ tank: 20 })), { ...unit('b1', 40, [ship(1, wing)]), lat: 50 / KM }]).kamikaze || [])[0].downed;
  assert.ok(down([{ typeId: 'jet', count: 12 }]) > 0, 'gemiden kalkan savas ucagi karsilama mesafesinde onler');
  assert.equal(down([{ typeId: 'heli', count: 12 }]), 0, 'helikopter karsilamaz');
  assert.equal(down([{ typeId: 'heliaa', count: 12 }]), 0, 'havaya oncelikli helikopter de karsilamaz');
});

// ---------------------------------------------------------------- notr esdegerlik (v21 motoruyla bayt bayt)

test('notr: hava grubu tanimlanmamis ucak gemili ve gemisiz 400 senaryo v21 motoruyla bayt bayt ayni', () => {
  let carriers = 0;
  for (const raw of scenarios(400)) {
    const input = fairInput(raw, simulateBattle); // SPEC-v40 3
    if (input.unitTypes.some((u) => u.category === 'carrier')) carriers += 1;
    assert.equal(JSON.stringify(noDowned(simulateBattle(structuredClone(input)), input)), JSON.stringify(noDowned(v21Simulate(structuredClone(input)), input)));
  }
  assert.ok(carriers > 40, `ucak gemili senaryo ${carriers}`);
});

test('notr: ucak gemisi agirlikli 200 senaryo (savas ucagi, SAM, kamikaze ile) v21 motoruyla bayt bayt ayni', () => {
  const pick = ['carrier', 'fighter', 'sam', 'tank', 'loitering_munition', 'missile_ship', 'helicopter', 'drone'].map(unitCategory);
  for (const raw of scenarios(200, pick)) {
    const input = fairInput(raw, simulateBattle); // SPEC-v40 3
    assert.equal(JSON.stringify(noDowned(simulateBattle(structuredClone(input)), input)), JSON.stringify(noDowned(v21Simulate(structuredClone(input)), input)));
  }
});

test('notr: plan (strikePlan) hava grubu tanimsiz ikonlarda eskisiyle ayni; embarked yalniz varsa tasinir', () => {
  const types = TYPES.map((c) => ({ ...c, rangeKm: c.rangeKm ?? unitCategory(c.category).rangeKm }));
  const pt = (km, lat = 0) => ({ type: 'Point', coordinates: [km / KM, lat / KM] });
  const relations = { 'fa|fb': 'hostile' };
  const items = [
    { id: 'a', factionId: 'fa', geometry: pt(0), forces: [{ typeId: 'cv', count: 1 }, { typeId: 'radar', count: 1 }] },
    { id: 'b', factionId: 'fb', geometry: pt(300), forces: [{ typeId: 'tank', count: 5 }] },
    { id: 'c', factionId: 'fb', geometry: pt(150), forces: [{ typeId: 'cv', count: 1 }] },
  ];
  const plan = strikePlan({ items, unitTypes: types, relations, shooterIds: ['a'], targetId: 'b' });
  assert.deepEqual(plan.shooters[0].rows, [{ typeId: 'cv', count: 1 }, { typeId: 'radar', count: 1 }]);
  assert.deepEqual(plan.defenders.map((d) => [d.item.id, d.fighters, d.rows]), [['c', true, [{ typeId: 'cv', count: 1 }]]]);
  // Hava grubu tanimli: menzil kalkan hava araclarinin en uzunu, sorti secimi tasinir
  const emb = [{ ...items[0], forces: [ship(1, [{ typeId: 'heli', count: 6 }, { typeId: 'f35', count: 4 }])] }, items[1]];
  const p2 = strikePlan({ items: emb, unitTypes: types, relations, shooterIds: ['a'], targetId: 'b' });
  assert.deepEqual(p2.shooters[0].strikeRows, [ship(1, [{ typeId: 'heli', count: 6 }, { typeId: 'f35', count: 4 }])]);
  assert.equal(p2.shooters[0].reachKm, 500);
  const p3 = strikePlan({ items: emb, unitTypes: types, relations, shooterIds: ['a'], targetId: 'b', sorties: { a: { cv: { f35: 0 } } } });
  assert.equal(p3.shooters[0].outOfRange, true, 'yalniz helikopter kalkarsa 300 km menzil disi');
  assert.equal(canStrikeWith({ forces: [ship(1, [])] }, types), false, 'bos hava grubuyla vuramaz');
  assert.equal(canStrikeWith({ forces: [ship(1, null)] }, types), true);
  // Savunmada hava grubu tanimli gemi: savas ucagi yoksa karsilamaz, yalniz ucus ustunden gecerse yakin savunmasiyla onler
  const cover = (wing, lat = 30) => strikePlan({ items: [items[0], items[1], { ...items[2], geometry: pt(150, lat), forces: [ship(1, wing)] }], unitTypes: types, relations, shooterIds: ['a'], targetId: 'b' }).defenders;
  assert.deepEqual(cover([{ typeId: 'heli', count: 6 }]), []);
  assert.deepEqual(cover([{ typeId: 'heli', count: 6 }], 0).map((d) => [d.item.id, d.fighters]), [['c', false]]);
  assert.deepEqual(cover([{ typeId: 'f35', count: 6 }]).map((d) => [d.item.id, d.fighters]), [['c', true]]);
  assert.deepEqual(cover([{ typeId: 'f35', count: 6 }]).map((d) => d.rows), [[ship(1, [{ typeId: 'f35', count: 6 }])]]);
});

// ---------------------------------------------------------------- sunucu

const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
function setup() {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Hava grubu', admin });
  const run = (kind, payload = {}, ctx) => applyOp(s, admin, { kind, ...payload }, ctx);
  const open = run('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).data.layer;
  const fa = run('faction:create', { faction: { name: 'Mavi' } }).data.faction;
  const fb = run('faction:create', { faction: { name: 'Kızıl' } }).data.faction;
  run('faction:relation', { a: fa.id, b: fb.id, relation: 'hostile' });
  const mkType = (unitType) => run('unitType:create', { unitType }).data.unitType;
  const cv = mkType({ name: 'Görev Gemisi', category: 'carrier', airWingMax: 30 });
  const f35 = mkType({ name: 'F-35C', category: 'fighter', scores: { damage: 80, accuracy: 80, stealth: 90 } });
  const heli = mkType({ name: 'MH-60R', category: 'helicopter' });
  const su = mkType({ name: 'Su-33', category: 'fighter', scores: { stealth: 0, countermeasures: 0, maneuver: 10, health: 20 } });
  const bomb = mkType({ name: 'Bombacı', category: 'bomber' });
  const tank = mkType({ name: 'Tank', category: 'tank' });
  const sam = mkType({ name: 'SAM', category: 'sam' });
  const ms = mkType({ name: 'Füze gemisi', category: 'missile_ship', scores: { damage: 100, accuracy: 100 } });
  const mk = (extra, km) => run('item:create', { item: { type: 'marker', layerId: open.id, geometry: { type: 'Point', coordinates: [35 + km / 92.2, 33.9] }, ...extra } }).data.item;
  return { s, admin, run, open, fa, fb, cv, f35, su, heli, bomb, tank, sam, ms, mk };
}
const failsWith = (fn, tr, en) => assert.throws(fn, (e) => tr.test(e.message) && en.test(e.messageEn));

test('sunucu: hava grubu yazimi tur, kategori ve kapasiteyle denetlenir; airWingMax kartta guncellenir', () => {
  const { s, run, fa, cv, f35, heli, bomb, tank, mk } = setup();
  assert.equal(cv.airWingMax, 30);
  const it = mk({ title: 'Görev Grubu', factionId: fa.id, forces: [{ typeId: cv.id, count: 1, embarked: [{ typeId: f35.id, count: 20 }, { typeId: heli.id, count: 6 }] }] }, 0);
  assert.deepEqual(it.forces[0].embarked, [{ typeId: f35.id, count: 20 }, { typeId: heli.id, count: 6 }]);
  failsWith(() => run('item:update', { id: it.id, patch: { forces: [{ typeId: cv.id, count: 1, embarked: [{ typeId: f35.id, count: 31 }] }] } }),
    /kapasiteyi aşıyor: 31\/30/, /exceeds capacity: 31\/30/);
  failsWith(() => run('item:update', { id: it.id, patch: { forces: [{ typeId: cv.id, count: 1, embarked: [{ typeId: bomb.id, count: 1 }] }] } }), /binemez/, /cannot embark/);
  failsWith(() => run('item:update', { id: it.id, patch: { forces: [{ typeId: tank.id, count: 1, embarked: [] }] } }), /yalnız uçak gemisi/, /only be added to an aircraft carrier/);
  run('item:update', { id: it.id, patch: { forces: [{ typeId: cv.id, count: 2, embarked: [{ typeId: f35.id, count: 50 }] }] } });
  assert.deepEqual(s.items.find((x) => x.id === it.id).forces, [{ typeId: cv.id, count: 2, embarked: [{ typeId: f35.id, count: 50 }] }]);
  // Hava grubunu bilmeyen istemci ({ typeId, count }) hava grubunu silmez; embarked: null bilerek kaldirir
  run('item:update', { id: it.id, patch: { forces: [{ typeId: cv.id, count: 2 }, { typeId: tank.id, count: 3 }] } });
  assert.deepEqual(s.items.find((x) => x.id === it.id).forces, [{ typeId: cv.id, count: 2, embarked: [{ typeId: f35.id, count: 50 }] }, { typeId: tank.id, count: 3 }]);
  failsWith(() => run('item:update', { id: it.id, patch: { forces: [{ typeId: cv.id, count: 1 }] } }), /kapasiteyi aşıyor: 50\/30/, /50\/30/);
  run('item:update', { id: it.id, patch: { forces: [{ typeId: cv.id, count: 1, embarked: null }] } });
  assert.deepEqual(s.items.find((x) => x.id === it.id).forces, [{ typeId: cv.id, count: 1 }]);
  run('item:update', { id: it.id, patch: { forces: [{ typeId: cv.id, count: 2, embarked: [{ typeId: f35.id, count: 50 }] }] } });
  // Hava grubu disi alanin yamasi kapasiteye takilmaz; kart guncellenir, null alani kaldirir. Duzeltme M-2: kapasite
  // kullanimdaki hava grubunun altina inemez (50 / 2 gemi = 25)
  failsWith(() => run('unitType:update', { id: cv.id, patch: { airWingMax: 12 } }), /en az 25/, /at least 25/);
  run('unitType:update', { id: cv.id, patch: { airWingMax: 25 } });
  assert.equal(s.unitTypes.find((u) => u.id === cv.id).airWingMax, 25);
  run('item:update', { id: it.id, patch: { title: 'Yeni ad' } });
  run('unitType:update', { id: cv.id, patch: { airWingMax: null } });
  assert.equal('airWingMax' in s.unitTypes.find((u) => u.id === cv.id), false);
  // Hava grubundaki tur silinemez (once gemiden cikarilmali)
  failsWith(() => run('unitType:delete', { id: f35.id }), /1 öğede kullanılıyor/, /used in 1 item/);
});

test('sunucu: sorti secimi dogrulanir; kalkmayan katilmaz; dusen hava araci battle:apply ile kalici duser', () => {
  const { s, run, fa, fb, cv, su: f35, heli, tank, sam, mk } = setup();
  const shipIt = mk({ title: 'Görev Grubu', factionId: fa.id, forces: [{ typeId: cv.id, count: 1, embarked: [{ typeId: f35.id, count: 20 }, { typeId: heli.id, count: 6 }] }] }, 0);
  const armor = mk({ title: 'Zırhlı', factionId: fb.id, forces: [{ typeId: tank.id, count: 20 }, { typeId: sam.id, count: 6 }] }, 60);
  const ctx = () => ({ simulate: simulateBattle });
  failsWith(() => run('battle:simulate', { sideA: [shipIt.id], sideB: [armor.id], sorties: { [shipIt.id]: { [cv.id]: { [f35.id]: 21 } } } }, ctx()),
    /gemide 20 hava aracı var, 21 kalkamaz/, /The carrier has 20 of "Su-33", 21 cannot take off/);
  failsWith(() => run('battle:simulate', { sideA: [shipIt.id], sideB: [armor.id], sorties: { yok: {} } }, ctx()), /çatışmada olmayan/, /not in the battle/);
  // Dusurulen hava araci olan bir tohum (SAM'li hedef)
  let rep = null;
  for (let seed = 1; seed <= 20 && !rep; seed++) {
    const r = run('battle:simulate', { sideA: [shipIt.id], sideB: [armor.id], seed, sorties: { [shipIt.id]: { [cv.id]: { [f35.id]: 12, [heli.id]: 0 } } } }, ctx()).data.battle;
    if (r.carrier[0].embarked[0].lost > 0) rep = r;
  }
  assert.ok(rep, 'senaryo: hava savunmasi Su-33 dusurdu');
  const d = rep.carrier.find((x) => x.itemId === shipIt.id);
  assert.deepEqual(d.embarked.map((e) => [e.typeId, e.aboard, e.launched]), [[f35.id, 20, 12], [heli.id, 6, 0]]);
  assert.equal(d.embarked[1].lost, 0, 'kalkmayan helikopter kayip vermez');
  const lost = d.embarked[0].lost;
  assert.ok(lost > 0);
  run('battle:apply', { id: rep.id });
  const after = s.items.find((x) => x.id === shipIt.id);
  assert.deepEqual(after.forces, [{ typeId: cv.id, count: 1, embarked: [{ typeId: f35.id, count: 20 - lost }, { typeId: heli.id, count: 6 }] }]);
  assert.notEqual(after.status, 'damaged', 'hava araclarinin kaybi ikonun hasar durumuna girmez');
  // Bir rapor uygulanmadan hava grubu degistiyse rapor uygulanmaz
  const rep2 = run('battle:simulate', { sideA: [shipIt.id], sideB: [armor.id], seed: 4 }, ctx()).data.battle;
  run('item:update', { id: shipIt.id, patch: { forces: [{ typeId: cv.id, count: 1, embarked: [{ typeId: f35.id, count: 2 }] }] } });
  failsWith(() => run('battle:apply', { id: rep2.id }), /rapordan sonra değişti/, /changed after the report/);
});

test('sunucu: batan gemiyle hava grubu gider (apply: gemi ve hava grubu satiri kalkar ya da kalanla yazilir)', () => {
  const { s, run, fa, fb, f35, heli, ms, mk } = setup();
  const weak = run('unitType:create', { unitType: { name: 'Zayıf gemi', category: 'carrier', scores: { health: 0, armor: 0, speed: 0, countermeasures: 0 } } }).data.unitType;
  let checked = 0;
  for (let seed = 1; seed <= 6 && checked < 2; seed++) {
    const shipIt = mk({ title: `G${seed}`, factionId: fa.id, forces: [{ typeId: weak.id, count: 2, embarked: [{ typeId: f35.id, count: 20 }, { typeId: heli.id, count: 8 }] }] }, 0);
    const navy = mk({ title: `D${seed}`, factionId: fb.id, forces: [{ typeId: ms.id, count: 6 }] }, 80);
    const rep = run('battle:simulate', { sideA: [navy.id], sideB: [shipIt.id], seed, sorties: { [shipIt.id]: { [weak.id]: { [f35.id]: 0, [heli.id]: 0 } } } }, { simulate: simulateBattle }).data.battle;
    const line = rep.sides[1].units[0].lines[0];
    if (line.after >= 2) continue;
    checked += 1;
    run('battle:apply', { id: rep.id });
    const after = s.items.find((x) => x.id === shipIt.id);
    if (line.after === 0) assert.equal(after.forces, undefined);
    else assert.deepEqual(after.forces, [{ typeId: weak.id, count: 1, embarked: [{ typeId: f35.id, count: 10 }, { typeId: heli.id, count: 4 }] }]);
  }
  assert.ok(checked >= 1, 'senaryo: gemi batti');
});

test('sunucu: uzaktan vurus hava grubuyla; sorti plani degistirir, yanlis ikon reddedilir', () => {
  const { s, run, fa, fb, cv, f35, heli, tank, mk } = setup();
  const shipIt = mk({ title: 'Görev Grubu', factionId: fa.id, forces: [{ typeId: cv.id, count: 1, embarked: [{ typeId: f35.id, count: 10 }, { typeId: heli.id, count: 6 }] }] }, 0);
  const armor = mk({ title: 'Zırhlı', factionId: fb.id, forces: [{ typeId: tank.id, count: 10 }] }, 300);
  failsWith(() => run('battle:strike', { shooters: [shipIt.id], target: armor.id, sorties: { [shipIt.id]: { [cv.id]: { [f35.id]: 0 } } } }, { simulate: simulateBattle }),
    /menzil dışında/, /out of range/);
  failsWith(() => run('battle:strike', { shooters: [shipIt.id], target: armor.id, sorties: { [armor.id]: {} } }, { simulate: simulateBattle }), /çatışmada olmayan/, /not in the battle/);
  const rep = run('battle:strike', { shooters: [shipIt.id], target: armor.id, seed: 5, sorties: { [shipIt.id]: { [cv.id]: { [f35.id]: 6 } } } }, { simulate: simulateBattle }).data.battle;
  assert.equal(rep.attack, 'carrier');
  assert.equal(rep.carrier[0].embarked[0].launched, 6);
  run('battle:apply', { id: rep.id });
  assert.ok(s.items.find((x) => x.id === armor.id).forces[0].count < 10);
});

test('sunucu: hava grubu tanimsiz gemide motor girdisi ve rapor v21 ile ayni (embarked alani yok)', () => {
  const { s, run, fa, fb, cv, tank, mk } = setup();
  v45Rules(s); // v21 motoruyla karsilastirma eski kurallarla
  const shipIt = mk({ title: 'Görev Grubu', factionId: fa.id, forces: [{ typeId: cv.id, count: 1 }] }, 0);
  const armor = mk({ title: 'Zırhlı', factionId: fb.id, forces: [{ typeId: tank.id, count: 10 }] }, 300);
  let seen = null;
  const rep = run('battle:simulate', { sideA: [shipIt.id], sideB: [armor.id], seed: 9 }, { simulate: (input) => { seen = input; return v21Simulate(input); } }).data.battle;
  assert.deepEqual(seen.sides[0].units[0].lines, [{ typeId: cv.id, count: 1 }]);
  assert.equal(JSON.stringify(noCrew(simulateBattle(structuredClone(seen)))), JSON.stringify(v21Simulate(structuredClone(seen))));
  assert.equal('embarked' in rep.carrier[0], false);
  assert.equal('wingAfter' in rep.sides[0].units[0].lines[0], false);
});

// ---------------------------------------------------------------- gizlilik

test('gizlilik: ikonu goren delege gemiyi ve hava grubunu ad, tur, sayi olarak gorur; gizli listede hic; puan ve kapasite gitmez', () => {
  const { s, run, fa, cv, f35, heli, mk } = setup();
  const delegate = makeProfile({ username: 'del', displayName: 'Delege', role: 'delegate', passHash: FAKE_HASH });
  const it = mk({ title: 'Görev Grubu', factionId: fa.id, forces: [{ typeId: cv.id, count: 1, embarked: [{ typeId: f35.id, count: 20 }, { typeId: heli.id, count: 0 }] }] }, 0);
  const layer = s.layers[0];
  const view = viewOfItem(delegate, s.items.find((x) => x.id === it.id), layer, s.unitTypes, '');
  assert.deepEqual(view.forcesView, [{ name: 'Görev Gemisi', category: 'carrier', count: 1, embarked: [{ name: 'F-35C', category: 'fighter', count: 20 }] }]);
  const text = JSON.stringify(view);
  for (const leak of ['airWingMax', 'scores', 'sortie', f35.id, '"forces"']) assert.ok(!text.includes(leak), leak);
  run('item:update', { id: it.id, patch: { forcesHidden: true } });
  assert.equal(viewOfItem(delegate, s.items.find((x) => x.id === it.id), layer, s.unitTypes, '').forcesView, undefined);
  // Istihbaratla acilan taraf tahmini sayi gorur (hava grubu dahil)
  s.profiles.push(delegate);
  run('item:update', { id: it.id, patch: { intel: { profiles: [delegate.id] } } });
  const approx = viewOfItem(delegate, s.items.find((x) => x.id === it.id), layer, s.unitTypes, 'tuz').forcesView;
  assert.equal(approx[0].approx, true);
  assert.equal(approx[0].embarked[0].approx, true);
  assert.equal(approx[0].embarked[0].name, 'F-35C');
  // Son bilinen konum isareti hava grubu ozetini ayni temizlikle tasir
  const seen = lastSeenView(view, []);
  assert.deepEqual(seen.forcesView[0].embarked, [{ name: 'F-35C', category: 'fighter', count: 20 }]);
});

test('gizlilik: rapor ve hava grubu ayrintisi delegeye gitmez (rapor yalniz Kriz Masasi)', () => {
  const { s, run, fa, fb, cv, f35, tank, mk } = setup();
  const shipIt = mk({ title: 'Görev Grubu', factionId: fa.id, forces: [{ typeId: cv.id, count: 1, embarked: [{ typeId: f35.id, count: 10 }] }] }, 0);
  const armor = mk({ title: 'Zırhlı', factionId: fb.id, forces: [{ typeId: tank.id, count: 10 }] }, 200);
  run('battle:simulate', { sideA: [shipIt.id], sideB: [armor.id], seed: 2 }, { simulate: simulateBattle });
  const delegate = makeProfile({ username: 'del', displayName: 'Delege', role: 'delegate', passHash: FAKE_HASH });
  assert.throws(() => applyOp(s, delegate, { kind: 'battle:simulate', sideA: [shipIt.id], sideB: [armor.id] }, { simulate: simulateBattle }));
  assert.ok(s.battles.length === 1 && s.battles[0].carrier[0].embarked);
});

test('gizlilik: hava grubunun degismesi delegenin kopyasini degistirir (acik ve tahmini listede); olmayan tur ayiklanir', () => {
  const base = { id: 'i_aaaaaa', type: 'marker', forces: [{ typeId: 'u_carrier1', count: 1, embarked: [{ typeId: 'u_fighter1', count: 20 }] }] };
  const fewer = { ...base, forces: [{ typeId: 'u_carrier1', count: 1, embarked: [{ typeId: 'u_fighter1', count: 4 }] }] };
  assert.equal(sameForDelegates(base, fewer, 'tuz'), false, 'acik liste');
  const hidden = (x) => ({ ...x, forcesHidden: true, intel: { profiles: ['p_aaaaaa'] } });
  assert.equal(sameForDelegates(hidden(base), hidden(fewer), 'tuz'), false, 'tahmini liste');
  assert.equal(sameForDelegates({ ...base, forcesHidden: true }, { ...fewer, forcesHidden: true }, 'tuz'), true, 'gizli liste hic gitmez');
  // Sahipsiz tur (eski ya da elle bozulmus kayit) hava grubundan ayiklanir, gemi kalir
  const s = { items: [{ ...base, forces: [{ typeId: 'u_carrier1', count: 1, embarked: [{ typeId: 'u_fighter1', count: 20 }, { typeId: 'u_gone0001', count: 3 }] }] }],
    factions: [], unitTypes: [{ id: 'u_carrier1', category: 'carrier' }, { id: 'u_fighter1', category: 'fighter' }], profiles: [], groups: [], relations: {}, battles: [] };
  assert.equal(pruneWarRefs(s), 1);
  assert.deepEqual(s.items[0].forces, [{ typeId: 'u_carrier1', count: 1, embarked: [{ typeId: 'u_fighter1', count: 20 }] }]);
  assert.equal(pruneWarRefs(s), 0, 'temiz kayit dokunulmaz');
});

test('geri al: hava grubunda kullanilan turun eklenmesi geri alinmaz (inUse)', () => {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const admin2 = makeProfile({ username: 'masa2', displayName: 'İkinci Masa', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Geri al', admin });
  s.profiles.push(admin2);
  const history = createHistory();
  let clock = 1_000_000;
  const act = (kind, payload = {}, by = admin, tab = 'sekmeAnahtari_0000001', ctx = {}) => {
    clock += 5000;
    const before = captureHistory(s, captureState(s));
    const res = applyOp(s, by, { kind, ...payload }, ctx);
    history.record(s, { profile: by, tab, op: { kind, ...payload }, res, before, now: clock });
    return res;
  };
  const open = act('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).data.layer;
  const cv = act('unitType:create', { unitType: { name: 'Gemi', category: 'carrier' } }, admin2, 'sekmeAnahtari_0000002').data.unitType;
  const jetType = act('unitType:create', { unitType: { name: 'Jet', category: 'fighter' } }).data.unitType;
  // Ikinci masa jeti gemiye bindirir; jetin eklenmesini geri almak hava grubunu sahipsiz birakirdi
  act('item:create', { item: { type: 'marker', layerId: open.id, geometry: { type: 'Point', coordinates: [35, 34] },
    forces: [{ typeId: cv.id, count: 1, embarked: [{ typeId: jetType.id, count: 4 }] }] } }, admin2, 'sekmeAnahtari_0000002');
  const tab = 'sekmeAnahtari_0000001';
  const u = act('history:undo', {}, admin, tab, { history: history.forTab(s, admin, tab) });
  assert.equal(u.data.history.applied, 0);
  assert.equal(u.data.history.skipped[0].why, 'inUse');
  assert.ok(s.unitTypes.some((x) => x.id === jetType.id));
});

// ---------------------------------------------------------------- katalog uretici

const ULKELER = new Map([['USA', { name: 'ABD', nameEn: 'United States' }]]);
const kayit = (ek = {}) => {
  const r = {
    id: 'cv-a', name: 'Gemi', nameEn: 'Ship', category: 'carrier', bloc: 'west', origin: 'US', serviceFrom: 1990, serviceTo: null,
    scores: defaultScores('carrier'), multiplier: 1, rangeKm: 600, desc: '', descEn: '', rank: 1, klasman: 'B', ...ek,
  };
  return { ...r, value: 50 };
};
const jet = (id, category = 'fighter') => ({ ...kayit({ id, category, scores: defaultScores(category), rangeKm: unitCategory(category).rangeKm }), value: 50 });

test('katalog uretici: airWingMax ve suggestedWing varsa tasinir ve dogrulanir; yoksa kayit eskisiyle ayni', () => {
  const k = uretKatalog({ categories: { carrier: [kayit({ airWingMax: 64, suggestedWing: [{ catalogId: 'j-a', count: 40 }, { catalogId: 'h-a', count: 8 }] }), kayit({ id: 'cv-b', rank: 2 })],
    fighter: [jet('j-a')], helicopter: [jet('h-a', 'helicopter')], bomber: [jet('b-a', 'bomber')] } }, { ulkeler: ULKELER });
  const a = k.records.find((r) => r.id === 'cv-a');
  assert.equal(a.airWingMax, 64);
  assert.deepEqual(a.suggestedWing, [{ catalogId: 'j-a', count: 40 }, { catalogId: 'h-a', count: 8 }]);
  assert.deepEqual(Object.keys(a).slice(-2), ['airWingMax', 'suggestedWing']);
  const b = k.records.find((r) => r.id === 'cv-b');
  assert.equal('airWingMax' in b || 'suggestedWing' in b, false);
  const bad = (rec, re) => assert.throws(() => uretKatalog({ categories: { carrier: [rec], fighter: [jet('j-a')], bomber: [jet('b-a', 'bomber')] } }, { ulkeler: ULKELER }), re);
  bad(kayit({ airWingMax: 300 }), /airWingMax/);
  bad(kayit({ airWingMax: 12.5 }), /airWingMax/);
  bad(kayit({ suggestedWing: [{ catalogId: 'yok', count: 4 }] }), /yok katalogda yok/);
  bad(kayit({ suggestedWing: [{ catalogId: 'b-a', count: 4 }] }), /b-a: bomber/);
  bad(kayit({ airWingMax: 10, suggestedWing: [{ catalogId: 'j-a', count: 11 }] }), /11 > airWingMax 10/);
  bad(kayit({ suggestedWing: [{ catalogId: 'j-a', count: 1 }, { catalogId: 'j-a', count: 2 }] }), /suggestedWing/);
  assert.throws(() => uretKatalog({ categories: { fighter: [{ ...jet('j-a'), airWingMax: 10 }] } }, { ulkeler: ULKELER }), /airWingMax/);
});

// ---------------------------------------------------------------- rapor yardimcisi

test('rapor yardimcisi: embarkedAfterOf yalniz alani tasiyan satiri okur; eski rapor bos', () => {
  assert.equal(embarkedAfterOf({ sides: [{ units: [{ itemId: 'i', lines: [{ typeId: 'cv', after: 1 }] }] }] }).size, 0);
  const m = embarkedAfterOf({ sides: [{ units: [{ itemId: 'i', lines: [{ typeId: 'cv', wingAfter: { f: 7.4, h: 'x' } }] }] }] });
  assert.deepEqual([...m.get('i').get('cv')], [['f', 7]]);
  // Saklanan (normalize edilmis) raporda alan bozulmadan kalir: satirin altindaki nesne listesi derinlik sinirina takilirdi
  const stored = normalizeBattle({ sides: [{ units: [{ itemId: 'i', lines: [{ typeId: 'cv', wingAfter: { f: 7 } }] }] }, { units: [] }] });
  assert.deepEqual(stored.sides[0].units[0].lines[0].wingAfter, { f: 7 });
});
