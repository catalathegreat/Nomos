// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). v49 kol G, Z-3: kayda ya da otomatik yedege donus herkese tek satir;
// delegeye kaydin adi ve donduren gitmez. Tarihin geri alinmasi oteki masaya da soylenir. Islemi yapan sekmeye ikinci bildirim gitmez.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { mapNotice } from '../../server/map-notice.js';
import { ROOT, TAB, SIFRE, ac, bagla, bekle, giris, kadar, komite, op, tmp } from '../yardimcilar/v49-e-ortak.js';

test('kayda donus ve tarihi geri alma: kim ne okur', async (t) => {
  const { base } = await ac(t, tmp(t, 'nomos-v49g-'));
  const k = await komite(base);
  const bir = await bagla(t, base, (await giris(base, k.code)).j.token);
  assert.ok((await op(bir, 'profile:create', { username: 'masa2', displayName: 'İkinci Masa', displayNameEn: 'Second Desk', role: 'admin', password: SIFRE })).ok);
  for (const [username, role] of [['kuzey', 'delegate'], ['basin', 'observer']]) assert.ok((await op(bir, 'profile:create', { username, displayName: username, role, password: SIFRE })).ok);
  const iki = await bagla(t, base, (await giris(base, k.code, 'masa2')).j.token, `${TAB}2`);
  const del = await bagla(t, base, (await giris(base, k.code, 'kuzey')).j.token, `${TAB}3`);
  const goz = await bagla(t, base, (await giris(base, k.code, 'basin')).j.token, `${TAB}4`);
  const all = { bir, iki, del, goz };
  const got = Object.fromEntries(Object.keys(all).map((n) => [n, []]));
  const ham = { del: '', goz: '' };
  const gecmis = [];
  for (const [n, c] of Object.entries(all)) { c.s.on('notice', ({ id: _id, day: _day, was: _was, ...m }) => got[n].push(m)); if (ham[n] !== undefined) c.s.onAny((...a) => { ham[n] += JSON.stringify(a); }); }
  bir.s.on('history', (h) => gecmis.push(h.undo));
  const tarih = (c, gameDate) => op(c, 'session:update', { patch: { settings: { gameDate } } });
  const temiz = () => { for (const l of Object.values(got)) l.length = 0; };

  await tarih(bir, '2027-04-15');
  const kayit = await op(iki, 'snapshot:create', { name: 'GIZLIAD', nameEn: 'SECRETNAME' });
  assert.ok(kayit.ok, JSON.stringify(kayit));
  await tarih(bir, '2028-04-14');
  await bekle(200);
  assert.deepEqual(Object.values(got).flat(), [], 'tarih ilerlerken haber yok');

  // tarihi geri alma: yalniz oteki masa
  assert.ok((await op(bir, 'history:undo')).ok);
  await kadar(() => got.iki.length, 5000, 'tarih haberi');
  await bekle(150);
  assert.deepEqual([got.bir, got.del, got.goz], [[], [], []]);
  assert.deepEqual(got.iki.map((m) => [m.code, m.message, m.messageEn]), [['dateBack', 'Oyun tarihi geri alındı: 15/04/2027 (Kriz Masası)', 'The game date was moved back: 15/04/2027 (Crisis Staff)']]);
  await op(bir, 'history:redo');
  temiz();

  // kayda donus: herkese tek satir
  const donus = await op(iki, 'snapshot:restore', { id: kayit.data.snapshot.id });
  assert.ok(donus.ok, JSON.stringify(donus));
  await kadar(() => got.bir.length && got.del.length && got.goz.length, 5000, 'donus haberi');
  await bekle(150);
  assert.deepEqual(got.iki, []);
  for (const n of ['del', 'goz']) assert.deepEqual(got[n], [{ code: 'mapRestored', message: 'Harita bir kayda döndürüldü, oyun tarihi 15/04/2027', messageEn: 'The map was returned to a save point, game date 15/04/2027' }]);
  assert.deepEqual(got.bir, [{ code: 'mapRestored', message: 'İkinci Masa haritayı "GIZLIAD" kaydına döndürdü (15/04/2027). Geri alma geçmişi silindi.',
    messageEn: 'Second Desk returned the map to "SECRETNAME" (15/04/2027). Undo history cleared.' }]);
  assert.equal(gecmis.at(-1), 0, 'gecmis gercekten silindi');
  for (const x of Object.values(ham)) assert.doesNotMatch(x, /GIZLIAD|SECRETNAME/);
});

test('metin: tarihsiz komite, otomatik yedek, tek dilli ad, reddedilen ve ilgisiz islem', () => {
  const s = (gameDate) => ({ settings: gameDate ? { gameDate } : {} });
  const me = { username: 'm', displayName: 'Masa' };
  const res = (action, more = {}) => ({ log: { action, title: 'Ad', titleEn: '' }, ...more });
  const a = mapNotice(s(''), me, res('snapshot:restore'), '2027-01-01');
  assert.deepEqual([a.others.message, a.others.messageEn], ['Harita bir kayda döndürüldü', 'The map was returned to a save point']);
  assert.match(a.staff.messageEn, /^Masa returned the map to "Ad"\. Undo/);
  const b = mapNotice(s('2027-01-02'), me, { log: { action: 'backup:restore', title: 'Otomatik yedek 20.12.2026', titleEn: 'Automatic backup 20/12/2026' } }, '');
  assert.match(b.staff.message, /"Otomatik yedek 20\.12\.2026" kaydına döndürdü \(02\/01\/2027\)/);
  assert.equal(mapNotice(s('2027-01-01'), me, res('snapshot:restore', { readOnly: true }), '2028-01-01'), null);
  for (const [now, was] of [['2027-01-01', '2027-01-01'], ['2027-01-02', '2027-01-01'], ['', '2027-01-01'], ['2027-01-01', '']]) assert.equal(mapNotice(s(now), me, res('session:update'), was), null);
  const app = fs.readFileSync(path.join(ROOT, 'public/js/main-app.js'), 'utf8');
  assert.match(app, /info\.code === 'mapRestored' \|\| info\.code === 'dateBack'\)\) backNews\.notice\(info\)/);
});
