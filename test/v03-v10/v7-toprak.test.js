// SPEC-v7 3: toprak aktar, birlestir ve bol tek op (country:batch). Kurgusal Model BM kriz haritasi oyunu; savas
// mekanigi oyun dengesidir. Atomiklik (bir adim duserse oturum op basindaki haliyle birebir ayni), tek rev, gunlukte
// tek satir ve iki dilli baslik, delege yasagi, taslak kurali ve delegeye suzulen yayin sinanir.
// Butun canli denemeler gecici veri klasorunde; gercek data/ klasorune dokunulmaz.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { io as ioc } from 'socket.io-client';
import { applyOp, newSessionData, makeProfile, OP_KINDS } from '../../server/ops.js';
import { BATCH_STEP_KINDS, BATCH_MAX_STEPS } from '../../server/territory.js';
import { startServer } from '../../server/index.js';
import { filterStateFor } from '../../shared/visibility.js';
import { publicProfile, seedLayers } from '../../shared/schema.js';
import { bariyerler } from '../yardimcilar/bekle.js';

const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const sq = (x, y, d = 1) => ({ type: 'Polygon', coordinates: [[[x, y], [x + d, y], [x + d, y + d], [x, y + d], [x, y]]] });
const PUBLIC = { mode: 'public', allowedProfiles: [], allowedGroups: [] };
const ADMIN_ONLY = { mode: 'admin', allowedProfiles: [], allowedGroups: [] };
const NEUTRAL = { paletteId: '', color: '#94a3b8', color2: '', pattern: 'solid', fg: '', border: '#94a3b8', fillOpacity: 0, opacity: 0.9, weight: 0.8, dashArray: '' };

function setup() {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Toprak Krizi', admin });
  s.code = 'TOPRAK';
  s.layers = seedLayers();
  const d = s.profiles[s.profiles.push(makeProfile({ username: 'd1', displayName: 'Delege', role: 'delegate', passHash: FAKE_HASH, canEdit: true })) - 1];
  const L = Object.fromEntries(s.layers.map((l) => [l.name, l.id]));
  // isinma: paletteOf/warOf ilk op'ta varsayilan alanlari kurar; karsilastirmalar ondan sonra baslar
  applyOp(s, admin, { kind: 'country:update', code: 'SYR', patch: { name: 'Suriye', nameEn: 'Syria', visibility: PUBLIC, style: NEUTRAL } });
  const st = applyOp(s, admin, { kind: 'item:create', item: { type: 'polygon', kind: 'state', layerId: L['Askeri Birlikler'], title: 'Eski Devlet', geometry: sq(10, 10), visibility: ADMIN_ONLY } }).data.item;
  return { s, admin, d, L, st };
}

const viewFor = (s, p) => filterStateFor({
  session: { id: s.id }, me: null, profiles: s.profiles.map(publicProfile), groups: s.groups, layers: s.layers,
  items: s.items, countries: s.countries, palette: s.palette, log: s.log, online: [],
}, p);

// Bir adimi dusen islem: oturum (rev, gunluk, ulkeler, ogeler, her alan) birebir ayni ve kaplar ayni nesne
function assertUntouched(s, fn, re) {
  const before = structuredClone(s);
  const countriesRef = s.countries;
  const itemsRef = s.items;
  assert.throws(fn, (e) => re.test(e.message) && typeof e.messageEn === 'string' && /did not change/.test(e.messageEn) && /değişmedi/.test(e.message));
  assert.deepStrictEqual(s, before);
  assert.equal(s.countries, countriesRef, 's.countries ayni nesne');
  assert.equal(s.items, itemsRef, 's.items ayni nesne');
}

test('country:batch: toprak aktar tek rev, tek gunluk satiri, iki dilli baslik', () => {
  const { s, admin } = setup();
  const rev = s.rev;
  const logN = s.log.length;
  const res = applyOp(s, admin, {
    kind: 'country:batch',
    title: 'Toprak aktardı: Suriye → Lübnan',
    titleEn: 'Transferred territory: Syria → Lebanon',
    steps: [
      { kind: 'country:update', code: 'LBN', patch: { layerId: '', style: NEUTRAL, visibility: ADMIN_ONLY, geometry: sq(35, 33) } },
      { kind: 'country:update', code: 'SYR', patch: { pending: { geometry: sq(36, 33) } } },
      { kind: 'country:update', code: 'LBN', patch: { linked: [{ kind: 'country', id: 'SYR' }] } },
      { kind: 'country:update', code: 'SYR', patch: { linked: [{ kind: 'country', id: 'LBN' }] } },
    ],
  });
  assert.equal(s.rev, rev + 1, 'tek rev');
  assert.equal(s.log.length, logN + 1, 'gunlukte tek satir');
  const e = s.log.at(-1);
  assert.equal(e.action, 'country:batch');
  assert.equal(e.title, 'Toprak aktardı: Suriye → Lübnan');
  assert.equal(e.titleEn, 'Transferred territory: Syria → Lebanon');
  assert.equal(e.target, 'LBN', 'hedef ilk adimin varligi');
  assert.deepEqual([...res.changed.countries].sort(), ['LBN', 'SYR'], 'degisen kume adimlarin birlesimi');
  assert.deepEqual(s.countries.LBN.geometry, sq(35, 33));
  assert.deepEqual(s.countries.SYR.pending.geometry, sq(36, 33), 'herkese acik ulke taslakla degisir');
  assert.ok(!s.countries.SYR.geometry, 'ana alan yayina kadar ayni (orijinal sinir)');
  assert.deepEqual(s.countries.LBN.linked, [{ kind: 'country', id: 'SYR' }]);
  assert.deepEqual(res.data, { steps: 4, created: [] });
});

test('country:batch: baslik yoksa adimlardan iki dilli ozet kurulur', () => {
  const { s, admin, st } = setup();
  applyOp(s, admin, {
    kind: 'country:batch',
    steps: [
      { kind: 'country:update', code: 'SYR', patch: { pending: { hidden: true } } },
      { kind: 'item:update', id: st.id, patch: { geometry: sq(10, 10, 2) } },
      { kind: 'country:update', code: 'LBN', patch: { layerId: '', style: NEUTRAL, visibility: ADMIN_ONLY, hidden: true } },
    ],
  });
  const e = s.log.at(-1);
  assert.equal(e.title, 'Toprak değişikliği: Suriye, Eski Devlet, Lübnan');
  assert.equal(e.titleEn, 'Territory change: Syria, Eski Devlet, Lebanon', 'Natural Earth Ingilizce adi');
});

test('country:batch: ikinci adim duserse oturum birebir ayni (rev, gunluk, ulkeler, ogeler)', () => {
  const { s, admin, st } = setup();
  // ulke adimi gecer, oge adimi duser (oge yok)
  assertUntouched(s, () => applyOp(s, admin, {
    kind: 'country:batch',
    steps: [
      { kind: 'country:update', code: 'SYR', patch: { pending: { geometry: sq(36, 33) } } },
      { kind: 'item:update', id: 'i_yokboyleoge1', patch: { geometry: sq(1, 1) } },
    ],
  }), /2\. adım.*Öğe bulunamadı/);
  // yeni oge olusur, ulke sifirlanir, sonra gecersiz kodlu adim duser: oge de ulke de geri gelir
  assertUntouched(s, () => applyOp(s, admin, {
    kind: 'country:batch',
    steps: [
      { kind: 'item:create', item: { id: 'i_yenidevlet001', type: 'polygon', kind: 'state', layerId: st.layerId, title: 'Yeni', geometry: sq(20, 20) } },
      { kind: 'country:reset', code: 'SYR' },
      { kind: 'item:delete', id: st.id },
      { kind: 'country:update', code: '!!', patch: { hidden: true } },
    ],
  }), /4\. adım.*Geçersiz ülke kodu/);
  // renk etiketi yok: ucuncu adimda duser
  assertUntouched(s, () => applyOp(s, admin, {
    kind: 'country:batch',
    steps: [
      { kind: 'country:update', code: 'LBN', patch: { layerId: '', style: NEUTRAL, visibility: ADMIN_ONLY, geometry: sq(35, 33) } },
      { kind: 'item:update', id: st.id, patch: { geometry: sq(10, 10, 3) } },
      { kind: 'country:update', code: 'SYR', patch: { style: { paletteId: 'c_yokboyleetiket' } } },
    ],
  }), /3\. adım.*Lejant satırı/);
});

test('country:batch: s.items yeniden kurulsa bile (gizleme bagi temizligi) geri donus ayni nesneye', () => {
  const { s, admin, st } = setup();
  // eski oturumdaki gizleme bagi: ogenin linked'inde SYR hide; SYR'yi geri getirmek ogeyi yeniden yazar (clearHideLinks)
  applyOp(s, admin, { kind: 'country:update', code: 'SYR', patch: { hidden: true } });
  applyOp(s, admin, { kind: 'item:update', id: st.id, patch: { linked: [{ kind: 'country', id: 'SYR', hide: true }] } });
  assert.equal(s.items.find((i) => i.id === st.id).linked[0].hide, true);
  assertUntouched(s, () => applyOp(s, admin, {
    kind: 'country:batch',
    steps: [
      { kind: 'country:update', code: 'SYR', patch: { hidden: false } },
      { kind: 'item:delete', id: 'i_yokboyleoge2' },
    ],
  }), /2\. adım/);
  assert.equal(s.items.find((i) => i.id === st.id).linked[0].hide, true, 'bag geri geldi');
});

test('country:batch: izinsiz adim turu, bos liste, tavan ve bozuk baslik hicbir adimi calistirmaz', () => {
  const { s, admin, L } = setup();
  for (const kind of ['layer:create', 'country:batch', 'publish:linked', 'session:update', 'profile:delete', 'snapshot:restore']) {
    const before = structuredClone(s);
    assert.throws(() => applyOp(s, admin, {
      kind: 'country:batch',
      steps: [{ kind: 'country:update', code: 'SYR', patch: { hidden: true } }, { kind, id: L['Askeri Birlikler'] }],
    }), (e) => /izin verilmeyen/.test(e.message) && /not allowed/.test(e.messageEn));
    assert.deepStrictEqual(s, before, kind);
  }
  const before = structuredClone(s);
  for (const bad of [{ steps: [] }, { steps: 'x' }, {}, { steps: [null] }, { steps: [{ code: 'SYR' }] },
    { steps: Array.from({ length: BATCH_MAX_STEPS + 1 }, () => ({ kind: 'country:update', code: 'SYR', patch: {} })) },
    { steps: [{ kind: 'country:reset', code: 'SYR' }], title: { x: 1 } }]) {
    assert.throws(() => applyOp(s, admin, { kind: 'country:batch', ...bad }), (e) => typeof e.messageEn === 'string');
  }
  assert.deepStrictEqual(s, before);
  assert.ok(OP_KINDS.includes('country:batch'));
  assert.deepEqual(BATCH_STEP_KINDS, ['country:update', 'country:reset', 'item:create', 'item:update', 'item:delete', 'items:delete', 'layer:delete', 'gov:join', 'gov:share']); // SPEC-v40 B-01: gov:join; SPEC-v41 4: gov:share; SPEC-v47 A1: items:delete, layer:delete
});

test('country:batch: delege ve gozlemci gonderemez', () => {
  const { s, d } = setup();
  const obs = s.profiles[s.profiles.push(makeProfile({ username: 'g', displayName: 'Gözlemci', role: 'observer', passHash: FAKE_HASH })) - 1];
  const before = structuredClone(s);
  for (const p of [d, obs]) {
    assert.throws(() => applyOp(s, p, {
      kind: 'country:batch', steps: [{ kind: 'item:create', item: { type: 'polygon', layerId: s.layers[0].id, geometry: sq(1, 1) } }],
    }), (e) => /Kriz Masası/.test(e.message) && /Crisis Staff/.test(e.messageEn));
  }
  assert.deepStrictEqual(s, before);
});

test('country:batch: yeni ogenin kimligi istemciden; kullanimdaysa islem duser', () => {
  const { s, admin, st } = setup();
  const res = applyOp(s, admin, {
    kind: 'country:batch',
    steps: [
      { kind: 'item:create', item: { id: 'i_bolunenparca1', type: 'polygon', kind: 'state', layerId: st.layerId, title: 'Parça', geometry: sq(10.5, 10) } },
      { kind: 'item:update', id: st.id, patch: { geometry: sq(10, 10, 0.5), linked: [{ kind: 'item', id: 'i_bolunenparca1' }] } },
      { kind: 'item:update', id: 'i_bolunenparca1', patch: { linked: [{ kind: 'item', id: st.id }] } },
    ],
  });
  assert.deepEqual(res.data.created, ['i_bolunenparca1']);
  assert.deepEqual(s.items.find((i) => i.id === 'i_bolunenparca1').linked, [{ kind: 'item', id: st.id }]);
  assertUntouched(s, () => applyOp(s, admin, {
    kind: 'country:batch',
    steps: [{ kind: 'item:create', item: { id: st.id, type: 'polygon', layerId: st.layerId, geometry: sq(1, 1) } }],
  }), /1\. adım.*kimliği/);
});

test('country:batch: taslak kurali degismez, delege yayina kadar eski haritayi gorur', () => {
  const { s, admin, d } = setup();
  const before = viewFor(s, d);
  applyOp(s, admin, {
    kind: 'country:batch',
    title: 'Birleştirdi: Lübnan → Suriye',
    steps: [
      { kind: 'country:update', code: 'SYR', patch: { pending: { geometry: sq(35, 33, 2) } } },
      { kind: 'country:update', code: 'LBN', patch: { layerId: '', style: NEUTRAL, visibility: PUBLIC, draftOnly: true, pending: { hidden: true } } },
      { kind: 'country:update', code: 'SYR', patch: { linked: [{ kind: 'country', id: 'LBN' }] } },
      { kind: 'country:update', code: 'LBN', patch: { linked: [{ kind: 'country', id: 'SYR' }] } },
    ],
  });
  const after = viewFor(s, d);
  assert.deepEqual(after.countries.SYR, before.countries.SYR, 'delege SYR icin ayni kaydi gorur');
  assert.ok(!after.countries.LBN || !after.countries.LBN.hidden, 'LBN delegede gizlenmedi');
  const raw = JSON.stringify(after.countries);
  assert.ok(!raw.includes('pending') && !raw.includes('linked'), 'taslak ve bag delegeye gitmez');
  assert.equal(s.log.at(-1).titleEn, 'Birleştirdi: Lübnan → Suriye', 'tek baslik iki dilde de');
  // yayin: tek publish:linked ikisini birden uygular
  applyOp(s, admin, { kind: 'publish:linked', entityKind: 'country', id: 'SYR', visibility: PUBLIC });
  const pub = viewFor(s, d);
  assert.deepEqual(pub.countries.SYR.geometry, sq(35, 33, 2));
  assert.equal(pub.countries.LBN.hidden, true);
});

// ---------------------------------------------------------------- canli

async function withServer(fn) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-v7-toprak-'));
  const srv = await startServer({ port: 0, host: '127.0.0.1', dataDir, quiet: true, backupIntervalMs: 0 });
  const base = `http://127.0.0.1:${srv.port}`;
  const socks = [];
  const post = async (url, body) => {
    const res = await fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await res.json();
    assert.ok(res.ok, `${url}: ${data.error}`);
    return data;
  };
  const connect = (token) => new Promise((resolve, reject) => {
    const sock = ioc(base, { auth: { token }, query: { zt: token }, transports: ['websocket'], reconnection: false, forceNew: true });
    const c = { sock, msgs: [] };
    sock.onAny((event, data) => c.msgs.push({ event, data }));
    c.op = (kind, payload = {}) => new Promise((r) => sock.emit('op', { kind, ...payload }, r));
    c.ok = async (kind, payload) => {
      const r = await c.op(kind, payload);
      assert.equal(r.ok, true, `${kind}: ${r.error}`);
      return r.data;
    };
    c.patches = (from = 0) => c.msgs.slice(from).filter((m) => m.event === 'patch').map((m) => m.data);
    sock.once('state', () => resolve(c));
    sock.once('connect_error', reject);
    socks.push(sock);
  });
  try {
    const created = await post('/api/sessions', { name: 'Canlı toprak', adminUsername: 'masa', adminPassword: 'v7-sifre-123' });
    const admin = await connect(created.token);
    const layer = (await admin.ok('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } })).layer;
    await admin.ok('profile:create', { username: 'delege', password: 'v7-sifre-456', role: 'delegate', canEdit: true });
    const logged = await post('/api/login', { code: created.code, username: 'delege', password: 'v7-sifre-456' });
    const delegate = await connect(logged.token);
    await fn({ srv, admin, delegate, layer, created });
  } finally {
    for (const sock of socks) sock.disconnect();
    await srv.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

test('canli: tek yayin, delegeye suzulu; dusen islem yayin ve rev uretmez; delege gonderemez', async () => {
  await withServer(async ({ srv, admin, delegate, layer, created }) => {
    const s = () => srv.db.get(created.sessionId);
    await admin.ok('country:update', { code: 'SYR', patch: { name: 'Suriye', nameEn: 'Syria', visibility: PUBLIC, style: NEUTRAL } });
    const giver = (await admin.ok('item:create', { item: { type: 'polygon', kind: 'state', layerId: layer.id, title: 'Açık Devlet', geometry: sq(10, 10, 2), visibility: PUBLIC } })).item;
    await bariyerler(admin, delegate);
    const rev0 = s().rev;
    const markA = admin.msgs.length;
    const markD = delegate.msgs.length;
    // toprak aktar: acik devletten yeni (yalniz Kriz Masasi) devlete; acik devletin kalan siniri herkese
    const data = await admin.ok('country:batch', {
      title: 'Toprak aktardı: Açık Devlet → Gizli Devlet',
      titleEn: 'Transferred territory: Açık Devlet → Gizli Devlet',
      steps: [
        { kind: 'item:create', item: { id: 'i_gizlidevlet01', type: 'polygon', kind: 'state', layerId: layer.id, title: 'Gizli Devlet', geometry: sq(11, 10), visibility: ADMIN_ONLY } },
        { kind: 'item:update', id: giver.id, patch: { geometry: sq(10, 10) } },
        { kind: 'item:update', id: 'i_gizlidevlet01', patch: { linked: [{ kind: 'item', id: giver.id }] } },
        { kind: 'item:update', id: giver.id, patch: { linked: [{ kind: 'item', id: 'i_gizlidevlet01' }] } },
      ],
    });
    assert.deepEqual(data.created, ['i_gizlidevlet01']);
    await bariyerler(admin, delegate);
    assert.equal(s().rev, rev0 + 1, 'tek rev');
    const pa = admin.patches(markA).filter((p) => p.items);
    assert.equal(pa.length, 1, 'Kriz Masasina tek yama');
    assert.deepEqual(pa[0].items.upsert.map((x) => x.id).sort(), [giver.id, 'i_gizlidevlet01'].sort());
    const pd = delegate.patches(markD).filter((p) => p.items);
    assert.equal(pd.length, 1, 'delegeye tek yama');
    assert.deepEqual(pd[0].items.upsert.map((x) => x.id), [giver.id], 'gizli yeni devlet delegeye gitmez');
    assert.deepEqual(pd[0].items.upsert[0].geometry, sq(10, 10));
    const rawD = JSON.stringify(delegate.msgs.slice(markD));
    assert.ok(!rawD.includes('i_gizlidevlet01') && !rawD.includes('Gizli Devlet') && !rawD.includes('"linked"'), 'gizli devletin adi, kimligi ve bag delegeye sizmaz');
    const logs = admin.patches(markA).flatMap((p) => p.log || []).filter((e) => e.action === 'country:batch');
    assert.equal(logs.length, 1, 'gunlukte tek satir');
    assert.equal(logs[0].title, 'Toprak aktardı: Açık Devlet → Gizli Devlet');

    // dusen islem: ikinci adim (olmayan oge) sunucuda duser; hic yama yok, rev ve durum ayni.
    // Onceki islemin diske yazimi (savedAt ve Kriz Masasina kayit yamasi) once biter: karsilastirmaya karismaz
    await srv.db.flush();
    await bariyerler(admin, delegate);
    const snap = structuredClone(s());
    const markA2 = admin.msgs.length;
    const markD2 = delegate.msgs.length;
    const bad = await admin.op('country:batch', {
      steps: [
        { kind: 'country:update', code: 'SYR', patch: { geometry: sq(36, 33) } },
        { kind: 'item:delete', id: 'i_yokboyleoge9' },
      ],
    });
    assert.equal(bad.ok, false);
    assert.match(bad.error, /2\. adım/);
    assert.match(bad.errorEn, /step 2.*did not change/);
    await bariyerler(admin, delegate);
    assert.deepStrictEqual(s(), snap, 'sunucudaki oturum birebir ayni');
    assert.equal(admin.patches(markA2).length, 0, 'Kriz Masasina yama yok');
    assert.equal(delegate.patches(markD2).length, 0, 'delegeye yama yok');

    // delege gonderemez
    const del = await delegate.op('country:batch', { steps: [{ kind: 'item:update', id: giver.id, patch: { geometry: sq(0, 0) } }] });
    assert.equal(del.ok, false);
    assert.match(del.errorEn, /Crisis Staff/);
    assert.deepStrictEqual(s(), snap);
  });
});
