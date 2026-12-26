// Zorby Map: kurgusal Model BM kriz haritasi. Ulke katmaninin cekirdegi (v19: countries.js bolundu): durum, cizim,
// il katmani baglantisi, secim parlamasi, tiklama, odaklama ve acilis. Zararsiz arayuz kodu.
// Natural Earth ulke katmani + Kriz Masasi degisiklikleri (ad, stil, sinir, gizleme)
// + sinir duzenleme, bolme ve birlestirme.
import { afterPanel, areaPatternKind, canvasPatternFill, overlayPadding } from './render.js';
import { t, getLang } from '/shared/i18n.js';
import { resolveColors } from '/shared/colors.js';
import {} from '/shared/visibility.js'; // ad istemeyen satirlar yalniz degerlendirme sirasi icin (v19 kurali, asagidaki not)
import {} from '/shared/schema.js';
import {} from './map.js';
import { pageLeaving } from './leaving.js';
import { isProvinceCode, provinceCountry, admin1CountriesToLoad, provinceShown, normalizeAdmin1Setting, ownerOf, isOwnerValue, isItemOwner, isIlBase, BASE_OWNER_PROVINCES } from '/shared/admin1.js';
import {
  loadAdmin1Country, loadAdmin1Index, admin1CountOf, provinceBaseStyle, provinceOriginalName, provinceTypeName, admin1ModeOf, admin1Patch,
} from './admin1.js';
import { borderBaseOf, BORDER_BASE_FILES, mapSetOf, MAP_SET_FILES, MAP_SET_CARTHAGEROME } from '/shared/border-base.js';
import { unpackCollection } from '/shared/ring-pack.js';
import { asset } from './asset.js';
import { seamPieces, nextShiftCode, shiftsOfCode, viewFrameOf, wrapLng, seamStats } from './world-seam.js';
import { mainlandOf } from './view-copy.js';
import { addReshiftCheck } from './world-jump.js';
import { watchBodyClasses } from './shell-flags.js';
import {} from './map-calm.js'; // countries-labels.js

// v19: yukaridaki ice aktarma blogu ozgun countries.js'inkidir (dis modullerin degerlendirme sirasi ayni kalsin diye
// hepsi burada). Ozgun disa aktarimlar public/js/countries.js giris dosyasindan yeniden disa aktarilir.
import { provincePoints, majorityOwner } from './province-owner.js'; // SPEC-v46 3.6, saf
import { polygonsOf } from './countries-geo.js';
import {
  countryView, isCountryRemoved, getCountryName, effectiveCountryGeometry, isFullAdmin, selectedCountryCode,
  activeOverride, isNeutralStyle,
} from './countries-draft.js';
import {
  CL_PANE, clShown, scheduleCountryLabels, leaveCountryLabel, installCountryLabelLayer,
} from './countries-labels.js';
import { borderEdit } from './countries-border.js';
import { scheduleCapitals, loadCapitalPlaces, endCapitalPointPick, placesNow } from './countries-capitals.js';

// Degisikligi olmayan ulke: ince sinir, dolgu yok (tik tutsun diye cok dusuk opaklik). Altlik sinirsiz oldugu icin
// (SPEC-v4 4.1) butun sinirlari bu katman cizer; renk altligin acik/koyu olusuna gore CSS degiskeninden okunur
// (--zm-cl-border, asagida countryLabelCss). Bu sabit yalniz ilk deger ve yedektir.
const BASE_STYLE = { color: '#94a3b8', weight: 0.8, opacity: 0.9, fill: true, fillColor: '#94a3b8', fillOpacity: 0.001, dashArray: null };
let baseStyle = { ...BASE_STYLE };
// Yeni olusturulan degisikligin stili (ColorSpec): gorunumu degistirmez (admin sonra renk verir)
export const NEUTRAL_OVERRIDE_STYLE = {
  paletteId: '', color: '#94a3b8', color2: '', pattern: 'solid', fg: '', border: '#94a3b8',
  fillOpacity: 0, opacity: 0.9, weight: 0.8, dashArray: '',
};
// Yeni ulke degisikligi savas sisinde guvenli taraftan baslar: yalniz Kriz Masasi gorur (D-01)
export const NEW_OVERRIDE_VISIBILITY = Object.freeze({ mode: 'admin', allowedProfiles: [], allowedGroups: [] });
const SELECTED_STYLE = { color: '#f59e0b', weight: 2.5, opacity: 1 };
// Secili ulke karesiz belirginlesir (SPEC-v4 1): kalinlasan konturun altinda genis, yari saydam bir hale (parlama)
const SELECTED_GLOW = { weight: 9, opacity: 0.22 };
let selGlow = null; // { code, geom, layer }
export let ctx = null;
export let map = null;
export let store = null;
let renderer = null;
export let group = null;

export const features = new Map(); // code -> orijinal Natural Earth feature
// v19 il / vilayet katmani (public/js/admin1.js, shared/admin1.js): il, ulke katmaninin parcasidir. Il degisikligi ayni
// kayittir (store countries['TUR-4839']), ayni polys/applied haritalarinda cizilir, ayni panel ve gorunurlukle calisir.
// Ilin siniri, baskenti, bolme / birlestirme / toprak aktarma yoktur. Ulke listesi gezen islevler (toprak aktarma,
// geri getirme, baskent) yalniz ulke kodlarini gezer (countryCodesOf).
const provFeatures = new Map(); // il kodu -> il feature (yuklenen ulkelerin)
const provByCountry = new Map(); // ulke -> [il kodu]
let provOpen = new Set(); // izleyicinin haritasinda il sinirlari acik ulkeler
let provSig = '';
export const polys = new Map(); // code -> L.Polygon
export const applied = new Map(); // code -> { ov, selected, colorSig, base }
export let loaded = false;

// ---------------------------------------------------------------- okuma yardimcilari

export function getCountryFeature(code) {
  return features.get(code) || provFeatures.get(code) || null;
}

export function featureOf(code) {
  return features.get(code) || provFeatures.get(code) || null;
}

// Ulke kodlari (Natural Earth + degisiklikler), il kodlari haric: ulke listesi gezen islevler icin
export function countryCodesOf(countries) {
  const out = new Set(features.keys());
  for (const code of Object.keys(countries || {})) if (!isProvinceCode(code)) out.add(code);
  return out;
}

export { isProvinceCode };

// Il bilgisi (panel icin): { country, typeName } ya da null (il degil / verisi yuklenmedi).
// v29: country ilin bugunku sahibidir (shared/admin1.js ownerOf: kayittaki owner, taban sahibi, kod onegi); devlet
// ogesine verilmis ilde oge kimligi.
export function provinceInfo(code) {
  if (!isProvinceCode(code)) return null;
  const f = provFeatures.get(code);
  return { country: provinceOwner(code), typeName: f ? provinceTypeName(f, getLang()) : '', loaded: !!f };
}

function viewSettings() {
  const v = store ? store.view() : null;
  return (v && v.session && v.session.settings) || {};
}

// Ilin kayittaki sahibi (Kriz Masasinda taslak uygulanmis kayit, delegede yayinlanmis hali)
const recordedOwner = (code) => ownerOf(code, store ? countryView(code) : null, viewSettings());

// Izleyicinin haritasinda yeri degismis sinirlar: ustte duran devletler (en son eklenen once) ve siniri degisen ya da kalkan ulkeler
let movedCache = { view: null, list: [] };
function movedShapes() {
  const v = store.view();
  if (movedCache.view === v) return movedCache.list;
  const list = (v.items || []).filter((it) => it.type === 'polygon' && it.kind === 'state' && it.geometry).map((it) => ({ id: it.id, geom: it.geometry, state: true })).reverse();
  for (const code of Object.keys(v.countries || {})) {
    if (isProvinceCode(code)) continue;
    const ov = countryView(code);
    const base = features.get(code);
    if (ov && (ov.hidden || ov.geometry)) list.push({ id: code, geom: ov.hidden ? null : ov.geometry, base: base ? base.geometry : null });
  }
  movedCache = { view: v, list };
  return list;
}
const boxOf = (geom) => { let b = bboxCache.get(geom); if (!b) { b = turf.bbox(geom); bboxCache.set(geom, b); } return b; };
const meets = (geom, b) => { const a = geom && boxOf(geom); return !!a && a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1]; };
const shareCache = new Map(); // il -> { near, places, points, owner }

// Ilin izleyicinin gordugu bugunku sahibi: kayittaki sahip; yoksa topraginin cogunu tutan (SPEC-v46 3.6, province-owner.js)
export function provinceOwner(code) {
  const rec = recordedOwner(code);
  const f = provFeatures.get(code);
  if (!store || !f || !loaded || isOwnerValue((countryView(code) || {}).owner)) return rec;
  const box = boxOf(f.geometry);
  const near = movedShapes().filter((x) => meets(x.geom, box) || meets(x.base, box));
  if (!near.length) return rec;
  const places = placesNow();
  const was = shareCache.get(code);
  const same = was && was.places === places;
  if (same && was.rec === rec && was.near.length === near.length && was.near.every((x, i) => x.id === near[i].id && x.geom === near[i].geom)) return was.owner;
  const has = (g, x, y) => geomHasPoint(g, y, x);
  const points = same ? was.points : provincePoints(f.geometry, box, places, has);
  const home = rec && !isItemOwner(rec) && !isCountryRemoved(rec) ? effectiveCountryGeometry(rec) : null;
  const at = (x, y) => {
    const st = near.find((n) => n.state && has(n.geom, x, y));
    if (st) return st.id;
    if (home && has(home, x, y)) return rec;
    return (near.find((n) => !n.state && n.geom && has(n.geom, x, y)) || { id: '' }).id;
  };
  const owner = majorityOwner(points, at) ?? rec;
  shareCache.set(code, { rec, near, places, points, owner });
  return owner;
}

// Kayit yalniz sahiplik tasiyor (ad, aciklama, renk, gizleme yok): il bu kayit yuzunden cizilmez, sahibinin il
// sinirlari aciksa cizilir (aktarilan il yeni sahibinin il katmaniyla)
function ownerOnly(ov) {
  return !!ov && !!ov.owner && !ov.hidden && !ov.name && !ov.nameEn && !ov.description && !ov.descriptionEn && isNeutralStyle(ov.style);
}

// Veri dosyasinda Turkcesi eksik kalan adlar (genel denetim deneyim D-14); veri duzelince bu tablo bosaltilabilir
const NAME_TR_FIX = { IOA: 'Avustralya Hint Okyanusu Toprakları', ALD: 'Åland Adaları' };

export function trNameOf(code, p = {}) {
  return NAME_TR_FIX[code] || p.nameTr || p.name || '';
}

// Natural Earth adi etkin dile gore: TR = properties.nameTr, EN = properties.name
export function getOriginalName(code) {
  if (isProvinceCode(code)) return provinceOriginalName(provFeatures.get(code), getLang()) || code;
  const f = features.get(code);
  if (!f) return code;
  const p = f.properties || {};
  return (getLang() === 'en' ? p.name || p.nameTr : trNameOf(code, p)) || code;
}

// ---------------------------------------------------------------- cizim

// SPEC-v30: 180. meridyende yirtilmaz. Poligon saklanan geometrisiyle degil, cizim parcalariyla cizilir (world-seam.js
// seamPieces: 180'de kesilmis halkalar dikissiz birlesik, Antarktika uc kopyanin birlesimi). Her parca gorunum merkezine
// en yakin dunya kopyasina kaydirilir; ayni parcanin oteki kopyasi yalniz (dolgulu) gorunen alana giriyorsa eklenir.
// moveend'de yalniz kaydirmasi degisen poligon yeniden konumlanir (surukleme sirasinda hic is yok). Saklanan koordinat,
// kayit ve istek degismez; nokta sorgulari (countryAt) tiklanan boylami sarar.
const RENDER_PAD = 0.5; // canvas renderer padding ile ayni
const RENDER_PAD_MAX = 45; // derece: uzak zoomda dolgu payi siniri (zoom 3'te 253 derecelik gorunum)
const GLOW_KEY = ' glow'; // secim parlamasinin yerlesim kaydi (ulke kodu bosluk icermez)
const placed = new Map(); // code -> { geom, pieces, codes: Int32Array }
const pieceLL = new WeakMap(); // parca -> Map(kaydirma -> LatLng halkalari)
let frame = null; // son moveend'deki gorunum cercevesi
let seamLast = { ms: 0, changed: 0, at: 0 };

function currentFrame() {
  if (frame) return frame;
  try {
    frame = viewFrameOf(map, RENDER_PAD, RENDER_PAD_MAX);
  } catch {
    return { center: 0, west: NaN, east: NaN }; // harita henuz konumlanmadi
  }
  return frame;
}

// Parcanin bir kopyasinin LatLng halkalari (kapanis noktasi yok, Leaflet poligonu gibi). Diziler onbellekte ve degismez:
// asagidaki SeamPolygon onlari kopyalamadan tutar ve izdusumunu dizi kimligine gore saklar.
function pieceLatLngs(piece, shift) {
  let m = pieceLL.get(piece);
  if (!m) { m = new Map(); pieceLL.set(piece, m); }
  let ll = m.get(shift);
  if (!ll) {
    ll = piece.rings.map((r) => {
      const n = r.length > 1 && r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1] ? r.length - 1 : r.length;
      const out = new Array(n);
      for (let i = 0; i < n; i++) out[i] = L.latLng(r[i][1], r[i][0] + shift);
      return out;
    });
    m.set(shift, ll);
  }
  return ll;
}

// Ulke/il poligonu: L.Polygon'un iki ic adimi onbellekli (moveend'de kopyasi degisen poligon icin trigonometri yok).
// _convertLatLngs: cizim dizileri zaten LatLng ve kapanis noktasiz; kopyalanmaz, sinir halka basina onbellekten.
// _projectLatlngs: halkanin zoom'daki mutlak piksel izdusumu (map.project, yuvarlak) halka dizisine gore onbellekte;
// katman noktasi = mutlak - pixelOrigin (Leaflet latLngToLayerPoint ile ayni sonuc). Ulke poligonlari pmIgnore:
// Geoman bu dizilere dokunmaz.
const ringBounds = new WeakMap(); // LatLng halkasi -> LatLngBounds
const ringProj = new WeakMap(); // LatLng halkasi -> { z, xs, ys, minX, minY, maxX, maxY }
function convertOwn(latlngs) {
  if (latlngs.length && latlngs[0] instanceof L.LatLng) {
    let b = ringBounds.get(latlngs);
    if (!b) { b = L.latLngBounds(latlngs); ringBounds.set(latlngs, b); }
    if (b.isValid()) this._bounds.extend(b);
    return latlngs;
  }
  for (const x of latlngs) convertOwn.call(this, x);
  return latlngs;
}
function projectCached(latlngs, result, pxBounds) {
  if (!(latlngs.length && latlngs[0] instanceof L.LatLng)) {
    for (const x of latlngs) projectCached.call(this, x, result, pxBounds);
    return;
  }
  const m = this._map;
  const z = m.getZoom();
  let c = ringProj.get(latlngs);
  if (!c || c.z !== z) {
    const n = latlngs.length;
    const xs = new Float64Array(n);
    const ys = new Float64Array(n);
    let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
    for (let i = 0; i < n; i++) {
      const p = m.project(latlngs[i], z)._round();
      xs[i] = p.x; ys[i] = p.y;
      if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y; if (p.y > maxY) maxY = p.y;
    }
    c = { z, xs, ys, minX, minY, maxX, maxY };
    ringProj.set(latlngs, c);
  }
  const o = m.getPixelOrigin();
  const n = c.xs.length;
  const ring = new Array(n);
  for (let i = 0; i < n; i++) ring[i] = new L.Point(c.xs[i] - o.x, c.ys[i] - o.y);
  pxBounds.extend(new L.Point(c.minX - o.x, c.minY - o.y));
  pxBounds.extend(new L.Point(c.maxX - o.x, c.maxY - o.y));
  result.push(ring);
}
let SeamPolygon;
function seamPolygon(latlngs, options) {
  if (SeamPolygon === undefined) {
    SeamPolygon = L.Polygon && typeof L.Polygon.extend === 'function'
      ? L.Polygon.extend({ _convertLatLngs: convertOwn, _projectLatlngs: projectCached })
      : null;
  }
  return SeamPolygon ? new SeamPolygon(latlngs, options) : L.polygon(latlngs, options);
}

// Geometrinin bu gorunumdeki cizim koordinatlari; onceki yerlesimle ayniysa (ayni geometri, ayni kaydirmalar) null
function placement(key, geom, force = false) {
  const f = currentFrame();
  const prev = placed.get(key);
  const pieces = seamPieces(geom);
  const codes = new Int32Array(pieces.length);
  const keep = !!prev && prev.geom === geom && prev.pieces === pieces;
  let same = keep && !force;
  for (let k = 0; k < pieces.length; k++) {
    codes[k] = nextShiftCode(pieces[k], f, keep ? prev.codes[k] : undefined);
    if (same && prev.codes[k] !== codes[k]) same = false;
  }
  if (same) return null;
  placed.set(key, { geom, pieces, codes });
  const out = [];
  pieces.forEach((p, k) => { for (const s of shiftsOfCode(codes[k])) out.push(pieceLatLngs(p, s)); });
  return out;
}

// moveend: gorunum cercevesi yenilenir, kaydirmasi degisen poligonlar (ve parlama) yeniden konumlanir
function onViewMoved() {
  frame = null;
  if (!loaded) return;
  const t0 = performance.now();
  let changed = 0;
  for (const [code, poly] of polys) {
    const st = placed.get(code);
    if (!st) continue;
    const ll = placement(code, st.geom);
    if (ll) { poly.setLatLngs(ll); changed++; }
  }
  if (selGlow) {
    const st = placed.get(GLOW_KEY);
    const ll = st ? placement(GLOW_KEY, st.geom) : null;
    if (ll) selGlow.layer.setLatLngs(ll);
  }
  seamLast = { ms: Math.round((performance.now() - t0) * 100) / 100, changed, at: Date.now() };
}

// Surukleme ici denetim (world-jump.js): su anki gorunum cercevesinde kopyasi degisecek poligon ya da parlama var mi.
// Yan etkisiz: yerlesim kaydina ve onbellekli cerceveye dokunmaz.
export function seamNeedsReshift() {
  if (!loaded) return false;
  let f;
  try { f = viewFrameOf(map, RENDER_PAD, RENDER_PAD_MAX); } catch { return false; }
  const differs = (st) => {
    for (let k = 0; k < st.pieces.length; k++) if (nextShiftCode(st.pieces[k], f, st.codes[k]) !== st.codes[k]) return true;
    return false;
  };
  for (const code of polys.keys()) {
    const st = placed.get(code);
    if (st && differs(st)) return true;
  }
  const g = selGlow ? placed.get(GLOW_KEY) : null;
  return !!g && differs(g);
}

// Olcum ve testler icin (countries.js giris dosyasindan gecmez)
export function seamDebug() {
  let pieces = 0;
  for (const [key, st] of placed) if (key !== GLOW_KEY) pieces += st.pieces.length;
  return { lastMs: seamLast.ms, lastChanged: seamLast.changed, placed: placed.size, pieces, frame: currentFrame(), glow: selGlow ? selGlow.layer : null, stitch: seamStats() };
}

// Ulke degisikligi stili ColorSpec'tir: dolgu color (desenli olabilir), kontur border
export function resolvedOverrideColors(s) {
  return s ? resolveColors(s, store.view().palette || []) : null;
}

function styleFromOverride(s, rc, base = baseStyle) {
  // notr stil taban ulke gibi cizilir (tema renginde ince sinir): taslak tasiyan herkese acik degisiklik delegenin
  // haritasini degistirmesin (Y-7). Ilde taban, ilin ince kesikli cizgisidir (v19).
  if (!s || !rc || (!s.paletteId && isNeutralStyle(s))) return { ...base };
  const kind = areaPatternKind(rc.pattern);
  return {
    color: rc.border,
    weight: Number.isFinite(s.weight) ? s.weight : base.weight,
    opacity: Number.isFinite(s.opacity) ? s.opacity : base.opacity,
    fill: true,
    // canvas renderer: fillStyle olarak CanvasPattern verilir
    fillColor: kind && rc.color2 ? canvasPatternFill(kind, rc.color, rc.color2) : rc.color,
    fillOpacity: Math.max(0.001, Number.isFinite(s.fillOpacity) ? s.fillOpacity : 0),
    dashArray: s.dashArray || null,
  };
}

function makePoly(code, geometry) {
  const poly = seamPolygon(placement(code, geometry, true), {
    ...(isProvinceCode(code) ? provinceBaseStyle(baseStyle) : baseStyle), pane: 'zCountries', renderer, pmIgnore: true, snapIgnore: true, bubblingMouseEvents: true,
  });
  poly.on('click', (e) => onCountryClick(e, code));
  polys.set(code, poly);
  group.addLayer(poly);
  return poly;
}

// Il haritada cizilir mi (shared/admin1.js provinceShown): ulkesinin il sinirlari aciksa, ya da etkin (gorunur,
// katmani acik) bir degisikligi varsa. Gizlenen il hic cizilmez.
// Devlete gecen ilin sinirlari, geldigi ulkenin il sinirlari aciksa cizilir (devletin kendi ayari yok)
const gridOwner = (code) => { const o = recordedOwner(code); return isItemOwner(o) ? provinceCountry(code) : o; };
function provinceVisible(code, ov) {
  return provinceShown(code, { open: provOpen, override: ov, owner: gridOwner(code), bare: ownerOnly(ov) });
}

function dropPoly(code) {
  const poly = polys.get(code);
  if (!poly) return;
  if (group.hasLayer(poly)) group.removeLayer(poly);
  polys.delete(code);
  applied.delete(code);
  placed.delete(code);
  if (selGlow && selGlow.code === code) dropSelectionGlow();
  const e = clShown.get(code);
  if (e) leaveCountryLabel(code, e);
}

// Iller ulkelerin ustunde kalir (canvas cizim sirasi = tik sirasi): ulke one alininca ya da yeniden eklenince iller
// yeniden one alinir; secili il en ustte kalir.
let raiseRaf = 0;
function raiseProvinces() {
  if (raiseRaf || !provFeatures.size) return;
  raiseRaf = requestAnimationFrame(() => {
    raiseRaf = 0;
    for (const [code, poly] of polys) if (isProvinceCode(code) && group.hasLayer(poly)) poly.bringToFront();
    const sel = selectedCountryCode();
    if (sel && isProvinceCode(sel) && polys.has(sel) && group.hasLayer(polys.get(sel))) {
      if (selGlow && selGlow.code === sel) selGlow.layer.bringToFront();
      polys.get(sel).bringToFront();
    }
  });
}

// Natural Earth'te olmayan kodlu degisiklik (geometrili) icin cokuntu: yine de ciz
export function ensurePoly(code) {
  if (polys.has(code)) return polys.get(code);
  const ov = countryView(code);
  if (ov && ov.geometry) return makePoly(code, ov.geometry);
  return null;
}

export function applyCountry(code, force = false) {
  const prov = isProvinceCode(code);
  const f = prov ? provFeatures.get(code) : features.get(code);
  const ov = activeOverride(code);
  if (prov && (!f || !provinceVisible(code, ov))) { dropPoly(code); return; }
  const poly = f ? (polys.get(code) || (prov ? makePoly(code, f.geometry) : null)) : ensurePoly(code);
  if (!poly) return;
  const base0 = prov ? provinceBaseStyle(baseStyle) : baseStyle;
  const selected = selectedCountryCode() === code;
  const rc = ov ? resolvedOverrideColors(ov.style) : null;
  // renk etiketi degisince ayni degisiklik nesnesi farkli renge cozulur: imzaya katilir
  const colorSig = rc ? `${rc.color}|${rc.color2}|${rc.pattern}|${rc.border}` : '';
  const prev = applied.get(code);
  const base = baseStyle.color;
  if (!force && prev && prev.ov === ov && prev.selected === selected && prev.colorSig === colorSig && prev.base === base) return;

  const baseGeom = f ? f.geometry : null;
  const geom = (ov && ov.geometry) || baseGeom;
  const prevGeom = prev ? ((prev.ov && prev.ov.geometry) || baseGeom) : baseGeom;
  const editingThis = borderEdit && borderEdit.code === code;
  if (geom && (force || geom !== prevGeom) && !editingThis) {
    const ll = placement(code, geom, force);
    if (ll) poly.setLatLngs(ll);
  }

  // Kaldirilan (ilhak edilen / birlestirilen) ulke hic cizilmez, Kriz Masasi dahil (SPEC-v4 5). Geri getirmek icin
  // sol paneldeki Ulkeler listesi ve inspector'daki "Haritadan kaldir" kutusu yeter.
  const hide = !!(ov && ov.hidden);
  if (hide && group.hasLayer(poly)) group.removeLayer(poly);
  if (!hide && !group.hasLayer(poly)) { group.addLayer(poly); if (!prov) raiseProvinces(); }

  let st = ov ? styleFromOverride(ov.style, rc, base0) : { ...base0 };
  if (selected) st = { ...st, ...SELECTED_STYLE };
  poly.setStyle(st);
  if (selected && !hide && geom) showSelectionGlow(code, geom, st.color);
  else if (selGlow && selGlow.code === code) dropSelectionGlow();
  if (selected && !hide) {
    if (selGlow) selGlow.layer.bringToFront();
    poly.bringToFront();
    if (!prov) raiseProvinces();
  }

  applied.set(code, { ov, selected, colorSig, base });
  scheduleCountryLabels();
}

// Parlama ulkeyle ayni cizim parcalarini ve kaydirmalari kullanir (SPEC-v30: dikissiz, ayni kopyada)
function showSelectionGlow(code, geom, color) {
  if (selGlow && selGlow.code !== code) dropSelectionGlow();
  if (!selGlow) {
    const layer = seamPolygon(placement(GLOW_KEY, geom, true), {
      pane: 'zCountries', renderer, interactive: false, fill: false, pmIgnore: true, snapIgnore: true, lineJoin: 'round',
    });
    group.addLayer(layer);
    selGlow = { code, geom, layer };
  } else if (selGlow.geom !== geom) {
    const ll = placement(GLOW_KEY, geom, true);
    if (ll) selGlow.layer.setLatLngs(ll);
    selGlow.geom = geom;
  }
  selGlow.layer.setStyle({ color, ...SELECTED_GLOW });
}

function dropSelectionGlow() {
  if (!selGlow) return;
  group.removeLayer(selGlow.layer);
  selGlow = null;
  placed.delete(GLOW_KEY);
}

function applyAll(force = false) {
  if (!loaded) return;
  const codes = new Set([...features.keys(), ...Object.keys(store.view().countries || {}), ...provFeatures.keys()]);
  // view'dan dusen, Natural Earth disi cokuntu poligonlari kaldir (ili applyCountry kaldirir)
  for (const code of polys.keys()) {
    if (isProvinceCode(code)) { if (!codes.has(code)) dropPoly(code); continue; }
    if (!features.has(code) && !store.view().countries[code]) {
      group.removeLayer(polys.get(code));
      polys.delete(code);
      applied.delete(code);
      placed.delete(code);
    }
  }
  for (const code of codes) applyCountry(code, force);
  scheduleCountryLabels();
  dropRemovedSelection();
}

function onChange(detail) {
  if (!loaded) return;
  if (!detail || detail.full || detail.layers || detail.palette) { syncAdmin1(false); applyAll(); return; }
  if (detail.session && syncAdmin1(true)) return;
  const c = detail.countries || { upsert: [], remove: [] };
  for (const code of [...(c.upsert || []), ...(c.remove || [])]) {
    if (isProvinceCode(code)) requestAdmin1(provinceCountry(code));
    applyCountry(code);
  }
  dropRemovedSelection();
}

// ---------------------------------------------------------------- il / vilayet katmani (v19)

const admin1Loading = new Set();
const admin1Stats = new Map(); // ulke -> { n, fetchMs, applyMs }

// Izleyicinin gorunumune gore acik ulkeler ve yuklenecek il dosyalari. Acik kume degistiyse butun ulke katmani
// yeniden uygulanir (apply true ise burada). Donus: yeniden uygulandi mi.
function syncAdmin1(apply) {
  if (!loaded || !store) return false;
  const v = store.view();
  const settings = (v.session && v.session.settings) || {};
  const open = new Set(Object.keys(normalizeAdmin1Setting(settings.admin1)));
  for (const adm0 of admin1CountriesToLoad(settings, v.countries)) requestAdmin1(adm0);
  // v29: tabani degisen komitede (yeni taban) taban sahipleri degisir: iller yeniden cizilir
  const sig = `${[...open].sort().join(',')}|${isIlBase(settings) ? 'il' : ''}`;
  if (sig === provSig) return false;
  provOpen = open;
  provSig = sig;
  if (apply) applyAll();
  store.emit('admin1Changed', { open: [...open] });
  return apply;
}

function requestAdmin1(adm0) {
  if (!adm0 || provByCountry.has(adm0) || admin1Loading.has(adm0)) return;
  admin1Loading.add(adm0);
  const t0 = performance.now();
  const s = store && store.raw && store.raw.session ? store.raw.session.settings : null;
  loadAdmin1Country(adm0, globalThis.fetch, s).then((list) => {
    const t1 = performance.now();
    provByCountry.set(adm0, list.map((f) => f.id));
    for (const f of list) provFeatures.set(f.id, f);
    applyAll();
    admin1Stats.set(adm0, { n: list.length, fetchMs: Math.round(t1 - t0), applyMs: Math.round((performance.now() - t1) * 10) / 10 });
    store.emit('admin1Loaded', adm0);
  }).catch((e) => {
    console.error('[countries] il sinirlari yuklenemedi', adm0, e);
    ctx.ui.toast(t('İl sınırları yüklenemedi ({code}): {msg}', 'Province borders could not be loaded ({code}): {msg}', { code: adm0, msg: ctx.ui.errorMessage(e) }), 'error', 6000);
  }).finally(() => admin1Loading.delete(adm0));
}

// Ulke panelindeki "Il sinirlari" secimi icin: ulkenin il sayisi (dizin yuklenmediyse yukler; o zaman null doner ve
// yuklenince 'admin1Loaded' yayinlanir)
export function admin1Count(code) {
  if (isProvinceCode(code)) return 0;
  const s = store && store.raw && store.raw.session ? store.raw.session.settings : null;
  const n = admin1CountOf(code, s);
  if (n === null) {
    loadAdmin1Index(globalThis.fetch, s).then(() => store.emit('admin1Loaded', '')).catch((e) => console.warn('[countries] il dizini', e));
    return n;
  }
  return n + ownedProvinceShift(code);
}

// v29: ulkenin bugun sahip oldugu il sayisi dosyasindakinden farkli olabilir: yeni tabanin sahiplik istisnalari (yetim
// birimler: KAB KAZ'da, ESB/WSB CYP'de) ve aktarilan iller (kayittaki owner). Dosya indirmeden, tablo ve kayitlardan hesaplanir.
function ownedProvinceShift(code) {
  const settings = viewSettings();
  let d = 0;
  if (isIlBase(settings)) {
    for (const [p, owner] of Object.entries(BASE_OWNER_PROVINCES)) {
      if (provinceCountry(p) === code) d--;
      if (owner === code) d++;
    }
  }
  for (const [p, ov] of Object.entries(store.view().countries || {})) {
    if (!isProvinceCode(p)) continue;
    const owner = ownerOf(p, countryView(p) || ov, settings);
    const base = ownerOf(p, null, settings);
    if (owner === base) continue;
    if (base === code) d--;
    if (owner === code) d++;
  }
  // elle sahip yazilmadan el degistirenler (bolme, cizilen devlet): yalniz yuklu il dosyalarinda bilinir
  if (movedShapes().length) for (const p of provFeatures.keys()) {
    const [was, now] = [recordedOwner(p), provinceOwner(p)];
    if (was !== now) d += (now === code) - (was === code);
  }
  return d;
}

// Kriz Masasinin ham ayarindaki kip ('' | 'admin' | 'public')
export function admin1Mode(code) {
  return admin1ModeOf(store && store.raw.session ? store.raw.session.settings : null, code);
}

export async function setAdmin1Mode(code, mode) {
  if (!isFullAdmin() || isProvinceCode(code)) return false;
  const patch = admin1Patch(store.raw.session ? store.raw.session.settings : null, code, mode);
  const name = getCountryName(code);
  const msg = mode === 'public'
    ? t('{name} il sınırları herkesin haritasında', "{name}'s province borders are on everyone's map", { name })
    : mode === 'admin'
      ? t('{name} il sınırları yalnız Kriz Masasında', "{name}'s province borders are shown to the Crisis Staff only", { name })
      : t('{name} il sınırları kapatıldı (boyanmış iller kalır)', "{name}'s province borders were closed (painted provinces stay)", { name });
  const r = await ctx.ui.guard(ctx.op('session:update', { patch }), msg);
  return r !== undefined;
}

// Il secimi ulkeye doner (il panelindeki "Ulkeyi sec"). v29: ilin bugunku sahibi; devlete verilmis ilde devlet ogesi
export function selectProvinceCountry(code) {
  const c = provinceOwner(code);
  if (c && isItemOwner(c)) store.select({ kind: 'item', id: c });
  else if (c) store.select({ kind: 'country', id: c });
}

// v29 il aktarma (public/js/province-transfer-ui.js): yuklu il dosyalari ve tembel yukleme. Liste ve nokta aramasi
// yalniz yuklu illerde yapilir; ulkenin dosyasi istenince yuklenir (yuklenince 'admin1Loaded').
export function loadedProvinces(adm0) {
  const ids = provByCountry.get(adm0);
  return ids ? ids.map((id) => provFeatures.get(id)).filter(Boolean) : null;
}

export function provinceFeature(code) {
  return provFeatures.get(code) || null;
}

export function ensureAdmin1(adm0) {
  if (provByCountry.has(adm0)) return Promise.resolve(loadedProvinces(adm0));
  requestAdmin1(adm0);
  return new Promise((resolve) => {
    const off = store.on('admin1Loaded', (a) => {
      if (a !== adm0 && !provByCountry.has(adm0)) return;
      off();
      resolve(loadedProvinces(adm0));
    });
    // yukleme hatasi: requestAdmin1 bildirir; bekleyen cagri bos liste alir
    const iv = setInterval(() => {
      if (provByCountry.has(adm0)) { clearInterval(iv); off(); resolve(loadedProvinces(adm0)); }
      else if (!admin1Loading.has(adm0)) { clearInterval(iv); off(); resolve([]); }
    }, 250);
  });
}

export function allLoadedProvinces() {
  return [...provFeatures.values()];
}

// Olcum ve testler icin
export function admin1Debug() {
  let shown = 0;
  for (const [code, poly] of polys) if (isProvinceCode(code) && group.hasLayer(poly)) shown++;
  return { open: [...provOpen], loaded: [...provByCountry.keys()], features: provFeatures.size, shown, stats: Object.fromEntries(admin1Stats) };
}

// Kaldirilan (etkin halde gizli) ulke secili kalamaz (SPEC-v4 6): kaldirilinca ya da baska bir yoldan (liste, arama)
// secilmeye calisilinca secim birakilir.
function dropRemovedSelection() {
  const code = selectedCountryCode();
  if (code && isCountryRemoved(code)) store.select(null);
}

let lastSelected = null;
function onSelection() {
  if (!loaded) return;
  const code = selectedCountryCode();
  if (code && isCountryRemoved(code)) { store.select(null); return; }
  if (lastSelected && lastSelected !== code) applyCountry(lastSelected);
  if (code) applyCountry(code);
  lastSelected = code;
}

// Sinir rengi altligin acik/koyu olusuna gore CSS degiskeninden okunur; degisince butun ulkeler yeniden boyanir
export function refreshBaseStyle() {
  const pane = map && map.getPane(CL_PANE);
  if (!pane) return;
  const cs = getComputedStyle(pane);
  const color = cs.getPropertyValue('--zm-cl-border').trim() || BASE_STYLE.color;
  const weight = Number.parseFloat(cs.getPropertyValue('--zm-cl-border-w')) || BASE_STYLE.weight;
  if (color === baseStyle.color && weight === baseStyle.weight) return;
  baseStyle = { ...BASE_STYLE, color, weight, opacity: 1, fillColor: color };
  if (loaded) applyAll();
}

// SPEC-v33 3.2: sinir rengi yalniz altlik/tema siniflari degisince yeniden okunur (leaflet-dragging gibi gecici
// siniflar zorunlu stil okumasi yaptirmasin; surukleme basinda ve sonunda 80-350 ms)
export function watchBaseStyle() {
  return watchBodyClasses(() => refreshBaseStyle());
}

// ---------------------------------------------------------------- tiklama

function onCountryClick(e, code) {
  const tool = store.tool;
  if (tool === 'select') {
    L.DomEvent.stopPropagation(e);
    // SPEC-v25 7.1, 7.4: secim bekleyen kip ya da coklu secim kipi acikken ulke secilmez
    if (store.swallowMapClick(e)) return;
    // SPEC-v16 3.1: ulke coklu secime girmez; Shift+tik coklu secimi bozmaz
    if (e.originalEvent && e.originalEvent.shiftKey && store.hasMulti()) return;
    store.select({ kind: 'country', id: code });
  } else if (tool === 'merge') {
    L.DomEvent.stopPropagation(e);
    if (isProvinceCode(code)) {
      ctx.ui.toast(t('İller birleştirilemez; il sınırlarını kapatıp ülkeyi seçin', 'Provinces cannot be merged; close the province borders and select the country'), 'error');
      return;
    }
    store.emit('mapPick', { kind: 'country', id: code });
  }
  // diger araclarda tik haritaya gecer (cizim araclari)
}

// Noktadaki gorunur ulke (ust uste binen ogeler tiki yakaladiginda birlestirme icin). SPEC-v30: poligon gorunum
// kopyasina kaydirilmis cizilir; tiklanan boylam -180..180'e sarilip saklanan geometriye bakilir (saklama cercevesi
// disina tasan geometri icin +-360 de denenir).
const bboxCache = new WeakMap();
function geomHasPoint(geom, lat, lng) {
  let b = bboxCache.get(geom);
  if (!b) { b = turf.bbox(geom); bboxCache.set(geom, b); }
  if (lat < b[1] || lat > b[3]) return false;
  for (const s of [0, 360, -360]) {
    const x = lng + s;
    if (x < b[0] || x > b[2]) continue;
    if (turf.booleanPointInPolygon([x, lat], geom)) return true;
  }
  return false;
}

export function countryAt(latlng) {
  if (!loaded) return null;
  const lng = wrapLng(latlng.lng);
  let found = null;
  for (const code of polys.keys()) {
    if (isProvinceCode(code)) continue; // il ulke degildir (sag tik menusu, birlestirme hedefi)
    const ov = activeOverride(code);
    if (ov && ov.hidden) continue;
    const poly = polys.get(code);
    if (!group.hasLayer(poly)) continue;
    const geom = (ov && ov.geometry) || (features.get(code) && features.get(code).geometry) || (countryView(code) || {}).geometry;
    if (!geom) continue;
    try {
      if (geomHasPoint(geom, latlng.lat, lng)) { found = code; break; }
    } catch { /* gecersiz geometri atlanir */ }
  }
  return found;
}

function onMapClickForMerge(e) {
  if (store.tool !== 'merge') return;
  const code = countryAt(e.latlng);
  if (code) store.emit('mapPick', { kind: 'country', id: code });
}

// Once secim: sag panel acilir, odaklama panelin kapladigi alani dolgu olarak hesaba katar (D-6)
export function focusCountry(code) {
  if (isCountryRemoved(code)) return;
  store.select({ kind: 'country', id: code });
  afterPanel(ctx, () => {
    const b = countryFocusBounds(code);
    if (b) map.flyToBounds(b, { padding: [40, 40], maxZoom: 8, duration: 0.8 });
  });
}

// ---------------------------------------------------------------- odaklama (D-6)

// Antimeridyeni gecen ulkenin (RUS, FJI, USA) siniri: parcalarin bir yanini 360 derece kaydirarak en dar boylam
// araligi secilir. Rusya'da Cukotka -180..-169 yerine 180..191 olur; sinir -180..180 (z2, dunya) yerine 19..191.
export function geometryFocusBounds(geom) {
  const boxes = polygonsOf(geom).map((p) => {
    let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
    for (const [x, y] of p[0] || []) {
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
    return [minX, minY, maxX, maxY];
  }).filter((b) => Number.isFinite(b[0]));
  if (!boxes.length) return null;
  let best = null;
  for (const shift of [0, 360, -360]) {
    let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
    for (const b of boxes) {
      const c = (b[0] + b[2]) / 2;
      const d = shift > 0 && c < 0 ? shift : shift < 0 && c > 0 ? shift : 0;
      minX = Math.min(minX, b[0] + d); maxX = Math.max(maxX, b[2] + d);
      minY = Math.min(minY, b[1]); maxY = Math.max(maxY, b[3]);
    }
    if (!best || maxX - minX < best[2] - best[0] - 1e-9) best = [minX, minY, maxX, maxY];
  }
  return L.latLngBounds([best[1], best[0]], [best[3], best[2]]);
}

export function countryFocusBounds(code) {
  const geom = effectiveCountryGeometry(code);
  return geom ? geometryFocusBounds(mainlandOf(geom)) : null; // uzak denizasiri parca haritayi dunyaya acmaz
}

// Odagin kenar dolgusu: her kenarda cagiranin istedigi ile yuzen panellerin (ve az bir boslugun) buyugu; ikisi toplanmaz, yoksa pencerenin
// payini kendisi veren cagri (Il aktar) haritaya yer birakmaz ve harita dunyaya uzaklasirdi (SPEC-v46 O18). Yer yine de kalmiyorsa iki
// kenarin payi ayni oranda kisilir. over: { left, top, right, bottom }, size: haritanin olcusu
const FOCUS_GAP = 24;
const FOCUS_ROOM = 200;
export function focusPadding(over, options, size) {
  const toPt = (v) => (v === undefined || v === null ? L.point(0, 0) : L.point(v));
  const [tl, br] = [toPt(options.paddingTopLeft || options.padding), toPt(options.paddingBottomRight || options.padding)];
  const side = (own, pad) => Math.max(own, pad ? pad + FOCUS_GAP : 0);
  const fit = (a, b, all) => { const k = Math.min(1, Math.max(0, all - Math.min(FOCUS_ROOM, all / 2)) / Math.max(1, a + b)); return [a * k, b * k]; };
  const [left, right] = fit(side(tl.x, over.left), side(br.x, over.right), size.x);
  const [top, bottom] = fit(side(tl.y, over.top), side(br.y, over.bottom), size.y);
  return { paddingTopLeft: L.point(left, top), paddingBottomRight: L.point(right, bottom) };
}

// Odak cagrilarinin hepsi (sol panel, gunluk, lejant, "Haritada goster") haritanin flyToBounds/fitBounds'una
// gider; bu dosyalar D'nin degil. Iki yontem burada sarilir: kenar dolgusu focusPadding ile bulunur ve
// dunyayi kaplayan (-180..180) bir sinir secili ulkeninse antimeridyene gore daraltilir.
function installFocusPadding() {
  if (map.__zmFocusPadding) return;
  map.__zmFocusPadding = true;
  const adjust = (bounds, options = {}) => {
    let b = L.latLngBounds(bounds);
    const s = store.selection;
    if (b.isValid() && b.getEast() - b.getWest() > 300 && s && s.kind === 'country') {
      // yalniz sinir secili ulkenin ham siniriysa (or. sol panelden ulke secimi); baska odaklara dokunulmaz
      const full = effectiveCountryGeometry(s.id);
      const near = (x, y) => Math.abs(x - y) < 1e-6;
      for (const geom of full ? new Set([full, mainlandOf(full)]) : []) {
        const raw = turf.bbox(geom);
        if (!near(raw[0], b.getWest()) || !near(raw[2], b.getEast()) || !near(raw[1], b.getSouth()) || !near(raw[3], b.getNorth())) continue;
        const narrow = geometryFocusBounds(geom);
        if (narrow && narrow.getEast() - narrow.getWest() < b.getEast() - b.getWest()) b = narrow;
        break;
      }
    }
    const opts = { ...options, ...focusPadding(overlayPadding(), options, map.getSize()) };
    delete opts.padding;
    return [b, opts];
  };
  const fly = map.flyToBounds.bind(map);
  const fit = map.fitBounds.bind(map);
  map.flyToBounds = (bounds, options) => fly(...adjust(bounds, options));
  map.fitBounds = (bounds, options) => fit(...adjust(bounds, options));
}

// ---------------------------------------------------------------- acilis

// SPEC-v29 2.2: komitenin sinir tabani (settings.borderBase, shared/border-base.js) hangi TEK ulke dosyasinin
// yuklenecegini soyler: 'il' -> countries-il.geojson (ulke = illerinin birlesimi), yoksa countries-50m.geojson. Iki dosya
// ayni anda yuklenmez. Taban degisince (gecirme, geri al) yeni dosya indirilir ve ulke cizimi onunla yenilenir.
let baseKey = null; // yuklu taban ('' eski, 'il'); null: henuz yuklenmedi
let baseLoading = null; // indirilmekte olan taban
let baseStats = null; // { base, fetchMs, applyMs, features, points } (olcum ve testler icin)

function wantedBorderBase() {
  const s = store && store.raw && store.raw.session ? store.raw.session.settings : null;
  return mapSetOf(s) || borderBaseOf(s);
}

async function fetchBorderBase(base) {
  let res;
  try {
    // Once kisa hali (yari boyut, ayni sayilar); verilmezse dosyanin kendisi
    const url = MAP_SET_FILES[base] ?? BORDER_BASE_FILES[base];
    for (const u of [url.replace(/\.geojson$/, '.pack.json'), url]) {
      res = await fetch(asset(u));
      if (res.ok) break;
    }
  } catch {
    // tarayicinin "Failed to fetch" metni yerine kendi iki dilli mesajimiz (B O-4)
    throw new Error(t('sunucuya ulaşılamadı', 'could not reach the server'));
  }
  if (!res.ok) throw new Error(t('sunucu {status} döndürdü', 'the server returned {status}', { status: res.status }));
  const data = await res.json();
  const gj = data.scale ? unpackCollection(data) : data;
  const out = new Map();
  let synth = 0;
  for (const f of gj.features || []) {
    // co/50m files carry id/code; owner sets such as carthagerome only carry name, so derive a
    // stable code from feature order (static file, stable across reloads)
    const code = f.id || (f.properties && f.properties.code) || (base && `${base}-${++synth}`);
    if (!code || !f.geometry) continue;
    out.set(code, f);
  }
  return out;
}

// features yalniz buradan, yalniz indirilen statik dosyanin nesneleriyle yazilir (komite durumu karismaz; cevrimdisi
// altligin karasi bunu okur, test/v17-altlik-kara.test.js)
function putBaseFeatures(next) {
  for (const [code, f] of next) features.set(code, f);
}

function countPoints(map0) {
  let n = 0;
  for (const f of map0.values()) for (const rings of polygonsOf(f.geometry)) for (const r of rings) n += r.length;
  return n;
}

async function load() {
  const base = wantedBorderBase();
  baseLoading = base;
  const t0 = performance.now();
  try {
    const next = await fetchBorderBase(base);
    const t1 = performance.now();
    putBaseFeatures(next);
    for (const [code, f] of features) makePoly(code, f.geometry);
    baseKey = base;
    baseLoading = null;
    loaded = true;
    syncAdmin1(false);
    applyAll();
    scheduleCapitals();
    baseStats = { base, fetchMs: Math.round(t1 - t0), applyMs: Math.round(performance.now() - t1), features: features.size, points: countPoints(features) };
    store.emit('countriesLoaded', features.size);
    // indirme surerken taban degistiyse (gecirme, geri al) yenisine gec
    onBorderBaseChange();
  } catch (e) {
    baseLoading = null;
    if (pageLeaving()) return; // 1. gecis U-5: sayfa yenilenirken iptal edilen indirme hata degildir
    console.error('[countries] yuklenemedi', e);
    ctx.ui.toast(t('Ülke sınırları yüklenemedi: {msg}', 'Country borders could not be loaded: {msg}', { msg: ctx.ui.errorMessage(e) }), 'error', 6000);
  }
}

// Taban degisti mi (oturum ayari): ilk yukleme bitmeden beklenir, ayni taban indiriliyorsa yeniden istenmez
function onBorderBaseChange(detail) {
  if (detail && !detail.full && !detail.session) return;
  if (!loaded) return;
  const want = wantedBorderBase();
  if (want === baseKey && baseLoading === null) return;
  if (want === baseLoading) return;
  switchBorderBase(want);
}

// Yuklu ulke nesneleri yeni tabaninkilerle degisir; cizim, etiket, baskent ve secim parlamasi yeniden kurulur. Komite
// degisiklikleri (renk, ad, elle sinir) aynen uygulanir. Arada taban yine degistiyse eski indirme atilir.
async function switchBorderBase(base) {
  baseLoading = base;
  const t0 = performance.now();
  let next;
  try {
    next = await fetchBorderBase(base);
  } catch (e) {
    if (baseLoading === base) baseLoading = null;
    if (pageLeaving()) return;
    console.error('[countries] yeni taban yuklenemedi', e);
    ctx.ui.toast(t('Ülke sınırları yüklenemedi: {msg}', 'Country borders could not be loaded: {msg}', { msg: ctx.ui.errorMessage(e) }), 'error', 6000);
    return;
  }
  if (baseLoading !== base) return;
  const t1 = performance.now();
  baseLoading = null;
  for (const code of [...features.keys()]) {
    if (next.has(code)) continue;
    features.delete(code);
    const ov = countryView(code);
    if (!(ov && ov.geometry)) dropPoly(code);
  }
  putBaseFeatures(next);
  for (const [code, f] of features) if (!polys.has(code)) makePoly(code, f.geometry);
  baseKey = base;
  applyAll(true);
  raiseProvinces();
  scheduleCapitals();
  baseStats = { base, fetchMs: Math.round(t1 - t0), applyMs: Math.round(performance.now() - t1), features: features.size, points: countPoints(features) };
  store.emit('countriesLoaded', features.size);
  store.emit('borderBaseChanged', base);
  // indirme surerken taban yine degistiyse
  onBorderBaseChange();
}

// Yuklu ulke dosyasinin tabani ('' eski, 'il'); null: henuz yuklenmedi. Taban degisirken (gecirme, Geri al) yeni dosya
// inene kadar eskisinin degeridir. Il aktarma girisleri bunu da bekler (province-transfer-ui.js transferBlockReason).
export function loadedBorderBase() {
  return baseKey;
}

// Olcum ve testler icin (countries.js giris dosyasindan gecmez)
export function borderBaseDebug() {
  return { base: baseKey, loading: baseLoading, wanted: loaded ? wantedBorderBase() : null, url: baseKey === null ? null : BORDER_BASE_FILES[baseKey], stats: baseStats };
}

export function initCountries(c) {
  ctx = c;
  map = c.map;
  store = c.store;
  renderer = L.canvas({ pane: 'zCountries', padding: 0.5, tolerance: 2 });
  group = L.layerGroup().addTo(map);
  installCountryLabelLayer();
  store.on('change', onChange);
  store.on('layerToggle', () => applyAll());
  store.on('selection', onSelection);
  store.on('viewAs', () => { syncAdmin1(false); applyAll(); });
  // baskentler: her degisiklik, savas sisi kipi ve katman goster/gizle sonrasi (bir kare icinde, onbellekli)
  store.on('change', (d) => { if (!d || !d.meta) scheduleCapitals(); });
  store.on('layerToggle', scheduleCapitals);
  store.on('viewAs', () => { endCapitalPointPick(); scheduleCapitals(); });
  store.on('tool', ({ tool }) => { if (tool !== 'select') endCapitalPointPick(); });
  store.on('change', onBorderBaseChange); // SPEC-v29 2.2: taban degisince yeni ulke dosyasi
  map.on('click', onMapClickForMerge);
  map.on('moveend', onViewMoved); // SPEC-v30: gorunum kopyasina kaydirma
  addReshiftCheck(seamNeedsReshift); // surukleme ici: yalniz degisecek parca varsa
  installFocusPadding();
  load();
  loadCapitalPlaces();
}

export const init = initCountries;

// Bolme/birlestirme sonrasi yayinla seridi gorunsun diye sag paneli en uste kaydir (dogrulama D V-2)
export function scrollInspectorTop() {
  setTimeout(() => {
    const panel = document.getElementById('right-panel');
    if (panel) panel.scrollTop = 0;
  }, 60);
}

// SPEC-v17 6 (kol D): cevrimdisi altligin karasi icin ozgun Natural Earth nesneleri (komite degisikliklerinden
// etkilenmez; dosya ikinci kez indirilmez). Kara yalniz bunu okur.
export function forEachBaseFeature(fn) {
  for (const [code, f] of features) fn(f, code);
}
export function countriesReady() {
  return loaded;
}
