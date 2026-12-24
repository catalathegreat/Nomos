// Zorby Map: kurgusal Model BM kriz haritasi. Yeni bulten uyarisinin saf cekirdegi (v19 bildirim kolu, 22 Kasim
// karari "hem bilgisayarda hem telefonda bildirim sesi olsun"); zararsiz arayuz kodu. DOM ve ag yok: Node testinde
// dogrudan sinanir (test/v19-bildirim-cekirdek.test.js). Tarayici tarafi public/js/notify.js, isci public/sw.js.
//
// Uyari ne zaman: Gelismeler panelinin "Yeni bulten" bildirimiyle ayni an (panels/updates.js notifyNewBulletins
// 'bulletin:fresh' yayar). Delege ve gozlemci yalniz kendisine gorunen bulteni alir (sunucu suzer). Kriz Masasi kendi
// yayinladigi bultende uyari almaz: bu sekmenin yayinini panel zaten ayiklar; ayni profilin baska sekmesinden ya da
// cihazindan gelen bulteni yamadaki gunluk satirinin yazari (by) soyler. Yazari bilinmeyen bulten (tam durum, yeniden
// baglanma) Kriz Masasinda sessizdir.
// Bildirim metninde bulten metni, gorsel adi ve gorunurluk YOK: yalniz komite adi ve yeni bulten sayisi. Sistem
// bildirimi kilit ekranina, saate ve isletim sisteminin gecmisine gider; uygulamanin gorunurluk kurallari oraya uzanmaz.
import { t } from '/shared/i18n.js';

export const PREFS_KEY = 'zorby.notify';
export const CLAIM_KEY = 'zorby.notify.claim';
export const CLAIM_WINDOW_MS = 4000;
export const CLAIM_LOCK_PREFIX = 'zorby.notify.alert:';
export const CLAIM_CHANNEL = 'zorby.notify.alert';
// 2. gecis D-2: 120 ms WebKit agir yukunde yetmedi (aday iletisi pencereden sonra geldi, iki sekme de caldi). 300 ms
// gecikmeyi fark ettirmez, zamanlamaya dayali secimi saglamlastirir; yine de guvence Web Locks kipindedir (SPEC-v19 3).
export const CLAIM_ELECT_MS = 300;
export const TONE_GAP_MS = 1500;
export const DEFAULT_PREFS = Object.freeze({ sound: true, vibrate: true, system: true });
const PREF_FIELDS = ['sound', 'vibrate', 'system'];
const TITLE_MAX = 90;

// Iki notali kisa, yumusak cagri (Web Audio ile uretilir; ses dosyasi yok). at ve dur saniye, peak kazanc (0..1).
export const TONE = Object.freeze([
  Object.freeze({ f: 880, at: 0, dur: 0.14, peak: 0.16 }),
  Object.freeze({ f: 1318.5, at: 0.15, dur: 0.22, peak: 0.13 }),
]);
// Titresim (ms): kisa-ara-kisa
export const VIBRATE_PATTERN = Object.freeze([90, 70, 90]);

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

// ---------------------------------------------------------------- tercihler (yalniz bu tarayici)

export function readPrefs(storage) {
  const out = { ...DEFAULT_PREFS };
  try {
    const raw = storage ? storage.getItem(PREFS_KEY) : null;
    const v = raw ? JSON.parse(raw) : null;
    if (isObj(v)) for (const k of PREF_FIELDS) if (typeof v[k] === 'boolean') out[k] = v[k];
  } catch { /* bozuk ya da kapali depo: varsayilan */ }
  return out;
}

// Doner: true = yazildi
export function writePrefs(storage, prefs) {
  if (!storage) return false;
  const cur = { ...DEFAULT_PREFS, ...(isObj(prefs) ? prefs : {}) };
  const rec = { v: 1 };
  for (const k of PREF_FIELDS) rec[k] = cur[k] === true;
  try { storage.setItem(PREFS_KEY, JSON.stringify(rec)); return true; } catch { return false; }
}

// ---------------------------------------------------------------- ortam

// Tarayicilarin "guvenli baglam" saydigi yerel adresler (isSecureContext olmayan eski tarayicida yedek kural)
export function isLocalHost(host) {
  const h = String(host || '').toLowerCase();
  if (!h) return false;
  if (h === 'localhost' || h.endsWith('.localhost')) return true;
  if (h === '::1' || h === '[::1]') return true;
  return /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h);
}

// iPhone, iPod ve iPad (iPadOS masaustu kimligiyle gelir: MacIntel + dokunmatik)
export function isIos(nav) {
  if (!nav || typeof nav !== 'object') return false;
  const ua = String(nav.userAgent || '');
  if (/iPhone|iPad|iPod/.test(ua)) return true;
  return String(nav.platform || '') === 'MacIntel' && Number(nav.maxTouchPoints) > 1;
}

// Sistem bildiriminin durumu:
//   'insecure'    guvensiz baglanti (http, localhost disi): Notification ve service worker calismaz
//   'ios-home'    iPhone/iPad Safari sekmesi: bildirim yalniz ana ekrana eklenmis uygulamada
//   'unsupported' tarayicida Notification yok
//   'ask' | 'granted' | 'denied' izin durumu
export function systemNoticeState({ secure, hasNotification, permission, ios, standalone } = {}) {
  if (!secure) return 'insecure';
  if (!hasNotification) return ios && !standalone ? 'ios-home' : 'unsupported';
  if (permission === 'granted') return 'granted';
  if (permission === 'denied') return 'denied';
  return 'ask';
}

// ---------------------------------------------------------------- kim, ne zaman

// fresh: panelin "Yeni bulten" dedigi bultenler. logBy: yamadaki gunluk satirlarinin yazarlari (yalniz Kriz Masasina
// gelir) ya da null.
export function alertWanted({ admin = false, meId = '', fresh = null, logBy = null } = {}) {
  if (!Array.isArray(fresh) || !fresh.length) return false;
  if (!admin) return true;
  if (!Array.isArray(logBy) || !logBy.length) return false;
  return logBy.some((by) => typeof by === 'string' && by !== '' && by !== meId);
}

// Sistem bildirimi: izin verilmis, tercih acik ve kullanici sayfaya bakmiyor (sekme gizli ya da pencere odakta degil)
export function wantSystemNotice({ prefs = DEFAULT_PREFS, state = '', hidden = false, focused = true } = {}) {
  if (!prefs || prefs.system !== true || state !== 'granted') return false;
  return !!hidden || !focused;
}

export function toneAllowed(lastAt, now, gap = TONE_GAP_MS) {
  return !Number.isFinite(lastAt) || lastAt <= 0 || now - lastAt >= gap;
}

// ---------------------------------------------------------------- metin

const clip = (s, n) => {
  const v = String(s || '').replace(/\s+/g, ' ').trim();
  return v.length > n ? `${v.slice(0, n - 1)}…` : v;
};

// Yalniz sayi ve komite adi alir: bulten nesnesi bu islevin imzasinda bilerek yok
export function noticeText({ count = 1, sessionName = '' } = {}) {
  const n = Number.isInteger(count) && count > 0 ? count : 1;
  const name = clip(sessionName, TITLE_MAX - 'Zorby Map · '.length);
  const title = name ? `Zorby Map · ${name}` : 'Zorby Map';
  const body = n === 1
    ? t('Yeni bülten var. Açmak için bildirime dokunun.', 'There is a new bulletin. Tap the notification to open it.')
    : t('{n} yeni bülten var. Açmak için bildirime dokunun.', '{n} new bulletins. Tap the notification to open them.', { n });
  return { title, body };
}

// Ayni komitenin bildirimleri ust uste yigilmaz, birbirinin yerine gecer
export function noticeTag(sessionId) {
  return sessionId ? `zorby-bulletin-${sessionId}` : 'zorby-bulletin';
}

// ---------------------------------------------------------------- ayni tarayicida tek uyari

export function alertKey({ sessionId = '', meId = '', ids = [] } = {}) {
  return `${sessionId}|${meId}|${[...(Array.isArray(ids) ? ids : [])].map(String).sort().join(',')}`;
}

// Ayni profil iki sekmede acikken ayni bulten iki kez calmasin: ilk sekme kaydi yazar, pencere icindeki ikincisi
// susar. Depo kapaliysa her sekme kendisi calar (sessiz kalmaktansa). Doner: true = bu sekme uyarir
export function claimAlert(storage, key, now = Date.now(), windowMs = CLAIM_WINDOW_MS) {
  if (!storage) return true;
  try {
    const raw = storage.getItem(CLAIM_KEY);
    let prev = null;
    try { prev = raw ? JSON.parse(raw) : null; } catch { prev = null; }
    if (isObj(prev) && prev.k === key && Number.isFinite(prev.at) && now - prev.at >= 0 && now - prev.at < windowMs) return false;
    storage.setItem(CLAIM_KEY, JSON.stringify({ k: key, at: now }));
  } catch { /* kapali depo */ }
  return true;
}

// 1. gecis A-1: claimAlert tek basina yetmez. Iki sekme ayni soket yayinini ayni milisaniyede alir ve localStorage
// sekmeler arasinda gec yayilir; ikisi de bos okuyup ikisi de calardi. Tek uyariyi tarayicinin kendisi verir:
//   1. Ayni depoyu goren gec sekme claimAlert ile hemen susar (eski kural).
//   2. Web Locks varsa (https ya da localhost): `ifAvailable` ile anahtarin kilidini alan sekme calar ve kilidi pencere
//      boyunca tutar; alamayan susar. Kilit tarayicinin tek yerinden verilir, yaris yoktur.
//   3. Web Locks yoksa (duz http, eski tarayici) BroadcastChannel secimi: sekme "aday" duyurur, electMs bekler; o
//      pencerede gordugu adaylarin en kucuk kimligi kazanir (her sekme ayni kumeyi gorur, ayni sonuca varir). Kazanan
//      "caldim" duyurur; bunu goren gec sekme susar.
//   4. Ikisi de yoksa her sekme kendi calar (sessiz kalmaktansa).
// storage nesne ya da onu donen islev olabilir. Doner: { tabId, claim(key) => Promise<boolean> }
export function createAlertClaimer({
  storage = null, locks = null, channel = null, tabId = '', windowMs = CLAIM_WINDOW_MS, electMs = CLAIM_ELECT_MS,
  clock = () => Date.now(),
} = {}) {
  const id = tabId || `${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;
  const store = () => (typeof storage === 'function' ? storage() : storage);
  const seen = new Map(); // anahtar -> { claims: Map<sekme, zaman>, playedAt }
  const recOf = (key) => {
    const now = clock();
    for (const [k, r] of seen) {
      for (const [tid, at] of r.claims) if (now - at >= windowMs) r.claims.delete(tid);
      if (r.playedAt && now - r.playedAt >= windowMs) r.playedAt = 0;
      if (!r.claims.size && !r.playedAt && k !== key) seen.delete(k);
    }
    if (!seen.has(key)) seen.set(key, { claims: new Map(), playedAt: 0 });
    return seen.get(key);
  };
  const post = (msg) => { try { channel.postMessage(msg); } catch { /* kapali kanal */ } };
  if (channel) {
    try {
      channel.addEventListener('message', (e) => {
        const d = e && e.data;
        if (!isObj(d) || typeof d.k !== 'string' || typeof d.id !== 'string' || d.id === id) return;
        const r = recOf(d.k);
        if (d.t === 'claim') r.claims.set(d.id, clock());
        else if (d.t === 'played') r.playedAt = clock();
      });
    } catch { /* dinlenemeyen kanal */ }
  }
  const viaLock = (key) => new Promise((resolve) => {
    try {
      const p = locks.request(CLAIM_LOCK_PREFIX + key, { ifAvailable: true }, (lock) => {
        if (!lock) { resolve(false); return null; }
        resolve(true);
        return new Promise((done) => {
          const tm = setTimeout(done, windowMs);
          if (tm && typeof tm.unref === 'function') tm.unref(); // Node testinde sureci tutmasin
        });
      });
      if (p && typeof p.catch === 'function') p.catch(() => resolve(true));
    } catch {
      resolve(true);
    }
  });
  const viaChannel = async (key) => {
    let r = recOf(key);
    if (r.playedAt) return false;
    r.claims.set(id, clock());
    post({ t: 'claim', k: key, id });
    await new Promise((done) => setTimeout(done, electMs));
    r = recOf(key);
    if (r.playedAt) return false;
    const winner = [...r.claims.keys(), id].sort()[0];
    if (winner !== id) return false;
    r.playedAt = clock();
    post({ t: 'played', k: key, id });
    return true;
  };
  return {
    tabId: id,
    async claim(key) {
      if (!claimAlert(store(), key, clock(), windowMs)) return false;
      if (locks && typeof locks.request === 'function') return viaLock(key);
      if (channel) return viaChannel(key);
      return true;
    },
  };
}
