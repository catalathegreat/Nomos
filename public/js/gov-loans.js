// Zorby Map: kurgusal Model BM kriz haritasi. Ulke durumunun borc panosu (docs/SPEC-v39.md 5, 7.4): toplam borc, GSYIH'ye orani,
// dovizli pay, tavan kullanimi, aylik faiz, bu yilin anaparasi; her kalem kendi parasinda (para cipi, yerel karsilik, faiz, vade). Kur
// degisince yerel karsilik ve faiz kendiliginden degisir (hesaplanir, karta yazilmaz). Kriz Masasi "Yeni borç al", "Var olan borcu
// kaydet", "Öde" ve "Kaydı sil" pencerelerini yazi yazmadan cip ve adimlayiciyla kullanir; delege ve gozlemci salt okunur gorur.
// Butun tutarlar komitenin kurgusudur. Zararsiz kod.
import { el, modal, toast, errorMessage, confirmBox } from './ui.js';
import { markLocal, markWrite } from './offline.js';
import { t } from '/shared/i18n.js';
import { conv, perUsd, calibrateRate, minorOf, cardCurrencyCode, FX_BASE } from '/shared/fx.js';
import { currencyByCode, seedRate } from '/shared/currencies.js';
import { baseToday } from '/shared/economy.js';
import * as M from './gov-model.js';
import * as ST from './gov-stepper.js';

const num = (v) => typeof v === 'number' && Number.isFinite(v);
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const sig2 = (v) => (v ? Number(v.toPrecision(2)) : 0);

// Alacakli cipleri (SPEC-v39 3.5)
export const CREDITORS = Object.freeze([
  { label: 'IMF', labelEn: 'IMF' }, { label: 'Dünya Bankası', labelEn: 'World Bank' },
  { label: 'Eurobond', labelEn: 'Eurobond' }, { label: 'Yerel tahvil', labelEn: 'Local bond' },
].map((c) => Object.freeze({ ...c, text: t(c.label, c.labelEn) })));
export const LOAN_RATES = Object.freeze([2, 5, 10, 15]);
export const LOAN_YEARS = Object.freeze([1, 5, 10, 30]);
export const LOAN_SHARES = Object.freeze([0.02, 0.05, 0.1]);
const RATE_RANGE = Object.freeze({ min: 0, max: 100, step: 0.25, big: 2, scaled: false });
const AMOUNT_RANGE = Object.freeze({ min: 0, max: null, step: 0.05, big: 0.25, scaled: true });

// SPEC-v41 5.4: bu ulkenin baska ulkelere verdigi borclar, izleyicinin gordugu kartlardan: [{ id (borclu), loan }]
export function lendsOf(state, owner) {
  const govs = state && isObj(state.govs) ? state.govs : {};
  return Object.entries(govs).flatMap(([id, c]) => (id !== owner && isObj(c) && Array.isArray(c.loans) ? c.loans.filter((l) => isObj(l) && l.lender === owner).map((loan) => ({ id, loan })) : []));
}

// Paranin gosterimi: simge ya da kod
export function symOf(code, fx = null) {
  return M.currencyUnit(code, fx) || code || '';
}
const codeChip = (code, field = '') => el('span.gov-cur-chip', { title: code, dataset: field ? { field } : undefined }, code);

// Kalemin yerel karsiligi ve aylik faizi (econView loans satiri; yoksa kurla)
function loanCalc(L, cardCode, fx, ev) {
  const row = ev && Array.isArray(ev.loans) ? ev.loans.find((x) => x.k === L.k) : null;
  if (row) return row;
  const rate = num(L.rate) ? L.rate : 0;
  const local = cardCode ? conv(L.amount, L.cur, cardCode, fx) : null;
  return { k: L.k, local, monthly: local === null ? null : conv((L.amount * rate) / 1200, L.cur, cardCode, fx) };
}

// "Borç" panosu. o: { card (gosterilen kart; Kriz Masasinda taslak), ev (econView sonucu), fx, gameDate, desk, unit (kartin parasinin
// gosterimi), cardCode (kod ya da null), legacy (eski serbest ad), debtControl (kaleme bolunmemis borcun adimlayicisi; masada),
// onTake(mode), onRepay(L), onRemove(L), onEdit(k, degisiklik), onFx(kod), onPicker() }. Gosterecek bir sey yoksa null.
// Kapali "Borç" bolumunun ozeti: toplam ve GSYIH orani
export function debtHint(card, ev, unit = '', rough = false) {
  const calc = ev && isObj(ev.calc) ? ev.calc : {};
  if (!num(calc.totalDebt)) return '';
  const n = Array.isArray(card && card.loans) ? card.loans.length : 0;
  return [rough ? M.near(M.moneyText(calc.totalDebt, unit)) : M.moneyText(calc.totalDebt, unit), num(calc.debtRatio) ? t('GSYİH oranı {v}', 'debt to GDP {v}', { v: rough ? M.near(M.percentText(Math.round(calc.debtRatio))) : M.percentText(Math.round(calc.debtRatio)) }) : '',
    n ? t('{n} kalem', n === 1 ? '1 item' : '{n} items', { n }) : ''].filter(Boolean).join(' · ');
}

// SPEC-v48: GSYIH'si girilmemis ulkede yukun neye gore olculdugu yazar
const loadText = (by, v) => (by === 'income' ? t('Ek borç yükü: {v} puan. GSYİH girilmediği için gelire göre ölçülür.', 'Extra debt burden: {v} points. GDP is not entered, so it is measured against income.', { v })
  : by === 'expense' ? t('Ek borç yükü: {v} puan. GSYİH ve gelir girilmediği için aylık gidere göre ölçülür.', 'Extra debt burden: {v} points. GDP and income are not entered, so it is measured against monthly spending.', { v })
    : t('Ek borç yükü: GSYİH\'nin {v} puanı.', 'Extra debt burden: {v} points of GDP.', { v }));

export function debtBoard(o) {
  const card = isObj(o.card) ? o.card : {};
  const loans = Array.isArray(card.loans) ? card.loans.filter(isObj) : [];
  const econ = isObj(card.econ) ? card.econ : {};
  const calc = o.ev && isObj(o.ev.calc) ? o.ev.calc : {};
  const lends = Array.isArray(o.lends) ? o.lends : [];
  if (!loans.length && !num(econ.debt) && !num(calc.sinceStart) && !lends.length && !o.desk) return null;
  const unit = o.unit || '';
  const pct = (v) => (o.rough ? M.near(M.percentText(Math.round(v))) : M.percentText(Math.round(v)));
  const sum = (v) => (o.rough ? M.near(M.moneyText(v, unit)) : M.moneyText(v, unit)); // baska ulkenin toplamlari yuvarlanmis gelir (SPEC-v46 O5)
  const box = el('section.gov-debt', { dataset: { part: 'debt' }, 'aria-label': t('Borç', 'Debt') });
  // ozet satiri: toplam, GSYIH'ye orani (ton yazisiyla), dovizli pay
  if (num(calc.totalDebt)) {
    const bits = [el('span.gov-debt-total', {}, t('Toplam {v}', 'Total {v}', { v: sum(calc.totalDebt) }))];
    if (num(calc.debtRatio)) {
      const raw = M.fieldTone('calc', 'debtRatio', calc.debtRatio);
      const tone = num(calc.sinceStart) || (raw === 'good' && isObj(card.real) && !num(econ.debt)) ? 'neutral' : raw; // borcun tamami bilinmiyor: "iyi" denmez (baska ulkenin ekraninda da)
      bits.push(el(`span.gov-debt-ratio.tone-${tone}`, {}, t('GSYİH oranı {v}', 'debt to GDP {v}', { v: pct(calc.debtRatio) }),
        M.toneText(tone) ? ` (${M.toneText(tone)})` : ''));
    }
    if (num(calc.sinceStart)) bits.push(el('span.gov-debt-since', {}, t('{v} komite başından beri alındı', '{v} borrowed since the committee began', { v: sum(calc.sinceStart) })));
    if (num(calc.foreignShare)) bits.push(el('span.gov-debt-share', {}, t('dövizli pay {v}', 'foreign share {v}', { v: pct(calc.foreignShare) })));
    if (calc.debtMissing) bits.push(el('span.gov-debt-miss', {}, t('{n} kalem toplama girmedi (kur yok)', calc.debtMissing === 1 ? '1 item left out (no rate)' : '{n} items left out (no rate)', { n: calc.debtMissing })));
    box.append(el('p.gov-debt-sum', { title: o.rough ? M.ROUGH_NOTE : undefined }, ...bits));
  }
  if (num(calc.debtLimitUse) && num(econ.debtLimit)) {
    const tone = M.fieldTone('calc', 'debtLimitUse', calc.debtLimitUse);
    const w = Math.max(2, Math.min(100, Math.round(calc.debtLimitUse)));
    box.append(el('div.gov-debt-limit', {},
      el(`span.gov-bar.gov-debt-bar.tone-${tone}`, { 'aria-hidden': 'true' }, el('i', { style: { width: `${w}%` } })),
      el('span.gov-debt-limit-text', {}, t('tavan {v} (kullanım {p}{s})', 'limit {v} ({p} used{s})',
        { v: M.moneyText(econ.debtLimit, unit), p: pct(calc.debtLimitUse), s: M.toneText(tone) ? `, ${M.toneText(tone)}` : '' }))));
  }
  const flow = [];
  if (num(calc.interestMonthly) && calc.interestMonthly) flow.push(t('Aylık faiz {v}', 'Monthly interest {v}', { v: sum(calc.interestMonthly) }));
  // SPEC-v40 D-04, E-10: bu yilin anaparasi faizden ayri; kaleme bolunmemis borcun payi yenilenir, kalemlerin vadesi kasadan duser
  const renew = num(calc.renewThisYear) ? calc.renewThisYear : 0;
  const pay = num(calc.dueThisYear) ? calc.dueThisYear - renew : 0;
  if (pay > 0 && !num(calc.unpaid)) flow.push(t('bu yıl ödenecek anapara {v}', 'principal due this year {v}', { v: M.moneyText(pay, unit) }));
  if (renew > 0) flow.push(t('bu yıl yenilenecek {v} (kasadan düşmez)', 'renewed this year {v} (not paid from the treasury)', { v: M.moneyText(renew, unit) }));
  if (flow.length) box.append(el('p.gov-debt-flow', {}, flow.join(' · ')));
  // SPEC-v46 Y9: borcunu odeyemeyen ulke; masada tek dugmeyle yapilandirma
  if (num(calc.defaultMonths) || num(calc.unpaid)) {
    box.append(el('div.gov-debt-default', { role: 'note', dataset: { part: 'default' } }, el('p', {}, num(calc.unpaid)
      ? t('Ülke borcunu ödeyemiyor. Dış faiz ve anapara ertelendi, faiz borca ekleniyor; alacaklılar para almıyor.', 'The country cannot pay its debt. Foreign interest and principal are put off and the interest adds to the debt; lenders receive nothing.')
      : t('Ülke borcunu ödeyemiyor. Böyle sürerse ay başında dış ödemeleri durur.', 'The country cannot pay its debt. If this goes on, its foreign payments stop at the start of the month.')),
    o.desk && !o.legacy ? markWrite(el('button.btn.sm.primary', { type: 'button', dataset: { field: 'gov.loans.ease' }, onclick: () => o.onEase() }, t('Borcu yapılandır', 'Restructure the debt'))) : null));
  }
  // SPEC-v47 B2: alisilmis borcun ustu. Istikrari kasanin bosalmasi degil bu yuk indirir
  if (o.load && num(calc.debtLoad) && calc.debtLoad >= 1) {
    const [a, b] = o.load.steps;
    box.append(el(`p.gov-debt-load.tone-${calc.debtLoad > b || calc.noLender ? 'bad' : calc.debtLoad > a ? 'warn' : 'neutral'}`, { dataset: { part: 'load' } },
      loadText(calc.loadBy, M.amountText(Math.round(calc.debtLoad))), ' ',
      t('{a} puanı geçince istikrar bir, {b} puanı geçince iki basamak iner.', 'Past {a} points stability drops one step, past {b} two.', { a, b }),
      isObj(card.real) && !num(econ.budget) ? '' : ` ${t('{c} puanda borç veren kalmaz.', 'At {c} points nobody lends.', { c: o.load.shut })}`)); // kasasi bos ulkenin acigi hep borca yazilir
  }
  if (calc.noLender) box.append(el('p.gov-debt-load.tone-bad', { dataset: { part: 'noLender' } }, t('Borç veren kalmadı: aylık açık kasadan düşer, kasa eksiye iner.', 'Nobody lends any more: the monthly shortfall comes out of the treasury, which goes negative.')));
  if (num(calc.sinceInterest)) box.append(el('p.gov-note', {}, t('Ek borcun aylık faizi {v}, ay başında borca eklenir.', 'Monthly interest on the extra debt, {v}, is added to the debt at the start of the month.', { v: sum(calc.sinceInterest) })));
  if (o.legacy) {
    box.append(el('p.gov-note', {}, t('Borç almak için önce ülkenin para birimini listeden seçin.', 'To take a loan, first choose the country currency from the list.')));
    if (o.desk && o.onPicker) box.append(markLocal(el('button.btn.sm', { type: 'button', dataset: { field: 'gov.loans.cur' }, onclick: () => o.onPicker() }, t('Para birimini seç', 'Choose the currency'))));
  }
  if (loans.length) {
    const list = el('div.gov-loans', {});
    for (const L of loans) list.append(loanCard(o, L));
    box.append(list);
  }
  if (loans.length && (o.desk || num(econ.debt))) {
    box.append(el('div.gov-debt-rest', {}, el('span.gov-label', {}, t('Kaleme bölünmemiş borç', 'Debt not split into items')),
      // masada tutar adimlayicinin icinde yazar; ikinci kez yazilmaz
      o.desk && o.debtControl && num(econ.debt) ? null : el('span.gov-value.gov-debt-rest-val', {}, num(econ.debt) ? sum(econ.debt) : '–'), o.desk ? o.debtControl || null : null));
  }
  if (lends.length) {
    box.append(el('div.gov-lends', { dataset: { part: 'lends' } }, el('span.gov-label', {}, t('Verilen borçlar', 'Money lent')),
      ...lends.map(({ id, loan }) => markLocal(el('button.gov-lend', { type: 'button', dataset: { field: `gov.lend.${id}.${loan.k}` }, onclick: () => o.onOpen(id) },
        el('span.gov-lend-who', {}, o.nameOf(id)), el('span.gov-lend-amt', {}, M.moneyText(loan.amount, symOf(loan.cur, o.fx))),
        el('span.gov-lend-terms', {}, [t('faiz {v} /yıl', 'interest {v} /yr', { v: M.percentText(num(loan.rate) ? loan.rate : 0) }), loan.due ? t('vade {d}', 'due {d}', { d: M.dueText(loan.due, o.gameDate) }) : '', num(loan.late) ? t('ödenmiyor', 'not being paid') : ''].filter(Boolean).join(' · ')))))));
  }
  if (o.desk && !o.legacy) {
    box.append(el('div.gov-debt-actions', {},
      markWrite(el('button.btn.sm.primary', { type: 'button', dataset: { field: 'gov.loans.take' }, onclick: () => o.onTake('take') }, t('+ Yeni borç al', '+ Take a new loan'))),
      markWrite(el('button.btn.sm', { type: 'button', dataset: { field: 'gov.loans.record' }, onclick: () => o.onTake('record') }, t('+ Var olan borcu kaydet', '+ Record an existing debt')))));
  }
  return box;
}

// Tek kalem karti: alacakli ve not, para cipi, tutar, yerel karsilik (ya da "kur yok"), faiz, vade, aylik faiz; masada dugmeler
function loanCard(o, L) {
  const c = loanCalc(L, o.cardCode, o.fx, o.ev);
  const unit = o.unit || '';
  const k = L.k;
  const title = [L.lender ? o.nameOf(L.lender) : L.from, L.note].filter(Boolean).join(' · ') || t('Borç kalemi', 'Debt item');
  const local = c.local === null || c.local === undefined
    ? el('span.gov-loan-norate', {}, t('kur yok: toplama girmedi', 'no rate: not in the total'),
      o.onFx ? markLocal(el('button.btn.sm.ghost', { type: 'button', dataset: { field: `gov.loans.${k}.fx` }, onclick: () => o.onFx(missingCode(o, L)) }, t('kur belirle', 'set the rate'))) : null)
    : (L.cur !== o.cardCode ? el('span.gov-loan-local', {}, t('≈ {v}', '≈ {v}', { v: M.moneyText(c.local, unit) })) : null);
  const rate = num(L.rate) ? L.rate : 0;
  const rateNode = o.desk
    ? el('span.gov-loan-rate', {}, el('span.gov-loan-lab', {}, t('faiz', 'interest')),
      ST.stepButton({ field: `gov.loans.${k}.rate.down`, dir: -1, name: t('Faiz', 'Interest'), disabled: rate <= 0, icon: '−', onStep: (x) => stepRate(o, L, -1, x) }),
      el('span.gov-loan-val', { dataset: { field: `gov.loans.${k}.rate` } }, M.percentText(rate)),
      ST.stepButton({ field: `gov.loans.${k}.rate.up`, dir: 1, name: t('Faiz', 'Interest'), disabled: rate >= 100, icon: '+', onStep: (x) => stepRate(o, L, 1, x) }),
      el('span.gov-unit', {}, t('/yıl', '/yr')))
    : el('span.gov-loan-rate', {}, t('faiz {v} /yıl', 'interest {v} /yr', { v: M.percentText(rate) }));
  const due = M.dueText(L.due, o.gameDate);
  const node = el('article.gov-loan', { dataset: { loan: k } },
    el('div.gov-loan-head', {}, el('span.gov-loan-title', {}, title), codeChip(L.cur, `gov.loans.${k}.cur`)),
    el('div.gov-loan-amt', {}, el('span.gov-loan-amount', { dataset: { field: `gov.loans.${k}.amount` } }, M.moneyText(L.amount, symOf(L.cur, o.fx))), local),
    el('div.gov-loan-terms', {}, rateNode, el('span.gov-loan-due', { dataset: { field: `gov.loans.${k}.due` } }, due ? t('vade {d}', 'due {d}', { d: due }) : t('vadesiz', 'no due date'))),
    num(c.monthly) && c.monthly ? el('div.gov-loan-int', {}, t('aylık faiz ≈ {v}', 'monthly interest ≈ {v}', { v: M.moneyText(c.monthly, unit) })) : null);
  if (num(L.late)) node.append(el('div.gov-loan-late', {}, t('ödenmeyen faiz {v}, borca eklendi', 'unpaid interest {v}, added to the debt', { v: M.moneyText(L.late, symOf(L.cur, o.fx)) })));
  if (L.eased) node.append(el('div.gov-loan-int', {}, t('{d} tarihinde yapılandırıldı', 'restructured on {d}', { d: M.dueText(L.eased) })));
  if (o.desk) {
    node.append(editBlock(o, L));
    node.append(el('div.gov-loan-btns', {},
      markWrite(el('button.btn.sm', { type: 'button', dataset: { field: `gov.loans.${k}.repay` }, onclick: () => o.onRepay(L) }, t('Öde', 'Repay'))),
      markWrite(el('button.btn.sm.ghost', { type: 'button', dataset: { field: `gov.loans.${k}.remove` }, title: t('Kaydı sil: kasaya dokunmaz', 'Delete the record: the treasury is not touched'), onclick: () => o.onRemove(L) }, t('Kaydı sil', 'Delete record')))));
  }
  return node;
}

// Kalemin kuru eksik parasi (kartin ya da kalemin)
function missingCode(o, L) {
  if (o.cardCode && perUsd(o.fx, o.cardCode) === null) return o.cardCode;
  return L.cur;
}

function stepRate(o, L, dir, x) {
  const next = M.stepValue('percent', num(L.rate) ? L.rate : 0, dir, RATE_RANGE, { big: !!(x && x.big) });
  if (next === undefined) return false;
  o.onEdit(L.k, { rate: next });
  return true;
}

// Vade, alacakli ve not: katlanir "Değiştir" (yazi yalniz notta; tarih ve alacakli ciple)
function editBlock(o, L) {
  const k = L.k;
  const det = el('details.gov-loan-edit', {});
  det.append(el('summary', { dataset: { field: `gov.loans.${k}.editOpen` } }, t('Vade ve alacaklıyı değiştir', 'Change due date and creditor')));
  const dueRow = el('div.gov-presets', { role: 'group', 'aria-label': t('Vade', 'Due date') }, el('span.gov-presets-lab', {}, t('vade:', 'due:')));
  if (o.gameDate) {
    for (const y of LOAN_YEARS) {
      dueRow.append(markWrite(el('button.gov-chip', { type: 'button', dataset: { field: `gov.loans.${k}.due.${y}` }, onclick: () => o.onEdit(k, { due: M.addYears(o.gameDate, y) }) },
        t('{n} yıl', y === 1 ? '1 year' : '{n} years', { n: y }))));
    }
  }
  dueRow.append(markWrite(el('button.gov-chip', { type: 'button', dataset: { field: `gov.loans.${k}.due.none` }, onclick: () => o.onEdit(k, { due: undefined }) }, t('vadesiz', 'no due date'))));
  const fromRow = el('div.gov-presets', { role: 'group', 'aria-label': t('Alacaklı', 'Creditor') }, el('span.gov-presets-lab', {}, t('alacaklı:', 'creditor:')),
    // alacakli bir ulkeyken kurum secmek once ulkeyi kaldirir (faiz ulkeye gitmeyi birakir)
    ...CREDITORS.map((c, i) => markWrite(el(`button.gov-chip${!L.lender && L.from === c.text ? '.on' : ''}`, {
      type: 'button', dataset: { field: `gov.loans.${k}.from.${i}` }, 'aria-pressed': !L.lender && L.from === c.text ? 'true' : 'false',
      onclick: () => (L.lender ? o.onLender(L, null, c.text) : o.onEdit(k, { from: L.from === c.text ? undefined : c.text })),
    }, c.text))),
    lenderSelect(o.lenders, L.lender || '', `gov.loans.${k}.lender`, (id) => o.onLender(L, id || null), L.lender ? o.nameOf(L.lender) : ''));
  const note = el('input.input.gov-input', { type: 'text', maxLength: 120, autocomplete: 'off', dataset: { field: `gov.loans.${k}.note` }, 'aria-label': t('Not', 'Note') });
  note.value = typeof L.note === 'string' ? L.note : '';
  note.addEventListener('change', () => o.onEdit(k, { note: note.value.trim() || undefined }));
  det.append(el('div.gov-loan-edit-body', {}, dueRow, fromRow, el('label.gov-cell', {}, el('span.gov-cell-lab', {}, t('Not', 'Note')), markWrite(note))));
  return det;
}

// Alacakli ulke secici: karti olan ulkeler. Secili ulke listede yoksa (kartsiz) adiyla durur. Secilecek ulke yoksa null
function lenderSelect(list, now, field, onPick, nowName = '') {
  const all = Array.isArray(list) ? list : [];
  if (!all.length && !now) return null;
  const sel = markWrite(el(`select.input.gov-select.gov-lender${now ? '.on' : ''}`, { dataset: { field }, 'aria-label': t('Alacaklı ülke', 'Lending country') },
    el('option', { value: '' }, t('Ülke seç…', 'Choose a country…')),
    ...(now && !all.some((x) => x.id === now) ? [el('option', { value: now }, nowName || now)] : []), ...all.map((x) => el('option', { value: x.id }, x.name))));
  sel.value = now;
  sel.addEventListener('change', () => onPick(sel.value));
  return sel;
}

// ---------------------------------------------------------------- "Yeni borç al" ve "Var olan borcu kaydet" (SPEC-v39 7.4)

// Hazir tutarlar kalemin parasinda (kurla): kartin GSYIH'sinin %2, 5, 10'u; GSYIH yoksa aylik taban gelirin 1, 3, 6 kati; o da yoksa
// 100 bin, 1 milyon ve 10 milyon dolarin karsiligi. Tutar okunur yuvarlanir (iki anlamli basamak), paranin ondaligindan kucuk artik
// olmaz (JPY'de kurus yok) ve cok kucuk ekonomide birbirinin ayni ya da sifir cip cikmaz. Doner { values, rel, by }.
export const LOAN_MONTHS = Object.freeze([1, 3, 6]);
export const LOAN_PLAIN = Object.freeze([1e5, 1e6, 1e7]);
export function amountChips(gdp, cardCode, cur, fx, { baseIncome, shares = LOAN_SHARES } = {}) {
  const step = 10 ** -minorOf(cur);
  const nice = (v) => {
    if (!num(v) || !(v > 0)) return null;
    const r = sig2(v);
    return r >= 100 ? Math.round(r) : Math.max(step, Math.round(r / step) * step);
  };
  const chips = (local) => [...new Set(local.map((v) => nice(conv(v, cardCode, cur, fx))).filter(num))];
  if (cardCode && num(gdp) && gdp > 0) {
    const values = chips(shares.map((r) => gdp * r));
    if (values.length) return { values, rel: true, by: 'gdp' };
  }
  if (cardCode && num(baseIncome) && baseIncome > 0) {
    const values = chips(LOAN_MONTHS.map((n) => baseIncome * n));
    if (values.length) return { values, rel: false, by: 'income' };
  }
  const usd = [...new Set(LOAN_PLAIN.map((v) => nice(conv(v, FX_BASE, cur, fx))).filter(num))];
  return { values: usd.length ? usd : [...LOAN_PLAIN], rel: false, by: '' };
}

// Para cipleri: kartin parasi, USD, EUR, CNY, XDR (yinelenmez)
export function loanCurrencies(cardCode) {
  return [...new Set([cardCode, 'USD', 'EUR', 'CNY', 'XDR'].filter((c) => typeof c === 'string' && c))];
}

// Karar K-A: kartin ya da kalemin parasinin oturumda kuru yoksa sunucu gomulu baslangic kurunu ayni islemde yazar (Asama 3: v38'den
// kodu yazili gelen kart da). Pencereler ayni kurla hesaplar: tablo + eksik paralarin baslangic kuru.
export function loanFx(fx, ...codes) {
  let out = fx;
  for (const cur of codes) {
    if (typeof cur !== 'string' || !cur || perUsd(out, cur) !== null) continue;
    const seed = seedRate(cur);
    if (typeof seed === 'number' && seed > 0) out = calibrateRate(out, cur, seed, '') || out;
  }
  return out;
}
// Islemle birlikte yazilacak baslangic kurlarinin notu (yoksa null)
export function seedNote(fx, codes) {
  const list = [...new Set(codes)].filter((c) => c && perUsd(fx, c) === null && perUsd(loanFx(fx, c), c) !== null);
  return list.length ? el('p.gov-note', {}, t('{c} kuru oturumda yoktu: resmi başlangıç kuru yazılır.', 'There was no {c} rate in the session: the official starting rate is written.', { c: list.join(', ') })) : null;
}

// ---------------------------------------------------------------- tutar ve faiz satiri: [-] $1,5 Mr [+] kalem (pencerelerde ortak)

// Faizin siniri 0-100 (kartin faiz alanindan dar); oteki sinirlar ve okuma birim tablosunun ayni kurallari
function parseRate(text) {
  const r = M.parseUnitInput('econ', 'interestRate', text);
  if (r.error) return { value: undefined, error: t('Yalnız sayı yazın (ör. 6).', 'Type a number only (e.g. 6).') };
  if (r.value === undefined) return { value: undefined, error: t('Bir sayı yazın.', 'Type a number.') };
  if (r.value < RATE_RANGE.min || r.value > RATE_RANGE.max) return { value: undefined, error: t('0 ile 100 arasında yazın.', 'Between 0 and 100.') };
  return r;
}
function parseAmount(text, scale, max = null) {
  const r = M.parseUnitInput('econ', 'debt', text, { scale });
  if (r.error) return { value: undefined, error: t('Yalnız sayı yazın (ör. 100.000).', 'Type a number only (e.g. 100,000).') };
  if (!(r.value > 0)) return { value: undefined, error: t('Sıfırdan büyük bir tutar yazın.', 'Enter an amount above zero.') };
  if (max !== null && r.value > max) return { value: undefined, error: t('En çok kalan borç: {v}', 'At most the remaining debt: {v}', { v: M.groupedText(max) }) };
  return r;
}

// Adimlayici + kalem. Yazi kutusu yalniz kaleme (ya da degerin kendisine) basinca acilir; birim ve para simgesi kutunun disinda.
// o: { pre ('gov.loan.amount' | 'gov.loan.rate' | 'gov.repay'), val (deger dugumunun adi), name, shown, unit, value, money, max, down, up,
// ed (pencerenin kalem durumu { open, node }), onSet(deger), repaint }
export function valueStepper(o) {
  const open = o.ed.open === o.pre;
  const toggle = () => { o.ed.open = open ? '' : o.pre; o.ed.focus = open ? `${o.pre}.edit` : `${o.pre}.exact`; o.repaint(); };
  const val = el('span.gov-unit.gov-sv.gov-sv-val.gov-loan-val', { dataset: { field: o.val } }, el('b.gov-sv-num', {}, o.shown), o.money ? null : el('span.gov-sv-unit', {}, t('/yıl', '/yr')));
  val.addEventListener('click', toggle);
  const row = el('div.gov-steps.gov-stepper.gov-loan-stepper', {},
    ST.stepButton({ field: `${o.pre}.down`, dir: -1, name: o.name, icon: '−', disabled: !!o.downOff, onStep: (x) => o.onStep(-1, !!(x && x.big)) }),
    val,
    ST.stepButton({ field: `${o.pre}.up`, dir: 1, name: o.name, icon: '+', disabled: !!o.upOff, onStep: (x) => o.onStep(1, !!(x && x.big)) }),
    ST.penButton({ field: `${o.pre}.edit`, name: o.name, open, onToggle: toggle }));
  if (open) {
    const close = (extra) => {
      if (o.ed.open === o.pre) o.ed.open = '';
      o.ed.node = null;
      if (extra.enter || extra.esc) { o.ed.focus = `${o.pre}.edit`; o.repaint(); } else ST.afterPress(() => o.repaint());
    };
    const node = ST.exactEditor({
      field: `${o.pre}.exact`, name: o.name, unit: o.unit, value: o.value, scaleBase: `${o.pre}.scale`,
      choices: o.money ? M.scaleChoices('econ', 'debt').filter((c) => c.key !== 'T') : [],
      format: (v, scale) => (o.money ? M.unitNumberText('econ', 'debt', v, scale) : M.inputText(v)),
      parse: (text, scale) => (o.money ? parseAmount(text, scale, o.max ?? null) : parseRate(text)),
      plain: (text) => M.parseNumber(text),
      echo: (v) => (num(v) ? t('= {v}', '= {v}', { v: o.money ? M.moneyText(v, o.unit) : t('yılda {v}', '{v} a year', { v: M.percentText(v) }) }) : ''),
      onDraft: o.onDraft || null,
      onCommit: (v, e) => { o.onSet(v); close(e); },
      onCancel: (e) => close(e),
    });
    o.ed.node = node;
    row.append(node);
  }
  return row;
}

// Pencere yeniden cizilince odak: kalem acildiysa kutuya (yazi secili), kapandiysa kaleme
export function restoreFocus(body, ed) {
  const f = ed.focus;
  ed.focus = '';
  if (!f) return;
  const n = body.querySelector(`[data-field="${f}"]`);
  if (!n) return;
  try { n.focus(); if (f.endsWith('.exact') && typeof n.select === 'function') n.select(); } catch { /* odak verilemedi */ }
}
// "Borcu al" ve "Öde": acik kutudaki yazi once yazilir; gecersizse islem gonderilmez (kutu nedeniyle acik kalir)
export const settled = (ed) => !ed.node || ed.node.zmCommit();

// o: { mode: 'take' | 'record', card, fx ya da fxNow(), gameDate, unit, cardCode, budget, onFx(kod), onPicker(cb), send(payload) -> Promise }
export function openLoanDialog(o) {
  const mode = o.mode === 'record' ? 'record' : 'take';
  // pencere acikken kur degisebilir (yeni kurgusal para, ikinci sekme): her cizimde guncel tablo
  const live = () => (typeof o.fxNow === 'function' ? o.fxNow() : o.fx);
  const gdp = o.card && isObj(o.card.econ) ? o.card.econ.gdp : undefined;
  const curs = loanCurrencies(o.cardCode);
  const st = { cur: curs.includes('USD') ? 'USD' : curs[0], amount: null, touched: false, rate: 5, years: o.gameDate ? 10 : null, from: -1, lender: '' };
  const lenderNow = () => (st.lender && o.lenderOf ? o.lenderOf(st.lender) : null); // SPEC-v41 5.4: { name, card | null, unit }
  const lenderCode = () => { const L = lenderNow(); return L && L.card ? cardCurrencyCode(L.card, live()) : null; };
  const fxOf = () => loanFx(live(), o.cardCode, st.cur, lenderCode()); // K-A: eksik baslangic kurlari dahil
  const chipsNow = () => amountChips(gdp, o.cardCode, st.cur, fxOf(), { baseIncome: baseToday(o.card, 'baseIncome') });
  const ready = () => { const v = chipsNow().values; return v[Math.min(1, v.length - 1)]; };
  st.amount = ready();
  const ed = { open: '', node: null, focus: '' };
  ST.bindPress();
  const body = el('div.gov-loan-form', {});
  let ctxRef = null;
  const rateOf = (c) => perUsd(fxOf(), c);
  // "Kasaya ... girer" satiri: kutuya yazarken de yazilan tutar ve faizle yenilenir (onDraft)
  let previewLine = null;
  const previewText = (amount, rate) => {
    const fx = fxOf();
    const v = { v: M.moneyText(conv(amount, st.cur, o.cardCode, fx), o.unit), a: st.cur, r: M.rateNumText(conv(1, st.cur, o.cardCode, fx)), b: o.cardCode, m: M.moneyText(conv((amount * rate) / 1200, st.cur, o.cardCode, fx), o.unit) };
    if (st.cur === o.cardCode) return t('Kasaya {v} girer; aylık faiz ≈ {m}.', '{v} goes into the treasury; monthly interest ≈ {m}.', v); // "1 TRY = 1 TRY" yazilmaz
    return t('Kasaya {v} girer (1 {a} = {r} {b}); aylık faiz ≈ {m}.', '{v} goes into the treasury (1 {a} = {r} {b}); monthly interest ≈ {m}.', v);
  };
  const showPreview = (amount, rate) => { if (previewLine) previewLine.textContent = previewText(amount, rate); };
  const paint = () => {
    body.replaceChildren();
    ed.node = null;
    previewLine = null;
    const chip = (field, text, on, onclick, title = '') => markLocal(el(`button.gov-chip${on ? '.on' : ''}`, { type: 'button', dataset: { field }, 'aria-pressed': on ? 'true' : 'false', title: title || undefined, onclick }, text));
    // para
    const extra = st.cur && !curs.includes(st.cur) ? [st.cur] : [];
    body.append(el('div.gov-presets', { role: 'group', 'aria-label': t('Para birimi', 'Currency') }, el('span.gov-presets-lab', {}, t('para:', 'currency:')),
      ...[...curs, ...extra].map((c) => chip(`gov.loan.cur.${c}`, c, st.cur === c, () => { st.cur = c; if (!st.touched) st.amount = ready(); paint(); },
        currencyByCode(c) ? `${currencyByCode(c).name}` : c)),
      o.onPicker ? chip('gov.loan.cur.other', t('diğer…', 'other…'), false, () => o.onPicker((code) => { if (code) { st.cur = code; if (!st.touched) st.amount = ready(); paint(); } })) : null));
    // tutar
    const ac = chipsNow();
    const sym = symOf(st.cur, live());
    body.append(el('div.gov-presets', { role: 'group', 'aria-label': t('Tutar', 'Amount') }, el('span.gov-presets-lab', {}, ac.by === 'gdp' ? t("tutar (GSYİH'nin %2, 5, 10'u):", 'amount (2, 5, 10% of GDP):')
      : ac.by === 'income' ? t('tutar (aylık gelirin 1, 3, 6 katı):', 'amount (1, 3, 6 months of income):') : t('tutar:', 'amount:')),
      ...ac.values.map((v, i) => chip(`gov.loan.amount.${i}`, M.moneyText(v, sym), st.amount === v, () => { st.amount = v; st.touched = true; paint(); }))));
    body.append(valueStepper({
      pre: 'gov.loan.amount', val: 'gov.loan.amount', name: t('Tutar', 'Amount'), shown: M.moneyText(st.amount, sym), unit: sym, value: st.amount, money: true, ed, repaint: paint,
      onStep: (dir, big) => { const n = M.stepValue('money', st.amount, dir, AMOUNT_RANGE, { big }); if (n === undefined || n <= 0) return false; st.amount = n; st.touched = true; paint(); return true; },
      onSet: (v) => { st.amount = v; st.touched = true; },
      onDraft: (v) => showPreview(v, st.rate),
    }));
    // faiz
    body.append(el('div.gov-presets', { role: 'group', 'aria-label': t('Faiz', 'Interest') }, el('span.gov-presets-lab', {}, t('yıllık faiz:', 'yearly interest:')),
      ...LOAN_RATES.map((r, i) => chip(`gov.loan.rate.${i}`, M.percentText(r), st.rate === r, () => { st.rate = r; paint(); }))));
    body.append(valueStepper({
      pre: 'gov.loan.rate', val: 'gov.loan.rate', name: t('Yıllık faiz', 'Yearly interest'), shown: M.percentText(st.rate), unit: t('%/yıl', '%/yr'), value: st.rate, money: false, ed, repaint: paint,
      downOff: st.rate <= RATE_RANGE.min, upOff: st.rate >= RATE_RANGE.max,
      onStep: (dir, big) => { const n = M.stepValue('percent', st.rate, dir, RATE_RANGE, { big }); if (n === undefined) return false; st.rate = n; paint(); return true; },
      onSet: (v) => { st.rate = v; },
      onDraft: (v) => showPreview(st.amount, v),
    }));
    // vade
    body.append(el('div.gov-presets', { role: 'group', 'aria-label': t('Vade', 'Due date') }, el('span.gov-presets-lab', {}, t('vade:', 'due:')),
      ...(o.gameDate ? LOAN_YEARS.map((y) => chip(`gov.loan.due.${y}`, t('{n} yıl', y === 1 ? '1 year' : '{n} years', { n: y }), st.years === y, () => { st.years = y; paint(); })) : []),
      chip('gov.loan.due.none', t('vadesiz', 'no due date'), st.years === null, () => { st.years = null; paint(); }),
      o.gameDate ? null : el('span.gov-presets-note', {}, t('oyun tarihi yok: vade seçilemez', 'no game date: no due date can be chosen'))));
    // alacakli
    body.append(el('div.gov-presets', { role: 'group', 'aria-label': t('Alacaklı', 'Creditor') }, el('span.gov-presets-lab', {}, t('alacaklı:', 'creditor:')),
      ...CREDITORS.map((c, i) => chip(`gov.loan.from.${i}`, c.text, st.from === i, () => { st.from = st.from === i ? -1 : i; st.lender = ''; paint(); })),
      lenderSelect(o.lenders, st.lender, 'gov.loan.lender', (id) => { st.lender = id; st.from = -1; ed.focus = 'gov.loan.lender'; paint(); })));
    // onizleme
    const missing = [o.cardCode, st.cur].filter((c, i, a) => c && a.indexOf(c) === i && rateOf(c) === null);
    const prev = el('div.gov-loan-preview', { role: 'status' });
    let ok = true;
    if (mode === 'take') {
      if (!o.cardCode) { ok = false; prev.append(el('p.gov-reason', {}, t('Önce ülkenin para birimini listeden seçin.', 'First choose the country currency from the list.'))); }
      else if (missing.length) {
        ok = false;
        prev.append(el('p.gov-reason', {}, t('Kur yok: {c}. Borç alınınca kasaya kurla girer.', 'No exchange rate: {c}. A loan enters the treasury at the rate.', { c: missing.join(', ') })));
        if (o.onFx) prev.append(markLocal(el('button.btn.sm', { type: 'button', dataset: { field: 'gov.loan.fx' }, onclick: () => { if (ctxRef) ctxRef.close(null); o.onFx(missing[0]); } }, t('kur belirle', 'set the rate'))));
      } else {
        previewLine = el('p', {}, previewText(st.amount, st.rate));
        prev.append(previewLine);
        const L = lenderNow();
        if (L && L.card) {
          const code = lenderCode();
          const out = code ? conv(st.amount, st.cur, code, fxOf()) : null;
          if (out === null) { ok = false; prev.append(el('p.gov-reason', {}, code ? t('{n}: {c} için kur yok.', '{n}: there is no rate for {c}.', { n: L.name, c: code }) : t('{n}: önce para birimini listeden seçin.', '{n}: first choose its currency from the list.', { n: L.name }))); } else {
            prev.append(el('p', {}, t('{n} kasasından {v} çıkar; faiz ve anapara ona ödenir.', '{v} leaves the treasury of {n}; interest and principal are paid to it.', { n: L.name, v: M.moneyText(out, L.unit) })));
            const has = isObj(L.card.econ) && num(L.card.econ.budget) ? L.card.econ.budget : 0;
            if (has - out < 0) prev.append(el('p.gov-note', {}, t('{n} kasası eksiye düşer.', 'The treasury of {n} goes negative.', { n: L.name })));
          }
        } else if (L) prev.append(el('p.gov-note', {}, t('{n} kasası oynamaz: ülke durumu yok ya da "Savaşın ülkelere etkisi" 0.', 'The treasury of {n} does not move: it has no country status or "Effect of war on countries" is 0.', { n: L.name })));
        prev.append(seedNote(live(), [o.cardCode, st.cur, lenderCode()]) || '');
      }
    } else {
      prev.append(el('p', {}, t('Kasaya dokunmaz: borç toplamına ve faize girer (senaryo kurulumu).', 'The treasury is not touched: it counts in the debt total and the interest (scenario setup).')));
      if (missing.length) prev.append(el('p.gov-note', {}, t('Kur yok: {c}. Kur belirlenene kadar toplama girmez.', 'No exchange rate: {c}. It stays out of the total until a rate is set.', { c: missing.join(', ') })));
    }
    body.append(prev);
    body.append(el('div.gov-loan-actions', {},
      markLocal(el('button.btn', { type: 'button', dataset: { field: 'gov.loan.cancel' }, onclick: () => { if (ctxRef) ctxRef.close(null); } }, t('Vazgeç', 'Cancel'))),
      markWrite(el('button.btn.primary', {
        type: 'button', dataset: { field: 'gov.loan.ok' }, disabled: !ok || !(st.amount > 0),
        onclick: async (e) => {
          if (e.currentTarget.disabled || !settled(ed)) return;
          const btn = e.currentTarget; // cift basis parayi iki kez oynatmasin
          btn.disabled = true;
          const loan = { cur: st.cur, amount: st.amount, rate: st.rate };
          const due = st.years !== null && o.gameDate ? M.addYears(o.gameDate, st.years) : '';
          if (due) loan.due = due;
          if (st.lender) loan.lender = st.lender; else if (st.from >= 0) loan.from = CREDITORS[st.from].text;
          try {
            await o.send({ action: mode, loan });
          } catch (err) {
            btn.disabled = false;
            toast(errorMessage(err), 'error', 6000);
            return;
          }
          if (ctxRef) ctxRef.close(true);
          toast(mode === 'take' ? t('Borç alındı. Ctrl+Z ile geri alınır.', 'The loan was taken. Ctrl+Z undoes it.') : t('Borç kaydedildi. Ctrl+Z ile geri alınır.', 'The debt was recorded. Ctrl+Z undoes it.'), 'ok');
        },
      }, mode === 'take' ? t('Borcu al', 'Take the loan') : t('Kaydet', 'Record')))));
    restoreFocus(body, ed);
  };
  paint();
  return modal({
    title: mode === 'take' ? t('Yeni borç al', 'Take a new loan') : t('Var olan borcu kaydet', 'Record an existing debt'),
    body, extraClass: 'gov-loan-modal', actions: [], autoFocusInput: false,
    onOpen: (ctx) => { ctxRef = ctx; },
  });
}

// ---------------------------------------------------------------- "Öde" (SPEC-v39 7.4): [%10] [%25] [Tamamı] ya da adimlayici

// o: { L, cardCode, fx, unit, budget, lender ({ name, card | null, unit } ya da null), send(payload) }
export function openRepayDialog(o) {
  const L = o.L;
  const there = o.lender && o.lender.card ? o.lender : null;
  const lendCode = there ? cardCurrencyCode(there.card, o.fx) : null;
  const fx = loanFx(o.fx, o.cardCode, L.cur, lendCode); // sunucu eksik kuru ayni islemde yazar
  const st = { amount: L.amount, all: true };
  const sym = symOf(L.cur, o.fx);
  const body = el('div.gov-loan-form', {});
  const ed = { open: '', node: null, focus: '' };
  ST.bindPress();
  let ctxRef = null;
  const paint = () => {
    body.replaceChildren();
    ed.node = null;
    const chip = (field, text, on, onclick) => markLocal(el(`button.gov-chip${on ? '.on' : ''}`, { type: 'button', dataset: { field }, 'aria-pressed': on ? 'true' : 'false', onclick }, text));
    body.append(el('p', {}, t('Kalan borç: {v}', 'Remaining debt: {v}', { v: M.moneyText(L.amount, sym) })));
    body.append(el('div.gov-presets', { role: 'group', 'aria-label': t('Ödenecek tutar', 'Amount to repay') }, el('span.gov-presets-lab', {}, t('öde:', 'repay:')),
      chip('gov.repay.10', M.percentText(10), !st.all && st.amount === sig2(L.amount * 0.1), () => { st.amount = sig2(L.amount * 0.1); st.all = false; paint(); }),
      chip('gov.repay.25', M.percentText(25), !st.all && st.amount === sig2(L.amount * 0.25), () => { st.amount = sig2(L.amount * 0.25); st.all = false; paint(); }),
      chip('gov.repay.all', t('Tamamı', 'All'), st.all, () => { st.amount = L.amount; st.all = true; paint(); })));
    body.append(valueStepper({
      pre: 'gov.repay', val: 'gov.repay.amount', name: t('Ödenecek tutar', 'Amount to repay'), shown: M.moneyText(st.amount, sym), unit: sym, value: st.amount, money: true, max: L.amount, ed, repaint: paint,
      upOff: st.all,
      onStep: (dir, big) => {
        let n = M.stepValue('money', st.amount, dir, AMOUNT_RANGE, { big });
        if (n === undefined || n <= 0) return false;
        if (n >= L.amount) n = L.amount;
        st.amount = n;
        st.all = n === L.amount;
        paint();
        return true;
      },
      onSet: (v) => { st.amount = v; st.all = v === L.amount; },
    }));
    const local = o.cardCode ? conv(st.amount, L.cur, o.cardCode, fx) : null;
    const prev = el('div.gov-loan-preview', { role: 'status' });
    let ok = local !== null;
    if (local === null) prev.append(el('p.gov-reason', {}, t('Kur yok: ödeme kasadan kurla düşer; önce kuru belirleyin.', 'No exchange rate: a repayment leaves the treasury at the rate; set the rate first.')));
    else {
      prev.append(el('p', {}, t('Kasadan {v} düşer.', '{v} leaves the treasury.', { v: M.moneyText(local, o.unit) })));
      prev.append(seedNote(o.fx, [o.cardCode, L.cur]) || '');
      if (there) {
        const back = lendCode ? conv(st.amount, L.cur, lendCode, fx) : null;
        if (back === null) { ok = false; prev.append(el('p.gov-reason', {}, t('{n}: önce para birimini ve kurunu belirleyin.', '{n}: first set its currency and rate.', { n: there.name }))); } else prev.append(el('p', {}, t('{n} kasasına {v} girer.', '{v} goes into the treasury of {n}.', { n: there.name, v: M.moneyText(back, there.unit) })));
      }
      if (num(o.budget) && o.budget - local < 0) prev.append(el('p.gov-note', {}, t('Kasa yetmiyor: kasa eksiye düşer.', 'The treasury is not enough: it goes negative.')));
    }
    if (!(st.amount > 0)) ok = false;
    body.append(prev);
    body.append(el('div.gov-loan-actions', {},
      markLocal(el('button.btn', { type: 'button', dataset: { field: 'gov.repay.cancel' }, onclick: () => { if (ctxRef) ctxRef.close(null); } }, t('Vazgeç', 'Cancel'))),
      markWrite(el('button.btn.primary', {
        type: 'button', dataset: { field: 'gov.repay.ok' }, disabled: !ok,
        onclick: async (e) => {
          if (e.currentTarget.disabled || !settled(ed)) return;
          const btn = e.currentTarget; // cift basis parayi iki kez oynatmasin
          btn.disabled = true;
          try {
            await o.send({ action: 'repay', k: L.k, ...(st.all ? {} : { amount: st.amount }) });
          } catch (err) {
            btn.disabled = false;
            toast(errorMessage(err), 'error', 6000);
            return;
          }
          if (ctxRef) ctxRef.close(true);
          toast(t('Ödendi. Ctrl+Z ile geri alınır.', 'Repaid. Ctrl+Z undoes it.'), 'ok');
        },
      }, t('Öde', 'Repay')))));
    restoreFocus(body, ed);
  };
  paint();
  return modal({
    title: t('Borç öde: {c}', 'Repay debt: {c}', { c: L.cur }), body, extraClass: 'gov-loan-modal', actions: [], autoFocusInput: false,
    onOpen: (ctx) => { ctxRef = ctx; },
  });
}

// "Borcu yapılandır" (SPEC-v46 Y9): ne olacagini soyler, onayla tek islem. o: { card, calc, unit, send() }
export async function easeDebt(o) {
  const n = Array.isArray(o.card.loans) ? o.card.loans.length : 0;
  const bits = [n ? t('{n} dış borcun faizi yarıya iner ve vadesi 5 yıl uzar; alacaklıların aylık faizi de yarıya iner.', n === 1 ? 'The interest on 1 foreign loan is halved and its due date moves 5 years on; the lender also receives half the interest.' : 'The interest on {n} foreign loans is halved and their due dates move 5 years on; the lenders also receive half the interest.', { n }) : '',
    num(o.calc.overdraft) ? t('Eksi kasa ({v}) iç borca yazılır, kasa sıfırdan başlar.', 'The negative treasury ({v}) becomes domestic debt and the treasury starts from zero.', { v: M.moneyText(o.calc.overdraft, o.unit) }) : '',
    t('İç borcun faizi de yarıya iner, sonra yavaşça politika faizine döner. Aylık açık sürerse kasa yeniden eksiye düşer.', 'Interest on the domestic debt is halved too and slowly returns to the interest rate. If the monthly shortfall goes on, the treasury goes negative again.')];
  const ok = await confirmBox(bits.filter(Boolean).join(' '), { okLabel: t('Borcu yapılandır', 'Restructure the debt') });
  if (!ok) return false;
  try {
    await o.send();
    toast(t('Borç yapılandırıldı. Ctrl+Z geri alır.', 'The debt was restructured. Ctrl+Z undoes it.'), 'ok');
    return true;
  } catch (e) {
    toast(errorMessage(e), 'error', 6000);
    return false;
  }
}

// "Kaydı sil" (karar K-F): kalem silinir, kasa ve defter degismez. Onay ister.
export async function removeLoan(L, send, lender = '') {
  const ok = await confirmBox(t('Bu borç kaydı silinsin mi? Kaydı sil: kasaya dokunmaz, yalnız kalem gider (Ctrl+Z ile geri alınır). Borcu kasadan ödemek için "Öde" kullanın.',
    'Delete this debt record? Delete record: the treasury is not touched, only the item goes (Ctrl+Z undoes it). To pay the debt from the treasury use "Repay".')
    + (lender ? ` ${t('Alacaklının ({n}) alacağı da silinir.', 'The claim of the lender ({n}) goes too.', { n: lender })}` : ''),
  { okLabel: t('Kaydı sil', 'Delete record'), danger: true });
  if (!ok) return false;
  try {
    await send({ action: 'remove', k: L.k });
    toast(t('Borç kaydı silindi; kasa değişmedi.', 'The debt record was deleted; the treasury did not change.'), 'ok');
    return true;
  } catch (e) {
    toast(errorMessage(e), 'error', 6000);
    return false;
  }
}

export { FX_BASE };
