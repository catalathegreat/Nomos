// 22 Kasim 2026 karari, duzeltme 1. gecis (docs/denetim/kod-soket-2026-11-22/duzeltme.md). Kurgusal Model BM kriz
// haritasi; zararsiz egitim yazilimi. Canli sunucular os.tmpdir() altinda, 127.0.0.1 port 0'da acilir; gercek komite
// verisine dokunulmaz.
//   S-1  ayni adresin butun komitelerdeki toplamina yigin butcesinden turetilen yuksek tavan (yalniz o adres, scope ipTotal)
//   S-2  komite acma siniri IPv6'da /64 agini tek sayar (IPv4'te adresin kendisi)
//   S-4 / R-5  acilis katmani metni ret kapsamina gore (ip icin "sekmeleri kapatin" demez)
//   R-1  kod alanlari harf aralarinda satir sonu ya da bosluk olan 8 karakterli kodu kesmez
//   R-2  ust cubuk kod yongasi 1600 px altinda yalniz kodu gosterir ("Kod" etiketi gizli); esikler korunur
//   R-3  kod yazilirken 4, 5 ve 7 karakterde "bulunamadi" sorgusu yapilmaz
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { io as ioc } from 'socket.io-client';
import { registerHooks } from 'node:module';
import { startServer } from '../../server/index.js';
import {
  socketLimitError, socketCapsFromEnv, ipTotalCapFor, heapBudgetBytes, SOCKET_BYTES_ESTIMATE, SOCKETS_PER_IP,
} from '../../server/realtime.js';
import { CREATE_PER_HOUR } from '../../server/routes.js';
import { JOIN_CODE_INPUT_MAX, joinCodeLookupWanted, JOIN_CODE_LENGTH, LEGACY_JOIN_CODE_LENGTH } from '../../shared/schema.js';
import { mainAll } from '../yardimcilar/main-kaynak.js';

const ROOT = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const src = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const until = async (fn, ms = 5000, step = 20) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return true;
    await sleep(step);
  }
  return false;
};
const ADMIN_PW = 'gizli-sifre-1';
const MB = 1024 * 1024;

// opts.trustProxy: sunucu TRUST_PROXY ile acilir (yalniz acilista okunur); istek ve soketler { ip } ile X-Forwarded-For tasir
async function withServer({ trustProxy, ...opts }, fn) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-ksd-'));
  const prevProxy = process.env.TRUST_PROXY;
  if (trustProxy) process.env.TRUST_PROXY = trustProxy;
  let srv;
  try {
    srv = await startServer({ port: 0, host: '127.0.0.1', dataDir, quiet: true, backupIntervalMs: 0, mediaSweepMs: 0, ...opts });
  } finally {
    if (prevProxy === undefined) delete process.env.TRUST_PROXY;
    else process.env.TRUST_PROXY = prevProxy;
  }
  const base = `http://127.0.0.1:${srv.port}`;
  const socks = [];
  const api = {
    srv,
    async http(method, url, body, { ip } = {}) {
      const headers = { 'Content-Type': 'application/json' };
      if (ip) headers['X-Forwarded-For'] = ip;
      const res = await fetch(base + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
      return { status: res.status, data: await res.json().catch(() => null) };
    },
    connect(token, { ip } = {}) {
      return new Promise((resolve, reject) => {
        const sock = ioc(base, {
          auth: { token }, query: { zt: token }, transports: ['websocket'], reconnection: false, forceNew: true,
          ...(ip ? { extraHeaders: { 'X-Forwarded-For': ip } } : {}),
        });
        const c = { sock };
        sock.once('state', () => resolve(c));
        sock.once('connect_error', (e) => { sock.close(); reject(e); });
        socks.push(sock);
      });
    },
    refused(token, o) { return api.connect(token, o).then((c) => { c.sock.disconnect(); return null; }, (e) => e); },
    async committee(name, o) {
      const r = await api.http('POST', '/api/sessions', { name, adminUsername: 'masa', adminPassword: ADMIN_PW }, o);
      assert.equal(r.status, 201, JSON.stringify(r.data));
      return r.data;
    },
  };
  try {
    await fn(api);
  } finally {
    for (const so of socks) so.disconnect();
    await srv.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

// ================================================================ S-1: ayni adresin butun komitelerdeki toplami

test('S-1: ayni adresin butun komitelerdeki toplami tavanda durur (ipTotal); baska adres ayni komitelere baglanir; soket kapaninca yer acilir', async () => {
  await withServer({ trustProxy: 'loopback', socketCaps: { perToken: 6, perProfile: 120, perIp: 2, perIpTotal: 5 } }, async (api) => {
    const ip = '203.0.113.7';
    const cs = [];
    for (let i = 0; i < 3; i++) cs.push(await api.committee(`Komite ${i + 1}`, { ip }));
    const open = [];
    open.push(await api.connect(cs[0].token, { ip }), await api.connect(cs[0].token, { ip }));
    open.push(await api.connect(cs[1].token, { ip }), await api.connect(cs[1].token, { ip }));
    open.push(await api.connect(cs[2].token, { ip }));
    // 3. komitenin kendi tavani (2) dolmadi ama adresin toplami (5) doldu
    const err = await api.refused(cs[2].token, { ip });
    assert.ok(err, '6. soket reddedildi');
    assert.equal(err.data.code, 'socketLimit');
    assert.equal(err.data.scope, 'ipTotal');
    assert.equal(err.data.max, 5);
    assert.equal(/auth/i.test(err.message), false);
    const counts = api.srv.realtime.socketCounts();
    assert.equal(counts[`a:${ip}`], 5, 'adres toplami sayaci');
    assert.equal(counts[`i:${cs[2].sessionId}|${ip}`], 1, 'komite ve ag sayaci ayri');
    // Baska bir adres ayni komitelere kendi sayaciyla baglanir: tavan yalniz o adresi durdurur
    const other = await api.connect(cs[2].token, { ip: '198.51.100.20' });
    assert.ok(other.sock.connected);
    // Bir soket kapaninca adresin toplaminda yer acilir
    open[0].sock.disconnect();
    assert.ok(await until(() => api.srv.realtime.socketCounts()[`a:${ip}`] === 4), 'adres toplami birakildi');
    const again = await api.connect(cs[2].token, { ip });
    assert.ok(again.sock.connected);
  });
});

test('S-1: IPv6 adres toplami /64 agini tek sayar; baska /64 ayri sayilir', async () => {
  await withServer({ trustProxy: 'loopback', socketCaps: { perToken: 6, perProfile: 120, perIp: 300, perIpTotal: 3 } }, async (api) => {
    const c = await api.committee('IPv6 komitesi');
    await api.connect(c.token, { ip: '2001:db8:1:2::1' });
    await api.connect(c.token, { ip: '2001:db8:1:2::2' });
    await api.connect(c.token, { ip: '2001:db8:1:2:abcd::9' });
    const err = await api.refused(c.token, { ip: '2001:db8:1:2::77' });
    assert.equal(err && err.data.scope, 'ipTotal', 'ayni /64 icindeki yeni adres de toplama sayilir');
    const ok = await api.connect(c.token, { ip: '2001:db8:1:3::1' });
    assert.ok(ok.sock.connected, 'baska /64 baglanir');
  });
});

test('S-1: varsayilan adres toplami yigin butcesinden turer, mesru cok komiteli okulu (20 komite x 300) karsilar; ortam degiskeniyle ayarlanir', () => {
  assert.equal(SOCKET_BYTES_ESTIMATE, 15 * 1024);
  // Butcenin dortte biri / 15 KB
  assert.equal(ipTotalCapFor(512 * MB), Math.floor((512 * MB) / 4 / (15 * 1024)));
  assert.equal(ipTotalCapFor(512 * MB), 8738, 'Fly (512 MB eski nesil)');
  assert.equal(ipTotalCapFor(768 * MB), 13107, 'Docker (768 MB eski nesil)');
  for (const mb of [512, 768]) {
    assert.ok(ipTotalCapFor(mb * MB) >= CREATE_PER_HOUR * SOCKETS_PER_IP, `${mb} MB: 20 komite x 300 sigar`);
    // Iki adres birlikte doldursa bile tahmini bellek eski nesil tavaninin yarisinda kalir
    assert.ok(2 * ipTotalCapFor(mb * MB) * SOCKET_BYTES_ESTIMATE <= (mb * MB) / 2);
  }
  // Cok kucuk yiginda bile en az bir komitenin tavani kadar
  assert.equal(ipTotalCapFor(1 * MB), SOCKETS_PER_IP);
  // Yigin butcesi: NODE_OPTIONS ya da execArgv'deki --max-old-space-size, yoksa V8 yigin tavani
  assert.equal(heapBudgetBytes({ execArgv: [], nodeOptions: '--max-old-space-size=512', heapLimit: 4096 * MB }), 512 * MB);
  assert.equal(heapBudgetBytes({ execArgv: ['--max_old_space_size=768'], nodeOptions: '', heapLimit: 4096 * MB }), 768 * MB);
  assert.equal(heapBudgetBytes({ execArgv: [], nodeOptions: '--trace-warnings', heapLimit: 2048 * MB }), 2048 * MB);
  assert.equal(heapBudgetBytes({ execArgv: [], nodeOptions: '--max-old-space-size=9000', heapLimit: 2048 * MB }), 2048 * MB, 'V8 tavanindan buyuk olamaz');
  assert.equal(socketCapsFromEnv({ NOMOS_SOCKETS_PER_IP_TOTAL: '9000' }).perIpTotal, 9000);
  assert.equal(socketCapsFromEnv({}).perIpTotal, ipTotalCapFor(heapBudgetBytes()));
  assert.equal(socketCapsFromEnv({ NOMOS_SOCKETS_PER_IP_TOTAL: 'abc' }).perIpTotal, ipTotalCapFor(heapBudgetBytes()));
});

test('S-1: ipTotal ret metni iki dilli, "bu agdan butun komitelere" anlaminda; "auth" tasimaz', () => {
  const e = socketLimitError('ipTotal', 8738);
  assert.equal(e.data.code, 'socketLimit');
  assert.equal(e.data.scope, 'ipTotal');
  assert.match(e.data.error, /ağdan/);
  assert.match(e.data.error, /bütün komitelere/);
  assert.match(e.data.error, /8738/);
  assert.match(e.data.errorEn, /network/);
  assert.match(e.data.errorEn, /all committees/);
  assert.equal(/auth/i.test(e.message), false);
});

// ================================================================ S-2: komite acma siniri IPv6 /64

test('S-2: komite acma siniri ayni /64 icindeki farkli IPv6 adreslerini tek ag sayar; baska /64 ve IPv4 etkilenmez', async () => {
  await withServer({ trustProxy: 'loopback', limits: { createPerHour: 3 } }, async (api) => {
    const body = { name: 'V6', adminUsername: 'masa', adminPassword: ADMIN_PW };
    const st = [];
    for (const ip of ['2001:db8:1:2::1', '2001:db8:1:2::2', '2001:db8:1:2:ffff::3']) st.push((await api.http('POST', '/api/sessions', body, { ip })).status);
    assert.deepEqual(st, [201, 201, 201]);
    const same64 = await api.http('POST', '/api/sessions', body, { ip: '2001:db8:1:2::99' });
    assert.equal(same64.status, 429, 'ayni /64 icindeki yeni adres sinira takilir');
    const imp = await api.http('POST', '/api/sessions/import', {}, { ip: '2001:db8:1:2::100' });
    assert.equal(imp.status, 429, 'ice aktarma da ayni sinirda');
    assert.equal((await api.http('POST', '/api/sessions', body, { ip: '2001:db8:1:3::1' })).status, 201, 'baska /64');
    assert.equal((await api.http('POST', '/api/sessions', body, { ip: '203.0.113.9' })).status, 201, 'IPv4');
    assert.equal((await api.http('POST', '/api/sessions', body, { ip: '::ffff:203.0.113.9' })).status, 201, 'IPv4-esli ayni adres');
  });
});

// ================================================================ istemci: acilis metni, kod alani, sorgu

async function clientApi() {
  const memory = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } }; };
  if (!globalThis.window) globalThis.window = globalThis;
  if (!globalThis.localStorage) globalThis.localStorage = memory();
  if (!globalThis.sessionStorage) globalThis.sessionStorage = memory();
  globalThis.localStorage.setItem('nomos.lang', 'tr');
  const [api, store, i18n] = await Promise.all([import('../../public/js/api.js'), import('../../public/js/store.js'), import('../../shared/i18n.js')]);
  return { api, store: store.store, i18n };
}

function fakeSocket() {
  const handlers = {};
  return {
    connected: false,
    on(ev, fn) { (handlers[ev] = handlers[ev] || []).push(fn); return this; },
    once(ev, fn) { return this.on(ev, fn); },
    emit() {},
    connect() {},
    disconnect() {},
    close() {},
    removeAllListeners() {},
    fire(ev, ...args) { for (const fn of handlers[ev] || []) fn(...args); },
  };
}

test('S-4 / R-5: acilis katmani metni ret kapsamina gore; ip ve ipTotal "sekmeleri kapatin" demez, token metni aynen kalir', async () => {
  const { api, store, i18n } = await clientApi();
  i18n.setLang('tr', { reload: false });
  const token = api.socketLimitBootText('token');
  assert.equal(token, 'Bu girişle çok fazla pencere açık. Fazla sekmeleri kapatın; bu sekme kendiliğinden yeniden bağlanacak.');
  assert.equal(api.socketLimitBootText(undefined), token, 'kapsam bilinmiyorsa eski metin');
  const ip = api.socketLimitBootText('ip');
  assert.match(ip, /Bu komitede bu ağdan/);
  assert.equal(/sekme(leri)? kapat/i.test(ip), false);
  const total = api.socketLimitBootText('ipTotal');
  assert.match(total, /bütün komitelere/);
  assert.equal(/sekme(leri)? kapat/i.test(total), false);
  const profile = api.socketLimitBootText('profile');
  assert.match(profile, /Bu hesapla/);
  assert.equal(new Set([token, ip, total, profile]).size, 4);
  i18n.setLang('en', { reload: false });
  assert.equal(api.socketLimitBootText('token'), 'Too many windows are open with this sign-in. Close the extra tabs; this tab will reconnect by itself.');
  assert.match(api.socketLimitBootText('ip'), /in this committee from this network/);
  assert.match(api.socketLimitBootText('ipTotal'), /all committees/);
  i18n.setLang('tr', { reload: false });

  // api.js reddin kapsamini store'da saklar; baglaninca ve yeni baglantida temizlenir
  let sock = null;
  globalThis.io = () => { sock = fakeSocket(); return sock; };
  api.connectSocket('jeton-kapsam');
  sock.fire('connect_error', Object.assign(new Error('Too many'), { data: { code: 'socketLimit', scope: 'ip', max: 300, error: 'x', errorEn: 'x', retryMs: 15000 } }));
  assert.equal(store.socketLimited, true);
  assert.equal(store.socketLimitScope, 'ip');
  sock.fire('connect');
  assert.equal(store.socketLimitScope, '', 'baglaninca kapsam iner');
  sock.fire('connect_error', Object.assign(new Error('Too many'), { data: { code: 'socketLimit', scope: 'ipTotal', retryMs: 15000 } }));
  assert.equal(store.socketLimitScope, 'ipTotal');
  api.connectSocket('jeton-yeni');
  assert.equal(store.socketLimitScope, '', 'yeni baglanti temiz baslar');
  api.disconnectSocket();
  delete globalThis.io;

  // main.js acilis katmani metni store'daki kapsami kullanir
  const main = src('public/js/main-app.js');
  const start = main.slice(main.indexOf('function startConnection('), main.indexOf("bootUnsubs.push(store.on('change'"));
  assert.match(start, /const limitedText = \(\) => socketLimitBootText\(store\.socketLimitScope\);/);
});

// Chromium yapistirirken satir sonlarini bosluga cevirip metni maxlength'e gore keser; harf disi karakterler ancak sonra
// silinir. En kotu durum: her harf arasinda "\r\n", ikisi de birer bosluk.
function pasteLikeChromium(text, maxlength) {
  return text.replace(/\r|\n/g, ' ').slice(0, maxlength).toUpperCase().replace(/[^A-Z0-9]/g, '');
}

test('R-1: kod alanlari harf aralarinda satir sonu ya da bosluk olan 8 karakterli kodu kesmez; iki alan da ayni sinirla', () => {
  assert.ok(JOIN_CODE_INPUT_MAX >= JOIN_CODE_LENGTH * 3, 'her harf arasinda iki karakterlik ayirici sigar');
  const code = 'WREX9CB7';
  for (const pasted of [code.split('').join('\r\n'), code.split('').join('\n'), code.split('').join(' '), ` ${code.split('').join('  ')} `, code.slice(0, 4) + '-' + code.slice(4)]) {
    assert.equal(pasteLikeChromium(pasted, JOIN_CODE_INPUT_MAX), code, JSON.stringify(pasted));
  }
  assert.equal(pasteLikeChromium('K7P2QX'.split('').join('\r\n'), JOIN_CODE_INPUT_MAX), 'K7P2QX', 'eski kod');
  // Eski sinir (12) bu kodu 6 karaktere indiriyordu
  assert.equal(pasteLikeChromium(code.split('').join('\r\n'), 12).length < 8, true);
  const main = mainAll(src); // v19: iki alan main-landing.js'te; sayim ve "12 kalmadi" butun bolme dosyalarinda
  const inputs = [...main.matchAll(/el\('input\.input\.mono\.code-input', \{\n?\s*([^}]*)\}/g)].map((m) => m[1]);
  assert.equal(inputs.length, 2, 'giris ve arsivden geri getirme alanlari');
  for (const attrs of inputs) {
    assert.match(attrs, /maxlength: JOIN_CODE_INPUT_MAX/);
    assert.match(attrs, /placeholder: 'K7P2QXM4'/);
  }
  assert.equal(/maxlength: 12\b/.test(main), false);
});

test('R-3: kod yazilirken sorgu yalniz 6 ve 8+ karakterde; 4, 5 ve 7 karakterde "bulunamadi" ipucu cikmaz', () => {
  assert.equal(LEGACY_JOIN_CODE_LENGTH, 6);
  const want = (n) => joinCodeLookupWanted('A'.repeat(n));
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 12].map(want), [false, false, false, false, false, false, true, false, true, true, true]);
  assert.equal(joinCodeLookupWanted(''), false);
  assert.equal(joinCodeLookupWanted(null), false);
  const main = src('public/js/main-landing.js');
  const look = main.slice(main.indexOf('const doLookup = ui.debounce('), main.indexOf("code.addEventListener('input'"));
  assert.match(look, /if \(!joinCodeLookupWanted\(c\)\) \{ lookup\.textContent = ''; lookup\.className = 'hint lookup'; return; \}/);
  assert.equal(/c\.length < 4/.test(look), false);
});

// ================================================================ R-2: ust cubuk kod yongasi

test('R-2 (SPEC-v36 6.6): kod yongasi ust cubuktan kalkti; kod Davet et penceresinde ve kopyalanir; "Gozuyle bak" 1320 px altinda gizlenir', () => {
  const css = src('public/css/shell.css');
  assert.doesNotMatch(css, /\.tb-code\b/);
  assert.match(css, /@media \(max-width: 1320px\) \{\n\s*\.viewas-idle-label \{ display: none; \}/);
  const main = src('public/js/main-topbar.js');
  assert.doesNotMatch(main, /tb-code/);
  // davet penceresi kodu buyuk yazar ve yalniz kodu kopyalayan dugmesi vardir; davet dugmesinin adi kodu soyler
  const inv = main.slice(main.indexOf('async function openInvite('));
  assert.match(inv, /el\('div\.code-big'/);
  assert.match(inv, /dataset: \{ field: 'invite\.copyCode' \}, onclick: copyCode,/);
  assert.match(main, /const copyCode = async \(\) => \{\r?\n\s+const ok = await copyText\(code\);/);
  assert.match(main, /type: 'button', onclick: openInvite, title: tip, 'aria-label': tip,/);
});
