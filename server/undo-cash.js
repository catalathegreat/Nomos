// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Kasanin geri / ileri alinmasi (docs/denetim/v50-2026-12-20/kol-d.md).
// Tek kural, butun ulkelerde: kasaya yazan ve DURAN islemlerin listesi tutulur, kasa her zaman o listeden cikar. Listenin basi (sira 0) ilk yazimdan
// onceki kasadir; girilmemisse bas yoktur. Geri alinan yazim listeden duser, ileri alinan kendi yerine doner; hepsi donunce kasa bastaki halindedir.
// Elle yazilan tutar kendinden oncekilerin yerine gecer.
// Yazim: [sira, tur, tutar, izin?]; izin: islem yapilirken kasa bu kadar eksiye inmisti. Liste ulke basina gunlukte (server/undo.js journal.cash), yazimin kendisi adimin kaydinda (e.cash) durur.
import { upOpen } from '../shared/econ-link.js';
import { normalizeGov } from '../shared/gov.js';
import { sameJson } from './ops-helpers.js';
import { mergeLedger, mergeLoans } from './undo-gov.js';

const ADD = 0; // kasaya eklenen tutar
const SOFT = 1; // oyunun hesapladigi tutar (defter satiri disinda her gider; borc bulabilen ulke): kasayi geri almada eksiye indirmez, karsiliksiz gider borca gecer
const SET = 2; // elle yazilan kasa (null: elle bosaltildi; metin de olabilir)
const OWED = 3; // altindaki para geri alindigi icin borca gecmis SOFT gider: kasa sonra yeniden yazildi
const CARD = 4; // silinen ya da yeniden kurulan kart: elle yazim gibi; ondan onceki adim yeni karta islemez
const COMPACT = 64; // liste bu kadar uzayinca sirada olmayan komsu yazimlar birlesir

const num = (v) => typeof v === 'number' && Number.isFinite(v);
const cents = (v) => Math.round(v * 100) / 100;
const raisedOf = (card) => (card.model && num(card.model.raised) ? card.model.raised : 0);
export const budgetOf = (card) => (card && card.econ && card.econ.budget) ?? null;
const near = (a, b) => (num(a) && num(b) ? Math.abs(a - b) <= 0.05 + Math.abs(b) * 1e-12 : a === b);

// Listeden kasa ve borca gecmis tutar; short: bunun simdi karsiliksiz kalan kismi. open: kasaya para girmis (yoksa girilmemistir)
function read(list) {
  let [base, add, soft, over, open, owed] = [null, 0, 0, 0, false, 0];
  for (const [, k, v, minus = 0] of list) {
    if (k === SET || k === CARD) { [base, add, soft, over, open] = [v, 0, 0, 0, num(v)]; continue; }
    over += minus;
    if (k === OWED) owed -= v;
    else if (k === SOFT && v < 0) soft += v;
    else { add += v; if (k === ADD) open = true; }
  }
  const sum = (num(base) ? base : 0) + add + soft;
  const short = Math.max(0, Math.min(-sum, -soft) - (open ? over : 0));
  return { cash: open || sum > 0 ? cents(sum + short) : base, owed: owed + short, short, open, sum };
}
const fresh = (v) => (v === null ? [] : [[0, SET, v]]);
const fits = (list, card) => near(read(list).cash, budgetOf(card));

// Kasaya yeni yazim geliyor: karsiliksiz kalan gider borcta kalir (yazim ikiye bolunebilir, sirasi ayni); kasayi tek basina acan gelir artik kasanin parasidir
function settled(list) {
  const { short, open, sum } = read(list);
  let left = short;
  return list.toReversed().flatMap(([q, k, v, ...minus]) => {
    if (k !== SOFT) return [[q, k, v, ...minus]];
    if (v > 0) return [[q, !open && sum > 0 ? ADD : SOFT, v]];
    const part = Math.min(left, -v);
    left -= part;
    if (!part) return [[q, k, v, ...minus]];
    return v + part ? [[q, OWED, -part], [q, SOFT, v + part, ...minus]] : [[q, OWED, v, ...minus]];
  }).toReversed();
}
// Hicbir sirada durmayan (geri alinamaz) komsu yazimlar birlesir; aralarinda siradaki bir adimin yeri varsa ayri kalirlar
const joined = (x, y, k) => [y[0], k, x[2] + y[2], (x[3] || 0) + (y[3] || 0)];
function compact(list, queued) {
  const marks = [...queued].sort((a, b) => a - b);
  const out = [];
  for (const y of list) {
    const x = out.at(-1);
    const free = x && !marks.some((q) => q >= x[0] && q <= y[0]);
    if (free && (y[1] === CARD || (y[1] === SET && x[1] !== OWED))) out[out.length - 1] = y;
    else if (free && y[1] === OWED && x[1] === OWED) out[out.length - 1] = joined(x, y, OWED);
    else if (free && y[1] < SET && x[1] < SET) out[out.length - 1] = joined(x, y, Math.min(x[1], y[1]));
    else if (free && y[1] < SET && (x[1] === SET || x[1] === CARD) && num(x[2])) out[out.length - 1] = [y[0], x[1], x[2] + y[2]];
    else out.push(y);
  }
  return out;
}

// Islem karti before -> after yapti. lists: ulke -> liste. at: { seq, kind, time (oyun tarihi ilerledi), hand (handShift), queued() }. Doner: yazim ya da null
export function noteCash(lists, id, before, after, { seq, kind, time, hand, queued }) {
  const [x, y] = [budgetOf(before), budgetOf(after)];
  const card = !before || !after;
  let list = lists.get(id);
  if (x === y && !(card && list)) return null;
  if (list && !fits(list, before)) { lists.delete(id); list = null; } // kasayi gecmisin gormedigi bir yol yazmis
  if (!list && card) return null;
  list = list || fresh(x);
  if (list.length && list.length % COMPACT === 0) list = compact(list, queued());
  list = settled(list);
  const typed = card || !num(y) || (!time && (hand || y === 0 && !num(x))); // bos kasaya yazilan 0 da elle yazimdir
  const soft = !typed && x !== null && upOpen(after.model) && (time || (!!after.real && y < x && kind !== 'gov:ledger')); // elle kurulan ulkede odeme kasayi bosken de eksiye indirir
  const row = typed ? [seq, card ? CARD : SET, y] : [seq, soft ? SOFT : ADD, y - (num(x) ? x : 0)];
  const dip = !typed && y < 0 ? read([...list, row]).cash - y : 0;
  if (dip > 0) row.push(dip);
  keepCash(lists, id, [...list, row], after);
  return lists.has(id) ? row : null;
}

// Yazarken birlesen iki adimin (server/undo.js mergeKey) yazimlari: ikincinin yerinde tek yazim. b yoksa a listeden duser
export function joinCash(lists, id, a, b) {
  const row = !a || !b || (b[1] === SET && a[1] !== CARD) ? b : [b[0], a[1], b[1] === SET ? b[2] : (num(a[2]) ? a[2] : 0) + b[2]];
  const list = (lists.get(id) || []).filter((x) => !a || x[0] !== a[0]).map((x) => (row && x[0] === row[0] ? row : x));
  keep(lists, id, list);
  return row;
}
const keep = (lists, id, list) => { if (list.some((x) => x[0])) lists.set(id, list); else lists.delete(id); };

// band: kasa derecesinin acilis capasi (model.anc.b.cash); kasayi elle yazan adim da, baska alani yazan adim da oynatir
const bandOf = (card) => card?.model?.anc?.b?.cash;
function withCash(card, v, band, id) {
  if (!card || (budgetOf(card) === v && bandOf(card) === band)) return card;
  const { budget: _b, ...econ } = card.econ || {}; // eslint-disable-line no-unused-vars
  const { anc } = card.model || {};
  return normalizeGov({ ...card, econ: v === null ? econ : { ...econ, budget: v }, ...(anc && anc.b ? { model: { ...card.model, anc: { ...anc, b: { ...anc.b, cash: band } } } } : {}) }, id);
}
// Adim geri (undo) ya da ileri aliniyor: adimin iki ucundaki kasa bugunkuyle ve listeden cikacak olanla degisir, kartin gerisi her zamanki kurallarla
// doner. whole: adim birden cok karti birlikte tasir (devir, birlesme). Doner: yeni liste ya da null (bu kasaya liste karismaz)
export function turnCash(lists, e, undo, now, whole) {
  if (!e.cash) { if (whole && budgetOf(e.before) === budgetOf(e.after)) moneyOf(e, ...(undo ? ['after', 'before'] : ['before', 'after']), now); return null; }
  const list = lists.get(e.id) || (undo ? null : fresh(budgetOf(now)));
  if (!list || !fits(list, now) || list.some((x) => x[0] === e.cash[0]) !== undo) return null;
  const next = undo ? list.filter((x) => x[0] !== e.cash[0]) : [...list, e.cash].sort((a, b) => a[0] - b[0]);
  const later = next.filter((x) => x[0] > e.cash[0]);
  if (e.before && e.after && e.before.currency !== e.after.currency && later.length) return null; // sonraki tutarlar yeni paradadir
  if (later.some((x) => x[1] === CARD || (whole && x[1] === SET))) return null; // oteki masa paylasilan kasayi elle yazdi: para iki kez sayilmasin
  const [A, B] = undo ? ['after', 'before'] : ['before', 'after'];
  const { cash, owed } = read(next);
  if (cents(owed - read(list).owed) && now && !upOpen(now.model)) return null; // bagli ekonomi arada kapandi: borca yazilamaz, v49 kurali
  const kept = (later.length && near(budgetOf(now), cash)) || bandOf(e[A]) !== bandOf(now); // kasa sonraki yazimla yerinde kaliyor ya da capayi arada baska adim yazdi: capa bugunku kalir
  e[A] = withCash(e[A], budgetOf(now), bandOf(kept ? now : e[A]), e.id);
  e[B] = withCash(e[B], near(budgetOf(e[B]), cash) ? budgetOf(e[B]) : cash, bandOf(kept ? now : e[B]), e.id); // ayni tutarsa kart kurusuna kadar kendi haliyle doner
  if (whole) moneyOf(e, A, B, now);
  return next;
}
// Arada oteki masanin para islemi geldi ya da gitti: defteri, borc kalemleri ve bu ay alinan borc da yalniz adimin payi kadar doner
function moneyOf(e, A, B, now) {
  const [from, to] = [e[A], e[B]];
  if (!now || !from || !to || ['ledger', 'loans'].every((k) => sameJson(now[k], from[k])) && raisedOf(now) === raisedOf(from)) return;
  const [loans, lent] = [mergeLoans(now.loans, from.loans, to.loans), raisedOf(now) + raisedOf(to) - raisedOf(from)];
  if (!(loans === undefined || Array.isArray(loans)) || lent < 0) return; // kalem ya da borc arada degisti: cakisma
  const put = (card, rows, own, raised) => normalizeGov({ ...card, ledger: rows, loans: own, ...(card.model ? { model: { ...card.model, raised: raised || undefined } } : {}) }, e.id);
  e[A] = put(from, now.ledger, now.loans, raisedOf(now));
  e[B] = put(to, mergeLedger(now.ledger, from.ledger, to.ledger), loans, lent);
}
// Karsiliksiz kalan gider borca gecer, karsiligi donunce borctan cikar (kasasi bos ulkenin odemesiyle ayni kural: shared/econ-link.js oweMore)
export function oweCash(lists, id, next, card) {
  const more = cents(read(next).owed - read(lists.get(id) || []).owed);
  if (!more || !card || !upOpen(card.model)) return card;
  const raised = (card.model.raised || 0) + more;
  const debt = raised < 0 && num(card.econ && card.econ.debt) ? { econ: { ...card.econ, debt: Math.max(0, card.econ.debt + raised) } } : {}; // ay basinda ic borca girmisse oradan
  return normalizeGov({ ...card, ...debt, model: { ...card.model, raised: raised > 0 ? raised : undefined } }, id);
}
// Yazimdan sonra: liste kartla tutuyorsa durur, tutmuyorsa (kasa baska kuralla yazildi) birakilir
export function keepCash(lists, id, next, card) {
  const list = next || lists.get(id);
  if (list) keep(lists, id, fits(list, card) ? list : []);
}

// Dosyadaki liste; bicim tutmuyorsa null
export const validCash = (x) => Array.isArray(x) && (x.length === 3 || (x.length === 4 && x[3] >= 0 && num(x[3]))) && Number.isInteger(x[0]) && x[0] >= 0 && [ADD, SOFT, SET, OWED, CARD].includes(x[1])
  && (x[1] === SET || x[1] === CARD ? x[2] === null || typeof x[2] === 'string' || num(x[2]) : num(x[2]));
