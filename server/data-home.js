// Zorby Map veri klasorunun yeri (gelistirme plani 5).
// Eskiden komiteler proje klasorundeki data/ altindaydi; proje OneDrive'in esitledigi Masaustu'nde durdugu icin
// her kayit OneDrive'a yuklenmeye calisiliyor ve dosya kilitlenince kayit gecikebiliyordu. Yeni varsayilan yer
// esitlenmeyen yerel klasordur: Windows'ta %LOCALAPPDATA%\ZorbyMap\data, macOS'ta ~/Library/Application Support/ZorbyMap/data,
// Linux'ta $XDG_DATA_HOME/zorby-map/data ya da ~/.local/share/zorby-map/data (localDataDir).
//
// ZORBY_DATA_DIR verilmisse ya da startServer'a dataDir gecilmisse bu dosya hic devreye girmez.
//
// Tek seferlik tasima (prepareDataHome):
// - Eski klasorde dosya varsa ve yeni yerde komite yoksa eski klasor yeni yere KOPYALANIR. Eski klasor silinmez,
//   degistirilmez; yalniz icine nereye tasindigini yazan iki isaret dosyasi eklenir (.tasindi.json ve okunur bir not).
//   Yeni yere de nereden geldigini yazan .tasindi-kaynak.json konur (eski klasordeki isaret yazilamasa da tasima bilinir).
// - "Komite var" yalniz komite klasorlerindeki dosyalarla olculur (sessions, archive, trash, snapshots, backups,
//   migration-backup). Yeni yerde yalniz bos klasorler, bayat kilit ya da onbellek (ikon, arazi) varsa yer bos sayilir.
// - Kopya once yeni yerin yanindaki gecici klasore yazilir, her dosya boyut ve SHA-256 ile eskisiyle karsilastirilir,
//   ancak hepsi tutunca gecici klasor tek adimda yeni yerin adini alir (yeni yerde duran onbellek klasoru once kenara
//   alinir, sonra silinir). Yarida kesilen kopya bir sonraki acilista silinir.
// - Kopya sirasinda eski klasorun kilidi tutulur, yeni yerin kilidi de yoklanir: iki klasorden birini kullanan bir sunucu
//   calisiyorsa tasima yapilmaz, bugunku "veri klasoru kullanimda" hatasi verilir.
// - Dosya ya da klasor olarak listelenmeyen girisler (sembolik bag, junction, OneDrive'in yalniz bulutta duran yer
//   tutuculari) gercek hedefine bakilarak dosya ya da klasor sayilir; cozulemeyen giris tasimayi durdurur.
// - Herhangi bir adim duserse (yer yok, OneDrive dosyayi vermedi, karsilastirma tutmadi, eski klasor okunamadi) sunucu
//   eski klasorle bugunku gibi calisir, iki dilli uyari yazar ve tasima bir sonraki acilista yeniden denenir.
// - Yeni yerde zaten komite varsa ve eski klasor hic tasinmamissa hicbir sey birlestirilmez: yeni yer kullanilir,
//   eski klasor icin uyari yazilir.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { acquireDataLock, LOCK_FILE } from './lock.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Eski varsayilan: proje klasorundeki data/
export const LEGACY_DATA_DIR = path.join(ROOT, 'data');
export const MOVED_MARKER = '.tasindi.json';
export const MOVED_NOTE = 'BURADAN TASINDI - MOVED.txt';
export const SOURCE_MARK = '.tasindi-kaynak.json';
const STAGING_PREFIX = '.tasiniyor-';
// Komite iceren klasorler: onbellekler (icon-cache, terrain-cache) komite sayilmaz
const COMMITTEE_DIRS = ['sessions', 'archive', 'trash', 'snapshots', 'backups', 'migration-backup'];
// Tasimadan sonra eski klasorde bu kadar yeni oturum dosyasi varsa uyarilir (eski surum calismis olabilir)
const STALE_SLACK_MS = 5000;

// Esitlenmeyen yerel veri klasoru. Bulunamazsa null (eski klasor kullanilir).
// macOS (v19 paket): ~/Library/Application Support/ZorbyMap/data. Gizli ~/.local/share'i Finder gostermez; ama daha
// once orada komite acilmissa (v18'e kadarki macOS varsayilani) yer degismez, komiteler kaybolmus gibi gorunmesin.
// XDG_DATA_HOME elle verilmisse her Unix'te o kullanilir. exists: testler icin.
export function localDataDir(env = process.env, platform = process.platform, home = os.homedir(), exists = fs.existsSync) {
  if (platform === 'win32') {
    return env.LOCALAPPDATA ? path.join(env.LOCALAPPDATA, 'ZorbyMap', 'data') : null;
  }
  if (env.XDG_DATA_HOME) return path.join(env.XDG_DATA_HOME, 'zorby-map', 'data');
  if (!home) return null;
  const xdg = path.join(home, '.local', 'share', 'zorby-map', 'data');
  if (platform === 'darwin' && !exists(xdg)) return path.join(home, 'Library', 'Application Support', 'ZorbyMap', 'data');
  return xdg;
}

const SKIP_IN_LEGACY = new Set([LOCK_FILE, MOVED_MARKER, MOVED_NOTE]);
const missing = (e) => e && (e.code === 'ENOENT' || e.code === 'ENOTDIR');

// Girisin turu: 'file' | 'dir' | 'other'. Sembolik bag, junction ve OneDrive yer tutucusu gercek hedefine gore
// (stat izler); cozulemezse hata firlatir
function kindOf(dirent, full) {
  if (dirent.isFile()) return 'file';
  if (dirent.isDirectory()) return 'dir';
  const st = fs.statSync(full);
  if (st.isFile()) return 'file';
  if (st.isDirectory()) return 'dir';
  return 'other';
}

// Klasorde (alt klasorler dahil) atlananlar disinda en az bir dosya var mi? Klasor yoksa false; baska okuma hatasi firlar
function hasFiles(dir, skipTop = new Set([LOCK_FILE])) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { if (missing(e)) return false; throw e; }
  for (const e of entries) {
    if (skipTop.has(e.name)) continue;
    const full = path.join(dir, e.name);
    const kind = kindOf(e, full);
    if (kind === 'file') return true;
    if (kind === 'dir' && hasFiles(full, new Set())) return true;
  }
  return false;
}

// Klasorde komite dosyasi var mi? (yalniz komite klasorlerine bakar)
function hasCommittees(dir) {
  return COMMITTEE_DIRS.some((name) => hasFiles(path.join(dir, name), new Set()));
}

// Kopyalanacak dosyalarin goreli yollari (kilit ve isaret dosyalari haric). Turu cozulemeyen giris hata firlatir
function listFiles(dir, rel = '', out = []) {
  for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
    if (!rel && SKIP_IN_LEGACY.has(e.name)) continue;
    const r = rel ? path.join(rel, e.name) : e.name;
    const kind = kindOf(e, path.join(dir, r));
    if (kind === 'dir') { out.push({ rel: r, dir: true }); listFiles(dir, r, out); } else if (kind === 'file') out.push({ rel: r, dir: false });
    else throw new Error(`dosya ya da klasör olmayan giriş: ${r} / entry that is neither a file nor a folder: ${r}`);
  }
  return out;
}

function hashFile(file) {
  const h = crypto.createHash('sha256');
  const buf = Buffer.allocUnsafe(1 << 20);
  const fd = fs.openSync(file, 'r');
  try {
    for (;;) {
      const n = fs.readSync(fd, buf, 0, buf.length, null);
      if (!n) break;
      h.update(buf.subarray(0, n));
    }
  } finally { fs.closeSync(fd); }
  return h.digest('hex');
}

function readJson(file) {
  try {
    const m = JSON.parse(fs.readFileSync(file, 'utf8'));
    return m && typeof m === 'object' ? m : null;
  } catch { return null; }
}

// Tasima kaydi: once eski klasordeki isaret, yoksa yeni yerdeki kaynak isareti (bu eski klasorden geldiyse)
function movedRecord(legacy, target) {
  const m = readJson(path.join(legacy, MOVED_MARKER));
  if (m) return m;
  const src = readJson(path.join(target, SOURCE_MARK));
  if (src && typeof src.from === 'string' && path.resolve(src.from) === legacy) return src;
  return null;
}

// Eski klasorun oturum dosyalarindan en yenisinin zamani (yoksa 0)
function newestSessionMtime(legacyDir) {
  let newest = 0;
  const dir = path.join(legacyDir, 'sessions');
  let names = [];
  try { names = fs.readdirSync(dir); } catch { return 0; }
  for (const n of names) {
    if (!n.endsWith('.json')) continue;
    try { newest = Math.max(newest, fs.statSync(path.join(dir, n)).mtimeMs); } catch { /* yok */ }
  }
  return newest;
}

function sizeText(bytes) {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function stamp(ms) { return new Date(ms).toISOString().replace(/[:.]/g, '-'); }

// Kopyala, dogrula, gecici klasoru yeni yerin adina cevir. Hata firlatirsa gecici klasor silinmis, yeni yer eski
// halinde olur.
function copyVerified(legacyDir, targetDir, { now, faults }) {
  const parent = path.dirname(targetDir);
  fs.mkdirSync(parent, { recursive: true });
  const base = `${STAGING_PREFIX}${path.basename(targetDir)}-`;
  const staging = path.join(parent, `${base}${stamp(now())}`);
  const aside = path.join(parent, `${base}eski-${stamp(now())}`);
  const items = listFiles(legacyDir);
  let bytes = 0;
  for (const it of items) if (!it.dir) bytes += fs.statSync(path.join(legacyDir, it.rel)).size;
  // Yer denetimi: kopyanin yaninda %10 pay
  if (typeof fs.statfsSync === 'function') {
    try {
      const st = fs.statfsSync(parent);
      const free = Number(st.bavail) * Number(st.bsize);
      if (Number.isFinite(free) && free < bytes * 1.1 + 16 * 1024 * 1024) {
        const err = new Error(`yeni yerde yeterli boş alan yok (${sizeText(free)} boş, ${sizeText(bytes)} gerekli) / not enough free space at the new place (${sizeText(free)} free, ${sizeText(bytes)} needed)`);
        err.code = 'ZORBY_NO_SPACE';
        throw err;
      }
    } catch (e) { if (e.code === 'ZORBY_NO_SPACE') throw e; }
  }
  try {
    fs.mkdirSync(staging);
    for (const it of items) {
      const dst = path.join(staging, it.rel);
      if (it.dir) fs.mkdirSync(dst, { recursive: true });
      else {
        fs.mkdirSync(path.dirname(dst), { recursive: true });
        // copyFileSync baglari izler ve OneDrive yer tutucusunu indirir
        fs.copyFileSync(path.join(legacyDir, it.rel), dst, fs.constants.COPYFILE_EXCL);
        try { const st = fs.statSync(path.join(legacyDir, it.rel)); fs.utimesSync(dst, st.atime, st.mtime); } catch { /* zaman korunamadi: icerik yine ayni */ }
      }
    }
    if (faults && faults.afterCopy) faults.afterCopy(staging);
    // Dogrulama: her dosya boyut ve SHA-256 ile; kopyada fazladan ya da eksik dosya olmamali
    const copied = listFiles(staging);
    if (copied.length !== items.length) throw new Error('kopyadaki dosya sayısı tutmuyor / file count in the copy does not match');
    for (const it of items) {
      if (it.dir) continue;
      const a = path.join(legacyDir, it.rel);
      const b = path.join(staging, it.rel);
      if (fs.statSync(a).size !== fs.statSync(b).size || hashFile(a) !== hashFile(b)) {
        throw new Error(`kopya eskisiyle aynı değil: ${it.rel} / the copy differs from the original: ${it.rel}`);
      }
    }
    // Yeni yerde komitesiz klasor duruyorsa (bos klasorler, onbellek) kenara al, gecici klasoru yerine koy, kenardakini sil
    let movedAside = false;
    if (fs.existsSync(targetDir)) { fs.renameSync(targetDir, aside); movedAside = true; }
    try {
      if (faults && faults.beforeRename) faults.beforeRename(staging, targetDir);
      fs.renameSync(staging, targetDir);
    } catch (e) {
      if (movedAside) { try { fs.renameSync(aside, targetDir); } catch { /* sonraki acilis kenardakini temizler */ } }
      throw e;
    }
    if (movedAside) { try { fs.rmSync(aside, { recursive: true, force: true }); } catch { /* sonraki acilis siler */ } }
  } catch (e) {
    try { fs.rmSync(staging, { recursive: true, force: true }); } catch { /* sonraki acilis siler */ }
    throw e;
  }
  return { files: items.filter((i) => !i.dir).length, bytes };
}

function writeMarkers(legacyDir, targetDir, info, now, notes) {
  const at = now();
  const marker = { to: targetDir, at, host: os.hostname(), files: info.files, bytes: info.bytes };
  // Yeni yerdeki kaynak isareti: eski klasore yazilamazsa da sonraki acilis tasimayi bilir
  try {
    fs.writeFileSync(path.join(targetDir, SOURCE_MARK), JSON.stringify({ from: legacyDir, at, host: marker.host }, null, 2), 'utf8');
  } catch (e) {
    notes.push(`  Uyarı: yeni klasöre kaynak notu yazılamadı / could not write the source note into the new folder: ${e.message}`);
  }
  try {
    fs.writeFileSync(path.join(legacyDir, MOVED_MARKER), JSON.stringify(marker, null, 2), 'utf8');
    const day = new Date(at).toISOString().slice(0, 10).split('-').reverse().join('/');
    const note = [
      'Zorby Map',
      '',
      `Bu klasördeki komiteler ${day} tarihinde şu klasöre kopyalandı ve artık oradan çalışıyor:`,
      `  ${targetDir}`,
      'Bu klasör o günkü haliyle yedek olarak bırakıldı. Uygulama bundan sonra buraya yazmaz.',
      'Yer açmak isterseniz, yeni klasörde komitelerinizi gördükten sonra bu klasörü silebilirsiniz.',
      '',
      `The committees in this folder were copied on ${day} to the folder below and now run from there:`,
      `  ${targetDir}`,
      'This folder was left as it was that day, as a backup. The app no longer writes here.',
      'To free space, you can delete this folder once you have seen your committees in the new folder.',
      '',
    ].join('\r\n');
    fs.writeFileSync(path.join(legacyDir, MOVED_NOTE), note, 'utf8');
  } catch (e) {
    notes.push(`  Uyarı: eski klasöre taşındı notu yazılamadı / could not write the moved note into the old folder: ${e.message}`);
  }
}

// v49 T-10: klasore yazilamadigi icin acilamayan site ne yapilacagini soylesin. Doner: { tr, en } ya da null (baska hata). Port izni
// (listen EACCES) klasorle ilgili degildir. path yoksa (ENOSPC yazarken gelebilir) klasor yolu fallbackDir'den
const FOLDER_CODES = new Set(['EPERM', 'EACCES', 'EROFS', 'ENOSPC', 'EDQUOT']);
export function folderProblem(e, fallbackDir = '') {
  if (!e || !FOLDER_CODES.has(e.code) || e.syscall === 'listen' || e.syscall === 'bind') return null;
  const dir = fallbackDir || (typeof e.path === 'string' && e.path ? path.dirname(e.path) : '');
  const full = e.code === 'ENOSPC' || e.code === 'EDQUOT';
  return {
    tr: `Veri klasörüne yazılamıyor${full ? ' (diskte yer kalmamış)' : ''}: diskteki boş yere ve virüs koruyucunun klasör korumasına bakıp Zorby Map'i yeniden açın${dir ? `. Klasör: ${dir}` : '.'}`,
    en: `The data folder cannot be written to${full ? ' (the disk is full)' : ''}: check the free disk space and your antivirus folder protection, then start Zorby Map again${dir ? `. Folder: ${dir}` : '.'}`,
  };
}

// Yarida kalmis kopyalarin gecici ve kenara alinmis klasorleri (yalniz bu dosyanin olusturdugu ad kalibi)
function cleanStaging(targetDir) {
  const parent = path.dirname(targetDir);
  const prefix = `${STAGING_PREFIX}${path.basename(targetDir)}-`;
  let names = [];
  try { names = fs.readdirSync(parent); } catch { return; }
  for (const n of names) {
    if (n.startsWith(prefix)) { try { fs.rmSync(path.join(parent, n), { recursive: true, force: true }); } catch { /* kilitli */ } }
  }
}

function fallback(legacy, notes, e) {
  notes.push(`  Uyarı: komiteler yeni klasöre taşınamadı, bu açılışta eski klasör kullanılıyor; bir sonraki açılışta yeniden denenecek. (${e.message})`);
  notes.push('  Warning: committees could not be moved to the new folder; the old folder is used this time and the move will be tried again next start.');
  return { dir: legacy, moved: false, notes };
}

// Hicbir sey yazmadan: prepareDataHome hangi klasorle calisacak (SPEC-v23 geri yukleme sorusu ve tools/yedek.mjs).
// Doner: { dir, pending, old }
//   pending: eski klasordeki komiteler henuz tasinmadi (ya da okunamadi); sunucu once tasimayi dener, tasiyamazsa eski
//   klasorle calisir. dir o zaman eski klasordur.
//   old: eski klasorde komite varsa { dir, newestAt (en yeni oturum dosyasinin zamani, bilinmiyorsa 0), moved } ya da null
export function peekDataHome({ legacyDir = LEGACY_DATA_DIR, targetDir = localDataDir() } = {}) {
  const legacy = path.resolve(legacyDir);
  if (!targetDir || path.resolve(targetDir) === legacy) return { dir: legacy, pending: false, old: null };
  const target = path.resolve(targetDir);
  let targetHas;
  try { targetHas = hasCommittees(target); } catch { return { dir: legacy, pending: true, old: null }; }
  let legacyHas;
  try {
    legacyHas = hasFiles(legacy, SKIP_IN_LEGACY) && hasCommittees(legacy);
  } catch {
    const known = targetHas || !!readJson(path.join(target, SOURCE_MARK));
    return known ? { dir: target, pending: false, old: null } : { dir: legacy, pending: true, old: { dir: legacy, newestAt: newestSessionMtime(legacy), moved: false } };
  }
  if (!legacyHas) return { dir: target, pending: false, old: null };
  const old = { dir: legacy, newestAt: newestSessionMtime(legacy), moved: !!movedRecord(legacy, target) };
  if (!targetHas && !old.moved) return { dir: legacy, pending: true, old };
  return { dir: target, pending: false, old };
}

// Kullanilacak veri klasorunu belirler, gerekiyorsa eski klasoru bir kez kopyalar.
// Donen: { dir, moved, notes: [iki dilli satirlar] }. Eski ya da yeni klasor baska bir sunucunun kilidindeyse
// DataDirLockedError. legacyDir/targetDir/now/faults/lockOptions: testler icin.
export function prepareDataHome({
  legacyDir = LEGACY_DATA_DIR,
  targetDir = localDataDir(),
  now = () => Date.now(),
  faults = null,
  lockOptions = { heartbeatMs: 24 * 60 * 60 * 1000 },
} = {}) {
  const notes = [];
  if (!targetDir) return { dir: path.resolve(legacyDir), moved: false, notes };
  const legacy = path.resolve(legacyDir);
  const target = path.resolve(targetDir);
  if (legacy === target) return { dir: target, moved: false, notes };

  let legacyHas;
  try {
    legacyHas = hasFiles(legacy, SKIP_IN_LEGACY);
  } catch (e) {
    // Eski klasor var ama okunamiyor (izin, OneDrive saglayicisi, kirik bag). Tasima daha once yapildiysa (yeni yerde
    // komite ya da kaynak isareti var) yeni yerle devam edilir; yoksa bos sayilmaz, bugunku gibi eski klasorle calisilir
    let targetHas = false;
    try { targetHas = hasCommittees(target) || !!readJson(path.join(target, SOURCE_MARK)); } catch { targetHas = false; }
    if (targetHas) {
      notes.push(`  Not: eski veri klasörü okunamadı, yeni klasörle devam ediliyor (${e.message}): ${legacy}`);
      notes.push(`  Note: the old data folder could not be read; continuing with the new folder: ${legacy}`);
      return { dir: target, moved: false, notes };
    }
    return fallback(legacy, notes, e);
  }
  if (!legacyHas) return { dir: target, moved: false, notes };

  let targetHas;
  try { targetHas = hasCommittees(target); } catch (e) { return fallback(legacy, notes, e); }
  const record = movedRecord(legacy, target);

  if (targetHas) {
    if (!record) {
      notes.push(`  Uyarı: eski veri klasöründe taşınmamış komiteler var, yeni klasörde de komite olduğu için birleştirilmedi: ${legacy}`);
      notes.push(`  Warning: the old data folder has committees that were not moved; the new folder already has committees, so nothing was merged: ${legacy}`);
      notes.push('  Eski klasörü açmak için / To open the old folder: ZORBY_DATA_DIR ortam değişkeni / environment variable.');
    } else if (newestSessionMtime(legacy) > Number(record.at || 0) + STALE_SLACK_MS) {
      notes.push(`  Uyarı: eski veri klasöründe taşımadan sonra değişmiş komite var (eski bir sürüm mü çalıştırıldı?): ${legacy}`);
      notes.push(`  Warning: a committee in the old data folder changed after the move (was an older version run?): ${legacy}`);
    }
    return { dir: target, moved: false, notes };
  }

  // Yeni yerde komite yok: eski klasoru kilitle, yeni yerde calisan sunucu olmadigini yokla, sonra kopyala.
  // Kilit tutulamazsa (eski ya da yeni klasorle bir sunucu calisiyor) hata yukari gider.
  const lock = acquireDataLock(legacy, lockOptions);
  try {
    if (fs.existsSync(target)) acquireDataLock(target, lockOptions).release(); // yeni yerde calisan sunucu var mi
    cleanStaging(target);
    if (record) {
      notes.push(`  Not: eski klasör ${new Date(Number(record.at) || 0).toISOString().slice(0, 10)} tarihinde ${record.host || '?'} bilgisayarında taşınmıştı; yeni yer burada boş olduğu için yeniden kopyalandı.`);
      notes.push(`  Note: the old folder was moved before on ${record.host || '?'}; the new place is empty on this computer, so it was copied again.`);
    }
    let info;
    try { info = copyVerified(legacy, target, { now, faults }); } catch (e) { return fallback(legacy, notes, e); }
    writeMarkers(legacy, target, info, now, notes);
    notes.push(`  Komiteler OneDrive dışındaki yeni klasöre kopyalandı (${info.files} dosya, ${sizeText(info.bytes)}). Eski klasör yedek olarak duruyor: ${legacy}`);
    notes.push(`  Committees were copied to the new folder outside OneDrive (${info.files} files, ${sizeText(info.bytes)}). The old folder stays as a backup: ${legacy}`);
    return { dir: target, moved: true, notes };
  } finally {
    lock.release();
  }
}
