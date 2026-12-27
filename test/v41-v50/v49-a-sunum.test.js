// v49 kol A, H-1: sunum acikken yenilenen sekme yine sunumda acilir (projeksiyonda gizli harita gorunmez). Isaret yalniz bu
// sekmede ve bu komitede; sunumdan cikis ve oturum kapanisi siler. Kurgusal Model BM kriz haritasi, zararsiz egitim yazilimi.
import '../yardimcilar/taraf-dom.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const shell = await import('../../public/js/shell.js');
const { clearAuth } = await import('../../public/js/api.js');
const main = readFileSync(new URL('../../public/js/main-app.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('isaret komiteye bagli; bos kimlik ve oturum kapanisi siler', () => {
  shell.keepPresenting('s_bir');
  assert.equal(shell.keptPresenting('s_bir'), true);
  assert.equal(shell.keptPresenting('s_iki'), false);
  assert.equal(shell.keptPresenting(''), false);
  shell.keepPresenting('');
  assert.equal(shell.keptPresenting('s_bir'), false);
  shell.keepPresenting('s_bir');
  clearAuth();
  assert.equal(shell.keptPresenting('s_bir'), false);
});

test('yalniz "Sunum kipi" yazar, cikis siler; acilista kabuk gosterilmeden uygulanir', () => {
  assert.equal((main.match(/keepPresenting\(store\.raw\.session\.id\)/g) || []).length, 1);
  assert.match(main, /export async function startPresenting\(\)[\s\S]*?if \(!ok\) return;\n  keepPresenting\(/);
  assert.match(main, /function renderPresenting\(on\) \{\n  if \(!on\) keepPresenting\(''\);/);
  const at = main.indexOf('  resumePresenting();');
  assert.ok(at > 0 && at < main.indexOf("$('#screen-app').hidden = false"), 'ilk kareden once');
  assert.doesNotMatch(readFileSync(new URL('../../public/js/printmap.js', import.meta.url), 'utf8'), /keepPresenting/, 'yazdirmanin gecici sunumu yazmaz');
});
