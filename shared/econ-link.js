// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Bagli ulke ekonomisi: anlik katman ve derece kurallari
// (docs/SPEC-v39.md 4.1-4.5, 5). Butun katsayilar ve ornekler komitenin kurgusudur; hicbir gercek ulkenin verisi ya da tahmini degildir.
// Saf modul: DOM, ag ve disk bilmez. econView(card, ctx) karti degistirmez; etkin kopyayi, "Neden?" dokumunu, hesaplanan
// gostergeleri, derece hedeflerini ve aylik net dokumunu dondurur. Hesaplanan hicbir sey karta yazilmaz (v36 etki kalibi).
// Katmanlar: 1 turetilmis alanlar, 2 tesis etkileri (shared/effects.js, degismez), 3 derece kaymalari (model.off), 4 borc kimlikleri
// (B1, B2; model kapali da), 5 anlik baglar B3-B70 (yalniz model acikken, LINK_ORDER sirasiyla), 6 calc, eq ve aylik net.
// SPEC-v41: savas, ordu, politika, hukumet destegi ve ulkeler arasi baglar (B51-B71). Haritadan gelen girdileri (tesisler, isgal, ordu,
// baglar, alacaklar) shared/world-inputs.js bir kez kurar: ctx.world. Liman -> ithalat, salgin -> buyume, ordu ve buyuk tek sok baglari
// yalniz ordu capasi (anc.army) yazilmis kartta calisir: v41 oncesi kartta capa ilk tarih ilerlemesinde yazilir (openGate), ekran sicramaz.
// SPEC-v46: yeni kurallar yalniz anc.up tasiyan kartta (upOpen): yeni kart onunla dogar, eski kart ilk tarih ilerlemesinde acilir (openGate) ve o
// gun hicbir sayi oynamaz. Ordunun gideri orada haritadan okunur (world.upkeep, shared/upkeep-cost.js) ve hicbir islem onu tabana katmaz.
// SPEC-v42: hazir olaylar (B72-B80, shared/crises.js). Gecicidir: capa, taban ve "Yeni denge" olaysiz halden hesaplanir (calmWorld).
// Anlik baglar yalniz sayi alanlarina yazar; dereceler yalniz ay basinda kuralla (R1-R15) oynar. Bu yuzden anlik katman dongusuzdur.
// Ayni motor (runLinks) iki yerde calisir: gosterimde dokumlu (econView), zaman katmaninda dokumsuz (simOf).
import { applyEffects, EFFECT_FIELDS } from './effects.js';
import { timeFactors } from './economy.js';
import { cardCurrencyCode, conv, depAtDay, perUsd, shockOf, FX_BASE } from './fx.js';
import { GOV_FIELDS, FIELD_SECTIONS, MODEL_NUM_ANCHORS, MODEL_LEVEL_ANCHORS, MODEL_LIST_ANCHORS, MODEL_BANDS, MODEL_V43_ANCHORS, MODEL_V48_ANCHORS, MODEL_SCALAR_ANCHORS, MODEL_GATE_LEVELS, govSupport } from './gov.js';
import { shockNow, shockScore, shockEntry } from './shocks.js';
import { worldInputs } from './world-inputs.js';
import { crisisForces, crisisEffects, crisisMix, coupSteps, crisisKind } from './crises.js';

import { linkCountryNames } from './party-country.js';
import { headAnchor, shockPull, HEAD_UNKNOWN } from './upkeep-cost.js';
import { relationShift } from './neutral-relations.js';

export { worldInputs, linkCountryNames }; // istemci motoru tek yerden alir (dinamik ice aktarma)

// ---------------------------------------------------------------- sabitler

const LEVEL_KEYS = Object.freeze(['none', 'inadequate', 'low', 'moderate', 'high', 'veryHigh']); // shared/gov.js LEVELS sirasi
const LEVEL_TOP = LEVEL_KEYS.length - 1;
export const OFF_MAX = 2; // derece kaymasi -2..+2
export const OFF_DEEP = 4; // SPEC-v46 O14: istikrar, odeyememede ve en ust savas yorgunlugunda birer basamak daha iner (lowOf)
export const MODEL_VERSION = 1;
export const PRICE_MIN = 1e-3;
export const PRICE_MAX = 1e9;
// SPEC-v39 karar K-C: para degerleri |x| < 1e21 (shared/gov.js GOV_LIMITS.money); para disi alanlar normalize'da 1e15'te kalir
const NUM_MAX = 1e21;
// SPEC-v46 K8: bos derece ekranda bos kalir; motor onu yalniz degisim hesabi icin Orta sayar (capasi da Orta: tek basina hicbir sey oynatmaz)
const BLANK_LEVEL = LEVEL_KEYS.indexOf('moderate');

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const num = (v) => (typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < NUM_MAX ? v : null);
const pos = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 && v < NUM_MAX ? v : 0);
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const capAbs = (x, cap) => clamp(x, -cap, cap);
const isEmpty = (v) => v === undefined || v === null || v === '';
const levelIdx = (v) => (typeof v === 'string' ? LEVEL_KEYS.indexOf(v) : -1);
const zero = (x) => (x === 0 ? 0 : x); // -0 yazilmasin
const h = (x) => Math.max(0, x - 10);
const has = (x) => !Number.isNaN(x); // sayi dizilerinde NaN: deger yok
const tidy = (x) => Number(x.toPrecision(12));

// Alan dizinleri: baglarin okudugu ve yazdigi alanlar shared/gov.js katalogundan gelir (elle liste yok)
const keysOf = (ok) => FIELD_SECTIONS.flatMap((sec) => GOV_FIELDS[sec].filter(ok).map((f) => `${sec}.${f.key}`));
const LV_KEYS = Object.freeze(keysOf((f) => f.type === 'level'));
const NUM_KEYS = Object.freeze(keysOf((f) => f.type !== 'level' && f.type !== 'text'));
// Kartta olmayan ara degerler, capadan fark olarak (capalari hep 0): kayitli istihdam ve gecimlik tarim payi (puan), asgari ucret
// (%, fiyat uyarlamasi haric). Adlari ve Neden? baglantilari alanin kendisidir.
// SPEC-v40: ithalatin sabit fiyatli tutarindaki degisim (%) ve taban giderdeki kesinti (%, yalniz eksi).
// SPEC-v41: politika basamaklari ve hukumet destegi (capalari anc.tax, anc.spend, anc.sup), barinan multeciler (nufusun %'si)
const X_FIELD = Object.freeze({ 'x.formal': 'econ.employed', 'x.subs': 'econ.subsistence', 'x.minWage': 'econ.minWage', 'x.imports': 'econ.imports', 'x.cut': 'baseExpense',
  'x.tax': 'policy.tax', 'x.spend': 'policy.spend', 'x.sup': 'parties', 'x.guests': 'model.guests', 'x.fall': 'parties' }); // x.fall (SPEC-v46 O14): destekte 30 puani asan dusus
const X_KEYS = Object.keys(X_FIELD);
const index = (a) => new Map(a.map((k, i) => [k, i]));
const LI = index(LV_KEYS);
const NI = index([...NUM_KEYS, ...X_KEYS]);
const NN = NI.size;
const NL = LV_KEYS.length;
// Listelerin ortalamalari: dis iliskiler (0-10 puan), bolge istikrari ve guvenlik kurumlari (derece sirasi). id: satirin kimligi
const LISTS = Object.freeze([
  { key: 'relations', at: 'relations', of: (r) => num(r.score), id: (r) => r.code || r.name },
  { key: 'regions', at: 'regions', of: (r) => levelIdx(r.level), id: (r) => r.name },
  { key: 'security.effectiveness', at: 'security', of: (r) => levelIdx(r.effectiveness), id: (r) => r.name },
  { key: 'security.politicization', at: 'security', of: (r) => levelIdx(r.politicization), id: (r) => r.name },
  { key: 'security.morale', at: 'security', of: (r) => levelIdx(r.satisfaction), id: (r) => r.name },
]);
const MI = index(MODEL_LIST_ANCHORS);
export const levelSlot = (key) => LI.get(key); // derecenin motor dizini (shared/econ-time.js)

// ---------------------------------------------------------------- surucu adlari

const phrase = (label, labelEn) => Object.freeze({ label, labelEn });
// Cumle icinde kucuk harfle; katalogdaki adi uzun olanlar burada kisalir
const SHORT = {
  'welfare.portAccess': ['liman erişimi', 'port access'], 'welfare.mining': ['maden', 'mining'], 'welfare.manufacturing': ['imalat', 'manufacturing'],
  'welfare.agriculture': ['tarım', 'agriculture'], 'welfare.judiciary': ['yargı', 'judiciary'], 'welfare.stability': ['istikrar', 'stability'],
  'welfare.rail': ['demiryolu', 'rail'], 'welfare.communications': ['iletişim', 'communications'],
  'health.doctors': ['doktor sayısı', 'number of doctors'], 'health.hospitals': ['hastane sayısı', 'number of hospitals'],
  'health.malnutrition': ['yetersiz beslenme', 'malnutrition'], 'health.cleanWater': ['temiz su', 'clean water'],
  'health.lifeYears': ['ortalama ömür', 'life expectancy'], 'welfare.workHours': ['çalışma saati', 'working hours'],
  'welfare.urbanShare': ['kentsel nüfus', 'urban population'], 'econ.minWage': ['asgari ücret', 'minimum wage'],
  'econ.employed': ['kayıtlı istihdam', 'formal employment'], 'econ.subsistence': ['geçimlik tarım', 'subsistence farming'],
  baseExpense: ['taban gider', 'base spending'],
  relations: ['dış ilişkiler', 'foreign relations'], regions: ['bölge istikrarı', 'regional stability'],
  'security.effectiveness': ['güvenlik kurumlarının etkinliği', 'effectiveness of security institutions'],
  'security.politicization': ['güvenlik kurumlarının siyasallaşması', 'politicization of security institutions'],
  'security.morale': ['güvenlik personelinin morali', 'morale in security institutions'],
  'policy.tax': ['vergi', 'taxes'], 'policy.spend': ['kamu harcaması', 'public spending'], parties: ['hükümet desteği', 'support for the government'],
  'model.guests': ['mülteci yükü', 'refugees hosted'], fx: ['para biriminin çöküşü', 'currency collapse'],
};
export const DRIVER_NAMES = Object.freeze(Object.fromEntries([
  ...FIELD_SECTIONS.flatMap((sec) => GOV_FIELDS[sec].map((f) => [`${sec}.${f.key}`, phrase(f.label.toLocaleLowerCase('tr'), f.labelEn.toLowerCase())])),
  ...Object.entries(SHORT).map(([k, v]) => [k, phrase(v[0], v[1])]),
]));

// ---------------------------------------------------------------- bag tablosu (SPEC-v39 4.3; tek dogruluk kaynagi)

// Surucu terimi: surucunun capaya gore farki x agirlik. L derece (basamak), P sayi (puan, yil, saat), R sayi (yuzde degisim), A liste
// ortalamasi. cap: terimin mutlak tavani.
// Butun terimler ayni bicimdedir (test yalniz buyuk tek sokta): ay ay donen kural dongusu tek nesne bicimi gorsun.
const makeTerm = (t, key, i, w, cap, test = '') => Object.freeze({ t, key, i, w, cap, test });
const term = (t, map) => (key, w, cap = Infinity) => {
  const i = map.get(key);
  if (i === undefined) throw new Error(`bag surucusu bilinmiyor: ${key}`);
  return makeTerm(t, X_FIELD[key] || key, i, w, cap);
};
const L = term(0, LI);
const P = term(1, NI);
const R = term(2, NI);
const A = term(3, MI);
const G = term(6, LI); // derece, yeni baglarin capasina gore (anc.lv1, yoksa anc.lv)

// Metin sablonlari iki dillidir; {d} surucunun degisimidir (mutlak deger), {n} degisen suruculerin adlari (cok surucu tek baslikta
// toplanir). up: surucu artti ya da iyilesti, down: azaldi ya da kotulesti. from: surucu anahtarlari, to: hedef anahtarlari
// ('bolum.alan', 'money.<kalem>', 'calc.<gosterge>'). k: katsayi; cap: payin mutlak tavani (puan); mul: carpan araligi; terms: toplanan
// suruculer (pay = k x toplam); when: A anlik, T tarih ilerleyince; always: model kapaliyken de calisir.
const link = (o) => Object.freeze({ ...o, from: Object.freeze(o.from || o.terms.map((x) => x.key)), to: Object.freeze(o.to),
  ...(o.terms ? { terms: Object.freeze(o.terms) } : {}) });
const FX_NOTE = phrase('geçici, 6 ayda yarıya iner', 'temporary, halves in 6 months');
const FX_UP = phrase('Kur %{d} değer kaybetti', 'Currency lost {d}% of its value');
const FX_DOWN = phrase('Kur %{d} değer kazandı', 'Currency gained {d}% in value');
const RATE_UP = phrase('Faiz {d} puan yükseldi', 'Interest rate up {d} points');
const RATE_DOWN = phrase('Faiz {d} puan düştü', 'Interest rate down {d} points');
const TAR_UP = phrase('Gümrük {d} puan arttı', 'Tariff up {d} points');
const TAR_DOWN = phrase('Gümrük {d} puan azaldı', 'Tariff down {d} points');
const JOBS = ['econ.unemployed', 'econ.employed', 'econ.employmentRate'];
const WAR_UP = phrase('Savaş yorgunluğu {d}', 'War fatigue {d}');
const WAR_NOTE = phrase('geçici, barışta söner', 'temporary, fades in peace');
const CRISIS_UP = phrase('Siyasi sarsıntı {d}', 'Political turmoil {d}');
const TAX_UP = phrase('Vergi {d} basamak arttı', 'Taxes up {d} steps');
const TAX_DOWN = phrase('Vergi {d} basamak azaldı', 'Taxes down {d} steps');
const SPEND_UP = phrase('Kamu harcaması {d} basamak arttı', 'Public spending up {d} steps');
const SPEND_DOWN = phrase('Kamu harcaması {d} basamak azaldı', 'Public spending down {d} steps');
// SPEC-v46 Y8: yikimi GSYIH'den okunan on derece
const WORKS = Object.freeze(['landTransport', 'rail', 'portAccess', 'energyProduction', 'energyDistribution', 'water', 'communications', 'mining', 'manufacturing', 'agriculture'].map((k) => `welfare.${k}`));
const EVENT_NOTE = phrase('geçici, zamanla söner', 'temporary, fades over time');
// SPEC-v42 1: hazir olaylarin baglari: tur -> [kimlik, hedefler, gecici derece basamaklari]
const EVENTS = Object.freeze({
  oil: ['B72', ['econ.inflation', 'econ.gdpGrowth', 'econ.exports', 'econ.imports', 'money.inc']],
  food: ['B73', ['econ.inflation', 'econ.gdpGrowth', 'econ.exports'], ['health.famineRisk', 'health.malnutrition']],
  epidemic: ['B74', ['econ.gdpGrowth', 'money.exp'], ['health.epidemicRisk']],
  recession: ['B75', ['econ.gdpGrowth', 'econ.foreignOwnership', 'econ.exports']],
  strike: ['B76', ['econ.gdpGrowth', 'econ.exports', 'money.inc']],
  route: ['B77', ['econ.exports', 'econ.imports'], ['welfare.portAccess']],
  disaster: ['B78', ['econ.gdpGrowth'], ['welfare.landTransport', 'health.housing']],
  boom: ['B79', ['econ.gdpGrowth', 'econ.foreignOwnership', 'econ.inflation']],
});
export const LINKS = Object.freeze([
  link({ id: 'B1', from: ['fx', 'loans'], to: ['calc.totalDebt'], when: 'A', always: true,
    up: phrase('Kur: döviz borcunun yerel karşılığı', 'Exchange rate: local value of foreign debt') }),
  link({ id: 'B2', from: ['fx', 'loans'], to: ['money.fxi'], when: 'AT', always: true,
    up: phrase('Dış borç faizi, güncel kurla', 'Foreign debt interest at the current rate') }),
  link({ id: 'B3', from: ['fx'], to: ['econ.inflation'], k: 0.3, cap: 30, when: 'A', temporary: true, up: FX_UP, down: FX_DOWN, note: FX_NOTE }),
  link({ id: 'B4', from: ['fx'], to: ['econ.exports'], k: 0.004, mul: [0.5, 2], when: 'A', temporary: true, up: FX_UP, down: FX_DOWN, note: FX_NOTE }),
  link({ id: 'B5', from: ['fx'], to: ['econ.imports'], k: -0.003, mul: [0.5, 1.5], when: 'A', temporary: true, up: FX_UP, down: FX_DOWN, note: FX_NOTE }),
  link({ id: 'B6', from: ['econ.tariff'], to: ['econ.imports'], k: -0.005, mul: [0.5, 1.5], when: 'A', up: TAR_UP, down: TAR_DOWN }),
  link({ id: 'B7', from: ['econ.tariff', 'econ.imports'], to: ['money.tar'], k: 1 / 1200, when: 'AT', up: TAR_UP, down: TAR_DOWN }),
  link({ id: 'B8', from: ['econ.interestRate'], to: ['econ.inflation'], k: -0.25, cap: 15, when: 'A', up: RATE_UP, down: RATE_DOWN }),
  link({ id: 'B9', from: ['econ.interestRate'], to: ['econ.gdpGrowth'], k: -0.15, cap: 5, when: 'A', up: RATE_UP, down: RATE_DOWN }),
  link({ id: 'B10', from: ['econ.inflation'], to: ['econ.gdpGrowth'], k: -0.05, cap: 5, when: 'A',
    up: phrase('Enflasyonun %10 üstü kısmı {d} puan arttı', 'Inflation above 10% rose by {d} points'),
    down: phrase('Enflasyonun %10 üstü kısmı {d} puan azaldı', 'Inflation above 10% fell by {d} points') }),
  link({ id: 'B11', from: ['welfare.stability'], to: ['econ.gdpGrowth'], k: 0.5, cap: 2.5, when: 'A',
    up: phrase('İstikrar {d} basamak yükseldi', 'Stability up {d} steps'), down: phrase('İstikrar {d} basamak düştü', 'Stability down {d} steps') }),
  link({ id: 'B12', from: ['welfare.corruption'], to: ['econ.gdpGrowth'], k: -0.3, cap: 1.5, when: 'A',
    up: phrase('Yolsuzluk {d} basamak arttı', 'Corruption up {d} steps'), down: phrase('Yolsuzluk {d} basamak azaldı', 'Corruption down {d} steps') }),
  link({ id: 'B13', from: ['econ.gdpGrowth'], to: JOBS, k: -0.4, cap: 10, when: 'A',
    up: phrase('Büyüme yavaşladı: işsizlik {d} puan arttı', 'Slower growth: unemployment up {d} points'),
    down: phrase('Büyüme hızlandı: işsizlik {d} puan azaldı', 'Faster growth: unemployment down {d} points') }),
  link({ id: 'B14', from: ['econ.gdp'], to: ['econ.exports', 'econ.imports', 'money.inc'], range: [0.25, 4], when: 'A',
    up: phrase('Ekonomi ölçeği x{d} (GSYİH, açılışa göre)', 'Economy scale x{d} (GDP against the start)') }),
  link({ id: 'B15', from: ['model.price'], to: ['money.exp'], when: 'A', up: phrase('Fiyat endeksi x{d}', 'Price index x{d}') }),
  // SPEC-v40 E-06: politika faizi ic borca yillara yayilarak gecer (model.debtRate: borcun ortalama faizi; her ay RATE_PASS kadar yaklasir)
  link({ id: 'B16', from: ['econ.interestRate', 'econ.debt'], to: ['money.int'], range: [0, 100], when: 'AT',
    up: phrase('İç borç faizi (borcun ortalama faizi %{d})', 'Domestic debt interest (average rate {d}%)') }),
  link({ id: 'B17', terms: [L('health.malnutrition', 1), L('health.sanitation', -1), L('health.cleanWater', -1)], to: ['health.infantMortality'],
    k: 0.1, cap: 2, when: 'A',
    up: phrase('Beslenme, su ve kent sağlığı {d} basamak kötüleşti', 'Nutrition, water and sanitation worse by {d} steps'),
    down: phrase('Beslenme, su ve kent sağlığı {d} basamak iyileşti', 'Nutrition, water and sanitation better by {d} steps') }),
  // ucretler
  link({ id: 'B18', from: ['model.price'], to: ['econ.minWage', 'econ.avgWage'], mul: [PRICE_MIN, PRICE_MAX], when: 'AT',
    up: phrase('Ücretler zamanla fiyatlara uyarlandı (x{d})', 'Wages adjusted to prices over time (x{d})') }),
  link({ id: 'B19', from: ['econ.minWage'], to: ['econ.avgWage'], k: 0.003, mul: [0.7, 1.5], when: 'A',
    up: phrase('Asgari ücret %{d} arttı', 'Minimum wage up {d}%'), down: phrase('Asgari ücret %{d} azaldı', 'Minimum wage down {d}%') }),
  link({ id: 'B20', from: ['econ.avgWage'], to: ['econ.inflation'], k: 0.1, cap: 5, when: 'A',
    up: phrase('Ücretler %{d} arttı', 'Wages up {d}%'), down: phrase('Ücretler %{d} azaldı', 'Wages down {d}%') }),
  // arz ve altyapi
  link({ id: 'B21', terms: [L('welfare.agriculture', 1), L('welfare.energyProduction', 0.5), L('welfare.energyDistribution', 0.5)], to: ['econ.inflation'],
    k: -0.6, cap: 4, when: 'A',
    up: phrase('Gıda ve enerji arzı güçlendi: {n}', 'Food and energy supply stronger: {n}'),
    down: phrase('Gıda ve enerji arzı zayıfladı: {n}', 'Food and energy supply weaker: {n}') }),
  link({ id: 'B22', terms: [L('welfare.landTransport', 1), L('welfare.rail', 1), L('welfare.energyProduction', 1), L('welfare.energyDistribution', 1),
    L('welfare.communications', 1)], to: ['econ.gdpGrowth'], k: 0.2, cap: 2, when: 'A',
    up: phrase('Altyapı güçlendi: {n}', 'Infrastructure stronger: {n}'), down: phrase('Altyapı zayıfladı: {n}', 'Infrastructure weaker: {n}') }),
  link({ id: 'B23', terms: [P('welfare.literacy', 1)], to: ['econ.gdpGrowth'], k: 0.05, cap: 1, when: 'A',
    up: phrase('Okuryazarlık {d} puan arttı', 'Literacy up {d} points'), down: phrase('Okuryazarlık {d} puan düştü', 'Literacy down {d} points') }),
  link({ id: 'B24', terms: [P('econ.foreignOwnership', 1)], to: ['econ.gdpGrowth'], k: 0.03, cap: 1, when: 'A',
    up: phrase('Yabancı yatırım payı {d} puan arttı', 'Foreign investment share up {d} points'),
    down: phrase('Yabancı yatırım payı {d} puan azaldı', 'Foreign investment share down {d} points') }),
  link({ id: 'B25', terms: [P('welfare.workHours', 0.3), L('welfare.workingConditions', 0.1), P('x.subs', -0.04), P('welfare.urbanShare', 0.02)],
    to: ['econ.gdpGrowth'], k: 1, cap: 1.5, when: 'A',
    up: phrase('Üretkenlik arttı: {n}', 'Productivity up: {n}'), down: phrase('Üretkenlik azaldı: {n}', 'Productivity down: {n}') }),
  link({ id: 'B26', terms: [R('econ.debtDue', 1)], to: ['econ.gdpGrowth'], k: -0.01, cap: 1, when: 'A',
    up: phrase('Bu yıl ödenecek borç %{d} arttı', 'Debt due this year up {d}%'), down: phrase('Bu yıl ödenecek borç %{d} azaldı', 'Debt due this year down {d}%') }),
  link({ id: 'B27', terms: [P('x.minWage', 1)], to: JOBS, k: 0.05, cap: 3, when: 'A',
    up: phrase('Asgari ücret %{d} arttı: işe alım yavaşladı', 'Minimum wage up {d}%: slower hiring'),
    down: phrase('Asgari ücret %{d} azaldı: işe alım hızlandı', 'Minimum wage down {d}%: faster hiring') }),
  // ihracat
  link({ id: 'B28', terms: [L('welfare.portAccess', 1), L('welfare.mining', 1), L('welfare.manufacturing', 1), L('welfare.agriculture', 1)], to: ['econ.exports'],
    k: 0.04, mul: [0.5, 1.5], when: 'A',
    up: phrase('Üretim ve limanlar güçlendi: {n}', 'Production and ports stronger: {n}'),
    down: phrase('Üretim ve limanlar zayıfladı: {n}', 'Production and ports weaker: {n}') }),
  link({ id: 'B29', terms: [A('relations', 1)], to: ['econ.exports'], k: 0.03, mul: [0.7, 1.3], when: 'A',
    up: phrase('Dış ilişkiler ortalama {d} puan iyileşti', 'Foreign relations better by {d} points on average'),
    down: phrase('Dış ilişkiler ortalama {d} puan kötüleşti', 'Foreign relations worse by {d} points on average') }),
  // saglik ve nufus
  link({ id: 'B30', terms: [R('health.doctors', 0.04, 3), R('health.hospitals', 0.04, 3), L('health.epidemicRisk', -1)], to: ['health.infantMortality'],
    k: -0.1, cap: 1, when: 'A',
    up: phrase('Sağlık hizmeti güçlendi: {n}', 'Health care stronger: {n}'), down: phrase('Sağlık hizmeti zayıfladı: {n}', 'Health care weaker: {n}') }),
  link({ id: 'B31', terms: [L('health.malnutrition', -1), L('health.cleanWater', 1), L('health.epidemicRisk', -1), L('welfare.socialServices', 1),
    R('health.doctors', 0.04, 3), R('health.hospitals', 0.04, 3)], to: ['health.lifeYears'], k: 0.3, cap: 5, when: 'A',
    up: phrase('Yaşam koşulları iyileşti: {n}', 'Living conditions better: {n}'), down: phrase('Yaşam koşulları kötüleşti: {n}', 'Living conditions worse: {n}') }),
  link({ id: 'B32', terms: [L('welfare.stability', 2), A('regions', 2), L('welfare.corruption', -1), L('welfare.forcedLabour', -1), L('welfare.drugTrafficking', -1),
    L('welfare.humanTrafficking', -1), P('econ.tariff', -0.1)], to: ['econ.foreignOwnership'], k: 1, cap: 15, when: 'A',
    up: phrase('Yatırımcı güveni arttı: {n}', 'Investor confidence up: {n}'), down: phrase('Yatırımcı güveni azaldı: {n}', 'Investor confidence down: {n}') }),
  link({ id: 'B33', terms: [P('health.lifeYears', 0.03), P('health.infantMortality', -0.05), L('health.famineRisk', -0.1), L('welfare.stability', 0.1)],
    to: ['econ.popGrowth'], k: 1, cap: 1.5, when: 'A',
    up: phrase('Yaşam ve güvenlik iyileşti: {n}', 'Life and safety better: {n}'), down: phrase('Yaşam ve güvenlik kötüleşti: {n}', 'Life and safety worse: {n}') }),
  link({ id: 'B34', from: ['people.age15to64'], to: ['econ.laborForce', 'econ.employed', 'econ.unemployed', 'econ.subsistence'], mul: [0.5, 1.5], when: 'A',
    up: phrase('Çalışma çağındaki nüfus payı {d} puan arttı', 'Working-age share up {d} points'),
    down: phrase('Çalışma çağındaki nüfus payı {d} puan azaldı', 'Working-age share down {d} points') }),
  link({ id: 'B35', from: ['people.age0to14', 'people.age65plus'], to: ['econ.dependents'], mul: [0.5, 2], when: 'A',
    up: phrase('Çocuk ve yaşlı payı {d} puan arttı', 'Share of children and elderly up {d} points'),
    down: phrase('Çocuk ve yaşlı payı {d} puan azaldı', 'Share of children and elderly down {d} points') }),
  // para akisi
  // k: yukumlu payi; lag: ani nufus degisiminin gidere yansiyan orani (SPEC-v40 E-02: gider gelirden yavas izler)
  link({ id: 'B36', from: ['econ.population', 'econ.popGrowth', 'econ.dependents'], to: ['money.exp'], k: 0.3, lag: 0.5, mul: [0.25, 4], when: 'AT',
    up: phrase('Nüfus ve bakmakla yükümlü olunanlar x{d}', 'Population and dependents x{d}') }),
  link({ id: 'B37', terms: [L('welfare.governmentControl', 2), L('welfare.corruption', -1), P('x.formal', 0.5), P('x.imports', 0.1)],
    from: ['welfare.governmentControl', 'welfare.corruption', 'econ.employed', 'econ.employmentRate', 'econ.imports'], to: ['money.inc'], k: 0.01, mul: [0.7, 1.3], when: 'A',
    up: phrase('Vergi toplama güçlendi: {n}', 'Tax collection stronger: {n}'), down: phrase('Vergi toplama zayıfladı: {n}', 'Tax collection weaker: {n}') }),
  link({ id: 'B38', terms: [L('health.fireRisk', 1), L('health.epidemicRisk', 1)], to: ['money.exp'], k: 0.01, mul: [0.9, 1.1], when: 'A',
    up: phrase('Yangın ve salgın gideri arttı: {n}', 'Fire and epidemic costs up: {n}'),
    down: phrase('Yangın ve salgın gideri azaldı: {n}', 'Fire and epidemic costs down: {n}') }),
  // yavas: hedefe ay basinda en cok SLOW_STEP puan yaklasir (model.slow)
  link({ id: 'B39', terms: [L('welfare.education', 3), L('health.childLabour', -1.5)], to: ['welfare.literacy'], k: 1, cap: 10, when: 'T',
    up: phrase('Eğitim ve çocuk işçiliğindeki iyileşme, zamanla', 'Better education and less child labour, over time'),
    down: phrase('Eğitim ve çocuk işçiliğindeki kötüleşme, zamanla', 'Weaker education or more child labour, over time') }),
  // SPEC-v40 E-01: ihracat ve ithalat iki ayri pay (tradeGap: capaya gore fark, GSYIH'nin yuzdesi). Kur soku (B4, B5), gumrugun ithalat
  // payi (B6) ve olcek (B14) haric; gumrugun ihracat payi (B47) dahil.
  link({ id: 'B40', from: ['econ.exports'], to: ['econ.gdpGrowth'], k: 0.1, cap: 4, when: 'A',
    up: phrase('İhracat arttı (GSYİH payı olarak {d} puan)', 'Exports up ({d} points of GDP)'),
    down: phrase('İhracat azaldı (GSYİH payı olarak {d} puan)', 'Exports down ({d} points of GDP)') }),
  link({ id: 'B41', from: ['econ.imports'], to: ['econ.gdpGrowth'], k: 0.1, cap: 4, loss: true, when: 'A', // yalniz kayip
    up: phrase('İthalat arttı (GSYİH payı olarak {d} puan)', 'Imports up ({d} points of GDP)'),
    down: phrase('İthalat azaldı, üretim girdisiz kaldı (GSYİH payı olarak {d} puan)', 'Imports down, industry short of inputs ({d} points of GDP)') }),
  link({ id: 'B42', from: ['econ.imports'], to: ['econ.inflation'], k: -0.25, cap: 15, when: 'A',
    up: phrase('İthalat arttı: mal bollaştı (GSYİH payı olarak {d} puan)', 'Imports up: more goods to buy ({d} points of GDP)'),
    down: phrase('İthalat azaldı: mal kıtlaştı (GSYİH payı olarak {d} puan)', 'Imports down: goods are scarce ({d} points of GDP)') }),
  // SPEC-v40 E-02: ani nufus degisimi (nufus endeksinin disinda kalan oran)
  link({ id: 'B43', from: ['econ.population'], to: ['econ.laborForce', 'econ.employed', 'econ.unemployed', 'econ.subsistence'], k: 0.01, mul: [0.05, 5], when: 'A',
    up: phrase('Nüfus birden %{d} arttı', 'Population suddenly up {d}%'), down: phrase('Nüfus birden %{d} azaldı', 'Population suddenly down {d}%') }),
  link({ id: 'B44', from: ['econ.population'], to: ['econ.gdp'], k: 0.008, mul: [0.2, 4], when: 'A',
    up: phrase('Nüfus birden %{d} arttı: üretim genişledi', 'Population suddenly up {d}%: output grew'),
    down: phrase('Nüfus birden %{d} azaldı: üretim küçüldü', 'Population suddenly down {d}%: output shrank') }),
  // SPEC-v40 E-05: eksi kasa borctur. Yillik faizi: politika faizi; borcunu odeyemeyen ulkede (cannotPay) enflasyonun
  // altinda kalmadan arti k puan
  link({ id: 'B45', from: ['econ.budget', 'econ.interestRate'], to: ['calc.totalDebt', 'money.int'], k: 5, when: 'AT',
    up: phrase('Eksi kasa borç sayılır ve faiz işletir', 'A negative treasury counts as debt and costs interest') }),
  // SPEC-v40 E-06: kaldiraclarin bedeli
  link({ id: 'B46', from: ['econ.tariff'], to: ['econ.inflation'], k: 0.1, cap: 15, when: 'A', up: TAR_UP, down: TAR_DOWN }),
  link({ id: 'B47', from: ['econ.tariff'], to: ['econ.exports'], k: -0.003, mul: [0.6, 1.2], when: 'A',
    up: phrase('Gümrük {d} puan arttı: karşı taraflar da kapandı', 'Tariff up {d} points: partners closed their doors too'),
    down: phrase('Gümrük {d} puan azaldı: kapılar açıldı', 'Tariff down {d} points: doors opened') }),
  link({ id: 'B48', from: ['econ.interestRate'], to: ['econ.inflation'], k: -0.5, cap: 15, loss: true, when: 'A', // yalniz capanin altinda
    up: RATE_UP, down: phrase('Reel faiz {d} puan geriledi: para ucuzladı', 'Real interest rate {d} points lower: money is cheap') }),
  link({ id: 'B49', from: ['baseExpense'], to: ['econ.gdpGrowth'], k: 0.04, cap: 3, loss: true, when: 'A', // yalniz kesinti
    up: phrase('Taban gider %{d} arttı', 'Base spending up {d}%'), down: phrase('Taban gider %{d} kesildi', 'Base spending cut by {d}%') }),
  // SPEC-v40 E-08: yalniz tarih ilerleyince, ay baslarinda (shared/fx.js driftRates)
  // SPEC-v46 O12: reel faiz farki, istikrar dususu ve odeyememe de (slipOf)
  link({ id: 'B50', from: ['econ.inflation', 'econ.interestRate', 'welfare.stability', 'econ.budget'], to: ['fx'], when: 'T',
    up: phrase('Kur, dolara göre enflasyon farkı kadar kayar', 'The exchange rate moves with the inflation gap to the dollar') }),
  // SPEC-v41 2: savas yorgunlugu (0-100 puan, shared/shocks.js) ve siyasi sarsinti. Gecicidir: 180 gunde yariya iner, tabana yazilmaz
  link({ id: 'B51', from: ['shocks.war'], to: ['econ.gdpGrowth'], k: -0.032, cap: 4, when: 'A', temporary: true, up: WAR_UP, note: WAR_NOTE }),
  link({ id: 'B52', from: ['shocks.war'], to: ['econ.foreignOwnership'], k: -0.1, cap: 10, when: 'A', temporary: true, up: WAR_UP, note: WAR_NOTE }),
  link({ id: 'B53', from: ['shocks.war'], to: ['econ.inflation'], k: 0.03, cap: 3, when: 'A', temporary: true, up: WAR_UP, note: WAR_NOTE }),
  link({ id: 'B54', from: ['shocks.crisis'], to: ['econ.gdpGrowth'], k: -0.015, cap: 1.5, when: 'A', temporary: true, up: CRISIS_UP, note: FX_NOTE }),
  link({ id: 'B55', from: ['shocks.crisis'], to: ['econ.foreignOwnership'], k: -0.08, cap: 8, when: 'A', temporary: true, up: CRISIS_UP, note: FX_NOTE }),
  // Ordunun gideri: yeni kurallarla (anc.up) haritadaki birliklerin toplami (shared/upkeep-cost.js, SPEC-v46 1; siniri UP_ARMY). k ve range yalniz kapisi
  // acilmamis eski kartta (SPEC-v41 3: capadan fark; asker esdegeri basina kisi basi GSYIH'nin kati). Is gucunden cekilen pay: acilistaki is gucunun yuzdesi (yalniz artis)
  link({ id: 'B56', from: ['army', 'econ.gdp', 'econ.population'], to: ['money.army'], k: 2.5, range: [-0.05, 0.25], when: 'AT',
    up: phrase('Haritadaki birliklerin aylık gideri', 'Monthly cost of the units on the map'),
    down: phrase('Haritadaki birliklerin aylık gideri azaldı', 'The units on the map cost less each month') }),
  link({ id: 'B57', from: ['army'], to: ['econ.laborForce', 'econ.employed', 'econ.unemployed', 'econ.subsistence'], k: -0.01, mul: [0.7, 1], when: 'A',
    up: phrase('Askere alınanlar iş gücünden çekildi (%{d})', 'Recruits left the labour force ({d}%)') }),
  link({ id: 'B58', from: ['army'], to: ['econ.gdpGrowth'], k: -0.15, cap: 3, when: 'A',
    up: phrase('İş gücünün %{d} kadarı askere alındı', '{d}% of the labour force is under arms') }),
  // SPEC-v41 4.5: ithalat da ihracat gibi limana bagli
  link({ id: 'B59', terms: [G('welfare.portAccess', 1)], to: ['econ.imports'], k: 0.06, mul: [0.5, 1.5], when: 'A',
    up: phrase('Liman erişimi {d} basamak arttı', 'Port access up {d} steps'), down: phrase('Liman erişimi {d} basamak düştü', 'Port access down {d} steps') }),
  // SPEC-v41 5.1: vergi ve kamu harcamasi (basamak, capaya gore). Her yonun kazanci ve bedeli var
  link({ id: 'B60', terms: [P('x.tax', 1)], to: ['money.inc'], k: 0.1, mul: [0.6, 1.4], when: 'A', up: TAX_UP, down: TAX_DOWN }),
  link({ id: 'B61', terms: [P('x.tax', 1)], to: ['econ.gdpGrowth'], k: -0.45, cap: 1.8, when: 'A', up: TAX_UP, down: TAX_DOWN }),
  link({ id: 'B62', terms: [P('x.tax', 1)], to: ['econ.foreignOwnership'], k: -2, cap: 8, when: 'A', up: TAX_UP, down: TAX_DOWN }),
  link({ id: 'B63', terms: [P('x.spend', 1)], to: ['money.exp'], k: 0.1, mul: [0.6, 1.4], when: 'A', up: SPEND_UP, down: SPEND_DOWN }),
  link({ id: 'B64', terms: [P('x.spend', 1)], to: ['econ.gdpGrowth'], k: 0.25, cap: 1, when: 'A', up: SPEND_UP, down: SPEND_DOWN }),
  link({ id: 'B65', terms: [P('x.spend', 1)], to: ['econ.inflation'], k: 0.75, cap: 3, when: 'A', up: SPEND_UP, down: SPEND_DOWN }),
  // SPEC-v41 5.2: salgin uretimi durdurur (yalniz kotulesme)
  link({ id: 'B66', terms: [G('health.epidemicRisk', -1)], to: ['econ.gdpGrowth'], k: 0.35, cap: 1.75, loss: true, when: 'A',
    up: phrase('Salgın riski {d} basamak azaldı', 'Epidemic risk down {d} steps'), down: phrase('Salgın riski {d} basamak arttı', 'Epidemic risk up {d} steps') }),
  // SPEC-v41 5.4: ulkeler arasi baglar (shared/ties.js tradeShift). Ulke adi yazilmaz: izleyici goremedigi ulkeyi buradan okumasin
  link({ id: 'B67', from: ['ties.sanction'], to: ['econ.exports', 'econ.imports'], mul: [0.4, 2.5], when: 'A',
    up: phrase('Yaptırımlar ticareti %{d} azalttı', 'Sanctions cut trade by {d}%'), down: phrase('Yaptırımlar gevşedi: ticaret %{d} arttı', 'Sanctions eased: trade up {d}%') }),
  link({ id: 'B68', from: ['ties.trade'], to: ['econ.exports', 'econ.imports'], mul: [0.8, 1.15], when: 'A',
    up: phrase('Ticaret anlaşmaları ticareti %{d} artırdı', 'Trade agreements raised trade by {d}%'),
    down: phrase('Ticaret anlaşması bitti: ticaret %{d} azaldı', 'A trade agreement ended: trade down {d}%') }),
  link({ id: 'B69', terms: [P('x.guests', 1)], to: ['money.exp'], k: 0.015, mul: [1, 1.3], when: 'AT',
    up: phrase('Barınan mülteciler nüfusun %{d} kadarı', 'Refugees hosted are {d}% of the population') }),
  link({ id: 'B70', from: ['fx', 'loans'], to: ['money.lend'], when: 'AT', always: true,
    up: phrase('Öteki ülkelere verilen borcun faizi', 'Interest on money lent to other countries') }),
  // yalniz tarih ilerleyince, ay baslarinda (shared/econ-time.js settleTogether)
  link({ id: 'B71', from: ['welfare.stability', 'shocks.war'], to: ['model.guests'], when: 'T',
    up: phrase('İstikrarı kalmayan ya da savaştan yorulan ülkeden komşulara göç', 'People leave a collapsed or war-weary country for its neighbours') }),
  // SPEC-v42 1: hazir olaylar. Paylar shared/crises.js EFFECTS tablosundan, olayin o gunku siddetiyle; levels: gecici derece basamaklari
  ...Object.entries(EVENTS).map(([k, [id, to, levels = []]]) => link({ id, from: ['crises'], to, levels: Object.freeze(levels), when: 'A', temporary: true,
    up: phrase(crisisKind(k).label, crisisKind(k).labelEn), note: EVENT_NOTE })),
  // darbe girisimi sarsintinin (B54, B55) ustune devlet denetimini dusurur
  link({ id: 'B80', from: ['shocks.crisis'], to: [], levels: Object.freeze(['welfare.governmentControl']), when: 'A', temporary: true,
    up: phrase(crisisKind('coup').label, crisisKind('coup').labelEn), note: FX_NOTE }),
  // SPEC-v43 3: gercek veriyle kurulan ulkenin acilistaki acigi (anc.fin, GSYIH payi) her ay yeni ic borcla kapanir
  link({ id: 'B81', from: ['model.fin'], to: ['money.fin'], when: 'AT',
    up: phrase('Başlangıçtaki bütçe açığı her ay yeni borçla kapanır', 'The opening budget deficit is covered by new debt every month') }),
  // SPEC-v46: yalniz acilis tabanlari yazilmis kartta (S.ripe)
  // Y8: altyapi ve uretim derecelerinin toplam kaybi uretimi o gun kucultur (k: basamak basina GSYIH %'si), derece donunce geri gelir
  link({ id: 'B82', terms: WORKS.map((k) => L(k, 1)), to: ['econ.gdp', ...JOBS], k: 1.5, cap: 40, loss: true, when: 'A',
    up: phrase('Altyapı ve üretim güçlendi: {n}', 'Infrastructure and production stronger: {n}'),
    down: phrase('Yıkım üretimi düşürdü: {n}', 'Destruction cut output: {n}') }),
  // Y9: borcunu odeyemeyen ulke (model.unpaid, ay basinda belirlenir). Taban sayilmaz (calmCard)
  link({ id: 'B83', from: ['econ.budget'], to: ['econ.inflation', 'econ.foreignOwnership', 'econ.gdpGrowth'], when: 'AT',
    up: phrase('Ülke borcunu ödeyemiyor', 'The country cannot pay its debt') }),
  // O12: ic borc ve dis kalemlerin GSYIH'ye orani acilistakini DEBT_CALM puandan cok asinca; borc tavani da asildiysa iki kati
  link({ id: 'B84', from: ['econ.debt', 'loans', 'econ.debtLimit'], to: ['econ.foreignOwnership', 'money.int'], k: -0.08, cap: 12, when: 'AT',
    up: phrase('Borç oranı açılışa göre {d} puan arttı', 'Debt ratio up {d} points since the start') }),
  link({ id: 'B85', terms: [P('x.sup', 1)], to: ['econ.foreignOwnership'], k: 0.05, cap: 3, when: 'A',
    up: phrase('Hükümet desteği {d} puan arttı', 'Support for the government up {d} points'), down: phrase('Hükümet desteği {d} puan düştü', 'Support for the government down {d} points') }),
  // O15: model.demand, ay basinda (shared/econ-time.js): oteki ulkelerin cokusu ve yaptirima alisma
  link({ id: 'B86', from: ['world'], to: ['econ.exports'], k: 0.01, mul: [0.5, 2], when: 'AT',
    up: phrase('Dünya talebi ve yeni pazarlar ihracatı %{d} artırdı', 'World demand and new markets raised exports by {d}%'),
    down: phrase('Dünya talebi düştü: ihracat %{d} azaldı', 'World demand fell: exports down {d}%') }),
  // O16: enerji sanayiye, imalat buyumeye, barinan multeci issizlige, tesis uretime ulasir
  link({ id: 'B87', terms: [L('welfare.energyProduction', 0.5), L('welfare.energyDistribution', 0.5)], to: ['econ.exports'], k: 0.04, mul: [0.5, 1], loss: true, when: 'A',
    up: phrase('Enerji arzı güçlendi: {n}', 'Energy supply stronger: {n}'), down: phrase('Enerji kesintisi sanayiyi yavaşlattı: {n}', 'Energy shortages slowed industry: {n}') }),
  link({ id: 'B88', terms: [L('welfare.manufacturing', 1)], to: ['econ.gdpGrowth'], k: 0.15, cap: 0.75, when: 'A',
    up: phrase('İmalat {d} basamak güçlendi', 'Manufacturing up {d} steps'), down: phrase('İmalat {d} basamak zayıfladı', 'Manufacturing down {d} steps') }),
  link({ id: 'B89', from: ['model.guests'], to: ['econ.gdp', ...JOBS], k: 0.6, cap: 10, when: 'AT',
    up: phrase('Barınan mülteciler (nüfusun %{d} kadarı) henüz iş bulamadı', 'Refugees hosted ({d}% of the population) have not found work yet') }),
  link({ id: 'B90', from: ['facilities'], to: ['econ.gdp', ...JOBS, 'money.fac'], k: 0.25, cap: 5, when: 'A',
    up: phrase('Yeni tesislerin üretimi: GSYİH payı %{d}', 'Output of new facilities: {d}% of GDP'), down: phrase('Kaybedilen tesislerin üretimi: GSYİH payı %{d}', 'Output of lost facilities: {d}% of GDP') }),
  // EK-26: deflasyon da enflasyonun %10 ustu kismi gibi buyumeyi dusurur
  link({ id: 'B91', from: ['econ.inflation'], to: ['econ.gdpGrowth'], k: -0.05, cap: 3, when: 'A',
    up: phrase('Fiyatlar düşüyor (deflasyon {d} puan arttı): harcamalar ertelendi', 'Prices are falling (deflation up {d} points): spending is put off'),
    down: phrase('Deflasyon {d} puan azaldı', 'Deflation down {d} points') }),
  // SPEC-v49: GSYIH'si girilmemis ulkede dis ticaretin olcegi (B14'un karsiligi): fiyatlar ve ulkenin buyumesi
  link({ id: 'B92', from: ['model.price'], to: ['econ.exports', 'econ.imports'], when: 'AT',
    up: phrase('Fiyatlar ve büyüme x{d} (GSYİH girilmedi)', 'Prices and growth x{d} (GDP not entered)') }),
]);
export const LINK_BY_ID = Object.freeze(Object.fromEntries(LINKS.map((l) => [l.id, l])));
const B = LINK_BY_ID;
// Hesap sirasi (4.1): ucret ve nufus yapisi -> ticaret -> enflasyon -> yatirim -> buyume -> istihdam -> saglik -> para akisi.
// Dongusuz: sonraki bag oncekinin surucusunu yazmaz (test).
export const LINK_ORDER = Object.freeze(['B1', 'B2', 'B39', 'B18', 'B19', 'B34', 'B35', 'B43', 'B57', 'B44', 'B89', 'B82', 'B90', 'B14', 'B92', 'B4', 'B28', 'B29', 'B47', 'B5', 'B6', 'B59', 'B67', 'B68', 'B86', 'B87',
  'B80', 'B72', 'B73', 'B74', 'B75', 'B76', 'B77', 'B78', 'B79', 'B3', 'B8', 'B48', 'B20', 'B21', 'B42', 'B46', 'B53', 'B65', 'B83', 'B32', 'B52', 'B55', 'B62', 'B84', 'B85', 'B9', 'B10', 'B91', 'B11', 'B12', 'B22', 'B88', 'B23', 'B24', 'B25', 'B26', 'B40', 'B41', 'B49',
  'B51', 'B54', 'B58', 'B61', 'B64', 'B66', 'B13', 'B27', 'B17', 'B30', 'B31', 'B33', 'B7', 'B37', 'B60', 'B36', 'B38', 'B63', 'B69', 'B15', 'B16', 'B45', 'B56', 'B70', 'B81', 'B50', 'B71']);
// Hedef basina toplam tavan (puan): enflasyon +-40, buyume +-8 (issizlik orani +-10: JOBS_CAP)
export const TARGET_CAPS = Object.freeze({ 'econ.inflation': 40, 'econ.gdpGrowth': 8 });
const JOBS_CAP = 10;
const JOBS_CAP46 = 20; // yikim, multeci ve tesis payiyla birlikte (SPEC-v46)
export const SLOW_STEP = 0.1; // okuryazarlik ay basinda en cok bu kadar puan oynar
const SLOW_STEP46 = 0.3; // SPEC-v46 EK-25: egitimin sonucu komite suresinde gorunsun
export const RATE_PASS = 1 - 0.75 ** (1 / 12); // ic borcun ortalama faizi her ay basinda politika faizine bu oranda yaklasir (yilda dortte bir)
export const DEFAULT_MONTHS = 6; // eksi kasa bu kadar aylik geliri asinca ulke borcunu odeyemiyor sayilir
// SPEC-v46 Y9 (puan): buyume, para basmanin enflasyonu (ve esigi asan her ay icin ek), yatirimci guveni. slip: para
// basildikca paranin aylik ek kaybi en cok (%): eksi kasanin o ay buyudugu her aylik gelir icin slipBy (sinira dayaninca durur). exit: eksi kasa
// bu kadar aylik gelirin altina inince ulke yeniden oder; floor: eksi kasa bundan buyumez, gider odenmez kalir; cut: esik bu kadar ay asilinca kamu
// harcamasi 3 ayda bir basamak, en cok iki basamak iner
export const DEFAULT = Object.freeze({ g: -1.5, pi: 4, piMonth: 0.25, piMax: 8, fo: -5, slip: 3, slipBy: 2, exit: 4, floor: 24, cut: 12 });
export const RATE_FADE = 0.14; // SPEC-v46 O13: ekonomi dusuk faize her ay bu oranda alisir (15 ayda buyume payinin onda biri kalir)
export const AID_OVER = 0.1; // acilistaki acigin yillik GSYIH'nin bu payini asan kismi dis destektir (savastaki ulke): kasaya girer, borca yazilmaz (EK-05)
export const DEBT_CALM = 25; // borc orani acilistakinin bu kadar ustune cikana dek kimse tedirgin olmaz (acilistaki acigin kendiliginden biriken borcu)
// SPEC-v47 B2: bosalan kasanin acigi ic borca yazilir; istikrari kasanin bosalmasi degil borcun agirlasmasi indirir. steps: borcun GSYIH'ye orani acilistakini bu
// kadar puan asinca birer basamak (kasa bandinin yerine; faiz / gelir bandi ayrica sayilir). shut: bu kadar asinca ya da faiz gelirin yarisini gecince
// kimse borc vermez, acik kasadan eksilir ve odeyememeye gider (Y9); open: oran buraya inince yeniden borc bulunur. ease: yapilandirilan ulkenin yuku en cok buradan baslar
export const LOAD = Object.freeze({ steps: Object.freeze([15, 40]), shut: 60, open: 50, ease: 40 });
const POLICY_GAIN = 1.5; // dusuk faiz, dusuk vergi ve harcamanin buyumeye birlikte katkisi en cok (puan)
const TARIFF_HIGH = 40; // bunun ustundeki gumruk ithalati iki kat kisar
const FAC_SHARE = 15; // tesis neti GSYIH'nin bu yuzdesini (ya da acilistaki payini) asinca ustu yarim sayilir
export const WAGE_CATCHUP = 1 / 12; // ucret endeksi her ay basinda fiyatlarla arasindaki farkin 1/12'sini kapatir
// Bag payi alan ve "Sabitle" denebilen alanlar (model.pin)
export const PINNABLE = Object.freeze(['econ.inflation', 'econ.gdp', 'econ.exports', 'econ.imports', 'econ.gdpGrowth', 'econ.unemployed', 'econ.employed',
  'econ.employmentRate', 'health.infantMortality', 'econ.minWage', 'econ.avgWage', 'econ.foreignOwnership', 'econ.popGrowth', 'econ.laborForce',
  'econ.subsistence', 'econ.dependents', 'welfare.literacy', 'health.lifeYears']);
export const PIN_MAX = 20;
// Hicbir bagda yer almayan alanlar ve gerekcesi (bekci testi: liste disinda oksuz alan olamaz)
export const UNLINKED = Object.freeze({
  'econ.ownership': phrase('eski metin alanı; sayısı yabancı sahiplik payı', 'old text field; its number is the foreign ownership share'),
  'welfare.workday': phrase('eski metin alanı; sayısı günlük çalışma saati', 'old text field; its number is working hours per day'),
  'welfare.ruralUrban': phrase('eski metin alanı; sayısı kentsel nüfus payı', 'old text field; its number is the urban population share'),
  'health.lifeExpectancy': phrase('eski metin alanı; sayısı ortalama ömür (yıl)', 'old text field; its number is life expectancy in years'),
});
// Etki tablosunda olmayan toplamsal hedeflerin araligi
const RANGES = Object.freeze({ 'econ.foreignOwnership': [0, 100], 'econ.popGrowth': [-10, 10], 'health.lifeYears': [20, 100] });
const LO = new Float64Array(NN).fill(-Infinity);
const HI = new Float64Array(NN).fill(Infinity);
for (const [k, i] of NI) {
  const f = EFFECT_FIELDS.get(k);
  const r = f ? [f.min, f.max] : RANGES[k];
  if (r) { LO[i] = r[0]; HI[i] = r[1]; }
}

// ---------------------------------------------------------------- bantlar ve derece kurallari (4.4)

// Bant numarasi (buyuk kotu). Sinirlar dahil ("<= 10" bant 0).
export const BANDS = Object.freeze({
  inf: Object.freeze([10, 25, 60, 150]),
  un: Object.freeze([7, 15, 25]),
  wage: Object.freeze([0.9, 0.75, 0.6]), // alim gucu: buyuk iyi
  debt: Object.freeze([10, 25, 50]),
  // SPEC-v41: capasiz bantlar (0 sakin). Savas yorgunlugu ve siyasi sarsinti, puan
  war: Object.freeze([20, 45, 70, 88]),
  crisis: Object.freeze([15, 30, 45, 62]),
  unrest: Object.freeze([15, 30, 45, 62]), // SPEC-v42: suren olaylar (grev, gida krizi)
  cut: Object.freeze([30]), // SPEC-v46 O15: yaptirimlarin goturdugu ticaret, %
});
// Derece kurallarinin neden adlari: bes bant ve dogrudan suruculer
export const BAND_NAMES = Object.freeze({
  ...DRIVER_NAMES,
  inf: phrase('enflasyon bandı', 'inflation band'),
  un: phrase('işsizlik bandı', 'unemployment band'),
  cash: phrase('kasa ve borç yükü', 'treasury and debt burden'),
  wage: phrase('alım gücü bandı', 'purchasing power band'),
  debt: phrase('faiz yükü bandı', 'interest burden band'),
  war: phrase('savaş yorgunluğu', 'war fatigue'),
  crisis: phrase('siyasi sarsıntı', 'political turmoil'),
  unrest: phrase('süren olaylar', 'ongoing events'),
  cut: phrase('yaptırımların ticaret kaybı', 'trade lost to sanctions'),
});
const upBand = (x, lims) => { let b = 0; while (b < lims.length && x > lims[b]) b++; return b; };
const downBand = (x, lims) => { let b = 0; while (b < lims.length && x < lims[b]) b++; return b; };
// kasa: net >= 0 ya da kasa >= 12 aylik acik -> 0; 3-12 ay -> 1; < 3 ay -> 2. Kasa eksiyse: net >= 0 (kapaniyor) 1, degilse 2; eksi
// kasa DEFAULT_MONTHS aylik geliri asarsa 3 (borcunu odeyemiyor, SPEC-v40 E-05)
export const cannotPay = (budget, income) => num(budget) !== null && budget < 0 && typeof income === 'number' && -budget > DEFAULT_MONTHS * Math.max(0, income);
export function cashBand(budget, monthly, income = null) {
  if (num(budget) === null || num(monthly) === null) return null;
  if (cannotPay(budget, income)) return 3;
  if (budget < 0) return monthly >= 0 ? 1 : 2;
  if (monthly >= 0) return 0;
  const months = budget / -monthly;
  return months >= 12 ? 0 : months >= 3 ? 1 : 2;
}
// SPEC-v46 (kol C sinamasi): bosalan kasa ucurum olmasin. calm: acilistaki kasa bandi (calmCash). Aylik gelirin SMALL_GAP'i kadar acik denk butce, SMALL_DEBT
// aylik gelirden kucuk eksi kasa bos kasa sayilir: yoksa yuksek enflasyonun erittigi kasada yillar once sonmus kucuk bir olay istikrari iki basamak dusururdu
const SMALL_GAP = 0.02;
const SMALL_DEBT = 0.5;
function calmBand(budget, monthly, income, calm) {
  const hard = cashBand(budget, monthly, income);
  if (calm === null || hard === null || hard <= calm || !(income > 0)) return hard;
  return Math.max(calm, cashBand(budget < 0 && budget > -SMALL_DEBT * income ? 0 : budget, monthly >= -SMALL_GAP * income ? 0 : monthly, income));
}
// Kasasi hic girilmemis (acilista bos) ulkenin kasasi yardim, borc ya da defter satiriyla acildiysa: acilis bandi yoktur. O kasa eksiye dusmez, ustu bos kasadaki
// gibi borca girer: yardim alan ulke almayandan kotu duruma dusmesin (EK-01, CU-03). Masa kasayi girince ya da "Yeni denge" deyince biter
export const looseCash = (card) => upOpen(modelOf(card)) && isObj(card.real) && num(get(card, 'econ', 'budget')) !== null && (!isObj(card.model.anc.b) || num(card.model.anc.b.cash) === null);
// Acigini borcla tasiyan ulke: alisilmis borcu (model.debtRef) belli olan. Yeni kart onunla dogar, oyundaki v46 kartinda ilk ay basinda o gunku borctan yazilir: hicbir
// sayi sicramaz. GSYIH'si bilinmeyen ulkede yuk gelire gore olculur (SPEC-v48, sizeOf); geliri de gideri de bilinmiyorsa olculemez (S.dref null), eski kural kalir
export const carries = (S) => S.ripe && S.dref !== null;
// SPEC-v48: GSYIH'si girilmemis ulkede borc yukunun paydasi. Gelir (o da yoksa gider) yillik tutari, gelirin GSYIH'deki payina (anc.inc) bolunur: esikler GSYIH'li ulkeyle ayni
// kalir. Pay, GSYIH'si silinen ulkede kendi payidir; hic bilinmiyorsa INC_SHARE (resmi verisi olan 215 ulkenin ortancasi). Bu tutar hicbir ekranda GSYIH diye gosterilmez
export const INC_SHARE = 0.25;
export const RISE = Object.freeze([0.25, 4]); // gelirin gercek buyumesinin siniri (scaleOf ile ayni)
const INC_RANGE = Object.freeze([0.03, 1.5]); // disindaki pay yanlis yazilmis bir GSYIH'dendir, sayilmaz
export const baseOf = (card) => pos(card.baseIncome) || pos(card.baseExpense);
export function shareOf(base, gdp) {
  const x = gdp > 0 ? Number(((12 * base) / gdp).toPrecision(9)) : 0;
  return x >= INC_RANGE[0] && x <= INC_RANGE[1] ? x : INC_SHARE;
}
export const sizeOf = (flow, price) => flow.bulk * price * flow.rise;
// Ulkenin o gunku buyuklugu: GSYIH (kendi tesislerinin katkisi haric), girilmemisse gelirden olculen; ikisi de yoksa 0. Yalniz oran ve agirlik icindir
export const sizeIn = (v) => (v.flow && v.flow.bulk ? sizeOf(v.flow, priceOf(v.card.model)) : landGdp(v) || 0);
// Kendi payi bilinen ulkede gelir elle, "Yeni denge"yle ya da toprakla degisince ulkenin buyuklugu o kadar degismis sayilmaz: pay kayar (GSYIH'li ulkede de GSYIH
// yerinde kalir). Yoksa geliri iki kati yazilan ulkenin ordusu ve dis destegi de iki katina cikardi. size: fiyat ve buyume haric buyukluk. Capanin sinirini asan pay
// yanlis yazilmis bir gelirdendir (or. 1): INC_SHARE'e donulur, dogrusu yazilinca olcu bozuk kalmaz
export function shareFor(base, size, inc) {
  if (!(base > 0 && size > 0)) return inc;
  const x = Number(((12 * base) / size).toPrecision(9));
  return x >= MODEL_V48_ANCHORS.inc[0] && x <= MODEL_V48_ANCHORS.inc[1] ? x : INC_SHARE;
}
// SPEC-v49: GSYIH'si girilmemis ulkenin ordusunu fiyatlayan kisi basi tutar ("oyun hesabi"): gelirden olculen buyukluk / nufus; onlardan biri yoksa ama kasasi ya da
// geliri biliniyorsa kuru bilinmeyen para icin de kullanilan tutar (HEAD_UNKNOWN). Doner: { hd: endeksler 1 iken kartin parasiyla, usd: dolarla (kur yoksa null) } ya da null:
// hicbir para verisi yok, gider uydurulmaz
export function armyHead(card, fx) {
  const model = modelOf(card);
  if (!upOpen(model) || num(get(card, 'econ', 'gdp')) !== null) return null;
  const { anc } = model;
  const index = (priceOf(model) * riseOf(model)) / popOf(model);
  const code = cardCurrencyCode(card, fx);
  const rate = (code && perUsd(fx, code)) || 0;
  const pull = shockPull(card, fx);
  const base = baseOf(card);
  const people = pos(isObj(anc.n) ? anc.n['econ.population'] : 0) || pos(get(card, 'econ', 'population')) / popOf(model);
  if (!base && num(get(card, 'econ', 'budget')) === null) return null;
  if (pos(anc.usd) && rate) return { hd: tidy((anc.usd * rate * pull) / index), usd: anc.usd }; // GSYIH'si silinmis ulke: birligin ucreti yerinde
  if (base && people) {
    const hd = tidy((12 * base) / (num(anc.inc) ?? INC_SHARE) / people);
    return { hd, usd: rate ? Number(((hd * index) / rate / pull).toPrecision(12)) : null };
  }
  return rate ? { hd: tidy((HEAD_UNKNOWN * rate * pull) / index), usd: HEAD_UNKNOWN } : null;
}
// GSYIH'si girilmemis ulkede birligin giderinin bugunku kisi basi tutari (kartin parasiyla) ya da 0: yazilmiyor. v: econView
export function headNow(card, v) {
  const model = modelOf(card);
  const anc = model && isObj(model.anc) ? model.anc : {};
  if (!upOpen(model) || num(get(card, 'econ', 'gdp')) !== null) return 0;
  if (num(anc.hd) !== null) return (anc.hd * priceOf(model) * riseOf(model)) / popOf(model);
  const people = pos(isObj(anc.n) ? anc.n['econ.population'] : 0) * popOf(model);
  return pos(anc.usd) && people ? sizeIn(v) / people : 0;
}
// Borc yukunun artisi (puan): butun borc (bu ay alinan ve eksi kasa dahil) yikimdan arinmis GSYIH'ye oraninin acilistakinden farki. Savasin dusurdugu uretim
// borcu bir gunde agirlastirmasin: onun bedeli Y8'de, gelirin dususu faiz / gelir bandindadir
// Acilistaki borc ve acilis acigi ulkenin alisilmis halidir: orani her ay GSYIH ile birlikte oynar (model.debtRef), yuk onun ustudur
export const loadGap = (S, debt, gdp, mul) => (carries(S) && gdp > 0 ? q(((debt / gdp) * mul * 100) - S.dref, 1e6) : null);
// Borc bulamiyor mu: faizi gelirin yarisini asan (acilista asmiyorduysa) ya da yuku LOAD.shut'i asan ulke
// debtRef'in bir ay sonrasi: was, now GSYIH (ay basi); fin o gunun acilis acigi icin alinan aylik borc; grow yabanci parayla borclarin fiyatlarla birlikte buyumesi
export const nextRef = (S, was, now, fin, grow) => (was > 0 && now > 0 ? q(Math.min(1e5, S.dref * grow * (was / now) + (fin / now) * 100), 1e6) : S.dref);
// Ic borcu bilinmeyen ulkede alinan borcun aylik faizi: yalniz yukun (loadGap) faizi islenir ve ay basinda borca eklenir. Acilis aciginin borcu alisilmis haldir
export const ownInterest = (S, raised, gap, gdp, mul, rate) => (gap > 0 && raised > 0 ? (Math.min(raised, ((gap / 100) * gdp) / mul) * rate) / 1200 : 0);
export const noLender = (S, gap, debtBand) => gap !== null && (gap > (S.shut ? LOAD.open : LOAD.shut) || (debtBand === BANDS.debt.length && (num(S.ancB.debt) ?? 0) < BANDS.debt.length));
export const calmCash = (S) => (S.ripe ? num(S.ancB.cash) : null);
export function bandsOf({ inflation, unemploymentRate, budget, monthly, income = null, wage, interestToIncome, calm = null, load = null }) {
  const out = {
    inf: num(inflation) === null ? null : upBand(inflation, BANDS.inf),
    un: num(unemploymentRate) === null ? null : upBand(unemploymentRate, BANDS.un),
    cash: calmBand(budget, monthly, income, calm),
    wage: num(wage) === null ? null : downBand(wage, BANDS.wage),
    debt: num(interestToIncome) === null ? null : upBand(interestToIncome, BANDS.debt),
  };
  if (load !== null) out.load = upBand(load, LOAD.steps);
  return out;
}

// R1-R16: hedef kayma eq = kirp(sifira dogru yuvarla(toplam (surucu farki x agirlik)), -2, 2). Yarim agirlikli surucude tek basamak
// kimseyi oynatmaz; iki surucu birlikte ya da tek surucu iki basamak oynatir. Kucuk sok boylece burada soner. Derece -> derece zinciri
// dongusuzdur (test). band: bandin capa bandina gore farki (buyuk kotu). dir: hedefin yonu. uses: suruculer (bant adi ya da alan).
const band = (key, w) => makeTerm(4, key, -1, w, Infinity);
// SPEC-v41 5.2: tek ama cok buyuk sok. Yari agirlikli kurallarda kaybolmaz: kosul tutarsa tam bir basamak (birden cogu tutsa da bir).
// fx: para en az %30 deger yitirdi ve yarisi henuz sonmedi; fall: derece capadan en az uc basamak asagi; top: derece en uste cikti
const BIG_FX = 30;
const big = (key, test) => makeTerm(5, key, LI.get(key) ?? -1, -1, Infinity, test);
const rule = (id, target, dir, terms) => Object.freeze({ id, n: Number(id.slice(1)) - 1, target, dir, i: LI.get(target), terms: Object.freeze(terms), uses: Object.freeze(terms.map((x) => x.key)) });
export const RULES = Object.freeze([
  rule('R1', 'welfare.stability', 'good', [band('inf', -0.5), band('un', -0.5), band('cash', -1), band('wage', -0.5), band('debt', -0.5),
    A('regions', 1), L('health.famineRisk', -0.5), L('welfare.drugTrafficking', -0.5), L('welfare.humanTrafficking', -0.5), L('welfare.workingConditions', 0.5),
    L('welfare.socialServices', 0.5), L('welfare.governmentControl', 0.5), A('security.morale', 1),
    band('war', -0.5), band('crisis', -0.5), band('unrest', -0.5), band('cut', -0.5), P('x.tax', -0.5), P('x.sup', 0.025, 1), P('x.fall', 0.034, 1),
    big('fx', 'fx'), big('welfare.energyProduction', 'fall'), big('welfare.energyDistribution', 'fall'), big('health.epidemicRisk', 'top')]),
  rule('R2', 'health.malnutrition', 'bad', [band('wage', 0.5), band('inf', 0.5), L('health.famineRisk', 0.5), L('welfare.socialServices', -0.5)]),
  rule('R3', 'welfare.socialServices', 'good', [band('cash', -1), P('x.cut', 0.04, 2), P('x.spend', 0.5), P('x.guests', -0.25, 1)]), // taban gider %25 kesilince bir basamak
  rule('R4', 'welfare.education', 'good', [band('cash', -0.5), P('x.cut', 0.03, 1.5), P('x.spend', 0.5)]),
  rule('R5', 'health.epidemicRisk', 'bad', [L('health.sanitation', -0.5), L('health.cleanWater', -0.5), L('health.quarantine', -1), L('health.housing', -0.5),
    R('health.doctors', -0.01, 1), R('health.hospitals', -0.01, 1)]),
  rule('R6', 'welfare.corruption', 'bad', [L('welfare.judiciary', -0.5), L('welfare.governmentControl', -0.5), A('security.politicization', 1)]),
  rule('R7', 'welfare.drugTrafficking', 'bad', [L('welfare.borderSecurity', -1), L('welfare.judiciary', -0.5), A('security.effectiveness', -1)]),
  rule('R8', 'welfare.humanTrafficking', 'bad', [L('welfare.borderSecurity', -0.5), L('welfare.judiciary', -0.5), band('wage', 0.5)]),
  rule('R9', 'welfare.workingConditions', 'good', [P('x.minWage', 0.05, 2), P('welfare.workHours', -0.5), band('un', -0.5)]),
  rule('R10', 'welfare.forcedLabour', 'bad', [L('welfare.judiciary', -1), L('welfare.humanTrafficking', 0.5)]),
  rule('R11', 'health.childLabour', 'bad', [band('wage', 0.5), L('welfare.education', -0.5)]),
  rule('R12', 'health.famineRisk', 'bad', [L('welfare.agriculture', -1), L('welfare.water', -0.5), P('x.imports', -0.01, 0.5)]), // ithalat yarilaninca yarim agirlik
  rule('R13', 'health.cleanWater', 'good', [L('welfare.water', 1)]),
  rule('R14', 'health.housing', 'good', [P('welfare.urbanShare', -0.1), band('cash', -0.5)]),
  rule('R15', 'health.fireRisk', 'bad', [L('health.housing', -1)]),
  rule('R16', 'welfare.governmentControl', 'good', [P('x.sup', 0.034, 1)]), // SPEC-v41 5.3: destek 30 puan oynayinca bir basamak
]);
export const RULE_TARGETS = Object.freeze(RULES.map((r) => r.target));

// Dokum satirlari icin sabit metinler
export const WHY_TEXT = Object.freeze({
  base: phrase('Kriz Masası tabanı', 'Crisis Staff baseline'),
  derived: phrase('Hesaplanan değer', 'Calculated value'),
  fac: phrase('Tesis etkisi', 'Facility effects'),
  off: phrase('Zamanla', 'Over time'),
  cap: phrase('Toplam bağ payı tavanı (±{d})', 'Total link cap (±{d})'),
  clip: phrase('Sınıra kırpıldı', 'Held at the limit'),
  pinned: phrase('Sabitlendi', 'Pinned'),
});

// ---------------------------------------------------------------- yardimcilar

export function modelOf(card) {
  return isObj(card) && isObj(card.model) && card.model.v === MODEL_VERSION ? card.model : null;
}
export const modelOn = (card) => !!modelOf(card);
// Endeksler (acilista 1): price fiyat, wage ucretlerin fiyatlara uyarlanmasi, pop nufus. Yoksa ya da bozuksa 1.
const indexOf = (p) => clamp(typeof p === 'number' && Number.isFinite(p) ? p : 1, PRICE_MIN, PRICE_MAX);
export const priceOf = (model) => indexOf(model ? model.price : 1);
export const wageOf = (model) => indexOf(model ? model.wage : 1);
export const popOf = (model) => indexOf(model ? model.pop : 1);
export const trendOf = (model) => indexOf(model ? model.trend : 1); // SPEC-v43 3: kamu giderinin acilistaki gidisi
export const riseOf = (model) => clamp(indexOf(model ? model.rise : 1), ...RISE); // SPEC-v48: GSYIH'si girilmemis ulkenin gelirinin sabit fiyatli buyumesi
// Ic borcun ortalama faizi (SPEC-v40 E-06): model.debtRate, yoksa acilistaki ortalama faiz (anc.dr, SPEC-v43) ya da politika faizi; o da
// yoksa null (bugunku faiz okunur)
export const debtRateOf = (model) => (model ? num(model.debtRate) ?? (isObj(model.anc) ? num(model.anc.dr) ?? num(model.anc.i) : null) : null);
// Borcun faizinin politika faizinden acilistaki farki: ortalama faiz politika faizine degil onunla ayni yonde oynar. Eski kartta 0
export const debtSpread = (model) => (model && isObj(model.anc) && num(model.anc.dr) !== null && num(model.anc.i) !== null ? model.anc.dr - model.anc.i : 0);
// Yavas okuryazarlik payi (B39; puan). Yoksa 0.
export const slowOf = (model) => (model && isObj(model.slow) && num(model.slow['welfare.literacy'])) || 0;

// Borcunu odeyememe (SPEC-v46 Y9): ay basinda belirlenir, esigi asan eksi kasa (aylik gelir kati); 0 ise oduyor
export const unpaidOf = (model) => (model && num(model.unpaid) > 0 ? model.unpaid : 0);
// SPEC-v41 5.4: barinan multeciler (kisi)
export const guestsOf = (model) => (model && num(model.guests) > 0 ? model.guests : 0);
export const gateOpen = (model) => !!model && isObj(model.anc) && num(model.anc.army) !== null;
export const upOpen = (model) => gateOpen(model) && model.anc.up === 1; // SPEC-v46 0
const USD_DRIFT = Math.log(1.5); // "Yeni denge": anc.usd bundan az kaydiysa kalir
const UP_ARMY = Object.freeze([-0.05, 0.4]); // ordu giderinin yillik GSYIH'ye orani; eksi: butcede sayilan (anc.mil) birlik gitmis

const get = (c, sec, key) => (isObj(c) && isObj(c[sec]) ? c[sec][key] : undefined);
// 'bolum.alan' -> [bolum, alan] (her gorunumde yeniden bolunmesin)
const SPLIT = new Map([...LV_KEYS, ...NUM_KEYS].map((k) => [k, k.split('.')]));
const split = (k) => SPLIT.get(k) || k.split('.');
const LV_AT = LV_KEYS.map(split);
const NUM_AT = NUM_KEYS.map(split);
// bolum -> Map(alan -> { i: dizin, level, k: 'bolum.alan' })
const AT = Object.freeze(Object.fromEntries(FIELD_SECTIONS.map((sec) => [sec, new Map([...NUM_KEYS.map((k, i) => [k, i, false]), ...LV_KEYS.map((k, i) => [k, i, true])]
  .filter(([k]) => split(k)[0] === sec).map(([k, i, level]) => [split(k)[1], { i, level, k }]))])));

// Tarih: "YYYY-MM-DD" gun numarasi (shared/schema.js normalizeGameDate kurali)
const DAYS = new Map(); // kalem vadeleri her gorunumde yeniden okunur: son gorulen tarihler
function dayNum(d) {
  if (typeof d !== 'string') return null;
  let n = DAYS.get(d);
  if (n === undefined) {
    n = parseDay(d);
    if (DAYS.size >= 4000) DAYS.clear();
    DAYS.set(d, n);
  }
  return n;
}
function parseDay(d) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d);
  if (!m) return null;
  const [y, mo, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(2000, mo - 1, day));
  dt.setUTCFullYear(y);
  if (y < 1 || dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== day) return null;
  return Math.round(dt.getTime() / 86400000);
}

// Neden? satirinin toplami (derecede basamak sirasi): base + fac + links + cap + off + clip. Testler ve arayuz ayni toplami okur.
export function whySum(row) {
  if (!row) return null;
  const lvl = typeof row.base === 'string';
  let s = lvl ? levelIdx(row.base) : row.base;
  if (typeof s !== 'number') return null;
  s += row.fac || 0;
  for (const l of row.links || []) s += l.v;
  s += (row.cap || 0) + (row.off || 0) + (row.clip || 0);
  return s;
}
export const whyValue = (row) => (row && typeof row.value === 'string' ? levelIdx(row.value) : row ? row.value : null);

// Bag metni: { label, labelEn } (yer tutucular doldurulmus). d: surucunun degisimi (sayi) ya da, cok suruculu bagda,
// { x, of: [surucu anahtari] }: x toplam fark, of toplamla ayni yone iten suruculer ("Altyapı zayıfladı: demiryolu, enerji üretimi").
export function linkPhrase(id, d) {
  const l = LINK_BY_ID[id];
  if (!l) return null;
  const x = isObj(d) ? d.x : d;
  const p = typeof x === 'number' && x < 0 && l.down ? l.down : l.up;
  const fmt = (lang) => (typeof x === 'number' ? String(Math.round(Math.abs(x) * 100) / 100).replace('.', lang === 'tr' ? ',' : '.') : '');
  const of = isObj(d) && Array.isArray(d.of) ? d.of.map((k) => DRIVER_NAMES[k]).filter(Boolean) : [];
  const fill = (text, lang) => (of.length ? text.replace('{n}', of.map((n) => n[lang]).join(', ')) : text.replace(/: \{n\}/, ''));
  return { label: fill(p.label, 'label').replace('{d}', fmt('tr')), labelEn: fill(p.labelEn, 'labelEn').replace('{d}', fmt('en')) };
}

// Neyi etkiler / neyden etkilenir (Neden? sayfasi listesi): alan anahtari -> bag kimlikleri
export function linksFrom(key) { return LINKS.filter((l) => l.from.includes(key)).map((l) => l.id); }
export function linksTo(key) { return LINKS.filter((l) => l.to.includes(key) || (l.levels || NONE).includes(key)).map((l) => l.id); }

// Carpanli bagin carpani: kirp(1 + k x surucu, alt, ust)
export const mulFactor = (id, d) => factorOf(LINK_BY_ID[id], d);
const factorOf = (l, d) => (l && l.mul && l.k !== undefined && typeof d === 'number' ? clamp(1 + l.k * d, l.mul[0], l.mul[1]) : 1);

// Ekonomi olcegi (B14): GSYIH / capa. 0,25..4 siniri gercek buyumeye uygulanir, fiyat artisi sinirda takilmaz (yillar suren yuksek
// enflasyonda gelir 4 katta donup gider buyumeye devam etmesin). Fiyat endeksi 1 iken kirp(oran, 0,25, 4).
export function scaleOf(ratio, price) {
  const real = ratio / price;
  return real >= 0.25 && real <= 4 ? ratio : clamp(real, 0.25, 4) * price;
}

// ---------------------------------------------------------------- aylik net (4.5; zaman katmani da bunu kullanir)

// flow: econView'un donurdugu para akisi tarifi. gdpBase: karttaki (taban) GSYIH, price: fiyat endeksi, fxi: o gunun dis faizi, pop:
// nufus endeksi (kamu gideri nufusla buyur). Model kapali ve kalemsiz kartta sonuc ownerMonthly ile bayt bayt ayni (ayni toplama
// sirasi). into verilirse sonuc ona yazilir (zaman katmaninin gunluk dongusu nesne uretmesin). budget: o gunku kasa; eksiyse ulkenin
// borcu gibi faiz isletir (B45, yalniz model acikken).
// SPEC-v41: ordu gideri kisi basi GSYIH'yi izler (flow.armyK x o gunun GSYIH'si / nufus endeksi); lend: o gunun alacak faizi (B70).
// GSYIH'si girilmemis ulkede (SPEC-v48) gelir flow.rise ile buyur; flow.bulk: yuku gelire gore olculen ulkenin buyuklugu (fiyat ve buyume 1 iken), degilse 0
export const finMost = (flow, gdp, price) => (typeof gdp === 'number' ? flow.finK * (gdp + flow.gdpFac) * flow.gdpMul : flow.finK * sizeOf(flow, price)); // acilis aciginin o gun en cok kapanan kismi
const facLimit = (flow, gdpBase) => Math.max(((FAC_SHARE / 100) * (gdpBase + flow.gdpFac) * flow.gdpMul) / 12, flow.facFloor);
export const facOver = (flow, gdpBase) => flow.facOn && typeof gdpBase === 'number' && flow.facPos > facLimit(flow, gdpBase);
export function flowParts(flow, gdpBase, price, fxi, into = {}, pop = 1, budget = 0, lend = 0, trend = 1) {
  let s = 1;
  if (flow.sOn && typeof gdpBase === 'number') s = scaleOf((gdpBase + flow.gdpFac) / flow.ancGdp, price);
  const bi = flow.incM === undefined ? flow.bi : flow.bi * flow.incM;
  // GSYIH girilmemisse buyume bilinmez, ama gelir de gider gibi fiyatlari izler (yoksa enflasyon butceyi kendiliginden eritirdi)
  const inc = flow.model ? bi * (flow.sOn ? s : price * flow.rise) : bi;
  const exp = flow.model ? flow.be * price * (flow.expM === undefined ? pop : flow.expM * pop) * trend : flow.be;
  let tar = 0;
  if (flow.model && flow.tau !== null && flow.imp) {
    const imp = flow.imp.scaled ? flow.imp.base * (flow.tb ? (price * flow.rise) / flow.tb : s) * flow.imp.mul : flow.imp.base * flow.imp.mul;
    tar = capAbs((flow.tau / 100) * imp / 12, Math.abs(imp) / 12);
  }
  const int = flow.model ? flow.int + (budget < 0 ? -budget * (cannotPay(budget, flow.noInc ? null : inc) ? flow.overRisk : flow.overRate) : 0) : 0;
  let monthly = inc - exp;
  for (const f of flow.facs) monthly += f;
  // SPEC-v46 O16: GSYIH'ye gore cok buyuyen tesis gelirinin ustu yarim
  const half = facOver(flow, gdpBase) ? (flow.facPos - facLimit(flow, gdpBase)) / 2 : 0;
  if (half) monthly -= half;
  monthly += tar;
  monthly -= int;
  monthly -= fxi;
  // SPEC-v46 2: isgal altindaki illerin alinamayan vergisi ve baska ulkeden tutulan illerin geliri
  let occ = 0;
  if (flow.occ) monthly += (occ = flow.occ.gain - flow.occ.lost * inc);
  let army = 0;
  if (flow.armyK) {
    army = (typeof gdpBase === 'number' ? flow.armyK * (gdpBase + flow.gdpFac) * flow.gdpMul : flow.armyK * sizeOf(flow, price)) / pop;
    monthly -= army;
  } else if (flow.armyH) {
    army = (flow.armyH * price * flow.rise) / pop;
    monthly -= army;
  }
  if (lend) monthly += lend;
  // SPEC-v43 3: acilistaki acigi kapatan yeni borc, o gunun GSYIH'siyle
  // SPEC-v46 1 (K4): en cok o gunun gercek acigi kadar
  let fin = 0;
  if (flow.finK) {
    fin = finMost(flow, gdpBase, price);
    if (flow.up) fin = clamp(-monthly, 0, fin);
    monthly += fin;
  }
  into.fin = fin;
  into.army = army;
  into.occ = occ;
  into.lend = lend;
  into.monthly = monthly;
  into.inc = inc;
  into.pay = flow.noInc ? null : inc; // odeme gucu: resmi geliri bilinmeyen ulke icin "odeyemiyor" denmez
  into.exp = exp;
  into.fac = flow.facSum - half;
  into.tar = tar;
  into.int = int;
  into.fxi = fxi;
  into.s = s;
  return into;
}

// ---------------------------------------------------------------- gorunum girdileri ve turetilmis alanlar

const NONE = Object.freeze([]);

// Gorunum girdileri (tesis netleri ve etki katkilari) bir kez bulunur; zaman katmani her alt adimda ayni girdiyi kullanir.
// SPEC-v41: world: haritadan gelen girdilerin hepsi (shared/world-inputs.js W.of(sahip)); verilmemisse ctx.state'ten kurulur, o da
// yoksa null (ordu, bag ve alacak bilinmiyor: o baglar calismaz).
export function viewInputs(card, ctx = {}) {
  const c = withWorld(card, ctx);
  return { contribs: contribsOf(card, c), facilityNets: facilityNetsOf(card, c), world: c.world || null };
}
function withWorld(card, ctx, watch = []) {
  const c = ctx || {};
  return c.world || !c.state || !card || !card.id ? c : { ...c, world: worldInputs(c.state, { watch }).of(card.id) };
}

function facilityNetsOf(card, ctx) {
  if (Array.isArray(ctx.facilityNets)) {
    const a = ctx.facilityNets;
    return a.every((x) => typeof x === 'number' && Number.isFinite(x)) ? a : a.filter((x) => typeof x === 'number' && Number.isFinite(x));
  }
  return ctx.world ? ctx.world.facilityNets : [];
}
function contribsOf(card, ctx) {
  if (Array.isArray(ctx.contribs)) return ctx.contribs;
  return ctx.world ? ctx.world.contribs : null;
}

const AGE_KEYS = Object.freeze(['age0to14', 'age15to64', 'age65plus']);
// Katman 1: kartta bos olan turetilebilir alanlar (3.5 H). Doner: { 'bolum.alan': deger }
export function deriveFields(card) {
  const d = {};
  const P = isObj(card.people) ? card.people : null;
  if (P) {
    let miss = null;
    let nMiss = 0;
    let nNum = 0;
    let sum = 0;
    for (const k of AGE_KEYS) {
      if (isEmpty(P[k])) { miss = k; nMiss++; } else if (num(P[k]) !== null) { nNum++; sum += P[k]; }
    }
    if (nMiss === 1 && nNum === 2) {
      const v = 100 - sum;
      if (v >= 0 && v <= 100) d[`people.${miss}`] = v;
    }
  }
  const E = isObj(card.econ) ? card.econ : {};
  const lf = num(E.laborForce);
  const sub = isEmpty(E.subsistence) ? 0 : num(E.subsistence);
  if (lf !== null && sub !== null) {
    if (isEmpty(E.employed) && num(E.unemployed) !== null) {
      const v = Math.round(lf - E.unemployed - sub);
      if (v >= 0) d['econ.employed'] = v;
    } else if (isEmpty(E.unemployed) && num(E.employed) !== null) {
      const v = Math.round(lf - E.employed - sub);
      if (v >= 0) d['econ.unemployed'] = v;
    }
  }
  const employed = num(E.employed) !== null ? E.employed : d['econ.employed'];
  if (isEmpty(E.employmentRate) && lf !== null && lf > 0 && typeof employed === 'number') {
    const v = (employed / lf) * 100;
    if (v >= 0 && v <= 100) d['econ.employmentRate'] = v;
  }
  const age = (k) => (P && num(P[k]) !== null ? P[k] : d[`people.${k}`]);
  const pop = num(E.population);
  if (isEmpty(E.dependents) && pop !== null && typeof age('age0to14') === 'number' && typeof age('age65plus') === 'number') {
    d['econ.dependents'] = Math.round((pop * (age('age0to14') + age('age65plus'))) / 100);
  }
  return d;
}

function withFields(card, fields) {
  const out = { ...card };
  const copied = new Set();
  for (const [k, v] of Object.entries(fields)) {
    const [sec, key] = split(k);
    if (!copied.has(sec)) { out[sec] = { ...(isObj(card[sec]) ? card[sec] : {}) }; copied.add(sec); }
    out[sec][key] = v;
  }
  return out;
}

// ---------------------------------------------------------------- bag motoru (katman 5)

export const MISSING = -99; // derece yok
// I.gdp, I.minWage ...: alanin dizini (alan adlari bolumler arasinda benzersizdir); ara degerler I['x.formal']
const I = Object.freeze(Object.fromEntries([...NI].map(([k, i]) => [k.startsWith('x.') ? k : k.split('.')[1], i])));
const LIT = I.literacy;
const JOB_I = JOBS.map((k) => NI.get(k));
const WORK_I = B.B34.to.map((k) => NI.get(k));
const KEY_OF = Object.freeze([...NI.keys()]);
const STAB = LI.get('welfare.stability');
const CORR = LI.get('welfare.corruption');
const ANC_NUM = MODEL_NUM_ANCHORS.map((k) => [k, NI.get(k)]);
const ANC_LV = MODEL_LEVEL_ANCHORS.map((k) => [k, LI.get(k)]);

// Liste ortalamasi ya da NaN (satir ya da deger yok). Milyonda bire yuvarlanir (capa ile ayni yuvarlama).
function listMean(card, l, only = null) {
  const rows = isObj(card) && Array.isArray(card[l.at]) ? card[l.at] : null;
  if (!rows) return NaN;
  let n = 0;
  let s = 0;
  for (const r of rows) {
    if (!isObj(r) || (only && !only.has(l.id(r)))) continue;
    const v = l.of(r);
    if (v === null || v < 0) continue;
    n++;
    s += v;
  }
  return n ? Math.round((s / n) * 1e6) / 1e6 : NaN;
}

// Motorun degismeyen girdisi: katman 1 ve 2'den sonraki degerler (N0, raw) ve capalar (AN, AL, AM). c1: turetilmis alanli kart,
// c2: tesis etkili kart. Dizinler NI, LI, MI. Zaman katmani bunu bir kez kurar; ay basi adimlari yalniz kayma ve endeksleri degistirir.
// into: yeniden kullanilan motor (econView'un SHARED'i; econView ic ice cagrilmaz ve motoru disari vermez).
const newEngine = () => ({
  N0: new Float64Array(NN), AN: new Float64Array(NN), N: new Float64Array(NN), raw: new Int8Array(NL), AL: new Int8Array(NL), AG: new Int8Array(NL), L: new Int8Array(NL),
  M: new Float64Array(LISTS.length), AM: new Float64Array(LISTS.length), pin: null, ancWage: NaN, ancB: {}, drvRate: false, drvDep: false,
  rec: null, skip: null, s: 0, x: 0, items: null, real: NaN, of: null,
  live: null, stamp: 0, D: new Float64Array(9), hot: false, gate: false, up: false, army: 0, recruits: 0, drafted: 0, piBand: NaN, ancCut: 0, ancGain: 0, war: 0, crisis: 0, dep: 0, dep0: 0,
  open: 0, oil: 0, events: NONE, unrest: 0, fin: 0, owe: 1, ownRate: false, noCash: false, blank: new Uint8Array(NL),
  blind: NONE, ripe: false, ruin0: 0, dq0: NaN, fac0: NaN, facNow: 0, unpaid: 0, shut: false, dref: null, inc: 0, tb: 0, hd: 0, head: false, demand: 0, ref: NaN, loss: 0, debtGap: 0, cut: 0, deep: 0,
});
const SHARED = newEngine();
// Alan turleri bastan genel: bir alana ilk kez kesirli sayi ya da nesne yazilinca nesnenin bicimi degisir ve o ana dek eniyilenmis islevlerin
// hepsi atilir (ilk tarih ilerletmede ve ilk kur degisikliginde yuzlerce kart yavas yoldan gecerdi). Degerler ayni kalir
function widen(o) {
  for (const k of Object.keys(o)) {
    const v = o[k];
    if (ArrayBuffer.isView(v)) continue;
    o[k] = 0.5;
    if (typeof v !== 'number') o[k] = {};
    o[k] = v;
  }
}
widen(SHARED);
function engineOf(c1, c2, explain, derivedMap, model, ctx = {}, into = newEngine()) {
  const { world = null, closed = null } = ctx;
  const anc = isObj(model.anc) ? model.anc : {};
  const S = into;
  S.N0.fill(NaN);
  S.AN.fill(NaN);
  S.raw.fill(MISSING);
  S.AL.fill(-1);
  S.M.fill(NaN);
  S.AM.fill(NaN);
  S.pin = null;
  S.ancWage = num(anc.wage) !== null && anc.wage > 0 ? anc.wage : NaN;
  S.ancB = isObj(anc.b) ? anc.b : {};
  [S.fin, S.owe] = openingFunds(anc, upOpen(model));
  S.ownRate = num(anc.dr) !== null;
  S.noCash = isObj(c1.real) && num(S.ancB.cash) === null;
  S.drvRate = derivedMap['econ.employmentRate'] !== undefined;
  S.drvDep = derivedMap['econ.dependents'] !== undefined;
  S.real = NaN;
  for (const k of X_KEYS) S.AN[I[k]] = 0;
  // taban giderdeki kesinti (yalniz capasi olan kartta; artis bedelsiz sayilir)
  if (num(anc.exp) !== null && anc.exp > 0) S.N0[I['x.cut']] = Math.min(0, q((pos(c1.baseExpense) / anc.exp - 1) * 100, 1e6));
  // SPEC-v41: politika, hukumet destegi, ordu (capasi yazilmis kartta) ve baglarin acilistaki payi
  const pol = isObj(c1.policy) ? c1.policy : {};
  S.blind = [pos(c1.baseIncome) ? '' : 'x.tax', pos(c1.baseExpense) ? '' : 'x.spend'].filter(Boolean);
  S.N0[I['x.tax']] = num(pol.tax) ?? 0;
  S.N0[I['x.spend']] = num(pol.spend) ?? 0;
  S.N0[I['x.guests']] = 0;
  S.N0[I['x.sup']] = govSupport(c1) ?? NaN;
  S.AN[I['x.tax']] = num(anc.tax) ?? 0;
  S.AN[I['x.spend']] = num(anc.spend) ?? 0;
  S.AN[I['x.sup']] = num(anc.sup) ?? NaN;
  S.gate = num(anc.army) !== null;
  // S.army yillik gider (kisi basi GSYIH kati), men kadro (kisi); ikisi de capanin ustunde ve "Savaşın ülkelere etkisi" ile olcekli
  S.up = upOpen(model);
  S.head = num(anc.usd) > 0; // birligin gideri fiyatlanmis (GSYIH sonradan silinmis olsa da, SPEC-v48)
  const impact = world ? num(world.impact) ?? 1 : 1;
  const seen = S.gate && world && num(world.army) !== null; // null: ordusunu bu izleyici bilmez
  const men = seen ? ((S.up ? world.upkeep.recruits : world.army) - anc.army) * impact : 0;
  S.army = S.up && seen ? (world.upkeep.army - (num(anc.mil) ?? 0)) * impact : men * B.B56.k;
  S.recruits = men > 0 && isObj(anc.n) && pos(anc.n['econ.laborForce']) ? q((men / anc.n['econ.laborForce']) * 100, 1e4) : 0;
  S.drafted = S.recruits ? q(S.recruits / (num(world.impact) ?? 1), 1e2) : 0; // "Neden?" cumlesindeki gercek pay (ayarla olceklenmemis)
  S.ancCut = num(anc.cut) ?? 0;
  // SPEC-v42: olaylara aciklik, capalardan (ay icinde degismez): petrol ve gaz geliri (yillik, GSYIH %'si) ve dis ticaretin payi
  const gdp0 = num(anc.gdp) !== null && anc.gdp > 0 ? anc.gdp : 0;
  const trade0 = isObj(anc.n) ? (pos(anc.n['econ.exports']) + pos(anc.n['econ.imports'])) / 2 : 0;
  S.open = gdp0 ? Math.min(1, trade0 / gdp0) : 0;
  S.oil = (gdp0 && world && world.crises ? (world.crises.oil * 1200) / gdp0 : 0) + (num(anc.oil) ?? 0); // SPEC-v43: resmi petrol ve gaz geliri de
  S.ancGain = num(anc.gain) ?? 0;
  // dolu alanlar gezilir (bos alan aranmaz)
  for (const sec of FIELD_SECTIONS) {
    const o = c2[sec];
    if (!isObj(o)) continue;
    const map = AT[sec];
    for (const key in o) {
      const at = map.get(key);
      if (!at) continue;
      if (!at.level) { const v = num(o[key]); if (v !== null) S.N0[at.i] = v; continue; }
      const bi = levelIdx(c1[sec][key]);
      if (bi < 0) continue;
      const e = explain[at.k];
      S.raw[at.i] = bi + (e && e.applied ? Math.trunc(e.sum) : 0);
    }
  }
  // capalar
  const put = (i, v) => { if (num(v) !== null) S.AN[i] = v; };
  put(I.interestRate, anc.i);
  put(I.inflation, anc.pi);
  put(I.tariff, anc.tar);
  put(I.gdp, anc.gdp);
  if (isObj(anc.n)) for (const k in anc.n) { const i = NI.get(k); if (i !== undefined) put(i, anc.n[k]); }
  const lv = (i, v) => { if (Number.isInteger(v)) S.AL[i] = v; };
  lv(STAB, anc.stab);
  lv(CORR, anc.cor);
  if (isObj(anc.lv)) for (const k in anc.lv) { const i = LI.get(k); if (i !== undefined) lv(i, anc.lv[k]); }
  // bos dereceler (K8). closed: izleyiciye kapali bolumun derecesi bos degil bilinmeyendir, baglari atlanir
  S.blank.fill(0);
  if (S.up) for (let i = 0; i < NL; i++) {
    if (S.raw[i] !== MISSING || (closed && closed.includes(LV_AT[i][0]))) continue;
    const e = explain[LV_KEYS[i]];
    S.blank[i] = 1;
    S.raw[i] = BLANK_LEVEL + (e ? Math.trunc(e.sum) : 0);
    if (S.AL[i] < 0) S.AL[i] = BLANK_LEVEL;
  }
  S.AG.set(S.AL);
  if (isObj(anc.lv1)) for (const k of MODEL_GATE_LEVELS) if (Number.isInteger(anc.lv1[k])) S.AG[LI.get(k)] = anc.lv1[k];
  if (isObj(anc.m)) for (let i = 0; i < LISTS.length; i++) {
    const a = num(anc.m[LISTS[i].key]);
    if (a === null) continue;
    S.AM[i] = a;
    S.M[i] = listMean(c2, LISTS[i]);
  }
  S.facNow = S.AN[I.gdp] > 0 ? facShare(ctx, S.AN[I.gdp]) : 0;
  S.unpaid = unpaidOf(model);
  S.shut = model.shut === 1;
  // SPEC-v48: alisilmis borc, olculdugu paydayla gecerlidir (GSYIH ya da anc.inc'li gelir); payda degistiyse ya da yoksa ilk ay basinda bugunku borc alisilmis sayilir
  S.inc = (S.up && num(anc.inc)) || 0;
  S.dref = (has(S.N0[I.gdp]) ? !S.inc : S.inc > 0 && baseOf(c1) > 0) ? num(model.debtRef) : null;
  const bare = !has(S.N0[I.gdp]); // SPEC-v49
  S.tb = (bare && S.up && num(anc.tb)) || 0;
  S.hd = (bare && S.up && num(anc.hd)) || 0;
  S.demand = num(model.demand) ?? 0;
  S.ref = num(model.rateRef) ?? S.AN[I.interestRate];
  ripen(S, anc);
  if (Array.isArray(model.pin) && model.pin.length) {
    S.pin = new Uint8Array(NN);
    for (const k of model.pin) if (NI.has(k)) S.pin[NI.get(k)] = 1;
  }
  return S;
}

// SPEC-v46 (Y8, Y9, O12-O16): bu kurallar acilis tabanlari (anc.ruin, dq, fac) yazilmis kartta isler: yeni kart onlarla dogar, acilan eski kartta
// ilk ay basinda yazilirlar (shared/econ-time.js); acildigi gun hicbir sayi oynamaz
export function ripen(S, anc) {
  S.ripe = S.up && num(anc.ruin) !== null;
  S.ruin0 = num(anc.ruin) ?? 0;
  S.dq0 = num(anc.dq) ?? NaN;
  S.fac0 = num(anc.fac) ?? NaN;
  const fall = S.N0[I['x.sup']] - S.AN[I['x.sup']] + 30;
  S.N0[I['x.fall']] = S.ripe && fall < 0 ? fall : 0;
  // EK-03: geliri ya da gideri girilmemis ulkede o kol islemez: parasi yazilamayan vergi indirimi bedelsiz buyume olurdu
  if (S.ripe) for (const k of S.blind) S.N0[I[k]] = S.AN[I[k]];
}
// Gelir getiren tesislerin yillik neti, verilen GSYIH'nin %'si
const facShare = (ctx, gdp) => q((facilityNetsOf(null, ctx).reduce((n, x) => n + Math.max(0, x), 0) * 1200) / gdp, 1e6);

const PIN_I = PINNABLE.map((k) => NI.get(k)); // bag payi alan alanlarin dizinleri (hepsi sabitlenebilir: test)
// Derece kaymalari (katman 3): etkin = kirp(taban + trunc(etki) + off, 0..5). Olaylarin gecici basamaklari (SPEC-v42) en son eklenir.
function setLevels(S, off, forces = null, coup = 0, mix = null) {
  baseLevels(S, off);
  setEvents(S, forces, coup, mix);
}
function baseLevels(S, off) {
  for (let i = 0; i < NL; i++) S.L[i] = S.raw[i] === MISSING ? -1 : clamp(S.raw[i], 0, LEVEL_TOP);
  if (!isObj(off)) return;
  for (const k in off) {
    const i = LI.get(k);
    const o = off[k];
    if (i === undefined || S.raw[i] === MISSING || !Number.isInteger(o) || Math.abs(o) > OFF_DEEP) continue;
    S.L[i] = clamp(S.raw[i] + o, 0, LEVEL_TOP);
  }
}
// Suren olaylarin etkisi (S.events, S.unrest) ve derece basamaklari. Aciklik, basamaklardan onceki derecelerle bulunur
function setEvents(S, forces, coup, mix) {
  S.events = NONE;
  S.unrest = 0;
  if (!forces && !coup && !mix) return;
  const level = (k) => { const x = S.L[LI.get(k)]; return x < 0 ? 3 : x; };
  S.events = [
    ...(forces ? crisisEffects(forces, { level, open: S.open, oil: S.oil }) : []).map((e) => ({ ...e, id: EVENTS[e.kind][0], d: q(e.x * 100, 10) })),
    ...(coup ? [{ id: 'B80', d: coup, levels: { 'welfare.governmentControl': coupSteps(coup) } }] : []),
  ];
  for (const { kind, x, ...m } of mix || NONE) { // SPEC-v50: birlesen ulkede olayin payi; yalniz oteki ulkeden gelen olay kendi satiriyla
    const id = kind === 'coup' ? 'B80' : EVENTS[kind][0];
    const e = S.events.find((y) => y.id === id);
    if (e) e.mix = Object.fromEntries(Object.entries({ ...e.mix, ...m }).map(([k, v]) => [k, v * ((m[k] && e.mix && e.mix[k]) || 1)])); else S.events.push({ kind, id, d: q(x * 100, 10), mix: m });
  }
  for (const e of S.events) {
    S.unrest += e.unrest || 0;
    for (const k in e.levels) { const i = LI.get(k); if (S.L[i] >= 0) S.L[i] = clamp(S.L[i] + e.levels[k], 0, LEVEL_TOP); }
  }
  S.unrest = Math.min(100, S.unrest);
}
// Olaylarin bir hedefteki paylari: puan (pi, g, fo) ya da carpan (ex, im, bill, inc, exp)
const addEvents = (S, key) => { for (const e of S.events) if (e[key]) add(S, e.id, e[key], e.d); };
// mix: birlesen ulkedeki pay (e.mix) da; yalniz tutara girer, gercek ihracata ve ithalata girmez
const MIXED = { bill: 'im' };
const eventMul = (e, key, mix) => { const m = mix && e.mix ? e.mix[MIXED[key] || key] : undefined; return m === undefined ? e[key] : (e[key] ?? 1) * m; };
const mulEvents = (S, key) => { for (const e of S.events) { const x = eventMul(e, key, key !== 'im'); if (x !== undefined && x !== 1) mul(S, e.id, x, e.d); } };
const eventFactor = (S, key, mix = false) => (S.events.length ? S.events.reduce((n, e) => { const x = eventMul(e, key, mix); return x === undefined ? n : n * x; }, 1) : 1);

// Bos ve yerinde duran derece (K8) surucu sayilmaz: "Neden?" satiri dogurmaz
const idle = (S, i) => S.blank[i] === 1 && S.L[i] === S.AL[i];
// Bir terimin katkisi ya da NaN (surucu ya da capa yok)
function dev(S, t, d) {
  let v;
  if (t.t === 0) {
    if (S.L[t.i] < 0 || S.AL[t.i] < 0 || idle(S, t.i)) return NaN;
    v = (S.L[t.i] - S.AL[t.i]) * t.w;
  } else if (t.t === 1) v = (S.N[t.i] - S.AN[t.i]) * t.w;
  else if (t.t === 2) v = S.AN[t.i] > 0 ? (S.N[t.i] / S.AN[t.i] - 1) * 100 * t.w : NaN;
  else if (t.t === 3) v = (S.M[t.i] - S.AM[t.i]) * t.w;
  else if (t.t === 6) v = S.L[t.i] < 0 || S.AG[t.i] < 0 || idle(S, t.i) ? NaN : (S.L[t.i] - S.AG[t.i]) * t.w;
  else v = d[t.key] * t.w;
  return t.cap === Infinity ? v : capAbs(v, t.cap);
}
// Tek buyuk sok (SPEC-v41 5.2); yalniz ordu capasi yazilmis kartta
function bigShock(S, t) {
  if (!S.gate) return false;
  if (t.test === 'fx') return S.dep0 >= BIG_FX - 0.01 && S.dep >= BIG_FX / 2;
  if (S.L[t.i] < 0 || S.AG[t.i] < 0) return false;
  return t.test === 'top' ? S.L[t.i] === LEVEL_TOP && S.AG[t.i] < LEVEL_TOP : S.L[t.i] - S.AG[t.i] <= -3;
}
// Bagin suruculerinin toplami ya da NaN (hicbirinin verisi yok). Dokum istenirse toplamla ayni yone iten suruculer S.of'a yazilir.
// link: B.B21 gibi kaydin kendisi (adla arama motorun her kosusunda altmis kez yinelenmesin)
function total(S, link) {
  const { terms } = link;
  let x = 0;
  let any = false;
  for (let i = 0; i < terms.length; i++) {
    const v = dev(S, terms[i], null);
    if (v !== v) continue; // eslint-disable-line no-self-compare
    any = true;
    x += v;
  }
  x = Math.round(x * 1e9) / 1e9; // 0,1 + 0,2 gurultusu karsilastirmalara sizmasin
  if (S.rec && x) S.of = terms.filter((t) => Math.sign(dev(S, t, null)) === Math.sign(x)).map((t) => t.key);
  else S.of = NONE;
  if (!any && S.skip) S.skip[link.id] = 'noData';
  return any ? x : NaN;
}
const NAMED = new Set(LINKS.filter((l) => l.up.label.includes('{n}')).map((l) => l.id)); // metninde surucu adi yazan baglar
const many = (S, id, x) => (S.rec && NAMED.has(id) ? { x, of: S.of } : x);

// Toplamsal hedef: add ile paylar birikir, closeAdd toplam tavan, alan araligi ve sabitlemeyi uygular. Doner: uygulanan pay.
const open = (S, x = 0) => { S.s = 0; S.x = x; if (S.rec) S.items = []; };
function add(S, id, v, d) {
  S.s += v;
  if (S.rec) S.items.push({ id, v: zero(v), d });
}
function addCap(S, link, x) {
  if (!Number.isNaN(x)) add(S, link.id, capAbs(link.k * x, link.cap), S.rec ? many(S, link.id, x) : x);
}
function closeAdd(S, i, cap = Infinity, lo = LO[i], hi = HI[i], hard = false) {
  if (S.rec && !S.items.length) return 0;
  if (S.pin && S.pin[i]) { if (S.rec) S.rec.push({ i, held: S.items }); return 0; }
  const pre = S.N[i];
  const sum = cap === Infinity ? S.s : capAbs(S.s, cap);
  const raw = pre + sum;
  const v = hard ? clamp(raw, lo, hi) : clamp(raw, Math.min(lo, pre), Math.max(hi, pre));
  S.N[i] = v;
  if (S.rec) S.rec.push({ i, links: S.items, cap: sum - S.s, clip: v - raw, value: v });
  return sum;
}
// Yalniz kaybin islendigi bag (loss): surucunun artisi pay vermez
const lossOf = (link, x) => (link.loss ? Math.min(0, x) : x);
// Carpanli hedef: mul sirayla carpar, pay = sonraki - onceki
function mul(S, id, m, d) {
  const n = S.x * m;
  if (S.rec) S.items.push({ id, v: zero(n - S.x), d });
  S.x = n;
}
function mulCap(S, link, x) {
  if (!Number.isNaN(x)) mul(S, link.id, factorOf(link, x), S.rec ? many(S, link.id, x) : x);
}
function closeMul(S, i) {
  if (S.rec && !S.items.length) return;
  if (S.pin && S.pin[i]) { if (S.rec) S.rec.push({ i, held: S.items }); return; }
  S.N[i] = S.x;
  if (S.rec) S.rec.push({ i, links: S.items, cap: 0, clip: 0, value: S.x });
}
const miss = (S, id) => { if (S.skip) S.skip[id] = 'noData'; };
const q = (x, n) => Math.round(x * n) / n;

// Anlik baglar (LINK_ORDER sirasiyla). env: { dep (null: kur yok), dep0 (sokun sonmemis boyu), price, wage, pop, slow, debtRate, war,
// crisis (puan), guests (nufusun %'si), cut, gain (ticaret) }. flow: aylik net tarifi (yazilir).
// rec true ise dokum satirlari S.rec'e, atlanan baglar S.skip'e yazilir; sonuc degerler iki durumda da S.N'dedir.
function runLinks(S, env, flow, rec) {
  const { N, AN } = S;
  const { dep } = env;
  N.set(S.N0);
  N[I['x.guests']] = env.guests || 0;
  S.war = env.war || 0;
  S.crisis = env.crisis || 0;
  S.dep = dep || 0;
  S.dep0 = env.dep0 || 0;
  const late = S.ripe ? S.unpaid : 0; // Y9
  if (late > DEFAULT.cut) N[I['x.spend']] -= Math.min(2, (late - DEFAULT.cut) / 3); // odenmeyen gider
  S.deep = S.ripe ? (late ? 1 : 0) + (upBand(S.war, BANDS.war) === BANDS.war.length ? 1 : 0) : 0;
  S.rec = rec ? [] : null;
  S.skip = rec ? {} : null;
  S.piBand = NaN;

  // B39 okuryazarlik (yavas pay ay basinda oynar)
  if (has(N[LIT])) {
    if (rec) total(S, B.B39);
    open(S);
    add(S, 'B39', env.slow, env.slow);
    closeAdd(S, LIT);
  } else miss(S, 'B39');

  // B18, B19 ucretler. rw: ucret politikasinin orani (fiyat uyarlamasi haric), S.real: alim gucu
  let dm = NaN; // asgari ucretin capaya gore farki %
  if (has(N[I.minWage])) {
    if (AN[I.minWage] > 0) dm = (N[I.minWage] / AN[I.minWage] - 1) * 100;
    open(S, N[I.minWage]);
    mul(S, 'B18', env.wage, env.wage);
    closeMul(S, I.minWage);
  }
  N[I['x.minWage']] = dm;
  let rw = NaN;
  const hasAvg = has(N[I.avgWage]);
  if (hasAvg) {
    const free = !(S.pin && S.pin[I.avgWage]);
    const m = Number.isNaN(dm) ? 1 : factorOf(B.B19, dm);
    open(S, N[I.avgWage]);
    mul(S, 'B18', env.wage, env.wage);
    if (Number.isNaN(dm)) miss(S, 'B19'); else mul(S, 'B19', m, dm);
    rw = (S.N0[I.avgWage] * (free ? m : 1)) / S.ancWage;
    S.real = free ? (rw * env.wage) / env.price : rw / env.price;
    closeMul(S, I.avgWage);
  } else {
    miss(S, 'B19');
    if (has(N[I.minWage])) {
      rw = AN[I.minWage] > 0 ? S.N0[I.minWage] / AN[I.minWage] : S.N0[I.minWage] / S.ancWage;
      S.real = S.pin && S.pin[I.minWage] ? rw / env.price : (rw * env.wage) / env.price;
    } else { S.real = NaN; miss(S, 'B18'); }
  }

  // B34 is gucu, B35 bakmakla yukumlu olunanlar (kartta bossa yas paylarindan zaten hesaplanir)
  const a15 = N[I.age15to64];
  if (has(a15) && AN[I.age15to64] > 0) {
    const m = clamp(a15 / AN[I.age15to64], B.B34.mul[0], B.B34.mul[1]);
    for (const i of WORK_I) if (has(N[i])) { open(S, N[i]); mul(S, 'B34', m, a15 - AN[I.age15to64]); closeMul(S, i); }
  } else miss(S, 'B34');
  const share = N[I.age0to14] + N[I.age65plus];
  const ancShare = AN[I.age0to14] + AN[I.age65plus];
  if (has(N[I.dependents]) && !S.drvDep && has(share) && ancShare > 0) {
    open(S, N[I.dependents]);
    mul(S, 'B35', clamp(share / ancShare, B.B35.mul[0], B.B35.mul[1]), share - ancShare);
    closeMul(S, I.dependents);
  } else if (!S.drvDep) miss(S, 'B35');

  // B43, B44 ani nufus degisimi: nufus endeksinin disinda kalan oran is gucunu ve uretimi ayni yonde oynatir
  const rp = q(N[I.population] / (AN[I.population] * env.pop), 1e4);
  const jump = rp > 0 ? q((rp - 1) * 100, 1e4) : 0;
  const gdp = N[I.gdp];
  let people0 = 1; // calisan sayisina giden carpan (kayitli istihdam orani bundan arinmis okunur)
  let grow = 1;
  let plant = 1;
  if (rp > 0) {
    people0 = factorOf(B.B43, jump);
    for (const i of WORK_I) if (has(N[i])) { open(S, N[i]); mul(S, 'B43', people0, jump); closeMul(S, i); }
  } else { miss(S, 'B43'); miss(S, 'B44'); }
  // B44, B89, B82, B90: uretimin kendisi. ruin0: eski kartta acilistan once de suren multeci ve yikim payi (GSYIH %'si)
  const crowd = S.ripe ? env.guests || 0 : 0;
  const idlers = crowd - S.ruin0 >= 0.05 ? crowd - S.ruin0 : 0; // henuz calismayan multeciler, nufusun %'si (daha azi satir olmaz)
  const x82 = S.up ? Math.min(0, total(S, B.B82)) : 0; // NaN: suruculer bilinmiyor
  S.loss = x82 < 0 ? Math.min(B.B82.cap, -B.B82.k * x82) : 0;
  const ruin = S.ripe ? Math.max(0, S.loss - Math.max(0, S.ruin0 - crowd)) : 0;
  const d82 = ruin ? many(S, 'B82', x82) : 0;
  const x90 = S.ripe && has(S.fac0) ? facGain(S) : 0;
  if (has(gdp)) {
    const m44 = rp > 0 ? factorOf(B.B44, jump) : 1;
    const m89 = idlers && rp > 0 ? factorOf(B.B44, (rp * (1 - idlers / 100) - 1) * 100) / m44 : 1;
    if (!(S.pin && S.pin[I.gdp])) { grow = m44 * m89 * (1 - ruin / 100) * eventFactor(S, 'gdp', true); plant = 1 + x90 / 100; }
    open(S, gdp);
    if (rp > 0) mul(S, 'B44', m44, jump);
    if (m89 !== 1) mul(S, 'B89', m89, idlers);
    if (ruin) mul(S, 'B82', 1 - ruin / 100, d82);
    if (x90) mul(S, 'B90', 1 + x90 / 100, x90);
    mulEvents(S, 'gdp');
    closeMul(S, I.gdp);
  }
  // B57 askere alinanlar (capanin ustunde)
  if (S.recruits) for (const i of WORK_I) if (has(N[i])) { open(S, N[i]); mul(S, 'B57', factorOf(B.B57, S.recruits), S.drafted); closeMul(S, i); }

  // B14 olcek, ticaret
  const sOn = has(gdp) && AN[I.gdp] > 0;
  const s = sOn ? scaleOf((gdp * grow) / AN[I.gdp], env.price) : 1;
  flow.sOn = sOn;
  flow.tb = S.tb;
  const grown = S.tb ? (env.price * flow.rise) / S.tb : 1; // GSYIH'si girilmemis ulkenin ticareti de fiyatlari ve buyumeyi izler
  flow.plant = plant;
  flow.gdpMul = grow * plant; // yeni tesisin kasaya payi zaten netinde: gelir ve ticaret olcegine girmez
  flow.facOn = S.ripe && has(S.fac0) && AN[I.gdp] > 0;
  flow.facFloor = flow.facOn ? (S.fac0 * AN[I.gdp]) / 1200 : 0;
  if (sOn) { flow.ancGdp = AN[I.gdp] / grow; flow.gdpFac = gdp - env.gdpBase; } else miss(S, 'B14');
  if (dep === null) { miss(S, 'B3'); miss(S, 'B4'); miss(S, 'B5'); }
  // SPEC-v41: liman, yaptirim ve anlasma carpanlari (ithalatin sabit fiyatli tutarina da girer: buyume, enflasyon ve kitlik bunu okur)
  const x59 = S.gate ? total(S, B.B59) : NaN;
  const m59 = x59 ? factorOf(B.B59, x59) : 1; // 0 ve NaN: 1
  const m67 = env.cut || S.ancCut ? clamp((1 - (env.cut || 0)) / (1 - S.ancCut), B.B67.mul[0], B.B67.mul[1]) : 1;
  const m68 = env.gain || S.ancGain ? clamp((1 + (env.gain || 0)) / (1 + S.ancGain), B.B68.mul[0], B.B68.mul[1]) : 1;
  S.cut = S.ripe && m67 < 1 ? (1 - m67) * 100 : 0;
  const m86 = S.ripe ? factorOf(B.B86, S.demand) : 1;
  const x87 = S.ripe ? lossOf(B.B87, total(S, B.B87)) : 0;
  const d87 = x87 < 0 ? many(S, 'B87', x87) : 0;
  const m87 = x87 < 0 ? factorOf(B.B87, x87) : 1;
  const tied = () => {
    if (m67 !== 1) mul(S, 'B67', m67, (1 - m67) * 100);
    if (m68 !== 1) mul(S, 'B68', m68, (m68 - 1) * 100);
  };
  const evEx = eventFactor(S, 'ex');
  const evIm = eventFactor(S, 'im');
  flow.impReal = N[I.imports] * (S.pin && S.pin[I.imports] ? 1 : m59 * m67 * m68 * evIm);
  let expReal = N[I.exports];
  const tau = N[I.tariff] - AN[I.tariff];
  const bar = S.ripe ? tau + Math.max(0, N[I.tariff] - Math.max(TARIFF_HIGH, AN[I.tariff])) : tau; // O12: yuksek gumruk
  if (has(N[I.exports])) {
    open(S, N[I.exports]);
    if (sOn) mul(S, 'B14', s, s);
    if (grown !== 1) mul(S, 'B92', grown, grown);
    if (dep !== null) mul(S, 'B4', factorOf(B.B4, dep), dep);
    const x28 = total(S, B.B28);
    mulCap(S, B.B28, x28);
    const x29 = total(S, B.B29);
    mulCap(S, B.B29, x29);
    // EK-20: artan gumruge karsi onlem iki kat (puan basina ihracatin %0,6'si); gumruk bedelsiz gelir olmasin
    const m47 = has(tau) ? factorOf(B.B47, S.ripe && tau > 0 ? 2 * tau : tau) : 1;
    if (has(tau)) mul(S, 'B47', m47, tau); else miss(S, 'B47');
    tied();
    if (m86 !== 1) mul(S, 'B86', m86, S.demand);
    if (m87 !== 1) mul(S, 'B87', m87, d87);
    mulEvents(S, 'ex');
    if (!(S.pin && S.pin[I.exports])) expReal *= evEx * m86 * m87 * m67 * m68 * (Number.isNaN(x28) ? 1 : factorOf(B.B28, x28)) * (Number.isNaN(x29) ? 1 : factorOf(B.B29, x29)) * m47;
    closeMul(S, I.exports);
  } else { miss(S, 'B4'); miss(S, 'B28'); miss(S, 'B29'); miss(S, 'B47'); }
  flow.expReal = expReal;
  const gapE = tradeGap(S, flow.expReal, I.exports);
  const gapM = tradeGap(S, flow.impReal, I.imports);
  N[I['x.imports']] = AN[I.imports] > 0 ? q((flow.impReal / AN[I.imports] - 1) * 100, 1e6) : NaN;
  flow.imp = null;
  if (has(N[I.imports])) {
    const base = N[I.imports];
    open(S, base);
    if (sOn) mul(S, 'B14', s, s);
    if (grown !== 1) mul(S, 'B92', grown, grown);
    let m = 1;
    if (dep !== null) { const f = factorOf(B.B5, dep); mul(S, 'B5', f, dep); m *= f; }
    if (has(tau)) { const f = S.ripe ? clamp(1 + B.B6.k * bar, 0.2, B.B6.mul[1]) : factorOf(B.B6, tau); mul(S, 'B6', f, tau); m *= f; } else miss(S, 'B6');
    if (m59 !== 1) mul(S, 'B59', m59, x59);
    tied();
    mulEvents(S, 'im');
    mulEvents(S, 'bill');
    m *= m59 * m67 * m68 * evIm * eventFactor(S, 'bill', true);
    closeMul(S, I.imports);
    const pinned = !!(S.pin && S.pin[I.imports]);
    flow.imp = { base, mul: pinned ? 1 : m, scaled: !pinned && (sOn || S.tb > 0) };
  } else { miss(S, 'B5'); miss(S, 'B6'); }

  // enflasyon
  const tax = N[I['x.tax']] - AN[I['x.tax']];
  const spend = N[I['x.spend']] - AN[I['x.spend']];
  const di = N[I.interestRate] - AN[I.interestRate];
  if (has(N[I.inflation])) {
    open(S);
    if (dep !== null) addCap(S, B.B3, dep);
    if (has(di)) { addCap(S, B.B8, di); addCap(S, B.B48, lossOf(B.B48, di)); } else { miss(S, 'B8'); miss(S, 'B48'); }
    if (has(rw)) addCap(S, B.B20, q((rw - 1) * 100, 1e9)); else miss(S, 'B20');
    addCap(S, B.B21, total(S, B.B21));
    if (has(gapM)) addCap(S, B.B42, gapM); else miss(S, 'B42');
    if (has(tau)) addCap(S, B.B46, tau); else miss(S, 'B46');
    if (S.war) addCap(S, B.B53, S.war);
    if (spend) addCap(S, B.B65, spend);
    if (late) add(S, 'B83', Math.min(DEFAULT.piMax, DEFAULT.pi + DEFAULT.piMonth * late), late);
    addEvents(S, 'pi');
    // enflasyon bandi savas yorgunlugunun payini okumaz: kurallar yorgunlugu kendi bandindan okur, ayni kayip iki kez sayilmasin
    const before = N[I.inflation];
    closeAdd(S, I.inflation, TARGET_CAPS['econ.inflation']);
    // sonmekte olan olayin 1 puanin altinda kalan payini da okumaz: bant sinirinda duran ulke (kirilgan devlet, %25) aylarca asagida kalmasin
    const fading = S.events.length ? S.events.reduce((n, e) => n + (e.pi || 0), 0) : 0;
    const aside = (S.war ? capAbs(B.B53.k * S.war, B.B53.cap) : 0) + (Math.abs(fading) < 1 ? fading : 0);
    S.piBand = aside && N[I.inflation] !== before ? q(before + capAbs(S.s - aside, TARGET_CAPS['econ.inflation']), 1e9) : N[I.inflation];
  } else for (const id of ['B3', 'B8', 'B48', 'B20', 'B21', 'B42', 'B46']) miss(S, id);

  // B84: borcun orani acilistakinden ne kadar yuksek (puan, GSYIH'nin bugunku carpaniyla)
  const gap = S.ripe && has(S.dq0) && env.debtRatio ? q(env.debtRatio / flow.gdpMul - S.dq0, 1e4) : 0;
  S.debtGap = Math.max(0, gap - DEBT_CALM) * (env.overLimit ? 2 : 1);

  // yabanci sahiplik
  if (has(N[I.foreignOwnership])) {
    open(S);
    addCap(S, B.B32, total(S, B.B32));
    if (S.war) addCap(S, B.B52, S.war);
    if (S.crisis) addCap(S, B.B55, S.crisis);
    if (tax) addCap(S, B.B62, tax);
    if (S.debtGap) add(S, 'B84', capAbs(B.B84.k * S.debtGap, B.B84.cap), gap);
    const x85 = S.ripe ? total(S, B.B85) : 0;
    if (x85) addCap(S, B.B85, x85);
    if (late) add(S, 'B83', DEFAULT.fo, late);
    addEvents(S, 'fo');
    closeAdd(S, I.foreignOwnership);
  } else miss(S, 'B32');

  // gecimlik tarim payi (puan farki; kisi sayilarinin yuvarlama gurultusu 0,01 puanin altinda kalir)
  N[I['x.subs']] = N[I.laborForce] > 0 ? q((N[I.subsistence] / N[I.laborForce]) * 100 - (AN[I.subsistence] / AN[I.laborForce]) * 100, 100) : NaN;

  // buyume
  const hasG = has(N[I.gdpGrowth]);
  let gSum = 0;
  if (hasG) {
    open(S);
    // O13: dusuk faizin payi ekonomi ona alistikca soner (S.ref); uc politikanin buyumeye katkisi birlikte en cok POLICY_GAIN
    const dr = S.ripe && has(S.ref) ? N[I.interestRate] - S.ref : di;
    const [v9, v61, v64] = [has(dr) ? capAbs(B.B9.k * dr, B.B9.cap) : 0, tax ? capAbs(B.B61.k * tax, B.B61.cap) : 0, spend ? capAbs(B.B64.k * spend, B.B64.cap) : 0];
    const win = Math.max(0, v9) + Math.max(0, v61) + Math.max(0, v64);
    const pain = v9 + v61 + v64 - win;
    const soft = S.ripe && win + pain > POLICY_GAIN ? (POLICY_GAIN - pain) / win : 1;
    const policy = (id, v, d) => add(S, id, v > 0 ? v * soft : v, d);
    if (has(di)) policy('B9', v9, di * dr > 0 ? di : dr); else miss(S, 'B9');
    if (has(N[I.inflation]) && has(AN[I.inflation])) {
      addCap(S, B.B10, h(N[I.inflation]) - h(AN[I.inflation]));
      const x91 = S.ripe ? Math.max(0, -N[I.inflation]) - Math.max(0, -AN[I.inflation]) : 0;
      if (x91) addCap(S, B.B91, x91);
    } else miss(S, 'B10');
    if (S.L[STAB] >= 0 && S.AL[STAB] >= 0 && !idle(S, STAB)) addCap(S, B.B11, S.L[STAB] - S.AL[STAB]); else miss(S, 'B11');
    if (S.L[CORR] >= 0 && S.AL[CORR] >= 0 && !idle(S, CORR)) addCap(S, B.B12, S.L[CORR] - S.AL[CORR]); else miss(S, 'B12');
    addCap(S, B.B22, total(S, B.B22));
    const x88 = S.ripe ? total(S, B.B88) : 0;
    if (x88) addCap(S, B.B88, x88);
    addCap(S, B.B23, total(S, B.B23));
    addCap(S, B.B24, total(S, B.B24));
    addCap(S, B.B25, total(S, B.B25));
    addCap(S, B.B26, total(S, B.B26));
    if (has(gapE)) addCap(S, B.B40, gapE); else miss(S, 'B40');
    if (has(gapM)) addCap(S, B.B41, lossOf(B.B41, gapM)); else miss(S, 'B41');
    if (has(N[I['x.cut']])) addCap(S, B.B49, N[I['x.cut']]); else miss(S, 'B49');
    if (S.war) addCap(S, B.B51, S.war);
    if (S.crisis) addCap(S, B.B54, S.crisis);
    if (S.recruits) add(S, 'B58', capAbs(B.B58.k * S.recruits, B.B58.cap), S.drafted);
    if (tax) policy('B61', v61, tax);
    if (spend) policy('B64', v64, spend);
    if (late) add(S, 'B83', DEFAULT.g, late);
    const x66 = S.gate ? lossOf(B.B66, total(S, B.B66)) : 0;
    if (x66) addCap(S, B.B66, x66);
    addEvents(S, 'g');
    gSum = closeAdd(S, I.gdpGrowth, TARGET_CAPS['econ.gdpGrowth']);
    // elle yazilan ve tesisten gelen buyume de issizligi oynatir; capasi yoksa yalniz bag paylari
    if (has(AN[I.gdpGrowth])) gSum = q(N[I.gdpGrowth] - AN[I.gdpGrowth], 1e9);
  } else for (const id of ['B9', 'B10', 'B11', 'B12', 'B22', 'B23', 'B24', 'B25', 'B26', 'B40', 'B41', 'B49']) miss(S, id);

  // istihdam: pay puan olarak bulunur, kisi sayisina is gucuyle cevrilir
  const popIdx = env.pop * people0;
  N[I['x.formal']] = formalGap(S, popIdx, 0);
  const lf = N[I.laborForce];
  const jobs = lf > 0 && (has(N[JOB_I[0]]) || has(N[JOB_I[1]]) || has(N[JOB_I[2]]));
  let d13 = capAbs(B.B13.k * gSum, B.B13.cap);
  let d27 = has(dm) ? clamp(capAbs(B.B27.k * dm, B.B27.cap), -JOBS_CAP - d13, JOBS_CAP - d13) : 0;
  // yikim, henuz calismayan multeci ve tesis paylari: [bag, kisi, surucu]
  const extra = [];
  let dx = 0;
  if (jobs && (ruin || idlers || x90)) for (const [id, v, d] of [['B82', ruin / 4, d82], ['B89', Math.min(B.B89.cap, B.B89.k * idlers), idlers], ['B90', -capAbs(B.B90.k * x90, B.B90.cap), x90]]) {
    const x = clamp(d13 + d27 + dx + v, -JOBS_CAP46, JOBS_CAP46) - (d13 + d27 + dx);
    if (!v || !x) continue;
    dx += x;
    extra.push([id, x, d]);
  }
  // EK-24: ise girenler issizlerden cikar: calisan is gucunu asmasin
  let [hired, fired] = [0, 0];
  const count = (x) => { if (x > 0) hired += x; else if (x < 0) fired += x; };
  count(d13);
  count(d27);
  for (const e of extra) count(e[1]);
  const free = S.ripe && jobs && has(N[I.unemployed]) ? (N[I.unemployed] / lf) * 100 : Infinity;
  if (hired + fired < -free) {
    const fit = (-free - hired) / fired;
    const cut = (x) => (x < 0 ? x * fit : x);
    d13 = cut(d13);
    d27 = cut(d27);
    for (const e of extra) e[1] = cut(e[1]);
    dx = extra.reduce((n, e) => n + e[1], 0);
  }
  for (const e of extra) e[1] = Math.round((lf * e[1]) / 100);
  if (jobs && (hasG || has(dm) || dx)) {
    const p13 = Math.round((lf * d13) / 100);
    const p27 = Math.round((lf * d27) / 100);
    N[I['x.formal']] = formalGap(S, popIdx, d13 + d27 + dx);
    for (const i of JOB_I) {
      if (!has(N[i])) continue;
      const rate = i === I.employmentRate;
      const sign = i === I.unemployed ? 1 : -1;
      open(S);
      if (hasG) add(S, 'B13', zero(rate ? sign * (p13 / lf) * 100 : sign * p13), d13);
      if (has(dm)) add(S, 'B27', zero(rate ? sign * (p27 / lf) * 100 : sign * p27), dm);
      for (const [id, p, d] of extra) add(S, id, zero(rate ? sign * (p / lf) * 100 : sign * p), d);
      closeAdd(S, i, Infinity, 0, rate ? 100 : lf, i === I.unemployed); // issiz is gucunu asamaz (SPEC-v40 E-18)
    }
  }
  if (!jobs || !hasG) miss(S, 'B13');
  if (!jobs || !has(dm)) miss(S, 'B27');

  // saglik ve nufus artisi
  if (has(N[I.infantMortality])) {
    open(S);
    addCap(S, B.B17, total(S, B.B17));
    addCap(S, B.B30, total(S, B.B30));
    closeAdd(S, I.infantMortality);
  } else { miss(S, 'B17'); miss(S, 'B30'); }
  if (has(N[I.lifeYears])) { open(S); addCap(S, B.B31, total(S, B.B31)); closeAdd(S, I.lifeYears); } else miss(S, 'B31');
  if (has(N[I.popGrowth])) { open(S); addCap(S, B.B33, total(S, B.B33)); closeAdd(S, I.popGrowth); } else miss(S, 'B33');

  // para akisi: B7, B37, B36, B38, B15, B16, B45
  flow.tau = has(tau) ? tau : null;
  if (flow.tau === null || !flow.imp) miss(S, 'B7');
  const x37 = total(S, B.B37);
  flow.incM = (Number.isNaN(x37) ? 1 : factorOf(B.B37, x37)) * (tax ? factorOf(B.B60, tax) : 1) * eventFactor(S, 'inc', true);
  const rd = q(N[I.dependents] / (AN[I.dependents] * env.pop), 1e4);
  // ani nufus degisiminin yarisi (lag), bakmakla yukumlu payinin nufustan ayrilan kismi k agirlikla
  let people = 1;
  if (rp > 0) people = 1 + B.B36.lag * (rp - 1) + (has(rd) ? B.B36.k * (rd - rp) : 0);
  else if (has(rd)) people = 1 - B.B36.k + B.B36.k * rd;
  else miss(S, 'B36');
  const x38 = total(S, B.B38);
  flow.expM = clamp(people, B.B36.mul[0], B.B36.mul[1]) * (Number.isNaN(x38) ? 1 : factorOf(B.B38, x38))
    * (spend ? factorOf(B.B63, spend) : 1) * (env.guests ? factorOf(B.B69, env.guests) : 1) * eventFactor(S, 'exp', true);
  // B56 ordu gideri: yillik GSYIH'nin payi (yuz binde bir duyarlikla: gunluk nufus yuvarlamasi kasayi oynatmasin), nufus endeksi 1 iken (nufusla birlikte kisi basi GSYIH degisir). GSYIH ya da nufus yoksa 0
  flow.bulk = S.inc && !has(gdp) ? (12 * (flow.bi || flow.be)) / S.inc : 0;
  flow.armyK = 0;
  if (S.army && N[I.population] > 0 && (has(gdp) || (flow.bulk && S.head))) {
    // SPEC-v46 1: capanin nufusuyla (gunluk oynamaz, yuvarlanmaz)
    flow.armyK = (S.up ? clamp(S.army / headsOf(S, env.pop), UP_ARMY[0], UP_ARMY[1]) : clamp(q((S.army * env.pop) / S.N0[I.population], 1e5), B.B56.range[0], B.B56.range[1])) / 12;
  }
  // SPEC-v49: GSYIH'si hic girilmemis ulkede ordu kisi basi oyun hesabiyla fiyatlanir (anc.hd); buyuklugu gelirden olculebiliyorsa ayni sinirla
  flow.armyH = 0;
  if (S.army && S.hd) {
    const most = flow.bulk ? UP_ARMY[1] * flow.bulk : Infinity;
    flow.armyH = clamp(S.army * S.hd, flow.bulk ? UP_ARMY[0] * flow.bulk : 0, most) / 12;
    flow.armyK = 0;
  }
  flow.finK = S.fin && (has(gdp) || flow.bulk) ? S.fin / 12 : 0;
  flow.owe = S.owe;
  const i = N[I.interestRate];
  flow.debtRate = has(i) || S.ownRate ? clamp(env.debtRate ?? i, B.B16.range[0], B.B16.range[1]) : 0;
  if (has(N[I.debt]) && (has(i) || S.ownRate)) flow.int = (N[I.debt] * flow.debtRate) / 1200;
  else { flow.int = 0; miss(S, 'B16'); }
  // eksi kasanin aylik faizi (bilesik yillik oran): politika faizi; borcunu odeyemeyen ulkede riskli faiz. Ikisi de bilinmiyorsa 0
  const pi = N[I.inflation];
  const rate = has(i) ? clamp(i, 0, 100) : 0;
  const known = has(i) || has(pi);
  flow.overRate = (1 + rate / 100) ** (1 / 12) - 1;
  flow.overRisk = known ? (1 + (Math.max(rate, has(pi) ? clamp(pi, 0, 1000) : 0) + B.B45.k) / 100) ** (1 / 12) - 1 : 0;
  if (!known) miss(S, 'B45');
  if (!flow.be) miss(S, 'B15');
}

// B90: tesislerin neti acilistakinden ne kadar cok (anc.gdp %'si; FAC_SHARE'i asan kismi yarim)
function facGain(S) {
  const top = Math.max(FAC_SHARE, S.fac0);
  return clamp(q((S.facNow > top ? (S.facNow + top) / 2 : S.facNow) - S.fac0, 1e6), -50, 50);
}

// Nufus endeksi 1 iken nufus: capa, yoksa bugunku nufustan
const headsOf = (S, pop) => (S.AN[I.population] > 0 ? S.AN[I.population] : S.N0[I.population] / pop);

// B40, B41, B42 surucusu: ihracatin ya da ithalatin capaya gore degisimi, acilis GSYIH'sinin yuzdesi; ya da NaN. Sabit fiyatli
// tutarlarla (olcek ve kur soku haric), bu yuzden fiyatlar ve sonen sok buyumeyi bu yoldan oynatmaz.
function tradeGap(S, real, i) {
  const { AN } = S;
  return AN[I.gdp] > 0 ? q(((real - AN[i]) / AN[I.gdp]) * 100, 1e6) : NaN;
}

// Kayitli istihdam orani (acilistaki is gucunun %'si; nufusla buyur) capaya gore farki, istihdam baglarinin puani (d) dahil. Calisan
// sayisindan ve elle yazilan orandan; ikisi de varsa capadan cok ayrilani (yeni dolan alan oteki farki silmesin). Payda bugunku is gucu
// degildir: is gucu artinca vergi geliri dusmesin. Sayimdan gelen fark 0,01 puana yuvarlanir (gunluk islemede kisi sayilarinin yuvarlama
// gurultusu altinda kalir), d puan olarak eklenir.
function formalGap(S, pop, d) {
  const { N, AN } = S;
  const a = q(((N[I.employed] / pop - AN[I.employed]) / AN[I.laborForce]) * 100, 100) - d;
  const b = S.drvRate ? NaN : q(N[I.employmentRate] - AN[I.employmentRate], 100) - d;
  return Number.isFinite(a) ? (Number.isFinite(b) && Math.abs(b) > Math.abs(a) ? b : a) : b;
}

// Issizlik orani ya da null
const jobless = (S) => (has(S.N[I.unemployed]) && S.N[I.laborForce] > 0 ? Math.min(100, (S.N[I.unemployed] / S.N[I.laborForce]) * 100) : null);

// Enflasyon bu banttan (> %10) baslayarak kasanin ve borc yukunun duzelmesi istikrara yaramaz (SPEC-v40 E-06, E-08): borc fiyatlarin altinda
// erirken duzelme gercek degildir. Dusus, eski derecesine donus ve oteki iyilesmeler surer.
const HOT_BAND = 1;
const melted = (r, t, d, v) => d.hot && v > 0 && r.i === STAB && (t.key === 'cash' || t.key === 'debt');
// Kaymanin alt siniri: istikrar odeyememede ve en ust savas yorgunlugunda birer basamak daha inebilir (SPEC-v46 O14)
const lowOf = (S, stab) => -(OFF_MAX + (stab ? S.deep : 0));
// Derece kuralinin hedef kaymasi; d: bant farklari ({ inf, un, cash, wage, debt }), why verilirse nedenler (toplamla ayni yone itenler)
// ona yazilir. Hedef derecesi yoksa null.
export function ruleTarget(S, r, d, why = null) {
  if (S.L[r.i] < 0) return null;
  const { terms } = r;
  let x = 0;
  let once = false; // birden cok buyuk tek sok da bir basamak sayilir
  for (let j = 0; j < terms.length; j++) {
    const t = terms[j];
    if (t.t === 5) { if (!once && bigShock(S, t)) { once = true; x += t.w; } continue; }
    const v = dev(S, t, d);
    if (!Number.isNaN(v) && !melted(r, t, d, v)) x += v;
  }
  if (why && x) for (const t of r.terms) { const v = t.t === 5 ? (bigShock(S, t) ? t.w : 0) : dev(S, t, d); if (Math.sign(v) === Math.sign(x) && !melted(r, t, d, v) && !why.includes(t.key)) why.push(t.key); }
  return zero(clamp(Math.trunc(x + Math.sign(x) * 1e-9), lowOf(S, r.i === STAB), OFF_MAX));
}
// Zaman katmani: verisi ya da capasi hic olmayan suruculer (deger uydurulmaz, NaN) her ay yeniden sorulmaz
// Ay ay degismeyen ve capasinda duran suruculer (politika, destek) ve hic sarsinti yasamamis kartin bantlari da.
const STILL_X = new Set(['x.tax', 'x.spend', 'x.sup', 'x.fall'].map((k) => I[k])); // yeni kurallarda (S.up) odeyememe harcamayi ay icinde oynatir
function liveTerms(S, card, events) {
  const shocks = isObj(card.shocks) ? card.shocks : {};
  const ok = (t) => {
    if (t.t === 0) return S.raw[t.i] !== MISSING && S.AL[t.i] >= 0;
    if (t.t === 1 || t.t === 2) return STILL_X.has(t.i) ? S.up || Math.abs(S.N0[t.i] - S.AN[t.i]) > 0 : t.i >= NUM_KEYS.length || (has(S.N0[t.i]) && has(S.AN[t.i]));
    if (t.t === 3) return has(S.M[t.i]) && has(S.AM[t.i]);
    if (t.t === 5) return S.gate;
    return t.key === 'unrest' ? events : (t.key !== 'war' && t.key !== 'crisis') || !!shocks[t.key];
  };
  return RULES.map((r) => {
    const a = r.terms.filter(ok);
    const bands = a.filter((t) => t.t === 4);
    return { stab: r.i === STAB, rest: a.filter((t) => t.t !== 4), stamp: -1, fixed: 0,
      at: bands.map((t) => GAP_KEYS.indexOf(t.key)), w: bands.map((t) => t.w) };
  });
}
// Hedef derecesi kartta olan kurallar (zaman katmani yalniz bunlari gezer)
export const liveRules = (S) => RULES.filter((r) => S.raw[r.i] !== MISSING);
// ruleTarget'in ayni hesabi. Bant disindaki suruculer yalniz motor yeniden calisinca (S.stamp) toplanir; ay ay degisen yalniz bantlardir
// (farklari S.D'de: liveGaps).
export function liveTarget(S, r) {
  const c = S.live[r.n];
  if (c.stamp !== S.stamp) {
    c.stamp = S.stamp;
    c.fixed = 0;
    let once = false;
    for (const t of c.rest) {
      if (t.t === 5) { if (!once && bigShock(S, t)) { once = true; c.fixed += t.w; } continue; }
      const v = dev(S, t, null);
      if (!Number.isNaN(v)) c.fixed += v;
    }
  }
  let x = c.fixed;
  for (let j = 0; j < c.at.length; j++) {
    const i = c.at[j];
    const v = S.D[i] * c.w[j];
    if (c.stab && v > 0 && S.hot && (i === GAP_CASH || i === GAP_DEBT)) continue; // melted
    x += v;
  }
  return zero(clamp(Math.trunc(x + Math.sign(x) * 1e-9), lowOf(S, c.stab), OFF_MAX));
}
const BAND_KEYS = Object.freeze(['inf', 'un', 'cash', 'wage', 'debt']);
const GAP_KEYS = Object.freeze([...BAND_KEYS, 'war', 'crisis', 'unrest', 'cut']);
const GAP_CASH = GAP_KEYS.indexOf('cash');
const GAP_DEBT = GAP_KEYS.indexOf('debt');
// SPEC-v43: kasasinin resmi degeri olmayan ulkede kasa bandinin capasi yok; yalniz borcunu odeyemez hale dusmek sayilir
const gapOf = (S, k, b) => (k === 'cash' ? cashOf(S, b) : bandGap(S.ancB[k], b));
const bandGap = (anc, b) => (b === null || num(anc) === null ? 0 : b - anc);
const cashOf = (S, b) => (b === null ? 0 : num(S.ancB.cash) !== null ? b - S.ancB.cash : S.noCash && b === 3 ? 1 : 0);
// SPEC-v47 B2: borcla tasiyan ulkede kasanin azalmasi degil borcun yuku sayilir; kasanin acilistakinden iyi olmasi (eksi fark) eskisi gibi. Borc bulamayan
// ve odeyemeyen ulkede kasa bandi yeniden islerlik kazanir
function cashGap(S, bands) {
  const gap = cashOf(S, bands.cash);
  if (bands.load === undefined) return gap;
  return S.shut || S.unpaid || bands.cash === 3 ? Math.max(bands.load, gap) : bands.load || Math.min(0, gap);
}
// Doner: bir fark oynadi mi (oynamadiysa ayni motor sonucunda hedefler de ayni kalir)
export function liveGaps(S, bands) {
  const { D } = S;
  let moved = false;
  const put = (i, x) => { if (D[i] !== x) { D[i] = x; moved = true; } };
  put(0, bandGap(S.ancB.inf, bands.inf));
  put(1, bandGap(S.ancB.un, bands.un));
  put(2, cashGap(S, bands));
  put(3, bandGap(S.ancB.wage, bands.wage));
  put(4, bandGap(S.ancB.debt, bands.debt));
  put(5, S.war ? upBand(S.war, BANDS.war) : 0);
  put(6, S.crisis ? upBand(S.crisis, BANDS.crisis) : 0);
  put(7, S.unrest ? upBand(S.unrest, BANDS.unrest) : 0);
  put(8, S.cut ? upBand(S.cut, BANDS.cut) : 0);
  const hot = bands.inf !== null && bands.inf >= HOT_BAND;
  if (S.hot !== hot) { S.hot = hot; moved = true; }
  return moved;
}
// Bantlarin capaya gore farki; verisi ya da capasi olmayan bant 0
export function bandGaps(S, bands) {
  const d = {};
  for (const k of BAND_KEYS) d[k] = k === 'cash' ? cashGap(S, bands) : gapOf(S, k, bands[k]);
  d.war = upBand(S.war, BANDS.war);
  d.crisis = upBand(S.crisis, BANDS.crisis);
  d.unrest = upBand(S.unrest, BANDS.unrest);
  d.cut = upBand(S.cut, BANDS.cut);
  d.hot = bands.inf !== null && bands.inf >= HOT_BAND;
  return d;
}
// B39'un hedefi (puan) ve bir ay sonraki degeri
export function slowNext(S, cur) {
  const x = total(S, B.B39);
  if (Number.isNaN(x)) return cur;
  const goal = capAbs(B.B39.k * x, B.B39.cap);
  const step = S.ripe ? SLOW_STEP46 : SLOW_STEP;
  return q(Math.abs(goal - cur) <= step ? goal : cur + Math.sign(goal - cur) * step, 1e6);
}
// Paranin enflasyon farkina ek aylik kaybi, % (SPEC-v46 O12; arti: deger kaybi): reel faizin acilistakinden farki, istikrarin dususu, odeyememe
// deeper: eksi kasanin o ay buyumesi (aylik gelir kati)
export function slipOf(S, deeper = 0) {
  if (!S.ripe) return 0;
  const real = S.N[I.interestRate] - S.N[I.inflation] - (S.AN[I.interestRate] - S.AN[I.inflation]);
  const fall = S.L[STAB] >= 0 && S.AL[STAB] >= 0 ? Math.max(0, S.AL[STAB] - S.L[STAB]) : 0;
  return q((has(real) ? clamp(-0.02 * real, -0.2, 0.2) : 0) + 0.1 * fall + clamp(DEFAULT.slipBy * deeper, 0, DEFAULT.slip), 1e6);
}
// Yuksek borc oraninin yeni borcun faizine ekledigi puan (B84)
export const riskOf = (S) => Math.min(8, 0.02 * S.debtGap);

const newFlow = () => ({ model: false, up: false, bi: 0, noInc: false, be: 0, facs: NONE, facSum: 0, facPos: 0, facOn: false, facFloor: 0,
  sOn: false, ancGdp: 0, gdpFac: 0, gdpMul: 1, tau: null, imp: null, expReal: NaN, impReal: NaN, int: 0, overRate: 0, overRisk: 0, incM: 1, expM: 1, armyK: 0, armyH: 0, tb: 0, finK: 0, owe: 1, debtRate: 0, bulk: 0, rise: 1 });
widen(newFlow());
// Aylik net tarifinin modele bagli olmayan kismi
function flowOf(card, ctx, model) {
  const flow = newFlow();
  flow.model = !!model;
  flow.up = upOpen(model);
  flow.bi = pos(card.baseIncome);
  flow.noInc = isObj(card.real) && !pos(card.baseIncome);
  flow.be = pos(card.baseExpense);
  flow.facs = facilityNetsOf(card, ctx);
  if (num(get(card, 'econ', 'gdp')) === null) flow.rise = riseOf(model);
  for (const f of flow.facs) { flow.facSum += f; if (f > 0) flow.facPos += f; }
  const land = flow.up && ctx.world ? ctx.world.land : null;
  if (land) flow.occ = { lost: clamp(num(land.lost) ?? 0, 0, 1), gain: pos(land.gain) };
  return flow;
}

// Zaman katmani (shared/econ-time.js): model acik kartin motoru bir kez kurulur, her ay basinda yeni kayma ve sokla yeniden calisir
// (dokumsuz). run(off, slow, dep, debtRate, more) -> { S, flow, growth, inflation, popGrowth (sayi ya da null), unemploymentRate, real (alim gucu,
// fiyat ve ucret endeksi haric) }. more (SPEC-v41): { dep0, war, crisis, guests, cut, gain, forces, coup, mix, debtRatio, overLimit } ya da null. moved(pop, idx): nufus goc
// yuzunden degisti (pop: bugunku nufus, idx: bugunku nufus endeksi).
export function simOf(card, ctx = {}) {
  const model = modelOf(card);
  if (!model) return null;
  ctx = withWorld(card, ctx);
  const derivedMap = deriveFields(card);
  const c1 = Object.keys(derivedMap).length ? withFields(card, derivedMap) : card;
  const { card: c2, explain } = applyEffects(c1, contribsOf(card, ctx));
  const S = engineOf(c1, c2, explain, derivedMap, model, ctx);
  S.live = liveTerms(S, card, !!(ctx.world && ctx.world.crises));
  const flow = flowOf(card, ctx, model);
  const gdpBase = num(get(c1, 'econ', 'gdp')) ?? 0;
  // fiyat, ucret ve GSYIH stoktur: gunluk aylik net flowParts ile hesaplanir, burada acilistaki degerleri yeter
  const env = { dep: null, price: 1, wage: 1, pop: popOf(model), slow: 0, gdpBase, debtRate: null, debtRatio: 0, overLimit: false };
  const val = (i) => (has(S.N[i]) ? S.N[i] : null);
  return {
    S,
    flow,
    gdpFac: (num(get(c2, 'econ', 'gdp')) ?? 0) - gdpBase, // tesis etkisinin GSYIH'ye kattigi
    moved(people, idx) {
      const was = S.N0[I.population];
      if (!(was > 0)) return;
      S.N0[I.population] = (people / idx) * env.pop;
      if (S.drvDep) S.N0[I.dependents] *= S.N0[I.population] / was; // kartta yoksa nufustan turetilir
    },
    // SPEC-v43 3: ay boyunca alinan borc ay basinda ic borca girer
    owe(n) {
      S.N0[I.debt] += n;
      flow.int += (n * flow.debtRate) / 1200;
    },
    run(off, slow, dep, debtRate = null, more = null) {
      setLevels(S, off, more ? more.forces : null, more ? more.coup : 0, more ? more.mix : null);
      env.dep0 = more ? more.dep0 : 0;
      env.war = more ? more.war : 0;
      env.crisis = more ? more.crisis : 0;
      env.guests = more ? more.guests : 0;
      env.cut = more ? more.cut : 0;
      env.gain = more ? more.gain : 0;
      env.debtRatio = more ? more.debtRatio : 0;
      env.overLimit = !!more && more.overLimit;
      env.debtRate = debtRate;
      env.slow = slow;
      env.dep = dep;
      runLinks(S, env, flow, false);
      S.stamp++;
      return { S, flow, growth: val(I.gdpGrowth), inflation: val(I.inflation), piBand: has(S.piBand) ? S.piBand : null, rate: val(I.interestRate), popGrowth: val(I.popGrowth), unemploymentRate: jobless(S),
        real: has(S.real) ? S.real : null, dep, pinnedWage: !!(S.pin && S.pin[has(S.N[I.avgWage]) ? I.avgWage : I.minWage]) };
    },
  };
}

// ---------------------------------------------------------------- econView

// card: hukumet karti (ham ya da redactGov kopyasi). ctx: { fx, gameDate, contribs?, facilityNets?, state? }.
//   world: shared/world-inputs.js W.of(sahip) (tesis etkileri ve netleri, isgal, ordu, ulkeler arasi baglar, alacaklar); verilmezse
//   ctx.state'ten kurulur. contribs ve facilityNets verilirse world'dekinin yerine gecer. brief: yalniz etkin degerler ve gostergeler
//   (why satirsiz, eq ve bantlar bos): dokumu gitmeyen izleyicinin kopyasi (shared/visibility.js).
// Doner: { card, why, calc, eq, eqWhy, bands, money: { monthly, parts, owed?: kasa bos, aylik acik borca girer (looseCash, carries) }, skip, derived, loans, dep, flow }
//   card    etkin kart; degisen bolumler kopyalanir, girdi degismez; degisen yoksa ayni nesne
//   why     { 'bolum.alan': { base, fac, links: [{ id, v, d }], cap?, off?, clip?, pinned?, held?, derived?, value } };
//           whySum(row) === value (derecede basamak sirasi). d: linkPhrase'in ikinci girdisi
//   skip    { Bn: 'noData' } (model acikken surucu ya da hedef sayi olarak yoksa; deger uydurulmaz)
export function econView(card, ctx = {}) {
  const c = withWorld(card, ctx);
  const world = c.world || null;
  const fx = c.fx;
  const date = c.gameDate;
  if (!isObj(card)) return { card, why: {}, calc: {}, eq: {}, eqWhy: {}, bands: {}, money: { monthly: 0, parts: {} }, skip: {}, derived: [], loans: [], dep: null, flow: null };
  const model = modelOf(card);
  const why = {};

  // 1. turetilmis alanlar
  const derivedMap = deriveFields(card);
  const derived = Object.keys(derivedMap);
  const c1 = derived.length ? withFields(card, derivedMap) : card;

  // 2. tesis etkileri
  const { card: c2, explain } = applyEffects(c1, contribsOf(card, c));
  const gdpBase = num(get(c1, 'econ', 'gdp'));
  // motor girdisini burada kopyalar: asagida calisan kopya c1'in bolumlerine yazabilir
  const S = model ? engineOf(c1, c2, explain, derivedMap, model, c, SHARED) : null;

  // calisan kopya: yalniz yazilan bolum kopyalanir (withFields'in kopyaladigi kart ve bolumler zaten bu gorunumun)
  const owned = c1 !== card && c2 === c1;
  let out = c2;
  const copied = {};
  if (owned) for (const k of derived) copied[split(k)[0]] = true;
  const setF = (sec, key, v) => {
    if (out === c2 && !owned) out = { ...c2 };
    if (!copied[sec]) { out[sec] = { ...(isObj(out[sec]) ? out[sec] : {}) }; copied[sec] = true; }
    out[sec][key] = v;
  };
  const cv = (sec, key) => { const o = out[sec]; return o && typeof o === 'object' ? o[key] : undefined; };
  const rowOf = (k) => {
    if (why[k]) return why[k];
    const [sec, key] = split(k);
    const base = get(c1, sec, key);
    const value = get(out, sec, key);
    const e = explain[k];
    const r = { base, fac: 0, links: [], value };
    if (derivedMap[k] !== undefined) r.derived = true;
    if (typeof base === 'number' && typeof value === 'number') r.fac = value - base;
    else if (typeof base === 'string' && e && e.applied) {
      r.fac = Math.trunc(e.sum);
      const clip = levelIdx(value) - levelIdx(base) - r.fac;
      if (clip) r.clip = clip;
    }
    why[k] = r;
    return r;
  };
  for (const k of derived) rowOf(k);
  for (const k in explain) if (explain[k].applied) rowOf(k);

  // 3. derece kaymalari: etkin = kirp(taban + trunc(etki) + off, 0..5)
  if (model && isObj(model.off)) {
    for (const [k, o] of Object.entries(model.off)) {
      if (!Number.isInteger(o) || !o || Math.abs(o) > OFF_DEEP) continue;
      const [sec, key] = split(k);
      const bi = levelIdx(get(c1, sec, key));
      if (bi < 0) continue;
      const e = explain[k];
      const steps = e && e.applied ? Math.trunc(e.sum) : 0;
      const raw = bi + steps + o;
      const v = clamp(raw, 0, LEVEL_TOP);
      const r = rowOf(k);
      r.fac = steps;
      r.off = o;
      delete r.clip;
      if (v !== raw) r.clip = v - raw;
      r.value = LEVEL_KEYS[v];
      if (get(out, sec, key) !== r.value) setF(sec, key, r.value);
    }
  }

  // 4. borc kimlikleri (B1, B2): her zaman
  const C = cardCurrencyCode(card, fx);
  const loans = [];
  let fxi = 0;
  for (const x of Array.isArray(card.loans) ? card.loans : []) {
    if (!isObj(x) || !pos(x.amount) || typeof x.cur !== 'string') continue;
    const rate = num(x.rate) !== null ? clamp(x.rate, 0, 100) : 0;
    const local = C ? conv(x.amount, x.cur, C, fx) : null;
    const monthly = local === null ? null : conv((x.amount * rate) / 1200, x.cur, C, fx);
    loans.push({ k: x.k, cur: x.cur, amount: x.amount, rate, local, monthly, due: typeof x.due === 'string' ? x.due : null });
    if (monthly !== null) fxi += monthly;
  }

  // alacaklar (B70, SPEC-v41 5.4): oteki ulkelere verilen borcun faizi, kartin parasiyla; her zaman. Borclu tarafta kuru eksik kalem islenmez
  let lend = 0;
  for (const x of world ? world.lends : []) {
    if (x.idle) continue; // borclu odeyemiyor (SPEC-v46 Y9)
    const m = C && pos(x.loan.amount) ? conv((x.loan.amount * (num(x.loan.rate) !== null ? clamp(x.loan.rate, 0, 100) : 0)) / 1200, x.loan.cur, C, fx) : null;
    if (m !== null) lend += m;
  }

  // 5. anlik baglar (model acikken): motor calisir, dokum satirlari ve etkin degerler kopyaya yazilir
  const flow = flowOf(card, c, model);
  const price = priceOf(model);
  let dep = null;
  let shock = null;
  const impact = world && num(world.impact) !== null ? world.impact : 1;
  const war = model ? shockScore('war', shockNow(card, 'war', date), impact) : 0;
  const crisis = model ? shockScore('crisis', shockNow(card, 'crisis', date)) : 0;
  if (model) {
    // kur soku (B3-B5): kartin parasi kod ve kuru varsa (USD'de 0)
    if (C && (C === FX_BASE || perUsd(fx, C) !== null)) {
      shock = shockOf(fx, C);
      dep = depAtDay(shock, dayNum(date));
    }
    const coup = coupOf(card, crisis);
    setLevels(S, model.off, world && world.crises ? crisisForces(world.crises.list, dayNum(date)) : null, coup, model.mix ? crisisMix(model.mix, world && world.crises, dayNum(date), coup) : null);
    const brief = c.brief === true;
    runLinks(S, { dep, price, wage: wageOf(model), pop: popOf(model), slow: slowOf(model), gdpBase: gdpBase ?? 0, debtRate: debtRateOf(model),
      dep0: dep ? shockSize(shock) : 0, war, crisis, ...debtOf(get(c1, 'econ', 'debt'), localSum(loans), num(get(c2, 'econ', 'gdp')), get(c1, 'econ', 'debtLimit')), guests: impact > 0 ? guestShare(model, num(get(c1, 'econ', 'population'))) : 0, ...tradeOf(world) }, flow, !brief);
    // dokumsuz: bag payi alan (degeri degisen) alanlar dogrudan yazilir
    if (brief) for (const i of PIN_I) if (has(S.N[i]) && S.N[i] !== S.N0[i]) { const at = split(KEY_OF[i]); setF(at[0], at[1], S.N[i]); }
    // olaylarin gecici derece basamaklari: kirpilan kismi "Sınıra kırpıldı" satirinda
    for (const e of S.events) for (const k in e.levels) {
      const i = LI.get(k);
      if (!e.levels[k] || S.L[i] < 0 || S.blank[i]) continue;
      const [sec, key] = split(k);
      if (!brief) {
        const r = rowOf(k);
        r.links.push({ id: e.id, v: e.levels[k], d: e.d });
        r.value = LEVEL_KEYS[S.L[i]];
        delete r.clip;
        const clip = S.L[i] - whySum(r);
        if (clip) r.clip = clip;
      }
      setF(sec, key, LEVEL_KEYS[S.L[i]]);
    }
    for (const x of S.rec || NONE) {
      const k = KEY_OF[x.i];
      const r = rowOf(k);
      if (x.held) { r.pinned = true; r.held = x.held; continue; }
      r.links.push(...x.links.map((l) => (guessed(S, l.id) ? { ...l, blank: true } : l))); // calisan sayisi iki asamada pay alir (yas yapisi, sonra istihdam)
      if (x.cap) r.cap = x.cap;
      if (x.clip) r.clip = (r.clip || 0) + x.clip;
      r.value = x.value;
      const [sec, key] = split(k);
      setF(sec, key, x.value);
    }
  }
  const gdpEff = num(cv('econ', 'gdp'));

  // 6. aylik net, calc, bantlar, eq
  const E = isObj(out.econ) ? out.econ : {};
  const p = flowParts(flow, gdpBase, price, unpaidOf(model) ? 0 : fxi, {}, popOf(model), num(E.budget) ?? 0, lend, trendOf(model));
  const parts = { inc: p.inc, exp: p.exp, fac: p.fac, tar: p.tar, int: p.int, fxi: p.fxi };
  if (p.army) parts.army = p.army;
  if (p.occ) parts.occ = p.occ;
  if (p.lend) parts.lend = p.lend;
  if (p.fin) parts.fin = p.fin;
  if (p.fin && flow.owe < 1) parts.aid = p.fin * (1 - flow.owe); // fin'in dis destek olan kismi (ekran)
  const calc = {};
  if (war) calc.warFatigue = war;
  if (crisis) {
    calc.crisis = crisis;
    const { src } = shockEntry(card, 'crisis');
    if (src) calc.crisisSrc = src;
  }
  if (impact > 0 && guestsOf(model) >= 1) calc.guests = Math.round(guestsOf(model)); // SPEC-v41 5.4: barindirilan multeci (masa ve delegasyon)
  if (num(E.exports) !== null && num(E.imports) !== null) calc.tradeBalance = E.exports - E.imports;
  if (num(E.unemployed) !== null && num(E.laborForce) !== null && E.laborForce > 0) calc.unemploymentRate = Math.min(100, (E.unemployed / E.laborForce) * 100);
  const baseDebt = num(E.debt);
  const over = num(E.budget) !== null && E.budget < 0 ? -E.budget : 0; // eksi kasa borctur (B45)
  // bu ay alinan, ay basinda yazilacak borc (B81); ic borcu bilinmeyen ulkede komite basindan beri alinanin toplami (SPEC-v46 1)
  const raised = model && (baseDebt !== null || flow.up) && num(model.raised) > 0 ? model.raised : 0;
  let sum = (baseDebt ?? 0) + raised + over;
  let missing = 0;
  let foreign = 0;
  for (const l of loans) {
    if (l.local === null) { missing++; continue; }
    sum += l.local;
    if (l.cur !== C) foreign += l.local;
  }
  if (baseDebt !== null || loans.length || over || raised) {
    calc.totalDebt = sum;
    if (raised && baseDebt === null) calc.sinceStart = raised;
    if (over) calc.overdraft = over;
    if (missing) calc.debtMissing = missing;
    if (loans.length && sum > 0) calc.foreignShare = (foreign / sum) * 100;
    if (gdpEff !== null && gdpEff > 0) calc.debtRatio = (sum / gdpEff) * 100;
    if (pos(E.debtLimit)) calc.debtLimitUse = (sum / E.debtLimit) * 100;
  }
  const size = gdpEff === null && flow.bulk ? sizeOf(flow, price) : gdpEff; // SPEC-v48: GSYIH yoksa gelire gore
  const load = S ? loadGap(S, sum, size, flow.gdpMul) : null;
  if (loans.length || fxi) calc.extInterest = fxi;
  if (unpaidOf(model)) calc.unpaid = unpaidOf(model);
  if (load > 0.05) calc.debtLoad = load; // SPEC-v47 B2: alisilmis borcun ustu, GSYIH puani
  if (flow.armyH && p.army) calc.armyEst = flow.bi ? 'income' : flow.be ? 'expense' : 'cash'; // SPEC-v49: ordu satiri oyun hesabi (GSYIH girilmemis); neden bulundu
  if (load !== null && flow.bulk) calc.loadBy = flow.bi ? 'income' : 'expense'; // GSYIH girilmemis: yuk neye gore olculdu
  if (S && S.shut && !S.noCash) calc.noLender = true; // kasasi hic girilmemis ulkenin acigi yine borca yazilir (looseCash)
  if (model && p.int) calc.intInterest = p.int;
  if (model && over && cannotPay(E.budget, p.pay)) calc.defaultMonths = p.inc > 0 ? over / p.inc : DEFAULT_MONTHS; // borcunu odeyemiyor
  if (loans.length || fxi || model) {
    const own = S && baseDebt === null ? ownInterest(S, raised, load, size, flow.gdpMul, flow.debtRate) : 0;
    calc.interestMonthly = fxi + p.int + own;
    if (own) calc.sinceInterest = own;
    if (p.inc > 0) calc.interestToIncome = (calc.interestMonthly / p.inc) * 100;
  }
  // bu yil odenecek: yalniz anapara (SPEC-v40 D-04; faiz ayri satir). Kaleme bolunmemis borcun payi (renewThisYear) yenilenir, kasadan
  // dusmez (E-10); kalemlerin bu yilki vadesi kasadan duser
  if (num(E.debtDue) !== null || loans.length) {
    let due = num(E.debtDue) ?? 0;
    if (due > 0) calc.renewThisYear = due;
    const today = dayNum(date);
    if (today !== null) {
      for (const l of loans) {
        const dd = dayNum(l.due);
        if (l.local !== null && dd !== null && dd >= today && dd < today + 365) due += l.local;
      }
    }
    calc.dueThisYear = due;
  }
  const pop = num(E.population);
  if (gdpEff !== null && pop !== null && pop > 0) {
    calc.gdpPerCapita = gdpEff / pop;
    const usd = C ? conv(calc.gdpPerCapita, C, FX_BASE, fx) : null;
    if (usd !== null) calc.gdpPerCapitaUsd = usd;
  }
  if (num(E.interestRate) !== null && num(E.inflation) !== null) calc.realRate = E.interestRate - E.inflation;
  if (S && Number.isFinite(S.real)) calc.purchasingPower = S.real;

  const eq = {};
  const eqWhy = {};
  let bands = {};
  if (model && !c.brief) {
    bands = bandsOf({ inflation: has(S.piBand) ? S.piBand : null, unemploymentRate: calc.unemploymentRate, budget: E.budget, monthly: p.monthly, income: p.pay,
      wage: calc.purchasingPower, interestToIncome: calc.interestToIncome, calm: calmCash(S), load });
    const d = bandGaps(S, bands);
    for (const r of RULES) {
      if (S.blank[r.i]) continue; // ekranda bos derecenin ay basi hedefi yazilmaz
      const reasons = [];
      const e = ruleTarget(S, r, d, reasons);
      if (e === null) continue;
      eq[r.target] = e;
      if (e && reasons.length) eqWhy[r.target] = reasons; // hedef 0 iken neden yazilmaz: derece tabanina doner
      // ay basinda oynayacak derecenin de "Neden?" sayfasi olsun (hedef ve nedenler orada yazar)
      if (e !== (isObj(model.off) && Number.isInteger(model.off[r.target]) ? model.off[r.target] : 0)) rowOf(r.target);
    }
  }

  return {
    card: out, why, calc, eq, eqWhy, bands, money: { monthly: p.monthly, parts, ...(p.monthly < 0 && num(E.budget) <= 0 && (looseCash(card) || (S && carries(S) && !S.shut && !S.unpaid && calc.defaultMonths === undefined)) ? { owed: true } : {}) }, skip: S ? S.skip : {}, derived, loans, dep, flow,
  };
}

// Bagin kipirdayan suruculerinden biri kartta bos mu ("Neden?": başlangıcı bilinmiyor)
const guessed = (S, id) => LINK_BY_ID[id].from.some((k) => { const i = LI.get(k); return i !== undefined && S.blank[i] === 1 && !idle(S, i); });

// B84'un girdisi: ic borc ve dis kalemler (yerel), GSYIH'nin %'si; borc tavani asildi mi. Ay icinde birikenler (raised, eksi kasa) sayilmaz
export function debtOf(debt, loans, gdp, limit) {
  const sum = (num(debt) ?? 0) + loans;
  return { debtRatio: gdp > 0 && sum > 0 ? (sum / gdp) * 100 : 0, overLimit: pos(limit) > 0 && sum > limit };
}
const localSum = (loans) => loans.reduce((n, l) => n + (l.local ?? 0), 0);
// Sokun sonmemis boyu (%): tek buyuk sok kurali bunu okur
const shockSize = (s) => (s ? (1 - s.ref / s.p) * 100 : 0);
export const rawDepOf = (fx, code) => shockSize(shockOf(fx, code));
// Barinan multecilerin nufusa orani (%)
// Nufus endeksinden arinmis nufusa: ay icinde gun gun islemek ayni payi okusun
export const guestShare = (model, people) => (guestsOf(model) && people > 0 ? q(((guestsOf(model) * popOf(model)) / people) * 100, 1e3) : 0);
// Darbe girisiminin surdugu sarsinti (puan) ya da 0
export const coupOf = (card, score) => (score && (shockEntry(card, 'crisis') || {}).src === 'coup' ? score : 0);
export const tradeOf = (world) => (world && world.ties ? world.ties : { cut: 0, gain: 0 });

// ---------------------------------------------------------------- capa (4.2)

const ANC_ORDER = Object.freeze(['i', 'pi', 'tar', 'gdp', 'stab', 'cor', 'wage', 'exp', ...Object.keys(MODEL_SCALAR_ANCHORS), 'n', 'lv', 'lv1', 'm', 'b']);

// Olaysiz girdiler (SPEC-v42): capa ve taban suren olaylarin payini icermez, yoksa olay sonunce ulke eskisinden iyi bir dengeye otururdu. Odeyememe
// (Y9) ve dunya talebi (O15) de oyle: "Yeni denge"den sonra modelde kalirlar
export function calmCard(card) {
  if (modelOf(card) && (unpaidOf(card.model) || num(card.model.demand))) {
    const { unpaid: _u, demand: _d, ...model } = card.model; // eslint-disable-line no-unused-vars
    card = { ...card, model };
  }
  return coupOf(card, 1) ? { ...card, shocks: { ...card.shocks, crisis: { ...card.shocks.crisis, src: undefined } } } : card;
}
const calmWorld = (ctx) => (ctx.world && ctx.world.crises ? { ...ctx, world: { ...ctx.world, crises: null } } : ctx);
// SPEC-v46 1, 2: ordusuz ve isgalsiz girdiler: capa, acilis acigi ve taban birligin giderini ve isgalin kaybini icermez
const bareWorld = (ctx) => (ctx.world && num(ctx.world.army) !== null ? { ...ctx, world: { ...ctx.world, army: null, land: null } } : ctx);
// server/gov-real.js: kurulmus ulkeye oyun degeri de olaysiz ve isgalsiz halden (yoksa yeni borc isgalin kaybini kapatirdi)
export const calmCtx = (card, ctx) => { const c = calmWorld(withWorld(card, ctx)); return c.world && c.world.land ? { ...c, world: { ...c.world, land: null } } : c; };

// SPEC-v47 B3: dis destegin yillik GSYIH payi: masanin yazdigi, yoksa acilis aciginin AID_OVER'i asan kismi. Yalniz yeni kuralli kartta
export function aidOf(model) {
  if (!upOpen(model)) return 0;
  const fin = num(model.anc.fin) ?? 0;
  return num(model.anc.aid) ?? Math.max(0, fin - AID_OVER);
}
// Acilis acigini kapatan para: [yillik GSYIH payi, borca yazilan kismi (0-1)]
function openingFunds(anc, up) {
  const fin = num(anc.fin) ?? 0;
  if (!up || num(anc.aid) === null) return [fin, up && fin > AID_OVER ? AID_OVER / fin : 1];
  const own = Math.min(fin, AID_OVER);
  return [own + anc.aid, own + anc.aid > 0 ? own / (own + anc.aid) : 1];
}

// Aylik acigin yillik GSYIH payi ya da null (acik yok; GSYIH bilinmiyor, gelire gore de olculemiyor)
export function openingDeficit(view) {
  const gdp = num(get(view.card, 'econ', 'gdp')) ?? (view.flow && view.flow.bulk ? sizeOf(view.flow, 1) : null); // SPEC-v48: yalniz acilista, fiyat 1 iken
  const x = gdp > 0 && view.money.monthly < 0 ? Number(((-view.money.monthly * 12) / gdp).toPrecision(9)) : 0;
  return x > 0 ? Math.min(MODEL_V43_ANCHORS.fin[1], x) : null;
}

// Kamu gideri ulkenin acilistaki kisi basi buyumesini izler (SPEC-v43 3; SPEC-v46 Y2 arti yonde de): acilistaki gidis denge sayilir, hicbir olay
// yokken butce ne kendiliginden acilir ne kendiliginden duzelir. Sonradan olan fark (sok, politika) kasada kalir. Doner: yillik % ya da null
// Buyumesi bilinmeyen ulkenin geliri nufusla artmaz (motor 0 sayar): gideri de artmasin. up degilse (eski kural) boyle ulkede gidis yazilmaz
function openingTrend(growth, people, up = true) {
  const g = num(growth) ?? (up ? 0 : null);
  const x = g === null ? 0 : q((1 + g / 100) / (1 + (num(people) ?? 0) / 100) - 1, 1e8) * 100;
  return x ? clamp(Number(x.toPrecision(6)), ...MODEL_V43_ANCHORS.tr) : null;
}

// Model acilirken capalar: suruculerin o anki etkin degerleri (model kapali gorunum), enflasyon capasi model acikken etkin deger
// (sonmemis kur soku varsa payi gorunur, kalici B10 sifir kalir), bantlar acilis anindaki gorunumden. Verisi olmayan capa yazilmaz.
// SPEC-v43 3: gercek veriyle kurulan kartta fin 'open' ise acilistaki aylik acik yeni borcla kapanir (sayi: verilen pay); oteki uc capa
// verildigi gibi yazilir (shared/gov.js MODEL_V43_ANCHORS).
// SPEC-v46 0: yeni kart yeni kurallarla dogar (up 1, army 0): haritadaki ordusu gideriyle gelir. was: yeniden dengelenen ya da okunan kartin
// capasi (verilmezse kartin kendi modelinden); kapisi acilmamis eski kart v41 kuralinda kalir, acilmis kartin ordu tabani (army, mil) degismez.
// Doner: model nesnesi { v, since?, anc, price } (anahtar sirasi SPEC 2.4.3).
export function modelAnchors(card, ctx = {}, { fin = null, dr = null, tr = null, oil = null, aid = null, was = undefined } = {}) {
  if (!isObj(card)) return null;
  ctx = calmWorld(withWorld(card, ctx, [card.id]));
  const { model: old, ...plain } = calmCard(card);
  const held = was !== undefined ? was || {} : isObj(old) ? (isObj(old.anc) && old.anc) || {} : null;
  const known = ctx.world && num(ctx.world.army) !== null;
  const up = held ? held.up === 1 : !!known;
  const bare = up ? bareWorld(ctx) : ctx;
  const w0 = econView(plain, ctx);
  const v0 = w0.card;
  const E = isObj(v0.econ) ? v0.econ : {};
  const n = {};
  for (const [k, i] of ANC_NUM) {
    const x = num(get(v0, NUM_AT[i][0], NUM_AT[i][1]));
    if (x !== null && !(k === 'econ.employmentRate' && w0.derived.includes(k))) n[k] = x;
  }
  const lv = {};
  for (const [k, i] of ANC_LV) { const x = levelIdx(get(v0, LV_AT[i][0], LV_AT[i][1])); if (x >= 0) lv[k] = x; }
  const m = {};
  for (const l of LISTS) { const x = listMean(v0, l); if (has(x)) m[l.key] = x; }
  const still = up ? blankLevels(plain, contribsOf(plain, ctx)) : {};
  for (const [k] of ANC_LV) if (still[k] !== undefined) lv[k] = still[k];
  const stab = still['welfare.stability'] ?? levelIdx(get(v0, 'welfare', 'stability'));
  const trend = openingTrend(E.gdpGrowth, E.popGrowth, up);
  const cor = still['welfare.corruption'] ?? levelIdx(get(v0, 'welfare', 'corruption'));
  const all = {
    i: num(E.interestRate), tar: num(E.tariff), gdp: num(E.gdp) !== null && E.gdp > 0 ? E.gdp : null, stab: stab >= 0 ? stab : null,
    cor: cor >= 0 ? cor : null, wage: pos(E.avgWage) || pos(E.minWage) || null, exp: pos(card.baseExpense) || null, n, lv, m,
    // SPEC-v41: acilistaki ordu (giderin tabani onu icerir; 0 da yazilir), politika, hukumet destegi ve baglar denge sayilir
    army: up ? (held ? held.army : 0) : known ? ctx.world.army : null, up: up ? 1 : null, mil: up && held ? num(held.mil) : null, tax: polOf(card, 'tax'), spend: polOf(card, 'spend'), sup: govSupport(card),
    cut: tradeOf(ctx.world).cut || null, gain: tradeOf(ctx.world).gain || null, fin: num(fin), dr, tr: fin === 'open' || (up && !held) ? (up ? trend : Math.min(0, trend)) || null : tr, oil, aid: up ? aid : null, usd: up ? headAnchor({ ...plain, econ: E }, ctx.fx) : null,
    ruin: up ? 0 : null, ...(up && E.gdp > 0 ? { dq: tidy(debtOf(num(E.debt) ?? (isObj(old) ? old.raised : 0), localSum(w0.loans), E.gdp).debtRatio), fac: facShare(ctx, E.gdp) } : {}), // SPEC-v46 Y8, O12, O16
  };
  // SPEC-v48: GSYIH'si girilmemis ulkede alisilmis borc gelire gore
  const base = up && !(E.gdp > 0) ? baseOf(plain) : 0;
  if (base) all.inc = (held && num(held.inc)) || INC_SHARE;
  // SPEC-v49: yeni kart ticaretin endeksiyle ve birligin oyun hesabi fiyatiyla dogar; oyundaki kartta ilk ay basinda yazilir
  if (up && num(E.gdp) === null) {
    if (held ? num(held.tb) !== null : true) all.tb = 1;
    const head = held ? (num(held.hd) !== null ? { hd: held.hd, usd: num(held.usd) } : null) : armyHead({ ...plain, model: { v: MODEL_VERSION, anc: { army: 0, up: 1, ...(base ? { inc: all.inc } : {}) } } }, ctx.fx);
    if (head) { all.hd = head.hd; all.usd = head.usd ?? all.usd; }
  }
  // over: sonmemis sarsintinin (savas yorgunlugu, siyasi sarsinti) payini tasiyan capalar: enflasyon gibi ekrandaki deger denge sayilir,
  // yoksa ayni pay issizlige ve vergiye "Yeni denge"den sonra ikinci kez islerdi
  const build = (pi, b, over = {}) => {
    const a = {};
    const src = { ...all, n: { ...n, ...over }, pi, b };
    for (const k of ANC_ORDER) {
      const x = src[k];
      if (x === null || x === undefined || (isObj(x) && !Object.keys(x).length)) continue;
      a[k] = isObj(x) ? { ...x } : x;
    }
    const mo = { v: MODEL_VERSION };
    if (dayNum(ctx.gameDate) !== null) mo.since = ctx.gameDate;
    mo.anc = a;
    mo.price = 1;
    if (a.dq !== undefined) mo.debtRef = a.dq;
    else if (base) mo.debtRef = tidy(debtOf(num(E.debt) ?? (isObj(old) ? old.raised : 0), localSum(w0.loans), (12 * base) / a.inc).debtRatio);
    if (isObj(old) && Array.isArray(old.pin) && old.pin.length) mo.pin = [...old.pin]; // sabitlenmis alanin capasi ekrandaki degeridir
    return mo;
  };
  const v1 = econView({ ...plain, model: build(null, null) }, bare);
  const pi = num(get(v1.card, 'econ', 'inflation'));
  if (fin === 'open') all.fin = openingDeficit(v1);
  const over = {};
  const keep = (v, k, f) => { const x = num(get(v.card, 'econ', k)); if (x !== null && n[f] !== undefined && x !== n[f]) over[f] = x; };
  if (isObj(card.shocks)) keep(v1, 'foreignOwnership', 'econ.foreignOwnership');
  let v2 = econView({ ...plain, model: build(pi, null, over) }, bare);
  if (isObj(card.shocks)) keep(v2, 'gdpGrowth', 'econ.gdpGrowth');
  // bantlar: yeni kartta ordusuz denge, yeniden dengelenen kartta ekrandaki hal (ordunun yuku dahil)
  if (isObj(card.shocks) || (held && bare !== ctx)) v2 = econView({ ...plain, model: build(pi, null, over) }, held ? ctx : bare);
  const b = {};
  for (const k of BAND_KEYS) if (v2.bands[k] !== null && v2.bands[k] !== undefined) b[k] = v2.bands[k];
  // SPEC-v43: bir aylik gideri karsilamayan kasa baska bir olcekten kalmistir ya da yeni birikiyordur: kasasinin resmi degeri olmayan ulkedeki
  // kural (gapOf), istikrari yalniz odeyememe oynatir
  if (fin === 'open' && num(get(card, 'econ', 'budget')) !== null && card.econ.budget < v2.money.parts.inc - v2.money.monthly) delete b.cash;
  return build(pi, b, over);
}

// Acilan eski kartta yikimin, borcun ve tesislerin tabani ilk ay basinda, o ayin gorunumunden (shared/econ-time.js). Bilinmeyen deger yazilmaz
export function openingAnchors(anc, S, flow, { guests, debtRatio }) {
  const known = S.AN[I.gdp] > 0;
  return ordered({ ...anc, ruin: num(anc.ruin) ?? q(Math.min(100, S.loss + guests), 1e6),
    ...(known && num(anc.fac) === null ? { fac: S.facNow } : {}), ...(known && num(anc.dq) === null ? { dq: tidy(debtRatio / flow.gdpMul) } : {}) });
}
// Sahibi degisen tesis (toprak devri, shared/gov-share.js) yeni uretim ya da kayip sayilmaz. before null: yeni dogan devlet. old: verende tesis
// netinin acilistan beri var olan kismi (0-1, oldFac); oyunda kurulan tesisin GSYIH'ye katkisi verende kaybolmaz, tesisle birlikte alana gecer
// Ekrandaki GSYIH'nin, oyunda kurulan tesislerin katkisi (B90) haric kismi: toprakla yalniz bu bolunur, katki tesisle gider
export const landGdp = (v) => { const gdp = isObj(v.card.econ) ? num(v.card.econ.gdp) : null; return gdp === null ? undefined : gdp / ((v.flow && v.flow.plant) || 1); };
// Ulkenin topragina dusen para buyuklugu: GSYIH'si, girilmemisse gelirden olculeni (yalniz oran icindir, SPEC-v48); ikisi de yoksa null
// Olcusu henuz yazilmamis (bagli ekonomisi kapali) ulkede gelirin alisilmis payindan: birlesme ve devir GSYIH'si bilinen ulkeye bunu katar ("oyun hesabi")
export const landSize = (v) => landGdp(v) ?? (sizeIn(v) || (12 * (v.money.parts.inc || v.money.parts.exp || 0)) / INC_SHARE || null);
export const oldFac = (card, nets) => {
  const anc = modelOf(card) && isObj(card.model.anc) ? card.model.anc : {};
  const now = num(anc.fac) !== null && anc.gdp > 0 ? facShare({ facilityNets: nets }, anc.gdp) : 0;
  return now > 0 ? Math.min(1, anc.fac / now) : 1;
};
export function shiftFac(card, before, after, old = 1) {
  const anc = modelOf(card) && isObj(card.model.anc) ? card.model.anc : {};
  if (num(anc.fac) === null || !(anc.gdp > 0)) return card;
  const of = (nets) => facShare({ facilityNets: nets }, anc.gdp);
  const fac = q(before ? Math.max(0, anc.fac + (of(after) - of(before)) * old) : of(after) * old, 1e6);
  return fac === anc.fac ? card : { ...card, model: { ...card.model, anc: { ...anc, fac } } };
}

// Bos derecenin (K8) tesislerle birlikte basamagi, yalniz Orta'dan farkliysa: { 'bolum.alan': sira }
function blankLevels(card, contribs) {
  const out = {};
  for (const [k, e] of Object.entries(applyEffects(card, contribs).explain)) {
    if (!LI.has(k) || levelIdx(get(card, ...split(k))) >= 0) continue;
    const x = clamp(BLANK_LEVEL + Math.trunc(e.sum), 0, LEVEL_TOP);
    if (x !== BLANK_LEVEL) out[k] = x;
  }
  return out;
}
// 'bolum.alan' derecelerinin capasi ve kaymasi: bos derecede o anki basamak denge sayilir. levels: { anahtar: sira } (yoksa Orta)
function settleBlanks(model, keys, levels) {
  if (!keys.length) return model;
  const anc = { ...model.anc };
  const lv = { ...(isObj(anc.lv) ? anc.lv : {}) };
  const lv1 = { ...(isObj(anc.lv1) ? anc.lv1 : {}) };
  const off = { ...(isObj(model.off) ? model.off : {}) };
  for (const k of keys) {
    const [o, at] = k === 'welfare.stability' ? [anc, 'stab'] : k === 'welfare.corruption' ? [anc, 'cor'] : [lv, k];
    if (levels[k] === undefined || levels[k] === BLANK_LEVEL) delete o[at]; else o[at] = levels[k];
    delete lv1[k];
    delete off[k];
  }
  const put = (o, k, v) => { if (Object.keys(v).length) o[k] = v; else delete o[k]; };
  put(anc, 'lv', lv);
  put(anc, 'lv1', lv1);
  const out = { ...model, anc: ordered(anc) };
  put(out, 'off', off);
  return out;
}

// v41 oncesi kartin yeni baglari (zaman katmani, ilk tarih ilerlemesi): bugunku ordu tabandir, coktan capasindan ayrilmis dereceler bu
// baglar icin denge sayilir (anc.lv1). contribs: isgal ve abluka oncesi tesis etkileri (onlar yeni sarsintidir). world: worldInputs(...).of(ulke).
// SPEC-v46 0: ayni gun yeni kurallar da acilir (openUp). Doner: model
export function openGate(card, world, contribs = null, fx = null) {
  const model = gateOpen(modelOf(card)) ? modelOf(card) : openWar(card, world.army, contribs);
  return upOpen(model) ? model : openUp({ ...card, model }, world, fx);
}
function ordered(anc) {
  const out = {};
  for (const k of ANC_ORDER) if (anc[k] !== undefined) out[k] = anc[k];
  return out;
}
// SPEC-v48: yukun paydasini tasiyan capa (inc 0: yok)
export const withShare = (anc, inc) => ordered({ ...anc, inc: inc || undefined });
export const withHead = (anc, more) => ordered({ ...anc, ...more }); // SPEC-v49: tb, hd, usd
// O an ekranda duran ordu gideri ve askere alinan pay aynen kalir: yeni hesabin fazlasi "zaten butcede" sayilir (mil: gider, army: kadro). Oteki
// acilis tabanlari (anc.ruin, dq, fac) ilk ay basinda yazilir (openingAnchors): o kurallar o gunden isler
function openUp(card, world, fx) {
  const { model } = card;
  const { anc } = model;
  const men = world.army - anc.army;
  const impact = num(world.impact) ?? 1;
  const { card: eff } = applyEffects(card, world.contribs || null);
  const people = pos(get(eff, 'econ', 'population'));
  let heads = men * B.B56.k;
  if (people && impact > 0) {
    const share = clamp(q((men * impact * B.B56.k * popOf(model)) / people, 1e5), B.B56.range[0], B.B56.range[1]);
    heads = (share * (pos(isObj(anc.n) ? anc.n['econ.population'] : 0) || people / popOf(model))) / impact;
  }
  const mil = world.upkeep.army - heads;
  const usd = headAnchor(card, fx);
  const n = isObj(anc.n) ? anc.n : {};
  const tr = num(anc.tr) ?? openingTrend(n['econ.gdpGrowth'], get(card, 'econ', 'popGrowth'));
  const next = { ...model, anc: ordered({ ...anc, army: world.upkeep.recruits - men, up: 1, ...(mil ? { mil } : {}), ...(tr ? { tr } : {}), ...(usd ? { usd } : {}) }) };
  // bos dereceler bugunku halleriyle (tesis, isgal, suren olay) denge sayilir
  const blank = LV_KEYS.filter((k) => levelIdx(get(card, ...split(k))) < 0);
  const { card: c2, explain } = applyEffects(card, world.contribs || null);
  const S = engineOf(card, c2, explain, {}, settleBlanks(next, blank, {}), { world }, SHARED);
  const date = card.settledThrough;
  const crisis = shockScore('crisis', shockNow(card, 'crisis', date));
  setLevels(S, model.off, world.crises ? crisisForces(world.crises.list, dayNum(date)) : null, coupOf(card, crisis));
  return settleBlanks(next, blank, Object.fromEntries(blank.map((k) => [k, S.L[LI.get(k)]])));
}
function openWar(card, army, contribs) {
  const model = modelOf(card);
  const anc = isObj(model.anc) ? model.anc : {};
  const { explain } = applyEffects(card, contribs);
  const lv1 = {};
  for (const k of MODEL_GATE_LEVELS) {
    const bi = levelIdx(get(card, ...split(k)));
    if (bi < 0 || !isObj(anc.lv) || !Number.isInteger(anc.lv[k])) continue;
    const e = explain[k];
    const x = clamp(bi + (e && e.applied ? Math.trunc(e.sum) : 0) + (isObj(model.off) && Number.isInteger(model.off[k]) ? model.off[k] : 0), 0, LEVEL_TOP);
    if (x !== anc.lv[k]) lv1[k] = x;
  }
  return { ...model, anc: ordered({ ...anc, army, ...(Object.keys(lv1).length ? { lv1 } : {}) }) };
}

const polOf = (card, k) => (isObj(card.policy) && num(card.policy[k]) ? card.policy[k] : null);
const COUNT_KEYS = new Set(['econ.unemployed', 'econ.employed', 'econ.laborForce', 'econ.subsistence', 'econ.dependents']);
// Kalici bag paylari (gecici kur soku haric) olmadan ekrandaki degeri veren taban. r: why satiri.
function baseWithout(key, r) {
  const temp = r.links.filter((l) => LINK_BY_ID[l.id].temporary);
  const mulTemp = temp.filter((l) => LINK_BY_ID[l.id].mul);
  let nb;
  if (mulTemp.length) {
    let m = 1;
    for (const l of mulTemp) m *= mulFactor(l.id, l.d);
    nb = r.value / m - r.fac;
  } else {
    const ts = temp.reduce((n, l) => n + l.v, 0);
    const cap = TARGET_CAPS[key];
    nb = r.value - r.fac - (cap !== undefined ? capAbs(ts, cap) : ts);
  }
  return COUNT_KEYS.has(key) ? Math.max(0, Math.round(nb)) : nb;
}

// SPEC-v43 3: bu ay alinip henuz ic borca yazilmamis borc borca katilir (kartlar paylasilirken ya da birlesirken kaybolmasin)
export function foldRaised(card) {
  const model = modelOf(card);
  if (!model || !(num(model.raised) > 0) || num(get(card, 'econ', 'debt')) === null) return card;
  const { raised, ...rest } = model;
  return { ...card, econ: { ...card.econ, debt: Math.round(card.econ.debt + raised) }, model: rest };
}
// Borc yuku (calc.debtLoad) ayni kalsin diye alisilmis borcun orani, iki gorunumun borc oraninin farki kadar oynar
export function keepLoad(card, was, now) {
  const { model } = card;
  if (!isObj(model) || typeof model.debtRef !== 'number') return card;
  const ratio = (v) => (v.flow.bulk ? ((v.calc.totalDebt || 0) / sizeOf(v.flow, priceOf(model))) * 100 : (v.calc.debtRatio || 0) * v.flow.gdpMul);
  return { ...card, model: { ...model, debtRef: Math.round(Math.max(0, Math.min(1e5, model.debtRef + ratio(now) - ratio(was))) * 1e6) / 1e6 } };
}
// SPEC-v46 1 (K4): kasasi bos ulkenin bir kerelik gideri (takviye, afet) borca yazilir; ay basinda alinan borcla birlikte ic borca girer
export const oweMore = (card, n) => ({ ...card, model: { ...card.model, raised: tidy((num(card.model.raised) ?? 0) + n) } });
// Ic borcu bilinmeyen ulkede baslangictan beri alinan borc toprakla GSYIH'ye gore bolunur (rest, part: ayrilan iki kart; money false: kur yok, para gecmez) ve alan ulkeye eklenir:
// birlesmek ya da bolunmek borcu silmez, cogaltmaz
export function splitRaised(card, rest, part, money) {
  const n = num(card.model && card.model.raised);
  if (!n) return;
  // GSYIH'si girilmemis ulkede gelire, geliri ve gideri de yoksa nufusa gore
  const by = [(c) => pos(get(c, 'econ', 'gdp')), baseOf, (c) => pos(get(c, 'econ', 'population'))].find((w) => w(card)) || (() => 0);
  const [a, b] = [rest, part].map(by);
  const gone = money && b ? Math.round((n * b) / (a + b)) : 0;
  for (const [c, x] of [[rest, n - gone], [part, gone]]) { c.model = { ...c.model, raised: x }; if (!x) delete c.model.raised; }
}
export function takeRaised(card, from, factor) {
  const n = factor === null ? null : num(from.model && from.model.raised);
  if (!n) return card;
  if (modelOf(card)) return oweMore(card, n * factor);
  return { ...card, econ: { ...card.econ, debt: Math.round((num(card.econ && card.econ.debt) ?? 0) + n * factor) } }; // bagli ekonomisi kapali ulkede ic borca
}
// "Kapat" (4.2): bag paylari kalkar, gecen zaman kalmaya devam eder. GSYIH, nufus, kasa ve borc karta zaten bugunku tutarla yazilir; taban gelir,
// gider, ucretler ve dis ticaret acilis gununun fiyatiyla durur: burada bugunun fiyatina gecer (SPEC-v49 E-1; yoksa GSYIH iki yilin enflasyonunu
// tasirken gelir acilis gunune donerdi). Sabitlenmis alanda endeks zaten yoktur
export function closeModel(card) {
  if (!modelOf(card)) return card;
  const { model, ...next } = foldRaised(card);
  const k = timeFactors(card);
  for (const [key, f] of [['baseIncome', k.inc], ['baseExpense', k.exp]]) if (f !== 1 && pos(card[key])) next[key] = tidy(card[key] * f);
  const econ = {};
  for (const [key, f] of [['avgWage', k.wage], ['minWage', k.wage], ['exports', k.trade], ['imports', k.trade]]) {
    if (f !== 1 && pos(get(card, 'econ', key)) && !(Array.isArray(model.pin) && model.pin.includes(`econ.${key}`))) econ[key] = tidy(card.econ[key] * f);
  }
  return Object.keys(econ).length ? { ...next, econ: { ...next.econ, ...econ } } : next;
}
// Iki ulkenin borclanma paylari birlesince: fin GSYIH ile, borc faizinin farki borcla agirlikli. a, b: { model, gdp, debt, i } (ayni parayla);
// sonuc a'nin capasina yazilir: { fin, dr, tr, oil, aid } (bilinmeyen null)
export function mixDeficit(a, b) {
  const of = (x, k) => (x.model && isObj(x.model.anc) && num(x.model.anc[k])) || 0;
  const own = (x) => x.model && isObj(x.model.anc) && num(x.model.anc.dr) !== null;
  const [ga, gb] = [pos(a.gdp), pos(b.gdp)];
  const mean = (k) => (ga + gb > 0 ? Number(((of(a, k) * ga + of(b, k) * gb) / (ga + gb)).toPrecision(9)) : of(a, k)) || null;
  const aided = [a, b].some((x) => x.model && isObj(x.model.anc) && num(x.model.anc.aid) !== null);
  const flat = { fin: mean('fin'), tr: mean('tr'), oil: mean('oil'), aid: aided && ga + gb > 0 ? Number(((aidOf(a.model) * ga + aidOf(b.model) * gb) / (ga + gb)).toPrecision(9)) : null };
  const [da, db] = [pos(a.debt), pos(b.debt)];
  const i = a.model && isObj(a.model.anc) ? num(a.model.anc.i) : null;
  if (!own(a) && !own(b)) return { ...flat, dr: null };
  if (i === null || da + db === 0) return { ...flat, dr: own(a) ? a.model.anc.dr : null };
  return { ...flat, dr: clamp(tidy(i + (debtSpread(a.model) * da + debtSpread(b.model) * db) / (da + db)), 0, 100) };
}

// "Yeni denge" (4.2): ekrandaki bag paylari ve kaymalar tabana yazilir (tesis etkisi tabanda kalmaz: o her gosterimde eklenir), aylik
// net de ayni kalir: olcek, vergi toplama ve gumruk payi baseIncome'a, fiyat, nufus ve risk payi baseExpense'e katilir. Endeksler 1
// olur, off ve slow silinir, capalar guncele cekilir. pin, since ve last kalir. Model kapali kart aynen doner.
export function rebaseCard(card, ctx = {}) {
  const model = modelOf(card);
  if (!model) return card;
  const full = withWorld(card, ctx);
  ctx = calmWorld(full);
  // SPEC-v46 1: yeni kurallari acik kartta ordunun payi tabana katilmaz, ayri satirda kalir
  const v = econView(calmCard(card), upOpen(model) ? bareWorld(ctx) : ctx);
  const hit = ctx !== full || coupOf(card, 1) > 0;
  const next = { ...card };
  const later = {}; // suren olaylarin kaydirdigi dereceler: tabana yazilmaz, olay sonunce geri gelir
  const copied = new Set();
  for (const [k, r] of Object.entries(v.why)) {
    if (r.derived || r.pinned) continue;
    const [sec, key] = split(k);
    const base = get(card, sec, key);
    let nb;
    if (typeof base === 'string') {
      const bi = levelIdx(base);
      if (bi < 0 || !r.off) continue;
      const eq = v.eq[k] || 0;
      const off = !hit ? r.off : r.off > 0 ? clamp(eq, 0, r.off) : clamp(eq, r.off, 0);
      if (off !== r.off) later[k] = r.off - off;
      if (!off) continue;
      nb = LEVEL_KEYS[clamp(bi + off, 0, LEVEL_TOP)];
    } else if (typeof base === 'number') {
      if (!r.links.length && !r.cap) continue;
      // gecici kur soku (B3-B5) tabana yazilmaz: komite geneli referansla sonmeye devam eder
      nb = baseWithout(k, r);
      if (nb === base) continue;
    } else continue;
    if (!copied.has(sec)) { next[sec] = { ...card[sec] }; copied.add(sec); }
    next[sec][key] = nb;
  }
  const { inc, tar } = v.money.parts;
  // v41 kartinda ordunun farki da tabana girer (capa bugunku ordu olur)
  const exp = Math.max(0, v.money.parts.exp + (v.money.parts.army || 0));
  if (inc + tar > 0 && (inc !== card.baseIncome || tar)) next.baseIncome = tidy(inc + tar);
  if (exp && exp !== card.baseExpense) next.baseExpense = tidy(exp);
  let { anc: was0 } = model;
  const { off: _off, slow: _slow, guests: _guests, anc: _anc, price: _price, wage: _wage, pop: _pop, trend: _trend, rise: _rise, ...keep } = model;
  next.model = { ...keep, price: 1 };
  if (num(was0.hd) !== null) was0 = { ...was0, hd: tidy((was0.hd * priceOf(model) * riseOf(model)) / popOf(model)) }; // endeksler 1'e doner, kisi basi tutar yerinde
  const anc0 = v.flow.bulk && was0.inc !== INC_SHARE ? { ...was0, inc: shareFor(baseOf(next), sizeOf(v.flow, priceOf(model)), was0.inc) } : was0;
  // SPEC-v43: yeni borcun payi ayni kalir; borcun faizi bugunku politika faizine gore ayni farkla
  const { fin = null, tr = null, oil = null, aid = null, dr: dr0 = null, i: i0 } = isObj(anc0) ? anc0 : {};
  const i1 = num(get(next, 'econ', 'interestRate'));
  const fresh = modelAnchors(next, ctx, { was: anc0, fin, tr, oil, aid, dr: dr0 === null || i1 === null || num(i0) === null ? dr0 : clamp(tidy(dr0 + i1 - i0), 0, 100) });
  const m = { v: MODEL_VERSION };
  if (model.since) m.since = model.since;
  m.anc = fresh.anc;
  // haritanin girdileri bilinmiyorsa eski ordu capasi kalir (acik baglar kapanmasin)
  if (num(m.anc.army) === null && gateOpen(model)) m.anc.army = model.anc.army;
  // SPEC-v46 1: aylar icinde kayan kisi basi GSYIH birligi yeniden fiyatlamaz; elle yazilip cok degisen deger fiyatlar
  if (num(m.anc.usd) && num(model.anc.usd) && Math.abs(Math.log(m.anc.usd / model.anc.usd)) < USD_DRIFT) m.anc.usd = model.anc.usd;
  else if (num(m.anc.inc) && num(model.anc.usd)) m.anc = ordered({ ...m.anc, usd: model.anc.usd }); // GSYIH'si silinmis ulkenin birligi bedelsiz kalmasin
  m.price = 1;
  if (Object.keys(later).length) m.off = later;
  if (Array.isArray(model.pin) && model.pin.length) m.pin = [...model.pin];
  // ic borcun ortalama faizi kalir (borc yenilenmedi): yeni capadan farkliysa yazilir
  const dr = debtRateOf(model);
  if (dr !== null && dr !== debtRateOf({ anc: m.anc }) && (num(m.anc.i) !== null || num(m.anc.dr) !== null)) m.debtRate = dr;
  if (num(model.raised)) m.raised = model.raised;
  for (const k of ['demand', 'flee', 'unpaid', 'shut']) if (num(model[k])) m[k] = model[k];
  if (model.mix) m.mix = model.mix; // SPEC-v50: olayin payi tabana yazilmadi, olay bitene dek surer
  if (num(fresh.debtRef) !== null) m.debtRef = fresh.debtRef;
  if (model.last) m.last = model.last;
  next.model = m;
  return next;
}

// Bagli ekonomi acikken karta yazilan yama (gov:update). Bos alanin ilk kez dolmasi ve listeye satir eklenip silinmesi sok degildir:
// yeni deger o an denge sayilir (capasi yazilir) ve ekranda yazildigi gibi gorunur (var olan kalici paylar tabandan dusulur). Dolu
// alanin degismesi capaya dokunmaz: sapma odur. old, card: ham kartlar (ikisinde de model acik). Doner: kart (gerekmezse ayni nesne).
// imported: Excel'den gelen alanlar ('econ.population' gibi). Dosya ulkenin verisidir, sok degildir: dolu olsalar da yeni deger denge
// sayilir ve ekranda dosyadaki gibi gorunur. Dolu GSYIH'nin capasi kalir: gelir ve gider eskisi gibi yeni GSYIH ile olceklenir.
export function syncAnchors(old, card, ctx = {}, { imported = [] } = {}) {
  if (!modelOf(card) || !modelOf(old)) return card;
  ctx = calmWorld(withWorld(card, ctx));
  const fromFile = new Set(imported);
  // SPEC-v46 EK-24: yalniz calisan sayisi degisince fark issizlere gecer: kisiler kaybolmasin, is gucunu asmasin
  const [was0, now0] = [old, card].map((c) => (isObj(c.econ) ? c.econ : {}));
  if (upOpen(modelOf(card)) && !fromFile.has('econ.employed') && [was0.employed, now0.employed, now0.unemployed].every((x) => num(x) !== null)
    && was0.employed !== now0.employed && was0.unemployed === now0.unemployed) {
    const room = num(now0.laborForce) !== null ? Math.max(0, now0.laborForce - now0.employed) : Infinity;
    card = { ...card, econ: { ...now0, unemployed: Math.round(clamp(now0.unemployed + was0.employed - now0.employed, 0, room)) } };
  }
  // dosyadan gelen derece yazildigi gibi gorunsun: aylar icinde birikmis kaymasi silinir
  const off0 = modelOf(card).off;
  if (isObj(off0) && Object.keys(off0).some((k) => fromFile.has(k))) {
    const { off: _off, ...rest } = card.model;
    const off = Object.fromEntries(Object.entries(off0).filter(([k]) => !fromFile.has(k)));
    card = { ...card, model: Object.keys(off).length ? { ...rest, off } : rest };
  }
  let model = modelOf(card);
  const isVal = (v) => num(v) !== null || levelIdx(v) >= 0;
  // SPEC-v46 K8: silinen derece o an denge sayilir; ilk kez dolan derecede tesislerin acilistan beri getirdigi fark kalir (baska sayi sicramaz)
  const blank = (c, k) => levelIdx(get(c, ...split(k))) < 0;
  const changed0 = upOpen(model) ? LV_KEYS.filter((k) => blank(old, k) !== blank(card, k)) : [];
  const drift = new Map();
  if (changed0.length) {
    const [was, now] = [blankLevels(old, contribsOf(old, ctx)), blankLevels(card, contribsOf(card, ctx))];
    const anchorOf = (k) => (k === 'welfare.stability' ? model.anc.stab : k === 'welfare.corruption' ? model.anc.cor : isObj(model.anc.lv) ? model.anc.lv[k] : undefined) ?? BLANK_LEVEL;
    for (const k of changed0) if (!blank(card, k)) drift.set(k, (was[k] ?? BLANK_LEVEL) - anchorOf(k));
    model = settleBlanks(model, changed0, now);
    card = { ...card, model };
  }
  const solved = new Set([...NUM_KEYS, ...LV_KEYS].filter((k) => { const [sec, key] = split(k); return isVal(get(card, sec, key)) && (fromFile.has(k) || !isVal(get(old, sec, key))); }));
  const filled = new Set([...solved].filter((k) => k !== 'econ.gdp' || !isVal(get(old, 'econ', 'gdp'))));
  const anc = isObj(model.anc) ? { ...model.anc } : {};
  const fresh = modelAnchors(card, ctx).anc;
  const popIdx = popOf(model);
  // ucret tabani endekssiz saklanir (ekrandaki = taban x ucret endeksi); sabitlenmis alanda ekrandaki taban demektir
  const wageIdx = (k) => (Array.isArray(model.pin) && model.pin.includes(k) ? 1 : wageOf(model));
  let changed = changed0.length > 0;
  let debtRef = null; // borc ya da GSYIH ilk kez doldu: alisilmis borc da o
  const set = (o, k, v) => { if (v !== undefined && o[k] !== v) { o[k] = v; changed = true; } };
  const FIELD_OF = { i: 'econ.interestRate', tar: 'econ.tariff', gdp: 'econ.gdp', stab: 'welfare.stability', cor: 'welfare.corruption', wage: 'econ.avgWage' };
  const level = (k, v) => (drift.has(k) && v !== undefined ? clamp(v - drift.get(k), 0, LEVEL_TOP) : v);
  for (const [k, field] of Object.entries(FIELD_OF)) if (anc[k] === undefined || filled.has(field)) {
    if (LI.has(field)) { if (!upOpen(model) || !blank(card, field)) set(anc, k, level(field, fresh[k])); continue; }
    // GSYIH capasi sabit fiyatlidir: olcek (B14) dolar dolmaz fiyat endeksine esit olur, gelir (GSYIH bosken fiyatlari izler) sicramaz
    set(anc, k, fresh[k] === undefined ? undefined : k === 'wage' ? tidy(fresh[k] / wageIdx(isVal(get(card, 'econ', 'avgWage')) ? field : 'econ.minWage')) : k === 'gdp' && priceOf(model) * riseOf(model) !== 1 ? tidy(fresh[k] / (priceOf(model) * riseOf(model))) : fresh[k]);
  }
  for (const sub of ['n', 'lv']) {
    const o = isObj(anc[sub]) ? { ...anc[sub] } : {};
    for (const [k, v] of Object.entries(fresh[sub] || {})) {
      if ((o[k] !== undefined && !filled.has(k)) || (sub === 'lv' && upOpen(model) && blank(card, k))) continue;
      const idx = COUNT_KEYS.has(k) || k === 'econ.population' ? popIdx : k === 'econ.minWage' ? wageIdx(k) : 1;
      set(o, k, idx !== 1 ? tidy(v / idx) : sub === 'lv' ? level(k, v) : v);
    }
    if (Object.keys(o).length) anc[sub] = o;
  }
  if (isObj(anc.lv1) && Object.keys(anc.lv1).some((k) => filled.has(k))) {
    const lv1 = Object.fromEntries(Object.entries(anc.lv1).filter(([k]) => !filled.has(k)));
    if (Object.keys(lv1).length) anc.lv1 = lv1; else delete anc.lv1;
    changed = true;
  }
  // taban giderin capasi yalniz alan ilk kez dolunca yazilir (eski kartta capa yoksa gider kesintisi bagi calismaz, SPEC-v40 E-06)
  if (pos(card.baseExpense) && !pos(old.baseExpense)) set(anc, 'exp', card.baseExpense);
  else if (fromFile.has('baseExpense') && num(anc.exp) !== null && pos(card.baseExpense)) set(anc, 'exp', tidy((anc.exp * card.baseExpense) / old.baseExpense)); // dosyanin gideri kesinti degildir
  // listeler: satir eklenir ya da silinirse capa ortak satirlarin farki ayni kalacak bicimde kayar
  const m = isObj(anc.m) ? { ...anc.m } : {};
  for (const l of LISTS) {
    const now = listMean(card, l);
    const ids = (c) => new Set((Array.isArray(c[l.at]) ? c[l.at] : []).filter((r) => isObj(r) && !(l.of(r) === null || l.of(r) < 0)).map(l.id));
    if (!has(now)) { if (m[l.key] !== undefined) { delete m[l.key]; changed = true; } continue; }
    const a = ids(old);
    const b = ids(card);
    const was = listMean(old, l);
    if (l.key === 'relations' && upOpen(old.model)) { // SPEC-v46 O1: yazilmayan iliski notr; capa, yazimin payi butun ulkelere bolunecek bicimde kayar
      const drift = (has(was) && m.relations !== undefined ? was - m.relations : 0) + relationShift(old, card, ctx.state);
      set(m, 'relations', q(clamp(now - drift, 0, 10), 1e6));
      continue;
    }
    if (m[l.key] === undefined || !has(was)) { set(m, l.key, now); continue; }
    if (a.size === b.size && [...b].every((x) => a.has(x))) continue;
    const common = listMean(card, l, a);
    const commonWas = listMean(old, l, b);
    const drift = was - m[l.key] + (has(common) && has(commonWas) ? common - commonWas : 0);
    set(m, l.key, q(clamp(now - drift, 0, 10), 1e6));
  }
  if (Object.keys(m).length) anc.m = m; else if (anc.m) { delete anc.m; changed = true; }
  if (anc.pi === undefined || filled.has('econ.inflation')) set(anc, 'pi', fresh.pi);
  if (upOpen(model) && (anc.usd === undefined || filled.has('econ.gdp') || filled.has('econ.population') || card.currency !== old.currency)) set(anc, 'usd', fresh.usd);
  // elle yazilan GSYIH birligin ucretini ve bakimini da o gun degistirir (SPEC-v46 1: etkin deger)
  else if (upOpen(model) && num(anc.usd) && pos(card.econ && card.econ.gdp) && card.econ.gdp !== old.econ.gdp) set(anc, 'usd', Number(((anc.usd * card.econ.gdp) / old.econ.gdp).toPrecision(12)));
  if (num(anc.dq) !== null && num(fresh.dq) !== null && (filled.has('econ.debt') || filled.has('econ.gdp'))) {
    set(anc, 'dq', tidy(fresh.dq / econView(card, ctx).flow.gdpMul));
    debtRef = anc.dq;
  }
  // hukumet destegi: ilk oran o an denge; sonradan eklenen, oranlanan ya da silinen parti satiri sok sayilmaz (var olan satirin orani ve
  // hukumete girip cikmasi sapmadir)
  const sup = govSupport(card);
  const supWas = govSupport(old);
  if (sup === null) { if (anc.sup !== undefined) { delete anc.sup; changed = true; } } else if (supWas === null || anc.sup === undefined) set(anc, 'sup', sup);
  else {
    const rows = (c) => new Map((Array.isArray(c.parties) ? c.parties : []).map((r, i) => [r.name || `#${i}`, r]).filter(([, r]) => num(r.support) !== null));
    const a = rows(old);
    const b = rows(card);
    let real = 0;
    for (const [k, r] of b) if (a.has(k)) real += (r.inGov ? r.support : 0) - (a.get(k).inGov ? a.get(k).support : 0);
    if (a.size !== b.size || [...b.keys()].some((k) => !a.has(k))) set(anc, 'sup', clamp(q(sup - real - (supWas - anc.sup), 10), 0, 100));
  }
  // ihracat ve ithalatin capasi sabit fiyatli tutardir (tradeGap): yeni dolan deger o an denge
  const trade = [['econ.exports', 'expReal'], ['econ.imports', 'impReal']].filter(([k]) => filled.has(k) || filled.has('econ.gdp'));
  const tradeAnchors = (x) => {
    if (!trade.length) return x;
    const { flow } = econView(x, ctx);
    const n = { ...x.model.anc.n };
    for (const [k, part] of trade) if (has(flow[part])) n[k] = tidy(flow[part]);
    return { ...x, model: { ...x.model, anc: { ...x.model.anc, n } } };
  };
  let next = changed ? { ...card, model: { ...model, ...(debtRef === null ? {} : { debtRef }), anc: ordered(anc) } } : card;
  // dis ticaret GSYIH bosken olceksiz duruyordu: olcek fiyat endeksiyle baslayinca ekrandaki tutar ayni kalsin diye taban boluneni alir
  const scale0 = !filled.has('econ.gdp') ? 1 : num(anc.tb) ?? priceOf(model) * riseOf(model); // SPEC-v49: ticareti zaten izleyen kartta yalniz baslangic endeksi
  if (scale0 !== 1) {
    const base = {};
    for (const k of ['econ.exports', 'econ.imports']) {
      const v = num(get(card, ...split(k)));
      if (v !== null && !filled.has(k) && !(Array.isArray(model.pin) && model.pin.includes(k))) base[k] = tidy(v / scale0);
    }
    if (Object.keys(base).length) next = withFields(next, base);
  }
  next = tradeAnchors(next);
  // yeni dolan hedef alan yazildigi gibi gorunsun. Birlikte dolan alanlar birbirini besleyebilir (asgari ucret -> ortalama ucret ->
  // enflasyon -> buyume): taban, degerler oturana kadar yeniden cozulur
  for (let pass = 0; solved.size && pass < 6; pass++) {
    const v = econView(next, ctx);
    const base = {};
    for (const k of solved) {
      const r = v.why[k];
      if (!r || r.derived || r.pinned || typeof r.base !== 'number' || !r.links.length) continue;
      const want = get(card, ...split(k));
      const perm = baseWithout(k, r); // kalici paylarla birlikte ekranda duran deger
      if (Math.abs(perm - want) <= 1e-9 * Math.max(1, Math.abs(want))) continue;
      const mulLink = r.links.some((l) => LINK_BY_ID[l.id].mul || l.id === 'B14' || l.id === 'B92');
      const nb = mulLink ? (perm ? (r.base * want) / perm : r.base) : r.base + want - perm;
      const x = COUNT_KEYS.has(k) ? Math.max(0, Math.round(nb)) : tidy(nb);
      if (x !== r.base) base[k] = x;
    }
    if (!Object.keys(base).length) break;
    next = tradeAnchors(withFields(next, base));
  }
  // bantlar: capasi olmayan bandin capasi bugunku banttir; dolan alanin (faiz, borc, is gucu) bandi sicratmasi sok sayilmaz, fark korunur
  const now = econView(next, ctx).bands;
  const bare = { ...card };
  for (const k of filled) { const [sec, key] = split(k); if (bare[sec] === card[sec]) bare[sec] = { ...card[sec] }; delete bare[sec][key]; }
  const was = filled.size ? econView(bare, ctx).bands : now;
  const old0 = isObj(model.anc) && isObj(model.anc.b) ? model.anc.b : {};
  const bn = {};
  const loose = looseCash(old) && get(old, 'econ', 'budget') === get(card, 'econ', 'budget');
  for (const k of BAND_KEYS) {
    if (k === 'cash' && loose) continue; // baska bir alan degisti: kasa hala girilmemis sayilir
    if (now[k] === null) { if (num(old0[k]) !== null) bn[k] = old0[k]; continue; }
    const gap = was[k] !== null && num(old0[k]) !== null ? was[k] - old0[k] : 0;
    bn[k] = now[k] === was[k] && num(old0[k]) !== null ? old0[k] : clamp(now[k] - gap, 0, MODEL_BANDS[k]);
  }
  if (BAND_KEYS.some((k) => bn[k] !== old0[k])) next = { ...next, model: { ...next.model, anc: ordered({ ...next.model.anc, b: bn }) } };
  return swapSize(old, next, ctx);
}
// Excel'den gelen aylik taban gelir ve gider bugunku tutardir (SPEC-v49 E-3): ekranda dosyadaki gibi gorunur, kartta acilis gununun fiyatiyla durur
export function syncImport(old, card, ctx, imported) {
  const first = syncAnchors(old, card, ctx, { imported });
  const flows = [['baseIncome', 'inc'], ['baseExpense', 'exp']].filter(([k]) => imported.includes(k) && pos(card[k]) && modelOf(card));
  if (!flows.length) return first;
  const { parts } = econView(first, ctx).money;
  const base = Object.fromEntries(flows.filter(([, p]) => parts[p] > 0).map(([k, p]) => [k, tidy((card[k] * first[k]) / parts[p])]));
  return syncAnchors(old, { ...card, ...base }, ctx, { imported });
}
// SPEC-v48: GSYIH silinince ya da ilk kez yazilinca, GSYIH'si girilmemis ulkede gelir, gider ya da ilk ic borc yazilinca borc yukunun paydasi degisir: ne gelir ne yuk sicrar.
// Silinen GSYIH'den yalniz gelirin ondaki payi (anc.inc) ve o gune dek buyumesi (rise) kalir
function swapSize(old, card, ctx) {
  const [was, now] = [old, card].map((c) => num(get(c, 'econ', 'gdp')) !== null);
  if ((was && now) || !upOpen(card.model) || !upOpen(old.model)) return card;
  const held = num(old.model.debtRef) !== null && (was || (num(old.model.anc.inc) !== null && baseOf(old) > 0)); // yuk olculuyordu
  const { rise: _r, debtRef, ...model } = card.model; // eslint-disable-line no-unused-vars
  const put = (m, anc, ref) => ({ ...card, model: { ...m, ...(ref === null || ref === undefined ? {} : { debtRef: ref }), anc: ordered(anc) } });
  if (was) {
    const base = baseOf(card);
    const { flow, card: shown } = econView(old, ctx);
    const price = priceOf(model);
    const rise = flow.sOn ? clamp(tidy((old.econ.gdp + flow.gdpFac) / flow.ancGdp / price), ...RISE) : 1;
    model.anc = { ...model.anc, tb: flow.sOn ? 1 : tidy(price * rise) }; // SPEC-v49: ihracat ve ithalat o gun yerinde kalir, sonra da ekonomiyi izler
    if (!base) return put({ ...model, ...(rise === 1 ? {} : { rise }) }, model.anc, debtRef);
    const inc = shareOf(baseOf(old) * price * rise, num(get(shown, 'econ', 'gdp')) / flow.gdpMul);
    const next = put({ ...model, ...(rise === 1 ? {} : { rise }) }, { ...model.anc, inc: inc === INC_SHARE ? inc : shareFor(base, (12 * baseOf(old)) / inc, inc) }, debtRef);
    return held ? keepLoad(next, econView(old, ctx), econView(next, ctx)) : next;
  }
  if (now) {
    const next = put(model, { ...model.anc, inc: undefined, tb: undefined, hd: undefined }, debtRef);
    return held ? keepLoad({ ...next, model: { ...next.model, debtRef: old.model.debtRef } }, econView(old, ctx), econView(next, ctx)) : next;
  }
  // gelir payi bilinmeyen ulkede gelir ya da gider degisince birligin fiyati da yeni gelirden (buyukluk onu izler)
  if (num(model.anc.hd) !== null && (num(model.anc.inc) ?? INC_SHARE) === INC_SHARE && baseOf(old) !== baseOf(card)) {
    const head = armyHead({ ...card, model: { ...card.model, anc: { ...model.anc, hd: undefined, usd: undefined } } }, ctx.fx);
    if (head) { model.anc = ordered({ ...model.anc, hd: head.hd, usd: head.usd ?? undefined }); card = { ...card, model: { ...card.model, anc: model.anc } }; }
  }
  if (num(model.anc.inc) === null) return card;
  const blankDebt = num(get(old, 'econ', 'debt')) === null && num(get(card, 'econ', 'debt')) !== null;
  if (!blankDebt && baseOf(old) === baseOf(card)) return card;
  if (!held) { const { debtRef: _b, ...rest } = card.model; return { ...card, model: rest }; } // eslint-disable-line no-unused-vars
  const { debt: _d, ...econ } = isObj(card.econ) ? card.econ : {}; // eslint-disable-line no-unused-vars
  const { inc } = model.anc;
  const next = inc === INC_SHARE ? card : { ...card, model: { ...card.model, anc: withShare(model.anc, shareFor(baseOf(card), (12 * baseOf(old)) / inc, inc)) } };
  return keepLoad(next, econView({ ...card, ...(blankDebt ? { econ } : {}), baseIncome: old.baseIncome, baseExpense: old.baseExpense }, ctx), econView(next, ctx));
}
