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
import { unitCategory, MIN_ROUNDS, MAX_ROUNDS, DEFAULT_ROUNDS } from './units.js';
import {
  kmToRoute, interceptsAir, releasePoint, releaseKm, isEmitter, isShortRangeAirDefense, standoffHit, SEAD_WEIGHT,
  SEAD_RADAR_WEIGHT, SEAD_GROUND_HIT, normalizeBalance, haversineKm, OBSERVER_KM,
} from './strike.js';
import { VETERANCY_MAX, VETERANCY_LEVELS as LEVEL_LABELS } from './schema.js';

// v19: combat.js bolundu. Sabitler shared/combat-tables.js, guc hesabi shared/combat-factors.js, rapor parcalari
// shared/combat-report.js; tasinan disa aktarimlar burada yeniden disa aktarilir (ice aktarma yollari ayni).
import {
  ROUND_SCALE, RANDOM_SPREAD, CONTACT_KM, CONTACT_OUT_OF_RANGE, CLOSED_FIRE_START, CLOSED_FIRE_MAX, POSTURE_EXPOSURE,
  ATTACK_SHOCK, ATTACK_SHOCK_ROUNDS, BREAK_LOSS, PURSUIT_RATE, LOSS_MORALE_DROP, VISUAL_STEALTH, PILOT_DETECTION,
  EYE_DETECTION, SURPRISE_BONUS, UNOBSERVED_FIRE, RADAR_BONUS, AIR_FALLOFF_KM, AIR_MIN_WEIGHT, MAX_ROUND_EVENTS,
  MAX_V6_NOTES, MAX_NAMES_IN_NOTE, MAX_REPLAY_SHOTS, DRAW_MARGIN, GONE, AIR_EDGE, INTERCEPT_PRESSURE, ESCORT_WEIGHT,
  ESCORT_AIR_FIRST, SENSOR_MIN_COUNT, NAKED_EYE, AMMO_LOW, AMMO_USE, CUT_OFF_FIRE, VETERANCY_STEP, VETERANCY_LEVELS,
  BREAK_MIN, BREAK_MAX, COHESION_MORALE, COHESION_VETERAN, COHESION_CUT_OFF, COHESION_SHAKEN, COHESION_FORT,
  COHESION_POSTURE, SHAKEN_FIRE, RESERVE_TRIGGER, RESERVE_ROUND_MIN, defaultReserveRound, HQ_FIRE, HQ_BREAKDOWN,
  COHESION_HQ, COHESION_HQ_LOST, COMBINED_KM, COMBINED_ATGM_SHIELD, combinedArmsFactor, supplySaving, jammedDetection,
  airSuperiorityPressure, clamp, pct, decimalTr, KAMIKAZE_INTERCEPT, KAMIKAZE_JAM_LOSS, KAMIKAZE_JAM_ACC, CARRIER_WING,
  CARRIER_CIWS_KM, ARMOR_FALLBACK, KAMIKAZE_SHARED_FIRE, CARRIER_FLAK, CARRIER_SENSOR_KM,
} from './combat-tables.js';
import {
  createRng, seedOf, detectionChance, closedFire, sightFactor, spotterFactor, heightFactor, coverReduction,
  vehicleRoughPenalty, normalizeConditions, conditionEffects, ammoFactor, veterancyFactor, casualtiesOf, repairableOf,
  armorFactor, sensorRole, pairView, SEA_BLOCK_KM, createNotes, roundsEn, sideLabel, engagedMass, sideLoss, buildSide,
  posturePhrase, roundsOf,
} from './combat-factors.js';
import { outcomeOf, conditionNotes, fxOf, replayRound, factionsOf } from './combat-report.js';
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
export { MIN_ROUNDS, MAX_ROUNDS, DEFAULT_ROUNDS };

export function simulateBattle(input) {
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
  const labels = sides.map((s) => sideLabel(s, factionNames));
  const units = [...sides[0].units, ...sides[1].units];
  units.forEach((u, i) => { u.uid = i; });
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
      l.accuracyHit = l.standoffHit; // uzaktan atis notu isabet payini gece payindan ayri yazar
      l.standoffHit *= env.standoff;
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
    let total = 0;
    for (const u of reachable) {
      const w = Math.exp(-(u.dist - nearest) / AIR_FALLOFF_KM);
      if (w < AIR_MIN_WEIGHT) {
        target.skippedFar = true;
        continue;
      }
      plan.set(u.uid, w);
      total += w;
    }
    for (const [uid, w] of plan) plan.set(uid, w / total);
    // Yere onceligi olmayan eskort da ucusla birlikte gider: onleme ucagi ona da ates edebilir
    if (strike && target.side.index === 0 && !plan.size && strikeUnit && target.pri.air > 0 && interceptorsUp && view(target.unit, strikeUnit).dist <= target.range) {
      plan.set(strikeUnit.uid, 1);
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
    target.spots = [target.unit, ...[...target.exposure.keys()].map((uid) => units[uid])];
    target.seenNet = false;
    target.seenBy = new Set();
    const live = foe.sensors.filter((x) => working(x.line) && x.line.unit.joined && canSense(x, target) && covers(x, target));
    const net = live.filter((x) => x.role === 'network');
    let missed = 1; // sensorlerin hepsinin kacirma sansi
    if (net.length) {
      // SPEC-v9 1.3: ag sensorunun kesfi karistirmayla duser (detOf); ew yokken satirin kesfi oldugu gibi
      const best = net.reduce((m, x) => (detOf(x.line) > detOf(m) ? x.line : m), net[0].line);
      const bestDetection = detOf(best);
      noteSensor(target, bestDetection, best);
      const chance = detectionChance(target.stealth - bestDetection);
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

  const isSeen = (target) => target.seenNet || target.seenBy.size > 0;

  function canSeeTarget(shooter, target) {
    if (target.seenNet || target.seenBy.has(shooter)) return true;
    return shooter.fire === 'direct' && target.seenBy.size > 0; // yanindaki hava savunma gorduyse tufek de ates acar
  }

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

  // Ucagin atis yapanin menziline giren payi: usse erisen hepsini, hedefe erisen o hedefe giden sortiyi gorur
  // Firtinada ucaklarin yalniz bir kismi havadadir (flyShare): savunma o kadarina ates eder
  function airShare(shooter, target) {
    if (flyingStrike(target)) return target.exposure.size && reachesFlight(shooter, target) ? target.flyShare : 0;
    const inReach = (u) => view(shooter.unit, u).dist <= shooter.range;
    if (inReach(target.unit)) return target.flyShare;
    let share = 0;
    for (const [uid, part] of target.exposure) if (inReach(units[uid])) share += part;
    return share * target.flyShare;
  }

  function engageAir(shooter, target) {
    if (target.grounded) return 0; // cephanesiz ucak ussunde kaldi: havada vurulacak ucak yok
    const share = airShare(shooter, target);
    if (!share) {
      if (!shooter.flak) shooter.blockedRange = true; // geminin yakin savunmasi menzil disi notu yazdirmaz (duzeltme M-7)
      return 0;
    }
    if (!canSeeTarget(shooter, target)) return 0;
    const boost = shooter.fire === 'aa' || shooter.fire === 'indirect' ? radarBoost(shooter.side, target.spots) : 1;
    // It dalasinda gorulmeden ates eden ilk vurur: gizlilik ustunlugu burada da isler
    const firstLook = strike && shooter.fire === 'air' && !isSeen(shooter) ? SURPRISE_BONUS : 1;
    return share * target.evade * boost * firstLook;
  }

  // Yukseklik ustunlugu gorus kadar isler: hattin kapaliysa sirtin ardindaki tepe avantaj vermez
  const heightEffect = (v) => 1 + (heightFactor(v.dElev, v.slope) - 1) * Math.min(1, v.sight * 2);

  // Bu satir bu hedefi vurabilir mi: 0 degilse hedefe ozgu carpan
  function engage(shooter, target, v) {
    if (shooter.ashore) return 0; // SPEC-v12 3.3: karadaki gemi ates etmez (yalniz seaBlocks 1 iken isaretlenir)
    if (target.cls === 'air') return engageAir(shooter, target);
    if (target.stealthy && !isSeen(target)) return 0;
    if (shooter.fire === 'indirect') {
      if (v.dist > shooter.range) { shooter.blockedRange = true; return 0; }
      const seenFire = observedFire(shooter.side, target.unit);
      if (seenFire <= UNOBSERVED_FIRE) shooter.blindFire = true;
      return seenFire * radarBoost(shooter.side, [target.unit]);
    }
    if (shooter.fire === 'air') {
      if (v.dist > shooter.range) { shooter.blockedRange = true; return 0; }
      if (!shooter.exposure.has(target.unit.uid)) return 0; // uzak birlik: bu sortiye girmedi
      const seadGround = sead && !isEmitter(target.cat) ? SEAD_GROUND_HIT : 1;
      if (airSupOn && shooter.pressure > 0) shooter.airPressed = true; // SPEC-v9 1.2 notu: baski gercekten yere atese isledi
      return (isSeen(shooter) ? 1 : SURPRISE_BONUS) * (standoff ? shooter.standoffHit : 1) * seadGround * (1 - (shooter.pressure || 0));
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
    firedPairs.add(`${shooter.unit.uid}>${target.unit.uid}`);
    const closed = contact
      ? closedFire(currentRound, shooter.side.posture === 'attack', target.side.posture === 'attack', shooter.speed)
      : 0;
    const sight = sightFactor(v.sight, closed);
    if (v.los === 'partial') {
      const [low, high] = partialPairs.get(key) || [sight, sight];
      partialPairs.set(key, [Math.min(low, sight), Math.max(high, sight)]);
    }
    let f = (inRange ? 1 : CONTACT_OUT_OF_RANGE) * sight * heightEffect(v);
    if (shooter.cls === 'vehicle') {
      f *= 1 - vehicleRoughPenalty(Math.max(v.ruggedS, v.ruggedT), v.urbanS || v.urbanT);
    }
    return f;
  }

  // Hedefin kendi direnci: zirh, savunma, gizlenme, siper, durus
  function resistance(shooter, target, v) {
    let f = armorFactor(shooter.pen, target.armor) * target.toughness;
    f *= shooter.fire === 'direct' ? target.dodgeNear : target.dodgeFar;
    if (target.cls === 'sea' && (shooter.cls === 'sea' || shooter.cls === 'air' || shooter.kamikaze)) f *= target.evade; // gemiyi fuze vurur
    if (target.cls === 'infantry' || target.cls === 'vehicle') {
      f *= POSTURE_EXPOSURE[target.side.posture];
      target.side.postureHit = true; // durus notu yalniz durusun gercekten isledigi yan icin yazilir
    }
    if (target.cls === 'infantry' && target.side.posture !== 'attack') {
      const cover = coverReduction(v.ruggedT, v.urbanT);
      f *= 1 - cover;
      // Siper notu yalniz siperin gercekten isledigi ikona, uygulanan aralikla (gece denetimi bulgu 4)
      if (cover > 0) {
        const [low, high] = target.unit.coverHit || [cover, cover];
        target.unit.coverHit = [Math.min(low, cover), Math.max(high, cover)];
      }
    }
    // Tahkimat (SPEC-v6): ikona gelen her atis, durusla carpimsal. Havadaki ucak siperde degildir; yerdeki ucak siperdedir
    if (target.unit.fortCut > 0 && target.cls !== 'air') {
      f *= 1 - target.unit.fortCut;
      target.unit.fortHit = true;
    }
    return f;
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
      f *= 1 + ATTACK_SHOCK * line.speed * (1 - (round - 1) / ATTACK_SHOCK_ROUNDS);
    }
    return f;
  }

  const pairKey = (a, b) => (a.uid < b.uid ? `${a.uid}:${b.uid}` : `${b.uid}:${a.uid}`);
  const blockedPairs = new Set(); // temas disinda, gorus kapali: ates yok
  const screenedPairs = new Set(); // temas mesafesinde, gorus kapali: hava savunmasi yerdeki hedefi goremiyor
  const manoeuvrePairs = new Set(); // temasta, gorus kapali: birlikler birbirini ariyor
  const partialPairs = new Map(); // cift -> [en dusuk, en yuksek] gorus carpani: not gercekte uygulanan araligi yazar
  const firedPairs = new Set(); // "atan>hedef": yukseklik notu yalniz gercekten duz atis olan yon icin (gece denetimi bulgu 5)
  const roundLedger = []; // tur kayitlari: gunluk metni tablo yuvarlamasindan sonra yazilir, ikisi ayni sayiyi soyler
  let played = 0;
  let maxPressure = 0;
  let currentRound = 1;
  // Ic dongu tamponlari: dev catismada satir basina dizi acmamak icin bir kez ayrilir
  // Radar avinda ucagin carpani hedef satirina baglidir (yayici tam, digerleri SEAD_GROUND_HIT): onbellek o zaman ikon basina iki
  // yuva tutar, yayici satirlar ikinci yuvada (gece denetimi bulgu 1; tek yuva ilk bakilan satirin degerini butun ikona veriyordu)
  const gates = new Float64Array(units.length * 2);
  const widest = Math.max(sides[0].lines.length, sides[1].lines.length);
  const pickLine = new Array(widest);
  const pickGate = new Float64Array(widest);
  const pickWeight = new Float64Array(widest);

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
    if ((key === 'fighter' || d.wing) && d.cls === 'air' && !d.grounded) return 'fighter';
    return null;
  };
  // Noktanin dalganin yoluna (firlatan ikon -> hedef ikon) uzakligi; konumu olmayan girdide hedefe uzaklik
  const routeKmOf = (p, from, to) => {
    const km = kmToRoute(p, from, to);
    return Number.isFinite(km) ? km : view(p, to).dist;
  };

  // Duzeltme M-4: normal catismada hava savunmasinin kamikaze kapasitesi catisma boyunca tek butcedir. Dalga kalan muhimmatin
  // kalan adimlara bolunmesi oldugu icin adim basina kapasite ayni oranda olceklenir ve dusurulen pay adim sayisindan
  // bagimsiz kalir; varsayilan adim sayisinda carpan 1. Uzaktan vurusta her salvo ayri saldiridir (carpan 1)
  const kamiBudget = strike ? 1 : DEFAULT_ROUNDS / rounds;

  function kamikazeStep(round, roundShots) {
    const streams = [];
    for (const k of kamiAll) {
      if (!(k.count > GONE) || !k.unit.joined) continue;
      const targets = [];
      let total = 0;
      let outOfRange = false;
      for (const u of enemyOf(k.side).units) {
        if (u.role || !u.joined || (strikeUnit && u !== strikeUnit)) continue;
        let w = 0;
        const picks = [];
        for (const tgt of u.lines) {
          // yerdeki dusman muhimmati arac gibi hedeftir (duzeltme M-2; uzaktan vurusta karsi yanda kamikaze satiri yoktur)
          if (!tgt.cat || tgt.count <= 0 || (tgt.stealthy && !isSeen(tgt))) continue;
          const pri = k.pri[tgt.cls];
          if (!(pri > 0)) continue;
          // Ana ates dongusuyle ayni agirlik: oncelik karesi x sayi x agir hedef cekimi (delme yuksek: arac ve gemi once)
          const lw = pri * pri * tgt.count * (tgt.cls !== 'infantry' ? k.heavyPull : 1);
          picks.push([tgt, lw]);
          w += lw;
        }
        if (!w) continue;
        const v = view(k.unit, u);
        if (v.dist > k.range) {
          outOfRange = true;
          continue;
        }
        targets.push({ unit: u, v, picks, w });
        total += w;
      }
      if (!targets.length) {
        if (outOfRange) k.blockedRange = true;
        continue;
      }
      // Kalan muhimmat kalan adimlara bolunur; firtinada yalniz kalkabilen pay kalkar
      const left = Math.max(1, rounds - round + 1);
      const wave = Math.min(Math.floor(k.count + 1e-9), Math.ceil((k.count / left) * k.flyShare - 1e-9));
      if (!(wave > 0)) continue;
      k.launched = wave;
      k.fired = true;
      k.engaged = true;
      k.kami.sent += wave;
      for (const t of targets) streams.push({ k, t, size: (wave * t.w) / total, cap: 0, jam: 0 });
    }
    if (!streams.length) return;
    for (const side of sides) {
      const incoming = streams.filter((x) => x.k.side !== side);
      if (!incoming.length) continue;
      // Hedefi kapsayan ag sensorlerinin (radar, SAM, gemi) en iyi kesfi; dalgayi atan yanin elektronik harbi bunu dusurur (detOf)
      const netAt = new Map();
      const netBest = (u) => {
        if (netAt.has(u.uid)) return netAt.get(u.uid);
        let best = null;
        for (const x of side.sensors) {
          if (x.role !== 'network' || !working(x.line) || !x.line.unit.joined || view(x.line.unit, u).dist > senseKm(x.line)) continue;
          best = Math.max(best ?? 0, detOf(x.line));
        }
        netAt.set(u.uid, best);
        return best;
      };
      for (const d of side.lines) {
        if (!d.cat || !working(d) || !d.unit.joined || !(d.fireMod > 0)) continue;
        const kind = kamiDefKind(d);
        if (!kind) continue;
        // SPEC-v21 2: ucak gemisinin yakin savunmasi yalniz kendisine dalan dalgayi kapsar (menzili hava grubunundur)
        const reach = kind === 'fighter' ? Math.min(d.range, balance.interceptKm) : d.fire === 'carrier' ? CARRIER_CIWS_KM : d.range;
        const covered = incoming.filter((x) => routeKmOf(d.unit, x.k.unit, x.t.unit) <= reach);
        if (!covered.length) continue;
        // Duzeltme M-4: normal catismada kapasite catisma boyunca tek butce (kamiBudget). Duzeltme M-9: ayni adimda ucaga ates
        // etmis satirin kamikazeye kalan payi KAMIKAZE_SHARED_FIRE
        const cap = d.count * KAMIKAZE_INTERCEPT[kind] * Math.sqrt(Math.max(0, d.quality)) * d.pri.air * d.fireMod
          * (kind === 'ship' ? balance.airDefense : 1) * balance.kamikazeDefense * kamiBudget
          * (d.airRound === round ? KAMIKAZE_SHARED_FIRE : 1);
        if (!(cap > 0)) continue;
        const sum = covered.reduce((n, x) => n + x.size, 0);
        const role = sensorRole(d);
        let used = false;
        for (const x of covered) {
          // Gorme sansi: mevcut gorulme tablosu (gizlilik - kesif). Ag sensoru gorduyse herkes atar; MANPADS, ucaksavar ve
          // pilot gozle gorur (gizlilik yarim, gece ve sis gozu zayiflatir)
          const stealth = x.k.stealth;
          const net = netBest(x.t.unit);
          let see = net === null ? 0 : detectionChance(stealth - net);
          if (role === 'network') see = Math.max(see, detectionChance(stealth - detOf(d)));
          else if (role === 'visual') see = Math.max(see, detectionChance(stealth * VISUAL_STEALTH - (d.detection - env.visual)));
          else if (role === 'pilot') see = Math.max(see, detectionChance(stealth * VISUAL_STEALTH - (PILOT_DETECTION - env.visual)));
          // Muhimmatin kendi direnci: hizli olan zor yakalanir (dodgeFar), saglam olan daha cok isabet ister (hp); fuzeyle
          // onleyene (SAM, MANPADS, gemi, ucak) karsi tedbir mevcut kacinma kuraliyla (evade) da isler, top atisina islemez
          const resist = (x.k.dodgeFar / x.k.hp) * (kind === 'aa_gun' ? 1 : x.k.evade);
          const c = ((cap * x.size) / sum) * see * resist;
          if (!(c > 0)) continue;
          x.cap += c;
          used = true;
        }
        if (!used) continue;
        d.fired = true;
        d.engaged = true;
        d.unit.roundUse = Math.max(d.unit.roundUse, AMMO_USE[d.fire] || 0);
      }
      // Elektronik harp: yolu ya da hedefi karistirma alaninda olan dalgaya en buyuk karistirma puani
      const jammers = side.lines.filter((e) => e.cat && e.fire === 'jammer' && e.jamming > 0 && working(e) && e.unit.joined);
      for (const x of incoming) {
        let best = 0;
        for (const e of jammers) if (e.jamming > best && routeKmOf(e.unit, x.k.unit, x.t.unit) <= e.range) best = e.jamming;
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
      for (const [tgt, lw] of t.picks) {
        const hit = (strength * k.pri[tgt.cls] * (lw / t.w) * resistance(k, tgt, t.v)) / tgt.hp;
        if (!(hit > 0)) continue;
        tgt.incoming += hit;
        tgt.steady += hit;
        tgt.engaged = true;
        tgt.unit.underFire = true;
        if (strikeUnit && tgt.unit === strikeUnit) k.hitTarget = true;
        if (!tgt.kamiIn) tgt.kamiIn = new Map();
        tgt.kamiIn.set(k, (tgt.kamiIn.get(k) || 0) + hit);
        const key = `${k.unit.uid}>${tgt.unit.uid}>strike`;
        const shot = roundShots.get(key) || { from: k.unit.itemId, to: tgt.unit.itemId, fx: 'strike', value: 0 };
        shot.value += hit * tgt.hp;
        roundShots.set(key, shot);
        if (hit > tgt.topHit) {
          tgt.topHit = hit;
          tgt.topSource = k;
        }
      }
    }
  }

  for (let round = 1; round <= rounds; round++) {
    played = round;
    currentRound = round;
    radarMemo = new Map();
    const roundShots = new Map();
    observedMemo = new Map();
    if (hasReserve) commitReserves(round);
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
        const bp = caps.filter((c) => reachesFlight(c, l) && canSeeTarget(c, l)).reduce((n, c) => n + power(c), 0);
        l.pressure = bp > 0 ? (INTERCEPT_PRESSURE * bp) / (bp + own) : 0;
        maxPressure = Math.max(maxPressure, l.pressure);
      }
    }

    for (const s of sides) {
      const foe = enemyOf(s);
      for (const l of s.lines) {
        // girmemis ihtiyat ates etmez; kamikaze kendi adiminda saldirir (SPEC-v21)
        if (!alive(l) || l.fire === 'sensor' || !l.power || !l.unit.joined || l.kamikaze) continue;
        if (strike && !working(l)) continue; // yarim ucak ucmaz: tabloda sifir gorunen ates etmez
        if (strike && (s.index === 0 ? l.unit.role : !defendsAir(l))) continue;
        if (!l.fireMod) { // cephanesi biten fuze, mermi ve ucak ates etmez
          if (!l.flak) l.dry = true; // ucak gemisinde cephanesizligi hava grubu satiri soyler (duzeltme M-7)
          continue;
        }
        const luck = 1 + (rng() * 2 - 1) * RANDOM_SPREAD;
        let picked = 0;
        let total = 0;
        gates.fill(-1); // gizliligi olmayan hedefte sonuc birlige bagli, satira degil
        for (const tgt of foe.lines) {
          // girmemis ihtiyat hedef olmaz. Uzaktan vurusta vuranin kamikaze muhimmatini yalniz hava savunmasi onler (kamikaze
          // adimi); normal catismada yerdeki muhimmat arac gibi hedeftir (duzeltme M-2)
          if (tgt.count <= 0 || !tgt.cat || !tgt.unit.joined || (strike && tgt.kamikaze)) continue;
          // Vuran yalniz hedefi ve onu karsilayan ucaklari vurur; savunma yalniz ucaga ates eder
          if (strike && ((tgt.unit.role && (tgt.cls !== 'air' || l.fire !== 'air' || !working(tgt))) || (s.index === 1 && tgt.cls !== 'air'))) continue;
          const pri = l.pri[tgt.cls];
          if (!(pri > 0)) continue;
          const uid = tgt.unit.uid;
          const v = views[l.unit.uid][uid];
          const slot = sead && l.fire === 'air' && isEmitter(tgt.cat) ? uid + units.length : uid;
          let gate = tgt.stealthy ? -1 : gates[slot];
          if (gate < 0) {
            gate = engage(l, tgt, v);
            if (!tgt.stealthy) gates[slot] = gate;
          }
          if (!gate) continue;
          // Oncelik karesi x sayi x agir hedef cekimi (SPEC-v5 6 D1): kare ikincil hedef kalabaligini sinirlar, cekim yuzunden
          // 10 tank 1000 piyadenin arasinda kaybolmaz
          let w = pri * pri * tgt.count;
          if (tgt.cls !== 'infantry') w *= l.heavyPull;
          if (l.fire === 'air' && tgt.cls !== 'air') w *= l.exposure.get(uid) || 0;
          // SPEC-v9 1.3: elektronik harp radar gibi aranir
          if (sead && l.fire === 'air' && isEmitter(tgt.cat)) w *= tgt.fire === 'sensor' || tgt.fire === 'jammer' ? SEAD_RADAR_WEIGHT : SEAD_WEIGHT;
          if (strike && s.index === 0 && l.fire === 'air' && tgt.cls === 'air') w *= ESCORT_AIR_FIRST;
          pickLine[picked] = tgt;
          pickGate[picked] = gate;
          pickWeight[picked] = w;
          picked += 1;
          total += w;
        }
        if (!picked) continue;
        l.fired = true;
        l.engaged = true;
        // SPEC-v21 2: hava grubu ates ettiyse gemi catismaya girmistir (tabloda, cephanede, deneyimde ve yanin kitlesinde)
        if (l.wing) {
          l.ship.fired = true;
          l.ship.engaged = true;
        }
        l.unit.roundUse = Math.max(l.unit.roundUse, AMMO_USE[l.fire] || 0);
        // c2: karargah carpani (SPEC-v8 2. asama); karargahsiz catismada tam 1, carpim degismez
        let volley = roundScale * l.count * l.power * moraleOf(l, round) * luck * l.fireMod * l.unit.c2;
        // Birlesik silahlar (SPEC-v8 8): denge 0 iken carpim hic yapilmaz
        if (combinedOn) {
          volley *= l.unit.armsMul;
          if (l.unit.armsMul > 1) l.unit.armsFired = Math.max(l.unit.armsFired || 1, l.unit.armsMul);
        }
        if (l.unit.c2State === 'lost') l.unit.c2LostFired = true;
        else if (l.unit.c2State === 'covered' && l.unit.c2By) for (const hq of l.unit.c2By) hq.boostedUnits.add(l.unit.uid);
        for (let i = 0; i < picked; i++) {
          const tgt = pickLine[i];
          const v = views[l.unit.uid][tgt.unit.uid];
          // balance.airDefense geminin ucaga atesini de olcekler (gemi 'indirect' atesli, 'aa' carpani ona islemez)
          const shipFlak = l.cls === 'sea' && l.fire !== 'aa' && tgt.cls === 'air' ? balance.airDefense : 1;
          let hit = (volley * l.pri[tgt.cls] * (pickWeight[i] / total) * pickGate[i] * resistance(l, tgt, v) * shipFlak) / tgt.hp;
          // Birlesik silahlar (SPEC-v8 8): piyadesi yaninda olan zirhliya gelen ATGM atesi azalir
          if (combinedOn && l.cat.key === 'atgm' && tgt.arms === 'armor' && tgt.unit.armsInf) {
            hit *= 1 - balance.combinedArms * COMBINED_ATGM_SHIELD;
            tgt.unit.armsShielded = true;
          }
          tgt.incoming += hit;
          tgt.steady += hit / luck;
          if (tgt.cls === 'air') l.airRound = round; // duzeltme M-9: bu adim ucaga ates etti
          // SPEC-v21 2: hava grubunun verdirdigi kaybin payi (kamikazedeki gibi, raporda "yaklaşık")
          if (l.wing && hit > 0) {
            if (!tgt.wingIn) tgt.wingIn = new Map();
            tgt.wingIn.set(l, (tgt.wingIn.get(l) || 0) + hit);
          }
          if (hit > 0) tgt.unit.underFire = true; // deneyim kurali (SPEC-v8 2): ikon ates aldi
          if (strikeUnit && tgt.unit === strikeUnit && hit > 0) l.hitTarget = true;
          const fx = fxOf(l, tgt);
          const shotKey = `${l.unit.uid}>${tgt.unit.uid}>${fx}`;
          const shot = roundShots.get(shotKey) || {
            from: l.unit.itemId, to: tgt.unit.itemId, fx, ...(tgt.cls === 'air' ? { air: true } : {}), ...(standoff && fx === 'strike' ? { far: standoffKm } : {}), value: 0,
          };
          shot.value += hit * tgt.hp;
          roundShots.set(shotKey, shot);
          tgt.engaged = true;
          if (hit > tgt.topHit) {
            tgt.topHit = hit;
            tgt.topSource = l;
          }
        }
      }
    }

    if (kamiAll.length) kamikazeStep(round, roundShots); // SPEC-v21 1

    // Cephane tuketimi: ates ettigi her tur, en cok tuketen satira gore. Bilincli sadelestirme (SPEC-v6 2): bu catismanin atesini
    // degistirmez, ates catisma basindaki cephaneyle olculur; harcanan ammoAfter olarak yazilir ve sonraki catismayi etkiler.
    // Yeni girdi verilmeyen catisma eski raporun aynisini vermeli, bu yuzden tur icinde cephane dusurulmez
    // SPEC-v8 8: ikmal birliginin kapsamindaki ikon daha az harcar; ikmal birligi yoksa bugunku carpim birebir
    for (const u of units) {
      const supplier = logAll.length && u.roundUse > 0 ? supplierOf(u) : null;
      if (supplier) {
        u.ammoUsed += u.roundUse * balance.ammoUse * supplySaving(supplier.capacity);
        supplier.servedUnits.add(u.uid);
      } else {
        u.ammoUsed += u.roundUse * balance.ammoUse;
      }
      u.roundUse = 0;
    }

    // Doyma: ayni kisiyi iki kez vurmak bir kayip eder, bu yuzden bir turda satirin tamami zor silinir
    const damage = (l) => (alive(l) && l.incoming ? l.count * (1 - Math.exp(-l.incoming / l.count)) : 0);
    // Yanin kirilma esigi atistan sonra, o tur catismaya giren satirlarla (SPEC-v8 2); cohesion 0 iken BREAK_LOSS
    if (!strike) for (const s of sides) s.breakAt = breakAtOf(s);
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
          for (const [k, amount] of l.kamiIn) k.kami.inflicted += (lost * amount) / l.incoming;
          l.kamiIn = null;
        }
        if (l.wingIn) {
          for (const [w, amount] of l.wingIn) w.wingHit += (lost * amount) / l.incoming;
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
      shownHits.push({ line: l, lost, top: h.top });
    }
    shownHits.sort((a, b) => b.lost * b.line.hp - a.lost * a.line.hp);
    entry.downs = [...new Set(shownHits.filter((h) => h.line.cls === 'air').map((h) => h.line.unit.itemId))]; // dusen ucagin ussu
    // SPEC-v21 2: hava grubu tabloda satir degildir; gunlukte kaybi "uçak düştü" diye ayri yazilir
    const events = shownHits.slice(0, MAX_ROUND_EVENTS).map((h) => (h.line.wing ? {
      tr: `${lineLabel(h.line)}: ${h.lost} uçak düştü (başlıca ${h.top.name})`,
      en: `${lineLabel(h.line, true)}: ${h.lost} aircraft lost (mainly ${nameOf(h.top, true)})`,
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

  // SPEC-v21: kamikaze sayilari beklenen degerdir (kesirli); raporda tam sayiya iner, dusen + karistirilan + isabet = gonderilen
  // (en buyuk kalan yontemi). Verdirilen kayip adimin atesindeki payindan gelir, yaklasiktir
  const kamiSplit = (k) => {
    const parts = [k.kami.downed, k.kami.jammed, k.kami.hit];
    const out = parts.map((v) => Math.floor(v + 1e-9));
    let rest = k.kami.sent - out.reduce((n, v) => n + v, 0);
    const order = parts.map((v, i) => [v - out[i], i]).sort((x, y) => y[0] - x[0] || x[1] - y[1]);
    for (const [, i] of order) {
      if (rest <= 0) break;
      out[i] += 1;
      rest -= 1;
    }
    return { sent: k.kami.sent, downed: out[0], jammed: out[1], hit: out[2], inflicted: Math.round(k.kami.inflicted) };
  };
  const kamiSent = kamiAll.filter((k) => k.kami.sent > 0);
  const kamiRows = kamiSent.map((k) => ({ itemId: k.unit.itemId, typeId: k.typeId, name: k.name, side: k.side.key, ...kamiSplit(k) }));
  // Uzaktan vurusta vuran satirlarin hepsi kamikaze ise saldirinin adi "Kamikaze saldırısı"
  const kamiOnly = strike && kamiAll.length > 0 && sides[0].lines.filter((l) => !l.unit.role && l.cat && l.fire !== 'sensor' && l.before > 0)
    .every((l) => l.kamikaze);
  // SPEC-v21 2: ucak gemisi hava grubu satirlari (yalniz ana birimlerin ucan ya da ates eden hava grubu; karsilayan gemininki
  // ozetin "Karşılamaya çıkan" cumlesinde). aircraft gemi basina ucak sayisi x gemi, lost dusen ucak (tam sayi), inflicted
  // verdirilen kaybin adimin atesindeki payi (yaklasik)
  // withShip: batan gemiyle birlikte giden ucak (dusurulen sayilmaz)
  const wingRows = wings.filter((w) => !w.unit.role && (w.fired || w.flownRounds > 0)).map((w) => ({
    itemId: w.unit.itemId, typeId: w.typeId, name: w.ship.name, side: w.side.key, aircraft: w.before, flown: w.flownRounds,
    lost: w.shownLost, ...(w.shownWithShip > 0 ? { withShip: w.shownWithShip } : {}), inflicted: Math.round(w.wingHit),
  }));
  // Uzaktan vurusta vuran satirlarin hepsi ucak gemisi hava grubu ise saldirinin adi "Uçak gemisi hava saldırısı". Duzeltme
  // U-3: hava grubu hic kalkmadiysa (cephanesiz) saldiri adi yazilmaz
  const carrierOnly = strike && wings.some((w) => w.side.index === 0 && (w.flownRounds > 0 || w.fired)) && sides[0].lines
    .filter((l) => !l.unit.role && l.cat && l.fire !== 'sensor' && l.fire !== 'carrier' && l.before > 0).every((l) => l.wing);

  // --- Etkenler ---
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
      const fired = (x, y) => firedPairs.has(`${x.uid}>${y.uid}`);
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
      const [coverLow, coverHigh] = (u.lines.some((l) => l.engaged && l.cls === 'infantry') && u.coverHit) || [0, 0];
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
      if (l.unit.role === 'screen' && l.fired && l.fire !== 'carrier') {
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
      if (l.cls === 'air' && l.sensorRounds > 0) {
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
  const shownUnit = (u) => !u.role || (u.role === 'screen' && u.lines.some((l) => l.fired || l.after < l.before));
  const mainUnit = (u) => !u.role;

  // Kayip turleri (SPEC-v8 2. asama): yalniz yeni girdili (sunucu) raporda. Esirleri alan faction kirilan yanin raporuna captor
  // olarak yazilir: karsi yanda catismaya giren can agirligi en buyuk faction (esitlikte kimligi kucuk olan). Motor yazar, cunku
  // can agirligini ve catismaya girmeyi yalniz o bilir
  for (const l of units.flatMap((u) => u.lines)) {
    const lost = realLost(l); // harcanan kamikaze kayip turu degildir (duzeltme M-2)
    l.casualty = extended && l.cat && lost > 0
      ? casualtiesOf(l.cat.key, lost, l.pursuit / Math.max(GONE, l.before - l.count), repairableOf(l.cat.key, lost))
      : null;
  }
  const captorOf = (s) => {
    if (!extended || strike || !s.broken) return null;
    if (!s.lines.some((l) => l.casualty && l.casualty.captured && l.cat.targetClass === 'infantry')) return null;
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
    const lostOf = (list) => list.reduce((n, l) => n + l.before - l.after, 0);
    const hit = lostOf(sides[1].lines.filter((l) => !l.unit.role));
    const downed = lostOf(sides[0].lines.filter((l) => !l.kamikaze)); // harcanan kamikaze dusen ucak degil (SPEC-v21)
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
      text = `${labels[0]}, ${verb.tr}: ${hit ? `hedefte ${hit} birlik kaybı` : 'hedefte kayıp olmadı'}.`;
      textEn = `${labels[0]} ${verb.en}: ${hit ? `${hit} units lost at the target` : 'no losses at the target'}.`;
    }
    if (downed) {
      const who = guns && fought ? ['Hava savunması ve önleme uçakları', 'Air defense and interceptors'] : fought ? ['Önleme uçakları', 'Interceptors'] : ['Hava savunması', 'Air defense'];
      text += ` ${who[0]} ${downed} uçak düşürdü.`;
      textEn += ` ${who[1]} shot down ${downed} aircraft.`;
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
      ...(!strike && balance.cohesion > 0 ? { breakPct: pct(s.breakAt) } : {}), // SPEC-v8 2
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
          const damaged = l.cat ? repairableOf(l.cat.key, l.before - l.after) : 0;
          return {
            typeId: l.typeId,
            name: l.name,
            category: l.cat ? l.cat.key : null,
            before: l.before,
            after: l.after,
            lost: l.before - l.after,
            ...(damaged ? { damaged } : {}),
            ...(spentOf(l) > 0 ? { spent: spentOf(l) } : {}), // SPEC-v21: harcanan muhimmat (yerde vurulan kayiptir, M-2)
            ...(l.casualty || {}), // SPEC-v8 2. asama: killed, wounded, captured
          };
        }),
      })),
    })),
    summary: { winner, text, textEn },
    notes: [...notes.list, ...v6notes.list], // SPEC-v6 notlari eski notlarin arkasinda, kendi sinirinda
    // SPEC-v21: kamikaze satirlari (gonderilen, dusurulen, karistirilan, isabet eden, verdirilen kayip). Yalniz Kriz Masasi
    ...(kamiRows.length ? { kamikaze: kamiRows } : {}),
    // SPEC-v21 2: ucak gemisi hava grubu satirlari (ucak, ucus adimi, dusen, verdirilen kayip). Yalniz Kriz Masasi
    ...(wingRows.length ? { carrier: wingRows } : {}),
    roundsLog,
    applied: false,
  };
  // SPEC-v8 2: sonuc kategorisi her raporda; eski raporda arayuz ayni fonksiyonla turetir
  report.summary.outcome = outcomeOf(report);
  return report;
}

