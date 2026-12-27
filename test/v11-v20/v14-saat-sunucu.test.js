// SPEC-v14 bolum 2.1-2.3 (kol A): oturum geri sayimi, sunucu tarafi. Kurgusal Model BM kriz haritasi ve masa oyunu;
// zararsiz bir egitim ve oyun yazilimi. Geri sayim yalniz Kriz Masasinin kurdugu, herkesin gordugu bir salon saatidir.
// Saf testler applyOp ile; canli testler os.tmpdir() altinda gecici veri klasoruyle 127.0.0.1 port 0'da acilir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registerHooks } from 'node:module';
import { io as ioc } from 'socket.io-client';
import { startServer } from '../../server/index.js';
import {
  applyOp, newSessionData, makeProfile, upgradeSession, sessionMeta, emptyChanged, OP_KINDS,
} from '../../server/ops.js';
import { buildFullState, captureState, clockReply, SOCKET_TOKEN_PARAM, CLOCK_WINDOW_MS, CLOCK_MAX } from '../../server/realtime.js';
import { createHistory, captureHistory, historyClass } from '../../server/undo.js';
import { sessionFromProject, PROJECT_FORMAT, PROJECT_VERSION } from '../../server/routes.js';
import { filterStateFor } from '../../shared/visibility.js';
import {
  normalizeTimer, cleanTimerLabel, TIMER_MAX_MINUTES, TIMER_EXTEND_MAX, TIMER_LABEL_MAX,
} from '../../shared/schema.js';
import { bariyer, kosulBekle } from '../yardimcilar/bekle.js';

const ROOT = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});
const read = (rel) => fs.readFileSync(new URL(rel, ROOT), 'utf8').replace(/\r\n/g, '\n');
const tmp = (p = 'nomos-v14-saat-') => fs.mkdtempSync(path.join(os.tmpdir(), p));
const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const ADMIN_PW = 'gizli-sifre-14';
const MIN = 60000;
const HOUR = 60 * MIN;
const ADMIN_ERR = 'Bu işlem yalnız Kriz Masası (admin) içindir';
const ADMIN_ERR_EN = 'This operation is for the Crisis Staff (admin) only';
const TAB = 'sekmeAnahtari_0000014';

function pureSession() {
  const admin = makeProfile({ username: 'masa', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Saat', admin });
  const d1 = makeProfile({ username: 'dela', role: 'delegate', passHash: FAKE_HASH, canEdit: true });
  const obs = makeProfile({ username: 'izle', role: 'observer', passHash: FAKE_HASH });
  s.profiles.push(d1, obs);
  return { s, admin, d1, obs };
}

const errorOf = (fn) => { try { fn(); } catch (e) { return e; } return null; };
const bilingual = (e) => !!e && typeof e.message === 'string' && typeof e.messageEn === 'string'
  && e.message.length > 0 && e.messageEn.length > 0 && e.message !== e.messageEn;
const timerOp = (s, by, body) => applyOp(s, by, { kind: 'session:timer', ...body });

// ================================================================ normalizeTimer ve etiket

test('normalizeTimer: bozuk nesne, sonlu olmayan damga, ters aralik ve 12 saatten eski bitis null; gecerli olan temizlenir', () => {
  const now = 10 * 24 * HOUR;
  const ok = { id: 'tm_abcdef123456', label: '  Kriz\u0007 güncellemesine\n ', startedAt: now - 5 * MIN, endsAt: now + 5 * MIN, durationMs: 1 };
  const n = normalizeTimer(ok, now);
  assert.deepEqual(Object.keys(n), ['id', 'label', 'startedAt', 'endsAt', 'durationMs']);
  assert.equal(n.id, 'tm_abcdef123456');
  assert.equal(n.label, 'Kriz güncellemesine', 'denetim karakterleri silinir, kirpilir');
  assert.equal(n.durationMs, 10 * MIN, 'durationMs endsAt - startedAt olarak yeniden hesaplanir');
  for (const bad of [null, undefined, 'x', 5, [], { startedAt: 1 }, { startedAt: NaN, endsAt: 2 }, { startedAt: 1, endsAt: Infinity },
    { startedAt: '1', endsAt: '2' }, { startedAt: now, endsAt: now - 1 }]) {
    assert.equal(normalizeTimer(bad, now), null, JSON.stringify(bad));
  }
  // dunku oturumun geri sayimi: bitisi 12 saatten eski
  assert.equal(normalizeTimer({ ...ok, startedAt: now - 13 * HOUR, endsAt: now - 12 * HOUR - 1 }, now), null);
  assert.ok(normalizeTimer({ ...ok, startedAt: now - 13 * HOUR, endsAt: now - 12 * HOUR + 1000 }, now), 'tam 12 saat icinde kalir');
  // bicimsiz kimlik yenilenir; etiket 80 karakterde kesilir; etiket yoksa bos
  const r = normalizeTimer({ ...ok, id: 'kotu kimlik', label: 'x'.repeat(200) }, now);
  assert.match(r.id, /^tm_[a-z0-9]{6,24}$/);
  assert.equal(r.label.length, TIMER_LABEL_MAX);
  assert.equal(normalizeTimer({ startedAt: now, endsAt: now + MIN }, now).label, '');
  assert.equal(cleanTimerLabel('\u0000\u001f a \u0009b '), 'a b');
  assert.equal(cleanTimerLabel(null), '');
  assert.equal(cleanTimerLabel({ toString: -1 }), '');
});

// ================================================================ session:timer start

test('session:timer start: alan kurulur, endsAt - startedAt = dakika, rev artar, gunluk kaydi fields ile; yayin bayragi timer', () => {
  const { s, admin } = pureSession();
  const rev0 = s.rev;
  const t0 = Date.now();
  const r = timerOp(s, admin, { action: 'start', minutes: 10, label: '  Kriz\u0001 güncellemesine ' });
  const tm = s.timer;
  assert.deepEqual(Object.keys(tm), ['id', 'label', 'startedAt', 'endsAt', 'durationMs']);
  assert.match(tm.id, /^tm_[a-z0-9]{6,24}$/);
  assert.equal(tm.label, 'Kriz güncellemesine');
  assert.ok(tm.startedAt >= t0 && tm.startedAt <= Date.now());
  assert.equal(tm.endsAt - tm.startedAt, 10 * MIN);
  assert.equal(tm.durationMs, 10 * MIN);
  assert.equal(s.rev, rev0 + 1);
  assert.equal(r.changed.timer, true);
  assert.equal(r.changed.session, false, 'genis oturum yamasi degil');
  assert.deepEqual(r.data, { timer: tm });
  const log = s.log.at(-1);
  assert.equal(log.action, 'session:timer');
  assert.deepEqual(log.fields, ['start']);
  assert.equal(log.title, 'Kriz güncellemesine');
  // calisanin ustune yazar: yeni kimlik
  const first = tm.id;
  timerOp(s, admin, { action: 'start', minutes: 5 });
  assert.notEqual(s.timer.id, first);
  assert.equal(s.timer.label, '');
  assert.equal(s.log.at(-1).title, 'Geri sayım');
  assert.equal(s.log.at(-1).titleEn, 'Countdown');
  // sinirlar dahil
  timerOp(s, admin, { action: 'start', minutes: 1 });
  timerOp(s, admin, { action: 'start', minutes: TIMER_MAX_MINUTES });
  assert.equal(s.timer.endsAt - s.timer.startedAt, TIMER_MAX_MINUTES * MIN);
  assert.equal(emptyChanged().timer, false);
});

test('session:timer: gecersiz dakika, eylem ve etiket iki dilli hatayla reddedilir; oturum bayt bayt ayni kalir', () => {
  const { s, admin } = pureSession();
  const cases = [
    [{ action: 'start', minutes: 0 }, 'Süre 1 ile 180 dakika arasında bir tam sayı olmalı'],
    [{ action: 'start', minutes: 181 }, 'Süre 1 ile 180 dakika arasında bir tam sayı olmalı'],
    [{ action: 'start', minutes: 1.5 }, null],
    [{ action: 'start', minutes: '10' }, null],
    [{ action: 'start', minutes: NaN }, null],
    [{ action: 'start', minutes: Infinity }, null],
    [{ action: 'start', minutes: null }, null],
    [{ action: 'start' }, null],
    [{ action: 'pause', minutes: 5 }, 'Geçersiz geri sayım işlemi'],
    [{ minutes: 5 }, 'Geçersiz geri sayım işlemi'],
    [{ action: ['start'], minutes: 5 }, 'Geçersiz geri sayım işlemi'],
    [{ action: 'start', minutes: 5, label: 'x'.repeat(81) }, 'Etiket en fazla 80 karakter olabilir'],
    [{ action: 'start', minutes: 5, label: 42 }, 'Etiket metin olmalı'],
    [{ action: 'extend', minutes: 5 }, 'Çalışan bir geri sayım yok'],
    [{ action: 'label', label: 'a' }, 'Çalışan bir geri sayım yok'],
  ];
  for (const [body, msg] of cases) {
    const before = JSON.stringify(s);
    const e = errorOf(() => timerOp(s, admin, body));
    assert.ok(bilingual(e), `${JSON.stringify(body)}: iki dilli hata (${e && e.message})`);
    if (msg) assert.equal(e.message, msg);
    assert.equal(JSON.stringify(s), before, `${JSON.stringify(body)}: oturum degismedi`);
  }
  assert.equal(errorOf(() => timerOp(s, admin, { action: 'start', minutes: 0 })).messageEn,
    'The duration must be a whole number between 1 and 180 minutes');
  assert.equal(errorOf(() => timerOp(s, admin, { action: 'extend', minutes: 5 })).messageEn, 'There is no running countdown');
});

// ================================================================ extend

test('session:timer extend: calisirken ekler (kimlik ve baslangic ayni), dolmusken yeniden baslar, kalan 180 dakikayi gecemez', () => {
  const { s, admin } = pureSession();
  timerOp(s, admin, { action: 'start', minutes: 10, label: 'A' });
  const { id, startedAt, endsAt } = s.timer;
  const r = timerOp(s, admin, { action: 'extend', minutes: 5 });
  assert.equal(s.timer.id, id);
  assert.equal(s.timer.startedAt, startedAt);
  assert.equal(s.timer.endsAt, endsAt + 5 * MIN);
  assert.equal(s.timer.durationMs, s.timer.endsAt - s.timer.startedAt);
  assert.equal(s.timer.label, 'A');
  assert.deepEqual(s.log.at(-1).fields, ['extend']);
  assert.equal(r.changed.timer, true);
  // uzatma sinirlari
  for (const minutes of [0, TIMER_EXTEND_MAX + 1, 2.5, '5']) {
    const before = JSON.stringify(s);
    const e = errorOf(() => timerOp(s, admin, { action: 'extend', minutes }));
    assert.ok(bilingual(e), String(minutes));
    assert.equal(e.message, 'Uzatma 1 ile 60 dakika arasında bir tam sayı olmalı');
    assert.equal(JSON.stringify(s), before);
  }
  // dolmus geri sayim: simdiden yeniden baslar, kimlik ayni
  s.timer = { ...s.timer, startedAt: Date.now() - 20 * MIN, endsAt: Date.now() - 1000, durationMs: 20 * MIN - 1000 };
  const t0 = Date.now();
  timerOp(s, admin, { action: 'extend', minutes: 1 });
  assert.equal(s.timer.id, id);
  assert.ok(s.timer.startedAt >= t0);
  assert.equal(s.timer.endsAt - s.timer.startedAt, MIN);
  assert.equal(s.timer.durationMs, MIN);
});

test('session:timer extend tavani: 150 + 30 kabul (kalan 180), bir dakika daha reddedilir; 180 kurup uzatma reddedilir', () => {
  const { s, admin } = pureSession();
  timerOp(s, admin, { action: 'start', minutes: 150 });
  timerOp(s, admin, { action: 'extend', minutes: 30 });
  assert.ok(s.timer.endsAt - Date.now() <= TIMER_MAX_MINUTES * MIN);
  let before = JSON.stringify(s);
  let e = errorOf(() => timerOp(s, admin, { action: 'extend', minutes: 1 }));
  assert.ok(bilingual(e));
  assert.equal(e.message, 'Geri sayım en fazla 180 dakika olabilir');
  assert.equal(e.messageEn, 'A countdown can be at most 180 minutes');
  assert.equal(JSON.stringify(s), before, 'reddedilen uzatma alana dokunmaz');
  timerOp(s, admin, { action: 'start', minutes: 180 });
  before = JSON.stringify(s);
  e = errorOf(() => timerOp(s, admin, { action: 'extend', minutes: 1 }));
  assert.equal(e.message, 'Geri sayım en fazla 180 dakika olabilir');
  assert.equal(JSON.stringify(s), before);
  // 60 dakika gecmis 180'lik geri sayima 60 dakika: kalan 180, toplam 240 (durationMs kistirilmaz)
  s.timer = { ...s.timer, startedAt: s.timer.startedAt - 60 * MIN, endsAt: s.timer.endsAt - 60 * MIN };
  timerOp(s, admin, { action: 'extend', minutes: 60 });
  assert.equal(s.timer.durationMs, 240 * MIN);
  assert.equal(normalizeTimer(s.timer, Date.now()).durationMs, 240 * MIN, 'yuklemede de kistirilmaz');
});

// ================================================================ label ve stop

test('session:timer label: degisirse yazilir (rev artar), ayniysa readOnly; stop alani siler, ikinci stop readOnly', () => {
  const { s, admin } = pureSession();
  timerOp(s, admin, { action: 'start', minutes: 10, label: 'Ara' });
  const endsAt = s.timer.endsAt;
  let rev = s.rev;
  const same = timerOp(s, admin, { action: 'label', label: '  Ara ' });
  assert.equal(same.readOnly, true);
  assert.equal(s.rev, rev);
  const logLen = s.log.length;
  const r = timerOp(s, admin, { action: 'label', label: 'Gayriresmi istişare' });
  assert.equal(r.readOnly, false);
  assert.equal(s.timer.label, 'Gayriresmi istişare');
  assert.equal(s.timer.endsAt, endsAt, 'etiket suresi degistirmez');
  assert.equal(s.rev, rev + 1);
  assert.equal(s.log.length, logLen + 1);
  assert.deepEqual(s.log.at(-1).fields, ['label']);
  // dolmus geri sayimin da etiketi degisebilir
  s.timer = { ...s.timer, startedAt: Date.now() - 20 * MIN, endsAt: Date.now() - MIN };
  timerOp(s, admin, { action: 'label', label: 'Bitti' });
  assert.equal(s.timer.label, 'Bitti');
  rev = s.rev;
  const stop = timerOp(s, admin, { action: 'stop' });
  assert.equal(Object.prototype.hasOwnProperty.call(s, 'timer'), false, 'alan silinir');
  assert.equal(stop.changed.timer, true);
  assert.deepEqual(stop.data, { timer: null });
  assert.equal(s.rev, rev + 1);
  assert.deepEqual(s.log.at(-1).fields, ['stop']);
  const again = timerOp(s, admin, { action: 'stop' });
  assert.equal(again.readOnly, true, 'iki sekme ayni anda durdurdu: hata yok');
  assert.equal(s.rev, rev + 1);
});

test('session:timer: delege (duzenleme izinli) ve gozlemci yonetici hatasiyla reddedilir; oturum degismez', () => {
  const { s, admin, d1, obs } = pureSession();
  timerOp(s, admin, { action: 'start', minutes: 10 });
  for (const who of [d1, obs]) {
    for (const body of [{ action: 'start', minutes: 5 }, { action: 'extend', minutes: 1 }, { action: 'label', label: 'x' }, { action: 'stop' }, {}]) {
      const before = JSON.stringify(s);
      const e = errorOf(() => timerOp(s, who, body));
      assert.equal(e && e.message, ADMIN_ERR, `${who.role} ${JSON.stringify(body)}`);
      assert.equal(e.messageEn, ADMIN_ERR_EN);
      assert.equal(JSON.stringify(s), before);
    }
  }
});

// ================================================================ meta ve gorunum

test('sessionMeta her zaman timer anahtarini tasir (yokken null); delege ve sunum gorunumunde de vardir', async () => {
  globalThis.window ||= globalThis;
  const { PUBLIC_VIEWER } = await import('../../public/js/store.js');
  const { s, admin, d1 } = pureSession();
  assert.equal(sessionMeta(s).timer, null);
  assert.ok(Object.prototype.hasOwnProperty.call(sessionMeta(s, { admin: true }), 'timer'));
  assert.equal(sessionMeta(s, { admin: true }).timer, null);
  assert.equal(filterStateFor(buildFullState(s), d1).session.timer, null);
  timerOp(s, admin, { action: 'start', minutes: 10, label: 'Kriz' });
  assert.deepEqual(sessionMeta(s).timer, s.timer);
  assert.deepEqual(filterStateFor(buildFullState(s), d1).session.timer, s.timer);
  assert.deepEqual(filterStateFor(buildFullState(s), PUBLIC_VIEWER).session.timer, s.timer);
  timerOp(s, admin, { action: 'stop' });
  assert.equal(sessionMeta(s).timer, null, 'durdurulunca null (istemci birlestirmesi eskiyi tutmasin)');
});

// ================================================================ geri al, tur, yedek

test('geri al: session:timer sinifi no; oyun tarihi geri alininca geri sayim degismez; tur ve yedek donusu dokunmaz', () => {
  assert.equal(historyClass('session:timer'), 'no');
  const { s, admin } = pureSession();
  const history = createHistory();
  let clock = 1_000_000;
  const act = (kind, payload = {}, ctx = {}) => {
    const before = captureHistory(s, captureState(s));
    const res = applyOp(s, admin, { kind, ...payload }, ctx);
    history.record(s, { profile: admin, tab: TAB, op: { kind, ...payload }, res, before, now: (clock += 5000) });
    return res;
  };
  act('session:update', { patch: { settings: { gameDate: '2027-01-01' } } });
  act('session:timer', { action: 'start', minutes: 10, label: 'Kriz' });
  const tm = JSON.stringify(s.timer);
  act('session:update', { patch: { settings: { gameDate: '2027-02-02' } } });
  const u = act('history:undo', {}, { history: history.forTab(s, admin, TAB) });
  assert.equal(u.log.action, 'history:undo');
  assert.equal(s.settings.gameDate, '2027-01-01', 'tarih geri geldi');
  assert.equal(JSON.stringify(s.timer), tm, 'geri sayim degismedi');
  // ikinci geri al geri sayimi atlar, ilk tarih degisikligine iner
  act('history:undo', {}, { history: history.forTab(s, admin, TAB) });
  assert.equal(JSON.stringify(s.timer), tm);
  // kriz turu ve otomatik yedek donusu
  const round = applyOp(s, admin, { kind: 'snapshot:create', name: 'Tur' }).data.snapshot;
  timerOp(s, admin, { action: 'extend', minutes: 3 });
  const tm2 = JSON.stringify(s.timer);
  applyOp(s, admin, { kind: 'snapshot:restore', id: round.id });
  assert.equal(JSON.stringify(s.timer), tm2, 'tur donusu geri sayima dokunmaz');
  const id = '20260101-000000-000';
  applyOp(s, admin, { kind: 'backup:restore', id }, { backup: { id, createdAt: 1, data: { layers: [], items: [], countries: {} } } });
  assert.equal(JSON.stringify(s.timer), tm2, 'yedek donusu geri sayima dokunmaz');
});

// ================================================================ yukleme (upgradeSession) ve proje dosyasi

test('upgradeSession: bozuk ve 12 saatten eski geri sayim silinir, gecerli kalir; alansiz eski kayit bayt bayt ayni kalir', () => {
  const { s } = pureSession();
  upgradeSession(s, () => {});
  const json = JSON.stringify(s);
  upgradeSession(s, () => {});
  assert.equal(JSON.stringify(s), json, 'alansiz kayit degismez');
  assert.equal(json.includes('"timer"'), false);
  const now = Date.now();
  const good = { id: 'tm_abcdef123456', label: 'A', startedAt: now - MIN, endsAt: now + 9 * MIN, durationMs: 10 * MIN };
  const keep = JSON.parse(json);
  keep.timer = { ...good };
  upgradeSession(keep, () => {});
  assert.deepEqual(keep.timer, good);
  for (const bad of ['x', { startedAt: 1, endsAt: NaN }, { ...good, startedAt: now - 14 * HOUR, endsAt: now - 13 * HOUR }]) {
    const doc = JSON.parse(json);
    doc.timer = bad;
    upgradeSession(doc, () => {});
    assert.equal(Object.prototype.hasOwnProperty.call(doc, 'timer'), false, JSON.stringify(bad));
  }
  // ice aktarim alani kopyalamaz
  const imported = sessionFromProject({ format: PROJECT_FORMAT, version: PROJECT_VERSION, ...JSON.parse(json), timer: good });
  assert.equal(Object.prototype.hasOwnProperty.call(imported, 'timer'), false);
});

// ================================================================ clock olayi (saf yanit)

test('clock: { now, tz } doner; soket basina 10 sn icinde en cok 6; pencere bitince yeniden; atilmis sokete yanit yok', () => {
  assert.equal(CLOCK_MAX, 6);
  assert.equal(CLOCK_WINDOW_MS, 10000);
  const data = { kicked: false };
  const t0 = 5_000_000;
  const replies = [];
  for (let i = 0; i < 8; i++) replies.push(clockReply(data, t0 + i * 100));
  assert.equal(replies.filter(Boolean).length, 6);
  assert.deepEqual(Object.keys(replies[0]).sort(), ['now', 'tz']);
  assert.equal(replies[0].now, t0);
  assert.equal(replies[0].tz, -new Date(t0).getTimezoneOffset());
  assert.equal(replies[6], null);
  assert.ok(clockReply(data, t0 + CLOCK_WINDOW_MS), 'pencere bitince yeniden');
  assert.equal(clockReply({ kicked: true }, t0), null, 'atilmis soket');
  assert.equal(clockReply(null, t0), null);
  // op butcesine ve ret sayacina karismaz
  const d2 = { kicked: false, rejects: { start: 1, count: 2 } };
  clockReply(d2, t0);
  assert.deepEqual(d2.rejects, { start: 1, count: 2 });
  assert.match(read('server/realtime.js'), /socket\.on\('clock'/);
});

// ================================================================ canli sunucu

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
        c.clock = (ms = 400) => new Promise((r) => {
          const timer = setTimeout(() => r(null), ms);
          sock.emit('clock', (res) => { clearTimeout(timer); r(res); });
        });
        c.state = () => [...c.msgs].reverse().find((m) => m.event === 'state')?.data;
        // diske kayit ve cevrimici bilgisi sunucunun kendi zamanlayicisiyla gelir; sinanan islemin yayini degildir (aksam-delege
        // 2.3 ile ayni kural)
        const zamanlayici = (d) => d && typeof d === 'object' && Object.keys(d).every((k) => k === 'online'
          || (k === 'session' && d.session && Object.keys(d.session).every((x) => x === 'savedAt' || x === 'saveError')));
        c.patches = (from = 0) => c.msgs.slice(from).filter((m) => m.event === 'patch' && !zamanlayici(m.data)).map((m) => m.data);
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
  const created = (await api.http('POST', '/api/sessions', { name: 'Saat', adminUsername: 'masa', adminPassword: ADMIN_PW })).data;
  const A = await api.connect(created.token);
  const dProfile = (await A.opOk('profile:create', { username: 'dela', password: 'pw-dela', role: 'delegate', canEdit: true })).profile;
  await A.opOk('profile:create', { username: 'izle', password: 'pw-izle', role: 'observer' });
  const login = async (u) => (await api.http('POST', '/api/login', { code: created.code, username: u, password: `pw-${u}` })).data.token;
  const D = await api.connect(await login('dela'));
  const O = await api.connect(await login('izle'));
  return { created, A, D, O, login, dProfile };
}

test('canli: yalniz geri sayim degisince yama session: { timer } tasir (delegede rev ile) ve meta sayilir; durdurunca null', async () => {
  globalThis.window ||= globalThis;
  const { isMetaPatch } = await import('../../public/js/store.js');
  await withServer({}, async (api) => {
    const { A, D, O } = await setup(api);
    assert.equal(D.state().session.timer, null, 'tam durumda anahtar var');
    await bariyer(D); await bariyer(O);
    const a0 = A.msgs.length; const d0 = D.msgs.length; const o0 = O.msgs.length;
    const res = await A.opOk('session:timer', { action: 'start', minutes: 10, label: 'Kriz' });
    await bariyer(D); await bariyer(O);
    const ap = A.patches(a0).find((p) => p.session);
    assert.deepEqual(Object.keys(ap.session), ['timer']);
    assert.deepEqual(ap.session.timer, res.timer);
    assert.equal(isMetaPatch(ap), true, 'Kriz Masasi yamasi meta');
    const dp = D.patches(d0);
    assert.equal(dp.length, 1);
    assert.deepEqual(Object.keys(dp[0]).sort(), ['rev', 'session']);
    assert.deepEqual(Object.keys(dp[0].session).sort(), ['rev', 'timer']);
    assert.equal(dp[0].session.rev, dp[0].rev);
    assert.deepEqual(dp[0].session.timer, res.timer);
    assert.equal(isMetaPatch(dp[0]), true, 'delege yamasi meta: harita yeniden cizilmez');
    assert.equal(O.patches(o0).length, 1, 'gozlemci de gorur');
    const d1 = D.msgs.length;
    await A.opOk('session:timer', { action: 'stop' });
    await bariyer(D);
    assert.deepEqual(D.patches(d1)[0].session.timer, null);
    // ikinci stop readOnly: yayin yok
    const d2 = D.msgs.length;
    await A.opOk('session:timer', { action: 'stop' });
    await bariyer(D);
    assert.equal(D.patches(d2).length, 0);
  });
});

test('canli: delege ve gozlemci session:timer gonderir; yonetici hatasi, kimseye yama gitmez', async () => {
  await withServer({}, async (api) => {
    const { A, D, O } = await setup(api);
    await A.opOk('session:timer', { action: 'start', minutes: 10 });
    await bariyer(A); await bariyer(D); await bariyer(O);
    const counts = [A, D, O].map((c) => c.msgs.length);
    for (const c of [D, O]) {
      for (const body of [{ action: 'start', minutes: 5 }, { action: 'extend', minutes: 1 }, { action: 'stop' }]) {
        const r = await c.op('session:timer', body);
        assert.notEqual(r.ok, true);
        assert.equal(r.error, ADMIN_ERR);
        assert.equal(r.errorEn, ADMIN_ERR_EN);
      }
    }
    await bariyer(A); await bariyer(D); await bariyer(O);
    [A, D, O].forEach((c, i) => assert.equal(c.patches(counts[i]).length, 0, 'yama yok'));
    assert.ok(api.srv.db.get(A.state().session.id).timer, 'geri sayim yerinde');
  });
});

test('canli clock: sunucu saati doner, oturumu degistirmez, 6 istekten sonra yanitsiz; atilan sokete yanit yok', async () => {
  await withServer({}, async (api) => {
    const { A, D, dProfile } = await setup(api);
    const sid = A.state().session.id;
    const rev = api.srv.db.get(sid).rev;
    const before = Date.now();
    const first = await D.clock();
    assert.ok(first && Number.isFinite(first.now) && Number.isFinite(first.tz));
    assert.ok(first.now >= before - 5 && first.now <= Date.now() + 5);
    assert.deepEqual(Object.keys(first).sort(), ['now', 'tz']);
    const rest = [];
    for (let i = 0; i < 6; i++) rest.push(await D.clock(250));
    assert.equal(rest.filter(Boolean).length, 5, '10 saniyede en cok 6 yanit');
    assert.equal(api.srv.db.get(sid).rev, rev, 'oturum degismedi');
    // op butcesi etkilenmedi: delege hemen op gonderebilir (bilinmeyen op: iki dilli ret, hiz siniri degil)
    const r = await D.op('test:yok');
    assert.equal(r.error, 'Bilinmeyen işlem');
    // atilan soket: profil silinince 'kicked' gelir, o anda sorulan saate yanit yok
    const kicked = new Promise((resolve) => D.sock.once('kicked', resolve));
    const fresh = await api.connect(await (async () => {
      const t = await api.http('POST', '/api/login', { code: A.state().session.code, username: 'izle', password: 'pw-izle' });
      return t.data.token;
    })());
    let answered = null;
    D.sock.once('kicked', () => { D.sock.emit('clock', (res) => { answered = res; }); });
    await A.opOk('profile:delete', { id: dProfile.id });
    await kicked;
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(answered, null, 'atilan sokete saat yaniti gitmez');
    assert.ok(await fresh.clock(), 'baska soket etkilenmez');
  });
});

test('canli: geri sayim yeniden baslatmadan sag cikar; diskte 12 saatten eski geri sayim yuklemede duser; proje dosyasinda yok', async () => {
  const dataDir = tmp();
  try {
    let sid;
    let code;
    let timer;
    await withServer({ dataDir, keepDir: true }, async (api) => {
      const { A, created } = await setup(api);
      sid = A.state().session.id;
      code = created.code;
      timer = (await A.opOk('session:timer', { action: 'start', minutes: 30, label: 'Kalıcı' })).timer;
      const exp = await api.http('GET', `/api/sessions/${sid}/export`, undefined, { token: created.token });
      assert.equal(exp.status, 200, exp.text.slice(0, 200));
      const doc = JSON.parse(exp.text);
      assert.equal(Object.prototype.hasOwnProperty.call(doc, 'timer'), false, 'proje dosyasinda timer yok');
      await api.srv.db.flush();
    });
    await withServer({ dataDir, keepDir: true }, async (api) => {
      assert.deepEqual(api.srv.db.get(sid).timer, timer, 'yeniden baslatmada korunur');
      const tok = (await api.http('POST', '/api/login', { code, username: 'dela', password: 'pw-dela' })).data.token;
      const D = await api.connect(tok);
      assert.deepEqual(D.state().session.timer, timer);
      await api.srv.db.flush();
    });
    // diskteki dosyada bitisi 13 saat once olan geri sayim
    const file = path.join(dataDir, 'sessions', `${sid}.json`);
    const disk = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.deepEqual(disk.timer, timer);
    disk.timer = { ...timer, startedAt: Date.now() - 14 * HOUR, endsAt: Date.now() - 13 * HOUR };
    fs.writeFileSync(file, JSON.stringify(disk));
    await withServer({ dataDir, keepDir: true }, async (api) => {
      assert.equal(Object.prototype.hasOwnProperty.call(api.srv.db.get(sid), 'timer'), false, 'bayat geri sayim duser');
    });
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

// ================================================================ kaynak sozlesmeleri

test('sozlesme: META_SESSION_KEYS timer icerir; HISTORY_KINDS ve log.js etiketi; op listesinde session:timer', async () => {
  assert.ok(OP_KINDS.includes('session:timer'));
  globalThis.window ||= globalThis;
  const { isMetaPatch } = await import('../../public/js/store.js');
  assert.equal(isMetaPatch({ rev: 3, session: { timer: { id: 'tm_abcdef', endsAt: 1 } } }), true);
  assert.equal(isMetaPatch({ rev: 3, session: { timer: null, rev: 3 } }), true);
  assert.equal(isMetaPatch({ rev: 3, session: { timer: null, name: 'x' } }), false);
  assert.match(read('public/js/panels/log.js'), /'session:timer':/);
});

test('Gecmis paneli: session:timer kaydi kurdu / uzatti / etiketini degistirdi / durdurdu der; ham eylem kelimesi gorunmez', async () => {
  globalThis.window ||= globalThis;
  const i18n = await import('../../shared/i18n.js');
  const log = await import('../../public/js/panels/log.js');
  const want = {
    start: ['geri sayım kurdu', 'set a countdown'],
    extend: ['geri sayımı uzattı', 'extended the countdown'],
    label: ['geri sayımın etiketini değiştirdi', 'renamed the countdown'],
    stop: ['geri sayımı durdurdu', 'stopped the countdown'],
  };
  for (const lang of ['tr', 'en']) {
    i18n.setLang(lang, { reload: false });
    for (const [action, pair] of Object.entries(want)) {
      const text = log.actionLabel('session:timer', { action: 'session:timer', fields: [action], title: 'Kriz' });
      assert.equal(text, lang === 'tr' ? pair[0] : pair[1]);
      const step = log.stepText({ action: 'session:timer', title: 'Kriz', titleEn: 'Kriz', fields: [action] });
      assert.equal(new RegExp(`\b${action}\b`).test(step.replace(/countdown|set a/g, '')), false, `${lang} ${action}: ${step}`);
    }
    // bilinmeyen ya da eksik eylem: genel iki dilli etiket
    assert.equal(log.actionLabel('session:timer', { fields: ['pause'] }), lang === 'tr' ? 'geri sayımı değiştirdi' : 'changed the countdown');
    assert.equal(log.actionLabel('session:timer', {}), lang === 'tr' ? 'geri sayımı değiştirdi' : 'changed the countdown');
  }
  i18n.setLang('tr', { reload: false });
});
