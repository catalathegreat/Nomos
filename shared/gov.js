// Zorby Map: kurgusal Model BM kriz haritasi. Hukumet karti (docs/SPEC-v35.md 1.1-1.4, 2): alan katalogu, normalize, sinirlar
// ve delege kopyasi. Butun rakamlar komitenin kendi senaryosudur; hicbir gercek ulke verisi hesaplanmaz. Saf modul: DOM, ag ve
// disk bilmez; sunucu, istemci ve "gozuyle bak" ayni kodu kullanir. Etiketler { label, labelEn } olarak durur (istemci label()).
import { normalizeVisibility, normalizeParties, normalizeGameDate } from './schema.js';
import { isOwnerValue, isItemOwner } from './admin1.js';
import { normalizeTrack } from './gov-track.js';

// ---------------------------------------------------------------- dereceler

// Sirali deger: none < inadequate < low < moderate < high < veryHigh. Renk anlam tasimaz (SPEC-v35 0): rozet notr doluluktur.
export const LEVELS = Object.freeze([
  { key: 'none', label: 'Yok', labelEn: 'None' },
  { key: 'inadequate', label: 'Yetersiz', labelEn: 'Inadequate' },
  { key: 'low', label: 'Düşük', labelEn: 'Low' },
  { key: 'moderate', label: 'Orta', labelEn: 'Moderate' },
  { key: 'high', label: 'Yüksek', labelEn: 'High' },
  { key: 'veryHigh', label: 'Çok yüksek', labelEn: 'Very high' },
]);
export const LEVEL_KEYS = Object.freeze(LEVELS.map((l) => l.key));
export const isLevel = (v) => typeof v === 'string' && LEVEL_KEYS.includes(v);
export function levelIndex(v) { return isLevel(v) ? LEVEL_KEYS.indexOf(v) : -1; }

// ---------------------------------------------------------------- alan katalogu (SPEC-v35 1.3)

// Alan turleri: money | percent | count | number | level | text

const f = (key, type, label, labelEn) => Object.freeze({ key, type, label, labelEn });

// Bolum -> alan listesi. Anahtarlar sabittir (ice aktarma, test ve data-field sozlesmesi); yeni alan sona eklenir.
export const GOV_FIELDS = Object.freeze({
  econ: Object.freeze([
    f('gdp', 'money', 'GSYİH', 'GDP'),
    f('gdpGrowth', 'percent', 'GSYİH büyümesi', 'GDP growth'),
    f('inflation', 'percent', 'Enflasyon', 'Inflation'),
    f('interestRate', 'percent', 'Faiz oranı', 'Interest rate'),
    f('population', 'count', 'Nüfus', 'Population'),
    f('minWage', 'money', 'Asgari ücret (aylık)', 'Minimum wage (monthly)'),
    f('avgWage', 'money', 'Ortalama ücret (aylık)', 'Average wage (monthly)'),
    f('budget', 'money', 'Kasa (bütçe)', 'Treasury (budget)'),
    f('exports', 'money', 'Toplam ihracat', 'Total exports'),
    f('imports', 'money', 'Toplam ithalat', 'Total imports'),
    f('tariff', 'percent', 'Gümrük vergisi', 'Tariff rate'),
    f('ownership', 'text', 'Yerli / yabancı sahiplik', 'Domestic / foreign ownership'),
    f('debtLimit', 'money', 'Borç tavanı', 'Debt limit'),
    f('debt', 'money', 'Toplam borç', 'Total debt'),
    f('debtDue', 'money', 'Bu yıl ödenecek borç', 'Debt due this year'),
    f('laborForce', 'count', 'İş gücü', 'Labour force'),
    f('employmentRate', 'percent', 'Kayıtlı istihdam oranı', 'Formal employment rate'),
    f('employed', 'count', 'Kayıtlı çalışan', 'Gainfully employed'),
    f('subsistence', 'count', 'Geçimlik tarım çalışanı', 'Subsistence farm workers'),
    f('unemployed', 'count', 'İşsiz', 'Unemployed'),
    f('dependents', 'count', 'Bakmakla yükümlü olunan', 'Dependents'),
    // SPEC-v39 2.4.1: sayi kardesi ve nufus artisi (yalniz doluyken yazilir; eski metin alani silinmez)
    f('foreignOwnership', 'percent', 'Yabancı sahiplik payı', 'Foreign ownership share'),
    f('popGrowth', 'percent', 'Nüfus artış hızı', 'Population growth rate'),
  ]),
  welfare: Object.freeze([
    f('landTransport', 'level', 'Kara ulaşımı', 'Land transport'),
    f('portAccess', 'level', 'Yabancı liman erişimi', 'Foreign port access'),
    f('rail', 'level', 'Demiryolu', 'Rail transport'),
    f('energyProduction', 'level', 'Enerji üretimi', 'Energy production'),
    f('energyDistribution', 'level', 'Enerji dağıtımı', 'Energy distribution'),
    f('water', 'level', 'Su dağıtımı', 'Water distribution'),
    f('mining', 'level', 'Maden verimliliği', 'Mining efficiency'),
    f('socialServices', 'level', 'Sosyal hizmetler', 'Social services'),
    f('workingConditions', 'level', 'Çalışma koşulları', 'Working conditions'),
    f('manufacturing', 'level', 'İmalat kapasitesi', 'Manufacturing capacity'),
    f('agriculture', 'level', 'Tarım verimliliği', 'Agricultural productivity'),
    f('education', 'level', 'Eğitim', 'Education'),
    f('judiciary', 'level', 'Yargı kapasitesi', 'Judicial capacity'),
    f('drugTrafficking', 'level', 'Uyuşturucu kaçakçılığı', 'Drug trafficking'),
    f('corruption', 'level', 'Yolsuzluk', 'Corruption'),
    f('forcedLabour', 'level', 'Zorla çalıştırma', 'Forced labour'),
    f('humanTrafficking', 'level', 'İnsan kaçakçılığı', 'Human trafficking'),
    f('communications', 'level', 'İletişim ağı', 'Communication network'),
    f('governmentControl', 'level', 'Devlet denetimi', 'Government control'),
    f('borderSecurity', 'level', 'Sınır güvenliği', 'Border security'),
    f('stability', 'level', 'Genel istikrar', 'Overall stability'),
    f('workday', 'text', 'İş günü süresi', 'Working day length'),
    f('ruralUrban', 'text', 'Kırsal / kentsel nüfus', 'Rural / urban population'),
    f('literacy', 'percent', 'Okuryazarlık', 'Literacy rate'),
    f('workHours', 'number', 'Günlük çalışma saati', 'Working hours per day'),
    f('urbanShare', 'percent', 'Kentsel nüfus payı', 'Urban population share'),
  ]),
  health: Object.freeze([
    f('doctors', 'number', '10 bin kişiye doktor', 'Doctors per 10k people'),
    f('hospitals', 'number', '100 bin kişiye hastane', 'Hospitals per 100k people'),
    f('infantMortality', 'percent', 'Bebek ölümü', 'Infant mortality'),
    f('lifeExpectancy', 'text', 'Ortalama ömür', 'Life expectancy'),
    f('epidemicRisk', 'level', 'Salgın riski', 'Epidemic risk'),
    f('quarantine', 'level', 'Karantina ağı', 'Quarantine network'),
    f('sanitation', 'level', 'Kent sağlığı', 'Urban sanitation'),
    f('housing', 'level', 'Konut kalitesi', 'Housing quality'),
    f('fireRisk', 'level', 'Yangın riski', 'Fire risk'),
    f('famineRisk', 'level', 'Kıtlık riski', 'Famine risk'),
    f('cleanWater', 'level', 'Temiz suya erişim', 'Clean water access'),
    f('malnutrition', 'level', 'Yetersiz beslenme riski', 'Malnutrition risk'),
    f('childLabour', 'level', 'Çocuk işçiliği', 'Child labour'),
    f('lifeYears', 'number', 'Ortalama ömür (yıl)', 'Life expectancy (years)'),
  ]),
  people: Object.freeze([
    f('age0to14', 'percent', '14 yaş altı', 'Under 15'),
    f('age15to64', 'percent', '15-64 yaş', '15 to 64'),
    f('age65plus', 'percent', '65 yaş ve üstü', '65 and over'),
  ]),
});
// Alan nesnesi tasiyan bolumler (SPEC-v35 1.2: econ, welfare, health, people)
export const FIELD_SECTIONS = Object.freeze(['econ', 'welfare', 'health', 'people']);
const FIELD_BY_KEY = new Map(FIELD_SECTIONS.flatMap((sec) => GOV_FIELDS[sec].map((x) => [`${sec}.${x.key}`, x])));
export function govField(section, key) { return FIELD_BY_KEY.get(`${section}.${key}`) || null; }

// Kartin bolumleri (gizli bolum listesi ve sekmeler). Siyasi partilerin Ingilizcesi "Political parties" ("Parties" taraflardir).
export const GOV_SECTIONS = Object.freeze([
  { key: 'econ', label: 'Ekonomi', labelEn: 'Economy' },
  { key: 'welfare', label: 'Refah ve kurumlar', labelEn: 'Welfare and institutions' },
  { key: 'health', label: 'Sağlık', labelEn: 'Health' },
  { key: 'people', label: 'Nüfus yapısı', labelEn: 'Population structure' },
  { key: 'relations', label: 'Dış ilişkiler', labelEn: 'Foreign relations' },
  { key: 'regions', label: 'Bölge istikrarı', labelEn: 'Regional stability' },
  { key: 'cabinet', label: 'Kabine', labelEn: 'Cabinet' },
  { key: 'parties', label: 'Siyasi partiler', labelEn: 'Political parties' },
  { key: 'security', label: 'Güvenlik kurumları', labelEn: 'Security institutions' },
  { key: 'events', label: 'Olaylar', labelEn: 'Events' },
  { key: 'ledger', label: 'Kasa hareketleri', labelEn: 'Treasury movements' },
].map(Object.freeze));
export const SECRET_SECTIONS = Object.freeze(GOV_SECTIONS.map((x) => x.key));
// Gizli bolumle birlikte gizlenen ust alanlar: tesis disi aylik gelir/gider ekonomiyle birlikte gizlidir (kasa ekonomidedir).
// Asama 1 duzeltmesi A-4: kasa hareketleri de; her satir aylik neti ve kasanin degisimini verir (ekonomi gizliyken sizardi).
// SPEC-v39 2.4.2: dovizli borc kalemleri (loans) de ekonomiyle birlikte gizlenir. SPEC-v41 5.1: vergi ve harcama (policy) da.
const SECTION_EXTRA_KEYS = Object.freeze({ econ: ['baseIncome', 'baseExpense', 'ledger', 'loans', 'policy'] });

// ---------------------------------------------------------------- sinirlar (SPEC-v35 1.1, 1.2)

export const GOV_BYTES_MAX = 32 * 1024; // kart basina JSON (UTF-8 bayt)
export const GOVS_MAX = 600; // komitede en cok kart
export const GOVS_TOTAL_BYTES = 6 * 1024 * 1024; // butun kartlar toplam
export const GOV_LIMITS = Object.freeze({
  value: 80, // money/percent/count/number alaninda metin degeri
  text: 200, // text alani
  number: 1e15, // |x| < 1e15 (para disi sayi alanlari)
  // SPEC-v39 karar K-C: para degerleri (money turu alanlar, borc kalemi tutari, kasa hareketi, taban gelir/gider, capa GSYIH ve
  // ucret) |x| < 1e21: IDR, VND, IRR gibi paralarda gercek buyuklukte GSYIH yazilabilsin. Eski kayitlar degismez. SPEC-v43: 1e18'den
  // yukseltildi; Iran'in riyalle GSYIH'si 5e17'dir, %40 enflasyonla iki yilda sinira takilip ulke islenmeden donuyordu.
  money: 1e21,
  relations: 250,
  regions: 60,
  cabinet: 60,
  parties: 30,
  security: 30,
  events: 200,
  ledger: 300,
  extra: 40,
  name: 120,
  role: 120,
  ideology: 200,
  members: 2000,
  eventText: 600,
  securityNote: 600,
  ledgerNote: 120,
  extraLabel: 80,
  extraValue: 200,
  currency: 40,
  currencyNote: 80,
  notes: 2000,
  score: 10,
  // SPEC-v39 2.4.2: borc kalemleri (kart basina veri tavani; taraf ya da delege kotasi degil)
  loans: 40,
  loanFrom: 80,
  loanNote: 120,
  loanRate: 100,
  // SPEC-v39 2.4.3: bagli ekonomi durumu
  modelPin: 20,
  modelLast: 12,
  modelOff: 4, // SPEC-v46 O14: motor bugun en cok 2 basamak yazar (shared/econ-link.js OFF_MAX)
  // SPEC-v46 2: topragin kokeni (land) ve payla kurulan ulkenin kaynaklari (real.from)
  land: 60,
});

// ---------------------------------------------------------------- yardimcilar

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
function text(v, max) {
  if (typeof v !== 'string') return '';
  return v.trim().slice(0, max);
}
// Sonlu sayi (|x| < max; varsayilan 1e15) ya da null
function finite(v, max = GOV_LIMITS.number) {
  return typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < max ? v : null;
}
// SPEC-v39 K-C: para degeri (|x| < 1e21) ya da null
const money = (v) => finite(v, GOV_LIMITS.money);
// Alan turunun sayi siniri: para 1e21, oteki turler 1e15
export const numberLimit = (type) => (type === 'money' ? GOV_LIMITS.money : GOV_LIMITS.number);

// UTF-8 bayt sayisi (tarayicida Buffer yok; TextEncoder her ortamda olmayabilir)
export function utf8Length(s) {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) { n += 4; i++; } else n += 3;
  }
  return n;
}

// Kartin JSON boyutu (UTF-8 bayt). Kart degismez nesnedir: olcu nesne basina bir kez hesaplanir.
const sizes = new WeakMap();
export function govBytes(card) {
  if (!isObj(card)) return 0;
  let n = sizes.get(card);
  if (n === undefined) {
    n = utf8Length(JSON.stringify(card));
    sizes.set(card, n);
  }
  return n;
}

// Kart anahtari: uc buyuk harfli ulke kodu ya da devlet ogesi kimligi (shared/admin1.js OWNER_RE). Il kodu kabul edilmez.
export function isGovKey(v) {
  return isOwnerValue(v);
}
export const isStateKey = (v) => isItemOwner(v);

// SPEC-v40 B-01: ulke haritada yok mu (birlesen ya da elle gizlenen: ulke degisikliginde hidden). Dunya listesine, siralamalara ve
// aylik islemeye girmez; karti silinmez. Yalniz state.countries okunur: sunucuda oturumun, istemcide IZLEYENIN gordugu hal. Bir
// degisikligin izleyiciye kapali olmasi (visibility) bu degildir: o izleyiciye degisiklik hic gitmez, ulke onun haritasindadir.
// Yayin bekleyen gizleme (pending.hidden) de sayilmaz: ulke yayina kadar haritadadir.
export function offMap(state, id) {
  const c = state && isObj(state.countries) && !isStateKey(id) ? state.countries[id] : null;
  return !!c && c.hidden === true;
}

// Alan degeri: turune gore normalize; gecersiz ya da bos ise undefined (yazilmaz)
export function normalizeFieldValue(type, v) {
  if (type === 'level') return isLevel(v) ? v : undefined;
  if (type === 'text') { const s = text(v, GOV_LIMITS.text); return s || undefined; }
  const n = finite(v, numberLimit(type));
  if (n !== null) return n;
  const s = text(v, GOV_LIMITS.value);
  return s || undefined;
}

function normalizeSection(section, raw) {
  if (!isObj(raw)) return null;
  const out = {};
  for (const fd of GOV_FIELDS[section]) {
    if (!hasOwn(raw, fd.key)) continue;
    const v = normalizeFieldValue(fd.type, raw[fd.key]);
    if (v !== undefined) out[fd.key] = v;
  }
  return Object.keys(out).length ? out : null;
}

function normalizeExtra(raw) {
  if (!isObj(raw)) return null;
  const out = {};
  for (const sec of FIELD_SECTIONS) {
    if (!Array.isArray(raw[sec])) continue;
    const rows = [];
    for (const r of raw[sec]) {
      if (rows.length >= GOV_LIMITS.extra) break;
      if (!isObj(r)) continue;
      const label = text(r.label, GOV_LIMITS.extraLabel);
      const value = text(r.value, GOV_LIMITS.extraValue);
      if (!label && !value) continue;
      rows.push({ label, value });
    }
    if (rows.length) out[sec] = rows;
  }
  return Object.keys(out).length ? out : null;
}

// Liste: her satir row(raw) ile normalize; null satir atlanir; en cok max satir
function list(raw, max, row) {
  if (!Array.isArray(raw)) return null;
  const out = [];
  for (const r of raw) {
    if (out.length >= max) break;
    if (!isObj(r)) continue;
    const x = row(r);
    if (x) out.push(x);
  }
  return out.length ? out : null;
}

const levelOr = (o, k, v) => { if (isLevel(v)) o[k] = v; };

// ---------------------------------------------------------------- SPEC-v39: borc kalemleri, bagli ekonomi, kasa satiri alanlari

export const CODE_RE = /^[A-Z]{3}$/;
export const LOAN_KEY_RE = /^[a-z0-9]{4}$/;
// SPEC-v41 5.4: alacakli ulkenin defteri: lend (borc verildi), back (elden odendi), in (vadesinde geri geldi)
// SPEC-v46 Y9: late (odenemedi, ertelendi), ease (borc yapilandirildi)
export const LOAN_KINDS = Object.freeze(['take', 'repay', 'due', 'lend', 'back', 'in', 'late', 'ease', 'give', 'got']); // give, got (SPEC-v47 B1): ulkeden ulkeye hibe
// fin: SPEC-v43 3; SPEC-v46: occ isgal altindaki il (Y3), unp odenmeyen gider (Y9). Sona eklenir
export const LEDGER_SRC_KEYS = Object.freeze(['inc', 'exp', 'fac', 'tar', 'int', 'fxi', 'army', 'lend', 'fin', 'occ', 'unp']);

// Kasa satiri src: { inc, exp, fac, tar, int, fxi, army, lend, fin, occ, unp } tam sayi, yalniz sifirdan farkli; sira sabit. Bossa null.
function normalizeLedgerSrc(raw) {
  if (!isObj(raw)) return null;
  const out = {};
  for (const k of LEDGER_SRC_KEYS) {
    const n = money(raw[k]);
    if (n === null) continue;
    const v = Math.round(n);
    if (v !== 0) out[k] = v;
  }
  return Object.keys(out).length ? out : null;
}

// Kasa satiri loan: { k, kind, cur, amt, perUsd?, who? }. who: paranin gittigi ya da geldigi ulke (gov:pay). Gecersizse null.
function normalizeLedgerLoan(raw) {
  if (!isObj(raw)) return null;
  if (typeof raw.k !== 'string' || !LOAN_KEY_RE.test(raw.k)) return null;
  if (!LOAN_KINDS.includes(raw.kind)) return null;
  if (typeof raw.cur !== 'string' || !CODE_RE.test(raw.cur)) return null;
  const amt = money(raw.amt);
  if (amt === null || !(amt > 0)) return null;
  const out = { k: raw.k, kind: raw.kind, cur: raw.cur, amt };
  const p = finite(raw.perUsd);
  if (p !== null && p > 0) out.perUsd = p;
  if (typeof raw.who === 'string' && isGovKey(raw.who)) out.who = raw.who;
  return out;
}

// Borc kalemi (2.4.2): { k, cur, amount, rate?, due?, from?, note?, lender? }. Kimligi ya da tutari gecersiz kalem null. lender
// (SPEC-v41 5.4): alacakli ulke (kod ya da devlet ogesi); karti varsa faiz ve anapara onun kasasina girer.
export function normalizeLoan(r) {
  if (!isObj(r)) return null;
  if (typeof r.k !== 'string' || !LOAN_KEY_RE.test(r.k)) return null;
  if (typeof r.cur !== 'string' || !CODE_RE.test(r.cur)) return null;
  const amount = money(r.amount);
  if (amount === null || !(amount > 0)) return null;
  const out = { k: r.k, cur: r.cur, amount };
  const rate = finite(r.rate);
  if (rate !== null && rate >= 0 && rate <= GOV_LIMITS.loanRate) out.rate = rate;
  const due = normalizeGameDate(r.due);
  if (due) out.due = due;
  const from = text(r.from, GOV_LIMITS.loanFrom);
  if (from) out.from = from;
  const note = text(r.note, GOV_LIMITS.loanNote);
  if (note) out.note = note;
  if (isOwnerValue(r.lender)) out.lender = r.lender;
  // SPEC-v46 Y9: late ertelenen faiz ve anapara (kalemin parasiyla), eased son yapilandirmanin gunu
  const late = money(r.late);
  if (late !== null && late > 0) out.late = late;
  const eased = normalizeGameDate(r.eased);
  if (eased) out.eased = eased;
  return out;
}

// Kalem listesi: en cok 40, kimlik kartta benzersiz (ikinci kez gelen duser). Bossa null.
export function normalizeLoans(raw) {
  if (!Array.isArray(raw)) return null;
  const out = [];
  const seen = new Set();
  for (const r of raw) {
    if (out.length >= GOV_LIMITS.loans) break;
    const x = normalizeLoan(r);
    if (!x || seen.has(x.k)) continue;
    seen.add(x.k);
    out.push(x);
  }
  return out.length ? out : null;
}

// Bagli ekonomi (2.4.3). Capa anahtarlari ve bant adlari sabit sirada; verisi olmayan capa yazilmaz.
// SPEC-v40 E-06: exp acilistaki taban gider (gider kesintisinin bedeli); eski kartta yoksa bag calismaz.
export const MODEL_ANCHOR_KEYS = Object.freeze(['i', 'pi', 'tar', 'gdp', 'stab', 'cor', 'wage', 'exp']);
export const MODEL_BANDS = Object.freeze({ inf: 4, un: 3, cash: 3, wage: 3, debt: 3 }); // bant -> en buyuk numara (4.4)
export const MODEL_PRICE_MIN = 1e-3;
export const MODEL_PRICE_MAX = 1e9;
const LEVEL_FIELD_KEYS = new Set([...FIELD_BY_KEY].filter(([, fd]) => fd.type === 'level').map(([k]) => k));
// Bag suruculerinin capalari (4.2): lv derece sirasi (istikrar ve yolsuzluk stab ve cor'da), n sayi, m liste ortalamasi
const FIRST_LEVELS = ['health.malnutrition', 'health.sanitation', 'health.cleanWater'];
export const MODEL_LEVEL_ANCHORS = Object.freeze([...FIRST_LEVELS, ...[...LEVEL_FIELD_KEYS].filter((k) => !FIRST_LEVELS.includes(k)
  && k !== 'welfare.stability' && k !== 'welfare.corruption')]);
export const MODEL_NUM_ANCHORS = Object.freeze(['econ.population', 'econ.gdpGrowth', 'econ.exports', 'econ.imports', 'econ.minWage', 'econ.debtDue',
  'econ.laborForce', 'econ.employmentRate', 'econ.employed', 'econ.subsistence', 'econ.dependents', 'econ.foreignOwnership', 'welfare.literacy', 'welfare.workHours', 'welfare.urbanShare', 'health.doctors', 'health.hospitals',
  'health.infantMortality', 'health.lifeYears', 'people.age0to14', 'people.age15to64', 'people.age65plus']);
export const MODEL_LIST_ANCHORS = Object.freeze(['relations', 'regions', 'security.effectiveness', 'security.politicization', 'security.morale']);
export const MODEL_SLOW = Object.freeze({ 'welfare.literacy': 10 }); // yavas bag payi (B39): alan -> |puan| tavani
// SPEC-v41 anlik capalar (yalniz doluyken): army asker esdegeri (varligi yeni baglari acar; SPEC-v46: up'li kartta kadro, yeni kartta 0), tax ve spend politika basamagi, sup hukumet
// destegi (0-100), cut ve gain ulkeler arasi baglarin acilistaki ticaret payi (shared/ties.js)
export const MODEL_V41_ANCHORS = Object.freeze({ army: [-1e12, 1e12], tax: [-2, 2], spend: [-2, 2], sup: [0, 100], cut: [0, 0.9], gain: [0, 0.9] });
// SPEC-v43 3: fin acilistaki aylik acigi kapatan yeni borc (yillik GSYIH payi), dr ic borcun acilistaki ortalama faizi (politika faizinden ayri)
// tr: acilistaki kisi basi buyumeyi izleyen kamu giderinin yillik sabit fiyatli gidisi (%; SPEC-v46 Y2 arti yonu de acar); endeksi model.trend.
// oil: petrol ve gaz geliri (GSYIH %; petrol sokunda uretici)
// aid (SPEC-v47 B3): Kriz Masasinin yazdigi dis destek (yillik GSYIH payi; 0 kapali). Yoksa acilis aciginin %10'u asan kismi (shared/econ-link.js aidOf)
export const MODEL_V43_ANCHORS = Object.freeze({ fin: [0, 10], dr: [0, 100], tr: [-60, 15], oil: [0, 100], aid: [0, 10] });
// SPEC-v46 0: up 1 yeni kurallar acik (yeni kartta dogustan, eski kartta ilk tarih ilerlemesinde; shared/econ-link.js openGate). mil yalniz eski
// kartta: ordunun acilista zaten butcede olan yillik gideri, kisi basi GSYIH kati (toprak ve nufus degisince sicramaz).
// usd kisi basi GSYIH ($, kur sokunun referansiyla): birligin maas ve bakim payi bunu okur (shared/upkeep-cost.js headUsd), zamanla oynamaz.
// Acilis tabanlari, kollar doldurur: ruin yikimin GSYIH'den goturdugu % (Y8), dq borcun GSYIH'ye orani % (O12), fac tesislerin yillik neti, GSYIH %'si (O16)
export const MODEL_V46_ANCHORS = Object.freeze({ up: [1, 1], mil: [-1e13, 1e13], ruin: [0, 100], dq: [0, 1e5], fac: [-1e4, 1e4], usd: [0, 1e9] });
// inc (SPEC-v48): yalniz GSYIH'si girilmemis ulkede. Borc yuku gelire gore olculur: yillik gelirin, ulkenin buyuklugu yerine gecen tutara orani (shared/econ-link.js shareOf)
export const MODEL_V48_ANCHORS = Object.freeze({ inc: [0.01, 10] });
// SPEC-v49, yalniz GSYIH'si girilmemis ulkede: tb dis ticaretin fiyatlari ve buyumeyi izlemeye basladigi gunun endeksi; hd birligin giderini fiyatlayan kisi
// basi tutar (kartin parasiyla, endeksler 1 iken; oyun hesabi). Ikisi de yeni kartta dogustan, eski kartta ilk ay basinda yazilir
export const MODEL_V49_ANCHORS = Object.freeze({ tb: [1e-9, 1e12], hd: [1e-9, 1e18] });
// Sayi capalarinin hepsi, yazim sirasiyla
export const MODEL_SCALAR_ANCHORS = Object.freeze({ ...MODEL_V41_ANCHORS, ...MODEL_V43_ANCHORS, ...MODEL_V46_ANCHORS, ...MODEL_V48_ANCHORS, ...MODEL_V49_ANCHORS });
// lv1: v41 oncesi kartta yeni baglarin (liman -> ithalat, salgin -> buyume, buyuk tek sok) derece capasi: baglar acildigi gunku derece.
// Yalniz lv'den farkliysa yazilir: coktan oynamis derece tarih ilerleyince ikinci kez sok olmasin (shared/econ-link.js openGate)
export const MODEL_GATE_LEVELS = Object.freeze(['welfare.portAccess', 'health.epidemicRisk', 'welfare.energyProduction', 'welfare.energyDistribution']);
export const MODEL_STATE = Object.freeze({ rateRef: [-100, 1e4], demand: [-100, 100], flee: [0, 1200], unpaid: [0, 1e20], shut: [1, 1], debtRef: [0, 1e5] });
const intIn = (v, lo, hi) => (Number.isInteger(v) && v >= lo && v <= hi ? v : null);

function normalizeAnchors(raw) {
  if (!isObj(raw)) return null;
  const out = {};
  for (const k of MODEL_ANCHOR_KEYS) {
    if (k === 'stab' || k === 'cor') { const v = intIn(raw[k], 0, LEVEL_KEYS.length - 1); if (v !== null) out[k] = v; continue; }
    const n = k === 'gdp' || k === 'wage' || k === 'exp' ? money(raw[k]) : finite(raw[k]);
    if (n !== null) out[k] = n;
  }
  for (const [k, [lo, hi]] of Object.entries(MODEL_SCALAR_ANCHORS)) { const v = finite(raw[k]); if (v !== null && v >= lo && v <= hi) out[k] = v; }
  if (isObj(raw.n)) {
    const n = {};
    for (const k of MODEL_NUM_ANCHORS) { const v = finite(raw.n[k], numberLimit(FIELD_BY_KEY.get(k).type)); if (v !== null) n[k] = v; }
    if (Object.keys(n).length) out.n = n;
  }
  for (const [at, keys] of [['lv', MODEL_LEVEL_ANCHORS], ['lv1', MODEL_GATE_LEVELS]]) {
    if (!isObj(raw[at])) continue;
    const lv = {};
    for (const k of keys) { const v = intIn(raw[at][k], 0, LEVEL_KEYS.length - 1); if (v !== null) lv[k] = v; }
    if (Object.keys(lv).length) out[at] = lv;
  }
  if (isObj(raw.m)) {
    const m = {};
    for (const k of MODEL_LIST_ANCHORS) { const v = finite(raw.m[k]); if (v !== null && v >= 0 && v <= GOV_LIMITS.score) m[k] = v; }
    if (Object.keys(m).length) out.m = m;
  }
  if (isObj(raw.b)) {
    const b = {};
    for (const [k, max] of Object.entries(MODEL_BANDS)) { const v = intIn(raw.b[k], 0, max); if (v !== null) b[k] = v; }
    if (Object.keys(b).length) out.b = b;
  }
  return Object.keys(out).length ? out : null;
}

function normalizeModelLast(raw) {
  if (!isObj(raw)) return null;
  const date = normalizeGameDate(raw.date);
  const d = {};
  if (isObj(raw.d)) {
    for (const [k, pair] of Object.entries(raw.d)) {
      if (Object.keys(d).length >= GOV_LIMITS.modelLast) break;
      if (!FIELD_BY_KEY.has(k) || !Array.isArray(pair) || pair.length !== 2) continue;
      const fd = FIELD_BY_KEY.get(k);
      const ok = (v) => (fd.type === 'level' ? isLevel(v) : finite(v, numberLimit(fd.type)) !== null);
      if (ok(pair[0]) && ok(pair[1])) d[k] = [pair[0], pair[1]];
    }
  }
  if (!date && !Object.keys(d).length) return null;
  const out = {};
  if (date) out.date = date;
  if (Object.keys(d).length) out.d = d;
  return out;
}

// SPEC-v50: suren olaylarin birlesen ulkedeki payi (shared/crises.js crisisMix): [{ on: { [olay kimligi ya da coup]: pay }, gdp?, ex?, im?, inc?, exp?, till?: sonecegi gun }].
// Bozuk kayit duser; carpansiz satir yalniz olayi anar (crisisMix)
const MIX_MAX = 128; // surebilen 60 olayin her biri, darbe, ayni turden olanlar (ikiserli ve birlikte) ve hepsi birden
function normalizeMix(raw) {
  const out = [];
  for (const m of Array.isArray(raw) ? raw : []) {
    if (out.length >= MIX_MAX) break;
    const ids = Object.entries(isObj(m) && isObj(m.on) ? m.on : {}).slice(0, MIX_MAX);
    if (!ids.length || ids.some(([id, x]) => !(id === 'coup' || /^[a-z]+_[a-z0-9]{6,24}$/.test(id)) || !(finite(x) > 0) || x > 100)) continue;
    const by = {};
    for (const k of ['gdp', 'ex', 'im', 'inc', 'exp']) { const v = finite(m[k]); if (v !== null && v !== 1 && v >= 0.1 && v <= 10) by[k] = v; }
    if (!Object.keys(by).length && ['gdp', 'ex', 'im', 'inc', 'exp'].some((k) => k in m)) continue;
    const till = normalizeGameDate(m.till);
    out.push({ on: Object.fromEntries(ids), ...(till ? { till } : {}), ...by });
  }
  return out.some((m) => Object.keys(m).some((k) => k !== 'on' && k !== 'till')) ? out : null;
}

// model: v 1 degilse null (bagli ekonomi kapali). Sira: v, since, anc, price, wage, pop, debtRate, off, slow, pin, mix, last. price yoksa ya
// da sinir disindaysa 1; wage (ucretlerin fiyatlara uyarlanmasi) ve pop (nufus endeksi) yalniz 1'den farkliyken yazilir. debtRate (SPEC-v40
// E-06): ic borcun ortalama faizi; yoksa acilistaki faiz (anc.i).
export function normalizeModel(raw) {
  if (!isObj(raw) || raw.v !== 1) return null;
  const out = { v: 1 };
  const since = normalizeGameDate(raw.since);
  if (since) out.since = since;
  const anc = normalizeAnchors(raw.anc);
  if (anc) out.anc = anc;
  const price = finite(raw.price);
  out.price = price !== null && price >= MODEL_PRICE_MIN && price <= MODEL_PRICE_MAX ? price : 1;
  for (const k of ['wage', 'pop', 'trend', 'rise']) { // rise (SPEC-v48): GSYIH'si girilmemis ulkenin gelirinin sabit fiyatli buyumesi
    const x = finite(raw[k]);
    if (x !== null && x !== 1 && x >= MODEL_PRICE_MIN && x <= MODEL_PRICE_MAX) out[k] = x;
  }
  const debtRate = finite(raw.debtRate);
  if (debtRate !== null && debtRate >= 0 && debtRate <= GOV_LIMITS.loanRate) out.debtRate = debtRate;
  // SPEC-v41 5.4: ulkenin barindirdigi, henuz uyum saglamamis multeciler (kisi); ay basinda azalir
  const raised = money(raw.raised); // SPEC-v43 3: bu ay alinan borc; ay basinda ic borca yazilir
  if (raised !== null && raised > 0) out.raised = raised;
  const guests = finite(raw.guests);
  if (guests !== null && guests >= 1) out.guests = guests;
  // SPEC-v46, ekonomi kolu yazar: rateRef ekonominin alistigi politika faizi (O13; 0 da gercek deger), demand ay basindaki dunya talebi % (O15), flee goc veren
  // ay sayisi (O14), unpaid bu ay odenemeyen gider (Y9), shut kimse borc vermiyor, debtRef acilistaki borcun ve acilis aciginin bugunku
  // orani, GSYIH %'si (SPEC-v47 B2; 0 da gercek deger)
  for (const [k, [lo, hi]] of Object.entries(MODEL_STATE)) { const v = finite(raw[k], GOV_LIMITS.money); if (v !== null && (v !== 0 || k === 'rateRef' || k === 'debtRef') && v >= lo && v <= hi) out[k] = v; }
  if (isObj(raw.off)) {
    const off = {};
    for (const [k, v] of Object.entries(raw.off)) {
      if (!LEVEL_FIELD_KEYS.has(k)) continue;
      const n = intIn(v, -GOV_LIMITS.modelOff, GOV_LIMITS.modelOff);
      if (n) off[k] = n;
    }
    if (Object.keys(off).length) out.off = off;
  }
  if (isObj(raw.slow)) {
    const slow = {};
    for (const [k, cap] of Object.entries(MODEL_SLOW)) { const v = finite(raw.slow[k]); if (v && Math.abs(v) <= cap) slow[k] = v; }
    if (Object.keys(slow).length) out.slow = slow;
  }
  if (Array.isArray(raw.pin)) {
    const pin = [];
    for (const k of raw.pin) {
      if (pin.length >= GOV_LIMITS.modelPin) break;
      if (typeof k === 'string' && TREND_KEY_SET.has(k) && !pin.includes(k)) pin.push(k);
    }
    if (pin.length) out.pin = pin;
  }
  const mix = normalizeMix(raw.mix);
  if (mix) out.mix = mix;
  const last = normalizeModelLast(raw.last);
  if (last) out.last = last;
  return out;
}

const ROWS = {
  relations: (r) => {
    const name = text(r.name, GOV_LIMITS.name);
    const code = isOwnerValue(r.code) ? r.code : '';
    if (!name && !code) return null;
    const n = Number(r.score);
    const score = Number.isFinite(n) ? Math.min(GOV_LIMITS.score, Math.max(0, Math.round(n))) : 0;
    const out = { name, score };
    if (code) out.code = code;
    return out;
  },
  regions: (r) => {
    const name = text(r.name, GOV_LIMITS.name);
    if (!name) return null;
    const out = { name };
    levelOr(out, 'level', r.level);
    return out;
  },
  cabinet: (r) => {
    const role = text(r.role, GOV_LIMITS.role);
    const name = text(r.name, GOV_LIMITS.name);
    return role || name ? { role, name } : null;
  },
  parties: (r) => {
    const name = text(r.name, GOV_LIMITS.name);
    const ideology = text(r.ideology, GOV_LIMITS.ideology);
    const members = typeof r.members === 'string' ? r.members.slice(0, GOV_LIMITS.members).trim() : '';
    if (!name && !ideology && !members) return null;
    const out = { name, ideology, members };
    if (r.inGov === true || r.gov === true) out.inGov = true;
    // SPEC-v41 5.3: destek orani (0-100). Hukumette isareti v35'ten beri inGov adiyla saklanir; gov yalniz girdi olarak da okunur
    if (typeof r.support === 'number' && Number.isFinite(r.support)) out.support = Math.round(Math.min(100, Math.max(0, r.support)) * 10) / 10;
    return out;
  },
  security: (r) => {
    const name = text(r.name, GOV_LIMITS.name);
    if (!name) return null;
    const out = { name };
    // Not: alan adlari dizgi olarak yazilmaz; "memnuniyet" alaninin Ingilizce adi test/v24-sozcuk bekcisinin yasak kokunu
    // icerir (SPEC-v35 1.2 alan adi sabit). Arayuz bu alani dizgisiz okur (asama 2 notu).
    if (isLevel(r.effectiveness)) out.effectiveness = r.effectiveness;
    if (isLevel(r.politicization)) out.politicization = r.politicization;
    if (isLevel(r.satisfaction)) out.satisfaction = r.satisfaction;
    const note = text(r.note, GOV_LIMITS.securityNote);
    if (note) out.note = note;
    return out;
  },
  // textEn (v49): yalniz uygulamanin yazdigi olayda (secim, hukumetin dusmesi); elle yazilan olay tek kutudur
  events: (r) => {
    const txt = text(r.text, GOV_LIMITS.eventText);
    if (!txt) return null;
    const date = normalizeGameDate(r.date);
    const en = text(r.textEn, GOV_LIMITS.eventText);
    return { ...(date ? { date } : {}), text: txt, ...(en && en !== txt ? { textEn: en } : {}) };
  },
  // Kasa hareketi: { date?, amount, note?, days? }. days: "Gelir ve giderleri isle" satiri (islenen gun sayisi; arayuz iki
  // dilli metni kendisi kurar), note: elle hareketin notu (tek kutu)
  ledger: (r) => {
    const amount = money(r.amount);
    if (amount === null) return null;
    const out = {};
    const date = normalizeGameDate(r.date);
    if (date) out.date = date;
    out.amount = amount;
    const note = text(r.note, GOV_LIMITS.ledgerNote);
    if (note) out.note = note;
    const days = Number(r.days);
    if (Number.isInteger(days) && days > 0 && days <= 100000) out.days = days;
    // SPEC-v39 2.4.4: tarih ilerlemesi satirinda aylik netin kalemleri, borc isleminde islem ozeti (yalniz doluyken)
    const src = normalizeLedgerSrc(r.src);
    if (src) out.src = src;
    const loan = normalizeLedgerLoan(r.loan);
    if (loan) out.loan = loan;
    return out;
  },
};
export const LIST_SECTIONS = Object.freeze(Object.keys(ROWS));

// Uygulamanin yazdigi siyaset olaylari (server/ops-gov-ties.js gov:politics): { adli, adsiz } cumleler iki dilde. {p}: hukumetteki partiler
export const POLITICS_TEXT = Object.freeze({
  election: { tr: ['Seçim: hükümette {p}', 'Seçim yapıldı'], en: ['Election: {p} in government', 'Election held'] },
  fell: { tr: ['Hükümet düştü: yeni hükümette {p}', 'Hükümet düştü'], en: ['The government fell: {p} in the new government', 'The government fell'] },
});
const withParties = (tpl, p) => tpl.replace('{p}', () => p);
// Olayin iki dilde metni [TR, EN]. v49'dan eski kayitta uygulama iki dili tek metinde yan yana yazardi ("Seçim: ... / Election: ..."):
// metin o kalibin aynisiysa ikiye ayrilir, kayit degismez. Elle yazilan olay iki dilde de yazildigi gibidir
export function eventPair(ev) {
  const txt = ev && typeof ev.text === 'string' ? ev.text : '';
  if (ev && ev.textEn) return [txt || ev.textEn, ev.textEn];
  for (const { tr, en } of Object.values(POLITICS_TEXT)) {
    if (txt === `${tr[1]} / ${en[1]}`) return [tr[1], en[1]];
    const head = tr[0].replace('{p}', '');
    if (!txt.startsWith(head)) continue;
    // "{head}{p} / {en'in {p}'den oncesi}{p}{sonrasi}": p iki yerde ayni
    const size = (txt.length - head.length - 3 - en[0].length + 3) / 2;
    const p = Number.isInteger(size) && size > 0 ? txt.slice(head.length, head.length + size) : '';
    const pair = [withParties(tr[0], p), withParties(en[0], p)];
    if (p && txt === pair.join(' / ')) return pair;
  }
  return [txt, txt];
}

// SPEC-v37 3.4: egilim. Sayi (money/percent/count/number) ya da derece (level) alaninin gov:update'teki son degisiklikten onceki
// degeri kartta prev['bolum.alan'] olarak durur. Metin alaninin egilimi yok. Doner: alanin egilim degeri ya da undefined
// (sayi alaninda yalniz sonlu sayi; metin olarak saklanmis sayi alaninin egilimi yok).
export function trendValue(field, v) {
  if (!field || field.type === 'text') return undefined;
  if (field.type === 'level') return isLevel(v) ? v : undefined;
  return finite(v, numberLimit(field.type)) === null ? undefined : v;
}
export const TREND_KEYS = Object.freeze([...FIELD_BY_KEY].filter(([, fd]) => fd.type !== 'text').map(([k]) => k));
const TREND_KEY_SET = new Set(TREND_KEYS);

// prev: yalniz bilinen egilim anahtarlari, deger o alanin gecerli egilim degeri ve alanin bugunku degeri de egilim degeri
// (deger silinince ya da metne donunce prev de duser). body: normalize edilmis bolumler. Bos ise null.
function normalizePrev(raw, body) {
  if (!isObj(raw)) return null;
  const out = {};
  for (const k of TREND_KEYS) {
    if (!hasOwn(raw, k)) continue;
    const fd = FIELD_BY_KEY.get(k);
    const [sec, key] = k.split('.');
    const v = trendValue(fd, raw[k]);
    if (v === undefined || !isObj(body[sec]) || trendValue(fd, body[sec][key]) === undefined) continue;
    out[k] = v;
  }
  return Object.keys(out).length ? out : null;
}

// Kart gorunurlugu: public | admin | custom; inherit yok, varsayilan admin (yalniz Kriz Masasi).
// SPEC-v37 1.1: sunucu suzgeci kartin gorunurlugunu artik OKUMAZ (Kriz Masasi disindaki herkes karti gorur). Islev eski kayitlarin
// alanini normalize etmek ve eski istemci icin durur.
export function govVisibility(v) {
  const n = normalizeVisibility(isObj(v) ? v : null, { fallbackMode: 'admin' });
  return n.mode === 'inherit' ? normalizeVisibility({ mode: 'admin' }) : n;
}

// Kasaya tutar ekler (econ.budget metinse ya da yoksa 0'dan baslar) ve hareket satirini yazar; kasanin eski egilimi duser. Doner: yeni kart
// ya da null (para siniri asildi)
// SPEC-v44 9: gercek veriyle kurulan ulkede kasanin resmi degeri yoktur. Masa bir tutar verene kadar bos kalir: aylik net birikmez,
// kendiliginden cikan bedel (takviye, afet) dusulmez. Sifirdan eksiye inen uydurma bir kasa cikmasin.
export const blankCash = (card) => isObj(card) && isObj(card.real) && finite(isObj(card.econ) ? card.econ.budget : null, GOV_LIMITS.money) === null;

export function treasuryMove(card, amount, row) {
  const E = isObj(card.econ) ? card.econ : {};
  const budget = (finite(E.budget, GOV_LIMITS.money) ?? 0) + amount;
  if (!(Math.abs(budget) < GOV_LIMITS.money)) return null;
  return dropPrev({ ...card, econ: { ...E, budget }, ledger: [...(Array.isArray(card.ledger) ? card.ledger : []), row].slice(-GOV_LIMITS.ledger) }, 'econ.budget');
}
// Alanin egilimini (prev) dusurur: deger elle degil, bir hareketle degisti
export function dropPrev(card, key) {
  if (!isObj(card.prev) || !Object.prototype.hasOwnProperty.call(card.prev, key)) return card;
  const { [key]: _drop, ...prev } = card.prev; // eslint-disable-line no-unused-vars
  const { prev: _prev, ...rest } = card; // eslint-disable-line no-unused-vars
  return Object.keys(prev).length ? { ...rest, prev } : rest;
}

// SPEC-v41 2, 4.4: gecici sarsintilar { war?: { v, at? }, crisis?: { v, at? } } (hesabi shared/shocks.js'te; o modul istemcide acilista
// yuklenmez). Yalniz bilinen turler, sonlu ve sifirdan buyuk deger. Bossa null
export const SHOCK_MAX = Object.freeze({ war: 1e5, crisis: 100 });
export const CRISIS_SOURCES = Object.freeze(['election', 'fell', 'land', 'coup']); // secim, hukumetin dusmesi, toprak kaybi, darbe girisimi
export function normalizeShocks(raw) {
  if (!isObj(raw)) return null;
  const out = {};
  for (const [k, max] of Object.entries(SHOCK_MAX)) {
    const v = isObj(raw[k]) ? finite(raw[k].v) : null;
    if (v === null || !(v > 0)) continue;
    const at = normalizeGameDate(raw[k].at);
    out[k] = { v: Math.min(max, v), ...(at ? { at } : {}), ...(k === 'crisis' && CRISIS_SOURCES.includes(raw[k].src) ? { src: raw[k].src } : {}) };
  }
  return Object.keys(out).length ? out : null;
}

// SPEC-v41 5.1: vergi ve kamu harcamasi basamagi { tax?, spend? }: -2..+2 tam sayi; 0 (normal) yazilmaz. Bossa null
export const POLICY_KEYS = Object.freeze(['tax', 'spend']);
export const POLICY_MAX = 2;
export function normalizePolicy(raw) {
  if (!isObj(raw)) return null;
  const out = {};
  for (const k of POLICY_KEYS) { const v = intIn(raw[k], -POLICY_MAX, POLICY_MAX); if (v) out[k] = v; }
  return Object.keys(out).length ? out : null;
}
// SPEC-v41 5.3: hukumet destegi (hukumetteki partilerin toplami, 0-100) ya da null (hic oran girilmemis: bag yok)
export function govSupport(card) {
  const rows = isObj(card) && Array.isArray(card.parties) ? card.parties.filter(isObj) : [];
  const has = (r) => typeof r.support === 'number' && Number.isFinite(r.support);
  if (!rows.some(has)) return null;
  return Math.min(100, Math.round(rows.reduce((n, r) => (r.inGov === true && has(r) ? n + r.support : n), 0) * 10) / 10);
}

// SPEC-v43 4.1: resmi verinin kaynagi { at?, set, f: { 'bolum.alan': [ham deger, yil, gosterge no] }, fill?: ['bolum.alan'] }. at: kurulusun
// oyun tarihi, set: verinin alindigi gun, fill: oyun degeriyle dolan alanlar. Gostergeler shared/gov-real.js REAL_INDICATORS
// SPEC-v46 3: src 'pay' ise degerler from'daki ulkelerin resmi verisinden, elindeki topraga gore (oyun hesabi)
export const scoreStep = (v) => Math.min(LEVEL_KEYS.length - 1, Math.max(0, Math.floor(v / (100 / LEVEL_KEYS.length)))); // yonetisim puani (0-100) -> derece sirasi
export const REAL_EXTRA_KEYS = Object.freeze(['baseIncome', 'baseExpense', 'loans', 'debtRate', 'oil', 'gas', 'mil']); // mil: savunma, GSYIH %'si (SPEC-v46 O6)
const isRealKey = (k) => FIELD_BY_KEY.has(k) || REAL_EXTRA_KEYS.includes(k);
export function normalizeReal(raw) {
  if (!isObj(raw)) return null;
  const out = {};
  for (const k of ['at', 'set']) { const d = normalizeGameDate(raw[k]); if (d) out[k] = d; }
  const f = {};
  for (const [k, x] of Object.entries(isObj(raw.f) ? raw.f : {})) {
    if (!isRealKey(k) || !Array.isArray(x) || money(x[0]) === null || intIn(x[1], 1900, 2200) === null || intIn(x[2], 0, 199) === null) continue;
    f[k] = [x[0], x[1], x[2]];
  }
  if (Object.keys(f).length) out.f = f;
  const fill = Array.isArray(raw.fill) ? [...new Set(raw.fill.filter(isRealKey))] : [];
  if (fill.length) out.fill = fill;
  const from = raw.src === 'pay' && Array.isArray(raw.from) ? [...new Set(raw.from.filter((x) => typeof x === 'string' && CODE_RE.test(x)))].slice(0, GOV_LIMITS.land) : [];
  if (from.length) { out.src = 'pay'; out.from = from; }
  return out.f || out.fill || out.src ? out : null;
}
// SPEC-v46 2: koken agirligi { ULKE: [kn, kg] }: o ulkeden gelen topragin nufusu ve GSYIH'si, alanin kendi topragina gore kac kat deger
// tasiyor. Yalniz sunucu yazar (server/land.js), delegeye gitmez. Bossa null
export function normalizeLand(raw) {
  if (!isObj(raw)) return null;
  const out = {};
  const ok = (v) => { const n = finite(v); return n !== null && n > 0 && n <= 1e9; };
  for (const [k, x] of Object.entries(raw)) {
    if (Object.keys(out).length >= GOV_LIMITS.land) break;
    if (CODE_RE.test(k) && Array.isArray(x) && x.length === 2 && x.every(ok)) out[k] = [x[0], x[1]];
  }
  return Object.keys(out).length ? out : null;
}
// Kaynagin izleyiciye giden hali (4.3): gizli bolumun (ve onunla gizlenen ust alanlarin) kaynagi gitmez, kurulus gunu hic gitmez
function redactReal(real, secret) {
  const hid = (k) => secret.includes(REAL_EXTRA_KEYS.includes(k) ? 'econ' : k.split('.')[0]);
  const { at: _at, ...rest } = real; // eslint-disable-line no-unused-vars
  return normalizeReal({ ...rest, f: Object.fromEntries(Object.entries(real.f || {}).filter(([k]) => !hid(k))), fill: (real.fill || []).filter((k) => !hid(k)) });
}

// Kart (SPEC-v35 1.2). Hepsi istege bagli; varsayilan ya da bos alan ve bos bolum yazilmaz. Bozuk girdi null.
// Tamamen bos kart (yalniz id ve updatedAt) de null: koleksiyondan silinir. id verilmezse raw.id kullanilir.
export function normalizeGov(raw, id = undefined) {
  if (!isObj(raw)) return null;
  const key = id === undefined ? raw.id : id;
  if (!isGovKey(key)) return null;
  const out = { id: key };
  if (Number.isFinite(raw.updatedAt)) out.updatedAt = raw.updatedAt;
  const body = {};
  const vis = govVisibility(raw.visibility);
  if (vis.mode !== 'admin') body.visibility = vis.mode === 'custom' ? vis : { ...vis, allowedProfiles: [], allowedGroups: [] };
  const delegation = normalizeParties(raw.delegation);
  if (delegation) body.delegation = delegation;
  if (Array.isArray(raw.secret)) {
    const secret = SECRET_SECTIONS.filter((k) => raw.secret.includes(k));
    if (secret.length) body.secret = secret;
  }
  const currency = text(raw.currency, GOV_LIMITS.currency);
  if (currency) body.currency = currency;
  const currencyNote = text(raw.currencyNote, GOV_LIMITS.currencyNote);
  if (currencyNote) body.currencyNote = currencyNote;
  for (const sec of FIELD_SECTIONS) {
    const v = normalizeSection(sec, raw[sec]);
    if (v) body[sec] = v;
  }
  const extra = normalizeExtra(raw.extra);
  if (extra) body.extra = extra;
  for (const k of LIST_SECTIONS) {
    if (k === 'ledger') continue;
    const v = list(raw[k], GOV_LIMITS[k], ROWS[k]);
    if (v) body[k] = v;
  }
  for (const k of ['baseIncome', 'baseExpense']) {
    const n = money(raw[k]);
    if (n !== null && n > 0) body[k] = n;
  }
  const policy = normalizePolicy(raw.policy);
  if (policy) body.policy = policy;
  // SPEC-v39 2.5: loans baseExpense ile settledThrough arasinda, model ledger ile notes arasinda; ikisi de yalniz doluyken
  const loans = normalizeLoans(raw.loans);
  if (loans) body.loans = loans;
  const settled = normalizeGameDate(raw.settledThrough);
  if (settled) body.settledThrough = settled;
  // Asama 1 duzeltmesi A-1: yuvarlama artigi (shared/economy.js settleAmount); yalniz islenmis gunle birlikte anlamlidir
  const carry = finite(raw.settleCarry);
  if (settled && carry !== null && carry !== 0 && Math.abs(carry) < 1) body.settleCarry = carry;
  // kasa hareketleri: en yenisi sonda; tavanda en eskiler duser
  const ledger = Array.isArray(raw.ledger) ? list(raw.ledger.slice(-GOV_LIMITS.ledger), GOV_LIMITS.ledger, ROWS.ledger) : null;
  if (ledger) body.ledger = ledger;
  const model = normalizeModel(raw.model);
  if (model) body.model = model;
  const shocks = normalizeShocks(raw.shocks); // SPEC-v41 2: yalniz sunucu yazar
  if (shocks) body.shocks = shocks;
  const real = normalizeReal(raw.real); // SPEC-v43 4.1: yalniz sunucu yazar
  if (real) body.real = real;
  // SPEC-v49: icinde gelirden olculen bir pay tasiyan alanlar ("oyun hesabi"); yalniz sunucu yazar, masa alani yazinca duser
  if (Array.isArray(raw.est) && raw.est.includes('econ.gdp') && body.econ && finite(body.econ.gdp, GOV_LIMITS.money) !== null) body.est = ['econ.gdp'];
  const land = normalizeLand(raw.land); // SPEC-v46 2: yalniz sunucu yazar
  if (land) body.land = land;
  const track = normalizeTrack(raw.track); // SPEC-v44 3.1: yalniz sunucu yazar
  if (track) body.track = track;
  const notes = typeof raw.notes === 'string' ? raw.notes.slice(0, GOV_LIMITS.notes).trim() : '';
  if (notes) body.notes = notes;
  if (!Object.keys(body).length) return null;
  // SPEC-v37 3.4: egilim kartin sonunda (eski kayitta yok: yukleme bicimi degismez). Tek basina kart dogurmaz.
  const prev = normalizePrev(raw.prev, body);
  if (prev) body.prev = prev;
  return Object.assign(out, body);
}

// Kart koleksiyonu { [anahtar]: kart }. stateIds (Set) verilirse devlet anahtari yalniz bu kumedeki (var olan, kind: 'state')
// ogeye ait olabilir. Gecersiz, bos ya da tavani asan kart atlanir; anahtar ve kartin id'si ayni olur.
// Asama 1 duzeltmesi A-5: yukleme yollari da (oturum dosyasi, sablon, proje, yedek, kayit noktasi) kart basina tavana uyar.
// Kartin boyu GOV_LOAD_BYTES_MAX'i asiyorsa once en eski kasa hareketleri duser (fitLedger, 32 KB'a kadar); yine sigmayan kart
// alinmaz (elle buyutulmus dosya). Pay: uygulamanin kendi yazdigi kart 32 KB'i ancak birkac on bayt asabilir (gelir/gider
// islemesinin islenmis gunu, artigi ve son hareket satiri); o kart yuklemede degismez. Toplam 6 MB yuklemede sorulmaz: gelir ve
// gider islemesi hareket listelerini buyutur ve yalniz kart basina kirpar; toplam yuklemede kesilseydi kart kaybolurdu.
export const GOV_LOAD_BYTES_MAX = GOV_BYTES_MAX + 1024;
export function normalizeGovs(obj, { stateIds = null } = {}) {
  const out = {};
  if (!isObj(obj)) return out;
  let n = 0;
  for (const [key, raw] of Object.entries(obj)) {
    if (n >= GOVS_MAX) break;
    if (!isGovKey(key)) continue;
    if (isItemOwner(key) && stateIds && !stateIds.has(key)) continue;
    let card = normalizeGov(raw, key);
    if (!card) continue;
    if (govBytes(card) > GOV_LOAD_BYTES_MAX) {
      card = fitLedger(card);
      if (govBytes(card) > GOV_LOAD_BYTES_MAX) continue;
    }
    out[key] = card;
    n++;
  }
  return out;
}

// Toplam kart boyutu
export function govsBytes(govs) {
  let n = 0;
  if (isObj(govs)) for (const card of Object.values(govs)) n += govBytes(card);
  return n;
}

// Kasa hareketleri kart tavanina sigmiyorsa en eski satirlar duser (gelir/gider isleme ve elle hareket kartin baska alanlarini
// kucultmez; hareket listesi buyuyen parca). Yine sigmiyorsa gidis cizgisi (track, SPEC-v44 3.1) birakilir: tavani asan kart yuklemede
// duserdi. Doner: yeni kart (ya da ayni kart)
export function fitLedger(card) {
  if (!isObj(card) || govBytes(card) <= GOV_BYTES_MAX) return card;
  let next = card;
  let ledger = Array.isArray(card.ledger) ? card.ledger : [];
  while (ledger.length > 1 && govBytes(next) > GOV_BYTES_MAX) {
    ledger = ledger.slice(Math.max(1, Math.ceil(ledger.length / 10)));
    next = { ...card, ledger };
  }
  if (!next.track || govBytes(next) <= GOV_BYTES_MAX) return next;
  const { track: _t, ...rest } = next; // eslint-disable-line no-unused-vars
  return rest;
}

// Nesnenin verilen anahtarlar disindaki kopyasi. Kopyalayip delete etmek nesneyi yavas (sozluk) bicime dusurur, sonraki her kopya ve metin de yavaslar
export function copyWithout(o, drop) {
  const out = {};
  for (const k of Object.keys(o)) if (!drop.has(k)) out[k] = o[k];
  return out;
}

// Delegeye giden kopya (SPEC-v35 1.4). delegation: izleyici bu ulkenin delegasyonunda (kartin tamamini okur). publicView: sunum
// kipi (PUBLIC_VIEWER) ya da delegasyon disi izleyici: gizli bolumler gitmez. visibility, delegation, secret, settledThrough,
// settleCarry hicbir delegeye gitmez. Delegasyon disindaki izleyiciye updatedAt da gitmez (yalniz gizli bolum degisince zamani sizmasin).
// SPEC-v37 1.2: kasa hareketleri (ledger) delegasyon disina hic gitmez (rakip kasanin kendisini gorur). Egilim (prev) bolumle ayni
// kuralla: gizli bolumun prev satirlari delegasyon disina gitmez.
// model (SPEC-v39 9): bagli ekonomi durumu (capalar, kaymalar) yalniz Kriz Masasinda; delegasyon sunucunun dokumunu alir (Asama 2). shocks (SPEC-v41
// 2.3): sarsintinin ham hali gitmez, puani calc icinde gider. track (SPEC-v44 3.1): gidis yamayla gitmez, pencere acilinca istenir (GET gov-track).
// land (SPEC-v46 2): topragin kokeni yalniz Kriz Masasinda
export function redactGov(card, { delegation = false, publicView = false } = {}) {
  if (!isObj(card)) return null;
  const { visibility: _v, delegation: _d, secret: _s, settledThrough: _t, settleCarry: _c, model: _m, shocks: _k, track: _g, land: _l, ...full } = card; // eslint-disable-line no-unused-vars
  if (delegation && !publicView) return full;
  const { updatedAt: _u, ledger: _r, ...out } = full; // eslint-disable-line no-unused-vars
  const secret = Array.isArray(card.secret) ? card.secret : [];
  if (secret.includes('econ')) delete out.est;
  if (isObj(out.real)) { const real = redactReal(out.real, secret); if (real) out.real = real; else delete out.real; }
  for (const k of secret) {
    delete out[k];
    for (const x of SECTION_EXTRA_KEYS[k] || []) delete out[x];
    if (k !== 'ledger' && isObj(out.extra) && hasOwn(out.extra, k)) {
      const extra = { ...out.extra };
      delete extra[k];
      if (Object.keys(extra).length) out.extra = extra; else delete out.extra;
    }
  }
  if (isObj(out.prev) && secret.length) {
    const prev = {};
    for (const [k, v] of Object.entries(out.prev)) if (!secret.includes(k.split('.')[0])) prev[k] = v;
    if (Object.keys(prev).length) out.prev = prev; else delete out.prev;
  }
  return out;
}

// Hesaplanan degerler (yazilmaz, gosterilir): dis ticaret dengesi ve issizlik orani (yuzde). Hesaplanamayan anahtar yok.
export function computed(card) {
  const e = isObj(card) && isObj(card.econ) ? card.econ : {};
  const out = {};
  if (money(e.exports) !== null && money(e.imports) !== null) out.tradeBalance = e.exports - e.imports;
  if (finite(e.unemployed) !== null && finite(e.laborForce) !== null && e.laborForce > 0) out.unemploymentRate = (e.unemployed / e.laborForce) * 100;
  return out;
}

// Gosterim (saf; t() istemcide). Sayi yerel binlik ayiriciyla; yuzde Turkcede basta (%12), Ingilizcede sonda (12%). Metin
// oldugu gibi; derece anahtari { label, labelEn } kaydi olarak doner (istemci label() ile cevirir). Bos deger ''.
export function formatValue(field, value, locale = 'tr-TR') {
  if (value === undefined || value === null || value === '') return '';
  if (typeof value === 'string') {
    if (field && field.type === 'level') return LEVELS.find((l) => l.key === value) || value;
    return value;
  }
  if (typeof value !== 'number' || !Number.isFinite(value)) return '';
  const type = field ? field.type : 'number';
  const digits = type === 'count' ? 0 : 2;
  const s = new Intl.NumberFormat(locale, { maximumFractionDigits: digits }).format(value);
  if (type === 'percent') return String(locale).startsWith('tr') ? s.replace(/^([-\u2212]?)/, '$1%') : `${s}%`; // "-%1"
  return s;
}
