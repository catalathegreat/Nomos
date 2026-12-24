// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Ulkeyi kim oynuyor (docs/SPEC-v42.md 2.3, 2.4). Saf modul: sunucu
// (server/ops-gov-setup.js) ve Kriz Masasinin ekrani ayni islevi kullanir. Yeni bir kayit yok: oynayan taraf, girisleri ulkenin
// delegasyonunda (card.delegation) olan taraftir; girisi olmayan tarafta elle secilen ulke (faction.country).
//   taraf: { id (ordu ya da ordusuz giris kimligi), name, nameEn, color, faction | null, members: [giris kimligi] }
import { isAdmin, inParties } from './visibility.js';
import { foldName, partyCountryIndex, NO_COUNTRY } from './party-country.js';

export { commonNames } from './common-names.js';

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const list = (v) => (Array.isArray(v) ? v.filter(isObj) : []);
const cardOf = (state, owner) => (isObj(state && state.govs) && Object.hasOwn(state.govs, owner) && isObj(state.govs[owner]) ? state.govs[owner] : null);

// Masanin taraflari: ordular (sirasiyla), sonra hicbir orduya bagli olmayan girisler
export function partiesOf(state) {
  const people = list(state && state.profiles).filter((p) => !isAdmin(p));
  const used = new Set();
  const out = list(state && state.factions).map((f, i) => [f, i]).sort(([a, i], [b, j]) => ((a.order || 0) - (b.order || 0)) || i - j).map(([f]) => {
    const members = people.filter((p) => inParties(f.parties, p)).map((p) => p.id);
    for (const id of members) used.add(id);
    return { id: f.id, name: f.name || '', nameEn: f.name || '', color: f.color || '', faction: f, members };
  });
  for (const p of people) {
    if (used.has(p.id)) continue;
    const name = p.displayName || p.displayNameEn || p.username || '';
    out.push({ id: p.id, name, nameEn: p.displayNameEn || name, color: p.color || '', faction: null, members: [p.id], ...(p.role === 'observer' ? { observer: true } : {}) });
  }
  return out;
}

// Geri al ve ileri al (server/undo.js). plays: [{ id, members }] adimin kaydedildigi anda girisleri delegasyonda olan taraflar; from, to:
// adimin iki ucundaki, now: bugunku, out: yazilacak giris listesi. Donen tarafin bugunku girisleri girer (baska tarafa gecen giris geri
// gelmez), giden tarafin arada eklenen girisi de cikar. Silinmis tarafta kayit anindaki girisler.
export function livePlayers(state, { now, from, to, out, plays }) {
  const parties = new Map(partiesOf(state).filter((x) => x.faction).map((x) => [x.id, x.members]));
  const inside = (x, at) => x.members.every((id) => at.includes(id));
  const liveOf = (x) => parties.get(x.id) || x.members;
  const back = plays.filter((x) => inside(x, to) && !inside(x, from));
  const gone = new Set(plays.filter((x) => inside(x, from) && !inside(x, to)).flatMap((x) => [...x.members, ...liveOf(x)]));
  const left = new Set(back.flatMap((x) => x.members.filter((id) => !liveOf(x).includes(id))));
  const stays = (id) => (gone.has(id) ? to.includes(id) && !left.has(id) : !left.has(id) || now.includes(id));
  const ids = [...out.filter(stays), ...back.flatMap(liveOf)];
  return [...new Set(ids)];
}
// Adimin kaydedildigi anda (ids) ulkeyi oynayan taraflar bugun de ayni mi (oteki masa arada baska taraf secmemis)
export function samePlayers(state, owner, ids, plays) {
  const was = plays.filter((x) => x.members.every((m) => ids.includes(m))).map((x) => x.id);
  const now = playersOf(state, owner).filter((x) => x.faction && x.members.length).map((x) => x.id);
  return was.every((id) => now.includes(id) || !partiesOf(state).some((x) => x.id === id && x.members.length)) && now.every((id) => was.includes(id));
}

// Delegasyon bos mu (silinmis girise isaret eden kimlik sayilmaz)
const emptyDelegation = (state, d) => !isObj(d) || (!(d.groups || []).length && !list(state.profiles).some((p) => !isAdmin(p) && (d.profiles || []).includes(p.id)));

// Taraf bu ulkeyi oynuyor mu: butun girisleri delegasyonda; girisi yoksa elle bu ulkeye bagli ve delegasyon bos
export function playsCountry(state, party, owner) {
  const card = cardOf(state, owner);
  if (!card) return false;
  if (party.members.length) {
    const ids = new Set(party.members);
    return list(state.profiles).filter((p) => ids.has(p.id)).every((p) => inParties(card.delegation, p));
  }
  return !!party.faction && party.faction.country === owner && emptyDelegation(state, card.delegation);
}
// Ulkeyi oynayan taraflar. Ordulu bir taraf oynuyorsa delegasyondaki ordusuz girisler elle eklenmis sayilir
export function playersOf(state, owner, parties = partiesOf(state)) {
  const all = parties.filter((x) => playsCountry(state, x, owner));
  return all.some((x) => x.faction) ? all.filter((x) => x.faction) : all;
}

// SPEC-v44 3.5 (BR-06): bu giris ve gruplar silinince oyuncusuz kalacak ulkeler (simdi en az bir girisi olan kartlar)
export function leftAlone(state, { profiles = [], groups = [] }) {
  const [goneP, goneG] = [new Set(profiles), new Set(groups)];
  const players = list(state.profiles).filter((p) => !isAdmin(p));
  const after = players.filter((p) => !goneP.has(p.id)).map((p) => ({ ...p, groupIds: (p.groupIds || []).filter((g) => !goneG.has(g)) }));
  return Object.keys(isObj(state.govs) ? state.govs : {}).filter((owner) => {
    const card = cardOf(state, owner);
    return card && players.some((p) => inParties(card.delegation, p)) && !after.some((p) => inParties(card.delegation, p));
  });
}

// Hicbir oynayan tarafin parcasi olmayan, elle secilmis giris sayisi (kabineler dahil)
export function handPicked(state, owner, players = playersOf(state, owner)) {
  const card = cardOf(state, owner);
  if (!card) return 0;
  const known = new Set(players.flatMap((x) => x.members));
  return list(state.profiles).filter((p) => !isAdmin(p) && !known.has(p.id) && inParties(card.delegation, p)).length;
}

// Adi ulkenin adlarindan biriyle ayni olan tek taraf ya da null. names: [ad]
export function partyNamed(parties, names) {
  const want = new Set(names.map(foldName).filter(Boolean));
  const hit = parties.filter((x) => want.has(foldName(x.name)) || want.has(foldName(x.nameEn)));
  return hit.length === 1 ? hit[0] : null;
}

// Ulkeyi partyId oynasin ('' kimse). Doner: { delegation (yeni ya da null), factions (ulkesi degisen ordular: [yeni kayit]) }. Eski oynayanin
// girisleri cikar, elle eklenmis girisler ve kabineler kalir; "Kimse" hepsini kaldirir. Orduya elle ulke yalniz gerekirse yazilir:
// kendiliginden bulunmuyorsa ya da girisi yoksa (sonradan eklenen giris delegasyona girsin). Baska bir ulkeyi oynayan taraf ona bagli kalir
// (girisi olmayan taraf yalniz tek ulkeyi oynar: yenisine gecer).
export function playerChange(state, owner, partyId) {
  const parties = partiesOf(state);
  const next = parties.find((x) => x.id === partyId) || null;
  const was = playersOf(state, owner, parties).filter((x) => x !== next);
  const d = cardOf(state, owner) ? cardOf(state, owner).delegation : null;
  const gone = new Set(was.flatMap((x) => x.members));
  const keep = next && isObj(d) ? (d.profiles || []).filter((id) => !gone.has(id)) : [];
  const profiles = [...new Set([...keep, ...(next ? next.members : [])])];
  const groups = next && isObj(d) ? d.groups || [] : [];
  const delegation = profiles.length || groups.length ? { profiles, groups } : null;
  const factions = was.filter((x) => x.faction && x.faction.country === owner).map((x) => { const { country: _c, ...rest } = x.faction; return rest; }); // eslint-disable-line no-unused-vars
  if (next && next.faction) {
    const { country: _d, ...free } = cardOf(state, owner) || { id: owner }; // eslint-disable-line no-unused-vars
    const after = { ...state, govs: { ...(state.govs || {}), [owner]: { ...free, ...(delegation ? { delegation } : {}) } } };
    const prior = partyCountryIndex(state).of(next.id).owner;
    const want = next.members.length && prior && prior !== owner && playsCountry(after, next, prior) ? prior : owner;
    if (next.faction.country !== want && (partyCountryIndex(after).of(next.id).owner !== want || !next.members.length)) factions.push({ ...next.faction, country: want });
  }
  return { delegation, factions };
}

// SPEC-v42 2.4: taraflarin girisleri degisince ulkelerin delegasyonu. before: islemden onceki { profiles, factions, govs }. Tarafa eklenen giris,
// taraf ulkeyi oynuyorsa delegasyona girer (elle bagli tarafta oteki girislerinden biri yeter; tarafin ilk girisi bos delegasyona girer). Ayrilan giris cikar
// (elle bagli tarafta oteki girisleri delegasyonda olmasa da), onu ulkeye baglayan baska bir tarafi yoksa. Kabineyle verilen delegasyona dokunulmaz. Silinen tarafin girisleri oldugu yerde kalir.
// Doner: Map(sahip -> yeni giris listesi)
export function followMembers(before, state) {
  const out = new Map();
  const now = partiesOf(state).filter((x) => x.faction);
  const was = new Map(partiesOf(before).filter((x) => x.faction).map((x) => [x.id, x]));
  const moves = now.map((x) => {
    const old = was.get(x.id);
    const had = old ? old.members : [];
    return { x, old, joined: x.members.filter((id) => !had.includes(id)), left: had.filter((id) => !x.members.includes(id)) };
  }).filter((m) => m.joined.length || m.left.length);
  if (!moves.length) return out;
  const people = new Map(list(state.profiles).map((p) => [p.id, p]));
  for (const [owner, card] of Object.entries(isObj(state.govs) ? state.govs : {})) {
    if (!isObj(card)) continue;
    const d = isObj(card.delegation) ? card.delegation : { profiles: [], groups: [] };
    const here = (id) => people.has(id) && inParties(d, people.get(id));
    // fresh: bu islemde gelenler; kanit sayilmaz
    const binds = (x, fresh) => {
      if (x.faction.country === NO_COUNTRY) return false;
      const rest = x.members.filter((id) => !fresh.includes(id));
      if (x.faction.country === owner) return rest.length ? rest.some(here) : emptyDelegation(state, d);
      return rest.length > 0 && rest.every(here);
    };
    const add = moves.filter((m) => m.joined.length && binds(m.x, m.joined)).flatMap((m) => m.joined.filter((id) => !here(id)));
    const drop = moves.filter((m) => m.left.length && (m.old.faction.country === owner || playsCountry(before, m.old, owner))).flatMap((m) => m.left)
      .filter((id) => (d.profiles || []).includes(id) && !add.includes(id) && !now.some((x) => x.members.includes(id) && binds(x, [id])));
    if (!add.length && !drop.length) continue;
    out.set(owner, [...new Set([...(d.profiles || []).filter((id) => !drop.includes(id)), ...add])]);
  }
  return out;
}
