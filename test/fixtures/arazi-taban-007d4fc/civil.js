// SPEC-v26 4 bekcisi: 007d4fc'deki shared/civil.js dosyasinin donmus kopyasi (yalniz import yollari degisti). Yeni kod bununla
// bayt bayt ayni sonucu vermeli (test/v26-cephe-hiz.test.js). Degistirme.
// Sivil kayip tahmini ve haber bulteni (docs/SPEC-v6.md 2). Saf fonksiyonlar: ag, disk, saat ya da Math.random yok; yerlesim
// verisi parametreyle gelir (sunucu public/data/places.json'u bir kez okur). Kurgusal MUN kriz oyunu: sayilar oyun dengesidir,
// gercek bir kayip modeli degildir.
import { haversineKm, conditionEffects, REPLAY_FULL_VALUE } from '../../../shared/combat.js';
import { normalizeBalance, standoffHit } from '../../../shared/strike.js';
import { unitCategory } from '../../../shared/units.js';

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
// Ates gucu payi (gelistirme plani 16): sivil kayip atisin 1-5 guc duzeyinden hesaplanir; duzey logaritmik oldugu icin
// tek ikonda toplanmis cok buyuk bombardimanda kayip bir yerden sonra artmaz. Motor her atisa gercek hasari (dmg) yazar.
// balance.civilianVolume (v) top, roket ve hava vurusu atisinda duzeyi gercek hasarin karsiligina dogru kaydirir:
// etki = duzey + v x (dmg x 5 / 80 - duzey). 80 piyadelik hasar tam duzey 5'e esittir. v 1 iken etki gercek hasarla dogru
// orantilidir: buyuk bombardiman orantili buyur, kucuk atislar biraz azalir. dmg motorun o atista verdigi hasardir: menzil
// disi, cephanesiz ya da firtinada yerde kalan satir katki vermez, hedeflere bolunen ates bolunmus sayilir. Dogrudan ates
// (tufek, tank, ATGM fuzesi) ve dmg tasimayan eski rapor degismez. v 0 (varsayilan) bugunku sonucu birebir verir.
// Etki duzeyin en cok 100 kati olur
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
export function placeNear(point, places) {
  let best = null;
  let nearest = null;
  for (const p of placeList(places)) {
    if (Math.abs(p.lat - point.lat) > 1.5) continue; // 30 km'den cok uzak enlem: hesaplamaya gerek yok
    const km = haversineKm(point, p);
    if (!nearest || km < nearest.km) nearest = { place: p, km, factor: 0 };
    const factor = populationFactor(km, p.pop);
    if (factor <= 0) continue;
    if (!best || factor > best.factor || (factor === best.factor && km < best.km)) best = { place: p, km, factor };
  }
  return best || (nearest && nearest.km <= URBAN_NAME_KM ? nearest : null);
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
function atSea(itemId, report, item, types, terrainWater) {
  if (urbanOf(terrainWater, itemId)) return true;
  const classOf = (category) => {
    const cat = unitCategory(category);
    return cat ? cat.targetClass : null;
  };
  let rows = [];
  for (const side of Array.isArray(report.sides) ? report.sides : []) {
    for (const u of (side && side.units) || []) {
      if (!u || u.itemId !== itemId) continue;
      rows = rows.concat((u.lines || []).filter((l) => l && l.before > 0).map((l) => classOf(l.category)));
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

// Hedef ikonu vuran yanin anahtari (report.sides[].key): hedefin karsi yani; vurusta hep vuran yan (A)
function attackerKeyOf(report, itemId) {
  const sides = Array.isArray(report.sides) ? report.sides : [];
  const keyOf = (i) => (sides[i] && typeof sides[i].key === 'string' && sides[i].key) || (i === 0 ? 'A' : 'B');
  if (report.mode === 'strike') return keyOf(0);
  const i = sides.findIndex((s) => ((s && s.units) || []).some((u) => u && u.itemId === itemId));
  return keyOf(i < 0 ? 0 : 1 - i);
}

// Vuran yanin bombardiman gucune gore sivil kayip carpani (1 ve ustu). Rapor satirlarindaki kategori ve sayidan
// Ates gucu payi uygulanan atislar: dolayli ates ve hava vurusu. 'missile' yere giden ATGM (dogrudan ates) oldugu icin disarida
// SPEC-v25 6.3: kirpilan atislarda (replay.rest) yalniz bunlar okunur; kayitta once bunlar tutulur (shared/schema.js)
export const VOLUME_FX = new Set(['shell', 'rocket', 'strike']);
// Atisin sivil etki duzeyi: p guc duzeyi (1-5), share civilianVolume
export function shotWeight(shot, p, share) {
  if (!(share > 0) || !shot || !VOLUME_FX.has(shot.fx)) return p;
  const dmg = typeof shot.dmg === 'number' ? shot.dmg : NaN;
  if (!Number.isFinite(dmg) || dmg < 0) return p;
  const linear = Math.min(CIVIL_VOLUME_MAX * p, (dmg * 5) / REPLAY_FULL_VALUE);
  return p + share * (linear - p);
}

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
  const power = new Map(); // itemId -> agirlikli guc, ilk gorulme sirasiyla
  for (const round of rounds) {
    // Tur basina atis sinirinda kirpilan ates (rest). pw (kirpilan atislarin guc duzeyi toplami, gece denetimi bulgu 2) varsa
    // kayit kirpilmamis atislarla ayni kuralla sayilir: pay 0 iken duzey, pay > 0 iken duzeyden gercek hasara dogru; uzaktan
    // atis kaydinda (far) kaynak ikonun isabetsizligi uygulanir. pw tasimayan eski kayit eski kuralla: yalniz pay > 0 iken,
    // payla orantili, isabetsizlik yok
    for (const r of (round && round.rest) || []) {
      if (!r || typeof r.to !== 'string' || !VOLUME_FX.has(r.fx)) continue;
      const k = FX_CIVILIAN[r.fx] || 0;
      const dmg = Number(r.dmg);
      if (!k || !Number.isFinite(dmg) || dmg <= 0) continue;
      const pw = typeof r.pw === 'number' && Number.isFinite(r.pw) && r.pw > 0 ? r.pw : null;
      let add = 0;
      if (pw !== null) {
        const miss = r.far && typeof r.from === 'string' ? missOf(r.from) : 1;
        const linear = Math.min(CIVIL_VOLUME_MAX * pw, (dmg * 5) / REPLAY_FULL_VALUE);
        add = (pw + bal.civilianVolume * (linear - pw)) * k * miss;
      } else if (bal.civilianVolume > 0) {
        add = bal.civilianVolume * ((dmg * 5) / REPLAY_FULL_VALUE) * k;
      }
      if (add > 0) power.set(r.to, (power.get(r.to) || 0) + add);
    }
    for (const shot of (round && round.shots) || []) {
      if (!shot || shot.air || typeof shot.to !== 'string') continue;
      const k = FX_CIVILIAN[shot.fx] || 0;
      const p = Number(shot.power);
      if (!k || !(p > 0)) continue;
      const miss = shot.far ? missOf(shot.from) : 1;
      power.set(shot.to, (power.get(shot.to) || 0) + shotWeight(shot, p, bal.civilianVolume) * k * miss);
    }
  }
  const out = [];
  for (const [itemId, sum] of power) {
    const at = pointOf(byId.get(itemId));
    if (!at) continue;
    if (atSea(itemId, report, byId.get(itemId), types, terrainWater)) continue;
    const near = placeNear(at, places);
    let factor = near ? near.factor : 0;
    if (urbanOf(terrainUrban, itemId)) factor = Math.max(factor, URBAN_MIN);
    const by = attackerKeyOf(report, itemId);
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
// Raporda esir alinan kisi sayisi (SPEC-v8 2. asama): yalniz piyade sinifi satirlarin captured toplami (arac, ucak ve gemide
// captured ele gecen techizattir, kisi sayilmaz). Eski rapor alan tasimaz: 0
export function prisonersOf(report) {
  let n = 0;
  for (const side of Array.isArray(report && report.sides) ? report.sides : []) {
    for (const u of Array.isArray(side && side.units) ? side.units : []) {
      for (const l of Array.isArray(u && u.lines) ? u.lines : []) {
        const cat = l ? unitCategory(l.category) : null;
        const c = Math.floor(Number(l && l.captured));
        if (cat && cat.targetClass === 'infantry' && c > 0) n += c;
      }
    }
  }
  return n;
}

export function newsText({ report, civilians, gameDate } = {}) {
  if (!report || typeof report !== 'object') return { tr: '', en: '' };
  const date = formatGameDate(gameDate);
  // Esir varsa bultenin sonuna tek cumle (SPEC-v8 2. asama); bulten yalniz Kriz Masasinin raporunda
  const held = prisonersOf(report);
  const tail = (text, en) => {
    if (!held) return text;
    return `${text} ${en ? `${held} ${held === 1 ? 'person was' : 'people were'} taken prisoner.` : `${held} kişi esir alındı.`}`;
  };
  const head = (text, en = false) => (date ? `${date}: ${tail(text, en)}` : tail(text, en));
  const strike = report.mode === 'strike';
  const sides = Array.isArray(report.sides) ? report.sides : [];
  const [labelA, labelB] = [0, 1].map((i) => (sides[i] && sides[i].label) || '');
  // Duzeltme U-6: ozetin kamikaze cumlesi (gonderilen, dusurulen, isabet eden; SPEC-v21 1.3) Kriz Masasi ayrintisidir, delegeye
  // gidebilecek bulten taslagina girmez. Ekrandaki ozette kalir; eski raporun metni de ayni kuralla suzulur
  const raw = report.summary || {};
  const summary = {
    text: typeof raw.text === 'string' ? raw.text.replace(/ Kamikaze İHA: \d+ gönderildi[^.]*\./, '') : raw.text,
    textEn: typeof raw.textEn === 'string' ? raw.textEn.replace(/ Kamikaze drones: \d+ sent[^.]*\./, '') : raw.textEn,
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
  const casualtiesEn = (n) => `${n} civilian ${n === 1 ? 'casualty' : 'casualties'}`;
  if (!list.length) {
    const tr = strike
      ? `${summary.text || 'Vuruş gerçekleşti.'} Sivil kayıp bildirilmedi.`
      : `${labelA} ile ${labelB} arasında çatışma. ${summary.text || ''} Sivil kayıp bildirilmedi.`.replace(/\s+/g, ' ');
    const en = strike
      ? `${summary.textEn || 'A strike took place.'} No civilian casualties were reported.`
      : `Clashes between ${labelA} and ${labelB}. ${summary.textEn || ''} No civilian casualties were reported.`.replace(/\s+/g, ' ');
    return { tr: head(tr), en: head(en, true) };
  }
  const top = list[0];
  const total = list.reduce((n, c) => n + c.casualties, 0);
  const whereTr = top.place ? `${top.place} yakınlarında` : 'Bölgede';
  const whereEn = top.place || top.placeEn ? `near ${top.placeEn || top.place}` : 'in the area';
  // Her yanin payi ayri cumle parcasi: "A kuvvetlerinin atesi tahminen N sivil kayba, B kuvvetlerinin atesi tahminen M sivil
  // kayba yol acti." Tek yan varsa eski cumle aynen kalir.
  const topShares = shares(top);
  const fireTr = topShares.map((x) => `${x.label} kuvvetlerinin ateşi tahminen ${x.n} sivil kayba`).join(', ');
  const fireEn = topShares.map((x, i) => (i === 0
    ? `Fire from ${x.label} forces caused an estimated ${casualtiesEn(x.n)}`
    : `fire from ${x.label} forces an estimated ${casualtiesEn(x.n)}`));
  let tr = `${whereTr} ${strike ? 'vuruş' : 'çatışma'}. ${fireTr} yol açtı.`;
  let en = `${strike ? 'Strike' : 'Fighting'} ${whereEn}. ${fireEn.length > 1 ? `${fireEn.slice(0, -1).join(', ')} and ${fireEn[fireEn.length - 1]}` : fireEn[0]}.`;
  const rest = list.slice(1);
  if (rest.length) {
    const shown = rest.slice(0, 3);
    // Bultende birden cok vuran yan varsa diger yerlesimlerin kaybi da yan yan yazilir; tek yanda yalniz sayi
    const many = new Set(list.flatMap((p) => [...p.bySide.keys()])).size > 1;
    const countOf = (p) => (many ? shares(p).map((x) => `${x.label} ${x.n}`).join(', ') : `${p.casualties}`);
    tr += ` Diğer yerleşimler: ${shown.map((c) => `${c.place || 'adı bilinmeyen yer'} (${countOf(c)})`).join(', ')}.`;
    en += ` Other settlements: ${shown.map((c) => `${c.placeEn || c.place || 'unnamed place'} (${countOf(c)})`).join(', ')}.`;
    tr += ` Toplam tahmini sivil kayıp: ${total}.`;
    en += ` Estimated total civilian casualties: ${total}.`;
  }
  return { tr: head(tr), en: head(en, true) };
}
