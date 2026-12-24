// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Ulkeden ulkeye para penceresi (docs/SPEC-v47.md B1) ve dis destek satirinin
// ayari (B3). Yalniz Kriz Masasi; dugmeye basinca iner. Pencere iki kasanin once ve sonrasini sunucunun hesabiyla (shared/gov-pay.js) gosterir.
import { store } from './store.js';
import { op } from './api.js';
import { el, modal, toast, errorMessage } from './ui.js';
import { markLocal, markWrite } from './offline.js';
import { t } from '/shared/i18n.js';
import { planPay } from '/shared/gov-pay.js';
import { cardCurrencyCode } from '/shared/fx.js';
import { currencyByCode } from '/shared/currencies.js';
import { baseToday } from '/shared/economy.js';
import { ownerName, settingsNow } from './gov-names.js';
import { tieTargets } from './gov-ties.js';
import * as M from './gov-model.js';
import * as ST from './gov-stepper.js';
import * as LN from './gov-loans.js';

const num = (v) => typeof v === 'number' && Number.isFinite(v);
const SHARES = Object.freeze([0.001, 0.005, 0.02]); // hazir tutarlar: verenin GSYIH'sinin binde 1, binde 5 ve %2'si
const STEP = Object.freeze({ min: 0, max: null, step: 0.05, big: 0.25, scaled: true });
const RATE = Object.freeze({ min: 0, max: 100, step: 0.25, big: 2, scaled: false });

// Verenin eksi kalan tutari nasil karsilanir (shared/gov-pay.js short)
const SHORT = Object.freeze({
  debt: t('{n}: kasası boş. Para iç borca yazılır, kasa boş kalır.', '{n}: its treasury is empty. The money is added to its domestic debt and the treasury stays empty.'),
  later: t('{n}: kasa yetmiyor. Eksi kalan {v}, ay başlarında iç borca yazılır (her ay en çok bir aylık gelir kadar).', '{n}: the treasury is not enough. The missing {v} becomes domestic debt at the start of each month (at most one month of income a month).'),
  broke: t('{n}: kasa yetmiyor. Eksi kalan {v}, altı aylık geliri aşıyor: ülke ay başında borcunu ödeyemez duruma düşer.', '{n}: the treasury is not enough. The missing {v} is more than six months of income: at the start of the month the country can no longer pay its debt.'),
  alone: t('{n}: kasa yetmiyor ve borç veren yok. Eksi kalan {v} kasada eksi olarak durur.', '{n}: the treasury is not enough and nobody lends to it. The missing {v} stays as a negative treasury.'),
  minus: t('{n}: kasa yetmiyor. Kasa {v} eksiye düşer.', '{n}: the treasury is not enough. It goes negative by {v}.'),
});

// o: { owner, before(): bekleyen alan yazimlari once gitsin }
export function openPayDialog({ owner, before = null }) {
  const raw = () => store.raw;
  const cardOf = (id) => store.rawGov(id);
  const fxNow = () => settingsNow().fx || null;
  const others = tieTargets(raw(), owner);
  const body = el('div.gov-loan-form.gov-pay', {});
  const ed = { open: '', node: null, focus: '' };
  const st = { from: owner, to: others.length === 1 ? others[0].id : '', mode: 'grant', cur: '', curSet: false, amount: null, touched: false, rate: 0, years: null };
  const { gameDate } = settingsNow();
  let ref = null;
  let okBtn = null;
  let busy = false;
  let shown = null; // onizlenen tutar (kutuya yazilan dahil)
  const codeOf = (id) => { const c = id && cardOf(id); return c ? cardCurrencyCode(c, fxNow()) : null; };
  const unitOf = (id) => M.currencyUnit((cardOf(id) || {}).currency || '', fxNow());
  const fxFull = () => LN.loanFx(fxNow(), codeOf(st.from), codeOf(st.to), st.cur); // sunucu eksik baslangic kurunu ayni islemde yazar
  const chips = () => { const c = cardOf(st.from) || {}; return LN.amountChips(c.econ && c.econ.gdp, codeOf(st.from), st.cur, fxFull(), { baseIncome: baseToday(c, 'baseIncome'), shares: SHARES }); };
  const ready = () => { const { values } = chips(); return values[Math.min(1, values.length - 1)]; };
  const pickCur = (c) => { st.cur = c; if (!st.touched) st.amount = ready(); };
  const followGiver = () => pickCur(st.curSet ? st.cur : codeOf(st.from) || st.cur); // masa parayi secmediyse verenin parasi
  pickCur(codeOf(owner) || 'USD');
  ST.bindPress();

  const planNow = (amount = st.amount) => planPay({ from: { id: st.from, card: cardOf(st.from) }, to: { id: st.to, card: cardOf(st.to) }, amount, cur: st.cur, fx: fxFull(), ctx: { gameDate, state: raw() } });
  const why = (p) => {
    const n = p.side ? ownerName(st[p.side]) : '';
    if (p.why === 'currency') return t('{n}: önce para birimini listeden seçin.', '{n}: first choose its currency from the list.', { n });
    if (p.why === 'rate') return t('{c} için kur yok: önce kuru belirleyin.', 'There is no rate for {c}: set the rate first.', { c: p.code });
    return p.why === 'small' ? t('Tutar çok küçük.', 'The amount is too small.') : t('Sıfırdan büyük bir tutar yazın.', 'Enter an amount above zero.');
  };
  // Iki kasa: once ve sonra
  const box = el('div.gov-pay-preview', { role: 'status' });
  const paintPlan = (amount) => {
    shown = amount;
    box.replaceChildren();
    if (![st.from, st.to].every((id) => id && cardOf(id))) { box.append(el('p.gov-reason', {}, t('Öteki ülkeyi seçin.', 'Choose the other country.'))); return false; }
    const p = planNow(amount);
    if (!p.ok) { box.append(el('p.gov-reason', {}, why(p))); return false; }
    const blank = t('boş', 'empty');
    const line = (id, side, sign, v) => el(`div.gov-pay-row${sign < 0 ? '.out' : '.in'}`, { dataset: { side: sign < 0 ? 'from' : 'to' } },
      el('b.gov-pay-name', {}, ownerName(id)), el('span.gov-pay-move', {}, M.signedMoney(sign * v, unitOf(id))),
      el('span.gov-pay-cash', {}, el('span', {}, side.before === null ? blank : M.moneyText(side.before, unitOf(id))), el('span', { 'aria-label': t('sonra', 'then') }, ' → '),
        el(`b${num(side.after) && side.after < 0 ? '.bad' : ''}`, {}, side.after === null ? blank : M.moneyText(side.after, unitOf(id)))));
    box.append(el('p.gov-pay-title', {}, t('Kasalar: önce → sonra', 'Treasuries: before → after')), line(st.from, p.giver, -1, p.out), line(st.to, p.taker, 1, p.into));
    if (p.giver.short) box.append(el('p.gov-note.gov-pay-short', { dataset: { short: p.giver.short } }, SHORT[p.giver.short].replace('{n}', () => ownerName(st.from)).replace('{v}', () => M.moneyText(-(p.giver.after || 0), unitOf(st.from)))));
    if (p.taker.blank) box.append(el('p.gov-note', { dataset: { part: 'opens' } }, t('{n}: kasası boş. Kasası bu tutarla açılır; sonraki aylık açığı önce bu paradan düşer.', '{n}: its treasury is empty. It opens with this amount; the next monthly shortfall is paid from it first.', { n: ownerName(st.to) })));
    if (st.mode === 'loan') {
      box.append(el('p.gov-note', { dataset: { part: 'owes' } }, [t('Borçlu {b}, alacaklı {a}.', '{b} owes the money to {a}.', { a: ownerName(st.from), b: ownerName(st.to) }),
        st.rate ? t('Faiz her ay kendiliğinden ödenir.', 'Interest is paid by itself every month.') : '',
        st.years === null ? t('Vade yok: para kendiliğinden geri ödenmez.', 'No due date: the money is not paid back by itself.') : t('Para vadesinde kendiliğinden geri ödenir.', 'The money is paid back by itself on the due date.')].filter(Boolean).join(' ')));
    }
    box.append(LN.seedNote(fxNow(), [codeOf(st.from), codeOf(st.to), st.cur]) || '');
    return true;
  };

  const paint = () => {
    body.replaceChildren();
    ed.node = null;
    if (!others.length) {
      body.append(el('p.gov-note', {}, t('Önce başka bir ülkenin durumunu oluşturun.', 'First set up the status of another country.')),
        el('div.gov-loan-actions', {}, markLocal(el('button.btn', { type: 'button', dataset: { field: 'gov.pay.cancel' }, onclick: () => ref && ref.close(null) }, t('Kapat', 'Close')))));
      return;
    }
    const chip = (field, text, on, onclick, title = '') => markLocal(el(`button.gov-chip${on ? '.on' : ''}`, { type: 'button', dataset: { field }, 'aria-pressed': on ? 'true' : 'false', title: title || undefined, onclick }, text));
    const group = (name, lab, ...nodes) => el('div.gov-presets', { role: 'group', 'aria-label': name }, el('span.gov-presets-lab', {}, lab), ...nodes);
    // kimden, kime
    const other = st.from === owner ? 'to' : 'from';
    const sel = el('select.input.gov-select', { dataset: { field: 'gov.pay.other' }, 'aria-label': other === 'to' ? t('Alan ülke', 'Receiving country') : t('Veren ülke', 'Giving country') },
      el('option', { value: '' }, t('Ülke seç…', 'Choose a country…')), ...others.map((x) => el('option', { value: x.id }, x.name)));
    sel.value = st[other] || '';
    sel.addEventListener('change', () => { st[other] = sel.value; if (other === 'from') followGiver(); ed.focus = 'gov.pay.other'; paint(); });
    const me = el('b.gov-pay-me', {}, ownerName(owner));
    const side = (lab, node) => el('div.gov-pay-side', {}, el('span.gov-presets-lab', {}, lab), node);
    body.append(el('div.gov-pay-ends', {}, side(t('Veren', 'Gives'), other === 'to' ? me : sel),
      markLocal(el('button.btn.sm.gov-pay-swap', { type: 'button', dataset: { field: 'gov.pay.swap' }, title: t('Yönü çevir', 'Swap direction'), 'aria-label': t('Yönü çevir', 'Swap direction'), onclick: () => { [st.from, st.to] = [st.to, st.from]; followGiver(); ed.focus = 'gov.pay.swap'; paint(); } }, '⇄')),
      side(t('Alan', 'Receives'), other === 'to' ? sel : me)));
    body.append(group(t('Tür', 'Type'), t('tür:', 'type:'), chip('gov.pay.mode.grant', t('Hibe', 'Grant'), st.mode === 'grant', () => { st.mode = 'grant'; paint(); }),
      chip('gov.pay.mode.loan', t('Borç', 'Loan'), st.mode === 'loan', () => { st.mode = 'loan'; paint(); })));
    const curs = [...new Set([codeOf(st.from), codeOf(st.to), 'USD', st.cur].filter(Boolean))];
    body.append(group(t('Para birimi', 'Currency'), t('para:', 'currency:'), ...curs.map((c) => chip(`gov.pay.cur.${c}`, c, st.cur === c, () => { st.curSet = true; pickCur(c); paint(); }, currencyByCode(c) ? currencyByCode(c).name : c))));
    const sym = M.currencyUnit(st.cur, fxNow()) || st.cur;
    body.append(group(t('Tutar', 'Amount'), t('tutar:', 'amount:'), ...chips().values.map((v, i) => chip(`gov.pay.amount.${i}`, M.moneyText(v, sym), st.amount === v, () => { st.amount = v; st.touched = true; paint(); }))));
    const ok = okBtn = el('button.btn.primary', { type: 'button', dataset: { field: 'gov.pay.ok' }, onclick: send }, st.mode === 'loan' ? t('Borç ver', 'Lend') : t('Gönder', 'Send'));
    body.append(LN.valueStepper({
      pre: 'gov.pay.amount', val: 'gov.pay.amount', name: t('Tutar', 'Amount'), shown: M.moneyText(st.amount, sym), unit: sym, value: st.amount, money: true, ed, repaint: paint,
      onStep: (dir, big) => { const n = M.stepValue('money', st.amount, dir, STEP, { big }); if (n === undefined || n <= 0) return false; st.amount = n; st.touched = true; paint(); return true; },
      onSet: (v) => { st.amount = v; st.touched = true; }, onDraft: (v) => { if (num(v)) paintPlan(v); },
    }));
    if (st.mode === 'loan') {
      body.append(group(t('Faiz', 'Interest'), t('yıllık faiz:', 'yearly interest:'), ...[0, ...LN.LOAN_RATES].map((r) => chip(`gov.pay.rate.${r}`, M.percentText(r), st.rate === r, () => { st.rate = r; paint(); }))));
      body.append(LN.valueStepper({
        pre: 'gov.pay.rate', val: 'gov.pay.rate', name: t('Yıllık faiz', 'Yearly interest'), shown: M.percentText(st.rate), unit: t('%/yıl', '%/yr'), value: st.rate, money: false, ed, repaint: paint, downOff: st.rate <= 0, upOff: st.rate >= 100,
        onStep: (dir, big) => { const n = M.stepValue('percent', st.rate, dir, RATE, { big }); if (n === undefined) return false; st.rate = n; paint(); return true; }, onSet: (v) => { st.rate = v; },
      }));
      body.append(group(t('Vade', 'Due date'), t('vade:', 'due:'), ...(gameDate ? LN.LOAN_YEARS.map((y) => chip(`gov.pay.due.${y}`, t('{n} yıl', y === 1 ? '1 year' : '{n} years', { n: y }), st.years === y, () => { st.years = y; paint(); })) : []),
        chip('gov.pay.due.none', t('vadesiz', 'no due date'), st.years === null, () => { st.years = null; paint(); })));
    }
    ok.disabled = busy || !paintPlan(st.amount);
    body.append(box, el('div.gov-loan-actions', {}, markLocal(el('button.btn', { type: 'button', dataset: { field: 'gov.pay.cancel' }, onclick: () => ref && ref.close(null) }, t('Vazgeç', 'Cancel'))), markWrite(ok)));
    LN.restoreFocus(body, ed);
  };
  async function send() {
    if (busy || !LN.settled(ed)) return;
    busy = okBtn.disabled = true; // cift basis parayi iki kez gondermesin
    const due = st.mode === 'loan' && st.years !== null && gameDate ? M.addYears(gameDate, st.years) : '';
    try {
      if (before) await before();
      await op('gov:pay', { from: st.from, to: st.to, amount: st.amount, cur: st.cur, mode: st.mode, ...(st.mode === 'loan' ? { rate: st.rate, ...(due ? { due } : {}) } : {}) });
    } catch (e) { busy = okBtn.disabled = false; toast(errorMessage(e), 'error', 6000); return; }
    if (ref) ref.close(true);
    const p = { a: ownerName(st.from), b: ownerName(st.to), v: M.moneyText(st.amount, M.currencyUnit(st.cur, fxNow()) || st.cur) };
    toast(st.mode === 'loan' ? t('{a}, {b} ülkesine {v} borç verdi. Ctrl+Z geri alır.', '{a} lent {v} to {b}. Ctrl+Z undoes it.', p) : t('{a}, {b} ülkesine {v} gönderdi. Ctrl+Z geri alır.', '{a} sent {v} to {b}. Ctrl+Z undoes it.', p), 'ok');
  }
  paint();
  // pencere acikken oteki masa kasayi oynatabilir: onizleme gunceli gosterir
  const off = store.on('change', () => { if (others.length && !busy) okBtn.disabled = !paintPlan(shown); });
  return modal({ title: t('Başka ülkeye para ver', 'Give money to another country'), body, extraClass: 'gov-loan-modal', actions: [], autoFocusInput: false, onOpen: (ctx) => { ref = ctx; } }).finally(off);
}

// Dis destek (B3): basamaklar GSYIH'nin yillik payi. now: bugunku pay, start: bastaki (masa degistirmediyse ayni)
export function openAidDialog({ owner, now, start }) {
  const pct = (x) => M.percentText(Math.round(x * 1000) / 10);
  let ref = null;
  const go = (share) => async () => {
    try {
      await op('gov:aid', { id: owner, share });
      if (ref) ref.close(true);
      toast(share === 0 ? t('Dış destek kapandı. Açık artık kasadan düşer. Ctrl+Z geri alır.', 'Foreign support is off. The shortfall now comes out of the treasury. Ctrl+Z undoes it.') : t('Dış destek değişti. Ctrl+Z geri alır.', 'Foreign support changed. Ctrl+Z undoes it.'), 'ok');
    } catch (e) { toast(errorMessage(e), 'error', 6000); }
  };
  const top = Math.max(start, now);
  const steps = [...new Set([0, 0.25, 0.5, 0.75, 1, 1.5].map((k) => Math.round(top * k * 1000) / 1000))].filter((x) => x <= 1);
  const near = (a, b) => Math.abs(a - b) < 0.0006;
  const { econ } = (store.govs || {})[owner] || {};
  const bare = !econ || typeof econ.gdp !== 'number'; // SPEC-v48
  const body = el('div.gov-loan-form', {},
    el('p.hint', {}, t('Ülke büyük bir açıkla başladı. Açığın bir kısmını başka ülkeler ve kurumlar karşılar; borca yazılmaz. Pay, yılda GSYİH\'nin kaçta kaçı olduğudur. Açıktan fazlası gelmez.',
      'The country started with a large deficit. Other countries and institutions cover part of it; it is not added to the debt. The share is the yearly part of GDP. Never more than the shortfall comes in.'), bare ? ` ${t('GSYİH girilmediği için tutar gelire göre hesaplanır.', 'GDP is not entered, so the amount is worked out from income.')}` : ''),
    el('div.gov-presets', { role: 'group', 'aria-label': t('Dış destek', 'Foreign support') }, ...steps.map((x) => markWrite(el(`button.gov-chip${near(x, now) ? '.on' : ''}`, { type: 'button', dataset: { field: `gov.aid.${x}` }, 'aria-pressed': near(x, now) ? 'true' : 'false', onclick: go(near(x, start) ? null : x) },
      x === 0 ? t('Kapalı', 'Off') : pct(x))))),
    el('p.gov-note', {}, t('Kapanınca ya da azalınca açık kasadan düşer; kasa bitince iç borca yazılır.', 'When it is off or smaller, the shortfall comes out of the treasury; once that is empty it is added to the domestic debt.')),
    near(now, start) ? null : el('div.gov-loan-actions', {}, markWrite(el('button.btn.sm', { type: 'button', dataset: { field: 'gov.aid.reset' }, onclick: go(null) }, t('Baştaki hâline dön ({v})', 'Back to the start ({v})', { v: pct(start) })))));
  return modal({ title: t('Dış destek (oyun değeri)', 'Foreign support (game value)'), body, extraClass: 'gov-loan-modal', actions: [{ label: t('Kapat', 'Close'), value: null }], autoFocusInput: false, onOpen: (ctx) => { ref = ctx; } });
}
