// Nomos: kurgusal Model BM kriz haritasi. SPEC-v17 A: sablonun gizliligi GERCEK sunucu, GERCEK jeton ve soketlerle.
// Zararsiz bir egitim ve oyun yazilimi; "birlik", "esir" sozcukleri masa oyununun kurgusal sayilaridir.
// Kurulum (SPEC 3 sonu): kip public + listesi dolu oge (K-1), "Secili taraflar" oge, istihbaratla acilmis ikon,
// editors'lu oge, delegenin cizdigi oge, custom hazir guncelleme, custom katman, custom ulke degisikligi, gunlukte profil
// acma kaydi (target, U-8), by alani dolu tur, gizli bulten, faction taraflari ve esir defteri.
// (1) indirme delege soketine hic ileti gondermez; (2) dosya metninde yasak deger ve anahtar yok; tur kaynakli sablonda
// turun verisi de ayiklanir (U-12); (3) sablondan kurulan komitede yeni delegenin gordugu oge kumesi kaynaktaki
// listesiz delegeninkinin alt kumesi, gizli hicbir sey acilmaz; (4) elle kirletilmis sablon temiz komite kurar.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { io as ioc } from 'socket.io-client';
import { registerHooks } from 'node:module';
import { bariyer } from '../yardimcilar/bekle.js';

const ROOT = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});
const { startServer } = await import('../../server/index.js');
const { SOCKET_TOKEN_PARAM } = await import('../../server/realtime.js');

const netFetch = globalThis.fetch;
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-v17-sablon-giz-'));
const PW = 'sablon-gizli-17';
const BULLETIN = 'Gizli bülten Akasya';
const ROUND = 'Tur adı Defne';

async function withServer(opts, fn) {
  const dataDir = tmp();
  const srv = await startServer({ port: 0, host: '127.0.0.1', quiet: true, backupIntervalMs: 0, mediaSweepMs: 0, ...opts, dataDir });
  const base = `http://127.0.0.1:${srv.port}`;
  const socks = [];
  const api = {
    base, srv, dataDir,
    async http(method, url, body, { token } = {}) {
      const h = { Accept: 'application/json' };
      if (body !== undefined) h['Content-Type'] = 'application/json';
      if (token) h.Authorization = `Bearer ${token}`;
      const res = await netFetch(base + url, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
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

const pt = (x, y) => ({ type: 'Point', coordinates: [x, y] });

async function setup(api) {
  const created = (await api.http('POST', '/api/sessions', { name: 'Gizli Kaynak', adminUsername: 'masa_kaynak', adminPassword: PW })).data;
  const sid = created.sessionId;
  const A = await api.connect(created.token);
  const group = (await A.opOk('group:create', { group: { name: 'Blok Zeytin' } })).group;
  const mk = async (username, role, extra = {}) => (await A.opOk('profile:create', { username, password: `pw-${username}`, role, displayName: `Ad ${username}`, ...extra })).profile;
  const d1 = await mk('lubnan_k', 'delegate', { canEdit: true, groupIds: [group.id] });
  const d2 = await mk('israil_k', 'delegate');
  const d3 = await mk('suriye_k', 'delegate'); // listesiz delege: karsilastirma tabani
  const o = await mk('basin_k', 'observer');
  const login = async (u) => (await api.http('POST', '/api/login', { code: created.code, username: u, password: `pw-${u}` })).data.token;
  const tD1 = await login('lubnan_k');
  const tD3 = await login('suriye_k');
  const tO = await login('basin_k');
  const L1 = (await A.opOk('layer:create', { layer: { name: 'Açık katman', visibility: { mode: 'public' } } })).layer;
  const L2 = (await A.opOk('layer:create', { layer: { name: 'Özel katman', visibility: { mode: 'custom', allowedProfiles: [d2.id], allowedGroups: [group.id] } } })).layer;
  const it = async (title, extra = {}, layerId = L1.id) => (await A.opOk('item:create', { item: { type: 'marker', layerId, title, geometry: pt(35 + Math.random(), 33), ...extra } })).item;
  const ids = {};
  ids.publicList = (await it('Açık listeli', { visibility: { mode: 'public', allowedProfiles: [d1.id, d2.id], allowedGroups: [group.id] } })).id;
  ids.custom = (await it('Seçili taraflar öğesi', { visibility: { mode: 'custom', allowedProfiles: [d1.id], allowedGroups: [group.id] } })).id;
  ids.editors = (await it('Düzenleyicili', { visibility: { mode: 'admin' }, editors: [d2.id] })).id;
  ids.inherit = (await it('Özel katmanda', { visibility: { mode: 'inherit' } }, L2.id)).id;
  ids.plain = (await it('Herkese açık düz', { visibility: { mode: 'public' } })).id;
  const unit = (await A.opOk('unitType:create', { unitType: { name: 'Piyade', category: 'infantry' } })).unitType;
  const fA = (await A.opOk('faction:create', { faction: { name: 'Ordu Çınar', parties: { profiles: [d1.id], groups: [group.id] } } })).faction;
  const fB = (await A.opOk('faction:create', { faction: { name: 'Ordu Sedir' } })).faction;
  ids.intel = (await it('İstihbaratlı ikon', { visibility: { mode: 'admin' }, factionId: fB.id, forces: [{ typeId: unit.id, count: 500 }] })).id;
  await A.opOk('intel:reveal', { itemId: ids.intel, factionId: fA.id });
  await A.opOk('faction:prisoners', { id: fA.id, factionId: fB.id, count: 12 });
  await A.opOk('country:update', { code: 'LB', patch: { name: 'Lübnan değişikliği', visibility: { mode: 'custom', allowedProfiles: [d1.id], allowedGroups: [] } } });
  await A.opOk('country:update', { code: 'SY', patch: { name: 'Suriye açık', visibility: { mode: 'public', allowedProfiles: [d2.id], allowedGroups: [group.id] } } });
  await A.opOk('prepared:save', { title: 'Hazır gizli paket', text: 'Hazır not', visibility: { mode: 'custom', allowedProfiles: [d1.id], allowedGroups: [group.id] }, reveal: { items: [ids.custom] } });
  await A.opOk('bulletin:add', { text: BULLETIN, visibility: { mode: 'custom', allowedProfiles: [d1.id], allowedGroups: [] } });
  await A.opOk('view:save', { name: 'Kuzey görünümü', view: { lat: 34, lng: 36, zoom: 8 } });
  const D1 = await api.connect(tD1);
  ids.drawn = (await D1.opOk('item:create', { item: { type: 'marker', layerId: L1.id, title: 'Delege çizimi Palamut', geometry: pt(35.9, 33.9) } })).item.id;
  const round = (await A.opOk('snapshot:create', { name: ROUND, nameEn: 'Round Laurel' })).snapshot;
  const D3 = await api.connect(tD3);
  return { created, sid, A, D1, D3, d1, d2, d3, o, group, tD1, tD3, tO, L1, L2, ids, round, fA, fB };
}

function forbiddenValues(api, sid) {
  const s = api.srv.db.get(sid);
  const vals = new Set();
  for (const p of s.profiles) { vals.add(p.id); vals.add(p.username); vals.add(p.passHash); if (p.displayName && p.displayName.startsWith('Ad ')) vals.add(p.displayName); }
  for (const g of s.groups) { vals.add(g.id); vals.add(g.name); }
  for (const t of s.tokens) vals.add(t.hash);
  for (const e of s.log) {
    vals.add(e.by);
    if (s.profiles.some((p) => p.id === e.target) || s.groups.some((g) => g.id === e.target)) vals.add(e.target); // U-8
    if (String(e.action).startsWith('profile:') || String(e.action).startsWith('group:') || String(e.action).startsWith('bulletin:')) vals.add(e.title);
  }
  for (const n of s.snapshots) vals.add(n.by);
  for (const b of s.bulletins || []) vals.add(b.text);
  vals.add(s.code); vals.add(s.id); vals.add(s.intelSalt);
  vals.delete(''); vals.delete(undefined);
  return [...vals].filter((v) => typeof v === 'string' && v.length >= 3);
}
const FORBIDDEN_KEYS = ['passHash', 'username', 'tokens', 'profiles', 'groups', 'log', 'bulletins', 'snapshots', 'battles',
  'intelSalt', 'timer', 'held', 'parties', 'intel', 'intelNotesFor', 'media', 'savedAt', 'online', 'by'];
function keysDeep(v, out = new Set()) {
  if (Array.isArray(v)) { for (const x of v) keysDeep(x, out); return out; }
  if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { out.add(k); keysDeep(x, out); }
  return out;
}
function assertCleanFile(text, forbidden, label) {
  for (const v of forbidden) assert.ok(!text.includes(v), `${label}: yasak deger ${v}`);
  assert.ok(!text.includes('Palamut'), `${label}: delege cizimi`);
  const doc = JSON.parse(text);
  const keys = keysDeep(doc);
  for (const k of FORBIDDEN_KEYS) assert.ok(!keys.has(k), `${label}: yasak anahtar ${k}`);
  for (const k of ['id', 'code', 'rev']) assert.equal(k in doc, false, `${label}: ust anahtar ${k}`);
  const vis = [...doc.layers, ...doc.items, ...Object.values(doc.countries), ...(doc.prepared || [])].map((x) => x.visibility);
  for (const v of vis) {
    assert.notEqual(v.mode, 'custom', label);
    assert.deepEqual([v.allowedProfiles, v.allowedGroups], [[], []], label);
  }
  for (const it of doc.items) { assert.deepEqual(it.editors, [], label); assert.equal(it.createdBy, '', label); }
  return doc;
}
const visibleItemIds = (c) => new Set((c.state().items || []).map((x) => x.id));

test('gizlilik: uca yalniz o komitenin Kriz Masasi; indirme delegeye hic ileti gondermez; dosyada yasak deger ve anahtar yok', async () => {
  await withServer({}, async (api) => {
    const { created, sid, D1, D3, tD1, tO, ids, round } = await setup(api);
    const other = (await api.http('POST', '/api/sessions', { name: 'Başka', adminUsername: 'baska', adminPassword: PW })).data;
    for (const [token, want] of [[tD1, 403], [tO, 403], [null, 401], [other.token, 403]]) {
      const r = await api.http('GET', `/api/sessions/${sid}/template?round=${round.id}`, undefined, { token });
      assert.equal(r.status, want);
      assert.ok(r.data.error && r.data.errorEn && r.data.error !== r.data.errorEn);
      assert.ok(!r.text.includes('Seçili'), 'hata govdesinde icerik yok');
    }
    await bariyer(D1); await bariyer(D3);
    const n = [D1.msgs.length, D3.msgs.length];
    const now = await api.http('GET', `/api/sessions/${sid}/template?dates=1`, undefined, { token: created.token });
    const fromRound = await api.http('GET', `/api/sessions/${sid}/template?round=${round.id}`, undefined, { token: created.token });
    assert.equal(now.status, 200);
    assert.equal(fromRound.status, 200);
    await bariyer(D1); await bariyer(D3);
    assert.deepEqual([D1.msgs.length, D3.msgs.length], n, 'indirme delegelere hic ileti gondermez (bariyer yaniti onAny ile sayilmaz)');
    const forbidden = forbiddenValues(api, sid);
    assert.ok(forbidden.length > 20, `yasak deger listesi dolu (${forbidden.length})`);
    for (const [label, r] of [['bugun', now], ['tur', fromRound]]) {
      const doc = assertCleanFile(r.text, forbidden, label);
      const titles = doc.items.map((x) => x.title);
      for (const t of ['Açık listeli', 'Seçili taraflar öğesi', 'Düzenleyicili', 'Özel katmanda', 'İstihbaratlı ikon']) assert.ok(titles.includes(t), `${label}: ${t} gelir`);
      assert.equal(doc.items.find((x) => x.id === ids.publicList).visibility.mode, 'public', 'K-1: kip korunur, liste bosalir');
      assert.equal(doc.items.find((x) => x.id === ids.custom).visibility.mode, 'admin');
      assert.equal(doc.countries.LB.visibility.mode, 'admin');
      assert.equal(doc.countries.SY.visibility.mode, 'public');
      assert.equal(doc.layers.find((l) => l.name === 'Özel katman').visibility.mode, 'admin');
      assert.equal(doc.prepared[0].visibility.mode, 'admin');
      assert.deepEqual(doc.factions.map((f) => f.name).sort(), ['Ordu Sedir', 'Ordu Çınar']);
      assert.deepEqual(doc.items.find((x) => x.id === ids.intel).forces.map((x) => x.count), [500]);
    }
    assert.equal(fromRound.data.source.round, ROUND, 'tur adi yalniz Kriz Masasinin dosyasinda');
    assert.ok(!now.text.includes(ROUND), 'tur secilmeyince tur adi yok');
  });
});

test('gizlilik: sablondan kurulan komitede yeni delege eski gizli hicbir seyi gormez; gordugu kume kaynaktakinin alt kumesi', async () => {
  await withServer({ limits: { createPerHour: 100 } }, async (api) => {
    const { created, sid, D3, ids } = await setup(api);
    await bariyer(D3);
    const srcSeen = visibleItemIds(D3);
    assert.ok(srcSeen.has(ids.plain) && srcSeen.has(ids.publicList), 'kaynakta acik ogeler gorunur');
    for (const k of ['custom', 'editors', 'inherit', 'intel']) assert.ok(!srcSeen.has(ids[k]), `kaynakta ${k} gizli`);
    for (const q of ['', '?dates=1']) {
      const doc = (await api.http('GET', `/api/sessions/${sid}/template${q}`, undefined, { token: created.token })).data;
      const made = await api.http('POST', '/api/sessions/import', { project: doc, template: { name: 'Yeni yıl', adminUsername: 'yeni_masa', adminPassword: 'yeni-sifre-17' } });
      assert.equal(made.status, 201, made.text);
      const N = await api.connect(made.data.token);
      // yeni komitede eski kaynak delegesi (d1) ve grubu yok; yeni delege, gruplu ve grupsuz
      const grp = (await N.opOk('group:create', { group: { name: 'Yeni blok' } })).group;
      await N.opOk('profile:create', { username: 'yeni_delege', password: 'pw-yeni', role: 'delegate', groupIds: [grp.id], canEdit: true });
      await N.opOk('profile:create', { username: 'yeni_basin', password: 'pw-basin', role: 'observer' });
      for (const u of ['yeni_delege', 'yeni_basin']) {
        const tok = (await api.http('POST', '/api/login', { code: made.data.code, username: u, password: u === 'yeni_delege' ? 'pw-yeni' : 'pw-basin' })).data.token;
        const C = await api.connect(tok);
        await bariyer(C);
        const seen = visibleItemIds(C);
        for (const id of seen) assert.ok(srcSeen.has(id), `${u}: ${id} kaynakta listesiz delegeye de acikti`);
        assert.ok(seen.has(ids.plain) && seen.has(ids.publicList), `${u}: acik ogeler yerinde`);
        for (const k of ['custom', 'editors', 'inherit', 'intel', 'drawn']) assert.ok(!seen.has(ids[k]), `${u}: ${k} gorunmez`);
        const st = C.state();
        const text = JSON.stringify(st);
        for (const v of ['Lübnan değişikliği', 'Hazır gizli paket', 'Kuzey görünümü', 'Ordu Çınar', 'Özel katman', BULLETIN]) assert.ok(!text.includes(v), `${u}: ${v}`);
        assert.ok(text.includes('Suriye açık'), `${u}: acik ulke degisikligi gorunur`);
      }
      const s = api.srv.db.get(made.data.sessionId);
      assert.equal(s.items.find((x) => x.id === ids.custom).visibility.mode, 'admin', '"Secili taraflar" -> "Sadece Kriz Masasi"');
      assert.deepEqual(s.prepared.map((p) => p.visibility.mode), ['admin']);
      assert.equal(s.bulletins, undefined);
      assert.equal(s.snapshots.length, 0);
    }
  });
});

test('gizlilik: elle kirletilmis sablon (profil, sifre ozeti, bulten, gunluk, tur, jeton, intel, editors, custom liste) temiz komite kurar', async () => {
  await withServer({ limits: { createPerHour: 100 } }, async (api) => {
    const { created, sid, d1, group } = await setup(api);
    const doc = (await api.http('GET', `/api/sessions/${sid}/template`, undefined, { token: created.token })).data;
    const src = api.srv.db.get(sid);
    const dirty = {
      ...doc,
      id: 's_kirli00001', code: 'KIRLI1', intelSalt: 'kirli-tuz', rev: 99, createdBy: d1.id,
      profiles: src.profiles, groups: src.groups, tokens: src.tokens, log: src.log, bulletins: src.bulletins,
      snapshots: [{ id: 'n_kirli00001', name: 'Kirli tur', by: d1.id, data: { items: [], layers: [] } }], battles: [{ id: 'bt_kirli0001' }],
      timer: { endsAt: Date.now() + 60000 },
      items: doc.items.map((x) => ({ ...x, createdBy: d1.id, editors: [d1.id], visibility: { mode: 'custom', allowedProfiles: [d1.id], allowedGroups: [group.id] },
        ...(x.type === 'marker' ? { intel: { profiles: [d1.id], groups: [] } } : {}) })),
      layers: doc.layers.map((l) => ({ ...l, visibility: { mode: 'public', allowedProfiles: [d1.id], allowedGroups: [group.id] } })),
      factions: doc.factions.map((f) => ({ ...f, parties: { profiles: [d1.id], groups: [] }, held: [{ factionId: doc.factions[0].id, count: 3 }] })),
      prepared: (doc.prepared || []).map((p) => ({ ...p, visibility: { allowedProfiles: [d1.id] }, media: [{ id: 'm_kirli00001', mime: 'image/png', bytes: 1, name: 'a.png', w: 1, h: 1 }] })),
    };
    const made = await api.http('POST', '/api/sessions/import', { project: dirty, template: { name: 'Temiz', adminUsername: 'temiz_masa', adminPassword: 'temiz-sifre-17' } });
    assert.equal(made.status, 201, made.text);
    const s = api.srv.db.get(made.data.sessionId);
    assert.notEqual(s.id, 's_kirli00001');
    assert.notEqual(s.code, 'KIRLI1');
    assert.notEqual(s.intelSalt, 'kirli-tuz');
    assert.deepEqual(s.profiles.map((p) => p.username), ['temiz_masa']);
    assert.deepEqual(s.groups, []);
    assert.equal(s.tokens.length, 1);
    assert.deepEqual(s.log.map((e) => e.action), ['session:create']);
    assert.equal(s.bulletins, undefined);
    assert.deepEqual(s.snapshots, []);
    assert.deepEqual(s.battles, []);
    assert.equal(s.timer, undefined);
    const text = JSON.stringify({ ...s, profiles: [], tokens: [], log: [] });
    for (const v of [...forbiddenValues(api, sid), 'Kirli tur', 'm_kirli00001', 'kirli-tuz', 'bt_kirli0001']) assert.ok(!text.includes(v), `yasak deger ${v}`);
    for (const it of s.items) {
      assert.equal(it.visibility.mode, 'admin');
      assert.deepEqual(it.editors, []);
      assert.equal(it.createdBy, '');
      assert.equal('intel' in it, false);
    }
    for (const l of s.layers) assert.deepEqual([l.visibility.mode, l.visibility.allowedProfiles, l.visibility.allowedGroups], ['public', [], []]);
    for (const f of s.factions) assert.equal('parties' in f || 'held' in f, false);
    for (const p of s.prepared || []) { assert.equal(p.visibility.mode, 'admin'); assert.equal('media' in p, false); }
  });
});
