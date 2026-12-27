// Nomos: kurgusal Model BM kriz haritasi. SPEC-v17 A: sablon uclari GERCEK sunucuda (os.tmpdir() altinda gecici
// veri klasoru, 127.0.0.1 port 0). Zararsiz bir egitim ve oyun yazilimi.
// GET /sessions/:id/template: yetki (401, 403, rol denetimi tur kimliginden ve yuvadan once), tur kaynagi (400, 404,
// dosyasi silinmis tur, eski bicimli tur), /export ile ortak yuva (503, hata sonrasi birakilir), no-store/attachment,
// kaynak komite degismez. POST /sessions/import sablon dali: form hatalari iki dilli, ad dosyadan, 201 + jeton,
// kurulum anahtari, saatlik sinir, bayt butcesi ve boyut siniri sablona da isler, tam proje dosyasi bugunku gibi.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { io as ioc } from 'socket.io-client';
import { registerHooks } from 'node:module';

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
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-v17-sablon-'));
const PW = 'sablon-sifre-17';
const remote = { 'X-Forwarded-For': '203.0.113.9' };
const bilingual = (d) => !!(d && typeof d.error === 'string' && d.error && typeof d.errorEn === 'string' && d.errorEn && d.error !== d.errorEn);
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

async function withServer(opts, fn) {
  const dataDir = tmp();
  const srv = await startServer({ port: 0, host: '127.0.0.1', quiet: true, backupIntervalMs: 0, mediaSweepMs: 0, ...opts, dataDir });
  const base = `http://127.0.0.1:${srv.port}`;
  const socks = [];
  const api = {
    base, srv, dataDir,
    async http(method, url, body, { token, headers = {} } = {}) {
      const h = { Accept: 'application/json', ...headers };
      if (body !== undefined) h['Content-Type'] = 'application/json';
      if (token) h.Authorization = `Bearer ${token}`;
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

const newSession = (api, name, headers = {}) => api.http('POST', '/api/sessions', { name, adminUsername: 'masa', adminPassword: PW }, { headers });

async function setup(api) {
  const created = (await newSession(api, 'Kaynak')).data;
  const sid = created.sessionId;
  const A = await api.connect(created.token);
  await A.opOk('profile:create', { username: 'lubnan', password: 'pw-lubnan', role: 'delegate' });
  await A.opOk('profile:create', { username: 'basin', password: 'pw-basin', role: 'observer' });
  const login = async (u) => (await api.http('POST', '/api/login', { code: created.code, username: u, password: `pw-${u}` })).data.token;
  const layer = (await A.opOk('layer:create', { layer: { name: 'Açık katman', visibility: { mode: 'public' } } })).layer;
  const item = (await A.opOk('item:create', { item: { type: 'marker', layerId: layer.id, title: 'Birinci başlık', geometry: { type: 'Point', coordinates: [35.5, 33.8] } } })).item;
  return { created, sid, A, layer, item, tD: await login('lubnan'), tO: await login('basin') };
}

const tplUrl = (sid, q = '') => `/api/sessions/${sid}/template${q}`;
const form = (over = {}) => ({ name: 'Yeni Komite', adminUsername: 'yeni_masa', adminPassword: 'yeni-sifre-17', adminDisplayName: 'Masa', ...over });

// Okumayan istemci (dogrulama-sunucu O-2 kalibi): /export yuvasini tutar
function stalledExport(base, sid, token) {
  const { port } = new URL(base);
  const sock = net.connect(Number(port), '127.0.0.1');
  let firstChunk = null;
  const first = new Promise((resolve) => { firstChunk = resolve; });
  let paused = false;
  sock.on('data', () => { firstChunk(); if (!paused) { paused = true; sock.pause(); } });
  sock.on('error', () => {});
  const closed = new Promise((resolve) => sock.once('close', resolve));
  sock.write(`GET /api/sessions/${sid}/export HTTP/1.1\r\nHost: 127.0.0.1\r\nAuthorization: Bearer ${token}\r\nConnection: close\r\n\r\n`);
  return { sock, first, closed };
}
function bloat(srv, sid) {
  const s = srv.db.get(sid);
  const blob = 'z'.repeat(2 * 1024 * 1024);
  for (let i = 0; i < 16; i++) {
    s.snapshots.push({ id: `n_buyuk${String(i).padStart(5, '0')}`, name: `Tur ${i}`, nameEn: '', createdAt: i + 1, by: '', data: { items: [], layers: [], notes: blob } });
  }
}

// ================================================================ indirme ucu

test('indirme: jetonsuz 401, delege ve gozlemci 403 (her tur kimliginde ayni), baska komitenin Kriz Masasi 403, iki dilli', async () => {
  await withServer({}, async (api) => {
    const { created, sid, tD, tO } = await setup(api);
    const other = (await newSession(api, 'Baska')).data;
    const none = await api.http('GET', tplUrl(sid));
    assert.equal(none.status, 401);
    assert.ok(bilingual(none.data));
    for (const token of [tD, tO]) {
      const ref = await api.http('GET', tplUrl(sid), undefined, { token });
      assert.equal(ref.status, 403);
      assert.ok(bilingual(ref.data));
      assert.equal(ref.data.error, 'Şablon dosyasını yalnız bu oturumun Kriz Masası indirebilir');
      for (const q of ['?round=bozuk!!', '?round=n_yokyokyok1', '?round=n_yokyokyok1&dates=1']) {
        const r = await api.http('GET', tplUrl(sid, q), undefined, { token });
        assert.equal(r.status, 403, `${q}: rol denetimi tur kimliginden once`);
        assert.equal(r.text, ref.text, 'ayni govde');
      }
    }
    const cross = await api.http('GET', tplUrl(sid), undefined, { token: other.token });
    assert.equal(cross.status, 403);
    const crossBad = await api.http('GET', tplUrl('s_yokyokyok1'), undefined, { token: created.token });
    assert.equal(crossBad.status, 403, 'yanlis komite kimligi de 403');
    const ok = await api.http('GET', tplUrl(sid), undefined, { token: created.token });
    assert.equal(ok.status, 200);
    assert.equal(ok.headers.get('cache-control'), 'no-store');
    assert.match(ok.headers.get('content-disposition'), /^attachment/);
    assert.match(ok.headers.get('content-type'), /application\/json/);
    assert.equal(ok.data.version, 2);
    assert.equal(ok.data.template, true);
    assert.equal(ok.data.format, 'zorby-map-project');
    assert.equal('profiles' in ok.data, false);
  });
});

test('indirme: tur kaynagi; gecersiz kimlik 400, yok 404, dosyasi silinmis 404, eski bicimli tur okunur ve eksik listeler bugunden', async () => {
  await withServer({}, async (api) => {
    const { created, sid, A, item } = await setup(api);
    const token = created.token;
    const f = (await A.opOk('faction:create', { faction: { name: 'Ordu A' } })).faction;
    const round = (await A.opOk('snapshot:create', { name: 'Tur 1 sonu', nameEn: 'Round 1 end' })).snapshot;
    await A.opOk('item:update', { id: item.id, patch: { title: 'Sonraki başlık' } });
    await A.opOk('session:update', { patch: { settings: { gameDate: '2026-05-05' } } });
    const now = await api.http('GET', tplUrl(sid), undefined, { token });
    assert.equal(now.data.items[0].title, 'Sonraki başlık');
    assert.equal(now.data.source.round, null);
    assert.equal('gameDate' in now.data.settings, false, 'tarih varsayilan kapali');
    const fromRound = await api.http('GET', tplUrl(sid, `?round=${round.id}&dates=1`), undefined, { token });
    assert.equal(fromRound.status, 200, fromRound.text);
    assert.equal(fromRound.data.items[0].title, 'Birinci başlık', 'tur icerigi');
    assert.equal(fromRound.data.source.round, 'Tur 1 sonu');
    assert.equal('gameDate' in fromRound.data.settings, false, 'turda tarih yoktu (null): tarih gelmez');
    const dated = await api.http('GET', tplUrl(sid, '?dates=1'), undefined, { token });
    assert.equal(dated.data.settings.gameDate, '2026-05-05');
    const bad = await api.http('GET', tplUrl(sid, '?round=bozuk!!'), undefined, { token });
    assert.equal(bad.status, 400);
    assert.ok(bilingual(bad.data));
    const none = await api.http('GET', tplUrl(sid, '?round=n_yokyokyok1'), undefined, { token });
    assert.equal(none.status, 404);
    assert.equal(none.data.error, 'Bu kayıt noktası bulunamadı');
    // eski bicimli tur (icerik baslikta, faction ve palet yok): eksik listeler bugunku halden
    const s = api.srv.db.get(sid);
    s.snapshots.push({ id: 'n_eskibicim1', name: 'Eski tur', nameEn: '', createdAt: 5, by: s.profiles[0].id,
      data: { layers: s.layers, items: [{ ...s.items[0], title: 'Eski başlık', factionId: f.id }], countries: {} } });
    const old = await api.http('GET', tplUrl(sid, '?round=n_eskibicim1'), undefined, { token });
    assert.equal(old.status, 200, old.text);
    assert.equal(old.data.items[0].title, 'Eski başlık');
    assert.deepEqual(old.data.factions.map((x) => x.id), [f.id], 'faction bugunku halden');
    assert.equal(old.data.items[0].factionId, f.id);
    // dosyasi silinmis tur
    const dir = path.join(api.dataDir, 'rounds', sid);
    for (const n of fs.existsSync(dir) ? fs.readdirSync(dir) : []) fs.rmSync(path.join(dir, n), { force: true });
    const files = [];
    const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else files.push(p); } };
    walk(api.dataDir);
    for (const p of files.filter((x) => x.includes(round.id))) fs.rmSync(p, { force: true });
    const gone = await api.http('GET', tplUrl(sid, `?round=${round.id}`), undefined, { token });
    assert.equal(gone.status, 404);
    assert.equal(gone.data.error, 'Bu kayıt noktasının içeriği okunamadı');
    // hatalar yuvayi birakti
    assert.equal((await api.http('GET', `/api/sessions/${sid}/export`, undefined, { token })).status, 200);
  });
});

test('indirme: /export ile ortak yuva; /export surerken sablon 503 kendi metniyle, /export 503 bugunku metinle; delege yine 403; yuva birakilinca 200', async () => {
  await withServer({ limits: { exportIdleMs: 30000, exportParallel: 2 } }, async (api) => {
    const { created, sid, tD } = await setup(api);
    bloat(api.srv, sid);
    const slow = stalledExport(api.base, sid, created.token);
    await slow.first;
    const busy = await api.http('GET', tplUrl(sid), undefined, { token: created.token });
    assert.equal(busy.status, 503);
    assert.ok(bilingual(busy.data));
    // v17 acik nokta R1-3: yuva ortak, metin cagirana gore (sablon isteyen "proje dosyasi" metnini gormez)
    assert.equal(busy.data.error, 'Bu komiteden bir dosya şu anda hazırlanıyor; bitince yeniden deneyin.');
    assert.equal(busy.data.errorEn, 'A file from this committee is being prepared right now; try again when it finishes.');
    assert.doesNotMatch(busy.data.error, /proje dosyası/);
    assert.equal(busy.headers.get('retry-after'), '10');
    const busyExport = await api.http('GET', `/api/sessions/${sid}/export`, undefined, { token: created.token });
    assert.equal(busyExport.status, 503);
    assert.equal(busyExport.data.error, 'Bu komitenin proje dosyası şu anda hazırlanıyor. İndirme bitince yeniden deneyin.', '/export metni degismedi');
    assert.equal(busyExport.data.errorEn, "This committee's project file is being prepared right now. Try again when the download finishes.");
    const del = await api.http('GET', tplUrl(sid), undefined, { token: tD });
    assert.equal(del.status, 403, 'delege yuvanin dolu oldugunu ogrenmez');
    slow.sock.destroy();
    await slow.closed;
    let ok = null;
    for (let i = 0; i < 60 && !ok; i++) {
      const r = await api.http('GET', tplUrl(sid), undefined, { token: created.token });
      if (r.status === 200) ok = r; else await wait(50);
    }
    assert.ok(ok, 'yuva birakildi');
  });
});

test('indirme: kaynak komite degismez (rev, gunluk, guncelleme zamani, diskteki dosya); sablon ice aktarma sinirini asarsa uyari', async () => {
  await withServer({}, async (api) => {
    const { created, sid } = await setup(api);
    const s = api.srv.db.get(sid);
    // diskteki kayit bellekteki hale yetissin (kayit gecikmeli yazilir)
    const file = path.join(api.dataDir, 'sessions', `${sid}.json`);
    for (let i = 0; i < 100; i++) {
      try { if (JSON.parse(fs.readFileSync(file, 'utf8')).rev === s.rev) break; } catch { /* yaziliyor */ }
      await wait(50);
    }
    await wait(200);
    // Rev'i artirmayan degisiklikler de (giris jetonu) gecikmeli yazilir: bekleyen kayitlar once yazilir. Yuklu makinede bu kayit
    // indirme sirasinda dusuyor, yalniz savedAt'i degisen ayni dosya "kaynak degisti" sayiliyordu (v27 kapanisi)
    await api.srv.db.flush();
    const before = { rev: s.rev, log: s.log.length, updatedAt: s.updatedAt, json: JSON.stringify(s) };
    const files = [];
    const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (p.includes(sid)) files.push(p); } };
    walk(api.dataDir);
    const disk = files.map((p) => [p, fs.readFileSync(p, 'utf8')]);
    for (let i = 0; i < 3; i++) assert.equal((await api.http('GET', tplUrl(sid, '?dates=1'), undefined, { token: created.token })).status, 200);
    await wait(300);
    const after = api.srv.db.get(sid);
    assert.deepEqual({ rev: after.rev, log: after.log.length, updatedAt: after.updatedAt, json: JSON.stringify(after) }, before);
    for (const [p, txt] of disk) assert.equal(fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null, txt, p);
  });
  await withServer({ limits: { importBytes: 2048 } }, async (api) => {
    const { created, sid, A, layer } = await setup(api);
    for (let i = 0; i < 4; i++) await A.opOk('item:create', { item: { type: 'label', layerId: layer.id, title: 'x'.repeat(190), description: 'y'.repeat(400), geometry: { type: 'Point', coordinates: [i, i] } } });
    const r = await api.http('GET', tplUrl(sid), undefined, { token: created.token });
    assert.equal(r.status, 200);
    assert.match(r.data.tooLargeToImport.message, /şablon dosyası/);
    assert.match(r.data.tooLargeToImport.messageEn, /template file/);
  });
});

// ================================================================ ice aktarma (sablon dali)

async function templateOf(api) {
  const { created, sid } = await setup(api);
  return { created, sid, doc: (await api.http('GET', tplUrl(sid), undefined, { token: created.token })).data };
}

test('ice aktarma: form hatalari iki dilli; surum 2 ama template yok bugunku hata; ad dosyadan; 201 jetonla giris', async () => {
  await withServer({ limits: { createPerHour: 100 } }, async (api) => {
    const { doc, created } = await templateOf(api);
    const imp = (body) => api.http('POST', '/api/sessions/import', body);
    const noForm = await imp({ project: doc });
    assert.equal(noForm.status, 400);
    assert.ok(bilingual(noForm.data));
    assert.equal(noForm.data.error, 'Şablondan komite açmak için Kriz Masası hesabı gerekli');
    const notTpl = await imp({ project: { ...doc, template: undefined }, template: form() });
    assert.equal(notTpl.status, 400);
    assert.equal(notTpl.data.error, 'Desteklenmeyen proje sürümü: 2');
    const badUser = await imp({ project: doc, template: form({ adminUsername: 'a' }) });
    assert.equal(badUser.status, 400);
    assert.ok(bilingual(badUser.data));
    assert.match(badUser.data.error, /Kullanıcı adı/);
    const shortPw = await imp({ project: doc, template: form({ adminPassword: '1234567' }) });
    assert.equal(shortPw.status, 400);
    assert.match(shortPw.data.error, /Kriz Masası şifresi 8 ile 200/);
    assert.ok(bilingual(shortPw.data));
    const noName = await imp({ project: { ...doc, name: '', nameEn: '' }, template: form({ name: '' }) });
    assert.equal(noName.status, 400);
    assert.equal(noName.data.error, 'Komite adı gerekli');
    const fileName = await imp({ project: doc, template: form({ name: '' }) });
    assert.equal(fileName.status, 201, fileName.text);
    assert.equal(fileName.data.sessionName, 'Kaynak', 'ad dosyadan');
    const ok = await imp({ project: doc, template: form() });
    assert.equal(ok.status, 201);
    assert.equal(ok.data.kind, 'template');
    assert.equal(ok.data.sessionName, 'Yeni Komite');
    assert.equal(ok.data.profile.username, 'yeni_masa');
    assert.equal(ok.data.profile.role, 'admin');
    assert.ok(ok.data.token);
    assert.notEqual(ok.data.sessionId, created.sessionId);
    assert.notEqual(ok.data.code, created.code);
    assert.equal((await api.http('GET', '/api/auth/check', undefined, { token: ok.data.token })).status, 200);
    const s = api.srv.db.get(ok.data.sessionId);
    assert.equal(s.profiles.length, 1);
    assert.equal(s.log.length, 1);
    assert.equal(s.log[0].action, 'session:create');
    assert.equal(s.items.length, 1);
    assert.equal(s.items[0].title, 'Birinci başlık');
    // giris yapilmis: soket baglanir, Kriz Masasi durumu gelir
    const N = await api.connect(ok.data.token);
    assert.ok(N.msgs.find((m) => m.event === 'state'));
    // eski kullanici adi/sifre yeni komitede calismaz
    const oldLogin = await api.http('POST', '/api/login', { code: ok.data.code, username: 'masa', password: PW });
    assert.equal(oldLogin.status, 401);
  });
});

test('ice aktarma: tam proje dosyasi bugunku gibi (jeton yok); template nesnesiyle de tam ice aktarma (bu turda sablon olarak acma yok)', async () => {
  await withServer({ limits: { createPerHour: 100 } }, async (api) => {
    const { created, sid } = await setup(api);
    const full = (await api.http('GET', `/api/sessions/${sid}/export`, undefined, { token: created.token })).data;
    const a = await api.http('POST', '/api/sessions/import', { project: full });
    assert.equal(a.status, 201);
    assert.deepEqual(Object.keys(a.data).sort(), ['code', 'name', 'nameEn', 'sessionId']);
    const b = await api.http('POST', '/api/sessions/import', { project: full, template: form() });
    assert.equal(b.status, 201);
    assert.equal(b.data.token, undefined);
    assert.equal(api.srv.db.get(b.data.sessionId).profiles.length, 3, 'tam ice aktarma: profiller geldi');
  });
});

test('ice aktarma: kurulum anahtari, saatlik sinir (basarisiz deneme de sayilir), bayt butcesi ve boyut siniri sablona da isler', async () => {
  await withServer({ setupKey: 'ANAH-TAR-2026', limits: { createPerHour: 100 } }, async (api) => {
    const { doc } = await templateOf(api);
    const no = await api.http('POST', '/api/sessions/import', { project: doc, template: form() }, { headers: remote });
    assert.equal(no.status, 403);
    assert.ok(bilingual(no.data));
    const yes = await api.http('POST', '/api/sessions/import', { project: doc, template: form() }, { headers: { ...remote, 'X-Nomos-Setup-Key': 'ANAH-TAR-2026' } });
    assert.equal(yes.status, 201, yes.text);
    assert.ok(yes.data.token);
  });
  await withServer({ limits: { createPerHour: 3 } }, async (api) => {
    const { doc } = await templateOf(api); // POST /sessions bir hak
    assert.equal((await api.http('POST', '/api/sessions/import', { project: doc, template: form({ adminPassword: 'kisa' }) })).status, 400);
    assert.equal((await api.http('POST', '/api/sessions/import', { project: doc, template: form() })).status, 201);
    const blocked = await api.http('POST', '/api/sessions/import', { project: doc, template: form() });
    assert.equal(blocked.status, 429);
    assert.ok(bilingual(blocked.data));
  });
  await withServer({ limits: { createPerHour: 100, importIpBytesPerHour: 6000 } }, async (api) => {
    const { doc } = await templateOf(api);
    const body = { project: doc, template: form() };
    let last = null;
    for (let i = 0; i < 6; i++) { last = await api.http('POST', '/api/sessions/import', body); if (last.status === 429) break; }
    assert.equal(last.status, 429, 'bayt butcesi doldu');
    assert.match(last.data.error, /içe aktarma hakkı doldu/);
  });
  await withServer({ limits: { createPerHour: 100, importBytes: 1500 } }, async (api) => {
    const { doc } = await templateOf(api);
    const big = await api.http('POST', '/api/sessions/import', { project: { ...doc, layers: [...doc.layers, { id: 'l_dolgu00001', name: 'd'.repeat(2000) }] }, template: form() });
    assert.equal(big.status, 413);
  });
});
