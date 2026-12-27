// Giris siniri kaldirildi (kullanici karari, 21 Kasim 2026): yanlis sifre, yanlis kullanici adi, yanlis kod ve /lookup
// 404'u hicbir sayaca yazilmaz; hicbir kimse yanlis deneme yaparak baska birinin girisini engelleyemez ya da
// reddettiremez. Kalanlar: dakikadaki basarili giris tavani (yalniz dogru sifreyi sayar), sayac tutmayan dogrulama
// kuyrugu (en cok K esli scrypt; once aglar (IPv4 adresi, IPv6 /48), sonra alt aglar ve hesaplar arasinda adil sira;
// (adres, hesap) ve ag tavaninda 503, ceza penceresi yok) ve bilgi amacli gunluk satirlari. Raporlar: docs/denetim/giris-siniri-2026-11-21/
// uygulama.md ve duzeltme.md
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { io as ioc } from 'socket.io-client';
import { startServer } from '../../server/index.js';
import { createVerifyQueue } from '../../server/auth.js';
import * as auth from '../../server/auth.js';
import {
  VERIFY_PARALLEL, VERIFY_QUEUE_PER_KEY, VERIFY_QUEUE_TOTAL, VERIFY_BUSY_RETRY_SEC, LOGIN_WARN_ATTEMPTS,
} from '../../server/routes.js';
import * as routes from '../../server/routes.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const countBy = (list) => list.reduce((m, r) => { m[r.status] = (m[r.status] || 0) + 1; return m; }, {});

// opts.trustProxy: sunucu TRUST_PROXY ile acilir (yalniz acilista okunur); istekler { ip } ile X-Forwarded-For tasir
async function withServer({ trustProxy, ...opts }, fn) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-giris-'));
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
    base,
    async http(method, url, body, { signal, ip } = {}) {
      const headers = { 'Content-Type': 'application/json' };
      if (ip) headers['X-Forwarded-For'] = ip;
      const res = await fetch(base + url, {
        method, signal, headers, body: body === undefined ? undefined : JSON.stringify(body),
      });
      return { status: res.status, headers: res.headers, data: await res.json().catch(() => null) };
    },
    login(code, username, password, o) { return api.http('POST', '/api/login', { code, username, password }, o); },
    connect(token) {
      return new Promise((resolve, reject) => {
        const sock = ioc(base, { auth: { token }, query: { zt: token }, transports: ['websocket'], reconnection: false, forceNew: true });
        const c = { sock };
        c.opOk = async (kind, payload = {}) => {
          const r = await new Promise((done) => sock.emit('op', { kind, ...payload }, done));
          assert.equal(r.ok, true, `${kind}: ${r.error} / ${r.errorEn}`);
          return r.data;
        };
        sock.once('state', () => resolve(c));
        sock.once('connect_error', (e) => { sock.close(); reject(e); });
        socks.push(sock);
      });
    },
    // Komite + iki taraf profili: dela / pw-dela, delb / pw-delb
    async committee() {
      const created = await api.http('POST', '/api/sessions', { name: 'Giriş', adminUsername: 'masa', adminPassword: 'gizli-sifre-1' });
      assert.equal(created.status, 201);
      const A = await api.connect(created.data.token);
      await A.opOk('profile:create', { username: 'dela', password: 'pw-dela', role: 'delegate', canEdit: false });
      await A.opOk('profile:create', { username: 'delb', password: 'pw-delb', role: 'delegate', canEdit: false });
      return { ...created.data, A };
    },
    // Kuyrukta en az n bekleyen olana dek (en cok 10 sn)
    async waitQueued(n) {
      const until = Date.now() + 10000;
      while (srv.loginQueue.stats().waiting < n) {
        if (Date.now() > until) throw new Error(`kuyrukta ${n} bekleyen olmadi: ${JSON.stringify(srv.loginQueue.stats())}`);
        await sleep(5);
      }
    },
  };
  try {
    await fn(api);
  } finally {
    for (const s of socks) s.disconnect();
    await srv.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

// ---------------------------------------------------------------- sabitler

test('giris-siniri: eski deneme sinirlarinin disa aktarimi yok; kuyruk sabitleri disa acik ve makul', () => {
  assert.equal('LOGIN_IP_MAX' in routes, false);
  assert.equal('LOGIN_ACCOUNT_MAX' in routes, false);
  assert.ok(VERIFY_PARALLEL >= 1 && VERIFY_PARALLEL <= 8, String(VERIFY_PARALLEL)); // SPEC-v47 D4: 110 delege ayni anda, 4 idi
  assert.equal(VERIFY_PARALLEL, Math.max(1, Math.min(8, os.availableParallelism() - 1)));
  assert.equal(VERIFY_QUEUE_PER_KEY, 1024); // 14 Ara 2026: ayni salondan 100+ delege ayni taraf girisiyle
  assert.equal(VERIFY_QUEUE_TOTAL, 5000);
  assert.equal(routes.VERIFY_QUEUE_PER_IP, 1024);
  assert.equal(routes.LOGIN_WARN_COMMITTEE, 200);
  assert.equal(routes.LOGIN_WARN_SERVER, 1000);
  assert.equal(VERIFY_BUSY_RETRY_SEC, 2);
  assert.equal(LOGIN_WARN_ATTEMPTS, 50);
});

// ---------------------------------------------------------------- yanlis deneme kimseyi kilitlemez

test('giris-siniri: bir hesaba 150 yanlis sifre (sirali + eszamanli) sonra dogru sifre 200; hic 429 yok', async () => {
  await withServer({}, async (api) => {
    const c = await api.committee();
    const all = [];
    for (let i = 0; i < 50; i++) all.push(await api.login(c.code, 'dela', `yanlis-${i}`));
    for (let b = 0; b < 2; b++) {
      all.push(...await Promise.all(Array.from({ length: 50 }, (_, i) => api.login(c.code, 'dela', `es-${b}-${i}`))));
    }
    assert.deepEqual(countBy(all), { 401: 150 });
    const ok = await api.login(c.code, 'dela', 'pw-dela');
    assert.equal(ok.status, 200, JSON.stringify(ok.data));
    assert.ok(ok.data.token);
  });
});

test('giris-siniri: ayni IP\'den 300 yanlis deneme (farkli kullanici adlari ve yanlis kodlar) sonra baska hesaba dogru giris 200', async () => {
  await withServer({}, async (api) => {
    const c = await api.committee();
    const all = [];
    for (let b = 0; b < 3; b++) {
      all.push(...await Promise.all(Array.from({ length: 100 }, (_, i) => (i % 2
        ? api.login(c.code, `kimse${b}_${i}`, 'x12345')
        : api.login(`ZZ${b}${String(i).padStart(3, '0')}`, 'dela', 'pw-dela')))));
    }
    assert.deepEqual(countBy(all), { 401: 300 });
    assert.equal((await api.login(c.code, 'delb', 'pw-delb')).status, 200);
    assert.equal((await api.login(c.code, 'dela', 'pw-dela')).status, 200);
  });
});

test('giris-siniri: /api/lookup 200 yanlis kod (404) sonra lookup ve giris 200; lookup hic 429 donmez', async () => {
  await withServer({}, async (api) => {
    const c = await api.committee();
    const all = [];
    for (let b = 0; b < 4; b++) {
      all.push(...await Promise.all(Array.from({ length: 50 }, (_, i) => api.http('GET', `/api/lookup?code=Q${b}${String(i).padStart(4, '0')}`))));
    }
    assert.deepEqual(countBy(all), { 404: 200 });
    assert.ok(all.every((r) => r.data.error && r.data.errorEn));
    const look = await api.http('GET', `/api/lookup?code=${c.code}`);
    assert.equal(look.status, 200);
    assert.equal((await api.login(c.code, 'dela', 'pw-dela')).status, 200);
  });
});

// ---------------------------------------------------------------- basarili giris tavani yalniz dogru sifreyi sayar

test('giris-siniri: suren yanlis denemeler basarili giris tavanini doldurmaz; limit+1. basarili giris yine 429', async () => {
  await withServer({ limits: { loginOkPerMinute: 3, verifyParallel: 1 } }, async (api) => {
    const c = await api.committee();
    const wrong = Promise.all(Array.from({ length: 12 }, (_, i) => api.login(c.code, 'dela', `yanlis${i}`)));
    await api.waitQueued(6);
    const first = await api.login(c.code, 'dela', 'pw-dela');
    assert.equal(first.status, 200, `suren yanlis denemeler varken: ${JSON.stringify(first.data)}`);
    assert.deepEqual(countBy(await wrong), { 401: 12 });
    assert.equal((await api.login(c.code, 'dela', 'pw-dela')).status, 200);
    assert.equal((await api.login(c.code, 'dela', 'pw-dela')).status, 200);
    const over = await api.login(c.code, 'dela', 'pw-dela');
    assert.equal(over.status, 429);
    assert.ok(over.data.error && over.data.errorEn && over.data.error !== over.data.errorEn);
    assert.ok(Number(over.headers.get('retry-after')) >= 1);
    // tavan dolu iken yanlis sifre yine 401 (sifre bilinmeden tavanin varligi sizmaz, sayilmaz)
    assert.equal((await api.login(c.code, 'dela', 'yanlis')).status, 401);
    // baska hesap etkilenmez
    assert.equal((await api.login(c.code, 'delb', 'pw-delb')).status, 200);
  });
});

// Z1 (dogrulama 4. gecis notu): tavanin anahtari adres + hesap; ayni hesabi paylasan baska agdaki delege, bir agin
// tavani doldurmasindan etkilenmez
test('giris-siniri: basarili giris tavani adres basinadir; bir adreste dolunca ayni hesap baska adresten 200', async () => {
  await withServer({ trustProxy: 'loopback', limits: { loginOkPerMinute: 2 } }, async (api) => {
    const c = await api.committee();
    const A = { ip: '203.0.113.10' };
    assert.equal((await api.login(c.code, 'dela', 'pw-dela', A)).status, 200);
    assert.equal((await api.login(c.code, 'dela', 'pw-dela', A)).status, 200);
    assert.equal((await api.login(c.code, 'dela', 'pw-dela', A)).status, 429);
    const other = await api.login(c.code, 'dela', 'pw-dela', { ip: '198.51.100.20' });
    assert.equal(other.status, 200, `baska adresten ayni hesap: ${JSON.stringify(other.data)}`);
  });
});

// ---------------------------------------------------------------- dogrulama kuyrugu

test('kuyruk (birim): ayni anda en cok K is; bekleyen hesaplar arasinda adil sira; anahtar ve genel tavan; iptal', async () => {
  const q = createVerifyQueue({ parallel: 2, perKey: 3, total: 4 });
  const gates = [];
  const order = [];
  let running = 0;
  let peak = 0;
  const job = (name) => () => new Promise((resolve) => {
    order.push(name);
    running++;
    peak = Math.max(peak, running);
    gates.push(() => { running--; resolve(name); });
  });
  // Bozuk kuyrukta (mutasyon) test asili kalmasin: sonuc 300 ms icinde gelmezse 'bekliyor' sayilir
  const settle = (p) => Promise.race([p.then((v) => ({ v }), (e) => ({ e })), sleep(300).then(() => ({ pending: true }))]);
  const ps = [];
  try {
    for (const n of ['a1', 'a2', 'a3', 'a4', 'a5']) ps.push(q.run('A', job(n)));
    // iki is calisir, uc bekler: tavan yalniz bekleyenleri sayar, altinci istek anahtar tavanini asar
    const busy = await settle(q.run('A', job('a6')));
    assert.equal(busy.e && busy.e.code, 'busy', `anahtar basina bekleyen tavani: ${JSON.stringify(busy)}`);
    ps.push(q.run('B', job('b1')));
    const busyTotal = await settle(q.run('C', job('c1')));
    assert.equal(busyTotal.e && busyTotal.e.code, 'busy', `genel bekleyen tavani: ${JSON.stringify(busyTotal)}`);
    assert.deepEqual(q.stats(), { ...q.stats(), running: 2, waiting: 4 });
    assert.deepEqual(order, ['a1', 'a2']);
    // b1 A'nin uc bekleyenini beklemez: ilk iki bosalan yerden birinde baslar (FIFO'da dorduncu sirada kalirdi)
    gates.shift()();
    await sleep(5);
    gates.shift()();
    await sleep(5);
    assert.ok(order.includes('b1') && order.indexOf('b1') <= 3, order.join(','));
    // iptal: bekleyen is hic baslamaz, 'aborted' ile reddedilir
    const ac = new AbortController();
    const ab = settle(q.run('D', job('d1'), { signal: ac.signal }));
    ac.abort();
    const abr = await ab;
    assert.equal(abr.e && abr.e.code, 'aborted', JSON.stringify(abr));
  } finally {
    const until = Date.now() + 5000;
    while ((gates.length || q.stats().waiting || q.stats().running) && Date.now() < until) {
      if (gates.length) gates.shift()();
      await sleep(5);
    }
  }
  await Promise.all(ps);
  assert.equal(order.includes('d1'), false);
  assert.equal(peak, 2);
  assert.deepEqual([q.stats().running, q.stats().waiting], [0, 0]);
});

test('kuyruk: sunucuda ayni anda en cok verifyParallel dogrulama calisir', async () => {
  await withServer({ limits: { verifyParallel: 2 } }, async (api) => {
    const c = await api.committee();
    const res = await Promise.all(Array.from({ length: 40 }, (_, i) => api.login(c.code, i % 2 ? 'dela' : `kimse${i}`, `yanlis${i}`)));
    assert.deepEqual(countBy(res), { 401: 40 });
    const st = api.srv.loginQueue.stats();
    assert.equal(st.peak, 2, JSON.stringify(st));
    assert.deepEqual([st.running, st.waiting], [0, 0]);
  });
});

test('kuyruk: A hesabina sel varken B hesabinin dogru girisi A\'nin selini beklemez (adil sira)', async () => {
  await withServer({ limits: { verifyParallel: 1 } }, async (api) => {
    const c = await api.committee();
    let aDone = 0;
    const flood = Promise.all(Array.from({ length: 60 }, (_, i) => api.login(c.code, 'dela', `sel${i}`).then((r) => { aDone++; return r; })));
    await api.waitQueued(50);
    const b = await api.login(c.code, 'delb', 'pw-delb');
    const aBefore = aDone;
    assert.equal(b.status, 200);
    assert.deepEqual(countBy(await flood), { 401: 60 });
    // FIFO'da B en az 50 dogrulamayi beklerdi; adil sirada en cok birkac tanesini
    assert.ok(aBefore <= 8, `B'den once biten A denemesi: ${aBefore}`);
  });
});

test('kuyruk: anahtar basina bekleyen tavani asilinca iki dilli 503 + Retry-After; sel bitince ayni istek hemen 200 (ceza yok)', async () => {
  await withServer({ limits: { verifyParallel: 1, verifyQueuePerKey: 4 } }, async (api) => {
    const c = await api.committee();
    const flood = Promise.all(Array.from({ length: 20 }, (_, i) => api.login(c.code, 'dela', `sel${i}`)));
    await api.waitQueued(4);
    // B hesabi A'nin tavanindan etkilenmez
    const b = api.login(c.code, 'delb', 'pw-delb');
    const res = await flood;
    assert.equal((await b).status, 200);
    const cnt = countBy(res);
    assert.ok(cnt[503] >= 10, JSON.stringify(cnt));
    assert.equal(cnt[429], undefined, JSON.stringify(cnt));
    assert.equal((cnt[401] || 0) + cnt[503], 20);
    const busy = res.find((r) => r.status === 503);
    assert.equal(busy.headers.get('retry-after'), '2');
    assert.match(busy.data.error, /Sunucu şu an çok yoğun/);
    assert.match(busy.data.errorEn, /The server is very busy right now/);
    const t0 = Date.now();
    const ok = await api.login(c.code, 'dela', 'pw-dela');
    assert.equal(ok.status, 200);
    assert.ok(Date.now() - t0 < 2000, 'bekletme penceresi yok');
  });
});

test('kuyruk: genel bekleyen tavani asilinca 503; sonra herkes girer', async () => {
  await withServer({ limits: { verifyParallel: 1, verifyQueueTotal: 5 } }, async (api) => {
    const c = await api.committee();
    const res = await Promise.all(Array.from({ length: 30 }, (_, i) => api.login(c.code, `kimse${i}`, 'x12345')));
    const cnt = countBy(res);
    assert.ok(cnt[503] >= 15, JSON.stringify(cnt));
    assert.equal(cnt[429], undefined);
    assert.equal((await api.login(c.code, 'dela', 'pw-dela')).status, 200);
  });
});

test('kuyruk: istemci baglantiyi kapatinca bekleyen dogrulama kuyruktan cikar (scrypt calismaz)', async () => {
  await withServer({ limits: { verifyParallel: 1 } }, async (api) => {
    const c = await api.committee();
    const before = api.srv.loginQueue.stats().started;
    const body = JSON.stringify({ code: c.code, username: 'dela', password: 'yanlis1' });
    const reqs = Array.from({ length: 30 }, () => {
      const r = http.request(`${api.base}/api/login`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
      });
      r.on('error', () => {});
      r.end(body);
      return r;
    });
    try {
      await api.waitQueued(20);
    } finally {
      for (const r of reqs) r.destroy();
    }
    const until = Date.now() + 5000;
    while (api.srv.loginQueue.stats().waiting > 0 || api.srv.loginQueue.stats().running > 0) {
      if (Date.now() > until) break;
      await sleep(5);
    }
    const st = api.srv.loginQueue.stats();
    assert.equal(st.waiting, 0, JSON.stringify(st));
    assert.ok(st.started - before <= 8, `kapanan baglantilarin dogrulamasi calisti: ${st.started - before}`);
    assert.equal((await api.login(c.code, 'dela', 'pw-dela')).status, 200);
  });
});

// ---------------------------------------------------------------- adil sira once adresler arasinda (duzeltme 1. gecis)

test('kuyruk (birim): ipGroup IPv4, IPv4-esli IPv6 ve IPv6 /64 onekini tek grup sayar', () => {
  assert.equal(typeof auth.ipGroup, 'function');
  assert.equal(auth.ipGroup('203.0.113.9'), '203.0.113.9');
  assert.equal(auth.ipGroup('::ffff:203.0.113.9'), '203.0.113.9');
  assert.equal(auth.ipGroup('2001:db8:1:2:aaaa::1'), auth.ipGroup('2001:0db8:0001:0002:ffff:1:2:3'));
  assert.notEqual(auth.ipGroup('2001:db8:1:2::1'), auth.ipGroup('2001:db8:1:3::1'));
  assert.equal(auth.ipGroup('fe80::1%eth0'), auth.ipGroup('fe80::2'));
  assert.equal(auth.ipGroup('::1'), auth.ipGroup('0:0:0:0:0:0:0:1'));
  assert.ok(auth.ipGroup('') && auth.ipGroup(undefined));
});

test('kuyruk (birim): bekleyenler once gruplar (adresler), sonra grup icinde anahtarlar arasinda adil sirayla; grup tavani yalniz o grubu reddeder', async () => {
  const q = createVerifyQueue({ parallel: 1, perKey: 50, perGroup: 6, total: 100 });
  const order = [];
  const gates = [];
  const job = (name) => () => new Promise((resolve) => { order.push(name); gates.push(() => resolve(name)); });
  const settle = (p) => Promise.race([p.then((v) => ({ v }), (e) => ({ e })), sleep(300).then(() => ({ pending: true }))]);
  const ps = [];
  try {
    // X grubu: ilki calisir, alti uydurma anahtar bekler (grup tavani 6); yedincisi yalniz X icin 'busy'
    for (let i = 0; i < 7; i++) ps.push(q.run(`k${i}`, job(`x${i}`), { group: 'X' }));
    const over = await settle(q.run('k99', job('x99'), { group: 'X' }));
    assert.equal(over.e && over.e.code, 'busy', JSON.stringify(over));
    // Y grubunun isi X'in alti bekleyenini beklemez, X'in tavani Y'yi reddetmez
    ps.push(q.run('kurban', job('y0'), { group: 'Y' }));
    assert.deepEqual([q.stats().running, q.stats().waiting, q.stats().groups], [1, 7, 2]);
    for (let i = 0; i < 2; i++) { gates.shift()(); await sleep(5); }
    assert.ok(order.indexOf('y0') >= 1 && order.indexOf('y0') <= 2, order.join(','));
  } finally {
    const until = Date.now() + 5000;
    while ((gates.length || q.stats().waiting || q.stats().running) && Date.now() < until) {
      if (gates.length) gates.shift()();
      await sleep(2);
    }
  }
  await Promise.all(ps);
  assert.deepEqual([q.stats().running, q.stats().waiting, q.stats().groups, q.stats().keys], [0, 0, 0, 0]);
});

test('kuyruk: baska adresten bir hesaba tavan ustu sel varken kurbanin kendi adresinden ayni hesaba dogru girisi 200 (G-1, R-1)', async () => {
  await withServer({ trustProxy: 'loopback', limits: { verifyParallel: 1, verifyQueuePerKey: 4 } }, async (api) => {
    const c = await api.committee();
    const flood = Promise.all(Array.from({ length: 40 }, (_, i) => api.login(c.code, 'dela', `sel${i}`, { ip: '198.51.100.7' })));
    await api.waitQueued(4);
    const v = await api.login(c.code, 'dela', 'pw-dela', { ip: '203.0.113.9' });
    assert.equal(v.status, 200, `kurban: ${v.status} ${JSON.stringify(v.data)}`);
    const cnt = countBy(await flood);
    // saldirganin kendi (adres, hesap) tavani doldu: fazlasi yalniz ona 503
    assert.ok(cnt[503] >= 20, JSON.stringify(cnt));
    assert.equal(cnt[429], undefined, JSON.stringify(cnt));
  });
});

test('kuyruk: tek adresten uydurma ad ve kodlarla (giris + arsiv) sel varken baska adresin dogru girisi seli beklemez, genel tavana takilmaz (G-2, R-2)', async () => {
  await withServer({ trustProxy: 'loopback', limits: { verifyParallel: 1, verifyQueuePerIp: 10, verifyQueueTotal: 40 } }, async (api) => {
    const c = await api.committee();
    let aDone = 0;
    const atk = { ip: '198.51.100.7' };
    const flood = Promise.all(Array.from({ length: 80 }, (_, i) => (i % 3 === 2
      ? api.http('POST', '/api/sessions/unarchive', { code: `ZQ${String(i).padStart(4, '0')}`, username: 'masa', password: 'x12345678' }, atk)
      : api.login(i % 3 ? `ZZ${String(i).padStart(4, '0')}` : c.code, `uydurma${i}`, 'x12345', atk)).then((r) => {
        if (r.status !== 503) aDone++; // dogrulanip donen (503 aninda doner, sayilmaz)
        return r;
      })));
    await api.waitQueued(10);
    const v = await api.login(c.code, 'delb', 'pw-delb', { ip: '203.0.113.9' });
    const before = aDone;
    assert.equal(v.status, 200, `kurban: ${v.status} ${JSON.stringify(v.data)}`);
    // FIFO ya da hesaplar arasi halkada kurban saldirganin bekleyenlerinin hepsini beklerdi; adresler arasi halkada birkacini
    assert.ok(before <= 6, `kurbandan once biten saldirgan istegi: ${before}`);
    const cnt = countBy(await flood);
    assert.ok(cnt[503] >= 40, JSON.stringify(cnt));
    assert.equal(cnt[429], undefined, JSON.stringify(cnt));
    assert.equal((cnt[401] || 0) + cnt[503], 80);
    // ceza yok: sel bitince saldirgan adresi de hemen girer
    assert.equal((await api.login(c.code, 'dela', 'pw-dela', atk)).status, 200);
  });
});

// ---------------------------------------------------------------- genel tavan dolunca yuk en buyuk adrese biner (duzeltme 2. gecis, D-1)

test('kuyruk (birim): genel tavan doluyken yeni grup en cok bekleyeni olan grubun en yeni isini dusurur; esit ya da buyuk grup reddedilir (D-1)', async () => {
  const q = createVerifyQueue({ parallel: 1, perKey: 50, perGroup: 50, total: 6 });
  const order = [];
  const gates = [];
  const job = (name) => () => new Promise((resolve) => { order.push(name); gates.push(() => resolve(name)); });
  const settle = (p) => Promise.race([p.then((v) => ({ v }), (e) => ({ e })), sleep(300).then(() => ({ pending: true }))]);
  const ps = {};
  const add = (name, key, group) => { ps[name] = settle(q.run(key, job(name), { group })); };
  try {
    // X: x0 calisir, x1-x4 bekler; Y: y0, y1 bekler. Genel tavan (6) dolu
    for (let i = 0; i < 5; i++) add(`x${i}`, `kx${i % 2}`, 'X');
    add('y0', 'ky', 'Y');
    add('y1', 'ky', 'Y');
    assert.deepEqual([q.stats().running, q.stats().waiting, q.stats().groups], [1, 6, 2]);
    // Z hic bekleyeni olmayan grup: X'in en yeni isi (x4) dusurulur, z0 kuyruga girer
    add('z0', 'kz', 'Z');
    const x4 = await ps.x4;
    assert.equal(x4.e && x4.e.code, 'busy', `x4: ${JSON.stringify(x4)}`);
    assert.equal(x4.e.scope, 'total');
    assert.deepEqual([q.stats().waiting, q.stats().groups], [6, 3]);
    // X hala en buyuk grup (3): X'ten gelen yeni is reddedilir, X'in bekleyenleri kalir
    add('x5', 'kx9', 'X');
    const x5 = await ps.x5;
    assert.equal(x5.e && x5.e.code, 'busy', `x5: ${JSON.stringify(x5)}`);
    // Y (2) en buyuk gruptan (X, 3) azdir: girer, X'in en yenisi (x3) duser
    add('y2', 'ky', 'Y');
    const x3 = await ps.x3;
    assert.equal(x3.e && x3.e.code, 'busy', `x3: ${JSON.stringify(x3)}`);
    assert.deepEqual([q.stats().waiting, q.stats().groups], [6, 3]);
  } finally {
    const until = Date.now() + 5000;
    while ((gates.length || q.stats().waiting || q.stats().running) && Date.now() < until) {
      if (gates.length) gates.shift()();
      await sleep(2);
    }
  }
  const done = Object.fromEntries(await Promise.all(Object.entries(ps).map(async ([k, p]) => [k, await p])));
  for (const n of ['x0', 'x1', 'x2', 'y0', 'y1', 'y2', 'z0']) assert.equal(done[n].v, n, `${n}: ${JSON.stringify(done[n])}`);
  assert.equal(order.includes('x3') || order.includes('x4') || order.includes('x5'), false, order.join(','));
  assert.deepEqual([q.stats().running, q.stats().waiting, q.stats().groups, q.stats().keys], [0, 0, 0, 0]);
});

test('kuyruk: cok adresli sel genel tavani doldurunca bekleyeni olmayan yedinci adresin dogru girisi 200 (D-1)', async () => {
  await withServer({ trustProxy: 'loopback', limits: { verifyParallel: 1, verifyQueuePerIp: 10, verifyQueueTotal: 40 } }, async (api) => {
    const c = await api.committee();
    const flood = Promise.all(Array.from({ length: 60 }, (_, i) => api.login(c.code, `uydurma${i}`, 'x12345', { ip: `198.51.100.${10 + (i % 6)}` })));
    await api.waitQueued(40);
    const st = api.srv.loginQueue.stats();
    assert.ok(st.groups >= 4, JSON.stringify(st));
    const v = await api.login(c.code, 'delb', 'pw-delb', { ip: '203.0.113.9' });
    assert.equal(v.status, 200, `kurban: ${v.status} ${JSON.stringify(v.data)}`);
    const cnt = countBy(await flood);
    assert.equal(cnt[429], undefined, JSON.stringify(cnt));
    assert.equal((cnt[401] || 0) + (cnt[503] || 0), 60, JSON.stringify(cnt));
    assert.ok(cnt[503] >= 15, JSON.stringify(cnt));
  });
});

// ---------------------------------------------------------------- IPv6 blogu tek pay (duzeltme 3. gecis, D-3)

test('kuyruk (birim): ipGroupPath IPv4 tek duzey; IPv6 /48 > /56 > /64; ipGroup en ince duzeydir (D-3)', () => {
  assert.equal(typeof auth.ipGroupPath, 'function');
  assert.deepEqual(auth.ipGroupPath('203.0.113.9'), ['203.0.113.9']);
  assert.deepEqual(auth.ipGroupPath('::ffff:203.0.113.9'), ['203.0.113.9']);
  assert.deepEqual(auth.ipGroupPath('2001:db8:1:ab12::9'), ['2001:db8:1::/48', '2001:db8:1:ab00::/56', '2001:db8:1:ab12::/64']);
  assert.deepEqual(auth.ipGroupPath('2001:0db8:0001:ab12:ffff:1:2:3'), auth.ipGroupPath('2001:db8:1:ab12::1'));
  // ayni /48 icinde baska /56 ve /64: ust grup ayni, alt duzeyler ayri
  const a = auth.ipGroupPath('2001:db8:77:100::1');
  const b = auth.ipGroupPath('2001:db8:77:2a01::1');
  assert.equal(a[0], b[0]);
  assert.notEqual(a[1], b[1]);
  assert.notEqual(auth.ipGroupPath('2001:db8:77::1')[0], auth.ipGroupPath('2001:db8:78::1')[0]);
  assert.deepEqual(auth.ipGroupPath('fe80::1%eth0'), auth.ipGroupPath('fe80::2'));
  assert.deepEqual(auth.ipGroupPath(''), ['?']);
  for (const ip of ['203.0.113.9', '2001:db8:1:ab12::9', '::1', '']) {
    const p = auth.ipGroupPath(ip);
    assert.equal(auth.ipGroup(ip), p[p.length - 1], ip);
  }
});

test('kuyruk (birim): grup yolu verilince adil sira her duzeyde; grup tavaninda yuk grubun en buyuk alt grubuna biner (D-3)', async () => {
  const q = createVerifyQueue({ parallel: 1, perKey: 50, perGroup: 6, total: 100 });
  const order = [];
  const gates = [];
  const job = (name) => () => new Promise((resolve) => { order.push(name); gates.push(() => resolve(name)); });
  const settle = (p) => Promise.race([p.then((v) => ({ v }), (e) => ({ e })), sleep(300).then(() => ({ pending: true }))]);
  const ps = {};
  const add = (name, key, group) => { ps[name] = settle(q.run(key, job(name), { group })); };
  try {
    // N48 blogunun S1 alt agi (/56): x0 calisir, x1-x6 her biri ayri /64'ten bekler; grup tavani (6) dolu
    for (let i = 0; i < 7; i++) add(`x${i}`, `k${i}`, ['N48', 'S1', `S1-${i}`]);
    assert.deepEqual([q.stats().running, q.stats().waiting, q.stats().groups], [1, 6, 1]);
    // ayni blogun baska alt agi (S2): reddedilmez, S1'in en yeni bekleyeni (x6) duser
    add('y0', 'ky', ['N48', 'S2', 'S2-0']);
    const x6 = await ps.x6;
    assert.equal(x6.e && x6.e.code, 'busy', `x6: ${JSON.stringify(x6)}`);
    assert.equal(x6.e.scope, 'group');
    // baska blok (IPv4 adresi) kendi payini alir
    add('v0', 'kv', ['198.51.100.7']);
    assert.deepEqual([q.stats().waiting, q.stats().groups], [7, 2]);
    // sira: ust gruplar arasinda halka (N48, V), N48 icinde alt aglar arasinda halka (S1, S2)
    for (let i = 0; i < 4; i++) { gates.shift()(); await sleep(5); }
    assert.ok(order.indexOf('v0') >= 1 && order.indexOf('v0') <= 2, order.join(','));
    assert.ok(order.indexOf('y0') >= 1 && order.indexOf('y0') <= 4, order.join(','));
  } finally {
    const until = Date.now() + 5000;
    while ((gates.length || q.stats().waiting || q.stats().running) && Date.now() < until) {
      if (gates.length) gates.shift()();
      await sleep(2);
    }
  }
  const done = Object.fromEntries(await Promise.all(Object.entries(ps).map(async ([k, p]) => [k, await p])));
  for (const n of ['x0', 'x1', 'x2', 'x3', 'x4', 'x5', 'y0', 'v0']) assert.equal(done[n].v, n, `${n}: ${JSON.stringify(done[n])}`);
  assert.deepEqual([q.stats().running, q.stats().waiting, q.stats().groups, q.stats().keys], [0, 0, 0, 0]);
});

test('kuyruk: tek /48 icinden her istegi ayri /64 ile gonderen sel surerken baska aglarin dogru girisi 200 ve seli beklemez (D-3)', async () => {
  await withServer({ trustProxy: 'loopback', limits: { verifyParallel: 1, verifyQueueTotal: 40 } }, async (api) => {
    const c = await api.committee();
    let stop = false;
    let n = 0;
    let atkDone = 0;
    const cnt = {};
    const worker = async () => {
      while (!stop) {
        const i = n++;
        // 2001:db8:77::/48 icinde her istek baska /64 (ve cogu baska /56)
        const h = ((i * 0x101) & 0xffff).toString(16);
        const r = await api.login(c.code, `uydurma${i}`, 'x12345', { ip: `2001:db8:77:${h}::${(i % 9) + 1}` });
        cnt[r.status] = (cnt[r.status] || 0) + 1;
        if (r.status !== 503) atkDone++;
      }
    };
    const workers = Array.from({ length: 60 }, worker);
    try {
      await api.waitQueued(40);
      // blok tek ust grup: kuyrukta 40 ayri /64 bekler ama tek pay
      assert.ok(api.srv.loginQueue.stats().groups <= 2, JSON.stringify(api.srv.loginQueue.stats()));
      for (const [user, ip] of [['delb', '203.0.113.9'], ['dela', '2001:db8:99:1::5'], ['delb', '198.51.100.7']]) {
        const before = atkDone;
        const v = await api.login(c.code, user, `pw-${user}`, { ip });
        assert.equal(v.status, 200, `kurban ${ip}: ${v.status} ${JSON.stringify(v.data)}`);
        assert.ok(atkDone - before <= 4, `kurbandan once biten saldirgan istegi (${ip}): ${atkDone - before}`);
      }
    } finally {
      stop = true;
      await Promise.all(workers);
    }
    assert.equal(cnt[429], undefined, JSON.stringify(cnt));
    assert.ok(cnt[503] >= 20, JSON.stringify(cnt));
  });
});

test('kuyruk: limits.verifyQueuePerIp sunucuya baglidir; tek adresin uydurma ad seli genel tavandan once adres tavaninda 503 alir', async () => {
  await withServer({ limits: { verifyParallel: 1, verifyQueuePerIp: 5 } }, async (api) => {
    const c = await api.committee();
    const res = await Promise.all(Array.from({ length: 30 }, (_, i) => api.login(c.code, `kimse${i}`, 'x12345')));
    const cnt = countBy(res);
    assert.ok(cnt[503] >= 15, JSON.stringify(cnt));
    assert.equal((cnt[401] || 0) + cnt[503], 30, JSON.stringify(cnt));
    assert.equal((await api.login(c.code, 'dela', 'pw-dela')).status, 200);
  });
});

// ---------------------------------------------------------------- bilgi amacli gunluk satiri

test('gunluk: esik asilinca pencere basina bir kez iki dilli satir, sifre yazilmaz; giris engellenmez', async () => {
  const lines = [];
  await withServer({ limits: { loginWarnAttempts: 5 }, loginLog: (l) => lines.push(l) }, async (api) => {
    const c = await api.committee();
    for (let i = 0; i < 12; i++) assert.equal((await api.login(c.code, 'dela', `GizliTahmin${i}`)).status, 401);
    for (let i = 0; i < 3; i++) assert.equal((await api.login(c.code, 'delb', `GizliTahmin-b${i}`)).status, 401);
    assert.equal((await api.login(c.code, 'dela', 'pw-dela')).status, 200);
    const mine = lines.filter((l) => l.includes('[giriş]'));
    assert.equal(mine.length, 1, lines.join('\n'));
    const [line] = mine;
    assert.match(line, new RegExp(`komite ${c.code} kullanıcı dela: 10 dakikada 5 yanlış deneme \\(engellenmedi\\)`));
    assert.match(line, /\[login\] committee .* user dela: 5 wrong attempts in 10 minutes \(not blocked\)/);
    assert.equal(/GizliTahmin|pw-dela|token/i.test(line), false, line);
    assert.equal(lines.some((l) => l.includes('delb')), false);
  });
});

test('gunluk: kullanici adindaki satir sonu ve denetim karakterleri satiri bolmez; yazilan ad profilin kendi adidir', async () => {
  const lines = [];
  await withServer({ limits: { loginWarnAttempts: 2, loginWarnCommittee: 2 }, loginLog: (l) => lines.push(l) }, async (api) => {
    const c = await api.committee();
    // var olmayan ad: yalniz komite satiri, ad hic yazilmaz
    for (let i = 0; i < 2; i++) await api.login(c.code, 'sahte\n[giriş] uydurma\u001b[31m', 'x12345');
    assert.equal(lines.length, 1, lines.join('\n'));
    assert.equal(/[\n\r\u001b]|uydurma|sahte/.test(lines[0]), false, JSON.stringify(lines[0]));
    // var olan profil buyuk harf ve bosluklu yazilsa da satirda profilin kayitli adi gecer
    for (let i = 0; i < 2; i++) await api.login(c.code, '  DELA ', 'x12345');
    assert.equal(lines.length, 2, lines.join('\n'));
    assert.match(lines[1], / kullanıcı dela: /);
  });
});

test('gunluk: uydurma adlar gercek hesabin sayacini silemez; ayni hesap icin pencerede tek satir (G-4)', async () => {
  const lines = [];
  await withServer({ limits: { loginWarnAttempts: 5, loginWarnKeys: 20 }, loginLog: (l) => lines.push(l) }, async (api) => {
    const c = await api.committee();
    const flood = (tag) => Promise.all(Array.from({ length: 30 }, (_, i) => api.login(c.code, `${tag}${i}`, 'x12345')));
    for (let i = 0; i < 3; i++) assert.equal((await api.login(c.code, 'dela', `yanlis${i}`)).status, 401);
    assert.deepEqual(countBy(await flood('ilk')), { 401: 30 });
    for (let i = 3; i < 5; i++) assert.equal((await api.login(c.code, 'dela', `yanlis${i}`)).status, 401);
    const dela = () => lines.filter((l) => / kullanıcı dela:/.test(l));
    assert.equal(dela().length, 1, `uydurma adlar sayaci sildi:\n${lines.join('\n')}`);
    assert.match(dela()[0], /10 dakikada 5 yanlış deneme \(engellenmedi\)/);
    assert.deepEqual(countBy(await flood('iki')), { 401: 30 });
    for (let i = 5; i < 10; i++) await api.login(c.code, 'dela', `yanlis${i}`);
    assert.equal(dela().length, 1, `ayni pencerede ikinci satir:\n${lines.join('\n')}`);
    // var olmayan adlar tek tek hesap satiri uretmez
    assert.equal(lines.some((l) => /kullanıcı (ilk|iki)\d/.test(l)), false, lines.join('\n'));
  });
});

test('gunluk: dagitik sel komite ve sunucu ozet satirinda gorunur, kuyruk dolu yanitlari sayilir; pencere basina bir kez (R-4)', async () => {
  const lines = [];
  await withServer({
    limits: { verifyParallel: 1, verifyQueuePerKey: 2, loginWarnAttempts: 1000, loginWarnCommittee: 10, loginWarnServer: 40 },
    loginLog: (l) => lines.push(l),
  }, async (api) => {
    const c = await api.committee();
    // ayni uydurma ada 20 eszamanli: cogu kuyruk dolu (503)
    const burst = countBy(await Promise.all(Array.from({ length: 20 }, () => api.login(c.code, 'kimse', 'x12345'))));
    assert.ok(burst[503] >= 5, JSON.stringify(burst));
    for (let i = 0; i < 12; i++) assert.equal((await api.login(c.code, `uydurma${i}`, 'x12345')).status, 401);
    const com = () => lines.filter((l) => l.startsWith(`[giriş] komite ${c.code}:`));
    assert.equal(com().length, 1, lines.join('\n'));
    assert.match(com()[0], /: 10 dakikada 10 yanlış deneme \(engellenmedi\) \/ \[login\] committee .*: 10 wrong attempts in 10 minutes \(not blocked\)$/);
    // var olmayan kodlar da sunucu toplamina girer
    for (let i = 0; i < 20; i++) assert.equal((await api.login(`ZZ${String(i).padStart(4, '0')}`, 'dela', 'x12345')).status, 401);
    const srvLines = () => lines.filter((l) => l.startsWith('[giriş] sunucu geneli:'));
    assert.equal(srvLines().length, 1, lines.join('\n'));
    assert.match(srvLines()[0], /10 dakikada \d+ yanlış deneme, [1-9]\d* kuyruk dolu yanıtı \(engellenmedi\) \/ \[login\] whole server: \d+ wrong attempts, [1-9]\d* queue-full responses in 10 minutes \(not blocked\)$/);
    for (let i = 0; i < 15; i++) await api.login(c.code, `daha${i}`, 'x12345');
    assert.equal(com().length, 1);
    assert.equal(srvLines().length, 1);
    assert.equal(lines.some((l) => /x12345|uydurma|kimse/.test(l)), false, lines.join('\n'));
    // ozet satirlari kimseyi engellemez
    assert.equal((await api.login(c.code, 'dela', 'pw-dela')).status, 200);
  });
});

// ---------------------------------------------------------------- belge (duzeltme 4. gecis, E-1 / E-2)

// README adim 2 ve yol haritasi, sel altindaki girisi olcumle birlikte anlatir. Olcum: tek agdan 6000 baglantida 1-5 sn,
// 10.000 baglantida 9 sn; cok agli selde 5000'i asan baglantida dogrulama hizi saniyede 12'ye iner, 100 agda yaklasik
// 8,5, 256 agda 20-22 sn, bin agda giris sel bitince doner. Baglanti sayisi verilmeyen "bin agda 9 saniye" ve ust sinir
// gibi okunan "1-3 saniye" yazilmaz.
test('belge: README (TR/EN) ve yol haritasi sel altindaki girisi baglanti sayisiyla anlatir; 1-3 sn ve bin agda 9 sn yok (E-1, E-2, E-3)', () => {
  const rd = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const between = (s, a, b) => {
    const i = s.indexOf(a);
    const j = s.indexOf(b, i);
    assert.ok(i >= 0 && j > i, `bolum bulunamadi: ${a}`);
    return s.slice(i, j).replace(/\s+/g, ' ');
  };
  const tr = between(rd('docs/tr/KILAVUZ.md'), 'Yanlış şifre, kullanıcı adı ya da kod denemeleri', '3. **Haritayı hazırla.**');
  const en = between(rd('docs/en/MANUAL.md'), 'Wrong password, username or code attempts', '3. **Prepare the map.**');
  const yol = between(rd('docs/YOL-HARITASI.md'), '21 Kasım 2026 kararınızla', 'Bilinen bedel');
  for (const [ad, s] of [['README TR', tr], ['YOL-HARITASI', yol]]) {
    assert.doesNotMatch(s, /1-3 saniye|yaklaşık 9 saniye/, `${ad}: eski sayilar`);
    assert.match(s, /6\.000 eşzamanlı bağlantı\S* [^.]*1-5 saniye/, `${ad}: tek ag, 6000 baglanti`);
    assert.match(s, /10\.000 bağlantıda 9 saniye/, `${ad}: 10.000 baglanti`);
    assert.match(s, /bütün yanıtları yavaşlar/, `${ad}: gecikme yalniz giriste degil`);
    assert.match(s, /5\.000'i aşan bağlantı/, `${ad}: genel tavan ustu baglanti`);
    assert.match(s, /6\.000 bağlantıyla 25 ağda yaklaşık 2,5, 100 ağda yaklaşık 8,5, 256 ağda 20-22 saniye/, `${ad}: cok agli sel`);
    assert.match(s, /bin ayrı ağ 3\.000 bağlantıyla 9-13 saniye/, `${ad}: bin ag, 3000 baglanti`);
    // E-3: sel durunca kuyruk saniyede 85-110 hizla erir; saldirgan baglantilarini acik tutarsa bin agda 9-14 sn
    assert.doesNotMatch(s, /sel durunca hemen/, `${ad}: sel bitince 'hemen' iddiasi`);
    assert.match(s, /saniyede 85-110 hızla eri/, `${ad}: sel sonrasi erime hizi`);
    assert.match(s, /bağlantılarını kapatırsa giriş 1-2 saniyede/, `${ad}: baglantilar kapaninca`);
    assert.match(s, /açık tutarsa (bin ağda )?9-14 saniyede tamamlan/, `${ad}: baglantilar acik kalinca`);
  }
  assert.doesNotMatch(en, /1-3 seconds|about 9 seconds/, 'README EN: eski sayilar');
  assert.match(en, /1-5 seconds were measured for a flood from one machine with 6,000 connections/, 'README EN: tek ag');
  assert.match(en, /9 seconds with 10,000 connections/, 'README EN: 10.000 baglanti');
  assert.match(en, /every response of the server slows down/, 'README EN: gecikme yalniz giriste degil');
  assert.match(en, /[Cc]onnections beyond 5,000/, 'README EN: genel tavan ustu baglanti');
  assert.match(en, /6,000 connections, about 2\.5 seconds were measured with 25 networks, about 8\.5 seconds with 100 networks and 20-22 seconds with 256 networks/, 'README EN: cok agli sel');
  assert.match(en, /a thousand separate networks with 3,000 connections took 9-13 seconds/, 'README EN: bin ag, 3000 baglanti');
  assert.doesNotMatch(en, /as soon as the flood stops/, "README EN: sel bitince 'hemen' iddiasi");
  assert.match(en, /the queue drains at 85-110 per second/, 'README EN: sel sonrasi erime hizi');
  assert.match(en, /closes its connections, sign-in completes within 1-2 seconds/, 'README EN: baglantilar kapaninca');
  assert.match(en, /keeps them open, within 9-14 seconds/, 'README EN: baglantilar acik kalinca');
});
