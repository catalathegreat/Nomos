// Zorby Map bulten gorselleri ayri dosyada (SPEC-v11 karar 11; tasarim docs/denetim/analiz-2026-11-14/yetki.md 5).
// Kurgusal Model BM kriz haritasi oyunu: Kriz Masasinin Gelismeler sekmesine ekledigi haber gorselleri.
//
//   <dataDir>/media/<oturumId>/<medyaId>      orijinal baytlar (uzantisiz; yeniden sikistirma, boyutlandirma yok)
//   <dataDir>/media/<oturumId>/<medyaId>.p    kucuk gorunum (yukleyen tarayici uretir)
//   <dataDir>/media/<oturumId>/<medyaId>.m    kucuk ust bilgi (JSON: ad, olcu, yukleme zamani)
//
// - Kimlik sunucuda uretilir (md_ + 16 rastgele karakter). Dosya yolu yalniz iki desenle dogrulanmis kimlikten kurulur;
//   kullanicinin verdigi dosya adi yola hic girmez.
// - Tur dosyanin ilk baytlarindan okunur (sniffImage): PNG, JPEG, GIF, WebP. Baska her sey (SVG, HTML, HEIC, BMP,
//   TIFF, PDF) reddedilir. Sunumda Content-Type yine diskteki dosyadan okunur; kayitli ya da istemcinin soyledigi
//   ture guvenilmez.
// - Yazim atomik: gecici dosya (fsync) + rename (server/snapshots.js kalibi).
// - canWrite() false donerse (veri klasorunun kilidi baska sunucuda, server/lock.js) hicbir sey yazilmaz ve silinmez.
// - Baytlar oturum dosyasina, yedege ve soket durumuna girmez; bultende yalniz ust bilgi durur (shared/bulletins.js).
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { renameWithRetry } from './db.js';
import { MEDIA_ID_RE, MEDIA_MIMES, MEDIA_DIM_MAX, mediaFileName, cleanFileName, normalizeMedia } from '../shared/bulletins.js';
import { isMetadataFree } from '../shared/photometa.js';
import { monoNow } from './clock.js';

// Sinirlar (routes.js; testler startServer({ limits }) ile kucultur). Tek gorsel ve komite toplami ortam degiskeniyle
// degisir: ZORBY_MEDIA_MAX_MB (1-200), ZORBY_MEDIA_TOTAL_MB (1-20000).
export const MEDIA_MAX_BYTES = 15 * 1024 * 1024;
export const MEDIA_PREVIEW_MAX_BYTES = 1024 * 1024;
export const MEDIA_TOTAL_BYTES = 300 * 1024 * 1024;
export const MEDIA_IP_BYTES_PER_HOUR = 200 * 1024 * 1024;
// Ayni anda govdesi bellekte duran yukleme sayisi: sunucu geneli 3 x 15 MB, bir komite en cok 2 (inceleme GV-5: tek
// komite butun yuvalari tutup otekilerin yuklemesini durduramasin)
export const MEDIA_PARALLEL = 3;
export const MEDIA_PARALLEL_PER_SESSION = 2;
// Govdesi bu kadar sure hic bayt gondermeyen yukleme kesilir ve yuvasi bosalir (inceleme GV-5: askida birakilan iki
// baglanti Node'un 300 saniyelik istek suresi boyunca yukleme yuvalarini tutuyordu)
export const MEDIA_IDLE_MS = 30 * 1000;
// SPEC-v12 madde 9: tek yuklemenin toplam suresi. Agir cekim baglanti (30 saniyede bir bayt yollayip bosta kuralini
// asan) yuvayi bundan uzun tutamaz. Ortam degiskeni ZORBY_MEDIA_UPLOAD_MAX_S (30-600 saniye).
export const MEDIA_UPLOAD_MAX_MS = 180 * 1000;
// SPEC-v12 madde 7: gorsel yedegi (arsiv) yuklemesinin toplam suresi; Node'un 300 saniyelik istek suresinin altinda
export const MEDIA_RESTORE_MAX_MS = 280 * 1000;
// Silinen gorsel kimligi bu kadar sure "silindi" diye hatirlanir (inceleme GV-6; asagida removedRecently)
export const MEDIA_TOMBSTONE_MS = 60 * 60 * 1000;
const MEDIA_TOMBSTONES_MAX = 20000;
// Hicbir bultene bagli olmayan dosya bu kadar sonra supurulur (vazgecilen yukleme, kapanan sekme)
export const MEDIA_ORPHAN_MS = 24 * 60 * 60 * 1000;
export const MEDIA_SWEEP_MS = 6 * 60 * 60 * 1000;

const SID_RE = /^s_[a-z0-9]{6,24}$/;
const ID_CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789';
const HEAD_BYTES = 16;
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

function mbFromEnv(raw, min, max) {
  const text = String(raw ?? '').trim();
  if (!/^\d{1,5}$/.test(text)) return 0;
  const n = Number(text);
  return n >= min && n <= max ? n : 0;
}

// { mediaBytes, mediaTotalBytes, mediaUploadMaxMs }: gecersiz ya da aralik disi deger varsayilana duser
export function mediaLimitsFromEnv(env = process.env) {
  const one = mbFromEnv(env.ZORBY_MEDIA_MAX_MB, 1, 200);
  const total = mbFromEnv(env.ZORBY_MEDIA_TOTAL_MB, 1, 20000);
  const maxS = mbFromEnv(env.ZORBY_MEDIA_UPLOAD_MAX_S, 30, 600); // ayni tamsayi ve aralik denetimi (saniye)
  return {
    mediaBytes: one ? one * 1024 * 1024 : MEDIA_MAX_BYTES,
    mediaTotalBytes: total ? total * 1024 * 1024 : MEDIA_TOTAL_BYTES,
    mediaUploadMaxMs: maxS ? maxS * 1000 : MEDIA_UPLOAD_MAX_MS,
  };
}

// Dosyanin ilk baytlarindan tur. Doner: dort sabit turden biri ya da null. Yalniz imza yetmez: imzadan sonra en az
// birkac bayt govde olmali ("GIF89a<html>" gibi metinler ve bos dosyalar gecmesin diye ikinci alan da denetlenir).
export function sniffImage(buf) {
  if (!Buffer.isBuffer(buf) && !(buf instanceof Uint8Array)) return null;
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength);
  if (b.length < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A, ardindan IHDR parcasi
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) {
    return b.length >= 16 && b.toString('latin1', 12, 16) === 'IHDR' ? 'image/png' : null;
  }
  // JPEG: FF D8 FF + isaretci (E0-EF uygulama bolumu, DB nicemleme tablosu, C0-C4 cerceve, FE yorum)
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) {
    const m = b[3];
    return (m >= 0xe0 && m <= 0xef) || m === 0xdb || m === 0xfe || (m >= 0xc0 && m <= 0xc4) ? 'image/jpeg' : null;
  }
  // GIF: "GIF87a" ya da "GIF89a" + mantiksal ekran: genislik ve yukseklik sifir olamaz; 11. bayt (arka plan renk
  // dizini) ve 12. bayt (piksel orani) ikili alandir. "GIF89a<html>..." gibi metinde bu baytlar yazdirilabilir
  // karakterdir; gercek dosyada piksel orani neredeyse her zaman 0'dir.
  const sig = b.toString('latin1', 0, 6);
  if (sig === 'GIF87a' || sig === 'GIF89a') {
    if (b.length < 14) return null;
    const w = b.readUInt16LE(6);
    const h = b.readUInt16LE(8);
    const printable = (c) => c >= 0x20 && c < 0x7f;
    const texty = [6, 7, 8, 9, 10, 11, 12].every((i) => printable(b[i]) || b[i] === 0x0a || b[i] === 0x0d || b[i] === 0x09);
    return w > 0 && h > 0 && !texty ? 'image/gif' : null;
  }
  // WebP: "RIFF" + boyut + "WEBP"
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return b.length >= 16 ? 'image/webp' : null;
  return null;
}

// Turkce harfler ASCII yedek ada cevrilir; kalan ASCII disi karakter alt cizgi olur
const TR_ASCII = { ğ: 'g', Ğ: 'G', ı: 'i', İ: 'I', ş: 's', Ş: 'S', ç: 'c', Ç: 'C', ö: 'o', Ö: 'O', ü: 'u', Ü: 'U' };

// Content-Disposition degeri. download false: "inline". true: ASCII yedek ad + RFC 5987 UTF-8 ad. Ad burada bir kez
// daha temizlenir (yol, tirnak, yeni satir basliga sizmasin); bos ad "gorsel".
export function contentDisposition(name, download) {
  if (!download) return 'inline';
  const clean = cleanFileName(name).replace(/\.{2,}/g, '.') || 'gorsel';
  const ascii = clean.replace(/[ğĞıİşŞçÇöÖüÜ]/g, (c) => TR_ASCII[c]).normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '') || 'gorsel';
  // Inceleme GV-7: adda yarim kalmis bir vekil birim (kesilmis emoji) varsa encodeURIComponent URIError firlatir ve
  // indirme kalici olarak 400 donerdi. Yalniz kalan vekil birimler atilir; yine de kodlanamazsa yalniz ASCII ad gider.
  const whole = typeof clean.toWellFormed === 'function' ? clean.toWellFormed().replace(/\uFFFD/g, '') : clean;
  let utf8 = '';
  try {
    utf8 = encodeURIComponent(whole).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  } catch { utf8 = ''; }
  return utf8 ? `attachment; filename="${ascii}"; filename*=UTF-8''${utf8}` : `attachment; filename="${ascii}"`;
}

function lockedError() {
  const e = new Error('Veri klasörü bu sunucunun değil; görsel diske yazılamaz');
  e.messageEn = 'The data folder is not held by this server; the image cannot be written to disk';
  e.code = 'ZORBY_MEDIA_LOCKED';
  return e;
}

// Baska hicbir yere dokunmayan fsync'li ikili yazim
async function writeBytesSynced(file, buf) {
  const fh = await fsp.open(file, 'w');
  try {
    await fh.writeFile(buf);
    await fh.sync();
  } finally {
    await fh.close();
  }
}

async function atomicWrite(file, buf) {
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  try {
    await writeBytesSynced(tmp, buf);
    await renameWithRetry(tmp, file);
  } catch (e) {
    await fsp.unlink(tmp).catch(() => {});
    throw e;
  }
}

async function readHead(file) {
  let fh;
  try {
    fh = await fsp.open(file, 'r');
    const buf = Buffer.alloc(HEAD_BYTES);
    const { bytesRead } = await fh.read(buf, 0, HEAD_BYTES, 0);
    return buf.subarray(0, bytesRead);
  } catch {
    return null;
  } finally {
    if (fh) await fh.close().catch(() => {});
  }
}

// dataDir: veri klasoru. canWrite: kilit denetimi (server/lock.js check).
export function createMediaStore(dataDir, { canWrite = null } = {}) {
  const root = path.join(path.resolve(dataDir), 'media');
  const writable = () => typeof canWrite !== 'function' || !!canWrite();
  const usageCache = new Map(); // oturum -> { bytes, files } (ilk kullanimda klasorden kurulur)
  const usagePending = new Map(); // oturum -> suren ilk sayim
  // Inceleme GV-6 ("Kaldir" ile "Yayinla" yarisi): silinmeye baslanan kimlik burada isaretlenir. remove() isareti ilk
  // await'ten ONCE, cagiranin "bultene bagli mi" denetimiyle ayni senkron adimda koyar; bulten isleyicisine giden ust
  // bilgi applyOp'tan hemen once removedRecently ile yeniden suzulur. Boylece dosyasi silinen (ya da silinmek uzere
  // olan) gorsel bultene baglanamaz. Kimlikler rastgele ve tek kullanimliktir; isaret bir saat sonra atilir.
  const tombstones = new Map(); // "<oturum>/<kimlik>" -> isaretlenme zamani
  const bury = (sid, id) => {
    const now = monoNow();
    if (tombstones.size >= MEDIA_TOMBSTONES_MAX) {
      for (const [k, at] of tombstones) if (now - at > MEDIA_TOMBSTONE_MS) tombstones.delete(k);
      if (tombstones.size >= MEDIA_TOMBSTONES_MAX) tombstones.delete(tombstones.keys().next().value);
    }
    tombstones.set(`${sid}/${id}`, now);
  };
  function removedRecently(sid, id) {
    const at = tombstones.get(`${sid}/${id}`);
    if (at === undefined) return false;
    if (monoNow() - at > MEDIA_TOMBSTONE_MS) { tombstones.delete(`${sid}/${id}`); return false; }
    return true;
  }
  const previewBusy = new Set(); // "<oturum>/<kimlik>": kucuk gorunumu su an yazilan gorsel (inceleme GV-10)

  const dirOf = (sid) => {
    if (typeof sid !== 'string' || !SID_RE.test(sid)) throw new Error('gecersiz oturum kimligi');
    return path.join(root, sid);
  };
  // suffix: '' orijinal, '.p' kucuk gorunum, '.m' ust bilgi
  const fileOf = (sid, id, suffix = '') => {
    if (typeof id !== 'string' || !MEDIA_ID_RE.test(id)) throw new Error('gecersiz gorsel kimligi');
    return path.join(dirOf(sid), `${id}${suffix}`);
  };

  function newId() {
    let out = 'md_';
    // 256 = 7 x 36 + 4: 252 ve ustu bayt atilirsa dagilim esit kalir
    while (out.length < 19) {
      for (const v of crypto.randomBytes(24)) if (v < 252 && out.length < 19) out += ID_CHARS[v % 36];
    }
    return out;
  }

  async function scanUsage(sid) {
    let names;
    try { names = await fsp.readdir(dirOf(sid)); } catch { return { bytes: 0, files: 0 }; }
    let bytes = 0;
    let files = 0;
    for (const n of names) {
      const isOrig = MEDIA_ID_RE.test(n);
      const isPrev = n.endsWith('.p') && MEDIA_ID_RE.test(n.slice(0, -2));
      if (!isOrig && !isPrev) continue;
      const st = await fsp.stat(path.join(dirOf(sid), n)).catch(() => null);
      if (!st || !st.isFile()) continue;
      bytes += st.size;
      if (isOrig) files++;
    }
    return { bytes, files };
  }

  // Komitenin gorsellerinin toplam boyutu (orijinal + kucuk gorunum) ve gorsel sayisi. Doner: { bytes, files }
  async function usage(sid) {
    try { dirOf(sid); } catch { return { bytes: 0, files: 0 }; }
    const hit = usageCache.get(sid);
    if (hit) return { ...hit };
    if (!usagePending.has(sid)) {
      usagePending.set(sid, scanUsage(sid).then((u) => {
        usagePending.delete(sid);
        if (!usageCache.has(sid)) usageCache.set(sid, u);
        return usageCache.get(sid);
      }, (e) => { usagePending.delete(sid); throw e; }));
    }
    return { ...(await usagePending.get(sid)) };
  }

  const bump = (sid, bytes, files) => {
    const u = usageCache.get(sid);
    if (!u) return;
    u.bytes = Math.max(0, u.bytes + bytes);
    u.files = Math.max(0, u.files + files);
  };

  // Komitenin klasoru tasindi (arsiv, cop, geri getirme): sayac bir sonraki kullanimda yeniden kurulur
  function forget(sid) {
    usageCache.delete(sid);
  }

  // Orijinal dosya. meta: { name, w, h, clean } (istemciden; ad temizlenir, olcu sinirlanir). Tur govdeden okunur.
  // clean (SPEC-v12 madde 8): yukleyen "konum ve cihaz bilgisini sildim" dedi. Soze guvenilmez: dosya yeniden
  // taranir (shared/photometa.js) ve ancak cikarilacak ust bilgi kalmamissa kayda clean: true yazilir.
  // Doner: bultene girecek ust bilgi { id, mime, bytes, name, w, h, clean? }
  async function write(sid, id, buf, meta = {}) {
    if (!writable()) throw lockedError();
    const file = fileOf(sid, id);
    const mime = sniffImage(buf);
    if (!mime) throw new Error('taninmayan gorsel turu');
    await usage(sid); // sayac yazimdan once kurulsun (yazilan dosya iki kez sayilmasin)
    const dim = (v) => (Number.isInteger(v) && v >= 1 && v <= MEDIA_DIM_MAX ? v : 0);
    const w = dim(meta && meta.w);
    const h = dim(meta && meta.h);
    const head = { id, mime, bytes: buf.length, name: mediaFileName(meta && meta.name, mime), w: w && h ? w : 0, h: w && h ? h : 0 };
    if (meta && meta.clean === true && isMetadataFree(buf)) head.clean = true;
    await fsp.mkdir(path.dirname(file), { recursive: true });
    await atomicWrite(file, buf);
    try {
      await atomicWrite(fileOf(sid, id, '.m'), Buffer.from(JSON.stringify({ ...head, at: Date.now() })));
    } catch (e) {
      await fsp.unlink(file).catch(() => {});
      throw e;
    }
    bump(sid, buf.length, 1);
    return head;
  }

  // Kucuk gorunum: orijinali olan gorsele, bir kez. Doner: { bytes, mime }
  async function writePreview(sid, id, buf) {
    if (!writable()) throw lockedError();
    const file = fileOf(sid, id, '.p');
    const mime = sniffImage(buf);
    if (!mime) throw new Error('taninmayan gorsel turu');
    const exists = () => { const e = new Error('kucuk gorunum zaten var'); e.code = 'EEXIST'; return e; };
    // Inceleme GV-10: "zaten var mi" denetimi ile yazim arasinda await var; ayni gorsele ayni anda gelen ikinci istek
    // de gecip sayaci iki kez artiriyordu. Kimlik basina tek yazim: ikincisi "zaten var" alir.
    const key = `${sid}/${id}`;
    if (previewBusy.has(key)) throw exists();
    previewBusy.add(key);
    try {
      const orig = await fsp.stat(fileOf(sid, id)).catch(() => null);
      if (!orig || !orig.isFile() || removedRecently(sid, id)) { const e = new Error('orijinal gorsel yok'); e.code = 'ZORBY_MEDIA_MISSING'; throw e; }
      const old = await fsp.stat(file).catch(() => null);
      if (old) throw exists();
      await usage(sid);
      await atomicWrite(file, buf);
      bump(sid, buf.length, 0);
      return { bytes: buf.length, mime };
    } finally {
      previewBusy.delete(key);
    }
  }

  // Yedekten geri yukleme (SPEC-v12 madde 7): kimlik gorsel yedeginden gelir (deseni dogrulanmis), ust bilgi yine
  // govdeden kurulur. Ayni kimlikte dosya varsa uzerine yazilmaz (EEXIST). previewBuf: kucuk gorunum (istege bagli;
  // yazilamazsa gorsel onsuz kalir). Kimligin "silindi" isareti kalkar: bilerek geri yuklenen gorsel yasiyor sayilir.
  async function restore(sid, id, buf, meta = {}, previewBuf = null) {
    if (!writable()) throw lockedError();
    const file = fileOf(sid, id);
    if (await fsp.stat(file).catch(() => null)) { const e = new Error('gorsel zaten var'); e.code = 'EEXIST'; throw e; }
    tombstones.delete(`${sid}/${id}`);
    const head = await write(sid, id, buf, meta);
    if (previewBuf) {
      try { head.preview = await writePreview(sid, id, previewBuf); } catch { /* kucuk gorunum olmadan da olur */ }
    }
    return head;
  }

  // Diskteki ust bilgi: { id, mime, bytes, name, w, h, clean?, preview? } ya da null. Tur ve boyut dosyanin kendisinden,
  // ad ve olcu .m dosyasindan (yoksa ya da bozuksa varsayilan ad, olcu 0).
  async function statOne(sid, id) {
    let file;
    try { file = fileOf(sid, id); } catch { return null; }
    if (removedRecently(sid, id)) return null; // silinmek uzere olan dosya "yok" sayilir (inceleme GV-6)
    const st = await fsp.stat(file).catch(() => null);
    if (!st || !st.isFile() || st.size <= 0) return null;
    const mime = sniffImage(await readHead(file));
    if (!mime) return null;
    let side = null;
    try { side = JSON.parse(await fsp.readFile(fileOf(sid, id, '.m'), 'utf8')); } catch { side = null; }
    const raw = { id, mime, bytes: st.size, name: isObj(side) ? side.name : '', w: isObj(side) ? side.w : 0, h: isObj(side) ? side.h : 0 };
    if (isObj(side) && side.clean === true) raw.clean = true;
    const pfile = fileOf(sid, id, '.p');
    const pst = await fsp.stat(pfile).catch(() => null);
    if (pst && pst.isFile() && pst.size > 0) {
      const pmime = sniffImage(await readHead(pfile));
      if (pmime) raw.preview = { bytes: pst.size, mime: pmime };
    }
    return normalizeMedia(raw);
  }

  // ids: kimlik listesi (gecersizler atlanir). Doner: { <id>: ust bilgi } yalniz dosyasi duranlar icin
  async function stat(sid, ids) {
    const out = {};
    for (const id of Array.isArray(ids) ? ids : []) {
      if (typeof id !== 'string' || !MEDIA_ID_RE.test(id) || out[id]) continue;
      const m = await statOne(sid, id);
      if (m) out[id] = m;
    }
    return out;
  }

  // Sunum icin: { file, bytes, mime, mtimeMs } ya da null. preview true ise kucuk gorunum dosyasi.
  async function open(sid, id, { preview = false } = {}) {
    let file;
    try { file = fileOf(sid, id, preview ? '.p' : ''); } catch { return null; }
    const st = await fsp.stat(file).catch(() => null);
    if (!st || !st.isFile() || st.size <= 0) return null;
    const mime = sniffImage(await readHead(file));
    if (!mime || !MEDIA_MIMES.includes(mime)) return null;
    return { file, bytes: st.size, mime, mtimeMs: st.mtimeMs };
  }

  async function unlinkSized(file) {
    const st = await fsp.stat(file).catch(() => null);
    if (!st) return -1;
    try {
      await fsp.unlink(file);
      return st.size;
    } catch (e) {
      if (e.code !== 'ENOENT') console.error(`[gorsel] ${path.basename(file)} silinemedi / could not be deleted: ${e.message}`);
      return -1;
    }
  }

  // Gorselin uc dosyasini da siler. Doner: silinen gorsel sayisi (kilit yoksa 0)
  async function remove(sid, ids) {
    if (!writable()) return 0;
    const list = [];
    // isaretler ilk await'ten once konur (inceleme GV-6): cagiran "bagli degil" denetimini ayni senkron adimda yapar
    for (const id of Array.isArray(ids) ? ids : []) {
      try { list.push([id, fileOf(sid, id)]); } catch { continue; }
      bury(sid, id);
    }
    let n = 0;
    for (const [, file] of list) {
      const a = await unlinkSized(file);
      const p = await unlinkSized(`${file}.p`);
      await fsp.unlink(`${file}.m`).catch(() => {});
      if (a >= 0 || p >= 0) bump(sid, -(Math.max(a, 0) + Math.max(p, 0)), a >= 0 ? -1 : 0);
      if (a >= 0) n++;
    }
    return n;
  }

  // Hicbir bultene bagli olmayan ve maxAgeMs'ten eski gorselleri, eski gecici dosyalari siler. keep(): bagli kimlik
  // kumesi; klasor okunduktan SONRA cagrilir (okuma sirasinda baglanan gorsel silinmesin). Doner: silinen kimlikler
  async function sweep(sid, keep, { maxAgeMs = MEDIA_ORPHAN_MS, now = Date.now() } = {}) {
    if (!writable()) return [];
    let dir;
    try { dir = dirOf(sid); } catch { return []; }
    let names;
    try { names = await fsp.readdir(dir); } catch { return []; }
    const old = async (name) => {
      const st = await fsp.stat(path.join(dir, name)).catch(() => null);
      return !!st && now - st.mtimeMs > maxAgeMs;
    };
    const candidates = [];
    for (const n of names) {
      if (MEDIA_ID_RE.test(n)) { if (await old(n)) candidates.push(n); continue; }
      const base = n.replace(/\.(p|m)$/, '');
      if (MEDIA_ID_RE.test(base)) {
        // orijinali olmayan yalniz kalmis kucuk gorunum ya da ust bilgi
        if (!names.includes(base) && await old(n)) await fsp.unlink(path.join(dir, n)).catch(() => {});
        continue;
      }
      if (/\.(tmp|bak)$/.test(n) && await old(n)) await fsp.unlink(path.join(dir, n)).catch(() => {});
    }
    if (!candidates.length) return [];
    const bound = typeof keep === 'function' ? keep() : keep;
    // bagli kimlikler bilinmiyorsa (komite o arada bellekten cikti) hicbir gorsel silinmez
    if (!(bound instanceof Set) && !Array.isArray(bound)) return [];
    const keepSet = bound instanceof Set ? bound : new Set(bound);
    const gone = candidates.filter((id) => !keepSet.has(id));
    if (gone.length) { await remove(sid, gone); forget(sid); }
    return gone;
  }

  // Butun komitelerin gorsel klasorlerinin toplami (acilis ozeti): { bytes, files }
  async function totals() {
    let sids;
    try { sids = await fsp.readdir(root); } catch { return { bytes: 0, files: 0 }; }
    let bytes = 0;
    let files = 0;
    for (const sid of sids) {
      if (!SID_RE.test(sid)) continue;
      const u = await scanUsage(sid);
      bytes += u.bytes;
      files += u.files;
    }
    return { bytes, files };
  }

  return { root, dirOf, fileOf, newId, writable, write, writePreview, restore, stat, open, remove, removedRecently, usage, forget, sweep, totals };
}
