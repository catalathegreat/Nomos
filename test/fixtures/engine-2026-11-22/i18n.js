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
  current = lang;
  try { globalThis.localStorage && globalThis.localStorage.setItem(LANG_KEY, lang); } catch { /* depo kapali */ }
  if (globalThis.document) globalThis.document.documentElement.lang = lang;
  if (reload && globalThis.location) {
    // 1. gecis U-5: yenileme basladi; inen dosyalarin iptali hata diye basilmasin (public/js/leaving.js)
    try { globalThis.__zorbyLeaving = true; } catch { /* salt okunur global */ }
    globalThis.location.reload();
  }
}

// t('Türkçe', 'English') -> etkin dildeki metin. {ad} yer tutuculari vars ile doldurulur.
export function t(tr, en, vars) {
  let s = current === 'en' ? (en ?? tr) : (tr ?? en);
  if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
  return s;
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
