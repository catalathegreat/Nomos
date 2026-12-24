// Fotograf ust bilgisi ayiklama (SPEC-v12 bolum 3 madde 8). Kurgusal Model BM kriz haritasi oyunu: Gelismeler
// bultenine eklenen gorsellerden cekim yeri ve cihaz bilgisini siler. Saf modul: DOM, ag ve Node API'si yok.
// Tarayici yuklemeden once (public/js/panels/updates.js, stripImageFile), sunucu "ust bilgi kaldi mi" denetimi
// icin kullanir.
//
// Goruntu yeniden sikistirilmaz; yalniz ust bilgi bolumleri dosyadan cikarilir, kalan baytlar oldugu gibi kopyalanir.
//
// JPEG
//   Cikarilan: APP1 (Exif, XMP), APP3-APP13 ve APP15 (IPTC ve uretici bolumleri), COM (yorum), ICC disindaki APP2
//   bolumleri (MPF dizini, FlashPix) ve EOI'den sonraki ekler (hareketli fotograf, ikinci goruntu). Bu bolumler ilk
//   SOS'tan sonra (asamali JPEG'de taramalar arasinda, EOI'den hemen once) gelse de cikar.
//   Kalan: APP0 (JFIF), APP2 (ICC renk profili), APP14 (Adobe renk donusumu), butun tablolar ve cerceve basliklari;
//   tarama verisi bayt bayt ayni.
//   Yon: Exif Orientation 2-8 ise yalniz o etiketi tasiyan 36 baytlik bir Exif bolumu yerinde birakilir; yoksa
//   fotograf tarayicida yan donerdi.
// PNG
//   Cikarilan: eXIf, tEXt, zTXt, iTXt (XMP dahil), tIME, cizime gerekmeyen oteki yardimci parcalar (caBX, sPLT,
//   uretici parcalari; PNG_KEEP disindakiler) ve IEND'den sonraki ekler. Kalan parcalar kendi
//   CRC'leriyle ve ayni sirayla durur. eXIf icinde Orientation 2-8 ise yalniz o etiketi tasiyan eXIf parcasi kalir.
// WebP ve GIF: dokunulmaz (ok: false doner).
//
// Okunamayan (bozuk, yarim) dosyaya dokunulmaz: ok false, baytlar ayni.

const asBytes = (v) => (v instanceof Uint8Array ? v : new Uint8Array(v));

function startsWith(b, at, end, text) {
  if (at + text.length > end) return false;
  for (let i = 0; i < text.length; i++) if (b[at + i] !== text.charCodeAt(i)) return false;
  return true;
}

function sameBytes(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function join(parts) {
  let total = 0;
  for (const p of parts) total += p.length;
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

// CRC-32 (PNG parcasi ve ZIP ile ayni cokterimli). Doner: isaretsiz 32 bit tamsayi
let crcTable = null;
export function crc32(bytes, seed = 0) {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  const b = asBytes(bytes);
  let c = (seed ^ 0xffffffff) >>> 0;
  for (let i = 0; i < b.length; i++) c = crcTable[(c ^ b[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// TIFF (Exif govdesi) icindeki Orientation (0x0112): 1..8, yoksa ya da okunamazsa 0. at: TIFF basi, end: sonu
export function tiffOrientation(bytes, at = 0, end = bytes.length) {
  const b = asBytes(bytes);
  if (end - at < 14) return 0;
  const le = b[at] === 0x49 && b[at + 1] === 0x49;
  if (!le && !(b[at] === 0x4d && b[at + 1] === 0x4d)) return 0;
  const r16 = (o) => (le ? b[o] | (b[o + 1] << 8) : (b[o] << 8) | b[o + 1]);
  const r32 = (o) => (le
    ? (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0
    : ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0);
  if (r16(at + 2) !== 42) return 0;
  const ifd = at + r32(at + 4);
  if (ifd < at + 8 || ifd + 2 > end) return 0;
  const n = r16(ifd);
  for (let i = 0; i < n; i++) {
    const e = ifd + 2 + i * 12;
    if (e + 12 > end) return 0;
    if (r16(e) !== 0x0112) continue;
    const type = r16(e + 2);
    const v = type === 3 ? r16(e + 8) : type === 4 ? r32(e + 8) : 0;
    return v >= 1 && v <= 8 ? v : 0;
  }
  return 0;
}

// Yalniz Orientation etiketini tasiyan en kucuk TIFF (26 bayt, buyuk uclu)
function orientationTiff(v) {
  return Uint8Array.from([
    0x4d, 0x4d, 0x00, 0x2a, 0, 0, 0, 8, // "MM", 42, ilk dizin 8. baytta
    0, 1, // tek kayit
    0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, v, 0, 0, // Orientation, SHORT, 1 adet, deger
    0, 0, 0, 0, // baska dizin yok
  ]);
}

function orientationApp1(v) {
  const tiff = orientationTiff(v);
  const out = new Uint8Array(4 + 6 + tiff.length);
  out.set([0xff, 0xe1, 0, 2 + 6 + tiff.length, 0x45, 0x78, 0x69, 0x66, 0, 0]); // FF E1, uzunluk, "Exif\0\0"
  out.set(tiff, 10);
  return out;
}

function pngChunk(type, data) {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

// Ust bilgi tasiyabilen JPEG bolumu mu? APP1 (Exif, XMP), APP3-APP13 ve APP15, COM; APP2'de yalniz ICC renk profili
// kalir (MPF, FlashPix ve digerleri cikar). data: bolum govdesinin basi, end: bolumun sonu.
function metaSegment(b, marker, data, end) {
  if (marker === 0xe1 || marker === 0xfe || (marker >= 0xe3 && marker <= 0xef && marker !== 0xee)) return true;
  if (marker === 0xe2) return !startsWith(b, data, end, 'ICC_PROFILE\0');
  return false;
}

// pos: SOS isaretcisinin 0xFF bayti. Doner: EOI'nin hemen sonrasi (dosya icinde konum) ya da -1 (bulunamadi).
// Tarama verisinde 0xFF yalniz 0x00 (doldurma), RST0-7 ya da baska 0xFF ile surer; baska her sey yeni bir bolumdur.
// drops: ilk SOS'tan sonra gelen ust bilgi bolumleri [bas, son] olarak buraya eklenir (v12 duzeltme G-3: asamali
// JPEG'de taramalar arasina ya da EOI'den hemen once konan APP1/COM kaliyordu).
// Ard arda 0xFF doldurma baytlari tek dongude gecilir (G-4: bayt basina arama uzun dolguda sunucuyu tutuyordu).
function jpegEnd(b, pos, drops = null) {
  let p = pos;
  for (;;) {
    if (p + 2 > b.length || b[p] !== 0xff) return -1;
    const marker = b[p + 1];
    if (marker === 0xff) {
      let j = p + 1;
      while (j + 1 < b.length && b[j + 1] === 0xff) j++;
      p = j;
      continue;
    }
    if (marker === 0xd9) return p + 2;
    if (p + 4 > b.length) return -1;
    const len = (b[p + 2] << 8) | b[p + 3];
    if (len < 2) return -1;
    const end = p + 2 + len;
    if (drops && marker !== 0xda && end <= b.length && metaSegment(b, marker, p + 4, end)) drops.push([p, end]);
    p = end;
    if (marker !== 0xda) continue; // taramalar arasindaki tablolar
    for (;;) {
      const i = b.indexOf(0xff, p);
      if (i < 0 || i + 1 >= b.length) return -1;
      let j = i + 1;
      while (j < b.length && b[j] === 0xff) j++;
      if (j >= b.length) return -1;
      const n = b[j];
      if (n === 0x00 || (n >= 0xd0 && n <= 0xd7)) { p = j + 1; continue; }
      p = j - 1;
      break;
    }
  }
}

function stripJpeg(b) {
  const fail = { bytes: b, changed: false, ok: false, type: 'jpeg', orientation: 0 };
  const parts = [];
  let keepFrom = 0;
  let pos = 2;
  let changed = false;
  let orientation = 0;
  let exifSeen = false;
  const flush = (to) => { if (to > keepFrom) parts.push(b.subarray(keepFrom, to)); };
  for (;;) {
    if (pos + 2 > b.length || b[pos] !== 0xff) return fail;
    let m = pos + 1;
    while (m < b.length && b[m] === 0xff) m++; // doldurma baytlari
    if (m >= b.length) return fail;
    const marker = b[m];
    if (marker === 0xda) break;
    // SOS'tan once uzunluksuz isaretci (EOI, RST, TEM, ikinci SOI) beklenmez
    if (marker === 0x00 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd9)) return fail;
    if (m + 3 > b.length) return fail;
    const len = (b[m + 1] << 8) | b[m + 2];
    const end = m + 1 + len;
    if (len < 2 || end > b.length) return fail;
    const data = m + 3;
    let drop = false;
    let keep = null; // cikarilan bolumun yerine konacak baytlar
    if (marker === 0xe1) {
      drop = true;
      if (!exifSeen && startsWith(b, data, end, 'Exif\0\0')) {
        exifSeen = true;
        orientation = tiffOrientation(b, data + 6, end);
        if (orientation > 1) keep = orientationApp1(orientation);
      }
    } else {
      drop = metaSegment(b, marker, data, end);
    }
    if (drop) {
      flush(pos);
      if (keep) {
        parts.push(keep);
        if (!sameBytes(keep, b.subarray(pos, end))) changed = true;
      } else {
        changed = true;
      }
      keepFrom = end;
    }
    pos = end;
  }
  // goruntu verisi: ilk SOS'tan EOI'ye kadar aynen; EOI'den sonraki ekler atilir. EOI bulunamazsa sona kadar aynen.
  const drops = [];
  const eoi = jpegEnd(b, pos, drops);
  let tail = b.length;
  if (eoi > 0 && eoi < b.length) { tail = eoi; changed = true; }
  for (const [from, to] of drops) {
    if (to > tail) break;
    flush(from);
    keepFrom = to;
    changed = true;
  }
  if (!changed) return { bytes: b, changed: false, ok: true, type: 'jpeg', orientation };
  flush(tail);
  return { bytes: join(parts), changed: true, ok: true, type: 'jpeg', orientation };
}

const PNG_DROP = new Set(['eXIf', 'tEXt', 'zTXt', 'iTXt', 'tIME']);
// v12 duzeltme G-3: yardimci (kucuk harfle baslayan) parcalardan yalniz goruntunun cizimine gerekenler kalir; oteki
// her yardimci parca (caBX icerik kimligi, sPLT, uretici parcalari) ust bilgi tasiyabilir ve cikar
const PNG_KEEP = new Set(['tRNS', 'gAMA', 'cHRM', 'sRGB', 'iCCP', 'sBIT', 'bKGD', 'pHYs', 'hIST', 'acTL', 'fcTL', 'fdAT', 'cICP', 'mDCV', 'cLLI']);
const pngDropped = (type) => PNG_DROP.has(type) || (type.charCodeAt(0) >= 0x61 && !PNG_KEEP.has(type));
const isLetter = (c) => (c >= 0x41 && c <= 0x5a) || (c >= 0x61 && c <= 0x7a);

function stripPng(b) {
  const fail = { bytes: b, changed: false, ok: false, type: 'png', orientation: 0 };
  const parts = [];
  let keepFrom = 0;
  let pos = 8;
  let changed = false;
  let orientation = 0;
  let exifSeen = false;
  let done = false;
  let first = true;
  const flush = (to) => { if (to > keepFrom) parts.push(b.subarray(keepFrom, to)); };
  while (!done) {
    if (pos + 12 > b.length) return fail;
    const len = ((b[pos] << 24) | (b[pos + 1] << 16) | (b[pos + 2] << 8) | b[pos + 3]) >>> 0;
    const end = pos + 12 + len;
    if (end > b.length) return fail;
    if (!isLetter(b[pos + 4]) || !isLetter(b[pos + 5]) || !isLetter(b[pos + 6]) || !isLetter(b[pos + 7])) return fail;
    const type = String.fromCharCode(b[pos + 4], b[pos + 5], b[pos + 6], b[pos + 7]);
    if (first && type !== 'IHDR') return fail;
    first = false;
    if (pngDropped(type)) {
      flush(pos);
      let keep = null;
      if (type === 'eXIf' && !exifSeen) {
        exifSeen = true;
        orientation = tiffOrientation(b, pos + 8, pos + 8 + len);
        if (orientation > 1) keep = pngChunk('eXIf', orientationTiff(orientation));
      }
      if (keep) {
        parts.push(keep);
        if (!sameBytes(keep, b.subarray(pos, end))) changed = true;
      } else {
        changed = true;
      }
      keepFrom = end;
    }
    if (type === 'IEND') done = true;
    pos = end;
  }
  if (pos < b.length) changed = true; // IEND'den sonraki ekler
  if (!changed) return { bytes: b, changed: false, ok: true, type: 'png', orientation };
  flush(pos);
  return { bytes: join(parts), changed: true, ok: true, type: 'png', orientation };
}

// Dosyanin baytlarindan ust bilgiyi ayiklar. input: Uint8Array, Buffer ya da ArrayBuffer.
// Doner: { bytes, changed, ok, type, orientation }
//   bytes: ayiklanmis dosya (degismediyse girdinin kendisi)   changed: bir sey cikarildi mi
//   ok: dosya okunabildi mi (false: JPEG ya da PNG degil, ya da bozuk; baytlar ayni)
//   type: 'jpeg' | 'png' | ''   orientation: Exif yonu (1-8) ya da 0
export function stripMetadata(input) {
  const b = asBytes(input);
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return stripJpeg(b);
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return stripPng(b);
  return { bytes: b, changed: false, ok: false, type: '', orientation: 0 };
}

// Dosya okunabildi ve cikarilacak ust bilgi kalmadi mi? (JPEG ve PNG; oteki turlerde her zaman false)
export function isMetadataFree(input) {
  const r = stripMetadata(input);
  return r.ok && !r.changed;
}

// Tarayicida yuklenecek dosya (File ya da Blob; Blob web standardi, Node'da da var). Yalniz bildirilen turu
// image/jpeg ya da image/png olan ve icerigi o ture uyan dosyaya bakilir.
// Doner: { blob, clean, changed }
//   blob: ayiklanmis yeni dosya (ad ve tur korunur) ya da degismediyse girdinin kendisi
//   clean: dosyada artik konum ve cihaz bilgisi yok (sunucuya "temiz" diye bildirilir; sunucu yeniden dogrular)
export async function stripImageFile(file) {
  const same = { blob: file, clean: false, changed: false };
  const type = file && typeof file.type === 'string' ? file.type : '';
  if (type !== 'image/jpeg' && type !== 'image/png') return same;
  let bytes;
  try { bytes = new Uint8Array(await file.arrayBuffer()); } catch { return same; }
  const r = stripMetadata(bytes);
  if (!r.ok || r.type !== (type === 'image/png' ? 'png' : 'jpeg')) return same;
  if (!r.changed) return { blob: file, clean: true, changed: false };
  const name = typeof file.name === 'string' ? file.name : '';
  const blob = typeof File === 'function' && name
    ? new File([r.bytes], name, { type, lastModified: file.lastModified })
    : new Blob([r.bytes], { type });
  return { blob, clean: true, changed: true };
}
