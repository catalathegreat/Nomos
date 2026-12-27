// Nomos: kurgusal Model BM kriz haritasi. SPEC-v17 6 (kol D): cevrimdisi altlik anahtarlari ve oturum ayari, GERCEK
// sunucu ve soketlerle. Zararsiz bir egitim ve oyun yazilimi. Sunucu degismedi: normalizeSettings offline-dark ve
// offline-light'i kabul eder; Kriz Masasinin "Oturum varsayılanı yap"i delegenin soketine ve yeni baglantinin tam
// durumuna gider, proje dosyasinda korunur. Gecersiz anahtar carto-dark'a duser. Delege ayari yazamaz (degismeyen
// yetki kurali, iki dilli genel hata). Delegeye yeni bir sey gitmez: aldigi ayar Kriz Masasinin aldigiyla ayni.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { io as ioc } from 'socket.io-client';
import { startServer } from '../../server/index.js';
import { SOCKET_TOKEN_PARAM } from '../../server/realtime.js';
import { bariyer } from '../yardimcilar/bekle.js';

const netFetch = globalThis.fetch;
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-v17-altlik-'));
const ADMIN_PW = 'gizli-sifre-17d';
const ADMIN_ERR = 'Bu işlem yalnız Kriz Masası (admin) içindir';

async function withServer(fn) {
  const dataDir = tmp();
  const srv = await startServer({ port: 0, host: '127.0.0.1', quiet: true, backupIntervalMs: 0, mediaSweepMs: 0, dataDir });
  const base = `http://127.0.0.1:${srv.port}`;
  const socks = [];
  const api = {
    srv,
    async http(method, url, body, { token } = {}) {
      const h = { Accept: 'application/json' };
      if (body !== undefined) h['Content-Type'] = 'application/json';
      if (token) h.Authorization = `Bearer ${token}`;
      const res = await netFetch(base + url, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
      const text = await res.text();
      let data = null;
      try { data = JSON.parse(text); } catch { data = null; }
      return { status: res.status, data };
    },
    connect(token) {
      return new Promise((resolve, reject) => {
        const sock = ioc(base, { auth: { token }, query: { [SOCKET_TOKEN_PARAM]: token }, transports: ['websocket'], reconnection: false, forceNew: true });
        socks.push(sock);
        const c = { sock, msgs: [] };
        sock.onAny((event, data) => c.msgs.push({ event, data }));
        c.op = (kind, payload = {}) => new Promise((r) => sock.emit('op', { kind, ...payload }, r));
        c.state = () => [...c.msgs].reverse().find((m) => m.event === 'state')?.data;
        // son bilinen oturum ayari: tam durum ya da sonraki yamalar
        c.settings = () => {
          let s = null;
          for (const m of c.msgs) {
            if (m.event === 'state' && m.data.session) s = m.data.session.settings;
            if (m.event === 'patch' && m.data.session && m.data.session.settings) s = m.data.session.settings;
          }
          return s;
        };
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
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

test('gercek sunucu: offline-dark ve offline-light oturum varsayilani olur, delegeye ayni deger gider, proje dosyasinda korunur', async () => {
  await withServer(async (api) => {
    const created = (await api.http('POST', '/api/sessions', { name: 'Altlık', adminUsername: 'masa', adminPassword: ADMIN_PW })).data;
    const A = await api.connect(created.token);
    const r0 = await A.op('profile:create', { username: 'lubnan', password: 'pw-lubnan', role: 'delegate' });
    assert.equal(r0.ok, true);
    const tD = (await api.http('POST', '/api/login', { code: created.code, username: 'lubnan', password: 'pw-lubnan' })).data.token;
    const D = await api.connect(tD);
    assert.equal(D.settings().baseLayer, 'carto-dark', 'sunucu varsayilani');

    for (const key of ['offline-dark', 'offline-light']) {
      const s = A.settings();
      const r = await A.op('session:update', { patch: { settings: { ...s, baseLayer: key } } });
      assert.equal(r.ok, true, `${key}: ${r.error}`);
      await bariyer(D);
      assert.equal(D.settings().baseLayer, key, 'delegenin soketine gitti');
      assert.equal(A.settings().baseLayer, key);
      assert.equal(api.srv.db.get(created.sessionId).settings.baseLayer, key, 'kalici');
    }
    // yeni baglanan delegenin tam durumu
    const D2 = await api.connect(tD);
    assert.equal(D2.state().session.settings.baseLayer, 'offline-light');
    // delege ile Kriz Masasi ayni altlik ayarini gorur; delegeye fazladan anahtar gitmez
    assert.deepEqual(Object.keys(D2.state().session.settings).sort(), Object.keys(A.settings()).sort());

    // gecersiz anahtar (buyuk harf) carto-dark'a duser
    const bad = await A.op('session:update', { patch: { settings: { ...A.settings(), baseLayer: 'Offline-Dark' } } });
    assert.equal(bad.ok, true);
    await bariyer(D);
    assert.equal(D.settings().baseLayer, 'carto-dark');

    // proje dosyasi: disa aktar, ice aktar; anahtar korunur
    const ok = await A.op('session:update', { patch: { settings: { ...A.settings(), baseLayer: 'offline-dark' } } });
    assert.equal(ok.ok, true);
    const ex = await api.http('GET', `/api/sessions/${created.sessionId}/export`, undefined, { token: created.token });
    assert.equal(ex.status, 200);
    assert.equal(ex.data.settings.baseLayer, 'offline-dark');
    const im = await api.http('POST', '/api/sessions/import', { project: ex.data });
    assert.equal(im.status, 201);
    assert.equal(api.srv.db.get(im.data.sessionId).settings.baseLayer, 'offline-dark');
  });
});

test('gercek sunucu: delege oturum ayarini yazamaz (cevrimdisi anahtarla da); iki dilli genel hata, ayar degismez', async () => {
  await withServer(async (api) => {
    const created = (await api.http('POST', '/api/sessions', { name: 'Altlık 2', adminUsername: 'masa', adminPassword: ADMIN_PW })).data;
    const A = await api.connect(created.token);
    await A.op('profile:create', { username: 'israil', password: 'pw-israil', role: 'delegate' });
    await A.op('profile:create', { username: 'basin', password: 'pw-basin', role: 'observer' });
    const login = async (u) => (await api.http('POST', '/api/login', { code: created.code, username: u, password: `pw-${u}` })).data.token;
    for (const u of ['israil', 'basin']) {
      const C = await api.connect(await login(u));
      const before = api.srv.db.get(created.sessionId).settings.baseLayer;
      const r = await C.op('session:update', { patch: { settings: { ...C.settings(), baseLayer: 'offline-dark' } } });
      assert.notEqual(r.ok, true);
      assert.equal(r.error, ADMIN_ERR);
      assert.equal(typeof r.errorEn, 'string');
      assert.ok(r.errorEn.length > 0);
      assert.equal(api.srv.db.get(created.sessionId).settings.baseLayer, before);
    }
  });
});
