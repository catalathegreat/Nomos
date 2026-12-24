// Zorby Map: kurgusal Model BM kriz haritasi; zararsiz egitim yazilimi. Hazir katalog penceresinin yuksekligi icerikten
// bagimsizdir: arama listeyi kisaltinca ortalanmis pencere kuculup "Seçilenleri ekle" dugmesi tiklama sirasinda kaymaz
// (Firefox s20 kopmasinin urun tarafi; senaryo tarafi 4788de4). Kaynak sozlesmesi: tarayicida olcum ayrica yapildi.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const css = fs.readFileSync(new URL('../public/css/war.css', import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('katalog penceresi sabit yukseklikte: height ekran yuksekligine bagli, icerige degil', () => {
  const rule = css.match(/\.modal\.kat-modal\s*\{([^}]*)\}/);
  assert.ok(rule, '.modal.kat-modal kurali var');
  const body = rule[1];
  assert.match(body, /(^|;)\s*height:\s*min\(\s*\d+px,\s*calc\(100vh - \d+px\)\s*\)/, 'vh ile sabit yukseklik');
  assert.match(body, /height:\s*min\(\s*\d+px,\s*calc\(100dvh - \d+px\)\s*\)/, 'telefon icin dvh');
  assert.doesNotMatch(body, /height:\s*auto/, 'icerige gore degil');
});
