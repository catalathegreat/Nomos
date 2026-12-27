// SPEC-v13 birlesme sonrasi bagimsiz inceleme (docs/denetim/analiz-2026-11-15b/v13-inceleme-sunucu.md ve
// v13-inceleme-arayuz.md) bulgularinin duzeltme testleri. Kurgusal Model BM kriz haritasi ve masa oyunu: birlik
// puanlarini kullanici yazar, gercek dunya silah verisi yoktur. Zararsiz bir oyun aracinin kendi kalite denetimi.
// Her test inceleyicinin ozgun senaryosunu (ayni adimlar, ayni sayilar) kurar. Canli sunucular os.tmpdir() altinda,
// 127.0.0.1 port 0'da acilir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { io as ioc } from 'socket.io-client';
import { startServer } from '../../server/index.js';
import { createDb } from '../../server/db.js';
import { applyOp, newSessionData, makeProfile } from '../../server/ops.js';
import { simulateBattle } from '../../shared/combat.js';
import { SOCKET_REJECT_MAX, TOKEN_REJECT_MAX } from '../../server/realtime.js';
import { mainAll } from '../yardimcilar/main-kaynak.js';

const FAKE = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = (p) => fs.mkdtempSync(path.join(os.tmpdir(), `nomos-v13d-${p}-`));
const src = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const PUBLIC_VIS = { mode: 'public' };
const eperm = () => Object.assign(new Error('EPERM test'), { code: 'EPERM' });
const until = async (fn, ms = 5000, step = 20) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return true;
    await sleep(step);
  }
  return false;
};
async function quietErrors(fn) {
  const oe = console.error;
  const ow = console.warn;
  console.error = () => {};
  console.warn = () => {};
  try { return await fn(); } finally { console.error = oe; console.warn = ow; }
}

async function withServer(opts, fn) {
  const dataDir = tmp('srv');
  const srv = await startServer({ port: 0, host: '127.0.0.1', dataDir, quiet: true, backupIntervalMs: 0, mediaSweepMs: 0, ...opts });
  const base = `http://127.0.0.1:${srv.port}`;
  const socks = [];
  const api = {
    srv,
    base,
    async http(method, url, body) {
      const res = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
      return { status: res.status, data: await res.json().catch(() => null) };
    },
    connect(token, extra = {}) {
      return new Promise((resolve, reject) => {
        const sock = ioc(base, { auth: { token }, query: { zt: token }, transports: ['websocket'], reconnection: false, forceNew: true, ...extra });
        const c = { sock };
        c.op = (kind, payload = {}) => new Promise((r) => sock.emit('op', { kind, ...payload }, r));
        c.opOk = async (kind, payload) => {
          const r = await c.op(kind, payload);
          assert.equal(r.ok, true, `${kind}: ${r.error}`);
          return r.data;
        };
        sock.once('state', () => resolve(c));
        sock.once('connect_error', (e) => { sock.close(); reject(e); });
        socks.push(sock);
      });
    },
    track(sock) { socks.push(sock); },
    async committee(name = 'V13D') {
      const created = await api.http('POST', '/api/sessions', { name, adminUsername: 'masa', adminPassword: 'gizli-sifre-1' });
      assert.equal(created.status, 201);
      return created.data;
    },
    async login(code, username, password) {
      const r = await api.http('POST', '/api/login', { code, username, password });
      assert.equal(r.status, 200, JSON.stringify(r.data));
      return r.data.token;
    },
  };
  try {
    await fn(api);
  } finally {
    for (const so of socks) so.disconnect();
    await srv.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

// ================================================================ RS-1

// rs_moveout.mjs: komite yazilir, disk bozulur, ad degisir, arsivleme denenir ve duser, disk duzelir
async function moveOutScene({ retryDelaysMs = [100], op = 'archive' } = {}) {
  const dir = tmp('rs1');
  let broken = false;
  const db = createDb(dir, { saveDelayMs: 20, retryDelaysMs, faults: { sessionWrite: () => { if (broken) throw eperm(); } } });
  db.load();
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz', role: 'admin', passHash: FAKE });
  const s = { ...newSessionData({ name: 'Test', admin }), id: 's_moveout01', code: 'MOV123' };
  db.add(s);
  await db.flush();
  broken = true;
  s.name = 'DEGISTI-1';
  db.save(s.id);
  await sleep(200);
  assert.ok(db.saveError(s.id), 'hata surerken saveError dolu');
  const err = await db[op](s.id).then(() => null, (e) => e);
  assert.ok(err, 'tasima dustu');
  assert.match(err.message, /taşınamadı/);
  assert.match(err.messageEn || '', /could not be moved/);
  broken = false;
  const diskName = () => JSON.parse(fs.readFileSync(path.join(dir, 'sessions', `${s.id}.json`), 'utf8')).name;
  return { db, s, dir, diskName };
}

test('RS-1: kayit duserken arsivleme denemesi yeniden denemeyi oldurmez; disk duzelince son hal yazilir', async () => {
  await quietErrors(async () => {
    const { db, s, dir, diskName } = await moveOutScene();
    await sleep(1500); // yeniden deneme araligi 100 ms: 15 kat
    assert.equal(db.saveError(s.id), null, 'saveError kalkti');
    assert.equal(diskName(), 'DEGISTI-1');
    assert.equal(await db.flush({ final: true }), 0);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

test('RS-1: silme (cop) denemesi de ayni; kapanis flush yazimi dusmus komiteyi bir kez dener', async () => {
  await quietErrors(async () => {
    // Yeniden deneme 60 sn: disk duzeldikten hemen sonra kapanis gelir; flush yazimi dusmus komiteyi yazmali
    const { db, s, dir, diskName } = await moveOutScene({ retryDelaysMs: [60000], op: 'trash' });
    const unsaved = await db.flush({ final: true });
    assert.equal(unsaved, 0, 'kapanista yazildi');
    assert.equal(diskName(), 'DEGISTI-1');
    assert.equal(db.saveError(s.id), null);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

test('RS-1: bellekten cikarma yazma hakki yokken yeniden deneme zamanlayicisini silmez', async () => {
  await quietErrors(async () => {
    const dir = tmp('rs1u');
    let broken = false;
    let canWrite = true;
    const db = createDb(dir, { saveDelayMs: 20, retryDelaysMs: [150], idleUnloadMin: 1 / 600000, canWrite: () => canWrite,
      faults: { sessionWrite: () => { if (broken) throw eperm(); } } });
    db.load();
    const admin = makeProfile({ username: 'masa', role: 'admin', passHash: FAKE });
    const s = { ...newSessionData({ name: 'Test', admin }), id: 's_unload0001', code: 'UNL123' };
    db.add(s);
    await db.flush();
    broken = true;
    s.name = 'DEGISTI-2';
    db.save(s.id);
    await sleep(60);
    assert.ok(db.saveError(s.id));
    canWrite = false;
    await db.unloadIdle();
    canWrite = true;
    broken = false;
    await sleep(800);
    const disk = JSON.parse(fs.readFileSync(path.join(dir, 'sessions', `${s.id}.json`), 'utf8')).name;
    assert.equal(disk, 'DEGISTI-2', 'yeniden deneme yasadi');
    await db.flush({ final: true });
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

// ================================================================ RS-2

test('RS-2: 49 uygulanmis + 1 bekleyen rapor; baska cephede yeni simulasyon bekleyeni silmez, sonra uygulanir', () => {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz', role: 'admin', passHash: FAKE });
  const s = newSessionData({ name: 'M4', admin });
  const act = (kind, payload = {}, ctx = {}) => applyOp(s, admin, { kind, ...payload }, ctx);
  const layer = act('layer:create', { layer: { name: 'L', visibility: PUBLIC_VIS } }).data.layer;
  const fa = act('faction:create', { faction: { name: 'Mavi' } }).data.faction;
  const fb = act('faction:create', { faction: { name: 'Sari' } }).data.faction;
  act('faction:relation', { a: fa.id, b: fb.id, relation: 'hostile' });
  const inf = act('unitType:create', { unitType: { name: 'P', category: 'infantry' } }).data.unitType;
  const mk = (f, lng) => act('item:create', { item: { type: 'marker', layerId: layer.id, title: `I${lng}`, factionId: f.id,
    geometry: { type: 'Point', coordinates: [lng, 33.06] }, forces: [{ typeId: inf.id, count: 5000 }] } }).data.item;
  const a = mk(fa, 35.55); const b = mk(fb, 35.554);
  const c = mk(fa, 20.0); const d = mk(fb, 20.004);
  const sim = (A, B, seed) => act('battle:simulate', { sideA: [A.id], sideB: [B.id], seed }, { simulate: simulateBattle, terrain: {} }).data.battle;
  for (let k = 0; k < 49; k++) sim(a, b, k);
  s.battles = s.battles.map((x) => ({ ...x, applied: true }));
  const oldest = s.battles[0].id;
  const X = sim(a, b, 500);
  assert.equal(s.battles.length, 50);
  sim(c, d, 501);
  assert.equal(s.battles.filter((x) => !x.total).length, 50);
  assert.ok(s.battles.some((x) => x.id === X.id), 'bekleyen X duruyor');
  assert.equal(s.battles.some((x) => x.id === oldest && !x.total), false, 'en eski uygulanmis rapor atildi');
  const res = act('battle:apply', { id: X.id });
  assert.ok(res);
  assert.equal(s.battles.find((x) => x.id === X.id).applied, true);
});

// ================================================================ RS-3

test('RS-3: 40 delege ayni taraf hesabiyla; ag kesintisinden kalan kopuk soketler tavanda yeri doldurmaz, herkes birkac saniyede doner', { timeout: 60000 }, async () => {
  // Inceleyicinin senaryosundaki tavan (profil basina 60) sabitlenir: varsayilan kapanista 120'ye cikti, kopuk soketin
  // yerini devretme yolu ancak tavan dolunca calisir
  await withServer({ socketCaps: { perToken: 6, perProfile: 60, perIp: 300 } }, async (api) => {
    const c = await api.committee();
    const A = await api.connect(c.token);
    await A.opOk('profile:create', { username: 'savunma_bakani', password: 'pw-sav', role: 'delegate', canEdit: false });
    const N = 40;
    const tokens = [];
    for (let i = 0; i < N; i++) tokens.push(await api.login(c.code, 'savunma_bakani', 'pw-sav'));
    // TCP vekili: kesintide istemci tarafini kapatir, sunucu tarafini sessiz acik birakir (Wi-Fi / mobil gecis)
    const pairs = new Set();
    const allPairs = [];
    const port = Number(new URL(api.base).port);
    const proxy = net.createServer((cl) => {
      const up = net.connect(port, '127.0.0.1');
      const pr = { cl, up, live: true };
      pairs.add(pr);
      allPairs.push(pr);
      cl.on('data', (dd) => { if (pr.live) up.write(dd); });
      up.on('data', (dd) => { if (pr.live) cl.write(dd); });
      cl.on('error', () => {}); up.on('error', () => {});
      cl.on('close', () => { if (pr.live) up.destroy(); pairs.delete(pr); });
      up.on('close', () => { if (pr.live) cl.destroy(); });
    });
    await new Promise((r) => proxy.listen(0, '127.0.0.1', r));
    const base = `http://127.0.0.1:${proxy.address().port}`;
    // Istemci api.js gibi: auth.tab (sekme anahtari), kopunca socket.io yeniden baglanir; tavan reddinde bekleyip dener
    const clients = tokens.map((token, i) => {
      const tab = `sekme_rs3_${String(i).padStart(8, '0')}`;
      const s = ioc(base, { auth: { token, tab }, query: { zt: token }, transports: ['websocket'], forceNew: true,
        reconnectionDelay: 300, reconnectionDelayMax: 1000 });
      api.track(s);
      const cc = { s, limits: 0 };
      s.on('connect_error', (err) => {
        if (err && err.data && err.data.code === 'socketLimit') {
          cc.limits++;
          setTimeout(() => { if (!cc.closed && !s.connected) s.connect(); }, Number(err.data.retryMs) || 15000);
        }
      });
      return cc;
    });
    try {
      assert.ok(await until(() => clients.every((x) => x.s.connected), 10000), 'baslangic: 40/40 bagli');
      for (const pr of [...pairs]) { pr.live = false; pr.cl.destroy(); }
      assert.ok(await until(() => clients.every((x) => !x.s.connected), 3000), 'kesinti: 0/40');
      const t0 = Date.now();
      const back = await until(() => clients.every((x) => x.s.connected), 10000, 50);
      const up = clients.filter((x) => x.s.connected).length;
      assert.ok(back, `kesintiden sonra 10 sn icinde bagli=${up}/${N}, tavana takilan=${clients.filter((x) => x.limits).length}`);
      assert.ok(Date.now() - t0 < 10000);
      assert.equal(clients.reduce((n, x) => n + x.limits, 0), 0, 'tavan reddi yok');
      // sayaclar: profil tavanini asmaz (yalniz tavan dolunca kopuk soket kapatilir; kalanlar ping zaman asiminda duser)
      const counts = api.srv.realtime.socketCounts();
      const prof = Object.entries(counts).filter(([k]) => k.startsWith('p:') && k.includes(c.sessionId));
      assert.ok(prof.some(([, v]) => v >= N && v <= 60), JSON.stringify(prof));
    } finally {
      for (const x of clients) { x.closed = true; x.s.close(); }
      for (const pr of allPairs) { pr.up.destroy(); pr.cl.destroy(); }
      proxy.close();
    }
  });
});

test('RS-3: tavan dolu degilken ayni sekme anahtariyla ikinci soket eskisini kapatmaz; jeton tavaninda sekme anahtari olmayan 7. soket yine reddedilir', async () => {
  await withServer({}, async (api) => {
    const c = await api.committee();
    const tab = 'sekme_rs3_esdeger01';
    const s1 = await api.connect(c.token, { auth: { token: c.token, tab } });
    const s2 = await api.connect(c.token, { auth: { token: c.token, tab } });
    await sleep(100);
    assert.equal(s1.sock.connected, true, 'tavan dolu degil: eski soket kapanmadi');
    assert.equal(s2.sock.connected, true);
    const more = [];
    for (let i = 0; i < 4; i++) more.push(await api.connect(c.token));
    const err = await api.connect(c.token).then(() => null, (e) => e);
    assert.ok(err && err.data && err.data.code === 'socketLimit' && err.data.scope === 'token', '7. soket reddedildi');
  });
});

// ================================================================ RS-4

test('RS-4: tek jetonla art arda 6 soket, her birinde 40 gecersiz op; islenen ret toplami jeton tavanini asmaz', async () => {
  await withServer({}, async (api) => {
    const c = await api.committee();
    const A = await api.connect(c.token);
    await A.opOk('profile:create', { username: 'karsi_komite', password: 'pw-karsi', role: 'delegate', canEdit: true });
    const tok = await api.login(c.code, 'karsi_komite', 'pw-karsi');
    let processed = 0;
    const per = [];
    for (let k = 0; k < 6; k++) {
      const S = await api.connect(tok);
      const rs = await Promise.all(Array.from({ length: 40 }, () => S.op('item:delete', { id: 'i_yokyokyokyok' })));
      assert.equal(rs.every((r) => !r.ok), true);
      const blocked = rs.filter((r) => /geçersiz işlem geldi/.test(r.error || '') && /invalid actions/.test(r.errorEn || '')).length;
      per.push(40 - blocked);
      processed += 40 - blocked;
      S.sock.disconnect();
    }
    assert.equal(per[0], SOCKET_REJECT_MAX, 'ilk soket kendi tavanina kadar');
    assert.ok(processed <= TOKEN_REJECT_MAX, `ayni jeton islenen gecersiz op: ${processed} (${per.join(',')})`);
    // baska delegenin (ayri jeton) gercek islemi etkilenmez
    const layer = (await A.opOk('layer:create', { layer: { name: 'Açık', visibility: PUBLIC_VIS } })).layer;
    await A.opOk('profile:create', { username: 'dost', password: 'pw-dost', role: 'delegate', canEdit: true });
    const other = await api.connect(await api.login(c.code, 'dost', 'pw-dost'));
    const ok = await other.op('item:create', { item: { type: 'marker', layerId: layer.id, title: 'Gerçek', geometry: { type: 'Point', coordinates: [30, 40] } } });
    assert.equal(ok.ok, true, ok.error);
  });
});

// ================================================================ RS-5

test('RS-5: A komitesinin yazimi surekli duser, B yazilabilir; saglik ucu 503 ve iki dilli neden (komite adi/kodu yok)', async () => {
  await quietErrors(async () => {
    let badId = null;
    await withServer({ idleSweepMs: 0, dbOptions: { saveDelayMs: 10, retryDelaysMs: [200], faults: { sessionWrite: (sid) => { if (sid === badId) throw eperm(); } } } }, async (api) => {
      const A = await api.committee('A');
      const B = await api.committee('B');
      await sleep(100);
      badId = A.sessionId;
      const a = api.srv.db.get(A.sessionId); a.name = 'A2'; api.srv.db.save(A.sessionId);
      const b = api.srv.db.get(B.sessionId);
      for (let i = 0; i < 6; i++) { await sleep(250); b.name = `B${i}`; api.srv.db.save(B.sessionId); }
      await sleep(300);
      assert.ok(api.srv.db.saveError(A.sessionId), 'A yazamiyor');
      assert.equal(api.srv.db.failingCount(), 1);
      const h = await api.http('GET', '/api/health');
      assert.equal(h.status, 503);
      assert.equal(h.data.ok, false);
      assert.equal(h.data.name, 'Nomos');
      assert.match(h.data.error, /komite/i);
      assert.match(h.data.errorEn, /committee/i);
      const body = JSON.stringify(h.data);
      for (const leak of [A.code, A.sessionId, 'A2']) assert.equal(body.includes(leak), false, `saglik ucu ${leak} sizdirmaz`);
      badId = null;
      assert.ok(await until(() => api.srv.db.failingCount() === 0, 3000), 'disk duzelince hata kalkti');
      assert.equal((await api.http('GET', '/api/health')).status, 200);
    });
  });
});

test('RS-5: kilit yoklamasi saglik ucunu adindan tanir (ok:false 503 yine Nomos; kilit devralinmaz)', () => {
  const lock = src('server/lock.js');
  assert.match(lock, /j && j\.name === name \? 'nomos'/);
  assert.equal(/j\.ok === true && j\.name/.test(lock), false);
});

// ================================================================ arayuz (istemci modulleri, kucuk sahte DOM)
// Istemci modulleri tarayici icin yazilmis ('/shared/...' yolu); v13-arayuz.test.js ile ayni cozumleme kancasi ve sahte
// DOM. Sunucu testleri (gercek fetch ve soket) bittikten sonra, ilk istemci testinde kurulur.

let dom = null;
async function clientDom() {
  if (dom) return dom;
  const { registerHooks } = await import('node:module');
  const ROOT = new URL('../../', import.meta.url);
  registerHooks({
    resolve(specifier, context, next) {
      if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
      return next(specifier, context);
    },
  });
  const memory = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } }; };
  globalThis.localStorage = memory();
  globalThis.localStorage.setItem('nomos.lang', 'tr');
  globalThis.sessionStorage = memory();
  globalThis.window = globalThis;
  globalThis.addEventListener = () => {};
  globalThis.removeEventListener = () => {};
  class FakeNode {}
  class FakeText extends FakeNode {
    constructor(text) { super(); this.data = String(text); this.parentNode = null; }
    get textContent() { return this.data; }
  }
  const dataKey = (k) => k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
  function matchOne(n, sel) {
    const re = /([a-zA-Z][\w-]*)|\.([\w-]+)|#([\w-]+)|\[([\w-]+)(?:="([^"]*)")?\]/g;
    let m;
    let any = false;
    while ((m = re.exec(sel))) {
      any = true;
      if (m[1] && n.tagName !== m[1].toUpperCase()) return false;
      if (m[2] && !n.classList.contains(m[2])) return false;
      if (m[3] && n.id !== m[3]) return false;
      if (m[4]) {
        const v = n.getAttribute(m[4]);
        if (v === null) return false;
        if (m[5] !== undefined && v !== m[5]) return false;
      }
    }
    return any;
  }
  class FakeEl extends FakeNode {
    constructor(tag) {
      super();
      this.tagName = String(tag).toUpperCase();
      this.childNodes = []; this.parentNode = null; this.attrs = {}; this.dataset = {}; this.style = {}; this.listeners = {};
      this.hidden = false; this.disabled = false; this.id = ''; this.value = '';
      const cls = new Set();
      this.classList = {
        add: (...c) => c.forEach((x) => cls.add(x)), remove: (...c) => c.forEach((x) => cls.delete(x)),
        contains: (c) => cls.has(c) || String(this.className || '').split(' ').includes(c),
        toggle: (c, on) => { const want = on === undefined ? !cls.has(c) : !!on; if (want) cls.add(c); else cls.delete(c); return want; },
      };
      this.className = '';
    }
    get isConnected() { let x = this; while (x.parentNode) x = x.parentNode; return x === globalThis.document.body; }
    get children() { return this.childNodes.filter((n) => n instanceof FakeEl); }
    get firstChild() { return this.childNodes[0] || null; }
    get lastElementChild() { const c = this.children; return c[c.length - 1] || null; }
    get textContent() { return this.childNodes.map((n) => n.textContent).join(''); }
    set textContent(v) { for (const c of this.childNodes) c.parentNode = null; this.childNodes = []; if (v !== '') this.append(new FakeText(v)); }
    set innerHTML(v) { this.textContent = String(v).replace(/<[^>]*>/g, ''); }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    getAttribute(k) {
      if (k in this.attrs) return this.attrs[k];
      if (k.startsWith('data-') && this.dataset[dataKey(k)] !== undefined) return String(this.dataset[dataKey(k)]);
      return null;
    }
    hasAttribute(k) { return this.getAttribute(k) !== null; }
    removeAttribute(k) { delete this.attrs[k]; }
    addEventListener(ev, fn) { (this.listeners[ev] ||= []).push(fn); }
    removeEventListener(ev, fn) { this.listeners[ev] = (this.listeners[ev] || []).filter((x) => x !== fn); }
    append(...nodes) { for (const n of nodes) { if (n === null || n === undefined) throw new Error('append(null): tarayici ekrana "null" yazar'); if (n.parentNode) n.parentNode.removeChild(n); n.parentNode = this; this.childNodes.push(n); } }
    prepend(...nodes) { for (const n of nodes.reverse()) { if (n.parentNode) n.parentNode.removeChild(n); n.parentNode = this; this.childNodes.unshift(n); } }
    removeChild(n) { this.childNodes = this.childNodes.filter((x) => x !== n); n.parentNode = null; return n; }
    remove() { if (this.parentNode) this.parentNode.removeChild(this); }
    contains(n) { for (let x = n; x; x = x.parentNode) if (x === this) return true; return false; }
    closest(sel) { for (let x = this; x instanceof FakeEl; x = x.parentNode) if (sel.split(',').some((s) => matchOne(x, s.trim()))) return x; return null; }
    focus() { globalThis.document.activeElement = this; }
    blur() { if (globalThis.document.activeElement === this) globalThis.document.activeElement = globalThis.document.body; }
    getClientRects() { return [1]; }
    getBoundingClientRect() { return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }; }
    scrollIntoView() {}
    scrollTo() {}
    all() { const out = []; const walk = (n) => { for (const c of n.children) { out.push(c); walk(c); } }; walk(this); return out; }
    querySelectorAll(sel) {
      // virgullu liste ve bosluklu soy secicisi ('.modal-foot .btn')
      const parts = sel.replace(/:scope\s*>\s*/g, '').split(',').map((x) => x.trim().split(/\s+/));
      const fits = (n, chain) => {
        if (!matchOne(n, chain[chain.length - 1])) return false;
        let i = chain.length - 2;
        for (let x = n.parentNode; x instanceof FakeEl && i >= 0; x = x.parentNode) if (matchOne(x, chain[i])) i--;
        return i < 0;
      };
      return this.all().filter((n) => parts.some((chain) => fits(n, chain)));
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  }
  globalThis.Node = FakeNode;
  globalThis.Element = FakeEl;
  globalThis.HTMLInputElement = FakeEl;
  const body = new FakeEl('body');
  const docListeners = {};
  globalThis.document = {
    documentElement: new FakeEl('html'),
    body,
    activeElement: null,
    createElement: (tag) => new FakeEl(tag),
    createElementNS: (ns, tag) => new FakeEl(tag),
    createTextNode: (text) => new FakeText(text),
    getElementById: (id) => body.all().find((n) => n.id === id) || null,
    querySelector: (sel) => body.querySelector(sel),
    querySelectorAll: (sel) => body.querySelectorAll(sel),
    addEventListener: (ev, fn) => { (docListeners[ev] ||= []).push(fn); },
    removeEventListener: (ev, fn) => { docListeners[ev] = (docListeners[ev] || []).filter((x) => x !== fn); },
  };
  document.activeElement = body;
  const modalRoot = new FakeEl('div');
  modalRoot.id = 'modal-root';
  body.append(modalRoot);
  const i18n = await import('../../shared/i18n.js');
  const ui = await import('../../public/js/ui.js');
  const { store } = await import('../../public/js/store.js');
  const api = await import('../../public/js/api.js');
  const battle = await import('../../public/js/battle.js');
  const fx = await import('../../public/js/battlefx.js');
  const shell = await import('../../public/js/shell.js');
  const press = (key) => { for (const fn of [...(docListeners.keydown || [])]) fn({ key, defaultPrevented: false, preventDefault() {} }); };
  const click = (b) => b.listeners.click[0]({ preventDefault() {}, stopPropagation() {}, currentTarget: b });
  dom = { FakeEl, body, modalRoot, i18n, ui, store, api, battle, fx, shell, press, click, docListeners };
  return dom;
}

// Sahte soket: api.op'u gercek sunucu islemine (applyOp) baglar; connect_error ile tavan reddi de verilebilir
function fakeSocketTo(handler) {
  const handlers = {};
  const sock = {
    connected: true, auth: {},
    on(ev, fn) { (handlers[ev] ||= []).push(fn); return sock; },
    emit(ev, payload, ack) { if (ev === 'op') Promise.resolve().then(() => ack(handler(payload))); },
    fire(ev, data) { for (const fn of handlers[ev] || []) fn(data); },
    connect() {}, disconnect() { sock.connected = false; }, removeAllListeners() { for (const k of Object.keys(handlers)) delete handlers[k]; },
  };
  return sock;
}

// resim.py / resim2.py / resim3.py kurulumu: gercek motorla rapor, Kriz Masasinin rapor penceresi
async function reportScene() {
  const d = await clientDom();
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz', role: 'admin', passHash: FAKE });
  const s = newSessionData({ name: 'RA1', admin });
  const ctx = { simulate: simulateBattle, terrain: {} };
  const act = (kind, payload = {}) => applyOp(s, admin, { kind, ...payload }, ctx);
  const layer = act('layer:create', { layer: { name: 'L', visibility: PUBLIC_VIS } }).data.layer;
  const fa = act('faction:create', { faction: { name: 'Mavi' } }).data.faction;
  const fb = act('faction:create', { faction: { name: 'Sari' } }).data.faction;
  act('faction:relation', { a: fa.id, b: fb.id, relation: 'hostile' });
  const inf = act('unitType:create', { unitType: { name: 'P', category: 'infantry' } }).data.unitType;
  const mk = (f, lng) => act('item:create', { item: { type: 'marker', layerId: layer.id, title: `I${lng}`, factionId: f.id,
    geometry: { type: 'Point', coordinates: [lng, 33.06] }, forces: [{ typeId: inf.id, count: 5000 }] } }).data.item;
  const a = mk(fa, 35.55); const b = mk(fb, 35.554);
  const sync = () => { Object.assign(d.store.raw, JSON.parse(JSON.stringify({ items: s.items, factions: s.factions, unitTypes: s.unitTypes, layers: s.layers, battles: s.battles, relations: s.relations }))); };
  const log = [];
  const sock = fakeSocketTo((op) => {
    log.push(op.kind);
    try {
      const { kind, ...payload } = op;
      const res = act(kind, payload);
      sync();
      return { ok: true, data: res.data || {} };
    } catch (e) { return { ok: false, error: e.message, errorEn: e.messageEn }; }
  });
  globalThis.io = () => sock;
  d.api.connectSocket('jeton');
  d.store.raw.me = { id: admin.id, role: 'admin', username: 'masa' };
  d.store.viewAsId = null; d.store.presenting = false;
  d.store.connected = true;
  const first = act('battle:simulate', { sideA: [a.id], sideB: [b.id], seed: 7 }).data.battle;
  sync();
  const open = async (report) => {
    d.battle.openReport(report);
    await sleep(60);
    const box = d.modalRoot.lastElementChild.children[0];
    const btn = (re) => box.querySelectorAll('button').find((x) => re.test(x.textContent));
    return { box, watch: btn(/^Haritada izle$/), again: btn(/^Yeniden simüle et$/), apply: btn(/Sonuçları haritaya uygula/), close: btn(/^Kapat$/) };
  };
  const closeAll = async () => { while (d.modalRoot.lastElementChild) { d.press('Escape'); await sleep(5); } };
  return { d, s, act, sync, open, closeAll, first, log };
}

test('RA-1 (resim.py): uygulanmis raporda "Yeniden simule et"; yeni rapor uygulanmamis, "Sonuclari haritaya uygula" acik', async () => {
  const { d, s, act, sync, open, closeAll, first } = await reportScene();
  try {
    act('battle:apply', { id: first.id });
    sync();
    const applied = d.store.raw.battles.find((x) => x.id === first.id);
    assert.equal(applied.applied, true);
    const m = await open(applied);
    assert.equal(m.apply.disabled, true, 'once: uygulanmis rapor, dugme kapali');
    await d.click(m.again);
    await sleep(60);
    const fresh = s.battles[s.battles.length - 1];
    assert.notEqual(fresh.id, first.id);
    assert.equal(fresh.applied, false);
    assert.equal(m.apply.disabled, false, 'yeni rapor uygulanmamis: dugme acik');
    assert.equal(m.watch.disabled, false);
    assert.equal(m.again.disabled, false);
  } finally {
    await closeAll(); // Y-2: dusen test acik pencere birakmasin (RA-6 zincirleme dusmesin)
  }
});

test('RA-1 (resim2.py): animasyon kaydi olmayan eski raporda dogrudan uygulama; "Uygulandi" ve dugme kapali', async () => {
  const { d, s, sync, open, closeAll, first, log } = await reportScene();
  try {
    s.battles = s.battles.map(({ replay, moves, ...x }) => x); // sunucuda da kayit yok
    sync();
    const old = d.store.raw.battles.find((x) => x.id === first.id);
    const m = await open(old);
    assert.equal(m.watch.disabled, true, 'kayit yok: izle kapali');
    assert.equal(m.apply.disabled, false);
    await d.click(m.apply);
    await sleep(60);
    assert.ok(log.includes('battle:apply'));
    assert.equal(m.apply.disabled, true, 'uygulandi: ikinci tik yok');
  } finally {
    await closeAll(); // Y-2: dusen test acik pencere birakmasin (RA-6 zincirleme dusmesin)
  }
});

test('RA-1 (resim3.py): eski raporda yeniden simulasyon; yeni raporun kaydi var, "Haritada izle" ve "Uygula" acik', async () => {
  const { d, open, closeAll, first } = await reportScene();
  try {
    const old = { ...d.store.raw.battles.find((x) => x.id === first.id) };
    delete old.replay; delete old.moves;
    const m = await open(old);
    assert.deepEqual([m.watch.disabled, m.apply.disabled], [true, false]);
    m.apply.disabled = true; // resim3.py: once [izle True, uygula True] (inceleyicinin eski raporu uygulanmis gorunuyordu)
    await d.click(m.again);
    await sleep(60);
    assert.deepEqual([m.watch.disabled, m.apply.disabled], [false, false], 'yeni rapor: izlenir ve uygulanir');
  } finally {
    await closeAll(); // Y-2: dusen test acik pencere birakmasin (RA-6 zincirleme dusmesin)
  }
});

test('RA-2 (a2.py): animasyon sirasinda acik menu varken Esc animasyonu atlamaz (menu kendi Esc ile kapanir)', async () => {
  const { FakeEl, body, fx } = await clientDom();
  const esc = { key: 'Escape', defaultPrevented: false, target: null };
  const base = { local: true, skippable: true, modalOpen: false, presenting: false, tool: 'select' };
  assert.equal(fx.fxEscapeSkips(esc, base), true, 'menu yok: atlar');
  for (const cls of ['menu-pop', 'zm-cmenu']) {
    const menu = new FakeEl('div');
    menu.className = cls;
    body.append(menu);
    const st = fx.fxKeyState();
    assert.equal(st.menuOpen, true, cls);
    assert.equal(fx.fxEscapeSkips(esc, { ...base, menuOpen: st.menuOpen }), false, `${cls} acik: atlamaz`);
    menu.remove();
    assert.equal(fx.fxKeyState().menuOpen, false);
  }
  // dinleyici durumu fxKeyState'ten alir
  const src2 = src('public/js/battlefx.js');
  assert.match(src2, /fxEscapeSkips\(e, fxKeyState\(\)\)/);
});

test('RA-3 (yonga.py): disk hatasinda bilgi kutusu "kaydedildi" demez; hata, ipucu ve indirme dugmesi; dar ekranda ayri simge', async () => {
  const main = src('public/js/main-topbar.js');
  const info = main.slice(main.indexOf('function openSaveInfo('), main.indexOf('// ---------------------------------------------------------------- davet et'));
  assert.match(info, /const diskErr = store\.connected \? currentSaveError\(\) : null;/);
  // Y-2: kutunun hata kipine gecmesi bu hesaba bagli (geri alininca kutu yeniden 'kaydedildi' der)
  assert.match(info, /const lockOut = store\.connected && !!\(lockLost && store\.isAdmin\(\)\);\n\s*const notSaved = !!\(diskErr \|\| lockOut\);/);
  assert.match(info, /notSaved \? \(lockOut \? lockLostTip\(\) : diskErrorTip\(\)\)/);
  assert.match(info, /notSaved\s*\? \(lockOut \? t\('Diske yazılmıyor', 'Not saved to disk'\) : diskErrorText\(diskErr\)\)/);
  assert.match(info, /notSaved \? el\('button\.btn\.sm\.primary'[\s\S]*?exportProject\(\);[\s\S]*?t\('Proje dosyasını indir', 'Download project file'\)/);
  // disk hatasi ve kilit kaybi ucgen simge, baglanti yok bulut
  const render = main.slice(main.indexOf('function renderSaveStatus('), main.indexOf('function openSaveInfo('));
  assert.match(render, /state === 'diskError'\) \{\n\s*kind = 'offline';\n\s*text = diskErrorText\(saveError\);\n\s*btn\.append\(diskIcon\(\)\);/);
  assert.match(render, /text = t\('Diske yazılmıyor', 'Not saved to disk'\);\n\s*btn\.append\(diskIcon\(\)\);/);
  assert.match(render, /t\('Bağlantı yok', 'Offline'\);\n\s*btn\.append\(svgIcon\('cloudOff'\)\);/);
  assert.match(src('public/css/base.css'), /\.save-status \.save-disk-ico, \.save-info\.disk-error \.save-disk-ico \{ color: inherit; \}/);
});

test('RA-4 (duyuru.py): yonga dugme rolunu korur; durum yalniz turu degisince ayri canli bolgede duyurulur', async () => {
  const { shell } = await clientDom();
  assert.equal(shell.saveAnnounceKind('saving'), null, 'Kaydediliyor duyurulmaz');
  for (const k of ['saved', 'diskError', 'offline', 'lock']) assert.equal(shell.saveAnnounceKind(k), k);
  // ikinci sekmenin 3 duzenlemesi: saved -> saving -> saved x3; hata surerken ayni metin x4
  const sim = (states) => {
    let prev = null;
    let said = 0;
    for (const st of states) { const k = shell.saveAnnounceKind(st); if (k) { if (prev !== null && k !== prev) said++; prev = k; } }
    return said;
  };
  assert.equal(sim(['saved', 'saving', 'saved', 'saving', 'saved', 'saving', 'saved']), 0, 'duzenlemeler sessiz');
  assert.equal(sim(['saved', 'diskError', 'diskError', 'diskError', 'diskError']), 1, 'hata bir kez');
  assert.equal(sim(['saved', 'diskError', 'saved']), 2, 'hata ve duzelme');
  const main = src('public/js/main-topbar.js'); // v19: kayit yongasi main-topbar.js; "rol yok" butun bolme dosyalarinda
  assert.equal(mainAll(src).includes("btn.setAttribute('role', 'status')"), false, 'dugmeye rol verilmez');
  assert.match(main, /el\('button#save-status\.save-status', \{ type: 'button', onclick/);
  assert.match(main, /if \(live && saveAnnounced !== null && announce !== saveAnnounced\) live\.textContent = text;/);
});

test('RA-5 (tavan.py): soket tavaninda bekleyen sekme "sunucuya ulasilamiyor" demez, giris ekranina don dugmesi cikmaz', async () => {
  const { api, store } = await clientDom();
  let sock = null;
  globalThis.io = () => { sock = fakeSocketTo(() => ({ ok: true, data: {} })); sock.connected = false; return sock; };
  const seen = [];
  const off = store.on('socketLimit', (x) => seen.push(x));
  api.connectSocket('jeton-tavan');
  sock.fire('connect_error', Object.assign(new Error('Too many'), { data: { code: 'socketLimit', error: 'Bu girişle çok fazla pencere açık', errorEn: 'Too many windows', retryMs: 15000 } }));
  assert.equal(store.socketLimited, true);
  assert.equal(seen.length, 1);
  sock.fire('connect');
  assert.equal(store.socketLimited, false, 'baglaninca bayrak iner');
  off();
  api.disconnectSocket();
  const main = src('public/js/main-app.js');
  const start = main.slice(main.indexOf('function startConnection('), main.indexOf("bootUnsubs.push(store.on('change'"));
  assert.match(start, /if \(store\.socketLimited\) showBoot\(limitedText\(\)\);\n\s*else showBoot\(t\('Sunucuya ulaşılamıyor, yeniden deneniyor…', 'The server cannot be reached, retrying…'\), \{ withCancel: true \}\);/);
  assert.match(start, /bootUnsubs\.push\(store\.on\('socketLimit', \(\) => \{ if \(!appStarted\) showBoot\(limitedText\(\)\); \}\)\);/);
  // Duzeltme 1. gecis (kod-soket S-4 / R-5): metin kapsama gore api.js socketLimitBootText'te; jeton metni aynen kaldi
  assert.match(start, /const limitedText = \(\) => socketLimitBootText\(store\.socketLimitScope\);/);
  const apiSrc = src('public/js/api.js');
  assert.match(apiSrc.slice(apiSrc.indexOf('export function socketLimitBootText(')), /t\('Bu girişle çok fazla pencere açık\. Fazla sekmeleri kapatın; bu sekme kendiliğinden yeniden bağlanacak\.',\n\s*'Too many windows are open with this sign-in\. Close the extra tabs; this tab will reconnect by itself\.'\)/);
});

test('RA-6 (a3.py): taraf eklenince panel yeniden cizilir; giris karti kapaninca odak yeni "Taraf ekle" dugmesine', async () => {
  const { FakeEl, body, modalRoot, ui, press } = await clientDom();
  const panel = new FakeEl('div');
  body.append(panel);
  const addBtn = () => { const b = new FakeEl('button'); b.dataset.field = 'act.addProfile'; b.textContent = 'Taraf ekle'; panel.append(b); return b; };
  const old = addBtn();
  old.focus();
  const p = ui.modal({ title: 'Giriş kartı', body: new FakeEl('div') });
  await sleep(40);
  // yama: liste yeniden cizilir, acan dugme sayfadan kalkar
  panel.textContent = '';
  const fresh = addBtn();
  assert.equal(old.isConnected, false);
  press('Escape');
  assert.equal(await p, null);
  assert.equal(document.activeElement, fresh, 'odak yeni Taraf ekle dugmesinde (BODY degil)');
  // alttaki pencere varken o pencereye doner (eski davranis)
  fresh.focus();
  const under = ui.modal({ title: 'Alt', body: new FakeEl('div') });
  await sleep(40);
  const over = ui.modal({ title: 'Üst', body: new FakeEl('div') });
  await sleep(40);
  panel.textContent = '';
  addBtn();
  press('Escape');
  await over;
  assert.ok(modalRoot.lastElementChild.contains(document.activeElement), 'alttaki pencereye');
  press('Escape');
  await under;
  panel.remove();
});

// SPEC-v14 kapanis Y-2: acan oge gecici bir kutunun icindeyse ve kutu pencere acilirken kapandiysa odak govdeye dusmez
test('v14 kapanis Y-2: data-focus-return tasiyan kutudan acilan pencere kapaninca odak gosterilen kabin dugmesine doner', async () => {
  const { FakeEl, body, ui, press } = await clientDom();
  const host = new FakeEl('div'); host.id = 'tb-clock';
  const chipBtn = new FakeEl('button');
  host.append(chipBtn);
  const box = new FakeEl('div'); box.dataset.focusReturn = 'tb-clock';
  const inner = new FakeEl('button');
  box.append(inner);
  body.append(host, box);
  inner.focus();
  const p = ui.modal({ title: 'Haritayı yazdır', body: new FakeEl('div') });
  await sleep(40);
  box.remove(); // kutu odak pencereye gecince kapanir
  press('Escape');
  assert.equal(await p, null);
  assert.equal(document.activeElement, chipBtn, 'odak yongada (BODY degil)');
  // acan oge sayfadaysa eskisi gibi ona doner
  body.append(box);
  inner.focus();
  const q = ui.modal({ title: 'Kısayollar', body: new FakeEl('div') });
  await sleep(40);
  press('Escape');
  await q;
  assert.equal(document.activeElement, inner);
  host.remove(); box.remove();
});

// ================================================================ kapanis (son dogrulamanin Y-1, Y-2, Y-3 bulgulari)
// docs/denetim/analiz-2026-11-15b/v13-son-dogrulama.md. Her test dogrulayicinin ozgun senaryosunu kurar.

// y1_m4.mjs: 44 uygulanmis rapor, ardindan X ve bes rapor daha (50 rapor, 6 bekleyen, X en eskisi)
function y1Scene() {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz', role: 'admin', passHash: FAKE });
  const s = newSessionData({ name: 'Y1', admin });
  const act = (kind, payload = {}, ctx = {}) => applyOp(s, admin, { kind, ...payload }, ctx);
  const layer = act('layer:create', { layer: { name: 'L', visibility: PUBLIC_VIS } }).data.layer;
  const fa = act('faction:create', { faction: { name: 'Mavi' } }).data.faction;
  const fb = act('faction:create', { faction: { name: 'Sari' } }).data.faction;
  act('faction:relation', { a: fa.id, b: fb.id, relation: 'hostile' });
  const inf = act('unitType:create', { unitType: { name: 'P', category: 'infantry' } }).data.unitType;
  const mk = (f, lng) => act('item:create', { item: { type: 'marker', layerId: layer.id, title: `I${lng}`, factionId: f.id,
    geometry: { type: 'Point', coordinates: [lng, 33.06] }, forces: [{ typeId: inf.id, count: 5000 }] } }).data.item;
  const a = mk(fa, 35.55); const b = mk(fb, 35.554);
  const sim = (seed, extra = {}) => act('battle:simulate', { sideA: [a.id], sideB: [b.id], seed }, { simulate: simulateBattle, terrain: {}, ...extra }).data.battle;
  for (let k = 0; k < 44; k++) sim(k);
  s.battles = s.battles.map((x) => ({ ...x, applied: true }));
  const X = sim(500);
  for (let k = 0; k < 5; k++) sim(600 + k);
  assert.equal(s.battles.length, 50);
  assert.equal(s.battles.filter((x) => x.applied).length, 44);
  return { s, sim, X };
}

test('Y-1: sinirda alti bekleyen rapor varken once en eski bekleyen atilir (M-4)', () => {
  const { s, sim, X } = y1Scene();
  sim(700);
  assert.equal(s.battles.some((x) => x.id === X.id), false, 'en eski bekleyen atilir');
  assert.equal(s.battles.filter((x) => x.applied).length, 44);
});

test('Y-3: soket tavani bayragi yeni baglanti acilirken ve baglanti kapatilirken iner', async () => {
  const { api, store } = await clientDom();
  let sock = null;
  globalThis.io = () => { sock = fakeSocketTo(() => ({ ok: true, data: {} })); sock.connected = false; return sock; };
  const limit = () => sock.fire('connect_error', Object.assign(new Error('Too many'), { data: { code: 'socketLimit', error: 'x', errorEn: 'x', retryMs: 15000 } }));
  api.connectSocket('jeton-1');
  limit();
  assert.equal(store.socketLimited, true);
  // oturumu kapatip baska komiteye giris: disconnectSocket, sonra yeni connectSocket
  api.disconnectSocket();
  assert.equal(store.socketLimited, false, 'baglanti kapatilinca bayrak iner');
  api.connectSocket('jeton-2');
  limit();
  assert.equal(store.socketLimited, true);
  api.connectSocket('jeton-3');
  assert.equal(store.socketLimited, false, 'yeni baglanti temiz baslar (henuz connect gelmedi)');
  api.disconnectSocket();
});

// Kalan risk karari: saglik ucu tek bir dusen yazimda degil, komitenin art arda HEALTH_WRITE_FAILURES denemesi
// dustugunde 503 der (gecici bir dosya kilidi tuneli ya da makine saglik denetimini dusurmesin)
test('saglik ucu: bir komitenin tek dusen yazimi 503 yapmaz; art arda uc deneme dusunce 503', async () => {
  await quietErrors(async () => {
    let bad = false;
    await withServer({ idleSweepMs: 0, dbOptions: { saveDelayMs: 10, retryDelaysMs: [400], faults: { sessionWrite: () => { if (bad) throw eperm(); } } } }, async (api) => {
      const A = await api.committee('A');
      await sleep(100);
      bad = true;
      const a = api.srv.db.get(A.sessionId); a.name = 'A2'; api.srv.db.save(A.sessionId);
      assert.ok(await until(() => !!api.srv.db.saveError(A.sessionId), 2000), 'ilk yazim dustu');
      assert.equal(api.srv.db.failingCount(), 1, 'yonga icin sayilir');
      assert.equal((await api.http('GET', '/api/health')).status, 200, 'tek dusus: saglik ucu hala 200');
      assert.ok(await until(() => api.srv.db.failingCount(3) === 1, 4000), 'uc deneme dustu');
      assert.equal((await api.http('GET', '/api/health')).status, 503);
      bad = false;
      assert.ok(await until(() => api.srv.db.failingCount() === 0, 3000));
      assert.equal((await api.http('GET', '/api/health')).status, 200);
    });
  });
});

test('baslatici: tunel denetimi 503 donen Nomos sunucusunu ulasilir sayar, baska bir programi saymaz', async () => {
  const { waitHealthy } = await import('../../tools/baslat/baslat.mjs');
  const http = await import('node:http');
  const serve = (status, body) => new Promise((resolve) => {
    const srv = http.createServer((req, res) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); });
    srv.listen(0, '127.0.0.1', () => resolve(srv));
  });
  const nomos = await serve(503, { ok: false, name: 'Nomos', error: 'x', errorEn: 'x' });
  const other = await serve(503, { ok: false, name: 'Baska' });
  try {
    assert.equal(await waitHealthy(`http://127.0.0.1:${nomos.address().port}`, 2000, 50), true, 'kendi sunucumuz yanit veriyor: tunel calisiyor');
    assert.equal(await waitHealthy(`http://127.0.0.1:${other.address().port}`, 300, 50), false);
  } finally {
    nomos.close(); other.close();
  }
});
