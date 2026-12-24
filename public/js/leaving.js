// Zorby Map: kurgusal Model BM kriz haritasi; zararsiz arayuz kodu. Sayfa kapaniyor ya da yenileniyor mu
// (1. gecis U-5). Dil degisimi sayfayi yeniler; o sirada inen bir dosyanin okumasini WebKit "Load failed" ile reddeder
// ve yukleyici bunu "yuklenemedi" hatasi ve hata balonu olarak basiyordu (Chromium yikilan sayfada geri cagriyi hic
// calistirmaz). Yukleyiciler hata basmadan once pageLeaving() sorar. Isaret: pagehide, uygulamanin kendi yenilemeleri
// (markLeaving; shared/i18n.js setLang ayni global isareti dogrudan koyar) ve geri-ileri onbellekten donuste kalkar.
// Firefox indirmeyi gezinmenin basinda keser (pagehide'dan once): bu yuzden beforeunload da isaret koyar. Gezinme
// iptal edilirse (kaydedilmemis degisiklik sorusu) isaret LEAVE_GRACE_MS sonra kendiliginden kalkar.
// DOM'a dokunmaz; Node'da da yuklenir.
const FLAG = '__zorbyLeaving';
export const LEAVE_GRACE_MS = 10000;
let graceTimer = null;

export function markLeaving() {
  try { globalThis[FLAG] = true; } catch { /* salt okunur global */ }
  if (graceTimer !== null) { clearTimeout(graceTimer); graceTimer = null; }
}

// Gezinme basladi ama iptal edilebilir: isaret konur, LEAVE_GRACE_MS icinde sayfa gitmezse kalkar
function leavingMaybe() {
  if (pageLeaving()) return;
  try { globalThis[FLAG] = true; } catch { return; }
  graceTimer = setTimeout(() => { graceTimer = null; try { globalThis[FLAG] = false; } catch { /* yok */ } }, LEAVE_GRACE_MS);
}

export function pageLeaving() {
  try { return globalThis[FLAG] === true; } catch { return false; }
}

try {
  if (typeof globalThis.addEventListener === 'function') {
    globalThis.addEventListener('pagehide', markLeaving);
    globalThis.addEventListener('beforeunload', leavingMaybe);
    globalThis.addEventListener('pageshow', (e) => { if (e && e.persisted) globalThis[FLAG] = false; });
  }
} catch { /* olay dinlenemiyor */ }
