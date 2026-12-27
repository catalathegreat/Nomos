// Kurgusal Model BM kriz haritasi (zararsiz oyun araci). 14 Aralik 2026 kullanici karari: bir tarafa girebilecek kisi
// sayisinda sinir YOK; ayni taraf girisiyle 50 ya da 100 delege ayni anda girer ve tarafi gorur. Eskiden ayni salondan
// (tek adres) 150 eszamanli giristen 78'i 503 aliyor, taraf basina 120 baglanti tavani ve dakikada 90 giris siniri
// kalabaligi disarida birakiyordu, duzenleme izinli delegeler de taraf basina tek op butcesini paylasiyordu.
// Canli sunucular os.tmpdir() altinda, 127.0.0.1 port 0'da acilir; varsayilan tavanlar ve sinirlarla.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { io as ioc } from 'socket.io-client';
import { startServer } from '../../server/index.js';
import { OP_RATE_MAX } from '../../server/realtime.js';

const src = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

async function withServer(fn) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-taraf-sinirsiz-'));
  const srv = await startServer({ port: 0, host: '127.0.0.1', dataDir, quiet: true, backupIntervalMs: 0, mediaSweepMs: 0 });
  const base = `http://127.0.0.1:${srv.port}`;
  const socks = [];
  const api = {
    async http(method, url, body) {
      const res = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
      return { status: res.status, data: await res.json().catch(() => null) };
    },
    // { ok, state, op } ya da { ok: false, err }
    connect(token, tab) {
      return new Promise((resolve) => {
        const sock = ioc(base, { auth: { token, tab }, query: { zt: token }, transports: ['websocket'], reconnection: false, forceNew: true });
        socks.push(sock);
        const op = (kind, payload = {}) => new Promise((r) => sock.emit('op', { kind, ...payload }, r));
        sock.once('state', (state) => resolve({ ok: true, state, op }));
        sock.once('connect_error', (e) => resolve({ ok: false, err: (e && e.data && e.data.scope) || (e && e.message) }));
      });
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

async function committee(api, canEdit = false) {
  const c = (await api.http('POST', '/api/sessions', { name: 'Kalabalik', adminUsername: 'masa', adminPassword: 'gizli-sifre-1' })).data;
  const A = await api.connect(c.token, 'tab-admin-0000000000');
  assert.equal(A.ok, true);
  const r = await A.op('profile:create', { username: 'taraf_a', password: 'pw-taraf-a', role: 'delegate', canEdit });
  assert.equal(r.ok, true, r.error);
  return { code: c.code, A, profileId: r.data.profile.id };
}

test('taraf: 150 kisi ayni taraf girisiyle ayni anda (ayni adresten) girer; hepsi 200', async () => {
  await withServer(async (api) => {
    const { code } = await committee(api);
    // 50'lik dalgalar: ayni surecten 150 TCP el sikismasi macOS'un 128'lik dinleme kuyrugunu asar; kural ayni anda
    // 150 giris denemesini sinar.
    const logins = [];
    for (let i = 0; i < 150; i += 50) {
      logins.push(...await Promise.all(Array.from({ length: 50 },
        () => api.http('POST', '/api/login', { code, username: 'taraf_a', password: 'pw-taraf-a' }))));
    }
    const bad = logins.filter((l) => l.status !== 200).map((l) => l.status);
    assert.deepEqual(bad, [], `reddedilen girisler: ${bad.join(',')}`);
    assert.equal(new Set(logins.map((l) => l.data.token)).size, 150, 'her kisi kendi jetonunu alir');
  });
});

test('taraf: 150 kisi telefon + bilgisayarla 300 baglanti acar; varsayilan tavan hicbirini reddetmez, hepsi tarafi gorur', async () => {
  await withServer(async (api) => {
    const { code, profileId } = await committee(api);
    const tokens = [];
    for (let i = 0; i < 150; i += 50) {
      const part = await Promise.all(Array.from({ length: 50 },
        () => api.http('POST', '/api/login', { code, username: 'taraf_a', password: 'pw-taraf-a' })));
      for (const l of part) { assert.equal(l.status, 200); tokens.push(l.data.token); }
    }
    // 50'lik dalgalar: tek surecten ayni anda 300 TCP baglantisi Windows'un dinleme kuyrugunu tasirir (ECONNREFUSED,
    // olcum 14 Ara 2026); gercek delegeler saniyelere yayilir ve tarayici istemcisi kendiliginden yeniden baglanir
    const jobs = tokens.flatMap((tk, i) => [[tk, `tab-${i}-tel-0000000000`], [tk, `tab-${i}-pc-00000000000`]]);
    const res = [];
    for (let i = 0; i < jobs.length; i += 50) res.push(...await Promise.all(jobs.slice(i, i + 50).map(([tk, tab]) => api.connect(tk, tab))));
    const errs = res.filter((r) => !r.ok).map((r) => r.err);
    assert.deepEqual(errs, [], `reddedilen baglantilar: ${errs.join(',')}`);
    assert.equal(res.length, 300);
    for (const r of res) assert.equal(r.state.me && r.state.me.id, profileId, 'her baglanti kendi tarafinin gorunumunu alir');
  });
});

test('taraf: duzenleme izinli delegelerin op siniri giris basina; ayni taraftan biri sinira takilinca oteki etkilenmez', async () => {
  await withServer(async (api) => {
    const { code, A } = await committee(api, true);
    const layer = (await A.op('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } })).data.layer;
    const t1 = (await api.http('POST', '/api/login', { code, username: 'taraf_a', password: 'pw-taraf-a' })).data.token;
    const t2 = (await api.http('POST', '/api/login', { code, username: 'taraf_a', password: 'pw-taraf-a' })).data.token;
    const D1 = await api.connect(t1, 'tab-d1-000000000000');
    const D1b = await api.connect(t1, 'tab-d1b-00000000000');
    const D2 = await api.connect(t2, 'tab-d2-000000000000');
    const mk = (D, i) => D.op('item:create', { item: { type: 'marker', layerId: layer.id, title: `Ö${i}`, geometry: { type: 'Point', coordinates: [30, 40] } } });
    const first = await Promise.all(Array.from({ length: OP_RATE_MAX + 3 }, (_, i) => mk(D1, i)));
    assert.equal(first.filter((r) => /hızlı/.test(r.error || '')).length, 3, 'ilk kisi kendi butcesini asar');
    // ayni girisin ikinci sekmesi ayni butceyi paylasir (sekme acarak sinir katlanmaz)
    const sameSignIn = await mk(D1b, 999);
    assert.match(sameSignIn.error || '', /hızlı/);
    // ayni tarafin oteki kisisi (kendi girisi) etkilenmez
    const other = await Promise.all(Array.from({ length: 10 }, (_, i) => mk(D2, 100 + i)));
    assert.equal(other.filter((r) => !r.ok).length, 0, JSON.stringify(other.find((r) => !r.ok)));
  });
});

test('taraf: giris ekrani 503/429 yaniti alinca Retry-After kadar bekleyip kendiliginden yeniden dener; 401 hemen doner', async () => {
  globalThis.window ??= globalThis;
  const { registerHooks } = await import('node:module');
  const ROOT = new URL('../../', import.meta.url);
  registerHooks({
    resolve(specifier, context, next) {
      if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
      return next(specifier, context);
    },
  });
  const { loginWithRetry } = await import('../../public/js/api.js');
  const fail = (status, retryAfter) => Object.assign(new Error('x'), { status, retryAfter });
  const run = async (seq, opts = {}) => {
    const waits = [];
    const slept = [];
    let calls = 0;
    const out = await loginWithRetry({ code: 'K' }, {
      login: async () => { const r = seq[calls++]; if (r instanceof Error) throw r; return r; },
      onWait: (s) => waits.push(s), sleep: async (ms) => { slept.push(ms); }, jitter: () => 0, ...opts,
    }).then((v) => ({ v }), (e) => ({ e }));
    return { ...out, calls, waits, slept };
  };
  const a = await run([fail(503, 2), fail(429, 5), { token: 'ok' }]);
  assert.deepEqual(a.v, { token: 'ok' });
  assert.deepEqual(a.slept, [2000, 5000]);
  assert.deepEqual(a.waits, [2, 5]);
  const b = await run([fail(401), { token: 'yok' }]);
  assert.equal(b.e.status, 401);
  assert.equal(b.calls, 1, 'yanlis sifre yeniden denenmez');
  const c = await run(Array.from({ length: 20 }, () => fail(503, 2)), { maxWaitMs: 6000 });
  assert.equal(c.e.status, 503, 'toplam bekleme dolunca son hata gosterilir');
  assert.deepEqual(c.slept, [2000, 2000, 2000]);
  // giris formu bu yardimciyi kullanir ve beklerken dugmede "Sirada bekleniyor" yazar
  const landing = src('public/js/main-landing.js');
  assert.match(landing, /await loginWithRetry\(body/);
  assert.match(landing, /Sırada bekleniyor…/);
  assert.doesNotMatch(landing, /await api\.login\(/);
});

test('taraf: arayuz ve belgeler kisi siniri olmadigini soyler', () => {
  assert.match(src('public/js/panels/profiles.js'), /Bir tarafa girebilecek kişi sayısında sınır yok\./);
  assert.match(src('public/js/panels/start-card.js'), /Bir tarafın girişini istediğiniz kadar delege aynı anda kullanır/);
  const userDocs = ['README.md', 'docs/tr/KILAVUZ.md', 'docs/en/MANUAL.md'].map(src).join('\n');
  const env = src('docs/tr/ORTAM-DEGISKENLERI.md') + '\n' + src('docs/en/ENVIRONMENT.md');
  assert.ok(!userDocs.includes('30-40 delegesi'), 'README eski 30-40 sinirini anmaz');
  assert.match(env, /`NOMOS_SOCKETS_PER_PROFILE` \| sınırsız/);
  assert.match(env, /`NOMOS_SOCKETS_PER_PROFILE` \| unlimited/);
  if (fs.existsSync(new URL('../BENİ OKU.txt', import.meta.url))) assert.ok(!src('BENİ OKU.txt').includes('30-40'));
  // 14 Aralik: oge kotasi da yok; ben kimim karti kota yerine eklenen sayiyi gosterir
  assert.match(src('public/js/main-app.js'), /tarafın ekleyebileceği öğe sayısında sınır yok/);
  assert.ok(!src('public/js/main-app.js').includes('Öğe kotası'));
});
