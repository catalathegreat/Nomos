// Sol panel, "Gelismeler / Updates" sekmesi (docs/SPEC-v9.md 2.2). Kurgusal Model BM kriz haritasi oyunu. Herkes icin.
//   1. Bulten: en yeni ustte. Kriz Masasinda yazma kutusu, gorunurluk secici (Ozellikler panelindeki "Kimler
//      gorebilir?" diliyle), duzenle/sil. Delegede salt okunur akis: yanit, yorum ya da emir alani yok.
//   2. Haritadaki yenilikler: son bakistan beri gorunur olan, degisen ya da artik gorunmeyen ogeler ve ulke
//      degisiklikleri; her satirda "Haritada goster", ustte "Tumunu okundu say". Yeni ve biten anlasmalar da burada (v49 Z-4).
// Hesap saf modulde (public/js/updates.js); bu dosya yalniz cizer. Son gorulen kayit tarayicida (komite + profil).
// "Taraf gozuyle bak" kipinde liste o tarafin gorunumunden hesaplanir, kayit Kriz Masasinin kendi kaydidir ve
// "artik gorunmuyor" satiri kurulmaz. Baglanti yokken yazan denetimler kapali (offline.js), okuma acik.
// SPEC-v11 karar 11 (gorselli bulten): bulten = istege bagli not + 0-4 gorsel. Kriz Masasi yazma kutusunda "Gorsel
// ekle" (coklu secim, surukle birak, panodan yapistir); her gorsel hemen yuklenir, yukleme surerken yayin kapali.
// Kartta gorseller notun ustunde; tiklaninca buyuk gorunum ve "Orijinali indir" (delege ve gozlemcide de). Gorsel
// baytlari fetch + blob ile gelir (public/js/mediabox.js). genel.md G-5: panel gizliyken (baska sekme acik) akis ve
// liste bastan cizilmez; yalniz sekme rozeti guncellenir, cizim sekme acilinca bir kez yapilir.
import { store, PUBLIC_VIEWER } from '../store.js';
import { op, api, uploadMedia } from '../api.js';
import { el, clear, toast, confirmBox, guard, fmtTime, emptyState, errorMessage } from '../ui.js';
import { svgIcon, getMap } from '../map.js';
import { markWrite, syncOfflineControls, offlineWriteText } from '../offline.js';
import { t, pick } from '/shared/i18n.js';
import { matchesVisibility } from '/shared/visibility.js';
import { isProvinceCode } from '/shared/admin1.js';
import { pactsOf } from '/shared/pacts.js';
import { mergeComposed } from '../compose-draft.js';
import { bulletinActionExtras } from '../bulletin-actions.js';
import { viewerParties, partyLinkSig } from '../party-count.js';
import { partyVisibilityPicker } from './party-visibility.js';
import { buildPreparedSection, NEW_PREPARED } from './prepared.js';
import { bindComposer as bindPreparedComposer } from './prepared.js';
import {
  BULLETIN_TEXT_MAX, BULLETIN_MEDIA_MAX, MEDIA_MIMES, bulletinVisibility, orderBulletins, isPinned, BULLETIN_PINNED_MAX,
  bulletinPlace, isBulletinItemId, BULLETIN_SOURCES, bulletinSource,
} from '/shared/bulletins.js';
import { anchorInView, placeFromMap, placeWarnings, showAnchor, placePadding } from '../bulletin-place.js';
import { placeButton, staleNote, renderPlaceRow } from './updates-place.js';
import { readsHost, resetReadHosts, paintAllReads, watchReads, unwatchReads, initReads } from './updates-reads.js';
import { mediaGrid, retain as retainMedia, loadMedia, makePreview, fmtBytes, bulletinToastText } from '../mediabox.js';
import { editStamp } from '/shared/edit-stamp.js';
import { linkNodes } from '../linktext.js';
import { stripImageFile } from '/shared/photometa.js';
import {
  seenKey, loadSeen, saveSeen, saveSeenMerged, snapshotSeen, computeUpdates, markSeen, validSeen, updatesView, adoptPacts, notePacts, pactChanges,
} from '../updates.js';

const ROWS_SHOWN = 300;
const TOAST_CHARS = 90;

let root = null;
let composerBox = null;
let feedBox = null;
let bulletinLabel = null; // "Bulten" bolum etiketi: yayindan sonra odak buraya doner (tabindex -1)
let mapBox = null;
let mapCount = null;
let mapTitle = null;
let markBtn = null;
let sumLine = null; // panel basligi alti ozet: okunmamis bulten ve haritadaki yenilik sayisi (BM-11)
let feedCount = null;
let mapSection = null;
let feedSection = null;
// SPEC-v40 5 (D-08): okunmamis bulten varken akis Dunya bolumunun ustundedir (root.dataset.bulletinFirst; world-panel.js attach okur)
let away = true; // panel son cizimden beri kapandi (ya da hic acilmadi): sira ancak o zaman eskiye doner
const justRead = new Map(); // bu acilista ekranda okunan bultenler: id -> durum; yonga panel kapanana kadar kalir
let deps = { render: null, countries: null };
let pactsUi = null; // pacts-panel.js: girise binmesin diye ilk anlasma satirinda (modul zaten giristen sonra iner)
let renderPending = false;
let visLinks = ''; // gorunurluk listesinin kuruldugu taraf baglari (partyLinkSig)
let seen = null;
let seenFor = '';
let pactsWere = []; // son yamadaki anlasmalar (store.raw)
let known = null; // bu sayfada bilinen bultenler: id -> updatedAt (yeni bulten bildirimi icin)
const mine = new Set(); // bu sekmenin yayinladigi bultenler (kendi bultenine bildirim yok)
// Aksam duzeltme (ISTEMCI-2): sunucu yamayi ack'ten once yollar (server/realtime.js broadcast -> reply); kimlik ack'le
// gelir. Yayin surerken gelen, metni ayni ve henuz kimligi baglanmamis bulten bu sekmenindir: { text, id }
const publishing = [];
const sameText = (s) => String(s || '').replace(/\s+/g, ' ').trim();
let lastResult = { bulletins: [], map: [], count: 0, first: true };
// SPEC-v14 4.1: sabitle dugmesine basildiktan sonra akis bastan kurulur; odak ayni kartin dugmesine geri verilir
let pendingFocus = null; // { id, sel }

// Yazma kutusunun durumu (yeniden cizimde korunur)
// media (SPEC-v11): [{ key, id, name, bytes, mime, status: 'uploading'|'ready'|'error', progress, existing, ... }]
// existing: duzenlenen bultenin zaten bagli gorseli (kaldirilinca dosyasini sunucu bulten kaydedilirken siler)
// place / itemId (SPEC-v15 6): bultene ilistirilen konum ya da oge bagi; ikisi birden dolu olmaz
// base: duzenlenen bultenin kutuya konan hali (SPEC-v46 Y7)
const draft = { editingId: null, base: null, text: '', vis: { mode: 'admin', allowedProfiles: [], allowedGroups: [] }, media: [], place: null, itemId: null };
draft.source = null; // SPEC-v44 2.3: haberin kaynagi (shared/bulletins.js BULLETIN_SOURCES) ya da null
// SPEC-v16 6 (kol D, K-8): hazir guncelleme kipi. preparedId doluyken kutu bir paketi duzenler; Kaydet prepared:update
// gonderir, bulletin:add HICBIR yoldan gitmez. preparedAt: duzenlemeye baslarken paketin updatedAt'i (ifUpdatedAt).
draft.preparedId = null;
draft.preparedAt = 0;
let prepStrip = null; // "Hazir guncelleme duzenleniyor; kaydetmek yayinlamaz." seridi
let keepBtn = null; // "Hazir olarak sakla"
let textArea = null;
let counter = null;
let visHost = null;
let submitBtn = null;
let cancelBtn = null;
let addBox = null; // "Ekle": gorsel ve konum satirlari (details)
let addFilled = false;
let mediaHost = null; // yazma kutusundaki gorsel listesi
let attachBtn = null;
let fileInput = null;
let exifNote = null;
let stripBox = null; // "Konum ve cihaz bilgisini sil" kutusu (SPEC-v12 madde 8)
let attachSeq = 0;
// SPEC-v12 madde 8: tercih bu tarayicida kalir (varsayilan acik). Depolama kapaliysa (gizli pencere) varsayilan.
const STRIP_KEY = 'zorby.mediaStrip';
function stripPref() {
  try { return localStorage.getItem(STRIP_KEY) !== '0'; } catch { return true; }
}
function saveStripPref(on) {
  try { localStorage.setItem(STRIP_KEY, on ? '1' : '0'); } catch { /* gizli pencere: tercih kalmaz */ }
}
// Inceleme A-3: "Yayinla" istegi surerken gorsel listesi degismez. "Kaldir", "Vazgec", "Duzenle" ve gorsel ekleme
// o sirada calismaz: yayinlanmakta olan gorseli sunucudan silip bulteni kirik gorselle birakmasin (sunucu da ayni
// yarisi reddeder; server/media.js removedRecently).
let submitting = false;
let uploadChain = Promise.resolve(); // gorseller sirayla yuklenir (sunucu ayni anda az sayida govde kabul eder)
let mediaLimits = null; // { maxBytes, ... } ilk gorsel eklenirken sunucudan
const MEDIA_MAX_FALLBACK = 15 * 1024 * 1024;
// genel.md G-5: panel gizliyken cizim ertelenir
let dirtyWhileHidden = false;
// Yazma kutusu kapali baslar (BM-11): tek satir alan; odak, metin ya da duzenleme varken tam kutuya acilir
let composerFocus = false;

const canWrite = () => store.isAdmin() && !store.isViewingAs();
// v17 duzeltme R4-2: okundu kaydi ve okunmamis sayisi canli durumdan (updates.js updatesView)
const liveView = () => updatesView(store);

const MODE_LABEL = {
  public: () => t('Herkes', 'Everyone'),
  admin: () => t('Sadece Kriz Masası', 'Crisis Staff only'),
  custom: () => t('Seçili taraflar', 'Selected parties'),
};
// gorunurluk rozeti katman rozetiyle ayni simge dili (BM-19; layers.js vis-badge): kure, kilit, kisiler
const MODE_ICON = { public: 'globe', admin: 'lock', custom: 'users' };

// ---------------------------------------------------------------- son gorulen kayit

function myKey() {
  const raw = store.raw;
  return seenKey(raw.session && raw.session.id, raw.me && raw.me.id);
}

function ensureSeen() {
  const key = myKey();
  if (!key) return null;
  if (seenFor !== key) {
    seenFor = key;
    seen = loadSeen(key);
    if (!seen) {
      // ilk giris: haritanin o anki hali gorulmus sayilir (sel yok). Taraf gozuyle acilmissa kendi (ham) gorunumu yazilir.
      // SPEC-v40 5 (D-08): Kriz Masasi olmayan profilde hicbir bulten gorulmus sayilmaz; sonradan katilan delege bekleyen
      // bultenleri "Yeni" bulur (v14'te yalniz sabitler). Kriz Masasi kendi bultenini yeni tarayicida okunmamis gormez.
      seen = snapshotSeen(store.isOtherEye() ? store.raw : liveView(), Date.now(), { skipBulletins: !store.isAdmin() });
      saveSeen(key, seen);
    }
    seen = adoptPacts(seen, store.isOtherEye() ? store.raw : liveView());
  }
  return seen;
}

// Aksam duzeltme (ISTEMCI-6): oteki sekmenin isaretleri ezilmesin; depodaki kayit yeniden okunup birlestirilir
function writeSeen(next) {
  if (!validSeen(next)) return;
  const key = seenFor || myKey();
  seen = (key && saveSeenMerged(key, seen, next)) || next;
  scheduleRender();
}

// Tek anahtari okundu say (Haritada goster, kendi yayinladigi bulten)
function markKeys(keys) {
  const s = ensureSeen();
  if (!s) return;
  writeSeen(markSeen(s, liveView(), keys));
}

// SPEC-v40 5 (D-08): ekranda okunan bultenler (bulletin-reads.js olcutu) bu tarayicinin kaydina islenir: rozet ve ozet duser. Akis
// yeniden kurulmaz ve yer degistirmez; "Yeni" yongasi panel kapanana kadar durur.
function markReadOnScreen(ids) {
  const s = ensureSeen();
  if (!s || store.isAdmin()) return;
  const status = new Map(lastResult.bulletins.map((b) => [b.id, b.status]));
  const mineNow = ids.filter((id) => status.has(id));
  if (!mineNow.length) return;
  for (const id of mineNow) justRead.set(id, status.get(id));
  const next = markSeen(s, liveView(), mineNow.map((id) => `b:${id}`));
  seen = (seenFor && saveSeenMerged(seenFor, seen, next)) || next;
  lastResult = computeUpdates(liveView(), seen, { gone: true });
  paintSummary(lastResult);
  if (markBtn) markBtn.disabled = !lastResult.count;
  paintBadge(lastResult.count);
}

function markAll() {
  const s = ensureSeen();
  if (!s) return;
  justRead.clear();
  if (store.isOtherEye()) {
    const keys = [...lastResult.bulletins.map((b) => `b:${b.id}`), ...lastResult.map.flatMap((r) => r.keys || r.key)];
    writeSeen(markSeen(s, store.view(), keys));
  } else {
    writeSeen(snapshotSeen(liveView()));
  }
}

// ---------------------------------------------------------------- sekme rozeti

function paintBadge(count) {
  const badge = document.getElementById('left-tab-updates-badge');
  const tab = document.getElementById('left-tab-updates');
  const text = t('Gelişmeler', 'Updates');
  if (badge) {
    badge.hidden = !count;
    badge.textContent = count > 99 ? '99+' : String(count || '');
  }
  if (tab) {
    const full = count ? t('{text}: {n} okunmamış', '{text}: {n} unread', { text, n: count }) : text;
    tab.setAttribute('aria-label', full);
    tab.title = full;
  }
  // SPEC-v14 4.2: sekme basligi (public/js/doctitle.js) sayiyi buradan alir; rozetle ayni tek kaynak
  store.emit('unreadCount', count);
}

// ---------------------------------------------------------------- gorunurluk secici ve ozeti

function partiesOf() {
  return (store.raw.profiles || []).filter((p) => p.role !== 'admin');
}

const customCount = (v) => viewerParties(partiesOf().filter((p) => matchesVisibility(v, p)), store.raw.factions).length; // v24: kart sayisi

function visSummary(vis) {
  const v = bulletinVisibility(vis);
  if (v.mode !== 'custom') return MODE_LABEL[v.mode] ? MODE_LABEL[v.mode]() : v.mode;
  const n = customCount(v);
  if (!n) return t('Seçili taraflar: henüz kimse (yalnız Kriz Masası)', 'Selected parties: nobody yet (Crisis Staff only)');
  return n === 1 ? t('Seçili taraflar: 1 taraf', 'Selected parties: 1 party') : t('Seçili taraflar: {n} taraf', 'Selected parties: {n} parties', { n });
}

// Bulten kartindaki kisa rozet: simge + "Herkes" / "Sadece Kriz Masasi" / "3 taraf"; tam ozet title'da
function visTag(vis) {
  const v = bulletinVisibility(vis);
  let text = MODE_LABEL[v.mode] ? MODE_LABEL[v.mode]() : v.mode;
  if (v.mode === 'custom') {
    const n = customCount(v);
    text = n ? t('{n} taraf', n === 1 ? '{n} party' : '{n} parties', { n }) : t('Seçili: kimse', 'Selected: nobody');
  }
  return el('span.upd-vis-tag', { title: `${t('Kimler görebilir?', 'Who can see this?')} ${visSummary(v)}` },
    svgIcon(MODE_ICON[v.mode] || 'eye'), el('span', {}, text));
}

function checkRow(checked, text, onChange) {
  const box = markWrite(el('input', { type: 'checkbox' }));
  box.checked = !!checked;
  box.addEventListener('change', () => onChange(box.checked));
  return el('label.upd-check', {}, box, el('span', {}, text));
}

function renderVisPicker() {
  if (!visHost) return;
  clear(visHost);
  const v = draft.vis;
  const sel = markWrite(el('select.input.upd-vis', { 'aria-label': t('Kimler görebilir?', 'Who can see this?') }));
  for (const mode of ['public', 'admin', 'custom']) {
    const opt = el('option', { value: mode }, mode === 'custom' ? t('Seçili taraflar…', 'Selected parties…') : MODE_LABEL[mode]());
    if (mode === v.mode) opt.selected = true;
    sel.append(opt);
  }
  sel.addEventListener('change', () => { draft.vis = { ...draft.vis, mode: sel.value }; renderVisPicker(); });
  visHost.append(el('label.upd-field', {}, el('span.upd-field-label', {}, t('Kimler görebilir?', 'Who can see this?')), sel));
  if (v.mode === 'custom') {
    const box = el('div.upd-custom');
    const groups = store.raw.groups || [];
    const toggle = (listName, id, on) => {
      const set = new Set(draft.vis[listName]);
      if (on) set.add(id); else set.delete(id);
      draft.vis = { ...draft.vis, [listName]: [...set] };
      paintVisNote();
    };
    if (groups.length) {
      box.append(el('div.upd-sub', {}, t('Kabineler (grup)', 'Cabinets (groups)')));
      for (const g of groups) {
        box.append(checkRow(v.allowedGroups.includes(g.id), pick(g, 'name') || t('Adsız grup', 'Untitled group'), (on) => toggle('allowedGroups', g.id, on)));
      }
    }
    box.append(el('div.upd-sub', {}, t('Taraflar', 'Parties')));
    // v24: tarafin tek satiri (taraf-tasarim.md 5); bultende istihbarat listesi yoktur
    box.append(partyVisibilityPicker({
      state: store.raw, profileIds: v.allowedProfiles, prefix: 'uvis', write: true,
      onChange: (next) => { draft.vis = { ...draft.vis, allowedProfiles: next }; paintVisNote(); },
    }).node);
    visHost.append(box);
  }
  visHost.append(el('div.upd-muted.upd-vis-note'));
  paintVisNote();
  syncOffline();
}

// Ozet satiri yalniz "Secili taraflar" kipinde (BM-3): oteki iki kipte secici ayni seyi zaten soyler. Dugme etiketi
// her secim degisikliginde gorunurlugu yeniden soyler.
function paintVisNote() {
  const note = visHost && visHost.querySelector('.upd-vis-note');
  if (note) {
    note.textContent = visSummary(draft.vis);
    note.hidden = bulletinVisibility(draft.vis).mode !== 'custom';
  }
  paintComposerMode();
  // SPEC-v15 6: uyari satiri bultenin gorunurluguna bagli (kac taraf bagli ogeyi goremiyor)
  paintPlace();
}

// ---------------------------------------------------------------- yazma kutusu: harita konumu (SPEC-v15 6)
// draft.place / draft.itemId birbirini dislar. Cizim panels/updates-place.js'te, hesaplar bulletin-place.js'te.
// centreItem: "Harita merkezini kullan" basildiginda secili oge (elestiri K-18 uyarisi icin); konum degisince silinir.
let placeHost = null;
let placeSig = '';
let sourceHost = null; // SPEC-v44 2.3: kaynak yongalari
let centreItem = null;

// SPEC-v44 2.3: haber kimden geliyor? Tek dokunus; ayni yongaya yeniden basmak kaldirir. Hazir: hicbiri
function paintSource() {
  if (!sourceHost) return;
  clear(sourceHost).append(el('span.upd-field-label', {}, t('Kaynak', 'Source')), ...BULLETIN_SOURCES.map((x) => {
    const on = draft.source === x.key;
    return markWrite(el(`button.gov-chip${on ? '.on' : ''}`, {
      type: 'button', dataset: { source: x.key }, 'aria-pressed': on ? 'true' : 'false', title: t('Kart ve sunum başlığı: {h}', 'Title on the card and in the presentation: {h}', { h: pick(x, 'head') }),
      onclick: () => { draft.source = on ? null : x.key; paintSource(); const b = sourceHost.querySelector(`[data-source="${x.key}"]`); if (b) b.focus({ preventScroll: true }); },
    }, pick(x, 'label')));
  }));
  syncOffline();
}

function selectedItemId() {
  const sel = store.selection;
  return sel && sel.kind === 'item' && store.rawItem(sel.id) ? sel.id : null;
}

function rawLayerOf(item) {
  return item ? store.rawLayer(item.layerId) : null;
}

function itemLabelOf(id) {
  const it = id ? store.rawItem(id) : null;
  if (!it) return '';
  return pick(it, 'title') || t('Adsız öğe', 'Untitled item');
}

function setDraftAnchor({ place = null, itemId = null } = {}, centre = null) {
  draft.place = itemId ? null : place;
  draft.itemId = itemId || null;
  centreItem = draft.place ? centre : null;
  paintPlace();
  paintComposerMode();
}

function paintPlace() {
  if (!draft.place) centreItem = null; // yayin, Vazgec ya da baska bag: K-18 notu eski konuma kalmasin
  if (!placeHost || !canWrite()) return;
  const item = draft.itemId ? store.rawItem(draft.itemId) : null;
  const centre = centreItem ? store.rawItem(centreItem) : null;
  const warnings = placeWarnings({
    vis: draft.vis, place: draft.place, itemId: draft.itemId, item, layer: rawLayerOf(item),
    centreItem: centre, centreLayer: rawLayerOf(centre), profiles: store.raw.profiles || [], factions: store.raw.factions, publicViewer: PUBLIC_VIEWER,
  });
  const s = {
    place: draft.place, itemId: draft.itemId, itemLabel: itemLabelOf(draft.itemId), canLink: !!selectedItemId(),
    canShow: !!anchorInView({ place: draft.place, itemId: draft.itemId }, store.view()), warnings,
  };
  // ayni durum yeniden cizilmez: satirdaki dugmede duran klavye odagi her yamada kaybolmasin
  const sig = JSON.stringify(s);
  if (sig === placeSig && placeHost.firstChild) return;
  placeSig = sig;
  renderPlaceRow(placeHost, {
    ...s,
    onCentre: () => {
      const v = placeFromMap(getMap());
      if (!v) return;
      setDraftAnchor({ place: v }, selectedItemId());
    },
    onLink: () => {
      const id = selectedItemId();
      if (id) setDraftAnchor({ itemId: id });
    },
    onRemove: () => {
      setDraftAnchor({});
      // odak kaybolan dugmede kalmaz (tasarim 2.6)
      const next = placeHost && placeHost.querySelector('.upd-place-centre');
      if (next && typeof next.focus === 'function') next.focus({ preventScroll: true });
    },
    onShow: () => showBulletinPlace({ place: draft.place, itemId: draft.itemId }),
  });
}

// "Haritada goster" (kart ve yazma kutusu onizlemesi); kaynak store.view(): taraf gozuyle bakarken o tarafin gordugu
function showBulletinPlace(b) {
  const render = deps.render;
  // dolgu: yalniz merkez cizgisini kesen yuzen ogeler (kosedeki lejant konumu yana itmez; inceleme R2-4)
  showAnchor(b, {
    view: store.view(), render, map: getMap(), emit: (ev) => store.emit(ev), toast,
    padding: () => placePadding(getMap()),
    narrow: isNarrowScreen(),
  });
}

function isNarrowScreen() {
  try { return typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia('(max-width: 720px)').matches; } catch { return false; }
}

// Sag tik / uzun basis "Bultene ilistir" (contextmenu.js): { place } ya da { itemId }. Duzenleme surerken duzenlenen
// bultenin bagi degisir (Kaydet'e kadar sunucuya gitmez). Metin ve gorseller degismez.
function attachToDraft(payload) {
  if (!store.isAdmin()) return;
  if (store.isViewingAs()) {
    toast(store.isPreviewing && store.isPreviewing() ? t('Bülten yazmak için önce oynatıcıdan çıkın.', 'To write a bulletin, first leave the player.') : t('Bülten yazmak için önce taraf gözüyle bakmayı kapatın.', 'To write a bulletin, first leave the view-as mode.'), 'info');
    return;
  }
  const p = payload && typeof payload === 'object' ? payload : {};
  const itemId = isBulletinItemId(p.itemId) ? p.itemId : null;
  const place = itemId ? null : bulletinPlace(p.place);
  if (!itemId && !place) return;
  store.emit('openLeftTab', 'updates');
  if (!textArea) rebuild();
  setDraftAnchor({ place, itemId });
  if (textArea) {
    composerFocus = true;
    paintComposerMode();
    setTimeout(focusText, 30);
  }
  toast(itemId
    ? t('Öğe bülten taslağına bağlandı; metni yazıp yayınlayın.', 'The item was linked to the bulletin draft; write the text and publish.')
    : t('Konum bülten taslağına iliştirildi; metni yazıp yayınlayın.', 'The location was attached to the bulletin draft; write the text and publish.'), 'info');
}

// ---------------------------------------------------------------- yazma kutusu (yalniz Kriz Masasi)

function paintCounter() {
  if (!counter || !textArea) return;
  const n = textArea.value.trim().length;
  counter.textContent = `${n} / ${BULLETIN_TEXT_MAX}`;
}

// Aksam duzeltme (ISTEMCI-4): yayindan, Vazgec'ten ve duzenlenen bultenin silinmesinden sonra secici "Sadece Kriz
// Masasi"na doner (SPEC-v9 2.5); duzenlenen ya da son yayinlanan bultenin gorunurlugu sonraki bultene tasinmaz
function resetDraft() {
  if (submitting) return;
  const wasEditing = !!draft.editingId || !!draft.preparedId;
  // Vazgec: yuklenip yayinlanmamis gorseller sunucudan da kalkar (yayindan sonra liste zaten bostur). Paketin kendi
  // gorselleri existing: true oldugu icin silinmez.
  dropDraftMedia(true);
  draft.editingId = null;
  draft.base = null;
  draft.text = '';
  draft.place = null;
  draft.itemId = null;
  draft.source = null;
  paintSource();
  // SPEC-v16 6 (K-8): paket kipi de temizlenir; sonraki bulten pakete yazilmaz
  const wasPrepared = !!draft.preparedId;
  draft.preparedId = null;
  draft.preparedAt = 0;
  if (wasPrepared) store.emit('prepared:editing', null);
  draft.vis = { mode: 'admin', allowedProfiles: [], allowedGroups: [] };
  if (textArea) textArea.value = '';
  // yayindan ve Vazgec'ten sonra kutu yeniden tek satira kapanir
  composerFocus = false;
  const a = typeof document !== 'undefined' ? document.activeElement : null;
  // odak body'ye dusmesin (asama 2 duzeltme K-8): klavye kullanicisi "Bulten" etiketinde kalir, kutu kapali kalir
  if (composerBox && a && typeof composerBox.contains === 'function' && composerBox.contains(a)) {
    if (bulletinLabel && typeof bulletinLabel.focus === 'function') bulletinLabel.focus({ preventScroll: true });
    else if (typeof a.blur === 'function') a.blur();
  }
  renderVisPicker();
  paintComposerMode();
  paintCounter();
  // duzenleme bitti (Kaydet, Vazgec ya da duzenlenen bulten silindi): duzenleme sirasinda gelen hazir metin simdi kutuya
  if (wasEditing) flushPendingCompose();
}

// SPEC-v15 6: iliştirilmis konum ya da oge bagi da kutuyu acik tutar (sag tikla gelen konum kapali kutuda kaybolmasin)
const composerOpen = () => composerFocus || !!draft.preparedId || !!draft.editingId || !!String(draft.text || '').trim() || draft.media.length > 0
  || !!draft.place || !!draft.itemId;

// Yayinla dugmesi gorunurlugu soyler (BM-3): "Herkese yayinla", "3 tarafa yayinla", "Yalniz Kriz Masasi icin kaydet".
// Varsayilan secim degismez (SPEC-v9 2.5, ISTEMCI-4); aceleyle basan neyin olacagini dugmeden okur.
function submitLabel() {
  // SPEC-v16 6 (K-8): paket kipi ilk dal; dugme yayin demez
  if (draft.preparedId) return t('Hazır güncellemeyi kaydet', 'Save prepared update');
  if (draft.editingId) return t('Kaydet', 'Save');
  const v = bulletinVisibility(draft.vis);
  if (v.mode === 'public') return t('Herkese yayınla', 'Publish to everyone');
  const n = v.mode === 'custom' ? customCount(v) : 0;
  if (n) return t('{n} tarafa yayınla', n === 1 ? 'Publish to {n} party' : 'Publish to {n} parties', { n });
  return t('Sadece Kriz Masası için kaydet', 'Save for Crisis Staff only');
}

// Yayinlanan bultenin bildirimi dugme etiketiyle ayni ayrimi soyler (genel.md G-8): "yalniz Kriz Masasi" icin
// kaydedilen bulten "yayinlandi" demez.
function publishedText() {
  const v = bulletinVisibility(draft.vis);
  if (v.mode === 'public') return t('Bülten herkese yayınlandı', 'Bulletin published to everyone');
  const n = v.mode === 'custom' ? customCount(v) : 0;
  if (n) return t('Bülten {n} tarafa yayınlandı', n === 1 ? 'Bulletin published to {n} party' : 'Bulletin published to {n} parties', { n });
  return t('Bülten kaydedildi (yalnız Kriz Masası görür)', 'Bulletin saved (only the Crisis Staff can see it)');
}

const uploadingMedia = () => draft.media.some((m) => m.status === 'uploading');

function paintComposerMode() {
  const open = composerOpen();
  paintAdd();
  if (submitBtn) {
    // SPEC-v11: gorsel yuklenirken yayin kapali; dugme nedenini soyler
    const busy = uploadingMedia();
    submitBtn.textContent = busy ? t('Görsel yükleniyor…', 'Uploading image…') : submitLabel();
    submitBtn.title = visSummary(draft.vis);
    if (busy) submitBtn.disabled = true;
    else if (submitBtn.dataset.zmBusy) { submitBtn.disabled = false; syncOfflineControls(composerBox, store.connected); }
    if (busy) submitBtn.dataset.zmBusy = '1'; else delete submitBtn.dataset.zmBusy;
  }
  paintExifNote();
  // SPEC-v16 6: paket kipinde serit gorunur; "Hazir olarak sakla" yalniz yeni bulten taslaginda
  if (prepStrip) prepStrip.hidden = !draft.preparedId;
  if (keepBtn) keepBtn.hidden = !open || !!draft.preparedId || !!draft.editingId;
  if (cancelBtn) cancelBtn.hidden = !open;
  if (composerBox) composerBox.classList.toggle('is-collapsed', !open);
  if (textArea) {
    textArea.rows = open ? 4 : 1;
    textArea.placeholder = open
      ? t('Kısa bir duyuru yazın (ör. "Limanda patlama: bölge kapatıldı")', 'Write a short announcement (e.g. "Explosion at the port: the area is closed")')
      : t('Bülten yazın…', 'Write a bulletin…');
  }
}

// Ust bilgi uyarisi: yalniz gorsel eklenmisken; metin kutunun durumunu soyler (SPEC-v12 madde 8)
function paintExifNote() {
  if (!exifNote) return;
  exifNote.hidden = !draft.media.length;
  exifNote.textContent = stripPref()
    ? t('JPEG ve PNG fotoğraflardaki çekim yeri ve cihaz bilgisi yüklemeden önce silinir; görüntü aynen kalır. WebP ve GIF dosyaları olduğu gibi gider.',
      'The location and device details inside JPEG and PNG photos are removed before upload; the picture stays the same. WebP and GIF files are shared as they are.')
    : t('Görseller orijinal dosyasıyla paylaşılır; fotoğrafın içindeki çekim yeri ve cihaz bilgisi de gider.',
      'Images are shared as the original file; the location and device details stored inside a photo are shared too.');
}

// "Ekle" satiri: icine bir sey gelince (birakilan gorsel, haritadan ilistirme, duzenlenen bulten) acilir; kutu kapaninca kapanir
function paintAdd() {
  if (!addBox) return;
  const filled = draft.media.length > 0 || !!draft.place || !!draft.itemId;
  if (filled && !addFilled) addBox.open = true;
  else if (!filled && !composerOpen()) addBox.open = false;
  addFilled = filled;
}

// Odak metinde; gorunurluk ve yayinla dugmesi de gorunsun (kutu sigmiyorsa metin one gecer)
function focusText() {
  if (!textArea) return;
  textArea.focus();
  for (const n of [composerBox, textArea]) if (n && typeof n.scrollIntoView === 'function') n.scrollIntoView({ block: 'nearest' });
}

function setComposerFocus(on) {
  if (composerFocus === on) return;
  composerFocus = on;
  paintComposerMode();
}

async function submit() {
  // SPEC-v16 6 (K-8): paket kipi ILK satirda ayrilir; bu daldan bulletin:add hicbir yoldan gitmez
  if (draft.preparedId) return submitPrepared();
  if (submitting) return;
  const text = (textArea ? textArea.value : draft.text).trim();
  if (uploadingMedia()) {
    toast(t('Görseller yükleniyor; yükleme bitince yayınlayabilirsiniz.', 'Images are still uploading; you can publish when they finish.'), 'info');
    return;
  }
  // SPEC-v11: yalniz gorselden olusan bulten de gecerli. Yuklenemeyen (hatali) gorsel bultene girmez.
  const media = draft.media.filter((m) => m.status === 'ready' && m.id).map((m) => m.id);
  if (!text && !media.length) {
    toast(t('Bülten boş olamaz: bir not yazın ya da görsel ekleyin', 'The bulletin cannot be empty: write a note or add an image'), 'error');
    return;
  }
  if (text.length > BULLETIN_TEXT_MAX) {
    toast(t('Bülten metni en fazla {n} karakter olabilir', 'The bulletin text can be at most {n} characters', { n: BULLETIN_TEXT_MAX }), 'error');
    return;
  }
  const visibility = bulletinVisibility(draft.vis);
  const editing = draft.editingId;
  // kendi yayinini tanima: metin ve (GR-8) ilk gorsel kimligi; yalniz gorselden olusan iki bulten karismasin
  const own = editing ? null : { text: sameText(text), media0: media[0] || '', id: null };
  if (own) publishing.push(own);
  // gorselsiz bultende istek SPEC-v9'daki ile ayni kalir (media alani yalniz gerekince gider)
  const withMedia = media.length ? { media } : {};
  // SPEC-v15 6: eklemede yalniz dolu alan gider (konumsuz istek bugunkuyle ayni). Herkese acik bulten gizli ogeye bagliysa yayin
  // engellenmez (uyari satiri soyledi). Duzenlemede yalniz degisen alan gider (editPatch), null kaldirir.
  const withPlace = { ...(draft.source ? { source: draft.source } : {}), ...(draft.itemId ? { itemId: draft.itemId } : draft.place ? { place: draft.place } : {}) };
  const okText = publishedText();
  let r;
  submitting = true;
  renderAttachments(); // "Kaldir" dugmeleri istek bitene kadar pasif
  try {
    r = editing
      ? await guard(op('bulletin:update', { id: editing, ifStamp: editStamp(draft.base), ...editPatch(text, media) }), t('Bülten kaydedildi', 'Bulletin saved'))
      : await guard(op('bulletin:add', { text, visibility, ...withMedia, ...withPlace }), okText);
  } finally {
    submitting = false;
    if (own) publishing.splice(publishing.indexOf(own), 1);
    renderAttachments();
  }
  if (!r) { followEdited(); return; } // ret: oteki masanin degisikligi kutuya gecer, metin kalir
  // yayinlanan gorseller artik bultenin: Vazgec yolundaki sunucudan silme calismasin
  dropDraftMedia(false);
  const b = r.bulletin;
  if (b && b.id) {
    mine.add(b.id);
    if (known) known.set(b.id, b.updatedAt);
    // Kendi yazdigi bulten okunmus sayilir (yama ack'ten once gelmis olabilir)
    const s = ensureSeen();
    if (s) writeSeen({ ...s, e: { ...s.e, [`b:${b.id}`]: [b.updatedAt, String(b.text || '').slice(0, 80)] } });
  }
  resetDraft();
}

// SPEC-v46 Y7 (AL-01): duzenlenen bultenin kutudaki halinden, acildigi andakinden farkli alanlari. Gorunurluk yalniz masa degistirdiyse gider
const anchorIn = (b) => ({ itemId: b.itemId || null, place: b.itemId ? null : b.place || null });
const sameVal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const mediaIdsIn = (b) => (Array.isArray(b.media) ? b.media.map((m) => m.id) : []);
function editPatch(text, media) {
  const { base } = draft;
  const out = {};
  if (text !== base.text) out.text = text;
  const visibility = bulletinVisibility(draft.vis);
  if (!sameVal(visibility, bulletinVisibility(base.visibility))) out.visibility = visibility;
  if (!sameVal(media, mediaIdsIn(base))) out.media = media;
  const now = anchorIn(draft);
  if (!sameVal(now, anchorIn(base))) Object.assign(out, now);
  if ((draft.source || null) !== (base.source || null)) out.source = draft.source || null;
  return out;
}
// Duzenlenen bulten oteki masada degisti: gorunurluk her zaman gunceline doner (gizlenen bulten acik duran kutudan yeniden acilmasin); kutuda
// dokunulmamis alanlar da gunceli alir, masanin yazdigi kalir
function followEdited() {
  const { base } = draft;
  const now = base && draft.editingId && !submitting ? (store.raw.bulletins || []).find((b) => b.id === draft.editingId) : null;
  if (!now || now === base || editStamp(now) === editStamp(base)) return;
  if (textArea && textArea.value === base.text) { draft.text = now.text; textArea.value = now.text; paintCounter(); }
  if (sameVal(anchorIn(draft), anchorIn(base))) Object.assign(draft, anchorIn(now));
  if ((draft.source || null) === (base.source || null)) { draft.source = bulletinSource(now.source) ? now.source : null; paintSource(); }
  if (sameVal(draft.media.map((m) => m.id), mediaIdsIn(base)) && !sameVal(mediaIdsIn(now), mediaIdsIn(base))) { draft.media = attached(now); renderAttachments(); }
  draft.vis = bulletinVisibility(now.visibility);
  draft.base = now;
  renderVisPicker();
  toast(t('Düzenlediğiniz bülten öteki masada değişti; kutu güncel görünürlüğünü gösteriyor.', 'The bulletin you are editing changed at the other desk; the box shows its current visibility.'), 'info', 7000);
}

// ---------------------------------------------------------------- yazma kutusu: hazir guncelleme kipi (SPEC-v16 6)
// Paket icerigi (not, gorseller, gorunurluk, konum) ayni kutuda duzenlenir; kaydetmek YAYINLAMAZ. Baslik, acilacaklar ve
// tur ayari panels/prepared.js Ayarlar penceresinde.

// Kutudaki taslagin paket alanlari. Bos not paket icin gecerli (taslak); bos dizi gorselleri kaldirir.
function draftFields() {
  const text = (textArea ? textArea.value : draft.text).trim();
  const media = draft.media.filter((m) => m.status === 'ready' && m.id).map((m) => m.id);
  return { text, media, visibility: bulletinVisibility(draft.vis) };
}

function preflight(text) {
  if (uploadingMedia()) {
    toast(t('Görseller yükleniyor; yükleme bitince kaydedebilirsiniz.', 'Images are still uploading; you can save when they finish.'), 'info');
    return false;
  }
  if (text.length > BULLETIN_TEXT_MAX) {
    toast(t('Bülten metni en fazla {n} karakter olabilir', 'The bulletin text can be at most {n} characters', { n: BULLETIN_TEXT_MAX }), 'error');
    return false;
  }
  return true;
}

async function submitPrepared() {
  if (submitting || !draft.preparedId) return;
  const { text, media, visibility } = draftFields();
  if (!preflight(text)) return;
  const id = draft.preparedId;
  if (id === NEW_PREPARED) return savePrepared(text, media, visibility, t('Hazır güncelleme kaydedildi; yayınlanmadı', 'Prepared update saved; it was not published'));
  let r;
  submitting = true;
  renderAttachments();
  try {
    r = await guard(op('prepared:update', {
      id, ifUpdatedAt: draft.preparedAt, text, visibility, media, place: draft.place || null, itemId: draft.itemId || null, source: draft.source,
    }), t('Hazır güncelleme kaydedildi; yayınlanmadı', 'Prepared update saved; it was not published'));
  } finally {
    submitting = false;
    renderAttachments();
  }
  // ret (baska sekmede degisti, bulunamadi): metin kutuda kalir
  if (!r || draft.preparedId !== id) return;
  // gorseller artik paketin: Vazgec yolundaki sunucudan silme calismasin
  dropDraftMedia(false);
  resetDraft();
}

// "Hazir olarak sakla": var olan (yeni) bulten taslagi pakete doner; yayin yapmaz
async function keepAsPrepared() {
  if (submitting || draft.preparedId || draft.editingId || !canWrite()) return;
  const { text, media, visibility } = draftFields();
  if (!preflight(text)) return;
  await savePrepared(text, media, visibility, t('Hazır güncelleme olarak saklandı; yayınlanmadı', 'Kept as a prepared update; it was not published'));
}

// Kutudaki taslaktan yeni paket
async function savePrepared(text, media, visibility, done) {
  if (!text && !media.length) {
    toast(t('Saklanacak bir şey yok: bir not yazın ya da görsel ekleyin.', 'There is nothing to keep: write a note or add an image.'), 'error');
    return;
  }
  const anchor = { ...(draft.itemId ? { itemId: draft.itemId } : draft.place ? { place: draft.place } : {}), ...(draft.source ? { source: draft.source } : {}) };
  let r;
  submitting = true;
  renderAttachments();
  try {
    r = await guard(op('prepared:save', { text, visibility, ...(media.length ? { media } : {}), ...anchor }), done);
  } finally {
    submitting = false;
    renderAttachments();
  }
  if (!r) return;
  dropDraftMedia(false);
  resetDraft();
}

// Bir paketi kutuya alir (Duzenle, Yeni hazir guncelleme). Bekleyen yeni yuklemeler pakete tasinmaz.
// Kaydin gorselleri kutuda
const attached = (b) => (Array.isArray(b.media) ? b.media : []).map((m) => ({
  key: `a${++attachSeq}`, id: m.id, name: m.name, bytes: m.bytes, mime: m.mime, w: m.w, h: m.h,
  status: 'ready', progress: 1, meta: m, localUrl: '', error: '', existing: true, abort: null,
}));
function startEditPrepared(pkg) {
  if (!canWrite() || submitting || !pkg || typeof pkg.id !== 'string') return;
  store.emit('openLeftTab', 'updates');
  if (!textArea) rebuild();
  if (!textArea) return;
  dropDraftMedia(true);
  draft.editingId = null;
  draft.base = null;
  draft.preparedId = pkg.id;
  draft.preparedAt = Number.isFinite(pkg.updatedAt) ? pkg.updatedAt : 0;
  draft.text = typeof pkg.text === 'string' ? pkg.text : '';
  draft.vis = bulletinVisibility(pkg.visibility);
  draft.media = attached(pkg);
  draft.itemId = typeof pkg.itemId === 'string' && pkg.itemId ? pkg.itemId : null;
  draft.place = draft.itemId ? null : (pkg.place || null);
  draft.source = bulletinSource(pkg.source) ? pkg.source : null;
  paintSource();
  centreItem = null;
  textArea.value = draft.text;
  composerFocus = true;
  renderAttachments();
  renderVisPicker();
  paintCounter();
  paintComposerMode();
  store.emit('prepared:editing', pkg.id);
  setTimeout(focusText, 30);
}

// Duzenlenen paket baska sekmede yayinlandi ya da silindi: metin kutuda kalir, kutu normal kipe doner (kullanici
// "Hazir olarak sakla" ile yeniden saklayabilir). Paketin gorselleri artik paketin degil: kutudan cikar.
function orphanPrepared(id) {
  if (!id || draft.preparedId !== id || submitting) return;
  draft.preparedId = null;
  draft.preparedAt = 0;
  draft.media = draft.media.filter((m) => !m.existing);
  renderAttachments();
  paintComposerMode();
  store.emit('prepared:editing', null);
  toast(t('Düzenlediğiniz hazır güncelleme yayınlandı ya da silindi; metin kutuda kaldı.',
    'The prepared update you were editing was published or deleted; the text stayed in the box.'), 'info', 7000);
}

// K-13: hazir guncelleme yayini bu sekmenindir; yama ack'ten once gelirse "yeni bulten" bildirimi ve okunmamis sayisi
// cikmaz. Doner: { done(bulletin), cancel() }
function ownPublish({ text = '', media0 = '' } = {}) {
  const own = { text: sameText(text), media0: media0 || '', id: null };
  publishing.push(own);
  const drop = () => { const i = publishing.indexOf(own); if (i >= 0) publishing.splice(i, 1); };
  return {
    done(b) { drop(); markOwnBulletin(b); },
    cancel: drop,
  };
}

// Kendi yayinladigi bulten: bildirim yok, okunmus sayilir (submit sonundaki adimla ayni)
export function markOwnBulletin(b) {
  if (!b || !b.id) return;
  mine.add(b.id);
  if (known) known.set(b.id, b.updatedAt);
  const s = ensureSeen();
  if (s) writeSeen({ ...s, e: { ...s.e, [`b:${b.id}`]: [b.updatedAt, String(b.text || '').slice(0, 80)] } });
}

// ---------------------------------------------------------------- yazma kutusu: gorseller (SPEC-v11 karar 11)

// Sunucunun tek gorsel siniri (ZORBY_MEDIA_MAX_MB ile degisebilir); sorulamazsa varsayilan 15 MB
async function mediaMaxBytes() {
  if (!mediaLimits) {
    try { mediaLimits = await api.mediaInfo(); } catch { mediaLimits = null; }
  }
  return mediaLimits && Number.isFinite(mediaLimits.maxBytes) ? mediaLimits.maxBytes : MEDIA_MAX_FALLBACK;
}

// Sunucu mesgulse (503) kisa bekleyip yeniden dener
async function uploadWithRetry(send, signal) {
  for (let tries = 0; ; tries++) {
    try {
      return await send();
    } catch (e) {
      if (!e || e.status !== 503 || tries >= 5 || (signal && signal.aborted)) throw e;
      await new Promise((r) => setTimeout(r, Math.min(10, e.retryAfter || 2) * 1000));
    }
  }
}

function freeLocalUrl(item) {
  if (!item.localUrl) return;
  try { URL.revokeObjectURL(item.localUrl); } catch { /* adres zaten birakilmis */ }
  item.localUrl = '';
}

// Yazma kutusundaki gorselleri bosaltir. discard: yuklenmis ama bultene baglanmamis dosyalar sunucudan da silinir.
function dropDraftMedia(discard) {
  const list = draft.media;
  draft.media = [];
  for (const item of list) {
    if (item.abort) item.abort.abort();
    freeLocalUrl(item);
    if (discard && item.id && !item.existing) api.deleteMedia(item.id).catch(() => {});
  }
  renderAttachments();
}

function removeAttachment(item) {
  if (submitting) return;
  const i = draft.media.indexOf(item);
  if (i < 0) return;
  draft.media.splice(i, 1);
  if (item.abort) item.abort.abort();
  freeLocalUrl(item);
  // yayinlanmamis yukleme hemen silinir; bagli gorselin dosyasini sunucu bulten kaydedilince siler
  if (item.id && !item.existing) api.deleteMedia(item.id).catch(() => {});
  renderAttachments();
  paintComposerMode();
  if (attachBtn && typeof attachBtn.focus === 'function') attachBtn.focus({ preventScroll: true });
}

function attachmentMeta(item) {
  const size = fmtBytes(item.bytes);
  if (item.status === 'uploading') return `${size} · ${t('Yükleniyor %{p}', 'Uploading {p}%', { p: Math.round((item.progress || 0) * 100) })}`;
  if (item.status === 'error') return item.error || t('Yüklenemedi', 'Upload failed');
  const cleaned = item.meta && item.meta.clean && !item.existing ? ` · ${t('konum ve cihaz bilgisi silindi', 'location and device details removed')}` : '';
  const where = draft.preparedId ? t('Hazır güncellemede', 'In the prepared update') : t('Bültende', 'In the bulletin');
  return `${size} · ${item.existing ? where : t('Yüklendi', 'Uploaded')}${cleaned}`;
}

// Yalniz ilerleme satiri (her ilerleme olayinda liste bastan kurulmaz)
function paintAttachment(item) {
  if (item.metaNode) item.metaNode.textContent = attachmentMeta(item);
  if (item.barNode) item.barNode.value = Math.round((item.progress || 0) * 100);
}

// Ekin kucuk resmi (SPEC-v13 A-6): reddedilen (status 'error') ya da tarayicinin cozemedigi dosyada kirik gorsel
// simgesi yerine notr dosya simgesi; simgenin iki dilli adi var. Doner: { img, file } (ikisi de kutuya eklenir).
export function attachmentThumb(item) {
  const img = el('img.upd-attach-img', { alt: '', hidden: true });
  const file = el('span.upd-attach-file', { role: 'img', 'aria-label': t('Önizlemesi olmayan dosya', 'File without a preview'), hidden: true }, svgIcon('file'));
  const asFile = () => { img.hidden = true; file.hidden = false; };
  img.addEventListener('error', asFile);
  if (item.status === 'error') asFile();
  else if (item.localUrl) { img.src = item.localUrl; img.hidden = false; } else if (item.id) {
    loadMedia(item.id, { preview: !!(item.meta && item.meta.preview) }).then((entry) => { img.src = entry.url; img.hidden = false; }, () => {});
  }
  return { img, file };
}

function renderAttachments() {
  if (!mediaHost) return;
  clear(mediaHost);
  for (const item of draft.media) {
    const { img, file } = attachmentThumb(item);
    item.metaNode = el(`div.upd-attach-meta${item.status === 'error' ? '.is-error' : ''}`, { role: item.status === 'error' ? 'alert' : undefined }, attachmentMeta(item));
    item.barNode = item.status === 'uploading' ? el('progress.upd-attach-bar', { max: '100', 'aria-label': t('Yükleme ilerlemesi: {name}', 'Upload progress: {name}', { name: item.name }) }) : null;
    if (item.barNode) item.barNode.value = Math.round((item.progress || 0) * 100);
    mediaHost.append(el(`div.upd-attach-item${item.status === 'error' ? '.is-error' : ''}`, {},
      el('span.upd-attach-thumb', {}, img, file),
      el('div.upd-attach-main', {},
        el('div.upd-attach-name', { title: item.name }, item.name),
        item.metaNode,
        item.barNode),
      // Kaldir yazmaz sayilmaz: yuklenmis dosyayi siler; baglanti yokken de listeden cikarir (silme sonra supurulur)
      el('button.icon-btn.upd-attach-remove', {
        type: 'button', disabled: submitting, title: t('Kaldır', 'Remove'), 'aria-label': t('Görseli kaldır: {name}', 'Remove image: {name}', { name: item.name }),
        onclick: () => removeAttachment(item),
      }, svgIcon('x'))));
  }
  mediaHost.hidden = !draft.media.length;
}

async function uploadAttachment(item) {
  if (!draft.media.includes(item)) return;
  const signal = item.abort.signal;
  try {
    // SPEC-v12 madde 8: kutu aciksa JPEG ve PNG'den konum ve cihaz bilgisi bayt duzeyinde silinir (yeniden
    // sikistirma yok); kapaliysa dosya bayt bayt aynen gider. Karar dosya eklenirken verilir (item.strip).
    const st = item.strip ? await stripImageFile(item.file) : { blob: item.file, clean: false };
    const body = st.blob;
    // kucuk gorunumu ve olcuyu tarayici uretir (tuval); yuklenen dosyaya dokunulmaz
    const pv = await makePreview(body);
    item.w = pv.w;
    item.h = pv.h;
    const r = await uploadWithRetry(() => uploadMedia(body, {
      name: item.name, w: pv.w, h: pv.h, clean: st.clean, signal,
      onProgress: (p) => { item.progress = p; paintAttachment(item); },
    }), signal);
    item.meta = r.media;
    item.id = r.media.id;
    item.name = r.media.name || item.name;
    if (!draft.media.includes(item)) { api.deleteMedia(item.id).catch(() => {}); return; }
    if (pv.blob) {
      // kucuk gorunum olmadan da olur: kart orijinali kullanir
      try {
        const p = await uploadWithRetry(() => uploadMedia(pv.blob, { of: item.id, signal }), signal);
        if (p && p.preview) item.meta = { ...item.meta, preview: p.preview };
      } catch { /* kucuk gorunum yuklenemedi */ }
    }
    item.progress = 1;
    item.status = 'ready';
  } catch (e) {
    if (e && e.code === 'abort') return;
    item.status = 'error';
    item.error = errorMessage(e);
  }
  if (!draft.media.includes(item)) return;
  renderAttachments();
  paintComposerMode();
}

// Secilen, birakilan ya da yapistirilan dosyalar: tur ve boyut once burada denetlenir, sonra hemen yuklenir
async function addFiles(files) {
  if (!canWrite() || !mediaHost || submitting) return;
  const list = [...(files || [])].filter((f) => f && typeof f === 'object');
  if (!list.length) return;
  // yukleme kuyruga alinmaz: baglanti yokken gorsel eklenmez
  if (!store.connected) { toast(offlineWriteText(), 'error'); return; }
  const max = await mediaMaxBytes();
  for (const file of list) {
    const name = String(file.name || t('görsel', 'image'));
    if (draft.media.length >= BULLETIN_MEDIA_MAX) {
      toast(t('Bir bültene en fazla {n} görsel eklenebilir', 'A bulletin can have at most {n} images', { n: BULLETIN_MEDIA_MAX }), 'error', 5000);
      break;
    }
    if (!MEDIA_MIMES.includes(file.type)) {
      toast(t('"{name}" eklenmedi: yalnız PNG, JPEG, WebP ve GIF görselleri yüklenebilir', '"{name}" was not added: only PNG, JPEG, WebP and GIF images can be uploaded', { name }), 'error', 6000);
      continue;
    }
    if (!(file.size > 0) || file.size > max) {
      toast(t('"{name}" eklenmedi: bir görsel en fazla {max} olabilir', '"{name}" was not added: an image can be at most {max}', { name, max: fmtBytes(max) }), 'error', 6000);
      continue;
    }
    const item = {
      key: `a${++attachSeq}`, file, name, bytes: file.size, mime: file.type, w: 0, h: 0,
      status: 'uploading', progress: 0, id: '', meta: null, localUrl: '', error: '', existing: false, strip: stripPref(),
      abort: typeof AbortController === 'function' ? new AbortController() : { signal: null, abort() {} },
    };
    try { item.localUrl = URL.createObjectURL(file); } catch { item.localUrl = ''; }
    draft.media.push(item);
    uploadChain = uploadChain.then(() => uploadAttachment(item)).catch(() => {});
  }
  renderAttachments();
  paintComposerMode();
}

const dragHasFiles = (e) => !!(e && e.dataTransfer && [...(e.dataTransfer.types || [])].includes('Files'));

// Sira (BM-3): metin, "Kimler gorebilir?", sonra eylem satiri; dugme etiketi gorunurlugu soyler
function buildComposer() {
  composerBox = el('div.upd-composer');
  composerFocus = false;
  mediaHost = null; attachBtn = null; fileInput = null; exifNote = null; stripBox = null; placeHost = null; sourceHost = null;
  prepStrip = null; keepBtn = null; addBox = null;
  if (!canWrite()) { textArea = null; counter = null; visHost = null; submitBtn = null; cancelBtn = null; return composerBox; }
  textArea = markWrite(el('textarea.textarea.upd-text', {
    rows: 1, maxlength: String(BULLETIN_TEXT_MAX),
    placeholder: t('Bülten yazın…', 'Write a bulletin…'),
    'aria-label': t('Bülten metni', 'Bulletin text'),
  }));
  textArea.value = draft.text;
  textArea.addEventListener('input', () => { draft.text = textArea.value; paintCounter(); paintComposerMode(); });
  // kapali kutu odakla acilir; kutunun disina gecen odak (Tab) ya da disariya tiklama bos kutuyu yeniden kapatir
  composerBox.addEventListener('focusin', () => setComposerFocus(true));
  composerBox.addEventListener('focusout', (e) => {
    const next = e && e.relatedTarget;
    if (next && !composerBox.contains(next)) setComposerFocus(false);
  });
  counter = el('span.upd-counter');
  visHost = el('div.upd-vis');
  submitBtn = markWrite(el('button.btn.sm.primary.upd-submit', { type: 'button', onclick: submit }, submitLabel()));
  cancelBtn = el('button.btn.sm.ghost', { type: 'button', onclick: resetDraft }, t('Vazgeç', 'Cancel'));
  // SPEC-v11 karar 11: gorsel ekleme (dosya secici, surukle birak, panodan yapistir)
  mediaHost = el('div.upd-attach', { hidden: true });
  fileInput = el('input.upd-file', { type: 'file', accept: MEDIA_MIMES.join(','), multiple: true, hidden: true, tabindex: '-1', 'aria-hidden': 'true' });
  fileInput.addEventListener('change', () => {
    const files = [...(fileInput.files || [])];
    fileInput.value = '';
    addFiles(files);
  });
  attachBtn = markWrite(el('button.btn.sm.ghost.upd-attach-btn', {
    type: 'button',
    title: t('PNG, JPEG, WebP ya da GIF; bir bültene en fazla {n} görsel. Kutuya sürükleyip bırakabilir ya da panodan yapıştırabilirsiniz.',
      'PNG, JPEG, WebP or GIF; at most {n} images per bulletin. You can also drop files on the box or paste from the clipboard.', { n: BULLETIN_MEDIA_MAX }),
    onclick: () => { if (fileInput && typeof fileInput.click === 'function') fileInput.click(); },
  }, svgIcon('plus'), ` ${t('Görsel ekle', 'Add image')}`));
  exifNote = el('p.upd-muted.upd-exif-note', { hidden: true });
  // SPEC-v12 madde 8: varsayilan acik; bundan sonra eklenen gorsellere uygulanir
  stripBox = el('input.upd-strip-input', { type: 'checkbox', checked: stripPref() });
  stripBox.addEventListener('change', () => { saveStripPref(stripBox.checked); paintExifNote(); });
  const stripLabel = el('label.zm-check.upd-strip', {
    title: t('Fotoğrafın içindeki çekim yeri, tarih ve cihaz bilgisi yüklemeden önce silinir. Görüntü yeniden sıkıştırılmaz. Yalnız JPEG ve PNG.',
      'The location, date and device details inside a photo are removed before upload. The picture is not recompressed. JPEG and PNG only.'),
  }, stripBox, t('Konum ve cihaz bilgisini sil', 'Remove location and device details'));
  composerBox.addEventListener('dragover', (e) => {
    if (!dragHasFiles(e)) return;
    e.preventDefault();
    composerBox.classList.add('is-drop');
  });
  composerBox.addEventListener('dragleave', () => composerBox.classList.remove('is-drop'));
  composerBox.addEventListener('drop', (e) => {
    composerBox.classList.remove('is-drop');
    if (!dragHasFiles(e)) return;
    e.preventDefault();
    addFiles(e.dataTransfer.files);
  });
  // panodaki gorsel (ekran goruntusu): yalniz dosya varsa araya girilir, duz metin yapistirmasi oldugu gibi kalir
  composerBox.addEventListener('paste', (e) => {
    const files = e && e.clipboardData ? [...(e.clipboardData.files || [])].filter((f) => String(f.type || '').startsWith('image/')) : [];
    if (!files.length) return;
    e.preventDefault();
    addFiles(files);
  });
  placeHost = el('div.upd-place.zm-noprint');
  placeSig = '';
  sourceHost = el('div.upd-source', { role: 'group', 'aria-label': t('Haberin kaynağı', 'Source of the news') });
  // SPEC-v16 6 (K-8): paket kipinde kutunun ustunde gorunur serit; kapali kutuda da gorunur (paket kipi kutuyu acik tutar)
  prepStrip = el('p.prep-strip', { role: 'status', hidden: !draft.preparedId },
    svgIcon('edit'), el('span', {}, t('Hazır güncelleme düzenleniyor; kaydetmek yayınlamaz.', 'Editing a prepared update; saving does not publish it.')));
  keepBtn = markWrite(el('button.btn.sm.ghost.prep-keep', {
    type: 'button', onclick: keepAsPrepared, hidden: true,
    title: t('Taslağı yayınlamadan hazır güncellemelere ekler', 'Adds the draft to the prepared updates without publishing it'),
  }, t('Hazır olarak sakla', 'Keep as prepared')));
  // v49 P-13: secmeli ekler kapali tek satirda; gorunurluk ve yayinla dugmesi metnin altinda, kaydirmadan gorunur
  addBox = el('details.upd-add', {}, el('summary.upd-add-sum', {}, t('Ekle: görsel, konum', 'Add: image, location')),
    el('div.upd-add-body', {}, mediaHost, el('div.upd-attach-row', {}, attachBtn, fileInput, stripLabel), exifNote, placeHost));
  addFilled = false;
  composerBox.append(
    prepStrip,
    textArea,
    counter,
    visHost,
    sourceHost,
    addBox,
    el('div.upd-composer-row', {}, el('span.upd-spacer'), cancelBtn, keepBtn, submitBtn),
    el('p.upd-muted.upd-readonly-note', {}, t('Delegeler bülteni yalnız okur; yanıt yazamaz.', 'Delegates can only read the bulletin; they cannot reply.')));
  renderVisPicker();
  paintSource();
  paintCounter();
  renderAttachments();
  paintComposerMode();
  return composerBox;
}

// Kutunun disina tiklama bos kutuyu kapatir (metin ya da duzenleme varsa acik kalir)
function onOutsidePointer(e) {
  if (!composerFocus || !composerBox || !e || !e.target) return;
  if (typeof composerBox.contains === 'function' && composerBox.contains(e.target)) return;
  setComposerFocus(false);
}

function startEdit(b) {
  if (!canWrite() || !textArea || submitting) return;
  // yazma kutusunda bekleyen (yayinlanmamis) yuklemeler duzenlenen bultene tasinmaz
  dropDraftMedia(true);
  draft.editingId = b.id;
  draft.base = b;
  const wasPrepared = !!draft.preparedId;
  draft.preparedId = null; // SPEC-v16 6: bulten duzenlemesi paket kipini kapatir
  draft.preparedAt = 0;
  // R4-6: Hazir guncellemeler bolumundeki "Yazma kutusunda" yongasi hemen kalksin (resetDraft ile ayni olay)
  if (wasPrepared) store.emit('prepared:editing', null);
  draft.text = b.text;
  draft.vis = bulletinVisibility(b.visibility);
  draft.media = attached(b);
  // SPEC-v15 6: duzenlemede bag korunur ("Konumu kaldir" null yollar)
  draft.itemId = typeof b.itemId === 'string' && b.itemId ? b.itemId : null;
  draft.place = draft.itemId ? null : (b.place || null);
  draft.source = bulletinSource(b.source) ? b.source : null;
  paintSource();
  centreItem = null;
  textArea.value = b.text;
  renderAttachments();
  renderVisPicker();
  paintCounter();
  paintComposerMode();
  textArea.focus();
}

async function removeBulletin(b) {
  // SPEC-v14 4.1: sabit bultende onay listenin basindan kalkacagini da soyler
  const question = isPinned(b)
    ? t('Bu sabit bülten silinsin mi? Listenin başından kalkar ve gören tarafların ekranından da silinir.',
      'Delete this pinned bulletin? It leaves the top of the list and disappears from the parties who can see it.')
    : t('Bu bülten silinsin mi? Gören tarafların ekranından da kalkar.', 'Delete this bulletin? It also disappears from the parties who can see it.');
  const ok = await confirmBox(question, { okLabel: t('Sil', 'Delete'), danger: true });
  if (!ok) return;
  const r = await guard(op('bulletin:delete', { id: b.id }), t('Bülten silindi', 'Bulletin deleted'));
  if (r && draft.editingId === b.id) resetDraft();
}

// SPEC-v14 4.1: sabitle / sabitlemeyi kaldir (yalniz Kriz Masasi; taraf gozunde ve sunumda dugme yok). Tavan once
// istemcide sayilir: dolu ise istek gitmeden sunucuyla ayni iki dilli metin. Sonuc toast ile, odak ayni dugmede kalir.
async function pinBulletin(b) {
  if (!canWrite()) return;
  const on = !isPinned(b);
  if (on && (store.raw.bulletins || []).filter(isPinned).length >= BULLETIN_PINNED_MAX) {
    toast(t('En fazla {n} bülten sabitlenebilir; önce birinin sabitlemesini kaldırın', 'At most {n} bulletins can be pinned; unpin one first',
      { n: BULLETIN_PINNED_MAX }), 'error');
    return;
  }
  const focus = { id: b.id, sel: '.upd-pin-btn' };
  pendingFocus = focus;
  const r = await (on
    ? guard(op('bulletin:pin', { id: b.id }), t('Bülten sabitlendi; listenin başında duruyor', 'Bulletin pinned; it stays at the top of the list'))
    : guard(op('bulletin:unpin', { id: b.id }), t('Sabitleme kaldırıldı', 'Bulletin unpinned')));
  // reddedilen istekte akis yeniden kurulmaz; bekleyen odak sonraki bir cizimde odagi calmasin
  if (!r && pendingFocus === focus) pendingFocus = null;
}

function pinButton(b) {
  const on = isPinned(b);
  const text = on ? t('Sabitlemeyi kaldır', 'Unpin') : t('Sabitle', 'Pin');
  return markWrite(el('button.icon-btn.upd-pin-btn', {
    type: 'button', title: text, 'aria-label': text, 'aria-pressed': on ? 'true' : 'false', onclick: () => pinBulletin(b),
  }, svgIcon('pin')));
}

// Bir bulten duzenlenirken gelen hazir metin (tur sonu ozeti, bilanco, rapor) kaybolmasin (inceleme R4-1): duzenleme
// surerken taslaga hicbir sey yazilmaz (SPEC-v15 2), metin burada bekler ve duzenleme bitince kutuya konur. Bekleyen
// birden cok metin birlikte konur (boyut siniri compose'ta).
let pendingCompose = '';
function flushPendingCompose() {
  if (!pendingCompose || draft.editingId || draft.preparedId) return;
  const text = pendingCompose;
  pendingCompose = '';
  compose(text);
}

// Disaridan (catisma raporu, tur karsilastirmasi) gelen metin yazma kutusuna konur; tek tikla yayinlanmaz
function compose(text) {
  if (!store.isAdmin()) return;
  if (store.isViewingAs()) {
    toast(store.isPreviewing && store.isPreviewing() ? t('Bülten yazmak için önce oynatıcıdan çıkın.', 'To write a bulletin, first leave the player.') : t('Bülten yazmak için önce taraf gözüyle bakmayı kapatın.', 'To write a bulletin, first leave the view-as mode.'), 'info');
    return;
  }
  // SPEC-v15 2: tek kural compose-draft.js'te. Duzenleme surerken hicbir sey degismez; kutuda yazi varsa yeni metin
  // sona eklenir; ilistirilmis konum, oge bagi ve gorseller hic silinmez.
  if (textArea) draft.text = textArea.value;
  const merged = mergeComposed(draft, text, BULLETIN_TEXT_MAX);
  if (merged.action === 'blocked') {
    const add = String(text == null ? '' : text).trim();
    if (add) pendingCompose = pendingCompose ? `${pendingCompose}

${add}` : add;
    toast(draft.preparedId
      ? t('Bir hazır güncellemeyi düzenliyorsunuz; kaydedince ya da vazgeçince metin bülten kutusuna taslak olarak konacak.',
        'You are editing a prepared update; when you save or cancel, the text will go into the bulletin box as a draft.')
      : t('Bir bülteni düzenliyorsunuz; düzenlemeyi kaydedince ya da vazgeçince metin bülten kutusuna taslak olarak konacak.',
        'You are editing a bulletin; when you save or cancel the edit, the text will go into the bulletin box as a draft.'), 'info', 7000);
    return;
  }
  if (merged.action === 'none') return;
  const v = merged.text;
  draft.text = v;
  // Aksam birlesmesi: hazir metin (rapor, tur ozeti) gizli ogeleri de sayabilir; secici son secimde ("Herkes") kalmasin,
  // Kriz Masasi gorunurlugu her seferinde bilerek secsin.
  draft.vis = { mode: 'admin', allowedProfiles: [], allowedGroups: [] };
  store.emit('openLeftTab', 'updates');
  if (!textArea) rebuild();
  if (textArea) {
    textArea.value = v;
    renderVisPicker();
    paintCounter();
    paintComposerMode();
    setTimeout(focusText, 30);
  }
  if (merged.action === 'append') {
    toast(merged.truncated
      ? t('Metin taslağın sonuna eklendi ama sığmayan kısmı kesildi; göndermeden önce okuyun.',
        'The text was added to the end of the draft but the part that did not fit was cut; read it before sending.')
      : t('Metin bülten kutusundaki taslağın sonuna eklendi: kimlerin göreceğini seçip gönderin.',
        'The text was added to the end of the draft in the bulletin box: choose who can see it and send it.'), 'info');
    return;
  }
  toast(t('Metin bülten kutusuna kondu: kimlerin göreceğini seçip gönderin.', 'The text is in the bulletin box: choose who can see it and send it.'), 'info');
}

// ---------------------------------------------------------------- akis ve harita listesi

function renderFeed(result) {
  if (!feedBox) return;
  // v19 okundu bilgisi: eski kartlarin izlenmesi ve Kriz Masasi satirlari birakilir (panels/updates-reads.js)
  unwatchReads();
  resetReadHosts();
  clear(feedBox);
  // SPEC-v14 4.1: sabitler ustte, iki grup kendi icinde yeniden eskiye
  const view = store.view();
  const list = orderBulletins(view.bulletins || []);
  paintFeedCount(list.length);
  if (!list.length) {
    feedBox.append(store.isAdmin() && !store.isViewingAs()
      ? emptyBox('bell', t('Henüz bülten yok', 'No bulletins yet'),
        t('Yukarıdaki kutuya yazın, kimlerin göreceğini seçip yayınlayın.', 'Write in the box above, choose who can see it and publish.'))
      : emptyBox('bell', t('Henüz bülten yok', 'No bulletins yet'),
        t('Kriz Masası henüz bülten yayınlamadı.', 'The Crisis Staff has not published a bulletin yet.')));
    return;
  }
  const unread = new Map(result.bulletins.map((b) => [b.id, b.status]));
  const admin = canWrite();
  const shown = list.slice(0, ROWS_SHOWN);
  const hasPinned = shown.some(isPinned);
  let sepDone = false;
  for (const b of shown) {
    const status = unread.get(b.id) || justRead.get(b.id);
    const pinned = isPinned(b);
    const src = bulletinSource(b.source);
    // iki grup da doluyken kucuk ayrac (baslik degil; liste yapisi bozulmaz)
    if (hasPinned && !pinned && !sepDone) {
      sepDone = true;
      feedBox.append(el('div.upd-pin-sep', {}, t('Diğer bültenler', 'Other bulletins')));
    }
    const edited = Number.isFinite(b.updatedAt) && b.updatedAt > (b.createdAt || 0);
    const meta = [fmtTime(b.createdAt || 0)];
    if (edited) meta.push(t('düzenlendi {time}', 'edited {time}', { time: fmtTime(b.updatedAt) }));
    // SPEC-v11: gorseller notun ustunde; yalniz gorselden olusan bultende not paragrafi yok
    const grid = mediaGrid(b);
    feedBox.append(el(`article.upd-bulletin${status ? '.unread' : ''}${grid ? '.has-media' : ''}${pinned ? '.is-pinned' : ''}`, { dataset: { id: b.id } },
      el('div.upd-bulletin-meta', {},
        // renk tek basina isaret degil: yazili "Sabit" yongasi + ust cizgi (base.css)
        pinned ? el('span.upd-pin-chip', {}, svgIcon('pin'), el('span', {}, t('Sabit', 'Pinned'))) : null,
        src ? el(`span.upd-src.src-${src.key}`, {}, pick(src, 'head')) : null,
        status ? el('span.upd-chip', {}, status === 'new' ? t('Yeni', 'New') : t('Güncellendi', 'Updated')) : null,
        el('span', {}, meta.join(' · ')),
        admin ? visTag(b.visibility) : null),
      grid,
      b.text || !grid ? el('p.upd-bulletin-text', {}, linkNodes(b.text)) : null,
      // SPEC-v15 6: gidilecek yer bu gorunumde varsa "Haritada goster"; Kriz Masasinda sarkan bag notu
      placeButton(b, view, showBulletinPlace),
      admin ? staleNote(b, store.raw) : null,
      // v19: Kriz Masasinda "3/4 taraf okudu" ve ayrintisi (gorebilen taraf yoksa bos)
      admin ? readsHost(b) : null,
      admin ? el('div.upd-bulletin-actions', {},
        pinButton(b),
        // SPEC-v16 2.3: disaridan kayitli dugmeler (bulletin-actions.js; kayit yokken bos)
        ...bulletinActionExtras(b, view),
        markWrite(el('button.icon-btn', { type: 'button', title: t('Düzenle', 'Edit'), 'aria-label': t('Düzenle', 'Edit'), onclick: () => startEdit(b) }, svgIcon('edit'))),
        markWrite(el('button.icon-btn.danger', { type: 'button', title: t('Sil', 'Delete'), 'aria-label': t('Sil', 'Delete'), onclick: () => removeBulletin(b) }, svgIcon('trash'))))
        : null));
  }
  if (list.length > ROWS_SHOWN) {
    feedBox.append(el('div.empty.small', {}, t('ve {n} eski bülten daha', 'and {n} older bulletins', { n: list.length - ROWS_SHOWN })));
  }
  // v19: delegede kartlar okundu olcutuyle izlenir (Kriz Masasi ve gozlemcide hicbir sey yapmaz)
  watchReads(feedBox, shown);
  restorePinFocus();
  markOpened(false); // v19 bildirim kolu: bildirimden acilan bulten
}

// Akis bastan kuruldugu icin basilan dugme yok olur; klavye kullanicisi kart yer degistirse de ayni dugmede kalir
function restorePinFocus() {
  const want = pendingFocus;
  if (!want || !feedBox) return;
  const card = Array.from(feedBox.children).find((n) => n.dataset && n.dataset.id === want.id);
  const btn = card && typeof card.querySelector === 'function' ? card.querySelector(want.sel) : null;
  if (!btn) return;
  pendingFocus = null;
  if (typeof btn.focus === 'function') btn.focus({ preventScroll: true });
}

// Ortak bos durum kalibi (BM-17): ui.js emptyState; sessiz ikon, tek satir baslik, tek satir aciklama
function emptyBox(icon, title, text) {
  return emptyState(svgIcon(icon), title, text);
}

function paintFeedCount(n) {
  if (!feedCount) return;
  feedCount.hidden = !n;
  feedCount.textContent = String(n || '');
}

// Panel basligi alti tek satir ozet (BM-11): "2 okunmamis bulten · haritada 5 yenilik"; ikinci parca tiklaninca
// "Haritadaki yenilikler" bolumune kaydirir
function paintSummary(result) {
  if (!sumLine) return;
  clear(sumLine);
  const b = result.bulletins.length;
  const p = result.map.filter((x) => x.kind === 'pact').length;
  const m = result.map.length - p;
  if (!b && !m && !p) {
    sumLine.append(el('span', {}, t('Okunmamış bir şey yok', 'Nothing unread')));
    return;
  }
  const parts = [];
  if (b) parts.push(el('span', {}, t('{n} okunmamış bülten', b === 1 ? '{n} unread bulletin' : '{n} unread bulletins', { n: b })));
  const link = (title, text) => parts.push(el('button.upd-sum-link', {
    type: 'button', title, onclick: () => { if (mapSection && typeof mapSection.scrollIntoView === 'function') mapSection.scrollIntoView({ block: 'start', behavior: 'smooth' }); },
  }, text));
  if (p) link(t('Yeni anlaşma ve kararlara git', 'Go to the new agreements and decisions'), t('{n} anlaşma ya da karar', p === 1 ? '{n} agreement or decision' : '{n} agreements or decisions', { n: p }));
  if (m) link(t('Haritadaki yeniliklere git', 'Go to what is new on the map'), t('haritada {n} yenilik', '{n} new on the map', { n: m }));
  parts.forEach((node, i) => { if (i) sumLine.append(el('span', {}, ' · ')); sumLine.append(node); });
}

const placeName = (code) => (deps.countries && typeof deps.countries.getCountryName === 'function' ? deps.countries.getCountryName(code) : '') || code;
function rowName(row) {
  if (row.name) return row.name;
  if (row.kind === 'pact') {
    const p = pactsOf(liveView()).find((x) => x.id === row.id);
    return p && pactsUi ? pactsUi.pactLine(p) : t('Anlaşma ya da karar', 'Agreement or decision');
  }
  if (row.kind === 'countries') {
    const n = row.ids.length;
    return row.ids.every(isProvinceCode) ? t('{n} il', '{n} provinces', { n }) : row.ids.some(isProvinceCode) ? t('{n} ülke ve il', '{n} countries and provinces', { n }) : t('{n} ülke', '{n} countries', { n });
  }
  return row.kind === 'country' ? placeName(row.id) : t('Adsız öğe', 'Untitled item');
}
// Toplu satirin ikinci satiri: ilk uc ad ve kalan sayi
const NAMES = 3;
const groupNames = (ids) => ids.slice(0, NAMES).map(placeName).join(', ') + (ids.length > NAMES ? ` +${ids.length - NAMES}` : '');

const STATUS_TEXT = {
  new: () => t('Yeni', 'New'),
  changed: () => t('Değişti', 'Changed'),
  gone: () => t('Artık görünmüyor', 'No longer visible'),
};

// "Haritada goster": oge ya da ulkeye gider, ogede isaretci birkac saniye hafifce vurgulanir (renksiz)
function showOnMap(row) {
  markKeys(row.keys || [row.key]);
  if (row.kind === 'pact') { if (pactsUi) pactsUi.openPacts(); return; }
  if (row.kind === 'countries') {
    store.emit('map:reveal'); // telefonda panel kapanir
    import('../homeview.js').then((m) => m.showCountries(row.ids, { always: true })).catch(() => { /* sayfa yenilenmeli; liste calisir */ });
    return;
  }
  if (row.kind === 'country') {
    if (deps.countries && typeof deps.countries.focusCountry === 'function') deps.countries.focusCountry(row.id);
    return;
  }
  const render = deps.render;
  if (!render || typeof render.focusItem !== 'function') return;
  render.focusItem(row.id);
  if (typeof render.pulseItem !== 'function') return;
  const map = getMap();
  let done = false;
  const pulse = () => {
    if (done) return;
    done = true;
    setTimeout(() => render.pulseItem(row.id), 60); // ayiklama (cullNow) once cizsin
  };
  if (map && typeof map.once === 'function') map.once('moveend', pulse);
  setTimeout(pulse, 1300);
}

function renderMapList(result) {
  if (!mapBox) return;
  clear(mapBox);
  if (mapTitle) mapTitle.textContent = result.map.some((x) => x.kind === 'pact') ? t('Yenilikler', 'What is new') : t('Haritadaki yenilikler', 'New on the map');
  if (mapCount) {
    mapCount.hidden = !result.map.length;
    mapCount.textContent = String(result.map.length);
  }
  if (!result.map.length) {
    mapBox.append(emptyBox('map', t('Her şey görüldü', 'All caught up'),
      t('Son bakışınızdan beri haritada yeni bir şey yok.', 'Nothing new on the map since your last look.')));
    return;
  }
  if (!pactsUi && result.map.some((x) => x.kind === 'pact')) import('../pacts-panel.js').then((m) => { pactsUi = m; scheduleRender(); }, () => { /* sayfa yenilenmeli; satir adsiz durur */ });
  for (const row of result.map.slice(0, ROWS_SHOWN)) {
    const pact = row.kind === 'pact';
    const kind = pact ? t('Anlaşma ya da karar', 'Agreement or decision') : row.kind === 'countries' ? groupNames(row.ids) : row.kind === 'country' ? (isProvinceCode(row.id) ? t('İl', 'Province') : t('Ülke', 'Country')) : t('Öğe', 'Item');
    mapBox.append(el(`div.upd-row.upd-${row.status}${pact ? '.upd-pact' : ''}`, {},
      el('div.upd-row-main', {},
        el('div.upd-row-name', { title: rowName(row) }, rowName(row)),
        el('div.upd-row-meta', {},
          el('span.upd-chip', {}, STATUS_TEXT[row.status]()),
          ` ${kind}${row.stamp ? ` · ${fmtTime(row.stamp)}` : ''}`)),
      row.status === 'gone' ? null : el('button.btn.sm.ghost', { type: 'button', onclick: () => showOnMap(row) }, pact ? t('Göster', 'Show') : t('Haritada göster', 'Show on map'))));
  }
  if (result.map.length > ROWS_SHOWN) {
    mapBox.append(el('div.empty.small', {}, t('ve {n} satır daha', 'and {n} more rows', { n: result.map.length - ROWS_SHOWN })));
  }
}

// Panel baska sekme acikken gizlidir (main.js selectTab pane.hidden)
function paneHidden() {
  return !!(root && (root.hidden || (typeof root.closest === 'function' && root.closest('[hidden]'))));
}

// Akis ile Dunya bolumunun sirasi (D-08; yalniz delege ve gozlemci). Okunmamis bulten varsa akis uste gecer; hepsi okununca eski sira,
// ama ancak panel kapanip acilinca (okurken hicbir sey yer degistirmez). Akis zaten ekrandaysa yeni bulten orada gorunur, tasinmaz.
function placeFeed(result) {
  if (!feedSection) return;
  const hidden = paneHidden() || document.body.classList.contains('left-collapsed');
  const free = hidden || away;
  away = hidden;
  if (free) justRead.clear();
  const top = root.dataset.bulletinFirst === '1';
  const want = !store.isAdmin() && result.bulletins.length > 0;
  if (want === top || (!free && (!want || feedOnScreen()))) return;
  if (want) root.dataset.bulletinFirst = '1'; else delete root.dataset.bulletinFirst;
  const world = root.querySelector('.wld-section');
  if (!world || world.parentNode !== root) return; // bolum henuz yok: world-panel.js dogru yere ekler
  // SPEC-v44: Dunya'nin altindaki bolumler (anlasmalar) onunla birlikte kalir
  if (want) root.insertBefore(feedSection, world); else { const folds = root.querySelectorAll('.upd-fold'); root.insertBefore(feedSection, (folds[folds.length - 1] || world).nextSibling); }
}
function feedOnScreen() {
  if (typeof feedSection.getBoundingClientRect !== 'function') return false;
  return feedSection.getBoundingClientRect().top < root.getBoundingClientRect().bottom - 120;
}

// Akistaki ve yazma kutusundaki gorseller disindaki blob adresleri birakilir (bulten silindi, gorunmez oldu)
function releaseGoneMedia() {
  const live = new Set();
  for (const b of store.view().bulletins || []) for (const m of Array.isArray(b.media) ? b.media : []) live.add(m.id);
  for (const m of draft.media) if (m.id) live.add(m.id);
  retainMedia(live);
}

function render() {
  renderPending = false;
  if (!root || !store.raw.session || !store.raw.me) return;
  if (store.isPresenting()) return; // sunum kipinde sol panel yok; okundu kaydi degismez
  let s = ensureSeen();
  const noted = notePacts(s, store.isOtherEye() ? store.raw : liveView());
  if (noted !== s) { seen = (seenFor && saveSeenMerged(seenFor, s, noted)) || noted; s = seen; }
  lastResult = computeUpdates(liveView(), s, { gone: !store.isOtherEye() });
  placeFeed(lastResult);
  // genel.md G-5: panel gizliyken (baska sekme acik) 300 satirlik akis ve liste bastan kurulmaz. Sekme rozeti her
  // degisiklikte guncel kalir; cizim sekme acilinca ('leftTab') bir kez yapilir.
  if (paneHidden()) {
    dirtyWhileHidden = true;
    paintBadge(lastResult.count);
    return;
  }
  dirtyWhileHidden = false;
  paintPlace(); // bagli ogenin adi, varligi ve gorunurlugu degismis olabilir (uyari satiri)
  renderFeed(lastResult);
  releaseGoneMedia();
  renderMapList(lastResult);
  paintSummary(lastResult);
  if (markBtn) markBtn.disabled = !lastResult.count;
  paintBadge(lastResult.count);
  syncOffline();
}

function scheduleRender() {
  if (renderPending) return;
  renderPending = true;
  setTimeout(render, 40);
}

function syncOffline() {
  syncOfflineControls(root, store.connected);
}

// Yeni bulten bildirimi: kisa, kendiliginden kapanan, odak calmayan (ui.toast role="status"). Ilk durumda, taraf
// gozuyle bakarken ve sunumda yok.
// v19 bildirim kolu: ayni an 'bulletin:fresh' yayilir; ses, titresim ve sistem bildirimi notify.js'te. logBy yamadaki
// gunluk satirlarinin yazarlari (yalniz Kriz Masasina gelir; kendi baska sekmesinden gelen bultende ses yok).
function notifyNewBulletins(d) {
  const list = liveView().bulletins || [];
  const next = new Map(list.map((b) => [b.id, b.updatedAt]));
  const fresh = [];
  if (known && !store.isOtherEye() && !store.isPresenting()) {
    for (const b of list) {
      if (known.has(b.id) || mine.has(b.id)) continue;
      // GR-8: yalniz gorselden olusan iki bultenin metni (bos) esittir; ilk gorsel kimligi de eslesmeli
      const media0 = Array.isArray(b.media) && b.media[0] ? b.media[0].id : '';
      const own = publishing.find((p) => !p.id && p.text === sameText(b.text) && (p.media0 || '') === media0);
      if (own) {
        // kendi yayini: bildirim yok, okunmus sayilir (ack gelince submit ayni isi yineler)
        own.id = b.id;
        mine.add(b.id);
        markKeys([`b:${b.id}`]);
        continue;
      }
      // metni olmayan bultende "Yeni bülten: 2 görsel" (mediabox.js bulletinToastText)
      toast(bulletinToastText(b, TOAST_CHARS), 'info', 5000);
      fresh.push({ id: b.id });
    }
  }
  known = next;
  if (fresh.length) store.emit('bulletin:fresh', { bulletins: fresh, logBy: d && Array.isArray(d.logBy) ? d.logBy : null });
}

// v19 bildirim kolu: sistem bildirimine tiklaninca (notify.js 'bulletin:open') Gelismeler acilir, bulten one gelir.
// Bulten artik gorunmuyorsa yalniz sekme acilir.
// Akis her yamada bastan kurulur: vurgu suresince sonraki cizim de karti isaretler ve (odak sayfaya dustuyse) odagi
// yeni karta verir (restorePinFocus ile ayni kaygi).
const OPEN_FLASH_MS = 1800;
let openFocus = null; // { id, until }

function markOpened(scroll) {
  const want = openFocus;
  if (!want || !feedBox) return;
  if (Date.now() > want.until) { openFocus = null; return; }
  const card = Array.from(feedBox.children).find((n) => n.dataset && n.dataset.id === want.id);
  if (!card) return;
  card.setAttribute('tabindex', '-1');
  card.classList.add('upd-flash');
  const active = typeof document !== 'undefined' ? document.activeElement : null;
  const lost = scroll || !active || active === document.body || (typeof active.isConnected === 'boolean' && !active.isConnected);
  if (!lost) return; // kullanici bu arada baska bir yere gecti: odak ve kaydirma onundur
  if (typeof card.scrollIntoView === 'function') card.scrollIntoView({ block: 'nearest' });
  if (typeof card.focus === 'function') card.focus({ preventScroll: true });
}

function openBulletin(id) {
  if (!root || typeof id !== 'string' || !id || store.isPresenting()) return;
  store.emit('openLeftTab', 'updates');
  openFocus = { id, until: Date.now() + OPEN_FLASH_MS };
  setTimeout(() => {
    if (paneHidden()) return;
    render();
    markOpened(true);
    setTimeout(() => {
      const card = feedBox ? Array.from(feedBox.children).find((n) => n.dataset && n.dataset.id === id) : null;
      if (card) card.classList.remove('upd-flash');
      if (openFocus && openFocus.id === id) openFocus = null;
    }, OPEN_FLASH_MS);
  }, 0);
}

function rebuild() {
  if (!root) return;
  clear(root);
  delete root.dataset.bulletinFirst;
  away = true;
  markBtn = el('button.btn.sm.ghost', { type: 'button', onclick: markAll }, svgIcon('check'), ` ${t('Tümünü okundu say', 'Mark all as read')}`);
  feedBox = el('div.upd-feed');
  mapBox = el('div.upd-list');
  mapCount = el('span.hist-count', { hidden: true });
  feedCount = el('span.hist-count', { hidden: true });
  sumLine = el('p.zm-pane-sub.upd-summary');
  // iki basamak (BM-8): panel basligi + ozet satiri, altinda bolum etiketleri
  mapSection = el('section.hist-section.upd-section.upd-map-section', {},
    el('div.hist-head', {}, el('h4.pane-title.zm-sec-label', {}, mapTitle = el('span', {}, t('Haritadaki yenilikler', 'New on the map')), mapCount)),
    mapBox);
  // SPEC-v16 6: Bulten bolumunden sonra "Hazir guncellemeler" (panels/prepared.js; null donerse hicbir sey eklenmez)
  const prepared = buildPreparedSection();
  root.append(
    el('div.pane-head.zm-pane-head.upd-head', {},
      el('h3.pane-title', {}, t('Gelişmeler', 'Updates')),
      // v24: bantta tek eylem; "Tumunu okundu say" akisin basliginda. Delegede yazma dugmesi yok
      canWrite() ? el('div.zm-pane-actions', {}, writeBtn()) : null,
      sumLine),
    feedSection = el('section.hist-section.upd-section.upd-feed-section', {},
      el('div.hist-head', {}, bulletinLabel = el('h4.pane-title.zm-sec-label', { tabindex: '-1' }, t('Bülten', 'Bulletin'), feedCount), markBtn),
      buildComposer(),
      feedBox),
    ...(prepared ? [prepared] : []),
    mapSection);
  render();
}

// Banttaki "+ Bulten": yazma kutusunu odaklar (odak kutuyu acar); yazmaz, baglanti yokken de acik kalir
function writeBtn() {
  return el('button.btn.sm.primary', {
    type: 'button', title: t('Bülten yaz', 'Write a bulletin'), 'aria-label': t('Bülten yaz', 'Write a bulletin'),
    onclick: () => { if (textArea) { root.scrollTop = 0; textArea.focus(); } },
  }, svgIcon('plus'), ` ${t('Bülten', 'Bulletin')}`);
}

async function loadDeps() {
  const [r, c] = await Promise.allSettled([import('../render.js'), import('../countries.js')]);
  deps = {
    render: r.status === 'fulfilled' ? r.value : null,
    countries: c.status === 'fulfilled' ? c.value : null,
  };
  scheduleRender();
}

export function init() {
  root = document.getElementById('panel-updates');
  if (!root) return;
  // SPEC-v16 6: Hazir guncellemeler bolumu yazma kutusunu bu kancalarla kullanir (draft.preparedId kipi)
  bindPreparedComposer({
    editPrepared: startEditPrepared,
    editingId: () => draft.preparedId,
    // v16 duzeltme R4-1: bekci yalniz ayar kaydi kutunun basladigi surumden gittiyse tazelenir (from). Kutu daha eski bir
    // surumdeyse (arada baska sekme notu degistirdi) eski kalir; sonraki kayit "baska sekmede degisti" der.
    touch: (id, at, from) => {
      if (draft.preparedId !== id || !Number.isFinite(at)) return;
      if (from !== undefined && from !== draft.preparedAt) return;
      draft.preparedAt = at;
    },
    reset: () => { if (draft.preparedId) resetDraft(); },
    orphan: orphanPrepared,
    ownPublish,
  });
  pactsWere = pactsOf(store.raw);
  rebuild();
  initReads({ paneHidden, onRead: markReadOnScreen });
  // telefonda ve dar ekranda panel sekme degismeden de kapanir (body.left-collapsed)
  if (typeof MutationObserver === 'function') {
    new MutationObserver(() => {
      if (document.body.classList.contains('left-collapsed')) away = true;
      else if (away && !paneHidden()) scheduleRender();
    }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  }
  if (typeof document.addEventListener === 'function') document.addEventListener('pointerdown', onOutsidePointer, true);
  store.on('change', (d) => {
    if (!store.raw.session || !store.raw.me) return;
    if (!d || d.full || d.bulletins) { notifyNewBulletins(d); followEdited(); }
    // v19: okundu yamasi (yalniz Kriz Masasina, meta) akisi bastan kurmaz; cizili satirlar yerinde tazelenir
    if (d && d.bulletinReads && canWrite()) paintAllReads(store.view().bulletins || []);
    // kayit saati ve cevrimici yamasi listeyi degistirmez
    if (d && d.meta && !d.bulletins) return;
    const pacts = d && !d.full && d.session ? pactChanges(pactsWere, pactsOf(store.raw)) : [];
    pactsWere = pactsOf(store.raw);
    // SPEC-v46 AR-22: masanin bu sekmede yaptigi degisiklik ona haber degildir
    if (d && !d.full && store.ownOps > 0 && canWrite() && d.logBy && d.logBy.every((by) => by === store.raw.me.id)) markKeys([...[...d.items.upsert, ...(d.items.remove || [])].map((id) => `i:${id}`), ...[...d.countries.upsert, ...(d.countries.remove || [])].map((code) => `c:${code}`), ...pacts]);
    const links = partyLinkSig(store.raw.factions);
    const relinked = links !== visLinks; // v24: girisin karti degisti, taraf satirlari yeniden kurulur
    visLinks = links;
    if (d && (d.profiles || d.groups || (d.war && relinked)) && visHost && canWrite()) renderVisPicker();
    else if (d && d.war && canWrite()) paintVisNote(); // v24: girisin tarafi degisince "N tarafa yayinla" sayisi
    scheduleRender();
  });
  store.on('viewAs', () => { known = null; rebuild(); notifyNewBulletins(); });
  store.on('leftTabsBuilt', () => paintBadge(lastResult.count));
  // genel.md G-5: gizliyken ertelenen cizim sekme acilinca yapilir
  // SPEC-v40 5: panel kapanip acildiysa bolum sirasi da o an yenilenir (justRead yongalari kalkar)
  store.on('leftTab', (key) => {
    if (key !== 'updates') away = true;
    else if (dirtyWhileHidden || away) render();
  });
  store.on('connection', syncOffline);
  store.on('bulletin:compose', compose);
  // SPEC-v15 6: sag tik / uzun basis "Bultene ilistir"; secim degisince "Secili ogeyi bagla" dugmesi tazelenir
  store.on('bulletin:attach', attachToDraft);
  store.on('bulletin:open', openBulletin); // v19 bildirim kolu
  store.on('selection', () => paintPlace());
  // SPEC-v14 4.1: ayni profil iki sekmede acikken okundu kaydi oteki sekmeden tasinir (storage olayi yazan sekmede
  // tetiklenmez, dongu yok). sessionStorage'a dusen kayitta olay sekmeler arasi gelmez; o durumda bugunku davranis.
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('storage', (e) => {
      if (!e || !seenFor || e.key !== seenFor) return;
      const rec = loadSeen(seenFor);
      if (rec) { seen = rec; scheduleRender(); }
    });
  }
  store.on('countriesLoaded', scheduleRender);
  loadDeps();
}

export { init as initUpdatesPanel };
