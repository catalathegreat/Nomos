// KML ve GeoJSON ice/disa aktarma (Google My Maps gocu). docs/SPEC.md + docs/SPEC-v2.md A, C5 + SPEC-v3 madde 2
// (kullanici metni tek alandir: ice aktarmada dil sorusu yok, disa aktarmada tek metin).
// Ayristirma saf fonksiyonlardadir; DOMParser disaridan verilebilir (parseKML(text, { DOMParser })).
// My Maps ikonlari birebir alinir: icon-<id>-<RRGGBB> -> mm:<id> + renk, renksiz icon-<id> (eski set) -> mmo:<id>.
import { STATUSES, LIMITS, newId, normalizeItem, normalizeLayer, normalizeIcon } from '/shared/schema.js';
import { resolveColors, darken } from '/shared/colors.js';
import { t, pick } from '/shared/i18n.js';
import { iconHTML, iconLabel, isMyMapsNewerId, isMyMapsOlderId, myMapsRef } from '../icons.js';
import { homeGeometry } from '/shared/move.js';
import { tightBox } from '../view-copy.js';
import { readGeometry, writePath } from './kml-world.js';

const DEFAULT_ICON_COLOR = '#0288d1';
const LANGS = ['tr', 'en'];
const otherLang = (l) => (l === 'en' ? 'tr' : 'en');

// ---------------------------------------------------------------- renk

// KML 'aabbggrr' -> { color: '#rrggbb', opacity: 0..1 }
export function kmlColor(s) {
  const h = String(s || '').trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{8}$/.test(h)) {
    if (/^[0-9a-fA-F]{6}$/.test(h)) return { color: `#${h.slice(4, 6)}${h.slice(2, 4)}${h.slice(0, 2)}`.toLowerCase(), opacity: 1 };
    return null;
  }
  const a = parseInt(h.slice(0, 2), 16) / 255;
  return { color: `#${h.slice(6, 8)}${h.slice(4, 6)}${h.slice(2, 4)}`.toLowerCase(), opacity: Math.round(a * 1000) / 1000 };
}

// '#rrggbb' + opaklik -> KML 'aabbggrr'
export function toKmlColor(hex, opacity = 1) {
  let h = String(hex || '#000000').replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  h = (h + '000000').slice(0, 6).toLowerCase();
  const a = Math.round(Math.min(1, Math.max(0, Number.isFinite(opacity) ? opacity : 1)) * 255).toString(16).padStart(2, '0');
  return `${a}${h.slice(4, 6)}${h.slice(2, 4)}${h.slice(0, 2)}`;
}

// ---------------------------------------------------------------- metin

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
export function decodeEntities(s) {
  return String(s || '').replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (m, e) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
    }
    return Object.prototype.hasOwnProperty.call(ENTITIES, e) ? ENTITIES[e] : m;
  });
}

// My Maps aciklamasi (HTML) -> duz metin. <br> satir sonu olur, diger etiketler silinir.
export function htmlToText(html) {
  let s = String(html || '');
  s = s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
  s = s.replace(/<(script|style)[\s\S]*?<\/\1>/gi, '');
  s = s.replace(/<br\s*\/?>/gi, '\n');
  s = s.replace(/<\/(p|div|li|h[1-6]|tr)>/gi, '\n');
  s = s.replace(/<li[^>]*>/gi, '- ');
  s = s.replace(/<[^>]*>/g, '');
  s = decodeEntities(s);
  s = s.replace(/\r\n?/g, '\n').replace(/[ \t ]+\n/g, '\n').replace(/\n{3,}/g, '\n\n');
  return s.trim();
}

export function firstImageUrl(html) {
  const m = /<img[^>]+src\s*=\s*["']([^"']+)["']/i.exec(String(html || ''));
  if (m && /^https?:\/\//i.test(m[1])) return decodeEntities(m[1]);
  return '';
}

export function cleanTitle(s) {
  return String(s || '').replace(/[\s ]+/g, ' ').trim();
}

const STATUS_TAGS = [
  ['\\[\\s*destroyed\\s*\\]|\\[\\s*imha edildi\\s*\\]', 'destroyed'],
  ['\\[\\s*disorgani[sz]ed\\s*\\]|\\[\\s*da[gğ][ıi]n[ıi]k\\s*\\]', 'disorganized'],
  ['\\[\\s*damaged\\s*\\]|\\[\\s*hasarl[ıi]\\s*\\]', 'damaged'],
  ['\\[\\s*planned\\s*\\]|\\[\\s*planlanan\\s*\\]', 'planned'],
  ['\\[\\s*unverified\\s*\\]|\\[\\s*do[gğ]rulanmam[ıi][sş]\\s*\\]', 'unverified'],
];

// Baslik/aciklamadaki [DESTROYED] gibi etiketleri duruma cevirir ve etiketi metinden kaldirir.
// Aciklama yalniz '???' ise 'unverified'.
export function extractStatus(title, description) {
  let ti = String(title || '');
  let d = String(description || '');
  let status = 'active';
  for (const [src, st] of STATUS_TAGS) {
    const test = new RegExp(src, 'i');
    if (test.test(ti) || test.test(d)) {
      if (status === 'active') status = st;
      const all = new RegExp(src, 'gi');
      ti = ti.replace(all, ' ');
      d = d.replace(all, ' ');
    }
  }
  ti = cleanTitle(ti);
  d = d.replace(/[ \t ]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (d === '???') {
    if (status === 'active') status = 'unverified';
    d = '';
  }
  return { title: ti, description: d, status };
}

// ---------------------------------------------------------------- koordinat

export function parseCoordinates(text) {
  const out = [];
  for (const tok of String(text || '').trim().split(/\s+/)) {
    if (!tok) continue;
    const p = tok.split(',');
    const lng = Number(p[0]); const lat = Number(p[1]);
    if (Number.isFinite(lng) && Number.isFinite(lat) && lat >= -90 && lat <= 90 && lng >= -540 && lng <= 540) out.push([lng, lat]);
  }
  return out;
}

export function closeRing(ring) {
  const r = ring.filter((p, i) => i === 0 || p[0] !== ring[i - 1][0] || p[1] !== ring[i - 1][1]);
  if (r.length < 3) return null;
  const a = r[0]; const b = r[r.length - 1];
  if (a[0] !== b[0] || a[1] !== b[1]) r.push([a[0], a[1]]);
  return r.length >= 4 ? r : null;
}

// Merkez [lng,lat] + yaricap km -> kapali halka (kuresel hedef noktasi formulu)
export function circleRing(center, radiusKm, steps = 64) {
  const Re = 6371.0088;
  const [lng0, lat0] = center;
  const p1 = (lat0 * Math.PI) / 180; const l1 = (lng0 * Math.PI) / 180;
  const dl = radiusKm / Re;
  const ring = [];
  for (let i = 0; i < steps; i++) {
    const th = (2 * Math.PI * i) / steps;
    const p2 = Math.asin(Math.sin(p1) * Math.cos(dl) + Math.cos(p1) * Math.sin(dl) * Math.cos(th));
    const l2 = l1 + Math.atan2(Math.sin(th) * Math.sin(dl) * Math.cos(p1), Math.cos(dl) - Math.sin(p1) * Math.sin(p2));
    ring.push([Math.round(((l2 * 180) / Math.PI) * 1e6) / 1e6, Math.round(((p2 * 180) / Math.PI) * 1e6) / 1e6]);
  }
  ring.push([...ring[0]]);
  return ring;
}

// ---------------------------------------------------------------- KML ayristirma

function lname(n) {
  return (n && (n.localName || n.nodeName || '').replace(/^.*:/, '')) || '';
}
function elementChildren(n) {
  const out = [];
  const list = n ? n.childNodes || [] : [];
  for (let i = 0; i < list.length; i++) if (list[i].nodeType === 1) out.push(list[i]);
  return out;
}
function child(n, name) {
  return elementChildren(n).find((c) => lname(c) === name) || null;
}
function childrenNamed(n, name) {
  return elementChildren(n).filter((c) => lname(c) === name);
}
function descendants(n, name, out = []) {
  for (const c of elementChildren(n)) {
    if (lname(c) === name) out.push(c);
    descendants(c, name, out);
  }
  return out;
}
function textOf(n) {
  return n ? String(n.textContent || '') : '';
}
function childText(n, name) {
  return textOf(child(n, name)).trim();
}

// <Style> -> duz nesne
export function readStyle(st) {
  const out = {};
  if (!st) return out;
  const icon = child(st, 'IconStyle');
  if (icon) {
    const c = kmlColor(childText(icon, 'color'));
    if (c) out.iconColor = c;
    const sc = Number(childText(icon, 'scale'));
    if (Number.isFinite(sc) && childText(icon, 'scale') !== '') out.iconScale = sc;
    const ic = child(icon, 'Icon');
    if (ic) out.iconHref = childText(ic, 'href');
  }
  const line = child(st, 'LineStyle');
  if (line) {
    const c = kmlColor(childText(line, 'color'));
    if (c) out.lineColor = c;
    const w = Number(childText(line, 'width'));
    if (Number.isFinite(w) && childText(line, 'width') !== '') out.lineWidth = w;
  }
  const poly = child(st, 'PolyStyle');
  if (poly) {
    const c = kmlColor(childText(poly, 'color'));
    if (c) out.polyColor = c;
    if (childText(poly, 'fill') !== '') out.fill = childText(poly, 'fill') !== '0';
    if (childText(poly, 'outline') !== '') out.outline = childText(poly, 'outline') !== '0';
  }
  const lab = child(st, 'LabelStyle');
  if (lab) {
    const c = kmlColor(childText(lab, 'color'));
    if (c) out.labelColor = c;
    const sc = Number(childText(lab, 'scale'));
    if (Number.isFinite(sc) && childText(lab, 'scale') !== '') out.labelScale = sc;
  }
  return out;
}

function collectStyles(root) {
  const styles = new Map();
  const maps = new Map();
  for (const st of descendants(root, 'Style')) {
    const id = st.getAttribute && st.getAttribute('id');
    if (id) styles.set(id, readStyle(st));
  }
  for (const sm of descendants(root, 'StyleMap')) {
    const id = sm.getAttribute && sm.getAttribute('id');
    if (!id) continue;
    let normal = null;
    for (const pair of childrenNamed(sm, 'Pair')) {
      if (childText(pair, 'key') === 'normal') {
        const inline = child(pair, 'Style');
        normal = inline ? { inline: readStyle(inline) } : { url: childText(pair, 'styleUrl') };
      }
    }
    if (normal) maps.set(id, normal);
  }
  return { styles, maps };
}

// '#icon-1502-0097A7' -> stil nesnesi (StyleMap ise normal stil)
export function resolveStyleUrl(url, styles, maps, depth = 0) {
  if (!url || depth > 4) return {};
  const id = String(url).trim().replace(/^[^#]*#/, '');
  if (maps.has(id)) {
    const n = maps.get(id);
    if (n.inline) return n.inline;
    return resolveStyleUrl(n.url, styles, maps, depth + 1);
  }
  return styles.get(id) || {};
}

// Stil kimliginden My Maps ikon kodunu ve rengini cikarir: icon-1502-0097A7-nodesc(-normal)
export function googleIconFromId(id) {
  const m = /icon-(\d{1,5})(?:-([0-9a-fA-F]{6})(?![0-9a-zA-Z]))?/.exec(String(id || ''));
  if (!m) return null;
  return { code: String(Number(m[1])), color: m[2] ? `#${m[2].toLowerCase()}` : '' };
}

// IconStyle href'inden My Maps kodu: eski set gorseli (stock/<id>-<ad>.png) ya da yeni set glifi (onion/<id>-...)
export function googleIconFromHref(href) {
  const s = String(href || '');
  let m = /mapspro\/images\/stock\/(\d{1,5})-([^/?#]+)\.png/i.exec(s);
  if (m && m[1] !== '503') return { code: String(Number(m[1])), set: 'older' };
  m = /icons\/onion\/(\d{1,5})-/i.exec(s);
  if (m) return { code: String(Number(m[1])), set: 'newer' };
  return null;
}

// My Maps stil kimligi + stil -> { icon, kind: 'mm'|'mmo'|'fallback' } (SPEC-v2 C5, sezgisel esleme yok)
export function myMapsIconFromStyle(styleUrl, style = {}) {
  const g = googleIconFromId(styleUrl);
  const h = googleIconFromHref(style.iconHref);
  const scale = Number.isFinite(style.iconScale) && style.iconScale > 0 ? style.iconScale : 1;
  const size = Math.round(Math.min(96, Math.max(16, 36 * scale)));
  const styleColor = style.iconColor && style.iconColor.color !== '#ffffff' ? style.iconColor.color : '';
  const mk = (key, color, kind) => ({ icon: { key, color: color || DEFAULT_ICON_COLOR, size, shape: 'circle', echelon: 'none', headquarters: false }, kind });
  if (g && g.color) {
    if (isMyMapsNewerId(g.code)) return mk(`mm:${g.code}`, g.color, 'mm');
    if (g.code === '503') return mk('mm:1899', g.color, 'mm');
    if (isMyMapsOlderId(g.code)) return mk(`mmo:${g.code}`, g.color, 'mmo');
    return mk(`mm:${g.code}`, g.color, 'unknown');
  }
  if (g) {
    if (isMyMapsOlderId(g.code) && g.code !== '503') return mk(`mmo:${g.code}`, styleColor, 'mmo');
    if (isMyMapsNewerId(g.code)) return mk(`mm:${g.code}`, styleColor, 'mm');
  }
  if (h) {
    if (h.set === 'older' && isMyMapsOlderId(h.code)) return mk(`mmo:${h.code}`, styleColor, 'mmo');
    if (h.set === 'newer') return mk(`mm:${h.code}`, styleColor, isMyMapsNewerId(h.code) ? 'mm' : 'unknown');
  }
  if (g) return mk(`mm:${g.code}`, styleColor, 'unknown');
  return mk('mm:1899', styleColor, 'fallback');
}

function readExtended(node) {
  const out = {};
  const ext = child(node, 'ExtendedData');
  if (!ext) return out;
  for (const d of descendants(ext, 'Data')) {
    const name = (d.getAttribute && d.getAttribute('name')) || '';
    const disp = childText(d, 'displayName');
    if (name) out[name] = { value: childText(d, 'value'), label: disp || name };
  }
  for (const d of descendants(ext, 'SimpleData')) {
    const name = (d.getAttribute && d.getAttribute('name')) || '';
    if (name) out[name] = { value: textOf(d).trim(), label: name };
  }
  return out;
}

function geometriesOf(node, acc = { points: [], lines: [], polys: [] }) {
  for (const g of elementChildren(node)) {
    const n = lname(g);
    if (n === 'Point') {
      const c = parseCoordinates(childText(g, 'coordinates'));
      if (c.length) acc.points.push(c[0]);
    } else if (n === 'LineString') {
      const c = parseCoordinates(childText(g, 'coordinates'));
      if (c.length >= 2) acc.lines.push(c);
    } else if (n === 'LinearRing') {
      const r = closeRing(parseCoordinates(childText(g, 'coordinates')));
      if (r) acc.polys.push([r]);
    } else if (n === 'Polygon') {
      const rings = [];
      const outer = child(g, 'outerBoundaryIs');
      const outerRing = outer ? closeRing(parseCoordinates(childText(child(outer, 'LinearRing'), 'coordinates'))) : null;
      if (outerRing) {
        rings.push(outerRing);
        for (const inner of childrenNamed(g, 'innerBoundaryIs')) {
          for (const lr of childrenNamed(inner, 'LinearRing')) {
            const r = closeRing(parseCoordinates(childText(lr, 'coordinates')));
            if (r) rings.push(r);
          }
        }
        acc.polys.push(rings);
      }
    } else if (n === 'MultiGeometry') {
      geometriesOf(g, acc);
    }
  }
  return acc;
}

function jsonOr(v, fallback) {
  try { return JSON.parse(v); } catch { return fallback; }
}

const ZORBY_FIELDS = new Set(['zorby_type', 'zorby_icon', 'zorby_status', 'zorby_style', 'zorby_radiusKm', 'zorby_center', 'zorby_arrowHead',
  'zorby_kind', 'zorby_country', 'zorby_lang', 'zorby_title_tr', 'zorby_title_en', 'zorby_description_tr', 'zorby_description_en',
  'zorby_name_tr', 'zorby_name_en']);

// Ham ogenin dil bilgisi: _lang (dosyada belirtilen dil, yoksa ''), _alt (diger dildeki metin)
function langMeta(ext) {
  const z = (k) => (ext[k] ? ext[k].value : '');
  const lang = LANGS.includes(z('zorby_lang')) ? z('zorby_lang') : '';
  if (!lang) return { _lang: '', _alt: null };
  const o = otherLang(lang);
  return { _lang: lang, _alt: { title: z(`zorby_title_${o}`).slice(0, LIMITS.title), description: z(`zorby_description_${o}`).slice(0, LIMITS.description) } };
}

function polygonStyleFromKml(style) {
  const lineC = style.lineColor; const polyC = style.polyColor;
  return {
    color: polyC ? polyC.color : (lineC ? lineC.color : undefined),
    border: lineC ? lineC.color : undefined,
    opacity: lineC ? lineC.opacity : undefined,
    weight: style.outline === false ? 0 : (Number.isFinite(style.lineWidth) ? Math.min(20, style.lineWidth) : undefined),
    fillOpacity: style.fill === false ? 0 : (polyC ? polyC.opacity : undefined),
  };
}

// Tek Placemark -> ham oge listesi (MultiGeometry birden fazla oge verebilir)
export function placemarkToItems(pm, ctx) {
  const { styles, maps, stats } = ctx;
  const rawTitle = childText(pm, 'name');
  const rawDesc = textOf(child(pm, 'description'));
  const ext = readExtended(pm);
  let description = htmlToText(rawDesc);
  let imageUrl = firstImageUrl(rawDesc);
  const extraLines = [];
  for (const [name, { value, label: lab }] of Object.entries(ext)) {
    if (ZORBY_FIELDS.has(name)) continue;
    if (name === 'gx_media_links') {
      const url = value.split(/\s+/).find((u) => /^https?:\/\//i.test(u));
      if (url && !imageUrl) imageUrl = url;
      continue;
    }
    if (value) extraLines.push(`${lab}: ${htmlToText(value)}`);
  }
  if (extraLines.length) description = description ? `${description}\n\n${extraLines.join('\n')}` : extraLines.join('\n');

  const st = extractStatus(cleanTitle(rawTitle), description);
  const z = (k) => (ext[k] ? ext[k].value : '');
  const status = STATUSES.some((s) => s.key === z('zorby_status')) ? z('zorby_status') : st.status;
  const title = st.title.slice(0, LIMITS.title);
  description = st.description.slice(0, LIMITS.description);
  if (imageUrl.length > LIMITS.url) imageUrl = '';

  const styleUrl = childText(pm, 'styleUrl');
  let style = resolveStyleUrl(styleUrl, styles, maps);
  const inline = child(pm, 'Style');
  if (inline) style = { ...style, ...readStyle(inline) };
  const zStyle = jsonOr(z('zorby_style'), null);
  const zType = z('zorby_type');

  const base = { title, description, imageUrl, status, ...langMeta(ext) };
  const geo = geometriesOf(pm);
  const items = [];

  for (const pt of geo.points) {
    if (zType === 'label') {
      items.push({ ...base, type: 'label', geometry: { type: 'Point', coordinates: pt }, style: zStyle || { color: style.labelColor ? style.labelColor.color : undefined } });
      continue;
    }
    let icon = jsonOr(z('zorby_icon'), null);
    if (icon && typeof icon === 'object') {
      stats.icons.zorby = (stats.icons.zorby || 0) + 1;
    } else {
      const r = myMapsIconFromStyle(styleUrl, style);
      icon = r.icon;
      stats.icons[r.kind] = (stats.icons[r.kind] || 0) + 1;
      // 'fallback' = dosyada ikon tanimi yok (stats.icons.fallback sayar); yalniz taninmayan kodlar listelenir.
      if (r.kind === 'unknown') {
        const code = r.icon.key.replace(/^mmo?:/, '');
        stats.unknownIcons[code] = (stats.unknownIcons[code] || 0) + 1;
      }
    }
    items.push({ ...base, type: 'marker', geometry: { type: 'Point', coordinates: pt }, icon, style: zStyle || {} });
  }

  if (geo.lines.length) {
    const lineStyle = zStyle || {
      color: style.lineColor ? style.lineColor.color : undefined,
      opacity: style.lineColor ? style.lineColor.opacity : undefined,
      weight: Number.isFinite(style.lineWidth) ? Math.min(20, style.lineWidth) : undefined,
    };
    if (zType === 'arrow' && geo.lines.length === 1) {
      items.push({ ...base, type: 'arrow', geometry: { type: 'LineString', coordinates: geo.lines[0] }, style: lineStyle, arrowHead: z('zorby_arrowHead') === 'both' ? 'both' : 'end' });
    } else {
      const geometry = geo.lines.length === 1 ? { type: 'LineString', coordinates: geo.lines[0] } : { type: 'MultiLineString', coordinates: geo.lines };
      items.push({ ...base, type: 'line', geometry, style: lineStyle });
    }
  }

  if (geo.polys.length) {
    const center = jsonOr(z('zorby_center'), null);
    const radius = Number(z('zorby_radiusKm'));
    if (zType === 'circle' && Array.isArray(center) && center.length === 2 && Number.isFinite(radius) && radius > 0) {
      items.push({ ...base, type: 'circle', geometry: { type: 'Point', coordinates: center }, radiusKm: radius, style: zStyle || {} });
    } else {
      const geometry = geo.polys.length === 1 ? { type: 'Polygon', coordinates: geo.polys[0] } : { type: 'MultiPolygon', coordinates: geo.polys };
      const kind = ['region', 'state', 'zone'].includes(z('zorby_kind')) ? z('zorby_kind') : 'region';
      items.push({ ...base, type: 'polygon', geometry, style: zStyle || polygonStyleFromKml(style), kind });
    }
  }

  if (!items.length) stats.skipped++;
  return items.map((it) => ({ ...it, geometry: readGeometry(it.geometry), style: dropUndefined(it.style) }));
}

function dropUndefined(o) {
  const out = {};
  for (const [k, v] of Object.entries(o || {})) if (v !== undefined && v !== null && v !== '') out[k] = v;
  return out;
}

function newStats(placemarks = 0) {
  return { placemarks, skipped: 0, unknownIcons: {}, icons: {} };
}

// KML metni -> { name, layers: [{ name, items, _lang, _alt }], stats }. Tek alana yerlestirme toSingleField ile.
export function parseKML(text, opts = {}) {
  const DP = opts.DOMParser || (typeof window !== 'undefined' ? window.DOMParser : undefined);
  if (!DP) throw new Error(t('Bu ortamda XML ayrıştırıcı yok', 'No XML parser is available in this environment'));
  const src = String(text || '').replace(/^﻿/, '');
  const doc = new DP().parseFromString(src, 'application/xml');
  const root = doc && doc.documentElement;
  if (!root || lname(root) === 'parsererror' || (doc.getElementsByTagName && doc.getElementsByTagName('parsererror').length)) {
    throw new Error(t('KML dosyası okunamadı: geçerli bir XML değil', 'The KML file could not be read: it is not valid XML'));
  }
  if (lname(root) !== 'kml' && !descendants(root, 'Placemark').length) {
    throw new Error(t('Bu dosya KML biçiminde değil', 'This file is not in KML format'));
  }
  const { styles, maps } = collectStyles(root);
  const docEl = lname(root) === 'Document' ? root : (child(root, 'Document') || child(root, 'Folder') || root);
  const name = cleanTitle(childText(docEl, 'name')) || t('İçe Aktarılan Harita', 'Imported Map');
  const stats = newStats();
  const layerMap = new Map();
  const ctx = { styles, maps, stats };

  function addTo(path, meta, items) {
    const key = path.length ? path.join(' / ') : name;
    if (!layerMap.has(key)) layerMap.set(key, { name: key.slice(0, LIMITS.name), items: [], ...meta });
    layerMap.get(key).items.push(...items);
  }
  function visit(node, path, meta) {
    for (const c of elementChildren(node)) {
      const n = lname(c);
      if (n === 'Placemark') {
        stats.placemarks++;
        addTo(path, meta, placemarkToItems(c, ctx));
      } else if (n === 'Folder') {
        const fname = cleanTitle(childText(c, 'name')) || t('Klasör', 'Folder');
        const ext = readExtended(c);
        const fl = ext.zorby_lang && LANGS.includes(ext.zorby_lang.value) ? ext.zorby_lang.value : '';
        const alt = fl && ext[`zorby_name_${otherLang(fl)}`] ? ext[`zorby_name_${otherLang(fl)}`].value : '';
        visit(c, [...path, fname], { _lang: fl, _alt: fl ? { name: alt.slice(0, LIMITS.name) } : null });
      } else if (n === 'Document') {
        visit(c, path, meta);
      }
    }
  }
  visit(docEl, [], { _lang: '', _alt: null });
  const layers = [...layerMap.values()].filter((l) => l.items.length);
  return { name, layers, stats };
}

// ---------------------------------------------------------------- tek alan (SPEC-v3 madde 2)

// Kullanici metni tek alandir: dosyadaki metin title/description/name'e gider, *En alanlari bos kalir.
// Eski Zorby dosyalari (zorby_lang + diger dildeki metin) icin: ana metin bossa diger dildeki metin kullanilir.
export function toSingleField(parsed) {
  const one = (obj, field) => {
    const text = String(obj[field] || '').trim();
    const alt = obj._alt ? String(obj._alt[field] || '').trim() : '';
    return { [field]: text || alt, [`${field}En`]: '' };
  };
  return {
    ...parsed,
    layers: (parsed.layers || []).map((l) => {
      const { _lang, _alt, ...rest } = l;
      return {
        ...rest,
        ...one(l, 'name'),
        items: l.items.map((it) => {
          const { _lang: il, _alt: ia, ...ri } = it;
          return { ...ri, ...one(it, 'title'), ...one(it, 'description') };
        }),
      };
    }),
  };
}

// ---------------------------------------------------------------- GeoJSON ayristirma

function featureStyle(p, type) {
  if (p.style && typeof p.style === 'object') return dropUndefined(p.style);
  const s = {};
  const isArea = type === 'polygon' || type === 'circle';
  if (typeof p.stroke === 'string') s[isArea ? 'border' : 'color'] = p.stroke;
  if (p['stroke-width'] !== undefined && Number.isFinite(Number(p['stroke-width']))) s.weight = Math.min(20, Number(p['stroke-width']));
  if (p['stroke-opacity'] !== undefined && Number.isFinite(Number(p['stroke-opacity']))) s.opacity = Number(p['stroke-opacity']);
  if (isArea && typeof p.fill === 'string') s.color = p.fill;
  if (p['fill-opacity'] !== undefined && Number.isFinite(Number(p['fill-opacity']))) s.fillOpacity = Number(p['fill-opacity']);
  if (isArea && !s.color && s.border) s.color = s.border;
  return s;
}

function firstProp(p, keys) {
  for (const k of keys) if (p[k] !== undefined && p[k] !== null && p[k] !== '') return String(p[k]);
  return '';
}

// Zorby'nin yazdigi iki dilli alanlar (title_tr/title_en) varsa dil meta bilgisine cevir
function geoLangMeta(p) {
  const has = ['title_tr', 'title_en', 'description_tr', 'description_en'].some((k) => typeof p[k] === 'string');
  if (!has) return { _lang: '', _alt: null };
  const lang = LANGS.includes(p.lang) ? p.lang : 'tr';
  const o = otherLang(lang);
  return { _lang: lang, _alt: { title: String(p[`title_${o}`] || '').slice(0, LIMITS.title), description: String(p[`description_${o}`] || '').slice(0, LIMITS.description) } };
}

function validPos(c) {
  return Array.isArray(c) && c.length >= 2 && Number.isFinite(c[0]) && Number.isFinite(c[1]) && c[1] >= -90 && c[1] <= 90;
}
function pos2(c) { return [c[0], c[1]]; }

export function featureToItems(f, stats) {
  const p = (f && f.properties) || {};
  const g = f && f.geometry;
  if (!g || !g.type) { stats.skipped++; return []; }
  const meta = geoLangMeta(p);
  const titleSrc = meta._lang ? String(p[`title_${meta._lang}`] || p.title || '') : firstProp(p, ['title', 'name', 'Name', 'NAME', 'baslik', 'label']);
  const descSrc = meta._lang ? String(p[`description_${meta._lang}`] || p.description || '') : firstProp(p, ['description', 'desc', 'Description', 'aciklama']);
  const st = extractStatus(cleanTitle(titleSrc), htmlToText(descSrc));
  const status = STATUSES.some((s) => s.key === p.status) ? p.status : st.status;
  const base = {
    title: st.title.slice(0, LIMITS.title),
    description: st.description.slice(0, LIMITS.description),
    imageUrl: /^https?:\/\//i.test(p.imageUrl || '') ? String(p.imageUrl).slice(0, LIMITS.url) : '',
    status,
    ...meta,
  };
  const ty = p.type;
  const out = [];
  const pushPoint = (c) => {
    if (!validPos(c)) return;
    const geometry = { type: 'Point', coordinates: pos2(c) };
    if (ty === 'label') out.push({ ...base, type: 'label', geometry, style: featureStyle(p, 'label') });
    else if (ty === 'circle' && Number(p.radiusKm) > 0) out.push({ ...base, type: 'circle', geometry, radiusKm: Number(p.radiusKm), style: featureStyle(p, 'circle') });
    else {
      let icon = p.icon && typeof p.icon === 'object' ? { ...p.icon } : null;
      if (!icon) {
        const mc = typeof p['marker-color'] === 'string' && /^#?[0-9a-fA-F]{6}$/.test(p['marker-color']) ? `#${p['marker-color'].replace('#', '').toLowerCase()}` : DEFAULT_ICON_COLOR;
        icon = { key: 'mm:1899', color: mc, shape: 'circle', echelon: 'none', size: 36, headquarters: false };
      }
      stats.icons.marker = (stats.icons.marker || 0) + 1;
      out.push({ ...base, type: 'marker', geometry, icon, style: featureStyle(p, 'marker') });
    }
  };
  const lineOk = (l) => Array.isArray(l) && l.filter(validPos).length >= 2;
  const ringFix = (r) => (Array.isArray(r) ? closeRing(r.filter(validPos).map(pos2)) : null);
  const polyFix = (rings) => {
    if (!Array.isArray(rings)) return null;
    const outer = ringFix(rings[0]);
    if (!outer) return null;
    return [outer, ...rings.slice(1).map(ringFix).filter(Boolean)];
  };
  const kindOf = () => (['region', 'state', 'zone'].includes(p.kind) ? p.kind : 'region');
  switch (g.type) {
    case 'Point': pushPoint(g.coordinates); break;
    case 'MultiPoint': (g.coordinates || []).forEach(pushPoint); break;
    case 'LineString': {
      if (!lineOk(g.coordinates)) break;
      const coords = g.coordinates.filter(validPos).map(pos2);
      if (ty === 'arrow') out.push({ ...base, type: 'arrow', geometry: { type: 'LineString', coordinates: coords }, arrowHead: p.arrowHead === 'both' ? 'both' : 'end', style: featureStyle(p, 'arrow') });
      else out.push({ ...base, type: 'line', geometry: { type: 'LineString', coordinates: coords }, style: featureStyle(p, 'line') });
      break;
    }
    case 'MultiLineString': {
      const lines = (g.coordinates || []).filter(lineOk).map((l) => l.filter(validPos).map(pos2));
      if (lines.length) out.push({ ...base, type: 'line', geometry: lines.length === 1 ? { type: 'LineString', coordinates: lines[0] } : { type: 'MultiLineString', coordinates: lines }, style: featureStyle(p, 'line') });
      break;
    }
    case 'Polygon': {
      const poly = polyFix(g.coordinates);
      if (poly) out.push({ ...base, type: 'polygon', geometry: { type: 'Polygon', coordinates: poly }, kind: kindOf(), style: featureStyle(p, 'polygon') });
      break;
    }
    case 'MultiPolygon': {
      const polys = (g.coordinates || []).map(polyFix).filter(Boolean);
      if (polys.length) out.push({ ...base, type: 'polygon', geometry: polys.length === 1 ? { type: 'Polygon', coordinates: polys[0] } : { type: 'MultiPolygon', coordinates: polys }, kind: kindOf(), style: featureStyle(p, 'polygon') });
      break;
    }
    case 'GeometryCollection':
      for (const sub of g.geometries || []) out.push(...featureToItems({ type: 'Feature', properties: p, geometry: sub }, newStats()));
      break;
    default: break;
  }
  if (!out.length) stats.skipped++;
  for (const it of out) it.geometry = readGeometry(it.geometry);
  return out;
}

export function parseGeoJSON(obj) {
  let o = obj;
  if (typeof o === 'string') {
    try { o = JSON.parse(o); } catch { throw new Error(t('GeoJSON okunamadı: geçerli bir JSON değil', 'GeoJSON could not be read: it is not valid JSON')); }
  }
  if (!o || typeof o !== 'object') throw new Error(t('GeoJSON okunamadı', 'GeoJSON could not be read'));
  if (o.format === 'zorby-map-project') {
    throw new Error(t('Bu bir Zorby Map proje dosyası. Giriş ekranındaki "Proje dosyasından aç" ile açın.', 'This is a Zorby Map project file. Open it with "Open from project file" on the start screen.'));
  }
  let features;
  if (o.type === 'FeatureCollection') features = Array.isArray(o.features) ? o.features : [];
  else if (o.type === 'Feature') features = [o];
  else if ((o.type && o.coordinates) || o.type === 'GeometryCollection') features = [{ type: 'Feature', properties: {}, geometry: o }];
  else throw new Error(t('Tanınmayan GeoJSON biçimi', 'Unrecognized GeoJSON format'));
  const name = cleanTitle(o.name || (o.properties && o.properties.name) || '') || 'GeoJSON';
  const stats = newStats(features.length);
  const layerMap = new Map();
  for (const f of features) {
    const p = (f && f.properties) || {};
    const lname2 = cleanTitle(p.layer || p.folder || p.Folder || '') || name;
    const items = featureToItems(f, stats);
    if (!items.length) continue;
    if (!layerMap.has(lname2)) {
      const lmeta = typeof p.layer_en === 'string' || typeof p.layer_tr === 'string'
        ? { _lang: LANGS.includes(p.lang) ? p.lang : 'tr', _alt: { name: String(p[`layer_${otherLang(LANGS.includes(p.lang) ? p.lang : 'tr')}`] || '').slice(0, LIMITS.name) } }
        : { _lang: '', _alt: null };
      layerMap.set(lname2, { name: lname2.slice(0, LIMITS.name), items: [], ...lmeta });
    }
    layerMap.get(lname2).items.push(...items);
  }
  return { name, layers: [...layerMap.values()], stats };
}

// ---------------------------------------------------------------- disa aktarma

function xmlEscape(s) {
  return String(s ?? '').replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]))
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
}

function fmtCoord(c) {
  return `${Math.round(c[0] * 1e6) / 1e6},${Math.round(c[1] * 1e6) / 1e6},0`;
}
function coordsText(list, opts) {
  return writePath(list, opts).map(fmtCoord).join(' ');
}
function polygonKml(rings, opts = {}) {
  const [outer, ...inner] = rings;
  return `<Polygon><tessellate>1</tessellate><outerBoundaryIs><LinearRing><coordinates>${coordsText(outer, opts)}</coordinates></LinearRing></outerBoundaryIs>`
    + inner.map((r) => `<innerBoundaryIs><LinearRing><coordinates>${coordsText(r)}</coordinates></LinearRing></innerBoundaryIs>`).join('')
    + '</Polygon>';
}
function lineKml(coords) {
  return `<LineString><tessellate>1</tessellate><coordinates>${coordsText(coords)}</coordinates></LineString>`;
}

function hex6(c, fallback) {
  const s = String(c || '');
  if (/^#[0-9a-fA-F]{6}/.test(s)) return s.slice(1, 7).toUpperCase();
  if (/^#[0-9a-fA-F]{3}$/.test(s)) return s.slice(1).split('').map((x) => x + x).join('').toUpperCase();
  return fallback;
}

const STATUS_TITLE_TAG = { destroyed: '[DESTROYED]', disorganized: '[Disorganized]' };

// Ogenin stili, paletten cozulmus renklerle. Palet baglantisi (paletteId) ayrica korunur.
function resolvedStyle(style, palette) {
  const s = style || {};
  const r = resolveColors(s, palette);
  return { ...s, color: r.color, color2: r.color2, pattern: r.pattern, fg: s.fg || '', border: s.border || '', _border: r.border };
}

// My Maps stil tanimi (Style + StyleMap) ve kimligi
export function markerStyleDef(icon, palette = []) {
  const spec = normalizeIcon(icon || {});
  const ref = myMapsRef(spec.key);
  const color = hex6(resolveColors(spec, palette).color, '0288D1');
  const scale = Math.round((Math.min(96, Math.max(16, spec.size || 36)) / 36) * 10) / 10;
  const sfx = scale !== 1 ? `-s${String(scale).replace('.', '_')}` : '';
  let id; let iconXml;
  if (ref.kind === 'mmo') {
    id = `icon-${ref.id}${sfx}`;
    iconXml = `<IconStyle><scale>${scale}</scale><Icon><href>https://www.gstatic.com/mapspro/images/stock/${xmlEscape(`${ref.id}-${ref.name}`)}.png</href></Icon></IconStyle>`;
  } else {
    id = `icon-${ref.id}-${color}${sfx}`;
    iconXml = `<IconStyle><color>${toKmlColor(`#${color}`, 1)}</color><scale>${scale}</scale>`
      + '<Icon><href>https://www.gstatic.com/mapspro/images/stock/503-wht-blank_maps.png</href></Icon></IconStyle>';
  }
  const xml = `<Style id="${id}-normal">${iconXml}<LabelStyle><scale>0</scale></LabelStyle></Style>`
    + `<Style id="${id}-highlight">${iconXml}<LabelStyle><scale>1</scale></LabelStyle></Style>`
    + `<StyleMap id="${id}"><Pair><key>normal</key><styleUrl>#${id}-normal</styleUrl></Pair><Pair><key>highlight</key><styleUrl>#${id}-highlight</styleUrl></Pair></StyleMap>`;
  return { id, xml };
}

function itemStyleDef(it, palette) {
  if (it.type === 'marker') return markerStyleDef(it.icon, palette);
  const s = resolvedStyle(it.style, palette);
  if (it.type === 'label') {
    const color = hex6(s.color, 'F8FAFC');
    const id = `label-${color}`;
    return { id, xml: `<Style id="${id}"><IconStyle><scale>0</scale></IconStyle><LabelStyle><color>${toKmlColor(`#${color}`, 1)}</color><scale>1.1</scale></LabelStyle></Style>` };
  }
  const opacity = Number.isFinite(s.opacity) ? s.opacity : 1;
  const weight = Number.isFinite(s.weight) ? s.weight : 2;
  if (it.type === 'line' || it.type === 'arrow') {
    const color = hex6(s.color, 'F59E0B');
    const id = `line-${color}-${Math.round(weight * 100)}-${Math.round(opacity * 100)}`;
    return { id, xml: `<Style id="${id}"><LineStyle><color>${toKmlColor(`#${color}`, opacity)}</color><width>${weight}</width></LineStyle></Style>` };
  }
  const fill = hex6(s.color, 'DC2626');
  const line = hex6(s.border || s._border || darken(s.color, 0.45), fill);
  const fillOpacity = Number.isFinite(s.fillOpacity) ? s.fillOpacity : 0.3;
  const id = `poly-${line}-${Math.round(weight * 100)}-${Math.round(opacity * 100)}-${fill}-${Math.round(fillOpacity * 100)}`;
  return {
    id,
    xml: `<Style id="${id}"><LineStyle><color>${toKmlColor(`#${line}`, opacity)}</color><width>${weight}</width></LineStyle>`
      + `<PolyStyle><color>${toKmlColor(`#${fill}`, fillOpacity)}</color><fill>${fillOpacity > 0 ? 1 : 0}</fill><outline>${weight > 0 ? 1 : 0}</outline></PolyStyle></Style>`,
  };
}

function extData(pairs) {
  const rows = Object.entries(pairs).filter(([, v]) => v !== undefined && v !== null && v !== '');
  if (!rows.length) return '';
  return `<ExtendedData>${rows.map(([k, v]) => `<Data name="${xmlEscape(k)}"><value>${xmlEscape(typeof v === 'string' ? v : JSON.stringify(v))}</value></Data>`).join('')}</ExtendedData>`;
}

function itemGeometryKml(it) {
  const g = it.geometry || {};
  if (it.type === 'circle') return polygonKml([circleRing(homeGeometry(g).coordinates, it.radiusKm || 100)], { round: true });
  switch (g.type) {
    case 'Point': return `<Point><coordinates>${coordsText([g.coordinates])}</coordinates></Point>`;
    case 'LineString': return lineKml(g.coordinates);
    case 'MultiLineString': return `<MultiGeometry>${g.coordinates.map((l) => lineKml(l)).join('')}</MultiGeometry>`;
    case 'Polygon': return polygonKml(g.coordinates);
    case 'MultiPolygon': return `<MultiGeometry>${g.coordinates.map((p) => polygonKml(p)).join('')}</MultiGeometry>`;
    default: return '';
  }
}

function itemTitleOut(it) {
  const tag = STATUS_TITLE_TAG[it.status];
  const ti = pick(it, 'title');
  return tag ? `${ti} ${tag}`.trim() : ti;
}

function layerOf(view, id) {
  return view.layersById ? view.layersById.get(id) : (view.layers || []).find((x) => x.id === id);
}

// Katmani olmayan ulke degisiklikleri (layerId: '') sol paneldeki gibi "Ulkeler" klasorune yazilir.
const COUNTRIES_GROUP = 'zorby:countries';

function layerName(view, id) {
  if (id === COUNTRIES_GROUP) return t('Ülkeler', 'Countries');
  const l = layerOf(view, id);
  return l ? (pick(l, 'name') || t('(adsız katman)', '(untitled layer)')) : t('Katmansız öğeler', 'Items without a layer');
}

function groupByLayer(view) {
  const order = [...(view.layers || [])].sort((a, b) => (a.order || 0) - (b.order || 0));
  const groups = new Map(order.map((l) => [l.id, []]));
  for (const it of view.items || []) {
    if (!groups.has(it.layerId)) groups.set(it.layerId, []);
    groups.get(it.layerId).push({ kind: 'item', it });
  }
  for (const [code, ov] of Object.entries(view.countries || {})) {
    const key = ov.layerId && layerOf(view, ov.layerId) ? ov.layerId : COUNTRIES_GROUP;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ kind: 'country', code, ov });
  }
  return groups;
}

// Gorunen durum -> KML (Google My Maps'e geri yuklenebilir). Klasor = katman.
// opts.countryGeometry(code): geometrisi degismemis ulke degisikliklerini de cizmek icin (istege bagli).
export function toKML(view, opts = {}) {
  const palette = view.palette || [];
  const styles = new Map();
  const folders = [];
  const docName = pick(view.session, 'name') || 'Zorby Map';
  for (const [layerId, entries] of groupByLayer(view)) {
    if (!entries.length) continue;
    const pms = [];
    for (const e of entries) {
      if (e.kind === 'country') {
        const ov = e.ov;
        if (ov.hidden) continue;
        const geom = ov.geometry || (opts.countryGeometry ? opts.countryGeometry(e.code) : null);
        if (!geom || !geom.coordinates) continue;
        const pseudo = { type: 'polygon', style: ov.style, geometry: geom };
        const sd = itemStyleDef(pseudo, palette);
        styles.set(sd.id, sd.xml);
        const nm = pick(ov, 'name');
        const ds = pick(ov, 'description');
        pms.push(`<Placemark><name>${xmlEscape(nm || e.code)}</name>`
          + (ds ? `<description>${xmlEscape(ds)}</description>` : '')
          + `<styleUrl>#${sd.id}</styleUrl>${extData({
            zorby_type: 'polygon', zorby_kind: 'state', zorby_country: e.code, zorby_style: ov.style,
          })}`
          + `${itemGeometryKml(pseudo)}</Placemark>`);
        continue;
      }
      const it = e.it;
      const geomXml = itemGeometryKml(it);
      if (!geomXml) continue;
      const sd = itemStyleDef(it, palette);
      styles.set(sd.id, sd.xml);
      let desc = pick(it, 'description');
      if (it.status === 'unverified' && !desc) desc = '???';
      const ext = {
        zorby_type: it.type,
        zorby_status: it.status && it.status !== 'active' ? it.status : '',
        zorby_icon: it.type === 'marker' ? it.icon : '',
        zorby_style: it.type !== 'marker' ? it.style : '',
        zorby_radiusKm: it.type === 'circle' ? String(it.radiusKm) : '',
        zorby_center: it.type === 'circle' ? homeGeometry(it.geometry).coordinates : '',
        zorby_arrowHead: it.type === 'arrow' ? it.arrowHead : '',
        zorby_kind: it.type === 'polygon' ? it.kind : '',
        gx_media_links: it.imageUrl || '',
      };
      pms.push(`<Placemark><name>${xmlEscape(itemTitleOut(it))}</name>`
        + (desc ? `<description>${xmlEscape(desc)}</description>` : '')
        + `<styleUrl>#${sd.id}</styleUrl>${extData(ext)}${geomXml}</Placemark>`);
    }
    if (pms.length) {
      folders.push(`<Folder><name>${xmlEscape(layerName(view, layerId))}</name>\n${pms.join('\n')}\n</Folder>`);
    }
  }
  return '<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2">\n<Document>\n'
    + `<name>${xmlEscape(docName)}</name>\n<description>${xmlEscape(t('Zorby Map dışa aktarımı', 'Zorby Map export'))}</description>\n`
    + `${[...styles.values()].join('\n')}\n${folders.join('\n')}\n</Document>\n</kml>\n`;
}

export function toGeoJSON(view, opts = {}) {
  const palette = view.palette || [];
  const features = [];
  for (const [layerId, entries] of groupByLayer(view)) {
    const layerProps = { layer: layerName(view, layerId) };
    for (const e of entries) {
      if (e.kind === 'country') {
        const ov = e.ov;
        if (ov.hidden) continue;
        const geom = ov.geometry || (opts.countryGeometry ? opts.countryGeometry(e.code) : null);
        if (!geom) continue;
        const s = resolvedStyle(ov.style, palette);
        features.push({
          type: 'Feature',
          geometry: geom,
          properties: {
            title: pick(ov, 'name') || e.code,
            description: pick(ov, 'description'),
            type: 'polygon', kind: 'state', country: e.code, ...layerProps,
            style: ov.style || {}, stroke: s.border || s._border, fill: s.color,
          },
        });
        continue;
      }
      const it = e.it;
      const props = {
        id: it.id,
        title: pick(it, 'title'),
        description: pick(it, 'description'),
        type: it.type,
        ...layerProps,
        status: it.status || 'active',
        style: it.style || {},
      };
      if (it.imageUrl) props.imageUrl = it.imageUrl;
      if (it.type === 'marker') {
        props.icon = it.icon;
        props['marker-color'] = resolveColors(it.icon || {}, palette).color;
        props['marker-symbol-label'] = iconLabel((it.icon || {}).key);
      } else {
        const s = resolvedStyle(it.style, palette);
        if (it.type === 'polygon' || it.type === 'circle') {
          props.stroke = s.border || s._border;
          props.fill = s.color;
          if (Number.isFinite(s.fillOpacity)) props['fill-opacity'] = s.fillOpacity;
        } else {
          props.stroke = s.color;
        }
        if (Number.isFinite(s.weight)) props['stroke-width'] = s.weight;
        if (Number.isFinite(s.opacity)) props['stroke-opacity'] = s.opacity;
      }
      if (it.type === 'circle') props.radiusKm = it.radiusKm;
      if (it.type === 'arrow') props.arrowHead = it.arrowHead;
      if (it.type === 'polygon') props.kind = it.kind;
      features.push({ type: 'Feature', geometry: homeGeometry(it.geometry), properties: props });
    }
  }
  return {
    type: 'FeatureCollection',
    name: pick(view.session, 'name') || 'Zorby Map',
    features,
  };
}

// ---------------------------------------------------------------- ice aktarma diyalogu

const MAX_ITEMS = 5000;
const MAX_BYTES = 20 * 1024 * 1024;

export function boundsOf(items) {
  const b = tightBox(items.map((it) => it.geometry));
  return b && [[b[1], b[0]], [b[3], b[2]]];
}

function typeCounts(items) {
  const c = {};
  for (const it of items) c[it.type] = (c[it.type] || 0) + 1;
  const names = {
    marker: t('ikon', 'icons'), polygon: t('bölge', 'areas'), line: t('çizgi', 'lines'),
    arrow: t('ok', 'arrows'), circle: t('çember', 'circles'), label: t('etiket', 'labels'),
  };
  return Object.entries(c).map(([k, v]) => `${v} ${names[k] || k}`).join(', ');
}

async function readFileText(file) {
  if (file.text) return file.text();
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result || ''));
    fr.onerror = () => reject(new Error(t('Dosya okunamadı', 'The file could not be read')));
    fr.readAsText(file);
  });
}

// Dosya sec (.kml, .geojson, .json) -> onizleme (katmanlar) -> bulk:import
export async function importFileDialog(ctx) {
  const { ui, store, op, map } = ctx;
  if (!store.isAdmin()) { ui.toast(t('İçe aktarma yalnız Kriz Masası içindir', 'Import is for Crisis Staff only'), 'error'); return null; }
  const file = await ui.pickFile('.kml,.geojson,.json,application/vnd.google-earth.kml+xml,application/geo+json,application/json');
  if (!file) return null;
  if (/\.kmz$/i.test(file.name)) {
    ui.toast(t('KMZ desteklenmiyor. My Maps\'te "KML\'ye aktar" seçip ".kml" olarak indirin.', 'KMZ is not supported. In My Maps choose "Export to KML" and download it as ".kml".'), 'error', 7000);
    return null;
  }
  if (file.size > MAX_BYTES) { ui.toast(t('Dosya 20 MB sınırını aşıyor', 'The file exceeds the 20 MB limit'), 'error', 6000); return null; }

  let parsed;
  try {
    const text = await readFileText(file);
    const looksXml = /\.kml$/i.test(file.name) || /^\s*</.test(text);
    parsed = looksXml ? parseKML(text) : parseGeoJSON(JSON.parse(text));
  } catch (e) {
    ui.toast(e instanceof SyntaxError ? t('Dosya okunamadı: geçerli bir JSON değil', 'The file could not be read: it is not valid JSON') : ui.errorMessage(e), 'error', 7000);
    return null;
  }

  // Sunucunun kabul etmeyecegi ogeleri simdiden ayikla
  let invalid = 0;
  for (const l of parsed.layers) {
    l.items = l.items.filter((it) => {
      try { normalizeItem({ ...it, layerId: 'l_tmp' }); return true; } catch { invalid++; return false; }
    });
  }
  parsed.layers = parsed.layers.filter((l) => l.items.length);
  if (!parsed.layers.length) { ui.toast(t('Dosyada içe aktarılabilir öğe bulunamadı', 'No importable items were found in the file'), 'error', 6000); return null; }

  const { el } = ui;
  const view = store.view();
  const existing = view.layers;
  const paletteIds = new Set((view.palette || []).map((p) => p.id));
  const rows = parsed.layers.map((l) => ({ src: l, include: true, name: l.name, target: '__new', mode: 'admin' }));

  const total = () => rows.filter((r) => r.include).reduce((n, r) => n + r.src.items.length, 0);
  const totalOut = el('b', {}, '');
  const warnBox = el('div.zm-warn.danger', { hidden: true });
  const fit = el('input', { type: 'checkbox', checked: true });

  const table = el('div.zm-import-table', {},
    el('div.zm-import-row.head', {}, el('span'), el('span', {}, t('Katman', 'Layer')), el('span', {}, t('Öğe sayısı', 'Items')),
      el('span', {}, t('Hedef', 'Target')), el('span', {}, t('Görünürlük', 'Visibility'))));

  function modeOptions(target) {
    const list = target === '__new'
      ? [['admin', t('Sadece Kriz Masası', 'Crisis Staff only')], ['public', t('Herkese Açık', 'Public')]]
      : [['inherit', t('Katman gibi', 'Same as layer')], ['admin', t('Sadece Kriz Masası', 'Crisis Staff only')], ['public', t('Herkese Açık', 'Public')]];
    return list.map(([v, txt]) => el('option', { value: v }, txt));
  }

  for (const r of rows) {
    const inc = el('input', { type: 'checkbox', checked: true, 'aria-label': t('Bu katmanı içe aktar', 'Import this layer') });
    const nameIn = el('input.input', { type: 'text', value: r.name, maxlength: String(LIMITS.name), 'aria-label': t('Katman adı', 'Layer name') });
    const targetSel = el('select.input', { 'aria-label': t('Hedef katman', 'Target layer') },
      el('option', { value: '__new' }, t('Yeni katman', 'New layer')),
      ...existing.map((l) => el('option', { value: l.id }, t('Mevcut: {ad}', 'Existing: {ad}', { ad: pick(l, 'name') }))));
    const modeSel = el('select.input', { 'aria-label': t('Görünürlük', 'Visibility') }, ...modeOptions('__new'));
    const icons = el('div.zm-import-icons');
    const keys = [...new Set(r.src.items.filter((i) => i.type === 'marker').map((i) => JSON.stringify([i.icon.key, i.icon.color || ''])))].slice(0, 16);
    for (const k of keys) {
      const [key, color] = JSON.parse(k);
      icons.append(el('span', { title: iconLabel(key), html: iconHTML({ key, color }, { size: 20 }) }));
    }
    const row = el('div.zm-import-row', {},
      inc,
      el('div.zm-import-name', {}, nameIn, el('span.zm-note', {}, typeCounts(r.src.items)), icons),
      el('span.zm-import-count', {}, String(r.src.items.length)),
      targetSel,
      modeSel);
    inc.addEventListener('change', () => { r.include = inc.checked; row.classList.toggle('off', !inc.checked); update(); });
    nameIn.addEventListener('input', () => { r.name = nameIn.value; });
    targetSel.addEventListener('change', () => {
      r.target = targetSel.value;
      nameIn.disabled = r.target !== '__new';
      ui.clear(modeSel).append(...modeOptions(r.target));
      // Yeni katman: guvenli varsayilan yalniz Kriz Masasi. Mevcut katman: o katmanin gorunurlugunu alir (SPEC-v3 7).
      r.mode = r.target === '__new' ? 'admin' : 'inherit';
      modeSel.value = r.mode;
    });
    modeSel.addEventListener('change', () => { r.mode = modeSel.value; });
    table.append(row);
  }

  function update() {
    const n = total();
    totalOut.textContent = String(n);
    if (n > MAX_ITEMS) {
      warnBox.hidden = false;
      warnBox.textContent = t(
        'Seçili öğe sayısı {n}. Tek seferde en fazla {max} öğe aktarılabilir; bazı katmanların işaretini kaldırın ve kalanları ikinci bir aktarımla ekleyin.',
        '{n} items are selected. At most {max} items can be imported at once; untick some layers and add the rest in a second import.',
        { n, max: MAX_ITEMS },
      );
    } else warnBox.hidden = true;
  }

  const ist = parsed.stats.icons || {};
  const unknownCodes = Object.entries(parsed.stats.unknownIcons || {});
  const iconSummary = [
    ist.mm ? t('{n} My Maps ikonu (renkleriyle)', '{n} My Maps icons (with their colors)', { n: ist.mm }) : '',
    ist.mmo ? t('{n} eski My Maps ikonu', '{n} classic My Maps icons', { n: ist.mmo }) : '',
    ist.zorby ? t('{n} Zorby ikonu', '{n} Zorby icons', { n: ist.zorby }) : '',
    ist.fallback ? t('{n} işaretçide ikon tanımı yok (My Maps iğnesi çizilir)', '{n} markers have no icon (the My Maps pin is drawn)', { n: ist.fallback }) : '',
  ].filter(Boolean).join(', ');
  const body = el('div.zm-import', {},
    el('div.zm-import-summary', {},
      el('span', {}, t('Dosya: ', 'File: '), el('b', {}, file.name)),
      el('span', {}, t('Harita: ', 'Map: '), el('b', {}, parsed.name)),
      el('span', {}, t('Katman: ', 'Layers: '), el('b', {}, String(parsed.layers.length))),
      el('span', {}, t('Seçili öğe: ', 'Selected items: '), totalOut)),
    iconSummary ? el('div.zm-note', {}, t('İkonlar birebir aktarılacak: {s}.', 'Icons will be imported as they are: {s}.', { s: iconSummary })) : null,
    (invalid || parsed.stats.skipped)
      ? el('div.zm-warn', {}, t('{n} öğe geçersiz ya da desteklenmeyen geometri nedeniyle atlanacak.', '{n} items will be skipped because of invalid or unsupported geometry.', { n: invalid + parsed.stats.skipped }))
      : null,
    unknownCodes.length
      ? el('div.zm-note', {}, t('Katalogda olmayan ikon kodları (renk korunur, görsel yoksa iğne çizilir): {list}.', 'Icon codes missing from the catalog (color is kept, a pin is drawn if no image exists): {list}.', { list: unknownCodes.map(([c, n]) => `${c} (${n})`).join(', ') }))
      : null,
    warnBox,
    table,
    el('div.zm-import-opts', {},
      el('label.zm-check', {}, fit, t('Haritayı içeriğe sığdır', 'Fit the map to the content'))),
    el('p.zm-note', {}, t(
      'Yeni katmanlar varsayılan olarak yalnız Kriz Masasına görünür. Görünürlüğü daha sonra katman menüsünden toplu olarak değiştirebilirsiniz.',
      'New layers are visible to Crisis Staff only by default. You can change visibility in bulk later from the layer menu.',
    )));
  update();

  const result = await ui.modal({
    title: t('KML / GeoJSON içe aktar', 'Import KML / GeoJSON'),
    body,
    wide: true,
    actions: [
      { label: t('Vazgeç', 'Cancel'), value: null },
      {
        label: t('İçe aktar', 'Import'),
        kind: 'primary',
        onClick: async (mctx) => {
          const chosen = rows.filter((r) => r.include);
          const n = total();
          if (!chosen.length || !n) { ui.toast(t('En az bir katman seçin', 'Select at least one layer'), 'error'); return false; }
          if (n > MAX_ITEMS) { ui.toast(t('En fazla {max} öğe aktarılabilir', 'At most {max} items can be imported', { max: MAX_ITEMS }), 'error'); return false; }
          const localized = toSingleField({ ...parsed, layers: chosen.map((r) => ({ ...r.src, name: (r.name || r.src.name).trim() })) });
          let maxOrder = existing.reduce((m, l) => Math.max(m, Number.isFinite(l.order) ? l.order : 0), -1);
          const layers = [];
          const items = [];
          chosen.forEach((r, idx) => {
            const loc = localized.layers[idx];
            let layerId = r.target;
            const itemVis = r.target === '__new' ? { mode: 'inherit' } : { mode: r.mode };
            if (r.target === '__new') {
              maxOrder += 1;
              const fallbackName = t('İçe Aktarılan', 'Imported');
              const layer = normalizeLayer({
                id: newId('l'),
                name: loc.name || fallbackName,
                nameEn: '',
                order: maxOrder,
                visibility: { mode: r.mode },
              }, maxOrder);
              layers.push(layer);
              layerId = layer.id;
            }
            for (const it of loc.items) {
              const out = { ...it, layerId, visibility: itemVis };
              if (out.icon && out.icon.paletteId && !paletteIds.has(out.icon.paletteId)) out.icon = { ...out.icon, paletteId: '' };
              if (out.style && out.style.paletteId && !paletteIds.has(out.style.paletteId)) out.style = { ...out.style, paletteId: '' };
              items.push(out);
            }
          });
          const payload = { layers, items };
          // Bayt olarak olculur (ogle sunucu notu): Turkce harfler UTF-8'de iki bayt; karakter sayisi 20 MiB'i
          // gecmeyen icerik pakette 25 MB'lik soket tavanini asip baglantiyi sessizce koparabiliyordu
          if (new TextEncoder().encode(JSON.stringify(payload)).length > MAX_BYTES) {
            ui.toast(t('İçerik 20 MB sınırını aşıyor; katmanları ayrı ayrı aktarın', 'The content exceeds the 20 MB limit; import the layers separately'), 'error', 6000);
            return false;
          }
          const btn = mctx.box.querySelector('.btn.primary');
          if (btn) { btn.disabled = true; btn.textContent = t('Aktarılıyor...', 'Importing...'); }
          try {
            const res = await op('bulk:import', payload);
            return { res, items };
          } catch (e) {
            ui.toast(ui.errorMessage(e), 'error', 6000);
            if (btn) { btn.disabled = false; btn.textContent = t('İçe aktar', 'Import'); }
            return false;
          }
        },
      },
    ],
  });
  if (!result) return null;
  const { res, items } = result;
  const nItems = res && Number.isFinite(res.items) ? res.items : items.length;
  const nLayers = res && Number.isFinite(res.layers) ? res.layers : 0;
  ui.toast(nLayers
    ? t('{n} öğe, {k} yeni katman içe aktarıldı', '{n} items and {k} new layers imported', { n: nItems, k: nLayers })
    : (nItems === 1 ? t('1 öğe içe aktarıldı', '1 item imported') : t('{n} öğe içe aktarıldı', '{n} items imported', { n: nItems })), 'ok');
  if (fit.checked && map && typeof map.fitBounds === 'function') {
    const b = boundsOf(items);
    if (b) {
      try { map.fitBounds(b, { padding: [40, 40], maxZoom: 12 }); } catch { /* harita hazir degil */ }
    }
  }
  return res;
}
// Disa aktarma (dosya adi ve indirme) main.js hesap menusundedir; bu modul yalniz toKML / toGeoJSON uretir.
