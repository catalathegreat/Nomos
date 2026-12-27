// SPEC-v14 bolum 4.1 (kol A): sabit bulten. Kurgusal Model BM kriz haritasi ve masa oyunu; zararsiz bir egitim ve oyun
// yazilimi. Kriz Masasi en cok uc bulteni listenin basina sabitler; sabitleme gorunurlugu degistirmez.
// Sunucu testleri os.tmpdir() altinda gecici veri klasoruyle 127.0.0.1 port 0'da acilir. Istemci (Gelismeler paneli)
// testleri dosyanin sonundadir: sahte DOM ve tarayici depolari ancak sunucu testleri bittikten sonra kurulur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registerHooks } from 'node:module';
import { io as ioc } from 'socket.io-client';
import { startServer } from '../../server/index.js';
import { applyOp, newSessionData, makeProfile, upgradeSession } from '../../server/ops.js';
import { SOCKET_TOKEN_PARAM, buildFullState } from '../../server/realtime.js';
import { HISTORY_KINDS, historyClass } from '../../server/undo.js';
import { sessionFromProject, PROJECT_FORMAT, PROJECT_VERSION } from '../../server/routes.js';
import { viewOfBulletin, filterStateFor } from '../../shared/visibility.js';
import {
  normalizeBulletin, normalizeBulletins, orderBulletins, isPinned, BULLETIN_PINNED_MAX, BULLETINS_MAX,
} from '../../shared/bulletins.js';
import { snapshotSeen, computeUpdates } from '../../public/js/updates.js';
import { bariyer } from '../yardimcilar/bekle.js';

const ROOT = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});
const read = (rel) => fs.readFileSync(new URL(rel, ROOT), 'utf8').replace(/\r\n/g, '\n');
const tmp = (p = 'nomos-v14-sabit-') => fs.mkdtempSync(path.join(os.tmpdir(), p));
const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const ADMIN_PW = 'gizli-sifre-14';
const ADMIN_ERR = 'Bu işlem yalnız Kriz Masası (admin) içindir';
const ADMIN_ERR_EN = 'This operation is for the Crisis Staff (admin) only';
const VIEW_KEYS = ['createdAt', 'id', 'text', 'updatedAt']; // test/aksam-delege.test.js D-7
const CAP_TR = 'En fazla 3 bülten sabitlenebilir; önce birinin sabitlemesini kaldırın';
const CAP_EN = 'At most 3 bulletins can be pinned; unpin one first';
const errorOf = (fn) => { try { fn(); } catch (e) { return e; } return null; };

function pureSession() {
  const admin = makeProfile({ username: 'masa', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Sabit', admin });
  const d1 = makeProfile({ username: 'dela', role: 'delegate', passHash: FAKE_HASH, canEdit: true });
  const obs = makeProfile({ username: 'izle', role: 'observer', passHash: FAKE_HASH });
  s.profiles.push(d1, obs);
  return { s, admin, d1, obs };
}
const add = (s, admin, text, mode = 'public') => applyOp(s, admin, { kind: 'bulletin:add', text, visibility: { mode } }).data.bulletin;
const byId = (s, id) => s.bulletins.find((b) => b.id === id);

// ================================================================ islemler

test('bulletin:pin / unpin: alan yazilir ve silinir, updatedAt ve createdAt degismez, gunluk yazilir, ikinci cagri readOnly', () => {
  const { s, admin } = pureSession();
  const b = add(s, admin, 'Oturum kuralları');
  const rev = s.rev;
  const r = applyOp(s, admin, { kind: 'bulletin:pin', id: b.id });
  const pinned = byId(s, b.id);
  assert.equal(pinned.pinned, true);
  assert.equal(pinned.updatedAt, b.updatedAt);
  assert.equal(pinned.createdAt, b.createdAt);
  assert.equal(pinned.text, b.text);
  assert.deepEqual(Object.keys(pinned), [...Object.keys(b), 'pinned'], 'anahtar en sonda');
  assert.deepEqual([...r.changed.bulletins], [b.id]);
  assert.deepEqual(r.data, { bulletin: pinned });
  assert.equal(s.rev, rev + 1);
  assert.equal(s.log.at(-1).action, 'bulletin:pin');
  assert.equal(s.log.at(-1).target, b.id);
  assert.equal(s.log.at(-1).title, 'Oturum kuralları');
  const again = applyOp(s, admin, { kind: 'bulletin:pin', id: b.id });
  assert.equal(again.readOnly, true);
  assert.equal(s.rev, rev + 1);
  const u = applyOp(s, admin, { kind: 'bulletin:unpin', id: b.id });
  assert.equal(Object.prototype.hasOwnProperty.call(byId(s, b.id), 'pinned'), false);
  assert.deepEqual(byId(s, b.id), b, 'sabitlemesi kaldirilan bulten ilk haliyle ayni');
  assert.equal(u.readOnly, false);
  assert.equal(s.log.at(-1).action, 'bulletin:unpin');
  assert.equal(applyOp(s, admin, { kind: 'bulletin:unpin', id: b.id }).readOnly, true);
  assert.equal(s.rev, rev + 2);
});

test('bulletin:pin tavani: uc sabitten sonra dorduncusu iki dilli hatayla reddedilir; biri kaldirilinca kabul edilir', () => {
  const { s, admin } = pureSession();
  const list = ['A', 'B', 'C', 'D'].map((x) => add(s, admin, x));
  for (const b of list.slice(0, 3)) applyOp(s, admin, { kind: 'bulletin:pin', id: b.id });
  assert.equal(BULLETIN_PINNED_MAX, 3);
  const before = JSON.stringify(s);
  const e = errorOf(() => applyOp(s, admin, { kind: 'bulletin:pin', id: list[3].id }));
  assert.equal(e && e.message, CAP_TR);
  assert.equal(e.messageEn, CAP_EN);
  assert.equal(JSON.stringify(s), before, 'reddedilen istek oturumu degistirmez');
  // zaten sabit olani yeniden sabitlemek tavana takilmaz (readOnly)
  assert.equal(applyOp(s, admin, { kind: 'bulletin:pin', id: list[0].id }).readOnly, true);
  applyOp(s, admin, { kind: 'bulletin:unpin', id: list[1].id });
  applyOp(s, admin, { kind: 'bulletin:pin', id: list[3].id });
  assert.deepEqual(s.bulletins.filter(isPinned).map((b) => b.text), ['A', 'C', 'D']);
});

test('bulletin:pin / unpin: delege ve gozlemci yonetici hatasi alir (var olan ve olmayan kimlikte ayni); bulunamayan kimlik iki dilli', () => {
  const { s, admin, d1, obs } = pureSession();
  const b = add(s, admin, 'Gizli', 'admin');
  for (const who of [d1, obs]) {
    for (const kind of ['bulletin:pin', 'bulletin:unpin']) {
      for (const id of [b.id, 'bn_yokyokyok1', undefined]) {
        const before = JSON.stringify(s);
        const e = errorOf(() => applyOp(s, who, { kind, id }));
        assert.equal(e && e.message, ADMIN_ERR, `${who.role} ${kind} ${id}`);
        assert.equal(e.messageEn, ADMIN_ERR_EN);
        assert.equal(JSON.stringify(s), before);
      }
    }
  }
  for (const kind of ['bulletin:pin', 'bulletin:unpin']) {
    for (const id of ['bn_yokyokyok1', 5, null, { id: b.id }]) {
      const e = errorOf(() => applyOp(s, admin, { kind, id }));
      assert.equal(e && e.message, 'Bülten bulunamadı');
      assert.equal(e.messageEn, 'Bulletin not found');
    }
  }
});

test('bulletin:update sabitligi korur (metin ve gorunurluk); istekteki pinned yok sayilir; silinen sabitin yeri bosalir', () => {
  const { s, admin } = pureSession();
  const b = add(s, admin, 'Arka plan');
  applyOp(s, admin, { kind: 'bulletin:pin', id: b.id });
  applyOp(s, admin, { kind: 'bulletin:update', id: b.id, text: 'Arka plan belgesi', pinned: false });
  assert.equal(byId(s, b.id).pinned, true);
  assert.equal(byId(s, b.id).text, 'Arka plan belgesi');
  applyOp(s, admin, { kind: 'bulletin:update', id: b.id, visibility: { mode: 'admin' } });
  assert.equal(byId(s, b.id).pinned, true);
  const other = add(s, admin, 'Diğer');
  assert.equal(applyOp(s, admin, { kind: 'bulletin:update', id: other.id, pinned: true }).readOnly, true, 'update ile sabitlenmez');
  assert.equal(isPinned(byId(s, other.id)), false);
  applyOp(s, admin, { kind: 'bulletin:delete', id: b.id });
  assert.equal(s.bulletins.filter(isPinned).length, 0);
});

// ================================================================ ortak modul

test('normalizeBulletin: pinned yalniz true iken tasinir ve en sondadir; sabit olmayanin anahtar kumesi D-7 listesiyle ayni', () => {
  const raw = { id: 'bn_abcdef1234', text: 't', createdAt: 1, updatedAt: 2, visibility: { mode: 'public' } };
  const plain = normalizeBulletin(raw);
  assert.deepEqual(Object.keys(plain).sort(), ['createdAt', 'id', 'text', 'updatedAt', 'visibility']);
  const p = normalizeBulletin({ ...raw, pinned: true });
  assert.deepEqual(Object.keys(p), ['id', 'text', 'createdAt', 'updatedAt', 'visibility', 'pinned']);
  const media = [{ id: 'md_abcdefabcdef', mime: 'image/png', bytes: 10, name: 'a.png', w: 1, h: 1 }];
  assert.deepEqual(Object.keys(normalizeBulletin({ ...raw, media, pinned: true })), ['id', 'text', 'createdAt', 'updatedAt', 'visibility', 'media', 'pinned']);
  for (const v of ['yes', 1, false, 'true', {}, null]) {
    assert.equal(Object.prototype.hasOwnProperty.call(normalizeBulletin({ ...raw, pinned: v }), 'pinned'), false, JSON.stringify(v));
  }
});

test('normalizeBulletins: dort sabitte en yeni uc sabit kalir, bulten silinmez; tavan BULLETINS_MAX kirpmasindan SONRA', () => {
  const mk = (i, createdAt, pinned) => ({ id: `bn_sabit${String(i).padStart(5, '0')}`, text: `b${i}`, createdAt, updatedAt: createdAt, visibility: { mode: 'public' }, ...(pinned ? { pinned: true } : {}) });
  const list = normalizeBulletins([mk(1, 10, true), mk(2, 40, true), mk(3, 20, true), mk(4, 30, true), mk(5, 50, false)]);
  assert.equal(list.length, 5);
  assert.deepEqual(list.filter(isPinned).map((b) => b.text).sort(), ['b2', 'b3', 'b4']);
  assert.equal(Object.prototype.hasOwnProperty.call(list[0], 'pinned'), false, 'en eskinin isareti silindi');
  // elle duzenlenmis dosya: dizinin basindaki (kirpilacak) bultenin damgasi yeni ve sabit. Kirpmadan once sayilsaydi
  // sondaki uc sabitten biri isaretini kaybederdi.
  const big = [mk(0, 99999, true)];
  for (let i = 1; i <= BULLETINS_MAX; i++) big.push(mk(i, i, i > BULLETINS_MAX - 3));
  const out = normalizeBulletins(big);
  assert.equal(out.length, BULLETINS_MAX);
  assert.equal(out[0].id, mk(1, 1).id, 'en eski kirpildi');
  assert.deepEqual(out.filter(isPinned).map((b) => b.text), [`b${BULLETINS_MAX - 2}`, `b${BULLETINS_MAX - 1}`, `b${BULLETINS_MAX}`]);
});

test('orderBulletins: sabitler once, iki grup kendi icinde yeniden eskiye; girdi degismez', () => {
  const l = [{ id: 'a', createdAt: 1 }, { id: 'b', createdAt: 5, pinned: true }, { id: 'c', createdAt: 9 }, { id: 'd', createdAt: 2, pinned: true }];
  const copy = JSON.stringify(l);
  assert.deepEqual(orderBulletins(l).map((x) => x.id), ['b', 'd', 'c', 'a']);
  assert.equal(JSON.stringify(l), copy);
});

test('viewOfBulletin (D-7 sabit varyanti): gorulen sabit bultenin delege kopyasi VIEW_KEYS + pinned; gorulmeyen null', async () => {
  const delegate = { id: 'p_cccccc12', role: 'delegate', groupIds: [], canEdit: true };
  const b = normalizeBulletin({ id: 'bn_abcdef1234', text: 't', createdAt: 1, updatedAt: 2, visibility: { mode: 'public' }, pinned: true });
  const v = viewOfBulletin(delegate, b);
  assert.deepEqual(Object.keys(v).sort(), [...VIEW_KEYS, 'pinned'].sort());
  assert.equal(v.pinned, true);
  assert.equal(viewOfBulletin(delegate, { ...b, visibility: { mode: 'admin' } }), null, 'sabitleme gorunurlugu degistirmez');
  const { pinned, ...plain } = b;
  assert.deepEqual(Object.keys(viewOfBulletin(delegate, plain)).sort(), VIEW_KEYS);
  // bozuk deger: yalniz true gider
  assert.deepEqual(Object.keys(viewOfBulletin(delegate, { ...plain, pinned: 'yes' })).sort(), VIEW_KEYS);
  globalThis.window ||= globalThis;
  const { PUBLIC_VIEWER } = await import('../../public/js/store.js');
  assert.equal(viewOfBulletin(PUBLIC_VIEWER, b).pinned, true, 'sunum gorunumu de bilir (serit sabiti disarida tutar)');
});

test('yukleme ve proje: upgradeSession ve sessionFromProject sabitligi korur; eski kayit (timer ve pinned yok) bayt bayt ayni', () => {
  const { s, admin } = pureSession();
  add(s, admin, 'Eski');
  upgradeSession(s, () => {});
  const json = JSON.stringify(s);
  upgradeSession(s, () => {});
  assert.equal(JSON.stringify(s), json);
  assert.equal(json.includes('"pinned"') || json.includes('"timer"'), false);
  const b = add(s, admin, 'Kurallar');
  applyOp(s, admin, { kind: 'bulletin:pin', id: b.id });
  const disk = JSON.parse(JSON.stringify(s));
  upgradeSession(disk, () => {});
  assert.equal(byId(disk, b.id).pinned, true);
  const back = sessionFromProject({ format: PROJECT_FORMAT, version: PROJECT_VERSION, ...JSON.parse(JSON.stringify(s)) });
  assert.equal(back.bulletins.find((x) => x.id === b.id).pinned, true);
});

test('sozlesme: geri al sinifi no; Gecmis paneli iki etiketi icerir', async () => {
  assert.equal(HISTORY_KINDS['bulletin:pin'], 'no');
  assert.equal(HISTORY_KINDS['bulletin:unpin'], 'no');
  assert.equal(historyClass('bulletin:pin'), 'no');
  globalThis.window ||= globalThis;
  const log = await import('../../public/js/panels/log.js');
  assert.equal(log.actionLabel('bulletin:pin', {}), 'bülteni sabitledi');
  assert.equal(log.actionLabel('bulletin:unpin', {}), 'bültenin sabitlemesini kaldırdı');
});

// ================================================================ okunmamis hesabi (saf)

test('snapshotSeen skipPinned: sabit bulten kayda yazilmaz ve "Yeni" sayilir; secenek yoksa bugunku gibi; sabitleme sayi uretmez', () => {
  const view = { items: [], countries: {}, bulletins: [
    { id: 'bn_a', text: 'kural', createdAt: 1, updatedAt: 1, pinned: true },
    { id: 'bn_b', text: 'eski', createdAt: 2, updatedAt: 2 },
  ] };
  const skip = snapshotSeen(view, 10, { skipPinned: true });
  assert.equal('b:bn_a' in skip.e, false);
  assert.ok('b:bn_b' in skip.e);
  const u = computeUpdates(view, skip);
  assert.deepEqual(u.bulletins.map((b) => [b.id, b.status]), [['bn_a', 'new']]);
  assert.equal(u.count, 1);
  const all = snapshotSeen(view, 10);
  assert.ok('b:bn_a' in all.e);
  assert.equal(computeUpdates(view, all).count, 0);
  // sabitleme ve kaldirma updatedAt'i degistirmez: okunmus bulten okunmus kalir
  const unpinned = { ...view, bulletins: view.bulletins.map(({ pinned, ...b }) => b) };
  assert.equal(computeUpdates(unpinned, all).count, 0);
  const pinnedB = { ...view, bulletins: view.bulletins.map((b) => ({ ...b, pinned: true })) };
  assert.equal(computeUpdates(pinnedB, all).count, 0);
});

// ================================================================ canli sunucu

async function withServer(opts, fn) {
  const dataDir = opts.dataDir || tmp();
  const srv = await startServer({ port: 0, host: '127.0.0.1', quiet: true, backupIntervalMs: 0, mediaSweepMs: 0, ...opts, dataDir });
  const base = `http://127.0.0.1:${srv.port}`;
  const socks = [];
  const api = {
    base,
    srv,
    async http(method, url, body, { token } = {}) {
      const h = { Accept: 'application/json' };
      if (body !== undefined) h['Content-Type'] = 'application/json';
      if (token) h.Authorization = `Bearer ${token}`;
      const res = await fetch(base + url, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
      const text = await res.text();
      let data = null;
      try { data = JSON.parse(text); } catch { data = null; }
      return { status: res.status, data, text };
    },
    connect(token) {
      return new Promise((resolve, reject) => {
        const sock = ioc(base, { auth: { token }, query: { [SOCKET_TOKEN_PARAM]: token }, transports: ['websocket'], reconnection: false, forceNew: true });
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
        c.since = (from) => c.msgs.slice(from);
        sock.once('state', () => resolve(c));
        sock.once('connect_error', reject);
      });
    },
  };
  try {
    await fn(api);
  } finally {
    for (const s of socks) { s.removeAllListeners(); s.disconnect(); }
    await srv.close();
    if (!opts.keepDir) fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

async function setup(api) {
  const created = (await api.http('POST', '/api/sessions', { name: 'Sabit', adminUsername: 'masa', adminPassword: ADMIN_PW })).data;
  const A = await api.connect(created.token);
  await A.opOk('profile:create', { username: 'dela', password: 'pw-dela', role: 'delegate' });
  await A.opOk('profile:create', { username: 'izle', password: 'pw-izle', role: 'observer' });
  const login = async (u) => (await api.http('POST', '/api/login', { code: created.code, username: u, password: `pw-${u}` })).data.token;
  const D = await api.connect(await login('dela'));
  const O = await api.connect(await login('izle'));
  return { created, A, D, O, login };
}

test('canli: gorulen bulten sabitlenince delegeye pinned tasiyan upsert gider; kaldirilinca upsert pinned tasimaz', async () => {
  await withServer({}, async (api) => {
    const { A, D } = await setup(api);
    const b = (await A.opOk('bulletin:add', { text: 'Kurallar', visibility: { mode: 'public' } })).bulletin;
    await bariyer(D);
    let from = D.msgs.length;
    await A.opOk('bulletin:pin', { id: b.id });
    await bariyer(D);
    const up = D.since(from).filter((m) => m.event === 'patch' && m.data.bulletins);
    assert.equal(up.length, 1);
    assert.deepEqual(up[0].data.bulletins.upsert, [{ id: b.id, text: 'Kurallar', createdAt: b.createdAt, updatedAt: b.updatedAt, pinned: true }]);
    from = D.msgs.length;
    await A.opOk('bulletin:unpin', { id: b.id });
    await bariyer(D);
    const down = D.since(from).filter((m) => m.event === 'patch' && m.data.bulletins);
    assert.deepEqual(down[0].data.bulletins.upsert, [{ id: b.id, text: 'Kurallar', createdAt: b.createdAt, updatedAt: b.updatedAt }]);
  });
});

test('canli: yalniz Kriz Masasina acik bulten sabitlenince delege soketine hicbir ileti gitmez, rev degismez', async () => {
  await withServer({}, async (api) => {
    const { A, D, O } = await setup(api);
    const b = (await A.opOk('bulletin:add', { text: 'Taslak arka plan', visibility: { mode: 'admin' } })).bulletin;
    await bariyer(D); await bariyer(O);
    const from = D.msgs.length;
    const fromO = O.msgs.length;
    const revAt = (c) => [...c.msgs].reverse().find((m) => Number.isFinite(m.data && m.data.rev))?.data.rev;
    const rev0 = revAt(D);
    await A.opOk('bulletin:pin', { id: b.id });
    await A.opOk('bulletin:unpin', { id: b.id });
    await bariyer(D); await bariyer(O);
    assert.deepEqual(D.since(from).map((m) => m.event), [], 'delegeye ileti yok');
    assert.deepEqual(O.since(fromO).map((m) => m.event), [], 'gozlemciye ileti yok');
    assert.equal(revAt(D), rev0);
    // sonra herkese acilinca sabit isaretiyle gider
    await A.opOk('bulletin:pin', { id: b.id });
    await A.opOk('bulletin:update', { id: b.id, visibility: { mode: 'public' } });
    await bariyer(D);
    const up = D.since(from).filter((m) => m.event === 'patch' && m.data.bulletins);
    assert.equal(up.length, 1);
    assert.equal(up[0].data.bulletins.upsert[0].pinned, true);
  });
});

test('canli: delege ve gozlemci pin/unpin gonderir; yonetici hatasi, yama gitmez; tavan hatasi { error, errorEn }', async () => {
  await withServer({}, async (api) => {
    const { A, D, O } = await setup(api);
    const ids = [];
    for (const t of ['1', '2', '3', '4']) ids.push((await A.opOk('bulletin:add', { text: t, visibility: { mode: 'public' } })).bulletin.id);
    await bariyer(A); await bariyer(D); await bariyer(O);
    const counts = [A, D, O].map((c) => c.msgs.length);
    for (const c of [D, O]) {
      for (const kind of ['bulletin:pin', 'bulletin:unpin']) {
        const r = await c.op(kind, { id: ids[0] });
        assert.notEqual(r.ok, true);
        assert.equal(r.error, ADMIN_ERR);
        assert.equal(r.errorEn, ADMIN_ERR_EN);
      }
    }
    await bariyer(A); await bariyer(D); await bariyer(O);
    // diske kayit ve cevrimici bilgisi sunucunun kendi zamanlayicisiyla gelir ({ session: { savedAt } }, { online }); reddedilen
    // islemin yayini degildir, sayima girmez (aksam-delege 2.3 ile ayni kural)
    const zamanlayici = (d) => d && typeof d === 'object' && Object.keys(d).every((k) => k === 'online'
      || (k === 'session' && d.session && Object.keys(d.session).every((x) => x === 'savedAt' || x === 'saveError')));
    [A, D, O].forEach((c, i) => assert.equal(c.since(counts[i]).filter((m) => m.event === 'patch' && !zamanlayici(m.data)).length, 0));
    for (const id of ids.slice(0, 3)) await A.opOk('bulletin:pin', { id });
    const r = await A.op('bulletin:pin', { id: ids[3] });
    assert.equal(r.error, CAP_TR);
    assert.equal(r.errorEn, CAP_EN);
  });
});

test('canli: sunucu yeniden baslayinca sabitlik korunur; proje dosyasinda pinned kalir', async () => {
  const dataDir = tmp();
  try {
    let sid;
    let pinnedId;
    await withServer({ dataDir, keepDir: true }, async (api) => {
      const { A, created } = await setup(api);
      sid = A.state().session.id;
      pinnedId = (await A.opOk('bulletin:add', { text: 'Kalıcı', visibility: { mode: 'public' } })).bulletin.id;
      await A.opOk('bulletin:add', { text: 'Sıradan', visibility: { mode: 'public' } });
      await A.opOk('bulletin:pin', { id: pinnedId });
      const exp = await api.http('GET', `/api/sessions/${sid}/export`, undefined, { token: created.token });
      assert.equal(exp.status, 200);
      const doc = JSON.parse(exp.text);
      assert.equal(doc.bulletins.find((b) => b.id === pinnedId).pinned, true);
      assert.equal(doc.bulletins.filter((b) => b.pinned).length, 1);
      await api.srv.db.flush();
    });
    await withServer({ dataDir, keepDir: true }, async (api) => {
      const s = api.srv.db.get(sid);
      assert.equal(s.bulletins.find((b) => b.id === pinnedId).pinned, true);
      assert.equal(s.bulletins.filter(isPinned).length, 1);
    });
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

// ================================================================ tarayici: sahte DOM (Gelismeler paneli)

class FakeNode {}
class FakeText extends FakeNode {
  constructor(text) { super(); this.data = String(text); this.parentNode = null; }
  get textContent() { return this.data; }
}
class FakeEl extends FakeNode {
  constructor(tag) {
    super();
    this.tagName = String(tag).toUpperCase();
    this.childNodes = [];
    this.parentNode = null;
    this.attrs = {};
    this.dataset = {};
    this.style = {};
    this.listeners = {};
    this.hidden = false;
    this.disabled = false;
    this.checked = false;
    this.className = '';
    this.value = '';
    this.focused = 0;
    const cls = new Set();
    this.classList = {
      add: (c) => cls.add(c), remove: (c) => cls.delete(c),
      contains: (c) => cls.has(c) || this.className.split(' ').includes(c),
      toggle: (c, on) => { const want = on === undefined ? !cls.has(c) : !!on; if (want) cls.add(c); else cls.delete(c); return want; },
    };
  }
  get children() { return this.childNodes.filter((n) => n instanceof FakeEl); }
  get firstChild() { return this.childNodes[0] || null; }
  get textContent() { return this.childNodes.map((n) => n.textContent).join(''); }
  set textContent(v) { this.childNodes = []; if (v !== '') this.append(new FakeText(v)); }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  removeAttribute(k) { delete this.attrs[k]; }
  addEventListener(ev, fn) { (this.listeners[ev] ||= []).push(fn); }
  removeEventListener() {}
  append(...nodes) { for (const n of nodes) { if (n === null || n === undefined) throw new Error('append(null): tarayici ekrana "null" yazar'); n.parentNode = this; this.childNodes.push(n); } }
  prepend(...nodes) { for (const n of nodes) { n.parentNode = this; this.childNodes.unshift(n); } }
  removeChild(n) { this.childNodes = this.childNodes.filter((x) => x !== n); n.parentNode = null; return n; }
  remove() { if (this.parentNode) this.parentNode.removeChild(this); }
  closest() { return null; }
  contains(n) { for (let x = n; x; x = x.parentNode) if (x === this) return true; return false; }
  focus() { this.focused++; globalThis.document.activeElement = this; }
  scrollIntoView() {}
  querySelectorAll(sel) {
    const out = [];
    const want = sel.split(',').map((x) => x.trim());
    const match = (n) => want.some((w) => (w === '[data-zm-write]' ? !!n.dataset.zmWrite : w.startsWith('.') ? n.className.split(' ').includes(w.slice(1)) : n.tagName === w.toUpperCase()));
    const walk = (n) => { for (const c of n.children) { if (match(c)) out.push(c); walk(c); } };
    walk(this);
    return out;
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  all() {
    const out = [];
    const walk = (n) => { for (const c of n.children) { out.push(c); walk(c); } };
    walk(this);
    return out;
  }
}

function memStore() {
  const m = new Map();
  return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } };
}

let client = null;
async function browser() {
  if (client) return client;
  const local = memStore();
  local.setItem('nomos.lang', 'tr');
  globalThis.localStorage = local;
  globalThis.sessionStorage = memStore();
  globalThis.window = globalThis;
  const winListeners = {};
  globalThis.addEventListener = (ev, fn) => { (winListeners[ev] ||= []).push(fn); };
  globalThis.removeEventListener = () => {};
  globalThis.Node = FakeNode;
  const roots = new Map();
  globalThis.document = {
    documentElement: new FakeEl('html'),
    body: new FakeEl('body'),
    activeElement: null,
    createElement: (tag) => new FakeEl(tag),
    createTextNode: (text) => new FakeText(text),
    getElementById: (id) => roots.get(id) || null,
    querySelector: () => null,
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  const { store } = await import('../../public/js/store.js');
  client = { store, roots, local, winListeners };
  return client;
}

function fakeSocketFactory(onOp) {
  return () => {
    const sock = {
      connected: true,
      auth: {},
      on() { return sock; },
      emit(ev, payload, ack) { if (ev === 'op') onOp(payload, ack); },
      removeAllListeners() {},
      disconnect() { sock.connected = false; },
    };
    return sock;
  };
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('panel: Kriz Masasinda sabitle dugmesi, sabit kart ustte "Sabit" yongasi ve is-pinned; dorduncu sabitte istek gitmez; odak ayni dugmede', async () => {
  const { store, roots } = await browser();
  const root = new FakeEl('div');
  const toasts = new FakeEl('div');
  const badge = new FakeEl('span');
  const tab = new FakeEl('button');
  roots.set('panel-updates', root);
  roots.set('toast-root', toasts);
  roots.set('left-tab-updates-badge', badge);
  roots.set('left-tab-updates', tab);
  const { s, admin, d1 } = pureSession();
  const old = add(s, admin, 'ESKI KURALLAR');
  await wait(3);
  const mid = add(s, admin, 'ORTA');
  await wait(3);
  const fresh = add(s, admin, 'EN YENI');
  let rev = 100;
  const sent = [];
  globalThis.io = fakeSocketFactory((payload, ack) => {
    sent.push(payload);
    let res;
    try { res = applyOp(s, admin, payload); } catch (e) { ack({ ok: false, error: e.message, errorEn: e.messageEn }); return; }
    setTimeout(() => {
      if (!res.readOnly) store.applyPatch({ rev: ++rev, bulletins: { upsert: [res.data.bulletin], remove: [] } });
      setTimeout(() => ack({ ok: true, data: res.data }), 5);
    }, 5);
  });
  const counts = [];
  store.on('unreadCount', (n) => counts.push(n));
  const api = await import('../../public/js/api.js');
  const panel = await import('../../public/js/panels/updates.js');
  store.setState({ ...buildFullState(s), me: { ...admin } });
  api.connectSocket('jeton');
  store.setConnected(true);
  panel.initUpdatesPanel();
  store.setState({ ...buildFullState(s), me: { ...admin } });
  await wait(80);
  const cards = () => root.all().filter((n) => n.tagName === 'ARTICLE');
  const cardOf = (text) => cards().find((n) => n.textContent.includes(text));
  const pinBtn = (text) => cardOf(text).all().find((n) => n.tagName === 'BUTTON' && n.className.includes('upd-pin-btn'));
  const toastTexts = () => toasts.children.map((n) => n.textContent);
  assert.deepEqual(cards().map((n) => n.textContent.includes('EN YENI') ? 'Y' : n.textContent.includes('ORTA') ? 'O' : 'E'), ['Y', 'O', 'E']);
  assert.equal(pinBtn('ESKI KURALLAR').getAttribute('aria-pressed'), 'false');
  assert.equal(pinBtn('ESKI KURALLAR').getAttribute('aria-label'), 'Sabitle');
  assert.ok(counts.length > 0 && counts.every((n) => Number.isInteger(n)), 'paintBadge unreadCount yayar');
  assert.equal(counts.at(-1), 0);
  // sabitle: en eski bulten uste cikar
  pinBtn('ESKI KURALLAR').listeners.click[0]();
  await wait(120);
  assert.deepEqual(sent.map((x) => [x.kind, x.id]), [['bulletin:pin', old.id]]);
  assert.ok(toastTexts().includes('Bülten sabitlendi; listenin başında duruyor'), JSON.stringify(toastTexts()));
  const first = cards()[0];
  assert.ok(first.textContent.includes('ESKI KURALLAR'), 'sabit kart ustte');
  assert.ok(first.className.split(' ').includes('is-pinned'));
  const chip = first.all().find((n) => n.className.includes('upd-pin-chip'));
  assert.ok(chip && chip.textContent.includes('Sabit'), 'yazili yonga');
  assert.ok(root.all().some((n) => n.className.includes('upd-pin-sep') && n.textContent === 'Diğer bültenler'), 'iki grup arasinda ayrac');
  assert.equal(pinBtn('ESKI KURALLAR').getAttribute('aria-pressed'), 'true');
  assert.equal(pinBtn('ESKI KURALLAR').getAttribute('aria-label'), 'Sabitlemeyi kaldır');
  assert.equal(globalThis.document.activeElement, pinBtn('ESKI KURALLAR'), 'odak yeniden kurulan ayni dugmede');
  assert.equal(counts.at(-1), 0, 'sabitleme okunmamis sayisi uretmez');
  assert.equal(toastTexts().some((x) => x.startsWith('Yeni bülten')), false);
  // iki sabit daha, sonra dorduncu: istek gitmeden iki dilli uyari
  pinBtn('ORTA').listeners.click[0]();
  await wait(60);
  const extra = add(s, admin, 'UCUNCU');
  store.applyPatch({ rev: ++rev, bulletins: { upsert: [extra], remove: [] } });
  await wait(60);
  pinBtn('UCUNCU').listeners.click[0]();
  await wait(60);
  const n = sent.length;
  pinBtn('EN YENI').listeners.click[0]();
  await wait(60);
  assert.equal(sent.length, n, 'tavan istemcide: istek yok');
  assert.ok(toastTexts().includes(CAP_TR));
  // kaldir
  pinBtn('ORTA').listeners.click[0]();
  await wait(80);
  assert.equal(sent.at(-1).kind, 'bulletin:unpin');
  assert.ok(toastTexts().includes('Sabitleme kaldırıldı'));
  assert.equal(isPinned(s.bulletins.find((b) => b.id === mid.id)), false);

  // taraf gozunde dugme yok, yonga var
  store.setViewAs(d1.id);
  await wait(80);
  assert.equal(root.all().some((n) => n.className.includes('upd-pin-btn')), false, 'taraf gozunde dugme yok');
  assert.ok(root.all().some((n) => n.className.includes('upd-pin-chip')), 'taraf gozunde yonga gorunur');
  store.setViewAs(null);
  await wait(80);
  assert.ok(root.all().some((n) => n.className.includes('upd-pin-btn')));
  void fresh;
});

test('panel: Kriz Masasi olmayan profil ilk giriste butun bultenleri "Yeni" sayar (SPEC-v40 D-08); dugme yok; storage olayi okundu kaydini tasir', async () => {
  const { store, roots, local, winListeners } = await browser();
  const root = roots.get('panel-updates');
  const { s, admin, d1 } = pureSession();
  const pinnedB = add(s, admin, 'TEMEL METIN');
  add(s, admin, 'SIRADAN ESKI');
  applyOp(s, admin, { kind: 'bulletin:pin', id: pinnedB.id });
  const counts = [];
  store.on('unreadCount', (n) => counts.push(n));
  const full = filterStateFor(buildFullState(s), d1);
  store.setState({ ...full, me: { ...d1 } });
  await wait(100);
  assert.equal(counts.at(-1), 2, 'hic acmadigi bultenler okunmamis');
  const cards = root.all().filter((n) => n.tagName === 'ARTICLE');
  assert.ok(cards[0].textContent.includes('TEMEL METIN'));
  assert.ok(cards[0].textContent.includes('Yeni'), 'sabit kartta Yeni yongasi');
  assert.ok(cards[1].textContent.includes('Yeni'), 'siradan bulten de Yeni');
  assert.equal(root.all().some((n) => n.className.includes('upd-pin-btn')), false, 'delegede sabitle dugmesi yok');
  // oteki sekme "Tumunu okundu say" dedi: depodaki kayit degisti, storage olayi geldi
  const key = `nomos.updatesSeen.${s.id}.${d1.id}`;
  const rec = JSON.parse(local.getItem(key));
  rec.e[`b:${pinnedB.id}`] = [pinnedB.updatedAt, 'TEMEL METIN'];
  rec.at = Date.now() + 1000;
  local.setItem(key, JSON.stringify(rec));
  assert.ok((winListeners.storage || []).length > 0, 'storage dinleyicisi kurulu');
  for (const fn of winListeners.storage) fn({ key: 'baska.anahtar' });
  await wait(80);
  assert.equal(counts.at(-1), 2, 'baska anahtar okunmaz');
  for (const fn of winListeners.storage) fn({ key });
  await wait(80);
  assert.equal(counts.at(-1), 1, 'oteki sekmenin okundu kaydi bu sekmeye tasindi');
});

test('panel kaynak sozlesmesi: orderBulletins ile sira; unreadCount olayi paintBadge sonunda; CSS blogu .upd-chip altinda', () => {
  const panel = read('public/js/panels/updates.js');
  assert.match(panel, /orderBulletins\(/);
  assert.match(panel, /store\.emit\('unreadCount', count\)/);
  const css = read('public/css/base.css');
  const at = css.indexOf('.upd-chip {');
  const pin = css.indexOf('.upd-bulletin.is-pinned');
  assert.ok(at > 0 && pin > at && pin - at < 400, 'blok .upd-chip kuralinin hemen altinda');
  assert.match(css, /\.upd-pin-chip/);
  assert.match(css, /\.upd-pin-btn/);
});

// v14 inceleme duzeltmeleri (docs/denetim/paket1-2026-11-15/v14-duzeltme.md), R4-7 N09
test('R4-7: Kriz Masasi yeni tarayicida ilk giriste kendi sabit bultenini okunmamis gormez (skipPinned yalniz Kriz Masasi olmayan profilde)', async () => {
  const { store } = await browser();
  const { s, admin } = pureSession();
  const pinnedB = add(s, admin, 'MASANIN SABITI');
  applyOp(s, admin, { kind: 'bulletin:pin', id: pinnedB.id });
  const counts = [];
  store.on('unreadCount', (n) => counts.push(n));
  store.setState({ ...buildFullState(s), me: { ...admin } });
  await wait(100);
  assert.ok(counts.length > 0);
  assert.equal(counts.at(-1), 0, 'sabit bulten Kriz Masasinin ilk kaydina yazildi');
});
