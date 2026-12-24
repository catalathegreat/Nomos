// Zorby Map: kurgusal Model BM kriz haritasi. Hukumet kartini komitenin kendi Excel dosyasindan ya da yapistirilan tablodan
// alma (docs/SPEC-v35.md 5). Rakamlar komitenin kendi senaryosudur; burada hicbir gercek ulke verisi hesaplanmaz, yalniz
// komitenin yazdigi hucreler okunur. Saf modul: DOM, ag ve disk bilmez; sonuc gov:update yamasidir (shared/gov.js normalizeGov).
//
// Sayfalar: Politics (alan satirlari, yas dagilimi, dis iliskiler, bolge istikrari), Ministries (kabine), Parties (siyasi
// partiler), Military (yalniz "Personnel Status" blogu: guvenlik kurumlari), Status (olaylar). Roll Call sayfalari ve Military
// birlik blogu alinmaz (yoklama kart verisi degil; birlikler haritadaki birlik sistemindedir).
// Sonuc: { patch, rows, warnings, skipped, counts }. rows onizleme icindir: { sheet, cell, section, key | label, raw, value,
// asText, note }. Uyari ve notlar iki dillidir ({ code, tr, en }); istemci t() ile secer.
// SPEC-v39 8: secenek currencies (shared/currencies.js modulu: matchCurrencyName, seedRate) verilirse para adlari koda eslenir ("Rand"
// -> ZAR, "€" -> EUR) ve baska paradaki tutar iki paranin kuru biliniyorsa (fx: oturumun kur tablosu, yoksa baslangic kuru) kartin
// parasina cevrilir; eslenemeyen ya da kuru bilinmeyen durumda bugunku davranis (serbest ad, metin olarak alinan tutar). Modul para
// listesini kendisi ice aktarmaz: istemcide gov penceresiyle dinamik gelir (SPEC 2.2). Kur notu "1 ZAR = 0.054 USD" kalibina uyarsa
// sonucta fxHint ({ a, b, x }) doner: onizleme "kura uygula" onerir, yazmaz. Eski metin alanlarinin (sahiplik, is gunu, kirsal/kentsel,
// ortalama omur) tek anlamli sayisi yeni sayi alanina gider ("72 years" -> lifeYears 72); okunamayan metin eski alanda kalir.
import { GOV_FIELDS, FIELD_SECTIONS, GOV_LIMITS, normalizeGov, govBytes, GOV_BYTES_MAX, govField, numberLimit } from './gov.js';
import { legacyNumber, outOfLimits } from './gov-units.js';
import { readXlsx, splitAddress, colLetters } from './xlsx.js';
import { isOwnerValue } from './admin1.js';
import { bilingualError } from './i18n.js';

// ---------------------------------------------------------------- metinler

const MSG = {
  fraction: ['Kesir yüzdeye çevrildi', 'Fraction converted to a percentage'],
  plainPercent: ['Yüzde biçimi yok; sayı olduğu gibi alındı (%80 için hücreye 80 ya da %80 yazın)', 'No percent format; the number was taken as is (for 80%, type 80 or 80% in the cell)'],
  asText: ['Sayı olarak okunamadı; metin olarak alındı', 'Could not be read as a number; taken as text'],
  thousands: ['Nokta ya da virgül binlik ayırıcı sayıldı', 'Dots or commas read as thousands separators'],
  scaled: ['Çarpan uygulandı (milyon, milyar)', 'Multiplier applied (million, billion)'],
  power: ['Üslü yazım okundu (1,25E+12)', 'Scientific notation read (1.25E+12)'],
  currencyOther: ['Kartın para biriminden farklı; metin olarak alındı', 'Differs from the sheet currency; taken as text'],
  converted: ['Tutar kurla kartın para birimine çevrildi', 'The amount was converted to the sheet currency at the exchange rate'],
  currencyCode: ['Para birimi listeden eşlendi', 'The currency was matched to the list'],
  legacyNumber: ['Sayı alanına alındı (eski metin alanı yerine)', 'Taken into the number field (instead of the old text field)'],
  computed: ['Hesaplanan değer; kart kendisi hesaplar, alınmadı', 'Computed value; the sheet calculates it, not imported'],
  extra: ['Tanınmayan satır; komitenin kendi satırı olarak alındı', 'Unrecognised row; taken as a committee row'],
  levelText: ['Derece tanınmadı; komitenin kendi satırı olarak alındı', 'Level not recognised; taken as a committee row'],
  regionLevel: ['Bölgenin derecesi tanınmadı; derecesiz alındı', 'Region level not recognised; taken without a level'],
  textLong: ['Metin sınırı aşıyor; kısaltıldı', 'Text exceeds the limit; shortened'],
  valueLong: ['Değer bu alana sığmıyor; komitenin kendi satırı olarak alındı', 'Value does not fit this field; taken as a committee row'],
  limit: ['Değer bu alanın sınırlarının dışında; alınmadı', 'The value is outside the limits of this field; not imported'],
  duplicate: ['Aynı alan ikinci kez geçiyor; ilk değer alındı', 'The same field appears again; the first value was kept'],
  scoreFix: ['Puan 0-10 tam sayıya getirildi', 'Score brought to a whole number from 0 to 10'],
  scoreText: ['Dış ilişki puanı sayı değil; komitenin kendi satırı olarak alındı', 'Relation score is not a number; taken as a committee row'],
  date: ['Tarih komitenin kendi satırı olarak alındı', 'Date taken as a committee row'],
  listCut: ['Liste sınırı aşıldı; fazla satırlar alınmadı', 'List limit exceeded; extra rows were not imported'],
  cabinetHalf: ['Kabine satırında yalnız görev var', 'The cabinet row only has a role'],
  partyRow: ['Parti sayfasında tanınmayan satır; alınmadı', 'Unrecognised row on the parties sheet; not imported'],
  noParties: ['Parti sayfasında "Party Name" satırı bulunamadı', 'No "Party Name" row was found on the parties sheet'],
  securityText: ['Güvenlik kurumunda tanınmayan değer nota yazıldı', 'Unrecognised security institution value written to the note'],
  noPersonnel: ['Askeri sayfada "Personnel Status" bloğu bulunamadı', 'No "Personnel Status" block was found on the military sheet'],
  unitsSkipped: ['Askeri birlik bloğu alınmadı (birlikler haritadaki birlik sistemindedir)', 'The military unit block was not imported (units live in the map unit system)'],
  rollCall: ['Yoklama sayfası alınmadı (kart verisi değil)', 'Roll call sheet not imported (not sheet data)'],
  unknownSheet: ['Tanınmayan sayfa alınmadı', 'Unrecognised sheet not imported'],
  empty: ['Dosyada alınacak bilgi bulunamadı', 'No importable information was found in the file'],
  tooLarge: ['Kart boyutu sınırı aşıyor; kaydedilemez', 'The sheet exceeds the size limit; it cannot be saved'],
  label: ['Etiket bulunamadı', 'No label found'],
};
const note = (code) => ({ code, tr: MSG[code][0], en: MSG[code][1] });

// ---------------------------------------------------------------- etiket sozlugu

// Etiket anahtari: aksan, bosluk, noktalama, iki nokta ve buyuk/kucuk harf yok sayilir; bilinen yazim hatalari duzeltilir
export function labelKey(s) {
  return String(s ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/ı/g, 'i')
    .replace(/[^a-z0-9]/g, '')
    .replace(/lenght/g, 'length')
    .replace(/manifactur/g, 'manufactur')
    .replace(/trafficing/g, 'trafficking')
    .replace(/criminial/g, 'criminal');
}

// Es anlamlilar (EN ve TR). GOV_FIELDS etiketleri de kendiliginden eklenir.
const SYNONYMS = {
  econ: {
    gdp: ['GDP', 'Gross domestic product', 'Gayri safi yurt içi hasıla'],
    gdpGrowth: ['GDP growth', 'Growth rate', 'Büyüme', 'Büyüme oranı'],
    inflation: ['Inflation', 'Inflation rate', 'Enflasyon oranı'],
    interestRate: ['Interest rate', 'Interest rates', 'Interest', 'Faiz', 'Faiz oranı'],
    population: ['Population', 'Total population', 'Toplam nüfus'],
    minWage: ['Monthly minimum wage', 'Minimum wage', 'Asgari ücret', 'Aylık asgari ücret'],
    avgWage: ['Average wage', 'Monthly average wage', 'Ortalama ücret', 'Aylık ortalama ücret'],
    budget: ['Government budget', 'Budget', 'Treasury', 'Bütçe', 'Kasa', 'Devlet bütçesi', 'Hazine'],
    exports: ['Total exports', 'Exports', 'İhracat'],
    imports: ['Total imports', 'Imports', 'İthalat'],
    tariff: ['Tariff rates', 'Tariff rate', 'Tariff', 'Tariffs', 'Gümrük vergisi', 'Gümrük tarifesi'],
    ownership: ['Owned by domestic / foreign', 'Domestic / foreign ownership', 'Ownership', 'Sahiplik', 'Yerli / yabancı sahiplik'],
    debtLimit: ['Debt limit', 'Debt ceiling', 'Borç tavanı', 'Borç limiti'],
    debt: ['Total debt', 'Debt', 'National debt', 'Toplam borç', 'Borç'],
    debtDue: ['Debt to be paid this year', 'Debt due this year', 'Debt due', 'Bu yıl ödenecek borç'],
    laborForce: ['Total labor force', 'Labor force', 'Labour force', 'Total labour force', 'İş gücü', 'İşgücü', 'Toplam iş gücü'],
    employmentRate: ['Formal employment rate', 'Employment rate', 'İstihdam oranı', 'Kayıtlı istihdam oranı'],
    employed: ['Gainfully employed', 'Employed', 'Kayıtlı çalışan', 'Çalışan sayısı'],
    subsistence: ['Subsistence agricultural workers', 'Subsistence farm workers', 'Subsistence farmers', 'Geçimlik tarım çalışanı'],
    unemployed: ['Unemployed', 'İşsiz', 'İşsiz sayısı'],
    dependents: ['Dependents', 'Dependants', 'Bakmakla yükümlü olunan'],
  },
  welfare: {
    landTransport: ['Land transportation', 'Land transport', 'Roads', 'Kara ulaşımı', 'Karayolu'],
    portAccess: ['Foreign port access', 'Port access', 'Liman erişimi', 'Yabancı liman erişimi'],
    rail: ['Rail transportation', 'Rail transport', 'Railways', 'Demiryolu', 'Demiryolu ulaşımı'],
    energyProduction: ['Energy production', 'Enerji üretimi'],
    energyDistribution: ['Energy distribution', 'Enerji dağıtımı'],
    water: ['Water distribution', 'Su dağıtımı'],
    mining: ['Mine efficiency', 'Mining efficiency', 'Maden verimliliği'],
    socialServices: ['Social services', 'Sosyal hizmetler'],
    workingConditions: ['Working conditions', 'Çalışma koşulları'],
    workday: ['Workday length', 'Working day length', 'Work day length', 'Working hours', 'İş günü süresi', 'Çalışma saatleri'],
    manufacturing: ['Manufacturing capacity', 'Manufacturing', 'İmalat kapasitesi', 'İmalat'],
    agriculture: ['Agricultural productivity', 'Agriculture', 'Tarım verimliliği', 'Tarım'],
    education: ['Education', 'Eğitim'],
    judiciary: ['Judicial capacity', 'Judiciary', 'Yargı kapasitesi', 'Yargı'],
    drugTrafficking: ['Drug trafficking', 'Opioids trafficking', 'Opioid trafficking', 'Narcotics trafficking', 'Uyuşturucu kaçakçılığı'],
    corruption: ['Corruption', 'Yolsuzluk'],
    forcedLabour: ['Forced labour', 'Forced labor', 'Zorla çalıştırma'],
    humanTrafficking: ['Human trafficking', 'İnsan kaçakçılığı'],
    communications: ['Communication network', 'Communications', 'İletişim ağı', 'İletişim'],
    governmentControl: ['Government control', 'Devlet denetimi', 'Hükümet denetimi'],
    borderSecurity: ['Border security', 'Sınır güvenliği'],
    stability: ['Overall stability', 'Stability', 'General stability', 'Genel istikrar', 'İstikrar'],
    ruralUrban: ['Rural pop. / urban pop.', 'Rural / urban population', 'Rural / urban', 'Kırsal / kentsel nüfus', 'Kırsal / kentsel'],
    literacy: ['Literacy rate', 'Literacy', 'Okuryazarlık', 'Okuryazarlık oranı'],
  },
  health: {
    doctors: ['Doctors per 10k people', 'Doctors per 10,000 people', 'Doctors', '10 bin kişiye doktor'],
    hospitals: ['Hospitals per 100k people', 'Hospitals per 100,000 people', 'Hospitals', '100 bin kişiye hastane'],
    infantMortality: ['Infant mortality', 'Infant mortality rate', 'Bebek ölümü', 'Bebek ölüm oranı'],
    lifeExpectancy: ['Average life', 'Life expectancy', 'Average lifespan', 'Ortalama ömür', 'Ortalama yaşam süresi'],
    epidemicRisk: ['Epidemic risk', 'Salgın riski'],
    quarantine: ['Quarantine network', 'Karantina ağı'],
    sanitation: ['Urban sanitation', 'Sanitation', 'Kent sağlığı'],
    housing: ['Housing quality', 'Konut kalitesi'],
    fireRisk: ['Fire risk', 'Yangın riski'],
    famineRisk: ['Famine risk', 'Kıtlık riski'],
    cleanWater: ['Clean water access', 'Clean water', 'Temiz suya erişim', 'Temiz su'],
    malnutrition: ['Malnutrition risk', 'Malnutrition', 'Yetersiz beslenme riski', 'Yetersiz beslenme'],
    childLabour: ['Child workers', 'Child labour', 'Child labor', 'Çocuk işçiliği', 'Çocuk işçi'],
  },
  people: {
    age0to14: ['Below the age of 14', 'Under 15', 'Under 14', 'Age 0-14', '0-14', '14 yaş altı', '0-14 yaş'],
    age15to64: ['Between 15-64', '15-64', '15 to 64', 'Age 15-64', '15-64 yaş', '15-64 yaş arası'],
    age65plus: ['65 years and older', '65 and over', '65+', 'Age 65+', '65 yaş ve üstü', '65 yaş üstü'],
  },
};

const LABELS = new Map(); // labelKey -> { section, key }
for (const sec of FIELD_SECTIONS) {
  for (const fd of GOV_FIELDS[sec]) {
    for (const s of [fd.label, fd.labelEn, ...((SYNONYMS[sec] || {})[fd.key] || [])]) {
      const k = labelKey(s);
      if (k && !LABELS.has(k)) LABELS.set(k, { section: sec, key: fd.key });
    }
  }
}
// Bolumde degil kartin ustunde duran aylik taban tutarlar (SPEC-v49 E-3). Bagli ekonomide dosyadaki tutar bugunkudur (server/ops-gov.js)
const FLOWS = new Map([
  ['baseIncome', ['Aylık taban gelir', 'Aylık taban gelir (vergi vb.)', 'Monthly base income', 'Monthly base income (taxes etc.)']],
  ['baseExpense', ['Aylık taban gider', 'Aylık taban gider (maaşlar vb.)', 'Monthly base expenses', 'Monthly base expenses (salaries etc.)', 'Monthly base spending']],
].flatMap(([key, names]) => names.map((n) => [labelKey(n), key])));
export const FLOW_KEYS = Object.freeze(['baseIncome', 'baseExpense']);
// Sozlukteki her etiketin tek bir alana gittigi testte denetlenir
export function labelTarget(label) { return LABELS.get(labelKey(label)) || null; }

const keySet = (...xs) => new Set(xs.map(labelKey));
const META_CURRENCY = keySet('Currency', 'Currency name', 'Para birimi');
const META_CURRENCY_NOTE = keySet('Currency value', 'Exchange rate', 'Currency note', 'Kur', 'Döviz kuru', 'Para birimi değeri');
const COMPUTED = new Map([
  ...[...keySet('Trade balance', 'Balance of trade', 'Dış ticaret dengesi', 'Ticaret dengesi')].map((k) => [k, 'tradeBalance']),
  ...[...keySet('Unemployment rate', 'İşsizlik oranı')].map((k) => [k, 'unemploymentRate']),
]);
const DATE_LABELS = keySet('Date', 'Year', 'Scenario date', 'Tarih', 'Yıl', 'Senaryo tarihi');
const RELATION_HEADERS = keySet('Foreign relations', 'Relations', 'Diplomatic relations', 'Dış ilişkiler', 'İlişkiler');
const REGION_HEADERS = keySet('Region', 'Regions', 'Regional stability', 'Bölge', 'Bölgeler', 'Bölge istikrarı');
const BLOCK_HEADERS = keySet('Age distribution', 'Yaş dağılımı', 'Economic data', 'Economy', 'Ekonomi', 'Ekonomik veriler',
  'Welfare situation', 'Welfare', 'Refah', 'Refah durumu', 'Health situation', 'Health', 'Sağlık', 'Sağlık durumu');
const HEADER_VALUES = keySet('Amount', 'Situation', 'Status', 'Percentage', 'Value', 'Stability', 'Level', 'Score', 'Değer', 'Durum',
  'Miktar', 'Yüzde', 'İstikrar', 'Derece', 'Puan');
const CABINET_HEADERS = keySet('Role', 'Position', 'Ministry', 'Office', 'Title', 'Görev', 'Bakanlık', 'Makam', 'Unvan');
const PARTY_NAME = keySet('Party name', 'Name', 'Party', 'Parti adı', 'Parti', 'Ad');
const PARTY_IDEOLOGY = keySet('Ideology', 'İdeoloji');
const PARTY_MEMBERS = keySet('Members', 'Member', 'Üyeler', 'Üye');
const PARTY_IN_GOV = keySet('In government', 'Government', 'Governing', 'Hükümette', 'İktidarda');
const PERSONNEL = keySet('Personnel status', 'Personel durumu', 'Security institutions', 'Güvenlik kurumları');
const SEC_EFFECTIVENESS = keySet('Effectiveness', 'Etkinlik', 'Etkililik');
const SEC_POLITICIZATION = keySet('Politicization', 'Politicisation', 'Politicalization', 'Siyasallaşma');
const SEC_NOTE = keySet('Note', 'Notes', 'Not', 'Notlar', 'Açıklama');
// "Hukumetten memnuniyet" satiri: Ingilizce adi duzenli ifadeyle taninir (sozcugun kendisi kaynakta metin olarak yazilmaz,
// test/v24-sozcuk bekcisi; shared/gov.js ROWS.security notu)
const isContentLabel = (k) => /^satis/.test(k) || /^memnun/.test(k) || /^hukumettenmemnun/.test(k);
// Alan adlari dizgi olarak yazilmaz (ayni bekci): ozellik erisimiyle yazilir
const SET_EFFECTIVENESS = (row, v) => { row.effectiveness = v; };
const SET_POLITICIZATION = (row, v) => { row.politicization = v; };
const SET_CONTENT = (row, v) => { row.satisfaction = v; };

// ---------------------------------------------------------------- deger ayristirici

const LEVEL_WORDS = new Map([
  ['none', 'none'], ['yok', 'none'],
  ['inadequate', 'inadequate'], ['yetersiz', 'inadequate'],
  ['low', 'low'], ['dusuk', 'low'],
  ['moderate', 'moderate'], ['medium', 'moderate'], ['orta', 'moderate'],
  ['high', 'high'], ['yuksek', 'high'],
  ['veryhigh', 'veryHigh'], ['cokyuksek', 'veryHigh'],
]);
// NONE / INADEQUATE / LOW / MODERATE / HIGH / VERY HIGH (ve Turkceleri) -> LEVELS anahtari; taninmazsa null
export function parseLevel(raw) {
  if (typeof raw !== 'string') return null;
  return LEVEL_WORDS.get(labelKey(raw)) || null;
}

// Sayi metni (ondalik 12 hane): 47.00000000000001 -> '47'
const clean = (n) => Number(Number(n).toPrecision(12));
function numText(n) { return String(clean(n)); }
export function rawText(raw) {
  if (raw === null || raw === undefined) return '';
  if (typeof raw === 'number') return Number.isFinite(raw) ? numText(raw) : '';
  if (typeof raw === 'boolean') return raw ? 'TRUE' : 'FALSE';
  return String(raw).trim();
}
const isBlank = (raw) => rawText(raw) === '';

// Bas grup 0 olamaz: "0.125" ve "0,500" binlik gruplama degil ondaliktir
const groupsOk = (s, sep) => new RegExp(`^[1-9]\\d{0,2}(?:\\${sep}\\d{3})+$`).test(s);

// Rakam dizisi -> { n, thousands } | null. Ayiricilar: iki tur ayirici varsa sondaki ondalik; tek turden birden cok ayirici
// binliktir; tek ayirici ve ardindan tam uc hane, preferThousands ise binliktir ("300.000" -> 300000), degilse ondaliktir.
export function parseNumber(str, { preferThousands = false } = {}) {
  let t = String(str).trim();
  if (/[ '  ]/.test(t)) {
    // bosluk ya da kesme isaretiyle gruplama: "300 000", "1'000'000" (ondalik kismi istege bagli)
    const m = /^([1-9]\d{0,2}(?:[ '  ]\d{3})+)([.,]\d+)?$/.exec(t);
    if (!m) return null;
    return { n: Number(m[1].replace(/\D/g, '') + (m[2] ? `.${m[2].slice(1)}` : '')), thousands: true };
  }
  if (!/^\d(?:[\d.,]*\d)?$/.test(t)) return null;
  const dots = (t.match(/\./g) || []).length;
  const commas = (t.match(/,/g) || []).length;
  if (dots && commas) {
    const dec = t.lastIndexOf('.') > t.lastIndexOf(',') ? '.' : ',';
    const grp = dec === '.' ? ',' : '.';
    const i = t.lastIndexOf(dec);
    if (t.indexOf(dec) !== i) return null;
    const int = t.slice(0, i);
    if (!groupsOk(int, grp)) return null;
    return { n: Number(`${int.split(grp).join('')}.${t.slice(i + 1)}`), thousands: true };
  }
  const sep = dots ? '.' : commas ? ',' : '';
  if (!sep) return { n: Number(t) };
  if (dots + commas > 1) return groupsOk(t, sep) ? { n: Number(t.split(sep).join('')), thousands: true } : null;
  const [a, b] = t.split(sep);
  if (preferThousands && b.length === 3 && groupsOk(t, sep)) return { n: Number(a + b), thousands: true };
  return { n: Number(`${a}.${b}`) };
}

const SCALES = new Map([
  ['thousand', 1e3], ['thousands', 1e3], ['k', 1e3], ['bin', 1e3],
  ['million', 1e6], ['millions', 1e6], ['mn', 1e6], ['m', 1e6], ['mio', 1e6], ['mln', 1e6], ['milyon', 1e6],
  ['billion', 1e9], ['billions', 1e9], ['bn', 1e9], ['milyar', 1e9], ['mr', 1e9], ['mlr', 1e9], ['mrd', 1e9],
  ['trillion', 1e12], ['trillions', 1e12], ['tn', 1e12], ['trilyon', 1e12],
]);
const MONTH_WORDS = new Set(['month', 'months', 'monthly', 'mo', 'ay', 'aylik', 'ayda']);
const PEOPLE_WORDS = new Set(['people', 'persons', 'person', 'inhabitants', 'kisi', 'insan']);
const MONTHLY_FIELDS = new Set(['minWage', 'avgWage', ...FLOW_KEYS]);
const SYMBOLS = '\\p{Sc}';
// Sayidan sonra gelen simge: "12,5 milyar $", "300 ₺", "12 € bn" -> 1 sayi (ve carpan), 2 simge, 3 sozcuk
const TAIL_RE = /^([^\p{Sc}]*\d[^\p{Sc}]*?)\s*(\p{Sc})\s*(\p{L}[^\p{Sc}]*)?$/u;
const PAREN_RE = /^([^()\d]*)\(([^()]*\d[^()]*)\)([^()\d]*)$/; // muhasebe yazimi: parantez eksidir
// [-][simge][-][%] sayi [%] [carpan] [para birimi]. Donem ("/ month", "per month", "a month", "monthly") once ayrilir.
// U+2212 eksi isaretidir; en dash (U+2013) araliktir, metin kalir.
const AMOUNT_RE = new RegExp(String.raw`^([-+])?\s*([${SYMBOLS}])?\s*([-+])?\s*(%)?\s*(\d(?:[\d.,'   ]*\d)?)(?:e([-+]?\d{1,3}))?\s*(%)?\s*`
  + String.raw`(\p{L}[\p{L}.]*(?:\s+\p{L}[\p{L}.]*){0,3})?$`, 'iu');
const PERIOD_RE = /\s*(?:\/|\s(?:per|a)\s)\s*(\p{L}+)\.?$/iu;
const PERIOD_WORD_RE = /\s(monthly|aylık|aylik)$/iu;

// Metin degeri -> { value, currency?, notes } ya da null (sayi olarak okunamadi: metin kalir).
// type: money | percent | count | number; key: alan anahtari (aylik ucret alanlari "/ month" kabul eder)
export function parseAmount(str, type, key = '') {
  let s = String(str).replace(/−/g, '-').replace(/[  ]/g, ' ').replace(/\s+/g, ' ').trim();
  let period = '';
  const pm = PERIOD_RE.exec(s) || PERIOD_WORD_RE.exec(s);
  if (pm && /\d/.test(s.slice(0, pm.index))) { period = pm[1]; s = s.slice(0, pm.index).trim(); }
  if (s.length > 120) return null; // uzun metin tutar degildir (ifadeler karesel taranmasin)
  const paren = type === 'money' || type === 'percent' ? PAREN_RE.exec(s) : null;
  if (paren) s = `-${paren[1]}${paren[2].trim()}${paren[3]}`;
  const tail = TAIL_RE.exec(s);
  if (tail) s = `${tail[1]}${tail[3] ? ` ${tail[3]}` : ''}`;
  const m = AMOUNT_RE.exec(s);
  if (!m) return null;
  const [, sign1, lead, sign2, pctLead, num, power, pctTrail, words] = m;
  const symbol = lead || (tail ? tail[2] : '');
  if (sign1 && sign2) return null;
  const pct = !!(pctLead || pctTrail);
  if (pctLead && pctTrail) return null;
  const notes = [];
  let scale = 1;
  let currency = symbol || '';
  if (words) {
    const parts = words.split(' ');
    const first = labelKey(parts[0]); // "MİLYAR" ve "Mr." de
    if (SCALES.has(first)) { scale = SCALES.get(first); parts.shift(); } else if (first === 'b' || first === 't') return null; // "2,5 B": Turkcede bin, Ingilizcede milyar
    const rest = parts.join(' ').trim();
    if (rest) {
      if (type === 'money' && !currency) currency = rest;
      else if (!(type === 'count' && parts.length === 1 && PEOPLE_WORDS.has(labelKey(rest)))) return null;
    }
  }
  if (period) {
    if (!(type === 'money' && MONTHLY_FIELDS.has(key) && MONTH_WORDS.has(labelKey(period)))) return null;
  }
  if (pct && type !== 'percent') return null;
  if (type === 'percent' && (scale !== 1 || currency)) return null;
  const preferThousands = scale === 1 && !power && (type === 'count' || type === 'money');
  const p = parseNumber(num, { preferThousands });
  if (!p || !Number.isFinite(p.n)) return null;
  if (p.thousands && /[.,]/.test(num)) notes.push(note('thousands'));
  let n = p.n * scale;
  if (scale !== 1) notes.push(note('scaled'));
  if (power) { n *= 10 ** Number(power); notes.push(note('power')); }
  if (sign1 === '-' || sign2 === '-') n = -n;
  n = clean(n);
  if (!(Math.abs(n) < numberLimit(type))) return null; // SPEC-v39 K-C: para 1e21, oteki 1e15
  const out = { value: n, notes };
  if (currency) out.currency = currency.slice(0, GOV_LIMITS.currency);
  return out;
}

// Hucre degeri -> alan degeri. Doner: { value, asText, currency?, notes } ya da null (bos). level alani taninmazsa
// { value: null, notes: [levelText] }: cagiran komitenin satirina yazar.
// percentCell (SPEC-v37 4.4): hucre Excel'de yuzde bicimli (shared/xlsx.js readXlsx sayfanin percent kumesi). Excel %80'i 0.8
// saklar: yalniz bu durumda yuzde alaninda sayi 100 ile carpilir. Duz yazilmis 0.8 %0,8 kalir (eskiden |x| < 1 her zaman kesir
// sayiliyordu: duz 0,8 enflasyon %80 oluyordu).
export function parseFieldValue(raw, field, { percentCell = false } = {}) {
  if (isBlank(raw)) return null;
  const type = field.type;
  if (type === 'level') {
    const lv = parseLevel(typeof raw === 'string' ? raw : rawText(raw));
    return lv ? { value: lv, asText: false, notes: [] } : { value: null, asText: true, notes: [note('levelText')] };
  }
  if (type === 'text') {
    const s = rawText(raw);
    return { value: s.slice(0, GOV_LIMITS.text), asText: false, notes: s.length > GOV_LIMITS.text ? [note('textLong')] : [] };
  }
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    // Excel yuzde bicimli hucreyi kesir olarak saklar (0.12 = %12)
    if (type === 'percent' && percentCell) {
      const v = clean(raw * 100);
      if (Math.abs(v) < numberLimit(type)) return { value: v, asText: false, notes: raw !== 0 ? [note('fraction')] : [] };
    }
    // duz kucuk sayi yuzde alaninda oldugu gibi kalir; onizlemede not dusulur (%0,8 mi %80 mi Kriz Masasi gorur)
    if (type === 'percent' && raw !== 0 && Math.abs(raw) < 1) return { value: clean(raw), asText: false, notes: [note('plainPercent')] };
    if (Math.abs(raw) < numberLimit(type)) return { value: clean(raw), asText: false, notes: [] };
  }
  if (typeof raw === 'string') {
    const p = parseAmount(raw, type, field.key);
    if (p) return { value: p.value, asText: false, currency: p.currency, notes: p.notes };
  }
  const s = rawText(raw);
  return { value: s, asText: true, notes: [note('asText')] };
}

// Dis iliski puani: sayi ya da sayi metni; 0-10 tam sayiya getirilir. Doner { score, fixed } | null
function scoreOf(raw) {
  let n = null;
  if (typeof raw === 'number' && Number.isFinite(raw)) n = raw;
  else if (typeof raw === 'string') { const p = parseNumber(raw.trim().replace(/\s*\/\s*10$/, '')); n = p ? p.n : null; }
  if (n === null || !Number.isFinite(n)) return null;
  const score = Math.min(GOV_LIMITS.score, Math.max(0, Math.round(n)));
  return { score, fixed: score !== n };
}

// Sondaki tek ':' ya da '=' atilir. Duzenli ifadesiz (inceleme 2b K2d): eski /\s*[:=]\s*$/ basa bagli degildi, etiketin ortasindaki
// uzun bosluk dizisinde karesel tariyordu. Once bosluklar tek bosluga iner (dogrusal), sonra son karakter bakilir.
function cleanLabel(s) {
  let x = rawText(s).replace(/\s+/g, ' ').trim();
  if (x.endsWith(':') || x.endsWith('=')) x = x.slice(0, -1).trimEnd();
  return x;
}
const oneLine = (s) => rawText(s).replace(/\s+/g, ' ').trim();

// ---------------------------------------------------------------- sayfa izgarasi

// Seyrek izgara (inceleme 2b K2a): eslestiriciler maxRow x maxCol dikdortgenini degil yalniz dolu hucrelerin satir ve sutun
// listelerini gezer. Eskiden tek bir uzak hucre (XFD1048576) milyarlarca bos hucre taramasi demekti. Hucre metni CELL_TEXT_MAX'ta
// kirpilir (en uzun alan, uyeler listesi, bunun cok altinda; kirpma sonrasi uzunluk uyarisi yine cikar).
const CELL_TEXT_MAX = 8000;
const byNumber = (a, b) => a - b;
function grid(cells) {
  const at = new Map();
  const byRow = new Map();
  const byCol = new Map();
  let maxRow = 0;
  let maxCol = 0;
  for (const [addr, v0] of cells) {
    const p = splitAddress(addr);
    if (!p) continue;
    const v = typeof v0 === 'string' && v0.length > CELL_TEXT_MAX ? v0.slice(0, CELL_TEXT_MAX) : v0;
    const key = `${p.col},${p.row}`;
    if (!at.has(key)) {
      if (!byRow.has(p.row)) byRow.set(p.row, []);
      byRow.get(p.row).push(p.col);
      if (!byCol.has(p.col)) byCol.set(p.col, []);
      byCol.get(p.col).push(p.row);
    }
    at.set(key, v);
    if (p.row > maxRow) maxRow = p.row;
    if (p.col > maxCol) maxCol = p.col;
  }
  for (const list of byRow.values()) list.sort(byNumber);
  for (const list of byCol.values()) list.sort(byNumber);
  const rows = [...byRow.keys()].sort(byNumber);
  const cols = [...byCol.keys()].sort(byNumber);
  const get = (c, r) => { const v = at.get(`${c},${r}`); return v === undefined ? null : v; };
  return {
    get, maxRow, maxCol,
    rows: () => rows, // dolu hucresi olan satirlar (artan)
    cols: () => cols, // dolu hucresi olan sutunlar (artan)
    colsIn: (r) => byRow.get(r) || [], // satirdaki dolu sutunlar
    rowsIn: (c) => byCol.get(c) || [], // sutundaki dolu satirlar
  };
}

// Iki sutunun dolu satirlari (artan, tekrarsiz)
function rowsOf(g, ...cs) {
  const set = new Set();
  for (const c of cs) for (const r of g.rowsIn(c)) set.add(r);
  return [...set].sort(byNumber);
}
const addr = (c, r) => `${colLetters(c)}${r}`;

// ---------------------------------------------------------------- toplayici

const WARN_DETAIL_MAX = 160;

function collector(opts = {}) {
  const ctx = {
    fields: { econ: {}, welfare: {}, health: {}, people: {}, top: {} }, // top: aylik taban gelir ve gider
    extra: { econ: [], welfare: [], health: [], people: [] },
    relations: [], regions: [], cabinet: [], parties: [], security: [], events: [],
    meta: {},
    money: [], // { section, key, row, raw, currency }: para birimi karsilastirmasi icin
    computed: [], // { kind, row, label, raw, section }
    rows: [], warnings: [], skipped: [],
    resolveCode: typeof opts.resolveCode === 'function' ? opts.resolveCode : null,
    // SPEC-v39 8: para listesi (verilmezse esleme yok) ve oturumun kur tablosu
    currencies: opts.currencies && typeof opts.currencies.matchCurrencyName === 'function' ? opts.currencies : null,
    fx: opts.fx && typeof opts.fx === 'object' && !Array.isArray(opts.fx) ? opts.fx : null,
    metaRows: {},
    percent: new Map(), // sayfa adi -> Set(yuzde bicimli hucre adresi) (SPEC-v37 4.4; yapistirmada bos)
  };
  ctx.isPercent = (sheet, cell) => { const set = ctx.percent.get(sheet); return !!(set && set.has(cell)); };
  ctx.warn = (code, sheet, cell, detail) => {
    const w = { ...note(code), sheet, cell };
    // ayrinti onizlemeye yazilir: uzun etiket kirpilir (megabaytlik metin DOM'a gitmesin)
    if (detail) w.detail = String(detail).length > WARN_DETAIL_MAX ? `${String(detail).slice(0, WARN_DETAIL_MAX)}...` : String(detail);
    ctx.warnings.push(w);
  };
  ctx.addExtra = (section, sheet, cell, label, raw, code) => {
    const value = rawText(raw).slice(0, GOV_LIMITS.extraValue);
    const lab = cleanLabel(label).slice(0, GOV_LIMITS.extraLabel);
    ctx.extra[section].push({ label: lab, value });
    const row = { sheet, cell, section, extra: true, label: lab, raw, value, asText: true, note: note(code) };
    ctx.rows.push(row);
    if (code !== 'extra' && code !== 'date') ctx.warn(code, sheet, cell, lab);
    return row;
  };
  ctx.setField = (section, key, sheet, cell, label, raw) => {
    // SPEC-v39 8: eski metin alaninin tek anlamli sayisi yeni sayi alanina ("72 years" -> lifeYears 72)
    const sib = LEGACY_SIBLING[`${section}.${key}`];
    if (sib && !isBlank(raw)) {
      const n = legacyImportNumber(`${section}.${key}`, raw);
      if (n !== null && !Object.prototype.hasOwnProperty.call(ctx.fields[section], sib)) {
        ctx.fields[section][sib] = n;
        ctx.rows.push({ sheet, cell, section, key: sib, label: cleanLabel(label), raw, value: n, asText: false, note: note('legacyNumber') });
        return;
      }
    }
    const field = govField(section, key);
    if (Object.prototype.hasOwnProperty.call(ctx.fields[section], key)) {
      ctx.warn('duplicate', sheet, cell, cleanLabel(label));
      ctx.rows.push({ sheet, cell, section, key, label: cleanLabel(label), raw, value: null, skipped: true, note: note('duplicate') });
      return;
    }
    const p = parseFieldValue(raw, field, { percentCell: ctx.isPercent(sheet, cell) });
    if (!p) return;
    if (p.value === null) { ctx.addExtra(section, sheet, cell, label, raw, 'levelText'); return; }
    if (p.asText && typeof p.value === 'string' && p.value.length > GOV_LIMITS.value) {
      ctx.addExtra(section, sheet, cell, label, raw, 'valueLong');
      return;
    }
    ctx.fields[section][key] = p.value;
    const row = { sheet, cell, section, key, label: cleanLabel(label), raw, value: p.value, asText: p.asText };
    const notes = p.notes || [];
    if (notes.length) row.note = notes[0];
    if (notes.length > 1) row.notes = notes;
    ctx.rows.push(row);
    if (p.asText) ctx.warn('asText', sheet, cell, row.label);
    if (field.type === 'money' && p.currency) ctx.money.push({ section, key, row, raw, currency: p.currency });
    if (notes.some((n) => n.code === 'textLong')) ctx.warn('textLong', sheet, cell, row.label);
  };
  // Sayi degilse komitenin kendi satiri olur (taban tutar metin tutmaz)
  ctx.setFlow = (key, section, sheet, cell, label, raw) => {
    const p = parseFieldValue(raw, { key, type: 'money' });
    if (!p) return;
    const row = { sheet, cell, section: 'top', key, label: cleanLabel(label), raw, value: null, asText: false };
    const skip = (code) => { ctx.rows.push({ ...row, skipped: true, note: note(code) }); ctx.warn(code, sheet, cell, row.label); };
    if (ctx.fields.top[key] !== undefined) { skip('duplicate'); return; }
    if (p.asText) { ctx.addExtra(section, sheet, cell, label, raw, 'asText'); return; }
    if (!(p.value > 0)) { skip('limit'); return; }
    ctx.fields.top[key] = p.value;
    row.value = p.value;
    if (p.notes.length) row.note = p.notes[0];
    if (p.notes.length > 1) row.notes = p.notes;
    ctx.rows.push(row);
    if (p.currency) ctx.money.push({ section: 'top', key, row, raw, currency: p.currency, home: section });
  };
  return ctx;
}

// ---------------------------------------------------------------- Politics

// Etiket/deger cift sutunlari: soldan saga ilk metin iceren sutun etikettir, sagindaki degerdir (A/B, D/E, G/H, J/K)
function labelColumns(g) {
  const used = new Set();
  const out = [];
  for (const c of g.cols()) {
    if (used.has(c)) continue;
    let hasText = false;
    for (const r of g.rowsIn(c)) { const v = g.get(c, r); hasText = typeof v === 'string' && v.trim() !== ''; if (hasText) break; }
    if (!hasText) continue;
    out.push(c);
    used.add(c + 1);
  }
  return out;
}

function mapPolitics(ctx, sheet, g) {
  const pairs = labelColumns(g);
  // Sutun ciftinin varsayilan bolumu: taninan alanlarin cogunlugu (tanimayan etiketli satir bu bolumun komite satiri olur)
  const home = new Map();
  for (const c of pairs) {
    const count = {};
    for (const r of g.rowsIn(c)) {
      const hit = LABELS.get(labelKey(g.get(c, r)));
      if (hit) count[hit.section] = (count[hit.section] || 0) + 1;
    }
    const best = Object.entries(count).sort((a, b) => b[1] - a[1])[0];
    home.set(c, best ? best[0] : 'econ');
  }
  for (const c of pairs) {
    let mode = 'fields'; // fields | relations | regions | loose (iliski blogundan sonra bos satir: basliksiz liste)
    let prev = 0;
    for (const r of rowsOf(g, c, c + 1)) {
      // arada hic dolu hucresi olmayan satir: bos satir kurali (iliski blogu basliksiz listeye doner)
      if (r > prev + 1 && mode === 'relations') mode = 'loose';
      prev = r;
      const L = g.get(c, r);
      const V = g.get(c + 1, r);
      const label = rawText(L);
      const cell = addr(c + 1, r);
      if (!label && isBlank(V)) { if (mode === 'relations') mode = 'loose'; continue; }
      if (!label) continue;
      const k = labelKey(label);
      if (RELATION_HEADERS.has(k)) { mode = 'relations'; continue; }
      if (REGION_HEADERS.has(k)) { mode = 'regions'; continue; }
      if (BLOCK_HEADERS.has(k)) { mode = 'fields'; continue; }
      if (DATE_LABELS.has(k)) { if (!isBlank(V)) ctx.addExtra('econ', sheet, cell, label, V, 'date'); continue; }
      if (META_CURRENCY.has(k) || META_CURRENCY_NOTE.has(k)) {
        if (isBlank(V)) continue;
        const which = META_CURRENCY.has(k) ? 'currency' : 'currencyNote';
        const v = oneLine(V).slice(0, GOV_LIMITS[which]);
        if (ctx.meta[which] !== undefined) { ctx.warn('duplicate', sheet, cell, cleanLabel(label)); continue; }
        ctx.meta[which] = v;
        const metaRow = { sheet, cell, section: 'meta', key: which, label: cleanLabel(label), raw: V, value: v, asText: false };
        ctx.metaRows[which] = metaRow;
        ctx.rows.push(metaRow);
        continue;
      }
      if (COMPUTED.has(k)) {
        if (!isBlank(V)) ctx.computed.push({ kind: COMPUTED.get(k), sheet, cell, label, raw: V, section: home.get(c) });
        continue;
      }
      const hit = LABELS.get(k);
      if (hit) { mode = 'fields'; ctx.setField(hit.section, hit.key, sheet, cell, label, V); continue; }
      if (FLOWS.has(k)) { mode = 'fields'; if (!isBlank(V)) ctx.setFlow(FLOWS.get(k), home.get(c), sheet, cell, label, V); continue; }
      if (isBlank(V)) continue; // degersiz etiket: baslik ya da bos satir
      if (label === label.toUpperCase() && /\p{Lu}/u.test(label) && HEADER_VALUES.has(labelKey(V))) continue; // "ECONOMIC DATA | AMOUNT"
      if (HEADER_VALUES.has(labelKey(V)) && mode !== 'fields') continue;
      if (mode === 'relations' || mode === 'loose') {
        const sc = typeof V === 'number' || parseNumber(rawText(V)) ? scoreOf(V) : null;
        if (sc) {
          const name = oneLine(label).slice(0, GOV_LIMITS.name);
          const rel = { name, score: sc.score };
          const code = ctx.resolveCode ? ctx.resolveCode(name) : null;
          if (isOwnerValue(code)) rel.code = code;
          ctx.relations.push(rel);
          const row = { sheet, cell, section: 'relations', label: name, raw: V, value: sc.score, asText: false };
          if (rel.code) row.code = rel.code;
          if (sc.fixed) { row.note = note('scoreFix'); ctx.warn('scoreFix', sheet, cell, name); }
          ctx.rows.push(row);
          continue;
        }
        if (mode === 'relations' && !parseLevel(rawText(V))) { ctx.addExtra(home.get(c), sheet, cell, label, V, 'scoreText'); continue; }
      }
      if (mode === 'regions' || mode === 'relations' || mode === 'loose') {
        const name = oneLine(label).slice(0, GOV_LIMITS.name);
        const level = parseLevel(rawText(V));
        ctx.regions.push(level ? { name, level } : { name });
        const row = { sheet, cell, section: 'regions', label: name, raw: V, value: level, asText: !level };
        if (!level) { row.note = note('regionLevel'); ctx.warn('regionLevel', sheet, cell, name); }
        ctx.rows.push(row);
        continue;
      }
      ctx.addExtra(home.get(c), sheet, cell, label, V, 'extra');
    }
  }
}

// ---------------------------------------------------------------- Ministries

function mapMinistries(ctx, sheet, g) {
  let first = true;
  for (const r of g.rows()) {
    const vals = [];
    for (const c of g.colsIn(r)) { const v = g.get(c, r); if (!isBlank(v)) vals.push({ c, v: oneLine(v) }); }
    if (!vals.length) continue;
    if (first) { first = false; if (CABINET_HEADERS.has(labelKey(vals[0].v))) continue; }
    const role = vals[0].v.slice(0, GOV_LIMITS.role);
    const name = vals[1] ? vals[1].v.slice(0, GOV_LIMITS.name) : '';
    ctx.cabinet.push({ role, name });
    const row = { sheet, cell: addr(vals[0].c, r), section: 'cabinet', label: role, raw: vals[1] ? vals[1].v : '', value: name, asText: false };
    if (!name) { row.note = note('cabinetHalf'); ctx.warn('cabinetHalf', sheet, row.cell, role); }
    ctx.rows.push(row);
  }
}

// ---------------------------------------------------------------- Parties

const truthy = (v) => v === true || (typeof v === 'number' && v > 0) || /^(yes|true|x|evet|var|1)$/i.test(rawText(v));

function findLabelCell(g, set) {
  for (const r of g.rows()) for (const c of g.colsIn(r)) if (set.has(labelKey(g.get(c, r)))) return { c, r };
  return null;
}

function mapParties(ctx, sheet, g) {
  const start = findLabelCell(g, PARTY_NAME);
  if (!start) { ctx.warn('noParties', sheet, ''); return; }
  const lc = start.c;
  const cols = [];
  for (const c of g.cols()) {
    if (c <= lc) continue;
    for (const r of g.rowsIn(c)) if (r >= start.r && !isBlank(g.get(c, r))) { cols.push(c); break; }
  }
  const party = new Map(cols.map((c) => [c, { name: '', ideology: '', members: [], inGov: false, cell: addr(c, start.r) }]));
  let attr = null;
  for (const r of g.rows()) {
    if (r < start.r) continue;
    const lab = g.get(lc, r);
    if (!isBlank(lab)) {
      const k = labelKey(lab);
      attr = PARTY_NAME.has(k) ? 'name' : PARTY_IDEOLOGY.has(k) ? 'ideology' : PARTY_MEMBERS.has(k) ? 'members' : PARTY_IN_GOV.has(k) ? 'inGov' : null;
      if (!attr && cols.some((c) => !isBlank(g.get(c, r)))) ctx.warn('partyRow', sheet, addr(lc, r), cleanLabel(lab));
    }
    if (!attr) continue;
    for (const c of cols) {
      const v = g.get(c, r);
      if (isBlank(v)) continue;
      const p = party.get(c);
      if (attr === 'members') p.members.push(oneLine(v));
      else if (attr === 'inGov') p.inGov = p.inGov || truthy(v);
      else p[attr] = p[attr] ? `${p[attr]} ${oneLine(v)}` : oneLine(v);
    }
  }
  for (const [, p] of party) {
    const out = { name: p.name.slice(0, GOV_LIMITS.name), ideology: p.ideology.slice(0, GOV_LIMITS.ideology), members: p.members.join('\n') };
    if (!out.name && !out.ideology && !out.members) continue;
    if (out.members.length > GOV_LIMITS.members) { out.members = out.members.slice(0, GOV_LIMITS.members); ctx.warn('textLong', sheet, p.cell, out.name); }
    if (p.inGov) out.inGov = true;
    ctx.parties.push(out);
    ctx.rows.push({ sheet, cell: p.cell, section: 'parties', label: out.name, raw: out.members, value: out.ideology, members: p.members.length, asText: false });
  }
}

// ---------------------------------------------------------------- Military (yalniz personel blogu)

function mapMilitary(ctx, sheet, g) {
  const start = findLabelCell(g, PERSONNEL);
  if (!start) { ctx.warn('noPersonnel', sheet, ''); return; }
  const lc = start.c;
  const inst = [];
  for (const c of g.colsIn(start.r)) {
    if (c <= lc) continue;
    const v = g.get(c, start.r);
    if (!isBlank(v)) inst.push({ c, row: { name: oneLine(v).slice(0, GOV_LIMITS.name) }, notes: [] });
  }
  let end = start.r;
  for (let r = start.r + 1; r <= g.maxRow; r++) {
    const lab = g.get(lc, r);
    if (isBlank(lab)) break;
    end = r;
    const k = labelKey(lab);
    for (const it of inst) {
      const v = g.get(it.c, r);
      if (isBlank(v)) continue;
      const level = parseLevel(rawText(v));
      if (SEC_NOTE.has(k)) { it.notes.push(rawText(v)); continue; }
      const set = SEC_EFFECTIVENESS.has(k) ? SET_EFFECTIVENESS : SEC_POLITICIZATION.has(k) ? SET_POLITICIZATION : isContentLabel(k) ? SET_CONTENT : null;
      if (set && level) { set(it.row, level); continue; }
      it.notes.push(`${cleanLabel(lab)}: ${rawText(v)}`);
      ctx.warn('securityText', sheet, addr(it.c, r), it.row.name);
    }
  }
  for (const it of inst) {
    if (it.notes.length) it.row.note = it.notes.join('; ').slice(0, GOV_LIMITS.securityNote);
    ctx.security.push(it.row);
    ctx.rows.push({ sheet, cell: addr(it.c, start.r), section: 'security', label: it.row.name, raw: null, value: { ...it.row }, asText: false });
  }
  // Blok disinda dolu hucre varsa (birlik blogu) bilerek alinmadi
  let outside = false;
  for (const r of g.rows()) {
    if (outside) break;
    if (r >= start.r && r <= end) continue;
    for (const c of g.colsIn(r)) { outside = !isBlank(g.get(c, r)); if (outside) break; }
  }
  if (outside) ctx.skipped.push({ ...note('unitsSkipped'), sheet });
}

// ---------------------------------------------------------------- Status

function mapStatus(ctx, sheet, g) {
  for (const r of g.rowsIn(1)) {
    const v = g.get(1, r);
    if (isBlank(v)) continue;
    const txt = rawText(v).replace(/\s+/g, ' ');
    const cell = addr(1, r);
    if (txt.length > GOV_LIMITS.eventText) ctx.warn('textLong', sheet, cell, txt.slice(0, 40));
    ctx.events.push({ text: txt.slice(0, GOV_LIMITS.eventText) });
    ctx.rows.push({ sheet, cell, section: 'events', label: '', raw: v, value: txt.slice(0, GOV_LIMITS.eventText), asText: false });
  }
}

// ---------------------------------------------------------------- sayfa turu

const MAPPERS = { politics: mapPolitics, ministries: mapMinistries, parties: mapParties, military: mapMilitary, status: mapStatus };
const SHEET_KINDS = [
  ['politics', keySet('Politics', 'Political', 'Politika', 'Siyaset', 'General', 'Genel', 'Government', 'Hükümet', 'Country', 'Ülke', 'Economy', 'Ekonomi')],
  ['ministries', keySet('Ministries', 'Ministers', 'Cabinet', 'Bakanlıklar', 'Bakanlar', 'Kabine')],
  ['parties', keySet('Parties', 'Political parties', 'Siyasi partiler', 'Partiler')],
  ['military', keySet('Military', 'Army', 'Security', 'Askeri', 'Ordu', 'Güvenlik', 'Güvenlik kurumları')],
  ['status', keySet('Status', 'Events', 'News', 'Durum', 'Olaylar', 'Haberler')],
];
export function sheetKind(name) {
  const k = labelKey(name);
  if (/^(rollcall|yoklama)/.test(k)) return 'rollCall';
  for (const [kind, set] of SHEET_KINDS) if (set.has(k)) return kind;
  return null;
}
// Adi tanimayan sayfa iceriginden taninir: personel blogu -> military, "Party Name" -> parties
function sniffKind(g) {
  if (findLabelCell(g, PERSONNEL)) return 'military';
  const p = findLabelCell(g, PARTY_NAME);
  if (p && findLabelCell(g, PARTY_MEMBERS)) return 'parties';
  return null;
}

// ---------------------------------------------------------------- sonuc

const LIST_CAPS = ['relations', 'regions', 'cabinet', 'parties', 'security', 'events'];

function finish(ctx) {
  const f = ctx.fields;
  // Hesaplanan satirlar: kart kendisi hesaplayabiliyorsa alinmaz; hesaplayamiyorsa komite satiri olur (bilgi kaybolmasin)
  for (const x of ctx.computed) {
    const can = x.kind === 'tradeBalance'
      ? typeof f.econ.exports === 'number' && typeof f.econ.imports === 'number'
      : typeof f.econ.unemployed === 'number' && typeof f.econ.laborForce === 'number' && f.econ.laborForce > 0;
    if (can) ctx.rows.push({ sheet: x.sheet, cell: x.cell, section: 'econ', key: x.kind, label: cleanLabel(x.label), raw: x.raw, value: null, skipped: true, note: note('computed') });
    else ctx.addExtra('econ', x.sheet, x.cell, x.label, x.raw, 'extra');
  }
  // Para birimi: acik "Currency" satiri ya da en cok gecen birim. SPEC-v39 8: ad koda eslenirse kod yazilir ve birimler kodla
  // karsilastirilir ("$" ile "USD" ayni para). Baska paradaki tutar iki kur biliniyorsa kartin parasina cevrilir; yoksa metin kalir.
  const codeOf = (text) => (ctx.currencies && typeof text === 'string' ? ctx.currencies.matchCurrencyName(text) || null : null);
  for (const m of ctx.money) m.code = codeOf(m.currency);
  const unitKey = (m) => m.code || m.currency.toLowerCase();
  let currency = ctx.meta.currency;
  let code = currency ? codeOf(currency) : null;
  if (!currency && ctx.money.length) {
    const count = new Map();
    for (const m of ctx.money) { const k = unitKey(m); count.set(k, (count.get(k) || 0) + 1); }
    const best = [...count.entries()].sort((a, b) => b[1] - a[1])[0][0];
    const first = ctx.money.find((m) => unitKey(m) === best);
    currency = first.currency;
    code = first.code;
  }
  if (currency) {
    for (const m of ctx.money) {
      if (code && m.code ? m.code === code : m.currency.toLowerCase() === currency.toLowerCase()) continue;
      const ra = code && m.code ? rateOf(ctx, m.code) : null;
      const rb = ra ? rateOf(ctx, code) : null;
      const v = ra && rb && typeof m.row.value === 'number' ? clean((m.row.value * rb) / ra) : null;
      if (v !== null && Number.isFinite(v) && Math.abs(v) < GOV_LIMITS.money) {
        f[m.section][m.key] = v;
        Object.assign(m.row, { value: v, asText: false, note: note('converted'), fx: { from: m.code, to: code, x: clean(rb / ra) } });
        delete m.row.notes;
        ctx.warn('converted', m.row.sheet, m.row.cell, m.row.label);
        continue;
      }
      if (m.section === 'top') {
        delete f.top[m.key];
        ctx.rows.splice(ctx.rows.indexOf(m.row), 1);
        ctx.addExtra(m.home, m.row.sheet, m.row.cell, m.row.label, m.raw, 'currencyOther');
        continue;
      }
      const txt = rawText(m.raw).slice(0, GOV_LIMITS.value);
      f[m.section][m.key] = txt;
      Object.assign(m.row, { value: txt, asText: true, note: note('currencyOther') });
      delete m.row.notes;
      ctx.warn('currencyOther', m.row.sheet, m.row.cell, m.row.label);
    }
  }
  // SPEC-v40 E-18: sinir disindaki sayi alinmaz (500 saat calisma, is gucunu asan issiz); on izleme satirinda soylenir
  for (const row of ctx.rows) {
    if (row.skipped || row.extra || row.section === 'top' || typeof row.value !== 'number' || !f[row.section] || f[row.section][row.key] !== row.value) continue;
    if (!outOfLimits(row.section, row.key, row.value, f)) continue;
    delete f[row.section][row.key];
    Object.assign(row, { value: null, skipped: true, note: note('limit') });
    delete row.notes;
    ctx.warn('limit', row.sheet, row.cell, row.label);
  }
  if (code && ctx.metaRows.currency && ctx.metaRows.currency.value !== code) {
    Object.assign(ctx.metaRows.currency, { value: code, note: note('currencyCode') });
  }
  const draft = { id: 'ZZZ' };
  if (currency) draft.currency = code || currency;
  if (ctx.meta.currencyNote) draft.currencyNote = ctx.meta.currencyNote;
  for (const sec of FIELD_SECTIONS) if (Object.keys(f[sec]).length) draft[sec] = f[sec];
  Object.assign(draft, f.top);
  const extra = {};
  for (const sec of FIELD_SECTIONS) {
    if (!ctx.extra[sec].length) continue;
    if (ctx.extra[sec].length > GOV_LIMITS.extra) ctx.warn('listCut', '', '', sec);
    extra[sec] = ctx.extra[sec].slice(0, GOV_LIMITS.extra);
  }
  if (Object.keys(extra).length) draft.extra = extra;
  for (const k of LIST_CAPS) {
    if (!ctx[k].length) continue;
    if (ctx[k].length > GOV_LIMITS[k]) ctx.warn('listCut', '', '', k);
    draft[k] = ctx[k].slice(0, GOV_LIMITS[k]);
  }
  const card = normalizeGov(draft);
  const patch = {};
  if (card) {
    for (const [k, v] of Object.entries(card)) if (k !== 'id' && k !== 'updatedAt') patch[k] = v;
    if (govBytes(card) > GOV_BYTES_MAX) ctx.warn('tooLarge', '', '');
  } else {
    ctx.warn('empty', '', '');
  }
  const counts = { fields: FLOW_KEYS.filter((k) => patch[k] !== undefined).length, extra: 0 };
  for (const sec of FIELD_SECTIONS) {
    counts.fields += patch[sec] ? Object.keys(patch[sec]).length : 0;
    counts.extra += patch.extra && patch.extra[sec] ? patch.extra[sec].length : 0;
  }
  for (const k of LIST_CAPS) counts[k] = patch[k] ? patch[k].length : 0;
  const out = { patch, rows: ctx.rows, warnings: ctx.warnings, skipped: ctx.skipped, counts };
  const hint = fxHintOf(ctx, ctx.meta.currencyNote);
  if (hint) out.fxHint = hint;
  return out;
}

// SPEC-v39 8: kur (1 USD kac birim): oturumun kur tablosu, yoksa gomulu baslangic kuru; bilinmiyorsa null
function rateOf(ctx, code) {
  if (code === 'USD') return 1;
  const e = ctx.fx && ctx.fx.rates && typeof ctx.fx.rates === 'object' ? ctx.fx.rates[code] : null;
  if (e && typeof e.perUsd === 'number' && Number.isFinite(e.perUsd) && e.perUsd > 0) return e.perUsd;
  const seed = ctx.currencies && typeof ctx.currencies.seedRate === 'function' ? ctx.currencies.seedRate(code) : null;
  return typeof seed === 'number' && Number.isFinite(seed) && seed > 0 ? seed : null;
}

// Kur notu "1 ZAR = 0.054 USD" -> { a, b, x } (iki para da listede ve farkli); yoksa null. Yazmaz: onizleme "kura uygula" onerir.
const FX_NOTE_RE = /^\s*1\s*([^=\d]{1,40}?)\s*=\s*(\d[\d.,' ]*)\s*([^=\d]{1,40}?)\s*$/u;
function fxHintOf(ctx, text) {
  if (!ctx.currencies || typeof text !== 'string') return null;
  const m = FX_NOTE_RE.exec(text);
  if (!m) return null;
  const a = ctx.currencies.matchCurrencyName(m[1].trim());
  const b = ctx.currencies.matchCurrencyName(m[3].trim());
  const p = parseNumber(m[2].trim());
  if (!a || !b || a === b || !p || !(p.n > 0) || !Number.isFinite(p.n)) return null;
  return { a, b, x: clean(p.n) };
}

// Eski metin alani -> yeni sayi kardesi (SPEC-v39 2.4.1)
const LEGACY_SIBLING = Object.freeze({
  'econ.ownership': 'foreignOwnership', 'welfare.workday': 'workHours', 'welfare.ruralUrban': 'urbanShare', 'health.lifeExpectancy': 'lifeYears',
});
// Hucrenin tek anlamli sayisi (shared/gov-units.js legacyNumber). Omur ve is gunu tek sayi ister ("53-55 Years" ve "9-10 Hours"
// araliktir, metin kalir); sahiplik ve kentsel pay hangi taraf oldugunu yazan sozcuk ister ("%80 domestic", "urban 45%").
function legacyImportNumber(id, raw) {
  const txt = typeof raw === 'number' && Number.isFinite(raw) ? String(raw) : rawText(raw);
  if (txt.length > GOV_LIMITS.text) return null;
  if ((id === 'health.lifeExpectancy' || id === 'welfare.workday') && (txt.match(/\d+(?:[.,]\d+)?/g) || []).length !== 1) return null;
  const n = legacyNumber(id, txt);
  return typeof n === 'number' && Number.isFinite(n) ? n : null;
}

// Okunmus calisma kitabi ({ sheets: [{ name, cells, percent? }] }, shared/xlsx.js readXlsx) -> sonuc. Saf ve esdizimli.
// percent: yuzde bicimli hucre adresleri (Set ya da dizi); yoksa hicbir sayi hucresi yuzde bicimli sayilmaz.
export function importWorkbook(book, opts = {}) {
  const ctx = collector(opts);
  for (const name of Array.isArray(book && book.names) ? book.names : []) {
    if (sheetKind(name) === 'rollCall') ctx.skipped.push({ ...note('rollCall'), sheet: name });
  }
  for (const sh of (book && Array.isArray(book.sheets) ? book.sheets : [])) {
    let kind = sheetKind(sh.name);
    if (kind === 'rollCall') {
      if (!ctx.skipped.some((s) => s.sheet === sh.name)) ctx.skipped.push({ ...note('rollCall'), sheet: sh.name });
      continue;
    }
    const g = grid(sh.cells instanceof Map ? sh.cells : new Map(Object.entries(sh.cells || {})));
    const pct = sh.percent instanceof Set ? sh.percent : Array.isArray(sh.percent) ? new Set(sh.percent) : null;
    if (pct && pct.size) ctx.percent.set(sh.name, pct); else ctx.percent.delete(sh.name);
    if (!kind) kind = sniffKind(g);
    if (!kind) { if (g.maxRow) ctx.skipped.push({ ...note('unknownSheet'), sheet: sh.name }); continue; }
    MAPPERS[kind](ctx, sh.name, g);
  }
  return finish(ctx);
}

// .xlsx baytlari -> sonuc. inflateRaw: shared/xlsx.js openZip sozlesmesi. Yoklama sayfalari hic acilmaz.
// SPEC-v39 8: currencies ve fx importWorkbook ile ayni (para eslemesi ve cevrim)
export async function importXlsx(bytes, { inflateRaw, limits, resolveCode, currencies, fx } = {}) {
  const book = await readXlsx(bytes, { inflateRaw, limits, sheets: (name) => sheetKind(name) !== 'rollCall' });
  return importWorkbook(book, { resolveCode, currencies, fx });
}

// ---------------------------------------------------------------- yapistirma

export const PASTE_MAX = 1024 * 1024;

// Sekmeyle ayrilmis metin (Excel ve Google E-Tablolar panoya boyle yazar): cift tirnakli hucre satir sonu ve sekme icerebilir
export function parseTsv(text) {
  const s = String(text ?? '').replace(/\r\n?/g, '\n');
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  let fresh = true;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quoted) {
      if (ch === '"') {
        if (s[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
      } else cell += ch;
      continue;
    }
    if (ch === '"' && fresh) { quoted = true; fresh = false; continue; }
    if (ch === '\t') { row.push(cell); cell = ''; fresh = true; continue; }
    if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; fresh = true; continue; }
    cell += ch;
    fresh = false;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

// Yapistirilan blok -> sonuc (dosya ile ayni ayristirici). kind: auto | politics | ministries | parties | military | status.
// auto: personel blogu -> military, "Party Name" -> parties, gerisi Politics gibi (etiket/deger ciftleri). Politics kipinde
// sekmesiz "Etiket: deger" satiri iki nokta ustunden bolunur.
export function parsePasted(text, { kind = 'auto', resolveCode, currencies, fx } = {}) {
  const src = String(text ?? '');
  if (src.length > PASTE_MAX) throw bilingualError('Yapıştırılan metin çok uzun', 'The pasted text is too long', 'tooLarge');
  const rows = parseTsv(src);
  const build = (rs) => {
    const cells = new Map();
    rs.forEach((r, i) => r.forEach((v, j) => { if (v.trim() !== '') cells.set(`${colLetters(j + 1)}${i + 1}`, v); }));
    return cells;
  };
  let k = MAPPERS[kind] ? kind : null;
  if (!k) k = sniffKind(grid(build(rows))) || 'politics';
  const split = k === 'politics'
    ? rows.map((r) => {
      if (r.filter((v) => v.trim() !== '').length !== 1) return r;
      const i = r.findIndex((v) => v.trim() !== '');
      const m = /^([^:]+):\s*(.+)$/.exec(r[i]);
      return m ? [...r.slice(0, i), m[1], m[2]] : r;
    })
    : rows;
  const ctx = collector({ resolveCode, currencies, fx });
  MAPPERS[k](ctx, '', grid(build(split)));
  return finish(ctx);
}
