// Duzeltme turu [S] testleri (docs/denetim/DUZELTME.md): giris hiz siniri yarisi (A-1), profil basina jeton
// siniri ve jeton omru (A-2, A-8), gizli oge hata kahini (A-3), soket basina rev ve order yeniden numaralama
// (A-4, A-5), bagimsiz TR/EN adlar (B O-1), bozuk girdi reddi (B ek), kriz turu ve oturum adi duzenleme (B O-3).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { io as ioc } from 'socket.io-client';
import { startServer } from '../../server/index.js';
import {
  applyOp, newSessionData, makeProfile, OpError, upgradeSession,
} from '../../server/ops.js';
import {
  issueToken, resolveToken, createRateLimiter, MAX_TOKENS_PER_PROFILE, TOKEN_TTL_MS,
} from '../../server/auth.js';
import * as visibility from '../../shared/visibility.js';
import { publicProfile, seedLayers } from '../../shared/schema.js';
import { bariyer } from '../yardimcilar/bekle.js';

const { filterStateFor, renumberOrder } = visibility;
const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pt = (lng = 35.5, lat = 33.9) => ({ type: 'Point', coordinates: [lng, lat] });

// ---------------------------------------------------------------- yardimcilar

// Her test kendi sunucusunu acar: giris sinirlayicisi sunucu basinadir, testler birbirini kilitlemez.
async function withServer(fn) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-sec-'));
  const srv = await startServer({ port: 0, host: '127.0.0.1', dataDir, quiet: true });
  const base = `http://127.0.0.1:${srv.port}`;
  const socks = [];
  const api = {
    base,
    async http(method, url, body, token) {
      const headers = { Accept: 'application/json' };
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      if (token) headers.Authorization = `Bearer ${token}`;
      const res = await fetch(base + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
      return { status: res.status, data: await res.json().catch(() => null) };
    },
    connect(token) {
      return new Promise((resolve, reject) => {
        const sock = ioc(base, { auth: { token }, query: { zt: token }, transports: ['websocket'], reconnection: false, forceNew: true });
        const c = { sock, msgs: [] };
        sock.onAny((event, data) => c.msgs.push({ event, data }));
        c.op = (kind, payload = {}) => new Promise((r) => sock.emit('op', { kind, ...payload }, r));
        c.opOk = async (kind, payload) => {
          const r = await c.op(kind, payload);
          assert.equal(r.ok, true, `${kind}: ${r.error} / ${r.errorEn}`);
          return r.data;
        };
        c.state = () => [...c.msgs].reverse().find((m) => m.event === 'state')?.data;
        c.patches = (from = 0) => c.msgs.slice(from).filter((m) => m.event === 'patch').map((m) => m.data);
        sock.once('state', () => resolve(c));
        sock.once('connect_error', reject);
        socks.push(sock);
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

async function sessionWithDelegate(api, extra = []) {
  const created = await api.http('POST', '/api/sessions', { name: 'Güvenlik', adminUsername: 'masa', adminPassword: 'gizli123' });
  assert.equal(created.status, 201);
  const A = await api.connect(created.data.token);
  const d = (await A.opOk('profile:create', { username: 'dela', password: 'pw-dela', role: 'delegate', canEdit: true })).profile;
  for (const u of extra) await A.opOk('profile:create', { username: u, password: `pw-${u}`, role: 'delegate' });
  // SPEC-v3 2: oturum bos acilir; eski bes katman elle kurulur (sirasiyla)
  const L = {};
  for (const l of seedLayers()) {
    L[l.nameEn] = (await A.opOk('layer:create', { layer: { name: l.name, nameEn: l.nameEn, visibility: l.visibility } })).layer.id;
  }
  return { ...created.data, A, d, L };
}

const countBy = (list) => list.reduce((m, r) => { m[r.status] = (m[r.status] || 0) + 1; return m; }, {});

// ---------------------------------------------------------------- A-1 giris hiz siniri

// 21 Kasim 2026 kullanici karari: yanlis deneme kimseyi kilitlemez. Eski iki A-1 testi (IP basina LOGIN_IP_MAX ve hesap
// basina LOGIN_ACCOUNT_MAX sonrasi 429, pencere dolunca dogru sifre de reddedilir) tam tersine cevrildi: ayni NAT'tan ya
// da baska bir taraftan gelen yanlis denemeler dogru sifrenin girisini engelleyemez. Yeni davranisin ayrintili testleri
// test/giris-siniri-yok.test.js.
test('A-1 (21 Kasim karari): IP basina yanlis sifre seli (farkli kullanici adlari) hicbir 429 uretmez, dogru sifre gecer', async () => {
  await withServer(async (api) => {
    const s = await sessionWithDelegate(api);
    const total = 150; // eski IP siniri 120'nin ustunde
    const res = [];
    for (let i = 0; i < total; i += 50) {
      res.push(...await Promise.all(Array.from({ length: 50 }, (_, j) => api.http('POST', '/api/login', {
        code: s.code, username: `kimse${i + j}`, password: `yanlis${i + j}`,
      }))));
    }
    assert.deepEqual(countBy(res), { 401: total });
    const ok = await api.http('POST', '/api/login', { code: s.code, username: 'dela', password: 'pw-dela' });
    assert.equal(ok.status, 200);
  });
});

test('A-1 (21 Kasim karari): tek hesaba eszamanli kaba kuvvet hesabi kilitlemez; 429 yok, sel bitince dogru sifre gecer', async () => {
  await withServer(async (api) => {
    const s = await sessionWithDelegate(api);
    const N = 115; // eski hesap siniri 100'un ustunde
    const res = await Promise.all(Array.from({ length: N }, (_, i) => api.http('POST', '/api/login', {
      code: s.code, username: 'dela', password: `yanlis${i}`,
    })));
    const c = countBy(res);
    // Kuyruk tavani ((adres, hesap) basina 64 bekleyen) asan istegi kisa 503 ile geri cevirir; 429 ve bekletme penceresi yok
    assert.equal((c[401] || 0) + (c[503] || 0), N, JSON.stringify(c));
    assert.equal(c[429], undefined, JSON.stringify(c));
    const ok = await api.http('POST', '/api/login', { code: s.code, username: 'dela', password: 'pw-dela' });
    assert.equal(ok.status, 200);
  });
});

test('A-1: sinirlayici acquire/finish: basarisiz + suren <= max, basarili sayilmaz, bekleyen sira gelince gecer', async () => {
  const lim = createRateLimiter({ windowMs: 60000, max: 2, maxInflight: 2, waitMs: 2000 });
  assert.equal(await lim.acquire('ip'), true);
  assert.equal(await lim.acquire('ip'), true);
  let third = null;
  const p3 = lim.acquire('ip').then((v) => { third = v; return v; });
  await sleep(20);
  assert.equal(third, null, 'yer yokken beklemeli');
  lim.finish('ip', false); // basarili: sayilmaz, bekleyen gecer
  assert.equal(await p3, true);
  lim.finish('ip', true);
  lim.finish('ip', true);
  assert.equal(lim.blocked('ip'), true);
  assert.equal(await lim.acquire('ip'), false);
  lim.stop();
});

test('A-1: basarili girisler sinira takilmaz; ayni NAT arkasindan eszamanli sinif girisi 429 almaz', async () => {
  await withServer(async (api) => {
    const s = await sessionWithDelegate(api, ['d2', 'd3', 'd4', 'd5']);
    // 35 sirali basarili giris (basarili giris dakikada LOGIN_OK_PER_MINUTE tavaninin altinda)
    const res = [];
    for (let i = 0; i < 35; i++) res.push(await api.http('POST', '/api/login', { code: s.code, username: 'dela', password: 'pw-dela' }));
    assert.deepEqual(countBy(res), { 200: 35 });
    // 25 yanlis sifreden sonra 40 eszamanli dogru giris: hepsi gecer (bekler ama reddedilmez)
    const bad = await Promise.all(Array.from({ length: 25 }, (_, i) => api.http('POST', '/api/login', { code: s.code, username: `yok${i}`, password: 'x1234' })));
    assert.deepEqual(countBy(bad), { 401: 25 });
    const users = ['dela', 'd2', 'd3', 'd4', 'd5'];
    const burst = await Promise.all(Array.from({ length: 40 }, (_, i) => {
      const u = users[i % users.length];
      return api.http('POST', '/api/login', { code: s.code, username: u, password: u === 'dela' ? 'pw-dela' : `pw-${u}` });
    }));
    assert.deepEqual(countBy(burst), { 200: 40 });
  });
});

// ---------------------------------------------------------------- A-2 / A-8 jetonlar

test('A-2: jeton siniri profil basina; bir profilin girisleri baskasinin jetonunu dusurmez', () => {
  const s = { tokens: [] };
  const adminTok = issueToken(s, 'p_admin');
  const first = issueToken(s, 'p_dela');
  for (let i = 0; i < MAX_TOKENS_PER_PROFILE + 30; i++) issueToken(s, 'p_dela');
  const last = issueToken(s, 'p_dela');
  assert.ok(MAX_TOKENS_PER_PROFILE >= 100, 'bir taraf profiliyle 100+ delege girer (kisi siniri yok)');
  assert.equal(s.tokens.filter((tk) => tk.profileId === 'p_dela').length, MAX_TOKENS_PER_PROFILE);
  const sessions = [{ ...s, profiles: [{ id: 'p_admin' }, { id: 'p_dela' }] }];
  assert.equal(resolveToken(sessions, adminTok).profile.id, 'p_admin');
  assert.equal(resolveToken(sessions, last).profile.id, 'p_dela');
  assert.equal(resolveToken(sessions, first), null, 'en eski delege jetonu dusmeliydi');
});

test('A-8: jeton omru 30 gun; suresi dolan reddedilir ve yeni jetonda temizlenir', () => {
  const t0 = Date.UTC(2026, 0, 1);
  const s = { tokens: [], profiles: [{ id: 'p_a' }] };
  const tok = issueToken(s, 'p_a', t0);
  assert.equal(TOKEN_TTL_MS, 30 * 24 * 3600 * 1000);
  assert.ok(resolveToken([s], tok, t0 + TOKEN_TTL_MS - 1000));
  assert.equal(resolveToken([s], tok, t0 + TOKEN_TTL_MS + 1), null);
  issueToken(s, 'p_a', t0 + TOKEN_TTL_MS + 1);
  assert.equal(s.tokens.length, 1);
  // createdAt'i olmayan (bozuk) jeton gecersiz
  s.tokens.push({ hash: 'x', profileId: 'p_a' });
  assert.equal(resolveToken([s], 'x'.repeat(43)), null);
});

test('A-2: ayni taraf profiliyle 55 giris (40 kisilik taraf gibi): hepsi gecerli, admin jetonu gecerli (REST + soket)', async () => {
  await withServer(async (api) => {
    const s = await sessionWithDelegate(api);
    let firstDel = null;
    for (let i = 0; i < 55; i++) {
      const r = await api.http('POST', '/api/login', { code: s.code, username: 'dela', password: 'pw-dela' });
      assert.equal(r.status, 200);
      if (!firstDel) firstDel = r.data.token;
    }
    assert.equal((await api.http('GET', `/api/sessions/${s.sessionId}/export`, undefined, s.token)).status, 200);
    const again = await api.connect(s.token);
    assert.equal(again.state().me.role, 'admin');
    // bir taraf profiline 30-40 delege birden girer: ilk giren de dusmemeli (kullanici, 3 Kas 2026)
    const first = await api.connect(firstDel);
    assert.equal(first.state().me.username, 'dela');
  });
});

// ---------------------------------------------------------------- A-3 hata kahini

function opsSetup() {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Kahin', admin });
  s.layers = seedLayers();
  const d = makeProfile({ username: 'd', displayName: 'Delege', role: 'delegate', passHash: FAKE_HASH, canEdit: true });
  s.profiles.push(d);
  const L = Object.fromEntries(s.layers.map((l) => [l.nameEn, l.id]));
  return { s, admin, d, L };
}

const errOf = (fn) => {
  try { fn(); } catch (e) { assert.ok(e instanceof OpError); return { error: e.message, errorEn: e.messageEn }; }
  return null;
};

test('A-3: delege icin gizli oge ve olmayan oge her yamada ayni "bulunamadi" hatasini verir', () => {
  const { s, admin, d, L } = opsSetup();
  const hidden = applyOp(s, admin, { kind: 'item:create', item: { type: 'marker', layerId: L['Covert Operations'], geometry: pt(), title: 'GIZLI' } }).data.item;
  const fake = 'i_aaaaaaaaaaaa';
  for (const extra of [{}, { patch: null }, { patch: 'x' }, { patch: { title: 'x' } }, { patch: { geometry: 5 } }]) {
    const a = errOf(() => applyOp(s, d, { kind: 'item:update', id: hidden.id, ...extra }));
    const b = errOf(() => applyOp(s, d, { kind: 'item:update', id: fake, ...extra }));
    assert.deepEqual(a, b, JSON.stringify(extra));
    assert.equal(a.error, 'Öğe bulunamadı');
  }
  assert.deepEqual(errOf(() => applyOp(s, d, { kind: 'item:delete', id: hidden.id })), errOf(() => applyOp(s, d, { kind: 'item:delete', id: fake })));
  // ulke, katman, palet op'lari delegeye kapali: gizli ya da olmayan hedefte ayni yanit
  for (const [kind, a, b] of [
    ['country:update', { code: 'LBN', patch: {} }, { code: 'ZZ' }],
    ['layer:update', { id: L['Covert Operations'] }, { id: 'l_aaaaaaaaaaaa', patch: {} }],
    ['palette:update', { id: 'c_aaaaaaaaaaaa' }, { id: 'c_bbbbbbbbbbbb', patch: {} }],
  ]) {
    assert.deepEqual(errOf(() => applyOp(s, d, { kind, ...a })), errOf(() => applyOp(s, d, { kind, ...b })), kind);
  }
});

// ---------------------------------------------------------------- A-4 / A-5 rev ve order

test('A-5: renumberOrder ve filterStateFor delegeye 0..n-1 order verir; view-as ayni sonuc', () => {
  const list = [{ id: 'a', order: 4 }, { id: 'b', order: 1 }, { id: 'c', order: 1 }, { id: 'd', order: 9 }];
  const out = renumberOrder(list);
  assert.deepEqual(out.map((x) => [x.id, x.order]), [['b', 0], ['c', 1], ['a', 2], ['d', 3]]);
  assert.equal(list[0].order, 4, 'girdi degismemeli');
  assert.equal('canSeePaletteEntry' in visibility, false, 'tek palet kurali filterPalette');

  const { s, admin, d, L } = opsSetup();
  for (let i = 0; i < 3; i++) applyOp(s, admin, { kind: 'palette:create', entry: { name: `gizli${i}` } });
  applyOp(s, admin, { kind: 'palette:create', entry: { name: 'acik', public: true } });
  const full = {
    session: { id: s.id, rev: s.rev }, me: null, profiles: s.profiles.map(publicProfile), groups: s.groups, layers: s.layers,
    items: s.items, countries: s.countries, palette: s.palette, log: s.log, online: [],
  };
  const v = filterStateFor(full, d);
  assert.deepEqual(v.layers.map((l) => [l.nameEn, l.order]), [['Political Borders', 0], ['Front Lines', 1], ['Diplomatic Missions', 2]]);
  assert.deepEqual(v.palette.map((c) => [c.name, c.order]), [['acik', 0]]);
  // admin kendi tam orderlarini gorur
  assert.deepEqual(filterStateFor(full, admin).layers.map((l) => l.order), [0, 1, 2, 3, 4]);
  void L;
});

test('A-4/A-5: delege soketi kendi rev sayacini ve yeniden numaralanmis order alir; yama yolu tam durumla ayni', async () => {
  await withServer(async (api) => {
    const s = await sessionWithDelegate(api);
    const { L } = s;
    const dl = await api.http('POST', '/api/login', { code: s.code, username: 'dela', password: 'pw-dela' });
    const D = await api.connect(dl.data.token);
    const st = D.state();
    assert.equal(st.session.rev, 0);
    assert.deepEqual(st.layers.map((l) => l.order).sort(), [0, 1, 2]);

    // 10 gizli islem + 1 acik: delege tek yama alir, rev 1
    const m0 = D.msgs.length;
    for (let i = 0; i < 10; i++) await s.A.opOk('item:create', { item: { type: 'marker', layerId: L['Covert Operations'], title: 'gizli', geometry: pt() } });
    await s.A.opOk('item:create', { item: { type: 'marker', layerId: L['Front Lines'], title: 'acik', geometry: pt() } });
    await bariyer(D);
    let ps = D.patches(m0);
    assert.equal(ps.length, 1);
    assert.equal(ps[0].rev, 1);

    // 3 gizli + 1 acik renk etiketi: aciginin order'i 0
    const m1 = D.msgs.length;
    for (let i = 0; i < 3; i++) await s.A.opOk('palette:create', { entry: { name: `gizli${i}` } });
    await s.A.opOk('palette:create', { entry: { name: 'acik', public: true } });
    await bariyer(D);
    ps = D.patches(m1);
    assert.equal(ps.length, 1);
    assert.equal(ps[0].rev, 2);
    assert.deepEqual(ps[0].palette.upsert.map((c) => [c.name, c.order]), [['acik', 0]]);

    // Gizli katmanlari siralamak delegeye hicbir sey gondermez
    const m2 = D.msgs.length;
    const order = Object.values(L);
    const hiddenIds = [L['Military Units'], L['Covert Operations']];
    await s.A.opOk('layer:reorder', { ids: [...hiddenIds, ...order.filter((id) => !hiddenIds.includes(id))] });
    await bariyer(D);
    assert.equal(D.patches(m2).length, 0, 'gizli katman sirasi sizdi');

    // Gorunen katmanlarin sirasini degistir, yeni acik katman ekle, gizli katmana acik oge koy:
    // delegenin yamalarla biriktirdigi durum yeni baglantidaki tam durumla ayni olmali
    const local = new Map(st.layers.map((l) => [l.id, l.order]));
    const m3 = D.msgs.length;
    await s.A.opOk('layer:reorder', { ids: [L['Diplomatic Missions'], L['Front Lines'], L['Political Borders']] });
    await s.A.opOk('layer:create', { layer: { name: 'Yeni', nameEn: 'New', visibility: { mode: 'public' }, order: 0 } });
    await s.A.opOk('item:create', { item: { type: 'marker', layerId: L['Military Units'], title: 'acik2', geometry: pt(), visibility: { mode: 'public' } } });
    await bariyer(D);
    const revs = [];
    for (const p of D.patches(m3)) {
      revs.push(p.rev);
      for (const l of p.layers?.upsert || []) local.set(l.id, l.order);
      for (const id of p.layers?.remove || []) local.delete(id);
    }
    assert.deepEqual(revs, revs.map((_, i) => 3 + i), 'rev soket basina ardisik artmali');
    const fresh = await api.connect(dl.data.token);
    const freshLayers = fresh.state().layers;
    assert.deepEqual([...local.entries()].sort(), freshLayers.map((l) => [l.id, l.order]).sort());
    assert.deepEqual(freshLayers.map((l) => l.order).sort(), freshLayers.map((_, i) => i));
    assert.ok(freshLayers.some((l) => l.id === L['Military Units']));
    // view-as: admin durumundan filterStateFor ayni katman ve palet listesini verir
    const adminFull = (await api.connect(s.token)).state();
    const me = adminFull.profiles.find((p) => p.username === 'dela');
    const va = filterStateFor(adminFull, me);
    assert.deepEqual(va.layers, freshLayers);
    assert.deepEqual(va.palette, fresh.state().palette);
    // Sayac profil basinadir (genel denetim O-5: ayni profilin soketleri ayni paketi alir): ayni profilin yeni soketi
    // profilin aldigi yama sayisini gorur, oturum rev'ini degil
    assert.equal(fresh.state().session.rev, revs[revs.length - 1]);
    assert.ok(adminFull.session.rev > 10);
    assert.ok(fresh.state().session.rev < adminFull.session.rev);
  });
});

// ---------------------------------------------------------------- B O-1 bagimsiz adlar

test('B O-1: bos TR gorunen ad EN ya da kullanici adiyla doldurulmaz; ikisi bossa kullanici adi', () => {
  const { s, admin } = opsSetup();
  const ctx = { passHash: FAKE_HASH };
  const p = applyOp(s, admin, { kind: 'profile:create', username: 'en_only', password: 'abcd', displayName: '', displayNameEn: 'Foreign Minister' }, ctx).data.profile;
  assert.equal(p.displayName, '');
  assert.equal(p.displayNameEn, 'Foreign Minister');
  const u = applyOp(s, admin, { kind: 'profile:update', id: p.id, patch: { displayName: '', displayNameEn: 'Minister of Foreign Affairs' } }).data.profile;
  assert.deepEqual([u.displayName, u.displayNameEn], ['', 'Minister of Foreign Affairs']);
  const u2 = applyOp(s, admin, { kind: 'profile:update', id: p.id, patch: { displayNameEn: '' } }).data.profile;
  assert.deepEqual([u2.displayName, u2.displayNameEn], ['en_only', '']);
  const u3 = applyOp(s, admin, { kind: 'profile:update', id: p.id, patch: { displayName: 'Dışişleri' } }).data.profile;
  assert.deepEqual([u3.displayName, u3.displayNameEn], ['Dışişleri', '']);
  const n = applyOp(s, admin, { kind: 'profile:create', username: 'adsiz', password: 'abcd' }, ctx).data.profile;
  assert.deepEqual([n.displayName, n.displayNameEn], ['adsiz', '']);
  // eski dosya: TR bos, EN dolu korunur
  const old = upgradeSession({ id: 's_eski00000001', profiles: [{ id: 'p_x00000001', username: 'x', displayName: '', displayNameEn: 'Only EN' }] }, () => {});
  assert.deepEqual([old.profiles[0].displayName, old.profiles[0].displayNameEn], ['', 'Only EN']);
});

test('B O-1: REST oturum acilisinda admin TR adi EN kopyasi olmaz', async () => {
  await withServer(async (api) => {
    const r = await api.http('POST', '/api/sessions', {
      name: '', nameEn: 'English Only', adminUsername: 'adm', adminPassword: 'abcd1234', adminDisplayName: '', adminDisplayNameEn: 'Staff',
    });
    assert.equal(r.status, 201);
    assert.deepEqual([r.data.sessionName, r.data.sessionNameEn], ['', 'English Only']);
    assert.deepEqual([r.data.profile.displayName, r.data.profile.displayNameEn], ['', 'Staff']);
  });
});

// ---------------------------------------------------------------- B ek bozuk girdi

test('B ek: palette/group/snapshot create bozuk girdiyi iki dilli hatayla reddeder', () => {
  const { s, admin } = opsSetup();
  const long = 'x'.repeat(5000);
  const bad = [
    { kind: 'palette:create', entry: 'x' },
    { kind: 'palette:create' },
    { kind: 'palette:create', entry: [] },
    { kind: 'palette:create', entry: { name: long } },
    { kind: 'palette:create', entry: { name: { a: 1 } } },
    { kind: 'palette:create', entry: { description: 'y'.repeat(30000) } },
    { kind: 'group:create', group: 5 },
    { kind: 'group:create' },
    { kind: 'group:create', group: { nameEn: long } },
    { kind: 'snapshot:create', name: { a: 1 } },
    { kind: 'snapshot:create', nameEn: long },
  ];
  const before = JSON.stringify({ p: s.palette, g: s.groups, n: s.snapshots });
  for (const op of bad) {
    const e = errOf(() => applyOp(s, admin, op));
    assert.ok(e, `${JSON.stringify(op).slice(0, 60)} kabul edildi`);
    assert.ok(e.error && e.errorEn && e.error !== e.errorEn, JSON.stringify(e));
  }
  assert.equal(JSON.stringify({ p: s.palette, g: s.groups, n: s.snapshots }), before);
  // gecerli girdiler calismaya devam eder
  assert.equal(applyOp(s, admin, { kind: 'palette:create', entry: {} }).data.entry.nameEn, 'New color tag');
  assert.equal(applyOp(s, admin, { kind: 'group:create', group: { name: 'G' } }).data.group.name, 'G');
  assert.match(applyOp(s, admin, { kind: 'snapshot:create' }).data.snapshot.name, /^Kayıt noktası /);
  assert.equal(applyOp(s, admin, { kind: 'snapshot:create', name: 'Tur', nameEn: '' }).data.snapshot.name, 'Tur');
});

// ---------------------------------------------------------------- B O-3 yeniden adlandirma

test('B O-3: snapshot:update kriz turunu yeniden adlandirir; session:update name/nameEn kabul eder', () => {
  const { s, admin, d } = opsSetup();
  const snap = applyOp(s, admin, { kind: 'snapshot:create', name: 'Tur 1', nameEn: '' }).data.snapshot;
  const rev = s.rev;
  const r = applyOp(s, admin, { kind: 'snapshot:update', id: snap.id, patch: { nameEn: 'Round 1' } });
  assert.deepEqual([r.data.snapshot.name, r.data.snapshot.nameEn], ['Tur 1', 'Round 1']);
  assert.equal(s.rev, rev + 1);
  assert.equal(r.log.action, 'snapshot:update');
  const listed = applyOp(s, admin, { kind: 'snapshot:list' }).data.snapshots.find((n) => n.id === snap.id);
  assert.deepEqual([listed.name, listed.nameEn], ['Tur 1', 'Round 1']);
  assert.ok(s.snapshots.find((n) => n.id === snap.id).data, 'tur verisi korunmali');
  assert.equal(errOf(() => applyOp(s, admin, { kind: 'snapshot:update', id: snap.id, patch: { name: '', nameEn: '' } })).errorEn,
    'The save point name cannot be empty');
  assert.equal(errOf(() => applyOp(s, admin, { kind: 'snapshot:update', id: 'n_yokyokyok01', patch: { name: 'x' } })).errorEn, 'Save point not found');
  assert.ok(errOf(() => applyOp(s, admin, { kind: 'snapshot:update', id: snap.id, patch: { name: { a: 1 } } })));
  assert.ok(errOf(() => applyOp(s, admin, { kind: 'snapshot:update', id: snap.id })));
  assert.match(errOf(() => applyOp(s, d, { kind: 'snapshot:update', id: snap.id, patch: { name: 'x' } })).errorEn, /Crisis Staff/);

  const ses = applyOp(s, admin, { kind: 'session:update', patch: { name: 'Türkçe Ad', nameEn: 'English Name' } }).data.session;
  assert.deepEqual([ses.name, ses.nameEn], ['Türkçe Ad', 'English Name']);
  const ses2 = applyOp(s, admin, { kind: 'session:update', patch: { name: '' } }).data.session;
  assert.deepEqual([ses2.name, ses2.nameEn], ['', 'English Name']);
  assert.ok(errOf(() => applyOp(s, admin, { kind: 'session:update', patch: { nameEn: '' } })));
  assert.ok(errOf(() => applyOp(s, admin, { kind: 'session:update', patch: { name: 'x'.repeat(500) } })));
});
