// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v43 bagimsiz sinama, GERCEK sunucu: gizli ekonominin resmi
// degeri hicbir soket iletisinden ve REST yanitindan gitmez; delege yukleme yapamaz; iki masa; disa aktarma, sablon ve yeniden acilis karti
// degistirmez; butun ulkelerin kurulumunda delege yuku. Sunucu os.tmpdir() altinda, port 0.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { io as ioc } from 'socket.io-client';
import { startServer } from '../../server/index.js';
import { wholeGovs } from '../yardimcilar/gov-tel.js';

const PASS = 'Deneme-1234';
const ALL = Object.keys(JSON.parse(fs.readFileSync(new URL('../../public/data/ulke-verisi.json', import.meta.url), 'utf8')).ulkeler).filter((id) => id !== 'CHI' && id !== 'GIB');
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
// Turkiye'nin gizli ekonomisinden: GSYIH, enflasyon, gelir payi, borc payi ve dis borcun ham degerleri; capalar ve kurulus gunu
const HIDDEN = /1597293229287|34\.881|33\.041|25\.513|188578846655|"anc"|"raised"|"at":"2026-0/;

test('gizli ekonomi, iki masa, disa aktarma, yeniden acilis ve delege yuku', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-v43-canli-'));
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
    c.op = (kind, payload = {}) => new Promise((r) => { sock.emit('op', { kind, ...payload }, r); });
    c.ok = async (kind, payload) => { const r = await c.op(kind, payload); assert.equal(r.ok, true, `${kind}: ${r.errorEn}`); return r.data; };
    sock.once('state', (st) => { c.state = st; resolve(c); });
    sock.once('connect_error', reject);
  });
  const bytes = (x) => Buffer.byteLength(JSON.stringify(x));
  try {
    const made = (await http('POST', '/api/sessions', { body: { name: 'V43', adminUsername: 'masa', adminPassword: PASS } })).json();
    const desk = await connect(made.token);
    const desk2 = await connect(made.token);
    const { ok } = desk;
    const sid = desk.state.session.id;
    await ok('session:update', { patch: { settings: { gameDate: '2026-03-01' } } });
    const people = {};
    for (const [username, role] of [['tr', 'delegate'], ['sy', 'delegate'], ['basin', 'observer']]) {
      people[username] = (await ok('profile:create', { username, displayName: username, role, password: PASS })).profile.id;
    }
    const login = async (username) => connect((await http('POST', '/api/login', { body: { code: made.code, username, password: PASS } })).json().token);
    const [tr, sy, press] = [await login('tr'), await login('sy'), await login('basin')];
    const others = [sy, press];

    // gizli ekonomiyle baslayan kart: gecis, doldurma, tek manset, yenileme, ay sonu, geri al ve ileri al
    await ok('gov:update', { id: 'TUR', patch: { currency: 'TRY', secret: ['econ'], delegation: { profiles: [people.tr], groups: [] }, welfare: { stability: 'low' } } });
    await ok('gov:setup', { list: [{ id: 'TUR', kind: 'real', refresh: true }, { id: 'USA', kind: 'real' }] });
    await sleep(100);
    const was = others.map((c) => c.msgs.length);
    await ok('gov:setup', { list: [{ id: 'TUR', kind: 'real', fill: ['econ.budget'] }] });
    await sleep(100);
    assert.deepEqual(others.map((c) => c.msgs.length), was, 'gizli ekonomiye yazilan oyun degeri duyulmaz');
    await ok('gov:setup', { list: [{ id: 'TUR', kind: 'real', fill: true }] });
    await ok('session:update', { patch: { settings: { gameDate: '2026-04-17' } } });
    await ok('gov:setup', { list: [{ id: 'TUR', kind: 'real', refresh: true }] });
    for (const k of ['undo', 'undo', 'redo', 'redo']) await ok(`history:${k}`);
    // iki masa birbirinin isini ezmez: oteki masanin elle girdigi kasa, bu masanin doldurmasinda kalir
    await desk2.ok('gov:update', { id: 'USA', set: { 'econ.budget': 5e11 } });
    await ok('gov:setup', { list: [{ id: 'USA', kind: 'real', fill: true }] });
    const cardOf = async (id) => (await connect(made.token)).state.govs[id];
    assert.equal((await cardOf('USA')).econ.budget, 5e11);
    assert.ok(!(await cardOf('USA')).real.fill.includes('econ.budget'));

    for (const c of [tr, sy, press]) {
      for (const list of [[{ id: 'EGY', kind: 'real' }], [{ id: 'TUR', kind: 'real', refresh: true }], [{ id: 'TUR', kind: 'real', fill: ['econ.budget'] }]]) {
        const r = await c.op('gov:setup', { list });
        assert.equal(r.ok, false);
        assert.match(r.errorEn, /Crisis Staff|Observers cannot/);
      }
    }
    for (const c of others) {
      for (const url of [`/api/sessions/${sid}/export`, `/api/sessions/${sid}/export?kind=template`, '/api/info', `/api/lookup?code=${made.code}`, '/api/auth/check']) {
        assert.doesNotMatch((await http('GET', url, { token: c.token })).text, HIDDEN, url);
      }
    }
    for (const c of [...others]) others.push(await connect(c.token));
    for (const c of others) for (const m of c.msgs) if (m.event === 'state' || m.event === 'patch') assert.equal(HIDDEN.exec(JSON.stringify((m.data.govs || {}).upsert ? m.data.govs.upsert.filter((g) => g.id === 'TUR') : (m.data.govs || {}).TUR || '')), null, m.event);
    const seen = (await connect(sy.token)).state.govs.TUR;
    assert.ok(seen.real.f['welfare.stability'] && !seen.econ && !Object.keys(seen.real.f).some((k) => /^econ|^base|^loans|^debt/.test(k)));
    assert.ok((await connect(tr.token)).state.govs.TUR.real.f['econ.gdp'], 'delegasyon kendi kaynagini okur');

    // butun ulkeler tek islemde; delegeye giden ileti ve tam durum
    const t0 = Date.now();
    await ok('gov:setup', { list: ALL.filter((id) => id !== 'TUR' && id !== 'USA').map((id) => ({ id, kind: 'real' })) });
    const ms = Date.now() - t0;
    await sleep(300);
    const patch = bytes(sy.msgs.at(-1).data);
    const full = (await connect(sy.token)).state;
    if (process.env.OLCUM) console.log(`kurulum ${ms} ms, delege yamasi ${(patch / 1024).toFixed(0)} KB, tam durum ${(bytes(full) / 1024).toFixed(0)} KB, kaynak kaydi ${(bytes(Object.values(full.govs).map((g) => g.real)) / 1024).toFixed(0)} KB`);
    assert.equal(Object.keys(full.govs).length, ALL.length);
    assert.ok(patch < 3.5 * 1024 * 1024, `delege yamasi ${patch}`);

    // disa aktarma, yeni komiteye alma, sablon; sunucu yeniden acilinca ayni kartlar
    const bare = (govs) => JSON.stringify(Object.fromEntries(Object.entries(govs).map(([k, { updatedAt: _u, delegation: _d, ...g }]) => [k, g]))); // eslint-disable-line no-unused-vars
    const mine = (await connect(made.token)).state.govs;
    const doc = (await http('GET', `/api/sessions/${sid}/export`, { token: made.token })).json();
    const back = await http('POST', '/api/sessions/import', { body: { project: doc } });
    assert.equal(back.status, 201, back.text.slice(0, 300));
    const entry = await http('POST', '/api/login', { body: { code: back.json().code, username: 'masa', password: PASS } });
    assert.equal(bare((await connect(entry.json().token)).state.govs), bare(mine), 'yedekten donen kartlar ayni');
    for (const x of socks) x.disconnect();
    await srv.close();
    srv = await open();
    base = `http://127.0.0.1:${srv.port}`;
    assert.equal(bare((await connect(made.token)).state.govs), bare(mine), 'yeniden acilis');
  } finally {
    for (const x of socks) x.disconnect();
    await srv.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
