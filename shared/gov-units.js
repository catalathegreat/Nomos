// Zorby Map: kurgusal Model BM kriz haritasi. Ulke durumu alanlarinin birim tablosu (docs/SPEC-v39.md 3.1-3.5): her alanin birim
// turu, donemi, araligi, kucuk ve buyuk adimi, hazir degerleri, turetilmis olup olmadigi ve giris bicimi. GOV_FIELDS (shared/gov.js)
// degismez; bu tablo yaninda durur ve gov-model.js stepRange / stepValue / SHARE_PERCENT buradan turer (tek dogruluk kaynagi). Hazir
// degerler oyun ici baslangic onerisidir; hicbir gercek ulkenin verisi degildir. Saf modul: DOM, ag, disk ve yerel ayar bilmez;
// etiketler { label, labelEn } olarak durur (istemci label()). Zararsiz egitim yazilimi.
import { GOV_FIELDS, FIELD_SECTIONS, LEVEL_KEYS, GOV_LIMITS } from './gov.js';
import { baseToday, timeFactors } from './economy.js';

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const L = (label, labelEn) => Object.freeze({ label, labelEn });

// ---------------------------------------------------------------- birim turleri (SPEC-v39 3.2)

// money.stock | money.year | money.month | pct.rate | pct.share | pct.tax | people | per | years | hours | level | text

// Birimin degisim adi: yuzde ("+%5"), puan ("+2 puan"), sayi ("+0,5") ya da basamak
export const CHANGE_KIND = Object.freeze({
  'money.stock': 'ratio', 'money.year': 'ratio', 'money.month': 'ratio', people: 'ratio',
  'pct.rate': 'points', 'pct.share': 'points', 'pct.tax': 'points',
  per: 'number', years: 'number', hours: 'number', level: 'steps', text: '',
});

// Kutunun disinda sabit duran birim yazisi. Para birimi kartin kendi parasidir (istemci ekler); burada yalniz donem.
export const UNIT_LABELS = Object.freeze({
  'pct.rate': L('%/yıl', '%/yr'),
  'pct.share': L('%', '%'),
  'pct.tax': L('%', '%'),
  people: L('kişi', 'people'),
  per10k: L('/ 10 bin kişi', 'per 10k people'),
  per100k: L('/ 100 bin kişi', 'per 100k people'),
  years: L('yıl', 'years'),
  hours: L('saat/gün', 'hours/day'),
});
export const PERIOD_LABELS = Object.freeze({ year: L('/yıl', '/yr'), month: L('/ay', '/mo') });
// Ekran okuyucunun birimli metni: "12,5 yüzde, yıllık"
export const SPOKEN_UNITS = Object.freeze({
  pct: L('yüzde', 'percent'), year: L('yıllık', 'a year'), month: L('aylık', 'a month'), people: L('kişi', 'people'),
  per10k: L('10 bin kişide', 'per 10 thousand people'), per100k: L('100 bin kişide', 'per 100 thousand people'),
  years: L('yıl', 'years'), hours: L('saat, günde', 'hours a day'),
});

// ---------------------------------------------------------------- alan meta tablosu (SPEC-v39 3.5)

// 'bolum.alan' -> { unit, period?, per?, min?, max?, maxOf?, step, big, presets?, rel?, input, derived, note?, legacy?, sibling?, split? }
//  step / big: parada ve kiside degerin orani (yuvarlanmis), yuzde ve sayida mutlak adim
//  rel: hazir degerin neye gore hesaplandigi (presetValues); yoksa hazir degerler mutlak
//  input: stepper | split | cards | bar (derece) | legacy (eski metin, salt okunur) | none
//  derived: 'H' kartta bossa hesaplanir, 'B' bagli ekonomide bag payi alir, 'Z' oyun tarihiyle stok olarak degisir
//  maxOf: ust sinir baska bir alanin degeri (is gucu <= nufus; yalniz yeni girisi sinirlar)
const M = (o) => Object.freeze({ ...o, derived: Object.freeze([...(o.derived || [])]), ...(o.presets ? { presets: Object.freeze(o.presets) } : {}) });
const MONEY = { min: 0, step: 0.05, big: 0.25 };
const PEOPLE = { unit: 'people', min: 0, step: 0.05, big: 0.25 };
const LEVEL = M({ unit: 'level', step: 1, big: 1, input: 'bar' });

const TABLE = {
  'econ.gdp': M({ unit: 'money.year', period: 'year', ...MONEY, rel: 'perCapitaUsd', presets: [1000, 8000, 45000], input: 'stepper', derived: ['B', 'Z'] }),
  'econ.gdpGrowth': M({ unit: 'pct.rate', period: 'year', min: -100, max: 1000, step: 0.5, big: 5, presets: [-3, 0, 2, 5, 8], input: 'stepper', derived: ['B'] }),
  'econ.inflation': M({ unit: 'pct.rate', period: 'year', min: -100, max: 1000, step: 0.5, big: 5, presets: [2, 6, 15, 40, 100], input: 'stepper', derived: ['B'] }),
  'econ.interestRate': M({ unit: 'pct.rate', period: 'year', min: -100, max: 1000, step: 0.25, big: 2, presets: [1, 5, 10, 25, 50], input: 'stepper' }),
  'econ.population': M({ ...PEOPLE, presets: [5e6, 30e6, 120e6], input: 'stepper', derived: ['Z'] }),
  'econ.minWage': M({ unit: 'money.month', period: 'month', ...MONEY, rel: 'avgWage', presets: [0.4, 0.5, 0.6], input: 'stepper' }),
  'econ.avgWage': M({ unit: 'money.month', period: 'month', ...MONEY, rel: 'gdpPerCapitaMonth', presets: [0.5, 0.8, 1.2], input: 'stepper' }),
  // kasa eksiye inebilir: alt ve ust sinir yok
  'econ.budget': M({ unit: 'money.stock', step: 0.05, big: 0.25, rel: 'expenseMonths', presets: [1, 3, 6], input: 'stepper', derived: ['Z'] }),
  'econ.exports': M({ unit: 'money.year', period: 'year', ...MONEY, rel: 'gdp', presets: [0.1, 0.25, 0.5], input: 'stepper', derived: ['B'] }),
  'econ.imports': M({ unit: 'money.year', period: 'year', ...MONEY, rel: 'gdp', presets: [0.1, 0.25, 0.5], input: 'stepper', derived: ['B'] }),
  'econ.tariff': M({ unit: 'pct.tax', min: 0, max: 1000, step: 0.5, big: 5, presets: [0, 5, 10, 25], input: 'stepper' }),
  'econ.ownership': M({ unit: 'text', input: 'legacy', sibling: 'econ.foreignOwnership' }),
  'econ.debtLimit': M({ unit: 'money.stock', ...MONEY, rel: 'gdp', presets: [0.6, 0.9, 1.2], input: 'stepper' }),
  'econ.debt': M({ unit: 'money.stock', ...MONEY, rel: 'gdp', presets: [0.3, 0.6, 1.0, 1.5], input: 'stepper' }),
  'econ.debtDue': M({ unit: 'money.year', period: 'year', ...MONEY, rel: 'gdp', presets: [0.03, 0.08, 0.15], input: 'stepper' }),
  'econ.laborForce': M({ ...PEOPLE, maxOf: 'econ.population', rel: 'population', presets: [0.45, 0.5, 0.55], input: 'stepper', derived: ['Z'] }),
  'econ.employmentRate': M({ unit: 'pct.share', min: 0, max: 100, step: 1, big: 10, presets: [40, 55, 70], input: 'stepper', derived: ['H', 'B'] }),
  'econ.employed': M({ ...PEOPLE, maxOf: 'econ.laborForce', rel: 'derive', input: 'stepper', derived: ['H', 'B', 'Z'] }),
  'econ.subsistence': M({ ...PEOPLE, rel: 'laborForce', presets: [0.05, 0.2, 0.4], input: 'stepper', derived: ['Z'] }),
  'econ.unemployed': M({ ...PEOPLE, maxOf: 'econ.laborForce', rel: 'laborForce', presets: [0.05, 0.1, 0.2], input: 'stepper', derived: ['H', 'B', 'Z'] }),
  'econ.dependents': M({ ...PEOPLE, rel: 'derive', input: 'stepper', derived: ['H', 'Z'] }),
  'econ.foreignOwnership': M({ unit: 'pct.share', min: 0, max: 100, step: 1, big: 10, presets: [5, 20, 40], input: 'split', split: 'foreignOwnership', note: L('yabancı', 'foreign'), legacy: 'econ.ownership' }),
  'econ.popGrowth': M({ unit: 'pct.rate', period: 'year', min: -10, max: 10, step: 0.1, big: 1, presets: [-0.5, 0.5, 1.5, 3], input: 'stepper' }),
  'welfare.workday': M({ unit: 'text', input: 'legacy', sibling: 'welfare.workHours' }),
  'welfare.ruralUrban': M({ unit: 'text', input: 'legacy', sibling: 'welfare.urbanShare' }),
  'welfare.literacy': M({ unit: 'pct.share', min: 0, max: 100, step: 1, big: 10, presets: [50, 75, 90, 99], input: 'stepper', derived: ['B'] }),
  'welfare.workHours': M({ unit: 'hours', period: 'day', min: 4, max: 16, step: 0.5, big: 2, presets: [6, 8, 10, 12], input: 'cards', legacy: 'welfare.workday' }),
  'welfare.urbanShare': M({ unit: 'pct.share', min: 0, max: 100, step: 1, big: 10, presets: [20, 45, 70, 90], input: 'split', split: 'urbanShare', note: L('kentsel', 'urban'), legacy: 'welfare.ruralUrban' }),
  'health.doctors': M({ unit: 'per', per: 'per10k', min: 0, step: 0.5, big: 5, presets: [2, 10, 25, 40], input: 'stepper', derived: ['B'] }),
  'health.hospitals': M({ unit: 'per', per: 'per100k', min: 0, step: 0.1, big: 1, presets: [0.5, 2, 5], input: 'stepper', derived: ['B'] }),
  // bebek olumu yuzde olarak saklanir; cip binde karsiligini da yazar (SPEC-v39 3.2)
  'health.infantMortality': M({ unit: 'pct.share', min: 0, max: 100, step: 0.1, big: 1, presets: [0.3, 1, 3, 6], input: 'stepper', permille: true, derived: ['B'] }),
  'health.lifeExpectancy': M({ unit: 'text', input: 'legacy', sibling: 'health.lifeYears' }),
  'health.lifeYears': M({ unit: 'years', min: 20, max: 100, step: 1, big: 5, presets: [55, 65, 72, 80], input: 'stepper', legacy: 'health.lifeExpectancy' }),
  'people.age0to14': M({ unit: 'pct.share', min: 0, max: 100, step: 1, big: 10, input: 'split', split: 'age', derived: ['H'] }),
  'people.age15to64': M({ unit: 'pct.share', min: 0, max: 100, step: 1, big: 10, input: 'split', split: 'age', derived: ['H'] }),
  'people.age65plus': M({ unit: 'pct.share', min: 0, max: 100, step: 1, big: 10, input: 'split', split: 'age', derived: ['H'] }),
  // ust alanlar (bolum disi): taban gelir ve gider aylik
  baseIncome: M({ unit: 'money.month', period: 'month', ...MONEY, rel: 'gdpMonth', presets: [0.15, 0.25, 0.35], input: 'stepper', derived: ['B'] }),
  baseExpense: M({ unit: 'money.month', period: 'month', ...MONEY, rel: 'gdpMonth', presets: [0.15, 0.25, 0.35], input: 'stepper', derived: ['B'] }),
};
// Derece alanlari: alti basamakli cubuk; tabloda ayrica yazilmaz, GOV_FIELDS'ten
for (const sec of FIELD_SECTIONS) {
  for (const f of GOV_FIELDS[sec]) if (f.type === 'level' && !TABLE[`${sec}.${f.key}`]) TABLE[`${sec}.${f.key}`] = LEVEL;
}
export const GOV_UNITS = Object.freeze(TABLE);

// Alanin meta kaydi; bilinmeyen alan null. section bos ya da 'top' ise ust alan (baseIncome, baseExpense).
export function unitMeta(section, key) {
  const id = !section || section === 'top' ? key : `${section}.${key}`;
  return Object.prototype.hasOwnProperty.call(GOV_UNITS, id) ? GOV_UNITS[id] : null;
}

// SPEC-v40 E-18: alanin yazilabilir araligi. Doner: sinir disindaysa { min, max } (olmayan sinir null), icindeyse ya da sayi degilse
// null. Baska alana bagli ust sinirdan (maxOf) burada yalniz "issiz ve calisan is gucunu asamaz" denetlenir; istihdam baglari tabani
// en cok on puan oynattigi icin bagli ekonomide pay birakilir (slack).
export function outOfLimits(section, key, value, card = null, slack = 0) {
  const m = unitMeta(section, key);
  if (!m || m.unit === 'level' || m.unit === 'text' || !num(value)) return null;
  const min = num(m.min) ? m.min : null;
  let max = num(m.max) ? m.max : null;
  let top = max;
  if (m.maxOf === 'econ.laborForce') {
    const lf = field(card, m.maxOf);
    if (num(lf) && lf >= 0) { max = lf; top = lf * (1 + slack); }
  }
  return (min !== null && value < min) || (top !== null && value > top) ? { min, max } : null;
}

export const isMoneyUnit = (m) => !!m && String(m.unit).startsWith('money.');
export const isPctUnit = (m) => !!m && String(m.unit).startsWith('pct.');
// Olcekli (oransal adimli) birim: para ve kisi
export const isScaledUnit = (m) => isMoneyUnit(m) || (!!m && m.unit === 'people');

// Eski metin alanlari ve sayi kardesleri (SPEC-v39 2.4.1): eski alan silinmez, ekranda "eski not" olarak gorunur
export const LEGACY_TEXT = Object.freeze(Object.fromEntries(Object.entries(GOV_UNITS).filter(([, m]) => m.input === 'legacy').map(([id, m]) => [id, m.sibling])));
export const isLegacyText = (section, key) => Object.prototype.hasOwnProperty.call(LEGACY_TEXT, `${section}.${key}`);

// ---------------------------------------------------------------- olcek cipleri (kalemde para ve kisi)

export const SCALES = Object.freeze([
  Object.freeze({ key: 'k', factor: 1e3, ...L('Bin', 'K') }),
  Object.freeze({ key: 'M', factor: 1e6, ...L('Mn', 'M') }),
  Object.freeze({ key: 'B', factor: 1e9, ...L('Mr', 'B') }),
  Object.freeze({ key: 'T', factor: 1e12, ...L('Tn', 'T') }),
]);
export const scaleFactor = (key) => { const s = SCALES.find((x) => x.key === key); return s ? s.factor : 1; };
// Alanin olcek cipleri: parada Bin/Mn/Mr/Tn, kiside Bin/Mn/Mr
export function scalesFor(meta) {
  if (isMoneyUnit(meta)) return SCALES;
  if (meta && meta.unit === 'people') return SCALES.slice(0, 3);
  return [];
}
// Buyukluge gore secili gelen olcek: kutuda tam ve kisa yazilabiliyorsa (en cok uc ondalik) Mn / Mr / Tn; yoksa olceksiz ('')
export function autoScale(meta, value) {
  const list = scalesFor(meta);
  if (!list.length || !num(value) || value === 0) return '';
  const a = Math.abs(value);
  for (const s of [...list].reverse()) {
    if (s.factor < 1e6 || a < s.factor) continue;
    const q = value / s.factor;
    if (Math.abs(Math.round(q * 1000) / 1000 - q) < 1e-9 * Math.max(1, Math.abs(q))) return s.key;
  }
  return '';
}

// ---------------------------------------------------------------- adim

// Kucuk yuvarlak adim: tek anlamli basamak (216 -> 200, 0,115 -> 0,1)
export function niceStep(x, min) {
  if (!(x > 0)) return min;
  const p = 10 ** Math.floor(Math.log10(x));
  return Math.max(min, Math.round(x / p) * p);
}

// Ondalik kaymasini temizler (0,1 + 0,2)
export const tidy = (n) => Math.round(n * 1e6) / 1e6;

// ---------------------------------------------------------------- hazir degerler (SPEC-v39 3.3, 3.5)

const sig2 = (v) => {
  if (!num(v) || v === 0) return v;
  const p = 10 ** (Math.floor(Math.log10(Math.abs(v))) - 1);
  return Math.round(v / p) * p;
};
const pos = (v) => (num(v) && v > 0 ? v : null);
const field = (card, id) => {
  const [sec, key] = id.includes('.') ? id.split('.') : ['', id];
  if (!isObj(card)) return undefined;
  if (!sec) return card[key];
  return isObj(card[sec]) ? card[sec][key] : undefined;
};

// Alanin hazir degerleri. card: kartin (taslak) hali; perUsd: kartin parasinin 1 USD karsiligi (bilinmiyorsa null: tutarlar USD
// olceginde onerilir). Doner { values: [sayi], need: '' | 'gdp' | 'population' | 'laborForce' | 'avgWage' | 'baseExpense' | 'derive',
// usdScale: bool }. need dolu ise once o alan girilmelidir (cip "önce GSYİH" der). Derece, metin ve bolme alani: bos liste.
// Kartin sayi siniri (shared/gov.js): asan hazir deger cip olmaz (yazilsa normalize alani dusururdu). SPEC-v39 karar K-C: para
// alanlarinda sinir 1e21 (GOV_LIMITS.money; IDR, VND, IRR gibi paralarda gercek buyuklukte GSYIH hazirlari cip olur), oteki
// alanlarda 1e15 (GOV_LIMITS.number).
export function presetValues(id, card, opts = {}) {
  const out = presetValuesRaw(id, card, opts);
  const m = GOV_UNITS[id] || null;
  const max = m && typeof m.unit === 'string' && m.unit.startsWith('money') ? GOV_LIMITS.money : GOV_LIMITS.number;
  if (out.values.length) out.values = out.values.filter((v) => num(v) && Math.abs(v) < max);
  return out;
}
function presetValuesRaw(id, card, { perUsd = null } = {}) {
  const m = GOV_UNITS[id] || null;
  const out = { values: [], need: '', usdScale: false };
  if (!m || m.input === 'legacy' || m.unit === 'level') return out;
  const Y = pos(field(card, 'econ.gdp'));
  const N = pos(field(card, 'econ.population'));
  const LF = pos(field(card, 'econ.laborForce'));
  const p = m.presets || [];
  const round = isScaledUnit(m) ? sig2 : (v) => v;
  const need = (k) => { out.need = k; return out; };
  switch (m.rel) {
    case 'perCapitaUsd': {
      if (!N) return need('population');
      const fx = pos(perUsd);
      out.usdScale = !fx;
      out.values = p.map((pc) => round(N * pc * (fx || 1)));
      return out;
    }
    case 'gdp': if (!Y) return need('gdp'); out.values = p.map((r) => round(Y * r)); return out;
    case 'gdpMonth': if (!Y) return need('gdp'); out.values = p.map((r) => round((Y * r) / 12)); return out;
    case 'gdpPerCapitaMonth':
      if (!Y) return need('gdp');
      if (!N) return need('population');
      out.values = p.map((r) => round((Y / N / 12) * r));
      return out;
    case 'avgWage': { const w = pos(field(card, 'econ.avgWage')); if (!w) return need('avgWage'); out.values = p.map((r) => round(w * timeFactors(card).wage * r)); return out; }
    case 'expenseMonths': { const e = pos(baseToday(card, 'baseExpense')); if (!e) return need('baseExpense'); out.values = p.map((r) => round(e * r)); return out; }
    case 'population': if (!N) return need('population'); out.values = p.map((r) => round(N * r)); return out;
    case 'laborForce': if (!LF) return need('laborForce'); out.values = p.map((r) => round(LF * r)); return out;
    case 'derive': { const v = deriveValue(id, card); if (v === null) return need('derive'); out.values = [v]; out.need = ''; out.derive = true; return out; }
    default: out.values = [...p]; return out;
  }
}

// ---------------------------------------------------------------- turetilmis alanlar (H, SPEC-v39 3.5 ve 4.1 adim 1)

const AGE = Object.freeze(['age0to14', 'age15to64', 'age65plus']);

// Yas paylari: dolu olanlar ve eksik tek pay "100 - oteki ikisi" (iki pay doluysa). Doner [a, b, c] (eksik null) ve derived (index)
export function ageShares(card) {
  const p = isObj(card) && isObj(card.people) ? card.people : {};
  const v = AGE.map((k) => (num(p[k]) ? p[k] : null));
  // yalniz bos pay hesaplanir (metin olarak saklanan pay hesaplanmaz)
  const miss = AGE.map((k, i) => (p[k] === undefined || p[k] === null || p[k] === '' ? i : -1)).filter((i) => i >= 0);
  let derived = -1;
  if (miss.length === 1 && v.filter((x) => x !== null).length === 2) {
    const rest = 100 - v.reduce((n, x) => n + (x || 0), 0);
    if (rest >= 0 && rest <= 100) { v[miss[0]] = rest; derived = miss[0]; }
  }
  return { values: v, derived };
}

// Kartta bos alanin hesaplanan degeri; hesaplanamiyorsa (ya da alan dolu ise) null. Kartta deger varsa elle deger kazanir. Kural
// shared/econ-link.js deriveFields ile aynidir (bag motorunun 1. katmani; test/v39-birim.test.js ikisini karsilastirir). Burada ayrica
// yazilmasinin nedeni: bu modul acilista yuklenir, bag motoru para listesini (shared/currencies.js) de getirir.
export function deriveValue(id, card) {
  if (!isObj(card)) return null;
  const own = field(card, id);
  if (own !== undefined && own !== null && own !== '') return null;
  const e = isObj(card.econ) ? card.econ : {};
  const n = (k) => (num(e[k]) ? e[k] : null);
  const empty = (k) => e[k] === undefined || e[k] === null || e[k] === '';
  // gecimlik bos ise 0; metin olarak saklanmissa hesap yok
  const sub = empty('subsistence') ? 0 : n('subsistence');
  switch (id) {
    case 'econ.employed': case 'econ.unemployed': {
      const lf = n('laborForce');
      const other = n(id === 'econ.employed' ? 'unemployed' : 'employed');
      if (lf === null || sub === null || other === null) return null;
      const v = Math.round(lf - other - sub);
      return v >= 0 ? v : null;
    }
    case 'econ.employmentRate': {
      const lf = n('laborForce');
      const emp = n('employed') ?? deriveValue('econ.employed', card);
      if (lf === null || !(lf > 0) || emp === null) return null;
      const v = (emp / lf) * 100;
      return v >= 0 && v <= 100 ? v : null;
    }
    case 'econ.dependents': {
      const pop = n('population');
      const { values } = ageShares(card);
      if (pop === null || values[0] === null || values[2] === null) return null;
      return Math.round((pop * (values[0] + values[2])) / 100);
    }
    case 'people.age0to14': case 'people.age15to64': case 'people.age65plus': {
      const { values, derived } = ageShares(card);
      const i = AGE.indexOf(id.slice(7));
      return derived === i ? values[i] : null;
    }
    default: return null;
  }
}

// ---------------------------------------------------------------- bolme cubugu (SPEC-v39 3.4)

// Toplami 100 olan paylar. Yas: uc pay, iki tutamac; kentsel ve yabanci pay: tek alan, iki pay (kalan ve alan).
export const SPLITS = Object.freeze({
  age: Object.freeze({
    section: 'people', keys: AGE,
    parts: Object.freeze([L('0-14', '0-14'), L('15-64', '15-64'), L('65+', '65+')]),
    presets: Object.freeze([
      Object.freeze({ key: 'young', values: Object.freeze([42, 55, 3]), ...L('Genç', 'Young') }),
      Object.freeze({ key: 'balanced', values: Object.freeze([25, 65, 10]), ...L('Dengeli', 'Balanced') }),
      Object.freeze({ key: 'old', values: Object.freeze([14, 64, 22]), ...L('Yaşlı', 'Ageing') }),
    ]),
  }),
  urbanShare: Object.freeze({ section: 'welfare', keys: Object.freeze(['urbanShare']), parts: Object.freeze([L('Kırsal', 'Rural'), L('Kentsel', 'Urban')]) }),
  foreignOwnership: Object.freeze({ section: 'econ', keys: Object.freeze(['foreignOwnership']), parts: Object.freeze([L('Yerli', 'Domestic'), L('Yabancı', 'Foreign')]) }),
});

// Tutamaci kaydirir: tutamac h, h. ve h+1. paylarin arasindadir; yalniz bu iki pay oynar, toplam bozulmaz. Paylar 0'in altina inmez.
export function moveSplit(values, handle, delta) {
  const v = values.map((x) => (num(x) ? x : 0));
  if (handle < 0 || handle >= v.length - 1 || !num(delta)) return v;
  const d = Math.max(-v[handle], Math.min(v[handle + 1], delta));
  v[handle] = tidy(v[handle] + d);
  v[handle + 1] = tidy(v[handle + 1] - d);
  return v;
}

// Paylarin toplami
export const splitTotal = (values) => tidy(values.reduce((n, x) => n + (num(x) ? x : 0), 0));

// "100'e tamamla": oransal duzeltme, bir ondalik; yuvarlama artigi en buyuk paya. Hepsi bossa esit bolunur.
export function completeTo100(values) {
  const v = values.map((x) => (num(x) && x > 0 ? x : 0));
  const sum = v.reduce((n, x) => n + x, 0);
  if (!(sum > 0)) {
    const part = Math.floor(1000 / v.length) / 10;
    return v.map((_, i) => tidy(i === 0 ? 100 - part * (v.length - 1) : part));
  }
  const out = v.map((x) => Math.round((x / sum) * 1000) / 10);
  const rest = tidy(100 - out.reduce((n, x) => n + x, 0));
  if (rest) { const i = out.indexOf(Math.max(...out)); out[i] = tidy(out[i] + rest); }
  return out.map(tidy);
}

// ---------------------------------------------------------------- eski metinden sayi (SPEC-v39 2.6, 9)

const fold = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/ı/g, 'i');
// Metindeki duz sayilar (ondalik virgul ya da nokta; binlik ayirici yok sayilir): "72,5 yıl" -> [72.5]
function plainNumbers(text) {
  const out = [];
  for (const m of String(text || '').matchAll(/\d+(?:[.,]\d+)?/g)) out.push(Number(m[0].replace(',', '.')));
  return out.filter(num);
}

// Eski metin alanindan yeni sayi alaninin degeri; okunamiyorsa null.
//  "72 yıl" -> lifeYears 72, "8 saat" -> workHours 8, "%80 yerli" -> foreignOwnership 20, "%30 yabancı" -> 30,
//  "%40 kırsal" -> urbanShare 60, "kentsel %45" -> 45. Sozcuksuz pay (hangi taraf belli degil) okunmaz.
export function legacyNumber(id, text) {
  const s = fold(text);
  const nums = plainNumbers(s);
  if (!nums.length) return null;
  const inRange = (v, lo, hi) => (v >= lo && v <= hi ? v : null);
  // sayinin hemen yanindaki sozcuk ("%80 yerli", "yerli %80", "80% domestic")
  const near = (words) => {
    for (const m of s.matchAll(/(\d+(?:[.,]\d+)?)\s*%?\s*([a-z]+)|([a-z]+)\s*[:=]?\s*%?\s*(\d+(?:[.,]\d+)?)/g)) {
      const n = Number((m[1] || m[4]).replace(',', '.'));
      const w = m[2] || m[3];
      if (words.some((x) => w.startsWith(x))) return n;
    }
    return null;
  };
  switch (id) {
    case 'health.lifeExpectancy': return inRange(nums[0], 20, 100);
    case 'welfare.workday': return inRange(nums[0], 4, 16);
    case 'econ.ownership': {
      const f = near(['yabanci', 'foreign']);
      if (f !== null) return inRange(f, 0, 100);
      const d = near(['yerli', 'domestic', 'local', 'ulusal', 'national']);
      return d !== null && d >= 0 && d <= 100 ? tidy(100 - d) : null;
    }
    case 'welfare.ruralUrban': {
      const u = near(['kent', 'urban', 'sehir', 'city']);
      if (u !== null) return inRange(u, 0, 100);
      const r = near(['kirsal', 'rural', 'koy']);
      return r !== null && r >= 0 && r <= 100 ? tidy(100 - r) : null;
    }
    default: return null;
  }
}

export { LEVEL_KEYS };
