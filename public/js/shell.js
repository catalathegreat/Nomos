// Kabugun (main.js) saf yardimcilari: DOM'a dokunmaz, Node testinde dogrudan sinanir (test/gece-istemci.test.js).
// Gece denetimi 9 Kas istemci maddeleri: D1 (giris sekmesi), Y1 (kayit durumu), 7 (ben kimim karti),
// 4 (kurulum anahtari icin sunucu bilgisi).
import { pick, t } from '/shared/i18n.js';
import { isProvinceCode } from '/shared/admin1.js';

// Giris ekraninda devam kartlari varken hangi sekme acik gelir? (D1)
// Davet baglantisi (?code=) ya da on dolu giris: Katil. Yoksa en son kullanilan kart Kriz Masasi degilse Katil;
// komite kuran kisi (son kart admin) Yeni oturum ile baslar. recent: son kullanima gore sirali olmasi gerekmez.
export function defaultLandingTab(recent, { prefill = false, code = false } = {}) {
  if (prefill || code) return 'join';
  const list = Array.isArray(recent) ? recent.filter((x) => x && typeof x === 'object') : [];
  if (!list.length) return 'create';
  const last = [...list].sort((a, b) => (Number(b.lastUsed) || 0) - (Number(a.lastUsed) || 0))[0];
  return last.role === 'admin' ? 'create' : 'join';
}

// v34: devam karti yokken iki kart yan yana (masaustu) ya da alt alta (telefon, base.css 720 px) durur. Alt alta
// dizilince Katil karti once gelir: telefondaki kullanici cogunlukla kodla katilan delegedir ve Yeni oturum formu
// (alti alan) Katil formunu ilk ekranin altina itiyordu. Masaustunde sira degismez. Sira DOM'da degisir (yalniz CSS
// order degil): klavye ve ekran okuyucu sirasi gorunen sirayla ayni kalir.
export const LANDING_STACK_QUERY = '(max-width: 720px)';
export function landingCardOrder({ stacked = false } = {}) {
  return stacked ? ['join', 'create'] : ['create', 'join'];
}

// Ust cubuktaki kayit durumunun turu (Y1): bekleyen ya da gonderilemeyen yazim varken asla "saved" degil.
// { connected, lockLost, saveError (SPEC-v13 I-1: sunucu diske yazamiyor), saving (sunucu kaydi bekleniyor),
//   pending: { waiting, unsent } }
export function saveStatusKind({ connected, lockLost = false, saveError = false, saving = false, pending = null } = {}) {
  const p = pending || { waiting: 0, unsent: 0 };
  if (!connected) return 'offline';
  if (lockLost) return 'lock';
  if (saveError) return 'diskError';
  if (saving || (p.waiting || 0) > 0 || (p.unsent || 0) > 0) return 'saving';
  return 'saved';
}

// v13 duzeltme RA-4: ekran okuyucuya duyurulan kayit durumu turu. 'saving' duyurulmaz (Kaydediliyor/Kaydedildi dongusu
// her duzenlemede konusmasin); null donerse son duyurulan tur degismez.
export function saveAnnounceKind(state) {
  return ['saved', 'diskError', 'offline', 'lock'].includes(state) ? state : null;
}

// "Ben kimim, ne goruyorum" karti (istemci 7): delegenin kendi (sunucunun ona suzdugu) durumundan. Gizli bir sey
// eklemez: sayilar yalniz delegeye zaten gelmis oge, katman ve ulke degisiklikleridir.
// Delege durumunda createdBy silinir, yerine `mine` bayragi gelir (shared/visibility.js redactEntity).
export function whoAmI(raw) {
  const me = raw && raw.me;
  if (!me) return null;
  const groupsById = new Map((raw.groups || []).map((g) => [g.id, g]));
  const groups = (me.groupIds || []).map((id) => groupsById.get(id)).filter(Boolean)
    .map((g) => pick(g, 'name')).filter(Boolean);
  const items = Array.isArray(raw.items) ? raw.items : [];
  const changed = Object.keys(raw.countries && typeof raw.countries === 'object' ? raw.countries : {});
  const used = items.filter((it) => it && (it.mine === true || (me.id && it.createdBy === me.id))).length;
  return {
    name: pick(me, 'displayName') || me.username || '',
    username: me.username || '',
    role: me.role || 'delegate',
    groups,
    canEdit: !!(me.canEdit && me.role === 'delegate'),
    mine: used, // 14 Aralik: taraf icin oge kotasi yok, yalniz eklenen sayisi gosterilir
    itemCount: items.length,
    layerCount: Array.isArray(raw.layers) ? raw.layers.length : 0,
    countryCount: changed.filter((c) => !isProvinceCode(c)).length,
    provinceCount: changed.filter(isProvinceCode).length,
  };
}

// "Ben kimim" karti ilk giriste kendiliginden bir kez acilir (ogle turu; rapor onerisi 4). Komite + profil basina bir
// kez: tercih localStorage'da. Depolama kapaliysa (gizli pencere, engelli site verisi) sessionStorage yedegi her
// yenilemede yeniden acilmasini onler; ikisi de yoksa sayfa bellegi en azindan ayni sayfada ikinci kez acmaz.
// Kriz Masasinda (admin) hic acilmaz. Okuma ve yazma try/catch icinde; depolama hatasi akisi durdurmaz.
export const WHOAMI_SEEN_PREFIX = 'zorby.whoamiSeen.';
const whoAmISeenMemory = new Set();

export function whoAmISeenKey(sessionId, profileId) {
  if (!sessionId || !profileId) return '';
  return `${WHOAMI_SEEN_PREFIX}${sessionId}.${profileId}`;
}

function storeGet(storage, key) {
  try { return storage ? storage.getItem(key) : null; } catch { return null; }
}

function storeSet(storage, key) {
  try {
    if (!storage) return false;
    storage.setItem(key, '1');
    return true;
  } catch { return false; }
}

// raw: store.raw. stores: { local, session } (verilmezse tarayicinin depolari; erisimin kendisi de atabilir)
export function shouldAutoOpenWhoAmI(raw, stores = defaultStores()) {
  const me = raw && raw.me;
  if (!me || me.role === 'admin') return false;
  const key = whoAmISeenKey(raw.session && raw.session.id, me.id);
  if (!key) return false;
  if (whoAmISeenMemory.has(key)) return false;
  if (storeGet(stores.local, key) === '1') return false;
  if (storeGet(stores.session, key) === '1') return false;
  return true;
}

// Kart acilinca (kendiliginden ya da menuden) cagrilir: ucune birden yazilir, hangisi calisiyorsa o tutar
export function markWhoAmISeen(raw, stores = defaultStores()) {
  const me = raw && raw.me;
  const key = whoAmISeenKey(raw && raw.session && raw.session.id, me && me.id);
  if (!key) return false;
  whoAmISeenMemory.add(key);
  const local = storeSet(stores.local, key);
  const session = storeSet(stores.session, key);
  return local || session;
}

// Yalniz testler icin: sayfa bellegini bosaltir
export function resetWhoAmISeenMemory() {
  whoAmISeenMemory.clear();
}

function defaultStores() {
  let local = null;
  let session = null;
  try { local = globalThis.localStorage || null; } catch { local = null; }
  try { session = globalThis.sessionStorage || null; } catch { session = null; }
  return { local, session };
}

// GET /api/info (sunucu adi, adresler; gece 9 Kas sozlesmesi: buildId, setupKeyRequired). Basarisizsa null; sonuc
// sayfa boyunca saklanir, fresh ile yeniden sorulur.
let infoPromise = null;
export function fetchServerInfo({ fresh = false } = {}) {
  if (!infoPromise || fresh) {
    infoPromise = (async () => {
      try {
        const res = await fetch('/api/info', { headers: { Accept: 'application/json' }, cache: 'no-store' });
        if (!res.ok) return null;
        const data = await res.json();
        return data && typeof data === 'object' ? data : null;
      } catch { return null; }
    })();
  }
  return infoPromise;
}

// Oturum kapandiginda (authFailed) gosterilen iki dilli bildirim (gece duzeltme O-1). info.serverClosed: sunucu
// baglantiyi kendisi kapatti ve jeton artik gecersiz; en olasi neden ayni girisle baska sekmede ya da cihazda "Cikis
// yap". unsent: o anda gonderilemeyen yazim sayisi (kuyruk atilir; kullaniciya soylenir, sessiz kayip olmaz).
export function authClosedText(info, unsent = 0) {
  const closed = !!(info && typeof info === 'object' && info.serverClosed);
  const head = closed
    ? t('Bu girişten çıkış yapıldı (başka bir sekmede ya da cihazda olabilir). Giriş ekranına dönülüyor; harita olduğu gibi duruyor.',
      'This sign-in was signed out (perhaps in another tab or on another device). Returning to the start screen; the map is as you left it.')
    : t('Giriş süresi doldu. Giriş ekranına dönülüyor; harita olduğu gibi duruyor.', 'Your sign-in expired. Returning to the start screen; the map is as you left it.');
  return withUnsent(head, unsent);
}

function withUnsent(head, unsent) {
  const n = Math.max(0, Number(unsent) || 0);
  if (!n) return head;
  return `${head} ${t('Gönderilemeyen {n} değişiklik kaydedilmedi.', '{n} unsent change(s) were not saved.', { n })}`;
}

// Sunucu 'kicked' gonderince (cikis, profil silme, sifre degisikligi) bildirim metni. Bekleyen yazim varsa sayisi
// soylenir (son dogrulama D-1: cikis yolunda 'kicked' authFailed'den once geldigi icin kayip sessiz kaliyordu).
export function kickedText(info, unsent = 0) {
  const reason = info && info.reason ? t(info.reason, info.reasonEn || info.reason) : '';
  const head = reason ? t('Oturumunuz kapatıldı: {r}', 'Your session was closed: {r}', { r: reason }) : t('Oturumunuz kapatıldı', 'Your session was closed');
  return withUnsent(head, unsent);
}

// Giris ekranina donunce neden yazilsin (v24 duzeltme K11): yalniz bu sekmede, bir kez
const CLOSED_KEY = 'zorby.closed';
export function keepClosedReason(info) {
  try {
    const x = info && info.reason ? { reason: String(info.reason).slice(0, 300), reasonEn: String(info.reasonEn || info.reason).slice(0, 300) } : {};
    sessionStorage.setItem(CLOSED_KEY, JSON.stringify(x));
  } catch { /* gizli pencere */ }
}
export function takeClosedReason() {
  try {
    const raw = sessionStorage.getItem(CLOSED_KEY);
    sessionStorage.removeItem(CLOSED_KEY);
    const x = raw ? JSON.parse(raw) : null;
    return x && typeof x === 'object' ? x : null;
  } catch { return null; }
}

// v49 H-1: sunum sayfa yenilenince surer (yoksa projeksiyonda masanin gizli haritasi acilirdi). Yalniz bu sekmede ve bu komitede:
// hesap menusunden baslatilinca yazilir, sunumdan cikinca ve oturum kapaninca (api.js clearAuth) silinir. Yazdirmanin gecici
// sunumu (printmap.js) yazmaz.
export const PRESENTING_KEY = 'zorby.presenting';
export function keepPresenting(sessionId) {
  try { if (sessionId) sessionStorage.setItem(PRESENTING_KEY, sessionId); else sessionStorage.removeItem(PRESENTING_KEY); } catch { /* gizli pencere */ }
}
export function keptPresenting(sessionId) {
  try { return !!sessionId && sessionStorage.getItem(PRESENTING_KEY) === sessionId; } catch { return false; }
}

// Sunum kipinden cikinca odak nereye gider (gece duzeltme D-2)? Odak sunum cikis kutusundaysa ya da hicbir yerde
// degilse (BODY) sunumu acan ogeye; o oge sayfadan kalktiysa yedege (hesap menusu dugmesi). Kullanici odagi baska bir
// ogeye tasimissa null: yerinden oynatilmaz.
export function presentExitFocus({ active = null, body = null, exitBox = null, opener = null, fallback = null } = {}) {
  const inExit = !!(active && exitBox && typeof exitBox.contains === 'function' && exitBox.contains(active));
  if (active && active !== body && !inExit) return null;
  if (opener && opener.isConnected) return opener;
  return fallback && fallback.isConnected !== false ? fallback : null;
}

// ---------------------------------------------------------------- SPEC-v11 karar 8 (YT-1): taraf gozuyle bak kipi
// Kipte yalniz o tarafin gorecegi sekmeler kalir: yonetici sekmeleri (Taraflar, Savas, Gecmis) Kriz Masasina ve yalniz
// kendi gorunumundeyken aciktir. tab: { key, admin }.
export function leftTabAllowed(tab, { admin = false, viewing = false } = {}) {
  return !!tab && (!tab.admin || (!!admin && !viewing));
}

// Sekme kurallarinin baktigi goruntuleyici (inceleme M-10, KB-2): main.js bunu store'dan kurar. Burada durur ki
// "kipte yonetici sekmesi gizli ve acilamaz" davranisi kaynak metniyle degil testle sinansin.
// SPEC-v17 K-2: "baska goz" anlami isOtherEye (taraf gozu ve sunum); tur onizlemesinde Gecmis sekmesi acik kalir.
export function tabViewerOf(store) {
  if (!store) return { admin: false, viewing: false };
  const other = typeof store.isOtherEye === 'function' ? store.isOtherEye() : store.isViewingAs();
  return { admin: !!store.isAdmin(), viewing: !!other };
}

// Sol sekmelerin gorunen kumesi ve acik sekme. stored: tarayicida saklanan son sekme; remembered: kipe girerken acik
// olan yonetici sekmesi (kipten cikinca geri gelir; kullanici bu arada Gelismeler'e gectiyse orada kalir).
// Doner: { visible, active, remembered }.
export function resolveLeftTabs(tabs, { admin = false, viewing = false, stored = 'layers', remembered = null } = {}) {
  const list = Array.isArray(tabs) ? tabs : [];
  const opts = { admin, viewing };
  const visible = list.filter((tab) => leftTabAllowed(tab, opts));
  const has = (key) => visible.some((tab) => tab.key === key);
  let active = stored;
  let keep = remembered || null;
  if (viewing) {
    if (admin && list.some((tab) => tab.key === active && tab.admin)) keep = active;
  } else if (keep) {
    if (active === 'layers' && has(keep)) active = keep;
    keep = null;
  }
  if (!has(active)) active = 'layers';
  return { visible, active, remembered: keep };
}

// ---------------------------------------------------------------- SPEC-v11 karar 9 (YT-2): tek giris yuvasi
// Davet adresindeki (?code=) kod; yoksa ya da bicimi bozuksa bos metin. Giris kutusuyla ayni temizlik.
export function inviteCodeFromSearch(search) {
  let raw = '';
  try { raw = new URLSearchParams(String(search || '')).get('code') || ''; } catch { raw = ''; }
  const code = raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
  return code.length >= 4 ? code : '';
}

// Girisli tarayicida davet adresi acildi mi? Aciksa giris sorulmadan kayitli hesapla girilir; kullaniciya kim olarak
// girdigi soylenir. Doner: kod ya da bos metin (bilgi satiri cikmaz).
export function signedInInviteCode(search, auth) {
  if (!auth || typeof auth !== 'object' || !auth.token) return '';
  return inviteCodeFromSearch(search);
}

// "Baska hesapla gir": cikis yapildiktan sonra giris ekrani ayni kodla acilir
export function otherAccountUrl(pathname, code) {
  const path = String(pathname || '/') || '/';
  const c = inviteCodeFromSearch(`?code=${encodeURIComponent(String(code || ''))}`);
  return c ? `${path}?code=${c}` : path;
}
