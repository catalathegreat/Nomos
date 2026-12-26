// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi), butun sayilar oyun verisidir. Yayinlanmamis toprak taslagi dururken
// ayni ulkelerle ikinci (ucuncu) il aktarma: pencere bolumu, planin kendisi ve gercek sunucu islemleri birlikte; yayinda toplam korunur.
// Sonda v41-birlesik-t genis kosusunun buldugu uc belirtinin kucuk hali (docs/denetim/v48-2026-12-19/capraz-r3.md).
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { ctx, field, setWorld, map, ui } from '../yardimcilar/v25-komutanlik-ortak.js';
import { fire } from '../yardimcilar/v18-panel-sahte-dom.js';
import { scene, sizes, provinceGeom, union, minus, copy, PUB } from '../yardimcilar/v46-toprak-ortak.js';
import { buildFullState } from '../../server/realtime.js';
import { filterStateFor } from '../../shared/visibility.js';
import { conv } from '../../shared/fx.js';
import { normalizeTies } from '../../shared/ties.js';
import { battle, war } from '../yardimcilar/v41-s-ortak.js';
import { addM, country, legacy } from '../yardimcilar/v41-ortak.js';
import { applyOp, makeProfile } from '../../server/ops.js';
import { captureState } from '../../server/realtime.js';
import { captureHistory, createHistory } from '../../server/undo.js';

const PT = await import('../../public/js/province-transfer-ui.js');
const CS = await import('../../public/js/countries-share.js');
globalThis.requestAnimationFrame ??= (fn) => { fn(); return 0; };
let core;
before(async () => {
  setWorld();
  (await import('../../public/js/render.js')).initRender(ctx());
  (await import('../../public/js/draw.js')).initDraw(ctx());
  core = await import('../../public/js/countries-core.js');
  try { core.initCountries({ ...ctx(), map }); } catch { /* L.canvas sahnede yok */ }
});

const IDS = ['TUR', 'SYR', 'IRQ'];
const drawn = (c, id) => { const p = (c.s.countries[id] || {}).pending; return (p && p.geometry) || c.border(id); };
// Masanin il aktarma penceresindeki adimi: bolum sorulur, plan kurulur, taslaga yazilir. set(bolum): kaydirici ya da kutu
async function transfer(c, codes, from, into, set = null) {
  const st = copy(buildFullState(c.s));
  setWorld({ session: st.session, countries: st.countries, govs: st.govs, items: st.items, layers: st.layers });
  core.ctx.op = async (kind, payload) => c.act(kind, payload).data;
  const piece = codes.map(provinceGeom).reduce((a, b) => union(a, b));
  const p = CS.sharePanel({ ui });
  const side = (id) => ({ kind: 'country', id, name: id, geom: drawn(c, id) });
  await p.set({ givers: [{ side: side(from), piece, provinces: codes, whole: false }], into: side(into), newName: '' });
  if (set) set(p);
  const left = minus(drawn(c, from), piece);
  const res = { ok: true, area: 1, receiverGeom: union(drawn(c, into), piece), moved: codes, givers: [{ key: `country:${from}`, geom: left, whole: false, area: 1 }] };
  const b = await PT.buildProvincePlan(codes, `country:${into}`, res, '', p.value());
  c.act('country:batch', { steps: copy(b.plan.steps), title: b.title, titleEn: b.titleEn });
  return into;
}
const publish = (c, id) => c.act('publish:linked', { entityKind: 'country', id, visibility: PUB });
const usd = (c, id, v) => conv(v || 0, c.s.govs[id].currency, 'USD', c.s.settings.fx);
// Butun kartlarin toplami, dolarla (ekrandaki degerler)
function sums(c) {
  const out = { people: 0, gdp: 0, cash: 0, debt: 0 };
  for (const id of Object.keys(c.s.govs)) {
    const v = c.view(id);
    out.people += v.card.econ.population || 0;
    out.gdp += usd(c, id, v.card.econ.gdp);
    out.cash += usd(c, id, v.card.econ.budget);
    out.debt += usd(c, id, v.calc.totalDebt);
  }
  return out;
}
const off = (p) => { const x = field(p.node, 'share.on'); x.checked = false; fire(x, 'change'); };
const slide = (v) => (p) => { const x = field(p.node, 'share.part'); x.value = String(v); fire(x, 'input'); };

const [HATAY, ANTEP, URFA] = ['TUR-2289', 'TUR-3016', 'TUR-3017'];
const close = (now, was, msg) => { for (const [k, v] of Object.entries(was)) assert.ok(Math.abs(now[k] - v) <= Math.abs(v) * 1e-9, `${msg}: ${k} ${v} ${now[k]}`); };
// Kasasi ve borcu dolu uc ulke; Turkiye'nin bir borcu disariya, biri Irak'a
function desk() {
  const c = scene({ fill: true });
  c.act('gov:loan', { id: 'TUR', action: 'take', loan: { cur: 'USD', amount: 4e9, rate: 6, from: 'IMF' } });
  c.act('gov:loan', { id: 'TUR', action: 'take', loan: { cur: 'USD', amount: 2e9, rate: 6, lender: 'IRQ' } });
  return c;
}
const cards = (c) => JSON.stringify(c.s.govs);
const hide = (code, hidden = true) => (c) => c.act('country:update', { code, patch: { hidden, visibility: PUB } });
// SPEC-v46 oncesi taslak: pay devirde yazili
const oldShare = (c) => c.act('country:update', { code: 'TUR', patch: { pending: { ...c.s.countries.TUR.pending, govShare: [{ n: 1, from: 'TUR', into: 'SYR', share: 0.0142 }] } } });

test('taslak dururken ayni ulkelerle ikinci il aktarma: yayinda nufus, GSYIH, kasa ve borc toplami korunur; taslak hicbir karti oynatmaz; tek geri al', async () => {
  const runs = {
    'ayni yon': [[[HATAY], 'TUR', 'SYR'], [[ANTEP], 'TUR', 'SYR']],
    'ucuncu ulkeye de': [[[HATAY], 'TUR', 'SYR'], [[ANTEP], 'TUR', 'SYR'], [[URFA], 'TUR', 'IRQ']],
    'ayni il geri': [[[HATAY], 'TUR', 'SYR'], [[HATAY], 'SYR', 'TUR']],
    'ayni il baskasina': [[[HATAY, ANTEP], 'TUR', 'SYR'], [[HATAY], 'SYR', 'IRQ']],
    'ters yon': [[[HATAY], 'TUR', 'SYR'], [['SYR-137'], 'SYR', 'TUR']],
    'iki kaydirici': [[[HATAY], 'TUR', 'SYR', slide(60)], [[ANTEP], 'TUR', 'SYR', slide(30)]],
    'ilkinde kaydirici': [[[HATAY], 'TUR', 'SYR', slide(60)], [[ANTEP], 'TUR', 'SYR']],
    'ilkinde kutu kapali': [[[HATAY], 'TUR', 'SYR', off], [[ANTEP], 'TUR', 'SYR']],
    'ikincide kutu kapali': [[[HATAY], 'TUR', 'SYR'], [[ANTEP], 'TUR', 'SYR', off]],
    'kaydirilan il geri': [[[HATAY, ANTEP], 'TUR', 'SYR', slide(60)], [[HATAY], 'SYR', 'TUR']],
    'payi yazili eski taslagin ustune': [[[HATAY], 'TUR', 'SYR'], oldShare, [[ANTEP], 'TUR', 'SYR']],
  };
  const end = {};
  for (const [name, steps] of Object.entries(runs)) {
    const c = desk();
    const [was, raw, seen] = [sums(c), cards(c), JSON.stringify(filterStateFor(buildFullState(c.s), c.syr).govs)];
    let into;
    for (const x of steps) { if (typeof x === 'function') x(c); else into = await transfer(c, ...x); }
    assert.equal(cards(c), raw, `${name}: taslak`);
    assert.equal(JSON.stringify(filterStateFor(buildFullState(c.s), c.syr).govs), seen, `${name}: delege`);
    publish(c, into);
    assert.ok(Object.values(c.s.countries).every((x) => !x.pending), `${name}: hepsi yayinda`);
    close(sums(c), was, name);
    if (name === 'ayni il geri') assert.equal(cards(c), raw); else assert.notEqual(cards(c), raw);
    end[name] = Object.fromEntries(IDS.map((id) => [id, sizes(c, id)]));
    c.undo();
    assert.equal(cards(c), raw, `${name}: geri al`);
  }
  // iki taslak, iki ilin birlikte verilmesiyle ve sirayla yayinlanmasiyla ayni sonucu verir
  for (const apart of [false, true]) {
    const c = desk();
    for (const codes of apart ? [[HATAY], [ANTEP]] : [[HATAY, ANTEP]]) publish(c, await transfer(c, codes, 'TUR', 'SYR'));
    for (const id of IDS) for (const [k, v] of Object.entries(sizes(c, id))) assert.ok(Math.abs(end['ayni yon'][id][k] - v) <= Math.abs(v) * 2e-3 + 1, `${apart ? 'sirayla' : 'birlikte'} ${id} ${k}: ${v} ${end['ayni yon'][id][k]}`);
  }
});

test('taslak dururken veren haritadan kalkarsa yayin ve donus birlikte toplami korur', async () => {
  const c = desk();
  const was = sums(c);
  await transfer(c, [HATAY], 'TUR', 'SYR');
  const into = await transfer(c, [ANTEP], 'TUR', 'SYR');
  hide('TUR')(c);
  publish(c, into);
  hide('TUR', false)(c);
  close(sums(c), was, 'veren dondu');
});

test('payi yazili eski taslak: ulke bu arada haritadan kalktiysa karti yalniz o payla degisir, siniri icin ikinci kez olceklenmez; donuste de', async () => {
  for (const gone of ['TUR', 'SYR']) {
    const c = desk();
    const was = sums(c);
    const people = c.people('TUR');
    const into = await transfer(c, [HATAY], 'TUR', 'SYR');
    oldShare(c);
    hide(gone)(c);
    const raw = cards(c);
    publish(c, into);
    close(sums(c), was, `${gone} haritada yokken`);
    assert.ok(Math.abs(c.people('TUR') / people - (1 - 0.0142)) < 1e-6);
    const left = cards(c);
    hide(gone, false)(c);
    close(sums(c), was, `${gone} dondu`);
    c.undo();
    assert.equal(cards(c), left);
    c.undo();
    assert.equal(cards(c), raw);
  }
});

test('birlesmeyle gecen yaptirimin buyukluk payi ay basinda yazilinca alan sirasi dosyadakiyle ayni kalir', () => {
  const c = scene({ countries: ['SYR', 'IRQ', 'IRN'] });
  c.act('gov:tie', { a: 'SYR', b: 'IRN', type: 'sanction' });
  c.act('country:batch', { steps: [{ kind: 'country:update', code: 'SYR', patch: { hidden: true, visibility: PUB } }, { kind: 'gov:join', from: 'SYR', into: 'IRQ' }] });
  c.act('session:update', { patch: { settings: { gameDate: addM(c.s.settings.gameDate, 2) } } });
  const { ties } = c.s.settings;
  assert.ok(ties.some((t) => t.via && typeof t.w === 'number'));
  assert.equal(JSON.stringify(normalizeTies(copy(ties))), JSON.stringify(ties));
});

test('kutu kapali (impact: false), eski kart: ulkeden yalniz butcede sayilan ordu kalan birlige iner; nufus, kasa, yorgunluk ve "Ordu" satiri oynamaz, kayip kazanc yazmaz', () => {
  const { c, at, bt, gov } = war();
  legacy(c, 'TUR');
  c.act('session:update', { patch: { settings: { gameDate: addM(c.s.settings.gameDate, 1) } } });
  const was = copy(gov());
  const row = () => c.view('TUR').money.parts.army || 0;
  const line = row();
  assert.deepEqual([was.model.anc.up, was.model.anc.army], [1, 100000]);
  battle(c, [at], [bt], { [at]: { killed: 30000 } }, { impact: false });
  const { army, mil, ...anc } = gov().model.anc;
  const { army: a0, mil: m0, ...anc0 } = was.model.anc;
  assert.deepEqual({ ...copy(gov()), model: { ...copy(gov().model), anc: copy(anc) } }, { ...was, model: { ...was.model, anc: anc0 } });
  assert.equal(army, 70000);
  assert.ok(mil < m0 && a0 > army);
  assert.ok(row() >= 0 && row() <= line + 1, `${line} ${row()}`);
});

// Iki masa; undo ve redo birincinin adimini
function desks(c) {
  const other = makeProfile({ username: 'masa2', displayName: 'Masa 2', role: 'admin', passHash: c.admin.passHash });
  c.s.profiles = [...c.s.profiles, other];
  const history = createHistory();
  let now = 1e6;
  const tab = (me) => (me === other ? 'sekmeAnahtari_v48r3B' : 'sekmeAnahtari_v48r3A');
  c.act = (kind, payload = {}, me = c.admin) => {
    const before = captureHistory(c.s, captureState(c.s));
    const op = { kind, ...payload };
    const res = applyOp(c.s, me, op, { history: history.forTab(c.s, me, tab(me)) });
    history.record(c.s, { profile: me, tab: tab(me), op, res, before, now: (now += 5000) });
    return res;
  };
  return { c, other, undo: () => c.act('history:undo').data.history, redo: () => c.act('history:redo').data.history };
}

test('tarih geri alindiktan sonra oteki masa bagli ekonomiyi kapatirsa ileri al hata vermez: tarih ilerler, ekonomi kapali kalir', () => {
  const { c, other, undo, redo } = desks(country('middle'));
  const date = c.s.settings.gameDate;
  c.act('session:update', { patch: { settings: { gameDate: addM(date, 2) } } });
  const later = c.s.settings.gameDate;
  undo();
  c.act('gov:model', { id: 'TUR', action: 'off' }, other);
  const raw = cards(c);
  assert.deepEqual([redo().skippedCount, c.s.settings.gameDate, 'model' in c.s.govs.TUR], [0, later, false]);
  assert.deepEqual([undo().skippedCount, c.s.settings.gameDate, 'model' in c.s.govs.TUR], [0, date, false]);
  assert.equal(c.s.govs.TUR.econ.budget, JSON.parse(raw).TUR.econ.budget);
});
