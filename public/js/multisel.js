// Zorby Map: kurgusal Model BM kriz haritasi. Haritada coklu secim (SPEC-v16 3.1, kol A1). Zararsiz arayuz kodu.
// Shift+tik (render.js 'multi:toggle' yayar), sag tik "Secime ekle / Secimden cikar" (registerMenuRows; dokunmatikte
// uzun basma ayni menuyu acar, contextmenu.js kendi zamanlayicisiyla), klavye (Delete onayli, Ctrl+C, Ctrl+X; Esc
// draw.js'te) ve toplu eylemler (kaydir, sil, kes, kopyala, katmana tasi). Secim kumesi store.js'tedir (selectMany,
// toggleMulti); burada yalniz Kriz Masasi icin calisir (store.canMultiSelect). Panel public/js/panels/multisel-panel.js.
import { t, pick } from '/shared/i18n.js';
import { normalizeVisibility } from '/shared/schema.js';
import { canSeeEntity, isAdmin } from '/shared/visibility.js';
import { NUDGE_PX, MULTI_MAX, UNDO_STEP_BYTES, groupBounds, clampMoveDelta, deleteStepBytes, round6 } from '/shared/move.js';
import { haversineKm } from '/shared/strike.js';
import { registerMenuRows } from './contextmenu.js';
import { copyItems, shortcutsBlocked, shortcutLetter } from './draw.js';
import { itemTitle } from './render.js';
import { landRows, landChoice, deleteWithLand, landBackText } from './countries-state.js';
import { offlineWriteText } from './offline.js';
import { modLabel } from './modkey.js';

let ctx = null;
let store = null;

// Silme onayinda adlari gosterilen oge sayisi
export const DELETE_NAMES_SHOWN = 5;
// Bu boyu (UTF-8 bayt) asan secimin silinmesi geri alma sirasina sigmaz (sunucu adim tavani 8 MB; K-2)
export const DELETE_UNDO_LIMIT_BYTES = 6 * 1024 * 1024;

// ---------------------------------------------------------------- saf yardimcilar (Node testinde dogrudan sinanir)

function utf8Length(str) {
  if (typeof TextEncoder === 'function') return new TextEncoder().encode(str).length;
  return unescape(encodeURIComponent(str)).length;
}

export function jsonBytes(v) {
  try { return utf8Length(JSON.stringify(v)); } catch { return Infinity; }
}

// Silme onayinin metni ve dugmesi (SPEC-v16 3.1, K-2). items: secili ogeler (ham). Doner:
// { n, permanent, question, note, names, more, okLabel }
// Kalici sayilir: JSON boyu limitBytes'i (6 MB) asarsa YA DA sunucunun geri al olcusuyle (shared/move.js
// deleteStepBytes; JSON'un iki kati ve gorebilen taraf basina ek) adim tavanini asarsa. v16 duzeltme R1-1: ASCII
// agirlikli 4-6 MB secimde onay "geri getirebilirsiniz" diyor, sunucu adimi tooBig ile siraya almiyordu.
// viewerCount: komitedeki delege ve gozlemci sayisi (ust sinir). all: komitenin butun ham ogeleri (kopacak baglar da sayilir); links:
// silinen komutanliklara bagli olup secimde olmayanlarin cumlesi (SPEC-v25 5.15).
export function deletePlan(items, {
  limitBytes = DELETE_UNDO_LIMIT_BYTES, stepLimitBytes = UNDO_STEP_BYTES, viewerCount = 0, all = null,
  nameOf = (it) => pick(it, 'title'),
} = {}) {
  const list = Array.isArray(items) ? items.filter(Boolean) : [];
  const n = list.length;
  const permanent = jsonBytes(list) > limitBytes || deleteStepBytes(list, viewerCount, all) > stepLimitBytes;
  const detached = detachedCount(all, list.map((it) => it.id));
  const names = list.slice(0, DELETE_NAMES_SHOWN).map((it) => nameOf(it) || t('Adsız öğe', 'Untitled item'));
  const rest = Math.max(0, n - names.length);
  return {
    n,
    permanent,
    question: t('{n} öğe silinsin mi?', n === 1 ? 'Delete {n} item?' : 'Delete {n} items?', { n }),
    note: permanent
      ? t('Bu seçim geri alma sırasına sığmayacak kadar büyük; silme geri alınamaz.', 'This selection is too large for the undo history; the deletion cannot be undone.')
      : t('Geri al ({mod}Z) ile geri getirebilirsiniz.', 'You can bring them back with Undo ({mod}Z).', { mod: modLabel() }),
    links: detached > 0 ? t('{n} birliğin bağı kalkacak.', detached === 1 ? '{n} unit will be detached.' : '{n} units will be detached.', { n: detached }) : '',
    names,
    more: rest ? t('ve {n} öğe daha', rest === 1 ? 'and {n} more item' : 'and {n} more items', { n: rest }) : '',
    okLabel: permanent ? t('Kalıcı olarak sil', 'Delete permanently') : t('Sil', 'Delete'),
  };
}

// Silinecek komutanliklara bagli, kendisi silinmeyen ogelerin sayisi (SPEC-v25 5.15)
export function detachedCount(items, ids) {
  const gone = new Set(ids);
  let n = 0;
  for (const it of Array.isArray(items) ? items : []) if (it && it.commandId && gone.has(it.commandId) && !gone.has(it.id)) n++;
  return n;
}

// Katmana tasimada kitlesi genisleyecek oge sayisi (K-1). Gorunurluk gonderilmeyen tasimada oge yeni katmanin
// gorunurlugunu alir ('inherit'); bir delege ya da gozlemci tasimadan sonra gorup simdi goremiyorsa genisler.
// items: ham ogeler; layersById: Map; target: hedef katman (ham); profiles: butun profiller
export function widenedCount(items, layersById, target, profiles) {
  const viewers = (Array.isArray(profiles) ? profiles : []).filter((p) => p && !isAdmin(p));
  if (!target || !viewers.length) return 0;
  let n = 0;
  for (const it of Array.isArray(items) ? items : []) {
    if (!it || it.layerId === target.id) continue;
    const oldLayer = layersById.get(it.layerId) || null;
    const moved = { ...it, layerId: target.id, visibility: normalizeVisibility({ mode: 'inherit' }) };
    if (viewers.some((p) => canSeeEntity(p, moved, target) && !canSeeEntity(p, it, oldLayer))) n++;
  }
  return n;
}

// Kaydir: ekranda px piksel karsiligi derece (harita merkezinde olculur). dir: 'up' | 'down' | 'left' | 'right'.
// Doner: { dLng, dLat } ya da null (harita yoksa). Grup +-85 enlem icinde kalir (clampMoveDelta).
export function nudgeDelta(map, dir, items = [], px = NUDGE_PX) {
  if (!map || typeof map.getCenter !== 'function') return null;
  const off = { up: [0, -px], down: [0, px], left: [-px, 0], right: [px, 0] }[dir];
  if (!off) return null;
  const c = map.getCenter();
  const p = map.latLngToContainerPoint(c);
  const q = map.containerPointToLatLng({ x: p.x + off[0], y: p.y + off[1] });
  if (dir === 'left' || dir === 'right') return { dLng: round6(q.lng - c.lng), dLat: 0 };
  return { dLng: 0, dLat: round6(clampMoveDelta(groupBounds(items), 0, q.lat - c.lat).dLat) };
}

// ---------------------------------------------------------------- secim ve duyuru

// Ekran okuyucu duyurusu: panel (multisel-panel.js) 'multi:announce' dinler
function announce(text) { store.emit('multi:announce', text); }

function selectedItems() {
  const v = store.view();
  return store.selectedItemIds().map((id) => v.itemsById.get(id)).filter(Boolean);
}

function isLockedItem(id) {
  const v = store.view();
  const it = v.itemsById.get(id);
  const layer = it ? v.layersById.get(it.layerId) : null;
  return !!(layer && layer.locked);
}

// Shift+tik, sag tik satiri ve panel "Secimden cikar" ayni yoldan
export function toggleItem(id) {
  if (!store.canMultiSelect() || !store.view().itemsById.has(id)) return false;
  if (isLockedItem(id) && !store.selectedItemIds().includes(id)) {
    ctx.ui.toast(t('Kilitli katmandaki öğe seçime eklenmez', 'Items on a locked layer cannot be added to the selection'), 'warn');
    return false;
  }
  const r = store.toggleMulti(id);
  if (r && r.capped) {
    const msg = cappedText();
    ctx.ui.toast(msg, 'warn');
    announce(msg);
  }
  return true;
}

// Secim tavani metni (R4-9: sayi MULTI_MAX'ten; multisel-drag.js ve panels/layers.js de bunu kullanir)
export function cappedText() {
  return t('En fazla {n} öğe seçilebilir', 'At most {n} items can be selected', { n: MULTI_MAX });
}

// Odak haritaya (Esc, "Secimi temizle", silme sonrasi; K-17)
export function focusMap() {
  const c = ctx && ctx.map && ctx.map.getContainer ? ctx.map.getContainer() : null;
  if (!c) return;
  if (!c.hasAttribute('tabindex')) c.setAttribute('tabindex', '0');
  try { c.focus({ preventScroll: true }); } catch { /* odak verilemedi */ }
}

export function clearSelection({ focus = true } = {}) {
  if (store.hasMulti()) store.select(null);
  if (focus) focusMap();
}

// ---------------------------------------------------------------- toplu eylemler

function offline() {
  if (store.connected) return false;
  ctx.ui.toast(offlineWriteText(), 'warn');
  return true;
}

// SPEC-v25 8.5: kaydirma kuyrugu. Yoldaki islem bitmeden yenisi gitmez; ayni secime gelen basislarin farklari toplanip tek
// items:move olur (nudge: true, tek geri al adimi). Enlem siniri gonderim anindaki konumlara gore yeniden uygulanir.
const nudgeQueue = []; // { key, ids, dLng, dLat, done: [coz] }
let nudgeBusy = false;

// Kaydirilan yol (km): grubun ortasindan olculur
export function nudgeKm(items, dLng, dLat) {
  const b = groupBounds(items);
  if (!b) return 0;
  const from = { lat: (b[1] + b[3]) / 2, lng: (b[0] + b[2]) / 2 };
  return haversineKm(from, { lat: from.lat + dLat, lng: from.lng + dLng });
}

async function sendNudge(job) {
  const v = store.view();
  const items = job.ids.map((id) => v.itemsById.get(id)).filter(Boolean);
  if (!items.length) return false;
  const c = clampMoveDelta(groupBounds(items), job.dLng, job.dLat);
  const dLng = round6(c.dLng);
  const dLat = round6(c.dLat);
  if (!dLng && !dLat) return false;
  const km = nudgeKm(items, dLng, dLat);
  const r = await ctx.ui.guard(ctx.op('items:move', { ids: items.map((it) => it.id), dLng, dLat, nudge: true }));
  return r === undefined ? false : { n: items.length, km };
}

async function pumpNudges() {
  if (nudgeBusy) return;
  nudgeBusy = true;
  try {
    while (nudgeQueue.length) {
      const job = nudgeQueue.shift();
      let out = false;
      try { out = await sendNudge(job); } catch (e) { console.error('[multisel] kaydirma', e); }
      for (const fn of job.done) fn(out);
    }
  } finally {
    nudgeBusy = false;
  }
}

// Panel dugmeleri ve ok tuslari; tek ogede de calisir. Doner: Promise<{ n, km } | false> (km: o islemde kaydirilan toplam yol)
export function nudgeSelection(dir, { px = NUDGE_PX } = {}) {
  const ids = store.canMultiSelect() ? store.selectedItemIds().filter((id) => store.view().itemsById.has(id) && !isLockedItem(id)) : [];
  if (!ids.length || offline()) return Promise.resolve(false);
  const d = nudgeDelta(ctx.map, dir, selectedItems(), px);
  if (!d || (!d.dLng && !d.dLat)) return Promise.resolve(false);
  return new Promise((resolve) => {
    const key = ids.join(',');
    const last = nudgeQueue[nudgeQueue.length - 1];
    if (last && last.key === key) {
      last.dLng += d.dLng;
      last.dLat += d.dLat;
      last.done.push(resolve);
    } else {
      nudgeQueue.push({ key, ids, dLng: d.dLng, dLat: d.dLat, done: [resolve] });
    }
    pumpNudges();
  });
}

export function copySelection({ quiet = false } = {}) {
  const ids = store.selectedItemIds();
  if (!ids.length) return false;
  return copyItems(ids, { quiet });
}

function afterDelete(n) {
  if (store.hasMulti()) store.select(null);
  focusMap();
  announce(t('{n} öğe silindi', n === 1 ? '{n} item deleted' : '{n} items deleted', { n }));
}

// Siler. rows, land: secimdeki ulkeler ve pencerenin toprak secimi (SPEC-v47 A1): topragi doner ya da sahipsiz kalir, hepsi tek islem
async function removeItems(ids, { rows, land }, okText) {
  const n = ids.length;
  const back = rows.some((r) => r.homes.length) && !land.keep();
  let r;
  if (back) {
    const what = n > rows.length ? { tr: `${n} öğe`, en: `${n} items` } : null;
    r = await deleteWithLand(rows, { last: { kind: 'items:delete', ids }, what });
    if (r) ctx.ui.toast(`${okText}. ${landBackText(rows, r)}`, 'ok', 7000);
    else return false;
  } else {
    r = await ctx.ui.guard(ctx.op('items:delete', { ids }), okText);
    if (r === undefined) return false;
  }
  afterDelete(n);
  return true;
}
const rawsOf = (ids) => ids.map((id) => store.rawItem(id) || store.view().itemsById.get(id)).filter(Boolean);

// Kes: once panoya, sonra onaysiz silme (tekli kesme de onaysiz). Siniri baska ulkeden kesilmis ulke varsa topragi yine sorulur
export async function cutSelection() {
  const ids = store.selectedItemIds();
  if (ids.length < 2 || offline()) return false;
  if (!copyItems(ids, { quiet: true, cut: true })) return false;
  const rows = await landRows(rawsOf(ids));
  const land = landChoice(rows);
  if (land.cut && !(await askDelete(ids, { rows, land }, t('Kes', 'Cut')))) return false;
  const n = ids.length;
  return removeItems(ids, { rows, land }, t('{n} öğe kesildi, {mod}V ile yapıştırın', n === 1 ? '{n} item cut. Paste it with {mod}V' : '{n} items cut. Paste them with {mod}V', { n, mod: modLabel() }));
}

export async function deleteSelection() {
  const ids = store.selectedItemIds();
  if (ids.length < 2 || offline()) return false;
  const rows = await landRows(rawsOf(ids));
  const land = landChoice(rows);
  if (!(await askDelete(ids, { rows, land }))) return false;
  const n = ids.length;
  return removeItems(ids, { rows, land }, t('{n} öğe silindi', n === 1 ? '{n} item deleted' : '{n} items deleted', { n }));
}

// Silme onayi: adlar, geri alma, kopacak baglar ve secimdeki ulkelerin topragi. Doner: onaylandi mi
async function askDelete(ids, { land }, okLabel = '') {
  // sunucuyla ayni olcu icin ham ogeler (tam Kriz Masasi gorunumu) ve delege/gozlemci sayisi (R1-1)
  const raws = rawsOf(ids);
  const viewerCount = (store.raw.profiles || []).filter((p) => p && !isAdmin(p)).length;
  const plan = deletePlan(raws, { viewerCount, all: store.raw.items, nameOf: (it) => itemTitle(it) });
  const { el } = ctx.ui;
  const body = el('div.zm-msel-confirm', {},
    el('p', {}, plan.question),
    el('ul.zm-msel-names', {}, plan.names.map((name) => el('li', {}, name))),
    plan.more ? el('p.zm-msel-more', {}, plan.more) : null,
    plan.links ? el('p.zm-msel-note.zm-msel-links', {}, plan.links) : null,
    land.node,
    el(`p.zm-msel-note${plan.permanent ? '.zm-msel-warn' : ''}`, {}, plan.note));
  const ok = await ctx.ui.modal({
    title: t('Silme onayı', 'Confirm deletion'),
    body,
    actions: [{ label: t('Vazgeç', 'Cancel'), value: false }, { label: (!plan.permanent && okLabel) || plan.okLabel, value: true, kind: 'danger' }],
    // ilk odak Vazgec: Enter yanlislikla silmesin
    onOpen: ({ box }) => setTimeout(() => { const b = box.querySelector('.modal-foot .btn'); if (b) b.focus(); }, 0),
  });
  return ok === true;
}

// Katmana tasi (K-1): kitle genisleyecekse onay. Doner: true gonderildi, false vazgecildi ya da hata
export async function moveSelectionToLayer(layerId) {
  const ids = store.selectedItemIds();
  if (!ids.length || offline()) return false;
  const v = store.view();
  const target = store.rawLayer(layerId);
  if (!target || target.locked) return false;
  const items = selectedItems().filter((it) => it.layerId !== layerId);
  if (!items.length) return false;
  const n = widenedCount(items, v.layersById, target, store.raw.profiles);
  let keepVisibility = false;
  if (n > 0) {
    const choice = await ctx.ui.modal({
      title: t('Görünürlük', 'Visibility'),
      body: ctx.ui.el('p', {}, t('{n} öğe şu an göremeyen taraflara açılacak. Görünürlükleri korunsun mu?',
        n === 1 ? '{n} item will become visible to parties who cannot see it now. Keep its visibility?'
          : '{n} items will become visible to parties who cannot see them now. Keep their visibility?', { n })),
      actions: [
        { label: t('Vazgeç', 'Cancel'), value: null },
        { label: t('Katmanınkini kullan', 'Use the layer\'s'), value: 'layer' },
        { label: t('Görünürlüğü koru', 'Keep visibility'), value: 'keep', kind: 'primary' },
      ],
      onOpen: ({ box }) => setTimeout(() => { const b = box.querySelector('.modal-foot .btn.primary'); if (b) b.focus(); }, 0),
    });
    if (choice !== 'keep' && choice !== 'layer') return false;
    keepVisibility = choice === 'keep';
  }
  const payload = { ids: items.map((it) => it.id), patch: { layerId } };
  if (keepVisibility) payload.keepVisibility = true;
  const r = await ctx.ui.guard(ctx.op('items:bulkUpdate', payload));
  return r !== undefined;
}

// ---------------------------------------------------------------- klavye ve sag tik

function hasTextSelection() {
  const sel = typeof window.getSelection === 'function' ? window.getSelection() : null;
  return !!(sel && !sel.isCollapsed && String(sel).trim());
}

// Odak harita kabinda mi (v16 duzeltme R3-1, R3-6)
function focusInMap() {
  const c = ctx && ctx.map && ctx.map.getContainer ? ctx.map.getContainer() : null;
  const a = document.activeElement;
  return !!(c && a && (a === c || c.contains(a)));
}

// Ctrl+A (SPEC-v16 3.1: "Ctrl+A yok", yani hepsini secme eylemi yok). Odak haritadayken tarayicinin "butun sayfa
// metnini sec" davranisi da engellenir (R3-6): yoksa sonraki Ctrl+C ogeleri degil sayfa metnini kopyalar.
export function onSelectAllKey(e) {
  if (!store || !store.canMultiSelect() || shortcutsBlocked(e)) return;
  if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || shortcutLetter(e) !== 'a') return;
  if (focusInMap()) e.preventDefault();
}

export function onMultiKey(e) {
  if (!store || !store.hasMulti() || !store.canMultiSelect() || shortcutsBlocked(e)) return;
  const key = e.key;
  if (key === 'Delete' || key === 'Backspace') {
    e.preventDefault();
    if (!e.repeat) deleteSelection(); // draw.js ile ayni kural: basili tutulan tus silmez
    return;
  }
  const mod = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey;
  if (!mod) return;
  const letter = shortcutLetter(e);
  if (letter !== 'c' && letter !== 'x') return;
  // sayfada metin seciliyse tarayicinin kopyalamasi kalir; ama odak haritadaysa (Shift+tik ya da surukleme sonrasi)
  // kullanici ogeleri kastediyor (R3-1)
  if (hasTextSelection() && !focusInMap()) return;
  e.preventDefault();
  if (letter === 'c') copySelection();
  else cutSelection();
}

// Sag tik satiri. A-1: delege, taraf gozu, sunum ve Sec disi aracta hicbir satir (salt okunur oge menusu de bunu cagirir)
export function menuRows({ kind, id } = {}) {
  if (!store || !store.canMultiSelect()) return [];
  if (kind !== 'item' || !store.view().itemsById.has(id)) return [];
  const inSel = store.selectedItemIds().includes(id);
  if (!inSel && isLockedItem(id)) {
    return [{ sep: true }, {
      label: t('Seçime ekle (kilitli katman)', 'Add to selection (locked layer)'), icon: 'select', disabled: true,
    }];
  }
  return [{ sep: true }, {
    label: inSel ? t('Seçimden çıkar', 'Remove from selection') : t('Seçime ekle', 'Add to selection'),
    icon: 'select',
    onClick: () => toggleItem(id),
  }];
}

export function initMultiSel(c) {
  if (!c || !c.store) return; // baglamsiz cagri (iskelet sozlesme testi) hicbir sey yapmaz
  ctx = c;
  store = c.store;
  store.on('multi:toggle', (d) => { if (d && typeof d.id === 'string') toggleItem(d.id); });
  registerMenuRows(menuRows);
  document.addEventListener('keydown', onMultiKey);
  document.addEventListener('keydown', onSelectAllKey);
}
