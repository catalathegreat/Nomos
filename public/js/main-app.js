// Zorby Map: kurgusal Model BM kriz haritasi. Uygulama kabugu (v19 ile public/js/main.js'ten tasindi): modul duzeyi
// durum, acilis, baglanti, kilit kaybi, cikis, enterApp, bantlar, sunum kipi, sol sekmeler, baslangic karti. Zararsiz kod.
import { store } from './store.js';
import { api, connectSocket, disconnectSocket, loadAuth, clearAuth, socketLimitBootText } from './api.js';
import * as ui from './ui.js';
import { initMap, svgIcon } from './map.js';
import { installShellFlags } from './shell-flags.js';
import { installToastPlace } from './toast-place.js';
import { installDragTipGuard } from './map-calm.js';
import '/shared/schema.js';
import { t, pick, getLang } from '/shared/i18n.js';
import {
  whoAmI, authClosedText, kickedText, presentExitFocus, shouldAutoOpenWhoAmI, markWhoAmISeen, leftTabAllowed,
  resolveLeftTabs, signedInInviteCode, otherAccountUrl, tabViewerOf, keepClosedReason,
  keepPresenting, keptPresenting,
} from './shell.js';
import './invite-qr.js';
import './doctitle.js';
import './save-track.js';
import './account-menu.js';
import { whoAmIReadsLine } from './bulletin-reads.js';
import { markLeaving, pageLeaving } from './leaving.js';
import {
  el, clear, toast, $, LS_LEFT_TAB, LS_START, ctx, isNarrow, lsGet, lsSet, logo, roleLabel, timeHM, themeButton,
  watchSystemTheme, langSwitch,
} from './main-common.js';
import { MODULES, DESK_ONLY, ON_NEED } from './main-panels.js';
import { createBackNews, seenKey } from './updates.js';
import { viewStorageKey } from '/shared/views.js';
import { asset } from './asset.js';
import { reach, reloadAction } from './late.js';
import { forgetToken, rememberCurrent, stripCodeFromUrl, renderLanding } from './main-landing.js';
import {
  updateTopbar, renderLiveChips, scheduleSize, initSaveState, trackSave, renderSaveStatus, updateViewAs, myCountries, openMyCountry,
} from './main-topbar.js';
import { sessionNameText, installShortcutKey } from './main-account.js';

let appStarted = false;
let initialRole = null;
let initialSessionId = null;
let bootUnsubs = [];

let leftAutoCollapsed = false;
let lastSessionSig = '';
let tabBeforeViewAs = null; // taraf gozunden donunce kipe girerken acik olan yonetici sekmesi geri acilir
let inviteNoticeCode = ''; // girisli tarayicida acilan davet adresinin kodu (SPEC-v11 karar 9); bos: bilgi satiri yok

// Modul yukleme hatasinin metni: ad, ileti ve yigin dize olarak yazilir (konsol nesneyi yalniz "JSHandle@object" diye
// ozetleyebilir; Firefox'un dinamik import hatasi Error degil DOMException ya da TypeError olabilir). docs/denetim/v38-2026-12-15/duman-duzeltme.md
function loadErrorText(e) {
  if (!e || typeof e !== 'object') return String(e);
  const head = `${e.name || 'Error'}: ${e.message || ''}`;
  const where = e.fileName ? ` (${e.fileName}:${e.lineNumber || 0}:${e.columnNumber || 0})` : '';
  const stack = typeof e.stack === 'string' && e.stack ? `\n${e.stack}` : '';
  return head + where + stack;
}

// ---------------------------------------------------------------- baglanti

function showBoot(message, { withCancel = false } = {}) {
  let ov = $('#boot-overlay');
  if (!ov) {
    ov = el('div#boot-overlay.boot-overlay', { role: 'status' });
    document.body.append(ov);
  }
  clear(ov);
  ov.append(el('div.boot-box', {},
    logo('spin'),
    el('div.boot-msg', {}, message),
    withCancel ? el('div.boot-actions', {},
      el('button.btn.ghost.sm', {
        type: 'button',
        onclick: () => { cleanupBoot(); disconnectSocket(); clearAuth(); hideBoot(); renderLanding(); },
      }, t('Giriş ekranına dön', 'Return to the start screen'))) : null));
  ov.hidden = false;
}

function hideBoot() {
  const ov = $('#boot-overlay');
  if (ov) ov.remove();
}

function cleanupBoot() {
  bootUnsubs.forEach((u) => u());
  bootUnsubs = [];
}

export function startConnection(token, { inviteCode = '' } = {}) {
  // davet bilgi satiri yalniz acilista kayitli girisle baglanilirken cikar; elle giriste (kod + sifre) cikmaz
  inviteNoticeCode = inviteCode || '';
  cleanupBoot();
  showBoot(t('Komuta ağına bağlanılıyor…', 'Connecting to the command network…'));
  // v13 duzeltme RA-5: soket tavaninda bekleyen sekme sunucu cokmus gibi gosterilmez; "Giris ekranina don" dugmesi de
  // cikmaz (ortak girisi silip obur sekmeleri dusururdu). Sekme kendiliginden yeniden dener (api.js).
  // Duzeltme 1. gecis (S-4, R-5): metin ret kapsamina gore (api.js socketLimitBootText); komite ve ag tavaninda tek
  // sekmesi olan delegeye "sekmeleri kapatin" denmez.
  const limitedText = () => socketLimitBootText(store.socketLimitScope);
  const slow = setTimeout(() => {
    if (appStarted) return;
    if (store.socketLimited) showBoot(limitedText());
    else showBoot(t('Sunucuya ulaşılamıyor, yeniden deneniyor…', 'The server cannot be reached, retrying…'), { withCancel: true });
  }, 7000);
  bootUnsubs.push(() => clearTimeout(slow));
  bootUnsubs.push(store.on('bootNote', (text) => { clearTimeout(slow); if (!appStarted) showBoot(text, { withCancel: true }); }));
  bootUnsubs.push(store.on('socketLimit', () => { if (!appStarted) showBoot(limitedText()); }));
  bootUnsubs.push(store.on('change', () => {
    if (appStarted || !store.raw.me || !store.raw.session) return;
    cleanupBoot();
    enterApp().catch((e) => {
      console.error(e);
      toast(t('Uygulama açılamadı: {m}', 'The application could not start: {m}', { m: ui.errorMessage(e) }), 'error', 8000);
    });
  }));
  bootUnsubs.push(store.on('authFailed', () => {
    if (appStarted) return;
    cleanupBoot();
    disconnectSocket();
    clearAuth();
    hideBoot();
    const entry = forgetToken(token);
    renderLanding({ prefill: entry ? { code: entry.code, username: entry.username } : null });
    toast(t('Giriş süresi dolmuş. Şifrenizle yeniden girin; harita olduğu gibi duruyor.', 'Your sign-in has expired. Sign in again with your password; the map is as you left it.'), 'warn', 6000);
  }));
  // Uygulama acilmadan gelen 'kicked' (profil silinmis, komite arsivde): sunucu baglantiyi kapatir ve api.js yeniden
  // baglanmaz; acilis ekraninda takili kalmak yerine giris ekranina donulur (gece duzeltme O-1)
  bootUnsubs.push(store.on('kicked', (info) => {
    if (appStarted) return;
    cleanupBoot();
    disconnectSocket();
    clearAuth();
    hideBoot();
    forgetToken(token);
    renderLanding();
    const reason = info && info.reason ? t(info.reason, info.reasonEn || info.reason) : '';
    toast(reason ? t('Oturumunuz kapatıldı: {r}', 'Your session was closed: {r}', { r: reason }) : t('Oturumunuz kapatıldı', 'Your session was closed'), 'error', 6000);
  }));
  watchServerNotices(connectSocket(token));
}

// ---------------------------------------------------------------- kilit kaybi (sunucu veri klasorunun sahibi degil)

// Sunucu, veri klasorunun kilidi baska bir surece gecince diske yazmayi birakir ve adminlere haber verir.
// Kabul edilen bicimler (biri yeter): oturum yamasinda `session.lockLost` (true, zaman damgasi ya da
// { message, messageEn, at }), soket olayi 'lockLost' ya da { code: 'lockLost', ... } tasiyan 'notice' / 'warning'.
// Serit kalicidir: kapatma dugmesi yok, sayfa yenilenince sunucu durumu yine soylerse yine gorunur.
export let lockLost = null;

function normalizeLockNotice(v) {
  if (!v) return null;
  const out = { message: '', messageEn: '', at: 0 };
  if (typeof v === 'number' && Number.isFinite(v)) out.at = v;
  else if (typeof v === 'object') {
    const str = (x) => (typeof x === 'string' ? x.trim().slice(0, 400) : '');
    out.message = str(v.message) || str(v.reason) || str(v.text) || str(v.tr);
    out.messageEn = str(v.messageEn) || str(v.reasonEn) || str(v.textEn) || str(v.en);
    const at = Number(v.at || v.since || v.lostAt);
    if (Number.isFinite(at) && at > 0) out.at = at;
  }
  return out;
}

function isLockNotice(payload) {
  if (!payload || typeof payload !== 'object') return false;
  const code = String(payload.code || payload.kind || payload.type || '');
  return /lock/i.test(code);
}

function setLockLost(v) {
  const next = normalizeLockNotice(v);
  if (!next && !lockLost) return;
  if (next && lockLost && next.message === lockLost.message && next.messageEn === lockLost.messageEn && next.at === lockLost.at) return;
  lockLost = next;
  renderLockBanner();
  renderSaveStatus();
}

// v49 Z-3, v50: harita bir kayda dondu ya da oteki masa oyun tarihini geri aldi. Donuste eski tarihin ozetleri ekrandan kalkar; geri alinan tarihte onlari eco-notify.js kaldirir
const backNews = createBackNews({
  read: (k) => localStorage.getItem(k), write: (k, v) => localStorage.setItem(k, v),
  visited: (sid, pid) => localStorage.getItem(viewStorageKey(sid, pid)) || localStorage.getItem(seenKey(sid, pid)),
  hidden: () => document.hidden || store.isPresenting(), day: () => { const s = store.raw.session; return s && s.settings && s.settings.gameDate; },
  past: () => { for (const slot of ['date', 'moves', 'fx']) ui.dropToast(slot); },
  say: (info) => ui.toast(t(info.message, info.messageEn), 'info', 9000, { slot: info.code }),
});
document.addEventListener('visibilitychange', () => backNews.flush());
for (const ev of ['change', 'viewAs']) store.on(ev, () => backNews.flush()); // sunum bitince ikisi de gelir

function watchServerNotices(socket) {
  if (!socket || typeof socket.on !== 'function') return;
  socket.onAny((name, st) => { if (name === 'state') backNews.state(st); }); // oteki dinleyicilerden once
  socket.on('notice:own', (info) => backNews.own(info));
  socket.on('lockLost', (info) => setLockLost(info || true));
  const generic = (info) => {
    if (isLockNotice(info)) { setLockLost(info); return; }
    // Bozuk oturum dosyasi en yeni otomatik yedekten kuruldu: Kriz Masasi kaybolan sureyi bilsin
    // SPEC-v23: sunucu bilgisayarindaki ikinci yedek alinamadi (sunucu Kriz Masasina bir kez gonderir)
    if (info && (info.code === 'sessionRecovered' || info.code === 'localBackupFailed' || info.code === 'entriesSkipped' || info.code === 'historyShort')) ui.toast(t(info.message || '', info.messageEn || info.message || ''), 'warn', 15000);
    if (info && (info.code === 'mapRestored' || info.code === 'dateBack')) backNews.notice(info);
  };
  socket.on('notice', generic);
  socket.on('warning', generic);
}

function syncLockFromSession() {
  const s = store.raw.session;
  if (!s) return;
  const v = s.lockLost || s.lockWarning || s.storageLost || null;
  if (v || lockLost) setLockLost(v);
}

function lockBannerNode() {
  let banner = document.getElementById('lock-banner');
  if (banner) return banner;
  const app = $('#screen-app');
  if (!app) return null;
  banner = el('div', { id: 'lock-banner', role: 'alert', hidden: true });
  const after = $('#viewas-banner');
  if (after && after.parentNode === app) after.after(banner);
  else app.prepend(banner);
  return banner;
}

function renderLockBanner() {
  const banner = lockBannerNode();
  if (!banner) return;
  const show = !!lockLost && store.isAdmin();
  document.body.classList.toggle('lock-lost', show);
  if (!show) { banner.hidden = true; clear(banner); return; }
  clear(banner);
  // sunucunun iki dilli metni (server/realtime.js lockLostWarning) ne yapilacagini da soyler; yoksa yerel metin
  const fromServer = !!(lockLost.message || lockLost.messageEn);
  const msg = fromServer
    ? t(lockLost.message || lockLost.messageEn, lockLost.messageEn || lockLost.message)
    : t('Bu sunucu artık veri klasörünün sahibi değil: aynı klasörü başka bir Zorby Map sunucusu açtı. Bu pencerede yapılan değişiklikler artık diske kaydedilmiyor. Diğer sunucuyu kullanın ya da bu sunucuyu kapatıp yeniden başlatın.',
      'This server no longer owns the data folder: another Zorby Map server opened the same folder. Changes made in this window are no longer saved to disk. Use the other server, or close this server and start it again.');
  const since = lockLost.at ? t('{time} itibarıyla', 'Since {time}', { time: timeHM(lockLost.at) }) : '';
  banner.append(
    svgIcon('cloudOff'),
    el('span.lock-banner-text', {}, since ? el('strong', {}, `${since}: `) : null, msg));
  banner.hidden = false;
}

let sessionClosing = false; // sunucu oturumu kapatti; sayfa giris ekranina donuyor
let loggingOut = false; // kendi cikisimiz suruyor: sunucunun ayni jetona gonderdigi 'kicked' bu sekmede yok sayilir
// cikistan sonra acilacak adres ("Baska hesapla gir": giris ekrani ayni kodla, SPEC-v11 karar 9); bos: giris ekrani
let logoutTo = '';
export async function logout() {
  loggingOut = true;
  store.emit('pendingWrites:discard');
  const auth = loadAuth();
  await api.logout();
  if (auth && auth.token) forgetToken(auth.token);
  clearAuth();
  disconnectSocket();
  location.href = logoutTo || location.pathname;
}

// ---------------------------------------------------------------- davet adresi girisli tarayicida (SPEC-v11 karar 9, YT-2)
// Bir tarayicida tek giris yuvasi vardir: davet adresi (?code=) girisli tarayicida acilinca giris sorulmaz, kayitli
// hesapla girilir. Ikinci sekme "delege sekmesi" sanilmasin diye kim olarak girildigi soylenir. "Baska hesapla gir"
// cikis yapar (ayni tarayicidaki obur sekmeler de cikar) ve giris ekranini ayni kodla acar. Sekme basina kimlik yok.
function renderInviteNotice() {
  const app = $('#screen-app');
  const code = inviteNoticeCode;
  let box = document.getElementById('invite-notice');
  const me = store.raw.me;
  const s = store.raw.session;
  if (!app || !code || !me || !s) { if (box) box.hidden = true; return; }
  if (!box) {
    box = el('div', { id: 'invite-notice', role: 'status' });
    const before = $('#workspace');
    if (before && before.parentNode === app) app.insertBefore(box, before);
    else app.append(box);
  }
  const name = pick(me, 'displayName') || me.username || '?';
  const role = roleLabel(me.role);
  // gorunen ad rolun adiyla ayniysa ("Kriz Masası") rol bir kez yazilir
  const who = role.toLocaleLowerCase('tr').includes(name.toLocaleLowerCase('tr')) ? role : `${name} (${role})`;
  const same = String(s.code || '').toUpperCase() === code;
  const lead = same
    ? t('Davet adresini açtınız; bu tarayıcıda zaten {who} olarak giriş yapılmış, bu yüzden giriş sorulmadı.',
      'You opened the invite address; this browser is already signed in as {who}, so you were not asked to sign in.', { who })
    : t('Açtığınız davet adresi başka bir komitenin (kod {code}). Bu tarayıcıda {session} komitesine {who} olarak giriş yapılmış; o komite açıldı.',
      'The invite address you opened belongs to another committee (code {code}). This browser is signed in to {session} as {who}; that committee was opened.',
      { code, who, session: sessionNameText() });
  const hint = store.isAdmin()
    ? t('Bir tarafın ne gördüğünü denemek için "Gözüyle bak"ı kullanın ya da gizli pencere açın.',
      'To check what a party sees, use "View as" or open a private window.')
    : t('Başka bir hesabı denemek için gizli pencere açın.', 'To try another account, open a private window.');
  const close = () => { inviteNoticeCode = ''; box.hidden = true; };
  clear(box);
  box.append(
    svgIcon('user'),
    // ikinci cumle telefonda gizlenir (inceleme A-9: satir 390 pikselde 172 piksel tutuyordu)
    el('span.invite-notice-text', {}, el('strong', {}, lead), ' ', el('span.invite-notice-hint', {}, hint)),
    el('button.btn.sm', {
      type: 'button',
      onclick: async () => {
        const ok = await ui.confirmBox(
          t('Çıkış yapılsın mı? Bu tarayıcıda aynı girişle açık öbür sekmeler de çıkar. Giriş ekranı {code} koduyla açılır; harita olduğu gibi durur.',
            'Sign out? Other tabs in this browser that use the same sign-in are signed out too. The start screen opens with the code {code}; the map stays as it is.', { code }),
          { okLabel: t('Çıkış yap', 'Sign out') });
        if (ok) { logoutTo = otherAccountUrl(location.pathname, code); logout(); }
      },
    }, svgIcon('logout'), ` ${t('Başka hesapla gir', 'Sign in with another account')}`),
    el('button.icon-btn', {
      type: 'button', title: t('Bilgiyi kapat', 'Dismiss'), 'aria-label': t('Bilgiyi kapat', 'Dismiss'), onclick: close,
    }, svgIcon('x')));
  box.hidden = false;
}

async function enterApp() {
  if (appStarted) return;
  appStarted = true;
  initialRole = store.raw.me.role;
  initialSessionId = store.raw.session.id;
  hideBoot();
  $('#screen-landing').hidden = true;
  clear($('#screen-landing'));
  // telefonda sol panel ilk karede gorunup kaymasin (gece 9 Kas D3): sinif kabuk gosterilmeden once
  if (isNarrow()) { document.body.classList.add('left-collapsed'); leftNarrowAuto = true; }
  resumePresenting(); // v49 H-1: kabuk gosterilmeden once
  document.body.classList.add('in-app');
  $('#screen-app').hidden = false;
  watchNarrow();
  watchLeftPanel();
  rememberCurrent();
  stripCodeFromUrl();

  buildTopbar();
  buildStatusbar();
  buildTabs();
  updateTopbar();
  renderInviteNotice();

  const desk = store.isAdmin();
  if (store.canAuthor()) await loadDrawLibrary();
  const map = initMap(ctx);
  ctx.map = map;
  // SPEC-v33 3.8: harita suruklenirken oge ipuclari acilmaz
  installDragTipGuard(map);

  await loadModules(MODULES.filter((m) => desk || !(DESK_ONLY.has(m.key) || ON_NEED.has(m.key))));
  if (!desk) watchNeed(MODULES.filter((m) => ON_NEED.has(m.key)));
  // SPEC-v38 kisim 2.1: Gelismeler sekmesinde "Dunya" bolumu (ulke durumu karolari ve sessiz haber akisi). Gelismeler paneli
  // kurulduktan sonra yuklenir (bolum panelin basligindan sonra durur); yuklenemezse panel olagan calisir.
  // Uygulama hazir olduktan sonra iner: dil degisimi yenilemesi indirmeyi keserse Firefox ve WebKit reddeder; o zaman basilmaz (leaving.js).
  import('./world-panel.js').then((m) => m.initWorldPanel(ctx), (e) => { if (pageLeaving()) return; console.error(`[main] ./world-panel.js yüklenemedi: ${loadErrorText(e)}`); });
  // SPEC-v44: altinda "Anlaşmalar ve kararlar"; "Yaklaşan işler" yalniz Kriz Masasinda iner
  for (const path of ['./pacts-panel.js', ...(store.isAdmin() ? ['./agenda-panel.js'] : [])]) import(path).then((m) => m.init(ctx), (e) => { if (pageLeaving()) return; console.error(`[main] ${path} yüklenemedi: ${loadErrorText(e)}`); });

  wireStore();
  installShortcutKey();
  installPresentKeys();
  installUnloadGuard();
  setupInspectorWatch();
  initSaveState();
  renderStartCard().catch((e) => console.error('[zorby] baslangic karti', e));
  if (ctx.partiesFirst) { ctx.partiesFirst = false; setTimeout(openFirstParty, 0); }
  if (store.isPresenting()) store.emit('presenting', true); // modullerden once acildi (resumePresenting)
  // modullerin hepsi ilk durumu tam cizsin
  store.emit('change', { full: true });
  backNews.ready();
  store.emit('connection', store.connected);
  scheduleAutoWhoAmI();
}

// Cizim kutuphanesi (Geoman, 85 KB) yalniz duzenleyebilene iner. Harita kurulmadan once yuklenir; cizim izni sonradan gelirse acik haritaya takilir.
let drawLibrary = null;
function loadDrawLibrary() {
  if (window.L && window.L.PM) return Promise.resolve();
  drawLibrary ||= fetchDrawLibrary().then(() => { drawLibrary = null; }); // inemeyen betik yeniden istenebilir, inen iki kez istenmez
  return drawLibrary;
}
function fetchDrawLibrary() {
  const css = el('link', { rel: 'stylesheet', href: asset('/vendor/geoman/leaflet-geoman.css') });
  const base = document.querySelector('link[href*="/css/base.css"]');
  if (base) base.before(css); else document.head.append(css); // uygulamanin stilleri ustun kalir
  return new Promise((resolve) => {
    document.head.append(el('script', { src: asset('/vendor/geoman/leaflet-geoman.min.js'), onload: resolve, onerror: () => { console.error('[main] çizim kütüphanesi yüklenemedi'); resolve(); } }));
  });
}

// Delege ve gozlemci: kalan moduller (ozellikler paneli, sag tik menusu, kisayollar, yazdirma) ilk gerektiginde iner ve o hareket yeniden oynatilir
function watchNeed(list) {
  const box = ctx.map.getContainer();
  const offs = [];
  let done = null;
  let last = null; // yuklenirken birden cok hareket yapildiysa yalniz sonuncusu oynatilir
  const go = (again = () => {}) => {
    last = again;
    done ||= (async () => {
      for (const off of offs) off();
      await reach();
      await loadModules(list);
      await import('./shortcut-keys.js').catch(() => {}); // shortcuts.js dagiticiyi ayrica baslatir: tus ondan sonra oynatilsin
      if (store.selection) store.emit('selection');
    })();
    ctx.panelComing = done.finally(() => { ctx.panelComing = null; }); // odak panelin yerini bilsin (render.js afterPanel)
    done.then(() => { if (last === again) again(); });
  };
  const listen = (node, type, fn) => { node.addEventListener(type, fn, true); offs.push(() => node.removeEventListener(type, fn, true)); };
  const menuAt = (target, x, y) => go(() => { if (target.isConnected) target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: x, clientY: y })); });
  listen(box, 'contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); menuAt(e.target, e.clientX, e.clientY); });
  let press = null;
  listen(box, 'touchstart', (e) => {
    clearTimeout(press);
    const p = e.touches.length === 1 ? e.touches[0] : null;
    if (p) press = setTimeout(() => menuAt(e.target, p.clientX, p.clientY), 550);
  });
  for (const type of ['touchmove', 'touchend', 'touchcancel']) listen(box, type, () => clearTimeout(press));
  listen(document, 'keydown', (e) => {
    const atMap = e.target === document.body || e.target === box;
    if (e.isTrusted && atMap && e.key.startsWith('Arrow') && !document.querySelector('.modal-backdrop')) { // oklar haritayi gezdirir (kisayollar)
      go(() => e.target.dispatchEvent(new KeyboardEvent('keydown', e)));
      return;
    }
    const print = (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p';
    if (!e.isTrusted || document.querySelector('.modal-backdrop') || (!print && (e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1
      || e.target.closest('input, textarea, select, [contenteditable]')))) return;
    if (print) e.preventDefault();
    go(() => e.target.dispatchEvent(new KeyboardEvent('keydown', e)));
  });
  offs.push(store.on('selection', () => { if (store.selection) go(); }),
    store.on('command:activate', (d) => go(() => store.emit('command:activate', d))));
  if (store.selection || store.canAuthor()) go();
  // cizim izni sonradan verildi: kutuphane acik haritaya takilir
  store.on('change', () => {
    if (!store.canAuthor() || (window.L && window.L.PM)) return;
    loadDrawLibrary().then(() => go(async () => {
      if (!ctx.map.pm && window.L.PM) ctx.map.pm = new window.L.PM.Map(ctx.map);
      (await import('./draw.js')).bindPm();
    }));
  });
}

// Modulleri ayri ayri yukler: biri bozuksa digerleri calismaya devam eder
async function loadModules(list) {
  // tuslar arac cubuguyla birlikte hazir olsun: shortcuts.js bu dosyayi acilista ister
  const keys = list.some((m) => m.key === 'shortcuts') ? [import('./shortcut-keys.js')] : [];
  const loaded = await Promise.allSettled([...list.map((m) => import(m.path)), ...keys]);
  const failed = [];
  list.forEach((m, i) => {
    const r = loaded[i];
    const name = t(m.label[0], m.label[1]);
    if (r.status !== 'fulfilled') {
      console.error(`[main] ${m.path} yüklenemedi: ${loadErrorText(r.reason)}`);
      failed.push(name);
      return;
    }
    const fn = r.value[m.fn] || r.value.init;
    if (typeof fn !== 'function') {
      console.error(`[main] ${m.path} init fonksiyonu yok`);
      failed.push(name);
      return;
    }
    try { fn(ctx); } catch (e) {
      console.error(`[main] ${m.path} init hata verdi: ${loadErrorText(e)}`);
      failed.push(name);
    }
  });
  if (failed.length) toast(t('Bazı bileşenler yüklenemedi: {list}', 'Some components could not be loaded: {list}', { list: failed.join(', ') }), 'error', 15000, { action: reloadAction() });
}

// Taraflar sekmesi ve "Taraf ekle" penceresi (baslangic karti; komite kod ekranindaki "Önce tarafları ekle")
async function openFirstParty() {
  leftAutoCollapsed = false;
  document.body.classList.remove('left-collapsed');
  selectTab('profiles');
  const m = await import('./panels/party-dialog.js');
  m.openPartyDialog();
}

// "Ben kimim" karti delegenin ilk girisinde kendiliginden bir kez acilir (ogle turu): komite + profil basina, harita ve
// paneller cizildikten sonra. Kriz Masasinda acilmaz; o an baska bir pencere aciksa ustune binmez (bir dahaki giriste).
const AUTO_WHOAMI_DELAY = 700;
function scheduleAutoWhoAmI() {
  if (!shouldAutoOpenWhoAmI(store.raw)) return;
  setTimeout(() => {
    if (store.isAdmin() || !shouldAutoOpenWhoAmI(store.raw)) return;
    if (document.querySelector('.modal-backdrop')) return;
    openWhoAmI();
  }, AUTO_WHOAMI_DELAY);
}

function wireStore() {
  store.on('change', (d) => {
    const me = store.raw.me;
    const session = store.raw.session;
    if (!me || !session) return;
    if (session.id !== initialSessionId || me.role !== initialRole) {
      // rol ya da oturum degisti: kabuk ona gore yeniden kurulmali
      toast(t('Yetkileriniz değişti, harita yeniden yükleniyor…', 'Your permissions changed, reloading the map…'), 'info');
      setTimeout(() => { markLeaving(); location.reload(); }, 900);
      return;
    }
    trackSave(d);
    if (!d || d.full || d.session) syncLockFromSession();
    const sig =`${pick(session, 'name')}|${session.code || ''}`;
    const sessionChanged = sig !== lastSessionSig;
    lastSessionSig = sig;
    if (!d || d.full || sessionChanged || d.profiles || d.groups) updateTopbar();
    // cevrimici listesi meta yamayla gelir: yalniz ust cubuk yongasi tazelenir
    else if (d.online) renderLiveChips();
    if (sessionChanged) rememberCurrent();
    if (!d || d.full || d.layers || d.items || d.profiles || d.war || d.govs || d.session) updateStartCard();
  });
  store.on('viewAs', () => { buildTabs(); updateViewAs(); updateTopbar(); updateStartCard(); });
  // goruntulenen taraf silindi: kipten cikildi, Kriz Masasi gizli birlikleri delegenin gordugunu sanmasin (O5)
  store.on('viewAsLost', (info) => {
    const name = info ? t(info.name || info.nameEn || '?', info.nameEn || info.name || '?') : '?';
    toast(t('"{name}" girişi silindi; taraf gözüyle bakma kipinden çıkıldı. Şu an kendi görünümünüzdesiniz (Kriz Masası).',
      'The sign-in "{name}" was deleted; you left the view-as mode. You are now in your own view (Crisis Staff).', { name }), 'info', 7000);
  });
  store.on('connection', renderConnection);
  store.on('pendingWrites', () => renderSaveStatus());
  store.on('buildChanged', renderUpdateBanner);
  store.on('presenting', renderPresenting);
  if (store.buildChanged) renderUpdateBanner();
  syncLockFromSession();
  renderLockBanner();
  store.on('kicked', (info) => {
    // Kendi "Cikis yap"imiz: sunucu ayni jetonun soketine de 'kicked' gonderir; bu sekmede bildirim gostermeyiz (son dogrulama D-2)
    if (loggingOut) return;
    const unsent = store.pendingWrites.unsent + store.pendingWrites.waiting;
    store.emit('pendingWrites:discard');
    toast(kickedText(info, unsent), 'error', unsent ? 8000 : 6000);
    sessionClosing = true;
    keepClosedReason(info);
    const auth = loadAuth();
    if (auth && auth.token) forgetToken(auth.token);
    clearAuth();
    disconnectSocket();
    setTimeout(() => { location.href = location.pathname; }, 2200);
  });
  store.on('authFailed', (info) => {
    const unsent = store.pendingWrites.unsent + store.pendingWrites.waiting;
    store.emit('pendingWrites:discard');
    toast(authClosedText(info, unsent), 'error', unsent ? 8000 : 5000);
    sessionClosing = true;
    const auth = loadAuth();
    if (auth && auth.token) forgetToken(auth.token);
    clearAuth();
    disconnectSocket();
    setTimeout(() => { location.href = location.pathname; }, 1800);
  });
  store.on('selection', (sel) => {
    if (sel && isNarrow()) autoCollapseNarrow();
  });
  // SPEC-v15 2: "Haritada göster", "Benim bölgem" gibi haritaya goturen dugmeler bu olayi yayar; telefonda sol panel
  // kapanir ve harita gorunur
  store.on('map:reveal', () => { if (isNarrow()) autoCollapseNarrow(); });
  if (ctx.map) {
    ctx.map.on('click', () => { if (isNarrow()) autoCollapseNarrow(); });
  }
}

// ---------------------------------------------------------------- dar ekran sol paneli (gece 9 Kas D3)
// Telefonda panel kendiliginden kapanir. Ekran 720 pikselin ustune genisleyince (telefon yan cevrilip tablete,
// pencere buyutulunce) kendiliginden kapatilmis panel geri acilir; daralinca yine kapanir. Elle ac/kapa kullanicinin.
let leftNarrowAuto = false;
let narrowWatched = false;

function autoCollapseNarrow() {
  if (!document.body.classList.contains('left-collapsed')) { document.body.classList.add('left-collapsed'); leftNarrowAuto = true; }
}

function watchNarrow() {
  if (narrowWatched || !window.matchMedia) return;
  narrowWatched = true;
  const mq = window.matchMedia('(max-width: 720px)');
  const onChange = (e) => {
    if (e.matches) autoCollapseNarrow();
    else if (leftNarrowAuto) { leftNarrowAuto = false; document.body.classList.remove('left-collapsed'); }
  };
  if (mq.addEventListener) mq.addEventListener('change', onChange);
  else if (mq.addListener) mq.addListener(onChange);
}

// SPEC-v13 A-1: sol panelin acik/kapali hali ac/kapa dugmesinde (aria-expanded) ve odakta. Sinifi bircok yer degistiriyor
// (bu dosya, katman, gecmis, renk ve savas panelleri, catisma animasyonu): hepsi body sinifini izleyen tek yardimcidan
// gecer. Gizleme CSS'te (base.css: gecis bitince visibility hidden).
let leftWatched = false;
// Yan cevrilmis telefonda iki panel birden acilinca haritaya yer kalmiyor, arac cubugu kesiliyordu (v49 D-6): sol panel acilinca ozellikler kapanir
// (tersini setupInspectorWatch yapar)
function onePanelOnShort() {
  const right = $('#right-panel');
  if (right && !right.hidden && !isNarrow() && window.matchMedia('(hover: none) and (pointer: coarse) and (max-height: 500px)').matches) store.select(null);
}
function syncLeftPanel() {
  ui.syncPanelToggle($('#left-toggle'), $('#left-panel'), !document.body.classList.contains('left-collapsed'));
}
function watchLeftPanel() {
  syncLeftPanel();
  if (leftWatched || typeof MutationObserver !== 'function') return;
  leftWatched = true;
  let was = document.body.classList.contains('left-collapsed');
  new MutationObserver(() => { const now = document.body.classList.contains('left-collapsed'); if (now === was) return; was = now; syncLeftPanel(); if (!now) onePanelOnShort(); }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
}

// ---------------------------------------------------------------- guncelleme bandi (gece 9 Kas O1)
// Sunucu yeniden baslayip farkli bir yapi kimligi (state.buildId) gonderince: "Zorby Map guncellendi" bandi ve Yenile.
// Yenilemeden once bekleyen yazimlar gonderilir (runBeforeReload). Alan gelmezse (eski sunucu) bant hic cikmaz.
function renderUpdateBanner() {
  const app = $('#screen-app');
  if (!app || !store.buildChanged) return;
  let banner = document.getElementById('update-banner');
  if (!banner) {
    banner = el('div', { id: 'update-banner', role: 'status' });
    const lock = document.getElementById('lock-banner');
    const after = lock && lock.parentNode === app ? lock : $('#viewas-banner');
    if (after && after.parentNode === app) after.after(banner);
    else app.prepend(banner);
  }
  clear(banner);
  banner.append(
    svgIcon('sync'),
    el('span.update-banner-text', {}, t('Zorby Map güncellendi, sayfayı yenileyin.', 'Zorby Map was updated, reload the page.')),
    el('button.btn.sm.primary', {
      type: 'button',
      onclick: async () => {
        try { await ui.runBeforeReload(); } catch { /* yenile yine de */ }
        if (store.pendingWrites.unsent > 0) {
          toast(t('Gönderilmemiş değişiklikler var; bağlantı gelince yenileyin.', 'There are unsent changes; reload when the connection is back.'), 'warn', 6000);
          return;
        }
        markLeaving();
        location.reload();
      },
    }, t('Yenile', 'Reload')),
    el('button.icon-btn', {
      type: 'button', title: t('Bandı gizle', 'Hide the banner'), 'aria-label': t('Bandı gizle', 'Hide the banner'),
      onclick: () => { banner.hidden = true; },
    }, svgIcon('x')));
  banner.hidden = false;
}

// ---------------------------------------------------------------- baglanti yok bandi (gece 9 Kas O4)
// Haritanin ustunde iki dilli bant; body.offline duzenleme araclarini pasiflestirir (draw.js, inspector.js, CSS).
function renderOfflineBanner(connected) {
  const wrap = $('#map-wrap');
  if (!wrap) return;
  let banner = document.getElementById('offline-banner');
  const offline = !connected && appStarted;
  document.body.classList.toggle('offline', offline);
  // oturum kapatildi bildirimiyle "yeniden deneniyor" celismesin (v24 duzeltme K11)
  if (!offline || sessionClosing) { if (banner) banner.hidden = true; return; }
  if (!banner) {
    banner = el('div', { id: 'offline-banner', role: 'status' });
    wrap.append(banner);
    // bant yuksekligi (genislige gore 1-3 satir) haritadaki yuzen ogeleri asagi iter: --offline-h (base.css)
    if (window.ResizeObserver) {
      new ResizeObserver(() => { wrap.style.setProperty('--offline-h', `${banner.hidden ? 0 : banner.offsetHeight}px`); }).observe(banner);
    }
  }
  clear(banner);
  // duzenleyecek hicbir seyi olmayan giris (v49 D-5): arac ve kutu sozu edilmez
  const writes = store.isAdmin() || store.canAuthor() || (store.raw.items || []).some((i) => i.canEdit);
  banner.append(svgIcon('cloudOff'), el('span', {}, !writes
    ? t('Sunucu bağlantısı yok, yeniden deneniyor. Harita son hâliyle duruyor.', 'No connection to the server, retrying. The map shows its last state.')
    : t('Sunucu bağlantısı yok, yeniden deneniyor. Düzenleme araçları bağlantı gelene kadar kapalı; kutulara yazdığınız metin saklanır ve bağlantı gelince gönderilir.',
      'No connection to the server, retrying. Editing tools are off until the connection is back; text you type in the boxes is kept and sent when the connection returns.')));
  banner.hidden = false;
  wrap.style.setProperty('--offline-h', `${banner.offsetHeight}px`);
}

// Gonderilemeyen yazim ya da kopyalanmamis sifre varken sekme kapatilirsa tarayici sorar (ikisi de yalniz bu sekmede duruyor)
function installUnloadGuard() {
  let unsavedPasswords = () => 0;
  if (store.isAdmin()) import('./panels/profiles.js').then((m) => { unsavedPasswords = m.unsavedPasswords; }, () => { /* panel yuklenemedi: kabuk ayrica bildirir */ });
  window.addEventListener('beforeunload', (e) => {
    // v24 duzeltme K4: kopyalanmamis giris sifresi de yalniz bu sekmede; oturum kapatilirken sorulmaz
    if (!sessionClosing && (store.pendingWrites.unsent > 0 || unsavedPasswords() > 0)) { e.preventDefault(); e.returnValue = ''; }
  });
}

// ---------------------------------------------------------------- sunum kipi (gece 9 Kas istemci 7)
// Kriz Masasi ekrani salona yansitirken: paneller, arac cubugu, katilim kodu ve ust bar gizli; gorunum yalniz herkese
// acik (visibility public) olanlar (store.setPresenting, PUBLIC_VIEWER suzmesi). Cikis: Esc ya da sag ustteki dugme.
// Odak (gece duzeltme D-2): cikista sunumu acan ogeye (hesap menusu dugmesi) doner; o oge yeniden cizildiyse
// (ust bar yenilenir) yerine gelen hesap menusu dugmesine. Odak sunum dugmesinde degilse (kullanici baska yere
// tiklamis) yerinden oynatilmaz.
let presentOpener = null;

// v49 H-1: sunum acikken yenilenen sekme yine sunumda acilir. Hicbir sey cizilmeden once: gorunum ilk kareden herkese acik olandir
function resumePresenting() {
  if (!store.isAdmin() || !keptPresenting(store.raw.session.id)) return;
  store.presenting = true;
  store.version++;
  renderPresenting(true);
}

function renderPresenting(on) {
  if (!on) keepPresenting('');
  document.body.classList.toggle('presenting', !!on);
  let exit = document.getElementById('present-exit');
  if (!on) {
    const opener = presentOpener;
    const userBtn = () => document.querySelector('#user-menu .user-btn');
    const target = presentExitFocus({ active: document.activeElement, body: document.body, exitBox: exit, opener, fallback: userBtn() });
    if (exit) exit.remove();
    presentOpener = null;
    // ayni adimda 'viewAs' olayi ust bari yeniden cizer (hesap dugmesi yenisiyle degisir): hedef bir sonraki turda
    // yeniden cozulur; bu arada kullanici odagi baska yere tasidiysa dokunulmaz
    if (target) {
      setTimeout(() => {
        const now = presentExitFocus({ active: document.activeElement, body: document.body, opener, fallback: userBtn() });
        try { if (now) now.focus({ preventScroll: true }); } catch { /* odak verilemedi */ }
      }, 0);
    }
    if (ctx.map) setTimeout(() => ctx.map.invalidateSize({ pan: false }), 0);
    return;
  }
  const wrap = $('#map-wrap');
  if (wrap && !exit) {
    const active = document.activeElement;
    presentOpener = active && active !== document.body ? active : null;
    exit = el('div', { id: 'present-exit' },
      el('span.present-note', {}, t('Sunum kipi: yalnız herkese açık olanlar görünüyor', 'Presentation mode: only public content is shown')),
      el('button.btn.present-exit-btn', { type: 'button', onclick: () => store.setPresenting(false) },
        svgIcon('x'), el('span', {}, t('Sunumdan çık (Esc)', 'Exit presentation (Esc)'))));
    wrap.append(exit);
    const b = exit.querySelector('button');
    if (b) setTimeout(() => b.focus({ preventScroll: true }), 0);
  }
  if (ctx.map) setTimeout(() => ctx.map.invalidateSize({ pan: false }), 0);
}

function installPresentKeys() {
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.defaultPrevented || !store.isPresenting()) return;
    if (document.querySelector('.modal-backdrop')) return;
    e.preventDefault();
    store.setPresenting(false);
  });
}

// SPEC-v17 K-10: tur onizlemesi acikken yazdirma kapali (kagit "bugunku durum" sanilmasin). Ctrl+P (ve tarayicinin
// kendi yazdirma kisayolu) printmap.js'ten ONCE yakalanir: boot icinde, moduller yuklenmeden kurulur.
export const PREVIEW_PRINT_REASON = () => t('Kayıt önizlemesi açıkken yazdırılamaz; önce oynatıcıdan çıkın.', 'Cannot print while previewing a save point; leave the player first.');
function installPreviewPrintGuard() {
  window.addEventListener('keydown', (e) => {
    if (!store.isPreviewing() || !(e.ctrlKey || e.metaKey) || e.altKey || String(e.key).toLowerCase() !== 'p') return;
    e.preventDefault();
    e.stopImmediatePropagation();
    ui.toast(PREVIEW_PRINT_REASON(), 'info');
  }, true);
}

export async function startPresenting() {
  // SPEC-v14 9: katilim adresinin QR kodu sunum basligindaki QR dugmesiyle gosterilir
  const ok = await ui.confirmBox(t('Sunum kipi açılsın mı? Paneller, araç çubuğu ve katılım kodu gizlenir; katılım adresinin QR kodunu başlıktaki QR düğmesiyle gösterebilirsiniz. Harita yalnız herkese açık öğeleri ve ülke değişikliklerini gösterir. Çıkmak için Esc tuşuna ya da sağ üstteki düğmeye basın.',
    'Turn on presentation mode? The panels, toolbar and join code are hidden; you can show the QR code of the join address with the QR button in the header. The map shows only public items and country changes. To exit, press Esc or the button at the top right.'),
  { okLabel: t('Sunumu başlat', 'Start presenting') });
  if (!ok) return;
  keepPresenting(store.raw.session.id);
  store.setPresenting(true);
}

// ---------------------------------------------------------------- "ben kimim, ne goruyorum" (gece 9 Kas istemci 7)
export async function openWhoAmI() {
  const w = whoAmI(store.raw);
  if (!w) return;
  // menuden acilmasi da sayilir: kart bir daha kendiliginden acilmaz (ogle turu)
  markWhoAmISeen(store.raw);
  const rows = [
    [t('Taraf', 'Party'), `${w.name} · @${w.username}`],
    [t('Rol', 'Role'), roleLabel(w.role)],
    w.groups.length ? [t('Kabineler (grup)', 'Cabinets (groups)'), w.groups.join(', ')] : null,
    [t('Düzenleme izni', 'Editing'), w.canEdit
      ? t('Var: haritaya öğe ekleyip kendi öğelerinizi değiştirebilirsiniz.', 'Yes: you can add items to the map and change your own items.')
      : t('Yok: haritayı yalnız görürsünüz.', 'No: you can only view the map.')],
  ].filter(Boolean);
  // SPEC-v44 2.5 (D-16): sifirlar yazilmaz
  if (w.canEdit && w.mine) {
    // SPEC-v37 4.2, v37 inceleme: sayi yalniz bu girisle eklenenleri sayar (shell.js whoAmI: mine bayragi ya da createdBy = bu
    // profil); tarafin oteki girislerinin ekledikleri delegeye createdBy'siz gelir, sayilamaz. Ad bunu soyler
    rows.push([t('Bu girişle eklenen öğeler', 'Items added with this sign-in'), t('{n} öğe; tarafın ekleyebileceği öğe sayısında sınır yok.', '{n} items; there is no limit on how many items a party can add.',
      { n: w.mine })]);
  }
  const govs = Object.keys(store.raw.govs || {}).length;
  // SPEC-v46 Y6: kasayi neden goremedigini bilsin. Ulkesiz isaretlenen taraf ayrica yazilmaz: delege masanin isaretini okuyamaz
  const own = myCountries();
  let offName = null;
  if (w.role === 'delegate' && (own.length || govs)) {
    const { ownerName } = await import('./gov-names.js');
    // Yavas baglantida pencere ulke adlarindan once acilir: kod (TUR) yerine bekleme yazisi, adlar inince ad (v49 D-3)
    const names = el('span');
    const named = () => { const list = own.map(ownerName); const ready = !list.some((n, i) => n === own[i]); names.textContent = ready ? list.join(', ') : t('yükleniyor…', 'loading…'); return ready; };
    if (own.length && !named()) offName = store.on('countriesLoaded', named);
    rows.splice(1, 0, [t('Ülke', 'Country'), own.length ? names
      : t('Bir ülkeye bağlı değilsiniz. Her ay geleni, gideni ve "Neden?" sayfalarını yalnız o ülkeyi oynayan taraf görür.', 'You are not linked to a country. Only the party that plays a country sees its monthly income and spending and the "Why?" pages.')]);
  }
  const seen = [
    w.itemCount && t('{n} öğe', w.itemCount === 1 ? '{n} item' : '{n} items', { n: w.itemCount }),
    w.countryCount && t('{n} ülke değişikliği', w.countryCount === 1 ? '{n} country change' : '{n} country changes', { n: w.countryCount }),
    w.provinceCount && t('{n} il değişikliği', w.provinceCount === 1 ? '{n} province change' : '{n} province changes', { n: w.provinceCount }),
    govs && t('{n} ülkenin durumu', govs === 1 ? 'the status of {n} country' : 'the status of {n} countries', { n: govs }),
  ].filter(Boolean);
  if (seen.length) rows.push([t('Gördükleriniz', 'What you see'), seen.join(', ')]);
  // v19 okundu bilgisi: yalniz delegeye tek satir (public/js/bulletin-reads.js)
  const readsLine = whoAmIReadsLine(w.role);
  if (readsLine) rows.push([t('Bültenler', 'Bulletins'), readsLine]);
  if (w.role !== 'admin') rows.push([t('Ses', 'Sound'), (await import('./notify.js')).soundLine()]);
  const body = el('div.stack.whoami', {},
    el('dl.whoami-list', {}, ...rows.flatMap(([k, v]) => [el('dt', {}, k), el('dd', {}, v)])),
    el('p.muted.small', {}, t('Haritada yalnız Kriz Masasının size açtığı öğeleri görürsünüz. Bir birliği ya da bölgeyi göremiyorsanız size açılmamıştır; Kriz Masasına sorabilirsiniz.',
      'You only see what the Crisis Staff has shared with you. If you cannot see a unit or an area, it has not been shared with you; you can ask the Crisis Staff.')));
  const mine = own[0] || '';
  const go = await ui.modal({
    title: t('Ben kimim, ne görüyorum?', 'Who am I, what can I see?'), body, extraClass: 'whoami-modal', autoFocusInput: false,
    actions: [
      { label: t('Kapat', 'Close'), value: null },
      govs && { label: t('Dünya', 'World'), value: 'world' },
      mine && { label: t('Ülkem', 'My country'), kind: 'primary', value: 'mine' },
    ].filter(Boolean),
  });
  if (offName) offName();
  if (go === 'mine') await openMyCountry(mine);
  if (go === 'world') { store.emit('openLeftTab', 'updates'); (await import('./world-panel.js')).openWorld(); }
}

// ---------------------------------------------------------------- ust bar

function buildTopbar() {
  const brand = $('#brand');
  clear(brand);
  brand.append(
    el('button#left-toggle.icon-btn.tb-icon', {
      type: 'button', title: t('Sol paneli aç/kapat', 'Show/hide the left panel'), 'aria-label': t('Sol paneli aç/kapat', 'Show/hide the left panel'),
      'aria-controls': 'left-panel', 'aria-expanded': document.body.classList.contains('left-collapsed') ? 'false' : 'true',
      onclick: () => { leftAutoCollapsed = false; document.body.classList.toggle('left-collapsed'); },
    }, svgIcon('menu')),
    logo(),
    el('span.brand-name', {}, 'ZORBY MAP'));
  const right = $('#topbar-right');
  clear(right);
  // sira: Davet et, Delege gozuyle bak, tema, TR|EN, hesap (docs/SPEC-v3.md 3.3)
  right.append(
    el('div#invite-container'),
    el('div#viewas-container'),
    el('div#theme-container', {}, themeButton()),
    el('div#lang-container', {}, langSwitch('tb-lang')),
    el('div#user-menu'));
}

// ---------------------------------------------------------------- sag panel izleme
// 1100 px altinda inspector acilinca sol panel kendiliginden kapanir, inspector kapaninca geri acilir
// (docs/denetim/C.md O4). Kullanici paneli elle acip kapatirsa onun karari gecerlidir.
// Ayrica body.inspector-open sinifi: haritanin sag kenarindaki dugmeler yuzen panelin altinda kalmasin.
const INSPECTOR_NARROW = 1100;

function setupInspectorWatch() {
  const panel = $('#right-panel');
  if (!panel || !window.MutationObserver) return;
  const sync = () => {
    const open = !panel.hidden;
    const body = document.body.classList;
    body.toggle('inspector-open', open);
    if (open && window.innerWidth <= INSPECTOR_NARROW && !isNarrow()) {
      if (!body.contains('left-collapsed')) { body.add('left-collapsed'); leftAutoCollapsed = true; }
    } else if (!open && leftAutoCollapsed) {
      leftAutoCollapsed = false;
      if (!isNarrow()) body.remove('left-collapsed');
    }
  };
  new MutationObserver(sync).observe(panel, { attributes: true, attributeFilter: ['hidden'] });
  sync();
}

// ---------------------------------------------------------------- sol panel sekmeleri
// Harita (katmanlar + ulkeler + renkler), Gelismeler (herkes, SPEC-v9 2.2), Taraflar, Savas, Gecmis (son ucu yalniz
// admin). Delege/gozlemcide iki sekme: Harita ve Gelismeler.
// "Taraf gozuyle bak" kipinde yalniz o tarafin gorecegi sekmeler kalir (SPEC-v11 karar 8, YT-1): yonetici sekmelerinin
// ucu de (Taraflar, Savas, Gecmis) gizlenir; kural shell.js leftTabAllowed / resolveLeftTabs icinde.

// tone (v24, docs/tasarim-v24/yonler.md): bolum tonu; sections.css [data-tone]. Yalniz "neredeyim" der, anlam tasimaz.
const TABS = [
  { key: 'layers', label: ['Harita', 'Map'], tone: 'harita', icon: 'map', pane: '#panel-layers', admin: false },
  { key: 'updates', label: ['Gelişmeler', 'Updates'], tone: 'gelisme', icon: 'bell', pane: '#panel-updates', admin: false },
  { key: 'profiles', label: ['Taraflar', 'Parties'], tone: 'taraf', icon: 'users', pane: '#panel-profiles', admin: true },
  { key: 'war', label: ['Savaş', 'War'], tone: 'savas', icon: 'shield', pane: '#panel-war', admin: true },
  { key: 'log', label: ['Geçmiş', 'History'], tone: 'gecmis', icon: 'history', pane: '#panel-log', admin: true },
];

// Harita sekmesinin icinde: komutanlik agaci kabi + katman listesi kabi. v38: renk etiketi bolumu (eski palette.js) tamamen
// kalkti; renk yalniz tarafin kimligidir.
function ensureMapPane() {
  const pane = $('#panel-layers');
  if (!pane || $('#layers-host')) return;
  clear(pane);
  // SPEC-v25 5.8: komutanlik agaci katman listesinin ustunde (panels/command-tree.js doldurur ve acar)
  pane.append(el('div#command-tree-host', { hidden: true }), el('div#layers-host'));
}

function buildTabs() {
  ensureMapPane();
  const nav = $('#left-tabs');
  clear(nav);
  nav.setAttribute('aria-label', t('Sol panel sekmeleri', 'Left panel tabs'));
  const admin = store.isAdmin();
  const viewing = tabViewerOf(store).viewing; // SPEC-v17 K-2: isOtherEye; tur onizlemesinde yonetici sekmeleri acik
  // kipe girerken acik yonetici sekmesi saklanir, Harita'ya donulur; kipten cikinca eski sekme geri gelir
  const { visible, active, remembered } = resolveLeftTabs(TABS, { admin, viewing, stored: lsGet(LS_LEFT_TAB, 'layers'), remembered: tabBeforeViewAs });
  tabBeforeViewAs = remembered;
  for (const tab of visible) {
    const text = t(tab.label[0], tab.label[1]);
    const paneId = tab.pane.slice(1);
    nav.append(el('button.tab', {
      type: 'button', role: 'tab', id: `left-tab-${tab.key}`, dataset: { tab: tab.key, tone: tab.tone }, title: text,
      'aria-controls': paneId, tabindex: '-1',
      onclick: () => selectTab(tab.key),
    }, svgIcon(tab.icon), el('span.tab-text', {}, text),
    // Gelismeler: okunmamis sayisi (panels/updates.js doldurur; 0 iken gizli)
    tab.key === 'updates' ? el('span#left-tab-updates-badge.tab-badge', { hidden: true }) : null));
    const pane = $(tab.pane);
    if (pane) pane.setAttribute('aria-labelledby', `left-tab-${tab.key}`);
  }
  ui.wireTablist(nav, (b) => selectTab(b.dataset.tab));
  for (const tab of TABS) if (!visible.includes(tab) && $(tab.pane)) $(tab.pane).hidden = true;
  nav.hidden = visible.length < 2;
  // sekme duzeni rolden (base.css sol sekme cubugu): Kriz Masasi simge ustte, delege yatay simge + metin; taraf
  // gozuyle bakarken iki sekme delegedeki gibi durur
  nav.classList.toggle('tabs-inline', !admin || viewing);
  store.emit('leftTabsBuilt');
  selectTab(active, { silent: true });
}

const tabViewer = () => tabViewerOf(store);

export function selectTab(key, { silent = false } = {}) {
  for (const tab of TABS) {
    const pane = $(tab.pane);
    const btn = $(`#left-tabs [data-tab="${tab.key}"]`);
    const on = tab.key === key;
    if (pane) pane.hidden = !on || !leftTabAllowed(tab, tabViewer());
    if (on) { const panel = $('#left-panel'); if (panel) panel.dataset.tone = tab.tone; } // v24: zemin, bant ve kart cizgileri
    if (btn) { btn.classList.toggle('active', on); btn.setAttribute('aria-selected', on ? 'true' : 'false'); btn.tabIndex = on ? 0 : -1; }
  }
  lsSet(LS_LEFT_TAB, key);
  if (!silent) store.emit('leftTab', key);
  else setTimeout(() => store.emit('leftTab', key), 0);
}

// Baska moduller sekme degistirebilsin.
store.on('openLeftTab', (key) => {
  const def = TABS.find((tab) => tab.key === key);
  if (!def) return;
  // yonetici sekmeleri delegede ve taraf gozuyle bakarken acilmaz (SPEC-v11 karar 8)
  if (!leftTabAllowed(def, tabViewer())) return;
  leftAutoCollapsed = false;
  document.body.classList.remove('left-collapsed');
  selectTab(key);
});

// ---------------------------------------------------------------- baslangic karti (docs/SPEC-v3.md 2)
// Bos komitenin ilk acilisinda haritanin ustunde, kapatilabilir. Isler ve isaretleri panels/start-card.js'ten (SPEC-v46 AR-13).

let startCard = null;
let START = null; // panels/start-card.js: yalniz Kriz Masasinda iner
let startCompact = false; // bir cizim araci etkinken kart kucuk rozete iner (Y5, T9)
let startCompactAuto = false;

function startKey() {
  return LS_START + (store.raw.session ? store.raw.session.id : '');
}

async function renderStartCard() {
  const s = store.raw.session;
  if (!s || !store.isAdmin()) return;
  if (lsGet(startKey(), null)) return;
  // yalniz bos baslayan oturumda: icerik zaten varsa kart cikmaz
  if (store.raw.layers.length || store.raw.items.length) { lsSet(startKey(), 'skip'); return; }
  const wrap = $('#map-wrap');
  if (!wrap) return;
  START = await import('./panels/start-card.js');
  startCard = el('section#start-card.start-card', { role: 'region', 'aria-label': t('Başlangıç', 'Getting started') });
  wrap.append(startCard);
  START.renderStartCard(); // sol paneldeki kart bu kart varken beklemede
  store.on('tool', ({ tool }) => {
    if (!startCard) return;
    const drawing = !!tool && tool !== 'select';
    if (drawing && !startCompact) { startCompact = true; startCompactAuto = true; }
    else if (!drawing && startCompactAuto) { startCompact = false; startCompactAuto = false; }
    updateStartCard();
  });
  updateStartCard();
}

function closeStartCard() {
  lsSet(startKey(), 'closed');
  if (startCard) { startCard.remove(); startCard = null; }
}

let startSig = '';

function updateStartCard() {
  if (!startCard) return;
  startCard.hidden = store.isViewingAs();
  const steps = START.startTasks(START.startTaskState(store.raw));
  const doneCount = steps.filter((x) => x.done).length;
  // body sinifi her degistiginde yeniden cizme: yalniz gorunen icerik degistiyse
  const open = START.openTask(steps);
  const sig = `${startCompact}|${steps.map((x) => x.done).join(',')}|${open}|${getLang()}`;
  if (sig === startSig && startCard.childNodes.length) return;
  startSig = sig;
  clear(startCard);
  startCard.classList.toggle('compact', startCompact);
  if (startCompact) {
    startCard.append(el('button.start-pill', {
      type: 'button', title: t('Başlangıç adımlarını göster', 'Show the getting-started steps'),
      onclick: () => { startCompact = false; startCompactAuto = false; updateStartCard(); },
    }, el('span.start-kicker', {}, t('BAŞLANGIÇ', 'GETTING STARTED')), el('span.start-pill-n', {}, `${doneCount}/${steps.length}`), svgIcon('caretDown')));
    return;
  }
  const list = el('ol.start-steps');
  steps.forEach((step, i) => {
    const isNext = step.key === open;
    list.append(el(`li.start-step${step.done ? '.done' : ''}${isNext ? '.next' : ''}`, { dataset: { task: step.key } },
      el('span.step-num', { 'aria-hidden': 'true' }, step.done ? svgIcon('check') : String(i + 1)),
      el('div.step-body', {},
        START.taskTitle(step, isNext, 'step-title', () => { updateStartCard(); START.focusAct(startCard, step.key); }),
        isNext ? el('p.step-text', {}, step.text) : null,
        isNext ? el('button.btn.sm.primary', { type: 'button', onclick: step.run }, step.action) : null)));
  });
  const all = doneCount === steps.length;
  startCard.append(
    el('div.start-head', {},
      el('div', {},
        el('div.start-kicker', {}, t('BAŞLANGIÇ · {n}/{m}', 'GETTING STARTED · {n}/{m}', { n: doneCount, m: steps.length })),
        el('h3', {}, all ? t('Kriz oynanmaya hazır', 'The crisis is ready to play') : t('Krizi hazırlayın', 'Prepare the crisis'))),
      el('div.row', {},
        el('button.icon-btn', {
          type: 'button', title: t('Küçült', 'Minimise'), 'aria-label': t('Küçült', 'Minimise'),
          onclick: () => { startCompact = true; startCompactAuto = false; updateStartCard(); },
        }, svgIcon('caretUp')),
        el('button.icon-btn', { type: 'button', title: t('Kapat', 'Close'), 'aria-label': t('Kapat', 'Close'), onclick: closeStartCard }, svgIcon('x')))),
    list);
  if (all) startCard.append(el('div.start-foot', {}, el('button.btn.sm', { type: 'button', onclick: closeStartCard }, t('Tamam, kapat', 'Done, close'))));
}

// ---------------------------------------------------------------- durum cubugu

function buildStatusbar() {
  renderConnection(store.connected);
}

function renderConnection(connected) {
  const s = $('#status-connection');
  if (s) {
    clear(s);
    s.className = connected ? 'ok' : 'bad';
    s.append(el('span.conn-dot'), el('span', {}, connected ? t('Bağlı', 'Connected') : t('Bağlantı yok, yeniden deneniyor', 'No connection, retrying')));
  }
  if (connected && appStarted) scheduleSize();
  renderOfflineBanner(connected);
  renderSaveStatus();
}

// ================================================================ acilis

function watchModals() {
  const root = $('#modal-root');
  if (!root) return;
  const sync = () => document.body.classList.toggle('modal-open', root.children.length > 0);
  new MutationObserver(sync).observe(root, { childList: true });
  sync();
}

export function boot() {
  // SPEC-v33 3.1: kabuk bayraklari (CSS'te harita atalarina :has yerine sinif) ilk cizimden once
  installShellFlags();
  installPreviewPrintGuard();
  watchModals();
  installToastPlace(); // SPEC-v48 A1: pencere acikken bildirim basligi ve dugmeleri ortmez
  watchSystemTheme();
  const auth = loadAuth();
  // girisli tarayicida davet adresi (SPEC-v11 karar 9): kod, giristen sonra adres cubugundan silinmeden once okunur
  inviteNoticeCode = signedInInviteCode(location.search, auth);
  renderLanding();
  if (auth && auth.token) startConnection(auth.token, { inviteCode: inviteNoticeCode });
}
