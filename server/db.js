// Zorby Map oturum kaliciligi: data/sessions/<id>.json
// Bellekte Map; her degisiklikten sonra 300 ms debounce ile atomik yazim (gecici dosya + rename).
// Yuklemede eski surum dosyalar bugunku semaya tazelenir (upgradeSession: normalize, bos palet).
// Her basarili yazimda session.savedAt guncellenir ve onSaved(id, savedAt) cagrilir (SPEC-v3 5: kayit durumu).
// Yazilan bayt sayisi session.savedBytes'ta durur (sayilamaz, dosyaya yazilmaz; gelistirme plani 14).
// canWrite() false donerse (veri klasorunun kilidi baska bir sunucuya gecti, server/lock.js) hicbir sey yazilmaz:
// degisiklik bellekte kalir, savedAt ilerlemez; diger sunucunun dosyalari ezilmez.
// Okunamayan oturum dosyasi <id>.json.bozuk-<zaman> olarak kenara alinir ve backups/<id>/ altindaki en yeni otomatik
// yedekten kurulur (genel denetim O-3); bilgisi recovery(id) ile Kriz Masasina gider.
// v49 T-3: dosya OKUNAMIYORSA (baska program kilitlemis, izin, disk) bozuk sayilmaz ve hicbir dosyaya dokunulmaz: komite bellekten
// cikarilmis gibi hafif kayitla durur (unread), arka planda yeniden denenir, giris ekrani nedenini soyler (unreadable).
//
// SPEC-v7 1: kriz turlarinin icerigi <dataDir>/snapshots/<id>/<turId>.json'da (server/snapshots.js, db.snapshots);
// oturum dosyasinda yalniz basliklar durur. Icerigi oturum dosyasinda tasiyan eski oturum acilista gocer (migrateRounds):
// once eski dosya migration-backup/ altina bir kez kopyalanir (silinmez), her tur dosyaya yazilip geri okunarak
// dogrulanir, en son oturum dosyasi basliklarla yeniden yazilir. Herhangi bir adim duserse oturum eski haliyle kalir
// (bellekte de: ops.js eski bicimi de okur) ve goc bir sonraki acilista yeniden denenir.
// SPEC-v7 2: archive(id) oturumu <dataDir>/archive/<id>/ altina, trash(id) <dataDir>/trash/<id>-<zaman>/ altina tasir;
// ikisi de bellekten cikarir. Arsivdeki oturum acilista yuklenmez, restoreArchived ile geri gelir.
// Gece denetimi Y-2: arsivin meta.json'u Kriz Masasi profillerinin username + passHash degerlerini de tasir; geri
// getirmede sifre once bu kucuk dosyaya karsi denetlenir (archivedAdmins), buyuk dosya yalniz sifre dogruysa eszamansiz
// okunur (readArchivedAsync). Ozeti olmayan eski arsivde ozetler ilk denemede bir kez buyuk dosyadan cikarilip yazilir.
// Arsiv kodlari ilk aramada bir kez taranip bellekte tutulur (her istekte klasor taranmaz).
//
// SPEC-v9 3: bostaki komiteyi bellekten cikarma (idleUnloadMin > 0, ZORBY_IDLE_UNLOAD_MIN; 0 = kapali, bugunku davranis).
// Odasinda soket yok (setUnloadGuard), bekleyen ya da suren kayit yok, tasinmiyor/geri getirilmiyor, kriz turu yazimi
// yok ve son erisim (jeton cozumu, kodla arama, kayit, yukleme) N dakikadan eski komite once son haliyle diske yazilir
// (yazilamazsa bellekte kalir), degistiyse yedegi alinir (beforeUnload), await'ler sirasinda erisim olmadiysa bellekten
// cikar. Bellekte hafif kayit kalir: kimlik, kod, ad, jeton ozetleri (unloadedTokens). get / getByCode / resolveToken
// komiteyi acilistaki AYNI yoldan (openText: upgradeSession, savedAt, goc, savedBytes) es zamanli yeniden yukler.
// all() yalniz bellekteki komiteleri verir (periyodik yedek cikarilmisi atlar); count() ikisini birden sayar.
//
// v19 (kullanici karari 22 Kasim: "ctrl+z icin gecmis korunsun"): Kriz Masasinin geri alma gecmisi
// <dataDir>/history/<id>.json'da (bicim ve tavan server/undo.js dump). onHistoryDump(fn) ile verilen fn(oturum) oturum
// dosyasinin JSON'u kurulurken ayni adimda cagrilir (iki dosya ayni anin halini tasir); gecmis degismediyse null doner
// ve yazilmaz. Gecmis dosyasi oturum dosyasindan SONRA yazilir: yarida kesilirse gecmis eski kalir (geri alma
// degismis varligi atlar), oturumdan ileri gitmez. Yazilamazsa oturum kaydi dusmez, iki dilli satir yazilir ve sonraki
// kayit yeniden dener. Arsiv ve cop gecmisi komiteyle tasir (history.json); geri getirme yerine koyar. Bozuk oturum
// dosyasi kopyadan ya da yedekten kurulursa gecmis silinir (yedege donus gibi). Proje dosyasi, otomatik yedek ve komite
// kopyasi gecmisi tasimaz (oturum nesnesinde degil).
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

import { joinCode, newId } from '../shared/schema.js';
import { upgradeSession } from './ops.js';
import { resolveToken as resolveTokenIn, hashToken, TOKEN_TTL_MS } from './auth.js';
import { bilingualError } from '../shared/i18n.js';
import { createRoundStore, roundHeader, headerOnly, atomicWriteSync, ROUND_ID_RE } from './snapshots.js';
import { createMediaStore } from './media.js';
import { missing, readTextRetry, readTextRetrySync } from './read-retry.js';
import { localDataDir, LEGACY_DATA_DIR } from './data-home.js';
import { monoNow } from './clock.js';

// Varsayilan veri klasoru: yerel (OneDrive disi) klasor, bulunamazsa proje data/ (data-home.js). Sunucu acilisi
// (index.js) eski klasoru bir kez kopyalar; createDb'nin varsayilani kopyalamaz.
export const DEFAULT_DATA_DIR = localDataDir() || LEGACY_DATA_DIR;
const SAVE_DELAY = 300;
// SPEC-v13 I-2: dusen yazim artan aralikla yeniden denenir (1, 2, 5, 10 sn, sonra 30 sn'de bir). Komite basina en cok
// bir bekleyen yazim vardir (kirli bayragi); yazim dustugu surece yeni degisiklik yalniz bayragi tazeler.
export const SAVE_RETRY_MS = [1000, 2000, 5000, 10000, 30000];
const ID_RE = /^s_[a-z0-9]{6,24}$/;

const BACKUP_FILE_RE = /^\d{8}-\d{6}-\d{3}\.json$/;
const TMP_FILE_RE = /\.tmp(\.2)?$/; // .2: renameWithRetry'nin ikinci gecici adi
const RECOVERY_SCAN_MAX = 20; // bozuk oturum icin denenecek en yeni yedek sayisi

// SPEC-v9 3: bostaki komiteyi bellekten cikarma. 0 kapali (kod varsayilani); aksi halde dakika, 5-1440.
export const IDLE_UNLOAD_MIN_DEFAULT = 0;
export const IDLE_UNLOAD_MIN_MIN = 5;
export const IDLE_UNLOAD_MIN_MAX = 1440;
export const IDLE_SWEEP_MS = 60 * 1000; // bos komite taramasi araligi
// Okunamayan komite bu araliklarla yeniden denenir (son deger surer)
export const UNREAD_RETRY_MS = [2000, 5000, 10000];
// Bozuk dosyanin en yeni yedegi de o an okunamiyorsa eski yedege donmeden once bu kadar deneme beklenir (yaklasik bir dakika)
export const BACKUP_WAIT_TRIES = 6;
// Ortam degiskeni: bos ya da 0 kapali; gecersiz ya da negatif kapali; 1-4 -> 5, 1440 ustu -> 1440 (index.js uyarir)
export function idleUnloadMinFromEnv(env = process.env) {
  const raw = String(env.ZORBY_IDLE_UNLOAD_MIN ?? '').trim();
  if (!raw) return IDLE_UNLOAD_MIN_DEFAULT;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(IDLE_UNLOAD_MIN_MAX, Math.max(IDLE_UNLOAD_MIN_MIN, Math.round(n)));
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
// Dosya adlarindaki zaman: 2026-11-08T10-15-30-123Z
const fileStamp = (ms = Date.now()) => new Date(ms).toISOString().replace(/[:.]/g, '-');

// Oturum dosyasinin son bilinen bayt sayisi (gelistirme plani 14): sayilamaz ozellik, JSON.stringify'a girmez; yani
// oturum dosyasina, yedege, kriz turuna ve proje dosyasina yazilmaz, delegeye giden hicbir kopyada yoktur.
// Kriz Masasi ops.js 'session:info' ile okur.
export function setSavedBytes(s, bytes) {
  if (!s || typeof s !== 'object') return;
  const n = Number.isFinite(bytes) && bytes > 0 ? Math.round(bytes) : 0;
  Object.defineProperty(s, 'savedBytes', { value: n, writable: true, configurable: true, enumerable: false });
}

function statBytes(file) {
  try { return fs.statSync(file).size; } catch { return 0; }
}

// Gecici dosyayi yazar ve diske indirir (fsync): ani kesintide rename bos ya da yarim icerige isaret etmesin (denetim D-3).
// Yazilamazsa (disk dolu) yarim dosya silinir: 10 dakikada bir denenen yedek dolu diski yarim dosyalarla daha da doldurmasin (v49)
export async function writeFileSynced(file, data) {
  const fh = await fsp.open(file, 'w');
  let ok = false;
  try {
    await fh.writeFile(data, 'utf8');
    await fh.sync();
    ok = true;
  } finally {
    await fh.close().catch((e) => { if (ok) throw e; });
    if (!ok) await fsp.unlink(file).catch(() => {});
  }
}

// Windows'ta (OneDrive, antivirus) rename gecici olarak EPERM/EBUSY verebilir: yeniden dene
export async function renameWithRetry(tmp, file) {
  const RETRY = new Set(['EPERM', 'EBUSY', 'EACCES', 'ENOTEMPTY']);
  let last = null;
  for (let i = 0; i < 8; i++) {
    try {
      await fsp.rename(tmp, file);
      return;
    } catch (e) {
      if (!RETRY.has(e.code)) throw e;
      last = e;
      await sleep(20 * 2 ** i);
    }
  }
  // Son care (SPEC-v13 I-4): ana dosyanin ustune dogrudan kopyalanmaz (yarida kalan kopya yarim dosya birakirdi).
  // Kilit cogu zaman yeni yazilan gecici dosyadadir (antivirus taramasi): icerik ikinci bir gecici ada kopyalanip
  // diske indirilir ve o ad tasinir. O da tutmazsa hata firlar; yazim dusmus sayilir ve db yeniden dener (I-2).
  const second = `${tmp}.2`;
  try {
    await fsp.copyFile(tmp, second);
    const fh = await fsp.open(second, 'r+');
    try { await fh.sync(); } finally { await fh.close(); }
    for (let i = 0; i < 3; i++) {
      try {
        await fsp.rename(second, file);
        await fsp.unlink(tmp).catch(() => {});
        return;
      } catch (e) {
        if (!RETRY.has(e.code)) throw e;
        last = e;
        await sleep(100 * (i + 1));
      }
    }
  } catch (e) {
    last = e;
  }
  await fsp.unlink(second).catch(() => {});
  throw last;
}

// Bozuk oturum dosyasi icin backups/<id>/ altindaki en yeni okunabilir otomatik yedek (server/backup.js bicimi).
// Doner: { found: { id, doc } ya da null, blocked }. blocked: bulunandan yeni bir yedek o an okunamadi (bozuk degil, kilitli).
// Yedekte jeton, kriz turu ve gunluk yoktur.
function newestBackup(backupsDir, id) {
  let names;
  let blocked = false;
  try { names = fs.readdirSync(path.join(backupsDir, id)); } catch (e) { return { found: null, blocked: !missing(e) }; }
  const list = names.filter((n) => BACKUP_FILE_RE.test(n)).sort().reverse().slice(0, RECOVERY_SCAN_MAX);
  for (const n of list) {
    let text;
    try { text = readTextRetrySync(path.join(backupsDir, id, n)); } catch (e) { if (!missing(e)) blocked = true; continue; }
    try {
      const raw = JSON.parse(text);
      if (!raw || raw.format !== 'zorby-map-backup' || raw.sessionId !== id) continue;
      if (!raw.session || typeof raw.session !== 'object' || !raw.data || typeof raw.data !== 'object') continue;
      if (!Array.isArray(raw.session.profiles) || !raw.session.profiles.length) continue;
      return { found: { id: n.slice(0, -5), doc: raw }, blocked };
    } catch { /* bu yedek de bozuk: bir oncekine bak */ }
  }
  return { found: null, blocked };
}

// Komite dosyasinin ya da yedeginin basindaki kod; okunamazsa ''. Butun dosya okunmaz
function headCode(file) {
  let fd = null;
  try {
    const head = Buffer.alloc(4096);
    fd = fs.openSync(file, 'r');
    const m = /"code"\s*:\s*"([A-Z0-9]{4,12})"/.exec(head.toString('utf8', 0, fs.readSync(fd, head, 0, head.length, 0)));
    return m ? m[1] : '';
  } catch { return ''; } finally { if (fd !== null) try { fs.closeSync(fd); } catch { /* kapali */ } }
}
// Okunamayan komitenin son bilinen kodu: yedekler yeniden eskiye
function codeFromBackups(backupsDir, id) {
  let names = [];
  try { names = fs.readdirSync(path.join(backupsDir, id)); } catch { return ''; }
  for (const n of names.filter((x) => BACKUP_FILE_RE.test(x)).sort().reverse().slice(0, RECOVERY_SCAN_MAX)) {
    const c = headCode(path.join(backupsDir, id, n));
    if (c) return c;
  }
  return '';
}

// SPEC-v13 I-4: eski surumun son care yolunun biraktigi <id>.json.bak (ana dosyanin tam kopyasi). Gecerliyse
// { session, at } (at: kopyanin son kayit zamani), degilse null; kopya duruyor ama o an okunamiyorsa { blocked: true }. Kimligi tutmayan, ayristirilamayan ya da Kriz Masasi
// profili olmayan kopya kullanilmaz.
function readBak(full, id) {
  const bak = `${full}.bak`;
  let text;
  let raw;
  try { text = readTextRetrySync(bak); } catch (e) { return missing(e) ? null : { blocked: true }; }
  try { raw = JSON.parse(text); } catch { return null; }
  if (!isObj(raw) || raw.id !== id || !Array.isArray(raw.profiles) || !raw.profiles.some((p) => isObj(p) && p.role === 'admin')) return null;
  let at = Number.isFinite(raw.savedAt) ? raw.savedAt : 0;
  if (!at) { try { at = Math.round(fs.statSync(bak).mtimeMs); } catch { at = 0; } }
  return { session: raw, at, file: bak };
}

// Yedek belgesinden oturum nesnesi (upgradeSession sonra normalize eder). Jetonlar bos: herkes sifresiyle yeniden girer.
// Kriz turu basliklari (SPEC-v7 1.3) yedekte durur; dosyasi olmayan tur listede "dosyasi yok" diye gorunur.
function sessionFromBackup(id, doc) {
  const meta = doc.session;
  const d = doc.data;
  const arr = (v) => (Array.isArray(v) ? v : []);
  return {
    id,
    name: typeof meta.name === 'string' ? meta.name : '',
    nameEn: typeof meta.nameEn === 'string' ? meta.nameEn : '',
    code: typeof meta.code === 'string' ? meta.code : '',
    createdAt: Number.isFinite(meta.createdAt) ? meta.createdAt : Date.now(),
    updatedAt: Date.now(),
    rev: Number.isFinite(doc.rev) ? doc.rev + 1 : 1,
    settings: meta.settings && typeof meta.settings === 'object' ? meta.settings : {},
    profiles: arr(meta.profiles),
    groups: arr(meta.groups),
    layers: arr(d.layers),
    items: arr(d.items),
    countries: d.countries && typeof d.countries === 'object' && !Array.isArray(d.countries) ? d.countries : {},
    palette: arr(d.palette),
    factions: arr(d.factions),
    relations: d.relations && typeof d.relations === 'object' ? d.relations : {},
    unitTypes: arr(d.unitTypes),
    battles: arr(d.battles),
    balance: d.balance && typeof d.balance === 'object' ? d.balance : {},
    // v19: son bilinen konum isaretleri (upgradeSession normalize eder; bossa alan kalkar)
    ...(Array.isArray(d.lastSeen) ? { lastSeen: d.lastSeen } : {}),
    // SPEC-v35: hukumet kartlari (upgradeSession normalize eder; bossa alan kalkar)
    ...(isObj(d.govs) ? { govs: d.govs } : {}),
    snapshots: arr(meta.snapshots).map(headerOnly).filter((n) => n && typeof n.id === 'string' && ROUND_ID_RE.test(n.id)),
    // Ogle turu D-6: yedekteki istihbarat sirri geri alinir (tahmini sayilar degismez). Eski yedekte yoksa ya da
    // bicimi bozuksa upgradeSession (intelSaltOf) yenisini uretir: bugunku davranis.
    ...(typeof meta.intelSalt === 'string' ? { intelSalt: meta.intelSalt } : {}),
    // SPEC-v15 5: kayitli gorunumler (upgradeSession normalize eder; bossa alan kalkar)
    ...(Array.isArray(meta.views) ? { views: meta.views } : {}),
    // SPEC-v16 6: hazir guncellemeler (upgradeSession normalize eder; bossa alan kalkar)
    ...(Array.isArray(meta.prepared) ? { prepared: meta.prepared } : {}),
    // SPEC-v9 2.1: kriz bulteni (upgradeSession normalize eder; bossa alan kalkar)
    ...(Array.isArray(meta.bulletins) ? { bulletins: meta.bulletins } : {}),
    // v19 bulten okundu kaydi (upgradeSession settleBulletinReads temizler; bossa alan kalkar)
    ...(isObj(meta.bulletinReads) ? { bulletinReads: meta.bulletinReads } : {}),
    ...(isObj(meta.backs) ? { backs: meta.backs } : {}), // v50 (upgradeSession settleBacks)
    log: [],
    tokens: [],
  };
}

// Kriz Masasina giden iki dilli kurtarma bildirimi (realtime.js 'notice' olayi)
export function recoveryNotice({ at, backupAt, lostMinutes, aside }) {
  const lost = Number.isFinite(lostMinutes) && lostMinutes > 0 ? lostMinutes : 0;
  return {
    code: 'sessionRecovered',
    at,
    backupAt,
    lostMinutes: lost,
    file: aside,
    message: 'Oturum dosyası bozuk bulundu ve okunabilen en yeni otomatik yedekten geri getirildi. '
      + (lost ? `Yedekten sonraki yaklaşık ${lost} dakikanın değişiklikleri kayıp. ` : '')
      + 'Günlük yedekte yoktu; kayıt noktaları diskteki dosyalarından geri bağlandı. Herkes şifresiyle yeniden giriş yapmalı. '
      + `Bozuk dosya silinmedi: ${aside}`,
    messageEn: 'The session file was found damaged and was restored from the newest readable automatic backup. '
      + (lost ? `Changes from about ${lost} minutes after the backup are lost. ` : '')
      + 'The log was not in the backup; save points were reconnected from their files on disk. Everyone must sign in again with their password. '
      + `The damaged file was kept: ${aside}`,
  };
}

// SPEC-v46 AL-10: yuklemede okunamayip atlanan kayitlar (oge, ulke, birlik turu...)
export function skippedNotice(n) {
  return {
    code: 'entriesSkipped',
    count: n,
    message: `Oturum dosyasında okunamayan ${n} kayıt atlandı (öğe, ülke ya da birlik türü). Eksik varsa Geçmiş sekmesindeki otomatik yedeklerden geri dönebilirsiniz.`,
    messageEn: `${n} unreadable ${n === 1 ? 'entry was' : 'entries were'} skipped in the session file (items, countries or unit types). If something is missing, you can return to an automatic backup in the History tab.`,
  };
}

// SPEC-v13 I-4: bozuk dosya yanindaki .bak kopyasindan kuruldu. Kopya oturum dosyasinin tamamidir: gunluk, jetonlar ve
// kriz turu basliklari yerinde, kimse yeniden giris yapmaz.
export function recoveryNoticeBak({ at, backupAt, lostMinutes, aside }) {
  const lost = Number.isFinite(lostMinutes) && lostMinutes > 0 ? lostMinutes : 0;
  return {
    code: 'sessionRecovered',
    source: 'bak',
    at,
    backupAt,
    lostMinutes: lost,
    file: aside,
    message: 'Oturum dosyası bozuk bulundu ve yanındaki son sağlam kopyadan (.bak) geri getirildi. '
      + (lost ? `Kopyadan sonraki yaklaşık ${lost} dakikanın değişiklikleri kayıp. ` : '')
      + `Bozuk dosya silinmedi: ${aside}`,
    messageEn: 'The session file was found damaged and was restored from the last sound copy next to it (.bak). '
      + (lost ? `Changes from about ${lost} minutes after the copy are lost. ` : '')
      + `The damaged file was kept: ${aside}`,
  };
}

// faults: yalniz testler (goc yarida kesilme benzetimi): { roundWrite(sid, id), readBack(sid, id, tur), sessionRewrite(sid),
// sessionWrite(sid) (oturum dosyasi yazilmadan once; firlatirsa yazim duser), recoverAside(sid) (bozuk dosya kenara
// alinmadan once; firlatirsa kenara alma duser, Windows'taki gecici dosya kilidi benzetimi), sessionRead(sid) (oturum dosyasi
// okunmadan once; firlatirsa okuma duser), historyRead(sid) (geri alma gecmisi icin ayni) }
// idleUnloadMin: SPEC-v9 3, bostaki komite kac dakika sonra bellekten cikar (0 kapali; startIdleUnload zamanlayiciyi kurar)
// retryDelaysMs, saveDelayMs: SPEC-v13 I-2 yeniden deneme araliklari ve kayit beklemesi (testler kisaltir).
// faults.sessionWrite Promise donebilir (yavas dusen disk benzetimi); beklenir.
export function createDb(dataDir = process.env.ZORBY_DATA_DIR || DEFAULT_DATA_DIR, {
  canWrite = null, faults = null, idleUnloadMin = 0, retryDelaysMs = SAVE_RETRY_MS, saveDelayMs = SAVE_DELAY, unreadRetryMs = UNREAD_RETRY_MS,
} = {}) {
  const retryDelays = Array.isArray(retryDelaysMs) && retryDelaysMs.length && retryDelaysMs.every((n) => Number.isFinite(n) && n >= 0)
    ? retryDelaysMs.slice() : SAVE_RETRY_MS.slice();
  const saveDelay = Number.isFinite(saveDelayMs) && saveDelayMs >= 0 ? saveDelayMs : SAVE_DELAY;
  const rootDir = path.resolve(dataDir);
  const dir = path.join(rootDir, 'sessions');
  const backupsDir = path.join(rootDir, 'backups');
  const migrationDir = path.join(rootDir, 'migration-backup');
  const archiveDir = path.join(rootDir, 'archive');
  const trashDir = path.join(rootDir, 'trash');
  const historyDir = path.join(rootDir, 'history');
  const fault = (name, ...args) => (faults && typeof faults[name] === 'function' ? faults[name](...args) : undefined);
  const sessions = new Map(); // id -> oturum
  const codes = new Map(); // KOD -> id
  const timers = new Map(); // id -> timeout
  const writing = new Map(); // id -> son yazim Promise'i
  // SPEC-v13 I-1/I-2: kirli bayragi, baslamamis (sirada bekleyen) yazim ve suren yazim hatasi
  const dirty = new Set(); // diske yazilmamis degisikligi olan komiteler
  const queued = new Map(); // id -> henuz baslamamis yazimin Promise'i (komite basina en cok bir)
  const failing = new Map(); // id -> { since, lastSavedAt, attempt }: son yazim dustu
  let saveErrorListener = null;
  let stopped = false; // kapanis (flush final): yeni zamanlayici kurulmaz
  const recovered = new Map(); // id -> recoveryNotice() (bu acilista yedekten kurulan oturumlar)
  const frozen = new Set(); // arsive/cope tasinan oturumlar: tasima bitene kadar zamanlanmis yazim yapilmaz
  const restoring = new Set(); // arsivden geri getirilen oturumlar: ayni anda ikinci istek tasimaya girmesin
  let savedListener = null;
  const damaged = new Set(); // dosyasi bozuk oldugu icin acilamayan komitelerin kodlari
  let historySource = null; // v19: (oturum) => null | { text, done } (server/undo.js dump)
  let blockedNoted = false;
  let writeFailures = 0; // ust uste dusen kayit sayisi (saglik ucu, gece denetimi 8); basarili kayit sifirlar
  let stored = 0; // archive/ ve trash/ altindaki komite klasorleri (gece denetimi 5: ZORBY_MAX_STORED)
  let archivedIndex = null; // KOD -> arsivdeki oturum kimligi (ilk findArchived'da kurulur)
  const adminsPending = new Map(); // id -> eski arsivden ozet cikarma Promise'i
  // SPEC-v9 3: bostaki komiteyi bellekten cikarma
  const idleMs = Number.isFinite(idleUnloadMin) && idleUnloadMin > 0 ? idleUnloadMin * 60 * 1000 : 0;
  const unloaded = new Map(); // id -> hafif kayit { id, code, name, nameEn, savedAt, bytes, at }
  // v49 T-3: dosyasi o an okunamayan komiteler: id -> { tries, atStart }. Her biri unloaded'da hafif kayitla durur (acilista okunamayanin
  // jetonlari ve belki kodu bilinmez); hicbir yazim yapilmaz, cunku yazim yalniz bellekteki komite icindir
  const unread = new Map();
  let unreadTimer = null;
  let unreadRound = 0;
  const unloadedTokens = new Map(); // jeton ozeti -> { id, createdAt } (yalniz cikarilan komitelerin jetonlari)
  const lastUsed = new Map(); // id -> son erisim zamani (ms)
  const saveSeq = new Map(); // id -> save() sayaci: cikarma sirasinda yeni degisiklik geldi mi?
  const unloading = new Set(); // cikarma suren komiteler
  const roundWrites = new Map(); // id -> suren kriz turu yazimi sayisi
  const retired = new WeakMap(); // cikarilan oturum nesnesi -> id (o sirada suren yedek turu gecerli kalsin)
  let unloadGuard = null; // (id) => true ise komite mesgul (realtime.js: bagli soket, suren catisma, kapanis)
  let beforeMove = null; // async (id) => arsivleme/silmeden once (SPEC-v23: ikinci yedek); hatasi tasimayi durdurmaz
  let beforeUnload = null; // async (oturum) => cikarmadan once (index.js: degistiyse yedek)
  let sweepTimer = null;
  let sweeping = null;
  const interrupted = new Set(); // cikarma surerken erisilen komiteler: cikarma iptal (ayni milisaniyedeki erisim de)
  const touch = (id) => {
    if (!sessions.has(id)) return;
    lastUsed.set(id, Date.now());
    if (unloading.has(id)) interrupted.add(id);
  };
  const writable = () => {
    if (typeof canWrite !== 'function' || canWrite()) return true;
    if (!blockedNoted) console.error('[db] veri klasörü artık bu sunucunun değil, diske yazılmıyor / the data folder is no longer held by this server, not writing to disk');
    blockedNoted = true;
    return false;
  };

  const fileOf = (id) => path.join(dir, `${id}.json`);
  const historyFileOf = (id) => path.join(historyDir, `${id}.json`);

  // v19: kayitli geri alma gecmisi (ayristirilmis belge) ya da null. Gecici okuma hatasi (EBUSY) birkac kez denenir.
  // Ayristirilamayan dosya kenara alinir (<id>.json.bozuk-<zaman>), iki dilli satir yazilir; komite bos gecmisle acilir.
  // Dosya var ama okunamiyorsa hata firlar (cagiran ustune yazmasin, v49 F-8); tries 1: beklemeden tek deneme
  function readHistory(id, tries) {
    if (typeof id !== 'string' || !ID_RE.test(id)) return null;
    const file = historyFileOf(id);
    let text;
    try { text = readTextRetrySync(file, { tries, before: () => fault('historyRead', id) }); } catch (e) { if (missing(e)) return null; throw e; }
    try {
      return JSON.parse(text);
    } catch (e) {
      const aside = `${id}.json.bozuk-${fileStamp()}`;
      let kept = '';
      if (writable()) {
        try { fs.renameSync(file, path.join(historyDir, aside)); kept = `; ${aside}`; } catch { /* yerinde kalir, sonraki kayit ezer */ }
      }
      console.warn(`[db] ${id}: geri alma geçmişi dosyası bozuk, komite boş geçmişle açılıyor / the undo history file is damaged, the committee opens with an empty history (${e.message}${kept})`);
      return null;
    }
  }

  // v19: gecmis metnini yazar ('' ise dosyayi kaldirir). Doner: basarili mi (hata firlatmaz)
  async function writeHistory(id, hist) {
    const file = historyFileOf(id);
    try {
      await fault('historyWrite', id);
      if (hist.text === '') {
        await fsp.unlink(file).catch((e) => { if (e.code !== 'ENOENT') throw e; });
      } else {
        const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
        await fsp.mkdir(historyDir, { recursive: true });
        try {
          await writeFileSynced(tmp, hist.text);
          await renameWithRetry(tmp, file);
        } catch (e) {
          await fsp.unlink(tmp).catch(() => {});
          throw e;
        }
      }
      if (typeof hist.done === 'function') hist.done();
      return true;
    } catch (e) {
      console.error(`[db] ${id}: geri alma geçmişi yazılamadı, sonraki kayıtta yeniden denenecek / the undo history could not be written, it will be retried with the next save: ${e.message}`);
      return false;
    }
  }

  // v19: kopyadan ya da yedekten kurulan oturumun eski gecmisi (baska bir anin hali) kalkar
  function dropHistoryFile(id) {
    try {
      fs.rmSync(historyFileOf(id), { force: true });
    } catch (e) {
      console.warn(`[db] ${id}: eski geri alma geçmişi silinemedi / the old undo history could not be removed: ${e.message}`);
    }
  }
  // Kriz turu dosyalari (SPEC-v7 1); kilit kaybedilince yazmaz
  const rounds = createRoundStore(rootDir, {
    canWrite: () => typeof canWrite !== 'function' || !!canWrite(),
    faults: faults && typeof faults.roundWrite === 'function' ? { roundWrite: faults.roundWrite } : null,
  });
  // SPEC-v11 karar 11: bulten gorselleri <dataDir>/media/<id>/ altinda (server/media.js); kilit kaybedilince yazmaz
  const media = createMediaStore(rootDir, { canWrite: () => typeof canWrite !== 'function' || !!canWrite() });
  // SPEC-v9 3: suren kriz turu yazimi sayilir; o sirada komite bellekten cikmaz
  const roundWriteBase = rounds.write;
  rounds.write = async (sid, round) => {
    roundWrites.set(sid, (roundWrites.get(sid) || 0) + 1);
    try {
      return await roundWriteBase(sid, round);
    } finally {
      const n = (roundWrites.get(sid) || 1) - 1;
      if (n > 0) roundWrites.set(sid, n); else roundWrites.delete(sid);
    }
  };

  // ---- goc (SPEC-v7 1.4)

  const hasInlineRounds = (s) => Array.isArray(s.snapshots) && s.snapshots.some((n) => isObj(n) && isObj(n.data));

  // Oturumun eski dosyasi migration-backup/<id>-<zaman>.json olarak bir kez kopyalanir; kopya geri okunup karsilastirilir.
  // Bu oturum icin daha once kopya alinmissa (onceki goc denemesi) yenisi alinmaz. Kopyalar hicbir zaman silinmez.
  function migrationBackupOnce(id, file) {
    fs.mkdirSync(migrationDir, { recursive: true });
    if (fs.readdirSync(migrationDir).some((n) => n.startsWith(`${id}-`) && n.endsWith('.json'))) return;
    const raw = fs.readFileSync(file);
    const target = path.join(migrationDir, `${id}-${fileStamp()}.json`);
    atomicWriteSync(target, raw);
    if (!fs.readFileSync(target).equals(raw)) throw new Error('goc yedegi dogrulanamadi');
  }

  // Icerigi oturum dosyasinda tasiyan turlari ayri dosyalara tasir. file: oturumun diskteki dosyasi.
  // Doner: true (goc gerekmedi ya da bitti), false (dustu; oturum ve dosyasi eski haliyle kaldi).
  function migrateRounds(s, file) {
    if (!hasInlineRounds(s)) return true;
    const warnFail = (msg) => console.warn(`[db] ${s.id}: kayıt noktaları ayrı dosyalara taşınamadı, oturum eski biçimiyle açıldı; `
      + 'bir sonraki açılışta yeniden denenecek / save points could not be moved to separate files, the session opened in its '
      + `old format; it will be retried at the next start: ${msg}`);
    if (!writable()) { warnFail('veri klasörü kilitli / data folder locked'); return false; }
    try {
      migrationBackupOnce(s.id, file);
      rounds.cleanTmpSync(s.id);
      const used = new Set();
      const headers = [];
      let moved = 0;
      for (const n of s.snapshots) {
        if (!isObj(n)) continue;
        if (!isObj(n.data)) {
          // zaten baslik (yeni tur ya da onceki denemede eklenen): oldugu gibi kalir
          if (typeof n.id === 'string' && !used.has(n.id)) { used.add(n.id); headers.push(headerOnly(n)); }
          continue;
        }
        let id = typeof n.id === 'string' && ROUND_ID_RE.test(n.id) && !used.has(n.id) ? n.id : newId('n');
        while (used.has(id)) id = newId('n');
        used.add(id);
        const round = { ...n, id };
        const { bytes } = rounds.writeSync(s.id, round);
        let back = rounds.readSync(s.id, id);
        if (faults && typeof faults.readBack === 'function') back = faults.readBack(s.id, id, back);
        if (!back || JSON.stringify(back.data) !== JSON.stringify(n.data)) throw new Error(`${id} geri okunup doğrulanamadı / could not be verified`);
        headers.push(roundHeader(round, bytes));
        moved++;
      }
      fault('sessionRewrite', s.id);
      atomicWriteSync(file, JSON.stringify({ ...s, snapshots: headers }));
      s.snapshots = headers;
      console.warn(`[db] ${s.id}: ${moved} kayıt noktası ayrı dosyalara taşındı / ${moved} save points moved to separate files`);
      return true;
    } catch (e) {
      warnFail(e.message);
      return false;
    }
  }

  function index(session) {
    if (session.code) codes.set(String(session.code).toUpperCase(), session.id);
  }

  // archive/<id>/ ve trash/<klasor>/ sayisi: acilista bir kez, sonra arsivleme/silme/geri getirmede guncellenir
  function countStored() {
    let n = 0;
    for (const [base, re] of [[archiveDir, ID_RE], [trashDir, /^s_[a-z0-9]{6,24}-/]]) {
      let names = [];
      try { names = fs.readdirSync(base, { withFileTypes: true }); } catch { names = []; }
      for (const d of names) if (d.isDirectory() && re.test(d.name)) n++;
    }
    return n;
  }

  function sweepTmp(folder) {
    let names = [];
    try { names = fs.readdirSync(folder); } catch { return; }
    for (const n of names) if (TMP_FILE_RE.test(n)) { try { fs.unlinkSync(path.join(folder, n)); } catch { /* kilitli olabilir */ } }
  }

  function load() {
    fs.mkdirSync(dir, { recursive: true });
    stored = countStored();
    // Yarida kalan goc yedegi yazimlarinin gecici dosyalari (tamamlanan kopyalar .json, hic silinmez)
    try {
      for (const name of fs.readdirSync(migrationDir)) {
        if (name.endsWith('.tmp')) { try { fs.unlinkSync(path.join(migrationDir, name)); } catch { /* kilitli olabilir */ } }
      }
    } catch { /* klasor yok */ }
    // Yarida kesilen yedek ve kayit noktasi yazimlari (elektrik kesintisi, zorla kapatma): kilit bizde, baska yazan yok
    if (writable()) {
      for (const base of [backupsDir, rounds.root]) {
        let ids = [];
        try { ids = fs.readdirSync(base); } catch { continue; }
        for (const id of ids) if (ID_RE.test(id)) sweepTmp(path.join(base, id));
      }
    }
    for (const name of fs.readdirSync(dir)) {
      const full = path.join(dir, name);
      if (TMP_FILE_RE.test(name)) { try { fs.unlinkSync(full); } catch { /* kilitli olabilir */ } continue; }
      if (!name.endsWith('.json')) continue;
      const id = name.slice(0, -5);
      let text;
      try { text = readSession(id, full); } catch (e) {
        if (e.code === 'EISDIR' || !ID_RE.test(id)) console.warn(`[db] ${name} okunamadi / could not be read: ${e.message}`);
        else if (e.code !== 'ENOENT') holdUnread(id, e);
        continue;
      }
      try {
        openText(name, full, text);
      } catch (e) {
        console.warn(`[db] ${name} okunamadi / could not be read: ${e.message}`);
        if (!recover(name, full) && ID_RE.test(id) && !sessions.has(id)) holdUnread(id, e);
      }
    }
    sweepHistoryDir();
    for (const name of fs.readdirSync(dir)) { const m = /^(.+)\.json\.bozuk-/.exec(name); if (m && ID_RE.test(m[1])) noteDamaged(name, m[1]); }
    return sessions.size;
  }

  // SPEC-v46 AL-10: yedegi olmayan bozuk dosya kenarda durur ve komite acilamaz; kodu dosyanin basindan okunabiliyorsa giris ekrani "sifre
  // hatali" yerine nedenini soyler. Duran, arsivlenen ya da silinen komitenin eski kopyasi sayilmaz
  function noteDamaged(aside, id) {
    let stored = exists(path.join(archiveDir, id));
    try { stored = stored || fs.readdirSync(trashDir).some((x) => x.startsWith(`${id}-`)); } catch { /* klasor yok */ }
    if (sessions.has(id) || unloaded.has(id) || stored) return;
    const c = headCode(path.join(dir, aside));
    if (c) damaged.add(c); // okunamiyorsa genel ileti kalir
  }

  // v19: yarim kalan gecici gecmis dosyalari ve komitesi (sessions/<id>.json) olmayan gecmis dosyalari kalkar (komite
  // uygulama disindan silinmis; arsivdeki komitenin gecmisi archive/<id>/history.json'dadir). Oturum dosyasi okunamasa
  // da duruyorsa gecmis kalir. Kilit bu sunucuda degilse dokunulmaz.
  function sweepHistoryDir() {
    let names;
    try { names = fs.readdirSync(historyDir); } catch { return; }
    if (!writable()) return;
    let n = 0;
    for (const name of names) {
      const full = path.join(historyDir, name);
      const temp = name.endsWith('.tmp');
      const id = name.endsWith('.json') ? name.slice(0, -5) : '';
      // bellekteki komite (bozuk dosyadan kurtarilan, yazimi henuz bitmemis) de sahiplidir
      if (!temp && !(ID_RE.test(id) && !sessions.has(id) && !exists(fileOf(id)))) continue;
      try { fs.unlinkSync(full); if (!temp) n++; } catch { /* kilitli olabilir */ }
    }
    if (n) console.log(`[db] komitesi olmayan ${n} geri alma geçmişi dosyası kaldırıldı / removed ${n} undo history file(s) without a committee`);
  }

  // Oturum dosyasinin metninden bellekteki oturum: acilis (load) ve bellekten cikarilmis komitenin yeniden yuklenmesi
  // (reload, SPEC-v9 3) bu tek yoldan gecer. Hata firlarsa cagiran recover'a gider.
  function openText(name, full, text) {
    const s = JSON.parse(text);
    if (!s || !ID_RE.test(s.id) || `${s.id}.json` !== name) throw new Error('kimlik uyusmuyor');
    let lost = 0;
    upgradeSession(s, (msg) => { lost++; console.warn(msg); });
    if (lost) recovered.set(s.id, skippedNotice(lost)); // SPEC-v46 AL-10: masa da bilsin
    // Eski dosyalarda savedAt yok: dosyanin son yazim zamani ayni bilgiyi verir
    if (!Number.isFinite(s.savedAt)) {
      try { s.savedAt = Math.round(fs.statSync(full).mtimeMs); } catch { s.savedAt = 0; }
    }
    // Dosyasi sonradan okunabilen komitenin kodu bu arada baska bir komiteye verilmis olabilir: ikisi de erisilir kalsin
    const holder = codes.get(String(s.code || '').toUpperCase());
    const taken = !!holder && holder !== s.id;
    if (taken) {
      const old = s.code;
      s.code = uniqueCode();
      console.warn(`[db] ${s.id}: ${old} kodu başka bir komitede, yeni katılım kodu ${s.code} / code ${old} is used by another committee, the new join code is ${s.code}`);
    }
    sessions.set(s.id, s);
    index(s);
    lastUsed.set(s.id, Date.now());
    migrateRounds(s, full);
    if (taken) save(s.id);
    // goc dosyayi basliklarla yeniden yazmis olabilir: boyut gocten sonra okunur
    setSavedBytes(s, statBytes(full));
    return s;
  }

  // ---- bostaki komiteyi bellekten cikarma (SPEC-v9 3)

  // Hafif kaydi ve jeton ozetlerini birakir (yeniden yuklemeden once). Doner: { stub, tokens } (geri koymak icin) ya da null
  function dropStub(id) {
    const stub = unloaded.get(id);
    if (!stub) return null;
    unloaded.delete(id);
    const tokens = [];
    for (const h of stub.tokenHashes) {
      const t = unloadedTokens.get(h);
      if (t?.id === id) { tokens.push([h, t]); unloadedTokens.delete(h); }
    }
    return { stub, tokens };
  }

  // dropStub'in biraktigini geri koyar (aksam denetimi SUNUCU-2): yeniden yukleme dustu ve recover dosyayi devralmadi
  // (kilit baska sunucuda ya da kenara alma basarisiz). Komite gorunur kalir, sonraki erisim yeniden dener.
  function restoreStub(dropped) {
    const { stub, tokens } = dropped;
    if (sessions.has(stub.id) || unloaded.has(stub.id)) return;
    unloaded.set(stub.id, stub);
    for (const [h, t] of tokens) if (!unloadedTokens.has(h)) unloadedTokens.set(h, t);
    const key = String(stub.code || '').toUpperCase();
    if (key && !codes.has(key)) codes.set(key, stub.id);
  }

  // ---- okunamayan komite (v49 T-3)

  const readSession = (id, full, tries) => readTextRetrySync(full, { tries, before: () => fault('sessionRead', id) });

  // Komiteyi "okunamiyor" diye isaretler ve arka planda denemeyi kurar. Hafif kaydi yoksa (acilis) kurulur; kod yedekten okunur
  function holdUnread(id, e) {
    if (!unread.has(id)) {
      if (!unloaded.has(id)) {
        const code = codeFromBackups(backupsDir, id);
        unloaded.set(id, { id, code, name: '', nameEn: '', savedAt: 0, bytes: 0, at: Date.now(), tokenHashes: [], atStart: true });
        if (code && !codes.has(code)) codes.set(code, id);
      }
      unread.set(id, { tries: 0 });
      unreadRound = 0;
      console.warn(`[db] ${id}: komitenin dosyası şu an okunamıyor (${e && (e.code || e.message)}); dosyaya dokunulmadı, arka planda yeniden deneniyor. Yedekleme, virüs taraması ya da OneDrive dosyayı tutuyor olabilir`
        + ' / the committee file cannot be read right now; it was not touched and is being retried in the background. A backup, a virus scan or OneDrive may be holding it');
    }
    planUnread();
  }
  function planUnread() {
    if (unreadTimer || stopped || !unread.size) return;
    unreadTimer = setTimeout(() => { retryUnread().catch((e) => { unreadTimer = null; console.error('[db] okunamayan komite denemesi / retry of an unreadable committee:', e); }); }, unreadRetryMs[Math.min(unreadRound++, unreadRetryMs.length - 1)]);
    if (unreadTimer.unref) unreadTimer.unref();
  }
  async function retryUnread() {
    for (const id of [...unread.keys()]) {
      if (stopped || !writable()) break; // kapanis ya da kilit baska sunucuda
      let text = null;
      try {
        await fault('sessionRead', id);
        text = await fsp.readFile(fileOf(id), 'utf8');
      } catch (e) {
        // dosya silinmis: acilista okunamayandan geriye bir sey kalmadi; bellekten cikarilmis olanin hafif kaydi eskisi gibi durur
        if (e.code === 'ENOENT') { const stub = unloaded.get(id); unread.delete(id); if (stub && stub.atStart) releaseStub(id); }
      }
      const u = unread.get(id);
      if (!u || stopped) continue;
      if (!unloaded.has(id)) { unread.delete(id); continue; } // arada erisimle yuklendi
      u.tries++;
      if (text !== null && adopt(id, text)) console.log(`[db] ${id}: dosya okundu, komite açıldı / the file was read, the committee is open`);
    }
    unreadTimer = null;
    if (!stopped && (typeof canWrite !== 'function' || canWrite())) planUnread();
  }
  function releaseStub(id) {
    const d = dropStub(id);
    const key = d ? String(d.stub.code || '').toUpperCase() : '';
    if (key && codes.get(key) === id) codes.delete(key); // kod bosalir: openText ya da recover yeniden yazar
    return d;
  }

  // Hafif kayitli komitenin okunan metnini bellege alir. Ayristirilamazsa acilistaki gibi recover; recover devralamazsa (kilit baska
  // sunucuda, kenara alma dustu, yedek o an okunamiyor) hafif kayit geri konur ve arka planda denenir. Doner: oturum ya da null
  function adopt(id, text) {
    const name = `${id}.json`;
    const dropped = releaseStub(id);
    try {
      const s = openText(name, fileOf(id), text);
      unread.delete(id);
      return s;
    } catch (e) {
      if (sessions.has(id)) { unread.delete(id); return sessions.get(id); }
      if (!unread.has(id)) console.warn(`[db] ${name} okunamadi / could not be read: ${e.message}`);
      if (recover(name, fileOf(id))) unread.delete(id);
      else {
        restoreStub(dropped);
        if (!unread.has(id)) console.error(`[db] ${id}: dosya devralınamadı, komite çıkarılmış kaldı / the file could not be taken over, the committee stays unloaded`);
        holdUnread(id, e);
      }
      return sessions.get(id) || null;
    }
  }

  // Bellekten cikarilmis komiteyi diskten es zamanli yukler (acilistaki openText yolu). Doner: oturum ya da null.
  // Dosya okunamazsa (gecici kilit, eksik dosya) hafif kayit kalir, hicbir sey tasinmaz; sonraki erisim ve arka plan yeniden dener.
  // Dosya okunur ama ayristirilamazsa acilistaki gibi kenara alinip en yeni otomatik yedekten kurulur (recover).
  // recover dosyayi devralmazsa (kilit baska sunucuda, kenara alma dustu) hafif kayit, jetonlar ve kod geri konur.
  function reload(id) {
    if (sessions.has(id)) return sessions.get(id);
    if (!unloaded.has(id)) return null;
    const started = performance.now();
    const held = unread.has(id);
    let text;
    // Okunamadigi bilinen dosyada her giris denemesi olay dongusunu beklemeyle durdurmasin: tek deneme
    try { text = readSession(id, fileOf(id), held ? 1 : undefined); } catch (e) {
      if (!held) console.error(`[db] ${id}: bellekten çıkarılmış komitenin dosyası okunamadı, komite çıkarılmış kaldı / the file of the unloaded committee could not be read, the committee stays unloaded: ${e.message}`);
      if (e.code !== 'ENOENT') holdUnread(id, e);
      return null;
    }
    const s = adopt(id, text);
    if (s) { const ms = Math.round(performance.now() - started); console.log(`[db] ${id}: diskten yeniden yüklendi (${ms} ms) / reloaded from disk (${ms} ms)`); }
    return s;
  }

  // Komite su an elle tutuluyor mu (cikarilamaz)? external: realtime.js'in gordugu (soket, catisma, kapanis)
  function externallyBusy(id) {
    if ((roundWrites.get(id) || 0) > 0) return true;
    if (typeof unloadGuard !== 'function') return false;
    try { return !!unloadGuard(id); } catch { return true; }
  }
  const locallyBusy = (id) => frozen.has(id) || restoring.has(id) || timers.has(id) || writing.has(id) || unloading.has(id);

  // Tek komiteyi cikarmayi dener. Doner: cikti mi
  async function unloadOne(id, now) {
    const s = sessions.get(id);
    if (!s || !(idleMs > 0)) return false;
    // Mesgul komitenin bosta suresi o andan sayilir (soket kopunca N dakika yeniden baslar)
    if (externallyBusy(id)) { lastUsed.set(id, now); return false; }
    const used = lastUsed.has(id) ? lastUsed.get(id) : 0;
    if (used > now) { lastUsed.set(id, now); return false; } // saat geri alindi: bosta suresi bastan sayilir
    if (now - used < idleMs) return false;
    // SPEC-v13 I-2: yalniz yeniden deneme zamanlayicisi bekliyorsa cikarma yazimi o denemenin yerine gecer. v13 duzeltme
    // RS-1: zamanlayici ancak cikarma yazimi gercekten baslayacaksa silinir (once diger engeller ve yazma hakki);
    // yoksa yeniden deneme dongusu sessizce olurdu.
    if (frozen.has(id) || restoring.has(id) || writing.has(id) || unloading.has(id)) return false;
    if (!writable()) return false;
    if (failing.has(id) && timers.has(id) && !queued.has(id)) {
      clearTimeout(timers.get(id));
      timers.delete(id);
    }
    if (locallyBusy(id)) return false;
    unloading.add(id);
    interrupted.delete(id);
    try {
      const seq = saveSeq.get(id) || 0;
      // Son hal diske: ayni oturumun yazim zincirinde (siradaki yazimlarla karismaz). Yazilamazsa bellekte kalir.
      const ok = await writeNow(id);
      if (!ok) {
        console.warn(`[db] ${id}: son hali diske yazılamadı, bellekten çıkarılmadı / could not be saved to disk, not unloaded`);
        return false;
      }
      if (typeof beforeUnload === 'function') {
        try {
          await beforeUnload(s);
        } catch (e) {
          console.warn(`[db] ${id}: çıkarmadan önce yedek alınamadı, bellekten çıkarılmadı / the backup before unloading failed, not unloaded: ${e.message}`);
          return false;
        }
      }
      // await'ler sirasinda erisim, degisiklik, yazim, tasima ya da yeni soket olduysa komite bellekte kalir
      if (sessions.get(id) !== s || (saveSeq.get(id) || 0) !== seq || interrupted.has(id) || lastUsed.get(id) !== used
        || frozen.has(id) || restoring.has(id) || timers.has(id) || writing.has(id) || externallyBusy(id) || !writable()) {
        return false;
      }
      sessions.delete(id);
      lastUsed.delete(id);
      saveSeq.delete(id);
      const tokenHashes = [];
      for (const tk of Array.isArray(s.tokens) ? s.tokens : []) {
        if (!tk || typeof tk.hash !== 'string') continue;
        unloadedTokens.set(tk.hash, { id, createdAt: tk.createdAt });
        tokenHashes.push(tk.hash);
      }
      unloaded.set(id, {
        id, code: s.code, name: s.name, nameEn: s.nameEn || '', savedAt: s.savedAt, bytes: s.savedBytes || 0, at: now, tokenHashes,
      });
      retired.set(s, id);
      const min = Math.round((now - used) / 60000);
      console.log(`[db] ${id}: ${min} dakikadır boşta, bellekten çıkarıldı / idle for ${min} minutes, unloaded from memory`);
      return true;
    } finally {
      unloading.delete(id);
      interrupted.delete(id);
    }
  }

  // Bostaki butun komiteleri sirayla dener (es zamanli iki tarama calismaz). Doner: cikarilan sayi
  function unloadIdle(now = Date.now()) {
    if (!(idleMs > 0)) return Promise.resolve(0);
    if (sweeping) return sweeping;
    sweeping = (async () => {
      let n = 0;
      for (const id of [...sessions.keys()]) {
        try {
          if (await unloadOne(id, now)) n++;
        } catch (e) {
          console.error(`[db] ${id}: bellekten çıkarılamadı / could not be unloaded: ${e.message}`);
        }
      }
      return n;
    })().finally(() => { sweeping = null; });
    return sweeping;
  }

  // Yedekte basligi olmayan ama diskte dosyasi duran turlar (goc ile ilk yedek arasindaki bozulma) listeye geri eklenir
  function relinkRounds(s) {
    if (!Array.isArray(s.snapshots)) s.snapshots = [];
    const known = new Set(s.snapshots.map((n) => n && n.id));
    let names = [];
    try { names = fs.readdirSync(rounds.dirOf(s.id)); } catch { return; }
    for (const name of names) {
      if (!name.endsWith('.json')) continue;
      const rid = name.slice(0, -5);
      if (known.has(rid) || !ROUND_ID_RE.test(rid)) continue;
      const round = rounds.readSync(s.id, rid);
      if (!round) continue;
      let bytes = 0;
      try { bytes = fs.statSync(path.join(rounds.dirOf(s.id), name)).size; } catch { /* yoksa 0 */ }
      s.snapshots.push(roundHeader(round, bytes));
      known.add(rid);
    }
    s.snapshots.sort((x, y) => (x.createdAt || 0) - (y.createdAt || 0));
  }

  // Okunamayan <id>.json: kenara al, en yeni otomatik yedekten kur, hemen diske yaz (genel denetim O-3).
  // Ad oturum kimligi bicimde degilse ya da kilit bu sunucuda degilse dokunulmaz (eski davranis: atlanir).
  // Doner: dosya devralindi mi (kenara alindi; yedekten kurulamasa da true). false ise hicbir sey degismedi.
  function recover(name, full) {
    const id = name.slice(0, -5);
    if (!ID_RE.test(id) || sessions.has(id) || !writable()) return false;
    const { found, blocked } = newestBackup(backupsDir, id);
    // SPEC-v13 I-4: yanindaki .bak gecerli ve otomatik yedekten yeniyse once o denenir (oturum dosyasinin tam kopyasi)
    const bakRead = readBak(full, id);
    const bak = bakRead && !bakRead.blocked ? bakRead : null;
    // En yeni yedek ya da kopya o an kilitliyse eskisine donulmez: bir sure beklenir (cagiran arka planda yeniden dener)
    if ((blocked || (bakRead && bakRead.blocked)) && (unread.has(id) ? unread.get(id).tries : 0) < BACKUP_WAIT_TRIES) return false;
    const at = Date.now();
    let mtime = at;
    try { mtime = Math.round(fs.statSync(full).mtimeMs); } catch { /* yoksa simdi */ }
    const aside = `${name}.bozuk-${new Date(at).toISOString().replace(/[:.]/g, '-')}`;
    try {
      fault('recoverAside', id);
      fs.renameSync(full, path.join(dir, aside));
    } catch (e) {
      console.error(`[db] ${name} kenara alinamadi, atlandi / could not be moved aside, skipped: ${e.message}`);
      return false;
    }
    const backupAt0 = found && Number.isFinite(found.doc.createdAt) ? found.doc.createdAt : 0;
    if (bak && (!found || bak.at > backupAt0)) {
      try {
        const s = upgradeSession(bak.session, (msg) => console.warn(msg));
        if (!s.code || codes.has(String(s.code).toUpperCase())) s.code = uniqueCode();
        relinkRounds(s);
        if (!Number.isFinite(s.savedAt)) s.savedAt = bak.at;
        sessions.set(s.id, s);
        index(s);
        lastUsed.set(s.id, Date.now());
        const notice = recoveryNoticeBak({ at, backupAt: bak.at, lostMinutes: Math.round(Math.max(0, mtime - bak.at) / 60000), aside });
        recovered.set(s.id, notice);
        dropHistoryFile(s.id);
        console.error(`[db] ${name} bozuktu; yanindaki .bak kopyasindan geri getirildi / was damaged; restored from the .bak copy next to it (${path.basename(bak.file)})`);
        writeNow(s.id);
        return true;
      } catch (e) {
        sessions.delete(id);
        console.error(`[db] ${name}.bak kullanilamadi, otomatik yedege bakiliyor / the .bak copy could not be used, trying the automatic backup: ${e.message}`);
      }
    }
    if (!found) {
      noteDamaged(aside, id);
      console.error(`[db] ${name} bozuk ve yedegi yok; dosya ${aside} olarak duruyor / damaged and has no backup; kept as ${aside}`);
      return true;
    }
    try {
      const s = upgradeSession(sessionFromBackup(id, found.doc), (msg) => console.warn(msg));
      relinkRounds(s);
      if (!s.code || codes.has(String(s.code).toUpperCase())) s.code = uniqueCode();
      s.savedAt = 0;
      sessions.set(s.id, s);
      index(s);
      lastUsed.set(s.id, Date.now());
      const backupAt = Number.isFinite(found.doc.createdAt) ? found.doc.createdAt : at;
      const notice = recoveryNotice({ at, backupAt, lostMinutes: Math.round(Math.max(0, mtime - backupAt) / 60000), aside });
      recovered.set(s.id, notice);
      dropHistoryFile(s.id);
      console.error(`[db] ${name} bozuktu; ${found.id} yedeginden geri getirildi / was damaged; restored from backup ${found.id}`);
      writeNow(s.id);
    } catch (e) {
      sessions.delete(id);
      console.error(`[db] ${name} yedekten kurulamadi / could not be restored from backup: ${e.message}`);
    }
    return true;
  }

  // Doner: dosya yazildi mi (yazilmadan donerse false; hata firlatabilir)
  async function doWrite(id, { force = false } = {}) {
    const s = sessions.get(id);
    if (!s) return false;
    if (frozen.has(id) && !force) return false;
    if (!writable()) return false;
    const prevSaved = s.savedAt;
    s.savedAt = Date.now();
    let json;
    // Metne cevrilemeyen komite (V8'in metin tavani, yaklasik 512 MB) kaydedilmis gibi gorunmesin
    try { json = JSON.stringify(s); } catch (e) { s.savedAt = prevSaved; throw e; }
    // v19: gecmis ayni anin haliyle (oturum JSON'u ile ayni senkron adimda)
    let hist = null;
    if (historySource) {
      try { hist = historySource(s); } catch (e) { console.error(`[db] ${id}: geri alma geçmişi hazırlanamadı / the undo history could not be prepared: ${e.message}`); }
    }
    const file = fileOf(id);
    const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    try {
      await fault('sessionWrite', id);
    } catch (e) {
      s.savedAt = prevSaved;
      throw e;
    }
    try {
      await fsp.mkdir(dir, { recursive: true });
      await writeFileSynced(tmp, json);
    } catch (e) {
      s.savedAt = prevSaved;
      await fsp.unlink(tmp).catch(() => {});
      throw e;
    }
    try {
      await renameWithRetry(tmp, file);
    } catch (e) {
      s.savedAt = prevSaved;
      await fsp.unlink(tmp).catch(() => {});
      throw e;
    }
    setSavedBytes(s, Buffer.byteLength(json, 'utf8'));
    // SPEC-v13 I-4: eski surumun son care kopyasi basarili yazimdan sonra bayat kalmasin
    fsp.unlink(`${file}.bak`).catch(() => {});
    if (hist && typeof hist.text === 'string') await writeHistory(id, hist);
    if (savedListener) {
      try { savedListener(id, s.savedAt); } catch (e) { console.error(`[db] kayit bildirimi: ${e.message}`); }
    }
    return true;
  }

  // Yazim zamanlayicisi: kayit beklemesi (saveDelay) ya da dusen yazimdan sonra yeniden deneme (retry; unref, sureci
  // acik tutmaz). Kapanistan sonra kurulmaz.
  function schedule(id, delay, retry = false) {
    if (stopped) return;
    if (timers.has(id)) clearTimeout(timers.get(id));
    const tm = setTimeout(() => { timers.delete(id); writeNow(id); }, delay);
    if (retry && typeof tm.unref === 'function') tm.unref();
    timers.set(id, tm);
  }
  const retryDelay = (f) => retryDelays[Math.min(Math.max(0, (f ? f.attempt : 1) - 1), retryDelays.length - 1)];

  // Yazim dustu: ilk dususte Kriz Masasina haber (saveErrorListener), deneme sayisi artar
  function markFailed(id) {
    const s = sessions.get(id);
    let f = failing.get(id);
    if (!f) {
      f = { since: Date.now(), lastSavedAt: s && Number.isFinite(s.savedAt) ? s.savedAt : 0, attempt: 0 };
      failing.set(id, f);
      if (saveErrorListener) {
        try { saveErrorListener(id, { since: f.since, lastSavedAt: f.lastSavedAt }); } catch (e) { console.error(`[db] kayit hatasi bildirimi: ${e.message}`); }
      }
    }
    f.attempt++;
  }

  // Yazim basarili: hata surduyse kalkti
  function markSaved(id) {
    if (!failing.has(id)) return;
    failing.delete(id);
    console.log(`[db] ${id}: diske yazım yeniden çalışıyor, son hâl kaydedildi / writing to disk works again, the latest state was saved`);
    if (saveErrorListener) {
      try { saveErrorListener(id, null); } catch (e) { console.error(`[db] kayit hatasi bildirimi: ${e.message}`); }
    }
  }

  // Tek yazim: o anki son hal (JSON doWrite'in ilk senkron adiminda kurulur, bu yuzden kirli bayragi once iner)
  async function runWrite(id) {
    dirty.delete(id);
    try {
      const done = await doWrite(id);
      writeFailures = 0;
      if (done === true) markSaved(id);
      return done === true;
    } catch (e) {
      writeFailures++;
      if (sessions.has(id)) {
        dirty.add(id);
        markFailed(id);
      }
      console.error(`[db] ${id} yazilamadi: ${e.message}`);
      return false;
    }
  }

  // Yazim bittiginde: kirli kaldiysa (yazim surerken degisti ya da yazim dustu) tek bir sonraki yazim kurulur
  function afterWrite(id) {
    if (!sessions.has(id) || !dirty.has(id) || frozen.has(id) || timers.has(id) || queued.has(id) || writing.has(id)) return;
    const f = failing.get(id);
    if (f) schedule(id, retryDelay(f), true);
    else schedule(id, saveDelay);
  }

  // Ayni oturumun yazimlari sirayla gider; sirada baslamamis bir yazim varsa yenisi eklenmez (o yazim basladiginda
  // son hali yazar). Doner: Promise<dosya yazildi mi>
  function writeNow(id) {
    if (queued.has(id)) return queued.get(id);
    const prev = writing.get(id) || Promise.resolve();
    const p = prev.then(() => {
      if (queued.get(id) === p) queued.delete(id);
      return runWrite(id);
    });
    queued.set(id, p);
    writing.set(id, p);
    p.then(() => {
      if (writing.get(id) === p) writing.delete(id);
      afterWrite(id);
    });
    return p;
  }

  function save(id) {
    if (!sessions.has(id) || frozen.has(id)) return;
    saveSeq.set(id, (saveSeq.get(id) || 0) + 1);
    touch(id);
    dirty.add(id);
    // Yazim dusuyorsa yeni degisiklik yeniden deneme zamanlayicisini bozmaz: son hal siradaki denemede yazilir
    if (failing.has(id)) {
      if (!timers.has(id) && !queued.has(id) && !writing.has(id)) schedule(id, retryDelay(failing.get(id)), true);
      return;
    }
    // v19 dogrulama notu D-6: kurulu bekleme bastan baslatilmaz. Pes pese degisiklik yazimi ertelemez; ilk kaydedilmemis
    // degisiklikten en gec saveDelay sonra son hal yazilir (sert kapanista kaybolabilecek sure bekleme kadar kalir)
    if (timers.has(id)) return;
    schedule(id, saveDelay);
  }

  function uniqueCode() {
    for (let i = 0; i < 1000; i++) {
      const c = joinCode();
      if (!codes.has(c)) return c;
    }
    throw bilingualError('Katılım kodu üretilemedi', 'Could not generate a join code');
  }

  // ---- arsiv ve cop (SPEC-v7 2)

  // Bakilamayan (kilitli, izinsiz) dosya VARDIR: yok sayilsaydi tasima onu geride birakir, gecmisi sahipsiz diye silinirdi
  const exists = (p) => { try { fs.statSync(p); return true; } catch (e) { return !missing(e); } };

  // [[kaynak, hedef]] sirayla tasinir (kaynagi olmayan atlanir); biri duserse tasinanlar geri alinir ve hata firlar.
  // Hedefte beklenmeyen eski bir dosya/klasor varsa silinmez, yanina "-eski-<zaman>" adiyla alinir.
  async function moveAll(pairs) {
    const done = [];
    try {
      for (const [from, to] of pairs) {
        if (!exists(from)) continue;
        await fsp.mkdir(path.dirname(to), { recursive: true });
        if (exists(to)) await renameWithRetry(to, `${to}-eski-${fileStamp()}`);
        await renameWithRetry(from, to);
        done.push([from, to]);
      }
    } catch (e) {
      // Geri alma da kilide takilabilir: denenmeden birakilsaydi kayit noktalari arsivde, komite acikta kalirdi
      for (const [from, to] of done.reverse()) {
        await renameWithRetry(to, from).catch((err) => console.error(`[db] ${to} geri alınamadı, elle ${from} yerine taşıyın / could not be moved back, move it to ${from} by hand: ${err.message}`));
      }
      throw e;
    }
  }

  // Bekleyen yazimi bitirir, son hali diske yazar ve dosyalari destDir altina tasir; sonra bellekten cikarir.
  // extra: tasinacak ek [kaynak, hedef] ciftleri (cop icin otomatik yedekler)
  async function moveOut(id, destDir, meta, extra = []) {
    const s = sessions.get(id);
    if (!s) throw bilingualError('Oturum bulunamadı', 'Session not found');
    if (!writable()) {
      throw bilingualError('Veri klasörü bu sunucunun değil; komitenin dosyaları taşınamaz',
        'The data folder is not held by this server; the committee files cannot be moved');
    }
    frozen.add(id);
    try {
      if (timers.has(id)) { clearTimeout(timers.get(id)); timers.delete(id); }
      await (writing.get(id) || Promise.resolve());
      await doWrite(id, { force: true });
      await fsp.mkdir(destDir, { recursive: true });
      await moveAll([
        [rounds.dirOf(id), path.join(destDir, 'snapshots')],
        // SPEC-v11 karar 11 (GR-5): bulten gorselleri komiteyle birlikte arsive ya da cope gider
        [media.dirOf(id), path.join(destDir, 'media')],
        // v19: geri alma gecmisi komiteyle birlikte (arsivden donunce Ctrl+Z kaldigi yerden)
        [historyFileOf(id), path.join(destDir, 'history.json')],
        [fileOf(id), path.join(destDir, `${id}.json`)],
        ...extra,
      ]);
      media.forget(id);
    } catch (e) {
      frozen.delete(id);
      // v13 duzeltme RS-1: tasima basinda silinen kayit/yeniden deneme zamanlayicisi geri kurulur. Dondurulmusken gelen
      // degisiklikler save() ile isaretlenmedigi icin komite kirli sayilir; fazladan bir yazim zararsizdir.
      if (sessions.get(id) === s) { dirty.add(id); afterWrite(id); }
      console.error(`[db] ${id} taşınamadı / could not be moved: ${e.message}`);
      throw bilingualError('Komitenin dosyaları taşınamadı; komite açık kaldı, hiçbir şey silinmedi',
        'The committee files could not be moved; the committee stays open and nothing was deleted');
    }
    try {
      atomicWriteSync(path.join(destDir, 'meta.json'), JSON.stringify({
        id, code: s.code, name: s.name, nameEn: s.nameEn || '', ...meta,
      }));
    } catch (e) {
      console.warn(`[db] ${id}: meta.json yazılamadı / could not be written: ${e.message}`);
    }
    sessions.delete(id);
    lastUsed.delete(id);
    saveSeq.delete(id);
    dirty.delete(id);
    failing.delete(id);
    const key = String(s.code || '').toUpperCase();
    if (key && codes.get(key) === id) codes.delete(key);
    recovered.delete(id);
    frozen.delete(id);
    stored++;
    return s;
  }

  // Oturumun Kriz Masasi profillerinin giris ozetleri (meta.json icin; jeton ya da baska alan yok)
  const adminsOf = (s) => (Array.isArray(s && s.profiles) ? s.profiles : [])
    .filter((p) => p && p.role === 'admin' && typeof p.username === 'string' && typeof p.passHash === 'string')
    .map((p) => ({ username: p.username, passHash: p.passHash, role: 'admin' }));

  // SPEC-v23: komite tasinmadan once haber (index.js: bu bilgisayardaki ikinci yedek). Yalniz acik komite icin.
  async function announceMove(id) {
    if (typeof beforeMove !== 'function' || !sessions.has(id)) return;
    try { await beforeMove(id); } catch (e) { console.error(`[db] ${id}: taşıma öncesi yedek / backup before the move: ${e.message}`); }
  }

  // Arsiv: dosyalar archive/<id>/ altina (<id>.json, snapshots/, meta.json). Doner: { dir } (veri klasorune gore)
  async function archive(id) {
    if (typeof id !== 'string' || !ID_RE.test(id)) throw bilingualError('Oturum bulunamadı', 'Session not found');
    await announceMove(id);
    const s = sessions.get(id);
    const moved = await moveOut(id, path.join(archiveDir, id), { archivedAt: Date.now(), admins: adminsOf(s) });
    if (archivedIndex && moved && moved.code) archivedIndex.set(String(moved.code).toUpperCase(), id);
    return { dir: path.join('archive', id) };
  }

  // Silme: dosyalar (oturum, kriz turlari, otomatik yedekler) trash/<id>-<zaman>/ altina; sunucu hicbir seyi silmez
  async function trash(id) {
    if (typeof id !== 'string' || !ID_RE.test(id)) throw bilingualError('Oturum bulunamadı', 'Session not found');
    await announceMove(id);
    const at = Date.now();
    const folder = `${id}-${fileStamp(at)}`;
    const dest = path.join(trashDir, folder);
    // Gece denetimi D-5: komitenin goc yedegi (migration-backup/<id>-<zaman>.json, eski bicimde tam oturum) da cope gider;
    // "sildim" diyen kisinin verisi baska bir klasorde kalmasin
    let migrated = [];
    try { migrated = fs.readdirSync(migrationDir).filter((n) => n.startsWith(`${id}-`) && n.endsWith('.json')); } catch { migrated = []; }
    await moveOut(id, dest, { deletedAt: at }, [
      [path.join(backupsDir, id), path.join(dest, 'backups')],
      ...migrated.map((n) => [path.join(migrationDir, n), path.join(dest, 'migration-backup', n)]),
    ]);
    return { dir: path.join('trash', folder) };
  }

  function readMeta(id) {
    try {
      const meta = JSON.parse(fs.readFileSync(path.join(archiveDir, id, 'meta.json'), 'utf8'));
      return isObj(meta) ? meta : null;
    } catch { return null; }
  }

  // Arsiv klasorlerini bir kez tarar: KOD -> id. Once kucuk meta.json okunur; yoksa oturum dosyasi.
  // Dosyasi o an okunamayan arsiv varsa dizin saklanmaz, sonraki soruda yeniden kurulur
  function buildArchivedIndex() {
    const idx = new Map();
    idx.partial = false;
    let names = [];
    try { names = fs.readdirSync(archiveDir); } catch { names = []; }
    for (const id of names) {
      if (!ID_RE.test(id)) continue;
      const base = path.join(archiveDir, id);
      if (!exists(path.join(base, `${id}.json`))) continue;
      let meta = readMeta(id);
      if (!meta || typeof meta.code !== 'string') {
        try {
          const raw = JSON.parse(fs.readFileSync(path.join(base, `${id}.json`), 'utf8'));
          meta = { code: raw.code };
        } catch (e) { if (e.code && !missing(e)) idx.partial = true; continue; }
      }
      const key = String(meta.code || '').toUpperCase();
      if (key && !idx.has(key)) idx.set(key, id);
    }
    return idx;
  }

  // Arsivdeki oturum: { id, code, name, nameEn } ya da null
  function findArchived(code) {
    if (typeof code !== 'string' || !code.trim()) return null;
    const want = code.trim().toUpperCase();
    const idx = archivedIndex || buildArchivedIndex();
    archivedIndex = idx.partial ? null : idx;
    const id = idx.get(want);
    if (!id || sessions.has(id) || unloaded.has(id)) return null;
    if (!exists(path.join(archiveDir, id, `${id}.json`))) { idx.delete(want); return null; }
    const meta = readMeta(id) || {};
    return {
      id,
      code: typeof meta.code === 'string' ? meta.code : want,
      name: typeof meta.name === 'string' ? meta.name : '',
      nameEn: typeof meta.nameEn === 'string' ? meta.nameEn : '',
    };
  }

  // Arsivdeki komitenin Kriz Masasi giris ozetleri: [{ username, passHash, role: 'admin' }] ya da null (okunamadi).
  // meta.json'da yoksa (eski arsiv) buyuk dosya bir kez eszamansiz okunur ve ozetler meta.json'a yazilir.
  async function archivedAdmins(id) {
    if (typeof id !== 'string' || !ID_RE.test(id)) return null;
    const clean = (list) => list.filter((a) => isObj(a) && typeof a.username === 'string' && typeof a.passHash === 'string')
      .map((a) => ({ username: a.username, passHash: a.passHash, role: 'admin' }));
    const meta = readMeta(id);
    if (meta && Array.isArray(meta.admins)) return clean(meta.admins);
    if (adminsPending.has(id)) return adminsPending.get(id);
    const p = (async () => {
      let raw;
      const text = await readArchiveText(id);
      try { raw = JSON.parse(text); } catch { return null; }
      if (!isObj(raw) || raw.id !== id) return null;
      const admins = adminsOf(raw);
      if (writable()) {
        const next = { ...(meta || { id, code: raw.code, name: raw.name, nameEn: raw.nameEn || '' }), admins };
        try {
          atomicWriteSync(path.join(archiveDir, id, 'meta.json'), JSON.stringify(next));
        } catch (e) {
          console.warn(`[db] ${id}: arşiv meta.json yazılamadı / archive meta.json could not be written: ${e.message}`);
        }
      }
      return admins;
    })().finally(() => adminsPending.delete(id));
    adminsPending.set(id, p);
    return p;
  }

  // Arsivdeki oturum dosyasinin metni; yoksa ''. O an okunamiyorsa iki dilli hata (code ZORBY_UNREADABLE): "sifre hatali" denmesin
  async function readArchiveText(id) {
    try { return await readTextRetry(path.join(archiveDir, id, `${id}.json`)); } catch (e) {
      if (missing(e)) return '';
      throw Object.assign(bilingualError('Arşivdeki komitenin dosyası şu an okunamıyor; şifreniz yanlış değil. Başka bir program dosyayı kilitlemiş olabilir (yedekleme, virüs taraması). Biraz sonra yeniden deneyin.',
        'The file of the archived committee cannot be read right now; your password is not wrong. Another program may be holding the file (a backup or a virus scan). Try again shortly.'), { code: 'ZORBY_UNREADABLE' });
    }
  }

  // Arsivdeki oturum dosyasini eszamansiz okur, bellege eklemez: upgradeSession'dan gecmis oturum ya da null
  async function readArchivedAsync(id) {
    if (typeof id !== 'string' || !ID_RE.test(id)) return null;
    const text = await readArchiveText(id);
    try {
      const s = JSON.parse(text);
      if (!s || s.id !== id) return null;
      return upgradeSession(s, (msg) => console.warn(msg));
    } catch {
      return null;
    }
  }

  // Arsivdeki oturum dosyasini okur, bellege eklemez: upgradeSession'dan gecmis oturum ya da null
  function readArchived(id) {
    if (typeof id !== 'string' || !ID_RE.test(id)) return null;
    try {
      const s = JSON.parse(fs.readFileSync(path.join(archiveDir, id, `${id}.json`), 'utf8'));
      if (!s || s.id !== id) return null;
      return upgradeSession(s, (msg) => console.warn(msg));
    } catch {
      return null;
    }
  }

  // Arsivdeki oturumu geri getirir: dosyalar yerine tasinir, bellege eklenir. s: readArchived sonucu.
  // Katilim kodu bu arada baska oturuma verildiyse yeni kod uretilir.
  async function restoreArchived(id, s) {
    if (!s || s.id !== id) throw bilingualError('Arşivde böyle bir komite yok', 'No such committee in the archive');
    if (sessions.has(id) || unloaded.has(id)) throw bilingualError('Bu komite zaten açık', 'This committee is already open');
    if (restoring.has(id)) throw bilingualError('Bu komite şu anda geri getiriliyor', 'This committee is being brought back right now');
    restoring.add(id);
    try {
      return await restoreArchivedNow(id, s);
    } finally {
      restoring.delete(id);
    }
  }

  async function restoreArchivedNow(id, s) {
    if (!writable()) {
      throw bilingualError('Veri klasörü bu sunucunun değil; komite geri getirilemez',
        'The data folder is not held by this server; the committee cannot be brought back');
    }
    const src = path.join(archiveDir, id);
    try {
      await moveAll([
        [path.join(src, 'snapshots'), rounds.dirOf(id)],
        // SPEC-v11 karar 11 (GR-5): arsivden donen komite gorselleriyle doner
        [path.join(src, 'media'), media.dirOf(id)],
        [path.join(src, 'history.json'), historyFileOf(id)],
        [path.join(src, `${id}.json`), fileOf(id)],
      ]);
      media.forget(id);
    } catch (e) {
      console.error(`[db] ${id} arşivden taşınamadı / could not be moved out of the archive: ${e.message}`);
      throw bilingualError('Komitenin dosyaları arşivden taşınamadı', 'The committee files could not be moved out of the archive');
    }
    await fsp.unlink(path.join(src, 'meta.json')).catch(() => {});
    await fsp.rmdir(src).catch(() => {}); // bos degilse (beklenmeyen dosya) kalir
    if (!exists(src)) stored = Math.max(0, stored - 1);
    if (archivedIndex) for (const [k, v] of archivedIndex) if (v === id) archivedIndex.delete(k);
    if (!s.code || codes.has(String(s.code).toUpperCase())) s.code = uniqueCode();
    if (!Number.isFinite(s.savedAt)) s.savedAt = 0;
    sessions.set(id, s);
    index(s);
    migrateRounds(s, fileOf(id));
    setSavedBytes(s, statBytes(fileOf(id)));
    save(id);
    return s;
  }

  return {
    dir,
    root: rootDir,
    // Kriz turu dosyalari (server/snapshots.js createRoundStore)
    snapshots: rounds,
    // Bulten gorselleri (server/media.js createMediaStore; SPEC-v11 karar 11)
    media,
    load,
    archive,
    trash,
    findArchived,
    readArchived,
    readArchivedAsync,
    archivedAdmins,
    restoreArchived,
    // Yalniz bellekteki oturumlar (SPEC-v9 3: cikarilmis komite burada yok; periyodik yedek onu atlar). Jeton cozumu
    // icin resolveToken kullanin: cikarilmis komitenin jetonu da cozulur.
    all() { return sessions.values(); },
    // Bellekteki + cikarilmis komiteler (oturum tavani bunu sayar)
    count() { return sessions.size + unloaded.size; },
    // Jeton -> { session, profile, hash } ya da null (auth.js resolveToken ile ayni sonuc). Cikarilmis komitenin jetonu
    // ise komite yeniden yuklenir. Bulunan komitenin son erisim zamani tazelenir.
    resolveToken(token, now = Date.now()) {
      const found = resolveTokenIn(sessions.values(), token, now);
      if (found) { touch(found.session.id); return found; }
      if (!unloaded.size || typeof token !== 'string' || token.length < 20 || token.length > 200) return null;
      const hit = unloadedTokens.get(hashToken(token));
      // Suresi dolmus jeton icin komite yuklenmez (yuklense de resolveToken null doner)
      if (!hit || !Number.isFinite(hit.createdAt) || hit.createdAt + TOKEN_TTL_MS <= now) return null;
      const s = reload(hit.id);
      if (!s) return null;
      const again = resolveTokenIn([s], token, now);
      if (again) touch(s.id);
      return again;
    },
    // SPEC-v9 3: bostaki komiteyi bellekten cikarma
    idleUnloadMin: idleMs / 60000,
    // Bellekte mi (cikarilmamis)? Yuklemez.
    isLoaded(id) { return sessions.has(id); },
    // { loaded, unloaded }: bellekte ve cikarilmis komite sayisi
    idleStats() { return { loaded: sessions.size, unloaded: unloaded.size }; },
    // fn(id) true ise komite mesgul, cikarilmaz (realtime.js: bagli soket, suren catisma, kapanis)
    setUnloadGuard(fn) { unloadGuard = typeof fn === 'function' ? fn : null; },
    // SPEC-v23: fn(id) arsivleme ve silmeden once beklenir
    onBeforeMove(fn) { beforeMove = typeof fn === 'function' ? fn : null; },
    unloadIdle,
    // Periyodik tarama (idleUnloadMin > 0 ise). beforeUnload(oturum): cikarmadan once (index.js: degistiyse yedek)
    startIdleUnload({ beforeUnload: fn = null, intervalMs = IDLE_SWEEP_MS } = {}) {
      beforeUnload = typeof fn === 'function' ? fn : null;
      if (sweepTimer || !(idleMs > 0) || !(intervalMs > 0)) return;
      sweepTimer = setInterval(() => { unloadIdle(); }, intervalMs);
      if (sweepTimer.unref) sweepTimer.unref();
    },
    async stopIdleUnload() {
      if (sweepTimer) { clearInterval(sweepTimer); sweepTimer = null; }
      if (sweeping) await sweeping.catch(() => {});
    },
    // archive/ ve trash/ altindaki komite sayisi (gece denetimi 5)
    storedCount() { return stored; },
    // Ust uste dusen kayit sayisi (saglik ucu, gece denetimi 8)
    writeFailures() { return writeFailures; },
    // v13 duzeltme RS-5: son yazimi dusmus (saveError suren) bellekteki komite sayisi (saglik ucu)
    // minAttempts: en az bu kadar denemesi art arda dusmus komiteler (saglik ucu gecici tek dususu saymaz)
    failingCount(minAttempts = 1) { let n = 0; for (const [id, f] of failing) if (sessions.has(id) && f.attempt >= minAttempts) n++; return n; },
    // Oturum hala acik ve tasinmiyor mu? (yedek turu silinen/arsivlenen komiteyi yeniden yazmasin, gece D-5)
    // SPEC-v9 3: bellekten cikarilmis komitenin (dosyasi diskte, icerigi ayni) o sirada suren yedegi de gecerlidir.
    isActive(id, s) {
      if (typeof id !== 'string') return false;
      if (sessions.get(id) === s) return !frozen.has(id);
      return !!s && retired.get(s) === id && unloaded.has(id);
    },
    // Bu acilista bozuk dosyadan yedekle kurulduysa iki dilli bildirim (recoveryNotice), yoksa null
    recovery(id) { return recovered.get(id) || null; },
    // Cikarilmis komite (SPEC-v9 3) burada yeniden yuklenir; son erisim zamani tazelenmez (bildirimler cagirir)
    get(id) {
      if (typeof id !== 'string') return null;
      return sessions.get(id) || (unloaded.has(id) ? reload(id) : null);
    },
    getByCode(code) {
      if (typeof code !== 'string') return null;
      const id = codes.get(code.trim().toUpperCase());
      if (!id) return null;
      const s = sessions.get(id) || (unloaded.has(id) ? reload(id) : null);
      if (s) touch(id);
      return s;
    },
    // Yeni oturum ekler; id ve kod cakismasini onler. Hemen diske yazar.
    add(session) {
      while (sessions.has(session.id) || unloaded.has(session.id)) session.id = newId('s');
      session.code = uniqueCode();
      sessions.set(session.id, session);
      lastUsed.set(session.id, Date.now());
      index(session);
      writeNow(session.id);
      return session;
    },
    save,
    // v49 T-3: bu kodla girilememesi okunamayan bir dosyadan mi? 'yes': o komitenin dosyasi; 'maybe': kod bulunamadi ve kodu bilinmeyen
    // okunamayan komite var; '': hayir
    unreadable(code) {
      if (!unread.size || typeof code !== 'string') return '';
      const id = codes.get(code.trim().toUpperCase());
      if (id) return unread.has(id) ? 'yes' : '';
      return [...unread.keys()].some((x) => !(unloaded.get(x) || {}).code) ? 'maybe' : '';
    },
    // Dosyasi o an okunamayan komite sayisi (jetonu cozulemeyen istek "oturum gecersiz" almasin)
    unreadCount: () => unread.size,
    isDamaged: (code) => typeof code === 'string' && damaged.has(code.trim().toUpperCase()) && !codes.has(code.trim().toUpperCase()),
    // v19: kayitli geri alma gecmisi (server/undo.js load) ve kayitta yazilacak gecmis (fn(oturum) -> undo.js dump)
    readHistory,
    onHistoryDump(fn) { historySource = typeof fn === 'function' ? fn : null; },
    // Basarili her diske yazimdan sonra cagrilir: fn(id, savedAt)
    onSaved(fn) { savedListener = typeof fn === 'function' ? fn : null; },
    // SPEC-v13 I-1: yazim dusunce fn(id, { since, lastSavedAt }), ilk basarili yazimda fn(id, null)
    onSaveError(fn) { saveErrorListener = typeof fn === 'function' ? fn : null; },
    // Suren yazim hatasi: { since, lastSavedAt } ya da null (oturum dosyasina yazilmaz)
    saveError(id) {
      const f = failing.get(id);
      return f ? { since: f.since, lastSavedAt: f.lastSavedAt } : null;
    },
    // Bekleyen tum yazimlari hemen yap ve bitmesini bekle. final: kapanis (sonra yeni zamanlayici kurulmaz).
    // timeoutMs: bu kadar beklenir (kapanis siniri asilmasin; yarim kalan yazim ana dosyayi bozmaz, gecici dosyadadir).
    // Doner: diske yazilmamis degisikligi kalan komite sayisi (0 = hepsi yazildi)
    async flush({ final = false, timeoutMs = 0 } = {}) {
      if (final) { stopped = true; clearTimeout(unreadTimer); unreadTimer = null; }
      const deadline = timeoutMs > 0 ? monoNow() + timeoutMs : Infinity;
      const wait = async (p) => {
        if (deadline === Infinity) { await p; return; }
        let timer;
        await Promise.race([p, new Promise((resolve) => { timer = setTimeout(resolve, Math.max(0, deadline - monoNow())); })]);
        clearTimeout(timer);
      };
      for (const [id, tm] of timers) { clearTimeout(tm); timers.delete(id); writeNow(id); }
      // v13 duzeltme RS-1: zamanlayicisi olmayan kirli ya da yazimi dusmus komite de ilk turda bir kez denenir
      for (const id of new Set([...dirty, ...failing.keys()])) {
        if (sessions.has(id) && !frozen.has(id) && !queued.has(id) && !writing.has(id)) writeNow(id);
      }
      await wait(Promise.all([...writing.values()]));
      // Yazim surerken gelen degisiklik (kirli, hata yok): ikinci ve son tur. Dusen yazim kapanista yeniden denenmez.
      const again = [...dirty].filter((id) => sessions.has(id) && !failing.has(id) && !writing.has(id) && !frozen.has(id));
      if (again.length && monoNow() < deadline) {
        for (const id of again) { if (timers.has(id)) { clearTimeout(timers.get(id)); timers.delete(id); } writeNow(id); }
        await wait(Promise.all([...writing.values()]));
      }
      let unsaved = 0;
      for (const id of sessions.keys()) if (dirty.has(id) || failing.has(id) || writing.has(id)) unsaved++;
      return unsaved;
    },
  };
}
