// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Katman gorunurlugunu geri / ileri alirken gizlilik (v49 X-5).
// Katman gizlenirken icindekilerin delegeye giden hali kisa ozetlerle adima yazilir (adimin katman kaydi: hid { who, marks }). Katman geri
// almayla yeniden aciliyorsa icinde yalniz o gun gorulmus ogeler olabilir: gizliyken eklenen ya da degisen tek oge bile varsa katman
// kaydi 'unseen' ile atlanir (server/undo.js). Ozet gorunurlugu katmandan gelen kayitlar icindir; kendi gorunurlugu olan oge katmanla acilmaz.
import crypto from 'node:crypto';
import { normalizeVisibility } from '../shared/schema.js';
import { paletteIdsOf } from '../shared/visibility.js';
import { stableJson } from './ops-helpers.js';

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const list = (v) => (Array.isArray(v) ? v : []);
const MARK = 8;
// Hicbir girisin okumadigi alanlar: damga, gorunurluk, sira ve masanin savas kaydi. Geri kalan her alani katmani gorenlerden biri okuyabilir:
// tesisin rakamlarini sahibinin delegasyonu, komutanligi ve tarafi o tarafin girisi; gizli gucun sayisi tesisin isgalinden anlasilir. Yeni
// alan kendiliginden ozete girer. Damganin kurali (ops-helpers.js sameForDelegates) baskadir: o, alani goremeyen rakibin kopyasina bakar
const DESK_ONLY = ['updatedAt', 'visibility', 'linked', 'listOrder', 'pending', 'ammo', 'cutOff', 'veterancy', 'battles', 'repairs', 'shaken', 'recovering',
  'intelInherit', 'rowOrder', 'siege', 'payer'];
export function delegateText(x) {
  const out = { ...x };
  for (const k of DESK_ONLY) delete out[k];
  return stableJson(out);
}
// Kaydin baska listeden okunan adlari: birlik turleri ve herkese acik olmayan renk etiketleri (delege onlari yalniz kullanan kayitla gorur)
function namesOf(s) {
  const name = (x) => [x.id, x.name, x.nameEn, x.category];
  const types = new Map(list(s.unitTypes).map((u) => [u.id, name(u)]));
  const tags = new Map(list(s.palette).filter((c) => !c.public).map((c) => [c.id, name(c)]));
  return (x) => stableJson([...list(x.forces).flatMap((r) => [r, ...list(r && r.embarked)]).map((r) => types.get(r && r.typeId)), ...paletteIdsOf(x).map((id) => tags.get(id))].filter(Boolean));
}
const marker = (s) => {
  const names = namesOf(s);
  return (x) => crypto.createHash('sha1').update(delegateText(x) + names(x)).digest('base64').slice(0, MARK);
};
// Yalniz taslak tasiyan ulke kaydi delegeye hic gitmez; gizliyken yayinlandiysa yenidir
const inherits = (x, layerId) => x.layerId === layerId && !x.draftOnly && normalizeVisibility(x.visibility).mode === 'inherit';

// Katmanin icindekiler: { oge kimligi ya da ulke kodu: ozet }
export function layerMarks(s, layerId) {
  const markOf = marker(s);
  const out = {};
  for (const x of list(s.items)) if (inherits(x, layerId)) out[x.id] = markOf(x);
  for (const [code, x] of Object.entries(isObj(s.countries) ? s.countries : {})) if (inherits(x, layerId)) out[code] = markOf(x);
  return out;
}

// Planlanan son halde (fin: server/undo.js finalView) katmanda o gun gorulmemis oge var mi
export function hasUnseen(s, layerId, marks, fin) {
  const markOf = marker(s);
  const fresh = (id, x) => inherits(x, layerId) && marks[id] !== markOf(x);
  return fin.items().some((x) => fresh(x.id, x)) || fin.countries().some(([code, x]) => fresh(code, x));
}

// Birlesen iki adim (server/undo.js record): ikisinde de ayni gorunen kalir
export function joinHid(a, b) {
  if (!a || !b) return a || b;
  return { who: [...new Set([...a.who, ...b.who])], marks: Object.fromEntries(Object.entries(a.marks).filter(([id, m]) => b.marks[id] === m)) };
}

export const validHid = (h) => isObj(h) && Array.isArray(h.who) && h.who.every((x) => typeof x === 'string')
  && isObj(h.marks) && Object.values(h.marks).every((x) => typeof x === 'string');
export const hidBytes = (h) => (h ? 64 + h.who.length * 40 + Object.keys(h.marks).length * 48 : 0);
