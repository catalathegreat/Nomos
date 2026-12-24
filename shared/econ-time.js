// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Bagli ekonominin zaman katmani (docs/SPEC-v39.md 4.4, 4.6).
// Oyun tarihi ilerleyince model acik ya da borc kalemli kart icin kasa, borc kalemleri, GSYIH, fiyat endeksi, nufus ve dereceler
// birlikte islenir. Saf modul: karti degistirmez, yeni karti dondurur; sunucu (server/ops-gov.js settlePlan) ayni islemde yazar.
// Butun rakamlar komitenin kurgusudur.
//
// Aralik takvim ayi sinirlarindan alt adimlara bolunur. Her alt adimin oranlari (buyume, enflasyon, bag paylari) adimin basindaki
// durumdan ve o takvim ayinin ilk gunundeki kur soku sonumuyle hesaplanir; kasa gun gun (her gun o gunun GSYIH ve fiyatiyla)
// birikir. Boylece 30 kez "+1 gun" ile bir kez "+1 ay" ayni sonucu verir. Dereceler ay basinda, o gunun durumuyla bir basamak oynar;
// okuryazarlik (slow), ucretlerin fiyatlara uyarlanmasi ve politika faizinin ic borca gecisi (debtRate) de ay basinda isler.
//
// SPEC-v40: kartlar ay ay BIRLIKTE islenir (settleTogether). Her ay butun kartlar o ayin kur tablosuyla islenir; ay basinda kur, parayi
// kullanan bagli ulkelerin enflasyonu ile dolarin enflasyonu arasindaki fark kadar kayar (shared/fx.js driftRates). Kart basina islem
// openSettle'in dondurdugu oturumdur: step(fx) bir alt adim, finish(fx) defter satiri ve kart. settleCard tek karti sabit kurla isler.
//
// SPEC-v41: ay basinda sirayla kur kayar, multeciler komsuya gecer (5.4) ve ulkeler arasi baglarin buyukluk payi yenilenir. Alacakli
// ulke, borclunun gun gun odedigi faizi ayni gunlerde alir; anapara iki kasada ayni gun oynar. Savas yorgunlugu ve siyasi sarsinti
// (card.shocks) kur soku gibi ayin ilk gunundeki sonmus degeriyle okunur. Ordu capasi olmayan (v41 oncesi) kartta capa burada yazilir.
// SPEC-v42: suren olaylarin (world.crises) payi da ayin ilk gunundeki siddetiyle.
// SPEC-v43 3: gercek veriyle kurulan ulkenin acilistaki acigi gun gun yeni borcla kapanir (flow.finK). Ay boyunca alinan borc kartta birikir
// (model.raised) ve ay basinda ic borca girer: faizi ertesi aydan isler, boylece gun gun islemek ayni sonucu verir.
// SPEC-v46 1 (K4): alinan borc o gunun gercek acigini asmaz; kasasi bos gercek ulkede kapanmayan acik da gun gun borca girer (raised). Ic borcu
// bilinmeyen ulkede toplam model.raised'de kalir ("başından beri alınan borç").
// SPEC-v46 Y9: borcunu odeyemeyen ulke (model.unpaid, ay basinda belirlenir) o ay dis faiz ve anapara odemez: faiz ay basinda kalemin tutarina
// eklenir (loan.late: odenmeyen toplam), vade bir yil kayar, alacakli para almaz. Eksi kasa DEFAULT.floor aylik gelirde durur, fazlasi odenmeyen giderdir
// (src.unp). O12: kur ay basinda slipOf kadar da kayar. O13: model.rateRef, O14: model.flee, O15: model.demand ay basinda oynar.
// SPEC-v47 B2: bosalan kasanin acigi da gun gun borca girer (carries); eksi kasa ay baslarinda en cok bir aylik gelir kadar ic borca cevrilir. Borc veren
// kalmadiysa (model.shut, ay basinda belirlenir) acik kasadan eksilir. Ic borcu bilinmeyen ulkede alinan borcun faizi ay basinda borca eklenir.
// SPEC-v44 3.1: gecilen her ay basinin bes gostergesi kartin gidisine (card.track, shared/gov-track.js) yazilir: o gunun ekrandaki degerleri.
import {
  econView, flowParts, modelOf, priceOf, wageOf, popOf, trendOf, slowOf, debtRateOf, debtSpread, viewInputs, simOf, liveRules, liveTarget, liveGaps, bandsOf, slowNext, RULES, OFF_MAX,
  PRICE_MIN, PRICE_MAX, WAGE_CATCHUP, RATE_PASS, gateOpen, upOpen, openGate, MISSING, guestsOf, guestShare, tradeOf, levelSlot, coupOf,
  OFF_DEEP, DEFAULT, DEFAULT_MONTHS, RATE_FADE, ripen, openingAnchors, slipOf, riskOf, debtOf, facOver, calmCash, looseCash, carries, loadGap, noLender, nextRef, ownInterest, finMost, armyHead, baseOf, shareOf, withShare, withHead, riseOf, RISE, DEBT_CALM,
} from './econ-link.js';
import { shockAt, shockEntry, shockScore, pruneShocks } from './shocks.js';
import { tradeShift } from './ties.js';
import { crisisForces, crisisMix, keepMix, sameForces } from './crises.js';
import { heldGains, tieWeight } from './world-inputs.js';
import { headUsd } from './upkeep-cost.js';
import { neighboursOf } from './neighbours.js';
import { daysBetween, daysInMonth, isGameDate, settleAmount, accrueExact, SETTLE_DAYS_MAX } from './economy.js';
import { cardCurrencyCode, conv, perUsd, shockOf, depAtDay, driftRates, ownsCurrency, minorOf, FX_BASE, USD_INFLATION } from './fx.js';
import { redactGov, levelIndex, blankCash, MODEL_STATE } from './gov.js';
import { addTrack, openValues, trackRow, trackSkip } from './gov-track.js';

export const LAST_MAX = 12; // model.last satir tavani
const SRC_KEYS = Object.freeze(['inc', 'exp', 'fac', 'tar', 'int', 'fxi', 'army', 'lend', 'fin', 'occ', 'unp']);
// SPEC-v41 5.4: istikrari kalmayan ulkeden her ay nufusun binde ucu, savas yorgunlugu 60'i asan ulkeden binde ikisi (100'de binde besi)
// goc eder; ikisi birlikte en cok binde bes. Bir komsu her kaynaktan ayda nufusunun en cok binde besini alir, fazlasi yurt disina gider (kucuk
// komsunun nufusu ve uretimi gocle katlanmasin). Gelenler iki yilda ceyrege inecek bicimde uyum saglar (yuk olmaktan cikar)
export const FLIGHT = Object.freeze({ collapse: 0.003, war: 0.002, warFull: 0.005, warFrom: 60, max: 0.005, host: 0.005 });
// SPEC-v46 O14: istikrara gore (Yok, Yetersiz) aylik goc payi; yalniz acilistaki dereceden dusus sayilir ve iki yilda yariya iner
const FLIGHT46 = Object.freeze([0.003, 0.001, 0, 0, 0, 0]);
const FLIGHT_HALF = 24;
// SPEC-v46 O16 (EK-18): en ust dereceye cikan kitlik ve salginin aylik olumu, nufusun payi
const TOLL = Object.freeze([['health.famineRisk', 0.0005], ['health.epidemicRisk', 0.0002]].map(([k, share]) => ({ k, share, i: levelSlot(k) })));
// SPEC-v46 O15: dunya talebi. Bir ulkenin sapmasi: uretim carpaninin kaybi ve iki yillik buyume farki. Agirlik GSYIH'dir (komsu ve anlasmali ulke NEAR kat);
// komitede olmayan dunya WORLD_USD'ye tamamlanir ve sapmaz. Ihracat sapmanin yarisi kadar oynar. up, down: talebin hedefe aylik yaklasmasi
export const DEMAND = Object.freeze({ world: 1.1e14, near: 4, years: 2, pass: 0.5, min: -30, max: 10, up: 0.12, down: 0.5 });
const GUEST_KEEP = 0.5 ** (1 / 12);
export const LEDGER_MAX = 300; // shared/gov.js GOV_LIMITS.ledger
// SPEC-v39 karar K-C: para degerleri |x| < 1e21 (shared/gov.js GOV_LIMITS.money)
const NUM_MAX = 1e21;
const CARRY_SCALE = 1e9; // shared/economy.js settleAmount ile ayni artik kurali
const CARRY_MIN = 1e-6;
const POP_ROUNDS = 1e7; // bundan buyuk nufusta gunluk yuvarlama yillarca onemsiz kalir
// Nufusla olceklenen kisi sayilari (yalniz sayi olarak saklananlar)
export const POP_KEYS = Object.freeze(['population', 'laborForce', 'employed', 'unemployed', 'subsistence', 'dependents']);
// Kartin anahtar sirasi (SPEC 2.5)
export const CARD_ORDER = Object.freeze(['id', 'updatedAt', 'visibility', 'delegation', 'secret', 'currency', 'currencyNote', 'econ', 'welfare',
  'health', 'people', 'extra', 'relations', 'regions', 'cabinet', 'parties', 'security', 'events', 'baseIncome', 'baseExpense', 'policy', 'loans',
  'settledThrough', 'settleCarry', 'ledger', 'model', 'shocks', 'real', 'est', 'land', 'track', 'notes', 'prev']);

const q = (x, n) => Math.round(x * n) / n;
// Bir yil sonra ayni gun (29 Subat: 28)
function yearLater(d) {
  const p = parts(d);
  return fmt(p.y + 1, p.mo, Math.min(p.day, daysInMonth(p.y + 1, p.mo)));
}
// Yeni borc acigin tamamini mi, bir kismini mi kapatiyor, hic mi gerekmiyor (2, 1, 0): adim icinde degisirse tutar gun gun toplanir
const finSide = (p, full) => { const need = p.fin - p.monthly; return need <= 0 ? 0 : need < full ? 1 : 2; };

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const num = (v) => (typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < NUM_MAX ? v : null);
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const tidy = (x) => Number(x.toPrecision(12)); // kayan nokta gurultusu karta yazilmasin
function roundAway(x) {
  const r = Math.round(Math.abs(x));
  return x < 0 && r ? -r : r;
}
// Tam sayiya yuvarlanan kasa tutari ve tasinan artik (shared/economy.js settleAmount kurali)
function restOf(total) {
  const amount = roundAway(total);
  const rest = Math.round((total - amount) * CARRY_SCALE) / CARRY_SCALE;
  return { amount, carry: Math.abs(rest) >= CARRY_MIN && Math.abs(rest) < 1 ? rest : 0 };
}
const NONE = Object.freeze([]);
const STAB_AT = levelSlot('welfare.stability');
const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const pos = (v) => typeof v === 'number' && Number.isFinite(v) && v > 0 && v < NUM_MAX;
// "YYYY-MM-DD" -> gun numarasi (gecerli tarih denetlenmis olmali)
function dayNo(d) {
  const p = parts(d);
  const dt = new Date(Date.UTC(2000, p.mo - 1, p.day));
  dt.setUTCFullYear(p.y);
  return Math.round(dt.getTime() / 86400000);
}

// Model acik ya da borc kalemi olan kart bu yoldan islenir; oteki kartlar bugunku kasa islemesinden gecer (SPEC 4.6).
export function usesEconTime(card) {
  return !!modelOf(card) || (isObj(card) && Array.isArray(card.loans) && card.loans.length > 0);
}

// ---------------------------------------------------------------- takvim

function parts(d) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d);
  return { y: Number(m[1]), mo: Number(m[2]), day: Number(m[3]) };
}
const fmt = (y, mo, day) => `${String(y).padStart(4, '0')}-${String(mo).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

// [from, to] araliginin takvim ayi alt adimlari: { a, b, d (gun), dim (a'nin ayinin gun sayisi), dimB (b'nin ayinin), ms (a'nin ayinin
// ilk gunu), crosses (b ay basi), last (araligin sonu), bN (b'nin gunu) }. Adim a'dan sonraki gunleri b dahil sayar (shared/economy.js accrue kurali): b ay basiysa son gun
// yeni aya aittir ve o ayin gun sayisiyla bolunur.
export function monthSteps(from, to) {
  const out = [];
  if (!isGameDate(from) || !isGameDate(to)) return out;
  const p = parts(from);
  let y = p.y;
  let mo = p.mo;
  let day = p.day;
  let a = from;
  let aN = dayNo(from);
  const toN = dayNo(to);
  while (aN < toN) {
    const dim = daysInMonth(y, mo);
    const ny = mo === 12 ? y + 1 : y;
    const nmo = mo === 12 ? 1 : mo + 1;
    const msN = aN - (day - 1);
    const nmN = msN + dim; // sonraki ayin ilk gunu
    const crosses = nmN <= toN;
    const bN = crosses ? nmN : toN;
    const b = crosses ? fmt(ny, nmo, 1) : to;
    out.push({ a, b, d: bN - aN, dim, dimB: crosses ? daysInMonth(ny, nmo) : dim, ms: fmt(y, mo, 1), crosses, last: bN >= toN, aN, bN, msN });
    a = b;
    aN = bN;
    y = ny;
    mo = nmo;
    day = 1;
  }
  return out;
}

// Verilen gunden sonraki ilk ay basi. Butun kartlar ayni ay basini sorar: son sorulan gun hatirlanir
let monthEnd = { day: NaN, end: 0 };
function endOf(dayN) {
  if (monthEnd.day !== dayN) {
    const d = new Date(dayN * 86400000);
    monthEnd = { day: dayN, end: Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) / 86400000 };
  }
  return monthEnd.end;
}

// Ayni araligin adimlari (salt okunur) kartlar arasinda paylasilir: komitenin kartlari hep ayni gunden ayni gune islenir
let shared = { from: '', to: '', steps: [] };
function stepsOf(from, to) {
  if (shared.from !== from || shared.to !== to) shared = { from, to, steps: monthSteps(from, to) };
  return shared.steps;
}

// ---------------------------------------------------------------- yardimcilar

function ordered(card) {
  const out = {};
  for (const k of CARD_ORDER) if (hasOwn(card, k) && card[k] !== undefined) out[k] = card[k];
  for (const k of Object.keys(card)) if (!hasOwn(out, k) && card[k] !== undefined) out[k] = card[k];
  // prev her zaman sonda
  if (hasOwn(out, 'prev')) { const p = out.prev; delete out.prev; out.prev = p; }
  return out;
}

// Adimin gun gun toplaminin kapali bicimi (vadesiz adim). Gunun GSYIH'si gdp0 x f1^k, fiyati p0 x p1^k; gun k agirligi 1/ayin gunu
// (son gun yeni aya aitse o ayin). Gelir, gumruk ve ithalat olcekle (s), gider fiyat x nufusla dogrusal oldugundan toplam geometrik
// dizilerle bulunur; gercek olcek adim icinde 0,25 ya da 4 sinirina degebilirse null (cagiran gun gun toplar). flowParts ile ayni
// formul. n0, n1: nufus endeksi ve gunluk carpani. Eksi kasanin faizi (B45) bu bicimde yok: kasa adim icinde eksiye dusebilecekse gun gun.
// Ordu gideri (SPEC-v41 3) kisi basi GSYIH'yi izler: GSYIH / nufus da geometrik dizidir.
// r1: GSYIH'si girilmemis ulkenin gelirinin gunluk buyumesi (flow.rise adimin ilk gunundeki hali)
function stepClosed(flow, gdp0, f1, p0, p1, fxi, st, n0, n1, lend0, t0 = 1, t1 = 1, o1 = 1, r1 = 1) {
  const d = st.d;
  if (r1 !== 1) {
    const rn = flow.rise * r1 ** (d - 1);
    if (!(rn > RISE[0] && rn < RISE[1])) return null;
  }
  const last = st.crosses ? 1 / st.dimB - 1 / st.dim : 0;
  const W0 = d / st.dim + last;
  const geo = (a, end = a ** (d - 1)) => (a === 1 ? W0 : (a ** d - 1) / (a - 1) / st.dim + last * end);
  let fEnd; // f1'in son gunku kuvveti
  let sA = 0;
  let sB = 1;
  if (flow.sOn && typeof gdp0 === 'number') {
    sA = gdp0 / flow.ancGdp;
    sB = flow.gdpFac / flow.ancGdp;
    fEnd = f1 ** (d - 1);
    const pEnd = p0 * p1 ** (d - 1);
    const a0 = sA / p0;
    const a1 = (sA * fEnd) / pEnd;
    const b0 = sB / p0;
    const b1 = sB / pEnd;
    if (!(Math.min(a0, a1) + Math.min(b0, b1) > 0.25 && Math.max(a0, a1) + Math.max(b0, b1) < 4)) return null;
  }
  const Wa = sA ? geo(f1, fEnd) : 0;
  const sSum = sA * Wa + sB * W0; // sum w_k s_k
  const inc = flow.bi * flow.incM * (!flow.model ? W0 : flow.sOn ? sSum : p0 * flow.rise * geo(p1 * r1));
  const exp = flow.model ? flow.be * flow.expM * p0 * n0 * t0 * geo(p1 * n1 * t1) : flow.be * W0;
  let tar = 0;
  if (flow.model && flow.tau !== null && flow.imp) {
    const impSum = flow.imp.scaled ? flow.imp.base * flow.imp.mul * (flow.tb ? (p0 * flow.rise * geo(p1 * r1)) / flow.tb : sSum) : flow.imp.base * flow.imp.mul * W0;
    tar = (Math.sign(flow.tau) * Math.min(Math.abs(flow.tau) / 100, 1) / 12) * impSum;
  }
  const int = (flow.model ? flow.int : 0) * W0;
  const fac = flow.facSum * W0;
  const fx = fxi * W0;
  const army = flow.armyK && typeof gdp0 === 'number'
    ? ((flow.armyK * flow.gdpMul) / n0) * (gdp0 * geo(f1 / n1) + (flow.gdpFac ? flow.gdpFac * geo(1 / n1) : 0)) : flow.armyK || flow.armyH ? (((flow.armyK * flow.bulk + flow.armyH) * p0 * flow.rise) / n0) * geo((p1 * r1) / n1) : 0;
  const lend = lend0 * W0;
  const occ = flow.occ ? flow.occ.gain * geo(o1) - flow.occ.lost * inc : 0;
  const monthly = inc - exp + fac + tar - int - fx - army + lend + occ;
  let fin = flow.finK && typeof gdp0 === 'number' ? flow.finK * flow.gdpMul * (gdp0 * geo(f1) + flow.gdpFac * W0) : flow.finK * flow.bulk * p0 * flow.rise * geo(p1 * r1);
  if (flow.up && fin) fin = clamp(-monthly, 0, fin); // adim boyunca ayni yanda kaliyorsa (step, sameSide)
  return { monthly: fin ? monthly + fin : monthly, inc, exp, fac, tar, int, fxi: fx, army, lend, fin, occ };
}

// ---------------------------------------------------------------- gidis (SPEC-v44 3.1)

// Etkin karttan (econView(...).card) bes gosterge, shared/gov-track.js TRACK_KEYS sirasiyla
export function trackValues(card) {
  const E = isObj(card.econ) ? card.econ : {};
  const st = levelIndex(isObj(card.welfare) ? card.welfare.stability : undefined);
  return [st < 0 ? null : st, num(E.inflation), num(E.gdpGrowth), num(E.budget), num(E.gdp)];
}

// O gun oteki izleyiciye kapali bolumler. ctx.hidden: haritada herkese acik olmayan devlet; sonradan aciklaninca gizli aylari okunmaz
const trackSecret = (card, ctx) => (ctx.hidden ? ['econ', 'welfare'] : Array.isArray(card.secret) ? card.secret : []);

// Bagsiz kartin (gelir ve gideri duz islenen) gidisi: yalniz kasa oynar. monthly, carry: shared/economy.js settleAmount girdileri
export function plainTrack(card, to, monthly, carry, ctx) {
  const own = trackValues(econView(card, { ...ctx, brief: true }).card);
  const from = card.settledThrough;
  const row = (cash) => { const v = own.slice(); v[3] = cash; return trackRow(v, openValues(v, null, trackSecret(card, ctx))); };
  const cash = (d) => (own[3] ?? 0) + settleAmount(monthly, from, d, carry).amount;
  return addTrack(card.track, { date: from, row: row(own[3]) },
    stepsOf(from, to).filter((s) => s.crosses).map((s) => ({ date: s.b, row: row(own[3] === null && !monthly ? null : cash(s.b)) })));
}

// ---------------------------------------------------------------- settleCard

// card: ham hukumet karti (settledThrough dolu). ctx: { to, fx, world?, contribs?, facilityNets?, state? } (econView ile ayni girdiler).
// Tek basina islenen kart baska karta para ya da kisi gecirmez: alacakli payi ve goc icin settleTogether.
// Doner:
//   null                       islenecek gun yok (tarih yok ya da geri gidiyor, kart henuz baslamamis)
//   { skip: 'days' | 'limit' } 3660 gunu asan aralik ya da 1e21 sinirini (K-C) asan tutar (kart bugunku gibi atlanir)
//   { card, amount, carry, days, rows, skippedLoans, last }
//     amount: kasa satirinin tutari (tam sayi); rows: deftere eklenen satirlar (vade satirlari ve kasa satiri);
//     skippedLoans: kuru eksik oldugu icin faizi ve vadesi islenmeyen kalemlerin k'leri
export function settleCard(card, ctx = {}) {
  const run = openSettle(card, ctx);
  if (!run || run.skip) return run;
  while (run.next()) if (!run.step(run.fx0)) return { skip: 'limit' };
  return run.finish(run.fx0);
}

// Kartlari (hepsi { id, card, world?, contribs?, facilityNets? }) `to` gunune kadar birlikte isler; ay baslarinda kur enflasyon
// farkiyla kayar. Kaymaya yalniz o ay basini bu islemde gecen bagli kartlar katilir: geri alinip yeniden ilerletilen tarihte ayni ay iki
// kez sayilmaz. Sinira takilan kart (skip) otekileri etkilemesin diye onsuz yeniden islenir.
// SPEC-v41: ties settings.ties, impact "Savaşın ülkelere etkisi" (0: goc ve baglar islenmez; alacak ayardan bagimsizdir), cardOf(id) haritadaki ulkenin karti
// ya da null (alacakli ve komsu listede olmayabilir), still: yalniz kart (elle gov:settle): kur, goc ve bag payi oynamaz, alacak islenir.
// near(id): kara komsulari (haritadaki devletlerle shared/land-neighbours.js). held: isgal altindaki iller (world-inputs.js heldRows); tutanin geliri her
// ay basinda sahibin ve tutanin o gunku gelirinden yeniden bulunur, ay icinde onlarla birlikte buyur: tek atlayis gun gun ilerlemekle ayni.
// Doner: { results: Map(id -> settleCard sonucu), fx, codes (kayan para kodlari), ties (degismediyse girdinin kendisi), side: Map(listede
// olmayan ulke -> { people, rows: [{ date, amount, interest?, loan }] }), moves: [{ from, to (null: yurt disi), n }], tolls: [{ id, kind (alan), n }] (kitlik ve salgin olumleri) }
export function settleTogether(list, { to, fx = null, ties = null, impact = 1, cardOf = () => null, still = false, near = neighboursOf, held = NONE } = {}) {
  const results = new Map();
  for (let pass = [...list]; ;) {
    const out = new Map();
    const runs = [];
    for (const x of pass) {
      const run = openSettle(x.card, { to, fx, contribs: x.contribs, facilityNets: x.facilityNets, world: x.world, hidden: x.hidden, impact });
      if (!run || run.skip) results.set(x.id, run); else runs.push({ x, run, st: run.next(), gdp: 0, dev: 0, usd: 0 });
    }
    for (const r of runs) r.run.pulse(r);
    const byId = new Map(runs.map((r) => [r.x.id, r.run]));
    const rows = new Map(runs.map((r) => [r.x.id, r]));
    const side = new Map();
    const sideOf = (id) => { if (!side.has(id)) side.set(id, { people: 0, rows: [] }); return side.get(id); };
    const moves = new Map(); // 'nereden|nereye' -> kisi
    let coupled = false;
    // alacaklar: ayni gunden islenen alacakli payini gun gun alir; oteki durumda borclunun odedigi ay ay aktarilir
    for (const { x, run } of runs) {
      for (const b of run.debts()) {
        const who = b.L.lender;
        if (who === x.id || !cardOf(who)) continue;
        coupled = true;
        const t = byId.get(who);
        if (t && t.from === run.from) t.hold(b);
        else run.emit(b, (row) => { if (t) t.receive(row); else sideOf(who).rows.push(row); });
      }
    }
    let bonds = ties;
    const tied = impact > 0 && Array.isArray(ties) && ties.length > 0;
    const cardNow = (id) => { const r = byId.get(id); return r ? r.now() : cardOf(id); };
    const weigh = (fresh) => {
      const next = bonds.map((t) => {
        if (!fresh && t.w !== undefined) return t;
        const w = tieWeight(cardNow(t.a), cardNow(t.b), table);
        return w === null || w === t.w ? t : { ...t, w };
      });
      if (next.every((t, i) => t === bonds[i])) return;
      bonds = next;
      for (const id of new Set(bonds.flatMap((t) => [t.a, t.b]))) { const r = byId.get(id); if (r) r.trade(tradeShift(id, bonds, (t) => (cardOf(t.a) && cardOf(t.b) ? t.w ?? null : null), impact)); }
    };
    let table = fx;
    if (tied) weigh(false);
    // dunya talebi (SPEC-v46 O15): ay basinda, o ay islenen butun ulkelerin durumundan
    const trades = new Map();
    for (const t of tied ? ties : []) if (t.kind === 'trade') for (const [a, b] of [[t.a, t.b], [t.b, t.a]]) trades.set(a, [...(trades.get(a) || []), b]);
    const ring = new Map(); // ulke -> ortaklari (komsu ve anlasmali; runs satirlari), islem boyunca ayni
    const ringOf = (id) => {
      let x = ring.get(id);
      if (!x) ring.set(id, x = [...new Set([...near(id), ...(trades.get(id) || [])])].filter((o) => o !== id && rows.has(o)).map((o) => rows.get(o)));
      return x;
    };
    const worldDemand = (crossed) => {
      let [sum, off] = [0, 0];
      for (const r of runs) {
        r.usd = (r.gdp && conv(r.gdp, r.run.code, FX_BASE, table)) || 0; // kuru olmayan para sayilmaz
        sum += r.usd;
        off += r.usd * r.dev;
      }
      for (const r of crossed) {
        let [n, d] = [off - r.usd * r.dev, Math.max(DEMAND.world, sum)];
        if (off) for (const o of ringOf(r.x.id)) {
          n += (DEMAND.near - 1) * o.usd * o.dev;
          d += (DEMAND.near - 1) * o.usd;
        }
        r.run.demand(n / d);
      }
    };
    // goc: ay basinda, o gunun nufusundan; komsulara esit bolunur, karti ya da nufusu olmayan komsunun payi ve sigmayan yurt disina duser
    // leaving: herkesin payi tasimadan onceki durumdan (kartin adiminda) bulunur: ulkelerin sirasi sonucu degistirmez
    const flee = (leaving) => {
      coupled = true;
      const room = new Map(); // komsu -> bir kaynaktan alabilecegi kisi (kimse tasinmadan once)
      for (const to2 of leaving.flatMap((x) => near(x.id))) if (!room.has(to2)) room.set(to2, Math.floor(FLIGHT.host * (byId.has(to2) ? byId.get(to2).people() : peopleOf(cardOf(to2)))));
      for (const { id, run, n } of leaving) {
        run.leave(n);
        const next = near(id);
        const part = next.length ? Math.floor(n / next.length) : 0;
        let left = n;
        for (const to2 of next) {
          const r = byId.get(to2);
          const share = Math.min(part, room.get(to2));
          if (!share) continue;
          if (r) r.arrive(share); else sideOf(to2).people += share;
          moves.set(`${id}|${to2}`, (moves.get(`${id}|${to2}`) || 0) + share);
          left -= share;
        }
        if (left) moves.set(`${id}|`, (moves.get(`${id}|`) || 0) + left);
      }
    };
    const holders = new Set(held.flatMap((r) => r.gain));
    const spoils = (due, day) => {
      const ahead = (id) => { const r = byId.get(id); return r && r.next().bN === day ? r.now(true) : cardNow(id); };
      const [a, b] = [heldGains(held, cardNow, table), heldGains(held, ahead, table)];
      for (const r of due) if (holders.has(r.x.id)) r.run.occupy(a.get(r.x.id) || 0, b.get(r.x.id) || 0);
    };
    const codes = new Set();
    const failed = new Set();
    for (let open = runs; open.length;) {
      // adimlar ay baslarinda biter: en erken biten gunun butun adimlari ayni kurla
      let day = Infinity;
      for (const r of open) day = Math.min(day, r.st.bN);
      const pulls = [];
      let usd = USD_INFLATION;
      let date = '';
      let ended = false;
      const leaving = [];
      const past = [];
      if (holders.size) spoils(open.filter((r) => r.st.bN === day), day);
      for (const r of open) {
        const { st, run } = r;
        if (st.bN !== day) continue;
        if (st.last) ended = true;
        const ok = run.step(table);
        r.st = run.next();
        run.pulse(r);
        if (!ok) { failed.add(r.x); continue; }
        if (!st.crosses || still) continue;
        const n = impact > 0 && run.mayFlee ? run.flight(impact) : 0;
        if (n > 0) leaving.push({ id: r.x.id, run, n });
        past.push(r);
        const p = run.pull(st);
        if (!p) continue;
        date = st.b;
        if (p.code === FX_BASE) { if (r.x.id === 'USA') usd = p.pi; } else pulls.push(p);
      }
      if (pulls.length && table) {
        const d = driftRates(table, pulls, usd, date);
        table = d.fx;
        for (const k of d.codes) codes.add(k);
      }
      if (leaving.length) flee(leaving);
      if (tied && past.length) weigh(true);
      if (impact > 0 && past.length) worldDemand(past);
      if (ended || failed.size) open = open.filter((r) => !failed.has(r.x) && r.st);
    }
    for (const r of runs) {
      if (failed.has(r.x)) continue;
      const res = r.run.finish(table);
      if (res.skip) failed.add(r.x); else out.set(r.x.id, res);
    }
    for (const x of failed) results.set(x.id, { skip: 'limit' });
    if (failed.size && (codes.size || coupled || bonds !== ties)) { pass = pass.filter((x) => !results.has(x.id)); continue; }
    for (const [id, res] of out) results.set(id, res);
    const tolls = runs.filter((r) => out.has(r.x.id)).flatMap((r) => r.run.tolls().map((x) => ({ id: r.x.id, ...x })));
    return {
      results, fx: table, codes: [...codes].sort(), ties: bonds, side, tolls,
      moves: [...moves].map(([k, n]) => { const [from, into] = k.split('|'); return { from, to: into || null, n }; }),
    };
  }
}
const peopleOf = (card) => Math.max(0, (isObj(card) && isObj(card.econ) && num(card.econ.population)) || 0);

// Kartin islem oturumu: null | { skip } | { fx0, from, next() (siradaki alt adim ya da null), step(fx) (false: sinir asildi), pull(adim)
// (kur kaymasina katkisi ya da null), finish(fx), debts() (alacaklisi yazili kalemler), hold(kalem), emit(kalem, fn), receive(satir),
// flight(impact) (son adimin ay basinda goc eden kisi), leave(n), arrive(n), people(), trade({ cut, gain }), now() (o anki GSYIH ve para) }
function openSettle(card, ctx = {}) {
  if (!isObj(card)) return null;
  const c = ctx || {};
  const from = card.settledThrough;
  const to = c.to;
  if (!isGameDate(from) || !isGameDate(to)) return null;
  const days = daysBetween(from, to);
  if (!(days > 0)) return null;
  if (days > SETTLE_DAYS_MAX) return { skip: 'days' };
  const fx0 = c.fx;
  let fx = fx0;
  const { contribs, facilityNets, world } = viewInputs(card, c);
  const vctx = (date) => ({ fx, gameDate: date, contribs, facilityNets, world });
  let model0 = modelOf(card);
  const C = cardCurrencyCode(card, fx);
  const impact = num(c.impact) ?? (world ? world.impact : 1);
  // eski kart: bugunku ekran tabandir (SPEC-v41 3.1, SPEC-v46 0), yeni kurallar bu gunden calisir
  if (model0 && !upOpen(model0) && impact > 0 && world && num(world.army) !== null) {
    model0 = openGate(card, world, world.before === undefined ? contribs : world.before, fx);
    card = { ...card, model: model0 };
  }

  const up = upOpen(model0);

  // calisan kopya
  const w = { ...card, econ: isObj(card.econ) ? { ...card.econ } : {} };
  let loans = Array.isArray(card.loans) ? card.loans.filter(isObj).map((l) => ({ ...l })) : [];
  w.loans = loans;
  if (model0) w.model = { ...model0, off: isObj(model0.off) ? { ...model0.off } : {} };
  const budget0 = num(card.econ && card.econ.budget) ?? 0;
  const looseCard = looseCash(card);
  let noCash = blankCash(card); // bos kasa: fazla birikmez; acik ve vadesi gelen anapara borca girer
  const carry0 = typeof card.settleCarry === 'number' && Number.isFinite(card.settleCarry) && Math.abs(card.settleCarry) < 1 ? card.settleCarry : 0;
  const gdpStart = num(w.econ.gdp);
  const popStart = {};
  for (const k of POP_KEYS) popStart[k] = num(w.econ[k]);
  // Nufusla olceklenen oteki kisi sayilari ay ay burada buyur; karta yalniz okunacagi zaman yazilir (writeFolk)
  const folkKeys = POP_KEYS.filter((k) => k !== 'population' && popStart[k] !== null);
  const folk = Float64Array.from(folkKeys, (k) => popStart[k]);
  const writeFolk = () => { for (let i = 0; i < folk.length; i++) w.econ[folkKeys[i]] = folk[i]; };

  let exact = 0;
  const src = { inc: 0, exp: 0, fac: 0, tar: 0, int: 0, fxi: 0, army: 0, lend: 0, fin: 0, occ: 0, unp: 0 }; // SRC_KEYS
  const dueRows = [];
  let dueTotal = 0;
  const skipped = new Set();

  // Bos kasali alacakliya donen anapara kasayi acar (yardim ve elle odeme gibi): borclunun odedigi para kaybolmasin. O gune dek acigi zaten borca girdi
  let cashFrom = null; // kasanin acildigi gun
  const openCash = (dayN) => {
    noCash = false;
    cashFrom = dayN;
    exact = 0;
    got = 0;
    dueTotal = 0;
    for (const k of SRC_KEYS) src[k] = 0;
    segs.length = 0;
  };
  // Model kapali ve aralikta vadesi gelen kalem yoksa aylik net sabittir: tutar ve artik bugunku islemeyle bit bit ayni hesaplanir
  // (settleAmount); kalem dokumu ayni gun bolusturmesiyle.
  const dueIn = (L) => isGameDate(L.due) && L.due <= to;
  let constant = !model0 && !(Array.isArray(card.loans) && card.loans.some((L) => isObj(L) && dueIn(L)));
  // Kalemlerin yerel karsiligi ve aylik faizi o ayin kuruyla (shared/fx.js conv ile ayni islem; kurlar setFx'te para basina bir kez
  // okunur); kuru eksik kalem islenmez. from: kalemin parasinin { v: kuru } kaydi, kartin kendi parasinda null.
  let book = [];
  let late = loans.some((L) => 'late' in L); // ertelenen faizi yazili kalem var mi
  const froms = []; // [{ cur, v }]
  const fromOf = (cur) => {
    let x = froms.find((y) => y.cur === cur);
    if (!x) froms.push(x = { cur, v: perUsd(fx, cur) });
    return x;
  };
  let rateTo = C ? perUsd(fx, C) : null;
  const inLocal = (a, b) => (b.from ? (a * rateTo) / b.from.v : a);
  for (const L of loans) {
    if (!pos(L.amount) || typeof L.cur !== 'string') continue;
    const rate = num(L.rate) !== null ? clamp(L.rate, 0, 100) : 0;
    const monthly = C ? conv((L.amount * rate) / 1200, L.cur, C, fx) : null;
    const local = C ? conv(L.amount, L.cur, C, fx) : null;
    if (monthly === null || local === null) { skipped.add(L.k); continue; }
    book.push({ L, own: (L.amount * rate) / 1200, from: L.cur === C ? null : fromOf(L.cur), due: isGameDate(L.due) ? dayNo(L.due) : null, amt: L.amount, dueS: L.due });
  }
  // SPEC-v41 5.4: alacaklar (baska ulkenin bize borcu; ayni bicim) ve odedigi alacakliya ay ay aktarilan kalemler
  let assets = [];
  const emits = [];
  let got = 0; // aktarilan faizin toplami (yerel, kesirli)
  const rateFrom = (cur) => (cur === C ? null : fromOf(cur));
  const segs = []; // sabit yol: [{ from, to, p (flowParts) }]; kur kaymadikca tek parca (bugunku islemeyle bit bit ayni)
  // Kitabin yerel toplamlari, kitap sirasiyla: { own: aylik faiz, all: anapara, abroad: yabanci parayla olan anapara, due: en erken vade }. Ay icinde birkac
  // yerden okunur; kur (setFx), kitap ya da bir kalem (fresh) degisince birakilir
  const sums = { own: 0, all: 0, abroad: 0, due: Infinity };
  let summed = false;
  const sumsOf = () => {
    if (summed) return sums;
    let own = 0;
    let all = 0;
    let abroad = 0;
    let due = Infinity;
    for (let i = 0; i < book.length; i++) {
      const b = book[i];
      const x = inLocal(b.amt, b);
      own += inLocal(b.own, b);
      all += x;
      if (b.from) abroad += x;
      if (b.due !== null && b.due < due) due = b.due;
    }
    sums.own = own;
    sums.all = all;
    sums.abroad = abroad;
    sums.due = due;
    summed = true;
    return sums;
  };
  let shock = shockOf(fx, C);
  const setFx = (table) => {
    if (table === fx) return;
    fx = table;
    summed = false;
    shock = shockOf(fx, C);
    rateTo = C ? perUsd(fx, C) : null;
    for (let i = 0; i < froms.length; i++) froms[i].v = perUsd(fx, froms[i].cur);
  };
  // kalemin alacakliya gore de ayni gunde okunan hali: odeyemeyen borclunun ayi (idleAt) ve oynayan tutari, vadesi
  const fresh = (b) => {
    if (b.amt === b.L.amount && b.dueS === b.L.due) return;
    summed = false;
    b.amt = b.L.amount;
    b.dueS = b.L.due;
    b.own = (b.amt * (num(b.L.rate) !== null ? clamp(b.L.rate, 0, 100) : 0)) / 1200;
    b.due = isGameDate(b.dueS) ? dayNo(b.dueS) : null;
  };
  const depOn = !!model0 && !!C && (C === FX_BASE || perUsd(fx, C) !== null);
  const depAt = (dayN) => (depOn ? depAtDay(shock, dayN) : null);
  const scratch = {};
  let offMoved = false;
  // Bag motoru kart basina bir kez kurulur (dokumsuz). Buyume, enflasyon, nufus artisi ve para akisi tarifi stoklara (GSYIH, fiyat,
  // ucret endeksi, nufus, kasa) bagli degildir: kayma, yavas pay ve ayin kur soku payi ayniysa onceki adimin sonucu kullanilir.
  const sim = model0 ? simOf(card, { contribs, facilityNets, world }) : null;
  const rules = sim ? liveRules(sim.S) : NONE;
  const flow0 = sim ? sim.flow : econView(w, vctx(from)).flow;
  let slow = slowOf(model0);
  let wage = wageOf(model0);
  let pop = popOf(model0);
  let trend = trendOf(model0);
  const T = 1 + ((model0 && isObj(model0.anc) && num(model0.anc.tr)) || 0) / 100; // giderin yillik gidisi (SPEC-v43 3)
  const t1 = T ** (1 / 365);
  let debtRate = debtRateOf(model0);
  const spread = debtSpread(model0);
  const debt0 = num(w.econ.debt);
  // SPEC-v48: GSYIH'si girilmemis ulkede borc yuku gelire (o da yoksa gidere) gore olculur; gelir sabit fiyatlarla buyumeyi izler (rise). S.inc yazilana dek eski kural
  const base = up && gdpStart === null ? baseOf(card) : 0;
  let trades = up && gdpStart === null && num(model0.anc.tb) !== null; // SPEC-v49: dis ticareti de izliyor
  let rise = base || trades ? riseOf(model0) : 1;
  let climb = null; // { a: adimin ilk gunundeki rise, by: gunluk carpani }
  const sizeNow = () => (12 * base * w.model.price * rise) / (sim.S.inc || shareOf(base, num(w.model.anc.gdp)));
  let raised = model0 && num(model0.raised) !== null ? model0.raised : 0;
  const ancPi = model0 && isObj(model0.anc) ? num(model0.anc.pi) : null;
  const wageRate = 1 + clamp(ancPi ?? 0, -50, 1000) / 100; // ucretler alisilmis enflasyonla kendiliginden artar
  // SPEC-v41: sarsintilar, barinan multeciler, ticaret baglari; nufus: kendi artisi (popNat) ve gocle gelen ya da giden (moved)
  const war0 = model0 ? shockEntry(card, 'war') : null;
  const crisis0 = model0 ? shockEntry(card, 'crisis') : null;
  const crises0 = model0 && world && world.crises ? world.crises.list : null;
  const mix0 = model0 && model0.mix; // SPEC-v50: birlesen ulkede olayin payi
  const mixAt = (dayN, coup) => (mix0 ? crisisMix(mix0, world && world.crises, dayN, coup) : null);
  let guests = guestsOf(model0);
  let trade = tradeOf(world);
  let popNat = popStart.population;
  let moved = 0;
  const more = { dep0: 0, war: 0, crisis: 0, guests: 0, cut: 0, gain: 0, forces: null, coup: 0, mix: null, debtRatio: 0, overLimit: false };
  // Ayin ek girdilerini more'a yazar. Doner: oncekiyle ayni mi (ayniysa adimin gorunumu yeniden hesaplanmaz)
  let calm = false; // ek girdilerin hepsi 0 ve oyle kalir (kur soku, goc ya da bag gelene kadar)
  const moreAt = (dayN, dep) => {
    if (calm && !dep) return true;
    const dep0 = dep ? (1 - shock.ref / shock.p) * 100 : 0;
    const war = war0 ? shockScore('war', shockAt(war0, dayN), impact) : 0;
    const crisis = crisis0 ? shockScore('crisis', shockAt(crisis0, dayN)) : 0;
    const share = guests && impact > 0 ? guestShare({ guests, pop }, num(w.econ.population)) : 0;
    const forces = crises0 ? crisisForces(crises0, dayN) : null;
    const mix = mixAt(dayN, coupOf(card, crisis));
    const same = sameForces(more.forces, forces) && (!mix0 || JSON.stringify(more.mix) === JSON.stringify(mix)) && more.dep0 === dep0 && more.war === war && more.crisis === crisis && more.guests === share && more.cut === trade.cut && more.gain === trade.gain;
    calm = !war0 && !crisis0 && !crises0 && !guests && !dep && !trade.cut && !trade.gain;
    if (!same) { more.dep0 = dep0; more.war = war; more.crisis = crisis; more.guests = share; more.cut = trade.cut; more.gain = trade.gain; more.forces = forces; more.coup = coupOf(card, crisis); more.mix = mix; }
    return same;
  };
  let v = null;
  let idle = !!sim && sim.S.ripe && sim.S.unpaid > 0; // bu ay dis borc odenmiyor (SPEC-v46 Y9)
  // tuttugu illerin geliri (SPEC-v46 2): adimin ilk gunundeki tutar ve gunluk carpani (settleTogether spoils)
  let spoil = flow0.occ ? { a: flow0.occ.gain, by: 1 } : null;
  const occAt = (k) => {
    if (spoil && flow0.occ) flow0.occ.gain = spoil.a * spoil.by ** k;
    if (climb) flow0.rise = clamp(climb.a * climb.by ** k, RISE[0], RISE[1]);
  };
  // islenen gunun gorunumu; hicbir girdisi degismediyse onceki adiminki
  const look = (dayN) => {
    const dep = depAt(dayN);
    const same = moreAt(dayN, dep);
    const gap = sim.S.ripe && debtRise(dayN);
    if (!v || v.dep !== dep || !same || gap) v = sim.run(w.model.off, slow, dep, debtRate, more);
    // uretim carpani dustuyse (yikim, goc) ayni borcun orani yukselir
    if (sim.S.ripe && !more.debtRatio && flow0.gdpMul < 1 && debtRise(dayN, flow0.gdpMul)) v = sim.run(w.model.off, slow, dep, debtRate, more);
    return v;
  };
  // SPEC-v46 O12: ayin ilk gunundeki borc orani; acilistakini asmiyorsa 0 (o ulkenin gorunumu her ay yeniden hesaplanmaz). Doner: degisti mi
  // Bu ay vadesi gelip odenecek kalem sayilmaz: odendigi gun oran ay ortasinda oynamasin
  let gdpFirst = num(w.econ.gdp);
  function debtRise(dayN, mul = 1) {
    const { debtRatio, overLimit } = debtOf(w.econ.debt, idle || sumsOf().due >= endOf(dayN) ? sumsOf().all : book.reduce((n, b) => (b.due === null || b.due >= endOf(dayN) ? n + inLocal(b.amt, b) : n), 0), gdpFirst === null ? 0 : gdpFirst + sim.gdpFac, w.econ.debtLimit);
    const now = debtRatio / mul > sim.S.dq0 + DEBT_CALM ? debtRatio : 0; // altinda yuk yok: gorunum her ay yeniden hesaplanmaz
    if (now === more.debtRatio && (!now || overLimit === more.overLimit)) return false;
    more.debtRatio = now;
    more.overLimit = overLimit;
    return true;
  }

  // SPEC-v44 3.1: gecilen ay baslarinin ekrandaki degerleri. Oteki izleyici kimi ulkede baska bir deger gorur (shared/visibility.js
  // linkedGovView: ordunun payi ve gizli bolumun suruculeri yok): onunki ayni motorla ayrica hesaplanir.
  const secret = trackSecret(card, ctx);
  const shut = openValues([0, 0, 0, 0, 0], null, secret).includes(undefined); // oteki izleyiciye kapali gosterge var mi
  const points = [];
  const gdpShown = (x, f = flow0) => (f.gdpFac || f.gdpMul !== 1 ? tidy((x + f.gdpFac) * f.gdpMul) : x);
  const simO = sim && !secret.includes('econ') && (secret.some((k) => k !== 'ledger') || sim.S.army !== 0 || sim.S.recruits !== 0)
    ? simOf({ ...redactGov(card), model: model0, ...(card.shocks ? { shocks: card.shocks } : {}) }, { contribs, facilityNets, closed: secret, world: world ? { ...world, army: null } : world }) : null;
  const engines = simO ? [sim.S, simO.S] : sim ? [sim.S] : NONE;
  let seen = { v: null, r: null };
  let flat = null; // bagsiz kartin degerleri (yalniz kasa oynar)
  const cashNow = () => (noCash ? 0 : budget0 + carry0 + got + dueTotal + (constant ? segs.reduce((n, s) => n + accrueExact(s.p.monthly, s.from, s.to), 0) : exact));
  const note = (date, dayN) => {
    let own;
    if (sim) {
      look(dayN);
      const gdp = num(w.econ.gdp);
      own = [v.S.L[STAB_AT] < 0 || v.S.blank[STAB_AT] ? null : v.S.L[STAB_AT], v.inflation, v.growth, null, gdp === null ? null : gdpShown(gdp)];
      if (simO && seen.v !== v) seen = { v, r: simO.run(w.model.off, slow, v.dep, debtRate, more) };
    } else own = (flat = flat || trackValues(econView(card, vctx(from)).card)).slice();
    const cash = cashNow();
    const none = Math.abs(cash) < 0.5;
    own[3] = none && (cashFrom !== null || looseCard) ? 0 : none && num(card.econ && card.econ.budget) === null ? null : none && up ? 0 : cash; // biten kasanin kayan nokta artigi yazilmaz
    const other = simO ? own.slice() : null;
    if (other) { other[1] = seen.r.inflation; other[2] = seen.r.growth; if (num(w.econ.gdp) !== null) other[4] = gdpShown(w.econ.gdp, simO.flow); }
    points.push({ date, row: trackRow(own, other || shut ? openValues(own, other, secret) : null) });
  };
  const steps = stepsOf(from, to);
  const openedN = model0 && isGameDate(model0.since) ? dayNo(model0.since) : -Infinity;
  // ay ortasindan baslayan islemde ayin ilk (ya da ekonominin acildigi) gundeki GSYIH geriye dogru bulunur: gun gun islemek ayni borc oranini okusun
  const sinceFirst = steps[0].aN - Math.max(steps[0].msN, openedN);
  if (sim && sim.S.ripe && gdpFirst !== null && sinceFirst > 0) for (let i = 0; i < 4; i++) {
    const was = gdpFirst;
    gdpFirst = num(w.econ.gdp) / yearly(look(steps[0].msN)).F ** (sinceFirst / 365);
    if (gdpFirst === was) break;
  }
  let sizeFirst = base ? sizeNow() / (sim.S.inc && sinceFirst > 0 ? yearly(look(steps[0].msN)).F ** (sinceFirst / 365) : 1) : 0; // gdpFirst'in karsiligi
  let early = trackSkip(steps.filter((s) => s.crosses).length); // uzun atlayista dusecek ay baslari hic hesaplanmaz
  let opening = null;
  if (sim) look(dayNo(from));
  const gdpOpen = gdpStart === null ? null : gdpShown(gdpStart); // ozetin ilk ucu: ekrana eklenen pay (flow0) yol boyunca degisir
  if (!card.track && !early) { note(from, dayNo(from)); opening = points.pop(); }

  let idleWas = { at: -Infinity, was: idle }; // ay basindan once neydi: alacakli ayni gunde once ya da sonra islenebilir
  const idleAt = (dayN) => (dayN >= idleWas.at ? idle : idleWas.was);
  const deaths = new Map(); // alan -> kisi
  let strain = 0; // uretimin ay basindaki sapmasi, % (pulse)
  const g0 = model0 && isObj(model0.anc) ? num(model0.anc.n && model0.anc.n['econ.gdpGrowth']) : null;
  let settled = null; // kurallari gecen ay hicbir sey oynatmayan gorunum
  let at = 0;

  // Gorunumun yillik fiyat (P) ve GSYIH (F) carpani; tavan fiyattan arinmis buyumeye (SPEC-v40 E-03)
  function yearly(view) {
    const P = 1 + clamp(view.inflation ?? 0, -50, 1000) / 100;
    return { P, F: clamp(1 + (view.growth ?? 0) / 100, 0.5, 3) * P };
  }
  function step(table) {
    const st = steps[at++];
    setFx(table);
    const model = modelOf(w);
    if (at > 1 && --early < 0) note(st.a, st.msN); // ilk adimdan sonrakiler ay basinda baslar
    else if (model) look(st.msN);
    const { P, F } = model ? yearly(v) : { P: 1, F: 1 };
    const pg = v && num(w.econ.popGrowth) !== null ? v.popGrowth : null;
    const Q = model && pg !== null && pg > -100 ? 1 + pg / 100 : 1;
    const price0 = model ? priceOf(model) : 1;
    const pop0 = pop;

    // kalemlerin aylik faizi (yerel) ve faiz islenen gun sayisi
    const aN = st.aN;
    const dues = sumsOf().due < st.bN; // bu adimda vadesi gelen kalem var
    const fxiAll = idle ? 0 : sumsOf().own;
    const ends = dues && !idle ? [] : NONE; // [gun, aylik, anapara] vadesi bu adimda gelen kalemler
    if (dues) for (const b of book) {
      if (b.due === null || b.due >= st.bN) continue;
      if (idle) postpone(b, st); else ends.push([Math.max(0, b.due - aN), inLocal(b.own, b), roundAway(inLocal(b.amt, b))]);
    }

    // alacaklarin aylik faizi ve bu adimda vadesi gelenler
    let lendAll = 0;
    const backs = assets.length ? [] : NONE; // [gun, aylik, anapara]
    for (const b of assets) {
      fresh(b);
      if (b.idleAt(aN)) continue;
      const monthly = inLocal(b.own, b);
      lendAll += monthly;
      if (b.due !== null && b.due - aN < st.d) backs.push([Math.max(0, b.due - aN), monthly, roundAway(inLocal(b.L.amount, b))]);
    }

    // gun gun kasa (her gun o gunun GSYIH'si, fiyati ve nufusu). Model kapali ve vadesiz adimda tutar sabittir: bugunku gun
    // bolusturmesiyle ayni islem (shared/economy.js accrue: tam ay tam aylik, kismi ay aylik x gun / ayin gunu).
    const gdp0 = num(w.econ.gdp);
    const f1 = F ** (1 / 365);
    const p1 = P ** (1 / 365);
    const q1 = Q ** (1 / 365);
    const r1 = (base && sim.S.inc) || trades ? (F / P) ** (1 / 365) : 1;
    if (base || trades) climb = { a: rise, by: r1 };
    let tk = trend;
    let gk = gdp0;
    let pk = price0;
    let nk = pop0;
    // kasa eksiyken (ya da bu adimda eksiye dusebilecekken) ulkenin faizi gun gun isler (B45)
    let kasa = noCash ? 0 : budget0 + carry0 + exact + got + dueTotal;
    const over = !!model && v && (flow0.overRisk > 0 || (up && !noCash));
    let owing = up && !noCash;
    let loose = owing && (cashFrom !== null || looseCard || (carries(sim.S) && !idle && !sim.S.shut));
    const dry = loose && kasa > -0.5; // kasa sifirda kalir, acik borca girer: adim boyunca ayni yandaysa kapali bicimle
    occAt(0);
    let closed = !constant && !ends.length && !backs.length && !(over && kasa < 0 && !dry) ? stepClosed(flow0, gk, f1, pk, p1, fxiAll, st, pop0, q1, lendAll, tk, t1, spoil ? spoil.by : 1, r1) : null;
    if (closed && up && (flow0.finK || noCash) && st.d > 1 && sideAt(0, gk, f1, pk, p1, fxiAll, pop0, q1, lendAll, tk, t1) !== sideAt(st.d - 1, gk, f1, pk, p1, fxiAll, pop0, q1, lendAll, tk, t1)) closed = null;
    if (closed && (facOver(flow0, gk) || facOver(flow0, gk === null ? null : gk * f1 ** (st.d - 1)))) closed = null;
    let spent = 0; // kasada olmayan, borca yazilan
    const below = closed && over && kasa - Math.max(0, closed.army) - closed.exp - closed.int - closed.fxi + Math.min(0, closed.fac) + Math.min(0, closed.tar) + Math.min(0, closed.occ) < 0;
    if (below && dry) {
      const tol = 1e-9 * (closed.inc + closed.exp);
      const n0 = dayFlow(0, gk, f1, pk, p1, fxiAll, pop0, q1, lendAll, tk, t1).monthly;
      const n1 = dayFlow(st.d - 1, gk, f1, pk, p1, fxiAll, pop0, q1, lendAll, tk, t1).monthly;
      if (n0 <= tol && n1 <= tol) spent = Math.max(0, -(Math.max(0, kasa) + closed.monthly));
      else if (n0 < -tol || n1 < -tol) closed = null;
    } else if (below) closed = null;
    if (constant) {
      const last = segs[segs.length - 1];
      if (last && last.fxi === fxiAll && last.lend === lendAll) last.to = st.b;
      else segs.push({ from: st.a, to: st.b, fxi: fxiAll, lend: lendAll, p: flowParts(flow0, gk, pk, fxiAll, {}, 1, 0, lendAll) });
    } else if (closed) {
      exact += closed.monthly + spent;
      raised += spent;
      src.fin += spent;
      src.inc += closed.inc;
      src.exp += closed.exp;
      src.fac += closed.fac;
      src.tar += closed.tar;
      src.int += closed.int;
      src.fxi += closed.fxi;
      src.army += closed.army;
      src.lend += closed.lend;
      src.fin += closed.fin;
      src.occ += closed.occ;
      raised += closed.fin * flow0.owe;
      if (up && noCash && closed.monthly < 0) raised -= closed.monthly;
    } else dayByDay(st, ends, backs, fxiAll, lendAll, gk, f1, pk, p1, nk, q1, tk, kasa, owing, loose);

    // alacaklisi ayni gunden islenmeyen kalemler: bu adimda odenen faiz ve anapara kendi parasiyla aktarilir
    if (emits.length) {
      const W0 = st.d / st.dim + (st.crosses ? 1 / st.dimB - 1 / st.dim : 0);
      for (const { b, fn } of emits) {
        if (!book.includes(b) || idle) continue;
        const due = b.due !== null && b.due < st.bN;
        const days = b.due !== null && b.due - aN < st.d ? Math.max(0, b.due - aN) : null;
        const interest = b.own * (days === null ? W0 : days / st.dim);
        fn({ date: due && b.L.due > st.a ? b.L.due : st.b, cur: b.L.cur, interest, back: due ? b.L.amount : 0, k: b.L.k, fx });
      }
    }

    // vade: anapara o anki kurla kasadan duser, kalem silinir (kendiliginden yeniden borclanma yok)
    if (ends.length) payDue(st);
    if (backs.length) takeBack(st);

    // stoklar
    if (model) {
      const y = st.d / 365;
      if (gdp0 !== null) {
        const next = gdp0 * F ** y; // islem sonunda 12 anlamli basamaga yuvarlanir
        if (!(Math.abs(next) < NUM_MAX)) return false;
        w.econ.gdp = next;
      }
      w.model.price = clamp(price0 * P ** y, PRICE_MIN, PRICE_MAX);
      if (r1 !== 1) rise = clamp(rise * (F / P) ** y, RISE[0], RISE[1]);
      wage = clamp(wage * wageRate ** y, PRICE_MIN, PRICE_MAX);
      if (T !== 1) trend = clamp(trend * T ** y, PRICE_MIN, PRICE_MAX);
      if (Q !== 1) {
        const qy = Q ** y;
        pop = clamp(pop * qy, PRICE_MIN, PRICE_MAX); // nufus bos olsa da: oteki kisi sayilari ve gun gun gider ayni carpanla buyur
        if (popStart.population !== null) {
          const next = w.econ.population * qy; // islem sonunda tam sayiya yuvarlanir
          if (!(Math.abs(next) < NUM_MAX)) return false;
          w.econ.population = next;
        }
        for (let i = 0; i < folk.length; i++) {
          folk[i] *= qy;
          if (!(Math.abs(folk[i]) < NUM_MAX)) return false;
        }
        if (popNat !== null) popNat *= qy;
        moved *= qy;
      }
    }
    // ay basi derece bantlari icin kasanin o gunku (yuvarlanmamis) degeri
    w.econ.budget = noCash ? null : budget0 + carry0 + exact + got + dueTotal;
    if (w.econ.budget !== null && !(Math.abs(w.econ.budget) < NUM_MAX)) return false;

    return !(model && st.crosses) || monthStart(st, ends.length > 0, backs.length > 0, fxiAll, lendAll);
  }

  // Adimin gun gun islenmesi (vade, eksi kasa ya da sinir: kapali bicim yetmez)
  function dayByDay(st, ends, backs, fxiAll, lendAll, gk, f1, pk, p1, nk, q1, tk, kasa, owing, loose) {
    for (let k = 0; k < st.d; k++) {
      let fxi = fxiAll;
      for (let j = 0; j < ends.length; j++) if (k >= ends[j][0]) fxi -= ends[j][1];
      let lend = lendAll;
      for (let j = 0; j < backs.length; j++) if (k >= backs[j][0]) lend -= backs[j][1];
      occAt(k);
      const p = flowParts(flow0, gk, pk, fxi, scratch, nk, kasa, lend, tk);
      const dim = st.crosses && k === st.d - 1 ? st.dimB : st.dim;
      const low = loose ? Math.min(0, kasa) : -Infinity;
      let net = p.monthly / dim;
      if (owing && net < 0 && p.pay > 0) { // eksi kasanin siniri: ustu odenmeyen gider
        const skip = clamp(-DEFAULT.floor * p.pay - (kasa + net), 0, -net);
        if (skip) { net += skip; src.unp += skip; }
      }
      exact += net;
      if (!noCash) kasa += net;
      if (!noCash) for (let j = 0; j < ends.length; j++) if (k === ends[j][0]) kasa -= ends[j][2]; // vadesi gelen anapara
      if (!noCash) for (let j = 0; j < backs.length; j++) if (k === backs[j][0]) kasa += backs[j][2];
      if (kasa < low) { // kasasi hic girilmemis ulke: kasada olmayan para bos kasadaki gibi borca yazilir
        const x = low - kasa;
        kasa = low;
        exact += x;
        raised += x;
        src.fin += x;
      }
      src.inc += p.inc / dim;
      src.exp += p.exp / dim;
      src.fac += p.fac / dim;
      src.tar += p.tar / dim;
      src.int += p.int / dim;
      src.fxi += fxi / dim;
      src.army += p.army / dim;
      src.lend += lend / dim;
      if (p.occ) src.occ += p.occ / dim;
      if (p.fin) { src.fin += p.fin / dim; raised += (p.fin / dim) * flow0.owe; }
      if (up && noCash && p.monthly < 0) raised -= p.monthly / dim;
      if (noCash) for (let j = 0; j < backs.length; j++) if (k === backs[j][0]) {
        if (noCash) openCash(st.aN + k);
        kasa += backs[j][2];
        owing = loose = up;
      }
      if (gk !== null) gk *= f1;
      pk *= p1;
      nk *= q1;
      tk *= t1;
    }
  }

  // ay basi: R1-R15, her kural bir basamak hedefe yaklasir. Kasa, fiyat, GSYIH, nufus ve kalem faizi o gunun degeriyle; enflasyon,
  // issizlik orani ve dereceler adimin gorunumunden (hepsi ayni andaki durumdan okunur: kurallarin sirasi sonucu degistirmez).
  function monthStart(st, due, back, fxiAll, lendAll) {
    const fxiNow = due || idle ? sumsOf().own : fxiAll; // ertelenen faiz de yuktur: faiz bandi onu sayar
    const price = w.model.price;
    const lendNow = back ? lendOf() : lendAll;
    occAt(st.d);
    const p = flowParts(flow0, num(w.econ.gdp), price, idle ? 0 : fxiNow, scratch, pop, w.econ.budget, lendNow, trend);
    const { S } = v;
    const total = (num(w.econ.debt) ?? 0) + raised + sumsOf().all + Math.max(0, -(w.econ.budget ?? 0));
    const gdpNow = base ? sizeNow() : num(w.econ.gdp) === null ? 0 : gdpShown(w.econ.gdp); // GSYIH yoksa gelirden olculen buyukluk (yalniz yuk icin)
    const first = !carries(S); // v46 ile acilmis kart: bugunku borc alisilmis sayilir
    const habit = first && gdpNow > 0 ? tidy(clamp((total / gdpNow) * flow0.gdpMul * 100, 0, 1e5)) : null; // bugunku borc orani (yikimdan arinmis)
    if (first && S.ripe && habit !== null) keepRef(habit);
    const load = gdpNow > 0 ? loadGap(S, total, gdpNow, flow0.gdpMul) : null;
    const own = debt0 === null && load !== null ? ownInterest(S, raised, load, gdpNow, flow0.gdpMul, flow0.debtRate) : 0;
    const bands = bandsOf({
      inflation: v.piBand,
      unemploymentRate: v.unemploymentRate,
      budget: w.econ.budget,
      monthly: p.monthly,
      income: p.pay,
      wage: v.real === null ? null : (v.real * (v.pinnedWage ? 1 : wage)) / price,
      interestToIncome: p.inc > 0 ? ((fxiNow + p.int + own) / p.inc) * 100 : null,
      calm: calmCash(S),
      load,
    });
    const shifted = liveGaps(S, bands);
    let seenS = S; // oteki ulkelere ve kura yalniz herkesin gordugu hal yansir
    if (up) {
      const r = simO ? simO.run(w.model.off, slow, v.dep, debtRate, more) : v;
      seenS = r.S;
      strain = q((r.flow.gdpMul - 1) * 100 + DEMAND.years * (r.growth === null || g0 === null ? 0 : r.growth - g0), 1e4);
    }
    // ayni gorunum, ayni bantlar ve gecen ay hicbir sey oynamadiysa kurallarin sonucu da aynidir
    let moved = false;
    if (shifted || settled !== v) {
      const off = w.model.off;
      for (const r of rules) {
        const e = liveTarget(S, r);
        const cur = Number.isInteger(off[r.target]) ? off[r.target] : 0;
        const next = clamp(cur + Math.sign(e - cur), -OFF_DEEP, OFF_MAX);
        if (next === cur) continue;
        moved = true;
        if (next) off[r.target] = next; else delete off[r.target];
      }
      if (moved) offMoved = true;
      const lit = num(w.welfare && w.welfare.literacy) === null ? slow : slowNext(S, slow);
      if (lit !== slow) { slow = lit; moved = true; }
      // ic borcun ortalama faizi politika faizine yaklasir (yilda dortte bir)
      if (debtRate !== null && v.rate !== null) {
        const goal = clamp(v.rate + spread + riskOf(S), 0, 100);
        const near = Math.abs(goal - debtRate) < 1e-4 ? goal : debtRate + (goal - debtRate) * RATE_PASS;
        if (near !== debtRate) { debtRate = near; moved = true; }
      }
      settled = moved ? null : v;
    }
    const owes0 = S.unpaid;
    stabRaw = v.S.raw[STAB_AT];
    const { inflation } = v; // turnMonth gorunumu birakabilir
    if (up && turnMonth(p, st, { alone: noLender(S, load, bands.debt), total, gdpNow, first, habit })) moved = true;
    pulled = inflation === null ? null : { pi: inflation, slip: issuer ? slipOf(seenS, S.unpaid - owes0) : 0 };
    if (guests) guests = guests * GUEST_KEEP >= 1 ? guests * GUEST_KEEP : 0;
    if (w.shocks) { const s = pruneShocks(w.shocks, st.bN); if (s) w.shocks = s; else delete w.shocks; }
    gdpFirst = num(w.econ.gdp);
    sizeFirst = gdpNow;
    raised += own;
    const owed = debt0 === null ? 0 : roundAway(raised); // ay boyunca alinan borc ic borca
    if (debt0 !== null || !up) raised = 0;
    if (owed) {
      w.econ.debt += owed;
      if (!(Math.abs(w.econ.debt) < NUM_MAX)) return false;
      sim.owe(owed);
      if (simO) simO.owe(owed);
    }
    if (moved || (first && base)) v = null; // sonraki adimin gorunumu yeniden hesaplanir
    wage = clamp(wage * (price / wage) ** WAGE_CATCHUP, PRICE_MIN, PRICE_MAX);
    return true;
  }

  // Adimin k. gunundeki para akisi (eksi kasanin faizi haric) ve yeni borcun yani (finSide). Ayri islev: adimin gun gun degisen sayilari
  // kapanista tutulursa her ay yeniden kutulanir
  function dayFlow(k, gk, f1, pk, p1, fxi, pop0, q1, lend, tk, t1) {
    occAt(k);
    return flowParts(flow0, gk === null ? null : gk * f1 ** k, pk * p1 ** k, fxi, scratch, pop0 * q1 ** k, 0, lend, tk * t1 ** k);
  }
  function sideAt(k, gk, f1, pk, p1, fxi, pop0, q1, lend, tk, t1) {
    return finSide(dayFlow(k, gk, f1, pk, p1, fxi, pop0, q1, lend, tk, t1), finMost(flow0, gk === null ? null : gk * f1 ** k, pk * p1 ** k));
  }
  const lendOf = () => assets.reduce((n, b) => n + inLocal(b.own, b), 0);
  // Adimda vadesi gelen kalemler: anapara kasadan (ya da borca) gecer, kalem silinir
  function payDue(st) {
    const gone = new Set();
    for (const b of book) {
      if (b.due === null || b.due >= st.bN) continue; // adimin son gunu sonraki adimindir (gun gun islemeyle ayni)
      const L = b.L;
      const amt = -roundAway(inLocal(L.amount, b));
      dueRows.push({ date: L.due > st.a ? L.due : st.b, amount: amt,
        loan: { k: L.k, kind: 'due', cur: L.cur, amt: L.amount, perUsd: conv(1, L.cur, C, fx) } });
      if (!noCash && !(cashFrom !== null && b.due < cashFrom)) dueTotal += amt; else raised -= amt; // kasa o gunden sonra acildiysa borca girmisti
      gone.add(L);
    }
    book = book.filter((b) => !gone.has(b.L));
    summed = false;
    loans = loans.filter((L) => !gone.has(L));
    w.loans = loans;
  }
  function takeBack(st) {
    assets = assets.filter((b) => {
      if (b.due === null || b.due >= st.bN) return true;
      const amt = roundAway(inLocal(b.L.amount, b));
      dueRows.push({ date: b.L.due > st.a ? b.L.due : st.b, amount: amt, loan: { k: b.L.k, kind: 'in', cur: b.L.cur, amt: b.L.amount, perUsd: conv(1, b.L.cur, C, fx) } });
      dueTotal += amt;
      return false;
    });
  }

  let unopened = true; // acilis tabanlari (anc.ruin, dq, fac) eksik olabilir
  // Alisilmis borcun orani (SPEC-v47 B2) karta ve iki motora
  function keepRef(x) {
    w.model.debtRef = x;
    const inc = base ? sim.S.inc || shareOf(base, num(w.model.anc.gdp)) : 0;
    if (inc !== sim.S.inc) { // olcunun paydasi (SPEC-v48): GSYIH'li kartta gelir payi kalmaz
      w.model.anc = withShare(w.model.anc, inc);
      if (inc && sim.S.head && sim.S.army) { // GSYIH'si bu surumden once silinmis ulke: o gunku ordusu bir gunde gider yazilmaz
        w.model.anc.mil = tidy((num(w.model.anc.mil) ?? 0) + sim.S.army / impact);
        for (const y of engines) y.army = 0;
      }
    }
    for (let j = 0; j < engines.length; j++) { engines[j].dref = x; engines[j].inc = inc; }
  }
  // Vadesi odenemeyen ayda gelen kalem bir yil ertelenir
  function postpone(b, st) {
    const date = b.L.due > st.a ? b.L.due : st.b;
    while (b.due < st.bN) { b.L.due = yearLater(b.L.due); fresh(b); }
    dueRows.push({ date, amount: 0, loan: { k: b.L.k, kind: 'late', cur: b.L.cur, amt: b.L.amount, perUsd: conv(1, b.L.cur, C, fx) } });
  }
  // SPEC-v46 ay basi: odeyememe, ertelenen faiz, alisilan faiz, acilis tabanlari, kitlik ve salgin olumleri. p: o gunun para akisi. alone: borc veren yok, total: butun borc. Doner: gorunum degisti mi
  function turnMonth(p, st, { alone, total, gdpNow, first, habit }) {
    const m = w.model;
    const { S } = sim;
    let hit = false;
    if (idle) for (const b of book) {
      const add = Number(b.own.toFixed(minorOf(b.L.cur)));
      if (add > 0 && b.L.amount + add < NUM_MAX) { b.L.amount = tidy(b.L.amount + add); b.L.late = tidy((b.L.late || 0) + add); late = true; fresh(b); }
    }
    const months = !noCash && p.pay > 0 ? -w.econ.budget / p.pay : 0;
    const short = months > (idle ? DEFAULT.exit : DEFAULT_MONTHS) ? Math.max(0.01, q(months - DEFAULT_MONTHS, 100)) : 0;
    if (!short && late) { for (const L of loans) delete L.late; late = false; }
    idleWas = { at: st.bN, was: idle };
    idle = short > 0;
    // karta ve iki motora
    if (short) m.unpaid = short; else if (m.unpaid !== undefined) delete m.unpaid;
    for (let j = 0; j < engines.length; j++) if (engines[j].unpaid !== short) { engines[j].unpaid = short; hit = true; }
    if (carries(S) && !noCash && !idle && !alone && w.econ.budget < 0) { // eksi kasa ic borca cevrilir
      const x = p.pay > 0 ? Math.min(-w.econ.budget, p.pay) : -w.econ.budget;
      w.econ.budget += x;
      exact += x;
      raised += x;
      src.fin += x;
    }
    if (alone !== S.shut) {
      if (alone) m.shut = 1; else delete m.shut;
      for (const y of engines) y.shut = alone;
      hit = true;
    }
    // dusuk faize alisma; yuksek faizin bedeli kalir (hedef acilistaki faizi asmaz)
    const i0 = num(m.anc.i);
    if (i0 !== null && v.rate !== null) {
      const was = num(m.rateRef) ?? i0;
      const goal = Math.min(v.rate, i0);
      const next = Math.abs(goal - was) < 0.005 ? goal : tidy(was + (goal - was) * RATE_FADE);
      if (next !== i0) m.rateRef = next; else if (m.rateRef !== undefined) delete m.rateRef;
      for (let j = 0; j < engines.length; j++) if (engines[j].ref !== next) { engines[j].ref = next; hit = true; }
    }
    if (unopened && (num(m.anc.ruin) === null || num(m.anc.dq) === null || num(m.anc.fac) === null)) {
      const { debtRatio } = debtOf(w.econ.debt, sumsOf().all, num(w.econ.gdp) === null ? 0 : w.econ.gdp + sim.gdpFac);
      const anc = openingAnchors(m.anc, S, flow0, { guests: more.guests, debtRatio });
      if (Object.keys(anc).length !== Object.keys(m.anc).length) {
        m.anc = anc;
        for (const y of engines) ripen(y, anc);
        hit = true;
      }
    } else unopened = false;
    // SPEC-v49: borc tavani ekonomiyle birlikte buyur, GSYIH'ye orani yerinde kalir: yuksek enflasyonda tavan eriyip borcu agir gostermesin
    const size0 = base ? (S.inc ? sizeFirst : 0) : gdpFirst;
    const size1 = base ? gdpNow : num(w.econ.gdp);
    if (num(w.econ.debtLimit) > 0 && size0 > 0 && size1 > 0) {
      const limit = w.econ.debtLimit * (size1 / size0);
      if (limit < NUM_MAX) w.econ.debtLimit = limit;
    }
    if (first && S.ripe && habit !== null) keepRef(habit);
    else if (carries(S) && gdpNow > 0) {
      const fac = sim.gdpFac;
      const { abroad } = sumsOf();
      const grow = abroad > 0 ? 1 + (abroad / Math.max(abroad, total)) * (yearly(v).P ** (st.dim / 365) - 1) : 1;
      keepRef(nextRef(S, base ? sizeFirst : gdpFirst + fac, base ? gdpNow : w.econ.gdp + fac, (p.fin * flow0.owe) / flow0.gdpMul, grow));
    }
    if (price49(m)) hit = true;
    for (let j = 0; j < TOLL.length; j++) {
      const { k, share, i } = TOLL[j];
      if (S.L[i] !== 5 || S.AL[i] < 0 || S.AL[i] >= 5 || !(num(w.econ.population) > 0)) continue;
      const n = Math.round(w.econ.population * share);
      if (n) { deaths.set(k, (deaths.get(k) || 0) + n); shift(-n); }
    }
    return hit;
  }

  // SPEC-v49, ay basi, GSYIH'si girilmemis ulke: dis ticaret bugunku degerinden baslayarak fiyatlari ve buyumeyi izler; ordunun gideri oyun hesabiyla yazilmaya
  // baslar (kasasi ya da geliri bilinen ulkede). Oyundaki kartta hicbir sayi acilista degil, bu gunden sonra oynar. Doner: bir sey yazildi mi
  function price49(m) {
    if (!up || gdpStart !== null) return false;
    const { S } = sim;
    const sides = simO ? [S, simO.S] : [S];
    let hit = false;
    if (!trades && (num(w.econ.exports) !== null || num(w.econ.imports) !== null)) {
      trades = true;
      m.anc = withHead(m.anc, { tb: tidy(m.price * rise) });
      for (const y of sides) y.tb = m.anc.tb;
      hit = true;
    }
    if (num(m.anc.hd) === null && !(S.inc && S.head) && world && num(world.army) !== null && typeof world.upkeepFor === 'function') {
      writeFolk();
      const { budget: _b, ...econ } = w.econ; // eslint-disable-line no-unused-vars
      const head = armyHead({ ...card, econ: num(card.econ && card.econ.budget) === null ? econ : w.econ, model: { ...m, ...(rise === 1 ? {} : { rise }), ...(pop === 1 ? {} : { pop }) } }, fx);
      if (head) {
        const was = world.upkeep.army;
        const now = head.usd ? world.upkeepFor(headUsd({ ...card, model: { ...m, anc: { ...m.anc, usd: head.usd } } }, fx)).army : was;
        m.anc = withHead(m.anc, { hd: head.hd, ...(head.usd ? { usd: head.usd } : {}) });
        S.hd = head.hd;
        S.head = !!head.usd || S.head;
        S.army = (now - (num(m.anc.mil) ?? 0) * (was > 0 ? now / was : 1)) * impact; // acilista butcede sayilan pay ayni birliklerin yeni fiyatiyla (server/ops-gov.js settleBudgeted)
        hit = true;
      }
    }
    return hit;
  }

  // Goc (SPEC-v41 5.4): ay basinda kurallardan sonraki istikrar ve o gunun yorgunlugu. Yalniz yeni baglari acik bagli kart
  let stabRaw = null;
  const gate = gateOpen(model0);
  // en cok iki basamak kayan istikrar hic 'Yok'a inemeyecekse ve savas yorgunlugu yoksa sorulmaz
  const mayFlee = gate && (!!war0 || (sim.S.raw[STAB_AT] !== MISSING && sim.S.raw[STAB_AT] <= (up ? OFF_DEEP + 1 : OFF_MAX)));
  function flight(k) {
    if (!gate || stabRaw === null) return 0;
    const level = stabRaw === MISSING ? null : clamp(stabRaw + (w.model.off['welfare.stability'] || 0), 0, 5);
    const ripe = up && num(w.model.anc.ruin) !== null;
    const a = sim.S.AL[STAB_AT];
    const part = level === null ? 0 : ripe ? Math.max(0, FLIGHT46[level] - (a < 0 ? 0 : FLIGHT46[a])) : level ? 0 : FLIGHT.collapse;
    const fallen = part > 0;
    if (ripe) { // kac aydir goc veriyor (SPEC-v46 O14); duruldukca unutulur
      const n = Math.max(0, (num(w.model.flee) ?? 0) + (fallen ? 1 : -1));
      if (n) w.model.flee = Math.min(1200, n); else if (w.model.flee !== undefined) delete w.model.flee;
    }
    if (!fallen && !war0) return 0;
    const people = num(w.econ.population);
    if (people === null || !(people > 0)) return 0;
    const tired = war0 ? shockScore('war', shockAt(war0, steps[at - 1].bN), k) : 0;
    let share = ripe && fallen ? part * 0.5 ** ((w.model.flee - 1) / FLIGHT_HALF) : part;
    if (tired > FLIGHT.warFrom) share += FLIGHT.war + ((tired - FLIGHT.warFrom) / (100 - FLIGHT.warFrom)) * (FLIGHT.warFull - FLIGHT.war);
    return Math.round(people * Math.min(FLIGHT.max, share * k));
  }
  function shift(n) {
    if (n === 0) return;
    w.econ.population += n;
    moved += n;
    calm = false;
    if (sim) { sim.moved(w.econ.population, pop); if (simO) simO.moved(w.econ.population, pop); v = null; }
  }

  // Kur kaymasina katki (SPEC-v40 E-08): biten ayin enflasyonu, GSYIH agirligi ve islenen gun. Bagli ekonomi ay icinde acildiysa o gunden.
  let pulled = null;
  const issuer = !!C && ownsCurrency(card.id, C);
  function pull(st) {
    if (!model0 || !C || pulled === null) return null;
    const days = st.bN - Math.max(st.msN, openedN);
    return days > 0 ? { code: C, pi: pulled.pi, slip: pulled.slip, days, weight: num(w.econ.gdp) ?? 0 } : null;
  }

  // Dunya talebi (SPEC-v46 O15): bu ulkenin buyuklugu (kendi parasiyla) ve sapmasi (%) row.gdp ve row.dev'e yazilir; yalniz adimda oynar. Ekonomisi gizli ya da haritada herkese acik olmayan ulke sayilmaz: oteki
  // ulkelerin ihracatindan okunmasin
  const counted = up && !!C && !secret.includes('econ');
  function pulse(row) {
    const gdp = counted ? num(w.econ.gdp) : null;
    row.gdp = gdp > 0 ? gdp : 0;
    row.dev = gdp > 0 && Math.abs(strain) >= 0.05 ? clamp(strain, -95, 50) : 0;
  }
  // dev: ortaklarin agirlikli sapmasi (%). Yaptirimin goturdugu ihracatin ucte biri iki yilda yeni pazarlarla doner (ikisi ayni sayida, hedefe ay ay)
  function demand(dev) {
    if (!up) return;
    const lost = sim.S.cut / 100;
    const world = clamp(dev * DEMAND.pass, DEMAND.min, DEMAND.max);
    const goal = (Math.abs(world) < 0.05 ? 0 : world) + (lost ? ((lost / 3) / (1 - lost)) * 100 : 0);
    const cur = num(w.model.demand) ?? 0;
    const far = cur + (goal - cur) * (goal < cur ? DEMAND.down : DEMAND.up);
    const next = q(Math.abs(goal - cur) < 0.05 ? goal : far, 1e4);
    if (next === cur) return;
    if (next) w.model.demand = next; else delete w.model.demand;
    for (const y of engines) y.demand = next;
    v = null;
  }

  // Alacakli tarafi: ayni gunden islenen borclunun kalemi (hold) ya da ay ay aktarilan odeme (receive)
  function hold({ L, own, due, idleAt: lateAt }) {
    if (!C || perUsd(fx, C) === null || perUsd(fx, L.cur) === null) { if (L.cur !== C) return; }
    assets.push({ L, own, from: rateFrom(L.cur), due, amt: L.amount, dueS: L.due, idleAt: lateAt });
    if (dueIn(L)) constant = false;
  }
  function receive(row) {
    const k = C ? conv(1, row.cur, C, row.fx) : null;
    if (k === null) return;
    if (row.back && noCash) openCash(steps[Math.min(at, steps.length - 1)].aN);
    got += row.interest * k;
    src.lend += row.interest * k;
    if (!row.back) return;
    const amt = roundAway(row.back * k);
    dueRows.push({ date: row.date, amount: amt, loan: { k: row.k, kind: 'in', cur: row.cur, amt: row.back, perUsd: k } });
    dueTotal += amt;
  }

  function finish(table) {
    setFx(table);
    if (steps.length && steps[steps.length - 1].crosses) note(to, dayNo(to)); // aralik ay basinda bitti
    // kasa: tek satir, artik tasinir (shared/economy.js settleAmount kurali)
    let amount;
    let carry;
    if (constant) {
      for (const k of ['inc', 'exp', 'fac', 'fxi']) src[k] = segs.reduce((n, s) => n + accrueExact(s.p[k], s.from, s.to), 0);
      src.lend += segs.reduce((n, s) => n + accrueExact(s.lend, s.from, s.to), 0);
      if (got) ({ amount, carry } = restOf(segs.reduce((n, s) => n + accrueExact(s.p.monthly, s.from, s.to), 0) + carry0 + got));
      else if (segs.length === 1) ({ amount, carry } = settleAmount(segs[0].p.monthly, from, to, carry0));
      else ({ amount, carry } = restOf(segs.reduce((n, s) => n + accrueExact(s.p.monthly, s.from, s.to), 0) + carry0));
    } else {
      ({ amount, carry } = restOf(exact + carry0 + got));
    }
    if (noCash) { amount = 0; carry = 0; dueTotal = 0; }
    const budget = budget0 + amount + dueTotal;
    if (!(Math.abs(budget) < NUM_MAX)) return { skip: 'limit' };

    writeFolk();
    const next = { ...card, econ: { ...w.econ } };
    const track = addTrack(card.track, opening, points);
    if (track) next.track = track; else delete next.track;
    if (gdpStart !== null && next.econ.gdp !== gdpStart) next.econ.gdp = tidy(next.econ.gdp);
    if (num(next.econ.debtLimit) !== null && card.econ && next.econ.debtLimit !== card.econ.debtLimit) next.econ.debtLimit = tidy(next.econ.debtLimit);
    if (model0) {
      w.model.price = clamp(tidy(w.model.price), PRICE_MIN, PRICE_MAX);
      // kucuk ulkede nufus endeksi tam sayiya yuvarlanan nufusu izler: gun gun ilerlerken yuvarlama "ani nufus degisimi" (B43, B44) sayilmasin
      if (popStart.population > 0 && popStart.population < POP_ROUNDS && pop !== 1) pop = clamp((popOf(model0) * Math.round(popNat)) / popStart.population, PRICE_MIN, PRICE_MAX);
      for (const [k, x] of [['wage', tidy(wage)], ['pop', tidy(pop)], ['trend', tidy(trend)], ['rise', tidy(rise)]]) if (x !== 1) w.model[k] = x; else delete w.model[k];
      if (slow) w.model.slow = { 'welfare.literacy': slow }; else delete w.model.slow;
      if (debtRate !== null && debtRate !== debtRateOf({ anc: model0.anc })) w.model.debtRate = tidy(debtRate); else delete w.model.debtRate;
      if (guests) w.model.guests = tidy(guests); else delete w.model.guests;
      if (w.model.demand !== undefined && !w.model.demand) delete w.model.demand;
      if (raised && (debt0 !== null || up)) w.model.raised = tidy(raised); else delete w.model.raised;
    }
    for (const k of POP_KEYS) if (popStart[k] !== null && next.econ[k] !== popStart[k]) next.econ[k] = Math.round(next.econ[k]);
    const touched = !noCash && (amount !== 0 || dueRows.length > 0);
    if (touched) next.econ.budget = budget;
    else if (hasOwn(card.econ || {}, 'budget')) next.econ.budget = card.econ.budget;
    else delete next.econ.budget;
    if (!Object.keys(next.econ).length && !isObj(card.econ)) delete next.econ;
    next.settledThrough = to;
    if (carry) next.settleCarry = carry; else delete next.settleCarry;
    const rows = [...dueRows];
    if (amount || (up && !noCash && roundAway(src.fin) > 0)) { // acigi borcla kapanan ay: kasa oynamasa da nereye gittigi satirda
      const row = { date: to, amount, days };
      const s = {};
      for (const k of SRC_KEYS) { const x = roundAway(src[k]); if (x) s[k] = x; }
      if (Object.keys(s).length) row.src = s;
      rows.push(row);
    }
    if (rows.length) next.ledger = [...(Array.isArray(card.ledger) ? card.ledger : []), ...rows].slice(-LEDGER_MAX);
    if (loans.length) next.loans = loans; else delete next.loans;
    if (model0 && card.shocks) { if (w.shocks) next.shocks = w.shocks; else delete next.shocks; }

    // ozet ve egilim. GSYIH ekrandaki degeriyle (gdpShown: tesis ve ani nufus degisimi payi dahil)
    const d = {};
    const changedKeys = [];
    if (touched && card.econ && budget !== card.econ.budget) { d['econ.budget'] = [num(card.econ.budget) ?? 0, budget]; changedKeys.push('econ.budget'); }
    if (gdpStart !== null && next.econ.gdp !== gdpStart) { d['econ.gdp'] = [gdpOpen, gdpShown(next.econ.gdp)]; changedKeys.push('econ.gdp'); }
    if (card.econ && next.econ.debtLimit !== card.econ.debtLimit) changedKeys.push('econ.debtLimit'); // ozette yazilmaz, egilim oku dusmesin diye sayilir
    if (debt0 !== null && next.econ.debt !== debt0) { d['econ.debt'] = [debt0, next.econ.debt]; changedKeys.push('econ.debt'); }
    if (popStart.population !== null && next.econ.population !== popStart.population) {
      d['econ.population'] = [popStart.population, next.econ.population];
    }
    let mo = null;
    if (model0) {
      const m = { ...w.model };
      if (!Object.keys(m.off).length) delete m.off;
      delete m.last;
      mo = {};
      for (const k of ['v', 'since', 'anc', 'price', 'wage', 'pop', 'trend', 'rise', 'debtRate', 'raised', 'guests', ...Object.keys(MODEL_STATE), 'off', 'slow', 'pin', 'mix']) if (m[k] !== undefined) mo[k] = m[k];
      for (const k of Object.keys(m)) if (!hasOwn(mo, k) && m[k] !== undefined) mo[k] = m[k];
      if (mix0) { // sonen olayin kaydi karttan duser
        const coup = coupOf(next, shockScore('crisis', shockAt(shockEntry(next, 'crisis'), dayNo(to))));
        const mix = keepMix(mix0, world && world.crises, to, coup);
        if (mix) mo.mix = mix; else delete mo.mix;
      }
      if (offMoved || crises0) {
        // derece ozeti etkin degerle (taban + tesis + kayma): "Istikrar Orta -> Dusuk"
        const firstView = econView(card, { ...vctx(from), fx: fx0 });
        const endView = econView({ ...next, model: mo }, vctx(to));
        for (const r of RULES) {
          const [sec, key] = r.target.split('.');
          const a = isObj(firstView.card[sec]) ? firstView.card[sec][key] : undefined;
          const b = isObj(endView.card[sec]) ? endView.card[sec][key] : undefined;
          if (a !== undefined && a !== b) d[r.target] = [a, b];
        }
      }
      for (const k of POP_KEYS.slice(1)) {
        if (popStart[k] !== null && next.econ[k] !== popStart[k]) d[`econ.${k}`] = [popStart[k], next.econ[k]];
      }
    }
    for (const k of POP_KEYS) if (popStart[k] !== null && next.econ[k] !== popStart[k]) changedKeys.push(`econ.${k}`);
    if (isObj(card.prev)) {
      const prev = { ...card.prev };
      let cut = false;
      for (const k of changedKeys) if (hasOwn(prev, k)) { delete prev[k]; cut = true; }
      if (cut) { if (Object.keys(prev).length) next.prev = prev; else delete next.prev; }
    }
    if (mo) {
      const lines = Object.entries(d).slice(0, LAST_MAX);
      if (lines.length) mo.last = { date: to, d: Object.fromEntries(lines) };
      next.model = mo;
    }
    return { card: ordered(next), amount, carry, days, rows, skippedLoans: [...skipped], last: next.model ? next.model.last : undefined };
  }

  return {
    fx0, from, mayFlee, code: C, next: () => steps[at] || null, step, pull, finish, hold, receive, flight,
    debts: () => book.filter((b) => typeof b.L.lender === 'string').map((b) => Object.assign(b, { idleAt })),
    pulse, demand, tolls: () => [...deaths].map(([kind, n]) => ({ kind, n })),
    emit: (b, fn) => emits.push({ b, fn }),
    leave: (n) => shift(-n),
    arrive: (n) => { shift(n); if (model0) guests += n; },
    people: () => peopleOf(w),
    trade: (t) => { trade = t || { cut: 0, gain: 0 }; calm = false; },
    occupy: (a, b) => { const d = steps[at].d; spoil = { a, by: a > 0 && b > 0 ? (b / a) ** (1 / d) : 1 }; },
    now(end = false) { // o gunku ya da siradaki adimin sonundaki gelir girdileri (shared/world-inputs.js heldGains)
      const gdp = num(w.econ.gdp);
      const m = modelOf(w);
      if (!m) return { currency: card.currency, econ: { gdp }, baseIncome: card.baseIncome, secret: card.secret };
      const { P, F } = end ? yearly(look(steps[at].msN)) : { P: 1, F: 1 };
      const R = base && sim.S.inc ? clamp(rise * (end ? (F / P) ** (steps[at].d / 365) : 1), RISE[0], RISE[1]) : 1;
      const y = end ? steps[at].d / 365 : 0;
      return { currency: card.currency, econ: { gdp: gdp === null ? null : gdp * F ** y }, baseIncome: card.baseIncome, secret: card.secret, model: { price: priceOf(m) * P ** y, anc: m.anc, ...(R === 1 ? {} : { rise: R }) } };
    },
  };
}
