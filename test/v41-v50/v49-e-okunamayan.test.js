// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). v49 kol E, T-3: o an okunamayan (baska programin kilitledigi) komite
// dosyasi bozuk sayilmaz, hicbir dosyaya dokunulmaz, arka planda yeniden denenir; giris ekrani nedenini iki dilde soyler.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createDb, BACKUP_WAIT_TRIES } from '../../server/db.js';
import { acquireDataLock } from '../../server/lock.js';
import { ac, bagla, bekle, giris, kadar, komite, op, rest, tmp } from '../yardimcilar/v49-e-ortak.js';

const err = (code) => Object.assign(new Error(`${code} benzetimi`), { code });
const oturumlar = (dir) => path.join(dir, 'sessions');
const dosya = (dir, id) => path.join(oturumlar(dir), `${id}.json`);
const kenarda = (dir) => fs.readdirSync(oturumlar(dir)).filter((n) => n.includes('.bozuk-'));
const HIZLI = { unreadRetryMs: [30] };
const sessiz = (t) => { const w = [console.warn, console.error, console.log]; const out = []; console.warn = console.error = console.log = (...a) => out.push(a.join(' ')); t.after(() => { [console.warn, console.error, console.log] = w; }); return out; };

// Iki katmanli komite: "ilk" yedekte var, "sonra" yalniz komite dosyasinda. Doner: { dir, k, baytlar }
async function kur(t, { yedek = true } = {}) {
  const dir = tmp(t);
  const a = await ac(t, dir);
  const k = await komite(a.base);
  const m = await bagla(t, a.base, k.token);
  await op(m, 'layer:create', { layer: { name: 'ilk' } });
  if (yedek) await a.srv.backups.runOnce();
  a.srv.backups.runOnce = async () => 0; // kapanis yedegi "sonra"yi da almasin
  await op(m, 'layer:create', { layer: { name: 'sonra' } });
  m.s.close();
  await a.srv.close();
  return { dir, k, baytlar: fs.readFileSync(dosya(dir, k.sessionId)) };
}
// Windows'ta gercek kilit: baska surec dosyayi paylasmadan acar. Doner: birakma islevi
async function kilitle(t, file, paylas = 'None') {
  const p = spawn('powershell.exe', ['-NoProfile', '-Command', `$s=[IO.File]::Open('${file.replaceAll("'", "''")}','Open','Read','${paylas}'); Write-Output hazir; [Console]::In.ReadLine() | Out-Null; $s.Close()`]);
  const bitti = new Promise((r) => p.on('exit', r));
  t.after(() => { p.stdin.end(); return bitti; });
  await new Promise((r) => p.stdout.on('data', (b) => { if (/hazir/.test(b)) r(); }));
  return () => { p.stdin.end('\n'); return bitti; };
}

test('acilista okunamayan komite: dosya yerinde, giris 423 ve neden iki dilde; kilit kalkinca kendiliginden acilir', async (t) => {
  const { dir, k, baytlar } = await kur(t);
  const out = sessiz(t);
  let kilitli = true;
  const a = await ac(t, dir, { dbOptions: { ...HIZLI, faults: { sessionRead: () => { if (kilitli) throw err('EBUSY'); } } } });
  const g = await giris(a.base, k.code);
  assert.equal(g.status, 423);
  assert.match(g.j.error, /şu an okunamıyor; şifreniz yanlış değil/);
  assert.match(g.j.errorEn, /cannot be read right now; your password is not wrong/);
  assert.equal((await rest(a.base, `/api/lookup?code=${k.code}`)).status, 423, 'giris ekranindaki "kaldiginiz yerden" karti 404 alip silinmesin');
  assert.deepEqual([Object.keys(g.j), /Deneme|s_[a-z0-9]|EBUSY|sessions/.test(g.text)], [['error', 'errorEn'], false], 'komite adi, kimligi, dosya yolu ve hata kodu disari cikmaz');
  assert.equal((await rest(a.base, '/api/lookup?code=YOKYOK22')).status, 404, 'baska kod eskisi gibi');
  assert.equal((await giris(a.base, 'YOKYOK22')).status, 401);
  assert.equal((await rest(a.base, '/api/auth/check', { token: k.token })).status, 423, 'acik sayfa girisini silmesin');
  // ayni kod ya da kimlikle yeni komite acilmaz
  const yeni = await komite(a.base, 'Yeni');
  assert.notEqual(yeni.sessionId, k.sessionId);
  assert.notEqual(yeni.code, k.code);
  assert.equal(a.srv.db.count(), 2, 'komite sayimda');
  await a.srv.db.flush();
  await bekle(150); // birkac arka plan denemesi
  assert.deepEqual(fs.readFileSync(dosya(dir, k.sessionId)), baytlar, 'dosyaya yazilmadi');
  assert.deepEqual(kenarda(dir), []);
  assert.equal(out.filter((l) => l.includes(`[db] ${k.sessionId}`) && l.includes('okunamıyor')).length, 1, 'pencereye tek satir');
  kilitli = false;
  await kadar(() => a.srv.db.unreadCount() === 0);
  const ok = await giris(a.base, k.code);
  assert.equal(ok.status, 200);
  const m = await bagla(t, a.base, ok.j.token);
  assert.deepEqual(m.state.layers.map((l) => l.name), ['ilk', 'sonra'], 'yedekten sonraki katman duruyor');
  assert.equal((await op(m, 'history:undo')).ok, true, 'Ctrl+Z gecmisi duruyor');
  assert.equal((await rest(a.base, '/api/auth/check', { token: k.token })).status, 200, 'eski giris gecerli');
  assert.equal((await rest(a.base, '/api/auth/check', { token: 'x'.repeat(43) })).status, 401);
});

test('okunamazken kapanan sunucu dosyaya dokunmaz', async (t) => {
  const { dir, k, baytlar } = await kur(t);
  sessiz(t);
  const a = await ac(t, dir, { dbOptions: { ...HIZLI, faults: { sessionRead: () => { throw err('EPERM'); } } } });
  assert.deepEqual(await a.srv.close(), { unsaved: 0 });
  assert.deepEqual(fs.readFileSync(dosya(dir, k.sessionId)), baytlar);
  assert.deepEqual(kenarda(dir), []);
  assert.equal(fs.readdirSync(path.join(dir, 'history')).length, 1, 'geri alma gecmisi sahipsiz sayilip silinmedi');
});

test('yedegi olmayan okunamayan komite: kod bilinmez, ileti genel; kodu bu arada baskasinin olduysa ikisi de acilir', async (t) => {
  const { dir, k } = await kur(t, { yedek: false });
  fs.rmSync(path.join(dir, 'backups'), { recursive: true, force: true });
  // ayni kodu tasiyan ikinci komite
  const s = JSON.parse(fs.readFileSync(dosya(dir, k.sessionId), 'utf8'));
  const ikinci = 's_zzikinci01';
  fs.writeFileSync(dosya(dir, ikinci), JSON.stringify({ ...s, id: ikinci, name: 'Ikinci', tokens: [] }));
  sessiz(t);
  let kilitli = true;
  const a = await ac(t, dir, { dbOptions: { ...HIZLI, faults: { sessionRead: (id) => { if (kilitli && id === k.sessionId) throw err('EBUSY'); } } } });
  const g = await giris(a.base, 'YOKYOK22');
  assert.equal(g.status, 423);
  assert.match(g.j.error, /bir komitenin dosyası şu an okunamıyor; kodunuz doğruysa sizinki olabilir/);
  assert.match(g.j.errorEn, /if your code is correct, it may be yours/);
  assert.equal((await giris(a.base, k.code)).j.sessionId, ikinci);
  kilitli = false;
  await kadar(() => a.srv.db.unreadCount() === 0);
  const ilk = a.srv.db.get(k.sessionId);
  assert.notEqual(ilk.code, k.code);
  assert.equal(a.srv.db.getByCode(ilk.code).id, k.sessionId);
  assert.equal(a.srv.db.getByCode(k.code).id, ikinci);
  assert.equal((await giris(a.base, 'YOKYOK22')).status, 401);
});

test('silinen okunamayan dosya: komite sayimdan ve koddan duser', async (t) => {
  const { dir, k } = await kur(t);
  sessiz(t);
  let hata = 'EBUSY';
  const db = createDb(dir, { ...HIZLI, faults: { sessionRead: () => { throw err(hata); } } });
  db.load();
  assert.deepEqual([db.count(), db.unreadable(k.code)], [1, 'yes']);
  fs.rmSync(dosya(dir, k.sessionId));
  hata = 'ENOENT';
  await kadar(() => db.unreadCount() === 0);
  assert.deepEqual([db.count(), db.unreadable(k.code), db.getByCode(k.code)], [0, '', null]);
  await db.flush({ final: true });
});

test('bellekten cikarilmis komite okunamazsa: jeton ve kod kalir, ileti 423, arka planda geri gelir', async (t) => {
  const { dir, k } = await kur(t);
  sessiz(t);
  let kilitli = false;
  const a = await ac(t, dir, { idleUnloadMin: 30, dbOptions: { ...HIZLI, faults: { sessionRead: () => { if (kilitli) throw err('EACCES'); } } } });
  assert.equal(await a.srv.db.unloadIdle(Date.now() + 31 * 60000), 1);
  kilitli = true;
  assert.equal((await rest(a.base, '/api/auth/check', { token: k.token })).status, 423);
  const t0 = performance.now();
  for (let i = 0; i < 20; i++) assert.equal(a.srv.db.getByCode(k.code), null);
  assert.ok(performance.now() - t0 < 1000, 'okunamadigi bilinen dosya her giriste olay dongusunu bekletmez');
  assert.equal((await giris(a.base, k.code)).status, 423);
  kilitli = false;
  await kadar(() => a.srv.db.unreadCount() === 0);
  assert.equal((await rest(a.base, '/api/auth/check', { token: k.token })).status, 200);
});

test('gercekten bozuk dosya, en yeni yedek o an okunamiyor: eski yedege donulmez, beklenir; cok surerse eldekiyle kurulur', async (t) => {
  sessiz(t);
  for (const acilir of [true, false]) {
    const { dir, k } = await kur(t);
    const yd = path.join(dir, 'backups', k.sessionId);
    const [yeni] = fs.readdirSync(yd);
    const eski = JSON.parse(fs.readFileSync(path.join(yd, yeni), 'utf8'));
    eski.data.layers = [];
    fs.writeFileSync(path.join(yd, '20200101-000000-000.json'), JSON.stringify(eski));
    fs.writeFileSync(dosya(dir, k.sessionId), '{ bozuk');
    // en yeni yedegin yerine ayni adli klasor: okunamaz (EISDIR/EPERM), ama duruyor
    const asil = fs.readFileSync(path.join(yd, yeni));
    fs.rmSync(path.join(yd, yeni));
    fs.mkdirSync(path.join(yd, yeni));
    const db = createDb(dir, { unreadRetryMs: [acilir ? 100 : 5] });
    db.load();
    assert.equal(db.unreadCount(), 1);
    assert.deepEqual(kenarda(dir), [], 'beklerken bozuk dosya da yerinde');
    if (acilir) { fs.rmdirSync(path.join(yd, yeni)); fs.writeFileSync(path.join(yd, yeni), asil); }
    await kadar(() => db.unreadCount() === 0, 30000);
    assert.deepEqual(db.get(k.sessionId).layers.map((l) => l.name), acilir ? ['ilk'] : [], `${BACKUP_WAIT_TRIES} deneme`);
    assert.equal(kenarda(dir).length, 1);
    await db.flush({ final: true });
  }
});

test('arsivdeki komite okunamiyorsa "sifre hatali" denmez ve arsiv dizininden dusmez', async (t) => {
  const { dir, k } = await kur(t);
  sessiz(t);
  const a = await ac(t, dir);
  await a.srv.db.archive(k.sessionId);
  const ana = path.join(dir, 'archive', k.sessionId, `${k.sessionId}.json`);
  const asil = fs.readFileSync(ana);
  fs.rmSync(ana);
  fs.mkdirSync(ana);
  const geri = () => rest(a.base, '/api/sessions/unarchive', { method: 'POST', body: { code: k.code, username: 'masa', password: 'deneme-1234' } });
  const r = await geri();
  assert.equal(r.status, 423, r.text);
  assert.match(r.j.error, /Arşivdeki komitenin dosyası şu an okunamıyor/);
  assert.match(r.j.errorEn, /archived committee cannot be read right now/);
  fs.rmdirSync(ana);
  fs.writeFileSync(ana, asil);
  assert.equal((await geri()).status, 200);
});

test('kayit noktasi o an okunamiyorsa eski .bak kopyasi yerine gecmez, ad degisimi saglam dosyayi ezmez', async (t) => {
  const dir = tmp(t);
  sessiz(t);
  const db = createDb(dir);
  db.load();
  const tur = (x) => ({ id: 'n_abcdef01', name: 'A', nameEn: 'A', createdAt: 1, by: 'p', data: { x } });
  await db.snapshots.write('s_abcdef01', tur(2));
  const f = db.snapshots.fileOf('s_abcdef01', 'n_abcdef01');
  const asil = fs.readFileSync(f);
  fs.writeFileSync(`${f}.bak`, asil.toString().replace('"x":2', '"x":1'));
  fs.rmSync(f);
  fs.mkdirSync(f);
  assert.equal(await db.snapshots.read('s_abcdef01', 'n_abcdef01'), null);
  assert.equal(db.snapshots.readSync('s_abcdef01', 'n_abcdef01'), null);
  assert.equal(await db.snapshots.rename('s_abcdef01', 'n_abcdef01', 'B', 'B'), false);
  fs.rmdirSync(f);
  assert.equal((await db.snapshots.read('s_abcdef01', 'n_abcdef01')).data.x, 1, 'dosya hic yoksa .bak eskisi gibi');
});

test('Windows: baska surecin gercek kilidi (tam ve silme paylasimli)', { skip: process.platform !== 'win32' }, async (t) => {
  sessiz(t);
  for (const paylas of ['None', 'Delete']) {
    const { dir, k, baytlar } = await kur(t);
    const birak = await kilitle(t, dosya(dir, k.sessionId), paylas);
    const a = await ac(t, dir, { dbOptions: HIZLI });
    assert.equal((await giris(a.base, k.code)).status, 423, paylas);
    assert.deepEqual(kenarda(dir), []);
    await birak();
    await kadar(() => a.srv.db.unreadCount() === 0);
    assert.equal((await giris(a.base, k.code)).status, 200);
    assert.ok(JSON.parse(baytlar).layers.length === 2 && a.srv.db.get(k.sessionId).layers.length === 2);
    await a.srv.close();
  }
});

test('Windows: okunamayan .lock bayat sayilmaz, calisan sunucunun kilidi calinmaz', { skip: process.platform !== 'win32' }, async (t) => {
  const dir = tmp(t);
  const file = path.join(dir, '.lock');
  fs.writeFileSync(file, JSON.stringify({ pid: process.ppid, host: os.hostname(), token: 'x', port: 0 }));
  const eski = new Date(Date.now() - 60000);
  fs.utimesSync(file, eski, eski);
  const birak = await kilitle(t, file, 'Delete');
  assert.throws(() => acquireDataLock(dir), (e) => ['EBUSY', 'EPERM', 'EACCES'].includes(e.code));
  await birak();
  assert.throws(() => acquireDataLock(dir), { code: 'NOMOS_LOCKED' });
  assert.ok(fs.existsSync(file));
});
