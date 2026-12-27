// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v40 bolum 5: S-1 ve S-3 (kur tablosunun satiri gizli
// devleti ya da gizli borcu ele vermez), S-2 (gizli genis islem delegeye ileti gondermez, araya yama girse de).
// Yeniden uretim: docs/denetim/genel-2026-12-16/sizinti.md. Butun paralar ve tutarlar komitenin kurgusudur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registerHooks } from 'node:module';
import { io as ioc } from 'socket.io-client';
import { startServer } from '../../server/index.js';
import { applyOp, newSessionData, makeProfile, sessionMeta } from '../../server/ops.js';
import { buildFullState, captureState, computeViewerPatches } from '../../server/realtime.js';
import { createHistory, captureHistory } from '../../server/undo.js';
import { normalizeFx, calibrateRate, setRate, rebaseRef } from '../../shared/fx.js';
import { filterStateFor } from '../../shared/visibility.js';
import { PUBLIC_VIEWER } from '../../shared/public-viewer.js';
import { CURRENCIES } from '../../shared/currencies.js';
import { roundContent } from '../../server/ops-helpers.js';
import { bariyer } from '../yardimcilar/bekle.js';
import { wholeGovs } from '../yardimcilar/gov-tel.js';

const ROOT = new URL('../../', import.meta.url);
registerHooks({
  resolve(spec, ctx, next) {
    return spec.startsWith('/shared/') ? next(new URL(spec.slice(1), ROOT).href, ctx) : next(spec, ctx);
  },
});
const { publicRoundView } = await import('../../public/js/roundplay-core.js');

const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const TAB = 'sekmeAnahtari_v40siz01';
const SQ = { type: 'Polygon', coordinates: [[[20, -25], [24, -25], [24, -21], [20, -21], [20, -25]]] };
const KZY = { code: 'KZY', name: 'Kuzey Cumhuriyeti Lirası', symbol: 'K', perUsd: 12.5 };

// ---------------------------------------------------------------- saf sahne: her islemden sonra dort izleyicinin yamasi
// uygulanir ve biriken oturum ayari taze tam durumla karsilastirilir (yama yolu ile tam durum ayni sonucu verir)
function scene() {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Sizinti', admin });
  const d1 = makeProfile({ username: 'turkiye', displayName: 'Türkiye', role: 'delegate', passHash: FAKE_HASH });
  const d2 = makeProfile({ username: 'yunanistan', displayName: 'Yunanistan', role: 'delegate', passHash: FAKE_HASH });
  const obs = makeProfile({ username: 'basin', displayName: 'Basın', role: 'observer', passHash: FAKE_HASH });
  s.profiles.push(d1, d2, obs);
  const history = createHistory();
  let clock = 1_000_000;
  const who = [d1, d2, obs];
  const full = (by) => filterStateFor(buildFullState(s), by);
  const views = new Map(who.map((p) => [p.id, { rev: 0, palette: null, layers: null, commands: null, listOrder: null }]));
  const held = new Map(who.map((p) => [p.id, full(p)]));
  let last = new Map();
  const act = (kind, payload = {}, { ctx = {} } = {}) => {
    const st = captureState(s);
    const before = captureHistory(s, st);
    const res = applyOp(s, admin, { kind, ...payload }, ctx);
    history.record(s, { profile: admin, tab: TAB, op: { kind, ...payload }, res, before, now: (clock += 5000) });
    const out = res.broad ? who.map(() => null) : computeViewerPatches(s, st, res, who.map((p) => [p, views.get(p.id)]));
    last = new Map();
    who.forEach((p, i) => {
      if (res.broad) { held.set(p.id, full(p)); return; }
      const patch = out[i];
      last.set(p.id, patch);
      const h = held.get(p.id);
      if (patch && patch.session) held.set(p.id, { ...h, session: { ...h.session, ...patch.session } });
      assert.deepEqual(held.get(p.id).session.settings, full(p).session.settings, `${kind}: ${p.username} yama ile tam durum ayni`);
    });
    return res;
  };
  const undo = () => act('history:undo', {}, { ctx: { history: history.forTab(s, admin, TAB) } });
  const open = act('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).data.layer;
  const closed = act('layer:create', { layer: { name: 'Kapalı', visibility: { mode: 'admin' } } }).data.layer;
  const state = (layer = closed) => act('item:create', { item: { type: 'polygon', kind: 'state', layerId: layer.id, geometry: SQ, title: 'Kuzey Cumhuriyeti' } }).data.item;
  const fxOf = (p) => full(p).session.settings.fx;
  return { s, admin, d1, d2, obs, act, undo, open, closed, state, full, fxOf, patchOf: (p) => last.get(p.id) };
}

test('S-1: gizli devletin kurgusal parasi kimseye gitmez; devlet acilinca satir ayni yamada gelir, gizlenince ayni yamada gider', () => {
  const c = scene();
  const st = c.state();
  c.act('gov:update', { id: st.id, patch: { currency: 'KZY', econ: { gdp: 1e9 } }, customCurrency: KZY });
  for (const p of [c.d1, c.d2, c.obs]) {
    assert.equal(c.patchOf(p), null, `${p.username}: hicbir ileti gitmedi`);
    assert.equal(c.fxOf(p), undefined);
    assert.equal(JSON.stringify(c.full(p)).includes('KZY'), false);
  }
  assert.equal(c.full(c.admin).session.settings.fx.rates.KZY.perUsd, 12.5, 'Kriz Masasi tabloyu tam gorur');
  // gizliyken kur degisir: yine hicbir sey
  c.act('fx:update', { rates: { KZY: 20 } });
  assert.equal(c.patchOf(c.d1), null);
  // devlet acilir: kart ve satir ayni yamada, guncel kurla
  c.act('item:update', { id: st.id, patch: { visibility: { mode: 'public' } } });
  for (const p of [c.d1, c.obs]) {
    const patch = c.patchOf(p);
    assert.equal(patch.govs.upsert[0].currency, 'KZY');
    assert.equal(patch.session.settings.fx.rates.KZY.perUsd, 20);
    assert.equal(patch.session.settings.fx.custom[0].name, KZY.name);
    assert.equal('auto' in patch.session.settings.fx, false, 'satirin kaynagi izleyiciye gitmez');
  }
  // yalniz Yunanistan gorur: Turkiye satiri da birakir
  c.act('item:update', { id: st.id, patch: { visibility: { mode: 'custom', allowedProfiles: [c.d2.id], allowedGroups: [] } } });
  assert.equal(c.fxOf(c.d1), undefined);
  assert.equal(c.fxOf(c.d2).rates.KZY.perUsd, 20);
  c.undo();
  assert.ok(c.fxOf(c.d1));
});

test('S-1: gizli devlet silinince parasi "kullanilmayan" satir olarak ortaya cikmaz; geri al da sizdirmaz', () => {
  const c = scene();
  const st = c.state();
  c.act('gov:update', { id: st.id, patch: { currency: 'KZY' }, customCurrency: KZY });
  c.act('item:delete', { id: st.id });
  assert.ok(c.s.settings.fx.custom.some((x) => x.code === 'KZY'), 'para Kriz Masasinin tablosunda durur');
  for (const p of [c.d1, c.obs]) { assert.equal(c.patchOf(p), null); assert.equal(c.fxOf(p), undefined); }
  c.undo();
  c.undo();
  assert.equal(c.fxOf(c.d1), undefined);
});

test('S-1: gizli devletin parasi herkese acik bir kartta da kullaniliyorsa satir gider', () => {
  const c = scene();
  const st = c.state();
  c.act('gov:update', { id: 'GEO', patch: { currency: 'GEL' } });
  assert.ok(c.fxOf(c.d1).rates.GEL);
  c.act('gov:update', { id: st.id, patch: { currency: 'GEL' } });
  assert.ok(c.fxOf(c.d1).rates.GEL);
  // acik kart parayi birakinca yalniz gizli kullanim kalir: satir gider
  c.act('gov:update', { id: 'GEO', patch: { currency: 'EUR' } });
  assert.equal(c.fxOf(c.d1).rates.GEL, undefined);
  assert.ok(c.fxOf(c.d1).rates.EUR);
});

test('S-3: gizli ekonomideki borcun parasi rakibe ve gozlemciye gitmez; delegasyon kart ve satiri ayni yamada alir', () => {
  const c = scene();
  c.act('gov:update', { id: 'TUR', patch: { currency: 'TRY', econ: { gdp: 1e12, budget: 1e9 }, delegation: { profiles: [c.d1.id] }, secret: ['econ', 'ledger'] } });
  assert.ok(c.fxOf(c.d2).rates.TRY, 'kartin parasi bugunku gibi acik');
  c.act('gov:loan', { id: 'TUR', action: 'record', loan: { cur: 'RUB', amount: 100, from: 'Gizli alacakli' } });
  for (const p of [c.d2, c.obs]) {
    assert.equal(c.patchOf(p), null, `${p.username}: ileti yok`);
    assert.equal(c.fxOf(p).rates.RUB, undefined);
  }
  const own = c.patchOf(c.d1);
  assert.equal(own.govs.upsert[0].loans[0].cur, 'RUB');
  assert.ok(own.session.settings.fx.rates.RUB.perUsd > 0, 'delegasyon kendi borcunu dogru kurla cevirir');
  // gizli borcun kuru oynar: rakibe ileti yok
  c.act('fx:update', { shock: { code: 'RUB', pct: -20 } });
  assert.equal(c.patchOf(c.d2), null);
  // ekonomi acilir: kalem ve satir ayni yamada
  c.act('gov:update', { id: 'TUR', patch: { secret: null } });
  const opened = c.patchOf(c.d2);
  assert.equal(opened.govs.upsert[0].loans[0].cur, 'RUB');
  assert.ok(opened.session.settings.fx.rates.RUB);
  // borc silinince satir da gider (kimse kullanmiyor, masa elle eklemedi)
  c.act('gov:update', { id: 'TUR', patch: { secret: ['econ', 'ledger'] } });
  assert.equal(c.fxOf(c.d2).rates.RUB, undefined);
});

test('masanin elle ekledigi para gorunur; gizli yerde kullanilinca gider; borc penceresinde olusturulan para elle eklenmis sayilmaz', () => {
  const c = scene();
  c.act('fx:update', { rates: { CHF: 0.9 } });
  c.act('fx:update', { custom: { add: { code: 'ATL', name: 'Atlas', perUsd: 3 } } });
  for (const p of [c.d1, c.obs]) {
    assert.equal(c.fxOf(p).rates.CHF.perUsd, 0.9);
    assert.equal(c.fxOf(p).custom[0].code, 'ATL');
  }
  c.act('gov:update', { id: 'TUR', patch: { currency: 'TRY', econ: { gdp: 1e12 }, secret: ['econ'] } });
  c.act('gov:loan', { id: 'TUR', action: 'record', loan: { cur: 'CHF', amount: 100 } });
  assert.equal(c.fxOf(c.d1).rates.CHF, undefined);
  assert.ok(c.fxOf(c.d1).rates.ATL);
  // borc penceresindeki "Kurgusal para olustur": once para, sonra borc (iki islem)
  c.act('fx:update', { custom: { add: { code: 'GZL', name: 'Gizli Para', perUsd: 5 } }, forGov: 'TUR' });
  assert.equal(c.patchOf(c.d1), null);
  c.act('gov:loan', { id: 'TUR', action: 'record', loan: { cur: 'GZL', amount: 100 } });
  assert.equal(c.patchOf(c.d1), null);
  assert.equal(JSON.stringify(c.full(c.d1)).includes('GZL'), false);
});

test('taraf gozuyle bakma, sunum ve kayit oynaticisi ayni suzmeyi kullanir; oturum bilgisi tek basina kur tasimaz', () => {
  const c = scene();
  const st = c.state();
  c.act('gov:update', { id: st.id, patch: { currency: 'KZY' }, customCurrency: KZY });
  c.act('gov:update', { id: 'GEO', patch: { currency: 'GEL' } });
  const raw = c.full(c.admin); // Kriz Masasinin istemcisindeki ham durum
  for (const p of [c.d1, PUBLIC_VIEWER]) assert.deepEqual(Object.keys(filterStateFor(raw, p).session.settings.fx.rates), ['GEL']);
  const round = publicRoundView(raw, roundContent(c.s), PUBLIC_VIEWER);
  assert.equal(JSON.stringify(round).includes('KZY'), false);
  assert.ok(round.session.settings.fx.rates.GEL);
  assert.equal(sessionMeta(c.s).settings.fx, undefined, 'guvenli varsayilan');
  assert.ok(sessionMeta(c.s, { admin: true }).settings.fx.rates.KZY);
});

test('fx.auto: kartla acilan satirlarin isareti normalize, kur ve sok yazimlarinda korunur; satiri giden kod isaretten duser; eski tablo ayni', () => {
  const old = { rates: { TRY: { perUsd: 40 } } };
  assert.deepEqual(normalizeFx(old), old, 'isaretsiz eski tablo bayt bayt ayni');
  let fx = normalizeFx({ rates: { RUB: { perUsd: 80 }, TRY: { perUsd: 40 } }, auto: ['RUB', 'RUB', 'XXQ', 5] });
  assert.deepEqual(fx.auto, ['RUB']);
  fx = calibrateRate(fx, 'RUB', 90, '2026-01-01');
  fx = setRate(fx, 'RUB', 100, '2026-01-02');
  fx = rebaseRef(fx, 'RUB', '2026-01-03');
  assert.deepEqual(fx.auto, ['RUB']);
  const c = scene();
  c.act('gov:update', { id: 'TUR', patch: { currency: 'TRY' } });
  assert.deepEqual(c.s.settings.fx.auto, ['TRY']);
  c.act('gov:update', { id: 'TUR', patch: { currency: 'EUR' } });
  c.act('fx:update', { rates: { TRY: null } });
  assert.deepEqual(c.s.settings.fx.auto, ['EUR']);
});

// ---------------------------------------------------------------- S-2: gercek sunucu

async function withServer(fn) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-v40siz-'));
  const srv = await startServer({ port: 0, host: '127.0.0.1', quiet: true, backupIntervalMs: 0, dataDir });
  const base = `http://127.0.0.1:${srv.port}`;
  const socks = [];
  const http = async (method, url, body) => (await fetch(base + url, {
    method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })).json();
  const connect = (token) => new Promise((resolve, reject) => {
    const sock = ioc(base, { auth: { token }, query: { zt: token }, transports: ['websocket'], reconnection: false, forceNew: true });
    const c = { sock, msgs: [] };
    const whole = wholeGovs(); // parca kart yamasi birlesir (SPEC-v46 O1)
    sock.onAny((event, data) => c.msgs.push({ event, data: whole(event, data) }));
    c.opOk = (kind, payload = {}) => new Promise((r, j) => sock.emit('op', { kind, ...payload }, (x) => (x.ok ? r(x.data) : j(new Error(`${kind}: ${x.error}`)))));
    sock.once('state', () => resolve(c));
    sock.once('connect_error', reject);
    socks.push(sock);
  });
  try { await fn({ http, connect }); } finally {
    for (const s of socks) s.disconnect();
    await srv.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

test('S-2: gorunen bir degisiklikten sonra gizli genis islem delegeye ve gozlemciye hicbir ileti gondermez; gorunen genis islem gider', async () => {
  await withServer(async ({ http, connect }) => {
    const created = await http('POST', '/api/sessions', { name: 'S2', adminUsername: 'masa', adminPassword: 'gizli-sifre-26' });
    const A = await connect(created.token);
    const open = (await A.opOk('layer:create', { layer: { name: 'Acik', visibility: { mode: 'public' } } })).layer;
    const secret = (await A.opOk('layer:create', { layer: { name: 'Hazirlik', visibility: { mode: 'admin' } } })).layer;
    const marker = (layerId, title) => ({ type: 'marker', title, layerId, geometry: { type: 'Point', coordinates: [35, 39] } });
    const shown = (await A.opOk('item:create', { item: marker(open.id, 'Gorunen') })).item;
    await A.opOk('profile:create', { username: 'taraf', password: 'abcd', role: 'delegate' });
    await A.opOk('profile:create', { username: 'basin', password: 'abcd', role: 'observer' });
    const login = async (u) => connect((await http('POST', '/api/login', { code: created.code, username: u, password: 'abcd' })).token);
    const who = [await login('taraf'), await login('basin')];
    const run = async (fn) => {
      for (const c of who) { await bariyer(c); c.from = c.msgs.length; }
      await fn();
      for (const c of who) await bariyer(c);
      return who.map((c) => c.msgs.slice(c.from).map((m) => m.event));
    };
    const rename = (t) => run(() => A.opOk('item:update', { id: shown.id, patch: { title: t } }));
    const none = [[], []];
    assert.deepEqual(await rename('Ad 1'), [['patch'], ['patch']]);
    assert.deepEqual(await run(() => A.opOk('bulk:import', { items: [marker(secret.id, 'GIZLI_1')] })), none, 'ice aktarma');
    assert.deepEqual(await run(() => A.opOk('bulk:import', { items: [marker(secret.id, 'GIZLI_2')] })), none, 'ikinci ice aktarma');
    await rename('Ad 2');
    assert.deepEqual(await run(() => A.opOk('layer:applyVisibility', { id: secret.id, visibility: { mode: 'admin' }, resetItems: true })), none, 'katmana uygula');
    await rename('Ad 3');
    assert.deepEqual(await run(() => A.opOk('layer:update', { id: secret.id, patch: { visibility: { mode: 'admin' }, name: 'Baska' } })), none, 'katman gorunurlugu');
    // gorunen genis islem gider ve icerik tamdir
    assert.deepEqual(await run(() => A.opOk('bulk:import', { items: [marker(open.id, 'ACIK_2')] })), [['state'], ['state']]);
    const st = who[0].msgs.filter((m) => m.event === 'state').pop().data;
    assert.deepEqual(st.items.map((i) => i.title).sort(), ['ACIK_2', 'Ad 3']);
    // tam durumdan sonra yama ve yine gizli islem
    const p = await rename('Ad 4');
    assert.deepEqual(p, [['patch'], ['patch']]);
    assert.deepEqual(await run(() => A.opOk('bulk:import', { items: [marker(secret.id, 'GIZLI_3')] })), none);
    // gizli islem geri alinir (genis): yine hicbir sey
    const revs = who.map((c) => c.msgs.filter((m) => m.event === 'patch' && m.data.rev).pop().data.rev);
    await rename('Ad 5');
    assert.deepEqual(who.map((c) => c.msgs.filter((m) => m.event === 'patch' && m.data.rev).pop().data.rev), revs.map((r) => r + 1), 'sira atlamadi');
  });
});

// ---------------------------------------------------------------- bagimsiz sinama bulgulari (docs/denetim/v40-2026-12-16/sinama-a4.md)

test('ulke penceresinden (Excel, kur notu) ya da kullanilan paraya acilan kur satiri masanin kendi ekledigi para sayilmaz', () => {
  const c = scene();
  const st = c.state();
  // Excel onizlemesindeki "Kura uygula": kart yazilmadan once kur gider
  c.act('fx:update', { pair: { a: 'ZAR', b: 'USD', x: 0.054 }, forGov: st.id });
  assert.equal(c.patchOf(c.d1), null);
  assert.equal(c.fxOf(c.d1), undefined);
  // v39 kaydi: gizli devletin parasinin kuru yok; masa tahtadan belirler, sonra devlet silinir
  c.act('gov:update', { id: st.id, patch: { currency: 'RUB' } });
  c.s.settings = { ...c.s.settings, fx: { rates: { ZAR: c.s.settings.fx.rates.ZAR }, auto: ['ZAR'] } };
  c.act('fx:update', { rates: { RUB: 90 } });
  c.act('item:delete', { id: st.id });
  for (const p of [c.d1, c.d2, c.obs]) assert.equal(c.fxOf(p), undefined, p.username);
  // masanin kendi ekledigi para yine herkese gider; var olan elle satir forGov ile isaretlenmez
  c.act('fx:update', { rates: { CHF: 0.9 } });
  c.act('fx:update', { pair: { a: 'CHF', b: 'USD', x: 1.2 }, forGov: 'TUR' });
  assert.deepEqual(Object.keys(c.fxOf(c.d1).rates), ['CHF']);
});

test('kayit oynaticisi: kayitta acik, canlida gizli devletin parasi sunumda gosterilmez', () => {
  const c = scene();
  const st = c.state(c.open);
  c.act('gov:update', { id: st.id, patch: { currency: 'KZY' }, customCurrency: KZY });
  c.act('gov:update', { id: 'GEO', patch: { currency: 'GEL' } });
  const round = structuredClone(roundContent(c.s));
  assert.ok(publicRoundView(c.full(c.admin), round).session.settings.fx.rates.KZY, 'canlida da acikken gorunur');
  c.act('item:update', { id: st.id, patch: { visibility: { mode: 'admin' } } });
  const out = publicRoundView(c.full(c.admin), round);
  assert.equal(JSON.stringify(out).includes('KZY'), false);
  assert.ok(out.session.settings.fx.rates.GEL);
});

test('dolu kur tablosunda isaret koymak satir dusurmez', () => {
  const custom = Array.from({ length: 40 }, (_, i) => ({ code: `Q${String.fromCharCode(65 + (i / 26 | 0))}${String.fromCharCode(65 + (i % 26))}`, name: 'P'.repeat(40), nameEn: 'E'.repeat(40), symbol: 'SSSS' }));
  const codes = CURRENCIES.map((x) => x.code).filter((x) => x !== 'USD');
  const entry = { perUsd: 1.23456, ref: 1.23456, refAt: '2030-01-01', was: 1.23456 };
  const full = normalizeFx({ custom, rates: Object.fromEntries(codes.map((k) => [k, entry])) });
  const n = Object.keys(full.rates).length;
  assert.ok(n < codes.length || JSON.stringify(full).length > 12000, 'tablo tavana yakin');
  const marked = normalizeFx({ ...full, auto: Object.keys(full.rates) });
  assert.equal(Object.keys(marked.rates).length, n);
  assert.equal(marked.auto.length, n);
});
