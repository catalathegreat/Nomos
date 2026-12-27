// Nomos: kurgusal Model BM kriz haritasi; zararsiz egitim yazilimi. v19 il / vilayet katmaninin sunucu tarafi.
// Il degisikligi ulke degisikliginin ayni kaydidir (s.countries['TUR-2229']): olustur / degistir / sifirla, siniri ve
// baskenti reddedilir, eski kayit acilir, gunluk basligi il adini yazar. settings.admin1 (il sinirlari acik ulkeler):
// normallestirme, yalniz Kriz Masasi, delegeye yalniz 'public' olanlar, geri al. Gizlilik GERCEK sunucu ve soketlerle:
// delege gizli il degisikligini ne tam durumda ne yamada gorur; yalniz taslak degisiklik yayina kadar gitmez.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { io as ioc } from 'socket.io-client';
import { applyOp, newSessionData, makeProfile, normalizeSettings, sessionMeta, upgradeSession } from '../../server/ops.js';
import { filterStateFor } from '../../shared/visibility.js';
import { publicProfile, normalizeCountryOverride } from '../../shared/schema.js';
import { countryNameOf } from '../../server/country-names.js';
import { startServer } from '../../server/index.js';
import { SOCKET_TOKEN_PARAM, captureState } from '../../server/realtime.js';
import { createHistory, captureHistory } from '../../server/undo.js';
import { kosulBekle } from '../yardimcilar/bekle.js';

const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const AYDIN = 'TUR-2229';
const ANKARA_ID = (() => {
  const fc = JSON.parse(fs.readFileSync(new URL('../../public/data/admin1/TUR.json', import.meta.url), 'utf8'));
  return fc.features.find((f) => f.properties.nameEn === 'Ankara').id;
})();

function setup() {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'İl Krizi', admin });
  s.code = 'ILTEST01';
  const d1 = s.profiles[s.profiles.push(makeProfile({ username: 'd1', displayName: 'Delege Bir', role: 'delegate', passHash: FAKE_HASH })) - 1];
  const d2 = s.profiles[s.profiles.push(makeProfile({ username: 'd2', displayName: 'Delege İki', role: 'delegate', passHash: FAKE_HASH })) - 1];
  return { s, admin, d1, d2 };
}

const viewFor = (s, p) => filterStateFor({
  session: sessionMeta(s, { admin: true }), me: null, profiles: s.profiles.map(publicProfile), groups: s.groups, layers: s.layers,
  items: s.items, countries: s.countries, palette: s.palette, log: s.log, online: [],
}, p);

test('il degisikligi ulke degisikligi gibi olusur, degisir ve sifirlanir; gunluk il adini yazar', () => {
  const { s, admin } = setup();
  const r = applyOp(s, admin, { kind: 'country:update', code: AYDIN, patch: { name: 'Ege Bölgesi', style: { color: '#0ea5e9', border: '#0369a1', fillOpacity: 0.4 }, visibility: { mode: 'public' } } });
  assert.equal(r.data.country.code, AYDIN);
  assert.equal(s.countries[AYDIN].name, 'Ege Bölgesi');
  assert.equal(s.countries[AYDIN].style.color, '#0ea5e9');
  applyOp(s, admin, { kind: 'country:update', code: AYDIN, patch: { hidden: true } });
  assert.equal(s.countries[AYDIN].hidden, true);
  assert.equal(s.countries[AYDIN].name, 'Ege Bölgesi', 'kismi yama eski alanlari korur');
  applyOp(s, admin, { kind: 'country:update', code: ANKARA_ID, patch: { style: { color: '#22c55e' } } });
  const last = s.log[s.log.length - 1];
  assert.match(last.title, /^Ankara \(Türkiye\)$/);
  assert.equal(last.titleEn, 'Ankara (Turkey)');
  applyOp(s, admin, { kind: 'country:reset', code: AYDIN });
  assert.equal(s.countries[AYDIN], undefined);
});

test('ilin siniri ve baskenti reddedilir (ana alan ve taslak); ad, renk, gizleme kabul edilir', () => {
  const { s, admin } = setup();
  const poly = { type: 'Polygon', coordinates: [[[27, 37], [28, 37], [28, 38], [27, 38], [27, 37]]] };
  for (const patch of [{ geometry: poly }, { capital: { name: 'X', lat: 37.8, lng: 27.8 } }, { pending: { geometry: poly } }, { pending: { capital: { name: 'X', lat: 37.8, lng: 27.8 } } }]) {
    assert.throws(() => applyOp(s, admin, { kind: 'country:update', code: AYDIN, patch }), /sınırı ve başkenti/, JSON.stringify(Object.keys(patch)));
  }
  assert.equal(s.countries[AYDIN], undefined, 'reddedilen yama kayit acmaz');
  // null "orijinale don" demektir: ilde zaten orijinal, kabul edilir
  applyOp(s, admin, { kind: 'country:update', code: AYDIN, patch: { geometry: null, name: 'Aydın Valiliği' } });
  assert.equal(s.countries[AYDIN].geometry, null);
  // ulke kodunda sinir hala serbest
  applyOp(s, admin, { kind: 'country:update', code: 'TUR', patch: { geometry: poly } });
  assert.ok(s.countries.TUR.geometry);
});

test('eski / elle yazilmis il kaydindaki sinir ve baskent acilista atilir, kayit acilir', () => {
  const ov = normalizeCountryOverride({
    code: AYDIN, name: 'Eski', geometry: { type: 'Polygon', coordinates: [[[27, 37], [28, 37], [28, 38], [27, 37]]] },
    capital: { name: 'Y', lat: 37.8, lng: 27.8 }, pending: { geometry: null, capital: null, name: 'Taslak ad' },
  });
  assert.equal(ov.geometry, null);
  assert.equal(ov.capital, undefined);
  assert.deepEqual(ov.pending, { name: 'Taslak ad' });
  // v18 oturumu (admin1 ayari ve il degisikligi yok) aynen acilir
  const { s, admin } = setup();
  delete s.settings.admin1;
  s.countries.LBN = { code: 'LBN', name: 'Eski Lübnan', visibility: { mode: 'public' } };
  s.countries[AYDIN] = { code: AYDIN, name: 'Eski il', geometry: { type: 'Polygon', coordinates: [[[27, 37], [28, 37], [28, 38], [27, 37]]] } };
  upgradeSession(s);
  assert.equal(s.countries.LBN.name, 'Eski Lübnan');
  assert.equal(s.countries[AYDIN].geometry, null);
  assert.equal(s.settings.admin1, undefined);
  applyOp(s, admin, { kind: 'country:update', code: AYDIN, patch: { name: 'Yeni il' } });
  assert.equal(s.countries[AYDIN].name, 'Yeni il');
});

test('il adlari sunucuda il dosyasindan okunur; bilinmeyen il null', () => {
  assert.deepEqual(countryNameOf(AYDIN), { name: 'Aydın (Turkey)', nameTr: 'Aydın (Türkiye)' });
  assert.equal(countryNameOf('TUR-ZZZZ'), null);
  assert.equal(countryNameOf('QQQ-1'), null);
  assert.equal(countryNameOf('TUR').nameTr, 'Türkiye');
});

test('settings.admin1: normallestirme, yalniz Kriz Masasi, delegeye yalniz herkese acik ulkeler, geri al', () => {
  const { s, admin, d1 } = setup();
  assert.deepEqual(normalizeSettings({ admin1: { tur: 'public', SYR: 'admin', IRQ: 'yanlis', XX: 'public', 'ABCD': 'public' } }).admin1, { SYR: 'admin', TUR: 'public' });
  assert.equal(normalizeSettings({ admin1: 'TUR' }).admin1, undefined);
  assert.throws(() => applyOp(s, d1, { kind: 'session:update', patch: { settings: { admin1: { TUR: 'public' } } } }), /Kriz Masası|yetki|izin/i);
  // realtime.js'in op akisi (test/v12-duzeltme.test.js scene ile ayni kalip): geri al gercek sira ile sinanir
  const history = createHistory();
  const TAB = 'sekmeAnahtari_il00001';
  let clock = 1_000_000;
  const act = (kind, payload = {}, ctx = {}) => {
    const before = captureHistory(s, captureState(s));
    const res = applyOp(s, admin, { kind, ...payload }, ctx);
    history.record(s, { profile: admin, tab: TAB, op: { kind, ...payload }, res, before, now: (clock += 5000) });
    return res;
  };
  act('session:update', { patch: { settings: { admin1: { TUR: 'public', SYR: 'admin' } } } });
  assert.deepEqual(s.settings.admin1, { SYR: 'admin', TUR: 'public' });
  assert.deepEqual(sessionMeta(s, { admin: true }).settings.admin1, { SYR: 'admin', TUR: 'public' });
  assert.deepEqual(sessionMeta(s).settings.admin1, { TUR: 'public' }, 'delege meta yalniz herkese acik ulkeyi alir');
  assert.deepEqual(viewFor(s, d1).session.settings.admin1, { TUR: 'public' }, 'tam durum yolu da suzer');
  assert.ok(!JSON.stringify(viewFor(s, d1)).includes('SYR'), 'yalniz Kriz Masasina acilan ulke delegenin durumunda hic yok');
  // yalniz Kriz Masasina acik ulke kalinca alan delegeye hic gitmez
  act('session:update', { patch: { settings: { admin1: { SYR: 'admin' } } } });
  assert.equal(sessionMeta(s).settings.admin1, undefined);
  assert.equal(viewFor(s, d1).session.settings.admin1, undefined);
  // geri al: onceki acik ulkeler doner
  const un = act('history:undo', {}, { history: history.forTab(s, admin, TAB) });
  assert.equal(un.data.history.applied, 1);
  assert.deepEqual(s.settings.admin1, { SYR: 'admin', TUR: 'public' });
  // bos nesne alani kaldirir
  applyOp(s, admin, { kind: 'session:update', patch: { settings: { admin1: {} } } });
  assert.equal(s.settings.admin1, undefined);
});

test('gizlilik (applyOp): delege yalniz kendisine gorunen il degisikligini ve taslagi olmayan hali gorur', () => {
  const { s, admin, d1, d2 } = setup();
  applyOp(s, admin, { kind: 'country:update', code: AYDIN, patch: { name: 'Gizli il', visibility: { mode: 'admin' } } });
  applyOp(s, admin, { kind: 'country:update', code: ANKARA_ID, patch: { name: 'Seçili il', visibility: { mode: 'custom', allowedProfiles: [d1.id] } } });
  applyOp(s, admin, { kind: 'country:update', code: 'TUR-2230', patch: { name: 'Açık il', visibility: { mode: 'public' } } });
  applyOp(s, admin, { kind: 'country:update', code: 'TUR-2230', patch: { pending: { name: 'Taslak il adı' } } });
  const v1 = viewFor(s, d1);
  const v2 = viewFor(s, d2);
  assert.deepEqual(Object.keys(v1.countries).sort(), [ANKARA_ID, 'TUR-2230'].sort());
  assert.deepEqual(Object.keys(v2.countries), ['TUR-2230']);
  for (const v of [v1, v2]) {
    const txt = JSON.stringify(v);
    assert.ok(!txt.includes('Gizli il'), 'gizli il adi sizmaz');
    assert.ok(!txt.includes('Taslak il adı'), 'taslak delegeye gitmez');
  }
  assert.ok(!JSON.stringify(v2).includes('Seçili il'));
});

// ---------------------------------------------------------------- gercek sunucu ve soketler

const netFetch = globalThis.fetch;
const PW = 'il-gizli-19';

async function withServer(fn) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-v19-il-'));
  const srv = await startServer({ port: 0, host: '127.0.0.1', quiet: true, backupIntervalMs: 0, mediaSweepMs: 0, dataDir });
  const base = `http://127.0.0.1:${srv.port}`;
  const socks = [];
  const api = {
    base,
    async http(method, url, body) {
      const h = { Accept: 'application/json' };
      if (body !== undefined) h['Content-Type'] = 'application/json';
      const res = await netFetch(base + url, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
      const text = await res.text();
      let data = null;
      try { data = JSON.parse(text); } catch { data = null; }
      return { status: res.status, data, text, headers: res.headers };
    },
    connect(token) {
      return new Promise((resolve, reject) => {
        const sock = ioc(base, { auth: { token }, query: { [SOCKET_TOKEN_PARAM]: token }, transports: ['websocket'], reconnection: false, forceNew: true });
        socks.push(sock);
        const c = { sock, msgs: [] };
        sock.onAny((event, data) => c.msgs.push({ event, data }));
        c.op = (kind, payload = {}) => new Promise((r) => sock.emit('op', { kind, ...payload }, r));
        c.opOk = async (kind, payload) => {
          const r = await c.op(kind, payload);
          assert.equal(r.ok, true, `${kind}: ${r.error} / ${r.errorEn}`);
          return r.data;
        };
        c.state = () => [...c.msgs].reverse().find((m) => m.event === 'state')?.data;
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

test('gercek sunucu: il dosyasi tembel yuklenir (gzip), delege gizli il degisikligini ne durumda ne yamada gorur', { timeout: 30000 }, async () => {
  await withServer(async (api) => {
    const f = await api.http('GET', '/data/admin1/TUR.json');
    assert.equal(f.status, 200);
    assert.equal(f.data.features.length, 81);
    const idx = await api.http('GET', '/data/admin1/index.json');
    assert.equal(idx.data.countries.TUR.n, 81);

    const created = (await api.http('POST', '/api/sessions', { name: 'İl Gizliliği', adminUsername: 'masa_il', adminPassword: PW })).data;
    const A = await api.connect(created.token);
    await A.opOk('profile:create', { username: 'delege_il', password: 'pw-delege-il', role: 'delegate', displayName: 'Delege İl' });
    const tok = (await api.http('POST', '/api/login', { code: created.code, username: 'delege_il', password: 'pw-delege-il' })).data.token;
    await A.opOk('session:update', { patch: { settings: { admin1: { TUR: 'public', SYR: 'admin' } } } });
    await A.opOk('country:update', { code: AYDIN, patch: { name: 'Gizli Aydın', visibility: { mode: 'admin' } } });
    const D = await api.connect(tok);
    const st = D.state();
    assert.deepEqual(st.session.settings.admin1, { TUR: 'public' });
    assert.equal(st.countries[AYDIN], undefined);
    const seen = D.msgs.length;
    // Kriz Masasi gizli ili degistirir, yalniz kendine acik baska bir ulkenin il sinirlarini acar: delegeye hicbir sey
    await A.opOk('session:update', { patch: { settings: { admin1: { TUR: 'public', SYR: 'admin', IRN: 'admin' } } } });
    await A.opOk('country:update', { code: AYDIN, patch: { style: { color: '#ef4444', fillOpacity: 0.5 } } });
    // herkese acik il: delegeye yama ile gelir (canli yayilim)
    await A.opOk('country:update', { code: ANKARA_ID, patch: { name: 'Başkent İli', style: { color: '#22c55e', fillOpacity: 0.5 }, visibility: { mode: 'public' } } });
    await kosulBekle(() => D.msgs.slice(seen).some((m) => m.event === 'patch' && m.data.countries && (m.data.countries.upsert || []).some((c) => c.code === ANKARA_ID)), { ms: 5000, ne: 'acik il yamasi' });
    const after = JSON.stringify(D.msgs.slice(seen));
    assert.ok(!after.includes('Gizli Aydın') && !after.includes(AYDIN), 'gizli il yamada yok');
    assert.ok(!after.includes('SYR') && !after.includes('IRN'), 'yalniz Kriz Masasina acilan ulke yamada yok');
    // 1. gecis G-1: yalniz Kriz Masasina acik ulke eklenince delegenin suzulmus ayari degismez; oturum yamasi (ve
    // sira artisi) gitmez, "masa gorunmeyen bir ayari su an degistirdi" bilgisi sizmaz
    assert.ok(!D.msgs.slice(seen).some((m) => m.event === 'patch' && m.data.session),
      'yalniz admin kipli ulke degisince delegeye oturum yamasi gitmez');
    // herkese acik ulke eklenince suzulmus oturum yamasi gider
    const metaMark = D.msgs.length;
    await A.opOk('session:update', { patch: { settings: { admin1: { TUR: 'public', GRC: 'public', SYR: 'admin', IRN: 'admin' } } } });
    await kosulBekle(() => D.msgs.slice(metaMark).some((m) => m.event === 'patch' && m.data.session), { ms: 5000, ne: 'oturum yamasi' });
    const metaPatch = D.msgs.slice(metaMark).find((m) => m.event === 'patch' && m.data.session && m.data.session.settings);
    assert.ok(metaPatch, 'herkese acik il ayari degisince delegeye suzulmus oturum yamasi gider');
    assert.deepEqual(metaPatch.data.session.settings.admin1, { GRC: 'public', TUR: 'public' }, 'oturum yamasi suzulur');
    // taslak: yayina kadar delegeye gitmez, yayinla gelir
    const mark = D.msgs.length;
    await A.opOk('country:update', { code: ANKARA_ID, patch: { pending: { name: 'Taslak Başkent' } } });
    await A.opOk('country:update', { code: ANKARA_ID, patch: { description: 'açık not' } });
    await kosulBekle(() => D.msgs.slice(mark).some((m) => m.event === 'patch' && JSON.stringify(m.data).includes('açık not')), { ms: 5000, ne: 'aciklama yamasi' });
    assert.ok(!JSON.stringify(D.msgs.slice(mark)).includes('Taslak Başkent'));
  });
});
