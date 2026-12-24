// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v47 A6 (basarim): dunya boyunda tek parcanin pay onizlemesi, sunucu
// acildiktan sonraki ilk cagrida da 2 saniyenin altinda (v46'da 5,7-9 sn). Ilk cagri surec basina bir kez olculebilir: pencere tekrari yoktur.
// Karar duvar saatiyle; CPU ve doluluk yalniz hata metninde. Sayilarin ayni kaldigini test/v47-a-onizleme.test.js sinar.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scene, box } from '../v46-toprak-ortak.js';
import { cpuAnlik, doluluk, isParcacigiMs } from './olcum.js';

export const ONIZLEME_MS = 2000; // bu makinede tek basina ilk cagri ~1,2 sn, sonrakiler ~0,6 sn

test('SPEC-v47 A6: dunya boyunda pay onizlemesi ilk cagrida 2 saniyenin altinda', () => {
  const c = scene({ countries: ['TUR', 'SYR'] });
  const [once, cpu0, t0] = [cpuAnlik(), isParcacigiMs(), performance.now()];
  const { shares } = c.act('gov:land', { piece: box(-179.9, -85, 179.9, 85), into: 'SYR' }).data;
  const ms = performance.now() - t0;
  const bilgi = `${Math.round(ms)} ms (cpu ${Math.round(isParcacigiMs() - cpu0)} ms, doluluk ${doluluk(once, cpuAnlik()).toFixed(2)})`;
  assert.ok(shares.length > 200);
  assert.ok(ms < ONIZLEME_MS, bilgi);
});
