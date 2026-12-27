// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v25 6.6-6.10 (kol 4): catisma penceresinin kapsam
// hesabi (public/js/battle-scope.js; DOM'suz saf kod). Catisma soyut oyun puanidir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

const ROOT = new URL('../../', import.meta.url);
registerHooks({ resolve(s, c, n) { return s.startsWith('/shared/') ? n(new URL('.' + s, ROOT).href, c) : n(s, c); } });
const { fitSide, sideLevels, scopeItems, commandSeed, nearestKm, computeSides } = await import('../../public/js/battle-scope.js');
const { commandIndex } = await import('../../shared/command.js');

const TYPES = new Map([['inf', { id: 'inf', category: 'infantry' }], ...Array.from({ length: 60 }, (_, i) => [`t${i}`, { id: `t${i}`, category: 'tank' }])]);
const mk = (id, x, extra = {}) => ({ id, type: 'marker', factionId: 'fa', geometry: { type: 'Point', coordinates: [x, 0] }, forces: [{ typeId: 'inf', count: 10 }], ...extra });
const rows = (n) => Array.from({ length: n }, (_, i) => ({ typeId: `t${i}`, count: 1 }));
const can = (it) => !!it && !!it.factionId && (it.forces || []).length > 0;

// Agac: ordu > kol1 > (u1, u2), kol2 > (u3); ordu dogrudan u4; serbest u5
const tree = () => [
  mk('ordu', 0, { command: { level: 'army' } }),
  mk('kol1', 1, { command: { level: 'corps' }, commandId: 'ordu', forces: [] }),
  mk('kol2', 2, { command: { level: 'corps' }, commandId: 'ordu' }),
  mk('u1', 3, { commandId: 'kol1' }), mk('u2', 4, { commandId: 'kol1' }), mk('u3', 5, { commandId: 'kol2' }), mk('u4', 6, { commandId: 'ordu' }),
  mk('u5', 7), mk('bos', 8, { commandId: 'kol1', forces: [] }),
  mk('d', 20, { factionId: 'fb', command: { level: 'division' }, forces: [] }),
  mk('d1', 21, { factionId: 'fb', commandId: 'd' }), mk('d2', 30, { factionId: 'fb', commandId: 'd' }), mk('d3', 40, { factionId: 'fb' }),
];

test('6.6: sideLevels: dogrudan komutanlik, sonra bir ust, kokte biter; komutanlik tohumu kendisidir', () => {
  const index = commandIndex(tree());
  assert.deepEqual(sideLevels(index, ['u1']), [['kol1'], ['ordu']]);
  assert.deepEqual(sideLevels(index, ['u1', 'u3']), [['kol1', 'kol2'], ['ordu']]);
  assert.deepEqual(sideLevels(index, ['u1', 'u4']), [['ordu']], 'ustu de secili olan alt komutanlik ayrica yazilmaz');
  assert.deepEqual(sideLevels(index, ['kol1']), [['kol1'], ['ordu']]);
  assert.deepEqual(sideLevels(index, ['u5']), []);
  assert.deepEqual(sideLevels(index, ['u5', 'u3']), [['kol2'], ['ordu']]);
  assert.deepEqual(sideLevels(index, []), []);
  assert.deepEqual(sideLevels(index, ['yok']), []);
});

test('6.7: commandA verilince "komutanlik" kademesi odur, "bir ust" onun ustudur (ic ice komutanlik)', () => {
  const index = commandIndex(tree());
  assert.deepEqual(sideLevels(index, ['u1'], 'ordu'), [['ordu']]);
  assert.deepEqual(sideLevels(index, ['u3'], 'kol1'), [['kol1'], ['ordu']]);
});

test('6.6: scopeItems: komutanligin kendisi ve butun alti, tekrarsiz', () => {
  const index = commandIndex(tree());
  assert.deepEqual(scopeItems(index, ['ordu']).map((x) => x.id), ['ordu', 'kol1', 'u1', 'u2', 'bos', 'kol2', 'u3', 'u4']);
  assert.deepEqual(scopeItems(index, ['kol2', 'ordu']).map((x) => x.id), ['kol2', 'u3', 'ordu', 'kol1', 'u1', 'u2', 'bos', 'u4']);
  assert.deepEqual(scopeItems(index, ['yok']), []);
});

test('6.7: commandSeed: kendi birligi; yoksa en yakin savasabilen bagli birlik; hic yoksa null', () => {
  const index = commandIndex(tree());
  const at = (x) => [{ lat: 0, lng: x }];
  assert.equal(commandSeed(index, 'ordu', at(50), can).id, 'ordu');
  assert.equal(commandSeed(index, 'kol1', at(50), can).id, 'u2');
  assert.equal(commandSeed(index, 'kol1', at(0), can).id, 'u1');
  assert.equal(commandSeed(index, 'd', at(0), can).id, 'd1');
  assert.equal(commandSeed(index, 'd', [], can).id, 'd1', 'karsi yan bilinmiyorsa komutanliga en yakin');
  assert.equal(commandSeed(index, 'u1', at(0), can), null, 'komutanlik degil');
  assert.equal(commandSeed(commandIndex([mk('x', 0, { command: { level: 'army' }, forces: [] }), mk('y', 1, { commandId: 'x', forces: [] })]), 'x', at(0), can), null);
});

test('6.10: fitSide: tavan asilmiyorsa hepsi; asilirsa once tohum, sonra en yakin; sira adaylarin sirasi', () => {
  const other = [{ lat: 0, lng: 0 }];
  const few = Array.from({ length: 120 }, (_, i) => mk(`i${i}`, 120 - i));
  assert.deepEqual(fitSide(few, new Set(), other, { types: TYPES }), { ids: few.map((x) => x.id), left: 0, byItems: 0, byRows: 0 });
  const many = Array.from({ length: 130 }, (_, i) => mk(`i${i}`, (130 - i) * 0.01));
  const r = fitSide(many, new Set(['i0']), other, { types: TYPES });
  assert.equal(r.ids.length, 120);
  assert.equal(r.left, 10);
  assert.deepEqual([r.byItems, r.byRows], [10, 0]);
  assert.equal(r.ids[0], 'i0', 'en uzak ama tohum');
  assert.equal(r.ids.includes('i129'), true, 'en yakin');
  assert.deepEqual(r.ids.slice(1, 3), ['i11', 'i12'], 'sira adaylarin sirasi; en uzak on (i1..i10) disarida');
});

test('6.10: satir tavanina sigmayan ilk birlikten sonrakiler de denenir; 40 ve altinda satir sayilmaz', () => {
  const other = [{ lat: 0, lng: 0 }];
  const heavy = (id, x, n) => mk(id, x, { forces: rows(n) });
  const legacy = Array.from({ length: 40 }, (_, i) => heavy(`h${i}`, i + 1, 60)); // 2400 satir, 40 oge: tavan yok
  assert.equal(fitSide(legacy, new Set(), other, { types: TYPES }).ids.length, 40);
  const list = [...Array.from({ length: 40 }, (_, i) => heavy(`h${i}`, i + 1, 44)), heavy('buyuk', 50, 60), heavy('kucuk', 60, 40), heavy('son', 70, 1)];
  const r = fitSide(list, new Set(), other, { types: TYPES }); // 40 x 44 = 1760
  assert.deepEqual(r.ids.slice(40), ['kucuk'], '60 sigmaz, 40 sigar (1800), sonraki 1 sigmaz');
  assert.deepEqual([r.left, r.byItems, r.byRows], [2, 0, 2]);
  // tavan asilinca da ilk 40 satir tavanina bakilmadan alinir (bugun gecerli her catisma gecerli kalir)
  const big = Array.from({ length: 45 }, (_, i) => heavy(`b${i}`, i + 1, 60));
  const k = fitSide(big, new Set(), other, { types: TYPES });
  assert.deepEqual([k.ids.length, k.byRows], [40, 5]);
});

test('6.10: karsi yan bossa adaylarin sirasi', () => {
  const many = Array.from({ length: 125 }, (_, i) => mk(`i${i}`, i));
  assert.deepEqual(fitSide(many, new Set(), [], { types: TYPES }).ids, many.slice(0, 120).map((x) => x.id));
});

test('6.6: nearestKm: iki listenin en yakin uzakligi; biri bossa null', () => {
  assert.equal(nearestKm([], [{ lat: 0, lng: 0 }]), null);
  assert.ok(Math.abs(nearestKm([{ lat: 0, lng: 0 }, { lat: 0, lng: 3 }], [{ lat: 0, lng: 4 }]) - 111.19) < 0.5);
});

// ---------------------------------------------------------------- computeSides

const st = (o = {}) => ({
  seeds: { a: new Set(o.a || []), b: new Set(o.b || []) }, picked: { a: new Set(o.pa || []), b: new Set(o.pb || []) },
  removed: { a: new Set(o.ra || []), b: new Set(o.rb || []) }, commands: { a: o.ca || null, b: o.cb || null },
});
const run = (s, levels, items = tree()) => computeSides(s, levels, { index: commandIndex(items), types: TYPES, canFight: can });

test('6.6: kucuk: yalniz tohumlar; kapsam yalniz istenen yanda genisler', () => {
  const s = st({ a: ['u1'], b: ['d1'] });
  assert.deepEqual([run(s, { a: 0, b: 0 }).a.ids, run(s, { a: 0, b: 0 }).b.ids], [['u1'], ['d1']]);
  const cmd = run(s, { a: 1, b: 0 });
  assert.deepEqual([cmd.a.ids, cmd.b.ids], [['u1', 'u2'], ['d1']], 'B hicbir zaman kendiliginden genislemez');
  assert.equal(cmd.a.unable, 1, 'birimi olmayan bagli birlik sayilir');
  assert.deepEqual(run(s, { a: 2, b: 0 }).a.ids, ['u1', 'ordu', 'u2', 'kol2', 'u3', 'u4']);
  const front = run(s, { a: 1, b: 1 });
  assert.deepEqual([front.a.ids, front.b.ids], [['u1', 'u2'], ['d1', 'd2']]);
  assert.equal(front.b.unable, 0, 'birimi olmayan komutanligin kendisi birlik sayilmaz');
  assert.deepEqual(run(s, { a: 9, b: 9 }).a.ids, run(s, { a: 2, b: 1 }).a.ids, 'kokten oteye gecilmez');
});

test('6.9: cikarilan birlik kapsam degisse de girmez; elle eklenen kapsamdan bagimsiz kalir; karsi yan tekrar etmez', () => {
  const s = st({ a: ['u1'], b: ['d1'], ra: ['u2'], pa: ['u5'] });
  assert.deepEqual(run(s, { a: 0, b: 0 }).a.ids, ['u1', 'u5']);
  assert.deepEqual(run(s, { a: 2, b: 0 }).a.ids, ['u1', 'ordu', 'kol2', 'u3', 'u4', 'u5']);
  // ayni tarafin iki komutanligi karsi karsiya: karsi yanin tohumu A kapsamina girmez, B kapsami A'nin listesini almaz
  const same = st({ a: ['u1'], b: ['u3'] });
  const r = run(same, { a: 2, b: 2 });
  assert.equal(r.a.ids.includes('u3'), false);
  assert.deepEqual(r.b.ids, ['u3'], 'ordunun oteki birlikleri A\'da');
});

test('6.7: commandA kapsami: tohum baska olsa da "komutanlik" kademesi commandA', () => {
  const s = st({ a: ['u1'], b: ['d1'], ca: 'ordu' });
  assert.deepEqual(run(s, { a: 1, b: 0 }).a.ids.sort(), ['kol2', 'ordu', 'u1', 'u2', 'u3', 'u4']);
});

test('6.10: tavan asilinca kapsam kirpilir; elle eklenen kirpilmaz (tavan sorunu pencerede yazar)', () => {
  const items = [mk('hq', 0, { command: { level: 'army' }, forces: [] }), ...Array.from({ length: 130 }, (_, i) => mk(`u${i}`, i, { commandId: 'hq' })), mk('x', -1), mk('foe', 150, { factionId: 'fb' })];
  const s = st({ a: ['u0'], b: ['foe'] });
  const r = run(s, { a: 1, b: 0 }, items);
  assert.equal(r.a.ids.length, 120);
  assert.equal(r.a.left, 10);
  assert.ok(r.a.ids.includes('u129') && r.a.ids.includes('u0') && !r.a.ids.includes('u1'), 'karsi yana en yakin ve tohum');
  const more = run(st({ a: ['u0'], b: ['foe'], pa: ['u1'] }), { a: 1, b: 0 }, items);
  assert.equal(more.a.ids.length, 121, 'elle ekleme sessizce baskasini dusurmez');
  assert.equal(more.a.left, 9);
});
