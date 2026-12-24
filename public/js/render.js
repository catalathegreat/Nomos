// Harita ogelerini (marker, poligon, cizgi, ok, menzil cemberi, metin etiketi) Leaflet katmanlarina cizer.
// Secim vurgusu, surukleme ve Geoman ile dugum duzenleme burada.
// Renk: docs/SPEC-v2.md B2. style = ColorSpec + fillOpacity/opacity/weight/dashArray/fontSize,
// resolveColors(style, view.palette) ile cozulur. Renk anlam tasimaz.
import * as icons from './icons.js';
import { escapeHtml } from './ui.js';
import { t, pick, upperLabel } from '/shared/i18n.js';
import { copyName, kmText } from '/shared/given-names.js';
import { resolveColors } from '/shared/colors.js';
import { unitCategory } from '/shared/units.js';
import { haversineKm } from '/shared/strike.js';
import { wingReachKm } from '/shared/airwing.js';
import { cleanItemCopy, copyArgs, copyDropsIntel } from './itemcopy.js';
import { deleteStepBytes, UNDO_STEP_BYTES } from '/shared/move.js';
import { modLabel } from './modkey.js';
import { ECHELONS } from '/shared/schema.js';
import {
  centerLngOf, geomCenterLng, shiftAt, shiftGeometry, unshiftGeometry, shiftLatLngs, shiftBox, drawGeomOf, seamOffsets, shiftParts,
  unshiftParts, mainlandOf,
} from './view-copy.js';
import { viewFrameOf } from './world-seam.js';
import { addReshiftCheck } from './world-jump.js';
import { onlyListOrderDiffers, onlyFieldsDiffer } from '/shared/list-order.js';
import { ecoBadgeModel, ecoTipText } from './gov-model.js';
import { SIEGE_SVG } from './siege-mark.js';
import { siegeState } from '/shared/siege.js';

let ctx = null;
let map = null;
let store = null;

// itemId -> { item, group, main, under:[], over:[], heads:[], extras:[], geomKey, shape, box, onMap, shift, cx, offs, raw }
// shift: SPEC-v30 cizim kaydirmasi (ogenin butun katmanlari gorunum merkezine en yakin dunya kopyasinda; view-copy.js);
// cx: kaydirmanin olculdugu merkez boylam (saklanan cercevede). box cizim cercevesinde (saklanan kutu + shift; ayiklama
// gorunum kutusuyla dogrudan karsilastirir, gorunum kutusu 180'i asabilir). offs: 180'de kesik bicimde saklanan cokgenin
// parca ofsetleri (view-copy.js seamOffsets; yoksa null): main dikissiz birlesik cizim geometrisini gosterir, Geoman
// duzenlemesi acikken (raw) saklanan dugum yapisini parca basina kaydirilmis gosterir; kayit ikisinde de saklama cercevesinde.
// onMap: katmanlar haritada (DOM'da) mi; buyuk haritada ekran disindaki ogeler cikar (gelistirme plani 9)
const entries = new Map();
let selectedId = null; // haritada vurgulanan oge
let editingId = null; // Geoman duzenlemesi acik oge
let menuPinId = null; // sag tik menusunun ogesi (itemIdAtNode); menu kaydirma/yakinlastirmada kapanir, pin de duser
const pendingSend = new Map(); // itemId -> zamanlayici (pm:edit debounce)
let paletteSig = new Map(); // paletteId -> renk imzasi (degisen etiketi bulmak icin)

const num = (v, fb) => (Number.isFinite(Number(v)) && v !== '' && v !== null && v !== undefined ? Number(v) : fb);

// ---------------------------------------------------------------- geometri yardimcilari

// GeoJSON geometrisi -> Leaflet latlng yapisi
export function geomToLatLngs(geom) {
  const c = geom.coordinates;
  switch (geom.type) {
    case 'Point': return L.latLng(c[1], c[0]);
    case 'LineString': return L.GeoJSON.coordsToLatLngs(c, 0);
    case 'MultiLineString': return L.GeoJSON.coordsToLatLngs(c, 1);
    case 'Polygon': return L.GeoJSON.coordsToLatLngs(c, 1);
    case 'MultiPolygon': return L.GeoJSON.coordsToLatLngs(c, 2);
    default: throw new Error(t(`Desteklenmeyen geometri: ${geom.type}`, `Unsupported geometry: ${geom.type}`));
  }
}

// Leaflet katmani -> GeoJSON geometrisi (6 ondalik)
export function layerGeometry(layer) {
  if (layer instanceof L.Circle || layer instanceof L.Marker) {
    const ll = layer.getLatLng();
    return { type: 'Point', coordinates: [round6(ll.lng), round6(ll.lat)] };
  }
  return layer.toGeoJSON(6).geometry;
}

function round6(v) { return Math.round(v * 1e6) / 1e6; }

function roundCoords(c) {
  if (typeof c[0] === 'number') return [round6(c[0]), round6(c[1])];
  return c.map(roundCoords);
}

// Iki geometriyi karsilastirmak icin anahtar (sunucu da 6 ondaliga yuvarlar)
export function geomKey(geom) {
  if (!geom) return '';
  return `${geom.type}:${JSON.stringify(roundCoords(geom.coordinates))}`;
}

// Poligon/cizgi icin etiket noktasi [lng, lat]
export function labelPoint(geom) {
  try {
    if (geom.type === 'Point') return geom.coordinates;
    if (geom.type === 'Polygon' || geom.type === 'MultiPolygon') {
      let poly = geom;
      if (geom.type === 'MultiPolygon') {
        let best = null;
        let bestA = -1;
        for (const p of geom.coordinates) {
          const a = turf.area(turf.polygon(p));
          if (a > bestA) { bestA = a; best = p; }
        }
        poly = { type: 'Polygon', coordinates: best };
      }
      const f = turf.feature(poly);
      const com = turf.centerOfMass(f);
      if (turf.booleanPointInPolygon(com, f)) return com.geometry.coordinates;
      return turf.pointOnFeature(f).geometry.coordinates;
    }
    if (geom.type === 'LineString' || geom.type === 'MultiLineString') {
      const line = geom.type === 'LineString' ? geom : { type: 'LineString', coordinates: geom.coordinates[0] };
      const f = turf.feature(line);
      const len = turf.length(f, { units: 'kilometers' });
      return turf.along(f, len / 2, { units: 'kilometers' }).geometry.coordinates;
    }
  } catch (e) {
    console.warn('[render] etiket noktasi hesaplanamadi', e);
  }
  const b = turf.bbox(geom);
  return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
}

// Ogenin harita sinirlari (Leaflet LatLngBounds). SPEC-v30: ogenin cizildigi dunya kopyasinda (odaklama ve grup sinirlari
// 180'in obur yanina dolanmaz); harita yoksa ya da kaydirma 0 ise saklanan koordinatla, eskisi gibi.
export function itemBounds(item) {
  const s = viewShiftOf(item);
  if (item.type === 'circle') {
    const c = item.geometry.coordinates;
    return L.latLng(c[1], c[0] + s).toBounds((item.radiusKm || 1) * 2000);
  }
  if (item.geometry.type === 'Point') {
    const c = item.geometry.coordinates;
    return L.latLngBounds([c[1], c[0] + s], [c[1], c[0] + s]);
  }
  const b = turf.bbox(drawGeomOf(item.geometry)); // kesik bicimli cokgen dikissiz cizildigi gibi
  return L.latLngBounds([b[1], b[0] + s], [b[3], b[2] + s]);
}

// SPEC-v30: ogenin gorunum merkezine en yakin kopyasinin kaydirmasi (360'in kati; odaklama ve sinirlar bunu kullanir)
function viewShiftOf(item) {
  return shiftAt(centerLngOf(map), geomCenterLng(item && item.geometry));
}

// Ogenin su an cizildigi kaydirma (kaydi varsa; moveend'de tazelenir, gorunmeyen oge eski kopyasinda kalabilir), yoksa en yakin
function drawShift(item) {
  const e = item && item.id ? entries.get(item.id) : null;
  if (e) return e.shift || 0;
  return viewShiftOf(item);
}

// Cizimden okunan geometri ogenin saklama cercevesinde (kaydirma geri alinir; kaydirma 0 iken layerGeometry'nin aynisi).
// Kesik bicimli cokgen: duzenleme acikken (raw) parca basina geri alinir; dikissiz cizimdeyken katman saklanan geometrinin
// turevidir, gosterdigi geometri ogenin saklanan geometrisidir.
function entryGeometry(entry) {
  if (entry.offs) return entry.raw ? unshiftParts(layerGeometry(entry.main), entry.offs, entry.shift || 0) : entry.item.geometry;
  return unshiftGeometry(layerGeometry(entry.main), entry.shift || 0);
}

// Kesik bicimli cokgenin cizim koordinatlari: raw ise saklanan dugum yapisi parca basina, degilse dikissiz birlesik
function seamLatLngs(entry) {
  const geom = entry.raw ? shiftParts(entry.item.geometry, entry.offs, entry.shift) : shiftGeometry(drawGeomOf(entry.item.geometry), entry.shift);
  return geomToLatLngs(geom);
}

export function fmtKm(km) {
  return kmText(km, t('tr', 'en'));
}

// Ogenin gorunen basligi (etkin dil, bossa diger dil)
export function itemTitle(item, fallback = true) {
  const s = pick(item, 'title');
  return s || (fallback ? t('Adsız öğe', 'Untitled item') : '');
}

// ---------------------------------------------------------------- desenler (SVG <pattern> ve canvas)

const SVGNS = 'http://www.w3.org/2000/svg';
let defsEl = null;

// Alan desenleri: hatch, cross, dots, stripe. split/ring alanlarda hatch olarak cizilir.
export function areaPatternKind(pattern) {
  switch (pattern) {
    case 'hatch': case 'cross': case 'dots': case 'stripe': return pattern;
    case 'split': case 'ring': return 'hatch';
    default: return null;
  }
}

function svgEl(tag, attrs) {
  const n = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  return n;
}

// zRegions pane'inin SVG renderer'indaki tek <defs>
function patternDefs() {
  if (defsEl && defsEl.isConnected) return defsEl;
  defsEl = null;
  let svg = null;
  try {
    const r = map.getRenderer(L.polygon([], { pane: 'zRegions' }));
    if (r && r._container && String(r._container.tagName).toLowerCase() === 'svg') svg = r._container;
  } catch { svg = null; }
  if (!svg) return null;
  defsEl = svg.querySelector(':scope > defs.zm-defs');
  if (!defsEl) {
    defsEl = svgEl('defs', { class: 'zm-defs' });
    svg.insertBefore(defsEl, svg.firstChild);
  }
  return defsEl;
}

function buildSvgPattern(id, kind, c1, c2) {
  const size = kind === 'stripe' ? 16 : 8;
  const p = svgEl('pattern', { id, width: size, height: size, patternUnits: 'userSpaceOnUse' });
  if (kind !== 'dots') p.setAttribute('patternTransform', 'rotate(45)');
  p.append(svgEl('rect', { width: size, height: size, fill: c1 }));
  switch (kind) {
    case 'hatch': p.append(svgEl('rect', { width: 3, height: size, fill: c2 })); break;
    case 'cross':
      p.append(svgEl('rect', { width: 2.2, height: size, fill: c2 }));
      p.append(svgEl('rect', { width: size, height: 2.2, fill: c2 }));
      break;
    case 'dots': p.append(svgEl('circle', { cx: size / 2, cy: size / 2, r: 1.8, fill: c2 })); break;
    case 'stripe': p.append(svgEl('rect', { width: 7, height: size, fill: c2 })); break;
    default: break;
  }
  return p;
}

// Desen kimligi renk+desen+renk2'den turetilir; ayni desen bir kez tanimlanir, tekrar kullanilir.
// Donen deger Leaflet fillColor'u olarak verilir: Leaflet her setStyle'da fill="url(#..)" yazar.
export function svgPatternFill(kind, c1, c2) {
  const defs = patternDefs();
  if (!defs) return c1;
  const id = `zmp-${kind}-${c1.slice(1)}-${(c2 || c1).slice(1)}`;
  if (!defs.querySelector(`#${id}`)) defs.append(buildSvgPattern(id, kind, c1, c2 || c1));
  return `url(#${id})`;
}

// Canvas renderer (ulke katmani) icin ayni desenler: Leaflet canvas fillStyle'a CanvasPattern verir.
const canvasPatterns = new Map();
export function canvasPatternFill(kind, c1, c2) {
  const key = `${kind}|${c1}|${c2}`;
  if (canvasPatterns.has(key)) return canvasPatterns.get(key);
  const size = kind === 'stripe' ? 22 : 11;
  const cv = document.createElement('canvas');
  cv.width = size;
  cv.height = size;
  const g = cv.getContext('2d');
  g.fillStyle = c1;
  g.fillRect(0, 0, size, size);
  g.fillStyle = c2 || c1;
  g.strokeStyle = c2 || c1;
  if (kind === 'dots') {
    g.beginPath();
    g.arc(size / 2, size / 2, 1.8, 0, Math.PI * 2);
    g.fill();
  } else {
    g.lineWidth = kind === 'stripe' ? 7 : kind === 'cross' ? 2.2 : 3;
    g.beginPath();
    for (const k of [-size, 0, size]) { g.moveTo(k, size); g.lineTo(k + size, 0); }
    if (kind === 'cross') for (const k of [-size, 0, size]) { g.moveTo(k, 0); g.lineTo(k + size, size); }
    g.stroke();
  }
  const pat = g.createPattern(cv, 'repeat') || c1;
  canvasPatterns.set(key, pat);
  return pat;
}

// ---------------------------------------------------------------- stil

const STATUS_CLASS = {
  destroyed: 'st-destroyed',
  damaged: 'st-damaged',
  disorganized: 'st-disorganized',
  unverified: 'st-unverified',
  planned: 'st-planned',
};
const GREY = '#6b7280';

function palette() {
  return store.view().palette || [];
}

function colorsOf(item) {
  return resolveColors(item.style || {}, palette());
}

// Durumun cizgi/opaklik etkisi
function applyStatus(o, status) {
  switch (status) {
    case 'destroyed': o.opacity *= 0.7; o.fillOpacity *= 0.5; break;
    case 'unverified': o.dashArray = '2 6'; break;
    case 'planned': o.opacity *= 0.5; o.fillOpacity *= 0.5; o.dashArray = '10 8'; break;
    case 'disorganized': o.dashArray = '5 5'; break;
    default: break;
  }
  return o;
}

// polygon/circle: dolgu color (desenli olabilir), kontur border
function areaStyle(item) {
  const s = item.style || {};
  const rc = colorsOf(item);
  const destroyed = item.status === 'destroyed';
  const o = applyStatus({
    color: destroyed ? GREY : rc.border,
    fillColor: destroyed ? GREY : rc.color,
    fillOpacity: num(s.fillOpacity, item.type === 'circle' ? 0.12 : 0.3),
    opacity: num(s.opacity, 1),
    weight: num(s.weight, 2),
    dashArray: s.dashArray || null,
  }, item.status);
  const kind = destroyed ? null : areaPatternKind(rc.pattern);
  if (kind && rc.color2) o.fillColor = svgPatternFill(kind, rc.color, rc.color2);
  return o;
}

// Cizgi/ok parcalari: govde color, ust ince cizgi color2, alt golge border.
// border bossa golge otomatiktir (ana rengin koyusu) ve hafif cizilir; aciksa belirgin.
function lineParts(item) {
  const s = item.style || {};
  const rc = colorsOf(item);
  const destroyed = item.status === 'destroyed';
  const base = applyStatus({ opacity: num(s.opacity, 1), fillOpacity: 1, dashArray: s.dashArray || null }, item.status);
  const weight = item.type === 'arrow' ? arrowBodyWeight(item) : num(s.weight, 3);
  const bodyOpacity = item.type === 'arrow' ? base.opacity * 0.75 : base.opacity;
  const color = destroyed ? GREY : rc.color;
  const explicit = !!s.border;
  const casing = destroyed ? '' : rc.border;
  const second = !destroyed && rc.color2 ? rc.color2 : '';
  return {
    main: { color, weight, opacity: bodyOpacity, dashArray: base.dashArray },
    under: casing ? {
      color: casing,
      weight: weight + (explicit ? 4 : 2),
      opacity: base.opacity * (explicit ? 0.85 : 0.4),
      dashArray: base.dashArray,
    } : null,
    over: second ? { color: second, weight: Math.max(1.5, weight * 0.32), opacity: Math.min(1, base.opacity), dashArray: base.dashArray } : null,
    head: {
      fillColor: color,
      fillOpacity: Math.min(1, base.opacity),
      stroke: !!(second || explicit),
      color: second || casing || color,
      weight: second ? 1.5 : 2,
      opacity: Math.min(1, base.opacity),
    },
  };
}

// Cephe oku govde kalinligi (piksel): kalin, yari saydam
function arrowBodyWeight(item) {
  const w = num(item.style?.weight, 3);
  return Math.min(12, Math.max(6, 3 + w * 1.6));
}

function textShadow(halo) {
  return `-1px -1px 0 ${halo}, 1px -1px 0 ${halo}, -1px 1px 0 ${halo}, 1px 1px 0 ${halo}, 0 0 4px ${halo}`;
}

// label: metin color, hale color2 (bossa koyu)
function textIcon(item, selected) {
  const s = item.style || {};
  const rc = colorsOf(item);
  const size = Math.min(72, Math.max(8, num(s.fontSize, 14)));
  const color = item.status === 'destroyed' ? '#9ca3af' : rc.color;
  const halo = rc.color2 || '#0f172a';
  const cls = ['zm-text', STATUS_CLASS[item.status] || ''].join(' ').trim();
  const text = pick(item, 'title') || t('Etiket', 'Label');
  const html = `<div class="${cls}" style="font-size:${size}px;color:${color};text-shadow:${textShadow(halo)}">${escapeHtml(text)}</div>`;
  return L.divIcon({ className: `zm-label-icon${selected ? ' selected' : ''}`, html, iconSize: null });
}

// Tahkimat rozeti (SPEC-v6 4): Kriz Masasi "fort", delege yalniz "fortView" gorur. Renk anlam tasimaz: notr kalkan,
// siper tek, savunma agi cift cizgi. Birlikler bolumu (forces.js) ayni cizimi kullanir.
const FORT_KINDS = new Set(['trench', 'network']);

export function fortOf(item) {
  const f = item && (item.fort || item.fortView);
  return FORT_KINDS.has(f) ? f : '';
}

export function fortSvg(fort, size = 14) {
  const inner = fort === 'network'
    ? '<path d="M5.2 7.2h9.6M5.6 10.4h8.8M6.8 13.6h6.4" />'
    : '<path d="M5.6 9.6h8.8" />';
  return `<svg viewBox="0 0 20 20" width="${size}" height="${size}" aria-hidden="true" focusable="false">`
    + '<path class="zm-fort-shield" d="M10 1.8l6.8 2.6v5.2c0 4.2-2.9 7.3-6.8 8.6-3.9-1.3-6.8-4.4-6.8-8.6V4.4z" />'
    + `<g class="zm-fort-mark">${inner}</g></svg>`;
}

// Sarsilmis birlik rozeti (SPEC-v8 2, ogle turu): ikonun sol alt kosesinde notr daire icinde kirik (titreme) cizgi.
// Renk anlam tasimaz; anlami ipucunda yaziyla durur. shaken savas sirridir (shared/visibility.js WAR_SECRET_FIELDS):
// delegeye hic gitmez, sunum kipi ve "taraf gozuyle bak" suzulmus gorunumde de yoktur. secretHidden ayrica o
// kiplerde rozeti kapatir (ham ogeden cizilse bile projeksiyona cikmasin).
export function showShakenBadge(item, { secretHidden = false } = {}) {
  return !secretHidden && !!item && item.type === 'marker' && item.shaken === true;
}

export function shakenSvg(size = 14) {
  return `<svg viewBox="0 0 20 20" width="${size}" height="${size}" aria-hidden="true" focusable="false">`
    + '<circle class="zm-shaken-ring" cx="10" cy="10" r="8.2" />'
    + '<path class="zm-shaken-mark" d="M4.6 10.6l2.2-3.4 2.2 6 2.2-6 2.2 6 2-3.2" /></svg>';
}

export function shakenTip() {
  return t('Sarsılmış: sonraki çatışmada ateşi %10 düşük', 'Shaken: fires 10% less in the next battle');
}

// SPEC-v44 1.5: kusatmada sinira gelen birlik ("teslim olabilir"): sarsilma rozetinin yerinde beyaz bayrak, ikisi birlikteyse bayrak.
// Yalniz Kriz Masasi (siege delegeye gitmez). Doner: ipucu metni ya da ''
export function yieldTip(item, { secretHidden = false } = {}) {
  if (secretHidden || !item || item.type !== 'marker' || !item.siege) return '';
  const s = siegeState(item, Number(store && store.raw && store.raw.balance && store.raw.balance.siegeDrain) || 0);
  return s && s.surrender ? t('Teslim olabilir: {n} gündür ikmalsiz', s.days === 1 ? 'May surrender: without supply for 1 day' : 'May surrender: without supply for {n} days', { n: s.days }) : '';
}
const YIELD_SVG = '<svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true" focusable="false"><circle class="zm-shaken-ring" cx="10" cy="10" r="8.2" />'
  + '<path class="zm-shaken-mark" d="M7 15.2V5.2h6.8l-1.6 2.6 1.6 2.6H7" /></svg>';

// Rozetin olcek kokeni (SPEC-v14 3.3): sunum olceginde rozet ikonla birlikte capa noktasindan buyur, ikonun kosesinde
// ve orantili kalir (kendi merkezinden buyurse ikonun icine biner; olculdu). Rozet kutusu map.css'teki yerlesimdir:
// 16x16, tahkimat right:-8px bottom:-4px, sarsilma left:-8px bottom:-4px; ikon kutusu w x h, capa (ax, ay).
// SPEC-v36 6.2: etki rozeti sol ustte (left:-8px top:-8px; karargahli ikonda bayrak sol ustte oldugu icin sol altta, gov.css).
// Doner: "Xpx Ypx" (rozetin sol ust kosesine gore) ya da gecersiz girdide ''.
const BADGE_BOX = { fort: (w) => w - 8, shaken: () => -8, eco: () => -8 };
const BADGE_TOP = { eco: () => -8 };
export function badgeOrigin(dims, kind) {
  const d = dims || {};
  const left = BADGE_BOX[kind];
  if (!left || ![d.w, d.h, d.ax, d.ay].every(Number.isFinite)) return '';
  const top = BADGE_TOP[kind] ? BADGE_TOP[kind](d.h) : d.h - 12;
  return `${d.ax - left(d.w)}px ${d.ay - top}px`;
}

// Ikonun uzerine eklenen rozetler (tahkimat sag alt, sarsilma sol alt, etki sol ust). w, h, ax, ay (istege bagli): ikon boyutu ve
// capasi; verilirse rozete satir ici transform-origin yazilir (sunum olcegi), verilmezse cikti eskisiyle ayni.
export function markerBadgesHtml(item, { secretHidden = false, w, h, ax, ay } = {}) {
  let html = '';
  const dims = { w, h, ax, ay };
  const origin = (kind) => {
    const o = badgeOrigin(dims, kind);
    return o ? ` style="transform-origin:${o}"` : '';
  };
  const fort = fortOf(item);
  if (fort) html += `<span class="zm-fort-badge zm-fort-${fort}"${origin('fort')}>${fortSvg(fort)}</span>`;
  const yielding = yieldTip(item, { secretHidden });
  if (yielding) html += `<span class="zm-shaken-badge zm-yield-badge"${origin('shaken')} role="img" aria-label="${escapeHtml(yielding)}">${YIELD_SVG}</span>`;
  else if (showShakenBadge(item, { secretHidden })) {
    html += `<span class="zm-shaken-badge"${origin('shaken')} role="img" aria-label="${escapeHtml(shakenTip())}">${shakenSvg()}</span>`;
  }
  const eco = economyBadge(item, { secretHidden });
  if (eco) html += ecoBadgeHtml(eco, origin('eco'), !!(item && item.icon && item.icon.headquarters));
  return html;
}

// SPEC-v36 6.2: etki rozetinin simgeleri. Renk anlam tasimaz: sikke (para) ve sutun (istikrar) yon okuyla, oteki derece etkileri
// tek nokta. Notr harita yongasi belirtecleriyle boyanir (gov.css); anlami ipucunda ve aria-label'da yaziyla.
const ECO_SVG = {
  money: '<svg viewBox="0 0 12 12" width="11" height="11" aria-hidden="true" focusable="false"><circle cx="6" cy="6" r="4.7" class="zm-eco-ln"/><circle cx="6" cy="6" r="2.2" class="zm-eco-ln"/></svg>',
  stab: '<svg viewBox="0 0 12 12" width="11" height="11" aria-hidden="true" focusable="false"><path class="zm-eco-ln" d="M2 3.2h8M2.6 10.4h6.8M3.8 3.6v6.4M6 3.6v6.4M8.2 3.6v6.4M6 1.2L2.4 3h7.2z"/></svg>',
  up: '<svg viewBox="0 0 8 8" width="7" height="7" aria-hidden="true" focusable="false"><path class="zm-eco-fill" d="M4 1l3.2 5.2H.8z"/></svg>',
  down: '<svg viewBox="0 0 8 8" width="7" height="7" aria-hidden="true" focusable="false"><path class="zm-eco-fill" d="M4 7L.8 1.8h6.4z"/></svg>',
};
function ecoBadgeHtml(eco, style, hq) {
  const m = eco.model;
  const part = (kind, dir) => `<span class="zm-eco-p" data-eco="${kind}"${dir ? ` data-dir="${dir}"` : ''}>${ECO_SVG[kind]}${dir === 'up' || dir === 'down' ? ECO_SVG[dir] : ''}</span>`;
  let inner = m.siege ? `<span class="zm-eco-p" data-eco="siege">${SIEGE_SVG[m.siege]}</span>` : ''; // SPEC-v41 4.5
  if (m.money) inner += part('money', m.money);
  if (m.stab) inner += part('stab', m.stab);
  if (m.other) inner += '<span class="zm-eco-dot" aria-hidden="true"></span>';
  const cls = ['zm-eco-badge', `zm-eco-c-${m.condition}`, ...(hq ? ['zm-eco-hq'] : [])].join(' ');
  return `<span class="${cls}"${style} data-eco-owner="${escapeHtml(m.owner)}" role="img" aria-label="${escapeHtml(eco.tip)}">${inner}</span>`;
}

// SPEC-v36 6.2: rozetin adi ve para birimi gov-dialog.js'ten gelir (render.js onu ice aktarmaz: dongu olurdu). Yoksa kod yazilir.
let ecoInfo = (owner) => ({ name: owner || '', currency: '' });
export function setEcoInfo(fn) {
  if (typeof fn === 'function') ecoInfo = fn;
}

// SPEC-v36 6.2: etki rozeti (ikonun sol ust kosesi). Kriz Masasinin ham ogesinde (economy) ve sahibin delegasyonunda (rakam ya da
// etki tasiyan economyView) cikar; rakip delegenin ogesinde yalniz tur ve sahip vardir, rozet yok. Sunum kipi ve "taraf gozuyle
// bak" secretHidden ile kapanir. Doner { model, tip } ya da null.
export function economyBadge(item, { secretHidden = false } = {}) {
  if (secretHidden) return null;
  const model = ecoBadgeModel(item);
  if (!model) return null;
  let info = { name: model.owner, currency: '' };
  try { info = { ...info, ...ecoInfo(model.owner) }; } catch { /* ad okunamadi */ }
  return { model, tip: ecoTipText(model, info) };
}

// Gizli savas bilgisi bu an cizilmez mi? Sunum kipi ve "taraf gozuyle bak". SPEC-v17 K-18: tur onizlemesinde Kriz
// Masasi turun birlik durumunu gorur (isOtherEye yalniz taraf gozu ve sunum); eski store (isOtherEye yok) eski kurali okur.
function secretHiddenNow() {
  if (store && typeof store.isOtherEye === 'function') return !!store.isOtherEye();
  return !!(store && typeof store.isViewingAs === 'function' && store.isViewingAs());
}

// SPEC-v36 6.2: isaretin cizildigi andaki rozet yazisi (ipucu ve aria-label). Ad saglayicisi (gov-dialog, countries.js) ve kartin
// para birimi sonradan gelir ya da degisir; refreshEcoBadges yalniz yazisi degisen isaretleri yeniden kurar (2A inceleme: "BWA").
const ecoTips = new Map(); // id -> rozet yazisi ('' rozet yok)

function ecoTipNow(item) {
  const eco = economyBadge(item, { secretHidden: secretHiddenNow() });
  return [eco ? eco.tip : '', yieldTip(item, { secretHidden: secretHiddenNow() })].filter(Boolean).join(' · ');
}

function markerIcon(item, selected) {
  const icon = icons.leafletIcon(item, { selected, palette: palette() });
  const [w, h] = icon.options.iconSize || [];
  const [ax, ay] = icon.options.iconAnchor || [];
  icon.options.html += markerBadgesHtml(item, { secretHidden: secretHiddenNow(), w, h, ax, ay });
  if (item && item.id) ecoTips.set(item.id, ecoTipNow(item));
  return icon;
}

// Leaflet setIcon isaretin suruklemesini dragend'siz keser (tutamagi yeniden kurar). Ayni ikon yeniden kurulmaz: baska bir ogenin yamasi
// eldeki ya da yeni basilan ikonu dusurmez. Gercekten degisen ikon eldeyken bekler (entry.late: yeni ikon; ogenin kendisi degistiyse true).
const iconKey = (icon) => { const o = (icon && icon.options) || {}; return [o.className, o.iconSize, o.iconAnchor, o.html].join('|'); };
function putIcon(entry, icon) {
  const same = iconKey(entry.main.options.icon) === iconKey(icon);
  if (same || markerDragMoving(entry.main)) { if (entry.late !== true) entry.late = same ? null : icon; return; }
  entry.main.setIcon(icon);
}

// Rozet yazisi degisen isaretlerin ikonu ve ipucu yerinde tazelenir (tasima, secim ve vurgu korunur). Doner: tazelenen sayi.
export function refreshEcoBadges() {
  if (!store || !entries) return 0;
  let n = 0;
  for (const [id, entry] of entries) {
    const item = entry && entry.item;
    if (!item || item.type !== 'marker' || !entry.main || typeof entry.main.setIcon !== 'function') continue;
    const tip = ecoTipNow(item);
    if (tip === (ecoTips.get(id) || '')) continue;
    putIcon(entry, markerIcon(item, !!entry.lit || isSelected(id)));
    if (typeof entry.main.setTooltipContent === 'function' && entry.main.getTooltip && entry.main.getTooltip()) entry.main.setTooltipContent(tooltipNode(item));
    if (entry.onMap) applyCollideState(entry);
    n += 1;
  }
  return n;
}

// Yama rozet yazisini degistirebilir mi: hukumet karti (para birimi), ulke adi ya da devlet ogesinin adi
function ecoNamesTouched(detail) {
  if (!detail) return false;
  if (detail.govs || detail.war) return true; // war: denge degisince teslim rozeti (SPEC-v44 1.5)
  const c = detail.countries;
  if (c && ((c.upsert && c.upsert.length) || (c.remove && c.remove.length))) return true;
  const ups = detail.items && Array.isArray(detail.items.upsert) ? detail.items.upsert : [];
  const v = store.view();
  return ups.some((id) => { const it = v.itemsById.get(id); return !!(it && it.type === 'polygon' && it.kind === 'state'); });
}

// offsetY null: noktaya ortali; sayi: noktanin o kadar piksel altinda/ustunde. Kaydirma ayrica --zm-ty olarak yazilir:
// sunum olceginde (present.css) baslik buyuyen ikonun altina itilir (SPEC-v14 3.3).
export function tagIconHtml(text, offsetY = null) {
  if (offsetY === null) return `<span style="transform:translate(-50%, -50%)">${escapeHtml(text)}</span>`;
  const y = Number(offsetY);
  return `<span style="transform:translate(-50%, ${y}px);--zm-ty:${y}px">${escapeHtml(text)}</span>`;
}

function tagIcon(cls, text, offsetY = null) {
  return L.divIcon({
    className: `zm-tag-icon ${cls}`,
    html: tagIconHtml(text, offsetY),
    iconSize: [0, 0],
  });
}

function staticMarker(latlng, icon) {
  return L.marker(latlng, { pane: 'zItemLabels', icon, interactive: false, keyboard: false, pmIgnore: true, snapIgnore: true });
}

// Ipucunun rozet satirlari: tahkimat ve sarsilma rozetleri yalniz cizim, anlamlari burada yaziyla durur
export function tooltipLines(item, { secretHidden = false } = {}) {
  const out = [];
  const fort = item && item.type === 'marker' ? fortOf(item) : '';
  if (fort) out.push(fort === 'network' ? t('Savunma ağında', 'Behind a defense network') : t('Siperde', 'In trenches'));
  if (showShakenBadge(item, { secretHidden })) out.push(shakenTip());
  const yielding = yieldTip(item, { secretHidden });
  if (yielding) out.push(yielding);
  const eco = economyBadge(item, { secretHidden }); // SPEC-v36 6.2: rozetin anlami yaziyla
  if (eco) out.push(eco.tip);
  return out;
}

function tooltipNode(item) {
  const lines = tooltipLines(item, { secretHidden: secretHiddenNow() });
  if (!lines.length) return ctx.ui.el('span', {}, itemTitle(item));
  return ctx.ui.el('span', {}, itemTitle(item), ...lines.map((x) => ctx.ui.el('span.zm-tip-fort', {}, x)));
}

// Ogenin cizim yapisi (ust/alt cizgi sayisi): degisirse yerinde stil guncellemesi yetmez
function shapeKey(item) {
  if (item.type !== 'line' && item.type !== 'arrow') return item.type;
  const p = lineParts(item);
  return `${item.type}|${p.under ? 1 : 0}|${p.over ? 1 : 0}`;
}

// ---------------------------------------------------------------- ok basi

// Ok ucunu piksel uzayinda hesaplar; latlngs duz dizi
function arrowHeadLatLngs(latlngs, atEnd, bodyW) {
  if (!latlngs || latlngs.length < 2) return null;
  const pts = latlngs.map((ll) => map.latLngToLayerPoint(ll));
  if (!atEnd) pts.reverse();
  const tip = pts[pts.length - 1];
  let prev = null;
  for (let i = pts.length - 2; i >= 0; i--) {
    if (pts[i].distanceTo(tip) >= 2) { prev = pts[i]; break; }
  }
  if (!prev) return null;
  const dx = tip.x - prev.x;
  const dy = tip.y - prev.y;
  const d = Math.hypot(dx, dy) || 1;
  const ux = dx / d;
  const uy = dy / d;
  const len = bodyW * 2.2 + 10;
  const width = bodyW * 2.4 + 10;
  // govdenin kut ucu ok basinin icinde kalsin diye bas ucun biraz ilerisine tasar
  const apex = L.point(tip.x + ux * len * 0.55, tip.y + uy * len * 0.55);
  const base = L.point(tip.x - ux * len * 0.45, tip.y - uy * len * 0.45);
  const px = -uy * (width / 2);
  const py = ux * (width / 2);
  const left = L.point(base.x + px, base.y + py);
  const right = L.point(base.x - px, base.y - py);
  const notch = L.point(tip.x - ux * len * 0.25, tip.y - uy * len * 0.25);
  return [apex, left, notch, right].map((p) => map.layerPointToLatLng(p));
}

function flatLatLngs(layer) {
  const ll = layer.getLatLngs();
  return Array.isArray(ll[0]) ? ll[0] : ll;
}

function updateArrowHeads(entry) {
  if (!entry || entry.item.type !== 'arrow' || !entry.main) return;
  const bodyW = arrowBodyWeight(entry.item);
  const latlngs = flatLatLngs(entry.main);
  const ends = entry.item.arrowHead === 'both' ? [true, false] : [true];
  ends.forEach((atEnd, i) => {
    const head = entry.heads[i];
    if (!head) return;
    const pts = arrowHeadLatLngs(latlngs, atEnd, bodyW);
    if (pts) head.setLatLngs(pts);
  });
}

function updateAllArrowHeads() {
  // haritada olmayan okun basi haritaya donunce hesaplanir (attachEntry)
  for (const e of entries.values()) if (e.onMap && e.item.type === 'arrow') updateArrowHeads(e);
}

// Ust/alt yardimci cizgileri ana cizginin dugumlerine esitle (Geoman duzenlemesi sirasinda)
function syncLineCompanions(entry) {
  if (!entry || !entry.main || !entry.main.getLatLngs) return;
  const ll = entry.main.getLatLngs();
  for (const lyr of [...entry.under, ...entry.over]) lyr.setLatLngs(ll);
}

// ---------------------------------------------------------------- katman kurulumu

function layerOf(item) {
  return store.view().layersById.get(item.layerId) || null;
}

function isSelected(id) {
  // SPEC-v16 3.1: coklu secimdeki oge de vurgulu dogar (tekli secimin rengiyle)
  return !!(store.selection && store.selection.kind === 'item' && store.selection.id === id) || store.isInMulti(id);
}

function companion(latlngs, opts) {
  return L.polyline(latlngs, {
    pane: 'zLines', ...opts, fill: false, interactive: false, pmIgnore: true, snapIgnore: true,
    lineCap: 'butt', lineJoin: 'round', className: 'zm-path zm-line-companion',
  });
}

// draw: false ise katmanlar kurulur ama haritaya eklenmez (toplu kurulumda cullNow karar verir)
function createEntry(item, draw = true) {
  const selected = isSelected(item.id);
  const extras = [];
  const heads = [];
  const under = [];
  const over = [];
  let main = null;
  // SPEC-v30: katmanlar gorunum merkezine en yakin dunya kopyasinda kurulur (g cizim geometrisi; kaydirma 0 iken saklanan
  // geometrinin kendisi). Etiket noktalari saklanan geometriden hesaplanip ayni kaydirmayla tasinir. 180'de kesik bicimde
  // saklanan cokgen (bolunen ya da aktarilan Cukotka) dikissiz birlesik cizim geometrisiyle (dg) cizilir.
  const dg = item.type === 'polygon' ? drawGeomOf(item.geometry) : item.geometry;
  const offs = dg !== item.geometry ? seamOffsets(item.geometry) : null;
  const cx = geomCenterLng(item.geometry);
  const shift = shiftAt(centerLngOf(map), cx);
  const g = shiftGeometry(dg, shift);
  const title = pick(item, 'title');

  switch (item.type) {
    case 'marker': {
      const ll = geomToLatLngs(g);
      main = L.marker(ll, {
        pane: 'zMarkers', icon: markerIcon(item, selected), keyboard: false,
        riseOnHover: true, pmIgnore: true, snapIgnore: false,
      });
      if (title) {
        const size = num(item.icon?.size, 36);
        extras.push(staticMarker(ll, tagIcon('zm-item-title', title, size / 2 + 2)));
      }
      break;
    }
    case 'label': {
      main = L.marker(geomToLatLngs(g), {
        pane: 'zItemLabels', icon: textIcon(item, selected), keyboard: false, pmIgnore: true, snapIgnore: true,
      });
      break;
    }
    case 'polygon': {
      main = L.polygon(geomToLatLngs(g), {
        pane: 'zRegions', ...areaStyle(item), pmIgnore: true, snapIgnore: false, className: 'zm-path',
      });
      if (item.kind === 'state' && title) {
        const p = shiftedLabelPoint(dg, shift);
        // yeni devlet adi ulke adlariyla ayni tarzda (v4 dogrulama Y1): buyuk harf JS'te, metnin diline gore
        extras.push(staticMarker(L.latLng(p[1], p[0]), tagIcon('zm-state-label', upperLabel(title))));
      }
      break;
    }
    case 'line':
    case 'arrow': {
      const parts = lineParts(item);
      const latlngs = geomToLatLngs(g);
      if (parts.under) under.push(companion(latlngs, parts.under));
      main = L.polyline(latlngs, {
        pane: 'zLines', ...parts.main, fill: false, pmIgnore: true, snapIgnore: false,
        ...(item.type === 'arrow' ? { lineCap: 'butt', lineJoin: 'round' } : {}),
        className: item.type === 'arrow' ? 'zm-path zm-arrow-body' : 'zm-path',
      });
      if (parts.over) over.push(companion(latlngs, parts.over));
      if (item.type === 'arrow') {
        const n = item.arrowHead === 'both' ? 2 : 1;
        for (let i = 0; i < n; i++) {
          heads.push(L.polygon([], {
            pane: 'zLines', fill: true, ...parts.head, pmIgnore: true, snapIgnore: true, className: 'zm-path zm-arrow-head',
          }));
        }
      }
      break;
    }
    case 'circle': {
      const ll = geomToLatLngs(g);
      const km = Number(item.radiusKm) || 1;
      main = L.circle(ll, {
        pane: 'zRegions', radius: km * 1000, ...areaStyle(item), pmIgnore: true, snapIgnore: false, className: 'zm-path',
      });
      extras.push(staticMarker(ll, L.divIcon({ className: 'zm-circle-center', html: '<span>+</span>', iconSize: [0, 0] })));
      const edge = circleEdge(g.coordinates, km);
      extras.push(staticMarker(L.latLng(edge[1], edge[0]), tagIcon('zm-radius-label', fmtKm(km), -8)));
      break;
    }
    default:
      return null;
  }

  // durum rozetleri (marker durumlari icons.js'de)
  if (item.type !== 'marker' && item.type !== 'label' && (item.status === 'unverified' || item.status === 'destroyed')) {
    const p = item.type === 'circle' ? g.coordinates : shiftedLabelPoint(dg, shift);
    const text = item.status === 'unverified' ? '???' : t('✕ İMHA', '✕ DESTROYED');
    const off = item.type === 'polygon' && item.kind === 'state' ? 12 : null;
    extras.push(staticMarker(L.latLng(p[1], p[0]), tagIcon(`zm-status-badge ${STATUS_CLASS[item.status]}`, text, off)));
  }

  // lit: ikonu vurgulu kurulan isaret ve metin vurgulu dogar; yol vurgusu haritaya eklenince kurulur (attachEntry)
  const entry = {
    item, main, under, over, heads, extras, group: null, geomKey: geomKey(item.geometry), shape: shapeKey(item),
    box: shiftBox(drawBox(item), shift), onMap: false, lit: selected && (item.type === 'marker' || item.type === 'label'), shift, cx,
    offs, raw: false,
  };
  entry.group = L.layerGroup([...under, main, ...over, ...heads, ...extras]);
  bindEvents(entry);
  if (draw && shouldDraw(item.id, entry.box)) attachEntry(entry);
  return entry;
}

// Ogenin kutusu cizim geometrisinden (kesik bicimli cokgen dikissiz; digerlerinde itemBox'in aynisi), kaydirmasiz
function drawBox(item) {
  if (item.type !== 'polygon') return itemBox(item);
  const dg = drawGeomOf(item.geometry);
  return dg === item.geometry ? itemBox(item) : itemBox({ ...item, geometry: dg });
}

// Etiket noktasi saklanan geometriden (kaydirma 0 iken eskisinin aynisi), cizim kaydirmasiyla
function shiftedLabelPoint(geom, shift) {
  const p = labelPoint(geom);
  return shift ? [p[0] + shift, p[1]] : p;
}

// Cember yaricap etiketinin yeri: merkezin 90 derece dogusu. turf boylami -180..180'e sarabilir; etiket merkezin
// kopyasinda kalsin diye merkeze en yakin kopyaya getirilir (merkez -180..180 icindeyse eskisiyle ayni nokta).
function circleEdge(center, km) {
  const edge = turf.destination(center, km, 90, { units: 'kilometers' }).geometry.coordinates;
  const d = shiftAt(center[0], edge[0]);
  return d ? [edge[0] + d, edge[1]] : edge;
}

// v49 D-8: ipucu dinleyicisi tarayicida yolu Tab sirasina sokar; adsiz duraklar olmasin (alanlar listeden secilir)
function skipTab(lyr) {
  const out = () => { const node = typeof lyr.getElement === 'function' ? lyr.getElement() : null; if (node) node.setAttribute('tabindex', '-1'); };
  out();
  lyr.on('add', out);
}

const MARKER_TIP_Y = -14;

function bindEvents(entry) {
  const id = entry.item.id;
  const interactive = [entry.main, ...entry.heads];
  for (const lyr of interactive) {
    lyr.on('click', (e) => onItemClick(e, id));
    const sticky = !(lyr instanceof L.Marker);
    lyr.bindTooltip(tooltipNode(entry.item), { sticky, direction: 'top', className: 'zm-tip', offset: sticky ? [0, -8] : [0, MARKER_TIP_Y] });
    if (sticky) skipTab(lyr);
  }
  const main = entry.main;
  syncCommandDbl(entry);
  if (main instanceof L.Marker) {
    // SPEC-v33 3.4: ad etiketi, menzil halkalari ve presence yongasi ikonla ayni karede gider (meridyen kopyasinda da:
    // eklerin konumu ikonun cizim cercevesindeki konumu)
    // Yonga mutlak konumla gider (isaret ve metinde yonganin noktasi ikonun noktasi): surukleme sirasinda gelen baska yama
    // yongayi yeniden cizse de ikondan ayrilmaz. Surukleme dragend'siz kesilirse (kayit silinir) removeEntry temizler.
    main.on('dragstart', () => {
      markerDragId = id;
      entry.dragFrom = main.getLatLng();
      ringDragStart(id, entry.dragFrom);
      followPointer(entry, true);
      foldApart(entry);
    });
    main.on('drag', () => {
      const at = main.getLatLng();
      for (const x of entry.extras) x.setLatLng(at);
      ringDragMove(at);
      if (entry.dragFrom) store.emit('item:drag', { id, phase: 'move', lat: at.lat, lng: at.lng });
    });
    main.on('dragend', () => {
      const from = entry.dragFrom;
      ringDragEnd();
      followPointer(entry, false);
      if (from) store.emit('item:drag', { id, phase: 'end' });
      entry.dragFrom = null;
      if (markerDragId === id) { markerDragId = null; dragEnded(); }
      if (droppedBack(entry, from)) return;
      // SPEC-v30: kaydirilmis kopyada surukleme kayda saklama cercevesinde gider (-173'ten -172'ye; 188 degil)
      const geometry = entryGeometry(entry);
      sendGeometry(id, geometry);
    });
  } else {
    main.on('pm:edit', () => scheduleSend(id));
    if (entry.item.type === 'arrow' || entry.item.type === 'line') {
      main.on('pm:markerdrag pm:vertexadded pm:vertexremoved pm:edit', () => {
        const e = entries.get(id);
        syncLineCompanions(e);
        updateArrowHeads(e);
      });
    }
    if (entry.item.type === 'circle') {
      main.on('pm:markerdrag pm:centerplaced pm:edit', () => moveCircleExtras(entries.get(id)));
    }
  }
}

function moveCircleExtras(entry) {
  if (!entry) return;
  const c = entry.main.getLatLng();
  const km = entry.main.getRadius() / 1000;
  const [center, edgeLabel] = entry.extras;
  if (center) center.setLatLng(c);
  if (edgeLabel) {
    const edge = circleEdge([c.lng, c.lat], km);
    edgeLabel.setLatLng(L.latLng(edge[1], edge[0]));
    edgeLabel.setIcon(tagIcon('zm-radius-label', fmtKm(km), -8));
  }
}

// ---- SPEC-v25 5.10: komutanlikta cift tik. Masada ham alan, delegede ve "Gozuyle bak"ta gorunumun komutanlik listesi.
let commandIdsView = null;
let commandIds = new Set();
function isCommandMarker(item) {
  if (!item || item.type !== 'marker') return false;
  if (item.command && typeof item.command === 'object') return true;
  const v = store.view();
  if (v !== commandIdsView) { commandIdsView = v; commandIds = new Set((v.commands || []).map((c) => c.id)); }
  return commandIds.has(item.id);
}

// Dinleyici yalniz komutanlik isaretinde: Sec aracinda cift tik yakinlastirmaz. Oteki aracta (cetvel) cift tik haritaya gecer;
// Leaflet isaretcisi kabarciklanmaz, elle iletilir
function onCommandDbl(e) {
  if (store.tool === 'select') return;
  map.fire('dblclick', { latlng: e.latlng, layerPoint: e.layerPoint, containerPoint: e.containerPoint, originalEvent: e.originalEvent });
}

function syncCommandDbl(entry) {
  if (!(entry.main instanceof L.Marker)) return;
  const want = isCommandMarker(entry.item);
  if (want === !!entry.cmdDbl) return;
  entry.cmdDbl = want;
  entry.main[want ? 'on' : 'off']('dblclick', onCommandDbl);
}

function onItemClick(e, id) {
  const tool = store.tool;
  if (tool === 'select') {
    L.DomEvent.stopPropagation(e);
    const oe = e.originalEvent || {};
    // SPEC-v25 7.4: secim bekleyen kip (pick.js) tiki alir; secim ve coklu kip calismaz
    if (store.pick) { store.emit('pick:item', { id, latlng: e.latlng || null, shiftKey: !!oe.shiftKey }); return; }
    // SPEC-v25 5.10: cift tikin ikinci tiki (dblclick Shift'te ve dokunmada gelmez); ekleme yalniz masada
    if (oe.detail === 2 && entries.has(id) && isCommandMarker(entries.get(id).item)) {
      store.emit('command:activate', { id, add: store.canMultiSelect() && (store.multiAdd === true || !!oe.shiftKey) });
      return;
    }
    // SPEC-v16 3.1: Kriz Masasi Shift+tik ile secime ekler ya da cikarir (multisel.js); delege, taraf gozu ve sunumda
    // Shift+tik bugunku gibi tekli secimdir
    // SPEC-v16 3.3: "Dokunarak ekle" acikken (store.multiAdd, kol A3) Shift'siz tik ve dokunma da ayni yoldan gider
    if (store.multiAdd === true && store.canMultiSelect()) { store.emit('multi:toggle', { id }); return; }
    if (e.originalEvent && e.originalEvent.shiftKey && store.canMultiSelect()) { store.emit('multi:toggle', { id }); return; }
    store.select({ kind: 'item', id });
    return;
  }
  if (tool === 'merge') {
    const e2 = entries.get(id);
    // yalniz poligon birlestirilir; digerleri tiki haritaya birakir (alttaki ulke bulunur)
    if (e2 && e2.item.type === 'polygon') {
      L.DomEvent.stopPropagation(e);
      store.emit('mapPick', { kind: 'item', id });
      return;
    }
  }
  // diger araclarda tik haritaya gecer. Yollar (poligon, cizgi) kendiliginden kabarcıklanir; Leaflet
  // isaretcisi kabarcıklanmaz, bu yuzden tik haritaya elle iletilir (C O1). Cetvel/cizim araclarinda
  // map.css ogeleri zaten tiklamaya kapatir; bu, kalan araclar (birlestirme) icindir.
  if (e.target instanceof L.Marker) {
    L.DomEvent.stopPropagation(e);
    map.fire('click', { latlng: e.latlng, layerPoint: e.layerPoint, containerPoint: e.containerPoint, originalEvent: e.originalEvent });
  }
}

// Cetvel icin yakalama: verilen noktaya ekranda px pikselden yakin isaretci, etiket ya da menzil merkezi. Yan yana acilmis ikon
// gorundugu yerde ve butun ikon boyunca yakalanir; donen yer hep kayitli yerdir (olcum acilmayla degismez)
export function snapLatLng(latlng, px = 12) {
  if (!map || !latlng) return null;
  const at = map.latLngToContainerPoint(latlng);
  let best = null;
  let bestD = Infinity;
  for (const e of entries.values()) {
    const type = e.item.type;
    if (!e.onMap || (type !== 'marker' && type !== 'label' && type !== 'circle')) continue;
    const ll = e.main.getLatLng();
    const p = map.latLngToContainerPoint(ll);
    const d = (e.apart ? p.add(e.apart) : p).distanceTo(at);
    const reach = e.apart ? Math.max(px, num(e.item.icon && e.item.icon.size, 36) / 2) : px;
    if (d <= reach && d <= bestD) { bestD = d; best = ll; }
  }
  return best;
}

// SPEC-v33 3.4, 3.6: isaret suruklemesi dragend'siz kesilirse (kayit silinir ya da surukleme kapatilir; Leaflet dragend
// dinleyicisini kaldirip sonra bitirir) halkalar ve yonga saklanan yere doner, ertelenen cakisma cozumu kosar
function abortMarkerDrag(e) {
  const id = e.item.id;
  unfoldApart(e);
  followPointer(e, false);
  if (e.dragFrom) {
    e.dragFrom = null;
    if (ringDrag && ringDrag.id === id) ringDragEnd();
    store.emit('item:drag', { id, phase: 'revert' });
  }
  if (markerDragId === id) {
    markerDragId = null;
    collideAfterDrag = true;
    queueMicrotask(dragEnded);
  }
}

// Isaret su an surukleniyor mu. Leaflet 1.9.4 MarkerDrag'de moving() yok (yalniz Map.Drag'de); Draggable'in _moving bayragi
// ilk fare adiminda kalkar, birakista ya da disable'da iner. moving() veren katman (ileride ya da test) once o.
export function markerDragMoving(main) {
  const dr = main && main.dragging;
  if (!dr) return false;
  if (typeof dr.moving === 'function') return !!dr.moving();
  return !!(dr._draggable && dr._draggable._moving);
}

const sayNotMoved = () => ctx.ui.toast(t('Taşıma yapılmadı: öğe ya da harita bu sırada değişti', 'Not moved: the item or the map changed meanwhile'), 'warn');

function removeEntry(id) {
  const e = entries.get(id);
  if (!e) return;
  if (e.dragFrom && markerDragMoving(e.main)) sayNotMoved();
  abortMarkerDrag(e);
  if (editingId === id) stopEditing();
  if (e.main && e.main.pm && e.main.pm.enabled && e.main.pm.enabled()) e.main.pm.disable();
  e.group.remove();
  entries.delete(id);
  if (selectedId === id) selectedId = null;
  if (menuPinId === id) menuPinId = null;
}

// ---------------------------------------------------------------- guncelleme

function visibleItems() {
  const v = store.view();
  const order = new Map(v.layers.map((l, i) => [l.id, i]));
  return v.items
    .filter((it) => store.isLayerShown(it.layerId))
    // listede ustteki katman haritada ustte: once alttakiler cizilir
    .sort((a, b) => (order.get(b.layerId) ?? 999) - (order.get(a.layerId) ?? 999));
}

function rebuildAll() {
  for (const id of [...entries.keys()]) removeEntry(id);
  for (const item of visibleItems()) {
    try {
      const e = createEntry(item, false);
      if (e) entries.set(item.id, e);
    } catch (err) {
      console.error('[render] oge cizilemedi', item.id, err);
    }
  }
  paletteSig = currentPaletteSig();
  orderSig = layerOrderSig();
  selectedId = null;
  // katmanlar haritaya cullNow ile eklenir (buyuk haritada parca parca, en son katman sirasina dizilir)
  cullNow();
  applySelection();
}

// ---------------------------------------------------------------- katman sirasi (genel denetim O9)
// Yollar (alan, cizgi, ok) pane'in SVG'sinde eklenme sirasiyla ust uste biner. Tek oge yeniden eklenince en uste
// cikiyordu; secim de kalici bringToFront yapiyordu. Sira burada katman listesine gore yeniden kurulur.

let orderSig = '';
const RESTACK_ALL_OVER = 20; // bundan cok oge yer degistiriyorsa butun sira bastan dizilir
const BULK_REBUILD_OVER = 200; // tek yamada bundan cok oge: tek tek islemek tam cizimden yavas (O10)

function layerOrderSig() {
  return store.view().layers.map((l) => l.id).join('|');
}

function pathNodes(entry) {
  if (!entry || !entry.main || entry.main instanceof L.Marker) return [];
  return [...entry.under, entry.main, ...entry.over, ...entry.heads].map((l) => l && l._path).filter(Boolean);
}

// Secili oge (vurgu) her zaman ustte kalir
function raiseSelected() {
  const e = selectedId ? entries.get(selectedId) : null;
  if (!e || !e.main || e.main instanceof L.Marker || !e.main.bringToFront) return;
  e.under.forEach((l) => l.bringToFront());
  e.main.bringToFront();
  e.over.forEach((l) => l.bringToFront());
  e.heads.forEach((h) => h.bringToFront());
}

// Bir ogenin yollarini sirasina yerlestir: ayni SVG grubundaki, sirada kendinden sonra gelen ilk ogenin onune
function placeInOrder(id, list, pos) {
  const nodes = pathNodes(entries.get(id));
  if (!nodes.length) return;
  const parent = nodes[0].parentNode;
  if (!parent) return;
  let anchor = null;
  for (let i = (pos.get(id) ?? list.length) + 1; i < list.length && !anchor; i++) {
    const other = list[i].id;
    if (other === selectedId) continue;
    anchor = pathNodes(entries.get(other)).find((n) => n.parentNode === parent) || null;
  }
  for (const n of nodes) if (n.parentNode === parent) parent.insertBefore(n, anchor);
}

function restackAll() {
  for (const item of visibleItems()) {
    for (const n of pathNodes(entries.get(item.id))) if (n.parentNode) n.parentNode.appendChild(n);
  }
  raiseSelected();
}

function restackItems(ids) {
  if (!ids.length) return;
  if (ids.length > RESTACK_ALL_OVER) { restackAll(); return; }
  const list = visibleItems();
  const pos = new Map(list.map((it, i) => [it.id, i]));
  for (const id of ids) if (id !== selectedId) placeInOrder(id, list, pos);
  raiseSelected();
}

// Katman yamasi ya da yerel goster/gizle: butun ogeleri yeniden kurmadan yalniz gorunen kumeyi ve sirayi esitle (O8).
// Geoman ile duzenlenen oge yerinde kalir.
function syncLayers() {
  const want = visibleItems();
  const wantIds = new Set(want.map((it) => it.id));
  for (const id of [...entries.keys()]) if (!wantIds.has(id)) removeEntry(id);
  let added = false;
  for (const item of want) {
    if (entries.has(item.id)) continue;
    try {
      const e = createEntry(item, false);
      if (e) { entries.set(item.id, e); added = true; }
    } catch (err) {
      console.error('[render] oge cizilemedi', item.id, err);
    }
  }
  const sig = layerOrderSig();
  cullNow();
  if (added || sig !== orderSig) restackAll();
  orderSig = sig;
}

function sameShape(entry, item) {
  if (!entry.main) return false;
  if (entry.item.type !== item.type) return false;
  const cur = entryGeometry(entry);
  if (geomKey(cur) !== geomKey(item.geometry)) return false;
  if (item.type === 'circle') {
    return Math.abs(entry.main.getRadius() - (item.radiusKm || 0) * 1000) < 1;
  }
  return true;
}

// SPEC-v33 3.4 ve 3.5: yalniz geometrisi degisen oge yamasi ogeyi silip kurmaz; katmanlar (ikon, ad, yol, ekler)
// yerinde tasinir, DOM dugumleri, katman sirasi ve cakisma cozumunun son sonucu ayni kalir. Ikonu ya da cizimi
// etkileyen alan degistiyse bugunku gibi yeniden kurulur. updatedAt sunucuda her yazimda oynar, haritada cizilmez
// (yalniz denetcinin "Son guncelleme" satiri).
const GEOMETRY_ONLY = new Set(['geometry', 'updatedAt']);
const IN_PLACE_TYPES = new Set(['marker', 'label', 'circle', 'line', 'arrow', 'polygon']);
const movedInPlace = new Set(); // bu yamada yerinde tasinan ogeler (applySelection vurguyu kurmaz, sira yeniden dizilmez)
const attachedInPlace = new Set(); // bunlardan haritaya yeni eklenenler: Leaflet yolu SVG'nin sonuna ekler, sira dizilir

// Yerinde tasinabilir mi: ayni tur, yalniz geometri farkli. Duzenlenen yol (Geoman acik) ve 180'de kesik bicimli cokgen
// (dikissiz cizim geometrisi, seamOffsets) bugunku yoldan gider.
function canRelocate(entry, item) {
  const main = entry && entry.main;
  if (!main || !item || !IN_PLACE_TYPES.has(item.type) || entry.item.type !== item.type) return false;
  if (!item.geometry || !Array.isArray(item.geometry.coordinates)) return false;
  if (entry.offs || entry.raw) return false;
  if (item.type === 'polygon' && drawGeomOf(item.geometry) !== item.geometry) return false;
  if (editingId === item.id && !(main instanceof L.Marker)) return false;
  return true;
}

// Katmanlari geometrinin yeni yerine koyar (createEntry'deki noktalarin aynisi); kayit alanlari (kutu, kaydirma) da.
// entry.item'e dokunmaz. Doner: oge bu tasimayla haritaya yeni eklendi mi (yollari katman sirasina dizilmeli).
function relocateLayers(entry, item) {
  const geometry = item.geometry;
  const main = entry.main;
  entry.geomKey = geomKey(geometry);
  entry.cx = geomCenterLng(geometry);
  entry.shift = shiftAt(centerLngOf(map), entry.cx);
  entry.box = shiftBox(drawBox(item), entry.shift);
  const g = shiftGeometry(geometry, entry.shift);
  switch (item.type) {
    case 'marker':
    case 'label': {
      const at = geomToLatLngs(g);
      main.setLatLng(at);
      for (const x of entry.extras) x.setLatLng(at);
      break;
    }
    case 'circle': {
      const at = geomToLatLngs(g);
      main.setLatLng(at);
      const [center, edgeLabel, ...rest] = entry.extras;
      if (center) center.setLatLng(at);
      if (edgeLabel) {
        const edge = circleEdge(g.coordinates, (Number(item.radiusKm) || 1));
        edgeLabel.setLatLng(L.latLng(edge[1], edge[0]));
      }
      for (const x of rest) x.setLatLng(at); // durum rozeti merkezde
      break;
    }
    default: {
      const latlngs = geomToLatLngs(g);
      main.setLatLngs(latlngs);
      for (const l of [...entry.under, ...entry.over]) l.setLatLngs(latlngs);
      if (entry.extras.length) {
        const pt = shiftedLabelPoint(geometry, entry.shift); // devlet adi ve durum rozeti etiket noktasinda
        const at = L.latLng(pt[1], pt[0]);
        for (const x of entry.extras) x.setLatLng(at);
      }
      if (item.type === 'arrow' && entry.onMap) updateArrowHeads(entry); // haritada degilse attachEntry kurar
    }
  }
  if (!entry.onMap && shouldDraw(item.id, entry.box)) { attachEntry(entry); return true; }
  return false;
}

function moveInPlace(entry, item) {
  if (entry.late || !canRelocate(entry, item)) return false;
  if (!onlyFieldsDiffer(entry.item, item, GEOMETRY_ONLY, true)) return false;
  const key = geomKey(item.geometry);
  // SPEC-v33 3.5: coklu tasimada katmanlar birakis karesinde tahmin edilen yere kondu; yama ayni yeri getirdiyse is yok
  if (entry.predicted && entry.predicted === key) {
    entry.item = item;
    entry.predicted = null;
    entry.predGeom = null;
    movedInPlace.add(item.id);
    return true;
  }
  // geometrisi degismeyen cagri (renk etiketi, gorunum degisimi gibi dis durumla tazeleme) bugunku gibi yeniden kurar
  if (!entry.predicted && geomKey(entry.item.geometry) === key) return false;
  entry.item = item;
  entry.predicted = null;
  entry.predGeom = null;
  movedInPlace.add(item.id);
  // surukleyenin elindeki ikon yerinden alinmaz: birakis kendi geometrisini gonderir, yankisi yine buradan gecer
  const main = entry.main;
  if (markerDragMoving(main)) return true;
  if (relocateLayers(entry, item)) attachedInPlace.add(item.id);
  return true;
}

// SPEC-v33 3.5: coklu tasimanin birakis karesinde ogeler sunucunun hesaplayacagi yere (shared/move.js ile ayni hesap)
// yerinde konur; store degismez. moves: [[id, geometry]]. Doner: konan kimlikler (cizim kaydi olmayan atlanir).
// Hepsi ya da hicbiri: cizim kaydi olan bir oge yerinde tasinamiyorsa (180'de kesik cokgen, duzenlenen yol) hicbiri konmaz,
// denetleyici eski yola (hayalet yanita kadar) duser; boylece grubun bir kismi eski yerde hayaletsiz kalmaz.
export function previewMove(moves) {
  const list = [];
  for (const [id, geometry] of moves || []) {
    const e = entries.get(id);
    if (!e) continue; // cizilmeyen oge (gizli katman): yama gelince kurulur
    if (!geometry || !canRelocate(e, { ...e.item, geometry })) return [];
    list.push([e, geometry]);
  }
  const done = [];
  const attached = [];
  for (const [e, geometry] of list) {
    if (relocateLayers(e, { ...e.item, geometry })) attached.push(e.item.id);
    e.predicted = geomKey(geometry);
    e.predGeom = geometry;
    done.push(e.item.id);
  }
  if (attached.length) restackItems(attached);
  if (done.length) {
    scheduleCull();
    spreadMarkers(); // yeni yerdeki acilma ayni karede: tasinan ikon eski yiginin payiyla gorunmesin
    store.emit('items:predicted', { ids: done });
  }
  return done;
}

// Ret ya da zaman asimi: hala tahmin yerinde duran ogeler saklanan yerine doner (yama gelmisse tahmin silinmistir)
export function revertPreview(ids) {
  let n = 0;
  const attached = [];
  for (const id of ids || []) {
    const e = entries.get(id);
    if (!e || !e.predicted) continue;
    e.predicted = null;
    e.predGeom = null;
    n++;
    // surukleyenin elindeki isaret yerinden alinmaz: dragend kendi geometrisini gonderir, kesilirse stopEditing geri koyar
    if (markerDragMoving(e.main)) continue;
    if (canRelocate(e, e.item)) { if (relocateLayers(e, e.item)) attached.push(id); } else upsertItem(id, true);
  }
  if (attached.length) restackItems(attached);
  if (n) {
    scheduleCull();
    queueCollisions(); // ret ya da zaman asimi store'u degistirmez: geri donen ad ve rozetler eski yere gore yeniden cozulur
    store.emit('items:predicted', { ids: ids.filter((id) => entries.has(id)) });
  }
  return n;
}

// SPEC-v33 3.5: iyimser tahminle yeni yere konmus ogenin tahmini geometrisi (yoksa null). Isarete bagli cizimler (komuta
// bagi ve rozeti, presence yongasi) bunu kullanir; tahmin konunca ve kalkinca 'items:predicted' yayilir.
export function predictedGeometry(id) {
  const e = entries.get(id);
  return e && e.predicted ? e.predGeom || null : null;
}

// batch: toplu yamada sira ve secim donguden sonra bir kez kurulur (O10)
function upsertItem(id, force = false, batch = false) {
  const item = store.view().itemsById.get(id);
  if (!item || !store.isLayerShown(item.layerId)) { removeEntry(id); return; }
  const existing = entries.get(id);
  // duzenlenmekte olan ogenin kendi yankimiz: dugumleri bozma, yalniz stili tazele
  if (!force && existing && editingId === id && item.type !== 'marker' && item.type !== 'label' && sameShape(existing, item)
      && existing.item.arrowHead === item.arrowHead && existing.item.kind === item.kind
      && existing.item.title === item.title && existing.item.titleEn === item.titleEn
      && existing.item.status === item.status && existing.shape === shapeKey(item)) {
    existing.item = item;
    restyleInPlace(existing);
    return;
  }
  if (!force && existing && moveInPlace(existing, item)) {
    if (batch) return;
    if (attachedInPlace.has(id)) restackItems([id]);
    applySelection();
    movedInPlace.clear();
    attachedInPlace.clear();
    return;
  }
  // eldeki isaretin kendisi degisti (ad, kuvvet, ikon): surukleme kesilmez; yeni hali birakis yankisi ya da redrawLate kurar
  if (!force && existing && existing.dragFrom && markerDragMoving(existing.main) && existing.item.type === item.type) {
    existing.item = item;
    existing.late = true;
    if (!batch) applySelection();
    return;
  }
  removeEntry(id);
  try {
    const e = createEntry(item);
    if (e) entries.set(id, e);
  } catch (err) {
    console.error('[render] oge cizilemedi', id, err);
  }
  if (batch) return;
  restackItems([id]);
  applySelection();
}

function restyleInPlace(entry) {
  const item = entry.item;
  entry.cx = geomCenterLng(item.geometry);
  entry.box = shiftBox(drawBox(item), entry.shift); // SPEC-v30: cizim cercevesinde
  if (item.type === 'arrow' || item.type === 'line') {
    const parts = lineParts(item);
    entry.main.setStyle(parts.main);
    if (parts.under) entry.under.forEach((l) => l.setStyle(parts.under));
    if (parts.over) entry.over.forEach((l) => l.setStyle(parts.over));
    entry.heads.forEach((h) => h.setStyle(parts.head));
    syncLineCompanions(entry);
    updateArrowHeads(entry);
  } else if (entry.main.setStyle) {
    entry.main.setStyle(areaStyle(item));
  }
  if (selectedId === item.id) applySelectedWeight(entry, true);
  for (const lyr of [entry.main, ...entry.heads]) lyr.setTooltipContent(tooltipNode(item));
}

// ---------------------------------------------------------------- renk etiketleri (palet)

function currentPaletteSig() {
  return new Map(palette().map((p) => [p.id, JSON.stringify([p.color, p.color2, p.pattern, p.fg])]));
}

function usesPalette(item, ids) {
  const sid = item.style && item.style.paletteId;
  const iid = item.icon && item.icon.paletteId;
  return (sid && ids.has(sid)) || (iid && ids.has(iid));
}

// Bir etiketin rengi degisince o etiketi kullanan ogeleri yeniden ciz
function onPaletteChange() {
  const now = currentPaletteSig();
  const changed = new Set();
  for (const [id, sig] of now) if (paletteSig.get(id) !== sig) changed.add(id);
  for (const id of paletteSig.keys()) if (!now.has(id)) changed.add(id);
  paletteSig = now;
  if (!changed.size) return;
  for (const [id, e] of [...entries]) {
    if (usesPalette(e.item, changed)) upsertItem(id, editingId !== id);
  }
}

// SPEC-v18 5 (M2): cizili hicbir ogeye dokunmayan yamada etiket cakismasi yeniden hesaplanmaz. Saf karar; wasDrawn ve
// isDrawn: oge yamadan once / sonra haritada cizili mi. Ulke adlari kendi 'countryLabelsRedrawn' olayiyla ister.
export function collisionNeeded(detail, wasDrawn, isDrawn) {
  if (!detail || detail.full) return true;
  if (detail.meta) return false;
  if (detail.layers || detail.palette || detail.profiles) return true;
  const it = detail.items || {};
  for (const id of [...(it.upsert || []), ...(it.remove || [])]) if (wasDrawn(id) || isDrawn(id)) return true;
  return false;
}
let collideDirty = true; // son 'change' yamasi cizili bir ogeye dokundu mu (onChange yazar, cakisma dinleyicisi okur)
const drawnNow = (id) => { const e = entries.get(id); return !!(e && e.onMap); };

// Yama yerinde tasinacak mi (yan etkisiz; moveInPlace'in karariyla ayni: tahmin var ya da geometri gercekten degisti).
// Yalniz updatedAt'i degisen oge (toplu gorunurluk, ayni durumun yeniden uygulanmasi) upsertItem'da yeniden kurulur: yapisal.
function geometryOnlyPatch(id) {
  const e = entries.get(id);
  const it = e ? store.view().itemsById.get(id) : null;
  return !!(it && store.isLayerShown(it.layerId) && canRelocate(e, it) && onlyFieldsDiffer(e.item, it, GEOMETRY_ONLY, true)
    && !e.late && (e.predicted || geomKey(e.item.geometry) !== geomKey(it.geometry)));
}

// Yapisal mi (toplu esik sayimi): kaydi olan oge yalniz geometri degismediyse; kaydi olmayan oge yalniz su an gorunen bir
// katmandaysa (gercek ekleme ya da gorunur katmana gecis; gizli katmandaki oge icin upsertItem is yapmaz)
function structuralPatch(id) {
  if (entries.has(id)) return !geometryOnlyPatch(id);
  const it = store.view().itemsById.get(id);
  return !!(it && store.isLayerShown(it.layerId));
}

function listOrderOnly(id) {
  const e = entries.get(id);
  const it = e ? store.view().itemsById.get(id) : null;
  // yalniz numara degistiyse; ayni numarali yeniden gonderim (baska bir nedenle) bugunku gibi yeniden cizilir
  if (!it || e.item.listOrder === it.listOrder || !onlyListOrderDiffers(e.item, it, true)) return false; // yama JSON'dan: yapisal
  e.item = it;
  return true;
}

function onChange(detail) {
  collideDirty = true;
  if (!detail || detail.full) { rebuildAll(); return; }
  // kayit saati, cevrimici listesi, gunluk: harita degismedi (Y1)
  if (detail.meta) return;
  const items = detail.items || { upsert: [], remove: [] };
  // SPEC-v31 2: yalniz panel sirasi (listOrder) degisen oge haritada yeniden cizilmez; cizim sirasi ve dugumler aynen kalir
  const ups = (items.upsert || []).filter((id) => !listOrderOnly(id));
  const rems = items.remove || [];
  // SPEC-v33 3.5: esik yalniz yapisal degisimde (ekleme, silme, tur, ikon, gorunurluk...); yalniz geometrisi degisen
  // oge sayisindan bagimsiz yerinde tasinir, isaret bolmesi bosalmaz
  if (rems.length > BULK_REBUILD_OVER || (ups.length + rems.length > BULK_REBUILD_OVER
      && ups.filter(structuralPatch).length + rems.length > BULK_REBUILD_OVER)) { rebuildAll(); return; }
  if (detail.commands) for (const e of entries.values()) syncCommandDbl(e); // SPEC-v25 5.10: degisen agac oge yamasi getirmez
  const drawnBefore = new Set([...ups, ...rems].filter(drawnNow));
  if (detail.palette) onPaletteChange();
  for (const id of rems) removeEntry(id);
  for (const id of ups) upsertItem(id, false, true);
  // katman yamasi: gorunen kume ve sira; taraf yamasi: yalniz duzenleme yetkisi (O8)
  if (detail.layers) syncLayers();
  else restackItems(ups.filter((id) => entries.has(id) && (!movedInPlace.has(id) || attachedInPlace.has(id))));
  if (ups.length || rems.length || detail.layers || detail.profiles) applySelection();
  movedInPlace.clear();
  attachedInPlace.clear();
  // oge sayisi CULL_OVER sinirini gecmis ya da altina inmis olabilir
  if (ups.length || rems.length) scheduleCull();
  if (ecoNamesTouched(detail)) refreshEcoBadges(); // SPEC-v36 6.2: rozet ipucundaki ad ve para birimi
  collideDirty = collisionNeeded(detail, (id) => drawnBefore.has(id), drawnNow);
}

// ---------------------------------------------------------------- secim ve duzenleme

function canMoveOnMap(item) {
  if (!item || store.tool !== 'select') return false;
  if (!store.canEdit(item)) return false;
  const layer = layerOf(item);
  if (layer && layer.locked) return false;
  return true;
}

// Secim gorunumu (SPEC-v4 1): oge kendi sekliyle belli olur, etrafina kutu cizilmez. Alan/cizgi/ok konturu
// kalinlasir ve yumusak parlar (map.css path.zm-selected), ikon halka alir, metin alti cizilir.
const SELECT_WEIGHT_PLUS = 1.5;

function baseWeight(item) {
  if (item.type === 'line' || item.type === 'arrow') return lineParts(item).main.weight;
  return num(item.style?.weight, 2);
}

function applySelectedWeight(entry, on) {
  const lyr = entry && entry.main;
  if (!lyr || lyr instanceof L.Marker || !lyr.setStyle) return;
  const w = baseWeight(entry.item);
  lyr.setStyle({ weight: on ? w + SELECT_WEIGHT_PLUS : w });
}

function setHighlight(entry, on) {
  if (!entry) return;
  entry.lit = !!on; // haritadan cikip donunce vurgunun yeniden kurulmasi icin (attachEntry)
  const item = entry.item;
  if (item.type === 'marker') {
    putIcon(entry, markerIcon(item, on));
    entry.main.setZIndexOffset(on ? 1000 : 0);
    if (entry.onMap) applyCollideState(entry); // SPEC-v33 3.6: yeni ikonun seviye rozeti son sonucla
  } else if (item.type === 'label') {
    putIcon(entry, textIcon(item, on));
  } else {
    for (const lyr of [entry.main, ...entry.heads]) {
      const node = lyr.getElement && lyr.getElement();
      if (node) node.classList.toggle('zm-selected', on);
    }
    applySelectedWeight(entry, on);
    if (on && entry.main.bringToFront) {
      entry.under.forEach((l) => l.bringToFront());
      entry.main.bringToFront();
      entry.over.forEach((l) => l.bringToFront());
      entry.heads.forEach((h) => h.bringToFront());
    } else if (!on) {
      // secim kalkinca oge katman sirasindaki yerine doner (O9)
      const list = visibleItems();
      placeInOrder(item.id, list, new Map(list.map((it, i) => [it.id, i])));
    }
  }
}

function startEditing(entry) {
  const item = entry.item;
  if (item.type === 'marker' || item.type === 'label') {
    if (entry.main.dragging) entry.main.dragging.enable();
    editingId = item.id;
    return;
  }
  // ulkenin siniri secince degil "Sınırı düzenle" ile degisir (SPEC-v46 3.5): kazara cekilen dugum nufusu ve ekonomiyi oynatirdi
  if (item.type === 'polygon' && item.kind === 'state' && store.isAdmin()) { editingId = null; return; }
  const lyr = entry.main;
  // cok dugumlu alanlarda (ulkeden bolunmus parca gibi) dugum duzenlemesi istek uzerine acilir
  if (!forced.has(item.id) && vertexCount(item.geometry) > VERTEX_EDIT_LIMIT) {
    editingId = null;
    return;
  }
  if (!lyr.pm) {
    lyr.options.pmIgnore = false;
    L.PM.reInitLayer(lyr);
  }
  if (!lyr.pm) return;
  // kesik bicimli cokgen: Geoman saklanan dugum yapisini duzenler (parca basina kaydirilmis; kayit v29 ile ayni bicimde)
  if (entry.offs && !entry.raw) {
    entry.raw = true;
    lyr.setLatLngs(seamLatLngs(entry));
  }
  lyr.pm.enable({
    allowSelfIntersection: item.type !== 'polygon',
    snappable: true,
    snapDistance: 12,
    draggable: false,
  });
  editingId = item.id;
}

const VERTEX_EDIT_LIMIT = 1500;
const forced = new Set(); // dugum siniri asilsa da duzenlemesi acilan ogeler

function vertexCount(g) {
  const walk = (c) => (typeof c[0] === 'number' ? 1 : c.reduce((n, x) => n + walk(x), 0));
  try { return g && g.type !== 'Point' ? walk(g.coordinates) : 0; } catch { return 0; }
}

// Inspector: "Dugumleri duzenle" (buyuk alanlar icin elle acma)
export function needsVertexUnlock(id) {
  const e = entries.get(id);
  if (!e || e.item.type === 'marker' || e.item.type === 'label' || e.item.type === 'circle' || (e.item.kind === 'state' && store.isAdmin())) return false;
  return !forced.has(id) && vertexCount(e.item.geometry) > VERTEX_EDIT_LIMIT;
}

export function unlockVertexEdit(id) {
  forced.add(id);
  if (editingId === id) stopEditing();
  refreshInteractivity();
}

function stopEditing() {
  const id = editingId;
  editingId = null;
  const e = id && entries.get(id);
  if (!e) return;
  if (e.main instanceof L.Marker) {
    const cut = !!e.dragFrom;
    if (e.main.dragging) e.main.dragging.disable();
    if (cut) {
      // surukleme yarida kesildi: konum gonderilmedi, ikon ve ekleri saklanan yere doner
      abortMarkerDrag(e);
      if (canRelocate(e, e.item)) relocateLayers(e, e.item);
      redrawLate(e);
      const sel = store.selection;
      if ((store.tool === 'select' && sel && sel.id === id) || !store.view().itemsById.has(id)) sayNotMoved(); // birakan kullanici degil: kilitlendi ya da silindi
      updateRangeRings(); // halkalar saklanan merkezden (imza abortMarkerDrag'de silindi)
    }
  } else if (e.main.pm && e.main.pm.enabled && e.main.pm.enabled()) {
    e.main.pm.disable();
  }
  if (pendingSend.has(id)) flushSend(id);
  // kesik bicimli cokgen dikissiz cizime doner (gonderilen degisiklik yankiyla gelince oge yeniden kurulur)
  if (e.raw) {
    e.raw = false;
    e.main.setLatLngs(seamLatLngs(e));
  }
}

function applySelection() {
  const sel = store.selection;
  const want = sel && sel.kind === 'item' && entries.has(sel.id) ? sel.id : null;
  const prev = selectedId;
  if (selectedId && selectedId !== want) {
    setHighlight(entries.get(selectedId), false);
    forced.delete(selectedId);
  }
  // secili oge ekran disinda olsa da cizilir (panelden secim, odaklama): vurgu ve Geoman haritadaki katmanda calisir
  if (want) {
    const e = entries.get(want);
    if (!e.onMap) { attachEntry(e); restackItems([want]); }
    // SPEC-v33 3.4: yerinde tasinan secili isaretin vurgulu ikonu zaten kurulu; yeniden kurmak DOM'u bosuna degistirir
    if (!(want === prev && e.lit && movedInPlace.has(want))) setHighlight(e, true);
  }
  selectedId = want;
  refreshInteractivity();
  updateRangeRings();
  // secimi kalkan oge ekran disindaysa bir sonraki gecisle cikar
  if (prev && prev !== want) scheduleCull();
}

// ---- SPEC-v16 3.1: coklu secim vurgusu. Onceki ve yeni kume farkina setHighlight.
// SPEC-v18 5 (M1): ekran disindaki oge artik haritaya eklenmez; yalniz cizili olanin vurgusu acilir ya da kapanir,
// multiLit butun kumeyi tutar. Cizili olmayan oge haritaya eklenince vurgusu attachEntry'de kurulur.
let multiLit = new Set();
let multiDrawnChanged = false; // son applyMultiHighlight cizili bir ogenin vurgusunu degistirdi mi (cakisma ister)
function applyMultiHighlight() {
  const want = new Set((store.multi || []).filter((id) => entries.has(id)));
  multiDrawnChanged = false;
  for (const id of multiLit) {
    if (want.has(id) || id === selectedId) continue;
    const e = entries.get(id);
    if (e && e.onMap) { setHighlight(e, false); multiDrawnChanged = true; }
  }
  for (const id of want) {
    if (multiLit.has(id)) continue;
    const e = entries.get(id);
    if (e.onMap) { setHighlight(e, true); multiDrawnChanged = true; }
  }
  multiLit = want;
}

function refreshInteractivity() {
  const entry = selectedId ? entries.get(selectedId) : null;
  const should = entry && canMoveOnMap(entry.item) ? selectedId : null;
  if (editingId && editingId !== should) stopEditing();
  if (should && editingId !== should) startEditing(entry);
}

// ---------------------------------------------------------------- menzil daireleri (SPEC-v5 5)
// Secili ogenin menzilli birlikleri (atis bicimi "direct" olmayanlar) icin kesik daire. Yalniz Kriz Masasinda,
// gecici cizim: oturuma kaydedilmez, secim kalkinca silinir.

const EARTH_KM_PER_DEG = 111.2;
let rangeGroup = null;
let rangeSig = '';

function rangeRings(item) {
  const byKm = new Map();
  const types = new Map((store.raw.unitTypes || []).map((u) => [u.id, u]));
  for (const line of item.forces || []) {
    const u = types.get(line.typeId);
    const cat = u ? unitCategory(u.category) : null;
    // Duzeltme U-3: hava grubu tanimli ucak gemisinin halkasi gemideki hava araclarinin en uzun menzili
    const reach = u ? wingReachKm(line, store.raw.unitTypes || []) : null;
    const km = reach !== null ? reach : u ? Number(u.rangeKm) : 0;
    if (!cat || cat.fire === 'direct' || !(km > 0) || !(Number(line.count) > 0)) continue;
    // karargahin halkasi menzil degil komuta alanidir (SPEC-v8 2. asama): etiket bunu soyler
    const label = reach !== null ? `${pick(u, 'name')} (${t('hava grubu', 'air wing')})`
      : cat.fire === 'command' ? `${pick(u, 'name')} (${t('komuta alanı', 'command area')})`
      : cat.fire === 'support' ? `${pick(u, 'name')} (${t('ikmal alanı', 'supply area')})`
        : cat.fire === 'jammer' ? `${pick(u, 'name')} (${t('karıştırma alanı', 'jamming area')})` : pick(u, 'name'); // EN terim tek: forces.js 'Command area' (gece duzeltme D-3); SPEC-v9 1.3 karistirma alani
    if (!byKm.has(km)) byKm.set(km, []);
    if (!byKm.get(km).includes(label)) byKm.get(km).push(label);
  }
  return [...byKm.entries()].sort((a, b) => a[0] - b[0]);
}

// SPEC-v33 3.4: isaret surukleniyorken halkalar ve etiketleri ayni farkla tasinir, karede en cok bir kez. Birakista imza
// silinir: yama (ya da ret halinde eski yer) halkalari dogru merkezden yeniden kurar.
let ringDrag = null;
const nextFrame = (fn) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(fn) : setTimeout(fn, 16));
const dropFrame = (h) => (typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame(h) : clearTimeout(h));
function ringDragStart(id, from) {
  ringDragEnd();
  if (!rangeGroup || selectedId !== id || typeof rangeGroup.eachLayer !== 'function') return;
  const layers = [];
  rangeGroup.eachLayer((l) => { if (typeof l.getLatLng === 'function') layers.push([l, l.getLatLng()]); });
  if (layers.length) ringDrag = { id, from, to: from, layers, raf: 0 };
}
function ringDragMove(to) {
  const rd = ringDrag;
  if (!rd) return;
  rd.to = to;
  if (rd.raf) return;
  rd.raf = nextFrame(() => {
    rd.raf = 0;
    if (ringDrag !== rd) return;
    const dLat = rd.to.lat - rd.from.lat;
    const dLng = rd.to.lng - rd.from.lng;
    for (const [l, o] of rd.layers) l.setLatLng(L.latLng(o.lat + dLat, o.lng + dLng));
  });
}
function ringDragEnd() {
  if (!ringDrag) return;
  if (ringDrag.raf) dropFrame(ringDrag.raf);
  ringDrag = null;
  rangeSig = '';
}

function updateRangeRings() {
  // isViewingAs tur onizlemesini de kapsar (SPEC-v17 U-3): menzil halkalari canli veriyi okur, onizlemede cizilmez
  const item = selectedId && store.isAdmin() && !store.isViewingAs() ? store.rawItem(selectedId) : null;
  const rings = item && item.type === 'marker' ? rangeRings(item) : [];
  const center = rings.length ? item.geometry.coordinates : null;
  // SPEC-v30: halka isaretin cizildigi dunya kopyasinda (kaydirma imzada: gorunum 180'i asinca yeniden cizilir)
  const shift = center ? drawShift(store.view().itemsById.get(item.id) || item) : 0;
  const sig = JSON.stringify([center, rings, shift]);
  if (sig === rangeSig) return;
  rangeSig = sig;
  if (rangeGroup) rangeGroup.clearLayers();
  if (!rings.length) return;
  if (!rangeGroup) rangeGroup = L.layerGroup().addTo(map);
  const lng = center[0] + shift;
  const lat = center[1];
  for (const [km, names] of rings) {
    L.circle([lat, lng], {
      radius: km * 1000, pane: 'zMeasure', className: 'zm-range-ring', interactive: false, fill: false,
      weight: 1.5, dashArray: '6 6', pmIgnore: true, snapIgnore: true,
    }).addTo(rangeGroup);
    const text = `${names.slice(0, 2).join(', ')}${names.length > 2 ? ` +${names.length - 2}` : ''} · ${fmtKm(km)}`;
    L.marker([Math.min(85, lat + km / EARTH_KM_PER_DEG), lng], {
      pane: 'zMeasure', interactive: false, keyboard: false, pmIgnore: true, snapIgnore: true,
      icon: L.divIcon({ className: 'zm-range-tag', html: `<span>${escapeHtml(text)}</span>`, iconSize: [0, 0] }),
    }).addTo(rangeGroup);
  }
}

// ---------------------------------------------------------------- yalniz ekrandakini cizmek (gelistirme plani 9)
// Buyuk haritada (CULL_OVER'dan cok oge) ekranin disinda kalan ogelerin Leaflet katmanlari haritadan cikar: kayit
// (entries), olaylar ve ipuclari yerinde durur, DOM'dan yalniz ikon ve yol dugumleri gider. Kaydirma ve yakinlastirmada
// geri gelir. Secili, duzenlenen, gonderimi bekleyen ve sag tik menusundeki oge her zaman cizili kalir. Cizilen kume
// store.view() ogelerinin (savas sisi, view-as, katman gizleme sonrasi) alt kumesidir: gorunurluk kurali degismez.

export const CULL_OVER = 300; // bundan az ogede hepsi cizilir (eski davranis)
const CULL_PAD_PX = 384; // ekranin bu kadar disindaki oge de cizilir: kenardaki etiket kesilmez, kisa kaydirmada bosluk yok
const CULL_KEEP_PX = 768; // cizili oge ancak bu kadar uzaklasinca cikar: kenarda gidip gelmez
const CULL_MOVE_MS = 120; // kaydirma surerken ekleme araligi

// Ogenin derece kutusu [bati, guney, dogu, kuzey]; geometri bozuksa null (oge hep cizilir)
export function itemBox(item) {
  const g = item && item.geometry;
  if (!g || !Array.isArray(g.coordinates)) return null;
  if (g.type === 'Point') {
    const [lng, lat] = g.coordinates;
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) return null;
    if (item.type !== 'circle') return [lng, lat, lng, lat];
    const dLat = (Number(item.radiusKm) || 1) / EARTH_KM_PER_DEG;
    const dLng = Math.min(360, dLat / Math.max(0.01, Math.cos((lat * Math.PI) / 180)));
    return [lng - dLng, lat - dLat, lng + dLng, lat + dLat];
  }
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  const walk = (c) => {
    if (typeof c[0] === 'number') {
      if (c[0] < b[0]) b[0] = c[0];
      if (c[0] > b[2]) b[2] = c[0];
      if (c[1] < b[1]) b[1] = c[1];
      if (c[1] > b[3]) b[3] = c[1];
      return;
    }
    for (const x of c) if (Array.isArray(x)) walk(x);
  };
  walk(g.coordinates);
  return b.every(Number.isFinite) ? b : null;
}

export function boxHit(a, b) {
  return !!a && !!b && a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
}

// Saf karar: list [{ id, box, onMap }]. Cizili olmayan oge attachBox'a degerse eklenir; cizili oge keepBox'tan
// tamamen cikinca cikar. moveOnly: kaydirma surerken yalniz eklenir (cikarma kaydirma bitince).
export function cullPlan(list, { attachBox, keepBox, pinned = new Set(), moveOnly = false } = {}) {
  const attach = [];
  const detach = [];
  const all = list.length <= CULL_OVER || !attachBox || !keepBox;
  for (const x of list) {
    const want = all || pinned.has(x.id) || !x.box || boxHit(x.box, x.onMap ? keepBox : attachBox);
    if (want && !x.onMap) attach.push(x.id);
    else if (!want && x.onMap && !moveOnly) detach.push(x.id);
  }
  return { attach, detach };
}

function cullReady() {
  if (!map || !map._loaded) return false;
  const s = map.getSize();
  return s.x > 0 && s.y > 0;
}

// Gorunur alanin piksel payli derece kutusu (dunya kopyalarinda boylam 180'i asabilir; Leaflet ogeyi kendi boylaminda
// cizdigi icin dogru karsilastirma budur)
function viewBox(padPx) {
  const pb = map.getPixelBounds();
  const z = map.getZoom();
  const sw = map.unproject(L.point(pb.min.x - padPx, pb.max.y + padPx), z);
  const ne = map.unproject(L.point(pb.max.x + padPx, pb.min.y - padPx), z);
  return [sw.lng, sw.lat, ne.lng, ne.lat];
}

function pinnedIds() {
  // SPEC-v18 5 (M1): coklu secim ekran disi ayiklamadan korunmaz (SPEC-v16 3.1 kurali degisti); vurgu, oge haritaya
  // yeniden eklenince attachEntry'de geri gelir. Tekli secim, duzenlenen, menusu acik ve gonderimi bekleyen oge korunur.
  const out = new Set([selectedId, editingId, menuPinId, ...pendingSend.keys()]);
  const sel = store && store.selection;
  if (sel && sel.kind === 'item') out.add(sel.id);
  out.delete(null);
  return out;
}

// Tek oge (yeni kurulan): cizilsin mi
function shouldDraw(id, box) {
  // yeni oge henuz kayitta degil: sayi kendisiyle birlikte (cullPlan ile ayni sinir)
  if (entries.size + (entries.has(id) ? 0 : 1) <= CULL_OVER || !cullReady()) return true;
  if (!box || pinnedIds().has(id)) return true;
  return boxHit(box, viewBox(CULL_PAD_PX));
}

// SPEC-v18 5: haritaya eklenen ogenin vurgusu kurulur mu? SVG yolu (alan, cizgi, ok, menzil) yeniden eklenince
// Leaflet yeni <path> kurar ve zm-selected sinifi kaybolur: vurgulu ya da onceden vurgulu yol her eklenmede yeniden
// boyanir. Isaret ve metin ikonu vurguyu ikon nesnesinde tasir: yalniz durum degistiyse.
export function highlightOnAttach(type, lit, wasLit) {
  if (type === 'marker' || type === 'label') return lit !== !!wasLit;
  return !!(lit || wasLit);
}

// K-14: grup surukleme suruyor mu (multisel-drag.js'in disa acik durumu: window.zorbyMultiDrag.state). Birakistan
// sonra (yanit beklenirken) durum bostur: yeni yerinde cizilen ogeler soluk dogmaz.
export function groupDragFades(state) {
  return !!(state && state.kind === 'drag' && state.active && !state.blocked && !state.cancelled);
}

// Surukleme sirasinda haritaya yeni eklenen secili ogenin dugumleri de soluk (K-14). multisel-drag.js yalniz kendi
// topladigi dugumleri geri acar; buradakiler harita kabindaki zm-multi-dragging sinifi kalkinca acilir.
let lateFaded = [];
let lateFadeObs = null;
function fadeLate(nodes) {
  if (!nodes.length) return;
  for (const n of nodes) { n.classList.add('zm-multi-moving'); lateFaded.push(n); }
  if (lateFadeObs || typeof MutationObserver !== 'function') return;
  const box = map.getContainer();
  lateFadeObs = new MutationObserver(() => { if (!box.classList.contains('zm-multi-dragging')) clearLateFade(); });
  lateFadeObs.observe(box, { attributes: true, attributeFilter: ['class'] });
}
function clearLateFade() {
  for (const n of lateFaded) n.classList.remove('zm-multi-moving');
  lateFaded = [];
  if (lateFadeObs) { lateFadeObs.disconnect(); lateFadeObs = null; }
}

function attachEntry(entry) {
  if (!entry || entry.onMap) return;
  entry.group.addTo(map);
  entry.onMap = true;
  if (entry.item.type === 'arrow') updateArrowHeads(entry);
  // SPEC-v18 5: secili (tekli ya da coklu) oge haritaya yeniden eklenince vurgu geri gelir
  const id = entry.item.id;
  const lit = isSelected(id);
  if (highlightOnAttach(entry.item.type, lit, entry.lit)) setHighlight(entry, lit);
  applyCollideState(entry); // SPEC-v33 3.6: yeniden eklenen ad ve rozet son sonucla (boyamadan once)
  if (lit && store.isInMulti(id) && groupDragFades(window.zorbyMultiDrag && window.zorbyMultiDrag.state)) fadeLate(itemNodes(id));
}

function detachEntry(entry) {
  if (!entry || !entry.onMap) return;
  entry.group.remove();
  entry.onMap = false;
}

// Ekleme/cikarma kuyrugu: uzaklastirinca yuzlerce oge birden geri gelir (1100 ogede tek seferde ~450 ms). Is
// CULL_BUDGET_MS'lik parcalara bolunur, aradaki zamanlayicida tarayici cizer ve girdiye yanit verir. Once ekranin
// icindekiler eklenir, sonra uzaklasanlar cikar, en son paydakiler eklenir. Kucuk haritada (CULL_OVER ve alti) is
// eskisi gibi tek seferde biter.
const CULL_BUDGET_MS = 8;
let cullQueue = []; // [ekle mi, id]
let cullPos = 0;
let cullTimer = null;
let cullAdded = []; // kuyruk bitince katman sirasina yerlestirilecek ogeler
let cullSync = false;
let cullCollide = false; // kuyruk bitince etiket cakismasi cozulsun mu (kaydirma surerken hayir; moveend cozer)

function cullNow({ moveOnly = false } = {}) {
  if (!map) return;
  // kaydirma ara gecisi yalniz ekler: suren bir kuyrugu (icindeki cikarmalarla) silmesin; moveend tam gecis yapar
  if (moveOnly && cullPending()) return;
  const list = [];
  for (const [id, e] of entries) list.push({ id, box: e.box, onMap: e.onMap });
  const ready = cullReady();
  const pinned = ready ? pinnedIds() : new Set();
  const plan = cullPlan(list, ready
    ? { attachBox: viewBox(CULL_PAD_PX), keepBox: viewBox(CULL_KEEP_PX), pinned, moveOnly }
    : {});
  const view = ready ? viewBox(0) : null;
  const near = [];
  const rest = [];
  for (const id of plan.attach) {
    const e = entries.get(id);
    (!view || pinned.has(id) || !e.box || boxHit(e.box, view) ? near : rest).push(id);
  }
  cullQueue = [...near.map((id) => [true, id]), ...plan.detach.map((id) => [false, id]), ...rest.map((id) => [true, id])];
  cullPos = 0;
  cullSync = list.length <= CULL_OVER;
  cullCollide = !moveOnly;
  clearTimeout(cullTimer);
  cullTimer = null;
  if (!cullQueue.length) return;
  // buyuk haritada ilk parca da sonraki gorevde: kaydirma/yakinlastirma olayi hemen biter, tarayici once cizer
  if (cullSync) runCullQueue();
  else cullTimer = setTimeout(cullStep, 0);
}

function cullStep() {
  try { runCullQueue(); } catch (e) { console.error('[render] ekran disi ayiklama', e); }
}

function runCullQueue() {
  clearTimeout(cullTimer);
  cullTimer = null;
  const start = performance.now();
  const ready = cullReady();
  const pinned = pinnedIds();
  const keep = ready ? viewBox(CULL_KEEP_PX) : null;
  while (cullPos < cullQueue.length && (cullSync || performance.now() - start < CULL_BUDGET_MS)) {
    const [add, id] = cullQueue[cullPos++];
    const e = entries.get(id);
    if (!e) continue;
    if (add) {
      if (!e.onMap) { attachEntry(e); cullAdded.push(id); }
    } else if (e.onMap && !pinned.has(id) && !(keep && e.box && boxHit(e.box, keep))) {
      // kuyruk beklerken oge secilmis ya da gorunum geri gelmis olabilir: cikarmadan once yeniden bakilir
      detachEntry(e);
    }
  }
  cullTiming.chunkMaxMs = Math.max(cullTiming.chunkMaxMs, performance.now() - start);
  if (cullPos < cullQueue.length) { cullTimer = setTimeout(cullStep, 0); return; }
  cullQueue = [];
  cullPos = 0;
  // SPEC-v33 3.8: yalniz yolu olan (alan, cizgi, ok, cember) eklenen oge siraya dizilir; isaret ve metin eklenince SVG
  // yollari bastan dizilmez (restackAll)
  const added = cullAdded.filter((id) => entries.has(id) && pathNodes(entries.get(id)).length);
  cullAdded = [];
  const t0 = performance.now();
  if (added.length) restackItems(added);
  cullTiming.restackMs = performance.now() - t0;
  if (cullCollide) queueCollisions();
}

function cullPending() {
  return cullPos < cullQueue.length;
}

// Olcum icin son gecislerin sureleri (cullStats ile okunur, okununca sifirlanir)
const cullTiming = { chunkMaxMs: 0, restackMs: 0, collideMs: 0 };

let cullQueued = false;
function scheduleCull() {
  if (cullQueued) return;
  cullQueued = true;
  setTimeout(() => {
    cullQueued = false;
    try { cullNow(); } catch (e) { console.error('[render] ekran disi ayiklama', e); }
  }, 0);
}

let moveTimer = null;
function onMapMove() {
  if (moveTimer) return;
  moveTimer = setTimeout(() => {
    moveTimer = null;
    try { cullNow({ moveOnly: true }); } catch (e) { console.error('[render] ekran disi ayiklama', e); }
  }, CULL_MOVE_MS);
}

// Olcum ve tarayici denemesi icin: kac oge kayitli, kaci haritada, kuyruk suruyor mu, en uzun parca/sira/cakisma suresi
export function cullStats() {
  let onMap = 0;
  for (const e of entries.values()) if (e.onMap) onMap++;
  const out = { total: entries.size, onMap, pending: cullPending(), ...cullTiming };
  cullTiming.chunkMaxMs = 0;
  cullTiming.restackMs = 0;
  cullTiming.collideMs = 0;
  return out;
}

// ---------------------------------------------------------------- dunya kopyasi (SPEC-v30)
// Her oge gorunum merkezine en yakin dunya kopyasinda cizilir (view-copy.js). Gorunum degisince (moveend, zoomend) yalniz
// kaydirmasi degisen ogenin katmanlari yerinde tasinir: yeniden kurulmaz, olaylar, ipucu ve vurgu yerinde kalir. Kaydirma
// sirasinda is yok (surukleme takilmaz); suruklenen isaret birakilinca yerine gelir. Geoman ile duzenlenen alan ya da cizgi
// kaydirmadan once bekleyen duzenlemesini kendi kaydirmasiyla gonderir, tasinir ve duzenlemesi yeniden acilir.
// Gorunmeyen ogeye is yok (ulke katmaniyla ayni kural, world-seam.js nextShiftCode): ne eski ne yeni kopyasi dolgulu gorunur
// alana giren oge yerinde kalir; yoksa merkez dunyanin obur ucundan gecerken (Avrupa'da gezinirken Pasifik'teki ogeler)
// ekranda olmayan ogeler bir kopyadan otekine gidip gelir.

const seamTiming = { ms: 0, moved: 0, runs: 0 };

function moveLayerBy(lyr, d) {
  if (!lyr || !d) return;
  if (typeof lyr.getLatLng === 'function' && typeof lyr.setLatLng === 'function') {
    const ll = lyr.getLatLng();
    if (ll) lyr.setLatLng(L.latLng(ll.lat, ll.lng + d));
  } else if (typeof lyr.getLatLngs === 'function' && typeof lyr.setLatLngs === 'function') {
    lyr.setLatLngs(shiftLatLngs(lyr.getLatLngs(), d, (a, b) => L.latLng(a, b)));
  }
}

function reshiftEntry(e, s) {
  const main = e.main;
  if (!main) return false;
  if (markerDragMoving(main)) return false;
  const id = e.item.id;
  const editing = editingId === id && !(main instanceof L.Marker) && main.pm && typeof main.pm.enabled === 'function' && main.pm.enabled();
  if (editing) {
    if (pendingSend.has(id)) flushSend(id); // eski kaydirmayla, saklama cercevesinde
    main.pm.disable();
  }
  const d = s - e.shift;
  e.shift = s;
  e.box = shiftBox(e.box, d);
  for (const lyr of [main, ...e.under, ...e.over, ...e.extras]) moveLayerBy(lyr, d);
  // ok basi piksel uzayinda hesaplanir: haritadaysa simdi, degilse haritaya eklenince (attachEntry)
  if (e.item.type === 'arrow' && e.onMap) updateArrowHeads(e);
  if (editing) startEditing(e);
  return true;
}

function reshiftAll() {
  const c = centerLngOf(map);
  if (c === null) return;
  const t0 = performance.now();
  let frame = null;
  try { frame = viewFrameOf(map, 0.5, 45); } catch { frame = null; }
  const known = !!frame && Number.isFinite(frame.west) && Number.isFinite(frame.east);
  // e.box cizim cercevesinde: d = 0 bugunku kopya, d = s - e.shift yeni kopya
  const seen = (box, d) => box[0] + d <= frame.east && box[2] + d >= frame.west;
  let moved = 0;
  for (const e of entries.values()) {
    const s = shiftAt(c, e.cx);
    if (s === e.shift) continue;
    if (known && e.box && !seen(e.box, 0) && !seen(e.box, s - e.shift)) continue;
    if (reshiftEntry(e, s)) moved++;
  }
  seamTiming.ms = performance.now() - t0;
  seamTiming.moved = moved;
  seamTiming.runs++;
  if (moved) updateRangeRings();
}

// Surukleme ici denetim (world-jump.js): reshiftAll'in tasiyacagi oge var mi (yan etkisiz)
export function itemsNeedReshift() {
  const c = centerLngOf(map);
  if (c === null) return false;
  let frame = null;
  try { frame = viewFrameOf(map, 0.5, 45); } catch { frame = null; }
  const known = !!frame && Number.isFinite(frame.west) && Number.isFinite(frame.east);
  const seen = (box, d) => box[0] + d <= frame.east && box[2] + d >= frame.west;
  for (const e of entries.values()) {
    const s = shiftAt(c, e.cx);
    if (s === e.shift) continue;
    if (known && e.box && !seen(e.box, 0) && !seen(e.box, s - e.shift)) continue;
    return true;
  }
  return false;
}

// Yalniz test ve tarayici denemesi: ogenin cizim kaydi (katmanlar, kaydirma)
// Isaretin su an cizildigi yer (acilma payi haric); cizim kaydi yoksa null
export const drawnAt = (id) => { const e = entries.get(id); return e && e.main instanceof L.Marker ? e.main.getLatLng() : null; };
export const itemEntryForTest = (id) => entries.get(id) || null;

// Olcum ve tarayici denemesi: son yeniden konumlamanin suresi ve tasinan oge sayisi; id verilirse ogenin kaydirmasi
export function itemSeamStats(id) {
  const out = { ...seamTiming };
  if (id !== undefined) { const e = entries.get(id); out.shift = e ? e.shift : null; }
  return out;
}

// ---------------------------------------------------------------- sunucuya gonderim

function scheduleSend(id) {
  clearTimeout(pendingSend.get(id));
  pendingSend.set(id, setTimeout(() => flushSend(id), 400));
}

function flushSend(id) {
  clearTimeout(pendingSend.get(id));
  pendingSend.delete(id);
  const e = entries.get(id);
  if (!e) return;
  const geometry = entryGeometry(e);
  const extra = {};
  if (e.item.type === 'circle') extra.radiusKm = Math.max(0.01, Math.round(e.main.getRadius()) / 1000);
  sendGeometry(id, geometry, extra);
}

async function sendGeometry(id, geometry, extra = {}) {
  const e = entries.get(id);
  if (e) e.geomKey = geomKey(geometry);
  try {
    await ctx.op('item:update', { id, patch: { geometry, ...extra } });
  } catch (err) {
    ctx.ui.toast(ctx.ui.errorMessage(err), 'error', 5000);
    upsertItem(id, true); // sunucudaki son hale geri don
    queueCollisions(); // store degismedi: yeniden kurulan ikon yigindaki yerine acilsin
    store.emit('item:drag', { id, phase: 'revert' });
  }
}

// ---------------------------------------------------------------- disa acik eylemler

// Sag tik menusu (contextmenu.js): DOM dugumunun ait oldugu oge (isaret ikonu, metin, alan/cizgi yolu, ok basi)
// Bulunan oge menu acikken cizili kalir (menuPinId): menu kaydirma/yakinlastirmada kapanir, pin de o anda duser.
export function itemIdAtNode(node) {
  if (!node || !(node instanceof Element)) return null;
  for (const [id, e] of entries) {
    if (!e.onMap) continue;
    for (const lyr of [e.main, ...e.heads]) {
      const el = lyr && lyr.getElement ? lyr.getElement() : null;
      if (el && (el === node || el.contains(node))) { menuPinId = id; return id; }
    }
  }
  return null;
}

// SPEC-v16 3.2 (kol A2, multisel-drag.js): basilan DOM dugumunun ogesi, yan etkisiz (menuPinId yazmaz). Kutu secimi
// oge ustunde baslamaz; birlikte surukleme coklu secimdeki ogede baslar. Etkilesimsiz dugumde hemen null.
export function itemIdOfNode(node) {
  if (!node || !(node instanceof Element) || !node.closest('.leaflet-interactive, .leaflet-marker-icon')) return null;
  for (const [id, e] of entries) {
    if (!e.onMap) continue;
    for (const lyr of [e.main, ...e.heads]) {
      const el = lyr && lyr.getElement ? lyr.getElement() : null;
      if (el && (el === node || el.contains(node))) return id;
    }
  }
  return null;
}

// SPEC-v16 3.2: ogenin cizili DOM dugumleri (surukleme sirasinda .zm-multi-moving ile soluklasir); cizili degilse []
export function itemNodes(id) {
  const e = entries.get(id);
  if (!e || !e.onMap) return [];
  const out = [];
  for (const lyr of [...e.under, e.main, ...e.over, ...e.heads, ...e.extras]) {
    const el = lyr && lyr.getElement ? lyr.getElement() : null;
    if (el) out.push(el);
  }
  return out;
}

// ---------------------------------------------------------------- odaklama dolgusu (D-6)

// Haritanin ustundeki yuzen ogeler (sag panel, arac cubugu, sinir duzenleme cubugu): her biri hangi kenara
// yapisiksa o kenardan dolgu olur. Sag panel masaustunde sagdan, telefonda (alt sayfa) alttan.
// lejant da sol altta yuzer: odaklanan alanin kosesini ortmesin (kapanis dogrulama K-1)
const FOCUS_OVERLAYS = ['#right-panel', '#map-wrap > #toolbar', '#map-wrap > .zm-floatbar', '.zm-legend'];
const EDGE_SLACK = 28; // kenara bu kadar yakin oge o kenara yapisik sayilir

export function overlayPadding() {
  const pad = { top: 0, right: 0, bottom: 0, left: 0 };
  if (!map) return pad;
  const M = map.getContainer().getBoundingClientRect();
  if (!M.width || !M.height) return pad;
  for (const sel of FOCUS_OVERLAYS) {
    const el = document.querySelector(sel);
    if (!el || el.hidden || !el.getClientRects().length) continue;
    const R = el.getBoundingClientRect();
    if (R.right <= M.left || R.left >= M.right || R.bottom <= M.top || R.top >= M.bottom || !R.width || !R.height) continue;
    // aday: [kenar, dolgu, haritadan giden pay]; en az pay kaybettiren kenar secilir (telefondaki alt sayfa tam
    // genislikte oldugu icin yandan degil alttan, masaustundeki sag panel tam yukseklikte oldugu icin sagdan)
    const cand = [];
    if (R.top - M.top <= EDGE_SLACK) cand.push(['top', R.bottom - M.top, (R.bottom - M.top) / M.height]);
    if (M.bottom - R.bottom <= EDGE_SLACK) cand.push(['bottom', M.bottom - R.top, (M.bottom - R.top) / M.height]);
    if (R.left - M.left <= EDGE_SLACK) cand.push(['left', R.right - M.left, (R.right - M.left) / M.width]);
    if (M.right - R.right <= EDGE_SLACK) cand.push(['right', M.right - R.left, (M.right - R.left) / M.width]);
    // telefonda "Birlik koy" cipi arac cubugunun ustunde, iki yana yapisik durur: yandan degil en yakin yatay kenardan sayilir (v49 P-8)
    if (R.width > M.width * 0.6) cand.push(R.top - M.top < M.bottom - R.bottom ? ['top', R.bottom - M.top, (R.bottom - M.top) / M.height] : ['bottom', M.bottom - R.top, (M.bottom - R.top) / M.height]);
    if (!cand.length) continue;
    cand.sort((a, b) => a[2] - b[2]);
    const [side, amount] = cand[0];
    pad[side] = Math.max(pad[side], Math.ceil(amount));
  }
  // kalan alan cok daralirsa yuzen ogelerin dolgusu oranla kucultulur (harita hic sigmazsa odak anlamsiz)
  const fit = (a, b, total) => {
    const room = total - 160;
    if (a + b <= room) return [a, b];
    const k = Math.max(0, room) / (a + b);
    return [Math.floor(a * k), Math.floor(b * k)];
  };
  [pad.left, pad.right] = fit(pad.left, pad.right, M.width);
  [pad.top, pad.bottom] = fit(pad.top, pad.bottom, M.height);
  return pad;
}

// Delegenin ozellikler paneli ilk secimde iner (main-app.js watchNeed): odak, panel acilinca kaplayacagi yeri bilsin diye onu bekler (v49 P-4:
// telefonda ulke kartin arkasinda kaliyordu). Yavas baglantida PANEL_MS sonra yine ucar, panel gelince yerini duzeltir. Bu arada baska bir sey
// secildiyse ya da harita elle oynatildiysa dokunmaz.
const PANEL_MS = 1000;
export function afterPanel(c, fn) {
  if (!c || !c.panelComing) { fn(); return; }
  const box = c.map.getContainer();
  const sel = c.store.selection;
  let moved = false;
  const hand = () => { moved = true; };
  for (const ev of ['pointerdown', 'wheel']) box.addEventListener(ev, hand, { capture: true, passive: true });
  const go = () => { if (!moved && c.store.selection === sel) fn(); };
  const timer = setTimeout(go, PANEL_MS);
  c.panelComing.finally(() => {
    clearTimeout(timer);
    for (const ev of ['pointerdown', 'wheel']) box.removeEventListener(ev, hand, { capture: true });
    go();
  });
}

// opts.select: false iken secime dokunmaz (coklu secim panelinin "Odaklan" dugmesi; v16 duzeltme R4-5)
export function focusItem(id, { select = true } = {}) {
  const item = store.view().itemsById.get(id);
  if (!item) { ctx.ui.toast(t('Öğe bulunamadı', 'Item not found'), 'error'); return; }
  if (!store.isLayerShown(item.layerId)) {
    store.setLayerShown(item.layerId, true);
    ctx.ui.toast(t('Öğenin katmanı gizliydi, gösterildi', 'The item\'s layer was hidden; it is now shown'));
  }
  // once secim: sag panel acilir ve odaklama onun kapladigi alani dolgu sayar (D-6, countries.js overlayPadding)
  if (select) store.select({ kind: 'item', id });
  afterPanel(ctx, () => flyToItem(item));
}

function flyToItem(item) {
  if (item.geometry.type === 'Point' && item.type !== 'circle') {
    // SPEC-v30: ogenin cizildigi kopyaya (180'in obur yanina dunyayi dolanarak ucmaz)
    const c0 = item.geometry.coordinates;
    const c = [c0[0] + viewShiftOf(item), c0[1]];
    const z = Math.max(map.getZoom(), 8);
    // nokta yuzen ogelerin altinda kalmasin: gorunur alanin ortasina gelecek merkez
    const pad = overlayPadding();
    const shift = L.point((pad.right - pad.left) / 2, (pad.bottom - pad.top) / 2);
    const center = map.unproject(map.project(L.latLng(c[1], c[0]), z).add(shift), z);
    map.flyTo(center, z, { duration: 0.8 });
  } else {
    map.flyToBounds(itemBounds(item.kind === 'state' ? { ...item, geometry: mainlandOf(item.geometry) } : item), { padding: [60, 60], maxZoom: 10, duration: 0.8 });
  }
}

// Gelismeler sekmesi (SPEC-v9 2.2): "Haritada goster" isaretciyi birkac saniye hafifce vurgular. Renksiz: isaretcide
// olcek, alan ve cizgide kalinlik (CSS .zm-pulse). Ucus bitince cagrilir; o an cizili degilse (ayiklanmis) false.
export const PULSE_MS = 3200;
export function pulseItem(id, ms = PULSE_MS) {
  const e = entries.get(id);
  if (!e || !e.onMap) return false;
  const nodes = [e.main, ...(e.heads || [])].map((l) => (l && l.getElement ? l.getElement() : null)).filter(Boolean);
  for (const n of nodes) {
    n.classList.remove('zm-pulse');
    void n.getBoundingClientRect(); // animasyon yeniden baslasin
    n.classList.add('zm-pulse');
  }
  clearTimeout(e.pulseTimer);
  e.pulseTimer = setTimeout(() => nodes.forEach((n) => n.classList.remove('zm-pulse')), ms);
  return nodes.length > 0;
}

export function canDeleteItem(item) {
  if (!item || store.isViewingAs()) return false;
  if (store.isAdmin()) return true;
  const me = store.raw.me;
  return !!(me && me.role === 'delegate' && me.canEdit && item.mine);
}

// SPEC-v25 5.15: silme penceresi kapisi. fn(item) -> null (olagan onay) ya da Promise<bool> (pencereyi kendisi acar, silindiyse
// true). Komutanlik silme secenekleri buradan (command-actions.js); hata veren kapi yutulur.
const deletePrompts = [];
export function registerDeletePrompt(fn) {
  if (typeof fn === 'function') deletePrompts.push(fn);
}

// Tekli silme sorusu. Geri alma sirasi yalniz Kriz Masasinda; adim tavanini asan oge de geri gelmez (shared/move.js)
function deleteQuestion(item, name) {
  const raw = store.isAdmin() ? store.rawItem(item.id) || item : null;
  const viewers = (store.raw.profiles || []).filter((p) => p && p.role !== 'admin').length;
  const ask = raw && deleteStepBytes([raw], viewers, store.raw.items) <= UNDO_STEP_BYTES
    ? t('"{name}" silinsin mi? {mod}Z geri alır.', 'Delete "{name}"? {mod}Z undoes it.', { name, mod: modLabel() })
    : t('"{name}" silinsin mi? Bu işlem geri alınamaz.', 'Delete "{name}"? This cannot be undone.', { name });
  // SPEC-v44 3.5 (BR-08): devlet silinince tesisleri sahipsiz kalir
  const n = raw ? store.raw.items.filter((x) => x.economy && x.economy.owner === item.id).length : 0;
  return n ? `${ask} ${t('{n} tesisi sahipsiz kalır; yeni sahibi ikonun panelinden seçilir.', n === 1 ? 'Its {n} facility is left without an owner; pick a new one in the icon panel.' : 'Its {n} facilities are left without an owner; pick a new one in the icon panel.', { n })}` : ask;
}

export async function deleteItemInteractive(id) {
  const item = store.view().itemsById.get(id);
  if (!item) return false;
  if (!canDeleteItem(item)) { ctx.ui.toast(t('Bu öğeyi silme yetkiniz yok', 'You are not allowed to delete this item'), 'error'); return false; }
  for (const fn of deletePrompts) {
    try {
      const own = fn(item);
      if (own) return !!(await own);
    } catch (e) { console.error('[render] silme penceresi kapisi', e); }
  }
  const ok = await ctx.ui.confirmBox(deleteQuestion(item, itemTitle(item)),
    { okLabel: t('Sil', 'Delete'), danger: true });
  if (!ok) return false;
  return deleteItemConfirmed(id);
}

// Onaydan sonra silme (silme kapilari da kendi onaylarindan sonra bunu cagirir; v29 il sahibi devlet uyarisi)
export async function deleteItemConfirmed(id) {
  const r = await ctx.ui.guard(ctx.op('item:delete', { id }), t('Öğe silindi', 'Item deleted'));
  if (r === undefined) return false;
  if (store.selection && store.selection.kind === 'item' && store.selection.id === id) store.select(null);
  return true;
}

function shiftCoords(c, dLng, dLat) {
  if (typeof c[0] === 'number') return [c[0] + dLng, Math.max(-90, Math.min(90, c[1] + dLat))];
  return c.map((x) => shiftCoords(x, dLng, dLat));
}

export async function duplicateItem(id) {
  if (!store.isAdmin() || store.isViewingAs()) return null;
  const src = store.rawItem(id);
  if (!src) return null;
  if (src.type === 'polygon' && src.kind === 'state') { // SPEC-v46 3.5
    ctx.ui.toast(t('Bir ülke çoğaltılamaz. Toprağından yeni bir ülke ayırmak için "Böl" ya da "İl aktar" kullanın.', 'A country cannot be duplicated. Use "Split" or "Transfer provinces" to make a new country from its land.'), 'warn', 6000);
    return null;
  }
  const layer = store.rawLayer(src.layerId);
  if (layer && layer.locked) { // v49 H-7: kilitli katmana yeni oge girmez (bolme ve birlestirme ile ayni uyari)
    ctx.ui.toast(t('"{ad}" kilitli katmanda; önce katmanın kilidini açın', '"{ad}" is on a locked layer; unlock the layer first', { ad: itemTitle(src) }), 'warn');
    return null;
  }
  // kopyala/yapistir ile ayni temizlik (gece duzeltme D-1): savas gecmisi (sarsilma dahil) ve zaman alanlari atilir;
  // ayni katmanda kaldigi icin gorunurluk ve duzenleyiciler korunur
  const copy = cleanItemCopy(src, { keepSharing: true });
  Object.assign(copy, copyName(src)); // SPEC-v48 A2: ek iki dilde
  // ekranda ~24 piksel sag-asagi kaydir
  const center = map.getCenter();
  const p = map.latLngToContainerPoint(center);
  const moved = map.containerPointToLatLng(p.add([24, 24]));
  copy.geometry = { type: src.geometry.type, coordinates: shiftCoords(src.geometry.coordinates, moved.lng - center.lng, moved.lat - center.lat) };
  // Inceleme GV-1: istihbaratla acilmis ikonun kopyasi acilis oncesi gorunurluge doner; Kriz Masasi bunu bildirimden okur
  const done = copyDropsIntel(src)
    ? t('Öğe çoğaltıldı. İstihbarat açılışı kopyaya taşınmadı: kopyayı yalnız açılıştan önce görenler görür.',
      'Item duplicated. The intelligence reveal was not copied: only those who saw the icon before the reveal see the copy.')
    : t('Öğe çoğaltıldı', 'Item duplicated');
  const data = await ctx.ui.guard(ctx.op('item:create', { item: copy, ...copyArgs([id], store.raw.session && store.raw.session.id) }), done); // SPEC-v25 5.15
  if (data && data.item) store.select({ kind: 'item', id: data.item.id });
  return data ? data.item : null;
}

// ---------------------------------------------------------------- "Hesaplaniyor..." gostergesi (SPEC-v3 4)

let busyDepth = 0;
let busyEl = null;

// Tarayici bir kare cizsin (gosterge gorunsun), sonra devam et. Arka plandaki sekmede
// requestAnimationFrame durur: 50 ms'lik zamanlayici isin takilmamasini saglar.
export function yieldToBrowser() {
  return new Promise((resolve) => {
    let done = false;
    const go = () => { if (!done) { done = true; setTimeout(resolve, 0); } };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(go);
    setTimeout(go, 50);
  });
}

function showBusy(text) {
  busyDepth++;
  const wrap = document.getElementById('map-wrap') || (map && map.getContainer().parentElement);
  if (!wrap) return;
  if (!busyEl) {
    busyEl = ctx.ui.el('div.zm-busy', { role: 'status', 'aria-live': 'polite' },
      ctx.ui.el('span.zm-busy-spin', { 'aria-hidden': 'true' }),
      ctx.ui.el('span.zm-busy-text'));
  }
  busyEl.querySelector('.zm-busy-text').textContent = text || t('Hesaplanıyor…', 'Calculating…');
  if (!busyEl.isConnected) wrap.append(busyEl);
  document.body.classList.add('zm-is-busy');
}

function hideBusy() {
  busyDepth = Math.max(0, busyDepth - 1);
  if (busyDepth) return;
  if (busyEl) busyEl.remove();
  document.body.classList.remove('zm-is-busy');
}

// Buyuk geometri islemleri: gosterge acilir, bir kare cizilir, is yapilir, gosterge kapanir.
// fn icinde await yieldToBrowser() ile is parcalara bolunur (sayfa donmaz).
export async function withBusy(text, fn) {
  showBusy(text);
  try {
    await yieldToBrowser();
    return await fn();
  } finally {
    hideBusy();
  }
}

// ---------------------------------------------------------------- etiket cakismasi (T21)
//
// Kutulari kesisen etiketlerden dusuk oncelikli olan gizlenir (visibility: hidden, yer kaplamaz gibi davranmaz ama
// gorunmez); yakinlasinca aralari acilir ve yeniden gorunur. Oncelik: secili ogenin etiketi > metin etiketleri (kullanicinin
// kendi notu, hic gizlenmez) > isaret ikonlari ve durum rozetleri (engel) > isaret adlari (ustteki katman once) >
// yeni devlet adlari > menzil yaricapi > yildizli baskentler > ulke adlari (SPEC-v4 4.2, buyukten kucuge) > altligin
// diger yer adlari. Baskent ulke adindan once gelir (SPEC-v4 7, dogrulama Y-2): yildiz ulke adinin altinda kaybolmaz,
// cakisirsa ulke adi once ad yuksekligi kadar yukari/asagi kaydirilir, hicbir yere sigmazsa soner (SPEC-v4 8, Y-9).
// Once butun kutular okunur, sonra siniflar yazilir (duzen tek kez hesaplanir).

const COLLIDE_PAD = 1; // etiket kutusu payi; ikon kutusu paysiz (ikonun kenari zaten saydam)
const COLLIDE_CLASS = 'zm-collide-hidden';
const COMMAND_BADGE_PANE = 'zCommandBadge'; // commandlinks.js (dongusel ice aktarma olmasin diye adla)
let collideQueued = false;

// K2 (v25 gecis 2): seviye rozetleri (.zm-ic-ech) de cakisma cozumune girer. Rozet ikonun ustune tasar, ikonun kutusunda
// olculmez; kalabalikta (bolunmus birlikler) komsu ikonun, rozetin ve adin ustune biniyordu. Secili ogeninki hep gorunur,
// komutanlik rozetleri sabit engeldir; seviye rozetleri adlardan once yerlesir: once komutanliklar, sonra buyuk seviyeden
// kucuge, esitlikte ustteki katman. Yer yoksa rozet soner, yakinlasinca geri gelir.
const ECH_RANK = new Map(ECHELONS.map((e, i) => [e.key, i]));
export function badgeQueue(entries) {
  return entries
    .map((e, i) => ({ e, i, cmd: e.item && e.item.command ? 1 : 0, rank: ECH_RANK.get(e.item && e.item.icon && e.item.icon.echelon) || 0 }))
    .sort((a, b) => (b.cmd - a.cmd) || (b.rank - a.rank) || (a.i - b.i))
    .map((x) => x.e);
}

// v26 rozet (SPEC-v26 1): ikon kutusu degil gercek sekli engeldir. Sekil "yuvarlak koseli dikdortgen": ic dikdortgen + yaricap
// (daire: ic dikdortgen bir nokta). icons.js SHAPES ile ayni 24 birimlik kutu; ICON_PAD golge payi. Elmas ve igne kendilerini
// iceren daire ve kapsulle (temkinli). Glif yalniz ('none') ve bilinmeyen sekil tam kutu.
export const ICON_PAD = 1;
// .zm-ic sinifindan sekil adi (icons.js: zm-ic zm-shape-<sekil> zm-kind-<tur> st-<durum>)
export function iconKind(className) {
  const m = /(?:^|\s)zm-shape-([a-z-]+)/.exec(String(className || ''));
  return m ? m[1] : '';
}
export function iconShape(kind, r) {
  const s = r.width / 24;
  const cx = r.left + r.width / 2;
  const cy = r.top + r.height / 2;
  const dot = (x, y, rr) => ({ left: x, right: x, top: y, bottom: y, rr: rr + ICON_PAD });
  if (kind === 'circle') return dot(cx, cy, 10.6 * s);
  if (kind === 'point') return dot(cx, cy, 8 * s);
  if (kind === 'diamond') return dot(cx, cy, 11 * s);
  if (kind === 'square') return { left: r.left + 6.5 * s, right: r.right - 6.5 * s, top: r.top + 6.5 * s, bottom: r.bottom - 6.5 * s, rr: 4.5 * s + ICON_PAD };
  if (kind === 'pin') { const k = r.height / 30; return { left: cx, right: cx, top: r.top + 11.2 * k, bottom: r.top + 19.4 * k, rr: 9.8 * s + ICON_PAD }; }
  return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, rr: 0 };
}

// Seviye rozetinin aday yerleri, deneme sirasiyla (SPEC-v26 1). r: ikon kutusu (.zm-ic), bw x bh: rozet, s: sunum olcegi.
// 'top' bugunku yer (ust orta, ikona 2 px biner). Koseler: rozetin ikona yakin kosesi ikon kutusunun %85 / %15 noktasinda,
// dairesel ikonun bos kosesinde (icons-io.css .zm-ic-ech[data-pos]). Karargahta (SPEC-v32) 'top' flamanin sagindan baslar:
// hqX rozetin sol kenari, ikonun CSS px'iyle (.zm-ic --zm-hq-x, icons.js hqFlagGeom); bayrak sol ustte oldugu icin ust sol
// aday olmaz. Alt koseler 'late': ad genelde ikonun altindadir; once adlar yerlesir, alt
// koseler ancak sonra (placeCollisions ikinci gecis) denenir, boylece rozet adin yerini kapmaz. home: kendi ikonunun merkezi; kose
// yerindeki rozet baska bir ikona daha yakin duserse o yer denenmez (rozet komsunun sanilmasin).
export const SPOT_IN = 0.15;
// Cakisma cozumunun badgeSpots secenekleri, olculen rozet (ech, .zm-ic-ech) ve ikondan (ic, .zm-ic; r onun ekran kutusu).
// SPEC-v32: karargahta rozetin flamanin sagindaki yeri ikonun stilinden okunur (icons.js renderIcon --zm-hq-x); okunamazsa
// null (badgeSpots daire geometrisine duser). s: sunum olcegi, ekran kutusunun CSS genisligine orani.
export function badgeOpts(ech, ic, r) {
  const hqX = ic && ic.style && typeof ic.style.getPropertyValue === 'function' ? Number.parseFloat(ic.style.getPropertyValue('--zm-hq-x')) : Number.NaN;
  return { hq: !!(ech && ech.classList && ech.classList.contains('hq')), hqX: Number.isFinite(hqX) ? hqX : null, s: ic && ic.offsetWidth ? r.width / ic.offsetWidth : 1 };
}
export function badgeSpots(r, bw, bh, { hq = false, hqX = null, s = 1 } = {}) {
  const W = r.width;
  const H = r.height;
  // hqX yoksa bayrak yeri kutunun oranindan: igne kare ikondan 1,25 kat yuksek (duzeltme 3, dogrulama K2), oburleri daire
  const hx = !hq ? 0 : Number.isFinite(hqX) ? hqX : icons.hqFlagGeom(H > W * 1.1 ? 'pin' : 'circle', W / s, H / s).badgeX;
  const box = (left, top) => ({ left, top, right: left + bw, bottom: top + bh });
  const east = r.left + (1 - SPOT_IN) * W;
  const west = r.left + SPOT_IN * W - bw;
  const north = r.top + SPOT_IN * H - bh;
  const south = r.top + (1 - SPOT_IN) * H;
  const home = [r.left + W / 2, r.top + H / 2];
  const at = {
    top: hq ? box(r.left + hx * s, r.top + 2 * s - bh) : box(r.left + W / 2 - bw / 2, r.top + 2 * s - bh),
    // karargahta ust sag flamanin sagindan once baslamaz (cok kucuk ikonda bayrak ikondan genis; icons-io.css hq[data-pos="tr"])
    tr: box(hq ? Math.max(east, r.left + hx * s) : east, north), tl: box(west, north), br: box(east, south), bl: box(west, south),
  };
  return (hq ? ['top', 'tr', 'br', 'bl'] : ['top', 'tr', 'tl', 'br', 'bl']).map((pos) => ({ pos, rect: at[pos], ...(pos === 'top' ? {} : { home }), ...(pos[0] === 'b' ? { late: true } : {}) }));
}

// Kutu ile yerlesmis aday degiyor mu? Adayin sekli (shape) varsa onunla: ic dikdortgenlerin uzakligi yaricaptan kisa mi
const touches = (a, b, shape = null) => {
  if (shape && shape.rr > 0) {
    const dx = Math.max(0, shape.left - a.right, a.left - shape.right);
    const dy = Math.max(0, shape.top - a.bottom, a.top - shape.bottom);
    return dx * dx + dy * dy < shape.rr * shape.rr;
  }
  const o = shape || b;
  return a.left < o.right && a.right > o.left && a.top < o.bottom && a.bottom > o.top;
};

// Adaylar sirayla yerlesir (saf; sinanir). Aday: { node, rect | null, owner, fixed, shape?, spots?, avoid?, alts?, shiftable?, dy0? }.
// Sabit aday hep kalir; digeri yerlesmis bir kutuya (baska ogenin ya da sahipsiz) degerse once yerlerini dener, sigmazsa soner.
//   shape  yerlesince engel olarak kutu yerine bu sekil kullanilir (ikonlar, iconShape)
//   spots  [{ pos, rect, home?, late? }] sirayla denenen yerler (seviye rozeti, badgeSpots); sabit adayda ilki. late olanlar butun
//          adaylar yerlestikten sonra ikinci geciste denenir (ayni ogenin yalniz ikonu muaf)
//   avoid  sahibi ayni olsa da degmemesi gereken kutular (rozetin kendi adi, komutanlik ve durum rozetleri)
//   alts   dikey kaymalar (ulke adlari)
// Doner: { hide: [[dugum, gizli mi]], shifts: [[dugum, onceki kayma, yeni kayma]], spots: [[dugum, yer]] }
// SPEC-v33 3.6: yerlesmis adaylar uzamsal izgarada tutulur (yer adlarindaki kalip, map.js); her sorgu yalniz kutusunun
// degdigi hucrelere bakar. Hucre adayi kapsayan kutuyla kayitlidir (sekilde yaricap payi dahil), sorgu sonucu dogrusal
// taramanin ust kumesidir ve kesin sinama (touches, uzaklik) ayni kalir: cikti eski algoritmayla birebir ayni
// (test/v33-carpisma-referans.js ile rastgele sahnelerde karsilastirilir).
const COLLIDE_CELL = 64;
function collideGrid(cell) {
  const cells = new Map();
  let stamp = 0;
  const cellKey = (x, y) => x * 1048576 + y;
  const span = (b, fn) => {
    const x0 = Math.floor(b.left / cell);
    const x1 = Math.floor(b.right / cell);
    const y0 = Math.floor(b.top / cell);
    const y1 = Math.floor(b.bottom / cell);
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) if (fn(cellKey(x, y))) return true;
    return false;
  };
  return {
    add(p, b) {
      const rec = { p, s: 0 };
      span(b, (k) => { let list = cells.get(k); if (!list) { list = []; cells.set(k, list); } list.push(rec); return false; });
    },
    some(b, test) {
      stamp++;
      return span(b, (k) => {
        const list = cells.get(k);
        if (!list) return false;
        for (const rec of list) {
          if (rec.s === stamp) continue;
          rec.s = stamp;
          if (test(rec.p)) return true;
        }
        return false;
      });
    },
  };
}
// Yerlesmis adayin touches'ta engel olarak kapladigi kutu (sekil: ic dikdortgen + yaricap; yoksa sekil ya da kutu)
function collideExtent(p) {
  const sh = p.shape;
  if (sh && sh.rr > 0) return { left: sh.left - sh.rr, right: sh.right + sh.rr, top: sh.top - sh.rr, bottom: sh.bottom + sh.rr };
  return sh || p.rect;
}

// cell: hucre boyu (piksel); testler kucuk hucreyle de sinar (sorgu sinirlari hucreye gizlenmesin)
export function placeCollisions(cands, cell = COLLIDE_CELL) {
  const grid = collideGrid(cell); // yerlesmis adaylar (engel kutulari)
  const icons = collideGrid(cell); // yerlesmis sekilli adaylarin (ikonlar) merkez noktalari (strays)
  const mid = (g) => [(g.left + g.right) / 2, (g.top + g.bottom) / 2];
  const place = (c) => {
    grid.add(c, collideExtent(c));
    if (c.shape) { const m = mid(c.shape); icons.add(c, { left: m[0], right: m[0], top: m[1], bottom: m[1] }); }
  };
  const hits = (c, rect) => grid.some(rect, (p) => (p.owner === null || p.owner !== c.owner) && touches(rect, p.rect, p.shape))
    || (c.avoid || []).some((a) => touches(rect, a));
  // ikinci gecis: her sey yerlesti; ayni ogenin yalniz ikonu (shape) muaf, gorunen kendi adi da engel (gizlenen ad yer tutmaz)
  const hitsLate = (c, rect) => grid.some(rect, (p) => (p.owner === null || p.owner !== c.owner || !p.shape) && touches(rect, p.rect, p.shape));
  // kose yeri (home: kendi ikonunun merkezi) baska bir ikona kendi ikonundan yakin dusmesin: rozet komsunun sanilmasin
  const d2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2;
  const strays = (c, x) => {
    if (!x.home) return false;
    const m = mid(x.rect);
    const own = d2(x.home, m);
    const r = Math.sqrt(own) + 1; // kayan nokta payi: sorgu ust kume, kesin sinama asagida
    return icons.some({ left: m[0] - r, right: m[0] + r, top: m[1] - r, bottom: m[1] + r },
      (p) => p.owner !== c.owner && d2(mid(p.shape), m) <= own);
  };
  const hide = [];
  const shifts = [];
  const spots = [];
  const late = [];
  const moved = (rect, d) => ({ left: rect.left, right: rect.right, top: rect.top + d, bottom: rect.bottom + d });
  for (const c of cands) {
    let dy = 0;
    if (c.spots && c.spots.length && c.rect) {
      const spot = c.fixed ? c.spots[0] : c.spots.find((x) => !x.late && !strays(c, x) && !hits(c, x.rect));
      spots.push([c.node, spot ? spot.pos : c.spots[0].pos]);
      if (!spot) {
        hide.push([c.node, true]);
        if (!c.fixed && c.spots.some((x) => x.late)) late.push([c, hide.length - 1, spots.length - 1]);
        continue;
      }
      c.rect = spot.rect;
    } else if (c.rect && !c.fixed && hits(c, c.rect)) {
      const alt = (c.alts || []).find((d) => !hits(c, moved(c.rect, d)));
      if (alt === undefined) {
        hide.push([c.node, true]);
        if (c.shiftable) shifts.push([c.node, c.dy0, 0]);
        continue;
      }
      dy = alt;
      c.rect = moved(c.rect, dy);
    }
    if (c.shiftable) shifts.push([c.node, c.dy0, dy]);
    hide.push([c.node, false]);
    if (c.rect) place(c);
  }
  // alt koseler (late): ilk geciste kendi adinin yerini tutar; adlar yerlestikten sonra, ad gizlendiyse ya da yer varsa
  for (const [c, hi, si] of late) {
    const spot = c.spots.find((x) => x.late && !strays(c, x) && !hitsLate(c, x.rect));
    if (!spot) continue;
    c.rect = spot.rect;
    hide[hi] = [c.node, false];
    spots[si] = [c.node, spot.pos];
    place(c);
  }
  return { hide, shifts, spots };
}

// Ogenin seviye rozeti (.zm-ic-ech) ve tur sinifli etiket yazilari (ad, devlet adi, durum rozeti, yaricap)
function echOf(e) {
  const n = e.item.type === 'marker' && e.main.getElement ? e.main.getElement() : null;
  return n && typeof n.querySelector === 'function' ? n.querySelector('.zm-ic-ech') : null;
}
function tagSpans(e, cls) {
  return e.extras
    .map((m) => m.getElement && m.getElement())
    .filter((el) => el && el.classList.contains(cls))
    .map((el) => el.firstElementChild)
    .filter(Boolean);
}

// SPEC-v33 3.6: ogenin son cozum sonucu (entry.collide: { anahtar: [gizli mi, rozet yeri] }; anahtar 'ech' ya da etiket sinifi)
// haritaya yeniden eklenen ya da ikonu yeniden kurulan ogeye hemen (ayni gorevde, boyamadan once) uygulanir; yeniden eklenen
// ad once gorunup sonra sonmez. Sonraki cozum gercek durumu yazar.
function applyCollideState(entry) {
  applyApart(entry);
  const st = entry && entry.collide;
  if (!st) return;
  // secili ogenin seviye rozeti sabit aday, ust ortada (resolveCollisions readBadge(sel, true)): secilmeden onceki sonuc uygulanmaz
  const selId = store.selection && store.selection.kind === 'item' ? store.selection.id : null;
  for (const key of Object.keys(st)) {
    if (key === 'ech' && entry.item.id === selId) continue;
    const [hidden, pos] = st[key];
    const nodes = key === 'ech' ? [echOf(entry)].filter(Boolean) : tagSpans(entry, key);
    for (const node of nodes) {
      if (node.classList.contains(COLLIDE_CLASS) !== hidden) node.classList.toggle(COLLIDE_CLASS, hidden);
      if (key === 'ech' && node.dataset.pos !== pos) {
        if (pos) node.dataset.pos = pos;
        else delete node.dataset.pos;
      }
    }
  }
}

// Ulke adlarini cizen modul (countries.js) etiketleri ayri bir karede yeniden basarsa store'a
// 'countryLabelsRedrawn' yayar.
// SPEC-v33 3.6: harita ya da isaret surukleniyorken cozum kosmaz (world-jump'in surukleme ortasi moveend'i dahil);
// istek not edilir, surukleme bitince bir kez kosar. Harita suruklemesinin sonu Leaflet'in moveend'i (ataletli birakista
// animasyon bitince; dragend'de degil), isaret suruklemesininki dragend ya da kesilme (dragEnded).
let collideAfterDrag = false;
let markerDragId = null; // surukleneni isaret (bindEvents dragstart/dragend, removeEntry)
function dragActive() {
  if (markerDragId) {
    const md = entries.get(markerDragId);
    if (md && markerDragMoving(md.main)) return true;
    markerDragId = null; // surukleme bitmis (dragend gelmemis olabilir)
  }
  const d = map && map.dragging;
  return !!(d && typeof d.moving === 'function' && d.moving());
}
function dragEnded() {
  if (!collideAfterDrag || dragActive()) return;
  collideAfterDrag = false;
  queueCollisions();
}
function queueCollisions() {
  if (collideQueued || !map) return;
  if (dragActive()) { collideAfterDrag = true; return; }
  collideAfterDrag = false; // istek simdi kuyrukta (harita suruklemesi bitince moveend getirir; atalette animasyon sonunda)
  collideQueued = true;
  setTimeout(() => {
    collideQueued = false;
    if (dragActive()) { collideAfterDrag = true; return; }
    // ekran disi ayiklama kuyrugu suruyorsa cakisma kuyruk bitince bir kez cozulur (yarim kumeyi olcmek bosa is)
    if (cullPending()) { cullCollide = true; return; }
    const t0 = performance.now();
    try { resolveCollisions(); } catch (e) { console.error('[render] etiket cakismasi', e); }
    cullTiming.collideMs = Math.max(cullTiming.collideMs, performance.now() - t0);
  }, 40);
}

// SPEC-v44 1.7 (D-19): catismadan sonra ust uste binen karsi taraf birlikleri ekranda birbirinden itilir. Kayitli yer, menzil ve olcum
// degismez; yalniz cizim en cok yarim ikon boyu kayar, yakinlasinca kendi yerine doner. APART_KM otesi (kucuk olcekte rastgele binisme)
// yerinde kalir. Ayni yere varan ayni taraf birlikleri asagida (stackPlan).
const APART_KM = 12;
const APART_FIT = 0.9; // ikon boyunun bu kadari ayrilinca iki isaret de okunur

// list: [{ id, side, x, y (piksel), lat, lng, r (yarim boy) }] -> Map(id -> [dx, dy]). Her birlik en yakin karsi birlikten uzaga gider
export function apartPlan(list) {
  const out = new Map();
  const sorted = [...list].sort((a, b) => a.lat - b.lat || (a.id < b.id ? -1 : 1));
  const band = APART_KM / 111;
  const near = new Map();
  for (let i = 0; i < sorted.length; i++) {
    const a = sorted[i];
    for (let j = i + 1; j < sorted.length && sorted[j].lat - a.lat <= band; j++) {
      const b = sorted[j];
      if (a.side === b.side) continue;
      const px = Math.hypot(a.x - b.x, a.y - b.y);
      if (px >= (a.r + b.r) * APART_FIT || haversineKm(a, b) > APART_KM) continue;
      for (const [p, q] of [[a, b], [b, a]]) if (!near.has(p.id) || px < near.get(p.id).px) near.set(p.id, { p, q, px });
    }
  }
  for (const [id, { p, q, px }] of near) {
    const push = ((p.r + q.r) * APART_FIT - px) / 2;
    // tam ust uste: kimlige gore sola ve saga
    const [ux, uy] = px > 0.5 ? [(p.x - q.x) / px, (p.y - q.y) / px] : [p.id < q.id ? -1 : 1, 0];
    const at = [Math.round(ux * push), Math.round(uy * push)];
    if (at[0] || at[1]) out.set(id, at);
  }
  return out;
}

// v49 P-2: ayni tarafin ayni yere varan birlikleri (birlikte saldiranlar, bir usste toplananlar) ortak merkezin cevresine acilir; yoksa
// yalniz en ustteki gorunur ve secilebilirdi. Yalniz yarisindan cogu ortulen ve STACK_KM icinde duranlar; haritanin uzak oldugu olcekte
// (STACK_MIN_ZOOM alti) ikonlar eskisi gibi kendi yerinde. Iki birlik yan yana, 3-6 halka, daha cogu altigen petek; aralarinda kalan karsi
// birlik de ayni halkaya girer, taraflar yan yana dizilir. Donus: Map(id -> [dx, dy])
const STACK_KM = 3;
const STACK_MIN_ZOOM = 5;
const STACK_HIDDEN = 0.5; // merkezler arasi uzaklik yarim boylarin toplaminin bu kadarindan azsa alttaki okunmuyor
const HEX = [[1, 0], [0.5, 0.866], [-0.5, 0.866], [-1, 0], [-0.5, -0.866], [0.5, -0.866]];
function stackSpots(n, gap) {
  if (n <= 6) {
    const R = gap / 2 / Math.sin(Math.PI / n);
    return Array.from({ length: n }, (_, i) => { const a = Math.PI + (2 * Math.PI * i) / n; return [R * Math.cos(a), R * Math.sin(a)]; });
  }
  const out = [[0, 0]];
  for (let ring = 1; out.length < n; ring++) {
    for (let s = 0; s < 6; s++) {
      const [a, b] = [HEX[s], HEX[(s + 1) % 6]];
      for (let k = 0; k < ring; k++) out.push([gap * (a[0] * (ring - k) + b[0] * k), gap * (a[1] * (ring - k) + b[1] * k)]);
    }
  }
  return out.slice(0, n);
}
export function stackPlan(list) {
  const out = new Map();
  const sorted = [...list].sort((a, b) => a.lat - b.lat || (a.id < b.id ? -1 : 1));
  const used = new Set();
  for (let i = 0; i < sorted.length; i++) {
    const a = sorted[i];
    if (used.has(a.id)) continue;
    const group = [a];
    for (let j = i + 1; j < sorted.length && sorted[j].lat - a.lat <= STACK_KM / 111; j++) {
      const b = sorted[j];
      if (!used.has(b.id) && Math.hypot(a.x - b.x, a.y - b.y) < (a.r + b.r) * STACK_HIDDEN && haversineKm(a, b) <= STACK_KM) group.push(b);
    }
    const sides = new Map(); // taraf -> [x toplami, adet]
    for (const u of group) { const s = sides.get(u.side) || [0, 0]; sides.set(u.side, [s[0] + u.x, s[1] + 1]); }
    if (sides.size === group.length) continue; // tek birlik ya da her taraftan bir tane: apartPlan'in isi
    for (const u of group) used.add(u.id);
    const west = (u) => { const [sum, n] = sides.get(u.side); return sum / n; };
    group.sort((p, q) => (p.side === q.side ? (p.x - q.x) || (p.id < q.id ? -1 : 1) : (west(p) - west(q)) || (String(p.side) < String(q.side) ? -1 : 1))); // soldaki solda kalir
    const cx = group.reduce((s, u) => s + u.x, 0) / group.length;
    const cy = group.reduce((s, u) => s + u.y, 0) / group.length;
    stackSpots(group.length, 2 * Math.max(...group.map((u) => u.r)) * APART_FIT)
      .forEach(([dx, dy], k) => { const u = group[k]; out.set(u.id, [Math.round(cx + dx - u.x), Math.round(cy + dy - u.y)]); });
  }
  return out;
}

function applyApart(entry) {
  const nodes = [entry.main, ...entry.extras].map((m) => m.getElement && m.getElement()).filter(Boolean);
  for (const n of nodes) {
    n.classList.toggle('zm-apart', !!entry.apart);
    if (!entry.apart) continue;
    n.style.setProperty('--zm-ax', `${entry.apart[0]}px`);
    n.style.setProperty('--zm-ay', `${entry.apart[1]}px`);
  }
  // ad ipucu da ikonun gorundugu yerde
  const tip = entry.main.getTooltip && entry.main.getTooltip();
  if (!tip) return;
  const [dx, dy] = entry.apart || [0, 0];
  const was = L.point(tip.options.offset);
  if (was.x === dx && was.y === dy + MARKER_TIP_Y) return;
  tip.options.offset = [dx, dy + MARKER_TIP_Y];
  if (tip.isOpen()) tip.update();
}

// Leaflet surukleme basladiktan sonra da tik payi icindeki ve tam basilan noktadaki hareketi yok sayar: alindigi yere geri getirilen
// ikon bir onceki adimda, farenin gerisinde kalir ve oraya kaydedilirdi. Pay surukleme boyunca kapali; basilan noktaya donus burada islenir.
function followPointer(entry, on) {
  const drag = entry.main.dragging && entry.main.dragging._draggable;
  if (!drag || !drag.options) return;
  if (entry.follow) for (const n of ['mousemove', 'touchmove']) document.removeEventListener(n, entry.follow, true);
  entry.follow = null;
  if (!on) { delete drag.options.clickTolerance; return; }
  drag.options.clickTolerance = 0;
  entry.follow = (e) => {
    const p = e.touches ? e.touches[0] : e;
    if (!drag._moving || !p || (e.touches && e.touches.length > 1) || p.clientX !== drag._startPoint.x || p.clientY !== drag._startPoint.y) return;
    drag._newPos = drag._startPos.add([0, 0]);
    drag._lastEvent = e;
    drag._updatePosition();
  };
  for (const n of ['mousemove', 'touchmove']) document.addEventListener(n, entry.follow, true);
}

// v49 Y-1: acilma payi ekran kaymasidir, kayitta yoktur. Ikon elde tasinirken pay isaretin gercek konumuna katilir: suruklenen,
// birakilan ve kaydedilen yer ayni noktadir; ad, halka ve yonga da oraya gider.
const DROP_BACK_PX = 4; // aldigi yere birakilan ikon tasinmis sayilmaz (kaydi payi kadar kaymasin)
function foldApart(entry) {
  const { main, apart } = entry;
  if (!apart) return;
  const at = map.latLngToLayerPoint(main.getLatLng()).add(apart);
  entry.folded = { apart, at };
  entry.apart = null;
  applyApart(entry);
  const ll = map.layerPointToLatLng(at);
  main.setLatLng(ll);
  for (const x of entry.extras) x.setLatLng(ll);
  // Leaflet surukleme basinda ikonun yerini okumustu; farki oradan sayar
  const drag = main.dragging && main.dragging._draggable;
  if (drag && drag._startPos) drag._startPos = drag._startPos.add(apart);
}

// Surukleme kayda gecmeden bitti: pay geri takilir (yeri cagiran geri koyar)
function unfoldApart(entry) {
  if (!entry.folded) return;
  entry.apart = entry.folded.apart;
  entry.folded = null;
  applyApart(entry);
}

// Ikon alindigi yere birakildi mi; oyleyse kayitli yerine ve payina doner. Acilmamis ikonda (pay katilmadi) yalniz tam ayni piksel
function droppedBack(entry, from) {
  const f = entry.folded;
  const at = f ? f.at : from && map.latLngToLayerPoint(from);
  const back = !!at && map.latLngToLayerPoint(entry.main.getLatLng()).distanceTo(at) <= (f ? DROP_BACK_PX : 0);
  if (!back) { entry.folded = null; return false; }
  unfoldApart(entry);
  if (canRelocate(entry, entry.item)) relocateLayers(entry, entry.item);
  redrawLate(entry);
  store.emit('item:drag', { id: entry.item.id, phase: 'revert' });
  updateRangeRings();
  return true;
}

// Eldeyken bekletilen degisiklik (putIcon, upsertItem): surukleme kayda gecmeden bitti, yanki gelmeyecek
function redrawLate(entry) {
  const { late, apart } = entry;
  if (!late) return;
  const id = entry.item.id;
  if (late !== true) {
    entry.late = null;
    entry.main.setIcon(late);
    if (entry.onMap) applyCollideState(entry);
    return;
  }
  queueMicrotask(() => {
    if (entries.get(id) !== entry) return;
    upsertItem(id, true);
    const e = entries.get(id);
    if (!e) return;
    e.apart = apart; // yigindaki yeri ayni karede
    applyApart(e);
    queueCollisions();
  });
}

// Ikonun ekranda gorundugu yere gore cizenler (komuta halkasi ve bagi, secim halkasi, yonga, catisma efekti) icin acilma payi
let spreadStamp = 0;
export const spreadRev = () => spreadStamp; // her degisen acilmada artar
export function iconShift(id) {
  const e = entries.get(id);
  return (e && e.onMap && e.apart) || null;
}

// Cizim konumunun (ll) ikonun gorundugu noktaya tasinmis hali; acilmamis ikonda ll'nin kendisi
export function seenLatLng(id, ll) {
  const at = iconShift(id);
  return at ? map.layerPointToLatLng(map.latLngToLayerPoint(ll).add(at)) : ll;
}

// Kutu secimi icin: acilmis ikon gorundugu noktasiyla, otekiler oldugu gibi
export function seenItem(item) {
  if (!iconShift(item.id)) return item;
  const { main, shift } = entries.get(item.id);
  const ll = seenLatLng(item.id, main.getLatLng());
  return { ...item, geometry: { type: 'Point', coordinates: [ll.lng - shift, ll.lat] } };
}

// Catisma efekti icin: kayitli yeri [enlem, boylam] olan ikonun payi; ikon orada degilse null. Delegeye kimlik gitmez: o noktada tek
// ikon varsa onun payi, birden cok ikon varsa hangisinin ates ettigi belli degildir (pay yok)
export function shiftAtSpot(id, spot) {
  const here = (e) => {
    const c = e && e.onMap && e.item.type === 'marker' && e.item.geometry.coordinates;
    return !!c && c[0] === spot[1] && c[1] === spot[0];
  };
  if (id) { const e = entries.get(id); return here(e) ? e.apart || [0, 0] : null; }
  const found = [...entries.values()].filter(here);
  return found.length === 1 ? found[0].apart || [0, 0] : null;
}

// Birlikte suruklenen grup kendi basina nasil acilir: birakilan yerde ikonlarin alacagi pay (kimlik -> [dx, dy])
export function groupSpread(ids) {
  return spreadPlan(spreadList(new Set(ids)));
}

// Taraf: masada taraf kimligi, delegede (taraf gitmez) gordugu renk
function spreadList(only = null) {
  const list = [];
  const wrap = document.getElementById('map-wrap');
  const scale = document.body.classList.contains('presenting') ? Number(wrap && wrap.dataset.presentScale) || 1 : 1;
  for (const e of entries.values()) {
    const it = e.item;
    if (!e.onMap || (only && !only.has(it.id)) || it.type !== 'marker' || !it.icon || !icons.isMilitaryIcon(it.icon.key)) continue;
    const ll = e.main.getLatLng();
    const p = map.latLngToLayerPoint(ll);
    list.push({ id: it.id, side: it.factionId || resolveColors(it.icon, palette()).color, x: p.x, y: p.y, lat: ll.lat, lng: ll.lng, r: (num(it.icon.size, 36) / 2) * scale });
  }
  return list;
}

// Once ayni taraf (stackPlan), sonra acilmis yerlerinden karsi taraf
function spreadPlan(list) {
  const stack = map.getZoom() >= STACK_MIN_ZOOM ? stackPlan(list) : new Map();
  const plan = apartPlan(stack.size ? list.map((u) => { const at = stack.get(u.id); return at ? { ...u, x: u.x + at[0], y: u.y + at[1] } : u; }) : list);
  for (const [id, at] of stack) { const p = plan.get(id); plan.set(id, p ? [at[0] + p[0], at[1] + p[1]] : at); }
  return plan;
}

function spreadMarkers() {
  const plan = spreadPlan(spreadList());
  let changed = false;
  for (const [id, e] of entries) {
    if (e.folded) continue; // elde tasinan ikon
    const want = plan.get(id) || null;
    if (String(want) === String(e.apart || null)) continue;
    e.apart = want;
    changed = true;
    if (e.onMap) applyApart(e);
  }
  const pane = map.getPane(COMMAND_BADGE_PANE);
  if (pane) for (const n of pane.querySelectorAll('.zm-cmd-badge')) { if (n.dataset.held) continue; const { apart: at } = entries.get(n.dataset.id) || {}; n.style.translate = at ? `${at[0]}px ${at[1]}px` : ''; }
  if (!changed) return;
  spreadStamp += 1;
  store.emit('markers:spread');
}

function resolveCollisions() {
  const box = map.getContainer().getBoundingClientRect();
  if (!box.width) return;
  spreadMarkers();
  const cands = []; // { node, rect, owner, fixed, shape?, spots?, avoid? }
  const inView = (r) => r.width && r.height && r.right >= box.left && r.left <= box.right && r.bottom >= box.top && r.top <= box.bottom;
  const padded = (r, pad) => ({ left: r.left - pad, right: r.right + pad, top: r.top - pad, bottom: r.bottom + pad });
  const refOf = new Map(); // dugum -> [kayit, anahtar] (sonuc kayda saklanir, applyCollideState)
  // SPEC-v33 3.6: gorunur alanin disindaki gizlenebilir dugum adaylara girmez; son sonucu (sinif, rozet yeri, ulke adi
  // kaymasi) oldugu gibi kalir. Kaydirirken ekrana giren ad ve rozet en son cozulmus haliyle gelir (eskiden ekran disinda
  // "gorunur" yapiliyor, bir sonraki cozumde topluca sonuyordu).
  const read = (node, owner, fixed, pad = COLLIDE_PAD, measured = null, ref = null) => {
    if (!node) return null;
    const r = measured || node.getBoundingClientRect();
    const seen = inView(r);
    if (!seen && !fixed) return null;
    if (ref) refOf.set(node, ref);
    const c = { node, rect: seen ? padded(r, pad) : null, owner, fixed };
    cands.push(c);
    return c;
  };
  // isaret ikonu gercek sekliyle engel (v26 rozet): .zm-ic kutusu ve zm-shape-* sinifi
  // ikonun kendi kucuk rozetleri (hasar kosesi, ???, tahkimat, sarsilma): komsu rozet ve ad bunlari ortmez. Yalniz gorunur
  // alandaki isarette okunur; sonuc ogeye gore saklanir (seviye rozeti yeniden sorgulamaz)
  const OWN_MARKS = '.zm-ic-badge, .zm-fort-badge, .zm-shaken-badge, .zm-ic-hq, .zm-eco-badge'; // SPEC-v32 bayrak, SPEC-v36 etki rozeti
  const marks = new Map();
  const marksOf = (e) => marks.get(e.item.id) || [];
  const readIcon = (e) => {
    const node = e.main.getElement && e.main.getElement();
    const c = read(node, e.item.id, true, 0);
    const ic = c && c.rect && e.item.type === 'marker' && typeof node.querySelector === 'function' ? node.querySelector('.zm-ic') : null;
    if (!ic) return;
    c.shape = iconShape(iconKind(ic.className), ic.getBoundingClientRect());
    const own = [...node.querySelectorAll(OWN_MARKS)];
    if (!own.length) return;
    marks.set(e.item.id, own);
    own.forEach((n) => read(n, e.item.id, true, 0));
  };
  const selId = store.selection && store.selection.kind === 'item' ? store.selection.id : null;
  const list = [...entries.values()].filter((e) => e.onMap).reverse(); // ustteki katman once; cizilmeyen oge yok sayilir
  const sel = selId ? entries.get(selId) : null;
  const badgePane = map.getPane(COMMAND_BADGE_PANE);
  const cmdBadges = badgePane ? [...badgePane.querySelectorAll('.zm-cmd-badge')] : [];
  const cmdOf = new Map(cmdBadges.map((n) => [n.dataset.id, n]));
  // seviye rozeti (v26 rozet, SPEC-v26 1): ust orta doluysa ikonun koselerini sirayla dener, hicbirine sigmazsa soner.
  // Kendi adini, komutanlik rozetini ve kucuk rozetlerini ortmez (sahibi ayni olsa da: avoid). Secili ogeninki sabit, ust ortada.
  const readBadge = (e, fixed) => {
    const ech = echOf(e);
    if (!ech) return;
    const c = read(ech, e.item.id, fixed, 0, null, [e, 'ech']);
    const ic = ech.parentElement;
    if (!c || !c.rect || !ic) return;
    const r = ic.getBoundingClientRect();
    const bw = c.rect.right - c.rect.left; // read paysiz olctu: rozetin kendi kutusu
    const bh = c.rect.bottom - c.rect.top;
    // SPEC-v32: karargahta rozetin flamanin sagindaki yeri (icons.js renderIcon --zm-hq-x; badgeOpts)
    c.spots = badgeSpots(r, bw, bh, badgeOpts(ech, ic, r));
    c.rect = c.spots[0].rect;
    const own = [
      ...['zm-item-title', 'zm-state-label', 'zm-status-badge', 'zm-radius-label'].flatMap((cls) => tagSpans(e, cls)),
      ...(cmdOf.has(e.item.id) ? [cmdOf.get(e.item.id)] : []),
      ...marksOf(e),
    ];
    c.avoid = own.map((n) => n.getBoundingClientRect()).filter((x) => x.width && x.height).map((x) => padded(x, COLLIDE_PAD));
  };
  // 1. secili oge: ikonu ve etiketleri her zaman gorunur
  if (sel) {
    if (sel.item.type === 'marker' || sel.item.type === 'label') readIcon(sel);
    readBadge(sel, true);
    for (const cls of ['zm-item-title', 'zm-state-label', 'zm-status-badge', 'zm-radius-label']) tagSpans(sel, cls).forEach((n) => read(n, selId, true, COLLIDE_PAD, null, [sel, cls]));
  }
  // 2. engeller: metin etiketleri, isaret ikonlari, durum rozetleri
  for (const e of list) {
    if (e === sel) continue;
    if (e.item.type === 'label' || e.item.type === 'marker') readIcon(e);
    tagSpans(e, 'zm-status-badge').forEach((n) => read(n, e.item.id, true, COLLIDE_PAD, null, [e, 'zm-status-badge']));
  }
  // 2b. komutanlik rozetleri (kendi bolmesi, isaretlerin ustu) sabit; seviye rozetleri gizlenebilir, adlardan once (K2)
  cmdBadges.forEach((n) => read(n, n.dataset.id || null, true, 0));
  for (const e of badgeQueue(list.filter((x) => x !== sel && x.item.type === 'marker'))) readBadge(e, false);
  // 3. gizlenebilir etiketler, oncelik sirasiyla
  for (const cls of ['zm-item-title', 'zm-state-label']) {
    for (const e of list) if (e !== sel) tagSpans(e, cls).forEach((n) => read(n, e.item.id, false, COLLIDE_PAD, null, [e, cls]));
  }
  for (const e of list) if (e !== sel) tagSpans(e, 'zm-radius-label').forEach((n) => read(n, e.item.id, false, COLLIDE_PAD, null, [e, 'zm-radius-label']));
  // yildizli baskentler (map.js: .zm-place.cap; secilmis baskent dahil): ulke adlarindan once yerlesir
  const placesPane = map.getPane('zPlaces');
  if (placesPane) placesPane.querySelectorAll('.zm-place.cap').forEach((n) => read(n, null, false));
  // ulke adlari (SPEC-v4 4.2): ogelerin ve ikonlarin altinda kalir, cakisinca kendisi soner. Sinif etiketin kendi
  // dugumune (.zm-country-label) yazilir; bos kutulu Leaflet ikonunda olcu yazinin ilk cocugundan alinir. Buyuk
  // etiket (buyuk ulke) once yerlesir: kucuk komsunun adi onun ustune binmez.
  const countryLabels = [];
  for (const pane of ['zCountryLabels', 'zItemLabels']) {
    const p = map.getPane(pane);
    if (p) p.querySelectorAll('.zm-country-label').forEach((n) => countryLabels.push(n));
  }
  countryLabels
    .map((n) => {
      let r = n.getBoundingClientRect();
      if ((!r.width || !r.height) && n.firstElementChild) r = n.firstElementChild.getBoundingClientRect();
      return { n, r };
    })
    .sort((a, b) => (b.r.width * b.r.height) - (a.r.width * a.r.height))
    .forEach(({ n, r }) => {
      // olcu kaymasiz yerden: onceki cozumun verdigi dikey kayma (--zm-cl-dy) geri alinir
      const dy0 = Number.parseFloat(n.style.getPropertyValue('--zm-cl-dy')) || 0;
      const base = dy0 ? { left: r.left, right: r.right, width: r.width, height: r.height, top: r.top - dy0, bottom: r.bottom - dy0 } : r;
      const c = read(n, null, false, COLLIDE_PAD, base);
      if (!c) return; // gorunur alanin disinda: son kaymasi ve sinifi kalir
      // ad tamamen sonmeden once yakin konumlar (SPEC-v4 8, Y-9): ad yuksekligi kadar yukari/asagi, sonra iki kati;
      // ulkenin ic cemberinden (countries.js data-cl-room) tasmadan
      const room = Number.parseFloat(n.dataset.clRoom) || 0;
      const h = base.height;
      c.shiftable = true;
      c.dy0 = dy0;
      c.alts = h ? [-h, h, -2 * h, 2 * h].filter((d) => Math.abs(d) <= room).map((d) => Math.round(d)) : [];
    });
  if (placesPane) placesPane.querySelectorAll('.zm-place:not(.cap)').forEach((n) => read(n, null, false));

  const { hide, shifts, spots } = placeCollisions(cands); // shifts: ulke adlarinin dikey kaymasi; spots: seviye rozetinin yeri
  for (const [node, pos] of spots) {
    const want = pos === 'top' ? undefined : pos;
    if (node.dataset.pos === want) continue;
    if (want) node.dataset.pos = want;
    else delete node.dataset.pos;
  }
  for (const [node, on] of hide) {
    if (node.classList.contains(COLLIDE_CLASS) !== on) node.classList.toggle(COLLIDE_CLASS, on);
  }
  for (const [node, was, dy] of shifts) {
    if (was === dy) continue;
    if (dy) node.style.setProperty('--zm-cl-dy', `${dy}px`);
    else node.style.removeProperty('--zm-cl-dy');
  }
  // SPEC-v33 3.6: sonuc kayitlara (yeniden eklenince applyCollideState); gorunur alan disindaki anahtarlar son haliyle kalir
  const slot = (node) => {
    const ref = refOf.get(node);
    if (!ref) return null;
    const [e, key] = ref;
    return ((e.collide ||= {})[key] ||= [false, undefined]);
  };
  for (const [node, on] of hide) { const st = slot(node); if (st) st[0] = on; }
  for (const [node, pos] of spots) { const st = slot(node); if (st) st[1] = pos === 'top' ? undefined : pos; }
}

// ---------------------------------------------------------------- acilis

function updateZoomClasses() {
  const z = map.getZoom();
  const c = map.getContainer();
  c.classList.toggle('zm-z-low', z < 5);
  c.classList.toggle('zm-z-verylow', z < 3);
}

export function initRender(c) {
  ctx = c;
  map = c.map;
  store = c.store;
  if (map.pm) {
    map.pm.setGlobalOptions({ panes: { vertexPane: 'zMeasure', layerPane: 'zMeasure', markerPane: 'zMeasure' } });
  }
  store.on('change', onChange);
  store.on('layerToggle', () => { syncLayers(); applySelection(); });
  store.on('selection', () => applySelection());
  store.on('multiSelection', () => { applyMultiHighlight(); if (multiDrawnChanged) queueCollisions(); });
  store.on('items:drag', (d) => { if (!d) queueCollisions(); }); // v50: birlikte tasinan komutanlik rozeti yerine dondu
  store.on('tool', () => refreshInteractivity());
  store.on('viewAs', () => { refreshInteractivity(); updateRangeRings(); });
  // meta yama (kayit saati, cevrimici) haritayi degistirmez: menzil ve etiket cakismasi yeniden hesaplanmaz
  // SPEC-v18 5 (M2): cakisma yalniz cizili bir ogeye dokunan yamada (onChange bu dinleyiciden once calisir)
  store.on('change', (d) => { if (!d || !d.meta) { updateRangeRings(); if (collideDirty) queueCollisions(); } });
  map.on('zoomend viewreset', () => { updateAllArrowHeads(); updateZoomClasses(); });
  // ekran disi ayiklama (plan 9): kaydirma surerken yalniz ekleme, bitince tam gecis. Sag tik menusu kaydirmada
  // kapanir (contextmenu.js); pin de burada duser.
  map.on('movestart zoomstart', () => { menuPinId = null; });
  map.on('move', onMapMove);
  // SPEC-v30: once kaydirmasi degisen ogeler yeni kopyaya tasinir (Leaflet dinleyicileri kayit sirasiyla cagirir), sonra ekran
  // disi ayiklama (kutular cizim kopyasinda)
  // SPEC-v33 3.8: Leaflet her zoomend'i ayni anda bir moveend izler (Map._moveEnd); ikisine birden baglamak isi iki kez
  // yapiyordu. Yalniz moveend ve resize.
  map.on('moveend resize', reshiftAll);
  addReshiftCheck(itemsNeedReshift); // surukleme ici: yalniz tasinacak oge varsa
  map.on('moveend resize', () => cullNow());
  // etiket cakismasi: gorunum, veri, secim, katman ya da sunum olcegi (SPEC-v14 3.3) degisince yeniden cozulur (T21)
  map.on('moveend resize', queueCollisions);
  for (const ev of ['selection', 'layerToggle', 'viewAs', 'countriesLoaded', 'presentScale']) store.on(ev, queueCollisions);
  store.on('labelScale', queueCollisions); // SPEC-v18 K4: kisisel etiket carpani (textsize.js; K-20)
  store.on('countriesLoaded', () => refreshEcoBadges()); // SPEC-v36 6.2: ulke adlari geldi, rozet ipucu koddan ada doner
  // altligin yer adlari (map.js) gorunum olayindan sonra ayri bir karede yeniden cizilir: yeni adlar cakisma
  // cozumunden gecmeden gorunmesin (D Y-B). map.js bunu 'placesRedrawn' ile haber verir.
  store.on('placesRedrawn', queueCollisions);
  store.on('countryLabelsRedrawn', queueCollisions);
  updateZoomClasses();
  rebuildAll();
  queueCollisions();
}

export const init = initRender;
