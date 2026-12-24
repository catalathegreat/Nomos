// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Ulke kurulumunun cekirdegi (docs/SPEC-v39.md 7.1, SPEC-v42.md 2).
// Saf modul: ekran (public/js/gov-model.js) ve sunucu (server/ops-gov-setup.js) ayni islevle kurar.
import { t } from './i18n.js';
import { GOV_LIMITS, isLevel } from './gov.js';

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const MONEY_MAX = GOV_LIMITS.money;

// Kart yokken Kriz Masasinin ilk ekrani uc adimli kurulumdur: para birimi, ulke tipi x buyukluk, ince ayar. Degerler oyun dengesi icin
// secilmis kurgusal baslangiclardir, hicbir gercek ulkenin verisi degildir; Kriz Masasi sonra Durum ekraninda eksi ve arti ile oynar.
// Tip x buyukluk yaklasik 60 alani tutarli doldurur (nufus, GSYIH = nufus x kisi basi USD x kur, taban gelir ve gider GSYIH payi, kasa,
// borc, ticaret, ucretler, is gucu, yas yapisi, enflasyon, faiz, gumruk, nufus artisi, saglik ve derece profilleri). Kur yoksa tutarlar
// USD olceginde. Yama bagli ekonomiyi de acar (model: { on: true }; tek geri al adimi). SPEC-v42: kurulum gov:setup'tan gecer (setupCard);
// ayni yama gov:update ile de kart dogurur (eski bicim: dovizli borc ve iliski satirlari yok).
const KIND = (key, icon, nameTr, nameEn, descTr, descEn, d) => Object.freeze({ key, icon, label: t(nameTr, nameEn), desc: t(descTr, descEn), d: Object.freeze(d) });
export const START_PROFILES = Object.freeze([
  KIND('rich', 'factory', 'Zengin sanayi ülkesi', 'Rich industrial country',
    'Dolu kasa, güçlü sanayi ve kurumlar, düşük enflasyon.', 'Full treasury, strong industry and institutions, low inflation.', {
      pc: 45000, growth: 2, inflation: 2.5, interest: 3, tariff: 3, popGrowth: 0.3, income: 0.35, expense: 0.92, months: 6,
      debt: 0.8, debtLimit: 1.2, exports: 0.3, imports: 0.28, unemp: 0.05, subs: 0.02, ages: [14, 64, 22], foreign: 15, urban: 85,
      literacy: 99, hours: 8, life: 81, doctors: 35, hospitals: 3, infant: 0.3,
      welfare: { stability: 'high', governmentControl: 'high', corruption: 'low', education: 'high', manufacturing: 'veryHigh', energyProduction: 'high', socialServices: 'high',
        landTransport: 'high', portAccess: 'high', rail: 'high', energyDistribution: 'veryHigh', water: 'veryHigh', mining: 'moderate', workingConditions: 'high',
        agriculture: 'high', judiciary: 'high', drugTrafficking: 'low', forcedLabour: 'none', humanTrafficking: 'low', communications: 'veryHigh', borderSecurity: 'high' },
      health: { malnutrition: 'low', sanitation: 'veryHigh', cleanWater: 'veryHigh', epidemicRisk: 'low', quarantine: 'high', housing: 'high', fireRisk: 'low',
        famineRisk: 'inadequate', childLabour: 'none' },
    }),
  KIND('middle', 'chart', 'Orta gelirli ülke', 'Middle-income country',
    'Dengeli bütçe, hızlı büyüme, orta düzeyde kurumlar ve yolsuzluk.', 'Balanced budget, fast growth, average institutions and corruption.', {
      pc: 8000, growth: 4, inflation: 8, interest: 10, tariff: 8, popGrowth: 1.2, income: 0.25, expense: 1, months: 4,
      debt: 0.5, debtLimit: 0.9, exports: 0.25, imports: 0.27, unemp: 0.1, subs: 0.1, ages: [25, 65, 10], foreign: 20, urban: 60,
      literacy: 90, hours: 9, life: 73, doctors: 15, hospitals: 1.5, infant: 1.5,
      welfare: { stability: 'moderate', governmentControl: 'moderate', corruption: 'moderate', education: 'moderate', manufacturing: 'moderate', energyProduction: 'moderate', socialServices: 'low',
        landTransport: 'moderate', portAccess: 'moderate', rail: 'low', energyDistribution: 'moderate', water: 'moderate', mining: 'moderate', workingConditions: 'moderate',
        agriculture: 'moderate', judiciary: 'moderate', drugTrafficking: 'moderate', forcedLabour: 'low', humanTrafficking: 'low', communications: 'moderate', borderSecurity: 'moderate' },
      health: { malnutrition: 'moderate', sanitation: 'moderate', cleanWater: 'high', epidemicRisk: 'moderate', quarantine: 'low', housing: 'moderate', fireRisk: 'moderate',
        famineRisk: 'low', childLabour: 'low' },
    }),
  KIND('fragile', 'alert', 'Kırılgan ülke', 'Fragile country',
    'Kasa eriyor, istikrar düşük, yolsuzluk yüksek: kriz çıkmaya hazır.', 'The treasury is draining, stability is low and corruption is high: a crisis is close.', {
      pc: 1000, growth: -1, inflation: 25, interest: 12, tariff: 15, popGrowth: 2.8, income: 0.15, expense: 4 / 3, months: 2,
      debt: 0.9, debtLimit: 1.1, exports: 0.2, imports: 0.3, unemp: 0.2, subs: 0.35, ages: [42, 55, 3], foreign: 35, urban: 35,
      literacy: 60, hours: 10, life: 61, doctors: 3, hospitals: 0.5, infant: 5,
      welfare: { stability: 'low', governmentControl: 'low', corruption: 'high', education: 'low', manufacturing: 'inadequate', energyProduction: 'low', socialServices: 'inadequate',
        landTransport: 'low', portAccess: 'low', rail: 'inadequate', energyDistribution: 'inadequate', water: 'low', mining: 'low', workingConditions: 'low',
        agriculture: 'low', judiciary: 'low', drugTrafficking: 'high', forcedLabour: 'moderate', humanTrafficking: 'high', communications: 'low', borderSecurity: 'low' },
      health: { malnutrition: 'high', sanitation: 'low', cleanWater: 'low', epidemicRisk: 'high', quarantine: 'inadequate', housing: 'low', fireRisk: 'high',
        famineRisk: 'high', childLabour: 'high' },
    }),
]);
export const SETUP_SIZES = Object.freeze([
  Object.freeze({ key: 's', pop: 5e6, label: t('Küçük', 'Small') }),
  Object.freeze({ key: 'm', pop: 30e6, label: t('Orta', 'Medium') }),
  Object.freeze({ key: 'l', pop: 120e6, label: t('Büyük', 'Large') }),
]);

export function startProfile(key) {
  return START_PROFILES.find((p) => p.key === key) || null;
}
export const setupSize = (key) => SETUP_SIZES.find((s) => s.key === key) || null;

// Para tutari 3 anlamli basamak (hazir degerlerin yuvarlamasi)
const sig3 = (v) => (v ? Number(v.toPrecision(3)) : 0);
// SPEC-v40 E-08: kurulumda profilinkinden farkli enflasyon secilince faiz de farkin bu kadari kadar yuksek ya da dusuk dogar
export const RATE_FOLLOW = 0.5;
const round1 = (v) => Math.round(v * 10) / 10;

// Kurulumun ince ayar gostergeleri (SPEC-v39 7.1 adim 3): GSYIH, enflasyon, issizlik orani, borc / GSYIH, istikrar, kasa
export const SETUP_TUNE = Object.freeze([
  Object.freeze({ key: 'gdp', label: t('GSYİH', 'GDP'), kind: 'money' }),
  Object.freeze({ key: 'inflation', label: t('Enflasyon', 'Inflation'), kind: 'pct', step: 0.5, big: 5, min: -100, max: 1000 }),
  Object.freeze({ key: 'unemp', label: t('İşsizlik oranı', 'Unemployment rate'), kind: 'pct', step: 1, big: 5, min: 0, max: 100 }),
  Object.freeze({ key: 'debtRatio', label: t('Borç / GSYİH', 'Debt / GDP'), kind: 'pct', step: 5, big: 25, min: 0, max: 1000 }),
  Object.freeze({ key: 'stability', label: t('İstikrar', 'Stability'), kind: 'level' }),
  Object.freeze({ key: 'budget', label: t('Kasa', 'Treasury'), kind: 'money' }),
]);

// Kurulum yamasi. kind: rich | middle | fragile (yoksa middle), size: s | m | l (yoksa m), currency: kod ('' para birimsiz), perUsd:
// kartin parasinin kuru (yoksa USD olceginde; usdScale), tune: ince ayar ({ gdp, inflation, unemp, debtRatio, stability, budget }), people:
// nufus (SPEC-v43: gercek ulkenin bos alanlari kendi nufusuyla dolar; verilirse size okunmaz).
// Doner: yeni yama (her cagrida yeni nesne) ya da null (bilinmeyen tip).
export function setupPatch({ kind = 'middle', size = 'm', currency = '', perUsd = null, tune = null, people = null } = {}) {
  const p = startProfile(kind || 'middle');
  const sz = setupSize(size || 'm');
  if (!p || !sz) return null;
  const d = p.d;
  const tn = isObj(tune) ? tune : {};
  const N = num(people) && people > 0 ? people : sz.pop;
  let rate = num(perUsd) && perUsd > 0 ? perUsd : 1;
  if (N * d.pc * rate * 2 >= MONEY_MAX) rate = 1; // kart sinirini asan buyukluk: USD olcegi
  const Y = num(tn.gdp) && tn.gdp > 0 && tn.gdp < MONEY_MAX ? tn.gdp : sig3(N * d.pc * rate);
  const income = sig3((Y * d.income) / 12);
  // Kart bagli ekonomiyle dogar: ic borc faizi aylik nete ayrica girer (4.5). Profilin gideri faizi de kapsar; taban gider faiz dusulerek
  // yazilir ("kasa dengede" denen ulkede kasa gercekten dengede baslar). Borc ince ayarla artarsa faizi nete yansir.
  const outlay = income * d.expense;
  const inflation = num(tn.inflation) ? tn.inflation : d.inflation;
  const rate0 = Math.min(100, Math.max(1, round1(d.interest + (inflation - d.inflation) * RATE_FOLLOW)));
  const interest = (sig3(Y * d.debt) * rate0) / 1200;
  const expense = Math.round(Math.max(income * 0.5, outlay - interest));
  const lf = Math.round(N * 0.5);
  const unempRate = num(tn.unemp) ? Math.min(100, Math.max(0, tn.unemp)) : d.unemp * 100;
  const unemployed = Math.round((lf * unempRate) / 100);
  const subsistence = Math.min(lf - unemployed, Math.round(lf * d.subs));
  const avgWage = sig3((Y / N / 12) * 0.8);
  const debtRatio = num(tn.debtRatio) ? Math.max(0, tn.debtRatio) : d.debt * 100;
  const econ = {
    budget: num(tn.budget) ? tn.budget : sig3(Math.max(outlay * d.months, 4 * (expense + interest - income))),
    gdp: Y, gdpGrowth: d.growth, inflation, interestRate: rate0,
    population: N, minWage: sig3(avgWage * 0.45), avgWage, exports: sig3(Y * d.exports), imports: sig3(Y * d.imports), tariff: d.tariff,
    debtLimit: sig3(Y * d.debtLimit), debt: sig3((Y * debtRatio) / 100), debtDue: sig3((Y * debtRatio) / 1000),
    laborForce: lf, employed: lf - unemployed - subsistence, unemployed, subsistence,
    foreignOwnership: d.foreign, popGrowth: d.popGrowth,
  };
  const patch = {};
  if (typeof currency === 'string' && currency) patch.currency = currency;
  patch.econ = econ;
  patch.welfare = { ...d.welfare, ...(isLevel(tn.stability) ? { stability: tn.stability } : {}), literacy: d.literacy, workHours: d.hours, urbanShare: d.urban };
  patch.health = { doctors: d.doctors, hospitals: d.hospitals, infantMortality: d.infant, lifeYears: d.life, ...d.health };
  patch.people = { age0to14: d.ages[0], age15to64: d.ages[1], age65plus: d.ages[2] };
  patch.baseIncome = income;
  patch.baseExpense = expense;
  patch.model = { on: true };
  return JSON.parse(JSON.stringify(patch));
}

// Kurulum yamasinin ince ayar gostergeleri (ekranda): { gdp, inflation, unemp, debtRatio, stability, budget }
export function setupView(patch) {
  if (!isObj(patch)) return null;
  const e = isObj(patch.econ) ? patch.econ : {};
  return {
    gdp: e.gdp, inflation: e.inflation, unemp: e.laborForce ? round1((e.unemployed / e.laborForce) * 100) : null,
    debtRatio: e.gdp ? round1((e.debt / e.gdp) * 100) : null, stability: patch.welfare && patch.welfare.stability, budget: e.budget,
  };
}

// Hazir baslangic karti (gov.profile.<p>): kurulumun 2. adiminda tip p, orta buyukluk (SPEC-v39 7.10). opts setupPatch'e gider.
export function profilePatch(key, opts = {}) {
  if (!startProfile(key)) return null;
  return setupPatch({ size: 'm', ...opts, kind: key });
}

// SPEC-v42 2.5: yeni ulkenin borcunun bir kismi tek dolar kalemidir: kur duserse borc yuku agirlasir. Zengin tipte kalem yok.
// Dolar borcu ulkenin enflasyonuyla erimez (kur enflasyon farkini izler). Kirilganda 0,6 ile sakin ulke 31. ayda borcunu odeyemez hale
// dusuyordu, 0,4 ile 36. ayda; 0,3 ile uc yil boyunca kalemsiz ulkeyle ayni derecelerde kalir.
export const DOLLAR_DEBT = Object.freeze({ middle: 0.4, fragile: 0.3 });
export const SETUP_LOAN_KEY = 'usd1';

// Kurulumun tam yamasi: setupPatch + dolar kalemi. Toplam borc (ic + kalemin yerel karsiligi) ve faizi degismez: kalemin faizi ic borcun
// faizidir. Parasi USD olan ya da kuru olmayan ulkede kalem yok.
export function setupCard(opts = {}) {
  const patch = setupPatch(opts);
  const share = DOLLAR_DEBT[opts.kind || 'middle'] || 0;
  const { currency, perUsd } = opts;
  if (!patch || !share || !currency || currency === 'USD' || !num(perUsd) || !(perUsd > 0) || !(patch.econ.debt > 0)) return patch;
  const amount = sig3((patch.econ.debt * share) / perUsd);
  const rest = Math.round(patch.econ.debt - amount * perUsd);
  if (!(amount > 0) || rest < 0) return patch;
  return { ...patch, econ: { ...patch.econ, debt: rest }, loans: [{ k: SETUP_LOAN_KEY, cur: 'USD', amount, rate: patch.econ.interestRate }] };
}
