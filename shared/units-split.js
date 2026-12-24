// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Birlik bolme (docs/SPEC-v25.md 2.2, 2.5, 3).
// Onizleme (istemci) ve sunucu ayni islevleri kullanir. Saf kod; hicbir islev firlatmaz. Sayilar oyun puanidir.
import { fnv1a32, round6 } from './move.js';
import { ECHELONS, LIMITS, normalizeVisibility } from './schema.js';
import { airWingMaxOf, embarkedTotal, isCarrierType } from './airwing.js';
import { canSeeEntity, effectiveVisibility, isAdmin, sightOf } from './visibility.js';
import { commandParts, commandView, normalizeCommand, normalizeOrder, ownFactionsOf, stableText } from './command.js';
import { lastSeenSees } from './lastseen.js';
import { PUBLIC_VIEWER } from './public-viewer.js';
import { legacySplitOrder, splitOrders } from './row-order.js';

export { stableText };

export const SPLIT_MAX = 200; // bir bolmede en cok parca
export const SPLIT_ROWS_MAX = 20; // bolme tablosunda en cok satir
export const SPREAD_MIN_KM = 0.05;
export const SPREAD_MAX_KM = 2000;
export const SPLIT_MODES = Object.freeze(['equal', 'percent', 'number']);
export const SPLIT_RESTS = Object.freeze(['main', 'last', 'extra']);
export const SPLIT_KEEPS = Object.freeze(['command', 'unit', 'first']);

// 3.11: ret metinleri (pencere ve sunucu ayni)
const text = (tr, en) => Object.freeze({ tr, en });
export const SPLIT_TEXT = Object.freeze({
  noUnits: text('Yalnız birliği olan bir ikon bölünebilir', 'Only an icon with units can be split'),
  changed: text('Birlik bu arada değişti; önizlemeyi yenileyip yeniden deneyin', 'The unit changed in the meantime; refresh the preview and try again'),
  invalid: text('Bölme planı geçersiz', 'The split plan is invalid'),
  many: text(`Bir seferde en fazla ${SPLIT_MAX} parça olabilir`, `A split can create at most ${SPLIT_MAX} parts`),
  small: text('Her parçada en az 1 birim olmalı', 'Each part needs at least 1 unit'),
  empty: text('Ana ikonda kalan birim yok; komutanlık yapın ya da ilk parça yerini alsın', 'No units are left for the main icon; make it a command or let the first part take its place'),
  stay: text('Kalan birim için ana ikon kalmalı', 'The main icon must stay to keep the remainder'),
  party: text('Komutanlık için önce taraf seçin', 'Pick a party before making a command'),
  commands: text('Bu komitede en fazla 300 komutanlık olabilir', 'A committee can have at most 300 commands'),
  wing: text('Hava grubu gemilerin kapasitesini aşıyor; önce hava grubunu düzeltin', "The air group exceeds the ships' capacity; fix the air group first"),
  moved: text('Çevredeki ikonlar bu arada değişti; önizleme yenilendi, yeniden deneyin', 'Nearby icons changed in the meantime; the preview was refreshed, try again'),
});
const overText = (n, t) => ({ tr: `Parçaların toplamı birliğin toplamını aşıyor (${n} / ${t})`, en: `The parts add up to more than the unit has (${n} / ${t})` });
export const lockedText = (tr, en) => ({ tr: `"${tr}" kilitli katmanda; önce katmanın kilidini açın`, en: `"${en}" is on a locked layer; unlock the layer first` });

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const list = (v) => (Array.isArray(v) ? v : []);
const whole = (v) => (Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
const total = (rows) => rows.reduce((n, x) => n + x, 0);
const typeMap = (unitTypes) => (unitTypes instanceof Map ? unitTypes : new Map(list(unitTypes).filter(isObj).map((u) => [u.id, u])));

// 1.10 expectForces: birlik satirlarinin ozeti. Alan yoksa bos diziyle ayni
export function forcesStamp(forces) {
  return fnv1a32(stableText(Array.isArray(forces) ? forces : []));
}

export { seedSiblings } from './seed-siblings.js'; // 3.13

// 2.5 ogenin bolme/birlestirme damgasi (konum, ad, aciklama yok). layer: ogenin katmani
// SPEC-v27 1: rowOrder onizlemenin sirasini belirler; degisince onizleme bayattir (alan yoksa damga v26 ile ayni)
const STAMP_FIELDS = ['forces', 'repairs', 'recovering', 'ammo', 'veterancy', 'battles', 'fort', 'cutOff', 'siege', 'shaken', 'status', 'factionId',
  'command', 'commandId', 'editors', 'intel', 'forcesHidden', 'forcesFor', 'layerId', 'rowOrder', 'payer'];
export function unitStamp(item, layer = null) {
  const it = isObj(item) ? item : {};
  const out = { echelon: isObj(it.icon) ? it.icon.echelon : undefined, vis: effectiveVisibility(it, layer) };
  for (const k of STAMP_FIELDS) out[k] = it[k];
  return fnv1a32(stableText(out));
}

// ---------------------------------------------------------------- 3.2 parca boylari

// floor(a x b / t), carpim guvenli tamsayi (en cok 6x10^15) iken TAM
function mulDiv(a, b, t) {
  const p = a * b;
  let q = Math.floor(p / t);
  while (q * t > p) q--;
  while ((q + 1) * t <= p) q++;
  return q;
}

// Yuzde -> baz puan (0,01 adim); gecersizse 0
function basisPoints(v) {
  if (typeof v !== 'number' || !Number.isFinite(v)) return 0;
  const bp = Math.round(v * 100);
  return bp >= 1 && bp <= 10000 && Math.abs(v * 100 - bp) < 1e-6 ? bp : 0;
}

const rowOk = (r) => isObj(r) && Number.isInteger(r.count) && r.count >= 1 && SPLIT_MODES.includes(r.mode)
  && (r.mode !== 'percent' || basisPoints(r.value) > 0)
  && (r.mode !== 'number' || (Number.isSafeInteger(r.value) && r.value >= 1));

// En buyuk kalanla: target birim, floors[i] + kesir[i] (pay / t); eksik birer birer, esitlikte sira
function topUp(sizes, remainders, missing) {
  const order = remainders.map((r, i) => [r, i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (let k = 0; k < missing; k++) sizes[order[k % order.length][1]]++;
}

// -> { sizes: [[parca boylari] satir basina], rest: ana ikonda kalan, extra: ayri parcanin boyu } ya da { error: { tr, en } }
export function planSizes(T, plan) {
  const rows = isObj(plan) ? plan.rows : null;
  const rest = isObj(plan) && plan.rest !== undefined ? plan.rest : 'main';
  if (!Array.isArray(rows) || !rows.length || rows.length > SPLIT_ROWS_MAX || !rows.every(rowOk) || !SPLIT_RESTS.includes(rest)) return { error: SPLIT_TEXT.invalid };
  if (total(rows.map((r) => r.count)) > SPLIT_MAX) return { error: SPLIT_TEXT.many };
  const sizes = rows.map((r) => Array(r.count).fill(r.mode === 'number' ? r.value : 0));
  // yuzdeler: hedef toplam asagi yuvarlanir, eksik en buyuk kalana
  const at = [];
  let bpTotal = 0;
  rows.forEach((r, i) => {
    if (r.mode !== 'percent') return;
    const bp = basisPoints(r.value);
    bpTotal += bp * r.count;
    for (let k = 0; k < r.count; k++) at.push([i, k, mulDiv(T, bp, 10000), (T * bp) % 10000]);
  });
  const target = mulDiv(T, bpTotal, 10000);
  const floors = at.map((x) => x[2]);
  if (at.length) topUp(floors, at.map((x) => x[3]), target - total(floors));
  at.forEach(([i, k], n) => { sizes[i][k] = floors[n]; });
  const used = total(sizes.flat());
  if (used > T) return { error: overText(used, T) };
  let left = T - used;
  const equal = [];
  rows.forEach((r, i) => { if (r.mode === 'equal') for (let k = 0; k < r.count; k++) equal.push([i, k]); });
  if (equal.length) {
    const each = Math.floor(left / equal.length);
    const more = left - each * equal.length;
    equal.forEach(([i, k], n) => { sizes[i][k] = each + (n < more ? 1 : 0); });
    left = 0;
  }
  if (sizes.some((row) => row.some((n) => n < 1))) return { error: SPLIT_TEXT.small };
  let extra = 0;
  if (left > 0 && rest === 'last') {
    const row = sizes[sizes.length - 1];
    row[row.length - 1] += left;
    left = 0;
  } else if (left > 0 && rest === 'extra') {
    if (sizes.flat().length >= SPLIT_MAX) return { error: SPLIT_TEXT.many };
    extra = left;
    left = 0;
  }
  return { sizes, rest: left, extra };
}

// ---------------------------------------------------------------- 3.4 iki yonlu denetimli yuvarlama

// types [tur toplami], parts [alici toplami] (toplamlari esit) -> alici x tur matrisi. Her alici ve her tur toplami TAM, hicbir
// goz oranindan 1'den cok sapmaz. Her goz once asagi yuvarlanir; eksikler 0/1 tablosudur ve Gale-Ryser sirasiyla dagitilir:
// eksigi en cok olan turden baslayip eksigi en cok olan aliciya birer birim (esitlikte sira). Bu tablo her zaman kurulur.
export function splitMatrix(types, parts) {
  const T = total(list(types));
  const out = list(parts).map((p) => list(types).map((c) => (T > 0 ? mulDiv(p, c, T) : 0)));
  const need = out.map((row, i) => parts[i] - total(row));
  const cols = list(types).map((c, j) => [c - total(out.map((row) => row[j])), j]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (const [n, j] of cols) {
    const order = need.map((x, i) => [x, i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
    for (let k = 0; k < n && k < order.length; k++) {
      const i = order[k][1];
      out[i][j]++;
      need[i]--;
    }
  }
  return out;
}

// Bir sayiyi agirliklara gore en buyuk kalanla boler (toplam tam); agirlik toplami 0 ise null
function share(count, weights) {
  const W = total(weights);
  if (!(W > 0)) return null;
  const sizes = weights.map((w) => mulDiv(count, w, W));
  topUp(sizes, weights.map((w, i) => count * w - sizes[i] * W), count - total(sizes));
  return sizes;
}

// 3.9 onarim ve iyilesen satirlari: rows [{ typeId, count, readyOn? }]; weights alici agirliklari (dizi) ya da (typeId) => dizi.
// Alici basina satirlar, kaynak sirasiyla; agirligi olmayan satir hicbir aliciya gitmez (cagiran agirlik verir)
export function splitRows(rows, weights) {
  const of = typeof weights === 'function' ? weights : () => weights;
  const n = list(typeof weights === 'function' ? weights('') : weights).length;
  const out = Array.from({ length: n }, () => []);
  for (const row of list(rows)) {
    const sizes = share(row.count, of(row.typeId)) || [];
    sizes.forEach((count, i) => { if (count > 0) out[i].push({ ...row, count }); });
  }
  return out;
}

// 3.8 hava grubu: wing [{ typeId, count }], ships [alici basina gemi], cap gemi basina kapasite -> alici basina embarked
// (gemisi olmayan alicida null). Toplam kapasite yetiyorsa hicbir alicida asilmaz (pay gemi sayisiyla orantili, yukari en cok 1)
export function splitWing(wing, ships, cap) { // eslint-disable-line no-unused-vars
  const rows = list(wing);
  ships = list(ships);
  const W = total(rows.map((e) => whole(e.count)));
  const each = share(W, ships) || ships.map(() => 0);
  const live = rows.filter((e) => whole(e.count) > 0);
  const m = splitMatrix(live.map((e) => e.count), each);
  return ships.map((n, i) => {
    if (!(n > 0)) return null;
    const out = [];
    for (const e of rows) {
      const j = live.indexOf(e);
      if (j < 0) out.push({ typeId: e.typeId, count: 0 });
      else if (m[i][j] > 0) out.push({ typeId: e.typeId, count: m[i][j] });
    }
    return out;
  });
}

// ---------------------------------------------------------------- 3.10 yerlesim, 3.7 ad

const KM_PER_DEG = 111.32;
// center [lng, lat] cevresinde es merkezli halkalar (k. halkada 6k yer, aralik km). Boylam ana ikonun yaninda kalir
export function ringPositions(center, n, km) {
  const [lng0, lat0] = list(center).length >= 2 ? center : [0, 0];
  const cos = Math.max(0.05, Math.cos((Math.max(-85, Math.min(85, lat0)) * Math.PI) / 180));
  const out = [];
  for (let k = 1; out.length < n; k++) {
    for (let i = 0; i < 6 * k && out.length < n; i++) {
      const a = (2 * Math.PI * i) / (6 * k);
      const lat = Math.max(-85, Math.min(85, lat0 + (k * km * Math.cos(a)) / KM_PER_DEG));
      let d = (k * km * Math.sin(a)) / (KM_PER_DEG * cos);
      d -= 360 * Math.round(d / 360);
      let lng = lng0 + d;
      if (lng > 540) lng -= 360;
      else if (lng < -540) lng += 360;
      out.push([round6(lng), round6(lat)]);
    }
  }
  return out;
}

// ---------------------------------------------------------------- SPEC-v26 2 bolme yerlesimi

export const PLACE_SLACK = 0.01; // aralik karsilastirmasinda yuvarlama payi (aralik x 0,99 yeter)
export const PLACE_FAR = 2; // en uzak parca bos yerdeki en uzaktan bu kat fazlaysa "uzak" uyarisi
// n parca bos yerde kac halkaya sigar
export const ringsFor = (n) => {
  let k = 0;
  for (let c = 0; c < n; c += 6 * ++k);
  return k;
};
// aranacak en dis halka: bos yerdeki halka sayisinin iki kati arti dort
export const placeRingLimit = (n) => 2 * ringsFor(n) + 4;
// 2.1a: kume kurali parcalari en cok bu halkaya kadar disa iter (bos yerdeki h halkanin 2h - 1'i). Boylece kural tek
// basina 2.5'teki "uzak" uyarisini dogurmaz
export const placeBound = (n) => Math.max(1, PLACE_FAR * ringsFor(n) - 1);

const pointOf = (g) => (isObj(g) && g.type === 'Point' && Array.isArray(g.coordinates) && Number.isFinite(g.coordinates[0]) && Number.isFinite(g.coordinates[1])
  ? g.coordinates : null);

// center cevresinde yerel duzlem (km). Boylam farki 360 sarmasiyla; ringPositions ile ayni kosinus
function localOf(center) {
  const [lng0, lat0] = list(center).length >= 2 ? center : [0, 0];
  const cos = Math.max(0.05, Math.cos((Math.max(-85, Math.min(85, lat0)) * Math.PI) / 180));
  return (c) => {
    let d = c[0] - lng0;
    d -= 360 * Math.round(d / 360);
    return [d * KM_PER_DEG * cos, (c[1] - lat0) * KM_PER_DEG];
  };
}

// Noktalar icin km boyutlu kare izgara; near(p, r): p'ye r'den yakin nokta var mi, clear(p): en yakin noktanin uzakligi
function gridOf(points, cell) {
  const g = new Map();
  const key = (i, j) => `${i},${j}`;
  for (const p of points) {
    const k = key(Math.floor(p[0] / cell), Math.floor(p[1] / cell));
    if (!g.has(k)) g.set(k, []);
    g.get(k).push(p);
  }
  const around = (p, fn) => {
    const i0 = Math.floor(p[0] / cell);
    const j0 = Math.floor(p[1] / cell);
    for (let i = i0 - 1; i <= i0 + 1; i++) for (let j = j0 - 1; j <= j0 + 1; j++) for (const q of g.get(key(i, j)) || []) fn(Math.hypot(p[0] - q[0], p[1] - q[1]));
  };
  return {
    near(p, r) { let hit = false; around(p, (d) => { if (d < r) hit = true; }); return hit; },
    clear(p) { let m = cell; around(p, (d) => { if (d < m) m = d; }); return m; },
  };
}

// 2.1 Yerlesim. Adaylar ringPositions'in halkalari (en dis placeRingLimit(n)), sirasiyla; avoid ya da kin'deki bir noktaya
// araliktan (km x 0,99) yakin aday atlanir. 2.1a kume: kalan adaylar siniflanir. Bir kume merkezine (hubs: gorunen bir kumenin
// ana ikonu) kendi merkezinden belirgin yakin (uzaklik x 0,99'dan az) aday 2. sinif, yalniz bir birlik merkezine (units: birligi
// gorunen ikon) yakin aday 1. sinif, ikisi de degilse serbesttir (0). Sinir icindeki adaylar (halka <= placeBound(n)) once gelir:
// serbestler halka sirasiyla, sonra 1. sinif, sonra 2. sinif; sinifli adaylardan merkeze az yaklasan once
// (kendi uzakligi eksi en yakin merkezin uzakligi; esitlikte aday sirasi). Sinir disindakiler yalniz halka sirasiyla (ayni
// halkada sinif, sonra aday sirasi). Merkez yoksa sonuc bugunku halka sirasidir. kin: baska bir kumenin parcalari; engeldir,
// merkez sayilmaz. units ve hubs avoid'in alt kumesidir (birliksiz ikon yalniz engeldir). Hepsi dolarsa kalan parcalar
// atlanan adaylardan en acik olanlara (esitlikte sira) konur. secret: kacinilmayan (parcalari gorenlerin goremedigi)
// isaretler; yalniz sayilir. Saf ve deterministik: engellerin ve merkezlerin sirasi sonucu degistirmez. Engel yoksa sonuc
// ringPositions(center, n, km) ile ayni.
// -> { spots, shifted (bos yerdekinden farkli mi), unplaced (bos yer bulunamayan parca), plainKm, farKm, secretNear }
export function placeParts(center, n, km, avoid = [], secret = [], kin = [], { units = [], hubs = [] } = {}) {
  const want = Math.max(0, Math.floor(n) || 0);
  const plainKm = ringsFor(want) * km;
  const local = localOf(center);
  const limit = placeRingLimit(want);
  const bound = placeBound(want);
  const reach = (limit + 1) * km;
  const inReach = (p) => Math.hypot(p[0], p[1]) <= reach;
  const points = (v) => list(v).filter((c) => Array.isArray(c)).map(local);
  const blocks = [...points(avoid), ...points(kin)].filter(inReach);
  // en dis aday reach'ten yakin; ona kendi merkezinden yakin bir nokta merkeze 2 x reach'ten yakindir
  const inSight = (q) => Math.hypot(q[0], q[1]) < 2 * reach;
  const H = points(hubs).filter(inSight);
  const U = points(units).filter(inSight);
  const min = km * (1 - PLACE_SLACK);
  const farOf = (spots) => spots.reduce((m, c) => Math.max(m, Math.hypot(...local(c))), 0);
  const hidden = gridOf(list(secret).filter((c) => Array.isArray(c)).map(local).filter(inReach), km);
  if (!blocks.length && !H.length && !U.length) {
    const spots = ringPositions(center, want, km);
    return { spots, shifted: false, unplaced: 0, plainKm, farKm: farOf(spots), secretNear: spots.filter((c) => hidden.near(local(c), min)).length };
  }
  const grid = gridOf(blocks, km);
  const all = ringPositions(center, 3 * limit * (limit + 1), km);
  // p kendi merkezinden belirgin yakin oldugu en yakin merkeze ne kadar yaklasiyor (km); yakin merkez yoksa -1
  const gain = (S, p, d) => {
    let m = Infinity;
    for (const q of S) m = Math.min(m, Math.hypot(p[0] - q[0], p[1] - q[1]));
    return m < d * (1 - PLACE_SLACK) ? d - m : -1;
  };
  const cand = [];
  const skipped = [];
  let ring = 1;
  let ringEnd = 6;
  for (let i = 0; i < all.length; i++) {
    if (i >= ringEnd) ringEnd += 6 * ++ring;
    const p = local(all[i]);
    if (grid.near(p, min)) { skipped.push(i); continue; }
    const d = Math.hypot(p[0], p[1]);
    const toHub = gain(H, p, d);
    const toUnit = toHub < 0 ? gain(U, p, d) : -1;
    const tier = toHub >= 0 ? 2 : toUnit >= 0 ? 1 : 0;
    const by = tier ? Math.round(Math.max(toHub, toUnit) * 1000) : 0; // metre: kayan nokta sirayi oynatmasin
    cand.push(ring <= bound ? [0, tier, by, i] : [1, ring, tier, by, i]);
  }
  const order = (x, y) => {
    for (let j = 0; j < x.length; j++) if (x[j] !== y[j]) return x[j] - y[j];
    return 0;
  };
  const open = cand.sort(order).slice(0, want).map((x) => x[x.length - 1]);
  const extra = skipped.map((i) => ({ i, clear: grid.clear(local(all[i])) }))
    .sort((x, y) => y.clear - x.clear || x.i - y.i)
    .slice(0, want - open.length);
  const picked = [...open, ...extra.map((x) => x.i)];
  const spots = picked.map((i) => all[i]);
  return {
    spots,
    shifted: picked.some((i, k) => i !== k),
    unplaced: extra.length,
    plainKm,
    farKm: farOf(spots),
    secretNear: spots.filter((c) => hidden.near(local(c), min)).length,
  };
}

// 2.2 Engeller: masanin haritada gordugu isaretler, kaynak haric. state.items icindeki butun 'marker' ogeleri (her katman) ve
// son bilinen konum isaretleri (state.lastSeen). 2.4: parcalari gorecek her giris (kaynagi goren Kriz Masasi disi profiller ve,
// kaynak herkese aciksa, sunum ekrani) o isareti de goruyorsa avoid'e, gormuyorsa secret'e girer. near(c): yalniz yakin olanlar
// (gorunurluk yalniz onlar icin cozulur). 2.1 kume: gorulen isaret bir komutanliga bagliysa, o komutanlik kaynagin dogrudan
// ustu degilse ve bu bagi parcalari gorecek her giris agacinda goruyorsa (hic giris yoksa her bag) kin'e girer: baska bir
// kumenin parcasidir, merkez sayilmaz. Bagi goremeyen bir giris varsa isaret avoid'de kalir (karar gizli bag ele vermesin).
// 2.1a merkezler (avoid'in alt kumeleri): hubs, kin parcalarinin bagli oldugu gorunen komutanliklar (kume merkezi); units,
// kume merkezi olmayan ve birligini parcalari gorecek her giris goren ikonlar (birlik merkezi; hic giris yoksa birligi olan her
// ikon). Birliksiz ikon ve son bilinen konum yalniz engeldir. Birligi gizli ikon da oyle (karar gizli birligi ele vermesin).
// -> { avoid, secret, kin, units, hubs: [[lng, lat]] }
export function splitObstacles(state, source, near = () => true) {
  const s = isObj(state) ? state : {};
  const src = isObj(source) ? source : {};
  const layers = new Map(list(s.layers).filter(isObj).map((l) => [l.id, l]));
  const layerOf = (it) => layers.get(it.layerId) || null;
  let viewers = null;
  const who = () => {
    if (!viewers) viewers = [...list(s.profiles).filter((p) => isObj(p) && !isAdmin(p)), PUBLIC_VIEWER].filter((p) => canSeeEntity(p, src, layerOf(src)));
    return viewers;
  };
  const avoid = [];
  const secret = [];
  const kin = [];
  const units = [];
  const kinTo = new Set(); // kin parcalarinin bagli oldugu komutanliklar
  const shown = new Map(); // avoid'deki isaretin kimligi -> konumu
  const types = new Set(list(s.unitTypes).filter(isObj).map((u) => u.id));
  // delegeye birlik listesi (forcesView) ancak taninan turde sayisi olan satir varsa ve guc duzeyi en az tahminiyse gider
  const isUnit = (it) => list(it.forces).some((r) => isObj(r) && r.count > 0 && types.has(r.typeId))
    && who().every((p) => sightOf(p, it, layerOf(it)) >= 2);
  let markers = null;
  let parts;
  const seen = new Map(); // giris -> Map(oge kimligi -> agactaki ustu)
  const upOf = (p) => {
    if (!seen.has(p)) {
      if (parts === undefined) parts = commandParts(s);
      const m = new Map();
      for (const row of commandView(s, p, parts)) {
        if (row.parent) m.set(row.id, row.parent);
        for (const id of row.units) m.set(id, row.id);
      }
      seen.set(p, m);
    }
    return seen.get(p);
  };
  const isKin = (it) => {
    const to = typeof it.commandId === 'string' ? it.commandId : '';
    if (!to || to === src.commandId) return false;
    if (!markers) markers = new Set(list(s.items).filter((x) => isObj(x) && x.type === 'marker').map((x) => x.id));
    return markers.has(to) && who().every((p) => upOf(p).get(it.id) === to);
  };
  for (const it of list(s.items)) {
    if (!isObj(it) || it.type !== 'marker' || it.id === src.id) continue;
    const c = pointOf(it.geometry);
    if (!c || !near(c)) continue;
    if (!who().every((p) => canSeeEntity(p, it, layerOf(it)))) secret.push(c);
    else if (isKin(it)) {
      kin.push(c);
      kinTo.add(it.commandId);
    } else {
      avoid.push(c);
      shown.set(it.id, { c, unit: isUnit(it) });
    }
  }
  const hubs = [];
  for (const [id, x] of shown) {
    if (kinTo.has(id)) hubs.push(x.c);
    else if (x.unit) units.push(x.c);
  }
  for (const m of list(s.lastSeen)) {
    const c = isObj(m) && isObj(m.view) ? pointOf(m.view.geometry) : null;
    if (!c || !near(c)) continue;
    (who().every((p) => lastSeenSees(p, m)) ? avoid : secret).push(c);
  }
  return { avoid, secret, kin, units, hubs };
}

// Pencere uyarilari (2.5). Sayi bicimi dile gore: "15,5" / "15.5"
const kmText = (x, loc) => (Math.round(x * 10) / 10).toLocaleString(loc, { maximumFractionDigits: 1 });
export function placeNotes(result) {
  const r = isObj(result) ? result : {};
  const out = [];
  const far = kmText(r.farKm, 'tr-TR');
  const farEn = kmText(r.farKm, 'en-GB');
  if (r.unplaced) {
    out.push({ key: 'full', tr: `${r.unplaced} parça için boş yer bulunamadı; bunlar komşu ikonların yakınına düşer (en uzak parça merkezden ${far} km). Aralığı küçültün ya da birliği daha boş bir yere taşıyıp yeniden bölün.`,
      en: `No free spot was found for ${r.unplaced} ${r.unplaced === 1 ? 'part' : 'parts'}; ${r.unplaced === 1 ? 'it lands' : 'they land'} close to nearby icons (the farthest part is ${farEn} km from the centre). Reduce the distance, or move the unit to emptier ground and split again.` });
  } else if (r.farKm > PLACE_FAR * r.plainKm * (1 + PLACE_SLACK)) { // tam iki kat uzak halka (yuvarlama payi) uzak sayilmaz
    out.push({ key: 'far', tr: `Komşu ikonlar yüzünden parçalar merkezden uzağa düşüyor (en uzak ${far} km). Aralığı küçültün ya da birliği daha boş bir yere taşıyıp yeniden bölün.`,
      en: `Because of nearby icons the parts land far from the centre (the farthest is ${farEn} km away). Reduce the distance, or move the unit to emptier ground and split again.` });
  } else if (r.shifted) {
    out.push({ key: 'shifted', tr: `Parçalar komşu ikonların üstüne düşmesin diye dışa kaydırıldı; en uzak parça merkezden ${far} km.`,
      en: `The parts were moved outward so they do not land on nearby icons; the farthest part is ${farEn} km from the centre.` });
  }
  if (r.secretNear) {
    out.push({ key: 'secret', tr: `${r.secretNear} parça, parçaları görecek kişilerin göremediği bir ikonun yanına düşüyor. Yerleşim o ikondan bilerek kaçmadı; kaçsaydı gizli ikonun yeri belli olurdu.`,
      en: `${r.secretNear} ${r.secretNear === 1 ? 'part lands' : 'parts land'} next to an icon that the people who will see the parts cannot see. Placement did not steer around it on purpose: doing so would give away where the hidden icon is.` });
  }
  return out;
}

// splitItem icin: state verildiyse engelli yerlesim ve uyarilar, verilmediyse bugunku halkalar
function placeFor(state, item, center, n, km) {
  if (!state) return { spots: ringPositions(center, n, km), notes: [] };
  const local = localOf(center);
  const reach = 2 * (placeRingLimit(n) + 2) * km; // 2.1 kume: merkezler en dis adayin iki kati uzaga kadar sayilir
  const { avoid, secret, kin, units, hubs } = splitObstacles(state, item, (c) => Math.hypot(...local(c)) <= reach);
  const r = placeParts(center, n, km, avoid, secret, kin, { units, hubs });
  return { spots: r.spots, notes: placeNotes(r) };
}

// 2.3 Onizleme damgasi: parcalarin konumlari (sira dahil). Pencere expectSpots olarak gonderir
export function spotsStamp(plan) {
  return fnv1a32(stableText(list(plan && plan.parts).map((p) => (isObj(p) && isObj(p.geometry) ? p.geometry.coordinates : null))));
}

// Kalibin kendiliginden yazilan hali, iki dilde (pencere etkin dildekini onerir): rozetli satirda "1. Tabur (ad)"
export function partPatterns(echelon) {
  const e = echelon && echelon !== 'none' ? ECHELONS.find((x) => x.key === echelon) : null;
  return e ? [`{n}. ${e.label} ({ad})`, `{n}. ${e.labelEn} ({name})`] : ['{ad} {n}', '{name} {n}'];
}
// SPEC-v48 A2: oneri degistirilmediyse parcanin adi iki dilde kurulur; elle yazilan kalip tektir
const pairOfPattern = (pattern, echelon) => { const own = partPatterns(echelon); return own.includes(pattern) ? own : [pattern, pattern]; };

// {n} ayni kalibi kullanan parcalar boyunca sira, {ad} / {name} ana baslik, {type} tur adi. Kalipta {n} yoksa ve o kalibi birden
// cok parca kullaniyorsa (count) sona " {n}" eklenir. 200 karaktere sigmazsa once ad kisalir: sayi kesilmez
export function applyPattern(pattern, { n = 1, name = '', type = '', count = 1 } = {}) {
  let tpl = typeof pattern === 'string' ? pattern.trim() : '';
  if (!tpl) tpl = '{ad} {n}';
  if (!tpl.includes('{n}') && count > 1) tpl = `${tpl.slice(0, LIMITS.title - String(n).length - 1)} {n}`;
  if (/\d$/.test(name)) tpl = tpl.replace(/^(\{(?:ad|name)\}) \{n\}$/, '$1-{n}'); // "Türkiye Tank 1" -> "Türkiye Tank 1-2"; "1 2" okunmuyordu
  const build = (a, ty) => tpl.replace(/\{(n|ad|name|type)\}/g, (m, k) => (k === 'n' ? String(n) : k === 'type' ? ty : a));
  let out = build(name, type);
  let cut = name;
  while (out.length > LIMITS.title && cut.length) {
    cut = cut.slice(0, Math.max(0, cut.length - (out.length - LIMITS.title)));
    out = build(cut.trimEnd(), type);
  }
  return out.slice(0, LIMITS.title).trim();
}

// 3.14: adlar ve rozetler kendi tarafi disinda kimseye gitmiyor mu (birlik listesi acik, istihbarat yok, goren herkes kendi
// tarafindan; herkese acik ikonu sunum da gorur)
export function openNames(state, item) {
  if (!isObj(item) || item.forcesHidden === true || isObj(item.intel)) return false;
  const layer = list(state && state.layers).find((l) => isObj(l) && l.id === item.layerId) || null;
  if (effectiveVisibility(item, layer).mode === 'public') return false;
  return list(state && state.profiles).every((p) => !isObj(p) || isAdmin(p) || !canSeeEntity(p, item, layer)
    || (!!item.factionId && ownFactionsOf(state, p).has(item.factionId)));
}

// ---------------------------------------------------------------- 3.7 alan tablosu

// 'copy' parcada aynen; 'main' yalniz ana ikonda (first: ilk parcada) kalir; 'own' parca icin ayrica kurulur
export const SPLIT_FIELDS = Object.freeze({
  layerId: 'copy', status: 'copy', style: 'copy', editors: 'copy', factionId: 'copy', forcesHidden: 'copy', forcesFor: 'copy', fort: 'copy',
  ammo: 'copy', cutOff: 'copy', siege: 'copy', shaken: 'copy', veterancy: 'copy', battles: 'copy', intel: 'copy', intelNotes: 'copy', intelNotesFor: 'copy', intelInherit: 'copy',
  type: 'copy', visibility: 'copy', // olusturan giris baska turlu gormuyorsa ona da (withCreator)
  linked: 'main', description: 'main', descriptionEn: 'main', imageUrl: 'main', command: 'main',
  icon: 'own', title: 'own', titleEn: 'own', forces: 'own', repairs: 'own', recovering: 'own', commandId: 'own', intelSeed: 'own', geometry: 'own',
  createdBy: 'own', id: 'own', createdAt: 'own', updatedAt: 'own',
  payer: 'copy', // SPEC-v46 1: giderini kim oder
  toll: 'main', // SPEC-v47 C5: son catismanin tutari iki kez yazilmasin
  cover: 'copy', // SPEC-v44 1.7: parcanin adi da kaynagin adiyla baslar (shared/unit-names.js)
  rowOrder: 'own', // SPEC-v27 1: alici basina sira kaydi (splitOrders)
});
const COPIED = Object.keys(SPLIT_FIELDS).filter((k) => SPLIT_FIELDS[k] === 'copy');

// ---------------------------------------------------------------- 3. plan

// Onarim ya da iyilesen payi: alicinin turu zaten varsa ya da yeri varsa onda kalir, yoksa siradaki uygun aliciya kayar
function placeShares(rows, weightsOf, types) {
  const n = types.length;
  const out = Array.from({ length: n }, () => []);
  for (const row of rows) {
    const sizes = share(row.count, weightsOf(row.typeId)) || [];
    sizes.forEach((count, i) => {
      if (!(count > 0)) return;
      let to = i;
      for (let k = 0; k < n; k++) {
        const j = (i + k) % n;
        if (types[j].has(row.typeId) || types[j].size < LIMITS.forceLines) { to = j; break; }
      }
      types[to].add(row.typeId);
      const same = out[to].find((x) => x.typeId === row.typeId && x.readyOn === row.readyOn);
      if (same) same.count += count;
      else out[to].push({ ...row, count });
    });
  }
  return out;
}

const setOrDrop = (it, key, rows) => { if (rows.length) it[key] = rows; else delete it[key]; };

// Kaynagi olusturan giris parcayi gormuyorsa ozel gorunurluge eklenir (hamle yuzunden birligi kaybetmesin)
function withCreator(part, creator, layer) {
  if (!isObj(creator) || isAdmin(creator) || canSeeEntity(creator, part, layer)) return;
  const eff = effectiveVisibility(part, layer);
  const cur = eff.mode === 'custom' ? eff : { allowedProfiles: [], allowedGroups: [] };
  part.visibility = normalizeVisibility({ mode: 'custom', allowedProfiles: [...cur.allowedProfiles, creator.id], allowedGroups: cur.allowedGroups });
}

// plan: unit:split isteginin govdesi. opts: { open (3.14), by (bolen masa), creator (kaynagi olusturan giris), layer,
//   around (SPEC-v26 2: komitenin durumu; verilirse parcalar var olan isaretlerden kacinir, notes yerlesim uyarilarini tasir) }.
// -> { error } | { main, parts, sizes, rest, notes }
//   main   ana ikonun yeni hali (kimligi kaynaginki); keep 'first'te parts[0] ile AYNI nesne
//   parts  parcalar, satir sirasiyla (kimliksiz; keep 'first'te ilki kaynagin kimligini tasir)
//   sizes  parcalarin boylari (parts ile ayni sira); rest: ana ikonda kalan birim (keepHq satirlari haric)
export function splitItem(item, plan, unitTypes, { open = false, by = '', creator = null, layer = null, around = null } = {}) {
  const fail = (error) => ({ error });
  const source = isObj(item) && item.type === 'marker' ? list(item.forces).filter(isObj) : [];
  if (!source.some((x) => x.count > 0)) return fail(SPLIT_TEXT.noUnits);
  const p = isObj(plan) ? plan : {};
  const keep = p.keep === undefined ? 'command' : p.keep;
  const km = p.spreadKm;
  if (!SPLIT_KEEPS.includes(keep) || typeof km !== 'number' || !(km >= SPREAD_MIN_KM && km <= SPREAD_MAX_KM)) return fail(SPLIT_TEXT.invalid);
  if (p.mainTitle !== undefined && p.mainTitle !== null && typeof p.mainTitle !== 'string') return fail(SPLIT_TEXT.invalid);
  const byType = p.byType === true;
  if (byType && keep === 'unit') return fail(SPLIT_TEXT.invalid);
  const okText = (v) => v === undefined || v === null || typeof v === 'string';
  const rows = byType ? [] : list(p.rows);
  if (!okText(p.pattern) || rows.some((r) => isObj(r) && (!okText(r.pattern) || (r.echelon !== undefined && r.echelon !== null && r.echelon !== ''
    && !ECHELONS.some((e) => e.key === r.echelon))))) return fail(SPLIT_TEXT.invalid);
  let command = null;
  if (keep === 'command') {
    if (!item.factionId) return fail(SPLIT_TEXT.party);
    command = isObj(p.command) ? normalizeCommand(p.command) : (p.command === undefined || p.command === null) && isObj(item.command) ? item.command : null;
    if (!command) return fail(SPLIT_TEXT.invalid);
  }
  const types = typeMap(unitTypes);
  const keepHq = keep === 'command' && p.keepHq === true;
  const isHq = (id) => keepHq && !!types.get(id) && types.get(id).category === 'hq';
  for (const x of source) {
    const type = types.get(x.typeId);
    if (Array.isArray(x.embarked) && isCarrierType(type) && embarkedTotal(x.embarked) > whole(x.count) * airWingMaxOf(type)) return fail(SPLIT_TEXT.wing);
  }
  const live = source.filter((x) => x.count > 0 && !isHq(x.typeId));
  const T = total(live.map((x) => x.count));

  // alicilar: parcalar (satir sirasiyla), sonra birimi kalan ana ikon
  let meta; // parca basina { row, size }
  let rest = 0;
  let matrix;
  if (byType) {
    if (live.length < 2) return fail(SPLIT_TEXT.invalid);
    meta = live.map((x) => ({ pattern: null, size: x.count, type: types.get(x.typeId) }));
    matrix = live.map((x, i) => live.map((y, j) => (i === j ? x.count : 0)));
  } else {
    const r = planSizes(T, p);
    if (r.error) return fail(r.error);
    meta = r.sizes.flatMap((sizes, i) => sizes.map((size) => ({ pattern: rows[i].pattern, echelon: rows[i].echelon, size })));
    if (r.extra) {
      const last = rows[rows.length - 1];
      meta.push({ pattern: last.pattern, echelon: last.echelon, size: r.extra });
    }
    rest = r.rest;
    if (rest === 0 && keep === 'unit') return fail(SPLIT_TEXT.empty);
    if (rest > 0 && keep === 'first') return fail(SPLIT_TEXT.stay);
    matrix = splitMatrix(live.map((x) => x.count), [...meta.map((m) => m.size), ...(rest > 0 ? [rest] : [])]);
  }
  if (keep === 'first' && meta.length < 2) return fail(SPLIT_TEXT.invalid);

  // alici dizini: 0..n-1 parcalar, n ana ikon (first'te ana ikon yok)
  const n = meta.length;
  const hasMain = keep !== 'first';
  const R = n + (hasMain ? 1 : 0);
  const col = new Map(live.map((x, j) => [x.typeId, j]));
  const countAt = (i, typeId) => {
    if (isHq(typeId)) return i === n && hasMain ? whole((source.find((x) => x.typeId === typeId) || {}).count) : 0;
    const j = col.get(typeId);
    return j === undefined || !matrix[i] ? 0 : matrix[i][j];
  };
  const zeroAt = hasMain ? n : 0;
  const wings = new Map();
  for (const x of live) {
    if (!Array.isArray(x.embarked)) continue;
    wings.set(x.typeId, splitWing(x.embarked, Array.from({ length: R }, (_, i) => countAt(i, x.typeId)), airWingMaxOf(types.get(x.typeId))));
  }
  const forces = Array.from({ length: R }, (_, i) => {
    const out = [];
    for (const x of source) {
      if (!(x.count > 0)) { if (i === zeroAt) out.push(x); continue; }
      const count = countAt(i, x.typeId);
      if (!(count > 0)) continue;
      const row = { typeId: x.typeId, count };
      const wing = isHq(x.typeId) ? x.embarked : wings.has(x.typeId) ? wings.get(x.typeId)[i] : null;
      if (Array.isArray(wing)) row.embarked = wing;
      out.push(row);
    }
    return out;
  });

  // 3.9 onarim ve iyilesen
  const sizes = meta.map((m) => m.size);
  const biggest = sizes.indexOf(Math.max(...sizes));
  const only = (i) => Array.from({ length: R }, (_, k) => (k === i ? 1 : 0));
  const weightsOf = (typeId) => {
    if (isHq(typeId)) return only(n);
    const own = Array.from({ length: R }, (_, i) => countAt(i, typeId));
    if (total(own) > 0) return own;
    if (byType) return only(hasMain ? n : biggest);
    return Array.from({ length: R }, (_, i) => (i < n ? sizes[i] : rest));
  };
  const held = forces.map((x) => new Set(x.map((r) => r.typeId)));
  const repairs = placeShares(list(item.repairs), weightsOf, held);
  const recovering = placeShares(list(item.recovering), weightsOf, held);

  // adlar: {n} ayni kalip boyunca surer
  const patternOf = (m) => {
    if (!byType) return typeof m.pattern === 'string' ? m.pattern.trim() : '';
    if (p.pattern === '{type}' || (open && !p.pattern)) return '{type}';
    return typeof p.pattern === 'string' ? p.pattern.trim() : '';
  };
  const uses = new Map();
  for (const m of meta) uses.set(patternOf(m), (uses.get(patternOf(m)) || 0) + 1);
  const at = new Map();
  const taken = new Set();
  const names = meta.map((m) => {
    const pattern = patternOf(m);
    const k = (at.get(pattern) || 0) + 1;
    at.set(pattern, k);
    const typeName = m.type ? String(m.type.name || '') : '';
    const typeEn = (m.type && m.type.nameEn) || typeName;
    const [inTr, inEn] = pairOfPattern(pattern, m.echelon);
    const perType = pattern === '{type}';
    const make = (num, name, en = false) => applyPattern(en ? inEn : inTr, { n: num, name, type: en ? typeEn : typeName, count: perType ? 1 : uses.get(pattern) });
    let title = make(k, item.title || '');
    let tag = '';
    for (let extra = 2; taken.has(title); extra++) {
      tag = ` ${extra}`;
      title = `${make(k, item.title || '').slice(0, LIMITS.title - tag.length)}${tag}`;
    }
    taken.add(title);
    if (!item.titleEn && typeEn === typeName && (inTr === inEn || !m.echelon || m.echelon === 'none')) return { title, titleEn: '' }; // iki dilde ayni
    const titleEn = `${make(k, item.titleEn || item.title || '', true).slice(0, LIMITS.title - tag.length)}${tag}`;
    return { title, titleEn: item.titleEn || titleEn !== title ? titleEn : '' };
  });

  const seed = isObj(item.intel) ? item.intelSeed || item.id : null;
  const place = placeFor(around, item, list(item.geometry && item.geometry.coordinates), hasMain ? n : n - 1, km);
  const spots = place.spots;
  const iconOf = (m) => (m.echelon ? { ...item.icon, echelon: m.echelon } : item.icon);
  const parts = meta.map((m, i) => {
    if (!hasMain && i === 0) {
      const first = { ...item, icon: iconOf(m), ...names[0] };
      setOrDrop(first, 'forces', forces[0]);
      setOrDrop(first, 'repairs', repairs[0]);
      setOrDrop(first, 'recovering', recovering[0]);
      return first;
    }
    const part = {};
    for (const k of COPIED) if (item[k] !== undefined) part[k] = item[k];
    part.icon = iconOf(m);
    Object.assign(part, names[i], { description: '', descriptionEn: '', imageUrl: '', createdBy: by });
    part.geometry = { type: 'Point', coordinates: spots[hasMain ? i : i - 1] };
    setOrDrop(part, 'forces', forces[i]);
    setOrDrop(part, 'repairs', repairs[i]);
    setOrDrop(part, 'recovering', recovering[i]);
    const link = keep === 'command' ? item.id : item.commandId;
    if (link) part.commandId = link;
    if (seed) part.intelSeed = seed;
    withCreator(part, creator, layer);
    return part;
  });
  if (!hasMain) {
    withOrders(item, parts, parts[0]);
    return { main: parts[0], parts, sizes, rest: 0, notes: place.notes };
  }
  const main = { ...item };
  setOrDrop(main, 'forces', forces[n]);
  setOrDrop(main, 'repairs', repairs[n]);
  setOrDrop(main, 'recovering', recovering[n]);
  if (command) main.command = command;
  const newTitle = typeof p.mainTitle === 'string' ? p.mainTitle.trim().slice(0, LIMITS.title) : '';
  if (newTitle && newTitle !== item.title && newTitle !== item.titleEn) { main.title = newTitle; main.titleEn = ''; delete main.cover; }
  withOrders(item, [main, ...parts], main);
  return { main, parts, sizes, rest, notes: place.notes };
}

// SPEC-v27 1.3 ve 1.4, iki kat. Birinci kat: kaynagin kimligini tasiyan alici komutanliksa command.order SPEC-v26 3'un kuraliyla yazilir
// (bir alici bilgi kaybediyorsa ya da eski kayit varsa; kosul ve anahtarlar 2a8b957 ile ayni, v26'nin bilgisiz biraktigi cifti ikinci kat
// belirler). Ikinci kat: her alicinin rowOrder'i adaydan alicinin satirlarina gore kurulur (bilgi kaybeden aliciya). Aday yalniz
// kaynagin satirlari ve v26 kaydi (birinci kat) ile kaynagin rowOrder'i (ikinci kat) ile kurulur; komitedeki baska ogelerin kayitlari
// okunmaz (SPEC-v27 1.3 a).
// Istekteki kayit hic okunmaz (plan.rowOrder, plan.command.order). Alicilar yerinde degisir (hepsi bu bolmenin yeni nesneleri)
function withOrders(item, receivers, holder) {
  if (isObj(holder.command)) {
    const { order: _drop, ...command } = holder.command; // eslint-disable-line no-unused-vars
    const order = legacySplitOrder(item, receivers);
    holder.command = order ? { ...command, order } : command;
  }
  const orders = splitOrders(item, receivers, holder);
  receivers.forEach((r, i) => {
    const order = normalizeOrder(orders[i]);
    if (order) r.rowOrder = order;
    else delete r.rowOrder;
  });
}
