// Zorby Map: kurgusal Model BM kriz haritasi. Coklu secim ve toplu tasima cekirdegi (SPEC-v16 2.1, 3). Zararsiz kod.
// Sabitler iskeletten; tasima ve kutu secimi islevleri kol A1'in (SPEC-v16 3.1). Hepsi saf islev, DOM ve Leaflet yok.
// Istemci (public/js/store.js, multisel*.js) ve sunucu (server/items-multi.js, server/undo.js) ayni kodu kullanir.

// Bir seferde secilebilecek en fazla oge (store.selectMany kirpar; items:move ve items:delete ayni siniri uygular)
export const MULTI_MAX = 500;
// items:createMany ile tek istekte eklenebilecek en fazla oge: kesilen secim yapistirilabilsin diye secim siniriyla ayni (v49 H-2; eskiden 200)
export const CREATE_MANY_MAX = MULTI_MAX;

// ---------------------------------------------------------------- SPEC-v16 3.1 (kol A1)

// Kaydir dugmesinin bir basista ekranda kaydirdigi mesafe (piksel)
export const NUDGE_PX = 40;
// Istemcinin onerdigi enlem siniri (Web Mercator haritasi bunun otesini cizmez); sunucu yalniz -90..90 ister
export const MOVE_LAT_LIMIT = 85;
// Sunucunun kabul ettigi en buyuk fark (derece)
export const MOVE_MAX_DLNG = 360;
export const MOVE_MAX_DLAT = 180;
// Kayitli boylam araligi (shared/schema.js isPos ile ayni)
export const LNG_LIMIT = 540;

export function round6(x) {
  return Math.round(x * 1e6) / 1e6;
}

function isPosition(c) {
  return Array.isArray(c) && typeof c[0] === 'number' && typeof c[1] === 'number';
}

function shiftCoords(c, dLng, dLat) {
  if (isPosition(c)) return [round6(c[0] + dLng), round6(c[1] + dLat)];
  return Array.isArray(c) ? c.map((x) => shiftCoords(x, dLng, dLat)) : c;
}

// Her koordinata ayni fark; 6 ondalik. Yeni nesne doner, girdi degismez. Point, LineString, Polygon, MultiPolygon,
// MultiLineString (koordinat agaci ne kadar derin olursa olsun). Menzilin yaricapi ogede durur, sekle dokunulmaz.
export function shiftGeometry(geometry, dLng, dLat) {
  if (!geometry || typeof geometry !== 'object') return geometry;
  return { type: geometry.type, coordinates: shiftCoords(geometry.coordinates, dLng, dLat) };
}

function walk(c, fn) {
  if (isPosition(c)) { fn(c); return; }
  if (Array.isArray(c)) for (const x of c) walk(x, fn);
}

// Tek seklin derece kutusu [minLng, minLat, maxLng, maxLat]; koordinat yoksa null
export function geometryBounds(geometry) {
  if (!geometry || typeof geometry !== 'object') return null;
  let b = null;
  walk(geometry.coordinates, (p) => {
    if (!Number.isFinite(p[0]) || !Number.isFinite(p[1])) return;
    if (!b) b = [p[0], p[1], p[0], p[1]];
    else {
      if (p[0] < b[0]) b[0] = p[0];
      if (p[1] < b[1]) b[1] = p[1];
      if (p[0] > b[2]) b[2] = p[0];
      if (p[1] > b[3]) b[3] = p[1];
    }
  });
  return b;
}

// Ogelerin ortak derece kutusu [minLng, minLat, maxLng, maxLat]; hic koordinat yoksa null
export function groupBounds(items) {
  let out = null;
  for (const it of Array.isArray(items) ? items : []) {
    const b = geometryBounds(it && it.geometry);
    if (!b) continue;
    if (!out) out = [...b];
    else {
      out[0] = Math.min(out[0], b[0]);
      out[1] = Math.min(out[1], b[1]);
      out[2] = Math.max(out[2], b[2]);
      out[3] = Math.max(out[3], b[3]);
    }
  }
  return out;
}

// Grubun en kuzey ve en guney noktasi +-limit icinde kalacak bicimde dLat kirpilir (tek tek nokta kirpilmaz, sekil
// bozulmaz). Grup zaten sinirin otesindeyse o yone daha fazla gidilmez, geri donus serbesttir. dLng degismez.
export function clampMoveDelta(bounds, dLng, dLat, limit = MOVE_LAT_LIMIT) {
  if (!Array.isArray(bounds) || !Number.isFinite(dLat)) return { dLng, dLat };
  const up = Math.max(0, limit - bounds[3]);
  const down = Math.min(0, -limit - bounds[1]);
  return { dLng, dLat: Math.min(up, Math.max(down, dLat)) };
}

// Dunya sarmasi: grubun ortak merkezi tasimadan sonra -180..180'e gelsin diye dLng'ye 360'in kati eklenir. Grup
// birlikte kayar; tarih cizgisini kesen sekil bolunmez.
export function worldDelta(bounds, dLng) {
  if (!Array.isArray(bounds) || !Number.isFinite(dLng)) return dLng;
  const center = (bounds[0] + bounds[2]) / 2 + dLng;
  const k = Math.round(center / 360);
  return k ? dLng - k * 360 : dLng;
}

// v49 H-8: yeni ogenin sekli butun olarak 360'in katiyla kaydirilir ki merkezi -180..180'de olsun (harita bir ya da birkac tur
// cevrilmisken cizilen oge de ayni yerde saklanir). Zaten oradaysa ya da boylam anlamsizsa ayni nesne doner.
const LNG_RAW_MAX = 3600;
export function homeGeometry(geometry) {
  const b = geometryBounds(geometry);
  const c = b ? (b[0] + b[2]) / 2 : 0;
  return Math.abs(c) > 180 && Math.abs(c) <= LNG_RAW_MAX ? shiftGeometry(geometry, worldDelta(b, 0), 0) : geometry;
}

// SPEC-v16 3.2 kutu secimi kurali (kol A2 kullanir): ogenin derece kutusu cizilen kutunun TAMAMEN icindeyse secilir;
// nokta ogede nokta icindeyse. Kutu boylamda -360, 0, +360 kaydirilarak uc kez denenir (oge boylami -540..540).
// box: [west, south, east, north]. Doner: kimlik dizisi (girdi sirasiyla)
export function itemsInBox(items, box) {
  if (!Array.isArray(box) || box.length < 4 || !box.every(Number.isFinite)) return [];
  const [w, s, e, n] = box;
  const out = [];
  for (const it of Array.isArray(items) ? items : []) {
    const b = geometryBounds(it && it.geometry);
    if (!b || b[1] < s || b[3] > n) continue;
    if ([-360, 0, 360].some((k) => b[0] >= w + k && b[2] <= e + k)) out.push(it.id);
  }
  return out;
}

// FNV-1a 32 bit, 8 haneli onaltilik. Kaydir birlesme anahtarinda sirali kimlik listesinin kisa ozeti (K-7, U-4).
// Kod birimi (UTF-16) uzerinden; kimlikler ASCII oldugu icin bayt ile ayni sonuc.
export function fnv1a32(str) {
  let h = 0x811c9dc5;
  const s = String(str);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

// Kaydir basislarinin birlesme anahtari: 'items:move|nudge|<n>|<sirali kimliklerin FNV-1a ozeti>'
export function nudgeMergeKey(ids) {
  const list = [...new Set((Array.isArray(ids) ? ids : []).filter((x) => typeof x === 'string'))].sort();
  return `items:move|nudge|${list.length}|${fnv1a32(list.join(','))}`;
}

// ---------------------------------------------------------------- geri al adim olcusu (v16 duzeltme R1-1)

// Geri al sirasinin tek adim tavani (bayt). server/undo.js HISTORY_STEP_BYTES bunu kullanir; istemci silme onayi
// (public/js/multisel.js deletePlan) ayni olcuyle karsilastirir (K-2: "geri getirebilirsiniz" yalniz gercekten sigarsa).
export const UNDO_STEP_BYTES = 8 * 1024 * 1024;
const BIG_GEOMETRY_POINTS = 1500;
const POINT_BYTES = 48;

function countPoints(g) {
  const walkN = (c) => (Array.isArray(c) ? (typeof c[0] === 'number' ? 1 : c.reduce((n, x) => n + walkN(x), 0)) : 0);
  return g && typeof g === 'object' ? walkN(g.coordinates) : 0;
}

const isPlainObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

// Nesnenin geri al sirasindaki tahmini bellek ayak izi (server/undo.js bytesOf'un govdesi; sunucu nesne basina onbellege
// alir). JSON uzunlugunun iki kati + 96; cok noktali sekilde nokta basina 48.
export function undoObjectBytes(obj) {
  if (!obj || typeof obj !== 'object') return 16;
  let n;
  const pts = countPoints(obj.geometry) + (isPlainObj(obj.pending) ? countPoints(obj.pending.geometry) : 0);
  if (pts > BIG_GEOMETRY_POINTS) {
    const rest = { ...obj, geometry: null };
    if (isPlainObj(obj.pending)) rest.pending = { ...obj.pending, geometry: null };
    n = pts * POINT_BYTES + JSON.stringify(rest).length * 2;
  } else {
    n = JSON.stringify(obj).length * 2;
  }
  return n + 96;
}

// Adimdaki sonraki nesnenin ayak izi: oncekiyle ayni sekli (ayni geometri nesnesini) paylasiyorsa sekil bir kez sayilir
// (v12 duzeltme M-2). server/undo.js bytesOfAfter ve shared/party.js recolorStepBytes ayni olcuyu kullanir.
export function undoAfterBytes(before, after) {
  if (!before || !after || typeof after !== 'object' || !after.geometry || after.geometry !== before.geometry) return undoObjectBytes(after);
  if (isPlainObj(after.pending) && !(isPlainObj(before.pending) && after.pending.geometry === before.pending.geometry)) return undoObjectBytes(after);
  const rest = { ...after, geometry: null };
  if (isPlainObj(after.pending)) rest.pending = { ...after.pending, geometry: null };
  return JSON.stringify(rest).length * 2 + 96;
}

// party:update adimindaki giris kaydinin (shared/party.js signInEntries) ayak izi. Renk metni sabit sayilir: istemci acik
// profili, sunucu kayitli profili gorur, ikisinde de ayni sonuc.
export function undoSignBytes(e) {
  const len = (v) => (typeof v === 'string' ? v.length : 0);
  const names = e.field === 'color' ? 0 : len(e.before) + len(e.after) + (Array.isArray(e.en) ? len(e.en[0]) + len(e.en[1]) : 0);
  return 160 + (len(e.id) + names) * 2 + (Array.isArray(e.with) ? e.with.length * 40 : 0);
}

// Adimin dokunmadigi bagli girisin (rest) kimligi
export const UNDO_REST_BYTES = 40;

// SPEC-v25 9.2: ince bag kaydinin ({ id, before, after }; bos dize: bag yok) ayak izi
export function undoLinkBytes(e) {
  const len = (v) => (typeof v === 'string' ? v.length : 0);
  return 160 + (len(e.id) + len(e.before) + len(e.after)) * 2;
}

// items:delete adiminin tahmini boyu (server/undo.js stepBytes ile ayni kalemler): adim basi 256; oge basina onceki
// nesne, sonraki yok (16), varlik basi 64 ve ogeyi gorebilen her delege ya da gozlemci icin 40 (viewerCount ust sinirdir).
// all: komitenin butun ham ogeleri; verilirse silinen komutanliga bagli kalan ogelerin bag kayitlari da sayilir (SPEC-v25 9.2)
export function deleteStepBytes(items, viewerCount = 0, all = null) {
  const viewers = Math.max(0, Number(viewerCount) || 0);
  let n = 256;
  const gone = new Set();
  for (const it of Array.isArray(items) ? items : []) {
    n += undoObjectBytes(it) + 16 + 64 + viewers * 40;
    if (it && it.id) gone.add(it.id);
  }
  for (const it of Array.isArray(all) ? all : []) {
    if (it && it.commandId && gone.has(it.commandId) && !gone.has(it.id)) n += undoLinkBytes({ id: it.id, before: it.commandId, after: '' });
  }
  return n;
}
