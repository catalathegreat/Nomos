// SPEC-v15 5 (kol C): acilis gorunumu ve kayitli gorunumlerin gizliligi, GERCEK sunucu ve soketlerle. Kurgusal Model
// BM kriz haritasi ve masa oyunu; zararsiz bir egitim ve oyun yazilimi. Delege ve gozlemci soketlerinin aldigi ham
// iletiler (tam durum dahil) taranir: kayitli gorunum adi ve koordinati hic gecmez; baska tarafin acilisi gitmez;
// gorunum islemlerinden sonra delegeye ileti ve sira artisi gitmez. Ayrica diske yazim, proje gidis-donusu, yedekten
// kurtarma ve eski kaydin bayt bayt ayni kalmasi.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { io as ioc } from 'socket.io-client';
import { startServer } from '../../server/index.js';
import { SOCKET_TOKEN_PARAM } from '../../server/realtime.js';
import { registerHooks } from 'node:module';
import { bariyer, kosulBekle } from '../yardimcilar/bekle.js';

const ROOT = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});

const tmp = (p = 'nomos-v15-gorunum-') => fs.mkdtempSync(path.join(os.tmpdir(), p));
const ADMIN_PW = 'gizli-sifre-15';
const ADMIN_ERR = 'Bu işlem yalnız Kriz Masası (admin) içindir';
const ADMIN_ERR_EN = 'This operation is for the Crisis Staff (admin) only';
// Ayirt edici koordinatlar ve adlar: ham iletide geciyorsa sizinti
const HV1 = { lat: 33.8938, lng: 35.5018, zoom: 9 };
const VIEW_A = { lat: 32.1234, lng: 34.5678, zoom: 11 };
const VIEW_B = { lat: 31.4321, lng: 34.8765, zoom: 8.5 };
const SECRETS = ['33.8938', '35.5018', '32.1234', '34.5678', '31.4321', '34.8765', 'Gizli yığınak', 'Kuzey koridoru', 'Yeni ad'];
const PROFILE_KEYS = ['canEdit', 'color', 'displayName', 'displayNameEn', 'groupIds', 'id', 'role', 'username'];

async function withServer(opts, fn) {
  const dataDir = opts.dataDir || tmp();
  const srv = await startServer({ port: 0, host: '127.0.0.1', quiet: true, backupIntervalMs: 0, mediaSweepMs: 0, ...opts, dataDir });
  const base = `http://127.0.0.1:${srv.port}`;
  const socks = [];
  const api = {
    base,
    srv,
    dataDir,
    async http(method, url, body, { token } = {}) {
      const h = { Accept: 'application/json' };
      if (body !== undefined) h['Content-Type'] = 'application/json';
      if (token) h.Authorization = `Bearer ${token}`;
      const res = await fetch(base + url, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
      const text = await res.text();
      let data = null;
      try { data = JSON.parse(text); } catch { data = null; }
      return { status: res.status, data, text };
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
        c.patches = (from = 0) => c.msgs.slice(from).filter((m) => m.event === 'patch').map((m) => m.data);
        c.raw = (from = 0) => JSON.stringify(c.msgs.slice(from));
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
    if (!opts.keepDir) fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

async function setup(api) {
  const created = (await api.http('POST', '/api/sessions', { name: 'Görünüm', adminUsername: 'masa', adminPassword: ADMIN_PW })).data;
  const A = await api.connect(created.token);
  const A2 = await api.connect(created.token); // ikinci Kriz Masasi sekmesi
  const mk = async (username, role) => (await A.opOk('profile:create', { username, password: `pw-${username}`, role })).profile;
  const d1 = await mk('lubnan', 'delegate');
  const d2 = await mk('israil', 'delegate');
  const obs = await mk('basin', 'observer');
  const login = async (u) => (await api.http('POST', '/api/login', { code: created.code, username: u, password: `pw-${u}` })).data.token;
  const D1 = await api.connect(await login('lubnan'));
  const D2 = await api.connect(await login('israil'));
  const O = await api.connect(await login('basin'));
  return { created, A, A2, D1, D2, O, d1, d2, obs, login };
}
const leaks = (raw) => SECRETS.filter((x) => raw.includes(x));

test('canli gizlilik: acilis yalniz o tarafa; kayitli gorunumler delegeye ve gozlemciye hic ileti ve sira artisi gondermez', async () => {
  globalThis.window ||= globalThis;
  const { isMetaPatch } = await import('../../public/js/store.js');
  await withServer({}, async (api) => {
    const { A, A2, D1, D2, O, d1, login } = await setup(api);
    await bariyer(D1); await bariyer(D2); await bariyer(O); await bariyer(A2);

    // anahtar kumeleri (K-22): acilissiz
    for (const c of [D1, D2, O]) {
      const st = c.state();
      assert.deepEqual(Object.keys(st.me).sort(), PROFILE_KEYS);
      assert.equal(st.profiles.length, 1);
      assert.deepEqual(Object.keys(st.profiles[0]).sort(), PROFILE_KEYS);
      assert.equal(Object.prototype.hasOwnProperty.call(st.session, 'views'), false, 'delege meta\'sinda anahtar yok');
    }
    assert.deepEqual(A.state().session.views, [], 'Kriz Masasi meta\'sinda bos dizi');

    // 1) acilis gorunumu D1'e
    let n = [A, A2, D1, D2, O].map((c) => c.msgs.length);
    await A.opOk('profile:homeView', { profileId: d1.id, view: HV1 });
    await bariyer(D1); await bariyer(D2); await bariyer(O); await bariyer(A2);
    const d1State = D1.msgs.slice(n[2]).find((m) => m.event === 'state');
    assert.ok(d1State, 'degisen tarafa tam durum');
    assert.deepEqual(d1State.data.me.homeView, HV1);
    assert.deepEqual(Object.keys(d1State.data.me).sort(), [...PROFILE_KEYS, 'homeView'].sort());
    assert.deepEqual(d1State.data.profiles.map((p) => Object.keys(p).sort()), [[...PROFILE_KEYS, 'homeView'].sort()]);
    assert.equal(D2.msgs.length, n[3], 'baska delegeye hicbir ileti gitmez');
    assert.equal(O.msgs.length, n[4], 'gozlemciye hicbir ileti gitmez');
    const ap = A2.patches(n[1]).find((p) => p.profiles);
    assert.deepEqual(ap.profiles.upsert[0].homeView, HV1, 'Kriz Masasi yamasinda var');
    // D2'nin tam durumu (yeniden baglanti): acilis yok
    const D2b = await api.connect(await login('israil'));
    assert.equal(JSON.stringify(D2b.state()).includes('homeView'), false);
    assert.deepEqual(Object.keys(D2b.state().me).sort(), PROFILE_KEYS);

    // 2) kayitli gorunumler: kaydet, adlandir, konum, sil
    const revOf = (c) => c.state().session.rev;
    const revD = revOf(D2b);
    n = [A, A2, D1, D2, O, D2b].map((c) => c.msgs.length);
    const v1 = (await A.opOk('view:save', { name: 'Gizli yığınak', view: VIEW_A })).view;
    const v2 = (await A.opOk('view:save', { name: 'Kuzey koridoru', view: VIEW_B })).view;
    await A.opOk('view:update', { id: v1.id, name: 'Yeni ad' });
    await A.opOk('view:update', { id: v2.id, view: { lat: 31.4321, lng: 34.8765, zoom: 9 } });
    await A.opOk('view:delete', { id: v2.id });
    for (const c of [D1, D2, O, D2b, A2]) await bariyer(c);
    [D1, D2, O, D2b].forEach((c, i) => assert.equal(c.msgs.length, [n[2], n[3], n[4], n[5]][i], 'delege ve gozlemciye ileti yok'));
    const adm = A2.patches(n[1]).filter((p) => p.session && p.session.views);
    assert.equal(adm.length, 5, 'ikinci Kriz Masasi sekmesi her islemde listeyi alir');
    for (const p of adm) {
      assert.deepEqual(Object.keys(p.session), ['views']);
      assert.equal(isMetaPatch(p), true, 'Kriz Masasi yamasi meta (harita yeniden cizilmez)');
    }
    assert.deepEqual(adm.at(-1).session.views, [{ ...v1, name: 'Yeni ad' }]);
    // delegenin sirasi atlamadi: sonraki herkese acik degisiklik bir sonraki numarayi tasir
    const before = D2b.msgs.length;
    await A.opOk('session:timer', { action: 'start', minutes: 5 });
    await bariyer(D2b);
    const tp = D2b.patches(before);
    assert.equal(tp.length, 1);
    assert.equal(tp[0].rev, revD + 1, 'gorunum islemleri delegenin sirasini artirmadi');

    // 3) delege ve gozlemci dort islemde yonetici hatasi; kimseye yama gitmez
    for (const c of [A, A2, D1, D2, O]) await bariyer(c); // sayac yamasi herkese ulassin, sayim ondan sonra baslasin
    n = [A, A2, D1, D2, O].map((c) => c.msgs.length);
    for (const c of [D1, O]) {
      for (const [kind, body] of [['profile:homeView', { profileId: d1.id, view: VIEW_A }], ['view:save', { name: 'x', view: VIEW_A }],
        ['view:update', { id: v1.id, name: 'z' }], ['view:delete', { id: v1.id }]]) {
        const r = await c.op(kind, body);
        assert.notEqual(r.ok, true, kind);
        assert.equal(r.error, ADMIN_ERR);
        assert.equal(r.errorEn, ADMIN_ERR_EN);
      }
    }
    for (const c of [A, A2, D1, D2, O]) await bariyer(c);
    // Masaya diske kayit bitince ayrica { session: { savedAt } } gider (gecikmeli, islemle ilgisiz); delegede hicbir yama olmamali
    const saved = (p) => JSON.stringify(Object.keys(p)) === '["session"]' && JSON.stringify(Object.keys(p.session)) === '["savedAt"]';
    [A, A2].forEach((c, i) => assert.deepEqual(c.patches(n[i]).filter((p) => !saved(p)), [], 'yama yok'));
    assert.equal(D2.patches(n[3]).length, 0, 'yama yok');

    // 4) tam durum: yeni baglanan delege ve gozlemci; hicbir ham iletide gizli ad ya da koordinat yok
    const D1b = await api.connect(await login('lubnan'));
    const Ob = await api.connect(await login('basin'));
    assert.deepEqual(D1b.state().me.homeView, HV1, 'D1 kendi acilisini alir');
    assert.equal(Object.prototype.hasOwnProperty.call(D1b.state().session, 'views'), false);
    for (const [c, name] of [[D2, 'D2'], [D2b, 'D2b'], [O, 'O'], [Ob, 'Ob']]) {
      assert.deepEqual(leaks(c.raw()), [], `${name}: ham iletilerde gizli ad ya da koordinat yok`);
      assert.equal(c.raw().includes('homeView'), false, `${name}: baska tarafin acilisi yok`);
    }
    // D1 yalniz kendi acilisinin koordinatini gorur; kayitli gorunumleri asla
    const d1raw = D1.raw() + D1b.raw();
    assert.deepEqual(leaks(d1raw).filter((x) => x !== '33.8938' && x !== '35.5018'), []);
    // acilis kaldirilinca D1'de alan kalkar, D2'ye yine ileti yok
    const d2n = D2.msgs.length;
    await A.opOk('profile:homeView', { profileId: d1.id, view: null });
    await bariyer(D1b); await bariyer(D2);
    assert.equal(Object.prototype.hasOwnProperty.call(D1b.state().me, 'homeView'), false);
    assert.equal(D2.msgs.length, d2n);
  });
});

test('canli kalicilik: diske yazilir, yeniden acilista gelir; proje gidis-donusu; bozuk dosya yedekten kurulunca kaybolmaz', async () => {
  const dataDir = tmp();
  try {
    let sid;
    let code;
    let file;
    let token;
    let d1id;
    await withServer({ dataDir, keepDir: true }, async (api) => {
      const { A, created, d1 } = await setup(api);
      sid = created.sessionId; code = created.code; token = created.token; d1id = d1.id;
      file = path.join(dataDir, 'sessions', `${sid}.json`);
      // eski kayit gibi: hic alan yok
      await kosulBekle(() => fs.existsSync(file) && JSON.parse(fs.readFileSync(file, 'utf8')).profiles.length === 4, { ne: 'oturum dosyasi' });
      assert.equal(/homeView|"views"/.test(fs.readFileSync(file, 'utf8')), false, 'alansiz kayit');
      const bdir = path.join(dataDir, 'backups', sid);
      await api.srv.backups.backupSession(api.srv.db.get(sid), { force: true });
      const bdoc = JSON.parse(fs.readFileSync(path.join(bdir, fs.readdirSync(bdir)[0]), 'utf8'));
      assert.equal('views' in bdoc.session, false, 'yedege bos alan yazilmaz');
      const exp0 = await api.http('GET', `/api/sessions/${sid}/export`, undefined, { token });
      assert.equal('views' in exp0.data, false);

      await A.opOk('profile:homeView', { profileId: d1.id, view: HV1 });
      await A.opOk('view:save', { name: 'Gizli yığınak', view: VIEW_A });
      await kosulBekle(() => { try { return 'views' in JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return false; } }, { ne: 'gorunum diske' });
      const disk = JSON.parse(fs.readFileSync(file, 'utf8'));
      assert.equal(disk.views[0].name, 'Gizli yığınak');
      assert.deepEqual(disk.profiles.find((p) => p.id === d1.id).homeView, HV1);

      // proje dosyasi gidis-donus
      const exp = await api.http('GET', `/api/sessions/${sid}/export`, undefined, { token });
      assert.equal(exp.status, 200);
      assert.deepEqual(exp.data.views, disk.views);
      const imp = await api.http('POST', '/api/sessions/import', { project: exp.data });
      assert.equal(imp.status, 201, imp.text);
      const s2 = api.srv.db.get(imp.data.sessionId);
      assert.deepEqual(s2.views, disk.views, 'kimlik, ad ve konum ayni');
      assert.deepEqual(s2.profiles.find((p) => p.username === 'lubnan').homeView, HV1);
      // ice aktarilan komitede de delege yalniz kendi acilisini alir, kayitli gorunum almaz
      const t2 = (await api.http('POST', '/api/login', { code: imp.data.code, username: 'israil', password: 'pw-israil' })).data.token;
      const D2 = await api.connect(t2);
      assert.deepEqual(leaks(JSON.stringify(D2.state())), []);
      // yedek: kayitli gorunumler yazilir
      await api.srv.backups.backupSession(api.srv.db.get(sid), { force: true });
    });
    // yeniden acilis: diskten gelir
    await withServer({ dataDir, keepDir: true }, async (api) => {
      const s = api.srv.db.get(sid);
      assert.equal(s.views[0].name, 'Gizli yığınak');
      assert.deepEqual(s.profiles.find((p) => p.id === d1id).homeView, HV1);
    });
    // bozuk dosya: yedekten kurulur, alanlar kaybolmaz
    const text = fs.readFileSync(file, 'utf8');
    fs.writeFileSync(file, text.slice(0, Math.floor(text.length / 2)));
    await withServer({ dataDir }, async (api) => {
      const s = api.srv.db.get(sid);
      assert.ok(s, 'yedekten kuruldu');
      assert.equal(s.code, code);
      assert.equal(s.views.length, 1);
      assert.equal(s.views[0].name, 'Gizli yığınak');
      assert.deepEqual(s.profiles.find((p) => p.id === d1id).homeView, HV1);
    });
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
