// Nomos: kurgusal Model BM kriz haritasi; zararsiz egitim yazilimi. SPEC-v29 birlesim dikisleri (kol A taban ayari +
// kol B il aktarma): il aktarmanin "yeni tabanda mi" karari komitenin settings.borderBase ayarindan gelir ve iki kolun
// okumasi ayni sonucu verir; eski tabanli komitede ilin sahibi yazilamaz (SPEC-v29 4.1 "Eski komitede hicbir davranis
// degismez"; girisler istemcide sonuk, sunucu da reddeder); gecirmeden sonra ayni il aktarma kabul edilir; gecirme geri
// alinirsa onceden yazilmis sahiplik korunur (kayit bozulmaz). Gercek sunucu: eski tabanli komite (proje dosyasindan),
// il aktarma reddi, gecirme, il aktarma.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { io as ioc } from 'socket.io-client';
import { applyOp, newSessionData, makeProfile } from '../../server/ops.js';
import { startServer } from '../../server/index.js';
import { SOCKET_TOKEN_PARAM, captureState } from '../../server/realtime.js';
import { createHistory, captureHistory } from '../../server/undo.js';
import { hashPasswordSync } from '../../server/auth.js';
import { isIlBase, IL_BASE } from '../../shared/admin1.js';
import { borderBaseOf, BORDER_BASE_IL, normalizeBorderBase } from '../../shared/border-base.js';

const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const HATAY = 'TUR-2289';
const KUDUS = 'ISR-3058';
const OLD_BASE_RE = /eski sınır verisini kullanıyor; önce Hesap menüsü › Komite › Sınırları illere oturt/;
const sq = (x, y, w = 1) => ({ type: 'Polygon', coordinates: [[[x, y], [x + w, y], [x + w, y + w], [x, y + w], [x, y]]] });

function setup() {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Birlesim', admin });
  s.settings = { ...s.settings };
  delete s.settings.borderBase; // eski taban: alan yok
  const history = createHistory();
  const TAB = 'sekmeAnahtari_birlesim1';
  let clock = 1_000_000;
  const act = (kind, payload = {}, ctx = {}) => {
    const before = captureHistory(s, captureState(s));
    const res = applyOp(s, admin, { kind, ...payload }, ctx);
    history.record(s, { profile: admin, tab: TAB, op: { kind, ...payload }, res, before, now: (clock += 5000) });
    return res;
  };
  const undo = () => act('history:undo', {}, { history: history.forTab(s, admin, TAB) });
  return { s, admin, act, undo };
}

const tryOp = (s, admin, kind, payload) => {
  try { applyOp(s, admin, { kind, ...payload }); return ''; } catch (e) { return e.message; }
};

// il aktarma planinin sunucuya giden bicimi (public/js/province-transfer-ui.js buildProvincePlan): veren, alici, ilin owner'i
const transferSteps = (owner = 'SYR') => [
  { kind: 'country:update', code: 'TUR', patch: { geometry: sq(30, 37, 3) } },
  { kind: 'country:update', code: 'SYR', patch: { geometry: sq(36, 35, 2) } },
  { kind: 'country:update', code: HATAY, patch: { owner, visibility: { mode: 'public' } } },
];

test('dikis: il aktarmanin taban okumasi (admin1 isIlBase) kol A ayariyla (border-base borderBaseOf) ayni karari verir', () => {
  assert.equal(IL_BASE, BORDER_BASE_IL, 'tek deger');
  const cases = [{ borderBase: 'il' }, { borderBase: 'IL' }, { borderBase: '50m' }, { borderBase: '' }, { borderBase: null },
    { borderBase: 1 }, { borderBase: ['il'] }, {}, null, undefined, 'il', []];
  for (const c of cases) assert.equal(isIlBase(c), borderBaseOf(c) === BORDER_BASE_IL, JSON.stringify(c));
  for (const v of ['il', 'x', '', null, undefined]) assert.equal(normalizeBorderBase(v) === IL_BASE, isIlBase({ borderBase: v }), String(v));
});

test('dikis: eski tabanli komitede ilin sahibi yazilamaz (country:update ve il aktarma batch); nedeni gecirmeyi soyler; komite degismez', () => {
  const { s, admin } = setup();
  const before = JSON.stringify(s);
  assert.match(tryOp(s, admin, 'country:update', { code: HATAY, patch: { owner: 'SYR' } }), OLD_BASE_RE);
  assert.match(tryOp(s, admin, 'country:update', { code: HATAY, patch: { pending: { owner: 'SYR' }, draftOnly: true } }), OLD_BASE_RE);
  assert.match(tryOp(s, admin, 'country:batch', { steps: transferSteps() }), OLD_BASE_RE);
  assert.equal(JSON.stringify(s), before, 'ret komiteyi degistirmez');
  // taban sahibine esit deger (yazilmaz) ve null (sahibe don) eski davranisla ayni: kabul, alan yazilmaz
  assert.equal(tryOp(s, admin, 'country:update', { code: KUDUS, patch: { owner: 'ISR', name: 'Kudüs' } }), '');
  assert.equal('owner' in s.countries[KUDUS], false);
  assert.equal(tryOp(s, admin, 'country:update', { code: KUDUS, patch: { owner: null } }), '');
  // il kaydinin sahiplik disindaki alanlari eskisi gibi
  assert.equal(tryOp(s, admin, 'country:update', { code: HATAY, patch: { name: 'Antakya' } }), '');
  assert.equal(s.countries[HATAY].name, 'Antakya');
});

test('dikis: gecirmeden sonra ayni il aktarma kabul edilir; gecirme geri alinirsa yazilmis sahiplik korunur ve kayit duzenlenebilir', () => {
  const { s, admin, act, undo } = setup();
  act('session:update', { patch: { settings: { borderBase: 'il' } } });
  assert.equal(s.settings.borderBase, 'il');
  act('country:batch', { steps: transferSteps() });
  assert.equal(s.countries[HATAY].owner, 'SYR');
  // il aktarma adimi ve gecirme geri alinir: once aktarma (sahiplik gider), sonra gecirme
  undo();
  assert.equal(s.countries[HATAY] ? s.countries[HATAY].owner : undefined, undefined);
  undo();
  assert.equal('borderBase' in s.settings, false);
  // yeniden gec ve aktar; sonra gecirme tek basina geri alinmis gibi eski tabana don (kol A acik nokta 2: genel geri alma
  // mekanizmasi buna izin verir). Onceden yazilmis owner kalir, kaydin baska alanlari duzenlenebilir.
  act('session:update', { patch: { settings: { borderBase: 'il' } } });
  act('country:batch', { steps: transferSteps() });
  s.settings = { ...s.settings };
  delete s.settings.borderBase;
  assert.equal(tryOp(s, admin, 'country:update', { code: HATAY, patch: { name: 'Hatay (yeni)' } }), '');
  assert.equal(s.countries[HATAY].owner, 'SYR', 'onceden yazilmis sahiplik korunur');
  assert.match(tryOp(s, admin, 'country:update', { code: HATAY, patch: { owner: 'IRQ' } }), OLD_BASE_RE, 'yeni sahip yine yazilamaz');
  assert.equal(tryOp(s, admin, 'country:update', { code: HATAY, patch: { owner: null } }), '', 'sahibe geri verme serbest');
  assert.equal('owner' in s.countries[HATAY], false);
});

// ---------------------------------------------------------------- gercek sunucu

const PW = 'birlesim-gizli-29';

// test/v29-taban-komite.test.js ile ayni kalip
async function withServer(fn) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-v29-birlesim-'));
  const srv = await startServer({ port: 0, host: '127.0.0.1', quiet: true, backupIntervalMs: 0, mediaSweepMs: 0, dataDir });
  const base = `http://127.0.0.1:${srv.port}`;
  const socks = [];
  const api = {
    async http(method, url, body) {
      const h = { Accept: 'application/json' };
      if (body !== undefined) h['Content-Type'] = 'application/json';
      const res = await globalThis.fetch(base + url, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
      const text = await res.text();
      let data = null;
      try { data = JSON.parse(text); } catch { data = null; }
      return { status: res.status, data };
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

test('gercek sunucu: eski tabanli komitede (alani olmayan proje) il aktarma reddedilir; gecirmeden sonra kabul', { timeout: 30000 }, async () => {
  await withServer(async (api) => {
    const profiles = [{ id: 'p_masa01', username: 'masa_br', displayName: 'Kriz Masası', role: 'admin', passHash: hashPasswordSync(PW) }];
    const project = { format: 'zorby-map-project', version: 1, name: 'Eski Komite', profiles, layers: [], items: [], countries: {}, settings: { zoom: 4 } };
    const imp = await api.http('POST', '/api/sessions/import', { project });
    assert.equal(imp.status, 201, JSON.stringify(imp.data));
    const login = (await api.http('POST', '/api/login', { code: imp.data.code, username: 'masa_br', password: PW })).data;
    const A = await api.connect(login.token);
    assert.equal('borderBase' in A.state().session.settings, false, 'eski taban');
    const r0 = await A.op('country:batch', { steps: transferSteps() });
    assert.equal(r0.ok, false);
    assert.match(r0.error, OLD_BASE_RE);
    await A.opOk('session:update', { patch: { settings: { borderBase: 'il' } } });
    await A.opOk('country:batch', { steps: transferSteps() });
    const st = await api.connect(login.token);
    assert.equal(st.state().countries[HATAY].owner, 'SYR');
    assert.equal(st.state().session.settings.borderBase, 'il');
  });
});
