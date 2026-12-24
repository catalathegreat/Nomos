// Sag panel (SPEC-v3 3.3): secili oge ya da ulkenin ozellikleri. Varsayilan gorunum sade:
// baslik ve aciklama (tek kutu), gorunum (ikon + renk), durum yongalari, "Kimler gorebilir?" tek liste.
// Geri kalan her sey kapali "Diger ayarlar" bolumunde. Arayuz metinleri t('Turkce', 'English'),
// kullanicinin yazdigi icerik tek alandir ve cevrilmez (SPEC-v3 1).
import { STATUSES, ECHELONS, ICON_SHAPES } from '/shared/schema.js';
import { typedName } from '/shared/given-names.js';
import { canSeeEntity, effectiveVisibility, matchesVisibility } from '/shared/visibility.js';
import { t, pick, label, getLang } from '/shared/i18n.js';
import { resolveColors, swatchSVG, BASE_SWATCHES } from '/shared/colors.js';
import * as icons from '../icons.js';
import { openColorPicker } from '../colorpicker.js';
import {
  focusItem, deleteItemInteractive, duplicateItem, canDeleteItem, fmtKm, labelPoint, needsVertexUnlock, unlockVertexEdit,
} from '../render.js';
import {
  getCountryFeature, getCountryName, getOriginalName, effectiveCountryGeometry, focusCountry,
  updateCountry, defaultCountryLayerId, countPositions, NEUTRAL_OVERRIDE_STYLE, NEW_OVERRIDE_VISIBILITY,
  publishCountry, pendingRelated, pendingRelatedItem, publishItem, linkedChangesEn,
  capitalFor, openCapitalPicker, isCountryRemoved, hasCountryDraft, chainHasDraft, discardDrafts, draftKeptItems,
  visibilityReachesOutside, countryUpdateOp,
  isProvinceCode, provinceInfo, admin1Count, admin1Mode, setAdmin1Mode, selectProvinceCountry,
  countryAt, forEachBaseFeature, countriesReady, // SPEC-v35 4.3: tesis sahibinin onerisi ve secicisi
} from '../countries.js';
import { openProvinceTransfer, provinceTransferBlocked, ownerDisplayName, newStateTitle } from '../province-transfer-ui.js';
import { provinceHeldBox, heldText } from '../held-ui.js'; // SPEC-v46 2
import { isStateItem, biggestPlace } from '../countries-state.js'; // SPEC-v46 3.5: haritada dogan devlet ulke panelini kullanir
import { createWriteQueue, retryOnReconnect, valueAfterBlur } from '../pendingwrites.js';
import { markLocal, markWrite, isLocalControl, offlineMenuItem, setOfflineDisabled } from '../offline.js';
import { requestTool, rememberStyle, iconNames, readRadius, radiusText } from '../draw.js';
import { popupMenu, svgIcon } from '../map.js';
import { viewerParties, partyNames, partyLinkSig } from '../party-count.js';
import { legendEntries } from '../legend.js';
import { partyVisibilityPicker, selectableGroupIds } from './party-visibility.js';
import { forcesSection, forcesStateSection, forceStatsBar, forcesSig, applyFaction } from './forces.js';
import { commandSection, commandSig } from './command-panel.js';
import { govSection, govSig, govAudience } from './gov-card.js'; // SPEC-v35 4.1 hukumet karti ozeti
import { economySection, economySig } from './economy-item.js'; // SPEC-v35 4.3 ekonomik tesis bolumu
import { requestEconomyCard } from './economy-item.js'; // SPEC-v36 6.1 sade isaretin "+ Ekle" satiri
import { linkNodes } from '../linktext.js';
import { countBox, parseCount } from '../num-echo.js';
import { seedSiblings } from '/shared/seed-siblings.js';
import { seedWarning } from './party-visibility.js';
import { partyBadge, setIdColor } from '../idbadge.js';
import { factionById, factionName } from '../unit-text.js';
import { partyCards, styleParty, landParty } from '/shared/party.js'; // SPEC-v37 2.7: Gorunum satirindaki taraf ciplerinin rozet harfleri
import { changePicker, rememberParty } from './party-place.js'; // v37 inceleme D15: delegenin "Degistir" secicisi sabit renkte; SPEC-v38 son taraf

let ctx = null;
let store = null;
let ui = null;
let root = null;
let panel = null;
let current = { key: '', sig: '', still: '' };
let deferred = false; // acik bir secim kutusu varken yeniden cizim ertelenir
let moreOpen = false; // "Diger ayarlar" acik mi (yeniden cizimde korunur)
// Az once degeri secilen liste kutusu (D Y-1): secim yapilinca liste kapanmistir, panel beklemeden yeniden cizilir
// (or. "Secili taraflar…" secilince onay kutulari hemen cikar). Liste yeniden acilinca (fare) unutulur.
let lastChange = null; // { field, at }
const CHANGE_GRACE_MS = 4000;
// Duzeltme U-5: silme ya da kaldirma dugmesi yeniden cizimde yok olur; odak bu alana gecer ({ field, at }, focusNext)
let pendingFocus = null;
const FOCUSABLE = 'button, select, input, textarea, [tabindex]:not([tabindex="-1"])';

// Dil degisince sayfa yeniden yuklenir: tablolar acilista bir kez cozulur.
const TYPE_LABELS = {
  marker: t('İşaret', 'Marker'),
  polygon: t('Alan', 'Area'),
  line: t('Çizgi', 'Line'),
  arrow: t('Cephe oku', 'Front arrow'),
  circle: t('Menzil', 'Range'),
  label: t('Metin', 'Text'),
};
// Tur adi baska modullerde de ayni sozcukle (baglam menusu basligi, SPEC-v10 BM-24)
export function itemTypeLabel(type) {
  return TYPE_LABELS[type] || type || '';
}
const KIND_OPTIONS = [
  { value: 'region', label: t('Bölge', 'Area') },
  { value: 'state', label: t('Yeni ülke', 'New country') },
  { value: 'zone', label: t('Askerî bölge', 'Military zone') },
];
const ARROW_OPTIONS = [
  { value: 'end', label: t('Uçta', 'At the end') },
  { value: 'both', label: t('İki uçta', 'At both ends') },
];
const DASH_OPTIONS = [
  { value: '', label: t('Düz', 'Solid') },
  { value: '8 6', label: t('Kesikli', 'Dashed') },
  { value: '6 6', label: t('Kısa kesikli', 'Short dashes') },
  { value: '2 6', label: t('Noktalı', 'Dotted') },
  { value: '12 6 2 6', label: t('Kesik-noktalı', 'Dash-dot') },
];
const SHAPE_LABELS = {
  circle: t('Daire', 'Circle'),
  square: t('Kare', 'Square'),
  diamond: t('Karo', 'Diamond'),
  pin: t('İğne', 'Pin'),
  none: t('Kapsız (yalnız sembol)', 'No container (symbol only)'),
};
// Durum yongalari (kisa adlar); uzun ad ipucunda
const STATUS_CHIPS = {
  active: t('Aktif', 'Active'),
  damaged: t('Hasarlı', 'Damaged'),
  disorganized: t('Dağınık', 'Disorganized'),
  destroyed: t('İmha', 'Destroyed'),
  unverified: t('Doğrulanmamış', 'Unverified'),
  planned: t('Planlanan', 'Planned'),
};
const MODE_SHORT = {
  public: t('Herkes', 'Everyone'),
  admin: t('Sadece Kriz Masası', 'Crisis Staff only'),
  custom: t('Seçili taraflar', 'Selected parties'),
};
const LOCALE = t('tr-TR', 'en-GB');
const COLOR_KEYS = ['paletteId', 'color', 'color2', 'pattern', 'fg', 'border'];

// ---------------------------------------------------------------- bekleyen yazimlar
// Metin kutulari kuyruga yazar (pendingwrites.js, gece 9 Kas Y1): baglanti yokken ya da yanit gelmezken yazim
// kaybolmaz, baglanti gelince sunucu degeriyle karsilastirilip gonderilir. Kutunun yaninda "gonderilmedi" isareti;
// ust cubuk store.pendingWrites'tan okur ve bekleyen yazim varken "Kaydedildi" demez.

const queue = createWriteQueue({
  isConnected: () => !!(store && store.connected),
  onChange: (counts) => {
    if (store) store.setPending('inspector', counts);
    markUnsent();
  },
  onError: (err) => { if (ui) ui.toast(ui.errorMessage(err), 'error', 5000); },
  onConflict: (entry, server, why) => {
    const field = entry.label || '?';
    const text = String(entry.value || '').trim();
    const short = text.length > 80 ? `${text.slice(0, 80)}…` : text;
    if (why === 'gone') {
      ui.toast(t('Bağlantı yokken "{field}" alanına yazdığınız metin gönderilmedi: öğe artık yok.',
        'The text you typed in "{field}" while offline was not sent: the item no longer exists.', { field }), 'warn', 9000);
      return;
    }
    ui.toast(t('Bağlantı yokken "{field}" alanına yazdığınız metin gönderilmedi, çünkü bu arada başka biri değiştirdi. Kutu sunucudaki değere döndü. Sizin metniniz: "{text}"',
      'The text you typed in "{field}" while offline was not sent, because someone else changed it meanwhile. The box now shows the server value. Your text: "{text}"',
      { field, text: short }), 'warn', 12000);
    // panel bu varligi gosteriyorsa kutu sunucu degerine doner (odakta olsa da)
    const node = root && root.querySelector(`[data-wkey="${CSS.escape(entry.key)}"]`);
    if (node) node.value = String(server ?? '');
  },
});

function flush(key) {
  return queue.flush(key);
}

// Bekleyen butun yazimlari hemen gonder; donen soz hepsi yanitlaninca cozulur (dil degisimi yenilemeden once bekler)
function flushAll() {
  return queue.flushAll();
}

// Gonderilemeyen yazimin kutusu isaretlenir (title ve aria-describedby yerine kisa, iki dilli ipucu)
function markUnsent() {
  if (!root) return;
  for (const node of root.querySelectorAll('[data-wkey]')) {
    const off = queue.isUnsent(node.dataset.wkey);
    node.classList.toggle('insp-unsent', off);
    const row = node.closest('.insp-field');
    const lab = row && row.querySelector('.insp-label');
    if (lab) {
      const note = lab.querySelector('.insp-unsent-note');
      if (off && !note) lab.append(ui.el('span.insp-unsent-note', {}, t('gönderilmedi', 'not sent')));
      else if (!off && note) note.remove();
    }
    if (off) node.title = t('Gönderilmedi: bağlantı gelince gönderilecek', 'Not sent: it will be sent when the connection is back');
    else node.removeAttribute('title');
  }
}

// ---------------------------------------------------------------- imza (gereksiz yeniden cizimi onler)

const geomIds = new WeakMap();
let geomSeq = 0;
function geomId(g) {
  if (!g || typeof g !== 'object') return 0;
  if (!geomIds.has(g)) geomIds.set(g, ++geomSeq);
  return geomIds.get(g);
}

function contextSig() {
  const v = store.view();
  return JSON.stringify([
    store.viewAsId, store.raw.me,
    v.layers.map((l) => [l.id, l.name, l.nameEn, l.locked, l.visibility]),
    store.raw.profiles.map((p) => [p.id, p.displayName, p.displayNameEn, p.role, p.groupIds, p.canEdit]),
    store.raw.groups.map((g) => [g.id, g.name, g.nameEn, g.color]),
    (v.palette || []).map((p) => [p.id, p.name, p.nameEn, p.color, p.color2, p.pattern, p.fg]),
    partyLinkSig(store.raw.factions), // taraf sayimi (party-count.js)
    forcesSig(),
  ]);
}

// still: geometri disarida (SPEC-v33 3.4: yalniz geometrisi degisen ogede panel bastan kurulmaz)
function signature(model, still = false, ctxSig = contextSig()) {
  const ent = model.kind === 'item' ? model.item : model.ov;
  const flat = ent ? (still ? { ...ent, geometry: 0, updatedAt: 0 } : { ...ent, geometry: geomId(ent.geometry) }) : null;
  const extra = model.kind === 'country'
    ? [geomId(effectiveCountryGeometry(model.id)), model.fullAdmin ? pendingRelated(model.id) : [], capitalSig(model.id),
      model.fullAdmin ? chainHasDraft({ kind: 'country', id: model.id }) : false,
      // v19 il sinirlari: kip ve il sayisi (dizin yuklenince), ilin tur adi
      model.fullAdmin && !isProvinceCode(model.id) ? [admin1Mode(model.id), admin1Count(model.id)] : 0,
      isProvinceCode(model.id) ? [provinceInfo(model.id), heldText(model.id)] : 0,
      // v29 il aktarma girisleri: yeni tabanda acik, eski tabanda sonuk ve nedenli
      model.fullAdmin ? provinceTransferBlocked() : 0]
    : (model.fullAdmin ? [pendingRelatedItem(model.id), chainHasDraft({ kind: 'item', id: model.id }), commandSig(model.id), // SPEC-v25 5.5
      // v19: bu ikondan kalan son bilinen konum isaretleri (Birlikler bolumundeki satir)
      (store.raw.lastSeen || []).filter((m) => m && m.itemId === model.id).map((m) => [m.id, m.for]), economySig(model),
      // SPEC-v35 4.3: tesis bolumunun sahip onerisi ve secicisi ulke verisini okur; veri gelince bolum imzayla (zorla degil,
      // yazilan kutu korunarak) yeniden kurulur (v34 kurali: oge paneli countriesLoaded'da zorla kurulmaz)
      model.item && model.item.type === 'marker' ? countriesReady() : 0]
      : [commandSig(model.id), economySig(model)]); // SPEC-v35 4.3: tesis sahibinin adi, karti ve para birimi
  // SPEC-v35 4.1: hukumet karti ozeti (ulke ve devlet ogesi); kart ayri koleksiyonda durur, imzaya ayrica girer
  return JSON.stringify([model.kind, model.id, flat, model.editable, model.fullAdmin, extra, govSig(model.id)]) + ctxSig;
}

// ---------------------------------------------------------------- modeller

function isFullAdmin() {
  return store.isAdmin() && !store.isViewingAs();
}

// Baskent satiri yeniden cizim imzasi: baskent baska ulkenin degisikligiyle de dusebilir (Toprak aktar)
function capitalSig(code) {
  const st = capitalFor(code);
  return [st.ready, st.removed, st.custom, st.candidates.map((c) => c.name), st.capitals.map((c) => c.name)];
}

// "Baskent" satiri (SPEC-v4 5): su anki baskent ya da "Baskent yok"; Kriz Masasinda "Degistir"
function capitalRow(code, editable) {
  const st = capitalFor(code);
  const value = ui.el('div.insp-capital');
  if (!st.ready) {
    value.append(ui.el('span.insp-capital-none', {}, '…'));
  } else if (st.capitals.length) {
    value.append(ui.el('span.insp-capital-star', { 'aria-hidden': 'true' }, '★'),
      ui.el('span.insp-capital-name', {}, st.capitals.map((c) => c.name).join(', ')));
  } else {
    value.append(ui.el('span.insp-capital-none', {}, t('Başkent yok', 'No capital')));
  }
  if (editable && !st.removed) {
    value.append(btn(t('Değiştir', 'Change'), () => openCapitalPicker(code), '', t('Ülkedeki şehirlerden birini başkent yap', "Make one of the country's cities the capital")));
  }
  const rows = [fieldRow(t('Başkent', 'Capital'), value, 'insp-capital-row')];
  if (st.ready && !st.removed && !st.capitals.length && st.candidates.length) {
    const names = st.candidates.map((c) => c.name).join(', ');
    rows.push(ui.el('div.insp-muted', {}, st.candidates.length === 1
      ? t('{name} artık bu ülkenin sınırları içinde değil.', "{name} is no longer inside this country's borders.", { name: names })
      : t('{name} artık bu ülkenin sınırları içinde değil.', "{name} are no longer inside this country's borders.", { name: names })));
  }
  return rows;
}

function itemModel(id) {
  const v = store.view();
  const item = v.itemsById.get(id);
  if (!item) return null;
  const fullAdmin = isFullAdmin();
  const raw = fullAdmin ? (store.rawItem(id) || item) : item;
  const editable = !store.isViewingAs() && store.canEdit(item);
  return { kind: 'item', id, item: raw, editable, fullAdmin, layer: v.layersById.get(raw.layerId) || null };
}

function countryModel(code) {
  const v = store.view();
  const fullAdmin = isFullAdmin();
  const ov = fullAdmin ? store.rawCountry(code) : (v.countries[code] || null);
  if (!ov && !getCountryFeature(code)) return null;
  // kaldirilan ulke secilemez, paneli de acilmaz (SPEC-v4 6); geri getirme Gecmis sekmesinden
  if (isCountryRemoved(code)) return null;
  return { kind: 'country', id: code, ov, editable: fullAdmin, fullAdmin, layer: ov && ov.layerId ? v.layersById.get(ov.layerId) || null : null };
}

// ---------------------------------------------------------------- form yardimcilari

function fieldRow(text, control, extraClass = '') {
  // acilir liste ve girdiler adini secili degerden degil satir etiketinden alsin (C D7)
  const own = control instanceof Element
    ? (control.matches('select, input, textarea') ? control : control.querySelector(':scope.insp-range-wrap > input'))
    : null;
  if (own && !own.hasAttribute('aria-label')) own.setAttribute('aria-label', text);
  return ui.el(`div.insp-field${extraClass ? '.' + extraClass : ''}`, {}, ui.el('span.insp-label', {}, text), control);
}

function readRow(text, value) {
  const v = value === null || value === undefined || value === '' ? '—' : value;
  return fieldRow(text, v instanceof Node ? v : ui.el('div.insp-value', {}, String(v)), 'ro');
}

// send(deger) Promise dondurur ve hatada reddeder (kuyruk hatayi siniflar); read() sunucudaki guncel degeri verir
// (varlik yoksa undefined). Bekleyen ya da gonderilemeyen yazim varsa kutu onu gosterir: araya giren bir yama paneli
// yeniden cizse de yazilan metin kutudan silinmez.
// Odak cikinca kutu sunucudaki guncel degere esitlenir (SPEC-v11 G-3): odaktaki kutu yeniden cizimde korundugu icin
// baskasinin bu arada yaptigi degisiklik kutuda gorunmuyordu; odak cikinca da eski metin kaliyordu. read verilmezse
// (canli deger okunamiyorsa) esitleme yapilmaz.
function textControl(fkey, field, value, send, { multiline = false, placeholder = '', maxLength = 200, type = 'text', ariaLabel = '', read = null, label = '' } = {}) {
  const liveRead = typeof read === 'function';
  if (!liveRead) read = () => value;
  const node = multiline
    ? ui.el('textarea.input.insp-textarea', { rows: 3, placeholder, maxLength })
    : ui.el('input.input', { type, placeholder, maxLength });
  if (ariaLabel) node.setAttribute('aria-label', ariaLabel);
  const key = `${fkey}|${field}`;
  const waiting = queue.pendingValue(key);
  node.value = waiting !== undefined ? waiting : (value || '');
  node.dataset.field = field;
  node.dataset.wkey = key;
  if (queue.isUnsent(key)) node.classList.add('insp-unsent');
  node.addEventListener('input', () => {
    queue.schedule(key, { value: node.value, read, send, label: label || ariaLabel || field, onOverwrite: liveRead ? notifyOverwrite : null });
  });
  node.addEventListener('blur', () => {
    const sent = queue.pendingValue(key); // odak cikarken gonderilecek yazim (yoksa undefined)
    flush(key).then(() => settleAfterBlur(node, key, liveRead ? read : null, sent), () => {});
  });
  if (!multiline) node.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); flush(key); } });
  // v12 duzeltme A2: yazim gidip yama gelince panel yeniden cizilir ve odaktaki kutu yenisiyle degisir; tarayicinin
  // kendi geri alma gecmisi eski kutuyla gider ve Ctrl+Z hicbir sey yapmaz. Kutuya girildigi andaki metin saklanir
  // (yeniden cizimde de); tarayici geri alacak bir sey bulamazsa Ctrl+Z kutuyu o metne dondurur ve yazim kuyruga girer.
  node.addEventListener('focus', () => {
    if (!typingOrigin || typingOrigin.key !== key) typingOrigin = { key, value: node.value };
  });
  node.addEventListener('blur', () => {
    setTimeout(() => {
      const a = document.activeElement;
      if (typingOrigin && typingOrigin.key === key && !(a && a.dataset && a.dataset.wkey === key)) typingOrigin = null;
    }, 0);
  });
  node.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.isComposing) return;
    if (String(e.key || '').toLowerCase() !== 'z' && e.code !== 'KeyZ') return;
    const before = node.value;
    setTimeout(() => {
      if (!node.isConnected || node.value !== before) return; // tarayici kendisi geri aldi
      const o = typingOrigin;
      if (!o || o.key !== key || o.value === node.value) return;
      node.value = o.value;
      node.dispatchEvent(new Event('input'));
    }, 0);
  });
  return node;
}

// Odaktaki metin kutusuna girildigi andaki metin (A2): { key, value } ya da null
let typingOrigin = null;

// G-3: gonderim bittikten sonra kutu sunucu degerini gosterir. Yazim hala kuyruktaysa, kullanici kutuya geri donduyse
// ya da gonderilen metin sunucuya gecmediyse (dogrulama reddi) kutuya dokunulmaz (karar pendingwrites.valueAfterBlur).
function settleAfterBlur(node, key, read, sent) {
  if (!read || !node.isConnected || document.activeElement === node) return;
  let serverValue;
  try { serverValue = read(); } catch { return; }
  const next = valueAfterBlur({ boxValue: node.value, serverValue, sentValue: sent, stillPending: queue.has(key) });
  if (next !== undefined) node.value = next;
}

// G-11: baglanti varken, yazim gonderilmeden hemen once baska biri ayni alani degistirmis. Yazim yine gider (son yazan
// kazanir; yazan kisinin metni silinmez), ama sessizce degil: ezilen deger gosterilir, istenirse geri yazilir.
function notifyOverwrite(entry, other) {
  if (!ui) return;
  const field = entry.label || '?';
  const text = String(other ?? '').trim();
  const short = text.length > 120 ? `${text.slice(0, 120)}…` : text;
  ui.toast(short
    ? t('Siz "{field}" alanına yazarken başka biri bu alanı değiştirdi. Sizin yazdığınız kaydedildi; öbür değer şuydu: "{text}"',
      'While you were typing in "{field}", someone else changed it. Your text was saved; the other value was: "{text}"', { field, text: short })
    : t('Siz "{field}" alanına yazarken başka biri bu alanı boşalttı. Sizin yazdığınız kaydedildi.',
      'While you were typing in "{field}", someone else cleared it. Your text was saved.', { field }), 'warn', 12000);
}

// v49 F-4: yazi kutusundaki adrese dokunulamaz; aciklamadaki baglantilar kutunun altinda durur (kural linktext.js, bultendeki gibi)
function linkLine(input) {
  const out = ui.el('div.insp-links');
  const paint = () => {
    const seen = new Set();
    const links = linkNodes(input.value).filter((a) => typeof a !== 'string' && !seen.has(a.getAttribute('href')) && seen.add(a.getAttribute('href')));
    out.replaceChildren(...links);
    out.hidden = !links.length;
  };
  input.addEventListener('input', paint);
  paint();
  return out;
}

// Tek kutu (SPEC-v3 1): deger field || fieldEn (eski veri); yazarken field = deger, fieldEn = ''
// send(yama) Promise doner (ham op, hata reddedilir); readObj() varligin guncel halini verir (yoksa undefined)
function singleField(fkey, field, text, obj, send, { multiline = false, maxLength = 200, placeholder = '', readObj = null } = {}) {
  // Haritadaki etiketle ayni deger (eski iki dilli veride de tutarli, v3fix dogrulama D Y-G)
  const value = obj ? pick(obj, field) : '';
  const read = readObj ? () => { const cur = readObj(); return cur === undefined ? undefined : pick(cur, field); } : null;
  const input = textControl(fkey, field, value, (val) => send({ [field]: val, [`${field}En`]: '' }), {
    multiline, maxLength, placeholder, ariaLabel: text, read, label: text,
  });
  const row = fieldRow(text, input, multiline ? 'grow' : '');
  if (field === 'description') row.append(linkLine(input));
  return row;
}

function selectControl(field, options, value, onChange) {
  const sel = ui.el('select.input', { dataset: { field } });
  let found = false;
  for (const o of options) {
    const opt = ui.el('option', { value: o.value }, o.label);
    if (o.value === value) { opt.selected = true; found = true; } else if (o.disabled) opt.disabled = true;
    sel.append(opt);
  }
  if (!found && value !== undefined && value !== null) {
    const opt = ui.el('option', { value }, t('Özel ({value})', 'Custom ({value})', { value }));
    opt.selected = true;
    sel.append(opt);
  }
  // Klavyeyle (ok tuslari) gezinirken her ara deger 'change' atar. Hemen gondermek gizli bir ogeyi bir anligina
  // delegelere acabiliyordu (v3fix dogrulama D Y-A): son deger kisa bir beklemeden sonra ya da odak cikinca gider.
  let pending = null;
  const commit = () => {
    if (pending === null) return;
    clearTimeout(pending);
    pending = null;
    lastChange = { field, at: Date.now() };
    onChange(sel.value);
  };
  sel.addEventListener('change', () => {
    lastChange = { field, at: Date.now() };
    clearTimeout(pending);
    pending = setTimeout(commit, 450);
  });
  sel.addEventListener('blur', commit);
  return sel;
}

function rangeControl(field, { min, max, step, value, fmt = (x) => String(x) }, onChange) {
  const out = ui.el('span.insp-range-val', {}, fmt(value));
  const inp = ui.el('input.insp-range', { type: 'range', min: String(min), max: String(max), step: String(step), dataset: { field } });
  inp.value = String(value);
  inp.addEventListener('input', () => { out.textContent = fmt(Number(inp.value)); });
  inp.addEventListener('change', () => onChange(Number(inp.value)));
  return ui.el('div.insp-range-wrap', {}, inp, out);
}

// step 1: adet kutusu, binlik ayracli yazim okunur (num-echo.js countBox). Otekiler (enlem, boylam) ondaliklidir
function numberControl(field, value, onChange, { min, max, step = 'any' } = {}) {
  const whole = step === 1;
  const inp = whole ? countBox('input.input.insp-num', { dataset: { field } }) : ui.el('input.input.insp-num', { type: 'number', step: String(step), dataset: { field } });
  if (min !== undefined) inp.min = String(min);
  if (max !== undefined) inp.max = String(max);
  let last = value;
  inp.value = value === undefined || value === null ? '' : String(value);
  inp.zmSetValue = (v) => { last = v; inp.value = v === undefined || v === null ? '' : String(v); };
  inp.addEventListener('change', () => {
    const n = whole ? parseCount(inp.value) ?? NaN : Number(String(inp.value).replace(',', '.'));
    if (!Number.isFinite(n) || (min !== undefined && n < min) || (max !== undefined && n > max)) {
      ui.toast(t('Geçersiz sayı', 'Invalid number'), 'error');
      inp.value = last === undefined || last === null ? '' : String(last);
      return;
    }
    onChange(n);
  });
  return inp;
}

// Yaricap: "1.500" Turkcede, "1,500" Ingilizcede bin bes yuz (v49 H-6; draw.js menzil penceresiyle ayni okuma)
function radiusControl(value, onChange) {
  const inp = ui.el('input.input.insp-num', { type: 'text', inputmode: 'decimal', value: radiusText(value), dataset: { field: 'radiusKm' } });
  let last = value;
  inp.zmSetValue = (v) => { last = v; inp.value = radiusText(v); };
  inp.addEventListener('change', () => {
    const n = readRadius(inp.value);
    if (n !== null && n >= 0.01 && n <= 20000) { onChange(n); return; }
    ui.toast(t('Yarıçap 0,01 ile 20.000 km arasında olmalı', 'The radius must be between 0.01 and 20,000 km'), 'error');
    inp.value = radiusText(last);
  });
  return inp;
}

function checkControl(field, checked, text, onChange) {
  const box = ui.el('input', { type: 'checkbox', dataset: { field } });
  box.checked = !!checked;
  box.addEventListener('change', () => onChange(box.checked));
  return ui.el('label.insp-check', {}, box, ui.el('span', {}, text));
}

function section(title, ...children) {
  return ui.el('section.insp-sec', {}, title ? ui.el('h4.insp-sec-title.zm-sec-label', {}, title) : null, ...children);
}

function btn(text, onClick, kind = '', title = '') {
  return ui.el(`button.btn.small${kind ? '.' + kind : ''}`, { type: 'button', onclick: onClick, title: title || undefined }, text);
}

// Dugmenin basina simge (v24, alt eylem satiri)
function withIco(node, name) {
  node.prepend(svgIcon(name));
  return node;
}

function pct(x) {
  const n = Math.round((Number(x) || 0) * 100);
  return t('%{n}', '{n}%', { n });
}

function fmtArea(km2) {
  const n = Number(km2) || 0;
  return `${n.toLocaleString(LOCALE, { maximumFractionDigits: n < 10 ? 2 : 0 })} km²`;
}

function profileName(id) {
  const p = store.raw.profiles.find((x) => x.id === id);
  return p ? pick(p, 'displayName') || p.username : '';
}

function layerName(layer) {
  return layer ? pick(layer, 'name') || t('Adsız katman', 'Untitled layer') : '';
}

// "Diger ayarlar" katlanir bolumu; acik/kapali durumu yeniden cizimde korunur. Salt okunur panelde ayar yok,
// bilgi var: baslik "Ayrintilar" (deneyim D-6)
function moreSection(children, { readOnly = false } = {}) {
  const body = [children].flat(2).filter(Boolean);
  if (!body.length) return null;
  const det = ui.el('details.insp-more');
  det.open = moreOpen;
  det.addEventListener('toggle', () => { moreOpen = det.open; });
  // bolum etiketi dili (asama 2 duzeltme G2-4): Savas ve Gecmis akordeonlariyla ayni buyuk harf etiket
  det.append(ui.el('summary.insp-more-sum', {}, svgIcon(readOnly ? 'log' : 'settings', 'insp-sec-ico'), ui.el('span.insp-more-title', {}, readOnly ? t('Ayrıntılar', 'Details') : t('Diğer ayarlar', 'More settings'))), ui.el('div.insp-more-body', {}, ...body));
  return det;
}

function subHead(text) {
  return ui.el('div.insp-sub', {}, text);
}

// "Ad ve gorunum" karti (v24): baslik, aciklama, ikon ve renk. Birligi olan ikonda once sayilar durur, bu kart kapali
// gelir; birligi olmayan ogede en ustte ve aciktir. Kullanici acip kapattiysa karari oturum boyunca gecerli.
let lookOpen = null;
let countryLookOpen = null; // SPEC-v36 6.3: ulke panelinin "Ad ve gorunum" karti (Kriz Masasi; ilk kez kapali)
let forcesAskedFor = ''; // SPEC-v36 6.1: sade isarette "+ Birlik" ile istenen birlik karti
function lookSection(children, sum, openByDefault) {
  const det = ui.el('details.insp-more.insp-look-sec');
  det.open = lookOpen === null ? openByDefault : lookOpen;
  const was = det.open;
  det.addEventListener('toggle', () => { if (det.open !== was || lookOpen !== null) lookOpen = det.open; });
  det.append(
    ui.el('summary.insp-more-sum', {}, svgIcon('palette', 'insp-sec-ico'),
      ui.el('span.insp-more-title', {}, t('Ad ve görünüm', 'Name and appearance')),
      sum ? ui.el('span.zm-sec-sum', {}, sum) : null),
    ui.el('div.insp-more-body', {}, ...children));
  return det;
}

// Ulke panelinin "Ad ve gorunum" karti (SPEC-v36 6.3): kart ozeti ustte oldugu icin ilk kez kapali gelir; karar oturum boyunca
// gecerli (oge panelinin lookOpen'indan ayri)
function countryLookSection(children, sum) {
  const det = ui.el('details.insp-more.insp-look-sec.insp-country-look');
  det.open = countryLookOpen === null ? false : countryLookOpen;
  det.addEventListener('toggle', () => { countryLookOpen = det.open; });
  det.append(
    ui.el('summary.insp-more-sum', {}, svgIcon('palette', 'insp-sec-ico'),
      ui.el('span.insp-more-title', {}, t('Ad ve görünüm', 'Name and appearance')),
      sum ? ui.el('span.zm-sec-sum', {}, sum) : null),
    ui.el('div.insp-more-body', {}, ...children));
  return det;
}

// ---------------------------------------------------------------- gonderim

function liveItem(id) {
  return isFullAdmin() ? store.rawItem(id) : store.view().itemsById.get(id);
}

function sendItem(id, patch) {
  return ui.guard(ctx.op('item:update', { id, patch }));
}

// Kuyruk icin ham yol: hata bildirilmez, reddedilir
function sendItemRaw(id, patch) {
  return ctx.op('item:update', { id, patch });
}

// Kuyrugun karsilastirdigi guncel deger: sunucunun bu kullaniciya gonderdigi ham durum (delegede zaten suzulmus)
function readItem(id) {
  return () => store.rawItem(id) || undefined;
}
function readCountry(code) {
  return () => store.rawCountry(code) || null;
}

// Katman degisimi (SPEC-v3 7): gorunurluk gonderilmez, sunucu ogeyi yeni katmanin gorunurluguna ('inherit') dondurur
function moveItemToLayer(id, layerId) {
  const layer = store.view().layersById.get(layerId);
  const name = layerName(layer) || layerId;
  return ui.guard(ctx.op('item:update', { id, patch: { layerId } }),
    t('Öğe \'{name}\' katmanına taşındı; artık bu katmanın görünürlüğünü kullanıyor.', 'The item was moved to the layer \'{name}\'; it now uses this layer\'s visibility.', { name }));
}

function sendItemStyle(id, partial) {
  const cur = liveItem(id);
  if (!cur) return null;
  return sendItem(id, { style: { ...(cur.style || {}), ...partial } });
}

function sendIcon(id, partial) {
  const cur = liveItem(id);
  if (!cur) return null;
  return sendItem(id, { icon: { ...(cur.icon || {}), ...partial } });
}

function sendCountry(code, patch) {
  return updateCountry(code, patch);
}

function sendCountryStyle(code, partial) {
  const cur = store.rawCountry(code);
  const base = cur && cur.style ? cur.style : NEUTRAL_OVERRIDE_STYLE;
  const next = { ...base, ...partial };
  // notr degisiklige ilk kez renk veriliyorsa: kontur otomatik olsun, dolgu gorunsun
  if (partial.color && partial.color !== base.color) {
    if (base.border === NEUTRAL_OVERRIDE_STYLE.border && base.color === NEUTRAL_OVERRIDE_STYLE.color && !('border' in partial && partial.border !== base.border)) next.border = '';
    if ((Number(base.fillOpacity) || 0) < 0.02 && partial.fillOpacity === undefined) next.fillOpacity = 0.35;
  }
  return updateCountry(code, { style: next });
}

// ColorSpec alt kumesi
function colorSpecOf(obj) {
  const out = {};
  for (const k of COLOR_KEYS) out[k] = obj && obj[k] !== undefined && obj[k] !== null ? obj[k] : '';
  if (!out.pattern) out.pattern = 'solid';
  return out;
}

// Seciciden donen spec mevcut renge birlestirilir (secicide olmayan alan korunur)
function mergeColor(cur, next) {
  const merged = colorSpecOf(cur);
  for (const k of COLOR_KEYS) if (next && next[k] !== undefined && next[k] !== null) merged[k] = next[k];
  return merged;
}

// ---------------------------------------------------------------- renk

function paletteList() {
  return store.view().palette || [];
}

// SPEC-v44 2.5 (D-09): delege renk adi okumaz. Kendi birliginde tarafinin adi (sunucunun `ours` isareti); baska ogede yalniz lejantta
// adi acik tarafin rengiyse o ad. Bilinmiyorsa null: yalniz renk ornegi durur. Doner: { name, color, own }
function viewerSide(item, spec) {
  const me = store.isOtherEye() ? store.raw.profiles.find((p) => p.id === store.viewAsId) : store.raw.me;
  if (item && item.ours && me) return { name: pick(me, 'displayName') || me.username || '', color: resolveColors(spec || {}, paletteList()).color, own: true };
  const rc = resolveColors(spec || {}, paletteList());
  if ((rc.pattern || 'solid') !== 'solid') return null;
  const row = legendEntries(store.view()).find((e) => String(resolveColors({ paletteId: e.id }, paletteList()).color).toLowerCase() === String(rc.color).toLowerCase());
  return row ? { name: row.name, color: rc.color, own: false } : null;
}

function colorPreview(spec, item = null) {
  const rc = resolveColors(spec || {}, paletteList());
  const wrap = ui.el('span.insp-color-read');
  const sw = ui.el('span.insp-swatch-svg', { 'aria-hidden': 'true' });
  // swatchSVG: dogrulanmis hex degerlerinden uretilen guvenilir SVG
  sw.innerHTML = swatchSVG(rc, 18);
  wrap.append(sw);
  // salt okunurda ham renk kodu (#f59e0b) gosterilmez: taban renk adi ya da yalniz ornek (deneyim D-6; SPEC-v38 etiket adi yok)
  const name = store.isAdmin() && !store.isOtherEye() ? colorDisplayName(rc) : (viewerSide(item, spec) || {}).name;
  if (name && !/^#[0-9a-f]{3,8}$/i.test(name)) wrap.append(ui.el('span', {}, name));
  return wrap;
}

// Renk dugmesi: renk ornegi + ad; tiklayinca renk secici acilir (SPEC-v3 3.3)
// getSpec: guncel spec (secici acildigi andaki), kind: 'icon'|'area'|'line'|'label'
// Dugmedeki ad (K Y3): taban renk adi (or. "Kirmizi (acik)"); yoksa '' (yalniz ornek).
// SPEC-v37 2.7: hex kodu hicbir dugme metninde, ipucunda ya da erisilebilir adda yazmaz. SPEC-v38: arayuzde renk etiketi yok;
// etikete bagli eski ogede de etiketin adi yazmaz (rengi resolveColors'tan gelir, ad taban renkten).
function colorDisplayName(rc) {
  const hex = String(rc.color || '').toLowerCase();
  const base = BASE_SWATCHES.find((s) => String(s.hex).toLowerCase() === hex);
  return base ? label(base) : '';
}

function colorButton(getSpec, kind, onPick, { allowPattern = true, allowFg = false, title } = {}) {
  const spec = getSpec();
  const rc = resolveColors(spec || {}, paletteList());
  const name = store.isAdmin() ? colorDisplayName(rc) : ''; // SPEC-v44 2.5: delege renk adi okumaz
  const spoken = name || t('özel renk', 'custom color');
  const b = ui.el('button.insp-colorbtn', {
    type: 'button',
    title: name ? `${t('Rengi değiştir', 'Change the color')}: ${name}` : t('Rengi değiştir', 'Change the color'),
    'aria-label': t('Renk: {name}. Değiştirmek için tıklayın', 'Color: {name}. Click to change', { name: spoken }),
  });
  const sw = ui.el('span.insp-swatch-svg', { 'aria-hidden': 'true' });
  sw.innerHTML = swatchSVG(rc, 22);
  b.append(sw);
  if (name) b.append(ui.el('span.insp-colorbtn-text', {}, name));
  b.addEventListener('click', async () => {
    const next = await openColorPicker(colorSpecOf(getSpec()), { kind, allowPattern, allowFg, title: title || t('Renk seç', 'Choose color') });
    if (next) onPick(mergeColor(getSpec(), next));
  });
  return b;
}

// ---------------------------------------------------------------- durum yongalari

// Oge turune gore anlamli durumlar (deneyim D-7): ok, cizgi ve metin icin "Hasarli / Daginik / Imha" anlamsiz.
// Ogenin su anki durumu listede yoksa (eski kayit) o da gosterilir, kaybolmasin.
const LINE_STATUSES = ['active', 'planned', 'unverified'];
export function statusKeysFor(type, current) {
  const all = STATUSES.map((s) => s.key);
  const keys = type === 'arrow' || type === 'line' || type === 'label' ? [...LINE_STATUSES] : all;
  const cur = current || 'active';
  if (!keys.includes(cur) && all.includes(cur)) keys.push(cur);
  return all.filter((k) => keys.includes(k));
}

function statusChips(item, editable) {
  // basma dugmeleri: secili olan aria-pressed=true (D Y-8); secili durum renk disinda dolguyla da belli
  const wrap = ui.el('div.insp-chipset', { role: 'group', 'aria-label': t('Durum', 'Status') });
  const allowed = statusKeysFor(item.type, item.status);
  for (const s of STATUSES) {
    if (!allowed.includes(s.key)) continue;
    const on = (item.status || 'active') === s.key;
    if (!editable && !on) continue;
    const chip = ui.el('button.insp-status', {
      type: 'button', 'aria-pressed': on ? 'true' : 'false', title: label(s),
      dataset: { status: s.key }, disabled: !editable,
      onclick: () => { if (!on) sendItem(item.id, { status: s.key }); },
    });
    // "Dogrulanmamis" yongasinda kucuk "?" ikonu (T19); ekran okuyucu yalniz adi okur
    if (s.key === 'unverified') chip.append(ui.el('span.insp-status-ico', { 'aria-hidden': 'true' }, '?'));
    chip.append(ui.el('span', {}, STATUS_CHIPS[s.key] || label(s)));
    if (on) chip.classList.add('on');
    wrap.append(chip);
  }
  return fieldRow(t('Durum', 'Status'), wrap);
}

// ---------------------------------------------------------------- Kimler gorebilir? (tek liste)

// Katmanin guncel gorunurlugu kisa metin olarak (SPEC-v3 7: "Katman gibi (…)" katmanin bugunku ayarini yazar).
// Secili taraflarda sayi, katmani goren taraf sayisidir (grup uyeleri dahil, Kriz Masasi haric).
function layerVisText(layer) {
  const lv = effectiveVisibility({ visibility: { mode: 'inherit' } }, layer);
  if (lv.mode !== 'custom') return MODE_SHORT[lv.mode] || lv.mode;
  const n = viewerParties(store.raw.profiles.filter((p) => p.role !== 'admin' && matchesVisibility(lv, p)), store.raw.factions).length;
  return n === 1
    ? t('Seçili taraflar: 1 taraf', 'Selected parties: 1 party')
    : t('Seçili taraflar: {n} taraf', 'Selected parties: {n} parties', { n });
}

function visibilityBlock(entity, layer, send, { forCountry = false, noLayer = false, audience = '' } = {}) {
  const vis = entity && entity.visibility ? entity.visibility : { mode: 'inherit', allowedProfiles: [], allowedGroups: [] };
  let allowedProfiles = [...(vis.allowedProfiles || [])];
  const allowedGroups = new Set(vis.allowedGroups || []);
  const sendVis = (mode) => send({ mode, allowedProfiles, allowedGroups: [...allowedGroups] });

  const options = [];
  if (!noLayer || vis.mode === 'inherit') {
    options.push({
      value: 'inherit',
      label: layer
        ? t('Katman gibi ({mode})', 'Same as layer ({mode})', { mode: layerVisText(layer) })
        : t('Katman yok: {mode}', 'No layer: {mode}', { mode: MODE_SHORT.admin }),
    });
  }
  options.push({ value: 'public', label: MODE_SHORT.public });
  options.push({ value: 'admin', label: MODE_SHORT.admin });
  options.push({ value: 'custom', label: t('Seçili taraflar…', 'Selected parties…') });
  const sel = selectControl('vis-mode', options, vis.mode || 'inherit', (mode) => sendVis(mode));
  sel.id = 'insp-vis-mode';
  // SPEC-v40 5 (D-05): ulkede bu kutu yalniz haritadaki degisikligi anlatir; ulke durumunun kime acik oldugu ayri yazar
  const parts = [fieldRow(forCountry ? t('Haritadaki görünümü kimler görür?', 'Who sees how it looks on the map?') : t('Kimler görebilir?', 'Who can see this?'), sel)];

  if (vis.mode === 'custom') {
    const groups = store.raw.groups || [];
    const custom = ui.el('div.insp-custom');
    // v24: tarafin tek satiri (taraf-tasarim.md 5). Istihbaratla acilmis girisi olan taraf ve grup toplu secilmez
    const intelOf = forCountry ? null : entity;
    const parties = partyVisibilityPicker({
      state: store.raw, profileIds: allowedProfiles, item: intelOf, prefix: 'vis', write: true,
      onChange: (next) => { allowedProfiles = next; sendVis('custom'); },
    });
    custom.append(ui.el('div.insp-row-btns', {},
      btn(t('Tümünü seç', 'Select all'), () => {
        selectableGroupIds(store.raw, intelOf).forEach((gid) => allowedGroups.add(gid));
        allowedProfiles = parties.selectAll();
        sendVis('custom');
      }),
      btn(t('Temizle', 'Clear'), () => {
        allowedGroups.clear();
        allowedProfiles = [];
        sendVis('custom');
      })));
    if (groups.length) {
      const list = ui.el('div.insp-checklist');
      for (const g of groups) {
        const row = checkControl(`vis-g-${g.id}`, allowedGroups.has(g.id), pick(g, 'name') || t('Adsız grup', 'Untitled group'), (on) => {
          if (on) allowedGroups.add(g.id); else allowedGroups.delete(g.id);
          sendVis('custom');
        });
        row.querySelector('span').prepend(ui.el('i.insp-dot', { style: { background: g.color } }));
        list.append(row);
      }
      custom.append(subHead(t('Kabineler (grup)', 'Cabinets (groups)')), list);
    }
    custom.append(subHead(t('Taraflar', 'Parties')), parties.node);
    parts.push(custom);
  }

  // SPEC-v25 3.13: istihbaratla acik bolme kardesi; kesin sayi acilirsa kardeslerinki de hesaplanir
  if (!forCountry && entity && entity.id && seedSiblings(store.raw.items, [entity.id]).length) parts.push(ui.el('div.insp-muted.insp-seed-warn', {}, seedWarning()));

  // Ozet gorunurluk AYARINA bakar (SPEC-v4 6): herkese acik ayar, henuz katilimci olmasa da herkese aciktir;
  // kimse secilmemis "Secili taraflar" yalniz Kriz Masasidir. Taraf sayisi ve adlar ayara gore gorenlerdir.
  const ent = entity || { visibility: vis };
  const effVis = effectiveVisibility(ent, layer);
  const participants = store.raw.profiles.filter((p) => p.role !== 'admin');
  const viewers = participants.filter((p) => canSeeEntity(p, ent, layer));
  // v24: sayi kart sayisidir (ayni tarafin girisleri tek taraf); title giris adlarini yazar
  const parties = viewerParties(viewers, store.raw.factions);
  const n = parties.length;
  let text;
  if (effVis.mode === 'public' && !participants.length) {
    text = t('Herkese açık (henüz taraf yok)', 'Public (no parties yet)');
  } else if (!visibilityReachesOutside(effVis) && !n && forCountry) {
    text = entity && entity.code
      ? t('Haritadaki değişikliği yalnız Kriz Masası görüyor.', 'Only the Crisis Staff can see the change on the map.')
      : t('Haritada değişiklik yok; ilkini önce yalnız Kriz Masası görür.', 'No change on the map yet; only the Crisis Staff will see the first one.');
  } else if (!visibilityReachesOutside(effVis) && !n) {
    text = t('Yalnız Kriz Masası görüyor.', 'Only the Crisis Staff can see it.');
  } else if (!n) {
    text = t('Seçili gruplarda henüz giriş yok; şimdilik yalnız Kriz Masası görüyor.', 'The selected groups have no sign-ins yet; for now only the Crisis Staff can see it.');
  } else if (forCountry && entity && entity.code && hasCountryDraft(entity.code)) {
    // taslak yayina kadar yalniz Kriz Masasinda (SPEC-v4 8, Y-7): ayar "Herkes" der, taslak seridi de ayni seyi
    text = t('Yayınlanmış hâlini {n} taraf görüyor; taslağı yalnız Kriz Masası görüyor.',
      n === 1 ? '1 party sees the published version; only the Crisis Staff sees the draft.' : '{n} parties see the published version; only the Crisis Staff sees the draft.', { n });
  } else if (forCountry) {
    text = t('Haritadaki değişikliği {n} taraf görüyor', n === 1 ? 'The change on the map is seen by 1 party' : 'The change on the map is seen by {n} parties', { n });
  } else {
    text = t('Bu öğeyi {n} taraf görüyor', n === 1 ? 'This item is seen by 1 party' : 'This item is seen by {n} parties', { n });
  }
  // v24: bolum basligi karttaki etikettir; simge yalin
  const visLabel = parts[0].querySelector('.insp-label');
  if (visLabel) visLabel.prepend(svgIcon('eye', 'insp-sec-ico'));
  const summary = ui.el('div.insp-viewers', {}, ui.el('span', {}, text));
  if (n) {
    const names = partyNames(viewers, participants, store.raw.factions).slice(0, 8);
    const more = n > 8 ? t(' ve {n} taraf daha', ' and {n} more', { n: n - 8 }) : '';
    summary.title = viewers.map((p) => pick(p, 'displayName') || p.username).join(', ');
    summary.append(ui.el('span.insp-viewers-names', {}, names.join(', ') + more));
  }
  parts.push(summary);
  if (audience) parts.push(ui.el('div.insp-muted', { dataset: { part: 'gov-audience' } }, t('Bu ayar haritadaki adı, rengi ve sınırı kapsar. {who}', 'This setting covers the name, color and border on the map. {who}', { who: audience })));
  const sec = section('', ...parts);
  sec.id = 'insp-vis-sec';
  return sec;
}

function editorsBlock(item) {
  const delegates = store.raw.profiles.filter((p) => p.role === 'delegate');
  const editors = new Set(item.editors || []);
  const list = ui.el('div.insp-checklist');
  if (!delegates.length) list.append(ui.el('div.insp-muted', {}, t('Delege yok.', 'There are no delegates.')));
  for (const p of delegates) {
    list.append(checkControl(`ed-${p.id}`, editors.has(p.id), pick(p, 'displayName') || p.username, (on) => {
      if (on) editors.add(p.id); else editors.delete(p.id);
      sendItem(item.id, { editors: [...editors] });
    }));
  }
  return ui.el('div.insp-group', {}, subHead(t('Bu öğeyi düzenleyebilir', 'Can edit this item')),
    ui.el('div.insp-muted', {}, t('Seçilen delegeler öğeyi görür, taşıyıp düzenleyebilir.', 'Selected delegates see the item and can move or edit it.')),
    list);
}

// ---------------------------------------------------------------- konum

function round(v, d) { const k = 10 ** d; return Math.round(v * k) / k; }

function pointEditor(model, coords, title) {
  const item = model.item;
  const [lng, lat] = coords;
  if (!model.editable) return readRow(title, ui.fmtLatLng(lat, lng));
  // SPEC-v33 3.4: koordinat yerinde guncellenebilir (movePointRows); gonderim obur kutunun guncel degerini kullanir
  let cur = [lng, lat];
  const send = (nLat, nLng) => sendItem(item.id, { geometry: { type: 'Point', coordinates: [nLng, nLat] } });
  const latIn = numberControl('lat', round(lat, 6), (v) => send(v, cur[0]), { min: -90, max: 90 });
  const lngIn = numberControl('lng', round(lng, 6), (v) => send(cur[1], v), { min: -540, max: 540 });
  const pair = ui.el('div.insp-pair', {},
    fieldRow(t('{label}: enlem', '{label}: latitude', { label: title }), latIn),
    fieldRow(t('{label}: boylam', '{label}: longitude', { label: title }), lngIn));
  pair.zmSetPoint = (c) => {
    cur = [c[0], c[1]];
    latIn.zmSetValue(round(c[1], 6));
    lngIn.zmSetValue(round(c[0], 6));
  };
  pointPairs.add(pair);
  return pair;
}

// "Son guncelleme" satiri: yerinde tasimada (movePointRows) degeri yazilir
const lastUpdatedNodes = new WeakSet();
function lastUpdatedRow(item) {
  const row = readRow(t('Son güncelleme', 'Last updated'), item.updatedAt ? ui.fmtTime(item.updatedAt) : '—');
  lastUpdatedNodes.add(row);
  return row;
}

// SPEC-v33 3.4: yalniz geometrisi degisen nokta ogesinde (isaret, metin, cember merkezi) panel bastan kurulmaz, koordinat
// kutulari guncellenir. Kutulardan biri odaktaysa ya da salt okunur satir varsa bugunku yol (yeniden kurma, erteleme).
const pointPairs = new WeakSet();
function movePointRows(model) {
  const g = model.item && model.item.geometry;
  if (!model.editable || !g || g.type !== 'Point' || !Array.isArray(g.coordinates)) return false;
  const pairs = [...root.querySelectorAll('.insp-pair')].filter((n) => pointPairs.has(n));
  if (pairs.length !== 1) return false;
  const active = document.activeElement;
  if (active && pairs[0].contains(active)) return false;
  pairs[0].zmSetPoint(g.coordinates);
  const at = model.item.updatedAt;
  for (const row of root.querySelectorAll('.insp-field.ro')) {
    if (!lastUpdatedNodes.has(row)) continue;
    const v = row.querySelector('.insp-value');
    if (v) v.textContent = at ? ui.fmtTime(at) : '—';
  }
  return true;
}

function locationRows(model) {
  const item = model.item;
  const g = item.geometry;
  const rows = [];
  try {
    if (item.type === 'circle') {
      rows.push(pointEditor(model, g.coordinates, t('Merkez', 'Center')));
      const r = Number(item.radiusKm) || 0;
      rows.push(readRow(t('Alan', 'Area'), fmtArea(Math.PI * r * r)));
    } else if (g.type === 'Point') {
      // grup basligi zaten "Konum": satir "Koordinat" (deneyim D-6, yinelenen baslik)
      rows.push(pointEditor(model, g.coordinates, t('Koordinat', 'Coordinates')));
    } else if (g.type === 'Polygon' || g.type === 'MultiPolygon') {
      const p = labelPoint(g);
      rows.push(readRow(t('Merkez', 'Center'), ui.fmtLatLng(p[1], p[0])));
      rows.push(readRow(t('Alan', 'Area'), fmtArea(turf.area(g) / 1e6)));
      // dugum sayisi yalniz duzenleyen icin anlamli (teknik alan)
      if (model.editable) rows.push(readRow(t('Düğüm sayısı', 'Vertex count'), countPositions(g.coordinates).toLocaleString(LOCALE)));
    } else {
      const p = labelPoint(g);
      rows.push(readRow(t('Orta nokta', 'Midpoint'), ui.fmtLatLng(p[1], p[0])));
      rows.push(readRow(t('Uzunluk', 'Length'), fmtKm(turf.length(turf.feature(g), { units: 'kilometers' }))));
    }
  } catch (e) {
    rows.push(ui.el('div.insp-muted', {}, t('Konum hesaplanamadı.', 'The position could not be calculated.')));
  }
  if (model.layer && model.layer.locked && model.editable) {
    rows.push(ui.el('div.insp-note', {}, t('Katman kilitli: öğe haritada sürüklenemez.', 'The layer is locked: the item cannot be dragged on the map.')));
  }
  return ui.el('div.insp-group', {}, subHead(t('Konum', 'Location')), ...rows);
}

// ---------------------------------------------------------------- gorsel

// Bu tarayici oturumunda "Görseli yükle" ile acilan adresler (yeniden cizimde tekrar sorulmasin)
const approvedImages = new Set();

// Gorsel kendiliginden yalniz guvenilen kaynakta yuklenir: Kriz Masasinin olusturdugu oge ya da izleyicinin
// kendi ogesi. Delegenin koydugu adres secince istek atmasin (A-9: izleyicinin IP'si ve acma ani sizmasin).
function imageTrusted(item) {
  if (!item) return false;
  if (isFullAdmin()) {
    const creator = store.raw.profiles.find((p) => p.id === item.createdBy);
    return !item.createdBy || item.createdBy === (store.raw.me && store.raw.me.id) || !!(creator && creator.role === 'admin');
  }
  return !!item.mine;
}

function imageNode(url) {
  const img = ui.el('img.insp-img', { alt: t('Öğe görseli', 'Item image'), loading: 'lazy', referrerpolicy: 'no-referrer' });
  img.src = url;
  const wrap = ui.el('a.insp-img-link', { href: url, target: '_blank', rel: 'noopener noreferrer', referrerpolicy: 'no-referrer', title: t('Görseli yeni sekmede aç', 'Open the image in a new tab') }, img);
  img.addEventListener('error', () => {
    wrap.replaceWith(ui.el('div.insp-muted', {}, t('Görsel yüklenemedi.', 'The image could not be loaded.')));
  });
  return wrap;
}

function imagePreview(url, item) {
  if (!/^https?:\/\//i.test(url || '')) return null;
  if (imageTrusted(item) || approvedImages.has(url)) return imageNode(url);
  let host = '';
  try { host = new URL(url).host; } catch { host = ''; }
  const box = ui.el('div.insp-img-gate');
  box.append(
    ui.el('div.insp-muted', {}, t('Görsel başka bir kaynaktan ({host}) yüklenecek. Yüklenince o sunucu bu isteği görür.', 'The image will load from another source ({host}). That server will see the request when it loads.', { host: host || '?' })),
    markLocal(btn(t('Görseli yükle', 'Load image'), () => { approvedImages.add(url); box.replaceWith(imageNode(url)); })));
  return box;
}

function imageEditor(item, fkey) {
  const id = item.id;
  const input = textControl(fkey, 'imageUrl', item.imageUrl, async (v) => {
    const val = v.trim();
    if (val && !/^https?:\/\//i.test(val)) { ui.toast(t('Görsel adresi http:// ya da https:// ile başlamalı', 'The image address must start with http:// or https://'), 'error'); return; }
    // bu sekmede elle yazilan adres izleyicinin kendi secimidir: onizleme sorulmadan yuklenir
    if (val) approvedImages.add(val);
    await sendItemRaw(id, { imageUrl: val });
  }, {
    placeholder: 'https://...', maxLength: 2000, type: 'url', ariaLabel: t('Görsel adresi', 'Image address'),
    read: () => { const cur = store.rawItem(id); return cur ? (cur.imageUrl || '') : undefined; },
  });
  return fieldRow(t('Görsel adresi', 'Image address'), input);
}

// ---------------------------------------------------------------- ikon

function iconPreviewNode(spec, status, size = 44) {
  const preview = ui.el('div.insp-icon-preview', { 'aria-hidden': 'true' });
  try {
    // iconHTML: icons.js'nin urettigi guvenilir HTML
    preview.innerHTML = icons.iconHTML(spec, { size, status, palette: paletteList() });
  } catch {
    preview.textContent = '?';
  }
  return preview;
}

// "Ad ve gorunum" kartinin tek satir ozeti: ikonun ya da ogenin turu ve tarafi (SPEC-v37 2.7; masada). SPEC-v38: renk etiketi
// adi yazmaz (arayuzde renk etiketi yok)
function lookSummary(item, fullAdmin = false) {
  const spec = (item.type === 'marker' ? item.icon : item.style) || {};
  const names = item.type === 'marker' ? iconNames(spec.key) : null;
  const f = fullAdmin && item.factionId ? factionById(item.factionId) : null;
  return [names ? t(names.tr, names.en) : TYPE_LABELS[item.type] || item.type, f ? factionName(f) : ''].filter(Boolean).join(' · ');
}

// ---------------------------------------------------------------- taraf (SPEC-v37 2.7, 2.8)

const NEUTRAL_COLOR = icons.NEUTRAL_PARTY_COLOR || '#64748b';
let advOpen = false; // "Gelismis: ozel renk" acik mi (yeniden cizimde korunur)

// Ikona baglanabilen taraflar (ordulu kartlar), secici ile ayni sira ve rozet harfleri
function panelParties() {
  return partyCards(store.raw, { lang: getLang() }).filter((c) => c.army && c.factionId)
    .map((c) => ({ factionId: c.factionId, name: pick(c, 'name'), color: c.color, mark: c.mark }));
}

// Isaret: secim applyFaction yolundan (komutanlik kurallari, renk taraftan). Vazgecilirse cipler eski tarafa doner
function markerPartyRow(item) {
  const id = item.id;
  const chips = icons.partyChips({
    parties: panelParties(), selected: item.factionId || '', ariaLabel: t('Taraf', 'Party'),
    onPick: async (fid) => {
      const r = await applyFaction(id, fid, { liveItem, sendItem }, { neutral: true });
      // v38 T5: vazgecilen (komutanlik penceresi) ya da reddedilen (guard: undefined) secim cipi geri dondurur, son
      // secilenlere yazilmaz
      if (r === false || r === undefined) { chips.set((liveItem(id) || {}).factionId || ''); return false; }
      return r;
    },
  });
  chips.el.dataset.field = 'item.party';
  return fieldRow(t('Taraf', 'Party'), chips.el, 'insp-party-row');
}

// Alan, cizgi, ok, menzil: tarafin rengi style.color'a kopyalanir, factionId yazilmaz (SPEC-v37 2.8). Secili cip: styleParty
// (taraf renk degistirince ayni kuralla izler, shared/party-paint.js partyRecolor). SPEC-v38: paletteId bosalir, desen ve ikinci renk temizlenir
// (partyColorSpec), opaklik/kalinlik korunur; secilen taraf son taraf olarak hatirlanir (yeni cizim o renkte dogar, draw.js)
function stylePartyRow(item, kind) {
  const id = item.id;
  const parties = panelParties();
  const chips = icons.partyChips({
    parties, selected: styleParty(item, store.raw.factions), ariaLabel: t('Taraf rengi', 'Party color'),
    onPick: (fid) => {
      const p = parties.find((x) => x.factionId === fid);
      const next = { ...icons.partyColorSpec(p ? p.color : NEUTRAL_COLOR) };
      rememberStyle(next, kind);
      rememberParty(p ? fid : '');
      sendItemStyle(id, next);
    },
  });
  chips.el.dataset.field = 'item.partyColor';
  return fieldRow(t('Taraf', 'Party'), chips.el, 'insp-party-row');
}

// Ulke ve il (v38 kisim 2): "Renk" satiri yerine Taraf cipleri. Cipe basinca ulke degisikliginin style rengi tarafin rengine
// boyanir (paletteId bos, duz desen; stylePartyRow ile ayni kural), ulke kaydina yeni alan ve factionId yazilmaz. "Tarafsiz" =
// boyasiz: varsayilan notr renk ve dolgu. Secili cip: shared/party.js landParty; boyasizda Tarafsiz, ozel renkte hicbiri.
function countryPartyRow(code) {
  const parties = panelParties();
  const N = NEUTRAL_OVERRIDE_STYLE;
  const selectedNow = () => landParty((store.rawCountry(code) || {}).style, store.raw.factions);
  const chips = icons.partyChips({
    parties, selected: selectedNow(), ariaLabel: t('Taraf rengi', 'Party color'),
    onPick: (fid) => {
      const p = parties.find((x) => x.factionId === fid);
      const partial = p
        ? { paletteId: '', color: p.color, color2: '', pattern: 'solid' }
        : { paletteId: '', color: N.color, color2: '', pattern: 'solid', border: N.border, fillOpacity: N.fillOpacity };
      rememberParty(p ? fid : '');
      return Promise.resolve(sendCountryStyle(code, partial)).then((ok) => {
        if (ok === false) { chips.set(selectedNow()); return false; }
        return ok;
      });
    },
  });
  chips.el.dataset.field = 'country.party';
  return fieldRow(t('Taraf', 'Party'), chips.el, 'insp-party-row');
}

// "Gelismis: ozel renk" katlanir satiri (SPEC-v37 2.7): renk dugmesi burada; ozel renk verilen ikon taraf rengini izlemez.
// summary: metin etiketinde "Gelismis: yazi rengi" (v38 kisim 2)
function advancedColorRow(button, summary = t('Gelişmiş: özel renk', 'Advanced: custom color')) {
  const det = ui.el('details.insp-adv');
  det.dataset.field = 'item.advColor';
  det.open = advOpen;
  det.addEventListener('toggle', () => { advOpen = det.open; });
  det.append(ui.el('summary.insp-adv-sum', {}, summary), ui.el('div.insp-adv-body', {}, button));
  return det;
}

// Gorunum satiri: ikon onizleme + Degistir. SPEC-v37 2.7-2.8: masada hemen altinda Taraf cipleri (sade isarette de), renk
// dugmesi kapali "Gelismis: ozel renk" satirinda. Doner: satir dizisi
function appearanceRow(model) {
  const item = model.item;
  const id = item.id;
  const ed = model.editable;
  const row = ui.el('div.insp-look');
  if (item.type === 'marker') {
    const spec = item.icon || {};
    const names = iconNames(spec.key);
    row.append(iconPreviewNode(spec, item.status));
    const meta = ui.el('div.insp-look-meta', {}, ui.el('div.insp-look-name', {}, t(names.tr, names.en)));
    if (!ed) {
      if (model.fullAdmin) meta.append(colorPreview(spec)); // delegede tarafin adi panelin basligindadir (headParty)
      row.append(meta);
      return [fieldRow(t('Görünüm', 'Appearance'), row)];
    }
    meta.append(ui.el('div.insp-look-btns', {},
      btn(t('Değiştir', 'Change'), async () => {
        const next = await icons.openIconPicker(liveItem(id)?.icon || spec, changePicker());
        if (next) sendItem(id, { icon: next });
      }, '', t('İkon seçiciyi aç', 'Open the icon picker'))));
    row.append(meta);
    return [
      fieldRow(t('Görünüm', 'Appearance'), row),
      model.fullAdmin ? markerPartyRow(item) : null,
      advancedColorRow(colorButton(() => liveItem(id)?.icon || spec, 'icon', (next) => sendIcon(id, next), { allowPattern: true, allowFg: true, title: t('Özel renk', 'Custom color') })),
    ].filter(Boolean);
  }
  const kind = item.type === 'label' ? 'label' : (item.type === 'line' || item.type === 'arrow') ? 'line' : 'area';
  const spec = item.style || {};
  if (!ed) return [readRow(kind === 'label' ? t('Yazı rengi', 'Text color') : t('Renk', 'Color'), colorPreview(spec, item))];
  const remember = (next) => { if (kind !== 'label') rememberStyle(next, kind); };
  const button = colorButton(() => liveItem(id)?.style || spec, kind, (next) => { remember(next); sendItemStyle(id, next); }, {
    allowPattern: kind !== 'label', allowFg: false,
    title: kind === 'label' ? t('Metin ve hale rengi', 'Text and halo color') : kind === 'line' ? t('Çizgi rengi', 'Line color') : t('Dolgu ve kontur rengi', 'Fill and outline color'),
  });
  // v38 kisim 2: metin etiketinde yazi rengi sorulmaz; kapali "Gelismis: yazi rengi" satirinda (varsayilan degismez: acik renk yazi + koyu hale)
  if (kind === 'label') return [advancedColorRow(button, t('Gelişmiş: yazı rengi', 'Advanced: text color'))];
  return [model.fullAdmin ? stylePartyRow(item, kind) : null, advancedColorRow(button)].filter(Boolean);
}

// ---------------------------------------------------------------- oge paneli

// Panel basligi dili (SPEC-v10 .zm-pane-head): ustte baslik (17/600), altinda tek satir baglam (.zm-pane-sub).
// Oge ve ulke panelinde baslik her zaman adidir, alt satir "Tur · Katman" (baglam menusu basligiyla ayni dil, BM-24;
// asama 2 duzeltme G2-7). Duzenlenebilir panelde baslik ad kutusuyla canli eslesir. title null yalniz eski cagrilar icin.
// v24: solda ogenin ikonu (mark), altta masada tarafin rozeti ve adi (party); zemin kimlik renginin acik tonu (--id).
// SPEC-v28 5.2: rename verilirse adin yaninda kalem dugmesi "Adi degistir" (ad kutusu kapali "Ad ve gorunum" kartinda olabilir)
function header(typeLabel, title, sub, context = '', { mark = null, party = null, id = '', rename = null } = {}) {
  const h2 = title === null ? null : ui.el('h2.insp-title', {}, title || t('Adsız', 'Untitled'));
  const pen = h2 && rename ? ui.el('button.icon-btn.insp-rename', {
    type: 'button', title: t('Adı değiştir', 'Rename'), 'aria-label': t('Adı değiştir', 'Rename'), onclick: () => rename(),
  }, svgIcon('edit')) : null;
  const text = title === null
    ? [ui.el('h2.insp-title.compact', {}, typeLabel), context ? ui.el('p.insp-type.zm-pane-sub', {}, context) : null]
    : [pen ? ui.el('div.insp-title-row', {}, h2, pen) : h2, ui.el('p.insp-type.zm-pane-sub', {}, context ? `${typeLabel} · ${context}` : typeLabel)];
  const head = ui.el(`div.insp-head${id ? '.has-id' : ''}`, {},
    mark ? ui.el('span.insp-head-ico', { 'aria-hidden': 'true' }, mark) : null,
    ui.el('div.insp-head-text', {},
      ...text,
      sub ? ui.el('div.insp-sub-title', {}, sub) : null),
    ui.el('button.icon-btn.insp-close', {
      type: 'button', title: t('Kapat (Esc)', 'Close (Esc)'), 'aria-label': t('Paneli kapat', 'Close the panel'), onclick: () => store.select(null),
    }, '×'),
    party);
  return id ? setIdColor(head, id) : head;
}

// Baslik ikonu ve kimlik rengi (v24). Isarette ikonun kendisi (birlik buyuklugu rozeti dahil), oteki turlerde tur
// simgesi ogenin renginde. Renk once tarafin (yalniz masada gelen factionId), yoksa ogenin kendi rengi; yeni veri yok.
function headMark(item) {
  if (item.type === 'marker') return iconPreviewNode(item.icon || {}, item.status, 44);
  const ico = svgIcon(item.type, 'insp-head-shape');
  ico.style.setProperty('--mkc', resolveColors(item.style || {}, paletteList()).color);
  return ico;
}

function headParty(item, fullAdmin) {
  if (!fullAdmin) {
    const side = item.type === 'marker' ? viewerSide(item, item.icon || {}) : null;
    if (!side || !side.name) return null;
    return { color: side.color, node: ui.el('div.insp-party', {}, partyBadge(side.name, side.color), ui.el('b', {}, side.own ? t('{name} (siz)', '{name} (you)', { name: side.name }) : side.name)) };
  }
  const f = item.factionId ? factionById(item.factionId) : null;
  if (!f) return null;
  const name = factionName(f);
  return { color: f.color, node: ui.el('div.insp-party', {}, partyBadge(name, f.color), ui.el('b', {}, name)) };
}

// Ulke ve il: bayrak simgesi; renk yalniz gorunen degisikligin kendi rengiyse (degisiklik yoksa notr baslik)
function countryMark(ov) {
  const own = ov && ov.style && (ov.style.paletteId || ov.style.color) ? resolveColors(ov.style, paletteList()).color : '';
  const painted = own && ov.style.color !== NEUTRAL_OVERRIDE_STYLE.color ? own : '';
  const ico = svgIcon('flag', 'insp-head-shape');
  ico.style.setProperty('--mkc', painted || 'var(--text-2)');
  return { mark: ico, id: painted };
}

function headOf(item, fullAdmin) {
  const party = headParty(item, fullAdmin);
  const own = resolveColors((item.type === 'marker' ? item.icon : item.style) || {}, paletteList()).color;
  return { mark: headMark(item), party: party ? party.node : null, id: party ? party.color : own };
}

function readOnlyBanner(model) {
  // SPEC-v17 4: tur onizlemesi baska birinin gozu degil; bant bunu soyler
  if (store.isPreviewing && store.isPreviewing()) return ui.el('div.insp-banner', {}, t('Kayıt önizlemesi: salt okunur', 'Save point preview: read-only'));
  if (store.isViewingAs()) {
    const p = store.view().viewer;
    const who = p ? pick(p, 'displayName') || p.username : t('Delege', 'Delegate');
    return ui.el('div.insp-banner', {}, t('{name} görünümü: salt okunur', '{name} view: read-only', { name: who }));
  }
  if (!model.editable) return ui.el('div.insp-banner.muted', {}, t('Salt okunur', 'Read-only'));
  // v49 D-9: delegenin koydugu ogeyi sunucu yalniz o girise acar (ops.js item:create). Sonradan acilip acilmadigi delegeye gitmez: cumle
  // her iki halde de dogrudur
  if (!store.isAdmin() && model.item && model.item.mine) {
    return ui.el('div.insp-banner.muted', { dataset: { part: 'who-sees' } }, t('Kriz Masası açana kadar bunu yalnız bu girişi kullananlar ve Kriz Masası görür.',
      'Until the Crisis Staff shares it, only people using this sign-in and the Crisis Staff see this.'));
  }
  return null;
}

// Diger ayarlar: stil ayrintilari (tipe gore)
function styleDetails(model) {
  const item = model.item;
  const id = item.id;
  const s = item.style || {};
  const send = (partial) => sendItemStyle(id, partial);
  const rows = [];
  if (!model.editable) return rows;
  if (item.type === 'marker') {
    const spec = item.icon || {};
    const shape = ICON_SHAPES.includes(spec.shape) ? spec.shape : 'circle';
    rows.push(fieldRow(t('Boyut', 'Size'), rangeControl('iconSize', { min: 16, max: 96, step: 2, value: spec.size || 36, fmt: (x) => `${x} px` }, (v) => sendIcon(id, { size: v }))));
    rows.push(fieldRow(t('Birlik büyüklüğü', 'Unit size'), selectControl('echelon', ECHELONS.map((e) => ({ value: e.key, label: label(e) })), spec.echelon || 'none', (v) => sendIcon(id, { echelon: v }))));
    // SPEC-v32 3.6: karargah kutusu yalniz gorunustur (icons.js HQ_HINT); anlami title'da tam, yaninda kisa ipucu. Ipucu ve "?"
    // etiketin (label) disinda: tiklamak kutuyu degistirmez. "?" tam aciklamayi altta acar (dokunmatikte de; duzeltme 2 K1)
    const hq = checkControl('headquarters', spec.headquarters, t('Karargâh', 'Headquarters'), (on) => sendIcon(id, { headquarters: on }));
    hq.title = icons.hqHint();
    const hqHelp = ui.helpHint('icon:headquarters', t('Karargâh', 'Headquarters'), icons.hqHint());
    markLocal(hqHelp.button);
    rows.push(ui.el('div.insp-check-row.insp-hq-row', {}, hq, ui.el('span.insp-hq-hint', { title: icons.hqHint() }, t('Yalnız görünüş', 'Visual only')), hqHelp.button), hqHelp.box);
    rows.push(fieldRow(t('Kap şekli', 'Container shape'), selectControl('iconShape', ICON_SHAPES.map((k) => ({ value: k, label: SHAPE_LABELS[k] || k })), shape, (v) => sendIcon(id, { shape: v }))));
    return rows;
  }
  if (item.type === 'label') {
    rows.push(fieldRow(t('Yazı boyutu', 'Font size'), rangeControl('fontSize', { min: 8, max: 72, step: 1, value: s.fontSize ?? 14, fmt: (x) => `${x} px` }, (v) => send({ fontSize: v }))));
    return rows;
  }
  const isArea = item.type === 'polygon' || item.type === 'circle';
  rows.push(fieldRow(t('Çizgi kalınlığı', 'Line weight'), rangeControl('weight', { min: 0, max: 20, step: 0.5, value: s.weight ?? (isArea ? 2 : 3), fmt: (x) => `${x} px` }, (v) => send({ weight: v }))));
  rows.push(fieldRow(t('Çizgi tipi', 'Line style'), selectControl('dashArray', DASH_OPTIONS, s.dashArray || '', (v) => send({ dashArray: v }))));
  if (isArea) rows.push(fieldRow(t('Dolgu opaklığı', 'Fill opacity'), rangeControl('fillOpacity', { min: 0, max: 1, step: 0.05, value: s.fillOpacity ?? 0.3, fmt: pct }, (v) => send({ fillOpacity: v }))));
  rows.push(fieldRow(t('Çizgi opaklığı', 'Line opacity'), rangeControl('opacity', { min: 0.1, max: 1, step: 0.05, value: s.opacity ?? 1, fmt: pct }, (v) => send({ opacity: v }))));
  if (item.type === 'line') rows.push(ui.el('div.insp-muted', {}, t('İkinci renk seçilirse çizginin ortasında ince bir şerit olarak görünür.', 'A second color appears as a thin stripe along the middle of the line.')));
  return rows;
}

// SPEC-v36 6.1: sade isaretin tek "+ Ekle" satiri: bos birlik ve ulkeye etki kartlari yerine iki kucuk dugme. Tiklanan kart bir
// sonraki cizimde acik gelir (yalniz Kriz Masasi; delegeye bos kart zaten cikmaz).
function addMoreRow(id, forces, economy) {
  if (!forces && !economy) return null;
  const add = (text, field, onClick, tip) => markLocal(ui.el('button.btn.small.insp-add-btn', { type: 'button', dataset: { field }, title: tip, onclick: onClick }, text));
  return ui.el('section.insp-sec.insp-add-sec', {}, ui.el('div.insp-add-row', { role: 'group', 'aria-label': t('Ekle', 'Add') },
    ui.el('span.insp-add-lab', {}, t('+ Ekle:', '+ Add:')),
    forces ? add(t('Birlik', 'Units'), 'item.addForces', () => { forcesAskedFor = id; render(true); }, t('Bu ikona birlik ekle', 'Add units to this icon')) : null,
    economy ? add(t('Ülkeye etkisi', 'Effect on a country'), 'item.addEconomy', () => { requestEconomyCard(id); render(true); },
      t('Bu ikonu bir ülkeye bağla: istikrar, kasa ve kart değerlerini etkilesin', 'Link this icon to a country: let it affect stability, treasury and sheet values')) : null));
}

// SPEC-v35 4.3: tesis bolumunun ulke yardimcilari (ikonun ulkesi, sahip secicisi). buildItem disinda tanimlanir: oge paneli ulke
// verisini dogrudan okumaz (test/v34-panel-yerinde); veri sonradan gelirse imzadaki countriesReady bolumu tazeler.
const ECONOMY_COUNTRIES = Object.freeze({ countryAt, forEachBaseFeature, isCountryRemoved, getCountryName });

// SPEC-v46 3: cizilen alani ulke yapmak "Diğer ayarlar"daki Tür listesinde kayboluyordu. Nufus ve ekonomi altindaki topraktan gelir
function makeCountryRow(item) {
  const name = pick(item, 'title');
  const plain = !name || ['Yeni alan', 'New area'].includes(item.title);
  return section('', ui.el('p.insp-muted', {}, t('Bu sınırlardan yeni bir ülke kurulabilir: nüfusu, ekonomisi ve parası altındaki topraktan gelir.', 'A new country can be set up from these borders: its people, economy and currency come from the land under it.')),
    ui.el('div.insp-row-btns', {}, markWrite(ui.el('button.btn.small.primary', { type: 'button', dataset: { field: 'area.country' }, onclick: async () => {
      const r = await sendItem(item.id, { kind: 'state', ...(plain ? newStateTitle('') : {}) });
      if (r) ui.toast(plain ? t('Yeni bir ülke kuruldu; adını paneldeki kalemden verin. Ctrl+Z geri alır.', 'A new country was set up; name it with the pencil in the panel. Ctrl+Z undoes it.') : t('{name} ülke olarak kuruldu. Ctrl+Z geri alır.', '{name} was set up as a country. Ctrl+Z undoes it.', { name }), 'ok');
    } }, t('Bu alanı ülke yap', 'Make this area a country')))));
}

function buildItem(model) {
  const item = model.item;
  const fkey = `item:${item.id}`;
  const id = item.id;
  const ed = model.editable;
  const adminEd = ed && model.fullAdmin;
  const v = store.view();
  const frag = ui.el('div.insp');
  const state = isStateItem(item);
  const typeLabel = state ? t('Ülke', 'Country') : TYPE_LABELS[item.type] || item.type;
  frag.append(header(typeLabel, pick(item, 'title') || (ed ? typeLabel : ''), '', layerName(model.layer), { ...headOf(item, model.fullAdmin), ...(state ? countryMark(item) : {}), rename: adminEd ? () => revealInInspector('name') : null }));
  const banner = readOnlyBanner(model);
  if (banner) frag.append(banner);
  if (adminEd) {
    const strip = itemPublishStrip(model);
    if (strip) frag.append(strip);
  }

  // 1. baslik + aciklama (tek kutu)
  const main = [];
  const titleText = item.type === 'label' ? t('Metin', 'Text') : t('Başlık', 'Title');
  if (ed) {
    const titleRow = singleField(fkey, 'title', titleText, item, (patch) => sendItemRaw(id, typedName(item, patch.title)), { maxLength: 200, readObj: readItem(id) });
    const headTitle = frag.querySelector('.insp-head .insp-title');
    const titleInput = titleRow.querySelector('input, textarea');
    if (headTitle && titleInput) titleInput.addEventListener('input', () => { headTitle.textContent = titleInput.value.trim() || typeLabel; });
    main.push(titleRow);
    main.push(singleField(fkey, 'description', t('Açıklama', 'Description'), item, (patch) => sendItemRaw(id, patch), {
      multiline: true, maxLength: 20000, placeholder: t('Not, kaynak, ayrıntı…', 'Notes, source, details…'), readObj: readItem(id),
    }));
  } else {
    const desc = pick(item, 'description');
    if (desc) main.push(ui.el('div.insp-desc', {}, linkNodes(desc)));
  }
  // 2. gorunum, 3. durum. v24: birligi olan ikonda once dort sayi, durum ve birlikler; ad ve gorunum karti sonra gelir.
  // SPEC-v28 5.1: masada bolum sirasi sabit (kimlik / sayilar ve birlik eylemleri / durum / komutanlik / birlikler / kimler
  // gorebilir / ad ve gorunum / savas durumu / diger ayarlar / alt eylemler); bolum gizlenir, yer degistirmez. Ad baslikteki
  // kalemle hemen degisir (5.2). Duzenleme izni olan delegenin paneli bugunku gibi (SPEC-v28 8.14): kart en ustte.
  if (!state || ed) main.push(...appearanceRow(model)); // okuyana ulkenin rengi yazilmaz (ulke panelinde de yok)
  const status = state ? null : statusChips(item, ed); // hasar durumu birliklerindir, ulkenin degil
  const statsBar = forceStatsBar(model);
  if (state) main.push(...stateRows(item));
  const look = !ed ? null : state && model.fullAdmin ? countryLookSection(main, pick(item, 'title') || '') : lookSection(main, lookSummary(item, model.fullAdmin), !statsBar);
  const lookFirst = ed && !model.fullAdmin && !statsBar;
  if (ed) {
    if (lookFirst) frag.append(look);
    if (statsBar) frag.append(statsBar);
    if (model.fullAdmin && item.type === 'polygon' && (item.kind || 'region') === 'region') frag.append(makeCountryRow(item));
    if (status) frag.append(ui.el('div.insp-status-sec', {}, status));
  } else {
    if (status) main.push(status);
    const prev = imagePreview(item.imageUrl, item);
    if (prev) main.push(prev);
    if (!state) frag.append(section('', ...main));
  }

  // SPEC-v35 4.1: devlet ogesinde (kind: 'state') ulke paneliyle ayni hukumet karti ozeti
  const soon = state && model.fullAdmin && effectiveVisibility(item, model.layer).mode !== 'public'
    ? t('Yayınlayınca kendiliğinden gelir: nüfusu, ekonomisi ve parasıyla, toprağının geldiği ülkeden.', 'It comes by itself once published: with its people, economy and currency, from the country its land comes from.') : '';
  const govSec = state ? govSection(id, { fieldRow, readRow, ownerName: ownerDisplayName, soon }) : null;
  if (govSec) frag.append(govSec);
  if (state && !ed && main.length) frag.append(section('', ...main));
  if (look && state && !lookFirst) frag.append(look); // ulke panelindeki sira: durum, ad ve gorunum, kimler gorebilir

  // birlikler (SPEC-v5 5): Kriz Masasi duzenler, delege yalniz acilmis listeyi okur
  const forceForm = {
    fieldRow, readRow, selectControl, numberControl, checkControl, section, sendItem, liveItem,
    noteChange: (field) => { lastChange = { field, at: Date.now() }; },
    focusNext: (field) => { pendingFocus = field ? { field, at: Date.now() } : null; },
  };
  // SPEC-v25 5.5, 5.13: komutanlik bolumu birliklerin ustunde
  const command = commandSection(id, forceForm);
  if (command) frag.append(command);
  // SPEC-v36 6.1: tesis olmayan sade isarette bos "Birlikler" ve "Ulkeye etkisi" kartlari tek "+ Ekle" satirinda toplanir
  // SPEC-v37 2.7: taraf Gorunum satirinda secilir; tarafi olan ama birligi olmayan ikon da sade isarettir
  const noForces = model.fullAdmin && item.type === 'marker' && !(Array.isArray(item.forces) && item.forces.length) && forcesAskedFor !== id;
  const forces = noForces ? null : forcesSection(model, forceForm);
  if (forces) frag.append(forces);
  // SPEC-v35 4.3: ekonomik tesis birliklerden sonra; sahip onerisi ikonun bulundugu ulkeden (countryAt)
  const economy = economySection(model, { ...forceForm, countries: ECONOMY_COUNTRIES });
  if (economy) frag.append(economy);
  const addRow = model.fullAdmin && item.type === 'marker' ? addMoreRow(id, !forces, !economy) : null;
  if (addRow) frag.append(addRow);

  // 4. kimler gorebilir
  if (model.fullAdmin) frag.append(visibilityBlock(item, model.layer, (vis) => sendItem(id, { visibility: vis })));
  if (look && !lookFirst && !state) frag.append(look);
  const warState = forcesStateSection(model, forceForm);
  if (warState) frag.append(warState);

  // 5. diger ayarlar
  const more = [];
  if (adminEd) {
    // kilitli katmana tasinamaz (sol paneldeki surukle-birak kurali); gorunurluk gonderilmez, sunucu 'inherit' yapar
    const opts = v.layers.map((l) => ({
      value: l.id, disabled: !!l.locked,
      label: l.locked ? t('{name} (kilitli)', '{name} (locked)', { name: layerName(l) }) : layerName(l),
    }));
    more.push(fieldRow(t('Katman', 'Layer'), selectControl('layerId', opts, item.layerId, (val) => moveItemToLayer(id, val))));
  } else {
    more.push(readRow(t('Katman', 'Layer'), layerName(model.layer) || '—'));
  }
  more.push(...styleDetails(model));
  if (item.type === 'polygon') {
    more.push(adminEd
      ? fieldRow(t('Tür', 'Kind'), selectControl('kind', KIND_OPTIONS, item.kind || 'region', (val) => sendItem(id, { kind: val })))
      : readRow(t('Tür', 'Kind'), (KIND_OPTIONS.find((k) => k.value === item.kind) || KIND_OPTIONS[0]).label));
  }
  if (item.type === 'arrow') {
    more.push(adminEd
      ? fieldRow(t('Ok başı', 'Arrowhead'), selectControl('arrowHead', ARROW_OPTIONS, item.arrowHead || 'end', (val) => sendItem(id, { arrowHead: val })))
      : readRow(t('Ok başı', 'Arrowhead'), (ARROW_OPTIONS.find((a) => a.value === item.arrowHead) || ARROW_OPTIONS[0]).label));
  }
  if (item.type === 'circle') {
    more.push(ed
      ? fieldRow(t('Yarıçap (km)', 'Radius (km)'), radiusControl(item.radiusKm, (val) => sendItem(id, { radiusKm: val })))
      : readRow(t('Yarıçap', 'Radius'), fmtKm(item.radiusKm)));
  }
  if (ed) {
    more.push(imageEditor(item, fkey));
    const prev = imagePreview(item.imageUrl, item);
    if (prev) more.push(prev);
  }
  more.push(locationRows(model));
  // cok dugumlu alan: dugum duzenleme gorunur alanla sinirli aracla (Kriz Masasi) ya da elle acilir
  if (ed && item.type === 'polygon' && needsVertexUnlock(item.id) && !(model.layer && model.layer.locked)) {
    more.push(ui.el('div.insp-note', {}, t('Bu alanda çok düğüm var; düğümler görünen alanla sınırlı düzenlenir.', 'This area has many vertices; vertices are edited only within the area in view.')));
    more.push(ui.el('div.insp-row-btns', {}, btn(t('Düğümleri düzenle', 'Edit vertices'), () => {
      if (model.fullAdmin) requestTool('editBorders');
      else { unlockVertexEdit(item.id); render(true); }
    })));
  }
  if (adminEd && item.type === 'polygon' && !state) {
    more.push(ui.el('div.insp-row-btns', {},
      btn(t('Böl', 'Split'), () => requestTool('split'), '', t('Bölgeyi bir çizgiyle ikiye böl (S)', 'Split the area in two with a line (S)')),
      btn(t('Birleştir', 'Merge'), () => requestTool('merge'), '', t('Başka bir bölge ya da ülkeyle birleştir (G)', 'Merge with another area or country (G)')),
      btn(t('Toprak aktar', 'Transfer territory'), () => requestTool('transfer'), '', t('Bu bölgeden bir parça çizip başka bir ülkeye ya da bölgeye ver (X)', 'Draw a piece of this area and give it to another country or area (X)'))));
  }
  if (model.fullAdmin) more.push(editorsBlock(item));
  const createdBy = model.fullAdmin ? (profileName(item.createdBy) || '—') : (item.mine ? t('Siz', 'You') : '');
  // delegede olusturan bilinmiyorsa bos satir gosterilmez (deneyim D-6)
  more.push(ui.el('div.insp-group', {},
    createdBy ? readRow(t('Oluşturan', 'Created by'), createdBy) : null,
    readRow(t('Oluşturma', 'Created'), item.createdAt ? ui.fmtTime(item.createdAt) : '—'),
    lastUpdatedRow(item)));
  const det = moreSection(more, { readOnly: !ed });
  if (det) frag.append(det);

  // 6. eylemler
  if (state && adminEd) {
    frag.append(stateActions(item, { hasPrimary: !!frag.querySelector('.insp-publish .btn.primary') }));
    return frag;
  }
  const actions = ui.el('div.insp-actions');
  actions.append(withIco(markLocal(btn(t('Haritada göster', 'Show on map'), () => focusItem(id))), 'target'));
  if (adminEd) actions.append(withIco(btn(t('Çoğalt', 'Duplicate'), () => duplicateItem(id), '', t('Çoğalt (Ctrl+D)', 'Duplicate (Ctrl+D)')), 'copy'));
  if (canDeleteItem(v.itemsById.get(id) || item)) actions.append(withIco(btn(t('Sil', 'Delete'), () => deleteItemInteractive(id), 'danger', t('Sil (Delete)', 'Delete (Delete key)')), 'trash'));
  frag.append(actions);
  return frag;
}

// ---------------------------------------------------------------- ulke paneli

// SPEC-v46 3.5: devletin alani ve topragindaki en buyuk sehir (ulke panelindeki Baskent ve Alan satirlarinin yeri)
function stateRows(item) {
  let area = '';
  try { area = fmtArea(turf.area(item.geometry) / 1e6); } catch { area = ''; }
  const city = biggestPlace(item.geometry);
  return [city ? readRow(t('En büyük şehir', 'Largest city'), city) : null, area ? readRow(t('Alan', 'Area'), area) : null].filter(Boolean);
}

// Ulke panelindekiyle ayni eylem satiri: Toprak aktar, Siniri duzenle, "⋯"
function stateActions(item, { hasPrimary }) {
  const actions = ui.el('div.insp-actions.one-row');
  actions.append(btn(t('Toprak aktar', 'Transfer territory'), () => requestTool('transfer'), hasPrimary ? '' : 'primary', t('Bu ülkeden bir parça çizip başka bir ülkeye ver (X)', 'Draw a piece of this country and give it to another country (X)')));
  actions.append(btn(t('Sınırı düzenle', 'Edit border'), () => requestTool('editBorders'), '', t('Görünen alandaki sınır düğümlerini düzenle (B)', 'Edit the border vertices in view (B)')));
  const moreBtn = markLocal(ui.el('button.btn.small.insp-more-btn', {
    type: 'button', 'aria-haspopup': 'menu', title: t('Diğer eylemler', 'More actions'), 'aria-label': t('Diğer eylemler', 'More actions'),
  }, '⋯'));
  moreBtn.addEventListener('click', () => {
    const on = store.connected;
    const why = provinceTransferBlocked();
    popupMenu(moreBtn, [
      offlineMenuItem({ label: t('Böl', 'Split'), hint: 'S', title: t('Ülkeyi bir çizgiyle ikiye böl', 'Split the country in two with a line'), onClick: () => requestTool('split') }, on),
      offlineMenuItem({ label: t('Birleştir', 'Merge'), hint: 'G', title: t('Başka bir ülke ya da bölgeyle birleştir', 'Merge with another country or area'), onClick: () => requestTool('merge') }, on),
      offlineMenuItem({ label: t('İl aktar…', 'Transfer provinces…'), disabled: !!why, title: why || t('Bu ülkenin illerini başka bir ülkeye ver', 'Give provinces of this country to another country'), onClick: () => openProvinceTransfer({ country: item.id }) }, on),
      { label: t('Haritada göster', 'Show on map'), onClick: () => focusItem(item.id) },
      { sep: true },
      offlineMenuItem({ label: t('Ülkeyi sil…', 'Delete the country…'), hint: 'Del', danger: true, title: t('Toprağı geldiği ülkeye dönebilir', 'Its land can go back to where it came from'), onClick: () => deleteItemInteractive(item.id) }, on),
    ], { align: 'right' });
  });
  actions.append(moreBtn);
  return actions;
}

// Seritteki bagli zincir satirlari (son kabul Y-1, O-3): birlikte yayinlanacaklar ve yayinla haritadan kalkacak
// ulkeler. Zincir gecislidir (countries.js pendingOf).
function linkedLines(extra) {
  const out = [];
  const pub = extra.filter((r) => !r.hide).map((r) => r.name);
  const hide = extra.filter((r) => r.hide).map((r) => r.name);
  if (pub.length) out.push(ui.el('div.insp-publish-sub', {}, t('Birlikte yayınlanacak: {names}', 'Published together with: {names}', { names: pub.join(', ') })));
  if (hide.length) {
    out.push(ui.el('div.insp-publish-sub.insp-publish-hide', {},
      t('{names} yayınlanınca delegelerin haritasından da kalkacak.', '{names} will also be removed for the delegates once this is published.', { names: hide.join(', ') })));
  }
  return out;
}

// Yayin onayi (D-7): "Bu degisiklik ve bagli N degisiklik ..." (Ingilizcede tekil/cogul); kalkacak ulkeler eklenir
// Taslakta ulke durumu devri de varsa (SPEC-v41 4.3) onay bunu soyler: rakamlar ancak simdi degisir
export function publishQuestion(extra, isArea, code = '', name = '') {
  const n = extra.length;
  let q;
  if (!n) {
    q = isArea
      ? t('{name} bütün delegelere ve gözlemcilere gösterilsin mi?', 'Show {name} to all delegates and observers?', { name: name || t('Bu bölge', 'this area') })
      : t('Bu değişiklik bütün delegelere ve gözlemcilere gösterilsin mi?', 'Show this change to all delegates and observers?');
  } else {
    q = isArea
      ? t('{name} ve bağlı {n} değişiklik bütün delegelere ve gözlemcilere gösterilsin mi?', 'Show {name} and {en} to all delegates and observers?', { name: name || t('Bu bölge', 'this area'), n, en: linkedChangesEn(n) })
      : t('Bu değişiklik ve bağlı {n} değişiklik bütün delegelere ve gözlemcilere gösterilsin mi?', 'Show this change and {en} to all delegates and observers?', { n, en: linkedChangesEn(n) });
  }
  const hide = extra.filter((r) => r.hide).map((r) => r.name);
  if (hide.length) q += ' ' + t('{names} haritadan kalkacak.', '{names} will be removed from the map.', { names: hide.join(', ') });
  const shares = [code, ...extra.map((r) => r.id)].some((id) => { const ov = store.raw.countries && store.raw.countries[id]; return !!(ov && ov.pending && Array.isArray(ov.pending.govShare) && ov.pending.govShare.length); });
  if (shares) q += ' ' + t('Nüfus, kasa ve borç da şimdi paylaşılır.', 'Population, treasury and debt are shared now too.');
  return q;
}

// Yayin seridi (SPEC-v4 6 ve 7): gorunurluk AYARI herkese acik degilse ya da bag kumesinde taslak varsa gorunur;
// bagli ya da var olan delege sayisina bakmaz. Taslakta "Herkese yayinla" ve "Taslagi at".
function stripHead(vis, draft, isArea) {
  if (draft) return t('Taslak: yalnız Kriz Masası görüyor.', 'Draft: only the Crisis Staff can see it.');
  if (visibilityReachesOutside(vis)) {
    return isArea
      ? t('Bu bölge şu an yalnız seçili taraflara görünür.', 'This area is currently visible only to the selected parties.')
      : t('Bu değişiklik şu an yalnız seçili taraflara görünür.', 'This change is currently visible only to the selected parties.');
  }
  return isArea
    ? t('Bu bölge şu an yalnız Kriz Masasında görünür.', 'This area is currently visible only to the Crisis Staff.')
    : t('Haritadaki bu değişiklik şu an yalnız Kriz Masasında görünür.', 'This change on the map is currently visible only to the Crisis Staff.');
}

async function confirmDiscard(ref) {
  const kept = draftKeptItems(ref);
  let q = t('Taslak atılsın mı? Yalnız Kriz Masasının gördüğü taslak değişiklikler (sınır, haritadan kaldırma) geri alınır; delegelerin gördüğü hâl değişmez.',
    'Discard the draft? The draft changes only the Crisis Staff can see (borders, removal from the map) are undone; what the delegates see does not change.');
  if (kept.length) q += ' ' + t('Bağlı bölgeler olduğu gibi kalır: {names}.', 'Linked areas stay as they are: {names}.', { names: kept.join(', ') });
  const ok = await ui.confirmBox(q, { okLabel: t('Taslağı at', 'Discard draft'), danger: true });
  if (!ok) return;
  const n = await discardDrafts(ref);
  if (n > 0) ui.toast(n === 1 ? t('Taslak atıldı', 'The draft was discarded') : t('{n} taslak atıldı', '{n} drafts were discarded', { n }), 'ok');
}

function publishStripBox(ref, vis, extra, isArea, onPublish, extraBtns = []) {
  const draft = chainHasDraft(ref);
  const wrap = ui.el(`div.insp-publish${draft ? '.is-draft' : ''}`, { role: 'status' },
    ui.el('div.insp-publish-text', {}, ui.el('strong', {}, stripHead(vis, draft, isArea))));
  if (draft) {
    wrap.append(ui.el('div.insp-publish-sub', {}, t('Delegeler yayına kadar önceki hâli görür.', 'Delegates see the previous state until it is published.')));
  }
  wrap.append(...linkedLines(extra));
  wrap.append(ui.el('div.insp-row-btns', {},
    btn(t('Herkese yayınla', 'Publish to everyone'), onPublish, 'primary'),
    draft ? btn(t('Taslağı at', 'Discard draft'), () => confirmDiscard(ref), '', t('Taslak değişiklikleri geri al', 'Undo the draft changes')) : null,
    ...extraBtns));
  return wrap;
}

// 1. gecis A-2: il paneli ayni notu ili adlandirarak verir (panelin geri kalani gibi)
export function firstChangeNote(code) {
  return isProvinceCode(code)
    ? t('Bu ilde yapacağınız ilk değişiklik yalnız Kriz Masasında görünür olarak başlar; sonra buradan yayınlarsınız.',
      'The first change you make to this province starts as visible to the Crisis Staff only; you publish it from here afterwards.')
    : t('Bu ülkede yapacağınız ilk değişiklik (ad, renk, sınır) haritada yalnız Kriz Masasında görünür olarak başlar; sonra buradan yayınlarsınız.',
      'The first change you make to this country (name, color, border) starts on the map as visible to the Crisis Staff only; you publish it from here afterwards.');
}

function publishStrip(code, ov, layer) {
  if (!ov) {
    return ui.el('div.insp-publish.pending', { role: 'note' },
      ui.el('div.insp-publish-text', {}, firstChangeNote(code)));
  }
  const ref = { kind: 'country', id: code };
  const vis = effectiveVisibility(ov, layer);
  if (vis.mode === 'public' && !chainHasDraft(ref)) return null;
  return publishStripBox(ref, vis, pendingRelated(code), false, async () => {
    const ok = await ui.confirmBox(publishQuestion(pendingRelated(code), false, code), { okLabel: t('Yayınla', 'Publish') });
    if (ok) await publishCountry(code);
  }, [btn(t('Kimler görebilir?', 'Who can see this?'), () => {
    const sel = root.querySelector('#insp-vis-mode');
    if (!sel) return;
    sel.scrollIntoView({ block: 'center', behavior: 'smooth' });
    sel.focus({ preventScroll: true });
  })]);
}

// Oge yayinla seridi (D Y-3): Toprak aktar / Bol ile olusan bolge (yeni devlet) bagli ulke degisiklikleriyle
// birlikte buradan yayinlanir. Siradan ogede (bag ve taslak yoksa) yalniz "Kimler gorebilir?" yeter.
function itemPublishStrip(model) {
  const item = model.item;
  const ref = { kind: 'item', id: item.id };
  const vis = effectiveVisibility(item, model.layer);
  const draft = chainHasDraft(ref);
  if (vis.mode === 'public' && !draft) return null;
  const extra = pendingRelatedItem(item.id);
  if (!extra.length && item.kind !== 'state' && !draft) return null;
  return publishStripBox(ref, vis, extra, true, async () => {
    const ok = await ui.confirmBox(publishQuestion(pendingRelatedItem(item.id), true, '', pick(item, 'title')), { okLabel: t('Yayınla', 'Publish') });
    if (ok) await publishItem(item.id);
  });
}

function buildCountry(model) {
  const code = model.id;
  const ov = model.ov;
  const fkey = `country:${code}`;
  const v = store.view();
  const original = getOriginalName(code);
  const shown = getCountryName(code);
  const frag = ui.el('div.insp');
  // v19: il ayni paneli kullanir (ad, aciklama, renk, gorunurluk, gizleme); siniri ve baskenti yoktur
  const prov = provinceInfo(code);
  const kindLabel = prov ? (prov.typeName || t('İl', 'Province')) : t('Ülke', 'Country');
  // v29: ilin bugunku sahibi (aktarilmis ilde yeni ulke ya da devlet)
  const parentName = prov ? ownerDisplayName(prov.country) : '';
  // duzenlenebilir panelde ad "Ad" kutusunda: baslikta tekrar edilmez (T20); ISO kodu Diger ayarlar'da (T7)
  const curLayer = ov && ov.layerId ? v.layersById.get(ov.layerId) || null : null;
  const ctxLabel = [parentName, model.editable && curLayer ? layerName(curLayer) : ''].filter(Boolean).join(' · ');
  if (model.editable) {
    // ad degismemisse "Ad" kutusu bostur (yer tutucu asil ad): baslik ulkeyi adiyla soyler, alt satir "Ulke · Katman"
    frag.append(header(kindLabel, shown,
      shown !== original ? t('Asıl adı: {name}', 'Original name: {name}', { name: original }) : '', ctxLabel, countryMark(ov)));
  } else {
    frag.append(header(kindLabel, shown, shown !== original ? t('Asıl adı: {name}', 'Original name: {name}', { name: original }) : '', ctxLabel, countryMark(ov)));
  }
  const banner = store.isViewingAs() ? readOnlyBanner(model) : null;
  if (banner) frag.append(banner);
  const held = prov ? provinceHeldBox(code, { give: model.editable && !provinceTransferBlocked() ? openProvinceTransfer : null }) : null; // SPEC-v46 2
  if (held) frag.append(held);

  const geom = effectiveCountryGeometry(code);
  let area = '';
  try { if (geom) area = fmtArea(turf.area(geom) / 1e6); } catch { area = ''; }

  if (!model.editable) {
    // delege / gozlemci / view-as: yalniz bilgi
    const rows = [];
    const desc = pick(ov, 'description');
    if (desc) rows.push(ui.el('div.insp-desc', {}, linkNodes(desc)));
    if (!prov) rows.push(...capitalRow(code, false));
    if (area) rows.push(readRow(t('Alan', 'Area'), area));
    // SPEC-v35 4.1, SPEC-v36 6.3: kart bu izleyiciye aciksa salt okunur ozet en ustte; degilse bolum yok (il kodunda da yok)
    const gov = govSection(code, { fieldRow, readRow, ownerName: ownerDisplayName });
    if (gov) frag.append(gov);
    if (rows.length) frag.append(section('', ...rows));
    frag.append(ui.el('div.insp-actions', {}, markLocal(btn(t('Haritada göster', 'Show on map'), () => focusCountry(code))),
      prov ? markLocal(btn(t('Ülkeyi seç', 'Select the country'), () => selectProvinceCountry(code), '', parentName)) : null));
    return frag;
  }

  const strip = publishStrip(code, ov, model.layer);
  if (strip) frag.append(strip); // yayinlanmis degisiklikte serit yok (append(null) "null" yazardi)

  // 1. ad + aciklama (tek kutu), renk
  const main = [];
  main.push(singleField(fkey, 'name', t('Ad', 'Name'), ov, (patch) => countryUpdateOp(code, { name: String(patch.name).trim(), nameEn: '' }), {
    maxLength: 120, placeholder: original, readObj: readCountry(code),
  }));
  main.push(singleField(fkey, 'description', t('Açıklama', 'Description'), ov, (patch) => countryUpdateOp(code, patch), {
    multiline: true, maxLength: 20000, placeholder: t('Not, kaynak, ayrıntı…', 'Notes, source, details…'), readObj: readCountry(code),
  }));
  const styleNow = () => (store.rawCountry(code) && store.rawCountry(code).style) || NEUTRAL_OVERRIDE_STYLE;
  // v38 kisim 2: renk sorulmaz; Taraf cipleri (ordulu taraflar + Tarafsiz), ozel renk kapali "Gelismis: ozel renk" satirinda
  const advCountry = advancedColorRow(colorButton(styleNow, 'area', (next) => sendCountryStyle(code, next), { allowPattern: true, allowFg: false, title: prov ? t('İl rengi', 'Province color') : t('Ülke rengi', 'Country color') }));
  advCountry.dataset.field = 'country.advColor';
  main.push(countryPartyRow(code), advCountry);
  if (!prov) main.push(...capitalRow(code, true));
  if (!prov) main.push(...admin1Rows(code));
  // SPEC-v36 6.3: hukumet karti ozeti en ustte (ya da "Hukumet karti olustur"; il panelinde yok); ad, aciklama, renk, baskent ve il
  // sinirlari kapali "Ad ve gorunum" kartinda. Kart bolumu olmayan panelde (il) ana bolum eskisi gibi acik.
  const gov = govSection(code, { fieldRow, readRow, ownerName: ownerDisplayName });
  if (gov) frag.append(gov);
  frag.append(gov ? countryLookSection(main, shown) : section('', ...main));

  // 2. kimler gorebilir (degisiklik yoksa ilk degisiklik "yalniz Kriz Masasi" ile baslar)
  const layerId = ov ? ov.layerId || '' : defaultCountryLayerId();
  const layer = layerId ? v.layersById.get(layerId) || null : null;
  frag.append(visibilityBlock(
    ov || { visibility: { ...NEW_OVERRIDE_VISIBILITY } }, layer,
    (vis) => sendCountry(code, { visibility: vis }), { forCountry: true, noLayer: !layer, audience: gov ? govAudience(code, store.rawGov(code)) : '' }));

  // 3. diger ayarlar
  const st = ov && ov.style ? ov.style : NEUTRAL_OVERRIDE_STYLE;
  const more = [];
  more.push(fieldRow(t('Sınır kalınlığı', 'Border weight'), rangeControl('weight', { min: 0, max: 10, step: 0.5, value: st.weight ?? 0.8, fmt: (x) => `${x} px` }, (val) => sendCountryStyle(code, { weight: val }))));
  more.push(fieldRow(t('Dolgu opaklığı', 'Fill opacity'), rangeControl('fillOpacity', { min: 0, max: 1, step: 0.05, value: st.fillOpacity ?? 0, fmt: pct }, (val) => sendCountryStyle(code, { fillOpacity: val }))));
  more.push(fieldRow(t('Sınır çizgisi', 'Border line'), selectControl('dashArray', DASH_OPTIONS, st.dashArray || '', (val) => sendCountryStyle(code, { dashArray: val }))));
  // "Katman yok": degisiklik sol paneldeki "Ulkeler" bolumunde kalir. Katman degisince gorunurluk gonderilmez:
  // sunucu 'inherit' yapar, degisiklik yeni katmanin gorunurlugunu kullanir (SPEC-v3 7).
  const layerOpts = [{ value: '', label: t('Katman yok', 'No layer') },
    ...v.layers.map((l) => ({ value: l.id, label: layerName(l) }))];
  more.push(fieldRow(t('Katman', 'Layer'), selectControl('layerId', layerOpts, layerId, (val) => {
    const target = val ? v.layersById.get(val) : null;
    const msg = target
      ? t('Değişiklik \'{name}\' katmanına taşındı; artık bu katmanın görünürlüğünü kullanıyor.', 'The change was moved to the layer \'{name}\'; it now uses this layer\'s visibility.', { name: layerName(target) })
      : null;
    updateCountry(code, { layerId: val }, msg).then((ok) => {
      if (!ok || target) return;
      // Katman yok (D Y-D): gorunurluk 'Katman gibi' ise artik yalniz Kriz Masasi gorur; bunu da soyle
      const now = store.rawCountry(code);
      const nowVis = now ? effectiveVisibility(now, null) : null;
      ui.toast(nowVis && nowVis.mode === 'admin'
        ? t('Değişiklik katmandan çıkarıldı; görünürlük "{mode}" oldu, delegeler artık görmüyor. Sol paneldeki Ülkeler bölümünde listelenir.',
          'The change was taken out of its layer; visibility is now "{mode}", delegates no longer see it. It is listed in the Countries section of the left panel.', { mode: MODE_SHORT.admin })
        : t('Değişiklik katmandan çıkarıldı; sol paneldeki Ülkeler bölümünde listelenir.', 'The change was taken out of its layer; it is listed in the Countries section of the left panel.'),
      'ok', 6000);
    });
  })));
  more.push(checkControl('hidden', ov && ov.hidden, prov ? t('Haritada gizle', 'Hide on the map') : t('Haritadan kaldır (ilhak / birleşme)', 'Remove from the map (annexation / merger)'), (on) => sendCountry(code, { hidden: on })));
  more.push(ui.el('div.insp-group', {},
    readRow(prov ? t('Kod', 'Code') : t('ISO kodu', 'ISO code'), code),
    prov ? null : readRow(t('Sınır', 'Border'), hasCountryDraft(code) && geom !== ((ov && ov.geometry) || (getCountryFeature(code) || {}).geometry) ? t('Taslakta düzenlendi', 'Edited in the draft') : ov && ov.geometry ? t('Düzenlenmiş', 'Edited') : t('Orijinal', 'Original')),
    area ? readRow(t('Alan', 'Area'), area) : null,
    ov && ov.updatedAt ? readRow(t('Son güncelleme', 'Last updated'), ui.fmtTime(ov.updatedAt)) : null));
  if (!ov) {
    more.push(ui.el('div.insp-muted', {}, prov ? t(
      'Görünürlük bu ildeki değişiklikler (ad, renk, gizleme) için geçerlidir. Değişikliği görmeyen delege ili orijinal hâliyle görür; ülkenin il sınırları ona açık değilse ili hiç görmez.',
      'Visibility applies to the changes made to this province (name, color, hiding). A delegate who cannot see the change sees the original province; if the country\'s province borders are not open to them, they do not see the province at all.') : t(
      'Görünürlük bu ülkedeki değişiklikler (ad, renk, sınır) için geçerlidir. Değişikliği görmeyen delege ülkeyi orijinal hâliyle görür.',
      'Visibility applies to the changes made to this country (name, color, border). A delegate who cannot see the change sees the original country.')));
  }
  const det = moreSection(more);
  if (det) frag.append(det);

  // il: sinir eylemleri yok; "Ulkeyi sec", "Haritada goster", sifirla
  if (prov) {
    frag.append(provinceActions(code, ov, shown, parentName));
    return frag;
  }

  // 4. eylemler (T7): tek satir. Birincil Toprak aktar (ilhakin asil yolu), ikincil Siniri duzenle, gerisi "⋯" menude
  const actions = ui.el('div.insp-actions.one-row');
  // yayinla seridi (kendi kirmizi birincil dugmesiyle) gorunurken Toprak aktar ikincil olur: panelde tek birincil
  const stripHasPrimary = !!strip && !!ov;
  actions.append(btn(t('Toprak aktar', 'Transfer territory'), () => requestTool('transfer'), stripHasPrimary ? '' : 'primary', t('Bu ülkeden bir parça çizip başka bir ülkeye ver (X)', 'Draw a piece of this country and give it to another country (X)')));
  actions.append(btn(t('Sınırı düzenle', 'Edit border'), () => requestTool('editBorders'), '', t('Görünen alandaki sınır düğümlerini düzenle (B)', 'Edit the border vertices in view (B)')));
  const moreBtn = ui.el('button.btn.small.insp-more-btn', {
    type: 'button', 'aria-haspopup': 'menu', title: t('Diğer eylemler', 'More actions'), 'aria-label': t('Diğer eylemler', 'More actions'),
  }, '⋯');
  // menude "Haritada goster" yazmaz: dugme baglanti yokken acik kalir, yazan satirlar pasif (ogle turu)
  markLocal(moreBtn);
  moreBtn.addEventListener('click', () => {
    const on = store.connected;
    popupMenu(moreBtn, [
      offlineMenuItem({ label: t('Böl', 'Split'), hint: 'S', title: t('Ülkeyi bir çizgiyle ikiye böl', 'Split the country in two with a line'), onClick: () => requestTool('split') }, on),
      offlineMenuItem({ label: t('Birleştir', 'Merge'), hint: 'G', title: t('Başka bir ülke ya da bölgeyle birleştir', 'Merge with another country or area'), onClick: () => requestTool('merge') }, on),
      // v29 (SPEC-v29 4.2): bu ulkenin illerinden birini ya da birkacini baska bir ulkeye ver
      offlineMenuItem(provinceTransferBlocked()
        ? { label: t('İl aktar…', 'Transfer provinces…'), disabled: true, title: provinceTransferBlocked(), onClick: () => {} }
        : { label: t('İl aktar…', 'Transfer provinces…'), title: t('Bu ülkenin illerini başka bir ülkeye ver', 'Give provinces of this country to another country'), onClick: () => openProvinceTransfer({ country: code }) }, on),
      { label: t('Haritada göster', 'Show on map'), onClick: () => focusCountry(code) },
      ov ? { sep: true } : null,
      ov ? offlineMenuItem({
        label: t('Değişiklikleri sıfırla', 'Reset changes'), danger: true,
        onClick: async () => {
          const ok = await ui.confirmBox(
            t('{name} için yapılan tüm değişiklikler (ad, renk, sınır, gizleme) silinsin mi?', 'Delete all changes made to {name} (name, color, border, hiding)?', { name: shown }),
            { okLabel: t('Sıfırla', 'Reset'), danger: true });
          if (ok) await ui.guard(ctx.op('country:reset', { code }), t('Değişiklikler sıfırlandı', 'Changes were reset'));
        },
      }, on) : null,
    ], { align: 'right' });
  });
  actions.append(moreBtn);
  frag.append(actions);
  return frag;
}

// v19: ulke panelindeki "Il sinirlari" secimi (yalniz Kriz Masasi, ulkenin en az iki ili varsa). Dizin henuz
// yuklenmediyse satir yoktur; yuklenince panel yeniden cizilir ('admin1Loaded').
const ADMIN1_OPTIONS = () => [
  { value: '', label: t('Kapalı', 'Off') },
  { value: 'admin', label: t('Yalnız Kriz Masası', 'Crisis Staff only') },
  { value: 'public', label: t('Herkes', 'Everyone') },
];
function admin1Rows(code) {
  const n = admin1Count(code);
  if (!n || n < 2) return [];
  const mode = admin1Mode(code);
  return [
    fieldRow(t('İl sınırları', 'Province borders'), selectControl('admin1', ADMIN1_OPTIONS(), mode, (val) => { setAdmin1Mode(code, val); })),
    ui.el('div.insp-muted', {}, mode
      ? t('{n} il açık: iller ülke gibi tıklanır, boyanır ve adlandırılır. Boyanan il, sınırlar kapansa da haritada kalır.',
        '{n} provinces are open: they are clicked, painted and named like countries. A painted province stays on the map even when the borders are closed.', { n })
      : t('{n} il var. Açınca iller ülke gibi seçilip boyanabilir.', 'It has {n} provinces. When opened, they can be selected and painted like countries.', { n })),
  ];
}

function provinceActions(code, ov, shown, parentName) {
  // v29 duzeltme 2 (K1): ilde dort dugmeye kadar (secim, goster, ver, sifirla); tek satira zorlanmaz, dar panelde sarar
  const actions = ui.el('div.insp-actions.insp-pt-actions');
  actions.append(markLocal(btn(t('Ülkeyi seç', 'Select the country'), () => selectProvinceCountry(code), '', parentName)));
  actions.append(markLocal(btn(t('Haritada göster', 'Show on map'), () => focusCountry(code))));
  // v29 (SPEC-v29 4.2): ili baska ulkeye ver; eski tabanda sonuk, nedeni ipucunda ve altta yazili
  const why = provinceTransferBlocked();
  const give = markWrite(btn(t('Başka ülkeye ver…', 'Give to another country…'), () => openProvinceTransfer({ province: code }), '',
    why || t('Bu ili başka bir ülkeye ya da yeni bir ülkeye ver', 'Give this province to another country or to a new one')));
  give.classList.add('insp-pt-give');
  if (why) give.disabled = true;
  actions.append(give);
  if (ov) {
    actions.append(btn(t('Değişiklikleri sıfırla', 'Reset changes'), async () => {
      // v29: aktarilmis ilin sahipligi sifirlamada kalir (sunucu country:reset); ili geri vermek il aktarmadir
      const ok = await ui.confirmBox(ov.owner
        ? t('{name} için yapılan değişiklikler (ad, renk, gizleme) silinsin mi? İlin bugünkü ülkesi değişmez.', 'Delete the changes made to {name} (name, color, hiding)? The province stays with its current country.', { name: shown })
        : t('{name} için yapılan tüm değişiklikler (ad, renk, gizleme) silinsin mi?', 'Delete all changes made to {name} (name, color, hiding)?', { name: shown }),
      { okLabel: t('Sıfırla', 'Reset'), danger: true });
      if (ok) await ui.guard(ctx.op('country:reset', { code }), t('Değişiklikler sıfırlandı', 'Changes were reset'));
    }, 'danger'));
  }
  if (!why) return actions;
  return ui.el('div.insp-pt-wrap', {}, actions, ui.el('p.insp-muted.insp-pt-why', {}, why));
}

// ---------------------------------------------------------------- cizim / goster-gizle

function setOpen(open) {
  if (!panel) return;
  const was = !panel.hidden;
  panel.hidden = !open;
  // coklu secimde panelin icerigi #multisel'dir: ad ona gore (v16 duzeltme R3-9)
  if (open) panel.setAttribute('aria-label', store.hasMulti() ? t('Seçim paneli', 'Selection panel') : t('Özellikler paneli', 'Properties panel'));
  if (was !== open && ctx.map) setTimeout(() => ctx.map.invalidateSize({ pan: false }), 0);
}

// Acik secim kutusu yeniden cizimle kapanmasin: odak ayrilana kadar beklenir
function inDeferZone(node) {
  if (!node || !root.contains(node)) return false;
  if (node.tagName === 'SELECT') return true;
  if (node.tagName === 'INPUT' && node.type === 'color') return true;
  return !!(node.closest && node.closest('[data-insp-defer]'));
}

// Odaktaki liste kutusunun degeri az once secildi: liste kapali, yeniden cizim beklemez (D Y-1)
function justChanged(node) {
  if (!lastChange || !node || node.tagName !== 'SELECT') return false;
  if (Date.now() - lastChange.at > CHANGE_GRACE_MS) { lastChange = null; return false; }
  return node.dataset.field === lastChange.field;
}

function countrySelected() {
  return !!(store.selection && store.selection.kind === 'country');
}

function render(force = false) {
  const sel = store.selection;
  if (!sel) {
    flushAll();
    deferred = false;
    if (current.key) ui.clear(root);
    current = { key: '', sig: '' };
    // SPEC-v16 2.3: coklu secimde sag panel acik kalir (icini #multisel doldurur)
    setOpen(store.hasMulti());
    return;
  }
  const model = sel.kind === 'item' ? itemModel(sel.id) : sel.kind === 'country' ? countryModel(sel.id) : null;
  if (!model) {
    flushAll();
    deferred = false;
    ui.clear(root);
    current = { key: '', sig: '' };
    setOpen(false);
    return;
  }
  const key = `${sel.kind}:${sel.id}`;
  const cs = contextSig();
  const sig = signature(model, false, cs);
  if (!force && key === current.key && sig === current.sig) return;
  const still = model.kind === 'item' ? signature(model, true, cs) : '';
  if (!force && key === current.key && still && still === current.still && movePointRows(model)) {
    current = { key, sig, still };
    return;
  }

  const active = document.activeElement;
  if (!force && key === current.key && inDeferZone(active) && !justChanged(active)) {
    deferred = true;
    return;
  }
  deferred = false;

  // ayni varlikta odaktaki alan korunur: kullanicinin yazdigi deger ezilmez
  let focus = null;
  if (key === current.key && active && root.contains(active) && active.dataset && active.dataset.field) {
    focus = { field: active.dataset.field, value: active.value, start: active.selectionStart, end: active.selectionEnd };
  }
  // Duzeltme U-5: data-field tasimayan odak (dugme) ayni turden ogelerin sirasiyla geri gelir; silinen ogenin yerine
  // focusNext'in soyledigi alan. Klavye kullanicisi sayfanin basina dusmez
  const focusables = (tag) => [...root.querySelectorAll(tag)].filter((n) => n.matches(FOCUSABLE) && !n.disabled);
  // Yalniz dugme ve liste: telefonda metin kutusuna kendiliginden odak klavyeyi acardi
  const fallback = key === current.key && active && root.contains(active) && (active.tagName === 'BUTTON' || active.tagName === 'SELECT')
    ? { tag: active.tagName, at: focusables(active.tagName).indexOf(active) } : null;
  const hint = pendingFocus && Date.now() - pendingFocus.at < CHANGE_GRACE_MS ? pendingFocus.field : null;
  pendingFocus = null;
  const scroll = panel.scrollTop;
  const rootScroll = root.scrollTop;
  if (key !== current.key) flushAll();

  let node;
  try {
    node = model.kind === 'item' ? buildItem(model) : buildCountry(model);
  } catch (e) {
    console.error('[inspector] panel kurulamadi', e);
    node = ui.el('div.insp', {}, header(t('Hata', 'Error'), t('Panel gösterilemedi', 'The panel could not be shown')), ui.el('div.insp-muted', {}, ui.errorMessage(e)));
  }
  ui.clear(root);
  root.append(node);
  setOpen(true);
  if (key === current.key) { panel.scrollTop = scroll; root.scrollTop = rootScroll; } else { panel.scrollTop = 0; root.scrollTop = 0; }

  const byField = (f) => (f ? root.querySelector(`[data-field="${CSS.escape(f)}"]`) : null);
  if (focus && !byField(focus.field)) focus = null;
  if (!focus && fallback) {
    const same = focusables(fallback.tag);
    const next = byField(hint) || (fallback.at >= 0 && same.length ? same[Math.min(fallback.at, same.length - 1)] : null);
    if (next) next.focus({ preventScroll: true });
  }
  if (focus) {
    const target = byField(focus.field);
    if (target) {
      const textual = target.tagName === 'TEXTAREA' || (target.tagName === 'INPUT' && ['text', 'url', 'number', 'search'].includes(target.type));
      if (textual) target.value = focus.value;
      target.focus({ preventScroll: true });
      if (textual && focus.start !== null && focus.start !== undefined) {
        try { target.setSelectionRange(focus.start, focus.end); } catch { /* number girdisi secim desteklemez */ }
      }
    }
  }
  current = { key, sig, still };
  markUnsent();
  syncOffline();
}

// Baglanti yokken (gece 9 Kas O4) metin kutulari disindaki denetimler pasif: liste, onay kutusu, renk, durum ve
// eylem dugmeleri. Metin kutulari acik kalir, yazilan kuyrukta saklanir. Yalniz burada kapatilanlar geri acilir.
// Ogle turu: yazmayan dugmeler (data-zm-local: "Haritada goster", "Gorseli yukle", ulke "⋯" menusu) de acik kalir.
const OFFLINE_SKIP = new Set(['text', 'url', 'search']);
// v49 F-1: sayi kutulari da metin turunde; yazdiklari kuyruga girmez, baglanti yokken kapanirlar
const isNumberBox = (node) => ['numeric', 'decimal'].includes((typeof node.getAttribute === 'function' && node.getAttribute('inputmode')) || node.inputMode || '');
export function offlineKeepsEnabled(node) {
  if (!node) return true;
  if (node.tagName === 'TEXTAREA' || (node.tagName === 'INPUT' && OFFLINE_SKIP.has(node.type) && !isNumberBox(node))) return true;
  if (node.classList && node.classList.contains('insp-close')) return true;
  return isLocalControl(node);
}

function syncOffline() {
  if (!root) return;
  const offline = !store.connected;
  for (const node of root.querySelectorAll('button, select, input, textarea')) {
    if (offlineKeepsEnabled(node)) continue;
    setOfflineDisabled(node, offline);
  }
}

// Sag tik menusu (contextmenu.js): secimden sonra paneldeki ilgili alani one cikarir.
// what: 'name' (ad/baslik kutusuna odak, metin secili) | 'color' (renk seciciyi ac) | 'visibility' (Kimler gorebilir?)
// v28 gecis 2 (K2, WCAG 2.4.11): "nearest" kaydirma hedefi panelin alt kenarina yaslar; orada yapiskan alt eylem cubugu
// (.insp-actions) onu orter. Hedef cubugun ustune gelene kadar kaydirilir (ustu gorunur kalir)
function clearOfActions(target) {
  const bar = root && root.querySelector('.insp-actions');
  if (!bar || !target || typeof target.getBoundingClientRect !== 'function') return;
  const t0 = target.getBoundingClientRect();
  const b0 = bar.getBoundingClientRect();
  const over = Math.ceil(t0.bottom - b0.top + 8);
  if (!(over > 0) || t0.top >= b0.bottom) return;
  let sc = target.parentElement;
  while (sc && !(sc.scrollHeight > sc.clientHeight && /auto|scroll/.test(getComputedStyle(sc).overflowY))) sc = sc.parentElement;
  if (!sc) return;
  const room = t0.top - sc.getBoundingClientRect().top - 8;
  sc.scrollTop += Math.max(0, Math.min(over, room));
}

export function revealInInspector(what) {
  if (!root || !store.selection) return false;
  render();
  let target = null;
  if (what === 'name') target = root.querySelector('[data-field="name"], [data-field="title"]');
  else if (what === 'color') target = root.querySelector('.insp-colorbtn');
  else if (what === 'visibility') target = root.querySelector('#insp-vis-sec');
  if (!target) return false;
  // v24: ad ve renk kapali kartta olabilir; istek karti acar
  const card = what === 'visibility' ? null : target.closest('details');
  if (card && !card.open) card.open = true;
  target.scrollIntoView({ block: 'nearest' });
  clearOfActions(target);
  if (what === 'name') {
    target.focus();
    if (typeof target.select === 'function') target.select();
  } else if (what === 'color') {
    target.click();
  } else {
    // acik secim kutusuna odak verilmez (odaktaki liste yeniden cizimi erteler); "Secili taraflar"da ilk kutu
    const box = target.querySelector('.insp-custom input[type="checkbox"]');
    if (box) box.focus({ preventScroll: true });
    target.classList.add('insp-flash');
    setTimeout(() => target.classList.remove('insp-flash'), 1200);
  }
  return true;
}

export function initInspector(c) {
  ctx = c;
  store = c.store;
  ui = c.ui;
  root = document.getElementById('inspector');
  panel = document.getElementById('right-panel');
  if (!root || !panel) return;
  store.on('selection', () => render());
  // SPEC-v16 2.1: coklu secim bosalinca selection zaten null oldugu icin 'selection' yayilmaz; panel burada kapanir
  store.on('multiSelection', () => render());
  // meta yama (kayit saati, cevrimici, gunluk) paneli degistirmez (genel denetim Y1)
  store.on('change', (d) => { if (!d || !d.meta) render(); });
  // son yazilan harfler 500 ms beklemede kalmasin: sayfa kapanirken ve dil degisiminden once gonderilir (D1)
  window.addEventListener('pagehide', () => { flushAll(); });
  if (typeof ui.onBeforeReload === 'function') ui.onBeforeReload(() => flushAll());
  // gonderilemeyen yazimlar: baglanti gelip tam durum yuklenince (render'dan sonra) yeniden denenir
  retryOnReconnect(store, () => queue.retryAll());
  // oturum kapanirken (atildi, giris suresi doldu, cikis) gonderilemeyecek yazimlar birakilir
  store.on('pendingWrites:discard', () => queue.clear());
  // v12 duzeltme M-3: geri al / ileri al once bekleyen ve yolda olan metin yazimlarinin bitmesini bekler
  if (typeof store.onFlushPending === 'function') store.onFlushPending(() => queue.settleAll());
  store.on('connection', () => syncOffline());
  store.on('viewAs', () => render(true));
  store.on('commandLinks', () => render()); // SPEC-v25 5.5
  store.on('siege', () => render()); // SPEC-v41 4.5
  // ulke ve il verisi yalniz ulke ve il panelini etkiler; oge paneli (buildItem) kullanmaz. Oge seciliyken zorla kurmak
  // paneli bosuna yeniden kuruyor, kullanicinin o an bastigi dugmeyi belgeden kaldiriyordu (tik yutulur; duman s27
  // Firefox kararsizligi). Oge seciliyken bugunku imza karsilastirmasi (degisen yoksa panel yerinde).
  store.on('countriesLoaded', () => render(countrySelected()));
  store.on('admin1Loaded', () => render(countrySelected()));
  store.on('capitalsChanged', () => render());
  store.on('capitalPlacesLoaded', () => render());
  // ertelenen yeniden cizim: odak secim kutusundan ayrilinca
  root.addEventListener('focusout', () => {
    if (!deferred) return;
    setTimeout(() => { if (deferred && !inDeferZone(document.activeElement)) render(); }, 0);
  });
  // liste fareyle yeniden acilinca "az once secildi" unutulur: acik liste yeniden cizimle kapanmasin
  root.addEventListener('mousedown', (e) => { if (e.target && e.target.tagName === 'SELECT') lastChange = null; });
  render();
}

export const init = initInspector;
