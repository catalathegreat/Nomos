// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). v49 D-11: duz metindeki http ve https adresleri dokunulabilir olur.
// Metin HTML diye yorumlanmaz: parcalar metin dugumu ve <a> olarak kurulur. Adresin sonundaki noktalama baglantiya girmez.
import { el } from './ui.js';

// Adres bosluk, tirnak, aci ayrac ve gorunmez (yon degistiren, sifir genislikli) karakterde biter
const URL_RE = /https?:\/\/[^\s<>"'`\u200b-\u200f\u2028-\u202f\u2060-\u206f\ufeff]+/gi;
const TAIL = /[.,;:!?…*_~|\\]$/;
const PAIRS = { ')': '(', ']': '[', '}': '{', '»': '«', '”': '“', '’': '‘' };
const count = (s, c) => s.split(c).length - 1;

function trimTail(s) {
  let end = s.length;
  const closes = {}; // kapanan ayrac -> adreste kalan sayisi
  for (; end; end--) {
    const c = s[end - 1];
    if (PAIRS[c]) {
      closes[c] ??= count(s, c);
      // acilisi adresin icinde olan ayrac adresindir: https://tr.wikipedia.org/wiki/Ankara_(il)
      if (closes[c]-- <= count(s, PAIRS[c])) break;
    } else if (!TAIL.test(c)) break;
  }
  return s.slice(0, end);
}

// [{ text }, { text, href }, ...]: parcalarin metni birlesince girdinin aynisidir
export function linkParts(text) {
  const s = String(text ?? '');
  const out = [];
  let at = 0;
  const plain = (to) => { if (to > at) out.push({ text: s.slice(at, to) }); at = to; };
  for (const m of s.matchAll(URL_RE)) {
    if (m.index > 0 && /[\p{L}\p{N}_]/u.test(s[m.index - 1])) continue;
    const shown = trimTail(m[0]);
    let url = null;
    try { url = new URL(shown); } catch { continue; }
    // kullanici adi tasiyan adres (https://banka.com@baska.yer) okuyani yaniltir: duz yazi kalir
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) continue;
    plain(m.index);
    out.push({ text: shown, href: url.href });
    at = m.index + shown.length;
  }
  plain(s.length);
  return out;
}

export const linkNodes = (text) => linkParts(text).map((p) => (p.href ? el('a.text-link', { href: p.href, target: '_blank', rel: 'noopener noreferrer' }, p.text) : p.text));
