// 22 Kasim 2026 karari: haritaya baglanti siniri komite ve ag ciftine baglanir (G-3) ve yeni komitelerin katilim kodu
// 8 karakterdir (R-3). Kurgusal Model BM kriz haritasi; zararsiz egitim yazilimi. Eski 6 karakterli kodlar aynen calisir.
// Canli sunucular os.tmpdir() altinda, 127.0.0.1 port 0'da acilir; gercek komite verisine dokunulmaz.
// Rapor: docs/denetim/kod-soket-2026-11-22/uygulama.md
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { io as ioc } from 'socket.io-client';
import { registerHooks } from 'node:module';
import { startServer } from '../../server/index.js';
import { socketLimitError, SOCKETS_PER_IP, socketCapsFromEnv } from '../../server/realtime.js';
import { joinCode, JOIN_CODE_LENGTH, JOIN_CODE_ALPHABET } from '../../shared/schema.js';
import { qrDecode } from '../yardimcilar/qr-cozucu.js';

const ROOT = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = (p) => fs.mkdtempSync(path.join(os.tmpdir(), `nomos-ks-${p}-`));
const until = async (fn, ms = 5000, step = 20) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return true;
    await sleep(step);
  }
  return false;
};
const CODE8 = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$/;
const ADMIN_PW = 'gizli-sifre-1';

// Sunucu ac; kapatilinca veri klasoru silinmez (yeniden acma testi icin), cagiran siler
async function openServer(dataDir, opts = {}) {
  const srv = await startServer({ port: 0, host: '127.0.0.1', dataDir, quiet: true, backupIntervalMs: 0, mediaSweepMs: 0, ...opts });
  const base = `http://127.0.0.1:${srv.port}`;
  const socks = [];
  const api = {
    srv,
    base,
    async http(method, url, body, headers = {}) {
      const res = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
      return { status: res.status, data: await res.json().catch(() => null) };
    },
    connect(token) {
      return new Promise((resolve, reject) => {
        const sock = ioc(base, { auth: { token }, query: { zt: token }, transports: ['websocket'], reconnection: false, forceNew: true });
        const c = { sock };
        c.op = (kind, payload = {}) => new Promise((r) => sock.emit('op', { kind, ...payload }, r));
        c.opOk = async (kind, payload) => {
          const r = await c.op(kind, payload);
          assert.equal(r.ok, true, `${kind}: ${r.error} / ${r.errorEn}`);
          return r.data;
        };
        sock.once('state', (st) => { c.state = st; resolve(c); });
        sock.once('connect_error', (e) => { sock.close(); reject(e); });
        socks.push(sock);
      });
    },
    refused(token) { return api.connect(token).then((c) => { c.sock.disconnect(); return null; }, (e) => e); },
    async committee(name = 'Kod Soket') {
      const r = await api.http('POST', '/api/sessions', { name, adminUsername: 'masa', adminPassword: ADMIN_PW });
      assert.equal(r.status, 201, JSON.stringify(r.data));
      return r.data;
    },
    async login(code, username, password) {
      const r = await api.http('POST', '/api/login', { code, username, password });
      assert.equal(r.status, 200, JSON.stringify(r.data));
      return r.data;
    },
    async close() {
      for (const so of socks) so.disconnect();
      await srv.close();
    },
  };
  return api;
}

async function withServer(opts, fn) {
  const dataDir = tmp('srv');
  const api = await openServer(dataDir, opts);
  try {
    await fn(api, dataDir);
  } finally {
    await api.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

// ================================================================ G-3: IP tavani komite ve ag ciftine bagli

test('G-3: A komitesinde ayni adresten IP tavani dolunca ayni adresten B komitesine dogru jetonla soket BAGLANIR', async () => {
  await withServer({ socketCaps: { perToken: 6, perProfile: 120, perIp: 4 } }, async (api) => {
    const a = await api.committee('A komitesi');
    const b = await api.committee('B komitesi');
    const aSocks = [];
    for (let i = 0; i < 4; i++) aSocks.push(await api.connect(a.token));
    // A'nin tavani dolu: ayni komitede 5. soket reddedilir
    const full = await api.refused(a.token);
    assert.ok(full, 'A komitesinde 5. soket reddedildi');
    assert.equal(full.data.code, 'socketLimit');
    assert.equal(full.data.scope, 'ip');
    // B komitesi ayni adresten etkilenmez
    const bSock = await api.connect(b.token);
    assert.ok(bSock.state && bSock.state.session, 'B komitesine baglandi');
    const counts = api.srv.realtime.socketCounts();
    assert.equal(counts[`i:${a.sessionId}|127.0.0.1`], 4, 'A komitesinin adres sayaci');
    assert.equal(counts[`i:${b.sessionId}|127.0.0.1`], 1, 'B komitesinin adres sayaci ayri');
    assert.equal(Object.keys(counts).some((k) => k === 'i:127.0.0.1'), false, 'sunucu geneli adres anahtari yok');
  });
});

test('G-3: ayni komitede tavan yine calisir (perIp+1. soket socketLimit ip); soket kapaninca yer acilir ve anahtar silinir', async () => {
  await withServer({ socketCaps: { perToken: 6, perProfile: 120, perIp: 4 } }, async (api) => {
    const a = await api.committee();
    const A = await api.connect(a.token);
    await A.opOk('profile:create', { username: 'dela', password: 'pw-dela', role: 'delegate', canEdit: false });
    const tk = (await api.login(a.code, 'dela', 'pw-dela')).token;
    const d = [await api.connect(tk), await api.connect(tk), await api.connect(tk)];
    // Kriz Masasi 1 + delege 3 = 4: ayni komitenin baska profili de ayni adres tavanina sayilir
    const err = await api.refused(tk);
    assert.equal(err && err.data.scope, 'ip');
    assert.equal(err.data.max, 4);
    for (const x of [...d, A]) x.sock.disconnect();
    assert.ok(await until(() => !Object.keys(api.srv.realtime.socketCounts()).some((k) => k.startsWith(`i:${a.sessionId}|`))), 'komite adres anahtari birakildi');
    const again = await api.connect(tk);
    assert.ok(again.state);
  });
});

// Duzeltme 1. gecis (S-1): adresin butun komitelerdeki toplamina yalniz yigin butcesinden turetilen yuksek tavan var
// (varsayilan binlerce); burada 6 soket onun cok altinda. Adres toplami test/kod-soket-duzeltme.test.js'te.
test('G-3: sunucu geneline ortak dusuk tavan yok: tavani 2 olan uc komiteden ayni adresle 6 soket acilir', async () => {
  await withServer({ socketCaps: { perToken: 6, perProfile: 120, perIp: 2 } }, async (api) => {
    const open = [];
    for (let i = 0; i < 3; i++) {
      const c = await api.committee(`Komite ${i + 1}`);
      open.push(await api.connect(c.token), await api.connect(c.token));
      assert.equal((await api.refused(c.token))?.data.scope, 'ip', `komite ${i + 1} kendi tavaninda durur`);
    }
    assert.equal(open.length, 6);
    assert.ok(open.every((x) => x.sock.connected));
  });
});

test('G-3: ip ret metni iki dilli, "bu komitede bu agdan" anlaminda; "auth" tasimaz; ortam degiskeni ayni adla okunur', () => {
  const e = socketLimitError('ip', 300);
  assert.equal(e.data.code, 'socketLimit');
  assert.equal(e.data.scope, 'ip');
  assert.match(e.data.error, /komitede/);
  assert.match(e.data.error, /ağdan/);
  assert.match(e.data.error, /300/);
  assert.match(e.data.errorEn, /committee/);
  assert.match(e.data.errorEn, /network/);
  assert.equal(/auth/i.test(e.message), false);
  assert.equal(SOCKETS_PER_IP, 300);
  assert.equal(socketCapsFromEnv({ NOMOS_SOCKETS_PER_IP: '40' }).perIp, 40);
});

// ================================================================ R-3: yeni komitelerde 8 karakterli kod

test('R-3: joinCode 8 karakter, yalniz karisik olmayan 32 harfli alfabe (0/O/1/I yok)', () => {
  assert.equal(JOIN_CODE_LENGTH, 8);
  assert.equal(JOIN_CODE_ALPHABET, 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789');
  assert.equal(JOIN_CODE_ALPHABET.length, 32);
  const seen = new Set();
  for (let i = 0; i < 5000; i++) {
    const c = joinCode();
    assert.match(c, CODE8);
    seen.add(c);
  }
  assert.ok(seen.size > 4990, 'tekrar neredeyse yok');
});

test('R-3: yeni komite REST yanitinda ve lookup/giriste 8 karakterli kodla calisir; kucuk harf ve bosluk kabul edilir', async () => {
  await withServer({}, async (api) => {
    const c = await api.committee();
    assert.match(c.code, CODE8);
    const lk = await api.http('GET', `/api/lookup?code=${encodeURIComponent(` ${c.code.toLowerCase()} `)}`);
    assert.equal(lk.status, 200);
    assert.equal(lk.data.sessionId, c.sessionId);
    const li = await api.login(c.code.toLowerCase(), 'masa', ADMIN_PW);
    assert.equal(li.code, c.code);
    // 8 karakterin 6 karakterlik on eki baska bir kod sayilmaz
    const pre = await api.http('GET', `/api/lookup?code=${c.code.slice(0, 6)}`);
    assert.equal(pre.status, 404);
  });
});

test('R-3: eski 6 karakterli kodlu kayitli komite: lookup, giris, soket, arsivleme ve arsivden geri getirme ayni kodla calisir', async () => {
  const dataDir = tmp('eski');
  try {
    let api = await openServer(dataDir);
    const c = await api.committee('Eski komite');
    const A = await api.connect(c.token);
    await A.opOk('profile:create', { username: 'dela', password: 'pw-dela', role: 'delegate', canEdit: false });
    await sleep(50);
    await api.close();
    // Diskteki dosyayi eski bicime getir: 6 karakterli kod (22 Kasim oncesi uretilmis komite)
    const sdir = path.join(dataDir, 'sessions');
    const file = path.join(sdir, `${c.sessionId}.json`);
    assert.ok(fs.existsSync(file), 'oturum dosyasi sessions/ altinda');
    const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
    doc.code = 'K7P2QX';
    fs.writeFileSync(file, JSON.stringify(doc));
    for (const f of fs.readdirSync(sdir)) if (f.startsWith(`${c.sessionId}.json.`)) fs.rmSync(path.join(sdir, f), { force: true });

    api = await openServer(dataDir);
    try {
      for (const q of ['K7P2QX', 'k7p2qx', ' K7P2QX ']) {
        const lk = await api.http('GET', `/api/lookup?code=${encodeURIComponent(q)}`);
        assert.equal(lk.status, 200, q);
        assert.equal(lk.data.sessionId, c.sessionId);
      }
      const del = await api.login('K7P2QX', 'dela', 'pw-dela');
      assert.equal(del.code, 'K7P2QX', 'kod yenilenmedi');
      const D = await api.connect(del.token);
      assert.equal(D.state.session.code, 'K7P2QX');
      const adm = await api.login('k7p2qx', 'masa', ADMIN_PW);
      const M = await api.connect(adm.token);
      await M.opOk('session:archive');
      assert.ok(await until(() => api.srv.db.get(c.sessionId) === null), 'arsivlendi');
      const gone = await api.http('GET', '/api/lookup?code=K7P2QX');
      assert.equal(gone.status, 404, 'arsivdeki komite lookup ile bulunmaz');
      const back = await api.http('POST', '/api/sessions/unarchive', { code: 'k7p2qx', username: 'masa', password: ADMIN_PW });
      assert.equal(back.status, 200, JSON.stringify(back.data));
      assert.equal(back.data.code, 'K7P2QX', 'arsivden donen komite eski kodunu korur');
      const lk2 = await api.http('GET', '/api/lookup?code=K7P2QX');
      assert.equal(lk2.status, 200);
      assert.equal((await api.login('K7P2QX', 'dela', 'pw-dela')).sessionId, c.sessionId);
      // Ayni sunucuda yeni komite 8 karakter alir; eski ve yeni kod yan yana calisir
      const n = await api.committee('Yeni komite');
      assert.match(n.code, CODE8);
      assert.equal((await api.http('GET', `/api/lookup?code=${n.code}`)).status, 200);
    } finally {
      await api.close();
    }
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

// ================================================================ R-3: davet QR'i 8 karakterli kodu tasir

test('R-3: davet QR metni 8 karakterli kodu tasir, QR geri okununca ayni adres; eski 6 karakterli kod da tasinir', async () => {
  const { inviteQrText, qrMarkup } = await import('../../public/js/invite-qr-core.js');
  const { qrEncodeBest } = await import('../../shared/qr.js');
  const code = 'K7P2QXM4';
  const bases = ['http://192.168.1.23:3000', 'http://192.168.100.200:3000', 'https://xxxx-xxxx-xxxx.trycloudflare.com', 'https://harita.ornek.com'];
  for (const base of bases) {
    const url = inviteQrText(base, code);
    assert.equal(url, `${base}/?code=${code}`);
    assert.match(url, /\/\?code=[A-Z0-9]{8}$/);
    const qr = qrEncodeBest(url);
    assert.ok(qr, base);
    const out = qrDecode(qr.modules, qr.size);
    assert.equal(out.ok, true, `${base}: ${out.reason}`);
    assert.equal(out.text, url);
    assert.ok(qrMarkup(url).startsWith('<svg'), 'davet penceresi QR cizer');
  }
  assert.equal(inviteQrText('http://h:3000', 'K7P2QX'), 'http://h:3000/?code=K7P2QX');
});
