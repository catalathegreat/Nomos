// Kapanis turu [S] testleri (docs/denetim/son-kabul.md Y-1, O-3, D-1, D-2; son-guvenlik.md Y-1):
// publish:linked bagli kumeyi gecisli kapanisla yayinlar, ulke bagindaki hide:true birlestirmeyi yayina erteler,
// canEdit'siz delege silemez, gunlukte ulke kodu yerine ad, delegenin bos/etkisiz yamasi rev ve gunluk uretmez.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { io as ioc } from 'socket.io-client';
import { startServer } from '../../server/index.js';
import { applyOp, newSessionData, makeProfile, PUBLISH_LINKED_MAX } from '../../server/ops.js';
import { buildFullState } from '../../server/realtime.js';
import { countryNameOf, loadCountryNames } from '../../server/country-names.js';
import { normalizeLinked } from '../../shared/schema.js';
import { filterStateFor } from '../../shared/visibility.js';
import { bariyer, bariyerler } from '../yardimcilar/bekle.js';

const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const square = (x = 30, y = 48) => ({
  type: 'Polygon', coordinates: [[[x, y], [x + 1, y], [x + 1, y + 1], [x, y + 1], [x, y]]],
});
const ADMIN_VIS = { mode: 'admin' };
const PUBLIC_VIS = { mode: 'public' };

function opsSetup() {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Kapanış', admin });
  const d = makeProfile({ username: 'd', displayName: 'Delege', role: 'delegate', passHash: FAKE_HASH, canEdit: true });
  s.profiles.push(d);
  const pub = applyOp(s, admin, { kind: 'layer:create', layer: { name: 'Açık', visibility: PUBLIC_VIS } }).data.layer;
  return { s, admin, d, pub };
}

const profileOf = (s, id) => s.profiles.find((p) => p.id === id);
const view = (s, p) => filterStateFor(buildFullState(s), p);
const tryOp = (s, p, op) => {
  try { return { ok: true, res: applyOp(s, p, op) }; } catch (e) { return { ok: false, error: e.message, errorEn: e.messageEn }; }
};

// Denetimdeki zincir: Toprak aktar (RUS <-> UKR) sonra Bol (UKR <-> oge); RUS.linked hala yalniz [UKR]
function chainSetup() {
  const o = opsSetup();
  const { s, admin, pub } = o;
  applyOp(s, admin, { kind: 'country:update', code: 'RUS', patch: { visibility: ADMIN_VIS, linked: [{ kind: 'country', id: 'UKR' }] } });
  const area = applyOp(s, admin, {
    kind: 'item:create', item: { type: 'polygon', layerId: pub.id, title: 'Ukrayna (ayrılan bölge)', geometry: square(), visibility: ADMIN_VIS },
  }).data.item;
  applyOp(s, admin, {
    kind: 'country:update', code: 'UKR', patch: { visibility: ADMIN_VIS, linked: [{ kind: 'country', id: 'RUS' }, { kind: 'item', id: area.id }] },
  });
  applyOp(s, admin, { kind: 'item:update', id: area.id, patch: { linked: [{ kind: 'country', id: 'UKR' }] } });
  return { ...o, area };
}

// ---------------------------------------------------------------- Y-1 gecisli kapanis

test('kapanis Y-1: publish:linked zinciri gecisli izler (RUS -> UKR -> bolge); tek rev, tek gunluk kaydi', () => {
  const { s, admin, d, area } = chainSetup();
  const rev = s.rev;
  const logLen = s.log.length;
  const res = applyOp(s, admin, { kind: 'publish:linked', entityKind: 'country', id: 'RUS', visibility: PUBLIC_VIS });
  assert.equal(s.rev, rev + 1);
  assert.equal(s.log.length, logLen + 1);
  assert.equal(res.data.count, 3);
  assert.equal(res.data.skipped, 0);
  assert.deepEqual(res.data.published.map((x) => `${x.kind}:${x.id}`), ['country:RUS', 'country:UKR', `item:${area.id}`]);
  assert.equal(s.items.find((i) => i.id === area.id).visibility.mode, 'public');
  const v = view(s, d);
  assert.deepEqual(Object.keys(v.countries).sort(), ['RUS', 'UKR']);
  assert.deepEqual(v.items.map((i) => i.id), [area.id]);
  // Baglar korunur; delege gormez
  assert.equal(s.countries.RUS.linked.length, 1);
  assert.equal(JSON.stringify(v).includes('"linked"'), false);
});

test('kapanis Y-1: dongu ve oz-dongu sonsuz donmez; zincirin her ucundan ayni kume; eksik bag bir kez sayilir', () => {
  const { s, admin, area } = chainSetup();
  // Dongu: bolge -> RUS da baglansin; olmayan oge iki varliktan isaretlensin
  applyOp(s, admin, {
    kind: 'item:update', id: area.id, patch: { linked: [{ kind: 'country', id: 'UKR' }, { kind: 'country', id: 'RUS' }, { kind: 'item', id: 'i_yokboyle0001' }] },
  });
  applyOp(s, admin, {
    kind: 'country:update', code: 'RUS', patch: { linked: [{ kind: 'country', id: 'UKR' }, { kind: 'item', id: 'i_yokboyle0001' }] },
  });
  const res = applyOp(s, admin, { kind: 'publish:linked', entityKind: 'item', id: area.id, visibility: ADMIN_VIS });
  assert.equal(res.readOnly, true, 'hepsi zaten admin');
  assert.equal(res.data.published.length, 3);
  assert.equal(res.data.skipped, 1);
  const res2 = applyOp(s, admin, { kind: 'publish:linked', entityKind: 'item', id: area.id, visibility: PUBLIC_VIS });
  assert.equal(res2.data.count, 3);
  for (const code of ['RUS', 'UKR']) assert.equal(s.countries[code].visibility.mode, 'public');
});

test(`kapanis Y-1: bagli kume ${PUBLISH_LINKED_MAX} varligi asarsa hicbir sey yazilmaz (yarim yayin yok)`, () => {
  const { s, admin, pub } = opsSetup();
  // 201 ogelik zincir: her oge bir sonrakine bagli
  const ids = [];
  for (let i = 0; i <= PUBLISH_LINKED_MAX; i++) {
    ids.push(applyOp(s, admin, {
      kind: 'item:create', item: { type: 'marker', layerId: pub.id, title: `Z${i}`, geometry: { type: 'Point', coordinates: [30, 48] }, visibility: ADMIN_VIS },
    }).data.item.id);
  }
  for (let i = 0; i < ids.length - 1; i++) {
    applyOp(s, admin, { kind: 'item:update', id: ids[i], patch: { linked: [{ kind: 'item', id: ids[i + 1] }] } });
  }
  const rev = s.rev;
  const r = tryOp(s, admin, { kind: 'publish:linked', entityKind: 'item', id: ids[0], visibility: PUBLIC_VIS });
  assert.equal(r.ok, false);
  assert.match(r.error, /en fazla 200/);
  assert.match(r.errorEn, /at most 200/);
  assert.equal(s.rev, rev);
  assert.equal(s.items.filter((i) => i.visibility.mode === 'public').length, 0);
  // Tam 200 varlik sinirin icinde
  const ok = applyOp(s, admin, { kind: 'publish:linked', entityKind: 'item', id: ids[1], visibility: PUBLIC_VIS });
  assert.equal(ok.data.count, PUBLISH_LINKED_MAX);
});

// ---------------------------------------------------------------- O-3 hide

test('kapanis O-3: normalizeLinked entityKind ve hide alir; hide yalniz ulke icin ve yalniz true; tekrarda hide kalir', () => {
  assert.deepEqual(normalizeLinked([
    { entityKind: 'country', id: 'ukr', hide: true },
    { kind: 'country', id: 'UKR' },
    { entityKind: 'item', kind: 'country', id: 'i_abcdef123456', hide: true },
    { kind: 'country', id: 'RUS', hide: 'evet' },
    { kind: 'country', id: 'GEO' },
    { kind: 'country', id: 'GEO', hide: true },
    { entityKind: 'layer', id: 'l_abcdef123456' },
  ]), [
    { kind: 'country', id: 'UKR', hide: true },
    { kind: 'item', id: 'i_abcdef123456' },
    { kind: 'country', id: 'RUS' },
    { kind: 'country', id: 'GEO', hide: true },
  ]);
});

test('kapanis O-3: birlestirme sonrasi yayina kadar hedef ulke delegede kalir; yayin hide:true ulkeyi birlikte gizler', () => {
  const { s, admin, d, pub } = opsSetup();
  // UKR yayinlanmis
  applyOp(s, admin, { kind: 'country:update', code: 'UKR', patch: { name: 'Ukrayna', visibility: PUBLIC_VIS } });
  // Istemcinin yeni birlestirme akisi: birlesik sonuc gizli baslar, UKR'ye hide bagi koyar, UKR'ye dokunmaz
  const merged = applyOp(s, admin, {
    kind: 'item:create',
    item: {
      type: 'polygon', layerId: pub.id, title: 'Ukrayna (birleşik)', geometry: square(), visibility: ADMIN_VIS,
      linked: [{ entityKind: 'country', id: 'UKR', hide: true }],
    },
  }).data.item;
  assert.deepEqual(s.items.find((i) => i.id === merged.id).linked, [{ kind: 'country', id: 'UKR', hide: true }]);
  let v = view(s, d);
  assert.equal(v.countries.UKR.hidden, false, 'yayindan once delege Ukrayna\'yi gormeye devam eder');
  assert.equal(v.items.length, 0);
  const res = applyOp(s, admin, { kind: 'publish:linked', entityKind: 'item', id: merged.id, visibility: PUBLIC_VIS });
  assert.equal(res.data.count, 2, 'UKR gorunurlugu ayni olsa da hidden degisti');
  assert.deepEqual(res.data.published.find((x) => x.kind === 'country'), { kind: 'country', id: 'UKR', hidden: true });
  assert.equal(s.countries.UKR.hidden, true);
  assert.equal(s.countries.UKR.visibility.mode, 'public');
  v = view(s, d);
  assert.equal(v.countries.UKR.hidden, true);
  assert.deepEqual(v.items.map((i) => i.id), [merged.id]);
  assert.equal(JSON.stringify(v).includes('"hide"'), false);
  assert.equal(JSON.stringify(v).includes('"linked"'), false);
  // Tekrar: degisiklik yok
  assert.equal(applyOp(s, admin, { kind: 'publish:linked', entityKind: 'item', id: merged.id, visibility: PUBLIC_VIS }).readOnly, true);
});

test('kapanis O-3: hide bagi zincirin neresinde olursa olsun ve yayin hangi uctan baslarsa baslasin uygulanir', () => {
  const { s, admin, pub } = opsSetup();
  applyOp(s, admin, { kind: 'country:update', code: 'UKR', patch: { visibility: PUBLIC_VIS } });
  const merged = applyOp(s, admin, {
    kind: 'item:create',
    item: { type: 'polygon', layerId: pub.id, geometry: square(), visibility: ADMIN_VIS, linked: [{ kind: 'country', id: 'UKR', hide: true }] },
  }).data.item;
  applyOp(s, admin, { kind: 'country:update', code: 'UKR', patch: { linked: [{ kind: 'item', id: merged.id }] } });
  // UKR'nin kendisinden yayin: UKR kumenin baslangici, hide bagi bolgede
  const res = applyOp(s, admin, { kind: 'publish:linked', entityKind: 'country', id: 'UKR', visibility: { mode: 'custom', allowedProfiles: [], allowedGroups: [] } });
  assert.equal(res.data.count, 2);
  assert.equal(s.countries.UKR.hidden, true);
  assert.equal(s.countries.UKR.visibility.mode, 'custom');
  // country:update hide bagini da yazar (entityKind bicimi)
  applyOp(s, admin, { kind: 'country:update', code: 'RUS', patch: { linked: [{ entityKind: 'country', id: 'GEO', hide: true }] } });
  assert.deepEqual(s.countries.RUS.linked, [{ kind: 'country', id: 'GEO', hide: true }]);
});

// ---------------------------------------------------------------- guvenlik Y-1

test('kapanis guvenlik Y-1: canEdit geri alinan delege kendi ogesini silemez; editors silemez; canEdit varken siler', () => {
  const { s, admin, d, pub } = opsSetup();
  const mine = (title) => applyOp(s, profileOf(s, d.id), {
    kind: 'item:create', item: { type: 'marker', layerId: pub.id, title, geometry: { type: 'Point', coordinates: [30, 48] } },
  }).data.item;
  const n1 = mine('not1');
  const n2 = mine('not2');
  const adminItem = applyOp(s, admin, {
    kind: 'item:create', item: { type: 'marker', layerId: pub.id, title: 'A', geometry: { type: 'Point', coordinates: [30, 48] }, editors: [d.id] },
  }).data.item;
  // canEdit varken: kendi notunu siler, editors oldugu admin ogesini silemez
  assert.equal(tryOp(s, profileOf(s, d.id), { kind: 'item:delete', id: n1.id }).ok, true);
  const ed = tryOp(s, profileOf(s, d.id), { kind: 'item:delete', id: adminItem.id });
  assert.equal(ed.ok, false);
  assert.match(ed.errorEn, /only delete items you created/);
  applyOp(s, admin, { kind: 'profile:update', id: d.id, patch: { canEdit: false } });
  const rev = s.rev;
  const r = tryOp(s, profileOf(s, d.id), { kind: 'item:delete', id: n2.id });
  assert.equal(r.ok, false);
  assert.equal(r.error, 'Öğe silme yetkiniz yok');
  assert.equal(r.errorEn, 'You are not allowed to delete items');
  assert.equal(s.rev, rev);
  assert.ok(s.items.some((i) => i.id === n2.id));
  // Hala editors listesinde: baslik degistirebilir ama silemez
  assert.equal(tryOp(s, profileOf(s, d.id), { kind: 'item:update', id: adminItem.id, patch: { title: 'B' } }).ok, true);
  assert.equal(tryOp(s, profileOf(s, d.id), { kind: 'item:delete', id: adminItem.id }).ok, false);
});

// ---------------------------------------------------------------- D-1

test('kapanis D-1: gunlukte adsiz ulke degisikligi Natural Earth adiyla (TR/EN); verilen ad onde; bilinmeyen kod kodla', () => {
  assert.ok(loadCountryNames() > 200);
  assert.deepEqual(countryNameOf('UKR'), { name: 'Ukraine', nameTr: 'Ukrayna' });
  const { s, admin } = opsSetup();
  applyOp(s, admin, { kind: 'country:update', code: 'UKR', patch: { style: { color: '#ff0000' } } });
  assert.deepEqual([s.log.at(-1).title, s.log.at(-1).titleEn], ['Ukrayna', 'Ukraine']);
  applyOp(s, admin, { kind: 'country:update', code: 'RUS', patch: { name: 'Rusya Federasyonu' } });
  assert.deepEqual([s.log.at(-1).title, s.log.at(-1).titleEn], ['Rusya Federasyonu', 'Rusya Federasyonu']);
  applyOp(s, admin, { kind: 'publish:linked', entityKind: 'country', id: 'UKR', visibility: PUBLIC_VIS });
  assert.deepEqual([s.log.at(-1).action, s.log.at(-1).title, s.log.at(-1).titleEn], ['publish:linked', 'Ukrayna', 'Ukraine']);
  applyOp(s, admin, { kind: 'country:reset', code: 'UKR' });
  assert.deepEqual([s.log.at(-1).title, s.log.at(-1).titleEn], ['Ukrayna', 'Ukraine']);
  applyOp(s, admin, { kind: 'country:update', code: 'ZZ-9', patch: { style: { color: '#ff0000' } } });
  assert.deepEqual([s.log.at(-1).title, s.log.at(-1).titleEn], ['ZZ-9', 'ZZ-9']);
});

// ---------------------------------------------------------------- D-2

test('kapanis D-2: delegenin izinsiz ya da etkisiz yamasi rev/gunluk uretmez ve iki dilli hata doner', () => {
  const { s, admin, d, pub } = opsSetup();
  const item = applyOp(s, admin, {
    kind: 'item:create', item: { type: 'marker', layerId: pub.id, title: 'E', geometry: { type: 'Point', coordinates: [30, 48] }, editors: [d.id] },
  }).data.item;
  const other = applyOp(s, admin, { kind: 'layer:create', layer: { name: 'Diğer', visibility: PUBLIC_VIS } }).data.layer;
  const D = () => profileOf(s, d.id);
  const before = { rev: s.rev, log: s.log.length };
  for (const patch of [{ visibility: ADMIN_VIS }, { layerId: other.id }, { editors: [] }, { title: 'E' }, { visibility: ADMIN_VIS, title: 'E' }]) {
    const r = tryOp(s, D(), { kind: 'item:update', id: item.id, patch });
    assert.equal(r.ok, false, JSON.stringify(patch));
    assert.equal(r.error, 'Bu alanları değiştirme yetkiniz yok');
    assert.equal(r.errorEn, 'You are not allowed to change these fields');
  }
  assert.deepEqual({ rev: s.rev, log: s.log.length }, before);
  const cur = s.items.find((i) => i.id === item.id);
  assert.equal(cur.layerId, pub.id);
  assert.equal(cur.visibility.mode, 'inherit');
  // Izinli alan gercekten degisince yazilir (izinsiz alan yine yok sayilir)
  const ok = tryOp(s, D(), { kind: 'item:update', id: item.id, patch: { title: 'E2', layerId: other.id } });
  assert.equal(ok.ok, true);
  assert.equal(s.rev, before.rev + 1);
  assert.equal(s.items.find((i) => i.id === item.id).layerId, pub.id);
  // Kriz Masasi icin davranis degismedi: ayni deger yine yazilir
  assert.equal(tryOp(s, admin, { kind: 'item:update', id: item.id, patch: { title: 'E2' } }).ok, true);
});

// ---------------------------------------------------------------- canli sunucu

async function withServer(fn) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-kapanis-'));
  const srv = await startServer({ port: 0, host: '127.0.0.1', dataDir, quiet: true, backupIntervalMs: 0 });
  const base = `http://127.0.0.1:${srv.port}`;
  const socks = [];
  const api = {
    async http(method, url, body) {
      const res = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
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
    for (const so of socks) so.disconnect();
    await srv.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

test('kapanis (soket): zincir + hide tek yamada delegeye gider; yamada linked/hide yok; delege D-2 ve silme reddi', async () => {
  await withServer(async (api) => {
    const created = await api.http('POST', '/api/sessions', { name: 'Kapanış', adminUsername: 'masa', adminPassword: 'gizli123' });
    assert.equal(created.status, 201);
    const A = await api.connect(created.data.token);
    const prof = (await A.opOk('profile:create', { username: 'dela', password: 'pw-dela', role: 'delegate', canEdit: true })).profile;
    const dl = await api.http('POST', '/api/login', { code: created.data.code, username: 'dela', password: 'pw-dela' });
    const D = await api.connect(dl.data.token);
    const layer = (await A.opOk('layer:create', { layer: { name: 'Açık', visibility: PUBLIC_VIS } })).layer;
    // GEO yayinlanmis; birlesme hedefi
    await A.opOk('country:update', { code: 'GEO', patch: { visibility: PUBLIC_VIS } });
    await A.opOk('country:update', { code: 'RUS', patch: { visibility: ADMIN_VIS, linked: [{ kind: 'country', id: 'UKR' }] } });
    const area = (await A.opOk('item:create', { item: { type: 'polygon', layerId: layer.id, geometry: square(), visibility: ADMIN_VIS } })).item;
    await A.opOk('country:update', { code: 'UKR', patch: { visibility: ADMIN_VIS, linked: [{ kind: 'country', id: 'RUS' }, { kind: 'item', id: area.id }] } });
    await A.opOk('item:update', { id: area.id, patch: { linked: [{ kind: 'country', id: 'UKR' }, { entityKind: 'country', id: 'GEO', hide: true }] } });
    await bariyerler(A, D);
    const dFrom = D.msgs.length;
    const aFrom = A.msgs.length;
    const data = await A.opOk('publish:linked', { entityKind: 'country', id: 'RUS', visibility: PUBLIC_VIS });
    assert.equal(data.count, 4);
    await bariyerler(A, D);
    const dp = D.patches(dFrom);
    assert.equal(dp.length, 1, 'delegeye tek yama');
    assert.deepEqual(dp[0].countries.upsert.map((c) => c.code).sort(), ['GEO', 'RUS', 'UKR']);
    assert.equal(dp[0].countries.upsert.find((c) => c.code === 'GEO').hidden, true);
    assert.deepEqual(dp[0].items.upsert.map((i) => i.id), [area.id]);
    const raw = JSON.stringify(dp[0]);
    assert.equal(raw.includes('"linked"'), false);
    assert.equal(raw.includes('"hide"'), false);
    const ap = A.patches(aFrom).filter((p) => Number.isFinite(p.rev));
    assert.equal(ap.length, 1, 'admine tek yama');
    assert.deepEqual([ap[0].log[0].action, ap[0].log[0].title, ap[0].log[0].titleEn], ['publish:linked', 'Rusya', 'Russia']);

    // D-2 ve guvenlik Y-1 soket uzerinden
    const note = (await D.opOk('item:create', { item: { type: 'marker', layerId: layer.id, geometry: { type: 'Point', coordinates: [30, 48] } } })).item;
    const r1 = await D.op('item:update', { id: note.id, patch: { visibility: PUBLIC_VIS } });
    assert.equal(r1.ok, false);
    assert.equal(r1.errorEn, 'You are not allowed to change these fields');
    await A.opOk('profile:update', { id: prof.id, patch: { canEdit: false } });
    await bariyer(D);
    const r2 = await D.op('item:delete', { id: note.id });
    assert.equal(r2.ok, false);
    assert.equal(r2.errorEn, 'You are not allowed to delete items');
  });
});

test('kapanis B-1: elle yeniden gosterilen ulke sonraki yayinda yine gizlenmez (hide bagi temizlenir)', () => {
  const { s, admin, d } = opsSetup();
  applyOp(s, admin, { kind: 'country:update', code: 'UKR', patch: { name: 'Ukrayna', visibility: PUBLIC_VIS } });
  applyOp(s, admin, { kind: 'country:update', code: 'RUS', patch: { name: 'Rusya', visibility: { mode: 'admin' }, linked: [{ entityKind: 'country', id: 'UKR', hide: true }] } });
  applyOp(s, admin, { kind: 'publish:linked', entityKind: 'country', id: 'RUS', visibility: PUBLIC_VIS });
  assert.equal(s.countries.UKR.hidden, true, 'birlesme yayinla birlikte UKR gizlenir');
  // Kriz Masasi Ukrayna'yi elle geri getirir
  applyOp(s, admin, { kind: 'country:update', code: 'UKR', patch: { hidden: false } });
  assert.ok(!s.countries.RUS.linked.some((l) => l.id === 'UKR' && l.hide), 'hide bayragi kalkmali, bag kalabilir');
  applyOp(s, admin, { kind: 'publish:linked', entityKind: 'country', id: 'RUS', visibility: PUBLIC_VIS });
  assert.equal(s.countries.UKR.hidden, false, 'sonraki yayin UKR yi yeniden gizlememeli');
  assert.ok(view(s, d).countries.UKR && !view(s, d).countries.UKR.hidden);
});

test('T5: stil verilmeyen yeni ulke degisikligi notr baslar (kirmizi dolgu yok)', () => {
  const { s, admin } = opsSetup();
  applyOp(s, admin, { kind: 'country:update', code: 'SYR', patch: { name: 'Büyük Suriye' } });
  assert.equal(s.countries.SYR.style.fillOpacity, 0);
  assert.notEqual(s.countries.SYR.style.color, '#dc2626');
});

test('SPEC-v4 5: ulke baskenti secilir, gecersiz/null deger kaldirir, delege gorunurlugu ulkeyle ayni', () => {
  const { s, admin, d } = opsSetup();
  applyOp(s, admin, { kind: 'country:update', code: 'TUR', patch: { name: 'Osmanlı', capital: { name: 'İstanbul', nameEn: 'Istanbul', lat: 41.0082, lng: 28.9784 }, visibility: PUBLIC_VIS } });
  assert.deepEqual(s.countries.TUR.capital, { name: 'İstanbul', nameEn: 'Istanbul', lat: 41.0082, lng: 28.9784 });
  assert.equal(view(s, d).countries.TUR.capital.name, 'İstanbul');
  applyOp(s, admin, { kind: 'country:update', code: 'TUR', patch: { capital: { name: '', lat: 'x' } } });
  assert.equal(s.countries.TUR.capital, undefined, 'gecersiz baskent alani kaldirir');
  applyOp(s, admin, { kind: 'country:update', code: 'TUR', patch: { capital: { name: 'Konya', lat: 37.87, lng: 32.48 } } });
  applyOp(s, admin, { kind: 'country:update', code: 'TUR', patch: { capital: null } });
  assert.equal(s.countries.TUR.capital, undefined, 'null varsayilana dondurur');
  applyOp(s, admin, { kind: 'country:update', code: 'SYR', patch: { capital: { name: 'Halep', lat: 36.2, lng: 37.16 }, visibility: { mode: 'admin' } } });
  assert.equal(view(s, d).countries.SYR, undefined, 'gizli degisikligin baskenti delegeye gitmez');
});

test('Y-10: yalniz taslak tasiyan ulke kaydi yayina kadar delegeye hic gitmez; yayinda gercek kayit olur', () => {
  const { s, admin, d } = opsSetup();
  const geom = { type: 'Polygon', coordinates: [[[26, 40], [27, 40], [27, 41], [26, 40]]] };
  applyOp(s, admin, { kind: 'country:update', code: 'GRC', patch: { visibility: PUBLIC_VIS, draftOnly: true, pending: { hidden: true } } });
  applyOp(s, admin, { kind: 'country:update', code: 'TUR', patch: { visibility: PUBLIC_VIS, draftOnly: true, pending: { geometry: geom }, linked: [{ entityKind: 'country', id: 'GRC' }] } });
  assert.equal(view(s, d).countries.GRC, undefined, 'taslak kaydi delegenin listesine girmemeli');
  assert.equal(view(s, d).countries.TUR, undefined);
  assert.equal(s.countries.TUR.draftOnly, true);
  applyOp(s, admin, { kind: 'publish:linked', entityKind: 'country', id: 'TUR', visibility: PUBLIC_VIS });
  assert.equal(s.countries.TUR.draftOnly, undefined, 'yayinda isaret kalkar');
  assert.ok(view(s, d).countries.TUR, 'yayindan sonra delege gorur');
  assert.equal(view(s, d).countries.GRC.hidden, true);
});

test('Y-10: taslak kaydinda ana alan dogrudan degisince kayit gercek olur', () => {
  const { s, admin, d } = opsSetup();
  applyOp(s, admin, { kind: 'country:update', code: 'SYR', patch: { visibility: PUBLIC_VIS, draftOnly: true, pending: { name: 'X' } } });
  applyOp(s, admin, { kind: 'country:update', code: 'SYR', patch: { description: 'not' } });
  assert.equal(s.countries.SYR.draftOnly, undefined);
  assert.ok(view(s, d).countries.SYR);
  assert.equal(view(s, d).countries.SYR.pending, undefined, 'taslak yine gitmez');
});
