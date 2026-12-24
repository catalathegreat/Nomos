// Sol panel, Harita sekmesi: katman kartlari (Google My Maps tarzi) + oge listeleri + Ulkeler bolumu.
// Oturum bos baslar (docs/SPEC-v3.md 2): katman yokken buyuk "Katman ekle" bos durumu; cizim araci katman
// isterse ensureActiveLayer() bir katman olusturur.
// Oge ve ulke satirlari surukle-birak ile baska katmana tasinir (docs/SPEC-v3.md 7): Ctrl/Shift ile coklu secim,
// birakma hedefi vurgulanir, kilitli katmana birakilmaz; gorunurluk gonderilmez, sunucu yeni katmaninkine dondurur.
// SPEC-v31: Kriz Masasi oge satirlarini katman icinde siralar (surukle-birak yerlestirme cizgisi, satir menusu, Alt+ok);
// sunucu islemi item:reorder (baska katmana konumlu tasima ayni islemde, tek geri al adimi).
// v51: katmanlarin kendi sirasi da surukle-birak (baslik ya da tutamak), menu (Yukari/Asagi/En uste/En alta) ve odakli
// baslikta Alt+ok ile; sunucu islemi layer:reorder. Baslikta ve oge satirinda gorunur tutamak; dokunmatikte tutamaktan surukleme.
import { store } from '../store.js';
import { op } from '../api.js';
import { el, clear, toast, modal, confirmBox, guard } from '../ui.js';
import { bring } from '../late.js';
import { popupMenu, svgIcon, flyToGeometry, promptText, localeCompare, legacyValue, effectiveCountryChange } from '../map.js';
import { mainlandOf } from '../view-copy.js';
import { markWrite, syncOfflineControls, offlineMenuItem, offlineWriteText } from '../offline.js';
import { STATUSES, ECHELONS } from '/shared/schema.js';
import { matchesVisibility } from '/shared/visibility.js';
import { resolveColors } from '/shared/colors.js';
import { t, pick, label, getLang } from '/shared/i18n.js';
import { MULTI_MAX, UNDO_STEP_BYTES, deleteStepBytes } from '/shared/move.js';
import { modLabel } from '../modkey.js';
import { isItemOwner, isProvinceCode, provinceCountry } from '/shared/admin1.js';
import { viewerParties, partyLinkSig } from '../party-count.js';
import { partyVisibilityPicker } from './party-visibility.js';
import { newLayerHint } from './party-place.js';
import { linksLost, linksLostLine } from '../command-lost.js';
// SPEC-v18 5: panel modeli (sira, suzme, imzalar) ayri saf modulde; burada yalniz DOM'a uzlastirma
import { TYPE_LABELS, typeLabel, norm, buildPanelModel, panelNeedsRender, panelGlobalSig } from './layers-model.js';
// SPEC-v31: katman icinde oge sirasi (saf yardimcilar ayni modelde)
import { layerOrderIds, placeIds, stepIds, sameOrder } from './layers-model.js';

const LS_COLLAPSED = 'zorby.collapsedLayers';
const LS_ACTIVE = 'zorby.activeLayer.';
const LS_COUNTRIES_OPEN = 'zorby.countriesOpen';

const statusLabel = (key) => label(STATUSES.find((s) => s.key === key)) || key;

const NEW_LAYER_HINT = () => newLayerHint(t('Bu katman şu an yalnız size görünür. Kimlerin göreceğini katmanın menüsünden seçebilirsiniz.',
  'This layer is visible only to you for now. You can choose who sees it from the layer menu.'));

let ctxRef = null;
let root = null;
let scroller = null; // kayan kap: sekme paneli (#panel-layers)
let listBox = null;
let searchInput = null;
let addBtn = null;
let searchRow = null; // arama satiri (v24: bandin altinda)
let summaryEl = null; // arama satirinin altindaki tek satir ozet (SPEC-v10 BM-18)
let deps = { render: null, icons: null, countries: null };
let renderPending = false;
let deferredWhileFocus = false;
const showAll = new Set();
let collapsed = new Set();
let countriesOpen = true;
let creating = null; // devam eden otomatik katman olusturma (cift olusturmayi onler)
let pendingLayerId = null; // olusturuldu ama yamasi henuz gelmedi
// coklu secim (surukle-birak icin): 'i:<ogeId>' ve 'c:<ulkeKodu>' anahtarlari
let picked = new Set();
let pickAnchor = null;
let dragPayload = null; // { items: [id], countries: [kod] } surukleme suresince
// SPEC-v25 5.8: Harita sekmesinin arama kutusunu paylasan bolum (komutanlik agaci). fn(q) -> eslesmesi var mi
let searchPeer = null;
// K1 (v25 gecis 2): komutanlik agaci ayni kayan panelde, listenin ustunde. Agacta yapilan secim listeyi secili satira
// kaydirsaydi tiklanan satir imlecin altindan kayardi; cift tikin ikinci tiki listedeki baska bir ogeye duserdi. Agac secimini
// bu sarmalayicinin icinde yapar: o secim olayi listeyi kaydirmaz, suren kaydirma duzeltmesi de birakilir.
let quietScroll = 0;
export function withoutListScroll(fn) {
  quietScroll++;
  try { return fn(); } finally { quietScroll--; }
}
export function registerMapSearch(fn) {
  searchPeer = typeof fn === 'function' ? fn : null;
  if (searchPeer && searchInput) searchPeer(norm(searchInput.value.trim()));
}
function peerHit(q) {
  if (!searchPeer) return false;
  try { return !!searchPeer(q); } catch (e) { console.error('[katmanlar] arama ortagi hata verdi', e); return false; }
}

function lsGet(key, fallback) {
  try { const v = localStorage.getItem(key); return v === null ? fallback : JSON.parse(v); } catch { return fallback; }
}
function lsSet(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* gizli pencere */ }
}

function isAuthorAdmin() {
  return store.isAdmin() && !store.isViewingAs();
}

function sessionId() {
  return store.raw.session ? store.raw.session.id : '';
}

const layerName = (layer) => pick(layer, 'name') || t('(adsız katman)', '(untitled layer)');
// Ingilizcede tekil/cogul ayrimi (M Y2)
const nItems = (n) => t('{n} öğe', n === 1 ? '{n} item' : '{n} items', { n });
const nParties = (n) => t('{n} taraf', n === 1 ? '{n} party' : '{n} parties', { n });
const nChanges = (n) => t('{n} değişiklik', n === 1 ? '{n} change' : '{n} changes', { n });

// ---------------------------------------------------------------- etkin katman

// Yeni cizimlerin gidebilecegi katmanlar
function candidateLayers(view) {
  if (!store.canAuthor()) return [];
  return view.layers.filter((l) => !l.locked);
}

function resolveActiveLayer(view = store.view()) {
  const cands = candidateLayers(view);
  const has = (x) => !!x && cands.some((l) => l.id === x);
  if (pendingLayerId && view.layersById.has(pendingLayerId)) pendingLayerId = null;
  // yerel depodaki son kullanici secimi (setActiveLayer yazar) once gelir; yeni eklenen katman
  // yamasi gec gelse bile secim ona doner
  const saved = lsGet(LS_ACTIVE + sessionId(), null);
  let id = null;
  if (pendingLayerId) id = pendingLayerId;
  else if (has(saved)) id = saved;
  else if (has(store.activeLayerId)) id = store.activeLayerId;
  else id = cands.length ? cands[0].id : null;
  if (id !== store.activeLayerId) {
    store.activeLayerId = id;
    store.emit('activeLayer', id);
  }
  return id;
}

function setActiveLayer(id) {
  lsSet(LS_ACTIVE + sessionId(), id);
  if (store.activeLayerId === id) return;
  store.activeLayerId = id;
  store.emit('activeLayer', id);
  scheduleRender(true);
}

// Sonraki bos "Katman N" adi (Layer N de sayilir), iki dilde (SPEC-v46 AR-21)
function readyName() {
  const used = new Set();
  for (const l of store.raw.layers) {
    for (const v of [l.name, l.nameEn]) {
      const m = /^(?:Katman|Layer)\s+(\d+)$/i.exec(String(v || '').trim());
      if (m) used.add(Number(m[1]));
    }
  }
  let n = 1;
  while (used.has(n)) n++;
  return { tr: `Katman ${n}`, en: `Layer ${n}` };
}

async function createLayer(name, nameEn = '') {
  const order = store.raw.layers.reduce((m, l) => Math.max(m, Number(l.order) || 0), -1) + 1;
  const r = await guard(op('layer:create', { layer: { name, nameEn, order, visibility: { mode: 'admin' } } }));
  if (!r || !r.layer) return null;
  pendingLayerId = store.raw.layers.some((l) => l.id === r.layer.id) ? null : r.layer.id;
  collapsed.delete(r.layer.id);
  setActiveLayer(r.layer.id);
  return r.layer;
}

// Gecis 2: yeni ogenin gidecegi katman (ensureActiveLayer ile ayni kural; katman olusturmaz). Komutanlik koyma penceresi soyler
export function activeLayerFor() {
  return resolveActiveLayer();
}

// Cizim/ikon araci cagirir (D): yeni ogenin gidecegi katmanin id'si. Katman yoksa Kriz Masasi icin
// "Katman 1" olusturur (gorunurluk: yalniz Kriz Masasi). Uygun katman yoksa ve olusturulamiyorsa null.
export async function ensureActiveLayer() {
  const id = resolveActiveLayer();
  if (id) return id;
  if (creating) return creating;
  if (!isAuthorAdmin()) {
    toast(t('Öğe ekleyebileceğiniz açık bir katman yok. Kriz Masasından bir katman açmasını isteyin.',
      'There is no open layer you can add items to. Ask the Crisis Staff to open one.'), 'warn', 6000);
    return null;
  }
  creating = (async () => {
    try {
      const ready = readyName();
      const layer = await createLayer(ready.tr, ready.en);
      if (!layer) return null;
      toast(`${t('"{name}" oluşturuldu.', '"{name}" created.', { name: layerName(layer) })} ${NEW_LAYER_HINT()}`, 'info', 7000);
      return layer.id;
    } finally {
      creating = null;
    }
  })();
  return creating;
}

// Katman ekle penceresi (bos durum, "+ Katman", baslangic karti)
export async function addLayerDialog() {
  if (!isAuthorAdmin()) return null;
  const ready = readyName();
  const name = await promptText(t('Yeni katman', 'New layer'), {
    label: t('Katman adı', 'Layer name'), value: t(ready.tr, ready.en), okLabel: t('Ekle', 'Add'),
    note: t('Katmanlar haritayı konulara ayırır; her katmanı kimin göreceğini ayrı seçersiniz.',
      'Layers split the map into topics; you choose who sees each layer.'),
  });
  if (name === null) return null;
  const layer = name === t(ready.tr, ready.en) ? await createLayer(ready.tr, ready.en) : await createLayer(name);
  if (layer) toast(`${t('"{name}" eklendi.', '"{name}" added.', { name: layerName(layer) })} ${NEW_LAYER_HINT()}`, 'ok', 6000);
  return layer;
}

// ---------------------------------------------------------------- yardimcilar

function viewersOf(vis) {
  return store.raw.profiles.filter((p) => p.role !== 'admin' && matchesVisibility(vis, p));
}

// Gorunurlugun tek sozcuklu adi ve aciklamasi: katman rozeti ve oge satiri ayni sozcukleri kullanir (T14)
function visWords(vis) {
  const v = vis || { mode: 'admin' };
  if (v.mode === 'public') {
    return { cls: 'public', icon: 'globe', text: t('Herkes', 'Everyone'), title: t('Tüm delegeler ve gözlemciler görür', 'All delegates and observers see it') };
  }
  if (v.mode === 'custom') {
    const who = viewersOf(v);
    if (!who.length) {
      return { cls: 'admin', icon: 'lock', text: t('Sadece siz', 'Only you'), title: t('Henüz kimse seçilmedi (yalnız Kriz Masası)', 'Nobody selected yet (Crisis Staff only)') };
    }
    return {
      cls: 'custom', icon: 'users', text: nParties(viewerParties(who, store.raw.factions).length),
      title: t('Görenler: {list}', 'Visible to: {list}', { list: who.map((p) => pick(p, 'displayName')).join(', ') }),
    };
  }
  return { cls: 'admin', icon: 'lock', text: t('Sadece siz', 'Only you'), title: t('Yalnız Kriz Masası (admin) görür', 'Only the Crisis Staff (admin) sees it') };
}

const sameIds = (a, b) => {
  const x = [...new Set(a || [])].sort();
  const y = [...new Set(b || [])].sort();
  return x.length === y.length && x.every((v, i) => v === y[i]);
};

function sameVisibility(a, b) {
  const x = a || { mode: 'admin' };
  const y = b || { mode: 'admin' };
  if (x.mode !== y.mode) return false;
  if (x.mode !== 'custom') return true;
  return sameIds(x.allowedProfiles, y.allowedProfiles) && sameIds(x.allowedGroups, y.allowedGroups);
}

// Oge/ulke satirinda yalniz kendi gorunurlugu katmaninkinden farkliysa kucuk ikon (T14):
// kure = herkes, taraflar = secili, kilit = yalniz Kriz Masasi. Renk degil sekil ayirir.
function ownVisMark(vis, layerVis) {
  if (!vis || !vis.mode || vis.mode === 'inherit') return null;
  if (layerVis && sameVisibility(vis, layerVis)) return null;
  const w = visWords(vis);
  const base = layerVis ? visWords(layerVis).text : t('Sadece siz', 'Only you');
  const tip = t('Kendi görünürlüğü: {m} (katman: {l})', 'Own visibility: {m} (layer: {l})', { m: w.text, l: base });
  // v24: gorunen sozcuk ("Herkes", "1 taraf") ayni gorunurluk sozlugunden; ekran okuyucu tam aciklamayi okur
  return el(`span.vis-ico.${w.cls}`, { title: `${tip}. ${w.title}`, role: 'img', 'aria-label': tip },
    svgIcon(w.icon), el('span.vis-ico-text', { 'aria-hidden': 'true' }, w.text));
}

// Birlik buyuklugu yongasi (v24): ikonun tepesindeki rozet 22 px'lik kutuda kesiliyordu; listede ikon rozetsiz cizilir,
// kisaltma adin saginda yazar. Deger ikonun kendisindedir (haritada gorunen rozetle ayni), yeni veri degil.
function echelonChip(item) {
  const key = item.type === 'marker' && item.icon ? item.icon.echelon : '';
  const e = key && key !== 'none' ? ECHELONS.find((x) => x.key === key) : null;
  const short = e ? t(e.short, e.shortEn) : '';
  if (!short) return null;
  return el('span.ech', { title: label(e), role: 'img', 'aria-label': label(e) }, short);
}

// Tek rozet: Herkes / Sadece siz / N taraf
function visibilityBadge(layer) {
  // rozet notr, ayrimi ikon yapar (SPEC-v10 G-9): kure Herkes, kilit Sadece siz, kisiler N taraf; renk anlam tasimaz
  const { cls, icon, text, title } = visWords(layer.visibility);
  return markWrite(el(`button.vis-badge.${cls}`, {
    type: 'button', title: `${title} · ${t('değiştirmek için tıklayın', 'click to change')}`,
    onclick: (e) => { e.stopPropagation(); openBulkVisibility(layer); },
  }, svgIcon(icon, 'vis-badge-ico'), el('span', {}, text)));
}

function itemIcon(item, palette) {
  const icons = deps.icons;
  if (item.type === 'marker' && icons && typeof icons.iconHTML === 'function') {
    try {
      // iconHTML guvenilir modulden gelen SVG/HTML dizesi uretir
      return el('span.item-ico.marker', { html: icons.iconHTML({ ...(item.icon || {}), echelon: 'none' }, { size: 24, status: item.status, palette }) });
    } catch { /* yedek ikona dus */ }
  }
  const spec = item.type === 'marker' ? item.icon : item.style;
  const color = spec ? resolveColors(spec, palette).color : 'var(--text-3)';
  const node = svgIcon(item.type in TYPE_LABELS ? item.type : 'marker');
  node.classList.add('item-ico');
  node.style.color = color;
  return node;
}

// Izleyicinin etkin ulke degisikligi (SPEC-v4 7): kural countries.js countryView'dadir (Kriz Masasinda taslak
// uygulanmis, delegede ve view-as'ta ham); modul yuklenmeden once ayni kural map.js'ten
function countryShown(code, ov) {
  const c = deps.countries;
  if (c && typeof c.countryView === 'function') {
    try { const v = c.countryView(code); if (v) return v; } catch { /* ulke modulu hazir degil */ }
  }
  return effectiveCountryChange(ov);
}

function countryLabel(code, ov) {
  let name = ov ? pick(ov, 'name') : '';
  if (!name && deps.countries && typeof deps.countries.getCountryName === 'function') {
    try { name = deps.countries.getCountryName(code); } catch { name = ''; }
  }
  if ((!name || name === code) && isProvinceCode(code)) loadNames(provinceCountry(code));
  const to = newOwner(code, ov);
  return to ? `${name || code} → ${to}` : name || code;
}

// Yalniz el degistiren ilin adi henuz inmemis dosyadadir (il cizilmez): bir kez istenir, gelince satir "SYR-2932" yerine adini yazar
const asked = new Set();
function loadNames(country) {
  if (asked.has(country)) return;
  asked.add(country);
  import('../countries-core.js').then((m) => m.ensureAdmin1(country)).then(() => scheduleRender(true)).catch((e) => console.error('[katman] il adlari', e));
}

// El degistiren ilin yeni sahibi (satirda "Halep → Türkiye"); sahibi oynamayan ilde ve gorulmeyen devlette ''
function newOwner(code, ov) {
  const to = ov && isProvinceCode(code) ? ov.owner : '';
  if (!to || to === provinceCountry(code)) return '';
  if (isItemOwner(to)) { const it = store.view().itemsById.get(to); return (it && pick(it, 'title')) || ''; }
  return deps.countries ? deps.countries.getCountryName(to) : '';
}

function focusItem(id) {
  const r = deps.render;
  if (r && typeof r.focusItem === 'function') {
    try { r.focusItem(id); } catch (e) { console.error(e); }
  } else {
    const it = store.view().itemsById.get(id);
    if (it) flyToGeometry(it.geometry);
    store.select({ kind: 'item', id });
  }
  closeDrawerOnNarrow();
}

function focusCountry(code) {
  store.select({ kind: 'country', id: code });
  const c = deps.countries;
  let geom = null;
  if (c && typeof c.effectiveCountryGeometry === 'function') {
    try { geom = c.effectiveCountryGeometry(code); } catch { geom = null; }
  }
  if (!geom && c && typeof c.getCountryFeature === 'function') {
    try { const f = c.getCountryFeature(code); geom = f && f.geometry; } catch { geom = null; }
  }
  if (geom) flyToGeometry(mainlandOf(geom), { maxZoom: 7 });
  closeDrawerOnNarrow();
}

function closeDrawerOnNarrow() {
  if (window.matchMedia('(max-width: 720px)').matches) document.body.classList.add('left-collapsed');
}

// ---------------------------------------------------------------- cizim

// Panel baska sekme acikken gizlidir: cizim sekme acilinca yapilir (genel denetim O7)
let dirtyWhileHidden = false;
function paneHidden() {
  return !!(scroller && (scroller.hidden || scroller.closest('[hidden]')));
}

function scheduleRender(force = false, delay = 16) {
  if (!root) return;
  if (!force && root.contains(document.activeElement) && document.activeElement.matches('input:not([type=checkbox]):not([type=radio]):not(.layer-search), select, textarea')) {
    deferredWhileFocus = true;
    return;
  }
  if (paneHidden()) { dirtyWhileHidden = true; return; }
  if (renderPending) return;
  renderPending = true;
  setTimeout(() => { renderPending = false; renderList(); }, delay);
}

function buildShell() {
  clear(root);
  searchInput = el('input.input.layer-search', {
    type: 'search', placeholder: t('Katman, öğe ya da ülke ara', 'Search layer, item, country'), 'aria-label': t('Katman, öğe ya da ülke ara', 'Search layers, items or countries'),
  });
  // her tusta tam liste cizimi yerine yazma durunca (O7): her tus bekleme suresini bastan baslatir
  let searchTimer = 0;
  searchInput.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => scheduleRender(true, 0), 220);
  });
  addBtn = markWrite(el('button.btn.sm.primary', {
    type: 'button', title: t('Yeni katman ekle (önce yalnız siz görürsünüz)', 'Add a new layer (only you see it at first)'), onclick: () => addLayerDialog(),
  }, svgIcon('plus'), ` ${t('Katman', 'Layer')}`));
  listBox = el('div.layer-list', { role: 'tree', 'aria-label': t('Katmanlar', 'Layers') });
  summaryEl = el('p.zm-pane-sub.layer-summary', { 'aria-live': 'off' });
  // v24: Harita sekmesi de oteki sekmeler gibi bolum bandiyla baslar; arama bandin altinda, ikisi birlikte yapisir
  searchRow = el('div.layers-search', {}, el('div.search-wrap', {}, svgIcon('search'), searchInput));
  root.append(
    el('div.layers-top', {},
      el('div.pane-head.zm-pane-head.layers-head', {},
        el('h3.pane-title', {}, t('Harita', 'Map')),
        el('div.zm-pane-actions', {}, addBtn),
        summaryEl),
      searchRow),
    listBox);
  // SPEC-v25 5.8: komutanlik agaci katman listesinin ustunde, yapisan arama satirinin altinda durur
  const treeHost = document.getElementById('command-tree-host');
  if (treeHost && treeHost.parentNode !== root) root.insertBefore(treeHost, listBox);
  root.addEventListener('focusout', () => {
    if (deferredWhileFocus) { deferredWhileFocus = false; setTimeout(() => scheduleRender(), 0); }
  });
}

function emptyState(admin) {
  if (admin) {
    return el('div.empty-state', {},
      el('div.empty-ico', { 'aria-hidden': 'true' }, svgIcon('layers')),
      el('h3', {}, t('Henüz katman yok', 'No layers yet')),
      el('p', {}, t('Harita boş başlar. Bir katman ekleyin, sonra araç çubuğuyla haritaya işaret, alan ya da çizgi koyun.',
        'The map starts empty. Add a layer, then use the toolbar to put markers, areas or lines on the map.')),
      markWrite(el('button.btn.primary.lg', { type: 'button', onclick: () => addLayerDialog() }, svgIcon('plus'), ` ${t('Katman ekle', 'Add layer')}`)),
      el('p.empty-note', {}, t('Katman eklemeden çizmeye başlarsanız ilk katman kendiliğinden oluşur.',
        'If you start drawing without a layer, the first layer is created for you.')));
  }
  return el('div.empty-state', {},
    el('div.empty-ico', { 'aria-hidden': 'true' }, svgIcon('layers')),
    el('h3', {}, t('Size açık bir katman yok', 'No layer is open to you')),
    el('p', {}, t('Kriz Masası bir katmanı sizinle paylaştığında burada görünecek.', 'It will appear here when the Crisis Staff shares a layer with you.')));
}

// ---- SPEC-v18 5: anahtarli artimli cizim. Model (layers-model.js) her cizimde bastan kurulur; DOM'da imzasi ayni
// olan blok ve satir dugumu yeniden kullanilir, digerleri kurulur, sira tek geciste duzeltilir. Bos kaba uzlastirma tam
// cizimdir (tek cizim yolu). Imzalar DOM'a yazilmaz (WeakMap): uretilen DOM eskisiyle ayni kalir.
const MEASURE = 'zm-layers-render';
const nodeMeta = new WeakMap(); // dugum -> { key, sig }
const boxSig = new WeakMap(); // kap -> genel imza
const boxIndex = new WeakMap(); // kap -> Map(satir anahtari 'i:'/'c:' -> satir dugumu)
const drawStats = { count: 0, lastMs: 0, built: 0, reused: 0 };
let drawBox = null; // markSelection'in boyadigi kap: cizim sirasinda cizilen kap, secim olayinda listBox
let paintedPicked = new Set(); // listBox'ta .picked boyali anahtarlar (paintPicked yalniz farki boyar)
let scrollWanted = false; // secim olayi geldi, satir henuz yok: satir ilk gorundugunde bir kez kaydirilir (K-15)

// Olcum ve test icin: cizim sayisi, son cizimin suresi, kurulan ve yeniden kullanilan dugum sayilari (toplam)
export function layersRenderStats() {
  return { ...drawStats };
}

// Hemen ciz (test ve tarayici olcumu). Normal yol scheduleRender.
export function renderLayersNow() {
  renderList();
}

// Ayni durumdan bos bir kaba tam cizim (esdegerlik testi): artimli yolla ayni islevler, ayni sira
export function renderLayersInto(box) {
  if (listBox && box && box !== listBox) drawList(box);
  return box;
}

function renderList() {
  if (!listBox) return;
  const t0 = performance.now();
  drawList(listBox);
  const t1 = performance.now();
  drawStats.count++;
  drawStats.lastMs = t1 - t0;
  // olcum kancasi kayit biriktirmez (K-15): gozlemci (PerformanceObserver) kaydi alir, tampon hemen temizlenir
  try {
    performance.measure(MEASURE, { start: t0, end: t1 });
    performance.clearMeasures(MEASURE);
  } catch { /* olcum destegi yok */ }
}

// Ayni anahtarli cocuk listesi: imzasi ayni dugum yeniden kullanilir; patch hem yeni hem eski dugume uygulanir.
// specs: [{ key, sig, build() -> dugum, patch?(dugum) }]. Doner: specs sirasiyla dugumler.
function reconcileChildren(parent, specs) {
  const old = new Map();
  for (const n of [...parent.childNodes]) {
    const m = nodeMeta.get(n);
    if (m && !old.has(m.key)) old.set(m.key, n);
    else parent.removeChild(n);
  }
  const fresh = old.size === 0;
  const nodes = [];
  for (const s of specs) {
    let n = old.get(s.key);
    if (n && nodeMeta.get(n).sig === s.sig) {
      old.delete(s.key);
      drawStats.reused++;
    } else {
      n = s.build();
      nodeMeta.set(n, { key: s.key, sig: s.sig });
      drawStats.built++;
    }
    if (s.patch) s.patch(n);
    nodes.push(n);
  }
  if (fresh) {
    // ilk cizim, dil ya da taraf gozu degisimi: tek seferde (removeChild dongusu 2000 satirda 56 ms tutuyordu)
    parent.replaceChildren(...nodes);
    return nodes;
  }
  for (const n of old.values()) parent.removeChild(n);
  // SPEC-v31 6.8: yalniz yer degistiren dugumler tasinir. Kapta kalan dugumlerin bugunku sirasinin en uzun artan alt dizisi
  // yerinde durur, digerleri sondan basa dogru yerine konur (2.000 satirda 1. satir sona: tek tasima).
  const at = new Map();
  parent.childNodes.forEach((n, i) => at.set(n, i));
  const keep = stableSet(nodes.map((n) => (at.has(n) ? at.get(n) : -1)));
  let next = null;
  for (let i = nodes.length - 1; i >= 0; i--) {
    const n = nodes[i];
    if (!keep.has(i) || n.parentNode !== parent) parent.insertBefore(n, next);
    next = n;
  }
  return nodes;
}

// pos: dugumlerin kaptaki bugunku yeri (-1: kapta yok). Doner: en uzun artan alt dizinin indisleri (Set).
function stableSet(pos) {
  const tails = []; // uzunluk -> son indis
  const prev = new Array(pos.length).fill(-1);
  for (let i = 0; i < pos.length; i++) {
    const v = pos[i];
    if (v < 0) continue;
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (pos[tails[mid]] < v) lo = mid + 1; else hi = mid;
    }
    if (lo > 0) prev[i] = tails[lo - 1];
    tails[lo] = i;
  }
  const keep = new Set();
  for (let i = tails.length ? tails[tails.length - 1] : -1; i >= 0; i = prev[i]) keep.add(i);
  return keep;
}

function drawList(box) {
  const live = box === listBox;
  const view = store.view();
  const admin = isAuthorAdmin();
  const activeId = resolveActiveLayer(view);
  const cands = new Set(candidateLayers(view).map((l) => l.id));
  const q = norm(searchInput.value.trim());

  // Kaldirilan ulke listede ve aramada yok (SPEC-v4 6); geri getirme kapisi Gecmis sekmesindedir.
  // Kriz Masasi taslagi da hesaba katar (etkin hal), delege ham degisikligi.
  const shownCountries = [];
  for (const [code, ov] of Object.entries(view.countries || {})) {
    const shown = countryShown(code, ov);
    if (shown.hidden) { picked.delete(`c:${code}`); continue; }
    shownCountries.push([code, shown]);
  }

  // katman yokken arama gizli; eklemenin buyuk dugmesi bos durum kutusunda (T9: ayni eylem iki kez cizilmez)
  searchRow.hidden = !view.layers.length && !shownCountries.length;
  addBtn.hidden = !admin || !view.layers.length;
  renderSummary(view, shownCountries, admin);

  const peer = live ? peerHit(q) : false;
  const model = buildPanelModel(view, {
    admin, activeId, cands, q, collapsed, showAll, countriesOpen, shownCountries,
    countryName: countryLabel, countryDraft: countryHasDraft, compare: localeCompare,
    canAuthor: store.canAuthor(), isLayerShown: (id) => store.isLayerShown(id),
  });
  const gsig = panelGlobalSig({
    admin, lang: getLang(), palette: view.palette, profiles: store.raw.profiles, groups: store.raw.groups,
    deps: [!!deps.icons, !!deps.countries, partyLinkSig(store.raw.factions)], viewAs: store.viewAsId, presenting: store.isPresenting(),
  });
  // Kaydirma konumu yalniz kap bosaltilinca saklanir: artimli yolda dugumler yerinde kalir ve scrollTop okumak her
  // yamada butun yerlesimi zorluyordu (2000 ogede olculdu)
  let scrollTop = null;
  if (boxSig.get(box) !== gsig) {
    if (live) scrollTop = scroller.scrollTop;
    box.replaceChildren();
    boxSig.set(box, gsig);
  }
  const fx = live ? focusSnapshot(box) : null;
  const index = new Map();
  reconcileChildren(box, listSpecs(model, { admin, palette: view.palette, peer }, index));
  boxIndex.set(box, index);
  drawBox = box;
  if (live) {
    if (scrollTop !== null) scroller.scrollTop = scrollTop;
    restoreFocus(fx, box);
    paintPicked();
    if (layerDrag && layerDrag.started) { markLayerDrag(); updateLayerDrag(); }
  } else {
    syncOfflineControls(box, store.connected);
  }
  markSelection();
  syncOfflineControls(root, store.connected);
}

function listSpecs(model, ctx, index) {
  const specs = [];
  if (model.empty) specs.push({ key: 'empty', sig: 'empty', build: () => emptyState(ctx.admin) });
  for (const b of model.blocks) {
    specs.push({ key: b.key, sig: b.sig, build: () => layerShell(b, ctx), patch: (n) => patchLayerBlock(n, b, ctx, index) });
  }
  const c = model.countries;
  if (c) specs.push({ key: c.key, sig: c.sig, build: () => countriesShell(ctx), patch: (n) => patchCountriesBlock(n, c, ctx, index) });
  if (model.noMatch && !ctx.peer) {
    specs.push({ key: 'nomatch', sig: 'nomatch', build: () => el('div.empty', {}, t('Aramayla eşleşen bir şey yok.', 'Nothing matches the search.')) });
  }
  return specs;
}

function rowSpec(r, ctx) {
  if (r.kind === 'item') return { key: r.key, sig: r.sig, build: () => itemRow(r.it, ctx.admin, ctx.palette, r.layerVis) };
  if (r.kind === 'state') return { key: r.key, sig: r.sig, build: () => stateRow(r.it, ctx.admin, r.layer, r.layerVis) };
  if (r.kind === 'country') return { key: r.key, sig: r.sig, build: () => countryRow(r.code, r.ov, ctx.admin, r.loose, r.layerVis, r.name, r.draft) };
  if (r.kind === 'more') {
    return {
      key: r.key, sig: r.sig,
      build: () => el('button.more-row', {
        type: 'button', onclick: () => { showAll.add(r.layerId); scheduleRender(true); },
      }, t('+ {n} öğe daha göster', '+ show {n} more items', { n: r.n })),
    };
  }
  return {
    key: r.key, sig: r.sig,
    build: () => el('div.item-empty', {}, r.states ? t('{n} ülke "Ülkeler" grubunda', r.states === 1 ? '1 country is in the "Countries" group' : '{n} countries are in the "Countries" group', { n: r.states }) : r.draw
      ? t('Boş. Araç çubuğundan bir araç seçip haritaya çizin.', 'Empty. Pick a tool in the toolbar and draw on the map.')
      : t('Boş katman', 'Empty layer')),
  };
}

// Blok govdesi (div.layer-items) satir satir uzlastirilir; satir dugumleri dizine yazilir (secim boyamasi icin)
function patchBody(block, rows, ctx, index) {
  let body = block.children[1] || null;
  if (!body) {
    body = el('div.layer-items', { role: 'group' });
    block.append(body);
  }
  const nodes = reconcileChildren(body, rows.map((r) => rowSpec(r, ctx)));
  rows.forEach((r, i) => { if (r.kind === 'item' || r.kind === 'state' || r.kind === 'country') index.set(r.key, nodes[i]); });
}

// Blok basligi yalniz imzasi degisince yenilenir (sayac, ad, rozet, kilit, etkin, goz, katlama)
function patchHead(block, headSig, buildHead) {
  const head = block.firstChild;
  if (head && (nodeMeta.get(head) || {}).sig === headSig) { drawStats.reused++; return; }
  const next = buildHead();
  nodeMeta.set(next, { key: 'head', sig: headSig });
  drawStats.built++;
  if (head) head.replaceWith(next);
  else block.prepend(next);
}

// ---- odak (SPEC-v18 5): kullanilan dugum odagini korur; tasinan dugum yeniden odaklanir. Odakli satir silinirse ayni
// katmanda sonraki satira, yoksa oncekine, yoksa katman basligindaki ac/daralt dugmesine gider (bugun govdeye dusuyordu).
const FOCUS_CONTROLS = ['caret-btn', 'eye-btn', 'more-btn', 'vis-badge', 'more-row', 'layer-head'];
function keyOf(n) {
  return n ? (nodeMeta.get(n) || {}).key || null : null;
}

function focusSnapshot(box) {
  const a = document.activeElement;
  if (!a || a === box || !box.contains(a)) return null;
  const block = a.closest('.layer');
  const blocks = [...box.childNodes].map(keyOf).filter(Boolean);
  const fx = { node: a, blockKey: keyOf(block), blocks, rowKey: null, after: [], before: [], ctl: null };
  // satirin icindeki dugme (menu Esc ile kapaninca ⋯ odakta kalir) satir sayilir: tasininca odak satira gider
  const row = a.classList.contains('item-row') ? a : a.closest('.item-row');
  if (row && row.parentNode) {
    const sibs = [...row.parentNode.childNodes].map(keyOf).filter((k) => k && (k.startsWith('i:') || k.startsWith('c:')));
    fx.rowKey = keyOf(row);
    const i = sibs.indexOf(fx.rowKey);
    fx.after = sibs.slice(i + 1);
    fx.before = sibs.slice(0, Math.max(0, i)).reverse();
  } else {
    fx.ctl = FOCUS_CONTROLS.find((c) => a.classList.contains(c)) || null;
  }
  return fx;
}

function restoreFocus(fx, box) {
  if (!fx) return;
  const a = document.activeElement;
  if (a === fx.node && box.contains(a)) return;
  // odak bu arada liste disinda baska bir yere gecti: dokunulmaz
  if (a && a !== document.body && !box.contains(a)) return;
  const index = boxIndex.get(box) || new Map();
  const blockOf = (key) => (key ? [...box.childNodes].find((n) => keyOf(n) === key) || null : null);
  let target = null;
  if (fx.rowKey) {
    target = index.get(fx.rowKey) || null;
    const home = blockOf(fx.blockKey);
    if (!target && home) {
      for (const k of [...fx.after, ...fx.before]) {
        const n = index.get(k);
        if (n && home.contains(n)) { target = n; break; }
      }
    }
  } else if (fx.ctl) {
    const b = blockOf(fx.blockKey);
    target = b ? b.querySelector(`.${fx.ctl}`) : null;
  }
  if (!target) {
    const i = fx.blocks.indexOf(fx.blockKey);
    const order = i < 0 ? fx.blocks : [fx.blockKey, ...fx.blocks.slice(i + 1), ...fx.blocks.slice(0, i).reverse()];
    for (const k of order) {
      const b = blockOf(k);
      const c = b && b.querySelector('.caret-btn');
      if (c) { target = c; break; }
    }
  }
  if (target && typeof target.focus === 'function') target.focus({ preventScroll: true });
}

// Haritanin genel durumu tek satirda (SPEC-v10 BM-18): katman ve oge sayisi, ulke degisikligi; Kriz Masasinda ayrica
// herkese acik katman ve yayinlanmamis ulke taslagi. Yalniz o an gorunen (suzulmus) gorunumden sayilir: delege ve
// taraf gozuyle bakma kendi gordugunu sayar, yeni bilgi acilmaz.
function countryHasDraft(code, ov) {
  const c = deps.countries;
  try { return !!ov.draftOnly || !!(c && typeof c.hasCountryDraft === 'function' && c.hasCountryDraft(code)); } catch { return !!ov.draftOnly; }
}

function renderSummary(view, shownCountries, admin) {
  if (!summaryEl) return;
  const layers = view.layers.length;
  if (!layers && !shownCountries.length) { summaryEl.textContent = ''; summaryEl.hidden = true; return; }
  // herkese acik sayisi katmani sayar: katman parcasinin icinde parantezle durur, oge sayisi gibi okunmaz (K-10)
  const pub = admin ? view.layers.filter((l) => l.visibility && l.visibility.mode === 'public').length : 0;
  const parts = [
    admin
      ? t('{n} katman ({p} herkese açık)', layers === 1 ? '{n} layer ({p} public)' : '{n} layers ({p} public)', { n: layers, p: pub })
      : t('{n} katman', layers === 1 ? '{n} layer' : '{n} layers', { n: layers }),
    nItems(view.items.length),
  ];
  const provinces = shownCountries.filter(([code]) => isProvinceCode(code)).length;
  const whole = shownCountries.length - provinces;
  if (whole) parts.push(t('{n} ülke', whole === 1 ? '{n} country' : '{n} countries', { n: whole }));
  if (provinces) parts.push(t('{n} il', provinces === 1 ? '{n} province' : '{n} provinces', { n: provinces }));
  let tip = t('Bu haritada gördükleriniz', 'What you see on this map');
  if (admin) {
    const drafts = shownCountries.filter(([code, ov]) => countryHasDraft(code, ov)).length;
    if (drafts) parts.push(t('{n} taslak', drafts === 1 ? '{n} draft' : '{n} drafts', { n: drafts }));
    tip = t('Herkese açık: tüm delegelerin gördüğü katman. Taslak: yayınlanmamış ülke değişikliği.',
      'Public: layers every delegate sees. Draft: an unpublished country change.');
  }
  summaryEl.textContent = parts.join(' · ');
  summaryEl.title = tip;
  summaryEl.hidden = false;
}

// Katman blogunun kabugu: dinleyiciler bir kez takilir ve canli veriyi okur (blok yeniden kullanilir; kilit, ad ve
// katman sirasi sonradan degisebilir). Icerik patchLayerBlock'ta.
function layerShell(b, ctx) {
  const block = el('div.layer', { dataset: { layer: b.layer.id }, role: 'treeitem' });
  if (ctx.admin && !b.layer.orphan) wireDropTarget(block, b.layer.id);
  return block;
}

function patchLayerBlock(block, b, ctx, index) {
  block.className = b.cls;
  block.setAttribute('aria-expanded', b.collapsed ? 'false' : 'true');
  if (block.dataset.dropMsg) delete block.dataset.dropMsg;
  patchHead(block, b.headSig, () => layerHead(b, ctx));
  if (b.collapsed) {
    const body = block.children[1];
    if (body) body.remove();
    return;
  }
  patchBody(block, b.rows, ctx, index);
}

function layerHead(b, { admin }) {
  const { layer, shown, active, candidate, total } = b;
  const id = layer.id;
  const isCollapsed = b.collapsed;
  const name = layerName(layer);
  // kapanislar kimlik tutar, katmani tik aninda okur
  const live = () => store.view().layersById.get(id) || layer;

  const caret = el('button.icon-btn.caret-btn', {
    type: 'button', title: isCollapsed ? t('Aç', 'Expand') : t('Daralt', 'Collapse'),
    'aria-label': isCollapsed ? t('Aç', 'Expand') : t('Daralt', 'Collapse'),
    onclick: (e) => {
      e.stopPropagation();
      if (collapsed.has(id)) collapsed.delete(id); else collapsed.add(id);
      lsSet(LS_COLLAPSED, [...collapsed]);
      scheduleRender(true);
    },
  }, svgIcon(isCollapsed ? 'caretRight' : 'caretDown'));

  const eyeTitle = shown ? t('Bu tarayıcıda gizle', 'Hide in this browser') : t('Bu tarayıcıda göster', 'Show in this browser');
  const eye = el('button.icon-btn.eye-btn', {
    type: 'button', title: eyeTitle, 'aria-label': eyeTitle, 'aria-pressed': shown ? 'true' : 'false',
    onclick: (e) => { e.stopPropagation(); store.setLayerShown(id, !store.isLayerShown(id)); },
  }, svgIcon(shown ? 'eye' : 'eyeOff'));

  const nameEl = el('span.layer-name', { title: name }, name);
  if (admin && !layer.orphan) {
    nameEl.title = t('{name} (yeniden adlandırmak için çift tıklayın)', '{name} (double-click to rename)', { name });
    nameEl.addEventListener('dblclick', (e) => { e.stopPropagation(); renameLayerPrompt(live()); });
  }
  // "yeni ogeler buraya": alt satirda yazili "etkin katman" + ipucu (Y4, T13; v24: igne simgesi yerine sozcuk)
  const hereTip = t('Çizdiğiniz yeni öğeler bu katmana eklenir', 'New items you draw are added to this layer');
  const nameRow = el('span.layer-name-row', {}, nameEl);
  const sub = el('span.layer-sub', {},
    el('span.layer-count', {}, total ? nItems(total) : t('boş', 'empty')),
    admin && !layer.orphan ? visibilityBadge(layer) : null,
    active && candidate ? el('span.layer-here', { title: hereTip }, t('etkin', 'active')) : null);

  const headTitle = candidate && !active ? t('Yeni öğeler bu katmana eklensin', 'Add new items to this layer') : '';
  // v51: tutamak (yalniz Kriz Masasi). Dokununca ya da tiklayinca katman menusu (tasima satirlari orada); surukleme basliktan
  const movable = admin && !layer.orphan;
  const grip = movable ? dragGrip('layer-grip') : null;
  if (grip) {
    grip.addEventListener('click', (e) => {
      e.stopPropagation();
      if (performance.now() < swallowClickUntil) return;
      // tutamak odaklanmaz: menu kapaninca odak basliga doner (Alt+ok oradan calisir)
      openLayerMenu(grip, live(), store.view().layers, () => liveHead(id));
    });
  }
  // v51 ucuncu sinama: Kriz Masasinda baslik tiklaninca odaklanir (oge satiri gibi; sekme sirasina girmez, -1). Odakliyken
  // Alt+ok katmani tasir. Ekran okuyucu katmanin adini ve kisayolu okur.
  const head = el(`div.layer-head${candidate ? '.pickable' : ''}${movable ? '.drag-src' : ''}`, {
    title: headTitle || undefined,
    tabindex: movable ? '-1' : undefined,
    role: movable ? 'group' : undefined,
    'aria-label': movable ? t('Katman: {name}', 'Layer: {name}', { name }) : undefined,
    'aria-keyshortcuts': movable ? 'Alt+ArrowUp Alt+ArrowDown' : undefined,
    onclick: (e) => {
      // surukleme bitince gelen tik ve tutamaga tik etkin katmani degistirmez
      if (performance.now() < swallowClickUntil || inGrip(e && e.target)) return;
      if (candidate) setActiveLayer(id);
    },
  }, grip, caret,
  el('div.layer-text', {}, nameRow, sub),
  layer.locked ? el('span.lock-mark', { title: t('Kilitli: yeni öğe eklenemez, öğe taşınamaz', 'Locked: no new items can be added or moved here') }, svgIcon('lock')) : null,
  eye,
  admin && !layer.orphan ? el('button.icon-btn.more-btn', {
    type: 'button', title: t('Katman işlemleri', 'Layer actions'), 'aria-label': t('Katman işlemleri', 'Layer actions'),
    // katman sirasi ve kilit tik aninda okunur (bu baslik sonraki yamalarda yeniden kullanilir)
    onclick: (e) => { e.stopPropagation(); openLayerMenu(e.currentTarget, live(), store.view().layers); },
  }, svgIcon('dots')) : null);
  if (movable) wireLayerDrag(head, id);
  return head;
}

function countriesShell(ctx) {
  const block = el('div.layer.countries-block', { role: 'treeitem' });
  if (ctx.admin) wireDropTarget(block, null);
  return block;
}

function patchCountriesBlock(block, c, ctx, index) {
  block.className = c.cls;
  block.setAttribute('aria-expanded', c.open ? 'true' : 'false');
  if (block.dataset.dropMsg) delete block.dataset.dropMsg;
  patchHead(block, c.headSig, () => countriesHead(c));
  if (!c.open) {
    const body = block.children[1];
    if (body) body.remove();
    return;
  }
  patchBody(block, c.rows, ctx, index);
}

function countriesHead(c) {
  const open = c.open;
  const toggle = () => { countriesOpen = !countriesOpen; lsSet(LS_COUNTRIES_OPEN, countriesOpen); scheduleRender(true); };
  const looseTip = c.states && !c.count ? t('Bu komitede kurulan ülkeler', 'Countries set up in this committee') : t('Katmansız ülke değişikliklerini yalnız Kriz Masası görür. Herkese açmak için bir katman kartına sürükleyin.',
    'Only the Crisis Staff sees country changes without a layer. Drag one onto a layer card to share it.');
  return el('div.layer-head', { onclick: toggle, title: looseTip },
    el('button.icon-btn.caret-btn', {
      type: 'button', 'aria-label': open ? t('Daralt', 'Collapse') : t('Aç', 'Expand'),
      onclick: (e) => { e.stopPropagation(); toggle(); },
    }, svgIcon(open ? 'caretDown' : 'caretRight')),
    el('span.layer-glyph', { 'aria-hidden': 'true' }, svgIcon('globe')),
    el('div.layer-text', {},
      el('span.layer-name', {}, t('Ülkeler', 'Countries')),
      el('span.layer-sub', {}, [c.states ? t('{n} yeni ülke', c.states === 1 ? '1 new country' : '{n} new countries', { n: c.states }) : '', c.count ? t('{c} · katmansız', '{c} · no layer', { c: nChanges(c.count) }) : ''].filter(Boolean).join(' · '))));
}

// cname ve draft modelden gelir (layers-model.js): satirin imzasi ile DOM'u ayni girdilerden kurulur
function countryRow(code, ov, admin, loose, layerVis, cname, draft) {
  // katmansiz ulke degisikliginin "katman gibi" ayari yalniz Kriz Masasi sayilir (effectiveVisibility):
  // katmansiz blokta yalniz baskalarina acik olanlar isaretlenir
  // taslaktaki degisiklik (deneyim D-5): yalniz taslak kayit delegeye hic gitmez; "Herkes" kuresi yerine taslak rozeti
  const pubMark = admin && !ov.draftOnly ? ownVisMark(ov.visibility, loose ? { mode: 'admin' } : layerVis) : null;
  const mark = draft ? draftBadge(ov, !!ov.draftOnly) : pubMark;
  const key = `c:${code}`;
  // v51: katmandaki ulke satiri siralanmaz (katmanin basinda, ad sirasiyla); Kriz Masasi nedenini ipucunda okur
  const tip = admin && !loose
    ? t('Ülke değişikliği: {name}. Katmanın başında ad sırasıyla durur, sıralanmaz; başka katmana sürüklenebilir.',
      'Country change: {name}. It stays at the top of the layer in name order and cannot be reordered; you can drag it to another layer.', { name: cname })
    : t('Ülke değişikliği: {name}', 'Country change: {name}', { name: cname });
  const row = el(`div.item-row.country-row${picked.has(key) ? '.picked' : ''}`, {
    dataset: { country: code, key }, tabindex: '0', title: tip,
    // agac ogesi (gece 9 Kas D2): aria-selected yalniz rolu olan ogede gecerli; Bosluk da Enter gibi
    role: 'treeitem', 'aria-selected': picked.has(key) ? 'true' : 'false',
    onclick: (e) => { if (handlePick(e, key)) return; focusCountry(code); },
    onkeydown: (e) => { if (rowKey(e)) focusCountry(code); },
  },
  el('span.item-ico.country-ico', { 'aria-hidden': 'true' }, svgIcon('flag')),
  el('span.item-title', {}, cname),
  mark,
  draft && pubMark ? pubMark : null);
  if (admin) wireDragSource(row, key);
  return row;
}

// SPEC-v46 3.5: haritada dogan devletin satiri: ulke satiri gibi (hasar durumu ve sira yok)
function stateRow(it, admin, layer, layerVis) {
  const name = pick(it, 'title') || t('(adsız ülke)', '(untitled country)');
  const key = `i:${it.id}`;
  const row = el(`div.item-row.country-row${picked.has(key) ? '.picked' : ''}`, {
    dataset: { id: it.id, key }, tabindex: '0', title: admin && layer ? t('Yeni ülke: {name} · {l} katmanında', 'New country: {name} · on the layer {l}', { name, l: layerName(layer) }) : name,
    role: 'treeitem', 'aria-selected': picked.has(key) ? 'true' : 'false',
    onclick: (e) => { if (handlePick(e, key)) { syncMultiFromPicked(); return; } focusItem(it.id); },
    onkeydown: (e) => { if (pickKey(e, key)) return; if (rowKey(e)) focusItem(it.id); },
  },
  el('span.item-ico.country-ico', { 'aria-hidden': 'true' }, svgIcon('flag')),
  el('span.item-title', {}, name),
  admin ? ownVisMark(it.visibility, layerVis) : null);
  if (admin) wireDragSource(row, key);
  return row;
}

// Taslak rozeti: onlyDraft = degisiklik henuz hic yayinlanmadi (delegeler eski haritayi gorur)
function draftBadge(ov, onlyDraft) {
  const after = visWords(ov.visibility || { mode: 'admin' }).text;
  const tip = onlyDraft
    ? t('Taslak: yalnız Kriz Masası görüyor. Yayınlanınca: {m}', 'Draft: only the Crisis Staff can see it. Once published: {m}', { m: after })
    : t('Yayınlanmamış taslak var; delegeler yayınlanmış hâli görüyor', 'There is an unpublished draft; delegates see the published version');
  return el('span.draft-badge', { title: tip, 'aria-label': tip }, t('taslak', 'draft'));
}

// Satir klavyeyle acilir: Enter ya da Bosluk (Bosluk sayfayi kaydirmasin). Satirin icindeki dugmeler kendi tusunu alir.
function rowKey(e) {
  if (e.target !== e.currentTarget) return false;
  if (e.key !== 'Enter' && e.key !== ' ') return false;
  e.preventDefault();
  return true;
}

function itemRow(it, admin, palette, layerVis) {
  const shownTitle = pick(it, 'title');
  const title = shownTitle || t('(adsız {type})', '(untitled {type})', { type: norm(typeLabel(it.type)) });
  const key = `i:${it.id}`;
  const row = el(`div.item-row${shownTitle ? '' : '.untitled'}${picked.has(key) ? '.picked' : ''}${admin ? '.has-more' : ''}`, {
    dataset: { id: it.id, key }, tabindex: '0', title: `${typeLabel(it.type)}: ${title}`,
    role: 'treeitem', 'aria-selected': picked.has(key) ? 'true' : 'false',
    onclick: (e) => {
      if (admin && performance.now() - longPressAt < LONG_PRESS_QUIET_MS) return; // uzun basistan sonra gelen tik satiri acmaz
      if (handlePick(e, key)) { syncMultiFromPicked(); return; }
      focusItem(it.id);
    },
    onkeydown: (e) => { if (pickKey(e, key)) return; if (admin && orderKey(e, it.id)) return; if (rowKey(e)) focusItem(it.id); },
  },
  admin ? dragGrip('row-grip') : null,
  itemIcon(it, palette),
  el('span.item-title', {}, title),
  echelonChip(it),
  it.status && it.status !== 'active' ? el(`span.item-status.st-${it.status}`, {}, statusLabel(it.status)) : null,
  admin ? ownVisMark(it.visibility, layerVis) : null,
  !admin && it.mine ? el('span.mine-mark', { title: t('Sizin eklediğiniz öğe', 'An item you added') }, t('siz', 'you')) : null,
  // SPEC-v31 5: satir menusu (yalniz Kriz Masasi). Sekme sirasina girmez: klavyede satirin kendisi (Alt+ok, menu tusu)
  admin ? el('button.icon-btn.row-more', {
    type: 'button', tabindex: '-1', title: t('Öğe işlemleri', 'Item actions'), 'aria-label': t('Öğe işlemleri', 'Item actions'),
    onclick: (e) => { e.stopPropagation(); openItemMenu(e.currentTarget, it.id); },
  }, svgIcon('dots')) : null);
  if (admin) {
    wireDragSource(row, key);
    wireRowMenu(row, it.id);
    wireItemGrip(row.firstChild, row, key, it.id);
  }
  return row;
}

// ---------------------------------------------------------------- coklu secim ve surukle-birak (docs/SPEC-v3.md 7)

// SPEC-v16 3.1: paneldeki oge satiri secimi haritadaki coklu secimle eslenir (yalniz Kriz Masasi, Sec araci). Ulke
// satirlari yalniz bu panelin kumesinde kalir (katmana surukleme bugunku gibi).
export function pickedItemIds(keys) {
  return [...keys].filter((k) => k.startsWith('i:')).map((k) => k.slice(2));
}
function syncMultiFromPicked() {
  if (!store.canMultiSelect()) return;
  const ids = pickedItemIds(picked);
  if (ids.length < 2 && !store.hasMulti()) return;
  const r = store.selectMany(ids);
  if (r && r.capped) toast(t('En fazla {n} öğe seçilebilir', 'At most {n} items can be selected', { n: MULTI_MAX }), 'warn');
}
// Satirda Ctrl+Enter ya da Ctrl+Bosluk: satiri secime ekler ya da cikarir (fareyle Ctrl+tik gibi)
function pickKey(e, key) {
  if (e.target !== e.currentTarget || !(e.ctrlKey || e.metaKey) || (e.key !== 'Enter' && e.key !== ' ')) return false;
  if (!isAuthorAdmin()) return false;
  e.preventDefault();
  handlePick({ ctrlKey: true }, key);
  syncMultiFromPicked();
  return true;
}
function paintFromMulti(list) {
  const items = (Array.isArray(list) ? list : []).map((id) => `i:${id}`);
  picked = new Set([...[...picked].filter((k) => !k.startsWith('i:')), ...items]);
  paintPicked();
}

// Yalniz son boyamadan bu yana degisen anahtarlarin satirlari boyanir (SPEC-v18 5): yeni kurulan satir zaten guncel
// picked durumuyla dogar, yeniden kullanilan satir boyali kalir. Dizin son cizimden.
function paintPicked() {
  if (!listBox) return;
  const index = boxIndex.get(listBox) || new Map();
  const changed = new Set();
  for (const k of paintedPicked) if (!picked.has(k)) changed.add(k);
  for (const k of picked) if (!paintedPicked.has(k)) changed.add(k);
  for (const k of changed) {
    const n = index.get(k);
    if (!n) continue;
    const on = picked.has(k);
    n.classList.toggle('picked', on);
    n.setAttribute('aria-selected', on ? 'true' : 'false');
  }
  paintedPicked = new Set(picked);
}

// Ctrl/Cmd: satiri secime ekle/cikar. Shift: son tiklanandan buna kadar (listede gorunen sirayla).
// Doner: true = tik secimle ilgiliydi (odaklama yapilmaz).
function handlePick(e, key) {
  if (!isAuthorAdmin()) return false;
  if (e.ctrlKey || e.metaKey) {
    if (picked.has(key)) picked.delete(key); else picked.add(key);
    pickAnchor = key;
    paintPicked();
    return true;
  }
  if (e.shiftKey && pickAnchor) {
    const keys = [...listBox.querySelectorAll('.item-row[data-key]')].map((n) => n.dataset.key);
    const a = keys.indexOf(pickAnchor);
    const b = keys.indexOf(key);
    if (a >= 0 && b >= 0) {
      const [from, to] = a < b ? [a, b] : [b, a];
      for (let i = from; i <= to; i++) picked.add(keys[i]);
      paintPicked();
      return true;
    }
  }
  picked = new Set([key]);
  pickAnchor = key;
  paintPicked();
  return false;
}

function payloadOf(keys) {
  const items = [];
  const countries = [];
  for (const k of keys) {
    if (k.startsWith('i:')) items.push(k.slice(2));
    else if (k.startsWith('c:')) countries.push(k.slice(2));
  }
  return { items, countries };
}

function describeCount({ items, countries }) {
  if (items.length && countries.length) {
    return t('{i} ve {c} ülke değişikliği', '{i} and {c} country changes', { i: nItems(items.length), c: countries.length });
  }
  if (countries.length) return t('{n} ülke değişikliği', countries.length === 1 ? '{n} country change' : '{n} country changes', { n: countries.length });
  return nItems(items.length);
}

function wireDragSource(row, key) {
  row.draggable = true;
  row.addEventListener('dragstart', (e) => {
    if (!picked.has(key)) { picked = new Set([key]); pickAnchor = key; paintPicked(); }
    dragPayload = payloadOf(picked);
    listBox.classList.add('dragging');
    try {
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', describeCount(dragPayload));
      const ghost = el('div.drag-ghost', {}, svgIcon('layers'), el('span', {}, describeCount(dragPayload)));
      document.body.append(ghost);
      e.dataTransfer.setDragImage(ghost, 12, 14);
      setTimeout(() => ghost.remove(), 0);
    } catch { /* eski tarayici: varsayilan surukleme gorseli */ }
  });
  row.addEventListener('dragend', () => {
    dragPayload = null;
    clearLine();
    stopAutoScroll();
    if (listBox) {
      listBox.classList.remove('dragging');
      listBox.querySelectorAll('.drop-ok, .drop-no').forEach((n) => n.classList.remove('drop-ok', 'drop-no'));
    }
  });
}

// layer null = Ulkeler (katmansiz) blogu: yalniz ulke degisiklikleri katmandan cikarilabilir
function dropVerdict(layer) {
  if (!dragPayload) return null;
  // baglanti yokken tasima gonderilemez: kilitli katman gibi "buraya birakilamaz" (ogle turu)
  if (!store.connected) return 'offline';
  const view = store.view();
  if (layer === undefined) return 'no'; // katman bu arada silindi
  if (!layer) {
    const moving = dragPayload.countries.filter((c) => (view.countries[c] || {}).layerId);
    return moving.length && !dragPayload.items.length ? 'ok' : 'no';
  }
  if (layer.locked) return 'locked';
  const items = dragPayload.items.filter((id) => (view.itemsById.get(id) || {}).layerId !== layer.id);
  const ctrys = dragPayload.countries.filter((c) => (view.countries[c] || {}).layerId !== layer.id);
  return items.length || ctrys.length ? 'ok' : 'same';
}

// layerId null = Ulkeler blogu. Katman her olayda canli okunur (SPEC-v18 5): blok yeniden kullanildigi icin kurulurken
// yakalanan nesne kilit ya da ad degisikliginden sonra eskirdi.
// v51: blok -> katman kimligi (null = Ulkeler). Dokunmatik tutamak suruklemesi parmagin altindaki blogu buradan bulur.
const dropTargets = new WeakMap();
const dropLayer = (layerId) => (layerId === null ? null : store.view().layersById.get(layerId));

function wireDropTarget(block, layerId) {
  dropTargets.set(block, layerId);
  // dragenter de dragover gibi karar verir ve kabul eder (HTML surukle-birak kurali): WebKit birakmayi son dragenter'in
  // sonucuna gore yapar; dragover gelmeden birakilinca drop yerine yalniz dragend gelirdi
  const over = (e) => {
    if (!dropOver(block, layerId, e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
  };
  block.addEventListener('dragenter', over);
  block.addEventListener('dragover', over);
  block.addEventListener('dragleave', (e) => {
    if (e.relatedTarget && block.contains(e.relatedTarget)) return;
    // WebKit dragleave'de relatedTarget vermez: imlec hala blogun icindeyse (bir satirdan otekine gecis) temizlenmez
    if (!e.relatedTarget && pointInside(block, e)) return;
    leaveBlock(block);
  });
  block.addEventListener('drop', (e) => {
    e.preventDefault();
    dropFinish(block, layerId, e);
  });
}

function leaveBlock(block) {
  block.classList.remove('drop-ok', 'drop-no');
  if (dropLine && block.contains(dropLine)) clearLine();
}

// Surukleme blogun ustunde: isaretleri boyar. Doner: birakma kabul edilir mi (HTML surukle-birakta preventDefault)
function dropOver(block, layerId, e) {
  const v = dropVerdict(dropLayer(layerId));
  if (!v) return false;
  // SPEC-v31 5: oge satirinin ustu: yerlestirme cizgisi (ust yari ustune, alt yari altina); ayni katmanda sira, baska
  // katmandan gelen o konuma tasinir
  const slot = layerId !== null && v !== 'locked' && v !== 'offline' ? dropSlot(e, block, dropLayer(layerId)) : null;
  if (slot) {
    showLine(slot.row, slot.after);
    block.classList.toggle('drop-ok', v === 'ok');
    block.classList.remove('drop-no');
    return true;
  }
  clearLine();
  block.classList.toggle('drop-ok', v === 'ok');
  block.classList.toggle('drop-no', v === 'locked' || v === 'offline');
  if (v === 'locked') block.dataset.dropMsg = t('Kilitli katman: buraya taşınamaz', 'Locked layer: cannot move here');
  if (v === 'offline') block.dataset.dropMsg = t('Bağlantı yok: taşıma bağlantı gelince yapılır', 'Offline: moving works when the connection returns');
  return v === 'ok';
}

function dropFinish(block, layerId, e) {
  block.classList.remove('drop-ok', 'drop-no');
  const layer = dropLayer(layerId);
  const verdict = dropVerdict(layer);
  const slot = layerId !== null && verdict && verdict !== 'locked' && verdict !== 'offline' ? dropSlot(e, block, layer) : null;
  clearLine();
  const payload = dragPayload;
  dragPayload = null;
  if (payload && slot) { dropAt(payload, layer, slot); return; }
  if (payload && verdict === 'ok') moveToLayer(payload, layer);
}

function pointInside(node, e) {
  const x = Number(e.clientX);
  const y = Number(e.clientY);
  if (!Number.isFinite(x) || !Number.isFinite(y) || typeof node.getBoundingClientRect !== 'function') return false;
  const r = node.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && x > r.left && x < r.right && y > r.top && y < r.bottom;
}

async function moveToLayer(payload, layer) {
  const view = store.view();
  const targetId = layer ? layer.id : '';
  if (layer && layer.locked) {
    toast(t('"{name}" kilitli; önce kilidini açın.', '"{name}" is locked; unlock it first.', { name: layerName(layer) }), 'warn');
    return;
  }
  const items = layer ? payload.items.filter((id) => (view.itemsById.get(id) || {}).layerId !== targetId) : [];
  const countries = payload.countries.filter((c) => ((view.countries[c] || {}).layerId || '') !== targetId);
  if (!items.length && !countries.length) return;
  let movedItems = 0;
  if (items.length) {
    // gorunurluk gonderilmez: sunucu yeni katmaninkine (inherit) dondurur. Duzeltme 2 R1: basliga ya da bos yere birakmak
    // katmanin sonuna tasir; bugunku istek ogeyi sona koymuyorsa (siralanmamis katman, oge dizide onde) ayni tasima tek
    // item:reorder (moveIds) ile yapilir (ayni gorunurluk kurali, tek Ctrl+Z)
    const end = layer ? endOrder(view, items, layer) : null;
    const r = end
      ? await guard(op('item:reorder', { layerId: targetId, ids: end.ids, moveIds: end.moveIds }))
      : await guard(op('items:bulkUpdate', { ids: items, patch: { layerId: targetId } }));
    if (r === undefined) return;
    if (end) movedItems = r && Number.isFinite(r.moved) ? r.moved : end.moveIds.length;
    else movedItems = r && Number.isFinite(r.count) ? r.count : items.length;
  }
  let movedCountries = 0;
  for (const code of countries) {
    const r = await guard(op('country:update', { code, patch: { layerId: targetId } }));
    if (r === undefined) break;
    movedCountries++;
  }
  picked = new Set();
  pickAnchor = null;
  if (layer) collapsed.delete(layer.id);
  const what = describeCount({ items: new Array(movedItems), countries: new Array(movedCountries) });
  if (layer) {
    toast(t('{what} "{name}" katmanına taşındı; artık bu katmanın görünürlüğünü kullanıyor.',
      '{what} moved to the "{name}" layer; now using this layer\'s visibility.', { what, name: layerName(layer) }), 'ok', 6000);
  } else {
    toast(t('{what} katmandan çıkarıldı; yalnız Kriz Masası görür.', '{what} taken out of the layer; only the Crisis Staff sees it.', { what }), 'ok', 6000);
  }
  scheduleRender(true);
}

// Duzeltme 2 R1: katman basligina ya da blogun bos yerine birakilan ogeler katmanin sonuna gider. Siralanmis hedefte sunucu
// gelenlere zaten max+1 verir; siralanmamis hedefte panel dizi sirasini izler ve sunucu ogenin dizideki yerini korur
// (haritadaki cizim sirasi degismesin). Oge dizide hedefin butun ogelerinden sonra duruyorsa bugunku istek onu zaten sona
// koyar ve govde v30 ile ayni kalir (null); yoksa { ids: hedefin panel sirasi + tasinanlar, moveIds } (panel sirasiyla).
function endOrder(view, ids, layer) {
  let last = -1;
  let sorted = false;
  const pos = new Map();
  view.items.forEach((it, i) => {
    pos.set(it.id, i);
    if (it.layerId !== layer.id) return;
    last = i;
    if (Number.isFinite(it.listOrder)) sorted = true;
  });
  if (last < 0 || sorted) return null;
  const moving = ids.filter((id) => pos.has(id));
  if (!moving.length || moving.every((id) => pos.get(id) > last)) return null;
  const rank = panelRank(view);
  moving.sort((a, b) => (rank.get(a) ?? 1e9) - (rank.get(b) ?? 1e9));
  return { ids: [...layerOrderIds(view.items, layer.id), ...moving], moveIds: moving };
}

// ---------------------------------------------------------------- SPEC-v31: katman icinde oge sirasi

const LONG_PRESS_MS = 550;
const LONG_PRESS_MOVE_PX = 10;
const LONG_PRESS_QUIET_MS = 800; // uzun basistan sonra gelen tik ve tarayicinin kendi menu olayi yok sayilir
let longPressAt = -Infinity;
let dropLine = null; // yerlestirme cizgisini tasiyan satir
let reorderBusy = false; // yanit gelmeden ikinci adim gonderilmez (iyimser degil: sira sunucu yanitiyla cizilir)
// Duzeltme 2 K1: yanit beklenirken gelen adimlar (Alt+ok, menu) yutulmaz; yanit gelince sirayla, o anki siradan uygulanir
const REORDER_QUEUE_MAX = 10;
let reorderQueue = [];
let reorderToast = null;

const searchingNow = () => !!(searchInput && searchInput.value.trim());

// Bu katmanda siralama acik mi? '' ya da nedeni (menu satirinin ipucu)
function reorderBlocked(layer) {
  if (!layer || layer.orphan) return t('Bu öğe bir katmanda değil', 'This item is not in a layer');
  if (searchingNow()) return t('Arama açıkken sıralanamaz; önce aramayı temizleyin', 'Cannot reorder while the search is on; clear the search first');
  if (layer.locked) return t('Kilitli katman: sıralanamaz', 'Locked layer: cannot reorder');
  return '';
}

// Butun gorunen ogelerin panel sirasindaki yeri (katman sirasi, sonra katman ici): coklu secim blogu bu sirayla tasinir
function panelRank(view) {
  const byLayer = new Map();
  for (const it of view.items) {
    if (!byLayer.has(it.layerId)) byLayer.set(it.layerId, []);
    byLayer.get(it.layerId).push(it);
  }
  const rank = new Map();
  let n = 0;
  for (const l of view.layers) for (const id of layerOrderIds(byLayer.get(l.id) || [], l.id)) rank.set(id, n++);
  return rank;
}

function showLine(row, after) {
  if (dropLine && dropLine !== row) dropLine.classList.remove('drop-before', 'drop-after');
  row.classList.toggle('drop-before', !after);
  row.classList.toggle('drop-after', !!after);
  dropLine = row;
}

function clearLine() {
  if (dropLine) dropLine.classList.remove('drop-before', 'drop-after');
  dropLine = null;
}

// Birakma noktasi: oge satirinin ustu (ust yari: ustune, alt yari: altina). Ulke satiri, "daha fazla" satiri, baslik ve bos
// yer null doner (bugunku birakma: katmana tasi, sona). Arama acikken, kilitli katmanda ve ulke tasirken siralama yok.
function dropSlot(e, block, layer) {
  if (!dragPayload || !dragPayload.items.length || dragPayload.countries.length) return null;
  if (reorderBlocked(layer)) return null;
  const tgt = e && e.target;
  const row = tgt && typeof tgt.closest === 'function' ? tgt.closest('.item-row[data-id]') : null;
  if (!row || !block.contains(row) || row.classList.contains('country-row')) return null;
  const r = row.getBoundingClientRect();
  const after = Number(e.clientY) >= r.top + r.height / 2;
  return { row, id: row.dataset.id, after };
}

function dropAt(payload, layer, slot) {
  const view = store.view();
  const order = layerOrderIds(view.items, layer.id);
  const rank = panelRank(view);
  const moving = payload.items.filter((id) => view.itemsById.has(id)).sort((a, b) => (rank.get(a) ?? 1e9) - (rank.get(b) ?? 1e9));
  const at = order.indexOf(slot.id);
  if (at < 0 || !moving.length) return;
  const ids = placeIds(order, moving, at + (slot.after ? 1 : 0));
  const moveIds = moving.filter((id) => view.itemsById.get(id).layerId !== layer.id);
  if (!moveIds.length && sameOrder(ids, order)) return; // kendi yerine birakildi
  sendReorder(layer, ids, moveIds);
}

// Tek oge bir adim ya da uca (menu ve Alt+ok)
async function stepItem(id, dir) {
  if (!isAuthorAdmin()) return;
  if (reorderBusy) {
    if (reorderQueue.length < REORDER_QUEUE_MAX) reorderQueue.push([id, dir]);
    return;
  }
  const view = store.view();
  const it = view.itemsById.get(id);
  const layer = it ? view.layersById.get(it.layerId) : null;
  if (reorderBlocked(layer)) return;
  if (!store.connected) { toast(offlineWriteText(), 'warn'); return; }
  const ids = stepIds(layerOrderIds(view.items, layer.id), id, dir);
  if (!ids) return;
  if (await sendReorder(layer, ids, null)) followMoved(() => liveRow(id));
}

async function sendReorder(layer, ids, moveIds) {
  const payload = { layerId: layer.id, ids };
  if (moveIds && moveIds.length) payload.moveIds = moveIds;
  reorderBusy = true;
  let ok = false;
  try {
    const r = await guard(op('item:reorder', payload));
    if (r === undefined) return false;
    ok = true;
    if (moveIds && moveIds.length) {
      picked = new Set();
      pickAnchor = null;
      collapsed.delete(layer.id);
    }
    const text = moveIds && moveIds.length
      ? t('{what} "{name}" katmanına taşındı; artık bu katmanın görünürlüğünü kullanıyor.',
        '{what} moved to the "{name}" layer; now using this layer\'s visibility.', { what: nItems(moveIds.length), name: layerName(layer) })
      : t('"{name}" katmanında sıra değişti.', 'Order changed in the "{name}" layer.', { name: layerName(layer) });
    let ui = null;
    try { ui = await import('./party-ui.js'); } catch { ui = null; }
    // art arda Alt+ok: tek bildirim. Eski bildirim yenisi kurulurken kaldirilir; mesgul isareti bildirim kurulana kadar
    // kalkmaz (aradaki tus bekleyen adim olur, ikinci bildirim aciklanmadan once dogmaz)
    if (reorderToast && reorderToast.isConnected) reorderToast.remove();
    reorderToast = ui ? ui.undoToast(text, 6000) : toast(text, 'ok');
    return true;
  } finally {
    reorderBusy = false;
    if (ok) drainReorderQueue(); else reorderQueue = [];
  }
}

// Bekleyen adimlar: uca gelen (tasinamayan) adim sessizce duser, siradaki denenir; gonderilen adim yanitina kadar bekletir
function drainReorderQueue() {
  while (!reorderBusy && reorderQueue.length) {
    const [id, dir] = reorderQueue.shift();
    stepItem(id, dir);
  }
}

// Satir menusu (⋯, sag tik, uzun basis). Uclarda ve kapaliyken satirlar sonuk; neden ipucunda.
function openItemMenu(anchor, id) {
  const view = store.view();
  const it = view.itemsById.get(id);
  if (!it) return;
  const layer = view.layersById.get(it.layerId) || null;
  const why = reorderBlocked(layer);
  const order = layer ? layerOrderIds(view.items, layer.id) : [];
  const pos = order.indexOf(id);
  const first = pos <= 0;
  const last = pos < 0 || pos >= order.length - 1;
  const line = (label, icon, dir, edge) => offlineMenuItem({
    label, icon, disabled: !!why || edge, title: why || undefined, onClick: () => stepItem(id, dir),
  }, store.connected);
  popupMenu(anchor, [
    line(t('Yukarı taşı', 'Move up'), 'up', -1, first),
    line(t('Aşağı taşı', 'Move down'), 'down', 1, last),
    line(t('En üste', 'Move to top'), 'caretUp', 'top', first),
    line(t('En alta', 'Move to bottom'), 'caretDown', 'bottom', last),
  ], { align: 'right' });
}

// Klavye: Alt+Yukari / Alt+Asagi bir adim tasir (odak satirda kalir); menu tusu ya da Shift+F10 satir menusunu acar
function orderKey(e, id) {
  if (e.ctrlKey || e.metaKey) return false;
  const alt = e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown');
  // satirin ⋯ dugmesi (tutamak ya da ⋯ menusu Esc ile kapaninca odak orada kalir): Alt+ok yine satiri tasir
  const onMore = e.target !== e.currentTarget && !!(e.target && e.target.classList && e.target.classList.contains('row-more'));
  if (e.target !== e.currentTarget && !(alt && onMore)) return false;
  if (alt) {
    e.preventDefault();
    stepItem(id, e.key === 'ArrowUp' ? -1 : 1);
    return true;
  }
  if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
    e.preventDefault();
    const row = e.currentTarget;
    openItemMenu((row.querySelector && row.querySelector('.row-more')) || row, id);
    return true;
  }
  return false;
}

// Sag tik ve dokunmatikte uzun basis ayni menuyu acar. Dokunmada satir surukleme kaynagi olmaz (uzun basis menudur);
// fare ve kalemle surukleme bugunku gibi.
function wireRowMenu(row, id) {
  const anchorOf = () => row.querySelector('.row-more') || row;
  let timer = 0;
  let x0 = 0;
  let y0 = 0;
  let opened = false; // bu dokunusta menu acildi: parmak kalkinca uretilen fare olaylari (menuyu kapatan mousedown, tik) yutulur
  let touching = false; // parmak satirda (masaustu sag tikinin ardindan gelen tikler yutulmaz)
  const cancel = () => { clearTimeout(timer); timer = 0; };
  // Dokunmatik tarayici uzun basista kendi menu olayini da yollayabilir (Android): hangisi once gelirse menuyu o acar,
  // oteki yok sayilir (ikinci acis ayni dugmede menuyu kapatirdi). Ardindan gelen tik satiri acmaz.
  row.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    cancel();
    if (performance.now() - longPressAt < LONG_PRESS_QUIET_MS) return; // uzun basis menuyu zaten acti
    if (touching) { longPressAt = performance.now(); opened = true; }
    if (typeof e.stopPropagation === 'function') e.stopPropagation();
    openItemMenu(anchorOf(), id);
  });
  row.addEventListener('touchend', (e) => {
    if (!opened) return;
    opened = false;
    if (e.cancelable) e.preventDefault();
  });
  row.addEventListener('pointerdown', (e) => {
    row.draggable = e.pointerType !== 'touch';
    touching = e.pointerType === 'touch';
    opened = false;
    cancel();
    if (e.pointerType !== 'touch') return;
    x0 = e.clientX;
    y0 = e.clientY;
    timer = setTimeout(() => {
      timer = 0;
      if (performance.now() - longPressAt < LONG_PRESS_QUIET_MS) return; // tarayicinin menu olayi once acti
      longPressAt = performance.now();
      opened = true;
      openItemMenu(anchorOf(), id);
    }, LONG_PRESS_MS);
  });
  row.addEventListener('pointermove', (e) => {
    if (timer && Math.hypot(e.clientX - x0, e.clientY - y0) > LONG_PRESS_MOVE_PX) cancel();
  });
  row.addEventListener('pointerup', () => { cancel(); touching = false; });
  row.addEventListener('pointercancel', () => { cancel(); touching = false; });
}

// Surukleme listenin kenarina gelince kap kendiliginden kayar (uzun listede yukari/asagi tasiyabilmek icin). Ust kenar
// yapisan arama satirinin alt kenaridir.
const AUTO_SCROLL_EDGE = 48;
let scrollSpeed = 0;
let scrollSeen = 0;
let scrollFrame = 0;
let scrollLast = 0;
function stopAutoScroll() {
  scrollSpeed = 0;
  scrollLast = 0;
  if (scrollFrame && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(scrollFrame);
  scrollFrame = 0;
}
// v51: katman suruklemesi de kaydirir; kap kayinca yerlestirme cizgisi parmagin ya da imlecin yeni yerine gore yenilenir
const dragActive = () => !!dragPayload || !!(layerDrag && layerDrag.started);
// Imlec ya da parmakla (pointer olaylari) suren surukleme: duran imlec pointermove uretmez, kayma surukleme bitene kadar
// surer (bitis stopAutoScroll). HTML surukle-birakmasinda tarayici dragover'i durmadan yollar; orada 250 ms sessizlik
// suruklemenin bittigi demektir (dragend kaba ulasmayabilir). v51 sinama: kayma ~250 ms sonra kesiliyordu
const pointerDrag = () => !!(layerDrag && layerDrag.started) || !!(touchDrag && touchDrag.started);
function autoScroll(e) {
  if (!dragActive() || !scroller || typeof requestAnimationFrame !== 'function') return;
  const box = scroller.getBoundingClientRect();
  const top = root && root.querySelector('.layers-top') ? Math.max(box.top, root.querySelector('.layers-top').getBoundingClientRect().bottom) : box.top;
  let v = 0;
  if (e.clientY < top + AUTO_SCROLL_EDGE) v = -Math.ceil((top + AUTO_SCROLL_EDGE - e.clientY) / 3);
  else if (e.clientY > box.bottom - AUTO_SCROLL_EDGE) v = Math.ceil((e.clientY - (box.bottom - AUTO_SCROLL_EDGE)) / 3);
  scrollSpeed = Math.max(-24, Math.min(24, v));
  scrollSeen = Date.now();
  if (!scrollSpeed || scrollFrame) return;
  scrollLast = 0;
  const step = () => {
    scrollFrame = 0;
    if (!dragActive() || !scrollSpeed || (!pointerDrag() && Date.now() - scrollSeen > 250)) { scrollSpeed = 0; scrollLast = 0; return; }
    // hiz kare basina degil zamana gore (60 karede kare basina scrollSpeed): kare yavaslarsa liste emeklemez (WebKit telefon
    // kipinde uzun listeyi kaydirmak kareyi ~100 ms'ye cikariyordu, v51 sinama)
    const now = performance.now();
    const dt = scrollLast ? Math.min(100, Math.max(0, now - scrollLast)) : 16;
    scrollLast = now;
    const was = scroller.scrollTop;
    scroller.scrollTop += Math.round(scrollSpeed * dt / 16) || Math.sign(scrollSpeed);
    if (scroller.scrollTop !== was) {
      if (layerDrag && layerDrag.started) updateLayerDrag();
      // parmak durdugu yerde: altina kayan satira gore cizgi yenilenir
      else if (touchDrag && touchDrag.started && touchDrag.at) touchOver(touchDrag, touchDrag.at);
    }
    scrollFrame = requestAnimationFrame(step);
  };
  scrollFrame = requestAnimationFrame(step);
}

// Secili satiri isaretler. Kaydirma yalniz secim olayinda (K-15): ilgisiz yama kullanicinin kaydirdigi paneli secili
// satira geri cekmez. Secim olayi geldiginde satir henuz yoksa (yeni oge, yama sonra gelir) satir ilk cizildiginde bir
// kez kaydirilir.
function markSelection(fromEvent = false) {
  const box = fromEvent ? listBox : (drawBox || listBox);
  if (!box) return;
  const sel = store.selection;
  box.querySelectorAll('.item-row.selected').forEach((n) => n.classList.remove('selected'));
  if (fromEvent) scrollWanted = !!sel && !quietScroll;
  if (fromEvent && quietScroll) scrollFix = null;
  if (!sel) return;
  // haritadan (ya da baska yerden) secilen oge coklu secimi tek ogeye indirir
  const key = sel.kind === 'item' ? `i:${sel.id}` : `c:${sel.id}`;
  if (fromEvent && !picked.has(key)) { picked = new Set([key]); pickAnchor = key; paintPicked(); }
  const row = (boxIndex.get(box) || new Map()).get(key) || null;
  if (row) {
    row.classList.add('selected');
    // Duzeltme I-2: panel gizliyken (sol panelde baska sekme) olcu sifirdir; istek sekme acilinca tuketilir
    if (box !== listBox || !scrollWanted || paneHidden()) return;
    scrollWanted = false;
    keepRowInView(row);
  }
}

// Duzeltme U-2: satirlar content-visibility: auto ve tahmini boyla yerlesir; kaydirmadan sonra ustteki satirlar gercek
// boyuyla cizilince (yazi 1,3'te iki satira kirilan baslik) secili satir gorunur alanin disina itilebilir. Kaydirma
// secim olayindan sonra kisa bir sure (SCROLL_FIX_MS, en cok SCROLL_FIX_MAX duzeltme) her karede denetlenir; kullanici
// paneli kaydirirsa, secim degisirse ya da panel gizlenirse hemen birakilir (K-15: ilgisiz yama paneli geri cekmez).
const SCROLL_FIX_MS = 1200;
const SCROLL_FIX_MAX = 4;
let scrollFix = null;
const nextFrame = (fn) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(fn) : setTimeout(fn, 16));
function rowOutOfView(row) {
  const r = row.getBoundingClientRect();
  const b = scroller.getBoundingClientRect();
  return r.top < b.top || r.bottom > b.bottom;
}
function keepRowInView(row) {
  const token = {};
  scrollFix = token;
  const t0 = Date.now();
  let fixes = 0;
  if (rowOutOfView(row)) row.scrollIntoView({ block: 'nearest' });
  let lastTop = scroller.scrollTop;
  const step = () => {
    if (scrollFix !== token) return;
    const done = () => { scrollFix = null; };
    if (!row.isConnected || !row.classList.contains('selected') || paneHidden()) { done(); return; }
    if (Math.abs(scroller.scrollTop - lastTop) > 1) { done(); return; } // kullanici kaydirdi
    if (rowOutOfView(row)) { row.scrollIntoView({ block: 'nearest' }); fixes++; }
    lastTop = scroller.scrollTop;
    if (fixes >= SCROLL_FIX_MAX || Date.now() - t0 >= SCROLL_FIX_MS) { done(); return; }
    nextFrame(step);
  };
  nextFrame(step);
}

// ---------------------------------------------------------------- katman islemleri

function openLayerMenu(anchor, layer, layers, focusBack = null) {
  const real = layers.filter((l) => !l.orphan);
  const pos = real.findIndex((l) => l.id === layer.id);
  // baglanti yokken yalniz "Katmana yakinlastir" acik; yazan satirlar pasif (ogle turu)
  const on = store.connected;
  const w = (it) => offlineMenuItem(it, on);
  popupMenu(anchor, [
    w({ label: t('Yeniden adlandır', 'Rename'), icon: 'edit', onClick: () => renameLayerPrompt(layer) }),
    w({ label: t('Kimler görebilir?', 'Who can see this?'), icon: 'eye', onClick: () => openBulkVisibility(layer) }),
    { label: t('Katmana yakınlaştır', 'Zoom to layer'), icon: 'target', onClick: () => zoomToLayer(layer) },
    { sep: true },
    // v51: uclara tek adimda da; istek layer:reorder (bir adim v50 ile ayni govde: iki katman yer degistirir)
    w({ label: t('Yukarı taşı', 'Move up'), icon: 'up', disabled: pos <= 0, onClick: () => stepLayer(layer.id, -1) }),
    w({ label: t('Aşağı taşı', 'Move down'), icon: 'down', disabled: pos < 0 || pos >= real.length - 1, onClick: () => stepLayer(layer.id, 1) }),
    w({ label: t('En üste taşı', 'Move to top'), icon: 'caretUp', disabled: pos <= 0, onClick: () => stepLayer(layer.id, 'top') }),
    w({ label: t('En alta taşı', 'Move to bottom'), icon: 'caretDown', disabled: pos < 0 || pos >= real.length - 1, onClick: () => stepLayer(layer.id, 'bottom') }),
    w({
      label: layer.locked ? t('Kilidi aç', 'Unlock') : t('Kilitle', 'Lock'), icon: 'lock',
      hint: layer.locked ? '' : t('yeni öğe eklenmez', 'no new items'),
      title: layer.locked ? undefined : t('Kilitli katmana yeni öğe eklenmez', 'No new items can be added to a locked layer'),
      onClick: () => guard(op('layer:update', { id: layer.id, patch: { locked: !layer.locked } }),
        layer.locked ? t('Katman kilidi açıldı', 'Layer unlocked') : t('Katman kilitlendi', 'Layer locked')),
    }),
    { sep: true },
    w({ label: t('Katmanı sil…', 'Delete layer…'), icon: 'trash', danger: true, onClick: () => deleteLayer(layer, real) }),
  ], { align: 'right', focusBack });
}

async function renameLayerPrompt(layer) {
  // cift tik dugme degil: baglanti yokken pencere hic acilmaz (ogle turu)
  if (!store.connected) { toast(offlineWriteText(), 'warn'); return; }
  const cur = legacyValue(layer, 'name');
  const v = await promptText(t('Katmanı yeniden adlandır', 'Rename layer'), { label: t('Katman adı', 'Layer name'), value: cur });
  if (v === null || (v === cur && !layer.nameEn)) return;
  await guard(op('layer:update', { id: layer.id, patch: { name: v, nameEn: '' } }));
}

function zoomToLayer(layer) {
  const view = store.view();
  const geoms = view.items.filter((i) => i.layerId === layer.id).map((i) => i.geometry);
  for (const [code, raw] of Object.entries(view.countries || {})) {
    if (raw.layerId !== layer.id) continue;
    const ov = countryShown(code, raw);
    if (ov.hidden) continue;
    let g = ov.geometry;
    const c = deps.countries;
    if (!g && c && typeof c.effectiveCountryGeometry === 'function') { try { g = c.effectiveCountryGeometry(code); } catch { g = null; } }
    if (g) geoms.push(mainlandOf(g));
  }
  if (!flyToGeometry(geoms, { maxZoom: 10 })) toast(t('Bu katmanda haritada gösterilecek öğe yok', 'This layer has nothing to show on the map'), 'info');
}

// ---------------------------------------------------------------- v51: katman sirasi ve tutamaklar
// Sahibin istegi (21 Ara): "layer yaratiyorum asagi yukari gitmiyor". Katman basligi surukle-birak (fare: basligin bos yeri ya
// da tutamak; dokunmatik: yalniz tutamak, basligin geri kalani listeyi kaydirir), menu ve odakli baslikta Alt+ok. Istek
// layer:reorder; yanit gelmeden ikinci istek gitmez (oge sirasindaki reorderBusy kalibi). Sira yanitla cizilir (iyimser degil).

const GRIP_START_PX = 6; // bu kadar kaymadan surukleme baslamaz (tik ve kucuk kipirti)
let layerDrag = null; // { id, head, pointerId, x0, y0, y, started, ids }
let layerBusy = false;
let layerQueue = [];
let swallowClickUntil = 0; // surukleme bitince gelen tik yok sayilir
let touchDrag = null; // dokunmatikte oge tutamagi: { key, grip, row, pointerId, x0, y0, started, block, hit, ghost }

// Etiket imlecin ya da parmagin ustunde ortalanir, ama gorunen alana sikistirilir (v51 ucuncu sinama: tutamak panelin solunda,
// ortalanan etiket ekranin solundan tasiyordu). Ustte yer yoksa altina iner. Boyu bir kez olculur (her harekette yerlesim
// zorlanmaz); uzun ad CSS'te tek satirda kisaltilir.
const GHOST_GAP = 22;
const GHOST_EDGE = 8;
const ghostSize = new WeakMap();
function followGhost(ghost, x, y) {
  if (!ghost || !Number.isFinite(x) || !Number.isFinite(y)) return;
  let size = ghostSize.get(ghost);
  if (!size) {
    size = { w: ghost.offsetWidth || 0, h: ghost.offsetHeight || 0 };
    if (size.w) ghostSize.set(ghost, size);
  }
  const vw = Number.isFinite(globalThis.innerWidth) ? globalThis.innerWidth : Infinity;
  const left = Math.max(GHOST_EDGE, Math.min(x - size.w / 2, vw - size.w - GHOST_EDGE));
  const above = y - size.h - GHOST_GAP;
  ghost.style.left = `${Math.round(left)}px`;
  ghost.style.top = `${Math.round(above >= GHOST_EDGE ? above : y + GHOST_GAP)}px`;
}

const inGrip = (n) => !!(n && typeof n.closest === 'function' && n.closest('.drag-grip'));

function dragGrip(cls) {
  return el(`span.drag-grip.${cls}`, {
    title: t('Sürükleyerek taşı (ya da tıklayıp Alt+↑ / Alt+↓)', 'Drag to move (or click, then Alt+↑ / Alt+↓)'), 'aria-hidden': 'true',
  }, svgIcon('grip'));
}

const layerIds = () => store.view().layers.map((l) => l.id);

function liveHead(id) {
  const b = layerBlocks().find((n) => n.dataset.layer === id);
  return b ? b.firstChild : null;
}
const liveRow = (id) => (listBox ? (boxIndex.get(listBox) || new Map()).get(`i:${id}`) || null : null);

// v51 ucuncu sinama: menu ya da Alt+ok ile tasinan katman (ve satir) panelin gorunen yerinde tutulur. Art arda Alt+Yukari'da
// katman ve odaktaki dugme panelin ustunden cikiyordu. Yanit gelince kisa bir sure her karede bakilir (cizim yanittan sonra
// da gelebilir); kullanici paneli kaydirirsa (tekerlek, dokunus, basma) hemen birakilir.
// Kaydirma elle: scrollIntoView'in scroll-padding'i yapiskan ustu (bant, arama, ozet) her genislikte kapsamiyor; baslik
// yarisi bandin altinda kaliyordu.
const FOLLOW_MS = 1200;
const FOLLOW_GAP = 4;
let follow = null;
function bringIntoBand(n) {
  const r = n.getBoundingClientRect();
  const b = scroller.getBoundingClientRect();
  const top = root && root.querySelector('.layers-top');
  const upper = Math.max(b.top, top ? top.getBoundingClientRect().bottom : b.top);
  if (r.top < upper - 1) scroller.scrollTop -= upper - r.top + FOLLOW_GAP;
  else if (r.bottom > b.bottom + 1) scroller.scrollTop += Math.min(r.bottom - b.bottom + FOLLOW_GAP, r.top - upper);
  else return false;
  return true;
}
function followMoved(find) {
  if (!scroller) return;
  const token = { until: performance.now() + FOLLOW_MS, fixes: 0 };
  follow = token;
  const step = () => {
    if (follow !== token) return;
    if (performance.now() > token.until || paneHidden()) { follow = null; return; }
    const n = layerDrag && layerDrag.started ? null : find();
    if (n && n.isConnected !== false && bringIntoBand(n)) token.fixes++;
    if (token.fixes >= SCROLL_FIX_MAX) { follow = null; return; }
    nextFrame(step);
  };
  nextFrame(step);
}
const stopFollow = () => { follow = null; };

// Tek katman bir adim ya da uca (menu ve Alt+ok). Yanit beklenirken gelen adim sira bekler (en cok REORDER_QUEUE_MAX).
async function stepLayer(id, dir) {
  if (!isAuthorAdmin()) return;
  if (layerBusy) {
    if (layerQueue.length < REORDER_QUEUE_MAX) layerQueue.push([id, dir]);
    return;
  }
  if (!store.connected) { toast(offlineWriteText(), 'warn'); return; }
  const ids = stepIds(layerIds(), id, dir);
  if (!ids) return;
  if (await sendLayerOrder(ids)) followMoved(() => liveHead(id));
}

async function sendLayerOrder(ids) {
  layerBusy = true;
  let ok = false;
  try {
    const r = await guard(op('layer:reorder', { ids }));
    if (r === undefined) return false;
    ok = true;
    let ui = null;
    try { ui = await import('./party-ui.js'); } catch { ui = null; }
    const text = t('Katman sırası değişti.', 'Layer order changed.');
    // katman ve oge sirasi ayni bildirim yerini paylasir: art arda hamlelerde tek bildirim
    if (reorderToast && reorderToast.isConnected) reorderToast.remove();
    reorderToast = ui ? ui.undoToast(text, 6000) : toast(text, 'ok');
    return true;
  } finally {
    layerBusy = false;
    if (ok) {
      while (!layerBusy && layerQueue.length) {
        const [id, dir] = layerQueue.shift();
        stepLayer(id, dir);
      }
    } else {
      layerQueue = [];
    }
  }
}

// Odakli baslik (ac/daralt, goz, ⋯ dugmeleri): Alt+Yukari / Alt+Asagi bir adim; odak ayni dugmede kalir (restoreFocus)
function layerKey(e, id) {
  if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
  const tgt = e.target;
  if (tgt && typeof tgt.matches === 'function' && tgt.matches('input, textarea, select')) return;
  if (!isAuthorAdmin()) return;
  e.preventDefault();
  stepLayer(id, e.key === 'ArrowUp' ? -1 : 1);
}

// Gorunen gercek katman bloklari (sanal "Katmansız öğeler" ve Ulkeler disinda), panel sirasiyla
function layerBlocks() {
  if (!listBox) return [];
  const known = store.view().layersById;
  return [...listBox.children].filter((n) => n.dataset && n.dataset.layer && known.has(n.dataset.layer));
}

// Birakma yeri: imlec bir basligin dikey ortasindan yukaridaysa o katmanin ustu. Acik bir katmanin govdesi uzerindeyse en
// yakin kenar: blogun ust yarisi ustu, alt yarisi alti (v51 sinama: uzun govdede yer bir sonraki katmana gidip ekran disinda
// kaliyordu). Hicbirinin uzerinde degilse sonuncunun alti. Arama acikken gizli katmanlar yerinde kalir: yer gorunen komsuya gore.
function layerSlotAt(y) {
  const blocks = layerBlocks();
  for (const b of blocks) {
    const h = (b.firstChild || b).getBoundingClientRect();
    if (y < (h.top + h.bottom) / 2) return { node: b, id: b.dataset.layer, after: false };
    const r = b.getBoundingClientRect();
    if (r.bottom > h.bottom + 1 && y <= r.bottom) {
      return { node: b, id: b.dataset.layer, after: y >= (h.top + r.bottom) / 2 };
    }
  }
  const last = blocks[blocks.length - 1];
  return last ? { node: last, id: last.dataset.layer, after: true } : null;
}

// Yerlesim sonrasi sira; yer degismiyorsa (kendi yeri) null
function slotOrder(id, slot) {
  const order = layerIds();
  let at = slot ? order.indexOf(slot.id) : -1;
  if (at < 0 || !order.includes(id)) return null;
  if (slot.after) at++;
  const ids = placeIds(order, [id], at);
  return sameOrder(ids, order) ? null : ids;
}

let layerFloat = null; // cizgi panelin gorunen yerinin disindayken kenardaki isaret
function clearLayerLine() {
  if (listBox) listBox.querySelectorAll('.ldrop-before, .ldrop-after').forEach((n) => n.classList.remove('ldrop-before', 'ldrop-after'));
  if (layerFloat) { layerFloat.remove(); layerFloat = null; }
}

// Panelin gorunen dikey araligi (ustteki arama ve baslik serit haric); olculemezse null
function listViewport() {
  if (!scroller) return null;
  const box = scroller.getBoundingClientRect();
  if (!(box.bottom > box.top)) return null;
  const bar = root && root.querySelector('.layers-top');
  const top = bar ? Math.max(box.top, bar.getBoundingClientRect().bottom) : box.top;
  return { top, bottom: box.bottom, left: box.left, width: box.right - box.left };
}

// Cizgi gorunmuyorsa (uzun acik katmanin ucu panelin disinda) panelin o kenarinda ayni cizgi ve hedef katmanin adi
function showLayerFloat(slot) {
  const vp = listViewport();
  if (!vp) return;
  const r = slot.node.getBoundingClientRect();
  const lineY = slot.after ? r.bottom : r.top;
  const up = lineY < vp.top + 2;
  if (!up && lineY <= vp.bottom - 2) return;
  const layer = store.view().layersById.get(slot.id);
  const name = layer ? layerName(layer) : '';
  const text = slot.after
    ? t('{arrow} Altına: {name}', '{arrow} Below: {name}', { arrow: up ? '↑' : '↓', name })
    : t('{arrow} Üstüne: {name}', '{arrow} Above: {name}', { arrow: up ? '↑' : '↓', name });
  layerFloat = el(`div.ldrop-float.${up ? 'up' : 'down'}`, { 'aria-hidden': 'true' }, el('span', {}, text));
  layerFloat.style.left = `${vp.left}px`;
  layerFloat.style.width = `${vp.width}px`;
  layerFloat.style.top = `${up ? vp.top : vp.bottom}px`;
  document.body.append(layerFloat);
}

// Suruklenen katmanin isareti blogun kimliginden konur: suruklenirken gelen yama blogun sinifini yeniden yazar ve basligi
// yeniden kurabilir (ikinci masa); cizim bitince isaret ve cizgi yeniden konur (drawList)
function markLayerDrag() {
  const d = layerDrag;
  if (!d || !d.started || !listBox) return;
  const b = layerBlocks().find((n) => n.dataset.layer === d.id);
  if (b) b.classList.add('ldragging');
}

function updateLayerDrag() {
  const d = layerDrag;
  if (!d || !d.started) return;
  const slot = layerSlotAt(d.y);
  d.ids = slot ? slotOrder(d.id, slot) : null;
  clearLayerLine();
  if (!d.ids) return;
  slot.node.classList.add(slot.after ? 'ldrop-after' : 'ldrop-before');
  showLayerFloat(slot);
}

function startLayerDrag(d) {
  if (layerBusy) return false;
  if (!store.connected) { toast(offlineWriteText(), 'warn'); return false; }
  d.started = true;
  try { if (typeof d.head.setPointerCapture === 'function') d.head.setPointerCapture(d.pointerId); } catch { /* imlec bu arada kalkti */ }
  markLayerDrag();
  document.body.classList.add('zm-layer-dragging');
  // suruklenen katmanin adi imlecin ya da parmagin ustunde (blok ekran disinda kalsa da ne tasindigi gorunur)
  const layer = store.view().layersById.get(d.id);
  d.ghost = el('div.drag-ghost.follow-ghost', { 'aria-hidden': 'true' }, svgIcon('layers'), el('span', {}, layer ? layerName(layer) : ''));
  document.body.append(d.ghost);
  followGhost(d.ghost, d.x0, d.y);
  try { if (typeof window.getSelection === 'function') window.getSelection().removeAllRanges(); } catch { /* secim yok */ }
  window.addEventListener('keydown', layerDragKey, true);
  return true;
}

// Bekleyen ya da suren katman suruklemesinin pencere dinleyicileri: imlec basliktan cikinca da izlenir (yakalama surukleme
// baslayinca alinir; basmada alinsaydi adin cift tiki, yeniden adlandirma, basliga gitmezdi)
function layerListen(on) {
  const f = on ? 'addEventListener' : 'removeEventListener';
  window[f]('pointermove', layerMove, true);
  window[f]('pointerup', layerUp, true);
  window[f]('pointercancel', layerCancel, true);
}

function endLayerDrag() {
  const d = layerDrag;
  layerDrag = null;
  layerListen(false);
  window.removeEventListener('keydown', layerDragKey, true);
  clearLayerLine();
  stopAutoScroll();
  document.body.classList.remove('zm-layer-dragging');
  if (d && d.ghost) d.ghost.remove();
  if (listBox) listBox.querySelectorAll('.ldragging').forEach((n) => n.classList.remove('ldragging'));
  if (d && d.started) {
    swallowClickUntil = performance.now() + 400;
    try { if (typeof d.head.releasePointerCapture === 'function') d.head.releasePointerCapture(d.pointerId); } catch { /* zaten birakildi */ }
  }
}

function finishLayerDrag(y) {
  const d = layerDrag;
  if (!d) return;
  if (!d.started) { endLayerDrag(); return; }
  if (Number.isFinite(y)) d.y = y;
  updateLayerDrag();
  const ids = d.ids;
  endLayerDrag();
  if (ids) sendLayerOrder(ids);
}

// Esc suruklemeden vazgecer (pencere duzeyinde, yakalama asamasinda: secimi temizleyen kisayola gitmez)
function layerDragKey(e) {
  if (e.key !== 'Escape' || !layerDrag) return;
  e.preventDefault();
  if (typeof e.stopPropagation === 'function') e.stopPropagation();
  endLayerDrag();
}

function layerMove(e) {
  const d = layerDrag;
  if (!d || e.pointerId !== d.pointerId) return;
  if (e.buttons === 0 && !d.started) { endLayerDrag(); return; } // dugme birakilmis
  d.y = e.clientY;
  if (!d.started) {
    if (Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < GRIP_START_PX) return;
    if (!startLayerDrag(d)) { endLayerDrag(); return; }
  }
  e.preventDefault();
  followGhost(d.ghost, e.clientX, e.clientY);
  updateLayerDrag();
  autoScroll(e);
}
function layerUp(e) {
  if (layerDrag && e.pointerId === layerDrag.pointerId) finishLayerDrag(e.clientY);
}
function layerCancel(e) {
  if (layerDrag && e.pointerId === layerDrag.pointerId) endLayerDrag();
}

function wireLayerDrag(head, id) {
  head.addEventListener('keydown', (e) => layerKey(e, id));
  // Tik basligi odaklar (yakalama asamasi, dugmenin kendi isinden once). Chromium ve Firefox dugmeyi odaklar: odak zaten
  // baslikta, dokunulmaz. WebKit dugmeye tikta odak vermez, tutamak da basmayi engeller: o zaman baslik odaklanir
  head.addEventListener('click', () => {
    const a = document.activeElement;
    if (a && head.contains(a)) return;
    try { head.focus({ preventScroll: true }); } catch { /* odak verilemedi */ }
  }, true);
  head.addEventListener('pointerdown', (e) => {
    if (layerDrag) {
      if (layerDrag.started && layerDrag.head.isConnected) return;
      endLayerDrag(); // bekleyen ya da yeniden kurulan basliktaki eski surukleme biter
    }
    if (!isAuthorAdmin() || (e.button !== undefined && e.button !== 0)) return;
    const fromGrip = inGrip(e.target);
    if (!fromGrip) {
      if (e.pointerType === 'touch') return; // dokunmatikte baslik listeyi kaydirir; tasima tutamaktan
      if (e.target && typeof e.target.closest === 'function' && e.target.closest('button, input, select, textarea, a')) return;
    } else if (e.pointerType !== 'touch') {
      // farede metin secimi yok. Dokunmada kaydirmayi CSS (touch-action) kapatir: WebKit'te basmayi engellemek tutamaga
      // dokunusun tikini (menu) da yutardi
      e.preventDefault();
    }
    layerDrag = { id, head, pointerId: e.pointerId, x0: e.clientX, y0: e.clientY, y: e.clientY, started: false, ids: null };
    layerListen(true);
  });
  // Yalniz basligin kendi yakalamasi: dokunmada tarayici imleci tutamaktaki svg'ye ortuk yakalar; baslik yakalamayi alinca
  // svg'nin lostpointercapture'i basliga kabarir ve suruklemeyi baslar baslamaz bitirirdi (v51 sinama, gercek parmak)
  head.addEventListener('lostpointercapture', (e) => {
    if (e && e.target && e.target !== head) return;
    if (layerDrag && layerDrag.head === head && layerDrag.started) endLayerDrag();
  });
}

// Oge satiri tutamagi. Fare ve kalem: satirin kendi HTML surukle-birakmasi (tutamak yalniz isaret). Dokunmatik: tutamaktan
// surukleme (parmagin altindaki blok ve satir, ayni yerlestirme cizgisi ve birakma kurallari); satirin uzun basis menusu
// tutamakta baslamaz, satirin geri kalani bugunku gibi (kaydirma, uzun basis menusu). Tutamaga tik: oge menusu.
function wireItemGrip(grip, row, key, id) {
  grip.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch' || !isAuthorAdmin()) return;
    e.stopPropagation(); // satirin uzun basis menusu baslamaz; kaydirmayi CSS (touch-action) kapatir, tik (menu) kalir
    row.draggable = false;
    if (touchDrag) endTouchDrag();
    touchDrag = { key, grip, row, pointerId: e.pointerId, x0: e.clientX, y0: e.clientY, started: false, block: null, hit: null, ghost: null };
    touchListen(true);
  });
  // Android'in uzun basis menusu tutamakta (surukleme baslamadan once bile) acilmaz
  grip.addEventListener('contextmenu', (e) => {
    if (!touchDrag || touchDrag.grip !== grip) return;
    e.preventDefault();
    e.stopPropagation();
  });
  grip.addEventListener('click', (e) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey) return; // coklu secim satirin kendi tikinda
    e.stopPropagation();
    if (performance.now() < swallowClickUntil) return;
    openItemMenu(row.querySelector('.row-more') || grip, id);
  });
}

// Parmak pencere duzeyinde izlenir: surukleme surerken satir yeniden kurulursa (ikinci masanin yamasi) eski tutamak DOM'dan
// duser ve olaylari ona bir daha gelmez; dinleyici tutamakta olsaydi etiket ve liste takili kalirdi (v51 sinama)
function touchListen(on) {
  const f = on ? 'addEventListener' : 'removeEventListener';
  window[f]('pointermove', touchMove, true);
  window[f]('pointerup', touchUp, true);
  window[f]('pointercancel', touchCancel, true);
}

function touchMove(e) {
  const d = touchDrag;
  if (!d || e.pointerId !== d.pointerId) return;
  if (!d.started) {
    if (Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < GRIP_START_PX) return;
    if (!store.connected) { toast(offlineWriteText(), 'warn'); endTouchDrag(); return; }
    startTouchDrag(d);
  }
  e.preventDefault();
  d.at = { clientX: e.clientX, clientY: e.clientY };
  touchOver(d, e);
  autoScroll(e);
}
function touchUp(e) {
  const d = touchDrag;
  if (!d || e.pointerId !== d.pointerId) return;
  if (d.started) {
    touchOver(d, e);
    const block = d.block;
    if (block && dropTargets.has(block)) dropFinish(block, dropTargets.get(block), { target: d.hit, clientX: e.clientX, clientY: e.clientY });
  }
  endTouchDrag();
}
function touchCancel(e) {
  if (touchDrag && e.pointerId === touchDrag.pointerId) endTouchDrag();
}

function startTouchDrag(d) {
  d.started = true;
  if (!picked.has(d.key)) { picked = new Set([d.key]); pickAnchor = d.key; paintPicked(); }
  dragPayload = payloadOf(picked);
  if (listBox) listBox.classList.add('dragging');
  d.ghost = el('div.drag-ghost.follow-ghost', { 'aria-hidden': 'true' }, svgIcon('layers'), el('span', {}, describeCount(dragPayload)));
  document.body.append(d.ghost);
  followGhost(d.ghost, d.x0, d.y0);
}

function touchOver(d, e) {
  followGhost(d.ghost, e.clientX, e.clientY);
  const hit = typeof document.elementFromPoint === 'function' ? document.elementFromPoint(e.clientX, e.clientY) : null;
  const near = hit && typeof hit.closest === 'function' ? hit.closest('.layer') : null;
  const block = near && dropTargets.has(near) && listBox && listBox.contains(near) ? near : null;
  if (d.block && d.block !== block) leaveBlock(d.block);
  d.block = block;
  d.hit = hit;
  if (block) dropOver(block, dropTargets.get(block), { target: hit, clientX: e.clientX, clientY: e.clientY });
  else clearLine();
}

function endTouchDrag() {
  const d = touchDrag;
  touchDrag = null;
  touchListen(false);
  if (!d || !d.started) return;
  swallowClickUntil = performance.now() + 400;
  dragPayload = null;
  clearLine();
  stopAutoScroll();
  if (d.ghost) d.ghost.remove();
  if (d.block) leaveBlock(d.block);
  if (listBox) {
    listBox.classList.remove('dragging');
    listBox.querySelectorAll('.drop-ok, .drop-no').forEach((n) => n.classList.remove('drop-ok', 'drop-no'));
  }
}

async function deleteLayer(layer, real) {
  const view = store.view();
  const name = layerName(layer);
  const nItems = view.items.filter((i) => i.layerId === layer.id).length;
  const nCountries = Object.values(view.countries || {}).filter((c) => c.layerId === layer.id).length;
  const count = nItems + nCountries;
  const others = real.filter((l) => l.id !== layer.id);
  // SPEC-v25 5.15: katmandaki komutanliklar silinirse disaridaki baglilarin bagi kalkar
  const lostLinks = linksLostLine(linksLost(store.raw.items, view.items.filter((i) => i.layerId === layer.id).map((i) => i.id)));
  if (!count) {
    if (!await confirmBox(t('"{name}" katmanı silinsin mi?', 'Delete the "{name}" layer?', { name }), { okLabel: t('Sil', 'Delete'), danger: true })) return;
    await guard(op('layer:delete', { id: layer.id }), t('Katman silindi', 'Layer deleted'));
    return;
  }
  const moveRadio = el('input', { type: 'radio', name: 'del-mode', value: 'move', checked: others.length > 0, disabled: !others.length });
  const delRadio = el('input', { type: 'radio', name: 'del-mode', value: 'delete', checked: !others.length });
  const target = el('select.select', { disabled: !others.length, 'aria-label': t('Hedef katman', 'Target layer') });
  for (const l of others) target.append(el('option', { value: l.id }, layerName(l)));
  // SPEC-v47 A1: katmandaki ulkelerin topragi; "İçerikle birlikte sil" secilince sorulur
  const states = view.items.filter((i) => i.layerId === layer.id && i.type === 'polygon' && i.kind === 'state').map((i) => store.rawItem(i.id) || i);
  const L = states.length ? await bring(() => import('../countries-state.js')) : null; // masa modulu: delegenin ilk yukune girmez
  const rows = L ? await L.landRows(states) : [];
  const land = L ? L.landChoice(rows) : {};
  // v49 H-9: silinen katman da Ctrl+Z ile doner; yalniz adim tavanini asan icerik donmez (tekli silme sorusuyla ayni olcu)
  const viewers = store.raw.profiles.filter((p) => p.role !== 'admin').length;
  const undoable = deleteStepBytes(store.raw.items.filter((i) => i.layerId === layer.id), viewers, store.raw.items) <= UNDO_STEP_BYTES;
  const delText = undoable
    ? t('İçerikle birlikte sil ({n} öğe; {mod}Z geri alır)', nItems === 1 ? 'Delete together with the content (1 item; {mod}Z undoes it)' : 'Delete together with the content ({n} items; {mod}Z undoes it)', { n: nItems, mod: modLabel() })
    : t('İçerikle birlikte sil ({n} öğe; geri alınamayacak kadar büyük)', 'Delete together with the content ({n} items; too large to undo)', { n: nItems });
  const landBox = land.node ? el('div.indent', { hidden: moveRadio.checked }, land.node) : null;
  if (landBox) for (const x of [moveRadio, delRadio]) x.addEventListener('change', () => { landBox.hidden = moveRadio.checked; });
  const body = el('div.stack', {},
    el('p', {}, t('"{name}" katmanında {n} öğe/ülke değişikliği var. Ne yapılsın?', count === 1 ? 'The "{name}" layer holds 1 item or country change. What should happen to it?' : 'The "{name}" layer holds {n} items/country changes. What should happen to them?', { name, n: count })),
    el('label.check', {}, moveRadio, el('span', {}, t('İçeriği şu katmana taşı:', 'Move the content to this layer:'))),
    el('div.indent', {}, target),
    el('label.check.danger-text', {}, delRadio, el('span', {}, nItems
      ? delText
      : t('Katmanı sil', 'Delete the layer'))),
    landBox,
    lostLinks ? el('small.muted.block', {}, lostLinks) : null,
    // Sunucu ulke degisikliklerini silmez, katmansiz birakir (v3fix dogrulama S Y-2)
    nCountries ? el('small.muted.block', {}, t('{n} ülke değişikliği silinmez; katmansız kalır ve yalnız Kriz Masasına görünür.', nCountries === 1 ? '1 country change is not deleted; it stays without a layer and is visible only to the Crisis Staff.' : '{n} country changes are not deleted; they stay without a layer and are visible only to the Crisis Staff.', { n: nCountries })) : null);
  const r = await modal({
    title: t('Katmanı sil', 'Delete layer'),
    body,
    actions: [
      { label: t('Vazgeç', 'Cancel'), value: null },
      { label: t('Sil', 'Delete'), kind: 'danger', onClick: () => (moveRadio.checked ? { move: target.value } : { move: null }) },
    ],
  });
  if (!r) return;
  if (!r.move && rows.some((x) => x.homes.length) && !land.keep()) {
    const sent = await L.deleteWithLand(rows, { last: { kind: 'layer:delete', id: layer.id }, what: { tr: `${layer.name || layer.nameEn} katmanı`, en: `the layer ${layer.nameEn || layer.name}` } });
    if (sent) toast(`${t('Katman ve içeriği silindi', 'Layer and its content deleted')}. ${L.landBackText(rows, sent)}`, 'ok', 7000);
    return;
  }
  const payload = { id: layer.id };
  if (r.move) payload.moveItemsTo = r.move;
  await guard(op('layer:delete', payload), r.move ? t('Katman silindi, içerik taşındı', 'Layer deleted, content moved') : t('Katman ve içeriği silindi', 'Layer and its content deleted'));
}

// "Kimler gorebilir?": katman modu + izinliler; istenirse icindeki her seyi katmana bagla
export async function openBulkVisibility(layerArg) {
  const layer = store.rawLayer(layerArg.id) || layerArg;
  const vis = layer.visibility || { mode: 'admin', allowedProfiles: [], allowedGroups: [] };
  const groups = [...store.raw.groups].sort((a, b) => localeCompare(pick(a, 'name'), pick(b, 'name')));

  const modeInputs = {};
  const modeBox = el('div.seg-list');
  const MODES = [
    ['public', t('Herkes', 'Everyone'), t('Tüm delegeler ve gözlemciler görür', 'All delegates and observers see it')],
    ['admin', t('Sadece Kriz Masası', 'Crisis Staff only'), t('Delegeler görmez', 'Delegates do not see it')],
    ['custom', t('Seçili taraflar', 'Selected parties'), t('Yalnız aşağıda işaretlenen taraflar ve gruplar görür', 'Only the parties and groups ticked below see it')],
  ];
  for (const [mode, modeText, sub] of MODES) {
    const r = el('input', { type: 'radio', name: 'bulk-mode', value: mode, checked: vis.mode === mode });
    modeInputs[mode] = r;
    modeBox.append(el('label.check.opt', {}, r, el('span', {}, el('strong', {}, modeText), el('small.muted.block', {}, sub))));
  }
  const groupChecks = groups.map((g) => {
    const cb = el('input', { type: 'checkbox', value: g.id, checked: (vis.allowedGroups || []).includes(g.id) });
    const members = store.raw.profiles.filter((p) => (p.groupIds || []).includes(g.id)).length;
    return { cb, node: el('label.check', {}, cb, el('span.swatch-dot', { style: { background: g.color } }), el('span', {}, pick(g, 'name')), el('small.muted', {}, ' ', t('{n} üye', members === 1 ? '{n} member' : '{n} members', { n: members }))) };
  });
  // v24: tarafin tek satiri (taraf-tasarim.md 5)
  const parties = partyVisibilityPicker({ state: store.raw, profileIds: vis.allowedProfiles, prefix: 'lvis', onChange: () => refresh() });
  const setAll = (on) => {
    groupChecks.forEach(({ cb }) => { cb.checked = on; });
    if (on) parties.selectAll(); else parties.clear();
  };
  const customBox = el('div.custom-box', {},
    el('div.row.between', {}, el('span.section-title', {}, t('Kimler', 'Who')),
      el('span.row', {},
        el('button.btn.sm.ghost', { type: 'button', onclick: () => { setAll(true); refresh(); } }, t('Tümünü seç', 'Select all')),
        el('button.btn.sm.ghost', { type: 'button', onclick: () => { setAll(false); refresh(); } }, t('Temizle', 'Clear')))),
    el('div.check-cols', {},
      el('div', {}, el('div.col-title', {}, t('Kabineler (grup)', 'Cabinets (groups)')), groupChecks.length ? groupChecks.map((x) => x.node) : el('small.muted', {}, t('Kabine yok', 'No cabinets'))),
      el('div', {}, el('div.col-title', {}, t('Taraflar', 'Parties')), parties.node)));
  // yikici secenek varsayilan degil (docs/denetim/C.md D1): isaretlenmezse ogelerin kendi ayarlari korunur
  const resetCb = el('input', { type: 'checkbox', checked: false });
  const summary = el('div.vis-summary');

  function current() {
    const mode = Object.keys(modeInputs).find((m) => modeInputs[m].checked) || 'admin';
    return {
      mode,
      allowedProfiles: mode === 'custom' ? parties.ids() : [],
      allowedGroups: mode === 'custom' ? groupChecks.filter((x) => x.cb.checked).map((x) => x.cb.value) : [],
    };
  }
  function refresh() {
    const v = current();
    customBox.hidden = v.mode !== 'custom';
    const who = viewersOf({ ...v, isPublic: v.mode === 'public' });
    const n = viewerParties(who, store.raw.factions).length; // v24: kart sayisi; adlar giris adlaridir
    clear(summary);
    summary.append(el('strong', {}, who.length
      ? t('Bu katmanı {n} taraf görecek', n === 1 ? '1 party will see this layer' : '{n} parties will see this layer', { n })
      : t('Bu katmanı yalnız Kriz Masası görecek', 'Only the Crisis Staff will see this layer')),
    // Element.append null'i "null" metnine cevirir (son kabul O-1): bos ise hic eklenmez
    ...(who.length ? [el('span.muted', {}, ` (${who.map((p) => pick(p, 'displayName')).join(', ')})`)] : []));
  }
  const advanced = el('details.adv', {},
    el('summary', {}, t('Gelişmiş', 'Advanced')),
    el('label.check.opt', {}, resetCb, el('span', {},
      el('strong', {}, t('İçindeki öğelerin kendi ayarlarını da sil', 'Also remove the items\' own settings')),
      el('small.muted.block', {}, t('İşaretlemezseniz yalnız katmanın ayarı değişir; kendi görünürlüğü olan öğeler (ör. yalnız bir tarafa açık birlik) olduğu gibi kalır. İşaretlerseniz bu öğelerin ve katmandaki ülke değişikliklerinin ayarları kalıcı olarak silinir; hepsi katmanın ayarını kullanır.',
        'If you leave this unticked, only the layer\'s setting changes; items with their own visibility (e.g. a unit open to a single party) stay as they are. If you tick it, the settings of those items and of the country changes in this layer are removed for good; all of them use the layer\'s setting.')))));
  const body = el('div.stack.bulk-vis', {},
    el('p.muted', {}, t('Katman: ', 'Layer: '), el('strong', {}, layerName(layer))),
    modeBox, customBox, summary, advanced);
  body.addEventListener('change', refresh);
  refresh();

  await modal({
    title: t('Kimler görebilir?', 'Who can see this?'),
    body,
    wide: true,
    actions: [
      { label: t('Vazgeç', 'Cancel'), value: null },
      {
        label: t('Uygula', 'Apply'), kind: 'primary',
        onClick: async () => {
          const v = current();
          if (v.mode === 'custom' && !v.allowedProfiles.length && !v.allowedGroups.length) {
            if (!await confirmBox(t('Hiç kimse seçilmedi; katmanı yalnız Kriz Masası görecek. Devam edilsin mi?', 'Nobody is selected; only the Crisis Staff will see the layer. Continue?'))) return false;
          }
          const r = await guard(op('layer:applyVisibility', { id: layer.id, visibility: v, resetItems: resetCb.checked }));
          if (r === undefined) return false;
          const n = r && Number.isFinite(r.count) ? r.count : 0;
          toast(resetCb.checked
            ? t('Görünürlük uygulandı ({n} öğe katmana bağlandı)', 'Visibility applied ({ni} linked to the layer)', { n, ni: nItems(n) })
            : t('Katmanı kimlerin göreceği güncellendi', 'Who sees the layer was updated'), 'ok');
          return true;
        },
      },
    ],
  });
}

// ---------------------------------------------------------------- acilis

async function loadDeps() {
  const [render, icons, countries] = await Promise.allSettled([
    import('../render.js'), import('../icons.js'), import('../countries.js'),
  ]);
  deps = {
    render: render.status === 'fulfilled' ? render.value : null,
    icons: icons.status === 'fulfilled' ? icons.value : null,
    countries: countries.status === 'fulfilled' ? countries.value : null,
  };
  scheduleRender(true);
}

export function init(ctx) {
  ctxRef = ctx;
  const pane = document.getElementById('panel-layers');
  root = document.getElementById('layers-host') || pane;
  if (!root) return;
  scroller = pane || root;
  collapsed = new Set(lsGet(LS_COLLAPSED, []) || []);
  countriesOpen = lsGet(LS_COUNTRIES_OPEN, true) !== false;
  buildShell();
  // SPEC-v31 5: surukleme kenara gelince liste kayar
  scroller.addEventListener('dragover', autoScroll);
  scroller.addEventListener('drop', stopAutoScroll);
  // kullanici paneli kendisi kaydirinca tasinan katmani izleme biter
  for (const ev of ['wheel', 'touchstart', 'pointerdown']) scroller.addEventListener(ev, stopFollow, { passive: true });
  // meta yama (kayit saati, cevrimici, gunluk) listeyi degistirmez (genel denetim Y1, O7); savas yamasi da (SPEC-v18 5),
  // yalniz girisin tarafi degistiyse rozetteki taraf sayisi tazelenir (v24)
  let linkSig = partyLinkSig(store.raw.factions);
  store.on('change', (d) => {
    const was = linkSig;
    if (!d || d.full || d.war) linkSig = partyLinkSig(store.raw.factions);
    if (panelNeedsRender(d) || was !== linkSig) scheduleRender();
  });
  // Duzeltme I-2: gizliyken gelen secimin kaydirmasi sekme acilinca (cizim gerekiyorsa cizimin sonunda markSelection)
  store.on('leftTab', (key) => {
    if (key !== 'layers') return;
    if (dirtyWhileHidden) { dirtyWhileHidden = false; scheduleRender(true); } else if (scrollWanted) markSelection();
  });
  store.on('layerToggle', () => scheduleRender(true));
  store.on('viewAs', () => scheduleRender(true));
  store.on('selection', () => markSelection(true));
  store.on('multiSelection', paintFromMulti); // SPEC-v16 3.1
  store.on('activeLayer', () => scheduleRender(true));
  store.on('countriesLoaded', () => scheduleRender(true));
  store.on('admin1Loaded', () => scheduleRender(true));
  // baglanti yokken yazan dugmeler pasif (ogle turu; gece 9 Kas O4 kalibi)
  store.on('connection', () => syncOfflineControls(root, store.connected));
  loadDeps();
  renderList();
}

export { init as initLayersPanel };

export function getCtx() {
  return ctxRef;
}
