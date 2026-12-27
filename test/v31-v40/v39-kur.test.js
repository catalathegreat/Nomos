// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v39 2.1, 2.3, 4.7, 5.1: kur tablosu (shared/fx.js).
// Butun kurlar komitenin kurgusudur; hicbir gercek kur ya da tahmin degildir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeFx, currencyInfo, cardCurrencyCode, conv, pairRate, perUsd, refEffective, depreciation, applyShock, solvePair, setRate,
  removeRate, rebaseRef, shockedRate, cleanRate, isListedCode, FX_RATES_MAX, FX_CUSTOM_MAX, FX_BYTES_MAX,
} from '../../shared/fx.js';
import { CURRENCIES } from '../../shared/currencies.js';

const deepFreeze = (o) => {
  if (o && typeof o === 'object') { Object.freeze(o); for (const v of Object.values(o)) deepFreeze(v); }
  return o;
};
const rel = (a, b) => Math.abs(a - b) / Math.max(Math.abs(a), Math.abs(b), 1e-300);
const bytes = (o) => Buffer.byteLength(JSON.stringify(o), 'utf8');
const LISTED = CURRENCIES.map((c) => c.code).filter((c) => c !== 'USD');

test('normalizeFx: bos tablo yazilmaz, USD yazilmaz, sinirlar ve 6 anlamli basamak', () => {
  assert.equal(normalizeFx(null), null);
  assert.equal(normalizeFx([]), null);
  assert.equal(normalizeFx({}), null);
  assert.equal(normalizeFx({ rates: {}, custom: [] }), null);
  assert.equal(normalizeFx({ rates: { USD: { perUsd: 1 } } }), null);
  const fx = normalizeFx({
    rates: {
      TRY: { perUsd: 40.1234567 }, EUR: { perUsd: 1e-6 }, JPY: { perUsd: 1e9 }, GBP: { perUsd: 2e9 }, CHF: { perUsd: 0 },
      CNY: { perUsd: -3 }, INR: { perUsd: '80' }, BRL: { perUsd: NaN }, ZAR: 18, try: { perUsd: 3 }, ABCD: { perUsd: 1 },
    },
  });
  assert.deepEqual(fx, { rates: { EUR: { perUsd: 1e-6 }, JPY: { perUsd: 1e9 }, TRY: { perUsd: 40.1235 } } });
  assert.deepEqual(Object.keys(fx.rates), ['EUR', 'JPY', 'TRY'], 'kodlar alfabetik');
});

test('normalizeFx: satir anahtar sirasi perUsd, ref, refAt, was; refAt yalniz ref ile; idempotent', () => {
  const fx = normalizeFx({ rates: { TRY: { was: 38.5, refAt: '2026-02-10', ref: 38.5, perUsd: 40, extra: 1 }, EUR: { perUsd: 0.92, refAt: '2026-02-10' },
    ZAR: { perUsd: 18, ref: 17, refAt: '2026-02-31' } } });
  assert.deepEqual(Object.keys(fx.rates.TRY), ['perUsd', 'ref', 'refAt', 'was']);
  assert.deepEqual(fx.rates.EUR, { perUsd: 0.92 });
  assert.deepEqual(fx.rates.ZAR, { perUsd: 18, ref: 17 }, 'gecersiz tarih duser');
  assert.equal(JSON.stringify(normalizeFx(fx)), JSON.stringify(fx));
});

test('normalizeFx: gomulu listede ya da custom icinde olmayan kod duser; kurgusal kod listeyle cakisamaz', () => {
  assert.ok(isListedCode('EUR') && isListedCode('XDR') && !isListedCode('QZB'));
  const fx = normalizeFx({
    rates: { QZB: { perUsd: 12 }, QQQ: { perUsd: 3 }, EUR: { perUsd: 0.9 } },
    custom: [
      { code: 'QZB', name: '  Zorbi  ', nameEn: 'Zorbi', symbol: 'Z' },
      { code: 'EUR', name: 'Sahte euro' },
      { code: 'QZB', name: 'Ikinci' },
      { code: 'qzc', name: 'Kucuk harf' },
      { code: 'QZD' },
      { code: 'QZE', name: 'x'.repeat(60), symbol: 'ABCDEFG' },
    ],
  });
  assert.deepEqual(fx.custom, [
    { code: 'QZB', name: 'Zorbi', nameEn: 'Zorbi', symbol: 'Z' },
    { code: 'QZE', name: 'x'.repeat(40), symbol: 'ABCD' },
  ]);
  assert.deepEqual(Object.keys(fx.rates), ['EUR', 'QZB'], 'custom olmayan QQQ duser');
  assert.deepEqual(Object.keys(fx), ['rates', 'custom']);
});

test('normalizeFx: en cok 200 kod, 40 kurgusal para, 16 KB tavani', () => {
  // gomulu liste (yaklasik 155) + 40 kurgusal para 200'u gecmez: tavan bugun yalniz bozuk dosyaya karsi korumadir
  const custom = [];
  for (let i = 0; custom.length < 60; i++) {
    const code = `Q${String.fromCharCode(65 + Math.floor(i / 26))}${String.fromCharCode(65 + (i % 26))}`;
    if (!isListedCode(code)) custom.push({ code, name: `Para ${i}` }); // QAR gibi gercek kodlar atlanir
  }
  assert.equal(normalizeFx({ custom }).custom.length, FX_CUSTOM_MAX);
  const rates = {};
  for (const c of [...LISTED, ...custom.map((x) => x.code)]) rates[c] = { perUsd: 1.23456 };
  const a = normalizeFx({ rates, custom });
  assert.equal(Object.keys(a.rates).length, Math.min(FX_RATES_MAX, LISTED.length + FX_CUSTOM_MAX));
  assert.ok(Object.keys(a.rates).length <= FX_RATES_MAX);
  // en uzun satirlar: 200 kod x dort alan, uzun ondalik
  const big = {};
  for (const c of LISTED) big[c] = { perUsd: 0.000123457, ref: 0.000234568, refAt: '2026-02-10', was: 0.000345679 };
  const longCustom = custom.slice(0, 40).map((c) => ({ ...c, name: 'Ç'.repeat(40), nameEn: 'Ğ'.repeat(40), symbol: '₺₺₺₺' }));
  const b = normalizeFx({ rates: big, custom: longCustom });
  assert.ok(bytes(b) <= FX_BYTES_MAX, `tablo ${bytes(b)} bayt`);
  assert.equal(b.custom.length, 40, 'once kurlar duser');
  assert.ok(Object.keys(b.rates).length >= 50, 'tavan yalniz gerektigi kadar duser');
  // bir kur daha eklenebilseydi tavan asilirdi (gereginden fazla dusurulmedi)
  const dropped = LISTED.filter((c) => !b.rates[c]).sort()[0];
  assert.ok(bytes({ ...b, rates: { ...b.rates, [dropped]: big[dropped] } }) > FX_BYTES_MAX - 200);
  assert.equal(JSON.stringify(normalizeFx(b)), JSON.stringify(b));
});

test('currencyInfo: dort tur ve kartin kodu', () => {
  const fx = deepFreeze(normalizeFx({ rates: { TRY: { perUsd: 40 }, QZB: { perUsd: 12 } }, custom: [{ code: 'QZB', name: 'Zorbi' }] }));
  assert.deepEqual(currencyInfo({}, fx), { kind: 'none' });
  assert.deepEqual(currencyInfo({ currency: '   ' }, fx), { kind: 'none' });
  assert.deepEqual(currencyInfo(null, fx), { kind: 'none' });
  assert.deepEqual(currencyInfo({ currency: 'TRY' }, fx), { kind: 'iso', code: 'TRY', perUsd: 40 });
  assert.deepEqual(currencyInfo({ currency: 'EUR' }, fx), { kind: 'iso', code: 'EUR', perUsd: null }, 'kur yok');
  assert.deepEqual(currencyInfo({ currency: 'USD' }, null), { kind: 'iso', code: 'USD', perUsd: 1 });
  const c = currencyInfo({ currency: 'QZB' }, fx);
  assert.equal(c.kind, 'custom');
  assert.equal(c.perUsd, 12);
  assert.equal(c.rec.name, 'Zorbi');
  assert.deepEqual(currencyInfo({ currency: 'Rand' }, fx), { kind: 'legacy', name: 'Rand' });
  assert.deepEqual(currencyInfo({ currency: 'try' }, fx), { kind: 'legacy', name: 'try' });
  assert.deepEqual(currencyInfo({ currency: 'QZB' }, null), { kind: 'legacy', name: 'QZB' }, 'tabloda olmayan kurgusal kod eski ad sayilir');
  assert.equal(cardCurrencyCode({ currency: 'TRY' }, fx), 'TRY');
  assert.equal(cardCurrencyCode({ currency: 'Rand' }, fx), null);
});

test('conv: capraz kur, gidis donus goreli 1e-9, ayni para kursuz, eksik kur null', () => {
  const fx = deepFreeze(normalizeFx({ rates: { TRY: { perUsd: 40 }, EUR: { perUsd: 0.92 }, JPY: { perUsd: 151.3 }, KWD: { perUsd: 0.307 }, ZAR: { perUsd: 18.4 } } }));
  assert.equal(conv(100000, 'USD', 'TRY', fx), 4000000);
  assert.equal(conv(4000000, 'TRY', 'USD', fx), 100000);
  assert.ok(rel(conv(1, 'EUR', 'TRY', fx), 40 / 0.92) < 1e-12);
  assert.equal(conv(5, 'GBP', 'GBP', fx), 5, 'ayni para kursuz cevrilir');
  assert.equal(conv(5, 'GBP', 'TRY', fx), null);
  assert.equal(conv(5, 'TRY', 'GBP', fx), null);
  assert.equal(conv(NaN, 'TRY', 'USD', fx), null);
  assert.equal(conv(5, '', 'USD', fx), null);
  const codes = ['USD', 'TRY', 'EUR', 'JPY', 'KWD', 'ZAR'];
  for (const a of codes) {
    for (const b of codes) {
      for (const amt of [1, 0.01, 123456.789, 9.99e13]) {
        assert.ok(rel(conv(conv(amt, a, b, fx), b, a, fx), amt) < 1e-9, `${a}->${b}->${a}`);
      }
      // ucgen tutarliligi
      for (const c of codes) assert.ok(rel(conv(conv(7, a, b, fx), b, c, fx), conv(7, a, c, fx)) < 1e-9);
    }
  }
  assert.equal(perUsd(fx, 'USD'), 1);
  assert.equal(perUsd(null, 'TRY'), null);
});

test('solvePair: "1 A = x B" yalniz A yi oynatir; A USD ise B oynar', () => {
  const fx = deepFreeze(normalizeFx({ rates: { TRY: { perUsd: 40 }, EUR: { perUsd: 0.92 } } }));
  const p = solvePair(fx, 'TRY', 'EUR', 0.02);
  assert.deepEqual(p, { code: 'TRY', perUsd: 46 });
  const next = setRate(fx, p.code, p.perUsd, '2026-03-01');
  assert.equal(next.rates.EUR.perUsd, 0.92, 'B sabit');
  assert.ok(rel(pairRate(next, 'TRY', 'EUR'), 0.02) < 1e-6);
  assert.deepEqual(solvePair(fx, 'USD', 'TRY', 45), { code: 'TRY', perUsd: 45 });
  assert.deepEqual(solvePair(fx, 'EUR', 'USD', 1.25), { code: 'EUR', perUsd: 0.8 }, 'B USD: perUsd(A) = 1 / x');
  assert.equal(solvePair(fx, 'TRY', 'TRY', 2), null);
  assert.equal(solvePair(fx, 'TRY', 'GBP', 2), null, 'sabit tarafin kuru yok');
  assert.equal(solvePair(fx, 'TRY', 'EUR', 0), null);
  assert.equal(solvePair(fx, 'TRY', 'EUR', -1), null);
  assert.equal(solvePair(fx, 'TRY', 'EUR', Infinity), null);
  // 6 anlamli basamak
  assert.equal(solvePair(fx, 'TRY', 'EUR', 3).perUsd, 0.306667);
});

test('sok: perUsd / (1 + v/100); ref, refAt, was kurali; USD ve gecersiz yuzde reddedilir', () => {
  const fx = deepFreeze(normalizeFx({ rates: { TRY: { perUsd: 40 } } }));
  assert.equal(shockedRate(40, -20), 50);
  assert.equal(shockedRate(40, 25), 32);
  assert.equal(shockedRate(40, -100), null);
  const a = applyShock(fx, 'TRY', -20, '2026-03-01');
  assert.deepEqual(a, { rates: { TRY: { perUsd: 50, ref: 40, refAt: '2026-03-01', was: 40 } } });
  assert.equal(applyShock(fx, 'USD', -20, '2026-03-01'), null, 'USD taban');
  assert.equal(applyShock(fx, 'EUR', -20, '2026-03-01'), null, 'kur yok');
  assert.equal(fx.rates.TRY.perUsd, 40, 'girdi degismez');
  // ilk kez yazilan kod
  assert.deepEqual(setRate(fx, 'EUR', 0.92, '2026-03-01').rates.EUR, { perUsd: 0.92 });
  assert.equal(setRate(fx, 'USD', 2, '2026-03-01'), null);
  assert.equal(setRate(fx, 'EUR', 0, '2026-03-01'), null);
  assert.equal(removeRate(fx, 'TRY'), null, 'son kur silinince tablo bos');
});

test('art arda sok: ref birikir, 6 ayda yariya soner', () => {
  const fx = normalizeFx({ rates: { TRY: { perUsd: 40 } } });
  const a = applyShock(fx, 'TRY', -20, '2026-03-01'); // 40 -> 50
  const b = applyShock(a, 'TRY', -10, '2026-05-30'); // 90 gun sonra
  const refThen = 40 ** (0.5 ** 0.5) * 50 ** (1 - 0.5 ** 0.5);
  assert.ok(rel(b.rates.TRY.ref, refThen) < 1e-5);
  assert.equal(b.rates.TRY.refAt, '2026-05-30');
  assert.equal(b.rates.TRY.was, 50);
  assert.ok(rel(b.rates.TRY.perUsd, 50 / 0.9) < 1e-6);
  // sok ayni gun ikinci kez: ref ilk referans kalir (sonum yok)
  const c = applyShock(a, 'TRY', -10, '2026-03-01');
  assert.equal(c.rates.TRY.ref, 40);
});

test('refEffective ve depreciation: 0 gunde ref, 180 gunde geometrik orta, kirpma', () => {
  const fx = deepFreeze({ rates: { TRY: { perUsd: 50, ref: 40, refAt: '2026-03-01' }, EUR: { perUsd: 2, ref: 1 }, JPY: { perUsd: 1 },
    ZAR: { perUsd: 1, ref: 100, refAt: '2026-03-01' }, GBP: { perUsd: 100, ref: 1, refAt: '2026-03-01' } } });
  assert.equal(refEffective(fx, 'TRY', '2026-03-01'), 40);
  assert.equal(refEffective(fx, 'TRY', '2026-02-01'), 40, 'oyun tarihi refAt oncesinde: gun 0');
  assert.equal(refEffective(fx, 'TRY', null), 40, 'oyun tarihi yok: sonum yok');
  assert.ok(rel(refEffective(fx, 'TRY', '2026-08-28'), Math.sqrt(40 * 50)) < 1e-12, '180 gun');
  assert.equal(refEffective(fx, 'EUR', '2030-01-01'), 1, 'refAt yok: sonum yok');
  assert.equal(refEffective(fx, 'JPY', '2026-03-01'), 1, 'ref yok: perUsd');
  assert.equal(refEffective(fx, 'USD', '2026-03-01'), 1);
  assert.equal(refEffective(fx, 'INR', '2026-03-01'), null);
  assert.equal(depreciation(fx, 'TRY', '2026-03-01'), 20);
  assert.ok(Math.abs(depreciation(fx, 'TRY', '2026-08-28') - 10.557280900008) < 1e-9, '4.8: dep yaklasik 10,6');
  assert.equal(depreciation(fx, 'EUR', '2026-03-01'), 50);
  assert.equal(depreciation(fx, 'JPY', '2026-03-01'), 0);
  assert.equal(depreciation(fx, 'USD', '2026-03-01'), 0);
  assert.equal(depreciation(fx, 'INR', '2026-03-01'), 0, 'kur yok: 0');
  assert.equal(depreciation(fx, 'ZAR', '2026-03-01'), -100, 'deger kazanci -100 e kirpilir');
  assert.equal(depreciation(fx, 'GBP', '2026-03-01'), 90, 'deger kaybi 90 a kirpilir');
});

test('Yeni denge: ref = perUsd, sok payi sifir', () => {
  const fx = applyShock(normalizeFx({ rates: { TRY: { perUsd: 40 } } }), 'TRY', -20, '2026-03-01');
  const r = rebaseRef(fx, 'TRY', '2026-04-01');
  assert.deepEqual(r.rates.TRY, { perUsd: 50, ref: 50, refAt: '2026-04-01', was: 40 });
  assert.equal(depreciation(r, 'TRY', '2026-04-01'), 0);
  assert.equal(rebaseRef(fx, 'USD', '2026-04-01'), null);
  assert.equal(cleanRate(123.4567891), 123.457);
});
