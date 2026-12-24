// SPEC-v23: komitelerin bu bilgisayardaki ikinci yedegi. Yer ve acik/kapali karari, icerik, dogrulama, saklama, zamanlama.
// Kurgusal Model BM kriz haritasi; zararsiz egitim yazilimi. Butun klasorler gecici.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createBackup, listBackups, verifyBackup, backupsToDelete, scanData, isDataPath, isBackupFileName, backupFileName, hasCommittees,
  sourceOf, DATA_DIRS, EXCLUDED_DIRS, KEEP_LAST, PROTECT_MAX, TOTAL_MAX_BYTES, MIN_FREE_BYTES,
} from '../server/local-backup-core.js';
import {
  defaultBackupDir, resolveLocalBackup, isSyncedPath, nestedDirs, createLocalBackup, runInWorker, folderLine, failureNotice, reasonOf,
  LOCAL_BACKUP_INTERVAL_MS, FINAL_TIMEOUT_MS,
} from '../server/local-backup.js';
import { haricMi } from '../tools/paketle.mjs';
import { tmpDir, sil, yaz, ornekVeri, oturum, zipOku, hamZip, yedekKayitlari, bekle, A, B, C, MED } from './v23-ortak.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SAAT = 3600e3;
const GUN = 24 * SAAT;
const kur = (t, ad) => {
  const k = tmpDir(ad);
  t.after(() => sil(k));
  return { k, data: path.join(k, 'data'), dir: path.join(k, 'yedek') };
};

// ---------------------------------------------------------------- yer

test('yer: uc isletim sisteminde ev klasorunun kokunde gorunur klasor', () => {
  assert.equal(defaultBackupDir({ LOCALAPPDATA: 'C:\\Users\\x\\AppData\\Local' }, 'win32', 'C:\\Users\\x'), 'C:\\Users\\x\\Zorby Map Yedekleri');
  assert.equal(defaultBackupDir({}, 'darwin', '/Users/x'), '/Users/x/Zorby Map Yedekleri');
  assert.equal(defaultBackupDir({}, 'linux', '/home/x'), '/home/x/zorby-map-yedekler');
});

test('yer: ev klasoru esitleniyorsa yerel uygulama klasoru, Unix\'te son care ortak yerel klasor, o da yoksa null', () => {
  const od = 'C:\\Users\\x\\OneDrive';
  assert.equal(defaultBackupDir({ OneDrive: od, LOCALAPPDATA: 'C:\\Users\\x\\AppData\\Local' }, 'win32', od), 'C:\\Users\\x\\AppData\\Local\\Zorby Map Yedekleri');
  assert.equal(defaultBackupDir({ OneDrive: od, LOCALAPPDATA: `${od}\\Local` }, 'win32', od), null);
  assert.equal(defaultBackupDir({ OneDriveCommercial: 'D:\\Is' }, 'win32', 'D:\\Is\\ev'), null, 'ad OneDrive olmasa da ortam degiskeni yeter');
  assert.equal(defaultBackupDir({ XDG_STATE_HOME: '/var/lib/x' }, 'linux', '/mnt/Dropbox/ev'), '/var/lib/x/zorby-map-yedekler');
  const yok = { lstat: () => { throw Object.assign(new Error('yok'), { code: 'ENOENT' }); }, uid: 501 };
  assert.equal(defaultBackupDir({}, 'linux', '/mnt/Dropbox/ev', yok), '/var/tmp/zorby-map-yedekler-ev');
  assert.equal(defaultBackupDir({}, 'darwin', '/Users/ali/Library/CloudStorage/ev', yok), '/Users/Shared/Zorby Map Yedekleri - ev');
  // ortak klasorde baskasinin actigi klasor, dosya ya da baglanti kullanilmaz
  const klasor = (uid, isDir = true) => ({ lstat: () => ({ isDirectory: () => isDir, uid }), uid: 501 });
  assert.equal(defaultBackupDir({}, 'linux', '/mnt/Dropbox/ev', klasor(501)), '/var/tmp/zorby-map-yedekler-ev');
  assert.equal(defaultBackupDir({}, 'linux', '/mnt/Dropbox/ev', klasor(502)), null);
  assert.equal(defaultBackupDir({}, 'linux', '/mnt/Dropbox/ev', klasor(501, false)), null);
  assert.equal(defaultBackupDir({}, 'linux', '', yok), null);
  assert.equal(isSyncedPath('/Users/x/Library/Mobile Documents/y', {}, 'darwin'), true);
  assert.equal(isSyncedPath('C:\\Users\\x\\OneDrive - Okul\\y', {}, 'win32'), true);
  assert.equal(isSyncedPath('C:\\Users\\x\\Belgeler', {}, 'win32'), false);
  // veri klasorunun (LOCALAPPDATA\ZorbyMap\data) yanina ya da icine dusmez
  assert.equal(defaultBackupDir({ OneDrive: od, LOCALAPPDATA: 'C:\\L' }, 'win32', od).startsWith('C:\\L\\ZorbyMap'), false);
});

test('acik/kapali kurallari', (t) => {
  const { k, data, dir } = kur(t, 'karar');
  const home = path.join(k, 'ev');
  const r = (env, ek = {}) => resolveLocalBackup({ dataDir: data, env, home, ...ek });
  const varsayilan = r({});
  assert.equal(varsayilan.enabled, true);
  assert.equal(varsayilan.isDefault, true);
  assert.equal(path.dirname(varsayilan.dir), home);
  assert.deepEqual([r({}, { explicitData: true }).enabled, r({}, { explicitData: true }).reason], [false, 'explicit-data']);
  assert.deepEqual([r({ NODE_ENV: 'production' }).enabled, r({ NODE_ENV: 'production' }).reason], [false, 'production']);
  for (const v of ['0', 'off', 'OFF', 'kapali', 'kapalı', ' kapali ', 'false']) assert.equal(r({ ZORBY_BACKUP_DIR: v }).reason, 'off', v);
  // acikca verilen klasor her kurulumda acar
  for (const [env, ek] of [[{}, {}], [{ NODE_ENV: 'production' }, {}], [{}, { explicitData: true }]]) {
    const x = r({ ...env, ZORBY_BACKUP_DIR: dir }, ek);
    assert.deepEqual([x.enabled, x.dir, x.isDefault], [true, dir, false]);
  }
  const g = r({ ZORBY_BACKUP_DIR: 'yedekler' });
  assert.deepEqual([g.enabled, g.reason, g.notes.length], [false, 'relative', 1]);
  assert.match(g.notes[0][1], /^Warning/);
  assert.equal(r({ ZORBY_BACKUP_DIR: '~/benim' }).dir, path.join(home, 'benim'));
  // hicbir karar klasor olusturmaz
  assert.equal(fs.existsSync(home), false);
  assert.equal(fs.existsSync(dir), false);
});

test('ic ice klasor reddi: ayni, yedek veride, veri yedekte, baglanti uzerinden (iki dilli uyari)', (t) => {
  const { k, data } = kur(t, 'icice');
  fs.mkdirSync(path.join(data, 'x'), { recursive: true });
  const r = (d) => resolveLocalBackup({ dataDir: data, env: { ZORBY_BACKUP_DIR: d }, home: k });
  for (const d of [data, path.join(data, 'yedek'), path.join(data, 'x', 'y'), k]) {
    const x = r(d);
    assert.deepEqual([x.enabled, x.reason], [false, 'nested'], d);
    assert.match(x.notes[0][0], /iç içe/);
    assert.match(x.notes[0][1], /inside one another/);
  }
  assert.equal(r(`${data}-yan`).enabled, true, 'ad oneki ic ice degildir');
  const bag = path.join(k, 'bag');
  fs.symlinkSync(data, bag, 'junction');
  t.after(() => { try { fs.unlinkSync(bag); } catch { try { fs.rmdirSync(bag); } catch { /* yok */ } } });
  assert.equal(nestedDirs(path.join(bag, 'yedek'), data), true, 'junction ile veri klasorunun icine');
  if (process.platform === 'win32') assert.equal(nestedDirs(data.toUpperCase(), data.toLowerCase()), true);
});

// ---------------------------------------------------------------- icerik

test('icerik: komite tasiyan her klasor girer; onbellek, kilit, anahtar, jeton, yol girmez; manifestte kod ve ozet yok', async (t) => {
  const { data, dir } = kur(t, 'icerik');
  ornekVeri(data);
  const r = await createBackup({ dataDir: data, dir, now: new Date(2026, 10, 24, 14, 30, 5).getTime(), appVersion: '1.2.3' });
  assert.equal(r.made, true);
  assert.equal(r.name, 'Zorby Map 2026-11-24 14-30.zip');
  assert.deepEqual(fs.readdirSync(dir), [r.name], 'gecici dosya kalmaz');
  const z = zipOku(fs.readFileSync(r.file));
  assert.deepEqual(Object.keys(z).filter((n) => n.startsWith('veri/')).sort(), [
    `veri/archive/${B}/${B}.json`, `veri/archive/${B}/history.json`, `veri/archive/${B}/meta.json`, `veri/archive/${B}/snapshots/n_round00001.json`,
    `veri/history/${A}.json`, `veri/media/${A}/${MED}`, `veri/media/${A}/${MED}.m`, `veri/media/${A}/${MED}.p`,
    `veri/migration-backup/${A}-2026-11-08T10-15-30-123Z.json`, `veri/sessions/${A}.json`,
    `veri/sessions/${A}.json.bozuk-2026-11-08T10-15-30-123Z`, `veri/snapshots/${A}/n_round00001.json`,
    `veri/trash/${C}-2026-11-08T10-15-30-123Z/${C}.json`,
  ].sort());
  const hepsi = Object.values(z).map((e) => e.data.toString('latin1')).join('\n');
  for (const s of ['KURULUM-ANAHTARI-GIZLI', 'JETONOZETI', 'C:/gizli/yol', '"ic":"yedek"', 'IKONICERIGI', 'ARAZIICERIGI', 'YARIMDOSYA']) assert.ok(!hepsi.includes(s), s);
  // sifre ozeti girer (yoksa geri yuklemeden sonra girilemez)
  assert.ok(z[`veri/sessions/${A}.json`].data.toString().includes('scrypt$OZET'));
  const s = JSON.parse(z[`veri/sessions/${A}.json`].data);
  assert.deepEqual(s.tokens, []);
  assert.deepEqual({ ...s, tokens: 0 }, { ...JSON.parse(oturum(A)), tokens: 0 }, 'jeton disinda oturum aynen');
  assert.ok(z[`veri/media/${A}/${MED}`].data.equals(Buffer.from([0x89, 0x50, 1, 2, 3])));
  const mText = z['manifest.json'].data.toString('utf8');
  const m = JSON.parse(mText);
  assert.equal(m.appVersion, '1.2.3');
  assert.equal(m.createdAtText, '24.11.2026 14:30');
  assert.deepEqual([m.counts.open, m.counts.archived, m.counts.deleted, m.counts.damaged], [1, 1, 1, 0]);
  assert.deepEqual(m.committees.map((c) => [c.id, c.where, c.name, c.nameEn, c.items]), [
    [A, 'sessions', `Komite ${A}`, `Committee ${A}`, 2], [B, 'archive', `Komite ${B}`, `Committee ${B}`, 2],
  ]);
  for (const yasak of ['GIZLIKOD', 'passHash', 'OZET', 'tokens', 'masa', 'zorby-v23-icerik']) assert.ok(!mText.includes(yasak), yasak);
  const oku = z['BENI OKU - READ ME.txt'].data.toString('utf8');
  assert.match(oku, /şifrelerin özetleri/);
  assert.match(oku, /password hashes/);
  for (const e of Object.values(z)) assert.equal(e.mode, 0o100600);
  await verifyBackup(r.file);
});

test('icerik: kaynakta bozuk dosya yedegi durdurmaz, isaretlenir ve oldugu gibi girer', async (t) => {
  const { data, dir } = kur(t, 'bozukkaynak');
  yaz(data, `sessions/${A}.json`, '{"yarim":');
  yaz(data, `sessions/${B}.json`, oturum(B));
  const r = await createBackup({ dataDir: data, dir });
  assert.equal(r.counts.damaged, 1);
  assert.equal(zipOku(fs.readFileSync(r.file))[`veri/sessions/${A}.json`].data.toString(), '{"yarim":');
  await verifyBackup(r.file);
});

test('icerik: beklenmeyen dosya atlanir ve sayilir; isletim sistemi dosyalari sayilmaz', async (t) => {
  const { data, dir } = kur(t, 'atlanan');
  yaz(data, `sessions/${A}.json`, oturum(A));
  yaz(data, 'sessions/not.txt', 'x');
  yaz(data, `media/${A}/kotu.exe`, 'MZ');
  yaz(data, 'sessions/.DS_Store', 'x');
  yaz(data, 'sessions/desktop.ini', 'x');
  const r = await createBackup({ dataDir: data, dir });
  assert.equal(r.counts.skipped, 2);
  assert.equal(r.counts.files, 1);
});

test('siniflama bekcisi: sunucunun veri klasorunde kullandigi her alt klasor ya yedekte ya bilincli haric', () => {
  const kaynaklar = ['db.js', 'backup.js', 'media.js', 'mymaps.js', 'snapshots.js', 'terrain.js'];
  const bulunan = new Set();
  for (const f of kaynaklar) {
    const src = fs.readFileSync(path.join(ROOT, 'server', f), 'utf8');
    for (const m of src.matchAll(/path\.join\((?:rootDir|path\.resolve\(dataDir\)), '([^']+)'\)/g)) bulunan.add(m[1]);
  }
  for (const d of bulunan) assert.ok(DATA_DIRS.includes(d) || EXCLUDED_DIRS.includes(d), `siniflanmamis veri klasoru: ${d}`);
  for (const d of [...DATA_DIRS, ...EXCLUDED_DIRS]) assert.ok(bulunan.has(d), `sunucuda olmayan klasor: ${d}`);
  // baska sunucu dosyasi veri klasorune yeni klasor eklemesin
  for (const f of fs.readdirSync(path.join(ROOT, 'server'))) {
    if (!f.endsWith('.js') || [...kaynaklar, 'data-home.js', 'lock.js'].includes(f) || f.startsWith('local-backup')) continue;
    assert.doesNotMatch(fs.readFileSync(path.join(ROOT, 'server', f), 'utf8'), /path\.join\([^)]*(dataDir|db\.root)/, f);
  }
});

test('isDataPath: yol kacisi, gizli ad, ayrilmis ad, baska tur reddedilir', () => {
  for (const ok of [`sessions/${A}.json`, `sessions/${A}.json.bak`, `archive/${A}/snapshots-eski-2026-11-08T10-15-30-123Z/n_abcdef.json`,
    `archive/${A}/${A}.json-eski-2026-11-08T10-15-30-123Z`, `media/${A}/${MED}.p`, `history/${A}.json.bozuk-2026-11-08T10-15-30-123Z`]) assert.equal(isDataPath(ok), true, ok);
  for (const kotu of ['', 'sessions', '../x.json', 'sessions/../x.json', 'sessions/..json', '/sessions/a.json', 'C:/x.json', 'sessions/C:x.json', 'sessions\\a.json',
    'sessions/a\\b.json', 'backups/a.json', 'icon-cache/a.json', 'server/a.json', 'sessions/.a.json', 'sessions/a.js', 'sessions/a.json.exe', 'sessions/a.bat',
    'sessions/con.json', 'sessions/nul/a.json', 'sessions/a./b.json', 'sessions/a b.json', 'sessions//a.json', 'sessions/a/b/c/d/e/f.json',
    `trash/${C}-x/backups/a.json`, 'sessions/é.json', null, 5]) assert.equal(isDataPath(kotu), false, String(kotu));
});

// ---------------------------------------------------------------- guvenilirlik

test('degisiklik yoksa yeni dosya yazilmaz; degisince yazilir; komite yoksa hic yazilmaz ve klasor olusmaz', async (t) => {
  const { data, dir } = kur(t, 'degisiklik');
  yaz(data, 'kurulum-anahtari.txt', 'x');
  yaz(data, 'icon-cache/a.png', 'x');
  yaz(data, `backups/${A}/20261108-101530-123.json`, '{}');
  assert.deepEqual(await createBackup({ dataDir: data, dir }), { made: false, reason: 'empty', latest: null });
  assert.equal(fs.existsSync(dir), false);
  yaz(data, `sessions/${A}.json`, oturum(A));
  const b1 = await createBackup({ dataDir: data, dir, now: 1000000 });
  const b2 = await createBackup({ dataDir: data, dir, now: 9000000 });
  assert.deepEqual([b1.made, b2.made, b2.reason, b2.latest.name], [true, false, 'unchanged', b1.name]);
  yaz(data, 'icon-cache/b.png', 'x'); // onbellek degisikligi degisiklik degil
  assert.equal((await createBackup({ dataDir: data, dir, now: 9000000 })).made, false);
  yaz(data, `sessions/${A}.json`, oturum(A, { name: 'Yeni ad' }));
  assert.equal((await createBackup({ dataDir: data, dir, now: 9000000 })).made, true);
  assert.equal((await createBackup({ dataDir: data, dir, now: 9100000, force: true })).made, true, 'force');
  // kullanici yedekleri sildiyse yeniden yazilir
  for (const n of fs.readdirSync(dir)) fs.unlinkSync(path.join(dir, n));
  assert.equal((await createBackup({ dataDir: data, dir, now: 9200000 })).made, true);
});

test('ad cakismasi: ayni dakikada ikinci yedek saniyeli ad alir, mevcut dosya ezilmez', async (t) => {
  const { data, dir } = kur(t, 'ad');
  yaz(data, `sessions/${A}.json`, oturum(A));
  const now = new Date(2026, 10, 24, 14, 30, 7).getTime();
  const adlar = [];
  for (let i = 0; i < 3; i++) adlar.push((await createBackup({ dataDir: data, dir, now: now + i, force: true })).name);
  assert.deepEqual(adlar, ['Zorby Map 2026-11-24 14-30.zip', 'Zorby Map 2026-11-24 14-30-07.zip', 'Zorby Map 2026-11-24 14-30-07 (2).zip']);
  for (const n of adlar) assert.equal(isBackupFileName(n), true);
  for (const n of ['Zorby Map.zip', 'Zorby Map 2026-11-24 14-30 kopya.zip', 'a.zip', 'Zorby Map 2026-11-24 14-30.zip.bak']) assert.equal(isBackupFileName(n), false, n);
  assert.equal(backupFileName(now), adlar[0]);
});

test('dogrulama: yazimdan sonra bozulan yedek silinir ve hata verilir; onceki yedek yerinde', async (t) => {
  const { data, dir } = kur(t, 'dogrula');
  ornekVeri(data);
  const ilk = await createBackup({ dataDir: data, dir, now: 1000000 });
  yaz(data, `sessions/${A}.json`, oturum(A, { name: 'x' }));
  const boz = (f) => { const b = fs.readFileSync(f); b[Math.floor(b.length / 3)] ^= 0xff; fs.writeFileSync(f, b); };
  await assert.rejects(createBackup({ dataDir: data, dir, now: 9000000, faults: { afterWrite: boz } }), (e) => e.code === 'ZORBY_VERIFY' && !!e.messageEn);
  assert.deepEqual(fs.readdirSync(dir), [ilk.name], 'bozuk yedek ve gecici dosya kalmaz');
  await verifyBackup(ilk.file);
});

test('dogrulama: icerigin hangi bayti bozulursa bozulsun yakalanir, kesik dosya yakalanir', async (t) => {
  const { k, data, dir } = kur(t, 'bayt');
  ornekVeri(data);
  const r = await createBackup({ dataDir: data, dir });
  const asil = fs.readFileSync(r.file);
  const f = path.join(k, 'bozuk.zip');
  const gecen = [];
  for (let i = 0; i < asil.length; i += 17) {
    const b = Buffer.from(asil);
    b[i] ^= 0x41;
    fs.writeFileSync(f, b);
    try { await verifyBackup(f); gecen.push(i); } catch (e) { assert.ok(e.messageEn, `${i}: ${e.message}`); }
  }
  // Yakalanmayan bayt yalniz anlam tasimayan zip alani (tarih, surum, izin) ya da oku dosyasi olabilir
  const z = zipOku(asil);
  const icerik = (i) => Object.entries(z).some(([n, e]) => n !== 'BENI OKU - READ ME.txt' && i >= e.at && i < e.at + e.csize);
  assert.deepEqual(gecen.filter(icerik), []);
  for (const n of [0, 21, 22, 100, Math.floor(asil.length / 2), asil.length - 1]) {
    fs.writeFileSync(f, asil.subarray(0, n));
    await assert.rejects(verifyBackup(f), `kesik ${n}`);
  }
});

test('bos alan: 500 MB altina dusecekse yazilmaz, hata kodu ZORBY_NO_SPACE; gecici dosya kalmaz', async (t) => {
  const { data, dir } = kur(t, 'alan');
  yaz(data, `sessions/${A}.json`, oturum(A));
  const { bytes } = await scanData(data);
  await assert.rejects(createBackup({ dataDir: data, dir, faults: { freeBytes: MIN_FREE_BYTES + bytes - 1 } }), (e) => e.code === 'ZORBY_NO_SPACE');
  assert.deepEqual(fs.readdirSync(dir), []);
  assert.equal((await createBackup({ dataDir: data, dir, faults: { freeBytes: MIN_FREE_BYTES + bytes } })).made, true);
  assert.equal(MIN_FREE_BYTES, 500 * 1024 * 1024);
});

test('yedek surerken tasinan komite atlanmaz: yedek bastan alinir', async (t) => {
  const { data, dir } = kur(t, 'tasinan');
  yaz(data, `sessions/${A}.json`, oturum(A));
  yaz(data, `sessions/${B}.json`, oturum(B));
  yaz(data, `archive/${C}/${C}.json`, oturum(C));
  let n = 0;
  // Arsivden acilan komite: sessions okunduktan sonra, archive okunmadan once archive -> sessions
  const r = await createBackup({ dataDir: data, dir, faults: { afterFile: (rel) => {
    if (rel !== `sessions/${B}.json` || n++) return;
    fs.renameSync(path.join(data, 'archive', C, `${C}.json`), path.join(data, 'sessions', `${C}.json`));
  } } });
  const z = zipOku(fs.readFileSync(r.file));
  assert.ok(z[`veri/sessions/${C}.json`], 'tasinan komite yedekte');
  assert.equal(n, 2, 'ikinci tur calisti');
  assert.deepEqual(fs.readdirSync(dir), [r.name]);
});

test('yedek surerken silinen dosya yedegi dusurmez; gecmis oturumdan once, kayit noktasi ve gorsel sonra okunur', async (t) => {
  const { data, dir } = kur(t, 'silinen');
  ornekVeri(data);
  const sira = [];
  const r = await createBackup({ dataDir: data, dir, faults: { afterFile: (rel) => {
    sira.push(rel);
    if (rel === `media/${A}/${MED}`) fs.rmSync(path.join(data, 'media', A, `${MED}.p`), { force: true });
  } } });
  assert.equal(r.made, true);
  assert.ok(!sira.includes(`media/${A}/${MED}.p`));
  const ilk = (on) => sira.findIndex((x) => x.startsWith(on));
  assert.ok(ilk('history/') < ilk('sessions/') && ilk('sessions/') < ilk('snapshots/') && ilk('sessions/') < ilk('media/'), sira.join());
  await verifyBackup(r.file);
});

test('buyuk gorsel (40 MB) oldugu gibi saklanir, icerik birebir', async (t) => {
  const { data, dir } = kur(t, 'buyuk');
  yaz(data, `sessions/${A}.json`, oturum(A));
  const buyuk = Buffer.alloc(40 * 1024 * 1024, 'zorby');
  yaz(data, `media/${A}/${MED}`, buyuk);
  const r = await createBackup({ dataDir: data, dir });
  const z = zipOku(fs.readFileSync(r.file));
  assert.ok(z[`veri/media/${A}/${MED}`].data.equals(buyuk));
  assert.equal(z[`veri/media/${A}/${MED}`].method, 0);
  await verifyBackup(r.file);
});

test('yarim kalmis gecici dosya: yalniz bu kaynagin ve olu surecinki silinir', async (t) => {
  const { data, dir } = kur(t, 'gecici');
  yaz(data, `sessions/${A}.json`, oturum(A));
  fs.mkdirSync(dir, { recursive: true });
  const src = sourceOf(data);
  const olu = `.zorby-yedek-${src}-999999999-aaaaaaaa.tmp`;
  const canli = `.zorby-yedek-${src}-${process.pid}-bbbbbbbb.tmp`;
  const baska = '.zorby-yedek-0123456789abcdef-999999999-cccccccc.tmp';
  for (const n of [olu, canli, baska, 'benim.tmp']) fs.writeFileSync(path.join(dir, n), 'x');
  await createBackup({ dataDir: data, dir });
  const kalan = fs.readdirSync(dir);
  assert.ok(!kalan.includes(olu));
  for (const n of [canli, baska, 'benim.tmp']) assert.ok(kalan.includes(n), n);
});

test('Unix izinleri: klasor 0700, dosya 0600', { skip: process.platform === 'win32' && 'Windows' }, async (t) => {
  const { data, dir } = kur(t, 'izin');
  yaz(data, `sessions/${A}.json`, oturum(A));
  fs.mkdirSync(dir, { mode: 0o755 });
  const r = await createBackup({ dataDir: data, dir, privateDir: true });
  assert.equal(fs.statSync(dir).mode & 0o777, 0o700);
  assert.equal(fs.statSync(r.file).mode & 0o777, 0o600);
});

// ---------------------------------------------------------------- saklama

const yedek = (createdAt, ids = ['a'], bytes = 1000) => ({ name: backupFileName(createdAt, true), createdAt, bytes, committees: ids.map((id) => ({ id })) });
const SIMDI = new Date(2026, 10, 24, 14, 0, 0).getTime();
const kalanlar = (l, ...a) => { const g = backupsToDelete(l, ...a); return l.filter((b) => !g.has(b.name)); };

test('saklama: son 24 saat hepsi, 30 gun gunde bir (gunun en yenisi), 6 ay haftada bir, son 5 hep', () => {
  const l = [];
  for (let i = 0; i < 48; i++) l.push(yedek(SIMDI - i * 30 * 60e3));
  for (let g = 2; g <= 29; g++) for (const s of [0, 5]) l.push(yedek(SIMDI - g * GUN - s * SAAT));
  for (let g = 32; g <= 175; g++) l.push(yedek(SIMDI - g * GUN));
  for (let g = 182; g <= 400; g += 7) l.push(yedek(SIMDI - g * GUN));
  const kalan = kalanlar(l, SIMDI);
  assert.equal(kalan.filter((b) => SIMDI - b.createdAt <= GUN).length, 48);
  const gunluk = kalan.filter((b) => SIMDI - b.createdAt >= 2 * GUN && SIMDI - b.createdAt <= 30 * GUN);
  assert.equal(gunluk.length, 28);
  assert.ok(gunluk.every((b) => new Date(b.createdAt).getHours() === 14), 'gunun en yenisi');
  const haftalik = kalan.filter((b) => SIMDI - b.createdAt > 30 * GUN);
  assert.ok(haftalik.length >= 20 && haftalik.length <= 23, String(haftalik.length));
  assert.ok(!kalan.some((b) => SIMDI - b.createdAt > 183 * GUN));
  const eski = Array.from({ length: 80 }, (_, i) => yedek(SIMDI - i * 5 * GUN));
  assert.deepEqual(kalanlar(eski, SIMDI).filter((b) => SIMDI - b.createdAt > 183 * GUN), [], 'alti aydan eskisi gider');
  // ayni gunun icinde alti: son bes yine kalir
  const ayni = Array.from({ length: 12 }, (_, i) => yedek(SIMDI - 30 * GUN - i * 3600e3));
  const gunler = Array.from({ length: 40 }, (_, i) => yedek(SIMDI - 29 * GUN + i * GUN)).filter((b) => b.createdAt <= SIMDI);
  assert.equal(kalanlar([...gunler, ...ayni], SIMDI).filter((b) => ayni.includes(b)).length, 1);
  assert.deepEqual(kalanlar(ayni, SIMDI), ayni.slice(0, 5), 'tek baslarina: son bes');
  assert.equal(KEEP_LAST, 5);
});

test('saklama: toplam 2 GB; once saat ici, sonra gun ici fazlalar, en eskiden; zorunlu bes gune yayilir', () => {
  const MB = 1024 * 1024;
  const l = [];
  for (let i = 0; i < 20; i++) l.push(yedek(SIMDI - i * 30 * 60e3, ['a'], 200 * MB));
  for (let g = 2; g < 8; g++) l.push(yedek(SIMDI - g * GUN, ['a'], 200 * MB));
  const kalan = kalanlar(l, SIMDI);
  assert.equal(kalan.length, 10, 'en cok 2 GB');
  for (const b of l.slice(0, 2)) assert.ok(kalan.includes(b));
  assert.equal(kalan.filter((b) => SIMDI - b.createdAt > GUN).length, 6, 'gun temsilcileri yarim saatliklerden once gitmez');
  const dev = Array.from({ length: 9 }, (_, i) => yedek(SIMDI - i * GUN, ['a'], 1024 * MB));
  assert.deepEqual(kalanlar(dev, SIMDI), dev.slice(0, 5), 'her biri 1 GB: bes yedek yine kalir');
  assert.equal(TOTAL_MAX_BYTES, 2 * 1024 * MB);
});

test('saklama: komiteler toplu silinirse son dolu yedek kalir (gun ve boyut kuraliyla da); koruma sinirli', () => {
  const dolu = yedek(SIMDI - 40 * GUN - 3 * SAAT, ['a', 'b', 'c']);
  const l = [dolu];
  for (let i = 0; i < 30; i++) l.push(yedek(SIMDI - 40 * GUN + i * 30 * 60e3, ['d']));
  for (let g = 0; g < 39; g++) l.push(yedek(SIMDI - g * GUN, ['d']));
  assert.ok(kalanlar(l, SIMDI).includes(dolu), 'son dolu yedek');
  assert.ok(kalanlar(l, SIMDI, { totalMaxBytes: 6000 }).includes(dolu), 'boyut tavani da silmez');
  // karsilastirma: komiteler daha yeni yedeklerde varsa ayni yedek silinir
  const l2 = l.map((b) => (b === dolu ? b : { ...b, committees: ['a', 'b', 'c', 'd'].map((id) => ({ id })) }));
  assert.ok(!kalanlar(l2, SIMDI).includes(dolu));
  // 200 gun boyunca gunluk yedekler, sonra her birinde baska bir komite olan 40 eski yedek
  const yeni = Array.from({ length: 200 }, (_, i) => yedek(SIMDI - i * GUN, ['d']));
  const cok = Array.from({ length: 40 }, (_, i) => yedek(SIMDI - 200 * GUN - i * GUN, [`k${i}`]));
  assert.equal(kalanlar([...yeni, ...cok], SIMDI).filter((b) => cok.includes(b)).length, PROTECT_MAX);
  const yil = Array.from({ length: 53 }, (_, i) => yedek(SIMDI - i * 7 * GUN, ['d']));
  const korunan = yedek(SIMDI - 52 * 7 * GUN - 1 * SAAT, ['z']);
  const yasli = yedek(SIMDI - 52 * 7 * GUN - 2 * GUN, ['z']);
  assert.ok(kalanlar([...yil, korunan], SIMDI).includes(korunan), 'bir yila kadar korunur');
  assert.ok(!kalanlar([...yil, yasli], SIMDI).includes(yasli), 'bir yildan eski korunmaz');
});

test('saklama: yabanci dosyaya dokunulmaz (kaliba uyan isaretsiz, isaretli baska adli, baska kaynagin yedegi, baska zip)', async (t) => {
  const { data, dir } = kur(t, 'yabanci');
  yaz(data, `sessions/${A}.json`, oturum(A));
  fs.mkdirSync(dir, { recursive: true });
  const src = sourceOf(data);
  const eski = (ad, source, createdAt = 1000) => fs.writeFileSync(path.join(dir, ad), hamZip(yedekKayitlari([{ path: `sessions/${B}.json`, data: oturum(B) }], { source, createdAt })));
  fs.writeFileSync(path.join(dir, 'Zorby Map 2020-01-01 10-00.zip'), 'zip degil');
  fs.writeFileSync(path.join(dir, 'Zorby Map 2020-01-02 10-00.zip'), hamZip([{ ad: 'a.txt', data: 'baska zip' }]));
  fs.writeFileSync(path.join(dir, 'odev.docx'), 'x');
  // hepsi ayni gunde (iki gun once ogle): gunun en yenisi ve son bes disindakiler saklama kuralina girerse silinir
  const ogle = new Date(Date.now() - 2 * GUN).setHours(12, 0, 0, 0);
  for (let i = 0; i < 7; i++) eski(`Zorby Map 2020-02-0${i + 1} 10-00.zip`, src, ogle + i);
  const adiDegisen = ['benim sakladigim.zip', 'Zorby Map 2020-01-04 10-00 - kopya.zip'];
  adiDegisen.forEach((ad, i) => eski(ad, src, ogle - 1000 - i));
  const baskaKaynak = ['Zorby Map 2020-01-03 10-00.zip', 'Zorby Map 2020-01-03 10-05.zip'];
  baskaKaynak.forEach((ad, i) => eski(ad, 'baska-kaynak', ogle - 2000 - i));
  // testin kendi bekcisi: bu yedekler bu kaynagin ve kaliba uyan adli olsaydi simdi silinirdi
  const hepsi = await listBackups(dir);
  const silinecek = backupsToDelete([{ name: 'yeni', createdAt: Date.now(), bytes: 1, committees: [] }, ...hepsi]);
  for (const ad of [...adiDegisen, ...baskaKaynak]) assert.ok(silinecek.has(ad), `bos sinama: ${ad}`);
  const r = await createBackup({ dataDir: data, dir });
  const kalan = fs.readdirSync(dir);
  for (const n of ['Zorby Map 2020-01-01 10-00.zip', 'Zorby Map 2020-01-02 10-00.zip', ...adiDegisen, ...baskaKaynak, 'odev.docx', r.name]) assert.ok(kalan.includes(n), n);
  assert.equal(r.pruned, 3, 'kendi eski yedekleri son bese iner');
  assert.equal(kalan.filter((n) => n.startsWith('Zorby Map 2020-02')).length, 4);
});

// ---------------------------------------------------------------- zamanlama (sahte is parcacigi)

function sahte({ gecikme = 0 } = {}) {
  const s = { cagri: [], hata: null, iptal: 0 };
  s.run = (o) => {
    s.cagri.push(o);
    let red = null;
    const promise = new Promise((resolve, reject) => {
      red = reject;
      const tm = setTimeout(() => {
        if (s.hata) reject(s.hata);
        else resolve({ made: true, name: 'x.zip', counts: { open: 1, archived: 0 }, latest: { name: 'x.zip', createdAt: o.now, counts: {} } });
      }, gecikme);
      if (gecikme > 1000) tm.unref();
    });
    return { promise, cancel: () => { s.iptal++; red(new Error('iptal')); } };
  };
  return s;
}
const acik = (dir) => ({ enabled: true, dir, isDefault: true, reason: '', notes: [] });
const sessiz = { log: () => {}, warn: () => {} };

test('zamanlama: acilista bir kez, sonra en cok 30 dakikada bir; kapanista son kez', async (t) => {
  const { data, dir } = kur(t, 'zaman');
  const s = sahte();
  let saat = 1e6;
  const lb = createLocalBackup({ dataDir: data, policy: acik(dir), run: s.run, now: () => saat, tickMs: 10, ...sessiz });
  lb.start();
  await bekle(() => s.cagri.length === 1);
  saat += LOCAL_BACKUP_INTERVAL_MS - 1;
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(s.cagri.length, 1, '30 dakika dolmadan yeni yedek yok');
  saat += 1;
  await bekle(() => s.cagri.length === 2);
  assert.equal(LOCAL_BACKUP_INTERVAL_MS, 30 * 60 * 1000);
  assert.deepEqual([s.cagri[0].privateDir, s.cagri[0].minFreeBytes], [true, MIN_FREE_BYTES], 'is parcacigina giden kurallar');
  await lb.final();
  assert.equal(s.cagri.length, 3, 'kapanista son yedek');
  saat += 10 * LOCAL_BACKUP_INTERVAL_MS;
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(s.cagri.length, 3, 'kapanistan sonra zamanlayici yok');
  assert.equal((await lb.backup()).reason, 'stopped');
});

test('zamanlama: kapali ve kilit kaybi', async (t) => {
  const { data, dir } = kur(t, 'kapali');
  const s = sahte();
  const k = createLocalBackup({ dataDir: data, policy: { enabled: false, reason: 'explicit-data', notes: [] }, run: s.run, ...sessiz });
  k.start();
  assert.equal((await k.backup()).reason, 'disabled');
  assert.equal((await k.beforeMove()).reason, 'disabled');
  assert.equal((await k.final()).reason, 'disabled');
  const lost = createLocalBackup({ dataDir: data, policy: acik(dir), run: s.run, canWrite: () => false, ...sessiz });
  assert.equal((await lost.backup()).reason, 'lock-lost');
  assert.equal(s.cagri.length, 0);
});

test('basarisizlik: bildirim bir kez, duzelince null, yeniden bozulunca yeniden; metin yol tasimaz', async (t) => {
  const { data, dir } = kur(t, 'hata');
  const s = sahte();
  const bildirim = [];
  const uyari = [];
  const lb = createLocalBackup({ dataDir: data, policy: acik(dir), run: s.run, log: () => {}, warn: (l) => uyari.push(l) });
  lb.onFailure((n) => bildirim.push(n));
  s.hata = Object.assign(new Error(`EACCES: permission denied, open '${dir}/gizli.zip'`), { code: 'EACCES' });
  for (let i = 0; i < 3; i++) assert.equal((await lb.backup()).reason, 'error');
  assert.equal(bildirim.length, 1);
  assert.equal(uyari.length, 1, 'konsol satiri da bir kez');
  assert.ok(uyari[0].includes('gizli.zip'), 'konsolda ayrinti var');
  assert.equal(bildirim[0].code, 'localBackupFailed');
  assert.ok(!JSON.stringify(bildirim[0]).includes('gizli') && !JSON.stringify(bildirim[0]).includes('zorby-v23'));
  assert.match(bildirim[0].message, /yazılamıyor/);
  assert.match(bildirim[0].messageEn, /cannot be written/);
  assert.deepEqual(lb.notice(), bildirim[0]);
  assert.equal(lb.info().failure.reason.key, 'denied');
  s.hata = null;
  await lb.backup();
  assert.equal(bildirim[1], null);
  assert.equal(lb.notice(), null);
  assert.equal(lb.info().failure, null);
  s.hata = Object.assign(new Error('x'), { code: 'ENOSPC' });
  await lb.backup();
  assert.equal(bildirim.length, 3);
  assert.equal(reasonOf('ENOSPC').key, 'space');
  assert.equal(reasonOf('BILINMEYEN').key, 'other');
  for (const c of ['ENOENT', 'ZORBY_VERIFY', 'ZORBY_ZIP_TOO_BIG', 'EPERM', undefined]) {
    const n = failureNotice(reasonOf(c));
    assert.ok(n.message && n.messageEn && n.message !== n.messageEn, String(c));
  }
});

test('kapanis: sure dolarsa is parcacigi durdurulur, siradaki yedek baslamaz, uyari iki dilli', async (t) => {
  const { data, dir } = kur(t, 'kapanis');
  const s = sahte({ gecikme: 60000 });
  const uyari = [];
  const lb = createLocalBackup({ dataDir: data, policy: acik(dir), run: s.run, log: () => {}, warn: (l) => uyari.push(l) });
  lb.start();
  await bekle(() => s.cagri.length === 1);
  const t0 = Date.now();
  const r = await lb.final(150);
  assert.equal(r.reason, 'timeout');
  assert.ok(Date.now() - t0 < 2000);
  assert.equal(s.iptal, 1);
  await new Promise((x) => setTimeout(x, 50));
  assert.equal(s.cagri.length, 1, 'iptalden sonra siradaki kapanis yedegi baslamaz');
  assert.match(uyari.join('\n'), /yetişmedi[\s\S]*did not finish/);
  assert.equal(lb.info().failure, null, 'kapanis iptali basarisizlik bildirimi degil');
  assert.equal(FINAL_TIMEOUT_MS, 5000);
  const y = createLocalBackup({ dataDir: data, policy: acik(dir), run: s.run, ...sessiz });
  assert.equal((await y.final(0)).reason, 'timeout', 'sure kalmadiysa hic baslamaz');
  assert.equal(s.cagri.length, 1);
});

test('tasimadan once: suren yedek beklenir, sure dolarsa islem surer ve yedek iptal edilmez', async (t) => {
  const { data, dir } = kur(t, 'tasima');
  const s = sahte({ gecikme: 200 });
  const lb = createLocalBackup({ dataDir: data, policy: acik(dir), run: s.run, ...sessiz });
  assert.equal((await lb.beforeMove(40)).reason, 'timeout');
  assert.equal(s.iptal, 0);
  assert.equal((await lb.beforeMove(5000)).made, true);
  assert.equal(s.cagri.length, 2);
  await lb.final();
});

test('gercek is parcacigi: yedek alir; kapanista yetismezse gecici dosya kalmaz ve eski yedek bozulmaz', async (t) => {
  const { data, dir } = kur(t, 'isci');
  ornekVeri(data);
  const lb = createLocalBackup({ dataDir: data, policy: acik(dir), ...sessiz });
  const r = await lb.backup();
  assert.equal(r.made, true, JSON.stringify(r));
  await verifyBackup(r.file);
  assert.equal(lb.info().latest.name, r.name);
  for (let i = 0; i < 12; i++) yaz(data, `media/${A}/md_abcdefghijkl${10 + i}`, Buffer.alloc(12 * 1024 * 1024, i));
  const f = await lb.final(60);
  assert.equal(f.reason, 'timeout');
  assert.deepEqual(fs.readdirSync(dir), [r.name], 'gecici dosya silindi');
  await verifyBackup(r.file);
  const { promise } = runInWorker({ dataDir: data, dir: path.join(data, 'sessions', `${A}.json`, 'x') });
  await assert.rejects(promise, (e) => !!e.code);
});

test('pencere satiri: yol ve son yedek zamani tek satir iki dilli; kapaliyken neden', async (t) => {
  const { data, dir } = kur(t, 'satir');
  const lb = createLocalBackup({ dataDir: data, policy: acik(dir), ...sessiz });
  await lb.ready;
  assert.equal(folderLine(lb), `  Yedek klasörü / Backup folder: ${dir} (henüz yedek yok / no backup yet)`);
  yaz(data, `sessions/${A}.json`, oturum(A));
  await createBackup({ dataDir: data, dir, now: new Date(2026, 10, 24, 14, 30).getTime() });
  const lb2 = createLocalBackup({ dataDir: data, policy: acik(dir), ...sessiz });
  await lb2.ready;
  assert.equal(folderLine(lb2), `  Yedek klasörü / Backup folder: ${dir} (son yedek / last backup: 24.11.2026 14:30)`);
  const kapali = createLocalBackup({ dataDir: data, policy: { enabled: false, reason: 'off', notes: [] }, ...sessiz });
  assert.match(folderLine(kapali), /kapalı \/ off \(ZORBY_BACKUP_DIR\)/);
});

test('paylasim paketi: yedekler girmez; depo ve Docker derlemesi de tutmaz', () => {
  for (const r of ['Zorby Map Yedekleri/x.zip', 'zorby-map-yedekler', 'docs/Zorby Map 2026-11-24 14-30.zip', 'Zorby Map 2026-11-24 14-30-05 (2).zip']) assert.equal(haricMi(r), true, r);
  for (const r of ['Zorby Map Başlat.bat', 'Zorby Map Yedekten Geri Yükle.bat', 'tools/yedek.mjs', 'server/local-backup.js']) assert.equal(haricMi(r), false, r);
  if (fs.existsSync(path.join(ROOT, '.gitignore'))) assert.match(fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8'), /^Zorby Map Yedekleri\/\r?$/m);
  assert.match(fs.readFileSync(path.join(ROOT, '.dockerignore'), 'utf8'), /^Zorby Map Yedekleri\r?$/m);
});

test('hasCommittees: komite dosyasi, yalniz gecici dosya, onbellek, yok', (t) => {
  const { data } = kur(t, 'var');
  assert.equal(hasCommittees(data), false);
  yaz(data, 'icon-cache/a', 'x');
  yaz(data, 'kurulum-anahtari.txt', 'x');
  yaz(data, `sessions/${A}.json.1.ab.tmp`, 'x');
  assert.equal(hasCommittees(data), false);
  yaz(data, `backups/${A}/x.json`, 'x');
  assert.equal(hasCommittees(data), true, 'ic yedek kalmissa da dokunulmaz');
});

test('listBackups: adi degismis yedek listede, klasor yoksa bos', async (t) => {
  const { k, data, dir } = kur(t, 'liste');
  assert.deepEqual(await listBackups(path.join(k, 'yok')), []);
  yaz(data, `sessions/${A}.json`, oturum(A));
  const r = await createBackup({ dataDir: data, dir });
  fs.renameSync(r.file, path.join(dir, 'konferans oncesi.zip'));
  assert.equal((await listBackups(dir)).length, 1);
  assert.equal((await listBackups(dir, { onlyOwnNames: true })).length, 0);
});
