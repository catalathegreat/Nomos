// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v26 4.4 (basarim): 120 x 120 yakin cephenin
// arazi adimi bos makinede sure sinirinin altinda ve olay dongusunu 100 ms'den uzun tutmaz. Birlik sayilari ve catisma soyut
// oyun puanidir. test/v26-cephe-hiz.test.js'ten tasindi (v34): SPEC-v27 2.5 ile ayni olcu, tekrar penceresi yoktu; paralel
// takimin yukunde dusme adayiydi. Bu dosya npm test'in ikinci, seri asamasinda kosar (test/basarim/olcum.js). Ag yok:
// dosemeler tools/cephe-hiz.mjs'in belirlenimci sahte fetch'iyle uretilir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { createTerrain } from '../../server/terrain.js';
import { terrainForBattle } from '../../server/battle-terrain.js';
import { cepheKur, sahteFetch } from '../../tools/cephe/cephe-hiz.mjs';
import { cpuAnlik, doluluk, bekle, PENCERE_BEKLEME_MS } from './olcum.js';

// Sure siniri (SPEC-v26 4.4): 120 x 120, 7 km, sahte dosemeler bellekte. Bu makinede tek basina ~0,5 sn
export const CEPHE_ARAZI_MS = 2500;

const fetchImpl = sahteFetch();

// 120 x 120, 7 km (v25 dogrulama-sayi-2 bolum 5): sahte dosemeler once bellege alinir
async function cephe(aralik = 0.08) {
  const { s, op, ops } = await cepheKur({ aralik });
  const sides = ops.battleSides(s, op);
  const T = createTerrain({ fetchImpl });
  const helpers = { farPair: T.farPair, pointTerrain: T.pointTerrain, pairMany: T.pairMany, unitTypes: s.unitTypes };
  await terrainForBattle({ a: sides.a.slice(0, 2), b: sides.b.slice(0, 2) }, T.pairTerrain, 15000, helpers);
  return { sides, T, helpers };
}

async function olc() {
  const { sides, T, helpers } = await cephe();
  const h = monitorEventLoopDelay({ resolution: 5 });
  h.enable();
  const t0 = performance.now();
  const out = await terrainForBattle(sides, T.pairTerrain, 15000, helpers);
  const ms = performance.now() - t0;
  h.disable();
  return { out, ms, gecikme: h.max / 1e6 };
}

test('SPEC-v26 4.4: 120 x 120 yakin cephenin arazi adimi sure sinirinin altinda; olay dongusu 100 ms altinda', async () => {
  // Seri asamada da disaridan anlik yuk olabilir: olcum asarsa artan aralikla en cok bes pencere (olcum.js)
  const pencereler = [];
  let olcum;
  for (let p = 0; p <= PENCERE_BEKLEME_MS.length; p++) {
    if (p) await bekle(PENCERE_BEKLEME_MS[p - 1]);
    const c0 = cpuAnlik();
    olcum = await olc();
    pencereler.push({ ms: Math.round(olcum.ms), gecikme: Math.round(olcum.gecikme), dolu: Math.round(doluluk(c0, cpuAnlik()) * 100) });
    if (olcum.ms < CEPHE_ARAZI_MS && olcum.gecikme < 100) break;
  }
  const { out, ms, gecikme } = olcum;
  const iz = `pencereler (ms, olay dongusu, makine %dolu; testin kendi iscileri dahil) ${JSON.stringify(pencereler)}`;
  assert.equal(Object.keys(out).length, 120 * 120);
  assert.ok(Object.values(out).every((x) => x.available === true), 'hicbir cift sureye takilmadi');
  assert.ok(ms < CEPHE_ARAZI_MS, `arazi adimi ${Math.round(ms)} ms (sinir ${CEPHE_ARAZI_MS}); ${iz}`);
  assert.ok(gecikme < 100, `olay dongusu ${Math.round(gecikme)} ms gecikti; ${iz}`);
});
