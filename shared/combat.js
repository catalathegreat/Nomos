// Savas simulasyonu motoru (docs/SPEC-v5.md 3; tahkimat, cephane, ikmal, deneyim, kosullar ve denge docs/SPEC-v6.md 2).
// Saf fonksiyon: ag, disk, saat ya da Math.random yok; ayni girdi ve tohum ayni raporu verir. Kurgusal MUN kriz oyunu
// mekanigidir: birlik adlari ve puanlari kullanicidan gelir, asagidaki tablolar gercek silah verisi degil, oyun dengesi icin
// kategori olcekleridir.
//
// Model: Lanchester benzeri turlar. Her turda butun satirlar ayni anda, turun basindaki sayilarla ates eder; kayiplar tur
// sonunda dusulur. Bir satirin atesi hedef satirlara once dagitilir, sonra zirh, savunma, siper ve durusla zayiflatilir.
// Sayilar tur boyunca kesirli tasinir, yalniz raporda tohumlu olasilikla tam sayiya iner: 1 tankin yuzde 25 kaybi 4 kosunun
// birinde 1 tank demektir. Yalniz kirilan yan esigin altinda gorunmez, onun kucuk satirlari asagi yuvarlanir. Kirilma ve kazanan
// yalniz catismaya giren satirlardan olculur.
import { withPairedNames } from './paired-names.js';
import { MIN_ROUNDS, MAX_ROUNDS, DEFAULT_ROUNDS } from './units.js';
import {
  kmToRoute, interceptsAir, releasePoint, releaseKm, isEmitter, isShortRangeAirDefense, standoffHit, SEAD_WEIGHT, SEAD_RADAR_WEIGHT, SEAD_GROUND_HIT,
  normalizeBalance, haversineKm,
  drawsCounterFire,
} from './strike.js';

// v19: combat.js bolundu. Sabitler shared/combat-tables.js, guc hesabi shared/combat-factors.js, rapor parcalari
// shared/combat-report.js; tasinan disa aktarimlar burada yeniden disa aktarilir (ice aktarma yollari ayni).
import {
  ROUND_SCALE, RANDOM_SPREAD, CONTACT_KM, CONTACT_OUT_OF_RANGE, CLOSED_FIRE_START, CLOSED_FIRE_MAX, POSTURE_EXPOSURE,
  ATTACK_SHOCK_ROUNDS, BREAK_LOSS, PURSUIT_RATE, LOSS_MORALE_DROP, VISUAL_STEALTH, PILOT_DETECTION,
  EYE_DETECTION, SURPRISE_BONUS, UNOBSERVED_FIRE, RADAR_BONUS, AIR_FALLOFF_KM, AIR_MIN_WEIGHT, MAX_ROUND_EVENTS,
  MAX_V6_NOTES, MAX_NAMES_IN_NOTE, MAX_REPLAY_SHOTS, DRAW_MARGIN, GONE, AIR_EDGE, INTERCEPT_PRESSURE, ESCORT_WEIGHT,
  ESCORT_AIR_FIRST, SENSOR_MIN_COUNT, NAKED_EYE, AMMO_LOW, AMMO_USE, CUT_OFF_FIRE, VETERANCY_STEP, VETERANCY_LEVELS,
  BREAK_MIN, BREAK_MAX, COHESION_MORALE, COHESION_VETERAN, COHESION_CUT_OFF, COHESION_SHAKEN, COHESION_FORT,
  COHESION_POSTURE, SHAKEN_FIRE, RESERVE_TRIGGER, RESERVE_ROUND_MIN, defaultReserveRound, HQ_FIRE, HQ_BREAKDOWN,
  COHESION_HQ, COHESION_HQ_LOST, COMBINED_KM, COMBINED_ATGM_SHIELD, combinedArmsFactor, supplySaving, jammedDetection,
  airSuperiorityPressure, clamp, pct, decimalTr, KAMIKAZE_INTERCEPT, KAMIKAZE_JAM_LOSS, KAMIKAZE_JAM_ACC, CARRIER_WING,
  CARRIER_CIWS_KM, ARMOR_FALLBACK, KAMIKAZE_SHARED_FIRE, CARRIER_FLAK, CARRIER_SENSOR_KM, SIEGE_FIRE,
} from './combat-tables.js';
import {
  createRng, seedOf, detectionChance, closedFire, sightFactor, spotterFactor, heightFactor, coverReduction,
  vehicleRoughPenalty, normalizeConditions, conditionEffects, ammoFactor, veterancyFactor, casualtiesOf, repairableOf,
  armorFactor, sensorRole, pairView, SEA_BLOCK_KM, createNotes, roundsEn, sideLabel, engagedMass, sideLoss, buildSide,
  posturePhrase, roundsOf, buildLine, siegeBreak, peopleLost,
} from './combat-factors.js';
import { crewOf } from './crew.js';
import { EMBARK_CATEGORIES, launchedOf, airWingMaxOf } from './airwing.js';
import { createMissileShield, missileRowsOf, missileNotes, missileSums } from './combat-missiles.js';
import { landingFactors } from './landing.js';
import {
  spotOf, shareSeen, spillOver, spotNotes, attackShock, STANDOFF_LINE_FIRE, REAL_INTERCEPT, closeAssault, reachFactor, STEP_AMMO_MAX,
  tireUnit, tireNotes, netChance, bestChance, armorRule, launchWaves, kamiRowsOf, COUNTER_FIRE, isCounterLine, counterNotes, SUB_HUNT_KM, SUB_HUNT_DETECTION, SUB_HUNT_HELICOPTER, isSubHunter, SUB_SHORE_PRIORITY,
} from './combat-real.js';
import { outcomeOf, conditionNotes, fxOf, replayRound, factionsOf, battleReasons } from './combat-report.js';
export {
  MAX_UNIT_COUNT, ROUND_SCALE, RANDOM_SPREAD, CONTACT_KM, CONTACT_OUT_OF_RANGE, PARTIAL_LOS, CLOSED_FIRE_START,
  CLOSED_FIRE_MAX, CLOSED_FIRE_STEP, CLOSED_ASSAULT_STEP, FIRST_SHOT, FIRST_SHOT_ROUNDS, HEIGHT_MAX_BONUS,
  HEIGHT_FULL_M, SLOPE_FULL_DEG, COVER_MAX, COVER_RUGGED, COVER_URBAN, VEHICLE_ROUGH_MAX, VEHICLE_RUGGED, VEHICLE_URBAN,
  POSTURE_EXPOSURE, ATTACK_SHOCK, ATTACK_SHOCK_ROUNDS, BREAK_LOSS, PURSUIT_RATE, LOSS_MORALE_DROP, STEALTH_SAFE_GAP,
  DETECT_BASE, DETECT_PER_POINT, DETECT_MAX, VISUAL_STEALTH, PILOT_DETECTION, EYE_DETECTION, SURPRISE_BONUS,
  UNOBSERVED_FIRE, SPOTTER_BONUS, RADAR_BONUS, EVADE_SPREAD, EVADE_MIN, AIR_FALLOFF_KM, AIR_MIN_WEIGHT, SPEED_DODGE_FAR,
  SPEED_DODGE_NEAR, SPEED_FLEE, ARMOR_RESIDUAL, MAX_SENSOR_DETECTION, FORT_KINDS, AMMO_FULL, AMMO_LOW,
  AMMO_FLOOR_DIRECT, AMMO_USE, CUT_OFF_FIRE, MAX_VETERANCY, VETERANCY_STEP, VETERANCY_LEVELS, REPAIR_SHARE, BREAK_MIN,
  BREAK_MAX, COHESION_MORALE, COHESION_VETERAN, COHESION_CUT_OFF, COHESION_SHAKEN, COHESION_FORT, COHESION_POSTURE,
  SHAKEN_FIRE, RESERVE_TRIGGER, RESERVE_ROUND_DEFAULT, RESERVE_ROUND_MIN, defaultReserveRound, HQ_FIRE, HQ_BREAKDOWN,
  COHESION_HQ, COHESION_HQ_LOST, COMBINED_KM, COMBINED_STEP, COMBINED_ATGM_SHIELD, COMBINED_CLASSES, SUPPLY_SAVING,
  armsClassOf, combinedArmsFactor, supplySaving, EW_JAM, jammedDetection, airSuperiorityPressure, CAPTURE_SHARE,
  WOUNDED_SHARE, EQUIPMENT_CAPTURE_SHARE, TIMES, WEATHERS, KAMIKAZE_INTERCEPT, KAMIKAZE_JAM_LOSS, KAMIKAZE_JAM_ACC,
  CARRIER_WING, CARRIER_CIWS_KM, KAMIKAZE_SHARED_FIRE, CARRIER_FLAK, CARRIER_SENSOR_KM,
} from './combat-tables.js';
export {
  mixSeed, detectionChance, closedFire, sightFactor, spotterFactor, heightFactor, coverReduction, normalizeConditions,
  weatherEffects, conditionEffects, ammoFactor, fortReduction, veterancyFactor, casualtiesOf, repairableOf, armorFactor,
  SEA_BLOCK_KM,
} from './combat-factors.js';
export {
  OUTCOMES, OUTCOME_LABELS, DECISIVE_LOSS, STALEMATE_LOSS, outcomeOf, conditionNotes, REPLAY_FULL_VALUE,
} from './combat-report.js';

export { DEFAULT_BALANCE, BALANCE_LIMITS, normalizeBalance, haversineKm } from './strike.js';
// Tur sinirlari units.js'te tek yerde (istemci ve sunucu da oradan okur); motorun eski disa aktarimi korunur
export { MIN_ROUNDS, MAX_ROUNDS, DEFAULT_ROUNDS } from './units.js';

// SPEC-v22: ucak gemisinin hava grubu (embarked) icin simulateBattle'in yardimcilari. Duzeltme D-3 (v22 3. gecis): bu
// bloklar modul duzeyindedir, cunku simulateBattle govdesine eklendiklerinde islevin bayt kodu V8'in TurboFan sinirini
// (--max-optimized-bytecode-size, 61440) asti ve her catisma eniyilenmeden kostu. Davranis govdedekiyle aynidir; bekci
// test/v22-duzeltme.test.js "D-3"

// SPEC-v44 1.4: denizden cikan birligin bu adimdaki carpanlari ve aldigi ates (havadaki ucagi etkilenmez)
function landingStep(landers, round) {
  for (const u of landers) u.landNow = u.joined ? landingFactors(u.landing, round - u.joined + 1) : null;
}
function landingHits(landers) {
  for (const u of landers) {
    if (!u.landNow) continue;
    const { hit } = u.landNow;
    for (const l of u.lines) {
      if (!l.cat || l.cls === 'air') continue;
      l.incoming *= hit;
      l.steady *= hit;
      for (const x of [l.kamiIn, l.wingIn]) if (x) x.hits = x.hits.map((v) => v * hit);
    }
  }
}

// SPEC-v22: gemideki hava araclari. Her tur icin ayri bir hava araci satiri buildLine ile kendi kartindan kurulur (puan,
// menzil, hedef onceligi, gizlilik, kategori kurallari): konumu geminin ikonu, sayisi kalkan (sorti) sayisi. Satir v21
// hava grubu gibi yalniz yanin satir listesine girer (wing: true): tabloda ve yanin kitlesinde yok, batan gemiyle gider,
// dusurulen sayi raporun gemi satirinda (embarked) battle:apply ile kalici duser. Karsilayan (role: 'screen') ikonda yalniz
// havaya onceligi olan savas ucaklari kalkar (strike.js canIntercept kurali; helikopter ve IHA ucusu karsilamaz).
// Kalkmayan hava araci gemide kalir, catismaya girmez; gemi batarsa batan pay kadari gemiyle gider (rapor)
function embarkWings(u, ship, flies, typesById, decks, wings, groundedWings) {
  const deck = { unit: u, ship, types: [], overCap: 0 };
  decks.push(deck);
  ship.deck = deck;
  // Duzeltme M-2: kapasite (gemi sayisi x airWingMax) ustundeki hava araci kalkmaz. Sunucu yazarken kapasiteyi denetler; bu
  // kural kart sonradan degistiginde ya da geri alindiginda kalan asimi motorda sinirlar ve raporda notla gosterir
  let room = ship.before > 0 ? ship.before * airWingMaxOf(typesById.get(ship.typeId)) : 0;
  for (const e of ship.embarkedRaw) {
    const type = e ? typesById.get(e.typeId) : null;
    if (!type || !EMBARK_CATEGORIES.includes(type.category)) continue; // gecersiz tur yok sayilir (sunucu yazarken reddeder)
    const aboard = Math.max(0, Math.floor(Number(e.count) || 0));
    const rec = { typeId: e.typeId, type, aboard, launched: launchedOf(e), line: null };
    rec.held = aboard - rec.launched; // Kriz Masasinin sorti secimiyle gemide kalan (duzeltme U-4)
    if (rec.launched > room) {
      deck.overCap += rec.launched - room;
      rec.launched = room;
    }
    room -= rec.launched;
    deck.types.push(rec);
    if (!flies || !(rec.launched > 0) || !(ship.before > 0)) continue;
    if (ship.ashore) { // duzeltme DG-1: karadaki geminin hava grubu kalkmaz
      groundedWings.add(u);
      continue;
    }
    const w = buildLine({ typeId: e.typeId, count: rec.launched }, u, u.side, typesById);
    if (u.role === 'screen' && !(w.cat.key === 'fighter' && w.pri.air > 0)) continue;
    Object.assign(w, {
      name: `${ship.name} hava grubu: ${type.name}`, nameEn: `${ship.name} air wing: ${type.name}`,
      wing: true, embarked: true, ship, wingHit: 0, perShip: rec.launched / ship.before, withShip: 0,
    });
    rec.line = w;
    wings.push(w);
    u.side.lines.push(w);
    (u.wings || (u.wings = [])).push(w);
  }
}

// SPEC-v22: gemideki hava grubunun tur tur sonucu (tabloya bagli tam sayilar). lost dusurulen; withShip batan gemiyle giden:
// havadaki pay (inecek guverte kalmadi, v21 hava grubu kurali ve duzeltme M-1) ile gemide kalan payin gemi kaybi orani kadari;
// after battle:apply'in gemiye yazacagi kalan sayi. Kalkmayan hava araci yalniz batan gemiyle kaybolur
function settleDecks(decks, typesById) {
  for (const d of decks) {
    const sunk = d.ship.before > 0 ? (d.ship.before - d.ship.after) / d.ship.before : 0;
    for (const t of d.types) {
      // Kalkip hic ucmayan (menzilde hedef yok, cephanesiz) hava araci gemide kalmis sayilir. Duzeltme M-1: havada dusurulen
      // hava araci ucmus sayilir (menzilde hedefi olmasa da kalkti ve hedef oldu); kaybi rapora ve battle:apply'a girer
      const w = t.line && (t.line.flownRounds > 0 || t.line.fired || t.line.shownLost > 0) ? t.line : null;
      t.flown = w ? t.launched : 0;
      t.lost = w ? w.shownLost : 0;
      t.withShip = (w ? w.shownWithShip : 0) + Math.round((t.aboard - t.flown) * sunk);
      t.after = Math.max(0, t.aboard - t.lost - t.withShip);
      t.inflicted = w ? w.wingHit : 0;
    }
    // Duzeltme M-2: gemi kaybindan sonra kalan hava araclari kalan gemilerin kapasitesine sigar; yuvarlama farki (ve varsa onceki
    // asim) batan gemiyle gider, en kalabalik turden baslayarak. Boylece raporun wingAfter'i battle:apply'in yazdigiyla ayni
    if (sunk > 0) {
      let over = d.types.reduce((n, t) => n + t.after, 0) - d.ship.after * airWingMaxOf(typesById.get(d.ship.typeId));
      while (over > 0) {
        let big = null;
        for (const t of d.types) if (t.after > 0 && (!big || t.after > big.after)) big = t;
        if (!big) break;
        big.after -= 1;
        big.withShip += 1;
        over -= 1;
      }
    }
  }
}

// SPEC-v22: hava grubu tanimli gemi basina bir satir; ust alanlar v21 satiriyla ayni anlamda (eski arayuz okur), embarked tur
// tur: aboard gemideki, launched kalkan, lost dusurulen, withShip batan gemiyle giden, inflicted verdirilen kayip (yaklasik).
// Satir hava araci kalktiysa, ates ettiyse ya da gemiyle hava araci gittiyse yazilir. Karsilayan ikonun gemisi role tasir
// (kayiplari battle:apply ile kalici duser, tablo onu da gostermeli)
// Duzeltme U-4: Kriz Masasinin sorti secimiyle gemide kalan (ya da kapasite ustunde kalkmayan) hava grubu da tabloda gorunur
function deckRowsOf(decks) {
  return decks.filter((d) => d.overCap > 0 || d.types.some((t) => t.flown > 0 || t.lost > 0 || t.withShip > 0 || t.held > 0))
    .map((d) => {
      const sum = (k) => d.types.reduce((n, t) => n + t[k], 0);
      const withShip = sum('withShip');
      return {
        itemId: d.unit.itemId, typeId: d.ship.typeId, name: d.ship.name, side: d.ship.side.key, ...(d.unit.role ? { role: d.unit.role } : {}),
        aircraft: sum('flown'), flown: d.types.reduce((n, t) => Math.max(n, t.flown && t.line ? t.line.flownRounds : 0), 0), lost: sum('lost'),
        ...(withShip > 0 ? { withShip } : {}), inflicted: Math.round(sum('inflicted')),
        embarked: d.types.map((t) => ({
          typeId: t.typeId, name: t.type.name, category: t.type.category, aboard: t.aboard, launched: t.flown, lost: t.lost,
          ...(t.withShip > 0 ? { withShip: t.withShip } : {}), ...(t.lost > 0 && crewOf(t.type.category) ? { crew: peopleLost(t.lost * crewOf(t.type.category), 0) } : {}), inflicted: Math.round(t.inflicted),
        })),
      };
    });
}

// Rapor sirasi ikon ve satir sirasi. Yalniz hava grubu tanimli gemi varken cagrilir; yoksa wingRows eskisiyle ayni kalir
function carrierRowsOf(wingRows, deckRows, units) {
  return [...wingRows, ...deckRows].map((row) => ({ row, at: units.find((u) => u.itemId === row.itemId) }))
    .map((x) => ({ ...x, key: x.at.uid * 1000 + x.at.lines.findIndex((l) => l.typeId === x.row.typeId) }))
    .sort((a, b) => a.key - b.key).map((x) => x.row);
}

// SPEC-v22: gemideki hava grubu notu gemi basina (yalniz ana birimler; karsilayan gemi ozetin "Karşılamaya çıkan" cumlesinde)
function deckNotes(notes, decks, deckRows) {
  for (const n of deckRows) {
    const d = decks.find((x) => x.unit.itemId === n.itemId && x.ship.typeId === n.typeId);
    // Duzeltme M-2: kapasite ustunde kalan hava araci kalkmadi (karsilayan gemide de)
    if (d.overCap > 0) {
      notes.add(
        `carrier-cap:${d.unit.uid}:${n.typeId}`,
        `Kapasite: ${d.unit.title} / ${n.name} hava grubunda ${d.overCap} hava aracı gemilerin kapasitesini aşıyor; fazlası kalkmadı. Gemi sayısını artırın ya da hava aracı çıkarın.`,
        `Capacity: ${d.unit.title} / ${n.name} air wing has ${d.overCap} aircraft over the ships' capacity; the excess did not take off. Add ships or remove aircraft.`,
      );
    }
    if (n.role) continue;
    const list = (key, en) => n.embarked.filter((e) => e[key] > 0).map((e) => `${e.name} ${e[key]}`).join(', ') || (en ? 'none' : 'hiçbiri');
    // Duzeltme M-4 ve U-4: hic hava araci ucmadiysa "hava saldirisi" notu yazilmaz. Gemi battiysa gemideki hava araclari gemiyle
    // gitti; batmadiysa ve Kriz Masasi hava grubunu gemide tuttuysa bu soylenir
    if (!n.aircraft) {
      const held = d.types.filter((t) => t.held > 0).map((t) => `${t.type.name} ${t.held}`).join(', ');
      if (n.withShip) {
        notes.add(
          `carrier:${d.unit.uid}:${n.typeId}`,
          `Uçak gemisi battı: ${d.unit.title} / ${n.name}: gemideki ${n.withShip} hava aracı gemiyle birlikte gitti. Rapor uygulanınca gemideki hava grubundan düşer.`,
          `Carrier sunk: ${d.unit.title} / ${n.name}: ${n.withShip} aircraft aboard went down with the ship. They are removed from the carrier's air wing when the report is applied.`,
        );
      } else if (held) {
        notes.add(
          `carrier:${d.unit.uid}:${n.typeId}`,
          `Uçak gemisi: ${d.unit.title} / ${n.name} hava grubu Kriz Masasının seçimiyle gemide kaldı (${held}); gemi saldırmadı.`,
          `Carrier: ${d.unit.title} / ${n.name} air wing stayed aboard by the Crisis Staff's choice (${held}); the ship did not attack.`,
        );
      }
      continue;
    }
    const downTr = n.lost ? `hava savunması ve karşılama ${n.lost} hava aracını düşürdü (${list('lost')})` : 'hava savunması ve karşılama hiçbirini düşüremedi';
    const downEn = n.lost ? `air defense and interceptors shot down ${n.lost} (${list('lost', true)})` : 'air defense and interceptors shot none down';
    const sunkTr = n.withShip ? `, ${n.withShip} hava aracı batan gemiyle birlikte gitti` : '';
    const sunkEn = n.withShip ? `, ${n.withShip} went down with the sunken ship` : '';
    const flewTr = n.aircraft ? `(${list('launched')} kalktı) saldırdı` : 'kalkmadı';
    const flewEn = n.aircraft ? `(${list('launched', true)} took off) attacked` : 'did not take off';
    notes.add(
      `carrier:${d.unit.uid}:${n.typeId}`,
      `Uçak gemisi hava saldırısı: ${d.unit.title} / ${n.name} hava grubu ${flewTr}; ${downTr}${sunkTr}, yaklaşık ${n.inflicted} birlik kaybı verdirdi. Düşen hava araçları rapor uygulanınca gemideki hava grubundan düşer.`,
      `Carrier air strike: ${d.unit.title} / ${n.name} air wing ${flewEn}; ${downEn}${sunkEn}, causing about ${n.inflicted} ${n.inflicted === 1 ? 'unit' : 'units'} of losses. Lost aircraft are removed from the carrier's air wing when the report is applied.`,
    );
  }
}

// SPEC-v21 2 ve SPEC-v22: ucak gemisi satirlarinin hava grubu (soyut hava grubu ya da gemideki hava araclari). Aciklama
// simulateBattle'da cagrildigi yerde; govdeden ayri olmasinin gerekcesi duzeltme D-3 (yukarida)
function launchCarrierWings(units, strike, typesById, decks, wings, groundedWings) {
for (const u of units) {
  const flies = strike ? (u.side.index === 0 ? !u.role : u.role === 'screen') : !u.role;
  for (const ship of u.lines) {
    if (!ship.cat || ship.fire !== 'carrier') continue;
    // buildLine'in gucu (PROFILES.carrier.power x hasar x carpan) hava grubundaki tek ucagin gucudur
    const power = ship.power;
    const range = ship.range;
    const pri = ship.pri;
    // Duzeltme M-7: gemi saldiri atesi yapmaz, yalniz yakin savunmasiyla kendisine dalan ucaga ates eder (hava hedefi,
    // erisim CARRIER_CIWS_KM, guc CARRIER_FLAK x ucak gucu). Duzeltme M-6: ag sensoru erisimi CARRIER_SENSOR_KM (kartin
    // menzili hava grubunun muharebe yaricapidir, sensor erisimi degil)
    ship.power = power * CARRIER_FLAK;
    ship.pri = { infantry: 0, vehicle: 0, air: pri.air, sea: 0 };
    ship.range = CARRIER_CIWS_KM;
    ship.sensorKm = Math.min(range, CARRIER_SENSOR_KM);
    ship.flak = true;
    // SPEC-v22: gemideki hava grubu tanimliysa (embarked, bos dizi dahil) soyut hava grubu kurulmaz; hava araclari kendi
    // turleriyle kalkar (embarkWings). Alan yoksa asagidaki v21 kurali birebir
    if (ship.embarkedRaw) {
      embarkWings(u, ship, flies, typesById, decks, wings, groundedWings);
      continue;
    }
    const perShip = CARRIER_WING.base + CARRIER_WING.perCommand * ship.command;
    const n = Math.round(ship.before * perShip);
    if (!flies || !(n > 0)) continue;
    // Duzeltme DG-1 (SPEC-v21 2.2): karadaki geminin hava grubu kalkmaz. Satir kurulmaz: sorti, gorulme zari, hava savunmasi,
    // kamikaze karsilamasi ve rapor onu gormez; karadaki gemi notu bunu ayrica yazar
    if (ship.ashore) {
      groundedWings.add(u);
      continue;
    }
    const w = {
      ...ship, name: `${ship.name} hava grubu`, nameEn: `${ship.name} air wing`, before: n, count: n, after: n,
      power, range, pri, sensorKm: undefined, flak: false, cls: 'air', fire: 'air', hp: CARRIER_WING.hp, armor: ARMOR_FALLBACK.air, toughness: 1,
      detection: 0, stealth: 0, stealthy: true, speed: 1, morale: 1, moraleEdge: 0, dodgeFar: 1, dodgeNear: 1, flee: 1,
      command: 0, arms: null, exposure: new Map(), seenBy: new Set(), wing: true, ship, wingHit: 0, perShip: n / ship.before, withShip: 0,
    };
    wings.push(w);
    u.side.lines.push(w);
    (u.wings || (u.wings = [])).push(w);
  }
}
}

// v24 hiz: ates dongusunun duz dizileri. Satir nesneleri cok bicimlidir (hava grubu, kamikaze, gemi ve ikmal ek alan tasir), V8
// onlarin alanlarina cift basina yavas erisir; dongu cift basina yalniz bu dizileri okur. Kural ve islem sirasi degismez.
const CLASS_KEYS = ['infantry', 'vehicle', 'air', 'sea'];
const INFANTRY = 0;
const VEHICLE = 1;
const AIR = 2;
const AIM_STEALTHY = 1;
const AIM_ROLE = 2; // uzaktan vurusta karsilayan ucak: yalniz ucak vurur
const AIM_EMITTER = 4;
const AIM_RADAR = 8; // radar avinda once aranan (radar, elektronik harp)
const AIM_ARMOR = 16;
const AIM_GROUNDED = 32;
const AIM_SEEN_NET = 64;
const AIM_SEEN_BY = 128;
const AIM_GROUND = 256; // SPEC-v46 O9: uzaktan vurusta vuranin kara ya da deniz satiri, yalniz karsi ates vurur
const FX_KEYS = ['intercept', 'strike', 'flak', 'missile', 'rocket', 'shell', 'cannon', 'tracer'];

// Yanin vurulabilir satirlari. at satirin yan listesindeki sirasi, air ucaklar arasindaki sirasi, start ve end ikonun satir
// araligi (ikonun satirlari ardisiktir, hava gruplari listenin sonunda); incoming, steady, topHit, topSource adimin ates birikimi
function createAim(lines, unitCount) {
  const size = lines.length;
  const num = () => new Float64Array(size);
  const int = () => new Int32Array(size);
  return {
    n: 0, lines: new Array(size), at: int(), air: int(), cls: new Uint8Array(size), uid: int(), flags: new Uint16Array(size),
    count: num(), hp: num(), evade: num(), incoming: num(), steady: num(), topHit: num(), topSource: new Array(size), touched: new Uint8Array(size),
    boost: num(), airSize: lines.filter((l) => l.cls === 'air').length, shares: new Map(), spotted: new Map(),
    start: new Int32Array(unitCount), end: new Int32Array(unitCount),
  };
}

// Adimin hedef listesi: sayi, sinif ve katilim ates dongusu boyunca degismez (kayip adim sonunda duser), bu yuzden bir kez kurulur
function loadAim(aim, foe, strike, counter = false) {
  let n = 0;
  let airs = 0;
  aim.end.fill(0);
  aim.spotted.clear();
  for (let i = 0; i < foe.lines.length; i++) {
    const t = foe.lines[i];
    // girmemis ihtiyat hedef olmaz. Uzaktan vurusta vuranin kamikaze muhimmatini yalniz hava savunmasi onler (kamikaze
    // adimi); normal catismada yerdeki muhimmat arac gibi hedeftir (duzeltme M-2)
    if (t.count <= 0 || !t.cat || !t.unit.joined || (strike && t.kamikaze)) continue;
    const air = t.cls === 'air';
    // Vuran yalniz hedefi ve onu karsilayan ucaklari vurur; savunma yalniz ucaga ates eder
    if (strike && ((t.unit.role && (!air || !(t.count >= SENSOR_MIN_COUNT))) || (foe.index === 0 && !air && !(counter && t.unit.drawsFire)))) continue;
    aim.lines[n] = t;
    aim.at[n] = i;
    aim.cls[n] = CLASS_KEYS.indexOf(t.cls);
    aim.uid[n] = t.unit.uid;
    aim.flags[n] = (t.stealthy ? AIM_STEALTHY : 0) | (strike && t.unit.role ? AIM_ROLE : 0) | (isEmitter(t.cat) ? AIM_EMITTER : 0)
      | (t.fire === 'sensor' || t.fire === 'jammer' ? AIM_RADAR : 0) | (t.arms === 'armor' ? AIM_ARMOR : 0)
      | (t.grounded ? AIM_GROUNDED : 0) | (t.seenNet || (t.spot && t.spot.any > 0) ? AIM_SEEN_NET : 0) | (t.seenBy.size > 0 ? AIM_SEEN_BY : 0)
      | (strike && foe.index === 0 && !air ? AIM_GROUND : 0);
    aim.count[n] = t.count;
    aim.hp[n] = t.hp;
    aim.evade[n] = t.evade;
    if (air) {
      aim.air[n] = airs;
      // gozle goren satir -> gordugu ucaklarin air sirasi
      if (!t.seenNet) {
        for (const x of t.seenBy) {
          if (!aim.spotted.has(x)) aim.spotted.set(x, []);
          aim.spotted.get(x).push(airs);
        }
      }
      airs += 1;
    }
    if (!t.wing && !aim.end[t.unit.uid]) aim.start[t.unit.uid] = n;
    n += 1;
    if (!t.wing) aim.end[t.unit.uid] = n;
  }
  aim.n = n;
  aim.incoming.fill(0, 0, n);
  aim.steady.fill(0, 0, n);
  aim.topHit.fill(0, 0, n);
  aim.touched.fill(0, 0, n);
  aim.boost.fill(NaN, 0, n);
  for (const row of aim.shares.values()) row.fill(NaN);
}

// Adimin birikimini satirlara yazar (her adim sonunda satirda sifirlanan alanlar)
function flushAim(aim) {
  for (let i = 0; i < aim.n; i++) {
    if (!aim.touched[i]) continue;
    const t = aim.lines[i];
    t.incoming = aim.incoming[i];
    t.steady = aim.steady[i];
    t.engaged = true;
    if (aim.topHit[i] > 0) {
      t.topHit = aim.topHit[i];
      t.topSource = aim.topSource[i];
    }
  }
}

// SPEC-v36 4: tesis yapisi satiri. Girdi satiri structure: true tasiyorsa motor satiri da tasir (buildSide girdinin birim ve satir
// sirasini korur). Motor bunu yalniz uc yerde okur: vurus ozeti (birlik kaybi sayilmaz, tesis hasari yazilir), kayip turleri ve
// onarilabilir kisim (yapida yok) ve rapor satirinin structure alani. Bayraksiz girdide hicbir satir degismez. Rastgele sayi cekmez
function markStructures(rawSides, sides) {
  rawSides.forEach((raw, si) => {
    const list = (raw && raw.units) || [];
    for (let ui = 0; ui < list.length; ui++) {
      const lines = (list[ui] && list[ui].lines) || [];
      for (let li = 0; li < lines.length; li++) {
        const l = sides[si] && sides[si].units[ui] ? sides[si].units[ui].lines[li] : null;
        if (l && lines[li] && lines[li].structure === true) l.structure = true;
        if (l && l.structure && lines[li].place === true) l.place = true; // SPEC-v44 1.3: yerlesim
      }
    }
  });
}

// Vurus ozetinin hedef parcasi (SPEC-v36 4): yapi satiri varsa tesisin hasari, yoksa eski birlik kaybi cumlesi aynen
// scale: denge facilityDamage; yuzde tesise yazilacak hasarla (shared/facility-damage.js) ayni carpan ve sinirla
const structureShare = (lost, before, scale) => Math.min(100, Math.round(((100 * lost) / before) * scale));
function strikeTargetText(lines, hit, scale) {
  const built = lines.filter((l) => l.structure && l.before > 0);
  if (!built.length) {
    return { tr: hit ? `hedefte ${hit} birlik kaybı` : 'hedefte kayıp olmadı', en: hit ? `${hit} units lost at the target` : 'no losses at the target' };
  }
  if (built.every((l) => l.place)) return { tr: 'yerleşim yeri vuruldu', en: 'the settlement was hit' }; // SPEC-v44 1.3
  const before = built.reduce((n, l) => n + l.before, 0);
  const share = structureShare(built.reduce((n, l) => n + l.before - l.after, 0), before, scale);
  const tr = share > 0 ? `tesisin %${share} kadarı yıkıldı` : 'tesiste hasar olmadı';
  const en = share > 0 ? `${share}% of the facility was destroyed` : 'the facility was not damaged';
  return hit ? { tr: `${tr}, hedefte ${hit} birlik kaybı`, en: `${en}, ${hit} units lost at the target` } : { tr, en };
}

// SPEC-v48 A2: uygulamanin iki dilli adlari raporda iki dilde; boyle ad yoksa motor girdiyi aynen alir
export function simulateBattle(input) {
  return withPairedNames(input, runBattle);
}

function runBattle(input) {
  // Uzaktan vurus (SPEC-v5 7): A yani vurur, B yaninda hedef ikon ve role:'screen' hava savunmalari durur. Kara birlikleri
  // karsilik vermez, kirilma yoktur, ucak ucus yolundaki hava savunmasindan ates yer. role:'observer' dost gozcu, ates etmez.
  const strike = input.mode === 'strike';
  const standoff = strike && input.approach !== 'close'; // ucak uzaktan atar: SPEC-v5 7
  const sead = strike && input.approach === 'sead';
  // SPEC-v6: denge ve kosullar. Verilmezse varsayilan, butun carpanlar 1
  const balance = normalizeBalance(input.balance);
  const conditions = normalizeConditions(input.conditions);
  const env = conditionEffects(conditions, balance);
  const roundScale = ROUND_SCALE * balance.lossRate;
  const spotOn = balance.spotShare >= 1; // SPEC-v46 Y10 (shared/combat-real.js)
  const real = balance.realWar >= 1; // SPEC-v46 O8, O9
  const standoffKm = releaseKm(input.approach, balance);
  // Yeni girdilerden biri verildiyse rapor kosullari ve cephane uyarilarini da yazar; hic verilmediyse rapor eskisinin aynisidir
  const extended = input.conditions != null || input.balance != null || (input.sides || []).some((s) => ((s && s.units) || [])
    .some((u) => u && (u.fort !== undefined || u.ammo !== undefined || u.cutOff !== undefined || u.veterancy !== undefined
      || u.shaken !== undefined || u.reserve !== undefined)));
  const rounds = roundsOf(input.rounds);
  const seed = seedOf(input);
  const rng = createRng(seed);
  const notes = createNotes();
  const v6notes = createNotes(MAX_V6_NOTES);
  const typesById = new Map((input.unitTypes || []).map((u) => [u.id, u]));
  const factionNames = new Map((input.factions || []).map((f) => [f.id, f.name]));
  const rawSides = input.sides || [];
  const sides = [buildSide(rawSides[0], 0, typesById, strike), buildSide(rawSides[1], 1, typesById, strike)];
  markStructures(rawSides, sides); // SPEC-v36 4
  const labels = sides.map((s) => sideLabel(s, factionNames));
  const units = [...sides[0].units, ...sides[1].units];
  units.forEach((u, i) => { u.uid = i; });
  const landers = units.filter((u) => u.landing); // SPEC-v44 1.4
  // Arazi gorunumu (saf hesap, rastgele sayi cekmez). Duzeltme DG-1: karadaki gemi kurali hava grubu kurulmadan once
  // belirlenir, cunku karadaki ucak gemisinin hava grubu hic kurulmaz (asagida)
  const views = units.map((a) => units.map((b) => pairView(a, b, a.side === b.side ? null : input.terrain, env.sight)));
  const view = (a, b) => views[a.uid][b.uid];
  // SPEC-v12 3.3: deniz kurali yalniz denge seaBlocks 1 iken ve arazi kaydi su tasiyorsa (waterKm) isler; kapaliyken
  // asagidaki iki kume bos kalir, engage() hicbir ek kosula bakmaz. Karadaki gemi: gemi satiri tasiyan ikonun karsi
  // ikonlarla butun su kayitlari "karada" diyorsa gemi satirlari ates etmez (ikonun oteki satirlari etkilenmez)
  const seaOn = balance.seaBlocks >= 1;
  const seaCutPairs = new Map(); // cift -> aradaki su (km): kesilen dogrudan ates
  const ashoreUnits = new Set();
  if (seaOn) {
    for (const u of units) {
      const ships = u.lines.filter((l) => l.cat && l.cat.group === 'sea');
      if (!ships.length) continue;
      const recs = sides[1 - u.side.index].units.map((e) => view(u, e)).filter((v) => v.available && v.waterKm !== null);
      if (!recs.length || recs.some((v) => v.waterS)) continue;
      for (const l of ships) l.ashore = true;
      if (ships.some((l) => l.before > 0)) ashoreUnits.add(u);
    }
  }
  // SPEC-v21 2: ucak gemisinin hava grubu. Her gemi satiri (normal catismada ana birimler, uzaktan vurusta vuran yan ve
  // karsilayan role:'screen' ikonlar; hedef ikonun hava grubu havalanmaz) icin ayri bir ucak satiri kurulur ve yalniz yanin
  // satir listesine girer: ates dongusu, gorulme zari, hava savunmasi, karsilama ve hava ustunlugu onu ucak olarak gorur; ikonun
  // rapor tablosu (u.lines) gemi satirini tasir. Gemi kendisi ates etmez (gucu sifir). Gemi yoksa liste bostur, hicbir dal ve
  // rastgele sayi sirasi degismez (gerekce ve sabitler shared/combat-tables.js CARRIER_WING)
  const wings = [];
  const groundedWings = new Set(); // karadaki ucak gemisi tasiyan ikonlar (duzeltme DG-1)
  // SPEC-v22: hava grubu tanimli gemiler (gemi satiri ve tur tur gemideki kayitlar). Rapor ve battle:apply bunlardan okur
  const decks = [];
  launchCarrierWings(units, strike, typesById, decks, wings, groundedWings);
  // Satirin ag sensoru erisimi: ucak gemisinde CARRIER_SENSOR_KM (duzeltme M-6), oteki satirlarda menzili (eskisiyle ayni)
  const senseKm = (line) => line.sensorKm ?? line.range;
  const allLines = (u) => (u.wings ? [...u.lines, ...u.wings] : u.lines);
  // SPEC-v8 2. asama: ihtiyat turu (girdide ihtiyat yoksa kullanilmaz) ve karargah satirlari (yalniz normal catisma)
  const hasReserve = units.some((u) => u.reserve);
  // Verilmezse (null, undefined, '') sunucuyla ayni varsayilan: min(3, tur sayisi), en az RESERVE_ROUND_MIN (gece dogrulamasi D-6)
  const rrRaw = input.reserveRound;
  const rr = rrRaw === null || rrRaw === undefined || rrRaw === '' ? NaN : Math.trunc(Number(rrRaw));
  const reserveRound = Number.isFinite(rr) ? clamp(rr, RESERVE_ROUND_MIN, MAX_ROUNDS) : defaultReserveRound(rounds);
  const hqAll = strike ? [] : units.flatMap((u) => u.lines).filter((l) => l.cat && l.cat.key === 'hq');
  for (const l of hqAll) { l.coveredUnits = new Set(); l.boostedUnits = new Set(); l.hqUp = false; l.fellRound = 0; }
  // SPEC-v8 8: birlesik silahlar yalniz normal catismada ve denge > 0 iken; ikmal birligi satirlari (yoksa harcama bugunku gibi)
  const combinedOn = !strike && balance.combinedArms > 0;
  const logAll = units.flatMap((u) => u.lines).filter((l) => l.cat && l.cat.key === 'logistics');
  for (const l of logAll) l.servedUnits = new Set();
  // SPEC-v9 1: hava ustunlugu yalniz normal catismada ve denge 1 iken; elektronik harp satirlari (yoksa kesif bugunku gibi)
  const airSupOn = !strike && balance.airSuperiority > 0;
  const ewAll = units.flatMap((u) => u.lines).filter((l) => l.cat && l.cat.key === 'ew');
  for (const l of ewAll) l.jammedLines = new Set();
  const airSup = [{ pressure: 0, rounds: 0 }, { pressure: 0, rounds: 0 }]; // yan basina rakibine uyguladigi en buyuk baski
  let airContested = false;
  const strikeUnit = strike ? sides[1].units.find((u) => !u.role) : null;
  const unitWord = (n) => (strike ? { tr: 'salvonun', en: n === 1 ? '1 salvo' : `${n} salvos` } : { tr: 'adımın', en: roundsEn(n) });
  const routeKm = (u, base) => {
    if (!strikeUnit) return Infinity;
    return kmToRoute(u, base, standoff ? releasePoint(base, strikeUnit, standoffKm) : strikeUnit);
  };
  const defendsAir = (l) => interceptsAir(l.cat, l.pri.air) || (l.unit.role === 'screen' && l.fire === 'air' && l.pri.air > 0);
  // Onleme ucagi menzili ne olursa olsun en cok INTERCEPT_KM'den kalkar (plan ile ayni kural)
  // SPEC-v21 2: yanin satirlari uzerinden (karsilayan ucak gemisinin hava grubu dahil); gemisiz girdide eskisiyle ayni sonuc
  const interceptorsUp = strike && sides[1].lines.some((l) => l.unit.role && ammoFactor(l.unit.ammo, 'air') > 0 && l.cat && l.fire === 'air' && l.pri.air > 0);
  const reachOf = (line) => (line.unit.role === 'screen' && line.fire === 'air' ? Math.min(line.range, balance.interceptKm) : line.range);
  const reachesFlight = (line, flight, km = reachOf(line)) => !(standoff && isShortRangeAirDefense(line.cat.key)) && routeKm(line.unit, flight.unit) <= km;
  // Hedefin ucaklari yerde yakalanir: arac gibi vurulur, gizlilik isi gormez, havalanmaz
  if (strike) {
    for (const l of sides[1].lines) {
      if (!l.cat || l.cls !== 'air' || l.unit.role) continue; // onleme ucaklari havadadir
      l.cls = 'vehicle';
      l.stealthy = false;
      l.parked = true;
    }
  }
  // SPEC-v21 1: kamikaze IHA satirlari. Normal catismada iki yan, uzaktan vurusta yalniz vuran yan firlatir (hedefteki muhimmat
  // yukarida yerdeki ucak gibi arac sayildi). Firlatan satir ates dongusune, gorulme zarina ve hedef secimine girmez; kendi
  // adiminda (kamikazeStep) saldirir. Kamikaze satiri yoksa liste bostur, hicbir dal ve rastgele sayi sirasi degismez
  const kamiAll = units.flatMap((u) => u.lines).filter((l) => l.cat && l.fire === 'kamikaze' && !l.unit.role && !l.parked);
  for (const k of kamiAll) {
    k.kamikaze = true;
    k.stealthy = false;
    k.launched = 0;
    k.kami = { sent: 0, downed: 0, jammed: 0, hit: 0, inflicted: 0, jamPow: 0 };
    // Muhimmatin ates carpani: ikmal, deneyim, sarsilma ve havanin ucak ateşine etkisi. Firtinada kalkan pay ayrica (flyShare)
    k.kamiMod = (k.unit.cutOff ? CUT_OFF_FIRE : 1) * veterancyFactor(k.unit.veterancy) * (env.fire.air ?? 1) * (k.unit.shaken ? SHAKEN_FIRE : 1);
  }
  // SPEC-v6 satir carpanlari: cephane, ikmal, deneyim, kosul, hava savunma dengesi. Cephanesi biten ucak kalkmaz (grounded),
  // firtinada ucaklarin yarisi kalkar (flyShare). Yeni girdi yoksa fireMod ve flyShare tam 1
  for (const u of units) {
    u.fortCut = u.fort ? balance[u.fort] : 0;
    // SPEC-v8 8: taarruzdaki yanin tahkimati. fortOnAttack 1 iken (varsayilan) carpim hic yapilmaz
    if (u.fortCut > 0 && u.side.posture === 'attack' && balance.fortOnAttack < 1) {
      u.fortCut *= balance.fortOnAttack;
      u.fortOnAttack = true;
    }
    for (const l of allLines(u)) { // SPEC-v21 2: hava grubu da
      if (!l.cat) continue;
      // Ucak gemisinin cephanesi hava grubununkidir (ucak kurali): gemi satiri ates etmez, kamikaze adiminda yakin savunmasi bununla
      l.ammoCut = ammoFactor(u.ammo, l.fire === 'carrier' ? 'air' : l.fire);
      l.grounded = l.cls === 'air' && l.ammoCut === 0;
      l.flyShare = l.cls === 'air' ? (l.grounded ? 0 : env.fly) : 1;
      l.fireMod = l.ammoCut * (u.cutOff ? CUT_OFF_FIRE : 1) * veterancyFactor(u.veterancy) * (env.fire[l.fire] ?? 1)
        * (l.fire === 'aa' ? balance.airDefense : 1) * l.flyShare;
      if (u.shaken) l.fireMod *= SHAKEN_FIRE;
      if (u.morale < 1) l.fireMod *= 1 - SIEGE_FIRE * (1 - u.morale); // SPEC-v44 1.5
      l.accuracyHit = l.standoffHit; // uzaktan atis notu isabet payini gece payindan ayri yazar
      l.standoffHit *= env.standoff;
      if (real) l.fireBase = l.ammoCut > 0 ? l.fireMod / l.ammoCut : 0;
      // Normal catismada cephanesiz ucak ussunde kalir ve uzaktan vurustaki gibi yerde arac sayilir: topcu, tank ve hava
      // vurusu onu vurabilir, gizlilik isi gormez. Vurusta hedefin ucaklari zaten yukarida yerdedir; vuranin ve onleme
      // ikonunun kalkmayan ucagi motorda hedef olmaz.
      if (!strike && l.grounded) {
        l.cls = 'vehicle';
        l.stealthy = false;
      }
    }
  }
  // Duzeltme M-2: normal catismada firlatilmayi bekleyen kamikaze muhimmati yerdedir ve yerdeki ucak kuraliyla hedef olur (arac
  // sinifi, gizlilik yok), uzaktan vurusun hedefindeki muhimmat gibi. Kalkabilen pay (flyShare) yukarida ucak olarak hesaplandi.
  // Muhimmat ateste ucak gibi davranir (gemiye karsi kacinma, resistance). Uzaktan vurusta vuranin muhimmati hedef olmaz
  if (!strike) for (const k of kamiAll) k.cls = 'vehicle';
  const flyingStrike = (l) => strike && l.side.index === 0 && l.cls === 'air';
  for (const s of sides) {
    s.sensors = s.lines.map((l) => ({ line: l, role: sensorRole(l) })).filter((x) => x.role && !x.line.grounded); // kalkmayan ucak gozlemez
    if (strike && s.index === 1) s.sensors = s.sensors.filter((x) => !x.line.parked); // yerdeki ucak havayi gozlemez
    s.hunters = real ? s.lines.filter((l) => isSubHunter(l.cat) && !l.parked && !l.kamikaze) : [];
  }
  // SPEC-v46 O9: iki yan da savunmadaysa duz atis yarisi; vuranlara cevap verebilecek satirlar; denizaltinin kiyiya fuzesi
  const standoffLine = real && !strike && sides.every((s) => s.posture !== 'attack');
  const shock = attackShock(real);
  const intercept = real ? REAL_INTERCEPT : KAMIKAZE_INTERCEPT;
  let counterOn = false;
  if (real && strikeUnit) {
    for (const u of sides[0].units) u.drawsFire = !u.role && drawsCounterFire(u.lines.map((l) => l.cat)); // SPEC-v49 S-2
    if (sides[0].units.some((u) => u.drawsFire)) {
      for (const l of sides[1].lines) if (isCounterLine(l, (u) => view(u, strikeUnit).dist)) counterOn = l.counter = true;
    }
    if (strikeUnit.lines.some((l) => l.structure)) {
      for (const l of sides[0].lines) if (l.cat && l.cat.key === 'submarine') l.pri.vehicle = Math.max(l.pri.vehicle, SUB_SHORE_PRIORITY);
    }
  }

  const alive = (l) => l.cat && l.count > GONE;
  const working = (l) => l.cat && l.count >= SENSOR_MIN_COUNT;
  const enemyOf = (s) => sides[1 - s.index];
  // SPEC-v21 2: hava grubu satirinin Ingilizce adi ayridir (nameEn); oteki satirlarda iki dil ayni ad
  const nameOf = (l, en = false) => (en && l.nameEn) || l.name;
  const lineLabel = (l, en = false) => `${l.unit.title} / ${nameOf(l, en)}`;
  // SPEC-v9 1.3: ag sensorunun bu turdaki kesfi. jam yalniz ew satiri varken yazilir; yoksa satirin kesfi birebir
  const detOf = (line) => (line.jam > 0 ? jammedDetection(line.detection, line.jam) : line.detection);

  // Elektronik harp kapsami (SPEC-v9 1.3), turun basinda: calisan ve catismadaki ew satirinin menzilindeki (ikonlar arasi mesafe)
  // dusman ag sensorleri en buyuk karistirma puanini alir. Girmemis ihtiyattaki ew karistirmaz
  function jamCover() {
    for (const s of sides) for (const x of s.sensors) x.line.jam = 0;
    // Duzeltme M-8: uzaktan vurusta yol uzerindeki perdeleyen (role 'screen') elektronik harp yalniz kamikaze adiminda muhimmati
    // karistirir; vuranin ag sensorlerini karistirmaz (plan onu yalniz kamikaze yolu icin motora verir)
    const active = ewAll.filter((e) => e.jamming > 0 && working(e) && e.unit.joined && !(strike && e.unit.role === 'screen'));
    for (const e of active) {
      for (const x of enemyOf(e.side).sensors) {
        if (x.role !== 'network' || view(e.unit, x.line.unit).dist > e.range) continue;
        x.line.jam = Math.max(x.line.jam, e.jamming);
      }
    }
    // Not icin: sensoru gercekten karistiran (en buyuk puanli) ew satiri
    for (const e of active) {
      for (const x of enemyOf(e.side).sensors) {
        if (x.role === 'network' && x.line.jam === e.jamming && view(e.unit, x.line.unit).dist <= e.range) e.jammedLines.add(x.line);
      }
    }
  }

  // Gorulme yuvarlamasi: yalniz gizlilik puani olan satirlar (ucak, denizalti). Maruz kaldigi yer vurabilecegi dusman birlikleri
  // ve kendi ussudur; sensor bu noktalardan birini kapsiyorsa gorebilir.
  function covers(x, target) {
    if (flyingStrike(target)) return target.exposure.size > 0 && reachesFlight(x.line, target, x.line.sensorKm ?? reachOf(x.line));
    const reach = (u) => view(x.line.unit, u).dist <= senseKm(x.line);
    if (reach(target.unit)) return true;
    for (const uid of target.exposure.keys()) if (reach(units[uid])) return true;
    return false;
  }

  function canSense(x, target) {
    if (target.cls === 'air') return x.line.cat.key !== 'drone'; // IHA gozcudur, hava savunma agina bagli degil
    return x.line.cls === 'sea' && x.role === 'network'; // denizaltiyi yalniz gemi sensoru bulur, radar bulamaz
  }

  const targetMass = (l, t) => l.pri[t.cls] ** 2 * t.count * (t.cls === 'infantry' ? 1 : l.heavyPull);

  // Ucagin bu turda gidecegi birlikler: { uid -> sorti payi }. En yakin hedef belirler, menzil yalniz ust sinirdir
  function planSortie(target) {
    const foe = enemyOf(target.side);
    const canHit = (l) => alive(l) && target.pri[l.cls] > 0;
    const reachable = foe.units
      .filter((u) => !u.role && u.joined) // girmemis ihtiyata ucak gitmez
      .map((u) => ({ uid: u.uid, dist: view(target.unit, u).dist, lines: u.lines }))
      .filter((u) => u.dist <= target.range && u.lines.some(canHit));
    const nearest = Math.min(...reachable.map((u) => u.dist));
    const plan = new Map();
    target.falloff = new Map();
    let total = 0;
    for (const u of reachable) {
      let w = Math.exp(-(u.dist - nearest) / AIR_FALLOFF_KM);
      if (w < AIR_MIN_WEIGHT) {
        target.skippedFar = true;
        continue;
      }
      target.falloff.set(u.uid, w);
      if (spotOn) w *= u.lines.filter(canHit).reduce((n, l) => n + targetMass(target, l), 0); // Y10: sorti ikon basina degil, ikondaki kuvvete gore
      plan.set(u.uid, w);
      total += w;
    }
    for (const [uid, w] of plan) plan.set(uid, w / total);
    // Yere onceligi olmayan eskort da ucusla birlikte gider: onleme ucagi ona da ates edebilir
    if (strike && target.side.index === 0 && !plan.size && strikeUnit && target.pri.air > 0 && interceptorsUp && view(target.unit, strikeUnit).dist <= target.range) {
      plan.set(strikeUnit.uid, 1);
      target.falloff.set(strikeUnit.uid, 1);
    }
    return plan;
  }

  // Notlar icin bugune kadar bakan en iyi sensor; sonradan vurulsa da o gorememistir
  function noteSensor(target, detection, line) {
    target.sensed = true;
    if (detection < (target.bestDetection || 0)) return;
    target.bestDetection = detection;
    target.bestSensor = line.name;
    target.bestSensorEn = nameOf(line, true);
  }

  function rollDetection(target) {
    const foe = enemyOf(target.side);
    target.exposure = target.cls === 'air' ? planSortie(target) : new Map();
    target.sortieUids = [...target.exposure.keys()];
    target.sortieParts = [...target.exposure.values()];
    target.spots = [target.unit, ...target.sortieUids.map((uid) => units[uid])];
    target.seenNet = false;
    target.seenBy = new Set();
    const live = foe.sensors.filter((x) => working(x.line) && x.line.unit.joined && canSense(x, target) && covers(x, target));
    const net = live.filter((x) => x.role === 'network');
    if (spotOn || (real && target.cls === 'sea')) {
      rollShare(target, live, net);
      return;
    }
    let missed = 1; // sensorlerin hepsinin kacirma sansi
    if (net.length) {
      // SPEC-v9 1.3: ag sensorunun kesfi karistirmayla duser (detOf); ew yokken satirin kesfi oldugu gibi
      const best = net.reduce((m, x) => (detOf(x.line) > detOf(m) ? x.line : m), net[0].line);
      const bestDetection = detOf(best);
      noteSensor(target, bestDetection, best);
      const chance = bestChance(target.stealth, net.map((x) => x.line), real);
      missed *= 1 - chance;
      target.seenNet = rng() < chance;
    }
    if (target.seenNet) return;
    for (const x of live) {
      if (x.role === 'network') continue;
      // Gece ve sis gozle kesfi zayiflatir (env.visual puan); radar ve gemi sensoru etkilenmez
      const detection = (x.role === 'pilot' ? PILOT_DETECTION : x.line.detection) - env.visual;
      noteSensor(target, detection, x.line);
      const chance = detectionChance(target.stealth * VISUAL_STEALTH - detection);
      missed *= 1 - chance;
      if (rng() < chance) target.seenBy.add(x.line);
    }
    // Goz, sensorun altina dusmez: zayif radar eklemek sensorsuz halden kotu olmasin. Yalniz aradaki fark zarlanir, boylece
    // toplam gorulme sansi gorulme tablosunu asmaz
    if (!target.exposure.size || target.seenBy.size || standoff) return; // uzaktan atan ucak gozle gorulmez
    const eye = detectionChance(target.stealth - (EYE_DETECTION - env.visual));
    if (eye > 1 - missed && rng() < (eye - (1 - missed)) / missed) target.seenBy.add(NAKED_EYE);
  }

  // SPEC-v46: gorulen pay (Y10) ve denizalti avi (O9). Y10 kapaliyken pay tek zarla gorulduye iner
  function rollShare(target, live, net) {
    let seen = bestChance(target.stealth, net.map((x) => x.line), real);
    if (target.cls === 'sea') {
      for (const l of enemyOf(target.side).hunters) {
        if (working(l) && !l.grounded && l.unit.joined && view(l.unit, target.unit).dist <= Math.min(l.range, SUB_HUNT_KM)) { target.sensed = true; seen = Math.max(seen, detectionChance(target.stealth - (l.detection || SUB_HUNT_DETECTION))); }
      }
    }
    const visual = live.filter((x) => x.role !== 'network');
    const spot = spotOf({ stealth: target.stealth, net: seen, visual, night: env.visual, eye: target.exposure.size > 0 && !standoff });
    if (net.length) target.sensed = true;
    for (const x of live) noteSensor(target, x.role === 'network' ? detOf(x.line) : (x.role === 'pilot' ? PILOT_DETECTION : x.line.detection) - env.visual, x.line);
    if (spotOn) target.spot = spot;
    else target.seenNet = rng() < spot.any;
  }

  const isSeen = (target) => (target.spot ? target.spot.any > 0 : target.seenNet || target.seenBy.size > 0);
  // Gorulmeden vuranin ustunlugu: Y10'da gorulmeyen pay kadar
  const surprise = (shooter) => (shooter.spot ? 1 + (SURPRISE_BONUS - 1) * (1 - shooter.spot.any) : isSeen(shooter) ? 1 : SURPRISE_BONUS);

  // Onleme ucagi ucusun ne kadarini goruyor (onleme baskisi). Ates dongusunun ayni kurali engageAir'de
  const sightOf = (shooter, target) => (target.spot ? shareSeen(shooter, target) : target.seenNet || target.seenBy.has(shooter) ? 1 : 0);

  // Sensor ve gozcu sonuclari yalniz kayip dusunce degisir: tur basina birlik basina bir kez hesaplanir. Yuzlerce satirlik
  // catismada ic donguyu tasiyan budur; catisma sunucuda esitlemeli kosar
  let radarMemo = new Map();
  let observedMemo = new Map();
  const memoKey = (side, unit) => side.index * units.length + unit.uid;

  function radarAt(side, unit) {
    const key = memoKey(side, unit);
    if (radarMemo.has(key)) return radarMemo.get(key);
    let best = 0;
    for (const x of side.sensors) {
      if (x.line.fire !== 'sensor' || !alive(x.line) || !x.line.unit.joined) continue;
      if (view(x.line.unit, unit).dist <= x.line.range) best = Math.max(best, detOf(x.line));
    }
    radarMemo.set(key, best);
    return best;
  }

  function radarBoost(side, unitList) {
    return 1 + (RADAR_BONUS * Math.min(100, Math.max(...unitList.map((u) => radarAt(side, u))))) / 100;
  }

  // Gozcu carpani: hedefe temas mesafesindeki dost birlik tam gorur, kapsayan sensor kesfi kadar
  function observedFire(side, targetUnit) {
    const key = memoKey(side, targetUnit);
    if (observedMemo.has(key)) return observedMemo.get(key);
    const eyes = (l) => working(l) && !flyingStrike(l); // vuran ucak gozcu sayilmaz
    let best = side.units.some((u) => u.joined && view(u, targetUnit).dist <= CONTACT_KM && u.lines.some(eyes)) ? 1 : UNOBSERVED_FIRE;
    for (const x of side.sensors) {
      if (x.role !== 'network' || !working(x.line) || !x.line.unit.joined || view(x.line.unit, targetUnit).dist > senseKm(x.line)) continue;
      best = Math.max(best, spotterFactor(detOf(x.line), x.line.fire === 'sensor'));
    }
    observedMemo.set(key, best);
    return best;
  }

  // Ikonun butun ikonlara uzakligi (view().dist), duz dizi
  const kmRows = new Array(units.length).fill(null);
  function kmRow(u) {
    if (!kmRows[u.uid]) kmRows[u.uid] = Float64Array.from(views[u.uid], (v) => v.dist);
    return kmRows[u.uid];
  }

  // Ucagin atis yapanin menziline giren payi: usse erisen hepsini, hedefe erisen o hedefe giden sortiyi gorur
  // Firtinada ucaklarin yalniz bir kismi havadadir (flyShare): savunma o kadarina ates eder
  function airShare(shooter, target) {
    if (flyingStrike(target)) return target.exposure.size && reachesFlight(shooter, target) ? target.flyShare : 0;
    const km = kmRow(shooter.unit);
    if (km[target.unit.uid] <= shooter.range) return target.flyShare;
    const { sortieUids, sortieParts } = target; // exposure'in duz dizisi (rollDetection), ayni sirada
    let share = 0;
    if (sortieUids) for (let i = 0; i < sortieUids.length; i++) if (km[sortieUids[i]] <= shooter.range) share += sortieParts[i];
    return share * target.flyShare;
  }

  // Ates eden satirin havaya atesinde hedeften bagimsiz olan kisim (loadAirShooter doldurur, engageAir okur)
  const airAim = { shares: null, direct: false, spotted: [], mine: null, radar: false, firstLook: 1 };
  function loadAirShooter(l, aim) {
    airAim.shares = sharesOf(l, aim);
    airAim.direct = l.fire === 'direct';
    // Bu satirin gozle gordugu ucaklar isaretlenir (onceki satirin isaretleri silinir): cift basina kume aramasi yerine
    const { mine } = airAim;
    for (const at of airAim.spotted) mine[at] = 0;
    airAim.spotted = aim.spotted.get(l) || [];
    for (const at of airAim.spotted) mine[at] = 1;
    airAim.radar = l.fire === 'aa' || l.fire === 'indirect';
    // It dalasinda gorulmeden ates eden ilk vurur: gizlilik ustunlugu burada da isler
    airAim.firstLook = strike && l.fire === 'air' ? surprise(l) : 1;
  }

  // Bu satir havadaki hedefi vurabilir mi: 0 degilse hedefe ozgu carpan. i hedefin aim sirasi
  function engageAir(shooter, i, aim) {
    const f = aim.flags[i];
    if ((f & AIM_GROUNDED) !== 0) return 0; // cephanesiz ucak ussunde kaldi: havada vurulacak ucak yok
    const { shares } = airAim;
    const at = aim.air[i];
    let share = shares[at];
    if (share !== share) { // NaN: henuz hesaplanmadi
      share = airShare(shooter, aim.lines[i]);
      shares[at] = share;
    }
    if (!share) {
      if (!shooter.flak) shooter.blockedRange = true; // geminin yakin savunmasi menzil disi notu yazdirmaz (duzeltme M-7)
      return 0;
    }
    // Ag sensoru ya da kendi gozu gorduyse; yanindaki hava savunma gorduyse tufek de ates acar (dogrudan atis)
    if ((f & AIM_SEEN_NET) === 0 && ((f & AIM_SEEN_BY) === 0 || !(airAim.direct || airAim.mine[at] === 1))) return 0;
    let boost = 1;
    if (airAim.radar) {
      boost = aim.boost[i];
      if (boost !== boost) {
        boost = radarBoost(shooter.side, aim.lines[i].spots);
        aim.boost[i] = boost;
      }
    }
    return share * aim.evade[i] * boost * airAim.firstLook;
  }

  // Yukseklik ustunlugu gorus kadar isler: hattin kapaliysa sirtin ardindaki tepe avantaj vermez
  const heightEffect = (v) => 1 + (heightFactor(v.dElev, v.slope) - 1) * Math.min(1, v.sight * 2);

  // Bu satir yerdeki ya da denizdeki hedefi vurabilir mi: 0 degilse hedefe ozgu carpan (ucak engageAir'de)
  function engage(shooter, target, v) {
    if (shooter.ashore) return 0; // SPEC-v12 3.3: karadaki gemi ates etmez (yalniz seaBlocks 1 iken isaretlenir)
    if (target.stealthy && !isSeen(target)) return 0;
    if (shooter.fire === 'indirect') {
      if (v.dist > shooter.range) { shooter.blockedRange = true; return 0; }
      let seenFire = observedFire(shooter.side, target.unit);
      if (strike && shooter.counter) { // karsi ates (combat-real.js COUNTER_FIRE)
        shooter.countered = true;
        if (radarAt(shooter.side, target.unit) > 0) shooter.counterSeen = true;
        seenFire = UNOBSERVED_FIRE * (shooter.counterSeen ? 1 : COUNTER_FIRE);
      } else if (seenFire <= UNOBSERVED_FIRE) shooter.blindFire = true;
      return seenFire * radarBoost(shooter.side, [target.unit]);
    }
    if (shooter.fire === 'air') {
      if (v.dist > shooter.range) { shooter.blockedRange = true; return 0; }
      if (!shooter.exposure.has(target.unit.uid)) return 0; // uzak birlik: bu sortiye girmedi
      const seadGround = sead && !isEmitter(target.cat) ? SEAD_GROUND_HIT : 1;
      if (airSupOn && shooter.pressure > 0) shooter.airPressed = true; // SPEC-v9 1.2 notu: baski gercekten yere atese isledi
      return surprise(shooter) * (real && target.cat.key === 'submarine' && shooter.cat.key === 'helicopter' ? SUB_HUNT_HELICOPTER : 1) * (standoff ? shooter.standoffHit : 1) * seadGround * (1 - (shooter.pressure || 0));
    }
    // direct ve hava savunmanin yerdeki nadir hedefi
    const inRange = v.dist <= shooter.range;
    const contact = shooter.fire === 'direct' && v.dist <= CONTACT_KM;
    if (!inRange && !contact) { shooter.blockedRange = true; return 0; }
    const key = pairKey(shooter.unit, target.unit);
    // SPEC-v12 3.3: iki kara ikonu arasinda SEA_BLOCK_KM'den uzun su varsa dogrudan ates yok (dolayli ates ve hava
    // yukarida kendi dallarinda dondu, etkilenmez)
    if (seaOn && v.waterKm > SEA_BLOCK_KM && !v.waterS && !v.waterT) {
      seaCutPairs.set(key, v.waterKm);
      return 0;
    }
    if (v.los === 'closed' && !contact) {
      (v.dist > CONTACT_KM ? blockedPairs : screenedPairs).add(key);
      return 0;
    }
    if (v.los === 'closed') manoeuvrePairs.add(key);
    firedPairs.add(shooter.unit.uid * units.length + target.unit.uid);
    const closed = contact
      ? closedFire(currentRound, shooter.side.posture === 'attack', target.side.posture === 'attack', shooter.speed)
      : 0;
    const sight = sightFactor(v.sight, closed);
    if (v.los === 'partial') {
      const [low, high] = partialPairs.get(key) || [sight, sight];
      partialPairs.set(key, [Math.min(low, sight), Math.max(high, sight)]);
    }
    let f = (real && contact ? reachFactor(v.dist, shooter.range) : inRange ? 1 : CONTACT_OUT_OF_RANGE) * sight * heightEffect(v);
    if (shooter.cls === 'vehicle') {
      f *= 1 - vehicleRoughPenalty(Math.max(v.ruggedS, v.ruggedT), v.urbanS || v.urbanT);
    }
    return f;
  }

  // Hedefin kendi direncinin catisma boyunca degismeyen kismi: zirh, savunma, gizlenme, durus. Siper (ikon ciftine bagli) ve
  // tahkimat ates dongusunde ve kamikaze adiminda bunun ardindan carpilir
  const armorOf = armorRule(real); // SPEC-v47 C3
  function ownResistance(shooter, target) {
    let f = armorOf(shooter.pen, target.armor) * target.toughness;
    f *= shooter.fire === 'direct' ? target.dodgeNear : target.dodgeFar;
    if (target.cls === 'sea' && (shooter.cls === 'sea' || shooter.cls === 'air' || shooter.kamikaze)) f *= target.evade; // gemiyi fuze vurur
    if (target.cls === 'infantry' || target.cls === 'vehicle') f *= POSTURE_EXPOSURE[target.side.posture];
    return f;
  }

  // Siper notu yalniz siperin gercekten isledigi ikona, uygulanan aralikla (gece denetimi bulgu 4)
  function noteCover(u, cover) {
    if (cover < u.coverLow) u.coverLow = cover;
    if (cover > u.coverHigh) u.coverHigh = cover;
  }

  // Satirin dayaniklilik katkisi ve yanin kirilma esigi (SPEC-v8 2). Toplam yalniz catismaya giren ana birim satirlari; cohesion
  // 0 ya da agirlik 0 ise dogrudan BREAK_LOSS (kayan nokta farki dogmaz)
  function cohesionOf(l) {
    const u = l.unit;
    const c2 = u.c2State === 'covered' ? COHESION_HQ : u.c2State === 'lost' ? -COHESION_HQ_LOST : 0; // karargah (2. asama)
    return COHESION_MORALE * l.moraleEdge + COHESION_VETERAN * u.veterancy - (u.cutOff ? COHESION_CUT_OFF : 0)
      + (COHESION_FORT[u.fort] || 0) + (COHESION_POSTURE[l.side.posture] || 0) - (u.shaken ? COHESION_SHAKEN : 0) + c2;
  }

  // Ihtiyat turun basinda girer: reserveRound geldiyse ya da yaninin kaybi RESERVE_TRIGGER'a vardiysa (SPEC-v8 2. asama)
  function commitReserves(round) {
    for (const u of units) {
      if (!u.reserve || u.joined) continue;
      if (round >= reserveRound || u.side.lossFrac >= RESERVE_TRIGGER) u.joined = round;
    }
  }

  // Karargah kapsami turun basinda (SPEC-v8 2. asama): calisan ve catismadaki karargahin menzilindeki dost ikon en iyi komuta
  // puaniyla ates eder; kapsamda olmus ama butun karargahlarini yitirmis ikon komuta kopuklugu yasar.
  // Gece dogrulamasi D-2/D-3: henuz girmemis ihtiyat kapsama girmez (girdigi turdan itibaren girer, girmeden kopukluk cezasi
  // almaz); komuta puani 0 olan karargah kimseyi kapsamaz (kazanci yok, dusunce cezasi da yok)
  function commandCover() {
    for (const s of sides) {
      const hqs = s.lines.filter((l) => l.cat && l.cat.key === 'hq' && working(l) && l.unit.joined);
      for (const hq of hqs) hq.hqUp = true;
      for (const u of s.units) {
        let best = 0;
        u.c2By = null; // bu tur kapsayan karargahlar: "ateşi +%k" notu yalniz kapsamdayken ates edeni sayar (D-1)
        if (!u.joined) continue;
        for (const hq of hqs) {
          if (!(hq.command > 0) || view(hq.unit, u).dist > hq.range) continue;
          best = Math.max(best, 1 + (HQ_FIRE * hq.command) / 100);
          hq.coveredUnits.add(u.uid);
          (u.c2By || (u.c2By = [])).push(hq);
        }
        if (best) {
          u.hadHq = true;
          u.c2 = best;
          u.c2State = 'covered';
        } else if (u.hadHq) {
          u.c2 = HQ_BREAKDOWN;
          u.c2State = 'lost';
        }
      }
    }
  }

  // Birlesik silahlar (SPEC-v8 8), turun basinda: ikonun COMBINED_KM icindeki dost ikonlarda (kendisi dahil) calisan sinif sayisi.
  // Girmemis ihtiyat ve kalkmayan ucak sayilmaz. armsInf: ikonda calisan piyade var (ATGM kalkani)
  function combinedCover() {
    for (const u of units) {
      u.armsMul = 1;
      u.armsN = 0;
      u.armsInf = !u.role && !!u.joined && u.lines.some((l) => l.arms === 'infantry' && working(l));
    }
    for (const u of units) {
      if (u.role || !u.joined) continue;
      const seen = new Set();
      for (const f of u.side.units) {
        if (f.role || !f.joined || view(u, f).dist > COMBINED_KM) continue;
        for (const l of f.lines) if (l.arms && working(l) && !(l.arms === 'air' && l.grounded)) seen.add(l.arms);
      }
      u.armsN = seen.size;
      u.armsMul = combinedArmsFactor(balance.combinedArms, seen.size);
    }
  }

  // Ikmal birligi (SPEC-v8 8): ikonu kapsayan, ayni yanda calisan ve catismadaki en yuksek kapasiteli ikmal satiri; yoksa null
  function supplierOf(u) {
    let best = null;
    for (const l of logAll) {
      if (l.side !== u.side || !working(l) || !l.unit.joined || view(l.unit, u).dist > l.range) continue;
      if (!best || l.capacity > best.capacity) best = l;
    }
    return best;
  }

  function breakAtOf(s) {
    if (!(balance.cohesion > 0)) return BREAK_LOSS;
    let mass = 0;
    let sum = 0;
    for (const l of s.lines) {
      if (!l.engaged || l.unit.role || !l.cat || l.wing) continue;
      const m = l.before * l.hp;
      mass += m;
      sum += m * cohesionOf(l);
    }
    return mass > 0 ? clamp(BREAK_LOSS + (balance.cohesion * sum) / mass, BREAK_MIN, BREAK_MAX) : BREAK_LOSS;
  }

  function moraleOf(line, round) {
    const { side } = line;
    // Destek birligi yanin kaybina girmez; morali kendi kaybiyla erir, it dalasi iki yanda da ayni kuralla isler
    const loss = line.unit.role ? 1 - line.count / Math.max(1, line.before) : side.lossFrac;
    let f = line.morale * (1 - LOSS_MORALE_DROP * loss);
    if (!strike && side.posture === 'attack' && round <= ATTACK_SHOCK_ROUNDS) {
      f *= 1 + shock * line.speed * (1 - (round - 1) / ATTACK_SHOCK_ROUNDS);
    }
    return f;
  }

  const pairKey = (a, b) => (a.uid < b.uid ? `${a.uid}:${b.uid}` : `${b.uid}:${a.uid}`);
  const blockedPairs = new Set(); // temas disinda, gorus kapali: ates yok
  const screenedPairs = new Set(); // temas mesafesinde, gorus kapali: hava savunmasi yerdeki hedefi goremiyor
  const manoeuvrePairs = new Set(); // temasta, gorus kapali: birlikler birbirini ariyor
  const partialPairs = new Map(); // cift -> [en dusuk, en yuksek] gorus carpani: not gercekte uygulanan araligi yazar
  const firedPairs = new Set(); // atan ve hedef ikon: yukseklik notu yalniz gercekten duz atis olan yon icin (gece denetimi bulgu 5)
  const roundLedger = []; // tur kayitlari: gunluk metni tablo yuvarlamasindan sonra yazilir, ikisi ayni sayiyi soyler
  let played = 0;
  let maxPressure = 0;
  let currentRound = 1;
  // Ic dongu tamponlari: dev catismada satir basina dizi acmamak icin bir kez ayrilir
  // Radar avinda ucagin carpani hedef satirina baglidir (yayici tam, digerleri SEAD_GROUND_HIT): onbellek o zaman ikon basina iki
  // yuva tutar, yayici satirlar ikinci yuvada (gece denetimi bulgu 1; tek yuva ilk bakilan satirin degerini butun ikona veriyordu)
  const gates = new Float64Array(units.length * 2);
  const widest = Math.max(sides[0].lines.length, sides[1].lines.length);
  const pickAt = new Int32Array(widest); // hedefin aim sirasi
  const pickGate = new Float64Array(widest);
  const pickWeight = new Float64Array(widest);
  const aims = sides.map((s) => createAim(s.lines, units.length));
  airAim.mine = new Uint8Array(Math.max(aims[0].airSize, aims[1].airSize));
  // Ates edenin sinif basina carpanlari (CLASS_KEYS sirasi): oncelik, agirlik ve yaylim x oncelik
  const priBy = new Float64Array(CLASS_KEYS.length);
  const weightBy = new Float64Array(CLASS_KEYS.length);
  const volleyBy = new Float64Array(CLASS_KEYS.length);
  const sortieTo = new Float64Array(units.length); // ucagin ikon basina sorti payi (exposure)
  // Hedefin degismeyen direnci (ownResistance) ates edenin delme gucu ve bicimine baglidir: ayni bicimdeki satirlar tek tablo
  const resistBy = new Map();
  for (const s of sides) {
    for (const l of s.lines) {
      if (!l.cat) continue;
      const key = `${s.index}|${l.pen}|${l.fire === 'direct'}|${l.cls === 'sea' || l.cls === 'air' || !!l.kamikaze}`;
      if (!resistBy.has(key)) resistBy.set(key, { row: null });
      l.resist = resistBy.get(key);
    }
  }

  // Ucagin menzile giren payi (airShare) atan ikona, erisimine ve hedefe baglidir, satirin kendisine degil: adim boyunca
  // paylasilan satir. Kalabalik catismada ayni ikonun onlarca satiri ayni ucak icin ayni toplami yeniden alirdi
  function sharesOf(l, aim) {
    if (!l.shareKey) l.shareKey = `${l.unit.uid}|${l.range}|${reachOf(l)}|${isShortRangeAirDefense(l.cat.key)}`;
    let row = aim.shares.get(l.shareKey);
    if (!row) aim.shares.set(l.shareKey, (row = new Float64Array(aim.airSize).fill(NaN)));
    return row;
  }

  let pickTotal = 0;
  let pickPart = 1; // Y10: yaylimin hedefe giden payi (gorulmeyene dusen kisim bosa gider)
  const pickHidden = new Uint8Array(spotOn ? widest : 0);
  // Ates eden satirin bu adimdaki hedefleri: pickAt, pickGate, pickWeight doldurulur, sayisi doner (agirlik toplami pickTotal)
  function pickTargets(l, sideIndex, aim) {
    const { n, lines, cls, uid: uids, flags, count } = aim;
    const airFire = l.fire === 'air';
    const seadAir = sead && airFire;
    const escort = strike && sideIndex === 0 && airFire;
    const row = views[l.unit.uid];
    for (let c = 0; c < CLASS_KEYS.length; c++) {
      const pri = l.pri[CLASS_KEYS[c]];
      priBy[c] = pri;
      weightBy[c] = pri * pri;
    }
    const pull = l.heavyPull;
    let airReady = false;
    if (airFire) {
      sortieTo.fill(0);
      for (const [u, part] of spotOn ? l.falloff : l.exposure) sortieTo[u] = part; // Y10: yalniz uzaklik; sayi zaten agirlikta
    }
    let picked = 0;
    let total = 0;
    let hidden = 0;
    let open = 0;
    gates.fill(-1); // gizliligi olmayan hedefte sonuc birlige bagli, satira degil
    for (let i = 0; i < n; i++) {
      const c = cls[i];
      if (!(priBy[c] > 0)) continue;
      const f = flags[i];
      if ((f & AIM_ROLE) !== 0 && !airFire) continue;
      if ((f & AIM_GROUND) !== 0 && !l.counter) continue;
      const u = uids[i];
      let gate;
      if (c === AIR) {
        if (l.ashore) continue; // SPEC-v12 3.3
        if (!airReady) {
          airReady = true;
          loadAirShooter(l, aim);
        }
        gate = engageAir(l, i, aim);
      } else if ((f & AIM_STEALTHY) !== 0) {
        gate = engage(l, lines[i], row[u]);
      } else {
        const slot = seadAir && (f & AIM_EMITTER) !== 0 ? u + units.length : u;
        gate = gates[slot];
        if (gate < 0) {
          gate = engage(l, lines[i], row[u]);
          gates[slot] = gate;
        }
      }
      if (!gate) continue;
      // Oncelik karesi x sayi x agir hedef cekimi (SPEC-v5 6 D1): kare ikincil hedef kalabaligini sinirlar, cekim yuzunden
      // 10 tank 1000 piyadenin arasinda kaybolmaz
      let w = weightBy[c] * count[i];
      if (c !== INFANTRY) w *= pull;
      if (airFire && c !== AIR) w *= sortieTo[u];
      // SPEC-v9 1.3: elektronik harp radar gibi aranir
      if (seadAir && (f & AIM_EMITTER) !== 0) w *= (f & AIM_RADAR) !== 0 ? SEAD_RADAR_WEIGHT : SEAD_WEIGHT;
      if (escort && c === AIR) w *= ESCORT_AIR_FIRST;
      if (spotOn) {
        total += w;
        const stealthy = (f & AIM_STEALTHY) !== 0;
        const part = stealthy ? shareSeen(l, lines[i]) : 1;
        hidden += w * (1 - part);
        if (!stealthy) open += w;
        if (!(part > 0)) continue;
        pickHidden[picked] = stealthy ? 1 : 0;
        w *= part;
      }
      pickAt[picked] = i;
      pickGate[picked] = gate;
      pickWeight[picked] = w;
      picked += 1;
      if (!spotOn) total += w;
    }
    if (spotOn) {
      spillOver(pickWeight, pickHidden, picked, hidden, open);
      pickPart = open > 0 ? 1 : 1 - hidden / total;
    }
    pickTotal = total;
    return picked;
  }

  function resistRow(l, foe) {
    if (!l.resist.row) l.resist.row = new Float64Array(foe.lines.length).fill(NaN); // NaN: henuz hesaplanmadi
    return l.resist.row;
  }

  // Yaylimi secilen hedeflere dagitir (pay x gecit x direnc); birikim aim dizilerinde (flushAim satirlara yazar)
  function fireVolley(l, aim, picked, volley, luck, round, roundShots) {
    const { at, lines, cls, uid: uids, flags, hp, incoming, steady, topHit, topSource, touched } = aim;
    const total = pickTotal;
    const foe = sides[1 - l.side.index];
    const row = views[l.unit.uid];
    const coverOn = foe.posture !== 'attack';
    const { wing } = l;
    const assault = l.cls === 'infantry' && l.fire === 'direct';
    // Birlesik silahlar (SPEC-v8 8): piyadesi yaninda olan zirhliya gelen ATGM atesi azalir
    const shieldable = combinedOn && l.cat.key === 'atgm';
    // balance.airDefense geminin ucaga atesini de olcekler (gemi 'indirect' atesli, 'aa' carpani ona islemez)
    const flak = l.cls === 'sea' && l.fire !== 'aa' ? balance.airDefense : 1;
    for (let c = 0; c < CLASS_KEYS.length; c++) volleyBy[c] = volley * l.pri[CLASS_KEYS[c]];
    const own = resistRow(l, foe);
    let last = -1;
    let tu = null;
    let cover = 0;
    let fortMul = 1;
    let groundShot = null;
    let airShot = null;
    // SPEC-v40 3: roket ve fuze atisi. held: hedef ikonu ya da yolu kapsayan hava savunmasi varsa bekletilen atis
    const missile = shield !== null && l.missile > 0;
    let held = null;
    for (let i = 0; i < picked; i++) {
      const t = pickAt[i];
      const c = cls[t];
      if (uids[t] !== last) { // hedefler ikon ikon sirali: ikona bagli degerler ikon degisince okunur
        last = uids[t];
        tu = units[last];
        cover = coverOn ? coverReduction(row[last].ruggedT, row[last].urbanT) : 0;
        fortMul = tu.fortCut > 0 ? 1 - tu.fortCut : 1;
        groundShot = null;
        airShot = null;
        if (missile) held = shield.stream(l, tu);
      }
      let res = own[at[t]];
      if (res !== res) {
        res = ownResistance(l, lines[t]);
        own[at[t]] = res;
      }
      if (c === INFANTRY) {
        if (coverOn) res *= 1 - cover;
        if (cover > 0) noteCover(tu, cover);
      }
      if (real && assault && cls[t] === VEHICLE) res *= closeAssault(l.pen, lines[t].armor, row[last]);
      if (c < AIR) foe.postureHit = true; // durus notu yalniz durusun gercekten isledigi yan icin yazilir
      // Tahkimat (SPEC-v6): ikona gelen her atis, durusla carpimsal. Havadaki ucak siperde degildir; yerdeki ucak siperdedir
      if (c !== AIR && tu.fortCut > 0) {
        res *= fortMul;
        tu.fortHit = true;
      }
      let hit = volleyBy[c] * (pickWeight[i] / total) * pickGate[i] * res;
      if (c === AIR) hit *= flak;
      hit /= hp[t];
      if (shieldable && (flags[t] & AIM_ARMOR) !== 0 && tu.armsInf) {
        hit *= 1 - balance.combinedArms * COMBINED_ATGM_SHIELD;
        tu.armsShielded = true;
      }
      if (missile && c !== AIR) {
        const size = (l.count * l.missile * pickWeight[i]) / total;
        l.missileOut += size;
        if (held !== null) {
          shield.hold(held, l, aim, t, hit, hit / luck, groundShot || (groundShot = shotOf(roundShots, l, lines[t], tu)), size);
          continue;
        }
      }
      incoming[t] += hit;
      steady[t] += hit / luck;
      touched[t] = 1;
      let shot;
      if (c === AIR) {
        l.airRound = round; // duzeltme M-9: bu adim ucaga ates etti
        shot = airShot || (airShot = shotOf(roundShots, l, lines[t], tu));
      } else {
        shot = groundShot || (groundShot = shotOf(roundShots, l, lines[t], tu));
      }
      shot.value += hit * hp[t];
      if (hit > 0) {
        // SPEC-v21 2: hava grubunun verdirdigi kaybin payi (kamikazedeki gibi, raporda "yaklaşık")
        if (wing) noteShare(lines[t], 'wingIn', l, hit);
        tu.underFire = true; // deneyim kurali (SPEC-v8 2): ikon ates aldi
        if (tu === strikeUnit) l.hitTarget = true;
        if (hit > topHit[t]) {
          topHit[t] = hit;
          topSource[t] = l;
        }
      }
    }
  }

  // Verdirilen kaybin payi (kamikaze ve hava grubu): hedef satirin bu adimda aldigi atislar, atan satir ve isabet ayri dizilerde
  // (kalabalikta cift basina nesne bellegi sisirir). Bir satir bir hedefe adimda bir kez yazilir
  function noteShare(tgt, key, from, hit) {
    if (!tgt[key]) tgt[key] = { from: [], hits: [] };
    tgt[key].from.push(from);
    tgt[key].hits.push(hit);
  }

  // Animasyon atisi: atan ikon, hedef ikon ve efekt basina tek kayit. Efekt atan satira ve hedefin ucak olup olmadigina baglidir
  const shotKey = (from, to, fx) => (from.uid * units.length + to.uid) * FX_KEYS.length + FX_KEYS.indexOf(fx);
  function shotOf(roundShots, l, tgt, tu) {
    const fx = fxOf(l, tgt);
    const key = shotKey(l.unit, tu, fx);
    let shot = roundShots.get(key);
    if (!shot) {
      shot = {
        from: l.unit.itemId, to: tu.itemId, fx, ...(tgt.cls === 'air' ? { air: true } : {}), ...(standoff && fx === 'strike' ? { far: standoffKm } : {}), value: 0,
      };
      roundShots.set(key, shot);
    }
    return shot;
  }

  // SPEC-v21 1: kamikaze adimi (sabitler ve gerekce shared/combat-tables.js KAMIKAZE_*). Ates dongusunden sonra calisir ve
  // ayni adimin ates birikimine (incoming) ekler: kayip, doyma ve kirilma oteki atislarla birlikte adim sonunda hesaplanir.
  // Rastgele sayi kullanmaz (beklenen deger). Akis: dalga -> hedef ikonlar (menzilde, oncelik agirlikli) -> yol ve hedefteki
  // hava savunmasi (doyma) -> elektronik harp (karistirma, karsi tedbir direnir) -> isabet edenlerin hasari
  const kamiDefKind = (d) => {
    if (d.kamikaze || !(d.pri.air > 0)) return null;
    const key = d.cat.key;
    if (key === 'aa_gun' || key === 'manpads' || key === 'sam') return key;
    if (d.cls === 'sea' && !d.ashore) return 'ship';
    // SPEC-v21 2: ucak gemisinin hava grubu savas ucagi gibi karsilar
    // SPEC-v22: gemideki hava araclari kendi kategorisiyle (savas ucagi karsilar, helikopter ve IHA karsilamaz)
    if ((key === 'fighter' || (d.wing && !d.embarked)) && d.cls === 'air' && !d.grounded) return 'fighter';
    return null;
  };
  // Yol catisma boyunca degismez: (atan, hedef) cifti basina bir satir, ikon basina uzaklik ilk soruldugunda hesaplanir (v24 hiz)
  const routeRows = new Map();
  const routeRow = (from, to) => {
    const key = from.uid * units.length + to.uid;
    let row = routeRows.get(key);
    if (!row) routeRows.set(key, (row = new Float64Array(units.length).fill(NaN)));
    return row;
  };
  // Noktanin dalganin yoluna (firlatan ikon -> hedef ikon) uzakligi; konumu olmayan girdide hedefe uzaklik
  const routeKmOf = (p, x) => {
    let km = x.route[p.uid];
    if (km !== km) { // NaN: henuz hesaplanmadi
      km = kmToRoute(p, x.k.unit, x.t.unit);
      if (!Number.isFinite(km)) km = view(p, x.t.unit).dist;
      x.route[p.uid] = km;
    }
    return km;
  };

  // Duzeltme M-4: normal catismada hava savunmasinin kamikaze kapasitesi catisma boyunca tek butcedir. Dalga kalan muhimmatin
  // kalan adimlara bolunmesi oldugu icin adim basina kapasite ayni oranda olceklenir ve dusurulen pay adim sayisindan
  // bagimsiz kalir; varsayilan adim sayisinda carpan 1. Uzaktan vurusta her salvo ayri saldiridir (carpan 1)
  const kamiBudget = strike ? 1 : DEFAULT_ROUNDS / rounds;

  let kamiPull = 1;
  // Muhimmatin hedef satirdaki agirligi, ana ates dongusuyle ayni: oncelik karesi x sayi x agir hedef cekimi (delme yuksek: arac
  // ve gemi once). Onceligi olmayan ya da gorulmeyen gizli satir hedef degildir (kamiAims)
  function loadKami(k) {
    for (let c = 0; c < CLASS_KEYS.length; c++) {
      const pri = k.pri[CLASS_KEYS[c]];
      priBy[c] = pri;
      weightBy[c] = pri * pri;
    }
    kamiPull = k.heavyPull;
  }
  const kamiAims = (aim, i) => priBy[aim.cls[i]] > 0 && (aim.flags[i] & (AIM_STEALTHY | AIM_SEEN_NET | AIM_SEEN_BY)) !== AIM_STEALTHY;
  const kamiWeight = (aim, i) => weightBy[aim.cls[i]] * aim.count[i] * (aim.cls[i] !== INFANTRY ? kamiPull : 1);
  // Y10: gorulen denizaltinin agirligi gorulen payi kadar; acik hedef yoksa dalganin ancak o kadari kalkar
  const kamiSeen = (aim, i) => (aim.lines[i].spot ? aim.lines[i].spot.any : 1);

  function kamikazeStep(round, roundShots) {
    const streams = [];
    const plans = [];
    for (const [at, k] of kamiAll.entries()) {
      if (!(k.count > GONE) || !k.unit.joined) continue;
      const targets = [];
      let total = 0;
      let hidden = 0;
      let open = 0;
      let outOfRange = false;
      const aim = aims[1 - k.side.index];
      loadKami(k);
      for (const u of enemyOf(k.side).units) {
        if (u.role || !u.joined || (strikeUnit && u !== strikeUnit)) continue;
        let w = 0;
        let unseen = 0;
        let clear = 0;
        // yerdeki dusman muhimmati arac gibi hedeftir (duzeltme M-2; uzaktan vurusta karsi yanda kamikaze satiri yoktur)
        for (let i = aim.start[u.uid]; i < aim.end[u.uid]; i++) {
          if (!kamiAims(aim, i)) continue;
          const x = kamiWeight(aim, i);
          if (!spotOn) { w += x; continue; }
          const part = kamiSeen(aim, i);
          w += x * part;
          unseen += x * (1 - part);
          if (part === 1) clear += x;
        }
        if (!w) continue;
        const v = view(k.unit, u);
        if (v.dist > k.range) {
          outOfRange = true;
          continue;
        }
        targets.push({ unit: u, v, w });
        total += w;
        hidden += unseen;
        open += clear;
      }
      if (!targets.length) {
        if (outOfRange) k.blockedRange = true;
        continue;
      }
      // Kalan muhimmat kalan adimlara bolunur; firtinada yalniz kalkabilen pay kalkar
      const left = Math.max(1, rounds - round + 1);
      const part = hidden > 0 && !open ? total / (total + hidden) : 1;
      plans.push({ k, at, targets, total, want: (k.count / left) * k.flyShare * part });
    }
    launchWaves(plans, real); // SPEC-v47 C4
    for (const { k, at, targets, total, wave, take } of plans) {
      k.launched = take;
      if (!(wave > 0)) continue;
      k.fired = true;
      k.engaged = true;
      k.kami.sent += wave;
      for (const t of targets) {
        streams.push({ k, at, t, route: routeRow(k.unit, t.unit), size: (wave * t.w) / total, cap: 0, jam: 0 });
      }
    }
    if (!streams.length) return;
    for (const side of sides) {
      const incoming = streams.filter((x) => x.k.side !== side);
      if (!incoming.length) continue;
      const covered = new Int32Array(incoming.length);
      const routeKm = new Float64Array(incoming.length); // ayni ikonun satirlari dalgalara ayni uzakliktadir
      let routeUnit = null;
      // Savunma x dalga dongusunun duz dizileri (kalabalikta milyonlarca cift)
      const kamiAt = Int32Array.from(incoming, (x) => x.at);
      const size = Float64Array.from(incoming, (x) => x.size);
      const capOf = new Float64Array(incoming.length);
      // Hedefi kapsayan ag sensorlerinin (radar, SAM, gemi) en iyi kesfi; dalgayi atan yanin elektronik harbi bunu dusurur (netChance)
      const netAt = new Map();
      const netBest = (u) => {
        if (!netAt.has(u.uid)) {
          netAt.set(u.uid, side.sensors.filter((x) => x.role === 'network' && working(x.line) && x.line.unit.joined && view(x.line.unit, u).dist <= senseKm(x.line)).map((x) => x.line));
        }
        return netAt.get(u.uid);
      };
      const netSee = Float64Array.from(incoming, (x) => bestChance(x.k.stealth, netBest(x.t.unit), real));
      // Muhimmatin kendi direnci: hizli olan zor yakalanir (dodgeFar), saglam olan daha cok isabet ister (hp); fuzeyle
      // onleyene (SAM, MANPADS, gemi, ucak) karsi tedbir mevcut kacinma kuraliyla (evade) da isler, top atisina islemez
      const tough = Float64Array.from(incoming, (x) => x.k.dodgeFar / x.k.hp);
      const toughEvade = Float64Array.from(incoming, (x, i) => tough[i] * x.k.evade);
      for (const d of side.lines) {
        if (!d.cat || !working(d) || !d.unit.joined || !(d.fireMod > 0)) continue;
        const kind = kamiDefKind(d);
        if (!kind) continue;
        // SPEC-v21 2: ucak gemisinin yakin savunmasi yalniz kendisine dalan dalgayi kapsar (menzili hava grubunundur)
        const reach = kind === 'fighter' ? Math.min(d.range, balance.interceptKm) : d.fire === 'carrier' ? CARRIER_CIWS_KM : d.range;
        let coveredN = 0;
        let sum = 0;
        if (d.unit !== routeUnit) {
          routeUnit = d.unit;
          for (let i = 0; i < incoming.length; i++) routeKm[i] = routeKmOf(d.unit, incoming[i]);
        }
        for (let i = 0; i < incoming.length; i++) {
          if (!(routeKm[i] <= reach)) continue;
          covered[coveredN] = i;
          coveredN += 1;
          sum += size[i];
        }
        if (!coveredN) continue;
        // Duzeltme M-4: normal catismada kapasite catisma boyunca tek butce (kamiBudget). Duzeltme M-9: ayni adimda ucaga ates
        // etmis satirin kamikazeye kalan payi KAMIKAZE_SHARED_FIRE
        const cap = d.count * intercept[kind] * Math.sqrt(Math.max(0, d.quality)) * d.pri.air * d.fireMod
          * (kind === 'ship' ? balance.airDefense : 1) * balance.kamikazeDefense * kamiBudget
          * (d.airRound === round ? KAMIKAZE_SHARED_FIRE : 1)
          // SPEC-v40 3: ayni adimda roket ve fuzeye harcanan pay kadari dolu (tek roket butun savunmayi mesgul etmez)
          * (d.missileRound === round ? 1 - (1 - KAMIKAZE_SHARED_FIRE) * d.missileLoad : 1);
        if (!(cap > 0)) continue;
        // Gorme sansi: mevcut gorulme tablosu (gizlilik - kesif). Ag sensoru gorduyse herkes atar (netSee); MANPADS, ucaksavar ve
        // pilot gozle gorur (gizlilik yarim, gece ve sis gozu zayiflatir)
        const role = sensorRole(d);
        const ownSee = (stealth) => {
          if (role === 'network') return netChance(stealth, d, real);
          if (role === 'visual') return detectionChance(stealth * VISUAL_STEALTH - (d.detection - env.visual));
          if (role === 'pilot') return detectionChance(stealth * VISUAL_STEALTH - (PILOT_DETECTION - env.visual));
          return 0;
        };
        const resistOf = kind === 'aa_gun' ? tough : toughEvade;
        let used = false;
        let k = -1;
        let own = 0;
        for (let j = 0; j < coveredN; j++) {
          const i = covered[j];
          if (kamiAt[i] !== k) { // dalgalar muhimmat satiri satiri sirali
            k = kamiAt[i];
            own = ownSee(kamiAll[k].stealth);
          }
          const c = ((cap * size[i]) / sum) * Math.max(netSee[i], own) * resistOf[i];
          if (!(c > 0)) continue;
          capOf[i] += c;
          used = true;
        }
        if (!used) continue;
        d.fired = true;
        d.engaged = true;
        d.unit.roundUse = Math.max(d.unit.roundUse, AMMO_USE[d.fire] || 0);
      }
      // Elektronik harp: yolu ya da hedefi karistirma alaninda olan dalgaya en buyuk karistirma puani
      const jammers = side.lines.filter((e) => e.cat && e.fire === 'jammer' && e.jamming > 0 && working(e) && e.unit.joined);
      for (let i = 0; i < incoming.length; i++) {
        const x = incoming[i];
        x.cap = capOf[i];
        let best = 0;
        for (const e of jammers) if (e.jamming > best && routeKmOf(e.unit, x) <= e.range) best = e.jamming;
        x.jam = (best / 100) * (1 - clamp(x.k.cm, 0, 100) / 100);
      }
    }
    for (const x of streams) {
      const { k, t } = x;
      const downed = x.cap > 0 ? x.size * (1 - Math.exp(-x.cap / x.size)) : 0;
      const jammed = (x.size - downed) * KAMIKAZE_JAM_LOSS * x.jam;
      const hitters = Math.max(0, x.size - downed - jammed);
      k.kami.downed += downed;
      k.kami.jammed += jammed;
      k.kami.hit += hitters;
      k.kami.jamPow = Math.max(k.kami.jamPow, x.jam);
      if (!(hitters > 0)) continue;
      const strength = hitters * k.power * k.kamiMod * (1 - KAMIKAZE_JAM_ACC * x.jam);
      const foe = enemyOf(k.side);
      const aim = aims[foe.index];
      const own = resistRow(k, foe);
      const coverOn = foe.posture !== 'attack';
      const cover = coverOn ? coverReduction(t.v.ruggedT, t.v.urbanT) : 0;
      const fort = t.unit.fortCut > 0;
      let shot = null;
      loadKami(k);
      for (let i = aim.start[t.unit.uid]; i < aim.end[t.unit.uid]; i++) {
        if (!kamiAims(aim, i)) continue;
        const lw = spotOn ? kamiWeight(aim, i) * kamiSeen(aim, i) : kamiWeight(aim, i);
        const tgt = aim.lines[i];
        const c = aim.cls[i];
        let res = own[aim.at[i]];
        if (res !== res) {
          res = ownResistance(k, tgt);
          own[aim.at[i]] = res;
        }
        if (c < AIR) foe.postureHit = true;
        if (c === INFANTRY) {
          if (coverOn) res *= 1 - cover;
          if (cover > 0) noteCover(t.unit, cover);
        }
        if (fort && c !== AIR) {
          res *= 1 - t.unit.fortCut;
          t.unit.fortHit = true;
        }
        const hit = (strength * priBy[c] * (lw / t.w) * res) / aim.hp[i];
        if (!(hit > 0)) continue;
        aim.incoming[i] += hit;
        aim.steady[i] += hit;
        aim.touched[i] = 1;
        t.unit.underFire = true;
        if (t.unit === strikeUnit) k.hitTarget = true;
        noteShare(tgt, 'kamiIn', k, hit);
        if (!shot) {
          const key = shotKey(k.unit, t.unit, 'strike');
          shot = roundShots.get(key) || { from: k.unit.itemId, to: t.unit.itemId, fx: 'strike', value: 0 };
          roundShots.set(key, shot);
        }
        shot.value += hit * aim.hp[i];
        if (hit > aim.topHit[i]) {
          aim.topHit[i] = hit;
          aim.topSource[i] = k;
        }
      }
    }
  }

  // SPEC-v40 3 (U1): denge missileDefense 0 iken ya da roket ve fuze satiri yokken kurulmaz, hicbir dal islemez
  const shield = balance.missileDefense > 0 && units.some((u) => u.lines.some((l) => l.missile > 0))
    ? createMissileShield({ sides, units, balance, visual: env.visual, view, real, senseKm, strikeUnit }) : null;

  for (let round = 1; round <= rounds; round++) {
    played = round;
    currentRound = round;
    radarMemo = new Map();
    const roundShots = new Map();
    observedMemo = new Map();
    if (hasReserve) commitReserves(round);
    if (landers.length) landingStep(landers, round);
    if (real) for (const u of units) if (u.ammoSpent > 0) tireUnit(u, allLines(u), round);
    if (hqAll.length) commandCover();
    if (combinedOn) combinedCover();
    if (ewAll.length) jamCover();
    // SPEC-v21 2: batan geminin ucaklari onunla gider: hava grubu kalan gemi sayisina gore sinirlanir (gemisiz catismada bos)
    for (const w of wings) {
      const cap = Math.max(0, w.ship.count) * w.perShip;
      if (w.count > cap + 1e-9) {
        w.withShip += w.count - cap;
        w.count = cap;
      }
    }

    for (const s of sides) {
      for (const l of s.lines) {
        // girmemis ihtiyat gorulme zari atmaz (rastgele sayi sirasi ihtiyatsiz catismada degismez)
        if (!alive(l) || !l.stealthy || l.grounded || (strike && !working(l)) || !l.unit.joined) continue;
        rollDetection(l);
        if (l.cls === 'air' && !l.exposure.size) continue; // usten kalkmadi
        l.flownRounds += 1;
        l.flewRound = round; // SPEC-v9 1.2: bu turda ucan satir
        if (l.spot) {
          l.seenRounds += l.spot.any;
          l.sensorRounds += l.spot.sensor;
          continue;
        }
        if (isSeen(l)) l.seenRounds += 1;
        if (isSeen(l) && !l.seenBy.has(NAKED_EYE)) l.sensorRounds += 1;
      }
    }

    // SPEC-v9 1.2: normal catismada hava ustunlugu. Denge 0 iken hicbir carpan, not ya da rastgele sayi yok
    if (airSupOn) {
      const airLines = (s) => s.lines.filter((l) => l.cls === 'air' && l.fire === 'air');
      const power = sides.map((s) => airLines(s).filter((l) => l.flewRound === round && working(l) && l.pri.air > 0)
        .reduce((n, l) => n + l.count * l.power * l.pri.air, 0));
      for (const s of sides) {
        const p = airSuperiorityPressure(power[1 - s.index], power[s.index]); // rakibin bu yana uyguladigi baski
        // Baski yalniz bu turda ucan satira; yere ates eden ucakta engage() uygular (uzaktan vurustaki l.pressure ile ayni alan)
        for (const l of airLines(s)) l.pressure = l.flewRound === round ? p : 0;
        // Not yalniz zayif yanda o tur ucan ucak varken: rakipsiz gokyuzu not yazdirmaz
        if (p > 0 && airLines(s).some((l) => l.flewRound === round)) {
          const lead = airSup[1 - s.index];
          lead.pressure = Math.max(lead.pressure, p);
          lead.rounds += 1;
        }
      }
      if (power[0] > 0 && power[1] > 0 && !airSuperiorityPressure(power[0], power[1]) && !airSuperiorityPressure(power[1], power[0])) airContested = true;
    }

    // Onleme baskisi her ucus icin ayri: yalniz o ucusa ulasan ve onu goren onleme ucaklari sayilir. Ucustaki butun guc (eskort iki kat)
    // baskiyi boler: tek onleme ucagi buyuk bir filoyu durduramaz
    if (strike) {
      const power = (l) => l.count * l.power;
      const caps = sides[1].lines.filter((l) => l.unit.role && l.cls === 'air' && l.pri.air > 0 && working(l) && !l.grounded);
      const flying = sides[0].lines.filter((l) => flyingStrike(l) && l.exposure.size && working(l));
      const own = flying.reduce((n, l) => n + power(l) * (l.pri.air >= 0.5 ? ESCORT_WEIGHT : 1), 0);
      for (const l of flying) {
        const bp = caps.filter((c) => reachesFlight(c, l)).reduce((n, c) => n + power(c) * sightOf(c, l), 0);
        l.pressure = bp > 0 ? (INTERCEPT_PRESSURE * bp) / (bp + own) : 0;
        maxPressure = Math.max(maxPressure, l.pressure);
      }
    }

    for (const s of sides) {
      const aim = aims[1 - s.index];
      loadAim(aim, enemyOf(s), strike, counterOn);
      for (const l of s.lines) {
        // girmemis ihtiyat ates etmez; kamikaze kendi adiminda saldirir (SPEC-v21)
        if (!alive(l) || l.fire === 'sensor' || !l.power || !l.unit.joined || l.kamikaze) continue;
        if (strike && !working(l)) continue; // yarim ucak ucmaz: tabloda sifir gorunen ates etmez
        if (strike && (s.index === 0 ? l.unit.role : !defendsAir(l) && !l.counter)) continue;
        if (!l.fireMod) { // cephanesi biten fuze, mermi ve ucak ates etmez
          if (!l.flak && !l.fireBase) l.dry = true; // ucak gemisinde cephanesizligi hava grubu satiri soyler (duzeltme M-7)
          continue;
        }
        const luck = 1 + (rng() * 2 - 1) * RANDOM_SPREAD;
        const picked = pickTargets(l, s.index, aim);
        if (!picked) continue;
        l.fired = true;
        l.engaged = true;
        // SPEC-v21 2: hava grubu ates ettiyse gemi catismaya girmistir (tabloda, cephanede, deneyimde ve yanin kitlesinde)
        if (l.wing) {
          l.ship.fired = true;
          l.ship.engaged = true;
        }
        l.unit.roundUse = Math.max(l.unit.roundUse, (AMMO_USE[l.fire] || 0) * pickPart);
        if (real) l.unit.stepUse = Math.max(l.unit.stepUse, Math.min(STEP_AMMO_MAX, AMMO_USE[l.fire] || 0) * pickPart);
        // c2: karargah carpani (SPEC-v8 2. asama); karargahsiz catismada tam 1, carpim degismez
        let volley = roundScale * l.count * l.power * moraleOf(l, round) * luck * l.fireMod * l.unit.c2;
        if (standoffLine && l.fire === 'direct') volley *= STANDOFF_LINE_FIRE;
        if (l.unit.landNow && l.cls !== 'air') volley *= l.unit.landNow.fire; // SPEC-v44 1.4
        // Birlesik silahlar (SPEC-v8 8): denge 0 iken carpim hic yapilmaz
        if (combinedOn) {
          volley *= l.unit.armsMul;
          if (l.unit.armsMul > 1) l.unit.armsFired = Math.max(l.unit.armsFired || 1, l.unit.armsMul);
        }
        if (l.unit.c2State === 'lost') l.unit.c2LostFired = true;
        else if (l.unit.c2State === 'covered' && l.unit.c2By && l.unit.c2Round !== round) {
          l.unit.c2Round = round; // ikon bir adimda hep ayni karargahlarin kapsaminda: satir basina degil bir kez
          for (const hq of l.unit.c2By) hq.boostedUnits.add(l.unit.uid);
        }
        fireVolley(l, aim, picked, volley, luck, round, roundShots);
      }
    }

    if (shield !== null) shield.land(round); // SPEC-v40 3: kamikazeden once, ayni savunmanin kalan kapasitesi ona
    if (kamiAll.length) kamikazeStep(round, roundShots); // SPEC-v21 1
    for (const aim of aims) flushAim(aim);
    if (landers.length) landingHits(landers);

    // Cephane tuketimi: ates ettigi her tur, en cok tuketen satira gore. Bilincli sadelestirme (SPEC-v6 2): bu catismanin atesini
    // degistirmez, ates catisma basindaki cephaneyle olculur; harcanan ammoAfter olarak yazilir ve sonraki catismayi etkiler.
    // Yeni girdi verilmeyen catisma eski raporun aynisini vermeli, bu yuzden tur icinde cephane dusurulmez
    // SPEC-v8 8: ikmal birliginin kapsamindaki ikon daha az harcar; ikmal birligi yoksa bugunku carpim birebir
    for (const u of units) {
      const supplier = logAll.length && u.roundUse > 0 ? supplierOf(u) : null;
      const saving = supplier ? supplySaving(supplier.capacity) : 1;
      if (supplier) {
        u.ammoUsed += u.roundUse * balance.ammoUse * saving;
        supplier.servedUnits.add(u.uid);
      } else {
        u.ammoUsed += u.roundUse * balance.ammoUse;
      }
      u.ammoSpent += u.stepUse * balance.ammoUse * saving;
      u.stepUse = 0;
      u.roundUse = 0;
    }

    // Doyma: ayni kisiyi iki kez vurmak bir kayip eder, bu yuzden bir turda satirin tamami zor silinir
    const damage = (l) => (alive(l) && l.incoming ? l.count * (1 - Math.exp(-l.incoming / l.count)) : 0);
    // Yanin kirilma esigi atistan sonra, o tur catismaya giren satirlarla (SPEC-v8 2); cohesion 0 iken BREAK_LOSS
    if (!strike) for (const s of sides) s.breakAt = siegeBreak(s, breakAtOf(s));
    // Turun hangi aninda esige varildi: once varan yan orada cekilir, tur oraya kadar oynanmis sayilir
    const roomOf = (s) => {
      const room = engagedMass(s, (l) => l.count) - (1 - s.breakAt) * engagedMass(s, (l) => l.before);
      // hava grubu ve kamikaze muhimmati yanin kitlesinde yok (engagedMass)
      const coming = s.lines.reduce((n, l) => n + (l.engaged && !l.wing && !l.kamikaze ? damage(l) * l.hp : 0), 0);
      return coming > Math.max(0, room) ? Math.max(0, room) / coming : 1; // gelen ates yoksa kesir 0/0 olmasin
    };
    const rooms = sides.map((s) => (strike ? 1 : roomOf(s))); // uzaktan vurusta kimse kirilmaz
    const roundShare = Math.min(...rooms);
    const breaking = roundShare < 1 ? sides.filter((s) => rooms[s.index] === roundShare) : [];

    // Firlatilan muhimmat harcandi: vurulsa da, dusurulse de, karistirilsa da sayidan duser (SPEC-v21). Yerdeki atesin
    // kaybi (duzeltme M-2) yalniz kalan stoga isler, bu yuzden harcama once dusulur
    for (const k of kamiAll) {
      k.count = Math.max(0, k.count - k.launched);
      k.launched = 0;
    }
    const hits = [];
    for (const s of sides) {
      for (const l of s.lines) {
        const lost = damage(l) * roundShare;
        // SPEC-v21: verdirilen kaybin kamikazeye dusen payi (adimin atesindeki payi kadar; raporda "yaklaşık")
        if (l.kamiIn) {
          l.kamiIn.from.forEach((k, i) => { k.kami.inflicted += (lost * l.kamiIn.hits[i]) / l.incoming; });
          l.kamiIn = null;
        }
        if (l.wingIn) {
          l.wingIn.from.forEach((w, i) => { w.wingHit += (lost * l.wingIn.hits[i]) / l.incoming; });
          l.wingIn = null;
        }
        l.count -= lost;
        l.incoming = 0;
      }
    }
    if (breaking.length === 1) {
      for (const l of breaking[0].lines) {
        if (!alive(l) || !l.steady) continue;
        const was = l.count;
        l.count *= Math.exp(-(PURSUIT_RATE * l.flee * l.steady) / l.count);
        l.pursuit += was - l.count; // takip kaybi: kayip turlerinde esir payi (SPEC-v8 2. asama)
      }
    }
    // Karargahin dustugu tur (komuta kopuklugu notu)
    for (const hq of hqAll) {
      if (hq.hqUp && !working(hq)) { hq.hqUp = false; hq.fellRound = round; }
    }
    for (const s of sides) {
      for (const l of s.lines) {
        // SPEC-v21 2: batan gemiyle giden ucak (withShip) dusurulme degildir, gunluge girmez (yalniz hava grubunda var).
        // Harcanan kamikaze kayip gunlugune girmez; yerde vurulan muhimmat girer (duzeltme M-2)
        const upTo = l.withShip ? l.before - l.count - l.withShip : l.kamikaze ? l.before - l.count - l.kami.sent : l.before - l.count;
        if (upTo > l.logged + GONE) {
          hits.push({ line: l, upTo, top: l.topSource });
          l.logged = upTo;
        }
        l.steady = 0;
        l.topHit = 0;
        l.topSource = null;
      }
    }

    for (const s of sides) {
      s.lossFrac = sideLoss(s, (l) => l.count);
      if (!breaking.includes(s)) continue;
      s.broken = true;
      s.brokenRound = round;
    }
    roundLedger.push({ round, hits, breaking, shots: roundShots });
    if (breaking.length) break; // butun kitle eriyen yan da once esigi gecer
    // Hedef bittiyse sonraki salvo yok: ucak bosuna hava savunmasina girmez
    if (strikeUnit && strikeUnit.lines.every((l) => !working(l))) break;
    // Vuranlar bittiyse de sonraki salvo yok
    // SPEC-v21 2: ucak gemisinin gemi satiri vurucu degildir (hava grubu vurur)
    if (strike && !sides[0].lines.some((l) => !l.unit.role && l.fire !== 'sensor' && l.fire !== 'carrier' && working(l) && l.fireMod > 0)) break;
  }

  // Kesirli sayilar raporda tam sayiya iner: 0,3 kalan satir 10 kosunun 3'unde 1 kalir, boylece beklenen deger korunur
  for (const s of sides) {
    for (const l of s.lines) {
      const whole = Math.floor(l.count + 1e-9);
      const frac = l.count - whole;
      l.after = frac > GONE && rng() < frac ? whole + 1 : whole;
    }
    // Kirilan yanin tablosu kirilmayi gostermeli: yukari yuvarlanan satirlar kayip esige varana dek geri alinir, en az birim
    // kalmis olandan baslayarak. Hasar almamis satira dokunulmaz
    if (s.broken) {
      const rounded = s.lines.filter((l) => l.engaged && !l.wing && l.logged > 0 && l.after > l.count).sort((a, b) => (b.after - b.count) - (a.after - a.count));
      for (const l of rounded) {
        if (sideLoss(s, (x) => x.after) >= s.breakAt) break;
        l.after -= 1;
      }
    } else if (!strike && !s.lines.every((l) => !l.engaged || l.wing || l.after === 0)) { // hava grubu yanin kitlesinde yok (SPEC-v21 2)
      // Aynasi (gece denetimi bulgu 3): kirilmayan ve yok edilmeyen yanin tablosu esigin ustunde gorunmez. Asagi yuvarlanan
      // satirlar, yukari yuvarlanmaya en yakin olandan baslayarak birer geri verilir, kayip esigin altina inince durur.
      // Rastgele sayi kullanmaz
      const down = s.lines.filter((l) => l.engaged && !l.wing && l.count - l.after > GONE && l.after < l.before).sort((a, b) => (a.after + 1 - a.count) - (b.after + 1 - b.count));
      for (const l of down) {
        if (sideLoss(s, (x) => x.after) < s.breakAt) break;
        l.after += 1;
      }
    }
    s.lossFrac = sideLoss(s, (l) => l.after);
  }

  // SPEC-v21: kamikaze satirinin harcanani (firlatilan) kayip degildir; tablodaki kaybin kalani yerde vurulan muhimmattir
  // (duzeltme M-2). spentOf battle:apply ve bilanconun okudugu spent alanidir
  const spentOf = (l) => (l.kamikaze ? Math.min(l.before - l.after, l.kami.sent) : 0);
  const realLost = (l) => l.before - l.after - spentOf(l);
  // SPEC-v21: harcanan kamikaze muhimmati yok edilme sayilmaz (muhimmat yalniz kamikazeden olusan ikon "yok edildi" olmaz);
  // kalan muhimmati olan satir da yasiyor sayilir (duzeltme M-3: haritadaki ikon muhimmatiyla kalir). Ucak gemisinin hava
  // grubu sayilmaz: kaybi soyuttur, yaninin durumunu gemi satiri belirler
  const isWiped = (s) => {
    if (strike) {
      const main = s.lines.filter((l) => !l.unit.role && l.before > 0 && !l.wing);
      return main.some((l) => !l.kamikaze || realLost(l) > 0) && main.every((l) => l.after === 0);
    }
    return s.lines.some((l) => l.engaged && !l.wing && (!l.kamikaze || realLost(l) > 0))
      && s.lines.every((l) => !l.engaged || l.wing || l.after === 0);
  };
  // Duzeltme M-1: hava grubunun rapordaki sayilari tablodaki gemi sayisina baglanir. lost dusurulen ucak (tam sayi); withShip
  // gemi tablosunda batan pay kadar kalan ucak: gemi saglamsa 0, gemi 0'a indiyse kalan ucaklarin hepsi
  for (const w of wings) {
    w.shownLost = Math.min(w.before, Math.max(0, Math.round(w.before - w.count - w.withShip)));
    const sunk = w.ship.before > 0 ? (w.ship.before - w.ship.after) / w.ship.before : 0;
    w.shownWithShip = Math.round((w.before - w.shownLost) * sunk);
  }
  // SPEC-v22: gemideki hava grubunun tur tur sonucu (lost, withShip, after; settleDecks)
  settleDecks(decks, typesById);

  // Tur gunlugu tablodaki tam sayilara olceklenir: bir satirin tur kayiplari toplami tablodaki kaybina esittir
  const roundsLog = roundLedger.map((entry) => {
    const { round, hits, breaking } = entry;
    const shownHits = [];
    for (const h of hits) {
      const l = h.line;
      const span = l.wing ? l.shownLost : realLost(l); // duzeltme M-1 ve M-2
      const upTo = Math.round((h.upTo * span) / l.logged);
      const lost = upTo - l.shown;
      if (lost <= 0) continue;
      l.shown = upTo;
      const part = (n) => structureShare(n, l.before, balance.facilityDamage);
      shownHits.push({ line: l, lost, top: h.top, ...(l.structure ? { share: part(upTo) - part(upTo - lost) } : {}) });
    }
    shownHits.sort((a, b) => b.lost * b.line.hp - a.lost * a.line.hp);
    entry.downs = [...new Set(shownHits.filter((h) => h.line.cls === 'air').map((h) => h.line.unit.itemId))]; // dusen ucagin ussu
    // SPEC-v21 2: hava grubu tabloda satir degildir; gunlukte kaybi "uçak düştü" diye ayri yazilir
    const events = shownHits.slice(0, MAX_ROUND_EVENTS).map((h) => (h.line.embarked ? { // SPEC-v22: helikopter de olabilir
      tr: `${lineLabel(h.line)}: ${h.lost} hava aracı düştü (başlıca ${h.top.name})`,
      en: `${lineLabel(h.line, true)}: ${h.lost} aircraft lost (mainly ${nameOf(h.top, true)})`,
    } : h.line.wing ? {
      tr: `${lineLabel(h.line)}: ${h.lost} uçak düştü (başlıca ${h.top.name})`,
      en: `${lineLabel(h.line, true)}: ${h.lost} aircraft lost (mainly ${nameOf(h.top, true)})`,
    } : h.line.place || (h.line.structure && !h.share) ? { // sehrin parcasi yok: sayi bir sey soylemez; tesis onceki adimda bitti
      tr: `${h.line.unit.title}: vuruldu`,
      en: `${h.line.unit.title}: hit`,
    } : h.line.structure ? {
      tr: `${h.line.unit.title}: tesisin %${h.share} kadarı yıkıldı`,
      en: `${h.line.unit.title}: ${h.share}% of the facility was destroyed`,
    } : {
      tr: `${lineLabel(h.line)}: ${h.lost} kayıp (başlıca ${h.top.name})`,
      en: `${lineLabel(h.line, true)}: ${h.lost} lost (mainly ${nameOf(h.top, true)})`,
    }));
    if (shownHits.length > MAX_ROUND_EVENTS) {
      const more = shownHits.length - MAX_ROUND_EVENTS;
      events.push({ tr: `${more} satırda daha kayıp var`, en: `${more} more ${more === 1 ? 'line' : 'lines'} took losses` });
    }
    for (const s of breaking) {
      const label = labels[s.index];
      const wiped = isWiped(s);
      events.push({
        tr: `${label} yüzde ${pct(s.lossFrac)} kayıpla kırıldı, ${wiped ? 'çatışan birliği kalmadı' : 'kalanı geri çekiliyor'}`,
        en: `${label} broke at ${pct(s.lossFrac)}% losses, ${wiped ? 'none of its fighting units are left' : 'the remainder is withdrawing'}`,
      });
    }
    return { round, events };
  });
  const anyFire = sides.some((s) => s.lines.some((l) => l.fired));
  const anyLoss = sides.some((s) => s.lines.some((l) => realLost(l) > 0 && !l.wing)); // yerde vurulan muhimmat kayiptir (M-2)

  const kamiSent = kamiAll.filter((k) => k.kami.sent > 0);
  const kamiRows = kamiRowsOf(kamiSent, real);
  // Uzaktan vurusta vuran satirlarin hepsi kamikaze ise saldirinin adi "Kamikaze saldırısı"
  const kamiOnly = strike && kamiAll.length > 0 && sides[0].lines.filter((l) => !l.unit.role && l.cat && l.fire !== 'sensor' && l.before > 0)
    .every((l) => l.kamikaze);
  // SPEC-v21 2: ucak gemisi hava grubu satirlari (yalniz ana birimlerin ucan ya da ates eden hava grubu; karsilayan gemininki
  // ozetin "Karşılamaya çıkan" cumlesinde). aircraft gemi basina ucak sayisi x gemi, lost dusen ucak (tam sayi), inflicted
  // verdirilen kaybin adimin atesindeki payi (yaklasik)
  // withShip: batan gemiyle birlikte giden ucak (dusurulen sayilmaz)
  const wingRows = wings.filter((w) => !w.embarked && !w.unit.role && (w.fired || w.flownRounds > 0)).map((w) => ({
    itemId: w.unit.itemId, typeId: w.typeId, name: w.ship.name, side: w.side.key, aircraft: w.before, flown: w.flownRounds,
    lost: w.shownLost, ...(w.shownWithShip > 0 ? { withShip: w.shownWithShip } : {}), inflicted: Math.round(w.wingHit),
  }));
  // SPEC-v22: hava grubu tanimli gemi basina bir rapor satiri (deckRowsOf). Rapor sirasi ikon ve satir sirasi; yalniz soyut
  // hava grubu varken wingRows eskisiyle ayni
  const deckRows = deckRowsOf(decks);
  const carrierRows = deckRows.length ? carrierRowsOf(wingRows, deckRows, units) : wingRows;
  // Uzaktan vurusta vuran satirlarin hepsi ucak gemisi hava grubu ise saldirinin adi "Uçak gemisi hava saldırısı". Duzeltme
  // U-3: hava grubu hic kalkmadiysa (cephanesiz) saldiri adi yazilmaz
  const carrierOnly = strike && wings.some((w) => w.side.index === 0 && (w.flownRounds > 0 || w.fired)) && sides[0].lines
    .filter((l) => !l.unit.role && l.cat && l.fire !== 'sensor' && l.fire !== 'carrier' && l.before > 0).every((l) => l.wing);

  // --- Etkenler ---
  // SPEC-v40 3: hava savunmasinin ates actigi roket ve fuze atislari; yan basina tek not, en basta (not sinirina takilmasin)
  const missileRows = missileRowsOf(sides);
  missileNotes(notes, missileRows, sides, labels);
  // SPEC-v21: kamikaze notu satir basina, listenin basinda (kalabalik raporda 40 not sinirina takilmasin)
  kamiSent.forEach((k, i) => {
    const n = kamiRows[i];
    const ew = k.kami.jamPow > 0;
    const downTr = n.downed ? `hava savunması ${n.downed} tanesini düşürdü` : 'hava savunması hiçbirini düşüremedi';
    const downEn = n.downed ? `air defense shot down ${n.downed}` : 'air defense shot none down';
    const jamTr = ew ? (n.jammed ? `, elektronik harp ${n.jammed} tanesini karıştırdı` : ', elektronik harp hiçbirini saptıramadı') : '';
    const jamEn = ew ? (n.jammed ? `, electronic warfare jammed ${n.jammed}` : ', electronic warfare diverted none') : '';
    notes.add(
      `kamikaze:${k.unit.uid}:${k.typeId}`,
      `Kamikaze saldırısı: ${lineLabel(k)} ${n.sent} kamikaze İHA gönderdi; ${downTr}${jamTr}, ${n.hit} tanesi isabet etti ve yaklaşık ${n.inflicted} birlik kaybı verdirdi.`,
      `Kamikaze attack: ${lineLabel(k)} sent ${n.sent} kamikaze ${n.sent === 1 ? 'drone' : 'drones'}; ${downEn}${jamEn}, ${n.hit} hit and caused about ${n.inflicted} ${n.inflicted === 1 ? 'unit' : 'units'} of losses.`,
    );
  });
  // Duzeltme M-2: firlatilmadan yerde vurulan muhimmat (normal catisma). Tabloda kayiptir; yanin kayip oranina ve kirilmaya
  // girmez (muhimmat yanin kitlesinde yok)
  for (const k of kamiAll) {
    const n = realLost(k);
    if (!(n > 0)) continue;
    notes.add(
      `kamiground:${k.unit.uid}:${k.typeId}`,
      `Yerdeki kamikaze İHA: ${lineLabel(k)} fırlatılmadan önce ${n} muhimmatını yerde kaybetti (kayıp oranına girmez).`,
      `Kamikaze drones on the ground: ${lineLabel(k, true)} lost ${n} ${n === 1 ? 'drone' : 'drones'} on the ground before launch (not counted in the loss rate).`,
    );
  }
  // SPEC-v21 2: hava grubu notu satir basina, kamikaze notlarinin ardinda (kalabalik raporda 40 not sinirina takilmasin)
  wingRows.forEach((n) => {
    const w = wings.find((x) => !x.unit.role && x.unit.itemId === n.itemId && x.typeId === n.typeId);
    const downTr = n.lost ? `hava savunması ve karşılama ${n.lost} uçağı düşürdü` : 'hava savunması ve karşılama hiçbirini düşüremedi';
    const downEn = n.lost ? `air defense and interceptors shot down ${n.lost}` : 'air defense and interceptors shot none down';
    const sunkTr = n.withShip ? `, ${n.withShip} uçak batan gemiyle birlikte gitti` : '';
    const sunkEn = n.withShip ? `, ${n.withShip} went down with the sunken ship` : '';
    notes.add(
      `carrier:${w.unit.uid}:${w.typeId}`,
      `Uçak gemisi hava saldırısı: ${lineLabel(w)} (${n.aircraft} uçak) saldırdı; ${downTr}${sunkTr}, yaklaşık ${n.inflicted} birlik kaybı verdirdi. Hava grubunun kaybı geminin bu çatışmadaki etkinliğini düşürür, gemi sayısını düşürmez.`,
      `Carrier air strike: ${lineLabel(w, true)} (${n.aircraft} aircraft) attacked; ${downEn}${sunkEn}, causing about ${n.inflicted} ${n.inflicted === 1 ? 'unit' : 'units'} of losses. Air wing losses weaken the carrier in this battle, they do not reduce the number of ships.`,
    );
  });
  // SPEC-v22: gemideki hava grubu notu gemi basina (yalniz ana birimler; karsilayan gemi ozetin "Karşılamaya çıkan" cumlesinde)
  deckNotes(notes, decks, deckRows);
  // SPEC-v6 notlari ayri listede (v6notes): raporda eski notlarin arkasina gelir, eski notlarin 40 sinirini doldurmaz.
  // Hicbiri yeni girdi verilmeden yazilmaz
  // SPEC-v12 3.3: deniz kuralinin kestigi ates (yalniz seaBlocks 1 iken; uyari olarak, kendi sinirli listesinde)
  if (seaCutPairs.size) {
    const pairs = [...seaCutPairs].map(([key, km]) => [...key.split(':').map((i) => units[i].title), Math.round(km * 10) / 10]);
    const more = (n, tr) => (tr ? `ve ${n} çift daha` : `and ${n} more ${n === 1 ? 'pair' : 'pairs'}`);
    const listed = (tr) => {
      const shown = pairs.slice(0, MAX_NAMES_IN_NOTE).map(([a, b, km]) => (tr ? `${a} ile ${b} (${decimalTr(km)} km su)` : `${a} and ${b} (${km} km of water)`)).join(', ');
      return pairs.length > MAX_NAMES_IN_NOTE ? `${shown} ${more(pairs.length - MAX_NAMES_IN_NOTE, tr)}` : shown;
    };
    v6notes.add(
      'sea-cut',
      `Arada deniz var: ${listed(true)}. "Deniz doğrudan ateşi keser" ayarı açık: kara birlikleri deniz üstünden birbirine doğrudan ateş etmedi. Topçu, gemi ve hava etkilenmez. Çıkarma için ikonu karşı kıyıya taşıyın.`,
      `Sea in between: ${listed(false)}. "Sea blocks direct fire" is on: the ground units did not fire directly at each other across the water. Artillery, ships and aircraft are not affected. For a landing, move the icon to the far shore.`,
      { warn: true },
    );
  }
  if (ashoreUnits.size) {
    const names = [...ashoreUnits].map((u) => u.title);
    const shown = (tr) => (names.length > MAX_NAMES_IN_NOTE
      ? `${names.slice(0, MAX_NAMES_IN_NOTE).join(', ')} ${tr ? `ve ${names.length - MAX_NAMES_IN_NOTE} diğer` : `and ${names.length - MAX_NAMES_IN_NOTE} more`}` : names.join(', '));
    // Duzeltme DG-1: ucak gemisi varsa hava grubunun kalkmadigi da yazilir; ucak gemisiz girdide not eskisiyle ayni
    const wingTr = groundedWings.size ? ' Uçak gemisinin hava grubu da kalkmadı.' : '';
    const wingEn = groundedWings.size ? " The carrier's air wing did not take off either." : '';
    v6notes.add(
      'sea-ashore',
      `Karadaki gemi: ${shown(true)} gemi satırı taşıyor ama karada görünüyor. "Deniz doğrudan ateşi keser" ayarı açık: gemileri ateş etmedi.${wingTr} Ateş etmeleri için ikonu denize taşıyın.`,
      `Ships ashore: ${shown(false)} carries ship lines but appears to be on land. "Sea blocks direct fire" is on: its ships did not fire.${wingEn} Move the icon out to sea for them to fire.`,
      { warn: true },
    );
  }
  for (const n of conditionNotes(conditions, balance)) v6notes.add(n.key, n.tr, n.en);
  const ammoAfterOf = (u) => Math.max(0, Math.round(u.ammo - u.ammoUsed));
  // Cephane notlari yan basina tek not: buyuk catismada ikon basina not listeyi sisirmesin
  const ammoBySide = sides.map(() => ({ dry: [], low: [], resupply: [] }));
  for (const u of units) {
    if (u.role === 'observer') continue;
    const touched = u.lines.some((l) => l.engaged);
    if (u.fortCut > 0 && u.fortHit) {
      const cut = pct(u.fortCut);
      const [tr, en] = u.fort === 'trench' ? ['siperde', 'is entrenched'] : ['savunma ağında', 'holds a defensive network'];
      if (u.fortOnAttack) { // SPEC-v8 8: taarruzdaki yan tahkimatindan ancak bir pay yararlanir
        v6notes.add(`fort:${u.uid}`, `Tahkimat: ${u.title} ${tr} ama taarruzda, gelen ateş yalnız %${cut} azaldı.`,
          `Fortification: ${u.title} ${en} but is attacking, incoming fire reduced by only ${cut}%.`);
      } else {
        v6notes.add(`fort:${u.uid}`, `Tahkimat: ${u.title} ${tr}, gelen ateş %${cut} azaldı.`, `Fortification: ${u.title} ${en}, incoming fire reduced by ${cut}%.`);
      }
    }
    if (u.cutOff && touched) {
      const cut = 100 - pct(CUT_OFF_FIRE);
      v6notes.add(
        `cutoff:${u.uid}`,
        `İkmal hattı kesik: ${u.title} ateş gücü ve moral kaybetti, ateşi %${cut} azaldı.`,
        `Supply line cut: ${u.title} lost firepower and morale, its fire fell by ${cut}%.`,
      );
    }
    if (u.morale < 1 && touched) {
      v6notes.add(
        `siege:${u.uid}`,
        `Kuşatma: ${u.title} uzun süredir ikmalsiz, morali %${pct(u.morale)}; ateşi %${pct(SIEGE_FIRE * (1 - u.morale))} azaldı ve kuvveti daha erken kırılır.`,
        `Siege: ${u.title} has long been without supply, its morale is ${pct(u.morale)}%; its fire fell by ${pct(SIEGE_FIRE * (1 - u.morale))}% and its force breaks sooner.`,
      );
    }
    if (u.shaken && touched) {
      const cut = 100 - pct(SHAKEN_FIRE);
      v6notes.add(
        `shaken:${u.uid}`,
        `Sarsılmış: ${u.title} son çekilmenin etkisinde, ateşi %${cut} azaldı.`,
        `Shaken: ${u.title} is still recovering from its withdrawal, its fire fell by ${cut}%.`,
      );
    }
    if (u.veterancy && touched) {
      const level = VETERANCY_LEVELS[u.veterancy];
      const gain = pct(VETERANCY_STEP * u.veterancy);
      v6notes.add(
        `veteran:${u.uid}`,
        `Deneyim: ${u.title} (${level.tr}) ateş gücü ve morali +%${gain}.`,
        `Experience: ${u.title} (${level.en}) has +${gain}% firepower and morale.`,
      );
    }
    const bucket = ammoBySide[u.side.index];
    for (const l of allLines(u)) if (l.dry) bucket.dry.push(l); // SPEC-v21 2: cephanesiz hava grubu "uçaklar kalkmadı"
    if (allLines(u).some((l) => l.fired && l.ammoCut < 1)) bucket.low.push(u);
    if (extended && u.lines.some((l) => l.fired) && ammoAfterOf(u) < AMMO_LOW) bucket.resupply.push(u);
  }
  if (real) tireNotes(v6notes, units);
  if (counterOn) counterNotes(v6notes, sides[1], labels[0]);
  // Dayaniklilik notu: yalniz cohesion > 0 iken ve esik %60'tan en az 1 puan sapmissa (SPEC-v8 2)
  if (!strike && balance.cohesion > 0) {
    for (const s of sides) {
      if (Math.abs(s.breakAt - BREAK_LOSS) < 0.01) continue;
      const n = pct(s.breakAt);
      v6notes.add(
        `cohesion:${s.index}`,
        `Dayanıklılık: ${labels[s.index]} kırılma eşiği %${n} (moral, deneyim, ikmal, tahkimat ve duruş).`,
        `Cohesion: ${labels[s.index]} breaks at ${n}% losses (morale, experience, supply, fortification and posture).`,
      );
    }
  }
  // Ihtiyat notlari (SPEC-v8 2. asama): giren ikonun turu, girmeyenin durumu
  for (const u of units) {
    if (!u.reserve) continue;
    if (u.joined) {
      v6notes.add(`reserve-in:${u.uid}`, `İhtiyat: ${u.title} ${u.joined}. adımda çatışmaya girdi.`, `Reserve: ${u.title} joined the battle at step ${u.joined}.`);
    } else {
      v6notes.add(`reserve-out:${u.uid}`, `İhtiyat: ${u.title} çatışmaya girmedi.`, `Reserve: ${u.title} was never committed.`);
    }
  }
  // Karargah notlari (SPEC-v8 2. asama): ikon basina bir komuta notu (en yuksek komuta puanli satir), dusen karargah icin kopukluk
  for (const hq of [...hqAll].sort((x, y) => y.command - x.command)) {
    const covered = [...hq.coveredUnits].map((i) => units[i]);
    // Yalniz bu karargahin kapsamindayken gercekten ates eden ikonlar (gece dogrulamasi D-1)
    const n = hq.boostedUnits.size;
    const k = pct((HQ_FIRE * hq.command) / 100);
    if (k >= 1 && n) {
      v6notes.add(
        `hq:${hq.unit.uid}`,
        `Komuta: ${hq.unit.title} komuta alanındaki ${n} ikonun ateşi +%${k}.`,
        `Command: ${n === 1 ? '1 icon' : `${n} icons`} in ${hq.unit.title}'s command area fired ${k}% harder.`,
      );
    }
    if (hq.fellRound && covered.some((u) => u.c2LostFired)) {
      const cut = 100 - pct(HQ_BREAKDOWN);
      v6notes.add(
        `hq-lost:${hq.unit.uid}`,
        `Komuta kopukluğu: ${hq.unit.title} ${hq.fellRound}. adımda düştü, komuta alanındaki ikonların ateşi %${cut} azaldı.`,
        `Command breakdown: ${hq.unit.title} fell at step ${hq.fellRound}, icons in its command area fired ${cut}% less.`,
      );
    }
  }
  // SPEC-v8 8 notlari: birlesik silahlar (yan basina tek not ve kalkan notu) ve ikmal birligi. Ozellik kapaliyken hic yazilmaz
  if (combinedOn) {
    for (const s of sides) {
      const boosted = s.units.filter((u) => u.armsFired > 1);
      const k = boosted.length ? pct(Math.max(...boosted.map((u) => u.armsFired)) - 1) : 0;
      if (k >= 1) {
        const n = boosted.length;
        v6notes.add(
          `arms:${s.index}`,
          `Birleşik silahlar: ${labels[s.index]} tarafında ${n} ikon ${COMBINED_KM} km içindeki farklı sınıflarla ateşini artırdı (en çok +%${k}).`,
          `Combined arms: ${n === 1 ? '1 icon' : `${n} icons`} of ${labels[s.index]} fired harder alongside other arms within ${COMBINED_KM} km (up to +${k}%).`,
        );
      }
    }
    const shield = pct(balance.combinedArms * COMBINED_ATGM_SHIELD);
    for (const u of units) {
      if (!u.armsShielded || shield < 1) continue;
      v6notes.add(
        `arms-atgm:${u.uid}`,
        `Birleşik silahlar: ${u.title} piyadesinin korumasıyla tanksavar füzesi ateşinden %${shield} daha az etkilendi.`,
        `Combined arms: ${u.title}'s infantry screen cut anti-tank missile fire by ${shield}%.`,
      );
    }
  }
  // Karargah notu gibi kategoriye baglidir, yeni girdiye degil: ikmal birligi olan her raporda yazilir. "Lojistik" oneki,
  // ikmal hatti notuyla ("İkmal hattı kesik") karismasin
  for (const l of logAll) {
    const n = l.servedUnits.size;
    const k = 100 - pct(supplySaving(l.capacity));
    if (!n || k < 1) continue;
    v6notes.add(
      `supply:${l.unit.uid}:${l.typeId}`,
      `Lojistik: ${l.unit.title} ikmal alanındaki ${n} ikonun cephane harcaması %${k} azaldı.`,
      `Logistics: ${n === 1 ? '1 icon' : `${n} icons`} in ${l.unit.title}'s supply area used ${k}% less ammunition.`,
    );
  }
  // SPEC-v9 1.3: elektronik harp notu. Karargah ve ikmal notu gibi kategoriye baglidir: ew olan her raporda, karistirdigi dusman
  // ag sensoru varsa yazilir. {k} gercek dusus: sensorlerin kesfi 0'in altina inmedigi icin her sensorde
  // kesif - jammedDetection(kesif, karistirma); birden cok sensor varsa en buyugu (aksam incelemesi SAVAS-2)
  for (const e of ewAll) {
    const n = e.jammedLines.size;
    let drop = 0;
    for (const x of e.jammedLines) drop = Math.max(drop, x.detection - jammedDetection(x.detection, e.jamming));
    const k = Math.round(drop);
    if (!n || k < 1) continue;
    v6notes.add(
      `ew:${e.unit.uid}:${e.typeId}`,
      `Elektronik harp: ${e.unit.title} karıştırma alanındaki ${n} düşman sensörünün keşfini ${k} puan düşürdü.`,
      `Electronic warfare: ${e.unit.title} cut the detection of ${n === 1 ? '1 enemy sensor' : `${n} enemy sensors`} in its jamming area by ${k} points.`,
    );
  }
  // SPEC-v9 1.2: normal catismada hava ustunlugu notu (yalniz denge 1 iken). Metin uzaktan vurustaki "Hava üstünlüğü" notunun
  // aynisi; baski zayif yanin yere atesine islediyse etkisi ikinci cumlede
  if (airSupOn) {
    let any = false;
    for (const s of sides) {
      const lead = airSup[s.index];
      if (!lead.rounds) continue;
      any = true;
      const weak = enemyOf(s);
      const pressed = weak.lines.some((l) => l.airPressed);
      const cut = pct(lead.pressure);
      v6notes.add(
        `air-superiority:${s.index}`,
        `Hava üstünlüğü: bölgede ${labels[s.index]} üstün.${pressed ? ` ${labels[weak.index]} uçaklarının yere etkisi en çok %${cut} azaldı.` : ''}`,
        `Air superiority: ${labels[s.index]} holds the upper hand in the area.${pressed ? ` The effect of ${labels[weak.index]}'s aircraft on the ground fell by up to ${cut}%.` : ''}`,
      );
    }
    if (!any && airContested) {
      v6notes.add('air-superiority', 'Hava üstünlüğü: bölgede kimse üstün değil, gökyüzü çekişmeli.',
        'Air superiority: nobody holds the upper hand, the sky is contested.');
    }
  }
  // Uzun listede ilk birkac ad, kalani sayi olarak
  const nameList = (names, more) => {
    const shown = names.slice(0, MAX_NAMES_IN_NOTE).join(', ');
    return names.length > MAX_NAMES_IN_NOTE ? `${shown} ${more(names.length - MAX_NAMES_IN_NOTE)}` : shown;
  };
  const moreTr = (n) => `ve ${n} diğer`;
  const moreEn = (n) => `and ${n} more`;
  ammoBySide.forEach((b, i) => {
    if (b.dry.length === 1) {
      const l = b.dry[0];
      const air = l.cls === 'air' || l.grounded;
      v6notes.add(
        `dry:${i}`,
        `Cephanesiz: ${lineLabel(l)} ateş edemedi${air ? ', uçaklar kalkmadı' : ''}.`,
        `Out of ammunition: ${lineLabel(l, true)} could not fire${air ? ', the aircraft stayed on the ground' : ''}.`,
      );
    } else if (b.dry.length > 1) {
      const air = b.dry.some((l) => l.cls === 'air' || l.grounded);
      const names = b.dry.map((l) => lineLabel(l));
      const namesEn = b.dry.map((l) => lineLabel(l, true)); // SPEC-v21 2: hava grubunun Ingilizce adi
      v6notes.add(
        `dry:${i}`,
        `Cephanesiz: ${b.dry.length} satır ateş edemedi (${nameList(names, moreTr)})${air ? ', cephanesiz uçaklar kalkmadı' : ''}.`,
        `Out of ammunition: ${b.dry.length} lines could not fire (${nameList(namesEn, moreEn)})${air ? ', the aircraft without ammunition stayed on the ground' : ''}.`,
      );
    }
    if (b.low.length === 1) {
      const u = b.low[0];
      v6notes.add(
        `lowammo:${i}`,
        `Cephane az: ${u.title} (cephane %${Math.round(u.ammo)}) ateşi azaldı.`,
        `Low ammunition: ${u.title} (ammunition ${Math.round(u.ammo)}%) fired less.`,
      );
    } else if (b.low.length > 1) {
      v6notes.add(
        `lowammo:${i}`,
        `Cephane az: ${b.low.length} birliğin ateşi azaldı (${nameList(b.low.map((u) => `${u.title} %${Math.round(u.ammo)}`), moreTr)}).`,
        `Low ammunition: ${b.low.length} units fired less (${nameList(b.low.map((u) => `${u.title} ${Math.round(u.ammo)}%`), moreEn)}).`,
      );
    }
    if (b.resupply.length === 1) {
      const u = b.resupply[0];
      v6notes.add(
        `ammo:${i}`,
        `Cephane: ${u.title} cephanesi %${ammoAfterOf(u)} düzeyine indi, ikmal gerekiyor.`,
        `Ammunition: ${u.title} is down to ${ammoAfterOf(u)}% and needs resupply.`,
      );
    } else if (b.resupply.length > 1) {
      v6notes.add(
        `ammo:${i}`,
        `Cephane: ${b.resupply.length} birliğin cephanesi azaldı (${nameList(b.resupply.map((u) => `${u.title} %${ammoAfterOf(u)}`), moreTr)}), ikmal gerekiyor.`,
        `Ammunition: ${b.resupply.length} units are running low (${nameList(b.resupply.map((u) => `${u.title} ${ammoAfterOf(u)}%`), moreEn)}) and need resupply.`,
      );
    }
  });
  for (const l of sides[0].lines) {
    if (!standoff || !flyingStrike(l) || !l.hitTarget || l.kamikaze) continue;
    // Isabet payi (ucagin puani) ile gece payi ayri yazilir; gunduz metni eskisinin aynisidir
    const cut = 100 - pct(l.accuracyHit);
    const nightCut = 100 - pct(env.standoff);
    const kind = sead ? { tr: 'Radar avı', en: 'Radar hunt' } : { tr: 'Uzaktan atış', en: 'Stand-off attack' };
    const km = Math.round(Math.min(standoffKm, view(l.unit, strikeUnit).dist));
    const nightTr = nightCut ? `; gece isabeti ayrıca %${nightCut} düşürdü` : '';
    const nightEn = nightCut ? `; night cost a further ${nightCut}% of accuracy` : '';
    notes.add(
      `standoff:${l.typeId}`,
      `${kind.tr}: ${l.name} hedefe ${km} km kala füze ve güdümlü bomba bıraktı, ${cut ? `isabet puanına göre etkisi %${cut} düştü` : 'isabet puanı sayesinde etkisi düşmedi'}${nightTr}.`,
      `${kind.en}: ${nameOf(l, true)} released missiles and guided bombs ${km} km from the target, ${cut ? `its accuracy score cost ${cut}% of the effect` : 'its accuracy score kept the full effect'}${nightEn}.`,
    );
  }
  if (sead && strikeUnit && sides[0].lines.some((l) => l.hitTarget)) {
    // SPEC-v9 1.3 ile ew de yayicidir (tam etkiyle vurulur): metin hedefteki radar/SAM ve ew'e gore secilir. ew yokken metinler
    // eskisinin aynisi (aksam incelemesi SAVAS-3)
    const radarSam = strikeUnit.lines.some((l) => l.cat && isEmitter(l.cat) && l.cat.fire !== 'jammer');
    const jammers = strikeUnit.lines.some((l) => l.cat && l.cat.fire === 'jammer');
    const [tr, en] = radarSam && jammers
      ? ['Radar avı: radar füzeleri radar, SAM ve elektronik harp dışındaki birliklere yarı etkili kaldı.',
        'Radar hunt: the anti-radar missiles were only half as effective against units other than radars, SAMs and electronic warfare.']
      : radarSam
        ? ['Radar avı: radar füzeleri radar ve SAM dışındaki birliklere yarı etkili kaldı.',
          'Radar hunt: the anti-radar missiles were only half as effective against units other than radars and SAMs.']
        : jammers
          ? ['Radar avı: radar füzeleri elektronik harbi tam etkiyle vurdu; hedefte radar ya da SAM yok, diğer birliklere yarı etkili kaldı.',
            'Radar hunt: the anti-radar missiles hit the electronic warfare at full effect; the target has no radar or SAM, so they were only half as effective against the other units.']
          : ['Radar avı: hedefte radar ya da SAM yok, radar füzeleri yerdeki hedefe karşı yarı etkili kaldı.',
            'Radar hunt: the target has no radar or SAM, so the anti-radar missiles were only half as effective against it.'];
    notes.add('sead-empty', tr, en);
  }
  if (maxPressure >= 0.05) {
    notes.add(
      'pressure',
      `Önleme baskısı: karşılanan uçaklar bombalarını erken bıraktı, yere etkileri en çok %${pct(maxPressure)} azaldı. Eskort savaş uçakları bu baskıyı azaltır.`,
      `Interception pressure: intercepted aircraft released early, their effect on the ground fell by up to ${pct(maxPressure)}%. Escort fighters reduce this pressure.`,
    );
  }
  // Hava ustunlugu: karsilasma sonunda gokyuzunde kalan savas gucu. Onleme ucaklari hedefin faction'indan olmayabilir: adlari kendilerinden
  // Iki yanda ayni olcu: kalan sayi x ates gucu x hava onceligi
  const fightersLeft = (list) => list.filter((l) => l.cat && l.cls === 'air' && l.pri.air > 0 && l.fire === 'air').reduce((n, l) => n + l.after * l.power * l.pri.air, 0);
  // SPEC-v21 2: karsilayan ucak gemisinin hava grubu da (allLines); gemisiz girdide eskisiyle ayni
  const capUnits = sides[1].units.filter((u) => u.role && allLines(u).some((l) => l.cls === 'air' && (l.fired || l.after < l.before)));
  if (strike && capUnits.length) {
    const a = fightersLeft(sides[0].lines);
    const b = fightersLeft(capUnits.flatMap(allLines));
    const capName = [...new Set(capUnits.map((u) => factionNames.get(u.factionId) || u.factionName || u.title))].join(', ');
    const lead = a > 0 && a >= b * AIR_EDGE ? labels[0] : b > 0 && b >= a * AIR_EDGE ? capName : null;
    notes.add(
      'air-superiority',
      lead ? `Hava üstünlüğü: bölgede ${lead} üstün.` : 'Hava üstünlüğü: bölgede kimse üstün değil, gökyüzü çekişmeli.',
      lead ? `Air superiority: ${lead} holds the upper hand in the area.` : 'Air superiority: nobody holds the upper hand, the sky is contested.',
    );
  }
  // Analiz S-10: arazi kismen eksikse kac ciftin duz sayildigi yazilir (hepsi eksikse eski tek cumle). Cift iki yonden
  // de okunur (eski kural): girdi iki yon icin ayri kayit tasiyorsa birinin eksik olmasi yeter
  let pairsTotal = 0;
  let pairsFlat = 0;
  for (const a of sides[0].units) {
    for (const b of sides[1].units) {
      if (a.role || b.role) continue;
      pairsTotal += 1;
      if (!view(a, b).available || !view(b, a).available) pairsFlat += 1;
    }
  }
  if (pairsFlat) {
    if (pairsFlat === pairsTotal) notes.add('no-terrain', 'Arazi verisi alınamadı: düz arazi varsayıldı.', 'No terrain data: flat ground was assumed.');
    else {
      notes.add(
        'no-terrain',
        `Arazi verisi alınamadı: ${pairsTotal} ikon çiftinden ${pairsFlat} çift için düz arazi varsayıldı.`,
        `No terrain data: flat ground was assumed for ${pairsFlat} of ${pairsTotal} icon pairs.`,
      );
    }
  }
  // Yuksekteki ikon dogrudan ates ettiyse onun ustunlugu; yalniz alcaktaki ettiyse onun cezasi yazilir (gece denetimi bulgu 5)
  for (const a of sides[0].units) {
    for (const b of sides[1].units) {
      const v = view(a, b);
      if (!v.available) continue;
      const [high, low] = v.dElev >= 0 ? [a, b] : [b, a];
      const m = Math.abs(v.dElev);
      const fired = (x, y) => firedPairs.has(x.uid * units.length + y.uid);
      if (fired(high, low)) {
        const bonus = pct(Math.abs(heightEffect(view(high, low)) - 1));
        if (bonus < 5) continue;
        notes.add(
          `height:${a.uid}:${b.uid}`,
          `Yükseklik avantajı: ${high.title} (${low.title} karşısında ${m} m yukarıda, doğrudan ateşe +%${bonus}).`,
          `High ground: ${high.title} (${m} m above ${low.title}, +${bonus}% to direct fire).`,
        );
      } else if (fired(low, high)) {
        const cut = pct(Math.abs(heightEffect(view(low, high)) - 1));
        if (cut < 5) continue;
        notes.add(
          `height:${a.uid}:${b.uid}`,
          `Yükseklik dezavantajı: ${low.title} (${high.title} karşısında ${m} m aşağıda, doğrudan ateşi -%${cut}).`,
          `Low ground: ${low.title} (${m} m below ${high.title}, -${cut}% to its direct fire).`,
        );
      }
    }
  }
  for (const key of blockedPairs) {
    const [a, b] = key.split(':').map((i) => units[i]);
    notes.add(
      `los:${key}`,
      `Görüş kapalı: ${a.title} ile ${b.title} temas mesafesinin dışında, doğrudan ateş kesildi.`,
      `Line of sight blocked: ${a.title} and ${b.title} are beyond contact range, direct fire was cut.`,
    );
  }
  for (const key of manoeuvrePairs) {
    const [a, b] = key.split(':').map((i) => units[i]);
    notes.add(
      `closed:${key}`,
      `Görüş kapalı: ${a.title} ile ${b.title} birbirini görmüyor, birlikler arazide manevra ederek temas arıyor. Doğrudan ateş %${pct(CLOSED_FIRE_START)} civarında başladı, en fazla %${pct(CLOSED_FIRE_MAX)} olur.`,
      `Line of sight blocked: ${a.title} and ${b.title} cannot see each other and are manoeuvring to find contact. Direct fire started near ${pct(CLOSED_FIRE_START)}% and reaches ${pct(CLOSED_FIRE_MAX)}% at most.`,
    );
  }
  for (const key of screenedPairs) {
    if (manoeuvrePairs.has(key)) continue;
    const [a, b] = key.split(':').map((i) => units[i]);
    notes.add(
      `screened:${key}`,
      `Görüş kapalı: ${a.title} ile ${b.title} arasında görüş yok, hava savunması yerdeki hedefe ateş edemedi.`,
      `Line of sight blocked: there is no line of sight between ${a.title} and ${b.title}, air defense could not fire at the ground target.`,
    );
  }
  for (const [key, [low, high]] of partialPairs) {
    const [a, b] = key.split(':').map((i) => units[i]);
    const least = 100 - pct(high);
    const most = 100 - pct(low);
    const cut = most > least ? `${least}-${most}` : `${least}`;
    notes.add(
      `partial:${key}`,
      `Kısmi görüş: ${a.title} ile ${b.title} yalnız kısmen birbirini görüyor, doğrudan ateş yaklaşık %${cut} azaldı.`,
      `Partial line of sight: ${a.title} and ${b.title} only partly see each other, direct fire reduced by about ${cut}%.`,
    );
  }
  for (const s of sides) {
    const label = labels[s.index];
    const phrase = posturePhrase(s.posture);
    // Durus yalniz piyade ve kara aracina gelen atisi azaltir: gemi, ucak ya da hic ates almamis yan icin not yazilmaz
    if (s.posture !== 'attack' && s.postureHit) {
      notes.add(
        `posture:${s.index}`,
        `Duruş: ${label} ${phrase.tr}, aldığı kayıp %${100 - pct(POSTURE_EXPOSURE[s.posture])} azaldı.`,
        `Posture: ${label} ${phrase.en}, losses reduced by ${100 - pct(POSTURE_EXPOSURE[s.posture])}%.`,
      );
    }
    for (const u of s.units) {
      const foe = enemyOf(s).units[0];
      if (!foe || u.role) continue;
      const v = view(foe, u);
      // Siper yalniz ateş alan piyadesi olan ikona, gercekten uygulanan oranla (gece denetimi bulgu 4)
      const [coverLow, coverHigh] = u.coverHigh > 0 && u.lines.some((l) => l.engaged && l.cls === 'infantry') ? [u.coverLow, u.coverHigh] : [0, 0];
      const cover = pct(coverHigh);
      if (cover >= 10) {
        const least = pct(coverLow);
        const range = least < cover ? `${least}-${cover}` : `${cover}`;
        notes.add(
          `cover:${u.uid}`,
          `Siper: ${u.title} engebeli ya da kentsel arazide, piyade kaybı %${range} azaldı.`,
          `Cover: ${u.title} holds rough or urban ground, infantry losses reduced by ${range}%.`,
        );
      }
      if (v.waterT && u.lines.some((l) => l.cat && l.cat.group !== 'sea' && l.cat.group !== 'air')) {
        notes.add(
          `wet:${u.uid}`,
          `Konum: ${u.title} suda görünüyor, kara birlikleri siper alamadı.`,
          `Position: ${u.title} appears to be on water, ground units get no cover.`,
        );
      }
    }
    const rangeOut = []; // hic ates edemeyen satirlar: yan basina tek notta toplanir (analiz S-9)
    const rangeSeen = new Set(); // ayni ikonda ayni turden iki satir bir kez yazilir (eski not anahtariyla ayni kural)
    for (const l of s.lines) {
      if (!l.cat) {
        if (l.before > 0) {
          notes.add(`unknown:${l.typeId}`, `Tanımsız birlik türü yok sayıldı: ${l.name}.`, `Unknown unit type ignored: ${l.name}.`);
        }
        continue;
      }
      // SPEC-v21 2: ucak gemisinde notu hava grubu satiri yazar (gemi satiri ates etmez)
      if (l.unit.role === 'screen' && l.fired && l.fire !== 'carrier' && !(l.countered && !l.airRound)) {
        const fighter = l.fire === 'air';
        notes.add(
          `screen:${l.unit.uid}:${l.typeId}`,
          fighter ? `Önleme: ${lineLabel(l)} uçakları karşılamaya çıktı.` : `Uçuş yolunda hava savunması: ${lineLabel(l)} ateş açtı.`,
          fighter ? `Interception: ${lineLabel(l, true)} scrambled to meet the aircraft.` : `Air defense along the route: ${lineLabel(l, true)} opened fire.`,
        );
      }
      if (l.parked) {
        notes.add(
          `parked:${l.typeId}`,
          `Yerde yakalandı: ${l.name} havalanamadı, araç gibi vuruldu.`,
          `Caught on the ground: ${l.name} could not take off and was hit like a vehicle.`,
        );
      }
      // Hava savunmasi neden ates etmedi: raporda yalniz ates edenler gorunur, sessiz kalanin nedeni burada yazar
      if (strike && s.index === 1 && !l.fired && !l.dry && l.fire !== 'carrier' && defendsAir(l) && sides[0].lines.some((x) => flyingStrike(x) && x.flownRounds > 0)) {
        const short = standoff && isShortRangeAirDefense(l.cat.key);
        if (short || l.blockedRange) {
          notes.add(
            `noreach:${l.unit.uid}:${l.typeId}`,
            `Ulaşamadı: ${lineLabel(l)} uçaklara ulaşamadı.`,
            `Out of reach: ${lineLabel(l, true)} could not reach the aircraft.`,
          );
        } else {
          notes.add(
            `noseen:${l.unit.uid}:${l.typeId}`,
            `Görmedi: ${lineLabel(l)} uçakları tespit edemedi, ateş açmadı.`,
            `Not detected: ${lineLabel(l, true)} did not detect the aircraft and held fire.`,
          );
        }
      }
      if (l.before > 0 && !l.fired && l.blockedRange && l.fire !== 'sensor' && !l.unit.role && !(strike && s.index === 1)) {
        const dup = `${l.unit.uid}:${l.typeId}`;
        if (!rangeSeen.has(dup)) { rangeSeen.add(dup); rangeOut.push(l); }
      }
      if (l.blindFire) {
        notes.add(
          `blind:${l.unit.uid}:${l.typeId}`,
          `Gözcüsüz ateş: ${lineLabel(l)} hedefi görecek birlik ya da radar olmadan düşük isabetle ateş etti.`,
          `Unobserved fire: ${lineLabel(l, true)} fired without a spotter or radar, at low accuracy.`,
        );
      }
      if (l.skippedFar && !strike) {
        notes.add(
          `far:${l.unit.uid}:${l.typeId}`,
          `Yakın hedef önceliği: ${lineLabel(l)} menzilindeki uzak hedeflere gitmedi.`,
          `Nearest targets first: ${lineLabel(l, true)} did not go for the distant targets within its range.`,
        );
      }
      if (strike && s.index === 1) continue; // bundan sonrasi vuran ucagin notlari: onleme ucagi hedefe gitmez
      if (l.spot && l.seenRounds > 0) {
        spotNotes(notes, l, { tr: lineLabel(l), en: lineLabel(l, true) });
      } else if (l.cls === 'air' && l.sensorRounds > 0) {
        notes.add(
          `seen:${l.unit.uid}:${l.typeId}`,
          `Hava savunması gördü: ${l.name} ${l.flownRounds} ${unitWord(l.flownRounds).tr} ${l.sensorRounds} tanesinde tespit edildi.`,
          `Air defense saw it: ${nameOf(l, true)} was detected in ${l.sensorRounds} of ${unitWord(l.flownRounds).en}.`,
        );
      } else if (l.cls === 'air' && l.flownRounds > 0 && l.sensed && l.seenRounds === 0) {
        const sensor = l.bestSensor;
        const detection = Math.round(l.bestDetection || 0);
        notes.add(
          `stealth:${l.unit.uid}:${l.typeId}`,
          `Gizli uçuş: ${l.name} (gizlilik ${l.stealth}) görülmedi, ${sensor || 'hava savunması'} (keşif ${detection}) ateş edemedi.`,
          `Stealth strike: ${nameOf(l, true)} (stealth ${l.stealth}) stayed unseen, ${l.bestSensorEn || sensor || 'air defense'} (detection ${detection}) could not fire.`,
        );
      } else if (strike && l.cls === 'air' && l.seenRounds > 0) {
        notes.add(
          `eye:${l.unit.uid}:${l.typeId}`,
          `Gözle görüldü: ${l.name} yerden görüldü, baskın üstünlüğünü yitirdi.`,
          `Spotted by eye: ${nameOf(l, true)} was seen from the ground and lost the advantage of surprise.`,
        );
      } else if (l.cls === 'air' && l.seenRounds > 0) {
        notes.add(
          `eye:${l.unit.uid}:${l.typeId}`,
          `Gözle görüldü: ${l.name} ${l.flownRounds} adımın ${l.seenRounds} adımında yerden görüldü, birlikler hafif silahla ateş açtı.`,
          `Spotted by eye: ${nameOf(l, true)} was seen from the ground in ${l.seenRounds} of ${roundsEn(l.flownRounds)}, units opened up with light weapons.`,
        );
      }
    }
    // Analiz S-2 ve S-9: "Menzil disi" notu satir basina degil yan basina tektir (eskiden 16 uzak ikon 48 notla sinirin
    // tamamini doldurup "Yedek" ve "Durus" notlarini dusuruyordu). Not en yakin karsi ikonun mesafesini ve ne
    // yapilacagini soyler. Ates kurali degismez.
    if (rangeOut.length) {
      const foes = enemyOf(s).units;
      const kmOf = (u) => foes.reduce((best, f) => Math.min(best, view(u, f).dist), Infinity);
      const kmText = (km) => String(km < 10 ? Math.round(km * 10) / 10 : Math.round(km));
      const entry = (l, tr) => {
        const km = kmOf(l.unit);
        const range = tr ? decimalTr(l.range) : l.range;
        if (!Number.isFinite(km)) return `${lineLabel(l, !tr)} (${tr ? 'menzil' : 'range'} ${range} km)`;
        return tr
          ? `${lineLabel(l)} (menzil ${range} km, en yakın karşı ikon ${decimalTr(kmText(km))} km)`
          : `${lineLabel(l, true)} (range ${range} km, nearest opposing icon ${kmText(km)} km)`;
      };
      const direct = !strike && rangeOut.some((l) => l.fire === 'direct');
      // Inceleme A-6 / M-6: ilerleme zaten istenmisse (input.advance) not isaretli kutuyu yeniden onermez
      const advanced = input.advance === true;
      const adviceTr = direct && advanced
        ? `Doğrudan atışlı birlik en çok ${CONTACT_KM} km'den (temas mesafesi) ateş eder. Bu ikon ilerlemedi: yalnız Taarruzdaki kuvvetin tahkimatsız kara ikonları ilerler (engel varsa nedeni uyarılarda yazar); ikonu elle taşıyın.`
        : direct
        ? `Doğrudan atışlı birlik en çok ${CONTACT_KM} km'den (temas mesafesi) ateş eder. İkonu yaklaştırın; çatışma penceresindeki "Birlikleri temas mesafesine yaklaştır" seçeneği Taarruzdaki tahkimatsız kara ikonlarını kendisi yaklaştırır.`
        : 'Ateş etmesi için ikonu menziline kadar yaklaştırın.';
      const adviceEn = direct && advanced
        ? `Direct-fire units fire from at most ${CONTACT_KM} km (contact distance). This icon did not advance: only unfortified land icons of an attacking force advance (if something blocked it, the warnings say why); move the icon by hand.`
        : direct
        ? `Direct-fire units fire from at most ${CONTACT_KM} km (contact distance). Move the icon closer; the "Move units into contact" option in the battle window brings unfortified attacking ground icons up by itself.`
        : 'Move the icon within its range for it to fire.';
      if (rangeOut.length === 1) {
        notes.add(
          `range:${s.index}`,
          `Menzil dışı kaldı: ${entry(rangeOut[0], true)} hiç ateş edemedi. ${adviceTr}`,
          `Out of range: ${entry(rangeOut[0], false)} never fired. ${adviceEn}`,
        );
      } else {
        notes.add(
          `range:${s.index}`,
          `Menzil dışı kaldı: ${label} birliklerinden ${rangeOut.length} satır hiç ateş edemedi (${nameList(rangeOut.map((l) => entry(l, true)), moreTr)}). ${adviceTr}`,
          `Out of range: ${rangeOut.length} lines of ${label} never fired (${nameList(rangeOut.map((l) => entry(l, false)), moreEn)}). ${adviceEn}`,
        );
      }
    }
    // Hic girmeyen ihtiyatin kendi notu var ("İhtiyat: ... çatışmaya girmedi"), karargah zaten ates etmez: ikisi bu notta sayilmaz
    // (gece dogrulamasi savas D-4, tarayici D-4). Ihtiyatsiz ve karargahsiz catismada sayi degismez
    // SPEC-v8 8: ikmal birligi de ates etmez, karargah gibi sayilmaz
    // SPEC-v21 2: hava grubu ayri satir sayilmaz (gemi satiri sayilir)
    const idle = s.lines.filter((l) => l.cat && l.before > 0 && !l.engaged && !l.wing && l.cat.key !== 'hq' && l.cat.key !== 'logistics' && l.cat.key !== 'ew' && l.unit.joined).length;
    if (!strike && idle && s.lines.some((l) => l.engaged)) {
      notes.add(
        `reserve:${s.index}`,
        `Yedek: ${label} birliklerinden ${idle} satır çatışmaya girmedi, kayıp oranı ve kırılma yalnız çatışan birliklerden hesaplandı.`,
        `Reserves: ${idle} ${idle === 1 ? 'line' : 'lines'} of ${label} never engaged; loss rate and morale break count only the units that fought.`,
      );
    }
    if (s.broken) {
      notes.add(
        `broken:${s.index}`,
        `Moral kırılması: ${label} ${s.brokenRound}. adımda kırıldı${isWiped(s) ? '.' : ', kalan birlikler çekildi.'}`,
        `Morale break: ${label} broke at step ${s.brokenRound}${isWiped(s) ? '.' : ', the remaining units withdrew.'}`,
      );
    }
  }

  // --- Sonuc ---
  const [lossA, lossB] = sides.map((s) => s.lossFrac);
  let winner = 'draw';
  // Tabloda hic birligi kalmayan yan, kirilmamis olsa da kazanan sayilmaz
  const [outA, outB] = sides.map((s) => s.broken || isWiped(s));
  if (strike) winner = 'draw'; // vurusun kazanani yok, rapor yalniz kayiplari soyler
  else if (outA !== outB) winner = outA ? sides[1].key : sides[0].key;
  else if (Math.abs(lossA - lossB) > DRAW_MARGIN) winner = lossA < lossB ? sides[0].key : sides[1].key;

  // Deneyim kazanimi (SPEC-v6): ates edip satiri sag kalan ana birim. Denge veteranRule 1 (SPEC-v8 2): ayrica ates almis olmali,
  // normal catismada yani kirilmamis olmali; uzaktan vurusta vuran ancak onleme ya da hava savunmasi atesi aldiysa kazanir
  const veteranOf = (u) => {
    if (u.role || !u.lines.some((l) => l.fired) || !u.lines.some((l) => l.cat && l.after > 0)) return false;
    if (balance.veteranRule < 1) return true;
    return u.underFire && !(!strike && u.side.broken);
  };

  // Rapor tablosunda gozcu yok, hava savunmasi ancak ates ettiyse var
  // Ates etmeden vurulan onleme ucagi da tabloya girer: kaybi uygulanacak
  // Duzeltme D-1 (v22 2. gecis): karsilayan geminin hava grubu (embarked) ates ettiyse ya da hava araci kaybettiyse ikon da
  // tabloya girer; gemi satirinin wingAfter'i battle:apply'in kaybi gemiye yazdigi tek yerdir. Soyut hava grubu (v21) etkilenmez.
  // Duzeltme D-4 (3. gecis): w.fired kolu kamikaze onlemesi icindir (kamikaze adimi gemi satirini "ates etti" saymaz; ates
  // dongusu sayar). w.shownWithShip kolu bugun karsilayanda dogru olamaz (uzaktan vurusta karsilayanin gemisi vurulmaz);
  // gemiyle giden hava araci da kalici dusecegi icin savunma olarak duruyor
  const shownUnit = (u) => !u.role || (u.role === 'screen' && (u.lines.some((l) => l.fired || l.after < l.before)
    || (u.wings || []).some((w) => w.embarked && (w.fired || w.shownLost > 0 || w.shownWithShip > 0))));
  const mainUnit = (u) => !u.role;

  // Kayip turleri (SPEC-v8 2. asama): yalniz yeni girdili (sunucu) raporda. Esirleri alan faction kirilan yanin raporuna captor
  // olarak yazilir: karsi yanda catismaya giren can agirligi en buyuk faction (esitlikte kimligi kucuk olan). Motor yazar, cunku
  // can agirligini ve catismaya girmeyi yalniz o bilir
  for (const l of units.flatMap((u) => u.lines)) {
    const lost = realLost(l); // harcanan kamikaze kayip turu degildir (duzeltme M-2)
    l.casualty = extended && l.cat && lost > 0 && !l.structure // SPEC-v36 4: yapinin kayip turu yok
      ? casualtiesOf(l.cat.key, lost, l.pursuit / Math.max(GONE, l.before - l.count), repairableOf(l.cat.key, lost))
      : null;
  }
  const captorOf = (s) => {
    if (!extended || strike || !s.broken) return null;
    if (!s.lines.some((l) => l.casualty && (l.cat.targetClass === 'infantry' ? l.casualty.captured : l.casualty.crew && l.casualty.crew.captured))) return null;
    const mass = new Map();
    for (const l of enemyOf(s).lines) {
      if (!l.engaged || l.unit.role || !l.cat || !l.unit.factionId) continue;
      mass.set(l.unit.factionId, (mass.get(l.unit.factionId) || 0) + l.before * l.hp);
    }
    let best = null;
    for (const [id, m] of mass) {
      if (best === null || m > best.m || (m === best.m && String(id) < String(best.id))) best = { id, m };
    }
    return best ? best.id : null;
  };

  const lossTr = `Kayıp oranları: ${labels[0]} %${pct(lossA)}, ${labels[1]} %${pct(lossB)}.`;
  const lossEn = `Loss rates: ${labels[0]} ${pct(lossA)}%, ${labels[1]} ${pct(lossB)}%.`;
  let text;
  let textEn;
  if (strike) {
    // SPEC-v49 S-1: hava grubu satirinda tablonun ve notun okudugu sayi (batan gemiyle giden ucak dusurulmus sayilmaz)
    const lostOf = (list) => list.reduce((n, l) => n + (l.wing ? l.shownLost : l.before - l.after), 0);
    const hit = lostOf(sides[1].lines.filter((l) => !l.unit.role && !l.structure)); // SPEC-v36 4: yapi birlik kaybi degil
    const downed = lostOf(sides[0].lines.filter((l) => !l.kamikaze && !(counterOn && l.cls !== 'air'))); // harcanan kamikaze dusen ucak degil (SPEC-v21)
    const interceptors = sides[1].lines.filter((l) => l.unit.role && l.cls === 'air');
    const fought = interceptors.some((l) => l.fired);
    const guns = sides[1].lines.some((l) => l.fired && l.fire !== 'air');
    const shotBack = lostOf(interceptors);
    const title = strikeUnit ? strikeUnit.title : labels[1];
    // SPEC-v21: yalniz kamikaze vurduysa ve tam sayida hic isabet yoksa (hepsi dusuruldu ya da karistirildi) saldiri adini tasir
    if (kamiOnly && kamiSent.length && !kamiRows.some((r) => r.hit > 0)) {
      text = `Kamikaze saldırısı: ${title} hedefine ulaşan kamikaze İHA olmadı.`;
      textEn = `Kamikaze attack: no kamikaze drone reached ${title}.`;
    } else if (carrierOnly && !sides[0].lines.some((l) => l.hitTarget) && wings.some((w) => w.side.index === 0 && w.flownRounds > 0)) {
      // SPEC-v21 2: hava grubu uctu ama hedefe isabet olmadi (dusuruldu ya da goremedi)
      text = `Uçak gemisi hava saldırısı: ${title} hedefine isabet olmadı.`;
      textEn = `Carrier air strike: no hits on ${title}.`;
    } else if (!sides[0].lines.some((l) => l.hitTarget)) {
      text = `Vuruş gerçekleşmedi: ${title} hedefine ateş edilemedi.`;
      textEn = `The strike did not happen: ${title} could not be fired on.`;
    } else {
      // Fiil yaklasima gore: yakindan saldiri hedefin ustune gelen ucaktir; topcu ve gemi her kipte uzaktan atar. SPEC-v21:
      // vuranlarin hepsi kamikaze ise "kamikaze saldırısı"
      const closeIn = !standoff && sides[0].lines.some((l) => flyingStrike(l) && l.hitTarget && !l.kamikaze);
      const verb = kamiOnly
        ? { tr: `${title} hedefine kamikaze saldırısı yaptı`, en: `made a kamikaze attack on ${title}` }
        : carrierOnly // SPEC-v21 2
        ? { tr: `${title} hedefine uçak gemisi hava saldırısı yaptı`, en: `made a carrier air strike on ${title}` }
        : closeIn
        ? { tr: `${title} hedefine yakından saldırdı`, en: `attacked ${title} at close range` }
        : { tr: `${title} hedefini uzaktan vurdu`, en: `struck ${title} from afar` };
      const at = strikeTargetText(sides[1].lines.filter((l) => !l.unit.role), hit, balance.facilityDamage);
      text = `${labels[0]}, ${verb.tr}: ${at.tr}.`;
      textEn = `${labels[0]} ${verb.en}: ${at.en}.`;
    }
    if (downed) {
      const who = guns && fought ? ['Hava savunması ve önleme uçakları', 'Air defense and interceptors'] : fought ? ['Önleme uçakları', 'Interceptors'] : ['Hava savunması', 'Air defense'];
      text += ` ${who[0]} ${downed} uçak düşürdü.`;
      textEn += ` ${who[1]} shot down ${downed} aircraft.`;
    }
    const answered = counterOn ? lostOf(sides[0].lines.filter((l) => l.cls !== 'air' && !l.kamikaze)) : 0; // SPEC-v46 O9
    if (answered) {
      text += ` Karşı ateş vuran birliklere ${answered} kayıp verdirdi.`;
      textEn += ` Counter-fire cost the striking units ${answered} ${answered === 1 ? 'loss' : 'losses'}.`;
    }
    if (shotBack) {
      text += ` Karşılamaya çıkan ${shotBack} uçak düştü.`;
      textEn += shotBack === 1 ? ' 1 intercepting aircraft was lost.' : ` ${shotBack} intercepting aircraft were lost.`;
    }
    if (kamiRows.length) {
      const sum = (key) => kamiRows.reduce((n, r) => n + r[key], 0);
      const ew = kamiSent.some((k) => k.kami.jamPow > 0);
      text += ` Kamikaze İHA: ${sum('sent')} gönderildi, ${sum('downed')} düşürüldü${ew ? `, ${sum('jammed')} karıştırıldı` : ''}, ${sum('hit')} isabet etti.`;
      textEn += ` Kamikaze drones: ${sum('sent')} sent, ${sum('downed')} shot down${ew ? `, ${sum('jammed')} jammed` : ''}, ${sum('hit')} hit.`;
    }
    const launched = counterOn ? missileRows.filter((r) => r.side === sides[0].key) : missileRows; // karsi atesinki vuranin sayisina girmez
    if (launched.length) { // SPEC-v40 3
      const n = missileSums(launched);
      text += ` Roket ve füze: ${n.fired} atıldı, ${n.downed} önlendi, ${n.hit} isabet etti.`;
      textEn += ` Rockets and missiles: ${n.fired} fired, ${n.downed} intercepted, ${n.hit} hit.`;
    }
  } else if (!anyFire) {
    text = 'Kayıp olmadı: birlikler birbirine ulaşamadı.';
    textEn = 'No losses: the units could not reach each other.';
  } else if (!anyLoss) {
    text = 'Kayıp olmadı: birlikler ateş etti ama hedeflerini etkileyemedi.';
    textEn = 'No losses: the units opened fire but could not affect their targets.';
  } else if (winner === 'draw') {
    text = `Belirgin üstünlük yok. ${lossTr}`;
    textEn = `No clear advantage. ${lossEn}`;
  } else {
    const label = winner === sides[0].key ? labels[0] : labels[1];
    text = `${label} üstün geldi. ${lossTr}`;
    textEn = `${label} prevailed. ${lossEn}`;
  }

  const report = {
    id: input.id || `b_${seed.toString(16).padStart(8, '0')}`,
    createdAt: input.createdAt ?? null,
    seed: input.seed ?? seed,
    ...(strike ? { mode: 'strike' } : {}),
    ...(kamiOnly ? { attack: 'kamikaze' } : {}), // SPEC-v21: uzaktan saldirinin adi "Kamikaze saldırısı"
    ...(carrierOnly ? { attack: 'carrier' } : {}), // SPEC-v21 2: "Uçak gemisi hava saldırısı"
    ...(extended ? { conditions } : {}),
    replay: {
      rounds: roundLedger.map((r) => ({
        ...replayRound(r.shots, Math.max(1, Math.floor(MAX_REPLAY_SHOTS / roundLedger.length)), extended),
        ...(r.downs.length ? { downs: r.downs } : {}),
      })),
      // Ates etmeyen ve ates almayan seyirci ikon sonuc tasimaz: gizli catismanin bitisini ele vermesin
      // Uzaktan vurusta yalniz hedefin sonucu: vuran ve onleme ikonlarinin motora gitmeyen satirlari vardir, haritayla celismesin
      // battle:apply ile ayni kural: butun satirlar 0 ve harcama disinda gercek kayip var. Harcanan kamikaze ikonu yok etmez,
      // kalan muhimmat ikonu yasatir (SPEC-v21, duzeltme M-3)
      ends: units.filter((u) => !u.role && u.lines.some((l) => l.engaged) && (!strike || u === strikeUnit)).flatMap((u) => {
        const held = u.lines.filter((l) => l.before > 0);
        if (held.some((l) => realLost(l) > 0) && held.every((l) => l.after === 0)) return [{ itemId: u.itemId, fate: 'destroyed' }];
        return u.side.broken ? [{ itemId: u.itemId, fate: 'broken' }] : [];
      }),
    },
    rounds,
    ...(hasReserve ? { reserveRound } : {}), // SPEC-v8 2. asama: "Yeniden simule et" ihtiyat ayarini korusun
    roundsPlayed: played,
    sides: sides.map((s, i) => ({
      key: s.key,
      posture: s.posture,
      factions: factionsOf(s, factionNames, mainUnit),
      label: labels[i],
      lossPct: pct(s.lossFrac),
      broken: s.broken,
      wiped: isWiped(s),
      ...(!strike && (balance.cohesion > 0 || s.breakAt !== BREAK_LOSS) ? { breakPct: pct(s.breakAt) } : {}), // SPEC-v8 2, SPEC-v44 1.5
      ...(captorOf(s) ? { captor: captorOf(s) } : {}), // SPEC-v8 2. asama: esirleri alan faction
      units: s.units.filter(shownUnit).map((u) => ({
        itemId: u.itemId,
        title: u.title,
        ...(u.role ? { role: u.role } : {}),
        // SPEC-v6: ates eden ikonun yeni cephanesi; ates edip satiri sag kalan ana birim deneyim kazanir
        // ammoBefore: raporun cephane degisimini uygulamadan sonra da gosterebilmesi icin (arayuz)
        ...(u.lines.some((l) => l.fired) ? { ammoBefore: Math.max(0, Math.round(u.ammo)), ammoAfter: ammoAfterOf(u) } : {}),
        ...(veteranOf(u) ? { veteranGain: true } : {}),
        // SPEC-v8 2: kirilan yanin catismaya girmis, satiri kalan ana birimi cekildi (battle:apply onu sarsilmis yazar). Yalniz yeni
        // girdili (sunucu) raporda. Sarsilmis ikon catisip yani kirilmadiysa toparlandi. Uzaktan vurus sarsilmisligi hic degistirmez
        // (gece dogrulamasi O-1 karari): ne vurani ne hedefi toparlar, ne de sarsar
        ...(extended && !strike && !u.role && u.side.broken && u.lines.some((l) => l.engaged) && u.lines.some((l) => l.cat && l.after > 0) ? { withdrew: true } : {}),
        ...(!strike && u.shaken && !u.role && !u.side.broken && u.lines.some((l) => l.engaged) ? { recovered: true } : {}),
        ...(u.reserve ? { joinedRound: u.joined } : {}), // SPEC-v8 2. asama: ihtiyatin girdigi tur (0 girmedi)
        lines: u.lines.map((l) => {
          const damaged = l.cat && !l.structure ? repairableOf(l.cat.key, l.before - l.after) : 0;
          return {
            typeId: l.typeId,
            name: l.name,
            category: l.cat ? l.cat.key : null,
            before: l.before,
            after: l.after,
            lost: l.before - l.after,
            ...(damaged ? { damaged } : {}),
            ...(spentOf(l) > 0 ? { spent: spentOf(l) } : {}), // SPEC-v21: harcanan muhimmat (yerde vurulan kayiptir, M-2)
            // SPEC-v22: gemideki hava grubunun kalan sayilari { turId: kalan } (battle:apply gemiye yazar; ayrinti report.carrier).
            // Duz nesne: rapor normalize edilirken derinlik siniri (schema.js BATTLE_MAX_DEPTH) satirin altinda nesne listesine izin vermez
            ...(l.deck ? { wingAfter: Object.fromEntries(l.deck.types.map((t) => [t.typeId, t.after])) } : {}),
            ...(l.casualty || {}), // SPEC-v8 2. asama: killed, wounded, captured; SPEC-v46 Y1: crew { killed, wounded, captured }
            ...(l.structure ? { structure: true, ...(l.place ? { place: true } : {}) } : {}), // SPEC-v36 4: tesis yapisi (birlik degil); place: yerlesim
          };
        }),
      })),
    })),
    summary: { winner, text, textEn },
    notes: [...notes.list, ...v6notes.list], // SPEC-v6 notlari eski notlarin arkasinda, kendi sinirinda
    // SPEC-v21: kamikaze satirlari (gonderilen, dusurulen, karistirilan, isabet eden, verdirilen kayip). Yalniz Kriz Masasi
    ...(kamiRows.length ? { kamikaze: kamiRows } : {}),
    // SPEC-v40 3: roket ve fuze satirlari (atilan, onlenen, isabet eden). Yalniz Kriz Masasi; eski raporda alan yok
    ...(missileRows.length ? { missiles: missileRows } : {}),
    // SPEC-v21 2: ucak gemisi hava grubu satirlari (ucak, ucus adimi, dusen, verdirilen kayip). Yalniz Kriz Masasi
    // SPEC-v22: hava grubu tanimli gemide embarked (tur tur) alani da
    ...(carrierRows.length ? { carrier: carrierRows } : {}),
    roundsLog,
    applied: false,
  };
  // SPEC-v8 2: sonuc kategorisi her raporda; eski raporda arayuz ayni fonksiyonla turetir
  report.summary.outcome = outcomeOf(report);
  if (real && !strike && anyFire) { // SPEC-v46 SA-17: sonucun en cok uc nedeni
    const reasons = battleReasons(sides, labels, roundLedger, winner);
    if (reasons.length) report.reasons = reasons;
  }
  return report;
}

