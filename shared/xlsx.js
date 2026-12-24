// Zorby Map: kurgusal Model BM kriz haritasi. Bagimliliksiz .xlsx okuyucu (docs/SPEC-v35.md 5): hukumet kartini komitenin kendi
// Excel dosyasindan almak icin. Saf modul: DOM, ag ve disk bilmez. Acici (deflate-raw) disaridan verilir: tarayicida
// inflateRawStream (DecompressionStream), testte node:zlib. Okuyucu hucre degerlerini dondurur; formul okunmaz (formulun
// onbellekteki sonucu alinir). Bicimden yalniz "yuzde" okunur (SPEC-v37 4.4): styles.xml'de sayi bicimi yuzde olan hucrelerin
// adresleri sayfanin percent kumesine yazilir (Excel %80'i 0.8 olarak saklar; duz yazilmis 0.8 ile ayrimi yalniz bicimdedir).
//
// Guvenlik: dosya kullanicidan gelir, bozuk ya da kotu niyetli olabilir. Kayit sayisi, tek dosyanin ve butun acilan dosyalarin
// bayt toplami tavanlidir (zip bombasi); sifreli kayit, cok parcali arsiv ve ZIP64 reddedilir; yalniz stored (0) ve deflate (8).
// Her kaydin CRC32'si ve acilmis boyu merkez dizinle karsilastirilir.
import { bilingualError } from './i18n.js';

export const XLSX_LIMITS = Object.freeze({
  inputBytes: 32 * 1024 * 1024, // dosyanin kendisi
  entries: 4000, // arsivdeki kayit sayisi
  fileBytes: 16 * 1024 * 1024, // tek dosyanin acilmis boyu
  totalBytes: 64 * 1024 * 1024, // okunan butun dosyalarin acilmis boyu
  sheets: 200, // calisma kitabindaki sayfa sayisi
  cells: 2000000, // tek sayfadaki dolu hucre
  totalCells: 500000, // butun kitapta okunan dolu hucre (bellek; hukumet karti sayfalari bunun cok altinda)
  strings: 1000000, // paylasilan metin sayisi
});

const fail = (code, tr, en) => { throw bilingualError(tr, en, code); };
const BAD_ZIP = ['Dosya okunamadı: geçerli bir .xlsx (ZIP) dosyası değil', 'Could not read the file: it is not a valid .xlsx (ZIP) file'];
const corrupt = (why) => fail('corrupt', `${BAD_ZIP[0]} (${why})`, `${BAD_ZIP[1]} (${why})`);

// ---------------------------------------------------------------- yardimcilar

function toBytes(input) {
  if (input instanceof Uint8Array) return input;
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  if (ArrayBuffer.isView(input)) return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  return fail('input', 'Dosya içeriği okunamadı', 'The file content could not be read');
}

const u16 = (b, o) => b[o] | (b[o + 1] << 8);
const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

let CRC_TABLE = null;
export function crc32(bytes) {
  if (!CRC_TABLE) {
    CRC_TABLE = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      CRC_TABLE[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const utf8 = new TextDecoder('utf-8');
// Bit 11 yoksa ad CP437'dir; .xlsx kayit adlari ASCII oldugundan bayt bayt okumak yeter
const latin = (b) => { let s = ''; for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]); return s; };

// ---------------------------------------------------------------- ZIP

const SIG_EOCD = 0x06054b50;
const SIG_CEN = 0x02014b50;
const SIG_LOC = 0x04034b50;
const SIG_ZIP64_LOC = 0x07064b50;

// Merkez dizini okur. Doner: [{ name, method, flags, crc, compSize, size, offset }]
export function zipEntries(input, { limits = XLSX_LIMITS } = {}) {
  const b = toBytes(input);
  if (b.length > limits.inputBytes) {
    fail('tooLarge', 'Dosya çok büyük', 'The file is too large');
  }
  if (b.length < 22) corrupt('EOCD');
  let eocd = -1;
  const stop = Math.max(0, b.length - 22 - 0xffff);
  for (let i = b.length - 22; i >= stop; i--) {
    if (u32(b, i) === SIG_EOCD && i + 22 + u16(b, i + 20) <= b.length) { eocd = i; break; }
  }
  if (eocd < 0) corrupt('EOCD');
  if (eocd >= 20 && u32(b, eocd - 20) === SIG_ZIP64_LOC) fail('zip64', 'ZIP64 arşivi desteklenmiyor', 'ZIP64 archives are not supported');
  const disk = u16(b, eocd + 4);
  const cdDisk = u16(b, eocd + 6);
  const onDisk = u16(b, eocd + 8);
  const count = u16(b, eocd + 10);
  const cdSize = u32(b, eocd + 12);
  const cdOffset = u32(b, eocd + 16);
  if (disk !== 0 || cdDisk !== 0 || onDisk !== count) fail('multiDisk', 'Çok parçalı arşiv desteklenmiyor', 'Multi-part archives are not supported');
  if (count === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
    fail('zip64', 'ZIP64 arşivi desteklenmiyor', 'ZIP64 archives are not supported');
  }
  if (count > limits.entries) fail('tooManyEntries', 'Arşivde çok fazla dosya var', 'The archive contains too many files');
  if (cdOffset + cdSize > eocd) corrupt('CEN');
  const out = [];
  const seen = new Set();
  let p = cdOffset;
  for (let i = 0; i < count; i++) {
    if (p + 46 > cdOffset + cdSize || u32(b, p) !== SIG_CEN) corrupt('CEN');
    const flags = u16(b, p + 8);
    const method = u16(b, p + 10);
    const crc = u32(b, p + 16);
    const compSize = u32(b, p + 20);
    const size = u32(b, p + 24);
    const nameLen = u16(b, p + 28);
    const extraLen = u16(b, p + 30);
    const commentLen = u16(b, p + 32);
    const offset = u32(b, p + 42);
    const end = p + 46 + nameLen + extraLen + commentLen;
    if (end > cdOffset + cdSize) corrupt('CEN');
    const nameBytes = b.subarray(p + 46, p + 46 + nameLen);
    // bit 11: ad UTF-8; degilse CP437 (ASCII disi karakter beklenmez)
    const name = flags & 0x800 ? utf8.decode(nameBytes) : latin(nameBytes);
    // bit 0: sifreli, bit 6: guclu sifreleme, bit 13: merkez dizin sifreli
    if (flags & 0x1 || flags & 0x40 || flags & 0x2000) {
      fail('encrypted', 'Şifreli dosya açılamaz; Excel\'de şifreyi kaldırıp yeniden kaydedin',
        'Encrypted files cannot be opened; remove the password in Excel and save again');
    }
    if (size === 0xffffffff || compSize === 0xffffffff || offset === 0xffffffff) {
      fail('zip64', 'ZIP64 arşivi desteklenmiyor', 'ZIP64 archives are not supported');
    }
    if (!seen.has(name)) {
      seen.add(name);
      out.push({ name, method, flags, crc, compSize, size, offset });
    }
    p = end;
  }
  return out;
}

// Tek kaydin sikistirilmis verisi (yerel baslik atlanir; boyut merkez dizinden: bit 3'te yerel baslikta boyut 0'dir)
function entryData(b, e) {
  if (e.offset + 30 > b.length || u32(b, e.offset) !== SIG_LOC) corrupt('LOC');
  const start = e.offset + 30 + u16(b, e.offset + 26) + u16(b, e.offset + 28);
  if (start + e.compSize > b.length) corrupt('LOC');
  return b.subarray(start, start + e.compSize);
}

// Arsiv okuyucu: kayitlari ister istemez acar, tavanlari sayar.
// inflateRaw(bytes, { maxBytes }) -> Uint8Array | Promise<Uint8Array>. maxBytes asilirsa acici durmali; okuyucu sonucu da olcer.
export function openZip(input, { inflateRaw, limits = XLSX_LIMITS } = {}) {
  const b = toBytes(input);
  const entries = zipEntries(b, { limits });
  const byName = new Map(entries.map((e) => [e.name, e]));
  let total = 0;
  async function read(name) {
    const e = byName.get(name);
    if (!e) return null;
    if (e.method !== 0 && e.method !== 8) {
      fail('method', 'Desteklenmeyen sıkıştırma yöntemi', 'Unsupported compression method');
    }
    const room = Math.min(limits.fileBytes, limits.totalBytes - total);
    if (e.size > room) fail('tooLarge', 'Dosyanın açılmış boyu sınırı aşıyor', 'The unpacked size of the file exceeds the limit');
    const raw = entryData(b, e);
    let out;
    if (e.method === 0) {
      if (e.compSize !== e.size) corrupt('size');
      out = raw;
    } else {
      if (typeof inflateRaw !== 'function') fail('noInflate', 'Açıcı verilmedi', 'No decompressor was given');
      try {
        out = await inflateRaw(raw, { maxBytes: room });
      } catch (err) {
        if (err && err.code === 'tooLarge') throw err;
        if (err && /max|buffer|size|limit/i.test(String(err.code || err.message))) {
          fail('tooLarge', 'Dosyanın açılmış boyu sınırı aşıyor', 'The unpacked size of the file exceeds the limit');
        }
        corrupt('inflate');
      }
      out = toBytes(out);
    }
    if (out.length > room) fail('tooLarge', 'Dosyanın açılmış boyu sınırı aşıyor', 'The unpacked size of the file exceeds the limit');
    if (out.length !== e.size) corrupt('size');
    if (crc32(out) !== e.crc) corrupt('CRC');
    total += out.length;
    return out;
  }
  return { entries, has: (name) => byName.has(name), read, get unpackedBytes() { return total; } };
}

// Tarayici acicisi: DecompressionStream('deflate-raw'). maxBytes asilinca akisi keser. Node 18+ ve guncel tarayicilarda var.
export async function inflateRawStream(bytes, { maxBytes = Infinity } = {}) {
  const DS = globalThis.DecompressionStream;
  if (typeof DS !== 'function') fail('noInflate', 'Bu tarayıcı sıkıştırılmış dosyayı açamıyor', 'This browser cannot unpack compressed files');
  const reader = new Blob([bytes]).stream().pipeThrough(new DS('deflate-raw')).getReader();
  const parts = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.length;
    if (n > maxBytes) {
      try { await reader.cancel(); } catch { /* akis zaten kapali */ }
      fail('tooLarge', 'Dosyanın açılmış boyu sınırı aşıyor', 'The unpacked size of the file exceeds the limit');
    }
    parts.push(value);
  }
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

// ---------------------------------------------------------------- XML

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
// XML varliklari ve OOXML'in _xHHHH_ kacisi (or. _x000D_ satir basi)
export function decodeXml(s) {
  return String(s)
    .replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-z]+);/g, (m, k) => {
      if (k[0] === '#') {
        const n = k[1] === 'x' ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10);
        return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
      }
      return Object.prototype.hasOwnProperty.call(ENT, k) ? ENT[k] : m;
    })
    .replace(/_x([0-9a-fA-F]{4})_/g, (m, h) => String.fromCharCode(parseInt(h, 16)));
}

// Nitelik dizisi -> { ad: deger }. Tek gecisli belirtec akisi (inceleme 2b K2c): eski /([\w:.-]+)\s*=.../g esittirsiz uzun bir
// sozcukte her baslangic noktasinda diziyi sonuna kadar yutup geri sariyordu (karesel). Burada her belirtec bir kez okunur.
const ATTR_TOKEN = /([\w:.-]+)|"([^"]*)"|'([^']*)'|(=)|(\s+)|([^])/gy;
function attrs(s) {
  const out = {};
  const str = String(s);
  ATTR_TOKEN.lastIndex = 0;
  let name = '';
  let eq = false;
  for (let m = ATTR_TOKEN.exec(str); m; m = ATTR_TOKEN.exec(str)) {
    if (m[5] !== undefined) continue; // bosluk
    if (m[1] !== undefined) { name = m[1]; eq = false; continue; }
    if (m[4] !== undefined) { eq = !!name; continue; }
    if ((m[2] !== undefined || m[3] !== undefined) && name && eq) out[name] = decodeXml(m[2] ?? m[3]);
    name = '';
    eq = false;
  }
  return out;
}

// ---------------------------------------------------------------- dogrusal oge tarayicisi

// <tag ...>ic</tag> ve <tag .../> ogelerini sirayla verir: { attrs: nitelik dizisi, inner: ic metin ya da null (kendiliginden
// kapanan) }. indexOf ile dogrusal tarar (inceleme 2b K2b): eski tembel /<tag\b...>([\s\S]*?)<\/tag>/g kapanmayan her acilista
// dizinin sonuna kadar tarayip basarisiz oluyor, sonraki acilis ayni isi bastan yapiyordu (karesel). Bir acilisin kapanisi
// bulunamazsa sonrakilerinki de bulunamaz: tarama orada durur, kalan bozuk sayilip okunmaz. Ic ice ayni ad yok (OOXML'de row,
// c, si, t, is, v, rPh, sheetData ic ice gelmez). openOnly: yalniz acilis etiketi (sheet, Relationship gibi bos ogeler).
export function* xmlElements(xml, tag, { openOnly = false } = {}) {
  const str = String(xml);
  const open = `<${tag}`;
  const close = `</${tag}>`;
  let i = 0;
  while (i < str.length) {
    const at = str.indexOf(open, i);
    if (at < 0) return;
    const next = str.charCodeAt(at + open.length);
    // ad sinirinda mi (<c ama <col degil): bosluk, '>' ya da '/'
    if (!(next === 62 || next === 47 || next === 32 || next === 9 || next === 10 || next === 13)) { i = at + open.length; continue; }
    const gt = str.indexOf('>', at + open.length);
    if (gt < 0) return;
    const self = str.charCodeAt(gt - 1) === 47;
    const attrText = str.slice(at + open.length, self ? gt - 1 : gt);
    if (self || openOnly) { yield { attrs: attrText, inner: null }; i = gt + 1; continue; }
    const end = str.indexOf(close, gt + 1);
    if (end < 0) return;
    yield { attrs: attrText, inner: str.slice(gt + 1, end) };
    i = end + close.length;
  }
}

// Ilk oge ya da null
function firstElement(xml, tag) {
  for (const e of xmlElements(xml, tag)) return e;
  return null;
}

const text = (bytes) => {
  const s = utf8.decode(bytes);
  return s.charCodeAt(0) === 0xfeff ? s.slice(1) : s;
};

// <rPh> fonetik eklerini atar (dogrusal; kapanmayan ek ve sonrasi atilir)
function dropPhonetic(xml) {
  const str = String(xml);
  let out = '';
  let i = 0;
  for (;;) {
    let at = str.indexOf('<rPh', i);
    while (at >= 0 && /[\w:.-]/.test(str[at + 4] || '')) at = str.indexOf('<rPh', at + 4);
    if (at < 0) return out + str.slice(i);
    out += str.slice(i, at);
    const end = str.indexOf('</rPh>', at);
    if (end < 0) return out;
    i = end + 6;
  }
}

// <t> parcalarinin birlesimi (zengin metin kosulari); fonetik ek (<rPh>) atlanir
function runsText(xml) {
  let s = '';
  for (const e of xmlElements(dropPhonetic(xml), 't')) if (e.inner !== null) s += decodeXml(e.inner);
  return s;
}

export function parseSharedStrings(xml, { limits = XLSX_LIMITS } = {}) {
  const out = [];
  for (const e of xmlElements(xml, 'si')) {
    if (out.length >= limits.strings) fail('tooLarge', 'Paylaşılan metin sayısı sınırı aşıyor', 'Too many shared strings');
    out.push(e.inner ? runsText(e.inner) : '');
  }
  return out;
}

// Sutun harfi <-> numara (A = 1)
export function colNumber(letters) {
  let n = 0;
  for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n;
}
export function colLetters(n) {
  let s = '';
  while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); }
  return s;
}
export function splitAddress(addr) {
  const m = /^([A-Za-z]{1,3})(\d{1,7})$/.exec(String(addr));
  return m ? { col: colNumber(m[1]), row: Number(m[2]) } : null;
}

// ---------------------------------------------------------------- bicim: yalniz yuzde (SPEC-v37 4.4)

// Yerlesik yuzde bicimleri: 9 = "0%", 10 = "0.00%" (ECMA-376 18.8.30)
const BUILTIN_PERCENT = new Set([9, 10]);

// Ozel bicim kodu yuzde mi: ilk bolumde (';' oncesi) tirnakli metin, [..] ve \x kacisi disinda bir '%' var mi
export function isPercentFormat(code) {
  const s = String(code || '');
  let quoted = false;
  let bracket = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quoted) { if (ch === '"') quoted = false; continue; }
    if (bracket) { if (ch === ']') bracket = false; continue; }
    if (ch === '"') { quoted = true; continue; }
    if (ch === '[') { bracket = true; continue; }
    if (ch === '\\' || ch === '_' || ch === '*') { i++; continue; }
    if (ch === ';') return false;
    if (ch === '%') return true;
  }
  return false;
}

// styles.xml -> Set(cellXfs sira numarasi) yuzde bicimli stiller. Okunamayan ya da bos stil dosyasi bos kume (hicbir hucre yuzde
// sayilmaz: duz sayi olarak kalir).
export function parsePercentStyles(xml) {
  const out = new Set();
  if (!xml) return out;
  const custom = new Set();
  const fmts = firstElement(xml, 'numFmts');
  if (fmts && fmts.inner) {
    for (const e of xmlElements(fmts.inner, 'numFmt')) {
      const a = attrs(e.attrs);
      const id = Number(a.numFmtId);
      if (Number.isInteger(id) && isPercentFormat(a.formatCode)) custom.add(id);
    }
  }
  const xfs = firstElement(xml, 'cellXfs');
  if (!xfs || !xfs.inner) return out;
  let i = 0;
  // <xf ...>..</xf> ya da <xf .../>: ikisi de sirayla gelir (xmlElements kendiliginden kapananlari da verir)
  for (const e of xmlElements(xfs.inner, 'xf')) {
    const id = Number(attrs(e.attrs).numFmtId);
    if (BUILTIN_PERCENT.has(id) || custom.has(id)) out.add(i);
    i++;
  }
  return out;
}

// Sayfa XML'i -> Map 'A1' -> deger (metin, sayi ya da mantiksal). Bos hucre yazilmaz. r niteligi yoksa sira konumdan cikar.
// budget: { left } butun kitabin dolu hucre tavani (readXlsx paylastirir; verilmezse limits.totalCells).
// percentStyles: yuzde bicimli stil numaralari (parsePercentStyles); percent: verilirse yuzde bicimli SAYI hucrelerinin adresleri
// bu kumeye eklenir (deger degismez, 0.8 olarak kalir; yorum gov-import.js'te).
export function parseSheet(xml, strings = [], { limits = XLSX_LIMITS, budget = null, percentStyles = null, percent = null } = {}) {
  const cells = new Map();
  const left = budget || { left: limits.totalCells ?? XLSX_LIMITS.totalCells };
  const data = firstElement(xml, 'sheetData');
  if (!data || !data.inner) return cells;
  let rowNo = 0;
  for (const rm of xmlElements(data.inner, 'row')) {
    const ra = attrs(rm.attrs);
    rowNo = /^\d+$/.test(ra.r || '') ? Number(ra.r) : rowNo + 1;
    if (!rm.inner) continue;
    let colNo = 0;
    for (const cm of xmlElements(rm.inner, 'c')) {
      const ca = attrs(cm.attrs);
      const pos = ca.r ? splitAddress(ca.r) : null;
      colNo = pos ? pos.col : colNo + 1;
      const r = pos ? pos.row : rowNo;
      const inner = cm.inner || '';
      const v = inner ? firstElement(inner, 'v') : null;
      const raw = v && v.inner !== null ? decodeXml(v.inner) : null;
      let value = null;
      switch (ca.t) {
        case 's': {
          const i = Number(raw);
          value = raw !== null && Number.isInteger(i) && i >= 0 && i < strings.length ? strings[i] : null;
          break;
        }
        case 'inlineStr': {
          const is = firstElement(inner, 'is');
          value = is && is.inner !== null ? runsText(is.inner) : null;
          break;
        }
        case 'b': value = raw === null ? null : raw.trim() === '1' || raw.trim().toLowerCase() === 'true'; break;
        case 'str': case 'd': value = raw; break;
        case 'e': value = null; break; // #N/A, #DIV/0! ...: bos sayilir
        default: {
          if (raw === null || raw.trim() === '') { value = null; break; }
          const n = Number(raw);
          value = Number.isFinite(n) ? n : raw;
        }
      }
      if (value === null || value === '') continue;
      if (cells.size >= limits.cells) fail('tooLarge', 'Sayfada çok fazla hücre var', 'The sheet contains too many cells');
      if (left.left <= 0) fail('tooLarge', 'Çalışma kitabında çok fazla dolu hücre var', 'The workbook contains too many filled cells');
      left.left--;
      const at = `${colLetters(colNo)}${r}`;
      cells.set(at, value);
      if (percent && percentStyles && typeof value === 'number' && /^\d+$/.test(ca.s || '') && percentStyles.has(Number(ca.s))) percent.add(at);
    }
  }
  return cells;
}

// Iliski hedefi -> arsiv yolu (xl/_rels/workbook.xml.rels icindeki goreli yol xl/ klasorune goredir)
function resolveTarget(target, base = 'xl/') {
  let t = String(target || '').replace(/\\/g, '/');
  const parts = (t.startsWith('/') ? t.slice(1) : base + t).split('/');
  const out = [];
  for (const p of parts) {
    if (p === '..') out.pop(); else if (p !== '.' && p !== '') out.push(p);
  }
  return out.join('/');
}

// Calisma kitabi. sheets(name) verilirse yalniz true donen sayfalar acilir (digerleri acilmaz, tavana sayilmaz).
// Doner: { names: [butun sayfa adlari], sheets: [{ name, hidden, cells: Map, percent: Set(yuzde bicimli sayi hucresi adresi) }] }
export async function readXlsx(input, { inflateRaw, limits = XLSX_LIMITS, sheets: want = null } = {}) {
  const zip = openZip(input, { inflateRaw, limits });
  const wbBytes = await zip.read('xl/workbook.xml');
  if (!wbBytes) fail('notXlsx', 'Bu bir Excel çalışma kitabı (.xlsx) değil', 'This is not an Excel workbook (.xlsx)');
  const wb = text(wbBytes);
  const relBytes = await zip.read('xl/_rels/workbook.xml.rels');
  const rels = new Map();
  let sharedPath = null;
  let stylesPath = null;
  if (relBytes) {
    for (const m of xmlElements(text(relBytes), 'Relationship', { openOnly: true })) {
      const a = attrs(m.attrs);
      if (!a.Id) continue;
      const target = a.TargetMode === 'External' ? null : resolveTarget(a.Target);
      rels.set(a.Id, target);
      if (/\/sharedStrings$/.test(a.Type || '') && target) sharedPath = target;
      if (/\/styles$/.test(a.Type || '') && target) stylesPath = target;
    }
  }
  if (!sharedPath && zip.has('xl/sharedStrings.xml')) sharedPath = 'xl/sharedStrings.xml';
  if (!stylesPath && zip.has('xl/styles.xml')) stylesPath = 'xl/styles.xml';
  const list = [];
  for (const m of xmlElements(wb, 'sheet', { openOnly: true })) {
    const a = attrs(m.attrs);
    if (list.length >= limits.sheets) fail('tooManySheets', 'Çalışma kitabında çok fazla sayfa var', 'The workbook contains too many sheets');
    const idKey = Object.keys(a).find((k) => /(^|:)id$/.test(k) && k !== 'sheetId');
    const rid = idKey ? a[idKey] : '';
    const path = rels.get(rid) || (a.sheetId ? `xl/worksheets/sheet${a.sheetId}.xml` : null);
    list.push({ name: a.name || '', hidden: a.state === 'hidden' || a.state === 'veryHidden', path });
  }
  const wanted = list.filter((s) => !want || want(s.name));
  let strings = [];
  if (wanted.length && sharedPath) {
    const ss = await zip.read(sharedPath);
    if (ss) strings = parseSharedStrings(text(ss), { limits });
  }
  let percentStyles = null;
  if (wanted.length && stylesPath) {
    const st = await zip.read(stylesPath);
    if (st) percentStyles = parsePercentStyles(text(st));
  }
  const out = [];
  const budget = { left: limits.totalCells ?? XLSX_LIMITS.totalCells };
  for (const s of wanted) {
    const bytes = s.path ? await zip.read(s.path) : null;
    const percent = new Set();
    const cells = bytes ? parseSheet(text(bytes), strings, { limits, budget, percentStyles, percent }) : new Map();
    out.push({ name: s.name, hidden: s.hidden, cells, percent });
  }
  return { names: list.map((s) => s.name), sheets: out };
}
