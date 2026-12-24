// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Topragin bir kismi el degistirince ya da ulke bolununce ulke
// durumunun paylasilmasi (docs/SPEC-v41.md 4.1-4.4). Saf modul: sunucu (server/gov-share.js) yazimi, istemci (public/js/countries-share.js)
// onizlemeyi ayni islevle kurar. Butun sayilar komitenin kurgusudur.
//
// Kural: veren ulkenin buyuklukleri (nufus, GSYIH, kasa, borc, ticaret, taban gelir ve gider) pay kadar kuculur, capalari da ayni oranda.
// Boylece hicbir oran, derece ya da birikmis gerginlik oynamaz: toprak devri ne sok ne de "Yeni denge" yerine gecer. Alan ulkenin
// gorunen sayilari verenin kaybettigi kadar buyur, onun capalari da kendi oraniyla kayar. Alandaki tesislerin etkisi iki tarafin
// capasina yazilir (kazanilan ya da kaybedilen tesis sarsinti degildir, derecesi yine gorunur).
// SPEC-v46 2: kisiler ve para ayri pay alir (share, money). Topragin kendi ulkesine donen kismi (home) o ulkenin bugunku yapisiyla doner
// (GSYIH'sine gore ne kadar kasa, borc, gelir): verip geri almak iki karti da basa dondurur.
import { settingsOf, worldInputs } from './world-inputs.js';
import { applyEffects, effectsIndex } from './effects.js';
import { econView, deriveFields, modelOf, debtRateOf, debtSpread, aidOf, baseOf, foldRaised, keepLoad, mixDeficit, landGdp, landSize, oldFac, priceOf, riseOf, shareFor, sizeIn, withShare, shiftFac, splitRaised, takeRaised, looseCash } from './econ-link.js';
import { JOIN_MONEY, JOIN_PEOPLE, JOIN_FLOWS, joinFactor, joinLinks, hasMoney, moveFacility } from './gov-join.js';
import { GOV_LIMITS, LEVEL_KEYS, MODEL_BANDS, MODEL_LEVEL_ANCHORS, MODEL_NUM_ANCHORS, MODEL_V43_ANCHORS, govField, isStateKey, levelIndex } from './gov.js';
import { cardCurrencyCode, conv, minorOf } from './fx.js';
import { addShock, shockNow, warFatigue, landShock } from './shocks.js';
import { relationOf } from './units.js';
import { normalizeTies } from './ties.js';
import { outliving, retargetCrises } from './crises.js';
import { amounts, eventSide, shareMix } from './event-mix.js';
import { isShareNote } from './share-entry.js';
import { paySource } from './land-row.js';

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const sig = (v) => Number(v.toPrecision(12));
// Kartta payla bolunecek bir buyukluk var mi (yalniz dereceleri dolu eski kartta yok)
export const hasSizes = (card) => hasMoney(card) || (isObj(card) && isObj(card.econ) && JOIN_PEOPLE.some((k) => num(card.econ[k]) && card.econ[k] > 0));
const cents = (v) => (Math.abs(v) < 1e13 ? Math.round(v * 100) / 100 : Math.round(v));
const whole = (v) => (Math.abs(v) >= 1000 ? Math.round(v) : cents(v));
const PEOPLE = new Set(JOIN_PEOPLE);
// Alanda bilinmeyen buyukluk bilinmez kalir ("bos + 2 milyon" ulkenin nufusu degildir); kasa, borc ve akislar sifirdan baslar
const FROM_ZERO = new Set(['budget', 'debt', 'debtDue']);

// Bir ulkenin toprak kaybi savasla mi ilgili: iki ulkenin taraflari birbirine dusman ya da veren ulkede savas yorgunlugu var
export function warRelated(state, from, into) {
  const W = worldInputs(state);
  const a = W.index.partiesOf(from);
  const b = into ? W.index.partiesOf(into) : [];
  const rel = isObj(state.relations) ? state.relations : {};
  if (a.some((x) => b.some((y) => relationOf(rel, x, y) === 'hostile'))) return true;
  const card = isObj(state.govs) ? state.govs[from] : null;
  return isObj(card) && warFatigue(card, settingsOf(state).gameDate, W.impact) > 0;
}

// ---------------------------------------------------------------- veren: kart ikiye ayrilir

const newKey = (loans) => {
  const taken = new Set(loans.map((l) => l.k));
  const abc = 'abcdefghijklmnopqrstuvwxyz0123456789';
  for (;;) {
    let k = '';
    for (let j = 0; j < 4; j++) k += abc[Math.floor(Math.random() * abc.length)];
    if (!taken.has(k)) return k;
  }
};

// Capalar buyukluklerle ayni oranda: ratio('econ.gdp') -> carpan
function scaleAnchors(anc, ratio) {
  if (!isObj(anc)) return anc;
  const out = { ...anc };
  const by = (o, k, r) => { if (num(o[k]) && num(r) && r > 0) o[k] = sig(o[k] * r); };
  by(out, 'gdp', ratio('econ.gdp'));
  by(out, 'exp', ratio('baseExpense'));
  // kisi basi GSYIH: birligin gideri yeni gelire gore (SPEC-v46 1); gelirden olculmeyen oyun hesabi (SPEC-v49 hd) toprakla oynamaz
  if (!num(anc.hd) || num(anc.inc)) for (const k of ['usd', 'hd']) by(out, k, ratio('econ.gdp') / ratio('econ.population'));
  if (num(anc.fac) && ratio('econ.gdp') > 0) out.fac = sig(anc.fac / ratio('econ.gdp')); // tesislerin acilistaki neti tutar olarak ayni (SPEC-v46 O16)
  if (isObj(anc.n)) {
    out.n = { ...anc.n };
    for (const k of [...JOIN_MONEY, ...JOIN_PEOPLE]) by(out.n, `econ.${k}`, ratio(`econ.${k}`));
  }
  return out;
}

const SIZES = [...JOIN_PEOPLE, ...JOIN_MONEY];
function dropPrev(card, keys) {
  if (!isObj(card.prev)) return;
  const prev = { ...card.prev };
  for (const k of keys) delete prev[`econ.${k}`];
  if (Object.keys(prev).length) card.prev = prev; else delete card.prev;
}

// Tesis etkisinin alana kattigi tutar (or. ihracat +1 milyar): devirde tabanla birlikte kuculmez
function facilityPart(card, contribs) {
  const { explain } = applyEffects(card, contribs);
  return (k) => { const e = explain[`econ.${k}`]; return e && e.applied && num(e.value) && num(e.base) ? e.value - e.base : 0; };
}

// Kartin payi ayrilir. of(alan) -> pay: 'econ.population', 'baseIncome', 'guests'. lent(kalem) -> borc kaleminden giden tutar. money false ise
// yalniz kisi sayilari. Doner: { rest, part }: buyukluklerin toplami girdiyle ayni.
function splitCard(card, of, contribs, { money = true, lent }) {
  const E = isObj(card.econ) ? card.econ : {};
  const rest = { ...card };
  const part = { ...card };
  const a = { ...E };
  const b = { ...E };
  for (const k of money ? SIZES : JOIN_PEOPLE) {
    if (!num(E[k])) continue;
    b[k] = PEOPLE.has(k) ? Math.round(E[k] * of(`econ.${k}`)) : whole(E[k] * of(`econ.${k}`));
    a[k] = cents(E[k] - b[k]);
    if (E[k] >= 0 && a[k] < 0 && k !== 'budget') a[k] = 0; // pay bir birimlik yuvarlamayla butunu asmasin
  }
  if (Object.keys(E).length) { rest.econ = a; part.econ = b; }
  if (money) for (const k of JOIN_FLOWS) {
    if (!num(card[k])) continue;
    part[k] = whole(card[k] * of(k));
    rest[k] = cents(card[k] - part[k]);
  }
  if (money && Array.isArray(card.loans)) {
    rest.loans = [];
    part.loans = [];
    for (const l of card.loans) {
      const x = Number(lent(l).toFixed(minorOf(l.cur)));
      const left = Number((l.amount - x).toFixed(minorOf(l.cur)));
      if (left > 0) rest.loans.push(x ? { ...l, amount: left } : l);
      if (x > 0) part.loans.push({ ...l, amount: x });
    }
    for (const c of [rest, part]) if (!c.loans.length) delete c.loans;
  }
  if (isObj(card.model)) {
    const fac = facilityPart(card, contribs);
    // capa, tesis payi dahil degerle (kartta bos olan kisi sayisinda oteki alanlardan hesaplananla) ayni oranda: sapma ayni kalir
    const d0 = deriveFields(card);
    const ratio = (q, econ) => {
      const d1 = deriveFields({ ...card, econ });
      return (k) => {
        const f = k.slice(5);
        if (!PEOPLE.has(f) && !money) return 1;
        if (k !== 'baseExpense' && num(E[f]) && E[f] + fac(f) > 0 && econ[f] + fac(f) > 0) return (econ[f] + fac(f)) / (E[f] + fac(f));
        return !num(E[f]) && d0[k] > 0 && d1[k] > 0 ? d1[k] / d0[k] : q(k);
      };
    };
    const scaled = (q, econ) => ({ ...card.model, anc: scaleAnchors(card.model.anc, ratio(q, econ)),
      ...(num(card.model.guests) ? { guests: Math.round(card.model.guests * q('guests')) } : {}) });
    rest.model = scaled((k) => 1 - of(k), a);
    part.model = scaled(of, b);
  }
  // GSYIH'si girilmemis ulkede gelir ile buyukluk ayri paylarla ayrilabilir (evine donen toprak): gelir payi kayar, buyukluk yerinde kalir
  const { anc } = isObj(card.model) ? card.model : {};
  if (money && isObj(anc) && num(anc.inc) && !num(E.gdp) && baseOf(card)) {
    const size = (12 * baseOf(card)) / anc.inc;
    const g = of('econ.gdp');
    for (const [c, p] of [[rest, 1 - g], [part, g]]) {
      const even = Math.abs(baseOf(c) / (baseOf(card) * p) - 1) < 1e-9;
      if (p > 0 && baseOf(c) && !even) c.model = { ...c.model, anc: withShare(c.model.anc, shareFor(baseOf(c), size * p, anc.inc)) };
    }
  }
  splitRaised(card, rest, part, money);
  dropPrev(rest, money ? SIZES : JOIN_PEOPLE);
  delete part.prev;
  return { rest, part };
}

export { landSize };
const SHARE_TOP = 0.9999; // haritada kalan ulke nufusunun ve GSYIH'sinin tamamini vermez: oranlari yerinde kalir (server/land.js)

// Kartin alanlarindan giden paylar. Evine donen kisim (home) alanin yapisiyla: alanin GSYIH'si (nufusu) ne kadar buyuyorsa oteki alanlari da
// o oranda. va, vb: iki kartin gorunumu, a, b kartlari. Doner: { of, lent }
function sharesOf(s, { a, b, va, vb, factor, keep }) {
  const top = s.stay ? 1 : SHARE_TOP;
  const pn = clamp(s.share, 0, 1);
  const pg = num(s.money) ? clamp(s.money, 0, 1) : pn;
  const base = (k) => (k === 'guests' || PEOPLE.has(k.slice(5)) ? pn : pg);
  const E = (v) => (isObj(v.card.econ) ? { ...v.card.econ, gdp: landSize(v) ?? undefined } : {});
  const home = s.home && vb && factor !== null ? { people: clamp(s.home[0], 0, pn), money: clamp(s.home[1], 0, pg) } : null;
  const grow = (k, h, f) => (home && E(va)[k] > 0 && E(vb)[k] > 0 ? (E(va)[k] * h * f) / E(vb)[k] : null); // alanin buyume orani
  const gp = grow('population', home && home.people, 1);
  const gm = grow('gdp', home && home.money, factor);
  const back = home && gm !== null && home.money > pg / 2; // toprak evine donuyor: faiz ve acilis acigi da geldigi gibi ayrilir
  const at = (v, c, k) => (k === 'guests' ? (isObj(c.model) ? c.model.guests : null) : k === 'baseIncome' ? v.money.parts.inc : k === 'baseExpense' ? v.money.parts.exp : E(v)[k.slice(5)]);
  const memo = new Map();
  const of = (k) => {
    if (!home) return base(k);
    if (memo.has(k)) return memo.get(k);
    const people = k === 'guests' || PEOPLE.has(k.slice(5));
    const g = people ? gp : gm;
    const [x, y] = [at(va, a, k), at(vb, b, k)];
    let p = base(k);
    if (g !== null && num(x) && num(y) && x !== 0) {
      p += (g * y) / (people ? 1 : factor) / x - (people ? home.people : home.money);
      p = k === 'econ.budget' ? clamp(p, -10, 10) : clamp(p, 0, k === 'econ.population' || k === 'econ.gdp' ? top : 1);
    }
    memo.set(k, p);
    return p;
  };
  // Verenin karisimi degistiyse (baska ulkelerden toprak aldi) alanin yapisiyla ayirmak, kalan az nufusa coktan gitmis is gucunu birakabilir: o zaman
  // is gucu ve alt kalemleri nufusla ayni payla ayrilir, verenin oranlari yerinde kalir
  if (home) {
    const left = (k) => (E(va)[k] || 0) * (1 - of(`econ.${k}`));
    if (left('laborForce') > left('population') || left('employed') > left('laborForce') * 1.001) for (const k of JOIN_PEOPLE) memo.set(`econ.${k}`, of('econ.population'));
  }
  const lent = (l) => {
    if (keep(l)) return 0;
    if (!home || gm === null) return l.amount * pg;
    const same = (b.loans || []).find((x) => sameLoan(x, l));
    return l.amount * (pg - home.money) + Math.min(l.amount * (1 - pg + home.money), same ? same.amount * gm : 0);
  };
  return { of, lent, back, even: !home };
}
// Verende ekranda kalan, ekrandakinin (1 - pay) kadari olsun: alanlar ayri paylarla ayrilinca (home) baglar kalani biraz kaydirir, taban pay
// birkac adimda ona gore bulunur. Ayni payla ayrilan kartta oranlar degismez, duzeltme gerekmez
function splitShown(a, va, { of, lent, even }, ctx, money) {
  const fixed = new Map();
  const at = (v, k) => (k === 'baseIncome' ? v.money.parts.inc : k === 'baseExpense' ? v.money.parts.exp : k === 'econ.gdp' ? landGdp(v) : isObj(v.card.econ) ? v.card.econ[k.slice(5)] : undefined);
  const keys = [...(money ? SIZES : JOIN_PEOPLE).map((k) => `econ.${k}`), ...(money ? JOIN_FLOWS : [])];
  for (let i = 0; ; i++) {
    const { rest, part } = splitCard(a, (k) => fixed.get(k) ?? of(k), ctx.contribs, { money, lent });
    const va2 = econView(rest, ctx);
    let off = false;
    if (!even && i < 5 && modelOf(a)) for (const k of keys) {
      const [was, now] = [at(va, k), at(va2, k)];
      const want = num(was) ? was * (1 - of(k)) : null;
      if (want === null || !(want > 0) || !(now > 0) || Math.abs(now / want - 1) < 1e-7) continue;
      fixed.set(k, clamp(1 - (1 - (fixed.get(k) ?? of(k))) * (want / now), -10, 10));
      off = true;
    }
    if (!off) return { rest, part, va2 };
  }
}
// Evine donen toprakla gelen faiz ve acilis acigi verende kalmaz: gelirken katilan agirlikli ortalama (growCard) ayni agirlikla cozulur.
// moved: verenin kaybettigi, T alanin modeli, E verenin devirden onceki gorunen econ'u
function unmix(rest, moved, T, E, debt) {
  const m = modelOf(rest);
  if (!m || !T || !isObj(m.anc) || !isObj(T.anc)) return rest;
  const off = (x, w, y, v) => (w - v > 0.05 * w ? (x * w - y * v) / (w - v) : x);
  const anc = { ...m.anc };
  for (const k of ['fin', 'tr', 'oil']) {
    const [lo, hi] = MODEL_V43_ANCHORS[k];
    const v = clamp(Number(off(anc[k] || 0, E.gdp || 0, T.anc[k] || 0, moved.gdp || 0).toPrecision(9)), lo, hi);
    if (v) anc[k] = v; else delete anc[k];
  }
  if (num(anc.aid)) anc.aid = clamp(Number(off(anc.aid, E.gdp || 0, aidOf(T), moved.gdp || 0).toPrecision(9)), ...MODEL_V43_ANCHORS.aid);
  const gone = Math.max(0, moved.debt || 0);
  const out = { ...m, anc };
  if (num(m.debtRef) && num(T.debtRef)) out.debtRef = Math.max(0, Number(off(m.debtRef, E.gdp || 0, T.debtRef, moved.gdp || 0).toPrecision(9)));
  if (debt > 0 && gone > 0) {
    if (num(anc.dr) && num(anc.i)) anc.dr = clamp(Number((anc.i + off(debtSpread(m), debt, debtSpread(T), gone)).toPrecision(9)), 0, 100);
    const [ra, rt] = [debtRateOf(m), debtRateOf(T)];
    if (num(m.debtRate) && rt !== null) out.debtRate = Math.round(clamp(off(ra, debt, rt, gone), 0, 100) * 1e4) / 1e4;
  }
  return { ...rest, model: out };
}

// ---------------------------------------------------------------- capa kaymasi: tesisler ve bantlar

// Kartin tesis etkileri dahil degerleri (baglardan once): derece sirasi (kaymasiyla) ve sayilar
function drivers(card, contribs) {
  const derived = deriveFields(card);
  let c = card;
  for (const [k, v] of Object.entries(derived)) { const [s, f] = k.split('.'); c = { ...c, [s]: { ...c[s], [f]: v } }; }
  const { card: eff, explain } = applyEffects(c, contribs);
  const off = isObj(card.model) && isObj(card.model.off) ? card.model.off : {};
  const at = (o, k) => { const [s, f] = k.split('.'); return isObj(o[s]) ? o[s][f] : undefined; };
  return {
    level(k) {
      const base = levelIndex(at(c, k));
      if (base < 0) return null;
      const e = explain[k];
      return clamp(base + (e && e.applied ? Math.trunc(e.sum) : 0) + (Number.isInteger(off[k]) ? off[k] : 0), 0, LEVEL_KEYS.length - 1);
    },
    number: (k) => { const v = at(eff, k); return num(v) ? v : null; },
  };
}

// Sahibi degisen tesislerin etkisi capaya yazilir. Isgal ve abluka sayilmaz: capa tesisin kendi halini tasir, isgalin kaybi devirle biter
function shiftFacilities(card, before, after) {
  if (!modelOf(card) || !isObj(card.model.anc) || JSON.stringify(before) === JSON.stringify(after)) return card;
  const a = drivers(card, before);
  const b = drivers(card, after);
  const anc = { ...card.model.anc };
  const top = LEVEL_KEYS.length - 1;
  const level = (o, at, k) => { const d = (b.level(k) ?? 0) - (a.level(k) ?? 0); if (d && Number.isInteger(o[at])) o[at] = clamp(o[at] + d, 0, top); };
  level(anc, 'stab', 'welfare.stability');
  level(anc, 'cor', 'welfare.corruption');
  for (const at of ['lv', 'lv1']) if (isObj(anc[at])) { anc[at] = { ...anc[at] }; for (const k of MODEL_LEVEL_ANCHORS) if (k in anc[at]) level(anc[at], k, k); }
  const number = (o, at, k) => {
    const x = a.number(k);
    const y = b.number(k);
    if (!num(o[at]) || x === null || y === null || x === y) return;
    const [s, f] = k.split('.');
    const type = govField(s, f).type;
    if (type === 'money' || type === 'count') { if (x > 0 && y > 0) o[at] = sig(o[at] * (y / x)); } else o[at] = sig(o[at] + y - x);
  };
  number(anc, 'i', 'econ.interestRate');
  number(anc, 'pi', 'econ.inflation');
  number(anc, 'tar', 'econ.tariff');
  number(anc, 'gdp', 'econ.gdp');
  if (isObj(anc.n)) { anc.n = { ...anc.n }; for (const k of MODEL_NUM_ANCHORS) if (k in anc.n) number(anc.n, k, k); }
  return { ...card, model: { ...card.model, anc } };
}

// Kasa, issizlik ve borc bantlarinin capaya farki ayni kalir
function shiftBands(card, was, now) {
  if (!modelOf(card) || !isObj(card.model.anc)) return card;
  const old = isObj(card.model.anc.b) ? card.model.anc.b : {};
  const b = { ...old };
  for (const [k, max] of Object.entries(MODEL_BANDS)) {
    if (!num(now[k]) || (k === 'cash' && looseCash(card))) continue;
    b[k] = num(old[k]) && num(was[k]) ? clamp(old[k] + now[k] - was[k], 0, max) : num(old[k]) ? old[k] : now[k];
  }
  return Object.keys(b).length ? { ...card, model: { ...card.model, anc: { ...card.model.anc, b } } } : card;
}

// ---------------------------------------------------------------- alan: gorunen sayilar verenin kaybi kadar buyur

const sameLoan = (a, b) => ['cur', 'rate', 'due', 'from', 'note', 'lender'].every((k) => a[k] === b[k]);

// fresh: haritaya donen ulke; karti kalktigi gunden kalmadir, buyuklukleri gelen topragin kendisi olur. back: toprak evine donuyor. usual: modeli
// olmayan verenin (ulke durumu yok, hesap resmi verisinden) borcunun GSYIH'ye orani: hepsi alisilmis borcudur
function growCard(b, moved, part, factor, vb, ctx, { fresh = false, back = false, usual = null } = {}) {
  const view = (c) => econView(c, ctx);
  const E = isObj(b.econ) ? b.econ : {};
  const model = modelOf(b);
  const target = {};
  const blanks = [];
  const shownOf = (k) => (num(vb.card.econ[k]) ? vb.card.econ[k] : E[k]);
  // verende bilinmeyen alan donen ulkede nufusla ya da GSYIH ile ayni oranda kalir
  const scale = (people) => { const k = people ? 'population' : 'gdp'; return num(moved[k]) && num(E[k]) && shownOf(k) > 0 && (people || factor !== null) ? (moved[k] * (people ? 1 : factor)) / shownOf(k) : 1; };
  for (const k of SIZES) {
    const people = PEOPLE.has(k);
    const add = num(moved[k]) ? (people ? moved[k] : factor === null ? 0 : moved[k] * factor) : 0;
    if (fresh && num(E[k])) { target[k] = num(moved[k]) && (people || factor !== null) ? add : shownOf(k) * scale(people); continue; }
    if (!add || (k === 'debtLimit' && !num(E[k]))) continue;
    if (num(E[k])) target[k] = shownOf(k) + add;
    else if (FROM_ZERO.has(k)) target[k] = add;
    else if (k === 'population' || k === 'gdp') blanks.push(k);
  }
  // gecimlik calisani bilinmeyen verenin calisani onlari da icerir: donen ulkede ayri yazilinca is gucu asilirdi
  if (fresh && num(target.employed) && num(target.subsistence) && num(moved.employed) && !num(moved.subsistence)) target.employed = Math.max(0, target.employed - target.subsistence);
  const flows = factor === null ? {} : Object.fromEntries(JOIN_FLOWS.filter((k) => moved[k] > 0).map((k) => [k, moved[k] * factor]));
  const round = (k, v) => (k === 'budget' ? cents(v) : Math.max(0, PEOPLE.has(k) ? Math.round(v) : whole(v))); // yalniz kasa eksi olur
  // taban degerler: ekrandaki hedefi veren taban, baglar birbirini besledigi icin birkac adimda bulunur
  const base = {};
  const facOf = facilityPart(b, ctx.contribs);
  // ekrandaki = (taban + tesis payi) x baglar; isaret degisirse (eksi kasa) fark dogrudan eklenir
  const solve = (k, from, shown) => {
    const x = from + facOf(k);
    return x > 0 && shown > 0 && target[k] > 0 ? (target[k] / shown) * x - facOf(k) : from + target[k] - shown;
  };
  for (const k of Object.keys(target)) base[k] = num(E[k]) ? solve(k, E[k], shownOf(k)) : target[k];
  const per = (k) => { // tabanin 1 biriminin ekrandaki karsiligi (gelir olcegi, fiyat endeksi)
    if (!model) return 1;
    const at = k === 'baseIncome' ? 'inc' : 'exp';
    if (num(b[k]) && b[k] > 0) return vb.money.parts[at] / b[k];
    return view({ ...b, [k]: 1e6 }).money.parts[at] / 1e6;
  };
  const flowBase = Object.fromEntries(Object.entries(flows).map(([k, v]) => [k, (num(b[k]) && !fresh ? b[k] : 0) + v / (per(k) || 1)]));
  const partOf = (v, k) => v.money.parts[k === 'baseIncome' ? 'inc' : 'exp'];
  if (fresh) for (const k of JOIN_FLOWS) if (num(b[k]) && !(k in flowBase)) flowBase[k] = b[k] * scale(false);
  const loans = Array.isArray(b.loans) && !(fresh && factor !== null) ? b.loans.map((l) => ({ ...l })) : [];
  if (factor !== null) for (const l of part.loans || []) {
    const hit = loans.find((x) => sameLoan(x, l));
    if (hit) { hit.amount = Number((hit.amount + l.amount).toFixed(minorOf(l.cur))); continue; }
    if (loans.length < GOV_LIMITS.loans) { loans.push({ ...l, k: loans.some((x) => x.k === l.k) ? newKey(loans) : l.k }); continue; }
    const local = conv(l.amount, l.cur, cardCurrencyCode(b, ctx.fx) || '', ctx.fx); // 40 kalem dolu: kalemsiz borca katilir
    if (local !== null) { target.debt = (target.debt ?? (num(E.debt) ? E.debt : 0)) + local; base.debt = (base.debt ?? (num(E.debt) ? E.debt : 0)) + local; }
  }
  const memo = new Map(); // kartta bos olup oteki alanlardan hesaplanan kisi sayilari
  const derivedOf = (c) => { if (!memo.has(c)) memo.set(c, deriveFields(c)); return memo.get(c); };
  const build = () => {
    const econ = { ...E };
    for (const [k, v] of Object.entries(base)) econ[k] = round(k, v);
    const c = { ...b, ...(Object.keys(econ).length ? { econ } : {}) };
    for (const [k, v] of Object.entries(flowBase)) c[k] = whole(v);
    if (loans.length) c.loans = loans; else delete c.loans;
    if (!model) return c;
    const ratio = (k) => {
      if (k === 'baseExpense') return num(b[k]) && b[k] > 0 ? (c[k] ?? b[k]) / b[k] : 1;
      const f = k.slice(5);
      const of = (card, o) => (num(o[f]) ? o[f] + facOf(f) : num(derivedOf(card)[k]) ? derivedOf(card)[k] : 0);
      const was = of(b, E);
      const now = of(c, econ);
      return now > 0 && was > 0 ? now / was : 1;
    };
    const anc = scaleAnchors(model.anc, ratio);
    if (isObj(anc)) {
      if (!num(anc.exp) && num(c.baseExpense) && c.baseExpense > 0) anc.exp = c.baseExpense;
      if (num(econ.debtDue) && !(num(E.debtDue) && E.debtDue > 0)) anc.n = { ...(anc.n || {}), 'econ.debtDue': econ.debtDue };
    }
    c.model = { ...model, anc };
    return c;
  };
  let card = build();
  if (model) for (let i = 0; i < 6; i++) {
    const seen = view(card);
    const v = seen.card.econ || {};
    let off = false;
    for (const [k, add] of Object.entries(flows)) {
      const [want, now] = [add + (num(b[k]) && !fresh ? partOf(vb, k) : 0), partOf(seen, k)];
      if (!(want > 0) || !(now > 0) || Math.abs(now / want - 1) < 1e-7) continue;
      flowBase[k] *= want / now;
      off = true;
    }
    for (const k of Object.keys(target)) {
      const gap = target[k] - (num(v[k]) ? v[k] : target[k]);
      if (Math.abs(gap) <= Math.max(1, Math.abs(target[k]) * 1e-9) || !num(v[k])) continue;
      base[k] = solve(k, base[k], v[k]);
      off = true;
    }
    if (!off) break;
    card = build();
  }
  if (model && num(moved.guests) && moved.guests >= 1) card.model = { ...card.model, guests: Math.round((num(model.guests) && !fresh ? model.guests : 0) + moved.guests) };
  dropPrev(card, Object.keys(target));
  // SPEC-v43 3: gelen ekonominin acigi da kendi payiyla yeni borcla kapanir
  // SPEC-v48: GSYIH'si girilmemis alan gelen topragin buyuklugu kadar buyur (gelir payi ona gore kayar): acilis acigi, dis destek ve birligin ucreti tutarca yerinde
  const byFlow = !!vb.flow.bulk && factor !== null && moved.size > 0;
  let cut = false; // gelir payi sinirina takildi: buyukluk tutmaz
  if (byFlow) {
    const was = sizeIn(vb);
    const now = (fresh ? 0 : was) + moved.size * factor;
    const size = now / (priceOf(model) * riseOf(model));
    const { usd, hd, ...anc } = withShare(card.model.anc, shareFor(baseOf(card), size, model.anc.inc));
    cut = Math.abs((12 * baseOf(card)) / anc.inc / size - 1) > 1e-6;
    card.model = { ...card.model, anc: withShare({ ...anc, usd: num(usd) ? sig((usd * now) / was) : undefined, hd: num(hd) ? sig((hd * now) / was) : undefined }, anc.inc) };
  }
  let loaded = false; // alisilmis borc agirlikla bulundu
  if (model && isObj(model.anc) && factor !== null && (byFlow ? !fresh : moved.gdp > 0) && !back) {
    const side = (m, gdp, debt) => ({ model: m, gdp, debt });
    const [ga, gb] = byFlow ? [sizeIn(vb), moved.size * factor] : [(vb.card.econ && vb.card.econ.gdp) || 0, moved.gdp * factor];
    const mix = mixDeficit(side(model, ga, E.debt), side(modelOf(part), gb, (moved.debt || 0) * factor));
    if (Object.values(mix).some((x) => x !== null)) card.model = { ...card.model, anc: { ...card.model.anc, ...mix } };
    // SPEC-v47 B2: topragin getirdigi borc yeni borc degildir, alisilmis borca GSYIH ile agirlikli katilir
    const theirs = isObj(part.model) ? part.model.debtRef : usual;
    loaded = num(model.debtRef) && num(theirs) && ga > 0 && !cut;
    if (loaded) card.model = { ...card.model, debtRef: Number(((model.debtRef * ga + theirs * gb) / (ga + gb)).toPrecision(9)) };
  }
  // ic borcun ortalama faizi iki borcun tutariyla agirlikli (birlesmedeki kural)
  const db = factor === null || !num(moved.debt) ? 0 : Math.max(0, moved.debt) * factor;
  if (model && db > 0 && !back) {
    const da = num(E.debt) ? Math.max(0, E.debt) : 0;
    const ra = debtRateOf(model) ?? (num(E.interestRate) ? E.interestRate : null);
    const rb = debtRateOf(modelOf(part)) ?? (isObj(part.econ) && num(part.econ.interestRate) ? part.econ.interestRate : null) ?? ra;
    if (ra !== null && rb !== ra) card.model = { ...card.model, debtRate: Math.round(((da * ra + db * rb) / (da + db)) * 1e4) / 1e4 };
  }
  // haritaya donen ya da yeniden olculen ulkede "basindan beri alinan borc" da oteki tutarlar gibi: gelen payinki, verende bilinmiyorsa GSYIH ile ayni oranda. Verenin
  // borcu biliniyorsa (0 da olsa) donen ulkeninki onun icindedir, kartinda ikinci kez kalmaz
  if (fresh && factor !== null && model && num(model.raised)) {
    const { raised, ...rest } = card.model;
    const left = num(part.model && part.model.raised) || num(moved.debt) ? 0 : sig(raised * scale(false));
    card.model = left ? { ...rest, raised: left } : rest;
  }
  return { card: takeRaised(card, part, factor), blanks, loaded };
}

// Kartin buyuklukleri verilen nufus ve GSYIH'ye getirilir (server/land.js gov:remap): kisiler nufusla, para GSYIH ile ayni oranda; capalar da,
// hicbir oran ya da derece oynamaz. Borc kalemleri sozlesmedir, kalir. want: { population, gdp | null }
export function fitCard(card, { population, gdp }, ctx) {
  const c = foldRaised(card);
  const contribs = ctx.world ? ctx.world.contribs : null;
  const full = { ...ctx, contribs };
  const view = econView(c, full);
  return { ...growCard(c, { population, ...(gdp ? { gdp } : {}) }, {}, gdp ? 1 : null, view, full, { fresh: true, back: true }).card, ...(c.loans ? { loans: c.loans } : {}) };
}

// ---------------------------------------------------------------- devir

const ledgerRow = (date, amount, note) => ({ ...(date ? { date } : {}), amount, note: note.slice(0, GOV_LIMITS.ledgerNote) });
const withRow = (card, row) => { card.ledger = [...(Array.isArray(card.ledger) ? card.ledger : []), row].slice(-GOV_LIMITS.ledger); };

// Yeni devletin karti: verenin payi. Dereceler, oranlar, para birimi, vergi ve harcama, gizlilik ve bagli ekonomi gecer; kisiler,
// partiler, iliskiler, kasa hareketleri ve notlar eski devletindir. whole: butun ulke yeni devlete gecti; ordusu, baglari ve siyasi
// sarsintisi da onundur
function bornCard(part, id, date, whole) {
  const { delegation: _d, visibility: _v, updatedAt: _u, currencyNote: _c, extra: _e, relations: _r, regions: _g, cabinet: _k, parties: _p, security: _s, events: _ev, // eslint-disable-line no-unused-vars
    ledger: _l, notes: _n, prev: _pr, shocks, settleCarry: _sc, real, track, land: _la, ...rest } = part; // eslint-disable-line no-unused-vars
  const card = { ...rest, id, ...(real ? { real: whole || !isObj(real) ? real : paySource(real, part.id) } : {}), ...(whole && track ? { track } : {}) }; // SPEC-v46 3.2: kaynagi eski devletin verisi; SPEC-v44: gecmisi yok
  if (isObj(card.econ)) { card.econ = { ...card.econ }; for (const k of SIZES) if (typeof card.econ[k] === 'string') delete card.econ[k]; }
  if (isObj(shocks) && (whole || shocks.war)) card.shocks = whole ? shocks : { war: shocks.war };
  if (!card.settledThrough && date) card.settledThrough = date;
  if (isObj(card.model)) {
    const { last: _la, mix, ...model } = card.model; // eslint-disable-line no-unused-vars
    if (whole && mix) model.mix = mix; // SPEC-v50: suren olaylari da gecer (retargetCrises)
    if (isObj(model.anc)) {
      const { sup: _su, m: _m, cut, gain, ...anc } = model.anc; // eslint-disable-line no-unused-vars
      const { mil: _mi, ...own } = anc; // eslint-disable-line no-unused-vars
      if (whole) model.anc = { ...anc, ...(num(cut) ? { cut } : {}), ...(num(gain) ? { gain } : {}) };
      // yeni devletin butcesinde ordu yok: dogunca ona baglanan taraf gideriyle gelir (SPEC-v46 0). v41 kapisi acik olmayan ulkeden dogan
      // kart verenle birlikte ilk tarih ilerlemesinde acilir
      else model.anc = num(anc.army) ? { ...own, army: 0, up: 1 } : anc;
    }
    card.model = model;
  }
  return card;
}

// Tek devir. state: { settings | session.settings, govs, items, ... }; s: normalizeShare sonucu; note: { from, into } defterdeki adlar.
// s'nin kayda gitmeyen alanlari (server/land.js, SPEC-v46 2): money (GSYIH ve para payi; yoksa share), home [kisi, para] payin alanin kendi
// topragi olan kismi, stay: verenin karti oldugu gibi kalir (haritada yok), fresh: alan haritaya donuyor. left: kalkan verenin bu islemde
// onceki paylardan artan karti (toplam korunsun; cevaptaki left bu paydan sonra artan). giver: from yerine okunacak
// hesap karti (sahipsiz toprak), komiteye yazilmaz. into '' ise toprak sahipsiz kalir.
// Doner: null (degisen yok) ya da { from, into, govs: { id: yeni kart }, items (yeni dizi), facilities: [id], card: veren karti paylasildi,
//   paid: [gideri artik into'ya bagli birlik], receiver: alan karti buyudu ya da dogdu, links: butun ulke yeni devlete gecince { factions, parties, govs, ties } (baglari da gecer), money: para paylasildi, noRate, secret, blanks, est: alanin GSYIH'sine gelirden olculen pay katildi, joined: GSYIH'si bos alanin buyuklugu gelirinden olculebiliyor, shock, factor,
//   moved: { population, gdp, budget, debt } (verenin parasiyla, verilen; debt yalniz ic borc), owed: verilen butun borc (dovizli kalemler dahil), had, got: alanin onceki ve gelen [nufus, GSYIH] degeri (kendi parasiyla) }
export function sharePlan(state, s, { note = {}, world = null, giver = null, left = null } = {}) {
  const { from, into } = s;
  const settings = settingsOf(state);
  const fx = isObj(settings.fx) ? settings.fx : null;
  const gameDate = typeof settings.gameDate === 'string' && settings.gameDate ? settings.gameDate : undefined;
  const govs = isObj(state.govs) ? state.govs : {};
  const src = giver || left || govs[from];
  const a = isObj(src) ? { ...foldRaised(src), id: giver ? giver.id : from } : null;
  const stay = s.whole || s.stay || !!giver;
  const b = isObj(govs[into]) ? { ...govs[into], id: into } : null;
  const born = !b && s.born === true;
  // alanda kart yoksa kurun onemi yok: yalniz veren azalir
  const factor = a && b ? joinFactor(a, b, fx) : a ? 1 : null;
  const noRate = !!(a && b) && factor === null && hasMoney(a);
  const money = !!a && factor !== null;
  const wanted = new Set(s.items || []);
  const facilities = [];
  const paid = []; // butun ulke yeni devlete gecince gideri ona elle bagli birlikler de (SPEC-v46 1)
  const items = (Array.isArray(state.items) ? state.items : []).map((it) => {
    if (born && s.whole && it && it.payer === from) { paid.push(it.id); it = { ...it, payer: into }; }
    if (!it || !wanted.has(it.id) || !isObj(it.economy) || it.economy.owner !== from) return it;
    facilities.push(it.id);
    const next = moveFacility(it, into, b && a ? factor : null);
    if (next.economy.state === 'occupied' || next.economy.state === 'blockaded') { const { state: _st, ...economy } = next.economy; return { ...next, economy }; } // eslint-disable-line no-unused-vars
    return next;
  });
  if (!a && !facilities.length) return null;
  // SPEC-v42: pay olaysiz degerlerden bulunur; suren olaylarin gecici payi iki ulkenin tabanina yazilmasin
  const calm = (st) => { const { crises, ...rest } = settingsOf(st); return crises ? { ...st, settings: rest } : st; };
  const W = world || worldInputs(calm(state));
  const ctxOf = (id, w) => ({ fx, gameDate, world: w.of(id), contribs: w.of(id).contribs, facilityNets: w.of(id).facilityNets });
  const out = { from, into, govs: {}, items, facilities, paid, card: !!a, receiver: !!(a && (b || born)), money, noRate, secret: false, blanks: [], shock: 0, factor, moved: {}, owed: 0, had: null, got: null };
  const ctxA = a ? ctxOf(from, W) : null;
  const ctxB = b ? ctxOf(into, W) : null;
  const va = a ? econView(a, ctxA) : null;
  const vb = b ? econView(b, ctxB) : null;
  // SPEC-v47 A4, SPEC-v50: taban hep olaysiz tutarla bolunur. Suren olay iki ulkeyi baska baska etkiliyorsa giden pay ekranda olayli haliyle gecer ve
  // toplam yerinde kalir; fark olayla birlikte biter (asagida withMix). Butun topragi verip kalkan ulkede de gecerli; silinen ulkenin yalniz kendi
  // olayi onunla biter (retargetCrises), geliri olaysiz doner
  const { crises } = settings;
  const full = a && !s.whole && !giver && into && Array.isArray(crises) ? worldInputs(state) : null;
  const sideA = full ? eventSide(a, ctxA, full.crisesOn(from, a, stay && isStateKey(from) ? outliving(crises, from) : crises), false) : null;
  const sideB = full && b ? eventSide(b, ctxB, full.crisesOn(into, b), false) : null;
  let gone = null; // verenin kaybettigi olaysiz tutarlar
  let cardA = a;
  let cardB = b;
  if (a) {
    // alanin karti yoksa giden pay haritadan cikar; baska bir ulkenin alacagi onunla birlikte kaybolmaz
    const shares = sharesOf({ ...s, stay }, { a, b, va, vb, factor, keep: (l) => l.lender === into || (!b && !born && isObj(govs[l.lender])) });
    const { rest, part, va2 } = splitShown(a, va, shares, ctxA, money);
    const moved = {};
    const [ea, eb] = [va, va2].map((v) => (isObj(v.card.econ) ? { ...v.card.econ, gdp: landGdp(v) } : {}));
    for (const k of SIZES) if (num(ea[k]) && num(eb[k])) moved[k] = ea[k] - eb[k];
    if (money) { moved.baseIncome = va.money.parts.inc - va2.money.parts.inc; moved.baseExpense = va.money.parts.exp - va2.money.parts.exp; }
    if (isObj(a.model) && num(a.model.guests)) moved.guests = a.model.guests - (rest.model.guests || 0);
    out.owed = num(va.calc.totalDebt) ? Math.max(0, va.calc.totalDebt - (num(va2.calc.totalDebt) ? va2.calc.totalDebt : 0)) : 0;
    out.moved = { ...Object.fromEntries(['population', 'gdp', 'budget', 'debt'].filter((k) => num(moved[k]) && moved[k]).map((k) => [k, moved[k]])) };
    if (money) moved.size = num(moved.gdp) ? moved.gdp : (landSize(va) || 0) - (landSize(va2) || 0); // SPEC-v48: GSYIH'si girilmemis verende gelirden olculen
    cardA = shares.back ? unmix(rest, { ...moved, gdp: moved.size }, modelOf(b), { ...ea, gdp: landSize(va) }, isObj(a.econ) && num(a.econ.debt) ? a.econ.debt : 0) : rest;
    // Geri getirilen ulkenin kartindaki alisilmis borc kalktigi gunundur, birlesme onu sifirlamisti: agirlikla cozulemez. Kalan ulkenin yuku ayni kalir
    if (s.fresh === true && shares.back && !stay && num(a.model && a.model.debtRef)) cardA = keepLoad({ ...cardA, model: { ...cardA.model, debtRef: a.model.debtRef } }, va, va2);
    const cash = isObj(a.econ) && num(a.econ.budget) && money ? cents(a.econ.budget - rest.econ.budget) : 0;
    if (cash) withRow(cardA, ledgerRow(gameDate, -cash, note.into ? `Toprak devri / Territory transfer: ${note.into}` : 'Toprak devri / Territory transfer'));
    if (sideA) { const [x, y] = [va, va2].map(amounts); gone = Object.fromEntries(Object.keys(x).map((k) => [k, money ? Math.max(0, x[k] - y[k]) : 0])); }
    // SPEC-v49: GSYIH'si girilmemis ulkenin topragi, GSYIH'si bilinen ulkeye gelirinden olculen buyukluguyle katilir
    const est = !!b && money && !num(moved.gdp) && moved.size > 0 && isObj(b.econ) && num(b.econ.gdp);
    if (est) moved.gdp = moved.size;
    out.joined = !!b && money && num(moved.gdp) && !(isObj(b.econ) && num(b.econ.gdp)) && landSize(vb) > 0; // ulke butunuyle katilinca alanin kendi payi da olculebilir (server/gov-join.js)
    out.est = est || (!!b && num(moved.gdp) && moved.gdp > 0 && isObj(b.econ) && num(b.econ.gdp) && Array.isArray(a.est));
    if (b) {
      const grown = growCard(b, moved, part, factor, vb, ctxB, { fresh: s.fresh === true, back: !!shares.back, usual: va.calc.debtRatio });
      const now = isObj(vb.card.econ) ? { ...vb.card.econ, gdp: landGdp(vb) } : {};
      out.had = s.fresh ? [0, 0] : [num(now.population) ? now.population : null, landSize(vb)];
      out.got = [num(moved.population) ? moved.population : 0, factor !== null && moved.size > 0 ? moved.size * factor : 0];
      cardB = grown.card;
      // SPEC-v48: ikisinden birinin GSYIH'si girilmemisse de toprakla gelen borc yeni borc degildir: agirligi bulunamayan alanin yuku ayni kalir
      if (money && !grown.loaded && (vb.flow.bulk || va.flow.bulk) && num(cardB.model && cardB.model.debtRef)) cardB = keepLoad(cardB, vb, econView(cardB, ctxB));
      if (out.est) cardB = { ...cardB, est: ['econ.gdp'] };
      out.blanks = grown.blanks;
      const add = cents((isObj(cardB.econ) && num(cardB.econ.budget) ? cardB.econ.budget : 0) - (isObj(b.econ) && num(b.econ.budget) ? b.econ.budget : 0));
      if (add) withRow(cardB, ledgerRow(gameDate, add, note.from ? `Toprak devri / Territory transfer: ${note.from}` : 'Toprak devri / Territory transfer'));
      // gizli ekonomi alanin toplamindan okunmasin (birlesmedeki kural)
      const hid = (Array.isArray(a.secret) ? a.secret : []).filter((k) => (k === 'econ' || k === 'ledger') && !(Array.isArray(b.secret) && b.secret.includes(k)));
      if (hid.length) { cardB = { ...cardB, secret: [...(Array.isArray(b.secret) ? b.secret : []), ...hid] }; out.secret = hid.includes('econ'); }
    } else if (born) {
      cardB = bornCard(part, into, gameDate, s.whole === true);
      if (cash) withRow(cardB, ledgerRow(gameDate, cash, note.from ? `Kuruluş / Founding: ${note.from}` : 'Kuruluş / Founding'));
    }
    if (stay) { out.left = cardA; cardA = a; } // butun toprak gitti: ulke haritadan kalkar, karti birlesmedeki gibi oldugu yerde kalir
  }
  // tesisler gectikten sonra: etkileri iki tarafin capasina, bantlarin farki yerinde
  const next = { ...state, items, govs: { ...govs, ...(cardA && !giver ? { [from]: cardA } : {}), ...(cardB ? { [into]: cardB } : {}) } };
  if (Object.hasOwn(next, 'world')) delete next.world;
  if (born && s.whole) {
    const ties = Array.isArray(settings.ties) ? normalizeTies(settings.ties.map((t) => ({ ...t, a: t.a === from ? into : t.a, b: t.b === from ? into : t.b }))) : null;
    const crises = Array.isArray(settings.crises) ? retargetCrises(settings.crises, (id) => (id === from ? into : id)) : null;
    out.links = { ...joinLinks(state, from, into), ties, crises };
    next.factions = out.links.factions;
    Object.assign(next.govs, Object.fromEntries(out.links.govs));
    if (ties) next.settings = { ...settings, ties };
  }
  const bare0 = effectsIndex(state.items);
  const bare1 = effectsIndex(items);
  if (facilities.length) {
    if (cardA && !stay) cardA = shiftFacilities(cardA, bare0.get(from) || null, bare1.get(from) || null);
    if (cardB) cardB = shiftFacilities(cardB, (b ? bare0.get(into) : bare0.get(from)) || null, bare1.get(into) || null);
  } else if (born && cardB) cardB = shiftFacilities(cardB, bare0.get(from) || null, null);
  if (cardA && !giver) next.govs[from] = cardA;
  if (cardB) next.govs[into] = cardB;
  const W2 = (cardA && modelOf(cardA)) || (cardB && modelOf(cardB)) ? worldInputs(calm(next)) : null;
  const netsOf = (w, id) => w.of(id).facilityNets;
  const old = a && !giver ? oldFac(a, netsOf(W, from)) : 1;
  if (W2 && cardA && !stay) cardA = shiftFac(cardA, netsOf(W, from), netsOf(W2, from), old);
  if (W2 && cardB && !(born && s.whole)) cardB = shiftFac(cardB, b ? netsOf(W, into) : null, netsOf(W2, into), old);
  if (W2 && cardA && !stay) cardA = shiftBands(cardA, (va || econView(cardA, ctxOf(from, W))).bands, econView(cardA, ctxOf(from, W2)).bands);
  if (W2 && cardB) cardB = shiftBands(cardB, (b ? vb : va).bands, econView(cardB, ctxOf(into, W2)).bands);
  if (a && b) {
    // yorgunluk kisi basinadir: gelen nufus kendi yorgunluguyla gelir (bantlardan sonra: bu bir sarsintidir, capaya yazilmaz)
    const pa = out.moved.population > 0 ? out.moved.population : 0;
    const pb = isObj(b.econ) && num(b.econ.population) ? Math.max(0, b.econ.population) : 0;
    const war = shockNow(b, 'war', gameDate);
    const mixed = pb > 0 ? (shockNow(a, 'war', gameDate) * pa + war * pb) / (pa + pb) : war;
    if (Math.abs(mixed - war) > 1e-6 && modelOf(b)) {
      const { war: _w, ...keep } = isObj(b.shocks) ? b.shocks : {}; // eslint-disable-line no-unused-vars
      const { shocks: _sh, ...bare } = cardB; // eslint-disable-line no-unused-vars
      cardB = addShock(Object.keys(keep).length ? { ...bare, shocks: keep } : bare, 'war', mixed, gameDate);
    }
  }
  if (gone) {
    const W3 = worldInputs(calm({ ...next, govs: { ...next.govs, ...(cardA && !stay ? { [from]: cardA } : {}), ...(cardB ? { [into]: cardB } : {}) } }));
    const end = (card, id) => ({ card, ctx: ctxOf(id, W3), crises: full.crisesOn(id, null) });
    const [x, y] = shareMix({ a: sideA, b: s.fresh ? null : sideB, gone, factor, rest: stay ? null : end(cardA, from), got: cardB ? end(cardB, into) : null, gameDate });
    if (!stay) cardA = x;
    if (cardB) cardB = y;
  }
  if (a && s.shock && !stay && modelOf(cardA)) { out.shock = landShock(clamp(s.share, 0, 1)); cardA = addShock(cardA, 'crisis', out.shock, gameDate, 'land'); }
  if (a && !stay) out.govs[from] = cardA;
  if (cardB && cardB !== b) out.govs[into] = cardB;
  return out;
}

// Devirler islenmis durum (onizleme: yayin bekleyen devirlerden sonra ulkelerde ne kalir). Hicbir sey yazmaz
export function afterShares(state, shares) {
  let st = state;
  for (const s of shares) {
    if (isShareNote(s)) continue; // masanin notu: payi yayinda haritadan bulunur
    const r = sharePlan(st, s);
    if (!r) continue;
    const { factions, govs, ties, crises } = r.links || {};
    st = { ...st, items: r.items, govs: { ...st.govs, ...(govs ? Object.fromEntries(govs) : {}), ...r.govs },
      ...(factions ? { factions } : {}), ...(ties || crises ? { settings: { ...settingsOf(st), ...(ties ? { ties } : {}), ...(crises ? { crises } : {}) } } : {}) };
  }
  return st;
}
