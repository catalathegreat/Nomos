// Zorby Map: kurgusal Model BM kriz haritasi. Acilis gorunumu ve kayitli gorunumler (SPEC-v15 5).
// Sag altta harita denetimi (.zm-views-ctl): "Benim bolgem" (acilis gorunumu atanmis delege ve gozlemci, Kriz Masasi o
// tarafin gozuyle bakarken) ve Kriz Masasina "Kayitli gorunumler" menusu. Sunumda denetim gizli, 1-9 tuslari ilk dokuz
// kayitli gorunume gider. Taraflar paneline iki kanca: homeViewMenuItems (satir menusu) ve homeViewDetailRow (ayrinti).
// Haritadan konum okuma viewFromMap, haritayi bir yere goturme goToView (public/js/mapview.js; hareket azaltmada ucus
// yok). Kayitli gorunumler yalniz Kriz Masasinin store.raw.session.views listesinde gelir (delegeye hic gitmez).
import { store } from './store.js';
import { el, clear, toast, modal, guard } from './ui.js';
import { op } from './api.js';
import {
  svgIcon, popupMenu, closePopupMenu, promptText, textInput, getMap, isNarrowMap, markHomeApplied, initialViewArgs, fitContent, openingOnContent,
} from './map.js';
import { countriesReady, countryFocusBounds } from './countries.js';
import { tightBox, boxOnScreen, mainlandOf } from './view-copy.js';
import { offlineMenuItem, markWrite, syncOfflineControls } from './offline.js';
import { viewFromMap, goToView, prefersReducedMotion } from './mapview.js';
import { parseView, viewSig, homeTargetView, chooseInitialView, viewsListSig, presentViewIndex, VIEWS_MAX, VIEW_NAME_MAX } from '/shared/views.js';
import { t, pick, getLang } from '/shared/i18n.js';

const nameOf = (p) => pick(p, 'displayName') || (p && p.username) || '';
const privacyNote = () => t('Delege bu konumu görür; gizli bir öğeyi ele vermeyen bir yer seçin.',
  'The delegate sees this location; pick a place that does not give away a hidden item.');
const limitText = () => t(`En fazla ${VIEWS_MAX} görünüm kaydedilebilir; önce birini silin`, `At most ${VIEWS_MAX} views can be saved; delete one first`);
const emptyListText = () => t('Henüz kayıtlı görünüm yok.', 'No saved views yet.');
const viewsList = () => {
  const list = store.raw && store.raw.session && store.raw.session.views;
  return Array.isArray(list) ? list.filter((v) => v && typeof v.id === 'string' && parseView(v)) : [];
};
const fmtZoom = (z) => Number(z).toLocaleString(getLang() === 'en' ? 'en-GB' : 'tr-TR');

let mapRef = null; // initHomeView(ctx) haritasi
const mapOf = () => mapRef || getMap();
let root = null;
let homeBtn = null;
let viewsBtn = null;
let live = null;
let menu = null; // acik kayitli gorunum menusu ({ close, node })
let manage = null; // acik "Gorunumleri yonet" penceresi ({ list, close })
let lastViewsSig = '';
let lastMeHomeSig = '';

function announce(text) {
  if (!live) return;
  live.textContent = '';
  setTimeout(() => { if (live) live.textContent = text; }, 30);
}

// Bakan profilin (delege, gozlemci ya da Kriz Masasinin gozuyle baktigi taraf) acilis gorunumu; sunumda yok
function viewerHome() {
  if (store.isPresenting()) return null;
  const viewer = store.view().viewer;
  if (!viewer || viewer.role === 'admin') return null;
  return parseView(viewer.homeView);
}

function sync() {
  if (!root) return;
  homeBtn.hidden = !viewerHome();
  viewsBtn.hidden = !(store.isAdmin() && !store.isPresenting());
  root.hidden = homeBtn.hidden && viewsBtn.hidden;
  if (viewsBtn.hidden && menu && menu.node.isConnected) closePopupMenu();
}

function goHome() {
  const hv = viewerHome();
  if (!hv) return;
  goToView(mapOf(), homeTargetView(hv, isNarrowMap()));
  // delegenin kendi acilisi: yenileyince yeniden atlanmasin (Kriz Masasinin taraf gozu kayda dokunmaz)
  if (!store.isViewingAs()) markHomeApplied(viewSig(hv));
  store.emit('map:reveal');
  announce(t('Açılış görünümüne gidildi', 'Moved to the opening view'));
}

// ---------------------------------------------------------------- komitenin ulkeleri (v49 P-8)

// Ulkenin ya da haritada dogan devletin kutusu [bati, guney, dogu, kuzey]; sinirlar inmediyse ya da gorunmuyorsa null
function countryBox(id) {
  const it = store.view().itemsById.get(id);
  if (it) return tightBox([mainlandOf(it.geometry)]);
  const b = /^[A-Z]{3}(-|$)/.test(id) && countriesReady() ? countryFocusBounds(id) : null;
  return b ? [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()] : null;
}
// Izleyicinin durumunu gordugu ulkeler
const seenCountries = () => Object.keys(store.view().govs || {}).map(countryBox).filter(Boolean);

// Ulkeler ekranda degilse haritayi onlara goturur ("Ülkeleri kur" bitince, "Birlik koy"a basinca); always: ekranda olsalar da (istenen
// "Haritada göster"). Doner: gidildi mi
export function showCountries(ids, { always = false } = {}) {
  const map = mapOf();
  const boxes = ids.map(countryBox).filter(Boolean);
  if (!map || !boxes.length) return false;
  const v = map.getBounds();
  const view = [v.getWest(), v.getSouth(), v.getEast(), v.getNorth()];
  if (!always && boxes.every((b) => boxOnScreen(b, view))) return false;
  const b = tightBox(boxes);
  const to = [[b[1], b[0]], [b[3], b[2]]];
  if (prefersReducedMotion()) map.fitBounds(to, { padding: [40, 40], maxZoom: 7, animate: false });
  else map.flyToBounds(to, { padding: [40, 40], maxZoom: 7, duration: 0.8 });
  return true;
}

// SPEC-v25 8.4 (0, Home): atanmis acilis gorunumu; yoksa komitenin acilis gorunumu, o da yoksa haritanin varsayilani (kayitli son
// gezinme sayilmaz). Doner: gidildi mi
export function goOpeningView() {
  if (store.isPresenting()) return false;
  if (viewerHome()) { goHome(); return true; }
  const raw = store.raw || {};
  const args = initialViewArgs({ sessionId: raw.session && raw.session.id, me: raw.me, settings: (raw.session && raw.session.settings) || {}, narrow: isNarrowMap(), read: () => null });
  const open = chooseInitialView({ ...args, homeView: null });
  // v49 P-8: ayarlanmis bir acilis yoksa ilk acilisla ayni: izleyicinin gordukleri
  if (!(open.source === 'default' && fitContent(seenCountries(), { fly: true })) && !goToView(mapOf(), open)) return false;
  store.emit('map:reveal');
  announce(t('Açılış görünümüne gidildi', 'Moved to the opening view'));
  return true;
}

function goSaved(v) {
  if (!goToView(mapOf(), v)) return;
  store.emit('map:reveal');
  announce(t('{name} görünümüne gidildi', 'Moved to the view {name}', { name: v.name }));
}

// ---------------------------------------------------------------- kayitli gorunumler menusu

// SPEC-v16 4: menuye disaridan satir saglayan kayit noktasi. fn(list) popupMenu satir dizisi doner (list: gecerli
// kayitli gorunumler); hata firlatan saglayici yutulur, menu yine acilir.
const menuRowProviders = [];
export function registerViewsMenuRows(fn) {
  if (typeof fn === 'function') menuRowProviders.push(fn);
}
export function viewsMenuExtras(list) {
  const out = [];
  for (const fn of menuRowProviders) {
    try {
      const rows = fn(list);
      if (Array.isArray(rows)) out.push(...rows.filter(Boolean));
    } catch (e) { console.error('[gorunumler] menu saglayicisi hata verdi', e); }
  }
  return out;
}

function menuItems() {
  const list = viewsList();
  const items = [];
  if (!list.length) items.push({ note: emptyListText() });
  // uzun ad menude kesilir (views.css); tam ad title'da (inceleme R3-10)
  list.forEach((v, i) => items.push({ label: v.name, title: v.name, icon: 'bookmark', hint: i < 9 ? String(i + 1) : '', onClick: () => goSaved(v) }));
  // SPEC-v16 4: disaridan kayitli satirlar (kol B "Sunuma gonder"; kayit yokken bos)
  items.push(...viewsMenuExtras(list));
  // taraf gozuyle bakarken yalniz gezilir; kaydetme ve yonetme Kriz Masasinin kendi gorunumunde
  if (store.canAuthor()) {
    const full = list.length >= VIEWS_MAX;
    items.push({ sep: true });
    items.push(offlineMenuItem({
      label: t('Bu görünümü kaydet…', 'Save this view…'), icon: 'plus', disabled: full, title: full ? limitText() : undefined,
      onClick: () => saveCurrent(),
    }, store.connected));
    items.push({ label: t('Görünümleri yönet…', 'Manage views…'), icon: 'edit', onClick: () => openManage() });
  }
  return items;
}

function openMenu() {
  menu = popupMenu(viewsBtn, menuItems(), { align: 'right', className: 'views-menu' });
}

async function saveCurrent() {
  const name = await promptText(t('Bu görünümü kaydet', 'Save this view'), {
    label: t('Görünüm adı', 'View name'), max: VIEW_NAME_MAX, okLabel: t('Kaydet', 'Save'),
    emptyError: t('Bir ad girin.', 'Enter a name.'),
  });
  if (name === null) return;
  const view = viewFromMap(mapOf());
  if (!view) return;
  await guard(op('view:save', { name, view }), t('Görünüm kaydedildi', 'View saved'));
}

// ---------------------------------------------------------------- "Gorunumleri yonet" penceresi

function buildManageRows() {
  if (!manage) return;
  const box = manage.list;
  // yeniden kurulurken (baska sekme listeyi degistirdi) yazilmakta olan ad ve odak korunur
  const drafts = new Map();
  for (const input of box.querySelectorAll('input[data-view-id]')) {
    if (input.value !== input.dataset.orig) drafts.set(input.dataset.viewId, input.value);
  }
  const active = document.activeElement;
  const focusKey = active && box.contains(active) && active.dataset ? active.dataset.viewKey : '';
  clear(box);
  const list = viewsList();
  if (!list.length) box.append(el('p.muted.views-empty', {}, emptyListText()));
  list.forEach((v, i) => {
    const name = textInput({ value: drafts.has(v.id) ? drafts.get(v.id) : v.name, max: VIEW_NAME_MAX, placeholder: t('Görünüm adı', 'View name') });
    const input = markWrite(name.input);
    input.dataset.viewId = v.id;
    input.dataset.orig = v.name;
    input.dataset.viewKey = `${v.id}:name`;
    let busy = false;
    const commit = async () => {
      const val = input.value.trim();
      if (busy || val === v.name) return;
      if (!val) { input.value = v.name; toast(t('Görünüm adı boş olamaz', 'The view name cannot be empty'), 'error'); return; }
      busy = true;
      try { await guard(op('view:update', { id: v.id, name: val }), t('Görünüm adı değişti', 'View renamed')); } finally { busy = false; }
    };
    input.addEventListener('change', commit);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); commit(); } });
    const btn = (key, cls, text, onclick, extra = {}) => el(`button.btn.sm${cls}`, { type: 'button', dataset: { viewKey: `${v.id}:${key}` }, onclick, ...extra }, text);
    const go = btn('go', '', t('Git', 'Go'), () => { if (manage && manage.close) manage.close(null); goSaved(v); });
    const here = markWrite(btn('here', '', t('Konumu şimdiki görünüm yap', 'Use the current view as its location'), () => {
      const view = viewFromMap(mapOf());
      if (view) guard(op('view:update', { id: v.id, view }), t('Görünümün konumu güncellendi', 'The view location was updated'));
    }));
    const del = markWrite(btn('del', '.danger', t('Sil', 'Delete'), () => guard(op('view:delete', { id: v.id }), t('Görünüm silindi', 'View deleted')),
      { 'aria-label': t('{name} görünümünü sil', 'Delete the view {name}', { name: v.name }) }));
    box.append(el('div.views-row', { role: 'group', 'aria-label': v.name },
      el('span.views-num', { 'aria-hidden': 'true' }, i < 9 ? String(i + 1) : ''),
      name.node,
      el('div.views-actions', {}, go, here, del)));
  });
  syncOfflineControls(box, store.connected);
  if (focusKey) {
    const back = box.querySelectorAll('[data-view-key]');
    const target = [...back].find((n) => n.dataset.viewKey === focusKey);
    try { (target || manage.box).focus({ preventScroll: true }); } catch { /* odak verilemedi */ }
  }
}

function openManage() {
  if (manage) return;
  const list = el('div.views-list');
  const body = el('div.views-manage', {},
    el('p.muted.small', {}, t('Sıra kayıt sırasıdır; sunumda ilk dokuzu 1-9 tuşlarıyla açılır.', 'Views keep the order they were saved in; while presenting, keys 1-9 open the first nine.')),
    list);
  manage = { list, close: null, box: null };
  buildManageRows();
  modal({
    title: t('Görünümleri yönet', 'Manage views'),
    body,
    autoFocusInput: false,
    onOpen: (ctx) => { if (manage) { manage.close = ctx.close; manage.box = ctx.box; } },
  }).then(() => { manage = null; });
}

// ---------------------------------------------------------------- taraflar paneli kancalari

async function setHomeFromMap(p) {
  const view = viewFromMap(mapOf());
  if (!view) return;
  const name = nameOf(p);
  const ok = await modal({
    title: t('Açılış görünümü', 'Opening view'),
    body: el('div.stack', {},
      el('p', {}, t('{name} haritayı açtığında şimdiki görünümde başlar.', '{name} will start at the current view when they open the map.', { name })),
      el('p.muted.small.views-privacy', {}, privacyNote())),
    actions: [
      { label: t('Vazgeç', 'Cancel'), value: null },
      { label: t('Açılış yap', 'Set as opening view'), kind: 'primary', value: true },
    ],
  });
  if (!ok) return;
  await guard(op('profile:homeView', { profileId: p.id, view }), t('{name} için açılış görünümü kaydedildi', 'Opening view saved for {name}', { name }));
}

// Taraf satiri menusu (panels/profiles.js): yalniz Kriz Masasi rolunde olmayan profil
export function homeViewMenuItems(p) {
  if (!p || p.role === 'admin' || !store.isAdmin()) return [];
  const on = store.connected;
  const hv = parseView(p.homeView);
  return [
    { section: t('Açılış görünümü', 'Opening view') },
    offlineMenuItem({ label: t('Bu görünümü açılış yap', 'Use this view as their opening view'), icon: 'home', onClick: () => setHomeFromMap(p) }, on),
    hv && {
      label: t('Açılış görünümüne git', 'Go to their opening view'), icon: 'map',
      onClick: () => { if (goToView(mapOf(), homeTargetView(hv, isNarrowMap()))) store.emit('map:reveal'); },
    },
    hv && offlineMenuItem({
      label: t('Açılış görünümünü kaldır', 'Remove the opening view'), icon: 'x',
      onClick: () => guard(op('profile:homeView', { profileId: p.id, view: null }), t('Açılış görünümü kaldırıldı', 'Opening view removed')),
    }, on),
  ];
}

// Taraf ayrintisi satiri (panels/profiles.js)
export function homeViewDetailRow(p) {
  if (!p || p.role === 'admin') return null;
  const hv = parseView(p.homeView);
  const value = hv
    ? t('Atandı (yakınlık {z})', 'Set (zoom {z})', { z: fmtZoom(hv.zoom) })
    : t('Yok, oturumun açılışı kullanılır', "Not set, the session's opening view is used");
  return el('div.prof-detail-row.top.views-detail', {},
    el('span.prof-detail-label', {}, t('Açılış görünümü', 'Opening view')),
    el('span.views-detail-val', {}, el('span', {}, value), hv ? el('small.muted.views-privacy', {}, privacyNote()) : null));
}

// ---------------------------------------------------------------- kurulum

function isTyping(target) {
  if (!target || !target.tagName) return false;
  return target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || !!target.isContentEditable;
}

function onKey(e) {
  const idx = presentViewIndex(e, {
    presenting: store.isPresenting(),
    modalOpen: document.body.classList.contains('modal-open') || !!document.querySelector('.modal-backdrop'),
    typing: isTyping(e.target),
  });
  if (idx < 0) return;
  if (e.stopImmediatePropagation) e.stopImmediatePropagation(); // SPEC-v25 8.6: rakam 6 Leaflet'e gecip uzaklastirmaz
  const v = viewsList()[idx];
  if (!v) return;
  e.preventDefault();
  goToView(mapOf(), v);
}

function onChange() {
  sync();
  const sig = viewsListSig(store.raw && store.raw.session && store.raw.session.views);
  if (sig !== lastViewsSig) {
    lastViewsSig = sig;
    // K-21: acik menu ve pencere yeni listeyle yeniden kurulur
    if (menu && menu.node.isConnected && !viewsBtn.hidden) { closePopupMenu(); openMenu(); }
    if (manage) buildManageRows();
  }
  // oturum surerken acilis degisirse harita kaymaz; bir kez bildirim, dugme hazir
  const me = store.raw && store.raw.me;
  if (me && me.role !== 'admin') {
    const hs = viewSig(parseView(me.homeView));
    if (hs !== lastMeHomeSig) {
      if (hs) {
        toast(t('Kriz Masası açılış görünümünüzü güncelledi. Sağ alttaki Benim bölgem düğmesiyle oraya gidebilirsiniz.',
          'The Crisis Staff updated your opening view. Use the My area button at the bottom right to go there.'), 'info', 7000);
      }
      lastMeHomeSig = hs;
    }
  }
}

export function initHomeView(ctx) {
  const map = (ctx && ctx.map) || getMap();
  mapRef = map;
  const L = typeof window !== 'undefined' ? window.L : null;
  if (!map || !L || root) return;
  const homeLabel = t('Benim bölgem', 'My area');
  const viewsLabel = t('Kayıtlı görünümler', 'Saved views');
  homeBtn = el('button#zm-home-btn', { type: 'button', title: homeLabel, 'aria-label': homeLabel, onclick: () => goHome() }, svgIcon('home'));
  viewsBtn = el('button#zm-views-btn', {
    type: 'button', title: viewsLabel, 'aria-label': viewsLabel, 'aria-haspopup': 'menu', 'aria-expanded': 'false', onclick: () => openMenu(),
  }, svgIcon('bookmark'));
  live = el('span.sr-only', { 'aria-live': 'polite' });
  root = el('div.leaflet-bar.zm-views-ctl.zm-noprint', {}, homeBtn, viewsBtn, live);
  L.DomEvent.disableClickPropagation(root);
  L.DomEvent.disableScrollPropagation(root);
  const Ctl = L.Control.extend({ options: { position: 'bottomright' }, onAdd: () => root });
  new Ctl().addTo(map); // yakinlastirmadan sonra eklenir: Leaflet alt koseye eklenen denetimi ustte tutar
  lastViewsSig = viewsListSig(store.raw && store.raw.session && store.raw.session.views);
  lastMeHomeSig = viewSig(parseView(store.raw && store.raw.me && store.raw.me.homeView));
  store.on('change', onChange);
  const withCountries = () => { if (openingOnContent() && countriesReady()) fitContent(seenCountries()); };
  store.on('countriesLoaded', withCountries);
  withCountries();
  store.on('viewAs', sync);
  store.on('presenting', sync);
  store.on('connection', () => { if (manage) syncOfflineControls(manage.list, store.connected); });
  document.addEventListener('keydown', onKey, true); // yakalama: Leaflet'in belge dinleyicisinden once
  sync();
}
