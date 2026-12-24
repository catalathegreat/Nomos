// Catisma hesabi ana is parcacigi disinda (docs/SPEC-v7.md 4). Kurgusal MUN kriz oyunu mekanigi: en buyuk izinli catisma
// (40'a 40 oge, 60 satir, 20 adim) motorda saniyelerce surer; bu surede op'lar, yayinlar ve soketler akmaya devam etmeli.
//
// Akis (realtime.js battle:simulate / battle:strike on adimi, Kriz Masasi icin):
//   1. battleSides / strikeSides gecersiz istegi hemen iki dilli hatayla dondurur (arazi ve isci beklenmez).
//   2. Tohum sabitlenir (op.seed yoksa simdi cekilir): handler girdiyi yeniden kurdugunda ayni tohumu gorur.
//   3. Arazi verisi ctx.terrain'e (bugunku terrainForBattle).
//   4. Motor girdisi taze durumla ops.js battleInput / strikeInput ile kurulur, isciye (server/war-worker.js) verilir.
//   5. ctx.simulate = readyReport(girdi, rapor): handler girdiyi yine kurar; ayniysa hazir rapor doner, degilse (bekleme
//      sirasinda harita degisti) iki dilli "Harita degisti, yeniden simule edin".
// Testlerin sahte motoru (startServer({ war })) isciyi atlar: ctx.simulate dogrudan sahte fonksiyondur (bugunku gibi).
// SPEC-v11 (temasa ilerleme): op.advance === true ise 3. adimdan once ilerleme plani kurulur, her yuruyusun yolu deniz
// icin denetlenir (motorun pathWater'i) ve takilan ikonlar ctx.advanceBlocked'a yazilir. Arazi planlanan konumlar icin
// istenir; handler ayni ctx ile ayni plani yeniden kurar.
// SPEC-v12 3.2: duz yolu denizle kesilen ikon icin motorun landRoute'u kara uzerinden dolasan yol arar; bulunursa
// ikon takilmaz, yol ctx.advanceRoutes'a yazilir (plan yuruyuse via ve yol uzunlugunu koyar).
import { Worker } from 'node:worker_threads';
import { battleSides, strikeSides, battleInput, strikeInput, OpError } from './ops.js';
import { terrainMarks, landingSide } from './ops-war.js';
import { planRetreats } from './retreat.js';
import { waterBlocks, seaNotes, ADVANCE_MIN_KM } from '../shared/advance.js';
import { normalizeBattle } from '../shared/schema.js';
import { BATTLE_ITEMS_LEGACY } from '../shared/battle-limits.js';
import { haversineKm } from '../shared/strike.js';
import { monoNow } from './clock.js';

// Yol denetimine ayrilan sure: dolunca kalan yollar yalniz ulke poligonuyla (ag beklemeden, yaklasik) denetlenir
export const ADVANCE_PATH_WAIT_MS = 6000;
const ADVANCE_PATH_PARALLEL = 8;
// Takilan ikon plani degistirir (capasi baskasina kalir, yay yuvalari kayar): plan en cok bu kadar kez yeniden denetlenir,
// sonra denetlenmemis yeni yollar "denetlenemedi" sayilir
const ADVANCE_PASSES = 4;
// Tek dolasma yolu aramasinin sure tavani (SPEC-v12 3.2); toplam yine ADVANCE_PATH_WAIT_MS butcesinin icinde kalir
const ADVANCE_ROUTE_MS = 1500;

// SPEC-v44 1.4: kiyi aramasinin adimi ve en cok adimi
const SHORE_STEP_KM = 0.1;
const SHORE_STEPS = 100;
const round6 = (v) => Math.round(v * 1e6) / 1e6;
const wrap180 = (v) => (((v % 360) + 540) % 360) - 180;

// planOf(blocked, routes, landings) -> planAdvance sonucu; pathWater(from, to, { approx }) -> { waterKm, endWater, approx } | null.
// Donen { blocked: { itemId: { waterKm, endWater, approx? } | { unchecked: true } }, approx: bool }. Engel ikon bazindadir:
// bir kez takilan ikon bu catismada ilerlemez. Yol denetimi hata verirse ya da hic veri yoksa ikon ilerlemez
// (unchecked): denize yuruyen ikon, yerinde kalan ikondan kotudur.
// SPEC-v12 3.2: landRoute(from, to, { approx, waitMs, budgetMs }) -> { via, km, approx } | null verilirse, duz yolu
// denizle kesilen yuruyus icin kara yolu aranir (ayni sure butcesinin icinde; sure bittiyse aranmaz). Bulunursa ikon
// takilmaz ve donen nesneye routes: { itemId: { to, via, km } } eklenir (yalniz en az bir yol varken: yoksa donen
// nesne eskisiyle ayni). Arandi ama bulunamadiysa engel kaydi noRoute: true tasir (rapor notu bunu soyler).
// SPEC-v44 1.4: landing (cikarma istendi) verilirse landing(itemId) true donen ikon dolasmaz, denizden cikar: donen nesneye landings
// { itemId: { aim, at?, waterKm } } eklenir. Varis noktasi kesin olarak sudaysa hedefe dogru ilk kara noktasi aranir; yoksa ikon takilir.
export async function checkAdvancePaths({ planOf, pathWater, landRoute = null, landing = null, waitMs = ADVANCE_PATH_WAIT_MS }) {
  const blocked = {};
  const routes = {};
  const landings = landing ? {} : null;
  const checked = new Set();
  const until = monoNow() + waitMs;
  let approx = false;
  const aimOf = (m) => m.aim || m.to;
  const keyOf = (m) => `${m.itemId}|${aimOf(m).lat},${aimOf(m).lng}`;
  // to'dan hedefe dogru ilk kara noktasi: undefined gerek yok, null kiyi bulunamadi
  const shoreOf = async (m, res, target) => {
    if (res.approx || res.endWater !== true) return undefined;
    const gap = target ? haversineKm(m.to, target) : 0;
    const spot = (km) => ({ lat: round6(m.to.lat + ((target.lat - m.to.lat) * km) / gap), lng: round6(m.to.lng + (wrap180(target.lng - m.to.lng) * km) / gap) });
    const dry = async (from, to, opts) => { const r = await pathWater(from, to, opts); return !!r && r.endWater !== true; };
    const last = Math.max(0, gap - ADVANCE_MIN_KM);
    let was = m.to;
    for (let i = 1; i <= SHORE_STEPS && i * SHORE_STEP_KM <= last && monoNow() < until; i++) {
      const p = spot(i * SHORE_STEP_KM);
      if (await dry(was, p)) return p;
      was = p;
    }
    // Hedef kiyinin dibinde: doseme onu suda gosterse de ulke poligonu karada diyorsa yanina cikilir
    if (gap > 0 && (await dry(was, target) || await dry(was, target, { approx: true }))) return spot(last);
    return null;
  };
  const check = async (m, positions) => {
    let res;
    // Bekleme sure doldugu icin bittiyse kalan butce sifir sayilir: zamanlayici saat sinira varmadan bir an once
    // tetiklenebilir (Windows), o zaman 1-2 ms'lik artik butceyle arama yapilmaz (SPEC-v12 3.2, "sure bittiyse aranmaz")
    let late = false;
    const left = until - monoNow();
    if (left > 0) {
      let timer;
      try {
        res = await Promise.race([
          pathWater(m.from, m.to),
          new Promise((resolve) => { timer = setTimeout(() => { late = true; resolve(); }, left); }),
        ]);
      } catch (e) {
        console.warn(`[savas] yol denetimi yapılamadı: ${e.message}`);
      }
      clearTimeout(timer);
    }
    if (res === undefined) {
      try { res = await pathWater(m.from, m.to, { approx: true }); } catch { res = null; }
    }
    if (!res) return null;
    // Yol denizle kesiliyor: cevresinden dolasilabilir mi? Varis noktasi kesin olarak sudaysa aranmaz
    const out = { res, route: null, tried: false };
    const budget = late ? 0 : until - monoNow();
    if (landing && landing(m.itemId) && waterBlocks(res)) {
      const at = await shoreOf(m, res, positions && positions.get(m.targetId)).catch(() => null);
      if (at !== null) out.landing = { aim: { lat: m.to.lat, lng: m.to.lng }, ...(at ? { at } : {}), waterKm: res.waterKm };
      return out;
    }
    if (typeof landRoute === 'function' && waterBlocks(res) && !(res.endWater === true && !res.approx) && budget > 0) {
      out.tried = true;
      try {
        out.route = (await landRoute(m.from, m.to, { approx: res.approx === true, waitMs: budget, budgetMs: Math.min(budget, ADVANCE_ROUTE_MS) })) || null;
      } catch (e) {
        console.warn(`[savas] dolaşma yolu aranamadı: ${e.message}`);
      }
    }
    return out;
  };
  for (let pass = 0; pass < ADVANCE_PASSES + 200; pass++) {
    const plan = planOf(blocked, routes, landings);
    const fresh = plan && Array.isArray(plan.moves) ? plan.moves.filter((m) => !checked.has(keyOf(m))) : [];
    if (!fresh.length) break;
    if (pass >= ADVANCE_PASSES) {
      for (const m of fresh) blocked[m.itemId] = { unchecked: true };
      continue;
    }
    const results = new Array(fresh.length);
    let next = 0;
    const worker = async () => {
      while (next < fresh.length) {
        const i = next++;
        results[i] = await check(fresh[i], plan.positions);
      }
    };
    await Promise.all(Array.from({ length: Math.min(ADVANCE_PATH_PARALLEL, fresh.length) }, worker));
    fresh.forEach((m, i) => {
      const found = results[i];
      const res = found && found.res;
      checked.add(keyOf(m));
      delete routes[m.itemId]; // varis noktasi degistiyse eski yol gecersiz
      if (landings) delete landings[m.itemId];
      if (!res) { blocked[m.itemId] = { unchecked: true }; return; }
      if (res.approx) approx = true;
      if (!waterBlocks(res)) return;
      if (found.landing) { landings[m.itemId] = found.landing; return; }
      const route = found.route;
      if (route && Array.isArray(route.via) && route.via.length && route.km > 0) {
        routes[m.itemId] = { to: { lat: m.to.lat, lng: m.to.lng }, via: route.via, km: route.km };
        if (route.approx) approx = true;
        return;
      }
      blocked[m.itemId] = {
        ...(Number.isFinite(res.waterKm) ? { waterKm: res.waterKm } : {}), endWater: res.endWater === true, ...(res.approx ? { approx: true } : {}),
        ...(found.tried ? { noRoute: true } : {}),
      };
    });
  }
  return { blocked, approx, ...(Object.keys(routes).length ? { routes } : {}), ...(landings ? { landings } : {}) };
}

// Hesabin sure tavani. v24: motor 10 kat hizlandi (en buyuk izinli catisma bu makinede yuk altinda ~25 sn); tavan yavas ve mesgul
// bilgisayarlar icin 60'tan 120 saniyeye cikti. Istemcinin yanit beklemesi (public/js/battle.js BATTLE_WAIT_MS) bundan ve on
// adimlarin toplamindan (yol denetimi, arazi) uzun olmali: test/v7-isci.test.js denetler
export const WAR_WORKER_TIMEOUT_MS = 120000;
// Iscinin bellek tavani: asilirsa yalniz isci kapanir (cokme hatasi), sunucu ayakta kalir. Kucuk makinede (yayin
// denetimi D-6) ZORBY_WAR_HEAP_MB ile dusurulur; gecersiz ya da 64-8192 disi deger varsayilana duser.
export const WAR_WORKER_HEAP_MB = 1024;
export function warHeapMbFromEnv(env = process.env) {
  const raw = String(env.ZORBY_WAR_HEAP_MB ?? '').trim();
  const n = Number(raw);
  return raw && Number.isInteger(n) && n >= 64 && n <= 8192 ? n : WAR_WORKER_HEAP_MB;
}
export const WAR_WORKER_URL = new URL('./war-worker.js', import.meta.url);
export const COMBAT_ENGINE_URL = new URL('../shared/combat.js', import.meta.url);

// Anahtar sirasindan bagimsiz JSON (ops.js stableJson ile ayni kural: undefined alan yok sayilir)
export function stableJson(v) {
  if (Array.isArray(v)) return `[${v.map(stableJson).join(',')}]`;
  if (v && typeof v === 'object') {
    return `{${Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${stableJson(v[k])}`).join(',')}}`;
  }
  return JSON.stringify(v ?? null);
}

const busyError = () => new OpError('Bir çatışma hesaplanıyor, bitince yeniden deneyin',
  'A battle is being calculated, try again when it finishes');
// SPEC-v25 6.15: buyuk catismada hesap uzun surer, komitedeki ilgisiz bir degisiklik de sonucu dusurur; metin nedenini soyler
const changedError = (big) => (big
  ? new OpError('Harita değişti. Hesap sürerken komitede bir değişiklik yapıldı; yeniden simüle edin',
    'The map changed. The committee changed while the battle was being calculated; simulate again')
  : new OpError('Harita değişti, yeniden simüle edin', 'The map changed, simulate again'));
const isBig = (input) => (Array.isArray(input && input.sides) ? input.sides : []).some((x) => x && Array.isArray(x.units) && x.units.length > BATTLE_ITEMS_LEGACY);
const timeoutError = (ms) => {
  const sec = Math.round(ms / 1000);
  return new OpError(`Çatışma hesabı ${sec} saniyeyi aştı ve durduruldu. Daha az öğe ya da adım ile yeniden deneyin.`,
    `The battle calculation took longer than ${sec} seconds and was stopped. Try again with fewer items or steps.`);
};
const crashError = () => new OpError('Savaş motoru hesap sırasında çöktü. Yeniden deneyin; harita çalışmaya devam ediyor.',
  'The combat engine crashed during the calculation. Try again; the map keeps working.');
const engineError = () => new OpError('Savaş motoru bu çatışmayı hesaplayamadı', 'The combat engine could not calculate this battle');
const closedError = () => new OpError('Sunucu kapanıyor, çatışma hesaplanmadı', 'The server is shutting down, the battle was not calculated');

// Handler'in ctx.simulate'i: isciye giden girdiyle taze girdi ayniysa hazir raporu verir. Rapor bir kez oldugu gibi, sonraki
// cagrilarda kopyasi doner (storeReport raporu yerinde degistirir).
// SPEC-v26 4.5: arazi (ctx.terrain, 120 x 120'de 14.400 kayit) girdinin en buyuk parcasidir ve taze girdide de AYNI nesnedir
// (ops-war.js battleInput / strikeInput ctx.terrain'i oldugu gibi koyar, ayni ctx kullanilir). Ayni nesneyse yalniz kalan
// alanlar dizilir ve karsilastirilir; arazi baska nesneyse (ya da yoksa) eskisi gibi tam karsilastirma. Karar ayni.
const leanInput = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? { ...v, terrain: null } : v);
// SPEC-v27 2.7: karsilastirma anahtari (readyKey) girdiye baglidir; prepare onu motor iscideyken hesaplar ve readyReport'a verir
export const readyKey = (input) => (input && typeof input === 'object' && input.terrain && typeof input.terrain === 'object' ? stableJson(leanInput(input)) : stableJson(input));
export function readyReport(input, report, preKey = null) {
  const terrain = input && typeof input === 'object' && input.terrain && typeof input.terrain === 'object' ? input.terrain : null;
  const key = typeof preKey === 'string' ? preKey : readyKey(input);
  let full = terrain ? null : key;
  let used = false;
  return (fresh) => {
    const same = terrain !== null && !!fresh && typeof fresh === 'object' && fresh.terrain === terrain;
    if (same ? stableJson(leanInput(fresh)) !== key : stableJson(fresh) !== (full ??= stableJson(input))) throw changedError(isBig(input));
    if (used) return structuredClone(report);
    used = true;
    return report;
  };
}

// Motoru tek kullanimlik iscide calistirir. Zaman asimi, cokme ve motor hatasi iki dilli OpError olur; isci her durumda
// kapatilir, sonraki hesap yeni isciyle baslar. active: kapanista durdurulacak isciler (createWarRunner verir).
export function runInWorker(input, {
  engineUrl = COMBAT_ENGINE_URL, timeoutMs = WAR_WORKER_TIMEOUT_MS, heapMb = WAR_WORKER_HEAP_MB, active = null,
} = {}) {
  return new Promise((resolve, reject) => {
    let worker;
    try {
      worker = new Worker(WAR_WORKER_URL, {
        workerData: { engineUrl: String(engineUrl), input },
        resourceLimits: { maxOldGenerationSizeMb: heapMb },
      });
    } catch (e) {
      console.error('[savas] işçi başlatılamadı:', e);
      reject(crashError());
      return;
    }
    let settled = false;
    const finish = (err, report) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (active) active.delete(entry);
      worker.terminate().catch(() => {});
      if (err) reject(err); else resolve(report);
    };
    const entry = { stop: () => finish(closedError()) };
    if (active) active.add(entry);
    const timer = setTimeout(() => {
      console.warn(`[savas] çatışma hesabı ${timeoutMs} ms içinde bitmedi, işçi durduruldu`);
      finish(timeoutError(timeoutMs));
    }, timeoutMs);
    worker.once('message', (m) => {
      if (m && m.ok === true) { finish(null, m.report); return; }
      console.warn(`[savas] motor hata verdi: ${(m && m.message) || 'bilinmeyen'}`);
      finish(engineError());
    });
    worker.once('error', (e) => {
      console.error('[savas] işçi çöktü:', e);
      finish(crashError());
    });
    worker.once('exit', (code) => {
      if (!settled) console.error(`[savas] işçi sonuç vermeden kapandı (kod ${code})`);
      finish(crashError());
    });
  });
}

// Motor isci ile mi calisir? engine.worker === false: hayir. engine.worker bir modul adresi (string ya da URL): o modul
// iscide yuklenir (testlerin yavas ya da coken motoru). Aksi halde yalniz gercek motor (shared/combat.js) isciye gider;
// testlerin sahte simulateBattle'i ana is parcaciginda kalir.
let realEngine = null;
export async function workerEngineUrl(engine) {
  if (engine.worker === false) return null;
  if (typeof engine.worker === 'string' || engine.worker instanceof URL) return engine.worker;
  if (!realEngine) realEngine = import(COMBAT_ENGINE_URL.href).catch(() => { realEngine = null; return null; });
  const real = await realEngine;
  return real && engine.simulateBattle === real.simulateBattle ? COMBAT_ENGINE_URL : null;
}

// Tohum sabitlenir: op.seed yoksa (ya da sayi degilse) simdi cekilir ve op'a yazilir. ops.js engineSeed ayni kurali okur.
function fixSeed(op) {
  if (!Number.isFinite(Number(op.seed))) op.seed = Math.floor(Math.random() * 2147483648);
}

// SPEC-v25 6.2: uzak cift yardimcilari; motor ikisini de vermiyorsa (testlerin sahte motoru) null, arazi adimi bugunku gibi.
// SPEC-v26 4.3: motor pairMany veriyorsa (server/terrain.js) buyuk catismanin yakin ciftleri iscilerde hesaplanir
export function terrainHelpers(engine, s) {
  if (typeof engine.farPair !== 'function' || typeof engine.pointTerrain !== 'function') return null;
  return {
    farPair: engine.farPair, pointTerrain: engine.pointTerrain, unitTypes: s.unitTypes || [],
    ...(typeof engine.pairMany === 'function' ? { pairMany: engine.pairMany } : {}),
  };
}

// realtime.js on adiminin yerine gecen tek fonksiyon. Kriz Masasi icin cagrilir (yetki denetimi cagirandadir).
//   s, sid: oturum ve kimligi; op: istemcinin op'u (seed bu fonksiyonda yazilabilir, handler ayni nesneyi almali)
//   ctx: applyOp'a gidecek ctx (simulate ve terrain buraya yazilir)
//   war: () => Promise<{ simulateBattle, pairTerrain, worker? }> ya da nesnenin kendisi (attachRealtime'in war'i)
//   terrainForBattle: realtime.js'teki arazi on adimi ((sides, pairTerrain) => Promise<terrain>)
//   onPhase(phase): istege bagli; 'compute' arazi bitip motor basladiginda (istemci "Hesaplaniyor..." der)
// Ayni oturumda ikinci hesap iki dilli "hesaplaniyor" hatasiyla reddedilir. Motor yuklenemezse ctx.simulate bos kalir,
// handler bugunku "Savas motoru kullanilamiyor" hatasini verir.
// SPEC-v27 2.7: motor iscide hesaplarken (ana is parcacigi bos) handler'in araziye bagli saf adimlari ayri olay dongusu adimlarinda
// bir kez hesaplanir: arazi isaretleri (ctx.terrainMarks) ve deniz notlari (ctx.seaReady, yalniz battle:simulate). Handler ayni
// arazi nesnesini gorurse bunlari kullanir; sonuc ayni, handler'in olay dongusunu tuttugu sure kisalir. Donen deger readyReport'un
// karsilastirma anahtari (hesaplanamazsa null, readyReport kendisi hesaplar). Hata hesabi durdurmaz.
async function precompute(input, ctx, strike) {
  const tick = () => new Promise((resolve) => { setImmediate(resolve); });
  await tick();
  let key = null;
  try { key = readyKey(input); } catch { key = null; }
  if (!input || !input.terrain || typeof input.terrain !== 'object') return key;
  await tick();
  try { ctx.terrainMarks = terrainMarks(input.terrain); } catch { /* handler kendisi hesaplar */ }
  if (strike) return key;
  await tick();
  try {
    ctx.seaReady = { terrain: input.terrain, notes: seaNotes({ sides: input.sides, unitTypes: input.unitTypes, terrain: input.terrain, balance: input.balance }) };
  } catch { /* handler kendisi hesaplar */ }
  return key;
}

// SPEC-v11 karar 3: ilerleme planinin yollari deniz icin denetlenir, sonuc ctx'e yazilir; true donerse yanlar yeniden kurulur. Onizleme de
// (server/battle-preview.js) ayni adimi kisa bekleme suresiyle kosar
export async function fillAdvance({ s, op, ctx, engine, sides, waitMs = ADVANCE_PATH_WAIT_MS }) {
  if (!sides.plan || typeof engine.pathWater !== 'function') return false;
  const found = await checkAdvancePaths({
    planOf: (blocked, routes, landings) => battleSides(s, op, { advanceBlocked: blocked, advanceRoutes: routes, advanceLandings: landings }).plan,
    landing: op.landing === true ? landingSide(sides, op) : null, // SPEC-v44 1.4
    pathWater: engine.pathWater,
    landRoute: typeof engine.landRoute === 'function' ? engine.landRoute : null, // SPEC-v12 3.2
    waitMs,
  });
  ctx.advanceBlocked = found.blocked;
  if (found.routes) ctx.advanceRoutes = found.routes;
  if (found.landings) ctx.advanceLandings = found.landings;
  if (found.approx) ctx.advanceApprox = true;
  return true;
}

export function createWarRunner({ timeoutMs = WAR_WORKER_TIMEOUT_MS, heapMb = warHeapMbFromEnv() } = {}) {
  const busy = new Set();
  const active = new Set();

  async function prepare({ s, sid, op, ctx, war, terrainForBattle, onPhase = null }) {
    const strike = op.kind === 'battle:strike';
    const sidesOf = () => (strike ? strikeSides(s, op) : battleSides(s, op, ctx));
    let sides = sidesOf();
    if (busy.has(sid)) throw busyError();
    busy.add(sid);
    try {
      const engine = await Promise.resolve(typeof war === 'function' ? war() : war).catch((e) => {
        console.error('[savas] motor yuklenemedi:', e);
        return null;
      });
      if (!engine) return;
      const engineUrl = await workerEngineUrl(engine);
      if (engineUrl) fixSeed(op);
      // SPEC-v11 karar 3: yuruyus yollari deniz icin denetlenir; takilan ikonlarla plan yeniden kurulur. Motor yol
      // denetimi vermiyorsa (testlerin sahte motoru) plan oldugu gibi kalir
      if (!strike && await fillAdvance({ s, op, ctx, engine, sides })) sides = sidesOf();
      if (typeof engine.pairTerrain === 'function') ctx.terrain = await terrainForBattle(sides, engine.pairTerrain, undefined, terrainHelpers(engine, s));
      if (typeof onPhase === 'function') {
        try { onPhase('compute'); } catch { /* bildirim hatasi hesabi durdurmaz */ }
      }
      if (!engineUrl) {
        ctx.simulate = engine.simulateBattle;
        return;
      }
      // Arazi beklenirken durum degismis olabilir: girdi taze durumla kurulur (gecersizse iki dilli hata burada)
      sides = sidesOf();
      const input = strike ? strikeInput(s, op, sides, ctx) : battleInput(s, op, sides, ctx);
      const running = runInWorker(input, { engineUrl, timeoutMs, heapMb, active });
      running.catch(() => {}); // hata asagidaki await'te islenir; arada isaretsiz red sayilmasin
      const key = await precompute(input, ctx, strike);
      const report = await running;
      ctx.simulate = readyReport(input, report, key);
      // SPEC-v44 1.2: kirilan birliklerin cekilecegi yer (arazi sorar). Hata raporu durdurmaz: cekilme yazilmaz
      if (!strike && typeof engine.pathWater === 'function') {
        try { ctx.retreat = await planRetreats({ s, sides, report, pathWater: engine.pathWater, km: op.retreatKm }); } catch (e) {
          console.warn(`[savas] geri çekilme hesaplanamadı: ${e && e.message}`);
        }
      }
      // SPEC-v27 2.7: raporun bicim temizligi (normalizeBattle, saf) kendi olay dongusu adiminda; storeReport ayni rapor nesnesini
      // gorurse yeniden temizlemez
      await new Promise((resolve) => { setImmediate(resolve); });
      try { ctx.normalized = { raw: report, report: normalizeBattle(report) }; } catch { /* storeReport kendisi temizler */ }
    } finally {
      busy.delete(sid);
    }
  }

  return {
    prepare,
    isBusy: (sid) => busy.has(sid),
    // Sunucu kapanirken suren hesaplar durdurulur (bekleyen op iki dilli hatayla doner)
    close() { for (const e of [...active]) e.stop(); },
  };
}
