// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Hazir olaylarin baslatilmasi (docs/SPEC-v42.md 1.2, 1.5, 1.6):
//   planCrises(state, starts)     -> baslatilinca ne yazilir (hicbir sey yazmaz). Sunucu: server/ops-gov-crises.js
//   previewCrises(state, starts)  -> "Ne olacak?": ulke basina once ve sonra, ayni motorla
// state: sunucunun oturumu ya da masanin istemci durumu (ayarlar state.session.settings'te). Saf modul; econ-link ile dinamik yuklenir.
import { blankCash, offMap, treasuryMove, dropPrev, LEVEL_KEYS } from './gov.js';
import { econView, modelOn, upOpen, oweMore } from './econ-link.js';
import { worldInputs, settingsOf } from './world-inputs.js';
import { FLIGHT, settleCard } from './econ-time.js';
import { landNeighbours } from './land-neighbours.js';
import { applyCrisis, cardCurrencyCode, perUsd, shockOf, depreciation, realLeft, fxDay, FX_BASE } from './fx.js';
import { addShock, shockDay } from './shocks.js';
import { crisisKind, CRISIS_ONCE } from './crises.js';

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const econOf = (card) => (isObj(card.econ) ? card.econ : {});
const people = (card) => Math.max(0, (card && num(econOf(card).population)) || 0);
const movePeople = (card, n) => dropPrev({ ...card, econ: { ...econOf(card), population: people(card) + n } }, 'econ.population');

// Goc dalgasi: kisiler komsulara esit bolunur; kartsiz komsunun payi ve sigmayan (FLIGHT.host) yurt disina duser (SPEC-v41 5.4)
function flee(id, n, { cardOf, put, moves, near }) {
  const next = near(id);
  let left = n;
  for (const to of next) {
    const host = cardOf(to);
    const share = Math.min(Math.floor(n / next.length), Math.floor(FLIGHT.host * people(host)));
    if (!share) continue;
    const card = movePeople(host, share);
    put(to, modelOn(card) ? { ...card, model: { ...card.model, guests: (num(card.model.guests) ?? 0) + share } } : card);
    moves.push({ from: id, to, n: share });
    left -= share;
  }
  if (left) moves.push({ from: id, to: null, n: left });
  put(id, movePeople(cardOf(id), -n));
}

// SPEC-v46 O12: alti ay icinde yeniden cikan para krizinin payi yariya iner, sonmemis toplam kayip en cok AGAIN_TOP. SPEC-v49: krizlerin toplam kaybi da (sonmus olanlar
// dahil, fiyat artisi haric) o siniri asmaz: para ilk krizden onceki gercek degerinin beste birinin altina inmez, dolar borcu sinirsiz buyumez. Tek kriz
// etkilenmez; masa kuru yeniden belirleyince olcu bastan baslar. Doner: kur soku (%)
const AGAIN_DAYS = 180;
const AGAIN_TOP = 80;
const floorLeft = (left) => Math.min(0, ((1 - AGAIN_TOP / 100) / left - 1) * 100);
function againShock(fx, code, pct, date) {
  return Math.max(soonShock(fx, code, pct, date), floorLeft(realLeft(fx, code)));
}
function soonShock(fx, code, pct, date) {
  const s = shockOf(fx, code);
  const now = depreciation(fx, code, date);
  const days = s && s.refDay !== null && fxDay(date) !== null ? fxDay(date) - s.refDay : 0;
  if (!(now > 0) || days > AGAIN_DAYS) return pct;
  const most = ((1 - AGAIN_TOP / 100) / (1 - now / 100) - 1) * 100; // bugunku kayiptan tavana kalan
  return Math.max(pct / 2, Math.min(0, most));
}

// Bir kerelik islemler: (kart, buyukluk) -> yazildi: true, yazilamadi: nedeni ('gdp' | 'model' | 'rate' | 'people' | 'limit')
const cash = (key, noteTr, noteEn) => (id, size, x) => {
  const card = x.cardOf(id);
  const gdp = num(econOf(card).gdp);
  const amount = gdp > 0 ? Math.round(gdp * CRISIS_ONCE[key][size - 1]) : 0;
  if (!amount) return 'gdp';
  if (amount < 0 && blankCash(card)) {
    if (!upOpen(card.model)) return true;
    x.put(id, oweMore(card, -amount));
    x.debt.set(id, (x.debt.get(id) || 0) - amount);
    return true;
  }
  const next = treasuryMove(card, amount, { ...(x.date ? { date: x.date } : {}), amount, note: `${noteTr} / ${noteEn}` });
  if (!next) return 'limit';
  x.put(id, next);
  x.cash.set(id, (x.cash.get(id) || 0) + amount);
  return true;
};
const ONCE = Object.freeze({
  aid: cash('aid', 'Dış yardım', 'Foreign aid'),
  disaster: cash('disaster', 'Afet yardımı', 'Disaster relief'),
  coup(id, size, x) {
    const card = x.cardOf(id);
    if (!modelOn(card)) return 'model';
    x.put(id, addShock(card, 'crisis', CRISIS_ONCE.coup[size - 1], x.date, 'coup'));
    return true;
  },
  // ayni parayi kullanan iki hedefte kur bir kez oynar
  currency(id, size, x) {
    const code = cardCurrencyCode(x.cardOf(id), x.fx);
    if (!code || code === FX_BASE || perUsd(x.fx, code) === null) return 'rate';
    if (x.hit.has(code)) return true;
    const full = CRISIS_ONCE.currency[size - 1];
    const pct = upOpen(x.cardOf(id).model) ? againShock(x.fx, code, full, x.date) : full;
    if (pct !== full) (pct > full / 2 ? x.floor : x.again).add(code);
    const fx = applyCrisis(x.fx, code, pct, x.date);
    if (!fx) return 'rate';
    x.fx = fx;
    x.hit.add(code);
    x.codes.add(code);
    return true;
  },
  exodus(id, size, x) {
    const n = Math.round(people(x.cardOf(id)) * CRISIS_ONCE.exodus[size - 1]);
    if (!n) return 'people';
    flee(id, n, x);
    return true;
  },
});

// starts: [{ kind, size, targets }] (shared/crises.js normalizeStarts bicimi). newId: listeye giren olayin kimligi. Karti olmayan, haritada gizli ya da
// artik bulunmayan hedef atlanir. Doner: { govs: Map(degisen ulke -> yeni ham kart), fx (degismediyse girdinin kendisi), codes: [kuru oynayan para], again: [son alti ayda zaten sarsilmis, payi azalan para], floor: [krizlerin toplam kaybi sinira dayanan para],
//   crises (yeni liste ya da null), started: [{ kind, size, n: etkilenen ulke, id? }], failed: [{ i, kind, why }] (hicbir ulkeye islemeyen olay),
//   skipped: [atlanan hedef], off: [karti olan ama bagli ekonomisi kapali oldugu icin etkilenmeyen ulke], moves: goc [{ from, to, n }], cash: Map(ulke -> kasaya giren), debt: Map(kasasi bos ulke -> borca yazilan) }
//   why: 'card' (hicbir hedefin karti yok), 'model' (bagli ekonomisi acik ulke yok), 'gdp', 'rate', 'people', 'limit'
export function planCrises(state, starts, { newId = () => 'cr_onizleme' } = {}) {
  const st = settingsOf(state);
  const govs0 = isObj(state.govs) ? state.govs : {};
  const govs = new Map();
  const here = (id) => Object.prototype.hasOwnProperty.call(govs0, id) && isObj(govs0[id]) && !offMap(state, id);
  const x = {
    date: typeof st.gameDate === 'string' && st.gameDate ? st.gameDate : undefined, fx: isObj(st.fx) ? st.fx : null, codes: new Set(), again: new Set(), floor: new Set(), hit: null, moves: [], cash: new Map(), debt: new Map(),
    cardOf: (id) => (govs.has(id) ? govs.get(id) : here(id) ? { ...govs0[id], id } : null),
    put: (id, card) => govs.set(id, card),
    near: landNeighbours(state),
  };
  const list = Array.isArray(st.crises) ? [...st.crises] : [];
  const out = { govs, started: [], failed: [], skipped: [] };
  const off = new Set();
  starts.forEach((s, i) => {
    const k = crisisKind(s.kind);
    const live = (s.targets.length ? s.targets : Object.keys(govs0)).filter(here);
    out.skipped.push(...s.targets.filter((id) => !live.includes(id)));
    const no = (why) => out.failed.push({ i, kind: s.kind, why });
    if (!live.length) { no('card'); return; }
    const done = new Set();
    let why = 'model';
    if (k.once) {
      x.hit = new Set();
      for (const id of live) { const r = ONCE[s.kind](id, s.size, x); if (r === true) done.add(id); else why = r; }
    }
    const row = { kind: s.kind, size: s.size };
    if (k.half) {
      const linked = live.filter((id) => modelOn(govs0[id]));
      if (linked.length) {
        row.id = newId();
        list.push({ id: row.id, kind: s.kind, size: s.size, targets: s.targets.length ? live : [], ...(x.date ? { at: x.date } : {}) });
        for (const id of linked) done.add(id);
      }
    }
    for (const id of live) if (!done.has(id) && !modelOn(govs0[id])) off.add(id);
    if (done.size) out.started.push({ ...row, n: done.size }); else no(why);
  });
  return { ...out, skipped: [...new Set(out.skipped)], off: [...off], fx: x.fx, codes: [...x.codes].sort(), again: [...x.again].sort(), floor: [...x.floor].sort(), crises: list.length ? list : null, moves: x.moves, cash: x.cash, debt: x.debt };
}

// Durumun olaylar basladiktan sonraki hali (yazmadan). plan: planCrises sonucu
export function afterCrises(state, plan) {
  const settings = { ...settingsOf(state) };
  for (const [k, v] of [['fx', plan.fx], ['crises', plan.crises]]) if (v) settings[k] = v; else delete settings[k];
  const next = { ...state, govs: { ...state.govs, ...Object.fromEntries(plan.govs) } };
  if (isObj(state.settings)) next.settings = settings; else next.session = { ...state.session, settings };
  return next;
}

const stabilityOf = (card) => LEVEL_KEYS.indexOf(isObj(card.welfare) ? card.welfare.stability : '');
// Gelecek iki ay basindan sonra istikrar (karti yazmadan ayni zaman katmani isler). Oyun tarihi yoksa ya da kart islenemiyorsa null
function stabilityAhead(card, ctx) {
  if (shockDay(ctx.gameDate) === null) return null;
  const [y, m] = ctx.gameDate.split('-').map(Number);
  const out = [];
  let at = card;
  for (const n of [0, 1]) {
    const to = `${String(y + Math.floor((m + n) / 12)).padStart(4, '0')}-${String(((m + n) % 12) + 1).padStart(2, '0')}-01`;
    const r = settleCard(at, { ...ctx, to });
    if (!r || r.skip) return null;
    at = { ...r.card, id: card.id };
    out.push(stabilityOf(econView(at, { ...ctx, gameDate: to, brief: true }).card));
  }
  return out;
}

// "Ne olacak?": etkilenen ulkeler, en cok etkilenen once: [{ id, before, after, cash?, debt?, people? }]. before ve after: { inflation, growth, stability (0-5),
// net (aylik, ulkenin parasiyla), share (net / gelir, %) }; bilinmeyen deger null. stability: iki ay icinde olaysiz gidisattan en cok ayrildigi derece (tarih yoksa kurallarin hedefi).
// cash: kasaya bir kez giren (eksi: cikan); debt: kasasi bos ulkede borca yazilan; people: nufusun degisimi. Doner: { rows, plan }
export function previewCrises(state, starts) {
  const plan = planCrises(state, starts);
  const next = afterCrises(state, plan);
  const touched = new Set([...plan.govs.keys(), ...plan.codes.flatMap((c) => Object.keys(state.govs).filter((id) => usesCode(state.govs[id], c)))]);
  for (const c of (plan.crises || []).slice((settingsOf(state).crises || []).length)) for (const id of c.targets.length ? c.targets : Object.keys(state.govs)) if (modelOn(state.govs[id])) touched.add(id);
  const worlds = [worldInputs(state), worldInputs(next)];
  const read = (st, i, id) => {
    const { fx, gameDate } = settingsOf(st);
    const card = { ...st.govs[id], id };
    const ctx = { fx: fx || null, gameDate, world: worlds[i].of(id) };
    return { ...econView(card, ctx), ahead: stabilityAhead(card, ctx) };
  };
  const pull = (v) => (v.eq['welfare.stability'] ?? 0);
  const drift = (a, b) => (a.ahead && b.ahead ? b.ahead.map((x, n) => x - a.ahead[n]).reduce((p, q) => (Math.abs(q) > Math.abs(p) ? q : p)) : pull(b) - pull(a));
  const rows = [];
  for (const id of touched) {
    if (!isObj(state.govs[id]) || offMap(state, id)) continue;
    const a = read(state, 0, id);
    const b = read(next, 1, id);
    const row = (v, shift) => {
      const e = econOf(v.card);
      const at = stabilityOf(v.card);
      const { monthly, parts } = v.money;
      return { inflation: num(e.inflation), growth: num(e.gdpGrowth), stability: at < 0 ? null : Math.min(LEVEL_KEYS.length - 1, Math.max(0, at + shift)), net: monthly, share: parts.inc > 0 ? (monthly / parts.inc) * 100 : null };
    };
    const out = { id, before: row(a, 0), after: row(b, drift(a, b)) };
    if (plan.cash.has(id)) out.cash = plan.cash.get(id);
    if (plan.debt.has(id)) out.debt = plan.debt.get(id);
    const n = plan.govs.has(id) ? people(plan.govs.get(id)) - people(state.govs[id]) : 0;
    if (n) out.people = n;
    rows.push([impactOf(out, parts0(a)), out]);
  }
  return { rows: rows.sort((p, q) => q[0] - p[0] || (p[1].id < q[1].id ? -1 : 1)).map((r) => r[1]), plan };
}
const parts0 = (v) => v.money.parts.inc || 0;
const usesCode = (card, code) => isObj(card) && (card.currency === code || (Array.isArray(card.loans) && card.loans.some((l) => isObj(l) && l.cur === code)));
// Siralama puani: buyume ve istikrar agir, kasa aylik gelire gore
function impactOf({ before: a, after: b, cash: c = 0, debt: o = 0, people: n = 0 }, inc) {
  const d = (k) => Math.abs((b[k] ?? 0) - (a[k] ?? 0));
  return d('inflation') + 2 * d('growth') + 5 * d('stability') + d('share') / 5 + (inc ? ((Math.abs(c) + o) / inc) * 5 : 0) + (n ? 2 : 0);
}
