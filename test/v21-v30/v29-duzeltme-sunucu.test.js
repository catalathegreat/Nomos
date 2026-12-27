// Nomos: kurgusal Model BM kriz haritasi; zararsiz egitim yazilimi. v29 duzeltme 2, sunucu (docs/SPEC-v29.md 3, ilke "delegeye
// gizli alan gitmez"; dogrulama dogrula-kod-1 K-3): ilin sahibi delegenin goremedigi bir devlet ogesiyse delegeye ogenin kimligi
// gitmez, yerine hicbir ogeye ait olmayan sabit deger (HIDDEN_OWNER) gider. Ilk durum ve canli yama ayni kurali uygular: oge
// gorunur olunca il kaydi gercek sahibiyle, yeniden gizlenince sabitle yeniden gider.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { io as ioc } from 'socket.io-client';
import { startServer } from '../../server/index.js';
import { applyOp, newSessionData, makeProfile } from '../../server/ops.js';
import { buildFullState } from '../../server/realtime.js';
import { filterStateFor, HIDDEN_OWNER } from '../../shared/visibility.js';
import { isOwnerValue, isItemOwner, ownerOf } from '../../shared/admin1.js';
import { bariyer } from '../yardimcilar/bekle.js';

const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const HATAY = 'TUR-2289';
const PUB = { mode: 'public' };
const square = (x = 36, y = 36, w = 1) => ({ type: 'Polygon', coordinates: [[[x, y], [x + w, y], [x + w, y + w], [x, y + w], [x, y]]] });

function setup() {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Gizli sahip', admin });
  s.settings = { ...s.settings, borderBase: 'il' };
  const d = makeProfile({ username: 'd1', displayName: 'Delege', role: 'delegate', passHash: FAKE_HASH });
  s.profiles.push(d);
  s.layers = [{ id: 'l_acik00001', name: 'Açık', nameEn: 'Open', order: 0, visibility: { mode: 'public', isPublic: true, allowedProfiles: [], allowedGroups: [] }, locked: false }];
  return { s, admin, d };
}
const view = (s, p) => filterStateFor(buildFullState(s), p);

test('HIDDEN_OWNER gecerli bir sahip degeri (oge bicimi), hicbir gercek oge kimligiyle cakismaz; ownerOf onu tasir', () => {
  assert.equal(isOwnerValue(HIDDEN_OWNER), true);
  assert.equal(isItemOwner(HIDDEN_OWNER), true);
  assert.equal(ownerOf(HATAY, { owner: HIDDEN_OWNER }, { borderBase: 'il' }), HIDDEN_OWNER, 'delege ili taban sahibine (Turkiye) yazmaz');
});

test('ilk durum: gizli devlete verilmis herkese acik ilin sahibi delegeye sabitle gider; gorunen devlette gercek kimlik; masa hep gercek', () => {
  const { s, admin, d } = setup();
  const st = applyOp(s, admin, { kind: 'item:create', item: { type: 'polygon', kind: 'state', title: 'Gizli Devlet', geometry: square(), layerId: 'l_acik00001', visibility: { mode: 'admin' } } }).data.item;
  applyOp(s, admin, { kind: 'country:update', code: HATAY, patch: { owner: st.id, visibility: PUB } });
  const v = view(s, d);
  assert.equal(v.items.some((i) => i.id === st.id), false, 'delege ogeyi gormez');
  assert.equal(v.countries[HATAY].owner, HIDDEN_OWNER);
  assert.equal(JSON.stringify(v).includes(st.id), false, 'ogenin kimligi delege durumunun hicbir yerinde yok');
  assert.equal(view(s, admin).countries[HATAY].owner, st.id, 'masa gercek sahibi gorur');
  // ulke kodlu sahip ve gorunen devlet olduklari gibi gider
  applyOp(s, admin, { kind: 'item:update', id: st.id, patch: { visibility: PUB } });
  assert.equal(view(s, d).countries[HATAY].owner, st.id);
  applyOp(s, admin, { kind: 'country:update', code: HATAY, patch: { owner: 'SYR' } });
  assert.equal(view(s, d).countries[HATAY].owner, 'SYR');
  // kaynak kayit degismez (suzgec kopyada calisir)
  assert.equal(s.countries[HATAY].owner, 'SYR');
});

async function withServer(fn) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-v29d2-'));
  const srv = await startServer({ port: 0, host: '127.0.0.1', dataDir, quiet: true, backupIntervalMs: 0 });
  const base = `http://127.0.0.1:${srv.port}`;
  const socks = [];
  const post = async (url, body) => (await fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
  const connect = (token) => new Promise((resolve, reject) => {
    const sock = ioc(base, { auth: { token, tab: 'sekme-anahtari-1234' }, query: { zt: token }, transports: ['websocket'], reconnection: false, forceNew: true });
    socks.push(sock);
    const c = { sock, msgs: [], st: null };
    sock.onAny((event, data) => c.msgs.push({ event, data }));
    sock.on('state', (st) => { c.st = structuredClone(st); });
    sock.on('patch', (p) => {
      for (const k of ['items']) {
        if (!p[k]) continue;
        const list = (c.st[k] || []).filter((x) => !(p[k].remove || []).includes(x.id));
        for (const x of p[k].upsert || []) { const i = list.findIndex((y) => y.id === x.id); if (i >= 0) list[i] = x; else list.push(x); }
        c.st[k] = list;
      }
      if (p.countries) {
        for (const code of p.countries.remove || []) delete c.st.countries[code];
        for (const x of p.countries.upsert || []) c.st.countries[x.code] = x;
      }
    });
    c.ok = async (kind, payload = {}) => {
      const r = await new Promise((res) => { sock.emit('op', { kind, ...payload }, res); });
      assert.equal(r.ok, true, `${kind}: ${r.error}`);
      return r.data;
    };
    c.fresh = async () => { await bariyer(c); const out = c.msgs.slice(c.mark || 0); c.mark = c.msgs.length; return out; };
    sock.once('state', () => resolve(c));
    sock.once('connect_error', reject);
  });
  try {
    const made = await post('/api/sessions', { name: 'Gizli sahip', adminUsername: 'masa', adminPassword: 'gizli123' });
    const A = await connect(made.token);
    await A.ok('profile:create', { username: 'kuzey', password: 'abcd-1234' });
    const login = await post('/api/login', { code: made.code, username: 'kuzey', password: 'abcd-1234' });
    const D = await connect(login.token);
    const s = () => srv.db.get(made.sessionId);
    await fn({ A, D, s });
  } finally {
    for (const x of socks) x.disconnect();
    await srv.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

test('canli yama: devlet gorunur olunca il kaydi gercek sahibiyle, gizlenince sabitle yeniden gider; kimlik hicbir iletide gizliyken yok', () => withServer(async ({ A, D, s }) => {
  assert.equal(s().settings.borderBase, 'il', 'yeni komite il tabaninda');
  const layer = (await A.ok('layer:create', { layer: { name: 'Açık', visibility: PUB } })).layer.id;
  const st = (await A.ok('item:create', { item: { type: 'polygon', kind: 'state', title: 'Gizli Devlet', geometry: square(), layerId: layer, visibility: { mode: 'admin' } } })).item.id;
  await A.ok('country:update', { code: HATAY, patch: { owner: st, visibility: PUB } });
  let got = await D.fresh();
  assert.equal(D.st.countries[HATAY].owner, HIDDEN_OWNER);
  assert.equal(JSON.stringify(got).includes(st), false, 'gizliyken kimlik iletilerde yok');
  // devlet herkese acilir: oge ve il kaydi (gercek sahip) gelir
  await A.ok('item:update', { id: st, patch: { visibility: PUB } });
  got = await D.fresh();
  assert.ok(D.st.items.some((i) => i.id === st), 'oge geldi');
  assert.equal(D.st.countries[HATAY].owner, st, 'il kaydi gercek sahiple yenilendi');
  // yeniden gizlenir: oge gider, il kaydi sabite doner
  await A.ok('item:update', { id: st, patch: { visibility: { mode: 'admin' } } });
  got = await D.fresh();
  assert.equal(D.st.items.some((i) => i.id === st), false);
  assert.equal(D.st.countries[HATAY].owner, HIDDEN_OWNER);
  const leak = got.filter((m) => m.event === 'patch' && JSON.stringify(m.data.countries || {}).includes(st));
  assert.deepEqual(leak, [], 'gizlenen ogenin kimligi il yamasinda gitmez');
  // ilgisiz oge degisikligi il kaydini yeniden gondermez
  const mk = (await A.ok('item:create', { item: { type: 'marker', title: 'İşaret', geometry: { type: 'Point', coordinates: [36, 36] }, layerId: layer, visibility: PUB } })).item.id;
  await D.fresh();
  await A.ok('item:update', { id: mk, patch: { title: 'İşaret 2' } });
  got = await D.fresh();
  assert.equal(got.some((m) => m.event === 'patch' && m.data.countries), false);
}));
