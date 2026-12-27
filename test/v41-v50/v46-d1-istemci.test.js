// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v46 O1, istemci: parca kart yamasi (govs.set) eldeki karta
// birlesir; O4: dusecek kaydin onceden ve sonradan yazilan metni.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { store } from '../yardimcilar/v25-komutanlik-ortak.js';

const { dropText, droppedText } = await import('../../public/js/round-text.js');

test('parca yama: degisen alan yenilenir, kalkan alan silinir, otekiler ayni nesne; elde olmayan kart dogmaz; panel haberdar olur', () => {
  const real = { f: {} };
  store.setState({ ...store.raw, govs: { TUR: { id: 'TUR', real, notes: 'eski', econ: { gdp: 1 } } } });
  const old = store.raw.govs.TUR;
  let seen = null;
  const off = store.on('change', (d) => { seen = d; });
  store.applyPatch({ rev: 2, govs: { upsert: [], remove: [], set: [{ id: 'TUR', set: { econ: { gdp: 2 } }, unset: ['notes'] }, { id: 'SYR', set: { notes: 'x' } }] } });
  off();
  assert.deepEqual(store.raw.govs, { TUR: { id: 'TUR', real: { f: {} }, econ: { gdp: 2 } } });
  assert.notEqual(store.raw.govs.TUR, old, 'yeni nesne: onbellekler kimlige bakar');
  assert.equal(store.raw.govs.TUR.real, real);
  assert.deepEqual([seen.govs.upsert, seen.meta], [['TUR'], false]);
});

test('kayit noktasi metinleri', () => {
  assert.match(dropText('Açılış'), /'Açılış'/);
  assert.equal(droppedText({}), '');
  assert.match(droppedText({ dropped: { name: 'Açılış', nameEn: '' } }), /'Açılış'/);
});
