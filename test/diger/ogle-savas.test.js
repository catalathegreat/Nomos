// SPEC-v8 8 (ogle turu, docs/build/ogle-savas.md): taarruzda tahkimat (fortOnAttack), birlesik silahlar (combinedArms), ikmal
// birligi (kategori logistics, denge supplyRange) ve onarim suresi (repairDays, repairs[].readyOn). Kurgusal Model BM kriz
// oyunu: kartlar ve sayilar oyun dengesidir, gercek silah verisi yoktur. Her madde icin notr esdegerlik ve etkin kip.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import {
  simulateBattle, DEFAULT_BALANCE, normalizeBalance as engineBalance, armsClassOf, combinedArmsFactor, supplySaving,
  COMBINED_KM, AMMO_USE,
} from '../../shared/combat.js';
import { BALANCE_LIMITS as ENGINE_LIMITS } from '../../shared/strike.js';
import {
  BALANCE_DEFAULTS, NEW_SESSION_BALANCE, BALANCE_LIMITS, BALANCE_OPTIONAL, normalizeBalance, storedBalance, normalizeRepairs, normalizeWarExtras,
  addGameDays, normalizeForces, LIMITS,
} from '../../shared/schema.js';
import { UNIT_CATEGORIES, UNIT_ATTRS, unitCategory, defaultScores, combatValue } from '../../shared/units.js';
import { applyOp, newSessionData, makeProfile } from '../../server/ops.js';
import { buildFullState } from '../../server/realtime.js';
import { sessionFromProject, PROJECT_FORMAT, PROJECT_VERSION } from '../../server/routes.js';
import { filterStateFor } from '../../shared/visibility.js';
import { scenarios } from '../yardimcilar/savas-senaryo.js';
import { v45Rules } from '../yardimcilar/eski-denge.js';

const ROOT = new URL('../../', import.meta.url);
const src = (rel) => readFileSync(new URL(rel, ROOT), 'utf8').replace(/\r\n/g, '\n');

// ---------------------------------------------------------------- motor yardimcilari

const KM = 111.19; // ekvatorda bir boylam derecesi
const card = (id, category, scores = {}, over = {}) => ({
  id, name: id, category, scores: { ...defaultScores(category), ...scores }, multiplier: 1, rangeKm: null, targets: null, ...over,
});
const lines = (spec) => Object.entries(spec).map(([typeId, count]) => ({ typeId, count }));
const unit = (itemId, km, spec, extra = {}) => ({
  itemId, title: itemId, factionId: `f${itemId[0]}`, lat: 0, lng: km / KM, lines: lines(spec), ...extra,
});
const unitOf = (r, itemId) => r.sides.flatMap((s) => s.units).find((u) => u.itemId === itemId);
const lineOf = (r, itemId, typeId) => unitOf(r, itemId).lines.find((l) => l.typeId === typeId);
const battle = (A, B, types, opts = {}) => simulateBattle({
  sides: [{ key: 'A', posture: opts.postureA || 'attack', units: A }, { key: 'B', posture: opts.postureB || 'defend', units: B }],
  unitTypes: types, rounds: opts.rounds ?? 1, seed: opts.seed ?? 1, balance: opts.balance || {}, ...opts.extra,
});
const avg = (n, fn) => { let sum = 0; for (let i = 1; i <= n; i++) sum += fn(i); return sum / n; };
const near = (actual, expected, tol, msg) => assert.ok(Math.abs(actual - expected) <= tol, `${msg}: ${actual} ~ ${expected}`);
const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const pt = (lng = 35.5, lat = 33.9) => ({ type: 'Point', coordinates: [lng, lat] });
const NEW_KEYS = { fortOnAttack: 1, combinedArms: 0, supplyRange: 0, repairDays: 0 };

// ---------------------------------------------------------------- denge tablosu ve kayit

test('denge: dort yeni anahtar motor ve semada ayni varsayilan, sinir ve tam sayi kurali', () => {
  for (const [k, v] of Object.entries(NEW_KEYS)) {
    assert.equal(DEFAULT_BALANCE[k], v, k);
    assert.equal(BALANCE_DEFAULTS[k], v, k);
    assert.deepEqual(ENGINE_LIMITS[k], BALANCE_LIMITS[k], k);
    assert.ok(BALANCE_OPTIONAL.includes(k), `${k} varsayilanda dosyaya yazilmaz`);
  }
  assert.deepEqual(BALANCE_LIMITS.fortOnAttack, [0, 1]);
  assert.deepEqual(BALANCE_LIMITS.combinedArms, [0, 1]);
  assert.deepEqual(BALANCE_LIMITS.supplyRange, [0, 1]);
  assert.deepEqual(BALANCE_LIMITS.repairDays, [0, 365]);
  const b = normalizeBalance({ fortOnAttack: 0.333, combinedArms: 7, supplyRange: 0.6, repairDays: 2.4 });
  assert.deepEqual([b.fortOnAttack, b.combinedArms, b.supplyRange, b.repairDays], [0.33, 1, 1, 2]);
  const e = engineBalance({ supplyRange: 0.4, repairDays: -3, fortOnAttack: 'x' });
  assert.deepEqual([e.supplyRange, e.repairDays, e.fortOnAttack], [0, 0, 1]);
  for (const v of [null, '', 'x', [], {}]) {
    const n = normalizeBalance({ fortOnAttack: v, combinedArms: v, supplyRange: v, repairDays: v });
    assert.deepEqual([n.fortOnAttack, n.combinedArms, n.supplyRange, n.repairDays], [1, 0, 0, 0], JSON.stringify(v));
  }
});

test('denge kaydi: varsayilandaki yeni anahtar oturum dosyasina yazilmaz; eski dosya varsayilan okur', () => {
  const stored = storedBalance({});
  for (const k of Object.keys(NEW_KEYS)) assert.equal(k in stored, false, k);
  const s2 = storedBalance({ combinedArms: 0.5, repairDays: 3 });
  assert.equal(s2.combinedArms, 0.5);
  assert.equal(s2.repairDays, 3);
  assert.equal('fortOnAttack' in s2, false);
  // SPEC-v8 oncesi dosyanin dengesi (yeni anahtarlar yok)
  const old = { lossRate: 1, airDefense: 1, standoffKm: 40, seadKm: 70, interceptKm: 200, trench: 0.25, network: 0.4, civilian: 1, ammoUse: 1 };
  assert.deepEqual(normalizeBalance(old), { ...BALANCE_DEFAULTS });
  // Sunucu: denge yamasi varsayilana donunce anahtar dosyadan silinir
  const { s, run } = setup();
  run('session:balance', { patch: { fortOnAttack: 0.5 } });
  assert.equal(s.balance.fortOnAttack, 0.5);
  run('session:balance', { patch: { fortOnAttack: 1 } });
  assert.equal('fortOnAttack' in s.balance, false);
  run('session:balance', { patch: { supplyRange: 1, repairDays: 4, combinedArms: 0.25 } });
  run('session:balance', { reset: true });
  // SPEC-v46 O10: "Varsayılana dön" yeni komitenin degerlerini verir
  for (const k of Object.keys(NEW_KEYS)) assert.equal(s.balance[k] ?? BALANCE_DEFAULTS[k], NEW_SESSION_BALANCE[k], k);
});

// ---------------------------------------------------------------- notr esdegerlik

test('notr: yeni anahtarlar varsayilan degerinde verilince rapor anahtarsiz raporun BIREBIR aynisi', () => {
  const list = scenarios(200);
  for (const input of list) {
    const base = structuredClone(input);
    base.balance = { ...DEFAULT_BALANCE };
    for (const k of Object.keys(NEW_KEYS)) delete base.balance[k];
    const explicit = structuredClone(input);
    explicit.balance = { ...DEFAULT_BALANCE, ...NEW_KEYS };
    assert.deepEqual(simulateBattle(explicit), simulateBattle(base));
  }
});

test('notr: ikmal birligi olmayan catismada denge ne olursa olsun cephane harcamasi bugunku gibi', () => {
  const types = [card('art', 'artillery'), card('inf', 'infantry')];
  const r = battle([unit('a0', 0, { art: 10 })], [unit('b0', 10, { inf: 500 })], types, { rounds: 3, postureA: 'defend' });
  assert.equal(unitOf(r, 'a0').ammoAfter, 100 - 3 * AMMO_USE.indirect);
  assert.equal(r.notes.some((n) => n.tr.startsWith('Lojistik: ')), false);
});

// ---------------------------------------------------------------- 1. taarruzda tahkimat

const caused = (fortOnAttack, postureA = 'attack', fortA = 'trench', seeds = 12) => avg(seeds, (seed) => {
  const r = battle([unit('a0', 0, { inf: 20000 }, { fort: fortA })], [unit('b0', 0.5, { inf: 20000 })], [card('inf', 'infantry')],
    { seed, postureA, balance: { fortOnAttack } });
  return lineOf(r, 'a0', 'inf').lost;
});

test('taarruzda tahkimat: taarruzdaki yanin siper payi fortCut x fortOnAttack; savunan yan etkilenmez', () => {
  const full = caused(1);
  const none = caused(1, 'attack', '');
  const half = caused(0.5);
  const zero = caused(0);
  near(full / none, 0.75, 0.01, 'tam siper (bugunku)');
  near(half / none, 0.875, 0.01, 'yari pay');
  near(zero / none, 1, 0.005, 'pay 0: siper yokmus gibi');
  // Savunmadaki yan icin ayar islemez
  assert.equal(caused(0, 'defend'), caused(1, 'defend'));
});

test('taarruzda tahkimat: not taarruzu soyler; pay 0 iken tahkimat notu yazilmaz; varsayilanda metin bugunku', () => {
  const run = (fortOnAttack) => battle([unit('a0', 0, { inf: 2000 }, { fort: 'network' })], [unit('b0', 0.5, { inf: 2000 })],
    [card('inf', 'infantry')], { balance: { fortOnAttack } });
  const half = run(0.5).notes.find((n) => n.tr.startsWith('Tahkimat: a0'));
  assert.equal(half.tr, 'Tahkimat: a0 savunma ağında ama taarruzda, gelen ateş yalnız %20 azaldı.');
  assert.equal(half.en, 'Fortification: a0 holds a defensive network but is attacking, incoming fire reduced by only 20%.');
  assert.equal(run(1).notes.find((n) => n.tr.startsWith('Tahkimat: a0')).tr, 'Tahkimat: a0 savunma ağında, gelen ateş %40 azaldı.');
  assert.equal(run(0).notes.some((n) => n.tr.startsWith('Tahkimat: a0')), false);
});

// ---------------------------------------------------------------- 2. birlesik silahlar

test('birlesik silahlar: sinif tanimi ve carpan formulu', () => {
  const cls = (k) => armsClassOf(unitCategory(k));
  assert.deepEqual(['infantry', 'militia', 'special_forces', 'machine_gun', 'atgm'].map(cls), Array(5).fill('infantry'));
  assert.deepEqual(['tank', 'ifv'].map(cls), ['armor', 'armor']);
  assert.deepEqual(['artillery', 'mortar', 'rocket_artillery'].map(cls), Array(3).fill('indirect'));
  assert.deepEqual(['fighter', 'bomber', 'helicopter', 'drone'].map(cls), Array(4).fill('air'));
  for (const k of ['manpads', 'aa_gun', 'sam', 'radar', 'warship', 'missile_ship', 'submarine', 'hq', 'logistics']) assert.equal(cls(k), null, k);
  assert.equal(combinedArmsFactor(1, 4), 1.15);
  assert.equal(combinedArmsFactor(0.5, 3), 1.05);
  assert.equal(combinedArmsFactor(1, 1), 1);
  assert.equal(COMBINED_KM, 15);
});

// A: piyade ikonu (ates eden) + yakinda tank ve topcu ikonlari (ates etmesin diye hedefsiz kart). B: buyuk piyade kitlesi
const armsTypes = [
  card('inf', 'infantry'),
  card('tank', 'tank', {}, { targets: { infantry: 0, vehicle: 0, air: 0, sea: 0 } }),
  card('art', 'artillery', {}, { targets: { infantry: 0, vehicle: 0, air: 0, sea: 0 } }),
  card('binf', 'infantry'),
];
const armsLoss = (combinedArms, friendKm = 5) => avg(10, (seed) => {
  const r = battle([unit('a0', 0, { inf: 2000 }), unit('a1', -friendKm, { tank: 20 }), unit('a2', -friendKm, { art: 10 })],
    [unit('b0', 0.5, { binf: 400000 })], armsTypes, { seed, postureA: 'defend', balance: { combinedArms } });
  return lineOf(r, 'b0', 'binf').lost;
});

test('birlesik silahlar: 15 km icinde uc sinif ates x (1 + c x 0,05 x 2); uzaktaki dost sayilmaz; 0 iken kapali', () => {
  const off = armsLoss(0);
  near(armsLoss(1) / off, 1.1, 0.01, 'uc sinif, tam etki');
  near(armsLoss(0.5) / off, 1.05, 0.01, 'uc sinif, yari etki');
  near(armsLoss(1, 20) / armsLoss(0, 20), 1, 0.003, '20 km uzaktaki dost sinif katmaz');
  const r = battle([unit('a0', 0, { inf: 2000 }), unit('a1', -5, { tank: 20 }), unit('a2', -5, { art: 10 })], [unit('b0', 0.5, { binf: 400000 })],
    armsTypes, { postureA: 'defend', balance: { combinedArms: 1 } });
  const note = r.notes.find((n) => n.tr.startsWith('Birleşik silahlar: '));
  assert.equal(note.tr, 'Birleşik silahlar: a0, a1, a2 tarafında 1 ikon 15 km içindeki farklı sınıflarla ateşini artırdı (en çok +%10).');
  assert.equal(note.en, 'Combined arms: 1 icon of a0, a1, a2 fired harder alongside other arms within 15 km (up to +10%).');
  const off0 = battle([unit('a0', 0, { inf: 2000 }), unit('a1', -5, { tank: 20 }), unit('a2', -5, { art: 10 })], [unit('b0', 0.5, { binf: 400000 })],
    armsTypes, { postureA: 'defend', balance: { combinedArms: 0 } });
  assert.equal(off0.notes.some((n) => n.tr.startsWith('Birleşik silahlar')), false);
});

test('birlesik silahlar: piyadesi yaninda olan zirhliya gelen ATGM atesi x (1 - c x 0,15); piyadesiz zirhli korunmaz', () => {
  const types = [card('atgm', 'atgm'), card('tank', 'tank', {}, { targets: { infantry: 0, vehicle: 0, air: 0, sea: 0 } }),
    card('inf', 'infantry', {}, { targets: { infantry: 0, vehicle: 0, air: 0, sea: 0 } })];
  const tankLoss = (combinedArms, withInf) => avg(30, (seed) => {
    const r = battle([unit('a0', 0, { atgm: 1000 })], [unit('b0', 2, withInf ? { tank: 4000, inf: 10 } : { tank: 4000 })], types,
      { seed, postureA: 'defend', balance: { combinedArms } });
    return lineOf(r, 'b0', 'tank').lost;
  });
  const off = tankLoss(0, true);
  assert.ok(off > 40, `ATGM tanki vuruyor: ${off}`);
  near(tankLoss(1, true) / off, 0.85, 0.02, 'piyade kalkani');
  near(tankLoss(1, false) / tankLoss(0, false), 1, 0.003, 'piyadesiz zirhli');
  const r = battle([unit('a0', 0, { atgm: 1000 })], [unit('b0', 2, { tank: 4000, inf: 10 })], types, { postureA: 'defend', balance: { combinedArms: 1 } });
  const note = r.notes.find((n) => n.tr.includes('tanksavar'));
  assert.equal(note.tr, 'Birleşik silahlar: b0 piyadesinin korumasıyla tanksavar füzesi ateşinden %15 daha az etkilendi.');
  assert.equal(note.en, "Combined arms: b0's infantry screen cut anti-tank missile fire by 15%.");
});

test('birlesik silahlar: uzaktan vurusta islemez', () => {
  const types = [card('jet', 'fighter', {}, { rangeKm: 300 }), card('tank', 'tank'), card('inf', 'infantry')];
  const run = (combinedArms) => simulateBattle({
    mode: 'strike', approach: 'close', rounds: 2, seed: 4, unitTypes: types, balance: { combinedArms },
    sides: [{ key: 'A', units: [unit('a0', 0, { jet: 10 })] }, { key: 'B', posture: 'defend', units: [unit('b0', 50, { tank: 30, inf: 200 })] }],
  });
  assert.deepEqual(run(1), run(0));
});

// ---------------------------------------------------------------- 3. ikmal birligi

test('ikmal birligi: kategori listenin sonunda, ates etmez, kapasite puani savas degerine girer', () => {
  // SPEC-v9 1.3: elektronik harp ikmal birliginin arkasina eklendi
  // SPEC-v21: ardindan yalniz sonradan eklenen kategoriler (kamikaze IHA, ucak gemisi)
  const keys = UNIT_CATEGORIES.map((c) => c.key).filter((k) => !['loitering_munition', 'carrier'].includes(k));
  assert.deepEqual(keys.slice(-2), ['logistics', 'ew']);
  const cat = unitCategory('logistics');
  assert.equal(cat.label, 'İkmal / lojistik birliği');
  assert.equal(cat.labelEn, 'Logistics unit');
  assert.deepEqual([cat.group, cat.targetClass, cat.fire, cat.rangeKm], ['land', 'vehicle', 'support', 30]);
  assert.deepEqual(cat.attrs, ['health', 'concealment', 'capacity']);
  assert.ok(Object.values(cat.targets).every((v) => v === 0));
  assert.deepEqual(UNIT_ATTRS.capacity, { label: 'Kapasite', labelEn: 'Capacity' });
  assert.ok(combatValue(card('l', 'logistics', { capacity: 100 })) > combatValue(card('l', 'logistics', { capacity: 0 })));
  assert.equal(supplySaving(100), 0.5);
  assert.equal(supplySaving(50), 0.75);
  assert.equal(supplySaving(0), 1);
  // Ates etmez ama hedef olur
  const types = [card('log', 'logistics'), card('inf', 'infantry')];
  const r = battle([unit('a0', 0, { log: 50 })], [unit('b0', 0.5, { inf: 3000 })], types, { rounds: 3 });
  assert.equal(r.replay.rounds.some((x) => x.shots.some((s) => s.from === 'a0')), false);
  assert.ok(lineOf(r, 'a0', 'log').lost > 0, 'ikmal kolu vurulur');
});

const supplyTypes = (capacity, over = {}) => [card('art', 'artillery'), card('inf', 'infantry'), card('log', 'logistics', { capacity }, over)];
const supplyRun = (capacity, logKm, logSide = 'A', over = {}) => {
  const logUnit = logSide === 'A' ? [unit('a9', logKm, { log: 5 })] : [];
  const foeLog = logSide === 'B' ? [unit('b9', logKm, { log: 5 })] : [];
  return battle([unit('a0', 0, { art: 10 }), ...logUnit], [unit('b0', 10, { inf: 500 }), ...foeLog], supplyTypes(capacity, over),
    { rounds: 3, postureA: 'defend' });
};

test('ikmal birligi: kapsamdaki ikonun cephane harcamasi x (1 - 0,5 x kapasite / 100); kapsam disi ve dusman ikmali etkisiz', () => {
  const spend = 3 * AMMO_USE.indirect; // 36
  assert.equal(unitOf(supplyRun(100, -20), 'a0').ammoAfter, 100 - spend * 0.5);
  assert.equal(unitOf(supplyRun(50, -20), 'a0').ammoAfter, 100 - spend * 0.75);
  assert.equal(unitOf(supplyRun(100, -40), 'a0').ammoAfter, 100 - spend, '40 km: 30 km kapsamin disinda');
  assert.equal(unitOf(supplyRun(100, -40, 'A', { rangeKm: 50 }), 'a0').ammoAfter, 100 - spend * 0.5, 'kartin menzili kapsamdir');
  assert.equal(unitOf(supplyRun(100, 12, 'B'), 'a0').ammoAfter, 100 - spend, 'dusmanin ikmal birligi');
  const r = supplyRun(100, -20);
  const note = r.notes.find((n) => n.tr.startsWith('Lojistik: '));
  assert.equal(note.tr, 'Lojistik: a9 ikmal alanındaki 1 ikonun cephane harcaması %50 azaldı.');
  assert.equal(note.en, "Logistics: 1 icon in a9's supply area used 50% less ammunition.");
  // Ikmal birligi yalniz cephaneye isler: kayiplar ayni
  const plain = battle([unit('a0', 0, { art: 10 })], [unit('b0', 10, { inf: 500 })], supplyTypes(100), { rounds: 3, postureA: 'defend' });
  assert.equal(lineOf(r, 'b0', 'inf').lost, lineOf(plain, 'b0', 'inf').lost);
});

test('ikmal birligi: girmemis ihtiyattaki ikmal birligi kapsam vermez', () => {
  const r = battle([unit('a0', 0, { art: 10 }), unit('a9', -5, { log: 5 }, { reserve: true })], [unit('b0', 10, { inf: 500 })], supplyTypes(100),
    { rounds: 3, postureA: 'defend', extra: { reserveRound: 3 } });
  // 1. ve 2. tur tam harcama, 3. turda ikmal birligi girer
  assert.equal(unitOf(r, 'a0').ammoAfter, 100 - 2 * AMMO_USE.indirect - AMMO_USE.indirect * 0.5);
});

// ---------------------------------------------------------------- sunucu kurulumu

function setup() {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const s = v45Rules(newSessionData({ name: 'Öğle savaş', admin }));
  const d = makeProfile({ username: 'delege', displayName: 'Delege', role: 'delegate', passHash: FAKE_HASH });
  const o = makeProfile({ username: 'gozlemci', displayName: 'Gözlemci', role: 'observer', passHash: FAKE_HASH });
  s.profiles.push(d, o);
  const run = (kind, payload = {}, ctx) => applyOp(s, admin, { kind, ...payload }, ctx);
  const open = run('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).data.layer;
  const fa = run('faction:create', { faction: { name: 'Mavi Ordu' } }).data.faction;
  const fb = run('faction:create', { faction: { name: 'Kızıl Ordu' } }).data.faction;
  const fc = run('faction:create', { faction: { name: 'Mavi Müttefik' } }).data.faction;
  run('faction:relation', { a: fa.id, b: fb.id, relation: 'hostile' });
  run('faction:relation', { a: fa.id, b: fc.id, relation: 'ally' });
  const inf = run('unitType:create', { unitType: { name: 'Piyade', category: 'infantry' } }).data.unitType;
  const tank = run('unitType:create', { unitType: { name: 'Tank', category: 'tank' } }).data.unitType;
  const log = run('unitType:create', { unitType: { name: 'İkmal Kolu', category: 'logistics', scores: { capacity: 80 } } }).data.unitType;
  const mk = (extra) => run('item:create', { item: { type: 'marker', layerId: open.id, geometry: pt(), ...extra } }).data.item;
  return { s, admin, d, o, run, open, fa, fb, fc, inf, tank, log, mk };
}

const bilingual = (re, reEn) => (e) => e.name === 'OpError' && re.test(e.message) && reEn.test(e.messageEn);
const itemOf = (s, id) => s.items.find((x) => x.id === id);

// 0,1 derece boylam ~ 11 km (enlem 33,9'da ~9,2 km)
function supplyScene() {
  const ctx = setup();
  const { mk, fa, fb, fc, inf, log } = ctx;
  ctx.depot = mk({ title: 'Mavi İkmal', factionId: fa.id, forces: [{ typeId: log.id, count: 3 }], geometry: pt(35.5, 33.9) });
  ctx.near = mk({ title: 'Yakın', factionId: fa.id, forces: [{ typeId: inf.id, count: 100 }], ammo: 40, geometry: pt(35.6, 33.9) });
  ctx.ally = mk({ title: 'Müttefik', factionId: fc.id, forces: [{ typeId: inf.id, count: 100 }], ammo: 40, geometry: pt(35.7, 33.9) });
  ctx.far = mk({ title: 'Uzak', factionId: fa.id, forces: [{ typeId: inf.id, count: 100 }], ammo: 40, geometry: pt(36.5, 33.9) });
  ctx.foe = mk({ title: 'Düşman', factionId: fb.id, forces: [{ typeId: inf.id, count: 100 }], ammo: 40, geometry: pt(35.6, 33.95) });
  return ctx;
}

test('ikmal kapsami: supplyRange 0 (varsayilan) iken ikmal bugunku gibi herkese; yanit outside tasimaz', () => {
  const { s, run, near, far, foe } = supplyScene();
  const res = run('item:resupply', { ids: [near.id, far.id, foe.id] });
  assert.deepEqual(res.data, { count: 3, blocked: 0, full: 0 });
  for (const it of [near, far, foe]) assert.equal('ammo' in itemOf(s, it.id), false);
});

test('ikmal kapsami: supplyRange 1 iken yalniz dost ikmal birliginin alanindaki ikon ikmal alir, digerine iki dilli red', () => {
  const { s, run, near, ally, far, foe, depot } = supplyScene();
  run('session:balance', { patch: { supplyRange: 1 } });
  const res = run('item:resupply', { ids: [near.id, ally.id, far.id, foe.id] });
  assert.equal(res.data.count, 2, 'ayni faction ve muttefik');
  assert.equal(res.data.outside, 2);
  assert.equal(res.data.warning, '2 ikon bir ikmal birliğinin kapsamında değil, ikmal alamadı');
  assert.equal(res.data.warningEn, '2 icons are outside the reach of a logistics unit and could not be resupplied');
  assert.equal('ammo' in itemOf(s, near.id), false);
  assert.equal('ammo' in itemOf(s, ally.id), false);
  assert.equal(itemOf(s, far.id).ammo, 40);
  assert.equal(itemOf(s, foe.id).ammo, 40, 'dusmanin ikmal birligi yok');
  assert.throws(() => run('item:resupply', { ids: [far.id] }),
    bilingual(/^İkmal birliği kapsamında olmayan ikon ikmal alamaz$/, /^An icon outside the reach of a logistics unit cannot be resupplied$/));
  // Imha edilmis ikmal birligi kapsam vermez; ikmal birligi yokken de red
  run('item:update', { id: depot.id, patch: { status: 'destroyed' } });
  run('item:update', { id: near.id, patch: { ammo: 50 } });
  assert.throws(() => run('item:resupply', { ids: [near.id] }), bilingual(/kapsamında olmayan/, /outside the reach/));
  run('session:balance', { patch: { supplyRange: 0 } });
  assert.equal(run('item:resupply', { ids: [near.id] }).data.count, 1, 'ayar kapaninca bugunku gibi');
});

test('ikmal kapsami: kartin menzili alani belirler; ikmal hatti kesik ikon yine ikmal alamaz', () => {
  const { s, run, far, near, log } = supplyScene();
  run('session:balance', { patch: { supplyRange: 1 } });
  assert.throws(() => run('item:resupply', { ids: [far.id] }), bilingual(/kapsamında/, /outside/));
  run('unitType:update', { id: log.id, patch: { rangeKm: 150 } });
  assert.equal(run('item:resupply', { ids: [far.id] }).data.count, 1);
  run('item:update', { id: near.id, patch: { cutOff: true } });
  assert.throws(() => run('item:resupply', { ids: [near.id] }), bilingual(/İkmal hattı kesik/, /supply line is cut/));
  assert.equal(itemOf(s, near.id).ammo, 40);
});

// ---------------------------------------------------------------- 4. onarim suresi

test('onarim satiri: readyOn korunur, ayni tur ve tarih toplanir; readyOn yoksa bugunku birlestirme birebir', () => {
  const rows = [{ typeId: 'u_aaaaaaaa', count: 2 }, { typeId: 'u_aaaaaaaa', count: 3 }, { typeId: 'u_bbbbbbbb', count: 0 }];
  assert.deepEqual(normalizeRepairs(rows), normalizeForces(rows).filter((x) => x.count > 0));
  assert.deepEqual(normalizeRepairs([
    { typeId: 'u_aaaaaaaa', count: 2, readyOn: '2026-11-12' }, { typeId: 'u_aaaaaaaa', count: 1 },
    { typeId: 'u_aaaaaaaa', count: 4, readyOn: '2026-11-12' }, { typeId: 'u_aaaaaaaa', count: 1, readyOn: '2026-02-30' },
  ]), [{ typeId: 'u_aaaaaaaa', count: 6, readyOn: '2026-11-12' }, { typeId: 'u_aaaaaaaa', count: 2 }]);
  assert.deepEqual(normalizeWarExtras({ repairs: [{ typeId: 'u_aaaaaaaa', count: 2, readyOn: '2026-11-12' }] }).repairs,
    [{ typeId: 'u_aaaaaaaa', count: 2, readyOn: '2026-11-12' }]);
  assert.equal(addGameDays('2026-11-09', 3), '2026-11-12');
  assert.equal(addGameDays('2026-12-30', 5), '2027-01-04');
  assert.equal(addGameDays('2028-02-28', 1), '2028-02-29');
  assert.equal(addGameDays('9999-12-30', 10), '9999-12-31');
  assert.equal(addGameDays('bad', 1), null);
});

// Sahte motor: her satirin yarisi kaybolur, kaybin yarisi onarilabilir
function fakeSimulate() {
  return (input) => ({
    id: 'b_motordenid', seed: input.seed, rounds: input.rounds,
    sides: input.sides.map((side) => ({
      key: side.key, posture: side.posture, factions: [],
      units: side.units.map((u) => ({
        itemId: u.itemId, title: u.title,
        lines: u.lines.map((l) => {
          const lost = Math.floor(l.count / 2);
          return { typeId: l.typeId, name: 'x', category: 'tank', before: l.count, after: l.count - lost, lost, damaged: Math.floor(lost / 2) };
        }),
      })),
    })),
    summary: { winner: 'A', text: 'Sonuç', textEn: 'Result' },
    notes: [], roundsLog: [], replay: { rounds: [{ shots: [] }], ends: [] }, applied: false,
  });
}

function repairScene({ date = '2026-11-09', days = 0 } = {}) {
  const ctx = setup();
  const { run, mk, fa, fb, tank } = ctx;
  if (date) run('session:update', { patch: { settings: { gameDate: date } } });
  if (days) run('session:balance', { patch: { repairDays: days } });
  ctx.blue = mk({ title: 'Mavi Zırhlı', factionId: fa.id, forces: [{ typeId: tank.id, count: 40 }], geometry: pt(35.5, 33.9) });
  ctx.red = mk({ title: 'Kızıl Zırhlı', factionId: fb.id, forces: [{ typeId: tank.id, count: 40 }], geometry: pt(35.51, 33.9) });
  ctx.fight = () => {
    const b = run('battle:simulate', { sideA: [ctx.blue.id], sideB: [ctx.red.id] }, { simulate: fakeSimulate() }).data.battle;
    run('battle:apply', { id: b.id });
  };
  return ctx;
}

test('onarim suresi: repairDays 0 (varsayilan) iken satir readyOn tasimaz ve onarim hemen (bugunku)', () => {
  const { s, run, blue, fight, tank } = repairScene();
  fight();
  assert.deepEqual(itemOf(s, blue.id).repairs, [{ typeId: tank.id, count: 10 }]);
  const res = run('item:repair', { id: blue.id });
  assert.equal(res.data.count, 10);
  assert.equal('waiting' in res.data, false);
  assert.equal('repairs' in itemOf(s, blue.id), false);
});

test('onarim suresi: oyun tarihi + repairDays readyOn olur; tarih gelmeden iki dilli red, gelince doner', () => {
  const { s, run, blue, fight, tank } = repairScene({ days: 3 });
  fight();
  assert.deepEqual(itemOf(s, blue.id).repairs, [{ typeId: tank.id, count: 10, readyOn: '2026-11-12' }]);
  assert.throws(() => run('item:repair', { id: blue.id }),
    bilingual(/^Bu ikondaki araçların onarımı henüz bitmedi; ilk araçlar 12\/11\/2026 tarihinde hazır olur$/,
      /^The repairs on this icon are not finished yet; the first vehicles are ready on 12\/11\/2026$/));
  assert.equal(itemOf(s, blue.id).forces[0].count, 20, 'birlige donmedi');
  run('session:update', { patch: { settings: { gameDate: '2026-11-12' } } });
  assert.equal(run('item:repair', { id: blue.id }).data.count, 10);
  assert.equal(itemOf(s, blue.id).forces[0].count, 30);
  assert.equal('repairs' in itemOf(s, blue.id), false);
});

test('onarim suresi: tarihi gelmis ve eski (readyOn yok) satirlar doner, digerleri kalir ve iki dilli bilgi', () => {
  const { s, run, blue, fight, tank } = repairScene({ days: 3 });
  run('item:update', { id: blue.id, patch: { repairs: [{ typeId: tank.id, count: 2 }] } }); // eski kayittan kalan satir
  fight();
  assert.deepEqual(itemOf(s, blue.id).repairs, [{ typeId: tank.id, count: 2 }, { typeId: tank.id, count: 10, readyOn: '2026-11-12' }]);
  const res = run('item:repair', { id: blue.id });
  assert.equal(res.data.count, 2);
  assert.equal(res.data.waiting, 10);
  assert.equal(res.data.warning, '10 araç hâlâ onarımda; ilk araçlar 12/11/2026 tarihinde hazır olur');
  assert.equal(res.data.warningEn, '10 vehicles are still under repair; the first are ready on 12/11/2026');
  assert.deepEqual(itemOf(s, blue.id).repairs, [{ typeId: tank.id, count: 10, readyOn: '2026-11-12' }]);
});

test('onarim suresi: oyun tarihi yoksa kural islemez; ayar 0a donunce bekleyen satirlar da hemen onarilir', () => {
  const a = repairScene({ date: null, days: 3 });
  a.fight();
  assert.deepEqual(itemOf(a.s, a.blue.id).repairs, [{ typeId: a.tank.id, count: 10 }], 'tarih yok: readyOn yazilmaz');
  assert.equal(a.run('item:repair', { id: a.blue.id }).data.count, 10);
  const b = repairScene({ days: 3 });
  b.fight();
  b.run('session:balance', { patch: { repairDays: 0 } });
  assert.equal(b.run('item:repair', { id: b.blue.id }).data.count, 10);
  const c = repairScene({ days: 3 });
  c.fight();
  c.run('session:update', { patch: { settings: { gameDate: null } } });
  assert.equal(c.run('item:repair', { id: c.blue.id }).data.count, 10);
});

test('gizlilik ve kayit: readyOn ve yeni denge delegeye gitmez; proje dosyasindan readyOn ile geri gelir', () => {
  const { s, d, o, run, blue, fight } = repairScene({ days: 3 });
  run('session:balance', { patch: { combinedArms: 0.5, supplyRange: 1 } });
  fight();
  const full = buildFullState(s);
  assert.ok(JSON.stringify(full).includes('"readyOn"'), 'Kriz Masasi alir');
  for (const p of [d, o, { ...d, groupIds: [] }]) {
    const text = JSON.stringify(filterStateFor(structuredClone(full), p));
    for (const k of ['"readyOn"', '"repairs"', '"combinedArms"', '"supplyRange"', '"repairDays"']) assert.equal(text.includes(k), false, `${p.role} ${k}`);
  }
  const { tokens, ...rest } = s;
  void tokens;
  const back = sessionFromProject({ format: PROJECT_FORMAT, version: PROJECT_VERSION, ...JSON.parse(JSON.stringify(rest)) });
  assert.deepEqual(back.items.find((x) => x.id === blue.id).repairs, itemOf(s, blue.id).repairs);
  assert.equal(back.balance.combinedArms, 0.5);
});

// ---------------------------------------------------------------- arayuz

const memory = new Map([['nomos.lang', 'tr']]);
globalThis.localStorage = {
  getItem: (k) => (memory.has(k) ? memory.get(k) : null),
  setItem: (k, v) => { memory.set(k, String(v)); },
  removeItem: (k) => { memory.delete(k); },
};
globalThis.window = globalThis;
globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({}) });
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});

test('arayuz: denge panelinde dort yeni ayar TR+EN ve aciklama; kategori secicide ikmal birligi; ikmal alani etiketi', async () => {
  const panel = src('public/js/panels/war.js');
  for (const k of ['fortOnAttack', 'combinedArms', 'supplyRange', 'repairDays']) assert.match(panel, new RegExp(`\\{ key: '${k}', tr: '[^']+', en: '[^']+'`), k);
  assert.match(panel, /tr: 'Taarruzda tahkimat payı', en: 'Fortification share when attacking'/);
  assert.match(panel, /tr: 'Onarım süresi \(gün\)', en: 'Repair time \(days\)'/);
  assert.match(panel, /t\('Taarruzda tahkimat payı 1 iken/);
  assert.match(panel, /t\('İkmal alanı \(km\)', 'Supply area \(km\)'\)/);
  assert.match(panel, /cat\.fire === 'support'/);
  // kategori secici UNIT_GROUPS'a gore listeler: ikmal birligi 'land' grubunda
  assert.match(panel, /UNIT_CATEGORIES\.filter\(\(c\) => c\.group === g\.key\)/);
  const { store } = await import('../../public/js/store.js');
  const battleUi = await import('../../public/js/battle.js');
  store.raw.unitTypes = [
    { id: 'u_loglogxx', name: 'İkmal', category: 'logistics', scores: {}, multiplier: 1, rangeKm: 30 },
    { id: 'u_artartxx', name: 'Topçu', category: 'artillery', scores: {}, multiplier: 1, rangeKm: 25 },
  ];
  const stats = battleUi.forceStats({ forces: [{ typeId: 'u_loglogxx', count: 2 }, { typeId: 'u_artartxx', count: 4 }] });
  assert.equal(stats.supplyKm, 30);
  assert.equal(stats.supportKm, 25, 'ikmal alani menzilli destek sayilmaz');
  assert.equal(stats.maxKm, 25);
  store.raw.unitTypes = [];
  assert.match(src('public/js/panels/forces.js'), /h\.readRow\(t\('İkmal alanı', 'Supply area'\), fmtKm\(stats\.supplyKm\)\)/);
});

test('arayuz: onarim listesi hazir olma tarihini gosterir; dugme yalniz hazir satirlari sayar', async () => {
  const forces = await import('../../public/js/panels/forces.js');
  const r = forces.repairReady;
  assert.equal(r({ typeId: 'x', count: 1, readyOn: '2026-11-12' }, 3, '2026-11-11'), false);
  assert.equal(r({ typeId: 'x', count: 1, readyOn: '2026-11-12' }, 3, '2026-11-12'), true);
  assert.equal(r({ typeId: 'x', count: 1 }, 3, '2026-11-01'), true, 'eski satir');
  assert.equal(r({ typeId: 'x', count: 1, readyOn: '2026-11-12' }, 0, '2026-11-01'), true, 'ayar 0');
  assert.equal(r({ typeId: 'x', count: 1, readyOn: '2026-11-12' }, 3, ''), true, 'oyun tarihi yok');
  const body = src('public/js/panels/forces.js');
  assert.match(body, /t\('hazır: \{d\}', 'ready: \{d\}', \{ d: fmtGameDate\(x\.readyOn\) \}\)/);
  assert.match(body, /t\('İkmal yapılamadı: ikon bir ikmal birliğinin kapsamında değil\.', 'Could not resupply: the icon is outside the reach of a logistics unit\.'\)/);
});

// Ogle incelemesi B-1: tarihli satirlar tavani asinca atilmaz, ayni turun en yakin iki tarihi gec olanda birlesir
test('B-1: onarim satiri tavaninda arac kaybolmaz, erken hazir olmaz; tarihsiz veride eski kural birebir', () => {
  const cap = LIMITS.forceLines;
  const day = (n) => addGameDays('2026-01-01', n);
  // ayni turden cap + 10 farkli tarih, her birinde 1 arac
  const many = Array.from({ length: cap + 10 }, (_, i) => ({ typeId: 'u_aaaaaaaaaaaa', count: 1, readyOn: day(i) }));
  const out = normalizeRepairs(many);
  assert.equal(out.length, cap);
  assert.equal(out.reduce((s, r) => s + r.count, 0), cap + 10, 'hicbir arac kaybolmadi');
  assert.equal(out.reduce((m, r) => (r.readyOn > m ? r.readyOn : m), ''), day(cap + 9), 'en gec tarih korunur');
  // birlesen satir gec tarihi alir: her ciktinin tarihi, onu olusturan girdilerin en gecine esit (erken hazir olmaz)
  for (const r of out) assert.ok(many.some((x) => x.readyOn === r.readyOn));
  // tarihsiz satir varsa en son birlesir: once tarihliler birbirine katilir
  const mixed = [{ typeId: 'u_aaaaaaaaaaaa', count: 5 }, ...many];
  const m = normalizeRepairs(mixed);
  assert.equal(m.length, cap);
  assert.deepEqual(m[0], { typeId: 'u_aaaaaaaaaaaa', count: 5 }, 'hemen onarilacak araclar ayri kalir');
  assert.equal(m.reduce((s, r) => s + r.count, 0), cap + 15);
  // cok turlu: en cok satiri olan tur birlesir, digerleri dokunulmaz
  const other = Array.from({ length: 5 }, (_, i) => ({ typeId: 'u_bbbbbbbbbbbb', count: 2, readyOn: day(i) }));
  const mt = normalizeRepairs([...other, ...many]);
  assert.equal(mt.length, cap);
  assert.equal(mt.filter((r) => r.typeId === 'u_bbbbbbbbbbbb').length, 5);
  assert.equal(mt.reduce((s, r) => s + r.count, 0), 10 + cap + 10);
  // tarihsiz veri: eski kural (sayisi 0 olan satir da tavana sayilir) birebir
  const ids = Array.from({ length: cap + 5 }, (_, i) => `u_${String(i).padStart(12, '0')}`);
  const plain = [...ids.slice(0, cap).map((typeId) => ({ typeId, count: 0 })), ...ids.slice(cap).map((typeId) => ({ typeId, count: 3 }))];
  assert.deepEqual(normalizeRepairs(plain), normalizeForces(plain).filter((x) => x.count > 0));
  assert.deepEqual(normalizeRepairs(plain), []);
});
