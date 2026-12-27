// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v44 1.3 (U14): birliksiz sehir ikonu uzaktan vurulur; yalniz
// sivil kayip ve cevredeki tesisler hesaplanir, ikon ve birlikler degismez. Gizli sehrin adi bultene girmez. Sayilar kurgudur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { army, country, facility, unit } from '../yardimcilar/v41-ortak.js';
import { track } from '../yardimcilar/v41-s-ortak.js';
import { applyOp } from '../../server/ops.js';
import { simulateBattle } from '../../shared/combat.js';
import { civilianEstimate, newsText, placeList } from '../../shared/civil.js';
import { isSettlement } from '../../shared/facility-damage.js';
import { tallyReports } from '../../shared/casualty.js';

const places = placeList(JSON.parse(fs.readFileSync(new URL('../../public/data/places.json', import.meta.url), 'utf8')));
const ANKARA = [32.85, 39.93];

function scene({ at = ANKARA, guns = 200, vis = { mode: 'public' }, ...extra } = {}) {
  const c = country('middle');
  const a = army(c, 'TUR', 'Kuzey');
  const b = army(c, 'SYR', 'Guney');
  c.act('faction:relation', { a, b, relation: 'hostile' });
  const obus = c.act('unitType:create', { unitType: { name: 'Obüs', category: 'artillery' } }).data.unitType.id;
  const gun = unit(c, a, 1, [at[0] + 0.1, at[1]], { forces: [{ typeId: obus, count: guns }] });
  const city = c.act('item:create', { item: { type: 'marker', layerId: c.s.layers[0].id, title: 'Yeni Şehir', geometry: { type: 'Point', coordinates: at },
    icon: { key: 'mm:1546' }, visibility: vis, ...extra } }).data.item.id;
  const strike = (target = city, p = {}) => applyOp(c.s, c.admin, { kind: 'battle:strike', shooters: [gun], target, salvos: 3, seed: 7, ...p },
    { simulate: simulateBattle, terrain: {}, civil: { civilianEstimate, newsText, places } }).data.battle;
  return { c, a, b, gun, city, strike, of: (id) => c.s.items.find((x) => x.id === id) };
}

test('birliksiz sehir vurulur: sivil kayip ve yakindaki tesis; birlik kaybi yok, uygulaninca sehir ayni kalir, tek geri al', () => {
  const x = scene();
  const plant = facility(x.c, 'power', 'TUR', [ANKARA[0] + 0.02, ANKARA[1]]);
  const far = facility(x.c, 'power', 'TUR', [ANKARA[0] + 1, ANKARA[1]]);
  const r = x.strike();
  assert.deepEqual(r.civilians.map((k) => [k.itemId, k.place]), [[x.city, 'Ankara']]);
  assert.ok(r.civilians[0].casualties > 20);
  assert.deepEqual(r.facilities.map((f) => f.itemId), [plant]);
  assert.ok(!r.facilities.some((f) => f.itemId === far || f.itemId === x.city));
  assert.match(r.summary.text, /Yeni Şehir hedefini uzaktan vurdu: yerleşim yeri vuruldu\./);
  assert.match(r.summary.textEn, /the settlement was hit/);
  assert.equal(r.roundsPlayed, 3, 'yerlesim satiri ates altinda bitmez');
  assert.equal(r.sides[1].units[0].lines[0].place, true, 'rapor penceresi yerlesimi tesisten bununla ayirir');
  const h = track(x.c);
  const before = JSON.stringify(x.c.s.items);
  const city = x.of(x.city);
  const done = x.c.act('battle:apply', { id: r.id });
  assert.deepEqual({ ...x.of(x.city), updatedAt: 0 }, { ...city, updatedAt: 0 });
  assert.equal(x.of(plant).status, 'damaged');
  assert.ok(x.of(x.gun).ammo < 100);
  const t = tallyReports([done.data.battle], { factions: x.c.s.factions });
  assert.deepEqual(t.rows.map((k) => [k.factionId, k.personnel, k.vehicles, k.civilians]), [[x.a, 0, 0, r.civilians[0].casualties]]);
  h.undo();
  assert.equal(JSON.stringify(x.c.s.items), before);
});

test('bilinen yerlesim yoksa ikonun adi yazilir; herkese acik degilse ad bultene girmez', () => {
  const at = [47.5, 21.5];
  assert.equal(scene({ at }).strike().civilians[0].place, 'Yeni Şehir');
  const hidden = scene({ at, vis: { mode: 'admin' } }).strike();
  assert.equal(hidden.civilians[0].place, '');
  for (const r of [hidden, scene({ vis: { mode: 'admin' }, guns: 1 }).strike(undefined, { salvos: 1 })]) {
    assert.ok(!JSON.stringify(r.news).includes('Yeni Şehir'), r.news.tr);
  }
});

test('kurallar: catismaya girmez, dost tarafa zorlamasiz vurulmaz, tesis hasari kapaliyken de vurulur; baska ikon bugunku gibi', () => {
  const x = scene();
  assert.throws(() => x.c.act('battle:simulate', { sideA: [x.gun], sideB: [x.city] }), /bir yerleşim: birliği olmadan/);
  x.c.act('session:balance', { patch: { facilityDamage: 0 } });
  assert.ok(x.strike().civilians.length);
  x.c.act('item:update', { id: x.city, patch: { factionId: x.a } });
  assert.throws(() => x.strike(), /zorlayın/);
  x.c.act('item:update', { id: x.city, patch: { factionId: null, icon: { key: 'zm:protest' } } });
  assert.throws(() => x.strike(), /tarafı yok/);
  // birlikli sehir savasan ikondur: satir yapi degildir
  const g = scene();
  g.c.act('item:update', { id: g.city, patch: { factionId: g.b, forces: [{ typeId: g.c.s.unitTypes[0].id, count: 900 }] } });
  assert.equal(g.strike().sides[1].units[0].lines[0].structure, undefined);
  assert.deepEqual(['zm:capital', 'mm:1546', 'mm:1547', 'zm:infantry', 'zm:refinery'].map((key) => isSettlement({ type: 'marker', icon: { key } })), [true, true, true, false, false]);
  assert.equal(isSettlement({ type: 'marker', icon: { key: 'zm:capital' }, economy: { kind: 'custom' } }), false);
});
