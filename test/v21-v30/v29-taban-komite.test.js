// Nomos: kurgusal Model BM kriz haritasi; zararsiz egitim yazilimi. SPEC-v29 2.2 ve 2.3 (kol A): komite basina sinir
// tabani (settings.borderBase) ve eski komiteyi yeni tabana gecirme. Sunucu tarafi: ayar normallestirme (yalniz 'il',
// varsayilan yazilmaz), eski kayit ac-kaydet bayt bayt ayni, yeni komite 'il' ile baslar, sablon ve proje dosyasi tasir,
// delegeye gider; gecirme tek adim, sunucu dogrular (elle degismis sinir ya da devlet ogesi varsa ret), geri alinca
// bayt bayt eski hal. Gercek sunucu: yeni komite, delege durumu, gecirme ve geri alma soketlerle.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { io as ioc } from 'socket.io-client';
import { applyOp, newSessionData, makeProfile, normalizeSettings, sessionMeta, upgradeSession } from '../../server/ops.js';
import { filterStateFor } from '../../shared/visibility.js';
import { publicProfile } from '../../shared/schema.js';
import { startServer } from '../../server/index.js';
import { SOCKET_TOKEN_PARAM, captureState } from '../../server/realtime.js';
import { createHistory, captureHistory } from '../../server/undo.js';
import { sessionFromProject } from '../../server/routes.js';
import { templateFromSession, sessionFromTemplate, TEMPLATE_SETTINGS } from '../../server/template.js';
import {
  BORDER_BASE_FILES, borderBaseOf, borderBaseUrl, borderFitBlockers, borderBasePatchError, normalizeBorderBase,
} from '../../shared/border-base.js';

const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const SQ = { type: 'Polygon', coordinates: [[[35, 36], [36, 36], [36, 37], [35, 37], [35, 36]]] };
const ser = (s) => JSON.stringify(s);

function setup() {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Taban Krizi', admin });
  s.code = 'TABAN001';
  const d1 = s.profiles[s.profiles.push(makeProfile({ username: 'd1', displayName: 'Delege Bir', role: 'delegate', passHash: FAKE_HASH })) - 1];
  return { s, admin, d1 };
}

const viewFor = (s, p) => filterStateFor({
  session: sessionMeta(s, { admin: true }), me: null, profiles: s.profiles.map(publicProfile), groups: s.groups, layers: s.layers,
  items: s.items, countries: s.countries, palette: s.palette, log: s.log, online: [],
}, p);

// realtime.js'in op akisi (test/v19-il-sunucu.test.js ile ayni kalip): geri al gercek sira ile sinanir
function actor(s, admin) {
  const history = createHistory();
  const TAB = 'sekmeAnahtari_taban01';
  let clock = 1_000_000;
  const act = (kind, payload = {}, ctx = {}) => {
    const before = captureHistory(s, captureState(s));
    const res = applyOp(s, admin, { kind, ...payload }, ctx);
    history.record(s, { profile: admin, tab: TAB, op: { kind, ...payload }, res, before, now: (clock += 5000) });
    return res;
  };
  const undo = () => act('history:undo', {}, { history: history.forTab(s, admin, TAB) });
  return { act, undo };
}

test('2.2: borderBase yalniz "il"; gecersiz deger atilir, varsayilan yazilmaz, yamada belirtilmezse korunur', () => {
  assert.equal(normalizeSettings({ borderBase: 'il' }).borderBase, 'il');
  for (const v of ['50m', 'IL', '', true, 1, null, { x: 1 }]) assert.equal('borderBase' in normalizeSettings({ borderBase: v }), false, String(v));
  assert.equal('borderBase' in normalizeSettings({}), false, 'varsayilan yazilmaz');
  assert.equal(normalizeSettings({ zoom: 4 }, { borderBase: 'il' }).borderBase, 'il', 'baska ayar yamasinda korunur');
  // yardimcilar
  assert.equal(normalizeBorderBase('il'), 'il');
  assert.equal(normalizeBorderBase('x'), '');
  assert.equal(borderBaseOf({ borderBase: 'il' }), 'il');
  assert.equal(borderBaseOf(null), '');
  assert.equal(borderBaseUrl({ borderBase: 'il' }), '/data/countries-il.geojson');
  assert.equal(borderBaseUrl({}), '/data/countries-50m.geojson');
  assert.equal(borderBaseUrl(undefined), '/data/countries-50m.geojson');
  for (const f of Object.values(BORDER_BASE_FILES)) assert.ok(fs.existsSync(new URL(`../public${f}`, import.meta.url)), f);
});

test('2.2: eski komite (alan yok) acilir, kaydedilir, bayt bayt ayni; 50m tabaninda kalir', () => {
  const { s, admin } = setup();
  applyOp(s, admin, { kind: 'session:update', patch: { settings: { admin1: { TUR: 'public' }, zoom: 5 } } });
  applyOp(s, admin, { kind: 'country:update', code: 'TUR', patch: { name: 'Eski Türkiye', style: { color: '#ef4444', fillOpacity: 0.4 } } });
  const text = ser(s);
  assert.equal(text.includes('borderBase'), false);
  const s2 = upgradeSession(JSON.parse(text), () => {});
  assert.equal(ser(s2), text, 'ac-kaydet bayt bayt ayni');
  assert.equal(borderBaseOf(s2.settings), '');
  // yeni tabanli komite de kendi degerini korur
  const n = JSON.parse(text);
  n.settings.borderBase = 'il';
  const t2 = ser(n);
  assert.equal(ser(upgradeSession(JSON.parse(t2), () => {})), t2);
});

test('2.2: sablon ayari tasir; eski sablondan acilan komite eski tabanda kalir', () => {
  assert.ok(TEMPLATE_SETTINGS.includes('borderBase'));
  const { s, admin } = setup();
  s.settings = normalizeSettings({ borderBase: 'il' }, s.settings);
  const { doc } = templateFromSession(s);
  assert.equal(doc.settings.borderBase, 'il');
  const fresh = sessionFromTemplate(doc, { name: 'Şablondan', admin });
  assert.equal(fresh.settings.borderBase, 'il');
  const old = structuredClone(doc);
  delete old.settings.borderBase;
  const fromOld = sessionFromTemplate(old, { name: 'Eski şablondan', admin });
  assert.equal('borderBase' in fromOld.settings, false, 'eski sablon: eski taban');
});

test('2.2: proje dosyasi ayari tasir; alanı olmayan proje eski tabanda acilir', () => {
  const profiles = [{ id: 'p_masa01', username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH }];
  const base = { format: 'zorby-map-project', version: 1, name: 'Proje', profiles, layers: [], items: [], countries: {} };
  assert.equal(sessionFromProject({ ...base, settings: { borderBase: 'il' } }).settings.borderBase, 'il');
  assert.equal('borderBase' in sessionFromProject({ ...base, settings: { zoom: 4 } }).settings, false);
});

test('2.2: delegeye borderBase gider (dogru dosyayi yuklemeli); baska gizli alan eklenmez', () => {
  const { s, admin, d1 } = setup();
  applyOp(s, admin, { kind: 'session:update', patch: { settings: { borderBase: 'il', admin1: { SYR: 'admin' } } } });
  assert.equal(sessionMeta(s).settings.borderBase, 'il');
  const v = viewFor(s, d1);
  assert.equal(v.session.settings.borderBase, 'il');
  assert.equal(v.session.settings.admin1, undefined, 'yalniz masaya acik il ayari yine gitmez');
});

test('2.3: gecirmeyi durduranlar: elle degismis ulke siniri (ana ya da taslak) ve devlet ogesi; il kaydi ve renk durdurmaz', () => {
  assert.deepEqual(borderFitBlockers({}), { countries: [], states: [] });
  const st = {
    countries: {
      TUR: { code: 'TUR', geometry: null, name: 'Renkli' },
      SYR: { code: 'SYR', geometry: SQ },
      GRC: { code: 'GRC', geometry: null, pending: { geometry: SQ } },
      IRQ: { code: 'IRQ', geometry: null, pending: { name: 'x' } },
      CYP: { code: 'CYP', hidden: true, geometry: null },
      'TUR-2229': { code: 'TUR-2229', geometry: null, name: 'il' },
    },
    items: [
      { id: 'i_devlet1', type: 'polygon', kind: 'state', title: 'Yeni Devlet', titleEn: 'New State', geometry: SQ },
      { id: 'i_bolge01', type: 'polygon', kind: 'region', title: 'Bölge', geometry: SQ },
    ],
  };
  const b = borderFitBlockers(st);
  assert.deepEqual(b.countries, ['GRC', 'SYR']);
  assert.deepEqual(b.states, [{ id: 'i_devlet1', title: 'Yeni Devlet', titleEn: 'New State' }]);
  const err = borderBasePatchError(st, 'il', {}, (c) => (c === 'SYR' ? ['Suriye', 'Syria'] : null));
  assert.match(err[0], /^Sınırı elle değiştirilmiş ülke var: GRC, Suriye, Yeni Devlet\. Bu komite eski sınır verisinde kalır\.$/);
  assert.match(err[1], /GRC, Syria, New State/);
  assert.equal(borderBasePatchError({ countries: { TUR: { geometry: null } } }, 'il', {}), null);
  assert.equal(borderBasePatchError(st, 'il', { borderBase: 'il' }), null, 'zaten il: degisiklik degil');
  assert.ok(borderBasePatchError({}, null, { borderBase: 'il' }), 'eski tabana dogrudan donus reddedilir');
});

test('2.3: gecirme tek adim; gunluk alani borderBase; geri alinca ayarlar ve ulkeler bayt bayt eski hal; ileri al yeniden gecirir', () => {
  const { s, admin } = setup();
  const { act, undo } = actor(s, admin);
  act('session:update', { patch: { settings: { admin1: { TUR: 'public' } } } });
  act('country:update', { code: 'TUR', patch: { name: 'Boyalı', style: { color: '#22c55e', fillOpacity: 0.5 }, visibility: { mode: 'public' } } });
  const before = { settings: ser(s.settings), countries: ser(s.countries), items: ser(s.items) };
  const r = act('session:update', { patch: { settings: { borderBase: 'il' } } });
  assert.equal(s.settings.borderBase, 'il');
  assert.deepEqual(r.fields, undefined, 'fields istemciye gitmez (gunluk satirina yazilir)');
  const log = s.log[s.log.length - 1];
  assert.equal(log.action, 'session:update');
  assert.deepEqual(log.fields, ['borderBase']);
  assert.equal(ser(s.countries), before.countries, 'ulke kayitlarina dokunulmaz');
  const un = undo();
  assert.equal(un.data.history.applied, 1);
  assert.equal(ser(s.settings), before.settings, 'geri al: ayar nesnesi bayt bayt eski hal');
  assert.equal(ser(s.countries), before.countries);
  assert.equal(ser(s.items), before.items);
  // yeniden gecirilebilir (eski taban)
  act('session:update', { patch: { settings: { borderBase: 'il' } } });
  assert.equal(s.settings.borderBase, 'il');
});

test('2.3: sunucu dogrulamasi: durduran kayit varken ret ve komite degismez; gecersiz deger ve eski tabana donus reddedilir', () => {
  const { s, admin, d1 } = setup();
  applyOp(s, admin, { kind: 'country:update', code: 'SYR', patch: { geometry: SQ } });
  const text = ser(s);
  assert.throws(() => applyOp(s, admin, { kind: 'session:update', patch: { settings: { borderBase: 'il' } } }), /Sınırı elle değiştirilmiş ülke var: Suriye/);
  assert.equal(ser(s), text, 'ret komiteyi degistirmez');
  applyOp(s, admin, { kind: 'country:reset', code: 'SYR' });
  const L = s.layers.length ? s.layers[0].id : applyOp(s, admin, { kind: 'layer:create', layer: { name: 'K' } }).data.layer.id;
  applyOp(s, admin, { kind: 'item:create', item: { type: 'polygon', kind: 'state', layerId: L, title: 'Kuzey Devleti', geometry: SQ } });
  assert.throws(() => applyOp(s, admin, { kind: 'session:update', patch: { settings: { borderBase: 'il' } } }), /Kuzey Devleti/);
  const t2 = ser(s);
  for (const v of ['50m', '', true]) {
    assert.throws(() => applyOp(s, admin, { kind: 'session:update', patch: { settings: { borderBase: v } } }), /yalnız illere oturtulabilir/, String(v));
  }
  assert.equal(ser(s), t2);
  // delege hic yapamaz
  assert.throws(() => applyOp(s, d1, { kind: 'session:update', patch: { settings: { borderBase: 'il' } } }), /Kriz Masası|yetki|izin/i);
  // il tabaninda eski tabana dogrudan donus yok (yalniz Geri al)
  const n = setup();
  applyOp(n.s, n.admin, { kind: 'session:update', patch: { settings: { borderBase: 'il' } } });
  assert.throws(() => applyOp(n.s, n.admin, { kind: 'session:update', patch: { settings: { borderBase: null } } }), /Geri al/);
  assert.equal(n.s.settings.borderBase, 'il');
  // il -> il ve baska ayarla birlikte gonderilen ayni deger sessiz (or. butun ayarlari gonderen eski istemci)
  const r = applyOp(n.s, n.admin, { kind: 'session:update', patch: { settings: { ...n.s.settings } } });
  assert.equal(r.readOnly, true);
});

// ---------------------------------------------------------------- gercek sunucu ve soketler

const netFetch = globalThis.fetch;
const PW = 'taban-gizli-29';

async function withServer(fn) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-v29-taban-'));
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
    await fn(api, srv);
  } finally {
    for (const s of socks) { s.removeAllListeners(); s.disconnect(); }
    await srv.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

test('gercek sunucu: yeni komite il tabaninda baslar, iki dosya da sunulur, delege tabani gorur', { timeout: 30000 }, async () => {
  await withServer(async (api) => {
    for (const f of Object.values(BORDER_BASE_FILES)) {
      const r = await api.http('GET', f);
      assert.equal(r.status, 200, f);
      assert.equal(r.data.features.length, 242, f);
    }
    const created = (await api.http('POST', '/api/sessions', { name: 'Yeni Taban', adminUsername: 'masa_tb', adminPassword: PW })).data;
    const A = await api.connect(created.token);
    assert.equal(A.state().session.settings.borderBase, 'il', 'yeni komite il tabaninda');
    await A.opOk('profile:create', { username: 'delege_tb', password: 'pw-delege-tb', role: 'delegate', displayName: 'Delege' });
    const tok = (await api.http('POST', '/api/login', { code: created.code, username: 'delege_tb', password: 'pw-delege-tb' })).data.token;
    const D = await api.connect(tok);
    assert.equal(D.state().session.settings.borderBase, 'il', 'delege tabani gorur');
    // zaten il: gecirme istegi sessiz, rev artmaz
    const r1 = await A.op('session:update', { patch: { settings: { borderBase: 'il' } } });
    const r2 = await A.op('session:update', { patch: { settings: { borderBase: 'il' } } });
    assert.equal(r1.ok && r2.ok, true);
    assert.equal(r2.data.session.rev, r1.data.session.rev, 'rev artmaz');
  });
});
