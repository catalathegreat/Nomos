// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v25 dogrulamasi, gecis 3 dusuk bulgu duzeltmeleri
// (docs/denetim/v25-2026-11-26/DUZELTME.md, "Gecis 3"). Silme yarisi, bolme hizli alanlari ve gerisi kendi test dosyalarinda
// (v25-cekirdek-sunucu, v25-komutanlik-eylem, v25-birlik-bol); burada yalniz CSS kurallari. Gercek tarayici olcusu kayitta.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const ROOT = new URL('../', import.meta.url);
const read = (f) => fs.readFileSync(new URL(f, ROOT), 'utf8');
const zOf = (css, re) => { const m = re.exec(css); assert.ok(m, String(re)); return Number(/z-index:\s*(\d+)/.exec(m[0])[1]); };

test('agac (gecis 3): taraf satirinin alt yazisi ("7 komutanlik, 43 bagli") tek satirda kesilmez; iki satira kirilir', () => {
  const css = read('public/css/command.css');
  const rule = /\n\.cmd-lead > \.cmd-count \{[^}]*\}/.exec(css)[0];
  assert.ok(!/text-overflow: ellipsis/.test(rule) || /line-clamp: 2/.test(rule), rule);
  assert.match(rule, /white-space: normal/);
  assert.match(rule, /-webkit-line-clamp: 2/);
});

test('telefon (gecis 3): acik cekmece Ozellikler alt sayfasinin ustunde; alt sayfa 1050, cekmece ondan buyuk, ust cubuktan kucuk', () => {
  const map = read('public/css/map.css');
  const sheet = zOf(map, /#workspace > #right-panel \{[^}]*\}/);
  const phone = map.slice(map.indexOf('@media (max-width: 720px) {', map.indexOf('#workspace > #right-panel {')));
  const drawer = zOf(phone, /body:not\(\.left-collapsed\) #workspace > #left-panel \{[^}]*\}/);
  assert.equal(sheet, 1050);
  assert.ok(drawer > sheet && drawer < 1100, `cekmece ${drawer}`);
  const bb = zOf(read('public/css/bottombar.css'), /body\.zm-bb:not\(\.left-collapsed\) #left-panel\s*\{[^}]*\}/);
  assert.ok(bb > sheet && bb < 1100, `alt cubuklu rolde cekmece ${bb}`);
});
