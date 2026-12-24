// Kesif ve istihbarat taramasi (docs/SPEC-v6.md 2, docs/SPEC-v11.md karar 5-6). Saf fonksiyon: ag, disk, saat ya da Math.random
// yok. Kriz Masasi "Tara" dediginde her faction'in kendi sensorlerinin hangi dusman ikonlarini gordugunu listeler; acma karari
// Kriz Masasinindir. Kurgusal MUN kriz oyunu: puanlar kullanicinin birlik kartlarindan gelir.
import {
  haversineKm, detectionChance, conditionEffects, jammedDetection, ammoFactor, STEALTH_SAFE_GAP, MAX_SENSOR_DETECTION, CONTACT_KM,
  VISUAL_STEALTH,
} from './combat.js';
import { netChance } from './combat-real.js';
import { relationOf, unitCategory } from './units.js';

const DEFAULT_SCORE = 50;
// Motorun yarim sensor esigi (combat.js SENSOR_MIN_COUNT; orada disa aktarilmiyor, ayni sayi)
const SENSOR_MIN_COUNT = 0.5;
// Secenekle taranabilen iliskiler. Dost (ally) hicbir secenekle taranmaz
const SCAN_RELATIONS = ['hostile', 'ceasefire', 'neutral'];
// Ayni sansla goren iki yoldan hangisi yazilir: ag sensoru, sonra gozle, sonra temas
const HOW_RANK = { network: 0, visual: 1, contact: 2 };
// Gorulmeyen hedefin yazilan nedeni: gormeye en cok yaklasan sensorunki (buyuk sayi daha yakin)
const REASON_RANK = {
  jammed: 6, stealth: 5, class_air: 4, class_submarine: 4, out_of_range: 3, sensor_down: 2, grounded: 2, no_detection: 2,
};

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const round1 = (v) => Math.round(v * 10) / 10;

// --- Arayuz ve sunucunun ortak tablolari (SPEC-v11 karar 5-6). label/labelEn arayuzde label() ile gosterilir ---

// Temasin hangi yolla goruldugu
export const SCAN_HOW = Object.freeze({
  network: { label: 'sensörle', labelEn: 'by sensor' },
  visual: { label: 'gözle', labelEn: 'visual' },
  contact: { label: 'temasla', labelEn: 'contact' },
});

// Kimlik listesi { profiles, groups }: dizi olmayan alan bos sayilir, yalniz metin kimlikler kalir
const idsOf = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);
const partiesOf = (v) => (isObj(v) ? { profiles: idsOf(v.profiles), groups: idsOf(v.groups) } : { profiles: [], groups: [] });

// Istihbarat acilisini geri almanin gorunurluge etkisi (SPEC-v12, inceleme M-8 C kenari). intel:conceal geri alinan
// kimlikleri ozel gorunurlukten de cikarir (server/ops.js); onay penceresi kimin ikonu artik goremeyecegini bununla yazar.
//   parties: yalniz bir faction'in acilisi geri aliniyorsa o faction'in taraflari; verilmezse listedeki herkes
//   -> { lose: { profiles, groups }, stays }
//   lose : hem intel listesinde hem ozel gorunurlukte olan (ve geri alinan) kimlikler: ikonu artik goremeyecekler
//   stays: ikonun gorunurlugu ozel degil (herkese acik ya da katmandan): geri alma kimsenin gorusunu kapatmaz, yalniz
//          tahmini sayi kaydini siler
export function concealEffect(item, parties) {
  const intel = partiesOf(item && item.intel);
  const pick = parties === undefined || parties === null ? null : partiesOf(parties);
  const vis = item && isObj(item.visibility) ? item.visibility : {};
  if (vis.mode !== 'custom') return { lose: { profiles: [], groups: [] }, stays: true };
  const allowed = { profiles: idsOf(vis.allowedProfiles), groups: idsOf(vis.allowedGroups) };
  const lose = (key) => intel[key].filter((id) => (!pick || pick[key].includes(id)) && allowed[key].includes(id));
  return { lose: { profiles: lose('profiles'), groups: lose('groups') }, stays: false };
}

// "Acik ama artik gorulmuyor" satirinin tablolarda olmayan iki nedeni (SPEC-v12 3.6); otekiler MISS_REASONS ve SKIP_REASONS
export const STALE_REASONS = Object.freeze({
  not_scanned: { label: 'bu taramada bakılmadı', labelEn: 'not looked at in this scan' },
  no_look: { label: 'bu tarafın bakan sensörü yok', labelEn: 'this party has no sensor looking' },
});

// "Acik ama artik gorulmuyor" (SPEC-v12 3.6): istihbaratla acilmis (intel listesi dolu) ama bu taramada, taraflarina
// acildigi faction'in hicbir sensorunce gorulmeyen ikonlar. Saf turetim: tarama raporu (scanReport ciktisi ya da intel:scan
// yaniti) ve guncel ikonlar verilir; acilis geri alininca ayni raporla satir kendiliginden kalkar.
// { items, factions, detections, misses, skipped, pairs } -> [{ itemId, factionId, reason, miss?, relation? }]
//   Satir (ikon, faction) ciftidir: faction'in taraflarindan biri ikonun intel listesindeyse ve o faction ikonu bu taramada
//   gormediyse yazilir. Ikonun kendi faction'i sayilmaz. Sira: ikon sirasi, sonra faction sirasi.
//   reason: rapordaki gorulmeyen kaydinin nedeni (MISS_REASONS; kayit miss alaninda gelir), ikon tarama disiysa nedeni
//           (SKIP_REASONS), iliski taranmadiysa 'not_scanned' (relation ile), hic bakan yoksa 'no_look'.
export function staleReveals({ items, factions, detections, misses, skipped, pairs } = {}) {
  const key = (f, i) => `${f}|${i}`;
  const rows = (v) => (Array.isArray(v) ? v.filter(isObj) : []);
  const seen = new Set(rows(detections).map((x) => key(x.factionId, x.itemId)));
  const missed = new Map();
  for (const m of rows(misses)) if (!missed.has(key(m.factionId, m.itemId))) missed.set(key(m.factionId, m.itemId), m);
  const out = new Map(rows(skipped).map((x) => [x.itemId, x.reason]));
  const unscanned = new Map();
  for (const p of rows(pairs)) { unscanned.set(key(p.a, p.b), p.relation); unscanned.set(key(p.b, p.a), p.relation); }
  const sides = [];
  for (const f of Array.isArray(factions) ? factions : []) {
    if (!isObj(f) || !f.id) continue;
    const parties = partiesOf(f.parties);
    if (parties.profiles.length || parties.groups.length) sides.push({ id: f.id, parties });
  }
  const list = [];
  for (const it of Array.isArray(items) ? items : []) {
    if (!isObj(it) || (it.type !== undefined && it.type !== 'marker')) continue;
    const intel = partiesOf(it.intel);
    if (!intel.profiles.length && !intel.groups.length) continue;
    for (const f of sides) {
      if (f.id === it.factionId || seen.has(key(f.id, it.id))) continue;
      if (!f.parties.profiles.some((id) => intel.profiles.includes(id)) && !f.parties.groups.some((id) => intel.groups.includes(id))) continue;
      const miss = missed.get(key(f.id, it.id));
      if (miss) list.push({ itemId: it.id, factionId: f.id, reason: miss.reason, miss });
      else if (out.has(it.id)) list.push({ itemId: it.id, factionId: f.id, reason: out.get(it.id) });
      else if (it.factionId && unscanned.has(key(f.id, it.factionId))) {
        list.push({ itemId: it.id, factionId: f.id, reason: 'not_scanned', relation: unscanned.get(key(f.id, it.factionId)) });
      } else list.push({ itemId: it.id, factionId: f.id, reason: 'no_look' });
    }
  }
  return list;
}

// Sensor menzil halkalari (SPEC-v12 3.5): tarama raporunun sensors listesi -> Kriz Masasinin kendi ekraninda gecici cizilecek
// halkalar. Saf turetim: hicbir sey saklanmaz, sunucuya gitmez. Ayni ikonun ayni menzildeki satirlari tek halkadir.
// { sensors, items } -> { rings: [{ itemId, factionId, lat, lng, rangeKm, off, rows: [{ typeId, kind, off?, jam? }] }], total }
//   off  : halkanin butun satirlari bu taramada calismiyor (kesik cizgi)
//   total: tavandan (RANGE_RINGS_MAX) once halka sayisi. Sira buyukten kucuge: kucuk halka uste cizilir, en buyukler kalir.
export const RANGE_RINGS_MAX = 400;
export function rangeRings({ sensors, items } = {}) {
  const at = new Map();
  for (const it of Array.isArray(items) ? items : []) {
    const p = isObj(it) ? pointOf(it) : null;
    if (p) at.set(it.id, p);
  }
  const byKey = new Map();
  for (const s of Array.isArray(sensors) ? sensors : []) {
    if (!isObj(s) || !at.has(s.itemId) || !Number.isFinite(s.rangeKm) || !(s.rangeKm > 0)) continue;
    const k = `${s.itemId}|${s.rangeKm}`;
    if (!byKey.has(k)) byKey.set(k, { itemId: s.itemId, factionId: s.factionId, ...at.get(s.itemId), rangeKm: s.rangeKm, off: true, rows: [] });
    const ring = byKey.get(k);
    ring.rows.push({
      typeId: s.typeId === undefined ? null : s.typeId, kind: s.kind,
      ...(s.off ? { off: s.off } : {}), ...(Number.isFinite(s.jam) && s.jam > 0 ? { jam: s.jam } : {}),
    });
    if (!s.off) ring.off = false;
  }
  const all = [...byKey.values()].sort((a, b) => b.rangeKm - a.rangeKm);
  return { rings: all.slice(0, RANGE_RINGS_MAX), total: all.length };
}

// Imlecin (point: { lat, lng }) cizgisine en yakin oldugu halka; cizgiye uzaklik tolKm'den buyukse null. Etiket yalniz halkanin
// uzerine gelince gosterilir (halkalar tiklamayi kesmesin diye cizim etkilesimsizdir, yakinlik buradan hesaplanir)
export function ringNear(rings, point, tolKm) {
  if (!isObj(point) || !Number.isFinite(point.lat) || !Number.isFinite(point.lng) || !Number.isFinite(tolKm)) return null;
  let best = null;
  let gap = Infinity;
  for (const r of Array.isArray(rings) ? rings : []) {
    const d = Math.abs(haversineKm(point, r) - r.rangeKm);
    if (d <= tolKm && d < gap) { best = r; gap = d; }
  }
  return best;
}

// Taranan hedef neden gorulmedi (misses.reason, sensors.off)
export const MISS_REASONS = Object.freeze({
  out_of_range: { label: 'menzil dışında', labelEn: 'out of range' },
  stealth: { label: 'gizliliği keşfi aşıyor', labelEn: 'its stealth beats the detection score' },
  class_air: { label: 'İHA uçağı göremez', labelEn: 'a drone cannot see aircraft' },
  class_submarine: { label: 'denizaltıyı yalnız gemi sensörü bulur', labelEn: 'only a ship sensor finds a submarine' },
  jammed: { label: 'sensör karıştırma altında', labelEn: 'the sensor is being jammed' },
  sensor_down: { label: 'sensör yarımdan az kaldı', labelEn: 'less than half a sensor is left' },
  grounded: { label: 'İHA cephanesiz, kalkamıyor', labelEn: 'the drone has no ammunition and cannot fly' },
  no_detection: { label: 'sensörün keşif puanı 0', labelEn: 'the sensor has a detection score of 0' },
});

// Ikon neden tarama disi (skipped.reason)
export const SKIP_REASONS = Object.freeze({
  no_faction: { label: 'taraf seçilmemiş', labelEn: 'no party selected' },
  no_forces: { label: 'birlik satırı yok', labelEn: 'no unit rows' },
  unknown_type: { label: 'birlik türü silinmiş', labelEn: 'its unit type was deleted' },
  zero_count: { label: 'birlik sayısı 0', labelEn: 'the unit count is 0' },
  no_point: { label: 'konumu yok', labelEn: 'no position' },
  destroyed: { label: 'durumu "İmha Edildi"', labelEn: 'its status is "Destroyed"' },
});

// Savas sekmesindeki tarama tercihleri ve varsayilanlari (SPEC-v11 karar 5). Tercih tarayicida saklanir, oturuma yazilmaz.
//   contact: temas kesfi (15 km)            visual: gozle kesif (MANPADS, ucaksavar)
//   engine : motorla tutarlilik (strict + jamming)
//   allies : muttefik sensoru               wide  : tarafsiz ve ateskes ciftleri de taranir
export const SCAN_PREFS = Object.freeze({ contact: true, visual: true, engine: true, allies: false, wide: false });

// Saklanan tercih -> tam tercih nesnesi. Eksik ya da boolean olmayan anahtar varsayilandir
export function normalizeScanPrefs(raw) {
  const out = {};
  for (const [k, def] of Object.entries(SCAN_PREFS)) out[k] = isObj(raw) && typeof raw[k] === 'boolean' ? raw[k] : def;
  return out;
}

// Tercih -> intel:scan op'unun secenekleri
export function scanOptionsOf(prefs) {
  const p = normalizeScanPrefs(prefs);
  return {
    contact: p.contact, visual: p.visual, allies: p.allies, jamming: p.engine, strict: p.engine,
    relations: p.wide ? [...SCAN_RELATIONS] : ['hostile'],
  };
}

// Op'tan gelen secenekler: bilinmeyen anahtar atilir, true olmayan deger kapalidir, iliski listesi bilinenlere suzulur.
// Nesne degilse null doner (seceneksiz tarama: bugunku kural ve satir bicimi)
export function normalizeScanOptions(raw) {
  if (!isObj(raw)) return null;
  const picked = Array.isArray(raw.relations) ? SCAN_RELATIONS.filter((r) => raw.relations.includes(r)) : [];
  return {
    contact: raw.contact === true, visual: raw.visual === true, allies: raw.allies === true, jamming: raw.jamming === true,
    strict: raw.strict === true, relations: picked.length ? picked : ['hostile'],
  };
}

// Taramanin baktigi her seyin ozeti (IST-12). Tarama anindaki ozet simdikinden farkliysa sonuc eskidir: ikon konumu, faction'i,
// birlik satiri, durumu ya da cephanesi, birlik turunun menzili ve puanlari, iliskiler ya da kosullar degismistir.
export function scanStamp({ items, unitTypes, factions, relations, conditions } = {}) {
  const icons = [];
  for (const it of items || []) {
    if (!it || (it.type !== undefined && it.type !== 'marker')) continue;
    const c = it.geometry && it.geometry.coordinates;
    icons.push([
      it.id, it.factionId || '', Array.isArray(c) ? [c[0], c[1]] : null,
      (Array.isArray(it.forces) ? it.forces : []).map((r) => [r.typeId, r.count]),
      it.status === 'destroyed' ? 1 : 0, it.ammo === 0 ? 1 : 0,
    ]);
  }
  const types = (unitTypes || []).map((u) => [
    u.id, u.category, u.rangeKm ?? null, u.multiplier ?? null,
    ...['detection', 'stealth', 'jamming'].map((k) => (u.scores && u.scores[k] !== undefined ? u.scores[k] : null)),
  ]);
  const rel = Object.entries(isObj(relations) ? relations : {}).sort((a, b) => (a[0] < b[0] ? -1 : 1));
  const cond = isObj(conditions) ? [conditions.time || '', conditions.weather || ''] : null;
  return JSON.stringify([icons, types, (factions || []).map((f) => f && f.id), rel, cond]);
}

const pointOf = (item) => {
  const c = item && item.geometry && item.geometry.coordinates;
  return Array.isArray(c) && Number.isFinite(c[0]) && Number.isFinite(c[1]) ? { lat: c[1], lng: c[0] } : null;
};

const scoreOf = (type, key) => {
  const v = Number(type.scores && type.scores[key]);
  return Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : DEFAULT_SCORE;
};

const rangeOf = (type, cat) => (Number.isFinite(type.rangeKm) && type.rangeKm >= 0 ? type.rangeKm : cat.rangeKm);

// Ikonun sayilan satirlari: bilinen tur, sayi 0'dan buyuk
function rowsOf(item, types) {
  const out = [];
  for (const row of (item && item.forces) || []) {
    const type = types.get(row.typeId);
    const cat = type ? unitCategory(type.category) : null;
    if (cat && Number(row.count) > 0) out.push({ type, cat, count: Number(row.count) });
  }
  return out;
}

// Sayilan satiri olmayan ikon neden taranmiyor: hic satir yok, turu silinmis ya da sayisi 0
function noRowsReason(item, types) {
  const all = Array.isArray(item.forces) ? item.forces : [];
  if (!all.length) return 'no_forces';
  const known = all.some((row) => {
    const type = row && types.get(row.typeId);
    return !!(type && unitCategory(type.category));
  });
  return known ? 'zero_count' : 'unknown_type';
}

// Ag sensoru (motorun sensorRole 'network' kurali): radar, SAM, kendi kesfi olan gemi ve IHA. MANPADS, ucaksavar ve pilot gozle
// gorur, seceneksiz tarama onlari saymaz
function sensorOf(row) {
  const { type, cat } = row;
  const has = (k) => cat.attrs.includes(k);
  let detection = has('detection') ? scoreOf(type, 'detection') : 0;
  if (cat.fire === 'sensor') {
    const mult = Number.isFinite(type.multiplier) ? Math.max(0.1, Math.min(5, type.multiplier)) : 1;
    detection = Math.min(MAX_SENSOR_DETECTION, detection * mult);
  }
  const network = cat.fire === 'sensor' || cat.key === 'sam' || (cat.key !== 'manpads' && cat.key !== 'aa_gun' && detection > 0);
  if (!network) return null;
  return { detection, range: rangeOf(type, cat), sea: cat.targetClass === 'sea', drone: cat.key === 'drone' };
}

// Ikonun bakan satirlari. kind: 'network' (bugunku kural), 'visual' (secenek: MANPADS ve ucaksavar kendi menzilinde; gece ve sis
// kesfini dusurur), 'contact' (secenek: hava sinifi olmayan satiri olan ikon CONTACT_KM icinde). off: strict secenegiyle
// motorun saymadigi sensor (yarim sensor, cephanesiz IHA, kesfi 0 ag sensoru); listede kalir, gormez.
function eyesOf(item, rows, opt, env) {
  const out = [];
  for (const row of rows) {
    const { type, cat, count } = row;
    const net = sensorOf(row);
    if (net) {
      const s = { kind: 'network', typeId: type.id, range: net.range, detection: net.detection, sea: net.sea, drone: net.drone };
      if (opt.strict) {
        if (count < SENSOR_MIN_COUNT) s.off = 'sensor_down';
        else if (cat.targetClass === 'air' && ammoFactor(item.ammo, 'air') === 0) s.off = 'grounded';
        else if (!(net.detection > 0)) s.off = 'no_detection';
      }
      out.push(s);
    } else if (opt.visual && (cat.key === 'manpads' || cat.key === 'aa_gun')) {
      const s = { kind: 'visual', typeId: type.id, range: rangeOf(type, cat), detection: scoreOf(type, 'detection') - env.visual };
      if (opt.strict && count < SENSOR_MIN_COUNT) s.off = 'sensor_down';
      out.push(s);
    }
  }
  if (opt.contact && rows.some((r) => r.cat.targetClass !== 'air' && (!opt.strict || r.count >= SENSOR_MIN_COUNT))) {
    out.push({ kind: 'contact', typeId: null, range: CONTACT_KM });
  }
  return out;
}

// Satirin gizliligi. Gizlilik puani olmayan satir (tank, piyade, gemi) motorda her zaman gorulur: sensorun menzilindeyse ikon
// bulunur. Gizlilik puani olan satir (ucak, denizalti) motordaki gibi tur basina sansla gorulur. Sinif kimin gorebilecegini
// belirler: ucagi IHA bulamaz, denizaltiyi yalniz gemi sensoru bulur (motorun canSense kurali)
function hiddenOf({ type, cat }) {
  if (!cat.attrs.includes('stealth')) return null;
  return { stealth: scoreOf(type, 'stealth'), cls: cat.targetClass, key: cat.key };
}

// Sensorun bu satiri gorme sansi (0 gormez, 1 kesin) ve gormuyorsa nedeni.
//   network: motorun ag sensoru kurali, fark 15 ve ustu hic gorulmez; jam > 0 ise kesif karistirmayla duser, real (denge realWar) iken
//            karistirilan sensor gordugunun bir kismini yine secer (SPEC-v47 C3, combat-real.js netChance)
//   visual : gizlilik yarim etkili (VISUAL_STEALTH), denizalti gorulmez
//   contact: gizliligi olmayan satir kesin, gizli satir hic
function lookAt(s, hidden, jam, real) {
  if (!hidden) return { chance: 1 };
  if (s.kind === 'contact') return { chance: 0, reason: 'stealth', stealth: hidden.stealth };
  if (hidden.key === 'submarine' && !(s.kind === 'network' && s.sea)) return { chance: 0, reason: 'class_submarine' };
  if (hidden.cls === 'air' && s.drone) return { chance: 0, reason: 'class_air' };
  if (s.kind === 'visual') {
    const gap = hidden.stealth * VISUAL_STEALTH - s.detection;
    return gap < STEALTH_SAFE_GAP ? { chance: detectionChance(gap) }
      : { chance: 0, reason: 'stealth', stealth: hidden.stealth, detection: s.detection, gap };
  }
  const detection = jam > 0 ? jammedDetection(s.detection, jam) : s.detection;
  const gap = hidden.stealth - detection;
  const chance = netChance(hidden.stealth, { detection: s.detection, jam }, real);
  if (gap < STEALTH_SAFE_GAP || chance >= 0.01) return { chance };
  const jammed = jam > 0 && hidden.stealth - s.detection < STEALTH_SAFE_GAP;
  return { chance: 0, reason: jammed ? 'jammed' : 'stealth', stealth: hidden.stealth, detection, gap };
}

const rankOf = (res) => REASON_RANK[res.reason] || 0;
const gapOf = (res) => (Number.isFinite(res.gap) ? res.gap : Infinity);

// Gormeyen iki sonuctan hangisi gormeye daha yakin: once neden sirasi, sonra kucuk fark (gizlilik - kesif ya da km - menzil),
// sonra yakin olan sensor
function closer(a, akm, b, bkm) {
  if (rankOf(a) !== rankOf(b)) return rankOf(a) > rankOf(b);
  if (gapOf(a) !== gapOf(b)) return gapOf(a) < gapOf(b);
  return akm < bkm;
}

// Yeni goren sensor eldekinden iyi mi: sans, sonra kendi sensoru, sonra yol (ag, gozle, temas), sonra mesafe
function better(chance, via, kind, km, best) {
  if (chance !== best.chance) return chance > best.chance;
  if (!via !== !best.via) return !via;
  if (HOW_RANK[kind] !== HOW_RANK[best.s.kind]) return HOW_RANK[kind] < HOW_RANK[best.s.kind];
  return km < best.km;
}

// Tarama raporu (SPEC-v11 karar 5-6).
// { items, unitTypes, factions, relations, conditions, balance, options } ->
//   { detections, sensors, misses, skipped, pairs, blind }
//
// options verilmezse kural ve detections bicimi bugunkuyle birebir aynidir (detections() bunu dondurur):
//   [{ factionId, itemId, by, km, chance? }]; by hedefi goren en yakin kendi ikonu, chance bakan sensorlerin en iyisi.
// options bir nesneyse (bos nesne dahil) temas satiri tek bir sensoru anlatir: en iyi sansla goren (esitse kendi sensoru, sonra
// ag / gozle / temas sirasi, sonra en yakin):
//   { factionId, itemId, by, km, chance?, how: 'network'|'visual'|'contact', sensor: { typeId, rangeKm, detection? }, via? }
//   via: temas dost faction'in sensorunden geliyorsa o faction.
// Secenekler (hepsi varsayilan kapali):
//   contact  : hava sinifi olmayan satiri olan ikon CONTACT_KM (15 km) icindeki ikonun gizliligi olmayan satirini gorur
//   visual   : MANPADS ve ucaksavar kendi menzilinde; ucak icin motorun gozle kesif formulu (gece ve sis kesfi dusurur)
//   allies   : iliskisi 'ally' olan faction'in sensoru da bakar (via ile yazilir)
//   jamming  : dusman elektronik harp menzilindeki ag sensorunun kesfi jammedDetection ile duser
//   strict   : yarim sensor (sayi 0,5 alti), cephanesiz IHA, kesfi 0 ag sensoru ve durumu "imha edildi" ikon sayilmaz
//   relations: taranacak iliskiler, varsayilan ['hostile']; 'ceasefire' ve 'neutral' eklenebilir, 'ally' hic taranmaz
// sensors: [{ factionId, itemId, typeId, kind, rangeKm, detection?, off?, jam? }] bakan her satir (off: strict ile sayilmadi)
// misses : [{ factionId, itemId, reason, how, by, typeId, km, rangeKm, stealth?, detection?, air?, via? }] taranan ama
//          gorulmeyen hedef ve gormeye en cok yaklasan sensor. reason: out_of_range, stealth, class_air, class_submarine,
//          jammed, sensor_down, grounded, no_detection. air: hedef yalniz ucaklardan olusuyor (ussu menzil disinda, motor onu
//          ucarken gorebilir). Hic sensoru olmayan faction icin satir yazilmaz (blind).
// skipped: [{ itemId, reason }] tarama disi ikon: no_faction, no_forces, unknown_type, zero_count, no_point, destroyed
// pairs  : [{ a, b, relation }] ikisinin de taranabilir ikonu olan ama iliskisi taranmayan faction ciftleri
// blind  : taranabilir ikonu olan ama calisan kendi sensoru olmayan factionlar
// conditions ve balance yalniz gozle kesfi etkiler (gece ve sis); ag sensorleri motordaki gibi etkilenmez.
export function scanReport(input) {
  const { items, unitTypes, factions, relations, conditions, balance } = input || {};
  const raw = input && input.options;
  const legacy = !isObj(raw);
  const opt = legacy ? {} : {
    contact: raw.contact === true, visual: raw.visual === true, allies: raw.allies === true, jamming: raw.jamming === true,
    strict: raw.strict === true,
  };
  let scanned = ['hostile'];
  if (!legacy && Array.isArray(raw.relations)) {
    const picked = SCAN_RELATIONS.filter((r) => raw.relations.includes(r));
    if (picked.length) scanned = picked;
  }
  const real = !!balance && balance.realWar >= 1;
  const env = opt.visual ? conditionEffects(conditions, balance) : { visual: 0 };
  const types = new Map((unitTypes || []).map((u) => [u.id, u]));
  const report = { detections: [], sensors: [], misses: [], skipped: [], pairs: [], blind: [] };

  const icons = [];
  for (const item of items || []) {
    if (!item || (item.type !== undefined && item.type !== 'marker')) continue;
    if (!item.factionId) { report.skipped.push({ itemId: item.id, reason: 'no_faction' }); continue; }
    const at = pointOf(item);
    const rows = rowsOf(item, types);
    if (!rows.length) { report.skipped.push({ itemId: item.id, reason: noRowsReason(item, types) }); continue; }
    if (!at) { report.skipped.push({ itemId: item.id, reason: 'no_point' }); continue; }
    if (opt.strict && item.status === 'destroyed') { report.skipped.push({ itemId: item.id, reason: 'destroyed' }); continue; }
    icons.push({
      item, at, rows, eyes: eyesOf(item, rows, opt, env), hidden: rows.map(hiddenOf), jam: 0,
      airOnly: rows.every((r) => r.cat.targetClass === 'air'),
    });
  }

  // Elektronik harp (motorun jamCover kurali): calisan ew satirinin menzilindeki dusman ikonun ag sensorleri en buyuk
  // karistirma puanini alir (toplanmaz). Mesafe ikonlar arasidir
  if (opt.jamming) {
    const jammers = [];
    for (const x of icons) {
      for (const r of x.rows) {
        if (r.cat.fire !== 'jammer' || r.count < SENSOR_MIN_COUNT) continue;
        const jamming = r.cat.attrs.includes('jamming') ? scoreOf(r.type, 'jamming') : 0;
        if (jamming > 0) jammers.push({ icon: x, jamming, range: rangeOf(r.type, r.cat) });
      }
    }
    for (const x of jammers.length ? icons : []) {
      if (!x.eyes.some((s) => s.kind === 'network')) continue;
      for (const j of jammers) {
        if (j.jamming <= x.jam || relationOf(relations, x.item.factionId, j.icon.item.factionId) !== 'hostile') continue;
        if (haversineKm(x.at, j.icon.at) <= j.range) x.jam = j.jamming;
      }
    }
  }

  for (const x of icons) {
    for (const s of x.eyes) {
      report.sensors.push({
        factionId: x.item.factionId, itemId: x.item.id, typeId: s.typeId, kind: s.kind, rangeKm: s.range,
        ...(s.kind === 'contact' ? {} : { detection: s.detection }),
        ...(s.off ? { off: s.off } : {}),
        ...(s.kind === 'network' && x.jam > 0 ? { jam: x.jam } : {}),
      });
    }
  }

  const present = new Set(icons.map((x) => x.item.factionId));
  const list = [...new Set((factions || []).map((f) => f && f.id).filter(Boolean))];
  for (let i = 0; i < list.length; i++) {
    for (let k = i + 1; k < list.length; k++) {
      const relation = relationOf(relations, list[i], list[k]);
      if (present.has(list[i]) && present.has(list[k]) && !scanned.includes(relation)) report.pairs.push({ a: list[i], b: list[k], relation });
    }
  }

  for (const faction of factions || []) {
    const fid = faction && faction.id;
    if (!fid) continue;
    const own = icons.filter((x) => x.item.factionId === fid && x.eyes.length);
    if (present.has(fid) && !own.some((x) => x.eyes.some((s) => !s.off)) && !report.blind.includes(fid)) report.blind.push(fid);
    const lookers = own.map((icon) => ({ icon, via: null }));
    if (opt.allies) {
      for (const x of icons) {
        const f = x.item.factionId;
        if (f !== fid && x.eyes.length && relationOf(relations, fid, f) === 'ally') lookers.push({ icon: x, via: f });
      }
    }
    if (!lookers.length) continue;
    for (const target of icons) {
      const tf = target.item.factionId;
      if (tf === fid || !scanned.includes(relationOf(relations, fid, tf))) continue;
      let nearest = null; // seceneksiz satir: goren en yakin ikon
      let top = 0; // seceneksiz satir: bakanlarin en iyi sansi
      let best = null; // en iyi sansla goren tek sensor
      let fail = null; // gormeye en cok yaklasan sensor
      for (const { icon: eye, via } of lookers) {
        const km = haversineKm(eye.at, target.at);
        let sees = 0;
        for (const s of eye.eyes) {
          let res = null;
          if (s.off) res = { chance: 0, reason: s.off };
          else if (km > s.range) res = { chance: 0, reason: 'out_of_range', gap: km - s.range };
          else {
            for (const h of target.hidden) {
              const one = lookAt(s, h, eye.jam, real);
              if (!res || one.chance > res.chance || (!one.chance && !res.chance && closer(one, 0, res, 0))) res = one;
            }
          }
          if (res.chance > 0) {
            sees = Math.max(sees, res.chance);
            if (!best || better(res.chance, via, s.kind, km, best)) best = { chance: res.chance, via, s, km, by: eye.item.id, jam: eye.jam };
          } else if (!fail || closer(res, km, fail.res, fail.km)) {
            fail = { res, via, s, km, by: eye.item.id };
          }
        }
        if (!sees) continue;
        top = Math.max(top, sees);
        if (!nearest || km < nearest.km) nearest = { by: eye.item.id, km };
      }
      if (best && legacy) {
        report.detections.push({
          factionId: fid, itemId: target.item.id, by: nearest.by, km: round1(nearest.km),
          ...(top < 1 ? { chance: Math.round(top * 100) / 100 } : {}),
        });
      } else if (best) {
        const s = best.s;
        const detection = s.kind === 'network' && best.jam > 0 ? jammedDetection(s.detection, best.jam) : s.detection;
        report.detections.push({
          factionId: fid, itemId: target.item.id, by: best.by, km: round1(best.km),
          ...(best.chance < 1 ? { chance: Math.round(best.chance * 100) / 100 } : {}),
          how: s.kind,
          sensor: { typeId: s.typeId, rangeKm: s.range, ...(s.kind === 'contact' ? {} : { detection }) },
          ...(best.via ? { via: best.via } : {}),
        });
      } else if (fail) {
        const { res, s } = fail;
        report.misses.push({
          factionId: fid, itemId: target.item.id, reason: res.reason, how: s.kind, by: fail.by, typeId: s.typeId,
          km: round1(fail.km), rangeKm: s.range,
          ...(res.stealth !== undefined ? { stealth: res.stealth } : {}),
          ...(res.detection !== undefined ? { detection: res.detection } : {}),
          ...(res.reason === 'out_of_range' && target.airOnly ? { air: true } : {}),
          ...(fail.via ? { via: fail.via } : {}),
        });
      }
    }
  }
  return report;
}

// { items, unitTypes, factions, relations, conditions, balance } -> [{ factionId, itemId, by, km, chance? }]
// Her faction icin kendi ikonlarindaki ag sensorlerinin menzilinde olan dusman (hostile) ikonlar. Ikon satir satir okunur:
// gizliligi olmayan bir satiri sensorun menzilindeyse ikon gorulur; yalniz gizli satirlardan olusan ikon gizlilik - kesif <
// STEALTH_SAFE_GAP ise gorulur (fark 15 ve ustu hic gorulmez). Tek gizli ucak yuzlerce tanki saklamaz. chance: catismada tur
// basina gorulme sansi (motorun detectionChance'i, en iyi sensor ve en gorunur satir); kesin gorulen ikonda alan yazilmaz.
// Birden cok sensor goruyorsa en yakini yazilir. conditions ve balance ag sensorlerini etkilemez (gece ve sis yalniz gozle
// kesfi zayiflatir); imza sunucu ve istemci icin motorla ayni tutuldu. Secenek almaz: scanReport'un seceneksiz hali.
export function detections({ items, unitTypes, factions, relations } = {}) {
  return scanReport({ items, unitTypes, factions, relations }).detections;
}
