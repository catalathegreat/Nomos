// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Anlasmalar ve kararlar (docs/SPEC-v44.md 2.1), komite geneli:
//   settings.pacts: [{ id, kind, sides: [taraf ya da ulke...], targets?: [...], text?, visibility, at?, end?, over?, free? }]
// sides: taraf (ordu ya da ordusuz giris kimligi) ya da ulke (kod ya da devlet ogesi); yaptirimda uygulayanlar, targets hedefler. at ve end
// oyun tarihidir; over: sona erdigi gun (tarihsiz komitede true). free: imzada "iliskiyi de degistir" kapaliydi, bitince de dokunulmaz.
// Ateskes, baris ve ittifak taraf iliskisini (shared/units.js RELATIONS), yaptirim ve ticaret ulkeler arasi bagi (shared/ties.js) ayni islemde
// degistirir; ne degisecegini sunucu ve pencere ayni islevden okur (shared/pacts-plan.js). Silinen taraf ya da devlet kayitta kalir
// (bulten bagi gibi); geri al getirince ad yeniden yazar. Saf modul: DOM, ag ve disk bilmez.
import { isOwnerValue, isItemOwner } from './admin1.js';
import { bulletinVisibility, pruneBulletinVisibility } from './bulletins.js';

export const PACTS_MAX = 300; // komite basina veri tavani
export const PACT_TEXT_MAX = 500;
const SIDES_MAX = 700; // veri tavani (butun ulkeler ve taraflar sigar)

// rel: iki tarafin yeni iliskisi, undoRel: anlasma bitince iliski; tie: ulkeler arasi bag; min: en az kac taraf; aim: hedef de secilir
const kind = (key, label, labelEn, desc, descEn, more = {}) => Object.freeze({ key, label, labelEn, desc, descEn, rel: '', undoRel: '', tie: '', min: 2, aim: false, ...more });
export const PACT_KINDS = Object.freeze([
  kind('ceasefire', 'Ateşkes', 'Ceasefire', 'Silahlar susar; taraflar yerinde kalır, işgal sürer.', 'The guns fall silent; both sides stay in place and occupations go on.', { rel: 'ceasefire', undoRel: 'hostile' }),
  kind('peace', 'Barış', 'Peace', 'Savaş biter; taraflar artık düşman değildir.', 'The war ends; the sides are no longer hostile.', { rel: 'neutral' }),
  kind('alliance', 'İttifak', 'Alliance', 'Taraflar birbirinin dostu olur.', 'The sides become allies.', { rel: 'ally', undoRel: 'neutral' }),
  kind('sanction', 'Yaptırım', 'Sanctions', 'Uygulayan, hedefin ticaretini kısar.', 'The imposing side cuts the trade of the target.', { tie: 'sanction', min: 1, aim: true }),
  kind('trade', 'Ticaret anlaşması', 'Trade agreement', 'Ülkeler arasındaki ticaret artar.', 'Trade between the countries grows.', { tie: 'trade' }),
  kind('resolution', 'BM kararı', 'UN resolution', 'Karar kayda geçer; haritada bir şeyi değiştirmez.', 'The decision is recorded; it changes nothing on the map.', { min: 0 }),
]);
const BY_KEY = new Map(PACT_KINDS.map((k) => [k.key, k]));
export const pactKind = (key) => BY_KEY.get(key) || null;

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const list = (v) => (Array.isArray(v) ? v.filter(isObj) : []);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ID_RE = /^[a-z]+_[a-z0-9]{6,24}$/;
const isDate = (v) => typeof v === 'string' && DATE_RE.test(v);
const cleanIds = (v) => [...new Set((Array.isArray(v) ? v : []).filter(isOwnerValue))].slice(0, SIDES_MAX);

export function normalizePact(raw) {
  const k = isObj(raw) && typeof raw.id === 'string' && ID_RE.test(raw.id) ? pactKind(raw.kind) : null;
  if (!k) return null;
  const sides = cleanIds(raw.sides);
  const targets = k.aim ? cleanIds(raw.targets).filter((id) => !sides.includes(id)) : [];
  const text = typeof raw.text === 'string' ? raw.text.trim().slice(0, PACT_TEXT_MAX) : '';
  if ((k.aim && !targets.length) || (!sides.length && k.min) || (!sides.length && !text)) return null;
  return {
    id: raw.id, kind: k.key, sides, ...(targets.length ? { targets } : {}), ...(text ? { text } : {}), visibility: bulletinVisibility(raw.visibility),
    ...(isDate(raw.at) ? { at: raw.at } : {}), ...(isDate(raw.end) ? { end: raw.end } : {}),
    ...(raw.over === true || isDate(raw.over) ? { over: raw.over } : {}), ...(raw.free === true ? { free: true } : {}),
  };
}
// Ayardan okunan liste: gecersiz ve kimligi yinelenen satir duser. Bossa null (ayar yazilmaz)
export function normalizePacts(raw) {
  const out = new Map();
  for (const r of Array.isArray(raw) ? raw : []) {
    const p = normalizePact(r);
    if (p && !out.has(p.id) && out.size < PACTS_MAX) out.set(p.id, p);
  }
  return out.size ? [...out.values()] : null;
}
export const pactsOf = (state) => { const st = (state && state.session && state.session.settings) || (state && state.settings); return isObj(st) && Array.isArray(st.pacts) ? st.pacts : []; };

// Silinen giris ve kabineler gorunurlukten cikar. Degismediyse ayni liste
export function prunePacts(pacts, profileIds, groupIds) {
  if (!Array.isArray(pacts)) return pacts;
  const out = pacts.map((p) => pruneBulletinVisibility(p, profileIds, groupIds));
  return out.every((p, i) => p === pacts[i]) ? pacts : out;
}

// ---------------------------------------------------------------- taraf mi, ulke mi

// Ordunun adi tektir. Kendi girisinin Turkce adiyla birebir ayniysa girisin Ingilizce adi onun da karsiligidir (party.js partyCards ile ayni
// kural); masanin elle yazdigi baska ad cevrilmez (v49 D-7)
function twinNameEn(f, find) {
  const name = String(f.name || '').trim();
  const ids = name && isObj(f.parties) && Array.isArray(f.parties.profiles) ? f.parties.profiles : [];
  for (const id of ids) {
    const p = find('profiles', id);
    if (p && p.role !== 'admin' && String(p.displayName || '').trim() === name && p.displayNameEn) return p.displayNameEn;
  }
  return '';
}

// Ordu ya da ordusuz giris: { name, nameEn, color, faction } ; ulke: { owner } ; artik yoksa null
export function sideOf(state, id, find = (key) => list(state && state[key]).find((x) => x.id === id)) {
  if (!isItemOwner(id)) return { owner: id };
  const f = find('factions', id);
  if (f) return { name: f.name || '', nameEn: f.nameEn || twinNameEn(f, find) || f.name || '', color: f.color || '', faction: id };
  const p = find('profiles', id);
  if (p && p.role !== 'admin') { const name = p.displayName || p.displayNameEn || ''; return { name, nameEn: p.displayNameEn || name, color: p.color || '', profile: id }; }
  const it = find('items', id);
  return it && it.type === 'polygon' && it.kind === 'state' ? { owner: id } : null;
}
// Ayni durumda cok kez sorulacaksa: dizinler ve sonuclar bir kez kurulur. Sunucu her islemde her izleyici icin butun anlasmalari suzer;
// ogeler her taraf icin bastan aransaydi devletler arasi 40 anlasma 100 delegede bir tasimayi iki saniyeye cikarirdi
export function sideLookup(state) {
  const maps = {};
  const memo = new Map();
  const find = (key, id) => (maps[key] ||= new Map(list(state && state[key]).map((x) => [x.id, x]))).get(id);
  return (id) => { if (!memo.has(id)) memo.set(id, sideOf(state, id, find)); return memo.get(id); };
}

// Anlasmanin devlet olan taraflari; silinmis devlet de sayilir (kimligi ordu ya da giris kimligi degil)
export const stateSides = (state, p, lookup = (id) => sideOf(state, id)) => [...p.sides, ...(p.targets || [])].filter((id) => {
  if (!isItemOwner(id)) return false;
  const s = lookup(id);
  return s ? !!s.owner : !/^[fp]_/.test(id);
});

// ---------------------------------------------------------------- izleyici

// Izleyicinin gorebildigi anlasmalar ya da null. Gorunurluk bulten gibidir; goremedigi ya da silinmis bir devlet taraf ise kayit hic gitmez (gizli
// devlet silinince adi ve metni acilmasin). Taraflarin
// kimligi, gorunurluk ve "iliskiyi degistir" secimi gitmez: taraf ada cevrilir ({ n, e }; silinmisse ad bos), ulke kimligi kalir.
// lookup: sideLookup(state); ayni anlik goruntunun butun izleyicileri paylasir
export function pactsForViewer(state, pacts, canSee, canSeeItem, lookup = sideLookup(state)) {
  const side = (id) => {
    const s = lookup(id);
    return s && s.owner ? s.owner : { n: s ? s.name : '', e: s ? s.nameEn : '' };
  };
  const out = [];
  for (const p of Array.isArray(pacts) ? pacts : []) {
    if (!isObj(p) || !canSee(p)) continue;
    if (stateSides(state, p, lookup).some((id) => !canSeeItem(id))) continue;
    const { visibility: _v, free: _f, ...rest } = p; // eslint-disable-line no-unused-vars
    out.push({ ...rest, sides: p.sides.map(side), ...(p.targets ? { targets: p.targets.map(side) } : {}) });
  }
  return out.length ? out : null;
}
