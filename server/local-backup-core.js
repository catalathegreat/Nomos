// Komitelerin bu bilgisayardaki ikinci yedegi: dosya isleri (SPEC-v23). Kurgusal Model BM kriz haritasi; zararsiz
// egitim yazilimi. Zamanlama ve yer secimi server/local-backup.js'te, agir is server/local-backup-worker.js'te, geri
// yukleme server/local-backup-restore.js'te.
//
// Yedek kendi kendine yeten tek bir zip'tir: "Zorby Map 2026-11-24 14-30.zip"
//   veri/<veri klasorundeki yol>   sessions, history, snapshots, media, archive, trash, migration-backup
//   dosyalar.json                  { files: [{ path, size, sha256, damaged? }] }
//   manifest.json                  okunur ozet: tarih, surum, komite adlari ve sayilari (sifre, katilim kodu, jeton yok)
//   BENI OKU - READ ME.txt         nedir, nasil geri yuklenir
// - Girmeyenler: onbellekler (icon-cache, terrain-cache), kilit, kurulum-anahtari.txt, tasima isaretleri, gecici
//   dosyalar ve ic backups/ (zaten ayni verinin 10 dakikalik kopyalari; komite dosyasinin kendisi burada).
// - Giris jetonlari (oturum dosyalarindaki tokens ozetleri; .bak, -eski- ve .bozuk- kopyalari dahil) yedege yazilmaz: eski
//   bir yedek geri yuklenince iptal edilmis girisler geri gelmesin; herkes sifresiyle yeniden girer. Sifre ozetleri girer
//   (yoksa girilemez).
// - Okunamayan veri dosyasi (izin, karantina, bozuk sektor) birkac denemeden sonra atlanir ve manifestte sayilir
//   (unreadable): tek dosya butun komitelerin yedegini durdurmaz. Eksik yedek saklama kuralinda tam yedegin yerini almaz.
// - Siralama saatle degil, manifestteki order ile (saat ile onceki order + 1'in buyugu): saat ileri ya da geri kayarsa da en
//   yeni yedek en yeni kalir.
// - Once gecici ada yazilir, fsync, sonra bastan sona geri okunup dogrulanir (CRC, SHA-256, JSON), en son adi degisir.
// - Sira: gecmis (history) once, oturum sonra, kayit noktalari ve gorseller en son okunur: gecmis oturumdan ileri
//   gitmez, oturumun gosterdigi kayit noktasi ve gorsel yedekte bulunur. Yedek sirasinda komite tasinirsa (arsiv, cop)
//   yedek bastan alinir: ne eksik ne iki yerde kalir.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { createZipWriter, openZip, readZipEntry, pumpZipEntry, ZipError, ZIP_BUFFER_MAX } from './zip.js';

export const LOCAL_BACKUP_FORMAT = 'zorby-map-yerel-yedek';
export const LOCAL_BACKUP_VERSION = 1;
export const MANIFEST = 'manifest.json';
export const FILE_LIST = 'dosyalar.json';
export const READ_ME = 'BENI OKU - READ ME.txt';
const DATA_PREFIX = 'veri/';
// Komite tasiyan klasorler, okuma sirasiyla. Veri klasorune yeni bir klasor eklenirse ya buraya ya asagidaki haric
// listesine yazilir (test/v23-yerel-yedek.test.js sunucu kaynagini tarar)
export const DATA_DIRS = ['history', 'sessions', 'snapshots', 'media', 'archive', 'trash', 'migration-backup'];
export const EXCLUDED_DIRS = ['backups', 'icon-cache', 'terrain-cache'];

export const MIN_FREE_BYTES = 500 * 1024 * 1024;
export const TOTAL_MAX_BYTES = 2 * 1024 * 1024 * 1024;
export const KEEP_LAST = 5;
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
// Saklama yasi: iki yedek arasindaki daha uzun bosluk bu kadar sayilir. Saat bir kez ileri kayinca ya da uygulama aylarca
// acilmayinca butun gecmis bir anda silinmesin.
export const GAP_MAX_MS = 8 * DAY;
export const KEEP_ALL_MS = DAY;
export const KEEP_DAILY_MS = 30 * DAY;
export const KEEP_WEEKLY_MS = 183 * DAY;
// Bir komitenin son yedegi (daha yeni hicbir yedekte yoksa) bu kadar korunur; en cok PROTECT_MAX yedek
export const PROTECT_MS = 365 * DAY;
export const PROTECT_MAX = 5;

// Tek dosya ve toplam acilmis boyut tavani (yazarken de ayni kural: yazilan yedek her zaman geri yuklenebilir)
export const FILE_MAX_BYTES = 512 * 1024 * 1024;
export const UNPACKED_MAX_BYTES = 8 * 1024 * 1024 * 1024;
const RATIO_MAX = 200;
const RATIO_SLACK = 64 * 1024 * 1024;
const MANIFEST_MAX = 4 * 1024 * 1024;
// Manifeste yazilan okunamayan dosya yolu sayisi (sayi tam yazilir) ve tam sabirla denenen okunamayan dosya sayisi
const UNREADABLE_LIST = 200;
const PATIENT_FILES = 10;

const NAME_RE = /^Zorby Map \d{4}-\d{2}-\d{2} \d{2}-\d{2}(?:-\d{2})?(?: \(\d+\))?\.zip$/;
const TMP_RE = /^\.zorby-yedek-([0-9a-f]{16})-(\d{1,10})-[0-9a-f]{8}\.tmp$/;
const SID_RE = /^s_[a-z0-9]{6,24}$/;
const SEGMENT_RE = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,119}$/;
const WIN_RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i;
const LEAF_RE = /^[a-z0-9_]+(?:-[0-9TZ-]+)?\.json(?:\.bak|\.bozuk-[0-9TZ-]+|-eski-[0-9TZ-]+)?$/i;
const MEDIA_LEAF_RE = /^md_[a-z0-9]{12,24}(?:\.[pm])?$/;
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pad = (n) => String(n).padStart(2, '0');
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

// Iki dilli yedek hatasi. code kullaniciya gidecek kisa nedeni secer (local-backup.js reasonOf); mesajda yol olabilir,
// bu yuzden istemciye mesaj degil neden gider.
export class LocalBackupError extends Error {
  constructor(message, messageEn, code = 'ZORBY_LOCAL_BACKUP') {
    super(message);
    this.messageEn = messageEn;
    this.code = code;
  }
}

// ---------------------------------------------------------------- kaynaktan okuma

const gone = (e) => e.code === 'ENOENT' || e.code === 'ENOTDIR';
// Surecin kendi siniri: dosyanin kusuru degil, yedek duser ve sonra yeniden denenir
const RESOURCE = new Set(['EMFILE', 'ENFILE', 'ENOMEM']);
const unreadable = (rel, e) => new LocalBackupError(`Veri dosyası okunamadı: ${rel} (${e.code || e.message})`,
  `A data file could not be read: ${rel} (${e.code || e.message})`, 'ZORBY_SOURCE');

// Veri klasorunden okuma. Dosya kaybolduysa hata aynen firlar (ENOENT); okunamiyorsa birkac denemeden sonra ZORBY_SOURCE:
// yedek klasorunun hatasiyla (dolu disk, izin) karismasin.
async function fromSource(rel, fn, tries = 5) {
  for (let i = 0; ; i++) {
    try { return await fn(); } catch (e) {
      if (gone(e) || e.target) throw e; // kayboldu, ya da kaynak degil yedek dosyasi yazilamadi
      if (i < tries - 1) { await sleep(40 * 2 ** i); continue; }
      if (RESOURCE.has(e.code)) throw e;
      throw e.code === 'ZORBY_SOURCE' ? e : unreadable(rel, e);
    }
  }
}

// ---------------------------------------------------------------- yollar

// Veri klasorune gore (/ ayracli) bu yol yedege girer mi, geri yuklenebilir mi? Iki yonde ayni kural: yol kacisi
// ("..", mutlak yol, surucu harfi, ters bolu), gizli ad, ayrilmis Windows adi ve beklenmeyen dosya turu gecmez.
export function isDataPath(rel) {
  if (typeof rel !== 'string' || rel.length > 300) return false;
  const parts = rel.split('/');
  if (parts.length < 2 || parts.length > 6 || !DATA_DIRS.includes(parts[0])) return false;
  for (const p of parts) {
    if (!SEGMENT_RE.test(p) || p.endsWith('.') || p.includes('..') || WIN_RESERVED.test(p)) return false;
  }
  if (parts[0] === 'trash' && parts.length > 2 && parts[2] === 'backups') return false; // ic yedek kopyalari
  const leaf = parts[parts.length - 1];
  return LEAF_RE.test(leaf) || MEDIA_LEAF_RE.test(leaf);
}

// Sessizce atlananlar: gecici dosyalar, isletim sistemi dosyalari ve copteki ic yedekler
function isNoise(rel) {
  const leaf = rel.slice(rel.lastIndexOf('/') + 1);
  return /\.tmp(\.\d+)?$/.test(leaf) || /^(\.DS_Store|\._.*|Thumbs\.db|desktop\.ini)$/i.test(leaf) || /^trash\/[^/]+\/backups\//.test(rel);
}

// Bir yolun komitesi: { where: 'sessions' | 'archive' | 'trash', id, folder } ya da null
function committeeOf(rel) {
  const p = rel.split('/');
  if (p[0] === 'sessions' && p.length === 2 && p[1].endsWith('.json')) {
    const id = p[1].slice(0, -5);
    return SID_RE.test(id) ? { where: 'sessions', id } : null;
  }
  if (p[0] === 'archive' && p.length === 3 && SID_RE.test(p[1]) && p[2] === `${p[1]}.json`) return { where: 'archive', id: p[1] };
  if (p[0] === 'trash' && p.length === 3) {
    const id = p[1].split('-')[0];
    return SID_RE.test(id) && p[2] === `${id}.json` ? { where: 'trash', id } : null;
  }
  return null;
}

async function walk(dataDir, top, faults = null) {
  const files = [];
  const skipped = [];
  const unread = []; // listelenemeyen klasor, bakilamayan dosya
  const visit = async (rel, depth) => {
    let entries;
    try {
      entries = await fromSource(rel, async () => {
        if (faults && faults.read) await faults.read(rel, 'list');
        return fsp.readdir(path.join(dataDir, ...rel.split('/')), { withFileTypes: true });
      }, 3);
    } catch (e) {
      if (gone(e)) return;
      if (e.code !== 'ZORBY_SOURCE') throw e;
      unread.push(rel);
      return;
    }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const e of entries) {
      const r = `${rel}/${e.name}`;
      if (e.isDirectory()) { if (depth < 6) await visit(r, depth + 1); continue; }
      if (isNoise(r)) continue;
      if (!e.isFile() || !isDataPath(r)) { skipped.push(r); continue; }
      try {
        const st = await fromSource(r, async () => {
          if (faults && faults.read) await faults.read(r, 'stat');
          return fsp.stat(path.join(dataDir, ...r.split('/')));
        }, 3);
        files.push({ rel: r, size: st.size, mtimeMs: st.mtimeMs });
      } catch (err) {
        if (gone(err)) continue;
        if (err.code !== 'ZORBY_SOURCE') throw err;
        unread.push(r);
      }
    }
  };
  await visit(top, 1);
  return { files, skipped, unread };
}

// Veri klasorunun o anki listesi. Parmak izi: yol, boyut ve degisme zamani (icerik okunmaz)
export async function scanData(dataDir, faults = null) {
  const files = [];
  const skipped = [];
  const unread = [];
  for (const top of DATA_DIRS) {
    const r = await walk(dataDir, top, faults);
    files.push(...r.files);
    skipped.push(...r.skipped);
    unread.push(...r.unread);
  }
  const h = crypto.createHash('sha256');
  const committees = [];
  let bytes = 0;
  for (const f of files) {
    h.update(`${f.rel}|${f.size}|${Math.round(f.mtimeMs)}\n`);
    bytes += f.size;
    const c = committeeOf(f.rel);
    if (c) committees.push({ ...c, rel: f.rel });
  }
  for (const rel of unread) h.update(`?${rel}\n`);
  return { files, skipped, unread, bytes, committees, fingerprint: h.digest('hex') };
}

// Yedek alinirken komite tasindi mi (arsiv, cop, geri acma)? Basta var olan bir komitenin dosyasi baska yere gittiyse ya da
// yeni bir yerde de belirdiyse evet. (Arada acilan yeni komite tasinma degildir; siradaki yedege girer.)
function committeesMoved(before, after) {
  const places = (scan) => {
    const m = new Map();
    for (const c of scan.committees) m.set(c.id, [...(m.get(c.id) || []), c.rel]);
    return m;
  };
  const later = places(after);
  return [...places(before)].some(([id, rels]) => [...rels].sort().join() !== [...(later.get(id) || [])].sort().join());
}

// Kayit noktasi ya da gorsel arada kayboldu mu? Tasimada komite dosyasi en son gider: tasima yarida iken biten yedekte
// yalniz bunlar eksiktir.
function companionsGone(before, after) {
  const now = new Set(after.files.map((f) => f.rel));
  return before.files.some((f) => /^(snapshots|media)\//.test(f.rel) && !now.has(f.rel));
}

// Veri klasorunde komite (ya da komite parcasi) var mi? Okunamayan klasor "var" sayilir: dokunulmaz.
export function hasCommittees(dataDir) {
  const any = (dir) => {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return !(e.code === 'ENOENT' || e.code === 'ENOTDIR'); }
    return entries.some((e) => (e.isDirectory() ? any(path.join(dir, e.name)) : !/\.tmp(\.\d+)?$/.test(e.name)));
  };
  return [...DATA_DIRS, 'backups'].some((d) => any(path.join(dataDir, d)));
}

// Acik ya da arsivlenmis komite sayisi (yalniz adlara bakar; cop, yedek ve parcalar sayilmaz). Okunamayan klasor: -1
export function openCommittees(dataDir) {
  const list = (dir) => { try { return fs.readdirSync(dir); } catch (e) { if (gone(e)) return []; throw e; } };
  try {
    const ids = new Set();
    for (const n of list(path.join(dataDir, 'sessions'))) {
      const m = /^(s_[a-z0-9]{6,24})\.json(?:\.bak)?$/.exec(n);
      if (m) ids.add(m[1]);
    }
    for (const n of list(path.join(dataDir, 'archive'))) {
      if (SID_RE.test(n) && fs.existsSync(path.join(dataDir, 'archive', n, `${n}.json`))) ids.add(n);
    }
    return ids.size;
  } catch { return -1; }
}

// Bu yedegi hangi bilgisayardaki hangi veri klasoru yazdi: yol ve makine adi degil, ozeti. Saklama kurali yalniz ayni
// kaynagin yedeklerini siler (iki kurulum ayni klasore yazsa da birbirininkine dokunmaz). macOS'ta makine adi agdan aga
// degisebildigi icin kullanilmaz (eski yedekler baska kaynagin sayilip birikmesin).
export function sourceOf(dataDir, host = os.hostname(), platform = process.platform) {
  let p = path.resolve(dataDir);
  if (platform === 'win32') p = p.toLowerCase();
  return sha256(`${platform === 'darwin' ? '' : host}|${p}`).slice(0, 16);
}

// ---------------------------------------------------------------- yazma

export function backupFileName(ms, seconds = false) {
  const d = new Date(ms);
  return `Zorby Map ${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}-${pad(d.getMinutes())}${seconds ? `-${pad(d.getSeconds())}` : ''}.zip`;
}
export const isBackupFileName = (name) => NAME_RE.test(name);
export const tmpFileName = (source) => `.zorby-yedek-${source}-${process.pid}-${crypto.randomBytes(4).toString('hex')}.tmp`;

function* freeNames(at) {
  yield backupFileName(at);
  yield backupFileName(at, true);
  for (let i = 2; ; i++) yield backupFileName(at, true).replace(/\.zip$/, ` (${i}).zip`);
}

const BUSY = new Set(['EBUSY', 'EPERM', 'EACCES', 'EMFILE']);
async function retryBusy(fn, tries = 5) {
  for (let i = 0; ; i++) {
    try { return await fn(); } catch (e) {
      if (!BUSY.has(e.code) || i >= tries - 1) throw e;
      await sleep(40 * 2 ** i);
    }
  }
}

// Gecici dosyaya son adini verir; var olan hicbir dosyayi ezmez (ayni dakikada iki yazici: sunucu ve "simdi" araci).
// Sabit bag olmayan diskte (exFAT, ag klasoru) ad once bos dosyayla ayrilir. Doner: ad
async function publish(tmp, dir, at, faults) {
  for (const name of freeNames(at)) {
    const file = path.join(dir, name);
    try {
      if (faults && faults.link) await faults.link(file);
      await retryBusy(() => fsp.link(tmp, file), 2);
      await retryBusy(() => fsp.unlink(tmp), 8).catch(() => {});
      return name;
    } catch (e) { if (e.code === 'EEXIST') continue; }
    try { await (await fsp.open(file, 'wx', 0o600)).close(); } catch (e) {
      if (e.code === 'EEXIST') continue;
      throw e;
    }
    try { await retryBusy(() => fsp.rename(tmp, file), 8); } catch (e) {
      await fsp.unlink(file).catch(() => {});
      throw e;
    }
    return name;
  }
  return '';
}

// Klasorun (yoksa en yakin ustunun) diskindeki bos alan; olculemiyorsa Infinity
export async function freeBytes(dir) {
  for (let d = path.resolve(dir); ; d = path.dirname(d)) {
    try {
      const st = await fsp.statfs(d);
      return Number(st.bavail) * Number(st.bsize);
    } catch (e) {
      if (e.code !== 'ENOENT' || path.dirname(d) === d) return Infinity;
    }
  }
}

const isRawMedia = (rel) => MEDIA_LEAF_RE.test(rel.slice(rel.lastIndexOf('/') + 1)) && !rel.endsWith('.m');

// Bozuk (ayristirilamayan) oturum dosyasinda jeton listesi metinden bosaltilir; baska hicbir bayt degismez
function blankTokens(raw) {
  const text = raw.toString('latin1');
  if (!text.includes('"tokens"')) return raw;
  return Buffer.from(text.replace(/("tokens"\s*:\s*\[)(?:\s*\{[^{}[\]]*(?:\}\s*,?|$))+/g, '$1'), 'latin1');
}

// Oturum dosyasindaki giris jetonlari yedege yazilmaz: <id>.json ve yanindaki .json.bak, .json-eski-..., .json.bozuk-...
// Doner: { data, doc, damaged }
function prepareJson(rel, raw) {
  if (!/\.json([.-][^/]*)?$/.test(rel)) return { data: raw, doc: null, damaged: false };
  let doc;
  try { doc = JSON.parse(raw.toString('utf8')); } catch { return { data: blankTokens(raw), doc: null, damaged: rel.endsWith('.json') }; }
  if (isObj(doc) && Array.isArray(doc.tokens) && doc.tokens.length) {
    return { data: Buffer.from(JSON.stringify({ ...doc, tokens: [] }), 'utf8'), doc, damaged: false };
  }
  return { data: raw, doc, damaged: false };
}

async function* fileChunks(file, rel, faults) {
  try {
    if (faults && faults.read) await faults.read(rel, 'stream');
    for await (const c of fs.createReadStream(file, { highWaterMark: 1 << 20 })) yield c;
  } catch (e) {
    throw gone(e) || RESOURCE.has(e.code) ? e : unreadable(rel, e);
  }
}

const READ_ME_TEXT = [
  'Zorby Map',
  '',
  'Bu dosya Zorby Map komitelerinizin yedeğidir. Açmanıza gerek yok; olduğu gibi saklayın.',
  'Geri yüklemek için: Zorby Map klasöründeki "Zorby Map Yedekten Geri Yükle" dosyasını çalıştırın.',
  'Yeni bilgisayara taşımak için: bu dosyayı yeni bilgisayardaki yedek klasörüne kopyalayın, sonra geri yükleyin.',
  'Dosyada şifrelerin özetleri vardır (şifrelerin kendisi yoktur). Kimseyle paylaşmayın.',
  'Dosyayı açıp yeniden paketlemeyin; öyle bir dosya geri yüklenmez.',
  '',
  'This file is a backup of your Zorby Map committees. You do not need to open it; keep it as it is.',
  'To restore: run "Zorby Map Yedekten Geri Yükle" in the Zorby Map folder.',
  'To move to a new computer: copy this file into the backup folder there, then restore it.',
  'The file holds password hashes (not the passwords themselves). Do not share it.',
  'Do not unpack and repack it; such a file cannot be restored.',
  '',
].join('\r\n');

// Tek dosyayi zip'e yazar. Doner: { entry: { path, size, sha256, damaged? }, doc } ; dosya kaybolduysa ENOENT, okunamiyorsa
// ZORBY_SOURCE firlar (zip'te yarim kayit kalmaz)
async function addFile(zip, dataDir, rel, { tries, faults }) {
  const abs = path.join(dataDir, ...rel.split('/'));
  const name = DATA_PREFIX + rel;
  const st = await fromSource(rel, () => fsp.stat(abs), tries);
  if (st.size > FILE_MAX_BYTES) {
    throw new LocalBackupError(`Dosya yedek sınırından büyük: ${rel}`, `The file is over the backup limit: ${rel}`, 'ZORBY_ZIP_TOO_BIG');
  }
  if (st.size > ZIP_BUFFER_MAX && isRawMedia(rel)) {
    // Buyuk gorsel bellege alinmaz: once ozeti, sonra oldugu gibi. Yazarken okunamaz olursa kayit geri alinir (server/zip.js)
    return fromSource(rel, async () => {
      const sha = crypto.createHash('sha256');
      let crc = 0;
      let n = 0;
      for await (const c of fileChunks(abs, rel, faults)) { sha.update(c); crc = zlib.crc32(c, crc) >>> 0; n += c.length; }
      try {
        await zip.addStored({ name, size: n, crc, mtime: st.mtime }, fileChunks(abs, rel, faults));
      } catch (e) {
        if (e.code === 'ZORBY_SOURCE' || e.code === 'ZORBY_CHANGED' || gone(e)) throw e;
        throw Object.assign(e, { target: true });
      }
      return { entry: { path: rel, size: n, sha256: sha.digest('hex') }, doc: null };
    }, tries);
  }
  const raw = await fromSource(rel, async () => {
    if (faults && faults.read) await faults.read(rel, 'read');
    return fsp.readFile(abs);
  }, tries);
  const { data, doc, damaged } = prepareJson(rel, raw);
  await zip.add({ name, data, mtime: st.mtime, store: isRawMedia(rel) });
  const entry = { path: rel, size: data.length, sha256: sha256(data) };
  if (damaged) entry.damaged = true;
  return { entry, doc };
}

// Yedegi gecici dosyaya yazar. Doner: { counts, unread: okunamayan yollar }
async function writeZip(dataDir, tmpPath, { createdAt, order, appVersion, source, fingerprint, faults }) {
  const fh = await fsp.open(tmpPath, 'wx', 0o600);
  try {
    const zip = createZipWriter(fh);
    const list = [];
    const committees = [];
    const written = new Set();
    const unread = [];
    const counts = { open: 0, archived: 0, deleted: 0, files: 0, damaged: 0, skipped: 0, unreadable: 0, bytes: 0 };
    for (const top of DATA_DIRS) {
      const r = await walk(dataDir, top, faults);
      counts.skipped += r.skipped.length;
      unread.push(...r.unread);
      for (const f of r.files) {
        let res;
        // Cok dosya okunamiyorsa (disk bozuluyor) her birinde uzun uzun beklenmez
        const tries = unread.length < PATIENT_FILES ? 5 : 1;
        try { res = await addFile(zip, dataDir, f.rel, { tries, faults }); } catch (e) {
          if (gone(e)) continue; // yedek sirasinda silindi ya da tasindi (komitelerin yeri sonda denetlenir)
          if (e.code !== 'ZORBY_SOURCE') throw e;
          unread.push(f.rel);
          continue;
        }
        const { entry, doc } = res;
        list.push(entry);
        counts.files++;
        counts.bytes += entry.size;
        if (entry.damaged) counts.damaged++;
        if (counts.bytes > UNPACKED_MAX_BYTES) throw new LocalBackupError('Veri yedek sınırından büyük (8 GB)', 'The data is over the backup limit (8 GB)', 'ZORBY_ZIP_TOO_BIG');
        const c = committeeOf(f.rel);
        if (c) {
          written.add(c.id);
          if (c.where === 'trash') counts.deleted++;
          else {
            if (c.where === 'sessions') counts.open++; else counts.archived++;
            const text = (v) => (isObj(doc) && typeof doc[v] === 'string' ? doc[v] : '');
            committees.push({
              id: c.id, where: c.where, name: text('name'), nameEn: text('nameEn'),
              items: isObj(doc) && Array.isArray(doc.items) ? doc.items.length : 0,
              savedAt: isObj(doc) && Number.isFinite(doc.savedAt) ? doc.savedAt : 0,
            });
          }
        }
        if (faults && faults.afterFile) await faults.afterFile(f.rel);
      }
    }
    // Okunabilen tek komite yoksa bu bir yedek degildir: eski yedekler yerinde kalir ve uyarilir
    if (unread.length && !written.size) {
      throw new LocalBackupError(`Veri klasöründe hiçbir komite dosyası okunamadı (${unread[0]})`,
        `No committee file in the data folder could be read (${unread[0]})`, 'ZORBY_SOURCE');
    }
    counts.unreadable = unread.length;
    const when = new Date(createdAt);
    const listBuf = Buffer.from(JSON.stringify({ format: LOCAL_BACKUP_FORMAT, files: list }), 'utf8');
    await zip.add({ name: FILE_LIST, data: listBuf, mtime: when });
    const manifest = {
      format: LOCAL_BACKUP_FORMAT,
      version: LOCAL_BACKUP_VERSION,
      app: 'Zorby Map',
      appVersion,
      createdAt,
      createdAtText: whenText(createdAt),
      order,
      counts,
      committees,
      ...(unread.length ? { unreadable: unread.slice(0, UNREADABLE_LIST) } : {}),
      source,
      fingerprint,
      listSha256: sha256(listBuf),
    };
    await zip.add({ name: MANIFEST, data: Buffer.from(JSON.stringify(manifest, null, 2), 'utf8'), mtime: when });
    await zip.add({ name: READ_ME, data: Buffer.from(READ_ME_TEXT, 'utf8'), mtime: when });
    await zip.finish();
    await fh.sync();
    return { counts, unread };
  } finally {
    await fh.close();
  }
}

// Onceki (eksik) yedekte okunamayanlardan biri artik okunuyor mu? Dosyanin boyu ve zamani degismedigi icin parmak izi
// bunu gormez. Yollar manifestten gelir: yalniz veri klasorunun icine bakilir.
async function anyReadable(dataDir, rels, faults) {
  for (const rel of rels) {
    const parts = rel.split('/');
    if (!DATA_DIRS.includes(parts[0]) || parts.some((p) => !SEGMENT_RE.test(p) || p.includes('..'))) continue;
    const abs = path.join(dataDir, ...parts);
    try {
      if (faults && faults.read) await faults.read(rel, 'probe');
      if ((await fsp.stat(abs)).isDirectory()) await fsp.readdir(abs);
      else for await (const c of fs.createReadStream(abs, { highWaterMark: 1 << 20 })) void c;
      return true;
    } catch { /* hala okunamiyor ya da artik yok (yoklugu parmak izinde gorunur) */ }
  }
  return false;
}

// "24.11.2026 14:30" (yerel saat)
export function whenText(ms) {
  const d = new Date(ms);
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// Yeni yedek. Doner:
//   { made: false, reason: 'empty' | 'unchanged', latest, unread?, verified? }   hicbir sey yazilmadi
//   { made: true, file, name, bytes, createdAt, counts, unread, pruned, latest, damagedLatest? }
// latest: ayni kaynagin en yeni yedegi { name, createdAt, counts, unreadable } ya da null. privateDir: klasor bizim
// varsayilan klasorumuz (Unix'te izni 0700'e cekilir). tmpName: gecici dosyanin adi (is parcacigi kesilirse ana taraf
// siler). verifyLatest: degisiklik yoksa son yedek bastan sona okunur; diskte bozulduysa yenisi alinir (damagedLatest).
export async function createBackup({
  dataDir, dir, now = Date.now(), appVersion = '0', minFreeBytes = MIN_FREE_BYTES, totalMaxBytes = TOTAL_MAX_BYTES,
  force = false, tmpName = '', privateDir = false, verifyLatest = false, faults = null,
}) {
  const source = sourceOf(dataDir);
  const before = await scanData(dataDir, faults);
  const latest = (await listBackups(dir, { onlyOwnNames: true, now })).find((b) => b.source === source) || null;
  const brief = latest ? { name: latest.name, createdAt: latest.createdAt, counts: latest.counts, unreadable: latest.unreadable } : null;
  if (!before.files.length) {
    if (before.unread.length) {
      throw new LocalBackupError(`Veri klasörü okunamadı (${before.unread[0]})`, `The data folder could not be read (${before.unread[0]})`, 'ZORBY_SOURCE');
    }
    return { made: false, reason: 'empty', latest: brief };
  }
  let damagedLatest = '';
  if (!force && latest && latest.fingerprint === before.fingerprint
    && !(latest.unreadable && await anyReadable(dataDir, latest.unreadablePaths, faults))) {
    if (verifyLatest) {
      try { await verifyBackup(latest.file); } catch { damagedLatest = latest.name; }
    }
    if (!damagedLatest) return { made: false, reason: 'unchanged', latest: brief, unread: latest.unreadablePaths, ...(verifyLatest ? { verified: true } : {}) };
  }
  const order = Math.max(Math.round(now), latest ? latest.order + 1 : 0);

  const existed = fs.existsSync(dir);
  await fsp.mkdir(dir, { recursive: true, mode: 0o700 });
  // Unix: klasor yalniz kullaniciya acik. Kullanicinin verdigi ve onceden duran klasorun izni degistirilmez
  if (process.platform !== 'win32' && (!existed || privateDir)) await fsp.chmod(dir, 0o700).catch(() => {});
  const free = faults && Number.isFinite(faults.freeBytes) ? faults.freeBytes : await freeBytes(dir);
  if (free - before.bytes < minFreeBytes) {
    throw new LocalBackupError(`Diskte yeterli boş yer yok (${Math.round(free / 1048576)} MB boş)`, `Not enough free disk space (${Math.round(free / 1048576)} MB free)`, 'ZORBY_NO_SPACE');
  }
  await cleanTmp(dir, source);
  const tmp = path.join(dir, tmpName || tmpFileName(source));
  try {
    let written = null;
    for (let attempt = 0; !written; attempt++) {
      const scan = attempt ? await scanData(dataDir, faults) : before;
      const res = await writeZip(dataDir, tmp, { createdAt: now, order, appVersion, source, fingerprint: scan.fingerprint, faults });
      // Yedek surerken komite tasindiysa (arsiv, cop) ya da tasinmasi suruyorsa bastan: yedekte ne eksik ne iki yerde olsun
      const later = await scanData(dataDir, faults);
      const moved = committeesMoved(scan, later);
      if (!moved && (attempt >= 2 || !companionsGone(scan, later))) { written = res; break; }
      await fsp.unlink(tmp);
      if (attempt >= 2) throw new LocalBackupError('Yedek alınırken komiteler taşındı, yedek tamamlanamadı', 'Committees were moved while the backup was being taken; it could not be completed', 'ZORBY_MOVING');
    }
    if (faults && faults.afterWrite) await faults.afterWrite(tmp);
    try {
      await verifyBackup(tmp);
    } catch (e) {
      throw new LocalBackupError(`Yazılan yedek doğrulanamadı ve silindi: ${e.message}`, `The written backup could not be verified and was deleted: ${e.messageEn || e.message}`, 'ZORBY_VERIFY');
    }
    const name = await publish(tmp, dir, now, faults);
    const file = path.join(dir, name);
    await syncDir(dir);
    const bytes = (await fsp.stat(file)).size;
    const pruned = await prune(dir, { source, now, totalMaxBytes });
    return {
      made: true, file, name, bytes, createdAt: now, counts: written.counts, unread: written.unread.slice(0, UNREADABLE_LIST), pruned,
      latest: { name, createdAt: now, counts: written.counts, unreadable: written.counts.unreadable },
      ...(damagedLatest ? { damagedLatest } : {}),
    };
  } catch (e) {
    await fsp.unlink(tmp).catch(() => {});
    throw e;
  }
}

async function syncDir(dir) {
  if (process.platform === 'win32') return; // Windows'ta klasor fsync edilemez
  try {
    const fh = await fsp.open(dir, 'r');
    try { await fh.sync(); } finally { await fh.close(); }
  } catch { /* yalniz ek guvence */ }
}

function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

// Yarida kalmis yazimlarin gecici dosyalari: yalniz bu kaynagin ve yasamayan surecin
async function cleanTmp(dir, source) {
  for (const n of await fsp.readdir(dir)) {
    const m = TMP_RE.exec(n);
    if (!m || m[1] !== source || pidAlive(Number(m[2]))) continue;
    await fsp.unlink(path.join(dir, n)).catch(() => {});
  }
}

// ---------------------------------------------------------------- listeleme ve saklama

const DATE_MAX = 8.64e15; // Date'in alabildigi en buyuk deger
function checkManifest(m) {
  if (!isObj(m) || m.format !== LOCAL_BACKUP_FORMAT) return null;
  if (!Number.isFinite(m.createdAt) || Math.abs(m.createdAt) > DATE_MAX || !isObj(m.counts) || !Array.isArray(m.committees)) return null;
  return m;
}

// Dosyanin manifesti (yalniz merkez dizin ve manifest okunur) ya da null: bu ozelligin yedegi degil
export async function readManifest(file) {
  let fh;
  try { fh = await fsp.open(file, 'r'); } catch { return null; }
  try {
    const { size } = await fh.stat();
    const entries = await openZip(fh, size, { deep: false });
    const e = entries.find((x) => x.name === MANIFEST);
    if (!e) return null;
    const m = checkManifest(JSON.parse((await readZipEntry(fh, e, MANIFEST_MAX)).toString('utf8')));
    return m ? { manifest: m, size } : null;
  } catch {
    return null;
  } finally {
    await fh.close();
  }
}

const countOf = (v) => (Number.isInteger(v) && v >= 0 ? v : 0);
// Tek yedegin ozeti (manifestten) ya da null
export async function backupInfo(file) {
  const r = await readManifest(file);
  if (!r) return null;
  const m = r.manifest;
  return {
    file, name: path.basename(file), createdAt: m.createdAt, bytes: r.size, source: String(m.source || ''), fingerprint: m.fingerprint,
    order: Number.isSafeInteger(m.order) && m.order > 0 ? m.order : m.createdAt,
    unreadable: countOf(m.counts.unreadable),
    unreadablePaths: (Array.isArray(m.unreadable) ? m.unreadable : []).filter((p) => typeof p === 'string'),
    counts: { open: countOf(m.counts.open), archived: countOf(m.counts.archived), deleted: countOf(m.counts.deleted) },
    committees: m.committees.filter((c) => isObj(c) && typeof c.id === 'string')
      .map((c) => ({ id: c.id, where: c.where, name: String(c.name || ''), nameEn: String(c.nameEn || '') })),
  };
}

// Ayni kaynagin yedekleri, en yenisi basta: alinis sirasi (order) belirler, saat degil
const byOrder = (a, b) => (b.order ?? b.createdAt) - (a.order ?? a.createdAt) || b.createdAt - a.createdAt || (a.name < b.name ? 1 : -1);

// Klasordeki yedekler, en yenisi basta. Her kaynak kendi sirasinda; kaynaklar birbirine tarihle karisir (gelecek tarih
// bugun sayilir). onlyOwnNames: yalniz bu ozelligin adlandirma kalibi (saklama kurali); degilse klasordeki isaretli her
// zip (kullanici adini degistirmis olabilir; geri yukleme listesi).
export async function listBackups(dir, { onlyOwnNames = false, now = Date.now() } = {}) {
  let names;
  try { names = await fsp.readdir(dir, { withFileTypes: true }); } catch (e) {
    if (e.code === 'ENOENT' || e.code === 'ENOTDIR') return [];
    throw e;
  }
  const out = [];
  for (const d of names) {
    if (!d.isFile() || !/\.zip$/i.test(d.name) || (onlyOwnNames && !NAME_RE.test(d.name))) continue;
    const b = await backupInfo(path.join(dir, d.name));
    if (b) out.push(b);
  }
  const queues = new Map();
  for (const b of out) queues.set(b.source, [...(queues.get(b.source) || []), b]);
  for (const q of queues.values()) q.sort(byOrder);
  const merged = [];
  for (;;) {
    const heads = [...queues.values()].filter((q) => q.length);
    if (!heads.length) return merged;
    const at = (q) => Math.min(q[0].createdAt, now);
    heads.sort((x, y) => at(y) - at(x) || (x[0].name < y[0].name ? 1 : -1));
    merged.push(heads[0].shift());
  }
}

const dayKey = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };
// Haftanin pazartesisi (yerel saat)
const weekKey = (ms) => { const d = new Date(ms); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return dayKey(d.getTime()); };
const hourKey = (ms) => `${dayKey(ms)}-${new Date(ms).getHours()}`;

// Alinis sirasiyla yedekler ve saklama yaslari (age). Yas, aradaki bosluklarin toplamidir: bosluk en cok GAP_MAX_MS sayilir
// ve bir yedek kendinden sonra alinandan daha yeni sayilmaz (saat ileri ya da geri kaymis olabilir).
function timeline(list, now) {
  let clock = now;
  let age = 0;
  return [...list].sort(byOrder).map((b) => {
    const at = Math.min(b.createdAt, clock);
    age += Math.min(clock - at, GAP_MAX_MS);
    clock = at;
    return { ...b, age };
  });
}

// En yeni n yedek yerine gune yayilmis n yedek: en yenileri (n >= 4 ise iki) ve onceki gunlerin en yenileri; gun yetmezse
// yine en yenilerden tamamlanir.
function spread(list, n) {
  const pick = new Set(list.slice(0, n >= 4 ? 2 : 1));
  const days = new Set([...pick].map((b) => dayKey(b.createdAt)));
  for (const b of list) {
    if (pick.size >= n) break;
    if (days.has(dayKey(b.createdAt))) continue;
    days.add(dayKey(b.createdAt));
    pick.add(b);
  }
  for (const b of list) { if (pick.size >= n) break; pick.add(b); }
  return [...pick];
}

// Silinecek yedeklerin adlari. Saf fonksiyon. list: [{ name, createdAt, order?, bytes, unreadable?, committees: [{ id }] }]
// (tek kaynak).
// - son 24 saat hepsi, 30 gune kadar gunun en yenisi, 6 aya kadar haftanin en yenisi; en az KEEP_LAST yedek her zaman
//   (son tamlar ve son tamdan yeni eksikler; yetmezse en yenilerden tamamlanir);
// - korunan: bir komiteyi (acik ya da arsivde) tasiyan en yeni yedek, o komite daha yeni hicbir yedekte yoksa.
//   Komiteler toplu silinirse son dolu yedek boylece saklama kuraliyla gitmez (en cok PROTECT_MAX yedek, PROTECT_MS).
// - eksik yedek (unreadable) tam yedegin yerini almaz: gun, hafta, son KEEP_LAST ve korunan hesabi ayri yapilir;
// - son iki yedegin arasi GAP_MAX_MS'den uzunsa (saat kaymis ya da uygulama uzun sure acilmamis) yasa gore silinmez;
// - toplam totalMaxBytes'i asarsa: once saatinin en yenisi olmayanlar, sonra gununun en yenisi olmayanlar, en son gun ve
//   hafta temsilcileri; hep en eskiden baslayarak, her adimda once eksik yedekler. Zorunlu kalan KEEP_LAST yedek bu durumda
//   gune yayilir (son iki yedek ve onceki uc gunun en yenileri): buyuk veride gecmis birkac saate inmesin. Son tamdan yeni
//   eksikler bunlarin en cok ikisini alir; tam yedek azsa kalan yerler de eksiklerindir.
export function backupsToDelete(list, now = Date.now(), { totalMaxBytes = TOTAL_MAX_BYTES } = {}) {
  const sorted = timeline(list, now);
  const full = sorted.filter((b) => !b.unreadable);
  const part = sorted.filter((b) => b.unreadable);
  // Son tam yedekten sonraki eksikler: tek guncel kopya onlardir
  const partHead = full.length ? sorted.slice(0, sorted.indexOf(full[0])) : part;
  const guarded = new Set();
  const seen = new Set();
  const seenPart = new Set();
  sorted.forEach((b, i) => {
    const fresh = (b.committees || []).filter((c) => !seen.has(c.id) && !(b.unreadable && seenPart.has(c.id)));
    for (const c of fresh) (b.unreadable ? seenPart : seen).add(c.id);
    if (i === 0 || !fresh.length || guarded.size >= PROTECT_MAX || b.age > PROTECT_MS) return;
    guarded.add(b.name);
  });
  const names = (l) => l.map((b) => b.name);
  // En az KEEP_LAST: yetmeyen yerler listedeki en yenilerle dolar
  const atLeast = (set, from) => {
    for (const b of from) { if (set.size >= KEEP_LAST) break; set.add(b.name); }
    return set;
  };
  let must = atLeast(new Set([...guarded, ...names(full.slice(0, KEEP_LAST)), ...names(partHead.slice(0, KEEP_LAST))]), sorted);
  const keep = new Set(must);
  const jumped = sorted.length > 1 && sorted[1].age - sorted[0].age >= GAP_MAX_MS;
  const rank = new Map(); // ad -> 0 (saat ici fazla), 1 (gun ici fazla), 2 (gun ya da hafta temsilcisi)
  for (const stream of [full, part]) {
    const hours = new Set();
    const days = new Set();
    const weeks = new Set();
    for (const { name, createdAt, age } of stream) {
      const newHour = !hours.has(hourKey(createdAt));
      const newDay = !days.has(dayKey(createdAt));
      const newWeek = !weeks.has(weekKey(createdAt));
      hours.add(hourKey(createdAt)); days.add(dayKey(createdAt)); weeks.add(weekKey(createdAt));
      rank.set(name, newDay ? 2 : newHour ? 1 : 0);
      if (jumped || age <= KEEP_ALL_MS || (age <= KEEP_DAILY_MS && newDay) || (age <= KEEP_WEEKLY_MS && newWeek)) keep.add(name);
    }
  }
  let total = sorted.reduce((n, b) => (keep.has(b.name) ? n + b.bytes : n), 0);
  if (total > totalMaxBytes) {
    const kept = (l) => l.filter((b) => keep.has(b.name)); // yasi gecip ayiklanan yedek yer tutmaz
    const fullPlaces = KEEP_LAST - Math.min(2, partHead.length);
    const partPlaces = KEEP_LAST - Math.min(fullPlaces, full.length);
    must = atLeast(new Set([...guarded, ...names(spread(kept(full), fullPlaces)), ...names(spread(kept(partHead), partPlaces))]), kept(sorted));
    const oldestFirst = [...[...part].reverse(), ...[...full].reverse()];
    for (const r of [0, 1, 2]) {
      for (const b of oldestFirst) {
        if (total <= totalMaxBytes) break;
        if (!keep.has(b.name) || must.has(b.name) || rank.get(b.name) !== r) continue;
        keep.delete(b.name);
        total -= b.bytes;
      }
    }
  }
  return new Set(sorted.filter((b) => !keep.has(b.name)).map((b) => b.name));
}

// Saklama kurali: yalniz adi kaliba uyan, icinde isareti olan ve ayni kaynagin yazdigi dosyalar silinir. Doner: sayi
export async function prune(dir, { source, now = Date.now(), totalMaxBytes = TOTAL_MAX_BYTES }) {
  const own = (await listBackups(dir, { onlyOwnNames: true, now })).filter((b) => b.source === source);
  let n = 0;
  for (const name of backupsToDelete(own, now, { totalMaxBytes })) {
    try { await fsp.unlink(path.join(dir, name)); n++; } catch { /* kilitli: sonraki yedekte */ }
  }
  return n;
}

// ---------------------------------------------------------------- dogrulama

const notBackup = () => new LocalBackupError('Bu dosya sağlam bir Zorby Map yedeği değil. Dosyayı açıp yeniden paketlemeyin; yedek klasöründeki haliyle kullanın.',
  'This file is not a sound Zorby Map backup. Do not unpack and repack it; use it exactly as it is in the backup folder.', 'ZORBY_NOT_BACKUP');
export const badBackup = (tr, en) => new LocalBackupError(`Yedek kabul edilmedi: ${tr}`, `The backup was refused: ${en}`, 'ZORBY_BAD_BACKUP');
const OWN_ENTRIES = new Set([MANIFEST, FILE_LIST, READ_ME]);

// Yedegi bastan sona dogrular. onManifest(manifest, acilmisBoyut): dosyalardan once. onFile(rel, chunk | null): her
// dosyanin parcalari, sonra null (geri yukleme boyle acar). Doner: { manifest, files, bytes }
export async function verifyBackup(file, { onFile = null, onManifest = null } = {}) {
  const fh = await fsp.open(file, 'r');
  try {
    const { size } = await fh.stat();
    let entries;
    try {
      entries = await openZip(fh, size);
    } catch (e) {
      if (!(e instanceof ZipError)) throw e;
      throw e.code === 'ZORBY_ZIP_REFUSED' ? badBackup(e.message, e.messageEn) : notBackup();
    }
    const byName = new Map(entries.map((e) => [e.name, e]));
    if (!byName.has(MANIFEST) || !byName.has(FILE_LIST)) throw notBackup();
    // Boyut tavanlari okumadan once
    const bytes = entries.reduce((n, e) => n + e.size, 0);
    if (bytes > UNPACKED_MAX_BYTES || entries.some((e) => e.size > FILE_MAX_BYTES)) throw badBackup('açılmış boyutu çok büyük', 'its unpacked size is too large');
    if (bytes > size * RATIO_MAX + RATIO_SLACK) throw badBackup('sıkıştırma oranı olağan dışı', 'its compression ratio is abnormal');
    let manifest;
    let list;
    try {
      manifest = checkManifest(JSON.parse((await readZipEntry(fh, byName.get(MANIFEST), MANIFEST_MAX)).toString('utf8')));
      if (!manifest) throw notBackup();
      if (manifest.version !== LOCAL_BACKUP_VERSION) {
        const v = String(manifest.version).slice(0, 10);
        throw badBackup(`bu sürümün tanımadığı yedek sürümü (${v})`, `a backup version this version does not know (${v})`);
      }
      const listBuf = await readZipEntry(fh, byName.get(FILE_LIST));
      if (sha256(listBuf) !== manifest.listSha256) throw badBackup('dosya listesinin özeti tutmuyor', 'the checksum of the file list does not match');
      list = JSON.parse(listBuf.toString('utf8'));
    } catch (e) {
      if (e instanceof LocalBackupError) throw e;
      throw badBackup('manifest okunamadı', 'its manifest could not be read');
    }
    if (!isObj(list) || list.format !== LOCAL_BACKUP_FORMAT || !Array.isArray(list.files)) throw badBackup('dosya listesi geçersiz', 'its file list is invalid');
    const want = new Map();
    const lower = new Set();
    for (const f of list.files) {
      if (!isObj(f) || !isDataPath(f.path)) throw badBackup('beklenmeyen dosya adı ya da türü', 'unexpected file name or type');
      if (!Number.isInteger(f.size) || f.size < 0 || typeof f.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(f.sha256)) throw badBackup('dosya listesi geçersiz', 'its file list is invalid');
      if (lower.has(f.path.toLowerCase())) throw badBackup('aynı dosya iki kez', 'the same file twice');
      lower.add(f.path.toLowerCase());
      want.set(DATA_PREFIX + f.path, f);
    }
    const data = entries.filter((e) => !OWN_ENTRIES.has(e.name));
    for (const e of data) {
      const f = want.get(e.name);
      if (!f) throw badBackup('listede olmayan bir dosya var', 'it contains a file that is not on its list');
      if (f.size !== e.size) throw badBackup('dosya boyutu listeyle tutmuyor', 'a file size does not match the list');
    }
    if (data.length !== want.size) throw badBackup('listedeki bir dosya eksik', 'a file on its list is missing');
    if (onManifest) await onManifest(manifest, bytes);
    for (const e of data) {
      const f = want.get(e.name);
      const sha = crypto.createHash('sha256');
      const parse = f.path.endsWith('.json') && !f.damaged;
      const parts = [];
      try {
        await pumpZipEntry(fh, e, async (chunk) => {
          sha.update(chunk);
          if (parse) parts.push(chunk);
          if (onFile) await onFile(f.path, chunk);
        });
      } catch (err) {
        if (err instanceof ZipError) throw badBackup(`dosya bozuk (${f.path})`, `a file is damaged (${f.path})`);
        throw err;
      }
      if (sha.digest('hex') !== f.sha256) throw badBackup(`içerik özeti tutmuyor (${f.path})`, `a checksum does not match (${f.path})`);
      if (parse) {
        try { JSON.parse((parts.length === 1 ? parts[0] : Buffer.concat(parts)).toString('utf8')); } catch {
          throw badBackup(`dosya ayrıştırılamadı (${f.path})`, `a file could not be parsed (${f.path})`);
        }
      }
      if (onFile) await onFile(f.path, null);
    }
    return { manifest, files: list.files, bytes };
  } finally {
    await fh.close();
  }
}
