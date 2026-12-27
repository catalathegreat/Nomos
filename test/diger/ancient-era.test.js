import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isEra, eraOf, normalizeEra, ANCIENT_START_ISO,
  storedYearToBcYear, bcYearToStoredYear, parseBcIso, formatBcIso,
  formatStoredGameDate, addStoredGameDays,
} from '../../shared/era.js';
import { formatGameDate, addGameDays } from '../../shared/schema.js';
import { normalizeSettings, newSessionData } from '../../server/ops-helpers.js';
import { upgradeSession } from '../../server/ops.js';

test('modern default and strict era validation', () => {
  assert.equal(isEra('modern'), true);
  assert.equal(isEra('ancient'), true);
  assert.equal(isEra('future'), false);
  assert.equal(isEra(undefined), false);
  assert.equal(normalizeEra('ancient'), 'ancient');
  assert.equal(normalizeEra('bad'), null);
  assert.equal(normalizeEra(undefined), null);
  assert.equal(eraOf({}), 'modern');
  assert.equal(eraOf({ era: 'ancient' }), 'ancient');
  assert.equal(eraOf({ era: 'bad' }), 'modern');
  assert.equal(ANCIENT_START_ISO, '2201-01-01');
});

test('BC and stored-year conversions cover boundaries', () => {
  assert.equal(storedYearToBcYear(2183), 218);
  assert.equal(storedYearToBcYear(2201), 200);
  assert.equal(storedYearToBcYear(2301), 100);
  assert.equal(storedYearToBcYear(1), 2400);
  assert.equal(storedYearToBcYear(2400), 1);
  assert.equal(bcYearToStoredYear(218), 2183);
  assert.equal(bcYearToStoredYear(200), 2201);
  assert.equal(bcYearToStoredYear(100), 2301);
  assert.equal(bcYearToStoredYear(2400), 1);
  assert.equal(bcYearToStoredYear(1), 2400);
});

test('EN and TR BC display and parsing', () => {
  assert.equal(formatBcIso('2183-03-15', 'en'), '15/03/218 BC');
  assert.equal(formatBcIso('2201-01-01', 'tr'), '01/01/MÖ 200');
  assert.equal(formatBcIso('2201-12-31', 'en'), '31/12/200 BC');
  assert.equal(parseBcIso('15/03/218 BC', 'en'), '2183-03-15');
  assert.equal(parseBcIso('15/03/MÖ 218', 'tr'), '2183-03-15');
  assert.equal(parseBcIso('31/12/200 BC', 'en'), '2201-12-31');
});

test('invalid BC input is rejected', () => {
  for (const text of ['', '15/03/200', '15-03-200 BC', '31/02/200 BC', '0 BC', '2401 BC', '1/1/200 BC']) {
    assert.equal(parseBcIso(text, 'en'), null, text);
  }
  assert.equal(parseBcIso('31/02/MÖ 200', 'tr'), null);
  assert.equal(formatBcIso('2201-02-30', 'en'), '');
});

test('stored game-date formatting and rollover', () => {
  assert.equal(formatStoredGameDate('2201-12-31', { era: 'ancient', lang: 'en' }), '31/12/200 BC');
  assert.equal(formatStoredGameDate('2201-12-31', { era: 'ancient', lang: 'tr' }), '31/12/MÖ 200');
  assert.equal(formatStoredGameDate('2201-12-31', {}), '31/12/2201');
  assert.equal(addStoredGameDays('2201-12-31', 1), '2202-01-01');
  assert.equal(formatStoredGameDate(addStoredGameDays('2201-12-31', 1), { era: 'ancient', lang: 'en' }), '01/01/199 BC');
});

test('ancient settings gameDate is bounded to stored years 1-2400', () => {
  assert.equal(normalizeSettings({ era: 'ancient', gameDate: '2200-12-31' }).gameDate, '2200-12-31');
  assert.equal(normalizeSettings({ era: 'ancient', gameDate: '2400-12-31' }).gameDate, '2400-12-31');
  assert.equal(normalizeSettings({ era: 'ancient', gameDate: '0001-01-01' }).gameDate, '0001-01-01');
  assert.equal(normalizeSettings({ era: 'ancient', gameDate: '2401-01-01' }).gameDate, undefined);

  assert.equal(normalizeSettings({ era: 'modern', gameDate: '2401-01-01' }).gameDate, '2401-01-01');
  assert.equal(normalizeSettings({ gameDate: '2401-01-01' }).gameDate, '2401-01-01');
  assert.equal(normalizeSettings({ era: 'ancient', gameDate: '9999-12-31' }).gameDate, undefined);
});

test('era normalization preserves modern byte identity and ancient era explicitly', () => {
  const modern = normalizeSettings({});
  assert.equal(Object.hasOwn(modern, 'era'), false);
  assert.deepEqual(normalizeSettings({ era: 'bad' }, modern), modern);
  assert.equal(normalizeSettings({ era: 'ancient' }, modern).era, 'ancient');
  assert.equal(Object.hasOwn(normalizeSettings({ era: null }, modern), 'era'), false);
  assert.equal(Object.hasOwn(newSessionData({ name: 'Modern' }).settings, 'era'), false);

  const legacy = newSessionData({ name: 'Legacy' });
  delete legacy.settings.era;
  const before = JSON.stringify(legacy);
  assert.equal(JSON.stringify(upgradeSession(JSON.parse(before), () => {})), before);

  const ancient = newSessionData({ name: 'Ancient' });
  ancient.settings = normalizeSettings({ era: 'ancient' });
  const upgraded = upgradeSession(JSON.parse(JSON.stringify(ancient)), () => {});
  assert.equal(upgraded.settings.era, 'ancient');
});

test('schema modern output stays byte-compatible and ancient opts are era-aware', () => {
  assert.equal(formatGameDate('2026-11-08'), '08/11/2026');
  assert.equal(formatGameDate('2201-12-31', { era: 'ancient', lang: 'en' }), '31/12/200 BC');
  assert.equal(formatGameDate('2201-12-31', { settings: { era: 'ancient' }, lang: 'tr' }), '31/12/MÖ 200');
  assert.equal(addGameDays('2026-12-30', 5), '2027-01-04');
  assert.equal(addGameDays('9999-12-30', 10), '9999-12-31');
  assert.equal(addGameDays('2201-12-31', 1, { era: 'ancient' }), '2202-01-01');
  assert.equal(addGameDays('2400-12-31', 1, { era: 'ancient' }), '');
  assert.equal(addGameDays('0001-01-01', -1, { era: 'ancient' }), '');
});
