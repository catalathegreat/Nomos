// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Gercek ulkelerin resmi verisi (docs/SPEC-v43.md 1, 2.3, 4.1).
// Kaynak: Dunya Bankasi, World Development Indicators ve Worldwide Governance Indicators, CC BY 4.0. Degerler pakete gomuludur
// (public/data/ulke-verisi.json, tools/ulke-verisi.mjs uretir); calisirken ag istegi yok. Saf modul: veri parametreyle gelir.
// Tahmin yok: resmi degeri olmayan alan bos kalir. "Oyun degeriyle doldur" secilirse bos alanlar hazir tipten gelir ve isaretlenir.
import { t } from './i18n.js';
import { LEVEL_KEYS, GOV_LIMITS, scoreStep } from './gov.js';
import { setupPatch, startProfile, DOLLAR_DEBT, SETUP_LOAN_KEY } from './gov-setup.js';

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const pos = (v) => num(v) && v > 0;

// ---------------------------------------------------------------- gostergeler

// Numara kalicidir (kartta real.f ucuncu deger): yeni gosterge sona eklenir, sira degismez
const ind = (code, tr, en) => Object.freeze({ code, label: t(tr, en) });
export const REAL_INDICATORS = Object.freeze([
  ind('NY.GDP.MKTP.CD', 'GSYİH (güncel ABD doları)', 'GDP (current US$)'),
  ind('NY.GDP.MKTP.KD.ZG', 'GSYİH büyümesi (yıllık %)', 'GDP growth (annual %)'),
  ind('FP.CPI.TOTL.ZG', 'Tüketici enflasyonu (yıllık %)', 'Inflation, consumer prices (annual %)'),
  ind('SP.POP.TOTL', 'Toplam nüfus', 'Population, total'),
  ind('SP.POP.GROW', 'Nüfus artışı (yıllık %)', 'Population growth (annual %)'),
  ind('NE.EXP.GNFS.CD', 'Mal ve hizmet ihracatı (güncel ABD doları)', 'Exports of goods and services (current US$)'),
  ind('NE.IMP.GNFS.CD', 'Mal ve hizmet ithalatı (güncel ABD doları)', 'Imports of goods and services (current US$)'),
  ind('TM.TAX.MRCH.WM.AR.ZS', 'Uygulanan ağırlıklı ortalama gümrük (%)', 'Tariff rate, applied, weighted mean, all products (%)'),
  ind('SL.TLF.TOTL.IN', 'Toplam iş gücü', 'Labor force, total'),
  ind('SL.UEM.TOTL.ZS', 'İşsizlik (iş gücünün %)', 'Unemployment (% of total labor force)'),
  ind('FR.INR.LEND', 'Kredi faizi (%)', 'Lending interest rate (%)'),
  ind('FR.INR.DPST', 'Mevduat faizi (%)', 'Deposit interest rate (%)'),
  ind('GC.REV.XGRT.GD.ZS', 'Kamu geliri, hibeler hariç (GSYİH %)', 'Revenue, excluding grants (% of GDP)'),
  ind('GC.XPN.TOTL.GD.ZS', 'Kamu gideri (GSYİH %)', 'Expense (% of GDP)'),
  ind('GC.XPN.INTP.ZS', 'Faiz ödemeleri (giderin %)', 'Interest payments (% of expense)'),
  ind('GC.DOD.TOTL.GD.ZS', 'Merkezi yönetim borcu (GSYİH %)', 'Central government debt, total (% of GDP)'),
  ind('DT.DOD.DPPG.CD', 'Kamu dış borcu (güncel ABD doları)', 'External debt stocks, public and publicly guaranteed (current US$)'),
  ind('SP.POP.0014.TO.ZS', '0-14 yaş (nüfusun %)', 'Population ages 0-14 (% of total)'),
  ind('SP.POP.1564.TO.ZS', '15-64 yaş (nüfusun %)', 'Population ages 15-64 (% of total)'),
  ind('SP.POP.65UP.TO.ZS', '65 yaş ve üstü (nüfusun %)', 'Population ages 65 and above (% of total)'),
  ind('SP.URB.TOTL.IN.ZS', 'Kentsel nüfus (nüfusun %)', 'Urban population (% of total)'),
  ind('SE.ADT.LITR.ZS', 'Yetişkin okuryazarlığı (%)', 'Literacy rate, adult total (%)'),
  ind('SP.DYN.LE00.IN', 'Doğuşta beklenen ömür (yıl)', 'Life expectancy at birth (years)'),
  ind('SP.DYN.IMRT.IN', 'Bebek ölümü (bin canlı doğumda)', 'Mortality rate, infant (per 1,000 live births)'),
  ind('SH.MED.PHYS.ZS', 'Doktor (bin kişiye)', 'Physicians (per 1,000 people)'),
  ind('GOV_WGI_PV.SC', 'Siyasi istikrar puanı (0-100)', 'Political stability, governance score (0-100)'),
  ind('GOV_WGI_CC.SC', 'Yolsuzluğun denetimi puanı (0-100)', 'Control of corruption, governance score (0-100)'),
  ind('GOV_WGI_RL.SC', 'Hukukun üstünlüğü puanı (0-100)', 'Rule of law, governance score (0-100)'),
  ind('GOV_WGI_GE.SC', 'Devletin etkinliği puanı (0-100)', 'Government effectiveness, governance score (0-100)'),
  ind('EG.ELC.ACCS.ZS', 'Elektriğe erişim (nüfusun %)', 'Access to electricity (% of population)'),
  ind('SH.H2O.SMDW.ZS', 'Güvenli içme suyu (nüfusun %)', 'Safely managed drinking water (% of population)'),
  ind('SH.H2O.BASW.ZS', 'Temel içme suyu (nüfusun %)', 'At least basic drinking water (% of population)'),
  ind('SH.STA.SMSS.ZS', 'Güvenli sanitasyon (nüfusun %)', 'Safely managed sanitation (% of population)'),
  ind('SH.STA.BASS.ZS', 'Temel sanitasyon (nüfusun %)', 'At least basic sanitation (% of population)'),
  ind('IT.NET.USER.ZS', 'İnternet kullananlar (nüfusun %)', 'Individuals using the Internet (% of population)'),
  ind('SN.ITK.DEFC.ZS', 'Yetersiz beslenme (nüfusun %)', 'Prevalence of undernourishment (% of population)'),
  // petrol soku: ureticiyi alicidan ayirir
  ind('NY.GDP.PETR.RT.ZS', 'Petrol geliri (GSYİH %)', 'Oil rents (% of GDP)'),
  ind('NY.GDP.NGAS.RT.ZS', 'Doğal gaz geliri (GSYİH %)', 'Natural gas rents (% of GDP)'),
  ind('EG.IMP.CONS.ZS', 'Net enerji ithalatı (tüketimin %)', 'Energy imports, net (% of energy use)'),
  ind('MS.MIL.XPND.GD.ZS', 'Askerî harcama (GSYİH %)', 'Military expenditure (% of GDP)'), // SPEC-v46 O6: yalniz bilgi satiri
]);
const NO = new Map(REAL_INDICATORS.map((x, i) => [x.code, i]));

// ---------------------------------------------------------------- veri dosyasinin okunmasi

// Ulkenin satiri ya da null (Tayvan, Vatikan, devlet ogesi ve tartismali bolgeler: resmi veri yok).
// { id, set (verinin alindigi gun), group (gelir grubu), get(kod) -> [deger, yil, gosterge no] | null }
export function realRow(data, id) {
  const raw = isObj(data) && isObj(data.ulkeler) && Object.hasOwn(data.ulkeler, id) ? data.ulkeler[id] : null;
  if (!Array.isArray(raw)) return null;
  return {
    id, set: data.alindi, group: raw[0],
    get(code) { const no = NO.get(code); const x = raw[no + 1]; return Array.isArray(x) ? [x[0], x[1], no] : null; },
  };
}
// Kurulum karosu: { population: [kisi, yil], gdp: [USD, yil] | null, group }
export function realSummary(row) {
  return row ? { population: row.get('SP.POP.TOTL'), gdp: row.get('NY.GDP.MKTP.CD'), group: row.group } : null;
}
// Bos alanlarin doldugu hazir tip: Dunya Bankasi gelir grubundan
export const groupKind = (group) => (group === 'HIC' ? 'rich' : group === 'LIC' ? 'fragile' : 'middle');

// ---------------------------------------------------------------- cevirme (SPEC-v43 1.3)

const sig = (v, n) => (v ? Number(v.toPrecision(n)) : 0);
const at = (v, d) => Math.round(v * 10 ** d) / 10 ** d;
const steps = (limits) => (v) => limits.filter((x) => v >= x).length;
// Yonetisim puani alti esit dilim (scoreStep, shared/gov.js); erisim oranlari; FAO aclik haritasinin siniflari (kaynak %2,5'in altini 2,5 yazar)
export { scoreStep };
export const accessStep = steps([20, 40, 60, 80, 95]);
export const hungerStep = (v) => (v <= 2.5 ? 0 : steps([0, 5, 15, 25, 35])(v));
const level = (fn) => (v) => LEVEL_KEYS[fn(v)];
const same = (v) => v;

// Alan -> [gostergeler (ilk dolu olan), ceviri]. Para alanlari ayrica kurla carpilir
const FIELDS = Object.freeze({
  'econ.gdpGrowth': [['NY.GDP.MKTP.KD.ZG'], (v) => at(v, 1)],
  'econ.inflation': [['FP.CPI.TOTL.ZG'], (v) => at(v, 1)],
  'econ.interestRate': [['FR.INR.LEND', 'FR.INR.DPST'], (v) => at(v, 1)],
  'econ.population': [['SP.POP.TOTL'], same],
  'econ.tariff': [['TM.TAX.MRCH.WM.AR.ZS'], (v) => at(v, 1)],
  'econ.laborForce': [['SL.TLF.TOTL.IN'], same],
  'econ.popGrowth': [['SP.POP.GROW'], (v) => at(v, 2)],
  'welfare.energyDistribution': [['EG.ELC.ACCS.ZS'], level(accessStep)],
  'welfare.judiciary': [['GOV_WGI_RL.SC'], level(scoreStep)],
  'welfare.corruption': [['GOV_WGI_CC.SC'], (v) => LEVEL_KEYS[LEVEL_KEYS.length - 1 - scoreStep(v)]],
  'welfare.communications': [['IT.NET.USER.ZS'], level(accessStep)],
  'welfare.governmentControl': [['GOV_WGI_GE.SC'], level(scoreStep)],
  'welfare.stability': [['GOV_WGI_PV.SC'], level(scoreStep)],
  'welfare.literacy': [['SE.ADT.LITR.ZS'], (v) => at(v, 1)],
  'welfare.urbanShare': [['SP.URB.TOTL.IN.ZS'], (v) => at(v, 1)],
  'health.doctors': [['SH.MED.PHYS.ZS'], (v) => at(v * 10, 1)],
  'health.infantMortality': [['SP.DYN.IMRT.IN'], (v) => at(v / 10, 2)],
  'health.sanitation': [['SH.STA.SMSS.ZS', 'SH.STA.BASS.ZS'], level(accessStep)],
  'health.cleanWater': [['SH.H2O.SMDW.ZS', 'SH.H2O.BASW.ZS'], level(accessStep)],
  'health.malnutrition': [['SN.ITK.DEFC.ZS'], level(hungerStep)],
  'health.lifeYears': [['SP.DYN.LE00.IN'], (v) => at(v, 1)],
});
// Bagli ekonomi kapatilip yeniden acilan gercek ulkenin capalari (shared/econ-link.js modelAnchors secenekleri), kaynak kaydindan: acik yine yeni
// borcla kapanir, borc kendi ortalama faiziyle doner (yoksa ulke kendiliginden odeyemez hale duserdi). Resmi kaynagi olmayan kartta undefined
export function realOpening(card) {
  if (!isObj(card) || !isObj(card.real)) return undefined;
  const f = Object.fromEntries(Object.entries(card.real.f || {}).map(([k, x]) => [k, x[0]]));
  const debt = num(f['econ.debt']) ? Math.max(f['econ.debt'], pos(f['econ.gdp']) ? ((f.loans || 0) / f['econ.gdp']) * 100 : 0) : null;
  return { fin: 'open', dr: debt === null ? null : debt > 0 ? Math.min(100, at(((f.baseExpense || 0) * (f.debtRate || 0)) / debt, 2)) : 0, oil: at((f.oil || 0) + (f.gas || 0), 1) || null };
}
// Ham degerin oyundaki acilis karsiligi (ekranin "Başlangıç: Orta" satiri); para ve pay alanlarinda undefined
export const startValue = (key, raw) => (Object.hasOwn(FIELDS, key) ? FIELDS[key][1](raw) : undefined);
// Tek tek oyun degeri istenebilen mansetler (gov:setup fill listesi): kadrani bos kalan alanlar
export const FILL_ONE = Object.freeze(['econ.budget', 'welfare.stability', 'econ.gdp', 'econ.inflation', 'baseIncome', 'baseExpense']);
// SPEC-v46 1 (K4): "Yalnız kasa ve bütçe": paranin sonucu olsun diye yeni ulkede de istenebilen liste
export const FILL_CASH = Object.freeze(['econ.budget', 'baseIncome', 'baseExpense']);
// whole (composeReal fill: true sonucu) icinden yalniz istenen bos alanlar karta gecer; kaynagi "oyun değeri". charged: motor borcun
// faizini ayrica isler; degilse (borc ya da faizi bilinmiyor) faiz giderin icinde kalir
export function takeFill(card, whole, keys, charged) {
  const filled = keys.filter((k) => whole.filled.includes(k));
  const was = isObj(card.real) && Array.isArray(card.real.fill) ? card.real.fill : [];
  const next = { ...card, real: { ...whole.card.real, fill: [...new Set([...was, ...filled])] } };
  for (const k of filled) {
    const [s, a] = k.split('.');
    if (a) next[s] = { ...(isObj(next[s]) ? next[s] : {}), [a]: whole.card[s][a] };
    else next[s] = whole.card[s] + (s === 'baseExpense' && !charged ? Math.round(whole.interest) : 0);
  }
  // GSYIH'si bilinmeyen ulkede (Kuzey Kore, Eritre, Guney Sudan) acilistaki acik borcla kapanamaz (B81 GSYIH payidir): oyun degeri denk butcedir
  if (filled.includes('baseExpense') && pos(next.baseIncome) && !pos(isObj(next.econ) ? next.econ.gdp : 0)) next.baseExpense = Math.min(next.baseExpense, next.baseIncome);
  if (!next.real.fill.length) delete next.real.fill;
  return { card: next, filled };
}
const MONEY_FIELDS = Object.freeze({ 'econ.gdp': 'NY.GDP.MKTP.CD', 'econ.exports': 'NE.EXP.GNFS.CD', 'econ.imports': 'NE.IMP.GNFS.CD' });

// Resmi degerler oyunun alanlarina cevrilmis hali. perUsd: kartin parasinin kuru.
// { fields: { 'bolum.alan': deger }, f: { 'bolum.alan': [ham, yil, no] }, income, outlay (faiz dahil aylik gider), interest (aylik), debtTotal,
//   loan (USD), oil: net enerji satan ulkede petrol ve gaz geliri (GSYIH %) }; bilinmeyen kalem null
export function officialOf(row, perUsd) {
  const fields = {};
  const f = {};
  const put = (key, hit, v) => { f[key] = hit; if (v !== undefined) fields[key] = v; };
  for (const [key, code] of Object.entries(MONEY_FIELDS)) { const x = row.get(code); if (x && x[0] > 0) put(key, x, sig(x[0] * perUsd, 4)); }
  for (const [key, [codes, fn]] of Object.entries(FIELDS)) { const x = codes.map(row.get).find(Boolean); if (x) put(key, x, fn(x[0])); }
  const unemp = row.get('SL.UEM.TOTL.ZS');
  if (unemp && fields['econ.laborForce']) put('econ.unemployed', unemp, Math.round((fields['econ.laborForce'] * unemp[0]) / 100));
  const ages = ['SP.POP.0014.TO.ZS', 'SP.POP.1564.TO.ZS', 'SP.POP.65UP.TO.ZS'].map(row.get);
  if (ages.every(Boolean)) { // yuvarlanan uc pay 100'u tutsun: kalan calisma cagina
    const [young, , old] = ages.map((x) => at(x[0], 1));
    put('people.age0to14', ages[0], young);
    put('people.age15to64', ages[1], at(100 - young - old, 1));
    put('people.age65plus', ages[2], old);
  }
  const Y = fields['econ.gdp'] || 0;
  const share = (code) => (Y ? row.get(code) : null);
  const rev = share('GC.REV.XGRT.GD.ZS');
  const xpn = share('GC.XPN.TOTL.GD.ZS');
  const intp = xpn && row.get('GC.XPN.INTP.ZS');
  const dod = share('GC.DOD.TOTL.GD.ZS');
  const ext = row.get('DT.DOD.DPPG.CD');
  if (rev) put('baseIncome', rev);
  if (xpn) put('baseExpense', xpn);
  if (intp) put('debtRate', intp);
  const mil = xpn && row.get('MS.MIL.XPND.GD.ZS');
  if (mil && mil[0] > 0) put('mil', mil); // giderin icinde (SPEC-v46 O6)
  if (dod) put('econ.debt', dod);
  if (ext) put('loans', ext);
  // petrol ve gaz geliri petrol sokunda ulkenin yerini verir (shared/crises.js oilBalance); enerjiyi disaridan alan ulke uretici sayilmaz
  const [oil, gas, net] = ['NY.GDP.PETR.RT.ZS', 'NY.GDP.NGAS.RT.ZS', 'EG.IMP.CONS.ZS'].map(row.get);
  const sells = (oil || gas) && !(net && net[0] >= 0);
  if (sells && oil) put('oil', oil);
  if (sells && gas) put('gas', gas);
  const outlay = xpn ? (Y * xpn[0]) / 1200 : null;
  return {
    fields, f, income: rev ? Math.round((Y * rev[0]) / 1200) : null, outlay, interest: intp ? (outlay * intp[0]) / 100 : null,
    debtTotal: dod ? (Y * dod[0]) / 100 : null, loan: ext ? sig(ext[0], 4) : null,
    oil: sells ? at((oil ? oil[0] : 0) + (gas ? gas[0] : 0), 1) || null : null,
  };
}

// ---------------------------------------------------------------- kart

const SECTIONS = ['econ', 'welfare', 'health', 'people'];
const sig3 = (v) => sig(v, 3);
// Hazir tipten dogrudan gelen ekonomi alanlari (borc, kasa ve is gucunun paylari asagida ayrica)
// Ulke baska bir buyuklukten geliyorsa (hazir tip) resmi degeri olmayan tutarlar yeni GSYIH'ye, ucretler kisi basi GSYIH'ye uyar; olcek iki
// kattan az degistiyse kalir. Calisanlar her zaman resmi is gucunden issizler dusulunce kalana sigar. Kasa ve masanin borc kalemleri kalir.
// Doner: tutarlarin carpani (kurulumun dolar kalemi de onunla)
const BY_GDP = ['econ.exports', 'econ.imports', 'econ.debt', 'econ.debtLimit', 'econ.debtDue', 'baseIncome', 'baseExpense'];
function resize(was, get, put, f) {
  const { gdp, population, laborForce, unemployed, employed, subsistence } = was;
  const ratio = (now, old) => (pos(now) && pos(old) ? now / old : 1);
  const far = (x) => (x > 2 || x < 0.5 ? x : 1);
  const k = ratio(get('econ.gdp'), gdp);
  const scale = (keys, x) => { for (const key of keys) if (x !== 1 && !f[key] && num(get(key))) put(key, sig(get(key) * x, 4)); };
  scale(BY_GDP, far(k));
  scale(['econ.avgWage', 'econ.minWage'], far(pos(population) ? k / ratio(get('econ.population'), population) : 1));
  const sum = (employed || 0) + (subsistence || 0);
  if (!f['econ.laborForce'] || !(sum > 0)) return far(k);
  const rest = Math.max(0, get('econ.laborForce') - (get('econ.unemployed') || 0));
  const before = laborForce > (unemployed || 0) ? Math.max(sum, laborForce - (unemployed || 0)) : Math.max(sum, rest);
  for (const key of ['subsistence', 'employed']) if (num(was[key])) put(`econ.${key}`, Math.floor((was[key] * rest) / before));
  return far(k);
}
const GAME_ECON = ['gdp', 'gdpGrowth', 'inflation', 'interestRate', 'tariff', 'popGrowth', 'foreignOwnership', 'exports', 'imports', 'avgWage', 'minWage', 'laborForce'];

// base: kart govdesi (yeni ulkede bos). official: resmi alanlar yazilir (otekiler kalir); fill: kalan bos alanlar hazir tipten dolar (tutarlar
// ulkenin kendi GSYIH'sinden, kisiler kendi nufusundan). unit: islenmis kartta taban gelirin ve giderin bir biriminin ekrandaki karsiligi.
// Doner: { card (yeni govde, modelsiz), filled: ['bolum.alan'], interest: borcun aylik faizi (taban giderin biriminde), dr: borcun ortalama faizi ya da null (degismedi ya da borc bilinmiyor), oil }
export function composeReal(row, { base = {}, currency, perUsd, official = true, fill = false, unit = { inc: 1, exp: 1 } }) {
  const card = { ...base, currency };
  for (const sec of SECTIONS) if (isObj(base[sec])) card[sec] = { ...base[sec] };
  const filled = [];
  const get = (k) => { const [s, a] = k.split('.'); return a ? (isObj(card[s]) ? card[s][a] : undefined) : card[s]; };
  const empty = (k) => { const v = get(k); return v === undefined || v === null || v === ''; };
  const put = (k, v) => { const [s, a] = k.split('.'); if (!a) card[s] = v; else (card[s] ||= {})[a] = v; };
  const lay = (k, v) => { if (v !== undefined && empty(k)) { put(k, v); filled.push(k); } };
  const off = official ? officialOf(row, perUsd) : null;
  const kind = groupKind(row.group);
  const known = isObj(base.real) && isObj(base.real.f) ? base.real.f : {};
  let size = 1;
  if (off) {
    for (const [k, v] of Object.entries(off.fields)) put(k, v);
    if (isObj(base.econ)) size = resize(base.econ, get, put, off.f);
  }
  let d = null; // hazir tipin oranlari
  if (fill) {
    const tune = { ...(pos(get('econ.gdp')) ? { gdp: get('econ.gdp') } : {}), ...(num(get('econ.inflation')) ? { inflation: get('econ.inflation') } : {}) };
    const game = setupPatch({ kind, currency, perUsd, people: get('econ.population'), tune });
    d = startProfile(kind).d;
    for (const k of GAME_ECON) lay(`econ.${k}`, game.econ[k]);
    for (const sec of ['welfare', 'health']) for (const [k, v] of Object.entries(game[sec])) lay(`${sec}.${k}`, v);
    if (Object.keys(game.people).every((k) => empty(`people.${k}`))) for (const [k, v] of Object.entries(game.people)) lay(`people.${k}`, v);
    const lf = get('econ.laborForce');
    if (pos(lf)) {
      lay('econ.unemployed', Math.round(lf * d.unemp));
      const rest = Math.max(0, lf - get('econ.unemployed'));
      lay('econ.subsistence', Math.min(rest, Math.round(lf * d.subs)));
      lay('econ.employed', Math.max(0, rest - get('econ.subsistence')));
    }
  }
  const Y = pos(get('econ.gdp')) ? get('econ.gdp') : 0;

  // borc: dis kamu borcu tek dolar kalemi, ic borc toplamdan kalan
  let loans = (Array.isArray(base.loans) ? base.loans : []).map((l) => ({ ...l }));
  const setLoan = (amount) => { loans = [...loans.filter((l) => l.k !== SETUP_LOAN_KEY).slice(0, GOV_LIMITS.loans - 1), { k: SETUP_LOAN_KEY, cur: 'USD', amount }]; };
  if (off && off.loan) setLoan(off.loan);
  else if (size !== 1) loans = loans.map((l) => (l.k === SETUP_LOAN_KEY ? { ...l, amount: sig(l.amount * size, 4) } : l));
  const dollars = () => loans.filter((l) => l.k === SETUP_LOAN_KEY && l.cur === 'USD').reduce((n, l) => n + l.amount * perUsd, 0);
  if (off && off.debtTotal !== null) put('econ.debt', Math.max(0, Math.round(off.debtTotal - dollars())));
  const newDebt = fill && Y > 0 && empty('econ.debt');
  if (newDebt) {
    const total = sig3(Y * d.debt);
    const share = DOLLAR_DEBT[kind] || 0;
    if (!loans.length && share && currency !== 'USD') { setLoan(sig3((total * share) / perUsd)); filled.push('loans'); }
    lay('econ.debt', Math.max(0, Math.round(total - dollars())));
  }

  // faiz resmi giderden ayrilir (motor borcun faizini ayrica isler); borc bilinmiyorsa giderin icinde kalir
  const D = num(get('econ.debt')) ? Math.max(0, get('econ.debt')) + dollars() : null;
  let dr = null;
  let monthly = 0; // borcun aylik faizi
  const split = (outlay, interest) => {
    if (D === null) return outlay;
    const rate = D > 0 && interest !== null ? at((interest * 1200) / D, 2) : 0;
    if (!newDebt && off.debtTotal === null && (interest === null || rate > 25)) return outlay; // karttaki borc resmi degil: kendi faiziyle kalir
    dr = Math.min(100, rate);
    return outlay - (D * dr) / 1200;
  };
  if (off && off.income !== null) card.baseIncome = off.income;
  if (off && off.outlay !== null) card.baseExpense = Math.round(split(off.outlay, off.interest));
  else if (newDebt && known.baseExpense && pos(base.baseExpense)) {
    const outlay = base.baseExpense * unit.exp;
    card.baseExpense = Math.round(split(outlay, known.debtRate ? (outlay * known.debtRate[0]) / 100 : null) / unit.exp);
  } else if (off && off.debtTotal !== null && empty('baseExpense') && !fill) dr = 0; // borcun faizi bilinmiyor
  if (fill && Y > 0) {
    lay('baseIncome', sig3((Y * d.income) / 12) / unit.inc);
    if (empty('baseExpense')) {
      const income = card.baseIncome * unit.inc;
      dr = d.interest;
      lay('baseExpense', Math.round(Math.max(income * 0.5, income * d.expense - (D * dr) / 1200) / unit.exp));
    } else if (newDebt && dr === null) dr = d.interest;
    const rate = dr ?? 0;
    monthly = (D * rate) / 1200 / unit.exp;
    lay('econ.budget', sig3((card.baseExpense * unit.exp + (D * rate) / 1200) * d.months));
    lay('econ.debtLimit', sig3(Math.max(Y * d.debtLimit, D * 1.25)));
    lay('econ.debtDue', sig3(D * 0.1));
  }
  // kalemin faizi ic borcunkiyle ayni (kaynak ikisini ayirmiyor)
  if (dr !== null) loans = loans.map((l) => (l.k === SETUP_LOAN_KEY && l.cur === 'USD' ? { ...l, rate: dr || undefined } : l));
  if (loans.length) card.loans = loans;
  const f = off ? off.f : known;
  const was = isObj(base.real) && Array.isArray(base.real.fill) ? base.real.fill.filter((k) => !f[k]) : [];
  card.real = { ...(isObj(base.real) ? base.real : {}), ...(off ? { set: row.set } : {}), f, ...(was.length || filled.length ? { fill: [...new Set([...was, ...filled])] } : { fill: undefined }) };
  return { card: JSON.parse(JSON.stringify(card)), filled, interest: monthly, dr, oil: off ? off.oil : null };
}
