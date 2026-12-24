// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Birligin giderinin ekrandaki hali (docs/SPEC-v46.md 1, Ekran): bir
// birligin ya da turun aylik gideri odeyen ulkenin parasiyla, kimin odedigi ve ulkenin ordusunun dokumu. Motorun hesabi (shared/econ-link.js
// flow.armyK) ile ayni sayi: pay x o gunun GSYIH'si / nufus. Yalniz Kriz Masasi: girdisi ham durumdur. Saf modul.
import { armyHead, econView, headNow, modelOf, popOf, upOpen } from './econ-link.js';
import { offMap } from './gov.js';
import { settingsOf, worldInputs } from './world-inputs.js';
import { unitTypesOf } from './army.js';
import { eachUnit, hasUpkeep, headUsd, unitCost, upkeepOf } from './upkeep-cost.js';

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const pos = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);

// Durumun defteri. Doner:
//   payer(owner) -> { owner, currency, per, why }  per: 1 "kisi basi GSYIH kati" yillik giderin aylik tutari; why bossa gider yaziliyor, degilse
//     'card' (ulke durumu yok), 'closed' (bagli ekonomi kapali), 'gdp' (GSYIH ya da nufus girilmemis, oyun hesabina yetecek veri de yok), 'soon' (oyun hesabi gider ilk ay basinda baslar), 'off' ("Savaşın ülkelere etkisi" 0)
//   item(ikon) -> { owner, from, monthly, ...payer }  owner '' ise kimse odemez
//   cost(ikon, owner) -> o ulke odeseydi aylik gideri; type(tur, owner) -> bir birimin aylik gideri
//   army(owner) -> { row: ulke penceresindeki Ordu satiri, sum: haritadaki birliklerin gideri, held: satira yazilmayan pay (eski kart: acilista
//     butcede sayilan; open false: yeni kurallari ilk tarih ilerlemesinde acilacak),
//     rows: [{ typeId, count, monthly }] pahalidan ucuza }
export function upkeepBook(state) {
  const W = worldInputs(state);
  const st = settingsOf(state);
  const fx = isObj(st.fx) ? st.fx : null;
  const govs = isObj(state.govs) ? state.govs : {};
  const types = unitTypesOf(state);
  const payers = new Map();
  const payer = (owner) => {
    if (payers.has(owner)) return payers.get(owner);
    const card = isObj(govs[owner]) && !offMap(state, owner) ? govs[owner] : null;
    const model = card ? modelOf(card) : null;
    const out = { owner, currency: card && typeof card.currency === 'string' ? card.currency : '', per: 0, why: !card ? 'card' : !model ? 'closed' : W.impact > 0 ? '' : 'off', row: 0 };
    if (!out.why) {
      const v = econView({ ...card, id: owner }, { fx, gameDate: st.gameDate, world: W.of(owner) });
      const people = isObj(model.anc) && isObj(model.anc.n) ? pos(model.anc.n['econ.population']) * popOf(model) : 0;
      const gdp = isObj(v.card.econ) ? pos(v.card.econ.gdp) : 0;
      const head = gdp && people ? gdp / people : headNow({ ...card, id: owner }, v); // SPEC-v48, v49: GSYIH'si girilmemis ulkede gelirden ya da oyun hesabindan
      if (!head) out.why = armyHead({ ...card, id: owner }, fx) ? 'soon' : 'gdp'; // soon: gider ilk ay basinda yazilmaya baslar
      else { out.per = (head / 12) * W.impact; out.row = v.money.parts.army || 0; if (v.calc.armyEst) out.est = v.calc.armyEst; }
    }
    payers.set(owner, out);
    return out;
  };
  const cost = (it, owner) => (owner && hasUpkeep(it) ? upkeepOf(it, types, { card: govs[owner] || null, fx }).army * payer(owner).per : 0);
  return {
    payer,
    cost,
    item(it) {
      const { owner, from } = W.index.payerOf(it);
      if (!owner || !hasUpkeep(it)) return { owner, from, monthly: 0, currency: '', why: '' };
      return { ...payer(owner), from, monthly: cost(it, owner) };
    },
    type(type, owner) {
      const head = headUsd(govs[owner] || null, fx);
      return (unitCost(type, head).year / head) * payer(owner).per;
    },
    army(owner) {
      const p = payer(owner);
      const head = headUsd(govs[owner] || null, fx);
      const by = new Map();
      for (const it of state.items || []) if (hasUpkeep(it) && W.index.payerOf(it).owner === owner) eachUnit(it, (id, n) => by.set(id, (by.get(id) || 0) + n));
      const rows = [...by].map(([typeId, count]) => ({ typeId, count, monthly: (count * unitCost(types.get(typeId), head).year * p.per) / head })).sort((a, b) => b.monthly - a.monthly);
      const model = modelOf(govs[owner]);
      const sum = rows.reduce((n, x) => n + x.monthly, 0);
      const open = upOpen(model);
      return { row: p.row, sum, held: open ? (model.anc.mil || 0) * p.per : sum - p.row, open, rows };
    },
  };
}
