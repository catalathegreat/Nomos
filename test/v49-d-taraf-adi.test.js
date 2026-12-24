// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). v49 kol D, D-7: anlasma satirinda tarafin adi izleyicinin dilinde.
// Ordunun adi girisinin iki dilli adiyla ayniysa Ingilizcesi de gider; masanin elle yazdigi ad cevrilmez.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pactsForViewer, sideOf } from '../shared/pacts.js';

const state = (faction, profiles) => ({ factions: [{ id: 'f_suriye0001', parties: { profiles: ['p_giris000001', 'p_giris000002'], groups: [] }, ...faction }], profiles, items: [] });
const syr = { id: 'p_giris000001', role: 'delegate', displayName: 'Suriye', displayNameEn: 'Syria' };
const sent = (s) => pactsForViewer(s, [{ id: 'pk_1', kind: 'ceasefire', sides: ['f_suriye0001'], visibility: { mode: 'public' } }], () => true, () => true)[0].sides[0];

test('ordunun adi girisinin Turkce adiyla ayniysa Ingilizce karsiligi gider', () => {
  assert.deepEqual(sent(state({ name: 'Suriye' }, [syr])), { n: 'Suriye', e: 'Syria' });
  assert.deepEqual(sent(state({ name: ' Suriye ' }, [{ ...syr, id: 'p_giris000002' }])).e, 'Syria');
});

test('elle yazilan ad, baska tarafin girisi, Ingilizcesi bos giris ve masa hesabi ceviri getirmez', () => {
  for (const s of [state({ name: 'Suriye Ordusu' }, [syr]), state({ name: 'Suriye' }, [{ ...syr, id: 'p_giris000009' }]), state({ name: 'Suriye' }, [{ ...syr, displayNameEn: '' }]),
    state({ name: 'Suriye' }, [{ ...syr, role: 'admin' }]), state({ name: 'Suriye', parties: null }, [syr])]) {
    const side = sent(s);
    assert.equal(side.e, side.n);
  }
  assert.equal(sideOf(state({ name: 'Suriye', nameEn: 'Syrian side' }, [syr]), 'f_suriye0001').nameEn, 'Syrian side');
});
