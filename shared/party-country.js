// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Tarafin ulkesi (docs/SPEC-v41.md 1). Saf modul: DOM, ag ve
// disk bilmez; sunucu ve Kriz Masasinin istemcisi ayni islevi kullanir. Bu bag yalniz Kriz Masasinindir: taraf listesi (factions)
// delegeye hic gitmez.
//   1. faction.country elle secim: ulke kodu ya da devlet ogesi; '-' "Ülkesi yok" (milis gibi)
//      SPEC-v46 1: ikonun kendi secimi (item.payer, ayni degerler) tarafinkinin onundedir: payerOf
//   2. kendiliginden: girislerinden en az biri tam bir ulkenin delegasyonunda; yoksa adi bir ulke kartinin adiyla (TR ya da EN) ayni
// Birden cok aday ya da kartsiz ulke: bos. Birden cok taraf ayni ulkeye baglanabilir.
import { isOwnerValue, isItemOwner } from './admin1.js';
import { offMap } from './gov.js';
import { inParties, isAdmin } from './visibility.js';

export const NO_COUNTRY = '-';
// faction.country icin gecerli deger: sahip (ulke kodu ya da oge kimligi) ya da '-'; degilse ''
export const normalizePartyCountry = (v) => (v === NO_COUNTRY || isOwnerValue(v) ? v : '');

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const list = (v) => (Array.isArray(v) ? v.filter(isObj) : []);
const ids = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);

// Ulkenin Natural Earth adi { name, nameTr } | null: sunucuda server/country-names.js, istemcide harita katmani verir
let baseName = null;
export function linkCountryNames(fn) { baseName = typeof fn === 'function' ? fn : null; }

// Harf katlama (shared/currencies.js foldText ile ayni kural): "IRAK" = "ırak", "Türkiye" = "turkiye"
const fold = (s) => String(s || '').trim().replace(/[İIı]/g, 'i').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/ß/g, 'ss');
export const foldName = fold;

const isState = (it) => !!it && it.type === 'polygon' && it.kind === 'state';

// Haritadaki ulke karti olan sahipler
function cardOwners(state, keep) {
  const govs = isObj(state && state.govs) ? state.govs : {};
  return Object.keys(govs).filter((id) => isObj(govs[id]) && (id === keep || !offMap(state, id)));
}

// Bir durumun butun baglari bir kez: { of(factionId) -> { owner, auto }, partiesOf(owner) -> [factionId], all: Map(factionId -> { owner,
// auto }) }. owner '' ise ulkesi yok; auto true: kendiliginden bulundu.
// payerOf(ikon) -> { owner, from: 'item' | 'party' | '' }: birligin giderini odeyen, savas kaybini ve takviyesini yazan ulke (owner '' ise
// hic kimse). Isgal, kusatma ve iliski tarafa bagli kalir.
// keep: haritadan kalkmis olsa da sayilan ulke (birlesmede katilan, server/gov-join.js).
export function partyCountryIndex(state, { keep = '' } = {}) {
  const factions = list(state && state.factions);
  const all = new Map();
  let byProfile = null; // profil -> [sahip] (delegasyonlar)
  let byName = null; // katlanmis ad -> Set(sahip)
  let items = null;
  const item = (id) => {
    if (!items) items = new Map(list(state && state.items).filter(isState).map((it) => [it.id, it]));
    return items.get(id) || null;
  };
  const profiles = list(state && state.profiles).filter((p) => !isAdmin(p));
  const delegations = () => {
    if (byProfile) return byProfile;
    byProfile = new Map();
    for (const owner of cardOwners(state, keep)) {
      const d = state.govs[owner].delegation;
      if (!isObj(d)) continue;
      for (const p of profiles) if (inParties(d, p)) byProfile.set(p.id, [...(byProfile.get(p.id) || []), owner]);
    }
    return byProfile;
  };
  const names = () => {
    if (byName) return byName;
    byName = new Map();
    const countries = isObj(state && state.countries) ? state.countries : {};
    for (const owner of cardOwners(state, keep)) {
      const own = isItemOwner(owner) ? item(owner) : null;
      const ov = own ? { name: own.title, nameEn: own.titleEn } : isObj(countries[owner]) ? countries[owner] : null;
      const ne = !own && !(ov && (ov.name || ov.nameEn)) && baseName ? baseName(owner) : null;
      for (const n of ov && (ov.name || ov.nameEn) ? [ov.name, ov.nameEn] : ne ? [ne.nameTr, ne.name] : []) {
        const k = fold(n);
        if (!k) continue;
        if (!byName.has(k)) byName.set(k, new Set());
        byName.get(k).add(owner);
      }
    }
    return byName;
  };
  const auto = (f) => {
    const parties = isObj(f.parties) ? f.parties : {};
    const own = ids(parties.profiles);
    const groups = ids(parties.groups);
    const found = new Set();
    if (own.length || groups.length) {
      const d = delegations();
      if (d.size) for (const p of profiles) {
        if (!own.includes(p.id) && !ids(p.groupIds).some((g) => groups.includes(g))) continue;
        const of = d.get(p.id);
        if (of && of.length === 1) found.add(of[0]); // iki ulkenin delegasyonunda olan giris kanit degildir
      }
    }
    if (found.size) return found.size === 1 ? [...found][0] : '';
    const same = names().get(fold(f.name));
    return same && same.size === 1 ? [...same][0] : '';
  };
  for (const f of factions) {
    const picked = normalizePartyCountry(f.country);
    if (picked === NO_COUNTRY) all.set(f.id, { owner: '', auto: false });
    // silinmis bir devlete isaret eden secim yok sayilir
    else if (picked && (!isItemOwner(picked) || item(picked))) all.set(f.id, { owner: picked, auto: false });
    else all.set(f.id, { owner: auto(f), auto: true });
  }
  const of = (id) => all.get(id) || { owner: '', auto: true };
  return {
    all,
    of,
    payerOf(it) {
      const own = normalizePartyCountry(it && it.payer);
      if (own === NO_COUNTRY) return { owner: '', from: 'item' };
      // silinmis bir devlete isaret eden secim yok sayilir
      if (own && (!isItemOwner(own) || item(own))) return { owner: own, from: 'item' };
      const { owner } = of(it && it.factionId);
      return { owner, from: owner ? 'party' : '' };
    },
    partiesOf: (owner) => (owner ? [...all].filter(([, x]) => x.owner === owner).map(([id]) => id) : []),
  };
}

// Tarafin ulkesi: ulke kodu, devlet ogesi kimligi ya da '' (yok)
export const countryOfParty = (state, factionId) => partyCountryIndex(state).of(factionId).owner;
// Ulkenin taraflari (kimlikler, liste sirasiyla)
export const partiesOfCountry = (state, owner) => partyCountryIndex(state).partiesOf(owner);
