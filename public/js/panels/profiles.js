// Sol panel, Taraflar sekmesi (yalniz Kriz Masasi): taraf kartlari, kabineler (gruplar), giris bilgileri.
// v24 (docs/tasarim-v24/taraf-tasarim.md): masanin gordugu tek nesne taraf kartidir (giris + ordu + renk; shared/party.js
// partyCards). Liste ve ayrinti panels/party-cards.js, pencereler party-dialog.js ve party-delete.js; burada panel iskeleti,
// girisin kendi ayarlari (kabine, yetki, rol, sifre), giris kartlari, toplu ekleme ve kabineler durur.
// Ayni girisle istenen sayida delege girer (docs/SPEC-v4.md 9; 14 Ara 2026: kisi siniri yok). Toplu ekle, Giris bilgileri, Kabineler ve Kriz Masasi hesabi
// "Taraf ekle"nin yanindaki ⋯ menude.
// Sunucu sifreleri yalniz ozet olarak tutar; bu sekmede yeni olusturulan ya da degistirilen
// sifreler yalniz bellekte (creds) durur ve sayfa yenilenince kaybolur.
import { store, onlinePartyCount } from '../store.js';
import { op } from '../api.js';
import { el, clear, toast, modal, confirmBox, guard, escapeHtml, errorMessage, emptyState, showFieldError } from '../ui.js';
import { svgIcon, copyText, popupMenu, textInput, promptText, legacyValue, localeCompare, fieldBox, joinInfo, joinUrl, isLocalHost } from '../map.js';
import { markWrite, syncOfflineControls, offlineMenuItem } from '../offline.js';
import { ROLE_LABELS, validUsername, randomString } from '/shared/schema.js';
import { t, pick, label, getLang } from '/shared/i18n.js';
import { nextColor, nextGroupColor } from '/shared/party.js';
import { qrMarkup } from '../invite-qr-core.js';
import { cardsNow, cardName, markBadge, dialogHead, footButtons } from './party-ui.js';
import { partyCardList, itemsSignature } from './party-cards.js';
import { openPartyDialog } from './party-dialog.js';
import { aloneLine, openDeleteSignIn, openUnlinkSignIn } from './party-delete.js';
// SPEC-v15 5: tarafin acilis gorunumu (satir menusu ve ayrinti satiri public/js/homeview.js'te)
import { homeViewMenuItems, homeViewDetailRow } from '../homeview.js';
// v24: toplu ekleme, eslestirme, ayirma, lejant ve "Birlik koy" (pencereler kendi dosyalarinda)
import { partyTools } from './party-tools.js';
import { sendBulk } from './party-bulk.js';

const PASS_ALPHABET = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROLE_ORDER = { admin: 0, delegate: 1, observer: 2 };

const creds = new Map(); // profileId -> { password, saved: kopyalandi ya da yazdirildi, seen: giris listede goruldu }
let root = null;
let renderPending = false;
let deferred = false;
let openId = null; // ayrintisi acik Kriz Masasi hesabi
let groupsOpen = false; // Kabineler bolumu acik mi
let groupColorOpen = ''; // "Gelişmiş: renk" acik kabine (v38 T2; yeniden cizimde acik kalsin)
let itemsSig = ''; // acik kartin ikon sayilari

export function generatePassword(len = 10) {
  return randomString(len, PASS_ALPHABET);
}

// Taraf tonu kurali (shared/party.js nextColor; tasarim 4.3, SPEC-v38 Kisim 2): hesap, ordu ve lejant satirlari tek sayimda;
// tarafsiz gri hic onerilmez, tonlar bitince en az kullanilan ve var olanlara en uzak ton. Belirlenimci.
function randomColor(extraUsed = []) {
  return nextColor(store.raw, extraUsed);
}

// Taraflar yalniz Kriz Masasinin kendi gorunumunde vardir: "taraf gozuyle bak" kipinde panel bos kalir ve yazan
// islevler calismaz (SPEC-v11 karar 8, YT-1). Sekme gizli olsa da baska bir yoldan (kisayol, baska modul) tetiklenmesin.
function isAdminNow() {
  return store.isAdmin() && !store.isViewingAs();
}

// Kriz Masasi (admin) rolu verilirken sorulan onay (SPEC-v11 karar 10, YT-3): tekli ekleme, rol degistirme, toplu ekleme
export function adminRoleQuestion(name) {
  return t('{name} Kriz Masası (admin) yapılsın mı? Bu hesap her şeyi görür ve değiştirir: gizli katmanlar, bütün taraflar, savaş ve geçmiş dahil.',
    'Make {name} Crisis Staff (admin)? This account will see and change everything, including hidden layers, all parties, war and history.', { name });
}
function confirmAdminRole(name) {
  return confirmBox(adminRoleQuestion(name), { okLabel: t('Kriz Masası yap', 'Make Crisis Staff') });
}

const roleLabel = (role) => label(ROLE_LABELS[role]) || role;
const nameOf = (p) => pick(p, 'displayName') || p.username;
const groupName = (g) => pick(g, 'name') || t('(adsız grup)', '(untitled group)');
const byRoleThenName = (a, b) => (ROLE_ORDER[a.role] - ROLE_ORDER[b.role]) || localeCompare(nameOf(a), nameOf(b));

// ---------------------------------------------------------------- cizim

function scheduleRender(force = false) {
  if (!root) return;
  const a = document.activeElement;
  if (!force && a && root.contains(a) && a.matches('input:not([type=checkbox]):not([type=color]):not([type=radio]), select, textarea')) {
    deferred = true;
    return;
  }
  if (renderPending) return;
  renderPending = true;
  setTimeout(() => { renderPending = false; render(); }, 16);
}

// Panel her yamada bastan kurulur. Odak bir eylem dugmesindeyse ("Grup", "Taraf ekle": pencere kapaninca odak oraya
// doner, hemen ardindan gelen yama dugmeyi yok eder) yeni kurulan esine verilir; yoksa odak sayfa govdesine duser
// (SPEC-v11 G-7). Dugmeler kalici bir data-field tasir.
function render() {
  if (!root) return;
  const active = document.activeElement;
  const keep = active && active !== root && root.contains(active) && active.dataset ? (active.dataset.field || '') : '';
  renderPanel();
  if (!keep) return;
  const target = root.querySelector(`[data-field="${keep}"]`);
  if (target && !target.disabled) { try { target.focus({ preventScroll: true }); } catch { /* odak verilemedi */ } }
}

function renderPanel() {
  clear(root);
  if (!isAdminNow()) return;
  const raw = store.raw;
  const online = new Set(raw.online || []);
  const cards = cardsNow();
  // cevrimici sayaci giris sayar ve Kriz Masasini saymaz: ust cubuk yongasiyla ayni tanim (asama 2 duzeltme G2-1, K-1)
  const participants = raw.profiles.filter((p) => p.role !== 'admin').length;
  const onlineCount = onlinePartyCount(raw).online;

  const moreBtn = el('button.icon-btn.more-btn', {
    type: 'button', 'aria-haspopup': 'menu', title: t('Diğer taraf işlemleri', 'More party actions'), 'aria-label': t('Diğer taraf işlemleri', 'More party actions'),
    dataset: { field: 'act.partyMenu' },
    // "Giris bilgileri" yazmaz: menu baglanti yokken de acilir, toplu ekleme pasif (ogle turu)
    onclick: (e) => popupMenu(e.currentTarget, [
      ...tools.headMenu(),
      {
        label: t('Giriş bilgileri…', 'Sign-in details…'), icon: 'key', onClick: () => openCredentials(),
        title: t('Oturum kodu ve kullanıcı adları; bu sekmede belirlenen şifreler', 'Session code and usernames; passwords set in this tab'),
      },
      { label: t('Kabineler', 'Cabinets'), icon: 'users', onClick: () => showGroups() },
      { sep: true },
      offlineMenuItem({ label: t('Kriz Masası hesabı ekle…', 'Add a Crisis Staff account…'), icon: 'user', onClick: () => openNewProfile('admin') }, store.connected),
    ], { align: 'right' }),
  }, svgIcon('dots'));
  // Tek satir bant: baslik, ozet, tek birincil dugme, ⋯. Ozet taraf (kart) ile girisi ayirir: "4 taraf · 2/4 çevrimiçi"
  root.append(el('div.pane-head.zm-pane-head.prof-head', {},
    el('h3.pane-title', {}, t('Taraflar', 'Parties')),
    el('div.zm-pane-actions', {},
      markWrite(el('button.btn.sm.primary', { type: 'button', dataset: { field: 'act.addProfile' }, onclick: () => openPartyDialog() }, svgIcon('plus'), ` ${t('Taraf ekle', 'Add party')}`)),
      moreBtn),
    el('p.zm-pane-sub.prof-summary', { title: t('Çevrimiçi sayısı girişleri sayar; Kriz Masası sayılmaz', 'The online count is of sign-ins; the Crisis Staff is not counted') },
      cards.length ? t('{n} · {o}/{g} giriş çevrimiçi', '{n} · {o}/{g} sign-ins online', { n: partyCount(cards.length), o: onlineCount, g: participants }) : t('Henüz yok', 'None yet'))));

  const desks = raw.profiles.filter((p) => p.role === 'admin').sort(byRoleThenName);
  if (openId && !desks.some((p) => p.id === openId)) openId = null;
  const deskList = el('div.party-list.party-desks', { role: 'list', 'aria-label': t('Kriz Masası', 'Crisis Staff') });
  for (const p of desks) deskList.append(deskRow(p, online.has(p.id)));
  root.append(deskList);
  root.append(...tools.notices());

  if (!cards.length) {
    root.append(emptyState(svgIcon('users'), t('İlk tarafı ekleyin', 'Add the first party'),
      t('Adını yazmanız yeter. Rengi, delegelerin giriş bilgisi ve ordusu birlikte hazırlanır.', 'Its name is enough. The color, the delegates\' sign-in and its army are prepared together.'),
      el('div.row.party-empty-acts', {},
        markWrite(el('button.btn.sm.primary', { type: 'button', dataset: { field: 'act.addFirst' }, onclick: () => openPartyDialog() }, svgIcon('plus'), ` ${t('Taraf ekle', 'Add party')}`)),
        markWrite(el('button.btn.sm', { type: 'button', dataset: { field: 'act.bulkFirst' }, onclick: () => openBulkAdd() }, t('Listeden toplu ekle', 'Add many from a list'))))));
  } else {
    root.append(partyCardList(cards, {
      online,
      rerender: () => scheduleRender(true),
      profileMenu: openProfileMenu,
      profileDetail,
      tools,
      signInCard: (p) => { if (p) openPartyCard(p, creds.has(p.id) ? creds.get(p.id).password : null); },
    }));
  }

  root.append(groupsSection());
  itemsSig = itemsSignature();
  syncOfflineControls(root, store.connected);
}

function showGroups() {
  groupsOpen = true;
  scheduleRender(true);
  setTimeout(() => {
    const sum = root && root.querySelector('[data-field="groups.sum"]');
    if (!sum) return;
    sum.scrollIntoView({ block: 'nearest' });
    sum.focus({ preventScroll: true });
  }, 60);
}

// Girisin ⋯ menusu (kart ayrintisindaki giris satiri ve Kriz Masasi satiri). card: girisin karti (Kriz Masasinda null)
function openProfileMenu(anchor, p, card = null) {
  if (!p) return;
  const me = store.raw.me;
  const self = me && me.id === p.id;
  const setRole = async (next) => {
    if (next === p.role) return;
    if (!isAdminNow()) return;
    if (next === 'admin' && !await confirmAdminRole(nameOf(p))) return;
    await guard(op('profile:update', { id: p.id, patch: { role: next } }), t('Rol güncellendi', 'Role updated'));
  };
  // baglanti yokken yalniz "Bu tarafin gozuyle bak" acik (yazmaz); yazan satirlar pasif (ogle turu)
  const on = store.connected;
  const w = (it) => offlineMenuItem(it, on);
  popupMenu(anchor, [
    w({ label: t('Yalnız şifreyi değiştir…', 'Only change the password…'), icon: 'key', onClick: () => changePassword(p) }),
    w({ label: t('Görünen adı değiştir…', 'Change display name…'), icon: 'edit', onClick: () => renameProfile(p) }),
    p.role !== 'admin' && { label: t('Bu tarafın gözüyle bak', 'View as this party'), icon: 'eye', onClick: () => store.setViewAs(p.id) },
    ...homeViewMenuItems(p),
    { section: self ? t('Rol (kendi rolünüzü değiştiremezsiniz)', 'Role (you cannot change your own)') : t('Rol', 'Role') },
    ...['delegate', 'observer', 'admin'].map((r) => w({
      label: roleLabel(r), icon: r === 'admin' ? 'key' : r === 'observer' ? 'eye' : 'user', checked: p.role === r, disabled: self,
      onClick: () => setRole(r),
    })),
    !self && { sep: true },
    card && card.army && w({ label: t('Taraftan ayır…', 'Detach from the party…'), icon: 'link', onClick: () => openUnlinkSignIn(card.factionId, card.accounts.find((a) => a.id === p.id)) }),
    !self && w({ label: p.role === 'admin' ? t('Hesabı sil…', 'Delete account…') : t('Girişi sil…', 'Delete sign-in…'), icon: 'trash', danger: true, onClick: () => deleteProfile(p) }),
  ], { align: 'right' });
}

const partyCount = (n) => t('{n} taraf', n === 1 ? '{n} party' : '{n} parties', { n });

// Kriz Masasi satiri: notr murekkep plaka (renk yalniz taraf kimligi). Satira basinca hesabin ayarlari acilir.
function deskRow(p, isOnline) {
  const me = store.raw.me;
  const self = me && me.id === p.id;
  const open = openId === p.id;
  const detailId = `prof-detail-${p.id}`;
  const toggle = () => { openId = open ? null : p.id; scheduleRender(true); };
  const node = el(`div.party-card.is-desk${open ? '.open' : ''}`, { role: 'listitem', dataset: { id: p.id } },
    el('div.party-head', { onclick: toggle },
      el('span.party-plate', { 'aria-hidden': 'true' }, t('KM', 'CS')),
      el('div.party-text', {}, el('button.party-open', {
        type: 'button', 'aria-expanded': open ? 'true' : 'false', 'aria-controls': open ? detailId : undefined, dataset: { field: `card.${p.id}` },
        onclick: (e) => { e.stopPropagation(); toggle(); },
      }, el('span.party-name', {}, nameOf(p), self ? el('small.muted', {}, t(' (siz)', ' (you)')) : null),
      el('span.party-sub', {}, `@${p.username} · ${isOnline ? t('çevrimiçi', 'online') : t('çevrimdışı', 'offline')}`))),
      el('div.party-end', {}, svgIcon('caretRight', 'party-caret'),
        el('button.icon-btn.more-btn', {
          type: 'button', title: t('Hesap işlemleri', 'Account actions'), 'aria-label': t('{n}: hesap işlemleri', '{n}: account actions', { n: nameOf(p) }), dataset: { field: `acc.${p.id}` },
          onclick: (e) => { e.stopPropagation(); openProfileMenu(e.currentTarget, p); },
        }, svgIcon('dots')))));
  if (open) node.append(el('div.party-body', {}, profileDetail(p, detailId)));
  return node;
}

// Girisin kendi ayarlari: kabineler, yetki, acilis gorunumu. Rengi taraftan gelir; Kriz Masasi hesabinin rengi eklenirken
// otomatik verilir ve sorulmaz (SPEC-v38 Kisim 2; eski hesabin rengi degismez).
function profileDetail(p, detailId) {
  const groups = store.raw.groups;

  const chips = el('div.chips');
  for (const gid of p.groupIds || []) {
    const g = groups.find((x) => x.id === gid);
    if (!g) continue;
    chips.append(el('span.chip', { style: { borderColor: g.color } },
      el('span.swatch-dot', { style: { background: g.color } }), groupName(g),
      markWrite(el('button.chip-x', {
        type: 'button', title: t('{g} grubundan çıkar', 'Remove from {g}', { g: groupName(g) }), 'aria-label': t('{g} grubundan çıkar', 'Remove from {g}', { g: groupName(g) }),
        onclick: () => guard(op('profile:update', { id: p.id, patch: { groupIds: (p.groupIds || []).filter((x) => x !== gid) } })),
      }, '×'))));
  }
  const free = groups.filter((g) => !(p.groupIds || []).includes(g.id));
  if (free.length && p.role !== 'admin') {
    const add = markWrite(el('select.select.sm.chip-add', { title: t('Kabineye ekle', 'Add to cabinet'), 'aria-label': t('Kabineye ekle', 'Add to cabinet') }));
    add.append(el('option', { value: '' }, t('+ kabine', '+ cabinet')));
    for (const g of free) add.append(el('option', { value: g.id }, groupName(g)));
    add.addEventListener('change', () => {
      if (!add.value) return;
      const gid = add.value;
      add.blur();
      guard(op('profile:update', { id: p.id, patch: { groupIds: [...(p.groupIds || []), gid] } }));
    });
    chips.append(add);
  }

  let editRow = null;
  if (p.role === 'delegate') {
    const cb = markWrite(el('input', { type: 'checkbox', role: 'switch', checked: !!p.canEdit }));
    cb.addEventListener('change', async () => {
      const r = await guard(op('profile:update', { id: p.id, patch: { canEdit: cb.checked } }));
      if (r === undefined) cb.checked = !cb.checked;
    });
    editRow = el('label.switch', { title: t('Haritaya kendi notlarını ve işaretlerini ekleyebilir (yalnız kendi öğeleri)', 'Can add their own notes and markers to the map (only their own items)') },
      cb, el('span.switch-track'), el('span', {}, t('Öğe ekleyebilir', 'Can add items')));
  }

  return el('div.prof-detail', { id: detailId },
    p.role !== 'admin' ? el('div.prof-detail-row.top', {},
      el('span.prof-detail-label', {}, t('Kabineler', 'Cabinets')),
      chips.childNodes.length ? chips : el('span.muted.small', {}, t('Kabine yok', 'No cabinets'))) : null,
    editRow ? el('div.prof-detail-row', {}, el('span.prof-detail-label', {}, t('Yetki', 'Permission')), editRow) : null,
    homeViewDetailRow(p));
}

function groupsSection() {
  const groups = store.raw.groups;
  const profiles = store.raw.profiles;
  const names = groups.map(groupName).sort(localeCompare).join(', ');
  const body = el('div.groups-body');
  // altta katlanir (v24): kabine taraf akisinda zorunlu degil
  const section = el('details.groups-section', { open: groupsOpen, ontoggle: () => { groupsOpen = section.open; } },
    el('summary.groups-sum', { dataset: { field: 'groups.sum' } }, svgIcon('users'),
      // Taraf ile grup (kabine) ayri sey, adlar karismasin (deneyim D-11)
      el('span.groups-sum-text', {}, el('span.zm-sec-label', { role: 'heading', 'aria-level': '4' }, t('Kabineler (grup)', 'Cabinets (groups)')),
        el('span.hint', {}, names || t('kabine yok', 'no cabinets'))),
      el('span.hist-count', {}, String(groups.length)), svgIcon('caretRight', 'party-caret')),
    body);
  const box = body;
  box.append(el('div.groups-add', {},
    markWrite(el('button.btn.sm', { type: 'button', dataset: { field: 'act.addGroup' }, onclick: addGroup }, svgIcon('plus'), ` ${t('Grup', 'Group')}`))));
  if (!groups.length) {
    box.append(emptyState(svgIcon('users'), t('Henüz grup yok', 'No groups yet'),
      t('Gruplar, bir öğeyi tek tıkla bütün bir kabineye açmak için kullanılır.',
        'Groups let you open an item to a whole cabinet with one click.')));
    return section;
  }
  for (const g of [...groups].sort((a, b) => localeCompare(groupName(a), groupName(b)))) {
    const members = profiles.filter((p) => (p.groupIds || []).includes(g.id));
    const color = markWrite(el('input.swatch-input', { type: 'color', value: g.color, title: t('Grup rengi', 'Group color'), 'aria-label': t('Grup rengi', 'Group color') }));
    color.addEventListener('change', () => guard(op('group:update', { id: g.id, patch: { color: color.value } })));
    // v38 T2: rozet rengi on yuzde sorulmaz (otomatik, nextGroupColor); degistirmek katli "Gelişmiş: renk" icinde
    const adv = el('details.adv.party-adv.group-adv', { open: groupColorOpen === g.id },
      el('summary', { dataset: { field: `grp.color.${g.id}` } }, el('b', {}, t('Gelişmiş: renk', 'Advanced: color'))),
      el('label.check', {}, color, el('span', {}, t('Rozet rengi', 'Badge color'))));
    adv.addEventListener('toggle', () => {
      if (adv.open) groupColorOpen = g.id;
      else if (groupColorOpen === g.id && adv.isConnected) groupColorOpen = '';
    });
    const names = members.map((m) => nameOf(m)).join(', ');
    // Iki satirli kart (BM-4): ustte rozet rengi, ad (kesilmeden) ve uye sayisi; altinda uye adlari, "+ uye" ve dugmeler, en altta
    // katli "Gelişmiş: renk"
    box.append(el('div.group-row.group-card', { title: names || t('Üye yok', 'No members') },
      el('div.group-top', {},
        el('span.swatch-dot', { 'aria-hidden': 'true', style: { background: g.color } }),
        el('span.group-name', {}, groupName(g)),
        el('small.muted.group-count', {}, t('{n} üye', members.length === 1 ? '{n} member' : '{n} members', { n: members.length }))),
      names ? el('div.group-members', {}, names) : null,
      el('div.group-actions', {},
        memberAdd(g, profiles),
        markWrite(el('button.icon-btn', { type: 'button', title: t('Yeniden adlandır', 'Rename'), 'aria-label': t('Yeniden adlandır', 'Rename'), onclick: () => renameGroup(g) }, svgIcon('edit'))),
        markWrite(el('button.icon-btn.danger', { type: 'button', title: t('Grubu sil', 'Delete group'), 'aria-label': t('Grubu sil', 'Delete group'), onclick: () => deleteGroup(g, members.length) }, svgIcon('trash')))),
      adv));
  }
  return section;
}

// Grup satirindan uye ekleme (deneyim D-10): uyelik taraf satirindan da verilir, burada da gorunur yol olsun
function memberAdd(g, profiles) {
  const free = profiles.filter((p) => p.role !== 'admin' && !(p.groupIds || []).includes(g.id))
    .sort((a, b) => localeCompare(nameOf(a), nameOf(b)));
  if (!free.length) return null;
  const sel = markWrite(el('select.select.sm.chip-add', {
    title: t('{g} grubuna giriş ekle', 'Add a sign-in to {g}', { g: groupName(g) }), 'aria-label': t('{g} grubuna giriş ekle', 'Add a sign-in to {g}', { g: groupName(g) }),
  }));
  sel.append(el('option', { value: '' }, t('+ üye', '+ member')));
  for (const p of free) sel.append(el('option', { value: p.id }, nameOf(p)));
  sel.addEventListener('change', () => {
    const p = free.find((x) => x.id === sel.value);
    if (!p) return;
    sel.blur();
    guard(op('profile:update', { id: p.id, patch: { groupIds: [...(p.groupIds || []), g.id] } }));
  });
  return sel;
}

// ---------------------------------------------------------------- profil islemleri

export function remember(profileId, password) {
  creds.set(profileId, { password, saved: false, seen: false });
}
export function forgetPassword(profileId) {
  creds.delete(profileId);
}
export function forgetAllPasswords() { creds.clear(); }

// Kopyalanmamis ve yazdirilmamis sifre sayisi: sayfa kapatilirken sorulur (v24 duzeltme K4). Silinen giris sayilmaz; listeye
// henuz dusmemis yeni giris sayilir.
export function unsavedPasswords() {
  const live = new Set((store.raw.profiles || []).map((p) => p.id));
  let n = 0;
  for (const [id, c] of creds) {
    if (live.has(id)) c.seen = true;
    if (!c.saved && (live.has(id) || !c.seen)) n++;
  }
  return n;
}
const markSaved = (rows) => { for (const { p, pw } of rows) { const c = pw ? creds.get(p.id) : null; if (c) c.saved = true; } };

// Tek hesap penceresi: ⋯ menusundeki "Kriz Masası hesabı ekle" bunu acar (preset 'admin'). Taraf icin openPartyDialog.
export async function openNewProfile(preset = '') {
  if (!isAdminNow()) return;
  const groups = store.raw.groups;
  // Turetilen kullanici adi yalniz oneri (placeholder): kullanici yazinca uzerine eklenmez (T10)
  const username = el('input.input', { maxlength: 64, placeholder: t('ör. savunma_bakanligi', 'e.g. defence_ministry'), autocomplete: 'off', spellcheck: 'false' });
  const display = textInput({ label: t('Görünen ad', 'Display name'), max: 120, placeholder: t('ör. Savunma Bakanlığı, Hizbullah Meclisi', 'e.g. Ministry of Defence, Hezbollah Council') });
  const pass = el('input.input.mono', { maxlength: 200, value: generatePassword(), autocomplete: 'off', spellcheck: 'false', 'aria-label': t('Şifre', 'Password') });
  const regen = el('button.btn.sm', { type: 'button', title: t('Rastgele şifre üret', 'Generate a random password'), onclick: () => { pass.value = generatePassword(); } }, svgIcon('shuffle'), ` ${t('Üret', 'Generate')}`);
  const role = el('select.select');
  for (const r of ['delegate', 'observer', 'admin']) role.append(el('option', { value: r }, roleLabel(r)));
  const canEdit = el('input', { type: 'checkbox' });
  const canEditRow = el('label.check', {}, canEdit, el('span', {}, t('Haritaya kendi notlarını ve işaretlerini ekleyebilir', 'Can add their own notes and markers to the map')));
  role.addEventListener('change', () => { canEditRow.hidden = role.value !== 'delegate'; });
  if (preset) { role.value = preset; canEditRow.hidden = preset !== 'delegate'; }
  const groupChecks = groups.map((g) => {
    const cb = el('input', { type: 'checkbox', value: g.id });
    return { cb, node: el('label.check', {}, cb, el('span.swatch-dot', { style: { background: g.color } }), el('span', {}, groupName(g))) };
  });
  const err = el('div.form-error', { role: 'alert', hidden: true });
  const userHint = t('Boş bırakırsanız gri öneri kullanılır.', 'If left empty, the grey suggestion is used.');
  const suggested = () => toUsername(display.value());
  display.input.addEventListener('input', () => {
    username.placeholder = suggested() || t('ör. savunma_bakanligi', 'e.g. defence_ministry');
  });
  pass.removeAttribute('aria-label');

  const body = el('div.stack', {},
    display.node,
    fieldBox(t('Kullanıcı adı', 'Username'), username, userHint),
    el('div.field', {}, el('label.field-label', { for: (pass.id = 'np-pass') }, el('span', {}, t('Şifre', 'Password'))), el('div.row', {}, pass, regen)),
    fieldBox(t('Rol', 'Role'), role),
    canEditRow,
    groups.length ? el('div.field', {}, el('span', {}, t('Kabineler (grup)', 'Cabinets (groups)')), el('div.check-grid', {}, groupChecks.map((x) => x.node))) : null,
    err);
  // Enter = Ekle (T10): metin kutularinda Enter formu gonderir
  body.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing || !(e.target instanceof HTMLInputElement) || e.target.type === 'checkbox') return;
    e.preventDefault();
    const btn = body.closest('.modal') && body.closest('.modal').querySelector('.modal-foot .btn.primary');
    if (btn && !btn.disabled) btn.click();
  });

  const result = await modal({
    title: preset === 'admin' ? t('Kriz Masası hesabı ekle', 'Add a Crisis Staff account') : t('Giriş ekle', 'Add sign-in'),
    body,
    actions: [
      { label: t('Vazgeç', 'Cancel'), value: null },
      {
        label: t('Ekle', 'Add'), kind: 'primary',
        onClick: async () => {
          const payload = {
            username: username.value.trim() || suggested(),
            displayName: display.value(),
            displayNameEn: '',
            password: pass.value,
            role: role.value,
            groupIds: groupChecks.filter((x) => x.cb.checked).map((x) => x.cb.value),
            canEdit: role.value === 'delegate' && canEdit.checked,
            color: randomColor(), // sorulmaz: taraf tonu kurali (SPEC-v38 Kisim 2)
          };
          const problem = validateProfile(payload);
          // SPEC-v13 A-3: hata kutusu duyurulur, odak hatali alana doner (ui.modal)
          if (problem) { showFieldError(err, problem.message, { displayName: display.input, username, password: pass }[problem.field]); return false; }
          showFieldError(err, '');
          if (payload.role === 'admin' && !await confirmAdminRole(payload.displayName || payload.username)) return false;
          try {
            const r = await op('profile:create', payload);
            if (r && r.profile) remember(r.profile.id, payload.password);
            // Gelistirme plani 8: sifre yalniz bu anda biliniyor; pencere kapaninca giris karti hemen acilir
            return { added: (r && r.profile) || { username: payload.username, displayName: payload.displayName, role: payload.role }, password: payload.password };
          } catch (e) {
            showFieldError(err, errorMessage(e));
            return false;
          }
        },
      },
    ],
  });
  if (result && result.added) await openPartyCard(result.added, result.password, { isNew: true });
}

// Yeni acilan giris kartinda hizli ya da basili tutulan Enter sayilmaz: "Ekle ve bitir"in Enter'i karti kapatmasin (tasarim 4.6)
const CARD_ENTER_MS = 500;
function holdEnter(ctx) {
  const born = Date.now();
  ctx.box.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || (!e.repeat && Date.now() - born >= CARD_ENTER_MS)) return;
    e.preventDefault();
    e.stopPropagation();
  }, true);
}

// Giris karti penceresinin dugmeleri: ilk odak ve birincil Kopyala, Kapat ikincil (tasarim 4.6). rows: [{ p, pw }];
// renew: sifresi bilinmeyen tek kartta "Yeni şifre üret" (v24 duzeltme K4); first: basa eklenen dugmeler
const cardActions = ({ isNew = false, renew = false, first = [], rows, url, printLabel }) => [
  ...(isNew ? [{ label: t('Yeni taraf', 'New party'), value: 'more' }] : []),
  { label: t('Kapat', 'Close'), value: null },
  ...first,
  ...(renew ? [{ label: t('Yeni şifre üret…', 'Generate a new password…'), value: 'pass' }] : []),
  { label: printLabel, onClick: () => { printCreds(rows, url); markSaved(rows); return false; } },
  {
    label: t('Kopyala', 'Copy'), kind: 'primary',
    onClick: async () => {
      const many = rows.length > 1;
      const ok = await copyText(credsText(rows, url));
      if (ok) markSaved(rows);
      toast(ok ? (many ? t('Giriş kartları panoya kopyalandı', 'Sign-in cards copied to the clipboard') : t('Giriş kartı panoya kopyalandı', 'Sign-in card copied to the clipboard'))
        : t('Kopyalanamadı', 'Could not copy'), ok ? 'ok' : 'error');
      return false;
    },
  },
];
function dressCard(ctx, head, { isNew = false, renew = false, first = [] } = {}) {
  holdEnter(ctx);
  if (head) dialogHead(ctx, head);
  const list = footButtons(ctx, [...(isNew ? [{ field: 'kart.yeni', icon: 'plus' }] : []), { field: 'kart.kapat' }, ...first,
    ...(renew ? [{ field: 'kart.sifre', icon: 'shuffle' }] : []), { field: 'kart.yazdir', icon: 'print' }, { field: 'kart.kopyala', icon: 'copy' }]);
  list[list.length - 1].focus();
}
const cardFor = (profileId) => cardsNow().find((c) => c.accounts.some((a) => a.id === profileId)) || null;
const sameCardHint = () => t('Aynı kartla birden çok delege girebilir.', 'Several delegates can sign in with the same card.');

// Tek girisin karti (gelistirme plani 8): oturum kodu, adres, kullanici adi ve sifre buyuk; yazdir ve kopyala.
// Taraf eklenince ve sifresi degisince hemen acilir: sunucu sifreyi yalniz ozet olarak tutar, sayfa yenilenince kaybolur.
export async function openPartyCard(p, password, { isNew = false } = {}) {
  const s = store.raw.session;
  if (!s || !p) return;
  const info = await joinInfo();
  const url = joinUrl(info.primary, s.code);
  const rows = [{ p, pw: password || null }];
  const card = cardFor(p.id);
  const big = (text, cls = '') => el(`div.party-card-value${cls}`, {}, text);
  const renew = !password && p.role !== 'admin' && isAdminNow();
  const lead = !password
    ? t('{name} girişinin şifresi bu sekmede bilinmiyor. Kaybolduysa yeni şifre üretin; açık oturumları kapanır.',
      'The password of {name} is not known in this tab. If it is lost, generate a new one; its open sessions close.', { name: nameOf(p) })
    : isNew
      ? t('{name} eklendi. Bu kartı şimdi yazdırın ya da kopyalayın: şifre yalnız bu sekmede biliniyor ve sayfa yenilenince kaybolur.',
        '{name} was added. Print or copy this card now: the password is known only in this tab and is lost when the page reloads.', { name: nameOf(p) })
      : t('{name} için giriş kartı. Şifre yalnız bu sekmede biliniyor ve sayfa yenilenince kaybolur.',
        'Sign-in card for {name}. The password is known only in this tab and is lost when the page reloads.', { name: nameOf(p) });
  const body = el('div.stack.sign-card', {},
    el('p.party-card-lead', {}, lead),
    el('dl.party-card-grid', {},
      el('dt', {}, t('Adres', 'Address')), el('dd', {}, big(url, '.url')),
      el('dt', {}, t('Oturum kodu', 'Session code')), el('dd', {}, big(s.code, '.mono')),
      el('dt', {}, t('Kullanıcı adı', 'Username')), el('dd', {}, big(p.username, '.mono')),
      el('dt', {}, t('Şifre', 'Password')), el('dd', {}, password ? big(password, '.mono') : el('span.muted', {}, t('bilinmiyor', 'unknown')))),
    el('p.muted.small', {}, sameCardHint()));
  const v = await modal({
    title: t('Giriş kartı · {name}', 'Sign-in card · {name}', { name: nameOf(p) }),
    body,
    extraClass: 'party-modal',
    onOpen: (ctx) => dressCard(ctx, card ? { mark: card.mark, color: card.color, sub: cardName(card) === nameOf(p) ? '' : cardName(card) } : { mark: t('KM', 'CS'), color: '#334155', sub: roleLabel(p.role) }, { isNew, renew }),
    actions: cardActions({ isNew, renew, rows, url, printLabel: t('Yazdır', 'Print') }),
  });
  if (v === 'more') await openPartyDialog();
  else if (v === 'pass') await changePassword(p);
}

// Biriken girislerin kartlari tek tabloda (Ekle ve yenisi). rows: [{ p, pw }]; pw null: sifre bilinmiyor
export async function openSignInCards(rows, { isNew = false } = {}) {
  const s = store.raw.session;
  if (!s || !rows.length) return;
  if (rows.length === 1) { await openPartyCard(rows[0].p, rows[0].pw, { isNew }); return; }
  const info = await joinInfo();
  const url = joinUrl(info.primary, s.code);
  const body = el('div.stack.sign-card', {},
    el('p.party-card-lead', {}, t('{n} giriş eklendi. Kartları şimdi yazdırın ya da kopyalayın: şifreler yalnız bu sekmede biliniyor ve sayfa yenilenince kaybolur.',
      '{n} sign-ins were added. Print or copy the cards now: the passwords are known only in this tab and are lost when the page reloads.', { n: rows.length })),
    el('dl.party-card-grid', {},
      el('dt', {}, t('Adres', 'Address')), el('dd', {}, el('div.party-card-value.url', {}, url)),
      el('dt', {}, t('Oturum kodu', 'Session code')), el('dd', {}, el('div.party-card-value.mono', {}, s.code))),
    el('div.table-wrap', { tabindex: '0', role: 'region', 'aria-label': t('Giriş kartları', 'Sign-in cards') }, el('table.cred-table', {},
      el('thead', {}, el('tr', {}, el('th', {}, t('Taraf', 'Party')), el('th', {}, t('Kullanıcı adı', 'Username')), el('th', {}, t('Şifre', 'Password')))),
      el('tbody', {}, rows.map(({ p, pw }) => {
        const card = cardFor(p.id);
        const name = card && cardName(card) !== nameOf(p) ? `${cardName(card)} · ${nameOf(p)}` : nameOf(p);
        return el('tr', {}, el('td', {}, el('span.party-cell', {}, card ? markBadge(card.mark, card.color) : null, el('span', {}, name))),
          el('td.mono', {}, p.username), el(`td.mono${pw ? '' : '.muted'}`, {}, pw || t('bilinmiyor', 'unknown')));
      })))),
    el('p.muted.small', {}, sameCardHint()));
  const v = await modal({
    title: t('Giriş kartları', 'Sign-in cards'),
    body,
    wide: true,
    extraClass: 'party-modal',
    onOpen: (ctx) => dressCard(ctx, { mark: String(rows.length), color: '#334155', sub: t('{n} giriş', '{n} sign-ins', { n: rows.length }) }, { isNew }),
    actions: cardActions({ isNew, rows, url, printLabel: t('Yazdır (kesilebilir kartlar)', 'Print (cut-out cards)') }),
  });
  if (v === 'more') await openPartyDialog();
}

function toUsername(s) {
  const map = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u', Ç: 'c', Ğ: 'g', İ: 'i', Ö: 'o', Ş: 's', Ü: 'u' };
  return String(s || '').replace(/[çğıöşüÇĞİÖŞÜ]/g, (c) => map[c]).toLowerCase()
    .replace(/[^a-z0-9_.-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 64);
}

// Doner: null ya da { field, message } (field: 'displayName' | 'username' | 'password'). Gorunen ad once denetlenir
// (SPEC-v13 A-3): bos pencerede kullanici adi onerisi de bostur, ipucuna uyan kisi kullanici adi hatasi almasin.
export function validateProfile(p) {
  const bad = (field, message) => ({ field, message });
  if (!p.displayName) return bad('displayName', t('Görünen adı yazın.', 'Enter the display name.'));
  if (!validUsername(p.username)) return bad('username', t('Kullanıcı adı 2-64 karakter olmalı; harf, rakam, _ . - kullanılabilir.', 'The username must be 2-64 characters; letters, digits, _ . - are allowed.'));
  if (store.raw.profiles.some((x) => x.username.toLowerCase() === p.username.toLowerCase())) return bad('username', t('"{u}" kullanıcı adı zaten var.', 'The username "{u}" already exists.', { u: p.username }));
  if (!p.password || p.password.length < 4) return bad('password', t('Şifre en az 4 karakter olmalı.', 'The password must be at least 4 characters.'));
  return null;
}

async function renameProfile(p) {
  if (!isAdminNow()) return;
  const cur = legacyValue(p, 'displayName');
  const v = await promptText(t('Görünen adı değiştir', 'Change display name'), {
    label: t('Görünen ad', 'Display name'), value: cur, emptyError: t('Görünen adı yazın.', 'Enter the display name.'),
  });
  if (v === null || (v === cur && !p.displayNameEn)) return;
  await guard(op('profile:update', { id: p.id, patch: { displayName: v, displayNameEn: '' } }), t('Ad güncellendi', 'Name updated'));
}

export async function changePassword(p) {
  if (!isAdminNow()) return;
  const self = store.raw.me && store.raw.me.id === p.id;
  const pass = el('input.input.mono', { value: generatePassword(), maxlength: 200, autocomplete: 'off', spellcheck: 'false', 'aria-label': t('Yeni şifre', 'New password') });
  const body = el('div.stack', {},
    el('p', {}, el('strong', {}, nameOf(p)), t(' (@{u}) için yeni şifre.', ' (@{u}): new password.', { u: p.username })),
    el('div.row', {}, pass, el('button.btn.sm', { type: 'button', onclick: () => { pass.value = generatePassword(); } }, svgIcon('shuffle'), ` ${t('Üret', 'Generate')}`)),
    el('p.muted.small', {}, self
      ? t('Kendi şifrenizi değiştirirseniz bu tarayıcıdaki oturumunuz da kapanır; yeni şifreyle tekrar girersiniz.',
        'If you change your own password, your session in this browser also closes; sign in again with the new password.')
      : t('Bu tarafın açık oturumları hemen kapanır; bütün delegeleri yeni şifreyle yeniden girmeli.',
        'This party\'s open sessions close at once; all of its delegates must sign in again with the new password.')));
  const res = await modal({
    title: t('Şifre değiştir', 'Change password'),
    body,
    actions: [
      { label: t('Vazgeç', 'Cancel'), value: null },
      {
        label: t('Değiştir', 'Change'), kind: 'primary',
        onClick: async () => {
          const pw = pass.value;
          if (pw.length < 4) { toast(t('Şifre en az 4 karakter olmalı', 'The password must be at least 4 characters'), 'error'); return false; }
          const r = await guard(op('profile:update', { id: p.id, patch: { password: pw } }));
          if (r === undefined) return false;
          remember(p.id, pw);
          toast(t('Şifre değiştirildi', 'Password changed'), 'ok');
          scheduleRender(true);
          // kendi sifresini degistiren Kriz Masasinin oturumu kapanir; kart yalniz baska taraf icin
          return self ? true : { changed: true, pw };
        },
      },
    ],
  });
  if (res && res.changed) await openPartyCard(p, res.pw);
}

// Giris silme onayi: taraf girisinde kendi penceresi (sayilar, "Yalniz sifreyi degistir"); Kriz Masasi hesabinda kisa onay
async function deleteProfile(p) {
  if (!isAdminNow()) return;
  const card = cardsNow().find((c) => c.accounts.some((a) => a.id === p.id));
  if (card) { await openDeleteSignIn(card, card.accounts.find((a) => a.id === p.id)); return; }
  const ok = await confirmBox(t('"{name}" (@{u}) Kriz Masası hesabı silinsin mi? Açık oturumları hemen kapanır; oluşturduğu öğeler haritada kalır.',
    'Delete the Crisis Staff account "{name}" (@{u})? Its open sessions close at once; the items it created stay on the map.', { name: nameOf(p), u: p.username }),
  { okLabel: t('Sil', 'Delete'), danger: true });
  if (!ok) return;
  const r = await guard(op('profile:delete', { id: p.id }), t('Hesap silindi', 'Account deleted'));
  if (r !== undefined) forgetPassword(p.id);
}

// ---------------------------------------------------------------- toplu ekleme

// v24: onizlemeli pencere party-bulk.js'te; gonderme runBulk, sonuc tablosu showBulkResult
const tools = partyTools({ send: runBulk, show: showBulkResult, password: () => generatePassword(), remember, rerender: () => scheduleRender(true) });

export async function openBulkAdd() {
  if (!isAdminNow()) return;
  await tools.openBulk();
}

// Iki nokta icermeyen satir gorunen addir (SPEC-v11 G-9): kullanici adi tekli "Taraf ekle" penceresindeki ayni
// islevle (toUsername) turetilir, cakisirsa sonuna sayi eklenir. Satir zaten gecerli bir kullanici adiysa eskisi gibi
// hem kullanici adi hem gorunen ad olur.
function usernameFromName(name, seen) {
  const base = toUsername(name);
  if (!validUsername(base)) return '';
  if (!seen.has(base)) return base;
  for (let k = 2; k < 1000; k++) {
    const cand = `${base.slice(0, 64 - String(k).length)}${k}`;
    if (!seen.has(cand.toLowerCase())) return cand;
  }
  return '';
}

export function parseBulk(text) {
  const rows = [];
  const errors = [];
  const seen = new Set(store.raw.profiles.map((p) => p.username.toLowerCase()));
  const listed = new Map(); // bu listede gecen kullanici adi -> ilk gectigi satir (inceleme A-10)
  text.split(/\r?\n/).forEach((line, i) => {
    const ln = line.trim();
    if (!ln || ln.startsWith('#')) return;
    const n = i + 1;
    const parts = ln.split(':');
    let username = (parts[0] || '').trim();
    const password = (parts[1] || '').trim();
    let displayName = (parts[2] || '').trim() || username;
    if (parts.length === 1 && !validUsername(username)) {
      displayName = ln;
      username = usernameFromName(ln, seen);
      if (!username) {
        errors.push(t('Satır {n}: "{name}" adından kullanıcı adı türetilemedi; kullanici_adi:sifre:Görünen ad biçiminde yazın',
          'Line {n}: no username could be derived from "{name}"; write it as username:password:Display name', { n, name: ln }));
        return;
      }
    } else if (parts.length === 1 && seen.has(username.toLowerCase())) {
      // tek sozcuklu gorunen ad mevcut bir kullanici adiyla cakisiyor: sonuna sayi
      const alt = usernameFromName(username, seen);
      if (alt) username = alt;
    }
    const displayNameEn = '';
    const groups = (parts.slice(3).join(':') || '').split(/[,;]/).map((g) => g.trim()).filter(Boolean);
    if (!validUsername(username)) { errors.push(t('Satır {n}: geçersiz kullanıcı adı "{u}"', 'Line {n}: invalid username "{u}"', { n, u: username })); return; }
    if (listed.has(username.toLowerCase())) {
      // komitede boyle bir taraf yok: ad bu listede iki kez yazilmis ("zaten var" demek yaniltiyordu)
      errors.push(t('Satır {n}: "{u}" bu listede iki kez geçiyor (ilk kez satır {m})', 'Line {n}: "{u}" appears twice in this list (first on line {m})',
        { n, u: username, m: listed.get(username.toLowerCase()) }));
      return;
    }
    if (seen.has(username.toLowerCase())) { errors.push(t('Satır {n}: "{u}" zaten var', 'Line {n}: "{u}" already exists', { n, u: username })); return; }
    if (password && password.length < 4) { errors.push(t('Satır {n}: şifre en az 4 karakter olmalı', 'Line {n}: the password must be at least 4 characters', { n })); return; }
    seen.add(username.toLowerCase());
    listed.set(username.toLowerCase(), n);
    rows.push({ username, password: password || generatePassword(), displayName, displayNameEn, groups, generated: !password });
  });
  return { rows, errors };
}

async function runBulk(rows, { role, ...opts }) {
  if (!isAdminNow()) return { results: [], missingGroups: [] };
  // toplu pencere bugun yalniz Delege ve Gozlemci sunar; rol yine de admin gelirse ayni onay sorulur (SPEC-v11 karar 10)
  if (role === 'admin' && !await confirmAdminRole(partyCount(rows.length))) return { results: [], missingGroups: [] };
  const out = await sendBulk(rows, { role, ...opts });
  for (const r of out.results) if (r.ok && r.profile && r.password) remember(r.profile.id, r.password);
  return out;
}

async function showBulkResult({ results, missingGroups }) {
  const info = await joinInfo();
  const url = joinUrl(info.primary, store.raw.session ? store.raw.session.code : '');
  const ok = results.filter((r) => r.ok);
  const bad = results.filter((r) => !r.ok);
  const table = el('table.cred-table', {},
    el('thead', {}, el('tr', {},
      el('th', {}, t('Kullanıcı adı', 'Username')), el('th', {}, t('Görünen ad', 'Display name')),
      el('th', {}, t('Şifre', 'Password')), el('th', {}, t('Sonuç', 'Result')))),
    el('tbody', {}, results.map((r) => el(`tr${r.ok ? '' : '.bad'}`, {},
      el('td', {}, r.username), el('td', {}, pick(r, 'displayName')), el('td.mono', {}, r.ok ? r.password : ''),
      el('td', {}, r.ok ? t('Eklendi', 'Added') : r.error)))));
  const rows = ok.filter((r) => r.profile).map((r) => ({ p: r.profile, pw: r.password || null }));
  const first = [{ label: t('Giriş bilgilerini aç', 'Open sign-in details'), value: 'creds' }];
  const v = await modal({
    title: bad.length
      ? t('Toplu ekleme: {ok} eklendi, {bad} hata', 'Bulk add: {ok} added, {bad} errors', { ok: ok.length, bad: bad.length })
      : t('Toplu ekleme: {ok} eklendi', 'Bulk add: {ok} added', { ok: ok.length }),
    body: el('div.stack', {},
      missingGroups.length ? el('p.form-error', {}, t('Bulunamayan gruplar atlandı: {list}', 'Groups not found were skipped: {list}', { list: missingGroups.join(', ') })) : null,
      el('div.table-wrap', {}, table),
      el('p.muted.small', {}, t('Kartları şimdi yazdırın ya da kopyalayın: şifreler yalnız bu sekmede biliniyor ve sayfa yenilenince kaybolur. Sekme açık kaldıkça "Giriş bilgileri" penceresinde de durur.',
        'Print or copy the cards now: the passwords are known only in this tab and are lost when the page reloads. While the tab stays open they are also in the "Sign-in details" window.'))),
    wide: true,
    extraClass: 'party-modal',
    ...(rows.length ? { onOpen: (ctx) => dressCard(ctx, null, { first: [{ field: 'kart.bilgi' }] }) } : {}),
    actions: rows.length ? cardActions({ first, rows, url, printLabel: t('Yazdır (kesilebilir kartlar)', 'Print (cut-out cards)') })
      : [{ label: t('Kapat', 'Close'), value: null }, ...first],
  });
  if (v === 'creds') openCredentials();
}

// ---------------------------------------------------------------- giris bilgileri

function credRows(onlyKnown) {
  return [...store.raw.profiles]
    .sort(byRoleThenName)
    .map((p) => ({ p, pw: creds.has(p.id) ? creds.get(p.id).password : null }))
    .filter((r) => !onlyKnown || r.pw);
}

function credsText(rows, url) {
  const s = store.raw.session;
  const lines = [
    `Zorby Map · ${pick(s, 'name')}`,
    t('Oturum kodu: {code}', 'Session code: {code}', { code: s.code }),
    t('Adres: {url}', 'Address: {url}', { url }),
    '',
  ];
  lines.push([t('Taraf', 'Party'), t('Kullanıcı adı', 'Username'), t('Rol', 'Role'), t('Şifre', 'Password')].join('\t'));
  for (const { p, pw } of rows) lines.push([nameOf(p), p.username, roleLabel(p.role), pw || t('(bilinmiyor)', '(unknown)')].join('\t'));
  return lines.join('\n');
}

// Kesilebilir kartlarda kucuk QR (SPEC-v14 5.2): QR yalniz adresi + kodu (url) tasir, satirlardan once ve sifreden
// bagimsiz bir kez kurulur; sifre karta bugunku gibi yaziyla basilir. Adres yalniz bu bilgisayarsa (joinInfo 'local')
// telefon acamaz, QR yok.
function printCreds(rows, url) {
  const s = store.raw.session;
  const sname = pick(s, 'name');
  let host = '';
  try { host = new URL(url).hostname; } catch { host = ''; }
  const qr = host && !isLocalHost(host) ? qrMarkup(url) : '';
  const slips = rows.map(({ p, pw }) => `
    <div class="slip${qr ? ' has-qr' : ''}">
      ${qr ? `<div class="qr">${qr}</div>` : ''}
      <div class="brand">ZORBY MAP</div>
      <div class="sess">${escapeHtml(sname)}</div>
      <div class="who">${escapeHtml(nameOf(p))} <span class="role">${escapeHtml(roleLabel(p.role))}</span></div>
      <table>
        <tr><th>${escapeHtml(t('Adres', 'Address'))}</th><td>${escapeHtml(url)}</td></tr>
        <tr><th>${escapeHtml(t('Oturum kodu', 'Session code'))}</th><td class="big">${escapeHtml(s.code)}</td></tr>
        <tr><th>${escapeHtml(t('Kullanıcı adı', 'Username'))}</th><td class="big">${escapeHtml(p.username)}</td></tr>
        <tr><th>${escapeHtml(t('Şifre', 'Password'))}</th><td class="big">${pw ? escapeHtml(pw) : `<span class="unk">${escapeHtml(t('Kriz Masasına sorun', 'Ask the Crisis Staff'))}</span>`}</td></tr>
      </table>
    </div>`).join('');
  const docTitle = t('Giriş bilgileri · {name}', 'Sign-in details · {name}', { name: sname });
  const html = `<!doctype html><html lang="${getLang()}"><head><meta charset="utf-8"><title>${escapeHtml(docTitle)}</title>
<style>
  body{font-family:system-ui,sans-serif;margin:12mm;color:#111}
  h1{font-size:14pt;margin:0 0 6mm}
  .grid{display:grid;grid-template-columns:1fr 1fr;gap:6mm}
  .slip{border:1px dashed #555;padding:4mm 5mm;break-inside:avoid;page-break-inside:avoid}
  .qr{float:right;width:25mm;margin:0 0 2mm 3mm;background:#fff}
  .qr svg{display:block;width:100%;height:auto}
  .has-qr table{width:auto}
  .brand{font:700 9pt ui-monospace,Consolas,monospace;letter-spacing:.2em;color:#b91c1c}
  .sess{font-size:9pt;color:#444;margin-bottom:2mm}
  .who{font-weight:700;font-size:12pt;margin-bottom:2mm}
  .role{font-weight:400;font-size:9pt;color:#555}
  table{border-collapse:collapse;width:100%;font-size:9.5pt}
  th{text-align:left;font-weight:400;color:#555;padding:1mm 2mm 1mm 0;width:28mm;vertical-align:top}
  td{padding:1mm 0;word-break:break-all}
  td.big{font:700 12pt ui-monospace,Consolas,monospace}
  .unk{font:italic 9pt system-ui,sans-serif;color:#777}
</style></head><body><h1>${escapeHtml(t('{name} · giriş bilgileri', '{name} · sign-in details', { name: sname }))}</h1><div class="grid">${slips}</div></body></html>`;
  const frame = el('iframe', { style: { position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0' }, 'aria-hidden': 'true' });
  document.body.append(frame);
  const doc = frame.contentDocument;
  doc.open();
  doc.write(html);
  doc.close();
  setTimeout(() => {
    // odak burada okunur: pencere dugmesi islem surerken kilitliydi, modal odagi ona simdi geri vermis olur
    const back = document.activeElement;
    try { frame.contentWindow.focus(); frame.contentWindow.print(); } catch (e) { toast(t('Yazdırma açılamadı', 'Printing could not be opened'), 'error'); }
    // v14: odak cercevede kalirsa Esc pencereye ulasmaz; yazdirma penceresi kapaninca odak basilan dugmeye doner
    try { if (back && back.isConnected && typeof back.focus === 'function') back.focus({ preventScroll: true }); } catch { /* odak verilemedi */ }
    setTimeout(() => frame.remove(), 60000);
  }, 250);
}

export async function openCredentials() {
  if (!isAdminNow()) return;
  const s = store.raw.session;
  if (!s) return;
  // localhost degil: genel adres ya da Wi-Fi adresi (M Y1)
  const info = await joinInfo();
  const url = joinUrl(info.primary, s.code);
  const onlyKnown = el('input', { type: 'checkbox', checked: creds.size > 0 });
  const tableBox = el('div.table-wrap');
  const fill = () => {
    clear(tableBox);
    const rows = credRows(onlyKnown.checked);
    if (!rows.length) { tableBox.append(el('div.empty', {}, t('Bu sekmede şifresi belirlenen taraf yok.', 'No party had its password set in this tab.'))); return; }
    // dar ekranda satir kart olur (party-tools.css .pb-table): hucrenin basinda sutun adi (v24 duzeltme G-7)
    const heads = [t('Taraf', 'Party'), t('Kullanıcı adı', 'Username'), t('Rol', 'Role'), t('Şifre', 'Password')];
    const cell = (i, cls, text) => el(`td${cls}`, { dataset: { label: heads[i] } }, text);
    tableBox.append(el('table.cred-table.pb-table', {},
      el('thead', {}, el('tr', {}, ...heads.map((h) => el('th', {}, h)))),
      el('tbody', {}, rows.map(({ p, pw }) => el('tr', {},
        el('td.pb-party.cred-name', {}, nameOf(p)), cell(1, '.mono', p.username), cell(2, '', roleLabel(p.role)),
        cell(3, `.mono${pw ? '' : '.muted'}`, pw || t('bilinmiyor', 'unknown')))))));
  };
  // Sayfa yenilenince kaybolan sifreler tek onayla yenilenir (v24 duzeltme K4). Kriz Masasi hesaplarina dokunulmaz.
  const lost = () => store.raw.profiles.filter((p) => p.role !== 'admin' && !creds.has(p.id));
  const renew = markWrite(el('button.btn.sm', { type: 'button', dataset: { field: 'cred.renew' }, onclick: () => renewLost() }));
  const paintRenew = () => {
    const n = lost().length;
    renew.hidden = !n;
    renew.textContent = t('Şifresi bilinmeyen {n} girişin şifresini yenile…', n === 1 ? 'Renew the unknown password of {n} sign-in…' : 'Renew the unknown passwords of {n} sign-ins…', { n });
  };
  async function renewLost() {
    const n = lost().length;
    if (!n || !isAdminNow()) return;
    const sure = await confirmBox(t('{n} girişe yeni şifre verilsin mi? Bu girişlerin açık oturumları hemen kapanır; delegeler yeni şifreyle girer. Geri alınamaz.',
      n === 1 ? 'Give {n} sign-in a new password? Its open sessions close at once; its delegates sign in with the new password. Cannot be undone.'
        : 'Give {n} sign-ins a new password? Their open sessions close at once; delegates sign in with the new password. Cannot be undone.', { n }), { okLabel: t('Yenile', 'Renew') });
    if (!sure) return;
    renew.disabled = true;
    for (const p of lost()) {
      const pw = generatePassword();
      const r = await guard(op('profile:update', { id: p.id, patch: { password: pw } }));
      if (r === undefined) break; // sunucu reddetti ya da baglanti koptu: kalanlar icin yeniden basilir
      remember(p.id, pw);
    }
    renew.disabled = false;
    onlyKnown.checked = true;
    fill();
    paintRenew();
  }
  onlyKnown.addEventListener('change', fill);
  fill();
  paintRenew();
  const body = el('div.stack', {},
    el('div.cred-head', {},
      el('div', {}, el('span.muted', {}, t('Oturum kodu', 'Session code')), el('div.code-mid.mono', {}, s.code)),
      el('div', {}, el('span.muted', {}, t('Adres', 'Address')), el('div.small', {}, url))),
    el('div.row.cred-tools', {}, el('label.check', {}, onlyKnown, el('span', {}, t('Yalnız şifresi bilinenler', 'Only those with a known password'))), renew),
    tableBox,
    el('p.muted.small', {}, t('Her tarafın kartı o tarafın bütün delegelerine dağıtılır; hepsi aynı kullanıcı adı ve şifreyle aynı anda girer. Bir tarafa girebilecek kişi sayısında sınır yok.',
      'Each party\'s card goes to all of that party\'s delegates; they all sign in at the same time with the same username and password. There is no limit on how many people can join a party.')),
    el('p.muted.small', {}, t('Şifreler sunucuda yalnız özet olarak saklanır. Burada yalnız bu sekmede oluşturulan ya da değiştirilen şifreler görünür; sayfa yenilenince kaybolur. Bilinmeyen bir şifre için girişin ⋯ menüsündeki "Yalnız şifreyi değiştir" satırını kullanın.',
      'Passwords are stored on the server only as hashes. Only passwords created or changed in this tab appear here, and they are lost when the page reloads. For an unknown password, use "Only change the password" in the ⋯ menu of the sign-in.')));
  await modal({
    title: t('Giriş bilgileri', 'Sign-in details'),
    body,
    wide: true,
    extraClass: 'pb-modal',
    actions: [
      { label: t('Kapat', 'Close'), value: null },
      {
        label: t('Kopyala', 'Copy'),
        onClick: async () => {
          const rows = credRows(onlyKnown.checked);
          const ok = await copyText(credsText(rows, url));
          if (ok) markSaved(rows);
          toast(ok ? t('Giriş bilgileri panoya kopyalandı', 'Sign-in details copied to the clipboard') : t('Kopyalanamadı', 'Could not copy'), ok ? 'ok' : 'error');
          return false;
        },
      },
      {
        label: t('Yazdır (kesilebilir kartlar)', 'Print (cut-out cards)'), kind: 'primary',
        onClick: () => {
          const rows = credRows(onlyKnown.checked);
          if (!rows.length) { toast(t('Yazdırılacak taraf yok', 'There are no parties to print'), 'error'); return false; }
          printCreds(rows, url);
          markSaved(rows);
          return false;
        },
      },
    ],
  });
}

// ---------------------------------------------------------------- gruplar

async function addGroup() {
  if (!isAdminNow()) return;
  const v = await promptText(t('Yeni grup', 'New group'), {
    label: t('Grup adı', 'Group name'), okLabel: t('Ekle', 'Add'),
    note: t('Gruplar bir öğeyi tek tıkla bütün bir kabineye açmak için kullanılır. Örnek: Kabine A, Muhalefet.',
      'Groups let you open an item to a whole cabinet with one click. Example: Cabinet A, Opposition.'),
  });
  if (v === null) return;
  await guard(op('group:create', { group: { name: v, nameEn: '', color: nextGroupColor(store.raw) } }), t('Grup eklendi', 'Group added'));
}

async function renameGroup(g) {
  if (!isAdminNow()) return;
  const cur = legacyValue(g, 'name');
  const v = await promptText(t('Grubu yeniden adlandır', 'Rename group'), { label: t('Grup adı', 'Group name'), value: cur });
  if (v === null || (v === cur && !g.nameEn)) return;
  await guard(op('group:update', { id: g.id, patch: { name: v, nameEn: '' } }));
}

async function deleteGroup(g, members) {
  if (!isAdminNow()) return;
  const msg = members
    ? t('"{g}" grubu silinsin mi? {n} üyenin grup bağlantısı kalkar; gruba açılmış öğeleri artık bu yolla göremezler.',
      'Delete the "{g}" group? {n} members lose the link; they will no longer see items opened to the group this way.', { g: groupName(g), n: members })
    : t('"{g}" grubu silinsin mi?', 'Delete the "{g}" group?', { g: groupName(g) });
  if (!await confirmBox([msg, aloneLine({ groups: [g.id] })].filter(Boolean).join(' '), { okLabel: t('Sil', 'Delete'), danger: true })) return;
  await guard(op('group:delete', { id: g.id }), t('Grup silindi', 'Group deleted'));
}

// ---------------------------------------------------------------- acilis

export function init() {
  root = document.getElementById('panel-profiles');
  if (!root) return;
  root.addEventListener('focusout', () => {
    if (deferred) { deferred = false; setTimeout(() => scheduleRender(), 0); }
  });
  store.on('change', (d) => {
    // yalniz kayit saati degistiyse (meta, cevrimici degil) panel ayni kalir (genel denetim Y1)
    if (d && d.meta && !d.online) return;
    // war: ordu ve iliskiler; palette: lejant satiri; oge ve ulkeler yalniz acik kartin sayilari degistiyse
    const moved = !!d && [d.items, d.countries].some((x) => x && (x.upsert.length > 0 || x.remove.length > 0)) && itemsSignature() !== itemsSig;
    if (!d || d.full || d.profiles || d.groups || d.online || d.session || d.war || d.palette || moved) scheduleRender();
  });
  // baglanti yokken yazan dugmeler pasif (ogle turu; gece 9 Kas O4 kalibi)
  store.on('connection', () => syncOfflineControls(root, store.connected));
  // kipe girince panel bosalir, cikinca yeniden kurulur (SPEC-v11 karar 8)
  store.on('viewAs', () => scheduleRender(true));
  render();
}

export { init as initProfilesPanel };
