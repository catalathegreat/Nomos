// Gelistirme plani (docs/GELISTIRME-PLANI.md) kabuk maddeleri: 7 (taraf gozuyle bak cercevesi ve buyuk donus dugmesi),
// 8 (taraf eklenince giris karti), 10 (kisayol listesi), 12 (baslangic kartinda istege bagli savas adimi), 13 (uzaktan
// vur penceresinde vuran secilmeden soluk hedef listesi), 14 (kayit durumunda 10 MB uyarisi). Rapor: docs/build/plan-kabuk.md.
// Kurgusal Model BM kriz haritasi oyunu; savas mekanigi oyun dengesidir.
// Sunucu testleri os.tmpdir() altinda gecici veri klasoruyle 127.0.0.1'de acilir; kullanicinin data/ klasorune dokunulmaz.
// Arayuz davranisi tarayicida olculdu (rapor); burada kaynak sozlesmeleri sinanir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { io as ioc } from 'socket.io-client';
import { startServer } from '../../server/index.js';
import { createDb, setSavedBytes } from '../../server/db.js';
import { applyOp, newSessionData, makeProfile, SESSION_WARN_BYTES } from '../../server/ops.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-plankabuk-'));
const PASS = 'gizli123';

async function withServer(fn) {
  const dataDir = tmpDir();
  const srv = await startServer({ port: 0, host: '127.0.0.1', quiet: true, backupIntervalMs: 0, dataDir });
  const base = `http://127.0.0.1:${srv.port}`;
  const socks = [];
  const http = async (method, url, body) => {
    const res = await fetch(base + url, {
      method, headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, data: await res.json().catch(() => null) };
  };
  const connect = (token) => new Promise((resolve, reject) => {
    const sock = ioc(base, { auth: { token }, query: { zt: token }, transports: ['websocket'], reconnection: false, forceNew: true });
    const c = { sock, states: [], patches: [] };
    sock.on('state', (st) => c.states.push(st));
    sock.on('patch', (p) => c.patches.push(p));
    c.op = (kind, payload = {}) => new Promise((r) => sock.emit('op', { kind, ...payload }, r));
    sock.once('state', () => resolve(c));
    sock.once('connect_error', reject);
    socks.push(sock);
  });
  try {
    await fn({ dataDir, http, connect });
  } finally {
    for (const s of socks) s.disconnect();
    await srv.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

// Sonuc beklenir (sabit bekleme yok): kosul tutana kadar kisa araliklarla yoklar
async function until(cond, ms = 4000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await cond();
    if (v) return v;
    if (Date.now() > end) throw new Error('kosul zamaninda tutmadi');
    await new Promise((r) => setTimeout(r, 25));
  }
}

// ---------------------------------------------------------------- 14: dosya boyutu (sunucu)

test('plan-14: db yazilan bayt sayisini sayilamaz ozellik olarak tutar; dosyaya yazilmaz, acilista dosyadan okunur', async () => {
  const dir = tmpDir();
  try {
    const db = createDb(dir);
    db.load();
    const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: 'x' });
    const s = db.add(newSessionData({ name: 'Boyut', admin }));
    await db.flush();
    const file = path.join(dir, 'sessions', `${s.id}.json`);
    const size = fs.statSync(file).size;
    assert.ok(size > 0);
    assert.equal(s.savedBytes, size, 'yazimdan sonra bayt sayisi dosyayla ayni');
    assert.equal(Object.keys(s).includes('savedBytes'), false, 'sayilamaz');
    assert.equal(JSON.stringify(s).includes('savedBytes'), false);
    assert.equal(fs.readFileSync(file, 'utf8').includes('savedBytes'), false, 'dosyaya yazilmaz');
    assert.equal({ ...s }.savedBytes, undefined, 'kopyaya (delege durumu, kriz turu) gecmez');

    // degisiklikten sonra yeniden yazim: boyut buyur
    applyOp(s, admin, { kind: 'layer:create', layer: { name: 'x'.repeat(100) } });
    db.save(s.id);
    await db.flush();
    assert.equal(s.savedBytes, fs.statSync(file).size);
    assert.ok(s.savedBytes > size);

    // ikinci acilis (ayni klasor): bayt sayisi dosyanin boyutundan
    const db2 = createDb(dir);
    db2.load();
    assert.equal(db2.get(s.id).savedBytes, fs.statSync(file).size);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('plan-14: session:info salt okunur, yalniz Kriz Masasi; esik 10 MB', () => {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: 'x' });
  const del = makeProfile({ username: 'delege', displayName: 'Delege', role: 'delegate', passHash: 'x' });
  const obs = makeProfile({ username: 'gozcu', displayName: 'Gözlemci', role: 'observer', passHash: 'x' });
  const s = newSessionData({ name: 'Eşik', admin });
  s.profiles.push(del, obs);
  const rev = s.rev;
  const logLen = s.log.length;

  let r = applyOp(s, admin, { kind: 'session:info' });
  assert.equal(r.readOnly, true);
  assert.equal(s.rev, rev, 'rev artmaz');
  assert.equal(s.log.length, logLen, 'gunluge yazilmaz');
  assert.deepEqual(r.data.info, { savedAt: s.savedAt || 0, savedBytes: 0, warnBytes: SESSION_WARN_BYTES, warn: false });
  assert.equal(SESSION_WARN_BYTES, 10 * 1024 * 1024);

  setSavedBytes(s, SESSION_WARN_BYTES);
  assert.equal(applyOp(s, admin, { kind: 'session:info' }).data.info.warn, false, 'tam 10 MB uyari degil');
  setSavedBytes(s, SESSION_WARN_BYTES + 1);
  r = applyOp(s, admin, { kind: 'session:info' });
  assert.equal(r.data.info.warn, true);
  assert.equal(r.data.info.savedBytes, SESSION_WARN_BYTES + 1);

  assert.throws(() => applyOp(s, del, { kind: 'session:info' }), /admin|Kriz/);
  assert.throws(() => applyOp(s, obs, { kind: 'session:info' }));
});

test('plan-14: canli sunucu Kriz Masasina dosya boyutunu bildirir; delegeye ne op ne durumla gider', async () => {
  await withServer(async ({ dataDir, http, connect }) => {
    const made = await http('POST', '/api/sessions', { name: 'Kabuk', adminUsername: 'masa', adminPassword: PASS });
    assert.equal(made.status, 201, JSON.stringify(made.data));
    const A = await connect(made.data.token);
    assert.equal((await A.op('profile:create', { username: 'delege', password: PASS, displayName: 'Delege', role: 'delegate' })).ok, true);
    const file = path.join(dataDir, 'sessions', `${made.data.sessionId}.json`);
    // profil eklendikten sonraki yazim bitince sorulan boyut dosyayla ayni olmali
    const info = await until(async () => {
      const r = await A.op('session:info');
      assert.equal(r.ok, true, r.error);
      const i = r.data.info;
      let size = -1;
      try { size = fs.statSync(file).size; } catch { /* henuz yok */ }
      return i.savedBytes > 0 && i.savedBytes === size && fs.readFileSync(file, 'utf8').includes('"delege"') ? i : null;
    });
    assert.equal(info.warn, false);
    assert.equal(info.warnBytes, 10 * 1024 * 1024);
    assert.ok(info.savedAt > 0);
    // Kriz Masasinin tam durumunda ve kayit yamasinda alan yok (yalniz op ile sorulur)
    assert.equal(JSON.stringify(A.states).includes('savedBytes'), false);
    assert.equal(JSON.stringify(A.patches).includes('savedBytes'), false);

    const login = await http('POST', '/api/login', { code: made.data.code, username: 'delege', password: PASS });
    assert.equal(login.status, 200);
    const D = await connect(login.data.token);
    const denied = await D.op('session:info');
    assert.equal(denied.ok, false, 'delege soramaz');
    assert.equal(JSON.stringify(denied).includes('savedBytes'), false);
    // delegenin durumunda ne savedBytes ne savedAt
    assert.equal(JSON.stringify(D.states).includes('savedBytes'), false);
    assert.equal(D.states[0].session.savedAt, undefined);
    assert.equal(fs.readFileSync(file, 'utf8').includes('savedBytes'), false);
  });
});

// ---------------------------------------------------------------- 14: istemci

test('plan-14: kayit durumu boyutu session:info ile sorar, esigi sunucudan alir, uyariyi Kaydedildi yaninda gosterir', () => {
  const main = read('public/js/main-topbar.js');
  assert.match(main, /op\('session:info'/);
  assert.match(main, /info\.warnBytes/);
  assert.match(main, /sizeState\.warn && store\.isAdmin\(\)/, 'uyari yalniz Kriz Masasinda');
  assert.match(main, /span\.save-size/);
  assert.match(main, /SIZE_POLL_MS = 20000/, 'her kayitta degil, en cok 20 sn de bir');
  // tooltip ve ayrinti iki dilli
  assert.match(main, /t\('Oturum dosyası \{size\} oldu/);
  assert.match(main, /'The session file is now \{size\}/);
  const css = read('public/css/base.css');
  assert.match(css, /\.save-size-text \{ display: none; \}/, 'telefonda yalniz ucgen');
});

// ---------------------------------------------------------------- 7: taraf gozuyle bak

test('plan-7: taraf gozuyle bak bandinda buyuk donus dugmesi ve haritanin cevresinde notr cerceve', () => {
  const main = read('public/js/main-topbar.js');
  assert.match(main, /button\.btn\.viewas-back/);
  assert.match(main, /t\('Kendi görünümüme dön', 'Back to my view'\)/);
  const css = read('public/css/base.css');
  assert.match(css, /body\.viewing-as #map-wrap::after \{[^}]*border: 5px solid var\(--viewas-edge\)/);
  assert.match(css, /pointer-events: none/);
  // renk anlam tasimaz: bant ve cerceve iki temada da notr (metin rengiyle ayni), uyari sarisi degil
  const dark = css.match(/--viewas-edge: (#[0-9a-f]{6});/g);
  assert.equal(dark.length, 2, 'iki temada da tanimli');
  assert.match(css, /:root \{[\s\S]*--text: #e6ebf5;[\s\S]*--viewas-edge: #e6ebf5;/);
  assert.match(css, /:root\[data-theme="light"\] \{[\s\S]*--text: #0f172a;[\s\S]*--viewas-edge: #0f172a;/);
  const banner = css.match(/#viewas-banner \{[^}]*\}/)[0];
  assert.doesNotMatch(banner, /amber|banner-bg/);
  const btn = css.match(/\.btn\.viewas-back \{[^}]*\}/)[0];
  assert.match(btn, /height: 40px/, 'dokunma alani en az 40 px');
});

// ---------------------------------------------------------------- 8: giris karti

test('plan-8: taraf eklenince giris karti hemen acilir; yazdirilabilir ve kopyalanabilir', () => {
  const src = read('public/js/panels/profiles.js');
  assert.match(src, /export async function openPartyCard\(/);
  assert.match(src, /if \(result && result\.added\) await openPartyCard\(result\.added, result\.password, \{ isNew: true \}\)/);
  const card = src.slice(src.indexOf('export async function openPartyCard('));
  const body = card.slice(0, card.indexOf('\n}\n'));
  assert.match(body, /printCreds\(rows, url\)/);
  assert.match(body, /credsText\(rows, url\)/);
  assert.match(body, /t\('Yazdır', 'Print'\)/);
  assert.match(body, /sayfa yenilenince kaybolur/);
  // eski "menuden yazdirabilirsiniz" bildirimi kalkti
  assert.doesNotMatch(src, /menüsünden yazdırabilirsiniz/);
  // baska tarafin sifresi degisince de kart (kendi sifresinde oturum kapanir, kart yok)
  assert.match(src, /return self \? true : \{ changed: true, pw \}/);
});

// ---------------------------------------------------------------- 10: kisayol listesi

test('plan-10: kisayol listesi draw.js shortcutList ile; "?" tusu ve hesap menusu acar', () => {
  const main = read('public/js/main-account.js'); // v19: kisayol listesi main-account.js, kurulum cagrisi main-app.js
  assert.match(main, /import\('\.\/draw\.js'\)/);
  assert.match(main, /m\.shortcutList\(\)/);
  assert.match(main, /e\.key !== '\?'/);
  assert.match(main, /isTypingTarget\(e\.target\)/, 'metin kutusunda yazarken acilmaz');
  assert.match(main, /label: t\('Klavye kısayolları', 'Keyboard shortcuts'\)[^\n]*hint: '\?'/);
  assert.match(read('public/js/main-app.js'), /installShortcutKey\(\);/);
  // draw.js dokunulmadi, listesi iki dilli ve seviye etiketli
  const draw = read('public/js/draw.js');
  assert.match(draw, /export function shortcutList\(\)/);
});

// ---------------------------------------------------------------- 13: uzaktan vur

test('plan-13: uzaktan vur penceresinde vuran secilmeden hedefler soluk ve aciklamali', () => {
  const src = read('public/js/battle.js');
  assert.match(src, /const waiting = !st\.a\.size;/);
  assert.match(src, /el\('p\.bat-wait'/);
  assert.match(src, /targetRow\(st, it, plan, waiting\)/);
  assert.match(src, /label\.check\.bat-item\$\{dim \? '\.bat-dim' : ''\}/);
  // vuran secilince kendi faction'i hedef listesinden cikar (mevcut kural yerinde)
  assert.match(src, /canFight\(it\) && !mine\.includes\(it\.factionId\)/);
  const css = read('public/css/war.css');
  assert.match(css, /\.bat-item\.bat-dim \{ opacity: 0\.55; \}/);
});
