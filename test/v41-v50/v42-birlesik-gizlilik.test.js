// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v42 uc kol birlikte, gercek sunucu: iki delege, sonradan katilan
// bir giris ve bir gozlemci butun soket iletileri ve REST yanitlariyla izlenir. Gizli devlet, gizli birlik, hazir paket, olay listesi ve ulkeyi
// kimin oynadigi hicbir yoldan gitmez; delege yeni islemleri cagiramaz. Butun sayilar kurgudur. Sunucu os.tmpdir() altinda, port 0.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { io as ioc } from 'socket.io-client';
import { startServer } from '../../server/index.js';
import { wholeGovs } from '../yardimcilar/gov-tel.js';

const PUB = { mode: 'public' };
const ADM = { mode: 'admin' };
const PASS = 'Deneme-1234';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sq = (x, y, d = 1) => ({ type: 'Polygon', coordinates: [[[x, y], [x + d, y], [x + d, y + d], [x, y + d], [x, y]]] });
const pt = (x, y) => ({ type: 'Point', coordinates: [x, y] });
const tank = (name) => ({ name, category: 'tank' });
const LEAK = /.{0,100}(GIZLI|"crises"|cr_[a-z0-9]{6}|"prepared"|"plays"|"delegation"|"secret"|"shocks"|gov:|prepared:).{0,60}/;

test('iki delege ve gozlemci: kurulum, olay, paket ve uyelik hicbir soket ya da REST yanitindan sizmaz', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-v42-birlesik-'));
  const open = () => startServer({ port: 0, host: '127.0.0.1', dataDir, quiet: true, backupIntervalMs: 0, mediaSweepMs: 0 });
  let srv = await open();
  let base = `http://127.0.0.1:${srv.port}`;
  const socks = [];
  const http = async (method, url, { token, body } = {}) => {
    const res = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body && JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, text, json: () => JSON.parse(text) };
  };
  const connect = (token) => new Promise((resolve, reject) => {
    const sock = ioc(base, { auth: { token, tab: `sekmeAnahtari_${socks.length}abcdefgh` }, query: { zt: token }, transports: ['websocket'], reconnection: false, forceNew: true });
    socks.push(sock);
    const c = { token, msgs: [] };
    const whole = wholeGovs(); // parca kart yamasi birlesir (SPEC-v46 O1)
    sock.onAny((event, data) => c.msgs.push({ event, data: whole(event, data) }));
    c.op = (kind, payload = {}) => new Promise((r) => sock.emit('op', { kind, ...payload }, r));
    sock.once('state', (st) => { c.state = st; resolve(c); });
    sock.once('connect_error', reject);
  });
  const login = async (code, username) => {
    const r = await http('POST', '/api/login', { body: { code, username, password: PASS } });
    assert.equal(r.status, 200, r.text);
    return connect(r.json().token);
  };
  try {
    const made = await http('POST', '/api/sessions', { body: { name: 'V42', adminUsername: 'masa', adminPassword: PASS } });
    assert.equal(made.status, 201, made.text);
    const { token, code } = made.json();
    const desk = await connect(token);
    const sid = desk.state.session.id;
    const ok = async (kind, payload) => { const r = await desk.op(kind, payload); assert.equal(r.ok, true, `${kind}: ${r.errorEn}`); return r.data; };
    const person = async (username, role = 'delegate') => (await ok('profile:create', { username, displayName: username, role, password: PASS })).profile.id;
    const ids = { tr: await person('tr'), sy: await person('sy'), basin: await person('basin', 'observer'), yeni: await person('yeni') };
    await ok('session:update', { patch: { settings: { gameDate: '2026-03-01' } } });
    const layerId = (await ok('layer:create', { layer: { name: 'Harita', visibility: PUB } })).layer.id;
    const party = async (name, who) => { const { faction } = await ok('faction:create', { faction: { name } }); await ok('faction:update', { id: faction.id, patch: { links: { add: { profiles: [who] } } } }); return faction.id; };
    const north = await party('Kuzey', ids.tr);
    const south = await party('Guney', ids.sy);
    const hiddenParty = (await ok('faction:create', { faction: { name: 'GIZLITARAF' } })).faction.id;

    const tr = await login(code, 'tr');
    const sy = await login(code, 'sy');
    const press = await login(code, 'basin');
    const fresh = await login(code, 'yeni');
    const all = [tr, sy, press, fresh];
    // Islem ve ardindan her izleyiciye giden ileti sayisi (yayin yanittan once yollanir; kisa bekleme yeter)
    const heard = async (fn) => {
      await sleep(120);
      const was = all.map((c) => c.msgs.length);
      const out = await fn();
      await sleep(120);
      return { out, n: all.map((c, i) => c.msgs.length - was[i]) };
    };
    const card = (c, id) => {
      let g = null;
      for (const { event, data } of c.msgs) {
        if (event === 'state') g = (Array.isArray(data.govs) ? data.govs.find((x) => x.id === id) : (data.govs || {})[id]) || null;
        else if (event === 'patch' && data.govs) { const u = (data.govs.upsert || []).find((x) => x.id === id); if (u) g = u; else if ((data.govs.remove || []).includes(id)) g = null; }
      }
      return g;
    };

    await ok('gov:setup', { list: [{ id: 'TUR', kind: 'middle', size: 'm', party: north }, { id: 'SYR', kind: 'fragile', size: 's', party: south }] });
    for (const factionId of [north, south]) await ok('item:create', { item: { type: 'marker', layerId, title: 'Tank', icon: { key: 'zm:armor' }, geometry: pt(33, 39), factionId, visibility: PUB }, unitType: tank('Tank'), count: 30 });
    const quiet = async (label, fn) => { const { out, n } = await heard(fn); assert.deepEqual(n, [0, 0, 0, 0], `${label}: hicbir izleyiciye ileti gitmez ${all.map((c, i) => JSON.stringify(c.msgs.slice(c.msgs.length - n[i])).slice(0, 400))}`); return out; };

    // gizli devlet: dogar, kurulur, oynatilir, olayi olur, silinir
    const state = (await quiet('gizli devlet', () => ok('item:create', { item: { type: 'polygon', kind: 'state', layerId, title: 'GIZLIDEVLET', geometry: sq(37, 36), visibility: ADM } }))).item.id;
    await quiet('gizli devletin kurulumu', () => ok('gov:setup', { list: [{ id: state, kind: 'fragile', size: 's', currency: 'KWD', party: hiddenParty }] }));
    await quiet('gizli devletin olayi', () => ok('gov:crisis', { start: [{ kind: 'strike', size: 3, targets: [state] }, { kind: 'coup', size: 2, targets: [state] }] }));
    await quiet('birlikli gizli ikon', () => ok('item:create', { item: { type: 'marker', layerId, title: 'GIZLIIKON', icon: { key: 'zm:armor' }, geometry: pt(37.2, 36.2), factionId: hiddenParty, visibility: ADM }, unitType: tank('GIZLITUR'), count: 300 }));

    // hazir paket
    const pkg = (await quiet('paket', () => ok('prepared:save', { title: 'GIZLIPAKET', text: 'Haber metni', visibility: PUB, crises: [{ kind: 'oil', size: 3, targets: [] }, { kind: 'coup', size: 3, targets: ['TUR'] }, { kind: 'route', size: 1, targets: [state] }] }))).prepared;
    const pkg2 = (await quiet('paket degisikligi', () => ok('prepared:update', { id: pkg.id, crises: [{ kind: 'oil', size: 3, targets: [] }, { kind: 'coup', size: 3, targets: ['TUR'] }] }))).prepared;
    const before = { tr: card(sy, 'TUR'), own: card(tr, 'TUR') };
    assert.ok(before.own.why && !before.tr.why, 'dokum yalniz delegasyonda');
    const pub = await heard(() => ok('prepared:publish', { id: pkg2.id, ifUpdatedAt: pkg2.updatedAt }));
    assert.deepEqual(pub.out.crises.started.map((x) => x.kind), ['oil', 'coup']);
    assert.ok(pub.n.slice(0, 3).every((n) => n === 1), `yayin tek ileti: ${pub.n}`);
    const own = JSON.stringify(card(tr, 'TUR'));
    assert.notEqual(own, JSON.stringify(before.own), 'ulkenin delegasyonu etkiyi gorur');
    assert.doesNotMatch(JSON.stringify(card(sy, 'TUR')), /coup|why/, 'oteki delege darbeyi okumaz');

    // kim oynuyor: oynayan degisirse yalniz giren ve cikan duyar
    const swap = await heard(() => ok('gov:player', { id: 'TUR', party: ids.yeni }));
    assert.deepEqual(swap.n, [1, 0, 0, 1], 'ucuncu kisi kimin oynadigini duymaz');
    assert.ok(card(fresh, 'TUR').why && !card(tr, 'TUR').why);
    await ok('gov:player', { id: 'TUR', party: north });
    const join = await heard(() => ok('faction:update', { id: north, patch: { links: { add: { profiles: [ids.yeni] } } } }));
    assert.deepEqual([join.n[1], join.n[2]], [0, 0], 'uyelik ucuncu kisiye gitmez');
    assert.ok(card(fresh, 'TUR').why, 'yeni giris delegasyonda');
    const leave = await heard(() => ok('faction:update', { id: north, patch: { links: { remove: { profiles: [ids.yeni] } } } }));
    assert.deepEqual([leave.n[1], leave.n[2]], [0, 0]);
    assert.equal('why' in card(fresh, 'TUR'), false, 'ayrilan giris kasayi artik okumaz');

    // tarih, goc, yeni kurulan ulke, geri al ve ileri al, kayit noktasi, devletin silinmesi
    await ok('session:update', { patch: { settings: { gameDate: '2026-04-10' } } });
    await ok('gov:crisis', { start: [{ kind: 'exodus', size: 3, targets: ['SYR'] }, { kind: 'currency', size: 2, targets: ['TUR'] }, { kind: 'recession', size: 2, targets: [] }] });
    await ok('gov:setup', { list: [{ id: 'GRC', kind: 'rich', size: 's' }] });
    await ok('gov:loan', { id: 'TUR', action: 'record', loan: { cur: 'USD', amount: 1e9, rate: 5, lender: state } });
    await ok('snapshot:create', { name: 'GIZLIKAYIT' });
    for (const k of ['undo', 'undo', 'undo', 'redo', 'redo']) await ok(`history:${k}`);
    await ok('item:delete', { id: state });
    await ok('history:undo');

    // delege ve gozlemci yeni islemleri cagiramaz; reddedilen istek hicbir sey degistirmez ve yaniti bir sey soylemez
    const running = (await ok('gov:crisis', { start: [{ kind: 'boom', size: 1, targets: ['GRC'] }] })).crises.at(-1).id;
    const { prepared: waiting } = await ok('prepared:save', { title: 'GIZLIPAKET', text: 'x', crises: [{ kind: 'oil', size: 1, targets: [] }] });
    const snaps = (await ok('snapshot:list')).snapshots || [];
    const list = { start: [{ kind: 'aid', size: 3, targets: ['TUR'] }] };
    for (const c of [tr, sy, press]) {
      for (const [kind, payload] of [['gov:crisis', list], ['gov:crisis', { end: running }], ['gov:setup', { list: [{ id: 'EGY' }] }], ['gov:setup', { list: [{ id: state }] }], ['gov:player', { id: 'TUR', party: ids.sy }],
        ['gov:player', { id: state, party: null }], ['prepared:save', { title: 'a', text: 'b', crises: list.start }], ['prepared:update', { id: waiting.id, title: 'x' }], ['prepared:publish', { id: waiting.id, ifUpdatedAt: waiting.updatedAt }],
        ['prepared:delete', { id: waiting.id }], ['history:undo', {}], ['snapshot:list', {}], ['snapshot:compare', { id: (snaps[0] || {}).id }], ['gov:update', { id: 'TUR', patch: { delegation: { profiles: [ids.sy], groups: [] } } }]]) {
        const r = await c.op(kind, payload);
        assert.equal(r.ok, false, `${kind} reddedilir`);
        assert.equal(LEAK.exec(JSON.stringify(r)), null, kind);
        assert.match(r.errorEn, /Crisis Staff|Observers cannot/, `${kind}: ret nedeni icerik tasimaz`);
      }
      const z = await c.op('item:create', { item: { type: 'marker', layerId, title: 'x', geometry: pt(30, 30) }, unitType: tank('YENITUR'), count: 10 });
      assert.equal(LEAK.exec(JSON.stringify(z)), null);
    }

    // REST: delege ne disa aktarma ne kayit noktasi ne arsiv okur
    for (const c of all) {
      for (const url of [`/api/sessions/${sid}/export`, `/api/sessions/${sid}/export?kind=template`, `/api/sessions/${sid}/media`, `/api/sessions/${sid}/media-archive`, `/api/sessions/${sid}/rounds/${(snaps[0] || { id: 'sn_yok' }).id}`, '/api/info', '/api/health', `/api/lookup?code=${code}`, '/api/local-backup', '/api/auth/check']) {
        const r = await http('GET', url, { token: c.token });
        assert.equal(LEAK.exec(r.text), null, url);
        assert.ok(!r.text.includes(state), url);
      }
    }
    // yeniden baglanan izleyicinin tam durumu ve o ana kadarki butun iletiler
    for (const c of [...all]) all.push(await connect(c.token));
    for (const [i, c] of all.entries()) {
      for (const m of c.msgs) {
        const text = JSON.stringify(m, (k, v) => (k === 'remove' ? undefined : v));
        assert.equal(LEAK.exec(text)?.[0], undefined, `izleyici ${i} ${m.event}`);
        assert.ok(!text.includes(state), `izleyici ${i} ${m.event}: gizli devletin kimligi`);
      }
    }
    // masa ise hepsini okur (sinama bos yere gecmesin)
    const again = await connect(token);
    const text = JSON.stringify(again.state);
    for (const k of ['GIZLIPAKET', 'GIZLIDEVLET', 'GIZLITUR', '"crises"', running]) assert.ok(text.includes(k), k);

    // sunucu yeniden acilinca herkes ayni durumu gorur (gecmis dosyasi: test/v41-birlesik-t.test.js)
    const core = ({ session: { rev: _r, savedAt: _s, ...session }, govs, items, countries, profiles }) => ({ session, govs, items, countries, profiles }); // eslint-disable-line no-unused-vars
    const was = [again, ...all.slice(-4)].map((c) => core(c.state));
    for (const x of socks) x.disconnect();
    await srv.close();
    srv = await open();
    base = `http://127.0.0.1:${srv.port}`;
    for (const [i, t] of [token, ...all.slice(-4).map((c) => c.token)].entries()) assert.deepEqual(core((await connect(t)).state), was[i], `yeniden acilis, izleyici ${i}`);
  } finally {
    for (const x of socks) x.disconnect();
    await srv.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
