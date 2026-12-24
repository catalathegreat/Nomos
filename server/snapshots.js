// Zorby Map kriz turlari ayri dosyada (SPEC-v7 1): <dataDir>/snapshots/<oturumId>/<turId>.json
//
// - Tur dosyasi turun tam icerigini tasir: { format, version, sessionId, id, name, nameEn, createdAt, by, auto?, data }.
//   data bugunku kriz turu icerigidir (ops.js roundContent: katmanlar, ogeler, ulkeler, renk etiketleri, savas verisi).
// - Oturum dosyasinda yalniz baslik durur (roundHeader): { id, name, nameEn, createdAt, by, itemCount, bytes, auto? }.
// - Yazim atomik ve fsync'li (gecici dosya + rename, server/db.js writeFileSynced kalibi). Acilistaki goc (server/db.js)
//   ayni dosyalari es zamanli (Sync) yazar.
// - canWrite() false donerse (veri klasorunun kilidi baska sunucuda, server/lock.js) hicbir sey yazilmaz ve silinmez.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { writeFileSynced, renameWithRetry } from './db.js';
import { missing, readTextRetry, readTextRetrySync } from './read-retry.js';

export const ROUND_FORMAT = 'zorby-map-round';
export const ROUND_VERSION = 1;
// Tur kimligi dosya adidir: yol disina cikamasin (eski surum kimlikleri de bu bicimde: n_xxxxxxxx)
export const ROUND_ID_RE = /^[a-z]+_[a-z0-9]{6,24}$/;
const SID_RE = /^s_[a-z0-9]{6,24}$/;
// Otomatik "Geri yukleme oncesi" turu (eski surum dosyalarinda auto alani yok, addan taninir)
export const AUTO_ROUND_RE = /^(Geri yükleme öncesi|Before restore)/i;

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const sleepSync = (ms) => { try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); } catch { /* yoksa beklemeden */ } };

// Oturum dosyasina giren baslik. round: tur nesnesi (data ile ya da data'siz eski baslik), bytes: tur dosyasinin boyutu
export function roundHeader(round, bytes) {
  const n = isObj(round) ? round : {};
  const items = isObj(n.data) && Array.isArray(n.data.items) ? n.data.items.length : n.itemCount;
  const out = {
    id: String(n.id || ''),
    name: typeof n.name === 'string' ? n.name : '',
    nameEn: typeof n.nameEn === 'string' ? n.nameEn : '',
    createdAt: Number.isFinite(n.createdAt) ? n.createdAt : 0,
    by: typeof n.by === 'string' ? n.by : '',
    itemCount: Number.isFinite(items) ? items : 0,
    bytes: Number.isFinite(bytes) ? bytes : (Number.isFinite(n.bytes) ? n.bytes : 0),
  };
  if (n.auto === true || AUTO_ROUND_RE.test(out.name) || AUTO_ROUND_RE.test(out.nameEn)) out.auto = true;
  return out;
}

// Yedege ve istemciye giden baslik: icerik (data) hic yoktur. Eski bicimdeki (data tasiyan) tur da basliga iner.
export function headerOnly(n) {
  if (!isObj(n)) return null;
  if (!isObj(n.data)) {
    const { data, ...rest } = n;
    return rest;
  }
  return roundHeader(n, n.bytes);
}

// Tur dosyasinin belgesi; anahtar sirasi ust bilgi basta kalsin diye bilerek boyle
function roundDoc(sid, round) {
  return {
    format: ROUND_FORMAT,
    version: ROUND_VERSION,
    sessionId: sid,
    id: round.id,
    name: typeof round.name === 'string' ? round.name : '',
    nameEn: typeof round.nameEn === 'string' ? round.nameEn : '',
    createdAt: Number.isFinite(round.createdAt) ? round.createdAt : 0,
    by: typeof round.by === 'string' ? round.by : '',
    ...(round.auto === true ? { auto: true } : {}),
    data: round.data,
  };
}

// Okunan belge gecerli mi? Gecerliyse { id, name, nameEn, createdAt, by, auto?, data }
function parseDoc(sid, id, text) {
  let raw;
  try { raw = JSON.parse(text); } catch { return null; }
  if (!isObj(raw) || raw.format !== ROUND_FORMAT || raw.sessionId !== sid || raw.id !== id || !isObj(raw.data)) return null;
  return {
    id,
    name: typeof raw.name === 'string' ? raw.name : '',
    nameEn: typeof raw.nameEn === 'string' ? raw.nameEn : '',
    createdAt: Number.isFinite(raw.createdAt) ? raw.createdAt : 0,
    by: typeof raw.by === 'string' ? raw.by : '',
    ...(raw.auto === true ? { auto: true } : {}),
    data: raw.data,
  };
}

// Es zamanli fsync'li yazim (acilistaki goc ve oturum dosyasinin yeniden yazimi icin)
export function writeFileSyncedSync(file, data) {
  const fd = fs.openSync(file, 'w');
  let ok = false;
  try {
    fs.writeFileSync(fd, data, 'utf8');
    fs.fsyncSync(fd);
    ok = true;
  } finally {
    fs.closeSync(fd);
    if (!ok) { try { fs.unlinkSync(file); } catch { /* kilitli olabilir */ } } // server/db.js writeFileSynced ile ayni
  }
}

// Windows'ta (OneDrive, antivirus) rename gecici olarak EPERM/EBUSY verebilir: yeniden dene (renameWithRetry'nin es zamanlisi)
export function renameSyncRetry(tmp, file) {
  const RETRY = new Set(['EPERM', 'EBUSY', 'EACCES', 'ENOTEMPTY']);
  for (let i = 0; i < 8; i++) {
    try {
      fs.renameSync(tmp, file);
      return;
    } catch (e) {
      if (!RETRY.has(e.code)) throw e;
      sleepSync(20 * 2 ** i);
    }
  }
  // Son care (SPEC-v13 I-4, server/db.js renameWithRetry ile ayni): ana dosyanin ustune dogrudan kopyalanmaz. Icerik
  // ikinci bir gecici ada kopyalanip diske indirilir ve o ad tasinir; tutmazsa hata firlar (yazim dusmus sayilir).
  const second = `${tmp}.2`;
  let last = null;
  try {
    fs.copyFileSync(tmp, second);
    const fd = fs.openSync(second, 'r+');
    try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    for (let i = 0; i < 3; i++) {
      try {
        fs.renameSync(second, file);
        try { fs.unlinkSync(tmp); } catch { /* kalsin, acilista silinir */ }
        return;
      } catch (e) {
        if (!RETRY.has(e.code)) throw e;
        last = e;
        sleepSync(100 * (i + 1));
      }
    }
  } catch (e) {
    last = e;
  }
  try { fs.unlinkSync(second); } catch { /* yok */ }
  throw last;
}

// Atomik es zamanli yazim: gecici dosya (fsync) + rename. Hata olursa gecici dosya silinir ve hata firlar.
export function atomicWriteSync(file, text) {
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  writeFileSyncedSync(tmp, text);
  try {
    renameSyncRetry(tmp, file);
  } catch (e) {
    try { fs.unlinkSync(tmp); } catch { /* yok */ }
    throw e;
  }
}

function lockedError() {
  const e = new Error('Veri klasörü bu sunucunun değil; kayıt noktası diske yazılamaz');
  e.messageEn = 'The data folder is not held by this server; the save point cannot be written to disk';
  return e;
}

// dataDir: veri klasoru. canWrite: kilit denetimi (server/lock.js check). faults: yalniz testler (yazma hatasi benzetimi):
// { roundWrite(sid, id) } her tur dosyasi yazilmadan once cagrilir, hata firlatirsa yazim duser.
export function createRoundStore(dataDir, { canWrite = null, faults = null } = {}) {
  const root = path.join(path.resolve(dataDir), 'snapshots');
  const writable = () => typeof canWrite !== 'function' || !!canWrite();
  const fault = (name, ...args) => { if (faults && typeof faults[name] === 'function') faults[name](...args); };

  const dirOf = (sid) => {
    if (typeof sid !== 'string' || !SID_RE.test(sid)) throw new Error('gecersiz oturum kimligi');
    return path.join(root, sid);
  };
  const fileOf = (sid, id) => {
    if (typeof id !== 'string' || !ROUND_ID_RE.test(id)) throw new Error('gecersiz kayit kimligi');
    return path.join(dirOf(sid), `${id}.json`);
  };

  // round: { id, name, nameEn, createdAt, by, auto?, data } -> { bytes }
  async function write(sid, round) {
    if (!writable()) throw lockedError();
    if (!isObj(round) || !isObj(round.data)) throw new Error('kayit icerigi yok');
    const file = fileOf(sid, round.id);
    fault('roundWrite', sid, round.id);
    const text = JSON.stringify(roundDoc(sid, round));
    await fsp.mkdir(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    await writeFileSynced(tmp, text);
    try {
      await renameWithRetry(tmp, file);
    } catch (e) {
      await fsp.unlink(tmp).catch(() => {});
      throw e;
    }
    await fsp.unlink(`${file}.bak`).catch(() => {}); // SPEC-v13 I-4: eski son care kopyasi bayat kalmasin
    return { bytes: Buffer.byteLength(text) };
  }

  function writeSync(sid, round) {
    if (!writable()) throw lockedError();
    if (!isObj(round) || !isObj(round.data)) throw new Error('kayit icerigi yok');
    const file = fileOf(sid, round.id);
    fault('roundWrite', sid, round.id);
    const text = JSON.stringify(roundDoc(sid, round));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    atomicWriteSync(file, text);
    return { bytes: Buffer.byteLength(text) };
  }

  // Doner: tur ({ id, ..., data }) ya da null (dosya yok, bozuk ya da baska oturumun)
  async function read(sid, id) {
    let file;
    try { file = fileOf(sid, id); } catch { return null; }
    let text = null;
    // v49 T-3: dosya duruyor ama o an okunamiyorsa eski kopyaya (.bak) dusulmez: ad degisimi eski icerigi saglam dosyanin ustune yazardi
    try { text = await readTextRetry(file); } catch (e) { if (!missing(e)) return null; }
    const doc = text === null ? null : parseDoc(sid, id, text);
    if (doc) return doc;
    // SPEC-v13 I-4: ana dosya yok ya da bozuksa eski son care kopyasi (.bak) denenir
    let bak;
    try { bak = await fsp.readFile(`${file}.bak`, 'utf8'); } catch { return null; }
    const back = parseDoc(sid, id, bak);
    if (back) console.warn(`[kayıt] ${sid}/${id}: dosya okunamadı, .bak kopyası kullanıldı / file unreadable, the .bak copy was used`);
    return back;
  }

  function readSync(sid, id) {
    let file;
    try { file = fileOf(sid, id); } catch { return null; }
    let text = null;
    try { text = readTextRetrySync(file); } catch (e) { if (!missing(e)) return null; }
    const doc = text === null ? null : parseDoc(sid, id, text);
    if (doc) return doc;
    let bak;
    try { bak = fs.readFileSync(`${file}.bak`, 'utf8'); } catch { return null; }
    const back = parseDoc(sid, id, bak);
    if (back) console.warn(`[kayıt] ${sid}/${id}: dosya okunamadı, .bak kopyası kullanıldı / file unreadable, the .bak copy was used`);
    return back;
  }

  // Dosyasi duran tur kimlikleri (liste "dosyasi yok" isareti icin)
  async function existing(sid) {
    let names;
    try { names = await fsp.readdir(dirOf(sid)); } catch { return new Set(); }
    return new Set(names.filter((n) => n.endsWith('.json')).map((n) => n.slice(0, -5)).filter((id) => ROUND_ID_RE.test(id)));
  }

  async function remove(sid, id) {
    if (!writable()) return false;
    let file;
    try { file = fileOf(sid, id); } catch { return false; }
    await fsp.unlink(`${file}.bak`).catch(() => {}); // eski son care kopyasi silinen turu geri getirmesin
    try {
      await fsp.unlink(file);
      return true;
    } catch (e) {
      if (e.code !== 'ENOENT') console.error(`[kayıt] ${sid}/${id} silinemedi / could not be deleted: ${e.message}`);
      return false;
    }
  }

  // Ad degisimi dosyada da (baslik oturumda ops.js'te degisir). Dosya yoksa ya da bozuksa false.
  async function rename(sid, id, name, nameEn) {
    if (!writable()) return false;
    const cur = await read(sid, id);
    if (!cur) return false;
    await write(sid, { ...cur, name, nameEn });
    return true;
  }

  // Oturumun bu acilistan onceki yarim yazimlarindan kalan gecici dosyalar
  function cleanTmpSync(sid) {
    let names;
    try { names = fs.readdirSync(dirOf(sid)); } catch { return; }
    for (const n of names) {
      if (n.endsWith('.tmp')) { try { fs.unlinkSync(path.join(dirOf(sid), n)); } catch { /* kilitli olabilir */ } }
    }
  }

  return { root, dirOf, fileOf, write, writeSync, read, readSync, existing, remove, rename, cleanTmpSync };
}
