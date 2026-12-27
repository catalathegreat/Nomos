// Nomos: kurgusal Model BM kriz haritasi. SPEC-v16 bolum 4 (kol B): sunum ekranini uzaktan yonetmenin sunucu
// modulu (server/present-remote.js). Zararsiz kod. Iki bolum: (1) createStaff dogrudan kurulup sahte soketlerle
// (iskelet-dogrulama BC-3): ret sabiti, hiz siniri, ack zaman asimi, leave'in iki kez gelmesi, ready ve profilesChanged
// kancalarinda sayinin yeniden yayilmasi; (2) gercek sunucu ve gercek soketler: delege ve gozlemci hicbir present:*
// olayi almaz ve gonderemez, gorunum adi gitmez, Kriz Masasina ozel bulten reddedilir, rolu dusen soket komut almaz.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { io as ioc } from 'socket.io-client';
import { bariyer, kosulBekle } from '../yardimcilar/bekle.js';
import { createStaff, windowRate, STAFF_ONLY } from '../../server/staff.js';
import { createPresentRemote } from '../../server/present-remote.js';
import { isAdmin } from '../../shared/visibility.js';
import { PRESENT_SEND_MAX, PRESENT_STATE_MAX } from '../../shared/present-remote.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// ================================================================ 1. sahte soketlerle

const PROFILES = [
  { id: 'p_a1', role: 'admin' },
  { id: 'p_a2', role: 'admin' },
  { id: 'p_d1', role: 'delegate' },
  { id: 'p_o1', role: 'observer' },
];

// reply: present:command gelince ne yanitlanir (yok ise yanit verilmez: zaman asimi)
function fakeSocket(profileId, { reply = { ok: true } } = {}) {
  const s = {
    data: { sessionId: 's1', profileId, kicked: false },
    connected: true,
    handlers: {},
    got: [],
    on(ev, fn) { this.handlers[ev] = fn; },
    emit(ev, data) { this.got.push({ event: ev, data }); },
    // socket.io 4.8 kalibi: yanit gelmezse ms sonra cb(hata)
    timeout(ms) {
      return {
        emit: (ev, data, cb) => {
          s.got.push({ event: ev, data });
          if (s.reply !== null) setTimeout(() => cb(null, s.reply), 1);
          else setTimeout(() => cb(new Error('operation has timed out')), ms);
        },
      };
    },
  };
  s.reply = reply;
  return s;
}

function rig(opts = {}) {
  const session = { id: 's1', profiles: PROFILES.map((p) => ({ ...p })), views: [{ id: 'vw_abc123', name: 'Gizli üs', lat: 33.5, lng: 35.5, zoom: 9 }], bulletins: [
    { id: 'bn_pub', text: 'Açık', visibility: { mode: 'public' } },
    { id: 'bn_adm', text: 'Gizli', visibility: { mode: 'admin' } },
  ] };
  const set = new Set();
  const db = { get: (sid) => (sid === 's1' ? session : null) };
  const socketsOf = () => set;
  const staff = createStaff({ db, socketsOf, isAdmin, log: () => {} });
  const mod = createPresentRemote(staff, { db, io: null, socketsOf, isAdmin, windowRate }, opts);
  staff.register(mod);
  // bagla: connection (socketsOf disinda), sonra ready (icinde)
  const join = (s) => { staff.connection(s); set.add(s); staff.ready(s); return s; };
  // ack'li cagri
  const call = (s, ev, payload) => new Promise((resolve) => s.handlers[ev](payload, resolve));
  return { session, set, staff, mod, join, call };
}
const screensOf = (s) => s.got.filter((m) => m.event === 'present:screens').map((m) => m.data.count);
const commandsOf = (s) => s.got.filter((m) => m.event === 'present:command').map((m) => m.data);

test('uretec: modul nesnesi doner, dort kanca var; olaylar connection kancasinda baglanir', () => {
  const { mod } = rig();
  assert.equal(typeof mod, 'object');
  for (const k of ['connection', 'ready', 'leave', 'profilesChanged']) assert.equal(typeof mod[k], 'function', k);
  const s = fakeSocket('p_a1');
  mod.connection(s);
  assert.deepEqual(Object.keys(s.handlers).sort(), ['present:send', 'present:state']);
});

test('delege ve gozlemci: ack varsa STAFF_ONLY, yoksa sessiz; bayrak yazilmaz, hicbir present:* almaz', async () => {
  const { join, call } = rig();
  const a = join(fakeSocket('p_a1'));
  for (const pid of ['p_d1', 'p_o1']) {
    const d = join(fakeSocket(pid));
    assert.deepEqual(await call(d, 'present:state', { on: true }), STAFF_ONLY);
    assert.equal(d.data.presenting, undefined, 'bayrak yazilmadi');
    assert.deepEqual(await call(d, 'present:send', { kind: 'clear' }), STAFF_ONLY);
    // ack'siz: hicbir sey olmaz, hata da firlamaz
    d.handlers['present:state']({ on: true });
    d.handlers['present:send']({ kind: 'clear' });
    d.handlers['present:state']({ on: true }, 'ack degil');
    assert.equal(d.data.presenting, undefined);
    assert.deepEqual(d.got, [], `${pid} hicbir ileti almadi`);
  }
  assert.deepEqual(commandsOf(a), []);
});

test('present:state: sayi ack ile doner, oteki Kriz Masasi soketlerine yayilir, delegeye gitmez; degismeyince yayin yok', async () => {
  const { join, call } = rig();
  const a = join(fakeSocket('p_a1'));
  const d = join(fakeSocket('p_d1'));
  assert.deepEqual(screensOf(a), [0], 'ready: Kriz Masasi soketi sayiyi alir');
  const b = join(fakeSocket('p_a1'));
  assert.deepEqual(await call(b, 'present:state', { on: true }), { ok: true, screens: 1 });
  assert.equal(b.data.presenting, true);
  assert.deepEqual(screensOf(a), [0, 1]);
  assert.deepEqual(screensOf(b), [0], 'gonderen sayiyi ack ile alir, yayinla degil');
  assert.deepEqual(await call(b, 'present:state', { on: true }), { ok: true, screens: 1 });
  assert.deepEqual(screensOf(a), [0, 1], 'degismedi: yayin yok');
  const bad = await call(b, 'present:state', { on: 'evet' });
  assert.equal(bad.ok, false);
  assert.equal(bad.errorEn, 'Invalid presentation command');
  assert.equal(b.data.presenting, true, 'gecersiz istek bayragi degistirmez');
  assert.deepEqual(await call(b, 'present:state', { on: false }), { ok: true, screens: 0 });
  assert.deepEqual(screensOf(a), [0, 1, 0]);
  assert.deepEqual(d.got, []);
});

test('present:state hiz siniri: 10 sn\'de 30; asinca iki dilli hata ve bayrak degismez', async () => {
  const { join, call } = rig();
  const b = join(fakeSocket('p_a1'));
  for (let i = 0; i < PRESENT_STATE_MAX; i++) assert.equal((await call(b, 'present:state', { on: i % 2 === 0 })).ok, true);
  const flag = b.data.presenting;
  const r = await call(b, 'present:state', { on: !flag });
  assert.equal(r.ok, false);
  assert.ok(r.error && r.errorEn);
  assert.equal(b.data.presenting, flag);
});

test('present:send: yalniz bayrakli Kriz Masasi soketlerine, gonderen haric; sonuc { sent, acked }; ad gitmez', async () => {
  const { join, call } = rig();
  const a = join(fakeSocket('p_a1'));
  const c = join(fakeSocket('p_a2')); // sunum disi Kriz Masasi sekmesi
  const d = join(fakeSocket('p_d1'));
  d.data.presenting = true; // delege bayragi elle kurulsa bile komut almaz
  const none = await call(a, 'present:send', { kind: 'clear' });
  assert.equal(none.ok, false);
  assert.equal(none.errorEn, 'No presentation screen is open. Turn on presentation mode in the tab on the projector.');
  const b = join(fakeSocket('p_a1'));
  await call(b, 'present:state', { on: true });
  await call(a, 'present:state', { on: true }); // gonderen kendisi de sunumda olsa kendine gitmez
  const r = await call(a, 'present:send', { kind: 'view', viewId: 'vw_abc123' });
  assert.deepEqual(r, { ok: true, sent: 1, acked: 1, reasons: [] });
  assert.deepEqual(commandsOf(b), [{ kind: 'view', view: { lat: 33.5, lng: 35.5, zoom: 9 } }]);
  assert.equal(JSON.stringify(b.got).includes('Gizli üs'), false);
  assert.deepEqual(commandsOf(a), [], 'gonderen haric');
  assert.deepEqual(commandsOf(c), [], 'sunumda olmayan sekme almaz');
  assert.deepEqual(commandsOf(d), [], 'delege almaz');
  const priv = await call(a, 'present:send', { kind: 'bulletin', id: 'bn_adm' });
  assert.equal(priv.ok, false);
  assert.equal(priv.errorEn, 'This bulletin is not public; only public bulletins are shown while presenting');
  assert.equal(commandsOf(b).length, 1, 'reddedilen komut gitmez');
  assert.deepEqual(await call(a, 'present:send', { kind: 'bulletin', id: 'bn_pub' }), { ok: true, sent: 1, acked: 1, reasons: [] });
  assert.deepEqual(commandsOf(b)[1], { kind: 'bulletin', id: 'bn_pub' });
  // ekran reddederse neden kodu
  b.reply = { ok: false, reason: 'notFound' };
  assert.deepEqual(await call(a, 'present:send', { kind: 'clear' }), { ok: true, sent: 1, acked: 0, reasons: ['notFound'] });
  // ack'siz gonderim kabul edilmez
  const before = commandsOf(b).length;
  a.handlers['present:send']({ kind: 'clear' });
  await wait(5);
  assert.equal(commandsOf(b).length, before);
});

test('present:send: yanit vermeyen ekran timeout; iki ekrandan biri yanitlarsa 1/2', async () => {
  const { join, call } = rig({ ackMs: 20 });
  const a = join(fakeSocket('p_a1'));
  const b1 = join(fakeSocket('p_a1', { reply: null }));
  const b2 = join(fakeSocket('p_a2'));
  await call(b1, 'present:state', { on: true });
  let r = await call(a, 'present:send', { kind: 'clear' });
  assert.deepEqual(r, { ok: true, sent: 1, acked: 0, reasons: ['timeout'] });
  await call(b2, 'present:state', { on: true });
  r = await call(a, 'present:send', { kind: 'clear' });
  assert.deepEqual(r, { ok: true, sent: 2, acked: 1, reasons: ['timeout'] });
});

test('present:send hiz siniri: 10 sn\'de 20 gonderim; 21. iki dilli hata, komut gitmez', async () => {
  const { join, call } = rig();
  const a = join(fakeSocket('p_a1'));
  const b = join(fakeSocket('p_a1'));
  await call(b, 'present:state', { on: true });
  for (let i = 0; i < PRESENT_SEND_MAX; i++) assert.equal((await call(a, 'present:send', { kind: 'clear' })).ok, true);
  const r = await call(a, 'present:send', { kind: 'clear' });
  assert.equal(r.ok, false);
  assert.equal(r.errorEn, 'You are sending too often; wait a few seconds');
  assert.equal(commandsOf(b).length, PRESENT_SEND_MAX);
  assert.ok(a.data.presentSendRate, 'kola ozgu sayac anahtari');
  assert.equal(a.data.clock, undefined);
  assert.equal(a.data.rejects, undefined);
});

test('leave: bayrakli soket cikinca sayi duser; iki kez gelirse tek yayin; bayraksiz soket yayin yapmaz', async () => {
  const { join, call, staff, set } = rig();
  const a = join(fakeSocket('p_a1'));
  const b = join(fakeSocket('p_a1'));
  await call(b, 'present:state', { on: true });
  assert.deepEqual(screensOf(a), [0, 1]);
  // detach: once kicked + leave, sonra kopma leave'i (realtime.js kickProfile sirasi)
  b.data.kicked = true;
  staff.leave(b);
  staff.leave(b);
  set.delete(b);
  assert.deepEqual(screensOf(a), [0, 1, 0], 'tek yayin');
  assert.equal(b.data.presenting, false);
  assert.equal(screensOf(b).length, 1, 'ayrilan sokete yayin yok');
  const c = join(fakeSocket('p_a2'));
  staff.leave(c);
  assert.deepEqual(screensOf(a), [0, 1, 0]);
});

test('ready: bayrak tam durumdan once kurulduysa (U-11) sayi yeniden yayilir', async () => {
  const { staff, set, call, join } = rig();
  const a = join(fakeSocket('p_a1'));
  const b = fakeSocket('p_a1');
  staff.connection(b);
  // tam durumdan once gelen bildirim: soket henuz socketsOf icinde degil, Kriz Masasi sayilmaz
  assert.deepEqual(await call(b, 'present:state', { on: true }), STAFF_ONLY);
  // yaris baska yoldan olussa bile (bayrak onceden kurulu) ready sayiyi yeniden yayar
  b.data.presenting = true;
  set.add(b);
  staff.ready(b);
  assert.deepEqual(screensOf(a), [0, 1]);
});

test('profilesChanged: rolu delegeye cekilen bayrakli soket sayidan duser, bayragi silinir ve komut almaz', async () => {
  const { session, join, call, staff } = rig();
  const a = join(fakeSocket('p_a1'));
  const e = join(fakeSocket('p_a2'));
  await call(e, 'present:state', { on: true });
  assert.deepEqual(screensOf(a), [0, 1]);
  session.profiles.find((p) => p.id === 'p_a2').role = 'delegate';
  staff.profilesChanged('s1');
  assert.deepEqual(screensOf(a), [0, 1, 0]);
  assert.equal(e.data.presenting, false);
  assert.equal(screensOf(e).length, 1, 'eski Kriz Masasi soketi yeni sayiyi almaz');
  const r = await call(a, 'present:send', { kind: 'clear' });
  assert.equal(r.ok, false, 'ekran kalmadi');
  assert.deepEqual(commandsOf(e), []);
  assert.deepEqual(await call(e, 'present:state', { on: true }), STAFF_ONLY);
});

// ================================================================ 2. gercek sunucu, gercek soketler

const { startServer } = await import('../../server/index.js');
const { SOCKET_TOKEN_PARAM } = await import('../../server/realtime.js');

async function withServer(fn) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-v16-sunum-'));
  const srv = await startServer({ port: 0, host: '127.0.0.1', quiet: true, backupIntervalMs: 0, mediaSweepMs: 0, dataDir });
  const base = `http://127.0.0.1:${srv.port}`;
  const socks = [];
  const post = async (url, b) => {
    const res = await fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
    return res.json();
  };
  let tabSeq = 0;
  const connect = (token) => new Promise((resolve, reject) => {
    const tab = `sekmeAnahtari_v16b_${String(++tabSeq).padStart(4, '0')}`;
    const sock = ioc(base, { auth: { token, tab }, query: { [SOCKET_TOKEN_PARAM]: token }, transports: ['websocket'], reconnection: false, forceNew: true });
    socks.push(sock);
    const c = { sock, msgs: [] };
    sock.onAny((event, data) => c.msgs.push({ event, data }));
    c.op = (kind, payload = {}) => new Promise((res, rej) => {
      sock.emit('op', { kind, ...payload }, (r) => { if (r && r.ok) res(r.data); else rej(new Error(r && r.error ? r.error : 'reddedildi')); });
    });
    c.ask = (event, payload) => new Promise((res) => sock.emit(event, payload, res));
    c.present = () => c.msgs.filter((m) => m.event.startsWith('present:'));
    c.screens = () => c.msgs.filter((m) => m.event === 'present:screens').map((m) => m.data.count);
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

test('canli: sunum ekrani sayisi, komutlar ve gizlilik; delege ve gozlemci hicbir present:* olayi almaz', async () => {
  await withServer(async ({ post, connect }) => {
    const created = await post('/api/sessions', { name: 'Sunum uzaktan', adminUsername: 'masa', adminPassword: 'v16-sunum-uzaktan-1' });
    const A = await connect(created.token); // gonderen
    await A.op('profile:create', { username: 'dela', password: 'pw-dela', role: 'delegate' });
    await A.op('profile:create', { username: 'basin', password: 'pw-basin', role: 'observer' });
    await A.op('profile:create', { username: 'masa2', password: 'v16-sunum-ikinci-1', role: 'admin' });
    const login = async (u, p) => (await post('/api/login', { code: created.code, username: u, password: p })).token;
    const D = await connect(await login('dela', 'pw-dela'));
    const O = await connect(await login('basin', 'pw-basin'));
    const E = await connect(await login('masa2', 'v16-sunum-ikinci-1')); // ikinci Kriz Masasi hesabi
    const B = await connect(created.token); // ayni hesabin sunum sekmesi
    const C = await connect(created.token); // ayni hesabin sunum disi sekmesi
    const viewId = (await A.op('view:save', { name: 'Gizli üs', view: { lat: 33.5, lng: 35.5, zoom: 9 } })).view.id;
    const pub = await A.op('bulletin:add', { text: 'Herkese açık duyuru', visibility: { mode: 'public' } });
    const priv = await A.op('bulletin:add', { text: 'Yalnız masa', visibility: { mode: 'admin' } });

    // ready: her Kriz Masasi soketi sayiyi bir kez alir (0); delege ve gozlemci almaz
    await bariyer(A);
    assert.deepEqual(A.screens(), [0]);

    // B sunum ekrani olur
    B.sock.on('present:command', (cmd, ack) => ack({ ok: true }));
    assert.deepEqual(await B.ask('present:state', { on: true }), { ok: true, screens: 1 });
    await kosulBekle(() => A.screens().at(-1) === 1, { ne: 'A sayi 1' });
    await kosulBekle(() => E.screens().at(-1) === 1, { ne: 'E sayi 1' });
    await kosulBekle(() => C.screens().at(-1) === 1, { ne: 'C sayi 1' });

    // kayitli gorunum: komutta yalniz koordinat
    assert.deepEqual(await A.ask('present:send', { kind: 'view', viewId }), { ok: true, sent: 1, acked: 1, reasons: [] });
    // kendi gorunumu
    assert.deepEqual(await E.ask('present:send', { kind: 'view', view: { lat: 41, lng: 29, zoom: 6 } }), { ok: true, sent: 1, acked: 1, reasons: [] });
    // herkese acik bulten
    assert.deepEqual(await A.ask('present:send', { kind: 'bulletin', id: pub.bulletin.id }), { ok: true, sent: 1, acked: 1, reasons: [] });
    // Kriz Masasina ozel bulten: ret, B'ye gitmez
    const no = await A.ask('present:send', { kind: 'bulletin', id: priv.bulletin.id });
    assert.equal(no.ok, false);
    assert.equal(no.error, 'Bu bülten herkese açık değil; sunumda yalnız herkese açık bültenler gösterilir');
    assert.equal(no.errorEn, 'This bulletin is not public; only public bulletins are shown while presenting');
    await bariyer(B);
    const cmds = B.msgs.filter((m) => m.event === 'present:command').map((m) => m.data);
    assert.deepEqual(cmds, [
      { kind: 'view', view: { lat: 33.5, lng: 35.5, zoom: 9 } },
      { kind: 'view', view: { lat: 41, lng: 29, zoom: 6 } },
      { kind: 'bulletin', id: pub.bulletin.id },
    ]);
    assert.equal(JSON.stringify(B.present()).includes('Gizli üs'), false, 'gorunum adi gitmez');
    assert.equal(JSON.stringify(B.present()).includes(viewId), false, 'gorunum kimligi gitmez');
    await bariyer(C);
    assert.equal(C.msgs.some((m) => m.event === 'present:command'), false, 'sunumda olmayan sekme komut almaz');

    // delege ve gozlemci gonderirse: ack'li STAFF_ONLY, ack'siz sessiz; hicbir sey olmaz
    for (const X of [D, O]) {
      assert.deepEqual(await X.ask('present:send', { kind: 'clear' }), STAFF_ONLY);
      assert.deepEqual(await X.ask('present:state', { on: true }), STAFF_ONLY);
      X.sock.emit('present:send', { kind: 'bulletin', id: pub.bulletin.id });
      X.sock.emit('present:state', { on: true });
    }
    await bariyer(B);
    await bariyer(A);
    assert.equal(B.msgs.filter((m) => m.event === 'present:command').length, 3, 'delege gonderimi ekrana gitmedi');
    assert.equal(A.screens().at(-1), 1, 'delege durum bildirimi sayiyi degistirmedi');

    // E sunum ekrani olur, sonra rolu delegeye cekilir: sayidan duser, komut almaz
    let eCmds = 0;
    E.sock.on('present:command', (cmd, ack) => { eCmds++; ack({ ok: true }); });
    assert.deepEqual(await E.ask('present:state', { on: true }), { ok: true, screens: 2 });
    await kosulBekle(() => A.screens().at(-1) === 2, { ne: 'A sayi 2' });
    const eProfile = E.msgs.find((m) => m.event === 'state').data.me;
    assert.ok(eProfile, 'ikinci hesap profili');
    await A.op('profile:update', { id: eProfile.id, patch: { role: 'delegate' } });
    await kosulBekle(() => A.screens().at(-1) === 1, { ne: 'rol dusunce A sayi 1' });
    const eBefore = E.msgs.length;
    assert.deepEqual(await A.ask('present:send', { kind: 'clear' }), { ok: true, sent: 1, acked: 1, reasons: [] });
    await bariyer(E);
    assert.equal(eCmds, 0, 'rolu dusen soket komut almaz');
    assert.equal(E.msgs.slice(eBefore).some((m) => m.event.startsWith('present:')), false, 'rolu dusen soket hicbir present:* almaz');
    assert.deepEqual(await E.ask('present:send', { kind: 'clear' }), STAFF_ONLY);

    // B kapaninca sayi 0
    B.sock.disconnect();
    await kosulBekle(() => A.screens().at(-1) === 0, { ne: 'B kopunca A sayi 0' });
    const none = await A.ask('present:send', { kind: 'clear' });
    assert.equal(none.ok, false);
    assert.equal(none.error, 'Açık sunum ekranı yok. Projeksiyondaki sekmede sunum kipini açın.');

    // butun kosu boyunca delege ve gozlemci hicbir present:* olayi almadi
    await bariyer(D);
    await bariyer(O);
    for (const X of [D, O]) {
      assert.deepEqual(X.present(), [], 'delege/gozlemci present:* almaz');
      assert.equal(JSON.stringify(X.msgs).includes('present:'), false);
    }
  });
});
