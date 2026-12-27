// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v27 2.5 (basarim): su iceren 120 x 120
// cephenin arazi adimi bos makinede sinirin altinda ve olay dongusunu 100 ms'den uzun tutmaz. Birlik sayilari ve catisma
// soyut oyun puanidir. test/v27-kiyi.test.js'ten tasindi (v34): paralel takimin yuku 6 iscili adimi sinira yaklastiriyordu.
// Bu dosya npm test'in ikinci, seri asamasinda kosar (test/basarim/olcum.js). Ag yok: dosemeler tools/cephe-hiz.mjs'in
// belirlenimci sahte fetch'iyle uretilir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { createTerrain } from '../../server/terrain.js';
import { terrainForBattle } from '../../server/battle-terrain.js';
import { cepheKur, sahteFetch, alcakYukseklik } from '../../tools/cephe/cephe-hiz.mjs';
import { cpuAnlik, doluluk, bekle, PENCERE_BEKLEME_MS } from './olcum.js';

// Kiyi senaryolarinin sinirlari (SPEC-v27 2.5): canli sunucuda hedef 2,5 sn ve 3 sn (bosta 0,6-0,85 sn olculdu)
export const KIYI_ARAZI_MS = 2500;
export const UC_ARAZI_MS = 3000;

async function sureOlc(kur, fetchImpl) {
  const { s, op, ops } = await cepheKur(kur);
  const sides = ops.battleSides(s, op);
  const T = createTerrain({ fetchImpl });
  const helpers = { farPair: T.farPair, pointTerrain: T.pointTerrain, pairMany: T.pairMany, unitTypes: s.unitTypes };
  await terrainForBattle({ a: sides.a.slice(0, 2), b: sides.b.slice(0, 2) }, T.pairTerrain, 15000, helpers); // dosemeler bellege
  const h = monitorEventLoopDelay({ resolution: 5 });
  h.enable();
  const t0 = performance.now();
  const out = await terrainForBattle(sides, T.pairTerrain, 15000, helpers);
  const ms = performance.now() - t0;
  h.disable();
  return { out, ms, gecikme: h.max / 1e6 };
}

test('SPEC-v27 2.5: su iceren 120 x 120 cephenin arazi adimi sinirin altinda (kiyi, alcak bogaz, 81 enlem, 180. meridyen)', async () => {
  for (const [ad, kur, f, sinir] of [
    ['kiyi', { enlem: 40.0, boylam: 49.45, aralik: 0.08 }, sahteFetch(), KIYI_ARAZI_MS],
    ['bogaz', { enlem: 41.05, boylam: 29.0, aralik: 0.06 }, sahteFetch(alcakYukseklik), KIYI_ARAZI_MS],
    ['81 enlem', { enlem: 81.0, boylam: 57.25, aralik: 0.3 }, sahteFetch(), UC_ARAZI_MS],
    ['180. meridyen', { enlem: -16.8, boylam: 179.96, aralik: 0.07 }, sahteFetch(alcakYukseklik), UC_ARAZI_MS],
    ['meridyeni kesen', { enlem: -16.8, boylam: 179.97, aralik: -359.93 }, sahteFetch(alcakYukseklik), UC_ARAZI_MS],
  ]) {
    // Seri asamada da disaridan anlik yuk olabilir: olcum asarsa artan aralikla en cok bes pencere (olcum.js)
    const pencereler = [];
    let olcum;
    for (let p = 0; p <= PENCERE_BEKLEME_MS.length; p++) {
      if (p) await bekle(PENCERE_BEKLEME_MS[p - 1]);
      const c0 = cpuAnlik();
      olcum = await sureOlc(kur, f);
      pencereler.push({ ms: Math.round(olcum.ms), gecikme: Math.round(olcum.gecikme), dolu: Math.round(doluluk(c0, cpuAnlik()) * 100) });
      if (olcum.ms < sinir && olcum.gecikme < 100) break;
    }
    const { out, ms, gecikme } = olcum;
    const iz = `pencereler (ms, olay dongusu, makine %dolu; testin kendi 6 iscisi dahil) ${JSON.stringify(pencereler)}`;
    assert.equal(Object.keys(out).length, 120 * 120, ad);
    assert.ok(Object.values(out).some((x) => x.waterA || x.waterB), `${ad}: su var`);
    assert.ok(ms < sinir, `${ad}: arazi adimi ${Math.round(ms)} ms (sinir ${sinir}); ${iz}`);
    assert.ok(gecikme < 100, `${ad}: olay dongusu ${Math.round(gecikme)} ms gecikti; ${iz}`);
  }
});
