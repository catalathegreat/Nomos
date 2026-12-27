// Nomos: kurgusal Model BM kriz haritasi (zararsiz masa oyunu). SPEC-v48 A2 gercek sunucuda: iki masa ve bir delege; ad cifti yamayla gider,
// geri al ve yinele cifti birlikte tasir, sunucu yeniden acilinca surer; eski kayittaki katalog turu gonderilirken iki dillidir, dosyaya yazilmaz.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { io as ioc } from 'socket.io-client';
import { startServer } from '../../server/index.js';
import { autoUnitName } from '../../shared/unit-names.js';

const PW = 'gizli-sifre-48a';
const TAB = 'v48aSekmeBirBirBir01';
const CATALOG = ["ABD 75. Ranger Alayı (2000'ler)", 'US 75th Ranger Regiment (2000s)'];
const ARTY = ['Çekili Topçu', 'Towed artillery'];
const pair = (x, k = 'title') => [x[k], x[`${k}En`]];

test('canli: ad cifti iki masada ve delegede; geri al, yinele, yeniden acilis; eski katalog turu kayda dokunmadan iki dilde', async () => {
  const dataDir = fs.mkdtempSync(path.join(process.env.NOMOS_TEST_TMP || os.tmpdir(), 'nomos-v48-a-'));
  const open = () => startServer({ port: 0, host: '127.0.0.1', dataDir, quiet: true, backupIntervalMs: 0, mediaSweepMs: 0 });
  let srv = await open();
  const socks = [];
  const post = async (url, body) => (await fetch(`http://127.0.0.1:${srv.port}${url}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
  // Girisin son gordugu: tam durum ve ustune gelen yamalar
  const connect = (token, tab = TAB) => new Promise((resolve, reject) => {
    const sock = ioc(`http://127.0.0.1:${srv.port}`, { auth: { token, tab }, query: { zt: token }, transports: ['websocket'], reconnection: false, forceNew: true });
    socks.push(sock);
    const c = { heard: '', items: new Map(), unitTypes: new Map() };
    const take = (d, up) => { c.heard += JSON.stringify(d); for (const k of ['items', 'unitTypes']) for (const x of up(d[k]) || []) c[k].set(x.id, x); };
    c.ok = (kind, p = {}) => new Promise((res, rej) => { sock.emit('op', { kind, ...p }, (r) => (r.ok ? res(r.data) : rej(new Error(`${kind}: ${r.error}`)))); });
    sock.on('patch', (d) => take(d, (x) => x && x.upsert));
    sock.on('state', (d) => { take(d, (x) => x); resolve(c); });
    sock.once('connect_error', reject);
  });
  const until = async (fn, what) => {
    for (let i = 0; i < 200; i++) { if (fn()) return; await new Promise((r) => { setTimeout(r, 25); }); }
    assert.fail(what);
  };
  try {
    const made = await post('/api/sessions', { name: 'Adlar', adminUsername: 'masa', adminPassword: PW });
    const A = await connect(made.token);
    await A.ok('profile:create', { username: 'masa2', password: PW, role: 'admin', displayName: 'Masa 2' });
    const [k] = [await A.ok('party:create', { name: 'Kuzey', color: '#2563eb', account: { username: 'kuzey', password: PW }, faction: {} }),
      await A.ok('party:create', { name: 'Güney', color: '#f97316', account: { username: 'guney', password: PW }, faction: {} })];
    const login = async (username) => connect((await post('/api/login', { code: made.code, username, password: PW })).token, `${TAB}${username}`);
    let [B, D] = [await login('masa2'), await login('guney')];
    const layerId = (await A.ok('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } })).layer.id;
    const type = (await A.ok('unitType:create', { unitType: { name: CATALOG[0], category: 'infantry', catalogId: 'infantry-abd-75-ranger-2001' } })).unitType; // eski surumdeki gibi tek dilli
    const s = () => srv.db.get(made.sessionId);
    const named = autoUnitName(s(), { factionId: k.faction.id, layerId, label: ARTY[0], labelEn: ARTY[1] });
    const { id } = (await A.ok('item:create', { item: { type: 'marker', layerId, icon: { key: 'zm:artillery' }, geometry: { type: 'Point', coordinates: [35, 39] }, factionId: k.faction.id, forces: [{ typeId: type.id, count: 40 }], ...named } })).item;
    await until(() => B.unitTypes.has(type.id) && D.items.has(id), 'yama geldi');
    assert.deepEqual(pair(B.unitTypes.get(type.id), 'name'), CATALOG, 'oteki masaya yamayla');
    assert.deepEqual(pair(B.items.get(id)), ['Kuzey Çekili Topçu 1', 'Kuzey Towed artillery 1']);
    assert.deepEqual(pair(D.items.get(id)), ARTY);
    assert.deepEqual(D.items.get(id).forcesView.map((r) => pair(r, 'name')), [CATALOG], 'delegeye yamayla');

    await A.ok('item:update', { id, patch: { title: 'Doğu Bataryası' } });
    await until(() => D.items.get(id).title === 'Doğu Bataryası' && B.items.get(id).title === 'Doğu Bataryası', 'yeni ad');
    for (const c of [B, D]) assert.equal(c.items.get(id).titleEn, '');
    await A.ok('history:undo');
    await until(() => D.items.get(id).title === ARTY[0], 'geri alindi');
    assert.deepEqual([pair(D.items.get(id)), pair(B.items.get(id))], [ARTY, ['Kuzey Çekili Topçu 1', 'Kuzey Towed artillery 1']]);
    await A.ok('history:redo');
    await until(() => D.items.get(id).title === 'Doğu Bataryası', 'yinelendi');
    assert.equal(D.items.get(id).titleEn, '');
    await A.ok('history:undo');
    const round = (await A.ok('snapshot:create', { name: 'Kayıt 1', nameEn: 'Save point 1' })).snapshot;

    await srv.db.flush();
    for (const x of socks.splice(0)) x.disconnect();
    await srv.close();
    srv = await open();
    [B, D] = [await login('masa2'), await login('guney')];
    assert.deepEqual(pair(B.unitTypes.get(type.id), 'name'), CATALOG);
    assert.deepEqual([pair(D.items.get(id)), D.items.get(id).forcesView.map((r) => pair(r, 'name'))], [ARTY, [CATALOG]]);
    assert.ok(!/Kuzey (Çekili|Towed)/.test(D.heard), 'taraf adi ve numara delegeye hic gitmedi');
    assert.equal('nameEn' in s().unitTypes.find((u) => u.id === type.id), false, 'kayit tek dilli kalir');
    const { token } = await post('/api/login', { code: made.code, username: 'masa', password: PW });
    const got = await (await fetch(`http://127.0.0.1:${srv.port}/api/sessions/${made.sessionId}/rounds/${round.id}`, { headers: { Authorization: `Bearer ${token}` } })).json();
    assert.deepEqual(pair(got.round.data.unitTypes[0], 'name'), CATALOG, 'kayit oynaticisi');
  } finally {
    for (const x of socks) x.disconnect();
    await srv.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
