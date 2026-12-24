// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Haritadan kalkan ulkenin durumu (docs/SPEC-v40.md 4, B-01).
// - joinGovs: birlesen ulkenin kartini ve tesislerini kalan ulkeye katar. Iki yoldan calisir: country:batch icindeki 'gov:join' adimi
//   (sonuc hemen) ya da birlesme taslaksa yayin aninda (ulkenin pending.govInto alani): delege birlesmeyi yayindan once ulke
//   durumundan okuyamaz.
// - settleCountries: applyOp her degisen islemden sonra cagirir; haritaya donen ulkenin islenmis gunu bugune cekilir (arada gecen
//   aylar islenmez), yayinla kalkan ulkenin katilmasi ve yayin bekleyen devirler (SPEC-v41 4.3, server/gov-share.js) yapilir.
// Katilan ulkenin karti silinmez (ulke geri gelirse doner); devlet ogesi silinirse karti ogeyle gider (settleGovs).
import { normalizeGameDate } from '../shared/schema.js';
import { normalizeGov, fitLedger, isStateKey, offMap, GOV_LIMITS, MODEL_V43_ANCHORS } from '../shared/gov.js';
import { baseOf, econView, landSize, rebaseCard, modelAnchors, openGate, upOpen, modelOf, debtRateOf, deriveFields, foldRaised, mixDeficit, shareFor, takeRaised, withShare } from '../shared/econ-link.js';
import { SETTLE_DAYS_MAX, daysBetween } from '../shared/economy.js';
import { conv, cardCurrencyCode } from '../shared/fx.js';
import { worldInputs } from '../shared/world-inputs.js';
import { shockNow, addShock, SHOCK_KINDS } from '../shared/shocks.js';
import { pendingShares, isShareNote } from '../shared/share-entry.js';
import { eventSide, eventsOf, ratioOf, withMix } from '../shared/event-mix.js';
import { JOIN_MONEY, JOIN_PEOPLE, JOIN_FLOWS, joinFactor, joinLinks, moveFacility } from '../shared/gov-join.js';
import { outliving } from '../shared/crises.js';
import { joinTies, leaveTies } from '../shared/ties.js';
import { fail, isObj, hasOwn, setTitle } from './ops-helpers.js';
import { fxOf } from './ops-fx.js';
import { putGov, govName, stampGov, checkCaps, newLoanKey, startCard } from './ops-gov.js';
import { applyShare, ledgerName, sideOk } from './gov-share.js';

const num = (v) => typeof v === 'number' && Number.isFinite(v);
const tidy = (v) => (Math.abs(v) >= 1000 ? Math.round(v) : Math.round(v * 100) / 100);
const govsOf = (s) => (isObj(s.govs) ? s.govs : {});

// Iki kartin toplami (into'nun yeni hali). Toplanan her deger baglarin payi tabana yazilmis kartlardan (rebaseCard) okunur: ekranda
// gorulen sayilar toplanir. Kalan ulkede bos olan alan 0 sayilir; kisi sayilarindan nufus disindakiler yalniz kalan ulkede doluysa
// toplanir (bosken ekranda oteki alanlardan hesaplanir). ctx: { fx, gameDate, state } (tesisler henuz tasinmamis hal)
const withUsd = (anc, usd) => withShare({ ...anc, usd }, anc.inc);
const openingOf = (anc) => Object.fromEntries(Object.keys(MODEL_V43_ANCHORS).filter((k) => isObj(anc) && num(anc[k])).map((k) => [k, anc[k]]));
function joinCards(into, from, name, ctx) {
  const { fx, gameDate } = ctx;
  // SPEC-v46 0: birinde yeni kurallar aciksa oteki de acilir: katilan ordunun gideri birlesmede tabana karismasin, kaybolmasin
  if ([into, from].some((c) => upOpen(modelOf(c)))) {
    const W = worldInputs(ctx.state);
    [into, from] = [into, from].map((c) => (modelOf(c) && !upOpen(modelOf(c)) ? { ...c, model: openGate(c, W.of(c.id), W.of(c.id).contribs, fx) } : c));
  }
  const a = foldRaised(rebaseCard(into, ctx));
  const b = foldRaised(rebaseCard(from, ctx));
  const factor = joinFactor(b, a, fx);
  const derived = deriveFields(b);
  const econ = { ...(isObj(a.econ) ? a.econ : {}) };
  const theirs = (k) => { const v = isObj(b.econ) ? b.econ[k] : undefined; return num(v) ? v : num(derived[`econ.${k}`]) ? derived[`econ.${k}`] : null; };
  const add = (k, v, round) => {
    if (v === null || !v || typeof econ[k] === 'string') return;
    const sum = round((num(econ[k]) ? econ[k] : 0) + v);
    if (Math.abs(sum) < GOV_LIMITS.money) econ[k] = sum;
  };
  for (const k of JOIN_PEOPLE) if (k === 'population' || num(econ[k])) add(k, theirs(k), Math.round);
  const card = { ...a };
  let est = factor !== null && Array.isArray(b.est);
  if (factor !== null) {
    for (const k of JOIN_MONEY) {
      const v = theirs(k);
      if (k === 'budget' && typeof econ.budget === 'string' && v !== null) delete econ.budget; // metin kasa 0'dan baslar (gov:ledger ile ayni)
      if (k === 'debtLimit' && !num(econ.debtLimit)) continue; // tavani olmayan ulkeye tavan gelmez
      add(k, v === null ? null : v * factor, tidy);
    }
    // SPEC-v49: birinin GSYIH'si girilmemisse onun payi gelirinden olculen buyuklugudur ("oyun hesabi"); geliri de gideri de yoksa toplam yalniz bilinenden gelir
    const known = [a, b].map((c) => isObj(c.econ) && num(c.econ.gdp));
    if (known[0] !== known[1]) {
      const size = landSize(econView(known[0] ? b : a, ctx)) * (known[0] ? factor : 1);
      if (size > 0) { add('gdp', size, tidy); est = true; }
    }
    for (const k of JOIN_FLOWS) {
      const sum = tidy((num(a[k]) ? a[k] : 0) + (num(b[k]) ? b[k] * factor : 0));
      if (sum > 0 && sum < GOV_LIMITS.money) card[k] = sum;
    }
    // satir kasanin gercek degisimi: toplam yuvarlanir (ya da sinira takilip katilmaz), tek basina cevrilen kasa ile kurus farki kalirdi
    const moved = Math.round(((num(econ.budget) ? econ.budget : 0) - (isObj(a.econ) && num(a.econ.budget) ? a.econ.budget : 0)) * 100) / 100;
    if (moved) {
      const row = { ...(gameDate ? { date: gameDate } : {}), amount: moved, note: (name ? `Birleşme / Merger: ${name}` : 'Birleşme / Merger').slice(0, GOV_LIMITS.ledgerNote) };
      card.ledger = [...(Array.isArray(a.ledger) ? a.ledger : []), row].slice(-GOV_LIMITS.ledger);
    }
  }
  if (Object.keys(econ).length) card.econ = econ;
  if (est) card.est = ['econ.gdp'];
  // ic borcun ortalama faizi iki borcun tutariyla agirlikli: yuksek faizli borc katilinca kalan ulkenin faizine inmesin
  if (isObj(a.model) && factor !== null) {
    const rateOf = (c) => debtRateOf(modelOf(c)) ?? (isObj(c.econ) && num(c.econ.interestRate) ? c.econ.interestRate : null);
    const da = isObj(a.econ) && num(a.econ.debt) ? Math.max(0, a.econ.debt) : 0;
    const db = Math.max(0, theirs('debt') ?? 0) * factor;
    const ra = rateOf(a);
    const rb = rateOf(b) ?? ra;
    // SPEC-v48: ikisinin de GSYIH'si girilmemisse agirlik gelirden olculen buyukluktur, kalanin gelir payi ve birliginin ucreti ikisinin ortalamasidir
    const anc = [a, b].map((c) => (upOpen(modelOf(c)) ? c.model.anc : {}));
    const bare = !num(econ.gdp) && anc.every((x) => num(x.inc)) && [a, b].every(baseOf);
    const of = (c, k, f) => (k === 'gdp' && !(isObj(c.econ) && num(c.econ.gdp)) ? (landSize(econView(c, ctx)) || 0) * f : isObj(c.econ) && num(c.econ[k]) ? c.econ[k] * f : 0);
    const [ga, gb] = [of(a, 'gdp', 1), of(b, 'gdp', factor)];
    const mix = mixDeficit({ model: modelOf(a), gdp: ga, debt: da }, { model: modelOf(b), gdp: gb, debt: db });
    if (bare) {
      const [pa, pb] = [of(a, 'population', 1), Math.max(0, theirs('population') ?? 0)];
      const mean = (k, f = 1) => { // iki ulkenin nufusuyla ortalama
        const list = [[anc[0][k], pa], [num(anc[1][k]) ? anc[1][k] * f : null, pb]].filter(([x, n]) => num(x) && n > 0);
        const men = list.reduce((n, [, p]) => n + p, 0);
        return men ? { [k]: Number((list.reduce((n, [x, p]) => n + x * p, 0) / men).toPrecision(12)) } : {};
      };
      Object.assign(mix, { inc: shareFor(baseOf(card), ga + gb, anc[0].inc), ...mean('usd'), ...(num(anc[0].hd) ? mean('hd', factor) : {}) });
    }
    if (modelOf(a)) card.model = { ...a.model, anc: { ...a.model.anc, ...mix } }; // SPEC-v43 3: iki ulkenin acilis acigi birlikte
    if (ra !== null && da + db > 0) card.model = { ...card.model, debtRate: Math.round(((da * ra + db * rb) / (da + db)) * 1e4) / 1e4 };
  }
  if (upOpen(modelOf(a)) && upOpen(modelOf(b))) { // acilista butcede sayilan ordular birlikte
    const sum = (k) => (num(a.model.anc[k]) ? a.model.anc[k] : 0) + (num(b.model.anc[k]) ? b.model.anc[k] : 0);
    card.model = { ...card.model, anc: { ...card.model.anc, army: sum('army'), ...(sum('mil') ? { mil: sum('mil') } : {}) } };
  }
  // ic borcu bilinmeyen iki ulkenin komite basindan beri aldigi borc; kalanin bagli ekonomisi kapaliysa ic borca yazilir
  if (modelOf(card)) card.model = takeRaised(card, b, factor).model;
  else if (factor !== null && num(b.model && b.model.raised)) { add('debt', b.model.raised * factor, tidy); card.econ = econ; }
  // SPEC-v41 2, 4.4: savas yorgunlugu ve sarsinti kisi basinadir: iki ulkenin nufusuyla agirlikli ortalama. Nufusu bilinmeyen taraf kendi
  // degerini katmaz
  const pa = isObj(a.econ) && num(a.econ.population) ? Math.max(0, a.econ.population) : 0;
  const pb = Math.max(0, theirs('population') ?? 0);
  if (pa + pb > 0 && (a.shocks || b.shocks)) {
    let mixed = { ...card };
    delete mixed.shocks;
    for (const k of SHOCK_KINDS) {
      const [wa, wb] = [shockNow(a, k, gameDate) * pa, shockNow(b, k, gameDate) * pb];
      const src = ((wa >= wb ? a : b).shocks?.[k] || {}).src || ''; // gosterge agir basan payin kaynagini yazar
      mixed = addShock(mixed, k, (wa + wb) / (pa + pb), gameDate, src);
    }
    if (mixed.shocks) card.shocks = mixed.shocks; else delete card.shocks;
  }
  // borc kalemleri kendi parasiyla gecer; kimlik cakisirsa yenilenir, 40'i asan kalem kalemsiz borca katilir
  // birbirlerine olan borclari kapanir (SPEC-v41 5.4): borc ile alacak ayni ulkededir, faizi disariya odenmesin
  const open = (c) => (Array.isArray(c.loans) ? c.loans : []).filter((l) => l.lender !== into.id && l.lender !== from.id);
  const loans = open(a).map((l) => ({ ...l }));
  for (const l of open(b)) {
    if (loans.length < GOV_LIMITS.loans) { loans.push(loans.some((x) => x.k === l.k) ? { ...l, k: newLoanKey(loans) } : { ...l }); continue; }
    const local = conv(l.amount, l.cur, cardCurrencyCode(a, fx) || '', fx);
    if (local === null) fail(`Bir ülkede en çok ${GOV_LIMITS.loans} borç kalemi olabilir`, `A country can have at most ${GOV_LIMITS.loans} debt items`);
    add('debt', local, tidy);
    card.econ = econ;
  }
  if (loans.length) card.loans = loans; else delete card.loans;
  // katilan ulkenin ekonomisi gizliyse toplamdan okunmasin: kalan ulkeninki de gizlenir
  const secret = (Array.isArray(b.secret) ? b.secret : []).filter((k) => k === 'econ' || k === 'ledger');
  if (secret.length) card.secret = [...new Set([...(Array.isArray(a.secret) ? a.secret : []), ...secret])];
  // birlesme bir egilim degildir: degisen alanlarin oku duser
  if (isObj(card.prev)) {
    const prev = { ...card.prev };
    for (const k of [...JOIN_MONEY, ...JOIN_PEOPLE]) delete prev[`econ.${k}`];
    if (Object.keys(prev).length) card.prev = prev; else delete card.prev;
  }
  const sizes = (e) => ['population', 'gdp'].map((k) => (isObj(e) && num(e[k]) ? e[k] : null));
  const had = sizes(a.econ);
  return { card, factor, had, got: sizes(econ).map((v, i) => (v ?? 0) - (had[i] ?? 0)) };
}

// SPEC-v50: suren olaylar iki ulkeyi baska baska etkiliyorsa ekrandaki toplam olay bitene dek yerinde kalir (shared/event-mix.js). Silinen devletin
// yalniz kendi olayi onunla biter (retargetCrises): ondan sayilmaz. Oteki ulkenin darbe sarsintisi birlesmis kartta da duruyorsa islenir
function mixEvents(s, next, card, { from, into, a, b, factor }) {
  const { crises, ...calm } = isObj(s.settings) ? s.settings : {};
  if (!crises && ![a, b].some((c) => c.shocks && c.shocks.crisis && c.shocks.crisis.src === 'coup')) return card;
  const ctxOf = (state, id) => { const w = worldInputs({ ...state, settings: calm }).of(id); return { fx: fxOf(s), gameDate: calm.gameDate, world: w, contribs: w.contribs, facilityNets: w.facilityNets }; };
  const [W, W2] = [worldInputs(s), worldInputs(next)];
  const stays = isStateKey(from) ? outliving(crises, from) : crises;
  const [x, y] = [eventSide(a, ctxOf(s, into), W.crisesOn(into, a, crises)), eventSide(b, ctxOf(s, from), W.crisesOn(from, b, stays))];
  return withMix(card, ctxOf(next, into), W2.crisesOn(into, card), eventsOf([x, y], calm.gameDate), ratioOf(x, factor === null ? null : y, factor));
}

// Yaptirim ve anlasma listesini yazar (degismediyse dokunmaz; bos liste alani kaldirir). Doner: degisti mi
function putTies(s, r, next) {
  const { ties, ...rest } = s.settings;
  if (JSON.stringify(next || null) === JSON.stringify(ties || null)) return false;
  s.settings = next ? { ...s.settings, ties: next } : rest;
  r.changed.session = true;
  return true;
}

// SPEC-v48 B2: ulke birlesme kaydi olmadan butun topragiyla into'ya gecti (server/land.js): yalniz yaptirimlari
export const passTies = (s, r, from, into) => isObj(s.settings) && !!s.settings.ties && putTies(s, r, joinTies(s.settings.ties, from, into));

// from'un durumu into'ya katilir. Once hesap ve dogrulama, sonra yazim: hata firlatirsa oturum degismemistir.
// Doner: { from, into, card: kartlar toplandi, money: para katildi, facilities: gecen tesis sayisi } ya da null (katilacak sey yok)
export function joinGovs(s, r, from, into) {
  if (from === into || !sideOk(s, from) || !sideOk(s, into)) fail('Ülke durumları katılamadı: ülke bulunamadı', 'The country statuses could not be joined: country not found');
  const govs = govsOf(s);
  const a = hasOwn(govs, into) && isObj(govs[into]) ? govs[into] : null;
  const b = hasOwn(govs, from) && isObj(govs[from]) ? govs[from] : null;
  const fx = fxOf(s);
  const gameDate = normalizeGameDate(s.settings && s.settings.gameDate) || undefined;
  let joined = null;
  if (a && b) joined = joinCards({ ...a, id: into }, { ...b, id: from }, ledgerName(s, from), { fx, gameDate, state: s });
  const factor = joined ? joined.factor : null;
  // SPEC-v41 1, 5.4: katilan ulkenin taraflari kalan ulkenin olur, alacaklari kalan ulkeye gecer
  const links = joined ? joinLinks(s, from, into) : { factions: s.factions, govs: new Map(), parties: [] };
  const moved = [];
  const paid = []; // gideri katilan ulkeye elle bagli birlikler
  const items = (s.items || []).map((it) => {
    if (joined && it && it.payer === from) { paid.push(it.id); it = { ...it, payer: into }; } // SPEC-v46 1
    if (!it || !isObj(it.economy) || it.economy.owner !== from) return it;
    moved.push(it.id);
    return moveFacility(it, into, factor);
  });
  // SPEC-v47 A3: yaptirim iki ulkenin haritadaki bagidir, kartlardan biri bos olsa da kalan ulkeye gecer
  const ties = isObj(s.settings) && s.settings.ties ? joinTies(s.settings.ties, from, into) : null;
  if (!joined && !moved.length) return ties && putTies(s, r, ties) ? { from, into, card: false, money: false, facilities: 0 } : null;
  let card = joined ? joined.card : a && isObj(a.model) ? rebaseCard({ ...a, id: into }, { fx, gameDate, state: s }) : null;
  // bagli ekonomi: capalar birlesmis halden (gelen tesisler dahil) yeniden kurulur, birlesme sok sayilmaz
  if (card && isObj(card.model)) {
    const fresh = modelAnchors(card, { fx, gameDate, state: { ...s, items, factions: links.factions, govs: { ...govs, ...Object.fromEntries(links.govs) } } }, openingOf(card.model.anc));
    if (num(fresh.anc.inc) && num(card.model.anc.usd) && !num(fresh.anc.usd)) fresh.anc = withUsd(fresh.anc, card.model.anc.usd); // SPEC-v48: GSYIH'si silinmis ulkenin ordusu bedelsiz kalmasin
    const { since, last, pin, debtRate, off } = card.model; // off: yalniz suren olaylarin kaydirdigi dereceler (SPEC-v42, rebaseCard)
    card.model = { ...fresh, ...(since ? { since } : {}), ...(pin ? { pin } : {}), ...(off ? { off } : {}),
      ...(num(debtRate) && fresh.anc && debtRate !== fresh.anc.i ? { debtRate } : {}), ...(last ? { last } : {}), ...Object.fromEntries(['raised', 'demand', 'flee', 'unpaid', 'shut'].filter((k) => num(card.model[k])).map((k) => [k, card.model[k]])) };
  }
  if (card && joined) {
    const next = { ...s, items, factions: links.factions, govs: { ...govs, ...Object.fromEntries(links.govs), [into]: card } };
    card = mixEvents(s, next, card, { from, into, a: { ...a, id: into }, b: { ...b, id: from }, factor });
  } else if (card && isObj(card.model) && a.model.mix) card.model = { ...card.model, mix: a.model.mix };
  if (card) {
    card = fitLedger(stampGov(a, normalizeGov(card, into), Date.now()));
    checkCaps(s, a, card);
    putGov(s, into, card);
    r.changed.govs.add(into);
  }
  if (moved.length || paid.length) {
    s.items = items;
    for (const id of [...moved, ...paid]) r.changed.items.add(id);
  }
  if (links.parties.length) {
    s.factions = links.factions;
    for (const id of links.parties) r.changed.factions.add(id);
  }
  for (const [id, x] of links.govs) { putGov(s, id, x); r.changed.govs.add(id); }
  if (ties) putTies(s, r, ties);
  if (r.land && joined) r.land.done.push({ join: true, from, into, had: joined.had, got: joined.got }); // topragin degeri (server/land.js)
  return { from, into, card: !!joined, money: factor !== null, facilities: moved.length };
}

// Islemden sonra (applyOp): before = islemden onceki s.countries (sig kopya). Kayit noktasi ve yedek donusunde cagrilmaz: kartlar o
// gunun halidir. undo: geri al ve ileri al; katma adimin kendi kaydinda zaten vardir, yeniden yapilmaz.
export function settleCountries(s, r, before, { undo = false } = {}) {
  if (!r.changed.countries.size) return;
  const joins = new Map(); // katilan -> kalan
  for (const code of undo ? [] : r.changed.countries) {
    const was = before[code];
    const now = s.countries[code];
    if (was && isObj(was.pending) && was.pending.govInto && now && now.hidden === true && !now.pending) joins.set(code, was.pending.govInto);
  }
  const note = (key, v) => { r.data = { ...r.data, [key]: [...((r.data && r.data[key]) || []), v] }; };
  const safely = (fn, failed) => { // yayin ulke durumu yuzunden dusmez
    try { return fn(); } catch (e) {
      if (!e || typeof e.messageEn !== 'string') throw e;
      failed();
      return null;
    }
  };
  const runJoins = (only = null) => {
    for (;;) {
      const left = [...joins.keys()].filter((c) => !only || only.has(c));
      if (!left.length) return;
      // zincir (A once B'yi aldi, sonra C'ye katildi, ikisi ayni yayinda): once B -> A, sonra A -> C; yoksa B'nin payi kaybolurdu
      const targets = new Set(left.map((c) => joins.get(c)));
      const code = left.find((c) => !targets.has(c)) || left[0];
      const into = joins.get(code);
      joins.delete(code);
      const out = safely(() => joinGovs(s, r, code, into), () => note('joinFailed', code));
      if (out) note('joined', out);
    }
  };
  // SPEC-v41 4.3: yayinlanan taslaklardaki devirler yapildiklari sirayla; bir devirden once birlesmis ulkeler ondan once katilir
  const published = undo || !r.data || !Array.isArray(r.data.applied) ? [] : r.data.applied;
  for (const x of pendingShares(Object.fromEntries(published.map((c) => [c, before[c]])))) {
    if (isShareNote(x)) { if (r.land) r.land.notes.push(x); continue; } // payi server/land.js bulur
    runJoins(new Set(x.after || []));
    const out = safely(() => applyShare(s, r, x), () => { note('shareFailed', { from: x.from, into: x.into }); if (r.land) r.land.done.push({ from: x.from, into: x.into }); });
    if (out) note('shared', out);
  }
  runJoins();
  const today = normalizeGameDate(s.settings && s.settings.gameDate);
  for (const code of r.changed.countries) {
    const was = before[code];
    if (!was || was.hidden !== true || offMap(s, code)) continue;
    if (!undo && isObj(s.settings) && s.settings.ties) putTies(s, r, leaveTies(s.settings.ties, code)); // SPEC-v47 A3
    if (!today) continue;
    const card = govsOf(s)[code];
    if (!isObj(card) || !card.settledThrough || card.settledThrough === today) continue;
    // geri al: donmus kart (gunu tarihin ilerisinde ya da 10 yildan uzun atlayista geride) aynen doner; cekilseydi onceki tarih adiminin
    // geri alinmasi bu ulkeyi atlar, ulke ilerideki gunde donmus kalirdi
    if (undo && (card.settledThrough > today || daysBetween(card.settledThrough, today) > SETTLE_DAYS_MAX)) continue;
    putGov(s, code, startCard(card, today));
    r.changed.govs.add(code);
  }
}

export function registerGovJoinOps(H) {
  // { from, into } (SPEC-v40 B-01): yalniz Kriz Masasi; birlestirmenin country:batch adimi olarak da calisir
  H['gov:join'] = { admin: true, fn(s, P, op, r) {
    const out = joinGovs(s, r, op.from, op.into);
    r.target = op.into;
    const name = govName(s, op.into);
    setTitle(r, name.tr, name.en);
    if (!out) { r.readOnly = true; r.data = { joined: [] }; return; }
    r.data = { joined: [out] };
  } };
}
