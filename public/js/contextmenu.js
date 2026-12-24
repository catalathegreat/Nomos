// Haritada sag tik menusu (SPEC-v4 2). Harita kabinda tarayicinin kendi menusu (gorseli kaydet vb.) acilmaz;
// yerine tiklanan seye gore uygulamanin menusu acilir: bos harita, oge ya da ulke. Dokunmatikte uzun basis
// (550 ms) ayni menuyu acar. Esc, disari tik, kaydirma ve yakinlastirma menuyu kapatir. Ok tuslari ve Enter ile
// gezilir, alt menuler (›) sag ok ile acilir. Yetkisiz secenek hic gosterilmez.
import { t, pick, label } from '/shared/i18n.js';
import { STATUSES } from '/shared/schema.js';
import {
  requestTool, toolSvg, isToolAllowed, placeMarkerAt, placeSameAt, sameUnitText, placeLabelAt, placeCircleAt, measureFrom,
  copyItem, cutItem, pasteClipboard, hasClipboard, canCopy, canCut, canPaste,
} from './draw.js';
import { itemIdAtNode, itemTitle, duplicateItem, deleteItemInteractive, canDeleteItem } from './render.js';
import { countryAt, getCountryName, openCapitalPicker } from './countries.js';
import { revealInInspector, statusKeysFor, itemTypeLabel } from './panels/inspector.js';
import { closePopupMenu, copyText } from './map.js';
import { wrapLng } from './world-seam.js';
import { placeAt } from './bulletin-place.js';
import { isMac } from './modkey.js';
import { hintOf } from './shortcuts.js';
import { provinceAt, openProvinceTransfer, provinceTransferBlocked } from './province-transfer-ui.js';
import { isStateItem } from './countries-state.js';

let ctx = null;
let map = null;
let store = null;

const LONG_PRESS_MS = 550;
const TOUCH_SLOP_PX = 10;
const SUBMENU_DELAY_MS = 140;
const EDGE = 8; // menu ekran kenarindan en az bu kadar icerde

// Menu ikonlari (sabit SVG, kullanici metni yok). Arac ikonlari draw.js'den gelir.
const PATHS = {
  edit: '<path d="M4 16l1-4 8.5-8.5 3 3L8 15z"/><path d="M11.5 5.5l3 3"/>',
  copy: '<rect x="7" y="7" width="9" height="10" rx="1.5"/><path d="M4.5 13V4.5A1.5 1.5 0 0 1 6 3h7"/>',
  cut: '<circle cx="6" cy="15" r="2.3"/><circle cx="14" cy="15" r="2.3"/><path d="M7.6 13.3L14 3M12.4 13.3L6 3"/>',
  paste: '<path d="M7 4H5.5A1.5 1.5 0 0 0 4 5.5v10A1.5 1.5 0 0 0 5.5 17h9a1.5 1.5 0 0 0 1.5-1.5v-10A1.5 1.5 0 0 0 14.5 4H13"/><rect x="7" y="2.5" width="6" height="3" rx="1"/>',
  duplicate: '<rect x="3" y="3" width="10" height="10" rx="1.5"/><path d="M7 17h8.5a1.5 1.5 0 0 0 1.5-1.5V7"/><path d="M8 6v4M6 8h4"/>',
  layers: '<path d="M10 3l7 4-7 4-7-4z"/><path d="M3 11l7 4 7-4"/>',
  eye: '<path d="M2 10s3-5.5 8-5.5S18 10 18 10s-3 5.5-8 5.5S2 10 2 10z"/><circle cx="10" cy="10" r="2.3"/>',
  status: '<circle cx="10" cy="10" r="6.5"/><circle cx="10" cy="10" r="2" fill="currentColor"/>',
  trash: '<path d="M4 6h12M8 6V4h4v2M5.5 6l.8 10.5h7.4L14.5 6"/>',
  coords: '<circle cx="10" cy="10" r="5"/><path d="M10 2v4M10 14v4M2 10h4M14 10h4"/>',
  zoom: '<circle cx="8.5" cy="8.5" r="5"/><path d="M12.2 12.2L17 17M8.5 6.5v4M6.5 8.5h4"/>',
  info: '<circle cx="10" cy="10" r="7"/><path d="M10 9v5"/><circle cx="10" cy="6.3" r=".6" fill="currentColor"/>',
  rename: '<path d="M3 15h4l8.5-8.5-4-4L3 11z"/><path d="M11 17h6"/>',
  color: '<path d="M10 3c3 3.6 5 6.3 5 8.5a5 5 0 0 1-10 0C5 9.3 7 6.6 10 3z"/>',
  reset: '<path d="M4 10a6 6 0 1 0 1.8-4.3"/><path d="M4 3v3.5h3.5"/>',
  country: '<path d="M5 17V3"/><path d="M5 4h9l-2 3 2 3H5"/>',
  select: '<path d="M5 3l11 6.5-4.6 1.2 2.9 5.3-2 1.1-2.9-5.3L6 15z"/>',
  check: '<path d="M4.5 10.5l3.5 3.5 7.5-8"/>',
  capital: '<path d="M10 2.8l2.1 4.4 4.8.6-3.5 3.3.9 4.8L10 13.6l-4.3 2.3.9-4.8-3.5-3.3 4.8-.6z"/>',
  battle: '<path d="M4 4l9.5 9.5M16 4l-9.5 9.5"/><path d="M3 12.5L7.5 17M17 12.5L12.5 17"/>',
  // SPEC-v28 3.3: simge tek anlam. link: komutanliga baglama satirlari (Katmana tasi'nin layers simgesinden ayri);
  // command: komutanlik satirlari (karargah isareti: bayrakli kutu ve asagi inen sap; ulkenin bayragindan ayri);
  // strike: uzaktan vurma satirlari (yay ve hedef; catisma satirlarinin carpi kiliclarindan ayri); more: "Diger ›"
  link: '<path d="M8.5 11.5a3 3 0 0 0 4.2 0l2.8-2.8a3 3 0 0 0-4.2-4.2l-1 1"/><path d="M11.5 8.5a3 3 0 0 0-4.2 0l-2.8 2.8a3 3 0 0 0 4.2 4.2l1-1"/>',
  command: '<rect x="5" y="3" width="11" height="7.5" rx="1"/><path d="M5 10.5V18"/><path d="M8.5 6.8h4"/>',
  strike: '<path d="M3 16.5C4.5 9 9 5 15 4.5"/><path d="M12.5 2.8L15 4.5l-1.8 2.4"/><circle cx="15" cy="14" r="3"/><circle cx="15" cy="14" r=".6" fill="currentColor"/>',
  more: '<circle cx="5" cy="10" r="1.1" fill="currentColor"/><circle cx="10" cy="10" r="1.1" fill="currentColor"/><circle cx="15" cy="10" r="1.1" fill="currentColor"/>',
  // SPEC-v44 2.2: "Şuraya kaç günde varır?" (map.js 'hourglass' simgesinin 20 birimlik kopyasi)
  hourglass: '<path d="M5 2.5h10M5 17.5h10"/><path d="M5.8 2.5V5a4.2 4.2 0 0 0 8.4 0V2.5"/><path d="M5.8 17.5V15a4.2 4.2 0 0 1 8.4 0v2.5"/>',
  // SPEC-v15 6: bulten konumu (map.js 'target' simgesinin 20 birimlik kopyasi)
  target: '<circle cx="10" cy="10" r="6.7"/><circle cx="10" cy="10" r="1.7"/><path d="M10 1v3.3M10 15.7V19M1 10h3.3M15.7 10H19"/>',
};

function icon(key) {
  const fromTool = toolSvg(key, 16);
  if (fromTool) return fromTool;
  const d = PATHS[key];
  return d ? `<svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round">${d}</svg>` : '';
}

// ---------------------------------------------------------------- yetki

function isFullAdmin() {
  return store.isAdmin() && !store.isViewingAs();
}

// ---------------------------------------------------------------- eylemler

function fmtCoord(v) {
  return (Math.round(v * 1e5) / 1e5).toFixed(5);
}

async function copyCoords(latlng) {
  const text = `${fmtCoord(latlng.lat)}, ${fmtCoord(wrapLng(latlng.lng))}`;
  const ok = await copyText(text);
  if (ok) ctx.ui.toast(t('Koordinatlar kopyalandı: {c}', 'Coordinates copied: {c}', { c: text }), 'ok');
  else ctx.ui.toast(t('Koordinatlar kopyalanamadı: {c}', 'The coordinates could not be copied: {c}', { c: text }), 'error', 6000);
}

// SPEC-v15 6: "Bultene ilistir" (bos harita). Olay Gelismeler panelinde taslaga yazilir (panels/updates.js).
function attachPlace(latlng) {
  const place = placeAt(latlng, map);
  if (place) store.emit('bulletin:attach', { place });
}

function zoomHere(latlng) {
  map.flyTo(latlng, Math.min(map.getMaxZoom(), map.getZoom() + 2), { duration: 0.6 });
}

function layerName(layer) {
  return layer ? pick(layer, 'name') || t('Adsız katman', 'Untitled layer') : '';
}

function moveToLayer(id, layerId) {
  const layer = store.view().layersById.get(layerId);
  return ctx.ui.guard(ctx.op('item:update', { id, patch: { layerId } }),
    t('Öğe \'{name}\' katmanına taşındı; artık bu katmanın görünürlüğünü kullanıyor.', 'The item was moved to the layer \'{name}\'; it now uses this layer\'s visibility.', { name: layerName(layer) }));
}

// SPEC-v28 6: gorunurluk basligi her yerde "Kimler gorebilir?" (denetci, coklu panel, sag tik)
const VIS_TITLE = () => t('Kimler görebilir?', 'Who can see this?');

const VIS_LABELS = {
  inherit: t('Katman gibi', 'Same as layer'),
  public: t('Herkes', 'Everyone'),
  admin: t('Sadece Kriz Masası', 'Crisis Staff only'),
  custom: t('Seçili taraflar…', 'Selected parties…'),
};

async function setVisibility(id, mode) {
  const cur = store.rawItem(id);
  if (!cur) return;
  const vis = cur.visibility || {};
  const r = await ctx.ui.guard(ctx.op('item:update', { id, patch: { visibility: {
    mode, allowedProfiles: [...(vis.allowedProfiles || [])], allowedGroups: [...(vis.allowedGroups || [])],
  } } }), mode === 'custom' ? undefined : t('Görünürlük: {mode}', 'Visibility: {mode}', { mode: VIS_LABELS[mode] }));
  if (r === undefined) return;
  if (mode === 'custom') {
    // kimlerin gorecegi sag paneldeki listeden secilir
    store.select({ kind: 'item', id });
    revealInInspector('visibility');
  }
}

function selectCountry(code) {
  store.select({ kind: 'country', id: code });
}

async function resetCountry(code) {
  const name = getCountryName(code);
  const ok = await ctx.ui.confirmBox(
    t('{name} için yapılan tüm değişiklikler (ad, renk, sınır, gizleme) silinsin mi?', 'Delete all changes made to {name} (name, color, border, hiding)?', { name }),
    { okLabel: t('Sıfırla', 'Reset'), danger: true });
  if (ok) await ctx.ui.guard(ctx.op('country:reset', { code }), t('Değişiklikler sıfırlandı', 'Changes were reset'));
}

// ---------------------------------------------------------------- menu icerigi
// Satir: { label, icon, hint, onClick, danger, checked, disabled, sub } | { sep: true } | { head }

function commonRows(latlng, withMeasure = true) {
  return [
    { label: t('Koordinatları kopyala', 'Copy coordinates'), icon: 'coords', onClick: () => copyCoords(latlng) },
    withMeasure ? { label: t('Buradan ölç', 'Measure from here'), icon: 'ruler', hint: shortKey('tool.ruler', 'R'), onClick: () => measureFrom(latlng) } : null,
    { label: t('Buraya yakınlaş', 'Zoom in here'), icon: 'zoom', onClick: () => zoomHere(latlng) },
  ];
}

function countryRows(code) {
  const changed = !!store.rawCountry(code);
  const withSel = (fn) => () => { selectCountry(code); fn(); };
  const rows = [
    { label: t('Seç / düzenle', 'Select / edit'), icon: 'select', onClick: () => selectCountry(code) },
    { label: t('Yeniden adlandır…', 'Rename…'), icon: 'rename', onClick: withSel(() => revealInInspector('name')) },
    { label: t('Rengini değiştir…', 'Change color…'), icon: 'color', onClick: withSel(() => revealInInspector('color')) },
    { label: t('Başkenti değiştir…', 'Change capital…'), icon: 'capital', onClick: withSel(() => openCapitalPicker(code)) },
    { sep: true },
    isToolAllowed('transfer') ? { label: t('Toprak aktar (buradan)', 'Transfer territory (from here)'), icon: 'transfer', hint: shortKey('tool.transfer', 'X'), onClick: withSel(() => requestTool('transfer')) } : null,
    isToolAllowed('editBorders') ? { label: t('Sınırı düzenle', 'Edit border'), icon: 'editBorders', hint: shortKey('tool.editBorders', 'B'), onClick: withSel(() => requestTool('editBorders')) } : null,
    isToolAllowed('split') ? { label: t('Böl', 'Split'), icon: 'split', hint: shortKey('tool.split', 'S'), onClick: withSel(() => requestTool('split')) } : null,
    isToolAllowed('merge') ? { label: t('Birleştir', 'Merge'), icon: 'merge', hint: shortKey('tool.merge', 'G'), onClick: withSel(() => requestTool('merge')) } : null,
    changed ? { sep: true } : null,
    changed ? { label: t('Değişiklikleri sıfırla', 'Reset changes'), icon: 'reset', danger: true, onClick: () => resetCountry(code) } : null,
  ];
  rows.push(...extraRows('country', code, null));
  return rows;
}

// SPEC-v46 3.5: haritada dogan devlet ulke menusunu kullanir (hasar durumu, kopyala ve cogalt yok; silme onayi topragini geri verir)
const stateRows = (id) => {
  const pick = () => store.select({ kind: 'item', id });
  const withSel = (fn) => () => { pick(); fn(); };
  const tool = (key, label) => (isToolAllowed(key) ? { label, icon: key, hint: shortKey(`tool.${key}`), onClick: withSel(() => requestTool(key)) } : null);
  return [
    { label: t('Seç / düzenle', 'Select / edit'), icon: 'select', onClick: pick },
    { label: t('Yeniden adlandır…', 'Rename…'), icon: 'rename', onClick: withSel(() => revealInInspector('name')) },
    { label: t('Rengini değiştir…', 'Change color…'), icon: 'color', onClick: withSel(() => revealInInspector('color')) },
    { sep: true },
    tool('transfer', t('Toprak aktar (buradan)', 'Transfer territory (from here)')), tool('editBorders', t('Sınırı düzenle', 'Edit border')), tool('split', t('Böl', 'Split')), tool('merge', t('Birleştir', 'Merge')),
  ];
};

// ---------------------------------------------------------------- SPEC-v28 3: gruplar
// Microsoft ve NN/g kurali: en sik eylem ustte, gruplar ayracla, en cok tek duzey alt menu, ust duzeyde en cok MENU_MAX
// tiklanir satir (baslik ve ayrac sayilmaz). Yalniz Kriz Masasinin kendi gorunumunde; delege, gozlemci ve gozuyle bakma
// menusu bugunku gibidir (SPEC-v28 8.14).
// SPEC-v28 3.4: satirlarin kisayol rozeti kisayol tablosundan (shortcuts.js tek kaynak); tabloda yoksa eski harf
const shortKey = (id, fallback = '') => hintOf(id) || fallback;

export const MENU_MAX = 15;

const isRow = (r) => !!(r && !r.sep && !r.head);
const countShown = (list) => list.filter(isRow).length;

// Gruplari ayracla birlestirir; tiklanir satiri olmayan grup atlanir
function joinGroups(groups) {
  const out = [];
  for (const g of groups) {
    const list = (g || []).filter(Boolean);
    if (!list.some(isRow)) continue;
    if (out.length) out.push({ sep: true });
    out.push(...list);
  }
  return out;
}

// "Diger ›": seyrek satirlar. Alt menu tasiyan ek satir ic ice alt menu olmasin diye ust duzeyde kalir (loose)
function moreRow(rows) {
  return { label: t('Diğer', 'More'), icon: 'more', sub: rows, subTitle: t('Diğer', 'More') };
}
function splitExtras(list) {
  return { flat: list.filter((r) => !(r && r.sub)), loose: list.filter((r) => r && r.sub) };
}

// Birlik ikonu: tarafi, birligi ya da komutanligi olan isaret; birlik eylemleri duzen grubunun onune gecer (3.1)
function isUnitIcon(item) {
  return !!(item && item.type === 'marker' && (item.factionId || item.command || (item.forces || []).some((f) => f && f.count > 0)));
}

// Yuvalar sirasiyla (battle < units); aralarinda ayrac. Ayni menude ikinci baslik yazilmaz (SPEC-v28 6: tek "Secili {n}
// birlik" basligi, sayi butun secimden; battle yuvasi butun secimi sayar ve once gelir)
function slotGroup(id, item, latlng) {
  const out = [];
  let headSeen = false;
  for (const slot of ITEM_SLOTS) {
    const list = slotRows(slot, id, item, latlng).filter((r) => {
      if (!r || !r.head) return true;
      if (headSeen) return false;
      headSeen = true;
      return true;
    });
    if (!list.length) continue;
    if (out.length) out.push({ sep: true });
    out.push(...list);
  }
  return out;
}

// Tasma (3.1, 8.10): ust duzey MENU_MAX satiri asarsa fazla satirlar "Diger ›"in basina gecer, hicbiri silinmez. Sira:
// once secme satirlari (select simgesi), sonra duzenin kisayollu satirlari (Cogalt, Kes, Kopyala; tuslari ayni kalir),
// en son birlik eylemleri sondan geriye (ilk eylem yerinde kalir). Alt menu tasiyan satir tasinmaz (tek duzey).
function spill(acts, edit, room) {
  const moved = new Set();
  if (room <= 0) return moved;
  const movable = (r) => isRow(r) && !r.sub;
  const order = [
    ...acts.filter((r) => movable(r) && r.icon === 'select'),
    ...['duplicate', 'cut', 'copy'].map((k) => edit.find((r) => r && r.key === k)).filter(Boolean),
    ...acts.filter((r) => movable(r) && r.icon !== 'select').slice(1).reverse(),
  ];
  for (const r of order) {
    if (moved.size >= room) break;
    moved.add(r);
  }
  return moved;
}

// Bugunku bos harita menusu (delege, gozlemci, gozuyle bakma; SPEC-v28 8.14)
function plainMapRows(latlng, code) {
  const rows = [];
  if (code) {
    rows.push({ head: getCountryName(code), icon: 'country', headSub: t('Ülke', 'Country') });
    // delege / gozlemci ulkeyi yalniz okur (SPEC-v4 9): sol tikla ayni sag panel, duzenleme yok
    rows.push({ label: t('Ayrıntıları göster', 'Show details'), icon: 'info', onClick: () => selectCountry(code) });
    rows.push({ sep: true });
  }
  rows.push(...addRows(latlng));
  if (canPaste() && hasClipboard()) {
    rows.push({ sep: true });
    rows.push(pasteRow(latlng));
  }
  rows.push({ sep: true });
  rows.push(...commonRows(latlng));
  rows.push(...extraRows('map', null, latlng));
  return rows;
}

function addRows(latlng) {
  const rows = [];
  if (isToolAllowed('marker')) rows.push({ label: t('Buraya işaret ekle', 'Add a marker here'), icon: 'marker', hint: shortKey('tool.marker', 'M'), onClick: () => placeMarkerAt(latlng) });
  const same = isToolAllowed('marker') && isFullAdmin() ? sameUnitText() : '';
  if (same) rows.push({ label: t('Aynısını koy: {u}', 'Place the same: {u}', { u: same }), icon: 'duplicate', onClick: () => placeSameAt(latlng) });
  if (isToolAllowed('label')) rows.push({ label: t('Buraya metin ekle', 'Add text here'), icon: 'label', hint: shortKey('tool.label', 'T'), onClick: () => placeLabelAt(latlng) });
  if (isToolAllowed('circle')) rows.push({ label: t('Buradan menzil çemberi', 'Range circle from here'), icon: 'circle', hint: shortKey('tool.circle', 'C'), onClick: () => placeCircleAt(latlng) });
  for (const [key, text] of [
    ['polygon', t('Alan çiz', 'Draw an area')],
    ['line', t('Çizgi çiz', 'Draw a line')],
    ['arrow', t('Cephe oku çiz', 'Draw a front arrow')],
  ]) {
    if (isToolAllowed(key)) rows.push({ label: text, icon: key, hint: hintOf(`tool.${key}`) || (key === 'polygon' ? 'P' : key === 'line' ? 'L' : 'A'), onClick: () => requestTool(key) });
  }
  return rows;
}

function pasteRow(latlng) {
  return { label: t('Yapıştır', 'Paste'), icon: 'paste', hint: shortKey('paste'), onClick: () => pasteClipboard(latlng) };
}

// SPEC-v28 3.5: masada gruplar ekle (araclar, kayitli harita satirlari, Yapistir) / ulke / gorunum (olcu, yakinlik,
// secme satirlari) / Diger › (Bultene ilistir, koordinat)
export function mapRows(latlng) {
  const code = countryAt(latlng);
  if (!isFullAdmin()) return plainMapRows(latlng, code);
  const rows = [];
  if (code) rows.push({ head: getCountryName(code), icon: 'country', headSub: t('Ülke', 'Country') });
  const add = addRows(latlng);
  const view = [
    { label: t('Buradan ölç', 'Measure from here'), icon: 'ruler', hint: shortKey('tool.ruler', 'R'), onClick: () => measureFrom(latlng) },
    { label: t('Buraya yakınlaş', 'Zoom in here'), icon: 'zoom', onClick: () => zoomHere(latlng) },
  ];
  // kayitli satirlar: secme satirlari (Kontrol grubu sec ›) gorunume, otekiler (Buraya komutanlik koy…) eklemeye
  for (const r of runProviders(mapProviders, { latlng, code: code || null })) (r && (r.sub || r.icon === 'select') ? view : add).push(r);
  if (canPaste() && hasClipboard()) add.push(pasteRow(latlng));
  const country = code ? [{ label: t('Ülke işlemleri', 'Country actions'), icon: 'country', sub: countryRows(code), subTitle: getCountryName(code) }, provinceRow(latlng)] : [];
  const extras = splitExtras(extraRows('map', null, latlng));
  // SPEC-v15 6: yalniz Kriz Masasi. Tiklanan nokta + haritanin yakinligi (placeAt: kesirli yakinlik da gecerli)
  const other = [
    { label: t('Bültene iliştir', 'Attach to a bulletin'), icon: 'target', onClick: () => attachPlace(latlng) },
    { label: t('Koordinatları kopyala', 'Copy coordinates'), icon: 'coords', onClick: () => copyCoords(latlng) },
    ...extras.flat,
  ];
  rows.push(...joinGroups([add, country, view, [moreRow(other)], extras.loose]));
  return rows;
}

// SPEC-v29 4.2: ulke topraginda tek satir "Bu ili ver: {il}…" (tiklanan noktadaki il). Il verisi yuklu degilse "Il aktar…":
// pencere noktadaki ili yukleyip secili acar. Eski tabanda satir sonuk, nedeni ipucunda. Yalniz masada (mapRows).
export function provinceRow(latlng) {
  const why = provinceTransferBlocked();
  const prov = why ? null : provinceAt(latlng);
  const label = prov ? t('Bu ili ver: {name}…', 'Give this province: {name}…', { name: getCountryName(prov) }) : t('İl aktar…', 'Transfer provinces…');
  if (why) return { label, icon: 'transfer', disabled: true, title: why };
  return { label, icon: 'transfer', onClick: () => openProvinceTransfer(prov ? { province: prov } : { latlng }) };
}

export function itemRows(id, latlng) {
  const v = store.view();
  const item = v.itemsById.get(id);
  if (!item) return mapRows(latlng);
  const admin = isFullAdmin();
  const editable = store.canEdit(item);
  const itemLayer = v.layersById.get(item.layerId);
  const isState = isStateItem(item);
  const rows = [{ head: itemTitle(item), icon: isState ? 'country' : item.type, headSub: isState ? t('Ülke', 'Country') : [itemTypeLabel(item.type), itemLayer ? layerName(itemLayer) : ''].filter(Boolean).join(' · ') }];
  if (!editable && !admin) {
    rows.push({ label: t('Ayrıntıları göster', 'Show details'), icon: 'info', onClick: () => store.select({ kind: 'item', id }) });
    rows.push({ sep: true });
    rows.push(...commonRows(latlng));
    rows.push(...extraRows('item', id, latlng));
    return rows;
  }
  const edit = [
    { label: t('Düzenle', 'Edit'), icon: 'edit', onClick: () => store.select({ kind: 'item', id }) },
    canCopy(id) ? { key: 'copy', label: t('Kopyala', 'Copy'), icon: 'copy', hint: shortKey('copy'), onClick: () => copyItem(id) } : null,
    canCut(id) ? { key: 'cut', label: t('Kes', 'Cut'), icon: 'cut', hint: shortKey('cut'), onClick: () => cutItem(id) } : null,
    admin && !isState ? { key: 'duplicate', label: t('Çoğalt', 'Duplicate'), icon: 'duplicate', hint: shortKey('duplicate'), onClick: () => duplicateItem(id) } : null,
  ].filter(Boolean);
  let status = null;
  if (editable && !isState) {
    const cur = item.status || 'active';
    status = {
      label: t('Durum', 'Status'), icon: 'status',
      // ok, cizgi ve metinde yalniz anlamli durumlar (inspector ile ayni kural)
      sub: STATUSES.filter((s) => statusKeysFor(item.type, cur).includes(s.key)).map((s) => ({
        label: label(s),
        checked: s.key === cur,
        onClick: s.key === cur ? null : () => ctx.ui.guard(ctx.op('item:update', { id, patch: { status: s.key } })),
      })),
    };
  }
  const del = canDeleteItem(item) ? { label: t('Sil', 'Delete'), icon: 'trash', hint: isMac() ? '⌫' : 'Del', danger: true, onClick: () => deleteItemInteractive(id) } : null;
  if (!admin) {
    // duzenleme izni olan delege: bugunku sira; katman, gorunurluk, cogaltma, yuvalar ve Diger yalniz masada
    rows.push(...edit, { sep: true }, status, { sep: true }, ...commonRows(latlng, false));
    if (del) rows.push({ sep: true }, del);
    rows.push(...extraRows('item', id, latlng));
    return rows;
  }
  const raw = store.rawItem(id) || item;
  const mode = (raw.visibility && raw.visibility.mode) || 'inherit';
  const settings = [{
    label: t('Katmana taşı', 'Move to layer'), icon: 'layers',
    sub: v.layers.map((l) => ({
      label: l.locked ? t('{name} (kilitli)', '{name} (locked)', { name: layerName(l) }) : layerName(l),
      checked: l.id === raw.layerId,
      disabled: !!l.locked && l.id !== raw.layerId,
      onClick: l.id === raw.layerId ? null : () => moveToLayer(id, l.id),
    })),
  }, {
    label: VIS_TITLE(), icon: 'eye',
    sub: ['inherit', 'public', 'admin', 'custom'].map((m) => ({
      label: VIS_LABELS[m],
      checked: m === mode,
      onClick: m === mode && m !== 'custom' ? null : () => setVisibility(id, m),
    })),
  }, status];
  // SPEC-v25 12: once saldiri (attack.js), sonra birlik ve komutanlik satirlari
  const acts = item.type === 'marker' ? slotGroup(id, item, latlng) : [];
  const extras = splitExtras(extraRows('item', id, latlng));
  // SPEC-v15 6: ogeye bag (yalniz Kriz Masasi); konum bultende saklanmaz, delegeye ancak ogeyi goruyorsa gider
  const other = [
    { label: t('Bültene iliştir', 'Attach to a bulletin'), icon: 'target', onClick: () => store.emit('bulletin:attach', { itemId: id }) },
    { sep: true },
    ...commonRows(latlng, false),
    ...extras.flat,
  ];
  if (isState) edit.length = 0; // ulke satirlari onun yerine
  const total = countShown(acts) + countShown(edit) + countShown(settings) + 1 + (del ? 1 : 0) + extras.loose.length;
  const moved = spill(acts, edit, total - MENU_MAX);
  const keep = (list) => list.filter((r) => !moved.has(r));
  const spilled = [...acts, ...edit].filter((r) => moved.has(r));
  const more = moreRow(spilled.length ? [...spilled, { sep: true }, ...other] : other);
  const groups = isState ? [stateRows(id), [provinceRow(latlng)], settings] : isUnitIcon(raw) ? [keep(acts), keep(edit), settings] : [keep(edit), settings, keep(acts)];
  rows.push(...joinGroups([...groups, [more], [del], extras.loose]));
  return rows;
}

// ---------------------------------------------------------------- SPEC-v16 2.3: disaridan satir saglayicilari
// fn({ kind: 'item' | 'country' | 'map', id, latlng }) -> satir dizisi (ayni satir bicimi). itemRows, countryRows ve
// mapRows sonunda (tidy oncesi) eklenir. Hata firlatan saglayici yutulur; dizi olmayan donus yok sayilir. Kayit yokken
// menu bugunku gibidir. Kol A "Secime ekle / Secimden cikar" satirlarini buradan kaydeder.
const menuProviders = [];
export function registerMenuRows(fn) {
  if (typeof fn === 'function') menuProviders.push(fn);
}
export function extraRows(kind, id, latlng) {
  return runProviders(menuProviders, { kind, id, latlng });
}

// ---- SPEC-v25 12: sabit yerli yuvalar, yalniz Kriz Masasinin kendi gorunumunde.
//   registerItemRows('battle' | 'units', fn): isaretin satirlari (Durum'dan sonra, "Bultene ilistir"den once; once battle).
//     fn({ id, item, latlng, ids, inSelection }); ids: tiklanan ikon coklu secimin icindeyse butun secim, disindaysa yalniz o
//     (6.5 genel sag tik kurali). Menu secimi degistirmez.
//   registerMapRows(fn): bos harita; fn({ latlng, code }) (code: noktadaki ulke ya da null)
// Donus satir dizisi (yukaridaki bicim; { head } ile baslik konur). Hata firlatan ya da dizi donmeyen saglayici yok sayilir.
const ITEM_SLOTS = ['battle', 'units'];
const itemProviders = { battle: [], units: [] };
const mapProviders = [];
export function registerItemRows(slot, fn) {
  if (ITEM_SLOTS.includes(slot) && typeof fn === 'function' && !itemProviders[slot].includes(fn)) itemProviders[slot].push(fn);
}
export function registerMapRows(fn) {
  if (typeof fn === 'function' && !mapProviders.includes(fn)) mapProviders.push(fn);
}
function slotRows(slot, id, item, latlng) {
  const inSelection = store.isInMulti(id);
  return runProviders(itemProviders[slot], { id, item, latlng, ids: inSelection ? store.selectedItemIds() : [id], inSelection });
}
function runProviders(list, query) {
  const out = [];
  for (const fn of list) {
    try {
      const rows = fn(query);
      if (Array.isArray(rows)) out.push(...rows);
    } catch (e) {
      console.error('[menu] satir saglayicisi hata verdi', e);
    }
  }
  return out;
}

// Bos, bastaki/sondaki ve art arda ayiraclar atilir
function tidy(rows) {
  const out = [];
  for (const r of rows) {
    if (!r) continue;
    if (r.sep && (!out.length || out[out.length - 1].sep || out[out.length - 1].head)) continue;
    out.push(r);
  }
  while (out.length && out[out.length - 1].sep) out.pop();
  return out;
}

// ---------------------------------------------------------------- menu DOM

let open = null; // { root, sub, subFor, restore, timers }

// Menu basligi (SPEC-v10 BM-24): neye tiklandigi belirgin. Tur ikonu + ad (600) + altinda "Tur · Katman"
// (ozellik paneli basligiyla ayni dil). Ekran okuyucu basligi menunun adindan okur (aria-label).
function headNode(r) {
  const { el } = ctx.ui;
  if (!r.headSub && !r.icon) return el('div.zm-cmenu-head', { 'aria-hidden': 'true' }, r.head);
  const ico = el('span.zm-cmenu-ico.zm-cmenu-head-ico', { 'aria-hidden': 'true' });
  ico.innerHTML = icon(r.icon);
  return el('div.zm-cmenu-head.zm-cmenu-title', { 'aria-hidden': 'true' }, ico,
    el('span.zm-cmenu-head-text', {},
      el('span.zm-cmenu-head-name', {}, r.head),
      r.headSub ? el('span.zm-cmenu-head-sub', {}, r.headSub) : null));
}

function buildMenu(rows, { title = '', isSub = false } = {}) {
  const { el } = ctx.ui;
  const first = rows.find((r) => r && r.head);
  const menu = el(`div.zm-cmenu${isSub ? '.zm-cmenu-sub' : ''}`, {
    role: 'menu', tabindex: '-1', 'aria-label': title || (first ? [first.head, first.headSub].filter(Boolean).join(', ') : t('Harita menüsü', 'Map menu')),
  });
  for (const r of tidy(rows)) {
    if (r.sep) { menu.append(el('div.zm-cmenu-sep', { role: 'separator' })); continue; }
    if (r.head) { menu.append(headNode(r)); continue; }
    const radio = r.checked !== undefined;
    const b = el(`button.zm-cmenu-item${r.danger ? '.danger' : ''}${r.checked ? '.checked' : ''}`, {
      type: 'button',
      role: radio ? 'menuitemradio' : 'menuitem',
      'aria-checked': radio ? String(!!r.checked) : undefined,
      'aria-haspopup': r.sub ? 'menu' : undefined,
      'aria-expanded': r.sub ? 'false' : undefined,
      disabled: !!r.disabled,
      title: r.title || undefined,
    });
    const ico = el('span.zm-cmenu-ico', { 'aria-hidden': 'true' });
    ico.innerHTML = icon(radio ? (r.checked ? 'check' : '') : r.icon);
    b.append(ico, el('span.zm-cmenu-label', {}, r.label));
    if (r.sub) b.append(el('span.zm-cmenu-arrow', { 'aria-hidden': 'true' }, '›'));
    else if (r.hint) b.append(el('kbd.zm-cmenu-key', {}, r.hint));
    if (r.sub) {
      b._zmSub = { rows: r.sub, title: r.subTitle || r.label };
      b.addEventListener('click', (e) => { e.stopPropagation(); openSub(b, true); });
    } else {
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        closeMenu(false);
        if (r.onClick) {
          try {
            const p = r.onClick();
            if (p && typeof p.catch === 'function') p.catch((err) => console.error('[contextmenu] eylem hata verdi', err));
          } catch (err) {
            console.error('[contextmenu] eylem hata verdi', err);
          }
        }
      });
    }
    b.addEventListener('mouseenter', () => {
      if (b.disabled) return;
      b.focus({ preventScroll: true });
      scheduleSub(menu, b);
    });
    menu.append(b);
  }
  menu.addEventListener('keydown', (e) => onMenuKey(e, menu));
  menu.addEventListener('contextmenu', (e) => e.preventDefault());
  return menu;
}

function itemsOf(menu) {
  return [...menu.querySelectorAll(':scope > .zm-cmenu-item:not(:disabled)')];
}

function place(menu, x, y, avoid = null) {
  menu.style.left = '0px';
  menu.style.top = '0px';
  const w = menu.offsetWidth;
  const h = menu.offsetHeight;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  let left = x;
  let top = y;
  if (avoid) {
    // alt menu: ust ogenin sagina, sigmazsa soluna
    left = avoid.right - 2;
    if (left + w > vw - EDGE) left = avoid.left - w + 2;
    top = avoid.top - 5;
  } else {
    if (left + w > vw - EDGE) left = x - w;
    if (top + h > vh - EDGE) top = y - h;
  }
  left = Math.max(EDGE, Math.min(left, vw - w - EDGE));
  top = Math.max(EDGE, Math.min(top, vh - h - EDGE));
  menu.style.left = `${Math.round(left)}px`;
  menu.style.top = `${Math.round(top)}px`;
}

function clearSubTimer() {
  if (open && open.subTimer) { clearTimeout(open.subTimer); open.subTimer = null; }
}

function scheduleSub(menu, btn) {
  if (!open) return;
  clearSubTimer();
  // alt menunun kendi ogeleri uzerinde gezinirken bir sey yapilmaz
  if (menu !== open.root) return;
  if (open.subFor === btn) return;
  open.subTimer = setTimeout(() => {
    if (!open) return;
    if (btn._zmSub) openSub(btn, false);
    else closeSub();
  }, SUBMENU_DELAY_MS);
}

function closeSub() {
  if (!open || !open.sub) return;
  open.sub.remove();
  if (open.subFor) {
    open.subFor.setAttribute('aria-expanded', 'false');
    open.subFor.classList.remove('open');
  }
  open.sub = null;
  open.subFor = null;
}

function openSub(btn, focusFirst) {
  if (!open || !btn._zmSub) return;
  clearSubTimer();
  if (open.subFor === btn && open.sub) {
    if (focusFirst) { const first = itemsOf(open.sub)[0]; if (first) first.focus(); }
    return;
  }
  closeSub();
  const sub = buildMenu(btn._zmSub.rows, { title: btn._zmSub.title, isSub: true });
  document.body.append(sub);
  place(sub, 0, 0, btn.getBoundingClientRect());
  btn.setAttribute('aria-expanded', 'true');
  btn.classList.add('open');
  open.sub = sub;
  open.subFor = btn;
  if (focusFirst) {
    const first = itemsOf(sub)[0];
    if (first) first.focus();
  }
}

function onMenuKey(e, menu) {
  // menudeki tuslar haritaya ve arac kisayollarina gitmez
  e.stopPropagation();
  const items = itemsOf(menu);
  const idx = items.indexOf(document.activeElement);
  const isSub = !!(open && menu === open.sub);
  switch (e.key) {
    case 'ArrowDown':
      e.preventDefault();
      if (items.length) items[(idx + 1) % items.length].focus();
      break;
    case 'ArrowUp':
      e.preventDefault();
      if (items.length) items[(idx - 1 + items.length) % items.length].focus();
      break;
    case 'Home':
      e.preventDefault();
      if (items.length) items[0].focus();
      break;
    case 'End':
      e.preventDefault();
      if (items.length) items[items.length - 1].focus();
      break;
    case 'ArrowRight':
      if (!isSub && idx >= 0 && items[idx]._zmSub) { e.preventDefault(); openSub(items[idx], true); }
      break;
    case 'ArrowLeft':
      if (isSub) {
        e.preventDefault();
        const parent = open.subFor;
        closeSub();
        if (parent) parent.focus();
      }
      break;
    case 'Escape':
      e.preventDefault();
      if (isSub) {
        const parent = open.subFor;
        closeSub();
        if (parent) parent.focus();
      } else {
        closeMenu(true);
      }
      break;
    case 'Tab':
      e.preventDefault();
      closeMenu(true);
      break;
    default:
      break;
  }
}

function onDocDown(e) {
  if (!open) return;
  const t0 = e.target;
  if (open.root.contains(t0) || (open.sub && open.sub.contains(t0))) return;
  closeMenu(false);
  // Disari tik yalniz menuyu kapatir; ayni tik altindaki ulkeyi/ogeyi secmesin (v4 dogrulama Y3)
  const swallow = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
  document.addEventListener('click', swallow, { capture: true, once: true });
  setTimeout(() => document.removeEventListener('click', swallow, true), 450);
}

function onDocKey(e) {
  // odak menunun disindaysa da Esc menuyu kapatir (secimi kaldirmaz); menunun icindeki tuslari menu kendisi isler
  if (!open || open.root.contains(e.target) || (open.sub && open.sub.contains(e.target))) return;
  if (e.key === 'Escape') {
    e.preventDefault();
    e.stopImmediatePropagation();
    closeMenu(true);
  }
}

function onWinChange(e) {
  // telefonda adres cubugu ya da klavye yalniz yuksekligi degistirir: menu acik kalir
  if (e && e.type === 'resize' && open && window.innerWidth === open.width) return;
  closeMenu(false);
}

export function closeMenu(restoreFocus = false) {
  if (!open) return;
  const o = open;
  open = null;
  clearTimeout(o.subTimer);
  if (o.sub) o.sub.remove();
  o.root.remove();
  document.removeEventListener('pointerdown', onDocDown, true);
  document.removeEventListener('keydown', onDocKey, true);
  window.removeEventListener('resize', onWinChange);
  window.removeEventListener('blur', onWinChange);
  if (restoreFocus && o.restore && o.restore.isConnected) {
    try { o.restore.focus({ preventScroll: true }); } catch { /* odak verilemezse kalir */ }
  }
}

function openMenu(rows, x, y) {
  closeMenu(false);
  closePopupMenu();
  const root = buildMenu(rows);
  if (!root.querySelector('.zm-cmenu-item')) return;
  document.body.append(root);
  place(root, x, y);
  open = { root, sub: null, subFor: null, subTimer: null, restore: document.activeElement, width: window.innerWidth };
  root.focus({ preventScroll: true });
  // acan tik/dokunus belgeye ulasmadan dinleyici kurulmaz
  setTimeout(() => {
    if (!open || open.root !== root) return;
    document.addEventListener('pointerdown', onDocDown, true);
    document.addEventListener('keydown', onDocKey, true);
    window.addEventListener('resize', onWinChange);
    window.addEventListener('blur', onWinChange);
  }, 0);
}

// ---------------------------------------------------------------- harita olaylari

// Haritada sag tik / uzun basis noktasindaki menu
function showAt(clientX, clientY, target) {
  if (store.tool !== 'select') return false;
  // SPEC-v25 7.4: sag tik (dokunmada uzun basis) secim bekleyen kipi kapatir, menu acilmaz
  if (store.pick) { store.setPick(null); return true; }
  const latlng = map.wrapLatLng(map.mouseEventToLatLng({ clientX, clientY }));
  const id = itemIdAtNode(target);
  openMenu(id ? itemRows(id, latlng) : mapRows(latlng), clientX, clientY);
  return true;
}

// Tarayici menusunun kalmasi gereken yerler: harita denetimleri (baglantilar), yazi alanlari
function keepBrowserMenu(target) {
  return !!(target && target.closest && target.closest('.leaflet-control, input, textarea, select, [contenteditable=""], [contenteditable="true"]'));
}

let longPressOpenedAt = -Infinity;

function onContextMenu(e) {
  const target = e.target;
  if (keepBrowserMenu(target)) return;
  e.preventDefault();
  // dokunmatikte uzun basis menuyu zaten actiysa tarayicinin geciken olayi yok sayilir
  if (performance.now() - longPressOpenedAt < 900) return;
  // duzenleme dugumunde sag tik dugumu siler (Geoman, sinir duzenleme): menu acilmaz
  if (target && target.closest && target.closest('.marker-icon, .zm-vx')) return;
  cancelLongPress();
  showAt(e.clientX, e.clientY, target);
}

let press = null; // { x, y, timer, target }
let swallowClickUntil = 0;

function cancelLongPress() {
  if (press) { clearTimeout(press.timer); press = null; }
}

function onTouchStart(e) {
  cancelLongPress();
  if (!e.touches || e.touches.length !== 1) return;
  const tp = e.touches[0];
  const target = e.target;
  if (keepBrowserMenu(target) || (target.closest && target.closest('.marker-icon, .zm-vx'))) return;
  press = { x: tp.clientX, y: tp.clientY, target };
  press.timer = setTimeout(() => {
    const p = press;
    press = null;
    if (!p) return;
    if (showAt(p.x, p.y, p.target)) {
      longPressOpenedAt = performance.now();
      // parmak kalkinca gelen tik haritaya gecmesin (secimi kaldirmasin, arac tetiklemesin)
      swallowClickUntil = performance.now() + 800;
      if (navigator.vibrate) { try { navigator.vibrate(12); } catch { /* titresim yok */ } }
    }
  }, LONG_PRESS_MS);
}

function onTouchMove(e) {
  if (!press || !e.touches || !e.touches.length) return;
  const tp = e.touches[0];
  if (Math.hypot(tp.clientX - press.x, tp.clientY - press.y) > TOUCH_SLOP_PX) cancelLongPress();
}

function onClickCapture(e) {
  if (performance.now() < swallowClickUntil) {
    e.stopPropagation();
    e.preventDefault();
    swallowClickUntil = 0;
  }
}

export function initContextMenu(c) {
  ctx = c;
  map = c.map;
  store = c.store;
  const container = map.getContainer();
  container.addEventListener('contextmenu', onContextMenu);
  container.addEventListener('touchstart', onTouchStart, { passive: true });
  container.addEventListener('touchmove', onTouchMove, { passive: true });
  container.addEventListener('touchend', cancelLongPress, { passive: true });
  container.addEventListener('touchcancel', cancelLongPress, { passive: true });
  // uzun basistan sonraki tik: haritanin kendi dinleyicilerinden once (ust kapta, yakalama evresinde) yutulur
  (container.parentElement || container).addEventListener('click', onClickCapture, true);
  container.addEventListener('wheel', () => closeMenu(false), { passive: true });
  map.on('movestart zoomstart', () => closeMenu(false));
  store.on('tool', () => closeMenu(false));
  store.on('viewAs', () => closeMenu(false));
}

export const init = initContextMenu;
