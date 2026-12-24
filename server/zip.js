// Ortak ZIP yazicisi ve okuyucusu (SPEC-v23). Kurgusal Model BM kriz haritasi; zararsiz egitim yazilimi.
// Ek bagimlilik yok: Node'un zlib'i (deflate + crc32). Kullananlar:
//   tools/paketle.mjs            paylasim paketi (zipYaz: her sey bellekte)
//   server/local-backup-core.js  komitelerin ikinci yedegi (createZipWriter: dosyaya akisla; openZip: kati okuyucu)
// Bicim: klasik ZIP (Zip64 yok): en cok 65535 kayit ve 4 GB. Adlar UTF-8 bayrakli, yapan sistem Unix (izin bitleri).
// Okuyucu hicbir boyut alanina guvenmez: kayitlar dosyada ust uste binemez, yerel baslik merkez dizinle ayni olmali,
// sifreli, veri tanimlayicili, cok diskli, baglanti (symlink) ya da klasor kaydi reddedilir; acarken bildirilen
// boyuttan fazla bayt uretilmez ve CRC32 tutmalidir.
import zlib from 'node:zlib';
import { Readable } from 'node:stream';

export const ZIP_MAX_BYTES = 0xffffffff;
export const ZIP_MAX_ENTRIES = 0xffff;
const SIG_LOCAL = 0x04034b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_END = 0x06054b50;
const UTF8_BAYRAGI = 0x0800; // ad UTF-8: "Zorby Map Baslat.bat" gibi Turkce harfli adlar Windows'ta dogru acilir
// Yapan sistem Unix (3), surum 2.0: macOS Arsiv Izlencesi ve unzip dis niteligin ust 16 bitini izin olarak okur
const YAPAN_UNIX = (3 << 8) | 20;
const S_IFMT = 0o170000;
const DUZENLI_DOSYA = 0o100000; // S_IFREG
const NAME_MAX = 400;
// Bu boya kadar kayit bellekte acilir; buyugu parca parca (buyuk gorsel bellegi sisirmesin)
export const ZIP_BUFFER_MAX = 32 * 1024 * 1024;
const CHUNK = 1 << 20;

export class ZipError extends Error {
  constructor(message, messageEn, code = 'ZORBY_ZIP') {
    super(message);
    this.messageEn = messageEn;
    this.code = code;
  }
}
const damaged = (why) => new ZipError(`Zip dosyası bozuk (${why})`, `The zip file is damaged (${why})`);
const refused = (tr, en) => new ZipError(`Zip dosyası kabul edilmedi: ${tr}`, `The zip file was refused: ${en}`, 'ZORBY_ZIP_REFUSED');

// MS-DOS tarih/saat alanlari (yerel saat, 2 sn cozunurluk; 1980 oncesi 1980'e cekilir)
function dosZamani(d) {
  const y = Math.max(1980, Math.min(2107, d.getFullYear()));
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    date: ((y - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

// ---------------------------------------------------------------- yazici

function localHeader(name, { method, crc, csize, size, mtime }) {
  const { time, date } = dosZamani(mtime);
  const lh = Buffer.alloc(30);
  lh.writeUInt32LE(SIG_LOCAL, 0);
  lh.writeUInt16LE(20, 4);
  lh.writeUInt16LE(UTF8_BAYRAGI, 6);
  lh.writeUInt16LE(method, 8);
  lh.writeUInt16LE(time, 10);
  lh.writeUInt16LE(date, 12);
  lh.writeUInt32LE(crc, 14);
  lh.writeUInt32LE(csize, 18);
  lh.writeUInt32LE(size, 22);
  lh.writeUInt16LE(name.length, 26);
  lh.writeUInt16LE(0, 28);
  return lh;
}

function centralHeader(name, { method, crc, csize, size, mtime, mode, offset }) {
  const { time, date } = dosZamani(mtime);
  const ch = Buffer.alloc(46);
  ch.writeUInt32LE(SIG_CENTRAL, 0);
  ch.writeUInt16LE(YAPAN_UNIX, 4);
  ch.writeUInt16LE(20, 6);
  ch.writeUInt16LE(UTF8_BAYRAGI, 8);
  ch.writeUInt16LE(method, 10);
  ch.writeUInt16LE(time, 12);
  ch.writeUInt16LE(date, 14);
  ch.writeUInt32LE(crc, 16);
  ch.writeUInt32LE(csize, 20);
  ch.writeUInt32LE(size, 24);
  ch.writeUInt16LE(name.length, 28);
  // ek alan, yorum, disk no, ic nitelik: 0; dis nitelik: Unix modu ust 16 bitte
  ch.writeUInt32LE(((DUZENLI_DOSYA | (Number.isInteger(mode) ? mode & 0o7777 : 0o644)) << 16) >>> 0, 38);
  ch.writeUInt32LE(offset, 42);
  return ch;
}

function endRecord(count, cdSize, cdAt) {
  const end = Buffer.alloc(22);
  end.writeUInt32LE(SIG_END, 0);
  end.writeUInt16LE(count, 8);
  end.writeUInt16LE(count, 10);
  end.writeUInt32LE(cdSize, 12);
  end.writeUInt32LE(cdAt, 16);
  return end;
}

// entries: [{ name, data: Buffer, mtime: Date, mode?: 0o755 }] -> zip Buffer. Sikistirma kazandirmazsa dosya oldugu
// gibi saklanir. mode verilmezse 0644. (Paylasim paketi)
export function zipYaz(entries) {
  if (entries.length > ZIP_MAX_ENTRIES) throw new Error('Paket 65535 dosyayı aşıyor (Zip64 yok) / The package exceeds 65535 files (no Zip64)');
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name, 'utf8');
    const crc = zlib.crc32(e.data) >>> 0;
    const deflated = zlib.deflateRawSync(e.data, { level: 9 });
    const stored = deflated.length >= e.data.length;
    const body = stored ? e.data : deflated;
    const meta = { method: stored ? 0 : 8, crc, csize: body.length, size: e.data.length, mtime: e.mtime || new Date(), mode: e.mode, offset };
    const lh = localHeader(name, meta);
    locals.push(lh, name, body);
    centrals.push(centralHeader(name, meta), name);
    offset += lh.length + name.length + body.length;
    if (offset > ZIP_MAX_BYTES) throw new Error('Paket 4 GB\'ı aşıyor (Zip64 yok) / The package exceeds 4 GB (no Zip64)');
  }
  const cd = Buffer.concat(centrals);
  return Buffer.concat([...locals, cd, endRecord(entries.length, cd.length, offset)]);
}

async function writeAt(fh, buf, pos) {
  let at = 0;
  while (at < buf.length) {
    const { bytesWritten } = await fh.write(buf, at, buf.length - at, pos + at);
    at += bytesWritten;
  }
}

// Dosyaya sirayla yazan zip. fh: yazmaya acilmis bos dosya (fs/promises).
//   add({ name, data, mtime, mode, store })          bellekteki icerik (store: sikistirma denenmez)
//   addStored({ name, size, crc, mtime, mode }, chunks)  onceden ozeti alinmis buyuk dosya; baytlari oldugu gibi
//   finish() -> toplam bayt
// Her kayit kendi yerine yazilir: yarida dusen kaydin (kaynak okunamadi, dosya degisti) baytlari sayilmaz, siradaki kayit
// ayni yerden devam eder ve finish fazlaligi keser.
export function createZipWriter(fh) {
  const centrals = [];
  const names = new Set();
  let offset = 0;
  let count = 0;

  function check(name, bodyLen) {
    if (names.has(name.toLowerCase())) throw new Error(`zip: aynı ad iki kez / duplicate name: ${name}`);
    const nm = Buffer.from(name, 'utf8');
    if (count + 1 > ZIP_MAX_ENTRIES || offset + 30 + nm.length + bodyLen > ZIP_MAX_BYTES) {
      throw new ZipError('Yedek tek bir zip dosyasına sığmıyor (4 GB ya da 65535 dosya üstü)',
        'The backup does not fit into a single zip file (over 4 GB or 65535 files)', 'ZORBY_ZIP_TOO_BIG');
    }
    return nm;
  }
  function record(name, nm, meta) {
    names.add(name.toLowerCase());
    centrals.push(centralHeader(nm, { ...meta, offset }), nm);
    offset += 30 + nm.length + meta.csize;
    count++;
  }

  return {
    async add({ name, data, mtime = new Date(), mode = 0o600, store = false }) {
      const crc = zlib.crc32(data) >>> 0;
      let body = data;
      let method = 0;
      if (!store && data.length) {
        const deflated = zlib.deflateRawSync(data, { level: 3 });
        if (deflated.length < data.length) { body = deflated; method = 8; }
      }
      const nm = check(name, body.length);
      const meta = { method, crc, csize: body.length, size: data.length, mtime, mode };
      await writeAt(fh, Buffer.concat([localHeader(nm, meta), nm]), offset);
      await writeAt(fh, body, offset + 30 + nm.length);
      record(name, nm, meta);
      return { crc, csize: body.length };
    },
    async addStored({ name, size, crc, mtime = new Date(), mode = 0o600 }, chunks) {
      const nm = check(name, size);
      const meta = { method: 0, crc, csize: size, size, mtime, mode };
      const body = offset + 30 + nm.length;
      await writeAt(fh, Buffer.concat([localHeader(nm, meta), nm]), offset);
      let n = 0;
      let c = 0;
      for await (const chunk of chunks) {
        if (n + chunk.length > size) { n = -1; break; }
        c = zlib.crc32(chunk, c) >>> 0;
        await writeAt(fh, chunk, body + n);
        n += chunk.length;
      }
      if (n !== size || c !== crc) throw Object.assign(new Error(`${name}: dosya yazılırken değişti / the file changed while it was being written`), { code: 'ZORBY_CHANGED' });
      record(name, nm, meta);
    },
    async finish() {
      const cd = Buffer.concat(centrals);
      if (offset + cd.length + 22 > ZIP_MAX_BYTES) {
        throw new ZipError('Yedek tek bir zip dosyasına sığmıyor (4 GB üstü)', 'The backup does not fit into a single zip file (over 4 GB)', 'ZORBY_ZIP_TOO_BIG');
      }
      await writeAt(fh, cd, offset);
      await writeAt(fh, endRecord(count, cd.length, offset), offset + cd.length);
      await fh.truncate(offset + cd.length + 22);
      return offset + cd.length + 22;
    },
    get count() { return count; },
  };
}

// ---------------------------------------------------------------- okuyucu

async function readAt(fh, pos, len) {
  const buf = Buffer.allocUnsafe(len);
  let got = 0;
  while (got < len) {
    const { bytesRead } = await fh.read(buf, got, len - got, pos + got);
    if (!bytesRead) throw damaged('yarım / truncated');
    got += bytesRead;
  }
  return buf;
}

// [pos, pos + len) araligi 1 MB'lik parcalarla. fh.createReadStream kullanilmaz: o akis yok edilince, autoClose: false
// verilmis olsa da, ortak tutamaci kapatir ve siradaki kayit okunamaz.
async function* readChunks(fh, pos, len) {
  for (let at = 0; at < len; at += CHUNK) yield await readAt(fh, pos + at, Math.min(CHUNK, len - at));
}

// Merkez dizini okur ve butun kayitlari denetler. fh: fs/promises dosya tutamaci, size: dosyanin boyu.
// deep true ise her kaydin yerel basligi da okunup karsilastirilir (geri yukleme, dogrulama); false yalniz listeler
// (manifest okumak icin). Doner: [{ name, method, crc, csize, size, headerAt, dataAt }] dosyadaki sirayla.
export async function openZip(fh, size, { maxEntries = ZIP_MAX_ENTRIES, maxCentralBytes = 64 * 1024 * 1024, deep = true } = {}) {
  if (!(size >= 22) || size > ZIP_MAX_BYTES) throw damaged('boyut / size');
  // Bu yazici yorum yazmaz: bitis kaydi dosyanin son 22 baytidir
  const end = await readAt(fh, size - 22, 22);
  if (end.readUInt32LE(0) !== SIG_END || end.readUInt16LE(20) !== 0) throw damaged('bitiş kaydı / end record');
  if (end.readUInt16LE(4) !== 0 || end.readUInt16LE(6) !== 0 || end.readUInt16LE(8) !== end.readUInt16LE(10)) throw damaged('çok diskli / multi-disk');
  const count = end.readUInt16LE(10);
  const cdSize = end.readUInt32LE(12);
  const cdAt = end.readUInt32LE(16);
  if (cdAt + cdSize + 22 !== size || cdSize > maxCentralBytes || count > maxEntries || cdSize < count * 46) throw damaged('merkez dizin / central directory');
  const cd = await readAt(fh, cdAt, cdSize);
  const list = [];
  const seen = new Set();
  let p = 0;
  for (let i = 0; i < count; i++) {
    if (p + 46 > cd.length || cd.readUInt32LE(p) !== SIG_CENTRAL) throw damaged('merkez dizin / central directory');
    const madeBy = cd.readUInt16LE(p + 4);
    const flags = cd.readUInt16LE(p + 8);
    const method = cd.readUInt16LE(p + 10);
    const crc = cd.readUInt32LE(p + 16);
    const csize = cd.readUInt32LE(p + 20);
    const usize = cd.readUInt32LE(p + 24);
    const nlen = cd.readUInt16LE(p + 28);
    const xlen = cd.readUInt16LE(p + 30);
    const clen = cd.readUInt16LE(p + 32);
    const mode = cd.readUInt32LE(p + 38) >>> 16;
    const dosAttr = cd.readUInt32LE(p + 38) & 0xff;
    const headerAt = cd.readUInt32LE(p + 42);
    if (nlen < 1 || nlen > NAME_MAX || p + 46 + nlen + xlen + clen > cd.length) throw damaged('ad / name');
    const raw = cd.subarray(p + 46, p + 46 + nlen);
    const name = raw.toString('utf8');
    if (!Buffer.from(name, 'utf8').equals(raw)) throw damaged('ad / name');
    if ((flags & ~UTF8_BAYRAGI) !== 0) throw refused('şifreli ya da akışlı kayıt', 'encrypted or streamed entry');
    if (method !== 0 && method !== 8) throw refused('bilinmeyen sıkıştırma', 'unknown compression');
    if (xlen !== 0 || clen !== 0 || cd.readUInt16LE(p + 34) !== 0) throw refused('ek alan ya da yorum', 'extra field or comment');
    const kind = mode & S_IFMT;
    if (((madeBy >> 8) === 3 && kind !== 0 && kind !== DUZENLI_DOSYA) || (dosAttr & 0x10) || name.endsWith('/')) {
      throw refused('dosya olmayan kayıt (bağlantı ya da klasör)', 'an entry that is not a regular file (link or folder)');
    }
    if (usize === 0xffffffff || csize === 0xffffffff || headerAt === 0xffffffff) throw refused('Zip64', 'Zip64');
    if (method === 0 && csize !== usize) throw damaged('boyut / size');
    const key = name.toLowerCase();
    if (seen.has(key)) throw refused('aynı ad iki kez', 'duplicate name');
    seen.add(key);
    // Yerel baslikta da ek alan kabul edilmedigi icin verinin yeri adin hemen ardidir (deep bunu dogrular)
    list.push({ name, method, crc, csize, size: usize, flags, headerAt, dataAt: headerAt + 30 + nlen, mode });
    p += 46 + nlen + xlen + clen;
  }
  if (p !== cd.length) throw damaged('merkez dizin / central directory');
  list.sort((a, b) => a.headerAt - b.headerAt);
  // Kayitlar bosluksuz ve ust uste binmeden art arda gelir (ust uste binen kayitli zip bombasi reddedilir)
  let at = 0;
  for (const e of list) {
    if (e.headerAt !== at || e.dataAt + e.csize > cdAt) throw damaged('kayıtların yeri / entry layout');
    at = e.dataAt + e.csize;
  }
  if (at !== cdAt) throw damaged('kayıtların yeri / entry layout');
  if (deep) {
    for (const e of list) {
      const nlen = e.dataAt - e.headerAt - 30;
      const h = await readAt(fh, e.headerAt, 30 + nlen);
      if (h.readUInt32LE(0) !== SIG_LOCAL || h.readUInt16LE(6) !== e.flags || h.readUInt16LE(8) !== e.method
        || h.readUInt32LE(14) !== e.crc || h.readUInt32LE(18) !== e.csize || h.readUInt32LE(22) !== e.size
        || h.readUInt16LE(26) !== nlen || h.readUInt16LE(28) !== 0 || h.toString('utf8', 30) !== e.name) {
        throw damaged(`yerel başlık / local header: ${e.name.slice(0, 80)}`);
      }
    }
  }
  return list;
}

// Kaydin icerigi (bellege). Boyut ve CRC tutmazsa ZipError.
export async function readZipEntry(fh, e, maxBytes = ZIP_BUFFER_MAX) {
  if (e.size > maxBytes) throw refused('kayıt çok büyük', 'the entry is too large');
  if (e.csize > e.size + 64) throw damaged('boyut / size');
  const body = e.csize ? await readAt(fh, e.dataAt, e.csize) : Buffer.alloc(0);
  let data = body;
  if (e.method === 8) {
    try {
      // maxOutputLength: bildirilen boyuttan fazla bayt uretilmez (zip bombasi)
      data = zlib.inflateRawSync(body, { maxOutputLength: Math.max(1, e.size) });
    } catch (err) {
      throw damaged(`açılamadı / could not be inflated: ${e.name.slice(0, 80)} (${err.code || err.message})`);
    }
  }
  if (data.length !== e.size || (zlib.crc32(data) >>> 0) !== e.crc) throw damaged(`CRC: ${e.name.slice(0, 80)}`);
  return data;
}

// Kaydin icerigi parca parca: sink(chunk) her parcada beklenir. Boyut ve CRC sonda dogrulanir; fazlasi uretilirse kesilir.
export async function pumpZipEntry(fh, e, sink) {
  if (e.size <= ZIP_BUFFER_MAX && e.csize <= ZIP_BUFFER_MAX) {
    await sink(await readZipEntry(fh, e));
    return;
  }
  let n = 0;
  let crc = 0;
  const take = async (chunk) => {
    n += chunk.length;
    if (n > e.size) throw damaged(`bildirilenden büyük / larger than declared: ${e.name.slice(0, 80)}`);
    crc = zlib.crc32(chunk, crc) >>> 0;
    await sink(chunk);
  };
  const raw = readChunks(fh, e.dataAt, e.csize);
  if (e.method === 0) {
    for await (const chunk of raw) await take(chunk);
  } else {
    const inflate = zlib.createInflateRaw({ chunkSize: 1 << 18 });
    const source = Readable.from(raw, { objectMode: false });
    source.on('error', (err) => inflate.destroy(err));
    source.pipe(inflate);
    try {
      for await (const chunk of inflate) await take(chunk);
    } catch (err) {
      // Yalniz zlib'in hatasi kaydin kusurudur; okuma hatasi ve alicinin hatasi (dolu disk) oldugu gibi cikar
      if (!/^Z_/.test(err.code || '')) throw err;
      throw damaged(`açılamadı / could not be inflated: ${e.name.slice(0, 80)} (${err.code})`);
    } finally {
      source.destroy();
    }
  }
  if (n !== e.size || crc !== e.crc) throw damaged(`CRC: ${e.name.slice(0, 80)}`);
}
