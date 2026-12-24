// Yuzen arac cubugu (SPEC-v3 3.3): sec, isaret, alan, cizgi, cephe oku, menzil, metin, olc | Sinirlar menusu
// (sinir duzenle, toprak aktar, bol, birlestir). Klavye kisayollari ve yeni oge olusturma da burada.
import * as icons from './icons.js';
import * as layersPanel from './panels/layers.js';
import { fmtKm, deleteItemInteractive, duplicateItem, snapLatLng, canDeleteItem, labelPoint } from './render.js';
import { beginBorderEdit, endBorderEdit, isBorderEditDirty, confirmLeaveBorderEdit } from './countries.js';
import { undoBorderStep } from './countries-border.js';
import { canSplit, canMerge, splitWithLine, onPick } from './countries-splitmerge.js';
import { canTransfer, transferWithPolygon, transferGiverName } from './countries-transfer.js';
import { popupMenu, closePopupMenu } from './map.js';
import { initContextMenu } from './contextmenu.js';
import { hintOf, letterAllowed, registerTools, shortcutRows } from './shortcuts.js';
import { modLabel } from './modkey.js';
import { parseNumber, inputText } from './gov-model.js';
import { bindPlacing, newLayerHint, placingSpec, placingItem, placingPicker, lastIconAfter, lastParty, armyCards } from './panels/party-place.js';
import { unitField, lastUnit } from './panels/unit-place.js';
import { autoUnitName } from '/shared/unit-names.js';
import { DRAWN, given, rangeName } from '/shared/given-names.js';
import { t, getLang, label } from '/shared/i18n.js';
import { resolveColors } from '/shared/colors.js';
import { retryOnReconnect } from './pendingwrites.js';
import { cleanItemCopy, clipArgs, copyArgs, copyIdsOf, cutStates, pastedStates } from './itemcopy.js';
import { CREATE_MANY_MAX, homeGeometry } from '/shared/move.js';
import { tightShifts } from './world-seam.js';
import { createManyProblem } from '/shared/create-many.js';
import { centerLngOf, shiftAt, nearLng, drawGeomOf, itemShift, shiftGeometry } from './view-copy.js';

let ctx = null;
let map = null;
let store = null;
let toolbarSig = '';

const ICONS = {
  select: '<path d="M5 3l11 6.5-4.6 1.2 2.9 5.3-2 1.1-2.9-5.3L6 15z"/>',
  marker: '<path d="M10 2a5.5 5.5 0 0 0-5.5 5.5C4.5 12 10 18 10 18s5.5-6 5.5-10.5A5.5 5.5 0 0 0 10 2z"/><circle cx="10" cy="7.5" r="2"/>',
  polygon: '<path d="M4 6l6-3 6 4-2 9H6z"/>',
  line: '<path d="M3 15l5-6 4 3 5-8"/>',
  arrow: '<path d="M3 16c4-1 7-4 9-8"/><path d="M8.5 6.5L13.5 5l-.5 5"/>',
  circle: '<circle cx="10" cy="10" r="7"/><path d="M10 10h7"/><path d="M9 10h2M10 9v2"/>',
  label: '<path d="M4 5V3h12v2M10 3v14M7 17h6"/>',
  ruler: '<path d="M2.5 13.5l11-11 4 4-11 11z"/><path d="M6 10l1.5 1.5M8.5 7.5L10 9M11 5l1.5 1.5"/>',
  editBorders: '<path d="M4 4h12v12H4z" stroke-dasharray="2.5 2"/><circle cx="4" cy="4" r="1.6"/><circle cx="16" cy="4" r="1.6"/><circle cx="16" cy="16" r="1.6"/><circle cx="4" cy="16" r="1.6"/>',
  transfer: '<path d="M3 4h7v12H3z"/><path d="M10 7h7v9h-7" stroke-dasharray="2 1.6"/><path d="M6 10h8M12 8l2 2-2 2"/>',
  split: '<path d="M3 4h14v12H3z"/><path d="M12 2l-4 16" stroke-dasharray="2 1.5"/>',
  merge: '<path d="M2.5 5h7v10h-7zM10.5 5h7v10h-7z"/><path d="M8 10h4M10 8v4"/>',
  borders: '<path d="M3 5l4-2 6 2 4-2v12l-4 2-6-2-4 2z"/><path d="M7 3v12M13 5v12" stroke-dasharray="2 1.6"/>',
  caret: '<path d="M6 8l4 4 4-4"/>',
};

// Sag tik menusu de ayni arac ikonlarini kullanir (sabit SVG, kullanici metni yok)
export function toolSvg(key, size = 16) {
  return ICONS[key] ? svg(key, size) : '';
}

function svg(key, size = 18) {
  return `<svg viewBox="0 0 20 20" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round">${ICONS[key]}</svg>`;
}

// v49 H-10: noktali araclarin ipucuna eklenir; dokunmatik ekranda klavye yok, yazilmaz
const touch = typeof globalThis.matchMedia === 'function' && globalThis.matchMedia('(pointer: coarse)').matches;
const BACK = touch ? '' : ` ${t('{k}Z son noktayı geri alır.', '{k}Z takes back the last point.', { k: modLabel() })}`;

// Dil degisince sayfa yeniden yuklendigi icin metinler acilista bir kez cozulur.
// group: 'main' (cubukta) | 'borders' (Sinirlar menusunde)
export const TOOLS = [
  { key: 'select', group: 'main', label: t('Seç', 'Select'), short: 'V', level: 'all', hint: '' },
  { key: 'marker', group: 'main', label: t('İşaret', 'Marker'), short: 'M', level: 'author',
    hint: t('Haritaya tıklayın, ikonu ve tarafı seçin. Shift+tık son ikonu son tarafla doğrudan koyar. Esc ile çıkın.',
      'Click the map, then pick an icon and a party. Shift+click places the last icon for the last party directly. Esc to exit.'),
    // v37 inceleme D14: delegeye taraf sorulmaz (SPEC-v37 2.6); ipucu role gore (toolHint)
    hintDelegate: t('Haritaya tıklayın, ikonu seçin. Shift+tık son ikonu doğrudan koyar. Esc ile çıkın.',
      'Click the map, then pick an icon. Shift+click places the last icon directly. Esc to exit.') },
  { key: 'polygon', group: 'main', label: t('Alan', 'Area'), short: 'P', level: 'author',
    hint: t('Köşeleri tıklayın; bitirmek için ilk noktaya tıklayın. Esc iptal eder.',
      'Click the corners; click the first point to finish. Esc cancels.') + BACK },
  { key: 'line', group: 'main', label: t('Çizgi', 'Line'), short: 'L', level: 'author',
    hint: t('Noktaları tıklayın; bitirmek için son noktaya tekrar tıklayın. Esc iptal eder.',
      'Click the points; click the last point again to finish. Esc cancels.') + BACK },
  { key: 'arrow', group: 'main', label: t('Cephe oku', 'Front arrow'), short: 'A', level: 'author',
    hint: t('Oku başlangıçtan hedefe çizin; bitirmek için son noktaya tekrar tıklayın.',
      'Draw the arrow from start to target; click the last point again to finish.') + BACK },
  { key: 'circle', group: 'main', label: t('Menzil', 'Range'), short: 'C', level: 'author',
    hint: t('Merkezden sürükleyerek yarıçap verin ya da merkeze tıklayıp kilometre girin.',
      'Drag from the center to set the radius, or click the center and enter kilometres.') },
  { key: 'label', group: 'main', label: t('Metin', 'Text'), short: 'T', level: 'author',
    hint: t('Metnin yerine tıklayın.', 'Click where the text should go.') },
  { key: 'ruler', group: 'main', label: t('Ölç', 'Measure'), short: 'R', level: 'all',
    hint: t('Noktaları tıklayın, çift tıkla bitirin. Alt+sürükle: yarıçap. Esc temizler.',
      'Click points, double-click to finish. Alt+drag: radius. Esc clears.') + BACK },
  { key: 'editBorders', group: 'borders', label: t('Sınırı düzenle', 'Edit border'), short: 'B', level: 'admin',
    desc: t('Seçili ülkenin görünen kesimindeki düğümler', 'Vertices of the selected country in view'),
    hint: t('Düğümleri sürükleyin; çizgiye tıklayıp düğüm ekleyin, düğüme sağ tıklayıp silin. Yalnız görünen alan düzenlenir.',
      'Drag the vertices; click the line to add one, right-click a vertex to delete it. Only the area in view is edited.')
      + (touch ? '' : ` ${t('{k}Z son düğüm hareketini geri alır.', '{k}Z takes back the last vertex move.', { k: modLabel() })}`) },
  { key: 'transfer', group: 'borders', label: t('Toprak aktar', 'Transfer territory'), short: 'X', level: 'admin',
    desc: t('Seçili ülkenin toprağını başka bir ülkeye ver', 'Give part of the selected country to another country'),
    hint: t('Toprak verecek ülkeyi seçin, sonra aktarılacak bölgenin çevresini kabaca çizin; yalnız o ülkenin içinde kalan kısım geçer.',
      'Select the country giving territory, then roughly draw around the area to transfer; only the part inside that country moves.') + BACK },
  { key: 'split', group: 'borders', label: t('Böl', 'Split'), short: 'S', level: 'admin',
    desc: t('Seçili ülkeyi ya da bölgeyi bir çizgiyle ikiye böl', 'Split the selected country or area with a line'),
    hint: t('Seçili ülkeyi baştan sona kesen bir çizgi çizin (iki ucu da sınırın dışında); son noktaya tekrar tıklayın.',
      'Draw a line that cuts the selected country end to end (both ends outside); click the last point again.') + BACK },
  { key: 'merge', group: 'borders', label: t('Birleştir', 'Merge'), short: 'G', level: 'admin',
    desc: t('Seçili ülkeye başka bir ülke ya da bölge kat', 'Join another country or area to the selected one'),
    hint: t('Seçili ülke ya da bölgeyle birleşecek ikinci ülkeye ya da bölgeye tıklayın.',
      'Click the second country or area to merge with the selected one.') },
];

registerTools(TOOLS); // SPEC-v25 8.1: kisayol tablosu arac adlarini buradan okur

const SPLIT_COLOR = '#f59e0b';
const TRANSFER_COLOR = '#0ea5e9';

// ---------------------------------------------------------------- son kullanilan renk

const LAST_STYLE_KEY = 'zorby.lastStyle';
// My Maps ikon paletindeki 'A52714' (koyu kirmizi)
const DEFAULT_DRAW_COLOR = '#a52714';
const HEX6 = /^#[0-9a-fA-F]{6}$/;
const PATTERN_KEYS = ['solid', 'split', 'stripe', 'ring', 'hatch', 'cross', 'dots'];

function cleanColorSpec(s) {
  const src = s && typeof s === 'object' ? s : {};
  const hex = (v) => (typeof v === 'string' && HEX6.test(v) ? v.toLowerCase() : '');
  return {
    paletteId: typeof src.paletteId === 'string' ? src.paletteId : '',
    color: hex(src.color) || DEFAULT_DRAW_COLOR,
    color2: hex(src.color2),
    pattern: PATTERN_KEYS.includes(src.pattern) ? src.pattern : 'solid',
    fg: hex(src.fg),
    border: hex(src.border),
  };
}

// Yeni cizilen poligon/cizgi/ok/cember icin son kullanilan ColorSpec.
// kind: 'area' | 'line'. Ana renk her ture gecer; ikinci renk, desen ve kontur
// yalniz ayni turden (alan desenli bir renk cizgide beyaz ikinci cizgiye donusmesin).
// SPEC-v38: Kriz Masasinda son secilen taraf ('zorby.lastParty', ikon koyma ve panel Taraf cipleriyle ayni anahtar) varsa
// yeni cizim o tarafin renginde dogar; yoksa son stil. Arayuzde renk etiketi yok: donen spec hicbir zaman paletteId tasimaz.
export function lastColorSpec(kind = 'area') {
  // SPEC-v37 2.6: delegeye renk sorulmaz; alan, cizgi, ok ve menzil kendi renginde (me.color) dogar
  const mine = delegateColor();
  if (mine) return { paletteId: '', color: mine, color2: '', pattern: 'solid', fg: '', border: '' };
  const party = lastPartyColor();
  if (party) return { paletteId: '', color: party, color2: '', pattern: 'solid', fg: '', border: '' };
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(LAST_STYLE_KEY) || 'null'); } catch { saved = null; }
  const spec = cleanColorSpec(saved);
  if (!saved || (saved.kind || 'area') !== kind) {
    spec.color2 = '';
    spec.pattern = 'solid';
    spec.border = '';
  }
  // SPEC-v38: etikete bagli eski hatirlanan stil bag tasimaz; etiket duruyorsa rengi duz renge iner (silinmisse kayitli renk)
  if (spec.paletteId) {
    const pal = (store && store.view().palette) || [];
    if (pal.some((p) => p.id === spec.paletteId)) spec.color = resolveColors({ paletteId: spec.paletteId }, pal).color;
    spec.paletteId = '';
  }
  return spec;
}

// Kriz Masasinin kendi gorunumunde son secilen ordulu tarafin rengi; delege, gozuyle bak, silinmis taraf ve Tarafsiz: ''
function lastPartyColor() {
  if (!store || typeof store.isAdmin !== 'function' || !store.isAdmin() || store.isViewingAs()) return '';
  let fid = '';
  try { fid = lastParty(); } catch { fid = ''; }
  if (!fid) return '';
  const card = armyCards().find((c) => c.factionId === fid);
  const hex = card && typeof card.color === 'string' && HEX6.test(card.color) ? card.color.toLowerCase() : '';
  return hex;
}

// Duzenleme izinli delegenin kendi rengi; Kriz Masasinda ve gecersiz renkte ''
function delegateColor() {
  if (!store || typeof store.isAdmin !== 'function' || store.isAdmin()) return '';
  const me = store.raw && store.raw.me;
  return me && HEX6.test(String(me.color || '')) ? String(me.color).toLowerCase() : '';
}

// Inspector bir alan/cizgi rengini degistirince cagirir. SPEC-v38: etiket bagi hatirlanmaz (rengi duz renk olarak kalir)
export function rememberStyle(spec, kind = 'area') {
  try {
    const clean = cleanColorSpec(spec);
    if (clean.paletteId) {
      const pal = (store && store.view().palette) || [];
      if (pal.some((p) => p.id === clean.paletteId)) clean.color = resolveColors({ paletteId: clean.paletteId }, pal).color;
      clean.paletteId = '';
    }
    localStorage.setItem(LAST_STYLE_KEY, JSON.stringify({ ...clean, kind: kind === 'line' ? 'line' : 'area' }));
  } catch { /* yerel depo kapali */ }
}

function drawColor(kind = 'area') {
  return resolveColors(lastColorSpec(kind), store.view().palette || []).color;
}

// ---------------------------------------------------------------- ikon adlari

// Ikon tanimindan iki dilli ad { tr, en }; tanim yoksa genel ad
export function iconNames(key) {
  let def = null;
  try { def = typeof icons.getIconDef === 'function' ? icons.getIconDef(key) : null; } catch { def = null; }
  if (!def) return { tr: 'Yeni işaret', en: 'New marker' };
  const tr = def.label || def.labelTr || def.titleTr || def.nameTr || def.title || '';
  const en = def.labelEn || def.titleEn || def.nameEn || def.title || def.label || '';
  return { tr: tr || en || 'Yeni işaret', en: en || tr || 'New marker' };
}

// ---------------------------------------------------------------- yetki

function isFullAdmin() {
  return store.isAdmin() && !store.isViewingAs();
}

function toolAllowed(tool) {
  if (tool.level === 'all') return true;
  if (tool.level === 'author') return store.canAuthor();
  return store.canAuthor() && isFullAdmin();
}

// Baglanti yokken (gece 9 Kas O4) duzenleme araclari pasif: yeni cizim baslamaz, cizim kaybolmaz. Sec ve Olc acik.
// Etkin arac kapatilmaz: baglanti koptugunda yarim kalan cizim bitirilirse holdCreate onu saklar.
function offlineBlocked(tool) {
  return tool.level !== 'all' && !store.connected;
}

const OFFLINE_TOOL_TEXT = t('Bağlantı yok: düzenleme araçları bağlantı gelince açılır.', 'Offline: the editing tools come back when the connection returns.');

function syncToolbarOffline() {
  const bar = document.getElementById('toolbar');
  if (!bar) return;
  for (const b of bar.querySelectorAll('.tool-btn')) {
    const key = b.dataset.tool;
    const tool = key === 'borders' ? { level: 'admin' } : TOOLS.find((x) => x.key === key);
    const off = !!tool && offlineBlocked(tool);
    b.disabled = off;
    b.classList.toggle('offline-off', off);
  }
}

// ---------------------------------------------------------------- ipucu balonu (cubuk dugmeleri)

let tipEl = null;

function showTip(btn, text) {
  const wrap = document.getElementById('map-wrap');
  if (!wrap || !text) return;
  if (!tipEl) tipEl = ctx.ui.el('div.zm-tooltip', { role: 'tooltip' });
  tipEl.textContent = text;
  if (!tipEl.isConnected) wrap.append(tipEl);
  const wr = wrap.getBoundingClientRect();
  const br = btn.getBoundingClientRect();
  const below = br.top - wr.top < wr.height / 2;
  tipEl.classList.toggle('above', !below);
  const tw = tipEl.offsetWidth;
  const left = Math.max(6, Math.min(br.left - wr.left + br.width / 2 - tw / 2, wr.width - tw - 6));
  tipEl.style.left = `${left}px`;
  tipEl.style.top = below ? `${br.bottom - wr.top + 8}px` : `${br.top - wr.top - tipEl.offsetHeight - 8}px`;
}

function hideTip() {
  if (tipEl) tipEl.remove();
}

function withTip(btn, text) {
  btn.addEventListener('mouseenter', () => showTip(btn, text));
  btn.addEventListener('mouseleave', hideTip);
  btn.addEventListener('focus', () => { if (btn.matches(':focus-visible')) showTip(btn, text); });
  btn.addEventListener('blur', hideTip);
  btn.addEventListener('click', hideTip);
  return btn;
}

// ---------------------------------------------------------------- arac cubugu

function tipText(tool) {
  return t('{label} ({key})', '{label} ({key})', { label: tool.label, key: hintOf(`tool.${tool.key}`) || tool.short });
}

// SPEC-v25 7.1: "Coklu sec" dugmesi ve Q. Baska arac acikken once Sec aracina gecilir (kaydedilmemis sinir bugunku gibi sorulur)
export function toggleMultiMode() {
  if (store.multiAdd) { store.setMultiAdd(false); return; }
  if (!isFullAdmin()) return;
  if (store.tool === 'editBorders' && isBorderEditDirty()) {
    confirmLeaveBorderEdit().then((ok) => { if (ok && requestTool('select')) store.setMultiAdd(true); });
    return;
  }
  if (store.tool === 'select' || requestTool('select')) store.setMultiAdd(true);
}

const multiTip = () => t('Çoklu seç ({key})', 'Multi-select ({key})', { key: hintOf('multiMode') });
const MULTI_ICON = '<path d="M4 4l7 4.2-3 .8-1.1 3z"/><path d="M12.5 5.5h4M14.5 3.5v4M9 14.5l2 2 4.5-5"/>';

function multiButton() {
  const { el } = ctx.ui;
  const on = store.multiAdd === true;
  const btn = el(`button.tool-btn.tool-multi${on ? '.active' : ''}`, {
    type: 'button', 'aria-label': multiTip(), 'aria-pressed': String(on), dataset: { tool: 'multi' }, onclick: () => toggleMultiMode(),
  });
  // sabit SVG (kullanici metni yok)
  btn.innerHTML = `<svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round">${MULTI_ICON}</svg>`;
  return withTip(btn, multiTip());
}

function buildToolbar() {
  const bar = document.getElementById('toolbar');
  if (!bar) return;
  const { el, clear } = ctx.ui;
  hideTip();
  clear(bar);
  bar.setAttribute('aria-label', t('Harita araçları', 'Map tools'));
  for (const tool of TOOLS) {
    if (tool.group !== 'main' || !toolAllowed(tool)) continue;
    // Olc'ten onceki ayirac telefonda satir sonu olur (gelistirme plani 6: iki satirli cubuk, map.css)
    if (tool.key === 'ruler' && bar.childElementCount > 1) bar.append(el('span.tool-sep.tool-sep-row', { 'aria-hidden': 'true' }));
    const btn = el('button.tool-btn', {
      type: 'button',
      'aria-label': tipText(tool),
      'aria-pressed': store.tool === tool.key ? 'true' : 'false',
      dataset: { tool: tool.key },
      onclick: () => requestTool(store.tool === tool.key && tool.key !== 'select' ? 'select' : tool.key),
    });
    // sabit SVG (kullanici metni yok)
    btn.innerHTML = svg(tool.key);
    bar.append(withTip(btn, tipText(tool)));
    if (tool.key === 'ruler' && isFullAdmin()) bar.append(multiButton()); // SPEC-v25 7.1
  }
  const borderTools = TOOLS.filter((tool) => tool.group === 'borders' && toolAllowed(tool));
  if (borderTools.length) {
    bar.append(el('span.tool-sep', { 'aria-hidden': 'true' }));
    const btn = el('button.tool-btn.tool-menu', {
      type: 'button',
      'aria-haspopup': 'menu',
      'aria-pressed': 'false',
      'aria-label': BORDERS_MENU_LABEL,
      dataset: { tool: 'borders' },
    });
    btn.innerHTML = `<span class="tool-menu-ico">${svg('borders')}</span><span class="tool-menu-label"></span>${svg('caret', 14)}`;
    btn.querySelector('.tool-menu-label').textContent = t('Sınırlar', 'Borders');
    btn.addEventListener('click', () => openBordersMenu(btn, borderTools));
    bar.append(withTip(btn, t('Sınırlar', 'Borders')));
  }
  // Sekiz ve daha fazla dugme 44 px genislikte dar ekranda tek satira sigmaz: 640 px altinda iki satir (map.css .tb-full)
  bar.classList.toggle('tb-full', bar.querySelectorAll('.tool-btn').length >= 8);
  updateToolbarActive();
  syncToolbarOffline();
}

// Baska modullerin menu satirlari (province-transfer-ui.js): fn() -> [{ icon, label, desc, disabled?, onClick }]
export function registerBorderRows(fn) { (registerBorderRows.rows ||= []).push(fn); } // islevde durur: moduller birbirini donguyle yukler

const BORDERS_MENU_LABEL = t('Sınırlar: sınır düzenle, toprak aktar, böl, birleştir, il aktar, yeni ülke kur', 'Borders: edit border, transfer territory, split, merge, transfer provinces, set up a new country');

function openBordersMenu(anchor, tools) {
  hideTip();
  const { el } = ctx.ui;
  const box = el('div.zm-bmenu');
  let handle = null;
  for (const tool of tools) {
    const item = el('button.menu-item.zm-bmenu-item', {
      type: 'button', role: 'menuitem',
      onclick: () => {
        if (handle) handle.close();
        requestTool(store.tool === tool.key ? 'select' : tool.key);
      },
    });
    if (store.tool === tool.key) item.classList.add('checked');
    const ico = el('span.zm-bmenu-ico', { 'aria-hidden': 'true' });
    ico.innerHTML = svg(tool.key);
    item.append(ico,
      el('span.zm-bmenu-text', {}, el('span.zm-bmenu-label', {}, tool.label), tool.desc ? el('span.zm-bmenu-desc', {}, tool.desc) : null),
      el('kbd.zm-bmenu-key', {}, hintOf(`tool.${tool.key}`) || tool.short));
    box.append(item);
  }
  const more = (registerBorderRows.rows || []).flatMap((fn) => fn());
  if (more.length) box.append(el('div.menu-sep', { role: 'separator' }));
  for (const r of more) {
    const ico = el('span.zm-bmenu-ico', { 'aria-hidden': 'true' });
    ico.innerHTML = svg(r.icon);
    box.append(el('button.menu-item.zm-bmenu-item', { type: 'button', role: 'menuitem', disabled: !!r.disabled, onclick: () => { if (handle) handle.close(); r.onClick(); } },
      ico, el('span.zm-bmenu-text', {}, el('span.zm-bmenu-label', {}, r.label), el('span.zm-bmenu-desc', {}, r.desc))));
  }
  handle = popupMenu(anchor, box, { align: 'left', className: 'zm-bmenu-pop' });
}

function updateToolbarActive() {
  const bar = document.getElementById('toolbar');
  if (!bar) return;
  const cur = TOOLS.find((tool) => tool.key === store.tool);
  bar.querySelectorAll('.tool-btn').forEach((b) => {
    if (b.dataset.tool === 'multi') {
      b.classList.toggle('active', store.multiAdd === true);
      b.setAttribute('aria-pressed', String(store.multiAdd === true));
      return;
    }
    const on = b.dataset.tool === store.tool || (b.dataset.tool === 'borders' && !!cur && cur.group === 'borders');
    b.classList.toggle('active', on);
    if (b.dataset.tool !== 'borders') b.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
  const menuBtn = bar.querySelector('.tool-menu');
  if (menuBtn) {
    // etkin sinir araci menu dugmesinde gorunsun
    const ico = menuBtn.querySelector('.tool-menu-ico');
    const lbl = menuBtn.querySelector('.tool-menu-label');
    const active = cur && cur.group === 'borders' ? cur : null;
    ico.innerHTML = svg(active ? active.key : 'borders');
    lbl.textContent = active ? active.label : t('Sınırlar', 'Borders');
    // ekran okuyucu da etkin araci duysun (D Y-E)
    menuBtn.setAttribute('aria-pressed', active ? 'true' : 'false');
    menuBtn.setAttribute('aria-label', active
      ? t('Sınırlar, etkin araç: {tool}. Menüyü açmak için tıklayın', 'Borders, active tool: {tool}. Click to open the menu', { tool: active.label })
      : BORDERS_MENU_LABEL);
  }
}

function refreshToolbarIfNeeded() {
  const sig = `${store.canAuthor()}|${isFullAdmin()}`;
  if (sig !== toolbarSig) {
    toolbarSig = sig;
    buildToolbar();
  }
  const cur = TOOLS.find((tool) => tool.key === store.tool);
  if (cur && !toolAllowed(cur)) store.setTool('select');
}

// ---------------------------------------------------------------- ipucu

// Aracin ipucu: taraf yalniz Kriz Masasinin kendi gorunumunde sorulur; delege ve gozuyle bakis tarafsiz metni gorur
export function toolHint(tool) {
  if (!tool) return '';
  if (tool.hintDelegate && store && !(store.isAdmin() && !store.isViewingAs())) return tool.hintDelegate;
  return tool.hint || '';
}

function setHint(text) {
  const h = document.getElementById('map-hint');
  if (!h) return;
  h.textContent = text || '';
  h.hidden = !text;
}

function setMeasureStatus(text) {
  const s = document.getElementById('status-measure');
  if (s) s.textContent = text || '';
}

// ---------------------------------------------------------------- arac gecisi

// Arac secimi: on kosullari denetler, sonra store.setTool
export function requestTool(toolKey) {
  const tool = TOOLS.find((x) => x.key === toolKey);
  if (!tool) return false;
  if (!toolAllowed(tool)) { ctx.ui.toast(t('Bu araç için yetkiniz yok', 'You are not allowed to use this tool'), 'error'); return false; }
  if (toolKey === store.tool) return true;
  if (offlineBlocked(tool)) { ctx.ui.toast(OFFLINE_TOOL_TEXT, 'warn'); return false; }
  // kaydedilmemis sinir duzenlemesi sorusuz silinmez (D Y-2): once Kaydet / Sil / Duzenlemeye don
  if (store.tool === 'editBorders' && isBorderEditDirty()) {
    confirmLeaveBorderEdit().then((ok) => { if (ok) requestTool(toolKey); });
    return false;
  }
  if (toolKey === 'split' && !canSplit()) return false;
  if (toolKey === 'merge' && !canMerge()) return false;
  if (toolKey === 'transfer' && !canTransfer()) return false;
  if (toolKey === 'editBorders') {
    const s = store.selection;
    const ok = s && (s.kind === 'country' || (s.kind === 'item' && (store.rawItem(s.id) || {}).type === 'polygon'));
    if (!ok) {
      ctx.ui.toast(t('Önce haritada bir ülke ya da poligon bölge seçin', 'Select a country or polygon area on the map first'), 'error');
      return false;
    }
  }
  store.setTool(toolKey);
  return true;
}

function enableGeomanDraw(shape, color, dashed = false) {
  if (!map.pm) { ctx.ui.toast(t('Çizim kütüphanesi yüklenemedi', 'The drawing library could not be loaded'), 'error'); return; }
  const dash = dashed ? '6 6' : null;
  map.pm.enableDraw(shape, {
    snappable: true,
    snapDistance: 12,
    continueDrawing: false,
    allowSelfIntersection: shape !== 'Polygon',
    templineStyle: { color, weight: 2, dashArray: dash },
    hintlineStyle: { color, weight: 2, dashArray: '5 5', opacity: 0.8 },
    pathOptions: { color, fillColor: color, fillOpacity: 0.2, weight: 2, dashArray: dash },
    markerStyle: { draggable: false },
    tooltips: true,
  });
}

function onTool({ tool, prev }) {
  closePopupMenu();
  deactivate(prev);
  activate(tool);
}

function deactivate(prev) {
  if (map.pm && map.pm.globalDrawModeEnabled()) map.pm.disableDraw();
  if (prev === 'editBorders') endBorderEdit(false);
  if (prev === 'ruler') { clearRuler(); map.doubleClickZoom.enable(); }
  if (prev === 'circle') cancelCircleDrag();
  map.getContainer().classList.remove(`zm-tool-${prev}`);
}

function activate(toolKey) {
  const tool = TOOLS.find((x) => x.key === toolKey);
  map.getContainer().classList.add(`zm-tool-${toolKey}`);
  updateToolbarActive();
  setHint(toolHint(tool));
  const back = () => setTimeout(() => { if (store.tool === toolKey) store.setTool('select'); }, 0);
  if (tool && !toolAllowed(tool)) { back(); return; }
  switch (toolKey) {
    case 'polygon': enableGeomanDraw('Polygon', drawColor()); break;
    case 'line': enableGeomanDraw('Line', drawColor('line')); break;
    case 'arrow': enableGeomanDraw('Line', drawColor('line')); break;
    case 'split':
      if (!canSplit()) { back(); return; }
      enableGeomanDraw('Line', SPLIT_COLOR, true);
      break;
    case 'transfer':
      if (!canTransfer()) { back(); return; }
      setTransferHint();
      enableGeomanDraw('Polygon', TRANSFER_COLOR, true);
      break;
    case 'editBorders':
      if (!beginBorderEdit()) back();
      break;
    case 'merge':
      if (!canMerge()) back();
      break;
    case 'ruler':
      map.doubleClickZoom.disable();
      setMeasureStatus(t('Ölçüm: haritaya tıklayın', 'Measure: click the map'));
      break;
    default: break;
  }
}

// Toprak aktar ipucu: secili ulke verendir (SPEC-v4 10); secim degisirse ipucu da degisir
function setTransferHint() {
  const name = transferGiverName();
  setHint(name
    ? t('Veren: {name}. Aktarılacak bölgenin çevresini kabaca çizin; yalnız {name} içinde kalan kısım geçer. Bitirmek için ilk noktaya tıklayın.',
      'Giver: {name}. Roughly draw around the area to transfer; only the part inside {name} moves. Click the first point to finish.', { name }) + BACK
    : TOOLS.find((x) => x.key === 'transfer').hint);
}

// ---------------------------------------------------------------- oge olusturma

// Yeni ogenin katmani: etkin katman, yoksa ilk kilitsiz katman
export function targetLayerId() {
  const v = store.view();
  const active = store.activeLayerId ? v.layersById.get(store.activeLayerId) : null;
  if (active && !active.locked) return active.id;
  const free = v.layers.find((l) => !l.locked);
  if (active && active.locked && free) {
    const name = (getLang() === 'en' ? free.nameEn || free.name : free.name || free.nameEn) || '';
    ctx.ui.toast(t('Etkin katman kilitli; öğe "{name}" katmanına eklendi', 'The active layer is locked; the item was added to "{name}"', { name }));
  }
  return free ? free.id : '';
}

let layerPending = null;

// Katman yokken (bos baslangic, SPEC-v3 2) cizim katmanini olusturur: once layers.js'in ensureActiveLayer'i,
// o katman vermezse yedek olarak burada "Katman N" (gorunurluk: yalniz Kriz Masasi) acilir.
async function createFallbackLayer() {
  const v = store.view();
  const used = new Set(v.layers.map((l) => String(l.name || l.nameEn || '').trim().toLocaleLowerCase('tr')));
  let n = 1;
  while (used.has(t('Katman {n}', 'Layer {n}', { n }).toLocaleLowerCase('tr'))) n++;
  const data = await ctx.ui.guard(ctx.op('layer:create', { layer: {
    name: `Katman ${n}`, nameEn: `Layer ${n}`,
    visibility: { mode: 'admin', allowedProfiles: [], allowedGroups: [] },
  } }));
  const id = data && data.layer ? data.layer.id : '';
  if (!id) return '';
  store.activeLayerId = id;
  store.emit('activeLayer', id);
  ctx.ui.toast(newLayerHint(t('Bu katman şu an yalnız size görünür. Kimlerin göreceğini katmanın menüsünden seçebilirsiniz.',
    'This layer is visible only to you for now. You can choose who sees it from the layer\'s menu.')), 'info', 7000);
  return id;
}

export async function ensureItemLayerId() {
  const now = targetLayerId();
  if (now) return now;
  if (layerPending) return layerPending;
  layerPending = (async () => {
    let id = '';
    const fn = layersPanel.ensureActiveLayer;
    if (typeof fn === 'function') {
      try {
        const r = await fn();
        if (typeof r === 'string') id = r;
      } catch (e) {
        console.error('[draw] ensureActiveLayer hata verdi', e);
      }
    }
    if (!id) id = targetLayerId();
    if (!id && isFullAdmin() && !store.view().layers.length) id = await createFallbackLayer();
    return id;
  })();
  try { return await layerPending; } finally { layerPending = null; }
}

// named(layerId): katman belli olunca eklenen alanlar (SPEC-v44 1.7: numarali birlik adi)
async function createItem(partial, { select = true, extra = {}, named = null } = {}) {
  const layerId = await ensureItemLayerId();
  if (!layerId) {
    // layers.js'in ensureActiveLayer'i nedenini kendisi soyler; yoksa burada
    if (typeof layersPanel.ensureActiveLayer !== 'function') ctx.ui.toast(t('Öğe eklenecek uygun bir katman yok', 'There is no suitable layer to add the item to'), 'error');
    return null;
  }
  if (!store.isLayerShown(layerId)) store.setLayerShown(layerId, true);
  if (named) partial = { ...partial, ...named(layerId) };
  // yazilan metin tek kutudur (SPEC-v3 1): titleEn bos. Uygulamanin verdigi ad cift gelir (SPEC-v48 A2)
  let data;
  try {
    data = await ctx.op('item:create', { item: { layerId, status: 'active', titleEn: '', ...partial }, ...extra });
  } catch (e) {
    // op hic gitmedi (baglanti yok): cizim kaybolmaz, bu sekmede saklanip baglanti gelince eklenir (gece 9 Kas O4).
    // Zaman asiminda saklanmaz: sunucu ogeyi eklemis olabilir, ikinci kopya olusmasin.
    if (e && e.code === 'offline') { holdCreate(partial, extra); return null; }
    ctx.ui.toast(ctx.ui.errorMessage(e), 'error', 5000);
    return null;
  }
  if (data && data.item && select) store.select({ kind: 'item', id: data.item.id });
  return data ? data.item : null;
}

// ---------------------------------------------------------------- baglanti yokken bitirilen cizimler

const held = []; // { partial, extra, preview }

function syncHeld() {
  store.setPending('draw', { waiting: 0, unsent: held.length });
}

function holdCreate(partial, extra) {
  let preview = null;
  try {
    // onizleme ogenin kendi rengiyle, kesik ve soluk: "henuz gonderilmedi" (renk anlam tasimaz, cizgi bicimi soyler)
    const color = (partial.style && partial.style.color) || '#8a8f98';
    preview = L.geoJSON(shiftGeometry(partial.geometry, itemShift(map, partial)), {
      pane: 'zMeasure', interactive: false,
      style: () => ({ color, weight: 2, opacity: 0.8, dashArray: '4 6', fillOpacity: 0.08 }),
      pointToLayer: (f, ll) => L.circleMarker(ll, { radius: 8, color, weight: 2, dashArray: '3 4', fillOpacity: 0.15 }),
    }).addTo(map);
  } catch { preview = null; }
  held.push({ partial, extra, preview });
  syncHeld();
  ctx.ui.toast(t('Bağlantı yok: çizim bu sekmede saklandı, bağlantı gelince haritaya eklenecek. Sekmeyi kapatmayın.',
    'Offline: the drawing is kept in this tab and will be added to the map when the connection returns. Do not close the tab.'), 'warn', 7000);
}

async function sendHeld() {
  if (!held.length) return;
  const list = held.splice(0);
  syncHeld();
  let added = 0;
  for (const h of list) {
    if (h.preview) h.preview.remove();
    // yeniden baglanti yine koparsa createItem cizimi yeniden saklar
    const item = await createItem(h.partial, { select: false, extra: h.extra });
    if (item) added++;
  }
  if (added) ctx.ui.toast(t('Bağlantı yokken çizilen {n} öğe haritaya eklendi.', '{n} items drawn while offline were added to the map.', { n: added }), 'ok', 5000);
}

function dropHeld() {
  for (const h of held.splice(0)) if (h.preview) h.preview.remove();
  syncHeld();
}

// Shift basili mi (cizim bitince arac acik kalsin mi): Geoman olayi fare olayini tasimadigi icin klavyeden izlenir
let shiftHeld = false;

function keepTool(ev) {
  return !!((ev && ev.shiftKey) || shiftHeld);
}

// Yerlestirme bitti: Shift basili degilse Sec'e don (C D4)
function placed(tool, keep) {
  if (!keep && store.tool === tool) store.setTool('select');
}

function onGeomanCreate(e) {
  const layer = e.layer;
  const tool = store.tool;
  const keep = keepTool();
  let geometry = null;
  try { geometry = layer.toGeoJSON(6).geometry; } catch { geometry = null; }
  // Geoman katmani haritaya kendisi ekler: hemen kaldir, oge sunucudan gelen yama ile cizilir
  layer.remove();
  if (!geometry) return;
  const again = () => { if (store.tool === tool) activate(tool); };
  if (tool === 'split') {
    splitWithLine(geometry).then((ok) => { if (!ok) again(); });
    return;
  }
  if (tool === 'transfer') {
    transferWithPolygon(geometry).then((ok) => { if (!ok) again(); });
    return;
  }
  let partial = null;
  if (tool === 'polygon' && (geometry.type === 'Polygon' || geometry.type === 'MultiPolygon')) {
    partial = { type: 'polygon', kind: 'region', ...DRAWN.area, geometry,
      style: { ...lastColorSpec('area'), fillOpacity: 0.3, opacity: 1, weight: 2, dashArray: '' } };
  } else if (tool === 'line' && geometry.type === 'LineString') {
    partial = { type: 'line', ...DRAWN.line, geometry,
      style: { ...lastColorSpec('line'), opacity: 1, weight: 3, dashArray: '' } };
  } else if (tool === 'arrow' && geometry.type === 'LineString') {
    partial = { type: 'arrow', arrowHead: 'end', ...DRAWN.arrow, geometry,
      style: { ...lastColorSpec('line'), opacity: 0.9, weight: 3, dashArray: '' } };
  }
  if (!partial) return;
  createItem(partial).then((item) => {
    if (item && !keep) placed(tool, false);
    else if (!item && !store.connected) placed(tool, false); // baglanti yok: cizim saklandi, yenisi baslamasin
    else again(); // basarisizsa ya da Shift basiliysa arac yeniden cizime hazir
  });
}

// ---------------------------------------------------------------- ikon ve etiket

const LAST_ICON_KEY = 'zorby.lastIcon';
function loadLastIcon() {
  try { return JSON.parse(localStorage.getItem(LAST_ICON_KEY) || 'null'); } catch { return null; }
}
function saveLastIcon(spec) {
  try { localStorage.setItem(LAST_ICON_KEY, JSON.stringify(spec)); } catch { /* yerel depo kapali */ }
}

let pickerOpen = false;
async function placeMarker(latlng, quick) {
  if (pickerOpen) return;
  const prev = loadLastIcon();
  let spec = placingSpec(prev);
  let unit = null;
  if (!(quick && prev)) {
    unit = unitField(); // SPEC-v42 3.3: birlik de ayni pencerede (yalniz Kriz Masasi)
    pickerOpen = true;
    // SPEC-v37 2: secicide renk yerine taraf (Kriz Masasi), delegede hicbir sey sorulmaz (panels/party-place.js)
    try { spec = await icons.openIconPicker(spec || undefined, { ...placingPicker(), unit }); } finally { pickerOpen = false; }
  }
  if (!spec) return;
  saveLastIcon(lastIconAfter(prev, spec));
  const names = iconNames(spec.key);
  // seciciden donen spec (key 'mm:'/'zm:' + ColorSpec + shape, size, echelon, headquarters) dogrudan item.icon
  const party = placingItem(spec);
  const { forces, ...extra } = unit ? unit.take() : (lastUnit(spec.key, party.factionId) || { extra: {} }).extra;
  const item = await createItem({
    // SPEC-v37 2.3: secilen tarafin factionId'si ve rengi; "Birlik koy"da gorunurluk de oradan (panels/party-place.js)
    type: 'marker', ...given(names.tr, names.en), ...party, ...(forces ? { forces } : {}),
    geometry: { type: 'Point', coordinates: [round6(latlng.lng), round6(latlng.lat)] },
  }, {
    extra,
    // SPEC-v44 1.7 (D-18): tarafi olan birlik ikonu "Türkiye Tank 1" gibi dogar
    named: party.factionId && icons.isMilitaryIcon(spec.key) ? (layerId) => autoUnitName(store.raw, { ...party, layerId, label: names.tr, labelEn: names.en }) : null,
  });
  if (item) placed('marker', quick);
}

async function placeLabel(latlng, keep = false) {
  const text = await ctx.ui.promptBox(t('Metin etiketi', 'Text label'), {
    label: t('Etiket metni', 'Label text'),
    placeholder: t('ör. KUZEY CEPHESİ', 'e.g. NORTHERN FRONT'),
  });
  if (text === null || text === undefined) return;
  const value = String(text).trim();
  if (!value) { ctx.ui.toast(t('Etiket metni boş olamaz', 'The label text cannot be empty'), 'error'); return; }
  // tek kutu (SPEC-v3 1): metin hangi dilde yazildiysa oyle kalir
  const item = await createItem({
    type: 'label', title: value.slice(0, 200),
    geometry: { type: 'Point', coordinates: [round6(latlng.lng), round6(latlng.lat)] },
    style: { paletteId: '', color: '#f8fafc', color2: '#0f172a', pattern: 'solid', fg: '', border: '', fontSize: 14 },
  });
  if (item) placed('label', keep);
}

function round6(v) { return Math.round(v * 1e6) / 1e6; }

// ---------------------------------------------------------------- menzil cemberi

let circleDrag = null; // { start, startPt, moved, temp, label }

function roundKm(km) {
  if (km < 10) return Math.round(km * 10) / 10 || 0.1;
  return Math.round(km);
}

function cancelCircleDrag() {
  if (!circleDrag) return;
  if (circleDrag.temp) circleDrag.temp.remove();
  if (circleDrag.label) circleDrag.label.remove();
  document.removeEventListener('mouseup', onCircleUp);
  circleDrag = null;
  map.dragging.enable();
  setMeasureStatus('');
}

function onCircleDown(e) {
  if (e.originalEvent && e.originalEvent.button !== 0) return;
  // haritanin kaymasini bu surukleme icin kapat (Leaflet'in kendi dinleyicisinden once calisir)
  map.dragging.disable();
  circleDrag = { start: e.latlng, startPt: e.containerPoint, moved: false, temp: null, label: null };
  document.addEventListener('mouseup', onCircleUp);
}

function onCircleMove(e) {
  if (!circleDrag) return;
  if (!circleDrag.moved && e.containerPoint.distanceTo(circleDrag.startPt) < 6) return;
  circleDrag.moved = true;
  const km = roundKm(circleDrag.start.distanceTo(e.latlng) / 1000);
  if (!circleDrag.temp) {
    circleDrag.temp = L.circle(circleDrag.start, { radius: km * 1000, pane: 'zMeasure', color: drawColor(), weight: 2, dashArray: '6 6', fillOpacity: 0.08, interactive: false, pmIgnore: true }).addTo(map);
    circleDrag.label = L.marker(e.latlng, { pane: 'zMeasure', interactive: false, keyboard: false, pmIgnore: true, icon: measureIcon('') }).addTo(map);
  }
  circleDrag.temp.setRadius(km * 1000);
  circleDrag.label.setLatLng(e.latlng);
  circleDrag.label.setIcon(measureIcon(fmtKm(km)));
  setMeasureStatus(t('Yarıçap: {km}', 'Radius: {km}', { km: fmtKm(km) }));
}

async function onCircleUp(ev) {
  if (!circleDrag) return;
  const d = circleDrag;
  const keep = keepTool(ev);
  let endLatLng = null;
  try { endLatLng = map.mouseEventToLatLng(ev); } catch { endLatLng = null; }
  cancelCircleDrag();
  await createCircle(d.start, d.moved && endLatLng ? roundKm(d.start.distanceTo(endLatLng) / 1000) : null, keep);
}

const RADIUS_MAX_KM = 20000;
// v49 H-6: kutuda okunan yaricap. "1.500" Turkcede, "1,500" Ingilizcede bin bes yuzdur; uygulamanin yazdigi bicimle ayni. Panelin
// yaricap kutusu da bu ikisini kullanir (inspector.js)
export const readRadius = (text) => parseNumber(text);
export const radiusText = (km) => inputText(km);
function radiusNote(text) {
  const km = readRadius(text);
  if (km === null || km <= 0) return '';
  return km > RADIUS_MAX_KM
    ? t('En çok {km} çizilir', 'At most {km} is drawn', { km: fmtKm(RADIUS_MAX_KM) })
    : t('{km} çizilecek', '{km} will be drawn', { km: fmtKm(km) });
}

// km null: yaricap sorulur (merkeze tik ya da sag tik menusu "Buradan menzil cemberi")
async function createCircle(center, kmIn, keep) {
  let km = kmIn;
  if (km === null) {
    const v = await ctx.ui.promptBox(t('Menzil çemberi', 'Range circle'), { label: t('Yarıçap (km)', 'Radius (km)'), value: '300', inputMode: 'decimal', note: radiusNote });
    if (v === null || v === undefined) return;
    km = readRadius(v);
  }
  if (!Number.isFinite(km) || km <= 0) { ctx.ui.toast(t('Geçerli bir yarıçap girin (km)', 'Enter a valid radius (km)'), 'error'); return; }
  if (km > RADIUS_MAX_KM) {
    km = RADIUS_MAX_KM;
    ctx.ui.toast(t('Menzil en çok {km} olabilir; çember {km} çizildi', 'A range can be at most {km}; the circle was drawn at {km}', { km: fmtKm(km) }), 'warn', 5000);
  }
  const spec = lastColorSpec('area');
  const item = await createItem({
    type: 'circle', ...rangeName(km), radiusKm: km,
    geometry: { type: 'Point', coordinates: [round6(center.lng), round6(center.lat)] },
    style: { ...spec, fillOpacity: 0.08, opacity: 1, weight: 2, dashArray: '6 6' },
  });
  if (item) placed('circle', keep);
}

// ---------------------------------------------------------------- sag tik menusu eylemleri (contextmenu.js)

// Sag tik menusu: baglanti yokken duzenleme satirlari hic gosterilmez
export function isToolAllowed(key) {
  const tool = TOOLS.find((x) => x.key === key);
  return !!tool && toolAllowed(tool) && !offlineBlocked(tool);
}

// SPEC-v42 3.3: sag tik menusunun "Aynisini koy" satiri: son ikon, son taraf ve bu sekmede son konan birlik. Birlik yoksa ''
export function sameUnitText() {
  const prev = loadLastIcon();
  const last = prev && lastUnit(prev.key, lastParty());
  return last ? last.text : '';
}
export function placeSameAt(latlng) { placeMarker(latlng, true); }

export function placeMarkerAt(latlng) {
  if (!isToolAllowed('marker')) return;
  placeMarker(latlng, false);
}

export function placeLabelAt(latlng) {
  if (!isToolAllowed('label')) return;
  placeLabel(latlng, false);
}

export function placeCircleAt(latlng) {
  if (!isToolAllowed('circle')) return;
  createCircle(latlng, null, false);
}

// Olcu araci acilir ve ilk nokta tiklanan yer olur
export function measureFrom(latlng) {
  if (store.tool !== 'ruler' && !requestTool('ruler')) return;
  clearRuler();
  ruler.points.push(snapLatLng(latlng) || latlng);
  drawRuler();
}

// ---------------------------------------------------------------- cetvel

const ruler = { points: [], finished: false, group: null, rubber: null, radius: null };

function measureIcon(text, cls = '') {
  return L.divIcon({ className: `zm-measure-label ${cls}`, html: text ? `<span>${ctx.ui.escapeHtml(text)}</span>` : '', iconSize: [0, 0] });
}

function ensureRulerGroup() {
  if (!ruler.group) ruler.group = L.layerGroup().addTo(map);
  return ruler.group;
}

function clearRuler() {
  if (ruler.group) ruler.group.clearLayers();
  ruler.points = [];
  ruler.finished = false;
  ruler.rubber = null;
  clearRadius();
  setMeasureStatus('');
}

function totalKm(points) {
  let sum = 0;
  for (let i = 1; i < points.length; i++) {
    sum += turf.distance([points[i - 1].lng, points[i - 1].lat], [points[i].lng, points[i].lat], { units: 'kilometers' });
  }
  return sum;
}

function drawRuler() {
  const g = ensureRulerGroup();
  g.clearLayers();
  ruler.rubber = null;
  const pts = ruler.points;
  if (!pts.length) return;
  if (pts.length > 1) {
    L.polyline(pts, { pane: 'zMeasure', color: '#f59e0b', weight: 2.5, dashArray: '8 6', interactive: false, pmIgnore: true }).addTo(g);
  }
  pts.forEach((p, i) => {
    L.circleMarker(p, { pane: 'zMeasure', radius: 4, color: '#0f172a', weight: 1.5, fillColor: '#f59e0b', fillOpacity: 1, interactive: false, pmIgnore: true }).addTo(g);
    if (i > 0) {
      const a = pts[i - 1];
      const km = turf.distance([a.lng, a.lat], [p.lng, p.lat], { units: 'kilometers' });
      const mid = L.latLng((a.lat + p.lat) / 2, (a.lng + p.lng) / 2);
      L.marker(mid, { pane: 'zMeasure', interactive: false, keyboard: false, pmIgnore: true, icon: measureIcon(fmtKm(km), 'seg') }).addTo(g);
    }
  });
  if (pts.length > 1) {
    const total = fmtKm(totalKm(pts));
    L.marker(pts[pts.length - 1], { pane: 'zMeasure', interactive: false, keyboard: false, pmIgnore: true, icon: measureIcon(t('Toplam {km}', 'Total {km}', { km: total }), 'total') }).addTo(g);
    const n = pts.length - 1;
    setMeasureStatus(ruler.finished
      ? t('Ölçüm: {n} parça, toplam {km}', 'Measure: {n} segments, total {km}', { n, km: total })
      : t('Ölçüm: {n} parça, toplam {km} (çift tıkla bitir)', 'Measure: {n} segments, total {km} (double-click to finish)', { n, km: total }));
  } else {
    setMeasureStatus(t('Ölçüm: sonraki noktaya tıklayın', 'Measure: click the next point'));
  }
}

function onRulerClick(e) {
  if (ruler.finished) { clearRuler(); }
  // birligin ya da etiketin ustune tiklandiysa nokta onun merkezine oturur (iki birlik arasi mesafe)
  const latlng = snapLatLng(e.latlng) || e.latlng;
  const last = ruler.points[ruler.points.length - 1];
  if (last && map.latLngToContainerPoint(last).distanceTo(map.latLngToContainerPoint(latlng)) < 4) {
    // ayni noktaya ikinci tik: olcumu bitir
    if (ruler.points.length > 1) { ruler.finished = true; drawRuler(); }
    return;
  }
  ruler.points.push(latlng);
  drawRuler();
}

function onRulerMove(e) {
  if (radiusMeasure) { updateRadius(e.latlng); return; }
  if (!ruler.points.length || ruler.finished) return;
  const last = ruler.points[ruler.points.length - 1];
  const g = ensureRulerGroup();
  if (!ruler.rubber) {
    ruler.rubber = L.polyline([last, e.latlng], { pane: 'zMeasure', color: '#f59e0b', weight: 1.5, dashArray: '3 5', opacity: 0.8, interactive: false, pmIgnore: true }).addTo(g);
  } else {
    ruler.rubber.setLatLngs([last, e.latlng]);
  }
  const seg = turf.distance([last.lng, last.lat], [e.latlng.lng, e.latlng.lat], { units: 'kilometers' });
  setMeasureStatus(t('Ölçüm: toplam {total} (bu parça {seg})', 'Measure: total {total} (this segment {seg})',
    { total: fmtKm(totalKm(ruler.points) + seg), seg: fmtKm(seg) }));
}

function onRulerDblClick() {
  if (ruler.points.length > 1) { ruler.finished = true; drawRuler(); }
}

// SPEC-v30: olcum gorunum merkezine en yakin dunya kopyasinda kalir. Noktalar tiklandigi (cizildigi) cercevede tutulur;
// gorunum 180'i asip olcumun kopyasi degisince butun noktalar ayni kaydirmayla tasinir (uzunluk degismez) ve yeniden cizilir.
function reshiftRuler() {
  const pts = ruler.points;
  if (!pts.length) return;
  let lo = Infinity;
  let hi = -Infinity;
  for (const p of pts) { lo = Math.min(lo, p.lng); hi = Math.max(hi, p.lng); }
  const s = shiftAt(centerLngOf(map), (lo + hi) / 2);
  if (!s) return;
  ruler.points = pts.map((p) => L.latLng(p.lat, p.lng + s));
  drawRuler();
}

// Alt+surukle ile yaricap olcumu
let radiusMeasure = null; // { center }

function clearRadius() {
  if (ruler.radius) { ruler.radius.forEach((l) => l.remove()); ruler.radius = null; }
}

function onRulerDown(e) {
  const oe = e.originalEvent;
  if (!oe || !oe.altKey || oe.button !== 0) return;
  oe.preventDefault();
  map.dragging.disable();
  clearRadius();
  radiusMeasure = { center: e.latlng };
  const circle = L.circle(e.latlng, { radius: 1, pane: 'zMeasure', color: '#38bdf8', weight: 2, dashArray: '4 4', fillOpacity: 0.06, interactive: false, pmIgnore: true }).addTo(map);
  const line = L.polyline([e.latlng, e.latlng], { pane: 'zMeasure', color: '#38bdf8', weight: 1.5, interactive: false, pmIgnore: true }).addTo(map);
  const marker = L.marker(e.latlng, { pane: 'zMeasure', interactive: false, keyboard: false, pmIgnore: true, icon: measureIcon('', 'radius') }).addTo(map);
  ruler.radius = [circle, line, marker];
  document.addEventListener('mouseup', onRadiusUp);
}

function updateRadius(latlng) {
  if (!radiusMeasure || !ruler.radius) return;
  const [circle, line, marker] = ruler.radius;
  const km = turf.distance([radiusMeasure.center.lng, radiusMeasure.center.lat], [latlng.lng, latlng.lat], { units: 'kilometers' });
  circle.setRadius(km * 1000);
  line.setLatLngs([radiusMeasure.center, latlng]);
  marker.setLatLng(latlng);
  marker.setIcon(measureIcon(`r = ${fmtKm(km)}`, 'radius'));
  setMeasureStatus(t('Yarıçap: {km}', 'Radius: {km}', { km: fmtKm(km) }));
}

function onRadiusUp() {
  document.removeEventListener('mouseup', onRadiusUp);
  radiusMeasure = null;
  map.dragging.enable();
}

// ---------------------------------------------------------------- harita olaylari

function onMapClick(e) {
  switch (store.tool) {
    case 'select':
      // SPEC-v25 7.1, 7.4: secim bekleyen kip ya da coklu secim kipi acikken iska secimi silmez
      if (store.swallowMapClick(e)) break;
      // SPEC-v16 3.1: bos haritaya tik coklu secimi de temizler; iska edilen Shift+tik coklu secimi silmez
      if (store.hasMulti() && e.originalEvent && e.originalEvent.shiftKey) break;
      if (store.selection || store.hasMulti()) store.select(null);
      break;
    case 'marker':
      placeMarker(e.latlng, !!(e.originalEvent && e.originalEvent.shiftKey));
      break;
    case 'label':
      placeLabel(e.latlng, keepTool(e.originalEvent));
      break;
    case 'ruler':
      if (e.originalEvent && e.originalEvent.altKey) return;
      onRulerClick(e);
      break;
    default: break;
  }
}

function onMapDown(e) {
  if (store.tool === 'circle') onCircleDown(e);
  else if (store.tool === 'ruler') onRulerDown(e);
}

function onMapMove(e) {
  if (store.tool === 'circle') onCircleMove(e);
  else if (store.tool === 'ruler') onRulerMove(e);
}

// ---------------------------------------------------------------- kopyala / kes / yapistir (SPEC-v4 3)
//
// Pano bellekte ve localStorage['zorby.clipboard'] ({ v:1, at, by, items }) icinde: ayni tarayicidaki baska sekmede de
// yapistirilabilir. Kopyadan kimlik, sahiplik, duzenleyiciler, gorunurluk, yayin baglari ve zaman alanlari atilir;
// yapistirilan oge hedef katmanin gorunurlugunu alir (SPEC-v3 7).

const CLIP_KEY = 'zorby.clipboard';
// Savas gecmisi (catisma, onarim, istihbarat, deneyim, cephane, kusatma, sarsilma) oge kopyasina gecmez; yeni oge temiz
// baslar. Liste itemcopy.js'de, "Cogalt" ile ortak (gece duzeltme D-1). Pano cikista silinir (api.js clearAuth).
const PASTE_STEP_PX = 24;
let clipMemory = null;
let pasteRun = { at: 0, n: 0 }; // ayni panodan art arda yapistirma sayisi (her biri biraz daha kayar)
let pointer = null; // fare harita ustundeyse son konumu (LatLng)

function cleanForClipboard(item) {
  return cleanItemCopy(item);
}

// Ayni tarayicida baska hesapla oturum acilirsa (or. Kriz Masasinin bilgisayarinda bir delege) Kriz Masasinin
// kopyaladigi gizli oge delegeye gecmesin: pano yalniz Kriz Masasina ya da kopyalayan profilin kendisine acilir.
function clipboardMine(c) {
  if (store.isAdmin()) return true;
  const me = store.raw.me;
  return !!(me && c.by && c.by === me.id);
}

function readClipboard() {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(CLIP_KEY) || 'null'); } catch { saved = null; }
  const ok = (c) => c && c.v === 1 && Array.isArray(c.items) && c.items.length && clipboardMine(c);
  if (ok(saved) && (!ok(clipMemory) || saved.at >= clipMemory.at)) return saved;
  return ok(clipMemory) ? clipMemory : null;
}

export function hasClipboard() {
  return !!readClipboard();
}

function canCopyItem(item) {
  return !!item && store.canAuthor() && (isFullAdmin() || store.canEdit(item));
}

export function canCopy(id) {
  return canCopyItem(store.view().itemsById.get(id));
}

export function canCut(id) {
  const item = store.view().itemsById.get(id);
  return canCopyItem(item) && canDeleteItem(item);
}

export function canPaste() {
  return store.canAuthor();
}

function selectedItemId() {
  return store.selection && store.selection.kind === 'item' ? store.selection.id : null;
}

// Panoya yazar; id verilmezse secili oge
export function copyItem(id, { quiet = false, cut = false } = {}) {
  const sid = id || selectedItemId();
  return sid ? copyItems([sid], { quiet, cut }) : false;
}

// SPEC-v16 3.1: birden cok ogeyi ayni pano bicimiyle ({ v: 1, items }) yazar. Biri kopyalanamiyorsa hicbiri yazilmaz.
// cut: kesildi; ulke panoda ulke olarak da durur (SPEC-v47 A1)
export function copyItems(ids, { quiet = false, cut = false } = {}) {
  const v = store.view();
  const items = [];
  for (const sid of Array.isArray(ids) ? ids : []) {
    const viewItem = v.itemsById.get(sid);
    if (!canCopyItem(viewItem)) return false;
    items.push(cleanForClipboard((isFullAdmin() && store.rawItem(sid)) || viewItem));
  }
  if (!items.length) return false;
  // SPEC-v25 5.15: ids ve sid komutanlik bagini kopyaya tasir (yalniz ayni komiteye yapistirinca; itemcopy.js copyArgs)
  const clip = {
    v: 1, at: Date.now(), by: (store.raw.me && store.raw.me.id) || '', items,
    ids: items.map((_, i) => ids[i]), sid: (store.raw.session && store.raw.session.id) || '',
  };
  const states = cut && isFullAdmin() ? cutStates(clip.ids.map((x) => store.rawItem(x))) : [];
  // v49 H-2: yapistirilamayacak secim kopyalanmaz, kesilmez (kesme silmeden once buradan gecer)
  const problem = isFullAdmin() && items.length > 1 ? createManyProblem(items.map((it, i) => states[i] || it), 'copy') : null;
  if (problem) { if (ctx) ctx.ui.toast(t(problem.tr, problem.en), 'error', 7000); return false; }
  if (states.some(Boolean)) clip.states = states;
  clipMemory = clip;
  try { localStorage.setItem(CLIP_KEY, JSON.stringify(clip)); } catch { /* yerel depo kapali: bellekte kalir */ }
  pasteRun = { at: clip.at, n: 0 };
  if (!quiet && ctx) {
    ctx.ui.toast(items.length === 1 ? t('Kopyalandı. {key} ile yapıştırın', 'Copied. Paste it with {key}', { key: hintOf('paste') })
      : t('{n} öğe kopyalandı. {key} ile yapıştırın', '{n} items copied. Paste them with {key}', { n: items.length, key: hintOf('paste') }), 'ok');
  }
  return true;
}

// Kopyalar ve onaysiz siler (geri alinamaz; bildirim yapistirmayi hatirlatir)
export async function cutItem(id) {
  const sid = id || selectedItemId();
  if (!sid || !canCut(sid)) return false;
  if (!copyItem(sid, { quiet: true, cut: true })) return false;
  const it = store.rawItem(sid);
  if (it && it.type === 'polygon' && it.kind === 'state') return deleteItemInteractive(sid); // SPEC-v46 3.7: ulkenin topragi sorulmadan sahipsiz kalmasin
  const r = await ctx.ui.guard(ctx.op('item:delete', { id: sid }), t('Kesildi, {key} ile yapıştırın', 'Cut. Paste it with {key}', { key: hintOf('paste') }));
  if (r === undefined) return false;
  if (selectedItemId() === sid) store.select(null);
  return true;
}

function shiftCoords(c, dLng, dLat) {
  if (typeof c[0] === 'number') return [round6(c[0] + dLng), round6(Math.max(-85, Math.min(85, c[1] + dLat)))];
  return c.map((x) => shiftCoords(x, dLng, dLat));
}

// Ogenin merkezi [lng, lat]: nokta ve menzilde kendisi, digerlerinde sinir kutusunun ortasi
function itemCenter(item) {
  const g = item.geometry;
  if (!g) return null;
  if (g.type === 'Point') return g.coordinates;
  try {
    const b = turf.bbox(drawGeomOf(g)); // SPEC-v30: 180'de kesik bicimli cokgende dikissiz cizimin kutusu
    return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
  } catch {
    return labelPoint(g);
  }
}

// Ortak merkez ve ogelerin ortak cerceveye kaydirmalari: 180'in iki yanindaki ya da baska dunya kopyasinda saklanan ogeler yan
// yana sayilir (v49 H-3)
function groupCenter(items) {
  const at = items.map(itemCenter);
  const near = tightShifts(at.map((p) => p && [p[0], p[0]]));
  if (!near) return null;
  const pts = at.map((p, i) => p && [p[0] + near.shifts[i], p[1]]).filter(Boolean);
  const lng = pts.reduce((a, p) => a + p[0], 0) / pts.length;
  const lat = pts.reduce((a, p) => a + p[1], 0) / pts.length;
  return { center: L.latLng(lat, lng), shifts: near.shifts };
}

// Yapistirilan ogenin sekli: ortak cerceve + grubun kaydirmasi, sonra kendi merkezi -180..180'e
function pastedGeometry(src, dLng, dLat) {
  return homeGeometry({ type: src.geometry.type, coordinates: shiftCoords(src.geometry.coordinates, dLng, dLat) });
}

function pasteLayerId(srcLayerId) {
  const layer = srcLayerId ? store.view().layersById.get(srcLayerId) : null;
  return layer && !layer.locked ? layer.id : '';
}

// Imlecsiz yapistirmanin cikis noktasi: ozgun konum ekrandaysa orasi. SPEC-v30: ozgun oge gorunum merkezine en yakin dunya
// kopyasinda cizilir; saklanan konum ekranda degil ama cizili kopyasi ekrandaysa o kopya (yapistirilan oge gorunen ozgunun
// yanina duser; asagida hedef yine ozgunun cercevesine sarilir). Ikisi de ekranda degilse ekranin ortasi (yapistirilan oge
// gorunsun).
export function pasteOrigin(m, center) {
  const bounds = m.getBounds();
  if (bounds.contains(center)) return center;
  const near = L.latLng(center.lat, nearLng(m, center.lng));
  if (near.lng !== center.lng && bounds.contains(near)) return near;
  return m.getCenter();
}

// at: LatLng (sag tik "Yapistir" ya da fare harita ustunde) ya da null (ozgun konumun sag-alti)
export async function pasteClipboard(at = null) {
  if (!canPaste()) return 0;
  const clip = readClipboard();
  if (!clip) return 0;
  const group = groupCenter(clip.items);
  if (!group) return 0;
  const { center, shifts } = group;
  // SPEC-v47 A1: kesilen ulke kendi topragina doner; imlecsiz yapistirmada yanindakiler de eski yerine
  const lands = isFullAdmin() ? pastedStates(clip, store.raw.session && store.raw.session.id, (id) => !!store.rawItem(id)) : [];
  let target = at ? L.latLng(at) : null;
  if (!target && lands.some(Boolean)) target = center;
  if (!target) {
    if (pasteRun.at !== clip.at) pasteRun = { at: clip.at, n: 0 };
    pasteRun.n += 1;
    const origin = pasteOrigin(map, center);
    const p = map.latLngToContainerPoint(origin).add([PASTE_STEP_PX * pasteRun.n, PASTE_STEP_PX * pasteRun.n]);
    target = map.containerPointToLatLng(p);
  }
  // dunya kopyasinda tiklanmissa hedef ozgun merkezle ayni dunyaya getirilir
  const wrapped = center.lng + ((((target.lng - center.lng) % 360) + 540) % 360) - 180;
  const dLng = wrapped - center.lng;
  const dLat = target.lat - center.lat;
  // SPEC-v16 3.3 (kol A3): Kriz Masasinin cok ogeli yapistirmasi tek items:createMany; delege ve tek oge asagidaki yolda
  if (isFullAdmin() && clip.items.length > 1) return pasteMany(clip, shifts.map((s) => s + dLng), dLat, lands);
  let fallback = '';
  let lastId = null;
  let done = 0;
  const sources = copyIdsOf(clip); // SPEC-v25 5.15, 12.1: kaynak kimlikleri (eski pano null)
  for (const [i, src] of clip.items.entries()) {
    let layerId = pasteLayerId(src.layerId);
    if (!layerId) {
      if (!fallback) fallback = await ensureItemLayerId();
      layerId = fallback;
    }
    if (!layerId) {
      if (typeof layersPanel.ensureActiveLayer !== 'function') ctx.ui.toast(t('Öğe eklenecek uygun bir katman yok', 'There is no suitable layer to add the item to'), 'error');
      break;
    }
    if (!store.isLayerShown(layerId)) store.setLayerShown(layerId, true);
    const item = JSON.parse(JSON.stringify(lands[i] || src));
    item.layerId = layerId;
    if (!lands[i]) item.geometry = pastedGeometry(src, shifts[i] + dLng, dLat);
    const data = await ctx.ui.guard(ctx.op('item:create', { item, ...(sources ? copyArgs([sources[i]], clip.sid) : {}) }));
    if (!data || !data.item) break;
    if (lands[i]) rememberBack(clip, [data.item.id]);
    lastId = data.item.id;
    done++;
  }
  if (lastId) store.select({ kind: 'item', id: lastId });
  if (done) {
    ctx.ui.toast(done === 1
      ? t('1 öğe yapıştırıldı', '1 item pasted')
      : t('{n} öğe yapıştırıldı', '{n} items pasted', { n: done }), 'ok');
  }
  return done;
}

// Panodaki ulke haritaya dondu: yeni kimligi panoya yazilir ki ikinci yapistirma ayni topraga ikinci bir ulke koymasin
function rememberBack(clip, ids) {
  clip.back = ids;
  clipMemory = clip;
  try { localStorage.setItem(CLIP_KEY, JSON.stringify(clip)); } catch { /* yerel depo kapali: bellekte kalir */ }
}

// SPEC-v16 3.3 (kol A3): tek islem, tek geri al adimi. 500 ogeyi ya da 4 MB'i asan istek gonderilmez, neden sayisiyla
// soylenir (shared/create-many.js); katman eklenemezse hicbiri gonderilmez. Yapistirilanlar secilir.
// dLngs: ogelerin sirasiyla kendi kaydirmasi (ortak cerceve + grup)
async function pasteMany(clip, dLngs, dLat, lands = []) {
  const srcs = clip.items;
  const tooMany = srcs.length > CREATE_MANY_MAX ? createManyProblem(srcs, 'paste') : null;
  if (tooMany) { ctx.ui.toast(t(tooMany.tr, tooMany.en), 'error'); return 0; }
  let fallback = '';
  const items = [];
  const layers = new Set();
  for (const [i, src] of srcs.entries()) {
    let layerId = pasteLayerId(src.layerId);
    if (!layerId) {
      if (!fallback) fallback = await ensureItemLayerId();
      layerId = fallback;
    }
    if (!layerId) {
      if (typeof layersPanel.ensureActiveLayer !== 'function') ctx.ui.toast(t('Öğe eklenecek uygun bir katman yok', 'There is no suitable layer to add the item to'), 'error');
      return 0;
    }
    layers.add(layerId);
    const item = JSON.parse(JSON.stringify(lands[i] || src));
    item.layerId = layerId;
    if (!lands[i]) item.geometry = pastedGeometry(src, dLngs[i], dLat);
    items.push(item);
  }
  const problem = createManyProblem(items, 'paste');
  if (problem) { ctx.ui.toast(t(problem.tr, problem.en), 'error'); return 0; }
  for (const layerId of layers) if (!store.isLayerShown(layerId)) store.setLayerShown(layerId, true);
  const n = items.length;
  const data = await ctx.ui.guard(ctx.op('items:createMany', { items, ...clipArgs(clip) }), t('{n} öğe yapıştırıldı', '{n} items pasted', { n }));
  if (!data || !Array.isArray(data.ids)) return 0;
  if (lands.some(Boolean)) rememberBack(clip, data.ids);
  store.selectMany(data.ids);
  return data.ids.length;
}

// Sayfada secili metin varsa Ctrl+C/X/V tarayicinin
function hasTextSelection() {
  const sel = window.getSelection ? window.getSelection() : null;
  return !!(sel && !sel.isCollapsed && String(sel).trim());
}

// ---------------------------------------------------------------- klavye

// Kisayol harfi: once tusun urettigi harf (Turkce F klavyede de dogru), Latin harf degilse fiziksel tus
export function shortcutLetter(e) {
  const k = String(e.key || '').toLowerCase();
  if (/^[a-z]$/.test(k)) return k;
  const m = /^Key([A-Z])$/.exec(e.code || '');
  return m ? m[1].toLowerCase() : k;
}

export function shortcutsBlocked(e) {
  const app = document.getElementById('screen-app');
  if (app && app.hidden) return true;
  if (document.querySelector('.modal-backdrop')) return true;
  if (document.body.classList.contains('modal-open')) return true;
  const target = e.target;
  if (target && target.closest && target.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]')) return true;
  return false;
}

function focusMapContainer() {
  const c = map && map.getContainer ? map.getContainer() : null;
  if (!c) return;
  if (!c.hasAttribute('tabindex')) c.setAttribute('tabindex', '0');
  try { c.focus({ preventScroll: true }); } catch { /* odak verilemedi */ }
}

function selectedItem() {
  const s = store.selection;
  if (!s || s.kind !== 'item') return null;
  return store.view().itemsById.get(s.id) || null;
}

// v49 H-5, H-10: yarim is varken geri alma tuslari onundur, haritadaki kayda ve secili ogeye dokunmaz. Doner: yarim is var mi.
// back: son nokta (cizim, olcum), son dugum hareketi (sinir) ya da surulen cember geri alinir; nokta kalmayinca arac acik kalir
function halfDone(back = false) {
  if (store.tool === 'editBorders') {
    if (!isBorderEditDirty()) return false;
    if (back) undoBorderStep();
    return true;
  }
  if (circleDrag) { if (back) cancelCircleDrag(); return true; }
  if (store.tool === 'ruler') {
    if (!ruler.points.length && !ruler.radius) return false;
    if (back && ruler.radius) clearRadius();
    else if (back) {
      ruler.points.pop();
      ruler.finished = false;
      if (ruler.points.length) drawRuler(); else clearRuler();
    }
    return true;
  }
  const pm = map && map.pm && map.pm.globalDrawModeEnabled() ? map.pm : null;
  const shape = pm && pm.Draw[pm.Draw.getActiveShape()];
  const n = shape && Array.isArray(shape._markers) ? shape._markers.length : 0;
  if (!n) return false;
  if (back && n > 1) shape._removeLastVertex();
  else if (back) { pm.disableDraw(); activate(store.tool); }
  return true;
}

// Ctrl+Z ve Backspace adim geri; ileri al ve Delete yutulur (yarim cizimde haritanin baska bir yerini degistirmesin)
function onHalfDoneKey(e) {
  const mod = (e.ctrlKey || e.metaKey) && !e.altKey;
  const letter = mod ? shortcutLetter(e) : '';
  const back = (letter === 'z' && !e.shiftKey) || (e.key === 'Backspace' && !mod && !e.altKey);
  if (!back && letter !== 'z' && letter !== 'y' && e.key !== 'Delete') return false;
  if (!halfDone(back)) return false;
  e.preventDefault();
  return true;
}

function onKeyDown(e) {
  if (shortcutsBlocked(e)) return;
  if (onHalfDoneKey(e)) return;
  const key = e.key;
  if (key === 'Escape') {
    if (store.tool === 'ruler' && (ruler.points.length || ruler.radius)) { clearRuler(); return; }
    if (store.tool !== 'select') { requestTool('select'); return; }
    // SPEC-v16 3.1: Esc coklu secimi temizler, odak haritaya doner (K-17)
    if (store.hasMulti()) { store.select(null); focusMapContainer(); return; }
    if (store.selection) store.select(null);
    return;
  }
  const mod = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey;
  const letter = mod ? shortcutLetter(e) : '';
  if (mod && letter === 'd') {
    // SPEC-v16 3.3 (kol A3): coklu secimde coklu Cogalt (multisel-copy.js); tekli davranis asagida aynen
    if (store.hasMulti() && store.canMultiSelect()) {
      e.preventDefault();
      store.emit('multi:duplicate');
      return;
    }
    const item = selectedItem();
    if (item && isFullAdmin()) {
      e.preventDefault();
      duplicateItem(item.id);
    }
    return;
  }
  if (mod && (letter === 'c' || letter === 'x' || letter === 'v')) {
    if (hasTextSelection()) return;
    if (letter === 'v') {
      if (!canPaste() || !hasClipboard()) return;
      e.preventDefault();
      pasteClipboard(pointer);
      return;
    }
    const item = selectedItem();
    if (!item) return;
    if (letter === 'c' && canCopy(item.id)) { e.preventDefault(); copyItem(item.id); }
    if (letter === 'x' && canCut(item.id)) { e.preventDefault(); cutItem(item.id); }
    return;
  }
  if (key === 'Delete' || key === 'Backspace') {
    const item = selectedItem();
    if (item && store.canEdit(item)) {
      e.preventDefault();
      if (!e.repeat) deleteItemInteractive(item.id); // basili tutulan tus yarim cizimi bitirince silme sorusuna gecmesin
    }
    return;
  }
  // v24 duzeltme K11: odak haritadayken Enter isareti (Birlik koy dahil) haritanin ortasina koyar; Shift+Enter son ikonla
  if (key === 'Enter' && store.tool === 'marker' && map && e.target === map.getContainer() && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) {
    e.preventDefault();
    placeMarker(map.getCenter(), e.shiftKey);
    return;
  }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  // harf eslemesi (Turkce F klavyede de dogru tus); fiziksel tus kodu kullanilmaz
  const k = String(key || '').toLowerCase();
  const tool = k.length === 1 ? TOOLS.find((x) => x.short.toLowerCase() === k) : null;
  if (!tool || !toolAllowed(tool) || !letterAllowed(e)) return; // SPEC-v25 8.2a, 8.3: menude ve anahtar kapaliyken olu
  e.preventDefault();
  requestTool(tool.key);
}

// ---------------------------------------------------------------- kisayol listesi

// Yardim/kisayol listesi ("?" penceresi); satirlar tek tablodan (shortcuts.js SHORTCUTS, SPEC-v25 8.1)
export function shortcutList() {
  return shortcutRows({ all: true }).map((row) => ({ ...row, levelLabel: label(LEVEL_LABELS[row.level]) }));
}

const LEVEL_LABELS = {
  all: { label: 'Herkes', labelEn: 'Everyone' },
  author: { label: 'Çizim izni olanlar', labelEn: 'Users who can draw' },
  admin: { label: 'Kriz Masası', labelEn: 'Crisis Staff' },
};

// ---------------------------------------------------------------- acilis

// Cizim kutuphanesinin ayarlari. Cizim izni sonradan verilen delegede kutuphane de sonradan gelir (main-app.js watchNeed)
export function bindPm() {
  if (!map || !map.pm) return;
  // kutuphanenin Turkcesi "Ilk tepe noktasini yerlestirmek icin tiklayin", "mevcut herhangi bir isaretciyi tiklayin" diyordu
  const plain = { firstVertex: 'İlk noktayı koymak için tıklayın', continueLine: 'Sıradaki noktaya tıklayın', finishLine: 'Bitirmek için son noktaya yeniden tıklayın', finishPoly: 'Bitirmek için ilk noktaya tıklayın' };
  try { if (getLang() === 'en') map.pm.setLang('en'); else map.pm.setLang('tr', { tooltips: plain }, 'tr'); } catch { /* dil paketi yoksa Ingilizce kalir */ }
  map.pm.setGlobalOptions({
    snappable: true,
    snapDistance: 12,
    panes: { vertexPane: 'zMeasure', layerPane: 'zMeasure', markerPane: 'zMeasure' },
  });
  map.off('pm:create', onGeomanCreate).on('pm:create', onGeomanCreate);
}

export function initDraw(c) {
  ctx = c;
  map = c.map;
  store = c.store;
  bindPm();
  map.on('click', onMapClick);
  map.on('mousedown', onMapDown);
  map.on('mousemove', onMapMove);
  // yapistirma konumu: fare harita ustundeyse son noktasi
  map.on('mousemove', (e) => { pointer = e.latlng; });
  map.getContainer().addEventListener('mouseleave', () => { pointer = null; });
  map.on('dblclick', () => { if (store.tool === 'ruler') onRulerDblClick(); });
  map.on('moveend', reshiftRuler);
  store.on('tool', onTool);
  store.on('mapPick', (target) => onPick(target)); // birlestirme aracinda tiklanan ulke ya da oge (render.js, countries-core.js)
  store.on('multiAdd', updateToolbarActive); // SPEC-v25 7.1
  bindPlacing({ requestTool });
  store.on('selection', () => { if (store.tool === 'transfer') setTransferHint(); });
  store.on('change', (d) => { if (!d || d.full || d.profiles) refreshToolbarIfNeeded(); });
  store.on('viewAs', refreshToolbarIfNeeded);
  store.on('connection', syncToolbarOffline);
  retryOnReconnect(store, () => { sendHeld(); });
  store.on('pendingWrites:discard', dropHeld);
  document.addEventListener('keydown', onKeyDown);
  document.addEventListener('keydown', (e) => { if (e.key === 'Shift') shiftHeld = true; }, true);
  document.addEventListener('keyup', (e) => { if (e.key === 'Shift') shiftHeld = false; }, true);
  window.addEventListener('blur', () => { shiftHeld = false; });
  // cetvelde Alt birakilinca tarayici menusu odak almasin
  document.addEventListener('keyup', (e) => { if (e.key === 'Alt' && store.tool === 'ruler') e.preventDefault(); });
  toolbarSig = '';
  refreshToolbarIfNeeded();
  activate(store.tool);
  try {
    initContextMenu(c);
  } catch (e) {
    console.error('[draw] sağ tık menüsü kurulamadı', e);
  }
}

export const init = initDraw;
