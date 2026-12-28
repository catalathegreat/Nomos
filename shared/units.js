// Savas simulasyonu birlik kurallari (docs/SPEC-v5.md). Sunucu ve tarayici ayni dosyayi kullanir.
// Kurgusal MUN kriz simulasyonu: birlik adlari ve puanlari kullanicinin kendisi tarafindan verilir (sifirdan olusturma) ya
// da istege bagli hazir katalogdan (SPEC-v20; 1950-2026, Bati/Dogu, 24 kategori, ~950 kayit, public/data/katalog.json)
// oyun puanlariyla gelir ve sonradan degistirilebilir. Hicbir yerde gercek teknik veri yoktur; puanlarin olcusu
// docs/katalog/STANDART.md. Bu dosyada yalniz turlere gore hangi puanlarin sorulacagi ve varsayilan hedef onceligi vardir.

// Puanlar 0-100. label/labelEn arayuzde label() ile gosterilir.
export const UNIT_ATTRS = {
  health: { label: 'Can / dayanıklılık', labelEn: 'Health' },
  damage: { label: 'Hasar', labelEn: 'Damage' },
  speed: { label: 'Hız', labelEn: 'Speed' },
  defense: { label: 'Savunma', labelEn: 'Defense' },
  armor: { label: 'Zırh', labelEn: 'Armor' },
  accuracy: { label: 'İsabet', labelEn: 'Accuracy' },
  morale: { label: 'Moral / eğitim', labelEn: 'Morale / training' },
  concealment: { label: 'Gizlenme', labelEn: 'Concealment' },
  rateOfFire: { label: 'Atış hızı', labelEn: 'Rate of fire' },
  detection: { label: 'Keşif', labelEn: 'Detection' },
  maneuver: { label: 'Manevra', labelEn: 'Maneuverability' },
  stealth: { label: 'Gizlilik', labelEn: 'Stealth' },
  countermeasures: { label: 'Karşı tedbir', labelEn: 'Countermeasures' },
  // SPEC-v8 2. asama: karargahin komuta puani (kapsamindaki dost ikonlarin atesine katki)
  command: { label: 'Komuta', labelEn: 'Command' },
  // SPEC-v8 8: ikmal birliginin kapasitesi (kapsamindaki dost ikonlarin cephane harcamasini azaltir)
  capacity: { label: 'Kapasite', labelEn: 'Capacity' },
  // SPEC-v9 1.3: elektronik harp birliginin karistirma gucu (kapsamindaki dusman ag sensorlerinin kesfini dusurur)
  jamming: { label: 'Karıştırma', labelEn: 'Jamming' },
};

// Hedef sinifi: atis onceligi bunlara gore verilir
export const TARGET_CLASSES = {
  infantry: { label: 'Piyade', labelEn: 'Infantry' },
  vehicle: { label: 'Kara aracı', labelEn: 'Ground vehicle' },
  air: { label: 'Hava aracı', labelEn: 'Aircraft' },
  sea: { label: 'Deniz aracı', labelEn: 'Naval vessel' },
};

// Atis bicimi:
//   direct   : gorus hatti ister; temas halinde ya da menzil icinde (piyade, tank, ATGM, makineli)
//   indirect : gorus hatti istemez, menzil ister (topcu, havan, roketatar, fuze gemisi)
//   aa       : yalniz hava hedefine; hedefi gorebilmeli (SAM, MANPADS, ucaksavar)
//   air      : hava saldirisi; kesfedilip edilmedigi gizlilik/kesif karsilastirmasiyla belirlenir
//   sensor   : atis yapmaz, dost birliklere kesif saglar (radar)
//   command  : atis yapmaz, komuta alanindaki dost ikonlarin atesini artirir (karargah, SPEC-v8 2. asama)
//   support  : atis yapmaz, ikmal alanindaki dost ikonlarin cephane harcamasini azaltir (ikmal birligi, SPEC-v8 8)
//   jammer   : atis yapmaz, karistirma alanindaki dusman ag sensorlerinin kesfini dusurur (elektronik harp, SPEC-v9 1.3)
//   kamikaze : muhimmatin kendisi hedefe dalar ve harcanir; hava savunmasi ve karistirma ulasan sayiyi dusurur (SPEC-v21 1)
//   carrier  : gemi ates etmez; hava grubu menzildeki hedefe ucak gibi saldirir, hava savunmasi onu onler (SPEC-v21 2)
const a = (...keys) => keys;
const mk = (key, label, labelEn, group, targetClass, fire, rangeKm, attrs, weights, targets) => ({
  key, label, labelEn, group, targetClass, fire, rangeKm, attrs, weights, targets,
});

export const UNIT_GROUPS = [
  { key: 'land', label: 'Kara', labelEn: 'Land' },
  { key: 'support', label: 'Ateş desteği', labelEn: 'Fire support' },
  { key: 'airdef', label: 'Hava savunma ve keşif', labelEn: 'Air defense and sensors' },
  { key: 'air', label: 'Hava', labelEn: 'Air' },
  { key: 'sea', label: 'Deniz', labelEn: 'Naval' },
];

// weights: puanlarin carpani (savas degerindeki agirligi). targets: varsayilan hedef onceligi (0 = hic ates etmez).
export const UNIT_CATEGORIES = [
  mk('infantry', 'Piyade', 'Infantry', 'land', 'infantry', 'direct', 1,
    a('health', 'damage', 'speed', 'defense', 'morale', 'concealment'),
    { health: 1, damage: 1.2, speed: 0.5, defense: 1, morale: 1, concealment: 0.7 },
    { infantry: 1, vehicle: 0.15, air: 0.03, sea: 0 }),
  mk('militia', 'Milis', 'Militia', 'land', 'infantry', 'direct', 1,
    a('health', 'damage', 'speed', 'defense', 'morale', 'concealment'),
    { health: 1, damage: 1, speed: 0.5, defense: 0.8, morale: 1.2, concealment: 1 },
    { infantry: 1, vehicle: 0.1, air: 0.02, sea: 0 }),
  mk('special_forces', 'Özel kuvvetler', 'Special forces', 'land', 'infantry', 'direct', 1.5,
    a('health', 'damage', 'speed', 'defense', 'morale', 'concealment', 'accuracy'),
    { health: 1, damage: 1.3, speed: 0.7, defense: 1, morale: 1.2, concealment: 1.2, accuracy: 1 },
    { infantry: 1, vehicle: 0.3, air: 0.05, sea: 0 }),
  mk('machine_gun', 'Makineli tüfek / ağır makineli', 'Machine gun / heavy MG', 'land', 'infantry', 'direct', 1.8,
    a('health', 'damage', 'accuracy', 'rateOfFire', 'concealment'),
    { health: 0.7, damage: 1.2, accuracy: 0.8, rateOfFire: 1.2, concealment: 0.6 },
    { infantry: 1, vehicle: 0.05, air: 0.02, sea: 0 }),
  mk('atgm', 'Tanksavar füzesi (ATGM)', 'Anti-tank missile (ATGM)', 'land', 'infantry', 'direct', 4,
    a('health', 'damage', 'accuracy', 'concealment'),
    { health: 0.7, damage: 1.5, accuracy: 1.2, concealment: 0.8 },
    { infantry: 0.03, vehicle: 1, air: 0, sea: 0 }),
  mk('tank', 'Tank', 'Tank', 'land', 'vehicle', 'direct', 3,
    a('health', 'damage', 'armor', 'speed', 'accuracy', 'defense'),
    { health: 1, damage: 1.3, armor: 1.3, speed: 0.6, accuracy: 1, defense: 0.8 },
    { infantry: 0.7, vehicle: 1, air: 0.02, sea: 0 }),
  mk('ifv', 'Zırhlı personel / muharebe aracı', 'APC / IFV', 'land', 'vehicle', 'direct', 2,
    a('health', 'damage', 'armor', 'speed', 'accuracy'),
    { health: 1, damage: 0.9, armor: 0.9, speed: 0.8, accuracy: 0.8 },
    { infantry: 1, vehicle: 0.4, air: 0.03, sea: 0 }),
  mk('artillery', 'Obüs / topçu', 'Howitzer / artillery', 'support', 'vehicle', 'indirect', 30,
    a('health', 'damage', 'accuracy', 'rateOfFire', 'speed'),
    { health: 0.6, damage: 1.4, accuracy: 1, rateOfFire: 0.8, speed: 0.3 },
    { infantry: 1, vehicle: 0.6, air: 0, sea: 0.1 }),
  mk('mortar', 'Havan', 'Mortar', 'support', 'infantry', 'indirect', 7,
    a('health', 'damage', 'accuracy', 'rateOfFire', 'concealment'),
    { health: 0.6, damage: 1, accuracy: 0.8, rateOfFire: 1, concealment: 0.7 },
    { infantry: 1, vehicle: 0.3, air: 0, sea: 0 }),
  mk('rocket_artillery', 'Çok namlulu roketatar', 'Rocket artillery', 'support', 'vehicle', 'indirect', 45,
    a('health', 'damage', 'accuracy', 'rateOfFire', 'speed'),
    { health: 0.6, damage: 1.5, accuracy: 0.7, rateOfFire: 0.9, speed: 0.5 },
    { infantry: 1, vehicle: 0.7, air: 0, sea: 0.1 }),
  mk('manpads', 'Omuzdan atılan hava savunma (MANPADS)', 'MANPADS', 'airdef', 'infantry', 'aa', 5,
    a('health', 'damage', 'accuracy', 'detection', 'concealment'),
    { health: 0.6, damage: 1.2, accuracy: 1.2, detection: 0.6, concealment: 0.8 },
    { infantry: 0, vehicle: 0, air: 1, sea: 0 }),
  mk('aa_gun', 'Uçaksavar', 'Anti-aircraft gun', 'airdef', 'vehicle', 'aa', 4,
    a('health', 'damage', 'accuracy', 'rateOfFire', 'detection'),
    { health: 0.8, damage: 1, accuracy: 0.9, rateOfFire: 1.2, detection: 0.7 },
    { infantry: 0.05, vehicle: 0, air: 1, sea: 0 }),
  mk('sam', 'Hava savunma bataryası (SAM)', 'SAM battery', 'airdef', 'vehicle', 'aa', 60,
    a('health', 'damage', 'accuracy', 'detection', 'rateOfFire'),
    { health: 0.8, damage: 1.4, accuracy: 1.2, detection: 1.2, rateOfFire: 0.6 },
    { infantry: 0, vehicle: 0, air: 1, sea: 0 }),
  mk('radar', 'Radar', 'Radar', 'airdef', 'vehicle', 'sensor', 200,
    a('health', 'detection', 'concealment'),
    { health: 0.6, detection: 1.5, concealment: 0.5 },
    { infantry: 0, vehicle: 0, air: 0, sea: 0 }),
  mk('fighter', 'Savaş uçağı', 'Fighter / strike aircraft', 'air', 'air', 'air', 500,
    a('health', 'damage', 'speed', 'accuracy', 'maneuver', 'stealth', 'countermeasures'),
    { health: 0.7, damage: 1.2, speed: 0.8, accuracy: 1, maneuver: 1.2, stealth: 1.2, countermeasures: 0.9 },
    { infantry: 0.5, vehicle: 1, air: 1, sea: 0.7 }),
  mk('bomber', 'Bombardıman uçağı', 'Bomber', 'air', 'air', 'air', 1500,
    a('health', 'damage', 'speed', 'accuracy', 'maneuver', 'stealth', 'countermeasures'),
    { health: 0.9, damage: 1.6, speed: 0.5, accuracy: 0.9, maneuver: 0.5, stealth: 1.1, countermeasures: 0.8 },
    { infantry: 0.8, vehicle: 1, air: 0, sea: 0.6 }),
  mk('helicopter', 'Helikopter', 'Helicopter', 'air', 'air', 'air', 80,
    a('health', 'damage', 'speed', 'armor', 'accuracy', 'maneuver', 'stealth', 'countermeasures'),
    { health: 0.8, damage: 1.2, speed: 0.6, armor: 0.7, accuracy: 1, maneuver: 1, stealth: 0.7, countermeasures: 0.7 },
    { infantry: 0.7, vehicle: 1, air: 0.05, sea: 0.2 }),
  mk('drone', 'İHA / SİHA', 'Drone / UCAV', 'air', 'air', 'air', 150,
    a('health', 'damage', 'accuracy', 'maneuver', 'stealth', 'detection'),
    { health: 0.4, damage: 0.9, accuracy: 1.1, maneuver: 0.5, stealth: 1, detection: 1 },
    { infantry: 0.7, vehicle: 1, air: 0, sea: 0.3 }),
  mk('warship', 'Savaş gemisi', 'Warship', 'sea', 'sea', 'indirect', 25,
    a('health', 'damage', 'armor', 'speed', 'accuracy', 'detection', 'countermeasures'),
    { health: 1.2, damage: 1.2, armor: 1, speed: 0.5, accuracy: 1, detection: 1, countermeasures: 0.8 },
    { infantry: 0.3, vehicle: 0.4, air: 0.5, sea: 1 }),
  mk('missile_ship', 'Füze gemisi', 'Missile ship', 'sea', 'sea', 'indirect', 150,
    a('health', 'damage', 'armor', 'speed', 'accuracy', 'detection', 'countermeasures'),
    { health: 1, damage: 1.5, armor: 0.7, speed: 0.6, accuracy: 1.1, detection: 1, countermeasures: 0.8 },
    { infantry: 0.5, vehicle: 0.8, air: 0.3, sea: 1 }),
  mk('submarine', 'Denizaltı', 'Submarine', 'sea', 'sea', 'indirect', 40,
    a('health', 'damage', 'speed', 'accuracy', 'stealth'),
    { health: 0.9, damage: 1.4, speed: 0.4, accuracy: 1, stealth: 1.4 },
    { infantry: 0, vehicle: 0.05, air: 0, sea: 1 }),
  // --- Antik Ortakdeniz (200-100 M.O.): Roam ve Karthago kizilasi icin suret ve istatistik.
  mk('legionary', 'Lejyoner', 'Legionary (Roman heavy infantry)', 'land', 'infantry', 'direct', 0.05,
    a('health', 'damage', 'speed', 'defense', 'armor', 'morale'),
    { health: 1, damage: 1.3, speed: 0.4, defense: 1.3, armor: 0.9, morale: 1.2 },
    { infantry: 1, vehicle: 0.2, air: 0, sea: 0 }),
  mk('phalanx', 'Falanx / Hoplit', 'Phalanx / Hoplite (Greek heavy infantry)', 'land', 'infantry', 'direct', 0.05,
    a('health', 'damage', 'speed', 'defense', 'morale'),
    { health: 1.1, damage: 1, speed: 0.3, defense: 1.5, morale: 1 },
    { infantry: 1, vehicle: 0.1, air: 0, sea: 0 }),
  mk('war_elephant', 'Savaş Filo', 'War elephant (Carthage)', 'land', 'vehicle', 'direct', 0.03,
    a('health', 'damage', 'speed', 'armor', 'morale'),
    { health: 1.5, damage: 1.4, speed: 0.3, armor: 1.2, morale: 0.6 },
    { infantry: 1, vehicle: 0.9, air: 0, sea: 0 }),
  mk('light_cavalry', 'Hafif Süvari', 'Light cavalry (Numidian)', 'land', 'infantry', 'direct', 0.15,
    a('health', 'damage', 'speed', 'defense', 'morale', 'concealment'),
    { health: 0.7, damage: 0.9, speed: 1.1, defense: 0.7, morale: 0.9, concealment: 1 },
    { infantry: 0.8, vehicle: 0.1, air: 0, sea: 0 }),
  mk('heavy_cavalry', 'Ağır Süvari', 'Heavy cavalry', 'land', 'infantry', 'direct', 0.1,
    a('health', 'damage', 'speed', 'armor', 'defense', 'morale'),
    { health: 0.9, damage: 1.2, speed: 0.8, armor: 1, defense: 0.9, morale: 1 },
    { infantry: 1, vehicle: 0.5, air: 0, sea: 0 }),
  mk('slinger', 'Sapancı', 'Slinger / light skirmisher', 'land', 'infantry', 'direct', 0.2,
    a('health', 'damage', 'speed', 'accuracy', 'concealment'),
    { health: 0.5, damage: 0.8, speed: 0.7, accuracy: 0.9, concealment: 1.2 },
    { infantry: 1, vehicle: 0.05, air: 0, sea: 0 }),
  mk('siege_engine', 'Kuşaç Makinesi', 'Siege engine (ballista / catapult)', 'land', 'vehicle', 'direct', 0.08,
    a('health', 'damage', 'armor', 'accuracy'),
    { health: 0.5, damage: 1.3, armor: 0.6, accuracy: 1 },
    { infantry: 1, vehicle: 0.4, air: 0, sea: 0 }),
  mk('quinquereme', 'Künkerem', 'Quinquereme (Roman / Carthaginian galley)', 'sea', 'sea', 'direct', 0.05,
    a('health', 'damage', 'armor', 'speed', 'detection'),
    { health: 1, damage: 1.1, armor: 0.7, speed: 0.6, detection: 0.8 },
    { sea: 1, infantry: 0.3, vehicle: 0, air: 0 }),
  // SPEC-v8 2. asama: karargah. Listenin SONUNDA durur: rastgele test ureteclerinin pick(UNIT_CATEGORIES) dizisi eski
  // kategorilerde kaymasin. Menzil komuta alanidir; ates etmez, hedef olabilir
  mk('hq', 'Karargâh / komuta', 'Headquarters / command', 'land', 'vehicle', 'command', 50,
    a('health', 'defense', 'concealment', 'command'),
    { health: 0.6, defense: 0.8, concealment: 1, command: 1.5 },
    { infantry: 0, vehicle: 0, air: 0, sea: 0 }),
  // SPEC-v8 8: ikmal birligi. Karargahin ARKASINDA, listenin sonunda (ayni neden: ureteclerin dizisi kaymasin). Menzil ikmal
  // alanidir; ates etmez, hedef olabilir
  mk('logistics', 'İkmal / lojistik birliği', 'Logistics unit', 'land', 'vehicle', 'support', 30,
    a('health', 'concealment', 'capacity'),
    { health: 0.6, concealment: 0.8, capacity: 1.5 },
    { infantry: 0, vehicle: 0, air: 0, sea: 0 }),
  // SPEC-v9 1.3: elektronik harp. Ikmal birliginin ARKASINDA, listenin sonunda (ayni neden). Menzil karistirma alanidir; ates
  // etmez, hedef olabilir, radar avinda yayici sayilir
  mk('ew', 'Elektronik harp', 'Electronic warfare', 'airdef', 'vehicle', 'jammer', 80,
    a('health', 'concealment', 'jamming'),
    { health: 0.6, concealment: 0.8, jamming: 1.5 },
    { infantry: 0, vehicle: 0, air: 0, sea: 0 }),
  // SPEC-v21 1: kamikaze IHA (loitering munition). Elektronik harbin ARKASINDA, listenin sonunda (ayni neden: ureteclerin
  // dizisi kaymasin). Bir adet bir muhimmattir: saldirir ve harcanir. Menzil saldiri yaricapidir; countermeasures
  // karistirmaya (elektronik harp) dayanikliliktir. Ates bicimi 'kamikaze' (shared/combat.js kamikaze adimi)
  mk('loitering_munition', 'Kamikaze İHA', 'Kamikaze drone / loitering munition', 'air', 'air', 'kamikaze', 100,
    a('health', 'damage', 'speed', 'accuracy', 'stealth', 'countermeasures'),
    { damage: 1.5, accuracy: 1.2, stealth: 1, countermeasures: 0.8, speed: 0.6, health: 0.5 },
    { infantry: 0.4, vehicle: 1, air: 0, sea: 0.7 }),
  // SPEC-v21 2: ucak gemisi. Kamikaze IHA'nin ARKASINDA, listenin sonunda (ayni neden). Bir adet bir gemidir; hava grubu
  // ucak gibi saldirir (ates bicimi 'carrier', shared/combat.js hava grubu). Menzil hava grubunun muharebe yaricapidir;
  // damage hava grubunun vurus gucu, command hava grubunun buyuklugu ve sortisi. Gemi kendisi buyuk bir deniz hedefidir
  mk('carrier', 'Uçak gemisi', 'Aircraft carrier', 'sea', 'sea', 'carrier', 600,
    a('health', 'armor', 'damage', 'detection', 'countermeasures', 'speed', 'command'),
    { health: 1.3, damage: 1.4, detection: 1.2, armor: 0.8, countermeasures: 0.9, speed: 0.4, command: 1.0 },
    { infantry: 0.5, vehicle: 0.8, air: 1, sea: 1 }),
];

const BY_KEY = new Map(UNIT_CATEGORIES.map((c) => [c.key, c]));
export function unitCategory(key) { return BY_KEY.get(key) || null; }

// SPEC-v42 3.2: ikonun birlik kategorisi (katalog bu kategoriyle acilir, ikon koyarken birlik bu kategoriden onerilir). Tek esleme.
// Burada olmayan ikon (bina, not, us, kaza, My Maps ikonu) birlik sorulmadan konur, katalogu da suzulmeden acar
export const ICON_UNIT_CATEGORY = Object.freeze({
  'zm:infantry': 'infantry', 'zm:airborne': 'infantry', 'zm:mountain': 'infantry', 'zm:sniper': 'infantry', 'zm:militia': 'militia',
  'zm:special_forces': 'special_forces', 'zm:armor': 'tank', 'zm:mechanized': 'ifv', 'zm:artillery': 'artillery', 'zm:sp_artillery': 'artillery',
  'zm:rocket_artillery': 'rocket_artillery', 'zm:missile': 'rocket_artillery', 'zm:sam': 'sam', 'zm:air_defense': 'aa_gun', 'zm:radar': 'radar',
  'zm:ew': 'ew', 'zm:logistics': 'logistics', 'zm:hq': 'hq', 'zm:fighter': 'fighter', 'zm:bomber': 'bomber', 'zm:helicopter': 'helicopter',
  'zm:attack_helicopter': 'helicopter', 'zm:uav': 'drone', 'zm:kamikaze': 'loitering_munition', 'zm:carrier': 'carrier', 'zm:destroyer': 'warship',
  'zm:frigate': 'warship', 'zm:patrol_boat': 'missile_ship', 'zm:submarine': 'submarine',
  'zm:legionary': 'legionary', 'zm:hoplite': 'phalanx',
  'zm:numidian_cavalry': 'light_cavalry', 'zm:cavalry': 'heavy_cavalry',
  'zm:archer': 'slinger', 'zm:slinger': 'slinger', 'zm:javelin': 'slinger',
  'zm:elephant': 'war_elephant', 'zm:ballista': 'siege_engine', 'zm:catapult': 'siege_engine',
  'zm:quinquereme': 'quinquereme',
});
export function unitCategoryOfIcon(iconKey) {
  return Object.hasOwn(ICON_UNIT_CATEGORY, iconKey) ? ICON_UNIT_CATEGORY[iconKey] : '';
}

// SPEC-v42 3.3: "Kaç tane?" yongalari, kategoriye uygun. Yonga disi sayi ikonun Birlikler kartindan yazilir. standard: secili gelen
const COUNTS = {
  men: { list: [100, 300, 1000, 3000], standard: 300 },
  few: { list: [1, 2, 4, 8], standard: 1 },
  wing: { list: [6, 12, 24, 48], standard: 12 },
  many: { list: [10, 30, 60, 100], standard: 30 },
};
const COUNT_KIND = {
  infantry: 'men', militia: 'men', legionary: 'men', phalanx: 'men', war_elephant: 'few', light_cavalry: 'men', heavy_cavalry: 'men', slinger: 'men', siege_engine: 'few', quinquereme: 'few', sam: 'few', radar: 'few', ew: 'few', hq: 'few', logistics: 'few', warship: 'few', missile_ship: 'few',
  submarine: 'few', carrier: 'few', fighter: 'wing', bomber: 'wing', helicopter: 'wing',
};
export function unitCountChoices(categoryKey) {
  return COUNTS[COUNT_KIND[categoryKey] || 'many'];
}

// Faction iliskileri. Renkten bagimsizdir: renk yine yalniz renktir (SPEC-v2 B).
export const RELATIONS = [
  { key: 'ally', label: 'Dost', labelEn: 'Ally' },
  { key: 'neutral', label: 'Tarafsız', labelEn: 'Neutral' },
  { key: 'ceasefire', label: 'Ateşkes', labelEn: 'Ceasefire' },
  { key: 'hostile', label: 'Düşman', labelEn: 'Hostile' },
];
export const DEFAULT_RELATION = 'neutral';

// Iki faction icin siradan bagimsiz anahtar
export function relationKey(a1, b1) {
  return a1 < b1 ? `${a1}|${b1}` : `${b1}|${a1}`;
}

export function relationOf(relations, a1, b1) {
  if (a1 === b1) return 'ally';
  return (relations && relations[relationKey(a1, b1)]) || DEFAULT_RELATION;
}

// Catisma tur sayisi (SPEC-v5 3). Tek kaynak: motor (combat.js disa aktarir), sunucu ve "Catisma baslat" penceresi buradan okur
export const MIN_ROUNDS = 1;
export const DEFAULT_ROUNDS = 6;
export const MAX_ROUNDS = 20;

export const POSTURES = [
  { key: 'attack', label: 'Taarruz', labelEn: 'Attack' },
  { key: 'defend', label: 'Savunma', labelEn: 'Defend' },
  // 'Tahkimli' degil: inspector'daki kalici Tahkimat (siper, savunma agi) ile karisiyordu (v6-arayuz bulgu 7)
  { key: 'dug_in', label: 'Mevzide', labelEn: 'Dug in' },
];

// Birlik turu kartinin savas degeri: puanlarin carpanla agirlikli ortalamasi x birlik carpani (0-100 olcegi x carpan).
export function combatValue(unitType) {
  const cat = unitType ? unitCategory(unitType.category) : null;
  if (!cat) return 0;
  let sum = 0;
  let wsum = 0;
  for (const k of cat.attrs) {
    const w = cat.weights[k] || 1;
    const v = Number(unitType.scores && unitType.scores[k]);
    sum += w * (Number.isFinite(v) ? v : 50);
    wsum += w;
  }
  const mult = Number.isFinite(unitType.multiplier) ? unitType.multiplier : 1;
  return wsum ? Math.round((sum / wsum) * mult * 10) / 10 : 0;
}

// Yeni birlik turu icin baslangic puanlari
export function defaultScores(categoryKey) {
  const cat = unitCategory(categoryKey);
  const out = {};
  if (cat) for (const k of cat.attrs) out[k] = cat.key === 'militia' ? 38 : 50; // SPEC-v46 (SA-20): milis duzenli piyadenin altinda dogar
  return out;
}
