// Temasa ilerleme plani (docs/SPEC-v11.md karar 1-4; docs/denetim/analiz-2026-11-14/savas.md bolum 5).
// Kurgusal Model BM kriz oyunu mekanigi: birlik puanlarini kullanici yazar, burada gercek dunya verisi yoktur.
// Saf fonksiyonlar: ag, disk, saat, rastgele yok. Sunucu (server/ops.js battleSides) motor girdisini, istemci
// (public/js/battle.js) pencere onizlemesini ayni koddan kurar; ikisi kimin nereye gidecegi konusunda ayrismaz.
// Motor (shared/combat.js) degismez: yalniz birimlerin lat/lng degeri planlanan noktadan verilir.
import { withPairedNames } from './paired-names.js';
import { haversineKm, OBSERVER_KM } from './strike.js';
import { unitCategory } from './units.js';
import { canSeeEntity, isAdmin } from './visibility.js';

// Ilerleyen ikon capasina bundan fazla yaklasmaz. Ayni yanin ikonlari da varis noktasinda birbirine bundan yakin
// konmaz (inceleme M-5), halkada bos yuva oldukca: 1 km menzilli piyadede bir capanin cevresine bu aralikla 12 ikon
// sigar; daha kalabalik kuvvette halka siklasir (tam menzil korunur, aralik 0,5 km'nin altina iner).
export const ADVANCE_MIN_KM = 0.5;
export const ADVANCE_MAX_KM = 300; // tek catismada bir ikonun en cok ilerleyecegi yol
export const ADVANCE_SUPPORT_SHARE = 0.9; // destek ikonu en kisa dolayli menzilinin bu payina kadar yaklasir
export const ADVANCE_FAN_DEG = 30; // ayni hedefe giden ikonlarin yay araligi
export const ADVANCE_FAN_SLOTS = 12; // bir halkadaki yuva (12 x 30 derece tam cember)
// Hedef mesafeden bu kadar iceride durulur: koordinat 6 haneye yuvarlaninca ikon menzilin 5 cm disinda kalip tam ates
// yerine temas atesine dusmesin (savas.md S-8 ile ayni esik sorunu)
export const ADVANCE_MARGIN_KM = 0.02;
// Bundan kisa yol hareket sayilmaz (yalniz sifir uzunlukta yuruyusu eler). Inceleme M-4: esik 50 m iken menzilin
// 0-30 m disindaki ikon "yol kisa" diye yerinde kaliyor, tam ates yerine temas atesine dusuyordu.
export const ADVANCE_NEAR_KM = 0.001;
// Deniz engeli: yolda bundan uzun kesintisiz su varsa ikon ilerlemez. Yukseklik verisi yokken yalniz ulke poligonuna
// bakilir (1:50m kiyi kabadir), esik ikinci degere cikar
export const ADVANCE_WATER_KM = 2;
export const ADVANCE_WATER_APPROX_KM = 5;
export const ADVANCE_PATH_STEP_KM = 0.5;
// 300 km / 0,5 km + 1 (inceleme M-7): en uzun yolda da ornek araligi 0,5 km kalir, 2 km su kurali hizalamaya bagli olmaz
export const ADVANCE_PATH_POINTS = 601;
// Motorun temas mesafesi (shared/combat.js CONTACT_KM ile ayni sabit): pencere uyarisi ve rapor notu bunu soyler
export const ADVANCE_CONTACT_KM = OBSERVER_KM;
// Ikonun ilerlememe nedenleri (report.stayed[].reason). no_anchor: karsi yanda yaklasilacak kara ikonu yok; ship: ikon
// gemi satiri tasidigi icin sabit; edge: varis noktasi haritanin tekrar eden kopyalarinin disina dusuyor (inceleme M-6)
// engaged (SPEC-v13 M-1): ikon karsi yanin bir yuruyusunun hedefiydi; yuruseydi ona ilerleyeni (targetId) menzil
// disinda birakacakti
export const STAY_REASONS = Object.freeze(['fort', 'water', 'far', 'unchecked', 'no_anchor', 'ship', 'edge', 'engaged']);
// SPEC-v12 3.1: karargah, ikmal ve elektronik harp ikonu ilerleyen dost ikonlari kapsama menzilinde tutacak kadar ilerler.
// En uzaktaki ilerleyen dost ikona kapsama menzilinin bu payi kalana dek yaklasir
export const ADVANCE_FOLLOW_SHARE = 0.8;
// Cephenin gerisi: izleyen ikon, en yakin karsi ikona o ikona en yakin dost muharebe ikonundan en az bu kadar uzak durur
export const ADVANCE_FOLLOW_BACK_KM = 2;
const ADVANCE_FOLLOW_STEPS = 40; // izleme hattinda geriye dogru denenen en cok aday nokta
// SPEC-v12 3.2: denizin cevresinden dolasan yolun ara noktalari (move.via) en cok bu kadar olur
export const ADVANCE_VIA_MAX = 20;
const FOLLOW_KEYS = new Set(['hq', 'logistics', 'ew']);

const RAD = Math.PI / 180;
const EARTH_KM = 6371;
const round6 = (v) => Math.round(v * 1e6) / 1e6;
const wrap180 = (v) => (((v % 360) + 540) % 360) - 180;

// a'dan b'ye baslangic kerterizi (radyan, kuzeyden saat yonunde)
function bearing(a, b) {
  const p1 = a.lat * RAD;
  const p2 = b.lat * RAD;
  const dl = (b.lng - a.lng) * RAD;
  return Math.atan2(Math.sin(dl) * Math.cos(p2), Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl));
}

// from noktasindan brg kerterizinde km kadar otedeki nokta (boylam sarilmamis: cagiran kendi dunya kopyasina tasir)
function destination(from, brg, km) {
  const d = km / EARTH_KM;
  const p1 = from.lat * RAD;
  const l1 = from.lng * RAD;
  const p2 = Math.asin(Math.max(-1, Math.min(1, Math.sin(p1) * Math.cos(d) + Math.cos(p1) * Math.sin(d) * Math.cos(brg))));
  const l2 = l1 + Math.atan2(Math.sin(brg) * Math.sin(d) * Math.cos(p1), Math.cos(d) - Math.sin(p1) * Math.sin(p2));
  return { lat: p2 / RAD, lng: l2 / RAD };
}

// Noktayi home'un dunya kopyasina tasir ve 6 haneye yuvarlar (sema ile ayni)
const near = (home, p) => ({ lat: round6(p.lat), lng: round6(home.lng + wrap180(p.lng - home.lng)) });

// from'dan to'ya buyuk daire uzerinde, to'ya keepKm kala duran nokta. from'un dunya kopyasinda kalir; zaten o kadar
// yakinsa from'un kendisi doner
export function pointShortOf(from, to, keepKm) {
  const km = haversineKm(from, to);
  if (!(km > keepKm)) return { lat: from.lat, lng: from.lng };
  return near(from, destination(to, bearing(to, from), Math.max(0, keepKm)));
}

// Yol ornekleri (deniz denetimi): from ve to dahil, yaklasik ADVANCE_PATH_STEP_KM aralikla, en cok ADVANCE_PATH_POINTS.
// Donen: { points: [{ lat, lng }], stepKm }
export function pathSamples(from, to, { stepKm = ADVANCE_PATH_STEP_KM, maxPoints = ADVANCE_PATH_POINTS } = {}) {
  const km = haversineKm(from, to);
  if (!(km > 0)) return { points: [{ lat: from.lat, lng: from.lng }], stepKm: 0 };
  const n = Math.max(2, Math.min(maxPoints, Math.ceil(km / stepKm) + 1));
  const brg = bearing(from, to);
  const points = [];
  for (let i = 0; i < n; i++) points.push(i === 0 ? { lat: from.lat, lng: from.lng } : destination(from, brg, (km * i) / (n - 1)));
  return { points, stepKm: km / (n - 1) };
}

// Ornek dizisindeki en uzun kesintisiz su (km) ve varis noktasinin su olup olmadigi. wet: her ornek icin boolean.
// Her ornek bir adimlik yolu temsil eder: tek islak ornek stepKm sayilir
export function waterRun(wet, stepKm) {
  let best = 0;
  let run = 0;
  for (const w of wet) {
    run = w ? run + 1 : 0;
    if (run > best) best = run;
  }
  const total = stepKm * Math.max(0, wet.length - 1); // yolun tamami: su bundan uzun olamaz
  const km = wet.length > 1 ? Math.min(total, best * stepKm) : best * stepKm;
  return { waterKm: Math.round(km * 100) / 100, endWater: wet.length > 0 && wet[wet.length - 1] === true };
}

// Su olcusu yolu kapatir mi: { waterKm, endWater, approx } -> boolean. Yaklasik denetimde (yalniz ulke poligonu) varis
// noktasinin "suda" gorunmesi tek basina engel degildir: 1:50m poligon kiyidaki karayi disarida birakabilir, karar
// yalniz su uzunluguna (5 km) bakar
export function waterBlocks(w) {
  if (!w || typeof w !== 'object') return false;
  if (w.approx) return Number.isFinite(w.waterKm) && w.waterKm > ADVANCE_WATER_APPROX_KM;
  return w.endWater === true || (Number.isFinite(w.waterKm) && w.waterKm > ADVANCE_WATER_KM);
}

// Ikonun sinifi (canli satirlarina gore). manoeuvre: en az bir dogrudan atisli kara satiri, gemi yok; support: dogrudan
// atisli yok, dolayli atisli kara satiri var; fixed: gemi satiri olan ya da yalniz ucak, hava savunma, radar, karargah,
// ikmal, elektronik harp tasiyan ikon. direct / indirect: o atis bicimindeki en kisa menzil (yoksa Infinity);
// directMax / indirectMax: en uzun menzil (yoksa -1).
// SPEC-v12 3.1: follow, ikonun butun canli satirlari karargah, ikmal ya da elektronik harp ise true (cepheyi izler; kind
// yine 'fixed' kalir, eski kurallar degismez). cover: o satirlarin en kisa kapsama menzili (yoksa Infinity). Baska
// satir tasiyan ikon (piyade + karargah, karargah + hava savunma) bugunku sinifinda kalir
export function classifyUnit(unit, types) {
  let direct = Infinity;
  let indirect = Infinity;
  let directMax = -1;
  let indirectMax = -1;
  let sea = false;
  let cover = Infinity;
  let other = false;
  for (const l of (unit && unit.lines) || []) {
    const type = types.get(l.typeId);
    const cat = type ? unitCategory(type.category) : null;
    if (!cat || !(l.count > 0)) continue;
    const range = Number.isFinite(type.rangeKm) && type.rangeKm >= 0 ? type.rangeKm : cat.rangeKm; // motorla ayni kural
    if (FOLLOW_KEYS.has(cat.key)) cover = Math.min(cover, range);
    else other = true;
    if (cat.group === 'sea') sea = true;
    else if (cat.fire === 'direct') { direct = Math.min(direct, range); directMax = Math.max(directMax, range); }
    else if (cat.fire === 'indirect') { indirect = Math.min(indirect, range); indirectMax = Math.max(indirectMax, range); }
  }
  const kind = sea ? 'fixed' : direct < Infinity ? 'manoeuvre' : indirect < Infinity ? 'support' : 'fixed';
  return { kind, direct, indirect, directMax, indirectMax, sea, follow: cover < Infinity && !other, cover };
}

const typeMap = (unitTypes) => new Map((unitTypes || []).map((u) => [u.id, u]));
const validPos = (u) => !!u && Number.isFinite(u.lat) && Number.isFinite(u.lng) && Math.abs(u.lat) <= 90;
const blockedInfo = (blocked, id) => {
  if (!blocked) return null;
  if (blocked instanceof Map) return blocked.has(id) ? (blocked.get(id) || {}) : null;
  if (blocked instanceof Set) return blocked.has(id) ? {} : null;
  return Object.prototype.hasOwnProperty.call(blocked, id) ? (blocked[id] || {}) : null;
};

// sides: [{ posture, units: [{ itemId, lat, lng, lines: [{ typeId, count }], fort?, reserve? }] }, { ... }] (motor girdisinin
// bicimi). reserve: true ihtiyat ikonudur (catismaya sonradan girer): capa ve destek hedefi olmaz (inceleme M-1).
// blocked: ilerleyemeyen ikonlar (Map / nesne: itemId -> { waterKm?, endWater?, approx?, unchecked? } ya da Set). Deniz
// engelini yalniz sunucu bilir (server/war-runner.js doldurur); istemci onizlemesi bos verir.
// routes (SPEC-v12 3.2): duz yolu denizle kesilen ikon icin kara uzerinden bulunan yol (Map / nesne: itemId ->
// { to: { lat, lng }, via: [{ lat, lng }], km }). Yalniz planin o ikon icin sectigi varis noktasi to ile ayniysa
// kullanilir: yuruyus via tasir, km yol uzunlugudur (maxKm sinirina dahil). Yine yalniz sunucu doldurur.
// Donen:
//   moves:  [{ itemId, from: { lat, lng }, to: { lat, lng }, km, targetId, gapKm, via?, follow? }]  (gapKm: varista
//           capaya kalan mesafe; via: dolasma yolunun ara noktalari; follow: true cepheyi izleyen destek ikonu, targetId
//           izledigi DOST ikon, gapKm ona kalan mesafe)
//   stayed: [{ itemId, reason: STAY_REASONS'tan biri, km?, targetId?, waterKm?, approx? }]
//   positions: Map(itemId -> { lat, lng })  her ikonun catismadaki yeri (oynamayan icin kendi yeri)
//   attacking: en az bir kuvvet Taarruz durusunda mi (degilse plan bostur)
// landings (SPEC-v44 1.4, "Denizden cikarma"): yolu denizle kesilen ama kiyiya cikan ikon (itemId -> { aim: planin sectigi varis, at?: suya
// dusen varisin yerine en yakin kiyi, waterKm }). Yuruyus duz gider; landing: true, waterKm ve varis kaydiysa aim tasir. null: cikarma
// istenmedi, plan bugunkuyle ayni. Cikarmada iki yan yolun (denizin) ortasinda bulusmaz: cikan yan karsi kiyiya gider
export function planAdvance({ sides, unitTypes, blocked = null, routes = null, landings = null, maxKm = ADVANCE_MAX_KM } = {}) {
  const types = typeMap(unitTypes);
  const pos = new Map();
  const info = new Map();
  const list = (Array.isArray(sides) ? sides : []).slice(0, 2).map((s) => ({
    posture: s && s.posture,
    units: ((s && s.units) || []).filter((u) => u && typeof u.itemId === 'string' && validPos(u)),
  }));
  while (list.length < 2) list.push({ posture: '', units: [] });
  for (const s of list) {
    for (const u of s.units) {
      pos.set(u.itemId, { lat: u.lat, lng: u.lng });
      info.set(u.itemId, classifyUnit(u, types));
    }
  }
  const moves = [];
  const stayed = [];
  const moved = new Set();
  const noted = new Set();
  const at = (u) => pos.get(u.itemId);
  const kmBetween = (a, b) => haversineKm(at(a), at(b));
  const byId = (a, b) => (a.itemId < b.itemId ? -1 : a.itemId > b.itemId ? 1 : 0);
  const stay = (u, reason, extra = {}) => {
    if (noted.has(u.itemId)) return;
    noted.add(u.itemId);
    stayed.push({ itemId: u.itemId, reason, ...extra });
  };
  // Ikon yerinden oynayabilir mi (tahkimat ve deniz engeli); oynayamiyorsa nedeni yazilir
  const held = (u, needKm, targetId) => {
    if (u.fort) { stay(u, 'fort', { km: Math.round(needKm * 10) / 10, targetId }); return true; }
    const b = blockedInfo(blocked, u.itemId);
    if (b) {
      stay(u, b.unchecked ? 'unchecked' : 'water', {
        km: Math.round(needKm * 10) / 10, targetId,
        ...(Number.isFinite(b.waterKm) ? { waterKm: b.waterKm } : {}), ...(b.approx ? { approx: true } : {}),
        ...(b.noRoute === true && !b.unchecked ? { noRoute: true } : {}), // dolasma yolu arandi, bulunamadi
      });
      return true;
    }
    return false;
  };
  const free = (u) => !u.fort && !blockedInfo(blocked, u.itemId);
  // Dolasma yolu yalniz plan ayni varis noktasini sectiyse gecerlidir (yuva kayarsa sunucu yolu yeniden arar)
  const routeOf = (u, to) => {
    const r = blockedInfo(routes, u.itemId);
    if (!r || !r.to || r.to.lat !== to.lat || r.to.lng !== to.lng || !(r.km > 0)) return null;
    const via = (Array.isArray(r.via) ? r.via : []).filter(validPos).slice(0, ADVANCE_VIA_MAX).map((p) => ({ lat: p.lat, lng: p.lng }));
    return via.length ? { via, km: r.km } : null;
  };
  // SPEC-v13 M-1: karsi yanin planlanmis bir yuruyusunun hedefi olan ikon, to noktasina gidince o yuruyusun ikonunu
  // (son konumundan) menzil disinda birakir mi; birakirsa o yuruyusu doner. Menzil planin hedefledigi menzildir: manevra
  // ikonunda en kisa dogrudan, destek ikonunda en kisa dolayli menzil. Cepheyi izleyen yuruyus (follow) dost ikona gider,
  // sayilmaz
  const sideOf = new Map();
  list.forEach((s, k) => { for (const u of s.units) sideOf.set(u.itemId, k); });
  const reachOfMover = (id) => {
    const c = info.get(id);
    return Math.max(ADVANCE_MIN_KM, c.kind === 'manoeuvre' ? c.direct : c.kind === 'support' ? c.indirect : Infinity);
  };
  const pinnedBy = (u, to) => moves.find((m) => m.targetId === u.itemId && !m.follow
    && sideOf.get(m.itemId) !== sideOf.get(u.itemId) && haversineKm(pos.get(m.itemId), to) > reachOfMover(m.itemId) + 1e-6) || null;
  const targetAt = new Map(); // yuruyus -> hedefin o anki konum nesnesi (plan sonunda gapKm yeniden hesabi)
  // pin: true ise (2. ve 3. asama) yukaridaki kural yuruyusun son adiminda denetlenir; diger engeller once gelir, neden
  // notu eskisiyle ayni kalir
  const landingAt = (u, to) => {
    const r = blockedInfo(landings, u.itemId);
    return r && r.aim && r.aim.lat === to.lat && r.aim.lng === to.lng ? r : null;
  };
  const tryMove = (u, aim, target, aimGapKm, extra = null, pin = false) => {
    if (moved.has(u.itemId)) return false;
    const from = { lat: u.lat, lng: u.lng };
    const shore = landingAt(u, aim);
    const to = shore && shore.at ? near(from, shore.at) : aim;
    const gapKm = to === aim ? aimGapKm : haversineKm(to, pos.get(target.itemId));
    const straight = haversineKm(from, to);
    if (straight < ADVANCE_NEAR_KM) return false;
    const route = routeOf(u, to);
    const km = route ? Math.max(straight, route.km) : straight;
    if (held(u, km, target.itemId)) return false;
    // km yukari yuvarlanir: 300,2 km'lik yol notta "300 km, sinir 300 km" diye celiskili yazilmasin (inceleme M-6)
    if (km > maxKm) { stay(u, 'far', { km: Math.ceil(km), targetId: target.itemId }); return false; }
    if (!(Math.abs(to.lng) <= 540)) { stay(u, 'edge', { km: Math.ceil(km), targetId: target.itemId }); return false; }
    const by = pin ? pinnedBy(u, to) : null;
    if (by) { stay(u, 'engaged', { targetId: by.itemId }); return false; }
    pos.set(u.itemId, to);
    moved.add(u.itemId);
    const move = {
      itemId: u.itemId, from, to, km: Math.round(km * 10) / 10, targetId: target.itemId, gapKm: Math.round(gapKm * 100) / 100,
      ...(route ? { via: route.via } : {}), ...(extra || {}),
      ...(shore ? { landing: true, waterKm: shore.waterKm, ...(to === aim ? {} : { aim }) } : {}),
    };
    moves.push(move);
    targetAt.set(move, pos.get(target.itemId));
    return true;
  };
  const attacking = list.some((s) => s.posture === 'attack');
  // Inceleme M-1: ihtiyat ikonu catismaya sonradan girer; taarruz eden cepheyi gecip ona yurumesin diye capa ve destek
  // hedefi olamaz. Karsi yanda ihtiyat disi ikon yoksa (sunucu buna izin vermez) butun liste kullanilir.
  const frontOf = (s) => {
    const front = s.units.filter((u) => u.reserve !== true);
    return front.length ? front : s.units;
  };
  // Varis noktasi: capanin cevresinde, capaya aimKm uzakta. Capaya ilk gelen duz hattan gelir; sonrakiler yay dizilir
  // (0, +30, -30, +60, -60 ... derece; halka dolunca yarim adim kayar), capaya uzaklik hep aynidir. Inceleme M-5: aday
  // nokta kendi yaninin bir ikonuna ADVANCE_MIN_KM'den yakinsa siradaki yuva denenir (zaten menzilde duran ikon da yuva
  // tutar, iki ikon ayni noktaya konmaz). Yuvalarin hicbiri bos degilse (tek capaya cok ikon) siradaki yuva kullanilir.
  const spotFor = (slots, side, m, a, aimKm) => {
    const slot = slots.get(a.itemId) || { base: null, n: 0 };
    slots.set(a.itemId, slot);
    const straight = slot.base === null ? pointShortOf(at(m), at(a), aimKm) : null;
    if (straight) slot.base = bearing(at(a), straight);
    const spot = (n) => {
      if (n === 0 && straight) return straight;
      const k = n % ADVANCE_FAN_SLOTS;
      const ring = Math.floor(n / ADVANCE_FAN_SLOTS) % 4;
      const shift = [0, 0.5, 0.25, 0.75][ring] * ADVANCE_FAN_DEG;
      const turn = (k % 2 ? 1 : -1) * Math.ceil(k / 2) * ADVANCE_FAN_DEG + shift;
      return near(at(m), destination(at(a), slot.base + turn * RAD, aimKm));
    };
    const clear = (p) => side.units.every((u) => u.itemId === m.itemId || haversineKm(p, at(u)) >= ADVANCE_MIN_KM - 1e-6);
    for (let i = 0; i < ADVANCE_FAN_SLOTS * 4; i++) {
      const p = spot(slot.n + i);
      if (clear(p)) return { to: p, slot, n: slot.n + i };
    }
    return { to: spot(slot.n), slot, n: slot.n };
  };

  // 1. Manevra ikonlari. Capa: karsi yanin manevra ikonlari; yoksa destek ikonlari; o da yoksa denizde olmayan her ikon
  list.forEach((s, i) => {
    if (s.posture !== 'attack') return;
    const foe = list[1 - i];
    const kindOf = (u) => info.get(u.itemId).kind;
    const front = frontOf(foe);
    let anchors = front.filter((u) => kindOf(u) === 'manoeuvre');
    if (!anchors.length) anchors = front.filter((u) => kindOf(u) === 'support');
    if (!anchors.length) anchors = front.filter((u) => !info.get(u.itemId).sea);
    const movers = s.units.filter((u) => kindOf(u) === 'manoeuvre' && !moved.has(u.itemId));
    // Inceleme M-6: ilerlemeyen ikon nedensiz kalmasin. Gemi satiri tasiyan ikon sabittir; dogrudan atisli kara satiri da
    // varsa ve karsi ikona menzili yetmiyorsa nedeni yazilir. Karsi yanda yaklasilacak kara ikonu yoksa (yalniz gemi)
    // menzil disindaki manevra ikonlari da nedeniyle kalir.
    const nearestOf = (m, pool) => pool.reduce((best, a) => (kmBetween(m, a) < kmBetween(m, best) ? a : best), pool[0]);
    const reachOf = (m) => Math.max(ADVANCE_MIN_KM, info.get(m.itemId).direct);
    if (front.length) {
      for (const m of s.units.filter((u) => info.get(u.itemId).sea && info.get(u.itemId).direct < Infinity).sort(byId)) {
        const a = nearestOf(m, anchors.length ? anchors : front);
        const gap = kmBetween(m, a);
        if (gap > reachOf(m)) stay(m, 'ship', { km: Math.round((gap - reachOf(m)) * 10) / 10, targetId: a.itemId });
      }
      if (!anchors.length) {
        for (const m of [...movers].sort(byId)) {
          const a = nearestOf(m, front);
          const gap = kmBetween(m, a);
          if (gap > reachOf(m)) stay(m, 'no_anchor', { km: Math.round((gap - reachOf(m)) * 10) / 10, targetId: a.itemId });
        }
      }
    }
    if (!anchors.length || !movers.length) return;
    const keepOf = (m, a) => Math.max(ADVANCE_MIN_KM, Math.min(info.get(m.itemId).direct, info.get(a.itemId).direct));
    const nearest = (m) => anchors.reduce((best, a) => (kmBetween(m, a) < kmBetween(m, best) ? a : best), anchors[0]);
    // Oynayamayan ikon capa almaz (baska ikon o capaya gidebilsin); menzil disindaysa nedeni yazilir
    for (const m of movers.filter((u) => !free(u)).sort(byId)) {
      const a = nearest(m);
      const gap = kmBetween(m, a);
      if (gap > keepOf(m, a)) held(m, gap - keepOf(m, a), a.itemId);
    }
    // Atama: once her capaya en yakin bos ikon (en kisa ciftten baslayarak), artanlar kendine en yakin capaya
    const open = new Set(movers.filter(free));
    const assign = new Map();
    const pairs = anchors.flatMap((a) => [...open].map((m) => ({ a, m, km: kmBetween(m, a) })))
      .sort((x, y) => x.km - y.km || byId(x.m, y.m) || byId(x.a, y.a));
    const taken = new Set();
    for (const p of pairs) {
      if (taken.has(p.a) || !open.has(p.m)) continue;
      assign.set(p.m, p.a);
      taken.add(p.a);
      open.delete(p.m);
    }
    for (const m of open) assign.set(m, nearest(m));
    const slots = new Map(); // capa -> { base: ilk gelenin kerterizi, n: yerlesen sayisi } (spotFor)
    const ordered = [...assign].sort((x, y) => kmBetween(x[0], x[1]) - kmBetween(y[0], y[1]) || byId(x[0], y[0]));
    for (const [m, a] of ordered) {
      if (moved.has(m.itemId)) continue;
      const keep = keepOf(m, a);
      let gap = kmBetween(m, a);
      if (gap <= keep) continue; // zaten tam menzilde
      const first = slots.get(a.itemId) || { base: null, n: 0 };
      // Iki yan da Taarruzdaysa eslesen ilk cift yolun ortasinda bulusur
      if (first.n === 0 && !landings && foe.posture === 'attack' && kindOf(a) === 'manoeuvre' && free(a) && !moved.has(a.itemId)) {
        // Son dogrulama M-5 artigi: bulusma noktasi karsi yanin baska bir ikonuna ADVANCE_MIN_KM'den yakinsa m'nin
        // cevresinde ayni uzaklikta, yarim kilometrelik adimlarla yana kaydirilir (iki ikon ust uste konmaz)
        const reach = gap / 2 + keep / 2;
        let half = pointShortOf(at(a), at(m), reach);
        const clearFoe = (p) => foe.units.every((u) => u.itemId === a.itemId || haversineKm(p, at(u)) >= ADVANCE_MIN_KM - 1e-6);
        if (!clearFoe(half)) {
          const brg = bearing(at(m), half);
          const step = Math.min(Math.PI / 6, (ADVANCE_MIN_KM * 1.1) / Math.max(reach, ADVANCE_MIN_KM));
          for (let k = 1; k <= ADVANCE_FAN_SLOTS * 2; k++) {
            const p = near(at(a), destination(at(m), brg + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * step, reach));
            if (clearFoe(p)) { half = p; break; }
          }
        }
        if (tryMove(a, half, m, keep)) gap = kmBetween(m, a);
      }
      const aim = Math.max(0, keep - ADVANCE_MARGIN_KM);
      const { to, slot, n } = spotFor(slots, s, m, a, aim);
      if (tryMove(m, to, a, haversineKm(to, at(a)))) slot.n = n + 1;
    }
  });

  // 2. Destek ikonlari (yalniz dolayli atisli kara): menzili yetmiyorsa en yakin karsi ikona menzilinin %90'i kalana dek
  list.forEach((s, i) => {
    if (s.posture !== 'attack') return;
    const foe = list[1 - i];
    if (!foe.units.length) return;
    const front = frontOf(foe);
    const slots = new Map(); // hedef -> yuva: ayni hedefe gelen destek ikonlari ust uste konmaz (inceleme M-5)
    for (const u of s.units.filter((x) => info.get(x.itemId).kind === 'support' && !moved.has(x.itemId)).sort(byId)) {
      const range = info.get(u.itemId).indirect;
      const target = front.reduce((best, f) => (kmBetween(u, f) < kmBetween(u, best) ? f : best), front[0]);
      const gap = kmBetween(u, target);
      if (gap <= range) continue;
      const keep = Math.max(ADVANCE_MIN_KM, range * ADVANCE_SUPPORT_SHARE);
      const { to, slot, n } = spotFor(slots, s, u, target, keep);
      if (tryMove(u, to, target, keep, null, true)) slot.n = n + 1;
    }
  });

  // 3. Cepheyi izleyen ikonlar (SPEC-v12 3.1): yalniz karargah, ikmal ya da elektronik harp satiri tasiyan ikon. Bu
  // planda ilerleyen dost ikonlardan en uzaktaki kapsama menzilinin disina dustuyse ona dogru, arada menzilin %80'i
  // kalana dek ilerler. Cephenin gerisinde kalir: aday nokta en yakin karsi ikona, o ikona en yakin dost muharebe
  // ikonundan en az ADVANCE_FOLLOW_BACK_KM daha uzak olmali; degilse hat uzerinde geriye dogru siradaki aday denenir
  // (kapsama ile cephe gerisi celisirse cephe gerisi kazanir). Kendi yaninin bir ikonuna ADVANCE_MIN_KM'den yakin
  // nokta da gecilir. Tahkimat, deniz, 300 km ve harita kenari kurallari tryMove'da aynen islenir
  list.forEach((s, i) => {
    if (s.posture !== 'attack') return;
    const led = s.units.filter((u) => moved.has(u.itemId));
    if (!led.length) return;
    const foes = frontOf(list[1 - i]);
    const line = s.units.filter((u) => !info.get(u.itemId).follow);
    const behind = (p) => {
      if (!foes.length) return true;
      const foe = foes.reduce((best, f) => (haversineKm(p, at(f)) < haversineKm(p, at(best)) ? f : best), foes[0]);
      const lead = line.reduce((best, u) => Math.min(best, kmBetween(u, foe)), Infinity);
      return haversineKm(p, at(foe)) >= lead + ADVANCE_FOLLOW_BACK_KM;
    };
    for (const f of s.units.filter((u) => info.get(u.itemId).follow && !moved.has(u.itemId)).sort(byId)) {
      const cover = info.get(f.itemId).cover;
      const far = led.reduce((best, m) => (kmBetween(f, m) > kmBetween(f, best) ? m : best), led[0]);
      const gap = kmBetween(f, far);
      if (gap <= cover) continue; // ilerleyenlerin hepsi kapsamada
      const keep = Math.max(ADVANCE_MIN_KM, cover * ADVANCE_FOLLOW_SHARE);
      const step = Math.max(ADVANCE_MIN_KM, (gap - keep) / ADVANCE_FOLLOW_STEPS);
      const clear = (p) => s.units.every((u) => u.itemId === f.itemId || haversineKm(p, at(u)) >= ADVANCE_MIN_KM - 1e-6);
      for (let k = 0, d = keep; k <= ADVANCE_FOLLOW_STEPS && d < gap; k++, d += step) {
        const p = pointShortOf(at(f), at(far), d);
        if (!behind(p) || !clear(p)) continue;
        tryMove(f, p, far, haversineKm(p, at(far)), { follow: true }, true);
        break;
      }
    }
  });
  // SPEC-v13 M-1: hedefi yuruyusten sonra yer degistiren yuruyusun gapKm degeri son konumlarla yeniden hesaplanir (rapor
  // tablosu ve "X km kaldi" notu motorun gordugu mesafeyi yazsin). Hedefi yerinde kalan yuruyus aynen kalir
  for (const m of moves) {
    const now = pos.get(m.targetId);
    if (now && now !== targetAt.get(m)) m.gapKm = Math.round(haversineKm(m.to, now) * 100) / 100;
  }
  return { moves, stayed, positions: pos, attacking };
}

// Bir ikonun karsi kuvvetteki en yakin ikona uzakligi (km); karsi kuvvet bossa ya da konum yoksa null
export function nearestOpposingKm(unit, foes) {
  if (!validPos(unit)) return null;
  let best = null;
  for (const f of foes || []) {
    if (!validPos(f)) continue;
    const km = haversineKm(unit, f);
    if (best === null || km < best) best = km;
  }
  return best;
}

// Motorun ates kapisina gore ikon bu mesafede hic ates edemeyecek mi (pencere uyarisi; savas.md S-2, S-5).
// Dogrudan atisli kara satiri temas mesafesinde, dolayli atisli satir kendi menzilinde ates eder; ucak, gemi ve
// hava savunma bu uyarinin disindadir (kendi menzil kurallari var, uzaktan vurus penceresi onlari gosterir)
export function silentAt(unit, km, unitTypes) {
  if (!Number.isFinite(km)) return false;
  const c = classifyUnit(unit, unitTypes instanceof Map ? unitTypes : typeMap(unitTypes));
  if (c.kind === 'manoeuvre') return km > Math.max(ADVANCE_CONTACT_KM, c.directMax) && km > c.indirectMax;
  if (c.kind === 'support') return km > c.indirectMax;
  return false;
}

// Catisma penceresinin onizlemesi (savas.md S-2, S-5; 5.6). advance false ise plan yapilmaz, her ikon bugunku yerinde
// degerlendirilir. Deniz engelini yalniz sunucu bilir: istemci blocked vermez, cip "yaklasik" der.
// Donen: { plan, attacking, units: Map(itemId -> { nearKm, afterKm, move, stay, silent }) }
//   nearKm: bugunku yerinden en yakin karsi ikona uzaklik; afterKm: plandan sonraki uzaklik; move / stay: plandaki kayit;
//   silent: catismada hic ates edemeyecek (silentAt, plandan sonraki uzaklikla)
export function advanceOutlook({ sides, unitTypes, advance = true, blocked = null } = {}) {
  const list = (Array.isArray(sides) ? sides : []).slice(0, 2).map((s) => ({ posture: s && s.posture, units: ((s && s.units) || []).filter(validPos) }));
  while (list.length < 2) list.push({ posture: '', units: [] });
  const plan = advance ? planAdvance({ sides: list, unitTypes, blocked }) : { moves: [], stayed: [], positions: new Map(), attacking: false };
  const types = typeMap(unitTypes);
  const moveOf = new Map(plan.moves.map((m) => [m.itemId, m]));
  const stayOf = new Map(plan.stayed.map((x) => [x.itemId, x]));
  const after = (u) => plan.positions.get(u.itemId) || u;
  const units = new Map();
  list.forEach((s, i) => {
    const foes = list[1 - i].units;
    for (const u of s.units) {
      const nearKm = nearestOpposingKm(u, foes);
      const afterKm = nearestOpposingKm(after(u), foes.map(after));
      units.set(u.itemId, {
        nearKm, afterKm, move: moveOf.get(u.itemId) || null, stay: stayOf.get(u.itemId) || null,
        silent: afterKm !== null && silentAt(u, afterKm, types),
      });
    }
  });
  return { plan, attacking: list.some((s) => s.posture === 'attack'), units };
}

// SPEC-v13 M-1: raporun bir yuruyusunde ilerleyen ikonla hedefi arasindaki SON mesafe (km, 2 hane). report.moves ([lng, lat]
// ciftleri) ve report.basis (haritadaki eski konumlar) kullanilir: hedef de yurumusse onun varis noktasi, yurumemisse
// eski yeri. Hedefin yeri bilinmiyorsa (basis tasimayan rapor) kayitli gapKm doner; o da yoksa null. Eski raporlarda
// yuruyus aninda yazilmis gapKm hedef sonradan yer degistirdiyse yanlisti; tablo bunu gostermesin.
export function reportGapKm(report, move) {
  const m = move || {};
  const stored = Number.isFinite(m.gapKm) ? m.gapKm : null;
  const pair = (v) => (Array.isArray(v) && v.length === 2 && Number.isFinite(v[0]) && Number.isFinite(v[1]) ? { lng: v[0], lat: v[1] } : null);
  const to = pair(m.to);
  // Sunucunun yazdigi her raporda basis vardir; tasimayan kayit (elle kurulmus, bozuk) kayitli degeriyle kalir
  if (!report || !to || typeof m.targetId !== 'string' || !Array.isArray(report.basis)) return stored;
  const home = report.basis.find((x) => x && x.itemId === m.targetId);
  if (!home) return stored;
  const moved = (Array.isArray(report.moves) ? report.moves : []).find((x) => x && x.itemId === m.targetId);
  const at = moved ? pair(moved.to) : (validPos(home) ? { lat: home.lat, lng: home.lng } : null);
  if (!at) return stored;
  return Math.round(haversineKm(to, at) * 100) / 100;
}

// ---------------------------------------------------------------- rapor notlari
// Bu notlari motor uretmez: sunucu (server/ops.js storeReport) iliski notlari gibi raporun basina yazar. warn: true olan
// not rapor penceresinde "Uyarilar" kutusunda gosterilir (kalabalik "Etkenler" listesinde kaybolmasin).

const NOTE_NAMES = 6; // bir notta adi yazilan en cok ikon; kalani sayi olarak yazilir
const trNum = (v) => String(v).replace('.', ',');
const shortKm = (km) => (km < 10 ? Math.round(km * 10) / 10 : Math.round(km));
function listOf(parts, tr) {
  const rest = parts.length - NOTE_NAMES;
  const head = parts.slice(0, NOTE_NAMES).join(', ');
  if (rest <= 0) return head;
  return tr ? `${head} ve ${rest} tane daha` : `${head} and ${rest} more`;
}

// plan: planAdvance sonucu; titleOf(itemId): ikonun adi. approx: deniz engeli yalniz ulke poligonuyla denetlendi.
// Donen: [{ tr, en, warn? }]
// landing: cikarma istendi (SPEC-v44 1.4)
export function advanceNotes(plan, titleOf, { approx = false, landing = false } = {}) {
  const out = [];
  if (!plan) return out;
  const name = (id) => String((typeof titleOf === 'function' && titleOf(id)) || id);
  if (!plan.attacking) {
    out.push({
      tr: 'İlerleme yapılmadı: yalnız Taarruz duruşundaki kuvvet ilerler. Kuvvetlerden birinin duruşunu Taarruz yapın ya da ikonları elle yaklaştırın.',
      en: 'No advance: only a force in the Attack posture moves up. Set one force to Attack or move the icons closer by hand.',
      warn: true,
    });
    return out;
  }
  // SPEC-v12 3.1: cepheyi izleyen destek ikonlari ayri notta; 3.2: denizin cevresinden dolasan yuruyus (via) belirtilir
  const all = plan.moves || [];
  const moves = all.filter((m) => !m.follow);
  const followers = all.filter((m) => m.follow);
  const round = (m) => Array.isArray(m.via) && m.via.length > 0;
  if (moves.length === 1) {
    const m = moves[0];
    out.push(round(m) ? {
      tr: `İlerleme: ${name(m.itemId)}, denizin çevresinden ${trNum(m.km)} km dolaşarak ilerledi; ${name(m.targetId)} ile arasında ${trNum(m.gapKm)} km kaldı.`,
      en: `Advance: ${name(m.itemId)} went ${m.km} km around the sea and now stands ${m.gapKm} km from ${name(m.targetId)}.`,
    } : {
      tr: `İlerleme: ${name(m.itemId)}, ${trNum(m.km)} km ilerledi; ${name(m.targetId)} ile arasında ${trNum(m.gapKm)} km kaldı.`,
      en: `Advance: ${name(m.itemId)} moved ${m.km} km and now stands ${m.gapKm} km from ${name(m.targetId)}.`,
    });
  } else if (moves.length > 1) {
    const part = (m, tr) => `${name(m.itemId)}: ${tr ? trNum(m.km) : m.km} km${round(m) ? (tr ? ', denizin çevresinden' : ', around the sea') : ''}`;
    out.push({
      tr: `İlerleme: ${moves.length} ikon karşı ikonlara ilerledi (${listOf(moves.map((m) => part(m, true)), true)}).`,
      en: `Advance: ${moves.length} icons moved up to the opposing icons (${listOf(moves.map((m) => part(m, false)), false)}).`,
    });
  }
  if (followers.length) {
    const part = (m, tr) => `${name(m.itemId)} (${tr ? trNum(m.km) : m.km} km${round(m) ? (tr ? ', denizin çevresinden' : ', around the sea') : ''})`;
    out.push({
      tr: `Cepheyi izledi: ${listOf(followers.map((m) => part(m, true)), true)}. Karargâh, ikmal ve elektronik harp ikonları ilerleyen birlikleri kapsama alanında tutacak kadar ilerler, cephenin gerisinde kalır.`,
      en: `Followed the front: ${listOf(followers.map((m) => part(m, false)), false)}. Headquarters, logistics and electronic warfare icons move up just enough to keep the advancing units inside their coverage, and stay behind the front.`,
    });
  }
  const by = (reason) => (plan.stayed || []).filter((x) => x.reason === reason);
  const fort = by('fort');
  if (fort.length) {
    const names = (tr) => listOf(fort.map((x) => name(x.itemId)), tr);
    out.push({
      tr: `İlerlemedi: ${names(true)} tahkimatlı, yerinde kaldı. İlerlemesi için tahkimatı kaldırın ya da ikonu elle taşıyın.`,
      en: `Did not advance: ${names(false)} is fortified and held its position. Remove the fortification or move the icon by hand for it to advance.`,
      warn: true,
    });
  }
  const water = by('water');
  if (water.length) {
    const part = (x, tr) => {
      const wet = Number.isFinite(x.waterKm) && x.waterKm > 0
        ? (tr ? `, yolda ${trNum(shortKm(x.waterKm))} km su` : `, ${shortKm(x.waterKm)} km of water on the way`) : '';
      return tr ? `${name(x.itemId)} ile ${name(x.targetId)} arası${wet}` : `between ${name(x.itemId)} and ${name(x.targetId)}${wet}`;
    };
    // SPEC-v12 3.2: dolasma yolu arandiysa ve bulunamadiysa not bunu da soyler (aranmadiysa cumle eskisiyle ayni)
    const tried = water.some((x) => x.noRoute === true);
    out.push({
      tr: `İlerlemedi: arada deniz var (${listOf(water.map((x) => part(x, true)), true)}).${tried ? ` Kara üzerinden dolaşan ${ADVANCE_MAX_KM} km'den kısa bir yol da bulunamadı.` : ''} ${landing ? 'Karşı kıyıda çıkılacak kara bulunamadı; ikonu elle taşıyın.' : 'Çıkarma için ikonu elle karşı kıyıya taşıyın.'}`,
      en: `Did not advance: there is sea in the way (${listOf(water.map((x) => part(x, false)), false)}).${tried ? ` No way around over land shorter than ${ADVANCE_MAX_KM} km was found either.` : ''} ${landing ? 'No land to come ashore on was found; move the icon by hand.' : 'For a landing, move the icon to the far shore by hand.'}`,
      warn: true,
    });
  }
  const far = by('far');
  if (far.length) {
    const part = (x) => `${name(x.itemId)} ${Math.ceil(x.km)} km`;
    out.push({
      tr: `İlerlemedi: temas için gereken yol sınırı aşıyor (${listOf(far.map(part), true)}); bir ikon tek çatışmada en çok ${ADVANCE_MAX_KM} km ilerler. İkonu elle taşıyın.`,
      en: `Did not advance: the distance to contact is over the limit (${listOf(far.map(part), false)}); an icon moves at most ${ADVANCE_MAX_KM} km in one battle. Move the icon by hand.`,
      warn: true,
    });
  }
  const edge = by('edge');
  if (edge.length) {
    const names = (tr) => listOf(edge.map((x) => name(x.itemId)), tr);
    out.push({
      tr: `İlerlemedi: ${names(true)} haritanın tekrar eden kopyalarının kenarında duruyor, varış noktası haritanın dışına düşüyor. İkonu ana haritaya taşıyın.`,
      en: `Did not advance: ${names(false)} stands at the edge of the repeated copies of the map and its destination falls off the map. Move the icon onto the main map.`,
      warn: true,
    });
  }
  const noAnchor = by('no_anchor');
  if (noAnchor.length) {
    const names = (tr) => listOf(noAnchor.map((x) => name(x.itemId)), tr);
    out.push({
      tr: `İlerlemedi: karşı kuvvette yaklaşılacak kara ikonu yok (yalnız gemi var); ${names(true)} yerinde kaldı. İkonu elle taşıyın.`,
      en: `Did not advance: the opposing force has no ground icon to move up to (only ships); ${names(false)} held its position. Move the icon by hand.`,
      warn: true,
    });
  }
  const ship = by('ship');
  if (ship.length) {
    const names = (tr) => listOf(ship.map((x) => name(x.itemId)), tr);
    out.push({
      tr: `İlerlemedi: ${names(true)} gemi satırı taşıyor; gemi taşıyan ikon ilerlemez, kara birlikleri de onunla kaldı. Kara birliklerini ayrı bir ikona alın ya da ikonu elle taşıyın.`,
      en: `Did not advance: ${names(false)} carries ship lines; an icon with ships does not advance, so its ground units stayed with it. Put the ground units on a separate icon or move the icon by hand.`,
      warn: true,
    });
  }
  const unchecked = by('unchecked');
  if (unchecked.length) {
    const names = (tr) => listOf(unchecked.map((x) => name(x.itemId)), tr);
    out.push({
      tr: `İlerlemedi: ${names(true)} için yolda deniz olup olmadığı denetlenemedi. İkonu elle taşıyın.`,
      en: `Did not advance: the route of ${names(false)} could not be checked for sea. Move the icon by hand.`,
      warn: true,
    });
  }
  // SPEC-v13 M-1: karsi yanin ilerledigi ikon, yuruseydi ona ilerleyeni menzil disinda birakacakti
  const engaged = by('engaged');
  if (engaged.length) {
    const part = (x, tr) => (tr ? `${name(x.itemId)} (ona ilerleyen: ${name(x.targetId)})` : `${name(x.itemId)} (advanced on by ${name(x.targetId)})`);
    out.push({
      tr: `Yerinde kaldı: ${listOf(engaged.map((x) => part(x, true)), true)}. Karşı kuvvetten bir ikon ona ilerledi; yürüseydi o ikon menzil dışında kalırdı.`,
      en: `Held its position: ${listOf(engaged.map((x) => part(x, false)), false)}. An opposing icon advanced on it; moving away would have left that icon out of range.`,
    });
  }
  if (approx && (all.length || water.length)) {
    out.push({
      tr: 'İlerleme: deniz engeli yaklaşık denetlendi (yükseklik verisi alınamadı, yalnız ülke sınırlarına bakıldı).',
      en: 'Advance: the sea check was approximate (no elevation data, only country outlines were used).',
    });
  }
  return out;
}

// ---------------------------------------------------------------- gorunurluk uyarisi (inceleme GV-2)
// Yuruyen ikonu gorebilen ama capasini (targetId) goremeyen taraf, ikonun durdugu yerden gizli hedefin yerini okur:
// ikon duz hattan gelir ve hedefe sabit mesafede durur. Suzme dogru calisir (gizli hedefin kimligi, adi, konumu gitmez);
// bilgi varis yerinden okunur. Bu yuzden Kriz Masasi catisma penceresinde ve raporda uyarilir.
// moves: plan.moves ya da report.moves ([{ itemId, targetId, follow? }]); items, layers, profiles: oturumun ham listeleri.
// Donen: [{ itemId, targetId, viewers: [profileId], follow? }] (yalniz en az bir tarafin okuyabildigi yuruyusler).
// SPEC-v12 3.1: cepheyi izleyen ikonun (follow) targetId'si izledigi DOST ikondur; ayni kural gecerli (gizli dost
// ikonun yonu ve uzakligi okunur), not metni "hedefi" yerine "izledigi ikon" der
export function advanceExposure(moves, { items, layers, profiles } = {}) {
  const itemOf = new Map((items || []).map((it) => [it.id, it]));
  const layerOf = new Map((layers || []).map((l) => [l.id, l]));
  const sees = (p, it) => canSeeEntity(p, it, layerOf.get(it.layerId));
  const out = [];
  for (const m of Array.isArray(moves) ? moves : []) {
    const mover = m && itemOf.get(m.itemId);
    const target = m && itemOf.get(m.targetId);
    if (!mover || !target) continue;
    const viewers = (profiles || []).filter((p) => p && !isAdmin(p) && sees(p, mover) && !sees(p, target)).map((p) => p.id);
    if (viewers.length) out.push({ itemId: m.itemId, targetId: m.targetId, viewers, ...(m.follow === true ? { follow: true } : {}) });
  }
  return out;
}

const EXPOSURE_ROWS = 3; // tek tek yazilan yuruyus; kalani sayiyla

// list: advanceExposure sonucu; titleOf(itemId): ikon adi; nameOf(profileId): tarafin adi. Donen: [{ tr, en, warn: true }]
export function exposureNotes(list, titleOf, nameOf) {
  const rows = Array.isArray(list) ? list : [];
  if (!rows.length) return [];
  const title = (id) => String((typeof titleOf === 'function' && titleOf(id)) || id);
  // nameOf(profileId, 'tr' | 'en'): taraf adi notun diline gore (ikinci parametreyi yok sayan cagiran tek ad verir)
  const who = (lang) => (id) => String((typeof nameOf === 'function' && nameOf(id, lang)) || id);
  const part = (x, tr) => (tr
    ? `${title(x.itemId)} ikonunu ${listOf(x.viewers.map(who('tr')), true)} görüyor ama ${x.follow ? 'izlediği' : 'hedefi'} ${title(x.targetId)} ikonunu görmüyor`
    : `${listOf(x.viewers.map(who('en')), false)} can see ${title(x.itemId)} but not ${x.follow ? 'the icon it follows,' : 'its target'} ${title(x.targetId)}`);
  const head = rows.slice(0, EXPOSURE_ROWS);
  const rest = rows.length - head.length;
  const more = (tr) => (rest > 0 ? (tr ? ` (ve ${rest} yürüyüş daha)` : ` (and ${rest} more ${rest === 1 ? 'march' : 'marches'})`) : '');
  return [{
    tr: `Görünürlük: ${head.map((x) => part(x, true)).join('; ')}${more(true)}. Çatışma haritada oynatılınca ya da sonuç uygulanınca bu girişler ikonun gizli hedefin yanına ilerlediğini görür; ikonun yeni yeri hedefin konumunu ele verir. Sakıncalıysa oynatmayın ve uygulamayın: "Birlikleri temas mesafesine yaklaştır" kutusunu kapatıp yeniden simüle edin ya da ikonu elle taşıyın.`,
    en: `Visibility: ${head.map((x) => part(x, false)).join('; ')}${more(false)}. When the battle is played on the map or the result is applied, these sign-ins see the icon advance next to the hidden target; its new position gives away where the target is. If that is not intended, do not play or apply it: untick "Move units into contact" and simulate again, or move the icon by hand.`,
    warn: true,
  }];
}

// Analiz S-6: su motorun hicbir kuralini degistirmez. Formul degismeden rapor bunu soyler:
//   1. Iki kara ikonu dogrudan atis mesafesinde ama aralarinda ADVANCE_WATER_KM'den uzun su var.
//   2. Gemi satiri tasiyan ikon karada gorunuyor.
// sides: motor girdisinin yanlari (units: [{ itemId, title, lines }]); terrain: { "<A>|<B>": pairTerrain }. Yalniz waterKm
// tasiyan kayitlara bakilir (server/terrain.js yazar): eski ya da elle verilmis arazi kaydi not uretmez.
// SPEC-v12 3.3: balance.seaBlocks aciksa ("Deniz dogrudan atesi keser") bu notlar yazilmaz; motor suyu artik engel
// sayar ve kesilen atesi kendi notuyla soyler (shared/combat.js). Kapaliyken notlar ayari onerir.
// Donen: [{ tr, en, warn: true }]
export function seaNotes(input = {}) {
  return withPairedNames(input, seaNotesOf);
}
function seaNotesOf({ sides, unitTypes, terrain, balance = null } = {}) {
  const out = [];
  if (!Array.isArray(sides) || sides.length !== 2 || !terrain || typeof terrain !== 'object') return out;
  if (balance && typeof balance === 'object' && balance.seaBlocks >= 1) return out;
  const types = typeMap(unitTypes);
  const between = [];
  const ashore = new Map();
  // SPEC-v26 4.5: birim basina bir kez siniflanir (120 x 120'de 28.800 yerine 240 kez); classifyUnit saf, sonuc ayni
  const classes = new Map();
  const classOf = (u) => {
    if (!classes.has(u)) classes.set(u, classifyUnit(u, types));
    return classes.get(u);
  };
  for (const a of (sides[0] && sides[0].units) || []) {
    for (const b of (sides[1] && sides[1].units) || []) {
      const rec = terrain[`${a.itemId}|${b.itemId}`];
      if (!rec || typeof rec !== 'object' || rec.available === false || !Number.isFinite(rec.waterKm)) continue;
      const ca = classOf(a);
      const cb = classOf(b);
      if (ca.sea && rec.waterA === false) ashore.set(a.itemId, a);
      if (cb.sea && rec.waterB === false) ashore.set(b.itemId, b);
      const reach = Math.max(ADVANCE_CONTACT_KM, ca.directMax, cb.directMax);
      if (ca.kind === 'manoeuvre' && cb.kind === 'manoeuvre' && !rec.waterA && !rec.waterB && rec.waterKm > ADVANCE_WATER_KM
        && Number.isFinite(rec.distanceKm) && rec.distanceKm <= reach) between.push({ a, b, km: rec.waterKm });
    }
  }
  const title = (u) => String(u.title || u.itemId);
  if (between.length) {
    out.push({
      tr: `Arada deniz var: ${listOf(between.map((x) => `${title(x.a)} ile ${title(x.b)} (${trNum(shortKm(x.km))} km su)`), true)}. Motor suyu engel saymaz, kara birlikleri deniz üstünden ateş etmiş sayıldı. Uygun değilse Denge ayarlarında "Deniz doğrudan ateşi keser" ayarını açın ya da ikonu karşı kıyıya taşıyıp yeniden simüle edin.`,
      en: `Sea in between: ${listOf(between.map((x) => `${title(x.a)} and ${title(x.b)} (${shortKm(x.km)} km of water)`), false)}. The engine does not treat water as an obstacle, so the ground units were counted as firing across it. If that is not intended, turn on "Sea blocks direct fire" in the Balance settings or move the icon to the far shore, then simulate again.`,
      warn: true,
    });
  }
  if (ashore.size) {
    const names = (tr) => listOf([...ashore.values()].map(title), tr);
    out.push({
      tr: `Konum: ${names(true)} gemi satırı taşıyor ama karada görünüyor. Motor bunu engel saymaz, gemiler ateş etmiş sayıldı. Uygun değilse ikonu denize taşıyın ya da Denge ayarlarında "Deniz doğrudan ateşi keser" ayarını açın.`,
      en: `Position: ${names(false)} carries ship lines but appears to be on land. The engine does not treat this as an obstacle, so the ships were counted as firing. If that is not intended, move the icon out to sea or turn on "Sea blocks direct fire" in the Balance settings.`,
      warn: true,
    });
  }
  return out;
}
