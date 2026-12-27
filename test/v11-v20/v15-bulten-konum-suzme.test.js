// SPEC-v15 bolum 6 (kol D): bulten konumu sizinti testleri, gercek soketle. Kurgusal Model BM kriz haritasi ve masa
// oyunu; zararsiz egitim ve oyun yazilimi. Delegenin ve gozlemcinin aldigi HAM iletiler (tam durum ve yamalar)
// JSON metni olarak taranir: gizli ogeye bagli bultende ne `itemId` anahtari ne de ogenin kimligi gecer. Oge sonradan
// gorunur ya da gizli olunca bulten ayni yamada yeniden hesaplanir. Sunucu os.tmpdir() altinda gecici veri klasoruyle
// 127.0.0.1 port 0'da acilir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { io as ioc } from 'socket.io-client';
import { startServer } from '../../server/index.js';
import { SOCKET_TOKEN_PARAM, buildFullState } from '../../server/realtime.js';
import { applyOp, newSessionData, makeProfile } from '../../server/ops.js';
import { filterStateFor, viewOfBulletin } from '../../shared/visibility.js';
import { bariyerler } from '../yardimcilar/bekle.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-v15-konum-'));
const ADMIN_PW = 'gizli-sifre-15d';
const TAB = 'sekmeAnahtari_0000015';
const VIEW_KEYS = ['createdAt', 'id', 'text', 'updatedAt']; // test/aksam-delege.test.js D-7
const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const pt = (lng, lat) => ({ type: 'Point', coordinates: [lng, lat] });

async function withServer(fn) {
  const dataDir = tmp();
  const srv = await startServer({ port: 0, host: '127.0.0.1', quiet: true, backupIntervalMs: 0, mediaSweepMs: 0, dataDir });
  const base = `http://127.0.0.1:${srv.port}`;
  const socks = [];
  const post = async (url, body) => {
    const res = await fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) });
    return res.json();
  };
  const connect = (token, tab) => new Promise((resolve, reject) => {
    const auth = tab ? { token, tab } : { token };
    const sock = ioc(base, { auth, query: { [SOCKET_TOKEN_PARAM]: token }, transports: ['websocket'], reconnection: false, forceNew: true });
    socks.push(sock);
    const c = { sock, msgs: [] };
    sock.onAny((event, data) => c.msgs.push({ event, data }));
    c.op = (kind, payload = {}) => new Promise((r) => sock.emit('op', { kind, ...payload }, r));
    c.opOk = async (kind, payload) => {
      const r = await c.op(kind, payload);
      assert.equal(r.ok, true, `${kind}: ${r.error} / ${r.errorEn}`);
      return r.data;
    };
    c.state = () => [...c.msgs].reverse().find((m) => m.event === 'state')?.data;
    c.mark = () => c.msgs.length;
    c.since = (from) => c.msgs.slice(from).filter((m) => m.event !== 'error');
    c.patches = (from) => c.since(from).filter((m) => m.event === 'patch').map((m) => m.data);
    c.raw = (from = 0) => JSON.stringify(c.msgs.slice(from));
    sock.once('state', () => resolve(c));
    sock.once('connect_error', reject);
  });
  try {
    await fn({ post, connect });
  } finally {
    for (const s of socks) { s.removeAllListeners(); s.disconnect(); }
    await srv.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

async function setup(api) {
  const created = await api.post('/api/sessions', { name: 'Konum', adminUsername: 'masa', adminPassword: ADMIN_PW });
  const A = await api.connect(created.token, TAB);
  const D1 = (await A.opOk('profile:create', { username: 'dela', password: 'pw-dela', role: 'delegate' })).profile;
  await A.opOk('profile:create', { username: 'delb', password: 'pw-delb', role: 'delegate' });
  await A.opOk('profile:create', { username: 'izle', password: 'pw-izle', role: 'observer' });
  const login = async (u) => (await api.post('/api/login', { code: created.code, username: u, password: `pw-${u}` })).token;
  const open = (await A.opOk('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } })).layer;
  const mk = async (title, visibility) => (await A.opOk('item:create', {
    item: { type: 'marker', layerId: open.id, title, geometry: pt(36.3, 33.5), ...(visibility ? { visibility } : {}) },
  })).item;
  const D = await api.connect(await login('dela'));
  const D2 = await api.connect(await login('delb'));
  const O = await api.connect(await login('izle'));
  return { A, D, D2, O, D1, mk, login, api };
}
const bulletinUps = (patches) => patches.flatMap((p) => (p.bulletins && p.bulletins.upsert) || []);

test('(1)(8) herkese acik bulten gizli ogeye bagli: delege ve gozlemcinin yamasinda ve tam durumunda itemId ve oge kimligi hic gecmez', async () => {
  await withServer(async (api) => {
    const { A, D, O, mk, login } = await setup(api);
    const secret = await mk('GIZLI_OGE', { mode: 'admin' });
    await bariyerler(D, O);
    const fD = D.mark(); const fO = O.mark();
    const b = (await A.opOk('bulletin:add', { text: 'Limanda patlama', visibility: { mode: 'public' }, itemId: secret.id })).bulletin;
    assert.equal(b.itemId, secret.id, 'Kriz Masasina ham kayit');
    await bariyerler(D, O);
    for (const c of [D, O]) {
      const from = c === D ? fD : fO;
      const ups = bulletinUps(c.patches(from));
      assert.equal(ups.length, 1);
      assert.deepEqual(Object.keys(ups[0]).sort(), VIEW_KEYS);
      assert.equal(c.raw(from).includes('itemId'), false);
      assert.equal(c.raw(from).includes(secret.id), false);
    }
    // yeni baglanan delege ve gozlemci tam durumda da almaz
    for (const u of ['dela', 'izle']) {
      const C = await api.connect(await login(u));
      const st = C.state();
      assert.deepEqual(Object.keys(st.bulletins.find((x) => x.id === b.id)).sort(), VIEW_KEYS);
      assert.equal(C.raw().includes(secret.id), false, `${u}: tam durumda oge kimligi yok`);
      assert.equal(C.raw().includes('itemId'), false);
    }
    // Kriz Masasi gizli ogeyi tasir: delegeye ileti gitmez (bulten kopyasi ayni)
    const f = D.mark();
    await A.opOk('item:update', { id: secret.id, patch: { geometry: pt(37, 34) } });
    await bariyerler(D);
    assert.deepEqual(D.since(f), [], 'gizli oge tasininca delegeye ileti yok');
  });
});

test('(2) Kriz Masasi ogeyi o tarafa gorunur yapinca ayni yamada bulten itemId ile gelir; yeniden gizleyince itemId siz gelir', async () => {
  await withServer(async (api) => {
    const { A, D, O, D1, mk } = await setup(api);
    const secret = await mk('GIZLI_OGE', { mode: 'admin' });
    const b = (await A.opOk('bulletin:add', { text: 'Konvoy', visibility: { mode: 'public' }, itemId: secret.id })).bulletin;
    await bariyerler(D, O);
    let f = D.mark(); const fO = O.mark();
    await A.opOk('item:update', { id: secret.id, patch: { visibility: { mode: 'custom', allowedProfiles: [D1.id] } } });
    await bariyerler(D, O);
    let ps = D.patches(f);
    assert.equal(ps.length, 1, 'tek yama');
    assert.equal(ps[0].items.upsert[0].id, secret.id);
    assert.deepEqual(ps[0].bulletins.upsert, [{ id: b.id, text: 'Konvoy', createdAt: b.createdAt, updatedAt: b.updatedAt, itemId: secret.id }]);
    assert.equal(O.raw(fO).includes(secret.id), false, 'gozlemciye acilmadi');
    assert.deepEqual(O.since(fO), [], 'gozlemciye hicbir ileti yok');
    f = D.mark();
    await A.opOk('item:update', { id: secret.id, patch: { visibility: { mode: 'admin' } } });
    await bariyerler(D);
    ps = D.patches(f);
    assert.equal(ps.length, 1);
    assert.deepEqual(ps[0].items.remove, [secret.id]);
    assert.deepEqual(ps[0].bulletins.upsert, [{ id: b.id, text: 'Konvoy', createdAt: b.createdAt, updatedAt: b.updatedAt }]);
  });
});

test('(3) bag gorunur ogeden gizli ogeye cevrilince yamada itemId yok ve yeni kimlik yok; gizliden gizliye ileti yok', async () => {
  await withServer(async (api) => {
    const { A, D, mk } = await setup(api);
    const shown = await mk('GORUNEN');
    const secret = await mk('GIZLI_1', { mode: 'admin' });
    const secret2 = await mk('GIZLI_2', { mode: 'admin' });
    const b = (await A.opOk('bulletin:add', { text: 'Bağlı', visibility: { mode: 'public' }, itemId: shown.id })).bulletin;
    await bariyerler(D);
    let f = D.mark();
    await A.opOk('bulletin:update', { id: b.id, itemId: secret.id });
    await bariyerler(D);
    const ups = bulletinUps(D.patches(f));
    assert.equal(ups.length, 1);
    assert.equal('itemId' in ups[0], false);
    assert.equal(D.raw(f).includes(secret.id), false);
    f = D.mark();
    await A.opOk('bulletin:update', { id: b.id, itemId: secret2.id });
    await bariyerler(D);
    assert.deepEqual(D.since(f), [], 'gizliden gizliye: ileti ve rev artisi yok');
    // gizli ogeden koordinata: bag kalkar, koordinat gelir
    f = D.mark();
    await A.opOk('bulletin:update', { id: b.id, place: { lat: 33.5, lng: 36.3, zoom: 7.5 } });
    await bariyerler(D);
    assert.deepEqual(bulletinUps(D.patches(f))[0].place, { lat: 33.5, lng: 36.3, zoom: 7.5 });
  });
});

test('(4) oge silinince delegede bag yok, Kriz Masasinda sarkan bag; geri al ogeyi getirince bag doner', async () => {
  await withServer(async (api) => {
    const { A, D, mk } = await setup(api);
    const shown = await mk('GORUNEN');
    const b = (await A.opOk('bulletin:add', { text: 'Bağlı', visibility: { mode: 'public' }, itemId: shown.id })).bulletin;
    await bariyerler(D, A);
    assert.equal(bulletinUps(D.patches(0)).find((x) => x.id === b.id).itemId, shown.id);
    let f = D.mark();
    const fA = A.mark();
    await A.opOk('item:delete', { id: shown.id });
    await bariyerler(D, A);
    let ps = D.patches(f);
    assert.equal(ps.length, 1);
    assert.deepEqual(ps[0].items.remove, [shown.id]);
    assert.equal('itemId' in ps[0].bulletins.upsert[0], false);
    // Kriz Masasinin bulten kaydi degismedi: bulten yamasi yok (ham kayit itemId'yi tasimaya devam eder)
    assert.equal(A.patches(fA).some((p) => p.bulletins), false);
    f = D.mark();
    await A.opOk('history:undo');
    await bariyerler(D);
    ps = D.patches(f);
    assert.equal(ps.length, 1);
    assert.equal(ps[0].items.upsert[0].id, shown.id);
    assert.equal(ps[0].bulletins.upsert[0].itemId, shown.id);
  });
});

test('(5) koordinat bagi bulteni goren herkese gider; bulteni gormeyene hicbir sey gitmez', async () => {
  await withServer(async (api) => {
    const { A, D, D2, O, D1 } = await setup(api);
    await bariyerler(D, D2, O);
    const f = [D, D2, O].map((c) => c.mark());
    const b = (await A.opOk('bulletin:add', { text: 'Yalnız A', visibility: { mode: 'custom', allowedProfiles: [D1.id] }, place: { lat: 33.5, lng: 36.3 } })).bulletin;
    await bariyerler(D, D2, O);
    assert.deepEqual(bulletinUps(D.patches(f[0]))[0], { id: b.id, text: 'Yalnız A', createdAt: b.createdAt, updatedAt: b.updatedAt, place: { lat: 33.5, lng: 36.3 } });
    assert.deepEqual(D2.since(f[1]), [], 'bulteni gormeyen delegeye ileti yok');
    assert.deepEqual(O.since(f[2]), [], 'bulteni gormeyen gozlemciye ileti yok');
    // konum degisikligi bulteni gormeyene yine gitmez, gorene updatedAt degismeden gider
    const g = [D, D2].map((c) => c.mark());
    await A.opOk('bulletin:update', { id: b.id, place: { lat: 34, lng: 36 } });
    await bariyerler(D, D2);
    const up = bulletinUps(D.patches(g[0]))[0];
    assert.equal(up.updatedAt, b.updatedAt);
    assert.deepEqual(up.place, { lat: 34, lng: 36 });
    assert.deepEqual(D2.since(g[1]), []);
  });
});

test('(9) D-7 alan kumesi: delege bulten kopyasi VIEW_KEYS, VIEW_KEYS + place, VIEW_KEYS + itemId; me ve ust duzey anahtarlar degismez', () => {
  const admin = makeProfile({ username: 'masa', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Anahtar', admin });
  const d1 = makeProfile({ username: 'dela', role: 'delegate', passHash: FAKE_HASH });
  s.profiles.push(d1);
  const meKeys = Object.keys(filterStateFor(buildFullState(s), d1).me).sort();
  const open = applyOp(s, admin, { kind: 'layer:create', layer: { name: 'Açık', visibility: { mode: 'public' } } }).data.layer;
  const it = applyOp(s, admin, { kind: 'item:create', item: { type: 'marker', layerId: open.id, geometry: pt(1, 2) } }).data.item;
  const hid = applyOp(s, admin, { kind: 'item:create', item: { type: 'marker', layerId: open.id, geometry: pt(1, 2), visibility: { mode: 'admin' } } }).data.item;
  const add = (extra) => applyOp(s, admin, { kind: 'bulletin:add', text: 'x', visibility: { mode: 'public' }, ...extra }).data.bulletin.id;
  const ids = { plain: add({}), place: add({ place: { lat: 1, lng: 2 } }), item: add({ itemId: it.id }), hidden: add({ itemId: hid.id }) };
  const st = filterStateFor(buildFullState(s), d1);
  const keys = (id) => Object.keys(st.bulletins.find((b) => b.id === id)).sort();
  assert.deepEqual(keys(ids.plain), VIEW_KEYS);
  assert.deepEqual(keys(ids.place), [...VIEW_KEYS, 'place'].sort());
  assert.deepEqual(keys(ids.item), [...VIEW_KEYS, 'itemId'].sort());
  assert.deepEqual(keys(ids.hidden), VIEW_KEYS);
  assert.deepEqual(Object.keys(st.me).sort(), meKeys, 'me alan kumesi bulten konumundan etkilenmez');
  assert.deepEqual(Object.keys(st).sort(), ['bulletins', 'countries', 'groups', 'items', 'layers', 'log', 'me', 'online', 'palette', 'profiles', 'session']);
  // (6) ucuncu argumansiz cagri itemId'yi dusurur (present.js ve routes.js cagri yerleri)
  const raw = s.bulletins.find((b) => b.id === ids.item);
  assert.deepEqual(Object.keys(viewOfBulletin(d1, raw)).sort(), VIEW_KEYS);
});
