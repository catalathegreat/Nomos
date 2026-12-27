// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v41 kol S'nin bagimsiz sinamasinda bulunanlar
// (docs/denetim/v41-2026-12-16/kol-s-sinama.md): kart bu arada degisse de savas ve takviye geri alinir; nufusu girilmemis ulke;
// rastgele iki masa: onizleme = uygulama, toplamlar, delege yamasi ve gizlilik. Sayilar kurgudur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HASH, army, battle, delegate, preview, realCivil, track, unit, war } from '../yardimcilar/v41-s-ortak.js';
import { addDays, addM, country, D, facility } from '../yardimcilar/v41-ortak.js';
import { applyOp, makeProfile } from '../../server/ops.js';
import { buildFullState, captureState, computeViewerPatches } from '../../server/realtime.js';
import { captureHistory, createHistory } from '../../server/undo.js';
import { simulateBattle } from '../../shared/combat.js';
import { filterStateFor } from '../../shared/visibility.js';
import { mergeCard } from '../../server/undo-gov.js';
import { reinforcePlans } from '../../shared/reinforce.js';
import { shockNow } from '../../shared/shocks.js';

const J = (x) => JSON.parse(JSON.stringify(x));
const strip = ({ updatedAt: _u, prev: _p, ...g }) => J(g); // eslint-disable-line no-unused-vars
const count = (c, id) => c.s.items.find((x) => x.id === id).forces[0].count;

test('savas geri alinir: arada tarih ilerlese ya da oteki masa karti degistirse de; yalniz savasin payi doner, oteki kayit kalir', () => {
  const { c, at, bt, gov } = war();
  const twin = war();
  const h = track(c);
  const rep = battle(c, [at], [bt], { [at]: { killed: 20000 }, [bt]: { killed: 300 } }, { apply: false });
  c.act('battle:apply', { id: rep.id });
  // oteki masanin isleri bu sekmenin gecmisine girmez
  const both = (kind, p) => { h.plain(kind, p); twin.c.act(kind, p); };
  const put = (id, o) => { for (const [act, g] of [[h.plain, gov(id)], [twin.c.act, twin.gov(id)]]) act('gov:update', { id, patch: { econ: { ...g.econ, ...o } } }); };
  put('TUR', { budget: 777 });
  both('gov:update', { id: 'SYR', patch: { notes: 'Oteki masa' } });
  both('session:update', { patch: { settings: { gameDate: addDays(D, 20) } } });
  const after = J(c.s.govs);
  h.undo();
  assert.equal(count(c, at), 100000);
  assert.equal(c.s.battles[0].applied, false);
  for (const id of ['TUR', 'SYR']) { // pay: olenlerin 20 gunluk artisi
    const [a, b] = [gov(id), twin.gov(id)];
    assert.equal(a.shocks, undefined, `${id}: yorgunluk kalkti`);
    assert.ok(Math.abs(a.econ.population - b.econ.population) <= 20, `${id}: ${a.econ.population} ~ ${b.econ.population}`);
    assert.equal(a.notes, b.notes);
  }
  assert.ok(Math.abs(gov().econ.budget - after.TUR.econ.budget) < 1, 'oteki masanin kasasi kalir');
  h.redo();
  assert.deepEqual(Object.fromEntries(Object.entries(c.s.govs).map(([k, g]) => [k, strip(g)])), Object.fromEntries(Object.entries(after).map(([k, g]) => [k, strip(g)])), 'ileri al ayni hale doner');
  assert.equal(count(c, at), 80000);
});

test('iki savastan ilki geri alinir: otekinin yorgunlugu kalir; takviyenin geri alinmasi kasayi ve defter satirini doner', () => {
  const { c, at, bt, gov } = war();
  const h = track(c);
  const rep = battle(c, [at], [bt], { [bt]: { killed: 4000 } }, { apply: false });
  c.act('battle:apply', { id: rep.id });
  // oteki masa baska birlikle savasir
  const keep = c.act;
  c.act = h.plain;
  c.act('session:update', { patch: { settings: { gameDate: addDays(D, 90) } } });
  const b3 = unit(c, c.s.factions.find((f) => f.name === 'Guney').id, 30000, [35.15, 39]);
  const a3 = unit(c, c.s.factions.find((f) => f.name === 'Kuzey').id, 30000, [35.16, 39]);
  battle(c, [a3], [b3], { [b3]: { killed: 1000 } });
  c.act = keep;
  const now = c.s.settings.gameDate;
  const both = shockNow(gov('SYR'), 'war', now);
  h.undo();
  assert.equal(count(c, bt), 100000);
  const left = shockNow(gov('SYR'), 'war', now);
  assert.ok(left > 0 && left < both, `${both} -> ${left}`);
  assert.ok(Math.abs(left - (1000 / gov('SYR').econ.population) * 1e5) < 0.02, `${left}`);
  const b0 = gov().econ.budget;
  const l0 = (gov().ledger || []).length;
  c.act('unit:reinforce', { ids: [at], size: 'p25' });
  h.plain('gov:update', { id: 'TUR', patch: { notes: 'x' } });
  h.undo();
  assert.deepEqual([gov().econ.budget, (gov().ledger || []).length, gov().notes, count(c, at)], [b0, l0, 'x', 100000]);
  h.redo();
  assert.equal(gov().ledger.at(-1).src.army, b0 - gov().econ.budget);
});

test('mergeCard: alan bu arada silindiyse catisma; metin alani degistiyse catisma; dokunulmayan alan hic oynamaz', () => {
  assert.equal(mergeCard({ econ: {} }, { econ: { population: 5 } }, { econ: { population: 8 } }), null);
  assert.equal(mergeCard({ a: 'z' }, { a: 'x' }, { a: 'y' }), null);
  assert.deepEqual(mergeCard({ econ: { population: 50, gdp: 3 }, name: 'q' }, { econ: { population: 5, gdp: 1 } }, { econ: { population: 8, gdp: 1 } }), { econ: { population: 53, gdp: 3 }, name: 'q' });
});

test('nufusu ya da durumu girilmemis ulke raporda adiyla soylenir; kayipsiz raporda satir yok', () => {
  const { c, a, at, bt } = war();
  c.act('faction:update', { id: a, patch: { country: 'GRC' } });
  const rep = battle(c, [at], [bt], { [at]: { killed: 100 } }, { apply: false });
  assert.deepEqual(preview(c, rep.id), { rows: [], stray: [], bare: ['GRC'], off: false });
  c.act('gov:update', { id: 'GRC', patch: { econ: { gdp: 5e9 } } });
  assert.deepEqual(preview(c, rep.id).bare, ['GRC']);
  const none = battle(c, [at], [bt], {}, { apply: false });
  assert.deepEqual(preview(c, none.id), { rows: [], stray: [], bare: [], off: false });
  assert.equal(reinforcePlans(c.s, [at]).p25.free, 25000);
});

// ---------------------------------------------------------------- rastgele iki masa (gercek savas motoru)

function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const SQ = { type: 'Polygon', coordinates: [[[37, 36.8], [38.2, 36.8], [38.2, 38], [37, 38], [37, 36.8]]] };
const PLACES = [['Sehir', 37, 37.4, 9e5], ['Liman', 36.3, 36.8, 5e5], ['Kasaba', 36.7, 36.1, 3e5]].map(([name, lat, lng, pop]) => ({ name, nameTr: name, lat, lng, pop }));
const SEEDS = Number(process.env.TOHUM) || 3; // genis kosu: TOHUM=200
// Delegenin hicbir kopyasinda olmamasi gerekenler (adlar GIZLI ile baslar)
const LEAK = /.{0,60}(GIZLITARAF|GIZLIDEVLET|"impact"|"shocks"|unit:reinforce|ülkeye işlendi|"basis").{0,60}/;

function play(seed, steps, stat) {
  const r = rng(seed);
  const int = (n) => Math.floor(r() * n);
  const one = (l) => l[int(l.length)];
  const c = country('middle');
  country('fragile', { id: 'SYR', c });
  const { s, admin } = c;
  const admin2 = makeProfile({ username: 'masa2', displayName: 'Masa 2', role: 'admin', passHash: HASH });
  s.profiles = [...s.profiles, admin2];
  const who = ['tr', 'sy', 'baska'].map((u) => delegate(c, u));
  who.push(delegate(c, 'basin', { role: 'observer' }));
  ['TUR', 'SYR'].forEach((id, i) => c.act('gov:update', { id, patch: { delegation: { profiles: [who[i].id], groups: [] } } }));
  const [fT, fS, fM, fI] = [['TUR', 'T'], ['SYR', 'S'], ['-', 'M'], ['TUR', 'I']].map(([o, n]) => army(c, o, `GIZLITARAF_${n}`));
  const top = c.act('unitType:create', { unitType: { name: 'Roket', category: 'rocket_artillery' } }).data.unitType.id;
  for (const b of [fS, fM]) c.act('faction:relation', { a: fT, b, relation: 'hostile' });
  const layerId = s.layers[0].id;
  const st = c.act('item:create', { item: { type: 'polygon', kind: 'state', layerId, title: 'GIZLIDEVLET', geometry: SQ, visibility: { mode: 'admin' } } }).data.item.id;
  c.act('gov:update', { id: st, patch: { currency: 'USD', econ: { gdp: 1e10, population: 2e6, budget: 1e9, gdpGrowth: 2 }, welfare: { stability: 'moderate' }, baseIncome: 1e8, baseExpense: 9e7 } });
  const VIS = [{ mode: 'public' }, { mode: 'admin' }, { mode: 'custom', profiles: [who[0].id], groups: [] }, { mode: 'custom', profiles: [who[1].id], groups: [] }];
  const units = [fT, fS, fM, fI, fT, fS].map((f, i) => unit(c, f, 2000 + int(60000), [37 + r() * 0.12, 36.74 + r() * 0.1], { visibility: VIS[i % 4], title: `B${i}` }));
  for (const id of units.slice(0, 3)) c.act('item:update', { id, patch: { forces: [...s.items.find((x) => x.id === id).forces, { typeId: top, count: 40 }] } });
  facility(c, 'port', 'TUR', [36.1, 36.6]);
  c.act('gov:model', { id: st, action: 'on' });
  for (const id of ['TUR', 'SYR', st]) c.act('gov:model', { id, action: 'rebase' });

  const history = createHistory();
  let clock = 1e6;
  const tabOf = (me) => (me === admin ? 'sekmeAnahtari_v41sA1' : 'sekmeAnahtari_v41sB1');
  const full = (p) => filterStateFor(buildFullState(s), p);
  const views = new Map(who.map((p) => [p.id, { rev: 0, palette: null, layers: null, commands: null, listOrder: null }]));
  const held = new Map(who.map((p) => [p.id, full(p)]));
  const core = () => JSON.stringify([s.items, s.govs, s.factions, s.battles, s.settings]);
  const byId = (l) => Object.fromEntries((l || []).map((x) => [x.id, x]));
  const merged = (list, p) => { const m = byId(list); for (const x of (p && p.upsert) || []) m[x.id] = x; for (const id of (p && p.remove) || []) delete m[id]; return m; };
  const act = (kind, payload, me) => {
    const at = `tohum ${seed} ${kind}`;
    const st0 = captureState(s);
    const before = captureHistory(s, st0);
    const was = core();
    let res;
    try {
      res = applyOp(s, me, { kind, ...payload }, kind.startsWith('history:') ? { history: history.forTab(s, me, tabOf(me)) } : { simulate: simulateBattle, civil: realCivil(PLACES) });
    } catch (e) {
      assert.ok(e.expose, e.stack);
      assert.equal(core(), was, `${at}: reddedilen islem bir sey yazmaz`);
      return null;
    }
    if (res.readOnly) { assert.equal(core(), was, at); return res; }
    history.record(s, { profile: me, tab: tabOf(me), op: { kind, ...payload }, res, before, now: (clock += 5000) });
    stat[kind] = (stat[kind] || 0) + 1;
    const out = res.broad ? who.map(() => null) : computeViewerPatches(s, st0, res, who.map((p) => [p, views.get(p.id)]));
    who.forEach((p, i) => {
      const want = full(p);
      const [h, patch] = [held.get(p.id), out[i] || {}];
      held.set(p.id, want);
      const text = JSON.stringify([patch, want], (k, v) => (k === 'remove' ? undefined : v));
      assert.equal(LEAK.exec(text)?.[0], undefined, `${at} ${p.username}`);
      const seen = new Set(want.items.map((x) => x.id));
      for (const id of [st, ...units]) if (!seen.has(id)) assert.ok(!text.includes(id), `${at} ${p.username}: gormedigi ogenin kimligi`);
      if (res.broad) return;
      assert.deepEqual(merged(h.items, patch.items), byId(want.items), `${at} ${p.username}: ikonlar`);
      assert.deepEqual(merged(Object.values(h.govs || {}), patch.govs), want.govs || {}, `${at} ${p.username}: kartlar`);
    });
    return res;
  };
  for (let n = 0; n < steps; n++) {
    const me = r() < 0.6 ? admin : admin2;
    const k = r();
    const item = (id) => s.items.find((x) => x.id === id);
    if (k < 0.35) {
      const a = one(units);
      const b = one(units.filter((x) => item(x).factionId !== item(a).factionId));
      const sim = r() < 0.3 ? act('battle:strike', { shooters: [a], target: b, force: true }, me) : act('battle:simulate', { sideA: [a], sideB: [b], seed: int(1e6), force: true }, me);
      const id = sim && sim.data.battle.id;
      const p = id && act('battle:impact', { id }, me);
      if (!p) continue;
      const [g0, off] = [{ ...s.govs }, r() < 0.15];
      const rep = act('battle:apply', { id, ...(off ? { impact: false } : {}) }, me).data.battle;
      if (off) { assert.deepEqual(s.govs, g0); continue; }
      assert.deepEqual(rep.impact || [], p.data.rows, `tohum ${seed}: onizleme`);
      for (const x of rep.impact || []) assert.equal(g0[x.owner].econ.population - s.govs[x.owner].econ.population, (x.dead || 0) + (x.civilians || 0), `tohum ${seed}: rapor = nufus`);
      stat.hit = (stat.hit || 0) + (rep.impact || []).length;
    } else if (k < 0.5) {
      const ids = units.filter(() => r() < 0.4);
      const size = one(['p25', 'p50', 'full']);
      const plan = reinforcePlans(s, ids)[size];
      const total = () => s.items.reduce((t, it) => (it.forces || []).reduce((q, x) => q + x.count, t), 0);
      const [t0, g0] = [total(), { ...s.govs }];
      if (!act('unit:reinforce', { ids, size, stamp: plan.stamp }, me)) continue;
      assert.equal(total() - t0, plan.count);
      for (const p of plan.payers) assert.equal(g0[p.owner].econ.budget - s.govs[p.owner].econ.budget, p.cost);
    } else if (k < 0.7) act(r() < 0.6 ? 'history:undo' : 'history:redo', {}, me);
    else if (k < 0.8) act('session:update', { patch: { settings: { gameDate: r() < 0.7 ? addDays(s.settings.gameDate, 1 + int(5)) : addM(s.settings.gameDate, 1) } } }, me);
    else if (k < 0.85) act('faction:update', { id: one([fT, fS, fM]), patch: { country: one([null, '-', 'TUR', 'SYR', st, 'ITA']) } }, me);
    else if (k < 0.88) act('session:balance', { patch: { economyImpact: one([0, 0.5, 1, 2]) } }, me);
    else if (k < 0.94) act('item:update', { id: one(units), patch: one([{ visibility: one(VIS) }, { geometry: { type: 'Point', coordinates: [37 + r() * 0.12, 36.74 + r() * 0.1] } }]) }, me);
    else act('gov:update', { id: 'TUR', patch: { econ: { ...s.govs.TUR.econ, budget: int(1e9) } } }, me);
  }
}

test('rastgele iki masa: onizleme = uygulama, rapor = nufus farki, reddedilen hicbir sey yazmaz; dort izleyicinin yamasi taze durumla ayni, gizli ad ve kimlik yok', () => {
  const stat = {};
  for (let seed = 1; seed <= SEEDS; seed++) play(seed, 45, stat);
  assert.ok(stat.hit > 10 && stat['unit:reinforce'] > 5 && stat['history:undo'] > 5, JSON.stringify(stat));
});
