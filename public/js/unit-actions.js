// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Birlik eylemleri kaydi, toplu secim ve gezinme
// (docs/SPEC-v25.md 7.1-7.3, 8.4, 12.2). Kollar dugmelerini registerUnitAction ile ekler: bol ve birlestir (burada), bagla ve kur
// (kol 3), saldir, vur ve gruba ata (kol 4). Dugmelerin yeri (birincil, yan) ve sirasi bilinen kimliklerde buradan gelir.
import { t } from '/shared/i18n.js';
import { store } from './store.js';
import { toast } from './ui.js';
import { registerItemRows } from './contextmenu.js';
import { focusItem, itemBounds, itemTitle, overlayPadding } from './render.js';
import { markWrite } from './offline.js';
import { hintOf } from './shortcuts.js';
import { pickStep } from './pick.js';
import { registerUnitAction } from './unit-registry.js';
import { halfPlan, openSplitDialog, splitInHalf } from './split-dialog.js';
import { isMilitaryIcon } from './icons.js';
import { openMergeDialog } from './merge-dialog.js';

export { registerUnitAction, unitActionNodes, unitActionGroups } from './unit-registry.js';

let ctx = null;
// Ortak dugme bicimi (key: data-msel-key; kbd: dokunmatikte gizlenen tus; why: kapali olma nedeni, gorunur yazar)
export function unitActionButton({ key, text, hint = '', why = '', title = '', onClick, small = false }) {
  const { el } = ctx.ui;
  return markWrite(el(`button.btn.sm.zm-unit-btn${small ? '.zm-unit-btn-small' : ''}`, {
    type: 'button', dataset: { mselKey: key, field: key }, disabled: !!why, title: why || title || undefined,
    onclick: (e) => { if (!why) onClick(e); },
  }, el('span.zm-unit-btn-label', {}, text),
  why ? el('span.zm-unit-btn-sub', {}, why) : (hint ? el('span.zm-unit-btn-sub.zm-msel-kbd', {}, hint) : null)));
}

// ---------------------------------------------------------------- saf yardimcilar

const isMarker = (it) => !!it && it.type === 'marker';
export const unitTotal = (it) => (isMarker(it) && Array.isArray(it.forces) ? it.forces : []).reduce((n, x) => n + Math.max(0, Number(x && x.count) || 0), 0);
// Birlik (0.3): tarafi olan isaret. v37 inceleme D6: Kriz Masasinin koydugu her ikon artik bir taraf tasir (SPEC-v37 2.3),
// tarafli sehir, liman, haber ikonu birlik degildir. Birlik = tarafli VE (birimi var ya da komutanlik ya da komutanliga bagli
// ya da ekonomik tesis olmayan askeri glif: icons.js Kara / Hava / Deniz). Yalniz istemci secimi ve gezinmesi; savas motorunun
// sunucu tanimi (forces) degismez. "Birlik koy" ile konan, gucu girilmemis piyade de birlik sayilir.
const isFacilityMark = (it) => !!it.economy && typeof it.economy === 'object';
export const isUnit = (it) => isMarker(it) && !!it.factionId && (unitTotal(it) > 0 || (!!it.command && typeof it.command === 'object') || !!it.commandId
  || (!isFacilityMark(it) && !!it.icon && isMilitaryIcon(it.icon.key)));
// 3.11: yalniz birligi olan isaret bolunur
export const canSplit = (it) => unitTotal(it) > 0;
// SPEC-v28 1.1: "Ikiye bol" yapilamiyorsa nedeni ('' yapilabilir). Uyari gerektiren birlikte pencere acilir; o da yapilabilir sayilir
export function halfWhy(it) {
  const r = halfPlan(it, store.raw, { admin: store.isAdmin() && !store.isViewingAs(), map: ctx && ctx.map, whyOnly: true });
  return r.why || '';
}

// 4.2: secimden birlesecekler (tarafi, birligi ya da komutanligi olan isaretler) ve engel
export function mergeCandidates(items) {
  const list = (Array.isArray(items) ? items : []).filter((it) => isUnit(it) || canSplit(it) || (isMarker(it) && it.command));
  const ids = list.map((it) => it.id);
  let problem = null;
  // gecis 2: iki komutanlik secili ama hicbirinde birim yokken "en az iki birlik secin" ozetteki "2 birlik" ile celisiyordu
  if (list.length < 2) problem = { tr: 'Birleştirmek için en az iki birlik seçin', en: 'Select at least two units to merge' };
  else if (!list.some(canSplit)) problem = { tr: 'Seçilenlerin hiçbirinde birim yok', en: 'None of the selected has any troops' };
  else if (list.some((it) => (it.factionId || '') !== (list[0].factionId || ''))) problem = { tr: 'Yalnız aynı tarafın birlikleri birleşir', en: 'Only units of the same party can be merged' };
  return { ids, problem };
}

// 5.9 bildirimi: "{n} birlik secildi; {k} kilitli katmanda, {m} sinir disinda" (sifir olan yazilmaz)
export function selectionNote(n, { locked = 0, over = 0 } = {}) {
  const head = t('{n} birlik seçildi', n === 1 ? '{n} unit selected' : '{n} units selected', { n });
  const tail = [
    locked ? t('{k} kilitli katmanda', locked === 1 ? '{k} on a locked layer' : '{k} on locked layers', { k: locked }) : '',
    over ? t('{m} sınır dışında', '{m} over the limit', { m: over }) : '',
  ].filter(Boolean).join(', ');
  return tail ? `${head}; ${tail}` : head;
}

const pointOf = (it) => {
  const c = it && it.geometry && it.geometry.type === 'Point' ? it.geometry.coordinates : null;
  return Array.isArray(c) && Number.isFinite(c[0]) && Number.isFinite(c[1]) ? c : null;
};

// Haritada gorunen isaretler, batidan doguya (ayni boylamda kuzeyden guneye): [{ id, x, y }]. Boylam gorunen dunya kopyasinda
export function inViewOrder(items, bounds, shown = () => true) {
  const [w, e, s, n] = [bounds.getWest(), bounds.getEast(), bounds.getSouth(), bounds.getNorth()];
  const out = [];
  for (const it of Array.isArray(items) ? items : []) {
    const c = isMarker(it) ? pointOf(it) : null;
    if (!c || !shown(it.layerId) || c[1] < s || c[1] > n) continue;
    const x = c[0] + Math.ceil((w - c[0]) / 360) * 360;
    if (x <= e) out.push({ id: it.id, x, y: c[1] });
  }
  return out.sort((a, b) => a.x - b.x || b.y - a.y || (a.id < b.id ? -1 : 1));
}

// Siradaki kimlik. order: inViewOrder; current: secili kimlikler; at: secili ama listede olmayan ogenin { x, y } yeri (yoksa null)
export function nextInOrder(order, current, dir, at = null) {
  if (!order.length) return null;
  const want = new Set(current);
  const idx = order.map((o, i) => (want.has(o.id) ? i : -1)).filter((i) => i >= 0);
  const n = order.length;
  if (idx.length) return order[dir > 0 ? (idx[idx.length - 1] + 1) % n : (idx[0] - 1 + n) % n].id;
  if (at) {
    if (dir > 0) return (order.find((o) => o.x > at.x) || order[0]).id;
    return ([...order].reverse().find((o) => o.x < at.x) || order[n - 1]).id;
  }
  return order[dir > 0 ? 0 : n - 1].id;
}

// ---------------------------------------------------------------- toplu secim

const say = (text) => store.emit('multi:announce', text);

// Kimlikleri secer, sayisini okutur; kilitli ya da sinir disi kalan varsa bildirir. Doner: secildi mi
function selectUnits(ids) {
  const { dropped } = store.selectMany(ids);
  const n = store.selectedItemIds().length;
  const text = selectionNote(n, dropped);
  if (dropped.locked || dropped.over) toastOf(text, 'warn');
  say(text);
  return n > 0;
}

function toastOf(text, kind) { (ctx ? ctx.ui.toast : toast)(text, kind); }

// Ctrl+A ve coklu kip cubugu: ekranda gorunen birlikler. Doner: secim yapildi mi
export function selectVisibleUnits() {
  if (!ctx || !store.canMultiSelect()) return false;
  const order = inViewOrder(store.view().items.filter(isUnit), ctx.map.getBounds(), (id) => store.isLayerShown(id));
  if (!order.length) { toastOf(t('Ekranda birlik yok', 'No units on screen'), 'info'); return false; }
  return selectUnits(order.map((o) => o.id));
}

export function selectPartyUnits(factionId) {
  if (!ctx || !store.canMultiSelect() || !factionId) return false;
  const ids = store.view().items.filter((it) => isUnit(it) && it.factionId === factionId).map((it) => it.id);
  if (!ids.length) { toastOf(t('Bu tarafın haritada birliği yok', 'This party has no units on the map'), 'info'); return false; }
  return selectUnits(ids);
}

// Taraf menusu (coklu kip cubugu): [{ id, n }] haritada birligi olan taraflar, taraf sirasiyla
export function partiesWithUnits() {
  const counts = new Map();
  for (const it of store.view().items) if (isUnit(it)) counts.set(it.factionId, (counts.get(it.factionId) || 0) + 1);
  return [...(store.raw.factions || [])].sort((a, b) => (a.order || 0) - (b.order || 0)).filter((f) => counts.has(f.id)).map((f) => ({ id: f.id, name: f.name || '', n: counts.get(f.id) }));
}

// ---------------------------------------------------------------- odak ve gezinme (herkes)

// O ve paneldeki "Odaklan (O)": secimin hepsi ekrana sigar. Doner: odaklandi mi
export function focusSelection() {
  if (!ctx) return false;
  const sel = store.selection;
  if (sel && sel.kind === 'country') { import('./countries.js').then((m) => m.focusCountry(sel.id)); return true; }
  const v = store.view();
  const items = store.selectedItemIds().map((id) => v.itemsById.get(id)).filter(Boolean);
  if (!items.length) return false;
  if (items.length === 1) { focusItem(items[0].id, { select: false }); return true; }
  const b = L.latLngBounds([]);
  // SPEC-v30: itemBounds ogenin cizildigi dunya kopyasindadir (180 cevresindeki grup dunyayi dolanmaz)
  for (const it of items) b.extend(itemBounds(it));
  if (!b.isValid()) return false;
  ctx.map.flyToBounds(b, { padding: [40, 40], maxZoom: Math.max(10, ctx.map.getZoom()), duration: 0.6 });
  return true;
}

// N ile gezilenler (8.4): masada birlikler; delegede ve gozuyle bakta kendi agacindakiler, agac bossa gorunen butun isaretler
function stepItems() {
  const v = store.view();
  if (store.isAdmin() && !store.isOtherEye()) return v.items.filter(isUnit);
  const own = new Set(v.commands.flatMap((c) => [c.id, ...(c.units || [])]));
  return own.size ? v.items.filter((it) => own.has(it.id)) : v.items.filter(isMarker);
}

// N / Shift+N ve paneldeki "Onceki" / "Sonraki" (8.4). dir: 1 ya da -1. Doner: secim degisti mi
export function stepUnit(dir) {
  if (!ctx) return false;
  if (store.pick) return pickStep(dir);
  const order = inViewOrder(stepItems(), ctx.map.getBounds(), (id) => store.isLayerShown(id));
  const current = store.selectedItemIds();
  const c = current.length === 1 ? pointOf(store.view().itemsById.get(current[0])) : null;
  const id = nextInOrder(order, current, dir < 0 ? -1 : 1, c ? { x: c[0], y: c[1] } : null);
  if (!id) {
    say(store.isAdmin() && !store.isOtherEye() ? t('Ekranda birlik yok', 'No units on screen') : t('Ekranda işaret yok', 'No markers on screen'));
    return false;
  }
  store.select({ kind: 'item', id });
  bringIntoView(order.find((o) => o.id === id));
  say(`${order.findIndex((o) => o.id === id) + 1} / ${order.length}: ${itemTitle(store.view().itemsById.get(id))}`);
  return true;
}

// Yuzen panellerin altinda kalan noktayi gorunur alana alir (yakinlik degismez)
export function bringIntoView(o) {
  if (!ctx || !o || typeof ctx.map.panInside !== 'function') return;
  const pad = overlayPadding();
  ctx.map.panInside(L.latLng(o.y, o.x), { paddingTopLeft: L.point(pad.left + 30, pad.top + 30), paddingBottomRight: L.point(pad.right + 30, pad.bottom + 30) });
}

// ---------------------------------------------------------------- sag tik (6.5 genel kural)

const unitCountOf = (ids) => ids.map((id) => store.rawItem(id)).filter(isUnit).length;

export function unitRows({ item, ids = [], inSelection = false } = {}) {
  const rows = [];
  if (inSelection && ids.length > 1) {
    const n = unitCountOf(ids);
    if (n) rows.push({ head: t('Seçili {n} birlik', n === 1 ? '{n} selected unit' : '{n} selected units', { n }) });
    const { ids: list, problem } = mergeCandidates(ids.map((id) => store.rawItem(id)));
    const text = t('Birlikleri birleştir…', 'Merge units…');
    if (list.length > 1) {
      rows.push({
        label: problem ? `${text} (${t(problem.tr, problem.en)})` : text, icon: 'merge', hint: problem ? '' : hintOf('merge'),
        disabled: !!problem, onClick: problem ? null : () => openMergeDialog(list),
      });
    }
  } else if (canSplit(item)) {
    rows.push({ label: t('Birliği böl…', 'Split unit…'), icon: 'split', hint: hintOf('split'), onClick: () => openSplitDialog(item.id) });
    // SPEC-v28 1.1: hemen altinda sayi sormadan ikiye bol; yapilamiyorsa sonuk ve nedeni parantezde
    const why = halfWhy(item);
    const text = t('İkiye böl', 'Split in half');
    rows.push({ label: why ? `${text} (${why})` : text, icon: 'split', hint: why ? '' : hintOf('splitHalf'), disabled: !!why, onClick: why ? null : () => splitInHalf(item.id) });
  }
  if (isUnit(item)) rows.push({ label: t('Bu tarafın bütün birliklerini seç', 'Select all units of this party'), icon: 'select', onClick: () => selectPartyUnits(item.factionId) });
  return rows;
}

// ---------------------------------------------------------------- kurulum

export function initUnitActions(c) {
  if (!c || !c.store || ctx) return; // baglamsiz ve ikinci cagri hicbir sey yapmaz
  ctx = c;
  registerItemRows('units', unitRows);
  registerUnitAction({
    id: 'split', order: 120,
    build: ({ items }) => (items.length === 1 && canSplit(items[0]) ? unitActionButton({
      key: 'unit-split', text: t('Birliği böl', 'Split unit'), hint: hintOf('split'), onClick: () => openSplitDialog(items[0].id),
    }) : null),
  });
  // SPEC-v28 1.1: denetcide "Birligi bol"un yaninda kucuk "Ikiye bol" (yalniz tekli satir)
  registerUnitAction({
    id: 'splitHalf', order: 125,
    build: ({ items, place }) => {
      if (place !== 'single' || items.length !== 1 || !canSplit(items[0])) return null;
      return unitActionButton({
        key: 'unit-split-half', text: t('İkiye böl', 'Split in half'), hint: hintOf('splitHalf'), why: halfWhy(items[0]), small: true,
        title: t('Sayı sormadan iki eşit parçaya böl', 'Split into two equal parts without asking'), onClick: () => splitInHalf(items[0].id),
      });
    },
  });
  registerUnitAction({
    id: 'merge', order: 20,
    build: ({ items, place }) => {
      const { ids, problem } = place === 'multi' ? mergeCandidates(items) : { ids: [] };
      return ids.length > 1 ? unitActionButton({
        key: 'unit-merge', text: t('Birleştir', 'Merge'), hint: hintOf('merge'), why: problem ? t(problem.tr, problem.en) : '',
        title: t('Birlikleri birleştir', 'Merge units'), onClick: () => openMergeDialog(ids),
      }) : null;
    },
  });
}
