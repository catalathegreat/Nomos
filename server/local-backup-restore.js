// Komitelerin bu bilgisayardaki ikinci yedegi: geri yukleme (SPEC-v23). Kurgusal Model BM kriz haritasi; zararsiz egitim
// yazilimi. Yazma, dogrulama ve listeleme server/local-backup-core.js'te; soran araclar tools/yedek.mjs ve baslatici.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { acquireDataLock, LOCK_FILE } from './lock.js';
import { verifyBackup, hasCommittees, freeBytes, badBackup, LocalBackupError } from './local-backup-core.js';

const STAGING_PREFIX = '.geri-yukleniyor-';
// Komitesiz klasorde durabilecekler: geri yuklemeden sonra da yerinde kalsin (onbellek yeniden inmesin, anahtar degismesin)
const CARRY = ['icon-cache', 'terrain-cache', 'kurulum-anahtari.txt', '.tasindi-kaynak.json'];
const MIN_FREE_BYTES = 64 * 1024 * 1024;
const BUSY = new Set(['EBUSY', 'EPERM', 'EACCES']);
const pad = (n) => String(n).padStart(2, '0');

function stampLocal(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
}

// Windows'ta (antivirus, acik Dosya Gezgini) yeniden adlandirma gecici olarak reddedilebilir
function renameRetry(from, to) {
  for (let i = 0; ; i++) {
    try { fs.renameSync(from, to); return; } catch (e) {
      if (!BUSY.has(e.code) || i >= 7) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25 * 2 ** i);
    }
  }
}

// Yalniz bos klasorleri kaldirir (dosya olan klasor oldugu gibi kalir). Doner: klasor kalkti mi
function removeEmptyDirs(dir) {
  let empty = true;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!e.isDirectory() || !removeEmptyDirs(path.join(dir, e.name))) empty = false;
  }
  if (empty) fs.rmdirSync(dir);
  return empty;
}

const notEmpty = (target) => new LocalBackupError(`Veri klasöründe komite var, üstüne yazılmaz: ${target}`,
  `The data folder already has committees and is not overwritten: ${target}`, 'ZORBY_NOT_EMPTY');

// Geri yuklemenin kenara aldigi klasorler ("<klasor>-onceki-<zaman>", icinde komite olanlar), en yenisi basta. Geri yukleme
// tam iki yeniden adlandirmanin arasinda kesilirse eski veri yalniz oradadir.
export function asideFolders(dataDir) {
  const target = path.resolve(dataDir);
  const parent = path.dirname(target);
  let names;
  try { names = fs.readdirSync(parent, { withFileTypes: true }); } catch { return []; }
  return names.filter((e) => e.isDirectory() && e.name.startsWith(`${path.basename(target)}-onceki-`) && hasCommittees(path.join(parent, e.name)))
    .map((e) => path.join(parent, e.name)).sort().reverse();
}

// Yedegi dogrulayarak staging klasorune acar. Doner: verifyBackup sonucu
async function unpack(file, staging, minFreeBytes) {
  let out = null;
  const open = async (rel) => {
    const abs = path.join(staging, ...rel.split('/'));
    const back = path.relative(staging, abs);
    if (!back || back.startsWith('..') || path.isAbsolute(back)) throw badBackup('yol dışı dosya', 'a file outside the folder');
    await fsp.mkdir(path.dirname(abs), { recursive: true, mode: 0o700 });
    return fsp.open(abs, 'wx', 0o600);
  };
  try {
    return await verifyBackup(file, {
      onManifest: async (manifest, bytes) => {
        if (await freeBytes(staging) - bytes < minFreeBytes) {
          throw new LocalBackupError('Geri yüklemek için diskte yeterli boş yer yok', 'Not enough free disk space to restore', 'ZORBY_NO_SPACE');
        }
      },
      onFile: async (rel, chunk) => {
        if (chunk === null) {
          await out.sync();
          await out.close();
          out = null;
          return;
        }
        if (!out) out = await open(rel);
        let at = 0;
        while (at < chunk.length) at += (await out.write(chunk, at, chunk.length - at, null)).bytesWritten;
      },
    });
  } finally {
    if (out) await out.close().catch(() => {});
  }
}

// Yedegi veri klasorune geri yukler. Hicbir sey silinmez:
// - veri klasorunde komite varsa ve moveAside degilse ZORBY_NOT_EMPTY (dokunulmaz);
// - moveAside ile mevcut klasor oldugu gibi "<klasor>-onceki-<zaman>" adina TASINIR;
// - veri klasorunun kilidi baska surecteyse (sunucu calisiyor) DataDirLockedError.
// Once butun yedek dogrulanarak veri klasorunun yanindaki gecici klasore acilir, sonra yeniden adlandirmayla yerine
// konur; herhangi bir adim duserse veri klasoru eski halindedir. Doner: { counts, createdAt, aside, files, unreadable }
export async function restoreBackup({
  file, dataDir, moveAside = false, now = Date.now(), minFreeBytes = MIN_FREE_BYTES, faults = null,
}) {
  const target = path.resolve(dataDir);
  const inside = path.relative(target, path.resolve(file));
  if (inside && !inside.startsWith('..') && !path.isAbsolute(inside)) {
    throw new LocalBackupError('Yedek dosyası veri klasörünün içinde; önce başka bir klasöre taşıyın', 'The backup file is inside the data folder; move it to another folder first', 'ZORBY_NESTED');
  }
  if (!moveAside && hasCommittees(target)) throw notEmpty(target);
  const parent = path.dirname(target);
  const existed = fs.existsSync(target);
  const lock = acquireDataLock(target, { heartbeatMs: 24 * 60 * 60 * 1000 });
  const base = `${STAGING_PREFIX}${path.basename(target)}-`;
  const staging = path.join(parent, `${base}${process.pid}-${crypto.randomBytes(4).toString('hex')}`);
  let swapped = false;
  try {
    // Yarida kesilmis eski geri yuklemenin klasoru (kilit bizde: baska geri yukleme surmuyor)
    for (const n of fs.readdirSync(parent)) {
      if (n.startsWith(base)) { try { fs.rmSync(path.join(parent, n), { recursive: true, force: true }); } catch { /* kilitli */ } }
    }
    fs.mkdirSync(staging, { mode: 0o700 });
    const res = await unpack(file, staging, minFreeBytes);
    fs.mkdirSync(path.join(staging, 'sessions'), { recursive: true });
    if (faults && faults.beforeSwap) await faults.beforeSwap(staging, target);
    const full = hasCommittees(target);
    if (full && !moveAside) throw notEmpty(target);
    if (!lock.check()) throw new LocalBackupError('Veri klasörünün kilidi kaybedildi; geri yüklenmedi', 'The lock of the data folder was lost; nothing was restored', 'ZORBY_LOCK_LOST');
    // Kilit yeni klasore de yazilir: yer degistirme sirasinda ve sonrasinda klasor bizim
    fs.copyFileSync(path.join(target, LOCK_FILE), path.join(staging, LOCK_FILE));
    let aside = `${target}-onceki-${stampLocal(now)}`;
    for (let i = 2; fs.existsSync(aside); i++) aside = `${target}-onceki-${stampLocal(now)} (${i})`;
    renameRetry(target, aside);
    try {
      if (faults && faults.betweenRenames) faults.betweenRenames(staging, target);
      renameRetry(staging, target);
      swapped = true;
    } catch (e) {
      try { renameRetry(aside, target); } catch (e2) {
        throw new LocalBackupError(`Geri yükleme yarıda kaldı. Önceki klasörünüz burada duruyor: ${aside} (${e2.message})`,
          `The restore stopped halfway. Your previous folder is here: ${aside} (${e2.message})`, 'ZORBY_SWAP');
      }
      throw e;
    }
    let gone = false;
    try {
      fs.unlinkSync(path.join(aside, LOCK_FILE));
      if (!full) {
        for (const n of CARRY) {
          if (fs.existsSync(path.join(aside, n)) && !fs.existsSync(path.join(target, n))) fs.renameSync(path.join(aside, n), path.join(target, n));
        }
        gone = removeEmptyDirs(aside); // yalniz bos klasorlerden ibaretse
      }
    } catch { /* kenardaki klasor oldugu gibi kalir, yolu soylenir */ }
    return { counts: res.manifest.counts, createdAt: res.manifest.createdAt, aside: gone ? '' : aside, files: res.files.length, unreadable: Number(res.manifest.counts.unreadable) || 0 };
  } finally {
    lock.release();
    if (!swapped) {
      try { fs.rmSync(staging, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); } catch { /* sonraki geri yukleme siler */ }
      // Yalniz kilit icin olusturulan bos veri klasoru geride kalmasin
      if (!existed) { try { fs.rmdirSync(target); } catch { /* bos degil */ } }
    }
  }
}
