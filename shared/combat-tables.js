// Zorby Map: kurgusal Model BM kriz haritasi. Savas motorunun sabitleri ve tablolari (shared/combat.js'ten tasindi,
// v19): akis, kesif, tahkimat, cephane, dayaniklilik, ihtiyat, karargah, birlesik silahlar, saat ve hava. Zararsiz kod.
import { OBSERVER_KM } from './strike.js';
import { VETERANCY_MAX, VETERANCY_LEVELS as LEVEL_LABELS } from './schema.js';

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
export const SPREAD = {
  damage: 1, accuracy: 0.6, rateOfFire: 0.5, morale: 0.4, speed: 0.5, health: 0.8, defense: 0.3, concealment: 0.2,
};
export const MIN_FACTOR = 0.05;
export const ARMOR_RESIDUAL = 0.3; // delinse bile zirh 100 gelen etkinin yuzde 30'unu keser
export const DEFAULT_SCORE = 50;
// Zirh puani sorulmayan kategoriler: piyade zirhsiz, cekili top ve radar araci ince sacli, ucak ve gemi kendi sinifinda
export const ARMOR_FALLBACK = { infantry: 0, vehicle: 15, air: 5, sea: 30 };
// Hedef seciminde arac, ucak ya da geminin kac piyade sayildigi (tank ates gucu olcegi). Hedefin sinifina baglidir, puanina degil:
// zirh artisi ates cekmez ya da itmez, piyade icinde ATGM ve MANPADS ekipleri tufekcilerden once eritilmez. Agir silah bu kadar
// ceker; delme gucu HEAVY_FULL_PEN altindaki silahta karesiyle duser, tufek ve MG delemedigi tanka mermi harcamaz
export const HEAVY_TARGET_WEIGHT = 12;
export const HEAVY_FULL_PEN = 50;

// Kategori olcekleri: power tek elemanin ates gucu (1 piyade = 1), hp dayanikliligi (1 piyade = 1), pen delme gucu (0-100).
// Oran mantigi: tank 12 piyadeye esit ates eder, 14 piyadelik darbe alir; obus ve fuze gemisi kitle atesi yapar; ATGM elemani
// tank kadar vurur ama piyade kadar kirilgandir; MG ve tufek zirh delmez (pen 12 ve alti, zirh 40 ustunde etkisi yuzde 10 alti).
export const PROFILES = {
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
  hq: { power: 0, hp: 4, pen: 0 }, // SPEC-v8 2. asama: karargah ates etmez, kirilgan ama sert bir hedeftir
  logistics: { power: 0, hp: 4, pen: 0 }, // SPEC-v8 8: ikmal birligi ates etmez, kamyon kolu gibi kirilgandir
  ew: { power: 0, hp: 5, pen: 0 }, // SPEC-v9 1.3: elektronik harp ates etmez, radar araci kadar kirilgandir
  // SPEC-v21 1: kamikaze IHA. power isabet eden TEK muhimmatin etkisidir (adim olcegi ROUND_SCALE uygulanmaz: muhimmat bir kez
  // vurur). 50 puanlik muhimmat 50 zirhli tanka yaklasik 0,4 tank, puanlari 100 olan yaklasik 1,8 tank etkisi yapar (doyma
  // kurali ayni). Delme ATGM'ye yakin (ustten saldiran harp basligi, ATGM kadar ozel degil): 50 hasarla 90, 100 hasarla her
  // zirhi deler. hp yerde yakalanan muhimmatin (vurus hedefi) dayanikliligidir
  loitering_munition: { power: 8, hp: 1, pen: 90 },
  // SPEC-v21 2: ucak gemisi. Gemi kendisi ates etmez (motor gemi satirinin gucunu sifirlar). power hava grubundaki TEK ucagin
  // ates gucudur (savas ucaginin 30'unun biraz altinda: gemi ucagi yakit ve yuk siniriyla kalkar), pen ucagin delmesi. hp
  // geminin dayanikliligi: savas gemisinin (60) iki kati, buyuk bir deniz hedefi (can puani agirligi 1,3 bunu genis olcekler)
  carrier: { power: 25, hp: 120, pen: 80 },
};

// Rapor buyuklugu sinirli kalsin: oturum dosyasinda 50 rapor durur
export const MAX_ROUND_EVENTS = 30;
export const MAX_NOTES = 40;
// SPEC-v6 notlari (kosul, tahkimat, ikmal, deneyim, cephane) ayri listede ve kendi sinirinda: eski notlarin 40 sinirini
// doldurup onlari dusurmesinler. Raporda eski notlarin arkasina eklenir.
export const MAX_V6_NOTES = 40;
export const MAX_NAMES_IN_NOTE = 6; // toplu cephane notunda adi yazilan en cok ikon ya da satir
// Animasyon kaydi boyu sinirli: rapor oturum dosyasinda durur
export const MAX_REPLAY_SHOTS = 150;
// Atis gucu duzeyleri (piyade esdegeri kayip). Mutlak olcek: turun en guclu atisina gore olcmek gizli catismanin buyuklugunu ele verir
export const REPLAY_POWER_STEPS = [1, 5, 20, 80];
// Beraberlik payi: iki tarafin kayip orani bu kadar yakinsa ustunluk yok sayilir
export const DRAW_MARGIN = 0.05;
export const GONE = 1e-6; // kesirli sayi bunun altinda satir bitmis sayilir
export const AIR_EDGE = 1.5; // hava ustunlugu icin kalan savas gucu orani
// Onleme baskisi: karsilanan ucak bombalarini erken birakir. Baski onleme gucunun ucustaki guce oranidir; eskort iki kat sayilir.
// Cok sayida onleme ucagi eskortsuz ucusa karsi yere etkiyi en cok bu kadar dusurur
export const INTERCEPT_PRESSURE = 0.5;
export const ESCORT_WEIGHT = 2;
export const ESCORT_AIR_FIRST = 3; // eskort savas ucagi onleme ucaklarina oncelik verir
export const SENSOR_MIN_COUNT = 0.5; // yarim sensor gormez: kesirli sayi radar ve gozcuyu ayakta tutmasin
export const MAX_SENSOR_DETECTION = 200; // radar carpani kesfi bu kadar yukseltebilir (intel.js taramasi da bunu kullanir)
export const NAKED_EYE = 'eye'; // seenBy icinde sensorsuz gozle gorme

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
// SPEC-v44 1.5: kusatmada eriyen moral (birimin morale alani 0-100, shared/siege.js). Moral bittikce ates ve yanin kirilma esigi
// bu pay kadar duser; alan yoksa hicbir carpim yapilmaz
export const SIEGE_FIRE = 0.4;
export const SIEGE_BREAK = 0.2;
// Deneyim kademeleri ve adlari tek yerde (schema.js); motor rapor notu icin { tr, en } bicimine cevirir
export const MAX_VETERANCY = VETERANCY_MAX;
export const VETERANCY_STEP = 0.1;
export const VETERANCY_LEVELS = Object.freeze(LEVEL_LABELS.map((x) => ({ tr: x.label, en: x.labelEn })));
export const REPAIR_SHARE = 0.4; // arac, ucak ve gemi kaybinin onarilabilir payi; piyade onarilmaz

// --- SPEC-v8 2: dayaniklilik (cohesion), sarsilma (shaken), deneyim kurali (veteranRule) ---
// Denge cohesion 0 iken (varsayilan) her yan BREAK_LOSS'ta kirilir. Arttikca satir katkilarinin can agirlikli ortalamasi
// esigi oynatir: B = 0,60 + cohesion x ortalama(c), BREAK_MIN ile BREAK_MAX arasinda. Satir katkisi
// c = 0,10 x moral sapmasi + 0,04 x deneyim - 0,08 x ikmal kesik + tahkimat + durus - 0,08 x sarsilmis
export const BREAK_MIN = 0.35;
export const BREAK_MAX = 0.85;
export const COHESION_MORALE = 0.1;
export const COHESION_VETERAN = 0.04;
export const COHESION_CUT_OFF = 0.08;
export const COHESION_SHAKEN = 0.08;
export const COHESION_FORT = Object.freeze({ trench: 0.03, network: 0.05 });
export const COHESION_POSTURE = Object.freeze({ attack: -0.03, defend: 0, dug_in: 0.04 });
// Sarsilmis ikon (son catismada yani kirildi, cekildi): ates %10 az. Tek kademe, birikmez; Kriz Masasi kaldirabilir
export const SHAKEN_FIRE = 0.9;

// --- SPEC-v8 2. asama: ihtiyat (reserve) ve karargah (hq) ---
// Ihtiyat ikonu catismaya baslangicta girmez: reserveRound turunda (varsayilan 3) ya da yaninin kaybi RESERVE_TRIGGER'a varinca
// turun basinda girer. Girmeden once ates etmez, hedef olmaz, gozlemez. Girdide ihtiyat yoksa hicbir dal degismez
export const RESERVE_TRIGGER = 0.25;
export const RESERVE_ROUND_DEFAULT = 3;
export const RESERVE_ROUND_MIN = 2;
// Ihtiyat turu verilmezse: min(RESERVE_ROUND_DEFAULT, tur sayisi), en az RESERVE_ROUND_MIN (SPEC-v8 6.1; sunucu, istemci ve motor ayni)
export function defaultReserveRound(rounds) {
  const n = Math.trunc(Number(rounds));
  return Math.max(RESERVE_ROUND_MIN, Math.min(RESERVE_ROUND_DEFAULT, Number.isFinite(n) ? n : RESERVE_ROUND_DEFAULT));
}
// Karargah: komuta alanindaki (menzil) dost ikonlarin atesi x(1 + HQ_FIRE x komuta/100). Catisma icinde kapsamda karargahi olan
// ikon butun karargahlarini yitirirse komuta kopuklugu: ates x HQ_BREAKDOWN. Dayaniklilik (cohesion > 0) katkisi +0,03 / -0,05.
// Yalniz normal catismada; karargah yoksa her carpan tam 1
export const HQ_FIRE = 0.1;
export const HQ_BREAKDOWN = 0.92;
export const COHESION_HQ = 0.03;
export const COHESION_HQ_LOST = 0.05;
// Kayip turleri (yalniz yeni girdili, yani sunucu catismasi raporunda). Esir payi yalniz takip kaybindan gelir: kirilmayan yanda
// esir cikmaz. Piyade: esir = kayip x takip payi x CAPTURE_SHARE, kalanin WOUNDED_SHARE kadari yarali, gerisi olu. Arac, ucak ve
// gemi: onarilabilir kisim korunur, terk edilip ele gecen pay EQUIPMENT_CAPTURE_SHARE. Oranlar oyun dengesidir, istatistik degil
// --- SPEC-v8 8 (ogle turu): taarruzda tahkimat, birlesik silahlar, ikmal birligi ---
// Denge fortOnAttack (1 bugunku): taarruz durusundaki yanin ikonunda tahkimat payi fortCut x fortOnAttack.
// Denge combinedArms (0 bugunku): ates eden ikonun COMBINED_KM icindeki dost ikonlarda (kendisi dahil) bulunan sinif sayisi n
// (piyade, zirhli dogrudan atis, dolayli ates, hava; yalniz calisan satirlar) atesini 1 + combinedArms x COMBINED_STEP x (n - 1)
// yapar; zirhliya gelen ATGM atesi, ayni ikonda piyade varsa x (1 - combinedArms x COMBINED_ATGM_SHIELD). Uzaktan vurusta yok.
// Ikmal birligi (kategori logistics): ayni yandaki kapsamindaki ikonun cephane harcamasi x (1 - SUPPLY_SAVING x kapasite / 100)
export const COMBINED_KM = 15;
export const COMBINED_STEP = 0.05;
export const COMBINED_ATGM_SHIELD = 0.15;
export const COMBINED_CLASSES = Object.freeze(['infantry', 'armor', 'indirect', 'air']);
export const SUPPLY_SAVING = 0.5;

// Birlesik silahlar sinifi (SPEC-v8 8): piyade (piyade sinifi, dogrudan atis), zirhli dogrudan atis (kara araci, dogrudan atis),
// dolayli ates (gemi disi), hava. Digerleri (hava savunma, radar, karargah, ikmal, gemi) sinif sayilmaz
export function armsClassOf(cat) {
  if (!cat) return null;
  if (cat.fire === 'direct') return cat.targetClass === 'infantry' ? 'infantry' : cat.targetClass === 'vehicle' ? 'armor' : null;
  if (cat.fire === 'indirect') return cat.targetClass === 'sea' ? null : 'indirect';
  if (cat.fire === 'air') return 'air';
  return null;
}

// Birlesik silahlar ates carpani (n sinif). combinedArms 0 iken motor bunu hic cagirmaz
export function combinedArmsFactor(combinedArms, n) {
  return 1 + combinedArms * COMBINED_STEP * (Math.max(1, n) - 1);
}

// Ikmal birligi kapsamindaki ikonun cephane harcama carpani (kapasite 0-100)
export function supplySaving(capacity) {
  const c = clamp(Number.isFinite(capacity) ? capacity : 0, 0, 100);
  return 1 - (SUPPLY_SAVING * c) / 100;
}

// --- SPEC-v9 1 (aksam turu): normal catismada hava ustunlugu, elektronik harp ---
// Denge airSuperiority (0 bugunku): her turun basinda iki yanin o turda ucan, calisan hava-hava gucu (sayi x ates gucu x hava
// onceligi) kiyaslanir; oran AIR_EDGE ve ustuyse zayif yanin yere saldiran ucaklari uzaktan vurustaki onleme baskisiyla ayni
// bicimde zayiflar: baski INTERCEPT_PRESSURE x guclu / (guclu + zayif), ates x (1 - baski). Uzaktan vurus yolu degismez.
// Elektronik harp (kategori ew): calisan ew satirinin menzilindeki (ikonlar arasi) dusman ag sensorlerinin kesfi
// EW_JAM x karistirma puan duser, 0'in altina inmez. Birden cok ew varsa en buyuk karistirma alinir (toplanmaz)
export const EW_JAM = 0.3;

// Karistirilmis kesif puani. jamming 0 iken (ew yok ya da kapsam disi) sayi oldugu gibi doner
export function jammedDetection(detection, jamming) {
  return jamming > 0 ? Math.max(0, detection - EW_JAM * jamming) : detection;
}

// Hava ustunlugu baskisi (iki yanin hava-hava gucu). Oran AIR_EDGE'in altindaysa ya da guclu yan 0 ise 0
export function airSuperiorityPressure(strong, weak) {
  if (!(strong > 0) || strong < weak * AIR_EDGE) return 0;
  return (INTERCEPT_PRESSURE * strong) / (strong + Math.max(0, weak));
}

// --- SPEC-v21 1: kamikaze IHA (kategori loitering_munition, ates bicimi kamikaze) ---
// Her adimda (uzaktan vurusta her salvoda) satirin kalan muhimmati kalan adimlara bolunur, payi (tam sayi, yukari) kalkar;
// firtinada yalniz kalkabilen pay (fly) kalkar. Her muhimmat bir kez saldirir ve sayidan duser. Dalganin yolunu ya da
// hedefini kapsayan dusman hava savunmasi onu doyma kuraliyla dusurur: dusen = W x (1 - e^(-C/W)); W dalga, C savunmanin
// bu adimdaki onleme kapasitesi. Bir elemanin kapasitesi asagidaki tablo x kalite (hasar, isabet, atis hizi carpaninin
// karekoku: onleme sayisi atis gucunden cok angajman suresine baglidir) x hava onceligi x ates carpani (cephane, deneyim,
// denge airDefense) x denge kamikazeDefense x gorme sansi (gizlilik ile kesif, mevcut gorulme tablosu). Kara elemanlari
// arasinda kisa menzilli savunma kamikazeye karsi en verimlisidir: ucaksavar (Skynex / Gepard sinifi top atisli IHA
// savunmasi) en cok, MANPADS ondan az ama SAM'dan cok (kisa menzil, hizli angajman; duzeltme U-2, 22 Kasim istegi "kisa
// menzilli savunma kamikazeye karsi daha etkilidir"); SAM onler ama pahali ve yavas fuzeyle, elemani basina daha az. Bir
// gemi bir adettir ve birkac yakin savunma silahi tasir: kapasitesi dort ucaksavar esdegeri (duzeltme M-5; 0,6 iken gemi
// pratikte hic dusuremiyordu). Savas ucagi yalniz karsilama mesafesinde ve dusuk verimle. Bir savunma satirinin kapasitesi
// kapsadigi dalgalara buyuklukleriyle orantili bolunur. Normal catismada kapasite catisma boyunca tek butcedir: adim basina
// kapasite x (varsayilan adim sayisi / adim sayisi), dalga da kalan muhimmatin kalan adimlara bolunmesi oldugu icin dusurulen
// pay adim sayisindan bagimsizdir (duzeltme M-4; varsayilan 6 adimda carpan 1). Uzaktan vurusta her salvo ayri bir
// saldiridir, kapasite her salvoda tamdir. Muhimmatin direnci: hiz (dodgeFar) ve saglamlik (hp) onlemeyi azaltir; fuzeyle
// onleyene karsi tedbir de (evade)
export const KAMIKAZE_INTERCEPT = Object.freeze({ aa_gun: 1, manpads: 0.6, sam: 0.5, ship: 4, fighter: 0.15 });
// Ayni adimda ucaga ates etmis savunma satirinin kamikazeye kalan kapasite payi (duzeltme M-9): ayni silah iki ise birden
// tam kapasiteyle yetismez
export const KAMIKAZE_SHARED_FIRE = 0.5;
// Elektronik harp: yol ya da hedef karistirma alanindaysa J = en buyuk karistirma puani; guc = J/100 x (1 - karsi tedbir/100).
// Onlemeden sag cikanlarin KAMIKAZE_JAM_LOSS x guc kadari karistirilip duser, kalanin isabeti KAMIKAZE_JAM_ACC x guc azalir
export const KAMIKAZE_JAM_LOSS = 0.5;
export const KAMIKAZE_JAM_ACC = 0.3;

// --- SPEC-v40 3 (U1): roket ve fuze onleme (shared/combat-missiles.js) ---
// Cok namlulu roketatarin (katalogdaki balistik fuzeler de bu kategoridedir) ve fuze gemisinin yere ya da denize atisini, hedefi ya da
// yolu kapsayan hava savunmasi kamikazedeki doyma kuraliyla onler: onlenen pay = 1 - e^(-C/W). W adimda atilan, C savunmanin
// kapasitesi: sayi x tablo x kalite karekoku x hava onceligi x ates carpani (cephane, deneyim, denge airDefense) x denge
// missileDefense x gorme sansi. Adim basina W de C de ayni kaldigi icin pay adim sayisindan bagimsizdir. Oyun dengesi: onleyen SAM,
// ucaksavar ve gemidir (gemi kamikazedeki gibi dort esdeger); omuzdan atilan fuze ve savas ucagi yetismez. Top, havan, tank,
// tanksavar, denizalti ve ucak atisi bu kurala girmez
export const MISSILE_INTERCEPT = Object.freeze({ sam: 1, aa_gun: 1, ship: 4 });
// Bir elemanin adimda attigi sayilan atis (W'nin birimi ve rapordaki "atilan"): fuze gemisi tek fuze degil bir salvo atar
export const MISSILE_SALVO = Object.freeze({ rocket_artillery: 1, missile_ship: 4 });
// Gelen roket ve fuzenin gorulme zorlugu (gizlilik puani olcegi): kesfi 50 olan savunma yuzde 85, 70 ve ustu yuzde 95 gorur
export const MISSILE_STEALTH = 30;

// --- SPEC-v21 2: ucak gemisi (kategori carrier, ates bicimi carrier) ---
// Motor her gemi satiri icin bir hava grubu satiri kurar (shared/combat.js): sinifi ucak, ates bicimi air, menzili geminin
// menzili (muharebe yaricapi), onceligi geminin onceligi. Mevcut ucak kurallarinin hepsi ona isler: sorti plani, gorulme zari,
// SAM / ucaksavar / gemi atesi, karsilama ve it dalasi, hava ustunlugu, uzaktan atis, radar avi, cephane. Ucak sayisi gemi
// basina base + perCommand x komuta puani (0 puanda 6, 50'de 12, 100'de 18; tam sayiya yuvarlanir). Ucagin ates gucu
// PROFILES.carrier.power x hasar puani x carpan, dayanikliligi hp (savas ucagi kadar); karsi tedbir puani gemiyi ve ucaklarini
// fuzeden korur. Hava grubunun kaybi soyuttur: catisma icinde dusen ucak sonraki adimlarda ucmaz (gemi o kadar zayif vurur),
// ama tabloya, kayip oranina, kirilmaya, yok edilmeye, bilancoya ve haritaya girmez; gemi harcanmaz
export const CARRIER_WING = Object.freeze({ base: 6, perCommand: 0.12, hp: 10 });
// Geminin yakin savunmasi (kamikaze adimi): gemi yalniz kendisine dalan dalgayi onler (yolu bu kadar yakindan gecen dalga).
// Uzaktaki dalgayi hava grubu savas ucagi gibi karsilama mesafesinde onler
export const CARRIER_CIWS_KM = 1;
// Geminin yakin savunmasi kendisine dalan ucaga da ates eder (duzeltme M-7): yalniz hava hedefi, erisimi CARRIER_CIWS_KM, gucu
// hava grubundaki tek ucagin gucu x bu carpan (varsayilan puanlarda savas gemisinin ucaga atesi kadar: 25 x 0,8 = 40 x 0,5)
export const CARRIER_FLAK = 0.8;
// Geminin ag sensoru erisimi (duzeltme M-6): geminin radari ve erken uyari ucagi. Fuze gemisinin erisimi kadar; hava grubunun
// 600 km'lik muharebe yaricapi sensor erisimi degildir
export const CARRIER_SENSOR_KM = 150;

export const CAPTURE_SHARE = 0.6;
export const WOUNDED_SHARE = 0.6;
export const EQUIPMENT_CAPTURE_SHARE = 0.3;
export const TIMES = ['day', 'night'];
export const WEATHERS = ['clear', 'rain', 'fog', 'storm'];
// Gece: duz atis azalir, gozle kesif (MANPADS, ucaksavar, goz, pilot) gizlilige karsi puan kaybeder, uzaktan atis daha az isabet eder
export const NIGHT_EFFECTS = { direct: 0.75, visual: 15, standoff: 0.9 };
// sight: gorus payi carpani, fly: kalkabilen ucak payi
export const WEATHER_EFFECTS = {
  clear: {},
  rain: { indirect: 0.9, air: 0.85 },
  fog: { sight: 0.6, visual: 25, air: 0.8 },
  storm: { air: 0.5, fly: 0.5, indirect: 0.85 },
};

export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const pct = (v) => Math.round(v * 100);
export const decimalTr = (v) => String(v).replace('.', ',');
