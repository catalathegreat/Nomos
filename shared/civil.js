// Sivil kayip tahmini ve haber bulteni (docs/SPEC-v6.md 2). Saf fonksiyonlar: ag, disk, saat ya da Math.random yok; yerlesim
// verisi parametreyle gelir (sunucu public/data/places.json'u bir kez okur). Kurgusal MUN kriz oyunu: sayilar oyun dengesidir,
// gercek bir kayip modeli degildir.
import { haversineKm, conditionEffects, REPLAY_FULL_VALUE } from './combat.js';
import { REPLAY_POWER_STEPS } from './combat-tables.js';
import { normalizeBalance, standoffHit } from './strike.js';
import { unitCategory } from './units.js';
import { crewLoss } from './crew.js';
import { paragraphBudget } from './bulletin-text.js';

// Atis efektinin sivile etkisi: top, roket ve hava vurusu tam; fuze gudumlu oldugu icin daha az; tank topu ve hafif silah az
export const FX_CIVILIAN = Object.freeze({
  shell: 1, rocket: 1, strike: 1, missile: 0.6, cannon: 0.4, tracer: 0.1, flak: 0.1, intercept: 0.1,
});
export const CIVILIAN_FULL_KM = 8; // bu mesafede yerlesim tam etkilenir
export const CIVILIAN_MAX_KM = 30; // buraya kadar dogrusal azalir, otesi 0
export const CIVILIAN_FULL_POP = 100000; // bu nufus ve ustu tam katsayi, alti orantili
export const CIVILIANS_PER_POWER = 2; // replay atis gucu (1-5 duzey) basina sivil kayip
// Arazi verisi ikonu kentsel dokuda gosteriyorsa (terrainUrban) katsayi en az bu kadardir: yerlesim tablosu kucuk kasabalari bilmez
export const URBAN_MIN = 0.5;
// Ates gucu payi (gelistirme plani 16): sivil kayip hedefe adimda gelen atesin 1-5 guc duzeyinden hesaplanir; duzey logaritmik
// oldugu icin cok buyuk bombardimanda kayip bir yerden sonra artmaz. Motor her atisa gercek hasari (dmg) yazar.
// balance.civilianVolume (v) top, roket ve hava vurusu atisinda duzeyi gercek hasarin karsiligina dogru kaydirir:
// etki = duzey + v x (dmg x 5 / 80 - duzey). 80 piyadelik hasar tam duzey 5'e esittir. v 1 iken etki gercek hasarla dogru
// orantilidir: buyuk bombardiman orantili buyur, kucuk atislar biraz azalir. dmg motorun o atista verdigi hasardir: menzil
// disi, cephanesiz ya da firtinada yerde kalan satir katki vermez, hedeflere bolunen ates bolunmus sayilir. Dogrudan ates
// (tufek, tank, ATGM fuzesi) ve dmg tasimayan eski rapor degismez. v 0 yalniz duzeyi sayar. Etki duzeyin en cok 100 kati olur.
// SPEC-v40 3 (U10): yeni komitede v 1 dogar (shared/schema.js NEW_SESSION_BALANCE); alani olmayan ya da 0 tasiyan eski komite 0 kalir
export const CIVIL_VOLUME_MAX = 100;
const URBAN_NAME_KM = 100; // kentsel ikonun adini verecek en uzak yerlesim
const NIGHT_STANDOFF = conditionEffects({ time: 'night' }).standoff; // motorun gece kurali: uzaktan atisin isabeti

// places: [{ name, nameTr, lat, lng, pop }] ya da places.json bicimi { fields, rows }
const placeCache = new WeakMap();
export function placeList(places) {
  if (!places || typeof places !== 'object') return [];
  if (placeCache.has(places)) return placeCache.get(places);
  let list = [];
  if (Array.isArray(places)) {
    list = places;
  } else if (Array.isArray(places.fields) && Array.isArray(places.rows)) {
    const at = (k) => places.fields.indexOf(k);
    const [iName, iLat, iLng, iPop, iTr] = ['name', 'lat', 'lng', 'pop', 'nameTr'].map(at);
    list = places.rows.map((r) => ({ name: r[iName], lat: r[iLat], lng: r[iLng], pop: r[iPop], nameTr: iTr >= 0 ? r[iTr] : '' }));
  }
  const out = list
    .filter((p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lng))
    .map((p) => ({ name: String(p.name || ''), nameTr: String(p.nameTr || ''), lat: p.lat, lng: p.lng, pop: Number(p.pop) || 0 }));
  placeCache.set(places, out);
  return out;
}

// Yerlesimin nufus katsayisi (0-1): uzaklik ve nufusla
export function populationFactor(km, pop) {
  if (!(pop > 0) || !(km < CIVILIAN_MAX_KM)) return 0;
  const near = km <= CIVILIAN_FULL_KM ? 1 : (CIVILIAN_MAX_KM - km) / (CIVILIAN_MAX_KM - CIVILIAN_FULL_KM);
  return Math.min(1, pop / CIVILIAN_FULL_POP) * near;
}

// Noktayi en cok etkileyen yerlesim: 30 km icindekilerden katsayisi en buyuk olan (esitlikte yakin olan). Yakindaki kucuk koy
// 10 km'deki buyuk sehri gizlemesin. Donen: { place, km, factor } ya da null
// SPEC-v26 4.5: placeNear her hedefte butun tabloyu (7.342 kayit) haversine ile olcmez. Sonucu yalniz URBAN_NAME_KM (100 km)
// icindeki yerlesimler belirler: katsayi 30 km otesinde 0, en yakin ise yalniz 100 km icindeyse kullanilir; daha uzaktaki
// yerlesim ne en iyi ne de kullanilan en yakin olabilir (en yakin 100 km icindeyse uzaktakiler ondan uzaktir). Adaylar:
//   1. eski kosul: |enlem farki| <= PLACE_BAND (tablo enleme gore bir kez siralanir, bant ikili aramayla PLACE_BAND_PAD payla);
//   2. birim kure uzerinde kiris uzunlugu NEAR_CHORD altinda (3 carpma; 100 km + 2 km payin kirisi, yuvarlama farki
//      bunun yaninda yok sayilir). Adaylar tablodaki ozgun sirayla gezilir ve uzaklik eskisi gibi haversineKm ile olculur:
//      esitlikte (ayni katsayi ve uzaklik) ilk gelen kalir, sonuc butun tabloyu taramakla ayni.
// Enlemi sonlu sayi olmayan noktada butun tablo yalniz eski kosulla suzulur (eskisi gibi).
const PLACE_BAND = 1.5;
const PLACE_BAND_PAD = 1e-7;
const NEAR_CHORD = 2 * Math.sin((URBAN_NAME_KM + 2) / 6371 / 2);
const RAD_DEG = Math.PI / 180;
const bandCache = new WeakMap();
function bandOf(list) {
  let band = bandCache.get(list);
  if (!band) {
    const order = Array.from(list.keys()).sort((a, b) => list[a].lat - list[b].lat || a - b);
    const vec = new Float64Array(order.length * 3);
    order.forEach((i, k) => {
      const la = list[i].lat * RAD_DEG;
      const lo = list[i].lng * RAD_DEG;
      vec[k * 3] = Math.cos(la) * Math.cos(lo);
      vec[k * 3 + 1] = Math.cos(la) * Math.sin(lo);
      vec[k * 3 + 2] = Math.sin(la);
    });
    band = { order, lats: Float64Array.from(order, (i) => list[i].lat), vec };
    bandCache.set(list, band);
  }
  return band;
}
// Adaylar: placeList(places) indeksleri, artan sirada
export function placeCandidates(point, places) {
  const list = placeList(places);
  const lat = point.lat;
  const inBand = (i) => !(Math.abs(list[i].lat - lat) > PLACE_BAND);
  if (!Number.isFinite(lat)) return Array.from(list.keys()).filter(inBand);
  const { order, lats, vec } = bandOf(list);
  const la = lat * RAD_DEG;
  const lo = point.lng * RAD_DEG;
  const px = Math.cos(la) * Math.cos(lo);
  const py = Math.cos(la) * Math.sin(lo);
  const pz = Math.sin(la);
  const limit = NEAR_CHORD * NEAR_CHORD;
  const lo2 = lat - PLACE_BAND - PLACE_BAND_PAD;
  const hi = lat + PLACE_BAND + PLACE_BAND_PAD;
  let l = 0;
  let r = lats.length;
  while (l < r) {
    const m = (l + r) >>> 1;
    if (lats[m] < lo2) l = m + 1; else r = m;
  }
  const out = [];
  for (let k = l; k < lats.length && lats[k] <= hi; k++) {
    const dx = vec[k * 3] - px;
    const dy = vec[k * 3 + 1] - py;
    const dz = vec[k * 3 + 2] - pz;
    if (dx * dx + dy * dy + dz * dz <= limit && inBand(order[k])) out.push(order[k]);
  }
  return out.sort((a, b) => a - b);
}

export function placeNear(point, places) {
  let best = null;
  let nearest = null;
  const list = placeList(places);
  for (const i of placeCandidates(point, places)) {
    const p = list[i];
    const km = haversineKm(point, p);
    if (!nearest || km < nearest.km) nearest = { place: p, km, factor: 0 };
    const factor = populationFactor(km, p.pop);
    if (factor <= 0) continue;
    if (!best || factor > best.factor || (factor === best.factor && km < best.km)) best = { place: p, km, factor };
  }
  return best || (nearest && nearest.km <= URBAN_NAME_KM ? nearest : null);
}

// SPEC-v44 2.3: haberin yeri. Noktalarin en yakin yerlesimi (nufusa bakmadan), en cok NEWS_PLACE_KM; yoksa null
export const NEWS_PLACE_KM = 60;
export function nearestPlace(points, places) {
  let best = null;
  for (const at of points || []) {
    for (const p of placeList(places)) {
      if (Math.abs(p.lat - at.lat) > 1 || !p.name) continue;
      const km = haversineKm(at, p);
      if (km <= NEWS_PLACE_KM && (!best || km < best.km)) best = { place: p, km };
    }
  }
  return best;
}

const pointOf = (item) => {
  const c = item && item.geometry && item.geometry.coordinates;
  return Array.isArray(c) && Number.isFinite(c[0]) && Number.isFinite(c[1]) ? { lat: c[1], lng: c[0] } : null;
};

// terrainUrban ve terrainWater ayni bicim: Set, fonksiyon ya da { id: true }
const urbanOf = (terrainUrban, id) => {
  if (!terrainUrban) return false;
  if (terrainUrban instanceof Set) return terrainUrban.has(id);
  if (typeof terrainUrban === 'function') return !!terrainUrban(id);
  return terrainUrban[id] === true;
};

// Hedef denizde mi: arazi kaydi suyu gosteriyorsa ya da rapordaki butun satirlari deniz sinifiysa (gemi, denizalti).
// Rapor satiri yoksa ikonun birlik listesine bakilir (unitTypes verilmisse). Denizdeki hedefe giden atis sehre dusmez.
// SPEC-v26 4.5: units (unitsIndex) verilirse ikonun rapor satirlari dizinden okunur (120 x 120'de her hedef icin 240 birimi
// taramak yerine); dizin raporun yan ve birim sirasini korur, sonuc ayni
function atSea(itemId, report, item, types, terrainWater, units = null) {
  if (urbanOf(terrainWater, itemId)) return true;
  const classOf = (category) => {
    const cat = unitCategory(category);
    return cat ? cat.targetClass : null;
  };
  let rows = [];
  if (units) {
    for (const u of units.byItem.get(itemId) || []) {
      rows = rows.concat((u.lines || []).filter((l) => l && l.before > 0).map((l) => classOf(l.category)));
    }
  } else {
    for (const side of Array.isArray(report.sides) ? report.sides : []) {
      for (const u of (side && side.units) || []) {
        if (!u || u.itemId !== itemId) continue;
        rows = rows.concat((u.lines || []).filter((l) => l && l.before > 0).map((l) => classOf(l.category)));
      }
    }
  }
  if (!rows.length) {
    rows = ((item && item.forces) || []).filter((r) => r && r.count > 0).map((r) => {
      const type = types.get(r.typeId);
      return type ? classOf(type.category) : null;
    });
  }
  return rows.length > 0 && rows.every((c) => c === 'sea');
}

// SPEC-v26 4.5: raporun birim dizini (civilianEstimate basina bir kez). byItem: itemId -> birimler (yan ve birim sirasiyla),
// sideOf: itemId -> birimin bulundugu ilk yan. Yanlardan birinin units'i dizi degilse (bos da degilse) null: eski tarama yolu
function unitsIndex(report) {
  const sides = Array.isArray(report.sides) ? report.sides : [];
  if (!sides.every((s) => !(s && s.units) || Array.isArray(s.units))) return null;
  const byItem = new Map();
  const sideOf = new Map();
  sides.forEach((s, i) => {
    for (const u of (s && s.units) || []) {
      if (!u) continue;
      if (!byItem.has(u.itemId)) byItem.set(u.itemId, []);
      byItem.get(u.itemId).push(u);
      if (!sideOf.has(u.itemId)) sideOf.set(u.itemId, i);
    }
  });
  return { byItem, sideOf };
}

// Hedef ikonu vuran yanin anahtari (report.sides[].key): hedefin karsi yani; vurusta hep vuran yan (A)
function attackerKeyOf(report, itemId, units = null) {
  const sides = Array.isArray(report.sides) ? report.sides : [];
  const keyOf = (i) => (sides[i] && typeof sides[i].key === 'string' && sides[i].key) || (i === 0 ? 'A' : 'B');
  if (report.mode === 'strike') return keyOf(0);
  const i = units ? (units.sideOf.has(itemId) ? units.sideOf.get(itemId) : -1)
    : sides.findIndex((s) => ((s && s.units) || []).some((u) => u && u.itemId === itemId));
  return keyOf(i < 0 ? 0 : 1 - i);
}

// Vuran yanin bombardiman gucune gore sivil kayip carpani (1 ve ustu). Rapor satirlarindaki kategori ve sayidan
// Ates gucu payi uygulanan atislar: dolayli ates ve hava vurusu. 'missile' yere giden ATGM (dogrudan ates) oldugu icin disarida
// SPEC-v25 6.3: kirpilan atislarda (replay.rest) yalniz bunlar okunur; kayitta once bunlar tutulur (shared/schema.js)
export const VOLUME_FX = new Set(['shell', 'rocket', 'strike']);
// Ates gucu payinin dogrusal kismi: gercek hasarin duzey karsiligi (80 piyadelik hasar 5), en cok duzeyin CIVIL_VOLUME_MAX kati
const linearWeight = (dmg, p) => Math.min(CIVIL_VOLUME_MAX * p, (dmg * 5) / REPLAY_FULL_VALUE);

// Uzaktan atan ucak ikonunun isabeti: hava satirlarinin isabet puanlarina gore, sayiyla agirlikli. Veri yoksa 50 puan
function standoffHitOf(item, types, night) {
  let sum = 0;
  let n = 0;
  for (const row of (item && item.forces) || []) {
    const type = types.get(row.typeId);
    const cat = type ? unitCategory(type.category) : null;
    if (!cat || cat.fire !== 'air' || !(row.count > 0)) continue;
    const v = Number(type.scores && type.scores.accuracy);
    sum += standoffHit(Number.isFinite(v) ? v : 50) * row.count;
    n += row.count;
  }
  return (n ? sum / n : standoffHit(50)) * (night ? NIGHT_STANDOFF : 1);
}

// SPEC-v36 4: hedef ikon basina agirlikli ates gucu (replay power x efekt katsayisi x isabetsizlik; havadaki atis sayilmaz).
// Sivil kayip ve tesis hasari (shared/facility-damage.js) ayni sayiyi kullanir. missOf(fromId): uzaktan atan ikonun isabetsizlik
// carpani. Donen Map ilk gorulme sirasiyla
//
// SPEC-v40 3 (U10): guc duzeyi (1-5) atan ikon basina degil hedef basina bir kezdir. Ayni bombardiman 12 ikona bolununce duzey 12 kez
// toplaniyor, sivil kayip 12 katina cikiyordu. Adimda hedefe gelen atislarin gercek hasari (dmg) toplanir, duzey toplamdan okunur
// (en guclu tek atisin duzeyinden az olmaz); efekt katsayisi ve isabetsizlik hasarla agirlikli ortalamadir. Dolayli ates ve hava
// vurusu ile dogrudan ates ayri toplanir. Tek atista sonuc eskisiyle ayni; dmg tasimayan eski kayit eski kuralla sayilir
// SPEC-v46 SA-05 (denge realWar 1 iken): kentsel dokudaki hedefe giden dogrudan ates (tufek, tank topu) de ates gucu payiyla buyur; duzey
// 1-5'te takili kalmaz. Katsayi CIVIL_DIRECT_URBAN: 10.000'e 10.000 sehir savasinda birkac yuz sivil. Duzeyden hesaplanandan az olmaz
export const CIVIL_DIRECT_URBAN = 3;
export const CIVIL_DIRECT_MAX = 5000; // adimda en cok
const directLinear = (dmg) => (dmg * 5 * CIVIL_DIRECT_URBAN) / REPLAY_FULL_VALUE;

const levelOf = (dmg) => 1 + REPLAY_POWER_STEPS.filter((v) => dmg >= v).length;
function powerByTarget(rounds, bal, missOf, urban = null) {
  const power = new Map(); // itemId -> agirlikli guc, ilk gorulme sirasiyla
  const put = (to, w) => power.set(to, (power.get(to) || 0) + w);
  const share = bal.civilianVolume;
  for (const round of rounds) {
    const groups = new Map(); // hedef ve ates turu -> bu adimin toplami
    const join = (to, direct, dmg, weight, p) => {
      const key = `${direct ? 'd' : 'v'}|${to}`;
      let g = groups.get(key);
      if (!g) groups.set(key, g = { to, part: direct ? 1 : 1 - share, dmg: 0, mass: 0, sum: 0, n: 0, top: 0 });
      const m = Math.max(dmg, 1e-9);
      g.dmg += dmg;
      g.mass += m;
      g.sum += m * weight;
      g.n += p === null ? 2 : 1; // kirpilan kayit birden cok atistir: duzeyi toplam hasardan
      g.top = Math.max(g.top, p || 0);
      if (!power.has(to)) power.set(to, 0);
    };
    // Tur basina atis sinirinda kirpilan ates (rest). pw (kirpilan atislarin guc duzeyi toplami, gece denetimi bulgu 2) varsa
    // kayit kirpilmamis atislarla ayni kuralla sayilir; uzaktan atis kaydinda (far) kaynak ikonun isabetsizligi uygulanir. pw
    // tasimayan eski kayit eski kuralla: yalniz pay > 0 iken, payla orantili, isabetsizlik yok
    for (const r of (round && round.rest) || []) {
      if (!r || typeof r.to !== 'string' || (!VOLUME_FX.has(r.fx) && !(urban && urban(r.to)))) continue;
      const k = FX_CIVILIAN[r.fx] || 0;
      const dmg = Number(r.dmg);
      if (!k || !Number.isFinite(dmg) || dmg <= 0) continue;
      if (!VOLUME_FX.has(r.fx)) {
        join(r.to, true, dmg, k, null);
        continue;
      }
      const pw = typeof r.pw === 'number' && Number.isFinite(r.pw) && r.pw > 0 ? r.pw : null;
      if (pw !== null) {
        const weight = k * (r.far && typeof r.from === 'string' ? missOf(r.from) : 1);
        if (share > 0) put(r.to, share * Math.min(CIVIL_VOLUME_MAX * pw, (dmg * 5) / REPLAY_FULL_VALUE) * weight);
        if (share < 1) join(r.to, false, dmg, weight, null);
      } else if (share > 0) {
        put(r.to, share * ((dmg * 5) / REPLAY_FULL_VALUE) * k);
      }
    }
    for (const shot of (round && round.shots) || []) {
      if (!shot || shot.air || typeof shot.to !== 'string') continue;
      const k = FX_CIVILIAN[shot.fx] || 0;
      const p = Number(shot.power);
      if (!k || !(p > 0)) continue;
      const weight = k * (shot.far ? missOf(shot.from) : 1);
      const dmg = typeof shot.dmg === 'number' && Number.isFinite(shot.dmg) && shot.dmg >= 0 ? shot.dmg : null;
      const direct = !VOLUME_FX.has(shot.fx);
      if (dmg === null) { // eski kayit
        put(shot.to, p * weight);
        continue;
      }
      if (!direct && share > 0) put(shot.to, share * linearWeight(dmg, p) * weight);
      if (direct || share < 1) join(shot.to, direct, dmg, weight, p);
    }
    for (const [key, g] of groups) {
      const level = g.n === 1 ? g.top : Math.max(g.top, levelOf(g.dmg));
      const town = share > 0 && key[0] === 'd' && urban && urban(g.to);
      put(g.to, (town ? Math.max(level, share * Math.min(CIVIL_DIRECT_MAX, directLinear(g.dmg))) : g.part * level) * (g.sum / g.mass));
    }
  }
  return power;
}

// { report, items, balance, unitTypes } -> Map(itemId -> agirlikli guc). civilianEstimate ile ayni kural ve ayni sayi
export function firePowerByTarget({ report, items, balance, unitTypes } = {}) {
  const rounds = report && report.replay && Array.isArray(report.replay.rounds) ? report.replay.rounds : [];
  if (!rounds.length) return new Map();
  const byId = new Map((items || []).map((it) => [it.id, it]));
  const types = new Map((unitTypes || []).map((u) => [u.id, u]));
  const night = !!(report.conditions && report.conditions.time === 'night');
  const hitMemo = new Map();
  const missOf = (fromId) => {
    if (!hitMemo.has(fromId)) hitMemo.set(fromId, 2 - standoffHitOf(byId.get(fromId), types, night));
    return hitMemo.get(fromId);
  };
  return powerByTarget(rounds, normalizeBalance(balance), missOf);
}

// SPEC-v46 Y11 (denge realWar 1 iken tesis hasari): hedef ikon basina adim adim gercek hasar x efekt katsayisi x isabetsizlik. Guc duzeyi
// okunmaz; kirpilan atislar (rest) da sayilir. Map(itemId -> toplam)
export function fireDamageByTarget({ report, items, unitTypes } = {}) {
  const rounds = report && report.replay && Array.isArray(report.replay.rounds) ? report.replay.rounds : [];
  const byId = new Map((items || []).map((it) => [it.id, it]));
  const types = new Map((unitTypes || []).map((u) => [u.id, u]));
  const night = !!(report && report.conditions && report.conditions.time === 'night');
  const out = new Map();
  for (const round of rounds) {
    for (const x of [...((round && round.shots) || []), ...((round && round.rest) || [])]) {
      const dmg = x && !x.air && typeof x.to === 'string' ? Number(x.dmg) * (FX_CIVILIAN[x.fx] || 0) : 0;
      if (!(dmg > 0)) continue;
      out.set(x.to, (out.get(x.to) || 0) + dmg * (x.far ? 2 - standoffHitOf(byId.get(x.from), types, night) : 1));
    }
  }
  return out;
}

// { report, items, places, balance, terrainUrban, terrainWater, unitTypes } -> [{ itemId, place, placeEn, casualties, by }]
// Her hedef ikon icin ona giden atislarin gucu (replay power x efekt katsayisi) x yerlesim katsayisi x isabetsizlik x
// balance.civilian. Havadaki ucaga giden atis sayilmaz: hedefi ucagin ussu olarak kayitlidir, sehre dusmez. Denizdeki
// hedef (atSea) de sayilmaz. by: vuran yanin anahtari (haber bulteni kaybi yan yan yazar).
// unitTypes istege bagli: verilirse uzaktan atisin isabeti ucagin puanindan, yoksa 50 puandan
export function civilianEstimate({ report, items, places, balance, terrainUrban, terrainWater, unitTypes } = {}) {
  const rounds = report && report.replay && Array.isArray(report.replay.rounds) ? report.replay.rounds : [];
  if (!rounds.length) return [];
  const bal = normalizeBalance(balance);
  const byId = new Map((items || []).map((it) => [it.id, it]));
  const types = new Map((unitTypes || []).map((u) => [u.id, u]));
  const night = !!(report.conditions && report.conditions.time === 'night');
  const hitMemo = new Map();
  const missOf = (fromId) => {
    if (!hitMemo.has(fromId)) hitMemo.set(fromId, 2 - standoffHitOf(byId.get(fromId), types, night));
    return hitMemo.get(fromId);
  };
  const nearMemo = new Map();
  const nearOf = (itemId, at) => {
    if (!nearMemo.has(itemId)) nearMemo.set(itemId, placeNear(at, places));
    return nearMemo.get(itemId);
  };
  // Kentsel doku: arazi kaydi soyluyorsa ya da hedef en az URBAN_MIN katsayili yerlesimin icindeyse
  const inTown = (itemId) => {
    if (urbanOf(terrainUrban, itemId)) return true;
    const at = pointOf(byId.get(itemId));
    const near = at && nearOf(itemId, at);
    return !!near && near.km <= CIVILIAN_FULL_KM && near.factor >= URBAN_MIN;
  };
  const power = powerByTarget(rounds, bal, missOf, bal.realWar >= 1 ? inTown : null); // itemId -> agirlikli guc, ilk gorulme sirasiyla
  const out = [];
  let units;
  for (const [itemId, sum] of power) {
    const at = pointOf(byId.get(itemId));
    if (!at) continue;
    if (units === undefined) units = unitsIndex(report);
    if (atSea(itemId, report, byId.get(itemId), types, terrainWater, units)) continue;
    const near = nearOf(itemId, at);
    let factor = near ? near.factor : 0;
    if (urbanOf(terrainUrban, itemId)) factor = Math.max(factor, URBAN_MIN);
    const by = attackerKeyOf(report, itemId, units);
    const casualties = Math.round(sum * factor * CIVILIANS_PER_POWER * bal.civilian);
    if (casualties <= 0) continue;
    const p = near ? near.place : null;
    out.push({ itemId, place: p ? p.nameTr || p.name : '', placeEn: p ? p.name : '', casualties, by });
  }
  return out;
}

// "YYYY-MM-DD" -> "GG/AA/YYYY"; gecersiz tarih ''. Her dilde ayni bicim (SPEC-v6 4)
export function formatGameDate(iso) {
  const m = typeof iso === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso) : null;
  if (!m) return '';
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return '';
  return `${m[3]}/${m[2]}/${m[1]}`;
}

// Kaybin vuran yani: report.sides indeksi. Satir `by` (vuran yanin anahtari) tasiyorsa ondan; tasimayan eski satirda
// vurusta hep A, catismada hedef ikonun karsi yani
export function attackerIndex(report, c) {
  const sides = Array.isArray(report.sides) ? report.sides : [];
  if (typeof c.by === 'string' && c.by) {
    const hits = sides.map((s, i) => (s && s.key === c.by ? i : -1)).filter((i) => i >= 0);
    if (hits.length === 1) return hits[0];
  }
  if (report.mode === 'strike') return 0;
  const i = sides.findIndex((s) => ((s && s.units) || []).some((u) => u && u.itemId === c.itemId));
  return i < 0 ? 0 : 1 - i;
}

// { report, civilians, gameDate } -> { tr, en }. Sivil kayip varsa haber bulteni (tarih, yer, vuran yan, tahmini kayip),
// yoksa askeri ozet bulteni
// Raporda esir alinan kisi sayisi (SPEC-v8 2. asama): piyade sinifi satirlarin captured toplami ve (SPEC-v46 Y1) aracin esir dusen
// murettebati (arac, ucak ve gemide captured ele gecen techizattir, kisi sayilmaz). Eski rapor alan tasimaz: 0
export function prisonersOf(report) {
  let n = 0;
  for (const side of Array.isArray(report && report.sides) ? report.sides : []) {
    for (const u of Array.isArray(side && side.units) ? side.units : []) {
      for (const l of Array.isArray(u && u.lines) ? u.lines : []) {
        const cat = l ? unitCategory(l.category) : null;
        const c = Math.floor(Number(l && l.captured));
        if (cat && cat.targetClass === 'infantry' && c > 0) n += c;
        n += crewLoss(l).captured;
      }
    }
  }
  return n;
}

const thousands = (n, en) => Math.round(n).toLocaleString(en ? 'en-GB' : 'tr-TR');

// Cok uyeli yanin kisa adi: "Amerika Birleşik Devletleri ve müttefikleri". Yan adi combat-factors.js sideLabel'dan gelir: taraf adlari, tarafsiz
// birliklerde ikon basliklari. clip: tek ad da bu uzunlukta kesilir
const NAME_CLIP = 40;
function shortSide(side, clip) {
  const label = (side && side.label) || '';
  const named = (Array.isArray(side && side.factions) ? side.factions : []).map((f) => (f && f.name) || '').filter(Boolean);
  const all = named.join(', ') === label ? named : label.split(', ');
  const first = clip && all[0].length > NAME_CLIP ? `${all[0].slice(0, NAME_CLIP - 1).trimEnd()}…` : all[0];
  if (all.length < 2) return { label, short: first, of: `${first} kuvvetlerinin`, from: `${first} forces`, en: first };
  const loose = (side.units || []).some((u) => u && u.title === all[0]);
  return loose ? { label, short: `${first} ve diğerleri`, of: `${first} ve diğerlerinin`, from: `${first} and others`, en: `${first} and others` }
    : { label, short: `${first} ve müttefikleri`, of: `${first} ve müttefiklerinin`, from: `${first} and its allies`, en: `${first} and its allies` };
}
// Haberde yinelenen yan adlarini kisaltir; keep: ilk gecis uyelerin hepsini sayar
function shortenSides(text, sides, en, { keep, clip }) {
  const list = sides.map((s) => shortSide(s, clip)).filter((s) => s.label && s.short !== s.label).sort((a, b) => b.label.length - a.label.length);
  if (!list.length) return text;
  const met = new Set();
  const re = new RegExp(`(${list.map((s) => s.label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(${en ? ' forces' : ' kuvvetlerinin'})?`, 'g');
  return text.replace(re, (all, label, forces) => {
    if (keep && !met.has(label)) { met.add(label); return all; }
    const s = list.find((x) => x.label === label);
    return en ? (forces ? s.from : s.en) : forces ? s.of : s.short;
  });
}

// Haber bulten kutusuna iki dilde birlikte gider (bulletin-text.js joinBilingual). Bir dil kendi payina sigmiyorsa adim adim kisalir: yinelenen
// yan adlari, oteki yerlesimlerin yan yan sayilari, adlari, ilk gecisteki uye listesi, son carede uzun adin kendisi. Yer, sonuc, toplam kayip ve
// esir cumlesi hep kalir. spare: masanin sonradan ekleyebilecegi yer cumlesinin payi
const NEWS_STEPS = [null, { keep: true }, { keep: true, towns: 1 }, { keep: true, towns: 0 }, { towns: 0 }, { towns: 0, clip: true }];
// place: { tr, en } catismanin yerlesimi (yalniz yeri herkese acik ikondan, server/ops-war.js newsPlace); verilmezse yer yazilmaz
export function newsText({ spare = 0, ...src } = {}) {
  if (!src.report || typeof src.report !== 'object') return { tr: '', en: '' };
  const room = paragraphBudget() - spare;
  let out;
  for (const step of NEWS_STEPS) {
    out = newsAt(src, step ? step.towns : 2);
    if (step) for (const k of ['tr', 'en']) out[k] = shortenSides(out[k], Array.isArray(src.report.sides) ? src.report.sides : [], k === 'en', step);
    if (out.tr.length <= room && out.en.length <= room) break;
  }
  return out;
}
// towns: oteki yerlesimler 2 (verilmezse) yan yan sayiyla, 1 tek sayiyla, 0 yalniz kac yerlesim oldugu
function newsAt({ report, civilians, gameDate, place = null }, towns = 2) {
  const date = formatGameDate(gameDate);
  // Esir varsa bultenin sonuna tek cumle (SPEC-v8 2. asama); bulten yalniz Kriz Masasinin raporunda
  const held = prisonersOf(report);
  const tail = (text, en) => {
    if (!held) return text;
    return `${text} ${en ? `${thousands(held, true)} ${held === 1 ? 'person was' : 'people were'} taken prisoner.` : `${thousands(held)} kişi esir alındı.`}`;
  };
  const head = (text, en = false) => (date ? `${date}: ${tail(text, en)}` : tail(text, en));
  const strike = report.mode === 'strike';
  const sides = Array.isArray(report.sides) ? report.sides : [];
  const [labelA, labelB] = [0, 1].map((i) => (sides[i] && sides[i].label) || '');
  // Duzeltme U-6: ozetin kamikaze cumlesi (gonderilen, dusurulen, isabet eden; SPEC-v21 1.3) Kriz Masasi ayrintisidir, delegeye
  // gidebilecek bulten taslagina girmez. Ekrandaki ozette kalir; eski raporun metni de ayni kuralla suzulur.
  // SPEC-v40 3: roket ve fuze cumlesi de (atilan, onlenen, isabet eden). SPEC-v46 O9: karsi ates cumlesi de (cevap veren ikon gizli olabilir)
  const raw = report.summary || {};
  const summary = {
    text: typeof raw.text === 'string' ? raw.text.replace(/ (?:Kamikaze İHA: \d+ gönderildi|Roket ve füze: \d+ atıldı|Karşı ateş vuran birliklere \d+)[^.]*\./g, '') : raw.text,
    textEn: typeof raw.textEn === 'string' ? raw.textEn.replace(/ (?:Kamikaze drones: \d+ sent|Rockets and missiles: \d+ fired|Counter-fire cost the striking units \d+)[^.]*\./g, '') : raw.textEn,
  };
  // Ayni yerlesime dusen hedefler bultende tek yer olarak toplanir; kayip yer icinde vuran yana gore ayri tutulur
  // (yer + vuran yan). Iki yanin ayni sehirdeki kaybi tek yana yazilmaz.
  const byPlace = new Map();
  for (const c of Array.isArray(civilians) ? civilians : []) {
    if (!c || !(c.casualties > 0)) continue;
    const key = c.placeEn || c.place ? `${c.placeEn || ''}|${c.place || ''}` : `#${c.itemId}`;
    const side = attackerIndex(report, c);
    let ex = byPlace.get(key);
    if (!ex) {
      ex = { place: c.place || '', placeEn: c.placeEn || '', casualties: 0, bySide: new Map() };
      byPlace.set(key, ex);
    }
    ex.casualties += c.casualties;
    ex.bySide.set(side, (ex.bySide.get(side) || 0) + c.casualties);
  }
  const list = [...byPlace.values()].sort((a, b) => b.casualties - a.casualties);
  // Yerin vuran yanlari: kaybi buyuk olan once, esitlikte A once
  const shares = (p) => [...p.bySide].sort((x, y) => y[1] - x[1] || x[0] - y[0])
    .map(([i, n]) => ({ label: (sides[i] && sides[i].label) || '', n }));
  const casualtiesEn = (n) => `${thousands(n, true)} civilian ${n === 1 ? 'casualty' : 'casualties'}`;
  if (!list.length) {
    const at = place && place.tr ? { tr: `${place.tr} yakınlarında `, en: ` near ${place.en || place.tr}` } : { tr: '', en: '' };
    const tr = strike
      ? `${at.tr ? `${at.tr}vuruş. ` : ''}${summary.text || 'Vuruş gerçekleşti.'} Sivil kayıp bildirilmedi.`
      : `${labelA} ile ${labelB} arasında ${at.tr}çatışma. ${summary.text || ''} Sivil kayıp bildirilmedi.`.replace(/\s+/g, ' ');
    const en = strike
      ? `${at.en ? `Strike${at.en}. ` : ''}${summary.textEn || 'A strike took place.'} No civilian casualties were reported.`
      : `Clashes between ${labelA} and ${labelB}${at.en}. ${summary.textEn || ''} No civilian casualties were reported.`.replace(/\s+/g, ' ');
    return { tr: head(tr), en: head(en, true) };
  }
  const top = list[0];
  const total = list.reduce((n, c) => n + c.casualties, 0);
  const [inTr, inEn] = [top.place || top.placeEn || (place && place.tr), top.placeEn || top.place || (place && place.en)];
  // SPEC-v49 S-5: sivil kayip catismanin iki yanini ve sonucunu silmez; suzulmus ozet sivil kayiptan once yazilir
  const both = !strike && labelA && labelB;
  const whereTr = both ? `${labelA} ile ${labelB} arasında${inTr ? ` ${inTr} yakınlarında` : ''}` : inTr ? `${inTr} yakınlarında` : 'Bölgede';
  const whereEn = both ? `between ${labelA} and ${labelB}${inEn ? ` near ${inEn}` : ''}` : inEn ? `near ${inEn}` : 'in the area';
  const said = (text) => (typeof text === 'string' && text.trim() ? ` ${text.trim()}` : '');
  // Her yanin payi ayri cumle parcasi: "A kuvvetlerinin atesi tahminen N sivil kayba, B kuvvetlerinin atesi tahminen M sivil
  // kayba yol acti." Tek yan varsa yalniz o.
  const topShares = shares(top);
  const fireTr = topShares.map((x) => `${x.label} kuvvetlerinin ateşi tahminen ${thousands(x.n)} sivil kayba`).join(', ');
  const fireEn = topShares.map((x, i) => (i === 0
    ? `Fire from ${x.label} forces caused an estimated ${casualtiesEn(x.n)}`
    : `fire from ${x.label} forces an estimated ${casualtiesEn(x.n)}`));
  let tr = `${whereTr} ${strike ? 'vuruş' : 'çatışma'}.${said(summary.text)} ${fireTr} yol açtı.`;
  let en = `${strike ? 'Strike' : both ? 'Clashes' : 'Fighting'} ${whereEn}.${said(summary.textEn)} ${fireEn.length > 1 ? `${fireEn.slice(0, -1).join(', ')} and ${fireEn[fireEn.length - 1]}` : fireEn[0]}.`;
  const rest = list.slice(1);
  if (rest.length) {
    const shown = rest.slice(0, 3);
    // Bultende birden cok vuran yan varsa diger yerlesimlerin kaybi da yan yan yazilir; tek yanda yalniz sayi
    const many = towns > 1 && new Set(list.flatMap((p) => [...p.bySide.keys()])).size > 1;
    const countOf = (p, en_) => (many ? shares(p).map((x) => `${x.label} ${thousands(x.n, en_)}`).join(', ') : thousands(p.casualties, en_));
    tr += !towns ? ` Sivil kayıp olan öteki yerleşim sayısı: ${rest.length}.` : ` Diğer yerleşimler: ${shown.map((c) => `${c.place || 'adı bilinmeyen yer'} (${countOf(c)})`).join(', ')}.`;
    en += !towns ? ` Other settlements with civilian casualties: ${rest.length}.` : ` Other settlements: ${shown.map((c) => `${c.placeEn || c.place || 'unnamed place'} (${countOf(c, true)})`).join(', ')}.`;
    tr += ` Toplam tahmini sivil kayıp: ${thousands(total)}.`;
    en += ` Estimated total civilian casualties: ${thousands(total, true)}.`;
  }
  return { tr: head(tr), en: head(en, true) };
}
