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

export { DEFAULT_BALANCE, BALANCE_LIMITS, normalizeBalance, haversineKm } from './strike.js';
// Tur sinirlari units.js'te tek yerde (istemci ve sunucu da oradan okur); motorun eski disa aktarimi korunur
export { MIN_ROUNDS, MAX_ROUNDS, DEFAULT_ROUNDS };

// --- Akis ---
export const MAX_UNIT_COUNT = 10000000; // sema siniri; motoru dogrudan cagirana da gecerli
// Esit kuvvetli iki piyade grubu turda yuzde 9 kayip verir: 6 turda yaklasik yuzde 40, yani varsayilan tur sayisi tek basina
// kirilma esigine (yuzde 60) ulastirmaz, sonucu kuvvet farki ve arazi belirler
export const ROUND_SCALE = 0.09;
// SPEC: rastgele(+-%15), her satira her tur ayri
export const RANDOM_SPREAD = 0.15;

// --- Menzil ve temas ---
// SPEC: bu mesafede duz atisli birlikler temasta sayilir, kendi menzilleri kisa olsa da catisir. Uzaktan vurus planinin gozcu
// mesafesiyle ayni sabittir (strike.js OBSERVER_KM)
export const CONTACT_KM = OBSERVER_KM;
// Temasta ama nominal menzilin disinda: birlik mevzi degistirerek ates eder, verimi dusuk. Yarisindan biraz fazlasi, cunku
// ikon bir noktadir, birligin on hatti ikon merkezinden ilerdedir
export const CONTACT_OUT_OF_RANGE = 0.6;

// --- Arazi ---
// SPEC-v5 6: kismi gorus atesi yuzde 20 azaltir. Ovada ceza dogmasin diye veri gurultusu terrain.js'te elenir
export const PARTIAL_LOS = 0.8;
// SPEC-v5 6: ikon nokta degil birliktir. Temas mesafesinde gorus kapaliysa birlikler manevra edip birbirini bulur: ates 1. turda
// dusuk baslar, turlar gectikce artar. Yerinde duran iki yan yavas, taarruz eden hizina gore daha cabuk yaklasir. Taarruzu
// bekleyen yanin ilk iki turda ilk atis ustunlugu vardir. Temas disinda kapali gorus ates vermez.
export const CLOSED_FIRE_START = 0.25;
export const CLOSED_FIRE_MAX = 0.6;
export const CLOSED_FIRE_STEP = 0.05;
export const CLOSED_ASSAULT_STEP = 0.09;
export const FIRST_SHOT = 1.4;
export const FIRST_SHOT_ROUNDS = 2;
// SPEC: yuksek taraf en fazla +%25. 500 m fark ya da 10 derece egim tek basina bu tavana ulastirir: tepe ile ova arasi ayrimi
// bu olcekte hissedilir, 20-30 m'lik dalgalanma yuzde 1-2 kalir
export const HEIGHT_MAX_BONUS = 0.25;
export const HEIGHT_FULL_M = 500;
export const SLOPE_FULL_DEG = 10;
// SPEC: defansta siper en fazla -%35. Tam puruzlu arazi ya da buyuk sehir tek basina tavana yaklasir, ikisi birlikte asamaz
export const COVER_MAX = 0.35;
export const COVER_RUGGED = 0.3;
export const COVER_URBAN = 0.25;
// Ayni arazi zirhli aracin ates verimini dusurur (dar sokak, kisa gorus). Tavan siperden dusuk: arac yine de ise yarar
export const VEHICLE_ROUGH_MAX = 0.3;
export const VEHICLE_RUGGED = 0.25;
export const VEHICLE_URBAN = 0.2;

// --- Durus ---
// SPEC: tahkimli > savunma > taarruz. Taarruz eden acikta oldugu icin biraz daha fazla kayip alir
export const POSTURE_EXPOSURE = { attack: 1.1, defend: 0.85, dug_in: 0.7 };
// Taarruz atilimi 1. turda en fazla yuzde 15, sonra 3 turda sonuyor; hiz puani katkiyi olcekler
export const ATTACK_SHOCK = 0.15;
export const ATTACK_SHOCK_ROUNDS = 3;

// --- Moral ---
export const BREAK_LOSS = 0.6; // SPEC: yuzde 60 ustu kayipta kirilir
// SPEC-v5 6: kirilan yan ayni turda, esige vardigi anda cekilir; o turun kalani oynanmaz. Boylece kirilmayi geciktirmek fazladan
// tur kaybi yedirmez (testere yok). Cekilirken kalanin ugradigi kayip, dusmanin o anki baski gucuyle ve hizla olculur.
export const PURSUIT_RATE = 0.5;
export const LOSS_MORALE_DROP = 0.5; // kayip orani kadar moral erir; yuzde 60 kayipta etki 0,7'ye iner

// --- Kesif ---
// SPEC: fark = gizlilik - kesif. 15 ve ustu gorulmez; 0-15 arasi %15 + (15 - fark) x %2; 0 alti artar, en fazla %95
export const STEALTH_SAFE_GAP = 15;
export const DETECT_BASE = 0.15;
export const DETECT_PER_POINT = 0.02;
export const DETECT_MAX = 0.95;
export const VISUAL_STEALTH = 0.5; // SPEC: MANPADS ve ucaksavar gozle gorur, gizlilik yarim etkili
export const PILOT_DETECTION = 40; // savas ucaginin kesif puani yok; pilot kendi gozuyle gorur, zayif bir sensor sayilir
// SPEC-v5 6: sensoru olmayan yan da saldiran ucagi gozle gorur (taban kesif 20) ve hafif silahla ates acar
export const EYE_DETECTION = 20;
export const SURPRISE_BONUS = 1.25; // gorulmeden vuran ucak: hedef hazirliksiz yakalanir
export const UNOBSERVED_FIRE = 0.35; // gozcusuz dolayli ates haritadan atistir, ucte biri kadar isabet eder
// Sensorle gozcu kademeli: kesif 0'da gozcusuz atisla ayni, 50'de tam, 100'de bu kadar ustu. Radar ustunu RADAR_BONUS ile verir
export const SPOTTER_BONUS = 0.2;
export const RADAR_BONUS = 0.3; // kesif 100 radar kapsamindaki dost dolayli ve hava savunma atesine +%30
// Manevra ve karsi tedbir yuzde 30'ar oynatir; ikisi 100 olsa bile bir miktar fuze isabet eder
export const EVADE_SPREAD = 0.3;
export const EVADE_MIN = 0.15;
// Ucak yakin hedefi tercih eder: agirlik en yakin hedeften her bu kadar km'de e kat azalir, AIR_MIN_WEIGHT altina dusen birlige
// hic gidilmez. Menzili uzatmak uzaktaki hava savunmasinin icine ucurmaz (SPEC-v5 6)
export const AIR_FALLOFF_KM = 30;
export const AIR_MIN_WEIGHT = 0.1;
// Hiz savunmada da isler: yer degistiren birlik dolayli ve hava savunma atesinden fazla, duz atistan az kacar, cekilirken az kayip verir
export const SPEED_DODGE_FAR = 0.3;
export const SPEED_DODGE_NEAR = 0.08;
export const SPEED_FLEE = 0.5;

// --- Puan etkisi ---
// Her puan 50'de notr (carpan 1) ve kategori agirligiyla (units.js weights) olceklenir. Hasar tum aralikta etkili; isabet ve
// atis hizi ikincil; moral ve gizlenme kucuk farklar yaratir. Boylece 100 puanlik birlik ayni sayidaki 50 puanliyi ezer ama
// sayi ustunlugunu tek basina silemez.
const SPREAD = {
  damage: 1, accuracy: 0.6, rateOfFire: 0.5, morale: 0.4, speed: 0.5, health: 0.8, defense: 0.3, concealment: 0.2,
};
const MIN_FACTOR = 0.05;
export const ARMOR_RESIDUAL = 0.3; // delinse bile zirh 100 gelen etkinin yuzde 30'unu keser
const DEFAULT_SCORE = 50;
// Zirh puani sorulmayan kategoriler: piyade zirhsiz, cekili top ve radar araci ince sacli, ucak ve gemi kendi sinifinda
const ARMOR_FALLBACK = { infantry: 0, vehicle: 15, air: 5, sea: 30 };
// Hedef seciminde arac, ucak ya da geminin kac piyade sayildigi (tank ates gucu olcegi). Hedefin sinifina baglidir, puanina degil:
// zirh artisi ates cekmez ya da itmez, piyade icinde ATGM ve MANPADS ekipleri tufekcilerden once eritilmez. Agir silah bu kadar
// ceker; delme gucu HEAVY_FULL_PEN altindaki silahta karesiyle duser, tufek ve MG delemedigi tanka mermi harcamaz
const HEAVY_TARGET_WEIGHT = 12;
const HEAVY_FULL_PEN = 50;

// Kategori olcekleri: power tek elemanin ates gucu (1 piyade = 1), hp dayanikliligi (1 piyade = 1), pen delme gucu (0-100).
// Oran mantigi: tank 12 piyadeye esit ates eder, 14 piyadelik darbe alir; obus ve fuze gemisi kitle atesi yapar; ATGM elemani
// tank kadar vurur ama piyade kadar kirilgandir; MG ve tufek zirh delmez (pen 12 ve alti, zirh 40 ustunde etkisi yuzde 10 alti).
const PROFILES = {
  infantry: { power: 1, hp: 1, pen: 6 },
  militia: { power: 1, hp: 1, pen: 5 },
  special_forces: { power: 1.5, hp: 1.2, pen: 12 },
  machine_gun: { power: 3, hp: 1.5, pen: 12 },
  atgm: { power: 14, hp: 1.5, pen: 100 },
  tank: { power: 12, hp: 14, pen: 85 },
  ifv: { power: 6, hp: 7, pen: 35 },
  artillery: { power: 25, hp: 5, pen: 40 },
  mortar: { power: 10, hp: 2, pen: 25 },
  rocket_artillery: { power: 35, hp: 5, pen: 40 },
  manpads: { power: 10, hp: 1.5, pen: 60 },
  aa_gun: { power: 8, hp: 6, pen: 30 },
  sam: { power: 30, hp: 8, pen: 90 },
  radar: { power: 0, hp: 5, pen: 0 },
  fighter: { power: 30, hp: 10, pen: 80 },
  bomber: { power: 70, hp: 15, pen: 90 },
  helicopter: { power: 20, hp: 8, pen: 80 },
  drone: { power: 10, hp: 3, pen: 70 },
  warship: { power: 40, hp: 60, pen: 70 },
  missile_ship: { power: 60, hp: 45, pen: 90 },
  submarine: { power: 50, hp: 50, pen: 100 },
};

// Rapor buyuklugu sinirli kalsin: oturum dosyasinda 50 rapor durur
const MAX_ROUND_EVENTS = 30;
const MAX_NOTES = 40;
// SPEC-v6 notlari (kosul, tahkimat, ikmal, deneyim, cephane) ayri listede ve kendi sinirinda: eski notlarin 40 sinirini
// doldurup onlari dusurmesinler. Raporda eski notlarin arkasina eklenir.
const MAX_V6_NOTES = 40;
const MAX_NAMES_IN_NOTE = 6; // toplu cephane notunda adi yazilan en cok ikon ya da satir
// Animasyon kaydi boyu sinirli: rapor oturum dosyasinda durur
const MAX_REPLAY_SHOTS = 150;
// Atis gucu duzeyleri (piyade esdegeri kayip). Mutlak olcek: turun en guclu atisina gore olcmek gizli catismanin buyuklugunu ele verir
const REPLAY_POWER_STEPS = [1, 5, 20, 80];
// Beraberlik payi: iki tarafin kayip orani bu kadar yakinsa ustunluk yok sayilir
const DRAW_MARGIN = 0.05;
const GONE = 1e-6; // kesirli sayi bunun altinda satir bitmis sayilir
const AIR_EDGE = 1.5; // hava ustunlugu icin kalan savas gucu orani
// Onleme baskisi: karsilanan ucak bombalarini erken birakir. Baski onleme gucunun ucustaki guce oranidir; eskort iki kat sayilir.
// Cok sayida onleme ucagi eskortsuz ucusa karsi yere etkiyi en cok bu kadar dusurur
const INTERCEPT_PRESSURE = 0.5;
const ESCORT_WEIGHT = 2;
const ESCORT_AIR_FIRST = 3; // eskort savas ucagi onleme ucaklarina oncelik verir
const SENSOR_MIN_COUNT = 0.5; // yarim sensor gormez: kesirli sayi radar ve gozcuyu ayakta tutmasin
export const MAX_SENSOR_DETECTION = 200; // radar carpani kesfi bu kadar yukseltebilir (intel.js taramasi da bunu kullanir)
const NAKED_EYE = 'eye'; // seenBy icinde sensorsuz gozle gorme

// --- SPEC-v6: tahkimat, cephane, ikmal, deneyim, kosullar, onarim ---
// Bu girdiler verilmezse butun carpanlar tam 1'dir: eski raporun her alani ayni kalir, yalniz ek alanlar (ammoAfter,
// veteranGain, damaged) yazilir. Tahkimat orani balance.trench / balance.network'ten gelir (varsayilan yuzde 25 ve 40).
export const FORT_KINDS = ['trench', 'network'];
export const AMMO_FULL = 100;
export const AMMO_LOW = 30; // bunun altinda ates dogrusal duser
export const AMMO_FLOOR_DIRECT = 0.25; // cephanesi biten piyade ve tank yine de elindekiyle ates eder; fuze ve mermi kullanan etmez
// Ates ettigi her turda ikonun cephanesinden duser (en cok tuketen satira gore, balance.ammoUse ile carpilir)
export const AMMO_USE = Object.freeze({ direct: 6, indirect: 12, aa: 15, air: 25 });
export const CUT_OFF_FIRE = 0.85; // ikmal hatti kesik: ates gucu ve moral. Bu motorda moral yalniz atesi olcekler, carpan bir kez uygulanir
// Deneyim kademeleri ve adlari tek yerde (schema.js); motor rapor notu icin { tr, en } bicimine cevirir
export const MAX_VETERANCY = VETERANCY_MAX;
export const VETERANCY_STEP = 0.1;
export const VETERANCY_LEVELS = Object.freeze(LEVEL_LABELS.map((x) => ({ tr: x.label, en: x.labelEn })));
export const REPAIR_SHARE = 0.4; // arac, ucak ve gemi kaybinin onarilabilir payi; piyade onarilmaz
export const TIMES = ['day', 'night'];
export const WEATHERS = ['clear', 'rain', 'fog', 'storm'];
// Gece: duz atis azalir, gozle kesif (MANPADS, ucaksavar, goz, pilot) gizlilige karsi puan kaybeder, uzaktan atis daha az isabet eder
const NIGHT_EFFECTS = { direct: 0.75, visual: 15, standoff: 0.9 };
// sight: gorus payi carpani, fly: kalkabilen ucak payi
const WEATHER_EFFECTS = {
  clear: {},
  rain: { indirect: 0.9, air: 0.85 },
  fog: { sight: 0.6, visual: 25, air: 0.8 },
  storm: { air: 0.5, fly: 0.5, indirect: 0.85 },
};

// Sirali tohumlar mulberry32'ye dogrudan verilince ilk cikislar iliskili kaliyor: once murmur3 son karistirmasi
export function mixSeed(seed) {
  let h = seed >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

// mulberry32: kucuk, tohumlu, tarayicida ve sunucuda ayni diziyi verir
function createRng(seed) {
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

function seedOf(input) {
  const { seed } = input;
  if (Number.isFinite(seed)) return Math.trunc(seed) >>> 0;
  if (typeof seed === 'string' && seed) return hashString(seed);
  const ids = (input.sides || []).flatMap((s) => (s.units || []).map((u) => u.itemId));
  return hashString(ids.join('|')); // tohum verilmezse yine belirlenimci
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const pct = (v) => Math.round(v * 100);
const decimalTr = (v) => String(v).replace('.', ',');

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

function vehicleRoughPenalty(rugged, urban) {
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

// Satirin kayiplarindan onarilabilir olanlar: yalniz arac, ucak, gemi
export function repairableOf(category, lost) {
  const cat = unitCategory(category);
  if (!cat || cat.targetClass === 'infantry' || !(lost > 0)) return 0;
  return Math.min(lost, Math.round(lost * REPAIR_SHARE));
}

// Delme: zirhi asan silah tam etkili, asamayan delme/zirh oraninin karesiyle duser. Delinse bile zirh bir kismini keser.
export function armorFactor(pen, armor) {
  const a = clamp(armor, 0, 100);
  const pass = pen >= a ? 1 : (pen / a) ** 2;
  return pass * (1 - (ARMOR_RESIDUAL * a) / 100);
}

function buildLine(raw, unit, side, typesById) {
  const type = typesById.get(raw.typeId) || null;
  const cat = type ? unitCategory(type.category) : null;
  const n = Number(raw.count);
  const count = Number.isFinite(n) ? clamp(Math.floor(n), 0, MAX_UNIT_COUNT) : 0;
  const line = {
    typeId: raw.typeId, type, cat, unit, side, before: count, count, after: count,
    name: type ? type.name : String(raw.typeId), incoming: 0, steady: 0, topHit: 0, topSource: null, logged: 0, shown: 0,
    fired: false, engaged: false, blockedRange: false, seenRounds: 0, flownRounds: 0, sensed: false,
    sensorRounds: 0, exposure: new Map(), seenNet: false, seenBy: new Set(), skippedFar: false,
  };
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
  line.morale = up('morale');
  line.speed = up('speed');
  const edge = (k) => (has(k) ? ((score(k) - 50) / 50) * weight(k) : 0); // puanin 50'den sapmasi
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
  // Hava araci manevra ve karsi tedbirle, gemi karsi tedbirle fuzeden kacar; karadan gelen top mermisine tedbir islemez
  line.evade = Math.max(EVADE_MIN, 1 - EVADE_SPREAD * (edge('maneuver') + edge('countermeasures')));
  return line;
}

function sensorRole(line) {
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
function pairView(a, b, terrain, sightMul = 1) {
  const rec = readPair(terrain, a, b);
  const usable = !!rec && rec.available !== false;
  // Kullanilamaz kayittaki mesafeye guvenilmez: gecersiz nokta 0 km sayilmasin, konumu kendimiz olcelim
  const dist = usable && Number.isFinite(rec.distanceKm) ? rec.distanceKm : distanceOf(a, b);
  const elev = usable && Number.isFinite(rec.elevA) && Number.isFinite(rec.elevB);
  const clear = !usable || rec.losClear !== false;
  const stated = clear ? 1 : rec.losPartial ? 0.5 : 0;
  const sight = (usable && Number.isFinite(rec.losShare) ? clamp(rec.losShare, 0, 1) : stated) * sightMul; // terrain 25 hattan yumusatir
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
  };
}

function createNotes(max = MAX_NOTES) {
  const seen = new Set();
  const list = [];
  return {
    add(key, tr, en) {
      if (seen.has(key) || list.length >= max) return;
      seen.add(key);
      list.push({ tr, en });
    },
    list,
  };
}

const roundsEn = (n) => (n === 1 ? '1 round' : `${n} rounds`);

function sideLabel(side, factionNames) {
  const main = side.units.filter((u) => !u.role); // uzaktan vurusta destek birlikleri yanin adini degistirmez
  const names = [...new Set(main.map((u) => factionNames.get(u.factionId) || u.factionName).filter(Boolean))];
  if (names.length) return names.join(', ');
  const titles = main.map((u) => u.title).filter(Boolean);
  return titles.length ? titles.join(', ') : side.key;
}

// Satirlarin can agirligi: kirilma ve kazanan bunun kaybiyla olculur, 1 tankin kaybi 14 piyadeye yakin sayilir. Yalniz catismaya
// giren satir (ates eden ya da ates alan) sayilir: uzaktaki yedek kirilmayi engellemez, sonucu da berabere yapmaz
function engagedMass(side, countOf) {
  return side.lines.reduce((s, l) => s + (l.engaged && !l.unit.role ? countOf(l) * l.hp : 0), 0);
}

function sideLoss(side, countOf) {
  const start = engagedMass(side, (l) => l.before);
  return start ? 1 - engagedMass(side, countOf) / start : 0;
}

function buildSide(raw, index, typesById) {
  const side = {
    key: (raw && raw.key) || (index === 0 ? 'A' : 'B'),
    posture: raw && POSTURE_EXPOSURE[raw.posture] ? raw.posture : 'defend',
    units: [],
    lines: [],
    index,
    broken: false,
    brokenRound: 0,
    lossFrac: 0,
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
      veterancy: veterancyOf(u.veterancy),
      fortCut: 0, fortHit: false, roundUse: 0, ammoUsed: 0,
    };
    unit.lines = (u.lines || []).map((l) => buildLine(l, unit, side, typesById));
    side.units.push(unit);
    side.lines.push(...unit.lines);
  }
  return side;
}

function posturePhrase(posture) {
  // Arayuz etiketi "Mevzide" (units.js POSTURES): ikondaki kalici Tahkimat notuyla karismasin
  if (posture === 'dug_in') return { tr: 'mevzide', en: 'dug in' };
  if (posture === 'attack') return { tr: 'taarruzda', en: 'attacking' };
  return { tr: 'savunmada', en: 'defending' };
}

// Bos deger varsayilana, 0 ve alti en aza iner
function roundsOf(raw) {
  const n = raw === null || raw === undefined ? NaN : Math.trunc(Number(raw));
  return Number.isFinite(n) ? clamp(n, MIN_ROUNDS, MAX_ROUNDS) : DEFAULT_ROUNDS;
}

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
    .some((u) => u && (u.fort !== undefined || u.ammo !== undefined || u.cutOff !== undefined || u.veterancy !== undefined)));
  const rounds = roundsOf(input.rounds);
  const seed = seedOf(input);
  const rng = createRng(seed);
  const notes = createNotes();
  const v6notes = createNotes(MAX_V6_NOTES);
  const typesById = new Map((input.unitTypes || []).map((u) => [u.id, u]));
  const factionNames = new Map((input.factions || []).map((f) => [f.id, f.name]));
  const rawSides = input.sides || [];
  const sides = [buildSide(rawSides[0], 0, typesById), buildSide(rawSides[1], 1, typesById)];
  const labels = sides.map((s) => sideLabel(s, factionNames));
  const units = [...sides[0].units, ...sides[1].units];
  units.forEach((u, i) => { u.uid = i; });
  const strikeUnit = strike ? sides[1].units.find((u) => !u.role) : null;
  const unitWord = (n) => (strike ? { tr: 'salvonun', en: n === 1 ? '1 salvo' : `${n} salvos` } : { tr: 'turun', en: roundsEn(n) });
  const routeKm = (u, base) => {
    if (!strikeUnit) return Infinity;
    return kmToRoute(u, base, standoff ? releasePoint(base, strikeUnit, standoffKm) : strikeUnit);
  };
  const defendsAir = (l) => interceptsAir(l.cat, l.pri.air) || (l.unit.role === 'screen' && l.fire === 'air' && l.pri.air > 0);
  // Onleme ucagi menzili ne olursa olsun en cok INTERCEPT_KM'den kalkar (plan ile ayni kural)
  const interceptorsUp = strike && sides[1].units.some((u) => u.role && ammoFactor(u.ammo, 'air') > 0 && u.lines.some((l) => l.cat && l.fire === 'air' && l.pri.air > 0));
  const reachOf = (line) => (line.unit.role === 'screen' && line.fire === 'air' ? Math.min(line.range, balance.interceptKm) : line.range);
  const reachesFlight = (line, flight) => !(standoff && isShortRangeAirDefense(line.cat.key)) && routeKm(line.unit, flight.unit) <= reachOf(line);
  // Hedefin ucaklari yerde yakalanir: arac gibi vurulur, gizlilik isi gormez, havalanmaz
  if (strike) {
    for (const l of sides[1].lines) {
      if (!l.cat || l.cls !== 'air' || l.unit.role) continue; // onleme ucaklari havadadir
      l.cls = 'vehicle';
      l.stealthy = false;
      l.parked = true;
    }
  }
  // SPEC-v6 satir carpanlari: cephane, ikmal, deneyim, kosul, hava savunma dengesi. Cephanesi biten ucak kalkmaz (grounded),
  // firtinada ucaklarin yarisi kalkar (flyShare). Yeni girdi yoksa fireMod ve flyShare tam 1
  for (const u of units) {
    u.fortCut = u.fort ? balance[u.fort] : 0;
    for (const l of u.lines) {
      if (!l.cat) continue;
      l.ammoCut = ammoFactor(u.ammo, l.fire);
      l.grounded = l.cls === 'air' && l.ammoCut === 0;
      l.flyShare = l.cls === 'air' ? (l.grounded ? 0 : env.fly) : 1;
      l.fireMod = l.ammoCut * (u.cutOff ? CUT_OFF_FIRE : 1) * veterancyFactor(u.veterancy) * (env.fire[l.fire] ?? 1)
        * (l.fire === 'aa' ? balance.airDefense : 1) * l.flyShare;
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
  const flyingStrike = (l) => strike && l.side.index === 0 && l.cls === 'air';
  const views = units.map((a) => units.map((b) => pairView(a, b, a.side === b.side ? null : input.terrain, env.sight)));
  const view = (a, b) => views[a.uid][b.uid];
  for (const s of sides) {
    s.sensors = s.lines.map((l) => ({ line: l, role: sensorRole(l) })).filter((x) => x.role && !x.line.grounded); // kalkmayan ucak gozlemez
    if (strike && s.index === 1) s.sensors = s.sensors.filter((x) => !x.line.parked); // yerdeki ucak havayi gozlemez
  }

  const alive = (l) => l.cat && l.count > GONE;
  const working = (l) => l.cat && l.count >= SENSOR_MIN_COUNT;
  const enemyOf = (s) => sides[1 - s.index];
  const lineLabel = (l) => `${l.unit.title} / ${l.name}`;

  // Gorulme yuvarlamasi: yalniz gizlilik puani olan satirlar (ucak, denizalti). Maruz kaldigi yer vurabilecegi dusman birlikleri
  // ve kendi ussudur; sensor bu noktalardan birini kapsiyorsa gorebilir.
  function covers(x, target) {
    if (flyingStrike(target)) return target.exposure.size > 0 && reachesFlight(x.line, target);
    const reach = (u) => view(x.line.unit, u).dist <= x.line.range;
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
      .filter((u) => !u.role)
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
  function noteSensor(target, detection, name) {
    target.sensed = true;
    if (detection < (target.bestDetection || 0)) return;
    target.bestDetection = detection;
    target.bestSensor = name;
  }

  function rollDetection(target) {
    const foe = enemyOf(target.side);
    target.exposure = target.cls === 'air' ? planSortie(target) : new Map();
    target.spots = [target.unit, ...[...target.exposure.keys()].map((uid) => units[uid])];
    target.seenNet = false;
    target.seenBy = new Set();
    const live = foe.sensors.filter((x) => working(x.line) && canSense(x, target) && covers(x, target));
    const net = live.filter((x) => x.role === 'network');
    let missed = 1; // sensorlerin hepsinin kacirma sansi
    if (net.length) {
      const best = net.reduce((m, x) => (x.line.detection > m.detection ? x.line : m), net[0].line);
      noteSensor(target, best.detection, best.name);
      const chance = detectionChance(target.stealth - best.detection);
      missed *= 1 - chance;
      target.seenNet = rng() < chance;
    }
    if (target.seenNet) return;
    for (const x of live) {
      if (x.role === 'network') continue;
      // Gece ve sis gozle kesfi zayiflatir (env.visual puan); radar ve gemi sensoru etkilenmez
      const detection = (x.role === 'pilot' ? PILOT_DETECTION : x.line.detection) - env.visual;
      noteSensor(target, detection, x.line.name);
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
      if (x.line.fire !== 'sensor' || !alive(x.line)) continue;
      if (view(x.line.unit, unit).dist <= x.line.range) best = Math.max(best, x.line.detection);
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
    let best = side.units.some((u) => view(u, targetUnit).dist <= CONTACT_KM && u.lines.some(eyes)) ? 1 : UNOBSERVED_FIRE;
    for (const x of side.sensors) {
      if (x.role !== 'network' || !working(x.line) || view(x.line.unit, targetUnit).dist > x.line.range) continue;
      best = Math.max(best, spotterFactor(x.line.detection, x.line.fire === 'sensor'));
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
      shooter.blockedRange = true;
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
      return (isSeen(shooter) ? 1 : SURPRISE_BONUS) * (standoff ? shooter.standoffHit : 1) * seadGround * (1 - (shooter.pressure || 0));
    }
    // direct ve hava savunmanin yerdeki nadir hedefi
    const inRange = v.dist <= shooter.range;
    const contact = shooter.fire === 'direct' && v.dist <= CONTACT_KM;
    if (!inRange && !contact) { shooter.blockedRange = true; return 0; }
    const key = pairKey(shooter.unit, target.unit);
    if (v.los === 'closed' && !contact) {
      (v.dist > CONTACT_KM ? blockedPairs : screenedPairs).add(key);
      return 0;
    }
    if (v.los === 'closed') manoeuvrePairs.add(key);
    firedPairs.add(key);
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
    if (target.cls === 'sea' && (shooter.cls === 'sea' || shooter.cls === 'air')) f *= target.evade; // gemiyi fuze vurur
    if (target.cls === 'infantry' || target.cls === 'vehicle') {
      f *= POSTURE_EXPOSURE[target.side.posture];
      target.side.postureHit = true; // durus notu yalniz durusun gercekten isledigi yan icin yazilir
    }
    if (target.cls === 'infantry' && target.side.posture !== 'attack') {
      f *= 1 - coverReduction(v.ruggedT, v.urbanT);
    }
    // Tahkimat (SPEC-v6): ikona gelen her atis, durusla carpimsal. Havadaki ucak siperde degildir; yerdeki ucak siperdedir
    if (target.unit.fortCut > 0 && target.cls !== 'air') {
      f *= 1 - target.unit.fortCut;
      target.unit.fortHit = true;
    }
    return f;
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
  const firedPairs = new Set(); // yukseklik notu yalniz gercekten duz atis olan ciftler icin
  const roundLedger = []; // tur kayitlari: gunluk metni tablo yuvarlamasindan sonra yazilir, ikisi ayni sayiyi soyler
  let played = 0;
  let maxPressure = 0;
  let currentRound = 1;
  // Ic dongu tamponlari: dev catismada satir basina dizi acmamak icin bir kez ayrilir
  const gates = new Float64Array(units.length);
  const widest = Math.max(sides[0].lines.length, sides[1].lines.length);
  const pickLine = new Array(widest);
  const pickGate = new Float64Array(widest);
  const pickWeight = new Float64Array(widest);

  for (let round = 1; round <= rounds; round++) {
    played = round;
    currentRound = round;
    radarMemo = new Map();
    const roundShots = new Map();
    observedMemo = new Map();

    for (const s of sides) {
      for (const l of s.lines) {
        if (!alive(l) || !l.stealthy || l.grounded || (strike && !working(l))) continue;
        rollDetection(l);
        if (l.cls === 'air' && !l.exposure.size) continue; // usten kalkmadi
        l.flownRounds += 1;
        if (isSeen(l)) l.seenRounds += 1;
        if (isSeen(l) && !l.seenBy.has(NAKED_EYE)) l.sensorRounds += 1;
      }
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
        if (!alive(l) || l.fire === 'sensor' || !l.power) continue;
        if (strike && !working(l)) continue; // yarim ucak ucmaz: tabloda sifir gorunen ates etmez
        if (strike && (s.index === 0 ? l.unit.role : !defendsAir(l))) continue;
        if (!l.fireMod) { // cephanesi biten fuze, mermi ve ucak ates etmez
          l.dry = true;
          continue;
        }
        const luck = 1 + (rng() * 2 - 1) * RANDOM_SPREAD;
        let picked = 0;
        let total = 0;
        gates.fill(-1); // gizliligi olmayan hedefte sonuc birlige bagli, satira degil
        for (const tgt of foe.lines) {
          if (tgt.count <= 0 || !tgt.cat) continue;
          // Vuran yalniz hedefi ve onu karsilayan ucaklari vurur; savunma yalniz ucaga ates eder
          if (strike && ((tgt.unit.role && (tgt.cls !== 'air' || l.fire !== 'air' || !working(tgt))) || (s.index === 1 && tgt.cls !== 'air'))) continue;
          const pri = l.pri[tgt.cls];
          if (!(pri > 0)) continue;
          const uid = tgt.unit.uid;
          const v = views[l.unit.uid][uid];
          let gate = tgt.stealthy ? -1 : gates[uid];
          if (gate < 0) {
            gate = engage(l, tgt, v);
            if (!tgt.stealthy) gates[uid] = gate;
          }
          if (!gate) continue;
          // Oncelik karesi x sayi x agir hedef cekimi (SPEC-v5 6 D1): kare ikincil hedef kalabaligini sinirlar, cekim yuzunden
          // 10 tank 1000 piyadenin arasinda kaybolmaz
          let w = pri * pri * tgt.count;
          if (tgt.cls !== 'infantry') w *= l.heavyPull;
          if (l.fire === 'air' && tgt.cls !== 'air') w *= l.exposure.get(uid) || 0;
          if (sead && l.fire === 'air' && isEmitter(tgt.cat)) w *= tgt.fire === 'sensor' ? SEAD_RADAR_WEIGHT : SEAD_WEIGHT;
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
        l.unit.roundUse = Math.max(l.unit.roundUse, AMMO_USE[l.fire] || 0);
        const volley = roundScale * l.count * l.power * moraleOf(l, round) * luck * l.fireMod;
        for (let i = 0; i < picked; i++) {
          const tgt = pickLine[i];
          const v = views[l.unit.uid][tgt.unit.uid];
          // balance.airDefense geminin ucaga atesini de olcekler (gemi 'indirect' atesli, 'aa' carpani ona islemez)
          const shipFlak = l.cls === 'sea' && l.fire !== 'aa' && tgt.cls === 'air' ? balance.airDefense : 1;
          const hit = (volley * l.pri[tgt.cls] * (pickWeight[i] / total) * pickGate[i] * resistance(l, tgt, v) * shipFlak) / tgt.hp;
          tgt.incoming += hit;
          tgt.steady += hit / luck;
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

    // Cephane tuketimi: ates ettigi her tur, en cok tuketen satira gore. Bilincli sadelestirme (SPEC-v6 2): bu catismanin atesini
    // degistirmez, ates catisma basindaki cephaneyle olculur; harcanan ammoAfter olarak yazilir ve sonraki catismayi etkiler.
    // Yeni girdi verilmeyen catisma eski raporun aynisini vermeli, bu yuzden tur icinde cephane dusurulmez
    for (const u of units) {
      u.ammoUsed += u.roundUse * balance.ammoUse;
      u.roundUse = 0;
    }

    // Doyma: ayni kisiyi iki kez vurmak bir kayip eder, bu yuzden bir turda satirin tamami zor silinir
    const damage = (l) => (alive(l) && l.incoming ? l.count * (1 - Math.exp(-l.incoming / l.count)) : 0);
    // Turun hangi aninda esige varildi: once varan yan orada cekilir, tur oraya kadar oynanmis sayilir
    const roomOf = (s) => {
      const room = engagedMass(s, (l) => l.count) - (1 - BREAK_LOSS) * engagedMass(s, (l) => l.before);
      const coming = s.lines.reduce((n, l) => n + (l.engaged ? damage(l) * l.hp : 0), 0);
      return coming > Math.max(0, room) ? Math.max(0, room) / coming : 1; // gelen ates yoksa kesir 0/0 olmasin
    };
    const rooms = sides.map((s) => (strike ? 1 : roomOf(s))); // uzaktan vurusta kimse kirilmaz
    const roundShare = Math.min(...rooms);
    const breaking = roundShare < 1 ? sides.filter((s) => rooms[s.index] === roundShare) : [];

    const hits = [];
    for (const s of sides) {
      for (const l of s.lines) {
        l.count -= damage(l) * roundShare;
        l.incoming = 0;
      }
    }
    if (breaking.length === 1) {
      for (const l of breaking[0].lines) {
        if (!alive(l) || !l.steady) continue;
        l.count *= Math.exp(-(PURSUIT_RATE * l.flee * l.steady) / l.count);
      }
    }
    for (const s of sides) {
      for (const l of s.lines) {
        const upTo = l.before - l.count;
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
    if (strike && !sides[0].lines.some((l) => !l.unit.role && l.fire !== 'sensor' && working(l) && l.fireMod > 0)) break;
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
      const rounded = s.lines.filter((l) => l.engaged && l.logged > 0 && l.after > l.count).sort((a, b) => (b.after - b.count) - (a.after - a.count));
      for (const l of rounded) {
        if (sideLoss(s, (x) => x.after) >= BREAK_LOSS) break;
        l.after -= 1;
      }
    }
    s.lossFrac = sideLoss(s, (l) => l.after);
  }

  const isWiped = (s) => {
    if (strike) {
      const main = s.lines.filter((l) => !l.unit.role && l.before > 0);
      return main.length > 0 && main.every((l) => l.after === 0);
    }
    return s.lines.some((l) => l.engaged) && s.lines.every((l) => !l.engaged || l.after === 0);
  };

  // Tur gunlugu tablodaki tam sayilara olceklenir: bir satirin tur kayiplari toplami tablodaki kaybina esittir
  const roundsLog = roundLedger.map((entry) => {
    const { round, hits, breaking } = entry;
    const shownHits = [];
    for (const h of hits) {
      const l = h.line;
      const upTo = Math.round((h.upTo * (l.before - l.after)) / l.logged);
      const lost = upTo - l.shown;
      if (lost <= 0) continue;
      l.shown = upTo;
      shownHits.push({ line: l, lost, top: h.top });
    }
    shownHits.sort((a, b) => b.lost * b.line.hp - a.lost * a.line.hp);
    entry.downs = [...new Set(shownHits.filter((h) => h.line.cls === 'air').map((h) => h.line.unit.itemId))]; // dusen ucagin ussu
    const events = shownHits.slice(0, MAX_ROUND_EVENTS).map((h) => ({
      tr: `${lineLabel(h.line)}: ${h.lost} kayıp (başlıca ${h.top.name})`,
      en: `${lineLabel(h.line)}: ${h.lost} lost (mainly ${h.top.name})`,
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
  const anyLoss = sides.some((s) => s.lines.some((l) => l.after < l.before));

  // --- Etkenler ---
  // SPEC-v6 notlari ayri listede (v6notes): raporda eski notlarin arkasina gelir, eski notlarin 40 sinirini doldurmaz.
  // Hicbiri yeni girdi verilmeden yazilmaz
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
      v6notes.add(`fort:${u.uid}`, `Tahkimat: ${u.title} ${tr}, gelen ateş %${cut} azaldı.`, `Fortification: ${u.title} ${en}, incoming fire reduced by ${cut}%.`);
    }
    if (u.cutOff && touched) {
      const cut = 100 - pct(CUT_OFF_FIRE);
      v6notes.add(
        `cutoff:${u.uid}`,
        `İkmal hattı kesik: ${u.title} ateş gücü ve moral kaybetti, ateşi %${cut} azaldı.`,
        `Supply line cut: ${u.title} lost firepower and morale, its fire fell by ${cut}%.`,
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
    for (const l of u.lines) if (l.dry) bucket.dry.push(l);
    if (u.lines.some((l) => l.fired && l.ammoCut < 1)) bucket.low.push(u);
    if (extended && u.lines.some((l) => l.fired) && ammoAfterOf(u) < AMMO_LOW) bucket.resupply.push(u);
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
        `Out of ammunition: ${lineLabel(l)} could not fire${air ? ', the aircraft stayed on the ground' : ''}.`,
      );
    } else if (b.dry.length > 1) {
      const air = b.dry.some((l) => l.cls === 'air' || l.grounded);
      const names = b.dry.map(lineLabel);
      v6notes.add(
        `dry:${i}`,
        `Cephanesiz: ${b.dry.length} satır ateş edemedi (${nameList(names, moreTr)})${air ? ', cephanesiz uçaklar kalkmadı' : ''}.`,
        `Out of ammunition: ${b.dry.length} lines could not fire (${nameList(names, moreEn)})${air ? ', the aircraft without ammunition stayed on the ground' : ''}.`,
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
    if (!standoff || !flyingStrike(l) || !l.hitTarget) continue;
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
      `${kind.en}: ${l.name} released missiles and guided bombs ${km} km from the target, ${cut ? `its accuracy score cost ${cut}% of the effect` : 'its accuracy score kept the full effect'}${nightEn}.`,
    );
  }
  if (sead && strikeUnit && sides[0].lines.some((l) => l.hitTarget)) {
    const emitters = strikeUnit.lines.some((l) => l.cat && isEmitter(l.cat));
    notes.add(
      'sead-empty',
      emitters
        ? 'Radar avı: radar füzeleri radar ve SAM dışındaki birliklere yarı etkili kaldı.'
        : 'Radar avı: hedefte radar ya da SAM yok, radar füzeleri yerdeki hedefe karşı yarı etkili kaldı.',
      emitters
        ? 'Radar hunt: the anti-radar missiles were only half as effective against units other than radars and SAMs.'
        : 'Radar hunt: the target has no radar or SAM, so the anti-radar missiles were only half as effective against it.',
    );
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
  const capUnits = sides[1].units.filter((u) => u.role && u.lines.some((l) => l.cls === 'air' && (l.fired || l.after < l.before)));
  if (strike && capUnits.length) {
    const a = fightersLeft(sides[0].lines);
    const b = fightersLeft(capUnits.flatMap((u) => u.lines));
    const capName = [...new Set(capUnits.map((u) => factionNames.get(u.factionId) || u.factionName || u.title))].join(', ');
    const lead = a > 0 && a >= b * AIR_EDGE ? labels[0] : b > 0 && b >= a * AIR_EDGE ? capName : null;
    notes.add(
      'air-superiority',
      lead ? `Hava üstünlüğü: bölgede ${lead} üstün.` : 'Hava üstünlüğü: bölgede kimse üstün değil, gökyüzü çekişmeli.',
      lead ? `Air superiority: ${lead} holds the upper hand in the area.` : 'Air superiority: nobody holds the upper hand, the sky is contested.',
    );
  }
  const pairsWithoutData = units.some((a) => units.some((b) => a.side !== b.side && !a.role && !b.role && !view(a, b).available));
  if (pairsWithoutData) {
    notes.add('no-terrain', 'Arazi verisi alınamadı: düz arazi varsayıldı.', 'No terrain data: flat ground was assumed.');
  }
  for (const a of sides[0].units) {
    for (const b of sides[1].units) {
      const v = view(a, b);
      const bonus = pct(Math.abs(heightEffect(v) - 1));
      if (!v.available || !firedPairs.has(pairKey(a, b)) || bonus < 5) continue;
      const [high, low] = v.dElev >= 0 ? [a, b] : [b, a];
      notes.add(
        `height:${a.uid}:${b.uid}`,
        `Yükseklik avantajı: ${high.title} (${low.title} karşısında ${Math.abs(v.dElev)} m yukarıda, doğrudan ateşe +%${bonus}).`,
        `High ground: ${high.title} (${Math.abs(v.dElev)} m above ${low.title}, +${bonus}% to direct fire).`,
      );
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
      const cover = pct(coverReduction(v.ruggedT, v.urbanT));
      if (s.posture !== 'attack' && cover >= 10 && u.lines.some((l) => l.cls === 'infantry')) {
        notes.add(
          `cover:${u.uid}`,
          `Siper: ${u.title} engebeli ya da kentsel arazide, piyade kaybı %${cover} azaldı.`,
          `Cover: ${u.title} holds rough or urban ground, infantry losses reduced by ${cover}%.`,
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
    for (const l of s.lines) {
      if (!l.cat) {
        if (l.before > 0) {
          notes.add(`unknown:${l.typeId}`, `Tanımsız birlik türü yok sayıldı: ${l.name}.`, `Unknown unit type ignored: ${l.name}.`);
        }
        continue;
      }
      if (l.unit.role === 'screen' && l.fired) {
        const fighter = l.fire === 'air';
        notes.add(
          `screen:${l.unit.uid}:${l.typeId}`,
          fighter ? `Önleme: ${lineLabel(l)} uçakları karşılamaya çıktı.` : `Uçuş yolunda hava savunması: ${lineLabel(l)} ateş açtı.`,
          fighter ? `Interception: ${lineLabel(l)} scrambled to meet the aircraft.` : `Air defense along the route: ${lineLabel(l)} opened fire.`,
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
      if (strike && s.index === 1 && !l.fired && !l.dry && defendsAir(l) && sides[0].lines.some((x) => flyingStrike(x) && x.flownRounds > 0)) {
        const short = standoff && isShortRangeAirDefense(l.cat.key);
        if (short || l.blockedRange) {
          notes.add(
            `noreach:${l.unit.uid}:${l.typeId}`,
            `Ulaşamadı: ${lineLabel(l)} uçaklara ulaşamadı.`,
            `Out of reach: ${lineLabel(l)} could not reach the aircraft.`,
          );
        } else {
          notes.add(
            `noseen:${l.unit.uid}:${l.typeId}`,
            `Görmedi: ${lineLabel(l)} uçakları tespit edemedi, ateş açmadı.`,
            `Not detected: ${lineLabel(l)} did not detect the aircraft and held fire.`,
          );
        }
      }
      if (l.before > 0 && !l.fired && l.blockedRange && l.fire !== 'sensor' && !l.unit.role && !(strike && s.index === 1)) {
        notes.add(
          `range:${l.unit.uid}:${l.typeId}`,
          `Menzil dışı kaldı: ${lineLabel(l)} (${decimalTr(l.range)} km) hiç ateş edemedi.`,
          `Out of range: ${lineLabel(l)} (${l.range} km) never fired.`,
        );
      }
      if (l.blindFire) {
        notes.add(
          `blind:${l.unit.uid}:${l.typeId}`,
          `Gözcüsüz ateş: ${lineLabel(l)} hedefi görecek birlik ya da radar olmadan düşük isabetle ateş etti.`,
          `Unobserved fire: ${lineLabel(l)} fired without a spotter or radar, at low accuracy.`,
        );
      }
      if (l.skippedFar && !strike) {
        notes.add(
          `far:${l.unit.uid}:${l.typeId}`,
          `Yakın hedef önceliği: ${lineLabel(l)} menzilindeki uzak hedeflere gitmedi.`,
          `Nearest targets first: ${lineLabel(l)} did not go for the distant targets within its range.`,
        );
      }
      if (strike && s.index === 1) continue; // bundan sonrasi vuran ucagin notlari: onleme ucagi hedefe gitmez
      if (l.cls === 'air' && l.sensorRounds > 0) {
        notes.add(
          `seen:${l.unit.uid}:${l.typeId}`,
          `Hava savunması gördü: ${l.name} ${l.flownRounds} ${unitWord(l.flownRounds).tr} ${l.sensorRounds} tanesinde tespit edildi.`,
          `Air defense saw it: ${l.name} was detected in ${l.sensorRounds} of ${unitWord(l.flownRounds).en}.`,
        );
      } else if (l.cls === 'air' && l.flownRounds > 0 && l.sensed && l.seenRounds === 0) {
        const sensor = l.bestSensor;
        const detection = Math.round(l.bestDetection || 0);
        notes.add(
          `stealth:${l.unit.uid}:${l.typeId}`,
          `Gizli uçuş: ${l.name} (gizlilik ${l.stealth}) görülmedi, ${sensor || 'hava savunması'} (keşif ${detection}) ateş edemedi.`,
          `Stealth strike: ${l.name} (stealth ${l.stealth}) stayed unseen, ${sensor || 'air defense'} (detection ${detection}) could not fire.`,
        );
      } else if (strike && l.cls === 'air' && l.seenRounds > 0) {
        notes.add(
          `eye:${l.unit.uid}:${l.typeId}`,
          `Gözle görüldü: ${l.name} yerden görüldü, baskın üstünlüğünü yitirdi.`,
          `Spotted by eye: ${l.name} was seen from the ground and lost the advantage of surprise.`,
        );
      } else if (l.cls === 'air' && l.seenRounds > 0) {
        notes.add(
          `eye:${l.unit.uid}:${l.typeId}`,
          `Gözle görüldü: ${l.name} ${l.flownRounds} turun ${l.seenRounds} turunda yerden görüldü, birlikler hafif silahla ateş açtı.`,
          `Spotted by eye: ${l.name} was seen from the ground in ${l.seenRounds} of ${roundsEn(l.flownRounds)}, units opened up with light weapons.`,
        );
      }
    }
    const idle = s.lines.filter((l) => l.cat && l.before > 0 && !l.engaged).length;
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
        `Moral kırılması: ${label} ${s.brokenRound}. turda kırıldı${isWiped(s) ? '.' : ', kalan birlikler çekildi.'}`,
        `Morale break: ${label} broke in round ${s.brokenRound}${isWiped(s) ? '.' : ', the remaining units withdrew.'}`,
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

  // Rapor tablosunda gozcu yok, hava savunmasi ancak ates ettiyse var
  // Ates etmeden vurulan onleme ucagi da tabloya girer: kaybi uygulanacak
  const shownUnit = (u) => !u.role || (u.role === 'screen' && u.lines.some((l) => l.fired || l.after < l.before));
  const mainUnit = (u) => !u.role;

  const lossTr = `Kayıp oranları: ${labels[0]} %${pct(lossA)}, ${labels[1]} %${pct(lossB)}.`;
  const lossEn = `Loss rates: ${labels[0]} ${pct(lossA)}%, ${labels[1]} ${pct(lossB)}%.`;
  let text;
  let textEn;
  if (strike) {
    const lostOf = (list) => list.reduce((n, l) => n + l.before - l.after, 0);
    const hit = lostOf(sides[1].lines.filter((l) => !l.unit.role));
    const downed = lostOf(sides[0].lines);
    const interceptors = sides[1].lines.filter((l) => l.unit.role && l.cls === 'air');
    const fought = interceptors.some((l) => l.fired);
    const guns = sides[1].lines.some((l) => l.fired && l.fire !== 'air');
    const shotBack = lostOf(interceptors);
    const title = strikeUnit ? strikeUnit.title : labels[1];
    if (!sides[0].lines.some((l) => l.hitTarget)) {
      text = `Vuruş gerçekleşmedi: ${title} hedefine ateş edilemedi.`;
      textEn = `The strike did not happen: ${title} could not be fired on.`;
    } else {
      // Fiil yaklasima gore: yakindan saldiri hedefin ustune gelen ucaktir; topcu ve gemi her kipte uzaktan atar
      const closeIn = !standoff && sides[0].lines.some((l) => flyingStrike(l) && l.hitTarget);
      const verb = closeIn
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

  return {
    id: input.id || `b_${seed.toString(16).padStart(8, '0')}`,
    createdAt: input.createdAt ?? null,
    seed: input.seed ?? seed,
    ...(strike ? { mode: 'strike' } : {}),
    ...(extended ? { conditions } : {}),
    replay: {
      rounds: roundLedger.map((r) => ({
        ...replayRound(r.shots, Math.max(1, Math.floor(MAX_REPLAY_SHOTS / roundLedger.length)), extended),
        ...(r.downs.length ? { downs: r.downs } : {}),
      })),
      // Ates etmeyen ve ates almayan seyirci ikon sonuc tasimaz: gizli catismanin bitisini ele vermesin
      // Uzaktan vurusta yalniz hedefin sonucu: vuran ve onleme ikonlarinin motora gitmeyen satirlari vardir, haritayla celismesin
      ends: units.filter((u) => !u.role && u.lines.some((l) => l.engaged) && (!strike || u === strikeUnit)).flatMap((u) => {
        const fought = u.lines.filter((l) => l.before > 0);
        if (fought.length && fought.every((l) => l.after === 0)) return [{ itemId: u.itemId, fate: 'destroyed' }];
        return u.side.broken ? [{ itemId: u.itemId, fate: 'broken' }] : [];
      }),
    },
    rounds,
    roundsPlayed: played,
    sides: sides.map((s, i) => ({
      key: s.key,
      posture: s.posture,
      factions: factionsOf(s, factionNames, mainUnit),
      label: labels[i],
      lossPct: pct(s.lossFrac),
      broken: s.broken,
      wiped: isWiped(s),
      units: s.units.filter(shownUnit).map((u) => ({
        itemId: u.itemId,
        title: u.title,
        ...(u.role ? { role: u.role } : {}),
        // SPEC-v6: ates eden ikonun yeni cephanesi; ates edip satiri sag kalan ana birim deneyim kazanir
        // ammoBefore: raporun cephane degisimini uygulamadan sonra da gosterebilmesi icin (arayuz)
        ...(u.lines.some((l) => l.fired) ? { ammoBefore: Math.max(0, Math.round(u.ammo)), ammoAfter: ammoAfterOf(u) } : {}),
        ...(!u.role && u.lines.some((l) => l.fired) && u.lines.some((l) => l.cat && l.after > 0) ? { veteranGain: true } : {}),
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
          };
        }),
      })),
    })),
    summary: { winner, text, textEn },
    notes: [...notes.list, ...v6notes.list], // SPEC-v6 notlari eski notlarin arkasinda, kendi sinirinda
    roundsLog,
    applied: false,
  };
}

// Saat ve hava notlari (SPEC-v6 2). Yuzdeler sabitlerden: tablo degisirse metin de degisir
export function conditionNotes(raw, balance) {
  const c = normalizeConditions(raw);
  const out = [];
  const less = (v) => 100 - pct(v);
  if (c.time === 'night') {
    const n = NIGHT_EFFECTS;
    out.push({
      key: 'night',
      tr: `Gece: doğrudan ateş %${less(n.direct)} azaldı, gözle keşif (MANPADS, uçaksavar, pilot) gizliliğe karşı ${n.visual} puan kaybetti, uzaktan atışın isabeti %${less(n.standoff)} düştü.`,
      en: `Night: direct fire reduced by ${less(n.direct)}%, visual spotting (MANPADS, AA guns, pilots) lost ${n.visual} points against stealth, stand-off accuracy fell by ${less(n.standoff)}%.`,
    });
  }
  const w = weatherEffects(c.weather, balance);
  if (c.weather === 'rain') {
    out.push({
      key: 'weather',
      tr: `Yağmur: dolaylı ateş %${less(w.indirect)}, uçak ateşi %${less(w.air)} azaldı.`,
      en: `Rain: indirect fire reduced by ${less(w.indirect)}%, aircraft fire by ${less(w.air)}%.`,
    });
  } else if (c.weather === 'fog') {
    out.push({
      key: 'weather',
      tr: `Sis: görüş daraldı (görüş payı %${pct(w.sight)}), gözle keşif ${w.visual} puan kaybetti, uçak ateşi %${less(w.air)} azaldı.`,
      en: `Fog: visibility dropped (line of sight share ${pct(w.sight)}%), visual spotting lost ${w.visual} points, aircraft fire reduced by ${less(w.air)}%.`,
    });
  } else if (c.weather === 'storm' && pct(w.fly) < 100) {
    // Denge ayarinda firtina etkisiz ya da yok denecek kadar azsa (yuvarlanmis yuzde 100) not yazilmaz; yuvarlanmis
    // azalmasi 0 olan dolayli ates parcasi nottan cikar
    const indirect = less(w.indirect) > 0;
    out.push({
      key: 'weather',
      tr: indirect
        ? `Fırtına: uçakların yalnız %${pct(w.fly)} kadarı kalkabildi, uçak ateşi %${less(w.air)}, dolaylı ateş %${less(w.indirect)} azaldı.`
        : `Fırtına: uçakların yalnız %${pct(w.fly)} kadarı kalkabildi, uçak ateşi %${less(w.air)} azaldı.`,
      en: indirect
        ? `Storm: only ${pct(w.fly)}% of the aircraft could take off, aircraft fire reduced by ${less(w.air)}%, indirect fire by ${less(w.indirect)}%.`
        : `Storm: only ${pct(w.fly)}% of the aircraft could take off, aircraft fire reduced by ${less(w.air)}%.`,
    });
  }
  return out;
}

// Haritadaki efektin turu: birlik kategorisini ve sayiyi disari vermez
function fxOf(shooter, target) {
  const key = shooter.cat.key;
  if (shooter.fire === 'air') return target.cls === 'air' ? 'intercept' : 'strike';
  if (target.cls === 'air') return key === 'aa_gun' || shooter.fire === 'direct' ? 'flak' : 'missile';
  if (shooter.fire === 'indirect') return key === 'rocket_artillery' || key === 'missile_ship' || key === 'submarine' ? 'rocket' : 'shell';
  if (key === 'atgm') return 'missile';
  return key === 'tank' || key === 'ifv' ? 'cannon' : 'tracer';
}

// Tur atislarini en gucluden kirpar, gucu 1-5 duzeyine indirir: gercek hasar animasyona cikmaz.
// dmg: atisin o turda hedefe gonderdigi ates (piyade esdegeri kayip, hedefin kalan gucuyle sinirli degil; gelistirme
// plani 16, yalniz sivil kayip tahmini okur). rest: tur basina atis sinirinda kirpilan atislarin hedef ve efekt basina
// dmg toplami (havadaki hedefe gidenler haric), sivil tahmin kirpilan atesi de sayar. Animasyon (shared/battlefx.js) bu
// alanlari tasimaz; rapor delegeye hic gitmez (shared/visibility.js)
export const REPLAY_FULL_VALUE = REPLAY_POWER_STEPS[REPLAY_POWER_STEPS.length - 1]; // guc 5'in alt siniri
// withDmg: yalniz yeni girdili (extended) catismada yazilir; yeni girdi verilmeyen rapor eskisinin aynisi kalir
const dmgOf = (value) => Math.round(value * 100) / 100;
function replayRound(shots, limit, withDmg) {
  const sorted = [...shots.values()].sort((a, b) => b.value - a.value);
  const list = sorted.slice(0, limit);
  const rest = new Map();
  if (withDmg) {
    for (const x of sorted.slice(limit)) {
      if (x.air || !(x.value > 0)) continue;
      const key = `${x.to}|${x.fx}`;
      const r = rest.get(key) || { to: x.to, fx: x.fx, dmg: 0 };
      r.dmg += x.value;
      rest.set(key, r);
    }
  }
  return {
    shots: list.map(({ value, ...x }) => ({
      ...x,
      power: 1 + REPLAY_POWER_STEPS.filter((v) => value >= v).length,
      ...(withDmg && value > 0 ? { dmg: dmgOf(value) } : {}),
    })),
    ...(rest.size ? { rest: [...rest.values()].map((r) => ({ ...r, dmg: dmgOf(r.dmg) })) } : {}),
  };
}

function factionsOf(side, factionNames, shown) {
  const out = new Map();
  for (const u of side.units) {
    if (!shown(u) || !u.factionId || out.has(u.factionId)) continue;
    out.set(u.factionId, { id: u.factionId, name: factionNames.get(u.factionId) || u.factionName || '' });
  }
  return [...out.values()];
}
