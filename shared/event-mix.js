// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Suren olaylarin iki ulkede baska baska islenen etkisi (docs/SPEC-v42.md
// 1.1): birlesmede ve toprak devrinde iki ulkenin tabani hep olaysiz tutarlarla toplanir ya da bolunur; o an ekranda gorulen toplam ise karta
// yazilan payla (model.mix, shared/crises.js crisisMix) yerinde kalir. Pay olayla birlikte soner, olay bitince olaysiz toplam gorunur: kalici iz
// birakmaz. Saf modul: server/gov-join.js ve shared/gov-share.js kullanir. Butun sayilar komitenin kurgusudur.
import { econView, landSize, modelOf } from './econ-link.js';
import { MIX_KEYS, crisisShareAt, mixTill } from './crises.js';
import { shockDay } from './shocks.js';

const num = (v) => typeof v === 'number' && Number.isFinite(v);
const COUP = 'coup';
const PAIRS = 4; // ayni turden bu kadar olaya dek ikiser ikiser de olculur
const STAGES = [['gdp'], ['ex', 'im'], ['inc', 'exp']]; // gelir GSYIH'yi izler: once o yerine oturur

// Ekrandaki tutarlar. Gelir gumrukle birlikte: birlesmede gumruk payi taban gelire katilir (rebaseCard)
export function amounts(v) {
  const E = v.card.econ || {};
  const p = v.money.parts;
  return { gdp: landSize(v) || 0, ex: num(E.exports) ? E.exports : 0, im: num(E.imports) ? E.imports : 0, inc: p.inc + p.tar, exp: p.exp, tar: p.tar };
}
const hasCoup = (card) => !!(card.shocks && card.shocks.crisis && card.shocks.crisis.src === COUP);
const quiet = (card) => (hasCoup(card) ? { ...card, shocks: { ...card.shocks, crisis: { ...card.shocks.crisis, src: undefined } } } : card);

// Bir ulkenin yalniz verilen olaylar (ids) surerken tutarlari: at([]) olaysiz. ctx: econView'un girdileri (olaysiz dunya), crises: worldInputs
// crisesOn sonucu. coup false: darbe sarsintisi olaysiz halde de islenir (toprakla gecmez)
export function eventSide(card, ctx, crises, coup = true) {
  const memo = new Map();
  return {
    card,
    crises,
    at(ids) {
      const key = ids.join();
      if (!memo.has(key)) memo.set(key, amounts(viewWith(card, ctx, crises, ids, coup)));
      return memo.get(key);
    },
  };
}
function viewWith(card, ctx, crises, ids, coup) {
  const pick = (list) => (list || []).filter((c) => ids.includes(c.id));
  const world = { ...ctx.world, crises: crises ? { ...crises, list: pick(crises.list), mix: pick(crises.mix) } : null };
  return econView(!coup || ids.includes(COUP) ? card : quiet(card), { ...ctx, world });
}
// Taraflardan birine dokunan, sonmemis olaylar
export function eventsOf(sides, gameDate) {
  const day = shockDay(gameDate);
  return [...new Set(sides.flatMap((x) => (x.crises ? [...x.crises.list, ...(x.crises.mix || [])] : [])))].filter((c) => crisisShareAt(c, day) > 0);
}

// Kartin olay payi yazilir. ratio(ids) -> { gdp, ex, im, inc, exp }: yalniz o olaylar surerken gorunmesi gereken tutarin olaysizina orani. Her
// olayin payi tek basina bulunur (oteki erken bitince yerinde dursun); ayni turdekilerin (ikiser ikiser de) ve hepsinin birlikte islemesinden kalan fark ayri kayittir. Pay gerekmiyorsa
// kayit yazilmaz. coup false: kartin darbe payi oldugu gibi kalir
export function withMix(card, ctx, crises, list, ratio, coup = true) {
  if (!modelOf(card)) return card;
  const { mix: old, ...model } = card.model;
  const bare = { ...card, model };
  const all = { oil: 0, list: [], ...crises, mix: list };
  const calm = amounts(viewWith(bare, ctx, all, [], coup));
  const day = shockDay(ctx.gameDate);
  const score = coup && hasCoup(card) ? viewWith(bare, ctx, all, [COUP], coup).calc.crisis || 0 : 0;
  const mix = coup ? [] : (old || []).filter((m) => COUP in m.on);
  const on = Object.fromEntries([...list.map((c) => [c.id, crisisShareAt(c, day)]), ...(score ? [[COUP, score]] : [])]);
  const ids = Object.keys(on);
  const kinds = [...new Set(list.map((c) => c.kind))].map((kind) => list.filter((c) => c.kind === kind).map((c) => c.id));
  const pairs = kinds.filter((g) => g.length > 2 && g.length <= PAIRS).flatMap((g) => g.flatMap((x, i) => g.slice(i + 1).map((y) => [x, y])));
  for (const group of [...ids.map((id) => [id]), ...pairs, ...[...kinds, ids].filter((g, i) => g.length > 1 && (g === ids || kinds[i].length < ids.length))]) {
    const want = ratio(group);
    const till = mixTill(list.filter((c) => group.includes(c.id)));
    const by = { on: Object.fromEntries(group.map((id) => [id, on[id]])), ...(till ? { till } : {}) };
    for (const stage of STAGES) {
      const now = amounts(viewWith({ ...bare, model: { ...model, mix: [...mix, by] } }, ctx, all, group, coup));
      for (const k of stage) {
        if (!(calm[k] > 0) || !num(want[k]) || (k === 'gdp' && !num(card.econ && card.econ.gdp))) continue;
        const tar = k === 'inc' ? now.tar : 0;
        const f = (calm[k] * want[k] - tar) / (now[k] - tar);
        if (f > 0 && Number.isFinite(f) && Math.abs(f - 1) > 1e-7) by[k] = Number(Math.min(10, Math.max(0.1, f)).toPrecision(12));
      }
    }
    // ayni turden olaylarin her biri kayitta gecer: sonradan baslayan onlardan ayrilsin (crisisMix)
    if (MIX_KEYS.some((k) => by[k]) || (group.length === 1 && kinds.some((g) => g.length > 1 && g.includes(group[0])))) mix.push(by);
  }
  return mix.some((m) => MIX_KEYS.some((k) => m[k])) ? { ...bare, model: { ...model, mix } } : bare;
}

const each = (fn) => Object.fromEntries(MIX_KEYS.map((k) => [k, fn(k)]));
export const times = (a, f) => each((k) => a[k] * f);
const add = (a, b) => each((k) => a[k] + b[k]);
const mulBy = (a, b) => each((k) => a[k] * b[k]);
const over = (a, b) => each((k) => (b[k] > 0 ? a[k] / b[k] : 1));
const ZERO = Object.freeze(each(() => 0));
// Iki ulkenin birlikte orani (birlesme); b yoksa yalniz a. f: kur
export const ratioOf = (a, b, f) => (ids) => over(...[ids, []].map((x) => (b ? add(a.at(x), times(b.at(x), f)) : a.at(x))));

const CLOSE = 1e-4;
// Toprak devri (shared/gov-share.js): giden pay ekranda verendeki olayli haliyle gecer, toplam yerinde kalir. a, b: iki ulkenin onceki hali
// (eventSide; b yoksa ya da haritaya donuyorsa null), gone: verenin kaybettigi olaysiz tutarlar (kendi parasiyla), factor: kur (null: para gecmedi),
// rest, got: { card, ctx, crises } iki ulkenin yeni hali ya da null. Doner: [veren karti, alan karti]
export function shareMix({ a, b, gone, factor, rest, got, gameDate }) {
  const list = eventsOf(b ? [a, b] : [a], gameDate);
  const ends = [rest, got].map((x) => {
    if (!x || !modelOf(x.card)) return null;
    const { mix: _m, ...model } = x.card.model; // eslint-disable-line no-unused-vars
    return eventSide({ ...x.card, model }, x.ctx, x.crises, false);
  });
  const f = factor ?? 1;
  const left = (ids) => mulBy(gone, over(a.at(ids), a.at([]))); // giden payin olayli tutari
  const want = [(ids) => add(a.at(ids), times(left(ids), -1)), (ids) => add(b ? b.at(ids) : ZERO, times(left(ids), f))];
  // Toprak evine dondu ya da olay iki yapida ayni islediyse iki ulke kendi etkisiyle zaten ayni toplami verir: yalniz yuvarlama farki paylasilir
  const both = (of, ids) => [0, 1].filter((i) => ends[i]).map((i) => times(of(i)(ids), i ? 1 : f)).reduce(add, ZERO);
  const gap = (ids) => over(both((i) => want[i], ids), both((i) => ends[i].at, ids));
  const whole = gap(list.map((c) => c.id));
  const alike = factor !== null && ['gdp', 'inc', 'exp'].every((k) => Math.abs(whole[k] - 1) < CLOSE);
  return [rest, got].map((x, i) => (x && ends[i]
    ? withMix(x.card, x.ctx, x.crises, list, (ids) => (alike ? mulBy(over(ends[i].at(ids), ends[i].at([])), gap(ids)) : over(want[i](ids), want[i]([]))), false) : x && x.card));
}
