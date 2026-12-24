// Gorsel yedegi (SPEC-v12 bolum 3 madde 7). Kurgusal Model BM kriz haritasi oyunu: bulten gorsellerini proje
// dosyasinin yaninda tek bir arsiv olarak indirme ve yeni komitede geri yukleme.
//
// Bicim: sikistirmasiz (store) ZIP; ek bagimlilik yok, yazici ve okuyucu buradadir.
//   manifest.json                 her zaman ilk dosya (asagida)
//   gorseller/<gorselId>.<uzanti> orijinal baytlar (uzanti turden: png, jpg, webp, gif)
//   kucuk/<gorselId>.<uzanti>     kucuk gorunum (varsa)
// manifest.json:
//   { format: 'zorby-map-media', version: 1, exportedAt, app,
//     media: [{ id, mime, name, bytes, sha256, w, h, clean?, preview?: { mime, bytes, sha256 } }],
//     bulletins: [{ id, media: [gorselId...], text: true|false, createdAt, updatedAt, visibility }] }
//   bulletins: hangi gorsel hangi bultene bagliydi. text false: bulten yalniz gorselden olusuyordu (proje ice aktarma
//   boyle bulteni dusurur; geri yuklemede yeniden kurulur). Bultenin notu burada YOKTUR (proje dosyasinda durur).
//
// Okuyucu yalniz bu yazicinin urettigi duzeni kabul eder ve hicbir boyut alanina guvenmez:
//   - sikistirma, sifreleme, veri tanimlayici (data descriptor), zip64, ek alan ve yorum yok;
//   - dosya adi yola hic girmez: beklenen adlar manifestteki kimlik ve turden kurulur, baska her ad rettir
//     (manifest disi dosya, "../" ile yol disina cikma, kimlik deseni disi ad);
//   - her boyut okunmadan once sinirla ve dosyanin kalan uzunluguyla karsilastirilir (sikistirma olmadigi icin zip
//     bombasi yok; yine de bellege en cok bir gorsel alinir);
//   - CRC32, sha256 ve dosya basi baytlari (tur) her dosyada dogrulanir; merkez dizin yerel basliklarla birebir
//     ayni olmali ve arsiv tam merkez dizinin sonunda bitmeli.
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { crc32 as tableCrc32 } from '../shared/photometa.js';
import {
  MEDIA_ID_RE, MEDIA_MIMES, MEDIA_EXT, MEDIA_DIM_MAX, BULLETINS_MAX, BULLETIN_MEDIA_MAX, bulletinVisibility,
} from '../shared/bulletins.js';

export const ARCHIVE_FORMAT = 'zorby-map-media';
export const ARCHIVE_VERSION = 1;
export const MANIFEST_NAME = 'manifest.json';
export const MANIFEST_MAX_BYTES = 2 * 1024 * 1024;
// Klasik ZIP alanlari 32 bit: bu sinirin ustu yazilmaz (zip64 yok), acik hatayla durur
export const ZIP_MAX_BYTES = 0xffffffff;
export const ZIP_MAX_ENTRIES = 0xffff;

const SIG_LOCAL = 0x04034b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_END = 0x06054b50;
const FLAG_UTF8 = 0x0800;
const NAME_MAX = 80;
const BULLETIN_ID_RE = /^[a-z]+_[a-z0-9]{6,24}$/;
const SHA_RE = /^[0-9a-f]{64}$/;
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

// zlib.crc32 (Node 20.15+, 22.2+) varsa o, yoksa tablo
export const crc32 = typeof zlib.crc32 === 'function'
  ? (buf, seed = 0) => zlib.crc32(buf, seed) >>> 0
  : (buf, seed = 0) => tableCrc32(buf, seed);

// Iki dilli arsiv hatasi (routes.js HttpError'a cevirir). status: 400 bozuk arsiv, 413 sinir asimi
export class ArchiveError extends Error {
  constructor(message, messageEn, status = 400) {
    super(message);
    this.messageEn = messageEn;
    this.status = status;
  }
}

const damaged = () => new ArchiveError(
  'Görsel yedeği bozuk ya da Zorby Map\'in indirdiği dosya değil. Dosyayı açıp yeniden paketlemeyin; indirildiği haliyle yükleyin.',
  'The image backup is damaged or is not the file Zorby Map downloaded. Do not unpack and repack it; upload it exactly as it was downloaded.');
const badList = () => new ArchiveError('Görsel yedeğinin listesi geçersiz.', 'The list inside the image backup is invalid.');
const offList = () => new ArchiveError('Görsel yedeğinde listede olmayan bir dosya var.', 'The image backup contains a file that is not on its list.');
const checksum = () => new ArchiveError('Görsel yedeği bozulmuş: bir dosyanın içerik özeti tutmuyor.', 'The image backup is corrupted: the checksum of a file does not match.');
const notImage = () => new ArchiveError('Görsel yedeğindeki bir dosya görsel değil ya da türü listedekiyle uyuşmuyor.',
  'A file in the image backup is not an image, or its type does not match the list.');
const tooBig = (maxText) => new ArchiveError(`Görsel yedeğindeki bir görsel bu sunucunun sınırından büyük (en fazla ${maxText}).`,
  `An image in the image backup is larger than this server allows (at most ${maxText}).`, 413);

// Arsivdeki dosya adlari: kimlik ve turden; kullanicinin verdigi ad arsiv yoluna girmez
export const originalEntryName = (id, mime) => `gorseller/${id}.${MEDIA_EXT[mime]}`;
export const previewEntryName = (id, mime) => `kucuk/${id}.${MEDIA_EXT[mime]}`;

// ---------------------------------------------------------------- yazici

// DOS tarihi ve saati (yerel saat; 1980 oncesi 1980 olur)
function dosStamp(ms) {
  const d = new Date(Number.isFinite(ms) ? ms : Date.now());
  const year = Math.max(1980, Math.min(2107, d.getFullYear()));
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
    date: ((year - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

// Yerel dosya basligi. Dosyanin baytlari hemen ardindan, oldugu gibi gelir.
export function zipLocalHeader(name, size, crc, when) {
  const nm = Buffer.from(name, 'utf8');
  const { time, date } = dosStamp(when);
  const h = Buffer.alloc(30 + nm.length);
  h.writeUInt32LE(SIG_LOCAL, 0);
  h.writeUInt16LE(10, 4); // acmak icin gereken surum 1.0
  h.writeUInt16LE(FLAG_UTF8, 6);
  h.writeUInt16LE(0, 8); // yontem 0: sikistirma yok
  h.writeUInt16LE(time, 10);
  h.writeUInt16LE(date, 12);
  h.writeUInt32LE(crc >>> 0, 14);
  h.writeUInt32LE(size, 18);
  h.writeUInt32LE(size, 22);
  h.writeUInt16LE(nm.length, 26);
  h.writeUInt16LE(0, 28);
  nm.copy(h, 30);
  return h;
}

// Merkez dizin + bitis kaydi. entries: [{ name, size, crc, offset }] (arsivdeki siraya gore). centralAt: merkez
// dizinin arsivdeki yeri (zipLayout verir; verilmezse kayitlardan hesaplanir)
export function zipCentral(entries, when, centralAt) {
  const { time, date } = dosStamp(when);
  const parts = [];
  let size = 0;
  for (const e of entries) {
    const nm = Buffer.from(e.name, 'utf8');
    const h = Buffer.alloc(46 + nm.length);
    h.writeUInt32LE(SIG_CENTRAL, 0);
    h.writeUInt16LE(20, 4);
    h.writeUInt16LE(10, 6);
    h.writeUInt16LE(FLAG_UTF8, 8);
    h.writeUInt16LE(0, 10);
    h.writeUInt16LE(time, 12);
    h.writeUInt16LE(date, 14);
    h.writeUInt32LE(e.crc >>> 0, 16);
    h.writeUInt32LE(e.size, 20);
    h.writeUInt32LE(e.size, 24);
    h.writeUInt16LE(nm.length, 28);
    // ek alan, yorum, disk no, ic ozellik: 0; dis ozellik: 0
    h.writeUInt32LE(e.offset, 42);
    nm.copy(h, 46);
    parts.push(h);
    size += h.length;
  }
  const offset = Number.isInteger(centralAt) ? centralAt
    : entries.reduce((n, e) => Math.max(n, e.offset + 30 + Buffer.byteLength(e.name, 'utf8') + e.size), 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(SIG_END, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(size, 12);
  end.writeUInt32LE(offset, 16);
  parts.push(end);
  return Buffer.concat(parts);
}

// Arsivin duzeni. files: [{ name, size, crc }] sirasiyla. Doner: { entries: [{ name, size, crc, offset }], centralAt, total }
// total 4 GB sinirini ya da dosya sayisi 65535'i asarsa ArchiveError (413).
export function zipLayout(files) {
  const entries = [];
  let at = 0;
  let central = 22;
  for (const f of files) {
    const nameLen = Buffer.byteLength(f.name, 'utf8');
    entries.push({ name: f.name, size: f.size, crc: f.crc >>> 0, offset: at });
    at += 30 + nameLen + f.size;
    central += 46 + nameLen;
  }
  const total = at + central;
  if (total > ZIP_MAX_BYTES || entries.length > ZIP_MAX_ENTRIES) {
    throw new ArchiveError('Görseller tek bir yedek dosyasına sığmıyor (4 GB üstü). Eski görselli bültenleri silip yeniden deneyin.',
      'The images do not fit into a single backup file (over 4 GB). Delete old bulletins with images and try again.', 413);
  }
  return { entries, centralAt: at, total };
}

// Dosyanin boyutu, CRC32'si ve sha256 ozeti (akisla; bellege alinmaz)
export function hashFile(file) {
  return new Promise((resolve, reject) => {
    const sha = crypto.createHash('sha256');
    let crc = 0;
    let bytes = 0;
    const rs = fs.createReadStream(file);
    rs.on('data', (chunk) => { sha.update(chunk); crc = crc32(chunk, crc); bytes += chunk.length; });
    rs.on('error', reject);
    rs.on('end', () => resolve({ bytes, crc: crc >>> 0, sha256: sha.digest('hex') }));
  });
}

// ---------------------------------------------------------------- manifest

// Dogrulanmis manifest ya da ArchiveError. limits: { mediaBytes, mediaPreviewBytes, mediaFiles }; sizeText: boyut metni
export function parseManifest(buf, limits, sizeText = (n) => `${n} B`) {
  let doc;
  try { doc = JSON.parse(buf.toString('utf8')); } catch { throw badList(); }
  if (!isObj(doc) || doc.format !== ARCHIVE_FORMAT) throw damaged();
  if (doc.version !== ARCHIVE_VERSION) {
    const v = String(doc.version).slice(0, 10);
    throw new ArchiveError(`Desteklenmeyen görsel yedeği sürümü: ${v}`, `Unsupported image backup version: ${v}`);
  }
  if (!Array.isArray(doc.media) || !Array.isArray(doc.bulletins)) throw badList();
  if (doc.media.length > limits.mediaFiles || doc.bulletins.length > BULLETINS_MAX) throw badList();
  const dim = (v) => (Number.isInteger(v) && v >= 1 && v <= MEDIA_DIM_MAX ? v : 0);
  const media = new Map();
  for (const raw of doc.media) {
    if (!isObj(raw) || typeof raw.id !== 'string' || !MEDIA_ID_RE.test(raw.id) || media.has(raw.id)) throw badList();
    if (!MEDIA_MIMES.includes(raw.mime) || typeof raw.sha256 !== 'string' || !SHA_RE.test(raw.sha256)) throw badList();
    if (!Number.isInteger(raw.bytes) || raw.bytes <= 0) throw badList();
    if (raw.bytes > limits.mediaBytes) throw tooBig(sizeText(limits.mediaBytes));
    const m = {
      id: raw.id, mime: raw.mime, bytes: raw.bytes, sha256: raw.sha256, name: typeof raw.name === 'string' ? raw.name.slice(0, 400) : '',
      w: dim(raw.w), h: dim(raw.h), clean: raw.clean === true, preview: null,
    };
    if (raw.preview !== undefined && raw.preview !== null) {
      const p = raw.preview;
      if (!isObj(p) || !MEDIA_MIMES.includes(p.mime) || typeof p.sha256 !== 'string' || !SHA_RE.test(p.sha256)) throw badList();
      if (!Number.isInteger(p.bytes) || p.bytes <= 0) throw badList();
      if (p.bytes > limits.mediaPreviewBytes) throw tooBig(sizeText(limits.mediaPreviewBytes));
      m.preview = { mime: p.mime, bytes: p.bytes, sha256: p.sha256 };
    }
    media.set(m.id, m);
  }
  const bulletins = [];
  const seenBulletin = new Set();
  const claimed = new Set();
  for (const raw of doc.bulletins) {
    if (!isObj(raw) || typeof raw.id !== 'string' || !BULLETIN_ID_RE.test(raw.id) || seenBulletin.has(raw.id)) throw badList();
    if (!Array.isArray(raw.media) || !raw.media.length || raw.media.length > BULLETIN_MEDIA_MAX) throw badList();
    for (const id of raw.media) {
      if (typeof id !== 'string' || !media.has(id) || claimed.has(id)) throw badList();
      claimed.add(id);
    }
    seenBulletin.add(raw.id);
    const createdAt = Number.isFinite(raw.createdAt) ? raw.createdAt : 0;
    bulletins.push({
      id: raw.id, media: raw.media.slice(), text: raw.text !== false,
      createdAt, updatedAt: Number.isFinite(raw.updatedAt) ? raw.updatedAt : createdAt,
      visibility: bulletinVisibility(raw.visibility),
    });
  }
  return { media, bulletins };
}

// ---------------------------------------------------------------- okuyucu

async function readAt(fh, pos, len) {
  const buf = Buffer.allocUnsafe(len);
  let got = 0;
  while (got < len) {
    const { bytesRead } = await fh.read(buf, got, len - got, pos + got);
    if (!bytesRead) throw damaged();
    got += bytesRead;
  }
  return buf;
}

// Diskteki arsivi bastan sona dogrular. fh: fs/promises dosya tutamaci, size: dosyanin boyu.
// limits: { mediaBytes, mediaPreviewBytes, mediaFiles }   sniff(buf): turu dosya basindan okur (server/media.js)
// Doner: { manifest: { media: Map, bulletins }, entries: Map<ad, { offset, size }> } (offset: verinin basladigi yer).
// Her dosyanin CRC32'si, sha256 ozeti, boyutu ve turu burada dogrulanir; hata ArchiveError.
export async function verifyArchive(fh, size, limits, { sniff, sizeText } = {}) {
  if (!(size >= 22) || size > ZIP_MAX_BYTES) throw damaged();
  const maxEntries = 1 + 2 * limits.mediaFiles;
  const seen = []; // [{ name, crc, size, offset }] (offset: yerel basligin yeri)
  const entries = new Map();
  let manifest = null;
  let expected = null; // ad -> { mime, bytes, sha256 }
  let pos = 0;
  for (;;) {
    if (pos + 4 > size) throw damaged();
    const sig = (await readAt(fh, pos, 4)).readUInt32LE(0);
    if (sig === SIG_CENTRAL) break;
    if (sig !== SIG_LOCAL || pos + 30 > size || seen.length >= maxEntries) throw damaged();
    const h = await readAt(fh, pos, 30);
    const flags = h.readUInt16LE(6);
    const method = h.readUInt16LE(8);
    const crc = h.readUInt32LE(14);
    const packed = h.readUInt32LE(18);
    const plain = h.readUInt32LE(22);
    const nameLen = h.readUInt16LE(26);
    const extraLen = h.readUInt16LE(28);
    // sikistirma, sifreleme, veri tanimlayici, zip64 (0xFFFFFFFF) ve ek alan yok
    if (h.readUInt16LE(4) > 20 || (flags & ~FLAG_UTF8) !== 0 || method !== 0 || packed !== plain || plain === 0xffffffff) throw damaged();
    if (extraLen !== 0 || nameLen < 1 || nameLen > NAME_MAX || pos + 30 + nameLen > size) throw damaged();
    const name = (await readAt(fh, pos + 30, nameLen)).toString('utf8');
    const dataAt = pos + 30 + nameLen;
    if (!manifest) {
      // ilk dosya manifest olmali; boyutu okunmadan once sinirlanir
      if (name !== MANIFEST_NAME || plain < 2 || plain > MANIFEST_MAX_BYTES || dataAt + plain > size) throw damaged();
      const buf = await readAt(fh, dataAt, plain);
      if (crc32(buf) !== crc) throw checksum();
      manifest = parseManifest(buf, limits, sizeText);
      expected = new Map();
      for (const m of manifest.media.values()) {
        expected.set(originalEntryName(m.id, m.mime), { mime: m.mime, bytes: m.bytes, sha256: m.sha256 });
        if (m.preview) expected.set(previewEntryName(m.id, m.preview.mime), m.preview);
      }
    } else {
      // ad yalniz manifestten kurulan beklenen adlardan biri olabilir (yol disi, desen disi, fazladan dosya: ret)
      const want = expected.get(name);
      if (!want || entries.has(name)) throw offList();
      if (plain !== want.bytes) throw checksum();
      if (dataAt + plain > size) throw damaged();
      const buf = await readAt(fh, dataAt, plain);
      if (crc32(buf) !== crc) throw checksum();
      if (crypto.createHash('sha256').update(buf).digest('hex') !== want.sha256) throw checksum();
      if (typeof sniff === 'function' && sniff(buf) !== want.mime) throw notImage();
      entries.set(name, { offset: dataAt, size: plain });
    }
    seen.push({ name, crc, size: plain, offset: pos });
    pos = dataAt + plain;
  }
  if (!manifest) throw damaged();
  // manifestteki her dosya arsivde olmali
  if (entries.size !== expected.size) throw new ArchiveError('Görsel yedeği eksik: listedeki bir görsel dosyada yok.', 'The image backup is incomplete: an image on its list is missing from the file.');
  // merkez dizin yerel basliklarla birebir ayni; arsiv bitis kaydinda biter
  const centralAt = pos;
  for (const e of seen) {
    const nameLen = Buffer.byteLength(e.name, 'utf8');
    if (pos + 46 + nameLen > size) throw damaged();
    const h = await readAt(fh, pos, 46 + nameLen);
    if (h.readUInt32LE(0) !== SIG_CENTRAL || (h.readUInt16LE(8) & ~FLAG_UTF8) !== 0 || h.readUInt16LE(10) !== 0) throw damaged();
    if (h.readUInt32LE(16) !== e.crc || h.readUInt32LE(20) !== e.size || h.readUInt32LE(24) !== e.size) throw damaged();
    if (h.readUInt16LE(28) !== nameLen || h.readUInt16LE(30) !== 0 || h.readUInt16LE(32) !== 0 || h.readUInt16LE(34) !== 0) throw damaged();
    if (h.readUInt32LE(42) !== e.offset || h.toString('utf8', 46) !== e.name) throw damaged();
    pos += 46 + nameLen;
  }
  if (pos + 22 !== size) throw damaged();
  const end = await readAt(fh, pos, 22);
  if (end.readUInt32LE(0) !== SIG_END || end.readUInt16LE(4) !== 0 || end.readUInt16LE(6) !== 0) throw damaged();
  if (end.readUInt16LE(8) !== seen.length || end.readUInt16LE(10) !== seen.length) throw damaged();
  if (end.readUInt32LE(12) !== pos - centralAt || end.readUInt32LE(16) !== centralAt || end.readUInt16LE(20) !== 0) throw damaged();
  return { manifest, entries };
}

// Dogrulanmis arsivden bir dosyanin baytlari (verifyArchive'in dondurdugu kayitla)
export function readEntry(fh, entry) {
  return readAt(fh, entry.offset, entry.size);
}
