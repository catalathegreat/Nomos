// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v46 bolum 0: ortak temel. Yeni kurallarin kapisi (anc.up), eski
// kartin ilk tarih ilerlemesinde sicramadan acilmasi, birligin giderini odeyen ulke (item.payer), kollarin kalici alanlari (normalize, sira,
// gizlilik, kayit yollari, geri al) ve bos kancalar. Butun rakamlar komitenin kurgusudur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays, addM, army, country, KINDS, legacy, lose, unit, write } from '../yardimcilar/v41-ortak.js';
import { engine, war } from '../yardimcilar/v41-s-ortak.js';
import { applyOp, makeProfile, roundContent, upgradeSession } from '../../server/ops.js';
import { buildFullState, captureState, computeViewerPatches } from '../../server/realtime.js';
import { captureHistory, createHistory } from '../../server/undo.js';
import { mergeCard } from '../../server/undo-gov.js';
import { templateFromSession, sessionFromTemplate } from '../../server/template.js';
import { sessionFromProject, PROJECT_FORMAT } from '../../server/routes.js';
import { filterStateFor } from '../../shared/visibility.js';
import { PUBLIC_VIEWER } from '../../shared/public-viewer.js';
import { normalizeItem, normalizeBalance, storedBalance } from '../../shared/schema.js';
import { normalizeGov, redactGov, MODEL_SCALAR_ANCHORS, MODEL_STATE } from '../../shared/gov.js';
import { normalizeShare } from '../../shared/share-entry.js';
import { econView, openGate, upOpen, flowParts } from '../../shared/econ-link.js';
import { CARD_ORDER } from '../../shared/econ-time.js';
import { partyCountryIndex } from '../../shared/party-country.js';
import { worldInputs } from '../../shared/world-inputs.js';
import { armyIndex } from '../../shared/army.js';
import { headUsd, unitCost, upkeepIndex } from '../../shared/upkeep-cost.js';
import { reinforcePlans } from '../../shared/reinforce.js';
import { unitStamp } from '../../shared/units-split.js';
import { originWeight, provinceWeight } from '../../shared/land-weights.js';

const HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const J = (x) => JSON.parse(JSON.stringify(x));
const near = (a, b, e = 1e-9) => Math.abs(a - b) <= e * Math.max(1, Math.abs(b));
const cost = (c, id = 'TUR') => c.view(id).money.parts.army || 0;
// Ekranda gorunen butun sayilar: etkin kart, gostergeler, aylik net ve kalemleri, hedef dereceler
const screen = (c, id = 'TUR') => { const v = c.view(id); const { model: _m, updatedAt: _u, ...card } = v.card; return J({ card, calc: v.calc, money: v.money, eq: v.eq, bands: v.bands }); }; // eslint-disable-line no-unused-vars
function sameNumbers(a, b, at = '') {
  if (typeof a === 'number' && typeof b === 'number') { assert.ok(near(a, b, 1e-9), `${at}: ${a} / ${b}`); return; }
  if (a && b && typeof a === 'object') { assert.deepEqual(Object.keys(a), Object.keys(b), at); for (const k of Object.keys(a)) sameNumbers(a[k], b[k], `${at}.${k}`); return; }
  assert.equal(a, b, at);
}
const project = (s) => sessionFromProject({ format: PROJECT_FORMAT, version: 1, ...J(s) });
const fromTemplate = (c) => sessionFromTemplate(templateFromSession(c.s, { withDates: true }).doc, { name: 'Y', admin: c.admin });
// Iki masa, gercek gecmisle
function desk(c) {
  const other = makeProfile({ username: 'masa2', displayName: 'Masa 2', role: 'admin', passHash: HASH });
  c.s.profiles = [...c.s.profiles, other];
  const history = createHistory();
  let clock = 1e6;
  const tab = (p) => (p === other ? 'sekme_masa2_0000001' : 'sekme_masa1_0000001');
  const act = (kind, payload = {}, me = c.admin) => {
    const before = captureHistory(c.s, captureState(c.s));
    const op = { kind, ...payload };
    const res = applyOp(c.s, me, op, kind.startsWith('history:') ? { history: history.forTab(c.s, me, tab(me)) } : {});
    history.record(c.s, { profile: me, tab: tab(me), op, res, before, now: (clock += 5000) });
    return res;
  };
  return { act, other, undo: (me) => act('history:undo', {}, me).data.history, redo: (me) => act('history:redo', {}, me).data.history };
}

// ---------------------------------------------------------------- kapi

test('yeni kart yeni kurallarla dogar: birligi once kurup sonra baglamak ile tersi ayni gideri yazar; hicbir islem gideri tabana katmaz', () => {
  const a = country('middle');
  const fa = army(a, 'TUR', 'Kol');
  unit(a, fa, 400000);
  const b = country('middle');
  const fb = army(b, null, 'Kol');
  unit(b, fb, 400000);
  assert.equal(cost(b), 0);
  b.act('faction:update', { id: fb, patch: { country: 'TUR' } });
  for (const c of [a, b]) assert.deepEqual([c.s.govs.TUR.model.anc.up, c.s.govs.TUR.model.anc.army, 'mil' in c.s.govs.TUR.model.anc], [1, 0, false]);
  const full = cost(a);
  assert.ok(full > 0);
  assert.equal(cost(b), full);
  // ayir ve bagla, yeni denge, kapat ve ac: gider ayni
  b.act('faction:update', { id: fb, patch: { country: '-' } });
  assert.equal(cost(b), 0);
  b.act('faction:update', { id: fb, patch: { country: 'TUR' } });
  assert.equal(cost(b), full);
  const net = b.view().money.monthly;
  b.act('gov:model', { id: 'TUR', action: 'rebase' });
  assert.ok(near(cost(b), full, 1e-3), `yeni denge ${cost(b)} / ${full}`);
  assert.ok(Math.abs(b.view().money.monthly - net) < full * 0.02, 'aylik net yerinde');
  b.act('gov:model', { id: 'TUR', action: 'off' });
  b.act('gov:model', { id: 'TUR', action: 'on' });
  assert.ok(near(cost(b), full, 1e-3));
  // once ordu, sonra ulke
  const c = country('middle', { id: 'SYR' });
  const fc = army(c, 'TUR', 'Kol');
  unit(c, fc, 400000);
  country('middle', { c, id: 'TUR' });
  assert.ok(near(cost(c), full, 1e-9));
});

test('eski kart ilk tarih ilerlemesinde acilir: o gun hicbir ekran sayisi oynamaz, yeni gelen birlik tam gider yazar; tarih geri alininca kart eskisi gibi', () => {
  for (const kind of KINDS) for (const bare of [false, true]) {
    const c = country(kind);
    const f = army(c, 'TUR');
    const id = unit(c, f, 300000);
    legacy(c);
    // capasindan ayrilmis ordu (acilistan sonra buyumus) ya da v41 oncesi kart (ordu capasi hic yok)
    if (bare) write(c, 'TUR', (g) => { const { army: _a, ...anc } = g.model.anc; return { ...g, model: { ...g.model, anc } }; }); // eslint-disable-line no-unused-vars
    else c.act('item:update', { id, patch: { forces: [{ typeId: c.s.unitTypes[0].id, count: 500000 }] } });
    const d = desk(c);
    const old = J(c.s.govs.TUR);
    // ikiz: ayni kart kapisi acilmadan ayni gune islenmis olsaydi (bir gun; ay basi yok)
    const was = screen(c);
    const opened = { ...c.s.govs.TUR };
    const W0 = worldInputs(c.s, { watch: ['TUR'] }).of('TUR');
    const gate = openGate(opened, W0, W0.before === undefined ? W0.contribs : W0.before, c.s.settings.fx);
    d.act('session:update', { patch: { settings: { gameDate: addDays(c.s.settings.gameDate, 1) } } });
    const g = c.s.govs.TUR;
    assert.ok(upOpen(g.model), kind);
    assert.ok(Math.abs(cost(c) - (was.money.parts.army || 0)) <= Math.abs(was.money.parts.army || 0) * 1e-3 + 1, `${kind} ordu satiri`);
    // ayni gunde: yalniz capalari yeni olan kart ile eski kart ayni ekran (karttaki mil ertesi gunun fiyatiyla olceklendi: settleBudgeted)
    c.s.govs = { ...c.s.govs, TUR: { ...opened, model: gate } };
    c.s.settings = { ...c.s.settings, gameDate: old.settledThrough };
    const now = screen(c);
    if (bare) { delete now.eq; delete was.eq; } // v41 baglarinin acilisi: test/v41-cekirdek*.test.js
    sameNumbers(now, was, `${kind} ${bare}`);
    c.s.govs = { ...c.s.govs, TUR: g };
    c.s.settings = { ...c.s.settings, gameDate: g.settledThrough };
    const before = cost(c);
    unit(c, f, 100000);
    const E = c.view().card.econ;
    const full = unitCost(c.s.unitTypes[0], headUsd(g, c.s.settings.fx)).year / headUsd(g, c.s.settings.fx);
    assert.ok(near(cost(c) - before, (100000 * full * E.gdp) / E.population / 12, 1e-3), `${kind} eklenen birlik tam gider`);
    d.undo();
    assert.equal(upOpen(c.s.govs.TUR.model), false);
    assert.deepEqual({ ...J(c.s.govs.TUR), updatedAt: 0 }, { ...old, updatedAt: 0 }, 'kart capasiyla birlikte doner');
  }
});

test('acilan kartta gun gun islemek tek atlayisla ayni; etki 0 iken kapi acilmaz', () => {
  let paid = 0;
  const run = (steps) => {
    const c = country('middle');
    const f = army(c, 'TUR');
    unit(c, f, 800000);
    legacy(c);
    unit(c, f, 200000);
    paid = 0;
    for (const n of steps) { c.setDate(addDays(c.s.settings.gameDate, n)); paid += cost(c) * (n / 30); }
    return c;
  };
  const [a, b] = [run([60]), run(Array(60).fill(1))];
  assert.equal(a.s.settings.gameDate, b.s.settings.gameDate);
  // bakim dolarla odenir (OR-11) ve birligin girdileri islem basina bir kez kurulur: atlayan islem kuru bir kez okur, kasadaki fark odenen ordu
  // giderinin binde birini gecmez; satirin kendisi birebir
  assert.ok(Math.abs(a.s.govs.TUR.econ.budget - b.s.govs.TUR.econ.budget) < paid * 1e-3, `${a.s.govs.TUR.econ.budget} / ${b.s.govs.TUR.econ.budget}`);
  assert.ok(near(cost(a), cost(b), 1e-8));
  const c = country('middle');
  legacy(c);
  c.act('session:balance', { patch: { economyImpact: 0 } });
  c.skip(1);
  assert.equal(upOpen(c.s.govs.TUR.model), false);
});

test('birinde yeni kurallar acik iki ulke birlesince oteki de acilir: gider kaybolmaz, taban ikisinin toplami', () => {
  for (const old of ['TUR', 'SYR']) {
    const c = country('middle');
    country('middle', { c, id: 'SYR' });
    for (const [id, n] of [['TUR', 200000], ['SYR', 300000]]) unit(c, army(c, id, `Kol ${id}`), n);
    legacy(c, old);
    const fresh = old === 'TUR' ? 'SYR' : 'TUR';
    const was = cost(c, fresh);
    assert.deepEqual([cost(c, old), was > 0], [0, true]);
    c.act('gov:join', { from: 'SYR', into: 'TUR' });
    const { anc } = c.s.govs.TUR.model;
    assert.equal(anc.up, 1);
    assert.ok(anc.mil > 0, 'eski kartin ordusu butcede sayilmaya devam eder');
    assert.ok(near(cost(c), was, 0.01), `${old} eski: ${cost(c)} / ${was}`);
  }
});

// ---------------------------------------------------------------- giderini kim oder

test('payerOf: ikonun secimi tarafinkinin onunde; "-" hic kimse; silinmis devlet yok sayilir. Ordu, takviye ve savas kaybi ayni islevi okur', () => {
  const c = country('middle');
  country('middle', { c, id: 'SYR' });
  const f = army(c, 'TUR', 'Kol');
  const id = unit(c, f, 100000);
  const item = () => c.s.items.find((x) => x.id === id);
  const at = () => [armyIndex(c.s), upkeepIndex(c.s)].map((m) => [...m.keys()]);
  const payer = () => partyCountryIndex(c.s).payerOf(item());
  const buys = () => reinforcePlans(c.s, [id]).p50;
  assert.deepEqual(payer(), { owner: 'TUR', from: 'party' });
  const own = cost(c);
  const pick = (v) => c.act('item:update', { id, patch: { payer: v } });
  pick('SYR');
  assert.deepEqual([payer(), at()], [{ owner: 'SYR', from: 'item' }, [['SYR'], ['SYR']]]);
  assert.deepEqual([cost(c), near(cost(c, 'SYR'), own)], [0, true]);
  assert.deepEqual(buys().payers.map((p) => p.owner), ['SYR']);
  pick('-');
  assert.deepEqual([payer(), at()], [{ owner: '', from: 'item' }, [[], []]]);
  assert.deepEqual([cost(c), cost(c, 'SYR'), buys().payers, buys().free], [0, 0, [], 50000]);
  pick(null);
  assert.equal('payer' in item(), false);
  const layerId = c.s.layers[0].id;
  const state = c.act('item:create', { item: { type: 'polygon', kind: 'state', layerId, title: 'Ad', geometry: { type: 'Polygon', coordinates: [[[37, 36], [38, 36], [38, 37], [37, 37], [37, 36]]] } } }).data.item.id;
  pick(state);
  assert.equal(payer().owner, state);
  c.act('item:delete', { id: state });
  assert.deepEqual(payer(), { owner: 'TUR', from: 'party' });
  for (const v of ['QQQ', 'yok']) assert.throws(() => pick(v), /bulunamadı/);
  assert.equal(item().payer, state, 'ret bir sey yazmaz');
});

test('savas kaybi ikonun odeyenine yazilir; elle "Ülkesi yok" secilen birlik ulkesiz taraf diye sayilmaz', () => {
  const run = (payer) => {
    const { c, at, bt, gov } = war();
    if (payer) c.act('item:update', { id: at, patch: { payer } });
    const was = ['TUR', 'SYR'].map((id) => gov(id).econ.population);
    const op = { kind: 'battle:simulate', sideA: [at], sideB: [bt], force: true };
    const { data } = applyOp(c.s, c.admin, op, { simulate: engine({ [at]: { killed: 5000 } }) });
    const { stray } = c.act('battle:impact', { id: data.battle.id }).data;
    c.act('battle:apply', { id: data.battle.id });
    return [...['TUR', 'SYR'].map((id, i) => was[i] - gov(id).econ.population), stray];
  };
  assert.deepEqual(run(null), [5000, 0, []]);
  assert.deepEqual(run('SYR'), [0, 5000, []]);
  assert.deepEqual(run('-'), [0, 0, []]);
});

test('payer birlikle tasinir (bolme, cogaltma girdisi, sablon, kayit noktasi, proje, diskten okuma), birlesmede kalan ulkeye gecer; tek geri al', () => {
  const c = country('middle');
  country('middle', { c, id: 'SYR' });
  const f = army(c, 'TUR', 'Kol');
  const id = unit(c, f, 90000, [35, 39], { payer: 'SYR' });
  const other = unit(c, f, 1000, [36, 39], { payer: '-' });
  const d = desk(c);
  const of = (s, x) => (s.items.find((i) => i.id === x) || {}).payer;
  // kayit noktasi, proje, disk, sablon
  const round = roundContent(J(c.s));
  assert.deepEqual([id, other].map((x) => round.items.find((i) => i.id === x).payer), ['SYR', '-']);
  const disk = J(c.s);
  upgradeSession(disk);
  assert.equal(of(disk, id), 'SYR');
  assert.equal(of(project(c.s), id), 'SYR');
  assert.equal(of(fromTemplate(c), id), 'SYR');
  // bolme
  const was = new Set(c.s.items.map((x) => x.id));
  d.act('unit:split', { id, rows: [{ count: 3, mode: 'equal', pattern: '{ad} {n}' }], rest: 'main', keep: 'command', command: { level: 'army' }, spreadKm: 5, expect: unitStamp(c.s.items.find((x) => x.id === id), c.s.layers[0]) });
  const parts = c.s.items.filter((x) => !was.has(x.id));
  assert.ok(parts.length >= 2);
  for (const p of parts) assert.equal(p.payer, 'SYR');
  d.undo();
  // birlesme
  d.act('gov:join', { from: 'SYR', into: 'TUR' });
  assert.deepEqual([of(c.s, id), of(c.s, other)], ['TUR', '-']);
  d.undo();
  assert.equal(of(c.s, id), 'SYR');
});

// ---------------------------------------------------------------- alanlar

test('alanlar: capa, durum, koken agirligi, kaynak ve borc alanlari normalize edilir; bozuk deger yazilmaz; sira sabit; eski kart bayt bayt ayni', () => {
  const real = { set: '2026-12-17', f: { 'econ.gdp': [1e12, 2024, 0], mil: [1.91, 2025, 5] }, src: 'pay', from: ['TUR', 'TUR', 'i_abcdefgh', 'SYR'] };
  const raw = { currency: 'TRY', econ: { gdp: 1e12 }, baseIncome: 5, land: { GRC: [1.25, 0.8], xx: [1, 1], BGR: [0, 1], SYR: [1] }, real,
    loans: [{ k: 'ab12', cur: 'USD', amount: 5, late: 2, eased: '2026-05-01' }, { k: 'ab13', cur: 'USD', amount: 5, late: -1, eased: 'dun' }],
    ledger: [{ amount: 5, src: { occ: -3, unp: 4, zz: 1 } }, { amount: 1, loan: { k: 'ab12', kind: 'late', cur: 'USD', amt: 2 } }],
    model: { v: 1, anc: { army: -5, tr: 3, oil: 1, up: 1, mil: -2.5, ruin: 4, dq: 60, fac: 1.5, gdp: 1e12 }, price: 1, rateRef: 12, demand: -5, flee: 3, unpaid: 10, off: { 'welfare.stability': -4 } } };
  const g = normalizeGov(raw, 'TUR');
  assert.deepEqual(g.land, { GRC: [1.25, 0.8] });
  assert.deepEqual([g.real.src, g.real.from, g.real.f.mil], ['pay', ['TUR', 'SYR'], [1.91, 2025, 5]]);
  assert.deepEqual(g.loans, [{ k: 'ab12', cur: 'USD', amount: 5, late: 2, eased: '2026-05-01' }, { k: 'ab13', cur: 'USD', amount: 5 }]);
  assert.deepEqual(g.ledger.map((x) => x.src || x.loan.kind), [{ occ: -3, unp: 4 }, 'late']);
  assert.deepEqual(Object.keys(g.model), ['v', 'anc', 'price', 'rateRef', 'demand', 'flee', 'unpaid', 'off']);
  assert.deepEqual(Object.keys(g.model.anc), ['gdp', 'army', 'tr', 'oil', 'up', 'mil', 'ruin', 'dq', 'fac']);
  assert.deepEqual(Object.keys(g), CARD_ORDER.filter((k) => k in g));
  assert.equal(JSON.stringify(normalizeGov(J(g), 'TUR')), JSON.stringify(g), 'ikinci kez ayni');
  const bad = normalizeGov({ econ: { gdp: 1 }, land: [], model: { v: 1, anc: { up: 2, mil: 'x', ruin: -1, tr: 16 }, rateRef: 'x', flee: -1, demand: 500 } }, 'TUR');
  assert.deepEqual([bad.land, bad.model], [undefined, { v: 1, price: 1 }]);
  for (const [k, [lo, hi]] of Object.entries({ ...MODEL_SCALAR_ANCHORS, ...MODEL_STATE })) assert.ok(lo <= hi, k);
  // yalniz koken agirligi tasiyan kart bos sayilmaz ama eski kartta alan hic dogmaz
  const c = country('middle');
  assert.equal('land' in c.s.govs.TUR, false);
  assert.equal(normalizeItem({ type: 'marker', payer: 'x', geometry: { type: 'Point', coordinates: [1, 1] } }).payer, undefined);
  assert.equal(normalizeShare({ from: 'TUR', into: 'SYR', share: 0.1 }).share, 0.1);
});

test('gizlilik: payer ve land hicbir izleyicinin kopyasinda ve yamasinda yok; gozuyle bak ayni; yalniz odeyen degisince delegeye yama gitmez', () => {
  const c = country('middle');
  country('middle', { c, id: 'SYR' });
  const f = army(c, 'TUR', 'Kol');
  const id = unit(c, f, 90000, [35, 39], { visibility: { mode: 'public' } });
  const mk = (username, role = 'delegate') => makeProfile({ username, displayName: username, role, passHash: HASH });
  const [mine, rival, obs] = [mk('tur'), mk('syr'), mk('basin', 'observer')];
  c.s.profiles.push(mine, rival, obs);
  c.act('gov:update', { id: 'TUR', patch: { delegation: { profiles: [mine.id], groups: [] } } });
  write(c, 'TUR', (g) => ({ ...g, land: { GRC: [1.5, 2] } }));
  const who = [mine, rival, obs, PUBLIC_VIEWER];
  const clean = (x) => { const s = JSON.stringify(x); for (const k of ['"payer"', '"land"', '"anc"', '"mil"']) assert.equal(s.includes(k), false, k); };
  c.act('item:update', { id, patch: { payer: 'SYR' } });
  for (const p of who) clean(filterStateFor(buildFullState(c.s), p));
  for (const o of [{}, { delegation: true }, { publicView: true }]) clean(redactGov(c.s.govs.TUR, o));
  // kimse odemesin -> kimse odemesin: yalniz odeyen alaninin degismesi rakibe ve basina yama dogurmaz
  c.act('item:update', { id, patch: { payer: '-' } });
  const st = captureState(c.s);
  const res = c.act('item:update', { id, patch: { payer: null, factionId: f } });
  const views = new Map(who.map((p) => [p.id, { rev: 0, palette: null, layers: null, commands: null, listOrder: null }]));
  const out = computeViewerPatches(c.s, st, res, [rival, obs].map((p) => [p, views.get(p.id)]));
  for (const patch of out) { assert.equal(!!(patch && patch.items), false); clean(patch || {}); }
});

test('kayit yollari: yeni kart alanlari kayit noktasi, proje, disk ve sablonla gider; sablonda gidis ve kasa defteri gibi silinmez', () => {
  const c = country('middle');
  unit(c, army(c, 'TUR'), 100000); // butcede sayilan pay (mil) ordudan buyuk olamaz
  write(c, 'TUR', (g) => ({ ...g, land: { GRC: [1.5, 2] }, real: { f: {}, fill: ['econ.budget'], src: 'pay', from: ['GRC'] }, model: { ...g.model, rateRef: 9, anc: { ...g.model.anc, mil: 250 } } }));
  const want = (g) => [g.land, g.real.from, g.model.rateRef, g.model.anc.up, g.model.anc.mil];
  const gold = [{ GRC: [1.5, 2] }, ['GRC'], 9, 1, 250];
  assert.deepEqual(want(c.s.govs.TUR), gold);
  assert.deepEqual(want(roundContent(J(c.s)).govs.TUR), gold);
  const disk = J(c.s);
  upgradeSession(disk);
  assert.equal(JSON.stringify(disk.govs), JSON.stringify(c.s.govs));
  assert.deepEqual(want(project(c.s).govs.TUR), gold);
  assert.deepEqual(want(fromTemplate(c).govs.TUR), gold);
  // tarih ilerlemesi alanlari korur
  c.skip(2);
  // rateRef her ay bugunku faize (10) yaklasir (O13)
  assert.deepEqual(want(c.s.govs.TUR).slice(0, 4).map((x, i) => (i === 2 ? x > 9 && x < 10 : x)), gold.slice(0, 4).map((x, i) => (i === 2 ? true : x)));
  assert.ok(near(c.s.govs.TUR.model.anc.mil, 250, 0.02), 'mil yalniz kisi basi GSYIH ile olceklenir');
  assert.deepEqual(Object.keys(c.s.govs.TUR), CARD_ORDER.filter((k) => k in c.s.govs.TUR));
});

test('geri al: iki masanin koken agirligina yazdigi fark toplanir; eski kartta yapilan bag adimi kart acildiktan sonra da gider dogurmadan doner', () => {
  const g = (land) => ({ id: 'TUR', econ: { gdp: 1 }, land });
  assert.deepEqual(mergeCard(g({ GRC: [1.5, 3], BGR: [2, 2] }), g({ GRC: [1.2, 2] }), g({ GRC: [1, 1] })).land, { GRC: [1.3, 2], BGR: [2, 2] });
  const c = country('middle');
  country('middle', { c, id: 'SYR' });
  const f = army(c, 'TUR', 'Kol');
  unit(c, f, 400000);
  for (const id of ['TUR', 'SYR']) legacy(c, id);
  const d = desk(c);
  d.act('faction:update', { id: f, patch: { country: 'SYR' } });
  d.act('session:update', { patch: { settings: { gameDate: addDays(c.s.settings.gameDate, 3) } } }, d.other);
  assert.deepEqual(['TUR', 'SYR'].map((id) => upOpen(c.s.govs[id].model)), [true, true]);
  assert.equal(d.undo().skippedCount, 0);
  for (const id of ['TUR', 'SYR']) assert.ok(Math.abs(cost(c, id)) < 1, `${id} ${cost(c, id)}`);
});

test('denge anahtarlari: spotShare ve realWar hazir 0, 0-1 tam sayi; varsayilan dosyaya yazilmaz', () => {
  assert.deepEqual([normalizeBalance({}).spotShare, normalizeBalance({}).realWar], [0, 0]);
  assert.deepEqual([normalizeBalance({ spotShare: 0.6 }).spotShare, normalizeBalance({ realWar: 9 }).realWar], [1, 1]);
  assert.equal('realWar' in storedBalance({}), false);
  assert.equal(storedBalance({ realWar: 1 }).realWar, 1);
});

// ---------------------------------------------------------------- bos kancalar

test('bos kancalar: il agirligi bilinmiyor, koken kati 1, isgal yok; isgal girdisi gelince iki ulkenin neti ayni kalemde oynar', () => {
  assert.equal(provinceWeight('TUR-1'), null);
  assert.deepEqual([originWeight(null, 'TUR'), originWeight({ land: { GRC: [2, 3] } }, 'GRC'), originWeight({ land: { GRC: [2, 3] } }, 'TUR')], [[1, 1], [2, 3], [1, 1]]);
  const c = country('middle');
  const W = worldInputs(c.s).of('TUR');
  assert.equal('land' in W, false);
  const look = (world) => econView({ ...c.s.govs.TUR, id: 'TUR' }, { fx: c.s.settings.fx, gameDate: c.s.settings.gameDate, world });
  const a = look(W);
  const b = look({ ...W, land: { lost: 0.25, gain: 1000, n: 3 } });
  assert.ok(near(b.money.parts.occ, 1000 - 0.25 * a.money.parts.inc));
  assert.ok(near(b.money.monthly - a.money.monthly, b.money.parts.occ));
  assert.ok(near(flowParts(b.flow, c.s.govs.TUR.econ.gdp, 1, 0).occ, b.money.parts.occ, 1e-6));
  const old = country('middle');
  legacy(old);
  assert.equal(econView({ ...old.s.govs.TUR, id: 'TUR' }, { fx: old.s.settings.fx, world: { ...W, land: { lost: 1, gain: 0 } } }).money.parts.occ, undefined, 'kapisi acilmamis kart');
});

test('kayip, ay ve birlesme sonrasinda da yeni kart NaN tasimaz', () => {
  const c = country('fragile');
  const f = army(c, 'TUR');
  unit(c, f, 900000);
  lose(c, { dead: 4000, civilians: 500 });
  c.setDate(addM(c.s.settings.gameDate, 30));
  const bad = JSON.stringify(screen(c), (k, v) => (typeof v === 'number' && !Number.isFinite(v) ? 'BOZUK' : v));
  assert.equal(bad.includes('BOZUK'), false);
  assert.ok(cost(c) > 0);
});
