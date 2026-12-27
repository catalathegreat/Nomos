// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). v49 F-7 (demo simgesi internetsiz 404 almasin) ve F-4 (aciklamadaki adres).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import '../yardimcilar/v25-komutanlik-ortak.js';
const { getIconDef, renderIcon, standInArt } = await import('../../public/js/icons.js');
const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('F-7: demo komitesinin her simgesi uygulamanin kendi cizimi; hicbiri /mymaps/ istemez', () => {
  const keys = [...read('tools/seed_demo.mjs').matchAll(/icon: \{ key: '([^']+)'/g)].map((m) => m[1]);
  assert.ok(keys.length >= 5);
  for (const key of keys) {
    assert.equal(getIconDef(key).kind, 'zm', key);
    assert.ok(!renderIcon({ key, color: '#0097a7' }).html.includes('/mymaps/'), key);
  }
});

test('F-7: inmeyen My Maps simgesi uygulamadaki karsiligiyla cizilir; karsiligi yoksa igne', () => {
  assert.equal(standInArt('1591'), getIconDef('zm:hq').art);
  const pin = standInArt('99999');
  assert.ok(pin && pin !== standInArt('1591'));
});

test('F-4: oge ve ulke aciklamasi bultenin baglanti yardimcisindan gecer, HTML olarak yazilmaz', () => {
  const src = read('public/js/panels/inspector.js');
  assert.equal(src.match(/div\.insp-desc', \{\}, linkNodes\(desc\)\)/g).length, 2);
  assert.ok(!/insp-desc'[^\n]*innerHTML/.test(src));
  assert.match(src, /linkLine\(input\)/);
});
