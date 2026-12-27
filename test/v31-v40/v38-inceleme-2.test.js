// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v38 Kisim 2 bagimsiz inceleme (inceleme-2): taraf
// rengi tonlardan biri degilse ("Başka renk…" ya da eski komitenin ozel rengi) kullaniciya hex kodu yazilmaz, "Özel renk" yazar.
// Sahte DOM ve soket taraf-dom.mjs'te.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../yardimcilar/taraf-dom.mjs';

const { toneName } = await import('../../public/js/panels/party-ui.js');

test('inceleme-2 D2: ton adi; ton disi renkte hex degil "Özel renk"; eski gri "Gri"', () => {
  assert.equal(toneName('#2563eb'), 'Mavi');
  assert.equal(toneName('#64748b'), 'Gri', 'eski gri taraf adini korur');
  for (const c of ['#12ab34', '#ABCDEF', '#123']) {
    const name = toneName(c);
    assert.equal(name, 'Özel renk', c);
    assert.doesNotMatch(name, /#|[0-9A-F]{3,6}/);
  }
});
