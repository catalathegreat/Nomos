// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Geri al adimindaki ulke kartinin diskte alan alan saklanmasi
// (SPEC-v46 O2). Bir aylik tarih adimi her karti degistirir ama kartin dortte ucu iki uctada aynidir (kaynak kaydi, refah, capalar); gecmis
// dosyasi 4 MB oldugundan buyuk komitede yeniden acilista tek adim kaliyordu. Dosyaya yalniz degisen alanlar ({ p: yol, b: once, a: sonra })
// ve kartin geri kalaninin ozeti (rest) yazilir. Adim uygulanacagi anda (completeCut) geri kalan, o gunku karttan tamamlanir:
// ozet tutuyorsa adim butun haliyle doner, tutmuyorsa kart bu arada degismistir (doner: true) ve bellekteki adimla ayni kural isler.
import crypto from 'node:crypto';
import { stableJson } from './ops-helpers.js';
import { loanRows, loansTouched } from './undo-gov.js';

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
// Her zaman acikca yazilan alanlar: geri alin kurallari bunlara ayri bakar (server/undo.js delegationFree ve mergeOpens, server/undo-gov.js
// owes, server/undo-fields.js para birimi)
const OPEN = ['delegation', 'secret', 'currency', 'loans', 'updatedAt'];
// v49: adim gizli bolum listesini degistirdiyse o bolumler de acikca yazilir (degismemis olsalar da): arada oteki masa gizliyken yazmis mi bilinsin
const ECON = ['baseIncome', 'baseExpense', 'ledger', 'loans', 'policy'];
export const sectionKeys = (k) => (k === 'econ' ? [k, ...ECON] : [k]);
const shownKeys = (before, after) => {
  const [b, a] = [before, after].map((c) => (Array.isArray(c.secret) ? c.secret : []));
  return [...b.filter((k) => !a.includes(k)), ...a.filter((k) => !b.includes(k))].flatMap(sectionKeys);
};
const TAIL = new Set(['ledger', 'track']); // sonuna satir eklenen listeler: ortak bas tekrar yazilmaz

const hashes = new WeakMap(); // bolum nesnesi -> ozet (adimlar degismeyen bolumu paylasir: server/ops-gov.js putGov)
function hashOf(v) {
  if (!v || typeof v !== 'object') return stableJson(v);
  let h = hashes.get(v);
  if (!h) { h = crypto.createHash('sha1').update(stableJson(v)).digest('base64'); hashes.set(v, h); }
  return h;
}
const same = (a, b) => a === b || hashOf(a) === hashOf(b);

const split = (p) => { const i = p.indexOf('.'); return i < 0 ? [p, ''] : [p.slice(0, i), p.slice(i + 1)]; };

// Kartin kesik disinda kalan kismi: [[yol, deger]]; nested: alt alanlari ayri kesilen bolumler. Yol sirasi sabit
function restOf(card, cuts) {
  const whole = new Map(cuts.filter((c) => !split(c.p)[1]).map((c) => [c.p, c]));
  const inner = new Map();
  for (const c of cuts) { const [k, s] = split(c.p); if (s) inner.set(k, (inner.get(k) || new Set()).add(s)); }
  const out = [];
  for (const k of Object.keys(card)) {
    const c = whole.get(k);
    if (c) { if (c.n) out.push([`${k}#`, Array.isArray(card[k]) ? card[k].slice(0, c.n) : null]); continue; }
    if (inner.has(k) && isObj(card[k])) { for (const s of Object.keys(card[k])) if (!inner.get(k).has(s)) out.push([`${k}.${s}`, card[k][s]]); continue; }
    if (card[k] !== undefined) out.push([k, card[k]]);
  }
  return out.sort((x, y) => (x[0] < y[0] ? -1 : 1));
}
const restHash = (card, cuts) => crypto.createHash('sha1').update(restOf(card, cuts).map(([p, v]) => `${p}:${hashOf(v)}`).join('\n')).digest('base64');

// Iki kartin farki: { cuts: [{ p, b?, a?, n?, h? }], rest, paid? }. paid (SPEC-v50): adimin dokundugu borc kalemlerinin adimdan onceki para
// satirlari (cogunlukla bos ya da bir satir); kalemin sonradan odendigi ya da alinisinin geri alindigi dosyadan donunce de bilinsin
// (server/undo-gov.js loanMoved). rows (v49; kasaya elle para yazan adim): o gunku kasa satirlarinin kisa ozetleri (h).
// Dosyadan donunce hangi satirin adimdan SONRA yazildigi bilinsin: yoksa para arada harcandiysa (kasa adimdan onceki tutarina indiyse)
// geri alma satiri siler ama parayi dusmezdi (server/undo-gov.js mergeCard "since")
const rowMark = (x) => crypto.createHash('sha1').update(stableJson(x)).digest('base64').slice(0, 6);
export function cutPair(before, after, { rows = false } = {}) {
  const cuts = [];
  const add = (p, b, a) => {
    let n = 0;
    if (TAIL.has(p) && Array.isArray(a) && Array.isArray(b)) while (n < b.length && n < a.length && same(b[n], a[n])) n++;
    cuts.push({ p, ...(b === undefined ? {} : { b: n ? b.slice(n) : b }), ...(a === undefined ? {} : { a: n ? a.slice(n) : a }), ...(n ? { n } : {}),
      ...(n && rows && p === 'ledger' ? { h: a.slice(0, n).map(rowMark) } : {}) });
  };
  const shown = shownKeys(before, after);
  for (const k of new Set([...Object.keys(before), ...Object.keys(after), ...shown])) {
    const [b, a] = [before[k], after[k]];
    if (shown.includes(k)) { add(k, b, a); continue; }
    if (OPEN.includes(k)) { if (b !== undefined || a !== undefined) add(k, b, a); continue; }
    if (same(b, a)) continue;
    if (isObj(b) && isObj(a)) { for (const s of new Set([...Object.keys(b), ...Object.keys(a)])) if (!same(b[s], a[s])) add(`${k}.${s}`, b[s], a[s]); } else add(k, b, a);
  }
  const loans = loansTouched(before, after);
  return { cuts, rest: restHash(after, cuts), ...(loans.length ? { paid: loans.flatMap((k) => loanRows(before, k)) } : {}) };
}

// Dosyadan okunan kesigin bicimi tutuyor mu
export function validCut(cut) {
  return isObj(cut) && typeof cut.rest === 'string' && Array.isArray(cut.cuts) && (cut.paid === undefined || (Array.isArray(cut.paid) && cut.paid.every(isObj)))
    && cut.cuts.every((c) => isObj(c) && typeof c.p === 'string' && !!c.p && c.p !== '__proto__' && (c.n === undefined || (Number.isInteger(c.n) && c.n > 0 && TAIL.has(c.p)))
      && (c.h === undefined || (Array.isArray(c.h) && c.h.every((x) => typeof x === 'string'))));
}

// Kesikten kart: base (o gunku kart ya da bos) uzerine bir ucun ('b' ya da 'a') degerleri
export function graft(base, cuts, end) {
  const out = { ...base };
  for (const c of cuts) {
    const [k, s] = split(c.p);
    const has = Object.hasOwn(c, end);
    if (!s) { if (has) out[k] = c.n ? [...(Array.isArray(base[k]) ? base[k] : []).slice(0, c.n), ...c[end]] : c[end]; else delete out[k]; continue; }
    const sec = { ...(isObj(out[k]) ? out[k] : {}) };
    if (has) sec[s] = c[end]; else delete sec[s];
    out[k] = sec;
  }
  return out;
}

// e: { before, after, cut }; now: o gunku kart. Iki ucu tamamlar, kesigi kaldirir. Doner: kartin geri kalani bu arada degismis mi
// Arada degisen listede (tarih adimi geri alindi, oteki masa satir ekledi) ortak bas artik ilk n satir degildir: adimin kendi satirlari
// disinda kalan her sey bas sayilir, yoksa adimin satiri iki kez gorunur ve defterde kalirdi
export function completeCut(e, now) {
  let { cuts } = e.cut;
  const torn = restHash(now, cuts) !== e.cut.rest;
  let base = now;
  if (torn) {
    base = { ...now };
    cuts = cuts.map((c) => {
      if (!c.n || !Array.isArray(now[c.p])) return c;
      let head = now[c.p].slice();
      for (const x of [...(c.a || []), ...(c.b || [])]) { const i = head.findLastIndex((y) => stableJson(y) === stableJson(x)); if (i >= 0) head.splice(i, 1); }
      if (c.h) { const left = c.h.slice(); head = head.filter((x) => { const i = left.indexOf(rowMark(x)); if (i >= 0) left.splice(i, 1); return i >= 0; }); }
      base[c.p] = head;
      return { ...c, n: head.length || undefined };
    });
  }
  e.before = graft(base, cuts, 'b');
  e.after = graft(base, cuts, 'a');
  if (torn && e.cut.paid) e.paid = e.cut.paid; // uygulanirken okunur (server/undo-gov.js mergeCard)
  // eski dosyada bu bolumler yoktur: arada degisip degismedikleri bilinmez
  if (torn && shownKeys(e.before, e.after).some((k) => !cuts.some((c) => c.p === k))) e.blind = true;
  delete e.cut;
  return torn;
}
