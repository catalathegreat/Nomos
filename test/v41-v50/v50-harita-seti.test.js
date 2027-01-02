// Nomos: kurgusal Model BM kriz haritasi; zararsiz egitim yazilimi. settings.mapSet: komite olusturulurken secilen
// harita seti (Dünya / Antik Akdeniz). Yalniz olusturularda kaydedilir, session:update degistiremez; modern (bos) eski
// davranimi degistirmez.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  MAP_SET_MODERN, MAP_SET_CARTHAGEROME, normalizeMapSet, mapSetOf, countryBaseFile, BORDER_BASE_FILES,
} from '../../shared/border-base.js';
import { normalizeSettings, newSessionData, makeProfile, applyOp } from '../../server/ops.js';
import { isIlBase } from '../../shared/admin1.js';

const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';

function freshSession() {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  return newSessionData({ name: 'Harita Seti Krizi', admin });
}

test('harita seti: bos deger modern; baska herhangi bir string gecerli bir set kimligidir', () => {
  assert.equal(normalizeMapSet(''), '');
  assert.equal(normalizeMapSet(MAP_SET_CARTHAGEROME), MAP_SET_CARTHAGEROME);
  assert.equal(normalizeMapSet('50m'), '50m', 'bilinmeyen set de kendi kimligiyle kaydedilir');
  assert.equal(normalizeMapSet('romecarthage'), 'romecarthage');
  assert.equal(normalizeMapSet(null), '');
  assert.equal(normalizeMapSet(undefined), '');
  assert.equal(normalizeMapSet('IL'), 'IL');
});

test('harita seti: countryBaseFile, mapSet borderBase uzerine oncelikli', () => {
  assert.equal(countryBaseFile({ mapSet: MAP_SET_CARTHAGEROME }), '/data/maps/carthagerome/countries.geojson');
  assert.equal(countryBaseFile({ borderBase: 'il' }), '/data/countries-il.geojson');
  assert.equal(countryBaseFile({}), '/data/countries-50m.geojson');
  assert.equal(countryBaseFile(null), '/data/countries-50m.geojson');
  // borderBase 'il' olsa bile mapSet carthagerome ise carthagerome dosyasi
  assert.equal(countryBaseFile({ borderBase: 'il', mapSet: MAP_SET_CARTHAGEROME }), '/data/maps/carthagerome/countries.geojson');
  // diger (ithal) setler /data/maps/<set>/countries.geojson dogrusu kullanir
  assert.equal(countryBaseFile({ mapSet: 'romecarthage' }), '/data/maps/romecarthage/countries.geojson');
  assert.equal(countryBaseFile({ borderBase: 'il', mapSet: 'romecarthage' }), '/data/maps/romecarthage/countries.geojson');
  for (const f of Object.values(BORDER_BASE_FILES)) assert.ok(fs.existsSync(new URL(`../../public${f}`, import.meta.url)), f);
  assert.ok(fs.existsSync(new URL('../../public/data/maps/carthagerome/countries.geojson', import.meta.url)), 'carthagerome dosyasi var');
});

test('harita seti: mapSetOf session ayarindan okur', () => {
  assert.equal(mapSetOf({}), '');
  assert.equal(mapSetOf({ borderBase: 'il' }), '');
  assert.equal(mapSetOf({ mapSet: MAP_SET_CARTHAGEROME }), MAP_SET_CARTHAGEROME);
  assert.equal(mapSetOf(null), '');
});

test('harita seti: modern komite (mapSet yok) kayitte degismez; borderBase il korunur', () => {
  const s = freshSession();
  assert.equal('mapSet' in s.settings, false);
  const st = normalizeSettings({ mapSet: '' }, { borderBase: 'il' });
  assert.equal('mapSet' in st, false);
  assert.equal(st.borderBase, 'il');
});

test('harita seti: carthagerome kaydedilir; borderBase forzelenmez', () => {
  const st = normalizeSettings({ mapSet: MAP_SET_CARTHAGEROME });
  assert.equal(st.mapSet, MAP_SET_CARTHAGEROME);
  assert.equal('borderBase' in st, false);
  assert.equal(countryBaseFile(st), '/data/maps/carthagerome/countries.geojson');
});

test('harita seti: session:update ile degistirilemez', () => {
  const s = freshSession();
  const admin = s.profiles[0];
  assert.throws(() => applyOp(s, admin, { kind: 'session:update', patch: { settings: { mapSet: MAP_SET_CARTHAGEROME } } }), /degistirilemez|cannot be changed/);
  assert.equal('mapSet' in s.settings, false, 'session:update mapSet yazilmaz ve komite degismez');
  // olusturularda normalizeSettings araciliyla kaydedilebilir
  const created = normalizeSettings({ mapSet: MAP_SET_CARTHAGEROME }, freshSession().settings);
  assert.equal(created.mapSet, MAP_SET_CARTHAGEROME);
});

test('harita seti: carthagerome komitesi yeni tabani sayilir; il sahiplik degisikligi engellenmez', () => {
  const OLD_BASE_RE = /eski sınır verisini kullanıyor; önce Hesap menüsü › Komite › Sınırları illere oturt|This committee uses the old border data; first use Account menu › Committee › Fit borders to provinces/;
  const tryOp = (s, admin, kind, payload) => { try { applyOp(s, admin, { kind, ...payload }); return ''; } catch (e) { return e.message; } };

  // custom map set komitesi (borderBase yok, mapSet carthagerome) = yeni tabani
  const s = freshSession();
  s.settings = normalizeSettings({ mapSet: MAP_SET_CARTHAGEROME }, s.settings);
  const admin = s.profiles[0];
  assert.equal(isIlBase(s.settings), true, 'custom map set = yeni tabani');
  assert.equal('borderBase' in s.settings, false, 'borderBase yazilmaz');

  // eski taban komitesi: il sahiplik degisikligi reddedilir
  const old = freshSession();
  const oldAdmin = old.profiles[0];
  assert.equal(isIlBase(old.settings), false, 'eski taban = eski tabani');
  assert.match(tryOp(old, oldAdmin, 'country:update', { code: 'TUR-1', patch: { owner: 'SYR' } }), OLD_BASE_RE);

  // custom map set komitesi: il sahiplik degisikligi kabul edilir (eski taban hatasi vermez)
  assert.equal(tryOp(s, admin, 'country:update', { code: 'XRO-1', patch: { owner: 'SYR' } }), '', 'custom map set ile il sahibi degistirilebilir');
  assert.equal(s.countries['XRO-1'].owner, 'SYR', 'custom map set: il sahibi yazildi');
});
