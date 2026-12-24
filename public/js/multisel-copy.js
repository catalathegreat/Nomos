// Zorby Map: kurgusal Model BM kriz haritasi. Coklu cogaltma, tek adimli yapistirma ve dokunarak ekle (SPEC-v16 3.3, kol A3).
// Zararsiz arayuz kodu. Burada: coklu Cogalt (Ctrl+D draw.js'te 'multi:duplicate' yayar; panelde "Cogalt" dugmesi) tek
// items:createMany ile; "Coklu sec" kipi (SPEC-v25 7.1; store.multiAdd): panel dugmesi (aria-pressed), kip acikken haritada durum
// cubugu (gorunen birlikler, tarafin hepsi, temizle, kapat) ve Esc ile kapanma. Ogeye dokunma yolu render.js onItemClick'te zaten
// bagli (multiAdd acikken 'multi:toggle' yayar).
// Kriz Masasinin cok ogeli yapistirmasi draw.js pasteClipboard'da (ayni sinirlar: shared/create-many.js).
import { t } from '/shared/i18n.js';
import { copyName } from '/shared/given-names.js';
import { groupBounds, clampMoveDelta, shiftGeometry, round6 } from '/shared/move.js';
import { createManyProblem } from '/shared/create-many.js';
import { cleanItemCopy, copyArgs, copyDropsIntel } from './itemcopy.js';
import { registerMultiAction, render as renderPanel } from './panels/multisel-panel.js';
import { shortcutsBlocked } from './draw.js';
import { markWrite, offlineWriteText } from './offline.js';
import { popupMenu } from './map.js';
import { partiesWithUnits, selectPartyUnits, selectVisibleUnits } from './unit-actions.js';
import { focusMap } from './multisel.js';
import { modLabel } from './modkey.js';

let ctx = null;
let store = null;
let bar = null;

// Kopyalar ekranda bu kadar piksel saga ve asagi kayar (tekli Cogalt render.js duplicateItem ile ayni)
export const DUP_STEP_PX = 24;

// ---------------------------------------------------------------- saf yardimcilar (Node testinde dogrudan sinanir)

// O anki yakinlastirmada ekranda px piksel saga-asagi karsiligi derece (harita merkezinde olculur). Harita yoksa null
export function screenDelta(map, px = DUP_STEP_PX) {
  if (!map || typeof map.getCenter !== 'function') return null;
  const c = map.getCenter();
  const p = map.latLngToContainerPoint(c);
  const q = map.containerPointToLatLng({ x: p.x + px, y: p.y + px });
  return { dLng: round6(q.lng - c.lng), dLat: round6(q.lat - c.lat) };
}

// srcs: ham ogeler. Her kopya cleanItemCopy(src, { keepSharing: true }) (ayni katman, ayni gorunurluk ve duzenleyiciler;
// savas gecmisi, kimlik ve zaman alanlari atilir), baslik eki, hepsine ayni fark (grup +-85 enlem icinde kalir)
export function duplicateCopies(srcs, dLng, dLat) {
  const list = (Array.isArray(srcs) ? srcs : []).filter((s) => s && s.geometry);
  const d = clampMoveDelta(groupBounds(list), dLng, dLat);
  return list.map((src) => {
    const copy = cleanItemCopy(src, { keepSharing: true });
    Object.assign(copy, copyName(src)); // tekli Cogalt ile ayni kural: " (kopya)" / " (copy)" eki iki dilde (SPEC-v48 A2)
    copy.geometry = shiftGeometry(src.geometry, d.dLng, d.dLat);
    return copy;
  });
}

// ---------------------------------------------------------------- coklu Cogalt

// Doner: true gonderildi ve yeni kopyalar secildi; false gonderilmedi ya da hata
export async function duplicateSelection() {
  if (!store || !store.hasMulti() || !store.canMultiSelect()) return false;
  const ids = store.selectedItemIds();
  if (!store.connected) { ctx.ui.toast(offlineWriteText(), 'warn'); return false; }
  const srcs = ids.map((id) => store.rawItem(id)).filter(Boolean);
  const d = screenDelta(ctx.map);
  if (!srcs.length || !d) return false;
  const items = duplicateCopies(srcs, d.dLng, d.dLat);
  const problem = createManyProblem(items, 'duplicate');
  if (problem) { ctx.ui.toast(t(problem.tr, problem.en), 'warn'); return false; }
  const n = items.length;
  // Inceleme GV-1 (tekli Cogalt ile ayni not): istihbarat acilisi kopyaya tasinmaz
  const done = srcs.some(copyDropsIntel)
    ? t('{n} öğe çoğaltıldı. İstihbarat açılışı kopyalara taşınmadı: kopyaları yalnız açılıştan önce görenler görür.',
      '{n} items duplicated. The intelligence reveal was not copied: only those who saw the icons before the reveal see the copies.', { n })
    : t('{n} öğe çoğaltıldı', '{n} items duplicated', { n });
  // SPEC-v25 5.15: komutanlik baglari kopyalar arasinda eslensin (sunucu remapLinks); komite kimligi de gider
  const data = await ctx.ui.guard(ctx.op('items:createMany', { items, ...copyArgs(srcs.map((s) => s.id), (store.raw.session || {}).id) }), done);
  if (!data || !Array.isArray(data.ids)) return false;
  store.selectMany(data.ids);
  return true;
}

// ---------------------------------------------------------------- "Coklu sec" kipi (SPEC-v16 3.3, SPEC-v25 7.1)

function partyMenu(anchor) {
  const list = partiesWithUnits();
  popupMenu(anchor, list.length
    ? list.map((f) => ({ label: f.name || t('(adsız taraf)', '(unnamed party)'), hint: String(f.n), onClick: () => selectPartyUnits(f.id) }))
    : [{ note: t('Haritada tarafı olan birlik yok.', 'There are no units of any party on the map.') }]);
}

function buildBar() {
  const { el } = ctx.ui;
  return el('div.zm-multi-addbar', { role: 'status' },
    el('span.zm-multi-addbar-text', {}, t('Çoklu seçim açık: birliklere tıklayarak ya da dokunarak ekleyin.',
      'Multi-select is on: click or tap units to add them.')),
    el('button.btn.sm', { type: 'button', onclick: () => selectVisibleUnits() }, t('Görünen birlikleri seç', 'Select visible units')),
    el('button.btn.sm', { type: 'button', 'aria-haspopup': 'menu', onclick: (e) => partyMenu(e.currentTarget) }, t('Tarafın hepsi ▾', 'All of a party ▾')),
    // secim bosalir, kip acik kalir (ilk ogeye donen tekli secim de kalkar)
    el('button.btn.sm', { type: 'button', title: t('Seçimi temizle', 'Clear selection'), onclick: () => store.select(null) }, t('Temizle', 'Clear')),
    el('button.btn.sm.zm-multi-addbar-close', {
      type: 'button', title: t('Çoklu seç kipini kapat (Esc)', 'Turn off multi-select (Esc)'),
      onclick: () => {
        store.setMultiAdd(false);
        // gizlenen cubuktan odak body'ye dusmesin: panelin "Coklu sec" dugmesine, o gizliyse haritaya doner (R3-5)
        const back = document.querySelector('.zm-msel-multiadd');
        if (back && !back.closest('[hidden]')) back.focus({ preventScroll: true });
        else focusMap();
      },
    }, t('Kapat', 'Turn off')));
}

function syncBar() {
  const on = !!(store && store.multiAdd);
  // telefonda kip acikken alt sayfa basliga iner, dokunacak harita kalsin (multisel.css; R3-3)
  if (document.body && document.body.classList) document.body.classList.toggle('zm-multiadd-on', on);
  if (!on) {
    if (bar) bar.hidden = true;
    return;
  }
  if (!bar) bar = buildBar();
  if (!bar.isConnected) (document.getElementById('map-wrap') || document.body).append(bar);
  bar.hidden = false;
}

function onMultiAdd() {
  syncBar();
  renderPanel(true); // dugmenin aria-pressed durumu
}

function multiAddButton() {
  const on = store.multiAdd === true;
  const { el } = ctx.ui;
  return el('button.btn.sm.zm-msel-btn.zm-msel-multiadd', {
    type: 'button', dataset: { mselKey: 'multiadd' }, 'aria-pressed': on ? 'true' : 'false',
    title: t('Açıkken haritada öğeye tıklamak ya da dokunmak onu seçime ekler ya da seçimden çıkarır', 'While on, clicking or tapping an item on the map adds it to the selection or removes it'),
    onclick: () => store.setMultiAdd(!store.multiAdd),
  }, el('span.zm-msel-btn-label', {}, t('Çoklu seç', 'Multi-select')),
  el('span.zm-msel-btn-sub', {}, on ? t('Açık', 'On') : t('Kapalı', 'Off')));
}

function duplicateButton() {
  const { el } = ctx.ui;
  return markWrite(el('button.btn.sm.zm-msel-btn', {
    type: 'button', dataset: { mselKey: 'duplicate' },
    onclick: () => duplicateSelection(),
  }, el('span.zm-msel-btn-label', {}, t('Çoğalt', 'Duplicate')), el('span.zm-msel-btn-sub.zm-msel-kbd', {}, `${modLabel()}D`)));
}

// Esc: kip acikken once kipi kapatir (secim kalir; ikinci Esc secimi temizler, draw.js). Yakalama evresinde calisir.
function onKeyCapture(e) {
  if (!store || !store.multiAdd || e.key !== 'Escape' || shortcutsBlocked(e)) return;
  store.setMultiAdd(false);
  e.preventDefault();
  e.stopPropagation();
}

export function initMultiSelCopy(c) {
  if (!c || !c.store) return; // baglamsiz cagri (iskelet sozlesme testi) hicbir sey yapmaz
  ctx = c;
  store = c.store;
  store.on('multi:duplicate', () => { duplicateSelection(); });
  store.on('multiAdd', onMultiAdd);
  registerMultiAction(() => duplicateButton());
  registerMultiAction(() => multiAddButton());
  document.addEventListener('keydown', onKeyCapture, true);
  syncBar();
}
