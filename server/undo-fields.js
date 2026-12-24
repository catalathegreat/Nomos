// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Geri al / ileri al: kayit bu arada baska masada degistiyse adimin
// YALNIZ kendi alanlari doner (docs/denetim/v49-2026-12-19/kol-k2.md). Eskiden kaydin herhangi bir alani degisince adim butunuyle
// reddediliyordu: tarafin adi degistikten sonra oteki masa esir alinca ad geri alinamiyordu.
// Kural: adimin degistirdigi her bolme (tek alan ya da birlikte anlam tasiyan alanlar) bugun adimin biraktigi haldeyse eski degeri
// yazilir, kaydin gerisi bugunku haliyle kalir. Bir bolme bile arada degistiyse hicbir sey yazilmaz (null: cakisma); sayidan fark alinmaz,
// boylece asker ve para cogalmaz. Yazan, sonucu gizlilik kuralindan ayrica gecirir (server/undo.js).
import { sameJson } from './ops-helpers.js';

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

// Sunucunun kendi yazdigi damga: catisma saymaz, bugunku kalir
const STAMPS = new Set(['updatedAt', 'replay']);
// Renk tek bolmedir: etiketten gelen renk etiketinden ayrilmaz
const PAINT = ['paletteId', 'color', 'color2', 'pattern', 'fg', 'border'];
// Alt alanlari tek tek donebilen nesneler. Otekiler (gorunurluk, sekil, ekonomi kaydi, birlik listesi...) butun doner
const DEEP = { items: ['style', 'icon'], countries: ['style'], unitTypes: ['scores', 'targets'] };
// Birlikte anlam tasiyan alanlar: biri degistiyse otekiler de adimin biraktigi gibi olmali
const GROUPS = {
  items: [
    ['title', 'titleEn', 'cover'], // SPEC-v48 A2: ad iki dilde; cover o adin delegeye giden hali
    ['forces', 'repairs', 'recovering'], // ayni askerler
    ['cutOff', 'siege'],
    ['forcesHidden', 'forcesFor'],
    ['visibility', 'intel', 'intelNotes', 'intelNotesFor', 'intelInherit'],
    ['type', 'kind', 'geometry', 'radiusKm'],
  ],
  countries: [['name', 'nameEn'], ['geometry', 'hidden', 'owner', 'pending']], // toprak
  layers: [['name', 'nameEn']],
  palette: [['name', 'nameEn', 'description', 'descriptionEn', 'public']], // lejantin delegeye giden metni acilisiyla birlikte
  unitTypes: [['name', 'nameEn', 'catalogId'], ['category', 'airWingMax']],
  factions: [],
};
const GROUP_OF = Object.fromEntries(Object.entries(GROUPS).map(([coll, list]) => [coll, new Map(list.flatMap((g) => g.map((k) => [k, g[0]])))]));

// Kaydin bolmeleri: ad -> [[yol, deger]]
function cellsOf(coll, x, tied) {
  const out = new Map();
  const put = (name, path, v) => { if (v === undefined) return; if (!out.has(name)) out.set(name, []); out.get(name).push([path, v]); };
  const leaves = (v, path) => { // ulke karti: her yaprak kendi basina; liste tek deger
    if (!isObj(v)) { put(path.join('\n'), path, v); return; }
    for (const k of Object.keys(v)) leaves(v[k], [...path, k]);
  };
  for (const k of Object.keys(x)) {
    if (STAMPS.has(k)) continue;
    if (coll === 'govs') leaves(x[k], [k]);
    else if ((DEEP[coll] || []).includes(k) && isObj(x[k])) for (const s of Object.keys(x[k])) put(PAINT.includes(s) ? `${k}\npaint` : `${k}\n${s}`, [k, s], x[k][s]);
    else put(tied && k === 'factionId' ? 'title' : GROUP_OF[coll].get(k) || k, [k], x[k]);
  }
  return out;
}
const textOf = (cell) => Object.fromEntries((cell || []).map(([p, v]) => [p.join('\n'), v]));
const sameCell = (a, b) => sameJson(textOf(a), textOf(b));

function write(o, path, there, v) {
  const [k, ...rest] = path;
  const out = { ...(isObj(o) ? o : {}) };
  if (rest.length) {
    const inner = write(out[k], rest, there, v);
    if (there || Object.keys(inner).length) out[k] = inner; else delete out[k];
  } else if (there) out[k] = v; else delete out[k];
  return out;
}

// Ulke kartinin parayla ilgili bolumleri: arada para birimi degistiyse eski tutar geri yazilmaz
const MONEY = new Set(['currency', 'econ', 'baseIncome', 'baseExpense', 'loans', 'ledger', 'model', 'shocks', 'land', 'policy']);
// Egilim oku ve gecmis cizgi: arada degistiyse bugunku kalir, adimi dusurmez
const SOFT = new Set(['prev', 'track']);

// Delegenin hic okumadigi alanlar: yalniz bunlari geri yazan adim kimseye bir sey acmaz (sira ve kilit Kriz Masasinindir)
const QUIET = { layers: new Set(['order', 'locked']), items: new Set(['listOrder', 'rowOrder', 'payer']) };
export const quietMerge = (coll, from, to) => !!QUIET[coll] && [...new Set([...Object.keys(from), ...Object.keys(to)])]
  .every((k) => STAMPS.has(k) || QUIET[coll].has(k) || sameJson(from[k], to[k]));

// now: bugunku kayit, from: adimin biraktigi, to: adimin geri yazacagi. Doner: yeni kayit ya da null (cakisma)
export function fieldMerge(coll, now, from, to) {
  if (![now, from, to].every(isObj) || !(coll === 'govs' || GROUP_OF[coll])) return null;
  // Yalniz taslak tasiyan ulke kaydi (SPEC-v29): hangi alanin ulkeye ait oldugu taslakla birlikte anlam kazanir
  if ([now, from, to].some((x) => x.draftOnly) && !(now.draftOnly && from.draftOnly && to.draftOnly)) return null;
  const tied = coll === 'items' && [now, from, to].some((x) => x.cover);
  const [cur, a, b] = [now, from, to].map((x) => cellsOf(coll, x, tied));
  const touched = [...new Set([...a.keys(), ...b.keys()])].filter((k) => !sameCell(a.get(k), b.get(k)));
  // Adim bu kayitta hicbir sey degistirmemis: kayit oldugu gibi. Yalniz kimlik tasiyan kayit yer tutucudur (server/undo.js serializeStep stand)
  if (!touched.length) return Object.keys(from).length > 1 ? now : null;
  if (coll === 'govs' && now.currency !== from.currency && touched.some((k) => MONEY.has(k.split('\n')[0]))) return null;
  let out = now;
  for (const k of touched) {
    if (!sameCell(cur.get(k), a.get(k))) {
      if (coll === 'govs' && SOFT.has(k.split('\n')[0])) continue;
      return null;
    }
    for (const [p] of a.get(k) || []) out = write(out, p, false);
    for (const [p, v] of b.get(k) || []) out = write(out, p, true, v);
  }
  return out;
}

// Kayittan okunan ikon adiminda (server/undo-pack.js) yalniz degisen yollar durur; adimin bolmelerinin ozeti bu alanlardan cikar
export function cellKeys(coll, x, keys) {
  const tied = coll === 'items' && !!x.cover;
  const name = (k) => (tied && k === 'factionId' ? 'title' : GROUP_OF[coll].get(k) || k);
  const want = new Set(keys.map(name));
  return [...new Set([...Object.keys(x), ...keys])].filter((k) => want.has(name(k))).sort();
}

// Ayni soru bolme bolme (v50): degisen yollarin (paths) bolmelerindeki alanlar. Yalniz rengi degisen adimi arada oynayan kalinlik durdurmaz
export function cellText(coll, x, paths) {
  const tied = coll === 'items' && !!x.cover;
  const want = new Set(paths.map(([k, sub]) => ((DEEP[coll] || []).includes(k) ? `${k}\n${sub === undefined ? '' : PAINT.includes(sub) ? 'paint' : sub}`
    : tied && k === 'factionId' ? 'title' : GROUP_OF[coll].get(k) || k)));
  const tops = new Set([...want].map((name) => name.split('\n')[0]));
  const part = Object.fromEntries(Object.entries(x).filter(([k]) => tops.has(k) || tops.has(GROUP_OF[coll].get(k)) || (tied && k === 'factionId'))); // oteki alanlara bakilmaz
  const out = [...cellsOf(coll, part, tied)].filter(([name]) => want.has(name) || want.has(`${name.split('\n')[0]}\n`));
  return Object.fromEntries(out.flatMap(([, list]) => list.map(([p, v]) => [p.join('\n'), v])));
}

// Iki masanin ayri ayri degistirdigi kucuk ayar nesnesi (saat ve hava): ayni kural, alan alan
export function settingMerge(now, from, to) {
  if (![now, from, to].every(isObj)) return null;
  const keys = [...new Set([...Object.keys(from), ...Object.keys(to)])].filter((k) => !sameJson(from[k], to[k]));
  if (!keys.length || keys.some((k) => !sameJson(now[k], from[k]))) return null;
  return { ...now, ...Object.fromEntries(keys.map((k) => [k, to[k]])) };
}
