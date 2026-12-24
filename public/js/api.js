// Sunucu ile konusan tek katman: REST cagrilari + Socket.io baglantisi + 'op' gonderimi.
import { store } from './store.js';
import { t, errorText } from '/shared/i18n.js';

const AUTH_KEY = 'zorby.auth';

export function saveAuth(auth) {
  try { localStorage.setItem(AUTH_KEY, JSON.stringify(auth)); } catch { /* gizli pencere */ }
}
export function loadAuth() {
  try { return JSON.parse(localStorage.getItem(AUTH_KEY) || 'null'); } catch { return null; }
}
export function clearAuth() {
  try {
    localStorage.removeItem(AUTH_KEY);
    localStorage.removeItem('zorby.warScoreMemo'); // Kriz Masasinin birlik puanlari ortak bilgisayarda kalmasin
    // kopyalanan oge (gizli birlik listesi dahil olabilir) cikistan sonra tarayicida kalmasin (genel denetim O6)
    localStorage.removeItem('zorby.clipboard');
    // SPEC-v25 8.7: kontrol gruplari (birlik kimlikleri) ortak bilgisayarda kalmasin
    const keys = typeof localStorage.key === 'function' ? Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)) : [];
    for (const k of keys) if (typeof k === 'string' && k.startsWith('zorby.ctrlGroups.')) localStorage.removeItem(k);
  } catch { /* gizli pencere */ }
  try { sessionStorage.removeItem('zorby.presenting'); } catch { /* gizli pencere */ } // v49 H-1: sunum isareti (shell.js keepPresenting)
}

// Kurulum anahtari basligi (gece 9 Kas sozlesmesi): komite acma ve ice aktarma. Bos anahtar baslik eklemez.
export const SETUP_KEY_HEADER = 'X-Zorby-Setup-Key';
export function setupKeyHeaders(key) {
  const k = typeof key === 'string' ? key.trim() : '';
  return k ? { [SETUP_KEY_HEADER]: k } : {};
}

async function http(method, url, body, token, extraHeaders = {}) {
  const headers = { Accept: 'application/json', ...extraHeaders };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  let data = null;
  try { data = await res.json(); } catch { /* bos govde */ }
  if (!res.ok) {
    const err = new Error(data && data.error ? errorText(data) : t(`Sunucu hatası (${res.status})`, `Server error (${res.status})`));
    err.status = res.status; // 403: kurulum anahtari istenmis olabilir (giris ekrani alani gosterir)
    // 503 / 429: sunucunun bekleme onerisi (saniye); giris ekrani buna gore kendiliginden yeniden dener
    const ra = Number(res.headers && typeof res.headers.get === 'function' ? res.headers.get('Retry-After') : 0);
    if (ra > 0) err.retryAfter = ra;
    throw err;
  }
  return data;
}

// 14 Aralik 2026: bir tarafin 50-100 delegesi ayni salondan ayni anda girer. Sunucu yogunsa (503, sifre kuyrugu dolu)
// ya da ayni girisle dakikalik tavan dolduysa (429) giris ekrani hata gostermez; sunucunun Retry-After onerisi kadar
// (ustune en cok 1 sn dagitma payi) bekleyip yeniden dener. Toplam bekleme maxWaitMs'i asarsa son hata gosterilir.
// onWait(saniye): her beklemeden once (dugme metni). Yanlis sifre (401) ve oteki hatalar hemen doner.
export async function loginWithRetry(body, {
  login = (b) => api.login(b), onWait = () => {}, sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
  maxWaitMs = 90000, jitter = () => Math.random() * 1000,
} = {}) {
  let waited = 0;
  for (;;) {
    try {
      return await login(body);
    } catch (err) {
      const again = err && (err.status === 503 || err.status === 429);
      const ms = Math.max(1, Number(err && err.retryAfter) || 2) * 1000 + Math.max(0, Number(jitter()) || 0);
      if (!again || waited + ms > maxWaitMs) throw err;
      onWait(Math.ceil(ms / 1000));
      await sleep(ms);
      waited += ms;
    }
  }
}

export const api = {
  // { name, adminUsername, adminPassword, adminDisplayName } -> { sessionId, code, token, profile }
  // setupKey: sunucu kurulum anahtari istiyorsa (setupKeyRequired) govdede ve baslikta gider
  createSession: (body, { setupKey = '' } = {}) => {
    const key = typeof setupKey === 'string' ? setupKey.trim() : '';
    return http('POST', '/api/sessions', key ? { ...body, setupKey: key } : body, undefined, setupKeyHeaders(key));
  },
  // { code, username, password } -> { sessionId, code, token, profile, sessionName }
  login: (body) => http('POST', '/api/login', body),
  // -> { sessionId, name }
  lookup: (code) => http('GET', `/api/lookup?code=${encodeURIComponent(code)}`),
  // admin: tam proje JSON'u (sifre ozetleri dahil, istemci isterse sifreler)
  exportProject: () => http('GET', `/api/sessions/${store.raw.session.id}/export`, undefined, loadAuth()?.token),
  // SPEC-v17 A, admin: sablon dosyasi (sunucuda ayiklanmis, surum 2). Sorguda yalniz tur kimligi ve dates=1
  exportTemplate: ({ round = '', dates = false } = {}) => {
    const q = new URLSearchParams();
    if (round) q.set('round', round);
    if (dates) q.set('dates', '1');
    const qs = q.toString();
    return http('GET', `/api/sessions/${store.raw.session.id}/template${qs ? `?${qs}` : ''}`, undefined, loadAuth()?.token);
  },
  // { project } -> { sessionId, code, name }. Kurulum anahtari yalniz baslikta (sunucu govdeyi ayristirmadan denetler)
  // SPEC-v17 A: template ({ name, adminUsername, adminPassword, ... }) verilirse sablondan komite: yanit jeton tasir
  importProject: (project, { setupKey = '', template = null } = {}) => http('POST', '/api/sessions/import',
    template ? { project, template } : { project }, undefined, setupKeyHeaders(setupKey)),
  logout: () => http('POST', '/api/logout', {}, loadAuth()?.token).catch(() => null),
  // SPEC-v11 karar 11 (bulten gorselleri): asagidaki uploadMedia / fetchMedia ile ayni uclar
  // admin: { maxBytes, totalBytes, perBulletin, usedBytes, files }
  mediaInfo: () => http('GET', mediaBase(), undefined, loadAuth()?.token),
  // SPEC-v44 3.1: ulkenin gidisi { track } (shared/gov-track.js); sunucu izleyiciye gore suzer
  govTrack: (owner) => http('GET', `/api/sessions/${store.raw.session.id}/gov-track/${encodeURIComponent(owner)}`, undefined, loadAuth()?.token),
  // SPEC-v46 2: ulkenin haritadaki topraginin resmi degerleri { expected }; yalniz Kriz Masasi
  govLand: (owner) => http('GET', `/api/sessions/${store.raw.session.id}/gov-land/${encodeURIComponent(owner)}`, undefined, loadAuth()?.token),
  // SPEC-v46 2: isgal altindaki iller { held } (server/land-occupied.js); yalniz Kriz Masasi
  govHeld: () => http('GET', `/api/sessions/${store.raw.session.id}/gov-held`, undefined, loadAuth()?.token),
  // SPEC-v46 3.2: topragi butun ulkesinden farkli ulkeler ve devletler { land: { id: { home, parts } } }; yalniz Kriz Masasi
  govLandAll: () => http('GET', `/api/sessions/${store.raw.session.id}/gov-land`, undefined, loadAuth()?.token),
  // SPEC-v23, admin: sunucu bilgisayarindaki ikinci yedek { enabled, local, lastAt, failed, misconfigured, noPlace?, dir? }
  localBackup: () => http('GET', '/api/local-backup', undefined, loadAuth()?.token),
  // admin: yalniz hicbir bultene bagli olmayan gorsel (vazgecilen yukleme) -> { ok, removed }
  deleteMedia: (id) => http('DELETE', `${mediaBase()}/${encodeURIComponent(id)}`, undefined, loadAuth()?.token),
};

// ---------------------------------------------------------------- bulten gorselleri (SPEC-v11 karar 11)
// Kimlik her zaman Authorization basligindadir; jeton adrese yazilmaz (tarayici gecmisine, vekil gunlugune ve
// kopyalanan baglantiya dusmesin). Bu yuzden gorsel <img src="/api/..."> ile degil fetch + blob ile alinir.
const mediaBase = () => `/api/sessions/${store.raw.session.id}/media`;

function bearerHeader() {
  const token = loadAuth()?.token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

function mediaError(status, data, retryAfter = 0) {
  const err = new Error(data && data.error ? errorText(data) : t(`Sunucu hatası (${status})`, `Server error (${status})`));
  err.status = status;
  if (retryAfter > 0) err.retryAfter = retryAfter;
  return err;
}

// Gorseli (File ya da Blob) ham govdeyle yukler. of verilirse govde o gorselin kucuk gorunumudur.
// clean (SPEC-v12 madde 8): tarayici konum ve cihaz bilgisini sildi (X-Zorby-Media-Clean; sunucu yeniden dogrular).
// onProgress(0..1): yukleme ilerlemesi (XMLHttpRequest varsa). signal: AbortSignal (vazgecme).
// Doner: { media: { id, mime, bytes, name, w, h } } ya da { of, preview: { bytes, mime } }.
// Hata: Error; e.status HTTP kodu, e.retryAfter saniye (503/429), e.code 'offline' (ag) ya da 'abort'.
export function uploadMedia(blob, { name = '', w = 0, h = 0, of = '', clean = false, onProgress = null, signal = null } = {}) {
  const headers = { ...bearerHeader(), Accept: 'application/json', 'Content-Type': blob.type || 'application/octet-stream' };
  if (of) headers['X-Zorby-Media-Of'] = of;
  else {
    headers['X-Zorby-Media-Name'] = encodeURIComponent(String(name || '').slice(0, 160));
    if (w > 0 && h > 0) headers['X-Zorby-Media-Size'] = `${Math.round(w)},${Math.round(h)}`;
    if (clean) headers['X-Zorby-Media-Clean'] = '1';
  }
  const offline = () => Object.assign(new Error(t('Sunucuya ulaşılamadı. Bağlantıyı denetleyip yeniden deneyin.', 'Could not reach the server. Check the connection and try again.')), { code: 'offline' });
  const aborted = () => Object.assign(new Error(t('Yükleme iptal edildi', 'The upload was cancelled')), { code: 'abort' });
  if (typeof XMLHttpRequest !== 'function') {
    // ilerleme olayi olmayan ortam (test): fetch
    return fetch(mediaBase(), { method: 'POST', headers, body: blob, signal }).then(async (res) => {
      let data = null;
      try { data = await res.json(); } catch { /* bos govde */ }
      if (!res.ok) throw mediaError(res.status, data, Number(res.headers.get('Retry-After')) || 0);
      return data;
    }, (e) => { throw (e && e.name === 'AbortError' ? aborted() : offline()); });
  }
  return new Promise((resolve, reject) => {
    if (signal && signal.aborted) { reject(aborted()); return; }
    const xhr = new XMLHttpRequest();
    xhr.open('POST', mediaBase());
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
    if (typeof onProgress === 'function' && xhr.upload) {
      xhr.upload.onprogress = (e) => { if (e.lengthComputable && e.total > 0) onProgress(e.loaded / e.total); };
    }
    xhr.onload = () => {
      let data = null;
      try { data = JSON.parse(xhr.responseText); } catch { /* bos govde */ }
      if (xhr.status >= 200 && xhr.status < 300) resolve(data);
      else reject(mediaError(xhr.status, data, Number(xhr.getResponseHeader('Retry-After')) || 0));
    };
    xhr.onerror = () => reject(offline());
    xhr.onabort = () => reject(aborted());
    if (signal) signal.addEventListener('abort', () => xhr.abort(), { once: true });
    xhr.send(blob);
  });
}

// Gorselin baytlari. preview: kucuk gorunum (yoksa sunucu orijinali verir); download: indirme basligiyla orijinal.
// Doner: Blob. Hata: Error; e.status (404: gorsel yok ya da bu taraf goremez), e.code 'offline' (ag).
export async function fetchMedia(id, { preview = false, download = false, signal = null } = {}) {
  const query = download ? '?dl=1' : preview ? '?v=p' : '';
  let res;
  try {
    res = await fetch(`${mediaBase()}/${encodeURIComponent(id)}${query}`, { headers: bearerHeader(), signal });
  } catch (e) {
    if (e && e.name === 'AbortError') throw Object.assign(new Error('abort'), { code: 'abort' });
    throw Object.assign(new Error(t('Sunucuya ulaşılamadı', 'Could not reach the server')), { code: 'offline' });
  }
  if (!res.ok) {
    let data = null;
    try { data = await res.json(); } catch { /* bos govde */ }
    throw mediaError(res.status, data);
  }
  return res.blob();
}

let socket = null;
let lastAuthCheck = -Infinity; // connect_error -> /api/auth/check sikligi

// ---------------------------------------------------------------- sekme anahtari (SPEC-v12 2: geri al / ileri al)
// Kriz Masasinin geri alma sirasi sekme basinadir. Anahtar bu sekmede bir kez uretilir ve sessionStorage'da durur:
// sayfa yenilense de yeniden baglansa da ayni sira surer; baska sekme baska anahtar alir. Soket el sikismasinda
// (auth.tab) gider. Anahtar yetki vermez: sunucu sirayi ayrica komiteye ve Kriz Masasi profiline baglar.
const TAB_KEY = 'zorby.tab';
const TAB_KEY_RE = /^[A-Za-z0-9_-]{16,64}$/;
let tabKeyValue = '';

function randomTabKey() {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';
  const bytes = new Uint8Array(24);
  globalThis.crypto.getRandomValues(bytes);
  let out = '';
  for (const b of bytes) out += alphabet[b % 64];
  return out;
}

export function tabKey() {
  if (tabKeyValue) return tabKeyValue;
  let v = '';
  try { v = globalThis.sessionStorage ? (globalThis.sessionStorage.getItem(TAB_KEY) || '') : ''; } catch { v = ''; }
  if (!TAB_KEY_RE.test(v)) v = newTabKey();
  tabKeyValue = v;
  return v;
}

function newTabKey() {
  const v = randomTabKey();
  tabKeyValue = v;
  try { if (globalThis.sessionStorage) globalThis.sessionStorage.setItem(TAB_KEY, v); } catch { /* gizli pencere: anahtar yalniz bellekte */ }
  return v;
}

// "Sekmeyi cogalt" sessionStorage'i da kopyalar: iki sekme ayni anahtarla ayni sirayi paylasirdi. Yeni acilan sayfa
// anahtarini oteki sekmelere sorar; ayni anahtari kullanan bir sekme yanit verirse YENI sayfa kendine yeni anahtar
// uretir ve soketini onunla yeniden baglar (sorani "n" ayirir; eski sekmenin anahtari ve sirasi yerinde kalir).
let tabWatched = false;
function watchTabKey() {
  if (tabWatched || typeof globalThis.BroadcastChannel !== 'function') return;
  tabWatched = true;
  let bc;
  try { bc = new globalThis.BroadcastChannel('zorby.tab'); } catch { return; }
  if (typeof bc.unref === 'function') bc.unref(); // Node testinde kanal sureci acik tutmasin
  const nonce = randomTabKey();
  bc.onmessage = (e) => {
    const m = e && e.data;
    if (!m || typeof m !== 'object') return;
    if (m.ask && m.n !== nonce && m.ask === tabKeyValue) bc.postMessage({ taken: m.ask, n: m.n });
    else if (m.taken && m.n === nonce && m.taken === tabKeyValue) {
      const tab = newTabKey();
      if (socket) {
        socket.auth = { ...(socket.auth || {}), tab };
        if (socket.connected) { socket.disconnect(); socket.connect(); }
      }
    }
  };
  bc.postMessage({ ask: tabKey(), n: nonce });
}

// Soket el sikismasinda jetonu tasiyan sorgu parametresi (gece 9 Kas sozlesmesi, duzeltme turu: 't' degil 'zt';
// engine.io 't'yi zaman damgasi icin kullanir, sunucu dali 'zt' okur)
export const SOCKET_TOKEN_PARAM = 'zt';

// Sunucunun kendi kapattigi baglanti (reason 'io server disconnect'): socket.io bunu kendiliginden yeniden kurmaz.
// Ornek: ayni jetonla oteki sekmede "Cikis yap" (server/realtime.js disconnectToken). Neden jeton mu, gecici bir
// kapanma mi, /api/auth/check'e sorulur: 401 oturumu kapatir (authFailed, serverClosed), oteki her yanit yeniden
// baglar. 'kicked' olayi gelmisse (profil silindi, komite arsivlendi) yeniden baglanilmaz; o yolu kabuk kapatir.
// Art arda kapanmada sorgu seyrek (connect_error ile ayni 10 sn esigi), bekleme gecince yine sorulur.
const SERVER_CLOSE_RETRY_MS = 10000;
function afterServerClose(own, token) {
  if (own.zmKicked || socket !== own) return;
  const wait = Math.max(0, SERVER_CLOSE_RETRY_MS - (performance.now() - lastAuthCheck));
  const run = () => {
    if (own.zmKicked || socket !== own || own.connected) return;
    lastAuthCheck = performance.now();
    const tok = (own.auth && own.auth.token) || token;
    http('GET', '/api/auth/check', undefined, tok).then(
      () => { if (socket === own && !own.zmKicked && !own.connected) own.connect(); },
      (e) => {
        if (socket !== own || own.zmKicked) return;
        if (e && e.status === 401) { store.emit('authFailed', { serverClosed: true, message: e.message }); return; }
        // ag hatasi ya da sunucu hatasi: socket.io'nun kendi yeniden deneme dongusune birakilir (connect_error yolu)
        if (!own.connected) own.connect();
      });
  };
  if (wait > 0) own.zmCloseTimer = setTimeout(run, wait); else run();
}

// SPEC-v13 G-1: sunucunun eszamanli soket tavani (jeton, hesap ya da ag basina). Sunucu el sikismayi iki dilli
// { code: 'socketLimit', error, errorEn, retryMs } ile reddeder; metin "auth" tasimaz, oturum kapanmaz. socket.io bu
// tur reddi kendiliginden yeniden denemez: istemci bildirimi bir kez gosterir ve artan beklemeyle (15 sn, 30 sn, 1 dk,
// en cok 2 dk; rastgele pay ile) kendisi yeniden baglanir. Baglaninca sayac sifirlanir.
const SOCKET_LIMIT_MAX_WAIT_MS = 120000;
export function socketLimitWait(attempt, baseMs = 15000, rand = Math.random) {
  const base = Number.isFinite(baseMs) && baseMs > 0 ? baseMs : 15000;
  const raw = Math.min(SOCKET_LIMIT_MAX_WAIT_MS, base * 2 ** Math.max(0, attempt - 1));
  return Math.round(raw * (0.8 + 0.4 * rand()));
}
// Acilis katmani metni (main.js startConnection), ret kapsamina gore (duzeltme 1. gecis, S-4 / R-5). Jeton tavaninda
// sekme kapatmak ise yarar; hesap, komite ve ag ya da adres toplami tavaninda tek sekmesi olan delegeye bu denmez.
// Kapsam bilinmiyorsa (eski sunucu) jeton metni.
export function socketLimitBootText(scope) {
  if (scope === 'ip') {
    return t('Bu komitede bu ağdan aynı anda çok fazla bağlantı açık. Bu sekme biraz sonra kendiliğinden yeniden bağlanacak; sürerse Kriz Masasına haber verin.',
      'Too many connections are open in this committee from this network at once. This tab will reconnect by itself shortly; if it persists, tell the Crisis Staff.');
  }
  if (scope === 'ipTotal') {
    return t('Bu ağdan sunucudaki bütün komitelere aynı anda çok fazla bağlantı açık. Bu sekme biraz sonra kendiliğinden yeniden bağlanacak; sürerse sunucuyu açan kişiye haber verin.',
      'Too many connections are open from this network to all committees on this server at once. This tab will reconnect by itself shortly; if it persists, tell the person running the server.');
  }
  if (scope === 'profile') {
    return t('Bu hesapla aynı anda çok fazla bağlantı açık. Bu sekme biraz sonra kendiliğinden yeniden bağlanacak; sürerse Kriz Masasına haber verin.',
      'Too many connections are open with this account at once. This tab will reconnect by itself shortly; if it persists, tell the Crisis Staff.');
  }
  return t('Bu girişle çok fazla pencere açık. Fazla sekmeleri kapatın; bu sekme kendiliğinden yeniden bağlanacak.',
    'Too many windows are open with this sign-in. Close the extra tabs; this tab will reconnect by itself.');
}
function showSocketLimit(data) {
  const text = t(data.error || 'Çok fazla bağlantı açık; bağlantı biraz sonra kendiliğinden yeniden denenecek.',
    data.errorEn || data.error || 'Too many connections are open; the connection will be retried shortly by itself.');
  if (typeof document === 'undefined') return;
  import('./ui.js').then((ui) => ui.toast(text, 'warn', 9000)).catch(() => {});
}

// SPEC-v18 4: baglanti basina olay sikligi siniri (server/event-limit.js). Sunucu { level: 'soft'|'hard', error,
// errorEn, retryMs } gonderir. Yumusak: fazla istekler islenmedi, baglanti acik; ayni sekmede 30 sn icinde bir kez
// gosterilir. Sert: baglanti kesildi, afterServerClose yolu yeniden baglar; her seferinde gosterilir. Bildirim var olan
// #toast-root (aria-live) yolundan, uyari turunde (role status). store olayi 'limitNotice'.
export const LIMIT_SOFT_QUIET_MS = 30000;
let lastSoftLimit = -Infinity;
function showLimitNotice(data) {
  const level = data && data.level === 'hard' ? 'hard' : 'soft';
  const now = performance.now();
  if (level === 'soft') {
    if (now - lastSoftLimit < LIMIT_SOFT_QUIET_MS) return;
    lastSoftLimit = now;
  }
  const retryMs = Number.isFinite(data && data.retryMs) ? data.retryMs : 0;
  store.emit('limitNotice', { level, retryMs });
  const text = level === 'hard'
    ? t(data.error || 'Bu sekmeden çok fazla istek geldi; bağlantı kesildi ve kendiliğinden yeniden kurulacak.',
      data.errorEn || data.error || 'Too many requests came from this tab; the connection was closed and will reconnect by itself.')
    : t(data.error || 'Bu sekmeden çok sık istek geldi; birkaç saniye sonra yeniden deneyin.',
      data.errorEn || data.error || 'Too many requests came from this tab; try again in a few seconds.');
  if (typeof document === 'undefined') return;
  import('./ui.js').then((ui) => ui.toast(text, 'warn', level === 'hard' ? 12000 : 9000)).catch(() => {});
}

export function connectSocket(token) {
  disconnectSocket();
  watchTabKey();
  // global io: /socket.io/socket.io.js. Jeton auth.token'a ek olarak sorguda 'zt' ile gider (gece 9 Kas sozlesmesi:
  // sunucu el sikismada engine.io baglantisini acmadan once denetleyebilsin)
  socket = window.io({ auth: { token, tab: tabKey() }, query: { [SOCKET_TOKEN_PARAM]: token }, transports: ['websocket', 'polling'] });
  store.socketLimited = false; // v13 kapanis Y-3: onceki baglantinin tavan reddi yeni girise tasinmaz
  store.socketLimitScope = '';
  lastAuthCheck = -Infinity;
  const own = socket;
  socket.on('connect', () => { own.zmLimitTries = 0; store.socketLimited = false; store.socketLimitScope = ''; store.setConnected(true); });
  socket.on('disconnect', (reason) => {
    store.setConnected(false);
    if (reason === 'io server disconnect') afterServerClose(own, token);
  });
  socket.on('connect_error', (err) => {
    store.setConnected(false);
    // Soket tavani (SPEC-v13 G-1): oturum kapanmaz, bildirim yalniz ilk retta, beklemeli yeniden deneme
    if (err && err.data && err.data.code === 'socketLimit') {
      own.zmLimitTries = (own.zmLimitTries || 0) + 1;
      if (own.zmLimitTries === 1) showSocketLimit(err.data);
      // v13 duzeltme RA-5: acilis katmani bekleyen sekmeye 'sunucuya ulasilamiyor' demesin (main.js startConnection)
      store.socketLimited = true;
      store.socketLimitScope = typeof err.data.scope === 'string' ? err.data.scope : '';
      store.emit('socketLimit', err.data);
      clearTimeout(own.zmLimitTimer);
      own.zmLimitTimer = setTimeout(() => {
        if (socket === own && !own.zmKicked && !own.connected) own.connect();
      }, socketLimitWait(own.zmLimitTries, Number(err.data.retryMs)));
      return;
    }
    if (err && /auth/i.test(err.message)) { store.emit('authFailed', err.message); return; }
    // Sunucu gecersiz jetonu engine.io el sikismasinda reddeder; istemci yalniz "websocket error" gorur. Neden ag mi
    // jeton mu, /api/auth/check'e sorulur (en sik 10 sn'de bir); yalniz 401 oturumu kapatir, ag hatasi yeniden denemeye kalir.
    const now = performance.now();
    if (now - lastAuthCheck < 10000) return;
    lastAuthCheck = now;
    const tok = (own.auth && own.auth.token) || token;
    http('GET', '/api/auth/check', undefined, tok).catch((e) => {
      if (!e || socket !== own) return;
      if (e.status === 401) store.emit('authFailed', e.message);
      else if (e.status === 423) store.emit('bootNote', e.message); // komitenin dosyasi o an okunamiyor: acilis katmani nedeni yazsin
    });
  });
  socket.on('state', (state) => store.setState(state));
  socket.on('patch', (patch) => store.applyPatch(patch));
  socket.on('battlefx', (view) => store.emit('battlefx', view));
  socket.on('battlefx:stop', () => store.emit('battlefx:stop'));
  // SPEC-v7 4: arazi bitti, motor hesapliyor (yalniz istegi gonderen Kriz Masasi soketine gelir)
  socket.on('battle:phase', (p) => store.emit('battle:phase', p || {}));
  // SPEC-v12 2: bu sekmenin geri alma sirasinin durumu (yalniz Kriz Masasina gelir; public/js/undo.js dinler)
  // store.setHistory durumu da saklar: olay geri al modulu yuklenmeden gelse de kaybolmaz (v12 duzeltme A1)
  socket.on('history', (h) => store.setHistory(h || {}));
  // sunucu 'kicked' gonderip ~150 ms sonra baglantiyi kapatir: bu soket artik yeniden baglanmaz
  socket.on('kicked', (info) => { own.zmKicked = true; store.emit('kicked', info || {}); });
  socket.on('limit:notice', (data) => showLimitNotice(data || {}));
  // SPEC-v16 2.2: Kriz Masasina ozel gecici olaylar (sunucu yalniz Kriz Masasi soketlerine yollar). store olayi
  // { data, ack }; ack sunucu yanit bekliyorsa islev, yoksa undefined.
  for (const ev of STAFF_EVENTS) socket.on(ev, (m, ack) => store.emit(ev, { data: m || {}, ack }));
  return socket;
}

// SPEC-v16 2.2: istemcinin dinledigi personel olaylari (kol B: present:*, kol C: presence:*)
export const STAFF_EVENTS = ['present:screens', 'present:command', 'presence:update', 'presence:snapshot'];

// Personel olayi gonderir, yanit beklemez. Bagli degilse hicbir sey yapmaz (kuyruk yok).
export function staffEmit(event, payload) {
  if (!socket || !socket.connected) return;
  socket.emit(event, payload);
}

// Personel olayi gonderir ve sunucunun ack yanitini bekler (clockSample kalibi). Basari: Promise<yanit> (sunucunun
// gonderdigi ham nesne; yorumu cagirana kalir). Hata: e.code 'offline' (gitmedi) ya da 'timeout' (yanit gelmedi).
export function staffRequest(event, payload, { timeoutMs = 6000 } = {}) {
  return new Promise((resolve, reject) => {
    if (!socket || !socket.connected) { reject(codedError(t('Sunucuya bağlı değil', 'Not connected to the server'), 'offline')); return; }
    const timer = setTimeout(() => reject(codedError(t('Sunucu yanıt vermedi', 'The server did not respond'), 'timeout')), timeoutMs);
    socket.emit(event, payload, (res) => {
      clearTimeout(timer);
      resolve(res);
    });
  });
}

// Jeton yenilenirse sonraki yeniden baglanma yeni jetonla el siksin (auth ve sorgu birlikte)
export function updateSocketToken(token) {
  if (!socket || !token) return;
  socket.auth = { ...(socket.auth || {}), token };
  if (socket.io && socket.io.opts) socket.io.opts.query = { ...(socket.io.opts.query || {}), [SOCKET_TOKEN_PARAM]: token };
}

export function disconnectSocket() {
  if (socket) { clearTimeout(socket.zmCloseTimer); clearTimeout(socket.zmLimitTimer); socket.removeAllListeners(); socket.disconnect(); socket = null; }
  store.socketLimited = false;
  store.socketLimitScope = '';
  store.setConnected(false);
}

// Hata + makinece okunur kod: 'offline' (op hic gitmedi) ve 'timeout' (gitti, yanit gelmedi; uygulanmis olabilir).
// Bekleyen yazim kuyrugu (pendingwrites.js) bu ikisinde yazimi saklayip baglanti gelince yeniden dener.
function codedError(message, code) {
  const e = new Error(message);
  e.code = code;
  return e;
}

// SPEC-v14 2.3: sunucu saatinden tek ornek. socket.emit('clock', ack) -> { now, tz }. p0 ve p1 bu sekmenin
// performance.now() damgalari (gidis ve donus); cizelgeyi sessionclock.js clockOffset kurar. Sunucu sinir asiminda
// ve atilmis sokette yanit vermez: zaman asimi sarttir (varsayilan 5 sn). Hata: e.code 'offline' ya da 'timeout'.
export function clockSample({ timeoutMs = 5000 } = {}) {
  return new Promise((resolve, reject) => {
    if (!socket || !socket.connected) { reject(codedError(t('Sunucuya bağlı değil', 'Not connected to the server'), 'offline')); return; }
    const p0 = performance.now();
    const timer = setTimeout(() => reject(codedError(t('Sunucu yanıt vermedi', 'The server did not respond'), 'timeout')), timeoutMs);
    socket.emit('clock', (res) => {
      clearTimeout(timer);
      const p1 = performance.now();
      if (!res || !Number.isFinite(res.now)) { reject(codedError(t('Sunucu yanıt vermedi', 'The server did not respond'), 'timeout')); return; }
      resolve({ now: res.now, tz: Number.isFinite(res.tz) ? res.tz : undefined, p0, p1 });
    });
  });
}

// Tum degisiklikler bu tek kanaldan gider. Sunucu dogrular, uygular ve herkese suzulmus yamayi yollar.
// Basari: Promise<data>  Hata: Error(mesaj), baglanti yoksa ve zaman asiminda e.code dolu. Sunucu reddi kod tasiyorsa
// (SPEC-v18 4: 'rateLimited', retryMs ile) e.code ve e.retryMs'e gecer; bekleyen yazim kuyrugu onu yeniden dener.
export function op(kind, payload = {}, { timeoutMs = 20000 } = {}) {
  return new Promise((resolve, reject) => {
    if (!socket || !socket.connected) { reject(codedError(t('Sunucuya bağlı değil', 'Not connected to the server'), 'offline')); return; }
    let open = true;
    const settle = () => { if (open) { open = false; store.ownOps -= 1; } };
    store.ownOps += 1;
    const timer = setTimeout(() => { settle(); reject(codedError(t('Sunucu yanıt vermedi', 'The server did not respond'), 'timeout')); }, timeoutMs);
    socket.emit('op', { kind, ...payload }, (res) => {
      clearTimeout(timer);
      settle();
      // SPEC-v12 2: sirayi degistiren islemin yaniti yeni durumu da tasir
      if (res && res.ok && res.history) store.setHistory(res.history);
      if (res && res.ok) { resolve(res.data); return; }
      const err = new Error(res && res.error ? errorText(res) : t('İşlem reddedildi', 'The action was rejected'));
      if (res && typeof res.code === 'string' && res.code) err.code = res.code;
      if (res && Number.isFinite(res.retryMs)) err.retryMs = res.retryMs;
      reject(err);
    });
  });
}
