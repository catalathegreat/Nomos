// Uzaktan vurus plani (docs/SPEC-v5.md 7). Saf fonksiyon: sunucu motor girdisini, istemci pencere onizlemesini ayni koddan kurar,
// ikisi kimin ateş edecegi konusunda ayrismaz. Motor bu dosyadan ucus yolu olcusunu ve denge ayarlarini (SPEC-v6) alir.
import { relationOf, unitCategory } from './units.js';
import { EMBARK_CATEGORIES, launchedOf, withSorties } from './airwing.js';

// Catisma baslatmadan vurabilen agir birlikler. Havan ve MANPADS bilerek yok: onlar normal catismada kalir. SPEC-v21: kamikaze
// IHA da vurur ("Kamikaze saldırısı"); muhimmat hedefe kadar ucar, kisa menzilli hava savunmasi da onler. SPEC-v21 2: ucak
// gemisinin hava grubu ucak gibi vurur ("Uçak gemisi hava saldırısı"), ucus yolundaki hava savunmasi onu onler
export const STRIKE_CATEGORIES = new Set(['artillery', 'rocket_artillery', 'warship', 'missile_ship', 'fighter', 'bomber', 'loitering_munition',
  'carrier']);
// SPEC-v46 O9 (denge realWar 1 iken). Denizalti da uzaktan vurur, yalniz denizdeki hedefe ve birliksiz tesise ya da yerlesime. Hedefin ve
// COUNTER_KM icindeki dostlarinin topcusu, roketatari ve gemisi menzilindeki vuran kara ve deniz ikonuna karsi ates acar (shared/combat-real.js)
export const SEA_STRIKE_CATEGORY = 'submarine';
export const COUNTER_CATEGORIES = new Set(['artillery', 'rocket_artillery', 'warship', 'missile_ship']);
export const COUNTER_KM = 15;
// SPEC-v49 S-2: karsi ates yalniz yerden ya da denizden atan ikona acilir (topcu, roketatar, gemi topu ve fuzesi: dolayli ates satiri). Ucakla,
// hava grubuyla ya da kamikazeyle vuran ikonun ussundeki radar ve gemi hedef olmaz. cats: ikonun vurusa giren satirlarinin kategorileri;
// plan (strikePlan) ve motor (shared/combat.js) ayni kurali buradan okur
export const drawsCounterFire = (cats) => cats.some((c) => !!c && c.fire === 'indirect');
export const STRIKE_SALVOS_MAX = 3;
export const STRIKE_SALVOS_DEFAULT = 1;
// Ucak iki bicimde saldirir. Uzaktan: hedefe bu kadar kala fuze ve gudumlu bomba birakir, yuksekten ucar; MANPADS ve ucaksavar
// ulasamaz, uzun menzilli SAM ulasir, isabet ucagin isabet puanina baglidir. Yakindan: hedefin ustune gelir, tam isabet, kisa menzilli savunma da ates eder
export const STANDOFF_KM = 40;
const STANDOFF_HIT_MIN = 0.6;
// Uzaktan atisin verimi: isabet puani 0'da yuzde 60, 50'de yuzde 80, 100'de tam. Gudumlu silah iyi ucakta yakin atistan geri kalmaz
export const standoffHit = (accuracy) => STANDOFF_HIT_MIN + ((1 - STANDOFF_HIT_MIN) * Math.max(0, Math.min(100, accuracy))) / 100;
// Radar avi: ucak radar ve SAM'i arar, daha uzaktan atar, ates once radara sonra SAM'a gider. Radar fuzesi yayin yapmayan
// birlige zayiftir: radar ve SAM disindaki satirlara etkisi yariya iner
export const SEAD_KM = 70;
export const SEAD_RADAR_WEIGHT = 150;
export const SEAD_WEIGHT = 20;
export const SEAD_GROUND_HIT = 0.5;
// Bolgedeki dusman savas ucaklari ucusu bu mesafede karsilar; menzili kisaysa menzilinde
export const INTERCEPT_KM = 200;

// Denge ayarlari (docs/SPEC-v6.md 1, oturum kokunde balance). Kriz Masasi ekrandan degistirir; motor, plan ve sivil tahmin
// ayni degerleri kullanir. Varsayilanlar bugunku sabitlerdir: balance verilmeyen cagri eskisinin aynisini verir.
export const DEFAULT_BALANCE = Object.freeze({
  lossRate: 1, airDefense: 1, standoffKm: STANDOFF_KM, seadKm: SEAD_KM, interceptKm: INTERCEPT_KM, trench: 0.25, network: 0.4,
  civilian: 1, ammoUse: 1,
  // Gelistirme plani 16: storm firtinanin etki gucu (1 bugunku, 0 etkisiz, 1,5 daha sert); civilianVolume buyuk
  // bombardimanda sivil kaybin ates gucuyle artmasi (0 bugunku: belli bir yerden sonra artmaz; 1 ates gucuyle orantili)
  storm: 1, civilianVolume: 0,
  // SPEC-v8 2: cohesion moral, deneyim, ikmal, tahkimat ve durusun kirilma esigine etkisi (0 bugunku: herkes %60'ta kirilir);
  // veteranRule deneyim kurali (0 bugunku; 1 ates almadan deneyim kazanilmaz, kirilan yan kazanmaz). Tam sayi
  cohesion: 0, veteranRule: 0,
  // SPEC-v8 8 (ogle turu): fortOnAttack taarruzdaki yanin tahkimat payi (1 bugunku), combinedArms birlesik silahlar (0 bugunku),
  // supplyRange ikmalin ikmal birligi kapsamina baglanmasi (0 bugunku, tam sayi; sunucu kurali), repairDays onarim suresi, gun
  // (0 hemen, tam sayi; sunucu kurali)
  fortOnAttack: 1, combinedArms: 0, supplyRange: 0, repairDays: 0,
  // SPEC-v9 1 (aksam turu): airSuperiority normal catismada hava ustunlugu (0 bugunku, tam sayi; motor), woundedReturn yaralilarin
  // birlige donen payi (0 bugunku; sunucu kurali, battle:apply)
  airSuperiority: 0, woundedReturn: 0,
  // SPEC-v12 3.3: seaBlocks "Deniz dogrudan atesi keser" (0 bugunku: motor suyu engel saymaz; 1 iken aralarinda 2 km'den
  // uzun su olan kara ikonlari birbirine dogrudan ates edemez, karadaki gemi ates edemez). Tam sayi; motor
  seaBlocks: 0,
  // SPEC-v21: kamikazeDefense hava savunmasinin kamikaze IHA onleme kapasitesi carpani (1 tablo degeri; 0 hic onlemez, 3 uc kat).
  // Kamikaze satiri olmayan catismada hic islemez; motor
  kamikazeDefense: 1,
  // SPEC-v36 4: facilityDamage savasta tesislere otomatik hasar carpani (1 varsayilan; 0 kapatir, 3 uc kat): sunucunun rapor adimi
  // (shared/facility-damage.js) ve uzaktan vurusta tesis hedefi. Motor yalniz ozetin yikim yuzdesinde okur (SPEC-v49 S-8)
  facilityDamage: 1,
  // SPEC-v40 3 (U1): missileDefense hava savunmasinin roket ve fuze onleme kapasitesi carpani (1 tablo degeri; 0 hic onlemez, rapor
  // eskisiyle bayt bayt ayni; 3 uc kat). Motor ve vurus plani
  missileDefense: 1,
  // SPEC-v41 0: "Savaşın ülkelere etkisi": kayip, ordu ve ulkeler arasi baglarin ulke durumundaki paylarini carpar (0 hicbiri islemez,
  // 1 hazir). Motor okumaz: shared/world-inputs.js impactOf
  economyImpact: 1,
  // SPEC-v44 1.5: siegeDrain ikmal hatti kesik birligin oyun tarihiyle erimesi (0 kapali; 1 yeni komitenin degeri). shared/siege.js
  siegeDrain: 0,
  // SPEC-v46: spotShare (Y10) ucaga ve denizaltiya zar atilmaz, ates gorulen pay kadar isler; realWar (O8, O9, Y11) "gerçekçi savaş" kurallari
  // (shared/combat-real.js, civil.js, facility-damage.js). Ikisi de 0 iken sonuc eski surumle bayt bayt ayni. Tam sayi
  spotShare: 0, realWar: 0,
});
export const BALANCE_LIMITS = Object.freeze({
  lossRate: [0.25, 3], airDefense: [0.25, 3], standoffKm: [10, 150], seadKm: [20, 200], interceptKm: [20, 600], trench: [0, 0.6],
  network: [0, 0.8], civilian: [0, 3], ammoUse: [0, 3], storm: [0, 1.5], civilianVolume: [0, 1], cohesion: [0, 2], veteranRule: [0, 1],
  fortOnAttack: [0, 1], combinedArms: [0, 1], supplyRange: [0, 1], repairDays: [0, 365], airSuperiority: [0, 1], woundedReturn: [0, 1],
  seaBlocks: [0, 1], kamikazeDefense: [0, 3], facilityDamage: [0, 3], missileDefense: [0, 3], economyImpact: [0, 2], siegeDrain: [0, 3],
  spotShare: [0, 1], realWar: [0, 1],
});
// Ara degeri olmayan anahtarlar: en yakin tam sayiya iner (sema kopyasi da ayni kurali uygular)
export const BALANCE_INTEGER = Object.freeze(['veteranRule', 'supplyRange', 'repairDays', 'airSuperiority', 'seaBlocks', 'spotShare', 'realWar']);

// Eksik ya da gecersiz alan varsayilana doner, sayi sinira cekilir. Bilinmeyen alan atilir
export function normalizeBalance(raw) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const out = {};
  for (const [key, [lo, hi]] of Object.entries(BALANCE_LIMITS)) {
    const v = typeof src[key] === 'number' ? src[key] : NaN;
    out[key] = Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : DEFAULT_BALANCE[key];
    if (BALANCE_INTEGER.includes(key)) out[key] = Math.round(out[key]);
  }
  return out;
}

export const releaseKm = (approach, balance) => {
  const b = balance ? normalizeBalance(balance) : DEFAULT_BALANCE;
  return approach === 'sead' ? b.seadKm : b.standoffKm;
};
// SPEC-v9 1.3: elektronik harp birligi (ates bicimi jammer) de yayicidir; radar avi onu radar gibi arar
export const isEmitter = (cat) => cat.fire === 'sensor' || cat.fire === 'jammer' || cat.key === 'sam';
export const isShortRangeAirDefense = (key) => key === 'manpads' || key === 'aa_gun';
// Hedefe bu kadar yakin dost birlik gozcu sayilir. Motorun temas mesafesi (combat.js CONTACT_KM) bu sabittir
export const OBSERVER_KM = 15;

// Dunya yaricapi ve iki nokta arasi km (haversine). Tek kaynak: motor, istihbarat, sivil tahmin ve istemci buradan alir
export const EARTH_RADIUS_KM = 6371;
const RAD = Math.PI / 180;

function pointOf(item) {
  const c = item && item.geometry && item.geometry.coordinates;
  return Array.isArray(c) && Number.isFinite(c[0]) && Number.isFinite(c[1]) ? { lat: c[1], lng: c[0] } : null;
}

export function haversineKm(a, b) {
  const dLat = (b.lat - a.lat) * RAD;
  const dLng = (b.lng - a.lng) * RAD;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}
const kmBetween = haversineKm;

const unitVector = (p) => {
  const lat = p.lat * RAD;
  const lng = p.lng * RAD;
  return [Math.cos(lat) * Math.cos(lng), Math.cos(lat) * Math.sin(lng), Math.sin(lat)];
};
const dotOf = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const crossOf = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

// Noktanin from-to uçus yoluna (buyuk daire yayi) en yakin uzakligi (km). Birim vektorle olcer: 180. boylami ve dunya kopyalarini
// gecen yol da dogru cikar
export function kmToRoute(point, from, to) {
  const a = unitVector(from);
  const b = unitVector(to);
  const p = unitVector(point);
  const ends = Math.min(kmBetween(point, from), kmBetween(point, to));
  const n = crossOf(a, b);
  const len = Math.hypot(...n);
  if (len < 1e-9) return ends;
  const normal = n.map((v) => v / len);
  const side = dotOf(p, normal);
  const foot = p.map((v, i) => v - side * normal[i]); // noktanin yolun duzlemindeki izi
  const onArc = dotOf(crossOf(a, foot), normal) >= 0 && dotOf(crossOf(foot, b), normal) >= 0;
  return onArc ? EARTH_RADIUS_KM * Math.abs(Math.asin(Math.max(-1, Math.min(1, side)))) : ends;
}

// Uzaktan atista ucagin dondugu nokta: ucus yolunun (buyuk daire yayi) uzerinde, hedefe gercekten STANDOFF_KM kala. Us daha
// yakindaysa ucak ussunden atar. Yay uzerindeki nokta birim vektorlerin kuresel aradegerlemesiyle (slerp) bulunur; donen boylam
// ussun dunya kopyasinda kalir (istemci animasyonu ussun kopyasindan cizer)
export function releasePoint(from, to, standoffKm = STANDOFF_KM) {
  const km = kmBetween(from, to);
  if (km <= standoffKm) return from;
  const k = 1 - standoffKm / km;
  const wrap = (d) => (((d % 360) + 540) % 360) - 180;
  const arc = km / EARTH_RADIUS_KM;
  const sinArc = Math.sin(arc);
  // Karsit noktalar arasinda yol tanimsiz: duz aradegerleme
  if (sinArc < 1e-9) return { lat: from.lat + (to.lat - from.lat) * k, lng: from.lng + wrap(to.lng - from.lng) * k };
  const a = unitVector(from);
  const b = unitVector(to);
  const wa = Math.sin((1 - k) * arc) / sinArc;
  const wb = Math.sin(k * arc) / sinArc;
  const p = a.map((v, i) => wa * v + wb * b[i]);
  return { lat: Math.asin(Math.max(-1, Math.min(1, p[2]))) / RAD, lng: from.lng + wrap(Math.atan2(p[1], p[0]) / RAD - from.lng) };
}

const rangeOf = (type, cat) => (Number.isFinite(type.rangeKm) && type.rangeKm >= 0 ? type.rangeKm : cat.rangeKm);

// Motorun buildLine'iyle ayni kural: kartta oncelik yazildiysa o, yoksa kategorinin onceligi
function airPriority(type, cat) {
  const v = type.targets ? Number(type.targets.air) : NaN;
  return Number.isFinite(v) && v >= 0 ? v : cat.targets.air;
}

// Yerdeki hedefe gelen ucaga ates edebilen satir: hava savunmasi ve hava onceligi olan gemi
export function interceptsAir(cat, airPri) {
  return airPri > 0 && (cat.fire === 'aa' || cat.targetClass === 'sea');
}

// SPEC-v40 3 (U1): atisini hava savunmasinin onleyebildigi kategoriler (roketatar kategorisi katalogdaki balistik fuzeleri de tasir)
// ve roket ile fuzeyi onleyebilen satir: hava onceligi olan SAM, ucaksavar ve gemi. Omuzdan atilan fuze ve savas ucagi onlemez
export const MISSILE_CATEGORIES = new Set(['rocket_artillery', 'missile_ship']);
export function interceptsMissile(cat, airPri) {
  return airPri > 0 && (cat.key === 'sam' || cat.key === 'aa_gun' || cat.targetClass === 'sea');
}

// Bolgeden kalkip ucusu karsilayan satir: hava onceligi olan savas ucagi. SPEC-v21 2: ucak gemisinin hava grubu da (motor
// onu karsilama mesafesinde savas ucagi gibi kaldirir)
export function canIntercept(cat, airPri) {
  return (cat.key === 'fighter' || cat.key === 'carrier') && airPri > 0;
}

// SPEC-v22: hava grubu tanimli ucak gemisi satiri embarked tasir (sel: sorti secimi, shared/airwing.js withSorties)
function rowsOf(item, types, sel = null) {
  const out = [];
  for (const row of (item && item.forces) || []) {
    const type = types.get(row.typeId);
    const cat = type ? unitCategory(type.category) : null;
    if (cat && row.count > 0) out.push({ typeId: row.typeId, count: row.count, type, cat, ...(Array.isArray(row.embarked) ? { embarked: row.embarked } : {}) });
  }
  return out.some((r) => r.embarked) ? withSorties(out, sel) : out;
}

const plain = (rows) => rows.map(({ typeId, count, embarked }) => (embarked ? { typeId, count, embarked } : { typeId, count }));

// SPEC-v22: gemiden kalkacak hava araclari (gecerli tur, kalkan sayi > 0): [{ type, cat }]
function launching(r, types) {
  const out = [];
  for (const e of r.embarked || []) {
    const type = launchedOf(e) > 0 ? types.get(e.typeId) : null;
    const cat = type ? unitCategory(type.category) : null;
    if (cat && EMBARK_CATEGORIES.includes(cat.key)) out.push({ type, cat });
  }
  return out;
}
// Hava grubu tanimli gemi: vurus menzili kalkan hava araclarinin en uzunu (hic yoksa -1: vuramaz). Soyut hava grubunda kartin menzili
const embarkedOn = (r) => r.cat.key === 'carrier' && Array.isArray(r.embarked);
const strikeRangeOf = (r, types) => (embarkedOn(r)
  ? launching(r, types).reduce((m, x) => Math.max(m, rangeOf(x.type, x.cat)), -1) : rangeOf(r.type, r.cat));
// Geminin yakin savunmasinin erisimi (shared/combat-tables.js CARRIER_CIWS_KM ile ayni): hava grubunda savas ucagi kalkmayan gemi
// ucusu yalniz bu kadar yakindan gecerse onler
const CARRIER_CIWS_REACH_KM = 1;

// Cephanesi bitmis ikon (SPEC-v6 2, motorun ammoFactor kurali): cephane 0'da fuze, mermi ve ucak kullanan satir ates etmez,
// ucak kalkmaz. Vurucu ve hava savunma satirlarinin hepsi bu turdendir (dogrudan atisli satir buraya girmez)
const outOfAmmo = (item) => typeof item.ammo === 'number' && Number.isFinite(item.ammo) && item.ammo <= 0;

// Motorun sensorRole 'network' kurali: radar, SAM, kendi kesfi olan gemi. Cephanesiz hava savunma ikonu bunlarla gormeye devam
// eder; MANPADS, ucaksavar ve kalkmayan ucak hicbir sey yapmaz
function networkSensor(r) {
  if (r.cat.fire === 'sensor' || r.cat.key === 'sam') return true;
  if (r.cat.key === 'manpads' || r.cat.key === 'aa_gun' || !r.cat.attrs.includes('detection')) return false;
  const v = Number(r.type.scores && r.type.scores.detection);
  return (Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : 50) > 0;
}

const strikes = (cat, bal) => STRIKE_CATEGORIES.has(cat.key) || (bal.realWar >= 1 && cat.key === SEA_STRIKE_CATEGORY);
export function canStrikeWith(item, unitTypes, balance = null) {
  const types = new Map((unitTypes || []).map((u) => [u.id, u]));
  const bal = normalizeBalance(balance);
  return rowsOf(item, types).some((r) => strikes(r.cat, bal) && strikeRangeOf(r, types) >= 0);
}

// SPEC-v46 O9: denizaltinin vurabilecegi hedef: denizde birligi olan ya da hic birligi olmayan (tesis, yerlesim) ikon
const seaTarget = (item, types) => { const rows = rowsOf(item, types); return !rows.length || rows.some((r) => r.cat.targetClass === 'sea'); };

// items: harita ikonlari. Donen:
//   shooters  [{ item, rows, strikeRows, reachKm, outOfRange, dry? }]: rows motora gider (menzildeki vurucu satirlar + radar);
//             dry: ikonun cephanesi 0, motor bu ikonla ates etmez
//   defenders [{ item, rows, fighters, dry?, counterOnly? }]: hedef ikon disinda ucus yolunu kapsayan dusman hava savunmasi, radar ve onleme
//             ucaklari. Cephanesi 0 olan ikonun onleme ucagi, MANPADS ve ucaksavari listeye girmez (motor kurali)
//   observers [{ item, rows }]: vurusu hedefe yonelten dost birlikler, ates etmez, vurulmaz
//   guard     [{ typeId, count }]: hedefin bu vurusa ates edebilen kendi hava savunmasi (yalniz doluyken)
//   counters  [ikon]: vuranlara karsi ates acacak ikonlar, hedef dahil (denge realWar 1 iken; alan yalniz doluyken). Hedef disindakilerin
//             satirlari ve vurani goren radar defenders'a da girer (cephanesi bitmis olan ates etmez)
// Vuranda seaOnly: denizaltisi var ama hedef karada
// balance: denge ayarlari (SPEC-v6); uzaktan atis, radar avi ve onleme mesafeleri buradan gelir, motorla ayni deger
// sorties: SPEC-v22 sorti secimi ({ [itemId]: { [gemiTuruId]: { [turId]: n } } }, shared/airwing.js checkSorties); verilmezse hepsi kalkar
export function strikePlan({ items, unitTypes, relations, shooterIds, targetId, approach = 'standoff', balance = null, sorties = null }) {
  const standoff = approach !== 'close';
  const bal = normalizeBalance(balance);
  const types = new Map((unitTypes || []).map((u) => [u.id, u]));
  const byId = new Map((items || []).map((it) => [it.id, it]));
  const target = byId.get(targetId) || null;
  const to = pointOf(target);
  const real = bal.realWar >= 1;
  const landTarget = real && !!target && !seaTarget(target, types);
  const routes = [];
  const kamikazeRoutes = []; // SPEC-v21: kamikaze muhimmati hedefe kadar ucar (uzaktan atis yok, kisa menzilli savunma ulasir)
  const missileRoutes = []; // SPEC-v40 3: roket ve fuze hedefe kadar ucar; denge 0 iken plan eskisiyle ayni
  const shooters = [];
  for (const id of shooterIds || []) {
    const item = byId.get(id);
    if (!item) continue;
    const from = pointOf(item);
    const rows = rowsOf(item, types, sorties && sorties[id]);
    // SPEC-v22: hava grubu tanimli gemide kalkacak hava araci yoksa gemi vurucu degildir
    const capable = rows.filter((r) => strikes(r.cat, bal) && !(landTarget && r.cat.key === SEA_STRIKE_CATEGORY) && strikeRangeOf(r, types) >= 0);
    const dist = to ? (from ? kmBetween(from, to) : Infinity) : null;
    const strikeRows = capable.filter((r) => dist === null || dist <= strikeRangeOf(r, types));
    // SPEC-v21 2: ucak gemisinin hava grubu ucak gibi ucar (uzaktan atis ya da yakindan saldiri ayni kurallar)
    if (from && to && strikeRows.some((r) => r.cat.fire === 'air' || r.cat.fire === 'carrier')) routes.push(from);
    if (from && to && strikeRows.some((r) => r.cat.fire === 'kamikaze')) kamikazeRoutes.push(from);
    if (bal.missileDefense > 0 && from && to && strikeRows.some((r) => MISSILE_CATEGORIES.has(r.cat.key))) missileRoutes.push(from);
    shooters.push({
      item,
      rows: plain([...strikeRows, ...rows.filter((r) => r.cat.fire === 'sensor')]),
      strikeRows: plain(strikeRows),
      reachKm: capable.reduce((m, r) => Math.max(m, strikeRangeOf(r, types)), 0),
      outOfRange: !!to && capable.length > 0 && !strikeRows.length,
      ...(landTarget && !capable.length && rows.some((r) => r.cat.key === SEA_STRIKE_CATEGORY) ? { seaOnly: true } : {}),
      // motor bu ikonla ates etmez: pencere bastan soyler. Kamikaze cephane kullanmaz (muhimmatin kendisidir)
      ...(strikeRows.some((r) => r.cat.fire !== 'kamikaze') && outOfAmmo(item) ? { dry: true } : {}),
    });
  }
  const defenders = [];
  const observers = [];
  if (!to) return { shooters, defenders, observers };
  // at noktasindaki satir (erisimi reach) ucusun ya da kamikazenin yolunu; roket ve fuzenin yolunu kapsiyor mu. Uzaktan atan ucaga kisa
  // menzilli savunma ulasamaz; savas ucagi rokete kalkmaz
  const onFlight = (r, at, reach) => (!(standoff && isShortRangeAirDefense(r.cat.key))
    && routes.some((from) => kmToRoute(at, from, standoff ? releasePoint(from, to, releaseKm(approach, bal)) : to) <= reach))
    || kamikazeRoutes.some((from) => kmToRoute(at, from, to) <= reach);
  const onMissile = (r, at) => missileRoutes.length > 0 && (r.cat.fire === 'sensor' || interceptsMissile(r.cat, airPriority(r.type, r.cat)))
    && missileRoutes.some((from) => kmToRoute(at, from, to) <= (r.cat.key === 'carrier' ? CARRIER_CIWS_REACH_KM : rangeOf(r.type, r.cat)));
  // SPEC-v49 S-11: hedefin kendi hava savunmasi (yerdeki ucagi ve hava grubu kalkmaz; cephanesi bitmisse ates etmez)
  const guard = outOfAmmo(target) ? [] : rowsOf(target, types).filter((r) => interceptsAir(r.cat, airPriority(r.type, r.cat))
    && (onFlight(r, to, r.cat.key === 'carrier' ? CARRIER_CIWS_REACH_KM : rangeOf(r.type, r.cat)) || onMissile(r, to)));
  const mine = new Set(shooters.map((x) => x.item.factionId));
  const taken = new Set([targetId, ...shooters.map((x) => x.item.id)]);
  const friendly = (f) => mine.has(f) || [...mine].some((m) => relationOf(relations, m, f) === 'ally');
  // SPEC-v46 O9: karadan ya da denizden vuran ikonlarin yeri ve onlara menzili yeten satir (ucak ve kamikaze ussunde aranmaz)
  const guns = real ? shooters.filter((x) => drawsCounterFire(x.strikeRows.map((r) => unitCategory(types.get(r.typeId).category)))).map((x) => pointOf(x.item)).filter(Boolean) : [];
  const answers = (r, at) => COUNTER_CATEGORIES.has(r.cat.key) && guns.some((g) => kmBetween(at, g) <= rangeOf(r.type, r.cat));
  const counters = [];
  if (guns.length && !outOfAmmo(target) && rowsOf(target, types).some((r) => answers(r, to))) counters.push(target);
  const hostile = (f) => !mine.has(f) && (f === target.factionId || [...mine].some((m) => relationOf(relations, m, f) === 'hostile'));
  for (const item of items || []) {
    const at = pointOf(item);
    if (taken.has(item.id) || !at || !item.factionId) continue;
    const rows = rowsOf(item, types, sorties && sorties[item.id]);
    if (hostile(item.factionId)) {
      // SPEC-v22: hava grubu tanimli gemide karsilayan yalniz kalkan savas ucaklaridir (havaya onceligi olan); erisim onlarin
      // en uzun menzili, karsilama mesafesiyle sinirli. Savas ucagi kalkmayan gemi ucusu yakin savunmasiyla onler
      const wingFighters = (r) => launching(r, types).filter((x) => x.cat.key === 'fighter' && airPriority(x.type, x.cat) > 0);
      const fighter = (r) => (embarkedOn(r) ? wingFighters(r).length > 0 : canIntercept(r.cat, airPriority(r.type, r.cat)));
      const reach = (r) => {
        if (!embarkedOn(r)) return fighter(r) ? Math.min(rangeOf(r.type, r.cat), bal.interceptKm) : rangeOf(r.type, r.cat);
        const far = wingFighters(r).reduce((m, x) => Math.max(m, rangeOf(x.type, x.cat)), 0);
        return far > 0 ? Math.min(far, bal.interceptKm) : CARRIER_CIWS_REACH_KM;
      };
      const covers = (r) => onFlight(r, at, reach(r)) || onMissile(r, at);
      // SPEC-v21: kamikaze yolunu kapsayan dusman elektronik harbi de motora gider (muhimmati karistirir)
      const jams = (r) => kamikazeRoutes.length > 0 && r.cat.fire === 'jammer';
      let screen = rows.filter((r) => (r.cat.fire === 'sensor' || interceptsAir(r.cat, airPriority(r.type, r.cat)) || fighter(r) || jams(r)) && covers(r));
      // Cephanesiz ikon: onleme ucagi kalkmaz, MANPADS ve ucaksavar ates etmez; motora yalniz gormeye devam eden satirlar gider.
      // dry: kalan satirlardan biri (SAM, gemi) ates edebilecekken cephanesi yuzunden etmeyecek
      const dry = outOfAmmo(item);
      if (dry) screen = screen.filter((r) => networkSensor(r) || jams(r)); // elektronik harp cephane kullanmaz
      const counterOnly = !screen.length; // ucus yolunu ya da atisin yolunu kapsamiyor
      if (guns.length && kmBetween(at, to) <= COUNTER_KM) {
        const back = dry ? [] : rows.filter((r) => answers(r, at));
        if (back.length) counters.push(item);
        const eyes = rows.filter((r) => r.cat.fire === 'sensor' && guns.some((g) => kmBetween(at, g) <= rangeOf(r.type, r.cat)));
        if (back.length || eyes.length) screen = rows.filter((r) => screen.includes(r) || back.includes(r) || eyes.includes(r));
      }
      if (screen.length) {
        defenders.push({
          item, rows: plain(screen), fighters: screen.some((r) => fighter(r) && onFlight(r, at, reach(r))), // SPEC-v49 S-9: yalniz rokete karsi ucak kalkmaz
          ...(counterOnly ? { counterOnly: true } : {}),
          ...(dry && screen.some((r) => r.cat.fire !== 'sensor' && r.cat.fire !== 'jammer') ? { dry: true } : {}),
        });
      }
    } else if (friendly(item.factionId)) {
      const dist = kmBetween(at, to);
      const eyes = rows.filter((r) => (r.cat.fire === 'sensor' ? dist <= rangeOf(r.type, r.cat) : dist <= OBSERVER_KM && r.cat.targetClass !== 'air'));
      if (eyes.length) observers.push({ item, rows: plain(eyes) });
    }
  }
  // Cevap verecek topcu ya da gemi yoksa vurani yalniz goren radar motora gitmez
  return { shooters, defenders: counters.length ? defenders : defenders.filter((x) => !x.counterOnly), observers, ...(counters.length ? { counters } : {}), ...(guard.length ? { guard: plain(guard) } : {}) };
}
