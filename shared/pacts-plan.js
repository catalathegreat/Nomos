// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Anlasmanin etkisi (docs/SPEC-v44.md 2.1): imzalaninca ve sona
// erince hangi taraf iliskisi ve hangi ulkeler arasi bag degisir, ilgili girisler kimler. Sunucu (server/ops-pacts.js) ile Kriz Masasinin
// penceresi ayni islevi okur. Saf modul; Savas ve Ulke durumu ekranlarinin kurallariyla ayni (shared/units.js, shared/ties.js).
import { relationOf } from './units.js';
import { offMap } from './gov.js';
import { partyCountryIndex } from './party-country.js';
import { tieKey } from './ties.js';
import { pactKind, pactsOf, sideOf } from './pacts.js';

export const partyIndex = partyCountryIndex;
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const list = (v) => (Array.isArray(v) ? v.filter(isObj) : []);

// Tarafin ordulari ve ulkesi. index: partyCountryIndex(state)
function armiesOf(state, index, id) {
  const s = sideOf(state, id);
  if (!s) return [];
  return s.faction ? [s.faction] : s.owner ? index.partiesOf(s.owner) : [];
}
function countryOf(state, index, id) {
  const s = sideOf(state, id);
  if (!s) return '';
  if (s.owner) return s.owner;
  if (s.faction) return index.of(s.faction).owner;
  const own = Object.entries(isObj(state.govs) ? state.govs : {}).filter(([, c]) => isObj(c) && isObj(c.delegation) && (c.delegation.profiles || []).includes(s.profile));
  return own.length === 1 ? own[0][0] : '';
}
// Anlasmanin ilgili girisleri: taraflarin girisleri ve ulkelerin delegasyonu ile ordularinin girisleri (gorunurlugun hazir secimi)
export function pactProfiles(state, pact, index = partyCountryIndex(state)) {
  const live = new Map(list(state && state.profiles).filter((p) => p.role !== 'admin').map((p) => [p.id, p]));
  const out = new Set();
  const add = (d) => { // d: { profiles, groups }
    if (!isObj(d)) return;
    for (const p of live.values()) if ((d.profiles || []).includes(p.id) || (p.groupIds || []).some((g) => (d.groups || []).includes(g))) out.add(p.id);
  };
  for (const id of [...pact.sides, ...(pact.targets || [])]) {
    const s = sideOf(state, id);
    if (s && s.profile) out.add(s.profile);
    if (s && s.owner && isObj(state.govs) && isObj(state.govs[s.owner])) add(state.govs[s.owner].delegation);
    for (const f of armiesOf(state, index, id)) add(list(state.factions).find((x) => x.id === f).parties);
  }
  return [...out];
}

// ---------------------------------------------------------------- etki

const pairs = (xs) => xs.flatMap((a, i) => xs.slice(i + 1).map((b) => [a, b]));
const tiesNow = (state) => { const st = (state.session && state.session.settings) || state.settings; return isObj(st) && Array.isArray(st.ties) ? st.ties : []; };
const tieOf = (type, a, b) => (type === 'trade' && b < a ? { kind: type, a: b, b: a } : { kind: type, a, b });
const uniq = (xs, keyOf) => [...new Map(xs.map((x) => [keyOf(x), x])).values()];
const relKey = (x) => (x.a < x.b ? `${x.a}|${x.b}` : `${x.b}|${x.a}`);

// Anlasmanin kapsadigi ordu ciftleri ve ulke baglari (bugunku halden bagimsiz). nowhere: ulkesi olmayan (baga giremeyen) taraflar
function covered(state, p, index) {
  const k = pactKind(p.kind);
  const rel = k.rel ? uniq(pairs(p.sides.map((id) => armiesOf(state, index, id))).flatMap(([x, y]) => x.flatMap((a) => y.filter((b) => b !== a).map((b) => ({ a, b })))), relKey) : [];
  const nowhere = [];
  const owners = (ids) => [...new Set(ids.map((id) => { const o = countryOf(state, index, id); if (!o) nowhere.push(id); return o; }).filter((o) => o && !offMap(state, o)))];
  let ties = [];
  if (k.tie) {
    const from = owners(p.sides);
    const to = k.aim ? owners(p.targets || []) : [];
    ties = (k.aim ? from.flatMap((a) => to.filter((b) => b !== a).map((b) => [a, b])) : pairs(from)).map(([a, b]) => tieOf(k.tie, a, b));
  }
  return { rel, ties: uniq(ties, tieKey), nowhere };
}

// Imzalaninca ne degisir: { relations: [{ a, b, from, relation }], ties: [{ kind, a, b }] (eklenecek), nowhere }. Var olan bag ve iliski sayilmaz;
// ateskes ve baris dost olan iki tarafi bozmaz
export function pactEffects(state, p, index = partyCountryIndex(state)) {
  const k = pactKind(p.kind);
  const c = covered(state, p, index);
  const has = new Set(tiesNow(state).map(tieKey));
  return {
    relations: c.rel.map((x) => ({ ...x, from: relationOf(state.relations, x.a, x.b), relation: k.rel })).filter((x) => x.from !== k.rel && !(x.from === 'ally' && k.rel !== 'ally')),
    ties: c.ties.filter((x) => !has.has(tieKey(x))),
    nowhere: c.nowhere,
  };
}
// Sona erince ne degisir: ateskes biter (Dusman), ittifak biter (Tarafsiz), yaptirim ve ticaret bagi kalkar. Yalniz bugun hala anlasmanin
// kurdugu halde olanlar; suren baska bir anlasmanin da kapsadigi iliski ve bag kalir. ties: kaldirilacak
export function pactEndEffects(state, p, index = partyCountryIndex(state)) {
  const k = pactKind(p.kind);
  const none = { relations: [], ties: [] };
  if (p.free || p.over || (!k.undoRel && !k.tie)) return none;
  const c = covered(state, p, index);
  const others = pactsOf(state).filter((x) => x.id !== p.id && x.kind === p.kind && !x.over && !x.free).map((x) => covered(state, x, index));
  const keep = new Set(others.flatMap((x) => [...x.rel.map(relKey), ...x.ties.map(tieKey)]));
  const has = new Set(tiesNow(state).map(tieKey));
  return {
    relations: k.undoRel ? c.rel.filter((x) => !keep.has(relKey(x)) && relationOf(state.relations, x.a, x.b) === k.rel).map((x) => ({ ...x, from: k.rel, relation: k.undoRel })) : [],
    ties: c.ties.filter((x) => has.has(tieKey(x)) && !keep.has(tieKey(x))),
  };
}
