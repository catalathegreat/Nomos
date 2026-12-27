// v49 kol A, H-9: katman silme penceresi Ctrl+Z'nin geri getirdigini soyler; "kalıcı olarak" yalniz gercekten donmeyen yerlerde.
// Kurgusal Model BM kriz haritasi, zararsiz egitim yazilimi.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../../public/js/panels/layers.js', import.meta.url), 'utf8');

test('katman silme metni geri almayi iki dilde soyler, tavani asan icerikte soylemez', () => {
  assert.doesNotMatch(src, /öğe kalıcı olarak silinir|permanently deleted/);
  assert.match(src, /İçerikle birlikte sil \(\{n\} öğe; \{mod\}Z geri alır\)/);
  assert.match(src, /\(\{n\} items; \{mod\}Z undoes it\)/);
  assert.match(src, /undoable = deleteStepBytes\([^;]*<= UNDO_STEP_BYTES/);
  assert.match(src, /geri alınamayacak kadar büyük/);
});
