// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v30 kol B: haritadaki ogeler (isaret, birlik,
// metin, alan, cizgi, ok, cember ve ekleri, etiketler, komutanlik baglari, hayaletler, catisma cizimi, olcum, bulten ve
// son konum isaretleri) gorunum merkezine en yakin dunya kopyasinda cizilir. Kural ulke katmaniyla ayni
// (world-seam.js viewShift): kaydirma = round((merkezBoylam - ogeMerkezBoylam) / 360) * 360, oge basina tek kaydirma
// (ogenin butun parcalari, etiketi ve rozetleri ayni kopyada kalir). Yalniz CIZIM: saklanan koordinat, kayit ve istek
// govdesi degismez. Duzenlenen ya da suruklenen kaydirilmis oge kaydedilirken kaydirma geri alinir (unshiftGeometry):
// kayda giden boylam ogenin kendi saklama cercevesinde kalir. Kaydirma 0 iken her yardimci girdisini aynen dondurur
// (v29 ile bayt bayt ayni yol). Leaflet'e ve DOM'a bagli degil; harita yalniz getCenter icin okunur (Node'da sinanir).
import { viewShift, lngRangeOf, shiftCoords, seamOffsets, seamDrawGeometry, tightShifts } from './world-seam.js';
import { geometryBounds } from '/shared/move.js';

// Haritanin merkez boylami; harita ya da merkez yoksa null (kaydirma 0 sayilir: eski davranis)
export function centerLngOf(map) {
  try {
    const c = map && typeof map.getCenter === 'function' ? map.getCenter() : null;
    return c && Number.isFinite(c.lng) ? c.lng : null;
  } catch {
    return null;
  }
}

// Boylamin bu gorunumdeki kaydirmasi (360'in kati; merkez bilinmiyorsa 0)
export function shiftAt(centerLng, lng) {
  if (centerLng === null || centerLng === undefined || !Number.isFinite(centerLng) || !Number.isFinite(lng)) return 0;
  return viewShift(centerLng, lng);
}

// Boylamin haritanin merkezine en yakin kopyasi (tek nokta: halka, hayalet, yonga)
export function nearLng(map, lng) {
  return lng + shiftAt(centerLngOf(map), lng);
}

// Ogenin cizim geometrisi: 180'de kesik bicimde saklanan cokgen (world-seam.js seamDrawGeometry) dikissiz birlesik, digerleri
// saklandigi gibi (ayni nesne)
export function drawGeomOf(geom) {
  return seamDrawGeometry(geom) || geom;
}

// Geometrinin kaydirma icin merkez boylami: nokta kendi boylami, digerleri (cizim geometrisinin) boylam araliginin ortasi.
// Bozuksa NaN.
export function geomCenterLng(geom) {
  const c = geom && geom.coordinates;
  if (!Array.isArray(c)) return NaN;
  if (geom.type === 'Point') return Number.isFinite(c[0]) ? c[0] : NaN;
  const [a, b] = lngRangeOf(drawGeomOf(geom).coordinates);
  return Number.isFinite(a) && Number.isFinite(b) ? (a + b) / 2 : NaN;
}

// Sekillerin ortak kutusu [bati, guney, dogu, kuzey]: 180'in iki yanindakiler yan yana sayilir (world-seam.js tightShifts);
// fitBounds icin. Hazir kutu [bati, guney, dogu, kuzey] da verilebilir. Sekil yoksa null
export function tightBox(geoms) {
  const boxes = (geoms || []).map((g) => (Array.isArray(g) ? g : g ? geometryBounds(drawGeomOf(g)) : null)).filter(Boolean);
  const t = tightShifts(boxes.map((b) => [b[0], b[2]]));
  return t ? [t.lo, Math.min(...boxes.map((b) => b[1])), t.hi, Math.max(...boxes.map((b) => b[3]))] : null;
}

// Haritayi bir ulkeye gotururken bakilacak geometri (v49 F-10, kol I): ana kara ve yakin adalari. Uzak denizasiri parca (Fransa'nin Guyana'si,
// Hollanda'nin Karayip adalari) haritayi dunyaya acmasin. Yakin: kutusu, alinmis bir parcanin kutusuna NEAR_DEG'den ya da
// ana parcanin uzun kenarinin yarisindan yakin; Alaska, Svalbard, Kanarya ve Azor kalir. Ana karasi belirgin olmayan ulke (Kiribati: yakin
// parcalar alanin MAIN_SHARE'inden azi) butun kalir. Cikacak parca yoksa ayni nesne doner; sinirin kendisine dokunulmaz
const NEAR_DEG = 20;
const MAIN_SHARE = 0.7;
const landCache = new WeakMap();
function cutFar(geom) {
  const parts = geom.coordinates.map((poly) => {
    const b = geometryBounds({ type: 'Polygon', coordinates: poly });
    const ring = poly[0] || [];
    let a = 0;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
    return b && { poly, b, area: Math.abs(a) * Math.cos(((b[1] + b[3]) / 2) * (Math.PI / 180)) };
  }).filter(Boolean);
  if (parts.length < 2) return geom;
  const main = parts.reduce((x, p) => (p.area > x.area ? p : x));
  const near = Math.max(NEAR_DEG, Math.max(main.b[2] - main.b[0], main.b[3] - main.b[1]) / 2);
  const gap = (a, b) => { // 180'in obur yanindaki parca (Cukotka) ana karanin devamidir
    const d = viewShift((a[0] + a[2]) / 2, (b[0] + b[2]) / 2);
    return Math.hypot(Math.max(0, a[0] - b[2] - d, b[0] + d - a[2]), Math.max(0, a[1] - b[3], b[1] - a[3]));
  };
  const kept = new Set([main]);
  for (const k of kept) for (const p of parts) if (!kept.has(p) && gap(k.b, p.b) <= near) kept.add(p); // eklenen parca da gezilir
  const sum = (list) => list.reduce((n, p) => n + p.area, 0);
  if (kept.size === parts.length || sum([...kept]) < MAIN_SHARE * sum(parts)) return geom;
  return { ...geom, coordinates: parts.filter((p) => kept.has(p)).map((p) => p.poly) };
}
export function mainlandOf(geom) {
  if (!geom || geom.type !== 'MultiPolygon' || !Array.isArray(geom.coordinates)) return geom;
  if (!landCache.has(geom)) landCache.set(geom, cutFar(geom));
  return landCache.get(geom);
}

// Kutu ekranda mi (v49 P-8): yarisindan cogu gorunuyor ya da ekranin ortasini kapliyor. view: haritanin gorunen kutusu (dunya kopyasi olabilir)
export function boxOnScreen(box, view) {
  const s = viewShift((view[0] + view[2]) / 2, (box[0] + box[2]) / 2);
  const [w, e] = [box[0] + s, box[2] + s];
  const x = Math.min(e, view[2]) - Math.max(w, view[0]);
  const y = Math.min(box[3], view[3]) - Math.max(box[1], view[1]);
  if (x < 0 || y < 0) return false;
  const [cx, cy] = [(view[0] + view[2]) / 2, (view[1] + view[3]) / 2];
  if (w <= cx && e >= cx && box[1] <= cy && box[3] >= cy) return true;
  return (x || 1e-9) * (y || 1e-9) >= 0.5 * ((e - w) || 1e-9) * ((box[3] - box[1]) || 1e-9);
}

// Ogenin bu gorunumdeki kaydirmasi (cember ve nokta merkezinden, alan ve cizgi boylam araligindan)
export function itemShiftAt(centerLng, item) {
  return shiftAt(centerLng, geomCenterLng(item && item.geometry));
}

export function itemShift(map, item) {
  return itemShiftAt(centerLngOf(map), item);
}

// Kaydirilmis geometri (cizim icin). s = 0 iken ayni nesne doner.
export function shiftGeometry(geom, s) {
  if (!s || !geom || !Array.isArray(geom.coordinates)) return geom;
  return { ...geom, coordinates: shiftCoords(geom.coordinates, s) };
}

function round6(v) { return Math.round(v * 1e6) / 1e6; }
function unshiftCoords(c, s) {
  if (typeof c[0] === 'number') return [round6(c[0] - s), ...c.slice(1)];
  return c.map((x) => unshiftCoords(x, s));
}

// Cizimden okunan geometriyi (layerGeometry, 6 ondalik) ogenin saklama cercevesine geri getirir. s = 0 iken ayni nesne
// doner (istek govdesi v29 ile ayni); degilse boylam s kadar geri alinip yeniden 6 ondaliga yuvarlanir.
export function unshiftGeometry(geom, s) {
  if (!s || !geom || !Array.isArray(geom.coordinates)) return geom;
  return { ...geom, coordinates: unshiftCoords(geom.coordinates, s) };
}

// Leaflet LatLng ic ice dizisini d derece kaydirir (yeni nesneler; mk(lat, lng) LatLng kurar)
export function shiftLatLngs(ll, d, mk) {
  if (Array.isArray(ll)) return ll.map((x) => shiftLatLngs(x, d, mk));
  if (!ll || !Number.isFinite(ll.lng)) return ll;
  return mk(ll.lat, ll.lng + d);
}

// Derece kutusu [bati, guney, dogu, kuzey] s kadar kaydirilmis (s = 0 ya da kutu yoksa aynen)
export function shiftBox(box, s) {
  if (!s || !box) return box;
  return [box[0] + s, box[1], box[2] + s, box[3]];
}

// Kesik bicimli cokgenin parca basina kaydirmasi (Geoman duzenlemesi: dugum yapisi saklanan geometriyle ayni kalir). offs:
// world-seam.js seamOffsets; parca k s + offs[k] kadar kaydirilir. offs yoksa shiftGeometry.
function partsOf(geom) {
  return geom.type === 'MultiPolygon' ? geom.coordinates : [geom.coordinates];
}
function wrapParts(geom, parts) {
  return { ...geom, coordinates: geom.type === 'MultiPolygon' ? parts : parts[0] };
}
export function shiftParts(geom, offs, s) {
  if (!offs || !geom || !Array.isArray(geom.coordinates)) return shiftGeometry(geom, s);
  return wrapParts(geom, partsOf(geom).map((p, k) => shiftCoords(p, s + (offs[k] || 0))));
}

// shiftParts'in tersi (cizimden okunan, 6 ondalik): parca k s + offs[k] kadar geri alinip 6 ondaliga yuvarlanir. Parca sayisi
// degismisse (duzenlemede parca silindi) fazla parca yalniz s kadar geri alinir.
export function unshiftParts(geom, offs, s) {
  if (!offs || !geom || !Array.isArray(geom.coordinates) || (geom.type !== 'Polygon' && geom.type !== 'MultiPolygon')) return unshiftGeometry(geom, s);
  return wrapParts(geom, partsOf(geom).map((p, k) => {
    const d = s + (offs[k] || 0);
    return d ? unshiftCoords(p, d) : p;
  }));
}

export { seamOffsets };
