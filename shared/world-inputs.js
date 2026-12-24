// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Bagli ekonominin haritadan gelen girdileri (docs/SPEC-v41.md 3,
// 4.5, 4.6, 5.4): tesis etkileri ve netleri (isgal ve abluka dahil), ordu, ulkeler arasi baglar ve alacaklar. Sunucu (oyun tarihi, delege
// gorunumu) ve Kriz Masasinin istemcisi ayni islevi kullanir; girdiler islem ya da cizim basina bir kez kurulur:
//   const W = worldInputs(state); econView(card, { fx, gameDate, world: W.of(owner) })
// Saf modul: karta, ikona ve ayara hicbir sey yazmaz. state: sunucunun oturumu ya da istemcinin durumu (ayarlar state.session.settings'te).
import { effectsIndex, facilityCondition } from './effects.js';
import { baseToday, facilityNet, NO_SIEGE } from './economy.js';
import { offMap } from './gov.js';
import { joinFactor } from './gov-join.js';
import { cardCurrencyCode, conv } from './fx.js';
import { normalizeBalance, haversineKm } from './strike.js';
import { relationOf } from './units.js';
import { canSeeEntity, inParties, isAdmin } from './visibility.js';
import { partyCountryIndex } from './party-country.js';
import { armyIndex, isUnitItem, powerOf, unitTypesOf } from './army.js';
import { upkeepAt, upkeepIndex, NO_UPKEEP } from './upkeep-cost.js';
import { tradeShift } from './ties.js';
import { crisesOf } from './crises.js';

export const OCCUPY_KM = 15; // dusman kara birligi tesise bu kadar yakinsa
export const BLOCKADE_KM = 100; // dusman gemisi limana bu kadar yakinsa
const OIL_KINDS = new Set(['oil', 'gas']);
export const BLOCKADE_PORT_STEPS = 2; // butun limanlari abluka altindaki ulkede liman erisimi bu kadar basamak dusuk sayilir

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const arr = (v) => (Array.isArray(v) ? v : []);
const num = (v) => typeof v === 'number' && Number.isFinite(v);

export const settingsOf = (state) => (isObj(state && state.settings) ? state.settings
  : isObj(state && state.session) && isObj(state.session.settings) ? state.session.settings : {});
// "Savaşın ülkelere etkisi" (denge ayarlari): 0 kapali, 1 hazir, en cok 2
export const impactOf = (state) => normalizeBalance(state && state.balance).economyImpact;
// v41 baglari yalniz ordu capasi yazilmis bagli kartta calisir; v41 oncesi kartta capa ilk tarih ilerlemesinde yazilir (ekran sicramasin)
export const isAnchored = (card) => isObj(card) && isObj(card.model) && card.model.v === 1 && isObj(card.model.anc) && num(card.model.anc.army);

// a'nin ekonomik buyuklugunun payi: GSYIH_a / (GSYIH_a + GSYIH_b), ayni paraya cevrilmis. Bilinmiyorsa null
export function tieWeight(cardA, cardB, fx) {
  const ga = isObj(cardA) && isObj(cardA.econ) ? cardA.econ.gdp : null;
  const gb = isObj(cardB) && isObj(cardB.econ) ? cardB.econ.gdp : null;
  if (!num(ga) || !num(gb) || !(ga > 0) || !(gb > 0)) return null;
  const f = joinFactor(cardA, cardB, fx);
  return f === null ? null : Math.round(((ga * f) / (ga * f + gb)) * 1000) / 1000;
}

// Alacakli ulke -> [{ id: borclu, loan, idle? }] (iki kart da haritada ve var; borclunun islenebilen, yani kuru bilinen kalemleri). idle: borclu
// borcunu odeyemiyor, faiz gelmiyor (SPEC-v46 Y9)
export function lenderIndex(state) {
  const { fx } = settingsOf(state);
  const govs = isObj(state && state.govs) ? state.govs : {};
  const out = new Map();
  for (const [id, card] of Object.entries(govs)) {
    if (!isObj(card) || !Array.isArray(card.loans) || offMap(state, id)) continue;
    for (const loan of card.loans) {
      const to = isObj(loan) ? loan.lender : null;
      if (typeof to !== 'string' || to === id || !isObj(govs[to]) || offMap(state, to)) continue;
      const code = cardCurrencyCode(card, fx);
      if (!code || conv(1, loan.cur, code, fx) === null) continue;
      if (!out.has(to)) out.set(to, []);
      out.get(to).push({ id, loan, ...(isObj(card.model) && card.model.unpaid > 0 ? { idle: true } : {}) });
    }
  }
  return out;
}

const pointOf = (it) => {
  const c = it && it.geometry && it.geometry.coordinates;
  return Array.isArray(c) && num(c[0]) && num(c[1]) ? { lat: c[1], lng: c[0] } : null;
};

// Ulkenin gozu: kin(taraf, silahli) -> 'foe' | 'friend' | '' (muttefik de friend). Ateskesteki taraf da 'foe': tuttugu yeri birakmamistir;
// silahli (abluka) sorulunca yalniz Dusman iliskisi sayilir. sees(birlik): delegasyonundaki her giris goruyor mu (delegasyon
// yoksa evet), none: ulkenin tarafi yok. Isgal, abluka (siegeOf) ve il isgali (server/land-occupied.js) ayni kurali okur
export function sidesOf(state, index = partyCountryIndex(state)) {
  const relations = isObj(state.relations) ? state.relations : {};
  const govs = isObj(state.govs) ? state.govs : {};
  const layers = new Map(arr(state.layers).map((l) => [l.id, l]));
  const profiles = arr(state.profiles).filter((p) => isObj(p) && !isAdmin(p));
  const sides = new Map();
  const sideOf = (owner) => {
    if (sides.has(owner)) return sides.get(owner);
    const own = index.partiesOf(owner);
    const card = govs[owner];
    const members = isObj(card) && isObj(card.delegation) ? profiles.filter((p) => inParties(card.delegation, p)) : [];
    const kin = [new Map(), new Map()];
    const out = {
      none: !own.length,
      kin(f, armed = false) {
        const m = kin[armed ? 1 : 0];
        if (!m.has(f)) {
          const rel = own.map((p) => relationOf(relations, f, p));
          m.set(f, own.includes(f) ? 'friend' : rel.includes('hostile') ? 'foe' : rel.includes('ally') ? 'friend' : !armed && rel.includes('ceasefire') ? 'foe' : '');
        }
        return m.get(f);
      },
      sees: (it) => members.every((p) => canSeeEntity(p, it, layers.get(it.layerId))),
    };
    sides.set(owner, out);
    return out;
  };
  return { layers, sideOf };
}

// Isgal ve abluka (4.5, 4.6): ordu capasi yazilmis kartlarin (ve watch'takilerin) tesisleri. Doner:
//   { map: Map(tesis kimligi -> 'occupied' | 'blockaded'), hidden: [{ id, owner, condition }] (sahibinin delegasyonunun gormedigi birlik
//   yuzunden sayilmayanlar: masaya oneri), seenBy(profile, id): izleyicinin kendi gordukleri de ayni sonucu veriyor mu,
//   doubt: Map(tutulan sayilan tesis -> sahibinin delegasyonunun gormedigi savunan birlikler): hepsi sayilsa tesis tutulmazdi (SPEC-v49 P-1; masaya),
//   by(id, hidden): tesisi tutan (hidden: gizlilerle birlikte tutacak) dusman birliklerin kimlikleri; yalniz masanin ekrani icin }
// Sayilan birlik: sahibinin delegasyonundaki her girisin gordugu; delegasyon yoksa hepsi.
export function siegeOf(state, { index = partyCountryIndex(state), watch = [] } = {}) {
  const none = { map: new Map(), hidden: [], doubt: new Map(), seenBy: () => true, by: () => [] };
  const govs = isObj(state && state.govs) ? state.govs : {};
  const watched = new Set([...Object.keys(govs).filter((id) => isAnchored(govs[id]) && !offMap(state, id)), ...watch]);
  const facilities = watched.size ? arr(state && state.items).filter((it) => it && it.type === 'marker' && isObj(it.economy) && watched.has(it.economy.owner)
    && it.economy.nearby !== false && !NO_SIEGE.has(it.economy.kind) && ['ok', 'damaged'].includes(facilityCondition(it)) && pointOf(it)) : [];
  if (!facilities.length) return none;
  const types = unitTypesOf(state);
  const { layers, sideOf } = sidesOf(state, index);
  // enleme gore sirali: her tesis yalniz kendi enlem seridindeki birliklere bakar
  const units = arr(state.items).filter(isUnitItem).map((it) => ({ it, at: pointOf(it), land: powerOf(it, types, 'land'), sea: powerOf(it, types, 'sea') }))
    .filter((u) => u.at && (u.land || u.sea)).sort((a, b) => a.at.lat - b.at.lat);
  const near = (f, side, km) => {
    const s = sideOf(f.economy.owner);
    const out = [];
    if (s.none) return out;
    const at = pointOf(f);
    const span = km / 111;
    let i = 0;
    for (let hi = units.length; i < hi;) { const mid = (i + hi) >> 1; if (units[mid].at.lat < at.lat - span) i = mid + 1; else hi = mid; }
    for (; i < units.length && units[i].at.lat <= at.lat + span; i++) {
      const u = units[i];
      const kin = u[side] ? s.kin(u.it.factionId, side === 'sea') : '';
      if (kin && haversineKm(at, u.at) <= km) out.push({ ...u, kin, seen: s.sees(u.it) });
    }
    return out;
  };
  const held = (list, side) => {
    let foe = 0;
    let friend = 0;
    for (const u of list) if (u.kin === 'foe') foe += u[side]; else friend += u[side];
    return foe > friend;
  };
  const out = { map: new Map(), hidden: [], doubt: new Map(), seenBy: null, by: null };
  const why = new Map(); // tesis -> { side, list }
  const behind = new Map(); // gizli birlikle tutulan tesis -> liste
  for (const f of facilities) {
    const tests = [['occupied', 'land', near(f, 'land', OCCUPY_KM)], ...(f.economy.kind === 'port' ? [['blockaded', 'sea', near(f, 'sea', BLOCKADE_KM)]] : [])];
    const hit = tests.find(([, side, l]) => held(l.filter((u) => u.seen), side));
    if (hit) { out.map.set(f.id, hit[0]); why.set(f.id, { side: hit[1], list: hit[2].filter((u) => u.seen) }); }
    if (hit && !held(hit[2], hit[1])) out.doubt.set(f.id, hit[2].filter((u) => !u.seen && u.kin !== 'foe' && u[hit[1]]).map((u) => u.it.id));
    const real = tests.find(([, side, l]) => l.some((u) => !u.seen) && held(l, side));
    if (real && (!hit || (hit[0] === 'blockaded' && real[0] === 'occupied'))) {
      out.hidden.push({ id: f.id, owner: f.economy.owner, condition: real[0] });
      behind.set(f.id, real[2].filter((u) => u[real[1]]));
    }
  }
  out.by = (id, hidden = false) => ((hidden ? behind.get(id) : why.has(id) ? why.get(id).list : null) || []).filter((u) => u.kin === 'foe').map((u) => u.it.id);
  out.seenBy = (profile, id) => {
    const w = why.get(id);
    return !!w && held(w.list.filter((u) => canSeeEntity(profile, u.it, layers.get(u.it.layerId))), w.side);
  };
  return out;
}

// Il isgali (SPEC-v46 2): dusman kara gucunun, sahibinin ve muttefiklerinin gucunden buyuk oldugu iller. Haritayi okuyan kisim disaridadir
// (il sinirlari ve agirliklari): sunucuda server/land-occupied.js, Kriz Masasinin ekraninda sunucudan gelen liste (public/js/held-watch.js).
// Satir: { code: il, owner, holder: elinde tutan ulke ya da '', party: en guclu dusman taraf, units: [dusman birlik], share: ilin, sahibinin
// GSYIH'sindeki payi (0-1), usd: ilin resmi GSYIH'si ($), lost: sahibinin delegasyonu da goruyor (kayip islenir), gain: [geliri alan ulke] (kendi delegasyonunun gordugune gore),
// tag?: sahibinin delegasyonunun gordugu tutanin renk etiketi, doubt?: ili gercekte kimse tutmuyor [{ id: eksik gordugu icin oyle sanan ulke,
// units: gormedigi savunan birlikler }]; yalniz masanin ekrani okur }
let readHeld = null;
export function linkLandHeld(fn) { readHeld = typeof fn === 'function' ? fn : null; }
const HOLD_SHARE = 0.5; // tutan ulkenin aldigi kisim; kalani kimsenin
// Tutan ulke illerden en cok kendi gelirinin yarisini toplar: yoksa uc zengin il tutan fakir ulkenin kasasi bir yilda 28 katina cikiyordu
const HOLD_MAX = 0.5;
const TAX_GUESS = 0.15 / 12; // geliri girilmemis ulkenin aylik geliri yerine: GSYIH'nin yuzde on besi
const incomeOf = (card) => baseToday(card, 'baseIncome'); // ulkenin bugunku aylik taban geliri
const gdpOf = (card) => (isObj(card) && isObj(card.econ) && num(card.econ.gdp) && card.econ.gdp > 0 ? card.econ.gdp : 0);
// Sahibinin bu ilden alamadigi aylik vergi, kendi parasiyla
export const heldTax = (state, row) => incomeOf(isObj(state && state.govs) ? state.govs[row.owner] : null) * row.share;
export const heldRows = (state, index = partyCountryIndex(state)) => (readHeld && impactOf(state) > 0 ? readHeld(state, index) : []);
// Doner: Map(ulke -> { lost: vergi gelirinin alinamayan payi (0-1), gain: tuttugu illerden aylik gelir (kendi parasiyla), n: elinden cikan il sayisi,
// held: tuttugu il sayisi, lostAt, heldAt: [il kodu], by?: { [il]: tutanin renk etiketi } })
export function landHeld(state, index, rows = heldRows(state, index)) {
  const out = new Map();
  const govs = isObj(state && state.govs) ? state.govs : {};
  const at = (id) => { if (!out.has(id)) out.set(id, { lost: 0, gain: 0, n: 0, held: 0, lostAt: [], heldAt: [] }); return out.get(id); };
  for (const row of rows) {
    if (row.lost) { const x = at(row.owner); x.lost = Math.min(1, x.lost + row.share); x.n += 1; x.lostAt.push(row.code); if (row.tag) x.by = { ...x.by, [row.code]: row.tag }; }
    for (const id of row.gain) { const x = at(id); x.held += 1; x.heldAt.push(row.code); }
  }
  for (const [id, gain] of heldGains(rows, (x) => govs[x], settingsOf(state).fx)) at(id).gain = gain;
  return out;
}
// Tutan ulke -> illerden aylik geliri (kendi parasiyla). cardOf(id): o gunku kart; zaman katmani (shared/econ-time.js) her ay basinda yeniden sorar
export function heldGains(rows, cardOf, fx) {
  const out = new Map();
  const code = (id) => (isObj(cardOf(id)) ? cardCurrencyCode(cardOf(id), fx) : '');
  // Ekonomisi gizli ulkenin gelirini dusmani kendi kazancindan okumasin: il, resmi GSYIH'si ve tutanin kendi vergi oraniyla sayilir
  const hidden = (row) => arr(isObj(cardOf(row.owner)) && cardOf(row.owner).secret).includes('econ');
  const rate = (id) => { const gdp = gdpOf(cardOf(id)); return (gdp && incomeOf(cardOf(id)) / gdp) || TAX_GUESS; };
  const tax = (row, id) => (hidden(row) ? conv((row.usd || 0) * rate(id), 'USD', code(id), fx) : conv(incomeOf(cardOf(row.owner)) * row.share, code(row.owner), code(id), fx)) || 0;
  for (const row of rows) for (const id of row.gain) out.set(id, (out.get(id) || 0) + tax(row, id) * HOLD_SHARE);
  for (const [id, gain] of out) {
    const own = gain ? incomeOf(cardOf(id)) || TAX_GUESS * gdpOf(cardOf(id)) : 0;
    if (own > 0) out.set(id, Math.min(gain, own * HOLD_MAX));
  }
  return out;
}

// Durumun girdileri. Hepsi ilk sorulusta bir kez kurulur. Doner:
//   of(owner) -> { contribs, facilityNets, army (asker esdegeri), upkeep: { army, recruits } (shared/upkeep-cost.js), land (landHeld; yalniz varken), ties: { cut, gain } | null, lends: [{ id, loan }], impact, crises? }  (econView ctx.world)
//   crises (SPEC-v42): yalniz olay varken { list: ulkeye dokunan olaylar, oil: petrol ve gaz tesislerinin aylik neti, mix? }; haritada gizli ulkede yok
//   siege  siegeOf sonucu (gercek hal); condition(item) -> facilityCondition; index  partyCountryIndex; impact
//   key(owner) -> girdilerin metni (iki anlik goruntuyu karsilastirmak icin: server/realtime.js)
// watch: bu sahiplerin tesislerinde de isgal ve abluka aranir (bagli ekonomisi simdi acilan ya da ordu capasi bu islemde yazilan kart)
export function worldInputs(state, { watch = [] } = {}) {
  const st = settingsOf(state);
  const fx = isObj(st.fx) ? st.fx : null;
  const govs = isObj(state && state.govs) ? state.govs : {};
  const items = arr(state && state.items);
  const impact = impactOf(state);
  const memo = {};
  const lazy = (k, fn) => { if (!(k in memo)) memo[k] = fn(); return memo[k]; };
  const byOwner = new Map();
  const ownOf = (owner) => lazy('facilities', () => {
    const m = new Map();
    for (const it of items) {
      if (!it || it.type !== 'marker' || !isObj(it.economy) || typeof it.economy.owner !== 'string' || !it.economy.owner) continue;
      if (!m.has(it.economy.owner)) m.set(it.economy.owner, []);
      m.get(it.economy.owner).push(it);
    }
    return m;
  }).get(owner) || [];
  const W = {
    impact,
    get index() { return lazy('index', () => partyCountryIndex(state)); },
    get siege() { return lazy('siege', () => siegeOf(state, { index: W.index, watch })); },
    get held() { return lazy('held', () => heldRows(state, W.index)); }, // isgal altindaki iller
    condition: (item) => facilityCondition(item, W.siege.map),
    // Ulkeye dokunan suren olaylar ya da null; haritada olup olmadigina bakmaz. mix (SPEC-v50): kartin olay payi kaydinda gecen olaylar
    crisesOn(owner, card, all = st.crises) {
      const list = crisesOf(all, owner);
      const on = isObj(card) && isObj(card.model) && Array.isArray(card.model.mix) ? card.model.mix.flatMap((m) => Object.keys(m.on)) : [];
      const mix = on.length ? arr(all).filter((c) => on.includes(c.id)) : [];
      if (!list && !mix.length) return null;
      const oil = ownOf(owner).reduce((n, it) => (OIL_KINDS.has(it.economy.kind) ? n + Math.max(0, facilityNet(it, W.siege.map)) : n), 0);
      return { list: list || [], oil, ...(mix.length ? { mix } : {}) };
    },
    of(owner) {
      if (byOwner.has(owner)) return byOwner.get(owner);
      const siege = W.siege.map;
      const effects = lazy('effects', () => effectsIndex(items, siege));
      const own = ownOf(owner);
      // masa limani elle de "abluka altinda" sayabilir (economy.state, gizli gemi onerisi)
      const ports = own.filter((it) => it.economy.kind === 'port' && facilityCondition(it) !== 'planned');
      const shut = ports.filter((it) => facilityCondition(it, siege) === 'blockaded');
      let contribs = effects.get(owner) || null;
      // Ablukadaki limanlarin payi kadar liman erisimi duser (hepsi ablukadaysa iki basamak, en az bir). Tesisin kimligiyle gider.
      if (shut.length) {
        const steps = -Math.max(1, Math.round((BLOCKADE_PORT_STEPS * shut.length) / ports.length));
        contribs = [...(contribs || []), { id: shut[0].id, section: 'welfare', key: 'portAccess', amount: steps, factor: 1 }];
      }
      // haritada ve kartli iki ulke arasindaki baglar sayilir
      const here = (id) => isObj(govs[id]) && !offMap(state, id);
      const ties = impact > 0 && Array.isArray(st.ties) && isObj(govs[owner])
        ? tradeShift(owner, st.ties, (t) => (!here(t.a) || !here(t.b) ? null : num(t.w) ? t.w : tieWeight(govs[t.a], govs[t.b], fx)), impact) : null;
      const land = impact > 0 ? lazy('land', () => landHeld(state, W.index, W.held)).get(owner) || null : null;
      const crises = isObj(govs[owner]) && here(owner) ? W.crisesOn(owner, govs[owner]) : null;
      const out = {
        contribs,
        // yeni baglari bu islemde acilan kart: isgal ve abluka oncesi etkiler (shared/econ-link.js openGate)
        ...(siege.size && !isAnchored(govs[owner]) && own.some((it) => siege.has(it.id)) ? { before: lazy('before', () => effectsIndex(items)).get(owner) || null } : {}),
        facilityNets: own.map((it) => facilityNet(it, siege)),
        army: lazy('army', () => armyIndex(state, W.index)).get(owner) || 0,
        upkeep: lazy('upkeep', () => upkeepIndex(state, W.index, fx)).get(owner) || NO_UPKEEP,
        upkeepFor: (head) => upkeepAt(state, W.index, owner, head),
        ...(land ? { land } : {}),
        ties,
        lends: lazy('lenders', () => lenderIndex(state)).get(owner) || [], // borc iki kasali muhasebedir: impact'ten bagimsiz
        impact,
        ...(crises ? { crises } : {}),
      };
      byOwner.set(owner, out);
      return out;
    },
    key(owner) { return JSON.stringify(W.of(owner)); },
  };
  return W;
}
