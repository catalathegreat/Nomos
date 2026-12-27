// Genel denetim 8 Kasim 2026, savas maddeleri (docs/denetim/genel-2026-11-08/savas-depo.md, docs/build/genel-duzeltme-savas.md).
// Kurgusal Model BM kriz haritasi oyunu; savas mekanigi oyun dengesidir, kartlar gercek silah verisi degildir.
// Eski motorla kiyas: duzeltmelerden onceki commit'in (0e93e9b) shared/combat.js, strike.js ve units.js dosyalari git'ten gecici
// bir klasore yazilir ve yuklenir. git ya da o commit yoksa (zip kopyasi) kiyas testleri atlanir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  simulateBattle, detectionChance, CONTACT_KM, MAX_ROUNDS, MIN_ROUNDS, DEFAULT_ROUNDS, VETERANCY_LEVELS, MAX_VETERANCY,
  MAX_SENSOR_DETECTION, haversineKm, conditionEffects,
} from '../../shared/combat.js';
import {
  strikePlan, releasePoint, kmToRoute, STANDOFF_KM, OBSERVER_KM, DEFAULT_BALANCE, BALANCE_LIMITS, haversineKm as strikeKm,
} from '../../shared/strike.js';
import { detections } from '../../shared/intel.js';
import * as units from '../../shared/units.js';
import { LIMITS, VETERANCY_LEVELS as SCHEMA_LEVELS, VETERANCY_MAX } from '../../shared/schema.js';
import { narrow, overThreshold, fairInput, checkThreshold, terrainNote, rangeNote, flatNote, checkRangeNames } from '../yardimcilar/savas-esdeger.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const BASE_COMMIT = '0e93e9b';
const src = (rel) => readFileSync(path.join(ROOT, rel), 'utf8');

// --- Eski motor (duzeltmelerden onceki commit) ---
async function loadBase() {
  let dir = null;
  try {
    dir = mkdtempSync(path.join(tmpdir(), 'nomos-savas-'));
    writeFileSync(path.join(dir, 'package.json'), '{"type":"module"}');
    for (const f of ['combat.js', 'strike.js', 'units.js']) {
      const text = execFileSync('git', ['show', `${BASE_COMMIT}:shared/${f}`], { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] });
      writeFileSync(path.join(dir, f), text);
    }
    const combat = await import(pathToFileURL(path.join(dir, 'combat.js')).href);
    const strike = await import(pathToFileURL(path.join(dir, 'strike.js')).href);
    const unitsOld = await import(pathToFileURL(path.join(dir, 'units.js')).href);
    return { combat, strike, units: unitsOld };
  } catch {
    return null;
  } finally {
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
}
const base = await loadBase();
const noBase = base ? false : `git ya da ${BASE_COMMIT} commit'i yok: eski motorla kiyas atlandi`;

// --- Ortak yardimcilar ---
const KM = 111.19; // ekvatorda bir boylam derecesi
const card = (id, category, scores = {}, over = {}) => ({
  id, name: id, category, scores: { ...units.defaultScores(category), ...scores }, multiplier: 1, rangeKm: null, targets: null, ...over,
});
const lines = (spec) => Object.entries(spec).map(([typeId, count]) => ({ typeId, count }));
const factions = [{ id: 'fa', name: 'Alfa' }, { id: 'fb', name: 'Bravo' }];

// Tohumlu senaryo ureteci (denetimin fuzz betiginden): yalniz eski girdiler, SPEC-v6 alanlari yok. Kartlar eski motorun kategori
// listesinden kurulur: sona eklenen yeni kategori (SPEC-v8 2. asama karargah) senaryo dizisini kaydirmaz, eski motor onu bilmez
const CATEGORIES = (base ? base.units : units).UNIT_CATEGORIES;
function scenarioMaker(seed) {
  let s = seed >>> 0;
  const R = () => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return s / 4294967296; };
  const pick = (a) => a[Math.floor(R() * a.length)];
  const int = (lo, hi) => lo + Math.floor(R() * (hi - lo + 1));
  const makeTypes = () => CATEGORIES.map((c, i) => {
    const scores = {};
    for (const k of c.attrs) if (R() < 0.9) scores[k] = R() < 0.1 ? pick([0, 100]) : int(0, 100);
    const t = { id: `t${i}`, name: `${c.key}-tip`, category: c.key, scores };
    if (R() < 0.3) t.multiplier = pick([0.1, 0.5, 2, 5]);
    if (R() < 0.2) t.rangeKm = pick([0, 1, 50, 300]);
    if (R() < 0.15) t.targets = { infantry: R(), vehicle: R(), air: R(), sea: R() };
    return t;
  });
  const makeUnit = (id, types, side, at) => ({
    itemId: id, title: `Ikon ${id}`, factionId: side ? 'fb' : 'fa', lat: at.lat + (R() - 0.5) * 0.6, lng: at.lng + (R() - 0.5) * 0.6,
    lines: Array.from({ length: int(1, 3) }, () => ({ typeId: R() < 0.03 ? 'yok' : pick(types).id, count: pick([0, 1, 2, 5, 20, 100, 1000, int(1, 300)]) })),
  });
  const makeTerrain = (list) => {
    const out = {};
    for (const a of list) for (const b of list) {
      if (a.factionId === b.factionId || R() < 0.3) continue;
      const clear = R() < 0.6;
      out[`${a.itemId}|${b.itemId}`] = {
        available: R() < 0.95, ...(R() < 0.5 ? { distanceKm: R() * 40 } : {}),
        losClear: clear, losPartial: !clear && R() < 0.5, ...(R() < 0.5 ? { losShare: R() } : {}),
        elevA: int(0, 1500), elevB: int(0, 1500), slopeDeg: (R() - 0.5) * 30,
        ruggedA: R(), ruggedB: R(), urbanA: R() < 0.2, urbanB: R() < 0.2, waterA: R() < 0.05, waterB: R() < 0.05,
      };
    }
    return out;
  };
  return (i) => {
    const types = makeTypes();
    const A = Array.from({ length: int(1, 4) }, (_, k) => makeUnit(`a${k}`, types, 0, { lat: 36, lng: 36 }));
    const B = Array.from({ length: int(1, 4) }, (_, k) => makeUnit(`b${k}`, types, 1, { lat: 36.1, lng: 36.1 }));
    return {
      sides: [{ key: 'A', posture: pick(['attack', 'defend', 'dug_in', 'x']), units: A }, { key: 'B', posture: pick(['attack', 'defend', 'dug_in']), units: B }],
      unitTypes: types, factions: [{ id: 'fa', name: 'Kirmizi' }, { id: 'fb', name: 'Mavi' }],
      terrain: R() < 0.8 ? makeTerrain([...A, ...B]) : {}, rounds: pick([1, 3, 6, 20, 0, -3, 'x', null]), seed: i,
    };
  };
}

const isPosture = (n) => n.tr.startsWith('Duruş: ');

// --- 0. Yeni girdi yokken normal catisma eski motorla ayni ---

test('normal catisma: yeni girdi verilmeyen 3000 senaryoda rapor eski motorla ayni (yalniz etkisiz durus notu duser)', { skip: noBase }, () => {
  const make = scenarioMaker(20261108);
  let droppedPosture = 0;
  let renamed = 0;
  let threshold = 0;
  for (let i = 0; i < 3000; i++) {
    const input = fairInput(make(i), simulateBattle); // SPEC-v40 3
    const old = narrow(base.combat.simulateBattle(structuredClone(input)));
    const now = narrow(simulateBattle(structuredClone(input)));
    const { notes: oldNotes, ...oldRest } = old;
    const { notes: newNotes, ...newRest } = now;
    // SPEC-v8 1: summary.outcome ve gece denetimi bulgu 3-5 duzeltmeleri dar bicimde ayiklanir (test/savas-esdeger.js)
    if (overThreshold(old)) {
      checkThreshold(newRest, oldRest, `senaryo ${i}`);
      threshold += 1;
    } else if (JSON.stringify(newRest) !== JSON.stringify(oldRest)) assert.deepEqual(newRest, oldRest, `senaryo ${i}`);
    // Durus notu disindaki notlar ayni sirada; eski liste 40 sinirina takildiysa yeni listede yer acilmis olabilir
    // SPEC-v11 (analiz S-2, S-9): "Menzil disi kaldi" notu yan basina tek ve yeni metinle; S-10: kismi arazi notu cift
    // sayisini yazar. Iki not ailesi iki listeden de cikar, varligi ayrica aranir
    const skip = (n) => isPosture(n) || terrainNote(n) || rangeNote(n) || flatNote(n);
    const a = oldNotes.filter((n) => !skip(n));
    const b = newNotes.filter((n) => !skip(n));
    assert.equal(newNotes.some(flatNote), oldNotes.some(flatNote), `senaryo ${i}: arazi notu`);
    if (oldNotes.length < 40) assert.equal(newNotes.some(rangeNote), oldNotes.some(rangeNote), `senaryo ${i}: menzil notu`);
    // inceleme M-11: menzil disi kalan satirlarin kimligi de ayni
    if (oldNotes.length < 40) checkRangeNames(assert, newNotes, oldNotes, `senaryo ${i}`);
    assert.deepEqual(b.slice(0, a.length), a, `senaryo ${i} notlar`);
    if (oldNotes.length < 40) assert.equal(b.length, a.length, `senaryo ${i} not sayisi`);
    // Kalan durus notu eskisinde de vardi ("tahkimli mevzide" -> "mevzide")
    const oldPosture = oldNotes.filter(isPosture);
    for (const n of newNotes.filter(isPosture)) {
      const was = n.tr.replace(' mevzide,', ' tahkimli mevzide,');
      if (was !== n.tr) renamed += 1;
      assert.ok(oldPosture.some((o) => o.tr === was && o.en === n.en), `senaryo ${i}: ${n.tr}`);
    }
    droppedPosture += oldPosture.length - newNotes.filter(isPosture).length;
  }
  assert.ok(droppedPosture > 0, 'etkisiz durus notlari dusmeli');
  assert.ok(renamed > 0, 'mevzide adi kullanilmali');
  assert.ok(threshold <= 3000 * 0.05, `esik ayiklamasi: ${threshold}`);
});

// --- 1. Cephane: catisma icinde atesi azaltmaz, sonraki catisma icindir ---

test('cephane: catisma icinde atesi azaltmaz; harcanan ammoAfter sonraki catismada atesi keser (belgelenen davranis)', () => {
  const types = [card('how', 'artillery', {}, { rangeKm: 30 }), card('rad', 'radar', { detection: 100 }), card('inf', 'infantry', {}, { targets: { infantry: 0, vehicle: 0, air: 0, sea: 0 } })];
  const fight = (ammo) => simulateBattle({
    sides: [
      { key: 'A', posture: 'attack', units: [{ itemId: 'a', title: 'Topcu', factionId: 'fa', lat: 0, lng: 0, lines: lines({ how: 6, rad: 1 }), ammo }] },
      { key: 'B', posture: 'defend', units: [{ itemId: 'b', title: 'Hedef', factionId: 'fb', lat: 0, lng: 20 / KM, lines: lines({ inf: 3000 }) }] },
    ],
    unitTypes: types, factions, rounds: 20, seed: 5,
  });
  const r = fight(12);
  const shooter = r.sides[0].units[0];
  assert.equal(shooter.ammoAfter, 0, 'butun cephane harcandi');
  assert.equal(r.roundsLog.filter((x) => x.events.length).length, 20, 'yine de 20 turun hepsinde ates etti');
  // Sonraki catisma ammoAfter ile baslar: cephane 0 olan obus ates etmez
  const next = fight(shooter.ammoAfter);
  assert.equal(next.sides[1].units[0].lines[0].lost, 0);
  assert.ok(next.notes.some((n) => n.tr.startsWith('Cephanesiz:')));
  // Belgeler ve arayuz bunu soyler
  assert.match(src('docs/tr/KILAVUZ.md'), /sonraki çatışmayı etkiler/);
  assert.match(src('docs/en/MANUAL.md'), /affects the next battle/);
  assert.match(src('public/js/panels/forces.js'), /sonraki çatışmayı etkiler/);
  assert.match(src('public/js/battle.js'), /sonraki çatışmayı etkiler/);
});

// --- 2. Durus notu ---

test('durus notu: yalniz durusun isledigi yanda ve "mevzide" adiyla', () => {
  const types = [card('inf', 'infantry'), card('ship', 'warship', {}, { rangeKm: 30 }), card('tank', 'tank')];
  const fight = (b, postureB, km = 2, a = { inf: 300 }) => simulateBattle({
    sides: [
      { key: 'A', posture: 'attack', units: [{ itemId: 'a', title: 'Kirmizi', factionId: 'fa', lat: 0, lng: 0, lines: lines(a) }] },
      { key: 'B', posture: postureB, units: [{ itemId: 'b', title: 'Mavi', factionId: 'fb', lat: 0, lng: km / KM, lines: lines(b) }] },
    ],
    unitTypes: types, factions, rounds: 3, seed: 3,
  });
  const posture = (r) => r.notes.filter(isPosture);
  // Piyade mevzide: not var, eski "tahkimli" adi yok
  const dug = posture(fight({ inf: 300 }, 'dug_in'));
  assert.equal(dug.length, 1);
  assert.equal(dug[0].tr, 'Duruş: Bravo mevzide, aldığı kayıp %30 azaldı.');
  assert.equal(dug[0].en, 'Posture: Bravo dug in, losses reduced by 30%.');
  assert.equal(posture(fight({ inf: 300 }, 'defend')).length, 1);
  // Yalniz gemiden olusan yan: durus gemiye islemez, not yok
  assert.deepEqual(posture(fight({ ship: 3 }, 'dug_in', 10, { ship: 3 })), []);
  // Birbirine ulasamayan yanlar: kayip yok, durus notu da yok
  const apart = fight({ inf: 300 }, 'dug_in', 300);
  assert.equal(apart.summary.text, 'Kayıp olmadı: birlikler birbirine ulaşamadı.');
  assert.deepEqual(posture(apart), []);
  // v19: motor dort dosyaya bolundu; metin hicbirinde yok
  for (const rel of ['shared/combat.js', 'shared/combat-tables.js', 'shared/combat-factors.js', 'shared/combat-report.js']) {
    assert.ok(!src(rel).includes('tahkimli mevzide'), rel);
  }
});

// --- 3. Onizleme cephanesiz onleme ucagini savunucu saymaz ---

const strikeTypes = [
  card('jet', 'fighter', { stealth: 0 }), card('sam', 'sam', { detection: 100 }, { rangeKm: 60 }), card('mp', 'manpads', {}, { rangeKm: 5 }),
  card('rad', 'radar', { detection: 100 }), card('how', 'artillery', {}, { rangeKm: 40 }), card('inf', 'infantry'),
];
const icon = (id, factionId, km, forces, extra = {}) => ({
  id, factionId, type: 'marker', title: id, geometry: { type: 'Point', coordinates: [km / KM, 0] }, forces: lines(forces), ...extra,
});
const strikeRelations = { 'fa|fb': 'hostile' };

test('uzaktan vurus plani: cephane 0 olan onleme ucagi kalkmaz, MANPADS ates etmez; SAM gorur ama ates etmez; cephanesiz vuran bildirilir', () => {
  // Yakindan saldiri: MANPADS da ucusa ulasir, cephane kurali onu da kapsar
  const plan = (items, shooterIds = ['bomber']) => strikePlan({ items, unitTypes: strikeTypes, relations: strikeRelations, shooterIds, targetId: 't', approach: 'close' });
  const items = (extra) => [
    icon('bomber', 'fa', 0, { jet: 4 }), icon('t', 'fb', 300, { inf: 100 }),
    icon('cap', 'fb', 150, { jet: 6 }, extra), icon('ad', 'fb', 200, { sam: 2, mp: 5, rad: 1 }, extra),
  ];
  const full = plan(items({}));
  assert.deepEqual(full.defenders.map((d) => [d.item.id, d.fighters, !!d.dry]), [['cap', true, false], ['ad', false, false]]);
  const empty = plan(items({ ammo: 0 }));
  assert.deepEqual(empty.defenders.map((d) => d.item.id), ['ad'], 'cephanesiz onleme ucagi listede yok');
  assert.deepEqual(empty.defenders[0].rows.map((r) => r.typeId), ['sam', 'rad'], 'MANPADS dusuyor, SAM ve radar gormeye devam ediyor');
  assert.equal(empty.defenders[0].dry, true);
  assert.deepEqual(plan(items({ ammo: 1 })).defenders.map((d) => d.item.id), ['cap', 'ad'], 'cephane 1 yeter');
  const dryShooter = plan([icon('art', 'fa', 0, { how: 4 }, { ammo: 0 }), icon('t', 'fb', 20, { inf: 100 })], ['art']);
  assert.equal(dryShooter.shooters[0].dry, true);
  assert.equal(plan([icon('art', 'fa', 0, { how: 4 }), icon('t', 'fb', 20, { inf: 100 })], ['art']).shooters[0].dry, undefined);
});

test('uzaktan vurus: cephanesiz onleme ikonunu plana koymamak motorun sonucunu degistirmez (onizleme = motor)', () => {
  const items = [icon('bomber', 'fa', 0, { jet: 4 }), icon('t', 'fb', 300, { inf: 100 }), icon('cap', 'fb', 150, { jet: 6 }, { ammo: 0 })];
  const input = (defenders) => ({
    mode: 'strike', approach: 'standoff',
    sides: [
      { key: 'A', posture: 'attack', units: [{ itemId: 'bomber', title: 'bomber', factionId: 'fa', lat: 0, lng: 0, lines: lines({ jet: 4 }) }] },
      { key: 'B', posture: 'defend', units: [
        { itemId: 't', title: 't', factionId: 'fb', lat: 0, lng: 300 / KM, lines: lines({ inf: 100 }) },
        ...defenders.map((d) => ({ itemId: d.item.id, title: d.item.id, factionId: 'fb', lat: 0, lng: 150 / KM, lines: d.rows, role: 'screen', ammo: d.item.ammo })),
      ] },
    ],
    // Iki girdi de yeni girdili (conditions): cephanesiz ikon tek basina raporu yeni girdili yapip kayip turlerini
    // (SPEC-v8 2. asama) yalniz bir yana yazdirmasin
    unitTypes: strikeTypes, factions, rounds: 3, seed: 9, conditions: {},
  });
  const plan = strikePlan({ items, unitTypes: strikeTypes, relations: strikeRelations, shooterIds: ['bomber'], targetId: 't' });
  assert.equal(plan.defenders.length, 0);
  // Eski plan cephanesiz ikonu koyardi: motor onu yerde birakir, kayiplar ayni kalir
  const oldStyle = simulateBattle(input([{ item: items[2], rows: lines({ jet: 6 }) }]));
  const now = simulateBattle(input(plan.defenders));
  assert.ok(oldStyle.notes.some((n) => n.tr.includes('uçaklar kalkmadı')));
  assert.equal(JSON.stringify(now.sides[0]), JSON.stringify(oldStyle.sides[0]));
  assert.equal(JSON.stringify(now.sides[1].units[0]), JSON.stringify(oldStyle.sides[1].units[0]));
});

// --- 4. Yakindan saldirinin ozeti ---

test('vurus ozeti: yakindan ucak saldirisi "yakindan saldirdi", uzaktan ve topcu "uzaktan vurdu"', () => {
  const types = [card('jet', 'fighter', { stealth: 0 }), card('how', 'artillery', {}, { rangeKm: 40 }), card('inf', 'infantry')];
  const run = (spec, approach) => simulateBattle({
    mode: 'strike', approach,
    sides: [
      { key: 'A', posture: 'attack', units: [{ itemId: 'a', title: 'A', factionId: 'fa', lat: 0, lng: 0, lines: lines(spec) }] },
      { key: 'B', posture: 'defend', units: [{ itemId: 't', title: 'Tabur', factionId: 'fb', lat: 0, lng: 20 / KM, lines: lines({ inf: 200 }) }] },
    ],
    unitTypes: types, factions, rounds: 1, seed: 4,
  });
  const close = run({ jet: 4 }, 'close').summary;
  assert.match(close.text, /^Alfa, Tabur hedefine yakından saldırdı: /);
  assert.match(close.textEn, /^Alfa attacked Tabur at close range: /);
  for (const approach of ['standoff', 'sead']) {
    const s = run({ jet: 4 }, approach).summary;
    assert.match(s.text, /^Alfa, Tabur hedefini uzaktan vurdu: /, approach);
    assert.match(s.textEn, /^Alfa struck Tabur from afar: /, approach);
  }
  assert.match(run({ how: 4 }, 'close').summary.text, /uzaktan vurdu/, 'topcu her kipte uzaktan atar');
});

// --- 5. Birakma noktasi buyuk daire uzerinde ---

test('birakma noktasi: ucus yayinin uzerinde ve hedefe tam STANDOFF km; 180. boylami gecen yol ussun dunya kopyasinda', () => {
  const routes = [
    [{ lat: 70, lng: -30 }, { lat: 55, lng: 40 }], // denetimde 51,6 km ve 28 km sapma
    [{ lat: 60, lng: 0 }, { lat: 60, lng: 40 }],
    [{ lat: 34, lng: 30 }, { lat: 33, lng: 35.5 }],
    [{ lat: -40, lng: 150 }, { lat: -35, lng: -120 }],
  ];
  for (const [from, to] of routes) {
    for (const km of [STANDOFF_KM, 70, 150]) {
      const p = releasePoint(from, to, km);
      assert.ok(Math.abs(strikeKm(p, to) - km) < 0.01, `${JSON.stringify(from)} hedefe ${strikeKm(p, to)}`);
      assert.ok(kmToRoute(p, from, to) < 0.01, 'yayin uzerinde');
    }
  }
  const near = { lat: 0, lng: 0.1 };
  assert.deepEqual(releasePoint({ lat: 0, lng: 0 }, near), { lat: 0, lng: 0 }, 'us menzil icindeyse ussunden atar');
  const wrap = releasePoint({ lat: 10, lng: 170 }, { lat: 12, lng: -170 });
  assert.ok(wrap.lng > 180 && wrap.lng < 190, `ussun kopyasinda: ${wrap.lng}`);
});

test('birakma noktasi: normal catisma degismez, uzaktan vurusta beklenen kucuk fark (yay ucundaki SAM artik ucusu goruyor)', { skip: noBase }, () => {
  const from = { lat: 70, lng: -30 };
  const to = { lat: 55, lng: 40 };
  const oldPoint = base.strike.releasePoint(from, to, STANDOFF_KM);
  const newPoint = releasePoint(from, to, STANDOFF_KM);
  assert.ok(strikeKm(oldPoint, to) > 51 && kmToRoute(oldPoint, from, to) > 28, 'eski nokta kayikti');
  assert.ok(Math.abs(strikeKm(newPoint, to) - STANDOFF_KM) < 0.01);
  // Bolgesel olcekte fark kucuk: Dogu Akdeniz rotasinda iki nokta arasi 1,5 km'nin altinda
  const med = [{ lat: 34, lng: 30 }, { lat: 33, lng: 35.5 }];
  assert.ok(strikeKm(base.strike.releasePoint(...med), releasePoint(...med)) < 1.5);
  // Ucusun gercek donus noktasinin 4 km ilerisinde, menzili 6 km olan SAM: yeni yol onu kapsar, eski yol kapsamazdi
  const sam = releasePoint(from, to, STANDOFF_KM - 4);
  const types = [card('jet', 'fighter', { stealth: 0 }, { rangeKm: 5000 }), card('sam', 'sam', { detection: 100 }, { rangeKm: 6 }), card('inf', 'infantry')];
  const items = [
    { id: 'base', factionId: 'fa', type: 'marker', geometry: { type: 'Point', coordinates: [from.lng, from.lat] }, forces: lines({ jet: 4 }) },
    { id: 't', factionId: 'fb', type: 'marker', geometry: { type: 'Point', coordinates: [to.lng, to.lat] }, forces: lines({ inf: 100 }) },
    { id: 'samx', factionId: 'fb', type: 'marker', geometry: { type: 'Point', coordinates: [sam.lng, sam.lat] }, forces: lines({ sam: 3 }) },
  ];
  const args = { items, unitTypes: types, relations: strikeRelations, shooterIds: ['base'], targetId: 't' };
  assert.deepEqual(strikePlan(args).defenders.map((d) => d.item.id), ['samx']);
  assert.deepEqual(base.strike.strikePlan(args).defenders.map((d) => d.item.id), []);
});

// --- 6. Istihbarat taramasi ---

test('istihbarat: tek gizli ucak 500 tanki saklamaz; yalniz gizli satirli ikonda tur basina gorulme sansi yazilir', () => {
  const unitTypes = [
    card('rad', 'radar', { detection: 60 }, { rangeKm: 200 }), card('tank', 'tank'), card('ghost', 'fighter', { stealth: 95 }),
    card('jet', 'fighter', { stealth: 70 }), card('drone', 'drone', { detection: 100 }),
  ];
  const at = (id, factionId, km, forces) => ({ id, factionId, type: 'marker', geometry: { type: 'Point', coordinates: [km / KM, 0] }, forces: lines(forces) });
  const facs = [{ id: 'f1' }, { id: 'f2' }];
  const rel = { 'f1|f2': 'hostile' };
  const scan = (items) => detections({ items, unitTypes, factions: facs, relations: rel });
  const tanks = at('arm', 'f2', 40, { tank: 500 });
  assert.deepEqual(scan([at('r', 'f1', 0, { rad: 1 }), tanks]), [{ factionId: 'f1', itemId: 'arm', by: 'r', km: 40 }]);
  const mixed = at('arm', 'f2', 40, { tank: 500, ghost: 1 });
  assert.deepEqual(scan([at('r', 'f1', 0, { rad: 1 }), mixed]), [{ factionId: 'f1', itemId: 'arm', by: 'r', km: 40 }], 'kesin gorulur, chance yok');
  // Yalniz gizli ucak: fark 70 - 60 = 10, motorda tur basina %25
  const jets = scan([at('r', 'f1', 0, { rad: 1 }), at('j', 'f2', 40, { jet: 4 })]);
  assert.ok(Math.abs(detectionChance(10) - 0.25) < 1e-9);
  assert.deepEqual(jets, [{ factionId: 'f1', itemId: 'j', by: 'r', km: 40, chance: 0.25 }]);
  assert.deepEqual(scan([at('r', 'f1', 0, { rad: 1 }), at('g', 'f2', 40, { ghost: 4 })]), [], 'fark 15 ve ustu gorulmez');
  // IHA ucagi goremez ama yanindaki tanki gorur
  assert.deepEqual(scan([at('d', 'f1', 0, { drone: 1 }), at('j', 'f2', 40, { jet: 4 })]), []);
  assert.deepEqual(scan([at('d', 'f1', 0, { drone: 1 }), at('j', 'f2', 40, { jet: 4, tank: 1 })]).map((x) => x.itemId), ['j']);
  assert.match(src('public/js/panels/war.js'), /adım başına görülme şansı/);
});

// --- 7. Kopyalanmis sabitler tek kaynaktan ---

test('sabitler tek kaynaktan: tur sinirlari, deneyim adlari, denge tablosu, dunya yaricapi, gozcu mesafesi', () => {
  assert.deepEqual([MIN_ROUNDS, DEFAULT_ROUNDS, MAX_ROUNDS], [units.MIN_ROUNDS, units.DEFAULT_ROUNDS, units.MAX_ROUNDS]);
  assert.deepEqual([MIN_ROUNDS, DEFAULT_ROUNDS, MAX_ROUNDS], [1, 6, 20]);
  assert.deepEqual(VETERANCY_LEVELS.map((x) => [x.tr, x.en]), SCHEMA_LEVELS.map((x) => [x.label, x.labelEn]));
  assert.equal(MAX_VETERANCY, VETERANCY_MAX);
  assert.equal(haversineKm, strikeKm);
  assert.equal(CONTACT_KM, OBSERVER_KM);
  assert.equal(MAX_SENSOR_DETECTION, 200);
  assert.equal(conditionEffects({ time: 'night' }).standoff, 0.9);
  // Istemci kopyalari silindi: degerler shared dosyalardan ice aktariliyor
  const battle = src('public/js/battle.js');
  assert.ok(!/const MAX_ROUNDS = |const DEFAULT_ROUNDS = |interceptKm: 200|function distanceKm/.test(battle), 'battle.js kopyasi kalmamali');
  assert.match(battle, /BALANCE_DEFAULTS = NEW_SESSION_BALANCE;/); // SPEC-v40 3: yeni komitenin dengesi, shared/schema.js
  assert.match(battle, /MISSILE_CATEGORIES, BALANCE_LIMITS/);
  const forces = src('public/js/panels/forces.js');
  assert.ok(!/'Tecrübeli', 'Trained'|const MAX_LINES = 60/.test(forces), 'forces.js kopyasi kalmamali');
  assert.equal(LIMITS.forceLines, 60);
  assert.ok(!/const MAX_SENSOR_DETECTION/.test(src('shared/intel.js')));
  assert.ok(!/NIGHT_STANDOFF = 0\.9/.test(src('shared/civil.js')));
  assert.equal(DEFAULT_BALANCE.interceptKm, 200);
  assert.deepEqual(BALANCE_LIMITS.ammoUse, [0, 3]);
});

// --- 8. Belgeler ---

test('README, kilavuz ve BENI OKU guncel: durus adi, sozlesme listesi, Node surumu', () => {
  const readme = src('README.md');
  const manual = src('docs/tr/KILAVUZ.md') + '\n' + src('docs/en/MANUAL.md');
  assert.ok(!readme.includes('tahkimli)'), 'durus adi Mevzide');
  assert.ok(!manual.includes('tahkimli)'), 'durus adi Mevzide');
  assert.match(manual, /taarruz, savunma, mevzide/);
  const dev = src('docs/tr/GELISTIRME.md');
  for (const v of ['SPEC.md', 'SPEC-v36.md', 'SPEC-v47.md']) assert.ok(dev.includes(v), v);
  assert.match(readme, /Node\.js 22\.15/);
  assert.ok(!readme.includes('Node.js 20 ya da üstü'));
  if (existsSync(path.join(ROOT, 'BENİ OKU.txt'))) assert.match(src('BENİ OKU.txt'), /Node\.js/);
});
