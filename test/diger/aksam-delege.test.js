// Aksam turu delege kolu (docs/SPEC-v9.md 2, docs/build/aksam-delege.md): kriz bulteni, Gelismeler sekmesi, tur
// karsilastirmasi. Kurgusal Model BM kriz haritasi oyunu.
// Sunucu testleri os.tmpdir() altinda gecici veri klasoruyle 127.0.0.1'de port 0'da acilir; tunel acilmaz, ag yok.
// Istemci testleri dosyanin sonundadir: sahte DOM ve tarayici depolari ancak sunucu testleri bittikten sonra kurulur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registerHooks } from 'node:module';
import { io as ioc } from 'socket.io-client';
import { startServer } from '../../server/index.js';
import { SOCKET_TOKEN_PARAM, buildFullState } from '../../server/realtime.js';
import { applyOp, newSessionData, makeProfile, upgradeSession } from '../../server/ops.js';
import { compareRounds, COMPARE_ROWS_MAX, cachedCompare } from '../../server/bulletins.js';
import { sessionFromProject } from '../../server/routes.js';
import { filterStateFor, viewOfBulletin } from '../../shared/visibility.js';
import {
  normalizeBulletin, normalizeBulletins, BULLETINS_MAX, BULLETIN_TEXT_MAX,
} from '../../shared/bulletins.js';
import { normalizeCountryOverride } from '../../shared/schema.js';
import {
  trackedOf, snapshotSeen, computeUpdates, markSeen, loadSeen, saveSeen, seenKey, resetSeenMemory, SEEN_MAX,
  compareBulletinText,
} from '../../public/js/updates.js';
import { bariyer, bariyerler, kosulBekle } from '../yardimcilar/bekle.js';

const ROOT = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});
const read = (rel) => fs.readFileSync(new URL(rel, ROOT), 'utf8').replace(/\r\n/g, '\n');
const tmp = (p = 'nomos-aksam-delege-') => fs.mkdtempSync(path.join(os.tmpdir(), p));
const ADMIN_PW = 'gizli-sifre-26';
const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const bilingual = (e) => !!e && typeof e.message === 'string' && typeof e.messageEn === 'string'
  && e.message.length > 0 && e.messageEn.length > 0 && e.message !== e.messageEn;
const VIEW_KEYS = ['createdAt', 'id', 'text', 'updatedAt'];

// ---------------------------------------------------------------- sunucu yardimcilari

async function withServer(opts, fn) {
  const dataDir = opts.dataDir || tmp();
  const srv = await startServer({ port: 0, host: '127.0.0.1', quiet: true, backupIntervalMs: 0, ...opts, dataDir });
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
        const sock = ioc(base, {
          auth: { token }, query: { [SOCKET_TOKEN_PARAM]: token }, transports: ['websocket'], reconnection: false, forceNew: true,
        });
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
    if (!opts.keepDir) fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

const newSession = (api, name = 'Aksam') => api.http('POST', '/api/sessions', { name, adminUsername: 'masa', adminPassword: ADMIN_PW });

// Kriz Masasi + bir grup + iki delege (dela grupta, delb degil)
async function setup(api) {
  const created = (await newSession(api)).data;
  const A = await api.connect(created.token);
  const grp = (await A.opOk('group:create', { group: { name: 'Bati' } })).group;
  const d1 = (await A.opOk('profile:create', { username: 'dela', password: 'pw-dela', role: 'delegate', groupIds: [grp.id] })).profile;
  const d2 = (await A.opOk('profile:create', { username: 'delb', password: 'pw-delb', role: 'delegate' })).profile;
  const login = async (u) => (await api.http('POST', '/api/login', { code: created.code, username: u, password: `pw-${u}` })).data.token;
  const D1 = await api.connect(await login('dela'));
  const D2 = await api.connect(await login('delb'));
  return { created, A, D1, D2, d1, d2, grp, login };
}

// Delegenin from'dan sonra aldigi yamalardaki bulten kismi
const bulletinPatches = (c, from) => c.msgs.slice(from).filter((m) => m.event === 'patch' && m.data.bulletins).map((m) => m.data.bulletins);

// ---------------------------------------------------------------- saf oturum yardimcilari

function pureSession() {
  const admin = makeProfile({ username: 'masa', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Saf', admin });
  const g = { id: 'g_bati000001', name: 'Bati', nameEn: '', color: '#2563eb' };
  s.groups.push(g);
  const d1 = makeProfile({ username: 'dela', role: 'delegate', passHash: FAKE_HASH, groupIds: [g.id] });
  const d2 = makeProfile({ username: 'delb', role: 'delegate', passHash: FAKE_HASH });
  const obs = makeProfile({ username: 'izle', role: 'observer', passHash: FAKE_HASH });
  s.profiles.push(d1, d2, obs);
  return { s, admin, d1, d2, obs, g };
}

const errorOf = (fn) => { try { fn(); } catch (e) { return e; } return null; };

// ================================================================ 2.1 bulten op'lari ve yetki

test('aksam-delege 2.1: bulten ekle/guncelle/sil; metin kirpilir, updatedAt yalniz metin degisince oynar, gunluk yazilir', () => {
  const { s, admin } = pureSession();
  const r = applyOp(s, admin, { kind: 'bulletin:add', text: '  Limanda patlama  ', visibility: { mode: 'public' } });
  const b = r.data.bulletin;
  assert.equal(b.text, 'Limanda patlama');
  assert.deepEqual(Object.keys(b).sort(), ['createdAt', 'id', 'text', 'updatedAt', 'visibility']);
  assert.equal(b.visibility.mode, 'public');
  assert.equal(s.bulletins.length, 1);
  assert.deepEqual([...r.changed.bulletins], [b.id]);
  assert.equal(s.log.at(-1).action, 'bulletin:add');
  assert.equal(s.log.at(-1).title, 'Limanda patlama');

  // yalniz gorunurluk: updatedAt ayni
  const rev = s.rev;
  const u1 = applyOp(s, admin, { kind: 'bulletin:update', id: b.id, visibility: { mode: 'admin' } }).data.bulletin;
  assert.equal(u1.updatedAt, b.updatedAt);
  assert.equal(u1.visibility.mode, 'admin');
  assert.equal(s.rev, rev + 1);
  // ayni deger: salt okunur (rev ve gunluk artmaz)
  const logLen = s.log.length;
  const same = applyOp(s, admin, { kind: 'bulletin:update', id: b.id, text: 'Limanda patlama', visibility: { mode: 'admin' } });
  assert.equal(same.readOnly, true);
  assert.equal(s.rev, rev + 1);
  assert.equal(s.log.length, logLen);
  // metin degisti: updatedAt ileri
  const before = Date.now();
  const u2 = applyOp(s, admin, { kind: 'bulletin:update', id: b.id, text: 'Liman kapatildi' }).data.bulletin;
  assert.equal(u2.text, 'Liman kapatildi');
  assert.ok(u2.updatedAt >= before && u2.createdAt === b.createdAt);
  assert.equal(u2.visibility.mode, 'admin', 'gorunurluk korunur');
  // varsayilan gorunurluk yalniz Kriz Masasi; 'inherit' de oyle
  const d = applyOp(s, admin, { kind: 'bulletin:add', text: 'Taslak' }).data.bulletin;
  assert.equal(d.visibility.mode, 'admin');
  const inh = applyOp(s, admin, { kind: 'bulletin:add', text: 'Miras', visibility: { mode: 'inherit' } }).data.bulletin;
  assert.equal(inh.visibility.mode, 'admin');
  // sil; son bulten silinince alan kalkar
  for (const x of [...s.bulletins]) applyOp(s, admin, { kind: 'bulletin:delete', id: x.id });
  assert.equal('bulletins' in s, false, 'bos liste oturumda durmaz');
  assert.equal(s.log.at(-1).action, 'bulletin:delete');
});

test('aksam-delege 2.1: metin dogrulamasi iki dilli; delege ve gozlemci hicbir bulten op u calistiramaz, hata kimlik ele vermez', () => {
  const { s, admin, d1, obs } = pureSession();
  for (const text of ['', '   ', 'x'.repeat(BULLETIN_TEXT_MAX + 1), 42, null, { a: 1 }]) {
    const e = errorOf(() => applyOp(s, admin, { kind: 'bulletin:add', text }));
    assert.ok(bilingual(e), `metin ${JSON.stringify(text).slice(0, 20)}`);
  }
  assert.equal(applyOp(s, admin, { kind: 'bulletin:add', text: 'x'.repeat(BULLETIN_TEXT_MAX) }).data.bulletin.text.length, BULLETIN_TEXT_MAX);
  const e = errorOf(() => applyOp(s, admin, { kind: 'bulletin:add', text: 'a', visibility: 'public' }));
  assert.ok(bilingual(e), 'gorunurluk nesne olmali');
  const id = s.bulletins[0].id;
  for (const P of [d1, obs]) {
    const errs = [
      errorOf(() => applyOp(s, P, { kind: 'bulletin:add', text: 'emir' })),
      errorOf(() => applyOp(s, P, { kind: 'bulletin:update', id, text: 'yanit' })),
      errorOf(() => applyOp(s, P, { kind: 'bulletin:update', id: 'bn_yokyokyok1', text: 'yanit' })),
      errorOf(() => applyOp(s, P, { kind: 'bulletin:delete', id })),
      errorOf(() => applyOp(s, P, { kind: 'snapshot:compare', from: 'n_yok', to: 'current' })),
    ];
    for (const x of errs) assert.ok(bilingual(x), P.role);
    // var olan ve olmayan kimlik ayni hata: varlik kahini yok
    assert.equal(errs[1].message, errs[2].message);
  }
  assert.equal(s.bulletins.length, 1);
  assert.equal(s.bulletins[0].text.length, BULLETIN_TEXT_MAX, 'delegenin denemesi hicbir seyi degistirmedi');
  assert.ok(bilingual(errorOf(() => applyOp(s, admin, { kind: 'bulletin:delete', id: 'bn_yokyokyok1' }))));
});

test('aksam-delege 2.1: tavan 500 bulten; tavanda yeni bulten iki dilli hatayla reddedilir, eskiler silinmez', () => {
  const { s, admin } = pureSession();
  for (let i = 0; i < BULLETINS_MAX; i++) applyOp(s, admin, { kind: 'bulletin:add', text: `b${i}` });
  assert.equal(s.bulletins.length, 500);
  const e = errorOf(() => applyOp(s, admin, { kind: 'bulletin:add', text: 'fazla' }));
  assert.ok(bilingual(e));
  assert.match(e.message, /500/);
  assert.equal(s.bulletins.length, 500);
  assert.equal(s.bulletins[0].text, 'b0', 'en eski yerinde');
  applyOp(s, admin, { kind: 'bulletin:delete', id: s.bulletins[0].id });
  applyOp(s, admin, { kind: 'bulletin:add', text: 'yer acildi' });
  assert.equal(s.bulletins.at(-1).text, 'yer acildi');
  // diskten gelen fazlalik da 500'e iner (en yeniler kalir)
  const many = Array.from({ length: 520 }, (_, i) => ({ id: `bn_disk${String(i).padStart(6, '0')}`, text: `d${i}`, createdAt: i, updatedAt: i }));
  const n = normalizeBulletins(many);
  assert.equal(n.length, 500);
  assert.equal(n[0].text, 'd20');
});

test('aksam-delege 2.1: profil ya da grup silinince bultenin gorunurluk listelerinden duser', () => {
  const { s, admin, d1, d2, g } = pureSession();
  const b = applyOp(s, admin, {
    kind: 'bulletin:add', text: 'Secili', visibility: { mode: 'custom', allowedProfiles: [d1.id, d2.id, 'p_yokyokyok1'], allowedGroups: [g.id] },
  }).data.bulletin;
  assert.deepEqual(b.visibility.allowedProfiles, [d1.id, d2.id], 'olmayan profil yazilmaz');
  const r1 = applyOp(s, admin, { kind: 'profile:delete', id: d2.id });
  assert.ok(r1.changed.bulletins.has(b.id));
  assert.deepEqual(s.bulletins[0].visibility.allowedProfiles, [d1.id]);
  const r2 = applyOp(s, admin, { kind: 'group:delete', id: g.id });
  assert.ok(r2.changed.bulletins.has(b.id));
  assert.deepEqual(s.bulletins[0].visibility.allowedGroups, []);
  assert.equal(s.bulletins[0].updatedAt, b.updatedAt, 'gorunurluk temizligi metni degistirmez');
});

// ================================================================ 2.1 gorunurluk suzmesi

test('aksam-delege 2.1: filterStateFor delegeye yalniz gorebildigi bultenleri visibility alanisiz verir; sunum kipi yalniz herkese acik', () => {
  const { s, admin, d1, d2, obs, g } = pureSession();
  const add = (text, visibility) => applyOp(s, admin, { kind: 'bulletin:add', text, visibility }).data.bulletin;
  add('HERKES', { mode: 'public' });
  add('MASA_GIZLI', { mode: 'admin' });
  add('GRUP_BATI', { mode: 'custom', allowedGroups: [g.id] });
  add('YALNIZ_DELB', { mode: 'custom', allowedProfiles: [d2.id] });
  const full = buildFullState(s);
  const texts = (p) => filterStateFor(full, p).bulletins.map((b) => b.text).sort();
  assert.deepEqual(texts(d1), ['GRUP_BATI', 'HERKES']);
  assert.deepEqual(texts(d2), ['HERKES', 'YALNIZ_DELB']);
  assert.deepEqual(texts(obs), ['HERKES']);
  // sunum kipi izleyicisi (public/js/store.js PUBLIC_VIEWER ile ayni bicim)
  const viewer = { id: '\u0000public-viewer', role: 'observer', groupIds: [], canEdit: false };
  assert.deepEqual(texts(viewer), ['HERKES']);
  // Kriz Masasi her seyi ham gorur
  const adm = filterStateFor(full, admin).bulletins;
  assert.equal(adm.length, 4);
  assert.ok(adm.every((b) => b.visibility));
  for (const p of [d1, d2, obs, viewer]) {
    for (const b of filterStateFor(full, p).bulletins) assert.deepEqual(Object.keys(b).sort(), VIEW_KEYS);
    const json = JSON.stringify(filterStateFor(full, p));
    assert.equal(json.includes('MASA_GIZLI'), false);
    assert.equal(json.includes('allowedProfiles') && json.includes(d2.id) && p !== d2, false);
  }
  // eski durum (alan yok) bos liste verir
  const old = { ...full };
  delete old.bulletins;
  assert.deepEqual(filterStateFor(old, d1).bulletins, []);
  // bozuk gorunurluk yalniz Kriz Masasi sayilir
  assert.equal(viewOfBulletin(d1, { id: 'bn_x00000001', text: 'x', visibility: { mode: 'inherit' } }), null);
  assert.equal(viewOfBulletin(d1, { id: 'bn_x00000001', text: 'x' }), null);
});

test('aksam-delege 2.1: gercek zamanli yama profil basina; gorunur oldu upsert, gorunmez oldu remove, gorunur kalan degismeyen kopyaya yama yok', async () => {
  await withServer({}, async (api) => {
    const { A, D1, D2, d2, grp, login } = await setup(api);
    let f1 = D1.msgs.length;
    let f2 = D2.msgs.length;
    const b = (await A.opOk('bulletin:add', { text: 'GIZLI_BULTEN', visibility: { mode: 'admin' } })).bulletin;
    await bariyerler(D1, D2);
    assert.deepEqual(D1.msgs.slice(f1).filter((m) => m.event !== 'patch' || m.data.bulletins), [], 'gizli bulten: delegeye hicbir sey');
    assert.equal(JSON.stringify(D1.msgs).includes('GIZLI_BULTEN'), false);
    assert.equal(JSON.stringify(D2.msgs).includes('GIZLI_BULTEN'), false);
    // admin ham bulteni alir
    assert.ok(A.msgs.some((m) => m.event === 'patch' && m.data.bulletins && m.data.bulletins.upsert.some((x) => x.id === b.id && x.visibility)));

    // gruba acildi: D1 upsert, D2 hicbir sey
    f1 = D1.msgs.length; f2 = D2.msgs.length;
    await A.opOk('bulletin:update', { id: b.id, visibility: { mode: 'custom', allowedGroups: [grp.id] } });
    await bariyerler(D1, D2);
    let p1 = bulletinPatches(D1, f1);
    assert.equal(p1.length, 1);
    assert.deepEqual(Object.keys(p1[0].upsert[0]).sort(), VIEW_KEYS);
    assert.equal(p1[0].upsert[0].text, 'GIZLI_BULTEN');
    assert.equal(D2.msgs.slice(f2).filter((m) => m.event !== 'error').length, 0, 'D2 hicbir mesaj almadi');

    // D2 de eklendi: D1'in kopyasi ayni (yama yok), D2 upsert
    f1 = D1.msgs.length; f2 = D2.msgs.length;
    await A.opOk('bulletin:update', { id: b.id, visibility: { mode: 'custom', allowedGroups: [grp.id], allowedProfiles: [d2.id] } });
    await bariyerler(D1, D2);
    assert.deepEqual(D1.msgs.slice(f1), [], 'gorunur kalan delegeye yama ve rev artisi yok');
    assert.equal(bulletinPatches(D2, f2)[0].upsert[0].id, b.id);

    // metin degisti: ikisi de upsert
    f1 = D1.msgs.length; f2 = D2.msgs.length;
    await A.opOk('bulletin:update', { id: b.id, text: 'YENI_METIN' });
    await bariyerler(D1, D2);
    assert.equal(bulletinPatches(D1, f1)[0].upsert[0].text, 'YENI_METIN');
    assert.equal(bulletinPatches(D2, f2)[0].upsert[0].text, 'YENI_METIN');

    // D2'den gizlendi: D2 remove, D1 hicbir sey
    f1 = D1.msgs.length; f2 = D2.msgs.length;
    await A.opOk('bulletin:update', { id: b.id, visibility: { mode: 'custom', allowedGroups: [grp.id] } });
    await bariyerler(D1, D2);
    assert.deepEqual(D1.msgs.slice(f1), []);
    assert.deepEqual(bulletinPatches(D2, f2), [{ upsert: [], remove: [b.id] }]);

    // silindi: D1 remove, D2 (zaten gormuyordu) hicbir sey
    f1 = D1.msgs.length; f2 = D2.msgs.length;
    await A.opOk('bulletin:delete', { id: b.id });
    await bariyerler(D1, D2);
    assert.deepEqual(bulletinPatches(D1, f1), [{ upsert: [], remove: [b.id] }]);
    assert.deepEqual(D2.msgs.slice(f2), []);

    // delegeye giden hicbir bulten nesnesinde visibility yok; delege yazamaz
    for (const C of [D1, D2]) {
      for (const m of C.msgs) {
        const list = m.event === 'state' ? m.data.bulletins : m.event === 'patch' && m.data.bulletins ? m.data.bulletins.upsert : [];
        for (const x of list || []) assert.deepEqual(Object.keys(x).sort(), VIEW_KEYS);
      }
      const r = await C.op('bulletin:add', { text: 'yanit' });
      assert.equal(r.ok, false);
      assert.ok(r.error && r.errorEn && r.error !== r.errorEn);
    }
    // yeni baglanan delege tam durumda yalniz gorebildigini alir
    await A.opOk('bulletin:add', { text: 'HERKESE', visibility: { mode: 'public' } });
    await A.opOk('bulletin:add', { text: 'MASAYA', visibility: { mode: 'admin' } });
    const D3 = await api.connect(await login('delb'));
    assert.deepEqual(D3.state().bulletins.map((x) => x.text), ['HERKESE']);
  });
});

// ================================================================ 2.1 tasinma: yedek, proje, kriz turu, eski dosya

test('aksam-delege 2.1: eski oturum ve proje dosyasi acilir; bos bulten listesi diske, yedege, projeye yazilmaz', async () => {
  const { s } = pureSession();
  delete s.bulletins;
  upgradeSession(s, () => {});
  assert.equal('bulletins' in s, false, 'eski oturuma alan eklenmez');
  s.bulletins = [];
  upgradeSession(s, () => {});
  assert.equal('bulletins' in s, false, 'bos liste kalkar');
  s.bulletins = [{ id: 'bn_iyi0000001', text: ' tamam ', createdAt: 5, visibility: { mode: 'public' } }, { id: 'bozuk', text: 'x' }, { id: 'bn_bos0000001', text: '  ' }, 7];
  upgradeSession(s, () => {});
  assert.deepEqual(s.bulletins.map((b) => [b.id, b.text, b.updatedAt]), [['bn_iyi0000001', 'tamam', 5]]);

  await withServer({}, async (api) => {
    const created = (await newSession(api)).data;
    const A = await api.connect(created.token);
    const file = path.join(api.dataDir, 'sessions', `${created.sessionId}.json`);
    await A.opOk('layer:create', { layer: { name: 'K' } });
    await kosulBekle(() => fs.existsSync(file) && JSON.parse(fs.readFileSync(file, 'utf8')).layers.length === 1, { ne: 'oturum dosyasi' });
    assert.equal('bulletins' in JSON.parse(fs.readFileSync(file, 'utf8')), false);
    const sess = api.srv.db.get(created.sessionId);
    const bfile = await api.srv.backups.backupSession(sess, { force: true });
    const backupDir = path.join(api.dataDir, 'backups', created.sessionId);
    const doc = JSON.parse(fs.readFileSync(path.join(backupDir, fs.readdirSync(backupDir)[0]), 'utf8'));
    assert.ok(bfile !== undefined);
    assert.equal('bulletins' in doc.session || 'bulletins' in doc.data, false, 'yedege bos alan yazilmaz');
    const exp = await api.http('GET', `/api/sessions/${created.sessionId}/export`, undefined, { token: created.token });
    assert.equal(exp.status, 200);
    assert.equal('bulletins' in exp.data, false, 'projeye bos alan yazilmaz');
    // eski proje (alan yok) acilir, alan eklenmez
    const imp = await api.http('POST', '/api/sessions/import', { project: exp.data });
    assert.equal(imp.status, 201, imp.text);
    assert.equal('bulletins' in api.srv.db.get(imp.data.sessionId), false);
    // son bulten silinince dosyadan da kalkar
    const b = (await A.opOk('bulletin:add', { text: 'gecici' })).bulletin;
    await kosulBekle(() => 'bulletins' in JSON.parse(fs.readFileSync(file, 'utf8')), { ne: 'bulten diske' });
    await A.opOk('bulletin:delete', { id: b.id });
    await kosulBekle(() => !('bulletins' in JSON.parse(fs.readFileSync(file, 'utf8'))), { ne: 'bulten diskten' });
  });
});

test('aksam-delege 2.1: proje dosyasi bultenleri gorunurlukleriyle tasir (gidis-donus); olmayan taraf listeden duser', async () => {
  await withServer({}, async (api) => {
    const { created, A, d1, grp } = await setup(api);
    await A.opOk('bulletin:add', { text: 'Herkese duyuru', visibility: { mode: 'public' } });
    await A.opOk('bulletin:add', { text: 'Bati icin', visibility: { mode: 'custom', allowedGroups: [grp.id], allowedProfiles: [d1.id] } });
    const before = api.srv.db.get(created.sessionId).bulletins;
    const exp = await api.http('GET', `/api/sessions/${created.sessionId}/export`, undefined, { token: created.token });
    assert.deepEqual(exp.data.bulletins, before);
    const imp = await api.http('POST', '/api/sessions/import', { project: exp.data });
    assert.equal(imp.status, 201, imp.text);
    assert.deepEqual(api.srv.db.get(imp.data.sessionId).bulletins, before, 'kimlik, metin, zaman ve gorunurluk ayni');
    // ice aktarilan komitede delege yine yalniz gorebildigini alir
    const tok = (await api.http('POST', '/api/login', { code: imp.data.code, username: 'dela', password: 'pw-dela' })).data.token;
    const D = await api.connect(tok);
    assert.deepEqual(D.state().bulletins.map((b) => b.text), ['Herkese duyuru', 'Bati icin']);
    const tok2 = (await api.http('POST', '/api/login', { code: imp.data.code, username: 'delb', password: 'pw-delb' })).data.token;
    assert.deepEqual((await api.connect(tok2)).state().bulletins.map((b) => b.text), ['Herkese duyuru']);
  });
  // saf: proje dosyasinda olmayan grup ve profil gorunurlukten duser; bozuk bulten atlanir
  const admin = makeProfile({ username: 'masa', role: 'admin', passHash: FAKE_HASH });
  const project = {
    format: 'zorby-map-project', version: 1, name: 'P', profiles: [admin], groups: [],
    bulletins: [
      { id: 'bn_proje00001', text: 'x', createdAt: 1, updatedAt: 2, visibility: { mode: 'custom', allowedProfiles: [admin.id, 'p_yokyokyok1'], allowedGroups: ['g_yokyokyok1'] } },
      { id: 'bn_proje00002', text: '' },
    ],
  };
  const s = sessionFromProject(project);
  assert.equal(s.bulletins.length, 1);
  assert.deepEqual(s.bulletins[0].visibility.allowedProfiles, [admin.id]);
  assert.deepEqual(s.bulletins[0].visibility.allowedGroups, []);
});

test('aksam-delege 2.1: kriz turu bulten tasimaz; tur geri yuklenince bultenler bugunku haliyle kalir', async () => {
  await withServer({}, async (api) => {
    const created = (await newSession(api)).data;
    const A = await api.connect(created.token);
    const b1 = (await A.opOk('bulletin:add', { text: 'TUR_ONCESI', visibility: { mode: 'public' } })).bulletin;
    const lid = (await A.opOk('layer:create', { layer: { name: 'K' } })).layer.id;
    const round = (await A.opOk('snapshot:create', { name: 'Tur 1' })).snapshot;
    const roundFile = path.join(api.dataDir, 'snapshots', created.sessionId, `${round.id}.json`);
    const rtext = fs.readFileSync(roundFile, 'utf8');
    assert.equal(rtext.includes('bulletins') || rtext.includes('TUR_ONCESI'), false, 'tur dosyasinda bulten yok');
    await A.opOk('bulletin:delete', { id: b1.id });
    const b2 = (await A.opOk('bulletin:add', { text: 'TUR_SONRASI' })).bulletin;
    await A.opOk('item:create', { item: { type: 'marker', layerId: lid, title: 'sonra', geometry: { type: 'Point', coordinates: [30, 40] } } });
    await A.opOk('snapshot:restore', { id: round.id });
    const s = api.srv.db.get(created.sessionId);
    assert.equal(s.items.length, 0, 'harita tura dondu');
    assert.deepEqual(s.bulletins.map((b) => b.id), [b2.id], 'bultenler bugunku haliyle');
  });
});

test('aksam-delege 2.1: sunucu yedegi bultenleri tasir; bozuk dosya yedekten kurulunca geri gelir, backup:restore bultene dokunmaz', async () => {
  const dataDir = tmp();
  let sid;
  let code;
  try {
    await withServer({ dataDir, keepDir: true }, async (api) => {
      const created = (await newSession(api)).data;
      sid = created.sessionId;
      code = created.code;
      const A = await api.connect(created.token);
      await A.opOk('group:create', { group: { name: 'G' } });
      await A.opOk('bulletin:add', { text: 'YEDEKTE', visibility: { mode: 'public' } });
      const s = api.srv.db.get(sid);
      await api.srv.backups.backupSession(s, { force: true });
      const dir = path.join(dataDir, 'backups', sid);
      const doc = JSON.parse(fs.readFileSync(path.join(dir, fs.readdirSync(dir)[0]), 'utf8'));
      assert.deepEqual(doc.session.bulletins, s.bulletins, 'yedegin oturum kisminda');
      assert.equal('bulletins' in doc.data, false, 'geri yuklenen harita kisminda degil');
      // yedekten geri donus: harita yedege, bultenler bugunku
      const id = (await A.opOk('backup:list', {})).backups[0].id;
      await A.opOk('bulletin:add', { text: 'SONRADAN' });
      await A.opOk('backup:restore', { id });
      assert.deepEqual(api.srv.db.get(sid).bulletins.map((b) => b.text), ['YEDEKTE', 'SONRADAN']);
      await api.srv.backups.backupSession(api.srv.db.get(sid), { force: true });
    });
    const file = path.join(dataDir, 'sessions', `${sid}.json`);
    const text = fs.readFileSync(file, 'utf8');
    fs.writeFileSync(file, text.slice(0, Math.floor(text.length / 2)));
    await withServer({ dataDir }, async (api) => {
      const s = api.srv.db.get(sid);
      assert.ok(s, 'yedekten kuruldu');
      assert.equal(s.code, code);
      assert.deepEqual(s.bulletins.map((b) => b.text), ['YEDEKTE', 'SONRADAN']);
    });
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

// ================================================================ D-7 alan kumesi

test('aksam-delege D-7: bulten alan kumesi ve delegeye giden kume sabit listeyle karsilastirilir (yeni alan karar ister)', () => {
  const rich = {
    id: 'bn_abcdef1234', text: 't', createdAt: 1, updatedAt: 2, visibility: { mode: 'public', allowedProfiles: ['p_a'], allowedGroups: ['g_b'] },
    by: 'p_abcdef12', replies: [{ text: 'yanit' }], secret: 'x',
  };
  const b = normalizeBulletin(rich);
  assert.deepEqual(Object.keys(b).sort(), ['createdAt', 'id', 'text', 'updatedAt', 'visibility']);
  assert.deepEqual(Object.keys(b.visibility).sort(), ['allowedGroups', 'allowedProfiles', 'isPublic', 'mode']);
  const delegate = { id: 'p_cccccc12', role: 'delegate', groupIds: [], canEdit: true };
  assert.deepEqual(Object.keys(viewOfBulletin(delegate, b)).sort(), VIEW_KEYS);
  // bozuk ham kayitta fazladan alan olsa da delegeye yalniz dort alan gider
  assert.deepEqual(Object.keys(viewOfBulletin(delegate, { ...rich })).sort(), VIEW_KEYS);
  // delegenin tam durumunun ust duzey anahtarlari (bulten eklendi)
  const { s, d1 } = pureSession();
  assert.deepEqual(Object.keys(filterStateFor(buildFullState(s), d1)).sort(),
    ['bulletins', 'countries', 'groups', 'items', 'layers', 'log', 'me', 'online', 'palette', 'profiles', 'session']);
});

// ================================================================ 2.3 tur karsilastirmasi

function compareFixture() {
  const { s, admin, d1 } = pureSession();
  const lid = applyOp(s, admin, { kind: 'layer:create', layer: { name: 'Katman A', nameEn: 'Layer A' } }).data.layer.id;
  const mk = (title) => applyOp(s, admin, { kind: 'item:create', item: { type: 'marker', layerId: lid, title, geometry: { type: 'Point', coordinates: [30, 40] } } }).data.item;
  const a = mk('Alfa');
  const b = mk('Bravo');
  s.countries.TUR = normalizeCountryOverride({ code: 'TUR', name: 'Anadolu', layerId: '' });
  s.countries.GRC = normalizeCountryOverride({ code: 'GRC', name: '', layerId: '' });
  const r1 = applyOp(s, admin, { kind: 'snapshot:create', name: 'Tur 1' }).data.snapshot;
  // tur 1 ile 2 arasi: oge ekle, degistir, sil; ulke ekle/degistir/kaldir; catisma uygula
  const c = mk('Charlie');
  applyOp(s, admin, { kind: 'item:update', id: a.id, patch: { title: 'Alfa 2' } });
  applyOp(s, admin, { kind: 'item:delete', id: b.id });
  s.countries = { ...s.countries, TUR: { ...s.countries.TUR, hidden: true }, SYR: normalizeCountryOverride({ code: 'SYR', name: 'Suriye', layerId: '' }) };
  delete s.countries.GRC;
  s.factions = [{ id: 'f_mavi000001', name: 'Mavi' }, { id: 'f_kirmizi001', name: 'Kirmizi' }];
  const battle = (id, applied, appliedAt) => ({
    id, sides: [{ factions: [{ id: 'f_mavi000001', name: 'eski' }] }, { factions: [{ id: 'f_kirmizi001', name: 'Kirmizi' }] }],
    applied, ...(applied ? { appliedAt } : {}), gameDate: '2027-01-15', notes: [], roundsLog: [],
  });
  s.battles = [battle('b_uygulandi01', true, 1000), battle('b_bekliyor01', false)];
  const r2 = applyOp(s, admin, { kind: 'snapshot:create', name: 'Tur 2' }).data.snapshot;
  return { s, admin, d1, r1, r2, a, b, c, lid };
}

test('aksam-delege 2.3: karsilastirma eklenen, silinen, degisen ogeleri (alan adlariyla), ulke degisikliklerini ve uygulanan catismalari verir', () => {
  const { s, admin, r1, r2, a, b, c } = compareFixture();
  const rev = s.rev;
  const logLen = s.log.length;
  const res = applyOp(s, admin, { kind: 'snapshot:compare', from: r1.id, to: r2.id });
  assert.equal(res.readOnly, true);
  assert.equal(s.rev, rev, 'oturum degismez');
  assert.equal(s.log.length, logLen, 'gecmise yazilmaz');
  const cmp = res.data.compare;
  assert.equal(cmp.from.id, r1.id);
  assert.equal(cmp.to.id, r2.id);
  assert.deepEqual(cmp.items.added.rows.map((x) => [x.id, x.title, x.layer.name, x.layer.nameEn]), [[c.id, 'Charlie', 'Katman A', 'Layer A']]);
  assert.deepEqual(cmp.items.removed.rows.map((x) => [x.id, x.title]), [[b.id, 'Bravo']]);
  assert.equal(cmp.items.changed.total, 1);
  assert.equal(cmp.items.changed.rows[0].id, a.id);
  assert.ok(cmp.items.changed.rows[0].fields.includes('title'));
  assert.equal(cmp.items.changed.rows[0].fields.includes('updatedAt'), false);
  assert.deepEqual(cmp.countries.added.rows.map((x) => [x.code, x.name]), [['SYR', 'Suriye']]);
  assert.deepEqual(cmp.countries.removed.rows.map((x) => x.code), ['GRC']);
  assert.ok(cmp.countries.removed.rows[0].name, 'adsiz ulke degisikligi Natural Earth adini alir');
  assert.deepEqual(cmp.countries.changed.rows.map((x) => [x.code, x.fields]), [['TUR', ['hidden']]]);
  assert.deepEqual(cmp.battles.rows, [{ id: 'b_uygulandi01', title: 'Mavi × Kirmizi', mode: 'battle', appliedAt: 1000, gameDate: '2027-01-15' }]);
  // sira onemsiz: eski olan from olur
  const rev2 = applyOp(s, admin, { kind: 'snapshot:compare', from: r2.id, to: r1.id }).data.compare;
  assert.deepEqual(rev2, cmp);
  // simdiki durumla: tur 2'den sonra degisiklik yok
  const now = applyOp(s, admin, { kind: 'snapshot:compare', from: r2.id, to: 'current' }).data.compare;
  assert.deepEqual(now.to, { current: true });
  for (const k of ['added', 'removed', 'changed']) {
    assert.equal(now.items[k].total, 0, k);
    assert.equal(now.countries[k].total, 0, k);
  }
  assert.equal(now.battles.total, 0, 'tur 2 zaten uygulanmis catismayi tasiyor');
  const fromR1 = applyOp(s, admin, { kind: 'snapshot:compare', from: r1.id }).data.compare;
  assert.equal(fromR1.battles.total, 1, 'to verilmezse simdiki durum');
});

test('aksam-delege 2.3: her liste en fazla 200 satir + toplam; tur yoksa iki dilli hata; delege calistiramaz', () => {
  const { s, admin, d1, r1, lid } = compareFixture();
  for (let i = 0; i < 250; i++) {
    applyOp(s, admin, { kind: 'item:create', item: { type: 'marker', layerId: lid, title: `n${i}`, geometry: { type: 'Point', coordinates: [i % 90, 1] } } });
  }
  const cmp = applyOp(s, admin, { kind: 'snapshot:compare', from: r1.id, to: 'current' }).data.compare;
  assert.equal(cmp.items.added.total, 251);
  assert.equal(cmp.items.added.rows.length, COMPARE_ROWS_MAX);
  assert.equal(COMPARE_ROWS_MAX, 200);
  for (const op of [{ from: 'n_yokyokyok1', to: 'current' }, { from: r1.id, to: 'n_yokyokyok1' }, { from: r1.id, to: r1.id }, { from: '', to: 'current' }]) {
    assert.ok(bilingual(errorOf(() => applyOp(s, admin, { kind: 'snapshot:compare', ...op }))), JSON.stringify(op));
  }
  // dosyasi olmayan tur (dosya kipi, ctx'te icerik yok)
  s.snapshots.push({ id: 'n_dosyasiz001', name: 'Dosyasiz', createdAt: 1 });
  const e = errorOf(() => applyOp(s, admin, { kind: 'snapshot:compare', from: 'n_dosyasiz001', to: 'current' }, { compareRounds: {} }));
  assert.ok(bilingual(e));
  assert.match(e.message, /dosyası yok/);
  assert.ok(bilingual(errorOf(() => applyOp(s, d1, { kind: 'snapshot:compare', from: r1.id, to: 'current' }))));
  // saf fonksiyon girdileri degistirmez
  const A = { items: [{ id: 'i_1', title: 'a', updatedAt: 1 }], countries: {}, layers: [] };
  const B = { items: [{ id: 'i_1', title: 'a', updatedAt: 9 }], countries: {}, layers: [] };
  const copyA = JSON.stringify(A);
  assert.equal(compareRounds(A, B).items.changed.total, 0, 'yalniz updatedAt degisimi sayilmaz');
  assert.equal(JSON.stringify(A), copyA);
});

test('aksam incelemesi DELEGE-1: ayni karsilastirma tur dosyalarini yeniden istemez; simdiki durumda rev degisince yeniden hesaplanir', () => {
  const { s, admin, lid } = compareFixture();
  // dosya kipindeki iki tur: ust bilgi oturumda, icerik ctx'te (realtime.js on adimi gibi)
  const d1 = JSON.parse(JSON.stringify({ items: s.items, countries: s.countries, layers: s.layers, battles: [] }));
  applyOp(s, admin, { kind: 'item:create', item: { type: 'marker', layerId: lid, title: 'Delta', geometry: { type: 'Point', coordinates: [31, 40] } } });
  const d2 = JSON.parse(JSON.stringify({ items: s.items, countries: s.countries, layers: s.layers, battles: [] }));
  s.snapshots.push({ id: 'n_dosya00001', name: 'D1', createdAt: 10 }, { id: 'n_dosya00002', name: 'D2', createdAt: 20 });
  assert.equal(cachedCompare(s, { from: 'n_dosya00001', to: 'n_dosya00002' }), null, 'once onbellek bos');
  const first = applyOp(s, admin, { kind: 'snapshot:compare', from: 'n_dosya00001', to: 'n_dosya00002' },
    { compareRounds: { n_dosya00001: d1, n_dosya00002: d2 } }).data.compare;
  assert.equal(first.items.added.total, 1);
  assert.ok(cachedCompare(s, { from: 'n_dosya00002', to: 'n_dosya00001' }), 'sira onemsiz');
  // ikinci istek: dosya yok ama ozet hazir; ust bilgi (ad) yine guncel okunur
  s.snapshots.find((n) => n.id === 'n_dosya00001').name = 'D1 yeni ad';
  const again = applyOp(s, admin, { kind: 'snapshot:compare', from: 'n_dosya00001', to: 'n_dosya00002' }, { compareRounds: {} }).data.compare;
  assert.deepEqual({ ...again, from: null }, { ...first, from: null });
  assert.equal(again.from.name, 'D1 yeni ad');
  // turlar arasi ozet oturum degisse de gecerli (turlar yazildiktan sonra degismez)
  applyOp(s, admin, { kind: 'item:create', item: { type: 'marker', layerId: lid, title: 'Echo', geometry: { type: 'Point', coordinates: [32, 40] } } });
  assert.ok(cachedCompare(s, { from: 'n_dosya00001', to: 'n_dosya00002' }));
  // simdiki durumla: rev ilerleyince eski ozet kullanilmaz, dosya yeniden gerekir
  const cur = applyOp(s, admin, { kind: 'snapshot:compare', from: 'n_dosya00002', to: 'current' }, { compareRounds: { n_dosya00002: d2 } }).data.compare;
  assert.equal(cur.items.added.total, 1, 'Echo');
  assert.ok(cachedCompare(s, { from: 'n_dosya00002', to: 'current' }));
  applyOp(s, admin, { kind: 'item:create', item: { type: 'marker', layerId: lid, title: 'Foxtrot', geometry: { type: 'Point', coordinates: [33, 40] } } });
  assert.equal(cachedCompare(s, { from: 'n_dosya00002', to: 'current' }), null, 'rev degisti');
  const e = errorOf(() => applyOp(s, admin, { kind: 'snapshot:compare', from: 'n_dosya00002', to: 'current' }, { compareRounds: {} }));
  assert.match(e.message, /dosyası yok/);
  const cur2 = applyOp(s, admin, { kind: 'snapshot:compare', from: 'n_dosya00002', to: 'current' }, { compareRounds: { n_dosya00002: d2 } }).data.compare;
  assert.equal(cur2.items.added.total, 2, 'Echo + Foxtrot');
});

test('aksam-delege 2.3: sunucuda dosyadaki turlar on adimda okunur; ham tur istemciye gitmez, delege istegi reddedilir', async () => {
  await withServer({}, async (api) => {
    const { A, D1, created } = await setup(api);
    const lid = (await A.opOk('layer:create', { layer: { name: 'K' } })).layer.id;
    const r1 = (await A.opOk('snapshot:create', { name: 'Tur 1' })).snapshot;
    assert.ok(fs.existsSync(path.join(api.dataDir, 'snapshots', created.sessionId, `${r1.id}.json`)), 'tur dosya kipinde');
    await A.opOk('item:create', { item: { type: 'marker', layerId: lid, title: 'GIZLI_BIRLIK', geometry: { type: 'Point', coordinates: [30, 40] } } });
    const r2 = (await A.opOk('snapshot:create', { name: 'Tur 2' })).snapshot;
    const sess = () => api.srv.db.get(created.sessionId);
    const rev = sess().rev;
    // Onceki islemlerin (snapshot:create) gec gelen yamasi sayima karismasin: once bariyer, sonra sayim baslar
    await bariyer(A);
    const from = A.msgs.length;
    const cmp = (await A.opOk('snapshot:compare', { from: r1.id, to: r2.id })).compare;
    assert.equal(cmp.items.added.total, 1);
    assert.equal(cmp.items.added.rows[0].title, 'GIZLI_BIRLIK');
    assert.equal('data' in cmp.from || 'data' in cmp.to, false, 'ham tur icerigi yok');
    assert.equal(sess().rev, rev, 'rev degismedi');
    await bariyer(A);
    // Diske kayit ve cevrimici bilgisi sunucunun kendi zamanlayicisiyla gelir (realtime.js: { session: { savedAt } },
    // { online }); karsilastirma isleminin yayini degildir, sayima girmez (v19 D-6'dan beri kayit beklemesi bastan
    // baslamadigi icin bu bildirim karsilastirmanin ortasina daha sik denk gelir)
    const zamanlayici = (d) => d && typeof d === 'object' && Object.keys(d).every((k) => k === 'online'
      || (k === 'session' && d.session && Object.keys(d.session).every((x) => x === 'savedAt' || x === 'saveError')));
    assert.equal(A.msgs.slice(from).filter((m) => m.event === 'patch' && !zamanlayici(m.data)).length, 0, 'yayin yok');
    const now = (await A.opOk('snapshot:compare', { from: r1.id, to: 'current' })).compare;
    assert.equal(now.items.added.total, 1);
    const f1 = D1.msgs.length;
    const r = await D1.op('snapshot:compare', { from: r1.id, to: 'current' });
    assert.equal(r.ok, false);
    assert.equal(JSON.stringify(r).includes('GIZLI_BIRLIK'), false);
    await bariyer(D1);
    assert.equal(JSON.stringify(D1.msgs.slice(f1)).includes('GIZLI_BIRLIK'), false);
    const missing = await A.op('snapshot:compare', { from: 'n_yokyokyok1', to: 'current' });
    assert.equal(missing.ok, false);
    assert.ok(missing.error !== missing.errorEn && missing.errorEn);
  });
});

// ================================================================ 2.2 istemci: "yenilikler" saf hesabi

const view = (items = [], countries = {}, bulletins = []) => ({ items, countries, bulletins });
const it = (id, updatedAt, title = id) => ({ id, updatedAt, title });

test('aksam-delege 2.2: yenilikler ilk giriste bos (sel yok); yeni, degisen, kaybolan oge ve bulten', () => {
  const v0 = view([it('i_a', 10, 'Alfa'), it('i_b', 10, 'Bravo')], { TUR: { code: 'TUR', name: 'Anadolu', updatedAt: 5 } },
    [{ id: 'bn_1', text: 'ilk', createdAt: 3, updatedAt: 3 }]);
  const first = computeUpdates(v0, null);
  assert.equal(first.first, true);
  assert.equal(first.count, 0);
  const seen = snapshotSeen(v0, 100);
  assert.deepEqual(computeUpdates(v0, seen), { first: false, bulletins: [], map: [], count: 0 }, 'kaydedilen gorunumde okunmamis yok');
  const v1 = view([it('i_a', 20, 'Alfa 2'), it('i_c', 15, 'Charlie')], { TUR: { code: 'TUR', name: 'Anadolu', updatedAt: 9 } },
    [{ id: 'bn_1', text: 'ilk', createdAt: 3, updatedAt: 3 }, { id: 'bn_2', text: 'ikinci', createdAt: 30, updatedAt: 30 }]);
  const u = computeUpdates(v1, seen);
  assert.deepEqual(u.bulletins.map((b) => [b.id, b.status]), [['bn_2', 'new']]);
  assert.deepEqual(u.map.map((r) => [r.key, r.status, r.name]), [
    ['i:i_a', 'changed', 'Alfa 2'], ['i:i_c', 'new', 'Charlie'], ['c:TUR', 'changed', 'Anadolu'], ['i:i_b', 'gone', 'Bravo'],
  ]);
  assert.equal(u.count, 5);
  // taraf gozuyle: gidenler yok
  assert.equal(computeUpdates(v1, seen, { gone: false }).map.some((r) => r.status === 'gone'), false);
  // bulten metni degisti
  const v2 = { ...v1, bulletins: [{ id: 'bn_1', text: 'ilk!', createdAt: 3, updatedAt: 40 }] };
  assert.deepEqual(computeUpdates(v2, seen).bulletins, [{ id: 'bn_1', status: 'changed', stamp: 40 }]);
  // tek anahtar okundu: o satir duser, digerleri kalir; giden anahtar kayittan silinir
  const s2 = markSeen(seen, v1, ['i:i_c', 'i:i_b'], 200);
  const u2 = computeUpdates(v1, s2);
  assert.deepEqual(u2.map.map((r) => r.key), ['i:i_a', 'c:TUR']);
  assert.equal('i:i_b' in s2.e, false);
  // tumunu okundu
  assert.equal(computeUpdates(v1, snapshotSeen(v1)).count, 0);
  // bozuk kayit ilk giris gibi
  assert.equal(computeUpdates(v1, { v: 9 }).first, true);
  // ad sinirli tutulur
  const long = trackedOf(view([it('i_l', 1, 'x'.repeat(500))])).get('i:i_l');
  assert.ok(long.name.length <= 80);
});

test('aksam-delege 2.2: kayit en fazla 5000 oge tutar; tasan eski ogeler sonsuza dek "yeni" gorunmez, sonradan degisen gorunur', () => {
  const items = Array.from({ length: SEEN_MAX + 300 }, (_, i) => it(`i_${i}`, i + 1));
  const v = view(items);
  const seen = snapshotSeen(v);
  assert.equal(Object.keys(seen.e).length, SEEN_MAX);
  assert.equal(seen.floor, 300, 'atilan en buyuk damga');
  assert.equal(computeUpdates(v, seen).count, 0);
  const changed = view(items.map((x) => (x.id === 'i_5' ? { ...x, updatedAt: 99999 } : x)).concat([it('i_new', 99998)]));
  assert.deepEqual(computeUpdates(changed, seen).map.map((r) => [r.id, r.status]), [['i_5', 'new'], ['i_new', 'new']]);
  assert.ok(JSON.stringify(seen).length < 600000, 'depoya sigar');
  const merged = markSeen(seen, changed, ['i:i_5']);
  assert.equal(Object.keys(merged.e).length, SEEN_MAX);
});

test('aksam-delege 2.2: son gorulen kayit localStorage, olmazsa sessionStorage, o da olmazsa sayfa bellegi', () => {
  const mem = () => { const m = new Map(); return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) }; };
  const boom = { getItem() { throw new Error('SecurityError'); }, setItem() { throw new Error('SecurityError'); } };
  const key = seenKey('s_abc', 'p_def');
  assert.equal(key, 'nomos.updatesSeen.s_abc.p_def');
  assert.equal(seenKey('', 'p'), '');
  const rec = snapshotSeen(view([it('i_a', 1)]));
  const local = mem();
  const session = mem();
  assert.equal(saveSeen(key, rec, { local, session }), true);
  assert.deepEqual(loadSeen(key, { local: mem(), session }), rec, 'sessionStorage yedegi');
  resetSeenMemory();
  assert.equal(saveSeen(key, rec, { local: boom, session: boom }), false);
  assert.deepEqual(loadSeen(key, { local: boom, session: boom }), rec, 'sayfa bellegi');
  resetSeenMemory();
  assert.equal(loadSeen(key, { local: boom, session: null }), null);
  local.setItem(key, '{bozuk');
  assert.equal(loadSeen(key, { local, session: mem() }), null);
});

test('aksam-delege 2.3: karsilastirmadan bulten metni iki dilli, kisa ve yalniz sayilarla', () => {
  const { s, admin, r1 } = compareFixture();
  const cmp = applyOp(s, admin, { kind: 'snapshot:compare', from: r1.id, to: 'current' }).data.compare;
  const text = compareBulletinText(cmp);
  assert.match(text, /Kayıt karşılaştırması \("Tur 1" → şimdiki durum\): haritada 1 yeni, 1 kaldırılan, 1 değişen öğe; 3 ülke değişikliği; 1 uygulanan çatışma\./);
  assert.match(text, /Save point comparison \("Tur 1" → current state\): on the map 1 new, 1 removed, 1 changed item; 3 country changes; 1 battle applied\./);
  for (const secret of ['Charlie', 'Bravo', 'Alfa', 'Mavi', 'Kirmizi', 'Suriye']) assert.equal(text.includes(secret), false, secret);
  assert.ok(text.length <= BULLETIN_TEXT_MAX);
});

// ================================================================ 2.2 istemci: magaza, panel ve kaynak sozlesmeleri
// Buradan sonra tarayici globalleri kurulur (sunucu testleri bitti).

function memoryStorage() {
  const m = new Map();
  return { map: m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } };
}

class FakeNode {}
class FakeText extends FakeNode {
  constructor(text) { super(); this.data = String(text); this.parentNode = null; }
  get textContent() { return this.data; }
}
class FakeEl extends FakeNode {
  constructor(tag) {
    super();
    this.tagName = String(tag).toUpperCase();
    this.childNodes = [];
    this.parentNode = null;
    this.attrs = {};
    this.dataset = {};
    this.style = {};
    this.listeners = {};
    this.hidden = false;
    this.disabled = false;
    this.checked = false;
    this.className = '';
    this.value = '';
    const cls = new Set();
    this.classList = {
      add: (c) => cls.add(c), remove: (c) => cls.delete(c),
      contains: (c) => cls.has(c) || this.className.split(' ').includes(c),
      toggle: (c, on) => { const want = on === undefined ? !cls.has(c) : !!on; if (want) cls.add(c); else cls.delete(c); return want; },
    };
  }
  get children() { return this.childNodes.filter((n) => n instanceof FakeEl); }
  get firstChild() { return this.childNodes[0] || null; }
  get textContent() { return this.childNodes.map((n) => n.textContent).join(''); }
  set textContent(v) { this.childNodes = []; if (v !== '') this.append(new FakeText(v)); }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  removeAttribute(k) { delete this.attrs[k]; }
  addEventListener(ev, fn) { (this.listeners[ev] ||= []).push(fn); }
  removeEventListener() {}
  append(...nodes) { for (const n of nodes) { n.parentNode = this; this.childNodes.push(n); } }
  prepend(...nodes) { for (const n of nodes) { n.parentNode = this; this.childNodes.unshift(n); } }
  removeChild(n) { this.childNodes = this.childNodes.filter((x) => x !== n); n.parentNode = null; return n; }
  closest() { return null; }
  focus() {}
  scrollIntoView() {}
  querySelectorAll(sel) {
    const out = [];
    const want = sel.split(',').map((x) => x.trim());
    const match = (n) => want.some((w) => (w === '[data-zm-write]' ? !!n.dataset.zmWrite : w.startsWith('.') ? n.className.split(' ').includes(w.slice(1)) : n.tagName === w.toUpperCase()));
    const walk = (n) => { for (const c of n.children) { if (match(c)) out.push(c); walk(c); } };
    walk(this);
    return out;
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  all() {
    const out = [];
    const walk = (n) => { for (const c of n.children) { out.push(c); walk(c); } };
    walk(this);
    return out;
  }
}

let client = null;
async function browser() {
  if (client) return client;
  const local = memoryStorage();
  local.setItem('nomos.lang', 'tr');
  globalThis.localStorage = local;
  globalThis.sessionStorage = memoryStorage();
  globalThis.window = globalThis;
  globalThis.addEventListener = () => {};
  globalThis.removeEventListener = () => {};
  globalThis.Node = FakeNode;
  const roots = new Map();
  globalThis.document = {
    documentElement: new FakeEl('html'),
    body: new FakeEl('body'),
    activeElement: null,
    createElement: (tag) => new FakeEl(tag),
    createTextNode: (text) => new FakeText(text),
    getElementById: (id) => roots.get(id) || null,
    querySelector: () => null,
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  const { store, PUBLIC_VIEWER } = await import('../../public/js/store.js');
  client = { store, PUBLIC_VIEWER, roots, local };
  return client;
}

function clientState() {
  const { s, admin, d1, d2, g } = pureSession();
  const add = (text, visibility) => applyOp(s, admin, { kind: 'bulletin:add', text, visibility }).data.bulletin;
  const pub = add('HERKES', { mode: 'public' });
  const sec = add('MASA', { mode: 'admin' });
  const grp = add('GRUP', { mode: 'custom', allowedGroups: [g.id] });
  return { s, admin, d1, d2, pub, sec, grp };
}

test('aksam-delege 2.2: magaza bulten yamasini uygular; sunum kipi ve taraf gozu bultenleri suzer, visibility gorunmez', async () => {
  const { store, PUBLIC_VIEWER } = await browser();
  const { s, admin, d1, pub, sec, grp } = clientState();
  store.setState({ ...buildFullState(s), me: { ...admin } });
  assert.equal(store.view().bulletins.length, 3);
  store.setPresenting(true);
  assert.deepEqual(store.view().bulletins.map((b) => b.text), ['HERKES']);
  assert.deepEqual(Object.keys(store.view().bulletins[0]).sort(), VIEW_KEYS);
  assert.equal(filterStateFor(store.raw, PUBLIC_VIEWER).bulletins.length, 1);
  store.setPresenting(false);
  store.setViewAs(d1.id);
  assert.deepEqual(store.view().bulletins.map((b) => b.text).sort(), ['GRUP', 'HERKES']);
  store.setViewAs(null);
  // yama: upsert ve remove; yalniz bulten tasiyan yama haritayi yeniden cizdirmez (meta) ama bayrak tasir
  let got = null;
  const off = store.on('change', (d) => { got = d; });
  store.applyPatch({ rev: 9, bulletins: { upsert: [{ ...pub, text: 'HERKES 2' }], remove: [sec.id] } });
  off();
  assert.equal(got.bulletins, true);
  assert.equal(got.meta, true);
  assert.deepEqual(store.raw.bulletins.map((b) => b.text), ['HERKES 2', 'GRUP']);
  assert.equal(grp.text, 'GRUP');
  // delege durumu: alan yoksa (eski sunucu) bos liste
  const st = filterStateFor(buildFullState(s), d1);
  delete st.bulletins;
  store.setState({ ...st });
  assert.deepEqual(store.view().bulletins, []);
});

test('aksam-delege 2.2: Gelismeler paneli; delegede yazma kutusu yok, Kriz Masasinda baglanti yokken yazanlar kapali, okuma acik', async () => {
  const { store, roots } = await browser();
  const root = new FakeEl('div');
  roots.set('panel-updates', root);
  const panel = await import('../../public/js/panels/updates.js');
  const { s, admin, d1 } = clientState();
  // delege: once ilk giris (sel yok), sonra yeni bir oge ve bulten
  const dState = { ...filterStateFor(buildFullState(s), d1) };
  store.setConnected(true);
  store.setState(dState);
  panel.initUpdatesPanel();
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(root.all().some((n) => n.tagName === 'TEXTAREA'), false, 'delegede yazma kutusu yok');
  assert.ok(root.textContent.includes('HERKES'));
  assert.equal(root.textContent.includes('MASA'), false);
  const key = seenKey(s.id, d1.id);
  assert.ok(globalThis.localStorage.getItem(key), 'ilk giris kaydi yazildi');
  assert.ok(root.textContent.includes('Son bakışınızdan beri haritada yeni bir şey yok'));
  store.applyPatch({ rev: 2, items: { upsert: [{ id: 'i_yeni00001', layerId: '', type: 'marker', title: 'YENI_OGE', updatedAt: Date.now(), geometry: { type: 'Point', coordinates: [1, 2] } }], remove: [] } });
  await new Promise((r) => setTimeout(r, 80));
  assert.ok(root.textContent.includes('YENI_OGE'));
  assert.ok(root.textContent.includes('Haritada göster'));
  // "Tumunu okundu say" yerel: baglanti yokken de acik
  store.setConnected(false);
  const markBtn = root.all().find((n) => n.tagName === 'BUTTON' && n.textContent.includes('Tümünü okundu say'));
  assert.equal(markBtn.disabled, false);
  markBtn.listeners.click[0]();
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(root.textContent.includes('YENI_OGE'), false, 'okundu sayildi');

  // Kriz Masasi: yazma kutusu var; baglanti yokken yazan denetimler kapali, "Haritada goster" acik
  store.setConnected(true);
  store.setState({ ...buildFullState(s), me: { ...admin } });
  store.emit('viewAs', null);
  await new Promise((r) => setTimeout(r, 80));
  const area = root.all().find((n) => n.tagName === 'TEXTAREA');
  assert.ok(area, 'Kriz Masasinda yazma kutusu');
  assert.ok(root.textContent.includes('MASA') && root.textContent.includes('Sadece Kriz Masası'));
  store.applyPatch({ rev: 3, items: { upsert: [{ id: 'i_yeni00002', layerId: '', type: 'marker', title: 'IKINCI', updatedAt: Date.now() + 5, geometry: { type: 'Point', coordinates: [1, 2] } }], remove: [] } });
  await new Promise((r) => setTimeout(r, 80));
  store.setConnected(false);
  const writes = root.all().filter((n) => n.dataset.zmWrite);
  assert.ok(writes.length >= 4, 'metin, gorunurluk, yayinla, duzenle/sil isaretli');
  assert.ok(writes.every((n) => n.disabled), 'baglanti yokken yazanlar kapali');
  const show = root.all().find((n) => n.tagName === 'BUTTON' && n.textContent === 'Haritada göster');
  assert.ok(show && !show.disabled, 'Haritada goster acik');
  store.setConnected(true);
  assert.ok(writes.every((n) => !n.disabled), 'baglanti gelince geri acilir');
  // disaridan gelen metin kutuya konur, yayinlanmaz
  const visSel = () => root.all().find((n) => n.tagName === 'SELECT' && n.className.includes('upd-vis'));
  const before = visSel();
  before.value = 'public';
  (before.listeners.change || []).forEach((fn) => fn({ target: before }));
  store.emit('bulletin:compose', 'Rapordan gelen haber');
  assert.equal(area.value, 'Rapordan gelen haber');
  // aksam birlesmesi: hazir metin gizli ogeleri sayabilir; secici son secimde ("Herkes") kalmaz
  const after = visSel();
  const picked = after.children.find((o) => o.selected);
  assert.equal(picked && (picked.value || picked.getAttribute('value')), 'admin', 'hazir metinde gorunurluk Sadece Kriz Masasi');
  // SPEC-v15 2: kutuda yazi varken gelen ikinci metin yerine gecmez, sona eklenir (yarim taslak kaybolmaz)
  store.emit('bulletin:compose', 'Tur ozeti');
  assert.equal(area.value, ['Rapordan gelen haber', '', 'Tur ozeti'].join(String.fromCharCode(10)));
});

test('aksam-delege 2.2-2.3: kaynak sozlesmeleri (sekme, rapor dugmesi, tur karsilastirma dugmesi, vurgu, gecmis etiketleri)', () => {
  // v19 main.js bolmesi: sol sekmeler main-app.js'te, panel kayit tablosu main-panels.js'te
  const main = read('public/js/main-app.js');
  assert.match(main, /key: 'updates', label: \['Gelişmeler', 'Updates'\][^\n]*admin: false/);
  assert.match(read('public/js/main-panels.js'), /panels\/updates\.js', fn: 'initUpdatesPanel'/);
  assert.match(read('public/index.html'), /id="panel-updates"/);
  const battle = read('public/js/battle.js');
  assert.match(battle, /t\('Bültene gönder', 'Post to bulletin'\)/);
  assert.match(battle, /store\.emit\('bulletin:compose', joinBilingual\(/);
  assert.equal(/op\('bulletin:add'/.test(battle), false, 'rapor tek tikla yayinlamaz');
  const log = read('public/js/panels/log.js');
  assert.match(log, /op\('snapshot:compare', \{ from: s\.id, to: sel\.value \}\)/);
  assert.match(log, /compareBulletinText\(cmp\)/);
  for (const k of ['bulletin:add', 'bulletin:update', 'bulletin:delete']) assert.ok(log.includes(`'${k}': [`), k);
  const render = read('public/js/render.js');
  assert.match(render, /export function pulseItem\(id/);
  const css = read('public/css/map.css');
  assert.match(css, /\.leaflet-marker-icon\.zm-pulse > \* \{ animation: zm-pulse-scale/);
  assert.equal(/zm-pulse[^}]*(color|background|fill):/.test(css.slice(css.indexOf('zm-pulse-scale'))), false, 'vurgu renk tasimaz');
  const panel = read('public/js/panels/updates.js');
  assert.match(panel, /markWrite\(el\('textarea/);
  assert.equal(/markWrite\([^)]*Haritada göster/.test(panel), false);
});
