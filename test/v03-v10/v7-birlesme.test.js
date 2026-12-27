// SPEC-v7 birlesme: isci (server/war-runner.js) realtime.js on adimina bagli. Kurgusal MUN kriz oyunu; sayilar oyun dengesidir.
// Canli sunucu (gecici veri klasoru, rastgele port), gercek motor gecici klasordeki bir modulle iscide calisir:
//   - Kriz Masasi soketine 'battle:phase' { phase: 'compute' } gider, delegeye gitmez; rapor saklanir, tohum op'a yazilir.
//   - Isci hesaplarken baska op'lar akar (delege ogesi eklenir, yayin gelir), catisma yine sonuclanir.
//   - Hesap sirasinda catisan oge degisirse iki dilli "Harita degisti"; ayni oturumda ikinci istek "hesaplaniyor".
//   - Isci coker: iki dilli hata, sunucu ayakta, sonraki catisma yeni isciyle hesaplanir.
//   - Kapanis suren isciyi bekletmez (realtime.closeWar).
//   - Istemci: api.js 'battle:phase' olayini store'a aktarir; gunlukte country:batch etiketi iki dilli.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { io as ioc } from 'socket.io-client';
import { startServer } from '../../server/index.js';
import { COMBAT_ENGINE_URL } from '../../server/war-runner.js';
import { simulateBattle } from '../../shared/combat.js';
import { bariyer, kosulBekle } from '../yardimcilar/bekle.js';

// Catisma iscide hesaplaniyor mu: Kriz Masasina isaretten sonra 'compute' asamasi geldi (sabit bekleme yerine, plan 19)
const hesapta = (admin, from) => kosulBekle(
  () => admin.msgs.slice(from).some((m) => m.event === 'battle:phase' && m.data.phase === 'compute'),
  { ne: "battle:phase 'compute'" },
);

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const pt = (lng = 35.5, lat = 33.9) => ({ type: 'Point', coordinates: [lng, lat] });

// ---------------------------------------------------------------- gecici motor modulu

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-v7-birlesme-'));
after(() => fs.rmSync(TMP, { recursive: true, force: true }));
// rounds 3: isci coker; rounds 5: sonsuz dongu (kapanis testi); digerleri WAIT_MS bekleyip gercek motoru calistirir
const WAIT_MS = 1500;
const ENGINE = pathToFileURL(path.join(TMP, 'engine.mjs')).href;
fs.writeFileSync(fileURLToPath(ENGINE), `import { simulateBattle as real } from ${JSON.stringify(COMBAT_ENGINE_URL.href)};
export function simulateBattle(input) {
  if (input.rounds === 3) process.exit(9);
  if (input.rounds === 5) for (;;) {}
  const end = Date.now() + ${WAIT_MS};
  while (Date.now() < end);
  return real(input);
}\n`);

const pairTerrain = async () => ({ available: true, distanceKm: 12, losClear: true });

async function withServer(fn) {
  const dataDir = fs.mkdtempSync(path.join(TMP, 'data-'));
  const srv = await startServer({
    port: 0, host: '127.0.0.1', dataDir, quiet: true, backupIntervalMs: 0,
    war: { simulateBattle, pairTerrain, worker: ENGINE },
  });
  const base = `http://127.0.0.1:${srv.port}`;
  const socks = [];
  let closed = false;
  const post = async (url, body) => {
    const res = await fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await res.json();
    assert.ok(res.ok, `${url}: ${data.error}`);
    return data;
  };
  const connect = (token) => new Promise((resolve, reject) => {
    const sock = ioc(base, { auth: { token }, query: { zt: token }, transports: ['websocket'], reconnection: false, forceNew: true });
    const c = { sock, msgs: [] };
    sock.onAny((event, data) => c.msgs.push({ event, data, at: Date.now() }));
    c.op = (kind, payload = {}) => new Promise((r) => sock.emit('op', { kind, ...payload }, r));
    c.ok = async (kind, payload) => {
      const r = await c.op(kind, payload);
      assert.equal(r.ok, true, `${kind}: ${r.error}`);
      return r.data;
    };
    c.events = (name) => c.msgs.filter((m) => m.event === name);
    sock.once('state', () => resolve(c));
    sock.once('connect_error', reject);
    socks.push(sock);
  });
  try {
    const created = await post('/api/sessions', { name: 'Birleşme', adminUsername: 'masa', adminPassword: 'birlesme-sifre-1' });
    const admin = await connect(created.token);
    const layer = (await admin.ok('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } })).layer;
    await admin.ok('profile:create', { username: 'delege', password: 'birlesme-sifre-2', role: 'delegate', canEdit: true });
    const logged = await post('/api/login', { code: created.code, username: 'delege', password: 'birlesme-sifre-2' });
    const delegate = await connect(logged.token);
    const fa = (await admin.ok('faction:create', { faction: { name: 'Kuzey' } })).faction;
    const fb = (await admin.ok('faction:create', { faction: { name: 'Güney' } })).faction;
    await admin.ok('faction:relation', { a: fa.id, b: fb.id, relation: 'hostile' });
    const tank = (await admin.ok('unitType:create', { unitType: { name: 'Tank', category: 'tank' } })).unitType;
    const mk = async (title, factionId, lng) => (await admin.ok('item:create', {
      item: { type: 'marker', layerId: layer.id, title, factionId, geometry: pt(lng), forces: [{ typeId: tank.id, count: 80 }] },
    })).item;
    const a = await mk('A', fa.id, 35.5);
    const b = await mk('B', fb.id, 35.6);
    const close = async () => { if (!closed) { closed = true; await srv.close(); } };
    await fn({ srv, admin, delegate, layer, a, b, close });
  } finally {
    for (const sock of socks) sock.disconnect();
    if (!closed) await srv.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

test('birlesme: catisma iscide; battle:phase yalniz Kriz Masasina; hesap sirasinda baska op akar; rapor saklanir', async () => {
  await withServer(async ({ admin, delegate, layer, a, b }) => {
    const markA = admin.msgs.length;
    const markD = delegate.msgs.length;
    const started = Date.now();
    const battle = admin.op('battle:simulate', { sideA: [a.id], sideB: [b.id], rounds: 6, seed: 42 });
    // Isci bekledigi surede delege yeni bir oge ekler: yanit ve Kriz Masasina yayin catismadan once gelir
    await hesapta(admin, markA);
    const t0 = Date.now();
    const made = await delegate.ok('item:create', { item: { type: 'marker', layerId: layer.id, title: 'Delege notu', geometry: pt(36) } });
    const opMs = Date.now() - t0;
    const res = await battle;
    const battleMs = Date.now() - started;
    assert.equal(res.ok, true, res.error);
    assert.ok(opMs < WAIT_MS, `delege op'u catismayi bekledi (${opMs} ms)`);
    assert.ok(battleMs >= WAIT_MS, `catisma isciden gecmedi (${battleMs} ms)`);
    await bariyer(admin);
    const patchAt = admin.msgs.slice(markA).find((m) => m.event === 'patch' && m.data.items?.upsert?.some((i) => i.id === made.item.id));
    assert.ok(patchAt, 'delege ogesinin yayini Kriz Masasina gelmedi');
    assert.ok(patchAt.at < started + battleMs, 'yayin catisma bitene kadar bekledi');
    // Asama bildirimi: Kriz Masasina bir kez 'compute', delegeye hic
    const phases = admin.msgs.slice(markA).filter((m) => m.event === 'battle:phase').map((m) => m.data);
    assert.deepEqual(phases, [{ phase: 'compute' }]);
    assert.equal(delegate.msgs.slice(markD).some((m) => m.event === 'battle:phase'), false);
    // Saklanan rapor isciden gelen gercek motor raporu: istemcinin tohumu, iki yanin satirlari
    const stored = res.data.battle;
    assert.equal(stored.seed, 42);
    assert.equal(stored.applied, false);
    const units = stored.sides.flatMap((side) => side.units.map((u) => u.itemId));
    assert.deepEqual(units.sort(), [a.id, b.id].sort());
  });
});

test('birlesme: tohumsuz istekte tohum on adimda sabitlenir ve rapora gecer', async () => {
  await withServer(async ({ admin, a, b }) => {
    const res = await admin.ok('battle:simulate', { sideA: [a.id], sideB: [b.id], rounds: 6 });
    assert.ok(Number.isInteger(res.battle.seed), `tohum: ${res.battle.seed}`);
  });
});

test('birlesme: hesap sirasinda catisan oge degisirse "Harita degisti"; ikinci istek "hesaplaniyor"; rapor yazilmaz', async () => {
  await withServer(async ({ admin, a, b }) => {
    const mark = admin.msgs.length;
    const battle = admin.op('battle:simulate', { sideA: [a.id], sideB: [b.id], rounds: 6 });
    await hesapta(admin, mark);
    const second = await admin.op('battle:simulate', { sideA: [a.id], sideB: [b.id], rounds: 6 });
    assert.equal(second.ok, false);
    assert.match(second.error, /hesaplanıyor/);
    assert.match(second.errorEn, /being calculated/);
    await admin.ok('item:update', { id: a.id, patch: { geometry: pt(35.45) } });
    const res = await battle;
    assert.equal(res.ok, false);
    assert.equal(res.error, 'Harita değişti, yeniden simüle edin');
    assert.equal(res.errorEn, 'The map changed, simulate again');
    // Kilit birakildi: ayni istek simdi hesaplanir
    const again = await admin.ok('battle:simulate', { sideA: [a.id], sideB: [b.id], rounds: 6 });
    assert.ok(again.battle.id);
    const list = admin.events('patch').flatMap((m) => m.data.battles?.upsert || []);
    assert.deepEqual([...new Set(list.map((x) => x.id))], [again.battle.id], 'reddedilen catisma rapor yazmadi');
  });
});

test('birlesme: isci coker, sunucu ayakta; sonraki catisma yeni isciyle; kapanis suren isciyi beklemez', async () => {
  await withServer(async ({ admin, delegate, layer, a, b, close }) => {
    const crashed = await admin.op('battle:simulate', { sideA: [a.id], sideB: [b.id], rounds: 3 });
    assert.equal(crashed.ok, false);
    assert.match(crashed.error, /çöktü/);
    assert.match(crashed.errorEn, /crashed/);
    // Sunucu ayakta: delege op'u islenir
    await delegate.ok('item:create', { item: { type: 'marker', layerId: layer.id, title: 'Çökme sonrası', geometry: pt(34) } });
    const ok = await admin.ok('battle:simulate', { sideA: [a.id], sideB: [b.id], rounds: 6 });
    assert.ok(ok.battle.id);
    // Sonsuz donen hesap surerken kapanis: closeWar isciyi durdurur, kapanis zaman asimini (60 sn) beklemez
    const mark = admin.msgs.length;
    const hanging = admin.op('battle:simulate', { sideA: [a.id], sideB: [b.id], rounds: 5 });
    hanging.catch(() => {});
    await hesapta(admin, mark);
    const t0 = Date.now();
    await close();
    assert.ok(Date.now() - t0 < 10000, `kapanis ${Date.now() - t0} ms surdu`);
  });
});

test('birlesme istemci: api.js battle:phase olayini store\'a aktarir; gunlukte country:batch iki dilli etiket', () => {
  const api = fs.readFileSync(path.join(ROOT, 'public', 'js', 'api.js'), 'utf8');
  assert.match(api, /socket\.on\('battle:phase', \(p\) => store\.emit\('battle:phase', p \|\| \{\}\)\)/);
  const log = fs.readFileSync(path.join(ROOT, 'public', 'js', 'panels', 'log.js'), 'utf8');
  assert.match(log, /'country:batch': \['toprak işlemi yaptı', 'made a territory change'\]/);
  const rt = fs.readFileSync(path.join(ROOT, 'server', 'realtime.js'), 'utf8');
  assert.match(rt, /warRunner\.prepare\(/);
  assert.equal(/ctx\.simulate = engine\.simulateBattle/.test(rt), false, 'eski ana is parcacigi on adimi kalkti');
  const idx = fs.readFileSync(path.join(ROOT, 'server', 'index.js'), 'utf8');
  const closeFn = idx.slice(idx.indexOf('async function close()'));
  assert.ok(closeFn.indexOf('realtime.closeWar()') > -1 && closeFn.indexOf('realtime.closeWar()') < closeFn.indexOf('io.close('),
    'kapanista isci io.close oncesi durdurulur');
});
