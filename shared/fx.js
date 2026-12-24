// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Kur tablosu (docs/SPEC-v39.md 2.1, 2.3, 4.7, 5.1).
// settings.fx komite geneli, herkese acik, USD tabanli: rates.KOD.perUsd = "1 USD kac birim". Butun kurlar komitenin kurgusudur.
// Saf modul: DOM, ag ve disk bilmez; sunucu (normalizeSettings, fx:update, kasa islemesi) ve istemci (gosterim) ayni kodu kullanir.
// Hesaplanan her sey (capraz kur, sok referansinin sonumu, deger kaybi) tabloya yazilmaz; tabloyu Kriz Masasi yazar, oyun tarihi
// ilerleyince ay baslarinda enflasyon farki da yazar (driftRates, SPEC-v40 E-08).
import { currencyByCode, currenciesOfCountry, seedRate } from './currencies.js';

export const FX_BASE = 'USD';
export const FX_RATE_MIN = 1e-6;
export const FX_RATE_MAX = 1e9;
export const FX_SIG_DIGITS = 6;
export const FX_RATES_MAX = 200;
export const FX_CUSTOM_MAX = 40;
export const FX_BYTES_MAX = 16 * 1024;
export const FX_NAME_MAX = 40;
export const FX_SYMBOL_MAX = 4;
export const FX_HALF_LIFE_DAYS = 180; // kur soku referansi 180 gunde yariya iner (2.3.1)
export const FX_DEP_MIN = -100;
export const FX_DEP_MAX = 90;
export const USD_INFLATION = 2; // dolarin yillik enflasyonu (%); ABD'nin bagli ekonomisi varsa onunki okunur (SPEC-v40 E-08)

const CODE_RE = /^[A-Z]{3}$/;
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

// Gomulu listede (shared/currencies.js) tam eslesen kod mu
export const isListedCode = (code) => typeof code === 'string' && CODE_RE.test(code) && !!currencyByCode(code);

// 6 anlamli basamak; sinir disi ya da sayi olmayan null
export function cleanRate(v) {
  if (typeof v !== 'number' || !Number.isFinite(v)) return null;
  const r = Number(v.toPrecision(FX_SIG_DIGITS));
  return r >= FX_RATE_MIN && r <= FX_RATE_MAX ? r : null;
}

// ---------------------------------------------------------------- takvim (shared/schema.js normalizeGameDate kurali)

function dayNumber(d) {
  if (typeof d !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d);
  if (!m) return null;
  const [y, mo, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (y < 1 || mo < 1 || mo > 12 || day < 1 || day > 31) return null;
  const dt = new Date(Date.UTC(2000, mo - 1, day));
  dt.setUTCFullYear(y);
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== day) return null;
  return Math.round(dt.getTime() / 86400000);
}
const isDate = (d) => dayNumber(d) !== null;
// Sokun gunu ay ay ve kart kart yeniden sorulur: son okunan gun saklanir
let seenDay = { d: null, n: null };
function dayOnce(d) {
  if (seenDay.d !== d) seenDay = { d, n: dayNumber(d) };
  return seenDay.n;
}

// ---------------------------------------------------------------- normalize

function cleanText(v, max) {
  return typeof v === 'string' ? v.trim().slice(0, max).trim() : '';
}

function utf8Bytes(s) {
  if (!/[^\x00-\x7f]/.test(s)) return s.length; // eslint-disable-line no-control-regex
  let n = 0;
  for (const ch of s) {
    const c = ch.codePointAt(0);
    n += c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4;
  }
  return n;
}

function normalizeCustom(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  const seen = new Set();
  for (const c of raw) {
    if (out.length >= FX_CUSTOM_MAX) break;
    if (!isObj(c) || typeof c.code !== 'string' || !CODE_RE.test(c.code)) continue;
    if (seen.has(c.code) || isListedCode(c.code)) continue; // kurgusal kod gomulu listeyle cakisamaz
    const name = cleanText(c.name, FX_NAME_MAX);
    if (!name) continue;
    const rec = { code: c.code, name };
    const nameEn = cleanText(c.nameEn, FX_NAME_MAX);
    if (nameEn) rec.nameEn = nameEn;
    const symbol = cleanText(c.symbol, FX_SYMBOL_MAX * 2);
    const sym = [...symbol].slice(0, FX_SYMBOL_MAX).join('').trim();
    if (sym) rec.symbol = sym;
    seen.add(c.code);
    out.push(rec);
  }
  return out;
}

function normalizeRateEntry(e) {
  if (!isObj(e)) return null;
  const perUsd = cleanRate(e.perUsd);
  if (perUsd === null) return null;
  const out = { perUsd };
  const ref = cleanRate(e.ref);
  if (ref !== null) out.ref = ref;
  if (ref !== null && isDate(e.refAt)) out.refAt = e.refAt;
  const was = cleanRate(e.was);
  if (was !== null) out.was = was;
  // SPEC-v40 E-08: son degisim enflasyon farkiyla kendiliginden oldu (kaymanin islendigi ay basi)
  if (isDate(e.drift)) out.drift = e.drift;
  // SPEC-v49: paranin ilk para krizinden onceki degeri, fiyatlarla birlikte kayar (krizlerin toplam kaybinin olcusu, shared/crises-plan.js)
  const par = cleanRate(e.par);
  if (par !== null) out.par = par;
  return out;
}

// settings.fx -> normalize kopya ya da null (bos tablo yazilmaz). Anahtar sirasi: rates (kod alfabetik), custom. USD yazilmaz;
// gomulu listede ya da custom'da olmayan kod duser; en cok 200 kod, 40 kurgusal para, toplam 16 KB (asan sondan duser).
export function normalizeFx(raw) {
  if (!isObj(raw)) return null;
  const custom = normalizeCustom(raw.custom);
  const customCodes = new Set(custom.map((c) => c.code));
  const rates = {};
  if (isObj(raw.rates)) {
    const codes = Object.keys(raw.rates)
      .filter((k) => CODE_RE.test(k) && k !== FX_BASE && (isListedCode(k) || customCodes.has(k)))
      .sort();
    let n = 0;
    for (const k of codes) {
      if (n >= FX_RATES_MAX) break;
      const e = normalizeRateEntry(raw.rates[k]);
      if (!e) continue;
      rates[k] = e;
      n++;
    }
  }
  // SPEC-v40 5 (S-1, S-3): auto = masanin kur tahtasina elle eklemedigi, bir kartla (para secimi, borc, Excel) acilan satirlarin kodlari.
  // Kimse kullanmiyorken izleyiciye gitmezler (shared/visibility.js fxForViewer). Satiri kalmayan kod duser; bossa alan yok.
  const marked = Array.isArray(raw.auto) ? [...new Set(raw.auto.filter((c) => typeof c === 'string'))].sort() : [];
  const build = () => {
    const out = {};
    if (Object.keys(rates).length) out.rates = rates;
    if (custom.length) out.custom = custom;
    return out;
  };
  let out = build();
  // 16 KB tavani: once kurlarin sondan, sonra kurgusal paralarin sondan dusurulmesi
  while (utf8Bytes(JSON.stringify(out)) > FX_BYTES_MAX) {
    const keys = Object.keys(rates);
    if (keys.length) delete rates[keys[keys.length - 1]];
    else if (custom.length) custom.pop();
    else break;
    out = build();
  }
  // isaretler tavana sayilmaz (en cok 240 kod): dolu bir tabloda isaret koymak satir dusurmesin
  const auto = marked.filter((c) => hasOwn(rates, c) || custom.some((x) => x.code === c));
  if (auto.length) out.auto = auto;
  return Object.keys(out).length ? out : null;
}

// ---------------------------------------------------------------- okuma

// Kurgusal para kaydi ya da null
export function customOf(fx, code) {
  if (!isObj(fx) || !Array.isArray(fx.custom)) return null;
  return fx.custom.find((c) => isObj(c) && c.code === code) || null;
}

// 1 USD kac birim; USD her zaman 1; kur yoksa null ("kur yok")
export function perUsd(fx, code) {
  if (code === FX_BASE) return 1;
  if (typeof code !== 'string' || !isObj(fx) || !isObj(fx.rates)) return null;
  const e = fx.rates[code];
  if (!isObj(e)) return null;
  const v = e.perUsd;
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null;
}

// Sahip ulkenin onerilen parasi: kuru ya da baslangic kuru olan ilk para (yoksa ilk para); devlet ogesinde null
export function suggestedCurrency(ownerIso3, fx = null) {
  const list = currenciesOfCountry(ownerIso3);
  return list.find((c) => perUsd(fx, c.code) !== null || seedRate(c.code) !== null) || list[0] || null;
}

// Kartin para birimi (2.1). { kind: 'none' } | { kind: 'iso', code, perUsd } | { kind: 'custom', code, perUsd, rec } |
// { kind: 'legacy', name }. perUsd kur yoksa null.
export function currencyInfo(card, fx) {
  const raw = card && typeof card.currency === 'string' ? card.currency.trim() : '';
  if (!raw) return { kind: 'none' };
  if (isListedCode(raw)) return { kind: 'iso', code: raw, perUsd: perUsd(fx, raw) };
  const rec = CODE_RE.test(raw) ? customOf(fx, raw) : null;
  if (rec) return { kind: 'custom', code: raw, perUsd: perUsd(fx, raw), rec };
  return { kind: 'legacy', name: raw };
}

// Kartin kod olarak parasi (iso ya da custom) ya da null
export function cardCurrencyCode(card, fx) {
  const info = currencyInfo(card, fx);
  return info.kind === 'iso' || info.kind === 'custom' ? info.code : null;
}

// a birim A -> B. Ayni para kursuz da cevrilir; kurlardan biri yoksa ya da a sayi degilse null.
export function conv(a, from, to, fx) {
  if (typeof a !== 'number' || !Number.isFinite(a)) return null;
  if (typeof from !== 'string' || typeof to !== 'string' || !from || !to) return null;
  if (from === to) return a;
  const ra = perUsd(fx, from);
  const rb = perUsd(fx, to);
  if (ra === null || rb === null) return null;
  return (a * rb) / ra;
}

// Paranin ondalik basamagi (en kucuk birimi): gomulu listenin minor'u (JPY 0, KWD 3); kurgusal ve bilinmeyen parada 2
export function minorOf(code) {
  const rec = typeof code === 'string' ? currencyByCode(code) : null;
  return rec && Number.isInteger(rec.minor) && rec.minor >= 0 ? rec.minor : 2;
}

// Kismi odemeden sonra kalan borc: paranin ondaligina yuvarlanir (kayan nokta artigi karta yazilmasin); en kucuk birimin yarisinin
// altinda kalan 0'dir (kalem kapanir). Cok buyuk borcta sayinin kendi cozunurlugunun altindaki artik da 0 sayilir.
export function loanRest(amount, paid, code) {
  const rest = amount - paid;
  if (!(rest > amount * Number.EPSILON * 4)) return 0;
  return Number(rest.toFixed(minorOf(code)));
}

// "1 A = x B" (x = conv(1, A, B)) ya da null
export const pairRate = (fx, a, b) => conv(1, a, b, fx);

// Kur soku referansinin bugunku degeri (2.3.1): w = 0,5^(gun/180), refEtkin = ref^w x perUsd^(1-w). ref yoksa perUsd; refAt ya da
// oyun tarihi yoksa gun 0 (sonum yok). USD 1; kur yoksa null.
export function refEffective(fx, code, gameDate) {
  if (code === FX_BASE) return 1;
  const p = perUsd(fx, code);
  if (p === null) return null;
  const e = fx.rates[code];
  const ref = typeof e.ref === 'number' && Number.isFinite(e.ref) && e.ref > 0 ? e.ref : p;
  if (ref === p) return p;
  const a = dayNumber(e.refAt);
  const b = dayNumber(gameDate);
  const days = a !== null && b !== null ? Math.max(0, b - a) : 0;
  const w = 0.5 ** (days / FX_HALF_LIFE_DAYS);
  if (w === 1) return ref;
  return ref ** w * p ** (1 - w);
}

// Deger kaybi % (eksi = deger kazanci): kirp((1 - refEtkin / perUsd) x 100, -100, 90). USD ya da kur yoksa 0.
export function depreciation(fx, code, gameDate) {
  return depAtDay(shockOf(fx, code), dayNumber(gameDate));
}

// Sok durumu (zaman katmani her ay yeniden okumasin): { p, ref, refDay } ya da null (USD ya da kur yok)
export function shockOf(fx, code) {
  if (!code || code === FX_BASE) return null;
  const p = perUsd(fx, code);
  if (p === null) return null;
  const e = fx.rates[code];
  const ref = typeof e.ref === 'number' && Number.isFinite(e.ref) && e.ref > 0 ? e.ref : p;
  return { p, ref, refDay: ref === p ? null : dayOnce(e.refAt) };
}
export const fxDay = dayNumber; // oyun tarihinin gun numarasi ya da null
// Gun numarasi verilen gunde deger kaybi (depreciation ile ayni hesap). day: oyun tarihinin gun numarasi ya da null.
export function depAtDay(s, day) {
  if (!s) return 0;
  let r = s.p;
  if (s.ref !== s.p) {
    const days = s.refDay !== null && day !== null ? Math.max(0, day - s.refDay) : 0;
    const w = 0.5 ** (days / FX_HALF_LIFE_DAYS);
    r = w === 1 ? s.ref : s.ref ** w * s.p ** (1 - w);
  }
  // milyarda bire yuvarlama: kayan nokta gurultusu (19,999999999999996) dokumde gorunmesin (|d| <= 100)
  const d = Math.round((1 - r / s.p) * 1e11) / 1e9;
  return Number.isFinite(d) ? clamp(Math.abs(d) < 1e-9 ? 0 : d, FX_DEP_MIN, FX_DEP_MAX) : 0;
}

// ---------------------------------------------------------------- yazim (yeni nesne doner, girdi degismez)

function cloneFx(fx) {
  const out = {};
  if (isObj(fx) && isObj(fx.rates)) {
    out.rates = {};
    for (const [k, e] of Object.entries(fx.rates)) out.rates[k] = isObj(e) ? { ...e } : e;
  }
  if (isObj(fx) && Array.isArray(fx.custom)) out.custom = fx.custom.map((c) => (isObj(c) ? { ...c } : c));
  if (isObj(fx) && Array.isArray(fx.auto)) out.auto = [...fx.auto];
  return out;
}

// SPEC-v40 5: verilen kodlarin satirini "kartla acildi" diye isaretler (normalizeFx auto)
export function markAutoRows(fx, codes) {
  return normalizeFx({ ...(fx || {}), auto: [...(isObj(fx) && Array.isArray(fx.auto) ? fx.auto : []), ...codes] });
}

// Kur SOKU (4.7, 2.3.1; karar K-B: yalniz applyShock bu yoldan yazar). Eski kur varsa once eski kurla refEtkin hesaplanir, ref = refEtkin, refAt = oyun tarihi, was = eski
// perUsd; sonra perUsd = yeni. Ilk kez yazilan kod { perUsd } olur. USD, gecersiz kur ya da gecersiz kod: null. Sonuc normalizeFx'ten
// gecer (6 anlamli basamak, siralama); bossa null.
export function setRate(fx, code, value, gameDate) {
  if (typeof code !== 'string' || !CODE_RE.test(code) || code === FX_BASE) return null;
  const next = cleanRate(value);
  if (next === null) return null;
  const out = cloneFx(fx);
  if (!out.rates) out.rates = {};
  const old = perUsd(fx, code);
  if (old === null) {
    out.rates[code] = { perUsd: next };
  } else {
    const e = { perUsd: next };
    const ref = cleanRate(refEffective(fx, code, gameDate));
    if (ref !== null) {
      e.ref = ref;
      if (isDate(gameDate)) e.refAt = gameDate;
    }
    e.was = old;
    if (fx.rates[code].par !== undefined) e.par = fx.rates[code].par;
    out.rates[code] = e;
  }
  return normalizeFx(out);
}
// Para krizinin soku (SPEC-v49): ilkinde paranin o gunku gercek degeri not edilir
export function applyCrisis(fx, code, pct, gameDate) {
  const par = fx && fx.rates && fx.rates[code] && cleanRate(fx.rates[code].par) !== null ? fx.rates[code].par : cleanRate(refEffective(fx, code, gameDate));
  const next = applyShock(fx, code, pct, gameDate);
  return next && par !== null ? normalizeFx({ ...next, rates: { ...next.rates, [code]: { ...next.rates[code], par } } }) : next;
}
// Krizlerin basindan beri paranin gercek (fiyatlardan arinmis) degerinden kalan pay: 1 hic kriz yok ya da toparlandi
export function realLeft(fx, code) {
  const p = perUsd(fx, code);
  const par = p === null || code === FX_BASE ? null : cleanRate(fx.rates[code].par);
  return par === null ? 1 : Math.min(1, par / p);
}

// SPEC-v39 karar K-B: kur AYARI (kalibrasyon). "Kuru belirle" (fx:update rates) ve cift ayari (pair) kuru dogrudan belirler; sok
// referansi da yeni degere cekilir (ref = perUsd, refAt = oyun tarihi), ekonomiye sok (B3-B5) yansimaz. Sonmekte olan eski sok da
// biter. was (son degisimden onceki kur) gosterim icin yazilir. Ilk kez yazilan kod { perUsd } olur. Borc yuku (B1, B2) her
// durumda guncel kurla hesaplanir. USD, gecersiz kur ya da gecersiz kod: null. Sonuc normalizeFx'ten gecer.
export function calibrateRate(fx, code, value, gameDate) {
  if (typeof code !== 'string' || !CODE_RE.test(code) || code === FX_BASE) return null;
  const next = cleanRate(value);
  if (next === null) return null;
  const out = cloneFx(fx);
  if (!out.rates) out.rates = {};
  const old = perUsd(fx, code);
  if (old === null) out.rates[code] = { perUsd: next };
  else {
    const e = { perUsd: next, ref: next };
    if (isDate(gameDate)) e.refAt = gameDate;
    e.was = old;
    out.rates[code] = e;
  }
  return normalizeFx(out);
}

// Kur satirini sil (fx:update rates.KOD = null). Doner: yeni tablo ya da null (bos).
export function removeRate(fx, code) {
  const out = cloneFx(fx);
  if (out.rates) delete out.rates[code];
  return normalizeFx(out);
}

// Sok "v %" (eksi = deger kaybi): perUsd / (1 + v/100). Saf sayi; gecersizse null.
export function shockedRate(p, pct) {
  if (typeof p !== 'number' || !(p > 0) || typeof pct !== 'number' || !Number.isFinite(pct) || pct <= -100) return null;
  return cleanRate(p / (1 + pct / 100));
}

// Sok uygula: USD satirinda sok yok (taban); kur yoksa null.
export function applyShock(fx, code, pct, gameDate) {
  if (code === FX_BASE) return null;
  const p = perUsd(fx, code);
  if (p === null) return null;
  const next = shockedRate(p, pct);
  return next === null ? null : setRate(fx, code, next, gameDate);
}

// "Yeni denge" (fx.ref.<KOD>): ref = perUsd (sok payi sifirlanir), refAt = oyun tarihi. Kur yoksa null.
export function rebaseRef(fx, code, gameDate) {
  const p = perUsd(fx, code);
  if (code === FX_BASE || p === null) return null;
  const out = cloneFx(fx);
  const e = { perUsd: out.rates[code].perUsd, ref: p };
  if (isDate(gameDate)) e.refAt = gameDate;
  if (out.rates[code].was !== undefined) e.was = out.rates[code].was;
  if (out.rates[code].drift !== undefined) e.drift = out.rates[code].drift;
  out.rates[code] = e;
  return normalizeFx(out);
}

// SPEC-v40 E-08: kur enflasyonu izler. Ay basinda, parayi kullanan ve ekonomisi bagli ulkelerin GSYIH agirlikli enflasyonu ile dolarin
// enflasyonu arasindaki fark kadar perUsd kayar; sok referansi (ref) ayni oranda kayar, yani bu kayma sok sayilmaz. pulls: [{ code, pi
// (yillik %), days (islenen gun), weight (GSYIH, dolarla ya da kendi parasiyla: hepsi ayni para) }]; GSYIH'si bilinmeyenlerin hepsi esit
// sayilir. date: ay basi (drift alani: "son degisim enflasyon farkindan"). was bir onceki ayin kurudur: 24 kez +1 ay ile bir kez +24 ay
// ayni tabloyu verir. Doner: { fx, codes } (oynayan yoksa girdinin kendisi ve bos liste).
// SPEC-v46 O12: pulls[].slip (aylik %, arti deger kaybi; shared/econ-link.js slipOf) ayni agirlikla farka eklenir. Yalniz parayi cikaran ulkeden
// gelir (ownsCurrency): bir ulkenin derdi ortak parayi oynatmaz.
const UNIONS = new Set(['EUR', 'XOF', 'XAF', 'XCD', 'XPF']); // para birlikleri: tek bir cikaran ulke yok
export function ownsCurrency(owner, code) {
  const c = currencyByCode(code);
  if (!c) return true; // kurgusal para
  return !UNIONS.has(code) && (c.countries.length === 1 || c.countries[0] === owner) && currenciesOfCountry(owner)[0] === c;
}
export function driftRates(fx, pulls, usdInflation, date) {
  const by = new Map();
  for (const p of Array.isArray(pulls) ? pulls : []) {
    if (!p || p.code === FX_BASE || perUsd(fx, p.code) === null || !Number.isFinite(p.pi) || !(p.days > 0)) continue;
    if (!by.has(p.code)) by.set(p.code, []);
    by.get(p.code).push(p);
  }
  const rise = (pi) => 1 + clamp(pi, -50, 1000) / 100; // shared/econ-time.js fiyat endeksiyle ayni sinir
  const base = rise(Number.isFinite(usdInflation) ? usdInflation : USD_INFLATION);
  const codes = [];
  let rates = null;
  for (const [code, list] of [...by].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const weigh = list.some((x) => x.weight > 0);
    let w = 0;
    let pi = 0;
    let days = 0;
    let slip = 0;
    for (const x of list) {
      const k = weigh ? (x.weight > 0 ? x.weight : 0) : 1;
      w += k;
      pi += k * clamp(x.pi, -50, 1000);
      days += k * x.days;
      slip += k * (x.slip || 0);
    }
    const even = (rise(pi / w) / base) ** (days / w / 365); // enflasyon farki; gerisi gercek kayiptir
    const f = even * (slip ? (1 + slip / w / 100) ** ((days / w) * (12 / 365)) : 1);
    const e = fx.rates[code];
    const next = cleanRate(e.perUsd * f);
    if (next === null || next === e.perUsd) continue;
    const { par, ...rest } = e;
    const out = { ...rest, perUsd: next, was: e.perUsd, drift: date };
    if (e.ref !== undefined) out.ref = e.ref === e.perUsd ? next : cleanRate(e.ref * f) ?? next;
    if (par !== undefined) out.par = cleanRate(par * even) ?? par;
    if (!rates) rates = { ...fx.rates };
    rates[code] = out;
    codes.push(code);
  }
  if (!rates) return { fx, codes };
  let out = { ...fx, rates };
  // tavana yaklasan tabloda (200 kod) once aciklama alanlari birakilir: kur satiri dusmesin
  if (utf8Bytes(JSON.stringify(out)) > FX_BYTES_MAX) {
    out = { ...fx, rates: { ...rates } };
    for (const code of codes) { const { was: _w, drift: _d, ...e } = out.rates[code]; out.rates[code] = e; } // eslint-disable-line no-unused-vars
  }
  return { fx: out, codes };
}

// Cift ayari "1 A = x B" (4.7): A oynar, B sabit: perUsd(A) = perUsd(B) / x; A USD ise B oynar: perUsd(B) = x.
// Doner: { code, perUsd } (degisecek kod ve yeni kur; 6 anlamli basamak) ya da null (ayni para, gecersiz x, sabit tarafin kuru yok).
export function solvePair(fx, a, b, x) {
  if (typeof a !== 'string' || typeof b !== 'string' || !CODE_RE.test(a) || !CODE_RE.test(b) || a === b) return null;
  if (typeof x !== 'number' || !Number.isFinite(x) || x <= 0) return null;
  if (a === FX_BASE) {
    const v = cleanRate(x);
    return v === null ? null : { code: b, perUsd: v };
  }
  const pb = perUsd(fx, b);
  if (pb === null) return null;
  const v = cleanRate(pb / x);
  return v === null ? null : { code: a, perUsd: v };
}
