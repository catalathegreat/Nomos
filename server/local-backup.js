// Komitelerin bu bilgisayardaki ikinci yedegi: yer, acik/kapali karari ve zamanlama (SPEC-v23). Kurgusal Model BM kriz
// haritasi; zararsiz egitim yazilimi. Dosya isleri server/local-backup-core.js'te; yazma ve dogrulama ayri is
// parcaciginda (server/local-backup-worker.js), olay dongusunu durdurmaz.
//
// Kullanici karari (24 Kasim 2026): "komiteler her serveri acan bilgisayarin kendisinde bir yerde yedeklensin ve
// kaydedilsin simdilik, bir servera gecene kadar boyle idare etsin bi".
//
// Yer (defaultBackupDir): ev klasorunun kokunde gorunur "Zorby Map Yedekleri" (Linux'ta zorby-map-yedekler). Belgeler ve
// Masaustu kullanilmaz: OneDrive/iCloud esitleyebilir (sifre ozetleri buluta gitmesin, dosya kilidi olmasin). Ev klasorunun
// kendisi esitleniyorsa yerel bir yer (Windows LOCALAPPDATA; Unix XDG_*, son care /Users/Shared ya da /var/tmp).
// Acik mi (resolveLocalBackup):
//   ZORBY_BACKUP_DIR=0/off/kapali            kapali
//   ZORBY_BACKUP_DIR=<mutlak yol>            o klasore (her kurulumda)
//   startServer({ dataDir }) / ZORBY_DATA_DIR / NODE_ENV=production    kapali (testler, duman, sunucu kurulumlari)
//   aksi halde (baslatici ve npm start, varsayilan veri klasoru)       acik, varsayilan yere
// Yedek klasoru veri klasorunun icinde, ustunde ya da ayniysa reddedilir (iki dilli uyari; sunucu calisir).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { listBackups, isBackupFileName, sourceOf, tmpFileName, whenText, MIN_FREE_BYTES } from './local-backup-core.js';

export const BACKUP_FOLDER = 'Zorby Map Yedekleri';
export const BACKUP_FOLDER_LINUX = 'zorby-map-yedekler';
export const LOCAL_BACKUP_INTERVAL_MS = 30 * 60 * 1000;
export const LOCAL_BACKUP_TICK_MS = 5 * 60 * 1000;
// Arsivleme ve silmeden onceki yedek icin en cok bu kadar beklenir (istemcinin islem suresi 20 sn)
export const BEFORE_MOVE_TIMEOUT_MS = 10 * 1000;
export const FINAL_TIMEOUT_MS = 5 * 1000;
// Degisiklik yokken son yedek bu aralikla (ve acilista) bastan sona okunup dogrulanir: diskte bozulduysa yenisi alinir
export const RECHECK_MS = 24 * 60 * 60 * 1000;

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WORKER = new URL('./local-backup-worker.js', import.meta.url);
const OFF_RE = /^(0|off|kapali|kapalı|false|no|hayir|hayır)$/i;

// ---------------------------------------------------------------- yer

const pathOf = (platform) => (platform === 'win32' ? path.win32 : path.posix);

const SYNCED_RE = /^(onedrive( - .*)?|dropbox( \(.*\))?|google drive|googledrive|my drive|drive['’][ıi]m|icloud ?drive|mobile documents|cloudstorage|pcloud ?drive|nextcloud|owncloud|seafile|mega|megasync( downloads)?|box ?sync|synologydrive|proton ?drive|yandex\.?disk)$/i;

// Yol, buluta esitlenen bir klasorun icinde mi? (OneDrive ortam degiskenleri ve bilinen klasor adlari). Kullanici adi ad
// kalibina girmez: C:\Users\dropbox ya da /home/nextcloud bir hesabin ev klasorudur.
export function isSyncedPath(p, env = process.env, platform = process.platform, home = '') {
  const P = pathOf(platform);
  const norm = (s) => (platform === 'win32' ? P.resolve(s).toLowerCase() : P.resolve(s));
  const me = norm(p);
  for (const k of ['OneDrive', 'OneDriveConsumer', 'OneDriveCommercial']) {
    const root = env[k] ? norm(env[k]) : '';
    if (root && (me === root || me.startsWith(root + P.sep))) return true;
  }
  const parts = me.split(P.sep);
  let user = -1; // ev klasorunun son parcasi (kullanici adi)
  if (home) {
    const h = norm(home).split(P.sep);
    if (/^(users|home)$/i.test(h[h.length - 2] || '') && h.every((x, i) => x === parts[i])) user = h.length - 1;
  }
  return parts.some((x, i) => i !== user && SYNCED_RE.test(x));
}

// Unix'te ev klasoru esitleniyorsa son care: makinenin ortak yerel klasorunde kullanicinin kendi klasoru. Baskasinin
// actigi ya da baglanti olan klasor kullanilmaz (klasor 0700, dosyalar 0600 yazilir). null: kullanilamaz
function lastResortDir(platform, home, lstat, uid) {
  if (platform === 'win32' || !home) return null;
  const who = path.posix.basename(home).replace(/[^A-Za-z0-9._-]/g, '_') || 'ev';
  const dir = platform === 'darwin' ? `/Users/Shared/${BACKUP_FOLDER} - ${who}` : `/var/tmp/${BACKUP_FOLDER_LINUX}-${who}`;
  try {
    const st = lstat(dir);
    return st.isDirectory() && (uid === null || st.uid === uid) ? dir : null;
  } catch (e) { return e.code === 'ENOENT' ? dir : null; }
}

// Varsayilan yedek klasoru ya da null (yerel, esitlenmeyen yer bulunamadi). Ev klasorunun kendisi esitleniyorsa yerel
// uygulama klasorlerine bakilir; veri klasorunun ustune ya da yanindaki ZorbyMap klasorune dusmez.
export function defaultBackupDir(env = process.env, platform = process.platform, home = os.homedir(), {
  lstat = fs.lstatSync, uid = typeof process.getuid === 'function' ? process.getuid() : null,
} = {}) {
  const P = pathOf(platform);
  const list = [];
  if (home) list.push(P.join(home, platform === 'linux' ? BACKUP_FOLDER_LINUX : BACKUP_FOLDER));
  if (platform === 'win32') { if (env.LOCALAPPDATA) list.push(P.join(env.LOCALAPPDATA, BACKUP_FOLDER)); } else {
    for (const k of ['XDG_STATE_HOME', 'XDG_DATA_HOME']) if (env[k]) list.push(P.join(env[k], BACKUP_FOLDER_LINUX));
  }
  return list.find((p) => P.isAbsolute(p) && !isSyncedPath(p, env, platform, home)) || lastResortDir(platform, home, lstat, uid);
}

// Var olan en derin ustunun gercek yolu + kalan parca (baglanti uzerinden ic ice gecme de gorulsun)
function realish(p) {
  let head = path.resolve(p);
  const tail = [];
  for (;;) {
    try { return path.join(fs.realpathSync.native(head), ...tail); } catch {
      const up = path.dirname(head);
      if (up === head) return path.resolve(p);
      tail.unshift(path.basename(head));
      head = up;
    }
  }
}

// Iki klasor ayni mi ya da biri otekinin icinde mi?
export function nestedDirs(a, b, platform = process.platform) {
  const norm = (s) => {
    const r = realish(s);
    return platform === 'win32' || platform === 'darwin' ? r.toLowerCase() : r;
  };
  const x = norm(a);
  const y = norm(b);
  const within = (c, p) => c === p || c.startsWith(p.endsWith(path.sep) ? p : p + path.sep);
  return within(x, y) || within(y, x);
}

// Acik/kapali karari. explicitData: veri klasoru elle verildi (startServer dataDir / ZORBY_DATA_DIR).
// Doner: { enabled, dir, isDefault, reason, notes: [[tr, en]] }
// reason: '' | 'off' | 'explicit-data' | 'production' | 'relative' | 'nested' | 'no-place'
export function resolveLocalBackup({ dataDir, explicitData = false, env = process.env, platform = process.platform, home = os.homedir() }) {
  const off = (reason, notes = []) => ({ enabled: false, dir: null, isDefault: false, reason, notes });
  const notes = [];
  const raw = String(env.ZORBY_BACKUP_DIR ?? '').trim();
  if (OFF_RE.test(raw)) return off('off');
  let dir;
  if (raw) {
    const given = /^~[\\/]/.test(raw) && home ? path.join(home, raw.slice(2)) : raw;
    if (!path.isAbsolute(given)) {
      return off('relative', [[`Uyarı: ZORBY_BACKUP_DIR tam yol olmalı, ikinci yedek alınmıyor: ${raw}`,
        `Warning: ZORBY_BACKUP_DIR must be a full path; no second backup is taken: ${raw}`]]);
    }
    dir = path.resolve(given);
  } else {
    if (explicitData) return off('explicit-data');
    if (String(env.NODE_ENV || '').trim() === 'production') return off('production');
    dir = defaultBackupDir(env, platform, home);
    if (dir && platform !== 'win32' && /^\/(var\/tmp|Users\/Shared)\//.test(dir)) {
      notes.push([`Uyarı: ev klasörü buluta eşitlendiği için ikinci yedek şuraya yazılıyor: ${dir}  Sistem bu klasörü zamanla temizleyebilir; kalıcı bir yer için ZORBY_BACKUP_DIR verin.`,
        `Warning: the home folder is synced to a cloud, so the second backup is written here: ${dir}  The system may clean this folder over time; set ZORBY_BACKUP_DIR for a permanent place.`]);
    }
    if (!dir) {
      return off('no-place', [['Uyarı: ikinci yedek için eşitlenmeyen yerel bir klasör bulunamadı, yedek alınmıyor. ZORBY_BACKUP_DIR ile bir klasör verin.',
        'Warning: no local folder that is not synced was found for the second backup, so none is taken. Set a folder with ZORBY_BACKUP_DIR.']]);
    }
  }
  if (dataDir && nestedDirs(dir, dataDir, platform)) {
    return off('nested', [[`Uyarı: yedek klasörü ile veri klasörü iç içe, ikinci yedek alınmıyor. Yedek: ${dir}  Veri: ${dataDir}`,
      `Warning: the backup folder and the data folder are inside one another, so no second backup is taken. Backup: ${dir}  Data: ${dataDir}`]]);
  }
  return { enabled: true, dir, isDefault: !raw, reason: '', notes };
}

// ---------------------------------------------------------------- neden ve metinler

const REASONS = {
  space: ['bu bilgisayarın diskinde yer kalmadı (en az 500 MB boş yer gerekir)', 'the disk of this computer is full (at least 500 MB of free space is needed)'],
  denied: ['yedek klasörüne yazılamıyor', 'the backup folder cannot be written to'],
  missing: ['yedek klasörü bulunamadı (çıkarılmış bir disk olabilir)', 'the backup folder was not found (perhaps a removed disk)'],
  big: ['veri tek bir yedek dosyasına sığmıyor', 'the data does not fit into a single backup file'],
  verify: ['yazılan yedek doğrulanamadı ve silindi', 'the written backup could not be verified and was deleted'],
  source: ['veri klasöründeki komite dosyaları okunamıyor (disk ya da izin sorunu olabilir)', 'the committee files in the data folder cannot be read (perhaps a disk or permission problem)'],
  moving: ['yedek alınırken komiteler taşınıyordu', 'committees were being moved while the backup was taken'],
  partial: ['veri klasöründeki bazı dosyalar okunamadı (disk ya da izin sorunu olabilir)', 'some files in the data folder could not be read (perhaps a disk or permission problem)'],
  damaged: ['son yedek dosyası diskte bozulmuş bulundu ve yenisi alındı; diski denetleyin', 'the last backup file was found damaged on the disk and a new one was taken; check the disk'],
  other: ['beklenmeyen bir hata oldu', 'an unexpected error happened'],
};
const CODE_REASON = {
  ENOSPC: 'space', EDQUOT: 'space', ZORBY_NO_SPACE: 'space',
  EACCES: 'denied', EPERM: 'denied', EROFS: 'denied', EBUSY: 'denied', EEXIST: 'denied', ENOTDIR: 'denied',
  ENOENT: 'missing', ENODEV: 'missing', ENXIO: 'missing', EIO: 'missing',
  ZORBY_ZIP_TOO_BIG: 'big', ZORBY_VERIFY: 'verify', ZORBY_SOURCE: 'source', ZORBY_MOVING: 'moving',
  ZORBY_PARTIAL: 'partial', ZORBY_DAMAGED: 'damaged',
};
// Hata -> kullaniciya giden kisa neden. Hata metni (yol tasiyabilir) istemciye hic gitmez.
export function reasonOf(code) {
  const key = CODE_REASON[code] || 'other';
  return { key, tr: REASONS[key][0], en: REASONS[key][1] };
}

// Kriz Masasina bir kez giden uyari (soket 'notice'): yol, komite adi ya da kodu tasimaz
export function failureNotice(reason) {
  if (reason.key === 'partial') {
    return {
      code: 'localBackupFailed',
      message: `Sunucu bilgisayarındaki ikinci yedek eksik alındı: ${reason.tr}. Okunabilen her şey yedekte; eski yedekler duruyor. Sunucunun açıldığı pencere dosyaların adını yazar.`,
      messageEn: `The second backup on the server computer is incomplete: ${reason.en}. Everything readable is in it and the earlier backups are kept. The window the server was started from names the files.`,
    };
  }
  if (reason.key === 'damaged') {
    return {
      code: 'localBackupFailed',
      message: `Sunucu bilgisayarındaki ikinci yedek: ${reason.tr}.`,
      messageEn: `Second backup on the server computer: ${reason.en}.`,
    };
  }
  return {
    code: 'localBackupFailed',
    message: `Sunucu bilgisayarındaki ikinci yedek alınamadı: ${reason.tr}. Komiteler kaydedilmeye devam ediyor; yedek birkaç dakikada bir yeniden denenecek.`,
    messageEn: `The second backup on the server computer could not be taken: ${reason.en}. Committees are still being saved; the backup will be retried every few minutes.`,
  };
}

// Baslatici ve npm start penceresindeki tek satir (iki dilli)
export function offLine(reason) {
  const why = {
    off: 'ZORBY_BACKUP_DIR', 'explicit-data': 'ZORBY_DATA_DIR', production: 'NODE_ENV=production', relative: 'ZORBY_BACKUP_DIR',
    nested: 'veri klasörüyle iç içe / nested with the data folder', 'no-place': 'yerel klasör bulunamadı / no local folder found',
  }[reason] || '';
  return `  Yedek klasörü / Backup folder: kapalı / off${why ? ` (${why})` : ''}`;
}
export function folderLine(lb) {
  if (!lb || !lb.enabled) return offLine(lb && lb.reason);
  const { latest, others } = lb.info();
  let last = 'henüz yedek yok / no backup yet';
  if (latest) last = `son yedek / last backup: ${whenText(latest.createdAt)}`;
  else if (others) last = `bu kurulumun yedeği henüz yok, klasörde ${others} yedek var / no backup of this installation yet, ${others} backup(s) in the folder`;
  return `  Yedek klasörü / Backup folder: ${lb.dir} (${last})`;
}

// ---------------------------------------------------------------- is parcacigi

function appVersion() {
  try { return String(JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version || '0'); } catch { return '0'; }
}

// createBackup'i ayri is parcaciginda calistirir. Doner: { promise, cancel() }
export function runInWorker(options) {
  let worker = null;
  const promise = new Promise((resolve, reject) => {
    worker = new Worker(WORKER, { workerData: options, execArgv: [] });
    worker.once('message', (m) => {
      if (m && m.ok) resolve(m.result);
      else reject(Object.assign(new Error((m && m.error && m.error.message) || 'yedek is parcacigi'), m && m.error));
    });
    worker.once('error', reject);
    worker.once('exit', (code) => reject(Object.assign(new Error(`yedek iş parçacığı kapandı / backup worker exited (${code})`), { code: 'ZORBY_WORKER' })));
  });
  return { promise, cancel: () => (worker ? worker.terminate() : undefined) };
}

// ---------------------------------------------------------------- zamanlayici

// policy: resolveLocalBackup sonucu. db: createDb (flush icin). canWrite: kilit (kayipsa yedek alinmaz).
// run(options) -> { promise, cancel } (testler sahtesini verir). options: createBackup'a ek ayarlar (testler).
export function createLocalBackup({
  dataDir, policy, db = null, canWrite = null, now = () => Date.now(), intervalMs = LOCAL_BACKUP_INTERVAL_MS,
  tickMs = LOCAL_BACKUP_TICK_MS, run = runInWorker, options = {}, log = (l) => console.log(l), warn = (l) => console.error(l),
}) {
  const source = sourceOf(dataDir);
  const version = appVersion();
  const enabled = !!(policy && policy.enabled);
  const dir = enabled ? policy.dir : null;
  let latest = null; // { name, createdAt, counts, unreadable }
  let others = 0; // klasordeki baska kaynaklarin yedekleri (acilista sayilir)
  let checkedAt = -Infinity; // son yedegin en son dogrulandigi an
  let failure = null; // { reason, at, until? } until: bu ana kadar basarili yedek de kaldirmaz
  let running = null; // suren yedek: { promise, cancel, tmp }
  let cancelling = null; // sure doldu: is parcacigi durduruluyor ve gecici dosya siliniyor
  let timer = null;
  let stopped = false; // kapanis basladi: yalniz son yedek alinir
  let dead = false; // kapanis suresi doldu: yeni yedek baslamaz
  let failListener = null;

  // Acilista klasordeki son yedek (satirda ve bilgide gorunur); yedek bu listeyi kendisi de okur
  const ready = enabled
    ? listBackups(dir).then((l) => {
      others = l.filter((x) => x.source !== source).length;
      const b = l.find((x) => x.source === source && isBackupFileName(x.name));
      if (!latest && b) latest = { name: b.name, createdAt: b.createdAt, counts: b.counts, unreadable: b.unreadable };
    }).catch(() => {})
    : Promise.resolve();

  // Kriz Masasi bildirimi: basarisizlik basinda uyari, duzelince null
  function tell(notice) {
    if (!failListener) return;
    try { failListener(notice); } catch (e) { warn(`[yedek] bildirim: ${e.message}`); }
  }

  // Bildirim bir kez; nedeni degisirse (ornegin alinamiyordan eksige) yalniz konsol ve ayrinti kutusu yenilenir
  function setFailure(reason, line, until = 0) {
    const first = !failure;
    const changed = first || failure.reason.key !== reason.key;
    failure = { reason, at: now(), until };
    if (changed) warn(line);
    if (first) tell(failureNotice(reason));
  }

  function fail(e) {
    const reason = reasonOf(e && e.code);
    setFailure(reason, `[yedek] İkinci yedek alınamadı (${reason.tr}): ${e && e.message} / The second backup could not be taken (${reason.en}): ${(e && e.messageEn) || (e && e.message)}`);
  }

  async function once(opts) {
    // Bekleyen kayitlar once diske (kapanista zaten yazildi)
    if (!opts.final && db && typeof db.flush === 'function') await db.flush({ timeoutMs: 2000 }).catch(() => {});
    if (dead || (stopped && !opts.final)) return { made: false, reason: 'stopped', latest };
    const tmp = tmpFileName(source);
    const verifyLatest = !!opts.verify && Math.abs(now() - checkedAt) >= RECHECK_MS;
    const job = run({
      dataDir: path.resolve(dataDir), dir, now: now(), appVersion: version, tmpName: tmp, privateDir: !!policy.isDefault,
      minFreeBytes: MIN_FREE_BYTES, ...options, force: !!opts.force, verifyLatest,
    });
    const dropTmp = () => fs.promises.rm(path.join(dir, tmp), { force: true, maxRetries: 5, retryDelay: 40 }).catch(() => {});
    running.cancel = () => {
      running.cancelled = true;
      return Promise.resolve(job.cancel()).catch(() => {}).then(dropTmp);
    };
    let res;
    try { res = await job.promise; } catch (e) {
      await dropTmp(); // is parcacigi beklenmedik bicimde kapandiysa gecici dosyayi silemedi (bu surec yasadikca baskasi da silmez)
      throw e;
    }
    if (res.latest) latest = res.latest;
    if (res.made || res.verified) checkedAt = now();
    const missing = res.latest && res.reason !== 'empty' ? res.latest.unreadable || 0 : 0;
    if (missing) {
      const reason = reasonOf('ZORBY_PARTIAL');
      const list = (res.unread || []).slice(0, 5).join(', ');
      setFailure(reason, `[yedek] Okunamayan dosya / unreadable files: ${missing}${list ? ` (${list}${missing > 5 ? ', ...' : ''})` : ''}. Yedek eksik; bu dosyalar okunur olunca yeniden alınır / The backup is incomplete; it is taken again once they can be read`);
    } else if (res.damagedLatest) {
      const reason = reasonOf('ZORBY_DAMAGED');
      setFailure(reason, `[yedek] ${res.damagedLatest}: ${reason.tr} / ${reason.en}`, now() + RECHECK_MS);
    } else if (failure && !(failure.until > now())) {
      failure = null;
      log('[yedek] İkinci yedek yeniden alınıyor / The second backup works again');
      tell(null);
    }
    if (res.made) {
      const c = res.counts;
      log(`[yedek] ${res.name}: ${c.open + c.archived} komite yedeklendi / ${c.open + c.archived} committee(s) backed up${c.damaged ? `; kaynakta bozuk dosya / damaged at source: ${c.damaged}` : ''}${c.skipped ? `; atlanan / skipped: ${c.skipped}` : ''}`);
    }
    return res;
  }

  // Ayni anda tek yedek. Suren varsa o biter, sonra yenisi calisir (degisiklik yoksa is parcacigi hemen doner).
  // timeoutMs: cagiran en cok bu kadar bekler; cancelOnTimeout false ise yedek arkada surer.
  // Doner: sonuc, hata ya da sure asimi olursa { made: false, reason: 'error' | 'timeout' } (firlatmaz)
  let queue = Promise.resolve();
  function backup({ force = false, timeoutMs = 0, cancelOnTimeout = false, final = false, verify = false } = {}) {
    if (!enabled) return Promise.resolve({ made: false, reason: 'disabled', latest: null });
    const p = queue.then(async () => {
      if (typeof canWrite === 'function' && !canWrite()) return { made: false, reason: 'lock-lost', latest };
      running = { cancel: null, cancelled: false };
      const me = running;
      try {
        return await once({ force, final, verify });
      } catch (e) {
        if (me.cancelled) return { made: false, reason: 'cancelled', latest };
        fail(e);
        return { made: false, reason: 'error', latest };
      } finally {
        running = null;
      }
    });
    queue = p.then(() => {}, () => {});
    if (!(timeoutMs > 0)) return p;
    let t = null;
    return Promise.race([p, new Promise((resolve) => {
      t = setTimeout(async () => {
        if (cancelOnTimeout) {
          dead = true;
          if (running && running.cancel) cancelling = running.cancel();
          await cancelling;
        }
        resolve({ made: false, reason: 'timeout', latest });
      }, timeoutMs);
    })]).finally(() => clearTimeout(t));
  }

  return {
    enabled,
    dir,
    reason: policy ? policy.reason : 'off',
    notes: policy && Array.isArray(policy.notes) ? policy.notes : [],
    ready,
    backup,
    // Sunucu acilinca hemen, sonra degisiklik oldukca en cok intervalMs'de bir (son yedekten itibaren sayilir: uzun
    // sessizlikten sonraki degisiklik bir yoklama icinde yedeklenir). tickMs: yoklama araligi; degisiklik yoksa yoklama
    // yalniz dosya listesini okur. Dusen yedek bir sonraki yoklamada yeniden denenir.
    start() {
      if (!enabled || timer || stopped) return;
      if (tickMs > 0) {
        timer = setInterval(() => { if (!running && (!latest || Math.abs(now() - latest.createdAt) >= intervalMs)) backup({ verify: true }); }, tickMs);
        if (timer.unref) timer.unref();
      }
      backup({ verify: true });
    },
    // Komite arsivlenmeden ya da silinmeden once. Yetismezse islem beklemez, yedek arkada tamamlanir.
    beforeMove(timeoutMs = BEFORE_MOVE_TIMEOUT_MS) { return backup({ timeoutMs }); },
    // Duzgun kapanis: son hal yedeklenir; sure dolarsa is parcacigi durdurulur, gecici dosya silinir, eski yedekler kalir
    async final(timeoutMs = FINAL_TIMEOUT_MS) {
      stopped = true;
      if (timer) { clearInterval(timer); timer = null; }
      if (!enabled) return { made: false, reason: 'disabled', latest: null };
      const res = timeoutMs > 0 ? await backup({ timeoutMs, cancelOnTimeout: true, final: true }) : { made: false, reason: 'timeout', latest };
      if (cancelling) await cancelling;
      if (!res.made && ['timeout', 'cancelled', 'stopped'].includes(res.reason)) {
        warn('[yedek] Kapanışta ikinci yedek yetişmedi; önceki yedekler duruyor. Komiteler kaydedildi. / The second backup did not finish before shutdown; the earlier backups are kept. Committees were saved.');
        return { made: false, reason: 'timeout', latest };
      }
      return res;
    },
    // { enabled, reason, latest, others, failure }
    info() { return { enabled, reason: policy ? policy.reason : 'off', latest, others, failure }; },
    // Suren basarisizligin uyarisi ya da null (sonradan baglanan Kriz Masasi icin)
    notice() { return failure ? failureNotice(failure.reason) : null; },
    onFailure(fn) { failListener = typeof fn === 'function' ? fn : null; },
  };
}
