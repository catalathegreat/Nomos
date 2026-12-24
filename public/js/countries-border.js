// Zorby Map: kurgusal Model BM kriz haritasi. Yuzer cubuk ve gorunur alanla sinirli sinir duzenleme
// (v19: public/js/countries.js'ten tasindi). Zararsiz arayuz kodu.
import { withBusy } from './render.js';
import { t, pick } from '/shared/i18n.js';
import { isProvinceCode } from '/shared/admin1.js';
import { ctx, map, store, group, polys, applied, loaded, ensurePoly, applyCountry } from './countries-core.js';
import { geoFail, geoErrorText, polygonsOf, validatePolygonGeometry, settleBorder } from './countries-geo.js';
import {
  hasOwn, draftOf, countryView, getCountryName, effectiveCountryGeometry, isFullAdmin, countryUpdateOp, landNews,
} from './countries-draft.js';

export let borderEdit = null; // gorunur alanla sinirli dugum duzenlemesi (asagida)
let floatBar = null;

// ---------------------------------------------------------------- yuzer cubuk (sinir duzenleme)

export function showFloatBar(text, buttons) {
  hideFloatBar();
  const wrap = document.getElementById('map-wrap') || map.getContainer().parentElement;
  floatBar = ctx.ui.el('div.zm-floatbar', { role: 'toolbar' },
    ctx.ui.el('span.zm-floatbar-text', {}, text),
    ...buttons.map((b) => ctx.ui.el(`button.btn.small${b.kind ? '.' + b.kind : ''}`, { type: 'button', onclick: b.onClick }, b.label)));
  wrap.append(floatBar);
}

export function hideFloatBar() {
  if (floatBar) { floatBar.remove(); floatBar = null; }
}

// ---------------------------------------------------------------- sinir duzenleme (gorunur alanla sinirli, SPEC-v3 4)
//
// Buyuk ulkelerde (Rusya ~7.500, Kanada ~11.500 dugum) butun dugumleri surüklenebilir yapmak tarayiciyi
// kilitliyordu. Burada yalniz haritanin o an gorunen alanindaki (%10 tasmayla) dugumler duzenlenir:
// her halkada gorunur alandaki ardisik dugumler ayri bir "dizi" olur, dizinin iki ucundaki gorunur alan disi
// komsular sabit kalir. Kaydet'te diziler halkaya geri dikilir, degisen kenarlar kendini kesme icin denetlenir.

export const VIEW_VERTEX_LIMIT = 1500;
let vxIcon = null;


// Duzenlenecek hedef: secili ulke ya da secili poligon oge
function borderEditTarget() {
  const s = store.selection;
  if (!s) return null;
  if (s.kind === 'country') {
    if (isProvinceCode(s.id)) return { error: t('İlin sınırı değiştirilemez (bölme, birleştirme, toprak aktarma ve sınır düzenleme ülkeler içindir)', 'A province border cannot be changed (splitting, merging, territory transfer and border editing are for countries)') };
    const ov = countryView(s.id);
    if (ov && ov.hidden) return { error: t('Gizlenmiş ülkenin sınırı düzenlenemez; önce görünür yapın', 'A hidden country\'s border cannot be edited; make it visible first') };
    const geom = effectiveCountryGeometry(s.id);
    return geom ? { kind: 'country', id: s.id, name: getCountryName(s.id), geom } : null;
  }
  if (s.kind === 'item') {
    const item = store.rawItem(s.id);
    if (item && item.type === 'polygon') return { kind: 'item', id: s.id, name: pick(item, 'title') || t('Bölge', 'Area'), geom: item.geometry };
  }
  return null;
}

export function fmtCount(n) {
  return Number(n).toLocaleString(t('tr-TR', 'en-GB'));
}

// Duzenlenecek gorunur alan: harita kutusu, sagdaki yuzen panelin ortugu kisim haric (D Y-5), %10 tasmayla.
// Dar ekrandaki alt sayfa (panel haritanin altinda) disarida birakilmaz.
function editViewBounds() {
  const size = map.getSize();
  let right = size.x;
  const panel = document.getElementById('right-panel');
  if (panel && !panel.hidden) {
    const pr = panel.getBoundingClientRect();
    const mr = map.getContainer().getBoundingClientRect();
    if (pr.width && pr.left > mr.left + size.x * 0.3 && pr.left < mr.right && pr.height > mr.height * 0.5) {
      right = Math.max(size.x * 0.3, pr.left - mr.left - 8);
    }
  }
  const b = L.latLngBounds(map.containerPointToLatLng([0, size.y]), map.containerPointToLatLng([right, 0])).pad(0.1);
  if (right === size.x) return b;
  // panel tarafinda tasma payi yok: panelin altina dugum dusmesin
  return L.latLngBounds([b.getSouth(), b.getWest()], [b.getNorth(), map.containerPointToLatLng([right, 0]).lng]);
}

// 180. meridyen dikisindeki dugum (Natural Earth halkalari orada kesilir): sabit tutulur, suruklenmez (D Y-4)
const SEAM_LNG = 179.99999;

// Gorunur alandaki dugum dizileri. Donen: { total, segs } (total > sinir ise segs bos)
// Harita 180. meridyeni asinca (gorunum 170..194 gibi) halka 360 derece kaydirilmis kopyasiyla da denenir:
// her halka icin en cok dugumu gorunen kaydirma (0, +360, -360) secilir, dizi bu kaydirmayla cizilir (D Y-4).
function viewSegments(geom) {
  const b = editViewBounds();
  const w = b.getWest();
  const e = b.getEast();
  const s = b.getSouth();
  const n = b.getNorth();
  const shifts = [0];
  if (e > 180) shifts.push(360);
  if (w < -180) shifts.push(-360);
  const list = polygonsOf(geom);
  const masks = [];
  let total = 0;
  list.forEach((rings, pi) => rings.forEach((ring, ri) => {
    const m = ring.length - 1; // son nokta ilk noktanin tekrari
    if (m < 3) return;
    let best = null;
    for (const shift of shifts) {
      let mask = null;
      let cnt = 0;
      for (let i = 0; i < m; i++) {
        const c = ring[i];
        const x = c[0] + shift;
        if (x >= w && x <= e && c[1] >= s && c[1] <= n && Math.abs(c[0]) < SEAM_LNG) {
          if (!mask) mask = new Uint8Array(m);
          mask[i] = 1;
          cnt++;
        }
      }
      if (cnt && (!best || cnt > best.cnt)) best = { mask, cnt, shift };
    }
    if (best) { masks.push({ pi, ri, ring, m, ...best }); total += best.cnt; }
  }));
  if (total > VIEW_VERTEX_LIMIT) return { total, segs: [] };
  const segs = [];
  const copy = (c) => [c[0], c[1]];
  for (const { pi, ri, ring, m, mask, cnt, shift } of masks) {
    if (cnt === m) {
      // halkanin tamami gorunuyor: kapali dizi
      segs.push({ pi, ri, m, start: 0, len: m, closed: true, shift, pts: ring.slice(0, m).map(copy) });
      continue;
    }
    // gorunmeyen bir dugumden basla: diziler sarmaz
    const k0 = mask.indexOf(0);
    let run = null;
    for (let j = 0; j < m; j++) {
      const i = (k0 + j) % m;
      if (mask[i]) {
        if (!run) run = { start: i, idx: [] };
        run.idx.push(i);
      } else if (run) {
        segs.push(openSeg(pi, ri, ring, m, run, shift));
        run = null;
      }
    }
    if (run) segs.push(openSeg(pi, ri, ring, m, run, shift));
  }
  for (const sg of segs) {
    sg.orig = JSON.stringify(sg.pts);
    sg.origEdges = new Set(chainEdgeKeys(sg));
  }
  return { total, segs };
}

// Dizinin kenarlari (sabit uclar dahil) anahtar olarak: kaydette yalniz YENI kenarlar denetlenir,
// boylece veride zaten var olan kucuk bir kusur (or. yuvarlamadan) kullanicinin kaydini engellemez.
function chainOf(seg) {
  return seg.closed ? [...seg.pts, seg.pts[0]] : [seg.a, ...seg.pts, seg.b];
}
function edgeKey(p, q) {
  return `${p[0]},${p[1]}|${q[0]},${q[1]}`;
}
function chainEdgeKeys(seg) {
  const c = chainOf(seg);
  const out = [];
  for (let i = 0; i < c.length - 1; i++) out.push(edgeKey(c[i], c[i + 1]));
  return out;
}

function openSeg(pi, ri, ring, m, run, shift = 0) {
  const first = run.idx[0];
  const last = run.idx[run.idx.length - 1];
  return {
    pi, ri, m, start: first, len: run.idx.length, closed: false, shift,
    pts: run.idx.map((i) => [ring[i][0], ring[i][1]]),
    a: ring[(first - 1 + m) % m],
    b: ring[(last + 1) % m],
  };
}

// Dizinin ekrandaki noktalari (seg.shift: 180. meridyen otesindeki kopya icin boylam kaydirmasi)
function segLatLngs(seg) {
  const k = seg.shift || 0;
  const pts = seg.pts.map((c) => L.latLng(c[1], c[0] + k));
  if (seg.closed) return pts.length ? [...pts, pts[0]] : pts;
  return [L.latLng(seg.a[1], seg.a[0] + k), ...pts, L.latLng(seg.b[1], seg.b[0] + k)];
}

function redrawSeg(seg) {
  const ll = segLatLngs(seg);
  seg.line.setLatLngs(ll);
  seg.hit.setLatLngs(ll);
}

// Ayni halkada (diziler birlikte) kalan benzersiz dugum sayisi
function ringCount(seg) {
  let n = seg.m;
  for (const sg of borderEdit.segs) if (sg.pi === seg.pi && sg.ri === seg.ri) n += sg.pts.length - sg.len;
  return n;
}

function markDirty() {
  if (!borderEdit || borderEdit.dirty) return;
  borderEdit.dirty = true;
  updateEditBar();
}

// v49 H-10: Ctrl+Z son dugum hareketini (surukleme, ekleme, silme) geri alir. Adim: dizinin degisiklikten onceki noktalari
const copyPts = (seg) => seg.pts.map((c) => [c[0], c[1]]);
function keepStep(seg) {
  borderEdit.steps.push({ seg, pts: copyPts(seg) });
}
export function undoBorderStep() {
  const be = borderEdit;
  if (!be || be.saving || be.dragging || !be.steps.length) return;
  const { seg, pts } = be.steps.pop();
  seg.pts = pts;
  for (const mk of seg.markers) be.group.removeLayer(mk);
  seg.markers = [];
  for (let i = 0; i < pts.length; i++) addVertexMarker(seg, i);
  redrawSeg(seg);
  if (be.steps.length) return;
  be.dirty = false;
  onEditViewChange(); // gorunum bu arada kaydiysa yeni gorunen dugumler acilir; cubuk da tazelenir
}

function addVertexMarker(seg, i) {
  const c = seg.pts[i];
  const mk = L.marker([c[1], c[0] + (seg.shift || 0)], {
    icon: vxIcon, draggable: true, pane: 'zMeasure', keyboard: false, pmIgnore: true, snapIgnore: true,
    bubblingMouseEvents: false, autoPan: true,
  });
  let at = -1;
  let kept = false;
  mk.on('dragstart', () => { at = seg.markers.indexOf(mk); kept = false; borderEdit.dragging = true; });
  mk.on('drag', () => {
    if (at < 0) return;
    if (!kept) { kept = true; keepStep(seg); }
    const ll = mk.getLatLng();
    seg.pts[at] = [round6(ll.lng - (seg.shift || 0)), round6(ll.lat)];
    redrawSeg(seg);
    markDirty();
  });
  mk.on('dragend', () => { at = -1; if (borderEdit) borderEdit.dragging = false; });
  mk.on('contextmenu', (e) => {
    if (e.originalEvent) L.DomEvent.preventDefault(e.originalEvent);
    const j = seg.markers.indexOf(mk);
    if (j < 0) return;
    const min = seg.closed ? seg.pts.length - 1 : ringCount(seg) - 1;
    if (min < 3) { ctx.ui.toast(t('Bir halkada en az 3 düğüm kalmalı', 'A ring must keep at least 3 vertices'), 'error'); return; }
    keepStep(seg);
    seg.pts.splice(j, 1);
    seg.markers.splice(j, 1);
    borderEdit.group.removeLayer(mk);
    redrawSeg(seg);
    markDirty();
  });
  seg.markers.splice(i, 0, mk);
  borderEdit.group.addLayer(mk);
}

// Cizginin ustune tiklama: en yakin kenara dugum ekler
function insertVertex(seg, latlng) {
  const ll = segLatLngs(seg);
  const p = map.latLngToLayerPoint(latlng);
  let best = -1;
  let bestD = Infinity;
  for (let j = 0; j < ll.length - 1; j++) {
    const d = L.LineUtil.pointToSegmentDistance(p, map.latLngToLayerPoint(ll[j]), map.latLngToLayerPoint(ll[j + 1]));
    if (d < bestD) { bestD = d; best = j; }
  }
  if (best < 0) return;
  const at = seg.closed ? best + 1 : best;
  keepStep(seg);
  seg.pts.splice(at, 0, [round6(latlng.lng - (seg.shift || 0)), round6(latlng.lat)]);
  addVertexMarker(seg, at);
  redrawSeg(seg);
  markDirty();
}

function drawSegments(segs) {
  const be = borderEdit;
  be.group.clearLayers();
  be.segs = segs;
  be.steps = [];
  for (const seg of segs) {
    const ll = segLatLngs(seg);
    seg.line = L.polyline(ll, { pane: 'zMeasure', color: '#f59e0b', weight: 2.5, opacity: 0.95, interactive: false, pmIgnore: true, snapIgnore: true, className: 'zm-edit-line' });
    // genis, gorunmez tiklama seridi: kenara dugum eklemek icin
    seg.hit = L.polyline(ll, { pane: 'zMeasure', color: '#f59e0b', weight: 14, opacity: 0.001, interactive: true, pmIgnore: true, snapIgnore: true, bubblingMouseEvents: false, className: 'zm-edit-hit' });
    seg.hit.on('click', (e) => { L.DomEvent.stop(e); insertVertex(seg, e.latlng); });
    be.group.addLayer(seg.line);
    be.group.addLayer(seg.hit);
    if (!seg.closed) {
      // sabit uc komsulari (gorunur alan disi): surüklenmez
      for (const c of [seg.a, seg.b]) {
        be.group.addLayer(L.circleMarker([c[1], c[0] + (seg.shift || 0)], { pane: 'zMeasure', radius: 3.5, color: '#64748b', weight: 1.5, fillColor: '#e2e8f0', fillOpacity: 1, interactive: false, pmIgnore: true }));
      }
    }
    seg.markers = [];
    for (let i = 0; i < seg.pts.length; i++) addVertexMarker(seg, i);
  }
  be.total = segs.reduce((n, sg) => n + sg.pts.length, 0);
}

function updateEditBar() {
  const be = borderEdit;
  if (!be) return;
  let text;
  if (be.tooMany) {
    text = t('{name}: biraz daha yakınlaşın (şu an {n} düğüm)', '{name}: zoom in a little more (currently {n} vertices)', { name: be.name, n: fmtCount(be.tooMany) });
  } else if (be.dirty) {
    text = t('{name}: değişiklik var, kaydetmeyi unutmayın', '{name}: unsaved changes', { name: be.name });
  } else {
    text = t('{name}: görünen alandaki {n} düğüm düzenlenebilir', '{name}: {n} vertices in view can be edited', { name: be.name, n: fmtCount(be.total) });
  }
  showFloatBar(text, [
    { label: t('İptal', 'Cancel'), onClick: () => cancelBorderEdit() },
    { label: t('Kaydet', 'Save'), kind: 'primary', onClick: () => endBorderEdit(true) },
  ]);
}

// Harita kaydirilinca/yakinlastirilinca: degisiklik yoksa yeni gorunur alanin dugumleri acilir
function onEditViewChange() {
  const be = borderEdit;
  if (!be || be.dirty) return;
  const tg = be.kind === 'country' ? effectiveCountryGeometry(be.id) : (store.rawItem(be.id) || {}).geometry;
  if (!tg) return;
  be.base = tg;
  const cut = viewSegments(tg);
  if (cut.total > VIEW_VERTEX_LIMIT) {
    be.group.clearLayers();
    be.segs = [];
    be.total = 0;
    be.tooMany = cut.total;
  } else {
    be.tooMany = 0;
    drawSegments(cut.segs);
  }
  updateEditBar();
}

export function beginBorderEdit() {
  if (!isFullAdmin()) { ctx.ui.toast(t('Sınır düzenleme yalnız Kriz Masası içindir', 'Border editing is for the Crisis Staff only'), 'error'); return false; }
  if (!loaded) { ctx.ui.toast(t('Ülke sınırları henüz yüklenmedi', 'Country borders have not loaded yet'), 'error'); return false; }
  if (borderEdit) return true;
  const tg = borderEditTarget();
  if (!tg) { ctx.ui.toast(t('Önce haritada bir ülke ya da poligon bölge seçin', 'Select a country or polygon area on the map first'), 'error'); return false; }
  if (tg.error) { ctx.ui.toast(tg.error, 'error'); return false; }
  const cut = viewSegments(tg.geom);
  if (cut.total > VIEW_VERTEX_LIMIT) {
    ctx.ui.toast(t('Biraz daha yakınlaşın (şu an {n} düğüm). Düzenleme, görünen alanda en fazla {max} düğümle açılır.',
      'Zoom in a little more (currently {n} vertices). Editing opens with at most {max} vertices in view.',
    { n: fmtCount(cut.total), max: fmtCount(VIEW_VERTEX_LIMIT) }), 'info', 6000);
    return false;
  }
  if (!cut.total) {
    ctx.ui.toast(t('Görünen alanda bu sınırın düğümü yok; düzenlemek istediğiniz kesime yaklaşın.', 'No vertex of this border is in view; zoom to the part you want to edit.'), 'info', 5000);
    return false;
  }
  if (!vxIcon) vxIcon = L.divIcon({ className: 'zm-vx', iconSize: [11, 11] });
  if (tg.kind === 'country') {
    const poly = polys.get(tg.id) || ensurePoly(tg.id);
    if (poly && !group.hasLayer(poly)) group.addLayer(poly);
  }
  borderEdit = { kind: tg.kind, id: tg.id, name: tg.name, base: tg.geom, segs: [], group: L.layerGroup().addTo(map), steps: [], dirty: false, total: 0, tooMany: 0 };
  drawSegments(cut.segs);
  map.on('moveend', onEditViewChange);
  updateEditBar();
  return true;
}

// Yonelim (duzlemsel, lng/lat)
function orient(ax, ay, bx, by, cx, cy) {
  return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
}

// Iki kenar birbirini kesiyor mu (yalniz gercek kesisme; uca dokunma sayilmaz)
function edgesCross(p1, p2, p3, p4) {
  const d1 = orient(p3[0], p3[1], p4[0], p4[1], p1[0], p1[1]);
  const d2 = orient(p3[0], p3[1], p4[0], p4[1], p2[0], p2[1]);
  const d3 = orient(p1[0], p1[1], p2[0], p2[1], p3[0], p3[1]);
  const d4 = orient(p1[0], p1[1], p2[0], p2[1], p4[0], p4[1]);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

// Degisen kenarlarin poligonun (butun halkalari) diger kenarlariyla kesisip kesismedigi.
// changed: Map 'pi|ri' -> Set(kenar indisi). Kesisme varsa noktasini dondurur.
function findSelfIntersection(polysArr, changed) {
  for (const [key, edgeSet] of changed) {
    const [pi, ri] = key.split('|').map(Number);
    const rings = polysArr[pi];
    const ring = rings[ri];
    const chg = [...edgeSet].filter((e) => e >= 0 && e < ring.length - 1);
    if (!chg.length) continue;
    let bx0 = Infinity; let by0 = Infinity; let bx1 = -Infinity; let by1 = -Infinity;
    for (const e of chg) {
      const a = ring[e]; const b = ring[e + 1];
      bx0 = Math.min(bx0, a[0], b[0]); bx1 = Math.max(bx1, a[0], b[0]);
      by0 = Math.min(by0, a[1], b[1]); by1 = Math.max(by1, a[1], b[1]);
    }
    // degisen bolgenin kutusuna degen kenarlar (butun halkalar)
    const cand = [];
    rings.forEach((r, rj) => {
      for (let f = 0; f < r.length - 1; f++) {
        const a = r[f]; const b = r[f + 1];
        if (Math.max(a[0], b[0]) < bx0 || Math.min(a[0], b[0]) > bx1 || Math.max(a[1], b[1]) < by0 || Math.min(a[1], b[1]) > by1) continue;
        cand.push([rj, f, a, b]);
      }
    });
    const m = ring.length - 1;
    for (const e of chg) {
      const a = ring[e]; const b = ring[e + 1];
      const x0 = Math.min(a[0], b[0]); const x1 = Math.max(a[0], b[0]);
      const y0 = Math.min(a[1], b[1]); const y1 = Math.max(a[1], b[1]);
      for (const [rj, f, c, d] of cand) {
        if (rj === ri && (f === e || f === (e + 1) % m || e === (f + 1) % m)) continue;
        if (Math.max(c[0], d[0]) < x0 || Math.min(c[0], d[0]) > x1 || Math.max(c[1], d[1]) < y0 || Math.min(c[1], d[1]) > y1) continue;
        if (edgesCross(a, b, c, d)) return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      }
    }
  }
  return null;
}

let crossMark = null;
function flashCross(pt) {
  if (crossMark) crossMark.remove();
  crossMark = L.circleMarker([pt[1], pt[0]], { pane: 'zMeasure', radius: 11, color: '#ef4444', weight: 3, fill: false, interactive: false, pmIgnore: true }).addTo(map);
  const mk = crossMark;
  setTimeout(() => { mk.remove(); if (crossMark === mk) crossMark = null; }, 5000);
}

// Dizileri halkalara geri diker. Degisiklik yoksa null.
function stitchGeometry(be) {
  const polysArr = polygonsOf(be.base).map((rings) => rings.slice());
  const byRing = new Map();
  for (const seg of be.segs) {
    if (JSON.stringify(seg.pts) === seg.orig) continue;
    const key = `${seg.pi}|${seg.ri}`;
    if (!byRing.has(key)) byRing.set(key, []);
    byRing.get(key).push(seg);
  }
  if (!byRing.size) return null;
  const changed = new Map();
  for (const [key, segs] of byRing) {
    const [pi, ri] = key.split('|').map(Number);
    const ring = polysArr[pi][ri];
    const m = ring.length - 1;
    const edges = new Set();
    let out;
    const closedSeg = segs.find((sg) => sg.closed);
    // dizinin yeni kenarlari (eski hâlinde olmayanlar); from: dizinin halkadaki ilk kenar indisi
    const markNew = (sg, from) => {
      const keys = chainEdgeKeys(sg);
      keys.forEach((k, j) => { if (!sg.origEdges.has(k)) edges.add(from + j); });
    };
    if (closedSeg) {
      out = closedSeg.pts.slice();
      markNew(closedSeg, 0);
    } else {
      const starts = new Map(segs.map((sg) => [sg.start, sg]));
      const covered = new Uint8Array(m);
      for (const sg of segs) for (let k = 0; k < sg.len; k++) covered[(sg.start + k) % m] = 1;
      const k0 = covered.indexOf(0);
      out = [];
      for (let j = 0; j < m;) {
        const i = (k0 + j) % m;
        const sg = starts.get(i);
        if (sg) {
          // dizinin kenarlari onceki sabit dugumden (out'un son elemani) baslar
          markNew(sg, out.length - 1);
          out.push(...sg.pts);
          j += sg.len;
        } else {
          out.push(ring[i]);
          j++;
        }
      }
    }
    if (out.length < 3) throw geoFail(t('Sınır geçersiz: bir halkada 3\'ten az düğüm kaldı', 'Invalid border: a ring has fewer than 3 vertices'));
    polysArr[pi][ri] = [...out, out[0]];
    changed.set(key, edges);
  }
  const hit = findSelfIntersection(polysArr, changed);
  if (hit) {
    flashCross(hit);
    throw geoFail(t('Sınır kendini kesiyor (kırmızı halka). Düğümü düzeltip yeniden kaydedin.', 'The border crosses itself (red ring). Fix the vertex and save again.'));
  }
  const geom = polysArr.length === 1 ? { type: 'Polygon', coordinates: polysArr[0] } : { type: 'MultiPolygon', coordinates: polysArr };
  return settleBorder(validatePolygonGeometry(geom), be.base); // SPEC-v46 K7
}

function teardownBorderEdit() {
  const be = borderEdit;
  if (!be) return null;
  map.off('moveend', onEditViewChange);
  be.group.remove();
  borderEdit = null;
  hideFloatBar();
  if (store.tool === 'editBorders') store.setTool('select');
  return be;
}

async function cancelBorderEdit() {
  if (borderEdit && borderEdit.dirty) {
    const ok = await ctx.ui.confirmBox(t('Kaydedilmemiş sınır değişiklikleri silinsin mi?', 'Discard the unsaved border changes?'), { okLabel: t('Sil', 'Discard'), danger: true });
    if (!ok) return;
  }
  endBorderEdit(false);
}

// Kaydedilmemis sinir duzenlemesi var mi (Esc ve arac degisimi once sorar, D Y-2)
export function isBorderEditDirty() {
  return !!(borderEdit && borderEdit.dirty);
}

// Sayfa yenilenir ya da sekme kapanirsa da sorulsun (v3fix dogrulama D Y-C)
window.addEventListener('beforeunload', (e) => {
  if (!isBorderEditDirty()) return;
  e.preventDefault();
  e.returnValue = '';
});

// Duzenlemeden cikmadan once sorar: Kaydet / Degisiklikleri sil / Duzenlemeye don.
// true: cikilabilir (kaydedildi ya da silindi); false: duzenleme acik kalir.
let leaveAsking = null;
export function confirmLeaveBorderEdit() {
  if (!isBorderEditDirty()) return Promise.resolve(true);
  if (leaveAsking) return leaveAsking;
  const name = borderEdit.name;
  leaveAsking = (async () => {
    const choice = await ctx.ui.modal({
      title: t('Kaydedilmemiş sınır değişikliği', 'Unsaved border change'),
      body: ctx.ui.el('p', {}, t('{name} sınırında kaydedilmemiş değişiklik var. Ne yapılsın?', 'The border of {name} has unsaved changes. What should happen?', { name })),
      actions: [
        { label: t('Düzenlemeye dön', 'Back to editing'), value: null },
        { label: t('Değişiklikleri sil', 'Discard changes'), value: 'discard', kind: 'danger' },
        { label: t('Kaydet', 'Save'), value: 'save', kind: 'primary' },
      ],
    });
    if (!borderEdit) return true;
    if (choice === 'discard') { await endBorderEdit(false); return true; }
    if (choice === 'save') { await endBorderEdit(true); return !borderEdit; } // denetim reddederse duzenleme acik kalir
    return false;
  })();
  const p = leaveAsking;
  p.finally(() => { if (leaveAsking === p) leaveAsking = null; });
  return p;
}

export async function endBorderEdit(save) {
  const be = borderEdit;
  if (!be || be.saving) return; // kayit surerken ikinci "Kaydet" ikinci op gondermesin
  let geometry = null;
  if (save && be.dirty) {
    be.saving = true;
    try {
      geometry = await withBusy(t('Sınır denetleniyor…', 'Checking the border…'), () => stitchGeometry(be));
    } catch (e) {
      be.saving = false;
      ctx.ui.toast(geoErrorText(e), 'error', 6000);
      return; // duzenleme acik kalir, kullanici duzeltebilir
    }
  }
  if (geometry) {
    // once kayit, sonra duzenlemeyi kapat (genel denetim O4): kayit duserse (baglanti yok, sunucu reddi) cizilen
    // dugumler kaybolmasin, duzenleme acik kalsin, kullanici yeniden kaydedebilsin
    let r;
    let draftWrite = false;
    try {
      if (be.kind === 'country') {
        // taslaktaki sinir duzenlendiyse taslaga yazilir: etkin halde taslak ana alani ezer (SPEC-v4 7)
        const d = draftOf(store.rawCountry(be.id));
        draftWrite = !!(d && hasOwn(d, 'geometry'));
        r = await ctx.ui.guard(countryUpdateOp(be.id, draftWrite ? { pending: { geometry } } : { geometry }));
      } else {
        r = await ctx.ui.guard(ctx.op('item:update', { id: be.id, patch: { geometry } }).then((x) => x || {}));
      }
    } finally {
      be.saving = false;
    }
    if (r === undefined) {
      if (borderEdit === be) {
        ctx.ui.toast(t('Sınır kaydedilemedi; düzenleme açık kaldı. Bağlantı gelince yeniden kaydedin.',
          'The border could not be saved; editing stays open. Save again once connected.'), 'error', 7000);
      }
      return;
    }
    const economy = landNews.text(r);
    if (economy) {
      const step = landNews.step();
      ctx.ui.toast(`${t('Sınır kaydedildi.', 'Border saved.')} ${economy}`, 'ok', 12000, { action: { label: t('Ekonomiyi değiştirme', 'Keep the economy'), onClick: () => landNews.borderOnly(be, geometry, step) } });
    } else ctx.ui.toast(draftWrite ? t('Sınır taslağa kaydedildi', 'Border saved to the draft') : t('Sınır kaydedildi', 'Border saved'), 'ok');
  }
  be.saving = false;
  if (borderEdit === be) teardownBorderEdit();
  if (be.kind === 'country') {
    applied.delete(be.id);
    applyCountry(be.id, true);
  }
}

export function round6(v) { return Math.round(v * 1e6) / 1e6; }
