// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v41 bolum 2: battle:apply, uzaktan vurus ve cephe savasinin
// ulkelere etkisi; onizleme; kapatma; geri al; gizlilik.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { army, battle, delegate, preview, realCivil, track, unit, war } from '../yardimcilar/v41-s-ortak.js';
import { applyOp } from '../../server/ops.js';
import { read } from '../yardimcilar/v41-ortak.js';
import { countryAt } from '../../server/country-at.js';
import { impactRows } from '../../shared/war-impact.js';
import { warFatigue } from '../../shared/shocks.js';
import { crewLoss } from '../../shared/crew.js';
import { filterStateFor } from '../../shared/visibility.js';
import { simulateBattle } from '../../shared/combat.js';

const pop = (g) => g.econ.population;
const fatigue = (c, id = 'TUR') => warFatigue(c.s.govs[id], c.s.settings.gameDate);
const near = (a, b, e) => assert.ok(Math.abs(a - b) <= e, `${a} ~ ${b}`);

test('asker kaybi tarafin ulkesinden duser: olenler nufus ve is gucunden, yarali ve esir yalniz yorar; ikon sayisi ve ulke ayni islemde', () => {
  const { c, at, bt, gov } = war();
  const [t0, s0] = [gov(), gov('SYR')];
  const rep = battle(c, [at], [bt], { [at]: { killed: 3000, wounded: 5000, captured: 1000 }, [bt]: { killed: 200 } });
  assert.equal(pop(t0) - pop(gov()), 3000);
  assert.equal(t0.econ.laborForce - gov().econ.laborForce, 3000);
  assert.equal(pop(s0) - pop(gov('SYR')), 200);
  near(gov().shocks.war.v, (9000 / pop(t0)) * 1e5, 0.01);
  assert.equal(gov().shocks.war.at, c.s.settings.gameDate);
  assert.deepEqual(rep.impact.map((x) => [x.owner, x.dead, x.wounded, x.captured]), [['TUR', 3000, 5000, 1000], ['SYR', 200, undefined, undefined]]);
  assert.equal(c.s.items.find((x) => x.id === at).forces[0].count, 91000);
  assert.match(c.s.log.at(-1).title, /2 ülkeye işlendi/);
});

test('kazanan daha az yorulur; uygulama onizlemeyle birebir ayni; onizleme hicbir sey yazmaz', () => {
  const { c, at, bt } = war();
  const rep = battle(c, [at], [bt], { [at]: { killed: 5000 }, [bt]: { killed: 5000 } }, { winner: 'A', apply: false });
  const before = JSON.stringify(c.s);
  const p = preview(c, rep.id);
  assert.equal(JSON.stringify(c.s), before);
  assert.equal(p.off, false);
  const done = c.act('battle:apply', { id: rep.id }).data.battle;
  assert.deepEqual(done.impact, p.rows);
  assert.deepEqual(impactRows(done), p.rows);
  near(fatigue(c), 12.8, 0.5);
  near(fatigue(c, 'SYR'), 17, 0.5);
  const row = p.rows.find((x) => x.owner === 'SYR');
  assert.deepEqual(row.fatigue, [0, 17]);
  assert.ok(row.growth[1] < row.growth[0]);
  assert.equal(row.population[0] - row.population[1], 5000);
  assert.throws(() => preview(c, rep.id), /zaten uygulandı/);
});

test('30.000 asker ve 3.000 sivil: rapor istikrarin ay basinda inecegini soyler, iner', () => {
  const { c, at, bt } = war();
  const rep = battle(c, [at], [bt], { [at]: { killed: 30000 } }, { apply: false, civilians: [{ itemId: at, casualties: 3000 }] });
  const [row] = preview(c, rep.id).rows;
  assert.deepEqual([row.owner, row.dead, row.civilians, row.falls], ['TUR', 30000, 3000, true]);
  assert.equal(row.fatigue[1], 51);
  const stab = read(c).stab;
  c.act('battle:apply', { id: rep.id });
  assert.equal(read(c).stab, stab);
  c.skip(2);
  assert.ok(read(c).stab < stab);
});

test('kutu kapali (impact: false) ya da "Savaşın ülkelere etkisi" 0: kartlar bayt bayt ayni, harita yine islenir', () => {
  const { c, at, bt } = war();
  const g0 = JSON.stringify(c.s.govs);
  const rep = battle(c, [at], [bt], { [at]: { killed: 30000 } }, { impact: false });
  assert.equal(JSON.stringify(c.s.govs), g0);
  assert.equal('impact' in rep, false);
  assert.equal(c.s.items.find((x) => x.id === at).forces[0].count, 70000);
  c.act('session:balance', { patch: { economyImpact: 0 } });
  const next = battle(c, [at], [bt], { [at]: { killed: 100 } }, { apply: false });
  assert.deepEqual(preview(c, next.id), { rows: [], stray: [], bare: [], off: true });
  c.act('battle:apply', { id: next.id });
  assert.equal(JSON.stringify(c.s.govs), g0);
});

test('sivil kayip tarafa degil yerin ulkesine: yerlesim ikonun otesindeki ulkedeyse o ulkeden duser', () => {
  const { c, at, bt, gov } = war();
  const [t0, s0] = [pop(gov()), pop(gov('SYR'))];
  // ikon Turkiye'de, en yakin yerlesim sinirin guneyinde
  c.act('item:update', { id: bt, patch: { geometry: { type: 'Point', coordinates: [38, 36.95] } } });
  battle(c, [at], [bt], {}, { civilians: [{ itemId: bt, casualties: 400, name: 'Kurgu', lat: 36.5, lng: 38 }] });
  assert.equal(s0 - pop(gov('SYR')), 400);
  assert.equal(pop(gov()), t0);
  // yerlesim adi yoksa ikonun yeri
  battle(c, [at], [bt], {}, { civilians: [{ itemId: bt, casualties: 300 }] });
  assert.equal(t0 - pop(gov()), 300);
});

const BOX = (x0, y0, x1, y1) => ({ type: 'Polygon', coordinates: [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]] });
test('bugunku harita: aktarilan toprak, yeni devlet, gizli ulke; yayin bekleyen sinir yayina kadar sayilmaz', () => {
  const { c, at, bt, gov } = war();
  const at0 = [35, 39];
  assert.equal(countryAt(c.s, at0), 'TUR');
  const west = BOX(26, 36, 33, 42);
  c.act('country:update', { code: 'SYR', patch: { geometry: BOX(33, 32, 45, 42) } });
  c.act('country:update', { code: 'TUR', patch: { geometry: west } });
  assert.equal(countryAt(c.s, at0), 'SYR');
  const s0 = pop(gov('SYR'));
  battle(c, [at], [bt], {}, { civilians: [{ itemId: at, casualties: 100 }] });
  assert.equal(s0 - pop(gov('SYR')), 100);
  // taslak: Suriye'nin yeni siniri yayin bekliyor, yeni devlet ayni yerde
  const id = c.act('item:create', { item: { type: 'polygon', kind: 'state', title: 'Yeni', layerId: c.s.layers[0].id, geometry: BOX(34, 38, 36, 40) } }).data.item.id;
  c.act('country:update', { code: 'SYR', patch: { pending: { geometry: BOX(33, 32, 45, 38) } } });
  assert.equal(countryAt(c.s, at0), 'SYR');
  c.act('country:update', { code: 'SYR', patch: { geometry: BOX(33, 32, 45, 38), pending: null } });
  assert.equal(countryAt(c.s, at0), id);
  assert.equal(countryAt(c.s, [-30, 30]), '');
  assert.equal(countryAt(c.s, [NaN, 1]), '');
});

test('ic savas ve birden cok taraf: ayni ulkenin paylari toplanir, yalniz kazanan yan az yorar; ulkesiz taraf kimseden dusmez', () => {
  const { c, a, at, bt, gov } = war();
  const a2 = army(c, 'TUR', 'Isyanci');
  const other = army(c, '-', 'Milis');
  const u2 = unit(c, a2, 50000, [35.05, 39]);
  const m = unit(c, other, 50000, [35.06, 39]);
  const p0 = pop(gov());
  const rep = battle(c, [at], [u2, m], { [at]: { killed: 1000 }, [u2]: { killed: 2000 }, [m]: { killed: 700 } }, { winner: 'A', apply: false });
  assert.deepEqual(preview(c, rep.id).stray, [other]);
  c.act('battle:apply', { id: rep.id });
  assert.equal(p0 - pop(gov()), 3000);
  near(gov().shocks.war.v, ((1000 * 0.7 + 2000) / p0) * 1e5, 0.02);
  assert.equal(c.s.factions.find((f) => f.id === a).country, 'TUR');
  assert.ok(bt);
});

test('uzaktan vurus ayni yoldan: hedefin kaybi islenir, kazanan indirimi yok', () => {
  const { c, at, bt, gov } = war();
  const typeId = c.act('unitType:create', { unitType: { name: 'top', category: 'rocket_artillery' } }).data.unitType.id;
  c.act('item:update', { id: at, patch: { forces: [{ typeId, count: 50 }] } });
  const p0 = pop(gov('SYR'));
  const rep = battle(c, [at], [bt], { [bt]: { killed: 1200 } }, { strike: true, winner: 'B' });
  assert.equal(rep.mode, 'strike');
  assert.equal(p0 - pop(gov('SYR')), 1200);
  near(gov('SYR').shocks.war.v, (1200 / p0) * 1e5, 0.01);
});

test('ayni kayip tek catismada ya da 10 catismada ayni sonuc; tek Ctrl+Z hepsini geri alir', () => {
  const one = war();
  battle(one.c, [one.at], [one.bt], { [one.at]: { killed: 20000, wounded: 10000 } });
  const ten = war();
  for (let i = 0; i < 10; i++) battle(ten.c, [ten.at], [ten.bt], { [ten.at]: { killed: 2000, wounded: 1000 } });
  assert.equal(pop(one.gov()), pop(ten.gov()));
  near(fatigue(one.c), fatigue(ten.c), 0.05);
  const { c, at, bt } = war();
  const g0 = JSON.stringify(c.s.govs);
  const h = track(c);
  const rep = battle(c, [at], [bt], { [at]: { killed: 20000 } }, { apply: false });
  const done = c.act('battle:apply', { id: rep.id });
  const g1 = JSON.stringify(c.s.govs);
  assert.ok(done.changed.govs.has('TUR') && g1 !== g0);
  h.undo();
  assert.equal(JSON.stringify(c.s.govs), g0);
  assert.equal(c.s.items.find((x) => x.id === at).forces[0].count, 100000);
  assert.equal(c.s.battles[0].applied, false);
  h.redo();
  assert.equal(JSON.stringify(c.s.govs), g1);
});

test('kart yok, haritadan kalkmis ulke ya da bagli ekonomisi kapali kart: kart dogmaz; kapali kartta yalniz nufus duser', () => {
  const { c, a, at, bt, gov } = war();
  c.act('faction:update', { id: a, patch: { country: 'GRC' } });
  const g0 = JSON.stringify(c.s.govs);
  battle(c, [at], [bt], { [at]: { killed: 100 } });
  assert.equal(JSON.stringify(c.s.govs), g0);
  c.act('faction:update', { id: a, patch: { country: 'TUR' } });
  c.act('gov:model', { id: 'TUR', action: 'off' });
  const p0 = pop(gov());
  const rep = battle(c, [at], [bt], { [at]: { killed: 100, wounded: 50 } });
  assert.equal(p0 - pop(gov()), 100);
  assert.equal(gov().shocks, undefined);
  assert.deepEqual(rep.impact, [{ owner: 'TUR', dead: 100, wounded: 50, population: [p0, p0 - 100] }]);
});

test('gizlilik: delege onizleyemez ve uygulayamaz; raporun ve ulke satirlarinin hicbiri kopyasina girmez', () => {
  const { c, at, bt } = war();
  const p = delegate(c, 'ali');
  const rep = battle(c, [at], [bt], { [at]: { killed: 5000 } }, { apply: false });
  for (const kind of ['battle:impact', 'battle:apply']) assert.throws(() => applyOp(c.s, p, { kind, id: rep.id }, {}), /yalnız Kriz Masası/);
  c.act('battle:apply', { id: rep.id });
  const view = filterStateFor({ ...c.s, session: { settings: c.s.settings }, log: c.s.log }, p);
  const text = JSON.stringify(view);
  assert.ok(!/"impact"|Kuzey|Guney|"shocks"|ülkeye işlendi/.test(text), text.match(/.{40}("impact"|Kuzey|Guney|"shocks"|ülkeye işlendi).{40}/)?.[0]);
  assert.equal(view.govs.TUR.calc.warFatigue > 0, true, 'yorgunluk herkese acik (2.3)');
  assert.equal('why' in view.govs.TUR, false);
});

test('gercek motor ve gercek yerlesim kurali: sivil satiri yerlesimin konumunu tasir, satirlar raporun toplamiyla ayni', () => {
  const { c, at, bt } = war({ count: 20000 });
  const typeId = c.act('unitType:create', { unitType: { name: 'top', category: 'artillery' } }).data.unitType.id;
  for (const id of [at, bt]) c.act('item:update', { id, patch: { forces: [{ typeId, count: 200 }, ...c.s.items.find((x) => x.id === id).forces] } });
  const places = [{ name: 'Sehir', nameTr: 'Şehir', lat: 39.02, lng: 35.05, pop: 900000 }];
  const ctx = { simulate: simulateBattle, civil: realCivil(places) };
  const { data } = applyOp(c.s, c.admin, { kind: 'battle:simulate', sideA: [at], sideB: [bt], seed: 3 }, ctx);
  assert.ok(data.battle.civilians.length > 0);
  for (const x of data.battle.civilians) assert.deepEqual(x.at, [35.05, 39.02]);
  const p = preview(c, data.battle.id);
  const civ = data.battle.civilians.reduce((n, x) => n + x.casualties, 0);
  assert.equal(p.rows.find((x) => x.owner === 'TUR').civilians, civ);
  const killed = (i) => data.battle.sides[i].units.flatMap((u) => u.lines).reduce((n, l) => n + (l.killed || 0) + crewLoss(l).killed, 0); // SPEC-v46 Y1: topun murettebati da
  assert.equal(p.rows.find((x) => x.owner === 'TUR').dead, killed(0));
  assert.equal(p.rows.find((x) => x.owner === 'SYR').dead, killed(1));
});
