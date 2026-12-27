// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). v49 kol K2, kusur 3: secim ve hukumet olayi haberlerde okuyanin
// dilinde yazar (events[].textEn); iki dili tek metinde tasiyan eski kayit degismeden dogru okunur; elle yazilan olay tek kutudur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { country } from '../yardimcilar/v41-ortak.js';
import { GOV_LIMITS, eventPair, normalizeGov } from '../../shared/gov.js';

const D = '2026-03-01';
function voted(event = 'election', names = ['Yeşil']) {
  const c = country('middle');
  c.act('session:update', { patch: { settings: { gameDate: D } } });
  c.act('gov:update', { id: 'TUR', patch: { parties: names.map((name) => ({ name, inGov: true })) } });
  c.act('gov:politics', { id: 'TUR', event, rows: [] });
  return c;
}

test('secim ve hukumetin dusmesi iki alanda yazilir, her dil yalniz kendi cumlesini okur', () => {
  assert.deepEqual(voted().s.govs.TUR.events, [{ date: D, text: 'Seçim: hükümette Yeşil', textEn: 'Election: Yeşil in government' }]);
  assert.deepEqual(eventPair(voted('fell', []).s.govs.TUR.events[0]), ['Hükümet düştü', 'The government fell']);
  // sinira yakin uzun adlar: artik her cumle kendi sinirina bakar, kesilmez
  const long = voted('election', Array.from({ length: 4 }, (_, i) => `${'P'.repeat(90)}${i}`)).s.govs.TUR.events[0];
  assert.ok(long.text.length <= GOV_LIMITS.eventText && long.text.endsWith('P3') && long.textEn.endsWith(' in government'));
});

test('eski kayit: yan yana yazilmis iki dil gorunuste ayrilir, kart bayt bayt ayni kalir; elle yazilan metne dokunulmaz', () => {
  const old = { id: 'TUR', events: [{ date: D, text: 'Seçim: hükümette A / B, C / Election: A / B, C in government' }, { text: 'Hükümet düştü / The government fell' },
    { text: 'Hükümet düştü: yeni hükümette Sol / The government fell: Sol in the new government' }, { text: 'Seçim yapıldı / Election held' }, { text: 'Grev / Strike' },
    { text: 'Seçim: hükümette A / Election: B in government' }, { text: 'Seçim: hükümette ' }] };
  const card = normalizeGov(old);
  assert.equal(JSON.stringify(card.events), JSON.stringify(old.events.map((x) => ({ ...x, text: x.text.trim() }))));
  assert.deepEqual(card.events.map(eventPair), [['Seçim: hükümette A / B, C', 'Election: A / B, C in government'], ['Hükümet düştü', 'The government fell'],
    ['Hükümet düştü: yeni hükümette Sol', 'The government fell: Sol in the new government'], ['Seçim yapıldı', 'Election held'], ['Grev / Strike', 'Grev / Strike'],
    ['Seçim: hükümette A / Election: B in government', 'Seçim: hükümette A / Election: B in government'], ['Seçim: hükümette', 'Seçim: hükümette']]);
  assert.deepEqual(eventPair(null), ['', '']);
});

test('pencere: haber bandi ve olay listesi cifti okur; masa metni degistirince Ingilizcesi kalmaz', () => {
  const src = fs.readFileSync(new URL('../../public/js/gov-dialog.js', import.meta.url), 'utf8');
  assert.match(src, /gov-news-text', \{\}, t\(\.\.\.eventPair\(ev\)\)\)/);
  assert.equal((src.match(/eventPair\(row\)/g) || []).length, 2);
  // masanin kutusunun gonderdigi satir: yalniz metin
  const c = voted();
  const [{ date }] = c.s.govs.TUR.events;
  c.act('gov:update', { id: 'TUR', patch: { events: [{ date, text: 'Erken seçim' }] } });
  assert.deepEqual(c.s.govs.TUR.events, [{ date, text: 'Erken seçim' }]);
  assert.deepEqual(eventPair(c.s.govs.TUR.events[0]), ['Erken seçim', 'Erken seçim']);
});
