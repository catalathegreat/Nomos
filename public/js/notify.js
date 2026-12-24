// Zorby Map: kurgusal Model BM kriz haritasi. Yeni bulten icin ses, titresim ve sistem bildirimi (v19 bildirim kolu,
// 22 Kasim karari "hem bilgisayarda hem telefonda bildirim sesi olsun"); zararsiz arayuz kodu.
// Saf kurallar notify-core.js'te. Bu modul tarayiciya baglar:
//   - Gelismeler paneli yeni bulten bildirimini verdiginde 'bulletin:fresh' yayar (panels/updates.js); burada dinlenir.
//   - Ses: Web Audio ile uretilen kisa iki notali ton (ses dosyasi yok). Tarayicilar ilk kullanici etkilesiminden once
//     ses calmaz: AudioContext giris tiklamasindan sonra (navigator.userActivation) ya da ilk dokunusta acilir.
//   - Titresim: navigator.vibrate (Android); sayfa gorunurken. Sistem bildirimine de desen yazilir.
//   - Sistem bildirimi: yalniz izin verilmisse ve sekme arka plandaysa ya da pencere odakta degilse. Once service worker
//     kaydi (public/sw.js; Android Chrome `new Notification` acmaz), o yoksa sayfadan `new Notification`.
//     Guvensiz baglantida (http, localhost disi) Notification ve service worker calismaz; iOS Safari'de bildirim yalniz
//     ana ekrana eklenmis uygulamada vardir. Pencere ikisini de sade soyler; ses her durumda calar.
//   - Bildirime tiklaninca uygulama sekmesi one gelir, Gelismeler acilir, bulten gosterilir ('bulletin:open').
// Tercihler yalniz bu tarayicida (localStorage, try/catch). Sunucuya hicbir sey gitmez; delege yalniz kendisine
// gorunen bulteni zaten alir (sunucu suzer), bildirim metninde bulten icerigi yoktur.
import { store } from './store.js';
import { el, modal } from './ui.js';
import { registerAccountMenuRows } from './account-menu.js';
import { t, pick, getLang } from '/shared/i18n.js';
import {
  readPrefs, writePrefs, systemNoticeState, alertWanted, wantSystemNotice, toneAllowed, noticeText, noticeTag,
  alertKey, createAlertClaimer, isIos, isLocalHost, TONE, VIBRATE_PATTERN, CLAIM_CHANNEL,
} from './notify-core.js';

export const WORKER_URL = '/sw.js';

const storage = () => {
  try { return globalThis.localStorage || null; } catch { return null; }
};
const nav = () => (typeof navigator !== 'undefined' ? navigator : null);
const docOk = () => typeof document !== 'undefined' && !!document;

let inited = false;
let activated = false; // bu sayfada kullanici etkilesimi goruldu (ses ve titresim izni)
let audioCtx = null;
let lastAttentionAt = 0;
let workerReady = false;
let claimer = null; // sekmeler arasi tek uyari (1. gecis A-1; notify-core.js createAlertClaimer)

// Web Locks guvenli baglantida (https, localhost) vardir; yoksa BroadcastChannel secimi, o da yoksa yalniz depo
function alertClaimer() {
  if (claimer) return claimer;
  let locks = null;
  try { const n = nav(); locks = n && n.locks && typeof n.locks.request === 'function' ? n.locks : null; } catch { locks = null; }
  let channel = null;
  if (!locks) {
    try { channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(CLAIM_CHANNEL) : null; } catch { channel = null; }
    try { if (channel && typeof channel.unref === 'function') channel.unref(); } catch { /* yalniz Node'da var */ }
  }
  claimer = createAlertClaimer({ storage, locks, channel });
  return claimer;
}

// ---------------------------------------------------------------- ortam

function workerContainer() {
  const n = nav();
  try { return n && n.serviceWorker && typeof n.serviceWorker.register === 'function' ? n.serviceWorker : null; } catch { return null; }
}

function secureContext() {
  if (typeof globalThis.isSecureContext === 'boolean') return globalThis.isSecureContext;
  const loc = globalThis.location || {};
  return loc.protocol === 'https:' || isLocalHost(loc.hostname);
}

function standalone() {
  const n = nav();
  if (n && n.standalone === true) return true;
  try { return !!(globalThis.matchMedia && globalThis.matchMedia('(display-mode: standalone)').matches); } catch { return false; }
}

const NotificationApi = () => (typeof globalThis.Notification === 'function' ? globalThis.Notification : null);

export function currentState() {
  const N = NotificationApi();
  let permission = 'default';
  try { permission = N ? N.permission : 'default'; } catch { permission = 'default'; }
  return systemNoticeState({ secure: secureContext(), hasNotification: !!N, permission, ios: isIos(nav()), standalone: standalone() });
}

const pageHidden = () => docOk() && (document.visibilityState === 'hidden' || document.hidden === true);
const pageFocused = () => {
  try { return docOk() && typeof document.hasFocus === 'function' ? document.hasFocus() : true; } catch { return true; }
};

// ---------------------------------------------------------------- ses

function audio() {
  if (audioCtx) return audioCtx;
  const Ctor = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (typeof Ctor !== 'function') return null;
  try { audioCtx = new Ctor(); } catch { audioCtx = null; }
  return audioCtx;
}

// Ilk dokunus, tus ya da giris tiklamasi: ses baglami acilir (iOS her kesintiden sonra yeniden askiya alir; dinleyici
// kalici, bedeli tek bir durum okumasi)
function unlock() {
  activated = true;
  if (!readPrefs(storage()).sound && !audioCtx) return;
  const ctx = audio();
  if (ctx && ctx.state === 'suspended') {
    try { const p = ctx.resume(); if (p && typeof p.catch === 'function') p.catch(() => {}); } catch { /* izin yok */ }
  }
}

function scheduleTone(ctx) {
  const t0 = (Number(ctx.currentTime) || 0) + 0.02;
  for (const n of TONE) {
    try {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = n.f;
      const g = gain.gain;
      g.setValueAtTime(0.0001, t0 + n.at);
      g.exponentialRampToValueAtTime(n.peak, t0 + n.at + 0.015);
      g.exponentialRampToValueAtTime(0.0001, t0 + n.at + n.dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0 + n.at);
      osc.stop(t0 + n.at + n.dur + 0.03);
    } catch { /* eski Web Audio: sessiz gec */ }
  }
}

// Doner: true = ton zamanlandi (ya da baglam acilinca hemen calacak)
export function playTone() {
  if (!activated) return false;
  const ctx = audio();
  if (!ctx) return false;
  if (ctx.state === 'running') { scheduleTone(ctx); return true; }
  // askida: yeniden acmayi dene; gec acilirsa (bir saniyeden sonra) eski uyari calinmaz
  const asked = Date.now();
  try {
    const p = ctx.resume();
    if (p && typeof p.then === 'function') {
      p.then(() => { if (ctx.state === 'running' && Date.now() - asked < 1000) scheduleTone(ctx); }, () => {});
      return true;
    }
  } catch { /* izin yok */ }
  return false;
}

function vibrate() {
  const n = nav();
  if (!activated || !n || typeof n.vibrate !== 'function' || pageHidden()) return false;
  try { return n.vibrate([...VIBRATE_PATTERN]) !== false; } catch { return false; }
}

// ---------------------------------------------------------------- sistem bildirimi

async function registerWorker() {
  const sw = workerContainer();
  if (!sw || !secureContext()) return false;
  try {
    await sw.register(WORKER_URL, { scope: '/' });
    workerReady = true;
    return true;
  } catch (e) {
    console.warn('[bildirim] service worker kaydedilemedi', e);
    return false;
  }
}

async function activeRegistration() {
  const sw = workerContainer();
  if (!sw || typeof sw.getRegistration !== 'function') return null;
  try { return (await sw.getRegistration('/')) || null; } catch { return null; }
}

function openBulletin(id) {
  try { if (typeof globalThis.focus === 'function') globalThis.focus(); } catch { /* odak izni yok */ }
  if (typeof id === 'string' && id) store.emit('bulletin:open', id);
}

// Doner: 'worker' | 'registration' | 'page' | ''
export async function showSystemNotice({ count = 1, bulletinId = '', withVibrate = true } = {}) {
  const session = store.raw && store.raw.session;
  const sessionId = (session && session.id) || '';
  const { title, body } = noticeText({ count, sessionName: session ? pick(session, 'name') : '' });
  const options = { body, tag: noticeTag(sessionId), renotify: true, lang: getLang(), data: { bulletinId, sessionId } };
  if (withVibrate) options.vibrate = [...VIBRATE_PATTERN];
  const reg = await activeRegistration();
  if (reg) {
    // isci odakta bir uygulama sekmesi var mi diye bakar (ayni profil baska sekmede aciksa bildirim gereksiz)
    if (reg.active && typeof reg.active.postMessage === 'function') {
      try { reg.active.postMessage({ type: 'zorby:notify', title, options }); return 'worker'; } catch { /* asagi */ }
    }
    if (typeof reg.showNotification === 'function') {
      try { await reg.showNotification(title, options); return 'registration'; } catch { /* asagi */ }
    }
  }
  const N = NotificationApi();
  if (!N) return '';
  try {
    const n = new N(title, options);
    n.onclick = (e) => {
      if (e && typeof e.preventDefault === 'function') e.preventDefault();
      try { n.close(); } catch { /* kapandi */ }
      openBulletin(bulletinId);
    };
    return 'page';
  } catch {
    // Android Chrome: sayfadan new Notification yasak (TypeError); isci kaydi yoksa bildirim yok, ses ve titresim var
    return '';
  }
}

function onWorkerMessage(e) {
  const d = e && e.data;
  if (!d || typeof d !== 'object' || d.type !== 'zorby:open-bulletin') return;
  const sid = store.raw && store.raw.session ? store.raw.session.id : '';
  if (d.sessionId && sid && d.sessionId !== sid) return;
  openBulletin(typeof d.bulletinId === 'string' ? d.bulletinId : '');
}

// Kullanici dugmeye bastiginda (izin istemi bir etkilesim ister). Doner: yeni izin durumu
function askPermission() {
  const N = NotificationApi();
  if (!N || typeof N.requestPermission !== 'function') return Promise.resolve('default');
  return new Promise((resolve) => {
    let settled = false;
    const done = (p) => { if (!settled) { settled = true; resolve(typeof p === 'string' ? p : (N.permission || 'default')); } };
    try {
      // eski Safari geri cagirim alir, yenileri soz doner
      const r = N.requestPermission(done);
      if (r && typeof r.then === 'function') r.then(done, () => done(N.permission));
    } catch {
      done(N.permission);
    }
  });
}

// ---------------------------------------------------------------- yeni bulten

function onFresh(payload) {
  const p = payload && typeof payload === 'object' ? payload : {};
  const fresh = Array.isArray(p.bulletins) ? p.bulletins.filter((b) => b && typeof b.id === 'string') : [];
  const me = store.raw && store.raw.me;
  if (!me) return;
  if (store.isPresenting() || store.isOtherEye()) return;
  if (!alertWanted({ admin: store.isAdmin(), meId: me.id, fresh, logBy: p.logBy || null })) return;
  const sid = store.raw.session ? store.raw.session.id : '';
  alertClaimer().claim(alertKey({ sessionId: sid, meId: me.id, ids: fresh.map((b) => b.id) }))
    .then((mine) => { if (mine) ring(fresh); }, () => {});
}

// Bu sekme uyariyi aldi: ses, titresim, gerekiyorsa sistem bildirimi
function ring(fresh) {
  const prefs = readPrefs(storage());
  const now = Date.now();
  if (toneAllowed(lastAttentionAt, now)) {
    let any = false;
    if (prefs.sound) any = playTone() || any;
    if (prefs.vibrate) any = vibrate() || any;
    if (any) lastAttentionAt = now;
  }
  if (wantSystemNotice({ prefs, state: currentState(), hidden: pageHidden(), focused: pageFocused() })) {
    showSystemNotice({ count: fresh.length, bulletinId: fresh[fresh.length - 1].id, withVibrate: prefs.vibrate }).catch(() => {});
  }
}

// ---------------------------------------------------------------- pencere

function stateText(state, prefs) {
  switch (state) {
    case 'granted':
      return prefs.system
        ? t('Sistem bildirimi açık: sekme arka plandayken ya da pencere odakta değilken gösterilir.',
          'System notifications are on: shown when the tab is in the background or the window is not focused.')
        : t('İzin verildi ama sistem bildirimini bu tarayıcıda kapattınız.', 'Permission is granted but you turned system notifications off in this browser.');
    case 'denied':
      return t('Tarayıcı bu site için bildirimleri engelledi. Adres çubuğundaki site ayarlarından izin verip sayfayı yenileyin; ses yine çalar.',
        'The browser blocked notifications for this site. Allow them in the site settings next to the address bar and reload; sound still plays.');
    case 'insecure':
      return t('Bu bağlantı güvenli değil (http). Tarayıcılar sistem bildirimini yalnız https adreslerinde ve bu bilgisayarın kendi adresinde (localhost) açar. Paylaşılan https bağlantısıyla girerseniz bildirim de çalışır; ses yine çalar.',
        'This connection is not secure (http). Browsers allow system notifications only on https addresses and on the address of this computer itself (localhost). Join through the shared https link to get notifications too; sound still plays.');
    case 'ios-home':
      return t('iPhone ve iPad üzerinde sistem bildirimi yalnız ana ekrana eklenmiş uygulamada çalışır (Paylaş, Ana Ekrana Ekle; iOS 16.4 ve sonrası). Safari sekmesinde ses çalmaya devam eder.',
        'On iPhone and iPad, system notifications work only in an app added to the Home Screen (Share, Add to Home Screen; iOS 16.4 or later). In a Safari tab sound keeps playing.');
    case 'unsupported':
      return t('Bu tarayıcı sistem bildirimini desteklemiyor; ses yine çalar.', 'This browser does not support system notifications; sound still plays.');
    default:
      return t('Sistem bildirimi kapalı. Açmak için izin verin; tarayıcı bir kez sorar.', 'System notifications are off. Allow them to turn them on; the browser asks once.');
  }
}

function checkRow(cls, checked, text, onChange) {
  const box = el(`input.${cls}`, { type: 'checkbox' });
  box.checked = !!checked;
  box.addEventListener('change', () => onChange(box.checked));
  return el('label.zm-check.nt-row', {}, box, el('span', {}, text));
}

export function openNotifyDialog() {
  unlock(); // pencereyi acan tiklama bir etkilesimdir: ses baglami acilir, "Dene" hemen calar
  const st = storage();
  const prefs = readPrefs(st);
  const save = (patch) => { Object.assign(prefs, patch); writePrefs(st, prefs); };
  const n = nav();
  const canVibrate = !!(n && typeof n.vibrate === 'function');

  const tryBtn = el('button.btn.sm.nt-try', {
    type: 'button',
    onclick: () => { activated = true; unlock(); playTone(); if (prefs.vibrate) vibrate(); },
  }, t('Sesi dene', 'Try the sound'));
  const status = el('p.nt-status', { role: 'status', 'aria-live': 'polite' });
  const askBtn = el('button.btn.sm.primary.nt-ask', {
    type: 'button',
    onclick: async () => {
      askBtn.disabled = true;
      const result = await askPermission();
      if (result === 'granted') {
        save({ system: true });
        await registerWorker();
      }
      askBtn.disabled = false;
      paint();
    },
  }, t('Bildirim izni iste', 'Ask for notification permission'));
  const systemBox = el('div.nt-system-row');
  const paint = () => {
    const state = currentState();
    status.textContent = stateText(state, prefs);
    status.dataset.state = state;
    askBtn.hidden = state !== 'ask';
    systemBox.replaceChildren(...(state === 'granted'
      ? [checkRow('nt-system', prefs.system, t('Sistem bildirimi göster', 'Show system notifications'), (on) => { save({ system: on }); paint(); })]
      : []));
  };
  paint();
  const admin = store.isAdmin();
  const body = el('div.nt-body', {},
    el('p.nt-intro', {}, t('Yeni bülten gelince bu tarayıcıda kısa bir ses çalar; sekme arka plandaysa sistem bildirimi de gösterilebilir. Ayarlar yalnız bu tarayıcıda saklanır, sunucuya bir şey gitmez.',
      'When a new bulletin arrives, a short sound plays in this browser; if the tab is in the background a system notification can be shown too. Settings are stored only in this browser and nothing is sent to the server.')),
    el('div.nt-group', {},
      el('div.nt-sound-row', {},
        checkRow('nt-sound', prefs.sound, t('Uyarı sesi', 'Alert sound'), (on) => { save({ sound: on }); if (on) unlock(); }),
        tryBtn),
      canVibrate ? checkRow('nt-vibrate', prefs.vibrate, t('Titreşim (destekleyen telefonlarda)', 'Vibration (on phones that support it)'), (on) => save({ vibrate: on })) : null),
    el('div.nt-group', {},
      el('div.nt-group-title', {}, t('Sistem bildirimi', 'System notifications')),
      status,
      el('div.nt-actions', {}, askBtn),
      systemBox),
    el('p.nt-note', {}, t('Bildirimde bülten metni yer almaz: yalnız komite adı ve yeni bülten sayısı görünür. Bildirime dokununca uygulama öne gelir ve bülten açılır.',
      'The notification never contains the bulletin text: only the committee name and the number of new bulletins. Tapping it brings the app forward and opens the bulletin.')),
    el('p.nt-note', {}, t('Telefon kilitliyken ya da tarayıcı kapalıyken bildirim gelmeyebilir: uygulama açık bir sekmede çalışırken haber verir.',
      'With the phone locked or the browser closed, notifications may not arrive: the app alerts you while it runs in an open tab.')),
    admin ? el('p.nt-note', {}, t('Kriz Masası kendi yayımladığı bültende ses duymaz; başka bir Kriz Masası hesabının bülteninde duyar.',
      'The Crisis Staff does not hear a sound for its own bulletins; it does for bulletins from another Crisis Staff account.')) : null);
  return modal({
    title: t('Bildirimler ve ses', 'Notifications and sound'),
    body,
    extraClass: 'nt-dialog',
    autoFocusInput: false,
    actions: [{ label: t('Kapat', 'Close'), kind: 'primary', value: null }],
  });
}

// ---------------------------------------------------------------- hesap menusu ve ipucu

export function notifyMenuRows() {
  const prefs = readPrefs(storage());
  return [{
    label: t('Bildirimler ve ses…', 'Notifications and sound…'), icon: 'bell',
    hint: prefs.sound ? undefined : t('ses kapalı', 'sound off'),
    title: t('Yeni bültende ses, titreşim ve sistem bildirimi; yalnız bu tarayıcıda.', 'Sound, vibration and system notifications for new bulletins; only in this browser.'),
    onClick: () => setTimeout(openNotifyDialog, 0),
  }];
}

// "Ben kimim" penceresindeki satir: ses ipucu bildirim olarak haritayi kapatmaz (SPEC-v46 AR-20)
export const soundLine = () => (readPrefs(storage()).sound
  ? t('Yeni bültende kısa bir ses çalar. Kapatmak için: hesap menüsü, Bildirimler ve ses.', 'A short sound plays for new bulletins. To turn it off: account menu, Notifications and sound.')
  : t('Ses kapalı. Açmak için: hesap menüsü, Bildirimler ve ses.', 'Sound is off. To turn it on: account menu, Notifications and sound.'));

// ---------------------------------------------------------------- kurulum

// Yalniz testler icin: ust uste calma bekcisini sifirlar
export function resetNotifyForTest() {
  lastAttentionAt = 0;
}

export function initNotify() {
  if (inited) return;
  inited = true;
  // sekmeler arasi kanal bastan dinlenir: ilk uyarida acilsaydi yeni acilan sekme, oteki sekmenin az once gonderdigi "caldim"
  // duyurusunu kacirir ve ayni bultende ikisi de calardi (yalniz Web Locks'suz yol: duz http)
  alertClaimer();
  registerAccountMenuRows('view', notifyMenuRows);
  store.on('bulletin:fresh', onFresh);
  if (docOk() && typeof document.addEventListener === 'function') {
    for (const ev of ['pointerdown', 'keydown', 'touchend']) document.addEventListener(ev, unlock, true);
  }
  // giris tiklamasi bu modul yuklenmeden once oldu: yapiskan etkilesim varsa ses baglami simdi acilabilir
  const n = nav();
  try { if (n && n.userActivation && n.userActivation.hasBeenActive === true) unlock(); } catch { /* eski tarayici */ }
  const sw = workerContainer();
  if (sw) {
    try {
      if (typeof sw.addEventListener === 'function') sw.addEventListener('message', onWorkerMessage);
      if (typeof sw.startMessages === 'function') sw.startMessages();
    } catch { /* isci kabi yok */ }
    // izin daha once verildiyse isci kaydi tazelenir (yeni surumu tarayici kendisi denetler)
    if (currentState() === 'granted' && !workerReady) registerWorker();
  }
}

export const init = initNotify;
