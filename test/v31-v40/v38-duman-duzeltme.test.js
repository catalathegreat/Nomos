// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). v38 kisim 2 duman duzeltmeleri
// (docs/denetim/v38-2026-12-15/duman-duzeltme.md). Kaynak metni testleri: tarayici kodu Node'da calistirilmaz.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('s15: Dunya bolumunun yuklenme hatasi sayfa yenilenirken basilmaz, basilirsa ad ve ileti dize olarak yazilir', () => {
  const src = read('public/js/main-app.js');
  assert.match(src, /import \{[^}]*\bpageLeaving\b[^}]*\} from '\.\/leaving\.js';/);
  const line = src.split(/\r?\n/).find((l) => l.includes("import('../yardimcilar/world-panel.js')"));
  assert.ok(line, 'world-panel dinamik import satiri');
  // Firefox dil degisimi yenilemesinde inen modulu "error loading dynamically imported module" ile reddeder
  assert.match(line, /\(e\) => \{ if \(pageLeaving\(\)\) return; console\.error\(`\[main\] \.\/world-panel\.js yüklenemedi: \$\{loadErrorText\(e\)\}`\)/);
  // Hata nesnesi ikinci arguman olarak verilmez (otomasyon "JSHandle@object" diye ozetler)
  assert.doesNotMatch(src, /console\.error\([^\n]*yüklenemedi[^\n]*`, (?:e|r\.reason)\)/);
});
