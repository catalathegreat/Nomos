// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Gorunurluk ozetinde taraf sayimi (v24,
// docs/tasarim-v24/taraf-tasarim.md 2.3): masanin gordugu "taraf" karttir; ayni tarafin uc girisi tek taraf sayilir.
// Kart kurali (3.3): giris, dogrudan bagli oldugu taraflardan order'i kucuk olana aittir; grup bagi karta baglamaz;
// hicbir orduya bagli degilse kendisi bir taraftir. Delegede factions bos gelir, sayim giris sayimiyla aynidir.
import { t, pick } from '/shared/i18n.js';
import { partyIndex } from '/shared/party.js';

// viewers: gorebilen profiller; donen: [{ id, name, profiles: [...] }] (ilk gorulme sirasiyla). Kural tek yerde: partyIndex
export function viewerParties(viewers, factions) {
  const profiles = Array.isArray(viewers) ? viewers : [];
  const ix = partyIndex({ profiles, factions });
  const out = new Map();
  for (const p of profiles) {
    const f = ix.byId.get((ix.links.get(p.id) || [])[0]);
    const id = f ? f.id : p.id;
    const row = out.get(id) || { id, name: (f && f.name) || pick(p, 'displayName') || p.username, profiles: [] };
    row.profiles.push(p);
    out.set(id, row);
  }
  return [...out.values()];
}

// Sayimi etkileyen ordu alanlari (girisi olmayan ordu saymaz): degismedikce savas yamasi panelleri yeniden cizdirmez
export const partyLinkSig = (factions) => JSON.stringify((Array.isArray(factions) ? factions : [])
  .filter((f) => f && f.parties && Array.isArray(f.parties.profiles) && f.parties.profiles.length)
  .map((f) => [f.id, f.order, f.name, f.parties.profiles]));

// Kart adlari; tarafin girislerinden yalniz bir kismi gorebiliyorsa bunu soyler: "Kuzey (1/3 giriş)". all: butun girisler
export function partyNames(viewers, all, factions) {
  const total = new Map(viewerParties(all, factions).map((x) => [x.id, x.profiles.length]));
  return viewerParties(viewers, factions).map((x) => (x.profiles.length < (total.get(x.id) || 0)
    ? t('{name} ({n}/{m} giriş)', '{name} ({n} of {m} sign-ins)', { name: x.name, n: x.profiles.length, m: total.get(x.id) })
    : x.name));
}

// Bulten okuma ozeti kart basina (rows: shared/bulletin-reads.js readSummary satirlari): bir girisi su anki surumu okuduysa
// taraf okumustur; hicbiri okumadi ama biri onceki surumu okuduysa "onceki surum". Doner: { total, read, stale }
export function partyReads(rows, factions) {
  const list = Array.isArray(rows) ? rows : [];
  const state = new Map(list.map((r) => [r.id, r.state]));
  const out = { total: 0, read: 0, stale: 0 };
  for (const card of viewerParties(list.map((r) => r.profile), factions)) {
    const has = (s) => card.profiles.some((p) => state.get(p.id) === s);
    out.total++;
    if (has('read')) out.read++; else if (has('stale')) out.stale++;
  }
  return out;
}
