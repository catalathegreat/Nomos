// Iki dil kurali: Zorby Map'te kullaniciya gorunen HER metin hem Turkce hem Ingilizce vardir.
// Kod icinde metinler cift olarak yazilir: t('Katman ekle', 'Add layer').
// Sunucu da ayni modulu kullanir: hatalar bilingualError(tr, en) ile iki dilli uretilir.

export const LANGS = ['tr', 'en'];
const LANG_KEY = 'zorby.lang';

function detectLang() {
  try {
    const saved = globalThis.localStorage && globalThis.localStorage.getItem(LANG_KEY);
    if (LANGS.includes(saved)) return saved;
  } catch { /* depo kapali */ }
  const nav = globalThis.navigator && (globalThis.navigator.language || '');
  return /^tr/i.test(nav) ? 'tr' : 'en';
}

let current = detectLang();

export function getLang() {
  return current;
}

// Dil degisince sayfa yeniden yuklenir; moduller init'i bir kez calistirdigi icin bu en guvenli yol.
export function setLang(lang, { reload = true } = {}) {
  if (!LANGS.includes(lang)) return;
  const was = savedLang();
  saveLang(lang);
  if (reload && globalThis.location) {
    // v49 T-6: bu sayfa eski dilinde kalir (yeni dil depodan okunur). Kaydedilmemis is varken tarayicinin "sayfadan cikilsin mi" sorusuna
    // hayir denirse sayfa yasar; ekran yari Turkce yari Ingilizce kalmasin
    keepIfCancelled(was);
    // 1. gecis U-5: yenileme basladi; inen dosyalarin iptali hata diye basilmasin (public/js/leaving.js)
    try { globalThis.__zorbyLeaving = true; } catch { /* salt okunur global */ }
    // Firefox, bir kez hayir denen sayfada reload()'u bir daha calistirmaz (dugme olu kalirdi): ayni adrese gezinilir. Parcasiz adres her zaman yukler
    const at = globalThis.location;
    if (cancelled && typeof at.replace === 'function') at.replace(`${at.pathname}${at.search}`); else at.reload();
    return;
  }
  current = lang;
  if (globalThis.document) globalThis.document.documentElement.lang = lang;
}

let cancelled = false; // bu sayfada yenileme bir kez geri cevrildi
function savedLang() {
  try { return globalThis.localStorage ? globalThis.localStorage.getItem(LANG_KEY) : null; } catch { return null; }
}
function saveLang(lang) {
  try {
    const box = globalThis.localStorage;
    if (box) { if (lang === null) box.removeItem(LANG_KEY); else box.setItem(LANG_KEY, lang); }
  } catch { /* depo kapali */ }
}
// Soru sorulduysa ve sayfa hala kullaniliyorsa (ilk dokunus ya da tus) yenileme iptal edilmistir: depodaki dil ve cikis isareti geri alinir.
// Suresi olan bir zamanlayici olmaz: yavas agda onaylanan yenileme saniyelerce surebilir
function keepIfCancelled(was) {
  if (typeof globalThis.addEventListener !== 'function') return;
  const on = (type, fn) => globalThis.addEventListener(type, fn, { once: true, capture: true });
  globalThis.addEventListener('beforeunload', (e) => {
    if (!e || !(e.defaultPrevented || (typeof e.returnValue === 'string' && e.returnValue))) return; // soru cikmaz
    let done = false;
    const undo = () => {
      if (done) return;
      done = true;
      cancelled = true;
      saveLang(was);
      try { globalThis.__zorbyLeaving = false; } catch { /* salt okunur global */ }
    };
    on('pointerdown', undo);
    on('keydown', undo);
  }, { once: true });
}

// t('Türkçe', 'English') -> etkin dildeki metin. {ad} yer tutuculari vars ile doldurulur.
export function t(tr, en, vars) {
  let s = current === 'en' ? (en ?? tr) : (tr ?? en);
  if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
  return s;
}

// fn'i verilen dilde bir kez calistirir (es zamanli), sonra ekranin dilini geri koyar: bulten taslagi iki dilde yazilirken ad ve cumle ayni
// yoldan kurulur. Depoya ve sayfanin dil ozniteligine dokunmaz.
export function inLang(lang, fn) {
  const was = current;
  current = LANGS.includes(lang) ? lang : was;
  try { return fn(); } finally { current = was; }
}

// Iki dilli alan ciftinden etkin dildekini sec, bossa digerine dus.
// pick(item, 'title') -> item.title (tr) / item.titleEn (en)
export function pick(obj, field) {
  if (!obj) return '';
  const tr = obj[field] || '';
  const en = obj[field + 'En'] || '';
  return current === 'en' ? (en || tr) : (tr || en);
}

// Harita etiketleri icin buyuk harf. Kullanicinin yazdigi ad cevrilmez (tek kutu), bu yuzden buyutme kurali
// arayuz diline degil metnin kendisine bakar: Turkce harf varsa Turkce kural (i -> İ), yoksa verilen yerel ayar.
// (v4 dogrulama Y2: EN arayuzde "Büyük Suriye" -> "BÜYÜK SURIYE" oluyordu.)
const TR_LETTERS = /[çğıöşüÇĞİÖŞÜ]/;
export function upperLabel(text, fallbackLocale) {
  const s = String(text || '');
  const locale = TR_LETTERS.test(s) ? 'tr' : (fallbackLocale || (current === 'en' ? 'en' : 'tr'));
  return s.toLocaleUpperCase(locale);
}

// Sabit tablolardaki { label, labelEn } kayitlari icin
export function label(entry) {
  if (!entry) return '';
  return current === 'en' ? (entry.labelEn || entry.label) : (entry.label || entry.labelEn);
}

// Sunucu ve sema dogrulamasi icin iki dilli hata
export function bilingualError(tr, en, code) {
  const e = new Error(tr);
  e.messageEn = en;
  if (code) e.code = code;
  return e;
}

// Ag uzerinden gelen hata govdesi { error, errorEn } -> etkin dildeki mesaj
export function errorText(body, fallbackTr = 'Bilinmeyen hata', fallbackEn = 'Unknown error') {
  if (!body) return t(fallbackTr, fallbackEn);
  return t(body.error || fallbackTr, body.errorEn || body.error || fallbackEn);
}

if (globalThis.document) globalThis.document.documentElement.lang = current;
