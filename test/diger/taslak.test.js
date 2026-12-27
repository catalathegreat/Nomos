// SPEC-v4 7 [S] testleri: ulke degisikliginde taslak (pending). Kriz Masasi taslagi hemen gorur, delege,
// gozlemci ve "delege gozuyle bak" gormez; publish:linked kapanistaki taslaklari tek rev ve tek yayinla uygular.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { io as ioc } from 'socket.io-client';
import { startServer } from '../../server/index.js';
import { applyOp, newSessionData, makeProfile } from '../../server/ops.js';
import { buildFullState } from '../../server/realtime.js';
import { normalizeCountryOverride, normalizeCountryPending, PENDING_KEYS } from '../../shared/schema.js';
import { filterStateFor } from '../../shared/visibility.js';
import { bariyerler } from '../yardimcilar/bekle.js';

const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const square = (x = 30, y = 48, w = 1) => ({
  type: 'Polygon', coordinates: [[[x, y], [x + w, y], [x + w, y + w], [x, y + w], [x, y]]],
});
const ADMIN_VIS = { mode: 'admin' };
const PUBLIC_VIS = { mode: 'public' };

function setup() {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Taslak', admin });
  const d = makeProfile({ username: 'd', displayName: 'Delege', role: 'delegate', passHash: FAKE_HASH, canEdit: true });
  const o = makeProfile({ username: 'o', displayName: 'Gözlemci', role: 'observer', passHash: FAKE_HASH });
  s.profiles.push(d, o);
  return { s, admin, d, o };
}

const view = (s, p) => filterStateFor(buildFullState(s), p);
const tryOp = (s, p, op) => {
  try { return { ok: true, res: applyOp(s, p, op) }; } catch (e) { return { ok: false, error: e.message, errorEn: e.messageEn }; }
};

// ---------------------------------------------------------------- sema

test('taslak: normalize yalniz izinli anahtarlari tutar; null degerler anlam tasir; bos taslak yazilmaz', () => {
  // v29 (SPEC-v29 3): ilin sahibi (owner) da taslaga girer; dort liste (PENDING_KEYS, iki DRAFT_KEYS, applyPending) birlikte
  // SPEC-v40 B-01: govInto (yayinda ulke durumu kime katilir) yalniz gizlemeyle birlikte durur ve ana alana gecmez
  assert.deepEqual(PENDING_KEYS, ['geometry', 'hidden', 'name', 'nameEn', 'style', 'capital', 'owner', 'govInto', 'govShare']); // SPEC-v41 4.3: govShare
  assert.deepEqual(normalizeCountryPending({ hidden: true, govInto: 'SYR' }), { hidden: true, govInto: 'SYR' });
  assert.deepEqual(normalizeCountryPending({ hidden: false, govInto: 'SYR' }), { hidden: false });
  assert.deepEqual(normalizeCountryPending({ hidden: true, govInto: 'yok' }), { hidden: true });
  const p = normalizeCountryPending({
    geometry: null, hidden: 'evet', name: 'Büyük Türkiye', capital: null, visibility: PUBLIC_VIS, linked: [], description: 'x', foo: 1,
  });
  assert.deepEqual(p, { geometry: null, hidden: true, name: 'Büyük Türkiye', capital: null });
  assert.equal(normalizeCountryPending({ foo: 1, visibility: PUBLIC_VIS }), null);
  assert.equal(normalizeCountryPending([]), null);
  assert.equal(normalizeCountryPending('x'), null);
  // Stil tam stile normalize edilir, baskent ana alandaki kuralla
  const q = normalizeCountryPending({ style: { color: '#ABC' }, capital: { name: 'Atina', nameEn: 'Athens', lat: 37.98, lng: 23.72 }, geometry: square() });
  assert.equal(q.style.color, '#aabbcc');
  assert.ok(Number.isFinite(q.style.fillOpacity));
  assert.deepEqual(q.capital, { name: 'Atina', nameEn: 'Athens', lat: 37.98, lng: 23.72 });
  assert.equal(q.geometry.type, 'Polygon');
  assert.equal(normalizeCountryPending({ capital: { name: '', lat: 'x' } }).capital, null);
  // Override normalizasyonu taslagi tasir; bos taslak alani hic yazmaz
  assert.equal(normalizeCountryOverride({ code: 'TUR', pending: { hidden: false } }).pending.hidden, false);
  assert.equal('pending' in normalizeCountryOverride({ code: 'TUR', pending: {} }), false);
  assert.equal('pending' in normalizeCountryOverride({ code: 'TUR' }), false);
  assert.throws(() => normalizeCountryPending({ geometry: { type: 'Point', coordinates: [1, 2] } }));
});

// ---------------------------------------------------------------- country:update

test('taslak: country:update pending nesnesini birlestirir, null siler; kismi stil ana stille birlesir', () => {
  const { s, admin } = setup();
  applyOp(s, admin, { kind: 'country:update', code: 'TUR', patch: { name: 'Türkiye', style: { color: '#123456', weight: 3 }, visibility: PUBLIC_VIS } });
  applyOp(s, admin, { kind: 'country:update', code: 'TUR', patch: { pending: { geometry: square(), name: 'Büyük Türkiye' } } });
  applyOp(s, admin, { kind: 'country:update', code: 'TUR', patch: { pending: { capital: null, style: { fillOpacity: 0.4 } } } });
  const p = s.countries.TUR.pending;
  assert.deepEqual(Object.keys(p).sort(), ['capital', 'geometry', 'name', 'style']);
  assert.equal(p.name, 'Büyük Türkiye');
  assert.equal(p.capital, null);
  assert.equal(p.style.color, '#123456', 'kismi taslak stili ana stilden tamamlanir');
  assert.equal(p.style.weight, 3);
  assert.equal(p.style.fillOpacity, 0.4);
  // Ana alanlar degismedi
  assert.equal(s.countries.TUR.name, 'Türkiye');
  assert.equal(s.countries.TUR.geometry, null);
  // Ikinci kismi stil eski taslak stilinin uzerine biner
  applyOp(s, admin, { kind: 'country:update', code: 'TUR', patch: { pending: { style: { color: '#654321' } } } });
  assert.equal(s.countries.TUR.pending.style.fillOpacity, 0.4);
  assert.equal(s.countries.TUR.pending.style.color, '#654321');
  // Taslagi at
  applyOp(s, admin, { kind: 'country:update', code: 'TUR', patch: { pending: null } });
  assert.equal('pending' in s.countries.TUR, false);
  // Gecersiz taslak
  const bad = tryOp(s, admin, { kind: 'country:update', code: 'TUR', patch: { pending: 'gizle' } });
  assert.equal(bad.ok, false);
  assert.equal(bad.errorEn, 'The draft data is invalid');
  const badGeo = tryOp(s, admin, { kind: 'country:update', code: 'TUR', patch: { pending: { geometry: { type: 'Point', coordinates: [1, 2] } } } });
  assert.equal(badGeo.ok, false);
  // Bilinmeyen lejant satiri (renk etiketi) taslakta da reddedilir
  const badPal = tryOp(s, admin, { kind: 'country:update', code: 'TUR', patch: { pending: { style: { paletteId: 'c_yokboyle' } } } });
  assert.equal(badPal.ok, false);
  assert.equal(badPal.errorEn, 'Legend row not found');
});

test('taslak: yalniz taslak degisince updatedAt (delegenin gordugu kopya) degismez', () => {
  const { s, admin, d } = setup();
  applyOp(s, admin, { kind: 'country:update', code: 'GRC', patch: { name: 'Yunanistan', visibility: PUBLIC_VIS } });
  s.countries.GRC = { ...s.countries.GRC, updatedAt: 1000 };
  const before = JSON.stringify(view(s, d).countries.GRC);
  applyOp(s, admin, { kind: 'country:update', code: 'GRC', patch: { pending: { hidden: true } } });
  assert.equal(s.countries.GRC.updatedAt, 1000);
  assert.equal(JSON.stringify(view(s, d).countries.GRC), before);
  applyOp(s, admin, { kind: 'country:update', code: 'GRC', patch: { description: 'açık değişiklik' } });
  assert.notEqual(s.countries.GRC.updatedAt, 1000);
});

test('taslak: "Haritaya geri getir" (hidden:false) taslaktaki gizlemeyi de kaldirir', () => {
  const { s, admin } = setup();
  applyOp(s, admin, { kind: 'country:update', code: 'GRC', patch: { visibility: PUBLIC_VIS, pending: { hidden: true, name: 'X' } } });
  applyOp(s, admin, { kind: 'country:update', code: 'GRC', patch: { hidden: false } });
  assert.deepEqual(s.countries.GRC.pending, { name: 'X' });
  // Ayni istekte taslak hidden'i acikca verilmisse o kazanir
  applyOp(s, admin, { kind: 'country:update', code: 'GRC', patch: { hidden: false, pending: { hidden: true } } });
  assert.equal(s.countries.GRC.pending.hidden, true);
});

// ---------------------------------------------------------------- sizinti

test('taslak: pending delegeye, gozlemciye ve delege gozuyle bak gorunumune gitmez; admin gorur', () => {
  const { s, admin, d, o } = setup();
  applyOp(s, admin, { kind: 'country:update', code: 'TUR', patch: { visibility: PUBLIC_VIS, pending: { geometry: square(), name: 'Gizli Ad', capital: { name: 'Atina', lat: 37.98, lng: 23.72 } } } });
  const full = buildFullState(s);
  assert.equal(filterStateFor(full, admin).countries.TUR.pending.name, 'Gizli Ad');
  for (const p of [d, o]) {
    const v = filterStateFor(full, p);
    assert.ok(v.countries.TUR, 'ulke degisikligi gorunur');
    assert.equal('pending' in v.countries.TUR, false);
    const raw = JSON.stringify(v);
    assert.equal(raw.includes('Gizli Ad'), false);
    assert.equal(raw.includes('Atina'), false);
    assert.equal(raw.includes('"pending"'), false);
  }
  // Istemcinin "delege gozuyle bak" kipi ayni fonksiyonu admin istemcisindeki tam durumla cagirir
  const asDelegate = filterStateFor(filterStateFor(full, admin), d);
  assert.equal(JSON.stringify(asDelegate).includes('"pending"'), false);
  // Ham durum degismedi (redaksiyon kopya uzerinde)
  assert.equal(s.countries.TUR.pending.name, 'Gizli Ad');
});

// ---------------------------------------------------------------- yayin

test('taslak: publish:linked kapanistaki taslaklari uygular ve siler; tek rev, tek gunluk kaydi', () => {
  const { s, admin, d } = setup();
  applyOp(s, admin, { kind: 'country:update', code: 'TUR', patch: { name: 'Türkiye', capital: { name: 'Konya', lat: 37.87, lng: 32.48 }, visibility: PUBLIC_VIS } });
  applyOp(s, admin, { kind: 'country:update', code: 'SYR', patch: { visibility: PUBLIC_VIS } });
  applyOp(s, admin, {
    kind: 'country:update', code: 'TUR',
    patch: { linked: [{ kind: 'country', id: 'SYR' }], pending: { geometry: square(36, 36, 2), name: 'Büyük Türkiye', nameEn: 'Greater Turkey', capital: null, style: { color: '#336699' } } },
  });
  applyOp(s, admin, { kind: 'country:update', code: 'SYR', patch: { linked: [{ kind: 'country', id: 'TUR' }], pending: { geometry: square(38, 33) } } });
  // Yayin oncesi delege eski hali gorur
  const v0 = view(s, d);
  assert.equal(v0.countries.TUR.name, 'Türkiye');
  assert.equal(v0.countries.TUR.geometry, null);
  assert.equal(v0.countries.TUR.capital.name, 'Konya');
  const rev = s.rev;
  const logLen = s.log.length;
  // Gorunurluk zaten herkese acik: yayin yine de taslagi uygular (readOnly degil)
  const res = applyOp(s, admin, { kind: 'publish:linked', entityKind: 'country', id: 'TUR', visibility: PUBLIC_VIS });
  assert.equal(res.readOnly, false);
  assert.equal(s.rev, rev + 1);
  assert.equal(s.log.length, logLen + 1);
  assert.deepEqual(res.data.applied.sort(), ['SYR', 'TUR']);
  assert.deepEqual([...res.changed.countries].sort(), ['SYR', 'TUR']);
  const tur = s.countries.TUR;
  assert.equal('pending' in tur, false);
  assert.equal('pending' in s.countries.SYR, false);
  assert.equal(tur.name, 'Büyük Türkiye');
  assert.equal(tur.nameEn, 'Greater Turkey');
  assert.equal(tur.geometry.type, 'Polygon');
  assert.equal(tur.style.color, '#336699');
  assert.equal('capital' in tur, false, 'capital:null varsayilana dondurur');
  assert.equal(s.countries.SYR.geometry.coordinates[0][0][0], 38);
  // Delege yeni hali gorur
  const v1 = view(s, d);
  assert.equal(v1.countries.TUR.name, 'Büyük Türkiye');
  assert.equal(v1.countries.TUR.capital, undefined);
  assert.equal(v1.countries.SYR.geometry.coordinates[0][0][0], 38);
  // Ikinci yayin: taslak yok, gorunurluk ayni -> hicbir sey yazilmaz
  assert.equal(applyOp(s, admin, { kind: 'publish:linked', entityKind: 'country', id: 'TUR', visibility: PUBLIC_VIS }).readOnly, true);
});

test('taslak: geometry:null taslagi yayinda orijinal sinira dondurur; gorunurluk de birlikte degisir', () => {
  const { s, admin, d } = setup();
  applyOp(s, admin, { kind: 'country:update', code: 'IRQ', patch: { geometry: square(44, 33), visibility: ADMIN_VIS, pending: { geometry: null } } });
  assert.equal(view(s, d).countries.IRQ, undefined);
  applyOp(s, admin, { kind: 'publish:linked', entityKind: 'country', id: 'IRQ', visibility: PUBLIC_VIS });
  assert.equal(s.countries.IRQ.geometry, null);
  assert.equal(s.countries.IRQ.visibility.mode, 'public');
  assert.equal(view(s, d).countries.IRQ.geometry, null);
});

test('taslak: taslagi at (pending null) delegenin gordugunu degistirmez, sonraki yayin bos gecer', () => {
  const { s, admin, d } = setup();
  applyOp(s, admin, { kind: 'country:update', code: 'GRC', patch: { name: 'Yunanistan', visibility: PUBLIC_VIS } });
  const before = JSON.stringify(view(s, d).countries.GRC);
  applyOp(s, admin, { kind: 'country:update', code: 'GRC', patch: { pending: { hidden: true, name: 'Yok' } } });
  applyOp(s, admin, { kind: 'country:update', code: 'GRC', patch: { pending: null } });
  assert.equal('pending' in s.countries.GRC, false);
  assert.equal(JSON.stringify(view(s, d).countries.GRC), before);
  const res = applyOp(s, admin, { kind: 'publish:linked', entityKind: 'country', id: 'GRC', visibility: PUBLIC_VIS });
  assert.equal(res.readOnly, true);
  assert.equal(s.countries.GRC.hidden, false);
  assert.equal(s.countries.GRC.name, 'Yunanistan');
});

test('taslak: birlesmede kaldirilan ulke admin icin hemen gizli (pending.hidden), delege icin yayina kadar gorunur', () => {
  const { s, admin, d, o } = setup();
  applyOp(s, admin, { kind: 'country:update', code: 'TUR', patch: { name: 'Türkiye', visibility: PUBLIC_VIS } });
  applyOp(s, admin, { kind: 'country:update', code: 'GRC', patch: { name: 'Yunanistan', visibility: PUBLIC_VIS } });
  // Istemcinin yeni birlestirme akisi: iki ulke de herkese acik oldugu icin degisiklik taslaklara yazilir
  applyOp(s, admin, { kind: 'country:update', code: 'TUR', patch: { linked: [{ entityKind: 'country', id: 'GRC' }], pending: { geometry: square(20, 35, 25) } } });
  applyOp(s, admin, { kind: 'country:update', code: 'GRC', patch: { linked: [{ entityKind: 'country', id: 'TUR' }], pending: { hidden: true } } });
  // Kriz Masasi: etkin hal { ...ov, ...ov.pending } gizli
  const adminView = view(s, admin);
  assert.equal({ ...adminView.countries.GRC, ...adminView.countries.GRC.pending }.hidden, true);
  assert.equal(adminView.countries.GRC.hidden, false, 'ana alan yayina kadar degismez');
  // Delege ve gozlemci: Yunanistan duruyor, Turkiye eski sinirda
  for (const p of [d, o]) {
    const v = view(s, p);
    assert.equal(v.countries.GRC.hidden, false);
    assert.equal(v.countries.TUR.geometry, null);
    assert.equal(JSON.stringify(v).includes('"pending"'), false);
  }
  const rev = s.rev;
  const res = applyOp(s, admin, { kind: 'publish:linked', entityKind: 'country', id: 'TUR', visibility: PUBLIC_VIS });
  assert.equal(s.rev, rev + 1);
  assert.deepEqual(res.data.published, [{ kind: 'country', id: 'TUR' }, { kind: 'country', id: 'GRC', hidden: true }]);
  assert.equal(s.countries.GRC.hidden, true);
  assert.equal(s.countries.TUR.geometry.type, 'Polygon');
  const v = view(s, d);
  assert.equal(v.countries.GRC.hidden, true);
  assert.equal(v.countries.TUR.geometry.type, 'Polygon');
});

test('taslak: eski hide baglari taslakla ayni kumede calismaya devam eder', () => {
  const { s, admin, d } = setup();
  applyOp(s, admin, { kind: 'country:update', code: 'CYP', patch: { visibility: PUBLIC_VIS } });
  applyOp(s, admin, { kind: 'country:update', code: 'GRC', patch: { visibility: PUBLIC_VIS } });
  // Eski istemci bicimi: hide bagi; yeni bicim: taslak
  applyOp(s, admin, {
    kind: 'country:update', code: 'TUR',
    patch: { visibility: ADMIN_VIS, linked: [{ kind: 'country', id: 'CYP', hide: true }, { kind: 'country', id: 'GRC' }] },
  });
  applyOp(s, admin, { kind: 'country:update', code: 'GRC', patch: { pending: { hidden: true } } });
  assert.equal(view(s, d).countries.CYP.hidden, false);
  assert.equal(view(s, d).countries.GRC.hidden, false);
  const res = applyOp(s, admin, { kind: 'publish:linked', entityKind: 'country', id: 'TUR', visibility: PUBLIC_VIS });
  assert.equal(s.countries.CYP.hidden, true);
  assert.equal(s.countries.GRC.hidden, true);
  assert.deepEqual(res.data.applied, ['GRC']);
  assert.ok(res.data.published.every((x) => x.id === 'TUR' || x.hidden === true));
});

test('taslak: renk etiketi silinince taslak stilindeki bag da cozulur; ana kopya degismezse updatedAt kalir', () => {
  const { s, admin } = setup();
  const tag = applyOp(s, admin, { kind: 'palette:create', entry: { name: 'Mavi Blok', color: '#2244aa' } }).data.entry;
  applyOp(s, admin, { kind: 'country:update', code: 'TUR', patch: { visibility: PUBLIC_VIS, pending: { style: { paletteId: tag.id } } } });
  assert.equal(s.countries.TUR.pending.style.paletteId, tag.id);
  s.countries.TUR = { ...s.countries.TUR, updatedAt: 1000 };
  applyOp(s, admin, { kind: 'palette:delete', id: tag.id });
  assert.equal(s.countries.TUR.pending.style.paletteId, '');
  assert.equal(s.countries.TUR.pending.style.color, '#2244aa');
  assert.equal(s.countries.TUR.updatedAt, 1000);
});

// ---------------------------------------------------------------- canli sunucu (yama ve ack yollari)

async function withServer(fn) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-taslak-'));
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

test('taslak (soket): taslak yazimi delegeye yama gondermez; state, yama ve ack pending tasimaz; yayin tek yamada', async () => {
  await withServer(async (api) => {
    const created = await api.http('POST', '/api/sessions', { name: 'Taslak', adminUsername: 'masa', adminPassword: 'gizli123' });
    assert.equal(created.status, 201);
    const A = await api.connect(created.data.token);
    await A.opOk('profile:create', { username: 'dela', password: 'pw-dela', role: 'delegate', canEdit: true });
    await A.opOk('profile:create', { username: 'gozc', password: 'pw-gozc', role: 'observer' });
    const layer = (await A.opOk('layer:create', { layer: { name: 'Açık', visibility: PUBLIC_VIS } })).layer;
    await A.opOk('country:update', { code: 'TUR', patch: { name: 'Türkiye', visibility: PUBLIC_VIS } });
    await A.opOk('country:update', { code: 'GRC', patch: { name: 'Yunanistan', visibility: PUBLIC_VIS } });
    const dl = await api.http('POST', '/api/login', { code: created.data.code, username: 'dela', password: 'pw-dela' });
    const ol = await api.http('POST', '/api/login', { code: created.data.code, username: 'gozc', password: 'pw-gozc' });
    const D = await api.connect(dl.data.token);
    const O = await api.connect(ol.data.token);
    await bariyerler(A, D, O);
    const dFrom = D.msgs.length;
    const oFrom = O.msgs.length;
    const aFrom = A.msgs.length;
    // Birlestirme taslagi; ack Kriz Masasina pending'i getirir
    const ack1 = await A.opOk('country:update', { code: 'TUR', patch: { linked: [{ entityKind: 'country', id: 'GRC' }], pending: { geometry: square(20, 35, 25), name: 'Gizli Birlik' } } });
    assert.equal(ack1.country.pending.name, 'Gizli Birlik');
    const ack2 = await A.opOk('country:update', { code: 'GRC', patch: { linked: [{ entityKind: 'country', id: 'TUR' }], pending: { hidden: true } } });
    assert.equal(ack2.country.pending.hidden, true);
    await bariyerler(A, D, O);
    // TUR yamasi bag degistigi icin degil, yalniz delegenin goremedigi alanlar degistigi icin gelmemeli
    const dp0 = D.patches(dFrom);
    assert.equal(dp0.length, 0, `taslak delegeye yama gondermemeli: ${JSON.stringify(dp0)}`);
    assert.equal(O.patches(oFrom).length, 0, 'gozlemciye de');
    const ap0 = A.patches(aFrom).filter((p) => p.countries);
    assert.equal(ap0.length, 2);
    assert.equal(ap0[1].countries.upsert[0].pending.hidden, true);
    // Yeniden baglanan delegenin tam durumu pending tasimaz
    const D2 = await api.connect(dl.data.token);
    const st = D2.msgs.find((m) => m.event === 'state').data;
    assert.equal(st.countries.GRC.hidden, false);
    assert.equal(JSON.stringify(st).includes('"pending"'), false);
    assert.equal(JSON.stringify(st).includes('Gizli Birlik'), false);
    // Delegenin kendi op ack'i ve yamalari pending tasimaz; delege taslak yazamaz
    const note = await D.opOk('item:create', { item: { type: 'marker', layerId: layer.id, geometry: { type: 'Point', coordinates: [30, 40] } } });
    assert.equal(JSON.stringify(note).includes('"pending"'), false);
    const denied = await D.op('country:update', { code: 'GRC', patch: { pending: null } });
    assert.equal(denied.ok, false);
    // Yayin: delegeye tek yama, yeni hal, pending yok
    const dFrom2 = D.msgs.length;
    const aFrom2 = A.msgs.length;
    const pub = await A.opOk('publish:linked', { entityKind: 'country', id: 'TUR', visibility: PUBLIC_VIS });
    assert.deepEqual(pub.applied.sort(), ['GRC', 'TUR']);
    await bariyerler(A, D);
    const dp = D.patches(dFrom2);
    assert.equal(dp.length, 1, 'delegeye tek yama');
    const up = Object.fromEntries(dp[0].countries.upsert.map((c) => [c.code, c]));
    assert.equal(up.GRC.hidden, true);
    assert.equal(up.TUR.name, 'Gizli Birlik');
    assert.equal(JSON.stringify(dp[0]).includes('"pending"'), false);
    const ap = A.patches(aFrom2).filter((p) => Number.isFinite(p.rev) && p.countries);
    assert.equal(ap.length, 1, 'admine tek yama');
    assert.ok(ap[0].countries.upsert.every((c) => !('pending' in c)));
  });
});
