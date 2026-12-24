// Zorby Map: kurgusal Model BM kriz haritasi. Haritadaki ulke ve il adlari: yerlesim, olcum, cakisma ve etiket CSS'i
// (v19: public/js/countries.js'ten tasindi). Zararsiz arayuz kodu.
import { t, pick, getLang, upperLabel } from '/shared/i18n.js';
import { isProvinceCode } from '/shared/admin1.js';
import { provinceLabelFont, labelPriority } from './admin1.js';
import {
  NEUTRAL_OVERRIDE_STYLE, map, store, group, features, polys, loaded, featureOf, getOriginalName,
  resolvedOverrideColors, refreshBaseStyle, watchBaseStyle,
} from './countries-core.js';
import { polygonsOf } from './countries-geo.js';
import { viewShift } from './world-seam.js';
import { labelScale } from './map-calm.js';
import { selectedCountryCode, activeOverride } from './countries-draft.js';

// ---------------------------------------------------------------- ulke adlari (SPEC-v4 4.2)
//
// Altlik etiketsiz ve sinirsiz oldugu icin her ulkenin adini uygulama cizer. Ad: degisiklik varsa pick(ov,'name'),
// yoksa Natural Earth adi (etkin dil). Gizlenen (ilhak edilen/birlestirilen) ulke cizilmez. Yer: en buyuk parcanin
// erisilemezlik kutbu (polylabel benzeri izgara aramasi, Web Mercator duzleminde: gorsel merkez). Etiketler kendi
// pane'inde (zCountryLabels, 590: ikonlarin 600 altinda); yalniz ekranda olan ve zoom'a sigan adlar DOM'a basilir,
// buyukten kucuge, birbirini ezmeden. Ad degisince eski ad sonerek yenisi belirir; geometri degisince (birlesme,
// toprak aktarma, bolme) etiket yeni yerine gecer. Ikon ya da oge etiketiyle cakisan ulke adi soner (render.js).

export const CL_PANE = 'zCountryLabels';
const CL_PANE_Z = 590;
const CL_MAX = 140; // ayni anda en fazla etiket
const CL_FADE_MS = 300;
const CL_GAP = 4; // ulke etiketleri arasi bosluk (px, her yanda)
const CL_TRACK = 0.17; // harf araligi (em); CSS'teki letter-spacing ile ayni
const CL_CSS_ID = 'zm-country-label-css';
const MERC_MAX_LAT = 85.0511;
const clInfo = new WeakMap(); // geometri -> { lng, lat, r, a } | { none: true }
export const clShown = new Map(); // code -> { marker, root, text, name, font, info, tint }
let clGroup = null;
let clRaf = 0;
let clStats = { ms: 0, count: 0, cands: 0 };

function mercY(lat) {
  const f = (Math.max(-MERC_MAX_LAT, Math.min(MERC_MAX_LAT, lat)) * Math.PI) / 180;
  return (Math.log(Math.tan(Math.PI / 4 + f / 2)) * 180) / Math.PI;
}
function unmercY(y) {
  return ((2 * Math.atan(Math.exp((y * Math.PI) / 180)) - Math.PI / 2) * 180) / Math.PI;
}

// Etiket yeri icin halkayi seyreltir (en fazla ~600 nokta): yer hesabi tam dogruluk istemez
function thinRing(ring) {
  const step = Math.ceil(ring.length / 600);
  if (step <= 1) return ring;
  const out = [];
  for (let i = 0; i < ring.length; i += step) out.push(ring[i]);
  out.push(ring[ring.length - 1]);
  return out;
}

function ringArea(r) {
  let a = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] - r[i][0]) * (r[j][1] + r[i][1]);
  return a / 2;
}

function segDistSq(px, py, a, b) {
  let x = a[0]; let y = a[1];
  let dx = b[0] - x; let dy = b[1] - y;
  if (dx !== 0 || dy !== 0) {
    const u = ((px - x) * dx + (py - y) * dy) / (dx * dx + dy * dy);
    if (u > 1) { x = b[0]; y = b[1]; } else if (u > 0) { x += dx * u; y += dy * u; }
  }
  dx = px - x; dy = py - y;
  return dx * dx + dy * dy;
}

// Noktanin poligon kenarina isaretli uzakligi (icerde arti)
function ringsDist(x, y, rings) {
  let inside = false;
  let min = Infinity;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[i]; const b = ring[j];
      if ((a[1] > y) !== (b[1] > y) && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
      const d = segDistSq(x, y, a, b);
      if (d < min) min = d;
    }
  }
  return (inside ? 1 : -1) * Math.sqrt(min);
}

// Erisilemezlik kutbu (polylabel algoritmasi: en buyuk ic cemberin merkezi, oncelik kuyrukla izgara bolme).
// Turf 7'de polylabel yok; bu kucuk surum ayni isi gorur. Doner: { x, y, d } (d = ic cember yaricapi).
export function poleOfInaccessibility(rings, precisionRatio = 1 / 250) {
  const outer = rings[0];
  let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
  for (const p of outer) {
    if (p[0] < minX) minX = p[0];
    if (p[1] < minY) minY = p[1];
    if (p[0] > maxX) maxX = p[0];
    if (p[1] > maxY) maxY = p[1];
  }
  const w = maxX - minX; const h = maxY - minY;
  const size = Math.min(w, h);
  if (!(size > 0)) return { x: minX, y: minY, d: 0 };
  const precision = Math.max(w, h) * precisionRatio;
  const heap = [];
  const push = (c) => {
    heap.push(c);
    let i = heap.length - 1;
    while (i > 0) {
      const pi = (i - 1) >> 1;
      if (heap[pi].max >= c.max) break;
      heap[i] = heap[pi]; i = pi;
    }
    heap[i] = c;
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop();
    if (heap.length) {
      let i = 0;
      for (;;) {
        const l = 2 * i + 1; const r = l + 1;
        let m = i;
        let mv = last.max;
        if (l < heap.length && heap[l].max > mv) { m = l; mv = heap[l].max; }
        if (r < heap.length && heap[r].max > mv) m = r;
        if (m === i) break;
        heap[i] = heap[m]; i = m;
      }
      heap[i] = last;
    }
    return top;
  };
  const cell = (x, y, hh) => {
    const d = ringsDist(x, y, rings);
    return { x, y, h: hh, d, max: d + hh * Math.SQRT2 };
  };
  // baslangic adayi: alan agirlik merkezi (icerdeyse cogu zaman iyi bir tahmin)
  let cx = 0; let cy = 0; let ca = 0;
  for (let i = 0, j = outer.length - 1; i < outer.length; j = i++) {
    const a = outer[i]; const b = outer[j];
    const f = a[0] * b[1] - b[0] * a[1];
    cx += (a[0] + b[0]) * f; cy += (a[1] + b[1]) * f; ca += f * 3;
  }
  let best = ca ? cell(cx / ca, cy / ca, 0) : cell(minX + w / 2, minY + h / 2, 0);
  const mid = cell(minX + w / 2, minY + h / 2, 0);
  if (mid.d > best.d) best = mid;
  const half = size / 2;
  for (let x = minX; x < maxX; x += size) for (let y = minY; y < maxY; y += size) push(cell(x + half, y + half, half));
  let probes = 0;
  while (heap.length && probes < 4000) {
    const c = pop();
    if (c.d > best.d) best = c;
    if (c.max - best.d <= precision) break; // kuyruk max'a gore sirali: daha iyisi kalmadi
    const q = c.h / 2;
    push(cell(c.x - q, c.y - q, q)); push(cell(c.x + q, c.y - q, q));
    push(cell(c.x - q, c.y + q, q)); push(cell(c.x + q, c.y + q, q));
    probes += 4;
  }
  return best;
}

// Geometrinin etiket bilgisi (onbellekli): ana parca = Mercator'da gorsel olarak en buyuk parca.
// lng/lat: etiket noktasi, r: ic cember yaricapi, a: ana parca alani (ikisi de Mercator derece biriminde).
export function countryLabelInfo(geom) {
  if (!geom || typeof geom !== 'object') return null;
  const hit = clInfo.get(geom);
  if (hit) return hit.none ? null : hit;
  let info = null;
  try {
    let best = null; let bestA = 0;
    for (const p of polygonsOf(geom)) {
      if (!Array.isArray(p) || !Array.isArray(p[0]) || p[0].length < 4) continue;
      const proj = p.map((r) => thinRing(r).map((c) => [c[0], mercY(c[1])]));
      let a = Math.abs(ringArea(proj[0]));
      for (let i = 1; i < proj.length; i++) a -= Math.abs(ringArea(proj[i]));
      if (a > bestA) { bestA = a; best = proj; }
    }
    if (best) {
      const c = poleOfInaccessibility(best);
      info = { lng: c.x, lat: unmercY(c.y), r: Math.max(0, c.d), a: bestA };
    }
  } catch (e) {
    console.warn('[countries] etiket yeri hesaplanamadi', e);
  }
  clInfo.set(geom, info || { none: true });
  return info;
}

// Uzun ad iki satira kirilir (ortaya en yakin bosluktan)
// Yazinin piksel genisligi (1 px yazi boyutu icin), canvas ile olculur ve onbellege alinir; harf araligi dahil
const clWidthCache = new Map();
let clMeasureCtx = null;
function labelUnitWidth(line, bold) {
  const key = `${bold ? 'b' : 'n'}|${line}`;
  let w = clWidthCache.get(key);
  if (w !== undefined) return w;
  try {
    if (!clMeasureCtx) clMeasureCtx = document.createElement('canvas').getContext('2d');
    const fam = (getComputedStyle(document.documentElement).getPropertyValue('--zm-font') || '').trim() || 'system-ui, sans-serif';
    clMeasureCtx.font = `${bold ? 600 : 400} 100px ${fam}`;
    w = clMeasureCtx.measureText(line).width / 100;
  } catch {
    w = line.length * 0.66;
  }
  if (!(w > 0)) w = line.length * 0.66;
  w += line.length * CL_TRACK;
  if (clWidthCache.size > 2000) clWidthCache.clear();
  clWidthCache.set(key, w);
  return w;
}

function splitLabel(text) {
  if (text.length <= 13 || !text.includes(' ')) return [text];
  let at = -1; let bestD = Infinity;
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== ' ') continue;
    const d = Math.abs(i - text.length / 2);
    if (d < bestD) { bestD = d; at = i; }
  }
  return [text.slice(0, at), text.slice(at + 1)];
}

// Degisikligi olan ulkenin etiket rengi: dolgu rengi, o da notr griyse kontur rengi; ikisi de notrse yok
function overrideTint(ov) {
  const rc = ov && ov.style ? resolvedOverrideColors(ov.style) : null;
  if (!rc) return '';
  const neutral = (c) => !c || String(c).toLowerCase() === NEUTRAL_OVERRIDE_STYLE.color;
  if (!neutral(rc.color)) return rc.color;
  if (!neutral(rc.border)) return rc.border;
  return '';
}

export function scheduleCountryLabels() {
  if (clRaf || !map || !loaded) return;
  clRaf = requestAnimationFrame(() => {
    clRaf = 0;
    try { refreshCountryLabels(); } catch (e) { console.error('[countries] ulke adlari', e); }
  });
}

function refreshCountryLabels() {
  if (!loaded || !map || !clGroup) return;
  const t0 = performance.now();
  const z = map.getZoom();
  const k = (256 * Math.pow(2, z)) / 360; // Mercator derecesi basina piksel
  const size = map.getSize();
  const centerLng = map.getCenter().lng;
  const sel = selectedCountryCode();
  const locale = getLang() === 'en' ? 'en' : 'tr';
  const v = store.view();
  // v19: iller de aday (yalniz haritada cizilenler); ayni olcudeki ulke adi one gecer, il adi daha kucuk
  const codes = new Set([...features.keys(), ...Object.keys(v.countries || {})]);
  for (const [code, poly] of polys) if (isProvinceCode(code) && group.hasLayer(poly)) codes.add(code);
  const cands = [];
  for (const code of codes) {
    const province = isProvinceCode(code);
    if (province && !(polys.has(code) && group.hasLayer(polys.get(code)))) continue;
    const f = featureOf(code);
    const ov = activeOverride(code);
    if (ov && ov.hidden) continue; // ilhak edilen/birlestirilen: ad da sinir da cizilmez
    const geom = (ov && ov.geometry) || (f && f.geometry);
    if (!geom) continue;
    const name = ((ov && pick(ov, 'name')) || (f ? getOriginalName(code) : '')).trim();
    if (!name) continue;
    const info = countryLabelInfo(geom);
    if (!info) continue;
    const shift = viewShift(centerLng, info.lng); // antimeridyen: gorunen dunya kopyasi (SPEC-v30 ortak kural)
    const pt = map.latLngToContainerPoint([info.lat, info.lng + shift]);
    // SPEC-v33 3.7: aday penceresi her yanda yarim ekran genis (kaydirirken ekrana giren ad zaten yerlesmis olur); near:
    // bugunku pencere (ekrandaki secim bununla, eskisiyle birebir ayni yapilir)
    const near = !(pt.x < -150 || pt.y < -60 || pt.x > size.x + 150 || pt.y > size.y + 60);
    if (!near && (pt.x < -150 - size.x / 2 || pt.y < -60 - size.y / 2 || pt.x > size.x * 1.5 + 150 || pt.y > size.y * 1.5 + 60)) continue;
    // ulkenin ekrandaki olcusu: ic cember capi ile alanin karekokunun geometrik ortalamasi (ince uzun ulkeler de sayilir)
    const s = Math.sqrt(2 * info.r * Math.sqrt(info.a)) * k;
    const changed = !!ov;
    const selected = code === sel;
    // degisiklik adi kullanicinin yazdigi metin: buyutme metnin diline gore; Natural Earth adi arayuz dilinde
    const text = ov && pick(ov, 'name') ? upperLabel(name, locale) : name.toLocaleUpperCase(locale);
    const lines = splitLabel(text);
    const shown = lines.join('\n');
    let font = Math.round(7.5 + 2.4 * Math.log2(Math.max(1, s) / 14));
    font = Math.max(9, Math.min(20, font)) + (changed ? 1 : 0);
    if (province) font = provinceLabelFont(font);
    const w = Math.max(...lines.map((l) => labelUnitWidth(l, changed))) * font + 2;
    const h = lines.length * font * 1.15;
    const fits = s >= 16 && w <= s * 2.1;
    if (!fits && !selected && !(changed && s >= 9 && w <= s * 3.2)) continue;
    // room: adin yukari/asagi kayabilecegi en fazla piksel (ic cember icinde kalsin; render.js baskentle cakisinca
    // once kaydirmayi dener, SPEC-v4 8 Y-9)
    const room = Math.max(0, Math.round(info.r * k - h / 2));
    cands.push({ code, ov, info, shift, pt, s, font, text: shown, w, h, room, changed, selected, province, near, pri: labelPriority({ selected, changed, province, s }) });
  }
  cands.sort((a, b) => b.pri - a.pri);
  const placed = [];
  const keep = new Map();
  const rectOf = (c) => ({ l: c.pt.x - c.w / 2 - CL_GAP, r: c.pt.x + c.w / 2 + CL_GAP, t: c.pt.y - c.h / 2 - 2, b: c.pt.y + c.h / 2 + 2 });
  // 1. ekrana degen adlar: bugunku kural birebir (pay adaylari bu secimi degistiremez)
  for (const c of cands) {
    if (keep.size >= CL_MAX) break;
    if (!c.near) continue;
    const r = rectOf(c);
    if (r.r < 0 || r.l > size.x || r.b < 0 || r.t > size.y) continue;
    if (placed.some((p) => r.l < p.r && r.r > p.l && r.t < p.b && r.b > p.t)) continue;
    placed.push(r);
    keep.set(c.code, c);
  }
  // 2. SPEC-v33 3.7: ekran disindaki yarim ekranlik pay; ekrana degen adlarin ustune binmez, ayri sinir
  const mx = size.x / 2;
  const my = size.y / 2;
  const ls = labelScale(map.getContainer()); // olcekli ad ekrana tasiyorsa pay adayi degildir (duragan goruntu degismez)
  let extra = 0;
  for (const c of cands) {
    if (extra >= CL_MAX) break;
    if (keep.has(c.code)) continue;
    const r = rectOf(c);
    const sw = (c.w * ls) / 2 + CL_GAP;
    const sh = (c.h * ls) / 2 + 2;
    // gosterilen adin cakisma cozumunden kalan dikey kaymasi (render.js --zm-cl-dy) da sayilir
    const shownNow = clShown.get(c.code);
    const cy = c.pt.y + (shownNow ? Number.parseFloat(shownNow.root.style.getPropertyValue('--zm-cl-dy')) || 0 : 0);
    if (!(c.pt.x + sw < 0 || c.pt.x - sw > size.x || cy + sh < 0 || cy - sh > size.y)) continue; // ekrana degen ad yalniz 1. geciste
    if (r.r < -mx || r.l > size.x + mx || r.b < -my || r.t > size.y + my) continue;
    if (placed.some((p) => r.l < p.r && r.r > p.l && r.t < p.b && r.b > p.t)) continue;
    placed.push(r);
    keep.set(c.code, c);
    extra++;
  }
  for (const [code, e] of clShown) if (!keep.has(code)) leaveCountryLabel(code, e);
  const entering = [];
  for (const c of keep.values()) showCountryLabel(c, entering);
  if (entering.length) {
    // stil bir kez hesaplatilir (baslangic opakligi 0 islensin), sonra sinif kalkar ve gecis calisir
    void entering[0].offsetWidth;
    entering.forEach((n) => n.classList.remove('zm-cl-in'));
  }
  clStats = { ms: Math.round((performance.now() - t0) * 10) / 10, count: clShown.size, cands: cands.length };
  // cakisma cozumu render.js'te: ikon ve oge etiketleriyle cakisan ulke adi .zm-collide-hidden alir (asagidaki CSS
  // onu sondurur); yer adlari ulke adinin altinda kalir. Yeni basilan etiketler icin cozum yeniden kosar.
  store.emit('countryLabelsRedrawn', { count: clShown.size });
}

function showCountryLabel(c, entering) {
  const latlng = [c.info.lat, c.info.lng + c.shift];
  const tint = c.changed ? overrideTint(c.ov) : '';
  let e = clShown.get(c.code);
  // geometri degisti ve yer kaydi (birlesme, toprak aktarma, bolme): eski yerde soner, yenisinde belirir
  if (e && e.info !== c.info && (Math.abs(e.info.lat - c.info.lat) > 0.05 || Math.abs(e.info.lng - c.info.lng) > 0.05)) {
    leaveCountryLabel(c.code, e);
    e = null;
  }
  if (!e) {
    const marker = L.marker(latlng, {
      pane: CL_PANE,
      icon: L.divIcon({ className: 'zm-country-label zm-cl zm-cl-in', html: '', iconSize: [0, 0] }),
      interactive: false, keyboard: false, pmIgnore: true, snapIgnore: true,
    });
    clGroup.addLayer(marker);
    const root = marker.getElement();
    const text = document.createElement('span');
    text.className = 'zm-cl-text';
    text.textContent = c.text;
    root.appendChild(text);
    e = { marker, root, text, name: c.text, font: 0, info: c.info, tint: null, lat: latlng[0], lng: latlng[1], room: -1 };
    clShown.set(c.code, e);
    entering.push(root);
  } else {
    if (e.lat !== latlng[0] || e.lng !== latlng[1]) {
      e.marker.setLatLng(latlng);
      e.lat = latlng[0]; e.lng = latlng[1];
    }
    e.info = c.info;
    if (e.name !== c.text) {
      // ad degisti: eski ad soner, yenisi belirir (~300 ms)
      const old = e.text;
      old.classList.add('zm-cl-old');
      old.classList.remove('zm-cl-text');
      setTimeout(() => old.remove(), CL_FADE_MS + 40);
      const text = document.createElement('span');
      text.className = 'zm-cl-text zm-cl-in';
      text.textContent = c.text;
      e.root.prepend(text); // ilk cocuk guncel ad: render.js olcuyu ilk cocuktan alir
      e.text = text;
      e.name = c.text;
      e.font = 0;
      entering.push(text);
    }
  }
  if (e.font !== c.font) {
    e.root.style.setProperty('--zm-cl-size', `${c.font}px`);
    e.font = c.font;
  }
  if (e.room !== c.room) {
    e.root.dataset.clRoom = String(c.room);
    e.room = c.room;
  }
  if (e.tint !== tint) {
    if (tint) e.root.style.setProperty('--zm-cl-tint', tint);
    else e.root.style.removeProperty('--zm-cl-tint');
    e.tint = tint;
  }
  e.root.classList.toggle('is-changed', c.changed);
  e.root.classList.toggle('is-province', !!c.province);
  e.root.classList.toggle('is-tinted', !!tint);
  e.root.classList.toggle('is-selected', c.selected);
}

export function leaveCountryLabel(code, e) {
  if (clShown.get(code) === e) clShown.delete(code);
  e.root.classList.add('zm-cl-out');
  e.root.classList.remove('zm-country-label'); // sonen etiket cakisma cozumune katilmaz
  setTimeout(() => clGroup.removeLayer(e.marker), CL_FADE_MS);
}

// Test ve olcum icin: ekrandaki ulke adlari
export function countryLabelDebug() {
  return {
    ...clStats,
    shown: [...clShown.entries()].map(([code, e]) => ({
      code, name: e.name, font: e.font, lat: e.lat, lng: e.lng,
      dim: e.root.classList.contains('zm-collide-hidden'), changed: e.root.classList.contains('is-changed'),
      dy: Number.parseFloat(e.root.style.getPropertyValue('--zm-cl-dy')) || 0, room: e.room,
    })),
  };
}

// Etiket ve sinir gorunumu. map.css baska bir dosyada; ulke adi stili burada tek yerde durur.
// Renkler tema tokenlaridir: koyu ve acik altlik icin ayri (body.basemap-light map.js'ten gelir), iki temada da.
function countryLabelCss() {
  return `
:root {
  --zm-cl-ink-on-dark: #e8edf5;
  --zm-cl-halo-on-dark: rgba(6, 10, 22, 0.78);
  --zm-cl-ink-on-light: #1f2a3c;
  --zm-cl-halo-on-light: rgba(255, 255, 255, 0.85);
  --zm-cl-border-on-dark: rgba(203, 213, 225, 0.42);
  --zm-cl-border-on-light: rgba(51, 65, 85, 0.5);
}
:root[data-theme="light"] {
  --zm-cl-ink-on-dark: #f1f5f9;
  --zm-cl-halo-on-dark: rgba(15, 23, 42, 0.75);
  --zm-cl-ink-on-light: #26324a;
  --zm-cl-halo-on-light: rgba(255, 255, 255, 0.9);
  --zm-cl-border-on-dark: rgba(226, 232, 240, 0.45);
  --zm-cl-border-on-light: rgba(51, 65, 85, 0.45);
}
.leaflet-${CL_PANE}-pane {
  pointer-events: none;
  --zm-cl-ink: var(--zm-cl-ink-on-dark);
  --zm-cl-halo: var(--zm-cl-halo-on-dark);
  --zm-cl-border: var(--zm-cl-border-on-dark);
  --zm-cl-border-w: 0.75;
  --zm-cl-alpha: 0.74;
}
body.basemap-light .leaflet-${CL_PANE}-pane {
  --zm-cl-ink: var(--zm-cl-ink-on-light);
  --zm-cl-halo: var(--zm-cl-halo-on-light);
  --zm-cl-border: var(--zm-cl-border-on-light);
  --zm-cl-alpha: 0.84;
}
.leaflet-container .zm-country-label.zm-cl {
  display: block;
  background: none;
  border: 0;
  pointer-events: none;
}
.leaflet-container .zm-cl > .zm-cl-text, .leaflet-container .zm-cl > .zm-cl-old {
  position: absolute;
  left: 0;
  top: 0;
  /* --zm-cl-dy: baskentle cakisinca render.js'in verdigi dikey kayma (Y-9) */
  transform: translate(-50%, calc(-50% + var(--zm-cl-dy, 0px)));
  white-space: pre;
  text-align: center;
  color: var(--zm-cl-ink);
  opacity: var(--zm-cl-alpha, 0.74);
  font-family: var(--zm-font, system-ui, sans-serif);
  font-size: var(--zm-cl-size, 11px);
  font-weight: 400;
  line-height: 1.12;
  letter-spacing: ${CL_TRACK}em;
  text-transform: none;
  text-shadow: 0 0 2px var(--zm-cl-halo), 0 0 4px var(--zm-cl-halo), 0 0 1px var(--zm-cl-halo);
  pointer-events: none;
  transition: opacity ${CL_FADE_MS}ms ease;
  will-change: opacity;
}
.leaflet-container .zm-cl > .zm-cl-text.zm-cl-in, .leaflet-container .zm-cl > .zm-cl-old { opacity: 0; }
.leaflet-container .zm-cl.is-province > .zm-cl-text { opacity: calc(var(--zm-cl-alpha, 0.74) * 0.8); }
.leaflet-container .zm-cl.is-changed > .zm-cl-text { opacity: 0.9; font-weight: 600; }
.leaflet-container .zm-cl.is-tinted > :is(.zm-cl-text, .zm-cl-old) {
  color: color-mix(in srgb, var(--zm-cl-tint) 58%, var(--zm-cl-ink));
}
.leaflet-container .zm-cl.is-selected > .zm-cl-text { opacity: 1; }
/* belirme, sonme, cakisma: opaklik yazida; kok elemanda gecis yok (Leaflet'in yakinlastirma animasyonu transform'u kullanir) */
.leaflet-container .zm-cl:is(.zm-cl-in, .zm-cl-out, .zm-collide-hidden) > span { opacity: 0 !important; }
/* render.js'in cakisma sinifi (visibility: hidden) ulke adinda ani kaybolma yerine sonme olur */
.leaflet-container .zm-cl.zm-collide-hidden { visibility: visible !important; }
.leaflet-container .zm-cl.zm-collide-hidden > span { transition-duration: 160ms; }
@media (prefers-reduced-motion: reduce) {
  .leaflet-container .zm-cl, .leaflet-container .zm-cl > span { transition: none; }
}
`;
}

export function installCountryLabelLayer() {
  if (!document.getElementById(CL_CSS_ID)) {
    const st = document.createElement('style');
    st.id = CL_CSS_ID;
    st.textContent = countryLabelCss();
    document.head.appendChild(st);
  }
  const pane = map.getPane(CL_PANE) || map.createPane(CL_PANE);
  pane.style.zIndex = String(CL_PANE_Z);
  pane.style.pointerEvents = 'none';
  clGroup = L.layerGroup().addTo(map);
  map.on('moveend zoomend resize', scheduleCountryLabels);
  store.on('viewAs', scheduleCountryLabels);
  store.on('layerToggle', scheduleCountryLabels);
  // SPEC-v33 3.7: pay karari ad olcegine bagli; etiket boyu ya da sunum olcegi degisince yeniden
  for (const ev of ['labelScale', 'presentScale', 'presenting']) store.on(ev, scheduleCountryLabels);
  // tema ya da altlik (acik/koyu) degisince sinir rengi
  window.addEventListener('zorby:theme', () => requestAnimationFrame(refreshBaseStyle));
  // SPEC-v33 3.2: yalniz altlik/tema siniflari degisince (countries-core.js watchBaseStyle)
  try {
    watchBaseStyle();
  } catch { /* gozlemci yoksa tema olayi yeter */ }
  refreshBaseStyle();
}
