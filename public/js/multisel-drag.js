// Zorby Map: kurgusal Model BM kriz haritasi. Kutu secimi ve birlikte surukleme (SPEC-v16 3.2, kol A2).
// Zararsiz arayuz kodu. Yalniz Kriz Masasi, Sec araci, fare (store.canMultiSelect; dokunmatikte kapali).
// - Kutu: Shift+surukle bos harita ya da ulke ustunde baslar (oge ustunde baslamaz: orada Shift+tik A1'in toggle'i).
//   Secim kurali shared/move.js itemsInBox; yalniz gorunur ve kilitsiz katmanlar; var olan secime EKLER.
//   Leaflet boxZoom bu durumda kapali, oteki durumlarda (delege, taraf gozu, sunum, baska arac) eski hali.
// - Surukleme: coklu secimdeki ogede Shift'siz sol tusla basip 4 pikselden cok surukleyince baslar. Hayalet ayri
//   bolmede (zMultiGhost) bir kez cizilir, fare hareketinde yalniz CSS transform degisir. Birakinca tek items:move.
// - Esc ve tekerlek iptal eder; surukleme ya da kutudan sonraki tik bir kez yutulur (yakalama evresinde).
import { t } from '/shared/i18n.js';
import { groupBounds, clampMoveDelta, worldDelta, itemsInBox, round6, shiftGeometry as moveGeometry } from '/shared/move.js';
import { groupSpread, iconShift, itemIdOfNode, itemNodes, previewMove, revertPreview, seenItem } from './render.js';
import { focusMap, cappedText } from './multisel.js';
import { offlineWriteText } from './offline.js';
import { pickBox } from './pick.js';
import { centerLngOf, itemShiftAt, shiftGeometry, drawGeomOf } from './view-copy.js';

// Bu kadar pikselden az hareket surukleme sayilmaz (tik olarak kalir)
export const DRAG_THRESHOLD_PX = 4;
// Hayalette alan ve cizgi basina en fazla nokta (seyreltilmis kontur)
export const GHOST_MAX_POINTS = 200;
// Surukleme ya da kutudan sonraki tik bu sure icinde gelirse yutulur
export const CLICK_SWALLOW_MS = 400;
// Hayalet bolmesi: isaretcilerin (600) ustu, olcum bolmesinin (700) alti
export const GHOST_PANE = 'zMultiGhost';
export const GHOST_PANE_Z = 650;
const EARTH_KM_PER_DEG = 111.2;
const SVG_NS = 'http://www.w3.org/2000/svg';
// Bu kaplarin ustunde basilan fare haritaya ait sayilmaz
const UI_SELECTOR = '.leaflet-control-container, .leaflet-popup-pane, .leaflet-tooltip, .zm-floatbar, .zm-legend, .zm-cmenu';

// ---------------------------------------------------------------- saf yardimcilar (Node testinde dogrudan sinanir)

export function passedThreshold(a, b, px = DRAG_THRESHOLD_PX) {
  if (!a || !b) return false;
  return Math.hypot(b.x - a.x, b.y - a.y) > px;
}

// Iki kap noktasindan kutu dikdortgeni (piksel)
export function boxRect(a, b) {
  return {
    left: Math.min(a.x, b.x), top: Math.min(a.y, b.y),
    width: Math.abs(b.x - a.x), height: Math.abs(b.y - a.y),
  };
}

// Iki kap noktasinin derece kutusu [bati, guney, dogu, kuzey]. map: containerPointToLatLng veren nesne
export function boxDegrees(map, a, b) {
  const p = map.containerPointToLatLng({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y) });
  const q = map.containerPointToLatLng({ x: Math.max(a.x, b.x), y: Math.max(a.y, b.y) });
  return [Math.min(p.lng, q.lng), Math.min(p.lat, q.lat), Math.max(p.lng, q.lng), Math.max(p.lat, q.lat)];
}

// Kutuya girebilecek ogeler: gorunumde (savas sisi, taraf gozu sonrasi), katmani bu tarayicida gorunur ve kilitsiz
export function boxableItems(view, isShown = () => true) {
  const out = [];
  for (const it of (view && view.items) || []) {
    const layer = view.layersById ? view.layersById.get(it.layerId) : null;
    if (layer && layer.locked) continue;
    if (!isShown(it.layerId)) continue;
    out.push(it);
  }
  return out;
}

// Kutu var olan secime ekler (Shift anlami); sira: once eski secim, sonra kutudakiler
export function boxSelection(current, found) {
  const seen = new Set(current);
  const out = [...current];
  for (const id of found) if (!seen.has(id)) { seen.add(id); out.push(id); }
  return out;
}

// Basma aninda ne baslar: 'box', 'drag' ya da null.
// e: { button, shiftKey, ctrlKey, altKey, metaKey }; s: { canMulti, touch, onUi, itemId, inMulti }
export function pressKind(e, s) {
  if (!e || e.button !== 0 || !s || !s.canMulti || s.touch || s.onUi) return null;
  if (e.ctrlKey || e.altKey || e.metaKey) return null;
  if (e.shiftKey) return s.itemId ? null : 'box';
  return s.itemId && s.inMulti ? 'drag' : null;
}

// Birakis farki: farenin iki harita konumu arasi (derece). Grup +-85 enlemde kalir (clampMoveDelta), boylam dunya
// sarmasiyla kisalir (worldDelta; sunucu da sarar), 6 ondalik. Fark sifirsa null (islem gonderilmez).
export function dragDelta(items, start, end) {
  if (!start || !end) return null;
  const bounds = groupBounds(items);
  const c = clampMoveDelta(bounds, end.lng - start.lng, end.lat - start.lat);
  const dLng = round6(worldDelta(bounds, c.dLng));
  const dLat = round6(c.dLat);
  if (!Number.isFinite(dLng) || !Number.isFinite(dLat)) return null;
  if (!dLng && !dLat) return null;
  return { dLng: dLng || 0, dLat: dLat || 0 };
}

// SPEC-v33 3.5: sunucunun items:move ile yazacagi geometriler (server/items-multi.js ile ayni hesap: grup dunya
// sarmasiyla birlikte kayar). Doner: [[id, geometry]]
export function movedGeometries(items, delta) {
  if (!delta || !Array.isArray(items) || !items.length) return [];
  const dl = worldDelta(groupBounds(items), delta.dLng);
  return items.filter((it) => it && it.geometry).map((it) => [it.id, moveGeometry(it.geometry, dl, delta.dLat)]);
}

// Noktalari en fazla max taneye seyreltir (esit adim; ilk ve son korunur)
export function thinPoints(pts, max = GHOST_MAX_POINTS) {
  if (!Array.isArray(pts) || pts.length <= max || max < 2) return Array.isArray(pts) ? pts : [];
  const out = [];
  const step = (pts.length - 1) / (max - 1);
  for (let i = 0; i < max; i++) out.push(pts[Math.round(i * step)]);
  return out;
}

function isPos(c) { return Array.isArray(c) && typeof c[0] === 'number' && typeof c[1] === 'number'; }

// Koordinat agacindaki dizileri (halka ya da cizgi) toplar
function lineLists(c, out = []) {
  if (!Array.isArray(c) || !c.length) return out;
  if (isPos(c[0])) { out.push(c); return out; }
  for (const x of c) lineLists(x, out);
  return out;
}

const r1 = (x) => (Math.round(x * 10) / 10) || 0;

// Hayalet sekilleri. project([lng, lat]) -> { x, y } (katman pikseli). Doner:
// [{ kind: 'dot', x, y } | { kind: 'ring', x, y, r } | { kind: 'path', d }]. Oge basina en fazla max nokta.
export function ghostShapes(items, project, max = GHOST_MAX_POINTS) {
  const out = [];
  for (const it of Array.isArray(items) ? items : []) {
    const g = it && it.geometry;
    if (!g || !Array.isArray(g.coordinates)) continue;
    if (g.type === 'Point') {
      if (!isPos(g.coordinates)) continue;
      const p = project(g.coordinates);
      out.push({ kind: 'dot', x: r1(p.x), y: r1(p.y) });
      if (it.type === 'circle') {
        const km = Number(it.radiusKm) || 1;
        const lat = Math.min(85, g.coordinates[1] + km / EARTH_KM_PER_DEG);
        const q = project([g.coordinates[0], lat]);
        out.push({ kind: 'ring', x: r1(p.x), y: r1(p.y), r: r1(Math.abs(p.y - q.y)) });
      }
      continue;
    }
    const lists = lineLists(g.coordinates);
    const total = lists.reduce((n, l) => n + l.length, 0);
    if (!total) continue;
    const closed = g.type === 'Polygon' || g.type === 'MultiPolygon';
    let d = '';
    for (const l of lists) {
      const share = Math.max(2, Math.floor((max * l.length) / total));
      const pts = thinPoints(l, share).map(project);
      d += pts.map((p, i) => `${i ? 'L' : 'M'}${r1(p.x)} ${r1(p.y)}`).join('') + (closed ? 'Z' : '');
    }
    out.push({ kind: 'path', d, closed });
  }
  return out;
}

// ---------------------------------------------------------------- denetleyici (sahte haritayla Node'da sinanir)

// deps: { map, store, container, win, doc, move(ids, delta) -> Promise<boolean>, toast(text, kind), announce(text),
//         itemAt(node) -> id|null, nodesOf(id) -> Element[], focus(), isTouch() -> bool, offlineText() -> string,
//         shiftOf(id) -> [dx, dy] | null ve spreadOf(ids) -> Map (v49 Y-1: yan yana acilmis ikonun ekran payi), seen(item) -> oge,
//         follow({ at: Map kimlik -> {x, y}, dx, dy } | null): hayaletin isaretleri nerede (v50; komutanlik baglari izler),
//         now() -> ms, raf(fn), pickBox(ids) -> bool (SPEC-v25 5.7: secim bekleyen kip kutuyu aldi mi) }
export function createMultiSelDrag(deps) {
  const { map, store, container } = deps;
  const now = deps.now || (() => Date.now());
  const raf = deps.raf || ((fn) => fn());
  let press = null; // { kind, start, startLL, active, blocked, cancelled, items, ids, ghost, box, faded, restoreDrag }
  let pending = false; // birakis islemi yolda
  let swallowUntil = 0;
  let swallowMenu = false; // sag tusla iptal edilen suruklemenin sag tik menusu bir kez yutulur (son dogrulama Y-2)
  let pane = null;
  let follow = null; // deps.follow'a giden son yer
  let boxZoomInitial = !!(map.boxZoom && map.boxZoom.enabled && map.boxZoom.enabled());
  let moveSamples = []; // hata ayiklama: mousemove basina islem suresi (ms), tarayici olcumu okur

  const pointOf = (e) => map.mouseEventToContainerPoint(e);
  const inMap = (node) => !!(node && container.contains && container.contains(node));

  function onUi(node) {
    return !!(node && node.closest && node.closest(UI_SELECTOR));
  }

  // Leaflet kutu yakinlastirmasi: Kriz Masasi + Sec araci (coklu secim acik) iken kapali, aksi halde ilk hali
  function syncBoxZoom() {
    const bz = map.boxZoom;
    if (!bz || !bz.enable || !bz.disable) return;
    const want = store.canMultiSelect() ? false : boxZoomInitial;
    const has = bz.enabled ? bz.enabled() : !want;
    if (want && !has) bz.enable();
    else if (!want && has) bz.disable();
  }

  function ghostPane() {
    if (pane) return pane;
    pane = (map.getPane && map.getPane(GHOST_PANE)) || (map.createPane ? map.createPane(GHOST_PANE) : null);
    if (pane) {
      pane.style.zIndex = String(GHOST_PANE_Z);
      pane.style.pointerEvents = 'none';
    }
    return pane;
  }

  // v49 Y-1: acilmis ikonlu grup. Tutulan ikon birakilan yerde dursun diye butun grup, onun simdiki payi ile grubun tek basina
  // alacagi pay arasindaki fark kadar kayar; hayalet de ikonlarin birakinca duracagi yerleri gosterir. Pay yoksa null
  function apartMove(p) {
    if (!deps.shiftOf || !p.ids.some((id) => deps.shiftOf(id))) return null;
    const alone = deps.spreadOf(p.ids);
    const a = deps.shiftOf(p.itemId) || [0, 0];
    const b = alone.get(p.itemId) || [0, 0];
    // fark ikonun kayitli yerinden olculur (farenin tuttugu nokta payi kadar uzakta, orada derece basina piksel baska)
    const held = p.items.find((it) => it.id === p.itemId);
    if (held.geometry.type === 'Point') {
      const [lng, lat] = held.geometry.coordinates;
      p.startLL = { lat, lng: lng + itemShiftAt(centerLngOf(map), held) };
      p.from = map.latLngToContainerPoint(p.startLL);
    }
    return { alone, dx: a[0] - b[0], dy: a[1] - b[1] };
  }

  function buildGhost(items, apart) {
    const host = ghostPane();
    if (!host || !deps.doc) return null;
    const project = ([lng, lat]) => map.latLngToLayerPoint({ lat, lng });
    const projectOf = (id) => {
      const own = apart.alone.get(id) || [0, 0];
      return (c) => { const q = project(c); return { x: q.x + apart.dx + own[0], y: q.y + apart.dy + own[1] }; };
    };
    // SPEC-v30: hayalet ogenin cizildigi dunya kopyasinda (render.js ile ayni kaydirma); birakis farki farenin iki konumundan
    // gelir, kopyadan bagimsizdir
    const c = centerLngOf(map);
    const drawnAt = items.map((it) => {
      const sh = it && it.geometry ? itemShiftAt(c, it) : 0;
      const dg = it && it.type === 'polygon' && it.geometry ? drawGeomOf(it.geometry) : (it && it.geometry); // kesik bicim dikissiz
      return sh || (it && dg !== it.geometry) ? { ...it, geometry: shiftGeometry(dg, sh) } : it;
    });
    follow = { at: new Map(drawnAt.filter((it) => it.geometry && it.geometry.type === 'Point')
      .map((it) => [it.id, (apart ? projectOf(it.id) : project)(it.geometry.coordinates)])), dx: 0, dy: 0 };
    const shapes = apart ? drawnAt.flatMap((it) => ghostShapes([it], projectOf(it.id))) : ghostShapes(drawnAt, project);
    const svg = deps.doc.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'zm-multi-ghost');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('width', '1');
    svg.setAttribute('height', '1');
    for (const s of shapes) {
      let n;
      if (s.kind === 'path') {
        n = deps.doc.createElementNS(SVG_NS, 'path');
        n.setAttribute('d', s.d);
        n.setAttribute('class', s.closed ? 'zm-multi-ghost-area' : 'zm-multi-ghost-line');
      } else {
        n = deps.doc.createElementNS(SVG_NS, 'circle');
        n.setAttribute('cx', String(s.x));
        n.setAttribute('cy', String(s.y));
        n.setAttribute('r', String(s.kind === 'dot' ? 6 : s.r));
        n.setAttribute('class', s.kind === 'dot' ? 'zm-multi-ghost-dot' : 'zm-multi-ghost-ring');
      }
      svg.appendChild(n);
    }
    host.appendChild(svg);
    return svg;
  }

  function fade(ids, on) {
    const out = [];
    for (const id of ids) {
      for (const n of deps.nodesOf(id) || []) {
        if (n && n.classList) { n.classList.toggle('zm-multi-moving', on); out.push(n); }
      }
    }
    return out;
  }

  function cleanup(p) {
    if (!p) return;
    if (p.ghost && p.ghost.parentNode) p.ghost.parentNode.removeChild(p.ghost);
    p.ghost = null;
    if (p.box && p.box.parentNode) p.box.parentNode.removeChild(p.box);
    p.box = null;
    if (p.faded) for (const n of p.faded) n.classList.toggle('zm-multi-moving', false);
    p.faded = null;
    if (follow) { follow = null; if (deps.follow) deps.follow(null); }
    if (container.classList) container.classList.remove('zm-multi-dragging', 'zm-boxsel-active');
    restoreDrag(p);
  }

  function restoreDrag(p) {
    if (p && p.restoreDrag && map.dragging && map.dragging.enable) map.dragging.enable();
    if (p) p.restoreDrag = false;
  }

  // Iptal (Esc, tekerlek, yakinlastirma, arac/rol degisimi). Etkin basmadan sonraki birakis tikini yine yutar.
  function cancel() {
    if (!press) return false;
    const p = press;
    const wasActive = p.active;
    cleanup(p);
    if (wasActive) { p.cancelled = true; return true; }
    press = null;
    return false;
  }

  // Haritadaki basista tarayicinin metin secimi ve yerel surukle-birak baslamasin; odak haritaya gecsin (varsayilan
  // engellenince tarayici odagi tasimaz). v16 duzeltme R3-1.
  function holdDefault(e) {
    if (e.preventDefault) e.preventDefault();
    // odak bilgisi olmayan belgede (sahte DOM) odaga dokunulmaz
    if (typeof deps.focus !== 'function' || !deps.doc || !('activeElement' in deps.doc)) return;
    const a = deps.doc.activeElement;
    if (!a || !(a === container || (container.contains && container.contains(a)))) deps.focus();
  }

  function onDown(e) {
    swallowUntil = 0;
    // iptal edilmis ama birakisi hic gelmemis basis (pencere disinda birakildi, R4-4): yeni basisi engellemesin
    if (press && press.cancelled && !pending) press = null;
    // etkin basis surerken baska tus (sag tus, R4-3): surukleme iptal; birakis tiki ve sag tik menusu yutulur
    if (press && e.button !== 0) {
      if (press.active) { cancel(); swallowMenu = true; if (e.preventDefault) e.preventDefault(); }
      return;
    }
    // menusu hic gelmemis eski iptal (sag tus pencere disinda birakildi): yeni basis bayragi sifirlar
    if (!press) swallowMenu = false;
    if (press || pending) return;
    if (!inMap(e.target) || !store.canMultiSelect()) return;
    const itemId = deps.itemAt(e.target);
    const st = {
      canMulti: true,
      touch: deps.isTouch(),
      onUi: onUi(e.target),
      itemId,
      inMulti: !!itemId && store.hasMulti() && store.isInMulti(itemId),
    };
    const kind = pressKind(e, st);
    if (!kind) {
      // Shift+tik ogede (toggleMulti): sayfa metni secilmesin (R3-1, R3-7)
      if (e.button === 0 && e.shiftKey && itemId && !st.touch && !st.onUi && !e.ctrlKey && !e.altKey && !e.metaKey) holdDefault(e);
      return;
    }
    const start = pointOf(e);
    press = { kind, itemId, start, startLL: map.containerPointToLatLng(start), active: false, restoreDrag: false };
    // metin secimi ve yerel surukleme baslamasin (Leaflet BoxZoom da boyle yapar)
    holdDefault(e);
    if (kind === 'drag' && map.dragging && map.dragging.enabled && map.dragging.enabled()) {
      // harita kaydirmasi baslamasin (yakalama evresinde Leaflet'in kendi mousedown'indan once)
      map.dragging.disable();
      press.restoreDrag = true;
    }
  }

  function activate(p) {
    p.active = true;
    if (p.kind === 'box') {
      const el = deps.doc ? deps.doc.createElement('div') : null;
      if (el) {
        el.className = 'zm-boxsel';
        el.setAttribute('aria-hidden', 'true');
        container.appendChild(el);
      }
      p.box = el;
      if (container.classList) container.classList.add('zm-boxsel-active');
      return;
    }
    if (!store.connected) {
      // baglanti yok: surukleme baslamaz ve nedeni soylenir; birakis tiki yine yutulur
      p.blocked = true;
      deps.toast(deps.offlineText(), 'warn');
      restoreDrag(p);
      return;
    }
    const v = store.view();
    p.ids = store.selectedItemIds();
    p.items = p.ids.map((id) => v.itemsById.get(id)).filter(Boolean);
    if (p.items.length < 2) { p.blocked = true; restoreDrag(p); return; }
    p.apart = apartMove(p);
    p.ghost = buildGhost(p.items, p.apart);
    p.faded = fade(p.ids, true);
    if (container.classList) container.classList.add('zm-multi-dragging');
  }

  function onMove(e) {
    const p = press;
    if (!p) return;
    if (e.buttons === 0) {
      // birakis pencere disinda kaldi. Iptal edilmis basis sessizce temizlenir (sonraki tik yutulmaz, R4-4)
      if (p.cancelled) { press = null; restoreDrag(p); return; }
      onUp(e);
      return;
    }
    if (p.cancelled) return;
    const t0 = deps.perf ? deps.perf() : 0;
    const pt = pointOf(e);
    if (!p.active) {
      if (!passedThreshold(p.start, pt)) return;
      activate(p);
    }
    if (p.blocked) return;
    const dx = pt.x - p.start.x;
    const dy = pt.y - p.start.y;
    if (p.kind === 'box') {
      if (p.box) {
        const r = boxRect(p.start, pt);
        p.box.style.left = `${r.left}px`;
        p.box.style.top = `${r.top}px`;
        p.box.style.width = `${r.width}px`;
        p.box.style.height = `${r.height}px`;
      }
    } else if (p.ghost) {
      p.ghost.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
      if (deps.follow) deps.follow(follow = { ...follow, dx, dy });
    }
    if (e.preventDefault) e.preventDefault();
    if (deps.perf) {
      moveSamples.push(deps.perf() - t0);
      if (moveSamples.length > 2000) moveSamples = moveSamples.slice(-1000);
    }
  }

  function finishBox(p, pt) {
    const box = boxDegrees(map, p.start, pt);
    const boxable = boxableItems(store.view(), (id) => store.isLayerShown(id));
    const found = itemsInBox(deps.seen ? boxable.map(deps.seen) : boxable, box); // acilmis ikon gorundugu yerden secilir
    cleanup(p);
    if (!found.length) return;
    if (deps.pickBox && deps.pickBox(found)) return;
    const r = store.selectMany(boxSelection(store.selectedItemIds(), found));
    if (r && r.capped) {
      const msg = cappedText();
      deps.toast(msg, 'warn');
      deps.announce(msg);
    }
  }

  async function finishDrag(p, pt) {
    if (p.blocked) { cleanup(p); return; }
    const v = store.view();
    // birakis aninda secimde kalanlar (bu arada silinen ya da kilitlenen oge secimden zaten dusmustur; iki ogeden
    // biri duserse secim tekliye iner ve hic tasinacak oge kalmaz)
    const ids = store.hasMulti() ? store.selectedItemIds().filter((id) => p.ids.includes(id)) : [];
    const items = ids.map((id) => v.itemsById.get(id)).filter(Boolean);
    // acilmis ikonu aldigi yere birakmak vazgecmektir
    if (p.apart && !passedThreshold(p.start, pt)) { cleanup(p); return; }
    const from = p.from || p.start;
    const endLL = map.containerPointToLatLng(p.apart ? { x: from.x + pt.x - p.start.x + p.apart.dx, y: from.y + pt.y - p.start.y + p.apart.dy } : pt);
    const delta = items.length >= 2 ? dragDelta(items, p.startLL, endLL) : null;
    // R2-3: surukleme surerken baska sekmede silinen ya da kilitlenen oge secimden duser; birakis sessiz kalmasin
    const lost = p.ids.length - items.length;
    if (!delta) {
      cleanup(p);
      if (lost > 0 && dragDelta(p.items, p.startLL, endLL)) {
        deps.toast(t('Taşıma yapılmadı: seçili öğeler bu sırada başka bir sekmede silindi ya da kilitlendi',
          'Nothing was moved: the selected items were deleted or locked in another tab meanwhile'), 'warn');
      }
      return;
    }
    restoreDrag(p);
    pending = true;
    // SPEC-v33 3.5: ogeler birakis karesinde yeni yerlerine konur (iyimser; store degismez), hayalet ve soluklastirma ayni
    // karede kalkar. Yama ayni yeri getirince is yok; ret ya da zaman asiminda ogeler eski yerine doner.
    let shown = null;
    if (deps.preview) {
      try { shown = deps.preview(movedGeometries(items, delta)); } catch { shown = null; }
      if (shown && !shown.length) shown = null; // cizili hicbiri yok: eski yol
    }
    if (shown) cleanup(p);
    else if (p.ghost && p.ghost.classList) p.ghost.classList.add('zm-multi-ghost-pending');
    let ok = false;
    try { ok = await deps.move(ids, delta); } catch { ok = false; }
    if (!ok && shown && deps.unpreview) deps.unpreview(shown);
    // iyimser yol yoksa (eski davranis): basari: yama yanittan once gelir; ogeler yeni yerde cizilince hayalet kalkar.
    // Ret ya da zaman asimi: ogeler eski yerinde kalir (sunucu hicbir sey yazmadi), hayalet kalkar, hata bildirimi guard'dan.
    if (shown) pending = false;
    else raf(() => { cleanup(p); pending = false; });
    if (ok && lost > 0) {
      deps.toast(t('{n} öğe bu sırada başka bir sekmede silindi ya da kilitlendi; kalanlar taşındı',
        lost === 1 ? '{n} item was deleted or locked in another tab meanwhile; the rest were moved'
          : '{n} items were deleted or locked in another tab meanwhile; the rest were moved', { n: lost }), 'warn');
    }
    if (ok) deps.focus();
  }

  function onUp(e) {
    const p = press;
    if (!p) return;
    // yalniz sol tusun birakisi (sag tus etkin basisi onDown'da iptal eder; R4-3)
    if (e.button > 0) return;
    press = null;
    if (p.cancelled) { swallowUntil = now() + CLICK_SWALLOW_MS; return; }
    if (!p.active) { restoreDrag(p); return; } // tik: bugunku yol
    swallowUntil = now() + CLICK_SWALLOW_MS;
    const pt = pointOf(e);
    if (p.kind === 'box') finishBox(p, pt);
    else finishDrag(p, pt);
  }

  function onKey(e) {
    if (!press || e.key !== 'Escape') return;
    const wasActive = cancel();
    if (wasActive) {
      // Esc yalniz suruklemeyi / kutuyu iptal eder; coklu secim (draw.js Esc dali) yerinde kalir
      if (e.preventDefault) e.preventDefault();
      if (e.stopImmediatePropagation) e.stopImmediatePropagation();
    }
  }

  function onWheel() { if (press) cancel(); }

  // Basis surerken (iptal edilmis olsa da) sag tik menusu acilmasin (R4-3). Windows'ta menu sag tusun birakisinda
  // gelir; sol tus once birakilmissa basis silinmistir, o yuzden sag tusla iptal bir kezlik yutma birakir (Y-2).
  function onContextMenu(e) {
    const owed = swallowMenu;
    swallowMenu = false;
    if (!press && !owed) return;
    if (e.preventDefault) e.preventDefault();
    if (e.stopImmediatePropagation) e.stopImmediatePropagation();
  }

  // Basis surerken haritada tarayicinin yerel surukle-birakmasi baslamasin: baslarsa klavye olaylari sayfaya gitmez,
  // Esc suruklemeyi iptal edemez (R3-1)
  function onDragStart(e) {
    if (!press || !inMap(e.target)) return;
    if (e.preventDefault) e.preventDefault();
  }

  function onClick(e) {
    if (!swallowUntil) return;
    const fresh = now() <= swallowUntil;
    swallowUntil = 0;
    if (!fresh || !inMap(e.target)) return;
    if (e.preventDefault) e.preventDefault();
    if (e.stopImmediatePropagation) e.stopImmediatePropagation();
  }

  return {
    onDown, onMove, onUp, onKey, onWheel, onClick, onContextMenu, onDragStart, cancel, syncBoxZoom,
    get state() { return press ? { kind: press.kind, active: press.active, blocked: !!press.blocked, cancelled: !!press.cancelled } : null; },
    get pending() { return pending; },
    takeSamples() { const s = moveSamples; moveSamples = []; return s; },
  };
}

// ---------------------------------------------------------------- baglama

let api = null;

export function initMultiSelDrag(c) {
  if (!c || !c.store) return; // baglamsiz cagri (iskelet sozlesme testi) hicbir sey yapmaz
  if (api || !c.map) return;
  const { map, store } = c;
  const container = map.getContainer();
  let lastPointer = '';
  const fine = () => {
    try { return window.matchMedia('(any-pointer: fine)').matches; } catch { return true; }
  };
  api = createMultiSelDrag({
    map, store, container, doc: document,
    move: async (ids, delta) => (await c.ui.guard(c.op('items:move', { ids, dLng: delta.dLng, dLat: delta.dLat }))) !== undefined,
    toast: (text, kind) => c.ui.toast(text, kind),
    announce: (text) => store.emit('multi:announce', text),
    itemAt: (node) => itemIdOfNode(node),
    nodesOf: (id) => itemNodes(id),
    preview: (moves) => previewMove(moves),
    unpreview: (ids) => revertPreview(ids),
    focus: () => focusMap(),
    isTouch: () => lastPointer === 'touch' || !fine(),
    offlineText: offlineWriteText,
    raf: (fn) => requestAnimationFrame(() => requestAnimationFrame(fn)),
    perf: () => performance.now(),
    pickBox,
    shiftOf: (id) => iconShift(id),
    spreadOf: (ids) => groupSpread(ids),
    seen: (item) => seenItem(item),
    follow: (d) => store.emit('items:drag', d),
  });
  // dokunma ve kalem basisi surukleme baslatmaz (pointerdown mousedown'dan once gelir)
  window.addEventListener('pointerdown', (e) => { lastPointer = e.pointerType || ''; }, true);
  window.addEventListener('mousedown', api.onDown, true);
  window.addEventListener('mousemove', api.onMove, true);
  window.addEventListener('mouseup', api.onUp, true);
  window.addEventListener('click', api.onClick, true);
  window.addEventListener('keydown', api.onKey, true);
  window.addEventListener('wheel', api.onWheel, { capture: true, passive: true });
  window.addEventListener('contextmenu', api.onContextMenu, true);
  window.addEventListener('dragstart', api.onDragStart, true);
  window.addEventListener('blur', () => api.cancel());
  map.on('zoomstart', () => api.cancel());
  for (const ev of ['tool', 'viewAs', 'presenting', 'change']) store.on(ev, () => api.syncBoxZoom());
  for (const ev of ['tool', 'viewAs', 'presenting']) store.on(ev, () => api.cancel());
  api.syncBoxZoom();
  // hata ayiklama ve tarayici olcumu: window.zorbyMultiDrag.takeSamples()
  window.zorbyMultiDrag = api;
}
