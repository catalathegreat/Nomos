// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Ulkeden ulkeye para (docs/SPEC-v47.md B1): iki kasada ne olacaginin hesabi.
// Saf modul: pencere (public/js/gov-pay.js) onizler, sunucu (server/ops-gov-pay.js) ayni hesabi yazar. Butun tutarlar oyun verisidir.
//
// Kural: verenin kasasindan dusen tutar, alanin kasasina o gunku kurla girer. Kasasi bos (bilinmeyen) veren, parayi ic borca yazarak verir (yeni
// kurallari acik kart; takviye bedeliyle ayni kural, shared/reinforce.js); kasasi bos alanin kasasi bu tutarla acilir. Kasasi yetmeyen verenin kasasi
// eksiye iner; borc bulabiliyorsa eksi kisim ay baslarinda ic borca cevrilir (shared/econ-time.js).
import { baseOf, cannotPay, econView, modelOf, noLender, upOpen } from './econ-link.js';
import { cardCurrencyCode, conv, perUsd } from './fx.js';
import { blankCash, GOV_LIMITS } from './gov.js';

const num = (v) => typeof v === 'number' && Number.isFinite(v);

// Verenin eksi kalan tutari nasil karsilanir: 'debt' kasasi bos, borca yazilir; 'later' kasa eksiye iner, ay baslarinda borca donusur; 'broke' eksi kasa alti
// aylik geliri asar, ulke ay basinda odeyemez duruma duser; 'alone' borc veren yok ya da ulke zaten odeyemiyor, eksi kasa buyur; 'minus' eski kural, kasa eksiye iner; '' kasa yeter
function shortOf(card, after, ctx) {
  const model = modelOf(card);
  const up = upOpen(model);
  if (blankCash(card) && up) return 'debt';
  if (after >= 0) return '';
  if (!up) return 'minus';
  const { calc, money, bands } = econView({ ...card, econ: { ...card.econ, budget: after } }, ctx); // eksi kasa da borctur: yuku o agirlastirir
  if (calc.unpaid) return 'alone';
  if (cannotPay(after, money.parts.inc || null)) return 'broke';
  if (!num(card.econ && card.econ.gdp) && !baseOf(card)) return 'minus'; // yuk ne GSYIH'ye ne gelire gore olculur (SPEC-v48): eski kural
  return noLender({ shut: model.shut === 1, ancB: model.anc.b || {} }, calc.debtLoad ?? 0, bands.debt) ? 'alone' : 'later';
}

// from, to: { id, card } (ham kart). cur: tutarin parasi. Doner: { ok: true, out, into, rateOut, rateIn, giver: { blank, before, after, short }, taker: { blank,
// before, after } } ya da { ok: false, why: 'currency' | 'rate' | 'amount' | 'small', side?: 'from' | 'to', code? }. before: kasa bossa null
export function planPay({ from, to, amount, cur, fx, ctx = {} }) {
  if (!num(amount) || !(amount > 0) || amount >= GOV_LIMITS.money) return { ok: false, why: 'amount' };
  if (perUsd(fx, cur) === null) return { ok: false, why: 'rate', code: cur };
  const side = {};
  for (const [k, x] of [['from', from], ['to', to]]) {
    const code = cardCurrencyCode(x.card, fx);
    if (!code) return { ok: false, why: 'currency', side: k };
    const v = conv(amount, cur, code, fx);
    if (v === null) return { ok: false, why: 'rate', side: k, code };
    if (!(Math.abs(v) < GOV_LIMITS.money)) return { ok: false, why: 'amount' };
    const local = Math.round(v * 100) / 100;
    if (!local) return { ok: false, why: 'small' };
    side[k] = { local, rate: Number(conv(1, cur, code, fx).toPrecision(12)) };
  }
  const cash = (x) => (num(x.card.econ && x.card.econ.budget) ? x.card.econ.budget : 0);
  const after = cash(from) - side.from.local;
  const short = shortOf({ ...from.card, id: from.id }, after, { fx, ...ctx });
  const blank = [from, to].map((x) => !num(x.card.econ && x.card.econ.budget)); // gercek veri kullanmayan ulkede de: kasa girilmemis
  return {
    ok: true, out: side.from.local, into: side.to.local, rateOut: side.from.rate, rateIn: side.to.rate,
    giver: { blank: blank[0], before: blank[0] ? null : cash(from), after: short === 'debt' ? null : after, short },
    taker: { blank: blank[1], before: blank[1] ? null : cash(to), after: cash(to) + side.to.local },
  };
}
