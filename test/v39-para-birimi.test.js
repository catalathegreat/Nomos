// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v39 2.2: gomulu para birimi listesi
// (shared/currencies.js). Kurlar komitenin kurgusudur; seed yalniz tek resmi kaynaktan, kaynakta olmayan paraya yazilmaz.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CURRENCIES, CURRENCY_LIST_DATE, CURRENCY_REGIONS, FX_SEED, FX_SEED_SOURCE, FX_SEED_DATE, currencyByCode, isCurrencyCode,
  currenciesOfCountry, matchCurrencyName, searchCurrencies, seedRate, foldText,
} from '../shared/currencies.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const geo = JSON.parse(fs.readFileSync(path.join(ROOT, 'public', 'data', 'countries-50m.geojson'), 'utf8'));
const MAP_CODES = new Set(geo.features.flatMap((f) => [f.properties.iso, f.properties.code]).filter((x) => /^[A-Z]{3}$/.test(x)));

test('liste: kodlar benzersiz ve 3 buyuk harf; sayisal kod benzersiz; TR ve EN ad dolu; minor 0/2/3; bolge bilinen', () => {
  assert.ok(CURRENCIES.length >= 150 && CURRENCIES.length <= 170, `kayit sayisi ${CURRENCIES.length}`);
  const codes = CURRENCIES.map((c) => c.code);
  assert.equal(new Set(codes).size, codes.length);
  assert.equal(new Set(CURRENCIES.map((c) => c.num)).size, codes.length);
  const regions = new Set(CURRENCY_REGIONS.map((r) => r.key));
  for (const c of CURRENCIES) {
    assert.match(c.code, /^[A-Z]{3}$/);
    assert.ok(Number.isInteger(c.num) && c.num > 0 && c.num < 1000, c.code);
    assert.ok(typeof c.name === 'string' && c.name.length > 1, `${c.code} TR ad`);
    assert.ok(typeof c.nameEn === 'string' && c.nameEn.length > 1, `${c.code} EN ad`);
    assert.ok(!/[\u2014]/.test(c.name + c.nameEn), `${c.code} em dash yok`);
    assert.ok([0, 2, 3].includes(c.minor), c.code);
    assert.ok(regions.has(c.region), c.code);
    assert.ok(Array.isArray(c.countries) && Array.isArray(c.alias), c.code);
    for (const a of c.alias) assert.equal(a, foldText(a), `${c.code} takma ad kucuk harf ve aksansiz: ${a}`);
    if (c.symbol !== undefined) assert.ok(c.symbol.length >= 1 && [...c.symbol].length <= 4, c.code);
    assert.ok(Object.isFrozen(c));
  }
  assert.ok(Object.isFrozen(CURRENCIES));
  for (const r of CURRENCY_REGIONS) assert.ok(r.label && r.labelEn, r.key);
  assert.equal(CURRENCY_REGIONS.find((r) => r.key === 'intl').labelEn, 'International');
  // ornek degerler (ISO 4217)
  assert.deepEqual([currencyByCode('JPY').minor, currencyByCode('KWD').minor, currencyByCode('TRY').minor], [0, 3, 2]);
  assert.equal(currencyByCode('TRY').num, 949);
  assert.equal(currencyByCode('TRY').symbol, '₺');
  assert.equal(currencyByCode('USD').num, 840);
});

test('liste: ulke kodlari haritada var; takma adlar paralar arasinda benzersiz', () => {
  for (const c of CURRENCIES) for (const iso of c.countries) assert.ok(MAP_CODES.has(iso), `${c.code}: ${iso} haritada yok`);
  const seen = new Map();
  for (const c of CURRENCIES) {
    for (const a of c.alias) {
      assert.ok(!seen.has(a), `takma ad iki parada: ${a} (${seen.get(a)}, ${c.code})`);
      seen.set(a, c.code);
    }
  }
});

test('liste: cikarilan kodlar yok, XDR var; son degisiklikler (BGN euroya, ANG -> XCG, ZWL -> ZWG, SLL -> SLE, HRK yok)', () => {
  const removed = ['BOV', 'CHE', 'CHW', 'CLF', 'COU', 'MXV', 'USN', 'UYI', 'UYW', 'XUA', 'XSU', 'XBA', 'XBB', 'XBC', 'XBD', 'XTS', 'XXX',
    'XAU', 'XAG', 'XPD', 'XPT', 'HRK', 'BGN', 'ANG', 'ZWL', 'SLL', 'VEF', 'MRO', 'STD', 'BYR', 'LTL', 'LVL', 'CUC'];
  for (const k of removed) assert.equal(currencyByCode(k), null, k);
  for (const k of ['XDR', 'XCG', 'ZWG', 'SLE', 'VES', 'VED', 'MRU', 'STN', 'EUR', 'XOF', 'XAF', 'XCD', 'XPF']) assert.ok(isCurrencyCode(k), k);
  assert.ok(currencyByCode('EUR').countries.includes('BGR'), 'Bulgaristan 2026 basindan euro');
  assert.ok(currencyByCode('EUR').countries.includes('HRV'));
  assert.deepEqual(currencyByCode('XCG').countries, ['CUW', 'SXM']);
  assert.equal(currencyByCode('XDR').region, 'intl');
});

test('seed: ya yok ya pozitif; FX_SEED tarih ve kaynak tasir; ornekler kaynak dosyasindaki 2026-09-30 degerleri', () => {
  assert.match(FX_SEED.date, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(FX_SEED.date, FX_SEED_DATE);
  assert.equal(FX_SEED.source, FX_SEED_SOURCE);
  assert.ok(/Treasury/.test(FX_SEED.source));
  assert.ok(Object.isFrozen(FX_SEED));
  assert.match(CURRENCY_LIST_DATE, /^\d{4}-\d{2}-\d{2}$/);
  for (const c of CURRENCIES) if (c.seed !== undefined) assert.ok(typeof c.seed === 'number' && c.seed > 0 && Number.isFinite(c.seed), c.code);
  assert.equal(seedRate('USD'), 1);
  assert.equal(seedRate('TRY'), 49.001);
  assert.equal(seedRate('EUR'), 0.881);
  assert.equal(seedRate('XOF'), 573.75);
  assert.equal(seedRate('XAF'), 577.72);
  assert.equal(seedRate('XCD'), 2.7);
  assert.equal(seedRate('ZWG'), 25.337);
  assert.equal(seedRate('XCG'), 1.78);
  assert.equal(seedRate('IRR'), 1374100, 'iki satirli ulkede 2026-09-30 satiri');
  assert.equal(seedRate('SSP'), 5700);
  assert.equal(seedRate('UGX'), 3915);
  assert.equal(seedRate('VES'), 621.465);
  assert.equal(seedRate('CUP'), 24);
  // kaynakta olmayan paraya seed yok (tahmin yazilmaz). Asama 2 (K-E) ile bilincli guncellendi: resmi sabit kur baglari (PAB, BTN,
  // FKP, GIP, SHP) bagli olduklari paranin kaynaktaki kuruyla tohumlanir (test/v39-kararlar.test.js)
  for (const k of ['XDR', 'AWG', 'MOP', 'KPW', 'XPF', 'VED']) {
    assert.equal(currencyByCode(k).seed, undefined, k);
    assert.equal(seedRate(k), null, k);
  }
  assert.equal(seedRate('QZB'), null);
});

test('seed: kaynak dosyasindaki her 2026-09-30 satiri listede bir koda gider ve deger aynidir', { skip: !fs.existsSync(path.join(ROOT, 'docs', 'denetim', 'v39-2026-12-15', 'fx-kaynak.txt')) && 'denetim kaynagi bu kopyada yok' }, () => {
  const src = fs.readFileSync(path.join(ROOT, 'docs', 'denetim', 'v39-2026-12-15', 'fx-kaynak.txt'), 'utf8');
  const rows = src.split(/\r?\n/).filter((l) => / \| 2026-09-30$/.test(l)).map((l) => l.split(' | '));
  assert.ok(rows.length > 140);
  const values = new Set(CURRENCIES.filter((c) => c.seed !== undefined).map((c) => c.seed));
  for (const [desc, rate] of rows) {
    if (/Chavito/.test(desc)) continue; // CUC listede yok
    assert.ok(values.has(Number(rate)), `${desc} ${rate}`);
  }
});

test('sahip ulke onerisi: ulkenin ilk parasi once; harita kodu esleniyor', () => {
  assert.deepEqual(currenciesOfCountry('TUR').map((c) => c.code), ['TRY']);
  assert.deepEqual(currenciesOfCountry('ZAF').map((c) => c.code), ['ZAR']);
  assert.deepEqual(currenciesOfCountry('ZWE').map((c) => c.code), ['ZWG', 'USD']);
  assert.deepEqual(currenciesOfCountry('VEN').map((c) => c.code), ['VES', 'VED']);
  assert.deepEqual(currenciesOfCountry('LSO').map((c) => c.code), ['LSL', 'ZAR']);
  assert.deepEqual(currenciesOfCountry('DEU').map((c) => c.code), ['EUR']);
  assert.deepEqual(currenciesOfCountry('FRA').map((c) => c.code), ['EUR'], 'haritada iso -99, kod FRA');
  assert.deepEqual(currenciesOfCountry('SDS').map((c) => c.code), ['SSP'], 'harita kodu SDS -> SSD');
  assert.deepEqual(currenciesOfCountry('CYN').map((c) => c.code), ['TRY']);
  assert.deepEqual(currenciesOfCountry('XYZ'), []);
  assert.deepEqual(currenciesOfCountry(''), []);
  assert.deepEqual(currenciesOfCountry(null), []);
});

test('arama: rand, Guney Afrika, south africa, TL simgesi, irak beklenen kodu ilk sirada verir; sahip ulke esit puanda once', () => {
  const first = (q, o) => searchCurrencies(q, o)[0]?.code;
  assert.equal(first('rand'), 'ZAR');
  assert.equal(first('Güney Afrika'), 'ZAR');
  assert.equal(first('guney afrika'), 'ZAR');
  assert.equal(first('south africa', { lang: 'en' }), 'ZAR');
  assert.equal(first('south africa'), 'ZAR');
  assert.equal(first('₺'), 'TRY');
  assert.equal(first('ırak'), 'IQD');
  assert.equal(first('IRAK'), 'IQD');
  assert.equal(first('try'), 'TRY');
  assert.equal(first('€'), 'EUR');
  assert.equal(first('dolar'), 'USD');
  assert.equal(first('lira'), 'TRY');
  // ulke adiyla arama: istemci haritanin adlarini verir
  const names = { DEU: ['Almanya', 'Germany'], ZAF: ['Güney Afrika', 'South Africa'] };
  assert.equal(first('almanya', { countryName: (iso) => names[iso] || null }), 'EUR');
  assert.equal(first('almanya'), undefined, 'ulke adi verilmezse ulkeyle eslesmez');
  // bos sorgu: sahip ulkenin parasi basta, sonra butun liste
  const all = searchCurrencies('', { ownerIso3: 'TUR' });
  assert.equal(all[0].code, 'TRY');
  assert.equal(all.length, CURRENCIES.length);
  // esit puanda sahip ulke: "frank" Isvicre ve CFA... sahibin parasi once
  const fr = searchCurrencies('cfa', { ownerIso3: 'CMR' }).map((c) => c.code);
  assert.equal(fr[0], 'XAF');
  assert.equal(searchCurrencies('xx-hic-yok').length, 0);
  assert.equal(searchCurrencies('a', { limit: 5 }).length <= 5, true);
});

test('matchCurrencyName: kod, sayisal kod, tek anlamli simge, ad ve takma ad; cok anlamli ve taninmayan null', () => {
  assert.equal(matchCurrencyName('ZAR'), 'ZAR');
  assert.equal(matchCurrencyName('zar'), 'ZAR');
  assert.equal(matchCurrencyName(' usd '), 'USD');
  assert.equal(matchCurrencyName('949'), 'TRY');
  assert.equal(matchCurrencyName('€'), 'EUR');
  assert.equal(matchCurrencyName('₺'), 'TRY');
  assert.equal(matchCurrencyName('$'), 'USD');
  assert.equal(matchCurrencyName('Rand'), 'ZAR');
  assert.equal(matchCurrencyName('Pula'), 'BWP');
  assert.equal(matchCurrencyName('Türk lirası'), 'TRY');
  assert.equal(matchCurrencyName('turkish lira'), 'TRY');
  assert.equal(matchCurrencyName('South African rand'), 'ZAR');
  assert.equal(matchCurrencyName('¥'), null, 'yen ve yuan ortak simge');
  assert.equal(matchCurrencyName('peso'), null, 'cok anlamli');
  assert.equal(matchCurrencyName('franc'), null);
  assert.equal(matchCurrencyName('Kurgu'), null);
  assert.equal(matchCurrencyName(''), null);
  assert.equal(matchCurrencyName(null), null);
  assert.equal(matchCurrencyName('999'), null);
});

test('currencyByCode yalniz tam kod: kucuk harf ya da bosluklu yazim kod sayilmaz (SPEC 2.1)', () => {
  assert.equal(currencyByCode('try'), null);
  assert.equal(currencyByCode(' TRY'), null);
  assert.equal(currencyByCode(undefined), null);
  assert.equal(isCurrencyCode('TRY'), true);
  assert.equal(isCurrencyCode('QZB'), false);
});
