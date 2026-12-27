// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). v43 ve v44'un dort kolu birlikte, GERCEK sunucu: gizli birlik, gizli
// devlet, masaya acik anlasma, hatirlatma ve varis, uygulanmamis rapor, gidis, kaynak kaydi ve numarali ad hicbir delegenin ve gozlemcinin
// soketine, REST yanitina ve islem yanitina girmez (docs/denetim/v44-2026-12-17/birlesik-etkilesim-gizlilik.md). Butun sayilar kurgudur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { io as ioc } from 'socket.io-client';
import { startServer } from '../../server/index.js';
import { applyOp, OP_KINDS } from '../../server/ops.js';
import { buildFullState } from '../../server/realtime.js';
import { filterStateFor } from '../../shared/visibility.js';
import { bariyer } from '../yardimcilar/bekle.js';
import { land } from '../yardimcilar/v44-savas-ortak.js';
import { wholeGovs } from '../yardimcilar/gov-tel.js';

const PASS = 'Deneme-1234';
const PUB = { mode: 'public' };
const ADM = { mode: 'admin' };
const pt = (x, y) => ({ type: 'Point', coordinates: [x, y] });
// Delegeye giden hicbir metinde olmayacak adlar ve alanlar
const LEAK = /GIZLI|"(track|siege|cover|retreat|agenda|free|prepared|battles|model|shocks|factionId|forces|unitTypes|relationsMap|cutOff|ammo|crises|delegation|visibility)"/;
const near = (text, re) => { const m = re.exec(text); return m ? text.slice(Math.max(0, m.index - 100), m.index + 100) : undefined; };

async function open(dataDir) {
  const srv = await startServer({ port: 0, host: '127.0.0.1', dataDir, quiet: true, backupIntervalMs: 0, mediaSweepMs: 0, war: land() });
  const url = `http://127.0.0.1:${srv.port}`;
  const socks = [];
  const post = async (u, body) => (await fetch(url + u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
  const get = async (u, token) => { const res = await fetch(url + u, { headers: token ? { Authorization: `Bearer ${token}` } : {} }); return { status: res.status, text: await res.text() }; };
  const connect = (token) => new Promise((resolve, reject) => {
    const sock = ioc(url, { auth: { token, tab: `sekmeAnahtari_${socks.length}abcdefgh` }, query: { zt: token }, transports: ['websocket'], reconnection: false, forceNew: true });
    socks.push(sock);
    const c = { sock, token, frames: [], govs: {}, items: {}, session: null };
    const put = (into, list, key) => { for (const x of Array.isArray(list) ? list : Object.values(list || {})) into[x[key]] = x; };
    const whole = wholeGovs(); // parca kart yamasi birlesir (SPEC-v46 O1)
    sock.onAny((event, raw) => {
      c.frames.push(`${event} ${JSON.stringify(raw)}`);
      const data = whole(event, raw);
      if (event === 'state') { c.govs = {}; c.items = {}; put(c.govs, data.govs, 'id'); put(c.items, data.items, 'id'); c.session = data.session; }
      if (event !== 'patch') return;
      for (const k of ['govs', 'items']) { put(c[k], data[k] && data[k].upsert, 'id'); for (const id of (data[k] && data[k].remove) || []) delete c[k][id]; }
      if (data.session) c.session = { ...c.session, ...data.session };
    });
    c.op = (kind, payload = {}) => new Promise((r) => { sock.emit('op', { kind, ...payload }, r); });
    c.ok = async (kind, payload) => { const r = await c.op(kind, payload); assert.equal(r.ok, true, `${kind}: ${r.errorEn}`); return r.data; };
    sock.once('state', () => resolve(c));
    sock.once('connect_error', reject);
  });
  return { srv, post, get, connect, close: async () => { for (const x of socks) x.close(); await srv.close(); } };
}

// Gizli ve acik seylerle dolu komite. Doner: { A (masa), ids, viewers: { tr, sy, basin }, secret: gizli kimlikler }
async function fill(net) {
  const made = await net.post('/api/sessions', { name: 'Birlesik', adminUsername: 'masa', adminPassword: PASS });
  const A = await net.connect(made.token);
  const sid = made.sessionId;
  const login = async (username) => net.connect((await net.post('/api/login', { code: made.code, username, password: PASS })).token);
  const id = {};
  for (const [u, role] of [['tr', 'delegate'], ['sy', 'delegate'], ['basin', 'observer']]) id[u] = (await A.ok('profile:create', { username: u, displayName: u, role, password: PASS })).profile.id;
  await A.ok('session:update', { patch: { settings: { gameDate: '2026-01-10' } } });
  const layerId = (await A.ok('layer:create', { layer: { name: 'Harita', visibility: PUB } })).layer.id;
  const typeId = (await A.ok('unitType:create', { unitType: { name: 'Piyade', category: 'infantry' } })).unitType.id;
  const party = async (name, country, user) => {
    const f = (await A.ok('faction:create', { faction: { name } })).faction.id;
    await A.ok('faction:update', { id: f, patch: { country, parties: { profiles: [id[user]], groups: [] } } });
    return f;
  };
  id.fa = await party('GIZLIORDU Kuzey', 'TUR', 'tr');
  id.fb = await party('GIZLIORDU Guney', 'SYR', 'sy');
  await A.ok('faction:relation', { a: id.fa, b: id.fb, relation: 'hostile' });
  await A.ok('gov:setup', { list: [{ id: 'TUR', kind: 'real', fill: true, party: id.fa }, { id: 'SYR', kind: 'middle', size: 'm', party: id.fb }, { id: 'DEU', kind: 'real' }] });
  await A.ok('gov:update', { id: 'TUR', patch: { secret: ['econ', 'ledger'] } });
  const mark = async (x, at, n, more = {}) => (await A.ok('item:create', { item: { type: 'marker', layerId, title: x, geometry: pt(...at), forces: [{ typeId, count: n }], visibility: PUB, ...more } })).item.id;
  id.a = await mark('GIZLIORDU Kuzey Tank 1', [35, 39], 9000, { factionId: id.fa, cover: { name: 'Tank', party: 'GIZLIORDU Kuzey', f: id.fa } });
  id.b = await mark('Acik birlik', [35.01, 39], 1500, { factionId: id.fb });
  id.dark = await mark('GIZLIBIRLIK', [36, 38], 400, { factionId: id.fb, visibility: ADM });
  id.state = (await A.ok('item:create', { item: { type: 'polygon', kind: 'state', layerId, title: 'GIZLIDEVLET', visibility: ADM, geometry: { type: 'Polygon', coordinates: [[[37, 36], [38, 36], [38, 37], [37, 36]]] } } })).item.id;
  await A.ok('gov:setup', { list: [{ id: id.state, kind: 'fragile', size: 's' }] });
  await A.ok('gov:tie', { a: id.state, b: 'SYR', type: 'trade', on: true });
  await A.ok('session:balance', { patch: { siegeDrain: 1, repairDays: 10 } });
  await A.ok('item:update', { id: id.b, patch: { cutOff: true } });
  const pact = async (more) => (await A.ok('pact:sign', { type: 'resolution', sides: [], visibility: PUB, ...more })).pact.id;
  id.open = await pact({ type: 'ceasefire', sides: ['TUR', 'SYR'], text: 'Acik ateskes', end: '2026-04-01' });
  id.desk = await pact({ text: 'GIZLIANLASMA masa', visibility: ADM });
  id.withState = await pact({ type: 'trade', sides: [id.state, 'TUR'], text: 'GIZLIANLASMA devlet' });
  id.onlyTr = await pact({ text: 'YALNIZTR', visibility: { mode: 'custom', allowedProfiles: [id.tr], allowedGroups: [] } });
  id.note = (await A.ok('agenda:add', { date: '2026-01-20', text: 'GIZLIIS' })).entry.id;
  id.march = (await A.ok('agenda:add', { date: '2026-02-01', itemId: id.b, to: { lng: 36, lat: 38.5 } })).entry.id;
  await A.ok('prepared:save', { title: 'GIZLIPAKET', text: 'GIZLIHABER', visibility: PUB, source: 'leak' });
  await A.ok('gov:crisis', { start: [{ kind: 'oil', size: 1, targets: [] }] });
  const tr = await login('tr');
  const sy = await login('sy');
  const basin = await login('basin');
  return { made, sid, A, id, login, viewers: { tr, sy, basin } };
}
const hidden = (id, who) => [id.dark, id.state, id.desk, id.withState, id.note, id.march, ...(who === 'tr' ? [] : [id.onlyTr])];

// Izleyicinin aldigi her cerceve ve biriken aynasi
async function check(net, g, label) {
  const s = net.srv.db.get(g.sid);
  for (const [name, c] of Object.entries(g.viewers)) {
    await bariyer(c);
    const at = `${label} ${name}`;
    for (const f of c.frames) {
      // taraf adi yalniz gorulen anlasmanin icinde gider (kol-a1 "Bilinen sinirlar")
      const text = f.replace(/\{"n":"[^"]*","e":"[^"]*"\}/g, '{}').replace(/"remove":\[[^\]]*\]/g, '""');
      assert.equal(near(text, LEAK), undefined, at);
      for (const x of hidden(g.id, name)) assert.equal(near(text, new RegExp(x)), undefined, `${at}: ${x}`);
      if (name !== 'tr') assert.equal(near(text, /YALNIZTR/), undefined, at);
    }
    const want = JSON.parse(JSON.stringify(filterStateFor(buildFullState(s), s.profiles.find((p) => p.id === g.id[name]))));
    for (const k of ['govs', 'items']) {
      const full = Object.fromEntries((Array.isArray(want[k]) ? want[k] : Object.values(want[k] || {})).map((x) => [x.id, x]));
      assert.deepEqual(Object.keys(c[k]).sort(), Object.keys(full).sort(), `${at}: ${k}`);
      for (const x of Object.keys(full)) assert.deepEqual(c[k][x], full[x], `${at}: ${k} ${x}`);
    }
    assert.deepEqual(c.session.settings, want.session.settings, `${at}: ayarlar`);
    c.frames = [];
    if (name === 'tr') { assert.ok(c.govs.TUR.real.f['econ.gdp'], 'kendi delegasyonu kaynagi gorur'); continue; }
    if (c.govs.TUR) {
      for (const k of Object.keys((c.govs.TUR.real || {}).f || {})) assert.ok(/^(welfare|health|edu|society|politics|\w+)\./.test(k) && !k.startsWith('econ.'), `${at}: ${k}`);
      assert.equal(c.govs.TUR.econ, undefined, at);
    }
  }
}

test('gizlilik: iki delege ve gozlemci, butun islemler, soket ve REST', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-v44-birlesik-'));
  let net = await open(dataDir);
  try {
    const g = await fill(net);
    const { A, id, sid, viewers } = g;
    await check(net, g, 'ilk');
    const seen = (c) => (c.session.settings.pacts || []).map((p) => p.text).sort();
    assert.deepEqual(seen(viewers.tr), ['Acik ateskes', 'YALNIZTR']);
    for (const c of [viewers.sy, viewers.basin]) assert.deepEqual(seen(c), ['Acik ateskes']);

    // uygulanmamis rapor, sonra cekilmeli uygulama; tarih (gidis, kusatma, olay), anlasma, varis, geri al
    const rep = (await A.ok('battle:simulate', { sideA: [id.a], sideB: [id.b], rounds: 12, seed: 5, force: true })).battle;
    assert.ok(rep.retreat && rep.retreat.moves.length, 'cekilme onerisi var');
    await check(net, g, 'rapor');
    for (const c of Object.values(viewers)) assert.ok(c.frames.every((f) => !f.includes(rep.id)));
    const steps = [
      ['battle:apply', { id: rep.id, retreat: true }], ['session:update', { patch: { settings: { gameDate: '2026-03-05' } } }], ['pact:end', { id: id.open }],
      ['item:repair', { ids: [id.a, id.b] }, true], ['agenda:move', { id: id.march }], ['gov:setup', { list: [{ id: 'SYR', kind: 'real', refresh: true }] }, true],
      ['history:undo'], ['history:undo'], ['history:undo'], ['history:undo'], ['history:redo'], ['history:redo'], ['gov:update', { id: 'SYR', patch: { secret: ['welfare'] } }],
      ['pact:update', { id: id.open, visibility: ADM, text: 'GIZLIANLASMA oldu' }], ['item:delete', { id: id.state }], ['history:undo'], ['profile:update', { id: id.sy, patch: { displayName: 'Suriye' } }],
      ['faction:update', { id: id.fb, patch: { parties: { profiles: [], groups: [] } } }], ['snapshot:create', { name: 'GIZLIKAYIT' }],
    ];
    for (const [kind, p, may] of steps) { const r = await A.op(kind, p); assert.ok(r.ok || may, `${kind}: ${r.errorEn}`); await check(net, g, kind); }
    const round = net.srv.db.get(sid).snapshots.at(-1).id;
    await A.ok('pact:delete', { id: id.desk });
    await A.ok('snapshot:restore', { id: round });
    await check(net, g, 'kayit noktasi');

    // REST: her uc, her izleyici. Gizli ve olmayan kimligin yaniti ayni
    const urls = [`/api/sessions/${sid}/export`, `/api/sessions/${sid}/template?dates=1`, `/api/sessions/${sid}/rounds/${round}`, `/api/sessions/${sid}/chronicle?scope=all`,
      `/api/sessions/${sid}/chronicle?scope=public`, `/api/sessions/${sid}/chronicle?scope=public&lang=en`, `/api/sessions/${sid}/media`, `/api/sessions/${sid}/media-archive`, '/api/local-backup', '/api/info', '/api/auth/check',
      `/api/lookup?code=${g.made.code}`, ...['TUR', 'SYR', 'DEU', id.state, 'i_yok1234567', 'FRA'].map((o) => `/api/sessions/${sid}/gov-track/${o}`)];
    for (const [name, c] of [...Object.entries(viewers), ['yabanci', { token: '' }]]) {
      const got = new Map();
      for (const u of urls) {
        const r = await net.get(u, c.token);
        got.set(u, r);
        assert.equal(near(r.text, u.includes('gov-track') ? /GIZLI/ : LEAK), undefined, `${name} ${u}`);
        for (const x of hidden(id, name)) assert.equal(r.text.includes(x), false, `${name} ${u} ${x}`);
      }
      const track = (o) => got.get(`/api/sessions/${sid}/gov-track/${o}`);
      assert.deepEqual(track(id.state), track('i_yok1234567'), `${name}: gizli devlet ile olmayan devlet ayni yanit`);
      for (const u of urls.slice(0, 4)) assert.ok([401, 403].includes(got.get(u).status), `${name} ${u} ${got.get(u).status}`);
      if (name === 'sy' || name === 'basin') for (const row of JSON.parse(track('TUR').text).track.slice(1)) assert.equal(row.split(',').slice(1).join(''), '', 'gizli ekonominin gidisi');
      if (name === 'tr') assert.ok(JSON.parse(track('TUR').text).track.every((x) => !x.includes('|')));
    }

    // Delegenin her islem denemesi: yanitta gizli bilgi yok, gizli kimlik ile olmayan kimlik ayni yaniti verir, komite degismez
    const was = JSON.stringify(net.srv.db.get(sid).items);
    const payload = (kind, x, pa) => ({ id: kind.startsWith('pact') || kind.startsWith('agenda') ? pa : x, ids: [x], itemId: x, code: 'TUR', patch: { title: 'x' }, sides: [x], from: x, into: 'TUR', list: [{ id: x, kind: 'real' }], sideA: [x], sideB: [x], shooters: [x], target: x, commandId: x, a: x, b: 'TUR' });
    const plain = (who, kind, x, pa) => { // soketin cagirdigi ayni islev; yanlis istek sikligi siniri araya girmesin
      const s = JSON.parse(JSON.stringify(net.srv.db.get(sid)));
      const before = JSON.stringify(s);
      try { const r = applyOp(s, { ...s.profiles.find((p) => p.id === id[who]), ...(who === 'sy' ? { canEdit: true } : {}) }, { kind, ...payload(kind, x, pa) }, {}); return { ok: true, data: r.data }; } catch (e) {
        assert.ok(e.expose, `${kind}: ${e.stack}`);
        assert.equal(JSON.stringify(s), before, kind);
        return { ok: false, error: e.message };
      }
    };
    for (const [who, kind] of ['basin', 'sy'].flatMap((w) => OP_KINDS.map((k) => [w, k]))) {
      const [real, none] = [plain(who, kind, id.dark, id.desk), plain(who, kind, 'i_yok1234567', 'pa_yok1234567')];
      assert.equal(near(JSON.stringify(real), /GIZLI/), undefined, kind);
      assert.deepEqual([real.ok, real.error], [none.ok, none.error], `${kind}: gizli oge ile olmayan oge ayirt ediliyor`);
      if (/^(pact|agenda|battle|item:re|gov:|session:|history|unit|intel)/.test(kind)) assert.equal(real.ok, false, kind);
    }
    for (const [kind, p] of [['pact:delete', { id: id.open }], ['agenda:move', { id: id.march }], ['battle:apply', { id: rep.id, retreat: true }], ['item:repair', { ids: [id.b] }], ['gov:setup', { list: [{ id: 'SYR', kind: 'real', refresh: true }] }], ['history:undo', {}]]) {
      const r = await viewers.sy.op(kind, p);
      assert.equal(r.ok, false, kind);
      assert.equal(near(JSON.stringify(r), LEAK), undefined, kind);
    }
    assert.equal(JSON.stringify(net.srv.db.get(sid).items), was);

    // yeniden acilis: ayni kayit, ayni gorunumler
    const before = JSON.stringify(net.srv.db.get(sid).settings);
    await net.close();
    net = await open(dataDir);
    g.A = await net.connect(g.made.token);
    for (const k of Object.keys(viewers)) g.viewers[k] = await net.connect(viewers[k].token);
    assert.equal(JSON.stringify(net.srv.db.get(sid).settings), before);
    await check(net, g, 'yeniden acilis');
  } finally {
    await net.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
