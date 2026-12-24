// Zorby Map: kurgusal Model BM kriz haritasi. Gelismeler panelinde "Hazir guncellemeler" bolumu (SPEC-v16 6, kol D).
// Zararsiz arayuz kodu. panels/updates.js rebuild() Bulten bolumunden sonra buildPreparedSection() cagirir; null
// donerse hicbir sey eklenmez. Bolum yalniz Kriz Masasinda (taraf gozunde, sunumda ve delegede null; D-1).
//
// Bolum kendi dinleyicisiyle yenilenir (K-10, D-2): paket yamasi `session: { prepared }` meta yamadir (harita ve oteki
// paneller yeniden cizilmez); tam durumda ya da d.sessionKeys 'prepared' icerirken liste yeniden kurulur.
// Icerik (not, gorseller, gorunurluk, konum) var olan yazma kutusunda duzenlenir: bindComposer ile updates.js'in
// verdigi kancalar (draft.preparedId kipi). Baslik, acilacaklar ve tur ayari Ayarlar penceresinde. Yayin onay
// penceresinden sonra TEK sunucu islemidir (prepared:publish); geri alinamaz.
import { store } from '../store.js';
import { op } from '../api.js';
import { el, clear, toast, confirmBox, modal, errorMessage, showFieldError } from '../ui.js';
import { svgIcon } from '../map.js';
import { markWrite, syncOfflineControls } from '../offline.js';
import { t, pick } from '/shared/i18n.js';
import { matchesVisibility } from '/shared/visibility.js';
import { viewerParties, partyNames } from '../party-count.js';
import { droppedText } from '../round-text.js';
import { bulletinVisibility, bulletinMediaIds, BULLETIN_PINNED_MAX, isPinned } from '/shared/bulletins.js';
import {
  revealPlan, PREPARED_MAX, PREPARED_TITLE_MAX, PREPARED_ROUND_NAME_MAX, PREPARED_REVEAL_MAX, revealCount,
} from '/shared/prepared.js';
import { crisisKind, CRISIS_START_MAX } from '/shared/crises.js';

const OPEN_KEY = 'zorby.preparedOpen';
const NOTE_CHARS = 300;

let section = null; // son kurulan bolum (rebuild her seferinde yenisini ister)
let body = null;
let countNode = null;
let listening = false;
let pendingFocus = null; // { id, sel } ya da { id: null, sel: '.prep-new' }
let rowButtons = new Map(); // paket kimligi -> { '.prep-publish': dugme, ..., first, last } (son cizim)
let newButton = null;
// updates.js kancalari (bindComposer). Varsayilanlar sessiz: bolum yazma kutusu olmadan da cizilir (testler).
let hooks = {
  editPrepared: () => {}, editingId: () => null, touch: () => {}, reset: () => {}, orphan: () => {},
  ownPublish: () => ({ done: () => {}, cancel: () => {} }),
};

export function bindComposer(h) {
  hooks = { ...hooks, ...(h || {}) };
}

const visibleHere = () => store.isAdmin() && !store.isViewingAs() && !store.isPresenting();

export function preparedList() {
  const s = store.raw && store.raw.session;
  return s && Array.isArray(s.prepared) ? s.prepared : [];
}
const findPkg = (id) => preparedList().find((p) => p && p.id === id) || null;

function openPref() {
  try { return localStorage.getItem(OPEN_KEY) !== '0'; } catch { return true; }
}
function saveOpenPref(on) {
  try { localStorage.setItem(OPEN_KEY, on ? '1' : '0'); } catch { /* gizli pencere: tercih kalmaz */ }
}

// ---------------------------------------------------------------- metinler (saf)

export function pkgTitle(p) {
  if (p && p.title) return p.title;
  const text = p && typeof p.text === 'string' ? p.text.replace(/\s+/g, ' ').trim() : '';
  if (text) return text.length > 60 ? `${text.slice(0, 59)}…` : text;
  return t('Adsız hazır güncelleme', 'Untitled prepared update');
}

const partiesOf = (profiles) => (profiles || []).filter((p) => p && p.role !== 'admin');

// "Kimler gorecek": custom'da taraf ve grup adlari
export function audienceText(vis, profiles = [], groups = [], factions = []) {
  const v = bulletinVisibility(vis);
  if (v.mode === 'public') return t('Herkes', 'Everyone');
  if (v.mode === 'admin') return t('Sadece Kriz Masası', 'Crisis Staff only');
  const names = partyNames(partiesOf(profiles).filter((p) => matchesVisibility(v, p)), partiesOf(profiles), factions); // v24: kart adlari
  const gnames = (groups || []).filter((g) => v.allowedGroups.includes(g.id)).map((g) => pick(g, 'name') || t('Adsız grup', 'Untitled group'));
  if (!names.length) return t('Seçili taraflar: henüz kimse (yalnız Kriz Masası)', 'Selected parties: nobody yet (Crisis Staff only)');
  const list = names.slice(0, 8).join(', ') + (names.length > 8 ? t(' ve {n} taraf daha', ' and {n} more parties', { n: names.length - 8 }) : '');
  return gnames.length ? `${list} (${t('gruplar', 'groups')}: ${gnames.join(', ')})` : list;
}

function shortVis(vis, profiles, factions) {
  const v = bulletinVisibility(vis);
  if (v.mode === 'public') return t('Herkes', 'Everyone');
  if (v.mode === 'admin') return t('Sadece Kriz Masası', 'Crisis Staff only');
  const n = viewerParties(partiesOf(profiles).filter((p) => matchesVisibility(v, p)), factions).length;
  return n ? t('{n} taraf', n === 1 ? '{n} party' : '{n} parties', { n }) : t('Seçili: kimse', 'Selected: nobody');
}

function revealParts({ items = 0, layers = 0, countries = 0 }) {
  const parts = [];
  if (items) parts.push(t('{n} öğe', items === 1 ? '{n} item' : '{n} items', { n: items }));
  if (layers) parts.push(t('{n} katman', layers === 1 ? '{n} layer' : '{n} layers', { n: layers }));
  if (countries) parts.push(t('{n} ülke değişikliği', countries === 1 ? '{n} country change' : '{n} country changes', { n: countries }));
  return parts.join(', ');
}

// Yayin onayi metni (saf; testler dogrudan sinar). state: Kriz Masasinin ham durumu. Doner:
// { lines: [{ text, warn? }], blocked: metin | null, plan }
export function publishSummary(state, pkg, { editing = false } = {}) {
  const s = state || {};
  const profiles = s.profiles || [];
  const vis = bulletinVisibility(pkg.visibility);
  // gorunurluk listesinden artik olmayan taraflar sunucudaki gibi budanir
  const pids = new Set(profiles.map((p) => p.id));
  const gids = new Set((s.groups || []).map((g) => g.id));
  const target = { ...vis, allowedProfiles: vis.allowedProfiles.filter((id) => pids.has(id)), allowedGroups: vis.allowedGroups.filter((id) => gids.has(id)) };
  const had = vis.mode === 'custom' && vis.allowedProfiles.length + vis.allowedGroups.length > 0;
  const nobody = target.mode === 'admin' || (target.mode === 'custom' && !target.allowedProfiles.length && !target.allowedGroups.length);
  const plan = revealPlan(s, pkg, target);
  const lines = [];
  const text = typeof pkg.text === 'string' ? pkg.text.trim() : '';
  const media = bulletinMediaIds(pkg).length;
  lines.push({ text: text ? (text.length > NOTE_CHARS ? `${text.slice(0, NOTE_CHARS - 1)}…` : text) : t('(not yok)', '(no note)'), note: true });
  if (media) lines.push({ text: t('{n} görsel', media === 1 ? '{n} image' : '{n} images', { n: media }) });
  lines.push({ text: `${t('Kimler görecek', 'Who will see it')}: ${audienceText(target, profiles, s.groups, s.factions)}` });
  const open = revealParts({ items: plan.items.length, layers: plan.layers.length, countries: plan.countries.length });
  lines.push({ text: open ? t('Haritada açılacak: {list}', 'Revealed on the map: {list}', { list: open }) : t('Haritada açılacak bir şey yok.', 'Nothing will be revealed on the map.') });
  const already = plan.unchanged.items + plan.unchanged.layers + plan.unchanged.countries;
  if (already) lines.push({ text: t('Zaten açık: {n}', 'Already visible: {n}', { n: already }) });
  const skipped = plan.skipped.items.length + plan.skipped.layers.length + plan.skipped.countries.length;
  if (skipped) lines.push({ text: t('Artık olmayan {n} şey atlanacak.', '{n} things that no longer exist will be skipped.', { n: skipped }), warn: true });
  if (plan.stayHidden) {
    lines.push({ text: t('Açılan katmanlarda kendi görünürlüğü olan {n} öğe gizli kalacak.', '{n} items with their own visibility in the revealed layers stay hidden.', { n: plan.stayHidden }), warn: true });
  }
  if (plan.skipped.anchor) lines.push({ text: t('Bağlı öğe artık yok; bülten haritada yer göstermeden gider.', 'The linked item no longer exists; the bulletin goes out without a map location.'), warn: true });
  if (plan.anchorHidden) lines.push({ text: t('Bağlı öğe bu kitleye gizli kalacak; bülten haritada yer göstermeden gider.', 'The linked item stays hidden from this audience; the bulletin goes out without a map location.'), warn: true });
  if (pkg.pinned === true) lines.push({ text: t('Bülten sabitlenecek.', 'The bulletin will be pinned.') });
  if (pkg.saveRound === true) {
    const name = pkg.roundName || t('tarihli varsayılan ad', 'default dated name');
    lines.push({ text: t('Önce kayıt noktası alınacak: {name}. Bu kayda dönmek açılan öğeleri yeniden gizler; bülten kalır.',
      'A save point will be taken first: {name}. Returning to this save point hides the revealed items again; the bulletin stays.', { name }) });
  }
  if (editing) lines.push({ text: t('Yazma kutusundaki kaydedilmemiş değişiklikler yayına girmez.', 'Unsaved changes in the writing box are not published.'), warn: true });
  lines.push({ text: t('Yayın geri alınamaz. Bülteni sonra silebilir, öğeleri elle gizleyebilirsiniz.', 'Publishing cannot be undone. You can delete the bulletin and hide items by hand afterwards.'), strong: true });
  let blocked = null;
  if (!text && !media) blocked = t('Bülten boş olamaz: bir not yazın ya da görsel ekleyin', 'The bulletin cannot be empty: write a note or add an image');
  else if (target.mode === 'custom' && nobody && had) blocked = t('Bu güncellemenin kitlesindeki taraflar artık yok; görünürlüğü seçin', 'The parties this update was meant for no longer exist; choose who can see it');
  else if (revealCount(pkg) && nobody) blocked = t('Yalnız Kriz Masasına görünen bir güncelleme haritada bir şey açamaz; görünürlüğü seçin', 'An update visible only to the Crisis Staff cannot reveal anything on the map; choose who can see it');
  else if (pkg.pinned === true && (s.bulletins || []).filter(isPinned).length >= BULLETIN_PINNED_MAX) {
    blocked = t('En fazla {n} bülten sabitlenebilir; önce birinin sabitlemesini kaldırın', 'At most {n} bulletins can be pinned; unpin one first', { n: BULLETIN_PINNED_MAX });
  } else if (plan.tooMany) {
    blocked = t('Bağlı küme çok büyük: en fazla {n} varlık birlikte yayınlanabilir', 'The linked set is too large: at most {n} entities can be published together', { n: PREPARED_REVEAL_MAX });
  }
  return { lines, blocked, plan };
}

// Satir kalkinca odagin gidecegi yer (K-16): sonraki satir, yoksa onceki, liste bosaldiysa "Yeni hazir guncelleme"
export function focusAfterRemoval(ids, removedId) {
  const i = ids.indexOf(removedId);
  const rest = ids.filter((x) => x !== removedId);
  if (!rest.length) return null;
  return i >= 0 && i < rest.length ? rest[i] : rest[rest.length - 1];
}

// ---------------------------------------------------------------- bolum

export function buildPreparedSection() {
  // D-1: delege panelinde de cagrilir; Kriz Masasi degilse, taraf gozunde ve sunumda bolum yok
  if (!visibleHere()) { section = null; body = null; return null; }
  if (!listening) {
    listening = true;
    store.on('change', (d) => {
      if (!d || d.full || (Array.isArray(d.sessionKeys) && d.sessionKeys.includes('prepared'))) renderSection();
    });
    store.on('connection', () => { if (section) syncOfflineControls(section, store.connected); });
    // yazma kutusu bir paketi aldi ya da birakti: "Yazma kutusunda" yongasi
    store.on('prepared:editing', () => renderSection());
  }
  const open = openPref();
  countNode = el('span.hist-count', { hidden: true });
  const toggle = el('button.icon-btn.prep-toggle', {
    type: 'button', 'aria-expanded': open ? 'true' : 'false', 'aria-controls': 'prep-body',
    title: open ? t('Daralt', 'Collapse') : t('Genişlet', 'Expand'), 'aria-label': t('Hazır güncellemeleri göster ya da gizle', 'Show or hide prepared updates'),
  }, svgIcon(open ? 'caretDown' : 'caretRight'));
  body = el('div#prep-body.prep-body', { hidden: !open });
  toggle.addEventListener('click', () => {
    const on = body.hidden;
    body.hidden = !on;
    saveOpenPref(on);
    toggle.setAttribute('aria-expanded', on ? 'true' : 'false');
    toggle.title = on ? t('Daralt', 'Collapse') : t('Genişlet', 'Expand');
    clear(toggle);
    toggle.append(svgIcon(on ? 'caretDown' : 'caretRight'));
  });
  section = el('section.hist-section.upd-section.prep-section', { 'aria-labelledby': 'prep-title' },
    el('div.hist-head.prep-head', {},
      el('h4#prep-title.pane-title.zm-sec-label', {}, t('Hazır güncellemeler', 'Prepared updates'), countNode),
      toggle),
    body);
  renderSection();
  return section;
}

function chip(icon, text) {
  return el('span.upd-vis-tag.prep-chip', {}, icon ? svgIcon(icon) : null, el('span', {}, text));
}

function renderSection() {
  if (!section || !body) return;
  if (!visibleHere()) return;
  const list = preparedList();
  countNode.hidden = !list.length;
  countNode.textContent = String(list.length || '');
  clear(body);
  const profiles = store.raw.profiles || [];
  const editing = hooks.editingId();
  if (!list.length) {
    body.append(el('p.upd-muted.prep-help', {}, t('Oturumdan önce bülten ve açılacak öğeleri hazırlayın; oturumda tek tıkla yayınlayın.',
      'Prepare the bulletin and what to reveal before the session; publish it with one click during the session.')));
  }
  const box = el('div.prep-list', { role: 'list' });
  rowButtons = new Map();
  list.forEach((p, i) => {
    const name = pkgTitle(p);
    const v = bulletinVisibility(p.visibility);
    const media = bulletinMediaIds(p).length;
    const r = p.reveal || {};
    const reveal = revealParts({ items: (r.items || []).length, layers: (r.layers || []).length, countries: (r.countries || []).length });
    const btns = { first: i === 0, last: i === list.length - 1 };
    rowButtons.set(p.id, btns);
    const btn = (cls, text, aria, onclick, extra = {}) => {
      const b = markWrite(el(`button.${cls}`, { type: 'button', title: aria, 'aria-label': aria, onclick, ...extra }, text));
      btns[`.${cls.split('.').pop()}`] = b;
      return b;
    };
    box.append(el('div.prep-row', { role: 'listitem', dataset: { id: p.id } },
      el('div.prep-main', { role: 'group', 'aria-label': name },
        el('div.prep-name', { title: name }, name),
        el('div.prep-chips', {},
          chip({ public: 'globe', admin: 'lock', custom: 'users' }[v.mode] || 'eye', shortVis(v, profiles, store.raw.factions)),
          media ? chip('image', t('{n} görsel', media === 1 ? '{n} image' : '{n} images', { n: media })) : null,
          reveal ? chip('eye', t('{list} açılır', '{list} revealed', { list: reveal })) : null,
          p.crises ? chip('flag', p.crises.map((c) => pick(crisisKind(c.kind), 'label')).join(', ')) : null,
          p.saveRound ? chip('history', t('Kayıt noktası', 'Save point')) : null,
          p.pinned ? chip('pin', t('Sabit', 'Pinned')) : null,
          editing === p.id ? chip('edit', t('Yazma kutusunda', 'In the writing box')) : null)),
      el('div.prep-actions', {},
        btn('btn.sm.primary.prep-publish', t('Yayınla', 'Publish'), t('Yayınla: {name}', 'Publish: {name}', { name }), () => openPublishConfirm(p.id)),
        btn('btn.sm.ghost.prep-edit', t('Düzenle', 'Edit'), t('Düzenle: {name}', 'Edit: {name}', { name }), () => editPkg(p.id)),
        btn('btn.sm.ghost.prep-settings', t('Ayarlar', 'Settings'), t('Ayarlar: {name}', 'Settings: {name}', { name }), () => openPreparedSettings(p.id)),
        btn('icon-btn.prep-up', svgIcon('up'), t('Yukarı taşı: {name}', 'Move up: {name}', { name }), () => move(p.id, -1), { disabled: i === 0 }),
        btn('icon-btn.prep-down', svgIcon('down'), t('Aşağı taşı: {name}', 'Move down: {name}', { name }), () => move(p.id, 1), { disabled: i === list.length - 1 }),
        btn('icon-btn.danger.prep-delete', svgIcon('trash'), t('Sil: {name}', 'Delete: {name}', { name }), () => removePkg(p.id)))));
  });
  if (list.length) body.append(box);
  const full = list.length >= PREPARED_MAX;
  body.append(newButton = markWrite(el('button.btn.sm.prep-new', {
    type: 'button', onclick: newPkg, disabled: full,
    title: full ? t('En fazla {n} hazır güncelleme saklanabilir; önce birini silin', 'At most {n} prepared updates can be kept; delete one first', { n: PREPARED_MAX }) : undefined,
  }, svgIcon('plus'), ` ${t('Yeni hazır güncelleme', 'New prepared update')}`)));
  syncOfflineControls(section, store.connected);
  // ucta pasif kalan ok dugmeleri cevrimdisi esitlemesinden sonra yeniden pasif
  for (const r of rowButtons.values()) {
    if (r.first) r['.prep-up'].disabled = true;
    if (r.last) r['.prep-down'].disabled = true;
  }
  restoreFocus();
}

function restoreFocus() {
  const want = pendingFocus;
  if (!want || !body) return;
  const row = want.id ? rowButtons.get(want.id) : null;
  let target = want.id ? (row ? row[want.sel] : null) : newButton;
  if (!target) return;
  pendingFocus = null;
  // uctaki ok pasiflesmisse ayni satirin oteki okuna
  if (target.disabled && row && (want.sel === '.prep-up' || want.sel === '.prep-down')) target = row[want.sel === '.prep-up' ? '.prep-down' : '.prep-up'];
  if (target && typeof target.focus === 'function') target.focus({ preventScroll: true });
}

function queueFocusAfterRemoval(id) {
  const next = focusAfterRemoval(preparedList().map((p) => p.id), id);
  pendingFocus = next ? { id: next, sel: '.prep-publish' } : { id: null, sel: '.prep-new' };
}

// Liste degisince yazma kutusundaki paket artik yoksa (baska sekme yayinladi ya da sildi) kutu normal kipe doner
function checkOrphan() {
  const id = hooks.editingId();
  if (id && id !== NEW_PREPARED && !findPkg(id)) hooks.orphan(id);
}

// ---------------------------------------------------------------- eylemler

// SPEC-v46 AR-23: kayit ilk kaydetmede dogar; vazgecilirse "Adsız hazır güncelleme" kalmaz
export const NEW_PREPARED = 'new';
function newPkg() {
  if (visibleHere()) hooks.editPrepared({ id: NEW_PREPARED });
}

function editPkg(id) {
  const p = findPkg(id);
  if (p) hooks.editPrepared(p);
}

async function move(id, dir) {
  pendingFocus = { id, sel: dir < 0 ? '.prep-up' : '.prep-down' };
  try {
    await op('prepared:move', { id, dir });
  } catch (e) {
    pendingFocus = null;
    toast(errorMessage(e), 'error', 5000);
  }
}

async function removePkg(id) {
  const p = findPkg(id);
  if (!p) return;
  const media = bulletinMediaIds(p).length;
  const ok = await confirmBox(media
    ? t('"{name}" silinsin mi? Görselleri de silinir. Yayınlanmış bir şey değişmez.', 'Delete "{name}"? Its images are deleted too. Nothing published changes.', { name: pkgTitle(p) })
    : t('"{name}" silinsin mi? Yayınlanmış bir şey değişmez.', 'Delete "{name}"? Nothing published changes.', { name: pkgTitle(p) }),
  { okLabel: t('Sil', 'Delete'), danger: true });
  if (!ok) return;
  queueFocusAfterRemoval(id);
  const want = pendingFocus;
  try {
    await op('prepared:delete', { id });
  } catch (e) {
    pendingFocus = null;
    toast(errorMessage(e), 'error', 5000);
    return;
  }
  if (hooks.editingId() === id) hooks.reset();
  toast(t('Hazır güncelleme silindi', 'Prepared update deleted'), 'ok');
  // yama ack'ten once gelip bolumu kurmus olabilir; son cizimde odak yine hedefe (K-16)
  pendingFocus = want;
  renderSection();
}

// ---------------------------------------------------------------- Ayarlar penceresi

function itemName(id) {
  const it = store.rawItem(id);
  return it ? (pick(it, 'title') || t('Adsız öğe', 'Untitled item')) : null;
}
function countryName(code) {
  const ov = store.rawCountry(code);
  return ov ? (pick(ov, 'name') || code) : null;
}

export async function openPreparedSettings(id) {
  const pkg = findPkg(id);
  if (!pkg || !visibleHere()) return;
  const r0 = pkg.reveal || {};
  const work = { items: [...(r0.items || [])], countries: [...(r0.countries || [])], layers: new Set(r0.layers || []) };
  const titleInput = el('input.input.prep-title-input', { type: 'text', maxlength: String(PREPARED_TITLE_MAX), value: pkg.title || '', 'aria-describedby': 'prep-title-hint' });
  titleInput.value = pkg.title || '';
  // SPEC-v42 1.8: yayinla birlikte baslayacak olaylar; secim "Olay başlat" ile ayni pencereden (ulke modulleri gec yuklenir)
  let crises = [...(pkg.crises || [])];
  const crisisHost = el('div.prep-crises', { role: 'list', 'aria-label': t('Yayınlanınca ülkelere ne olsun?', 'What should happen to countries on publishing?') });
  const addCrisis = el('button.btn.sm.prep-add-crisis', { type: 'button', disabled: true }, svgIcon('plus'), ` ${t('Olay ekle', 'Add an event')}`);
  let CR = null;
  const paintCrises = () => {
    clear(crisisHost);
    crisisHost.append(...crises.map((c) => CR.crisisRow(c, () => { crises = crises.filter((z) => z !== c); paintCrises(); addCrisis.focus(); })));
    addCrisis.disabled = crises.length >= CRISIS_START_MAX;
  };
  addCrisis.addEventListener('click', () => CR.openCrisisDialog({ onPick: (c) => { crises.push(c); paintCrises(); } }));
  import('../crisis-ui.js').then((m) => { CR = m; paintCrises(); }, (e) => toast(errorMessage(e), 'error'));
  const listHost = el('div.prep-reveal-list', { role: 'list', 'aria-label': t('Açılacaklar', 'To reveal') });
  const err = el('div.prep-error', { role: 'alert', hidden: true });
  const paintList = () => {
    clear(listHost);
    const rows = [...work.items.map((x) => ['items', x]), ...work.countries.map((x) => ['countries', x])];
    if (!rows.length) listHost.append(el('p.upd-muted', {}, t('Henüz açılacak öğe ya da ülke değişikliği yok.', 'Nothing to reveal yet.')));
    for (const [kind, ref] of rows) {
      const name = kind === 'items' ? itemName(ref) : countryName(ref);
      const kindText = kind === 'items' ? t('Öğe', 'Item') : t('Ülke', 'Country');
      listHost.append(el('div.prep-reveal-row', { role: 'listitem' },
        el('span.prep-reveal-name', {}, name || ref),
        el('span.upd-muted', {}, kindText),
        name ? null : el('span.upd-chip.prep-gone', {}, t('artık yok', 'no longer exists')),
        el('button.btn.sm.ghost', {
          type: 'button', 'aria-label': t('Çıkar: {name}', 'Remove: {name}', { name: name || ref }),
          onclick: () => { work[kind] = work[kind].filter((x) => x !== ref); paintList(); paintAdd(); },
        }, t('Çıkar', 'Remove'))));
    }
  };
  // K-20: coklu secim de sayilir (store.selectedItemIds)
  const addItems = el('button.btn.sm.prep-add-items', { type: 'button' });
  const addCountry = el('button.btn.sm.prep-add-country', { type: 'button' });
  const selIds = () => store.selectedItemIds().filter((x) => store.rawItem(x) && !work.items.includes(x));
  const selCountry = () => {
    const sel = store.selection;
    return sel && sel.kind === 'country' && store.rawCountry(sel.id) && !work.countries.includes(sel.id) ? sel.id : null;
  };
  const paintAdd = () => {
    const n = selIds().length;
    addItems.textContent = n > 1 ? t('Seçili {n} öğeyi ekle', 'Add the {n} selected items', { n }) : t('Seçili öğeyi ekle', 'Add the selected item');
    addItems.disabled = !n;
    addItems.title = n ? '' : t('Önce haritada öğe seçin.', 'Select items on the map first.');
    addCountry.disabled = !selCountry();
    addCountry.textContent = t('Seçili ülkeyi ekle', 'Add the selected country');
    addCountry.title = addCountry.disabled ? t('Haritada değişikliği olan bir ülke seçin.', 'Select a country with a change on the map.') : '';
  };
  addItems.addEventListener('click', () => {
    const ids = selIds();
    const room = PREPARED_REVEAL_MAX - work.items.length;
    if (ids.length > room) toast(t('En fazla {n} öğe açılabilir', 'At most {n} items can be revealed', { n: PREPARED_REVEAL_MAX }), 'error');
    work.items.push(...ids.slice(0, Math.max(0, room)));
    paintList(); paintAdd();
  });
  addCountry.addEventListener('click', () => {
    const c = selCountry();
    if (c) work.countries.push(c);
    paintList(); paintAdd();
  });
  const layerBox = el('div.prep-layers', { role: 'group', 'aria-label': t('Açılacak katmanlar', 'Layers to reveal') });
  const layers = store.raw.layers || [];
  if (!layers.length) layerBox.append(el('p.upd-muted', {}, t('Katman yok.', 'No layers.')));
  for (const l of layers) {
    const box = el('input', { type: 'checkbox' });
    box.checked = work.layers.has(l.id);
    box.addEventListener('change', () => { if (box.checked) work.layers.add(l.id); else work.layers.delete(l.id); });
    layerBox.append(el('label.zm-check.prep-layer', {}, box, el('span', {}, pick(l, 'name') || t('Adsız katman', 'Untitled layer'))));
  }
  // katman listesinde artik olmayan katman (pakette duruyor): sessizce kaybolmasin
  const goneLayers = [...work.layers].filter((x) => !layers.some((l) => l.id === x));
  if (goneLayers.length) layerBox.append(el('p.upd-muted', {}, t('{n} katman artık yok; yayında atlanır.', '{n} layers no longer exist; they are skipped when publishing.', { n: goneLayers.length })));
  const roundBox = el('input.prep-round-check', { type: 'checkbox' });
  roundBox.checked = pkg.saveRound === true;
  const roundName = el('input.input.prep-round-name', {
    type: 'text', maxlength: String(PREPARED_ROUND_NAME_MAX), placeholder: t('Boş bırakılırsa tarihli ad', 'Dated name if left empty'),
    'aria-label': t('Kayıt adı', 'Save point name'),
  });
  roundName.value = pkg.roundName || '';
  roundName.disabled = !roundBox.checked;
  roundBox.addEventListener('change', () => { roundName.disabled = !roundBox.checked; });
  const content = el('div.prep-settings', {},
    el('label.upd-field', {}, el('span.upd-field-label', {}, t('Başlık (yalnız Kriz Masası görür)', 'Title (only the Crisis Staff sees it)')), titleInput),
    el('p#prep-title-hint.upd-muted', {}, t('Başlık yayına girmez; bülten yazma kutusundaki nottur.', 'The title is not published; the bulletin is the note in the writing box.')),
    el('h4.prep-sub', {}, t('Açılacaklar', 'To reveal')),
    el('p.upd-muted', {}, t('Yayında bunlar bültenin kitlesine açılır; zaten açık olan daraltılmaz.', 'When publishing, these open to the bulletin\'s audience; nothing already visible is narrowed.')),
    listHost,
    el('div.prep-add-row', {}, addItems, addCountry),
    el('h4.prep-sub', {}, t('Katmanlar', 'Layers')),
    layerBox,
    el('h4.prep-sub', {}, t('Yayınlanınca ülkelere ne olsun?', 'What should happen to countries on publishing?')),
    crisisHost,
    el('div.prep-add-row', {}, addCrisis),
    el('h4.prep-sub', {}, t('Kayıt noktası', 'Save point')),
    el('label.zm-check.prep-round', {}, roundBox, el('span', {}, t('Yayından önce kayıt noktası al', 'Take a save point before publishing'))),
    roundName,
    err);
  paintList();
  paintAdd();
  await modal({
    title: t('Hazır güncelleme ayarları', 'Prepared update settings'),
    body: content,
    extraClass: 'prep-modal',
    actions: [
      { label: t('Vazgeç', 'Cancel'), value: null },
      {
        label: t('Kaydet', 'Save'), kind: 'primary',
        onClick: async () => {
          const cur = findPkg(id);
          if (!cur) { showFieldError(err, t('Hazır güncelleme bulunamadı; yayınlanmış ya da silinmiş olabilir', 'Prepared update not found; it may have been published or deleted')); return false; }
          const reveal = { items: work.items, layers: [...work.layers], countries: work.countries };
          try {
            const res = await op('prepared:update', {
              id, ifUpdatedAt: pkg.updatedAt, title: titleInput.value, reveal, saveRound: roundBox.checked, roundName: roundName.value.trim() || null,
              ...(pkg.crises || crises.length ? { crises: crises.length ? crises : null } : {}),
            });
            if (res && res.prepared && hooks.editingId() === id) hooks.touch(id, res.prepared.updatedAt, pkg.updatedAt);
          } catch (e) {
            showFieldError(err, errorMessage(e));
            return false;
          }
          toast(t('Hazır güncelleme ayarları kaydedildi', 'Prepared update settings saved'), 'ok');
          return true;
        },
      },
    ],
  });
}

// ---------------------------------------------------------------- yayin onayi

export async function openPublishConfirm(id) {
  const pkg = findPkg(id);
  if (!pkg || !visibleHere()) return;
  // SPEC-v42 1.8: yayinla baslayacak olaylar ve "Ne olacak?" (ayni onizleme)
  const CR = pkg.crises ? await import('../crisis-ui.js').then((m) => m.loadCrisisPlan().then(() => m)).catch((e) => { console.error('[olay]', e); return null; }) : null;
  const sum = publishSummary(store.raw, pkg, { editing: hooks.editingId() === id });
  const line = (l) => el(`p.prep-line${l.warn ? '.is-warn' : ''}${l.note ? '.prep-note' : ''}${l.strong ? '.prep-final' : ''}`, {},
    l.warn ? svgIcon('eye') : null, el('span', {}, l.text));
  const box = el('div.prep-confirm', {},
    ...sum.lines.filter((l) => !l.strong).map(line),
    CR ? el('section.prep-effects', {}, el('h4.prep-sub', {}, t('Ülkelere ne olacak?', 'What will happen to countries?')), el('div.prep-crises', { role: 'list' }, ...pkg.crises.map((c) => CR.crisisRow(c))), CR.crisisPreview(pkg.crises).node) : null,
    ...sum.lines.filter((l) => l.strong).map(line),
    pkg.crises ? el('p.upd-muted', {}, t('Süren olayı Gelişmeler sekmesindeki Dünya bölümünden bitirebilirsiniz.', 'You can end an ongoing event in the World section of the Updates tab.')) : null,
    sum.blocked ? el('p.prep-error', { role: 'alert' }, sum.blocked) : null);
  let outcome = null;
  await modal({
    title: t('Hazır güncelleme yayınlansın mı?', 'Publish this prepared update?'),
    body: box,
    extraClass: 'prep-modal',
    autoFocusInput: false,
    // ilk odak "Vazgec": yanlislikla Enter yayin yapmasin
    onOpen: ({ box: dlg }) => {
      const first = dlg.querySelector('.modal-foot button');
      if (first && typeof first.focus === 'function') first.focus();
      const pub = dlg.querySelectorAll('.modal-foot button')[1];
      if (pub && sum.blocked) pub.disabled = true;
    },
    actions: [
      { label: t('Vazgeç', 'Cancel'), value: null },
      {
        label: t('Yayınla', 'Publish'), kind: 'primary',
        onClick: async () => {
          if (sum.blocked) return false;
          const own = hooks.ownPublish({ text: pkg.text || '', media0: bulletinMediaIds(pkg)[0] || '' });
          const ids = preparedList().map((p) => p.id);
          const next = focusAfterRemoval(ids, id);
          let res;
          try {
            res = await op('prepared:publish', { id, ifUpdatedAt: pkg.updatedAt }, { timeoutMs: 60000 });
          } catch (e) {
            own.cancel();
            outcome = { error: e };
            return true;
          }
          own.done(res && res.bulletin);
          outcome = { res, next };
          return true;
        },
      },
    ],
  });
  if (!outcome) return;
  if (outcome.error) {
    const e = outcome.error;
    toast(e && e.code === 'timeout'
      ? t('Yayının sonucu anlaşılamadı; Gelişmeler listesine bakın.', 'Could not tell whether it was published; check the Updates list.')
      : errorMessage(e), 'error', 7000);
    return;
  }
  if (hooks.editingId() === id) hooks.reset();
  const res = outcome.res || {};
  const rv = res.revealed || {};
  const opened = revealParts(rv);
  const sk = res.skipped || {};
  const skipped = (sk.items || []).length + (sk.layers || []).length + (sk.countries || []).length;
  let msg = opened ? t('Hazır güncelleme yayınlandı; açılan: {list}.', 'Prepared update published; revealed: {list}.', { list: opened }) : t('Hazır güncelleme yayınlandı.', 'Prepared update published.');
  if (skipped) msg += ` ${t('{n} şey artık olmadığı için atlandı.', '{n} things were skipped because they no longer exist.', { n: skipped })}`;
  const ev = res.crises;
  if (ev && ev.started.length) msg += ` ${t('Başlayan olay: {n}.', 'Events started: {n}.', { n: ev.started.length })}`;
  if (ev && ev.failed) msg += ` ${t('{n} olay hiçbir ülkeye işlemediği için başlamadı.', '{n} events did not start because they affect no country.', { n: ev.failed.length })}`;
  if (ev && ev.skipped.length) msg += ` ${t('Olaylarda artık bulunmayan ya da durumu girilmemiş {n} ülke atlandı.', '{n} countries that no longer exist or have no status were skipped in the events.', { n: ev.skipped.length })}`;
  if (res.round) msg += ` ${t('Kayıt noktası alındı.', 'A save point was taken.')}${droppedText(res)}`;
  toast(msg, 'ok', 6000);
  pendingFocus = outcome.next ? { id: outcome.next, sel: '.prep-publish' } : { id: null, sel: '.prep-new' };
  renderSection();
}

// Liste her degistiginde yazma kutusundaki paketin hala var oldugunu denetle
store.on('change', (d) => {
  if (!d || d.full || (Array.isArray(d.sessionKeys) && d.sessionKeys.includes('prepared'))) checkOrphan();
});
