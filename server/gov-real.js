// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Gercek ulkelerin resmi verisi, sunucu yani (docs/SPEC-v43.md 2.3).
// Veri pakete gomuludur ve sunucu kendisi okur: istemciden sayi alinmaz, calisirken ag istegi yok.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeGov, normalizeModel } from '../shared/gov.js';
import { realRow, composeReal, takeFill } from '../shared/gov-real.js';
import { econView, rebaseCard, modelAnchors, syncAnchors, openingDeficit, modelOf, debtRateOf, calmCard, calmCtx } from '../shared/econ-link.js';
import { perUsd, cardCurrencyCode, suggestedCurrency } from '../shared/fx.js';

const FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'data', 'ulke-verisi.json');
let data = null;
export function realData(id) {
  if (!data) data = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  return realRow(data, id);
}

// Kartin kaynagi: elindeki topraga gore kurulan ulkede (row.from, shared/land-row.js) deger payla hesaplanmistir
const stampSource = (card, row) => { const { src: _s, from: _f, ...real } = card.real; card.real = { ...real, ...(row.from ? { src: 'pay', from: row.from } : {}) }; }; // eslint-disable-line no-unused-vars

const num = (v) => typeof v === 'number' && Number.isFinite(v);
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

// Yeni ulkenin karti (modelsiz; capalar butun kartlar yerindeyken realModel ile). Kur yoksa ulke dolarla kurulur (2.4). fill: bos alanlar hazir
// tipten dolar (dizi: yalniz o alanlar, FILL_CASH gibi)
export function newRealCard(row, { currency, fx, fill, today }) {
  const rate = currency ? perUsd(fx, currency) : null;
  const usd = !rate;
  const opts = { currency: usd ? 'USD' : currency, perUsd: rate || 1 };
  let { card, dr, oil } = composeReal(row, { ...opts, fill: fill === true }); // eslint-disable-line prefer-const
  if (Array.isArray(fill)) card = takeFill(card, composeReal(row, { ...opts, fill: true }), fill, dr > 0).card;
  stampSource(card, row);
  if (today) card.real.at = today;
  return { card, own: { dr, oil }, usd: usd && currency !== 'USD' };
}
export const realModel = (card, ctx, own) => normalizeModel(modelAnchors(card, ctx, { ...own, fin: 'open' }));

// Kurulmus ulke. refresh: resmi alanlar yenilenir, otekiler ve listeler kalir, yeni denge yazilir (ekrandaki halinden); fill: bos alanlar
// hazir tipten dolar (dizi: yalniz o mansetler), aylik net kotulesmez. Doner: kart ya da null (kartin parasinin kuru yok: yerel tutar yazilamaz)
export function updateRealCard(row, card, { refresh, fill, ctx, today }) {
  ctx = calmCtx(card, ctx); // suren olayin gecici payi ne dolan tutara ne yeni borcun capasina yazilir (SPEC-v42 1)
  const { fx } = ctx;
  let base = card;
  const money = ['budget', 'minWage', 'avgWage', 'debtLimit', 'debtDue', 'debt'].some((k) => isObj(card.econ) && num(card.econ[k]) && card.econ[k] !== 0)
    || num(card.baseIncome) || num(card.baseExpense);
  // parasi secilmemis ya da serbest adla yazilmis kart: tutari yoksa ulkenin kendi parasi (kuru yoksa dolar)
  const own = (suggestedCurrency(card.id, fx) || {}).code;
  const code = cardCurrencyCode(card, fx) || (money ? null : perUsd(fx, own) ? own : 'USD');
  const rate = code ? perUsd(fx, code) : null;
  if (!rate) return null;
  if (refresh) base = rebaseCard(card, ctx);
  const model = modelOf(base);
  const view = econView(calmCard(base), ctx);
  const per = (k, part) => (model && !refresh ? econView({ ...calmCard(base), [k]: 1e6 }, ctx).money.parts[part] / 1e6 || 1 : 1);
  const whole = composeReal(row, {
    base, currency: code, perUsd: rate, official: refresh, fill, unit: fill ? { inc: per('baseIncome', 'inc'), exp: per('baseExpense', 'exp') } : undefined,
  });
  let { card: next, dr, oil, filled } = whole; // eslint-disable-line prefer-const
  if (Array.isArray(fill)) {
    ({ card: next, filled } = takeFill({ ...base, currency: code }, whole, fill, isObj(base.econ) && num(base.econ.debt)));
    dr = null;
  }
  if (refresh) stampSource(next, row);
  if (refresh) delete next.track; // SPEC-v44 3.1: ulke yeni buyukluguyle bastan baslar, gidisi de
  if (refresh && today) next.real.at = today; else if (refresh) delete next.real.at;
  // degisen alanin egilimi yok: yeni deger bir gidisatin sonucu degil
  const at = (c, k) => { const [s, f] = k.split('.'); return f ? (isObj(c[s]) ? c[s][f] : undefined) : c[s]; };
  if (isObj(next.prev)) next.prev = Object.fromEntries(Object.entries(next.prev).filter(([k]) => !refresh || (!next.real.f[k] && at(base, k) === at(next, k))));
  if (!isObj(next.prev) || !Object.keys(next.prev).length) delete next.prev;
  if (!model) return refresh ? { ...next, model: realModel(next, ctx, { dr, oil }) } : next;
  const anc = isObj(model.anc) ? model.anc : {};
  if (refresh) {
    // resmi borcu bilinmeyen ulkede karttaki borc kendi ortalama faiziyle kalir
    const fresh = realModel({ ...next, model }, ctx, { dr: dr ?? (isObj(next.econ) && next.econ.debt > 0 ? debtRateOf(model) : null), oil });
    const { since, last, pin, off, raised } = model;
    // masanin ayarlari kalir: sabitlenen alanlar (pin) ve kapatilan ya da degistirilen dis destek (SPEC-v47 B3)
    next.model = { ...fresh, ...(fresh.anc && num(anc.aid) ? { anc: { ...fresh.anc, aid: anc.aid } } : {}), ...(since ? { since } : {}), ...(pin ? { pin } : {}), ...(off ? { off } : {}), ...(last ? { last } : {}), ...(num(raised) && !next.real.f['econ.debt'] ? { raised } : {}) };
    return next;
  }
  if (!filled.length) return card;
  const debtFilled = filled.includes('econ.debt');
  // yeni dolan tutarlar o gunun degerinde: capa da (syncAnchors) oyle; taban giderin capasi gideriyle ayni oranda
  const ratio = num(anc.exp) && num(card.baseExpense) && card.baseExpense > 0 ? next.baseExpense / card.baseExpense : 1;
  const rated = { ...next, model: { ...model, anc: { ...anc, ...(ratio !== 1 ? { exp: anc.exp * ratio } : {}) } } };
  if (debtFilled) { delete rated.model.debtRate; delete rated.model.anc.dr; if (dr !== null) rated.model.anc.dr = dr; }
  const synced = syncAnchors(card, normalizeGov(rated, card.id), ctx);
  const v = econView(calmCard(synced), ctx);
  // doldurma yeni bir acik dogurmasin: kotulesen net, acilis acigi gibi yeni borcla kapanir
  const gap = openingDeficit({ card: v.card, money: { monthly: Math.min(0, v.money.monthly - Math.min(0, view.money.monthly)) } });
  const a = { ...synced.model.anc, ...(gap ? { fin: (num(anc.fin) ? anc.fin : 0) + gap } : {}) };
  // ilk kez bilinen bantlar (kasa, alim gucu) yeni borctan sonraki haliyle denge sayilir
  const { bands } = econView({ ...calmCard(synced), model: { ...synced.model, anc: a } }, ctx);
  a.b = { ...Object.fromEntries(Object.entries(bands).filter(([, x]) => x !== null)), ...(isObj(anc.b) ? anc.b : {}) };
  return { ...synced, model: { ...synced.model, anc: a } };
}
