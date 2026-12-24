// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Bag cizgileri, notr halka ve seviye rozeti
// (docs/SPEC-v25.md 5.11, 5.12). Cizgi ve halka zCommand bolmesinde: isaretlerin altinda, tiklamaz. Rozet zCommandBadge bolmesinde:
// isaretlerin ustunde (K2, gecis 2: kalabalikta komsu ikonun altinda kayboluyordu), tiklamaz; render.js cakisma cozumunde sabit engel. Cizgiler tek cok parcali polyline'dir ve
// geometriden kurulur (render.js'in ekran disi ayiklamasi etkilemez); imza degismedikce yeniden cizilmez, harita hareketinde bu modul
// is yapmaz (SPEC-v30: yalniz moveend'de imza denetimi; uclar ogelerin cizildigi dunya kopyasinda, view-copy.js, kopya degisince
// yeniden cizilir). Veri yalniz command-model.js: masada ham ogeler, delegede ve "Gozuyle bak"ta gorunumun komutanlik listesi.
// Ikon suruklenirken (v50) ona bagli cizgi ve halka bir tuvale, karede en cok bir kez onunla gider; kalani yerinde durur.
// Sunumda cizilmez; yazdirmada ve catisma animasyonunda bolme CSS ile gizlenir (command.css).
import { store } from './store.js';
import { commandModel, commandMembers, commandNode, commandOf, factionsSorted, levelShort, partyLabel } from './command-model.js';
import { drawnAt, geomToLatLngs, fortOf, iconShift, predictedGeometry, seenLatLng } from './render.js';
import { renderIcon } from './icons.js';
import { t } from '/shared/i18n.js';
import { itemShift } from './view-copy.js';

export const COMMAND_PANE = 'zCommand';
const COMMAND_PANE_Z = 580;
export const BADGE_PANE = 'zCommandBadge';
const BADGE_PANE_Z = 610; // isaretlerin (600) ustu, oge adlarinin (620) alti
const LS_KEY = 'zorby.commandLinks';
const RING_PX = 5; // halka ikonun kenarindan bu kadar tasar
const RING_STROKE = 2;

let ctx = null;
let map = null;
let lineLayer = null;
let ringLayers = [];
const badges = new Map(); // komutanlik -> { marker, tag, sig, at }
let lastLine = '';
let lastRing = '';

// ---------------------------------------------------------------- tercih (yalniz bu tarayici)

function readPrefs() {
  try {
    const v = JSON.parse(localStorage.getItem(LS_KEY) || 'null');
    return { all: !!(v && v.all === true), off: v && Array.isArray(v.off) ? v.off.filter((x) => typeof x === 'string').slice(0, 200) : [] };
  } catch { return { all: false, off: [] }; }
}
let prefs = readPrefs();
function savePrefs() {
  try { localStorage.setItem(LS_KEY, JSON.stringify(prefs)); } catch { /* yerel depo kapali */ }
}

export const linksAllOn = () => prefs.all;
export const partyLinksOn = (factionId) => !prefs.off.includes(factionId || '');

// Y: butun bag cizgilerini ac, kapa. Doner: acik mi
export function toggleLinks() {
  if (store.isPresenting()) return false;
  prefs = { ...prefs, all: !prefs.all };
  savePrefs();
  redraw();
  store.emit('commandLinks', prefs.all);
  if (ctx && ctx.ui) {
    ctx.ui.toast(!commandModel().nodes.size ? t('Henüz komutanlık yok; çizilecek bağ yok.', 'There are no commands yet; there are no links to draw.')
      : prefs.all ? t('Bütün bağ çizgileri açık', 'All link lines are on') : t('Bağ çizgileri yalnız seçili komutanlıkta', 'Link lines are shown only for the selected command'), 'info', 2500);
  }
  return prefs.all;
}

// Masada taraf basina suzgec ("hepsi" acikken)
export function setPartyLinks(factionId, on) {
  const key = factionId || '';
  prefs = { ...prefs, off: on ? prefs.off.filter((x) => x !== key) : [...new Set([...prefs.off, key])] };
  savePrefs();
  redraw();
  store.emit('commandLinks', prefs.all);
}

// popupMenu satirlari: hepsi anahtari ve masada taraf satirlari
export function linkMenuRows() {
  const { nodes, desk } = commandModel();
  const used = new Set([...nodes.values()].map((n) => n.factionId || ''));
  const parties = desk ? [...factionsSorted().map((f) => f.id).filter((id) => used.has(id)), ...(used.has('') ? [''] : [])] : [];
  return [
    { label: t('Bütün bağ çizgileri (Y)', 'All link lines (Y)'), checked: prefs.all, onClick: () => toggleLinks() },
    ...(parties.length > 1 ? [{ section: t('Hepsi açıkken gösterilen taraflar', 'Parties shown when all are on') },
      ...parties.map((id) => ({ label: partyLabel(id), checked: partyLinksOn(id), disabled: !prefs.all, onClick: () => setPartyLinks(id, !partyLinksOn(id)) }))] : []),
  ];
}

// ---------------------------------------------------------------- ne cizilir

// Secimin vurgusu: komutanlikta butun alt agac, birlikte kendisinden ust komutanligina. { links: Map cocuk -> ust, rings: Set }
export function highlightOf(ids) {
  const links = new Map();
  const rings = new Set();
  const { parentOf } = commandModel();
  for (const id of ids) {
    if (commandNode(id)) {
      const members = commandMembers(id);
      for (const x of members) { links.set(x, parentOf.get(x)); rings.add(x); }
      if (members.length) rings.add(id);
    } else if (commandOf(id)) {
      links.set(id, commandOf(id));
      rings.add(id);
      rings.add(commandOf(id));
    }
  }
  return { links, rings };
}

// Cizilecek butun baglar ve halkalar (saf; sinanir)
export function linkPlan() {
  const { nodes, parentOf, desk } = commandModel();
  if (!nodes.size || store.isPresenting()) return { links: new Map(), rings: new Set() };
  const out = highlightOf(store.selectedItemIds());
  // "Birlik bagla" kipinde isaretliler halkayla (5.7)
  if (store.pick && store.pick.mode === 'attach') for (const id of [store.pick.commandId, ...store.pick.ids]) out.rings.add(id);
  if (prefs.all) {
    for (const [child, up] of parentOf) {
      if (desk && !partyLinksOn((nodes.get(up) || {}).factionId)) continue;
      out.links.set(child, up);
    }
  }
  return out;
}

// ---- surukleme (v50): elde tutulan ikonlarin ekrandaki yeri
const held = new Map(); // tek isaret: kimlik -> { ll, end } ('item:drag'; end: birakilinca kayitli yeri, yanki gelince degisir)
let group = null; // birlikte surukleme: { at: Map kimlik -> {x, y} (hayaletin katman pikseli), dx, dy } ('items:drag')
// Eldekilere bagli cizimler: links [[cocuk, ust, cocugun yeri, ustun yeri]] (katman pikseli; null: elde), rings [[kimlik, cap]]
const NOTHING = { links: [], rings: [], badges: [] };
let movingPlan = NOTHING;
let canvas = null; // yuzlerce cizgi her karede SVG olarak boyanmasin: suruklerken var, birakinca kalkar
let frame = 0;
const inGroup = (id) => !!group && group.at.has(id);
const isHeld = (id) => held.has(id) || inGroup(id);
function heldAt(id) {
  if (!inGroup(id)) return held.has(id) ? held.get(id).ll : null;
  const p = group.at.get(id);
  return map.layerPointToLatLng(L.point(p.x + group.dx, p.y + group.dy));
}
// Hayaletin yeri acilma payini tasir; tek isarette pay render.js'in o anki payidir (elde tasinirken yok)
const shiftOf = (id) => (inGroup(id) ? null : iconShift(id));

const shown = (it) => !!it && it.geometry && it.geometry.type === 'Point' && store.isLayerShown(it.layerId);
// SPEC-v30: isaret render.js ile ayni kurala gore gorunum merkezine en yakin dunya kopyasinda cizilir; bag ve halka da orada
// SPEC-v33 3.5: coklu tasimanin iyimser tahmini suruyorsa isaretin tahmin edilen yeri (render.js predictedGeometry)
const placed = (it) => {
  const g = predictedGeometry(it.id);
  return g ? { ...it, geometry: g } : it;
};
const at = (it0) => {
  const h = heldAt(it0.id);
  if (h) return h;
  const it = placed(it0);
  const s = map ? itemShift(map, it) : 0;
  const ll = geomToLatLngs(it.geometry);
  return s ? L.latLng(ll.lat, ll.lng + s) : ll;
};
const key = (it0) => {
  const h = heldAt(it0.id);
  if (h) return `${it0.id}!${h.lng},${h.lat}`;
  const it = placed(it0);
  const s = map ? itemShift(map, it) : 0;
  return `${it.id}@${it.geometry.coordinates[0]},${it.geometry.coordinates[1]}${s ? `~${s}` : ''}`;
};

// Bag ucu ve halka ikonun gorundugu yerde (v49: yan yana acilmis birlikler). Pay pikseldir: anahtar yakinligi da tasir
const seen = (it) => (inGroup(it.id) ? at(it) : seenLatLng(it.id, at(it)));
const seenKey = (it) => {
  const s = shiftOf(it.id);
  return s ? `${key(it)}^${s}z${map.getZoom()}` : key(it);
};

// ---------------------------------------------------------------- cizim

const common = { pane: COMMAND_PANE, interactive: false, pmIgnore: true, snapIgnore: true, noClip: true, smoothFactor: 0, fill: false };

function drawLines(v, links) {
  const parts = [];
  const sig = [];
  for (const [child, up] of links) {
    const a = v.itemsById.get(child);
    const b = v.itemsById.get(up);
    if (!shown(a) || !shown(b)) continue;
    parts.push([seen(a), seen(b)]);
    sig.push(`${seenKey(a)}>${seenKey(b)}`);
  }
  const s = sig.join('|');
  if (s === lastLine) return;
  lastLine = s;
  if (!parts.length) { if (lineLayer) { lineLayer.remove(); lineLayer = null; } return; }
  if (lineLayer) { lineLayer.setLatLngs(parts); return; }
  lineLayer = L.polyline(parts, { ...common, className: 'zm-cmd-line', color: '#64748b', weight: 2, opacity: 0.9, lineCap: 'round', lineJoin: 'round' }).addTo(map);
}

// Notr halka: ayni captaki butun ikonlar iki cok parcali polyline (sifir uzunluklu parcalar yuvarlak ucla daire olur)
function drawRings(v, rings) {
  const bySize = new Map();
  const sig = [];
  for (const id of rings) {
    const it = v.itemsById.get(id);
    if (!shown(it) || it.type !== 'marker') continue;
    const size = sizeOf(it);
    if (!bySize.has(size)) bySize.set(size, []);
    const ll = seen(it);
    bySize.get(size).push([ll, ll]);
    sig.push(`${seenKey(it)}:${size}`);
  }
  const s = sig.join('|');
  if (s === lastRing) return;
  lastRing = s;
  for (const l of ringLayers) l.remove();
  ringLayers = [];
  for (const [size, parts] of bySize) {
    for (const [cls, weight, color] of [['zm-cmd-ring', size, '#1f2937'], ['zm-cmd-ring-in', size - RING_STROKE * 2, '#ffffff']]) {
      ringLayers.push(L.polyline(parts, { ...common, className: cls, color, weight, opacity: 1, lineCap: 'round' }).addTo(map));
    }
  }
  // cizgi halkalarin ustunde dursun
  if (lineLayer && typeof lineLayer.bringToFront === 'function') lineLayer.bringToFront();
}

// Rozet ikonun sag altinda, tahkimat rozetinin disinda, adin ustunde (5.12). Doner: [sol, ust] kayma
export function badgeOffset(item) {
  const r = renderIcon(item.icon, { status: item.status });
  return [r.w - r.ax + (fortOf(item) ? 12 : 3), r.h - r.ay - 15];
}

function drawBadges(v) {
  const want = new Map();
  if (!store.isPresenting()) {
    for (const n of commandModel().nodes.values()) {
      const it = v.itemsById.get(n.id);
      if (shown(it)) want.set(n.id, [it, n]);
    }
  }
  for (const [id, b] of badges) if (!want.has(id)) { b.marker.remove(); badges.delete(id); }
  for (const [id, [it, n]] of want) {
    const [x, y] = badgeOffset(it);
    const text = levelShort(n);
    const sig = `${x},${y}|${text}`;
    const had = badges.get(id);
    if (had && had.sig === sig) { moveBadge(had, it); continue; }
    if (had) had.marker.remove();
    const marker = L.marker(at(it), {
      pane: BADGE_PANE, interactive: false, keyboard: false, pmIgnore: true, snapIgnore: true,
      icon: L.divIcon({ className: 'zm-cmd-badge-icon', html: '', iconSize: [0, 0] }),
    }).addTo(map);
    const node = marker.getElement && marker.getElement();
    let tag = null;
    if (node) {
      tag = document.createElement('span');
      tag.className = 'zm-cmd-badge';
      tag.textContent = text;
      tag.dataset.id = id; // cakisma cozumunde sahibi (kendi adi ve rozetiyle cakismaz)
      tag.style.transform = `translate(${x}px, ${y}px)`;
      node.setAttribute('aria-hidden', 'true'); // agac ve panel okur
      node.append(tag);
    }
    const b = { marker, tag, sig, at: key(it) };
    badges.set(id, b);
    moveBadge(b, it);
  }
}

function moveBadge(b, it) {
  const k = key(it);
  if (b.at !== k) { b.at = k; b.marker.setLatLng(at(it)); }
  if (!b.tag) return;
  const s = shiftOf(it.id); // sonraki degisimini render.js yazar; birlikte suruklenende yazmaz (held)
  b.tag.style.translate = s ? `${s[0]}px ${s[1]}px` : '';
  if (inGroup(it.id)) b.tag.dataset.held = '1'; else delete b.tag.dataset.held;
}

const sizeOf = (it) => { const r = renderIcon(it.icon, { status: it.status }); return Math.max(r.w, r.h) + RING_PX * 2; };
const spotOf = (id, it = store.view().itemsById.get(id)) => map.latLngToLayerPoint(inGroup(id) ? heldAt(id) : seen(it));

function paintMoving() {
  const { links, rings } = movingPlan;
  if (!links.length && !rings.length) { if (canvas) canvas.remove(); canvas = null; return; }
  if (!canvas) {
    canvas = document.createElement('canvas');
    canvas.className = 'zm-cmd-drag';
    map.getPane(COMMAND_PANE).append(canvas);
  }
  const { x: w, y: h } = map.getSize();
  const k = globalThis.devicePixelRatio || 1;
  const o = map.containerPointToLayerPoint([0, 0]);
  if (canvas.width !== Math.round(w * k) || canvas.height !== Math.round(h * k)) {
    Object.assign(canvas, { width: Math.round(w * k), height: Math.round(h * k) });
    Object.assign(canvas.style, { width: `${w}px`, height: `${h}px` });
  }
  canvas.style.transform = `translate(${o.x}px, ${o.y}px)`;
  const g = canvas.getContext('2d');
  if (!g) return;
  g.setTransform(k, 0, 0, k, -o.x * k, -o.y * k);
  g.clearRect(o.x, o.y, w, h);
  const spots = new Map();
  const spot = (id) => { if (!spots.has(id)) spots.set(id, spotOf(id)); return spots.get(id); };
  // hayalette ikon yoktur: halkanin ici bos beyaz kalmasin
  for (const [cut, color] of [[0, '#1f2937'], [RING_STROKE, '#ffffff'], ...(group ? [[RING_PX, '#64748b']] : [])]) {
    g.fillStyle = color;
    g.beginPath();
    for (const [id, size] of rings) { const p = spot(id); g.moveTo(p.x + size / 2 - cut, p.y); g.arc(p.x, p.y, size / 2 - cut, 0, Math.PI * 2); }
    g.fill();
  }
  Object.assign(g, { strokeStyle: '#64748b', globalAlpha: 0.9, lineWidth: 2, lineCap: 'round' });
  g.beginPath();
  for (const [a, b, pa, pb] of links) { const p = pa || spot(a); const q = pb || spot(b); g.moveTo(p.x, p.y); g.lineTo(q.x, q.y); }
  g.stroke();
  g.globalAlpha = 1;
}

// Eldekilere bagli olanlari plandan ayirir
function splitMoving(v, plan) {
  if (!held.size && !group) { movingPlan = NOTHING; return; }
  const item = (id) => { const it = v.itemsById.get(id); return shown(it) ? it : null; };
  movingPlan = { links: [], rings: [], badges: [] };
  for (const [a, b] of plan.links) {
    if (!isHeld(a) && !isHeld(b)) continue;
    plan.links.delete(a);
    if (item(a) && item(b)) movingPlan.links.push([a, b, isHeld(a) ? null : spotOf(a), isHeld(b) ? null : spotOf(b)]);
  }
  for (const id of plan.rings) {
    if (!isHeld(id)) continue;
    plan.rings.delete(id);
    if (item(id) && item(id).type === 'marker') movingPlan.rings.push([id, sizeOf(item(id))]);
  }
}

export function redraw() {
  if (!map) return;
  if (frame) { cancelAnimationFrame(frame); frame = 0; }
  const v = store.view();
  const plan = linkPlan();
  splitMoving(v, plan);
  drawRings(v, plan.rings);
  drawLines(v, plan.links);
  paintMoving();
  drawBadges(v);
  if (movingPlan !== NOTHING) movingPlan.badges = [...badges.keys()].filter(isHeld);
}

// Surukleme adimi: yalniz eldeki ikona bagli olanlar, bir sonraki karede
function follow() {
  if (frame || !(movingPlan.links.length || movingPlan.rings.length || movingPlan.badges.length)) return;
  frame = requestAnimationFrame(() => {
    frame = 0;
    const v = store.view();
    paintMoving();
    for (const id of movingPlan.badges) { const it = v.itemsById.get(id); if (it && badges.has(id)) moveBadge(badges.get(id), it); }
  });
}

const savedAt = (id) => { const it = store.view().itemsById.get(id); return it && it.geometry ? String(it.geometry.coordinates) : ''; };

function onItemDrag({ id, phase, lat, lng }) {
  if (phase === 'move') {
    const first = !held.has(id);
    held.set(id, { ll: L.latLng(lat, lng) });
    if (first) redraw(); else follow();
  } else if (phase === 'end') { // yanki (change) gelene kadar birakilan yerde
    if (held.has(id)) held.get(id).end = savedAt(id);
  } else if (held.delete(id)) redraw(); // vazgecildi ya da sunucu reddetti
}

// Birakilmis isaret, yanki gelince (kayitli yeri degisince) kayitli yerinden cizilir
function letGo() {
  for (const [id, h] of held) if (h.end !== undefined && savedAt(id) !== h.end) held.delete(id);
}
// Harita yanki gelmeden kayarsa ikonun o anki yerinde kalir (180'i asinca render.js ikonu oteki dunya kopyasina tasir)
function followReleased() {
  for (const [id, h] of held) {
    const ll = h.end === undefined ? null : drawnAt(id);
    if (ll) h.ll = ll;
  }
}

function onGroupDrag(d) {
  const first = !group;
  if (!d && first) return;
  group = d;
  if (first || !d) redraw(); else follow();
}

// Komutanlik yokken her yamada is yok: yalniz ilgili yamada
export function linksTouched(d) {
  if (!d || d.full) return true;
  if (d.meta) return false;
  const it = d.items || {};
  return !!(d.commands || d.layers || d.war || d.preview || d.profiles || (it.upsert && it.upsert.length) || (it.remove && it.remove.length));
}

export function initCommandLinks(c) {
  if (!c || !c.map || typeof c.map.getPane !== 'function' || map) return; // baglamsiz ve ikinci cagri hicbir sey yapmaz
  ctx = c;
  map = c.map;
  for (const [name, z] of [[COMMAND_PANE, COMMAND_PANE_Z], [BADGE_PANE, BADGE_PANE_Z]]) {
    if (map.getPane(name)) continue;
    const pane = map.createPane(name);
    pane.style.zIndex = String(z);
    pane.style.pointerEvents = 'none';
  }
  store.on('change', (d) => { letGo(); if (linksTouched(d)) redraw(); });
  store.on('item:drag', onItemDrag);
  store.on('items:drag', onGroupDrag);
  for (const ev of ['selection', 'multiSelection', 'layerToggle', 'viewAs', 'preview', 'presenting', 'pick', 'items:predicted', 'markers:spread']) store.on(ev, () => redraw());
  // SPEC-v30: gorunum 180'i asinca uclar yeni kopyaya gecer (imza ayniysa is yok)
  if (typeof map.on === 'function') map.on('moveend', () => { followReleased(); redraw(); });
  redraw();
}
