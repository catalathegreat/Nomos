// SPEC-v9 1 (aksam turu, docs/build/aksam-savas.md): normal catismada hava ustunlugu (airSuperiority), elektronik harp
// (kategori ew, ates bicimi jammer) ve yaralilarin donusu (woundedReturn, recovering, item:recover). Kurgusal Model BM kriz
// oyunu: kartlar ve sayilar oyun dengesidir, gercek silah verisi yoktur. Her madde icin notr esdegerlik ve etkin kip.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import fs, { readFileSync } from 'node:fs';
import {
  simulateBattle, DEFAULT_BALANCE, normalizeBalance as engineBalance, airSuperiorityPressure, jammedDetection, EW_JAM,
  MAX_SENSOR_DETECTION,
} from '../../shared/combat.js';
import { BALANCE_LIMITS as ENGINE_LIMITS, BALANCE_INTEGER as ENGINE_INTEGER, isEmitter } from '../../shared/strike.js';
import {
  BALANCE_DEFAULTS, NEW_SESSION_BALANCE, BALANCE_LIMITS, BALANCE_OPTIONAL, normalizeBalance, storedBalance, normalizeRepairs, normalizeRecovering,
  normalizeWarExtras, normalizeItem, normalizeLayer, LIMITS,
} from '../../shared/schema.js';
import { UNIT_CATEGORIES, UNIT_ATTRS, unitCategory, defaultScores } from '../../shared/units.js';
import { applyOp, newSessionData, makeProfile, pruneWarRefs } from '../../server/ops.js';
import { buildFullState } from '../../server/realtime.js';
import { sessionFromProject, PROJECT_FORMAT, PROJECT_VERSION } from '../../server/routes.js';
import { filterStateFor, viewOfItem } from '../../shared/visibility.js';
import { scenarios } from '../yardimcilar/savas-senaryo.js';
import { v45Rules } from '../yardimcilar/eski-denge.js';

const ROOT = new URL('../../', import.meta.url);
const src = (rel) => readFileSync(new URL(rel, ROOT), 'utf8').replace(/\r\n/g, '\n');

// ---------------------------------------------------------------- motor yardimcilari

const KM = 111.19; // ekvatorda bir boylam derecesi
const NO_TARGETS = { infantry: 0, vehicle: 0, air: 0, sea: 0 };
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
  sides: [{ key: 'A', posture: opts.postureA || 'defend', units: A }, { key: 'B', posture: opts.postureB || 'defend', units: B }],
  unitTypes: types, rounds: opts.rounds ?? 1, seed: opts.seed ?? 1, balance: opts.balance || {}, ...opts.extra,
});
const avg = (n, fn) => { let sum = 0; for (let i = 1; i <= n; i++) sum += fn(i); return sum / n; };
const near = (actual, expected, tol, msg) => assert.ok(Math.abs(actual - expected) <= tol, `${msg}: ${actual} ~ ${expected}`);
const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const pt = (lng = 35.5, lat = 33.9) => ({ type: 'Point', coordinates: [lng, lat] });
const NEW_KEYS = { airSuperiority: 0, woundedReturn: 0 };
const withoutEw = UNIT_CATEGORIES.filter((c) => c.key !== 'ew');

// ---------------------------------------------------------------- denge tablosu ve kayit

test('denge: iki yeni anahtar motor ve semada ayni varsayilan, sinir ve tam sayi kurali', () => {
  for (const [k, v] of Object.entries(NEW_KEYS)) {
    assert.equal(DEFAULT_BALANCE[k], v, k);
    assert.equal(BALANCE_DEFAULTS[k], v, k);
    assert.deepEqual(ENGINE_LIMITS[k], BALANCE_LIMITS[k], k);
    assert.deepEqual(BALANCE_LIMITS[k], [0, 1], k);
    assert.ok(BALANCE_OPTIONAL.includes(k), `${k} varsayilanda dosyaya yazilmaz`);
  }
  assert.ok(ENGINE_INTEGER.includes('airSuperiority'));
  assert.equal(ENGINE_INTEGER.includes('woundedReturn'), false);
  const b = normalizeBalance({ airSuperiority: 0.6, woundedReturn: 0.333 });
  assert.deepEqual([b.airSuperiority, b.woundedReturn], [1, 0.33]);
  const e = engineBalance({ airSuperiority: 0.4, woundedReturn: 7 });
  assert.deepEqual([e.airSuperiority, e.woundedReturn], [0, 1]);
  for (const v of [null, '', 'x', [], {}, -1]) {
    const n = normalizeBalance({ airSuperiority: v, woundedReturn: v });
    assert.deepEqual([n.airSuperiority, n.woundedReturn], [0, 0], JSON.stringify(v));
  }
});

test('denge kaydi: storedBalance varsayilani yazmaz; eski dosya varsayilan okur; sifira donen anahtar dosyadan silinir', () => {
  const stored = storedBalance({});
  for (const k of Object.keys(NEW_KEYS)) assert.equal(k in stored, false, k);
  const s2 = storedBalance({ airSuperiority: 1, woundedReturn: 0.5 });
  assert.equal(s2.airSuperiority, 1);
  assert.equal(s2.woundedReturn, 0.5);
  const old = { lossRate: 1, airDefense: 1, standoffKm: 40, seadKm: 70, interceptKm: 200, trench: 0.25, network: 0.4, civilian: 1, ammoUse: 1 };
  assert.deepEqual(normalizeBalance(old), { ...BALANCE_DEFAULTS });
  const { s, run } = setup();
  run('session:balance', { patch: { airSuperiority: 1, woundedReturn: 0.5 } });
  assert.equal(s.balance.airSuperiority, 1);
  assert.equal(s.balance.woundedReturn, 0.5);
  run('session:balance', { patch: { airSuperiority: 0 } });
  assert.equal('airSuperiority' in s.balance, false);
  run('session:balance', { reset: true });
  // SPEC-v46 O10: "Varsayılana dön" yeni komitenin degerlerini verir; bu iki ayar orada aciktir
  for (const k of Object.keys(NEW_KEYS)) assert.equal(s.balance[k], NEW_SESSION_BALANCE[k], k);
});

// ---------------------------------------------------------------- notr esdegerlik

test('notr: iki anahtar varsayilan degerinde verilince rapor anahtarsiz raporun BIREBIR aynisi (ew yok)', () => {
  for (const input of scenarios(200, withoutEw)) {
    const base = structuredClone(input);
    base.balance = { ...DEFAULT_BALANCE };
    for (const k of Object.keys(NEW_KEYS)) delete base.balance[k];
    const explicit = structuredClone(input);
    explicit.balance = { ...DEFAULT_BALANCE, ...NEW_KEYS };
    assert.deepEqual(simulateBattle(explicit), simulateBattle(base));
  }
});

test('notr: woundedReturn motorda hic islemez (sunucu kurali); 1 iken de rapor birebir', () => {
  for (const input of scenarios(80, withoutEw)) {
    const a = structuredClone(input);
    a.balance = { ...DEFAULT_BALANCE };
    const b = structuredClone(input);
    b.balance = { ...DEFAULT_BALANCE, woundedReturn: 1 };
    assert.deepEqual(simulateBattle(b), simulateBattle(a));
  }
});

test('notr: hava ustunlugu 1 iken bile hava satiri olmayan senaryoda rapor birebir; uzaktan vurusta hic islemez', () => {
  // SPEC-v21 2: ucak gemisinin hava grubu da hava satiridir
  const noAir = UNIT_CATEGORIES.filter((c) => c.group !== 'air' && c.key !== 'ew' && c.key !== 'carrier');
  for (const input of scenarios(80, noAir)) {
    const a = structuredClone(input);
    a.balance = { ...DEFAULT_BALANCE };
    const b = structuredClone(input);
    b.balance = { ...DEFAULT_BALANCE, airSuperiority: 1 };
    assert.deepEqual(simulateBattle(b), simulateBattle(a));
  }
  // Uzaktan vurus: kendi onleme baskisi var, normal catisma kurali ona eklenmez
  for (const input of scenarios(200, withoutEw).filter((x) => x.mode === 'strike').slice(0, 40)) {
    const a = structuredClone(input);
    a.balance = { ...DEFAULT_BALANCE };
    const b = structuredClone(input);
    b.balance = { ...DEFAULT_BALANCE, airSuperiority: 1 };
    assert.deepEqual(simulateBattle(b), simulateBattle(a));
  }
});

// ---------------------------------------------------------------- 1.2 hava ustunlugu

test('hava ustunlugu: baski formulu 0,5 x guclu / (guclu + zayif), oran 1,5 altinda 0', () => {
  assert.equal(airSuperiorityPressure(300, 0), 0.5);
  near(airSuperiorityPressure(300, 120), (0.5 * 300) / 420, 1e-12, 'oran 2,5');
  near(airSuperiorityPressure(150, 100), 0.3, 1e-12, 'oran tam 1,5');
  assert.equal(airSuperiorityPressure(149, 100), 0, 'oran 1,49');
  assert.equal(airSuperiorityPressure(0, 0), 0);
  assert.equal(airSuperiorityPressure(0, 50), 0);
});

// A: savas ucaklari (yalniz havaya ates eder) + buyuk piyade kitlesi. B: taarruz helikopteri (yalniz piyadeye, hava gucu 0) ve
// istege bagli savas ucaklari (yalniz havaya). Olculen: B helikopterlerinin A piyadesine verdirdigi kayip (ilk tur)
const airTypes = [
  card('jet', 'fighter', {}, { rangeKm: 300, targets: { ...NO_TARGETS, air: 1 } }),
  card('inf', 'infantry', {}, { targets: NO_TARGETS }),
  card('heli', 'helicopter', {}, { rangeKm: 80, targets: { ...NO_TARGETS, infantry: 1 } }),
  card('bjet', 'fighter', {}, { rangeKm: 300, targets: { ...NO_TARGETS, air: 1 } }),
];
const airRun = (airSuperiority, aJets, bJets, seed = 1) => battle(
  [unit('a0', 0, { jet: aJets, inf: 3000000 })],
  [unit('b0', 10, bJets ? { heli: 400, bjet: bJets } : { heli: 400 })],
  airTypes, { seed, balance: { airSuperiority } },
);
const groundLoss = (airSuperiority, aJets, bJets) => avg(6, (seed) => lineOf(airRun(airSuperiority, aJets, bJets, seed), 'a0', 'inf').lost);

test('hava ustunlugu: rakipsiz gokyuzunde zayif yanin yere etkisi yariya iner; 0 iken carpan yok', () => {
  const off = groundLoss(0, 10, 0);
  assert.ok(off > 500, `helikopter piyadeyi vuruyor: ${off}`);
  near(groundLoss(1, 10, 0) / off, 0.5, 0.01, 'baski 0,5');
  // Ustun yanin kendi yer atesi degismez: A'nin yere saldiran ucagi yok, B'nin savas ucaklari zarar gormez
  assert.equal(lineOf(airRun(1, 10, 0), 'b0', 'heli').lost, lineOf(airRun(0, 10, 0), 'b0', 'heli').lost);
});

test('hava ustunlugu: oran 1,5 ve ustunde baski 0,5 x guclu / (guclu + zayif); altinda etkisiz ve not "cekismeli"', () => {
  // 10 x 30 = 300 karsisinda 4 x 30 = 120: oran 2,5
  const off = groundLoss(0, 10, 4);
  near(groundLoss(1, 10, 4) / off, 1 - (0.5 * 300) / 420, 0.01, 'oran 2,5');
  // 10 x 30 karsisinda 8 x 30: oran 1,25, baski yok
  assert.deepEqual(lineOf(airRun(1, 10, 8), 'a0', 'inf'), lineOf(airRun(0, 10, 8), 'a0', 'inf'));
  const contested = airRun(1, 10, 8).notes.find((n) => n.tr.startsWith('Hava üstünlüğü'));
  assert.equal(contested.tr, 'Hava üstünlüğü: bölgede kimse üstün değil, gökyüzü çekişmeli.');
  assert.equal(contested.en, 'Air superiority: nobody holds the upper hand, the sky is contested.');
});

test('hava ustunlugu: not bugunku "Hava üstünlüğü" metniyle ve etkisiyle; 0 iken not yok', () => {
  const r = airRun(1, 10, 0);
  const note = r.notes.find((n) => n.tr.startsWith('Hava üstünlüğü'));
  assert.equal(note.tr, 'Hava üstünlüğü: bölgede a0 üstün. b0 uçaklarının yere etkisi en çok %50 azaldı.');
  assert.equal(note.en, "Air superiority: a0 holds the upper hand in the area. The effect of b0's aircraft on the ground fell by up to 50%.");
  assert.equal(airRun(0, 10, 0).notes.some((n) => n.tr.startsWith('Hava üstünlüğü')), false);
  // Rakipte ucan ucak yoksa (rakipsiz gokyuzu) not yazilmaz
  const lonely = battle([unit('a0', 0, { jet: 10 })], [unit('b0', 10, { inf: 1000 })], airTypes, { balance: { airSuperiority: 1 } });
  assert.equal(lonely.notes.some((n) => n.tr.startsWith('Hava üstünlüğü')), false);
});

// ---------------------------------------------------------------- 1.3 elektronik harp

test('elektronik harp: kategori listenin SONUNDA; airdef, arac, jammer, 80 km, puanlar can/gizlenme/karistirma; yayici', () => {
  // SPEC-v21: ardina yalniz sonradan eklenen kategoriler gelir (kamikaze IHA, ucak gemisi); ew'den oncesi kaymaz
  const keys = UNIT_CATEGORIES.map((c) => c.key);
  assert.equal(keys.indexOf('ew'), keys.indexOf('logistics') + 1);
  assert.ok(keys.slice(keys.indexOf('ew') + 1).every((k) => ['loitering_munition', 'carrier'].includes(k)));
  const cat = unitCategory('ew');
  assert.equal(cat.label, 'Elektronik harp');
  assert.equal(cat.labelEn, 'Electronic warfare');
  assert.deepEqual([cat.group, cat.targetClass, cat.fire, cat.rangeKm], ['airdef', 'vehicle', 'jammer', 80]);
  assert.deepEqual(cat.attrs, ['health', 'concealment', 'jamming']);
  assert.ok(Object.values(cat.targets).every((v) => v === 0));
  assert.deepEqual(UNIT_ATTRS.jamming, { label: 'Karıştırma', labelEn: 'Jamming' });
  assert.equal(isEmitter(cat), true);
  assert.equal(EW_JAM, 0.3);
  assert.equal(jammedDetection(55, 100), 25);
  assert.equal(jammedDetection(20, 100), 0, '0 altina inmez');
  assert.equal(jammedDetection(MAX_SENSOR_DETECTION, 0), MAX_SENSOR_DETECTION);
  assert.equal(jammedDetection(70, 50), 55);
});

// B: topcu (20 km'den A'ya) ve radar. A: buyuk piyade kitlesi ve elektronik harp ikonu
const ewTypes = (jamming, over = {}) => [
  card('inf', 'infantry', {}, { targets: NO_TARGETS }),
  card('ew', 'ew', { jamming }, over),
  card('art', 'artillery', {}, { targets: { ...NO_TARGETS, infantry: 1 } }),
  card('radar', 'radar', { detection: 60 }),
];
const ewRun = (jamming, ewKm, seed = 1, over = {}) => battle(
  [unit('a0', 0, { inf: 1000000 }), unit('a1', ewKm, { ew: 2 })],
  [unit('b0', 20, { art: 30, radar: 1 })],
  ewTypes(jamming, over), { seed },
);

test('elektronik harp: kapsamdaki dusman radarinin kesfi duser, topcunun gozcu ve radar carpani azalir', () => {
  const loss = (jamming, km) => avg(5, (seed) => lineOf(ewRun(jamming, km, seed), 'a0', 'inf').lost);
  const off = loss(0, -10);
  const on = loss(100, -10);
  assert.ok(off > 50, `topcu vuruyor: ${off}`);
  assert.ok(on < off * 0.8, `karistirma topcuyu zayiflatir: ${on} < ${off}`);
  assert.ok(loss(50, -10) < off && loss(50, -10) > on, 'puan arttikca etki artar');
  // Elektronik harp ates etmez
  assert.equal(ewRun(100, -10).replay.rounds.some((x) => x.shots.some((s) => s.from === 'a1')), false);
  const note = ewRun(100, -10).notes.find((n) => n.tr.startsWith('Elektronik harp'));
  assert.equal(note.tr, 'Elektronik harp: a1 karıştırma alanındaki 1 düşman sensörünün keşfini 30 puan düşürdü.');
  assert.equal(note.en, 'Electronic warfare: a1 cut the detection of 1 enemy sensor in its jamming area by 30 points.');
});

test('elektronik harp: kapsam disinda (ikonlar arasi > menzil) etkisiz, rapor birebir; kartin menzili kapsamdir', () => {
  // a1 -70 km, b0 20 km: 90 km > 80
  assert.deepEqual(ewRun(100, -70), ewRun(0, -70));
  assert.equal(ewRun(100, -70).notes.some((n) => n.tr.startsWith('Elektronik harp')), false);
  // Kartin menzili 120 km ise ayni yerden karistirir
  assert.notDeepEqual(lineOf(ewRun(100, -70, 1, { rangeKm: 120 }), 'a0', 'inf'), lineOf(ewRun(0, -70, 1, { rangeKm: 120 }), 'a0', 'inf'));
});

test('elektronik harp: birden cok ew varsa en buyuk karistirma alinir (toplanmaz); girmemis ihtiyat karistirmaz', () => {
  const types = [...ewTypes(100), card('ew60', 'ew', { jamming: 60 }), card('ew100', 'ew', { jamming: 100 })];
  const run = (second, extra = {}) => battle(
    [unit('a0', 0, { inf: 1000000 }), unit('a1', -10, { ew: 1, [second]: 1 }, extra)],
    [unit('b0', 20, { art: 30, radar: 1 })], types, { seed: 3, extra: { reserveRound: 3 } },
  );
  assert.deepEqual(lineOf(run('ew60'), 'a0', 'inf'), lineOf(run('ew100'), 'a0', 'inf'), 'en buyuk puan: 100');
  // Ihtiyattaki ew ilk turda (girmeden) karistirmaz
  const reserve = (jamming) => battle(
    [unit('a0', 0, { inf: 1000000 }), unit('a1', -10, { ew: 2 }, { reserve: true })],
    [unit('b0', 20, { art: 30, radar: 1 })], ewTypes(jamming), { seed: 3, extra: { reserveRound: 3 } },
  );
  assert.deepEqual(lineOf(reserve(100), 'a0', 'inf'), lineOf(reserve(0), 'a0', 'inf'));
});

test('elektronik harp: gozle goren hava savunmasi (MANPADS) etkilenmez; yalniz ag sensorleri', () => {
  const types = [
    card('heli', 'helicopter', { stealth: 60 }, { rangeKm: 80, targets: { ...NO_TARGETS, infantry: 1 } }),
    card('ew', 'ew', { jamming: 100 }),
    card('mp', 'manpads', { detection: 70 }),
    card('inf', 'infantry', {}, { targets: NO_TARGETS }),
  ];
  const run = (jamming) => battle([unit('a0', 0, { heli: 20 }), unit('a1', -5, { ew: jamming })], [unit('b0', 5, { mp: 50, inf: 1000 })],
    types, { seed: 2, rounds: 3 });
  assert.deepEqual(lineOf(run(2), 'a0', 'heli'), lineOf(run(0), 'a0', 'heli'));
});

test('elektronik harp: radar avinda radar gibi aranir; hedefte ew varsa "yari etkili" notu yayicili metni yazar', () => {
  const types = [card('jet', 'fighter', {}, { rangeKm: 400 }), card('ew', 'ew'), card('inf', 'infantry')];
  const run = (seed) => simulateBattle({
    mode: 'strike', approach: 'sead', rounds: 2, seed, unitTypes: types,
    sides: [{ key: 'A', units: [unit('a0', 0, { jet: 20 })] }, { key: 'B', posture: 'defend', units: [unit('b0', 120, { ew: 10, inf: 10 })] }],
  });
  const ewLost = avg(8, (seed) => lineOf(run(seed), 'b0', 'ew').lost / 10);
  const infLost = avg(8, (seed) => lineOf(run(seed), 'b0', 'inf').lost / 10);
  assert.ok(ewLost > infLost, `ates once ew'ye: ${ewLost} > ${infLost}`);
  const note = run(1).notes.find((n) => n.tr.startsWith('Radar avı: radar füzeleri'));
  assert.ok(note, 'yayicili hedef notu');
  // Radar gibi aranir: ayni ikondaki radarla ayni agirlik (SAM'in agirligi degil)
  const types2 = [card('jet', 'fighter', {}, { rangeKm: 400 }), card('ew', 'ew'), card('radar', 'radar'), card('inf', 'infantry')];
  const lost = (typeId) => avg(8, (seed) => lineOf(simulateBattle({
    mode: 'strike', approach: 'sead', rounds: 2, seed, unitTypes: types2,
    sides: [{ key: 'A', units: [unit('a0', 0, { jet: 20 })] }, { key: 'B', posture: 'defend', units: [unit('b0', 120, { ew: 10, radar: 10, inf: 10 })] }],
  }), 'b0', typeId).lost);
  const ewL = lost('ew');
  const radarL = lost('radar');
  assert.ok(radarL > 2 && ewL > radarL * 0.7, `ew ${ewL} ~ radar ${radarL}`);
});

// ---------------------------------------------------------------- sunucu kurulumu

function setup() {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const s = v45Rules(newSessionData({ name: 'Akşam savaş', admin })); // anahtarlarin 0 hali ayri ayri sinaniyor
  const d = makeProfile({ username: 'delege', displayName: 'Delege', role: 'delegate', passHash: FAKE_HASH });
  const o = makeProfile({ username: 'gozlemci', displayName: 'Gözlemci', role: 'observer', passHash: FAKE_HASH });
  s.profiles.push(d, o);
  const run = (kind, payload = {}, ctx) => applyOp(s, admin, { kind, ...payload }, ctx);
  const open = run('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).data.layer;
  const fa = run('faction:create', { faction: { name: 'Mavi Ordu' } }).data.faction;
  const fb = run('faction:create', { faction: { name: 'Kızıl Ordu' } }).data.faction;
  run('faction:relation', { a: fa.id, b: fb.id, relation: 'hostile' });
  const inf = run('unitType:create', { unitType: { name: 'Piyade', category: 'infantry' } }).data.unitType;
  const mk = (extra) => run('item:create', { item: { type: 'marker', layerId: open.id, geometry: pt(), ...extra } }).data.item;
  return { s, admin, d, o, run, open, fa, fb, inf, mk };
}

const bilingual = (re, reEn) => (e) => e.name === 'OpError' && re.test(e.message) && reEn.test(e.messageEn);
const itemOf = (s, id) => s.items.find((x) => x.id === id);

// Sahte motor: her satirin yarisi kaybolur, kaybin 0,6'si yarali (piyade sinifi)
function fakeSimulate() {
  return (input) => ({
    id: 'b_motordenid', seed: input.seed, rounds: input.rounds,
    sides: input.sides.map((side) => ({
      key: side.key, posture: side.posture, factions: [],
      units: side.units.map((u) => ({
        itemId: u.itemId, title: u.title,
        lines: u.lines.map((l) => {
          const lost = Math.floor(l.count / 2);
          const wounded = Math.round(lost * 0.6);
          return { typeId: l.typeId, name: 'x', category: 'infantry', before: l.count, after: l.count - lost, lost, killed: lost - wounded, wounded };
        }),
      })),
    })),
    summary: { winner: 'A', text: 'Sonuç', textEn: 'Result' },
    notes: [], roundsLog: [], replay: { rounds: [{ shots: [] }], ends: [] }, applied: false,
  });
}

function woundScene({ date = '2026-11-09', days = 0, ret = 0 } = {}) {
  const ctx = setup();
  const { run, mk, fa, fb, inf } = ctx;
  if (date) run('session:update', { patch: { settings: { gameDate: date } } });
  if (days) run('session:balance', { patch: { repairDays: days } });
  if (ret) run('session:balance', { patch: { woundedReturn: ret } });
  ctx.blue = mk({ title: 'Mavi Tabur', factionId: fa.id, forces: [{ typeId: inf.id, count: 400 }], geometry: pt(35.5, 33.9) });
  ctx.red = mk({ title: 'Kızıl Tabur', factionId: fb.id, forces: [{ typeId: inf.id, count: 400 }], geometry: pt(35.51, 33.9) });
  ctx.fight = (simulate = fakeSimulate()) => {
    const b = run('battle:simulate', { sideA: [ctx.blue.id], sideB: [ctx.red.id] }, { simulate }).data.battle;
    run('battle:apply', { id: b.id });
    return b;
  };
  return ctx;
}

// ---------------------------------------------------------------- 1.4 yaralilarin donusu

test('yarali donusu: woundedReturn 0 (varsayilan) iken battle:apply recovering yazmaz', () => {
  const { s, blue, fight } = woundScene();
  fight();
  assert.equal('recovering' in itemOf(s, blue.id), false);
  assert.equal(itemOf(s, blue.id).forces[0].count, 200);
});

test('yarali donusu: round(wounded x woundedReturn) recovering listesine; ayni tur toplanir; readyOn onarimla ayni kural', () => {
  const a = woundScene({ ret: 0.5 });
  a.fight(); // kayip 200, yarali 120 -> 60
  assert.deepEqual(itemOf(a.s, a.blue.id).recovering, [{ typeId: a.inf.id, count: 60 }]);
  a.fight(); // 200 -> kayip 100, yarali 60 -> 30; ayni tur toplanir
  assert.deepEqual(itemOf(a.s, a.blue.id).recovering, [{ typeId: a.inf.id, count: 90 }]);
  const b = woundScene({ ret: 0.25, days: 4 });
  b.fight(); // 120 x 0,25 = 30
  assert.deepEqual(itemOf(b.s, b.blue.id).recovering, [{ typeId: b.inf.id, count: 30, readyOn: '2026-11-13' }]);
  const c = woundScene({ ret: 1, days: 4, date: null });
  c.fight();
  assert.deepEqual(itemOf(c.s, c.blue.id).recovering, [{ typeId: c.inf.id, count: 120 }], 'oyun tarihi yok: readyOn yok');
  // 0 cikan satir yazilmaz (round(1 x 0,4) = 0)
  const tiny = woundScene({ ret: 0.4 });
  tiny.run('item:update', { id: tiny.blue.id, patch: { forces: [{ typeId: tiny.inf.id, count: 3 }] } });
  tiny.fight(); // kayip 1, yarali 1 -> round(0,4) = 0
  assert.equal('recovering' in itemOf(tiny.s, tiny.blue.id), false);
});

test('yarali donusu: normalizeRecovering onarimla ayni kural (B-1 birlesmesi dahil); normalizeWarExtras bos listeyi yazmaz', () => {
  assert.equal(normalizeRecovering, normalizeRepairs);
  const rows = [{ typeId: 'u_aaaaaaaa', count: 2, readyOn: '2026-11-12' }, { typeId: 'u_aaaaaaaa', count: 3, readyOn: '2026-11-12' }, { typeId: 'u_aaaaaaaa', count: 1 }];
  assert.deepEqual(normalizeWarExtras({ recovering: rows }).recovering,
    [{ typeId: 'u_aaaaaaaa', count: 5, readyOn: '2026-11-12' }, { typeId: 'u_aaaaaaaa', count: 1 }]);
  assert.equal('recovering' in normalizeWarExtras({ recovering: [] }), false);
  assert.equal('recovering' in normalizeWarExtras({ recovering: [{ typeId: 'u_aaaaaaaa', count: 0 }] }), false);
  assert.equal('recovering' in normalizeWarExtras({}), false);
  // Tavan: tarihli satirlar atilmaz, birlesir
  const many = Array.from({ length: LIMITS.forceLines + 4 }, (_, i) => ({ typeId: 'u_aaaaaaaa', count: 1, readyOn: `2026-01-${String(1 + (i % 28)).padStart(2, '0')}` }));
  const out = normalizeWarExtras({ recovering: many }).recovering;
  assert.ok(out.length <= LIMITS.forceLines);
  assert.equal(out.reduce((n, r) => n + r.count, 0), many.length);
});

test('item:recover: yalniz Kriz Masasi; recovering yoksa iki dilli hata; donunce liste silinir', () => {
  const { s, d, run, blue, fight } = woundScene({ ret: 0.5 });
  fight();
  assert.throws(() => applyOp(s, d, { kind: 'item:recover', id: blue.id }), (e) => e.name === 'OpError');
  const res = run('item:recover', { id: blue.id });
  assert.equal(res.data.count, 60);
  assert.equal('waiting' in res.data, false);
  assert.equal(itemOf(s, blue.id).forces[0].count, 260);
  assert.equal('recovering' in itemOf(s, blue.id), false);
  assert.throws(() => run('item:recover', { id: blue.id }),
    bilingual(/^Bu ikonda iyileşen yaralı yok$/, /^This icon has no recovering wounded$/));
  assert.throws(() => run('item:recover', { id: 'i_yokyokyok' }), bilingual(/bulunamadı/, /not found/));
});

test('item:recover: tarih gelmeden iki dilli red; karisik satirda hazir olanlar doner, digerleri kalir; ayar 0 hemen', () => {
  const { s, run, blue, fight, inf } = woundScene({ ret: 0.5, days: 3 });
  fight();
  assert.deepEqual(itemOf(s, blue.id).recovering, [{ typeId: inf.id, count: 60, readyOn: '2026-11-12' }]);
  assert.throws(() => run('item:recover', { id: blue.id }),
    bilingual(/^Bu ikondaki yaralılar henüz iyileşmedi; ilk yaralılar 12\/11\/2026 tarihinde döner$/,
      /^The wounded on this icon have not recovered yet; the first return on 12\/11\/2026$/));
  assert.equal(itemOf(s, blue.id).forces[0].count, 200, 'birlige donmedi');
  run('item:update', { id: blue.id, patch: { recovering: [...itemOf(s, blue.id).recovering, { typeId: inf.id, count: 5 }] } });
  const res = run('item:recover', { id: blue.id });
  assert.equal(res.data.count, 5);
  assert.equal(res.data.waiting, 60);
  assert.equal(res.data.warning, '60 yaralı hâlâ iyileşiyor; ilk yaralılar 12/11/2026 tarihinde döner');
  assert.equal(res.data.warningEn, '60 wounded are still recovering; the first return on 12/11/2026');
  run('session:update', { patch: { settings: { gameDate: '2026-11-12' } } });
  assert.equal(run('item:recover', { id: blue.id }).data.count, 60);
  assert.equal(itemOf(s, blue.id).forces[0].count, 265);
  const b = woundScene({ ret: 0.5, days: 3 });
  b.fight();
  b.run('session:balance', { patch: { repairDays: 0 } });
  assert.equal(b.run('item:recover', { id: b.blue.id }).data.count, 60, 'repairDays 0: hemen');
});

test('item:recover: sayi tavani onarimla ayni (forceCount); imha edilmis ikon donunce hasarli olur', () => {
  const { s, run, mk, fa, inf } = setup();
  const it = mk({ title: 'Dolu', factionId: fa.id, forces: [{ typeId: inf.id, count: LIMITS.forceCount - 10 }], recovering: [{ typeId: inf.id, count: 50 }] });
  run('item:recover', { id: it.id });
  assert.equal(itemOf(s, it.id).forces[0].count, LIMITS.forceCount);
  const gone = mk({ title: 'Yok', factionId: fa.id, status: 'destroyed', recovering: [{ typeId: inf.id, count: 7 }] });
  run('item:recover', { id: gone.id });
  assert.equal(itemOf(s, gone.id).status, 'damaged');
  assert.deepEqual(itemOf(s, gone.id).forces, [{ typeId: inf.id, count: 7 }]);
});

test('recovering: yalniz ikonda; bilinmeyen tur reddedilir; delege yazamaz; birlik turu silinince satir duser', () => {
  const { s, d, run, mk, fa, inf, open } = setup();
  assert.throws(() => run('item:create', { item: { type: 'label', layerId: open.id, geometry: pt(), recovering: [{ typeId: inf.id, count: 2 }] } }),
    bilingual(/yalnız ikonlara/, /only be added to icons/));
  const it = mk({ title: 'T', factionId: fa.id, forces: [{ typeId: inf.id, count: 5 }] });
  assert.throws(() => run('item:update', { id: it.id, patch: { recovering: [{ typeId: 'u_yokyokyok', count: 2 }] } }), bilingual(/Birlik türü/, /Unit type/));
  assert.throws(() => run('item:update', { id: it.id, patch: { recovering: 'x' } }), bilingual(/İyileşen yaralı/, /recovering wounded/));
  d.canEdit = true;
  const own = applyOp(s, d, { kind: 'item:create', item: { type: 'marker', layerId: open.id, geometry: pt(), title: 'D', recovering: [{ typeId: inf.id, count: 2 }] } });
  assert.equal('recovering' in itemOf(s, own.data.item.id), false, 'delege savas alani yazamaz');
  const other = run('unitType:create', { unitType: { name: 'Milis', category: 'militia' } }).data.unitType;
  run('item:update', { id: it.id, patch: { recovering: [{ typeId: inf.id, count: 2 }, { typeId: other.id, count: 3 }] } });
  // SPEC-v13 M-2: iyilesen yarali satirinda kullanilan tur artik silinmez (ikonu adiyla soyler). Eski kayitta kalmis
  // sahipsiz satir (tur elle cikarilmis gibi kurulur) donmez; yukleme temizligi (pruneWarRefs) onu atar
  assert.throws(() => run('unitType:delete', { id: other.id }), bilingual(/"T" ikonunda iyileşen yaralılar arasında bekliyor/, /recovering wounded on the icon "T"/));
  s.unitTypes = s.unitTypes.filter((u) => u.id !== other.id);
  const snap = structuredClone(s);
  assert.equal(pruneWarRefs(snap), 1);
  assert.deepEqual(itemOf(snap, it.id).recovering, [{ typeId: inf.id, count: 2 }]);
  assert.equal(run('item:recover', { id: it.id }).data.count, 2, 'silinmis tur atlanir');
  assert.equal(itemOf(s, it.id).forces[0].count, 7);
});

test('yarali donusu: gercek motorla rapordaki wounded toplami x pay recovering olur', async () => {
  const { s, blue, red, fight } = woundScene({ ret: 1 });
  const b = fight(simulateBattle);
  const report = s.battles.find((x) => x.id === b.id);
  for (const it of [blue, red]) {
    const wounded = report.sides.flatMap((x) => x.units).filter((u) => u.itemId === it.id).flatMap((u) => u.lines)
      .reduce((n, l) => n + (l.wounded || 0), 0);
    const rec = (itemOf(s, it.id).recovering || []).reduce((n, r) => n + r.count, 0);
    assert.equal(rec, wounded, it.title);
  }
  assert.ok((itemOf(s, blue.id).recovering || []).length + (itemOf(s, red.id).recovering || []).length > 0, 'en az bir yanda yarali var');
});

// ---------------------------------------------------------------- gizlilik ve kayit

test('gizlilik (D-7 alan kumesi): recovering oge alanidir ama delegeye, gozlemciye, taraf gozune ve sunum kipine gitmez', async () => {
  const rich = {
    id: 'i_abcdef12', layerId: 'l_abcdef12', type: 'marker', geometry: { type: 'Point', coordinates: [1, 2] }, title: 't',
    visibility: { mode: 'public' }, factionId: 'f_abcdef12', forces: [{ typeId: 'u_abcdef12', count: 10 }],
    repairs: [{ typeId: 'u_abcdef12', count: 1 }], recovering: [{ typeId: 'u_abcdef12', count: 4, readyOn: '2026-11-12' }],
  };
  const it = normalizeItem(rich);
  assert.deepEqual(it.recovering, [{ typeId: 'u_abcdef12', count: 4, readyOn: '2026-11-12' }]);
  const layer = normalizeLayer({ id: 'l_abcdef12', visibility: { mode: 'public' } });
  const delegate = { id: 'p_cccccc12', role: 'delegate', groupIds: [], canEdit: true };
  const view = viewOfItem(delegate, it, layer, [], 'tuz');
  assert.equal('recovering' in view, false);
  // Butun durum: delege, gozlemci, taraf gozu (Kriz Masasinin baktigi delege profili), sunum kipi
  const { s, d, o, run, blue, fight } = woundScene({ ret: 0.5, days: 3 });
  fight();
  const full = buildFullState(s);
  assert.ok(JSON.stringify(full).includes('"recovering"'), 'Kriz Masasi alir');
  const { PUBLIC_VIEWER } = await import('../../public/js/store.js');
  for (const p of [d, o, { ...d, groupIds: [] }, PUBLIC_VIEWER]) {
    const text = JSON.stringify(filterStateFor(structuredClone(full), p));
    for (const k of ['"recovering"', '"woundedReturn"', '"airSuperiority"']) assert.equal(text.includes(k), false, `${p.role || 'sunum'} ${k}`);
  }
  run('session:balance', { patch: { airSuperiority: 1 } });
  const { tokens, ...rest } = s;
  void tokens;
  const back = sessionFromProject({ format: PROJECT_FORMAT, version: PROJECT_VERSION, ...JSON.parse(JSON.stringify(rest)) });
  assert.deepEqual(back.items.find((x) => x.id === blue.id).recovering, itemOf(s, blue.id).recovering, 'proje dosyasi tasir');
  assert.equal(back.balance.woundedReturn, 0.5);
  assert.equal(back.balance.airSuperiority, 1);
});

test('gizlilik: yalniz recovering degisen ogede delegenin kopyasi (updatedAt) degismez', () => {
  const { s, run, blue, fight } = woundScene({ ret: 0.5 });
  fight();
  const before = itemOf(s, blue.id).updatedAt;
  run('item:update', { id: blue.id, patch: { recovering: [{ typeId: itemOf(s, blue.id).forces[0].typeId, count: 3 }] } });
  assert.equal(itemOf(s, blue.id).updatedAt, before);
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

test('arayuz: denge panelinde iki yeni ayar TR+EN ve aciklama; elektronik harp karti, menzil etiketi ve halka', async () => {
  const panel = src('public/js/panels/war.js');
  for (const k of Object.keys(NEW_KEYS)) assert.match(panel, new RegExp(`\\{ key: '${k}', tr: '[^']+', en: '[^']+'`), k);
  assert.match(panel, /tr: 'Çatışmada hava üstünlüğü \(0 ya da 1\)', en: 'Air superiority in battle \(0 or 1\)'/);
  assert.match(panel, /tr: 'Yaralıların dönüş payı', en: 'Share of wounded who return'/);
  assert.match(panel, /t\('Çatışmada hava üstünlüğü 1 iken/);
  assert.match(panel, /cat\.fire === 'jammer'/);
  assert.match(panel, /t\('Karıştırma alanı \(km\)', 'Jamming area \(km\)'\)/);
  assert.match(src('public/js/render.js'), /cat\.fire === 'jammer' \? `\$\{pick\(u, 'name'\)\} \(\$\{t\('karıştırma alanı', 'jamming area'\)\}\)`/);
  assert.match(src('public/js/panels/forces.js'), /h\.readRow\(t\('Karıştırma alanı', 'Jamming area'\), fmtKm\(stats\.jamKm\)\)/);
  assert.match(src('public/js/icons.js'), /Z\('ew', 'Elektronik Harp', 'Electronic warfare'/);
  const { store } = await import('../../public/js/store.js');
  const battleUi = await import('../../public/js/battle.js');
  store.raw.unitTypes = [
    { id: 'u_ewewewew', name: 'EH', category: 'ew', scores: {}, multiplier: 1, rangeKm: 80 },
    { id: 'u_artartxx', name: 'Topçu', category: 'artillery', scores: {}, multiplier: 1, rangeKm: 25 },
  ];
  const stats = battleUi.forceStats({ forces: [{ typeId: 'u_ewewewew', count: 1 }, { typeId: 'u_artartxx', count: 4 }] });
  assert.equal(stats.jamKm, 80);
  assert.equal(stats.maxKm, 25, 'karistirma alani ates menzili sayilmaz');
  assert.equal(stats.supportKm, 25);
  store.raw.unitTypes = [];
});

test('arayuz: "Yaralılar döner (N)" onarim dugmesinin yaninda, baglanti yokken kapali (markWrite); gecmis etiketi iki dilli', async () => {
  const forces = src('public/js/panels/forces.js');
  assert.match(forces, /t\('Yaralılar döner \(\{n\}\)', 'Wounded return \(\{n\}\)', \{ n: fmtNum\(total\) \}\)/);
  assert.match(forces, /const button = markWrite\(el\('button\.btn\.sm', \{/);
  assert.match(forces, /op\('item:recover', \{ id: item\.id \}\)/);
  assert.match(forces, /el\('div\.insp-row-btns', \{\}, fix \? fix\.button : null, heal \? heal\.button : null\)/);
  assert.match(forces, /t\('İyileşen yaralılar', 'Recovering wounded'\)/);
  const log = await import('../../public/js/panels/log.js');
  assert.equal(log.actionLabel('item:recover', { t: 1, action: 'item:recover' }), 'yaralıları birliğe döndürdü');
  assert.match(src('public/js/panels/log.js'), /'item:recover': \['yaralıları birliğe döndürdü', 'returned the wounded to the unit'\]/);
  assert.match(src('public/js/panels/log.js'), /const WAR_ACTIONS = new Set\(\[[^\]]*'item:recover'/);
  const copy = await import('../../public/js/itemcopy.js');
  assert.ok(copy.WAR_HISTORY_FIELDS.includes('recovering'), 'kopyaya gecmez');
});

// Aksam birlesmesi: forces.js markWrite'i ice aktarmadan cagiriyordu; yarali kaydi olan ikonun Ozellikler paneli Kriz
// Masasinda "Panel gosterilemedi" hatasiyla aciliyordu (birim testleri paneli kurmuyordu). offline.js yardimcilarini cagiran
// her istemci modulu onlari ice aktarmali.
test('aksam birlesmesi: offline.js yardimcilarini cagiran her istemci modulu onlari ice aktarir', () => {
  const dir = new URL('../../public/js/', import.meta.url);
  const files = [];
  const walk = (u) => {
    for (const f of fs.readdirSync(u, { withFileTypes: true })) {
      const p = new URL(f.name + (f.isDirectory() ? '/' : ''), u);
      if (f.isDirectory()) walk(p);
      else if (f.name.endsWith('.js') && f.name !== 'offline.js') files.push(p);
    }
  };
  walk(dir);
  let checked = 0;
  for (const f of files) {
    const src = fs.readFileSync(f, 'utf8');
    const imported = new Set();
    for (const m of src.matchAll(/import\s*\{([^}]*)\}\s*from\s*'[^']*offline\.js'/g)) {
      for (const n of m[1].split(',')) imported.add(n.trim().split(/\s+as\s+/).pop());
    }
    for (const name of ['markWrite', 'markLocal', 'setOfflineDisabled', 'syncOfflineControls', 'offlineMenuItem', 'isLocalControl']) {
      if (new RegExp(`(?<![.\\w$])${name}\\(`).test(src.replace(/\/\/[^\n]*/g, ''))) {
        checked++;
        assert.ok(imported.has(name), `${f.pathname.split('/public/js/')[1]}: ${name} ice aktarilmamis`);
      }
    }
  }
  assert.ok(checked >= 5, 'tarama gercekten cagri buldu');
});
