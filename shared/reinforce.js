// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Takviye (docs/SPEC-v41.md 3.3): birliklerin sayisi hazir bir
// buyuklukle artar, bedeli tarafin ulkesinin kasasindan duser. Saf modul: pencere (public/js/reinforce.js) onizler, sunucu
// (server/ops-reinforce.js) ayni plani yeniden kurup yazar. Is gucu burada yazilmaz: B57 capanin ustundeki orduyu kendisi ceker.
// Butun sayilar oyun verisidir.
import { isUnitItem, unitTypesOf } from './army.js';
import { econView, headNow, upOpen } from './econ-link.js';
import { headUsd, unitCost } from './upkeep-cost.js';
import { LIMITS } from './schema.js';
import { settingsOf, worldInputs } from './world-inputs.js';
import { blankCash, offMap } from './gov.js';
import { EMBARKED_LINES_MAX, embarkedTotal, wingCapacity } from './airwing.js';

export const REINFORCE_SIZES = Object.freeze([
  { key: 'p25', share: 0.25 },
  { key: 'p50', share: 0.5 },
  { key: 'full', share: 0 }, // uygulanmis catismalarda verilen kayiplar
]);

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const arr = (v) => (Array.isArray(v) ? v : []);
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const whole = (v) => Math.max(0, Math.floor(Number(v) || 0));

// Takviye alabilen ikon: haritada, tarafi ve sayisi olan birlik
export const canReinforce = (it) => isUnitItem(it) && it.forces.some((x) => x && x.count > 0);

// Bir satirin gelen birimi: kendisi ve gemideki hava araclari
export const unitsOf = (x) => x.count + embarkedTotal(x.embarked);

// Birligin catismalarda kaybettikleri [{ typeId, count, embarked? }]: uygulanmis raporlarin kaybi toplami; ikonun raporlardaki en yuksek sayisini
// asmaz (ikinci kez tamamlama ya da elle ekleme sonrasi tekrar etmez); onarimda ve iyilesmede bekleyenler kendileri doner, sayilmaz.
// embarked (SPEC-v49 S-4): ucak gemisi satirinda gemideki hava grubunun eksikleri [{ typeId, count }]; gemi kaybi yoksa count 0
export function missingOf(item, battles) {
  const lost = new Map();
  const peak = new Map();
  const wings = new Map(); // gemi turu -> Map(hava araci turu -> { lost, top })
  const wingOf = (ship, typeId) => {
    if (!wings.has(ship)) wings.set(ship, new Map());
    const w = wings.get(ship);
    if (!w.has(typeId)) w.set(typeId, { lost: 0, top: 0 });
    return w.get(typeId);
  };
  for (const b of arr(battles)) {
    if (!isObj(b) || b.applied !== true) continue;
    const base = arr(b.basis).find((x) => isObj(x) && x.itemId === item.id);
    if (!base) continue;
    for (const l of arr(base.lines)) {
      if (!isObj(l)) continue;
      peak.set(l.typeId, Math.max(peak.get(l.typeId) || 0, whole(l.count)));
      for (const e of arr(l.embarked)) { const w = wingOf(l.typeId, e.typeId); w.top = Math.max(w.top, whole(e.count)); }
    }
    for (const side of arr(b.sides)) {
      for (const u of arr(side && side.units)) {
        if (!isObj(u) || u.itemId !== item.id) continue;
        for (const l of arr(u.lines)) {
          if (!isObj(l)) continue;
          lost.set(l.typeId, (lost.get(l.typeId) || 0) + whole(l.lost));
          for (const x of wingLost(base, l)) wingOf(l.typeId, x.typeId).lost += x.count;
        }
      }
    }
  }
  const sum = (list, id) => arr(list).reduce((n, x) => (isObj(x) && x.typeId === id ? n + whole(x.count) : n), 0);
  const out = [];
  for (const [typeId, top] of peak) {
    const n = Math.min(lost.get(typeId) || 0, top - sum(item.forces, typeId)) - sum(item.repairs, typeId) - sum(item.recovering, typeId);
    const row = arr(item.forces).find((x) => isObj(x) && x.typeId === typeId);
    const deck = wings.has(typeId) && (!row || Array.isArray(row.embarked)) ? [...wings.get(typeId)].map(([id, w]) => ({
      typeId: id, count: Math.min(w.lost, w.top - sum(row && row.embarked, id)),
    })).filter((x) => x.count > 0) : [];
    if (n > 0 || deck.length) out.push({ typeId, count: Math.max(0, n), ...(deck.length ? { embarked: deck } : {}) });
  }
  return out;
}

// Raporun gemi satirinda (line) gemiden dusen hava araclari: dayanaktaki hava grubu ile wingAfter farki [{ typeId, count }]
function wingLost(base, line) {
  if (!isObj(line.wingAfter)) return [];
  return arr((arr(base.lines).find((x) => x.typeId === line.typeId) || {}).embarked)
    .map((e) => ({ typeId: e.typeId, count: whole(e.count) - whole(line.wingAfter[e.typeId] ?? e.count) })).filter((x) => x.count > 0);
}

function addOf(item, size, state, types) {
  const raw = size.key === 'full' ? missingOf(item, state.battles)
    : item.forces.filter((x) => x && x.count > 0).map((x) => ({ typeId: x.typeId, count: Math.round(x.count * size.share) }));
  const have = new Map(item.forces.map((x) => [x.typeId, x.count]));
  let room = LIMITS.forceLines - item.forces.length;
  const out = [];
  for (const x of raw) {
    if (!types.has(x.typeId) || (!have.has(x.typeId) && room-- <= 0)) continue;
    const count = Math.min(x.count, LIMITS.forceCount - (have.get(x.typeId) || 0));
    // gemideki eksikler geminin (gelen gemilerle birlikte) kapasitesi kadar dolar
    const row = item.forces.find((f) => f.typeId === x.typeId);
    const aboard = arr(row && row.embarked);
    let space = x.embarked ? wingCapacity({ count: (row ? row.count : 0) + count }, types.get(x.typeId)) - embarkedTotal(aboard) : 0;
    let lines = EMBARKED_LINES_MAX - aboard.length;
    const embarked = [];
    for (const e of x.embarked || []) {
      if (!types.has(e.typeId) || space <= 0 || (!aboard.some((a) => a.typeId === e.typeId) && lines-- <= 0)) continue;
      const n = Math.min(e.count, space);
      space -= n;
      embarked.push({ typeId: e.typeId, count: n });
    }
    if (count > 0 || embarked.length) out.push({ typeId: x.typeId, count, ...(embarked.length ? { embarked } : {}) });
  }
  return out;
}

// Birimlerin bedeli: payerOf(ikon) odeyen ulke, headOf(ulke) -> { head: kisi basi GSYIH, card, usd } ya da null (bedel yazilamaz), priceOf(turler, usd) ->
// { price, year } kisi basi GSYIH kati. Takviye penceresi ve savas raporundaki "yerine koyma" tutari ayni hesaptan
function pricer(state) {
  const types = unitTypesOf(state);
  const world = worldInputs(state);
  const st = settingsOf(state);
  const fx = isObj(st.fx) ? st.fx : null;
  const heads = new Map();
  return {
    types,
    impact: world.impact,
    payerOf: (it) => world.index.payerOf(it),
    headOf(owner) {
      if (!heads.has(owner)) {
        const card = isObj(state.govs) && isObj(state.govs[owner]) && !offMap(state, owner) ? state.govs[owner] : null;
        let head = 0;
        if (card && isObj(card.model) && card.model.v === 1 && world.impact > 0) {
          const v = econView({ ...card, id: owner }, { fx, gameDate: st.gameDate, world: world.of(owner) });
          const e = v.card.econ || {};
          head = e.gdp > 0 ? (e.population > 0 ? e.gdp / e.population : 0) : headNow({ ...card, id: owner }, v); // SPEC-v49: GSYIH'si girilmemis ulkede oyun hesabi
        }
        heads.set(owner, head > 0 ? { head, card, usd: headUsd(card, fx) } : null);
      }
      return heads.get(owner);
    },
    priceOf(add, usd) {
      let price = 0;
      let year = 0;
      for (const x of add.flatMap((a) => [a, ...arr(a.embarked)])) {
        const c = unitCost(types.get(x.typeId), usd);
        price += (x.count * c.price) / usd;
        year += (x.count * c.year) / usd;
      }
      return { price, year };
    },
  };
}

// SPEC-v47 C5: raporun iki yaninin kaybini bugun yerine koymanin tutari. Yalniz haritaya islenen ikonlar; onarilacak arac ve birlige donecek
// yarali (denge woundedReturn) sayilmaz, harcanan muhimmat ve gemideki ucak sayilir. Onlemeye cikan ucaklarin ikonu da (kaybi haritaya
// islenir: dayanakta) sayilir; yalniz ates eden perdeleyen hava savunmasi dayanakta yoktur (SPEC-v49 S-3). Ayri ayri yuvarlanmaz.
// Doner: { sides: Map(yan -> { payers: [{ owner, cost, currency, count }], free: bedeli yazilmayan birim }), items: Map(ikon -> { cost, currency, from, owner }) }
export function replacementCost(state, report) {
  const P = pricer(state);
  const back = Math.max(0, Math.min(1, Number(state.balance && state.balance.woundedReturn) || 0));
  const byId = new Map(arr(state.items).map((it) => [it.id, it]));
  const stamps = isObj(report.unitFactions) ? report.unitFactions : {};
  const basis = new Map(arr(report.basis).map((b) => [b.itemId, b]));
  const sides = new Map();
  const items = new Map();
  for (const side of arr(report.sides)) {
    const by = new Map();
    let free = 0;
    for (const u of arr(side && side.units)) {
      const base = isObj(u) ? basis.get(u.itemId) : null;
      if (!base) continue;
      const add = [];
      for (const l of arr(u.lines)) {
        if (!isObj(l) || l.structure) continue;
        const n = whole(l.lost) - whole(l.damaged) - Math.round(whole(l.wounded) * back);
        if (n > 0) add.push({ typeId: l.typeId, count: n });
        add.push(...wingLost(base, l));
      }
      const count = add.reduce((n, x) => n + x.count, 0);
      if (!count) continue;
      const { owner, from } = P.payerOf(byId.get(u.itemId) || { factionId: stamps[u.itemId] || '' });
      const pay = owner ? P.headOf(owner) : null;
      if (!pay) { free += count; continue; }
      const cost = P.priceOf(add, pay.usd).price * pay.head * P.impact;
      const currency = typeof pay.card.currency === 'string' ? pay.card.currency : '';
      const row = by.get(owner) || { owner, cost: 0, currency, count: 0 };
      row.cost += cost;
      row.count += count;
      by.set(owner, row);
      items.set(u.itemId, { cost: Math.round(cost), currency, from, owner });
    }
    sides.set(side && side.key, { payers: [...by.values()].map((x) => ({ ...x, cost: Math.round(x.cost) })), free });
  }
  return { sides, items };
}

// Secilen birliklerin (ids) uc buyukluk icin plani. Doner: { key -> { rows: [{ id, add: [{ typeId, count, embarked? }] }], count,
// payers: [{ owner, count, cost, monthly, currency, before, after, blank?, debt? }], free: count (bedelsiz gelen), stamp } }
// Bedel (cost) ve aylik ek gider (monthly) birligin gideriyle ayni tablodan (SPEC-v46 1, shared/upkeep-cost.js); yalniz bagli ekonomisi acik,
// GSYIH'si ve nufusu belli ulkede dusulur ve "Savaşın ülkelere etkisi" ile olceklenir. Kasasi bos ulkede (blank) bedel ic borca yazilir (debt);
// yeni kurallari acilmamis eski kartta bugunku gibi dusulmez.
// stamp: pencerenin gosterdigi plan; sunucu ayni plani bulamazsa islemi reddeder
export function reinforcePlans(state, ids, sizes = REINFORCE_SIZES) {
  const { types, impact, payerOf, headOf, priceOf } = pricer(state);
  const want = new Set(ids);
  const items = arr(state.items).filter((it) => want.has(it.id) && canReinforce(it));
  const out = {};
  for (const size of sizes) {
    const plan = { rows: [], count: 0, payers: [], free: 0 };
    const by = new Map();
    for (const it of items) {
      const add = addOf(it, size, state, types);
      if (!add.length) continue;
      const count = add.reduce((n, x) => n + unitsOf(x), 0);
      plan.rows.push({ id: it.id, add });
      plan.count += count;
      const { owner } = payerOf(it);
      const pay = owner ? headOf(owner) : null;
      if (!pay) { plan.free += count; continue; }
      if (!by.has(owner)) by.set(owner, { owner, count: 0, price: 0, year: 0 });
      const p = by.get(owner);
      p.count += count;
      const x = priceOf(add, pay.usd);
      p.price += x.price;
      p.year += x.year;
    }
    for (const { owner, count, price, year } of by.values()) {
      const { head, card } = headOf(owner);
      const blank = blankCash(card);
      const debt = blank && upOpen(card.model);
      const cost = blank && !debt ? 0 : Math.round(price * head * impact);
      const before = isObj(card.econ) && num(card.econ.budget) ? card.econ.budget : 0;
      plan.payers.push({ owner, count, cost, monthly: (year * head * impact) / 12, currency: typeof card.currency === 'string' ? card.currency : '', before, after: blank ? before : before - cost,
        ...(blank ? { blank } : {}), ...(debt ? { debt } : {}) });
    }
    plan.stamp = JSON.stringify([plan.rows.map((x) => [x.id, x.add.map((a) => [a.typeId, a.count, ...arr(a.embarked).map((e) => [e.typeId, e.count])])]), plan.payers.map((p) => [p.owner, p.cost.toPrecision(6)])]); // tarayicilar arasi yuvarlama farki plani bozmasin
    out[size.key] = plan;
  }
  return out;
}
