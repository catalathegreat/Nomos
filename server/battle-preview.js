// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Catisma penceresindeki "Kabaca güç" cubugunun sunucu yani (v50).
// Motor girdisi "Simüle et" ile AYNI yoldan kurulur (battleSides, yol denetimi, terrainForBattle, battleInput): durus, arazi, tahkimat,
// cephane, ikmal, tecrube, sorti, ihtiyat, saat ve hava ayrica yazilmaz. Motor kalici bir iscide birkac sabit tohumla denenir; sonuc yalniz
// iki yanin oranidir. Hicbir sey saklanmaz, catismanin kendisine (server/war-runner.js prepare) dokunulmaz.
import { Worker } from 'node:worker_threads';
import { OpError } from './ops-helpers.js';
import { battleSides, battleInput } from './ops-war.js';
import { fillAdvance, terrainHelpers, workerEngineUrl, warHeapMbFromEnv, COMBAT_ENGINE_URL } from './war-runner.js';
import { slimBattle } from './battle-preview-core.js';
import { monoNow } from './clock.js';

// Ilk yanit araziyi en cok bu kadar bekler (elde olan doseme hemen gelir); gelmediyse cubuk arazisiz baslar ve istemci wait ile yeniden sorar
export const PREVIEW_QUICK_MS = 150;
export const PREVIEW_WAIT_MS = 8000;
export const PREVIEW_TIMEOUT_MS = 10000;
const IDLE_MS = 60000;
const TIMER_SLACK_MS = 10; // zamanlayici saatten bir an once tetiklenebilir

export function createBattlePreview({ quickMs = PREVIEW_QUICK_MS, waitMs = PREVIEW_WAIT_MS, timeoutMs = PREVIEW_TIMEOUT_MS, idleMs = IDLE_MS, heapMb = warHeapMbFromEnv() } = {}) {
  let worker = null;
  let idle = null;
  let cur = null; // { id, finish }
  let seq = 0;
  let turn = Promise.resolve(); // tek isci: hesaplar sirayla, sirasi gelen eskimisse hic baslamaz

  const drop = (why) => {
    const w = worker;
    worker = null;
    clearTimeout(idle);
    if (w) w.terminate().catch(() => {});
    if (cur) cur.finish(new Error(why));
  };
  const start = () => {
    clearTimeout(idle);
    if (worker) return worker;
    const w = new Worker(new URL('./battle-preview-worker.js', import.meta.url), { resourceLimits: { maxOldGenerationSizeMb: heapMb } });
    worker = w;
    w.unref();
    w.on('message', (m) => { if (cur && m.id === cur.id) cur.finish(m.ok ? null : new Error(m.message), m.res); });
    w.on('error', (e) => { if (worker === w) drop(e.message); });
    w.on('exit', () => { if (worker === w) drop('isci kapandi'); });
    return w;
  };
  const compute = (input) => new Promise((resolve, reject) => {
    const id = ++seq;
    const timer = setTimeout(() => drop('sure doldu'), timeoutMs);
    cur = { id, finish: (err, res) => {
      clearTimeout(timer);
      cur = null;
      if (worker) { idle = setTimeout(() => drop('bosta'), idleMs); idle.unref(); }
      if (err) reject(err); else resolve(res);
    } };
    try { start().postMessage({ id, input }); } catch (e) { cur.finish(e); }
  });
  const queued = (input, isStale) => {
    const mine = turn.then(() => (isStale() ? null : compute(input)));
    turn = mine.catch(() => {});
    return mine;
  };

  // op: istemcinin battle:simulate alanlari. Donen { ratio (A / B), silent, terrain, merged } ya da { stale: true }; gecersiz secimde OpError
  async function run({ s, op: asked, wait = false, war, terrainForBattle, isStale = () => false }) {
    const engine = await Promise.resolve(typeof war === 'function' ? war() : war).catch(() => null);
    // Testlerin sahte motoru: isci gercek motoru kosar, onizleme onun yerine gecmez
    if (!engine || await workerEngineUrl(engine) !== COMBAT_ENGINE_URL) throw new OpError('Savaş motoru kullanılamıyor', 'The combat engine is not available');
    // Iliski denetimi Simule et'in isidir: onizleme yalniz gucu sorar
    const { s: view, op, merged } = slimBattle(s, { ...asked, kind: 'battle:simulate', force: true, fronts: undefined }); // fronts yalniz rapora yazilir
    const ctx = {};
    const limit = wait ? waitMs : quickMs;
    let sides = battleSides(view, op, ctx);
    const began = monoNow();
    if (await fillAdvance({ s: view, op, ctx, engine, sides, waitMs: limit })) sides = battleSides(view, op, ctx);
    // Yuruyus yolu yaklasik denetlendi ya da sure yetmedi (dolasma yolu hic bulunamamis gorunur): cift arazisi tam olsa da arazi eksiktir
    const pathsShort = ctx.advanceApprox === true || monoNow() - began >= limit - TIMER_SLACK_MS;
    if (isStale()) return { stale: true };
    const pairs = sides.a.length * sides.b.length;
    if (typeof engine.pairTerrain === 'function') {
      const helpers = terrainHelpers(engine, view);
      if (helpers) delete helpers.pairMany; // en cok 16 x 16 cift: her tikta isci havuzu acilmaz
      ctx.terrain = await terrainForBattle(sides, engine.pairTerrain, limit, helpers);
    }
    if (isStale()) return { stale: true };
    const known = Object.values(ctx.terrain || {}).filter((x) => x.available !== false).length;
    const res = await queued(battleInput(view, op, sides, ctx), isStale);
    return res ? { ...res, terrain: known >= pairs && !pathsShort, merged } : { stale: true };
  }

  return { run, close: () => drop('sunucu kapaniyor') };
}
