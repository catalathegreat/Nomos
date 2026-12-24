// Zorby Map: kurgusal Model BM kriz haritasi. Sunum ekranini uzaktan yonetme (SPEC-v16 4, kol B).
// Olaylar api.js staffRequest / store 'present:*'. Zararsiz arayuz kodu. Yalniz Kriz Masasinda kurulur.
//
// Iki taraf ayni modulde:
// - Alan taraf (sunum sekmesi): ilk tam durumdan sonra ve sunum/yazdirma durumu degisince present:state { on } bildirir
//   (U-11, K-6). Gelen present:command'i kendi suzulmus (herkese acik) gorunumunden cozer: gorunume gider (hareket
//   azaltma tercihine uyar), bulten kartini elle acilmis gibi acar, karti kapatir. Odak calinmaz; ekran okuyucuya tek
//   satir. Yazdirma sirasindaki gecici sunum kipi (body.zm-printing) ekran sayilmaz.
// - Gonderen taraf (Kriz Masasinin kendi gorunumu; taraf gozunde ve sunumda yok): ust cubukta "Sunum" yongasi ve
//   menusu, Kayitli gorunumler menusunde "Sunuma gonder" (homeview.js registerViewsMenuRows), herkese acik bulten
//   kartinda "Sunumda goster" (bulletin-actions.js). Ekran yokken eylemler pasif ve nedeni yazili. Canli takip yok.
import { store } from './store.js';
import { el, toast } from './ui.js';
import { staffRequest } from './api.js';
import { popupMenu, closePopupMenu, getMap } from './map.js';
import { offlineWriteText } from './offline.js';
import { viewFromMap, goToView } from './mapview.js';
import { registerBulletinAction } from './bulletin-actions.js';
import { registerViewsMenuRows } from './homeview.js';
import { showBulletinCard, closeBulletinCard, presentAnnounce } from './present.js';
import { resolvePresentCommand, isPublicBulletin } from '/shared/present-remote.js';
import { t, pick } from '/shared/i18n.js';

const REPORT_DELAY_MS = 250;
const SEND_TIMEOUT_MS = 8000; // sunucu ekranlari en cok 4 sn bekler
const VIEWS_IN_MENU = 9;
const ICON = '<rect x="3" y="4" width="18" height="12" rx="1.5"/><path d="M12 16v4"/><path d="M8 20h8"/>';

// ---------------------------------------------------------------- saf yardimcilar (Node testinde dogrudan sinanir)

export function chipLabel(n) {
  const k = Math.max(0, Number(n) || 0);
  if (k === 0) return t('Sunum ekranı yok', 'No presentation screen');
  if (k === 1) return t('Sunum ekranı', 'Presentation screen');
  return t('{n} sunum ekranı', '{n} presentation screens', { n: k });
}

// Yonganin erisilebilir adi: sayi her durumda adla soylenir (rozet aria-hidden; v16 duzeltme R3-11)
export function chipAriaLabel(n, { connected = true } = {}) {
  if (!connected) return t('Sunum ekranı: bağlantı yok', 'Presentation screen: offline');
  const k = Math.max(0, Number(n) || 0);
  if (k === 0) return t('Sunum ekranı yok', 'No presentation screen');
  return t('{n} sunum ekranı bağlı', k === 1 ? '{n} presentation screen connected' : '{n} presentation screens connected', { n: k });
}

export function noScreenText() {
  return t('Sunum ekranı yok. Projeksiyondaki sekmede hesap menüsünden Sunum kipini açın.',
    'No presentation screen. Turn on Presentation mode from the account menu in the tab on the projector.');
}

export function privacyWarnText() {
  return t('Sunum ekranı bu konuma gider; gizli bir öğeyi ele vermeyen bir yer seçin.',
    'The presentation screen moves to this place; pick a place that does not give away a hidden item.');
}

// Eylem neden pasif: '' (etkin), cevrimdisi ya da ekran yok
export function disabledReason({ screens = 0, connected = true } = {}) {
  if (!connected) return offlineWriteText();
  if (!(Number(screens) > 0)) return noScreenText();
  return '';
}

// Sunucu yaniti -> gonderene bildirim { text, kind } (kind: toast turu)
export function resultText(res, kind = 'view') {
  if (!res || typeof res !== 'object') return { text: t('Sunucu yanıt vermedi', 'The server did not respond'), kind: 'error' };
  if (res.ok !== true) {
    const text = pick(res, 'error') || t('Sunum komutu gönderilemedi', 'The presentation command could not be sent');
    return { text, kind: 'error' };
  }
  const sent = Math.max(0, Number(res.sent) || 0);
  const acked = Math.max(0, Math.min(sent, Number(res.acked) || 0));
  const reasons = Array.isArray(res.reasons) ? res.reasons : [];
  const silent = reasons.filter((r) => r === 'timeout').length;
  if (sent > 0 && acked === sent) {
    // SPEC-v16 4: kac ekrandan kacinin aldigi; birden cok ekranda sayi yazilir (R2-4), tek ekranda metin yeter
    if (sent > 1) {
      const v = { n: sent };
      if (kind === 'bulletin') return { text: t('Bülten sunum ekranlarında açıldı ({n}/{n})', 'The bulletin opened on the presentation screens ({n}/{n})', v), kind: 'info' };
      if (kind === 'clear') return { text: t('Sunum ekranlarındaki kart kapatıldı ({n}/{n})', 'The card on the presentation screens was closed ({n}/{n})', v), kind: 'info' };
      return { text: t('Sunum ekranları bu görünüme gitti ({n}/{n})', 'The presentation screens moved to this view ({n}/{n})', v), kind: 'info' };
    }
    if (kind === 'bulletin') return { text: t('Bülten sunum ekranında açıldı', 'The bulletin opened on the presentation screen'), kind: 'info' };
    if (kind === 'clear') return { text: t('Sunum ekranındaki kart kapatıldı', 'The card on the presentation screen was closed'), kind: 'info' };
    return { text: t('Sunum ekranı bu görünüme gitti', 'The presentation screen moved to this view'), kind: 'info' };
  }
  if (acked > 0) {
    const text = silent
      ? t('{k}/{n} sunum ekranında uygulandı; {m} ekran yanıt vermedi', 'Applied on {k} of {n} presentation screens; {m} did not respond', { k: acked, n: sent, m: silent })
      : t('{k}/{n} sunum ekranında uygulandı', 'Applied on {k} of {n} presentation screens', { k: acked, n: sent });
    return { text, kind: 'warn' };
  }
  if (silent) return { text: t('Sunum ekranı yanıt vermedi; bağlantısı kopmuş olabilir', 'The presentation screen did not respond; it may have lost its connection'), kind: 'error' };
  if (reasons.includes('notFound')) {
    return { text: t('Bülten sunum ekranında bulunamadı; herkese açıklığı değişmiş olabilir', 'The bulletin was not found on the presentation screen; its visibility may have changed'), kind: 'error' };
  }
  if (reasons.includes('notActive')) {
    return { text: t('Sunum ekranı şu an komut alamıyor (yazdırma ya da çıkış)', 'The presentation screen cannot take commands right now (printing or leaving)'), kind: 'error' };
  }
  return { text: t('Sunum ekranı komutu uygulayamadı', 'The presentation screen could not apply the command'), kind: 'error' };
}

// Alan sekmenin uygulamasi. deps: { active, bulletins, goTo(view) -> bool, showCard(id) -> bool, closeCard(),
// announce(text) }. Doner: ack yaniti { ok: true } ya da { ok: false, reason }.
export function applyCommand(cmd, deps = {}) {
  const r = resolvePresentCommand(cmd, { active: !!deps.active, bulletins: deps.bulletins || [] });
  if (r.reason) return { ok: false, reason: r.reason };
  if (r.action === 'view') {
    if (!deps.goTo || !deps.goTo(r.view)) return { ok: false, reason: 'invalid' };
    if (deps.announce) deps.announce(t('Harita yeni görünüme taşındı', 'The map moved to a new view'));
    return { ok: true };
  }
  if (r.action === 'bulletin') return deps.showCard && deps.showCard(r.id) ? { ok: true } : { ok: false, reason: 'notFound' };
  if (deps.closeCard) deps.closeCard();
  return { ok: true };
}

// Bu sekme su an sunum ekrani mi (yazdirmanin gecici sunum kipi sayilmaz; present.js active() ile ayni kural)
export function screenActive(st = store, body = typeof document !== 'undefined' ? document.body : null) {
  const printing = !!(body && body.classList && body.classList.contains('zm-printing'));
  return !!(st && st.isPresenting() && !printing);
}

// ---------------------------------------------------------------- modul durumu

// Personel istegi (testler sahtesini verir: _setStaffRequestForTest)
let request = staffRequest;
export function _setStaffRequestForTest(fn) { request = typeof fn === 'function' ? fn : staffRequest; }

const R = {
  inited: false,
  map: null,
  screens: 0,
  known: false, // sayi sunucudan en az bir kez geldi
  lastSent: null, // son bildirilen on/off
  timer: null,
  force: false,
  busy: false,
  wrap: null,
  chip: null,
  label: null,
  badge: null,
  live: null,
  menu: null,
};

const senderOn = () => store.isAdmin() && !store.isViewingAs();
const reasonNow = () => disabledReason({ screens: R.screens, connected: store.connected });
const mapOf = () => R.map || getMap();

function icon() {
  return el('span.ico.pr-ico', {
    'aria-hidden': 'true',
    html: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICON}</svg>`,
  });
}

function say(text) {
  if (!R.live) return;
  R.live.textContent = '';
  setTimeout(() => { if (R.live) R.live.textContent = text; }, 30);
}

// ---------------------------------------------------------------- alan taraf

function scheduleReport(force = false) {
  if (force) R.force = true;
  if (R.timer) clearTimeout(R.timer);
  R.timer = setTimeout(report, REPORT_DELAY_MS);
}

async function report() {
  R.timer = null;
  if (!store.connected || !store.isAdmin()) return;
  const on = screenActive();
  if (!R.force && on === R.lastSent) return;
  R.force = false;
  try {
    const res = await request('present:state', { on });
    if (res && res.ok === true) {
      R.lastSent = on;
      setScreens(res.screens);
    }
  } catch { /* cevrimdisi ya da yanit yok: bir sonraki tam durumda yeniden bildirilir */ }
}

function onCommand(payload) {
  const ack = payload && typeof payload.ack === 'function' ? payload.ack : null;
  const cmd = payload ? payload.data : null;
  let reply;
  try {
    reply = applyCommand(cmd, {
      active: screenActive(),
      bulletins: store.view().bulletins,
      goTo: (view) => goToView(mapOf(), view),
      showCard: showBulletinCard,
      closeCard: closeBulletinCard,
      announce: presentAnnounce,
    });
  } catch (e) {
    console.error('[sunum uzaktan] komut uygulanamadi', e);
    reply = { ok: false, reason: 'invalid' };
  }
  if (ack) ack(reply);
}

// ---------------------------------------------------------------- gonderen taraf

function setScreens(n) {
  const next = Math.max(0, Math.floor(Number(n) || 0));
  const was = R.screens;
  R.screens = next;
  if (R.known && (was === 0) !== (next === 0) && senderOn()) {
    say(next > 0 ? t('Sunum ekranı bağlandı', 'A presentation screen connected') : t('Sunum ekranı kalmadı', 'No presentation screen is left'));
  }
  R.known = true;
  render();
  // acik menu yalniz sayi degisince yeni durumla yeniden kurulur (homeview K-21 kalibi)
  if (was !== next && R.menu && R.menu.node && R.menu.node.isConnected) { closePopupMenu(); openMenu(); }
}

async function send(payload) {
  if (R.busy) return;
  const why = reasonNow();
  if (why) { toast(why, 'warn'); return; }
  R.busy = true;
  if (R.chip) R.chip.setAttribute('aria-busy', 'true');
  try {
    const res = await request('present:send', payload, { timeoutMs: SEND_TIMEOUT_MS });
    const r = resultText(res, payload.kind);
    toast(r.text, r.kind);
  } catch (e) {
    toast(e && e.message ? e.message : t('Sunum komutu gönderilemedi', 'The presentation command could not be sent'), 'error');
  } finally {
    R.busy = false;
    if (R.chip) R.chip.removeAttribute('aria-busy');
  }
}

function sendCurrentView() {
  const view = viewFromMap(mapOf());
  if (!view) return;
  send({ kind: 'view', view });
}

export function chipMenuItems() {
  const why = reasonNow();
  const off = !!why;
  const items = [{ section: t('Sunum ekranı', 'Presentation screen') }];
  if (!store.connected) items.push({ note: offlineWriteText() });
  else if (!(R.screens > 0)) items.push({ note: noScreenText() });
  items.push({ label: t('Şu anki görünümümü gönder', 'Send my current view'), icon: 'map', disabled: off, title: why || undefined, onClick: () => sendCurrentView() });
  items.push({ note: privacyWarnText() });
  items.push({ label: t('Kartı kapat', 'Close the card'), icon: 'x', disabled: off, title: why || undefined, onClick: () => send({ kind: 'clear' }) });
  return items;
}

function openMenu() {
  if (!R.chip || R.chip.hidden) return;
  R.menu = popupMenu(R.chip, chipMenuItems(), { align: 'right', className: 'pr-menu' });
  const node = R.menu && R.menu.node;
  if (!node) return;
  // K-19: gizlilik uyarisi gorunur satir; "Su anki gorunumumu gonder" maddesi onu aria-describedby ile okur
  const warn = [...node.querySelectorAll('.menu-note')].find((n) => n.textContent === privacyWarnText());
  if (warn) {
    warn.id = 'pr-warn';
    warn.classList.add('pr-warn');
    const btn = warn.previousElementSibling;
    if (btn && btn.classList.contains('menu-item')) btn.setAttribute('aria-describedby', 'pr-warn');
  }
}

// Kayitli gorunumler menusune "Sunuma gonder" bolumu (ilk dokuz gorunum; ad yalniz bu menude, komutta yalniz kimlik)
export function viewsMenuRows(list) {
  if (!senderOn() || !Array.isArray(list) || !list.length) return [];
  const why = reasonNow();
  const rows = [{ sep: true }, { section: t('Sunuma gönder', 'Send to the presentation') }];
  if (why) rows.push({ note: why });
  for (const v of list.slice(0, VIEWS_IN_MENU)) {
    // ad ustteki "git" satiriyla ayni: ekran okuyucu ikisini ayirsin diye erisilebilir ad eylemi soyler (R3-10)
    rows.push({
      label: v.name, title: why || t('{name} görünümünü sunum ekranına gönder', 'Send the view {name} to the presentation screen', { name: v.name }),
      ariaLabel: t('{name}: sunum ekranına gönder', '{name}: send to the presentation screen', { name: v.name }),
      icon: 'expand', disabled: !!why, onClick: () => send({ kind: 'view', viewId: v.id }),
    });
  }
  return rows;
}

function syncBulletinButton(btn) {
  const why = reasonNow();
  const label = t('Sunumda göster', 'Show on the presentation screen');
  btn.setAttribute('aria-disabled', why ? 'true' : 'false');
  btn.title = why ? `${label}: ${why}` : label;
}

// Bulten kartinin islem satiri: yalniz herkese acik bultende ve Kriz Masasinin kendi gorunumunde
export function bulletinButton(b) {
  if (!senderOn() || !b || typeof b.id !== 'string' || !isPublicBulletin(b)) return null;
  const label = t('Sunumda göster', 'Show on the presentation screen');
  const btn = el('button.icon-btn.pr-bulletin-btn', {
    type: 'button', 'aria-label': label, dataset: { prBulletin: b.id },
    onclick: () => send({ kind: 'bulletin', id: b.id }),
  }, icon());
  syncBulletinButton(btn);
  return btn;
}

function render() {
  if (R.chip) {
    const show = senderOn();
    R.wrap.hidden = !show;
    if (!show && R.menu && R.menu.node && R.menu.node.isConnected) closePopupMenu();
    const n = R.screens;
    // baglanti yokken sayi bilinmez (R2-2): "baglanti yok" ve rozet 0; yeniden baglaninca tam durum sayiyi getirir
    const on = store.connected;
    const label = on ? chipLabel(n) : chipAriaLabel(0, { connected: false });
    R.label.textContent = label;
    R.badge.textContent = String(on ? n : 0);
    R.chip.classList.toggle('pr-none', !on || !(n > 0));
    R.chip.setAttribute('aria-label', chipAriaLabel(n, { connected: on }));
    R.chip.title = !on ? offlineWriteText() : (n > 0 ? label : noScreenText());
  }
  if (typeof document !== 'undefined' && document.querySelectorAll) {
    for (const btn of document.querySelectorAll('.pr-bulletin-btn')) syncBulletinButton(btn);
  }
}

function buildChip() {
  const right = document.getElementById('topbar-right');
  if (!right || document.getElementById('present-remote')) return;
  R.label = el('span.pr-label');
  R.badge = el('span.pr-badge', { 'aria-hidden': 'true' });
  R.chip = el('button.tb-chip.pr-chip', {
    type: 'button', 'aria-haspopup': 'menu', 'aria-expanded': 'false', onclick: () => openMenu(),
  }, icon(), R.label, R.badge);
  R.live = el('span.sr-only', { role: 'status', 'aria-live': 'polite' });
  R.wrap = el('div#present-remote.pr-wrap.zm-noprint', {}, R.chip, R.live);
  // undo.js kalibi: modul ust cubuga kendini ekler (main.js'e dokunmadan); Davet et'in onune
  const before = document.getElementById('invite-container');
  if (before && before.parentNode === right) right.insertBefore(R.wrap, before);
  else right.append(R.wrap);
}

function watchPrinting() {
  if (typeof MutationObserver !== 'function' || !document.body) return;
  let was = document.body.classList.contains('zm-printing');
  new MutationObserver(() => {
    const now = document.body.classList.contains('zm-printing');
    if (now === was) return;
    was = now;
    scheduleReport();
  }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
}

// ctx: main.js baglami ({ map, store, ... }); store'suz cagri (iskelet testi) hicbir sey kurmaz
export function initPresentRemote(ctx) {
  if (R.inited || !ctx || !ctx.store || typeof document === 'undefined') return;
  // sunum ve uzaktan yonetim yalniz Kriz Masasinda; rol degisirse sayfa yeniden yuklenir (main.js)
  if (!store.isAdmin()) return;
  R.inited = true;
  R.map = ctx.map || null;
  buildChip();
  registerBulletinAction((b) => bulletinButton(b));
  registerViewsMenuRows((list) => viewsMenuRows(list));
  store.on('present:screens', (p) => setScreens(p && p.data ? p.data.count : 0));
  store.on('present:command', onCommand);
  // ilk tam durumdan sonra (her yeniden baglanmada tam durum gelir) bildirim zorunlu: sunucu yeni sokette bayragi
  // false baslatir ve sayiyi ack ile verir
  store.on('change', (d) => { if (d && d.full) scheduleReport(true); });
  store.on('presenting', () => { scheduleReport(); render(); });
  store.on('viewAs', render);
  // kopunca sayi unutulur (R2-2): sunucu yeni sokette sayiyi tam durumdan sonra yeniden verir
  store.on('connection', (c) => {
    if (!c) { R.screens = 0; R.known = false; }
    render();
  });
  watchPrinting();
  render();
  // modul tam durumdan sonra yuklenir: ilk bildirim burada
  if (store.connected) scheduleReport(true);
}

export const init = initPresentRemote;
