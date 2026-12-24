// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Klavye kisayollarinin tek kaydi (docs/SPEC-v25.md 8).
// Ipuclari, menuler, panel dugmeleri ve "?" penceresi bu tablodan okur. Hafif modul: agir baglari olan dagitici (match, when, run)
// shortcut-keys.js'tedir ve initShortcuts ile yuklenir; tabloya kendi islevlerini yazar.
// Satir: { id, keys: [[tus, ...], ...], group, level: 'all'|'author'|'admin', label, hintOnly?, mouse?, also?, scope?, match?, when?,
// run? }. draw.js, undo.js, homeview.js, roundplay.js, printmap.js ve multisel.js kendi yollarini korur; satirlari hintOnly durur.
// keys icinde 'Mod' Ctrl ya da Cmd, 'Pan' Ctrl ya da Option (Mac) olarak gosterilir.
import { store } from './store.js';
import { t } from '/shared/i18n.js';
import { isMac, modLabel, singleKeysOn } from './modkey.js';
import { pageLeaving } from './leaving.js';

export { isMac, modLabel, singleKeysOn, setSingleKeys } from './modkey.js';

const ARROW_KEYS = '← ↑ → ↓';
const COMMAND_WORDS = 'hq karargah komutanlik headquarters command';

// Kim kullanabilir
export function usable(level) {
  if (level === 'all') return true;
  if (level === 'author') return store.canAuthor();
  return store.isAdmin() && !store.isViewingAs();
}

const within = (e, selector) => !!(e.target && typeof e.target.closest === 'function' && e.target.closest(selector));
export const inMenu = (e) => within(e, '.menu-pop, .zm-cmenu, [role=menu], [role=listbox]'); // 8.2a

// draw.js'in arac harfleri de ayni kurala uyar (8.2a, 8.3)
export function letterAllowed(e) {
  return singleKeysOn() && !inMenu(e);
}

// Cizim araclarinin adi ve yetkisi draw.js'ten gelir (dongu olmasin diye draw.js kaydeder)
const tools = new Map();
export function registerTools(list) {
  for (const x of list) tools.set(x.key, x);
}

// ---------------------------------------------------------------- tablo (8.4)

const toolRow = (key, short, group) => ({
  id: `tool.${key}`, keys: [[short]], group, hintOnly: true, single: true,
  get level() { return (tools.get(key) || { level: 'all' }).level; }, get label() { return (tools.get(key) || { label: '' }).label; },
});
const row = (def, tr, en) => Object.defineProperty(def, 'label', { enumerable: true, get: () => t(tr, en) });
const hint = (def, tr, en) => row({ ...def, hintOnly: true }, tr, en);

export const SHORTCUTS = [
  // Genel
  hint({ id: 'help', keys: [['?']], group: 'general', level: 'all', single: true }, 'Bu listeyi aç', 'Open this list'),
  hint({ id: 'esc', keys: [['Esc']], group: 'general', level: 'all' }, 'Kipi, aracı ya da çizimi bırak, seçimi kaldır', 'Leave the mode, tool or drawing, clear the selection'),
  hint({ id: 'undo', keys: [['Mod', 'Z']], group: 'general', level: 'admin' }, 'Son hamlemi geri al', 'Undo my last change'),
  hint({ id: 'redo', keys: [['Mod', 'Y'], ['Mod', 'Shift', 'Z']], group: 'general', level: 'admin' }, 'Geri aldığımı ileri al', 'Redo what I undid'),
  hint({ id: 'print', keys: [['Mod', 'P']], group: 'general', level: 'all' }, 'Haritayı yazdır', 'Print the map'),
  row({ id: 'leftTabs', keys: [['Alt', '1..5']], group: 'general', level: 'all' }, 'Sol sekmeler', 'Left tabs'),
  // Harita
  row({ id: 'search', keys: [['/']], group: 'map', level: 'all', single: true }, 'Haritada ara', 'Search the map'),
  row({ id: 'home', keys: [['0'], ['Home']], group: 'map', level: 'all' }, 'Açılış görünümü', 'Opening view'),
  row({ id: 'zoomIn', keys: [['+']], group: 'map', level: 'all', single: true }, 'Yakınlaştır', 'Zoom in'),
  row({ id: 'zoomOut', keys: [['-']], group: 'map', level: 'all', single: true }, 'Uzaklaştır', 'Zoom out'),
  row({ id: 'pan', keys: [['Pan', ARROW_KEYS]], group: 'map', level: 'all' }, 'Seçim varken de haritayı gezdir', 'Pan the map even with a selection'),
  row({ id: 'commandLinks', keys: [['Y']], group: 'map', level: 'all', single: true, also: COMMAND_WORDS }, 'Bağ çizgilerini aç, kapa', 'Toggle link lines'),
  // Secim
  hint({ id: 'shiftClick', keys: [['Shift', t('tık', 'click')]], group: 'selection', level: 'admin', mouse: true }, 'Seç aracında öğeyi seçime ekle ya da seçimden çıkar', 'With the select tool, add an item to the selection or remove it'),
  hint({ id: 'shiftDrag', keys: [['Shift', t('sürükle', 'drag')]], group: 'selection', level: 'admin', mouse: true },
    'Seç aracında kutu ile seç (seçime ekler; öğenin üstünde değil, boş haritada ya da ülkede başlar)', 'With the select tool, box select (adds to the selection; starts on empty map or a country, not on an item)'),
  row({ id: 'multiMode', keys: [['Q']], group: 'selection', level: 'admin', single: true }, 'Çoklu seç kipi', 'Multi-select mode'),
  row({ id: 'selectVisible', keys: [['Mod', 'A']], group: 'selection', level: 'admin' }, 'Görünen birlikleri seç (odak haritadayken)', 'Select visible units (focus on the map)'),
  row({ id: 'focus', keys: [['O']], group: 'selection', level: 'all', single: true }, 'Seçime odaklan', 'Focus the selection'),
  row({ id: 'nextUnit', keys: [['N']], group: 'selection', level: 'all', single: true }, 'Sonraki birlik (hedef seçerken sonraki aday)', 'Next unit (next candidate while picking)'),
  row({ id: 'prevUnit', keys: [['Shift', 'N']], group: 'selection', level: 'all', single: true }, 'Önceki birlik', 'Previous unit'),
  row({ id: 'nudge', keys: [[ARROW_KEYS]], group: 'selection', level: 'all' }, 'Seçimi kaydır; seçim yoksa haritayı gezdir', 'Nudge the selection; pan the map without one'),
  row({ id: 'nudgeBig', keys: [['Shift', ARROW_KEYS]], group: 'selection', level: 'all' }, 'Seçimi 4 kat kaydır', 'Nudge the selection 4x'),
  hint({ id: 'delete', keys: [['Delete']], group: 'selection', level: 'author' }, 'Seçili öğeyi sil (çoklu seçimde onaylı)', 'Delete the selected item (with confirmation for several)'),
  hint({ id: 'copy', keys: [['Mod', 'C']], group: 'selection', level: 'author' }, 'Seçili öğeyi ya da öğeleri kopyala', 'Copy the selected item or items'),
  hint({ id: 'cut', keys: [['Mod', 'X']], group: 'selection', level: 'author' }, 'Seçili öğeyi ya da öğeleri kes', 'Cut the selected item or items'),
  hint({ id: 'paste', keys: [['Mod', 'V']], group: 'selection', level: 'author' }, 'Yapıştır (fare haritadaysa farenin olduğu yere)', 'Paste (at the mouse pointer when it is over the map)'),
  hint({ id: 'duplicate', keys: [['Mod', 'D']], group: 'selection', level: 'admin' }, 'Seçimi çoğalt (tek adım)', 'Duplicate the selection (one step)'),
  // Birlik ve komutanlik
  row({ id: 'split', keys: [['D']], group: 'units', level: 'admin', single: true }, 'Birliği böl', 'Split unit'),
  row({ id: 'splitHalf', keys: [['Shift', 'D']], group: 'units', level: 'admin', single: true }, 'İkiye böl (sayı sormadan)', 'Split in half (without asking)'),
  row({ id: 'merge', keys: [['J']], group: 'units', level: 'admin', single: true }, 'Birlikleri birleştir', 'Merge units'),
  row({ id: 'commandAttach', keys: [['K']], group: 'units', level: 'admin', single: true, also: COMMAND_WORDS }, 'Komutanlığa bağla', 'Attach to a command'),
  row({ id: 'commandCreate', keys: [['Shift', 'K']], group: 'units', level: 'admin', single: true, also: COMMAND_WORDS },
    'Bu birliklerden komutanlık kur; seçim yoksa komutanlık koy', 'Create a command from these units; without a selection, place one'),
  row({ id: 'commandSelect', keys: [['H']], group: 'units', level: 'all', single: true, also: COMMAND_WORDS },
    'Komutanlığın bütün birliklerini seç (delegede vurgula); yeniden basınca bir üst', 'Select (highlight) all units of the command; press again for one level up'),
  // Catisma
  row({ id: 'attack', keys: [['F']], group: 'battle', level: 'admin', single: true }, 'Saldır', 'Attack'),
  row({ id: 'strike', keys: [['U']], group: 'battle', level: 'admin', single: true }, 'Uzaktan vur', 'Ranged strike'),
  row({ id: 'lastReport', keys: [['E']], group: 'battle', level: 'admin', single: true }, 'Son çatışma raporunu aç', 'Open the last battle report'),
  row({ id: 'pickEnter', keys: [['Enter']], group: 'battle', level: 'admin', scope: 'pick' }, 'Hedef seçerken: vurgulanan adayı onayla', 'While picking a target: confirm the highlighted candidate'),
  // Kontrol gruplari
  row({
    id: 'groupAssign', keys: [['Ctrl', '1..9']], group: 'groups', level: 'admin',
    get note() { return isMac() ? t('sistem bu tuşu almış olabilir; menüden atayın', 'the system may have taken this key; assign from the menu') : ''; },
  }, 'Seçimi gruba ata', 'Assign the selection to a group'),
  row({ id: 'groupAdd', keys: [['Ctrl', 'Shift', '1..9']], group: 'groups', level: 'admin' }, 'Seçimi gruba ekle', 'Add the selection to a group'),
  row({ id: 'group', keys: [['1..9']], group: 'groups', level: 'admin', single: true }, 'Grubu seç; hemen yeniden basınca odaklan', 'Select a group; press again at once to focus it'),
  // Cizim
  toolRow('select', 'V', 'draw'), toolRow('marker', 'M', 'draw'), toolRow('polygon', 'P', 'draw'), toolRow('line', 'L', 'draw'), toolRow('arrow', 'A', 'draw'),
  toolRow('circle', 'C', 'draw'), toolRow('label', 'T', 'draw'), toolRow('ruler', 'R', 'draw'),
  hint({ id: 'enterPlace', keys: [['Enter']], group: 'draw', level: 'author' }, 'İşaret aracında, odak haritadayken: haritanın ortasına koy', 'With the marker tool, focus on the map: place at the center'),
  hint({ id: 'shiftPlace', keys: [['Shift', t('tık', 'click')]], group: 'draw', level: 'author', mouse: true }, 'İşaret aracında son ikonu doğrudan koy', 'With the marker tool, place the last icon directly'),
  hint({ id: 'lastPoint', keys: [['Mod', 'Z'], ['Backspace']], group: 'draw', level: 'all', scope: 'draw' }, 'Çizerken, ölçerken ve sınır düzenlerken son noktayı geri al', 'Take back the last point while drawing, measuring or editing a border'),
  hint({ id: 'altMeasure', keys: [['Alt', t('sürükle', 'drag')]], group: 'draw', level: 'all', mouse: true }, 'Ölç aracında yarıçap ölç', 'Measure a radius with the measure tool'),
  // Sinirlar
  toolRow('editBorders', 'B', 'borders'), toolRow('transfer', 'X', 'borders'), toolRow('split', 'S', 'borders'), toolRow('merge', 'G', 'borders'),
  // Sunum: ayni tuslarin yalniz o haldeki isi
  hint({ id: 'presentView', keys: [['1..9']], group: 'present', level: 'admin', scope: 'present' }, 'Sunumda kayıtlı görünüme git', 'Go to a saved view while presenting'),
];

export const GROUPS = [
  ['general', 'Genel', 'General'], ['map', 'Harita', 'Map'], ['selection', 'Seçim', 'Selection'], ['units', 'Birlik ve komutanlık', 'Units and commands'],
  ['battle', 'Çatışma', 'Battle'], ['groups', 'Kontrol grupları', 'Control groups'], ['draw', 'Çizim', 'Drawing'], ['borders', 'Sınırlar', 'Borders'], ['present', 'Sunum', 'Presentation'],
].map(([key, tr, en]) => ({ key, get label() { return t(tr, en); } }));

// kol 3'un dugme adlari (command-actions.js keyHint) tablo satirlarina gider
const ALIAS = { focusSelection: 'focus', attach: 'commandAttach', command: 'commandCreate' };
const keyName = (k) => (k === 'Mod' ? modLabel() : k === 'Pan' ? (isMac() ? '⌥' : 'Ctrl+') : k === 'Ctrl' ? (isMac() ? '⌃' : 'Ctrl+') : null);
// Tus dizisinin yazisi: "Ctrl+Shift+Z", "⌘A"
export function keyText(keys) {
  return keys.map((k, i) => keyName(k) || (i < keys.length - 1 ? `${k}+` : k)).join('');
}
// "?" penceresinin tus yongalari: degistirici adi tek basina ("Ctrl", "⌘")
export function keyParts(keys) {
  return keys.map((k) => (keyName(k) || k).replace(/(.)\+$/, '$1'));
}

// Eylemin ipucu tusu ("D", "Ctrl+A"); kayitta yoksa ''
export function hintOf(id) {
  const r = SHORTCUTS.find((x) => x.id === (ALIAS[id] || id));
  return r ? keyText(r.keys[0]) : '';
}

// "?" penceresinin satirlari; all: masa butun satirlari gorur (kimin kullanabildigiyle), otekiler yalniz kendi kullanabildiklerini
export function shortcutRows({ all = false } = {}) {
  return SHORTCUTS.filter((r) => all || usable(r.level)).map((r) => ({
    id: r.id, keys: r.keys, group: r.group, level: r.level, label: r.label, usable: usable(r.level), also: r.also || '', note: r.note || '', mouse: !!r.mouse,
  }));
}

// Turkce kucuk harfle arama: ad, tus ve es anlamlilar. ı/i ve a/â ayni sayilir ("HQ", "karargâh" komutanlik satirlarini bulur, 0.3)
export function foldText(s) {
  return String(s || '').toLocaleLowerCase('tr').replace(/ı/g, 'i').replace(/â/g, 'a').replace(/î/g, 'i').replace(/û/g, 'u');
}
export function shortcutMatches(r, query) {
  const q = foldText(query).trim();
  if (!q) return true;
  const keys = r.keys.map((k) => `${keyText(k)} ${keyParts(k).join(' ')}`).join(' ');
  return foldText(`${r.label} ${r.note || ''} ${r.also || ''} ${keys}`).includes(q);
}

// Gecis 2 (duman s15): dil degisimi sayfayi yenilerken inen modulun okumasi kesilir (Firefox, WebKit); sayfa giderken hata basilmaz.
// Doner: hata basildi mi
export function shortcutLoadFailed(e) {
  if (pageLeaving()) return false;
  console.error('[kisayol] dagitici yuklenemedi', e);
  return true;
}

// Dagitici ayri modulde (agir baglar); bu modulu okuyan paneller onu yuklemez
export function initShortcuts(c) {
  if (!c || !c.store) return; // baglamsiz cagri hicbir sey yapmaz
  import('./shortcut-keys.js').then((m) => m.startShortcuts(c)).catch(shortcutLoadFailed);
}
