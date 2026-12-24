// Zorby Map: kurgusal Model BM kriz haritasi; zararsiz egitim yazilimi. SPEC-v29 kabul 12 (basarim): en buyuk ulkelerde
// tek il aktarimi bos makinede 1,5 sn altinda. test/v29-il-aktar-geo.test.js'ten tasindi (v34): paralel takimin yuku duvar
// saatini 3,7 sn'ye kadar sisiriyordu, ana is parcacigi CPU'su 1,3-1,44 sn kaliyordu. Bu dosya npm test'in ikinci, seri
// asamasinda kosar (test/basarim/olcum.js). Karar duvar saatiyle; CPU ve doluluk yalniz hata metninde. Seri asamada da en
// agir il (CAN-634 -> GRL) bu dizustunde kosudan kosuya 0,86-1,44 sn (CPU duvarla ayni: frekans ve disaridan yuk); sure
// polyclip birlesim ve farkinda (BigNumber aritmetigi).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as turfNs from '@turf/turf';
import { cpuAnlik, doluluk, isParcacigiMs, bekle, PENCERE_BEKLEME_MS } from './olcum.js';

globalThis.turf = turfNs;
const M = await import('../../public/js/province-transfer.js');

const DATA = new URL('../../public/data/', import.meta.url);
const base = JSON.parse(fs.readFileSync(new URL('countries-il.geojson', DATA), 'utf8'));
const BASE_SIDES = base.features.map((f) => ({ key: f.id, geom: f.geometry }));
const fileCache = new Map();
const provincesOf = (a3) => {
  if (!fileCache.has(a3)) fileCache.set(a3, JSON.parse(fs.readFileSync(new URL(`admin1/${a3}.json`, DATA), 'utf8')).features);
  return fileCache.get(a3);
};
const prov = (f) => ({ code: f.id, geom: f.geometry });
const areaOf = (g) => (g ? M.areaOf(g) : 0);

export const IL_AKTAR_MS = 1500;
// Tekrar pencerelerinin test basina toplam bekleme butcesi: gercek bir yavaslamada test dakikalarca asili kalmasin, bir
// dakika icinde dussun (butce bitince kalan iller beklemesiz olculur)
export const BEKLEME_BUTCESI_MS = 60000;

test('kabul 12: en buyuk ulkelerde (RUS, CAN) tek il aktarimi 1,5 sn altinda (Node); buyuk cok parcali alicida da (GRL, CHN)', async () => {
  const worst = {};
  let beklenen = 0;
  // RUS -> CHN: Rusya'nin en buyuk bes ili (Yakutistan, Krasnoyarsk ...); obur kombinasyonlar ulkenin butun illeri
  const biggest = (a3, n) => provincesOf(a3).slice().sort((a, b) => areaOf(b.geometry) - areaOf(a.geometry)).slice(0, n);
  for (const [a3, to, list] of [['RUS', 'KAZ'], ['CAN', 'USA'], ['CAN', 'GRL'], ['RUS', 'CHN', biggest('RUS', 5)]]) {
    const recv = BASE_SIDES.find((s) => s.key === to);
    let max = { ms: -1 };
    for (const f of list || provincesOf(a3)) {
      // Seri asamada da disaridan yuk ya da dusuk frekans olabilir: siniri asan il artan aralikla en cok bes kez yeniden olculur,
      // en kucugu (yuk yalniz yavaslatir; sinir altindaki bir olcum bos makinede de sinir altindadir). Bekleme test basina butceli.
      let best = null;
      const denemeler = [];
      for (let i = 0; i <= PENCERE_BEKLEME_MS.length && !(best && best.ms < IL_AKTAR_MS); i++) {
        if (i) {
          const w = PENCERE_BEKLEME_MS[i - 1];
          if (beklenen + w > BEKLEME_BUTCESI_MS) break;
          await bekle(w);
          beklenen += w;
        }
        const c0 = cpuAnlik();
        const k0 = isParcacigiMs();
        const t0 = performance.now();
        const res = M.transferProvinces({ provinces: [prov(f)], sides: BASE_SIDES, receiver: recv });
        const ms = performance.now() - t0;
        const cpu = isParcacigiMs() - k0;
        const dolu = doluluk(c0, cpuAnlik());
        assert.ok(res.ok, `${f.id} ${res.why}`);
        const d = { ms: Math.round(ms), cpu: Math.round(cpu), dolu: Math.round(dolu * 100) };
        denemeler.push(d);
        if (!best || d.ms < best.ms) best = d;
      }
      if (best.ms > max.ms) max = { ...best, at: f.id, denemeler };
    }
    worst[`${a3}->${to}`] = max;
  }
  console.log('[v29 il aktar] en uzun tek il:', JSON.stringify(Object.fromEntries(Object.entries(worst).map(([k, w]) => [k, { ms: w.ms, cpu: w.cpu, at: w.at }]))));
  for (const [k, w] of Object.entries(worst)) {
    assert.ok(w.ms < IL_AKTAR_MS, `${k} ${w.at}: duvar ${w.ms} ms (sinir ${IL_AKTAR_MS}), ana is parcacigi CPU ${w.cpu} ms, makine %${w.dolu} dolu; denemeler ${JSON.stringify(w.denemeler)}`);
  }
});
