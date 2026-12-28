// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Birligin gideri (docs/SPEC-v46.md 1). Gider hicbir yere yazilmaz,
// haritadan hesaplanir; odeyen ulke index.payerOf(ikon) (shared/party-country.js). Saf modul. Butun sayilar oyun verisidir.
// Tek yapi { army, recruits }:
//   army      yillik gider, odeyen ulkenin kisi basi GSYIH'sinin kati (GSYIH payi = army / nufus). Boyle tutulunca toprak, nufus ve fiyat
//             degisince sicramaz ve gun gun islemek tek atlayisla ayni sonucu verir
//   recruits  kadro (kisi): is gucunden ceken bag (B57, B58) bunu okur
// "Savaşın ülkelere etkisi" burada carpilmaz: motor carpar (shared/econ-link.js engineOf).
import { combatValue, unitCategory } from './units.js';
import { cardCurrencyCode, perUsd, shockOf } from './fx.js';
import { unitTypesOf } from './army.js';
import { partyCountryIndex } from './party-country.js';

export { crewOf } from './crew.js';

export const NO_UPKEEP = Object.freeze({ army: 0, recruits: 0 });
export const HEADS = 2.5; // v41 hesabi: asker esdegeri basina yillik gider, kisi basi GSYIH kati (SPEC-v41 3.2, B56). Geri al okur (settleOpened)

// SPEC-v46 1 tablosu. men: kadro (kisi), kit: yillik bakim (milyon $), ref ve pow: o bakimin puani ve ussu, buy: alis (bakim yili),
// pay: maas carpani. Aracin icindekiler (murettebat) ayri: shared/crew.js
const row = (men, kit, ref, pow, buy, pay = 1) => Object.freeze({ men, kit, ref, pow, buy, pay });
export const UPKEEP = Object.freeze({
  infantry: row(1, 0.015, 80, 1.5, 3), militia: row(1, 0.005, 60, 1.5, 3, 0.4), special_forces: row(1, 0.1, 80, 2, 3, 1.5),
  machine_gun: row(3, 0.02, 55, 1.5, 3), atgm: row(3, 0.06, 70, 2, 3), mortar: row(5, 0.05, 55, 2, 3), manpads: row(2, 0.05, 62, 2, 3),
  tank: row(4, 0.6, 85, 2, 14), ifv: row(3, 0.2, 53, 2, 18), artillery: row(6, 0.3, 68, 2, 14), rocket_artillery: row(5, 0.6, 60, 2, 9),
  aa_gun: row(5, 0.35, 65, 2, 14), sam: row(80, 8, 89, 2, 45), radar: row(15, 2.5, 65, 2, 12), ew: row(10, 1.5, 60, 2, 12),
  fighter: row(20, 4, 60, 2.8, 8), bomber: row(45, 20, 60, 3, 8), helicopter: row(8, 1.4, 72, 2, 22), drone: row(10, 3, 55, 2.5, 8),
  loitering_munition: row(0.1, 0.0015, 50, 2, 25),
  warship: row(300, 40, 70, 2.5, 45), missile_ship: row(55, 12, 50, 2.5, 20), submarine: row(130, 75, 80, 3, 45), carrier: row(3200, 240, 80, 3, 45),
  hq: row(120, 4, 60, 1, 3), logistics: row(400, 12, 60, 1, 3),
  // Antik Ortakdeniz (200-100 M.O.): Roam ve Karthago kizilasi icin gider satirlari.
  legionary: row(10, 0.02, 70, 1.5, 3), phalanx: row(12, 0.02, 75, 1.5, 3),
  war_elephant: row(2, 0.4, 80, 2, 8), light_cavalry: row(8, 0.03, 65, 1.5, 4),
  heavy_cavalry: row(6, 0.05, 75, 2, 6), slinger: row(12, 0.01, 60, 1.5, 2),
  siege_engine: row(4, 0.1, 70, 2, 5), quinquereme: row(200, 15, 70, 2.5, 40),
});
const TRAINED = new Set(['infantry', 'militia', 'special_forces']); // egitim ucrete yansir
const SUPPORT = 1.4; // destek payi
export const HEAD_UNKNOWN = 10000; // kuru olmayan parada kisi basi GSYIH ($)

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const arr = (v) => (Array.isArray(v) ? v : []);
const pos = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

const codeOf = (card, fx) => (card ? cardCurrencyCode(card, fx) : null);
// Kur sokunun dolar karsiligina etkisi: sok referansi / bugunku kur (deger yitiren parada 1'in altinda). Enflasyon kaymasi ikisini birlikte
// oynattigi icin (shared/fx.js driftRates) oyun tarihi ilerleyince degismez
export function shockPull(card, fx) {
  const s = shockOf(fx, codeOf(card, fx));
  return s ? s.ref / s.p : 1;
}
// Odeyen ulkenin kisi basi GSYIH'si ($): capadaki deger (anc.usd) ve kur soku; dolarla odenen bakim soktan sonra pahalanir. Capasi olmayan kartta
// bugunku degerden. GSYIH, nufus ya da kur bilinmiyorsa unknown
export function headUsd(card, fx, unknown = HEAD_UNKNOWN) {
  const anc = card && isObj(card.model) && isObj(card.model.anc) ? card.model.anc : {};
  if (pos(anc.usd)) return anc.usd * shockPull(card, fx);
  const code = codeOf(card, fx);
  const rate = code ? pos(perUsd(fx, code)) : 0;
  const E = card && isObj(card.econ) ? card.econ : {};
  return rate && pos(E.gdp) && pos(E.population) ? E.gdp / E.population / rate : unknown;
}
// Capanin degeri (anc.usd): kur sokunun payi haric ya da null (bilinmiyor; o zaman canli okunur)
export function headAnchor(card, fx) {
  const x = headUsd(card, fx, 0) / shockPull(card, fx);
  return x > 0 ? Number(x.toPrecision(12)) : null;
}
// Masa kuru degistirince (fx0 -> fx1: ayar, sok ya da yeni referans) capanin yeni degeri: kisi basi GSYIH dolarla tam kur kadar oynar
export function headMoved(card, fx0, fx1) {
  const [p0, p1] = [fx0, fx1].map((fx) => perUsd(fx, codeOf(card, fx1)));
  if (!pos(p1)) return null;
  if (!pos(p0) || !pos(card.model.anc.usd)) return headAnchor(card, fx1);
  return Number(((headUsd(card, fx0) * p0) / p1 / shockPull(card, fx1)).toPrecision(12));
}

// Bir birimin yillik gideri ve alis bedeli ($), kadrosu (kisi). head: headUsd
export function unitCost(type, head) {
  const cat = type ? unitCategory(type.category) : null;
  if (!cat) return { year: 0, price: 0, men: 0 };
  const c = UPKEEP[cat.key];
  const score = combatValue(type);
  const wages = c.men * 1.2 * Math.max(600, head) * c.pay * (TRAINED.has(cat.key) ? clamp(score / 66, 0.5, 1.5) : 1);
  const kit = c.kit * 1e6 * clamp((score / c.ref) ** c.pow, 0.12, 2.5);
  const local = clamp((head / 90000) ** 0.5, 0.12, 1.15); // yerli iscilik, ucus saati, parca
  return { year: SUPPORT * (wages + kit * local), price: wages + kit * c.buy, men: c.men };
}

// Gider dogurabilen ikon: haritada, birligi olan (hepsi onarimda ya da iyilesmede beklese de). Planlanan ve imha edilen sayilmaz
const PARTS = ['forces', 'repairs', 'recovering'];
export const hasUpkeep = (it) => !!it && it.type === 'marker' && it.status !== 'planned' && it.status !== 'destroyed' && PARTS.some((k) => arr(it[k]).length > 0);

// Ikonun birimleri: fn(tur kimligi, sayi); gemideki ucaklar, onarimda ve iyilesmede bekleyenler dahil
export function eachUnit(item, fn) {
  for (const k of PARTS) {
    for (const x of arr(item && item[k])) {
      if (!x) continue;
      if (pos(x.count)) fn(x.typeId, x.count);
      for (const e of arr(x.embarked)) if (e && pos(e.count)) fn(e.typeId, e.count);
    }
  }
}

// Bir ikonun gideri. ctx: { card, fx } odeyen ulkenin karti ve kur tablosu (kart olmayabilir); memo: ayni ulkenin hesaplanmis turleri
export function upkeepOf(item, types, { card = null, fx = null, memo = new Map() } = {}) {
  let army = 0;
  let recruits = 0;
  if (!memo.has('')) memo.set('', headUsd(card, fx));
  const head = memo.get('');
  eachUnit(item, (id, n) => {
    if (!memo.has(id)) memo.set(id, unitCost(types.get(id), head));
    const c = memo.get(id);
    army += (n * c.year) / head;
    recruits += n * c.men;
  });
  return { army, recruits };
}

// Bir ulkenin ordusu, verilen kisi basi GSYIH ($) ile fiyatlaninca: yillik gider { army, recruits } (shared/econ-time.js: gideri ay basinda fiyatlanan ulke)
export function upkeepAt(state, index, owner, head) {
  const types = unitTypesOf(state);
  const memo = new Map([['', head]]);
  const sum = { army: 0, recruits: 0 };
  for (const it of arr(state && state.items)) {
    if (!hasUpkeep(it) || index.payerOf(it).owner !== owner) continue;
    const x = upkeepOf(it, types, { memo });
    sum.army += x.army;
    sum.recruits += x.recruits;
  }
  return sum;
}

// Sahip -> { army, recruits } (tek gecis)
export function upkeepIndex(state, index = partyCountryIndex(state), fx = null) {
  const out = new Map();
  const memos = new Map();
  const types = unitTypesOf(state);
  const govs = (state && state.govs) || {};
  for (const it of arr(state && state.items)) {
    if (!hasUpkeep(it)) continue;
    const { owner } = index.payerOf(it);
    if (!owner) continue;
    if (!memos.has(owner)) memos.set(owner, new Map());
    const x = upkeepOf(it, types, { card: govs[owner] || null, fx, memo: memos.get(owner) });
    const sum = out.get(owner) || { army: 0, recruits: 0 };
    out.set(owner, { army: sum.army + x.army, recruits: sum.recruits + x.recruits });
  }
  return out;
}

// Eski kartta acilista butcede sayilan pay (anc.mil ya da anc.army): birlik gidince kalan ordudan buyuk olamaz, yoksa satir eksiye doner ve
// ulke kazanirdi. Eksi pay (eski gider yenisinden buyuktu) kalan orduyla orantili azalir. was, now: ulkenin giderinin o kalemi, once ve sonra
export const heldLeft = (v, was, now) => (v > 0 ? Math.min(v, now) : was > 0 ? v * Math.min(1, now / was) : v);
