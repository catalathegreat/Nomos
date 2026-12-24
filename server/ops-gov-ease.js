// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Borcu yapilandirma (docs/SPEC-v46.md, Y9): gov:ease { id }. Yalniz Kriz Masasi,
// yalniz borcunu odeyemeyen ulkede; tek islem, tek geri al. Dis kalemlerin faizi yariya iner ve vadesi EASE_YEARS uzar (alacakli ulkenin alacagi ayni
// kalemdir: onun aylik faizi de yariya iner), eksi kasa faizi yariya inen ic borca yazilir, ulke o gun yeniden oder sayilir. Butun rakamlar oyun verisidir.
import { normalizeGameDate } from '../shared/schema.js';
import { normalizeGov, fitLedger, isGovKey, treasuryMove, dropPrev } from '../shared/gov.js';
import { econView, modelOf, upOpen, debtRateOf, oweMore, LOAD } from '../shared/econ-link.js';
import { cardCurrencyCode } from '../shared/fx.js';
import { fail, isObj, hasOwn, setTitle } from './ops-helpers.js';
import { putGov, stampGov, checkCaps, govName } from './ops-gov.js';

export const EASE_YEARS = 5;
const num = (v) => typeof v === 'number' && Number.isFinite(v);

function later(due, today) {
  const from = today && today > due ? today : due;
  const [y, m, d] = from.split('-').map(Number);
  return normalizeGameDate(`${String(y + EASE_YEARS).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(m === 2 && d === 29 ? 28 : d).padStart(2, '0')}`) || due;
}

// Yapilandirilmis kart (yazmaz): { card, over: ic borca yazilan eksi kasa }
export function easeCard(card, { fx, today, load = 0 }) {
  const { unpaid: _u, shut: _s, ...model } = card.model; // eslint-disable-line no-unused-vars
  // SPEC-v47 B2: yapilandirilan borcun LOAD.ease puani asan kismi artik yuk sayilmaz: yeniden borc bulunur, istikrarin bedeli kalir
  if (num(model.debtRef) && load > LOAD.ease) model.debtRef = Math.round((model.debtRef + load - LOAD.ease) * 1e6) / 1e6;
  let next = { ...card, model };
  if (Array.isArray(card.loans)) {
    next.loans = card.loans.map(({ late: _l, ...l }) => ({ ...l, ...(num(l.rate) ? { rate: Math.round(l.rate * 5e3) / 1e4 } : {}), ...(l.due ? { due: later(l.due, today) } : {}), ...(today ? { eased: today } : {}) })); // eslint-disable-line no-unused-vars
  }
  const rate = debtRateOf(model);
  if (rate) next.model.debtRate = Math.round(rate * 5e3) / 1e4;
  const over = isObj(card.econ) && num(card.econ.budget) && card.econ.budget < 0 ? -card.econ.budget : 0;
  if (over) {
    const cur = cardCurrencyCode(card, fx);
    next = num(card.econ.debt) ? dropPrev({ ...next, econ: { ...next.econ, debt: Math.round(card.econ.debt + over) } }, 'econ.debt') : oweMore(next, over);
    next = treasuryMove(next, over, { ...(today ? { date: today } : {}), amount: over, ...(cur ? { loan: { k: 'kasa', kind: 'ease', cur, amt: over } } : { note: 'Borç yapılandırıldı / Debt restructured' }) });
  }
  return { card: next, over };
}

export function registerGovEaseOps(H) {
  H['gov:ease'] = { admin: true, fn(s, P, op, r) {
    const old = typeof op.id === 'string' && isGovKey(op.id) && isObj(s.govs) && hasOwn(s.govs, op.id) ? s.govs[op.id] : null;
    if (!old) fail('Ülke durumu bulunamadı', 'Country status not found');
    const fx = isObj(s.settings) ? s.settings.fx || null : null;
    const today = normalizeGameDate(s.settings && s.settings.gameDate);
    const { calc } = econView({ ...old, id: op.id }, { fx, gameDate: today, state: s });
    if (!upOpen(modelOf(old)) || !(calc.defaultMonths || calc.unpaid)) fail('Bu ülke borcunu ödeyebiliyor: yapılandırılacak bir borç yok', 'This country can pay its debt: there is nothing to restructure');
    const { card, over } = easeCard(old, { fx, today, load: calc.debtLoad || 0 });
    const next = fitLedger(stampGov(old, normalizeGov(card, op.id), Date.now()));
    checkCaps(s, old, next);
    putGov(s, op.id, next);
    r.changed.govs.add(op.id);
    r.target = op.id;
    const name = govName(s, op.id);
    setTitle(r, name.tr, name.en);
    r.fields = ['loans'];
    r.data = { gov: next, over };
  } };
}
