// SPEC-v15 5 (kol C): acilis gorunumu ve kayitli gorunum islemleri, sunucu tarafi (applyOp ile saf testler).
// Kurgusal Model BM kriz haritasi ve masa oyunu; zararsiz bir egitim ve oyun yazilimi. Burada: dort islemin yetkisi,
// iki dilli hatalar, reddedilen istegin oturumu degistirmemesi, geri al sinifi, yukleme ve proje ice aktarimi, kriz turu.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import {
  applyOp, newSessionData, makeProfile, upgradeSession, sessionMeta, OP_KINDS,
} from '../../server/ops.js';
import { createHistory, captureHistory, historyClass, HISTORY_KINDS } from '../../server/undo.js';
import { captureState } from '../../server/realtime.js';
import { sessionFromProject, PROJECT_FORMAT, PROJECT_VERSION } from '../../server/routes.js';
import { publicProfile } from '../../shared/schema.js';
import { VIEWS_MAX } from '../../shared/views.js';

const ROOT = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});
const read = (rel) => fs.readFileSync(new URL(rel, ROOT), 'utf8').replace(/\r\n/g, '\n');
const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const ADMIN_ERR = 'Bu işlem yalnız Kriz Masası (admin) içindir';
const ADMIN_ERR_EN = 'This operation is for the Crisis Staff (admin) only';
const KINDS = ['profile:homeView', 'view:save', 'view:update', 'view:delete'];
const TAB = 'sekmeAnahtari_0000015';
const HV = { lat: 33.8938, lng: 35.5018, zoom: 9 };

function pureSession() {
  const admin = makeProfile({ username: 'masa', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Görünüm', admin });
  const d1 = makeProfile({ username: 'lubnan', role: 'delegate', passHash: FAKE_HASH });
  const d2 = makeProfile({ username: 'israil', role: 'delegate', passHash: FAKE_HASH });
  const obs = makeProfile({ username: 'basin', role: 'observer', passHash: FAKE_HASH });
  s.profiles.push(d1, d2, obs);
  return { s, admin, d1, d2, obs };
}
const errorOf = (fn) => { try { fn(); } catch (e) { return e; } return null; };
const bilingual = (e) => !!e && typeof e.message === 'string' && typeof e.messageEn === 'string'
  && e.message.length > 0 && e.messageEn.length > 0 && e.message !== e.messageEn;
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const prof = (s, id) => s.profiles.find((p) => p.id === id);

// Reddedilmeli: iki dilli hata, beklenen Turkce metin (verildiyse), oturum bayt bayt ayni, rev ayni
function rejects(s, by, op, tr, en) {
  const before = JSON.stringify(s);
  const e = errorOf(() => applyOp(s, by, op));
  assert.ok(bilingual(e), `${JSON.stringify(op)}: iki dilli hata (${e && e.message})`);
  if (tr) assert.equal(e.message, tr, JSON.stringify(op));
  if (en) assert.equal(e.messageEn, en, JSON.stringify(op));
  assert.equal(JSON.stringify(s), before, `${JSON.stringify(op)}: reddedilen istek oturumu degistirmedi`);
  return e;
}

test('islemler kayitli, geri al sinifi no; delege ve gozlemci dort islemde yonetici hatasi alir', () => {
  for (const k of KINDS) {
    assert.ok(OP_KINDS.includes(k), k);
    assert.equal(HISTORY_KINDS[k], 'no', k);
    assert.equal(historyClass(k), 'no', k);
  }
  const { s, d1, d2, obs } = pureSession();
  const bodies = {
    'profile:homeView': { profileId: d2.id, view: HV },
    'view:save': { name: 'Beyrut', view: HV },
    'view:update': { id: 'v_abcdef123456', name: 'x' },
    'view:delete': { id: 'v_abcdef123456' },
  };
  for (const by of [d1, obs]) {
    for (const k of KINDS) rejects(s, by, { kind: k, ...bodies[k] }, ADMIN_ERR, ADMIN_ERR_EN);
  }
  // kendi acilisini da atayamaz
  rejects(s, d1, { kind: 'profile:homeView', profileId: d1.id, view: HV }, ADMIN_ERR, ADMIN_ERR_EN);
});

test('profile:homeView: atar, profil nesnesi yenilenir, ayni gorunum readOnly, null siler, yokken null readOnly', () => {
  const { s, admin, d1 } = pureSession();
  const old = prof(s, d1.id);
  const rev0 = s.rev;
  const r = applyOp(s, admin, { kind: 'profile:homeView', profileId: d1.id, view: { lat: 33.893812, lng: 395.50181, zoom: 9.2 } });
  const now = prof(s, d1.id);
  assert.notEqual(now, old, 'profil yerinde degismedi, yenisiyle degisti (realtime once/sonra karsilastirmasi)');
  assert.equal(has(old, 'homeView'), false);
  assert.deepEqual(now.homeView, { lat: 33.8938, lng: 35.5018, zoom: 9 }, 'parseView ile duzeltildi');
  assert.equal(now.username, old.username);
  assert.equal(now.passHash, old.passHash);
  assert.equal(s.rev, rev0 + 1);
  assert.deepEqual([...r.changed.profiles], [d1.id]);
  assert.equal(r.changed.views, false);
  assert.equal(r.changed.session, false);
  assert.equal(r.broad, false);
  assert.deepEqual(r.data.profile, publicProfile(now));
  assert.deepEqual(r.data.profile.homeView, now.homeView);
  assert.equal(r.log.action, 'profile:homeView');
  assert.equal(r.log.target, d1.id);
  assert.equal(r.log.title, d1.displayName);
  // ayni gorunum: rev ve gunluk yok
  const logN = s.log.length;
  const same = applyOp(s, admin, { kind: 'profile:homeView', profileId: d1.id, view: { ...HV } });
  assert.equal(same.readOnly, true);
  assert.equal(s.rev, rev0 + 1);
  assert.equal(s.log.length, logN);
  // profile:update ad degistirir, acilis kalir
  applyOp(s, admin, { kind: 'profile:update', id: d1.id, patch: { displayName: 'Lübnan' } });
  assert.deepEqual(prof(s, d1.id).homeView, HV);
  // null siler (diske null yazilmaz)
  applyOp(s, admin, { kind: 'profile:homeView', profileId: d1.id, view: null });
  assert.equal(has(prof(s, d1.id), 'homeView'), false);
  assert.equal(JSON.stringify(s.profiles).includes('homeView'), false);
  const rev1 = s.rev;
  assert.equal(applyOp(s, admin, { kind: 'profile:homeView', profileId: d1.id, view: null }).readOnly, true);
  assert.equal(s.rev, rev1);
  // publicProfile alan yalniz varken
  assert.equal(has(publicProfile(prof(s, d1.id)), 'homeView'), false);
});

test('profile:homeView: hatalar iki dilli, oturum degismez (Kriz Masasi profili, profil yok, bozuk gorunum)', () => {
  const { s, admin, d1, obs } = pureSession();
  rejects(s, admin, { kind: 'profile:homeView', profileId: admin.id, view: HV },
    'Kriz Masası hesabına açılış görünümü atanmaz', 'An opening view cannot be set for a Crisis Staff account');
  for (const id of ['p_yok123456', undefined, null, 5, {}, '__proto__', 'constructor']) {
    rejects(s, admin, { kind: 'profile:homeView', profileId: id, view: HV }, 'Giriş bulunamadı', 'Sign-in not found');
  }
  for (const view of [undefined, 'x', 5, [], {}, { lat: 33, lng: 35 }, { lat: 86, lng: 0, zoom: 5 }, { lat: 33, lng: 35, zoom: 1 },
    { lat: 33, lng: 35, zoom: 21 }, { lat: '33', lng: 35, zoom: 9 }, { lat: NaN, lng: 35, zoom: 9 }, { lat: 33, lng: Infinity, zoom: 9 }]) {
    rejects(s, admin, { kind: 'profile:homeView', profileId: d1.id, view }, 'Geçersiz konum', 'Invalid location');
  }
  // gozlemci profiline atanabilir (SPEC: delege ve gozlemci)
  applyOp(s, admin, { kind: 'profile:homeView', profileId: obs.id, view: HV });
  assert.deepEqual(prof(s, obs.id).homeView, HV);
});

test('view:save: ekler, ad temizlenir, kimlik bicimi, yalniz changed.views; hatalar ve 20 siniri iki dilli', () => {
  const { s, admin } = pureSession();
  assert.equal(has(s, 'views'), false, 'yeni oturumda alan yok');
  const r = applyOp(s, admin, { kind: 'view:save', name: '  Güney\u0007 cephesi ', view: { lat: 33.27, lng: 35.2, zoom: 10.4 } });
  assert.equal(s.views.length, 1);
  const v = s.views[0];
  assert.deepEqual(Object.keys(v), ['id', 'name', 'lat', 'lng', 'zoom']);
  assert.match(v.id, /^v_[a-z0-9]{12}$/);
  assert.equal(v.name, 'Güney cephesi');
  assert.equal(v.zoom, 10.5);
  assert.equal(r.changed.views, true);
  assert.equal(r.changed.session, false);
  assert.equal(r.changed.profiles.size, 0);
  assert.deepEqual(r.data, { view: v, views: s.views });
  assert.equal(r.log.action, 'view:save');
  assert.equal(r.log.title, 'Güney cephesi');
  assert.equal(r.log.target, v.id);
  // ayni ada izin var
  applyOp(s, admin, { kind: 'view:save', name: 'Güney cephesi', view: HV });
  assert.equal(s.views.length, 2);
  assert.notEqual(s.views[0].id, s.views[1].id);

  const EMPTY = ['Görünüm adı boş olamaz', 'The view name cannot be empty'];
  for (const name of ['', '   ', '\u0001', undefined, null, 5, {}, ['a']]) rejects(s, admin, { kind: 'view:save', name, view: HV }, ...EMPTY);
  rejects(s, admin, { kind: 'view:save', name: 'x'.repeat(61), view: HV },
    'Görünüm adı en fazla 60 karakter olabilir', 'The view name can be at most 60 characters');
  applyOp(s, admin, { kind: 'view:save', name: 'y'.repeat(60), view: HV });
  for (const view of [undefined, null, {}, { lat: 33, lng: 35 }, { lat: 33, lng: 35, zoom: 30 }]) {
    rejects(s, admin, { kind: 'view:save', name: 'A', view }, 'Geçersiz konum', 'Invalid location');
  }
  while (s.views.length < VIEWS_MAX) applyOp(s, admin, { kind: 'view:save', name: `G${s.views.length}`, view: HV });
  rejects(s, admin, { kind: 'view:save', name: 'Yirmi bir', view: HV },
    'En fazla 20 görünüm kaydedilebilir; önce birini silin', 'At most 20 views can be saved; delete one first');
  assert.equal(s.views.length, 20);
});

test('view:update ve view:delete: ad, konum, ikisi; degisiklik yoksa readOnly; liste bosalinca alan kalkar', () => {
  const { s, admin } = pureSession();
  const a = applyOp(s, admin, { kind: 'view:save', name: 'A', view: HV }).data.view;
  const b = applyOp(s, admin, { kind: 'view:save', name: 'B', view: { lat: 10, lng: 20, zoom: 5 } }).data.view;
  const listRef = s.views;
  const r1 = applyOp(s, admin, { kind: 'view:update', id: a.id, name: ' A2 ' });
  assert.equal(s.views[0].name, 'A2');
  assert.deepEqual([s.views[0].lat, s.views[0].lng, s.views[0].zoom], [HV.lat, HV.lng, HV.zoom], 'konum ayni');
  assert.notEqual(s.views, listRef, 'liste yenisiyle degisti');
  assert.equal(r1.changed.views, true);
  assert.equal(r1.log.title, 'A2');
  applyOp(s, admin, { kind: 'view:update', id: a.id, view: { lat: 1, lng: 2, zoom: 3 } });
  assert.deepEqual(s.views[0], { id: a.id, name: 'A2', lat: 1, lng: 2, zoom: 3 });
  applyOp(s, admin, { kind: 'view:update', id: a.id, name: 'A3', view: { lat: 4, lng: 5, zoom: 6 } });
  assert.deepEqual(s.views[0], { id: a.id, name: 'A3', lat: 4, lng: 5, zoom: 6 });
  // degismeyen istek
  const rev = s.rev;
  assert.equal(applyOp(s, admin, { kind: 'view:update', id: a.id, name: 'A3', view: { lat: 4, lng: 5, zoom: 6 } }).readOnly, true);
  assert.equal(s.rev, rev);
  // hatalar
  rejects(s, admin, { kind: 'view:update', id: a.id }, 'Değişiklik bilgisi eksik', 'Change data is missing');
  rejects(s, admin, { kind: 'view:update', id: 'v_yok123456', name: 'x' }, 'Görünüm bulunamadı', 'View not found');
  rejects(s, admin, { kind: 'view:update', id: a.id, name: '' }, 'Görünüm adı boş olamaz');
  rejects(s, admin, { kind: 'view:update', id: a.id, name: 'x'.repeat(61) }, 'Görünüm adı en fazla 60 karakter olabilir');
  // ad gecerli ama konum bozuk: hicbiri yazilmaz
  rejects(s, admin, { kind: 'view:update', id: a.id, name: 'Yeni', view: { lat: 99, lng: 0, zoom: 5 } }, 'Geçersiz konum');
  rejects(s, admin, { kind: 'view:update', id: a.id, name: 'Yeni', view: null }, 'Geçersiz konum');
  // silme
  rejects(s, admin, { kind: 'view:delete', id: 'v_yok123456' }, 'Görünüm bulunamadı', 'View not found');
  rejects(s, admin, { kind: 'view:delete' }, 'Görünüm bulunamadı');
  const d = applyOp(s, admin, { kind: 'view:delete', id: a.id });
  assert.deepEqual(s.views.map((v) => v.id), [b.id]);
  assert.equal(d.changed.views, true);
  assert.equal(d.log.title, 'A3');
  applyOp(s, admin, { kind: 'view:delete', id: b.id });
  assert.equal(has(s, 'views'), false, 'bos liste diske yazilmaz');
});

test('sessionMeta: kayitli gorunumler yalniz Kriz Masasi meta\'sinda', () => {
  const { s, admin } = pureSession();
  applyOp(s, admin, { kind: 'view:save', name: 'Gizli plan', view: HV });
  assert.equal(sessionMeta(s, { admin: true }).views.length, 1);
  assert.equal(has(sessionMeta(s), 'views'), false);
});

test('geri al: gorunum islemleri siraya girmez; Ctrl+Z son harita hamlesini alir, gorunumlere ve acilislara dokunmaz', () => {
  const { s, admin, d1 } = pureSession();
  const history = createHistory();
  let clock = 1_000_000;
  const act = (kind, payload = {}, ctx = {}) => {
    const before = captureHistory(s, captureState(s));
    const res = applyOp(s, admin, { kind, ...payload }, ctx);
    history.record(s, { profile: admin, tab: TAB, op: { kind, ...payload }, res, before, now: (clock += 5000) });
    return res;
  };
  act('session:update', { patch: { settings: { gameDate: '2027-01-01' } } });
  act('view:save', { name: 'A', view: HV });
  act('profile:homeView', { profileId: d1.id, view: HV });
  const vid = s.views[0].id;
  act('view:update', { id: vid, name: 'B' });
  const views = JSON.stringify(s.views);
  act('history:undo', {}, { history: history.forTab(s, admin, TAB) });
  assert.equal(s.settings.gameDate, undefined, 'tarih geri alindi');
  assert.equal(JSON.stringify(s.views), views);
  assert.deepEqual(prof(s, d1.id).homeView, HV);
  // kriz turu ve yedek donusu alanlara dokunmaz
  const round = applyOp(s, admin, { kind: 'snapshot:create', name: 'Tur' }).data.snapshot;
  assert.equal(JSON.stringify(round).includes('homeView'), false);
  applyOp(s, admin, { kind: 'view:save', name: 'Sonradan', view: HV });
  applyOp(s, admin, { kind: 'profile:homeView', profileId: d1.id, view: { lat: 1, lng: 2, zoom: 3 } });
  const after = JSON.stringify(s.views);
  applyOp(s, admin, { kind: 'snapshot:restore', id: round.id });
  assert.equal(JSON.stringify(s.views), after, 'tur donusu kayitli gorunumlere dokunmaz');
  assert.deepEqual(prof(s, d1.id).homeView, { lat: 1, lng: 2, zoom: 3 }, 'tur donusu acilisa dokunmaz');
  const id = '20260101-000000-000';
  applyOp(s, admin, { kind: 'backup:restore', id }, { backup: { id, createdAt: 1, data: { layers: [], items: [], countries: {} } } });
  assert.equal(JSON.stringify(s.views), after);
  assert.deepEqual(prof(s, d1.id).homeView, { lat: 1, lng: 2, zoom: 3 });
});

test('upgradeSession: alansiz eski kayit bayt bayt ayni; bozuk acilis duzeltilir ya da silinir; liste suzulur, bossa kalkar', () => {
  const { s, d1, d2 } = pureSession();
  upgradeSession(s, () => {});
  const json = JSON.stringify(s);
  upgradeSession(s, () => {});
  assert.equal(JSON.stringify(s), json, 'alansiz kayit degismez');
  assert.equal(/homeView|"views"/.test(json), false, 'yeni alan eklenmez');

  const doc = JSON.parse(json);
  const i1 = doc.profiles.findIndex((p) => p.id === d1.id);
  const i2 = doc.profiles.findIndex((p) => p.id === d2.id);
  doc.profiles[i1].homeView = { lat: 33.123456, lng: 395.5, zoom: 9.2, junk: 1 };
  doc.profiles[i2].homeView = { lat: 'x' };
  doc.views = [
    { id: 'v_abcdef123456', name: ' Beyrut ', lat: 33.9, lng: 35.5, zoom: 9 },
    { id: 'v_abcdef123456', name: 'kopya', lat: 1, lng: 1, zoom: 5 },
    { id: 'kotu', name: 'x', lat: 1, lng: 1, zoom: 5 },
    'bozuk',
  ];
  upgradeSession(doc, () => {});
  assert.deepEqual(doc.profiles[i1].homeView, { lat: 33.1235, lng: 35.5, zoom: 9 });
  assert.equal(has(doc.profiles[i2], 'homeView'), false);
  assert.deepEqual(doc.views, [{ id: 'v_abcdef123456', name: 'Beyrut', lat: 33.9, lng: 35.5, zoom: 9 }]);
  // gecerli alanlar ikinci yuklemede bayt bayt ayni
  const again = JSON.stringify(doc);
  upgradeSession(doc, () => {});
  assert.equal(JSON.stringify(doc), again);
  for (const bad of [[], 'x', null, {}, [{ id: 'kotu' }]]) {
    const d = JSON.parse(json);
    d.views = bad;
    upgradeSession(d, () => {});
    assert.equal(has(d, 'views'), false, JSON.stringify(bad));
  }
});

test('sessionFromProject: alanlar gelir, bozuk olan duzeltilir ya da duser; Kriz Masasi profilinin acilisi alinmaz; eski dosya sorunsuz', () => {
  const { s, admin, d1, d2 } = pureSession();
  const doc = { format: PROJECT_FORMAT, version: PROJECT_VERSION, ...JSON.parse(JSON.stringify(s)) };
  // eski dosya: alan yok
  const old = sessionFromProject(structuredClone(doc));
  assert.equal(/homeView|"views"/.test(JSON.stringify(old)), false);
  const pi = (id) => doc.profiles.findIndex((p) => p.id === id);
  doc.profiles[pi(d1.id)].homeView = { ...HV };
  doc.profiles[pi(d2.id)].homeView = { lat: 999, lng: 0, zoom: 5 };
  doc.profiles[pi(admin.id)].homeView = { ...HV };
  doc.views = [{ id: 'v_abcdef123456', name: 'Beyrut', lat: 33.9, lng: 35.5, zoom: 9 }, { id: 'v_bbbbbbbbbbbb', name: '', lat: 1, lng: 1, zoom: 5 }];
  const imp = sessionFromProject(doc);
  assert.deepEqual(imp.profiles.find((p) => p.id === d1.id).homeView, HV);
  assert.equal(has(imp.profiles.find((p) => p.id === d2.id), 'homeView'), false);
  assert.equal(has(imp.profiles.find((p) => p.id === admin.id), 'homeView'), false, 'Kriz Masasi profiline atanmaz');
  assert.deepEqual(imp.views, [{ id: 'v_abcdef123456', name: 'Beyrut', lat: 33.9, lng: 35.5, zoom: 9 }]);
  const none = sessionFromProject({ ...structuredClone(doc), views: [{ id: 'kotu' }] });
  assert.equal(has(none, 'views'), false);
});

test('yedek ve kurtarma alanlari tasir (kaynak sozlesmesi; canli yol v15-gorunum-gizlilik testinde)', () => {
  const backup = read('server/backup.js');
  assert.match(backup, /views: Array\.isArray\(s\.views\) && s\.views\.length \? s\.views : undefined/);
  const db = read('server/db.js');
  assert.match(db, /\.\.\.\(Array\.isArray\(meta\.views\) \? \{ views: meta\.views \} : \{\}\)/);
});

// ---------------------------------------------------------------- rastgele girdi (test/araclar-rastgele.test.js kalibi)

function rng(seed) {
  let x = seed >>> 0 || 1;
  const R = () => { x ^= x << 13; x >>>= 0; x ^= x >> 17; x ^= x << 5; x >>>= 0; return x / 0x100000000; };
  R.pick = (arr) => arr[Math.floor(R() * arr.length)];
  return R;
}

test('rastgele: bozuk girdide dort islem cokmez; reddedilen istek iki dilli ve oturumu degistirmez; kabul edilen gecerli kalir', () => {
  const POOL = [null, undefined, 0, -1, 1.5, 1e308, NaN, Infinity, '', 'x', 'yoyo'.repeat(3000), true, false, [], [null], [1, 'a'], {}, { a: 1 },
    '__proto__', 'constructor', [[[]]], { toString: 1 }, { lat: 33, lng: 35, zoom: 9 }, { lat: 90, lng: 0, zoom: 5 }, 'p_yok123456', 'v_yok123456'];
  const tally = { ok: 0, rejected: 0 };
  for (const SEED of [15, 2026, 777]) {
    const R = rng(SEED);
    const { s, admin, d1, obs } = pureSession();
    for (let step = 0; step < 600; step++) {
      const ids = (s.views || []).map((v) => v.id);
      const T = {
        'profile:homeView': { profileId: R.pick([d1.id, obs.id, admin.id]), view: R() < 0.2 ? null : { lat: 33 + R(), lng: 35 + R(), zoom: 4 + Math.floor(R() * 10) } },
        'view:save': { name: `G${step}`, view: { lat: 30 + R(), lng: 30 + R(), zoom: 6 } },
        'view:update': { id: R.pick(ids.length ? ids : ['v_yok123456']), name: `U${step}`, view: { lat: 10, lng: 10, zoom: 5 } },
        'view:delete': { id: R.pick(ids.length ? ids : ['v_yok123456']) },
      };
      const kind = R.pick(KINDS);
      const op = structuredClone(T[kind]);
      if (R() > 0.3) {
        const n = 1 + Math.floor(R() * 3);
        for (let k = 0; k < n; k++) {
          let holder = op;
          let key = R.pick([...Object.keys(op), 'extra', 'view', 'name', 'id', 'profileId']);
          if (holder[key] && typeof holder[key] === 'object' && R() < 0.5) {
            holder = holder[key];
            key = R.pick([...Object.keys(holder), 'lat', 'lng', 'zoom']);
          }
          const v = R.pick(POOL);
          holder[key] = typeof v === 'object' && v !== null ? structuredClone(v) : v;
        }
      }
      const actor = R() < 0.85 ? admin : R.pick([d1, obs]);
      const before = JSON.stringify(s);
      try {
        applyOp(s, actor, { ...op, kind });
        tally.ok++;
      } catch (e) {
        tally.rejected++;
        assert.ok(bilingual(e), `tohum ${SEED} adim ${step}: ${kind} iki dilli hata (${e && e.message})`);
        assert.equal(e.name, 'OpError', `tohum ${SEED} adim ${step}: ${kind} beklenmeyen hata ${e && e.stack}`);
        assert.equal(JSON.stringify(s), before, `tohum ${SEED} adim ${step}: reddedilen ${kind} oturumu degistirdi`);
      }
      // her adimdan sonra kayit gecerli: liste normalize haliyle ayni, acilislar parseView'dan gecer
      if (has(s, 'views')) {
        assert.ok(s.views.length >= 1 && s.views.length <= VIEWS_MAX);
        const json = JSON.stringify(s.views);
        const copy = JSON.parse(JSON.stringify(s));
        upgradeSession(copy, () => {});
        assert.equal(JSON.stringify(copy.views), json, `tohum ${SEED} adim ${step}: liste gecerli`);
      }
      assert.equal(has(prof(s, admin.id), 'homeView'), false);
    }
  }
  assert.ok(tally.ok > 300 && tally.rejected > 300, JSON.stringify(tally));
});
