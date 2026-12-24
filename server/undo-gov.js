// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Savas kaybinin, takviyenin, oyun tarihinin ve ordu tabani
// kaymasinin ulke kartindaki payini geri / ileri alma (docs/SPEC-v41.md 0, "her işlem tek Ctrl+Z ile döner"). Kart her tarih adiminda
// ve oteki masanin her kaydinda degisir; butun karsilastirilsaydi haritadaki catisma geri alinamaz, borclu ile alacakli yarim donerdi.
// Yalniz adimin degistirdigi alanlar doner, sayida fark kadar:
//   mergeCard(now, from, to) -> yeni kart ya da null (adimin yazdigi bir alan artik ayni degil ve farki alinamiyor: catisma)
// keep (SPEC-v44 3.5, BR-07; tarih adimi): farki alinamayan alanda (derece, metin) oteki masanin yazdigi kalir, kartin gerisi doner. Boylece
// tarih bir masada geri, o ulkede ileri kalmaz.
import { SHOCK_HALF_DAYS, shockDay } from '../shared/shocks.js';
import { GOV_LIMITS, MODEL_SCALAR_ANCHORS } from '../shared/gov.js';
import { upOpen } from '../shared/econ-link.js';
import { sameJson } from './ops-helpers.js';

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const SKIP = new Set(['updatedAt', 'prev']);

// Sarsinti dogrusal soner: adimin payi, kaydin bugunku tarihine sondurulup cikarilir ya da eklenir
function mergeShock(now, from, to) {
  const faded = (x, at) => {
    if (!isObj(x)) return 0;
    const days = shockDay(x.at) !== null && shockDay(at) !== null ? shockDay(at) - shockDay(x.at) : 0;
    return x.v * 0.5 ** (days / SHOCK_HALF_DAYS);
  };
  const at = (now || to || from).at;
  const v = Math.round((faded(now, at) + faded(to, at) - faded(from, at)) * 1e4) / 1e4;
  return v > 1e-3 ? { v, ...(at ? { at } : {}) } : undefined;
}

// a'da olup b'de olmayan satirlarin metni (ayni satir iki kez yazilmis olabilir)
const rowsLess = (a, b) => {
  const left = idList(b).map((x) => JSON.stringify(x));
  return idList(a).map((x) => JSON.stringify(x)).filter((x) => { const i = left.indexOf(x); if (i >= 0) left.splice(i, 1); return i < 0; });
};
// Dolu defterde (GOV_LIMITS.ledger) her yeni satir bastakini dusurur: a'nin basinda olup b'de kalmayan satirlarin sayisi. Onlar hareket
// degildir, kasaya dokunmaz. Iki listede ortak satir yoksa 0: satirlari adimin kendisi ekledi ya da sildi
function fallen(a, b) {
  const left = new Map();
  for (const x of idList(b)) { const k = JSON.stringify(x); left.set(k, (left.get(k) || 0) + 1); }
  const rows = idList(a);
  let first = rows.length;
  for (let i = rows.length - 1; i >= 0; i--) {
    const k = JSON.stringify(rows[i]);
    if (left.get(k)) { left.set(k, left.get(k) - 1); first = i; }
  }
  return first === rows.length ? 0 : first;
}
// Kasaya defterde satiri olmadan yazilan tutar (masa elle ya da toplu almayla yazdi): kasanin degisimi eksi eklenen ve cikan hareketler.
// Gecmis bunlarin toplamini tutar (server/undo.js note): "masa bu arada kasayi elle yazdi mi" sorusunun tek cevabi budur
const cashOf = (c) => (isObj(c) && isObj(c.econ) && num(c.econ.budget) ? c.econ.budget : 0);
const cashDust = (v) => 0.05 + Math.abs(v) * 1e-12;
export function handShift(before, after) {
  let [a, b] = [before, after].map((c) => idList(isObj(c) && c.ledger));
  // olagan islem sona satir ekler, bastakini dusurur: ortak satirlar ayni nesnedir
  const at = b.length ? Math.max(0, a.indexOf(b[0])) : 0;
  let n = 0;
  while (at + n < a.length && a[at + n] === b[n]) n++;
  if (n) [a, b] = [a.slice(at + n), b.slice(n)];
  const sum = (list) => list.reduce((m, x) => m + (JSON.parse(x).amount || 0), 0);
  const moved = cashOf(after) - cashOf(before);
  const dust = cashDust(Math.max(Math.abs(cashOf(before)), Math.abs(cashOf(after))));
  const added = sum(rowsLess(b, a));
  if (Math.abs(moved - added) <= dust) return 0; // dolan kartta bastaki satirlar kendiliginden duser, hepsi ya da es satirlardan biri de olabilir
  const rows = same(a, b) ? 0 : added - sum(rowsLess(n ? a : a.slice(fallen(a, b)), b));
  const v = moved - rows;
  return Math.abs(v) > dust ? Math.round(v * 100) / 100 : 0;
}
// Hareket satirlari: adimin ekledigi satir cikar ya da geri gelir (tarih sirasinda yerine). Satir bu arada dustuyse kalan liste aynen.
// Adimin dusurdugu eski satirlar defterdeki yerine, kendinden sonrakinin onune doner
export function mergeLedger(now, from, to) {
  const list = Array.isArray(now) ? now.slice() : [];
  const n = fallen(to, from);
  const [a, b] = [rowsLess(from, to), rowsLess(idList(to).slice(n), from)];
  for (const x of a) { const i = list.findLastIndex((y) => JSON.stringify(y) === x); if (i >= 0) list.splice(i, 1); }
  for (const x of b) {
    const row = JSON.parse(x);
    const i = list.findLastIndex((y) => !y.date || !row.date || y.date <= row.date);
    list.splice(i + 1, 0, row);
  }
  if (n) {
    const at = new Map(list.map((x, i) => [JSON.stringify(x), i]).reverse()); // ayni satirin ilk yeri
    const next = to.slice(n).map((x) => JSON.stringify(x)).find((x) => at.has(x));
    list.splice(next === undefined ? 0 : at.get(next), 0, ...to.slice(0, n));
  }
  return list.length ? list : undefined;
}

// Delegasyonun kimlik listesi: adimin ekledigi cikar, cikardigi geri gelir; arada eklenenler kalir
const idList = (v) => (Array.isArray(v) ? v : []);
const mergeIds = (now, from, to) => [...new Set([...idList(now).filter((x) => !idList(from).includes(x) || idList(to).includes(x)), ...idList(to).filter((x) => !idList(from).includes(x))])];

// Dis iliski satirlari (SPEC-v42 2.6: kurulum oteki kartlara yazar): adimin ekledigi satir cikar ya da geri gelir; arada baska kurulumun
// ekledigi satir ve puani degistirilen satir kalir
function mergeRows(now, from, to) {
  const key = (x) => JSON.stringify(x);
  const [a, b] = [idList(from).map(key), idList(to).map(key)];
  const out = [...idList(now).filter((x) => !a.includes(key(x)) || b.includes(key(x))), ...idList(to).filter((x) => !a.includes(key(x)) && !idList(now).some((y) => y.code && y.code === x.code))];
  return out.length ? out : undefined;
}

const CLASH = Symbol('clash');
const byKey = (list) => new Map(idList(list).map((l) => [l.k, l]));
const touchedLoans = (a, b) => [...new Set([...a.keys(), ...b.keys()])].filter((k) => !same(a.get(k), b.get(k)));
// Kalemin borclu defterindeki para satirlari (alma, odeme, vade)
const LOAN_MONEY = new Set(['take', 'repay', 'due']);
export const loanRows = (card, k) => idList(card && card.ledger).filter((x) => isObj(x.loan) && x.loan.k === k && LOAN_MONEY.has(x.loan.kind));
// Adimin alma satiri ekledigi kalemler. Yalniz onceki kartta duran satir silinmemistir: dolan kartta (300 satir ya da 32 KB, shared/gov.js
// fitLedger) bastaki eski satirlar kendiliginden duser
const takenBy = (before, after) => { const had = new Set(takeKeys(before)); return takeKeys(after).filter((k) => !had.has(k)); };
const takeKeys = (c) => idList(c && c.ledger).filter((x) => isObj(x.loan) && x.loan.kind === 'take').map((x) => x.loan.k);
export const loansTouched = (before, after) => [...new Set([...touchedLoans(byKey(before && before.loans), byKey(after && after.loans)), ...takenBy(before, after)])];
const rowsOf = (card, k) => loanRows(card, k).map((x) => `${x.loan.kind}${x.loan.amt}`);
const extra = (a, b) => { const left = b.slice(); return a.filter((x) => { const i = left.indexOf(x); if (i >= 0) left.splice(i, 1); return i < 0; }); };
const isTake = (x) => x.startsWith('take');
// Adimin yarattigi kalemler (alma, borc verme, kaydetme)
export const loansMade = (before, after) => {
  const [a, b] = [before, after].map((c) => [...byKey(c.loans).keys(), ...takeKeys(c)]);
  return [...new Set(b)].filter((k) => !a.includes(k));
};
// Kartta bulunmayan (ya da adimdan onceki haline donmus) kalem "zaten dondu" demek degildir: oteki masa borcu odemis ya da alinisini geri almis
// olabilir; kasa payi donerse borc iki kez odenir, ya da alinmamis borc kartta kalir (SPEC-v50). Catisma:
//   kalemi yaratan adim geri alinmissa (gone; kalemi bu adim yaratmadiysa), ya da
//   kalem adimin biraktigi gibi durmuyorsa ve odeme ya da vade satiri eklenmis, bir satiri eksilmis (dolan kartta eski satirlar duser, odendi mi
//   silindi mi bilinmez) ya da adim borc islemiyse (own). Alinan borcun yalniz kaydi silindiyse (odenmediyse) para yine doner
// paid: dosyadan donen adimda kalemlerin adimdan onceki satirlari (server/undo-cut.js)
function loanMoved(now, from, to, { own, redo, paid, gone }) {
  const [n, a, b] = [now, from, to].map((c) => byKey(c.loans));
  const ends = redo ? [from, to] : [to, from];
  const made = loansMade(...ends);
  return loansTouched(...ends).some((k) => {
    if (gone && gone(k) && !made.includes(k)) return true;
    const kept = same(n.get(k), a.get(k));
    if (kept && n.has(k)) return false;
    const mine = redo ? [] : extra(rowsOf(from, k), rowsOf(to, k)); // adimin kendi satirlari
    const [was, rows] = [paid ? [...rowsOf({ ledger: paid }, k), ...mine] : rowsOf(from, k), rowsOf(now, k)];
    const moved = extra(rows, was).some((x) => !isTake(x)) || extra(was, rows).length > 0;
    if (kept) return moved && mine.some(isTake); // alinisi duran, kaydi silinmis borc; odenip kapanan borca ise kimse dokunamaz
    return moved || (own && !(a.has(k) && !b.has(k) && was.some(isTake) && was.every(isTake) && !n.has(k)));
  });
}
// Borc kalemleri (tarih adimi): kasaya geri gelen odeme kalemi de geri getirir; oteki masanin arada ekledigi ve odedigi kalem oyle kalir.
// Adimin dokundugu kalem bu arada degistiyse catisma: kasa donup borc kalsaydi para cogalirdi
export function mergeLoans(now, from, to) {
  const [n, a, b] = [now, from, to].map(byKey);
  const touched = touchedLoans(a, b);
  if (touched.some((k) => !same(n.get(k), a.get(k)))) return CLASH;
  const out = idList(now).filter((l) => !touched.includes(l.k));
  idList(to).forEach((l, i) => { if (touched.includes(l.k)) out.splice(Math.min(i, out.length), 0, l); });
  return out.length ? out : undefined;
}
// Capanin siniri (or. ordu tabani eksi olamaz): iki masanin farklari toplaninca asan deger kirpilir, yoksa kart okunurken capa butunuyle
// duser ve ulke savasin, bagin ve acilis aciginin etkisinden cikardi
const ANCHOR_RANGE = { ...Object.fromEntries(Object.entries(MODEL_SCALAR_ANCHORS).map(([k, r]) => [`model.anc.${k}`, r])), 'model.anc.army': [0, MODEL_SCALAR_ANCHORS.army[1]] };
const inRange = (path, v) => { const r = ANCHOR_RANGE[path]; return r ? Math.min(r[1], Math.max(r[0], v)) : v; };
// Eksi olamayan buyuklukler: oteki masa bu arada degeri cok kucuk yazdiysa adimin farki ondan buyuk kalir (nufus ya da GSYIH eksiye inerdi);
// o zaman adimin orani geri alinir
const SIZES = new Set(['baseIncome', 'baseExpense', 'model.anc.gdp', ...['gdp', 'population', 'exports', 'imports', 'debt', 'laborForce', 'employed', 'unemployed', 'dependents', 'subsistence'].map((k) => `econ.${k}`)]);
const shifted = (path, now, from, to) => {
  const v = now + to - from;
  return v <= 0 && now > 0 && from > 0 && to > 0 && (SIZES.has(path) || path.startsWith('model.anc.n.')) ? now * (to / from) : v;
};
// Pay olarak donen deger: sayi ve sarsinti. Bugunku deger adimdan onceki degere esit olsa da payin dondugu anlamina gelmez (v49 X-1: iki masa
// esit tutar yazdi, biri geri aldi): esitlik yalniz kumelerde ve metinde "zaten dondu" demektir
const SHARED = new Set(['model.anc.mil', 'model.raised', 'shocks.war', 'shocks.crisis']);
const additive = (path, now, from, to) => SHARED.has(path) || (num(now) && num(from) && num(to));
// Sayiyi bu arada masa elle yazdi: egilim kaydi (card.prev) adimdakinden baska. Hareket, odeme ve takviye egilimi dusurur
const typed = (c, path) => c.now.prev && Object.hasOwn(c.now.prev, path) && c.now.prev[path] !== (c.from.prev || {})[path];
// Kasa adimdan onceki tutarinda: pay gercekten donmus mu, yoksa arada ayni tutar mi gidip geldi? Pay donmus sayilir: adimin satiri defterle
// birlikte silindiyse (dolu defterde kendiliginden de duser) ya da masa kasayi bu arada elle yazdiysa (hand: handShift toplami). Eski
// surumun dosyasinda hand yoktur, egilim soyler
function cashBack(c) {
  const own = rowsLess(idList(c.from.ledger).slice(fallen(c.from.ledger, c.to.ledger)), c.to.ledger);
  if (own.length && idList(c.now.ledger).length < GOV_LIMITS.ledger && rowsLess(own.map((x) => JSON.parse(x)), c.now.ledger).length === own.length) return true;
  return num(c.hand) ? Math.abs(c.hand) > cashDust(c.now.econ.budget) : typed(c, 'econ.budget');
}
function merge(now, from, to, path, c) {
  const { keep } = c;
  if (same(from, to)) return now;
  if (path === 'ledger') return mergeLedger(now, from, to); // satirin yeri hep tarihinden bulunur: dosyadan donen adim bellektekiyle ayni sirayi verir
  if (same(now, from)) return to;
  if (same(now, to) && !isObj(now) && (!additive(path, now, from, to) || (path === 'econ.budget' ? cashBack(c) : typed(c, path)))) return now;
  if (path === 'model.mix') return now; // SPEC-v50: suren olaylarin gecici payi catisma saymaz
  if (path === 'track') return now; // SPEC-v44 3.1: gecmis cizgi catisma saymaz
  if (path === 'loans') return mergeLoans(now, from, to);
  if (path === 'delegation.profiles' || path === 'delegation.groups') return mergeIds(now, from, to);
  if (path === 'relations') return mergeRows(now, from, to);
  if (path === 'shocks.war') return mergeShock(now, from, to);
  if (path === 'shocks.crisis') { // son kaynak kalir; kalan sarsinti bu adimin kendisiyse kaynagi da gider
    const v = mergeShock(now, from, to);
    const { src } = now && !(from && now.src === from.src) ? now : to || now || {};
    return v && src ? { ...v, src } : v;
  }
  if (path === 'model.anc.mil') return (now || 0) + (to || 0) - (from || 0) || undefined; // olmayan pay sifirdir (SPEC-v46 0)
  if (path === 'model.raised') return Math.max(0, (now || 0) + (to || 0) - (from || 0)) || undefined; // bu ay alinan borc da oyle (K4)
  // SPEC-v46 2: topragin koken agirligi [kn, kg]
  if (path.startsWith('land.') && [now, from, to].every(Array.isArray)) return now.map((x, i) => Number(Math.max(1e-9, x + to[i] - from[i]).toPrecision(12)));
  if (num(now) && num(from) && num(to)) {
    const v = inRange(path, shifted(path, now, from, to));
    if (path === 'econ.budget') return Math.round(v * 100) / 100; // kasa kurusuna kadar
    return Number.isInteger(now) && Number.isInteger(from) && Number.isInteger(to) ? Math.round(v) : Number(v.toPrecision(12));
  }
  if (![now, from, to].every((x) => x === undefined || isObj(x))) return keep ? now : CLASH;
  const out = { ...now };
  for (const k of new Set([...Object.keys(from || {}), ...Object.keys(to || {})])) {
    if (!path && SKIP.has(k)) continue;
    const v = merge(now && now[k], from && from[k], to && to[k], path ? `${path}.${k}` : k, c);
    if (v === CLASH) return CLASH;
    if (v === undefined) delete out[k]; else out[k] = v;
  }
  return Object.keys(out).length ? out : undefined;
}

// Adim kartta yalniz tarafla ilgili alanlara mi dokundu: ordu tabani (taraf baska ulkeye baglandi, server/ops-gov.js settlePartyArmies) ve
// delegasyon (taraf ulkeyi oynuyor, SPEC-v42 2.4)
export const anchor = (c) => (isObj(c) && isObj(c.model) && isObj(c.model.anc) && num(c.model.anc.army) ? c.model.anc.army : null);
const bare = (c) => ({ ...c, delegation: null, updatedAt: 0, ...(anchor(c) !== null ? { model: { ...c.model, anc: { ...c.model.anc, army: 0, mil: 0 } } } : {}) });
// SPEC-v46 0: eski kartta yapilan bag adimi geri alinirken kart yeni kurallara acilmissa ordu tabani birlikteki gercek giderle kayar
// (server/ops-gov.js settleOpened); mergeCard o tabana dokunmaz
export const openedSince = (now, from, to) => !!now && upOpen(now.model) && anchor(from) !== anchor(to) && ![from, to].some((c) => c && upOpen(c.model));
export const partyOnly = (a, b) => isObj(a) && isObj(b) && sameJson(bare(a), bare(b));
// Kurulumla dogan kart, dogdugundan beri yalniz taraf ve baska kurulumlarin iliski satirlariyla mi degisti (o zaman dogusu geri alinabilir)
const born = (c) => {
  const { m: _m, ...anc } = (c.model && c.model.anc) || {}; // eslint-disable-line no-unused-vars
  return bare({ ...c, relations: null, ...(c.model ? { model: { ...c.model, anc } } : {}) });
};
export const sameBorn = (a, b) => isObj(a) && isObj(b) && sameJson(born(a), born(b));

// Iki kart kaydindan biri otekine borclu mu (adimin once ya da sonrasinda)
const owes = (x, id) => [x.before, x.after].some((c) => isObj(c) && Array.isArray(c.loans) && c.loans.some((l) => isObj(l) && l.lender === id));
export const lentWith = (x, y) => owes(x, y.id) || owes(y, x.id);

// hand: adimdan bu yana kasaya elle yazilan toplam tutar (handShift); null: bilinmiyor. own: adim bir borc islemi (gov:loan). redo: adim ileri aliniyor.
// paid, gone: loanMoved
export function mergeCard(now, from, to, { keep = false, hand = null, own = false, redo = false, paid, gone } = {}) {
  if (![now, from, to].every(isObj)) return null;
  // bu arada yeniden dengelenen ya da baska bir tarihe islenen kartin fiyat endeksi baska bir tabandandir
  if (now.model && from.model && now.model.price !== from.model.price && !same(from.model.price, to.model && to.model.price)) return null;
  if (!keep && now.currency !== from.currency && from.currency === to.currency) return null; // fark eski parayladir
  // silinmis kaydi oteki masa sonradan geri getirdi: borcun alinisi geri donuyorsa kalem de onunla gider (odenmemisse: tutari alindigi gibi)
  const taken = takenBy(...(redo ? [from, to] : [to, from])).filter((k) => ![from, to].some((c) => byKey(c.loans).has(k)));
  if (taken.length) from = { ...from, loans: [...idList(from.loans), ...idList(now.loans).filter((l) => taken.includes(l.k) && loanRows(from, l.k).some((x) => x.loan.kind === 'take' && x.loan.amt === l.amount))] };
  if (loanMoved(now, from, to, { own, redo, paid, gone })) return null;
  const out = merge(now, from, to, '', { now, from, to, keep, hand });
  if (out === CLASH || !isObj(out)) return null;
  // adimin borca yazdigi para arada gecen ay basinda ic borca girdiyse oradan duser (SPEC-v47 B1: para kaybolmasin)
  const raised = (c) => (isObj(c.model) && num(c.model.raised) ? c.model.raised : 0);
  const folded = keep ? 0 : Math.round(raised(from) - raised(to) - raised(now));
  if (folded > 0 && isObj(out.econ) && num(out.econ.debt)) out.econ = { ...out.econ, debt: Math.max(0, out.econ.debt - folded) };
  // SPEC-v48: GSYIH'si bu adimdan sonra silinen ulkede adimin buyumesi gelirin endeksindedir (model.rise): fiyat geri giderken o da gider
  const real = (c) => (isObj(c.econ) && c.econ.gdp > 0 && isObj(c.model) ? c.econ.gdp / c.model.price : 0);
  if (keep && out.model && now.model && isObj(now.model.anc) && num(now.model.anc.inc) && !real(now) && real(from) && real(to)) {
    out.model = { ...out.model, rise: Number((((now.model.rise || 1) * real(to)) / real(from)).toPrecision(12)) };
  }
  if (openedSince(now, from, to)) return { ...out, model: { ...out.model, anc: now.model.anc } };
  // acilmis kartta ordu tabani eksi olabilir (kadro tabani): fark kirpilmadan islenir
  if ([now, from, to].every((c) => upOpen(c.model))) return { ...out, model: { ...out.model, anc: { ...out.model.anc, army: now.model.anc.army + to.model.anc.army - from.model.anc.army } } };
  return out;
}
