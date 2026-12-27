import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';

const ROOT = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});

const memory = new Map([['nomos.lang', 'en']]);
globalThis.localStorage = {
  getItem: (k) => (memory.has(k) ? memory.get(k) : null),
  setItem: (k, v) => { memory.set(k, String(v)); },
  removeItem: (k) => { memory.delete(k); },
};
globalThis.window = globalThis;
globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({}) });

const i18n = await import('../../shared/i18n.js');
const gd = await import('../../public/js/gamedate.js');
const { store } = await import('../../public/js/store.js');

function inLang(lang, fn) {
  const prev = i18n.getLang();
  i18n.setLang(lang, { reload: false });
  try { return fn(); } finally { i18n.setLang(prev, { reload: false }); }
}

function useEra(era, gameDate = '') {
  store.setState({
    session: { settings: { ...(era ? { era } : {}), ...(gameDate ? { gameDate } : {}) } },
  });
}

const src = (rel) => readFileSync(new URL(rel, ROOT), 'utf8');

test('modern client date parsing, formatting, and errors stay unchanged', () => {
  useEra(undefined, '2027-01-15');
  inLang('tr', () => {
    assert.equal(gd.fmtGameDate('2027-01-15'), '15/01/2027');
    assert.equal(gd.parseGameDate('15/01/2027'), '2027-01-15');
    assert.equal(gd.parseGameDate('1.1.2027'), '2027-01-01');
    assert.equal(gd.parseGameDate('15/01/200 BC'), null);
    assert.equal(gd.viewGameDate(), '2027-01-15');
    assert.match(gd.dateErrorText(), /^Geçerli bir tarih yazın: GG\/AA\/YYYY/);
    assert.deepEqual(gd.dateCommit('1/2/2027', '2027-01-15'), { action: 'set', iso: '2027-02-01', text: '01/02/2027' });
  });
  inLang('en', () => {
    assert.match(gd.dateErrorText(), /^Enter a valid date: DD\/MM\/YYYY/);
    assert.equal(gd.shiftGameDate('2026-12-31', { days: 1 }), '2027-01-01');
    assert.equal(gd.cleanDateInput('ab1/x1/2026'), '1/1/2026');
    assert.equal(gd.cleanDateInput('12345678901'), '1234567890');
  });
});

test('ancient client formats stored dates as BC and enforces stored year bounds', () => {
  useEra('ancient', '2201-12-31');
  assert.equal(gd.viewGameDate(), '2201-12-31');
  inLang('en', () => {
    assert.equal(gd.fmtGameDate('2201-12-31'), '31/12/200 BC');
    assert.equal(gd.fmtGameDate('0001-01-01'), '01/01/2400 BC');
    assert.equal(gd.fmtGameDate('2400-12-31'), '31/12/1 BC');
    assert.equal(gd.fmtGameDate('2401-01-01'), '');
    assert.equal(gd.isIsoDate('2400-12-31'), true);
    assert.equal(gd.isIsoDate('2401-01-01'), false);
    assert.equal(gd.isIsoDate('0000-12-31'), false);
    assert.equal(gd.parseGameDate('15/03/200'), null, 'BC suffix is required in ancient era');
  });
  inLang('tr', () => {
    assert.equal(gd.fmtGameDate('2201-12-31'), '31/12/MÖ 200');
    assert.equal(gd.fmtGameDate('2183-03-15'), '15/03/MÖ 218');
  });
});

test('ancient client parses BC input in both languages and rejects invalid dates', () => {
  useEra('ancient', '2201-01-01');
  inLang('en', () => {
    assert.equal(gd.parseGameDate('15/03/218 BC'), '2183-03-15');
    assert.equal(gd.parseGameDate('15/03/218 bc'), '2183-03-15');
    assert.equal(gd.parseGameDate('1/1/200 BC'), '2201-01-01');
    assert.equal(gd.parseGameDate('15/03/MÖ 218'), null);
    for (const bad of ['15/03/200', '15/03/0 BC', '15/03/2401 BC', '31/02/200 BC', '15/13/200 BC', '15.03.200 BCx']) {
      assert.equal(gd.parseGameDate(bad), null, bad);
    }
  });
  inLang('tr', () => {
    assert.equal(gd.parseGameDate('15/03/MÖ 218'), '2183-03-15');
    assert.equal(gd.parseGameDate('15/03/mö 218'), '2183-03-15');
    assert.equal(gd.parseGameDate('15/03/218 BC'), null);
    assert.equal(gd.parseGameDate('31/02/MÖ 200'), null);
  });
});

test('ancient client input cleanup, commit, and error copy are era-aware', () => {
  useEra('ancient', '2201-01-01');
  inLang('en', () => {
    assert.equal(gd.cleanDateInput('15/03/200 BC'), '15/03/200 BC');
    assert.equal(gd.cleanDateInput('15#/03/200 BC'), '15/03/200 BC');
    assert.equal(gd.cleanDateInput('15', { typing: true }), '15/');
    assert.deepEqual(gd.dateCommit('15/03/200 BC', '2201-01-01'), { action: 'set', iso: '2201-03-15', text: '15/03/200 BC' });
    assert.deepEqual(gd.dateCommit('', '2201-03-15'), { action: 'keep', iso: '2201-03-15', text: '15/03/200 BC' });
    assert.equal(gd.dateCommit('15/03/200', '2201-03-15').action, 'invalid');
    assert.match(gd.dateErrorText(), /^Enter a valid BC date: DD\/MM\/YYYY BC/);
  });
  inLang('tr', () => {
    assert.equal(gd.cleanDateInput('15/03/MÖ 200'), '15/03/MÖ 200');
    assert.deepEqual(gd.dateCommit('15/03/MÖ 200', '2201-01-01'), { action: 'set', iso: '2201-03-15', text: '15/03/MÖ 200' });
    assert.match(gd.dateErrorText(), /^Geçerli bir MÖ tarih yazın: GG\/AA\/MÖ YYYY/);
    assert.equal(gd.cleanDateInput('15/03/MÖ 200!'), '15/03/MÖ 200');
  });
});

test('ancient quick shifts roll BC years over and stop at stored bounds', () => {
  useEra('ancient', '2201-12-31');
  assert.equal(gd.shiftGameDate('2201-12-31', { days: 1 }), '2202-01-01');
  assert.equal(gd.shiftGameDate('2202-01-01', { days: -1 }), '2201-12-31');
  assert.equal(gd.shiftGameDate('2201-01-31', { months: 1 }), '2201-02-28');
  assert.equal(gd.shiftGameDate('2204-01-31', { months: 1 }), '2204-02-29');
  assert.equal(gd.shiftGameDate('2201-12-31', { months: 1 }), '2202-01-31');
  assert.equal(gd.shiftGameDate('0001-01-01', { days: -1 }), '');
  assert.equal(gd.shiftGameDate('2400-12-31', { days: 1 }), '');
  assert.equal(gd.shiftGameDate('2401-01-01', { days: 1 }), '');
  inLang('en', () => {
    assert.equal(gd.fmtGameDate(gd.shiftGameDate('2201-12-31', { days: 1 })), '01/01/199 BC');
  });
});

test('creation form and date chip expose era-aware controls and payload', () => {
  const landing = src('public/js/main-landing.js');
  assert.match(landing, /const era = el\('select\.input'/);
  assert.match(landing, /el\('option', \{ value: 'modern' \}/);
  assert.match(landing, /el\('option', \{ value: 'ancient' \}/);
  assert.match(landing, /era: era\.value === 'ancient' \? 'ancient' : 'modern'/);
  assert.match(landing, /api\.createSession\(body,/);

  const gamedate = src('public/js/gamedate.js');
  assert.match(gamedate, /eraOfSettings\(settings\)/);
  assert.match(gamedate, /maxLength: initialAncient \? 18 : 10/);
  assert.match(gamedate, /GG\/AA\/MÖ YYYY/);
  assert.match(gamedate, /hidden: ancient/);
  assert.match(gamedate, /min: ancient \? '0001-01-01' : '1000-01-01'/);
  assert.match(gamedate, /max: ancient \? '2400-12-31' : '9999-12-31'/);
});
