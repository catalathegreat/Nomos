// Nomos: kurgusal Model BM kriz haritasi. shared/era.js tek birim icin odaklanmis birim testleri.
// Sanderson ilkesi: her test tek bir davranisi belirtir, bagimlilik yok, harici servis yok,
// isim S/S/R (konu/senaryo/sonuc) bicimindedir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  isEra, normalizeEra, eraOf, ANCIENT_START_ISO,
  storedYearToBcYear, bcYearToStoredYear,
  parseBcIso, formatBcIso, formatStoredGameDate, addStoredGameDays,
} from '../../shared/era.js';

// ---------------------------------------------------------------- isEra
test('era: isEra modern ve ancient kabul eder, digerleri reddeder', () => {
  assert.equal(isEra('modern'), true);
  assert.equal(isEra('ancient'), true);
  assert.equal(isEra(''), false);
  assert.equal(isEra(undefined), false);
  assert.equal(isEra(null), false);
  assert.equal(isEra('bad'), false);
  assert.equal(isEra('MODERN'), false);
});

// ---------------------------------------------------------------- normalizeEra
test('era: normalizeEra gecerli era ya da null doner', () => {
  assert.equal(normalizeEra('modern'), 'modern');
  assert.equal(normalizeEra('ancient'), 'ancient');
  assert.equal(normalizeEra('bad'), null);
  assert.equal(normalizeEra(undefined), null);
  assert.equal(normalizeEra(''), null);
});

// ---------------------------------------------------------------- eraOf
test('era: eraOf ayarlardan ancient/ayirma yapar; yoksa modern varsayilan', () => {
  assert.equal(eraOf({ era: 'ancient' }), 'ancient');
  assert.equal(eraOf({ era: 'modern' }), 'modern');
  assert.equal(eraOf({}), 'modern');
  assert.equal(eraOf(undefined), 'modern');
  assert.equal(eraOf({ era: 'bad' }), 'modern');
});

// ---------------------------------------------------------------- storedYearToBcYear
test('era: storedYearToBcYear 200 BC = 2201 ve sinirlari duzgun uygular', () => {
  assert.equal(storedYearToBcYear(2201), 200);
  assert.equal(storedYearToBcYear(2183), 218);
  assert.equal(storedYearToBcYear(2300), 101);
  assert.equal(storedYearToBcYear(2301), 100);
  assert.equal(storedYearToBcYear(2400), 1);
  assert.equal(storedYearToBcYear(1), 2400);
  assert.equal(storedYearToBcYear(0), null);
  assert.equal(storedYearToBcYear(2401), null);
  assert.equal(storedYearToBcYear(-1), null);
  assert.equal(storedYearToBcYear(2.5), null);
  assert.equal(storedYearToBcYear('abc'), null);
});

// ---------------------------------------------------------------- bcYearToStoredYear
test('era: bcYearToStoredYear ters cevirebilir ve 1-2400 araligini zorluyor', () => {
  assert.equal(bcYearToStoredYear(200), 2201);
  assert.equal(bcYearToStoredYear(18), 2383);
  assert.equal(bcYearToStoredYear(101), 2300);
  assert.equal(bcYearToStoredYear(100), 2301);
  assert.equal(bcYearToStoredYear(1), 2400);
  assert.equal(bcYearToStoredYear(2400), 1);
  assert.equal(bcYearToStoredYear(0), null);
  assert.equal(bcYearToStoredYear(2401), null);
  assert.equal(bcYearToStoredYear(-5), null);
});

// ---------------------------------------------------------------- parseBcIso
test('era: parseBcIso EN ve TR BC girisini stored ISO ya cevirir', () => {
  assert.equal(parseBcIso('15/03/200 BC', 'en'), '2201-03-15');
  assert.equal(parseBcIso('15/03/200 BC'), null);
  assert.equal(parseBcIso('15/03/MÖ 200', 'tr'), '2201-03-15');
  assert.equal(parseBcIso('01/01/1 BC', 'en'), '2400-01-01');
  assert.equal(parseBcIso('31/12/2400 BC', 'en'), '0001-12-31');
});

test('era: parseBcIso gecersiz girisleri ve tanimsiz aralikta reddeder', () => {
  assert.equal(parseBcIso('not a date'), null);
  assert.equal(parseBcIso('15/03/2401 BC'), null);
  assert.equal(parseBcIso('15/03/0 BC'), null);
  assert.equal(parseBcIso('13/13/200 BC'), null);
  assert.equal(parseBcIso(''), null);
  assert.equal(parseBcIso(undefined), null);
  assert.equal(parseBcIso('15/03/200 BC', 'bad'), null);
});

// ---------------------------------------------------------------- formatBcIso
test('era: formatBcIso stored ISO yi EN ve TR BC ye cevirir', () => {
  assert.equal(formatBcIso('2201-03-15', 'en'), '15/03/200 BC');
  assert.equal(formatBcIso('2201-03-15', 'tr'), '15/03/MÖ 200');
  assert.equal(formatBcIso('2201-03-15'), '15/03/MÖ 200');
  assert.equal(formatBcIso('2400-01-01', 'en'), '01/01/1 BC');
  assert.equal(formatBcIso('0001-12-31', 'en'), '31/12/2400 BC');
});

test('era: formatBcIso modern yada gecersiz stored icin bos string doner', () => {
  assert.equal(formatBcIso('9999-01-01'), '');
  assert.equal(formatBcIso('9999-01-01', 'en'), '');
  assert.equal(formatBcIso('not-a-date'), '');
  assert.equal(formatBcIso(''), '');
  // storedYearToBcYear sirali aralik 1-2400 disinda bos
  assert.equal(formatBcIso('0000-01-01'), '');
});

// ---------------------------------------------------------------- formatStoredGameDate
test('era: formatStoredGameDate era ayarina gore davranir', () => {
  assert.equal(formatStoredGameDate('2201-03-15', { era: 'ancient' }), '15/03/MÖ 200');
  assert.equal(formatStoredGameDate('2201-03-15', { settings: { era: 'ancient' } }), '15/03/MÖ 200');
  assert.equal(formatStoredGameDate('2201-03-15', { era: 'ancient', lang: 'en' }), '15/03/200 BC');
  assert.equal(formatStoredGameDate('2026-01-01', { era: 'modern' }), '01/01/2026');
  assert.equal(formatStoredGameDate('2026-01-01', {}), '01/01/2026');
  assert.equal(formatStoredGameDate('2026-01-01', { era: 'modern', lang: 'tr' }), '01/01/2026');
});

test('era: formatStoredGameDate gecersiz ISO icin bos string doner', () => {
  assert.equal(formatStoredGameDate('not-a-date'), '');
  assert.equal(formatStoredGameDate(''), '');
});

// ---------------------------------------------------------------- addStoredGameDays
test('era: addStoredGameDays BC gunleri geriye sayar ve sinirda durur', () => {
  assert.equal(addStoredGameDays('2201-12-31', 1), '2202-01-01');
  assert.equal(addStoredGameDays('2201-01-01', 0), '2201-01-01');
  assert.equal(addStoredGameDays('2301-10-01', 1), '2301-10-02');
});

test('era: addStoredGameDays gecersiz veya siniri asan gunleri reddeder', () => {
  assert.equal(addStoredGameDays('not-a-date', 5), null);
  assert.equal(addStoredGameDays('2201-12-31', -1), '');
  assert.equal(addStoredGameDays('2400-12-31', 1), '');
  assert.equal(addStoredGameDays('2400-12-31', 365), '');
});
