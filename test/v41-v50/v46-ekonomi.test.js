// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v46 1 (K4), K8 ve Y2: paranin sonucu. Alinan borc o gunun gercek
// acigini asmaz; kasasi bos gercek ulkede acik, takviye ve afet borca girer; bos derece ekranda bos, motorda yalniz degisim icin Orta; olaysiz
// ulke kendiliginden zenginlesmez. Butun rakamlar komitenin kurgusudur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays, addM, army, country, facility, legacy, scene, shake, unit, write } from '../yardimcilar/v41-ortak.js';
import { createHistory, captureHistory } from '../../server/undo.js';
import { buildFullState, captureState } from '../../server/realtime.js';
import { applyOp, makeProfile } from '../../server/ops.js';
import { loadCountryNames } from '../../server/country-names.js';
import { filterStateFor } from '../../shared/visibility.js';
import { PUBLIC_VIEWER } from '../../shared/public-viewer.js';
import { LEVEL_KEYS, normalizeGov } from '../../shared/gov.js';
import { FILL_CASH } from '../../shared/gov-real.js';
import { openGate, upOpen, whySum, whyValue } from '../../shared/econ-link.js';
import { worldInputs } from '../../shared/world-inputs.js';
import { reinforcePlans } from '../../shared/reinforce.js';
import { previewCrises } from '../../shared/crises-plan.js';

loadCountryNames();
const D = '2026-01-01';
const copy = (x) => JSON.parse(JSON.stringify(x));
const near = (a, b, e = 1e-9, note = '') => assert.ok(Math.abs(a - b) <= Math.abs(b) * e + 1, `${note} ${a} ~ ${b}`);
const setup = (ids, extra = {}) => { const c = scene(D); c.act('gov:setup', { list: ids.map((id) => ({ id, kind: 'real', ...extra })) }); return c; };
const daily = (c, to) => { for (let d = c.s.settings.gameDate; d < to;) { d = addDays(d, 1); c.setDate(d); } };
const share = (c, id) => { const v = c.view(id); return (v.money.monthly * 1200) / v.card.econ.gdp; };
// Masanin islemleri gercek gecmisle
function desk(c) {
  const history = createHistory();
  let clock = 1e6;
  return (kind, payload = {}) => {
    const before = captureHistory(c.s, captureState(c.s));
    const op = { kind, ...payload };
    const res = applyOp(c.s, c.admin, op, kind.startsWith('history:') ? { history: history.forTab(c.s, c.admin, 'sekme_masa1_0000001') } : {});
    history.record(c.s, { profile: c.admin, tab: 'sekme_masa1_0000001', op, res, before, now: (clock += 5000) });
    return res;
  };
}
const eyes = (c, viewer) => filterStateFor(buildFullState(c.s), viewer).govs;
const clean = (g) => { const { updatedAt: _u, ...x } = copy(g); return x; }; // eslint-disable-line no-unused-vars

// ---------------------------------------------------------------- K4

test('K4: kasasi bos ulkede ordunun gideri borcu buyutur, kasa bos kalir; gun gun, ay ay ve tek atlayis ayni', () => {
  const make = () => { const c = setup(['TUR', 'POL', 'NOR']); for (const id of ['TUR', 'POL']) unit(c, army(c, id), Math.round(c.s.govs[id].econ.population * 0.01), id === 'TUR' ? [35, 39] : [20, 52]); return c; };
  const calm = setup(['TUR', 'POL']);
  const [one, months, days] = [make(), make(), make()];
  const net = one.view('TUR').money.monthly;
  assert.ok(net < 0);
  for (const c of [one, calm]) c.setDate(addM(D, 6));
  for (let m = 1; m <= 6; m++) months.setDate(addM(D, m));
  daily(days, addM(D, 6));
  for (const c of [months, days]) {
    near(c.s.govs.TUR.econ.debt, one.s.govs.TUR.econ.debt, 1e-8, 'TUR borc');
    near(c.s.govs.POL.model.raised, one.s.govs.POL.model.raised, 1e-8, 'POL alinan borc');
  }
  for (const id of ['TUR', 'POL', 'NOR']) assert.equal(one.s.govs[id].econ.budget, undefined, id);
  assert.ok(one.s.govs.TUR.econ.debt - calm.s.govs.TUR.econ.debt > -net * 6 * 0.95, 'alti aylik gider borcta');
  // fazla veren ulkede borc dogmaz
  assert.ok(one.view('NOR').money.monthly > 0);
  assert.equal(one.s.govs.NOR.model.raised, undefined);
  // ic borcu bilinmeyen ulke: "başından beri alınan borç", ic borc alani bos; borc orani onu sayar
  assert.equal(one.s.govs.POL.econ.debt, undefined);
  const { calc } = one.view('POL');
  assert.equal(calc.sinceStart, one.s.govs.POL.model.raised);
  assert.ok(calc.debtRatio > 2 && calc.debtRatio < 10, `${calc.debtRatio}`);
  assert.equal(one.view('TUR').calc.sinceStart, undefined);
});

test('K4: alinan borc acilistaki payi ve o gunun gercek acigini asmaz; fazla veren ay borclanmaz', () => {
  const c = setup(['TUR', 'USA', 'POL', 'IND', 'CHN'], { fill: FILL_CASH });
  for (let m = 0; m <= 36; m++) {
    for (const id of Object.keys(c.s.govs)) {
      const { money: { monthly, parts } } = c.view(id);
      const fin = parts.fin || 0;
      const need = fin - monthly;
      assert.ok(fin <= Math.max(0, need) * (1 + 1e-9) + 1, `${id} ${m}. ay: ${fin} / ${need}`);
      assert.ok(fin * 12 <= c.s.govs[id].model.anc.fin * c.view(id).card.econ.gdp * (1 + 1e-9) + 1 || !fin, id);
    }
    c.skip(1);
  }
});

test('K4: kasasi bos ulkede takviye ve afet borca yazilir, pencere tutari soyler, geri alinir; acilmamis eski kartta bedelsiz', () => {
  const c = setup(['TUR']);
  const id = unit(c, army(c, 'TUR'), 50000);
  const act = desk(c);
  const was = clean(c.s.govs.TUR);
  const total = () => c.view('TUR').calc.totalDebt;
  const before = total();
  const [p] = reinforcePlans(c.s, [id]).p50.payers;
  assert.ok(p.blank && p.cost > 0);
  assert.equal(p.after, p.before);
  act('unit:reinforce', { ids: [id], size: 'p50' });
  near(total() - before, p.cost, 1e-9);
  assert.equal(c.s.govs.TUR.econ.budget, undefined);
  assert.equal(c.s.govs.TUR.ledger, undefined);
  act('history:undo');
  assert.deepEqual(clean(c.s.govs.TUR), was);
  const start = [{ kind: 'disaster', size: 2, targets: ['TUR'] }];
  const row = previewCrises(c.s, start).rows.find((x) => x.id === 'TUR');
  assert.ok(row.debt > 0 && row.cash === undefined);
  act('gov:crisis', { start });
  near(total() - before, row.debt, 1e-9);
  act('history:undo');
  assert.deepEqual(clean(c.s.govs.TUR), was);
  // eski kart
  legacy(c);
  assert.equal(reinforcePlans(c.s, [id]).p50.payers[0].cost, 0);
  c.act('gov:crisis', { start });
  assert.equal(c.view('TUR').calc.totalDebt, before);
});

// ---------------------------------------------------------------- K8

const PORT = { income: 0, upkeep: 0, effects: [{ section: 'welfare', key: 'portAccess', amount: -2 }] };
test('K8: bos derece ekranda bos kalir, tesis ve olay yine ihracati, buyumeyi ve istikrari oynatir: Orta yazilmis ulke kadar', () => {
  const blank = setup(['ITA', 'TUR']);
  const full = setup(['ITA', 'TUR']);
  army(blank, 'TUR'); army(full, 'TUR'); // katman
  const open = ['portAccess', 'mining', 'manufacturing', 'agriculture', 'socialServices', 'education', 'workingConditions', 'landTransport', 'rail', 'energyProduction', 'water', 'drugTrafficking', 'humanTrafficking', 'forcedLabour', 'borderSecurity'];
  const closed = ['epidemicRisk', 'quarantine', 'housing', 'fireRisk', 'famineRisk', 'childLabour'];
  for (const [sec, keys] of [['welfare', open], ['health', closed]]) for (const k of keys) {
    assert.equal((blank.s.govs.ITA[sec] || {})[k], undefined, `${k} resmi degeri yok`);
    full.act('gov:update', { id: 'ITA', set: { [`${sec}.${k}`]: 'moderate' } });
  }
  const read = (c) => { const { econ } = c.view('ITA').card; return [econ.gdpGrowth, econ.exports, econ.imports, econ.inflation]; };
  const start = read(blank);
  assert.deepEqual(read(full), start, 'bos derece tek basina hicbir sayiyi oynatmaz');
  for (const c of [blank, full]) facility(c, 'port', 'ITA', [9, 44.3], PORT);
  assert.deepEqual(read(blank), read(full));
  assert.ok(read(blank)[1] < start[1] * 0.93 && read(blank)[2] < start[2] * 0.9 && read(blank)[0] < start[0]);
  for (const c of [blank, full]) c.act('gov:crisis', { start: [{ kind: 'epidemic', size: 3, targets: ['ITA'] }] });
  const low = (c) => Math.min(...Array.from({ length: 8 }, () => { c.skip(1); return LEVEL_KEYS.indexOf(c.view('ITA').card.welfare.stability); }));
  const st = LEVEL_KEYS.indexOf(blank.s.govs.ITA.welfare.stability);
  assert.ok(low(blank) < st, 'agir salgin istikrari dusurur');
  low(full);
  assert.deepEqual(blank.s.govs.ITA.model.off, full.s.govs.ITA.model.off);
  near(read(blank)[1], read(full)[1], 1e-6);
  // ekran: hicbir izleyicide bos derece dolmaz; "Neden?" satiri suruculerinin bos oldugunu tasir
  const v = blank.view('ITA');
  for (const k of open) assert.equal(v.card.welfare[k], undefined, k);
  for (const k of closed) assert.equal(v.card.health[k], undefined, k);
  assert.deepEqual(Object.keys(v.eq).filter((k) => open.includes(k.split('.')[1]) || closed.includes(k.split('.')[1])), []);
  assert.ok(v.why['econ.exports'].links.some((l) => l.id === 'B28' && l.blank));
  assert.ok(!full.view('ITA').why['econ.exports'].links.some((l) => l.blank));
  for (const [k, r] of Object.entries(v.why)) if (typeof r.value === 'number') assert.ok(Math.abs(whySum(r) - whyValue(r)) < 1e-6 * Math.max(1, Math.abs(r.value)), k);
  const seen = eyes(blank, PUBLIC_VIEWER).ITA;
  assert.equal(seen.welfare.portAccess, undefined);
  assert.equal(seen.econ.gdpGrowth, v.card.econ.gdpGrowth);
});

test('K8: istikrari bos ulkede gidis cizgisi ve pencere istikrar uydurmaz', () => {
  const c = country('middle');
  c.act('gov:update', { id: 'TUR', set: { 'welfare.stability': null } });
  c.skip(3);
  assert.equal(c.view().card.welfare.stability, undefined);
  assert.ok(c.s.govs.TUR.track.length >= 3);
  assert.ok(c.s.govs.TUR.track.slice(1).every((r) => r.startsWith(',')), JSON.stringify(c.s.govs.TUR.track));
});

test('K8: gizli bolumdeki bos derece oteki izleyicinin sayilarini oynatmaz', () => {
  const c = setup(['ITA']);
  army(c, 'ITA');
  const base = eyes(c, PUBLIC_VIEWER).ITA.econ;
  c.act('gov:update', { id: 'ITA', patch: { secret: ['welfare'] } });
  facility(c, 'port', 'ITA', [9, 44.3], PORT);
  const now = eyes(c, PUBLIC_VIEWER).ITA.econ;
  assert.deepEqual([now.gdpGrowth, now.exports, now.imports], [base.gdpGrowth, base.exports, base.imports]);
  assert.ok(c.view('ITA').card.econ.exports < base.exports);
});

test('K8: bos derece ilk kez dolunca yazildigi gibi gorunur ve baska hicbir sayi sicramaz; silinince o an denge; geri alinir; yeni denge ayni ekrani birakir', () => {
  const c = setup(['ITA']);
  army(c, 'ITA');
  facility(c, 'port', 'ITA', [9, 44.3], PORT);
  const act = desk(c);
  const econ = () => { const v = c.view('ITA'); return { ...v.card.econ, net: v.money.monthly }; };
  const same = (a, b, note) => { for (const k of Object.keys(a)) if (typeof a[k] === 'number') near(b[k], a[k], 1e-6, `${note} ${k}`); };
  const [was, card] = [econ(), clean(c.s.govs.ITA)];
  act('gov:update', { id: 'ITA', set: { 'welfare.portAccess': 'high', 'welfare.mining': 'low' } });
  const v = c.view('ITA').card.welfare;
  assert.deepEqual([v.portAccess, v.mining], ['low', 'low'], 'yuksek, limanin iki basamak kaybiyla dusuk');
  same(was, econ(), 'dolunca');
  act('history:undo');
  assert.deepEqual(clean(c.s.govs.ITA), card);
  same(was, econ(), 'geri alinca');
  act('history:redo');
  same(was, econ(), 'yineleyince');
  act('gov:update', { id: 'ITA', set: { 'welfare.mining': null } });
  same(was, econ(), 'silince');
  act('history:undo');
  act('history:undo');
  act('gov:model', { id: 'ITA', action: 'rebase' });
  same(was, econ(), 'yeni denge');
  assert.equal(c.s.govs.ITA.welfare.portAccess, undefined);
});

test('K8: eski kart acilirken bos dereceleri tesis, isgal ve suren olaylariyla denge sayar: o gun hicbir sayi oynamaz', () => {
  for (const extra of [{}, { fill: FILL_CASH }]) {
    const c = setup(['ITA', 'TUR', 'SYR'], extra);
    army(c, 'ITA');
    for (const [id, at] of [['ITA', [9, 44.3]], ['TUR', [35, 39]], ['SYR', [38, 35]]]) facility(c, 'port', id, at, PORT);
    for (const id of ['ITA', 'TUR', 'SYR']) legacy(c, id);
    c.act('gov:crisis', { start: [{ kind: 'epidemic', size: 3, targets: [] }, { kind: 'route', size: 2, targets: ['TUR'] }] });
    shake(c, 'crisis', 45, 'SYR');
    write(c, 'ITA', (g) => ({ ...g, model: { ...g.model, off: { 'health.famineRisk': 1 }, anc: { ...g.model.anc, lv: { ...g.model.anc.lv, 'welfare.mining': 5 } } } })); // dolu iken kaymis, sonra silinmis derece
    for (const id of ['ITA', 'TUR', 'SYR']) {
      const before = c.view(id);
      const g = { ...c.s.govs[id], id };
      write(c, id, () => ({ ...g, model: openGate(g, worldInputs(c.s).of(id)) }));
      assert.ok(upOpen(c.s.govs[id].model));
      const after = c.view(id);
      for (const k of ['card', 'calc', 'bands']) {
        const [a, b] = [copy(before[k]), copy(after[k])];
        for (const x of [a, b]) { delete x.model; delete x.updatedAt; }
        const walk = (p, q, path) => { if (typeof p === 'number') near(q, p, 1e-9, `${id} ${path}`); else if (p && typeof p === 'object') { assert.deepEqual(Object.keys(q), Object.keys(p), path); for (const n of Object.keys(p)) walk(p[n], q[n], `${path}.${n}`); } else assert.equal(q, p, path); };
        walk(a, b, k);
      }
      assert.equal(JSON.stringify(normalizeGov(c.s.govs[id], id)), JSON.stringify(c.s.govs[id]));
    }
    assert.equal((c.s.govs.ITA.model.off || {})['health.famineRisk'], undefined);
  }
});

// ---------------------------------------------------------------- Y2

test('Y2: olaysiz 36 ayda butce kendiliginden duzelmez: gercek ulke ve hazir tipler; kuculen ulkede de acilmaz', () => {
  const ids = ['POL', 'IND', 'IDN', 'ETH', 'USA', 'CHN', 'LBN'];
  const c = setup(ids, { fill: FILL_CASH });
  assert.ok(c.s.govs.IND.model.anc.tr > 0 && c.s.govs.LBN.model.anc.tr < 0);
  const a = ids.map((id) => share(c, id));
  c.skip(36);
  ids.forEach((id, i) => assert.ok(Math.abs(share(c, id) - a[i]) < 0.5, `${id} ${a[i]} > ${share(c, id)}`));
  const m = country('middle');
  const was = share(m, 'TUR');
  m.skip(36);
  assert.ok(share(m, 'TUR') - was < 1.6, `hazir tip ${was} > ${share(m, 'TUR')}`); // kalani: borcun enflasyonda erimesi
});

test('Y2: acilmamis kart v43 kuralinda kalir; eski kart acilinca gider buyumeyi izlemeye baslar', () => {
  const c = setup(['IND'], { fill: FILL_CASH });
  const { tr } = c.s.govs.IND.model.anc;
  legacy(c, 'IND');
  write(c, 'IND', (g) => { const { tr: _t, ...anc } = g.model.anc; return { ...g, model: { ...g.model, anc } }; }); // eslint-disable-line no-unused-vars
  c.act('gov:setup', { list: [{ id: 'IND', kind: 'real', refresh: true }] });
  assert.equal(c.s.govs.IND.model.anc.tr, undefined);
  c.setDate(addDays(D, 1));
  assert.equal(c.s.govs.IND.model.anc.tr, tr);
});

test('K4: kurulumda yalniz kasa ve butce dolar, sahte sayi "oyun degeri" yazar; baska masa ve delege ayni', () => {
  const c = setup(['TUR', 'JPN'], { fill: FILL_CASH });
  const g = c.s.govs;
  assert.deepEqual(g.TUR.real.fill, ['econ.budget']);
  assert.deepEqual([...g.JPN.real.fill].sort(), [...FILL_CASH].sort());
  for (const k of ['minWage', 'debtLimit', 'foreignOwnership']) assert.equal(g.TUR.econ[k], undefined);
  const d = makeProfile({ username: 'd', displayName: 'D', role: 'delegate', passHash: c.admin.passHash });
  c.s.profiles = [...c.s.profiles, d];
  c.act('gov:update', { id: 'TUR', patch: { delegation: { profiles: [d.id], groups: [] } } });
  const seen = eyes(c, d);
  assert.equal(seen.TUR.econ.budget, g.TUR.econ.budget);
  assert.ok(Number.isFinite(seen.TUR.money.monthly));
  assert.equal(seen.JPN.money, undefined, 'baska ulkenin aylik parasi gitmez');
});
