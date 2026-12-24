// Uzaktan vurus plani (docs/SPEC-v5.md 7). Saf fonksiyon: sunucu motor girdisini, istemci pencere onizlemesini ayni koddan kurar,
// ikisi kimin ateş edecegi konusunda ayrismaz. Motor bu dosyadan ucus yolu olcusunu ve denge ayarlarini (SPEC-v6) alir.
import { relationOf, unitCategory } from './units.js';

// Catisma baslatmadan vurabilen agir birlikler. Havan ve MANPADS bilerek yok: onlar normal catismada kalir. SPEC-v21: kamikaze
// IHA da vurur ("Kamikaze saldırısı"); muhimmat hedefe kadar ucar, kisa menzilli hava savunmasi da onler. SPEC-v21 2: ucak
// gemisinin hava grubu ucak gibi vurur ("Uçak gemisi hava saldırısı"), ucus yolundaki hava savunmasi onu onler
export const STRIKE_CATEGORIES = new Set(['artillery', 'rocket_artillery', 'warship', 'missile_ship', 'fighter', 'bomber', 'loitering_munition',
  'carrier']);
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
});
export const BALANCE_LIMITS = Object.freeze({
  lossRate: [0.25, 3], airDefense: [0.25, 3], standoffKm: [10, 150], seadKm: [20, 200], interceptKm: [20, 600], trench: [0, 0.6],
  network: [0, 0.8], civilian: [0, 3], ammoUse: [0, 3], storm: [0, 1.5], civilianVolume: [0, 1], cohesion: [0, 2], veteranRule: [0, 1],
  fortOnAttack: [0, 1], combinedArms: [0, 1], supplyRange: [0, 1], repairDays: [0, 365], airSuperiority: [0, 1], woundedReturn: [0, 1],
  seaBlocks: [0, 1], kamikazeDefense: [0, 3],
});
// Ara degeri olmayan anahtarlar: en yakin tam sayiya iner (sema kopyasi da ayni kurali uygular)
export const BALANCE_INTEGER = Object.freeze(['veteranRule', 'supplyRange', 'repairDays', 'airSuperiority', 'seaBlocks']);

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

// Bolgeden kalkip ucusu karsilayan satir: hava onceligi olan savas ucagi. SPEC-v21 2: ucak gemisinin hava grubu da (motor
// onu karsilama mesafesinde savas ucagi gibi kaldirir)
export function canIntercept(cat, airPri) {
  return (cat.key === 'fighter' || cat.key === 'carrier') && airPri > 0;
}

function rowsOf(item, types) {
  const out = [];
  for (const row of (item && item.forces) || []) {
    const type = types.get(row.typeId);
    const cat = type ? unitCategory(type.category) : null;
    if (cat && row.count > 0) out.push({ typeId: row.typeId, count: row.count, type, cat });
  }
  return out;
}

const plain = (rows) => rows.map(({ typeId, count }) => ({ typeId, count }));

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

export function canStrikeWith(item, unitTypes) {
  const types = new Map((unitTypes || []).map((u) => [u.id, u]));
  return rowsOf(item, types).some((r) => STRIKE_CATEGORIES.has(r.cat.key));
}

// items: harita ikonlari. Donen:
//   shooters  [{ item, rows, strikeRows, reachKm, outOfRange, dry? }]: rows motora gider (menzildeki vurucu satirlar + radar);
//             dry: ikonun cephanesi 0, motor bu ikonla ates etmez
//   defenders [{ item, rows, fighters, dry? }]: hedef ikon disinda ucus yolunu kapsayan dusman hava savunmasi, radar ve onleme
//             ucaklari. Cephanesi 0 olan ikonun onleme ucagi, MANPADS ve ucaksavari listeye girmez (motor kurali)
//   observers [{ item, rows }]: vurusu hedefe yonelten dost birlikler, ates etmez, vurulmaz
// balance: denge ayarlari (SPEC-v6); uzaktan atis, radar avi ve onleme mesafeleri buradan gelir, motorla ayni deger
export function strikePlan({ items, unitTypes, relations, shooterIds, targetId, approach = 'standoff', balance = null }) {
  const standoff = approach !== 'close';
  const bal = normalizeBalance(balance);
  const types = new Map((unitTypes || []).map((u) => [u.id, u]));
  const byId = new Map((items || []).map((it) => [it.id, it]));
  const target = byId.get(targetId) || null;
  const to = pointOf(target);
  const routes = [];
  const kamikazeRoutes = []; // SPEC-v21: kamikaze muhimmati hedefe kadar ucar (uzaktan atis yok, kisa menzilli savunma ulasir)
  const shooters = [];
  for (const id of shooterIds || []) {
    const item = byId.get(id);
    if (!item) continue;
    const from = pointOf(item);
    const rows = rowsOf(item, types);
    const capable = rows.filter((r) => STRIKE_CATEGORIES.has(r.cat.key));
    const dist = to ? (from ? kmBetween(from, to) : Infinity) : null;
    const strikeRows = capable.filter((r) => dist === null || dist <= rangeOf(r.type, r.cat));
    // SPEC-v21 2: ucak gemisinin hava grubu ucak gibi ucar (uzaktan atis ya da yakindan saldiri ayni kurallar)
    if (from && to && strikeRows.some((r) => r.cat.fire === 'air' || r.cat.fire === 'carrier')) routes.push(from);
    if (from && to && strikeRows.some((r) => r.cat.fire === 'kamikaze')) kamikazeRoutes.push(from);
    shooters.push({
      item,
      rows: plain([...strikeRows, ...rows.filter((r) => r.cat.fire === 'sensor')]),
      strikeRows: plain(strikeRows),
      reachKm: capable.reduce((m, r) => Math.max(m, rangeOf(r.type, r.cat)), 0),
      outOfRange: !!to && capable.length > 0 && !strikeRows.length,
      // motor bu ikonla ates etmez: pencere bastan soyler. Kamikaze cephane kullanmaz (muhimmatin kendisidir)
      ...(strikeRows.some((r) => r.cat.fire !== 'kamikaze') && outOfAmmo(item) ? { dry: true } : {}),
    });
  }
  const defenders = [];
  const observers = [];
  if (!to) return { shooters, defenders, observers };
  const mine = new Set(shooters.map((x) => x.item.factionId));
  const taken = new Set([targetId, ...shooters.map((x) => x.item.id)]);
  const friendly = (f) => mine.has(f) || [...mine].some((m) => relationOf(relations, m, f) === 'ally');
  const hostile = (f) => !mine.has(f) && (f === target.factionId || [...mine].some((m) => relationOf(relations, m, f) === 'hostile'));
  for (const item of items || []) {
    const at = pointOf(item);
    if (taken.has(item.id) || !at || !item.factionId) continue;
    const rows = rowsOf(item, types);
    if (hostile(item.factionId)) {
      const fighter = (r) => canIntercept(r.cat, airPriority(r.type, r.cat));
      const reach = (r) => (fighter(r) ? Math.min(rangeOf(r.type, r.cat), bal.interceptKm) : rangeOf(r.type, r.cat));
      const covers = (r) => (!(standoff && isShortRangeAirDefense(r.cat.key))
        && routes.some((from) => kmToRoute(at, from, standoff ? releasePoint(from, to, releaseKm(approach, bal)) : to) <= reach(r)))
        || kamikazeRoutes.some((from) => kmToRoute(at, from, to) <= reach(r));
      // SPEC-v21: kamikaze yolunu kapsayan dusman elektronik harbi de motora gider (muhimmati karistirir)
      const jams = (r) => kamikazeRoutes.length > 0 && r.cat.fire === 'jammer';
      let screen = rows.filter((r) => (r.cat.fire === 'sensor' || interceptsAir(r.cat, airPriority(r.type, r.cat)) || fighter(r) || jams(r)) && covers(r));
      // Cephanesiz ikon: onleme ucagi kalkmaz, MANPADS ve ucaksavar ates etmez; motora yalniz gormeye devam eden satirlar gider.
      // dry: kalan satirlardan biri (SAM, gemi) ates edebilecekken cephanesi yuzunden etmeyecek
      const dry = outOfAmmo(item);
      if (dry) screen = screen.filter((r) => networkSensor(r) || jams(r)); // elektronik harp cephane kullanmaz
      if (screen.length) {
        defenders.push({
          item, rows: plain(screen), fighters: screen.some(fighter),
          ...(dry && screen.some((r) => r.cat.fire !== 'sensor' && r.cat.fire !== 'jammer') ? { dry: true } : {}),
        });
      }
    } else if (friendly(item.factionId)) {
      const dist = kmBetween(at, to);
      const eyes = rows.filter((r) => (r.cat.fire === 'sensor' ? dist <= rangeOf(r.type, r.cat) : dist <= OBSERVER_KM && r.cat.targetClass !== 'air'));
      if (eyes.length) observers.push({ item, rows: plain(eyes) });
    }
  }
  return { shooters, defenders, observers };
}
