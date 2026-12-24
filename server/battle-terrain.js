// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Catismanin arazi on adimi (SPEC-v25 12 ile
// server/realtime.js'ten tasindi; realtime.js ayni adlari yeniden disa aktarir). SPEC-v25 6.2: yakin / uzak cift ayrimi burada.
import { haversineKm } from '../shared/combat.js';
import { CONTACT_KM } from '../shared/combat-tables.js';
import { unitCategory } from '../shared/units.js';

// Istemcinin op zaman asimi 20 sn (public/js/api.js): arazi verisi bundan once biter, yetismeyen ciftler duz arazi sayilir
export const TERRAIN_WAIT_MS = 15000;
const TERRAIN_PARALLEL = 8;
const FAR_CHUNK = 2000; // bu kadar uzak ciftten sonra olay dongusune nefes payi

const GROUND = ['infantry', 'vehicle', 'sea'];

// Ikonun gorus hattina bakan en uzun menzili (SPEC-v25 6.2): en az temas mesafesi; 'direct' satirlar ve yer hedefi onceligi
// 0'dan buyuk hava savunma. Menzil ve oncelik motorla ayni kural (combat-factors.js): turun kendi degeri, yoksa kategorinin.
// Oteki ates bicimleri gorus, egim ve su kaydini okumaz. types: Map kimlik -> tur
export function losReach(item, types) {
  let km = CONTACT_KM;
  for (const row of item && Array.isArray(item.forces) ? item.forces : []) {
    const type = row && row.count > 0 ? types.get(row.typeId) : null;
    const cat = type ? unitCategory(type.category) : null;
    if (!cat || (cat.fire !== 'direct' && cat.fire !== 'aa')) continue;
    if (cat.fire === 'aa') {
      const own = type.targets && typeof type.targets === 'object' ? type.targets : {};
      const pri = (k) => (Number.isFinite(own[k]) && own[k] >= 0 ? own[k] : cat.targets[k]);
      if (!GROUND.some((k) => pri(k) > 0)) continue;
    }
    km = Math.max(km, Number.isFinite(type.rangeKm) && type.rangeKm >= 0 ? type.rangeKm : cat.rangeKm);
  }
  return km;
}

// battle:simulate on adimi (SPEC-v5 4): karsilikli her oge cifti icin arazi verisi. Anahtar "<A ogesi>|<B ogesi>",
// a her zaman A yanindaki ogedir. Alinamayan ya da sureye yetismeyen cift listede olmaz; motor onu duz arazi sayar.
// SPEC-v11: plan (temasa ilerleme, ops.js battleSides) varsa arazi ikonun planlanan noktasi icin istenir: gorus,
// yukseklik ve siper catismanin gececegi yere gore hesaplanir. Plan yoksa ikonun kendi koordinati (eskisi gibi).
// helpers (SPEC-v25 6.2): { farPair, pointTerrain, unitTypes } ya da null (motor vermiyorsa; server/war-runner.js). Verilirse
// yalniz dogrudan ates menzilindeki (losReach) ciftler pairTerrain ile, en yakindan uzaga istenir; otekilere iki ucun kendi
// verisi yeter (konum basina bir kez). Sure yetmezse yalniz en uzak yakin ciftler duz kalir. null: bugunku yol.
// SPEC-v26 4.3: helpers.pairMany(list, { stop, onResult }) varsa (server/terrain.js) ve isci yolunu kabul ederse, ilk TERRAIN_PARALLEL
// yakin cift bugunku gibi, kalanlari tek istekle (iscilerde) hesaplanir. Ilk ciftlerin bugunku yoldan gitmesi dosemelerin istenme
// sirasini korur (ag hatasindan sonra hangi dosemenin alinamayacagi bu siraya baglidir). Sonuc bayt bayt ayni. SPEC-v27 2.1:
// ulke sorgusunun cevabi yalniz noktaya bagli; sorgu sirasi sonucu etkilemez. SPEC-v27 2.9: head (ilk TERRAIN_PARALLEL cift) ve points
// (uzak ciftlerin konumlari) yalniz genis kumenin piksel planina girer; sonucu ve istekleri degistirmez.
export async function terrainForBattle({ a, b, plan = null }, pairTerrain, waitMs = TERRAIN_WAIT_MS, helpers = null) {
  const out = {};
  const planned = plan && plan.positions instanceof Map ? plan.positions : null;
  const pos = (it) => {
    const p = planned ? planned.get(it.id) : null;
    return p ? { lat: p.lat, lng: p.lng } : { lat: it.geometry.coordinates[1], lng: it.geometry.coordinates[0] };
  };
  const { pairs, far } = helpers ? splitPairs(a, b, pos, helpers) : { pairs: a.flatMap((x) => b.map((y) => [x, y])), far: [] };
  let stopped = false;
  const jobs = [];
  const runAll = (list, work) => {
    let next = 0;
    const worker = async () => {
      while (!stopped && next < list.length) await work(list[next++]);
    };
    jobs.push(...Array.from({ length: Math.min(TERRAIN_PARALLEL, list.length) }, worker));
  };
  const points = new Map(); // "enlem,boylam" -> pointTerrain sonucu
  const keyOf = (p) => `${p.lat},${p.lng}`;
  const spots = new Map();
  if (far.length) {
    for (const { p, q } of far) { spots.set(keyOf(p), p); spots.set(keyOf(q), q); }
    runAll([...spots], async ([key, p]) => {
      try { points.set(key, await helpers.pointTerrain(p)); } catch (e) { console.warn(`[savas] arazi verisi alınamadı: ${e.message}`); }
    });
  }
  const nearWork = async ([x, y]) => {
    let data = null;
    try { data = await pairTerrain(pos(x), pos(y)); } catch (e) { console.warn(`[savas] arazi verisi alınamadı: ${e.message}`); }
    if (data && !stopped) out[`${x.id}|${y.id}`] = data;
    // Onbellekten gelen cift hesaplari zincirlenir: her ciftten sonra olay dongusune nefes payi (buyuk catisma 1600 cift)
    await new Promise((resolve) => { setImmediate(resolve); });
  };
  const rest = pairs.slice(TERRAIN_PARALLEL);
  const many = helpers && typeof helpers.pairMany === 'function' && rest.length
    ? helpers.pairMany(rest.map(([x, y]) => [pos(x), pos(y)]), {
      // SPEC-v27 2.9: genis kumenin planina ilk ciftler ve uzak ciftlerin konumlari da
      head: pairs.slice(0, TERRAIN_PARALLEL).map(([x, y]) => [pos(x), pos(y)]),
      points: [...spots.values()],
      stop: () => stopped,
      onResult: (i, data) => { if (data && !stopped) out[`${rest[i][0].id}|${rest[i][1].id}`] = data; },
    }) : null;
  if (many) {
    runAll(pairs.slice(0, TERRAIN_PARALLEL), nearWork);
    jobs.push(many.catch((e) => { console.warn(`[savas] arazi verisi alınamadı: ${e.message}`); }));
  } else {
    runAll(pairs, nearWork);
  }
  let timer;
  await Promise.race([
    Promise.all(jobs),
    new Promise((resolve) => { timer = setTimeout(resolve, waitMs); }),
  ]);
  clearTimeout(timer);
  stopped = true;
  for (let i = 0; i < far.length; i++) {
    const { x, y, p, q } = far[i];
    const pa = points.get(keyOf(p));
    const pb = points.get(keyOf(q));
    const data = pa && pb ? helpers.farPair(p, q, pa, pb) : null;
    if (data) out[`${x.id}|${y.id}`] = data;
    if (i % FAR_CHUNK === FAR_CHUNK - 1) await new Promise((resolve) => { setImmediate(resolve); });
  }
  return out;
}

// Ciftleri ikiye ayirir: pairs [x, y] (gorus hatti gereken, en yakindan uzaga), far [{ x, y, p, q }] (p, q konumlar)
function splitPairs(a, b, pos, { unitTypes }) {
  const types = new Map((unitTypes || []).map((u) => [u.id, u]));
  const spot = (it) => ({ it, at: pos(it), reach: losReach(it, types) });
  const bs = b.map(spot);
  const near = [];
  const far = [];
  for (const x of a.map(spot)) {
    for (const y of bs) {
      const km = haversineKm(x.at, y.at);
      if (km > Math.max(x.reach, y.reach) + 0.01) far.push({ x: x.it, y: y.it, p: x.at, q: y.at }); // pay: kayit mesafeyi 2 haneye yuvarlar
      else near.push([km, x.it, y.it]);
    }
  }
  near.sort((m, n) => m[0] - n[0]);
  return { pairs: near.map(([, x, y]) => [x, y]), far };
}
