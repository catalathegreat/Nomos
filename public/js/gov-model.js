// Zorby Map: kurgusal Model BM kriz haritasi. Ulke durumu (eski adi hukumet karti) arayuzunun saf yardimcilari (docs/SPEC-v35.md
// 4.1, 4.2; SPEC-v37 3): kutu metnini sayiya cevirme, gosterim bicimi, ozet degerleri, alan yonu (yuksek iyi / yuksek kotu),
// manset kadranlari, uyarilar, grup karolari, egilim oku, adimlayici, bolum ve liste yamasinin kurulmasi. Butun rakamlar komitenin kendi
// senaryosudur; hicbir gercek ulke verisi hesaplanmaz. DOM ve ag bilmez; yan panel (panels/gov-card.js) ve pencere
// (gov-dialog.js) ayni kodu kullanir. Zararsiz egitim yazilimi.
import { t, label, pick } from '/shared/i18n.js';
import {
  GOV_FIELDS, FIELD_SECTIONS, LEVELS, LEVEL_KEYS, GOV_LIMITS, isLevel, levelIndex, computed, formatValue, normalizeGov, govField, blankCash, scoreStep, isStateKey,
} from '/shared/gov.js';
import { ECONOMY_KINDS, FACILITY_STATES, pending, facilitiesOf, facilityNet, economyKind, facilityCondition, isLinkedCard, SETTLE_DAYS_MAX } from '/shared/economy.js';
import { effectsIndex, applyEffects, effectField, normalizeEffects, CONDITIONS } from '/shared/effects.js';
import { STATUSES, formatGameDate, normalizeGameDate } from '/shared/schema.js';
import {
  GOV_UNITS, unitMeta, isScaledUnit, isMoneyUnit, isPctUnit, isLegacyText, LEGACY_TEXT, UNIT_LABELS, PERIOD_LABELS, SPOKEN_UNITS, CHANGE_KIND,
  niceStep as unitNiceStep, tidy, presetValues, deriveValue, scaleFactor, scalesFor, autoScale, legacyNumber,
} from '/shared/gov-units.js';
import { START_PROFILES, SETUP_SIZES, SETUP_TUNE, RATE_FOLLOW, startProfile, setupSize, setupPatch, setupView, profilePatch } from '/shared/gov-setup.js';

// Dil degisince sayfa yeniden yuklenir: yerel ayar acilista bir kez cozulur (inspector.js LOCALE kalibi)
export const LOCALE = t('tr-TR', 'en-GB');

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const num = (v) => typeof v === 'number' && Number.isFinite(v);

// SPEC-v39 karar K-C: para alanlari |x| < 1e21 (IDR, VND, IRR gibi paralarda gercek buyukluk), oteki sayilar |x| < 1e15
export const NUMBER_MAX = GOV_LIMITS.number;
export const MONEY_MAX = num(GOV_LIMITS.money) ? GOV_LIMITS.money : GOV_LIMITS.number;
export const limitOf = (type) => (type === 'money' ? MONEY_MAX : NUMBER_MAX);

// ---------------------------------------------------------------- kutu metni

// Bosluk turleri (bosluk, NBSP, dar bosluk, ince bosluk) binlik ayirici sayilir ve atilir
const SPACES = /[\s   ]/g;

// "1 200,5", "1.200.000", "12,5", "-3", "U+2212 3", "%12", "12%" -> sayi; sayi degilse null. Kural: iki ayirici birlikteyse sondaki
// ondaliktir; tek tur ayirici birden cok geciyorsa binliktir (uclu gruplar); bir kez geciyorsa ondaliktir (12,5 ve 12.5), yalniz
// arayuz dilinin binlik ayiricisi (Turkcede nokta, Ingilizcede virgul) ardindan tam uc rakamla gelirse binliktir (1.200 = 1200).
const LOCALE_THOUSANDS = t('.', ',');
export function parseNumber(text, thousands = LOCALE_THOUSANDS, max = NUMBER_MAX) {
  let s = String(text ?? '').replace(SPACES, '').replace(/−/g, '-');
  s = s.replace(/^%/, '').replace(/%$/, '');
  if (!s || !/^[+-]?[\d.,]+$/.test(s)) return null;
  const sign = s[0] === '-' ? -1 : 1;
  s = s.replace(/^[+-]/, '');
  const dots = (s.match(/\./g) || []).length;
  const commas = (s.match(/,/g) || []).length;
  let norm;
  if (dots && commas) {
    const dec = s.lastIndexOf('.') > s.lastIndexOf(',') ? '.' : ',';
    const th = dec === '.' ? ',' : '.';
    if (s.indexOf(dec) !== s.lastIndexOf(dec)) return null;
    const [whole, frac] = s.split(dec);
    if (!/^(?:0|[1-9]\d{0,2}(?:[.,]\d{3})*)$/.test(whole)) return null; // bas grup 0 binlik olamaz (0,125.5)
    norm = `${whole.split(th).join('')}.${frac}`;
  } else if (dots > 1 || commas > 1) {
    if (!/^[1-9]\d{0,2}([.,]\d{3})+$/.test(s)) return null;
    norm = s.replace(/[.,]/g, '');
  } else if ((dots || commas) && s.includes(thousands) && /^[1-9]\d{0,2}[.,]\d{3}$/.test(s)) {
    // "0.125" binlik degil ondaliktir: bas grubu 0 olan sayi binlik gruplanmaz
    norm = s.replace(thousands, '');
  } else {
    norm = s.replace(',', '.');
  }
  if (!/^(\d+\.?\d*|\.\d+)$/.test(norm)) return null;
  const n = sign * Number(norm);
  return Number.isFinite(n) && Math.abs(n) < max ? n : null;
}

// Adet (birlik, esir, ucak): tam sayida ondalik yazilmaz, bu yuzden uclu gruplar hangi ayiriciyla yazilirsa yazilsin binliktir ("60.000" ve
// "60,000" iki dilde de 60000; v49 F-1). Sayi degilse null; "12,5" 12.5 doner, cagiran yuvarlar ya da reddeder.
export function parseCount(text) {
  const s = String(text ?? '').replace(SPACES, '');
  return /^[1-9]\d{0,2}([.,]\d{3})+$/.test(s) ? Number(s.replace(/[.,]/g, '')) : parseNumber(s);
}

// Alan kutusunun degeri (SPEC-v35 1.2): sayi turlerinde sayiya cevrilebilen sayi olarak, cevrilemeyen metin olarak saklanir
// ("8-12%" gibi araliklar). Bos kutu undefined (alan silinir). Derece burada islenmez.
export function parseFieldInput(type, text) {
  const raw = String(text ?? '').trim();
  if (!raw) return undefined;
  if (type === 'text') return raw.slice(0, GOV_LIMITS.text);
  const n = parseNumber(raw);
  if (n !== null) return n;
  return raw.slice(0, GOV_LIMITS.value);
}

// Kutuya yazilan hal: sayi duz (binlik ayiricisiz; Turkcede ondalik virgul), metin oldugu gibi. parseFieldInput ile geri doner.
export function inputText(value) {
  if (num(value)) return fmt({ useGrouping: false, maximumFractionDigits: 20 }).format(value);
  return typeof value === 'string' ? value : '';
}

// SPEC-v36 6.4: para ve kisi kutusu binlik ayiricili yazilir ("190.000.000"); parseNumber arayuz dilinin ayiricisini okur
export function groupedText(value) {
  if (num(value)) return fmt({ useGrouping: true, maximumFractionDigits: 20 }).format(value);
  return typeof value === 'string' ? value : '';
}

// SPEC-v36 6.4: kisaltmali tutar. Kisaltmalar Intl'in kisa yaziminin aynisidir: Turkcede "300 B" (bin), "12 Mn" (milyon),
// "1,5 Mr" (milyar), "2 Tn" (trilyon); Ingilizcede "300K", "12M", "1.5B", "2T". Ayni harf iki dilde farkli olabilir (Turkcede B bin,
// Ingilizcede milyar): yalniz arayuz dilinin tablosu okunur. Kisaltmasiz metin parseNumber'a gider. Sayi degilse null.
export const LANG = t('tr', 'en');
const SUFFIXES = Object.freeze({
  tr: [[/^(b|bin)$/i, 1e3], [/^(mn|milyon)$/i, 1e6], [/^(mr|mlr|milyar)$/i, 1e9], [/^(tn|trilyon)$/i, 1e12]],
  en: [[/^(k|thousand)$/i, 1e3], [/^(m|mn|mln|million)$/i, 1e6], [/^(b|bn|billion)$/i, 1e9], [/^(t|tn|trillion)$/i, 1e12]],
});
export function parseAmountText(text, { lang = LANG, thousands = LOCALE_THOUSANDS, max = NUMBER_MAX } = {}) {
  const s = String(text ?? '').replace(SPACES, ' ').trim();
  const m = /^([+\-−]?[\d.,\s]*\d[\d.,]*)\s*([A-Za-zÇĞİÖŞÜçğıöşü]+)\.?$/.exec(s);
  if (!m) return parseNumber(s, thousands, max);
  const hit = (SUFFIXES[lang] || SUFFIXES.tr).find(([re]) => re.test(m[2]));
  if (!hit) return null;
  const n = parseNumber(m[1], thousands, max);
  if (n === null) return null;
  const v = Math.round(n * hit[1] * 1e6) / 1e6;
  return Number.isFinite(v) && Math.abs(v) < max ? v : null;
}

// Alan kutusunun degeri (SPEC-v36 6.4): para ve kisi alaninda kisaltma da okunur; yuzde ve oteki sayilarda okunmaz (12,5 ile 12.500
// karismasin diye yalniz parseNumber). Bos kutu undefined.
export function parseFieldValue(type, text) {
  if (type !== 'money' && type !== 'count') return parseFieldInput(type, text);
  const raw = String(text ?? '').trim();
  if (!raw) return undefined;
  const n = parseAmountText(raw);
  if (n !== null) return n;
  return raw.slice(0, GOV_LIMITS.value);
}

// Kutunun gosterimi: para ve kisi binlik ayiricili, oteki sayi duz
export function fieldInputText(type, value) {
  return type === 'money' || type === 'count' ? groupedText(value) : inputText(value);
}

// ---------------------------------------------------------------- gosterim

function fmt(opts) { return new Intl.NumberFormat(LOCALE, opts); }

// Alan degerinin gosterimi; derece etkin dilde ad. Bos deger ''.
export function fieldText(field, value) {
  const v = formatValue(field, value, LOCALE);
  if (v && typeof v === 'object') return label(v);
  return v;
}

export function levelLabel(key) {
  const l = LEVELS.find((x) => x.key === key);
  return l ? label(l) : '';
}

// SPEC-v39 3.2: para simgesi tutarin onune yazilir ("₺12 Mn", "R12 Mn", "R$12 Mn"); kod, eski serbest ad ve yalniz harften olusan cok
// karakterli simge ("kr", "Ar", "Kč", "CFA", "Pula", "USD") arkaya ("12 Mn Pula"). Onde: harf ve rakamsiz 1-3 isaret, tek buyuk harf
// ve "R$", "US$" bicimi. Kuralin tek yeri burasidir: kur tahtasi, yan panel, tesis paneli ve bildirimler de withUnit'i kullanir.
const SYMBOL_PREFIX = /^(?:[^\p{L}\p{N}\s]{1,3}|\p{Lu}|[A-Z]{1,3}[$£€¥])$/u;
export const isSymbolUnit = (c) => typeof c === 'string' && SYMBOL_PREFIX.test(c);
export function withUnit(s, currency = '') {
  if (!currency || !s) return s;
  if (!isSymbolUnit(currency)) return `${s} ${currency}`;
  const m = /^([+\-−]?)(.*)$/u.exec(s);
  return `${m[1]}${currency}${m[2]}`;
}

// Tutarin rakami: bir milyondan itibaren kisa ("12 Mn"); altinda tam yazilir. "100 B" yazilmaz: Bin mi milyar mi belli degil, kullanici
// "100.000 dolar" diye yazip okur. Binden buyuk tutarda kurus yok.
export function amountText(v) {
  const a = Math.abs(v);
  return a >= 1e6 ? fmt({ notation: 'compact', useGrouping: 'always', maximumFractionDigits: 1 }).format(v) : fmt({ maximumFractionDigits: a >= 1000 ? 0 : 2 }).format(v);
}
// Para: buyuk tutar kisa yazilir ("12 Mn"), birim varsa (simge onde, kod ve ad sonda). Metin degeri oldugu gibi.
export function moneyText(value, currency = '') {
  if (typeof value === 'string') return value;
  if (!num(value)) return '';
  return withUnit(amountText(value), currency);
}

// SPEC-v46 O5: baska ulkenin kasasi ve borcu yuvarlanmis gelir (shared/visibility.js); masa ve ulkenin delegasyonu (updatedAt) tam okur.
// Yaklasik tutarin basinda "~" durur; ekran okuyucunun metninde (near(..., true)) "yaklaşık"
export const isRough = (card, desk = false) => !desk && isObj(card) && !num(card.updatedAt);
export const near = (text, spoken = false) => (!text ? text : spoken ? t('yaklaşık {v}', 'about {v}', { v: text }) : `~${text}`);
export const ROUGH_NOTE = t('Yaklaşık: başka ülkenin kasası ve borcu yuvarlanarak yazılır.', "Approximate: another country's treasury and debt are shown rounded.");

// Isaretli tutar: aylik net ve hareket satiri (+1.200 / -300)
// Tarih ilerlemesinde bir alanin degisimi: tutar ve kiside son deger ve FARK ("Kasa ₺1,2 Tn (-₺50,1 Mr)"; kisa yazimda ikisi de ayni
// gorunen "₺1,2 Tn -> ₺1,2 Tn" okunmaz), oran ve derecede once ve sonra.
// now: alanin bugunku degeri; ilerlemeden sonra oynadiysa (toprak, elle giris) yalniz degisim yazilir, eski tutar kadranla celismez (AR-19)
export function stepText(field, name, a, b, unit = '', now = b) {
  const v = (z) => (field ? valueText(field, z, unit) : String(z ?? ''));
  if (field && (field.type === 'money' || field.type === 'count') && num(a) && num(b)) {
    const d = field.type === 'money' ? signedMoney(steady(b - a, a), unit) : signedMoney(Math.round(b - a));
    if (num(now) && Math.abs(now - b) > Math.abs(b) * 0.005) return `${name}: ${d || '0'}`;
    return t('{f}: {b} ({d})', '{f}: {b} ({d})', { f: name, b: v(b), d: d || '0' });
  }
  return t('{f}: {a} → {b}', '{f}: {a} → {b}', { f: name, a: v(a), b: v(b) });
}

export function signedText(value, currency = '') {
  if (!num(value)) return '';
  const s = fmt({ maximumFractionDigits: 0, signDisplay: 'exceptZero' }).format(Math.round(value));
  return withUnit(s, currency);
}

export function percentText(value) {
  if (typeof value === 'string') return value;
  if (!num(value)) return '';
  const s = fmt({ maximumFractionDigits: 1 }).format(Math.abs(value));
  return `${value < 0 && s !== '0' ? '-' : ''}${t('%{n}', '{n}%', { n: s })}`; // "-%1" ("%-1" okunmaz)
}

// Kasa hareketinin aciklamasi: islemenin satiri gun sayisini tasir (dil arayuzde kurulur), elle hareketin notu tek kutudur.
// SPEC-v39 2.4.4, 6.3: tarih satirinda kalem dokumu (src: gelir, gider, tesis, gumruk, ic faiz, dis faiz); borc satirinda islem, tutar
// ve kur ("Borç alındı: 100 Bin USD (kur 40)"). Metin karta yazilmaz, burada iki dilli kurulur. currency: kartin parasinin gosterimi;
// symOf(kod): kalem parasinin gosterimi.
const SRC_TEXT = Object.freeze([
  ['inc', t('gelir', 'income')], ['exp', t('gider', 'spending')], ['fac', t('tesis', 'facilities')], ['tar', t('gümrük', 'tariffs')],
  ['int', t('iç faiz', 'domestic interest')], ['fxi', t('dış faiz', 'foreign interest')],
  ['army', t('ordu', 'army')], ['lend', t('alacak faizi', 'interest received')], ['fin', t('yeni borç', 'new borrowing')],
  ['occ', t('işgal altındaki iller', 'occupied provinces')], ['unp', t('ödenmeyen gider', 'unpaid spending')], // SPEC-v46 Y9
]);
// gider ve faizler tutar olarak (artida) saklanir, kasadan duser; tesis ve gumruk isaretli nettir
const SRC_OUT = new Set(['exp', 'int', 'fxi']); // ordu: capaya gore fark, isaretlidir (artisi gider)
export function ledgerText(row, { currency = '', symOf = null, nameOf = null } = {}) {
  if (row && isObj(row.loan) && typeof row.loan.cur === 'string') {
    const L = row.loan;
    const sym = typeof symOf === 'function' ? symOf(L.cur) || L.cur : L.cur;
    const amt = num(L.amt) ? moneyText(L.amt, sym) : '';
    const rate = num(L.perUsd) && !(L.who && L.perUsd === 1) ? t(' (kur {r})', ' (rate {r})', { r: rateNumText(L.perUsd) }) : '';
    // SPEC-v47 B1: paranin gittigi ya da geldigi ulke; gorulmeyen devletin adi yazilmaz
    const who = typeof L.who === 'string' && L.who && typeof nameOf === 'function' ? nameOf(L.who) || t('gizli bir ülke', 'a hidden country') : '';
    if (L.kind === 'give') return t('Hibe verildi: {w}, {a}{r}', 'Grant given: {w}, {a}{r}', { w: who, a: amt, r: rate });
    if (L.kind === 'got') return t('Hibe alındı: {w}, {a}{r}', 'Grant received: {w}, {a}{r}', { w: who, a: amt, r: rate });
    if (L.kind === 'take' && who) return t('Borç alındı: {w}, {a}{r}', 'Loan taken: {w}, {a}{r}', { w: who, a: amt, r: rate });
    if (L.kind === 'lend' && who) return t('Borç verildi: {w}, {a}{r}', 'Money lent: {w}, {a}{r}', { w: who, a: amt, r: rate });
    if (L.kind === 'take') return t('Borç alındı: {a}{r}', 'Loan taken: {a}{r}', { a: amt, r: rate });
    if (L.kind === 'repay') return t('Borç ödendi: {a}{r}', 'Debt repaid: {a}{r}', { a: amt, r: rate });
    if (L.kind === 'lend') return t('Borç verildi: {a}{r}', 'Money lent: {a}{r}', { a: amt, r: rate });
    if (L.kind === 'back' || L.kind === 'in') return t('Verilen borç geri geldi: {a}{r}', 'Loan repaid to us: {a}{r}', { a: amt, r: rate });
    if (L.kind === 'late') return t('Vadesi gelen borç ödenemedi, bir yıl ertelendi: {a}', 'Debt due could not be paid, put off for a year: {a}', { a: amt });
    if (L.kind === 'ease') return t('Borç yapılandırıldı: eksi kasa iç borca yazıldı, {a}', 'Debt restructured: the negative treasury became domestic debt, {a}', { a: amt });
    if (L.kind === 'due') return t('Vadesi gelen borç ödendi: {a}{r}', 'Debt paid at maturity: {a}{r}', { a: amt, r: rate });
  }
  // SPEC-v41 3.3: takviye satiri gun tasimaz, yalniz ordu kalemi
  if (row && !row.days && !row.note && isObj(row.src) && num(row.src.army)) return t('Takviye', 'Reinforcements');
  if (row && Number.isInteger(row.days) && row.days > 0) {
    const head = t('Gelir ve giderler ({n} gün)', row.days === 1 ? 'Income and expenses (1 day)' : 'Income and expenses ({n} days)', { n: row.days });
    if (!isObj(row.src)) return head;
    const parts = SRC_TEXT.filter(([k]) => num(row.src[k]) && row.src[k]).map(([k, lab]) => `${lab} ${signedMoney(SRC_OUT.has(k) ? -Math.abs(row.src[k]) : k === 'army' ? -row.src[k] : row.src[k], currency)}`);
    return parts.length ? `${head}: ${parts.join(', ')}` : head;
  }
  return (row && noteText(row.note)) || t('Elle hareket', 'Manual entry');
}
// Sunucunun yazdigi iki dilli notlar ("Afet yardimi / Disaster relief", "Toprak devri / Territory transfer: Suriye"): okuyanin dili yazilir.
// Masanin kendi notuna dokunulmaz ("Maas / prim").
const NOTES = Object.freeze([['Toprak devri', 'Territory transfer'], ['Birleşme', 'Merger'], ['Borç yapılandırıldı', 'Debt restructured'], ['Afet yardımı', 'Disaster relief'], ['Dış yardım', 'Foreign aid'], ['Kuruluş', 'Founding']]);
function noteText(note) {
  const hit = typeof note === 'string' && NOTES.find((p) => note.startsWith(p.join(' / ')));
  return hit ? t(...hit) + note.slice(hit.join(' / ').length) : note;
}

// ---------------------------------------------------------------- ozet (SPEC-v35 4.1)

// Ozetteki derece rozetleri: once genel istikrar, sonra degeri girilmis ilk uc derece bu sirayla
const LEVEL_PREFS = ['governmentControl', 'corruption', 'socialServices', 'education', 'borderSecurity', 'judiciary', 'energyProduction'];
const WELFARE_LEVELS = GOV_FIELDS.welfare.filter((f) => f.type === 'level').map((f) => f.key);

export function summaryLevels(card, max = 4) {
  const w = card && isObj(card.welfare) ? card.welfare : {};
  const out = [];
  if (isLevel(w.stability)) out.push('stability');
  for (const key of [...LEVEL_PREFS, ...WELFARE_LEVELS]) {
    if (out.length >= max) break;
    if (!out.includes(key) && isLevel(w[key])) out.push(key);
  }
  return out.map((key) => ({ section: 'welfare', key, value: w[key], field: GOV_FIELDS.welfare.find((f) => f.key === key) }));
}

// Salt okunur tesis bilgisi: delegede economyView; Kriz Masasinin kayit noktasi onizlemesinde (salt okunur ama ham durum) economy.
// Delegenin durumunda economy hic bulunmaz (shared/visibility.js filterStateFor siler), bu yuzden geri dusus sizinti degildir.
export function viewEconomy(it) {
  if (!it || it.type !== 'marker') return null;
  if (isObj(it.economyView)) return it.economyView;
  return isObj(it.economy) ? it.economy : null;
}

// Aylik net etiketi. Delegasyon sunucunun butun tesislerle topladigi neti okur; uzun bicim yalniz dokumu gelmeyen eski kartta gorunen tesisleri anlatir
export const NET_LABEL = (desk, short = false) => (desk
  ? (short ? t('Aylık net', 'Monthly net') : t('Aylık net (tesisler ve taban)', 'Monthly net (facilities and base)'))
  : (short ? t('Aylık net', 'Monthly net') : t('Aylık net (görünen tesisler ve taban)', 'Monthly net (visible facilities and base)')));

// Delegasyonun gordugu tesis rakamlari (economyView) ile aylik net: delegeye economy gitmez, yerine economyView gelir
// SPEC-v39 4.5 (inceleme A2): bagli kartin (model acik ya da kalemli) aylik neti shared/econ-link.js econView ile (gelir x olcek, gider x
// fiyat, gumruk, ic ve dis faiz). Bag motoru dinamik yuklenir (gov penceresi, kur tahtasi); yuklenene kadar bugunku formul. Delegasyon
// sunucunun money dokumunu alir (shared/visibility.js viewOfGov), o varsa o yazilir: Durum ekrani, kenar paneli ve "Tüm veriler" ayni sayi.
// SPEC-v41: worldFn (shared/world-inputs.js) motorla birlikte gelir: isgal, abluka, ordu, ulkeler arasi baglar ve alacaklar
let LINK_VIEW = null;
let WORLD = null;
const worldFor = (state) => (!WORLD || !state ? null : state.world || WORLD(state));
const worldOf = (state, owner) => { const W = worldFor(state); return W ? W.of(owner) : null; };
export function setLinkView(fn, worldFn = null) {
  const next = typeof fn === 'function' ? fn : null;
  const world = next && typeof worldFn === 'function' ? worldFn : null;
  if (next === LINK_VIEW && world === WORLD) return !!next;
  const apply = () => { linkMemo = new WeakMap(); LINK_VIEW = next; WORLD = world; };
  if (linkSwap) linkSwap(apply); else apply();
  return !!next;
}
// Motor gelince ayni kartin gosterilen degeri degisir (bag paylari, kaymalar): onceki goruntuyle karsilastiran bildirim (eco-notify.js)
// degisikligi kendi tabani ile birlikte yapar, yoksa ilk tarih ilerlemesinde olmamis dusus yazardi.
let linkSwap = null;
export function onLinkSwap(fn) { linkSwap = typeof fn === 'function' ? fn : null; }

// Asama 3 (basarim): bagli kartin hesabi (aylik net ve etkin kart) kart nesnesi basina onbellekte. Anahtar, hesabin okudugu her
// girdinin ICERIGIDIR: kartin ve kalemlerin parasinin kur satirlari, oyun tarihi, sahibin tesis etkileri ve netleri. Kart sunucudan her
// zaman yeni nesne olarak gelir (store.js applyPatch); kur tablosu ya da ikon yerinde degisse de anahtar degisir. Bayat deger olamaz.
let linkMemo = new WeakMap();
const codeText = (c) => (typeof c === 'string' ? c.trim() : '');
function linkKey(card, owner, st, contribs, nets, world) {
  const fx = isObj(st.fx) ? st.fx : null;
  const rates = fx && isObj(fx.rates) ? fx.rates : {};
  const codes = new Set([codeText(card.currency), ...(Array.isArray(card.loans) ? card.loans.map((l) => codeText(l && l.cur)) : [])]);
  const custom = fx && Array.isArray(fx.custom) ? fx.custom : [];
  return JSON.stringify([owner, st.gameDate || '', [...codes].map((c) => [c, rates[c] || 0, custom.some((x) => x && x.code === c)]), contribs, nets, world]);
}
// Doner: { monthly, card } ya da null (bag motoru yuklenmedi, kart bagli degil). state: ham durum (session.settings, items).
function linkedOf(card, state, owner) {
  if (!LINK_VIEW || !owner || !isObj(card)) return null;
  const world = worldOf(state, owner);
  if (!isLinkedCard(card, world && world.lends)) return null;
  const st = state && isObj(state.session) && isObj(state.session.settings) ? state.session.settings : state && isObj(state.settings) ? state.settings : {};
  const contribs = world ? world.contribs : effectsIndex(state && Array.isArray(state.items) ? state.items : []).get(owner) || null;
  const nets = world ? world.facilityNets : facilitiesOf(state, owner).map((it) => facilityNet(it));
  const key = linkKey(card, owner, st, contribs, nets, world);
  const hit = linkMemo.get(card);
  if (hit && hit.key === key) return hit;
  const ev = LINK_VIEW(card.id ? card : { ...card, id: owner }, { fx: isObj(st.fx) ? st.fx : null, gameDate: st.gameDate, contribs, facilityNets: nets, ...(world ? { world } : {}) });
  const monthly = ev && ev.money ? ev.money.monthly : null;
  if (!num(monthly)) return null;
  const out = { key, monthly, card: withoutDerived(ev) };
  linkMemo.set(card, out);
  return out;
}
// Gosterilen etkin kart: turetilmis (H) alanlar dolu deger olarak girmez (Eksik listesinde "hesaplanan" rozetiyle durur)
export function withoutDerived(ev) {
  if (!ev.derived || !ev.derived.length) return ev.card;
  const out = { ...ev.card };
  const copied = new Set();
  for (const k of ev.derived) {
    const [sec, key] = k.split('.');
    if (!isObj(out[sec])) continue;
    if (!copied.has(sec)) { out[sec] = { ...out[sec] }; copied.add(sec); }
    delete out[sec][key];
    if (!Object.keys(out[sec]).length) delete out[sec];
  }
  return out;
}
// Ekranda gorunen kart: ham bagli kartta (Kriz Masasi; kayit noktasi onizlemesinde de kart modeli tasir) bag paylari ve derece
// kaymalari dahil etkin deger; otekinde cardView. Delegenin karti sunucudan zaten etkin gelir, yeniden hesaplanmaz.
export function shownCard(raw, { state = null, owner = '', desk = false } = {}) {
  if (!isObj(raw)) return raw;
  const lv = desk || isObj(raw.model) ? linkedOf(raw, state, owner) : null;
  return lv ? lv.card : cardView(raw, { state, owner, desk }).card;
}
// Sahibin ikonlariyla daraltilmis durum: 600 kartta kart basina butun ikonlari tarama yok. Doner: owner -> durum
export function ownerStates(state) {
  const by = new Map();
  for (const it of state && Array.isArray(state.items) ? state.items : []) {
    const e = viewEconomy(it);
    if (!e || typeof e.owner !== 'string') continue;
    if (!by.has(e.owner)) by.set(e.owner, []);
    by.get(e.owner).push(it);
  }
  let W = null; // haritanin girdileri durumun TAMAMINDAN bir kez kurulur
  return (owner) => {
    if (!W) W = worldFor(state);
    return { ...(state || {}), items: by.get(owner) || [], ...(W ? { world: W } : {}) };
  };
}
// pending ve ownerMonthly icin: bagli kartin onbellekteki aylik neti (bagli degilse bugunku formul)
function monthlyView(state, owner) {
  const govs = state && isObj(state.govs) ? state.govs : {};
  const lv = isObj(govs[owner]) ? linkedOf(govs[owner], state, owner) : null;
  return lv ? () => ({ money: { monthly: lv.monthly } }) : null;
}

export function viewMonthly(state, owner, card) {
  if (isObj(card) && isObj(card.money) && num(card.money.monthly)) return card.money.monthly;
  const items = state && Array.isArray(state.items) ? state.items : [];
  let n = (num(card && card.baseIncome) ? card.baseIncome : 0) - (num(card && card.baseExpense) ? card.baseExpense : 0);
  for (const it of items) {
    const e = viewEconomy(it);
    if (e && e.owner === owner) n += facilityNet({ economy: e, status: it.status }); // SPEC-v36 2.2: ikonun durumu da carpana girer
  }
  return n;
}

// SPEC-v36 1, 2.3: kartin etkin hali. Ham durumda (Kriz Masasi, kayit noktasi onizlemesi) haritadaki ikonlarin etkileri uygulanir;
// delegenin durumunda ikonlarda economy yoktur (sunucu karti zaten etkin degerle gonderir), dizin bos kalir ve kart aynen doner.
export function effectiveCard(card, state, owner) {
  if (!isObj(card) || !owner) return { card, explain: {} };
  // SPEC-v41 4.5: isgal ya da abluka varsa ortak girdi (isgal altindaki tesisin etkisi 0, ablukadaki liman)
  const world = SIEGE ? worldOf(state, owner) : null;
  const contribs = world ? world.contribs : effectsIndex(state && Array.isArray(state.items) ? state.items : []).get(owner) || null;
  return applyEffects(card, contribs);
}

// Ozet modeli. desk: Kriz Masasi (ham durum; aylik net, bekleyen, islenmis gun). Delegede aylik net yalniz delegasyona
// (delegasyon kartinin tamamini ve tesis rakamlarini gorur; redactGov updatedAt'i yalniz delegasyona birakir).
export function summaryOf(raw, { state = null, owner = '', gameDate = '', desk = false } = {}) {
  if (!isObj(raw)) return null;
  const card = desk || isObj(raw.model) ? shownCard(raw, { state, owner, desk }) : effectiveCard(raw, state, owner).card; // gosterilen deger etkin degerdir
  const econ = isObj(card.econ) ? card.econ : {};
  const comp = computed(card);
  const out = {
    currency: card.currency || '',
    budget: econ.budget, gdp: econ.gdp, inflation: econ.inflation, debt: econ.debt,
    unemploymentRate: comp.unemploymentRate, unemployed: econ.unemployed,
    levels: summaryLevels(card).map(({ key, value }) => [key, value]),
    monthly: null, pending: null,
    own: !desk && Number.isFinite(card.updatedAt), // kendi delegasyonu: kasa kadrani bosken de durur (SPEC-v46 Y6)
    open: openNet(raw.money),
    ...(isRough(card, desk) ? { rough: true } : {}),
  };
  if (desk) {
    const p = pending(state, owner, gameDate, monthlyView(state, owner), worldOf(state, owner));
    out.monthly = p.monthly;
    out.pending = { amount: p.amount, days: p.days, behind: p.behind, from: p.from || '', to: p.to || '' };
  } else if (Number.isFinite(card.updatedAt)) {
    // kayit noktasi onizlemesinde kart hamdir (model gelir, money gelmez): aylik net o kaydin kuruyla hesaplanir
    const lv = isObj(raw.model) ? linkedOf(raw, state, owner) : null;
    out.monthly = lv ? lv.monthly : viewMonthly(state, owner, card);
  }
  for (const k of ['monthly', 'open']) if (out[k] !== null) out[k] = steady(out[k], econ.budget, card.baseIncome);
  return out;
}

// SPEC-v40 BR-02: ekonomisi donmus kartin gorunur cumlesi ya da '' (p: summaryOf(...).pending). Islenmis gun tarihin ilerisindeyse ya
// da bekleyen sure bir seferde islenemeyecek kadar uzunsa hicbir ilerleme islenmez.
export function frozenText(card, gameDate, p) {
  if (!card || !card.settledThrough || !gameDate || !p) return '';
  const d = formatGameDate(card.settledThrough) || card.settledThrough;
  if (p.behind) {
    return t('Ekonomi duruyor: bu ülke {d} gününe kadar işlendi, oyun tarihi ise {g}. Tarih o güne varana kadar hiçbir şey değişmez.',
      'The economy is standing still: this country was processed up to {d}, but the game date is {g}. Nothing changes until the date gets there.', { d, g: formatGameDate(gameDate) || gameDate });
  }
  if (p.days > SETTLE_DAYS_MAX) {
    return t('Ekonomi duruyor: son işlenen gün {d}. Bir seferde en çok 10 yıl işlenir, bu yüzden aradaki süre işlenmedi.',
      'The economy is standing still: the last processed day is {d}. At most 10 years are processed at once, so the time in between was not processed.', { d });
  }
  return '';
}

// "Gelir ve giderleri isle" dugmesinin hali: { ok, label, reason } (desk). reason bos ise dugme acik.
export function settleState(card, gameDate, p) {
  if (!card) return { ok: false, start: false, reason: t('Önce kartta bir alan doldurun.', 'Fill in a field on the sheet first.') };
  if (!gameDate) {
    return { ok: false, start: false, reason: t('Oyun tarihi yok: üst çubuktaki tarih kutusundan oyun tarihini girin.', 'There is no game date: set it in the date box on the top bar.') };
  }
  if (!card.settledThrough) return { ok: true, start: true, reason: '' };
  if (p && p.behind) return { ok: false, start: false, reason: t('Tarih işlenmiş günün gerisinde: iade yapılmaz.', 'The date is behind the last processed day: nothing is refunded.') };
  if (p && p.days === 0) return { ok: false, start: false, reason: t('Bugüne kadar işlendi.', 'Already processed up to today.') };
  return { ok: true, start: false, reason: '' };
}

// ---------------------------------------------------------------- bolum yamalari (gov:update bolum duzeyinde birlesir)

// Sunucunun yazacagi hal: normalizeGov ile ayni kural ve ayni anahtar sirasi (yazim kuyrugu karsilastirmasi metinle yapilir)
function cleaned(owner, key, value) {
  const card = normalizeGov({ [key]: value }, owner);
  return card && card[key] !== undefined ? card[key] : null;
}

// Alan bolumu: { anahtar: deger } ya da null (bos bolum silinir)
export function cleanSection(owner, section, obj) {
  return FIELD_SECTIONS.includes(section) ? cleaned(owner, section, isObj(obj) ? obj : {}) : null;
}
// Liste bolumu: bos satirlar duser (sunucu da dusurur)
export function cleanList(owner, section, rows) {
  return cleaned(owner, section, Array.isArray(rows) ? rows : []) || [];
}
export function cleanExtra(owner, extra) {
  return cleaned(owner, 'extra', isObj(extra) ? extra : {});
}

// Alan bolumunun yeni hali (deger undefined: alan silinir)
export function withField(owner, section, current, key, value) {
  const next = { ...(isObj(current) ? current : {}) };
  if (value === undefined || value === null || value === '') delete next[key]; else next[key] = value;
  return cleanSection(owner, section, next);
}

// Satir bos mu (sunucu yazmaz): calisma kopyasinda tutulur, gonderilmez
export function isBlankRow(owner, section, row) {
  if (section.startsWith('extra.')) return !String((row && row.label) || '').trim() && !String((row && row.value) || '').trim();
  return cleanList(owner, section, [row]).length === 0;
}

// Liste satirlarinin uc yollu birlestirmesi (inceleme 2a bulgu 1). base: bu kullanicinin yazimi basladiginda sunucudaki liste,
// ours: bu kullanicinin listesi, theirs: gonderim anindaki sunucu listesi. Satirin kimligi yok; satirlar sirayla eslenir:
//  - sunucu degismediyse (ya da zaten bizimkiyle ayniysa) bizimki gider; biz degistirmediysek sunucununki kalir;
//  - iki taraf da yalniz satir degistirdi ya da sona ekledi: bizim degistirdigimiz satir bizden, gerisi sunucudan; iki tarafin
//    sona eklediklerinin ikisi de kalir (once sunucununki);
//  - bir taraf satir sildiyse sira kaydigi icin eslenemez: bizimki gider.
// Doner { rows, clash }: clash, baskasinin bir degisikligi bizimkinin altinda kaldi (kullaniciya haber verilir).
export function mergeRows(base, ours, theirs) {
  const j = (r) => JSON.stringify(r === undefined ? null : r);
  const B = Array.isArray(base) ? base : [];
  const O = Array.isArray(ours) ? ours : [];
  const T = Array.isArray(theirs) ? theirs : [];
  if (j(T) === j(B) || j(T) === j(O)) return { rows: O, clash: false };
  if (j(O) === j(B)) return { rows: T, clash: false };
  if (O.length < B.length || T.length < B.length) return { rows: O, clash: true };
  const rows = [];
  let clash = false;
  for (let i = 0; i < B.length; i++) {
    const mine = j(O[i]) !== j(B[i]);
    const other = j(T[i]) !== j(B[i]);
    if (mine && other && j(O[i]) !== j(T[i])) clash = true;
    rows.push(mine ? O[i] : T[i]);
  }
  rows.push(...T.slice(B.length), ...O.slice(B.length));
  return { rows, clash };
}

// Liste islemleri (yeni dizi doner)
export function moveRow(rows, i, dir) {
  const j = i + dir;
  if (i < 0 || j < 0 || i >= rows.length || j >= rows.length) return rows.slice();
  const out = rows.slice();
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}
export function removeRow(rows, i) {
  return rows.filter((_, k) => k !== i);
}
export function setCell(rows, i, key, value) {
  return rows.map((r, k) => {
    if (k !== i) return r;
    const next = { ...r };
    if (value === undefined || value === null || value === '' || value === false) delete next[key]; else next[key] = value;
    return next;
  });
}

// Guvenlik kurumu derece sutunlari. Anahtar adlari dizgi olarak yazilmaz: ucuncusunun Ingilizce adi test/v24-sozcuk bekcisinin
// yasak kokunu icerir (asama 1 notu); nesne anahtarindan okunur.
export const SECURITY_LEVEL_KEYS = Object.freeze(Object.keys({ effectiveness: 0, politicization: 0, satisfaction: 0 }));
const SECURITY_LEVEL_LABELS = [t('Etkinlik', 'Effectiveness'), t('Siyasallaşma', 'Politicisation'), t('Memnuniyet', 'Morale')];

// Liste sutunlari (SPEC-v35 1.2). kind: text | area | owner | score | level | date | check
export const LIST_SPECS = Object.freeze({
  relations: {
    cols: [
      { key: 'name', kind: 'owner', label: t('Ülke ya da ad', 'Country or name'), max: GOV_LIMITS.name },
      { key: 'score', kind: 'score', label: t('İlişki (0-10)', 'Relation (0-10)') },
    ],
    blank: () => ({ name: '', score: 5 }),
    add: t('İlişki ekle', 'Add a relation'),
  },
  regions: {
    cols: [
      { key: 'name', kind: 'text', label: t('Bölge', 'Region'), max: GOV_LIMITS.name },
      { key: 'level', kind: 'level', label: t('İstikrar', 'Stability') },
    ],
    blank: () => ({ name: '' }),
    add: t('Bölge ekle', 'Add a region'),
  },
  cabinet: {
    cols: [
      { key: 'role', kind: 'text', label: t('Görev', 'Office'), max: GOV_LIMITS.role },
      { key: 'name', kind: 'text', label: t('Ad', 'Name'), max: GOV_LIMITS.name },
    ],
    blank: () => ({ role: '', name: '' }),
    add: t('Kabine üyesi ekle', 'Add a cabinet member'),
  },
  parties: {
    cols: [
      { key: 'name', kind: 'text', label: t('Parti', 'Party name'), max: GOV_LIMITS.name },
      { key: 'ideology', kind: 'text', label: t('İdeoloji', 'Ideology'), max: GOV_LIMITS.ideology },
      { key: 'members', kind: 'area', label: t('Üyeler', 'Members'), max: GOV_LIMITS.members },
      { key: 'support', kind: 'support', label: t('Destek', 'Support') }, // SPEC-v41 5.3
      { key: 'inGov', kind: 'check', label: t('Hükümette', 'In government') },
    ],
    blank: () => ({ name: '', ideology: '', members: '' }),
    add: t('Siyasi parti ekle', 'Add a political party'),
  },
  security: {
    cols: [
      { key: 'name', kind: 'text', label: t('Kurum', 'Institution'), max: GOV_LIMITS.name },
      ...SECURITY_LEVEL_KEYS.map((key, i) => ({ key, kind: 'level', label: SECURITY_LEVEL_LABELS[i] })),
      { key: 'note', kind: 'area', label: t('Not', 'Note'), max: GOV_LIMITS.securityNote },
    ],
    blank: () => ({ name: '' }),
    add: t('Güvenlik kurumu ekle', 'Add a security institution'),
  },
  events: {
    cols: [
      { key: 'date', kind: 'date', label: t('Tarih', 'Date') },
      { key: 'text', kind: 'area', label: t('Olay', 'Event'), max: GOV_LIMITS.eventText },
    ],
    blank: () => ({ text: '' }),
    add: t('Olay ekle', 'Add an event'),
  },
});
export const LIST_KEYS = Object.freeze(Object.keys(LIST_SPECS));

// Komitenin kendi satirlari (extra.<bolum>)
export const EXTRA_SPEC = Object.freeze({
  cols: [
    { key: 'label', kind: 'text', label: t('Satır adı', 'Row name'), max: GOV_LIMITS.extraLabel },
    { key: 'value', kind: 'text', label: t('Değer', 'Value'), max: GOV_LIMITS.extraValue },
  ],
  blank: () => ({ label: '', value: '' }),
  add: t('Komitenin kendi satırını ekle', "Add the committee's own row"),
});

export const LIST_MAX = Object.freeze({ ...Object.fromEntries(LIST_KEYS.map((k) => [k, GOV_LIMITS[k]])), extra: GOV_LIMITS.extra });

// ---------------------------------------------------------------- sekmeler (SPEC-v36 6.4: 12 sekme 6'ya indi)

// SPEC-v37 3.2: 'summary' artik ilk ekran "Durum"dur (sekme seridinde degil); oteki sekmeler "Tüm veriler" altinda
export const TABS = Object.freeze([
  { key: 'summary', label: t('Durum', 'Status') },
  { key: 'econ', label: t('Ekonomi ve kasa', 'Economy and treasury') },
  { key: 'welfare', label: t('Toplum', 'Society') },
  { key: 'politics', label: t('Siyaset', 'Politics') },
  { key: 'events', label: t('Olaylar', 'Events') },
  { key: 'settings', label: t('Ayarlar', 'Settings') },
]);

// Sekme icindeki alt bolumler (eski sekme anahtarlari). Siyaset sekmesinin listeleri bu sirayla katlanir blok olarak durur.
export const PARTS = Object.freeze({
  treasury: { tab: 'econ', label: t('Tesisler ve etkiler', 'Facilities and effects') },
  health: { tab: 'welfare', label: t('Sağlık ve nüfus', 'Health and population') },
  cabinet: { tab: 'politics', label: t('Kabine', 'Cabinet') },
  parties: { tab: 'politics', label: t('Siyasi partiler', 'Political parties') },
  security: { tab: 'politics', label: t('Güvenlik kurumları', 'Security institutions') },
  regions: { tab: 'politics', label: t('Bölgeler', 'Regions') },
  relations: { tab: 'politics', label: t('Dış ilişkiler', 'Foreign relations') },
  visibility: { tab: 'settings', label: t('Delegasyon ve gizli bölümler', 'Delegation and secret sections') },
});
export const POLITICS_LISTS = Object.freeze(['cabinet', 'parties', 'security', 'regions', 'relations']);
// Eski anahtar -> yeni sekme (economy-item "Karti ac" tab: 'treasury', testler, duman)
export const TAB_ALIAS = Object.freeze(Object.fromEntries(Object.entries(PARTS).map(([k, v]) => [k, v.tab])));

// Anahtar -> { tab, part }. Bilinmeyen anahtar null.
export function resolveTab(key) {
  if (TABS.some((x) => x.key === key)) return { tab: key, part: '' };
  if (Object.prototype.hasOwnProperty.call(TAB_ALIAS, key)) return { tab: TAB_ALIAS[key], part: key };
  return null;
}

const hasKeys = (o) => isObj(o) && Object.keys(o).length > 0;
const hasRows = (v) => Array.isArray(v) && v.length > 0;

// Salt okunur pencerede gorunen sekmeler: gelmeyen (gizli ya da bos) bolum hic cikmaz. Ozet her zaman. Rakami gorunmeyen tesis
// "Ekonomi ve kasa" sekmesini acmaz (ekonomisi gizli kartta sekme cikmasin); tesisler Ozet'teki etkileyenler listesinde durur.
export function readOnlyTabs(card, facilities = []) {
  if (!isObj(card)) return ['summary'];
  const extra = isObj(card.extra) ? card.extra : {};
  const out = ['summary'];
  if (hasKeys(card.econ) || hasRows(extra.econ) || hasRows(card.ledger) || num(card.baseIncome) || num(card.baseExpense)
    || facilities.some((f) => f && f.numbers)) out.push('econ');
  if (['welfare', 'health', 'people'].some((k) => hasKeys(card[k]) || hasRows(extra[k]))) out.push('welfare');
  // ulkenin delegasyonunda (updatedAt yalniz ona gider) hep: yazilmayan dis iliski notr okunur (SPEC-v46 O1)
  if (POLITICS_LISTS.some((k) => hasRows(card[k])) || num(card.updatedAt)) out.push('politics');
  if (hasRows(card.events)) out.push('events');
  return TABS.map((x) => x.key).filter((k) => out.includes(k));
}

// ---------------------------------------------------------------- Toplum sekmesinin alan gruplari (SPEC-v36 6.4)

// Gruplama yalniz gorunum; veri bicimi degismez. Butun welfare, health ve people alanlari tam bir kez gecer (test denetler).
// SPEC-v39 2.4.1: yeni sayi alanlari (sayi kardesleri, nufus artisi) gruba yazilir; katalogda olmayan anahtar gruba girmez (alan
// listesi shared/gov.js'te). Eski metin alani sayi kardesinin hemen arkasinda durur.
const G = (key, section, labelTr, labelEn, keys) => Object.freeze({ key, section, label: t(labelTr, labelEn), keys: Object.freeze(keys.filter((k) => govField(section, k))) });
export const FIELD_GROUPS = Object.freeze([
  G('state', 'welfare', 'Devlet ve güvenlik', 'State and security', ['stability', 'governmentControl', 'judiciary', 'borderSecurity']),
  G('infra', 'welfare', 'Altyapı', 'Infrastructure', ['landTransport', 'portAccess', 'rail', 'energyProduction', 'energyDistribution', 'water', 'communications']),
  G('output', 'welfare', 'Üretim', 'Production', ['mining', 'manufacturing', 'agriculture']),
  G('social', 'welfare', 'Sosyal yaşam', 'Social life', ['socialServices', 'workingConditions', 'education', 'literacy', 'workHours', 'workday', 'urbanShare', 'ruralUrban']),
  G('crime', 'welfare', 'Suç ve sömürü', 'Crime and exploitation', ['drugTrafficking', 'corruption', 'forcedLabour', 'humanTrafficking']),
  G('health', 'health', 'Sağlık', 'Health', GOV_FIELDS.health.map((f) => f.key)),
  G('people', 'people', 'Nüfus yapısı', 'Population structure', GOV_FIELDS.people.map((f) => f.key)),
]);

// Grubun dolu alan sayisi: "Altyapı 5/7"
export function groupFill(group, sectionObj) {
  const o = isObj(sectionObj) ? sectionObj : {};
  return { filled: group.keys.filter((k) => o[k] !== undefined && o[k] !== '').length, total: group.keys.length };
}

// ---------------------------------------------------------------- tesisler

export const KIND_LABEL = (key) => { const k = economyKind(key); return k ? label(k) : ''; };
// SPEC-v36 2.2: satirin durumu turetilmis kosuldur (facilityCondition); imha ve planlanan ikonun durum yongasindaki adla yazilir
export const STATE_LABEL = (key) => {
  const s = FACILITY_STATES.find((x) => x.key === key) || ((key === 'destroyed' || key === 'planned') && STATUSES.find((x) => x.key === key));
  if (!s && (key === 'occupied' || key === 'blockaded')) return CONDITION_TEXT[key].label;
  return s ? label(s) : t('Çalışıyor', 'Running');
};
export { ECONOMY_KINDS, LEVEL_KEYS, levelIndex };

// Sahibin tesisleri: Kriz Masasi ham durumdan (economy), delege gorunumden (economyView). Doner: [{ id, title, kind, owner, income,
// upkeep, state, note, numbers }] (numbers: rakamlar okunabiliyor mu)
export function facilityRows(state, owner, { desk = false } = {}) {
  if (desk) {
    // state: turetilmis durum (delege satirindaki economyView.state ile ayni; calisan tesiste yok), ham economy.state degil
    const W = worldFor(state);
    const siege = W ? W.siege.map : null; // SPEC-v41 4.5
    return facilitiesOf(state, owner).map((it) => {
      const condition = facilityCondition(it, siege);
      const row = { id: it.id, title: pick(it, 'title') || it.title || it.titleEn || '', ...it.economy, numbers: true, net: facilityNet(it, siege), condition };
      if (condition === 'ok') delete row.state; else row.state = condition;
      return row;
    });
  }
  const items = state && Array.isArray(state.items) ? state.items : [];
  return items.filter((it) => { const e = viewEconomy(it); return !!e && e.owner === owner; }).map((it) => {
    const e = viewEconomy(it);
    const numbers = e.income !== undefined || e.upkeep !== undefined;
    const view = { economy: e, status: it.status }; // SPEC-v36 2.2: ikonun durumu da carpana girer
    const condition = facilityCondition(view);
    const row = { id: it.id, title: pick(it, 'title') || it.title || it.titleEn || '', ...e, numbers, net: numbers ? facilityNet(view) : null, condition };
    if (condition === 'ok') delete row.state; else row.state = condition; // onizlemede ham economy gelir: masa satiriyla ayni kural
    return row;
  });
}

// ---------------------------------------------------------------- ikonlarin ulkeye etkisi (SPEC-v36 6)

// Kosulun oyun dilindeki adi ve tek satir aciklamasi (SPEC-v36 2.2 tablosu)
export const CONDITION_TEXT = Object.freeze({
  ok: Object.freeze({ label: t('Çalışıyor', 'Working'), note: '' }),
  damaged: Object.freeze({ label: t('Hasarlı', 'Damaged'), note: t('Hasarlı: gelir ve etkiler yarıda.', 'Damaged: income and effects are halved.') }),
  closed: Object.freeze({ label: t('Kapalı', 'Closed'), note: t('Kapalı: gelir, gider ve etki yok.', 'Closed: no income, expenses or effects.') }),
  destroyed: Object.freeze({ label: t('Yok edildi', 'Destroyed'), note: t('Yok edildi: etkisi yok.', 'Destroyed: no effect.') }),
  planned: Object.freeze({ label: t('Planlanan', 'Planned'), note: t('Planlanan: henüz etkisi yok.', 'Planned: no effect yet.') }),
  // SPEC-v41 4.5
  occupied: Object.freeze({ label: t('İşgal altında', 'Occupied'), note: t('İşgal altında: gelir ve etki yok, gider sürüyor.', 'Occupied: no income or effects, expenses go on.') }),
  blockaded: Object.freeze({ label: t('Abluka altında', 'Blockaded'), note: t('Abluka altında: gelir dörtte bir, liman erişimi yok.', 'Blockaded: a quarter of the income, no port access.') }),
});
export const CONDITION_FACTOR = (c) => (CONDITIONS[c] || CONDITIONS.ok).effect;
export const conditionLabel = (c) => (CONDITION_TEXT[c] || CONDITION_TEXT.ok).label;
export const conditionNote = (c) => (CONDITION_TEXT[c] || CONDITION_TEXT.ok).note;
// Kisa durum (rozet ipucu): "Hasarlı: yarısı"
const CONDITION_SHORT = Object.freeze({
  damaged: t('Hasarlı: yarısı', 'Damaged: half'), closed: t('Kapalı: etkisiz', 'Closed: no effect'),
  destroyed: t('Yok edildi: etkisiz', 'Destroyed: no effect'), planned: t('Planlanan: henüz etkisiz', 'Planned: no effect yet'),
  occupied: t('İşgal altında: etkisiz', 'Occupied: no effect'), blockaded: t('Abluka altında: geliri dörtte bir', 'Blockaded: a quarter of its income'),
});
export const conditionShort = (c) => CONDITION_SHORT[c] || '';

// Etkinin hedef alaninin adi ("Genel istikrar")
export function effectFieldLabel(section, key) {
  const f = govField(section, key);
  return f ? label(f) : `${section}.${key}`;
}

const signed1 = (v) => fmt({ maximumFractionDigits: 1, signDisplay: 'exceptZero' }).format(v);

// Etkinin tutari: derecede basamak ("+1", hasarlida "+0,5"), puanda "+2 puan", parada kisa tutar, kiside binlik ayiricili
export function effectAmountText(e, factor = 1, currency = '') {
  const f = e ? effectField(e.section, e.key) : null;
  if (!f || !num(e.amount)) return '';
  const v = e.amount * (num(factor) ? factor : 1);
  if (f.type === 'level') return signed1(v);
  if (f.type === 'percent') return t('{v} puan', '{v} pts', { v: signed1(v) });
  if (f.type === 'money') { const s = moneyText(Math.abs(v), currency); return v < 0 ? `-${s}` : `+${s}`; }
  return fmt({ maximumFractionDigits: 1, signDisplay: 'exceptZero' }).format(v);
}

// "Genel istikrar +1"
export function effectText(e, factor = 1, currency = '') {
  if (!e) return '';
  return `${effectFieldLabel(e.section, e.key)} ${effectAmountText(e, factor, currency)}`.trim();
}

// Ikonun gorunen etkileri: Kriz Masasinda economy, sahibin delegasyonunda economyView (rakam ve etki yalniz ona gider)
export function itemEffects(it) {
  const e = viewEconomy(it);
  return e ? normalizeEffects(e.effects) || [] : [];
}

const COND_ORDER = ['ok', 'damaged', 'blockaded', 'occupied', 'closed', 'planned', 'destroyed'];

// SPEC-v41 4.5: haritadaki birliklerden hesaplanan isgal ve abluka (siege-watch.js verir; yalniz Kriz Masasi, oteki izleyicide null):
// { map, hidden, by(id, gizli) }
let SIEGE = null;
export function setSiege(x) { SIEGE = x || null; }
export const siegeNow = () => SIEGE;
// Ikonun bugunku hali: masada ham economy ve cevredeki birlikler, oteki izleyicide kopyasindaki economyView.state
export const conditionOf = (it) => facilityCondition({ id: it.id, economy: viewEconomy(it), status: it.status }, SIEGE && isObj(it.economy) ? SIEGE.map : null);

// Satirin agirligi (siralama): etkili mi (carpan > 0), istikrara etkisi, oteki derece etkileri, aylik netin buyuklugu. Istikrari
// degistiren ikon parasi olan ikondan once gelir (2A inceleme: istikrari dusuren isyan "Hepsi"nin arkasinda kaliyordu).
function impactOf(row) {
  const f = num(row.factor) ? row.factor : 1;
  let stab = 0;
  let other = 0;
  for (const e of row.effects || []) {
    const fld = effectField(e.section, e.key);
    if (!fld || fld.type !== 'level') continue;
    if (e.section === 'welfare' && e.key === 'stability') stab += Math.abs(e.amount * f); else other += Math.abs(e.amount * f);
  }
  return { live: f > 0 ? 1 : 0, stab, other, money: num(row.net) ? Math.abs(row.net) : 0 };
}

// "Bu ulkeyi etkileyenler" (SPEC-v36 6.3) ve kart penceresinin "Tesisler ve etkiler" tablosu: sahibin bagli ikonlari, etkisi en
// cok olan once: etkili olanlar (calisan, hasarli) istikrar etkisine, sonra oteki derece etkilerine, sonra aylik nete gore; etkisizler
// (kapali, planlanan, yok edilmis) sonda. Satir: facilityRows satiri + { glyph, effects, factor }.
export function influencers(state, owner, { desk = false } = {}) {
  const items = state && Array.isArray(state.items) ? state.items : [];
  const byId = new Map(items.map((it) => [it.id, it]));
  const rows = facilityRows(state, owner, { desk }).map((row) => {
    const it = byId.get(row.id);
    const effects = itemEffects(it);
    const glyph = it && isObj(it.icon) && typeof it.icon.key === 'string' ? it.icon.key : '';
    return { ...row, glyph, effects, factor: CONDITIONS[row.condition] ? CONDITIONS[row.condition].effect : 1 };
  });
  const w = new Map(rows.map((r) => [r, impactOf(r)]));
  return rows.sort((a, b) => {
    const x = w.get(a);
    const y = w.get(b);
    return (y.live - x.live) || (y.stab - x.stab) || (y.other - x.other) || (y.money - x.money)
      || (COND_ORDER.indexOf(a.condition) - COND_ORDER.indexOf(b.condition));
  });
}

// Satirin kisa etki metni: "Genel istikrar +1 · ayda +2,6 Mn". Etki, aylik net gibi kosula gore ayarli yazilir (hasarlida "+0,5"):
// ikon paneli ve "Tesisler ve etkiler" tablosuyla ayni deger (2A inceleme). Etkisiz kosulda (carpan 0) tutar nominaldir; satirdaki
// durum yongasi ("Kapalı", "Yok edildi") etkisiz oldugunu soyler.
export function influenceText(row, currency = '') {
  const parts = [];
  const f = num(row.factor) && row.factor > 0 ? row.factor : 1;
  for (const e of row.effects || []) parts.push(effectText(e, f, currency));
  if (row.numbers && num(row.net) && row.net) parts.push(t('ayda {v}', '{v} a month', { v: signedMoney(row.net, currency) }));
  return parts.join(' · ');
}

// Kartin etkin hali ve dokumu (SPEC-v36 3): Kriz Masasi ham durumdan hesaplar, delegasyon sunucunun 'eff' dokumunu alir,
// oteki izleyici yalniz etkin degeri gorur (dokum bos). Kayit noktasi onizlemesi salt okunurdur (desk false) ama ham kartlari ve
// ham economy tasiyan ikonlari gorur: orada da etki uygulanir (2A inceleme bulgu 1; yoksa olcer tabani, ozet etkin degeri yazardi).
// Delegenin durumunda ikonlarda economy yoktur: effectiveCard karti aynen dondurur, sunucunun etkin degeri bozulmaz.
export function cardView(raw, { state = null, owner = '', desk = false } = {}) {
  if (!isObj(raw)) return { card: raw, explain: {} };
  if (desk) return effectiveCard(raw, state, owner);
  const { eff, ...card } = raw;
  if (isObj(eff)) return { card: raw, explain: eff, plain: card };
  const r = effectiveCard(raw, state, owner);
  return { card: r.card, explain: r.explain, plain: card };
}

// Bagli ekonomide derece aylar icinde de kayar (model.off): taban ve tesis payi ekrandaki dereceyi tek basina vermez. Doner: kayma
// basamagi (", zamanla -2" yazisi) ya da ''.
function overTime(value, row) {
  const b = levelIndex(row.base);
  const v = levelIndex(value);
  if (b < 0 || v < 0) return '';
  const d = v - Math.min(LEVELS.length - 1, Math.max(0, b + Math.trunc(row.sum)));
  return d ? t(', zamanla {d}', ', over time {d}', { d: signed1(d) }) : '';
}

// Derece satirinin dokumu: "Yüksek (taban Orta, +1)". row: explain satiri (yoksa duz deger).
export function levelDetail(value, row) {
  const name = levelLabel(value);
  if (!row) return name;
  if (row.applied === false && row.reason === 'noBase') {
    const n = (row.parts || []).length + (row.other ? 1 : 0);
    return t('Taban girilmedi, {n} etki bekliyor', n === 1 ? 'No base set, 1 effect waiting' : 'No base set, {n} effects waiting', { n });
  }
  if (!num(row.sum) || !row.sum) return name;
  return t('{v} (taban {b}, {s})', '{v} (base {b}, {s})', { v: name || '?', b: levelLabel(row.base) || '?', s: signed1(row.sum) + overTime(value, row) });
}

// Etki notu derece satirinin yaninda: "şu an Yüksek (+1)" (etki yoksa '')
// shown: bagli ekonomide ekrandaki derece (aylik kaymasiyla); verilmezse tesis etkili derece.
export function levelNowNote(row, shown = row && row.value) {
  if (!row || row.applied !== true || !num(row.sum) || !row.sum) return '';
  return t('şu an {v} ({s})', 'now {v} ({s})', { v: levelLabel(shown), s: signed1(row.sum) + overTime(shown, row) });
}

// ---------------------------------------------------------------- harita rozeti (SPEC-v36 6.2)

// Rozetin modeli; rozet yoksa null. Kaynak: Kriz Masasinin ham economy alani ya da sahibin delegasyonuna gelen economyView (rakam
// ya da etki tasiyorsa). Rakip delegenin economyView'unda yalniz tur, sahip ve durum vardir: rozet yalniz isgal ve abluka isaretidir. Yon, tesis calisiyormus
// gibi (nominal) yazilir; kosul cizgiyle gosterilir (kesik cerceve, ustu cizili).
//   money: 'up' | 'down' | 'flat' | null, stab: 'up' | 'down' | null, other: baska derece etkisi var mi
//   figures: gelir ya da gider girilmis mi ('flat' iken ipucu "rakam girilmedi" ile "net sifir"i ayirir)
export function ecoBadgeModel(it) {
  if (!it || it.type !== 'marker') return null;
  let e = null;
  if (isObj(it.economy)) e = it.economy;
  else if (isObj(it.economyView) && (it.economyView.income !== undefined || it.economyView.upkeep !== undefined || Array.isArray(it.economyView.effects))) e = it.economyView;
  const condition = e || isObj(it.economyView) ? conditionOf(it) : 'ok';
  // isgal ve abluka isareti: tesisin halini goren herkeste (rakip delegede rakamsiz, yalniz isaret)
  const siege = condition === 'occupied' || condition === 'blockaded' ? condition : null;
  if (!e && siege) e = it.economyView;
  if (!e || !economyKind(e.kind)) return null;
  const figures = isObj(it.economy) || e.income !== undefined || e.upkeep !== undefined || Array.isArray(e.effects);
  const amt = (v) => (num(v) && v > 0 ? v : 0);
  const nominal = amt(e.income) - amt(e.upkeep);
  const effects = normalizeEffects(e.effects) || [];
  const stabSum = effects.filter((x) => x.section === 'welfare' && x.key === 'stability').reduce((n, x) => n + x.amount, 0);
  return {
    owner: typeof e.owner === 'string' ? e.owner : '',
    condition, siege,
    money: !figures ? null : nominal > 0 ? 'up' : nominal < 0 ? 'down' : (effects.length ? null : 'flat'),
    stab: stabSum > 0 ? 'up' : stabSum < 0 ? 'down' : null,
    other: effects.some((x) => !(x.section === 'welfare' && x.key === 'stability')),
    nominal, net: facilityNet({ id: it.id, economy: e, status: it.status }, SIEGE && isObj(it.economy) ? SIEGE.map : null), effects,
    figures: amt(e.income) > 0 || amt(e.upkeep) > 0,
  };
}

// Ipucu satiri: "Botsvana · ayda +2,6 Mn Rand · Genel istikrar +1 · Hasarlı: yarısı"
export function ecoTipText(m, { name = '', currency = '' } = {}) {
  if (!m) return '';
  const parts = [name || t('Sahipsiz', 'No owner')];
  if (m.nominal) parts.push(t('ayda {v}', '{v} a month', { v: signedMoney(m.nominal, currency) }));
  for (const e of m.effects) parts.push(effectText(e, 1, currency));
  // gelir gidere esitse rakam girilmistir: net sifir (son inceleme)
  if (m.money === 'flat') parts.push(m.figures ? t('ayda net 0', 'net 0 a month') : t('rakam girilmedi', 'no figures yet'));
  const c = conditionShort(m.condition);
  if (c) parts.push(c);
  return parts.join(' · ');
}

// Tarihle kasa islemede atlanan kartlar (session:update yanitinda settle.skipped; SPEC-v36 5, son inceleme). Sunucu nedeni ayirmaz:
// aralik SETTLE_DAYS_MAX gunu asar ya da kasa siniri asilir. Bos liste: ''. En cok 5 ad, kalani sayi.
export function settleSkippedText(skipped, nameOf = (x) => x) {
  const ids = Array.isArray(skipped) ? skipped.filter((x) => typeof x === 'string' && x) : [];
  if (!ids.length) return '';
  const names = ids.slice(0, 5).map((id) => { try { return nameOf(id) || id; } catch { return id; } });
  const rest = ids.length - names.length;
  const list = names.join(', ') + (rest ? t(' ve {n} ülke daha', rest === 1 ? ' and 1 more country' : ' and {n} more countries', { n: rest }) : '');
  return t('Kasa tarihle işlenemedi: {list}. Neden: aralık {max} günden uzun ya da kasa sınırı aşılıyor. Elle işlemek için ülke durumunun "..." menüsündeki "Gelir ve giderleri şimdi işle".',
    ids.length === 1
      ? 'The treasury was not updated with the date: {list}. Reason: more than {max} days, or the treasury limit is exceeded. To process it by hand use "Process income and expenses now" in the "..." menu of the country status.'
      : 'The treasuries were not updated with the date: {list}. Reason: more than {max} days, or the treasury limit is exceeded. To process them by hand use "Process income and expenses now" in the "..." menu of each country status.',
    { list, max: SETTLE_DAYS_MAX });
}

// Son ayin enflasyon kaymasi bu oyun ayina mi ait? Parayi artik kimse kullanmiyorsa ya da ekonomi duruyorsa satirdaki son kayma eskir
// ("son ay" yazisi yalan olur); o zaman ne yon ne neden yazilir. Tarihsiz komitede oldugu gibi kalir.
export function staleDrift(e, gameDate) {
  return !!(isObj(e) && typeof e.drift === 'string' && e.drift && typeof gameDate === 'string' && gameDate && e.drift.slice(0, 7) !== gameDate.slice(0, 7));
}

// Dengede duran butce (SPEC-v49 P-5): kasanin ya da gelirin milyonda birinden kucuk fark yuvarlama artigidir, sifir sayilir
// ("373 Mr lei, ayda -6 lei, azaldı" okunmasin)
export const faint = (d, ...sizes) => num(d) && Math.abs(d) <= Math.max(...sizes.map((x) => (num(x) ? Math.abs(x) : 0))) * 1e-6;
export const steady = (d, ...sizes) => (faint(d, ...sizes) ? 0 : d);
// Aylik net dokumunun kalani: kasasi bos ulkede her ay borca giren (openNet)
export const netNow = (money, budget, blank = false) => steady(blank ? openNet(money) : money.monthly, budget, isObj(money.parts) ? money.parts.inc : null);
export const netLeft = (money, budget, blank = false) => Math.round(netNow(money, budget, blank)) || 0;

// Isaretli kisa tutar: "+2,6 Mn Rand"
export function signedMoney(v, currency = '') {
  if (!num(v)) return '';
  const s = moneyText(Math.abs(v), currency);
  return v < 0 ? `-${s}` : v > 0 ? `+${s}` : s;
}

// ---------------------------------------------------------------- bildirim (SPEC-v36 6.5)

// Izleyicinin gordugu ulkelerin etkin dereceleri ve aylik neti. desk: ham durum (butun kartlar); degilse yalniz delegasyonu oldugu
// kartlar (redactGov updatedAt'i yalniz delegasyona birakir). Doner Map(owner -> { levels: { 'bolum.alan': deger }, monthly, items })
// items: Map(id -> { condition, title }) bu sahibin bagli ikonlari.
export function ecoSnapshot(state, { desk = false } = {}) {
  const out = new Map();
  const govs = state && isObj(state.govs) ? state.govs : {};
  const stateOf = ownerStates(state);
  // ikon -> sahibi (izleyicinin gordugu): baska ulkeye gecen tesis "kaldırıldı" diye yazilmasin
  const owners = new Map();
  for (const it of state && Array.isArray(state.items) ? state.items : []) { const e = viewEconomy(it); if (e && e.owner) owners.set(it.id, e.owner); }
  for (const [owner, raw] of Object.entries(govs)) {
    if (!isObj(raw)) continue;
    if (!desk && !num(raw.updatedAt)) continue;
    const mine = stateOf(owner);
    const card = shownCard(raw, { state: mine, owner, desk });
    // butun derece alanlari (etkisi kalkan alan da karsilastirilir: ikon silinince dokumde artik yoktur)
    const levels = {};
    for (const sec of ['welfare', 'health']) {
      const o = isObj(card[sec]) ? card[sec] : {};
      for (const [key, v] of Object.entries(o)) if (isLevel(v)) levels[`${sec}.${key}`] = v;
    }
    const own = new Map();
    for (const it of mine.items) {
      const e = viewEconomy(it);
      if (e && e.owner === owner) own.set(it.id, { condition: conditionOf(it), title: pick(it, 'title') || it.title || '' });
    }
    const monthly = steady(desk ? pending(mine, owner, '', monthlyView(mine, owner), worldOf(mine, owner)).monthly : viewMonthly(mine, owner, card), isObj(card.econ) ? card.econ.budget : null, card.baseIncome);
    // SPEC-v41 2.3: yorgunluk delegasyona da soylenir (masa ayni sayiyi raporda okur)
    const war = !desk && isObj(raw.calc) && num(raw.calc.warFatigue) ? Math.round(raw.calc.warFatigue) : 0;
    const population = !desk && isObj(card.econ) && num(card.econ.population) ? card.econ.population : null;
    out.set(owner, { levels, monthly, war, population, items: own, owners });
  }
  return out;
}

const VERB = Object.freeze({
  damaged: t('{x} hasar aldı', '{x} was damaged'), destroyed: t('{x} yok edildi', '{x} was destroyed'),
  closed: t('{x} kapatıldı', '{x} was closed'), planned: t('{x} plana döndü', '{x} went back to planned'),
  ok: t('{x} yeniden çalışıyor', '{x} is working again'), removed: t('{x} kaldırıldı', '{x} was removed'),
  occupied: t('{x} işgal altında', '{x} is occupied'), blockaded: t('{x} abluka altında', '{x} is blockaded'),
  moved: t('{x} el değiştirdi', '{x} changed hands'),
  added: t('{x} eklendi', '{x} was added'), changed: t('{x} değişti', '{x} changed'),
});

// Aylik net yazisi: bir birimin altindaki yuvarlama artigi 0'dir ("-0,33 TRY" yazilmasin)
const netText = (v, unit = '') => signedMoney(Math.abs(v) < 1 ? 0 : v, unit) || '0';

// Iki goruntu arasindaki farklar: [{ owner, itemId, cause, title, changes: [{ field, from, to }] }]. Yalniz bagli ikonu degisen
// (durumu, varligi) ya da onlyCauses: false iken herhangi bir degisikligi olan sahip. Etkin derece ya da aylik net degismediyse yok.
// partial: izleyici ikonlarin yalniz gorebildigini goruyor (delegasyon). Orada ikonun gorunumden cikmasi silinme degil gizlenme de
// olabilir; gorunen aylik net de yalniz bu yuzden degisir. Bu yuzden ekleme/cikarmada aylik net yazilmaz; etkin derece (sunucunun
// butun ikonlardan hesapladigi kart) degismediyse bildirim yok (2A inceleme: gizlenen tesis icin "kaldirildi" gidiyordu).
export function ecoDiff(before, after, { onlyCauses = true, partial = false } = {}) {
  const out = [];
  if (!(before instanceof Map) || !(after instanceof Map)) return out;
  for (const [owner, now] of after) {
    const was = before.get(owner);
    if (!was) continue;
    let cause = null;
    const passed = (snap, id) => !!(snap.owners && snap.owners.has(id)); // ikon oteki goruntude baska ulkeye bagliydi
    for (const [id, x] of now.items) {
      const y = was.items.get(id);
      if (!y) { cause = cause || { itemId: id, cause: passed(was, id) ? 'moved' : 'added', title: x.title }; continue; }
      if (y.condition !== x.condition) { cause = { itemId: id, cause: x.condition, title: x.title }; break; }
    }
    if (!cause) for (const [id, y] of was.items) if (!now.items.has(id)) { cause = { itemId: id, cause: passed(now, id) ? 'moved' : 'removed', title: y.title }; break; }
    if (!cause && onlyCauses) continue;
    const changes = [];
    const keys = new Set([...Object.keys(was.levels), ...Object.keys(now.levels)]);
    for (const k of keys) if (was.levels[k] !== now.levels[k] && isLevel(was.levels[k]) && isLevel(now.levels[k])) changes.push({ field: k, from: was.levels[k], to: now.levels[k] });
    const seenOnly = partial && cause && ['added', 'removed', 'moved'].includes(cause.cause);
    if (num(was.war) && num(now.war) && was.war !== now.war) changes.push({ field: 'war', from: was.war, to: now.war });
    // toprak kaybi ya da kazanci: delegasyon ulkesinin buyudugunu ya da kuculdugunu okur (gunluk artis ve savas kaybi bu esigin cok altinda)
    if (num(was.population) && num(now.population) && Math.abs(now.population - was.population) >= 0.01 * was.population) changes.push({ field: 'population', from: was.population, to: now.population });
    // nedensiz degisiklikte yuzde birin altindaki kipirti bildirim degildir ("-136,6 Mn -> -136,5 Mn")
    const tiny = !cause && Math.abs(now.monthly - was.monthly) < 0.01 * Math.max(Math.abs(was.monthly), Math.abs(now.monthly));
    if (!seenOnly && !tiny && num(was.monthly) && num(now.monthly) && netText(was.monthly) !== netText(now.monthly)) changes.push({ field: 'monthly', from: was.monthly, to: now.monthly });
    // istikrar once, aylik net sonda (bildirim en cok iki degisiklik yazar); ekranda ayni yazilan net degisiklik sayilmaz
    const rank = (c) => (c.field === 'population' ? -1 : c.field === 'welfare.stability' || c.field === 'war' ? 0 : c.field === 'monthly' ? 2 : 1);
    changes.sort((a, b) => rank(a) - rank(b));
    if (!changes.length) continue;
    out.push({ owner, ...(cause || { itemId: '', cause: 'changed', title: '' }), changes });
  }
  return out;
}

// Bildirim metni: tek fark "Gaborone Üniversitesi hasar aldı: Botsvana istikrarı Yüksek -> Orta"; birden cok fark tek ozet.
export function ecoNotifyText(diffs, { nameOf = (x) => x, currencyOf = () => '' } = {}) {
  if (!Array.isArray(diffs) || !diffs.length) return '';
  const change = (d, c) => {
    const country = nameOf(d.owner);
    if (c.field === 'monthly') return t('{c} aylık neti {a} → {b}', '{c} monthly net {a} → {b}', { c: country, a: netText(c.from, currencyOf(d.owner)), b: netText(c.to, currencyOf(d.owner)) });
    if (c.field === 'population') return t('{c} nüfusu {a} → {b}', '{c} population {a} → {b}', { c: country, a: moneyText(c.from), b: moneyText(c.to) });
    if (c.field === 'war') return t('{c} savaş yorgunluğu {a} → {b}', '{c} war fatigue {a} → {b}', { c: country, a: c.from, b: c.to });
    if (c.field === 'welfare.stability') return t('{c} istikrarı {a} → {b}', '{c} stability {a} → {b}', { c: country, a: levelLabel(c.from), b: levelLabel(c.to) });
    const [sec, key] = c.field.split('.');
    return t('{c} {f} {a} → {b}', '{c} {f} {a} → {b}', { c: country, f: effectFieldLabel(sec, key), a: levelLabel(c.from), b: levelLabel(c.to) });
  };
  if (diffs.length === 1) {
    const d = diffs[0];
    // ad degistirme dizgisi olarak islenmez ("$&" gibi kaliplar adi bozmasin): degistirme bir islevle
    const head = d.title ? (VERB[d.cause] || VERB.changed).replace('{x}', () => d.title) : '';
    const body = d.changes.slice(0, 2).map((c) => change(d, c)).join(', ');
    return head ? `${head}: ${body}` : body;
  }
  const lines = diffs.slice(0, 3).map((d) => change(d, d.changes[0]));
  const more = diffs.length > 3 ? t(' ve {n} değişiklik daha', diffs.length === 4 ? ' and 1 more change' : ' and {n} more changes', { n: diffs.length - 3 }) : '';
  return t('{n} ülkede etki değişti: {list}{more}', 'Effects changed in {n} countries: {list}{more}', { n: new Set(diffs.map((d) => d.owner)).size, list: lines.join('; '), more });
}

// ---------------------------------------------------------------- ulke durumu ekrani (SPEC-v37 3)

// SPEC-v37 3.3: alanin yonu tek tabloda. 'good' yuksek deger iyi, 'bad' yuksek deger kotu, 'neutral' ne iyi ne kotu (gri cizilir).
// Renk sistemden, bu tablodan turer; kullaniciya hicbir yerde sorulmaz. Her derece alaninin yonu tanimlidir (test denetler).
export const FIELD_DIRECTION = Object.freeze({
  'econ.gdp': 'good', 'econ.gdpGrowth': 'good', 'econ.inflation': 'bad', 'econ.interestRate': 'neutral', 'econ.population': 'neutral',
  'econ.minWage': 'good', 'econ.avgWage': 'good', 'econ.budget': 'good', 'econ.exports': 'good', 'econ.imports': 'neutral',
  'econ.tariff': 'neutral', 'econ.ownership': 'neutral', 'econ.debtLimit': 'neutral', 'econ.debt': 'bad', 'econ.debtDue': 'bad',
  'econ.laborForce': 'neutral', 'econ.employmentRate': 'good', 'econ.employed': 'good', 'econ.subsistence': 'neutral',
  'econ.unemployed': 'bad', 'econ.dependents': 'neutral',
  'welfare.landTransport': 'good', 'welfare.portAccess': 'good', 'welfare.rail': 'good', 'welfare.energyProduction': 'good',
  'welfare.energyDistribution': 'good', 'welfare.water': 'good', 'welfare.mining': 'good', 'welfare.socialServices': 'good',
  'welfare.workingConditions': 'good', 'welfare.manufacturing': 'good', 'welfare.agriculture': 'good', 'welfare.education': 'good',
  'welfare.judiciary': 'good', 'welfare.drugTrafficking': 'bad', 'welfare.corruption': 'bad', 'welfare.forcedLabour': 'bad',
  'welfare.humanTrafficking': 'bad', 'welfare.communications': 'good', 'welfare.governmentControl': 'good',
  'welfare.borderSecurity': 'good', 'welfare.stability': 'good', 'welfare.workday': 'neutral', 'welfare.ruralUrban': 'neutral',
  'welfare.literacy': 'good',
  'health.doctors': 'good', 'health.hospitals': 'good', 'health.infantMortality': 'bad', 'health.lifeExpectancy': 'neutral',
  'health.epidemicRisk': 'bad', 'health.quarantine': 'good', 'health.sanitation': 'good', 'health.housing': 'good',
  'health.fireRisk': 'bad', 'health.famineRisk': 'bad', 'health.cleanWater': 'good', 'health.malnutrition': 'bad',
  'health.childLabour': 'bad',
  'people.age0to14': 'neutral', 'people.age15to64': 'neutral', 'people.age65plus': 'neutral',
  // SPEC-v39 2.4.1: yeni alanlar (omur iyi; oteki notr)
  'econ.foreignOwnership': 'neutral', 'econ.popGrowth': 'neutral', 'welfare.workHours': 'neutral', 'welfare.urbanShare': 'neutral',
  'health.lifeYears': 'good',
  // hesaplanan oran (alan degil; kadranda)
  'calc.unemploymentRate': 'bad',
  // SPEC-v39 5.1: hesaplanan borc gostergeleri
  'calc.debtRatio': 'bad', 'calc.debtLimitUse': 'bad', 'calc.interestToIncome': 'bad',
});

export function fieldDirection(section, key) {
  return FIELD_DIRECTION[`${section}.${key}`] || 'neutral';
}

// Yuzde alanlarinin esikleri [a, b]: 'good' yonde b ve ustu iyi, a ve ustu dikkat, alti risk; 'bad' yonde a ve alti iyi, b ve alti
// dikkat, ustu risk. Esigi olmayan sayi notrdur (yonu varsa yalniz egilim oku renklenir).
const NUMBER_BANDS = Object.freeze({
  'econ.inflation': [5, 15], 'econ.gdpGrowth': [0, 2], 'econ.employmentRate': [40, 60], 'welfare.literacy': [70, 90],
  'health.infantMortality': [2, 5], 'calc.unemploymentRate': [7, 15],
  // SPEC-v39 5.1 ton esikleri
  'calc.debtRatio': [60, 100], 'calc.debtLimitUse': [80, 100], 'calc.interestToIncome': [10, 25],
});

// Iyilik puani (0 kotu, 1 iyi) -> ton: 'good' | 'warn' | 'bad'
export function scoreTone(score) {
  if (!num(score)) return 'neutral';
  return score >= 0.7 ? 'good' : score >= 0.35 ? 'warn' : 'bad';
}

// Alanin iyilik puani; yonu notr ya da olculemeyen alan null. Derecede basamak (yuksek kotu alanda ters), yuzdede esik.
export function fieldScore(section, key, value) {
  const dir = fieldDirection(section, key);
  if (dir === 'neutral') return null;
  if (isLevel(value)) {
    const i = levelIndex(value) / (LEVELS.length - 1);
    return dir === 'good' ? i : 1 - i;
  }
  const band = NUMBER_BANDS[`${section}.${key}`];
  if (!band || !num(value)) return null;
  const [a, b] = band;
  if (dir === 'good') return value >= b ? 0.9 : value >= a ? 0.5 : 0.1;
  return value <= a ? 0.9 : value <= b ? 0.5 : 0.1;
}

export function fieldTone(section, key, value) {
  const s = fieldScore(section, key, value);
  return s === null ? 'neutral' : scoreTone(s);
}

// Tonun yazisi (renk korlugu: renk hic tek basina kalmaz)
export function toneText(tone) {
  if (tone === 'good') return t('iyi', 'good');
  if (tone === 'warn') return t('dikkat', 'watch');
  if (tone === 'bad') return t('risk', 'risk');
  return '';
}

// SPEC-v39 3.2: oran birimi (enflasyon, buyume, faiz, nufus artisi) sifir merkezli gostergedir: { from, to } yuzde (0-100) olarak
// cubugun sifirdan (orta) degere uzanan parcasi; olcek +-50 puan (otesi kirpilir). Oran olmayan alan null.
export function centerGauge(section, key, value) {
  const m = unitMeta(section, key);
  if (!m || m.unit !== 'pct.rate' || !num(value)) return null;
  const x = Math.max(-1, Math.min(1, value / 50));
  const a = 50;
  const b = 50 + x * 50;
  return { from: Math.min(a, b), to: Math.max(a, b), neg: value < 0 };
}

// Olcer dolulugu (0-1): derecede basamak, yuzdede deger (0-100 kirpilir); olculemeyen null
export function gaugeFill(type, value) {
  if (type === 'level') { const i = levelIndex(value); return i < 0 ? null : (i + 1) / LEVELS.length; }
  if (type === 'percent' && num(value)) return Math.min(1, Math.max(0, value / 100));
  return null;
}

// Alanin gosterimi kisa ("12 Mn Pula", "%12,5", "Yüksek"); bos ''
export function valueText(field, value, currency = '') {
  if (value === undefined || value === null || value === '') return '';
  if (!field) return String(value);
  if (field.type === 'level') return levelLabel(value);
  if (field.type === 'money') return moneyText(value, currency);
  if (field.type === 'percent') return percentText(value);
  if (field.type === 'count' && num(value)) return moneyText(value);
  return fieldText(field, value);
}

// SPEC-v37 3.4: egilim. prev: kartin { 'bolum.alan': eskiDeger } haritasi (son degisiklikten onceki taban). base: simdiki taban
// deger. Doner null (prev yok ya da ayni) ya da { dir: 'up' | 'down' | null, from, better: true | false | null }. Karsilastirilamayan
// (metin) degerde dir null: ok cizilmez, "önce X" yazilir.
export function trendOf(prev, section, key, base) {
  const k = `${section}.${key}`;
  if (!isObj(prev) || !Object.prototype.hasOwnProperty.call(prev, k)) return null;
  const from = prev[k];
  if (from === undefined || from === null || from === '' || from === base) return null;
  let d = null;
  if (isLevel(from) && isLevel(base)) d = Math.sign(levelIndex(base) - levelIndex(from));
  else if (num(from) && num(base)) d = Math.sign(base - from);
  if (d === 0 || (d !== null && num(base) && faint(base - from, from))) return null;
  const dir = fieldDirection(section, key);
  const better = d === null || dir === 'neutral' ? null : (d > 0) === (dir === 'good');
  return { dir: d === null ? null : d > 0 ? 'up' : 'down', from, better };
}

// "önce Orta"; SPEC-v39 3.3: sayida degisimin adiyla "önce %10 (+2,5 puan)", "önce 12 Mn (+%5)". at: { section, key, now } (simdiki
// deger; yoksa yalniz "önce X")
// at.rough: baska ulkenin yuvarlanan tutari ("önce ~12 Mn"). at.shown: ekranda yazan etkin deger. Masada prev tabanin eskisidir; etkin deger tabandan farkliysa "taban %6,5 -> %8,1" yazar
// (%13,5'in altinda "önce %6,5 (+1,6 puan)" tutmuyordu).
export function trendText(field, tr, currency = '', at = null) {
  if (!tr) return '';
  const exact = valueText(field, tr.from, currency) || String(tr.from);
  const v = at && at.rough ? near(exact) : exact;
  if (at && at.shown !== undefined && at.now !== undefined && at.now !== null) {
    const now = valueText(field, at.now, currency) || String(at.now);
    if (now !== (valueText(field, at.shown, currency) || String(at.shown))) return t('taban {a} → {b}', 'baseline {a} → {b}', { a: v, b: at.rough ? near(now) : now });
  }
  const d = at && at.section && at.key && !isLevel(tr.from) ? deltaText(at.section, at.key, tr.from, at.now) : '';
  return d ? t('önce {v} ({d})', 'was {v} ({d})', { v, d }) : t('önce {v}', 'was {v}', { v });
}

// SPEC-v37 3.5: adimlayici yalniz sayi olarak saklanan deger ve derecede (metin olarak saklanan sayida yok, kalem var)
export function canStep(type, value) {
  if (type === 'level') return isLevel(value);
  return ['money', 'percent', 'count', 'number'].includes(type) && num(value);
}

// SPEC-v39 3.1: pay olan yuzdeler (0-100) birim tablosundan turer (shared/gov-units.js; tek dogruluk kaynagi)
const SHARE_PERCENT = new Set(Object.entries(GOV_UNITS).filter(([, m]) => m.unit === 'pct.share').map(([id]) => id));
export const isSharePercent = (section, key) => SHARE_PERCENT.has(`${section}.${key}`);

// Adimlayicinin alana gore siniri ve adimi (SPEC-v39 3.1): { min, max, step, big, scaled } (min ya da max null: o yonde sinirsiz).
// Kasa eksiye inebilir; para, kisi ve sayi 0'da durur; pay yuzdeleri 0-100. card verilirse baska alana bagli ust sinir (is gucu <=
// nufus) da uygulanir. Meta araligi yalniz yeni girisi sinirlar: aralik disindaki eski deger oldugu gibi yuklenir ve gosterilir.
export function stepRange(section, key, card = null) {
  const m = unitMeta(section, key);
  const f = section && section !== 'top' ? govField(section, key) : null;
  if (!m || (!f && section && section !== 'top')) return null;
  if (m.unit === 'level' || m.unit === 'text') return null;
  let max = num(m.max) ? m.max : null;
  if (m.maxOf && isObj(card)) {
    const [s, k] = m.maxOf.split('.');
    const lim = isObj(card[s]) ? card[s][k] : undefined;
    if (num(lim) && lim >= 0) max = max === null ? lim : Math.min(max, lim);
  }
  return { min: num(m.min) ? m.min : null, max, step: m.step, big: m.big, scaled: isScaledUnit(m) };
}

// Adimin yeni degeri; adim yoksa (sinir, metin) undefined. Derecede bir basamak. range (stepRange) adimi tasiyorsa: parada ve kiside
// degerin orani yuvarlanmis (kucuk %5, buyuk %25; en az 1), yuzde ve sayida mutlak adim (enflasyon 0,5 / 5, faiz 0,25 / 2). range
// yoksa eski kural: yuzdede 0,5 puan, parada ve kiside %5 yuvarlanmis (en az 1), oteki sayida %5 (en az 0,1). Kisi ve sayi eksiye
// inmez. Sinirdaki deger o yone adim vermez (dugme pasif), sinira yaklasan adim sinirda durur. big: Shift ya da PageUp/PageDown.
export function stepValue(type, value, dir, range = null, { big = false } = {}) {
  if (!canStep(type, value) || !dir) return undefined;
  if (type === 'level') {
    const j = levelIndex(value) + (dir > 0 ? 1 : -1);
    return j < 0 || j >= LEVEL_KEYS.length ? undefined : LEVEL_KEYS[j];
  }
  const lo = range && num(range.min) ? range.min : type === 'count' || type === 'number' ? 0 : -Infinity;
  const hi = range && num(range.max) ? range.max : Infinity;
  if ((dir < 0 && value <= lo) || (dir > 0 && value >= hi)) return undefined;
  let size;
  if (range && num(range.step)) {
    const ratio = big && num(range.big) ? range.big : range.step;
    size = range.scaled ? unitNiceStep(Math.abs(value) * ratio, 1) : ratio;
  } else if (type === 'percent') size = big ? 5 : 0.5;
  else size = unitNiceStep(Math.abs(value) * (big ? 0.25 : 0.05), type === 'number' ? 0.1 : 1);
  let n = value + (dir > 0 ? 1 : -1) * size;
  n = Math.min(hi, Math.max(lo, n));
  n = tidy(n);
  return n !== value && Math.abs(n) < limitOf(type) ? n : undefined;
}

// Sinira gelen dugmenin ipucu: "en çok 100" / "en az 0" (sinir yoksa '')
export function boundText(range, dir) {
  if (!range) return '';
  if (dir > 0 && num(range.max)) return t('en çok {v}', 'at most {v}', { v: fmt({ maximumFractionDigits: 2 }).format(range.max) });
  if (dir < 0 && num(range.min)) return t('en az {v}', 'at least {v}', { v: fmt({ maximumFractionDigits: 2 }).format(range.min) });
  return '';
}

// ---------------------------------------------------------------- resmi kaynak (SPEC-v43 4.1, 4.2)

// Degerin kartta yazili baslangic kaynagi: { key, raw, year, no } | { key, fill: true } (oyun degeri) | { key, est: true } (oyun hesabi) | null. Hesaplanan gostergeler
// dayandiklari alanin kaynagini gosterir; toplam borcu bilinmeyen ulkede borc orani yalniz dis borctandir
const SOURCE_KEY = Object.freeze({ 'calc.unemploymentRate': 'econ.unemployed', 'calc.debtRatio': 'econ.debt', 'calc.totalDebt': 'econ.debt', 'money.inc': 'baseIncome', 'money.exp': 'baseExpense', 'money.int': 'debtRate' });
export function realSource(card, key) {
  if (key === 'econ.gdp' && isObj(card) && Array.isArray(card.est) && card.est.includes(key)) return { key, est: true }; // SPEC-v49: icinde gelirden olculen pay var
  const r = isObj(card) && isObj(card.real) ? card.real : null;
  if (!r) return null;
  const f = isObj(r.f) ? r.f : {};
  const fill = Array.isArray(r.fill) ? r.fill : [];
  let k = SOURCE_KEY[key] || key;
  // dis borc merkezi yonetim borcundan buyukse (Lesotho, Ukrayna) oran da dis borctan gelir
  const above = () => f.loans && f['econ.gdp'] && f.loans[0] / f['econ.gdp'][0] > f[k][0] / 100;
  if (k === 'econ.debt' && k !== key && !fill.includes(k)) {
    if (!f[k] && isObj(card.econ) && num(card.econ.debt)) return null; // ic borcu masanin: toplam resmi degil
    if (!f[k] || above()) k = 'loans';
  }
  if (fill.includes(k)) return { key: k, fill: true };
  if (!Array.isArray(f[k])) return null;
  // yeni kurulan (kurgusal) ulkenin resmi verisi yoktur: oranlari da geldigi yerden devralinir (SPEC-v49 E-2)
  const pay = r.src === 'pay' && (PAY_KEYS.has(k) || (r.from || []).length > 1 || isStateKey(card.id));
  return { key: k, raw: f[k][0], year: f[k][1], no: f[k][2], ...(pay ? { pay } : {}) };
}
// SPEC-v46 3.2: elindeki topragin payiyla hesaplanan buyuklukler resmi sayi gibi gosterilmez
const PAY_KEYS = new Set(['econ.population', 'econ.laborForce', 'econ.gdp', 'econ.exports', 'econ.imports', 'loans']);
export const sourceMark = (s) => (s.fill ? t('oyun değeri', 'game value') : s.pay || s.est || s.moved ? t('oyun hesabı', 'game estimate') : String(s.year));

// SPEC-v49 E-2: kadranin kaynagi. Ekrandaki deger baslangictan ayrildiysa (oyun oynatti ya da masa yazdi) moved: yil onu resmi veri gibi okuturdu.
// d: headlineDials satiri; fx: kur tablosu. Tutarda kurulusun kuru kartta yazmaz: baslangic kuru, krizden onceki kur ve (aylarla kaymadiysa) bugunku kur denenir
const DIAL_SRC = Object.freeze({ unemployment: 'calc.unemploymentRate', debtRatio: 'calc.debtRatio' });
export function dialSource(card, d, fx) {
  const key = d.fieldKey ? `${d.section}.${d.fieldKey}` : DIAL_SRC[d.key] || '';
  const s = realSource(card, key);
  if (!s || s.fill || s.pay || s.est || !s.year) return s;
  const f = card.real.f;
  const like = (v) => num(v) && num(d.value) && (Math.abs(d.value - v) <= Math.abs(v) * 1e-3 + (d.type === 'percent' ? 0.051 : 0) || (d.type !== 'percent' && moneyText(v) === moneyText(d.value)));
  let same = true;
  if (key === 'econ.gdp') {
    const c = card.currency;
    const e = isObj(fx) && isObj(fx.rates) && isObj(fx.rates[c]) ? fx.rates[c] : {};
    const seed = CURRENCIES && typeof CURRENCIES.seedRate === 'function' ? CURRENCIES.seedRate(c) : null;
    same = (c === 'USD' || !c ? [1] : [seed, e.par, e.drift ? null : e.perUsd]).some((r) => num(r) && like(s.raw * r));
  } else if (d.type === 'level') same = LEVEL_KEYS[scoreStep(s.raw)] === d.value;
  else if (d.type === 'percent') same = like(s.key === 'loans' ? (f['econ.gdp'] ? (s.raw / f['econ.gdp'][0]) * 100 : NaN) : s.raw);
  return same ? s : { ...s, moved: true };
}

// ---------------------------------------------------------------- birimler (SPEC-v39 3.2, 3.3)

// Para biriminin gosterimi: gomulu listedeki kodun simgesi (shared/currencies.js; pencere acilirken dinamik yuklenir), kurgusal paranin
// simgesi (settings.fx.custom), yoksa kod; eski serbest ad oldugu gibi ("Pula"). Liste yuklenmediyse kod yazilir.
let CURRENCIES = null;
export function setCurrencyTable(mod) {
  CURRENCIES = mod && typeof mod.currencyByCode === 'function' ? mod : null;
  return !!CURRENCIES;
}
export function currencyUnit(code, fx = null) {
  const c = typeof code === 'string' ? code.trim() : '';
  if (!c) return '';
  const custom = isObj(fx) && Array.isArray(fx.custom) ? fx.custom.find((x) => x && x.code === c) : null;
  if (custom) return custom.symbol || c;
  if (/^[A-Z]{3}$/.test(c) && CURRENCIES) {
    try { const rec = CURRENCIES.currencyByCode(c); if (rec) return rec.symbol || c; } catch { /* liste okunamadi */ }
  }
  return c;
}

// Kartin parasinin 1 USD karsiligi (settings.fx.rates, SPEC-v39 2.3): USD 1; kur yoksa null. Hazir degerlerde kullanilir.
export function perUsdOf(code, fx = null) {
  const c = typeof code === 'string' ? code.trim() : '';
  if (c === 'USD') return 1;
  const r = isObj(fx) && isObj(fx.rates) && isObj(fx.rates[c]) ? fx.rates[c].perUsd : undefined;
  return num(r) && r > 0 ? r : null;
}

// Kutunun disindaki birim yazisi: "Pula /yıl", "%/yıl", "% (yabancı)", "kişi", "/ 10 bin kişi", "saat/gün". Para birimi yoksa "para".
// currency: kartin parasinin gosterimi (currencyUnit). Derece ve metinde ''.
export function unitText(section, key, currency = '') {
  const m = unitMeta(section, key);
  if (!m) return '';
  if (isMoneyUnit(m)) {
    const cur = currency || t('para', 'money');
    return m.period ? `${cur} ${label(PERIOD_LABELS[m.period])}` : cur;
  }
  if (m.unit === 'per') return label(UNIT_LABELS[m.per]);
  const base = UNIT_LABELS[m.unit] ? label(UNIT_LABELS[m.unit]) : '';
  return m.note ? `${base} (${label(m.note)})` : base;
}

// Degerin yaninda kucuk birim eki (deger metni zaten "%12,5" ya da "12 Mn Pula" yazar): donem ("/yıl", "/ay"), kisi, "/ 10 bin kişi",
// "yıl", "saat/gün", payin hangi taraf oldugu ("(yabancı)"). Ek yoksa ''.
export function valueSuffix(section, key) {
  const m = unitMeta(section, key);
  if (!m) return '';
  if ((isMoneyUnit(m) || m.unit === 'pct.rate') && PERIOD_LABELS[m.period]) return label(PERIOD_LABELS[m.period]);
  if (m.note) return `(${label(m.note)})`;
  if (m.unit === 'people') return label(UNIT_LABELS.people);
  if (m.unit === 'per') return label(UNIT_LABELS[m.per]);
  if (m.unit === 'years' || m.unit === 'hours') return label(UNIT_LABELS[m.unit]);
  return '';
}

// Bebek olumu: yuzde saklanir, cip binde karsiligini da yazar ("binde 45 (canlı doğum)"); oteki alanda ''
export function unitNote(section, key, value) {
  const m = unitMeta(section, key);
  if (!m || !m.permille || !num(value)) return '';
  return t('binde {v} (canlı doğum)', '{v} per 1,000 live births', { v: fmt({ maximumFractionDigits: 1 }).format(value * 10) });
}

// Kutudaki sayi (birimsiz): olcek seciliyse olcege bolunmus ("12" Mn), degilse para ve kiside binlik ayiricili, otekinde duz
export function unitNumberText(section, key, value, scale = '') {
  const m = unitMeta(section, key);
  if (!num(value)) return typeof value === 'string' ? value : '';
  if (m && isScaledUnit(m)) {
    if (scale) return fmt({ useGrouping: false, maximumFractionDigits: 6 }).format(tidy(value / scaleFactor(scale)));
    return groupedText(value);
  }
  return inputText(value);
}

// Alanin buyukluge gore secili gelen olcegi ('' | k | M | B | T)
export function defaultScale(section, key, value) {
  return autoScale(unitMeta(section, key), value);
}
export function scaleChoices(section, key) {
  return scalesFor(unitMeta(section, key)).map((s) => ({ key: s.key, label: label(s), factor: s.factor }));
}

// Ekran okuyucunun birimli metni: "12,5 yüzde, yıllık", "12 Mn Pula, yıllık", "5 Mn kişi"
export function spokenValue(section, key, value, currency = '') {
  const m = unitMeta(section, key);
  if (!m || !num(value)) return typeof value === 'string' ? value : '';
  const n = fmt({ maximumFractionDigits: 2 }).format(value);
  const per = m.period === 'year' ? label(SPOKEN_UNITS.year) : m.period === 'month' ? label(SPOKEN_UNITS.month) : '';
  if (isMoneyUnit(m)) return [moneyText(value, currency), per].filter(Boolean).join(', ');
  if (isPctUnit(m)) return [`${n} ${label(SPOKEN_UNITS.pct)}`, per].filter(Boolean).join(', ');
  if (m.unit === 'people') return `${moneyText(value)} ${label(SPOKEN_UNITS.people)}`;
  if (m.unit === 'per') return `${n} ${label(SPOKEN_UNITS[m.per])}`;
  if (m.unit === 'years') return `${n} ${label(SPOKEN_UNITS.years)}`;
  if (m.unit === 'hours') return `${n} ${label(SPOKEN_UNITS.hours)}`;
  return n;
}

// Hazir degerin cip yazisi: "%6", "12 Mn", "8 saat", "72 yıl", "/ 10 bin kişi" birim cipin disinda durdugu icin yalniz sayi ve
// kisaltma; yuzde isaretli
export function presetText(section, key, value) {
  const m = unitMeta(section, key);
  if (!m || !num(value)) return '';
  if (isPctUnit(m)) return percentText(value);
  if (isScaledUnit(m)) return moneyText(value);
  if (m.unit === 'hours') return t('{v} saat', '{v} h', { v: fmt({ maximumFractionDigits: 1 }).format(value) });
  if (m.unit === 'years') return t('{v} yıl', '{v} years', { v: fmt({ maximumFractionDigits: 1 }).format(value) });
  return fmt({ maximumFractionDigits: 2 }).format(value);
}

// Hazir degerler ve neden yoksa nedeni: { chips: [{ value, text }], need: '' | metin, note: '' | metin }
const NEED_TEXT = Object.freeze({
  gdp: t('önce GSYİH\'yi girin', 'enter the GDP first'), population: t('önce nüfusu girin', 'enter the population first'), laborForce: t('önce iş gücünü girin', 'enter the labour force first'),
  avgWage: t('önce ortalama ücreti girin', 'enter the average wage first'), baseExpense: t('önce aylık taban gideri girin', 'enter the monthly base expenses first'),
  derive: t('hesaplamak için ilgili alanlar eksik', 'related fields are missing for the calculation'),
});
export function presetChips(section, key, card, { perUsd = null } = {}) {
  const id = !section || section === 'top' ? key : `${section}.${key}`;
  const p = presetValues(id, card, { perUsd });
  return {
    chips: p.values.map((value) => ({ value, text: p.derive ? t('hesapla: {v}', 'calculate: {v}', { v: presetText(section, key, value) }) : presetText(section, key, value) })),
    need: p.need ? NEED_TEXT[p.need] || '' : '',
    note: p.usdScale ? t('kur yok: tutarlar USD ölçeğinde', 'no exchange rate: amounts on a USD scale') : '',
  };
}

// Degisimin adi (SPEC-v39 3.2): payda puan ("+2,5 puan"), parada ve kiside yuzde ("+%5"), sayida sayi ("+0,5"), derecede basamak.
// Karsilastirilamayan deger ''.
export function deltaText(section, key, from, to) {
  const m = unitMeta(section, key);
  const kind = m ? CHANGE_KIND[m.unit] : '';
  if (kind === 'steps') {
    if (!isLevel(from) || !isLevel(to) || from === to) return '';
    const d = levelIndex(to) - levelIndex(from);
    return t('{v} basamak', d === 1 || d === -1 ? '{v} step' : '{v} steps', { v: signed1(d) });
  }
  if (!num(from) || !num(to) || from === to) return '';
  if (kind === 'points') return t('{v} puan', '{v} pts', { v: fmt({ maximumFractionDigits: 2, signDisplay: 'exceptZero' }).format(tidy(to - from)) });
  if (kind === 'ratio') {
    if (from === 0) return '';
    const r = ((to - from) / Math.abs(from)) * 100;
    const a = fmt({ maximumFractionDigits: Math.abs(r) < 10 ? 1 : 0 }).format(Math.abs(r));
    return t('{s}%{v}', '{s}{v}%', { s: r > 0 ? '+' : '-', v: a });
  }
  if (kind === 'number') return fmt({ maximumFractionDigits: 2, signDisplay: 'exceptZero' }).format(tidy(to - from));
  return '';
}

// Kalem kutusunun okunmasi (SPEC-v39 3.3): yalniz sayi. Para ve kiside kisaltma ("12 Mn") ya da secili olcek ("12" + Mn); yuzdede "%"
// isareti atilir. Doner { value } (bos kutu: value undefined, alan silinir) ya da { error } (sayi degil ya da aralik disi; yazilmaz).
export function parseUnitInput(section, key, text, { scale = '', card = null } = {}) {
  const raw = String(text ?? '').trim();
  if (!raw) return { value: undefined, error: '' };
  const m = unitMeta(section, key);
  const max = isMoneyUnit(m) ? MONEY_MAX : NUMBER_MAX;
  let n = null;
  if (m && isScaledUnit(m)) {
    const suffixed = /[A-Za-zÇĞİÖŞÜçğıöşü]\.?$/.test(raw);
    n = suffixed ? parseAmountText(raw, { max }) : parseNumber(raw, LOCALE_THOUSANDS, max);
    if (n !== null && !suffixed && scale) { const v = n * scaleFactor(scale); n = Math.abs(v) >= 1e9 ? Math.round(v) : tidy(v); } // tidy buyuk sayida kayar
  } else {
    n = parseNumber(raw);
  }
  if (n === null || Math.abs(n) >= max) {
    return { error: t('Yalnız sayı; açıklama için "Komitenin kendi satırları"na not ekleyin.', 'Numbers only; add a note to the committee rows for an explanation.') };
  }
  const r = stepRange(section, key, card);
  if (r && num(r.min) && n < r.min) return { error: t('En az {v}', 'At least {v}', { v: fmt({ maximumFractionDigits: 2 }).format(r.min) }) };
  if (r && num(r.max) && n > r.max) return { error: t('En çok {v}', 'At most {v}', { v: fmt({ maximumFractionDigits: 2 }).format(r.max) }) };
  return { value: n, error: '' };
}

// Sayi alaninda saklanan metin degerin ("8-12%") sayi secenekleri: metindeki sayilar ve iki sayi arasindaki orta deger, en cok 5.
// Para ve kiside kisaltma okunur ("8-12 Mn" -> 8 Mn, 10 Mn, 12 Mn). Sayi yoksa bos liste.
export function textChoices(section, key, text) {
  const m = unitMeta(section, key);
  const s = String(text ?? '').replace(/(\d)\s*[-–]\s*(?=\d)/g, '$1 ').replace(/[%]/g, ' ');
  const scaled = m && isScaledUnit(m);
  const suffix = (/([A-Za-zÇĞİÖŞÜçğıöşü]+)\.?\s*$/.exec(s) || [])[1] || '';
  const out = [];
  for (const tok of s.matchAll(/[+\-−]?\d[\d.,]*/g)) {
    let n = scaled && suffix ? parseAmountText(`${tok[0]} ${suffix}`) : parseNumber(tok[0]);
    if (n === null && scaled) n = parseNumber(tok[0]);
    if (n !== null && !out.includes(n)) out.push(n);
  }
  if (out.length === 2) out.splice(1, 0, tidy((out[0] + out[1]) / 2));
  return out.slice(0, 5);
}

// Eski metin alaninin ("72 yıl") sayi kardesine cevrilen degeri; okunamazsa null (SPEC-v39 2.6)
export function legacyValue(section, key, text) {
  return legacyNumber(`${section}.${key}`, text);
}
export const legacySibling = (section, key) => {
  const id = LEGACY_TEXT[`${section}.${key}`];
  if (!id) return null;
  const [s, k] = id.split('.');
  return govField(s, k) ? { section: s, key: k } : null;
};
export { isLegacyText };

// Kartta bos alanin hesaplanan degeri (SPEC-v39 3.5 "H"); hesaplanamiyorsa null
export function derivedValue(section, key, card) {
  return deriveValue(`${section}.${key}`, card);
}

// Grubun eksik alanlari (SPEC-v39 7.2 "Eksik: N"): bos ve hesaplanamayan alanlar; eski metin alanlari eksik sayilmaz (yeni kart onlari
// dogurmaz). derived: bos ama hesaplanan alanlar { key, value } ("hesaplanan" rozetiyle, girissiz).
// SPEC-v39 5.2: borc kalemi varken "Bu yıl ödenecek" hesaplanan satirdir (calc.dueThisYear; verilmezse eksik sayilmaz).
export function groupMissing(group, card, { calc = null } = {}) {
  const o = isObj(card) && isObj(card[group.section]) ? card[group.section] : {};
  const missing = [];
  const derived = [];
  const loans = isObj(card) && Array.isArray(card.loans) && card.loans.length > 0;
  for (const key of group.keys) {
    const v = o[key];
    if (v !== undefined && v !== null && v !== '') continue;
    if (isLegacyText(group.section, key)) continue;
    if (loans && group.section === 'econ' && key === 'debtDue') {
      if (calc && num(calc.dueThisYear)) derived.push({ key, value: calc.dueThisYear });
      continue;
    }
    const d = derivedValue(group.section, key, card);
    if (d !== null) derived.push({ key, value: d }); else missing.push(key);
  }
  return { missing, derived };
}

// SPEC-v37 3.2: ekonomi gruplari (gorunum; veri degismez). Butun econ alanlari tam bir kez gecer (test denetler).
export const ECON_GROUPS = Object.freeze([
  G('budget', 'econ', 'Kasa, ücret ve mülkiyet', 'Treasury, wages and ownership', ['budget', 'minWage', 'avgWage', 'foreignOwnership', 'ownership']),
  G('growth', 'econ', 'Büyüme ve fiyatlar', 'Growth and prices', ['gdp', 'gdpGrowth', 'inflation', 'interestRate']),
  G('trade', 'econ', 'Ticaret', 'Trade', ['exports', 'imports', 'tariff']),
  G('debt', 'econ', 'Borç', 'Debt', ['debt', 'debtLimit', 'debtDue']),
  G('labour', 'econ', 'Nüfus ve iş gücü', 'Population and workforce', ['population', 'popGrowth', 'laborForce', 'employed', 'employmentRate', 'unemployed', 'subsistence', 'dependents']),
]);
export const STATUS_GROUPS = Object.freeze([...ECON_GROUPS, ...FIELD_GROUPS]);

export function groupOfField(section, key) {
  return STATUS_GROUPS.find((g) => g.section === section && g.keys.includes(key)) || null;
}

// Grup karosunun modeli; grupta dolu alan yoksa null (bos grup cizilmez). fields: dolu alanlar sirayla { field, key, value, score,
// tone }; score: olculebilen alanlarin ortalamasi (yoksa null); weakest: en dusuk puanli alan (en az iki olculebilen alan varsa).
export function groupStatus(group, sectionObj) {
  const o = isObj(sectionObj) ? sectionObj : {};
  const fields = [];
  for (const key of group.keys) {
    const v = o[key];
    if (v === undefined || v === null || v === '') continue;
    const f = govField(group.section, key);
    if (!f) continue;
    const score = fieldScore(group.section, key, v);
    fields.push({ field: f, key, value: v, score, tone: score === null ? 'neutral' : scoreTone(score) });
  }
  if (!fields.length) return null;
  const scored = fields.filter((x) => x.score !== null);
  const score = scored.length ? scored.reduce((n, x) => n + x.score, 0) / scored.length : null;
  let weakest = null;
  if (scored.length > 1) for (const x of scored) if (!weakest || x.score < weakest.score) weakest = x;
  return { group, fields, score, tone: score === null ? 'neutral' : scoreTone(score), weakest };
}

// Kasa kac ayda biter: aylik net eksi ve kasa sayi ise ay sayisi (kasa bos ya da eksi: 0); oteki durumda null
export function runwayMonths(budget, monthly) {
  if (!num(budget) || !num(monthly) || monthly >= 0) return null;
  return budget <= 0 ? 0 : budget / -monthly;
}

// Kasa kadraninin tonu, uyariyla ayni esik (v37 inceleme D3): eksi kasa risk; aylik net artida ya da kasa 12 ay ve ustu yeterse
// iyi; 3-12 ay dikkat; 3 ay alti risk. Aylik net bilinmiyorsa (rakip) yalniz eksi kasa renklenir.
export function treasuryTone(budget, monthly) {
  if (!num(budget)) return 'neutral';
  if (budget < 0) return 'bad';
  if (!num(monthly)) return 'neutral';
  const r = runwayMonths(budget, monthly);
  if (r === null || r >= 12) return 'good';
  return r < 3 ? 'bad' : 'warn';
}

// Kasanin yonu: "ayda +₺1 Mr"; bir birimin altindaki net 0'dir (ok cikmaz)
function netSub(monthly, cur, label) {
  if (!num(monthly)) return null;
  const m = Math.round(monthly) || 0;
  return { text: t('ayda {v}', '{v} a month', { v: signedMoney(m, cur) || signedText(0, cur) }), dir: m > 0 ? 'up' : m < 0 ? 'down' : null, tone: m > 0 ? 'good' : m < 0 ? 'bad' : 'neutral', label };
}
// Kasasi bos ulkede her ay borca giren tutarin tamami (eksi), yoksa aylik net: orada yeni borc gelen para sayilmaz (SPEC-v46 1)
export const openNet = (money) => (isObj(money) && num(money.monthly) ? money.monthly - (isObj(money.parts) && num(money.parts.fin) ? money.parts.fin - (money.parts.aid || 0) : 0) : null);
// SPEC-v46 1 (K4): kasasi bos gercek ulkede masaya not ya da ''. Kapisi acilmamis eski kartta kasa tarihle oynamaz (SPEC-v44 9)
export const cashInDebt = (card) => blankCash(card) && isObj(card.model) && isObj(card.model.anc) && card.model.anc.up === 1;
export function blankCashNote(card) {
  if (!blankCash(card)) return '';
  return cashInDebt(card)
    ? t('Kasa boş: aylık açık borca yazılır, fazla birikmez. Bir tutar verince aylık net kasada birikir.', 'The treasury is empty: a monthly shortfall goes into the debt and a surplus does not add up. Give it an amount and the monthly balance builds up in the treasury.')
    : t('Kasa boş: bir tutar verince aylık net birikmeye başlar.', 'The treasury is empty: give it an amount and the monthly balance starts adding up.');
}

// SPEC-v37 3.2: dort manset kadrani: Kasa (aylik net okuyla), Istikrar, GSYIH (buyume okuyla), Issizlik orani ya da Enflasyon
// (hangisi doluysa; calc verilirse ikisi de). Bos kadran yok. card: etkin kart; sum: summaryOf; explain: dokum (istikrarin tabani); netLabel: aylik netin
// adi (NET_LABEL). empty: degeri girilmemis. Kadran: { key, section, fieldKey, type, value, text, tone, sub: { text, dir, tone, label }
// | null, detail }. fieldKey bos: hesaplanan (adim yok).
// SPEC-v39 7.2: calc verilirse "Borç / GSYİH" kadrani (data-stat debtRatio); fx verilirse ({ code, perUsd, was, auto, sym } kartin parasi,
// USD degil) "Kur" kadrani (data-stat fx: "1 $ = 40 ₺", son degisimin oku). Kur yoksa "kur yok".
export function headlineDials(card, sum, explain = {}, { netLabel = '', calc = null, fx = null, dated = true } = {}) {
  if (!isObj(card) || !sum) return [];
  const econ = isObj(card.econ) ? card.econ : {};
  const w = isObj(card.welfare) ? card.welfare : {};
  const cur = sum.currency || '';
  const out = [];
  if (sum.budget !== undefined && sum.budget !== '') {
    const m = num(sum.monthly) ? Math.round(sum.monthly) || 0 : sum.monthly;
    const sub = netSub(sum.monthly, cur, netLabel);
    out.push({ key: 'budget', label: t('Kasa', 'Treasury'), section: 'econ', fieldKey: 'budget', type: 'money', value: sum.budget, text: moneyText(sum.budget, cur), tone: treasuryTone(sum.budget, m), sub, detail: '', ...(sum.rough && num(sum.budget) ? { rough: true } : {}) });
  } else if (sum.own) {
    out.push({ key: 'budget', label: t('Kasa', 'Treasury'), section: 'econ', fieldKey: 'budget', type: 'money', value: null, empty: true, text: t('Kriz Masası henüz girmedi', 'Not entered by the Crisis Staff yet'), tone: 'neutral', sub: netSub(num(sum.open) ? sum.open : sum.monthly, cur, netLabel), detail: '' });
  }
  if (isLevel(w.stability)) {
    const row = explain ? explain['welfare.stability'] : null;
    const detail = row && num(row.sum) && row.sum && row.applied !== false
      ? t('taban {b}, {s}', 'base {b}, {s}', { b: levelLabel(row.base) || '?', s: signed1(row.sum) + overTime(w.stability, row) }) : '';
    out.push({ key: 'stability', label: t('İstikrar', 'Stability'), section: 'welfare', fieldKey: 'stability', type: 'level', value: w.stability, text: levelLabel(w.stability), tone: fieldTone('welfare', 'stability', w.stability), sub: null, detail });
  }
  // SPEC-v41 2.3: 0 iken yok. Tonun esikleri istikrar kuralinin (R1) ilk iki bandi; tarih yoksa sonmez
  const tired = calc && num(calc.warFatigue) ? Math.round(calc.warFatigue) : 0;
  if (tired > 0) {
    out.push({ key: 'war', label: t('Savaş yorgunluğu', 'War fatigue'), section: 'calc', fieldKey: '', type: 'percent', value: tired, text: String(tired), tone: tired >= 45 ? 'bad' : tired >= 20 ? 'warn' : 'neutral',
      sub: dated ? { text: t('sönüyor', 'fading'), dir: 'down', tone: 'good', label: '' } : null, detail: '' });
  }
  if (sum.gdp !== undefined && sum.gdp !== '') {
    const g = econ.gdpGrowth;
    const sub = num(g) ? { text: t('büyüme {v}', 'growth {v}', { v: percentText(g) }), dir: g > 0 ? 'up' : g < 0 ? 'down' : null, tone: fieldTone('econ', 'gdpGrowth', g) } : null;
    out.push({ key: 'gdp', label: t('GSYİH', 'GDP'), section: 'econ', fieldKey: 'gdp', type: 'money', value: sum.gdp, text: moneyText(sum.gdp, cur), tone: 'neutral', sub, detail: '' });
  }
  if (num(sum.unemploymentRate)) {
    out.push({ key: 'unemployment', label: t('İşsizlik oranı', 'Unemployment rate'), section: 'calc', fieldKey: '', type: 'percent', value: sum.unemploymentRate, text: percentText(sum.unemploymentRate), tone: fieldTone('calc', 'unemploymentRate', sum.unemploymentRate), sub: null, detail: '' });
  }
  // SPEC-v39 7.2: Durum ekraninda (calc verilir) enflasyon issizligin yaninda ayri kadrandir; yan panelde yalniz issizlik yoksa
  if (sum.inflation !== undefined && sum.inflation !== '' && (calc || !num(sum.unemploymentRate))) {
    out.push({ key: 'inflation', label: t('Enflasyon', 'Inflation'), section: 'econ', fieldKey: 'inflation', type: 'percent', value: sum.inflation, text: percentText(sum.inflation), tone: fieldTone('econ', 'inflation', sum.inflation), sub: null, detail: '' });
  }
  if (calc && num(calc.debtRatio)) {
    const v = Math.round(calc.debtRatio * 10) / 10;
    const sub = num(calc.foreignShare) ? { text: t('dövizli pay {v}', 'foreign share {v}', { v: percentText(Math.round(calc.foreignShare)) }), dir: null, tone: 'neutral' } : null;
    const detail = calc.debtMissing ? t('{n} kalemin kuru yok', calc.debtMissing === 1 ? '1 item has no rate' : '{n} items have no rate', { n: calc.debtMissing }) : '';
    out.push({ key: 'debtRatio', label: t('Borç / GSYİH', 'Debt / GDP'), section: 'calc', fieldKey: '', type: 'percent', value: v, text: percentText(v), tone: fieldTone('calc', 'debtRatio', v), sub, detail, ...(sum.rough ? { rough: true } : {}) });
  }
  if (fx && fx.code && fx.code !== 'USD') {
    if (num(fx.perUsd) && fx.perUsd > 0) {
      const ch = num(fx.was) && fx.was > 0 && fx.was !== fx.perUsd ? (fx.was / fx.perUsd - 1) * 100 : null;
      // ekranda %0 yazacak degisim yazilmaz ("EUR deger kaybetti %0")
      const sub = ch === null || Math.abs(ch) < 0.05 ? null : {
        text: `${ch > 0 ? t('{c} {v} değer kazandı', '{c} gained {v}', { c: fx.code, v: percentText(Math.abs(Math.round(ch * 10) / 10)) })
          : t('{c} {v} değer kaybetti', '{c} lost {v}', { c: fx.code, v: percentText(Math.abs(Math.round(ch * 10) / 10)) })}${fx.drift ? t(' (son ay, kendiliğinden)', ' (last month, by itself)') : ''}`,
        dir: ch > 0 ? 'up' : 'down', tone: 'neutral',
      };
      out.push({ key: 'fx', label: t('Kur', 'Exchange rate'), section: 'calc', fieldKey: '', type: 'rate', value: fx.perUsd, text: pairText(fx.perUsd, fx.sym || fx.code), tone: 'neutral', sub, detail: '' });
    } else {
      out.push({ key: 'fx', label: t('Kur', 'Exchange rate'), section: 'calc', fieldKey: '', type: 'rate', value: null, text: t('kur yok', 'no rate'), tone: 'warn', sub: null, detail: fx.code });
    }
  }
  return out;
}

const WARN_FACILITY = Object.freeze({
  damaged: t('{x} hasarlı: gelir ve etki yarıda', '{x} is damaged: income and effects halved'),
  closed: t('{x} kapalı: gelir ve etki yok', '{x} is closed: no income or effects'),
});

// SPEC-v37 3.2: uyarilar (sirali; ekran en cok uc gosterir, fazlasi "+n uyarı"). card: etkin kart; sum: summaryOf; facilities:
// influencers satirlari. Uyari: { key, text, tone, group (acilacak karo) | itemId (haritada gosterilecek ikon) }.
// visible: aylik net yalniz gorunen tesislerden (delegasyon, v37 inceleme D12): kasanin bitis suresi "görünen gelirle" diye yazilir.
// SPEC-v39 7.2: calc verilirse borc uyarilari (tavan kullanimi, faiz / gelir, kuru eksik kalem); fxNote verilirse kur uyarisi
// ({ kind: 'legacy' } eski serbest ad, { kind: 'noRate', code } kodun kuru yok).
export function statusWarnings(card, sum, facilities = [], { visible = false, calc = null, fxNote = null } = {}) {
  if (!isObj(card)) return [];
  const out = [];
  const r = sum ? runwayMonths(sum.budget, sum.monthly) : null;
  if (sum && num(sum.budget) && sum.budget < 0) {
    // eksi kasa olgudur (aylik netten bagimsiz): her izleyicide risk (v37 inceleme D3)
    out.push({ key: 'treasury', text: t('Kasa eksi: {v}', 'The treasury is negative: {v}', { v: sum.rough ? near(moneyText(sum.budget, sum.currency || '')) : moneyText(sum.budget, sum.currency || '') }), tone: 'bad', group: 'budget' });
  } else if (r !== null && r < 12) {
    const n = Math.floor(r);
    const text = r <= 0 ? t('Kasa boş', 'The treasury is empty')
      : visible
        ? (n < 1 ? t('Görünen gelirle kasa bu ay biter', 'On visible income the treasury runs out this month')
          : t('Görünen gelirle kasa {n} ayda biter', n === 1 ? 'On visible income the treasury runs out in 1 month' : 'On visible income the treasury runs out in {n} months', { n }))
        : n < 1 ? t('Kasa bu ay biter', 'The treasury runs out this month')
          : t('Kasa {n} ayda biter', n === 1 ? 'The treasury runs out in 1 month' : 'The treasury runs out in {n} months', { n });
    out.push({ key: 'treasury', text, tone: r < 3 ? 'bad' : 'warn', group: 'budget' });
  }
  const levels = [];
  for (const section of ['welfare', 'health']) {
    const o = isObj(card[section]) ? card[section] : {};
    for (const f of GOV_FIELDS[section]) {
      if (f.type !== 'level' || !isLevel(o[f.key]) || fieldTone(section, f.key, o[f.key]) !== 'bad') continue;
      const g = groupOfField(section, f.key);
      // derecenin kendi adi yazilir ("Salgın riski: Yüksek"); "çok yüksek" yalniz gercekten Cok yuksek iken
      levels.push({
        key: `${section}.${f.key}`, tone: 'bad', group: g ? g.key : '',
        text: t('{f}: {v}', '{f}: {v}', { f: label(f), v: levelLabel(o[f.key]) }),
      });
    }
  }
  // istikrar once (oyunun ana olcusu), sonra borc ve kur, sonra tesisler, sonra oteki dereceler
  const stab = levels.findIndex((x) => x.key === 'welfare.stability');
  if (stab >= 0) out.push(...levels.splice(stab, 1));
  out.push(...debtWarnings(calc, fxNote));
  for (const row of Array.isArray(facilities) ? facilities : []) {
    const tpl = WARN_FACILITY[row && row.condition];
    if (!tpl) continue;
    const name = row.title || KIND_LABEL(row.kind) || '?';
    out.push({ key: `item.${row.id}`, text: tpl.replace('{x}', () => name), tone: row.condition === 'closed' ? 'bad' : 'warn', itemId: row.id });
  }
  out.push(...levels);
  return out;
}

// SPEC-v39 5.1, 7.2: borc ve kur uyarilari (tonun esikleri NUMBER_BANDS ile ayni)
export function debtWarnings(calc, fxNote = null) {
  const out = [];
  if (fxNote && fxNote.kind === 'legacy') {
    out.push({ key: 'fx', text: t('Para birimini listeden seçin: kur ve dövizli borç kapalı', 'Choose the currency from the list: exchange rates and foreign debt are off'), tone: 'warn', group: 'debt' });
  } else if (fxNote && fxNote.kind === 'noRate' && fxNote.code) {
    out.push({ key: 'fx', text: t('{c} için kur yok: kuru belirleyin', 'No exchange rate for {c}: set the rate', { c: fxNote.code }), tone: 'warn', group: 'debt' });
  }
  if (!calc) return out;
  const pct = (v) => percentText(Math.round(v));
  // SPEC-v40 E-05: eksi kasa 6 aylik geliri asti
  if (num(calc.defaultMonths)) {
    const n = Math.round(calc.defaultMonths);
    out.push({ key: 'default', group: 'debt', tone: 'bad', text: num(calc.unpaid) // SPEC-v46 Y9: ay basindan beri dis faiz ve anapara ertelenir
      ? t('Borcunu ödeyemiyor: eksi kasa {n} aylık gelir kadar, dış ödemeler ertelendi', 'Cannot pay its debt: the negative treasury equals {n} months of income, foreign payments are put off', { n })
      : t('Borcunu ödeyemiyor: eksi kasa {n} aylık gelir kadar', 'Cannot pay its debt: the negative treasury equals {n} months of income', { n }) });
  } else if (num(calc.unpaid)) out.push({ key: 'default', group: 'debt', tone: 'bad', text: t('Dış borcunu hâlâ ödeyemiyor', 'Still cannot pay its foreign debt') });
  else if (calc.noLender) out.push({ key: 'noLender', group: 'debt', tone: 'bad', text: t('Borç veren kalmadı: açık kasadan düşüyor', 'Nobody lends any more: the shortfall comes out of the treasury') }); // SPEC-v47 B2
  if (num(calc.debtLimitUse) && calc.debtLimitUse >= 80) {
    const over = calc.debtLimitUse >= 100;
    out.push({ key: 'debtLimit', group: 'debt', tone: over ? 'bad' : 'warn',
      text: over ? t('Borç tavanı aşıldı: kullanım {v}', 'Debt limit exceeded: {v} used', { v: pct(calc.debtLimitUse) })
        : t('Borç tavanına yakın: kullanım {v}', 'Close to the debt limit: {v} used', { v: pct(calc.debtLimitUse) }) });
  }
  if (num(calc.interestToIncome) && calc.interestToIncome >= 10) {
    out.push({ key: 'interest', group: 'debt', tone: calc.interestToIncome >= 25 ? 'bad' : 'warn',
      text: t('Faiz yükü gelirin {v} kadarı', 'Interest takes {v} of income', { v: pct(calc.interestToIncome) }) });
  }
  if (num(calc.debtMissing) && calc.debtMissing > 0) {
    out.push({ key: 'debtMissing', group: 'debt', tone: 'warn',
      text: t('{n} borç kaleminin kuru yok: toplama girmedi', calc.debtMissing === 1 ? '1 debt item has no exchange rate: left out of the total' : '{n} debt items have no exchange rate: left out of the total', { n: calc.debtMissing }) });
  }
  return out;
}

// ---------------------------------------------------------------- kur yazimi (SPEC-v39 7.6 gosterim kurali)

// Kurun sayisi: binin ustu tam, altinda en cok 4 anlamli basamak ("40", "18,4", "1,135", "1.374.100")
export function rateNumText(x) {
  if (!num(x)) return '';
  if (Math.abs(x) >= 1000) return fmt({ maximumFractionDigits: 0 }).format(x);
  return fmt({ maximumSignificantDigits: 4 }).format(x);
}
// "1 $ = 40 ₺": sayi 1'den buyuk kalacak yonde ("1 € = 1,135 $"). perUsd: 1 USD kac birim; sym: paranin gosterimi
export function pairText(perUsd, sym, usd = '$') {
  if (!num(perUsd) || perUsd <= 0) return '';
  if (perUsd >= 1) return `1 ${usd} = ${rateNumText(perUsd)} ${sym}`;
  return `1 ${sym} = ${rateNumText(1 / perUsd)} ${usd}`;
}
// "1 A = x B" kalibindaki eski kur notu (SPEC-v39 2.6 "kura uygula"): { a, b, x } ya da null. Kodlar uc buyuk harf, ayni olamaz.
export function parseFxNote(text) {
  const m = /^\s*1\s*([A-Za-z]{3})\s*=\s*([\d.,]+)\s*([A-Za-z]{3})\s*$/.exec(String(text ?? ''));
  if (!m) return null;
  const a = m[1].toUpperCase();
  const b = m[3].toUpperCase();
  const x = parseNumber(m[2], '.') ?? parseNumber(m[2], ',');
  return a !== b && num(x) && x > 0 ? { a, b, x } : null;
}

// ---------------------------------------------------------------- aylik net dokumu (SPEC-v39 4.5)

const NET_PARTS = Object.freeze([
  ['inc', 1, t('Gelir', 'Income')], ['fac', 1, t('Tesisler', 'Facilities')], ['tar', 1, t('Gümrük', 'Tariffs')],
  ['lend', 1, t('Alacak faizi', 'Interest received')], ['army', -1, t('Ordu', 'Army')], ['occ', 1, t('İşgal altındaki iller', 'Occupied provinces')], // SPEC-v46 2
  ['fin', 1, t('Yeni borç (başlangıç açığı)', 'New borrowing (opening deficit)')], // SPEC-v43 3
  ['aid', 1, t('Dış destek (oyun değeri)', 'Foreign support (game value)')], // SPEC-v46 EK-05, SPEC-v47 B3
  ['exp', -1, t('Gider', 'Spending')], ['int', -1, t('İç borç faizi', 'Domestic debt interest')], ['fxi', -1, t('Dış borç faizi', 'Foreign debt interest')],
]);
// Dokum kalemi: kisa yazimin yuvarlamasi netin yaninda gorunur kalirsa ("Gider -1,3 Mn", net -39.964) hane eklenir, en sonda tam
// yazilir; kalemler okununca toplam ekrandaki nete tutar.
export function netItemText(v, net, unit = '') {
  if (!num(v)) return '';
  const a = Math.abs(v);
  const sign = v < 0 ? '-' : v > 0 ? '+' : '';
  const room = Math.max(1, Math.abs(num(net) ? net : 0) * 0.02);
  if (a >= 1e6) {
    const step = a >= 1e12 ? 1e12 : a >= 1e9 ? 1e9 : 1e6;
    for (const d of [1, 2, 3]) {
      const k = 10 ** d;
      if (Math.abs(Math.round((a / step) * k) / k - a / step) * step <= room) {
        return sign + withUnit(fmt({ notation: 'compact', useGrouping: 'always', maximumFractionDigits: d }).format(a), unit);
      }
    }
    if (a < 1e9) return sign + withUnit(fmt({ maximumFractionDigits: 0 }).format(a), unit);
    return sign + withUnit(fmt({ notation: 'compact', useGrouping: 'always', maximumFractionDigits: 3 }).format(a), unit);
  }
  return signedMoney(v, unit);
}

// SPEC-v46 O6: ordu satiri varken resmi giderin savunmayi zaten icerdigi; degeri olmayan ulkede ''
export function militaryNote(card) {
  const m = isObj(card) && isObj(card.real) && isObj(card.real.f) ? card.real.f.mil : null;
  if (!Array.isArray(m) || !num(m[0]) || !card.real.f.baseExpense) return ''; // gideri resmi veriden gelmeyen ulkede yok
  return t('Resmi gider savunmayı zaten içeriyor: GSYİH\'nin {v} kadarı (Dünya Bankası, {y}).', 'The official spending already includes defence: {v} of GDP (World Bank, {y}).', { v: percentText(Math.round(m[0] * 10) / 10), y: m[1] });
}
// SPEC-v49: GSYIH'si girilmemis ulkede ordu satiri oyun hesabidir; nereden bulundugu. est: econView calc.armyEst
export const armyEstNote = (est) => (!est ? '' : est === 'cash' ? t('Ordu gideri oyun hesabıdır: GSYİH ve gelir girilmediği için birliklerin dolar tutarından bulundu.', 'The army cost is a game estimate: GDP and income are not entered, so it comes from the dollar cost of the units.')
  : est === 'expense' ? t('Ordu gideri oyun hesabıdır: GSYİH girilmediği için ülkenin giderinden ve nüfusundan bulundu.', 'The army cost is a game estimate: GDP is not entered, so it is worked out from the spending and population of the country.')
    : t('Ordu gideri oyun hesabıdır: GSYİH girilmediği için ülkenin gelirinden ve nüfusundan bulundu.', 'The army cost is a game estimate: GDP is not entered, so it is worked out from the income and population of the country.'));
// SPEC-v46 2: isgal kalemi iki satirdir: elinden cikan illerin vergisi ve tuttugu illerden gelen. land: { n, held, gain } (held-ui.js withHeld)
function heldParts(v, land, out) {
  const lost = v - land.gain;
  if (land.held && land.gain) out.plus.push({ key: 'occ', label: t('Elde tutulan {n} il', land.held === 1 ? '1 province held' : '{n} provinces held', { n: land.held }), value: land.gain });
  if (land.n && lost) out.minus.push({ key: 'occ', label: t('İşgal altındaki {n} il', land.n === 1 ? '1 occupied province' : '{n} occupied provinces', { n: land.n }), value: lost });
}

// econView money.parts -> artida ve eksi tarafta parcalar [{ key, label, value (isaretli katki) }]; sifir parca yok. Toplam = aylik net.
export function netParts(parts) {
  const p = isObj(parts) && num(parts.aid) ? { ...parts, fin: parts.fin - parts.aid } : isObj(parts) ? parts : {}; // fin dis destegi de icerir
  const out = { plus: [], minus: [] };
  for (const [key, sign, lab] of NET_PARTS) {
    const v = num(p[key]) ? sign * p[key] : 0;
    if (key === 'occ' && p.land) { heldParts(v, p.land, out); continue; }
    if (Math.abs(v) <= Math.max(0.5, 1e-9 * Math.abs(p.inc || 0))) continue; // yuvarlama artigi ("Ordu -₺0", SPEC-v46: acilan eski kart)
    (v > 0 ? out.plus : out.minus).push({ key, label: lab, value: v });
  }
  return out;
}

// ---------------------------------------------------------------- kaldirac onizlemesi (SPEC-v39 6.5)

// Hesaplanan gostergelerin ve alan disi dugumlerin adi (onizleme ve "Neden?" ayni adi yazar; gov-why.js nodeName buradan okur).
// Bag motoru (shared/econ-link.js) yeni bir gosterge eklerse ve adi burada yoksa anahtar uydurma adla yazilmaz (onizlemede "küçük
// değişiklik" sayilir).
export const NODE_NAMES = Object.freeze({
  fx: { label: 'Kur', labelEn: 'Exchange rate' },
  loans: { label: 'Borç kalemleri', labelEn: 'Debt items' },
  relations: { label: 'Dış ilişkiler', labelEn: 'Foreign relations' },
  regions: { label: 'Bölge istikrarı', labelEn: 'Regional stability' },
  baseIncome: { label: 'Aylık taban gelir', labelEn: 'Monthly base income' },
  baseExpense: { label: 'Aylık taban gider', labelEn: 'Monthly base spending' },
  'model.price': { label: 'Fiyat endeksi', labelEn: 'Price index' },
  'calc.totalDebt': { label: 'Toplam borç', labelEn: 'Total debt' },
  'calc.foreignDebt': { label: 'Dış borç yükü', labelEn: 'Foreign debt burden' },
  'calc.unemploymentRate': { label: 'İşsizlik oranı', labelEn: 'Unemployment rate' },
  'calc.debtRatio': { label: 'Borç / GSYİH', labelEn: 'Debt / GDP' },
  'calc.debtLimitUse': { label: 'Borç tavanı kullanımı', labelEn: 'Debt limit use' },
  'calc.interestToIncome': { label: 'Faiz yükü / gelir', labelEn: 'Interest / income' },
  'calc.interestMonthly': { label: 'Aylık faiz', labelEn: 'Monthly interest' },
  'calc.purchasingPower': { label: 'Alım gücü', labelEn: 'Purchasing power' },
  'calc.realRate': { label: 'Reel faiz', labelEn: 'Real interest rate' },
  'calc.gdpPerCapita': { label: 'Kişi başı GSYİH', labelEn: 'GDP per person' },
  'calc.tradeBalance': { label: 'Dış ticaret dengesi', labelEn: 'Trade balance' },
  'calc.dueThisYear': { label: 'Bu yılın anaparası', labelEn: 'Principal due this year' },
  'calc.renewThisYear': { label: 'Bu yıl yenilenecek borç', labelEn: 'Debt renewed this year' },
  'calc.overdraft': { label: 'Eksi kasa (borç)', labelEn: 'Negative treasury (debt)' },
  'money.monthly': { label: 'Aylık net', labelEn: 'Monthly net' },
  'money.fxi': { label: 'Dış borç faizi', labelEn: 'Foreign debt interest' },
  'money.tar': { label: 'Gümrük geliri', labelEn: 'Tariff revenue' },
  'money.inc': { label: 'Vergi geliri', labelEn: 'Tax revenue' },
  'money.exp': { label: 'Kamu gideri', labelEn: 'Public spending' },
  'money.int': { label: 'İç borç faizi', labelEn: 'Domestic debt interest' },
  'money.fac': { label: 'Tesisler', labelEn: 'Facilities' },
  // SPEC-v41
  'money.army': { label: 'Ordu gideri', labelEn: 'Army cost' },
  'money.lend': { label: 'Alacak faizi', labelEn: 'Interest received' },
  'money.fin': { label: 'Yeni borç', labelEn: 'New borrowing' }, // SPEC-v43
  'model.fin': { label: 'Başlangıç açığı', labelEn: 'Opening deficit' },
  'calc.warFatigue': { label: 'Savaş yorgunluğu', labelEn: 'War fatigue' },
  'calc.crisis': { label: 'Siyasi sarsıntı', labelEn: 'Political turmoil' },
  'shocks.war': { label: 'Savaş yorgunluğu', labelEn: 'War fatigue' },
  'shocks.crisis': { label: 'Siyasi sarsıntı', labelEn: 'Political turmoil' },
  'policy.tax': { label: 'Vergi', labelEn: 'Taxes' },
  'policy.spend': { label: 'Kamu harcaması', labelEn: 'Public spending' },
  'model.guests': { label: 'Barınan mülteciler', labelEn: 'Refugees hosted' },
  'ties.sanction': { label: 'Yaptırımlar', labelEn: 'Sanctions' },
  'ties.trade': { label: 'Ticaret anlaşmaları', labelEn: 'Trade agreements' },
  army: { label: 'Ordu', labelEn: 'Army' },
  crises: { label: 'Süren olaylar', labelEn: 'Ongoing events' }, // SPEC-v42
  world: { label: 'Dünya ekonomisi', labelEn: 'World economy' }, // SPEC-v46
  facilities: { label: 'Tesislerin geliri', labelEn: 'Income of facilities' },
  parties: { label: 'Hükümet desteği', labelEn: 'Support for the government' },
});
export function nodeName(key) {
  if (Object.prototype.hasOwnProperty.call(NODE_NAMES, key)) return label(NODE_NAMES[key]);
  const [sec, k] = String(key).split('.');
  const f = k ? govField(sec, k) : null;
  return f ? label(f) : '';
}
// Cumle icinde kucuk harfle ("enflasyon", "genel istikrar"); kisaltma oldugu gibi ("GSYİH büyümesi")
export function nodeNameLower(key) {
  const n = nodeName(key);
  const first = n.split(/[\s/]/)[0];
  return first.length > 1 && first === first.toLocaleUpperCase(LOCALE) ? n : n.slice(0, 1).toLocaleLowerCase(LOCALE) + n.slice(1);
}
// Onizlemede kisa ad (cumle sigsin); yoksa nodeNameLower
const SHORT_NAMES = Object.freeze({
  'econ.inflation': t('enflasyon', 'inflation'), 'econ.gdpGrowth': t('büyüme', 'growth'), 'calc.unemploymentRate': t('işsizlik', 'unemployment'),
  'econ.imports': t('ithalat', 'imports'), 'econ.exports': t('ihracat', 'exports'), 'welfare.stability': t('istikrar', 'stability'),
  'econ.minWage': t('asgari ücret', 'minimum wage'), 'econ.avgWage': t('ortalama ücret', 'average wage'),
});
const effectName = (key) => SHORT_NAMES[key] || nodeNameLower(key);

// Onizlemede tek basina yazilmayan degerler: baska bir satirin aynisi ya da dogrudan sonucu (issiz sayisi -> issizlik orani, ithalat ve
// ihracat -> ticaret dengesi; aylik faiz ve faiz yuku -> aylik net). Degisirlerse onizleme yine de "değişmez" demez.
const EFFECT_TWINS = Object.freeze({
  'econ.unemployed': 'calc.unemploymentRate', 'econ.employed': 'calc.unemploymentRate', 'econ.employmentRate': 'calc.unemploymentRate',
  'calc.tradeBalance': '', 'calc.gdpPerCapita': '', 'calc.gdpPerCapitaUsd': '', 'calc.realRate': '', 'calc.totalDebt': '', 'calc.foreignShare': '',
  'calc.extInterest': '', 'calc.intInterest': '', 'calc.interestMonthly': 'money.monthly', 'calc.interestToIncome': 'money.monthly', 'calc.debtLimitUse': 'calc.debtRatio', 'calc.dueThisYear': '', 'calc.renewThisYear': '', 'calc.debtMissing': '',
  'calc.overdraft': '', 'calc.defaultMonths': '', 'calc.unpaid': '', 'calc.debtLoad': '', 'calc.sinceInterest': '',
});
const CALC_KIND = Object.freeze({
  'calc.unemploymentRate': 'pts', 'calc.debtRatio': 'pts', 'calc.interestToIncome': 'pts', 'calc.realRate': 'pts', 'calc.debtLimitUse': 'pts',
  'calc.foreignShare': 'pts', 'calc.foreignDebt': 'ratio', 'calc.purchasingPower': 'ratio',
});
// Siralama olcusu: tutar ve kiside yuzde degisim; bir puan (enflasyon, buyume, issizlik) yuzde 2, bir derece basamagi yuzde 8 sayilir
const PTS_WEIGHT = 2;
const MINOR = Object.freeze({ 'econ.foreignOwnership': 0.05 }); // gunluk oyunda en az bakilan sonuc: onemlilerin onune gecmesin
const LEVEL_WEIGHT = 8;

// Bir gorunumun (econView) karsilastirilan butun degerleri: kart alanlari (sayi ve derece), gostergeler ve aylik net
function viewNumbers(v) {
  const out = new Map();
  if (!v) return out;
  const card = isObj(v.card) ? v.card : {};
  for (const sec of FIELD_SECTIONS) {
    const o = isObj(card[sec]) ? card[sec] : {};
    for (const f of GOV_FIELDS[sec]) {
      const x = o[f.key];
      if (num(x)) out.set(`${sec}.${f.key}`, { x, kind: f.type === 'percent' ? 'pts' : f.type === 'money' ? 'money' : 'ratio' });
      else if (f.type === 'level' && isLevel(x)) out.set(`${sec}.${f.key}`, { x: levelIndex(x), kind: 'level' });
    }
  }
  const calc = isObj(v.calc) ? v.calc : {};
  for (const [k, x] of Object.entries(calc)) if (num(x)) out.set(`calc.${k}`, { x, kind: CALC_KIND[`calc.${k}`] || 'money' });
  // dis borc yuku: dovizli kalemlerin yerel karsiligi (toplam x dovizli pay)
  if (num(calc.totalDebt) && num(calc.foreignShare)) out.set('calc.foreignDebt', { x: (calc.totalDebt * calc.foreignShare) / 100, kind: 'ratio' });
  if (v.money && num(v.money.monthly)) {
    const p = isObj(v.money.parts) ? v.money.parts : {};
    const of = Math.max(Math.abs(p.inc || 0), Math.abs(p.exp || 0));
    const blank = blankCash(card) || v.money.owed === true; // orada aylik acigin hepsi borca girer: iki ayri satir olmaz
    out.set('money.monthly', { x: blank ? openNet(v.money) : v.money.monthly, kind: 'money', of });
    out.set('money.fin', { x: num(p.fin) && !blank ? p.fin : 0, kind: 'money', of }); // acigi olan ulkede vergi once borclanmayi azaltir (SPEC-v46 K4)
  }
  return out;
}

// Iki gorunum arasindaki butun sonuclar, en etkilisi once. Doner { rows: [{ key, name, text, score }], month: [{ key, name, text }],
// other: bool }. rows: hemen degisenler (puan, yuzde ya da tutar); month: derece hedefi degisenler (ay basinda isler: "istikrar iner");
// other: yazilmayan (cok kucuk, adi olmayan ya da baska satirin aynisi) degisiklik var. self: kaldiracin kendi alani (sayilmaz).
export function viewEffects(before, after, currency = '', { self = '' } = {}) {
  const A = viewNumbers(before);
  const B = viewNumbers(after);
  const rows = [];
  let other = false;
  for (const [key, b] of B) {
    const a = A.get(key);
    if (!a || key === self) continue;
    const d = b.x - a.x;
    if (Math.abs(d) < 1e-9 || Math.abs(d) <= Math.abs(a.x) * 1e-9) continue;
    const twin = EFFECT_TWINS[key];
    if (twin !== undefined && (!twin || B.has(twin))) { other = true; continue; }
    const name = effectName(key);
    let text = '';
    let score = 0;
    if (b.kind === 'pts') {
      score = Math.abs(d) * PTS_WEIGHT;
      if (Math.abs(d) >= 0.005) text = t('{v} puan', '{v} pts', { v: fmt({ maximumFractionDigits: 2, signDisplay: 'exceptZero' }).format(d) });
    } else if (b.kind === 'level') {
      score = Math.abs(d) * LEVEL_WEIGHT;
      text = t('{v} basamak', Math.abs(d) === 1 ? '{v} step' : '{v} steps', { v: signed1(d) });
    } else {
      const base = Math.max(Math.abs(a.x), b.of || 0);
      const r = base ? (d / base) * 100 : 100 * Math.sign(d);
      score = Math.abs(r);
      if (b.kind === 'ratio') {
        if (score >= 0.05) text = t('{s}%{v}', '{s}{v}%', { s: r > 0 ? '+' : '-', v: fmt({ maximumFractionDigits: 1 }).format(score) });
      } else if (score >= 0.001 && Math.abs(d) >= 0.5) text = signedMoney(d, currency);
    }
    if (!text || !name) { other = true; continue; }
    rows.push({ key, name, text, score: score * (MINOR[key] || 1), dir: Math.sign(d) });
  }
  rows.sort((p, q) => q.score - p.score);
  // ay basinda isleyen derece kurallari: hedef (eq) degistiyse
  const month = [];
  const eqA = before && isObj(before.eq) ? before.eq : {};
  const eqB = after && isObj(after.eq) ? after.eq : {};
  const off = after && isObj(after.why) ? after.why : {};
  for (const [key, e] of Object.entries(eqB)) {
    if (key === self || !num(e) || (eqA[key] || 0) === e) continue;
    const now = isObj(off[key]) && num(off[key].off) ? off[key].off : 0;
    const name = effectName(key);
    if (!name) { other = true; continue; }
    month.push({ key, name, dir: Math.sign(e - now), text: e < now ? t('iner', 'goes down') : e > now ? t('çıkar', 'goes up') : t('yerinde kalır', 'stays where it is') });
  }
  return { rows, month, other };
}

// "enflasyon -0,25 puan, aylık net -₺1,2 Mn, büyüme -0,15 puan ve 2 değer daha; ay başında: istikrar iner". Doner { text, more }: more
// yazilmayan sonuc sayisi (0: hepsi yazildi). withMore false ise "ve n değer daha" metne girmez (cagiran dugme olarak cizer). Fark
// yoksa text '' (yalniz cok kucuk fark varsa onu soyler).
export function effectsText(fx, { max = 3, withMore = true } = {}) {
  const shown = fx.rows.slice(0, max).map((r) => `${r.name} ${r.text}`);
  const more = Math.max(0, fx.rows.length - shown.length);
  let now = shown.join(', ');
  if (more && withMore) now = `${now} ${moreText(more)}`;
  const month = fx.month.length ? t('ay başında: {l}', 'at the start of the month: {l}', { l: fx.month.map((r) => `${r.name} ${r.text}`).join(', ') }) : '';
  let text = [now, month].filter(Boolean).join('; ');
  if (!text && fx.other) text = t('yalnız çok küçük bir değişiklik', 'only a very small change');
  return { text, more };
}
export const moreText = (n) => t('ve {n} değer daha', n === 1 ? 'and 1 more value' : 'and {n} more values', { n });
export function previewText(before, after, currency = '', { max = 3, self = '' } = {}) {
  return effectsText(viewEffects(before, after, currency, { self }), { max }).text;
}

// ---------------------------------------------------------------- borc kalemi gosterimi (SPEC-v39 7.4)

// Vade: "30 Haz 2033 (2 yıl)"; oyun tarihi yoksa yalniz tarih; vadesiz ''. Gecmis vade "vadesi geldi".
export function dueText(due, gameDate = '') {
  const d = normalizeGameDate(due);
  if (!d) return '';
  const shown = formatGameDate(d) || d;
  const today = normalizeGameDate(gameDate);
  if (!today) return shown;
  const days = (Date.parse(`${d}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000;
  if (!Number.isFinite(days)) return shown;
  if (days <= 0) return t('{d} (vadesi geldi)', '{d} (due now)', { d: shown });
  if (days < 335) { const m = Math.max(1, Math.round(days / 30.44)); return t('{d} ({n} ay)', m === 1 ? '{d} (1 month)' : '{d} ({n} months)', { d: shown, n: m }); }
  const y = Math.round(days / 365.25);
  return t('{d} ({n} yıl)', y === 1 ? '{d} (1 year)' : '{d} ({n} years)', { d: shown, n: y });
}
// Oyun tarihine yil ekler (vade cipleri: 1, 5, 10, 30 yil). Oyun tarihi yoksa ''.
export function addYears(gameDate, years) {
  const d = normalizeGameDate(gameDate);
  if (!d || !num(years)) return '';
  const [y, m, day] = d.split('-').map(Number);
  const ny = y + years;
  const last = new Date(Date.UTC(2000, m, 0)).getUTCDate();
  const leap = (ny % 4 === 0 && ny % 100 !== 0) || ny % 400 === 0;
  const dd = m === 2 && day === 29 && !leap ? 28 : Math.min(day, last);
  return normalizeGameDate(`${String(ny).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(dd).padStart(2, '0')}`) || '';
}

// ---------------------------------------------------------------- kurulum ve hazir baslangiclar (SPEC-v38 kisim 2.2, SPEC-v39 7.1)

// Tipler, buyuklukler ve kurulum yamasi shared/gov-setup.js'te (SPEC-v42 2.2): sunucu ayni islevle kurar. Burada yalniz yeniden disa aktarilir.
export { START_PROFILES, SETUP_SIZES, SETUP_TUNE, RATE_FOLLOW, startProfile, setupSize, setupPatch, setupView, profilePatch };

// Profil kartinin onizlemesi: istikrar, tonu ve kasanin aylik yonu ('up' | 'down' | null)
export function profilePreview(key) {
  const patch = profilePatch(key);
  if (!patch) return null;
  const net = Math.round(patch.baseIncome - patch.baseExpense - (patch.econ.debt * patch.econ.interestRate) / 1200) || 0;
  const stability = patch.welfare.stability;
  return { stability, tone: fieldTone('welfare', 'stability', stability), net, dir: net > 0 ? 'up' : net < 0 ? 'down' : null };
}
