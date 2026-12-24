// Zorby Map: kurgusal Model BM kriz haritasi. items:createMany istek sinirlari (SPEC-v16 3.3, kol A3). Zararsiz ortak
// kod; DOM istemez, Node testinde sinanir. Istemci (coklu Cogalt, Kriz Masasinin cok ogeli yapistirmasi) gondermeden
// once sorar: oge sayisi CREATE_MANY_MAX'i ya da istek govdesi (JSON, UTF-8 bayt) 4 MB'i asarsa gonderilmez ve neden
// sayisiyla soylenir. Soket paket tavani varsayilan 25 MB (server/index.js); 4 MB bunun rahatca altinda (U-7).
import { CREATE_MANY_MAX } from './move.js';

export const CREATE_MANY_MAX_BYTES = 4 * 1024 * 1024;

function utf8Length(str) {
  if (typeof TextEncoder === 'function') return new TextEncoder().encode(str).length;
  return unescape(encodeURIComponent(str)).length;
}

// items:createMany istek govdesinin boyu (UTF-8 bayt); serilestirilemezse Infinity
export function createManyBytes(items) {
  try { return utf8Length(JSON.stringify({ items })); } catch { return Infinity; }
}

// Panodaki ogelerin yapistirma istegindeki en buyuk boyu: yapistirirken koordinatlar kayar ve uzar ("35.5" -> "-135.123456")
const stretch = (c) => (Array.isArray(c) ? (typeof c[0] === 'number' ? [-179.123456, -85.123456] : c.map(stretch)) : c);
export function pasteWorstBytes(items) {
  return createManyBytes((Array.isArray(items) ? items : []).map((it) => (it && it.geometry ? { ...it, geometry: { ...it.geometry, coordinates: stretch(it.geometry.coordinates) } } : it)));
}

// MB metni, bir ondalik: Turkcede virgul, Ingilizcede nokta
function mbText(bytes) {
  const v = (Math.ceil((bytes / (1024 * 1024)) * 10) / 10).toFixed(1);
  return { tr: v.replace('.', ','), en: v };
}

// kind: 'duplicate' (coklu Cogalt), 'paste' (yapistirma) ya da 'copy' (kopyala ve kes; bastan sorulur, v49 H-2). Doner: null (gonderilebilir) ya da { tr, en } neden
export function createManyProblem(items, kind = 'duplicate', { maxBytes = CREATE_MANY_MAX_BYTES, max = CREATE_MANY_MAX } = {}) {
  const paste = kind === 'paste';
  const n = Array.isArray(items) ? items.length : 0;
  if (n > max) {
    return paste
      ? { tr: `Bir seferde en fazla ${max} öğe yapıştırılabilir; panoda ${n} öğe var.`, en: `At most ${max} items can be pasted at once; the clipboard has ${n} items.` }
      : { tr: `Bir seferde en fazla ${max} öğe çoğaltılabilir; seçimde ${n} öğe var.`, en: `At most ${max} items can be duplicated at once; the selection has ${n} items.` };
  }
  const bytes = kind === 'copy' ? pasteWorstBytes(items) : createManyBytes(items);
  if (bytes > maxBytes) {
    const mb = mbText(bytes);
    const lim = mbText(maxBytes);
    const limTr = lim.tr.replace(/,0$/, '');
    const limEn = lim.en.replace(/\.0$/, '');
    if (kind === 'copy') {
      return { tr: `Seçim yapıştırılamayacak kadar büyük (${mb.tr} MB; sınır ${limTr} MB), bu yüzden kopyalanmadı ve kesilmedi. Daha az öğe seçin.`,
        en: `The selection is too large to paste (${mb.en} MB; the limit is ${limEn} MB), so nothing was copied or cut. Select fewer items.` };
    }
    return paste
      ? { tr: `Pano tek seferde yapıştırılamayacak kadar büyük (${mb.tr} MB; sınır ${limTr} MB). Daha az öğe kopyalayın.`,
        en: `The clipboard is too large to paste at once (${mb.en} MB; the limit is ${limEn} MB). Copy fewer items.` }
      : { tr: `Seçim tek seferde çoğaltılamayacak kadar büyük (${mb.tr} MB; sınır ${limTr} MB). Daha az öğe seçin.`,
        en: `The selection is too large to duplicate at once (${mb.en} MB; the limit is ${limEn} MB). Select fewer items.` };
  }
  return null;
}
