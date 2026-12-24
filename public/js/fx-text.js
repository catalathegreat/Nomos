// Zorby Map: kurgusal Model BM kriz haritasi. Kur ve tutar yazimi (SPEC-v44 3.4 ile fx-panel.js'ten ayrildi; kurallar SPEC-v39 7.6): kuru oku,
// "1 $ = 50 ₺", "≈ $300 Mr", degisim yuzdesi, borc yukunun kura tepkisi. Para listesi ve kur modulu (shared/currencies.js,
// shared/fx.js) dinamik yuklenir; yuklenene kadar kod yazilir. Saf arayuz yardimcilari, zararsiz kod.
import { store } from './store.js';
import { t } from '/shared/i18n.js';
import * as M from './gov-model.js';
import { baseNamesOf } from './gov-names.js';

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const num = (v) => typeof v === 'number' && Number.isFinite(v);
export const CODE_RE = /^[A-Z]{3}$/;
export const BASE = 'USD';

// ---------------------------------------------------------------- para listesi ve kur modulu (dinamik)

export let CUR = null; // shared/currencies.js
export let FXM = null; // shared/fx.js
let libAsk = null;

export function loadFxLib() {
  if (CUR && FXM) return Promise.resolve(true);
  if (!libAsk) {
    // SPEC-v39 7.8 (inceleme A2): bag motoru da gelir ve istemcinin filterStateFor'una verilir (shared/visibility.js linkGovViews);
    // sunum kipi, "gozuyle bak" ve kayit noktasi onizlemesi bagli kartlari sunucuyla ayni kuralla (etkin deger, delegasyonda Neden?)
    // kurar. Gorunum o anda baskasinin gozuyle kuruluyorsa yeniden kurulur.
    // Delegenin kartlari sunucudan etkin degerle gelir: bag motoru ona inmez (SPEC-v44 3.4; ulke penceresi kendi ister)
    const desk = !store.raw.me || store.isAdmin();
    libAsk = Promise.all([import('/shared/currencies.js'), import('/shared/fx.js'), ...(desk ? [import('/shared/econ-link.js'), import('/shared/visibility.js')] : [])])
      .then(([c, f, l, v]) => {
        CUR = c; FXM = f;
        M.setCurrencyTable(c); // para simgesi tek yerden (gov-model currencyUnit, withUnit)
        if (!desk) { store.emit('fxLib'); return true; }
        l.linkCountryNames(baseNamesOf); // SPEC-v41 1: taraf adi ile ulke adi eslesmesi
        v.linkGovViews(l.econView, l.worldInputs);
        M.setLinkView(l.econView, l.worldInputs); // ozet ve kenar panelinin aylik neti (SPEC-v39 4.5)
        if (store.isViewingAs()) { store.version++; store.emit('change', { full: true }); }
        store.emit('fxLib');
        return true;
      })
      .catch(() => { libAsk = null; return false; });
  }
  return libAsk;
}
export const fxLibReady = () => !!(CUR && FXM);

// ---------------------------------------------------------------- saf okuma

const nf = (opts) => new Intl.NumberFormat(M.LOCALE, opts);
export const codeOf = (c) => (typeof c === 'string' ? c.trim() : '');

// Komite geneli kur tablosu (settings.fx; herkese acik). Gorunum: onizlemede kayit noktasinin tablosu.
export function fxNow() {
  const v = store.view();
  const st = v && v.session && v.session.settings;
  return st && isObj(st.fx) ? st.fx : null;
}

// 1 USD kac birim; USD 1; kur yoksa null
export function rateOf(fx, code) {
  if (code === BASE) return 1;
  const e = isObj(fx) && isObj(fx.rates) ? fx.rates[code] : null;
  return isObj(e) && num(e.perUsd) && e.perUsd > 0 ? e.perUsd : null;
}
export const customOf = (fx, code) => (isObj(fx) && Array.isArray(fx.custom) ? fx.custom.find((c) => isObj(c) && c.code === code) || null : null);
export const listedOf = (code) => (CUR && CODE_RE.test(code) ? CUR.currencyByCode(code) : null);

// Para birimi kodu mu (gomulu liste, kurgusal para ya da kuru olan kod); eski serbest ad degil
export function isFxCode(code, fx) {
  const c = codeOf(code);
  return CODE_RE.test(c) && (c === BASE || rateOf(fx, c) !== null || !!customOf(fx, c) || !!listedOf(c));
}

// Kisa birim: simge, yoksa kod, eski serbest ad oldugu gibi (gov-model currencyUnit: tek kural)
export function currencyLabel(code, fx = null) {
  return M.currencyUnit(code, fx);
}

export function currencyName(code, fx = null) {
  const c = codeOf(code);
  const cu = customOf(fx, c);
  if (cu) return t(cu.name || c, cu.nameEn || cu.name || c);
  const rec = listedOf(c);
  return rec ? t(rec.name, rec.nameEn || rec.name) : '';
}

// Birimli tutarlarin hepsi gov-model'in yazimiyla (simgenin yeri tek kuralda: withUnit). Burada yalniz kod simgeye cevrilir.
// Buyuk tutar kisa ("₺12 Mn"); simge yoksa kod ya da eski ad sonda. Metin degeri aynen.
export function moneyLabel(v, code = '', fx = null) {
  return M.moneyText(v, M.currencyUnit(code, fx));
}

// Isaretli tutar: "+₺1.200", "-$300" (aylik net ve hareket satiri)
export function signedLabel(v, code = '', fx = null) {
  return M.signedText(v, M.currencyUnit(code, fx));
}

// Kisa tutar (bildirim ve "≈ $" satiri): bir milyondan itibaren kisaltilir ("₺25.000", "$1,2 Mn")
export function shortMoney(v, code = '', fx = null, { signed = false } = {}) {
  if (!num(v)) return '';
  return M.withUnit(`${v < 0 ? '-' : signed && v > 0 ? '+' : ''}${M.amountText(Math.abs(v))}`, M.currencyUnit(code, fx));
}

// Tam tutar (cevirici): binlik ayiricili, en cok 2 ondalik
export function exactLabel(v, code, fx) {
  if (!num(v)) return '';
  const s = nf({ maximumFractionDigits: Math.abs(v) >= 100 ? 0 : 4 }).format(Math.abs(v));
  return M.withUnit(`${v < 0 ? '-' : ''}${s}`, M.currencyUnit(code, fx));
}

// a birim A -> B; kur yoksa null
export function convert(a, from, to, fx) {
  if (!num(a)) return null;
  const f = codeOf(from);
  const tt = codeOf(to);
  if (!f || !tt) return null;
  if (f === tt) return a;
  const ra = rateOf(fx, f);
  const rb = rateOf(fx, tt);
  return ra === null || rb === null ? null : (a * rb) / ra;
}

export function toUsd(v, code, fx) {
  const c = codeOf(code);
  if (!num(v) || !c) return null;
  return convert(v, c, BASE, fx);
}

// "≈ $300 B": kartin parasi USD degil ve kur varsa; yoksa ''
export function usdHint(v, code, fx) {
  const c = codeOf(code);
  if (c === BASE) return '';
  const u = toUsd(v, c, fx);
  return u === null ? '' : `≈ ${shortMoney(u, BASE, fx)}`;
}

// Kur sayisi: 1000 ve ustu tam, alti 4 anlamli basamak ("50", "1,087", "0,0182", "1.374.100")
export function rateNum(v) {
  if (!num(v)) return '';
  return v >= 1000 ? nf({ maximumFractionDigits: 0 }).format(v) : nf({ maximumSignificantDigits: 4 }).format(v);
}

// "1 $ = 50 ₺" ya da "1 € = 1,087 $": sayi 1'den buyuk kalacak yon (7.6). USD ve kursuz para ''.
export function rateText(code, fx, p = rateOf(fx, code)) {
  const c = codeOf(code);
  if (!c || c === BASE || !num(p) || !(p > 0)) return '';
  const usd = currencyLabel(BASE, fx);
  const lab = currencyLabel(c, fx);
  return p >= 1 ? `1 ${usd} = ${rateNum(p)} ${lab}` : `1 ${lab} = ${rateNum(1 / p)} ${usd}`;
}
// Ters yon: "1 ₺ = 0,02 $"
export function inverseText(code, fx, p = rateOf(fx, code)) {
  const c = codeOf(code);
  if (!c || c === BASE || !num(p) || !(p > 0)) return '';
  const usd = currencyLabel(BASE, fx);
  const lab = currencyLabel(c, fx);
  return p >= 1 ? `1 ${lab} = ${rateNum(1 / p)} ${usd}` : `1 ${usd} = ${rateNum(p)} ${lab}`;
}

// Paranin degerindeki son degisim % (was'a gore; eksi = deger kaybi). Onceki kur yoksa null.
export function valueChange(fx, code) {
  const e = isObj(fx) && isObj(fx.rates) ? fx.rates[code] : null;
  const p = rateOf(fx, code);
  if (!isObj(e) || p === null || !num(e.was) || !(e.was > 0) || e.was === p) return null;
  return Math.round((e.was / p - 1) * 100 * 1e6) / 1e6;
}
// Iki kurun arasindaki deger degisimi % (b: once, a: sonra)
export const changeBetween = (b, a) => Math.round((b / a - 1) * 100 * 1e6) / 1e6;

// Arka arkaya iki sok tek sok: (1 + a)(1 + b) - 1
export function mergeShock(a, b) {
  return Math.round(((1 + a / 100) * (1 + b / 100) - 1) * 100 * 1e9) / 1e9;
}

// Yuzde yazimi: "%20", "+%25", "-%11,1"
export function pctText(v, { signed = false } = {}) {
  if (!num(v)) return '';
  const s = nf({ maximumFractionDigits: 1 }).format(Math.abs(v));
  const sign = v < 0 ? '-' : signed && v > 0 ? '+' : '';
  return `${sign}${t('%{n}', '{n}%', { n: s })}`;
}

// Dis borc yuku etkisi (6.4, 7.6): kartin parasindan farkli paradaki kalemlerin yerel karsiligi iki tabloda. Doner
// [{ owner, before, after, pct }] buyuk etki once; kursuz kalem ve %0,05'ten kucuk etki yok.
export function debtImpact(govs, fx0, fx1) {
  const out = [];
  for (const [owner, card] of Object.entries(isObj(govs) ? govs : {})) {
    if (!isObj(card) || !Array.isArray(card.loans) || !card.loans.length) continue;
    const c = codeOf(card.currency);
    if (!CODE_RE.test(c)) continue;
    let a = 0;
    let b = 0;
    let any = false;
    for (const l of card.loans) {
      if (!isObj(l) || l.cur === c || !num(l.amount)) continue;
      const x = convert(l.amount, l.cur, c, fx0);
      const y = convert(l.amount, l.cur, c, fx1);
      if (x === null || y === null) continue;
      a += x;
      b += y;
      any = true;
    }
    if (!any || !(a > 0)) continue;
    const pct = (b / a - 1) * 100;
    if (Math.abs(pct) < 0.05) continue;
    out.push({ owner, before: a, after: b, pct });
  }
  return out.sort((x, y) => Math.abs(y.pct) - Math.abs(x.pct));
}
