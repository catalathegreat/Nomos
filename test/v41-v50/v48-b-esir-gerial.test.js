// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi), butun sayilar oyun verisidir. SPEC-v48 B1: esir defterinde her geri
// alma adiminin yalniz kendi payi doner (server/undo.js heldShare, recoverShare). Degismez: birlik mevcudu + esir toplami her sirada korunur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { army, battle, country, unit } from '../yardimcilar/v41-s-ortak.js';
import { applyOp, makeProfile, upgradeSession } from '../../server/ops.js';
import { captureState } from '../../server/realtime.js';
import { captureHistory, createHistory } from '../../server/undo.js';
import { peopleOf } from '../../shared/prisoners.js';
import { unitTypesOf } from '../../shared/army.js';

const copy = (x) => JSON.parse(JSON.stringify(x));
const item = (c, id) => c.s.items.find((x) => x.id === id);
const held = (c, id) => (c.s.factions.find((f) => f.id === id).held || []);
const count = (c, id, from) => (held(c, id).find((x) => x.factionId === from) || { count: 0 }).count;
const byId = (list) => [...list].sort((p, q) => (p.id < q.id ? -1 : 1));
const state = (c) => copy([byId(c.s.items), c.s.factions]);

// Guney'in n birligi teslim olacak durumda; iki masa (iki Kriz Masasi girisi), her birinin kendi sirasi
function scene(sizes = [3000, 2000]) {
  const c = country('middle');
  country('middle', { id: 'SYR', c });
  c.act('session:update', { patch: { settings: { gameDate: '2026-03-01' } } });
  const a = army(c, 'TUR', 'Kuzey');
  const b = army(c, 'SYR', 'Guney');
  const d = c.act('faction:create', { faction: { name: 'Dogu' } }).data.faction.id;
  c.act('faction:relation', { a, b, relation: 'hostile' });
  const units = sizes.map((n, i) => unit(c, b, n, [35 + i / 10, 39], { title: `Kale ${i + 1}`, cutOff: true }));
  c.act('session:update', { patch: { settings: { gameDate: '2026-05-10' } } });
  const two = makeProfile({ username: 'masa2', displayName: 'Masa 2', role: 'admin', passHash: c.admin.passHash });
  c.s.profiles = [...c.s.profiles, two];
  const x = { c, a, b, d, units, now: Date.now(), history: createHistory() };
  x.desks = [c.admin, two].map((who, i) => desk(x, who.id, `sekmeAnahtari_v48b0${i}`));
  return x;
}
function desk(x, id, tab) {
  const me = () => x.c.s.profiles.find((p) => p.id === id);
  const act = (kind, payload = {}) => {
    const { s } = x.c;
    const before = captureHistory(s, captureState(s));
    const op = { kind, ...payload };
    const res = applyOp(s, me(), op, {});
    return { ...res, queued: x.history.record(s, { profile: me(), tab, op, res, before, now: (x.now += 5000) }) };
  };
  const go = (kind) => applyOp(x.c.s, me(), { kind }, { history: x.history.forTab(x.c.s, me(), tab) }).data.history;
  return { act, undo: () => go('history:undo'), redo: () => go('history:redo') };
}
// Sunucu yeniden acilir: oturum kayittan, gecmis dosyadan okunur
function restart(x) {
  const out = x.history.dump(x.c.s);
  if (out) x.file = out.text; // null: son yazimdan beri degismedi
  x.c.s = upgradeSession(copy(x.c.s), () => {});
  x.history = createHistory({ load: () => (x.file ? JSON.parse(x.file) : null) });
}

test('B1: iki masa art arda teslim alinca ilki yalniz kendi birligini ve sayisini geri alir, yinelemesi de', () => {
  for (const again of [false, true]) {
    const x = scene();
    const { c, a, b, units: [u, v] } = x;
    const [one, two] = x.desks;
    const start = state(c);
    one.act('unit:surrender', { id: u, to: a });
    two.act('unit:surrender', { id: v, to: a });
    if (again) restart(x);
    const r = one.undo();
    assert.deepEqual([r.applied > 0, r.skippedCount], [true, 0]);
    assert.equal(item(c, u).forces[0].count, 3000);
    assert.equal(item(c, v), undefined, 'otekinin birligi esir kalir');
    assert.deepEqual(held(c, a).map((h) => [h.factionId, h.count, h.units.map((i) => i.id)]), [[b, 2000, [v]]]);
    if (again) restart(x);
    assert.equal(one.redo().skippedCount, 0);
    assert.equal(item(c, u), undefined);
    assert.deepEqual([count(c, a, b), held(c, a)[0].units.map((i) => i.id).sort()], [5000, [u, v].sort()]);
    two.undo();
    one.undo();
    assert.deepEqual(state(c), start, 'ikisi de geri alininca baslangic');
    two.redo();
    one.redo();
    assert.equal(count(c, a, b), 5000);
  }
});

// Guney'in bt birligi n esir verir; uygulanmamis rapor, esiri alan taraf a
function report({ c, a }, at, bt, n) {
  const r = battle(c, [at], [bt], { [bt]: { captured: n } }, { winner: 'A', apply: false });
  c.s.battles = c.s.battles.map((q) => (q.id === r.id ? { ...q, sides: q.sides.map((k) => (k.key === 'B' ? { ...k, captor: a } : k)) } : q));
  return r.id;
}

test('B1: catismanin sonucu ile teslim alma ayni defterde: her biri yalniz kendi payini geri alir', () => {
  const x = scene([3000]);
  const { c, a, b, units: [u] } = x;
  const [one, two] = x.desks;
  const at = unit(c, a, 5000, [36, 39]);
  const bt = unit(c, b, 5000, [36.1, 39]);
  const id = report(x, at, bt, 700);
  one.act('unit:surrender', { id: u, to: a });
  two.act('battle:apply', { id });
  const got = count(c, a, b) - 3000;
  assert.ok(got > 0);
  assert.equal(one.undo().skippedCount, 0);
  assert.deepEqual([item(c, u).forces[0].count, count(c, a, b)], [3000, got]);
  one.redo();
  assert.equal(count(c, a, b), 3000 + got);
  one.undo();
  // sonuc, defter arada degismis olsa da (teslim geri alindi, yeniden alindi) kendi payiyla geri alinir ve yinelenir
  assert.equal(two.undo().skippedCount, 0);
  assert.deepEqual([item(c, bt).forces[0].count, held(c, a).length, c.s.battles.find((q) => q.id === id).applied], [5000, 0, false]);
  one.act('unit:surrender', { id: u, to: a });
  assert.equal(two.redo().skippedCount, 0);
  assert.deepEqual([item(c, bt).forces[0].count, count(c, a, b), held(c, a)[0].units.map((i) => i.id)], [4300, 3000 + got, [u]]);
  two.undo();
  assert.equal(count(c, a, b), 3000);
  two.redo();
  assert.deepEqual([item(c, bt).forces[0].count, count(c, a, b)], [4300, 3000 + got]);
  // esirler baska birlige birakildiysa ya da kalan yetmiyorsa sonuc bolunmez
  c.act('faction:prisoners', { id: a, factionId: b, count: got - 1 });
  let was = state(c);
  assert.equal(two.undo().applied, 0);
  assert.deepEqual(state(c), was);
  const y = scene([3000]);
  const [p, q] = [unit(y.c, y.a, 5000, [36, 39]), unit(y.c, y.b, 5000, [36.1, 39])];
  y.desks[1].act('battle:apply', { id: report(y, p, q, 700) });
  y.desks[0].act('unit:surrender', { id: y.units[0], to: y.a });
  y.c.act('faction:update', { id: y.a, patch: { name: 'Kuzey 2' } });
  // v49: tarafin arada degisen adi engel degil, yerinde kalir
  assert.equal(y.desks[1].undo().skippedCount, 0);
  assert.deepEqual([y.c.s.factions.find((f) => f.id === y.a).name, item(y.c, q).forces[0].count, count(y.c, y.a, y.b)], ['Kuzey 2', 5000, 3000]);
});

test('B1: esir arada birakildiysa, takas edildiyse ya da kalan yetmiyorsa ret surer, hicbir sey degismez', () => {
  const cases = [
    ['birligi haritaya dondu', (x, [u]) => x.desks[1].act('faction:prisoners', { id: x.a, factionId: x.b, count: 2000, to: u })],
    ['hepsi birakildi', (x) => x.desks[1].act('faction:prisoners', { id: x.a, factionId: x.b, count: 0 })],
    ['cogu takas edildi', (x) => x.desks[1].act('faction:prisoners', { id: x.a, factionId: x.b, count: 2999 })],
    ['kalan sayi oteki birligi defterden dusurecekti', (x) => x.desks[1].act('faction:prisoners', { id: x.a, factionId: x.b, count: 3000 })],
  ];
  for (const [name, fn] of cases) {
    const x = scene();
    const { c, a, units } = x;
    x.desks[0].act('unit:surrender', { id: units[0], to: a });
    x.desks[1].act('unit:surrender', { id: units[1], to: a });
    fn(x, units);
    const was = state(c);
    const r = x.desks[0].undo();
    assert.equal(r.applied, 0, name);
    assert.ok(r.skipped.length && r.skipped.every((k) => k.why === 'changed'), name);
    assert.deepEqual(state(c), was, name);
  }
});

test('B1: serbest birakma da kendi payiyla: sayi, birligin donusu ve ayni birlige iki katilma', () => {
  const x = scene([3000, 2000]);
  const { c, a, b, units: [u, v] } = x;
  const [one, two] = x.desks;
  for (const id of [u, v]) c.act('unit:surrender', { id, to: a });
  const home = unit(c, b, 500, [38, 39], { title: 'Ev' });
  c.act('faction:prisoners', { id: a, factionId: b, count: 6000 }); // catismadan gelen 1.000
  const start = state(c);
  const free = (d, n, to) => d.act('faction:prisoners', { id: a, factionId: b, count: count(c, a, b) - n, ...(to ? { to } : {}) });
  free(one, 3000, u);
  free(two, 2000, v);
  assert.equal(one.undo().skippedCount, 0);
  assert.deepEqual([!!item(c, u), !!item(c, v), count(c, a, b), held(c, a)[0].units.map((i) => i.id)], [false, true, 4000, [u]]);
  one.redo();
  one.undo();
  two.undo();
  assert.deepEqual(held(c, a)[0].units.map((i) => i.id).sort(), [u, v].sort());
  // ayni birlige iki masa: ilki yalniz kendi 300'unu geri alir
  free(one, 300, home);
  free(two, 200, home);
  assert.equal(one.undo().skippedCount, 0);
  assert.deepEqual([item(c, home).recovering.map((r) => r.count), count(c, a, b)], [[200], 5800]);
  one.redo();
  assert.deepEqual([item(c, home).recovering.map((r) => r.count), count(c, a, b)], [[500], 5500]);
  one.undo();
  two.undo();
  // yalniz sayi: biri 100, oteki 50 birakti
  free(one, 100);
  free(two, 50);
  one.undo();
  assert.equal(count(c, a, b), 5950);
  two.undo();
  const sorted = ([items, factions]) => [items, factions.map((f) => (f.held ? { ...f, held: f.held.map((h) => ({ ...h, units: byId(h.units || []) })) } : f))];
  assert.deepEqual(sorted(state(c)), sorted(start));
});

test('B1: tarafin adi arada degistiyse esir payi yine doner, yeni ad kalir', () => {
  const x = scene();
  const { c, a, units: [u] } = x;
  x.desks[0].act('unit:surrender', { id: u, to: a });
  c.act('faction:update', { id: a, patch: { name: 'Kuzey Ordusu' } });
  assert.equal(x.desks[0].undo().skippedCount, 0);
  assert.equal(c.s.factions.find((f) => f.id === a).name, 'Kuzey Ordusu');
  assert.equal(held(c, a).length, 0);
});

test('B1: eski surumun geri al dosyasi (defterin butunu oncesi ve sonrasiyla) okunur ve ayni kuralla islenir', () => {
  const x = scene();
  const { c, a, b, units: [u, v] } = x;
  const [one, two] = x.desks;
  one.act('unit:surrender', { id: u, to: a });
  // dosyanin bicimi v47'den beri ayni: pay yazilmaz, okurken iki halin farkindan bulunur
  const doc = JSON.parse(x.history.dump(c.s).text);
  const [step] = doc.queues[0].undo;
  assert.deepEqual(Object.keys(step.ents.find((e) => e.coll === 'factions')).sort(), ['after', 'before', 'coll', 'id', 'index']);
  two.act('unit:surrender', { id: v, to: a });
  c.s = upgradeSession(copy(c.s), () => {});
  x.history = createHistory({ load: () => doc });
  assert.equal(one.undo().skippedCount, 0);
  assert.deepEqual([item(c, u).forces[0].count, count(c, a, b)], [3000, 2000]);
});

const SEEDS = Number(process.env.TOHUM) || 40;
// Rastgele sira: iki masa teslim alir, birakir (yerine, baska birlige, yalniz sayi), geri alir, yineler; arada ucuncu bir el birligi yeniden
// kusatir. Her geri alma toplami tam kendi payi kadar oynatir ya da hicbir seyi degistirmez
test('B1: rastgele sirada mevcut + esir korunur, sayi eksiye inmez, birlik cogalmaz', () => {
  const rng = (seed) => () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const seen = { undo: 0, redo: 0, refused: 0, shared: 0, battles: 0 };
  for (let seed = 1; seed <= SEEDS; seed++) {
    const r = rng(seed * 7919);
    const one = (l) => l[Math.floor(r() * l.length)];
    const x = scene([3000, 2000, 1200, 700, 90]);
    const { c, a, b, d } = x;
    const free = unit(c, b, 400, [39, 39], { title: 'Serbest' });
    const [at, bt] = [unit(c, a, 5000, [36, 39]), unit(c, b, 4000, [36.1, 39])];
    const total = () => {
      const types = unitTypesOf(c.s);
      return c.s.items.reduce((n, it) => n + peopleOf(it, types), 0) + c.s.factions.reduce((n, f) => n + (f.held || []).reduce((m, h) => m + h.count, 0), 0);
    };
    const stacks = x.desks.map(() => ({ undo: [], redo: [] })); // her adimin toplama etkisi (yalniz sayi birakmada eksi)
    for (let i = 0; i < 60; i++) {
      const k = r() < 0.5 ? 0 : 1;
      const [me, st] = [x.desks[k], stacks[k]];
      const was = total();
      const roll = r();
      if (r() < 0.03) restart(x); // sunucu yeniden acilir
      const raw = state(c);
      const tag = `tohum ${seed} adim ${i}`;
      if (roll < 0.5) {
        const dir = roll < 0.3 ? 'undo' : 'redo';
        const step = st[dir].pop();
        const h = me[dir]();
        assert.equal(!!h.empty, step === undefined, tag);
        if (step === undefined) continue;
        if (h.applied) {
          st[dir === 'undo' ? 'redo' : 'undo'].push(step);
          assert.equal(total() - was, dir === 'undo' ? 0 - step : step, `${tag}: ${dir} yalniz kendi payi`);
          seen[dir]++;
        } else { assert.deepEqual(state(c), raw, `${tag}: ret hicbir seyi degistirmez`); seen.refused++; }
      } else {
        let res = null;
        try {
          const holder = one([a, a, d]);
          if (roll < 0.75) res = me.act('unit:surrender', { id: one(x.units), to: holder });
          else if (roll < 0.95 && count(c, holder, b)) {
            const row = held(c, holder).find((h) => h.factionId === b);
            const saved = one([...(row.units || []), null]);
            const n = saved && r() < 0.5 ? peopleOf(saved, unitTypesOf(c.s)) : 1 + Math.floor(r() * Math.min(row.count, 900));
            const to = one([saved ? saved.id : free, saved ? saved.id : free, free, undefined]);
            if (n <= row.count) res = me.act('faction:prisoners', { id: holder, factionId: b, count: row.count - n, ...(to ? { to } : {}) });
          } else if (roll > 0.975) {
            res = me.act('battle:apply', { id: report(x, at, bt, 1 + Math.floor(r() * 300)) });
            seen.battles++;
          } else { // birlik yeniden kusatilir
            const id = one(x.units);
            c.s.items = c.s.items.map((it) => (it.id === id ? { ...it, cutOff: true, siege: { days: 200, through: '2026-05-10' } } : it));
          }
        } catch (e) { assert.equal(typeof e.messageEn, 'string', `${tag}: ${e.stack}`); }
        if (res && res.queued) { st.undo.push(total() - was); st.redo = []; if (st.undo.length > 100) st.undo.shift(); } else assert.equal(total(), was, tag);
        if (res && res.log && res.log.action !== 'faction:prisoners') assert.equal(total(), was, tag);
      }
      const onMap = c.s.items.map((it) => it.id);
      const saved = c.s.factions.flatMap((f) => (f.held || []).flatMap((h) => (h.units || []).map((u) => u.id)));
      assert.equal(new Set([...onMap, ...saved]).size, onMap.length + saved.length, `${tag}: birlik iki yerde`);
      for (const f of c.s.factions) for (const h of f.held || []) assert.ok(Number.isInteger(h.count) && h.count > 0, tag);
      if (held(c, a).some((h) => (h.units || []).length > 1)) seen.shared++;
    }
  }
  if (process.env.TOHUM) console.log(seen);
  assert.ok(seen.undo > 200 && seen.redo > 50 && seen.refused > 5 && seen.shared > 100 && seen.battles > 10, JSON.stringify(seen));
});
