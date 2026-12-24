// Zorby Map: kurgusal Model BM kriz haritasi. Savas motorunun guc hesabi (shared/combat.js'ten tasindi, v19): tohumlu
// rastgelelik, kesif ve ates carpanlari, kosullar, satir, ikon cifti gorusu ve yan kurma. Zararsiz kod.
import { unitCategory, MIN_ROUNDS, MAX_ROUNDS, DEFAULT_ROUNDS } from './units.js';
import { standoffHit, normalizeBalance, haversineKm } from './strike.js';
import { crewOf } from './crew.js';
import {
  MAX_UNIT_COUNT, PARTIAL_LOS, CLOSED_FIRE_START, CLOSED_FIRE_MAX, CLOSED_FIRE_STEP, CLOSED_ASSAULT_STEP, FIRST_SHOT,
  FIRST_SHOT_ROUNDS, HEIGHT_MAX_BONUS, HEIGHT_FULL_M, SLOPE_FULL_DEG, COVER_MAX, COVER_RUGGED, COVER_URBAN,
  VEHICLE_ROUGH_MAX, VEHICLE_RUGGED, VEHICLE_URBAN, POSTURE_EXPOSURE, BREAK_LOSS, STEALTH_SAFE_GAP, DETECT_BASE,
  DETECT_PER_POINT, DETECT_MAX, UNOBSERVED_FIRE, SPOTTER_BONUS, EVADE_SPREAD, EVADE_MIN, SPEED_DODGE_FAR,
  SPEED_DODGE_NEAR, SPEED_FLEE, SPREAD, MIN_FACTOR, ARMOR_RESIDUAL, DEFAULT_SCORE, ARMOR_FALLBACK, HEAVY_TARGET_WEIGHT,
  HEAVY_FULL_PEN, PROFILES, MAX_NOTES, MAX_SENSOR_DETECTION, FORT_KINDS, AMMO_FULL, AMMO_LOW, AMMO_FLOOR_DIRECT,
  AMMO_USE, MAX_VETERANCY, VETERANCY_STEP, REPAIR_SHARE, armsClassOf, CAPTURE_SHARE, WOUNDED_SHARE,
  EQUIPMENT_CAPTURE_SHARE, TIMES, WEATHERS, NIGHT_EFFECTS, WEATHER_EFFECTS, clamp, MISSILE_SALVO, SIEGE_BREAK, BREAK_MIN,
} from './combat-tables.js';

// Sirali tohumlar mulberry32'ye dogrudan verilince ilk cikislar iliskili kaliyor: once murmur3 son karistirmasi
export function mixSeed(seed) {
  let h = seed >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

// mulberry32: kucuk, tohumlu, tarayicida ve sunucuda ayni diziyi verir
export function createRng(seed) {
  let s = mixSeed(seed);
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let v = s;
    v = Math.imul(v ^ (v >>> 15), v | 1);
    v ^= v + Math.imul(v ^ (v >>> 7), v | 61);
    return ((v ^ (v >>> 14)) >>> 0) / 4294967296;
  };
}

function hashString(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function seedOf(input) {
  const { seed } = input;
  if (Number.isFinite(seed)) return Math.trunc(seed) >>> 0;
  if (typeof seed === 'string' && seed) return hashString(seed);
  const ids = (input.sides || []).flatMap((s) => (s.units || []).map((u) => u.itemId));
  return hashString(ids.join('|')); // tohum verilmezse yine belirlenimci
}

// Gorulme sansi (0-1). gap = gizlilik - kesif
export function detectionChance(gap) {
  if (gap >= STEALTH_SAFE_GAP) return 0;
  return Math.min(DETECT_MAX, DETECT_BASE + (STEALTH_SAFE_GAP - gap) * DETECT_PER_POINT);
}

// Kapali goruste temasta ates payi. speed: taarruz edenin hiz carpani
export function closedFire(round, attacking, facingAttack, speed = 1) {
  let step = CLOSED_FIRE_STEP;
  if (attacking) step = CLOSED_ASSAULT_STEP * speed;
  else if (facingAttack) step = CLOSED_ASSAULT_STEP;
  const first = !attacking && facingAttack && round <= FIRST_SHOT_ROUNDS ? FIRST_SHOT : 1;
  return Math.min(CLOSED_FIRE_MAX, (CLOSED_FIRE_START + (round - 1) * step) * first);
}

// Gorus payi (1 acik, 0,5 kismi, 0 kapali) ve kapali goruste kalan ates: duz atisin carpani. Parcali dogrusal: ikon oynayinca sicramaz
export function sightFactor(sight, closed) {
  if (sight >= 0.5) return PARTIAL_LOS + (1 - PARTIAL_LOS) * (sight - 0.5) * 2;
  return closed + (PARTIAL_LOS - closed) * sight * 2;
}

// Dolayli ateste sensorun gozculuk carpani
export function spotterFactor(detection, radar = false) {
  if (detection <= 50) return UNOBSERVED_FIRE + ((1 - UNOBSERVED_FIRE) * detection) / 50;
  return radar ? 1 : 1 + (SPOTTER_BONUS * Math.min(50, detection - 50)) / 50;
}

// Duz atista yukseklik carpani. dElev: atis yapanin hedefe gore yuksekligi (m), slopeDeg: aradaki egim
export function heightFactor(dElev, slopeDeg = 0) {
  const strength = Math.min(1, Math.abs(dElev) / HEIGHT_FULL_M + Math.abs(slopeDeg) / SLOPE_FULL_DEG);
  return dElev >= 0 ? 1 + HEIGHT_MAX_BONUS * strength : 1 - HEIGHT_MAX_BONUS * strength;
}

// Piyadenin puruzlu ya da kentsel arazide kazandigi kayip azalmasi (0-COVER_MAX)
export function coverReduction(rugged, urban) {
  return Math.min(COVER_MAX, COVER_RUGGED * (rugged || 0) + (urban ? COVER_URBAN : 0));
}

export function vehicleRoughPenalty(rugged, urban) {
  return Math.min(VEHICLE_ROUGH_MAX, VEHICLE_RUGGED * (rugged || 0) + (urban ? VEHICLE_URBAN : 0));
}

// Saat ve hava: bilinmeyen deger varsayilana (gunduz, acik) doner
export function normalizeConditions(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  return { time: TIMES.includes(src.time) ? src.time : 'day', weather: WEATHERS.includes(src.weather) ? src.weather : 'clear' };
}

// Havanin carpanlari. Firtinanin etkisi denge ayarindaki storm ile olceklenir (gelistirme plani 16): 1 tablo degeri
// (bugunku, birebir ayni sayi), 0 etkisiz, 1,5 daha sert. Carpan 0-1 araliginda kalir
export function weatherEffects(weather, balance) {
  const w = WEATHER_EFFECTS[weather] || {};
  if (weather !== 'storm') return w;
  const s = normalizeBalance(balance).storm;
  if (s === 1) return w;
  const out = {};
  for (const [k, v] of Object.entries(w)) out[k] = clamp(1 - (1 - v) * s, 0, 1);
  return out;
}

// Kosullarin motordaki carpanlari. fire: ates bicimine gore ates carpani, visual: gozle kesfin kaybettigi puan, sight: gorus
// payi carpani, standoff: uzaktan atis isabet carpani, fly: kalkabilen ucak payi. Gunduz ve acik havada hepsi notr.
// balance verilmezse firtina tablo degerindedir
export function conditionEffects(raw, balance) {
  const c = normalizeConditions(raw);
  const night = c.time === 'night' ? NIGHT_EFFECTS : {};
  const w = weatherEffects(c.weather, balance);
  return {
    fire: { direct: night.direct ?? 1, indirect: w.indirect ?? 1, air: w.air ?? 1, aa: 1 },
    visual: (night.visual || 0) + (w.visual || 0),
    sight: w.sight ?? 1,
    standoff: night.standoff ?? 1,
    fly: w.fly ?? 1,
  };
}

// Cephanenin ates carpani. ammo 0-100 (yoksa 100); AMMO_LOW ve ustunde 1, altinda dogrusal duser. Radar cephane kullanmaz
export function ammoFactor(ammo, fire) {
  if (!AMMO_USE[fire]) return 1;
  const a = clamp(Number.isFinite(ammo) ? ammo : AMMO_FULL, 0, AMMO_FULL);
  if (a >= AMMO_LOW) return 1;
  const floor = fire === 'direct' ? AMMO_FLOOR_DIRECT : 0;
  return floor + ((1 - floor) * a) / AMMO_LOW;
}

// Tahkimatin gelen atesi kestigi pay (0 yok). balance verilmezse varsayilan oranlar
export function fortReduction(fort, balance) {
  if (!FORT_KINDS.includes(fort)) return 0;
  return normalizeBalance(balance)[fort];
}

export function veterancyFactor(veterancy) {
  return 1 + VETERANCY_STEP * veterancyOf(veterancy);
}

function veterancyOf(raw) {
  const n = typeof raw === 'number' ? Math.trunc(raw) : NaN;
  return Number.isFinite(n) ? clamp(n, 0, MAX_VETERANCY) : 0;
}

// Satirin kayip turleri (SPEC-v8 2. asama). lost tablo kaybi (tam sayi), pursuitShare takip kaybinin kesirli kayba orani (0-1),
// damaged onarilabilir kisim. Sifir olan alan yazilmaz; piyadede killed + wounded + captured = lost, digerinde captured <=
// lost - damaged. SPEC-v46 Y1: kalici arac kaybinin murettebati crew alaninda, ayni oranlarla. Rastgele sayi kullanmaz
export function peopleLost(n, share) {
  const captured = Math.min(n, Math.round(n * share * CAPTURE_SHARE));
  const wounded = Math.round((n - captured) * WOUNDED_SHARE);
  const killed = n - captured - wounded;
  return { ...(killed ? { killed } : {}), ...(wounded ? { wounded } : {}), ...(captured ? { captured } : {}) };
}
export function casualtiesOf(category, lost, pursuitShare, damaged = 0) {
  const cat = unitCategory(category);
  if (!cat || !(lost > 0)) return {};
  const share = clamp(Number(pursuitShare) || 0, 0, 1);
  if (cat.targetClass === 'infantry') return peopleLost(lost, share);
  const captured = Math.min(Math.max(0, lost - damaged), Math.round(lost * share * EQUIPMENT_CAPTURE_SHARE));
  const crew = Math.max(0, lost - damaged) * crewOf(cat.key);
  return { ...(captured > 0 ? { captured } : {}), ...(crew > 0 ? { crew: peopleLost(crew, share) } : {}) };
}

// Satirin kayiplarindan onarilabilir olanlar: yalniz arac, ucak, gemi
export function repairableOf(category, lost) {
  const cat = unitCategory(category);
  // SPEC-v21: kamikaze IHA bir muhimmattir; harcanan ya da yerde vurulan muhimmat onarilmaz
  if (!cat || cat.targetClass === 'infantry' || cat.fire === 'kamikaze' || !(lost > 0)) return 0;
  return Math.min(lost, Math.round(lost * REPAIR_SHARE));
}

// Delme: zirhi asan silah tam etkili, asamayan delme/zirh oraninin karesiyle duser. Delinse bile zirh bir kismini keser.
export function armorFactor(pen, armor) {
  const a = clamp(armor, 0, 100);
  const pass = pen >= a ? 1 : (pen / a) ** 2;
  return pass * (1 - (ARMOR_RESIDUAL * a) / 100);
}

export function buildLine(raw, unit, side, typesById) {
  const type = typesById.get(raw.typeId) || null;
  const cat = type ? unitCategory(type.category) : null;
  const n = Number(raw.count);
  const count = Number.isFinite(n) ? clamp(Math.floor(n), 0, MAX_UNIT_COUNT) : 0;
  const line = {
    typeId: raw.typeId, type, cat, unit, side, before: count, count, after: count,
    name: type ? type.name : String(raw.typeId), incoming: 0, steady: 0, topHit: 0, topSource: null, logged: 0, shown: 0,
    fired: false, engaged: false, blockedRange: false, seenRounds: 0, flownRounds: 0, sensed: false, pursuit: 0,
    sensorRounds: 0, exposure: new Map(), seenNet: false, seenBy: new Set(), skippedFar: false,
  };
  // SPEC-v22: ucak gemisi satirinin hava grubu (gemideki hava araclari). Yalniz girdide dizi varken; motor soyut hava grubu
  // yerine bunlari kendi turleriyle kaldirir (shared/combat.js)
  if (Array.isArray(raw.embarked)) line.embarkedRaw = raw.embarked;
  if (!cat) return line;
  const score = (k) => {
    const v = Number(type.scores && type.scores[k]);
    return Number.isFinite(v) ? clamp(v, 0, 100) : DEFAULT_SCORE;
  };
  const weight = (k) => cat.weights[k] || 1;
  const has = (k) => cat.attrs.includes(k);
  const up = (k) => (has(k) ? Math.max(MIN_FACTOR, 1 + ((score(k) - 50) / 50) * SPREAD[k] * weight(k)) : 1);
  const down = (k) => (has(k) ? Math.max(0.2, 1 - ((score(k) - 50) / 50) * SPREAD[k] * weight(k)) : 1);
  const profile = PROFILES[cat.key] || PROFILES.infantry;
  const mult = Number.isFinite(type.multiplier) ? clamp(type.multiplier, 0.1, 5) : 1;
  line.cls = cat.targetClass;
  line.fire = cat.fire;
  line.range = Number.isFinite(type.rangeKm) && type.rangeKm >= 0 ? type.rangeKm : cat.rangeKm;
  line.pri = { ...cat.targets };
  if (type.targets && typeof type.targets === 'object') {
    for (const k of Object.keys(cat.targets)) {
      const v = Number(type.targets[k]);
      if (Number.isFinite(v) && v >= 0) line.pri[k] = v;
    }
  }
  line.power = profile.power * up('damage') * up('accuracy') * up('rateOfFire') * mult;
  // SPEC-v21: kalite (power / kategori olcegi); kamikaze adimi hava savunmasinin onleme kapasitesini bununla olcer
  line.quality = up('damage') * up('accuracy') * up('rateOfFire') * mult;
  line.morale = up('morale');
  line.speed = up('speed');
  const edge = (k) => (has(k) ? ((score(k) - 50) / 50) * weight(k) : 0); // puanin 50'den sapmasi
  line.moraleEdge = has('morale') ? clamp(edge('morale'), -1, 1) : 0; // dayaniklilik katkisi (SPEC-v8 2)
  line.command = has('command') ? score('command') : 0; // karargahin komuta puani (SPEC-v8 2. asama)
  line.capacity = has('capacity') ? score('capacity') : 0; // ikmal birliginin kapasitesi (SPEC-v8 8)
  line.jamming = has('jamming') ? score('jamming') : 0; // elektronik harbin karistirma puani (SPEC-v9 1.3)
  line.cm = has('countermeasures') ? score('countermeasures') : 0; // karsi tedbir puani: kamikazenin karistirmaya direnci (SPEC-v21)
  line.arms = armsClassOf(cat); // birlesik silahlar sinifi (SPEC-v8 8)
  line.dodgeFar = Math.max(0.2, 1 - SPEED_DODGE_FAR * edge('speed'));
  line.dodgeNear = Math.max(0.2, 1 - SPEED_DODGE_NEAR * edge('speed'));
  line.flee = Math.max(0.2, 1 - SPEED_FLEE * edge('speed'));
  line.hp = profile.hp * up('health');
  line.pen = has('damage') ? profile.pen * (0.7 + (0.6 * score('damage')) / 100) : 0;
  line.standoffHit = standoffHit(has('accuracy') ? score('accuracy') : DEFAULT_SCORE);
  line.heavyPull = 1 + (HEAVY_TARGET_WEIGHT - 1) * Math.min(1, (line.pen / HEAVY_FULL_PEN) ** 2);
  line.armor = has('armor') ? score('armor') : ARMOR_FALLBACK[line.cls];
  line.toughness = down('defense') * down('concealment');
  line.stealth = has('stealth') ? score('stealth') : 0;
  line.detection = has('detection') ? score('detection') : 0;
  // Radarin ates gucu yok: carpani kesfe biner, savas degerinde gorunen sayi motorda da is gorur
  if (line.fire === 'sensor') line.detection = Math.min(MAX_SENSOR_DETECTION, line.detection * mult);
  line.stealthy = has('stealth');
  // SPEC-v40 3: roket ve fuze atisi (0: onlenmez), catisma boyunca atilan ve onlenen (shared/combat-missiles.js)
  line.missile = MISSILE_SALVO[cat.key] || 0;
  line.missileOut = 0;
  line.missileDown = 0;
  line.missileMet = false;
  // Onleyen satirin son onleme adimi ve dolulugu. Alanlar bastan vardir: catisma ortasinda eklenen alan ates dongusunu yavaslatir
  line.missileRound = 0;
  line.missileLoad = 0;
  // Hava araci manevra ve karsi tedbirle, gemi karsi tedbirle fuzeden kacar; karadan gelen top mermisine tedbir islemez
  line.evade = Math.max(EVADE_MIN, 1 - EVADE_SPREAD * (edge('maneuver') + edge('countermeasures')));
  return line;
}

export function sensorRole(line) {
  if (!line.cat) return null;
  if (line.fire === 'sensor' || line.cat.key === 'sam') return 'network';
  if (line.cat.key === 'manpads' || line.cat.key === 'aa_gun') return 'visual';
  if (line.detection > 0) return 'network'; // gemi ve IHA kendi sensoruyle
  if (line.fire === 'air' && line.pri.air >= 0.5) return 'pilot';
  return null;
}

// Ters siradaki kaydi cevirir: terrain anahtari hangi yonde verilmis olursa olsun motor ayni sonucu alir
function flipPair(rec) {
  return {
    ...rec,
    elevA: rec.elevB, elevB: rec.elevA, slopeDeg: -(rec.slopeDeg || 0),
    ruggedA: rec.ruggedB, ruggedB: rec.ruggedA, urbanA: rec.urbanB, urbanB: rec.urbanA, waterA: rec.waterB, waterB: rec.waterA,
  };
}

function readPair(terrain, a, b) {
  if (!terrain) return null;
  const forward = terrain[`${a.itemId}|${b.itemId}`];
  if (forward) return forward;
  const back = terrain[`${b.itemId}|${a.itemId}`];
  return back ? flipPair(back) : null;
}

function distanceOf(a, b) {
  if (a === b) return 0;
  const ok = Number.isFinite(a.lat) && Number.isFinite(a.lng) && Number.isFinite(b.lat) && Number.isFinite(b.lng);
  return ok ? haversineKm(a, b) : Infinity;
}

// Atis yapan birligin gozunden arazi. Veri yoksa duz arazi: gorus acik, yukseklik farki yok.
// sightMul: sis gorus payini daraltir (SPEC-v6 2); acik gorus kismiye duser, kapali gorus yeni dogmaz
export function pairView(a, b, terrain, sightMul = 1) {
  const rec = readPair(terrain, a, b);
  const usable = !!rec && rec.available !== false;
  // Kullanilamaz kayittaki mesafeye guvenilmez: gecersiz nokta 0 km sayilmasin, konumu kendimiz olcelim.
  // Analiz S-8: arazi kaydi mesafeyi 2 haneye yuvarlar (15,004 km -> 15). Kayit konumun yuvarlanmis halinden ibaretse
  // (server/terrain.js'in yazdigi deger) kesin mesafe kullanilir; yoksa ayni ikonlar ag varken temasta, ag yokken temas
  // disi kalirdi. Kayit konumdan bilerek farkliysa (konumsuz ya da elle verilmis girdi) kayittaki mesafe gecerlidir
  const own = distanceOf(a, b);
  const stated = usable && Number.isFinite(rec.distanceKm);
  const dist = stated && !(Number.isFinite(own) && Math.round(own * 100) / 100 === rec.distanceKm) ? rec.distanceKm : own;
  const elev = usable && Number.isFinite(rec.elevA) && Number.isFinite(rec.elevB);
  const clear = !usable || rec.losClear !== false;
  const flatSight = clear ? 1 : rec.losPartial ? 0.5 : 0;
  const sight = (usable && Number.isFinite(rec.losShare) ? clamp(rec.losShare, 0, 1) : flatSight) * sightMul; // terrain 25 hattan yumusatir
  let los = clear ? 'open' : rec.losPartial ? 'partial' : 'closed';
  if (sightMul < 1 && los === 'open' && sight < 1) los = 'partial';
  return {
    available: usable,
    dist,
    los,
    sight,
    dElev: elev ? rec.elevA - rec.elevB : 0,
    slope: usable && Number.isFinite(rec.slopeDeg) ? Math.abs(rec.slopeDeg) : 0,
    ruggedS: usable ? rec.ruggedA || 0 : 0,
    ruggedT: usable ? rec.ruggedB || 0 : 0,
    urbanS: !!(rec && rec.urbanA),
    urbanT: !!(rec && rec.urbanB),
    waterS: usable && !!rec.waterA,
    waterT: usable && !!rec.waterB,
    // SPEC-v12 3.3: merkez hattaki en uzun kesintisiz su (server/terrain.js yazar); kaydi tasimayan girdide null
    waterKm: usable && Number.isFinite(rec.waterKm) ? rec.waterKm : null,
  };
}

// SPEC-v12 3.3 deniz kurali (denge seaBlocks 1 iken): aralarinda bundan uzun kesintisiz su olan iki kara ikonu birbirine
// dogrudan ates edemez. shared/advance.js ADVANCE_WATER_KM ile ayni esik (ilerleme de bundan uzun suyu gecmez)
export const SEA_BLOCK_KM = 2;

export function createNotes(max = MAX_NOTES) {
  const seen = new Set();
  const list = [];
  return {
    add(key, tr, en, extra = null) {
      if (seen.has(key) || list.length >= max) return;
      seen.add(key);
      list.push(extra ? { tr, en, ...extra } : { tr, en });
    },
    list,
  };
}

export const roundsEn = (n) => (n === 1 ? '1 step' : `${n} steps`);

export function sideLabel(side, factionNames) {
  const main = side.units.filter((u) => !u.role); // uzaktan vurusta destek birlikleri yanin adini degistirmez
  const names = [...new Set(main.map((u) => factionNames.get(u.factionId) || u.factionName).filter(Boolean))];
  if (names.length) return names.join(', ');
  const titles = main.map((u) => u.title).filter(Boolean);
  return titles.length ? titles.join(', ') : side.key;
}

// Satirlarin can agirligi: kirilma ve kazanan bunun kaybiyla olculur, 1 tankin kaybi 14 piyadeye yakin sayilir. Yalniz catismaya
// giren satir (ates eden ya da ates alan) sayilir: uzaktaki yedek kirilmayi engellemez, sonucu da berabere yapmaz
export function engagedMass(side, countOf) {
  // SPEC-v21: firlatilan kamikaze muhimmati (l.kamikaze) kayip sayilmaz: harcanmasi yani kirmaz, oranina girmez. Ucak
  // gemisinin hava grubu (l.wing) da girmez: kaybi soyuttur, yanin kitlesini gemi satiri tasir
  return side.lines.reduce((s, l) => s + (l.engaged && !l.unit.role && !l.kamikaze && !l.wing ? countOf(l) * l.hp : 0), 0);
}

export function sideLoss(side, countOf) {
  const start = engagedMass(side, (l) => l.before);
  return start ? 1 - engagedMass(side, countOf) / start : 0;
}

// SPEC-v44 1.5: kusatilmis birligin yani daha erken kirilir (catismaya giren satirlarin can agirligiyla). Eriyen birlik yoksa esik aynen doner
export function siegeBreak(side, breakAt) {
  if (!side.units.some((u) => u.morale < 1)) return breakAt;
  const all = engagedMass(side, (l) => l.before);
  const tired = engagedMass(side, (l) => l.before * (1 - l.unit.morale));
  return all > 0 && tired > 0 ? Math.max(BREAK_MIN, breakAt - (SIEGE_BREAK * tired) / all) : breakAt;
}

export function buildSide(raw, index, typesById, strike = false) {
  const side = {
    key: (raw && raw.key) || (index === 0 ? 'A' : 'B'),
    posture: raw && POSTURE_EXPOSURE[raw.posture] ? raw.posture : 'defend',
    units: [],
    lines: [],
    index,
    broken: false,
    brokenRound: 0,
    lossFrac: 0,
    breakAt: BREAK_LOSS, // yanin kirilma esigi; denge cohesion 0 iken hep BREAK_LOSS (SPEC-v8 2)
    sensors: [],
    postureHit: false,
  };
  for (const u of (raw && raw.units) || []) {
    const unit = {
      itemId: u.itemId, title: u.title || u.itemId, factionId: u.factionId ?? null, factionName: u.factionName || null,
      lat: Number(u.lat), lng: Number(u.lng), side, lines: [], uid: 0, role: u.role || null,
      // SPEC-v6: yoksa tahkimat yok, cephane tam, ikmal acik, acemi
      fort: FORT_KINDS.includes(u.fort) ? u.fort : '',
      ammo: typeof u.ammo === 'number' && Number.isFinite(u.ammo) ? clamp(u.ammo, 0, AMMO_FULL) : AMMO_FULL,
      cutOff: u.cutOff === true,
      shaken: u.shaken === true, // SPEC-v8 2: son catismada yani kirildi
      landing: !strike && u.landing && typeof u.landing === 'object' ? u.landing : null, // SPEC-v44 1.4: denizden cikan birlik { foe, own }
      landNow: null, // bu adimdaki carpanlari (shared/landing.js landingFactors)
      morale: typeof u.morale === 'number' ? clamp(u.morale, 0, 100) / 100 : 1, // SPEC-v44 1.5: kusatmada eriyen moral
      // SPEC-v8 2. asama: ihtiyat ikonu joined turunda girer (0 = henuz girmedi). Uzaktan vurusta ihtiyat yok
      reserve: !strike && u.reserve === true,
      joined: !strike && u.reserve === true ? 0 : 1,
      // Karargah kapsami: c2 ates carpani, c2State '' | 'covered' | 'lost', hadHq bu catismada kapsama girdi mi
      c2: 1, c2State: '', hadHq: false, c2LostFired: false,
      veterancy: veterancyOf(u.veterancy),
      fortCut: 0, fortHit: false, coverLow: Infinity, coverHigh: 0, roundUse: 0, ammoUsed: 0, underFire: false,
      stepUse: 0, ammoSpent: 0, tiredAt: 0, // SPEC-v46 O9: catisma icinde adimin ve o ana dek harcanan cephane, atesin azalmaya basladigi adim
    };
    unit.lines = (u.lines || []).map((l) => buildLine(l, unit, side, typesById));
    side.units.push(unit);
    side.lines.push(...unit.lines);
  }
  return side;
}

export function posturePhrase(posture) {
  // Arayuz etiketi "Mevzide" (units.js POSTURES): ikondaki kalici Tahkimat notuyla karismasin
  if (posture === 'dug_in') return { tr: 'mevzide', en: 'dug in' };
  if (posture === 'attack') return { tr: 'taarruzda', en: 'attacking' };
  return { tr: 'savunmada', en: 'defending' };
}

// Bos deger varsayilana, 0 ve alti en aza iner
export function roundsOf(raw) {
  const n = raw === null || raw === undefined ? NaN : Math.trunc(Number(raw));
  return Number.isFinite(n) ? clamp(n, MIN_ROUNDS, MAX_ROUNDS) : DEFAULT_ROUNDS;
}
