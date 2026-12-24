// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Secim bekleyen kiplerin ortak arayuzu (docs/SPEC-v25.md
// 7.4): ustte durum cubugu, Esc, tiklarin kipe dagitilmasi. Kip store.pick'tedir (store.setPick); tiklar render.js, draw.js ve
// countries-core.js'ten 'pick:item' ve 'pick:map' olarak gelir. Kol 3 'attach' ve 'place', kol 4 'attack' ve 'strike' kiplerini
// registerPickMode ile kaydeder. Halka (vurgulanan aday, baglama kipinde isaretliler), N gezinmesi ve "Listeden sec" de buradadir.
import { PICK_MODES } from './store.js';
import { shortcutsBlocked } from './draw.js';
import { fmtKm, itemTitle, seenLatLng } from './render.js';
import { inViewOrder, nextInOrder, bringIntoView } from './unit-actions.js';
import { t } from '/shared/i18n.js';
import { groupBounds } from '/shared/move.js';
import { haversineKm } from '/shared/strike.js';
import { nearLng } from './view-copy.js';
import { wrapLng } from './world-seam.js';

let ctx = null;
let store = null;
let bar = null;
let note = '';
let lastMode = '';
let cursor = null; // pickStep'in vurguladigi aday
let closeList = null; // acik "Listeden sec" penceresini kapatir
const modes = new Map();

// spec (hepsi istege bagli; p = store.pick):
//   text(p) -> cubuk metni            problem(p, id) -> '' ya da tikin neden gecersiz oldugu (kip acik kalir, cubuk yazar)
//   onItem(p, id, e)  gecerli oge tiki (verilmezse oge tiki onMap'e gider; e: { id, latlng, shiftKey })
//   onMap(p, latlng, e) bos harita ya da ulke tiki ('place' ve 'march')
//   onBox(p, ids)     Shift+surukle kutusu (multisel-drag.js pickBox cagirir)
//   onEnter(p, id)    Enter; id: pickStep'in vurguladigi aday ya da null
//   candidates(p) -> [itemId] pickStep ve "Listeden sec" adaylari
//   extra(p) -> [dugum] cubuktaki ek dugumler (sayac, gorunurluk secenegi, "Bagla")
export function registerPickMode(mode, spec) {
  if (!PICK_MODES.includes(mode) || !spec || typeof spec !== 'object') return;
  modes.set(mode, spec);
  pickRefresh();
}

const FAILED = Symbol('hata');
function call(p, name, ...args) {
  const spec = modes.get(p.mode);
  if (!spec || typeof spec[name] !== 'function') return undefined;
  try {
    return spec[name](p, ...args);
  } catch (e) {
    console.error(`[pick] ${p.mode} ${name}`, e);
    return FAILED;
  }
}
const has = (p, name) => !!modes.get(p.mode) && typeof modes.get(p.mode)[name] === 'function';

// ---------------------------------------------------------------- cubuk

function build() {
  const { el } = ctx.ui;
  bar = el('div.zm-pickbar', { role: 'status', hidden: true },
    el('span.zm-pickbar-text', {}),
    el('span.zm-pickbar-note', {}),
    el('span.zm-pickbar-extra', {}),
    el('button.btn.sm.zm-pickbar-list', { type: 'button', hidden: true, onclick: () => openPickList() }, t('Listeden seç', 'Pick from a list')),
    el('button.btn.sm.zm-pickbar-close', { type: 'button', title: t('Kipi kapat (Esc)', 'Close this mode (Esc)'), onclick: () => store.setPick(null) }, t('Kapat', 'Close')));
}

// Cubugu kipin guncel haliyle yeniden yazar (kipin kendi durumu degistiginde kol da cagirabilir)
export function pickRefresh() {
  if (!store) return;
  const p = store.pick;
  if (document.body && document.body.classList) document.body.classList.toggle('zm-pick-on', !!p); // telefonda alt sayfa iner (units.css)
  if (!p) { if (bar) bar.hidden = true; return; }
  if (!bar) build();
  if (!bar.isConnected) (document.getElementById('map-wrap') || document.body).append(bar);
  const [text, noteEl, extra, list] = bar.children;
  const words = call(p, 'text');
  text.textContent = typeof words === 'string' ? words : '';
  noteEl.textContent = note;
  const nodes = call(p, 'extra');
  extra.replaceChildren(...(Array.isArray(nodes) ? nodes.filter(Boolean) : []));
  list.hidden = !has(p, 'candidates') || !has(p, 'onItem');
  bar.hidden = false;
}

// Cubuga kisa neden ya da sonuc yazar (role="status"); gecerli tik ya da kip degisimi siler
export function pickNote(text) {
  note = typeof text === 'string' ? text : '';
  pickRefresh();
}

// ---------------------------------------------------------------- tiklar

// Doner: gecerli tik kipe verildi mi
function onItem(e) {
  const p = store.pick;
  if (!p || !e || typeof e.id !== 'string') return false;
  if (!has(p, 'onItem')) {
    if (has(p, 'onMap') && e.latlng) call(p, 'onMap', e.latlng, e);
    return false;
  }
  const why = call(p, 'problem', e.id);
  if (why === FAILED) return false;
  pickNote(why || '');
  if (why) return false;
  call(p, 'onItem', e.id, e);
  return true;
}

// Tiklanan yer kayda gider: dunya kopyasinda da ayni yerin -180..180 boylami (v49 H-8)
function onMap(e) {
  if (store.pick && e && e.latlng) call(store.pick, 'onMap', { lat: e.latlng.lat, lng: wrapLng(e.latlng.lng) }, e);
}

// Kutu secimi kipe verildi mi (multisel-drag.js; false ise bugunku secim)
export function pickBox(ids) {
  const p = store && store.pick;
  if (!p || !has(p, 'onBox')) return false;
  call(p, 'onBox', Array.isArray(ids) ? ids : []);
  return true;
}

// Enter (shortcuts.js): kipin kendi onayi (vurgulanan adayla); yoksa vurgulanan adaya tik. Doner: kip isledi mi
export function pickConfirm() {
  const p = store && store.pick;
  if (!p) return false;
  if (has(p, 'onEnter')) { call(p, 'onEnter', cursor); return true; }
  return cursor && has(p, 'onItem') ? onItem(tapOf(cursor)) : false;
}

// ---------------------------------------------------------------- adaylar, halka, gezinme

const pointOf = (id) => {
  const it = store.view().itemsById.get(id);
  const c = it && it.geometry && it.geometry.type === 'Point' ? it.geometry.coordinates : null;
  return c ? { x: c[0], y: c[1] } : null;
};
const tapOf = (id) => {
  const c = pointOf(id);
  return { id, latlng: c ? { lat: c.y, lng: c.x } : null, shiftKey: false };
};

// Kipin gecerli adaylari (gorunumde olan, noktasi olan, problem vermeyen)
function validCandidates(p) {
  const ids = has(p, 'candidates') ? call(p, 'candidates') : [];
  const checks = has(p, 'problem');
  return [...new Set(Array.isArray(ids) ? ids : [])].filter((id) => pointOf(id) && !(checks && call(p, 'problem', id)));
}

// Halkalar: vurgulanan aday ve baglama kipinde isaretliler. Isaretin ustunde, tiklanmaz; konum yamasinda ogeyle tasinir
const RING_PANE = 'zPickRing';
const rings = new Map(); // anahtar -> katman
function syncRings() {
  const want = new Map();
  const p = store.pick;
  if (p && p.mode === 'attach') for (const id of p.ids) want.set(`m:${id}`, id);
  if (p && cursor) want.set(`c:${cursor}`, cursor);
  for (const [k, layer] of rings) if (!want.has(k) || !pointOf(want.get(k))) { layer.remove(); rings.delete(k); }
  for (const [k, id] of want) {
    const c0 = pointOf(id);
    if (!c0 || typeof L === 'undefined' || typeof L.circleMarker !== 'function') continue;
    // SPEC-v30: halka isaretin cizildigi dunya kopyasinda (gorunum merkezine en yakin)
    const at = seenLatLng(id, L.latLng(c0.y, nearLng(ctx.map, c0.x))); // yan yana acilmis ikonun cevresinde
    const c = { x: at.lng, y: at.lat };
    const old = rings.get(k);
    if (old) { old.setLatLng([c.y, c.x]); continue; }
    if (!ctx.map.getPane(RING_PANE)) {
      const pane = ctx.map.createPane(RING_PANE);
      pane.style.zIndex = '640';
      pane.style.pointerEvents = 'none';
    }
    rings.set(k, L.circleMarker([c.y, c.x], {
      pane: RING_PANE, interactive: false, pmIgnore: true, radius: 26, fill: false, weight: k.startsWith('c:') ? 4 : 2,
      className: k.startsWith('c:') ? 'zm-pick-ring zm-pick-cursor' : 'zm-pick-ring',
    }).addTo(ctx.map));
  }
}

function setCursor(id) {
  cursor = id;
  syncRings();
}

// N / Shift+N: secimi degistirmeden adaylar arasinda vurgu gezdirir ve okur; once ekrandakiler, ekranda yoksa hepsi. dir: 1 ya da -1
export function pickStep(dir) {
  const p = store && store.pick;
  if (!p || !has(p, 'candidates')) return false;
  const items = validCandidates(p).map((id) => store.view().itemsById.get(id));
  const inView = inViewOrder(items, ctx.map.getBounds(), (id) => store.isLayerShown(id));
  const all = { getWest: () => -180, getEast: () => 180, getSouth: () => -90, getNorth: () => 90 };
  const order = inView.length ? inView : inViewOrder(items, all, (id) => store.isLayerShown(id));
  const c = cursor ? pointOf(cursor) : null;
  const id = nextInOrder(order, cursor ? [cursor] : [], dir < 0 ? -1 : 1, c);
  if (!id) return false;
  setCursor(id);
  bringIntoView(order.find((o) => o.id === id));
  pickNote(`${order.findIndex((o) => o.id === id) + 1} / ${order.length}: ${itemTitle(store.view().itemsById.get(id))}`);
  return true;
}

// ---------------------------------------------------------------- "Listeden sec"

const lower = (s) => String(s || '').toLocaleLowerCase(t('tr-TR', 'en-GB'));

// Uzaklik: kipin kimliklerinin ortasindan (saldiranlar), yoksa haritanin ortasindan
function listOrigin(p) {
  const v = store.view();
  const b = groupBounds((p.mode === 'attach' ? [v.itemsById.get(p.commandId)] : p.ids.map((id) => v.itemsById.get(id))).filter(Boolean));
  if (!b) { const c = ctx.map.getCenter(); return { lat: c.lat, lng: c.lng }; }
  return { lat: (b[1] + b[3]) / 2, lng: (b[0] + b[2]) / 2 };
}

// [{ id, name, party, partyOrder, km }] taraf sirasiyla, taraf icinde yakindan uzaga
function listRows(p) {
  const from = listOrigin(p);
  const factions = new Map((store.raw.factions || []).map((f) => [f.id, f]));
  const v = store.view();
  return validCandidates(p).map((id) => {
    const it = v.itemsById.get(id);
    const f = factions.get(it.factionId);
    const c = pointOf(id);
    return { id, name: itemTitle(it), party: f ? f.name || '' : t('Tarafı yok', 'No party'), partyOrder: f ? f.order || 0 : Infinity, km: haversineKm(from, { lat: c.y, lng: c.x }) };
  }).sort((a, b) => a.partyOrder - b.partyOrder || (a.party < b.party ? -1 : a.party > b.party ? 1 : 0) || a.km - b.km || (a.id < b.id ? -1 : 1));
}

// Aranir, taraf baslikli, uzaklik sirali liste. Satir haritadaki tikla ayni yoldan gecer; baglama kipinde liste acik kalir (tikler
// birikir). Doner: acildi mi
export function openPickList() {
  const p0 = store && store.pick;
  if (!p0 || closeList || !has(p0, 'candidates') || !has(p0, 'onItem')) return false;
  const { el } = ctx.ui;
  const search = el('input.input', { type: 'search', placeholder: t('Ara', 'Search'), 'aria-label': t('Listede ara', 'Search the list') });
  const host = el('div.zm-pick-list');
  const paint = () => {
    const p = store.pick;
    if (!p) return;
    const q = lower(search.value.trim());
    const rows = listRows(p).filter((r) => !q || lower(r.name).includes(q) || lower(r.party).includes(q));
    const nodes = [];
    let head = null;
    for (const r of rows) {
      if (r.party !== head) { head = r.party; nodes.push(el('h4.zm-pick-list-head', {}, r.party)); }
      nodes.push(el('button.btn.zm-pick-list-row', {
        type: 'button', dataset: { id: r.id }, 'aria-pressed': p.mode === 'attach' ? String(p.ids.includes(r.id)) : null,
        onclick: () => pickRow(r.id),
      }, el('span.zm-pick-list-name', {}, r.name), el('span.zm-pick-list-km', {}, fmtKm(r.km))));
    }
    const active = document.activeElement;
    const keep = active && host.contains(active) ? active.dataset.id : '';
    host.replaceChildren(...(nodes.length ? nodes : [el('p.muted', {}, t('Sonuç yok', 'No results'))]));
    const back = keep ? host.querySelector(`[data-id="${keep}"]`) : null;
    if (back) back.focus({ preventScroll: true });
  };
  const pickRow = (id) => {
    const p = store.pick;
    if (!p) return;
    // pencere once kapanir: kipin actigi pencere ustte kalsin
    if (p.mode !== 'attach') { closeList(); setCursor(id); onItem(tapOf(id)); return; }
    onItem(tapOf(id));
    paint();
  };
  search.addEventListener('input', paint);
  paint();
  const offPick = store.on('pick', (p) => { if (!p && closeList) closeList(); else if (p) paint(); });
  const offChange = store.on('change', (d) => { if (!d || !d.meta) paint(); });
  ctx.ui.modal({
    title: call(p0, 'text') || t('Listeden seç', 'Pick from a list'),
    body: el('div.zm-pick-list-wrap', {}, search, host),
    actions: [{ label: t('Kapat', 'Close'), value: null }],
    extraClass: 'zm-pick-list-modal',
    onOpen: ({ close }) => { closeList = () => close(null); },
  }).then(() => { closeList = null; offPick(); offChange(); });
  return true;
}

// ---------------------------------------------------------------- klavye (8.9: acik menu ve pencere once; pick, coklu ekleme, arac, secim)

function onKeyCapture(e) {
  if (!store || !store.pick || e.key !== 'Escape' || e.defaultPrevented) return;
  if (document.querySelector('.menu-pop, .zm-cmenu, .modal-backdrop')) return;
  if (!(bar && bar.contains(e.target)) && shortcutsBlocked(e)) return;
  store.setPick(null);
  e.preventDefault();
  e.stopImmediatePropagation();
}

export function initPick(c) {
  if (!c || !c.store || ctx) return; // baglamsiz ve ikinci cagri hicbir sey yapmaz
  ctx = c;
  store = c.store;
  store.on('pick', (p) => {
    const mode = p ? p.mode : '';
    if (mode !== lastMode) { note = ''; cursor = null; }
    lastMode = mode;
    syncRings();
    pickRefresh();
  });
  store.on('change', (d) => {
    if (!store.pick || (d && d.meta)) return;
    if (cursor && !pointOf(cursor)) { cursor = null; note = ''; pickRefresh(); }
    syncRings();
  });
  store.on('pick:item', onItem);
  store.on('pick:map', onMap);
  // SPEC-v30: gorunum 180'i asinca halka isaretle birlikte yeni kopyaya gecer
  if (c.map && typeof c.map.on === 'function') c.map.on('moveend', () => { if (rings.size) syncRings(); });
  store.on('markers:spread', () => { if (rings.size) syncRings(); });
  document.addEventListener('keydown', onKeyCapture, true);
  pickRefresh();
}
