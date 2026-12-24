// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Ulkeden ulkeye para ve dis destek (docs/SPEC-v47.md B1, B3). Yalniz Kriz Masasi.
//   gov:pay { from, to, amount, cur, mode: 'grant' | 'loan', rate?, due? }  iki kasa, iki defter satiri ve (borcta) kalem tek islemde, tek geri al.
//   gov:aid { id, share: yillik GSYIH payi | null }  acilis aciginin dis destekle kapanan kismi; 0 kapatir, null bastaki haline doner.
// Once dogrulama, sonra yazim. Hesap shared/gov-pay.js'te: pencere ayni sayilari gosterir. Butun rakamlar oyun verisidir.
import { normalizeGameDate } from '../shared/schema.js';
import { normalizeGov, normalizeLoan, fitLedger, isGovKey, offMap, GOV_LIMITS } from '../shared/gov.js';
import { aidOf, modelOf, oweMore, upOpen } from '../shared/econ-link.js';
import { planPay } from '../shared/gov-pay.js';
import { fail, isObj, hasOwn, setTitle } from './ops-helpers.js';
import { addToTreasury, checkCaps, govName, newLoanKey, putGov, seedMissing, stampGov } from './ops-gov.js';
import { fxOf, knownCode, writeFx } from './ops-fx.js';

const UNITS = [[1e12, 'Tn', 'tn'], [1e9, 'Mr', 'bn'], [1e6, 'Mn', 'm']]; // gunlukte okunur tutar
export const AID_MAX = 1; // dis destek yilda en cok GSYIH kadar

const cardOf = (s, id) => (typeof id === 'string' && isGovKey(id) && isObj(s.govs) && hasOwn(s.govs, id) && isObj(s.govs[id]) ? s.govs[id] : null);

// Iki ucun karti ya da hata: haritada olmayan ulkenin kasasi oynamaz
function sides(s, op) {
  if (op.from === op.to) fail('Ülke kendine para veremez', 'A country cannot pay itself');
  return [op.from, op.to].map((id) => {
    const card = cardOf(s, id);
    if (!card) fail('Ülke durumu bulunamadı', 'Country status not found');
    if (offMap(s, id)) { const n = govName(s, id); fail(`${n.tr} haritada yok`, `${n.en} is not on the map`); }
    return { id, card };
  });
}

function refuse(s, plan, op) {
  const n = plan.side ? govName(s, op[plan.side]) : null;
  if (plan.why === 'currency') fail(`${n.tr}: önce para birimini listeden seçin`, `${n.en}: first choose its currency from the list`);
  if (plan.why === 'rate') fail(`${plan.code} için kur yok: önce kuru belirleyin`, `There is no rate for ${plan.code}: set the rate first`);
  if (plan.why === 'small') fail('Tutar çok küçük', 'The amount is too small');
  fail('Tutar sıfırdan büyük bir sayı olmalı', 'The amount must be a number greater than zero');
}

export function registerGovPayOps(H) {
  H['gov:pay'] = { admin: true, fn(s, P, op, r) {
    const [from, to] = sides(s, op);
    if (!['grant', 'loan'].includes(op.mode)) fail('Ödeme türü geçersiz: hibe ya da borç olmalı', 'Invalid payment type: it must be a grant or a loan');
    const fx0 = fxOf(s);
    if (!knownCode(fx0, op.cur)) fail('Para birimi listede yok', 'The currency is not in the list');
    const loans = Array.isArray(to.card.loans) ? to.card.loans : [];
    if (op.mode === 'loan') {
      if (op.rate !== undefined && op.rate !== null && !(typeof op.rate === 'number' && op.rate >= 0 && op.rate <= GOV_LIMITS.loanRate)) fail('Faiz yüzde 0 ile 100 arasında olmalı', 'The interest must be between 0 and 100 percent');
      if (op.due !== undefined && op.due !== null && op.due !== '' && !normalizeGameDate(op.due)) fail('Vade tarihi geçersiz', 'The due date is invalid');
      if (loans.length >= GOV_LIMITS.loans) fail(`Bir ülkede en çok ${GOV_LIMITS.loans} borç kalemi olabilir`, `A country can have at most ${GOV_LIMITS.loans} debt items`);
    }
    const fx = seedMissing(fx0, [op.cur, from.card.currency, to.card.currency]);
    const date = normalizeGameDate(s.settings && s.settings.gameDate);
    const plan = planPay({ from, to, amount: op.amount, cur: op.cur, fx, ctx: { gameDate: date, state: s } });
    if (!plan.ok) refuse(s, plan, op);
    const loan = op.mode === 'loan' ? normalizeLoan({ k: newLoanKey(loans), cur: op.cur, amount: op.amount, rate: op.rate ?? 0, due: op.due || undefined, lender: from.id }) : null;
    const row = (amount, kind, perUsd, who) => ({ ...(date ? { date } : {}), amount, loan: { k: loan ? loan.k : 'hibe', kind, cur: op.cur, amt: op.amount, perUsd, who } });
    const give = row(-plan.out, loan ? 'lend' : 'give', plan.rateOut, to.id);
    // kasasi bos verende para borca yazilir: kasa bos kalir, satir yine defterdedir (tutari 0: kasa oynamadi)
    const paid = plan.giver.short === 'debt'
      ? { ...oweMore(from.card, plan.out), ledger: [...(Array.isArray(from.card.ledger) ? from.card.ledger : []), { ...give, amount: 0 }].slice(-GOV_LIMITS.ledger) }
      : addToTreasury(from.card, -plan.out, give);
    const got = addToTreasury(loan ? { ...to.card, loans: [...loans, loan] } : to.card, plan.into, row(plan.into, loan ? 'take' : 'got', plan.rateIn, from.id));
    const now = Date.now();
    const next = [[from, paid], [to, got]].map(([x, card]) => {
      const done = fitLedger(stampGov(x.card, normalizeGov(card, x.id), now));
      checkCaps(s, x.card, done);
      return [x.id, done];
    });
    // ---- yazim
    for (const [id, card] of next) { putGov(s, id, card); r.changed.govs.add(id); }
    if (fx !== fx0) { writeFx(s, fx); r.changed.session = true; }
    r.target = from.id;
    const [a, b] = [govName(s, from.id), govName(s, to.id)];
    const much = (lang, i) => { const u = UNITS.find((x) => op.amount >= x[0]) || [1, '', '']; return `${(op.amount / u[0]).toLocaleString(lang, { maximumFractionDigits: 1 })}${i === 1 && u[i] ? ' ' : ''}${u[i]} ${op.cur}`; };
    setTitle(r, `${a.tr} → ${b.tr}, ${much('tr-TR', 1)}`, `${a.en} → ${b.en}, ${much('en-GB', 2)}`);
    r.fields = [op.mode];
    r.data = { from: from.id, to: to.id, out: plan.out, into: plan.into, short: plan.giver.short, ...(loan ? { k: loan.k } : {}) };
  } };

  H['gov:aid'] = { admin: true, fn(s, P, op, r) {
    const old = cardOf(s, op.id);
    if (!old) fail('Ülke durumu bulunamadı', 'Country status not found');
    const model = modelOf(old);
    if (!upOpen(model) || (!aidOf(model) && typeof model.anc.aid !== 'number')) fail('Bu ülkenin dış destek satırı yok', 'This country has no foreign support line');
    if (op.share !== null && !(typeof op.share === 'number' && Number.isFinite(op.share) && op.share >= 0 && op.share <= AID_MAX)) fail('Dış destek GSYİH\'nin %0 ile %100\'ü arasında olmalı', 'Foreign support must be between 0% and 100% of GDP');
    const { aid: _a, ...anc } = model.anc; // eslint-disable-line no-unused-vars
    const card = normalizeGov({ ...old, model: { ...model, anc: op.share === null ? anc : { ...anc, aid: op.share } } }, op.id);
    r.target = op.id;
    const name = govName(s, op.id);
    setTitle(r, name.tr, name.en);
    r.fields = [op.share === 0 ? 'off' : 'on'];
    if (aidOf(card.model) === aidOf(model) && ('aid' in card.model.anc) === ('aid' in model.anc)) { r.readOnly = true; r.data = { gov: old }; return; }
    const next = stampGov(old, card, Date.now());
    checkCaps(s, old, next);
    putGov(s, op.id, next);
    r.changed.govs.add(op.id);
    r.data = { gov: next };
  } };
}
