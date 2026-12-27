// SPEC-v6 motor testleri (docs/SPEC-v6.md 2): tahkimat, cephane, ikmal, deneyim, gece ve hava, onarim, denge, sivil tahmin,
// istihbarat taramasi. Kurgusal MUN kriz oyunu: kartlar oyun dengesi icindir. Motor ve yardimcilar gercektir, arazi yoktur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  simulateBattle, ammoFactor, fortReduction, veterancyFactor, repairableOf, conditionEffects, conditionNotes, normalizeConditions,
  sightFactor, DEFAULT_BALANCE, normalizeBalance, AMMO_USE, REPAIR_SHARE, VETERANCY_LEVELS, CUT_OFF_FIRE,
} from '../../shared/combat.js';
import { strikePlan, releaseKm, standoffHit, BALANCE_LIMITS, STANDOFF_KM, SEAD_KM, INTERCEPT_KM } from '../../shared/strike.js';
import {
  civilianEstimate, newsText, formatGameDate, populationFactor, placeList, placeNear, FX_CIVILIAN, CIVILIANS_PER_POWER, URBAN_MIN,
} from '../../shared/civil.js';
import { detections } from '../../shared/intel.js';
import { defaultScores } from '../../shared/units.js';
import { scenarios } from '../yardimcilar/savas-senaryo.js';

const KM = 111.19; // ekvatorda bir boylam derecesi
const card = (id, category, scores = {}, over = {}) => ({
  id, name: id, category, scores: { ...defaultScores(category), ...scores }, multiplier: 1, rangeKm: null, targets: null, ...over,
});
const lines = (spec) => Object.entries(spec).map(([typeId, count]) => ({ typeId, count }));
const unit = (itemId, km, spec, extra = {}) => ({
  itemId, title: itemId, factionId: `f${itemId}`, lat: 0, lng: km / KM, lines: lines(spec), ...extra,
});
// Hedef: ates etmeyen dev piyade. Kayip gelen atesle dogrusal kalir, karsilik yok: carpanlar oran olarak okunur
const NO_TARGETS = { infantry: 0, vehicle: 0, air: 0, sea: 0 };
const types = [
  card('inf', 'infantry'),
  card('dummy', 'infantry', {}, { targets: NO_TARGETS }),
  card('dummytank', 'tank', {}, { targets: NO_TARGETS }),
  card('art', 'artillery'),
  card('jet', 'fighter', { stealth: 0 }),
  card('bomb', 'bomber', { stealth: 0 }),
  card('sam', 'sam', { detection: 100 }),
  card('rad', 'radar', { detection: 100 }),
  card('mp', 'manpads', { detection: 50 }),
  card('tank', 'tank'),
  card('ship', 'warship', { detection: 60 }),
  card('sub', 'submarine', { stealth: 90 }),
  card('drone', 'drone', { detection: 80, stealth: 0 }),
  card('ghost', 'fighter', { stealth: 60 }),
];
const run = (a, b, opts = {}) => simulateBattle({
  ...(opts.mode ? { mode: opts.mode, approach: opts.approach } : {}),
  sides: [{ key: 'A', posture: opts.postureA || 'attack', units: a }, { key: 'B', posture: opts.postureB || 'defend', units: b }],
  unitTypes: opts.unitTypes || types,
  factions: [{ id: 'fa', name: 'Alfa' }, { id: 'fb', name: 'Bravo' }],
  rounds: opts.rounds ?? 1,
  seed: opts.seed ?? 11,
  ...(opts.conditions ? { conditions: opts.conditions } : {}),
  ...(opts.balance ? { balance: opts.balance } : {}),
});
const lost = (r, side) => r.sides[side].units.filter((u) => !u.role).flatMap((u) => u.lines).reduce((n, l) => n + l.lost, 0);
const unitOf = (r, id) => r.sides.flatMap((s) => s.units).find((u) => u.itemId === id);
const noteOf = (r, text) => r.notes.find((n) => n.tr.includes(text));
const BIG = 1000000;
// A'nin B'ye verdigi kayip: attacker ikonu "a", hedef "b" (ates etmez). extraA / extraB ikonun yeni alanlari
const caused = (spec, km, opts = {}, extraA = {}, extraB = {}) => lost(run([unit('a', 0, spec, extraA)], [unit('b', km, { dummy: BIG }, extraB)], opts), 1);
// SAM'in dusurdugu ucak: ucaklar 40 km'deki dev hedefe gider, yoldaki SAM onlara ates eder, yan kirilmaz. 10 tohum toplami
const flak = (conditions, balance) => {
  let sum = 0;
  for (let seed = 1; seed <= 10; seed++) {
    sum += lost(run([unit('a', 0, { jet: 300 })], [unit('b', 30, { sam: 20, rad: 1 }), unit('c', 40, { dummy: BIG })], { conditions, balance, seed }), 0);
  }
  return sum;
};
const near = (actual, expected, tol, msg) => assert.ok(Math.abs(actual - expected) <= tol, `${msg}: ${actual} beklenen ${expected} +-${tol}`);

// --- Kimlik: yeni girdi yoksa ya da notr ise sonuc ayni ---

// Kucuk rastgele senaryo ureteci (belirlenimci, test/savas-senaryo.js). Tam karsilastirma git HEAD motoruyla
// docs/build/v6-motor.md'de anlatildi; 9 Kasim motor kopyasiyla karsilastirma test/v8-esdeger.test.js'te

function stripAdded(report) {
  const r = structuredClone(report);
  delete r.conditions;
  for (const side of r.sides) {
    delete side.captor; // SPEC-v8 2. asama: esirleri alan faction, yalniz yeni girdili raporda
    for (const u of side.units) {
      delete u.ammoBefore;
      delete u.ammoAfter;
      delete u.veteranGain;
      delete u.withdrew; // SPEC-v8 2: kirilan yanin cekilen birimi, yalniz yeni girdili raporda
      for (const l of u.lines) {
        delete l.damaged;
        // SPEC-v8 2. asama: kayip turleri yalniz yeni girdili raporda (kaybi bolmekle kalir)
        delete l.killed;
        delete l.wounded;
        delete l.captured;
        delete l.crew; // SPEC-v46 Y1: yitirilen aracin murettebati
      }
    }
  }
  // atisin gercek hasari (dmg, gelistirme plani 16) yalniz yeni girdili raporda yazilir
  // Sinirin disinda kalan atislarin hasar ozeti (rest) de yalniz yeni girdili raporda (combat-report.js replayRound withDmg).
  // v21 duzeltmesinden sonra (yerdeki kamikaze stogu hedef, gemi yakin savunmasiyla ates eder) bir senaryo siniri asti
  for (const round of (r.replay && r.replay.rounds) || []) {
    delete round.rest;
    for (const shot of round.shots || []) delete shot.dmg;
  }
  r.notes = r.notes.filter((n) => !n.tr.startsWith('Cephane: '));
  return r;
}

test('kimlik: notr yeni girdiler (gunduz, acik, varsayilan denge, tam cephane) sonucu degistirmez; girdi yoksa ek rapor alani yok', () => {
  const list = scenarios(400);
  assert.equal(new Set(list.map((x) => JSON.stringify(x))).size, 400, 'senaryolar birbirinden farkli');
  for (const input of list) {
    const plain = simulateBattle(structuredClone(input));
    assert.ok(!('conditions' in plain), 'yeni girdi yoksa rapor kosul yazmaz');
    assert.ok(!plain.notes.some((n) => /^(Tahkimat|Cephane|İkmal|Deneyim|Gece|Yağmur|Sis|Fırtına)/.test(n.tr)), 'yeni girdi yoksa v6 notu yok');
    const neutral = structuredClone(input);
    neutral.conditions = { time: 'day', weather: 'clear' };
    neutral.balance = { ...DEFAULT_BALANCE };
    for (const side of neutral.sides) for (const u of side.units) Object.assign(u, { fort: '', ammo: 100, cutOff: false, veterancy: 0 });
    const out = simulateBattle(neutral);
    assert.deepEqual(out.conditions, { time: 'day', weather: 'clear' });
    assert.deepEqual(stripAdded(out), stripAdded(plain));
  }
});

test('belirlenimcilik: ayni v6 girdisi ayni raporu verir', () => {
  const input = () => [[unit('a', 0, { inf: 300, art: 10 }, { ammo: 20, veterancy: 2, cutOff: true })], [unit('b', 3, { inf: 400, tank: 10 }, { fort: 'network' })]];
  const opts = { rounds: 6, conditions: { time: 'night', weather: 'rain' }, balance: { lossRate: 1.5, trench: 0.3 } };
  assert.deepEqual(run(...input(), opts), run(...input(), opts));
});

// --- Tahkimat ---

test('tahkimat: siper gelen atisi yuzde 25, savunma agi yuzde 40 keser; dogrudan ve dolayli atista; durusla carpimsal', () => {
  const base = caused({ inf: 20000 }, 2);
  near(caused({ inf: 20000 }, 2, {}, {}, { fort: 'trench' }) / base, 0.75, 0.01, 'siper, dogrudan');
  near(caused({ inf: 20000 }, 2, {}, {}, { fort: 'network' }) / base, 0.6, 0.01, 'ag, dogrudan');
  const art = caused({ art: 3000 }, 20);
  assert.ok(art > 500, 'topcu ates ediyor');
  near(caused({ art: 3000 }, 20, {}, {}, { fort: 'trench' }) / art, 0.75, 0.01, 'siper, dolayli');
  const dug = caused({ inf: 20000 }, 2, { postureB: 'dug_in' });
  near(caused({ inf: 20000 }, 2, { postureB: 'dug_in' }, {}, { fort: 'trench' }) / dug, 0.75, 0.01, 'durusla carpimsal');
  near(dug / base, 0.7 / 0.85, 0.01, 'durus ayni kalir');
  // Oran denge ayarindan gelir; bilinmeyen tahkimat yok sayilir
  near(caused({ inf: 20000 }, 2, { balance: { trench: 0.5 } }, {}, { fort: 'trench' }) / base, 0.5, 0.01, 'balance.trench');
  assert.equal(caused({ inf: 20000 }, 2, {}, {}, { fort: 'castle' }), base);
  assert.equal(fortReduction('trench'), 0.25);
  assert.equal(fortReduction('network', { network: 0.9 }), 0.8, 'sinir');
  assert.equal(fortReduction(''), 0);
});

test('tahkimat: uzaktan vurusa ve hava atesine karsi da gecerli, notu iki dilli', () => {
  const strike = (fort) => run([unit('a', 0, { jet: 400 })], [unit('b', 200, { dummy: BIG }, fort ? { fort } : {})], { mode: 'strike', approach: 'standoff' });
  const open = lost(strike(''), 1);
  assert.ok(open > 300, 'ucak vuruyor');
  near(lost(strike('trench'), 1) / open, 0.75, 0.01, 'uzaktan vurus');
  near(lost(strike('network'), 1) / open, 0.6, 0.01, 'uzaktan vurus, ag');
  const air = caused({ jet: 2000 }, 50);
  near(caused({ jet: 2000 }, 50, {}, {}, { fort: 'network' }) / air, 0.6, 0.01, 'normal catismada hava atesi');
  const n = noteOf(strike('trench'), 'Tahkimat:');
  assert.ok(n && n.tr.includes('siperde') && n.tr.includes('%25'), n && n.tr);
  assert.ok(n.en.startsWith('Fortification:') && n.en.includes('25%'));
  const m = noteOf(strike('network'), 'Tahkimat:');
  assert.ok(m.tr.includes('savunma ağında') && m.tr.includes('%40') && m.en.includes('40%'));
});

// --- Cephane ---

test('cephane: 30 ve ustu tam, altinda dogrusal; 0da dogrudan ates 0,25, fuze, mermi ve ucak 0', () => {
  assert.equal(ammoFactor(100, 'direct'), 1);
  assert.equal(ammoFactor(30, 'indirect'), 1);
  assert.equal(ammoFactor(undefined, 'air'), 1, 'yoksa 100');
  assert.equal(ammoFactor(15, 'direct'), 0.625);
  assert.equal(ammoFactor(0, 'direct'), 0.25);
  assert.equal(ammoFactor(15, 'indirect'), 0.5);
  assert.equal(ammoFactor(0, 'aa'), 0);
  assert.equal(ammoFactor(0, 'air'), 0);
  assert.equal(ammoFactor(-20, 'direct'), 0.25, 'alt sinir');
  assert.equal(ammoFactor(0, 'sensor'), 1, 'radar cephane kullanmaz');
  const base = caused({ inf: 20000 }, 2);
  near(caused({ inf: 20000 }, 2, {}, { ammo: 15 }) / base, 0.625, 0.01, 'dogrudan, %15');
  near(caused({ inf: 20000 }, 2, {}, { ammo: 0 }) / base, 0.25, 0.01, 'dogrudan, %0');
  assert.equal(caused({ inf: 20000 }, 2, {}, { ammo: 30 }), base, '%30 tam');
  const art = caused({ art: 3000 }, 20);
  near(caused({ art: 3000 }, 20, {}, { ammo: 15 }) / art, 0.5, 0.01, 'dolayli, %15');
  const dry = run([unit('a', 0, { art: 3000 }, { ammo: 0 })], [unit('b', 20, { dummy: BIG })]);
  assert.equal(lost(dry, 1), 0, 'cephanesiz topcu ates etmez');
  const n = noteOf(dry, 'Cephanesiz:');
  assert.ok(n && n.tr.includes('ateş edemedi') && n.en.startsWith('Out of ammunition:'), 'iki dilli not');
  assert.ok(!('ammoAfter' in unitOf(dry, 'a')), 'ates etmeyen ikona cephane yazilmaz');
  const low = noteOf(run([unit('a', 0, { inf: 100 }, { ammo: 10 })], [unit('b', 2, { dummy: 100 })]), 'Cephane az:');
  assert.ok(low && low.tr.includes('%10') && low.en.includes('10%'));
});

test('cephane: her ates ettigi tur ikonun cephanesi duser, en cok tuketen satira gore, balance.ammoUse ile; 0 altina inmez', () => {
  const after = (spec, extraA = {}, opts = {}) => unitOf(run([unit('a', 0, spec, extraA)], [unit('b', 2, { dummy: BIG })], { rounds: 6, ...opts }), 'a').ammoAfter;
  assert.equal(after({ inf: 100 }), 100 - 6 * AMMO_USE.direct);
  assert.equal(after({ inf: 100, art: 5 }), 100 - 6 * AMMO_USE.indirect, 'en cok tuketen satir');
  assert.equal(after({ inf: 100 }, {}, { balance: { ammoUse: 2 } }), 100 - 12 * AMMO_USE.direct);
  assert.equal(after({ inf: 100 }, {}, { balance: { ammoUse: 0 } }), 100);
  assert.equal(after({ inf: 100 }, { ammo: 10 }), 0, 'alt sinir');
  assert.equal(after({ jet: 10 }, {}, { rounds: 3 }), 100 - 3 * AMMO_USE.air);
  // Bu catismanin atesini degistirmez: 6 tur ucak ates eder, cephane sonraki catisma icindir
  const r = run([unit('a', 0, { jet: 10 })], [unit('b', 50, { dummy: BIG })], { rounds: 6 });
  assert.equal(unitOf(r, 'a').ammoAfter, 0);
  assert.equal(r.replay.rounds.filter((x) => x.shots.length).length, 6);
  // Yeni girdi verildiginde dusuk cephane notu da yazilir
  const ext = run([unit('a', 0, { inf: 100, art: 5 }, { ammo: 100 })], [unit('b', 2, { dummy: BIG })], { rounds: 6 });
  const n = noteOf(ext, 'Cephane:');
  assert.ok(n && n.tr.includes('%28') && n.en.includes('28%'), n && n.tr);
});

test('cephane: cephanesi biten ucak kalkmaz, vurulmaz; cephanesiz onleme ucagi karsilamaz', () => {
  const strike = (ammo, defenders = []) => run(
    [unit('a', 0, { jet: 20 }, { ammo })],
    [unit('b', 100, { inf: 500 }), ...defenders],
    { mode: 'strike', approach: 'close', rounds: 2 },
  );
  const empty = strike(0, [unit('s', 100, { sam: 20 }, { role: 'screen' })]);
  assert.equal(lost(empty, 1), 0);
  assert.equal(lost(empty, 0), 0, 'SAM havada ucak bulamaz');
  assert.ok(empty.summary.text.startsWith('Vuruş gerçekleşmedi'));
  assert.ok(noteOf(empty, 'Cephanesiz:').tr.includes('uçaklar kalkmadı'));
  assert.ok(!noteOf(empty, 'Görmedi'), 'kalkmayan ucak icin SAM gormedi notu yok');
  const full = strike(100, [unit('s', 100, { sam: 20 }, { role: 'screen' })]);
  assert.ok(lost(full, 1) > 0 && lost(full, 0) > 0, 'cephaneli ucak vurur ve vurulur');
  // Onleme ucagi
  const cap = (ammo) => run(
    [unit('a', 0, { bomb: 20 })],
    [unit('b', 300, { inf: 500 }), unit('c', 300, { jet: 30 }, { role: 'screen', ammo })],
    { mode: 'strike', approach: 'standoff', rounds: 2 },
  );
  assert.ok(lost(cap(100), 0) > 0, 'onleme ucagi bombardiman ucagini vurur');
  assert.equal(lost(cap(0), 0), 0, 'cephanesiz onleme ucagi kalkmaz');
});

// --- Ikmal ve deneyim ---

test('ikmal hatti kesik: ates gucu x0,85; deneyim: 1 + 0,1 x seviye, 0-3 siniri; notlar iki dilli', () => {
  const base = caused({ inf: 20000 }, 2);
  near(caused({ inf: 20000 }, 2, {}, { cutOff: true }) / base, CUT_OFF_FIRE, 0.01, 'kesik');
  near(caused({ inf: 20000 }, 2, {}, { veterancy: 3 }) / base, 1.3, 0.015, 'elit');
  near(caused({ inf: 20000 }, 2, {}, { veterancy: 1 }) / base, 1.1, 0.012, 'tecrubeli');
  near(caused({ inf: 20000 }, 2, {}, { veterancy: 2, cutOff: true }) / base, 1.2 * 0.85, 0.012, 'birlikte carpimsal');
  assert.equal(caused({ inf: 20000 }, 2, {}, { cutOff: 'evet' }), base, 'yalniz true kesik sayilir');
  assert.equal(veterancyFactor(5), 1.3);
  assert.equal(veterancyFactor(-1), 1);
  assert.equal(veterancyFactor('2'), 1, 'sayi degilse acemi');
  assert.equal(VETERANCY_LEVELS.length, 4);
  const r = run([unit('a', 0, { inf: 100 }, { cutOff: true, veterancy: 3 })], [unit('b', 2, { dummy: 100 })]);
  const cut = noteOf(r, 'İkmal hattı kesik:');
  assert.ok(cut && cut.tr.includes('%15') && cut.en.startsWith('Supply line cut:') && cut.en.includes('15%'));
  const vet = noteOf(r, 'Deneyim:');
  assert.ok(vet && vet.tr.includes('Elit') && vet.tr.includes('+%30') && vet.en.includes('Elite') && vet.en.includes('+30%'));
});

test('deneyim kazanimi: ates edip sag kalan ana birim; yok olan, ates etmeyen ve destek birimi kazanmaz', () => {
  const r = run([unit('a', 0, { inf: 1000 })], [unit('b', 2, { dummy: 100 })], { rounds: 6 });
  assert.equal(unitOf(r, 'a').veteranGain, true);
  assert.ok(!('veteranGain' in unitOf(r, 'b')), 'ates etmeyen');
  const wiped = run([unit('a', 0, { inf: 5 })], [unit('b', 2, { inf: 20000 })], { rounds: 6 });
  assert.equal(lost(wiped, 0), 5);
  assert.ok(!('veteranGain' in unitOf(wiped, 'a')), 'yok olan');
  assert.equal(unitOf(wiped, 'b').veteranGain, true);
  const s = run([unit('a', 0, { jet: 20 })], [unit('b', 100, { inf: 500 }), unit('s', 100, { sam: 20 }, { role: 'screen' })], { mode: 'strike', approach: 'close', rounds: 2 });
  const screen = unitOf(s, 's');
  assert.ok(screen && 'ammoAfter' in screen, 'ates eden SAM cephane harcar');
  assert.ok(!('veteranGain' in screen), 'destek birimi deneyim kazanmaz');
});

// --- Gece ve hava ---

test('kosullar: gece dogrudan ateste x0,75; yagmur dolayli x0,9 ve ucak x0,85; sis ucak x0,8; firtina ucak x0,25, dolayli x0,85', () => {
  const night = { time: 'night', weather: 'clear' };
  const direct = caused({ inf: 20000 }, 2);
  near(caused({ inf: 20000 }, 2, { conditions: night }) / direct, 0.75, 0.01, 'gece dogrudan');
  const art = caused({ art: 3000 }, 20);
  assert.equal(caused({ art: 3000 }, 20, { conditions: night }), art, 'gece dolayliyi etkilemez');
  near(caused({ art: 3000 }, 20, { conditions: { weather: 'rain' } }) / art, 0.9, 0.01, 'yagmur dolayli');
  near(caused({ art: 3000 }, 20, { conditions: { weather: 'storm' } }) / art, 0.85, 0.01, 'firtina dolayli');
  const air = caused({ jet: 2000 }, 50);
  near(caused({ jet: 2000 }, 50, { conditions: { weather: 'rain' } }) / air, 0.85, 0.01, 'yagmur ucak');
  near(caused({ jet: 2000 }, 50, { conditions: { weather: 'fog' } }) / air, 0.8, 0.01, 'sis ucak');
  near(caused({ jet: 2000 }, 50, { conditions: { weather: 'storm' } }) / air, 0.25, 0.01, 'firtina: yari ates, yari ucus');
  // Sis gorus payini daraltir: acik gorus kismiye duser, not yazar
  const fog = run([unit('a', 0, { inf: 20000 })], [unit('b', 2, { dummy: BIG })], { conditions: { weather: 'fog' } });
  near(lost(fog, 1) / direct, sightFactor(0.6, 0), 0.01, 'sis dogrudan');
  assert.ok(noteOf(fog, 'Kısmi görüş'), 'sis kismi gorus notu');
  assert.deepEqual(normalizeConditions({ time: 'noon', weather: 'snow' }), { time: 'day', weather: 'clear' });
  assert.deepEqual(conditionEffects(), { fire: { direct: 1, indirect: 1, air: 1, aa: 1 }, visual: 0, sight: 1, standoff: 1, fly: 1 });
  assert.deepEqual(fog.conditions, { time: 'day', weather: 'fog' }, 'rapor gecerli kosulu yazar');
});

test('kosullar: firtinada savunma yalniz kalkan ucaklara ates eder; gece ve sis gozle kesfi bozar', () => {
  // Firtina: SAM'in vurdugu ucak sayisi yariya iner (havadaki ucak yari)
  near(flak({ weather: 'storm' }) / flak(), 0.5, 0.02, 'firtina SAM atesi');
  // MANPADS (kesif 50) gizlilik 60 ucagi gunduz cogu kez gorur; gece + sis 40 puan kayipla hic goremez
  const seen = (conditions) => {
    let fired = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const r = run([unit('a', 0, { ghost: 20 })], [unit('b', 3, { mp: 50, inf: 100 })], { seed, conditions });
      if (r.replay.rounds.some((x) => x.shots.some((sh) => sh.from === 'b'))) fired += 1;
    }
    return fired;
  };
  assert.ok(seen() >= 12, `gunduz ${seen()}`);
  assert.ok(seen({ time: 'night' }) < seen(), 'gece daha az');
  assert.equal(seen({ time: 'night', weather: 'fog' }), 0, 'gece ve sis: gozle hic gorulmez');
});

test('kosullar: gece uzaktan atisin isabeti x0,9; notlar iki dilli ve sabitlerden', () => {
  const ace = [card('ace', 'fighter', { accuracy: 100, stealth: 0 }), card('dummy', 'infantry', {}, { targets: NO_TARGETS })];
  const hit = (conditions) => run([unit('a', 0, { ace: 300 })], [unit('b', 200, { dummy: BIG })], { mode: 'strike', approach: 'standoff', unitTypes: ace, conditions });
  const day = hit();
  const dark = hit({ time: 'night' });
  near(lost(dark, 1) / lost(day, 1), 0.9, 0.01, 'gece isabet');
  assert.ok(noteOf(dark, 'Uzaktan atış').tr.includes('%10'), 'uzaktan atis notu gece kaybini gosterir');
  // Isabet payi ile gece payi ayri: isabet 100'luk ucak isabetten kayip vermez, gece payi ayrica yazilir
  const nd = noteOf(dark, 'Uzaktan atış');
  assert.ok(nd.tr.includes('isabet puanı sayesinde etkisi düşmedi') && nd.tr.includes('gece isabeti ayrıca %10 düşürdü'), nd.tr);
  assert.ok(nd.en.includes('kept the full effect') && nd.en.includes('night cost a further 10%'), nd.en);
  assert.ok(!noteOf(day, 'Uzaktan atış').tr.includes('gece'), 'gunduz metni eskisi gibi');
  const mid = [card('mid', 'fighter', { accuracy: 50, stealth: 0 }), card('dummy', 'infantry', {}, { targets: NO_TARGETS })];
  const midNote = (conditions) => noteOf(run([unit('a', 0, { mid: 300 })], [unit('b', 200, { dummy: BIG })], { mode: 'strike', approach: 'standoff', unitTypes: mid, conditions }), 'Uzaktan atış').tr;
  const accCut = 100 - Math.round(standoffHit(50) * 100);
  assert.ok(accCut > 0 && midNote().includes(`isabet puanına göre etkisi %${accCut} düştü.`), midNote());
  assert.ok(midNote({ time: 'night' }).includes(`isabet puanına göre etkisi %${accCut} düştü; gece isabeti ayrıca %10 düşürdü.`), midNote({ time: 'night' }));
  for (const c of [{ time: 'night' }, { weather: 'rain' }, { weather: 'fog' }, { weather: 'storm' }]) {
    const list = conditionNotes(c);
    assert.equal(list.length, 1);
    assert.ok(list[0].tr && list[0].en && list[0].tr !== list[0].en, JSON.stringify(c));
  }
  assert.equal(conditionNotes({}).length, 0, 'gunduz ve acik havada not yok');
  assert.ok(conditionNotes({ weather: 'storm' })[0].tr.includes('%50'));
  assert.equal(conditionNotes({ time: 'night', weather: 'rain' }).length, 2);
  assert.ok(noteOf(dark, 'Gece:') && dark.notes.find((n) => n.tr.startsWith('Gece:')).en.startsWith('Night:'));
});

// --- Onarim ---

test('onarim: arac, ucak ve gemi kaybinin yuzde 40i onarilabilir; piyade onarilmaz; kayip icinde kalir', () => {
  const r = run([unit('a', 0, { tank: 300, inf: 2000 })], [unit('b', 2, { tank: 300, inf: 2000 })], { rounds: 6 });
  let checked = 0;
  for (const u of r.sides.flatMap((s) => s.units)) {
    for (const l of u.lines) {
      const expected = l.category === 'tank' ? Math.round(l.lost * REPAIR_SHARE) : 0;
      assert.equal(l.damaged || 0, expected, `${u.itemId} ${l.typeId}`);
      if (l.damaged) {
        assert.ok(l.damaged <= l.lost);
        checked += 1;
      }
    }
  }
  assert.ok(checked >= 1, 'en az bir tank satiri onarilabilir');
  assert.equal(repairableOf('infantry', 100), 0);
  assert.equal(repairableOf('fighter', 10), 4);
  assert.equal(repairableOf('warship', 1), 0, '0,4 asagi yuvarlanir');
  assert.equal(repairableOf('tank', 0), 0);
  assert.equal(repairableOf('nope', 9), 0);
});

// --- Denge ---

test('denge: lossRate tur olcegini, airDefense hava savunma atesini olcekler; sinirlar ve varsayilanlar', () => {
  const base = caused({ inf: 20000 }, 2);
  near(caused({ inf: 20000 }, 2, { balance: { lossRate: 2 } }) / base, 2, 0.03, 'lossRate');
  near(caused({ inf: 20000 }, 2, { balance: { lossRate: 0.5 } }) / base, 0.5, 0.01, 'lossRate yarim');
  near(flak(undefined, { airDefense: 2 }) / flak(), 2, 0.04, 'airDefense');
  assert.deepEqual(normalizeBalance(), { ...DEFAULT_BALANCE });
  assert.deepEqual(normalizeBalance({ lossRate: 9, airDefense: 0, standoffKm: 'x', trench: -1, extra: 4 }), {
    ...DEFAULT_BALANCE, lossRate: 3, airDefense: 0.25, trench: 0,
  });
  for (const [k, [lo, hi]] of Object.entries(BALANCE_LIMITS)) {
    assert.ok(DEFAULT_BALANCE[k] >= lo && DEFAULT_BALANCE[k] <= hi, k);
  }
  assert.equal(DEFAULT_BALANCE.standoffKm, STANDOFF_KM);
  assert.equal(DEFAULT_BALANCE.seadKm, SEAD_KM);
  assert.equal(DEFAULT_BALANCE.interceptKm, INTERCEPT_KM);
  assert.equal(releaseKm('sead', { seadKm: 120 }), 120);
  assert.equal(releaseKm('standoff', { standoffKm: 80 }), 80);
  assert.equal(releaseKm('standoff'), STANDOFF_KM);
});

test('denge: uzaktan atis ve radar avi mesafesi motorda; onleme mesafesi plan ve motorda ayni', () => {
  const at = (approach, balance) => noteOf(run([unit('a', 0, { jet: 50 })], [unit('b', 300, { inf: 500 })], { mode: 'strike', approach, balance }), 'kala').tr;
  assert.ok(at('standoff').includes('40 km kala'));
  assert.ok(at('standoff', { standoffKm: 90 }).includes('90 km kala'));
  assert.ok(at('sead', { seadKm: 150 }).includes('150 km kala'));
  // Plan: 150 km uzaktaki onleme ucagi varsayilanda kalkar, interceptKm 100 iken kalkmaz
  const item = (id, factionId, lng, forces, lat = 0) => ({ id, factionId, type: 'marker', geometry: { type: 'Point', coordinates: [lng, lat] }, forces });
  const items = [
    item('a', 'f1', 0, [{ typeId: 'jet', count: 10 }]),
    item('t', 'f2', 3, [{ typeId: 'inf', count: 100 }]),
    item('cap', 'f2', 1.5, [{ typeId: 'jet', count: 10 }], 150 / KM),
  ];
  const plan = (balance) => strikePlan({ items, unitTypes: types, relations: { 'f1|f2': 'hostile' }, shooterIds: ['a'], targetId: 't', approach: 'close', balance });
  assert.deepEqual(plan().defenders.map((d) => d.item.id), ['cap']);
  assert.deepEqual(plan({ interceptKm: 100 }).defenders, []);
  assert.deepEqual(plan({ interceptKm: 600 }).defenders.map((d) => d.item.id), ['cap']);
  // Motor: ayni onleme ucagi screen olarak verilse bile kisa onleme mesafesinde ates etmez
  const fight = (balance) => run(
    [unit('a', 0, { bomb: 20 })],
    [unit('t', 333, { inf: 500 }), { ...unit('cap', 166, { jet: 30 }, { role: 'screen' }), lat: 150 / KM }],
    { mode: 'strike', approach: 'close', rounds: 2, balance },
  );
  assert.ok(lost(fight(), 0) > 0, 'varsayilan: onleme');
  assert.equal(lost(fight({ interceptKm: 100 }), 0), 0, 'kisa onleme mesafesi');
});

// --- Sivil tahmin ve haber bulteni ---

const PLACES = { fields: ['name', 'lat', 'lng', 'scalerank', 'pop', 'capital', 'country', 'nameTr'], rows: [
  ['Bigtown', 0, 0, 5, 500000, 0, 'XXX', 'Büyükkent'],
  ['Smallville', 0, 1, 5, 50000, 0, 'XXX', ''],
] };
const marker = (id, lng, lat = 0, forces = []) => ({ id, type: 'marker', factionId: 'f', geometry: { type: 'Point', coordinates: [lng, lat] }, forces });

test('sivil: nufus katsayisi 8 km icinde tam, 30 kmye kadar dogrusal azalir, 100 bin alti orantili', () => {
  assert.equal(populationFactor(0, 500000), 1);
  assert.equal(populationFactor(8, 100000), 1);
  assert.equal(populationFactor(19, 200000), 0.5);
  assert.equal(populationFactor(30, 1e6), 0);
  assert.equal(populationFactor(2, 50000), 0.5);
  assert.equal(populationFactor(2, 0), 0);
  const list = placeList(PLACES);
  assert.deepEqual(list[0], { name: 'Bigtown', nameTr: 'Büyükkent', lat: 0, lng: 0, pop: 500000 });
  assert.equal(placeList([{ name: 'X', lat: 1, lng: 2, pop: 3 }])[0].nameTr, '');
  // Yakindaki kucuk yer buyuk sehri gizlemez
  const villages = [{ name: 'Village', lat: 0, lng: 1 / KM, pop: 2000 }, { name: 'City', lat: 0, lng: 9 / KM, pop: 900000 }];
  assert.equal(placeNear({ lat: 0, lng: 0 }, villages).place.name, 'City');
});

test('sivil: hedefe giden atis gucu x yerlesim katsayisi x efekt katsayisi x balance.civilian; tam sayi, 0 yazilmaz', () => {
  const report = (shots, extra = {}) => ({ sides: [{ label: 'Alfa', units: [{ itemId: 'a' }] }, { label: 'Bravo', units: [{ itemId: 'b' }, { itemId: 'c' }] }], replay: { rounds: [{ shots }] }, ...extra });
  const items = [marker('a', 0.5), marker('b', 2 / KM), marker('c', 3), marker('base', 0.2, 0, [])];
  const shells = [{ from: 'a', to: 'b', fx: 'shell', power: 5 }, { from: 'a', to: 'c', fx: 'shell', power: 5 }];
  const out = civilianEstimate({ report: report(shells), items, places: PLACES });
  assert.deepEqual(out, [{ itemId: 'b', place: 'Büyükkent', placeEn: 'Bigtown', casualties: 5 * CIVILIANS_PER_POWER, by: 'A' }], 'uzaktaki c yazilmaz; vuran yan A');
  const missile = civilianEstimate({ report: report([{ from: 'a', to: 'b', fx: 'missile', power: 5 }]), items, places: PLACES });
  assert.equal(missile[0].casualties, Math.round(5 * FX_CIVILIAN.missile * CIVILIANS_PER_POWER));
  assert.equal(civilianEstimate({ report: report(shells), items, places: PLACES, balance: { civilian: 0 } }).length, 0);
  assert.equal(civilianEstimate({ report: report(shells), items, places: PLACES, balance: { civilian: 3 } })[0].casualties, 30);
  // Havadaki ucaga giden atis sayilmaz
  assert.equal(civilianEstimate({ report: report([{ from: 'b', to: 'base', fx: 'missile', power: 5, air: true }]), items, places: PLACES }).length, 0);
  // Kentsel doku: tabloda yakin yerlesim yoksa bile katsayi en az URBAN_MIN
  const urban = civilianEstimate({ report: report([{ from: 'a', to: 'c', fx: 'shell', power: 5 }]), items, places: PLACES, terrainUrban: { c: true } });
  assert.equal(urban[0].casualties, Math.round(5 * URBAN_MIN * CIVILIANS_PER_POWER));
  assert.deepEqual(civilianEstimate({ report: report(shells), items, places: PLACES }), out, 'belirlenimci');
  assert.deepEqual(civilianEstimate({}), []);
});

test('sivil: isabetsiz uzaktan atis daha cok sivil vurur, gece isabet duser', () => {
  const unitTypes = [card('sharp', 'fighter', { accuracy: 100 }), card('blunt', 'fighter', { accuracy: 0 })];
  const items = [marker('s', 1, 0, [{ typeId: 'sharp', count: 10 }]), marker('u', 1, 0, [{ typeId: 'blunt', count: 10 }]), marker('b', 0)];
  const est = (from, conditions) => civilianEstimate({
    report: { sides: [], replay: { rounds: [{ shots: [{ from, to: 'b', fx: 'strike', power: 5, far: 40 }] }] }, ...(conditions ? { conditions } : {}) },
    items, places: PLACES, unitTypes,
  })[0].casualties;
  assert.equal(est('s'), 10, 'tam isabet: carpan 1');
  assert.equal(est('u'), 14, 'isabet 0,6: carpan 1,4');
  assert.equal(est('s', { time: 'night', weather: 'clear' }), 11, 'gece isabet 0,9: carpan 1,1');
  // Kart verilmezse 50 puan
  assert.equal(civilianEstimate({ report: { sides: [], replay: { rounds: [{ shots: [{ from: 's', to: 'b', fx: 'strike', power: 5, far: 40 }] }] } }, items, places: PLACES })[0].casualties, 12);
});

test('sivil: gercek motor raporu ve gercek yerlesim tablosu (Ankara yakininda topcu)', () => {
  const places = JSON.parse(readFileSync(new URL('../../public/data/places.json', import.meta.url), 'utf8'));
  const r = simulateBattle({
    sides: [
      { key: 'A', posture: 'attack', units: [{ itemId: 'gun', title: 'Topçu', factionId: 'fa', lat: 39.93, lng: 32.6, lines: [{ typeId: 'art', count: 40 }, { typeId: 'inf', count: 50 }] }] },
      { key: 'B', posture: 'defend', units: [{ itemId: 'def', title: 'Savunma', factionId: 'fb', lat: 39.93, lng: 32.85, lines: [{ typeId: 'inf', count: 2000 }] }] },
    ],
    unitTypes: types, factions: [{ id: 'fa', name: 'Alfa' }, { id: 'fb', name: 'Bravo' }], rounds: 4, seed: 3,
  });
  const items = [marker('gun', 32.6, 39.93), marker('def', 32.85, 39.93)];
  const civ = civilianEstimate({ report: r, items, places });
  const hit = civ.find((c) => c.itemId === 'def');
  assert.ok(hit && hit.place === 'Ankara' && hit.placeEn === 'Ankara' && Number.isInteger(hit.casualties) && hit.casualties > 0, JSON.stringify(civ));
  const news = newsText({ report: r, civilians: civ, gameDate: '2026-11-08' });
  assert.ok(news.tr.startsWith(`08/11/2026: Alfa ile Bravo arasında Ankara yakınlarında çatışma. ${r.summary.text} `), news.tr); // SPEC-v49 S-5: sonuc da yazar
  assert.ok(news.tr.includes('Alfa kuvvetlerinin') && news.tr.includes(`${hit.casualties} sivil`), news.tr);
  assert.ok(news.en.startsWith(`08/11/2026: Clashes between Alfa and Bravo near Ankara. ${r.summary.textEn} `) && news.en.includes('Alfa forces'), news.en);
});

test('haber bulteni: tarih GG/AA/YYYY, gecersiz tarih yazilmaz; sivil kayip yoksa askeri ozet; iki dilli', () => {
  assert.equal(formatGameDate('2026-03-05'), '05/03/2026');
  assert.equal(formatGameDate('2026-02-30'), '');
  assert.equal(formatGameDate('05/03/2026'), '');
  assert.equal(formatGameDate(undefined), '');
  const report = {
    mode: 'strike', sides: [{ label: 'Alfa', units: [{ itemId: 'a' }] }, { label: 'Bravo', units: [{ itemId: 'b' }] }],
    summary: { text: 'Alfa, Hedef hedefini uzaktan vurdu: hedefte 12 birlik kaybı.', textEn: 'Alfa struck Hedef from afar: 12 units lost at the target.' },
  };
  const civ = [{ itemId: 'b', place: 'Herson', placeEn: 'Kherson', casualties: 30 }, { itemId: 'b', place: 'Köy', placeEn: 'Village', casualties: 4 }];
  const news = newsText({ report, civilians: civ, gameDate: '2026-11-08' });
  assert.equal(news.tr, '08/11/2026: Herson yakınlarında vuruş. Alfa, Hedef hedefini uzaktan vurdu: hedefte 12 birlik kaybı. Alfa kuvvetlerinin ateşi tahminen 30 sivil kayba yol açtı. Diğer yerleşimler: Köy (4). Toplam tahmini sivil kayıp: 34.');
  assert.equal(news.en, '08/11/2026: Strike near Kherson. Alfa struck Hedef from afar: 12 units lost at the target. Fire from Alfa forces caused an estimated 30 civilian casualties. Other settlements: Village (4). Estimated total civilian casualties: 34.');
  const quiet = newsText({ report, civilians: [], gameDate: 'bozuk' });
  assert.equal(quiet.tr, 'Alfa, Hedef hedefini uzaktan vurdu: hedefte 12 birlik kaybı. Sivil kayıp bildirilmedi.');
  assert.ok(quiet.en.endsWith('No civilian casualties were reported.'));
  const battle = newsText({ report: { ...report, mode: undefined, summary: { text: 'Alfa üstün geldi.', textEn: 'Alfa prevailed.' } }, civilians: null });
  assert.equal(battle.tr, 'Alfa ile Bravo arasında çatışma. Alfa üstün geldi. Sivil kayıp bildirilmedi.');
  assert.equal(battle.en, 'Clashes between Alfa and Bravo. Alfa prevailed. No civilian casualties were reported.');
  // Catismada vuran yan kaybin oldugu ikonun karsi yanidir
  const hitA = newsText({ report: { ...report, mode: undefined }, civilians: [{ itemId: 'a', place: '', placeEn: '', casualties: 3 }] });
  assert.equal(hitA.tr, 'Alfa ile Bravo arasında çatışma. Alfa, Hedef hedefini uzaktan vurdu: hedefte 12 birlik kaybı. Bravo kuvvetlerinin ateşi tahminen 3 sivil kayba yol açtı.');
  assert.equal(hitA.en, 'Clashes between Alfa and Bravo. Alfa struck Hedef from afar: 12 units lost at the target. Fire from Bravo forces caused an estimated 3 civilian casualties.');
});

// --- SPEC-v6 denetimi duzeltmeleri (docs/denetim/v6-motor.md) ---

test('haber bulteni: ayni sehirdeki kayip vuran yana gore ayri yazilir (yer + vuran yan); tekil/cogul; diger yerlesimler yan yan', () => {
  const report = { sides: [{ key: 'A', label: 'Alfa', units: [{ itemId: 'a' }] }, { key: 'B', label: 'Bravo', units: [{ itemId: 'b' }] }], summary: {} };
  // Alfa'nin atesi b'yi (Bravo ikonu), Bravo'nun atesi a'yi vurdu; ikisi de Ankara'da
  const civ = [
    { itemId: 'b', place: 'Ankara', placeEn: 'Ankara', casualties: 22, by: 'A' },
    { itemId: 'a', place: 'Ankara', placeEn: 'Ankara', casualties: 13, by: 'B' },
  ];
  const n = newsText({ report, civilians: civ, gameDate: '2026-11-08' });
  assert.equal(n.tr, '08/11/2026: Alfa ile Bravo arasında Ankara yakınlarında çatışma. Alfa kuvvetlerinin ateşi tahminen 22 sivil kayba, Bravo kuvvetlerinin ateşi tahminen 13 sivil kayba yol açtı.');
  assert.equal(n.en, '08/11/2026: Clashes between Alfa and Bravo near Ankara. Fire from Alfa forces caused an estimated 22 civilian casualties and fire from Bravo forces an estimated 13 civilian casualties.');
  // Tekil: 1 kayip
  const one = newsText({ report, civilians: [civ[0], { ...civ[1], casualties: 1 }] });
  assert.ok(one.en.endsWith('fire from Bravo forces an estimated 1 civilian casualty.'), one.en);
  // by tasimayan eski satir: hedef ikonun karsi yani (eski davranis), yine iki yan ayri
  const legacy = newsText({ report, civilians: civ.map(({ by, ...rest }) => rest) });
  assert.equal(legacy.tr, n.tr.replace('08/11/2026: ', ''));
  // Diger yerlesim: bultende iki yan varsa yan yan sayi
  const many = newsText({ report, civilians: [...civ, { itemId: 'b', place: 'Köy', placeEn: 'Village', casualties: 4, by: 'A' }, { itemId: 'a', place: 'Köy', placeEn: 'Village', casualties: 2, by: 'B' }] });
  assert.ok(many.tr.includes('Diğer yerleşimler: Köy (Alfa 4, Bravo 2).') && many.tr.endsWith('Toplam tahmini sivil kayıp: 41.'), many.tr);
  assert.ok(many.en.includes('Other settlements: Village (Alfa 4, Bravo 2).') && many.en.endsWith('Estimated total civilian casualties: 41.'), many.en);
  // Gercek civilianEstimate: iki yan birbirine ayni sehirde ates eder, her yanin payi bultende kendi adiyla
  const r = simulateBattle({
    sides: [
      { key: 'A', posture: 'attack', units: [{ itemId: 'x', title: 'X', factionId: 'fa', lat: 0, lng: 0, lines: [{ typeId: 'art', count: 300 }] }] },
      { key: 'B', posture: 'defend', units: [{ itemId: 'y', title: 'Y', factionId: 'fb', lat: 0, lng: 10 / KM, lines: [{ typeId: 'art', count: 300 }] }] },
    ],
    unitTypes: types, factions: [{ id: 'fa', name: 'Alfa' }, { id: 'fb', name: 'Bravo' }], rounds: 3, seed: 5,
  });
  const est = civilianEstimate({ report: r, items: [marker('x', 0), marker('y', 10 / KM)], places: PLACES });
  assert.deepEqual(est.map((c) => [c.itemId, c.by]).sort(), [['x', 'B'], ['y', 'A']], JSON.stringify(est));
  const real = newsText({ report: r, civilians: est });
  for (const c of est) {
    const label = c.by === 'A' ? 'Alfa' : 'Bravo';
    assert.ok(real.tr.includes(`${label} kuvvetlerinin ateşi tahminen ${c.casualties} sivil kayba`), real.tr);
    assert.ok(real.en.includes(`${label} forces`) && real.en.includes(`${c.casualties} civilian`), real.en);
  }
});

test('sivil: denizdeki hedef (butun satirlari deniz sinifi ya da arazi kaydinda su) sivil kayip yazmaz', () => {
  const shots = [{ from: 'a', to: 'b', fx: 'shell', power: 5 }];
  const rep = (lines) => ({ sides: [{ key: 'A', units: [{ itemId: 'a', lines: [] }] }, { key: 'B', units: [{ itemId: 'b', lines }] }], replay: { rounds: [{ shots }] } });
  const items = [marker('a', 0.5), marker('b', 2 / KM)];
  const est = (lines, extra = {}) => civilianEstimate({ report: rep(lines), items, places: PLACES, ...extra });
  assert.equal(est([{ typeId: 'ship', category: 'warship', before: 5 }, { typeId: 'sub', category: 'submarine', before: 2 }]).length, 0, 'gemi ve denizalti');
  assert.equal(est([{ typeId: 'ship', category: 'warship', before: 5 }, { typeId: 'inf', category: 'infantry', before: 50 }]).length, 1, 'karadaki satir varsa yazilir');
  assert.equal(est([{ typeId: 'ship', category: 'warship', before: 0 }, { typeId: 'inf', category: 'infantry', before: 50 }]).length, 1, 'sifir satir sayilmaz');
  assert.equal(est([{ typeId: 'inf', category: 'infantry', before: 50 }], { terrainWater: { b: true } }).length, 0, 'arazi kaydinda su');
  assert.equal(est([{ typeId: 'inf', category: 'infantry', before: 50 }], { terrainWater: new Set(['b']), terrainUrban: { b: true } }).length, 0, 'su kentsel dokuyu ezer');
  // Rapor satiri yoksa ikonun birlik listesi ve kartlar
  const bare = { sides: [{ key: 'A', units: [{ itemId: 'a' }] }, { key: 'B', units: [{ itemId: 'b' }] }], replay: { rounds: [{ shots }] } };
  const fleet = [marker('a', 0.5), marker('b', 2 / KM, 0, [{ typeId: 'ship', count: 4 }])];
  assert.equal(civilianEstimate({ report: bare, items: fleet, places: PLACES, unitTypes: types }).length, 0);
  assert.equal(civilianEstimate({ report: bare, items: fleet, places: PLACES }).length, 1, 'kart yoksa denizde sayilmaz');
  // Gercek motor: kiyiya yakin gemi duellosu
  const r = run([unit('a', 0, { ship: 20 })], [unit('b', 10, { ship: 20 })], { rounds: 3 });
  assert.ok(r.replay.rounds.some((x) => x.shots.length), 'gemiler ates etti');
  assert.deepEqual(civilianEstimate({ report: r, items: [marker('a', 0), marker('b', 10 / KM)], places: PLACES }), []);
});

test('cephanesiz ucak normal catismada yerde kalir ve arac gibi vurulur; tahkimat onu da korur', () => {
  // Cok ucak: doyma orani bozmasin
  const hit = (ammo, fort) => lost(run([unit('a', 0, { art: 3000 })], [unit('b', 20, { jet: 5000 }, { ammo, ...(fort ? { fort } : {}) })]), 1);
  assert.ok(hit(0) > 50, `yerdeki ucak vuruldu: ${hit(0)}`);
  near(hit(0, 'trench') / hit(0), 0.75, 0.02, 'yerdeki ucak siperde');
  const tank = (ammo) => lost(run([unit('a', 0, { tank: 500 })], [unit('b', 2, { jet: 200 }, { ammo })], { rounds: 2 }), 1);
  assert.ok(tank(0) > 0, 'tank yerdeki ucagi vurur');
  const r = run([unit('a', 0, { art: 3000 })], [unit('b', 20, { jet: 200 }, { ammo: 0 })], { rounds: 2 });
  assert.ok(noteOf(r, 'Cephanesiz:').tr.includes('uçaklar kalkmadı'));
  assert.equal(r.replay.rounds.flatMap((x) => x.shots).filter((s) => s.from === 'b').length, 0, 'yerdeki ucak ates etmez');
  assert.ok(!r.replay.rounds.flatMap((x) => x.shots).some((s) => s.to === 'b' && s.air), 'atis havaya degil yere');
});

test('tahkimat arac, gemi ve yerdeki ucaga da isler (yalniz piyadeye degil)', () => {
  const vs = (spec, target, km, fort, opts = {}) => lost(run([unit('a', 0, spec)], [unit('b', km, target, fort ? { fort } : {})], opts), 1);
  const tankBase = vs({ tank: 2000 }, { dummytank: BIG }, 2, '');
  assert.ok(tankBase > 100, 'tank hedef vuruluyor');
  near(vs({ tank: 2000 }, { dummytank: BIG }, 2, 'trench') / tankBase, 0.75, 0.01, 'tank, siper');
  near(vs({ tank: 2000 }, { dummytank: BIG }, 2, 'network') / tankBase, 0.6, 0.01, 'tank, ag');
  const artTank = vs({ art: 3000 }, { dummytank: BIG }, 20, '');
  near(vs({ art: 3000 }, { dummytank: BIG }, 20, 'network') / artTank, 0.6, 0.01, 'tank, dolayli');
  const shipT = [...types, card('dummyship', 'warship', {}, { targets: NO_TARGETS })];
  const sea = (fort) => vs({ ship: 400 }, { dummyship: 100000 }, 10, fort, { unitTypes: shipT });
  assert.ok(sea('') > 0, 'gemi vuruluyor');
  near(sea('trench') / sea(''), 0.75, 0.02, 'gemi, siper');
  // Vurusta yerde yakalanan ucak
  const parked = (fort) => lost(run([unit('a', 0, { jet: 400 })], [unit('b', 200, { bomb: 50000 }, fort ? { fort } : {})], { mode: 'strike', approach: 'standoff' }), 1);
  assert.ok(parked('') > 0);
  near(parked('network') / parked(''), 0.6, 0.02, 'yerdeki ucak, ag');
});

test('cephane esigi 30 ve tuketim tablosu sayiyla: 30 alti dogrusal, ucak salvo basina 25', () => {
  assert.deepEqual({ ...AMMO_USE }, { direct: 6, indirect: 12, aa: 15, air: 25 });
  assert.equal(ammoFactor(29.999, 'indirect') < 1, true, '30 altinda azalir');
  near(ammoFactor(25, 'direct'), 0.25 + (0.75 * 25) / 30, 1e-9, '25: dogrudan');
  near(ammoFactor(20, 'aa'), 20 / 30, 1e-9, '20: hava savunmasi');
  near(ammoFactor(29, 'indirect'), 29 / 30, 1e-9, '29: dolayli');
  assert.equal(ammoFactor(30, 'air'), 1);
  const base = caused({ inf: 20000 }, 2);
  near(caused({ inf: 20000 }, 2, {}, { ammo: 25 }) / base, 0.875, 0.01, 'motor: %25 cephane');
  near(caused({ inf: 20000 }, 2, {}, { ammo: 20 }) / base, 0.75, 0.01, 'motor: %20 cephane');
  const after = (spec, rounds, km = 50) => unitOf(run([unit('a', 0, spec)], [unit('b', km, { dummy: BIG })], { rounds }), 'a').ammoAfter;
  assert.equal(after({ jet: 10 }, 1), 75, 'ucak 1 salvo');
  assert.equal(after({ jet: 10 }, 2), 50, 'ucak 2 salvo');
  assert.equal(after({ jet: 10 }, 3), 25, 'ucak 3 salvo');
  assert.equal(after({ art: 10 }, 2, 20), 76, 'obus 2 tur');
  assert.equal(after({ inf: 10 }, 3, 2), 82, 'piyade 3 tur');
});

test('balance.airDefense geminin ucaga atesini de olcekler', () => {
  const downed = (balance) => {
    let sum = 0;
    for (let seed = 1; seed <= 10; seed++) {
      sum += lost(run([unit('a', 0, { jet: 300 })], [unit('b', 20, { ship: 50 }), unit('c', 40, { dummy: BIG })], { seed, balance }), 0);
    }
    return sum;
  };
  const base = downed();
  assert.ok(base > 20, `gemi ucak dusurur: ${base}`);
  near(downed({ airDefense: 2 }) / base, 2, 0.1, 'airDefense 2');
  near(downed({ airDefense: 0.5 }) / base, 0.5, 0.05, 'airDefense 0,5');
});

// Buyuk catisma: cok ikonlu iki yan. Notlar sinira dayanir
function bigBattle(seed, perSide, spread = 1.5) {
  let s = seed;
  const rnd = () => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return s / 4294967296; };
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const pool = ['inf', 'tank', 'art', 'jet', 'bomb', 'sam', 'mp', 'ghost', 'drone', 'rad'];
  const mk = (id, base) => ({
    itemId: id, title: id, factionId: `f${id[0]}`, lat: rnd() * spread, lng: base + rnd() * spread,
    lines: Array.from({ length: 1 + Math.floor(rnd() * 3) }, () => ({ typeId: pick(pool), count: 1 + Math.floor(rnd() * 200) })),
  });
  return {
    sides: [
      { key: 'A', posture: 'attack', units: Array.from({ length: perSide }, (_, i) => mk(`a${i}`, 0)) },
      { key: 'B', posture: 'defend', units: Array.from({ length: perSide }, (_, i) => mk(`b${i}`, spread * 0.6)) },
    ],
    unitTypes: types, rounds: 6, seed: Math.floor(rnd() * 1e9),
  };
}
const V6_NOTE = /^(Tahkimat|Cephane|İkmal|Deneyim|Gece|Yağmur|Sis|Fırtına)/;

test('not siniri: buyuk catismada cephane notlari yan basina tek not, eski notlarin hicbiri dusmez', () => {
  let full = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const input = bigBattle(seed, seed % 2 ? 20 : 14);
    const plain = simulateBattle(structuredClone(input));
    assert.ok(plain.notes.length <= 40, 'yeni girdi yoksa eski sinir');
    if (plain.notes.length >= 35) full += 1;
    // Sunucu bicimi: kosul ve denge her zaman verilir, cephane notlari yazilir
    const server = structuredClone(input);
    server.conditions = { time: 'day', weather: 'clear' };
    server.balance = { ...DEFAULT_BALANCE };
    for (const side of server.sides) for (const u of side.units) u.ammo = 40;
    const out = simulateBattle(server);
    const old = out.notes.filter((n) => !V6_NOTE.test(n.tr));
    assert.deepEqual(old, plain.notes, `seed ${seed}: eski notlar aynen ve ayni sirada`);
    // v6 notlari eski notlarin arkasinda
    const firstV6 = out.notes.findIndex((n) => V6_NOTE.test(n.tr));
    if (firstV6 >= 0) assert.equal(firstV6, plain.notes.length, 'v6 notlari sonda');
    const ammoNotes = out.notes.filter((n) => /^Cephane( az)?:/.test(n.tr));
    assert.ok(ammoNotes.length >= 1 && ammoNotes.length <= 4, `yan basina en cok bir 'Cephane' ve bir 'Cephane az' notu: ${ammoNotes.length}`);
    for (const n of ammoNotes) assert.ok(n.en && !n.tr.includes('undefined') && !n.en.includes('undefined'), n.tr);
  }
  assert.ok(full >= 3, `senaryolarin bir kismi eski 40 sinirina dayanmali: ${full}`);
  // Toplu notun metni: cok ikonda sayi ve ilk adlar, kalan sayi
  const many = run(
    Array.from({ length: 9 }, (_, i) => unit(`u${i}`, 0, { inf: 100 }, { ammo: 20 })),
    [unit('b', 2, { dummy: BIG })],
    { rounds: 2, balance: {} },
  );
  const low = noteOf(many, 'Cephane az:');
  assert.ok(low.tr.startsWith('Cephane az: 9 birliğin ateşi azaldı (u0 %20, u1 %20') && low.tr.includes('ve 3 diğer'), low.tr);
  assert.ok(low.en.startsWith('Low ammunition: 9 units fired less (u0 20%') && low.en.includes('and 3 more'), low.en);
  const resup = noteOf(many, 'Cephane:');
  assert.ok(resup.tr.startsWith('Cephane: 9 birliğin cephanesi azaldı (u0 %8') && resup.tr.endsWith('ikmal gerekiyor.'), resup.tr);
  assert.ok(resup.en.startsWith('Ammunition: 9 units are running low (u0 8%') && resup.en.endsWith('and need resupply.'), resup.en);
});

// --- Istihbarat ---

const icon = (id, factionId, km, forces, lat = 0) => ({ id, factionId, type: 'marker', geometry: { type: 'Point', coordinates: [km / KM, lat] }, forces: lines(forces) });
const factions = [{ id: 'f1' }, { id: 'f2' }, { id: 'f3' }];
const hostile = { 'f1|f2': 'hostile' };

test('istihbarat: ag sensorunun menzilindeki dusman ikon gorulur; menzil disi, tarafsiz ve dost gorulmez', () => {
  const unitTypes = [card('rad', 'radar', { detection: 80 }, { rangeKm: 100 }), card('tank', 'tank'), card('mp', 'manpads', { detection: 100 })];
  const items = [
    icon('r', 'f1', 0, { rad: 1 }),
    icon('near', 'f2', 60, { tank: 10 }),
    icon('far', 'f2', 140, { tank: 10 }),
    icon('neutral', 'f3', 30, { tank: 10 }),
    icon('own', 'f1', 20, { tank: 10 }),
    icon('m', 'f2', 10, { mp: 5 }),
  ];
  const out = detections({ items, unitTypes, factions, relations: hostile });
  assert.deepEqual(out.filter((x) => x.factionId === 'f1').map((x) => x.itemId), ['near', 'm']);
  assert.deepEqual(out.find((x) => x.itemId === 'near'), { factionId: 'f1', itemId: 'near', by: 'r', km: 60 });
  // f2'nin yalniz MANPADS'i var: MANPADS gozle gorur, tarama sensoru degildir
  assert.equal(out.filter((x) => x.factionId === 'f2').length, 0);
  assert.deepEqual(detections({ items, unitTypes, factions, relations: hostile }), out, 'belirlenimci');
  assert.deepEqual(detections({}), []);
});

test('istihbarat: gizlilik - kesif < 15 gorulur, 15 ve ustu gorulmez; gizli olmayan satir ikonu acar; radar carpani', () => {
  const unitTypes = [
    card('rad', 'radar', { detection: 70 }), card('jet84', 'fighter', { stealth: 84 }), card('jet85', 'fighter', { stealth: 85 }),
    card('tank', 'tank'), card('rad2', 'radar', { detection: 70 }, { multiplier: 2 }),
  ];
  const items = [
    icon('r', 'f1', 0, { rad: 1 }),
    icon('a', 'f2', 50, { jet84: 4 }),
    icon('b', 'f2', 50, { jet85: 4 }),
    icon('mixed', 'f2', 50, { tank: 30, jet85: 1 }),
  ];
  // genel-savas 6: tek gizli ucak 30 tanki radardan saklamaz (satir satir okunur)
  assert.deepEqual(detections({ items, unitTypes, factions, relations: hostile }).map((x) => x.itemId), ['a', 'mixed']);
  const boosted = [...items.slice(1), icon('r2', 'f1', 0, { rad2: 1 })];
  assert.deepEqual(detections({ items: boosted, unitTypes, factions, relations: hostile }).map((x) => x.itemId), ['a', 'b', 'mixed'], 'kesif 140');
});

test('istihbarat: IHA ucagi, radar denizaltiyi bulamaz; gemi ve IHA kendi kesfiyle; en yakin sensor yazilir', () => {
  const unitTypes = [
    card('drone', 'drone', { detection: 90 }), card('jet', 'fighter', { stealth: 10 }), card('rad', 'radar', { detection: 100 }),
    card('sub', 'submarine', { stealth: 50 }), card('ship', 'warship', { detection: 60 }), card('tank', 'tank'),
  ];
  const items = [
    icon('d', 'f1', 0, { drone: 2 }),
    icon('jets', 'f2', 20, { jet: 4 }),
    icon('armor', 'f2', 30, { tank: 5 }),
  ];
  assert.deepEqual(detections({ items, unitTypes, factions, relations: hostile }).map((x) => x.itemId), ['armor'], 'IHA ucagi gormez');
  const sea = [icon('r', 'f1', 0, { rad: 1 }), icon('sub', 'f2', 10, { sub: 1 })];
  assert.deepEqual(detections({ items: sea, unitTypes, factions, relations: hostile }), [], 'radar denizaltiyi bulamaz');
  const withShip = [...sea, icon('s', 'f1', 5, { ship: 1 }), icon('s2', 'f1', 18, { ship: 1 })];
  // Denizalti gizli: catismada tur basina gorulme sansi (gizlilik 50 - kesif 60 = -10, motorun detectionChance'i 0,65)
  assert.deepEqual(detections({ items: withShip, unitTypes, factions, relations: hostile }), [{ factionId: 'f1', itemId: 'sub', by: 's', km: 5, chance: 0.65 }]);
  const km = detections({ items: [icon('r', 'f1', 0, { rad: 1 }), icon('t', 'f2', 12.345, { tank: 1 })], unitTypes, factions, relations: hostile });
  assert.equal(km[0].km, 12.3, 'km bir ondalik');
});

// --- Gelistirme plani 16: firtina etkisi ve buyuk bombardimanda sivil kayip ---

test('denge: firtina etkisi 1 varsayilan ve birebir ayni; 0 etkisiz; 1,5 daha sert; not etkisizken yazilmaz', () => {
  assert.equal(DEFAULT_BALANCE.storm, 1);
  assert.equal(normalizeBalance({}).storm, 1);
  assert.equal(normalizeBalance({ storm: 9 }).storm, BALANCE_LIMITS.storm[1]);
  const storm = { weather: 'storm' };
  assert.deepEqual(conditionEffects(storm, { storm: 1 }), conditionEffects(storm));
  assert.deepEqual(conditionEffects(storm, { storm: 0 }), conditionEffects());
  const hard = conditionEffects(storm, { storm: 1.5 });
  near(hard.fly, 0.25, 1e-9, 'sert firtinada kalkan ucak');
  near(hard.fire.air, 0.25, 1e-9, 'sert firtinada ucak atesi');
  near(hard.fire.indirect, 0.775, 1e-9, 'sert firtinada dolayli');
  // Yagmur ve sise dokunmaz
  assert.deepEqual(conditionEffects({ weather: 'rain' }, { storm: 0 }), conditionEffects({ weather: 'rain' }));
  // Motor: storm 1 balance verilmisle ayni; 0 acik hava gibi; 1,5 daha az
  const air = caused({ jet: 2000 }, 50, { balance: {} });
  const stormAir = caused({ jet: 2000 }, 50, { conditions: storm, balance: {} });
  assert.equal(caused({ jet: 2000 }, 50, { conditions: storm, balance: { storm: 1 } }), stormAir);
  assert.equal(caused({ jet: 2000 }, 50, { conditions: storm, balance: { storm: 0 } }), air);
  assert.ok(caused({ jet: 2000 }, 50, { conditions: storm, balance: { storm: 1.5 } }) < stormAir);
  assert.equal(conditionNotes(storm, { storm: 0 }).length, 0);
  assert.ok(conditionNotes(storm, { storm: 1.5 })[0].tr.includes('%25'));
});

test('denge: atesgucu payi 0 iken bugunku sonuc; 1 iken top, roket ve hava vurusu gercek hasarla dogru orantili', () => {
  assert.equal(DEFAULT_BALANCE.civilianVolume, 0);
  const items = [marker('a', 0.5), marker('b', 2 / KM)];
  const est = (shot, balance) => civilianEstimate({
    report: { mode: 'strike', sides: [{ key: 'A', label: 'Alfa', units: [{ itemId: 'a' }] }, { key: 'B', label: 'Bravo', units: [{ itemId: 'b' }] }], replay: { rounds: [{ shots: [{ from: 'a', to: 'b', power: 5, ...shot }] }] } },
    items, places: PLACES, balance,
  })[0].casualties;
  const base = est({ fx: 'shell' });
  assert.equal(est({ fx: 'shell', dmg: 800 }), base, 'varsayilan: dmg okunmaz');
  assert.equal(est({ fx: 'shell', dmg: 800 }, { civilianVolume: 0 }), base);
  assert.equal(est({ fx: 'shell', dmg: 800 }, { civilianVolume: 1 }), base * 10, '800 piyadelik hasar: tam duzeyin 10 kati');
  assert.equal(est({ fx: 'rocket', dmg: 800 }, { civilianVolume: 0.5 }), Math.round(base * 5.5), 'yarim pay: ortalama');
  assert.equal(est({ fx: 'strike', dmg: 1e9 }, { civilianVolume: 1 }), base * 100, 'en cok 100 kat');
  assert.equal(est({ fx: 'shell' }, { civilianVolume: 1 }), base, 'dmg tasimayan eski rapor degismez');
  assert.equal(est({ fx: 'shell', dmg: 40 }, { civilianVolume: 1 }), Math.round(base / 2), 'kucuk atis orantili azalir');
  // ATGM fuzesi ve dogrudan ates degismez
  assert.equal(est({ fx: 'missile', dmg: 800 }, { civilianVolume: 1 }), est({ fx: 'missile', dmg: 800 }));
  assert.equal(est({ fx: 'tracer', dmg: 800 }, { civilianVolume: 1 }), est({ fx: 'tracer', dmg: 800 }));
});

test('denge: dmg motorun gercek hasarindan; ikonlara ya da hedeflere bolunme sonucu degistirmez; animasyona gitmez', async () => {
  const { fxTimeline } = await import('../../shared/battlefx.js');
  const civ = (r, balance) => civilianEstimate({ report: r, items: r.sides.flatMap((s) => s.units).map((u) => marker(u.itemId, 20 / KM)), places: PLACES, balance })
    .reduce((n, c) => n + c.casualties, 0);
  const near1 = (x, y, tol, msg) => assert.ok(Math.abs(x / y - 1) <= tol, `${msg}: ${x} / ${y}`);
  // SPEC-v40 3 (U10): 200 obus tek ikonda ya da 20 ikonda: duzey hedef basina bir kez, iki ayarda da ayni buyukluk
  const one = run([unit('a', 0, { art: 200 })], [unit('b', 20, { dummy: BIG })], { rounds: 3, balance: {} });
  const split = run(Array.from({ length: 20 }, (_, i) => unit(`a${i}`, 0, { art: 10 })), [unit('b', 20, { dummy: BIG })], { rounds: 3, balance: {} });
  assert.ok(!run([unit('a', 0, { art: 200 })], [unit('b', 20, { dummy: BIG })], { rounds: 3 }).replay.rounds[0].shots.some((x) => 'dmg' in x), 'yeni girdisiz rapor dmg yazmaz');
  assert.ok(one.replay.rounds[0].shots.every((s) => s.dmg > 0), 'atis gercek hasari tasir');
  near1(civ(one), civ(split), 0.15, 'pay 0: ikon duzeni sonucu degistirmez');
  near1(civ(one, { civilianVolume: 1 }), civ(split, { civilianVolume: 1 }), 0.15, 'pay 1: ikon duzeni sonucu degistirmez');
  // Ayni ikonda menzil disi obus hasar vermez, sivil kayba eklenmez
  const jets = run([unit('a', 0, { bomb: 300 })], [unit('b', 200, { dummy: BIG })], { rounds: 2, balance: {} });
  const jetsArt = run([unit('a', 0, { bomb: 300, art: 2000 })], [unit('b', 200, { dummy: BIG })], { rounds: 2, balance: {} });
  // (tohumlu rastgelelik ek satirla kayar: ayni buyukluk yeter; eski hesapta 2000 obus kaybi 5-6 katina cikariyordu)
  near1(civ(jetsArt, { civilianVolume: 1 }), civ(jets, { civilianVolume: 1 }), 0.15, 'menzil disi obus');
  // Ayni bombardiman bir ya da bes hedefe gidince sivil toplami ayni buyuklukte
  const oneT = run([unit('a', 0, { art: 1000 })], [unit('b', 20, { dummy: 5000 })], { rounds: 2, balance: {} });
  const fiveT = run([unit('a', 0, { art: 1000 })], Array.from({ length: 5 }, (_, i) => unit(`b${i}`, 20, { dummy: 1000 })), { rounds: 2, balance: {} });
  near1(civ(fiveT, { civilianVolume: 1 }), civ(oneT, { civilianVolume: 1 }), 0.25, 'pay 1: hedeflere bolunme');
  // Animasyon zaman cizelgesi dmg alanini tasimaz
  assert.ok(!JSON.stringify(fxTimeline(one, [marker('a', 0), marker('b', 20 / KM)])).includes('"dmg"'));
});

test('denge: firtina notu yuvarlanmis azalmasi 0 olan dolayli ates parcasini yazmaz', () => {
  const n = conditionNotes({ weather: 'storm' }, { storm: 0.02 });
  assert.equal(n.length, 1);
  assert.ok(!n[0].tr.includes('dolaylı') && !n[0].en.includes('indirect'), n[0].tr);
  assert.ok(conditionNotes({ weather: 'storm' })[0].tr.includes('dolaylı ateş %15'));
});

test('denge: saklanan rapor (normalizeBattle) atisin dmg alanini korur, gecersiz dmg atilir', async () => {
  const { normalizeBattle } = await import('../../shared/schema.js');
  const r = run([unit('a', 0, { art: 200 })], [unit('b', 20, { dummy: BIG })], { rounds: 2, balance: {} });
  const stored = normalizeBattle(r);
  assert.deepEqual(stored.replay.rounds.map((x) => x.shots.map((s) => s.dmg)), r.replay.rounds.map((x) => x.shots.map((s) => s.dmg)));
  const bad = structuredClone(r);
  bad.replay.rounds[0].shots[0].dmg = 'cok';
  bad.replay.rounds[1].shots[0].dmg = -5;
  const cleaned = normalizeBattle(bad);
  assert.ok(!('dmg' in cleaned.replay.rounds[0].shots[0]) && !('dmg' in cleaned.replay.rounds[1].shots[0]));
});

test('denge: kirpilan atislarin atesi (rest) ve 0/cok buyuk dmg saklanan raporda korunur', async () => {
  const { normalizeBattle } = await import('../../shared/schema.js');
  const civ = (r, balance) => civilianEstimate({ report: r, items: r.sides.flatMap((s) => s.units).map((u) => marker(u.itemId, 20 / KM)), places: PLACES, balance })
    .reduce((n, c) => n + c.casualties, 0);
  // 8 turda tur basina 18 atis: 150 ikonlu bolunmus kuvvetin cogu kirpilir, rest olarak sayilir
  const one = run([unit('a', 0, { art: 600 })], [unit('b', 20, { dummy: BIG })], { rounds: 8, balance: {} });
  const many = run(Array.from({ length: 150 }, (_, i) => unit(`a${i}`, 0, { art: 4 })), [unit('b', 20, { dummy: BIG })], { rounds: 8, balance: {} });
  assert.ok(many.replay.rounds[0].rest && many.replay.rounds[0].rest.length > 0, 'kirpilan ates rest tasir');
  // SPEC-v8 1 (gece denetimi bulgu 2): kayit kirpilan atislarin guc duzeyi toplamini (pw) da tasir
  assert.ok(many.replay.rounds.every((r) => (r.rest || []).every((x) => Number.isInteger(x.pw) && x.pw > 0)), 'rest pw tasir');
  const stored = normalizeBattle(many);
  assert.deepEqual(stored.replay.rounds[0].rest, many.replay.rounds[0].rest, 'saklanan rapor rest i korur');
  const ratio = civ(normalizeBattle(many), { civilianVolume: 1 }) / civ(normalizeBattle(one), { civilianVolume: 1 });
  assert.ok(ratio > 0.6 && ratio < 1.6, `pay 1: kirpma orantiyi bozmaz: ${ratio}`);
  assert.equal(civ(normalizeBattle(many)), civ(many), 'pay 0: saklanan rapor ayni sivil kaybi verir');
  // pay 0 da kirpilan atesi duzeyiyle sayar (SPEC-v8 1): bolunmus kuvvetin sivil kaybi sifira inmez
  assert.ok(civ(many) > 0, 'pay 0: kirpilan ates sayilir');
  // dmg 0 korunur, cok buyuk dmg kirpilir
  const r = structuredClone(one);
  r.replay.rounds[0].shots[0].dmg = 0;
  r.replay.rounds[1].shots[0].dmg = 5e9;
  const n = normalizeBattle(r);
  assert.equal(n.replay.rounds[0].shots[0].dmg, 0);
  assert.equal(n.replay.rounds[1].shots[0].dmg, 1e9);
});
