// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Cok ikona dokunan geri al adiminin diskteki hali (docs/SPEC-v47.md D5).
// Tarih ilerleyince ya da iki bin birlik birden tasininca her ikon butun haliyle yaziliyordu (2-3 MB); gecmis dosyasi 4 MB'ta doluyordu. Artik
// yalniz degisen alanlar yazilir, ayni alanlari degisen ikonlar tek tabloda durur (sutunda herkes ayniysa deger bir kez). Tamamlama kurali
// ulke kartininkiyle aynidir (server/undo-cut.js): geri kalan, adim uygulanacagi an o gunku ikondan alinir; ozeti tutmuyorsa ikon arada
// degismistir ve adim onu atlar.
import crypto from 'node:crypto';
import { stableJson } from './ops-helpers.js';
import { cellKeys, cellText } from './undo-fields.js';

export const PACK_MIN = 20; // daha kucuk adim eski bicimde kalir (eski surum de okur)
export const PACK_COLL = '#items'; // eski surum tabloyu tanimaz: gecmisi bos sayar, yarim adim uygulamaz
const NAMED = ['title', 'titleEn', 'updatedAt']; // hep yazilir: atlanan ikonun adi soylenir; damga baska islemle de oynar
// Degismese de yazilir, ozete girmez (v50): tarafin rengi arada ikonu ve cizimi boyar, adim o gunku rengi ve tarafi bilmeli (undo-tone.js)
const INKS = [['type'], ['factionId'], ...['icon', 'style'].flatMap((k) => ['color', 'border', 'paletteId'].map((c) => [k, c]))];
const DEEP = 4; // ic ice en cok bu kadar (siege.days, forces.0.count)

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k) && o[k] !== undefined;
const rows = (v) => Array.isArray(v) && v.length > 0 && v.length <= 20 && v.every(isObj);

function diff(b, a, p, out) {
  for (const k of rows(b) ? b.keys() : new Set([...Object.keys(b), ...Object.keys(a)])) {
    const [x, y] = [b[k], a[k]];
    const at = [...p, k];
    if (!p.length && NAMED.includes(k)) { if (x !== undefined || y !== undefined) out.push(cell(at, x, y)); continue; }
    if (x === y || (x !== undefined && y !== undefined && stableJson(x) === stableJson(y))) continue;
    if (at.length < DEEP && ((isObj(x) && isObj(y)) || (rows(x) && rows(y) && x.length === y.length))) diff(x, y, at, out);
    else out.push(cell(at, x, y));
  }
  return out;
}
const inkOf = (it, p) => p.reduce((o, k) => (isObj(o) ? o[k] : undefined), it);
// Adimin boyamadigi renk alanlari da satira girer
function withInks(b, a, cuts) {
  for (const p of INKS) {
    if (cuts.some((c) => c.p.every((k, i) => k === p[i]))) continue;
    const [x, y] = [inkOf(b, p), inkOf(a, p)];
    if (x !== undefined || y !== undefined) cuts.push(cell(p, x, y));
  }
  return cuts;
}
const cell = (p, b, a) => ({ p, ...(b === undefined ? {} : { b }), ...(a === undefined ? {} : { a }) });

// Yollardaki degerleri koyar ya da kaldirir; yol uzerindeki nesneler bir kez kopyalanir. list: [[yol, var mi, deger]]
function put(o, list, depth = 0) {
  const out = Array.isArray(o) ? o.slice() : { ...(isObj(o) ? o : {}) };
  const deep = new Map();
  for (const x of list) {
    const k = x[0][depth];
    if (x[0].length > depth + 1) { if (deep.has(k)) deep.get(k).push(x); else deep.set(k, [x]); } else if (x[1]) out[k] = x[2]; else delete out[k];
  }
  for (const [k, sub] of deep) out[k] = put(out[k], sub, depth + 1);
  return out;
}
// Adimin dokunmadigi kismin ozeti. loose: baska islemlerin de yazdigi, catisma sayilmayan alanlar (server/undo.js freeFields)
function restHash(it, cuts, loose) {
  return digest(put(it, [...loose.map((k) => [[k], false]), ...cuts.map((c) => [c.p, false])]));
}

export function cutItem(before, after, loose) {
  const cuts = withInks(before, after, diff(before, after, [], []));
  return { cuts, rest: restHash(after, cuts, loose), own: ownHash(after, cuts) };
}
// Adimin degistirdigi alanlarin (ve birlikte anlam tasiyanlarin) butun halinin ozeti. Ikonun gerisi arada degisse de bu tutuyorsa adim
// kendi alanlarini geri yazabilir (server/undo-fields.js). Eski kayitta yoktur: o adim eskisi gibi atlanir. Renk ozete girmez, satirda durur
const INK_NAMES = new Set(INKS.map((p) => p.join('\n')));
const ownHash = (it, cuts) => digest(Object.fromEntries(Object.entries(cellText('items', it, moved(cuts).map((c) => c.p))).filter(([k]) => !INK_NAMES.has(k))));
function oldHash(it, cuts) { // v50 oncesi satir
  const keys = [...new Set(moved(cuts).map((c) => c.p[0]))];
  return digest(Object.fromEntries(cellKeys('items', it, keys).filter((k) => k !== 'updatedAt').map((k) => [k, it[k]])));
}
const moved = (cuts) => cuts.filter((c) => c.b !== c.a && stableJson(c.b) !== stableJson(c.a));
const digest = (o) => crypto.createHash('sha1').update(stableJson(o)).digest('base64').slice(0, 12);
// e: { before, after, cut }; now: o gunku ikon; undoing: geri alma mi (bugun beklenen uc 'after'). Iki ucu tamamlar.
// Doner: '' ikonun geri kalani ayni; 'rest' geri kalan degismis, adimin kendi alanlari duruyor; 'own' onlar da degismis (ya da bilinmiyor)
export function completeItem(e, now, loose, undoing = true) {
  const { cuts, rest, own } = e.cut;
  let torn = '';
  if (restHash(now, cuts, loose) !== rest) {
    // ozet sonraki halin ozetidir: ileri almada bugunku ikonun uzerine sonraki degerler konup bakilir
    const at = undoing ? now : put(now, cuts.map((c) => [c.p, has(c, 'a'), c.a]));
    torn = own && (ownHash(at, cuts) === own || oldHash(at, cuts) === own) ? 'rest' : 'own';
  }
  for (const [end, key] of [['b', 'before'], ['a', 'after']]) e[key] = put(now, cuts.map((c) => [c.p, has(c, end), c[end]]));
  delete e.cut;
  return torn;
}

const column = (list) => { const s = JSON.stringify(list[0]); return list.every((v) => JSON.stringify(v) === s) ? { k: list[0] } : { v: list }; };
const read = (c, i) => (Array.isArray(c.v) ? c.v[i] : c.k);

// list: [{ at, id, cut, seeB?, seeA?, index? }] -> ayni yollari degisen ikonlarin tablolari. at: adimdaki sira
export function packRows(list) {
  const groups = new Map();
  for (const r of list) {
    const key = JSON.stringify([r.cut.cuts.map((c) => [c.p, has(c, 'b'), has(c, 'a')]), r.seeB === undefined, r.seeA === undefined, r.index === undefined]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  return [...groups.values()].map((g) => ({
    coll: PACK_COLL,
    ids: g.map((r) => r.id),
    at: g.every((r, i) => r.at === g[0].at + i) ? { k: g[0].at } : { v: g.map((r) => r.at) },
    rest: g.map((r) => r.cut.rest),
    ...(g.every((r) => r.cut.own) ? { own: g.map((r) => r.cut.own) } : {}),
    cols: g[0].cut.cuts.map((c, i) => {
      const [b, a] = ['b', 'a'].map((end) => (has(c, end) ? column(g.map((r) => r.cut.cuts[i][end])) : undefined));
      return { p: c.p, b, ...(b && a && JSON.stringify(a) === JSON.stringify(b) ? { same: true } : { a }) };
    }),
    ...Object.fromEntries(['seeB', 'seeA', 'index'].filter((k) => g[0][k] !== undefined).map((k) => [k, column(g.map((r) => r[k]))])),
  }));
}
// Tablodan satirlar; bicim tutmuyorsa null
export function unpackRows(t) {
  const n = Array.isArray(t.ids) ? t.ids.length : 0;
  const col = (c) => isObj(c) && (Array.isArray(c.v) ? c.v.length === n : 'k' in c);
  if (!n || !t.ids.every((x) => typeof x === 'string' && x) || !col(t.at) || !Array.isArray(t.rest) || t.rest.length !== n || !t.rest.every((x) => typeof x === 'string')) return null;
  if (!Array.isArray(t.cols) || !t.cols.every((c) => isObj(c) && Array.isArray(c.p) && c.p.length > 0 && c.p.length <= DEEP
    && c.p.every((k) => (typeof k === 'string' && k && k !== '__proto__') || (Number.isInteger(k) && k >= 0 && k < 20))
    && [c.b, c.a].every((x) => x === undefined || col(x)))) return null;
  if (t.own !== undefined && !(Array.isArray(t.own) && t.own.length === n && t.own.every((x) => typeof x === 'string'))) return null;
  if (!['seeB', 'seeA', 'index'].every((k) => t[k] === undefined || col(t[k]))) return null;
  return t.ids.map((id, i) => {
    const cuts = t.cols.map((c) => cell(c.p, c.b && read(c.b, i), c.same ? read(c.b, i) : c.a && read(c.a, i)));
    const end = (k) => ({ id, ...Object.fromEntries(cuts.filter((c) => c.p.length === 1 && NAMED.includes(c.p[0]) && has(c, k)).map((c) => [c.p[0], c[k]])) });
    return { at: Array.isArray(t.at.v) ? t.at.v[i] : t.at.k + i, coll: 'items', id, before: end('b'), after: end('a'), cut: { cuts, rest: t.rest[i], ...(t.own ? { own: t.own[i] } : {}) },
      ...Object.fromEntries(['seeB', 'seeA', 'index'].filter((k) => t[k] !== undefined).map((k) => [k, read(t[k], i)])) };
  });
}
