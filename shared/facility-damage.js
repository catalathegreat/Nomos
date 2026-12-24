// Zorby Map: kurgusal Model BM kriz haritasi. Savasta tesislere otomatik hasar (docs/SPEC-v36.md 4). Saf modul: DOM, ag, disk,
// saat ya da Math.random yok. Rakamlar oyun dengesidir, gercek bir yikim modeli degildir. Zararsiz kod.
//
// Iki yol ayni rapor alanina yazar (report.facilities, en cok FACILITY_ROWS_MAX satir):
//   1. Dogrudan hedef: uzaktan vurusun hedefi birliksiz tesis olunca sunucu motora sentetik bir "yapi" satiri verir (structureLine,
//      structureType). Yapinin yikilan payi tesisin hasaridir (direct: true).
//   2. Yan hasar: raporda ates alan her ikonun cevresindeki tesisler, sivil kayip hesabinin ates gucuyle (shared/civil.js
//      firePowerByTarget) FACILITY_FULL_KM icinde tam, FACILITY_MAX_KM'ye dogru azalan pay alir. SPEC-v40 3: guc duzeyiyle olculur;
//      "Sivil kayipta ates gucu payi" yalniz sivil kaybin ayaridir, tesisin puan olcegini oynatmaz.
// battle:apply puani duruma cevirir (facilityOutcome): yalniz item.status yazilir (damaged / destroyed).
import { haversineKm } from './combat.js';
import { firePowerByTarget, fireDamageByTarget } from './civil.js';
import { normalizeBalance } from './strike.js';
import { STRUCTURE_TYPE_ID, isStructureLine } from './combat-report.js';
import { FACILITY_ROWS_MAX } from './schema.js';

export { STRUCTURE_TYPE_ID, isStructureLine, FACILITY_ROWS_MAX };

export const FACILITY_FULL_KM = 2; // bu mesafede tam pay
export const FACILITY_MAX_KM = 8; // buraya kadar dogrusal azalir, otesi 0
// Ates gucu birimi basina hasar puani (dayanikliligi FACILITY_TOUGHNESS_REF olan tesiste, denge facilityDamage 1 iken). Ates gucu
// sivil kayiptaki gibi atisin 1-5 guc duzeyidir (logaritmik): 200 obusun tek salvosu hedefe 5 birim verir, hedefin 2 km icindeki
// tesis 30 puanla hasarli olur; uc salvo ya da alti adimlik bir catismanin ortasindaki tesis yok edilir
export const FACILITY_DAMAGE_PER_POWER = 6;
export const FACILITY_DAMAGED_AT = 30; // bu puan ve ustu: hasarli
export const FACILITY_DESTROYED_AT = 100; // bu puan: yok edildi
export const FACILITY_DESTROY_DAMAGED_AT = 60; // zaten hasarli tesiste bu puan ve ustu: yok edildi
export const STRUCTURE_COUNT = 20; // yapi satirinin sayisi: her biri tesisin %5'i
// SPEC-v46 Y11 (denge realWar 1 iken): yan hasar ayni atesin dogrudan vurusta verecegi hasarin SIDE_SHARE katidir. Dogrudan vurus gibi doyar:
// 100 x (1 - e^(-ates / tesisin dayanimi)). Ates gucu duzeyi yerine atisin gercek hasari okunur. SIDE_SMALL_UNITS'ten az birlikli
// catisma tesisi yok edemez (denge carpani buyutulse de)
export const SIDE_SHARE = 0.5;
// 60 dayanikli tesisin can toplami: motorun yapi satiri (20 parca) yaklasik 90; acikta duran piyade ayni atesten iki kat etkilenir, payi bu yuzden iki kat
export const SIDE_MASS = 180;
export const SIDE_SMALL_UNITS = 100;

// Tesis turunun dayanikliligi (0-100 oyun puani; yapi satirinin saglik ve savunma puani). Anahtarlar item.economy.kind'den okunur;
// bilinmeyen ya da yeni tur FACILITY_TOUGHNESS_DEFAULT. Yan hasar FACILITY_TOUGHNESS_REF / dayaniklilik ile olceklenir
export const FACILITY_TOUGHNESS_DEFAULT = 60;
export const FACILITY_TOUGHNESS_REF = 60;
export const FACILITY_TOUGHNESS = Object.freeze({
  mine: 80, oil: 50, gas: 45, refinery: 40, power: 55, factory: 60, port: 70, farm: 65, bank: 70, market: 55, telecom: 50,
  water: 60, institution: 60, custom: 60, unrest: 50, smuggling: 50, pollution: 50, health: 55, security: 75,
});

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

// Haritadaki tesis: ekonomisi olan ikon (birlik ikonu da olabilir)
export const isFacility = (it) => !!it && it.type === 'marker' && isObj(it.economy);

// SPEC-v44 1.3 (U14): birliksiz yerlesim ikonu (baskent, sehir, sehir merkezi, ev; My Maps ve Zorby glifleri) da uzaktan vurusun hedefidir.
// Kendisi hasar almaz; yalniz sivil kayip ve cevredeki tesisler hesaplanir. Tesis olan yerlesim (economy) tesistir
const SETTLEMENT_ICONS = new Set(['zm:capital', 'mm:1546', 'mm:1547', 'mm:1603', 'mmo:223', 'mmo:225', 'mmo:227', 'mmo:229', 'mmo:835', 'mmo:1037']);
export const isSettlement = (it) => !!it && it.type === 'marker' && !isFacility(it) && !isObj(it.command) && isObj(it.icon) && SETTLEMENT_ICONS.has(it.icon.key);

export function toughnessOf(item) {
  const kind = isFacility(item) && typeof item.economy.kind === 'string' ? item.economy.kind : '';
  return kind && hasOwn(FACILITY_TOUGHNESS, kind) ? FACILITY_TOUGHNESS[kind] : FACILITY_TOUGHNESS_DEFAULT;
}

// Motor girdisinin sentetik turu: karargah kategorisi (ates etmez, hedef sinifi arac, vurusta komuta alani kurulmaz). Yalniz o
// girdide gecer, oturumun birlik turlerine yazilmaz
export function structureType(item) {
  const tough = toughnessOf(item);
  return {
    id: STRUCTURE_TYPE_ID, name: 'Tesis yapısı', nameEn: 'Facility structure', category: 'hq',
    scores: { health: tough, defense: tough, concealment: 0, command: 0 }, multiplier: 1, rangeKm: 0, targets: null,
  };
}
// place: yerlesim. Ozet "yıkıldı" demez ve satir ates altinda bitmez: salvolarin hepsi sayilir
const SETTLEMENT_COUNT = 1e6;
export const structureLine = (item = null) => (isSettlement(item)
  ? { typeId: STRUCTURE_TYPE_ID, count: SETTLEMENT_COUNT, structure: true, place: true } : { typeId: STRUCTURE_TYPE_ID, count: STRUCTURE_COUNT, structure: true });

// Uzaklik payi: 2 km icinde 1, 8 km'de 0
export function facilityFalloff(km) {
  if (!(km >= 0)) return 0;
  if (km <= FACILITY_FULL_KM) return 1;
  return km < FACILITY_MAX_KM ? (FACILITY_MAX_KM - km) / (FACILITY_MAX_KM - FACILITY_FULL_KM) : 0;
}

const pointOf = (item) => {
  const c = item && item.geometry && item.geometry.coordinates;
  return Array.isArray(c) && Number.isFinite(c[0]) && Number.isFinite(c[1]) ? { lat: c[1], lng: c[0] } : null;
};

// Raporun yapi satirlarindan dogrudan hasar: { itemId -> yikilan pay 0-100 }
export function structureDamage(report) {
  const out = new Map();
  for (const side of Array.isArray(report && report.sides) ? report.sides : []) {
    for (const unit of Array.isArray(side && side.units) ? side.units : []) {
      if (!isObj(unit) || typeof unit.itemId !== 'string') continue;
      for (const line of Array.isArray(unit.lines) ? unit.lines : []) {
        if (!isStructureLine(line) || !(Number(line.before) > 0)) continue;
        const lost = Math.max(0, Math.min(Number(line.before), Number(line.before) - Number(line.after)));
        if (Number.isFinite(lost)) out.set(unit.itemId, (out.get(unit.itemId) || 0) + (100 * lost) / Number(line.before));
      }
    }
  }
  return out;
}

// Catismaya giren iki yanin birlik sayisi
const unitsIn = (report) => (Array.isArray(report.sides) ? report.sides : []).flatMap((s) => (Array.isArray(s && s.units) ? s.units : []))
  .reduce((n, u) => n + (Array.isArray(u && u.lines) ? u.lines : []).reduce((m, l) => m + (Number(l && l.before) || 0), 0), 0);

// Enlem bandi on elemesi: tesisler enleme gore bir kez siralanir, her ates noktasi icin yalniz FACILITY_MAX_KM bandindakiler olculur
const LAT_KM = 111.19;
function latIndex(list) {
  const order = list.map((f, i) => i).sort((a, b) => list[a].at.lat - list[b].at.lat || a - b);
  return { order, lats: order.map((i) => list[i].at.lat) };
}
function inBand(index, lat, pad) {
  const lo = lat - pad;
  let l = 0;
  let r = index.lats.length;
  while (l < r) {
    const m = (l + r) >>> 1;
    if (index.lats[m] < lo) l = m + 1; else r = m;
  }
  const out = [];
  for (let k = l; k < index.lats.length && index.lats[k] <= lat + pad; k++) out.push(index.order[k]);
  return out;
}

// { report, items, balance, unitTypes, exclude } -> [{ itemId, damage, direct?, lat, lng }]
//   items: haritanin ikonlari (tesis ve ates alan ikonlarin konumu buradan; raporun yuruyusu varsa ikon yeni yerinde sayilir)
//   exclude: yan hasar almayacak tesis kimlikleri (dogrudan hedef: cift sayim yok)
// Denge facilityDamage 0 iken bos liste. Yok edilmis tesis listeye girmez. Satirlar: once dogrudan hedef, sonra hasar buyukten
// kucuge (esitlikte haritadaki sira); puan 1-100 tam sayi, 1'in altindaki atilir
export function facilityDamage({ report, items, balance, unitTypes, exclude = null } = {}) {
  const bal = normalizeBalance(balance);
  const scale = bal.facilityDamage;
  if (!(scale > 0) || !isObj(report)) return [];
  const list = Array.isArray(items) ? items : [];
  const skip = exclude instanceof Set ? exclude : new Set(Array.isArray(exclude) ? exclude : []);
  const facilities = [];
  list.forEach((it, i) => {
    if (!isFacility(it) || it.status === 'destroyed') return;
    const at = pointOf(it);
    if (at) facilities.push({ it, at, i });
  });
  if (!facilities.length) return [];
  const byId = new Map(facilities.map((f) => [f.it.id, f]));
  const rows = [];
  const direct = structureDamage(report);
  for (const [itemId, share] of direct) {
    const f = byId.get(itemId);
    const damage = Math.min(100, Math.round(share * scale));
    if (f && damage >= 1) rows.push({ itemId, damage, direct: true, lat: f.at.lat, lng: f.at.lng, i: -1 });
  }
  const taken = new Set(rows.map((x) => x.itemId));
  const real = bal.realWar >= 1;
  const small = real && report.mode !== 'strike' && unitsIn(report) < SIDE_SMALL_UNITS;
  const damageOf = (w, f) => {
    const tough = toughnessOf(f.it) / FACILITY_TOUGHNESS_REF;
    if (!real) return Math.min(100, Math.round(w * FACILITY_DAMAGE_PER_POWER * scale * (FACILITY_TOUGHNESS_REF / toughnessOf(f.it))));
    return Math.min(small ? FACILITY_DESTROY_DAMAGED_AT - 1 : 100, Math.round(100 * SIDE_SHARE * scale * (1 - Math.exp(-w / (SIDE_MASS * tough * tough)))));
  };
  const power = real ? fireDamageByTarget({ report, items: list, unitTypes }) : firePowerByTarget({ report, items: list, balance: { ...bal, civilianVolume: 0 }, unitTypes });
  if (power.size) {
    const itemsById = new Map(list.filter((it) => it && typeof it.id === 'string').map((it) => [it.id, it]));
    const moved = new Map((Array.isArray(report.moves) ? report.moves : [])
      .filter((m) => isObj(m) && Array.isArray(m.to) && Number.isFinite(m.to[0]) && Number.isFinite(m.to[1])).map((m) => [m.itemId, { lat: m.to[1], lng: m.to[0] }]));
    const index = latIndex(facilities);
    const pad = FACILITY_MAX_KM / LAT_KM + 1e-6;
    const sum = new Map(); // tesis indeksi -> agirlikli guc
    for (const [targetId, w] of power) {
      if (!(w > 0)) continue;
      const at = moved.get(targetId) || pointOf(itemsById.get(targetId));
      if (!at) continue;
      for (const k of inBand(index, at.lat, pad)) {
        const f = facilities[k];
        if (skip.has(f.it.id) || taken.has(f.it.id)) continue;
        const near = facilityFalloff(f.it.id === targetId ? 0 : haversineKm(at, f.at));
        if (near > 0) sum.set(k, (sum.get(k) || 0) + w * near);
      }
    }
    for (const [k, w] of sum) {
      const f = facilities[k];
      const damage = damageOf(w, f);
      if (damage >= 1) rows.push({ itemId: f.it.id, damage, lat: f.at.lat, lng: f.at.lng, i: f.i });
    }
  }
  rows.sort((a, b) => (b.direct === true) - (a.direct === true) || b.damage - a.damage || a.i - b.i);
  return rows.slice(0, FACILITY_ROWS_MAX).map(({ i, ...x }) => x);
}

// Uygulaninca tesisin yeni durumu ya da null (degismez). Planlanan ve dogrulanmamis ikon elle secilmis bir durumdur: dokunulmaz.
// Zaten hasarli: ikonun durumu ya da eski kayittaki economy.state
export function facilityOutcome(item, damage) {
  const status = item && item.status;
  if (!isObj(item) || status === 'planned' || status === 'unverified' || status === 'destroyed') return null;
  const n = Number(damage);
  if (!(n >= 1)) return null;
  const hurt = status === 'damaged' || (isObj(item.economy) && item.economy.state === 'damaged');
  if (n >= FACILITY_DESTROYED_AT || (hurt && n >= FACILITY_DESTROY_DAMAGED_AT)) return 'destroyed';
  if (n >= FACILITY_DAMAGED_AT && status !== 'damaged') return 'damaged';
  return null;
}
