// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v25 3: bolme cekirdegi (shared/units-split.js).
// Sayilar oyun puanidir. Ornekler 3.3 ve 3.4 birebir; rastgele denemelerde her tur ve her parca toplami korunur (11.1).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as US from '../../shared/units-split.js';
import { normalizeItem } from '../../shared/schema.js';

const eq = (count, extra = {}) => ({ count, mode: 'equal', pattern: '', ...extra });
const num = (count, value, extra = {}) => ({ count, mode: 'number', value, pattern: '', ...extra });
const pct = (count, value, extra = {}) => ({ count, mode: 'percent', value, pattern: '', ...extra });
const flat = (r) => r.sizes.flat();
const sum = (a) => a.reduce((x, y) => x + y, 0);
const times = (n, v) => Array(n).fill(v);

// ---------------------------------------------------------------- 3.2, 3.3 parca boylari

test('3.3: orneklerin hepsi birebir', () => {
  let r = US.planSizes(10000, { rows: [eq(10)], rest: 'main' });
  assert.deepEqual([r.sizes, r.rest, r.extra], [[times(10, 1000)], 0, 0]);
  r = US.planSizes(10000, { rows: [num(33, 300)], rest: 'main' });
  assert.deepEqual([flat(r), r.rest, r.extra], [times(33, 300), 100, 0]);
  r = US.planSizes(10000, { rows: [num(33, 300)], rest: 'extra' });
  assert.deepEqual([flat(r), r.rest, r.extra], [times(33, 300), 0, 100]);
  r = US.planSizes(10000, { rows: [num(33, 300)], rest: 'last' });
  assert.deepEqual([flat(r), r.rest, r.extra], [[...times(32, 300), 400], 0, 0]);
  r = US.planSizes(10000, { rows: [num(5, 1000), num(10, 300), num(1, 2000)], rest: 'main' });
  assert.deepEqual([r.sizes, r.rest], [[times(5, 1000), times(10, 300), [2000]], 0]);
  r = US.planSizes(10000, { rows: [pct(2, 25), num(1, 1500), eq(3)], rest: 'main' });
  assert.deepEqual([flat(r), r.rest], [[2500, 2500, 1500, 1167, 1167, 1166], 0]);
  assert.deepEqual(flat(US.planSizes(1001, { rows: [pct(4, 25)], rest: 'main' })), [251, 250, 250, 250]);
  r = US.planSizes(1000, { rows: [pct(3, 33.33)], rest: 'main' });
  assert.deepEqual([flat(r), r.rest], [[333, 333, 333], 1]);
  assert.deepEqual(flat(US.planSizes(10, { rows: [eq(3)], rest: 'main' })), [4, 3, 3]);
  assert.equal(US.planSizes(7, { rows: [eq(10)], rest: 'main' }).error.tr, 'Her parçada en az 1 birim olmalı');
  assert.deepEqual(US.planSizes(10000, { rows: [pct(2, 50), num(1, 1)], rest: 'main' }).error, {
    tr: 'Parçaların toplamı birliğin toplamını aşıyor (10001 / 10000)', en: 'The parts add up to more than the unit has (10001 / 10000)' });
});

test('3.2: yuzde 100 tam T dagitir, eksik en buyuk kalana; satirlar karisik; last ve extra', () => {
  for (const T of [1, 3, 7, 999, 1001, 10007, 599999999]) {
    const r = US.planSizes(T, { rows: [pct(1, 33.33), pct(1, 33.33), pct(1, 33.34)], rest: 'main' });
    if (r.error) { assert.ok(T < 3); continue; }
    assert.equal(sum(flat(r)), T, `${T}`);
  }
  const r = US.planSizes(100, { rows: [pct(1, 10), num(1, 5)], rest: 'last' });
  assert.deepEqual([flat(r), r.rest], [[10, 90], 0]);
  const e = US.planSizes(100, { rows: [pct(1, 10), num(1, 5)], rest: 'extra' });
  assert.deepEqual([flat(e), e.extra], [[10, 5], 85]);
  const big = US.planSizes(1003, { rows: [pct(2, 0.35), pct(1, 50.07)], rest: 'main' }); // 3,5105 3,5105 502,2021: hedef 509
  assert.deepEqual([flat(big), big.rest], [[4, 3, 502], 494]);
});

test('3.2, 3.11: gecersiz plan, cok parca, 1 altindaki parca', () => {
  const bad = (plan) => US.planSizes(100, plan).error.tr;
  for (const plan of [null, {}, { rows: [] }, { rows: 'x' }, { rows: [null] }, { rows: [eq(0)] }, { rows: [eq(1.5)] }, { rows: [eq('3')] }, { rows: [{ count: 1, mode: 'x' }] },
    { rows: [pct(1, 0)] }, { rows: [pct(1, 100.01)] }, { rows: [pct(1, 33.333)] }, { rows: [pct(1, NaN)] }, { rows: [num(1, 0)] }, { rows: [num(1, 1.5)] }, { rows: [num(1, -5)] },
    { rows: [num(1, Infinity)] }, { rows: times(21, eq(1)) }, { rows: [eq(2)], rest: 'x' }]) assert.equal(bad(plan), 'Bölme planı geçersiz', JSON.stringify(plan));
  assert.equal(US.planSizes(1000, { rows: [eq(201)] }).error.tr, 'Bir seferde en fazla 200 parça olabilir');
  assert.equal(US.planSizes(1000, { rows: [eq(200)] }).error, undefined);
  assert.equal(US.planSizes(1000, { rows: [num(200, 1)], rest: 'extra' }).error.tr, 'Bir seferde en fazla 200 parça olabilir', 'ayri parca da sayilir');
  assert.equal(US.planSizes(100, { rows: [pct(1, 0.5)] }).error.tr, 'Her parçada en az 1 birim olmalı');
  assert.equal(US.planSizes(0, { rows: [eq(1)] }).error.tr, 'Her parçada en az 1 birim olmalı');
  assert.equal(US.planSizes(100, { rows: [num(1, 1e12)] }).error.tr.startsWith('Parçaların toplamı'), true);
});

// ---------------------------------------------------------------- 3.4 iki yonlu yuvarlama

function checkMatrix(types, parts, m, tag) {
  const T = sum(types);
  assert.equal(m.length, parts.length, tag);
  parts.forEach((p, i) => assert.equal(sum(m[i]), p, `${tag} alici ${i}`));
  types.forEach((c, j) => assert.equal(sum(m.map((row) => row[j])), c, `${tag} tur ${j}`));
  m.forEach((row, i) => row.forEach((x, j) => {
    assert.ok(Number.isInteger(x) && x >= 0, `${tag} ${x}`);
    assert.ok(Math.abs(x - (parts[i] * types[j]) / T) <= 1 + 1e-6, `${tag} sapma ${i},${j}`);
  }));
}

test('3.4: ornekler birebir', () => {
  const types = [9007, 331, 44, 13, 5];
  const m = US.splitMatrix(types, times(10, 940));
  checkMatrix(types, times(10, 940), m, 'on parca');
  assert.deepEqual(US.splitMatrix([8000, 400, 50], [2817, 2817, 2816]), [[2667, 133, 17], [2667, 133, 17], [2666, 134, 16]]);
  assert.deepEqual(US.splitMatrix([90, 10, 5], [100, 5]), [[86, 10, 4], [4, 0, 1]]);
});

test('3.4, 11.1: rastgele 20.000 matris; her tur ve her alici toplami tam, goz sapmasi en cok 1', () => {
  let seed = 11;
  const rnd = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; };
  for (let k = 0; k < 20000; k++) {
    const types = Array.from({ length: 1 + rnd(8) }, () => (rnd(10) ? rnd(rnd(3) ? 60 : 9000) : 0));
    const T = sum(types);
    if (!T) continue;
    const parts = [];
    let left = T;
    while (left > 0 && parts.length < 30) { const x = Math.min(left, 1 + rnd(Math.max(2, Math.ceil(T / 4)))); parts.push(x); left -= x; }
    if (left) parts[0] += left;
    checkMatrix(types, parts, US.splitMatrix(types, parts), `#${k}`);
  }
});

test('3.4: en buyuk sayilarda tam; 200 parca x 60 tur hizli', () => {
  const types = times(60, 10000000);
  const parts = Array.from({ length: 200 }, (_, i) => 3000000 + (i % 2 ? 1 : -1));
  const t0 = performance.now();
  const m = US.splitMatrix(types, parts);
  const ms = performance.now() - t0;
  checkMatrix(types, parts, m, 'buyuk');
  assert.ok(ms < 60, `${ms} ms`);
});

// ---------------------------------------------------------------- 3.8, 3.9

test('3.8: hava grubu gemiyle orantili; kapasite asilmaz; bos dizi her gemili aliciya, gemisiz alici null', () => {
  const out = US.splitWing([{ typeId: 'j', count: 60 }, { typeId: 'h', count: 20 }, { typeId: 'z', count: 0 }], [1, 1, 0], 40);
  assert.equal(out[2], null);
  for (const w of out.slice(0, 2)) assert.equal(sum(w.map((e) => e.count)), 40);
  assert.equal(sum(out.slice(0, 2).map((w) => w.find((e) => e.typeId === 'j').count)), 60);
  for (const w of out.slice(0, 2)) assert.deepEqual(w.find((e) => e.typeId === 'z'), { typeId: 'z', count: 0 });
  assert.deepEqual(US.splitWing([], [1, 0, 2], 40), [[], null, []]);
  assert.deepEqual(US.splitWing([{ typeId: 'j', count: 0 }], [1, 1], 40), [[{ typeId: 'j', count: 0 }], [{ typeId: 'j', count: 0 }]]);
  assert.deepEqual(US.splitWing([{ typeId: 'j', count: 1 }], [1, 1], 40), [[{ typeId: 'j', count: 1 }], []], 'pay almayan gemide bos dizi');
});

test('3.9: satirlar (tur, tarih) basina en buyuk kalanla; toplam tam', () => {
  const rows = [{ typeId: 'a', count: 10, readyOn: '2026-01-01' }, { typeId: 'a', count: 3 }, { typeId: 'b', count: 1 }];
  const out = US.splitRows(rows, [1, 1, 1]);
  assert.deepEqual(out.map((r) => r.map((x) => [x.typeId, x.count, x.readyOn])), [
    [['a', 4, '2026-01-01'], ['a', 1, undefined], ['b', 1, undefined]], [['a', 3, '2026-01-01'], ['a', 1, undefined]], [['a', 3, '2026-01-01'], ['a', 1, undefined]]]);
  assert.deepEqual(US.splitRows(rows, (id) => (id === 'b' ? [0, 0, 5] : [0, 1, 0])).map((r) => r.map((x) => x.count)), [[], [10, 3], [1]]);
  assert.deepEqual(US.splitRows([], [1]), [[]]);
});

// ---------------------------------------------------------------- 3.10, 3.7 kalip

test('3.10: halkalar 6k yer; 200 parca 8 halkaya sigar; enlem kirpilir, boylam ana ikonun yaninda ve kayitli aralikta', () => {
  const at = US.ringPositions([35, 33], 200, 5);
  assert.equal(at.length, 200);
  const km = ([lng, lat]) => Math.hypot((lat - 33) * 111.32, (lng - 35) * 111.32 * Math.cos((33 * Math.PI) / 180));
  const d = at.map((p) => Math.round(km(p) / 5));
  for (let k = 1; k <= 8; k++) assert.equal(d.filter((x) => x === k).length, k < 8 ? 6 * k : 200 - 168, `halka ${k}`);
  assert.equal(new Set(at.map(String)).size, 200, 'ust uste binmez');
  for (const p of US.ringPositions([10, 84], 200, 2000)) assert.ok(Math.abs(p[1]) <= 85 && Math.abs(p[0] - 10) <= 180.000001, String(p));
  for (const c of [540, -540, 179.99, -180]) for (const p of US.ringPositions([c, 0], 30, 100)) assert.ok(Math.abs(p[0]) <= 540, String(p));
  assert.ok(US.ringPositions([179.99, 0], 6, 50).some((p) => p[0] > 180), 'tarih cizgisinde ana ikonun yaninda kalir');
  assert.deepEqual(US.ringPositions([0, 0], 0, 5), []);
});

test('3.7: kalip; {n}, {ad}, {name}; n yoksa ve parca birden coksa sona eklenir; 200 karakterde sayi kesilmez', () => {
  assert.equal(US.applyPattern('{n}. Alay ({ad})', { n: 3, name: '1. Tümen', count: 5 }), '3. Alay (1. Tümen)');
  assert.equal(US.applyPattern('{n}. Regiment ({name})', { n: 3, name: 'X', count: 5 }), '3. Regiment (X)');
  assert.equal(US.applyPattern('Tabur', { n: 2, name: 'X', count: 5 }), 'Tabur 2');
  assert.equal(US.applyPattern('Tabur', { n: 1, name: 'X', count: 1 }), 'Tabur');
  assert.equal(US.applyPattern('', { n: 2, name: 'X', count: 3 }), 'X 2');
  assert.equal(US.applyPattern(null, { n: 2, name: 'X', count: 3 }), 'X 2');
  assert.equal(US.applyPattern('{type}', { n: 1, name: 'X', type: 'Tank', count: 1 }), 'Tank');
  assert.equal(US.applyPattern('{n}', { n: 1, name: '{n}{ad}', count: 2 }), '1', 'ad icindeki kalip acilmaz');
  assert.equal(US.applyPattern('{ad} x', { n: 1, name: '{n}', count: 1 }), '{n} x');
  const long = US.applyPattern('{ad} {n}', { n: 12, name: 'a'.repeat(200), count: 20 });
  assert.equal(long.length, 200);
  assert.ok(long.endsWith(' 12'));
  assert.equal(US.applyPattern('b'.repeat(300), { n: 1, name: 'X', count: 1 }).length, 200);
  assert.ok(US.applyPattern('b'.repeat(300), { n: 7, name: 'X', count: 9 }).endsWith(' 7'));
});

// ---------------------------------------------------------------- 3.6, 3.7 splitItem

const TYPES = [
  { id: 'unt_aaaaaa', name: 'Asker', category: 'infantry' }, { id: 'unt_bbbbbb', name: 'Tank', category: 'tank' }, { id: 'unt_cccccc', name: 'Top', category: 'artillery' },
  { id: 'unt_hhhhhh', name: 'Karargah', category: 'hq' }, { id: 'unt_gggggg', name: 'Gemi', category: 'carrier', airWingMax: 40 }, { id: 'unt_jjjjjj', name: 'Jet', category: 'fighter' },
];
const [A, B, CC, HQ, SHIP, JET] = TYPES.map((x) => x.id);
const base = (extra = {}) => normalizeItem({
  id: 'i_kaynak1', type: 'marker', layerId: 'l_aaaaaa', title: '1. Tümen', factionId: 'f_aaaaaa', geometry: { type: 'Point', coordinates: [35, 33] },
  createdAt: 1000, forces: [{ typeId: A, count: 10000 }], ...extra,
});
const plan = (extra = {}) => ({ rows: [eq(10, { pattern: '{n}. Alay ({ad})' })], rest: 'main', keep: 'command', command: { level: 'division' }, spreadKm: 5, ...extra });
const cnt = (it, id) => { const r = (it.forces || []).find((x) => x.typeId === id); return r ? r.count : 0; };

test('3.6: komutanlik (varsayilan): ana ikon komutanlik olur, parcalar ona baglanir, adlar ve boylar', () => {
  const src = base({ commandId: 'i_ustkom1' });
  const copy = structuredClone(src);
  const r = US.splitItem(src, plan(), TYPES);
  assert.equal(r.error, undefined);
  assert.equal(r.parts.length, 10);
  assert.deepEqual(r.sizes, times(10, 1000));
  assert.equal(r.main.id, src.id);
  assert.deepEqual(r.main.command, { level: 'division' });
  assert.equal(r.main.commandId, 'i_ustkom1');
  assert.equal('forces' in r.main, false, 'kalan 0: satir yok');
  assert.deepEqual(r.parts.map((p) => p.title), Array.from({ length: 10 }, (_, i) => `${i + 1}. Alay (1. Tümen)`));
  for (const p of r.parts) {
    assert.equal(p.commandId, src.id);
    assert.equal('command' in p, false);
    assert.equal('id' in p, false);
    assert.deepEqual(p.forces, [{ typeId: A, count: 1000 }]);
  }
  assert.deepEqual(src, copy, 'girdi degismez');
});

test('3.6: unit, first; kalan kurallari ve ret metinleri', () => {
  const err = (item, p) => US.splitItem(item, p, TYPES).error.tr;
  assert.equal(err(base(), plan({ keep: 'unit' })), 'Ana ikonda kalan birim yok; komutanlık yapın ya da ilk parça yerini alsın');
  const u = US.splitItem(base({ commandId: 'i_ustkom1' }), plan({ keep: 'unit', rows: [num(3, 1000)] }), TYPES);
  assert.equal(cnt(u.main, A), 7000);
  assert.equal(u.main.command, undefined);
  for (const p of u.parts) assert.equal(p.commandId, 'i_ustkom1');
  assert.equal(err(base(), plan({ keep: 'first', rows: [num(3, 1000)] })), 'Kalan birim için ana ikon kalmalı');
  assert.equal(err(base(), plan({ keep: 'first', rows: [eq(1)] })), 'Bölme planı geçersiz');
  const f = US.splitItem(base({ description: 'not', commandId: 'i_ustkom1', linked: [{ kind: 'country', id: 'LB' }] }),
    plan({ keep: 'first', rows: [num(3, 1000, { pattern: '{ad} {n}' })], rest: 'last' }), TYPES);
  assert.equal(f.main, f.parts[0]);
  assert.equal(f.main.id, 'i_kaynak1');
  assert.deepEqual(f.sizes, [1000, 1000, 8000]);
  assert.deepEqual([f.main.description, f.main.linked.length, f.main.title], ['not', 1, '1. Tümen 1']);
  assert.deepEqual(f.main.geometry.coordinates, [35, 33]);
  for (const p of f.parts) assert.equal(p.commandId, 'i_ustkom1');
  assert.equal(f.parts[1].description, '');
  assert.equal('linked' in f.parts[1], false);
  assert.equal(err(base({ factionId: undefined }), plan()), 'Komutanlık için önce taraf seçin');
  assert.equal(US.splitItem(base({ factionId: undefined }), plan({ keep: 'first' }), TYPES).error, undefined);
  assert.equal(err(base(), plan({ command: undefined })), 'Bölme planı geçersiz');
  assert.equal(US.splitItem(base({ command: { level: 'corps' } }), plan({ command: undefined }), TYPES).main.command.level, 'corps', 'zaten komutanliksa seviye korunur');
  for (const bad of [{ keep: 'x' }, { spreadKm: 0.01 }, { spreadKm: 2001 }, { spreadKm: '5' }, { rows: [eq(2, { echelon: 'yok' })] }, { rows: [eq(2, { pattern: 5 })] }, { command: 'army' },
    { mainTitle: 5 }]) {
    assert.equal(err(base(), plan(bad)), 'Bölme planı geçersiz', JSON.stringify(bad));
  }
  assert.equal(err({ ...base(), type: 'label' }, plan()), 'Yalnız birliği olan bir ikon bölünebilir');
  assert.equal(err(base({ forces: [{ typeId: A, count: 0 }] }), plan()), 'Yalnız birliği olan bir ikon bölünebilir');
  assert.equal(err(null, plan()), 'Yalnız birliği olan bir ikon bölünebilir');
});

test('3.6: keepHq 10.000 asker + 1 karargah, 10 esit: 10 x 1.000; kapaliyken karargah da dagilir', () => {
  const src = base({ forces: [{ typeId: A, count: 10000 }, { typeId: HQ, count: 1 }] });
  const r = US.splitItem(src, plan({ keepHq: true }), TYPES);
  assert.deepEqual(r.sizes, times(10, 1000));
  assert.deepEqual(r.main.forces, [{ typeId: HQ, count: 1 }]);
  const off = US.splitItem(src, plan(), TYPES);
  assert.deepEqual(off.sizes, [1001, ...times(9, 1000)]);
  assert.equal(sum(off.parts.map((p) => cnt(p, HQ))), 1);
  const rep = US.splitItem(base({ forces: [{ typeId: A, count: 100 }, { typeId: HQ, count: 0 }], repairs: [{ typeId: HQ, count: 2 }] }), plan({ keepHq: true, rows: [eq(2)] }), TYPES);
  assert.deepEqual(rep.main.repairs, [{ typeId: HQ, count: 2 }], 'onarimdaki karargah da ana ikonda');
});

test('3.4: kalan ana ikon da alicidir; 0 gelen satir yazilmaz, kaynakta 0 olan satir ana ikonda (first: ilk parcada) kalir', () => {
  const src = base({ forces: [{ typeId: A, count: 90 }, { typeId: B, count: 10 }, { typeId: CC, count: 5 }, { typeId: HQ, count: 0 }] });
  const r = US.splitItem(src, plan({ rows: [num(1, 100)], keep: 'unit' }), TYPES);
  assert.deepEqual(r.parts[0].forces, [{ typeId: A, count: 86 }, { typeId: B, count: 10 }, { typeId: CC, count: 4 }]);
  assert.deepEqual(r.main.forces, [{ typeId: A, count: 4 }, { typeId: CC, count: 1 }, { typeId: HQ, count: 0 }]);
  const f = US.splitItem(src, plan({ rows: [eq(2)], keep: 'first' }), TYPES);
  assert.equal(f.parts[0].forces.some((x) => x.typeId === HQ && x.count === 0), true);
  assert.equal(f.parts[1].forces.some((x) => x.typeId === HQ), false);
  const c = US.splitItem(src, plan({ rows: [eq(2)] }), TYPES);
  assert.deepEqual(c.main.forces, [{ typeId: HQ, count: 0 }]);
});

test('3.5: byType her tur bir parca; tek tur ret; ad guvenliyse tur adi, degilse {ad} {n}; pattern {type} acik istek', () => {
  const src = base({ forces: [{ typeId: A, count: 50 }, { typeId: B, count: 0 }, { typeId: CC, count: 7 }] });
  const by = (o, extra = {}) => US.splitItem(src, plan({ byType: true, rows: undefined, ...extra }), TYPES, o);
  assert.deepEqual(by({ open: true }).parts.map((p) => [p.title, p.forces]), [['Asker', [{ typeId: A, count: 50 }]], ['Top', [{ typeId: CC, count: 7 }]]]);
  assert.deepEqual(by({ open: false }).parts.map((p) => p.title), ['1. Tümen 1', '1. Tümen 2']);
  assert.deepEqual(by({}).parts.map((p) => p.title), ['1. Tümen 1', '1. Tümen 2'], 'bilinmiyorsa guvenli taraf');
  assert.deepEqual(by({ open: false }, { pattern: '{type}' }).parts.map((p) => p.title), ['Asker', 'Top']);
  assert.deepEqual(by({ open: true }).main.forces, [{ typeId: B, count: 0 }]);
  assert.equal(by({ open: true }, { keep: 'unit' }).error.tr, 'Bölme planı geçersiz');
  assert.equal(US.splitItem(base(), plan({ byType: true }), TYPES).error.tr, 'Bölme planı geçersiz');
  const first = by({ open: true }, { keep: 'first' });
  assert.equal(first.main, first.parts[0]);
  assert.equal(first.main.title, 'Asker');
  const twin = US.splitItem(src, plan({ byType: true }), TYPES.map((x) => ({ ...x, name: 'Ayni' })), { open: true });
  assert.equal(new Set(twin.parts.map((p) => p.title)).size, 2, 'ayni adli turlerde ad iki kez cikmaz');
  const hq = US.splitItem(base({ forces: [{ typeId: A, count: 5 }, { typeId: B, count: 5 }, { typeId: HQ, count: 1 }] }), plan({ byType: true, keepHq: true }), TYPES, { open: true });
  assert.deepEqual([hq.parts.length, hq.main.forces], [2, [{ typeId: HQ, count: 1 }]]);
});

test('3.7: ayni kalibi kullanan satirlarda sayi surer, ayni ad iki kez cikmaz; titleEn yalniz kaynakta doluysa; echelon', () => {
  const r = US.splitItem(base(), plan({ rows: [num(2, 1000, { pattern: '{ad} {n}' }), num(1, 2000, { pattern: '{ad} {n}' }), num(1, 500, { pattern: 'Özel', echelon: 'battalion' }),
    num(1, 500, { pattern: 'Özel' })], rest: 'extra' }), TYPES);
  assert.deepEqual(r.parts.map((p) => p.title), ['1. Tümen 1', '1. Tümen 2', '1. Tümen 3', 'Özel 1', 'Özel 2', 'Özel 3']);
  assert.equal(new Set(r.parts.map((p) => p.title)).size, 6);
  assert.deepEqual(r.parts.map((p) => p.icon.echelon), ['none', 'none', 'none', 'battalion', 'none', 'none']);
  assert.equal(r.parts[0].titleEn, '');
  const en = US.splitItem(base({ titleEn: '1st Division' }), plan({ rows: [eq(2, { pattern: '{ad} {n}' })], mainTitle: 'Yeni ad' }), TYPES);
  assert.deepEqual(en.parts.map((p) => p.titleEn), ['1st Division 1', '1st Division 2']);
  assert.deepEqual([en.main.title, en.main.titleEn], ['Yeni ad', '']);
  const same = US.splitItem(base({ titleEn: '1st Division' }), plan({ mainTitle: '1. Tümen' }), TYPES);
  assert.deepEqual([same.main.title, same.main.titleEn], ['1. Tümen', '1st Division'], 'degismeyen ad dokunulmaz');
});

test('3.7: tahmin tohumu yalniz istihbaratla acik kaynakta; kaynagin tohumu surer', () => {
  const intel = { profiles: ['p_dusman1'], groups: [] };
  const r = US.splitItem(base({ intel, visibility: { mode: 'custom', allowedProfiles: ['p_dusman1'], allowedGroups: [] } }), plan(), TYPES);
  for (const p of r.parts) { assert.equal(p.intelSeed, 'i_kaynak1'); assert.deepEqual(p.intel, intel); }
  assert.equal('intelSeed' in r.main, false);
  const again = US.splitItem(base({ intel, intelSeed: 'i_kokoge1' }), plan(), TYPES);
  for (const p of again.parts) assert.equal(p.intelSeed, 'i_kokoge1');
  for (const p of US.splitItem(base({ intelSeed: 'i_kokoge1' }), plan(), TYPES).parts) assert.equal('intelSeed' in p, false, 'istihbarat yoksa tohum yok');
});

test('3.8: gemi ve hava grubu birlikte bolunur; asan kaynak ret', () => {
  const src = base({ forces: [{ typeId: SHIP, count: 4, embarked: [{ typeId: JET, count: 150 }] }, { typeId: A, count: 8 }] });
  const r = US.splitItem(src, plan({ rows: [eq(3)] }), TYPES);
  const ships = r.parts.map((p) => p.forces.find((x) => x.typeId === SHIP) || null);
  assert.equal(sum(ships.map((x) => (x ? x.count : 0))), 4);
  assert.equal(sum(ships.map((x) => (x ? sum(x.embarked.map((e) => e.count)) : 0))), 150);
  for (const x of ships) if (x) assert.ok(sum(x.embarked.map((e) => e.count)) <= x.count * 40);
  assert.equal(US.splitItem(base({ forces: [{ typeId: SHIP, count: 1, embarked: [{ typeId: JET, count: 41 }] }, { typeId: A, count: 8 }] }), plan({ rows: [eq(3)] }), TYPES).error.tr,
    'Hava grubu gemilerin kapasitesini aşıyor; önce hava grubunu düzeltin');
  const none = US.splitItem(base({ forces: [{ typeId: SHIP, count: 4 }] }), plan({ rows: [eq(2)] }), TYPES);
  for (const p of none.parts) assert.equal('embarked' in p.forces[0], false);
});

test('3.9: onarim turun sayisiyla, sayisi yoksa boyla; byType\'ta turun parcasi, yoksa ana ikon, o da yoksa en buyuk parca', () => {
  const src = base({ forces: [{ typeId: A, count: 100 }, { typeId: B, count: 20 }], repairs: [{ typeId: B, count: 4, readyOn: '2026-02-01' }, { typeId: CC, count: 6 }], recovering: [{ typeId: A, count: 10 }] });
  const r = US.splitItem(src, plan({ rows: [num(1, 60), num(1, 60)] }), TYPES);
  for (const k of ['repairs', 'recovering']) {
    const total = new Map();
    for (const it of [r.main, ...r.parts]) for (const x of it[k] || []) total.set(`${x.typeId}|${x.readyOn || ''}`, (total.get(`${x.typeId}|${x.readyOn || ''}`) || 0) + x.count);
    for (const x of src[k]) assert.equal(total.get(`${x.typeId}|${x.readyOn || ''}`), x.count);
  }
  assert.deepEqual(r.parts[0].repairs, [{ typeId: B, count: 2, readyOn: '2026-02-01' }, { typeId: CC, count: 3 }]);
  const by = US.splitItem(src, plan({ byType: true }), TYPES);
  assert.equal(by.parts[1].repairs.find((x) => x.typeId === B).count, 4);
  assert.deepEqual(by.main.repairs, [{ typeId: CC, count: 6 }]);
  const first = US.splitItem(src, plan({ byType: true, keep: 'first' }), TYPES);
  assert.deepEqual(first.parts[0].repairs, [{ typeId: CC, count: 6 }], 'en buyuk parca');
});

const MANY = Array.from({ length: 61 }, (_, i) => `unt_${'abcdefghjk'[Math.floor(i / 10)]}${'abcdefghjk'[i % 10]}xxxx`);
const MANY_TYPES = MANY.map((id) => ({ id, name: id, category: 'infantry' }));

test('3.9: alicinin tur birlesimi 60 olunca pay siradaki aliciya kayar; toplam korunur', () => {
  const src = base({ forces: MANY.slice(0, 60).map((typeId) => ({ typeId, count: 100 })), repairs: [{ typeId: MANY[60], count: 9 }] });
  const r = US.splitItem(src, plan({ rows: [num(1, 5970), num(1, 30)] }), MANY_TYPES);
  assert.equal(r.parts[0].forces.length, 60);
  assert.equal('repairs' in r.parts[0], false, '60 turlu parca pay almaz');
  assert.deepEqual(r.parts[1].repairs, [{ typeId: MANY[60], count: 9 }]);
});

// ---------------------------------------------------------------- alan tablosu bekcisi

test('3.7: alan tablosu; marker\'in her alani bilerek siniflanir', () => {
  const full = normalizeItem({
    ...base(), titleEn: 'x', description: 'd', descriptionEn: 'd', imageUrl: 'https://x.test/a.png', editors: ['p_aaaaaa'], linked: [{ kind: 'country', id: 'LB' }],
    forcesHidden: true, forcesFor: { profiles: ['p_aaaaaa'], groups: [] }, fort: 'trench', ammo: 50, cutOff: true, shaken: true, veterancy: 2, battles: 3,
    repairs: [{ typeId: A, count: 1 }], recovering: [{ typeId: A, count: 1 }], visibility: { mode: 'custom', allowedProfiles: ['p_aaaaaa', 'p_bbbbbb'], allowedGroups: [] },
    intel: { profiles: ['p_aaaaaa', 'p_bbbbbb'], groups: [] }, intelNotesFor: { profiles: ['p_aaaaaa'], groups: [] }, intelInherit: true,
    command: { level: 'army' }, commandId: 'i_ustkom1', intelSeed: 'i_kokoge1',
  });
  assert.deepEqual(Object.keys(full).filter((k) => !Object.hasOwn(US.SPLIT_FIELDS, k)).sort(), [], 'siniflanmamis alan');
  for (const k of ['intelNotesFor', 'intelInherit', 'forcesFor', 'command', 'commandId', 'intelSeed']) assert.ok(k in full, k);
  const r = US.splitItem(full, plan(), TYPES, { by: 'p_masa01' });
  const p = r.parts[0];
  for (const [k, rule] of Object.entries(US.SPLIT_FIELDS)) {
    if (rule === 'copy' && k in full) assert.deepEqual(p[k], full[k], k);
    if (rule === 'main') assert.equal(k in p && !['', undefined].includes(p[k]), false, k);
  }
  assert.equal(p.createdBy, 'p_masa01');
  assert.equal(r.main.createdBy, full.createdBy);
  for (const k of ['description', 'linked', 'imageUrl', 'intelSeed', 'commandId', 'visibility', 'forcesFor', 'geometry', 'createdAt']) assert.deepEqual(r.main[k], full[k], k);
});

test('3.7: kaynagi olusturan giris baska turlu gormuyorsa parcanin ozel gorunurlugune eklenir', () => {
  const creator = { id: 'p_delege1', role: 'delegate', groupIds: [] };
  const src = base({ createdBy: creator.id, visibility: { mode: 'admin' } });
  const r = US.splitItem(src, plan(), TYPES, { by: 'p_masa01', creator, layer: null });
  for (const p of r.parts) assert.deepEqual([p.visibility.mode, p.visibility.allowedProfiles], ['custom', [creator.id]]);
  assert.deepEqual(r.main.visibility, src.visibility);
  const layer = { id: 'l_aaaaaa', visibility: { mode: 'custom', allowedProfiles: ['p_baska01'], allowedGroups: [] } };
  const inh = US.splitItem(base({ createdBy: creator.id }), plan(), TYPES, { by: 'p_masa01', creator, layer });
  assert.deepEqual([...inh.parts[0].visibility.allowedProfiles].sort(), ['p_baska01', creator.id]);
  const sees = US.splitItem(base({ createdBy: creator.id }), plan(), TYPES, { by: 'p_masa01', creator, layer: { id: 'l_aaaaaa', visibility: { mode: 'public' } } });
  assert.equal(sees.parts[0].visibility.mode, 'inherit');
});

// ---------------------------------------------------------------- 2.5, 3.14

test('2.5: unitStamp birlik alanlarina ve etkin gorunurluge duyarli; konum, ad, aciklama degil', () => {
  const it = base();
  const L1 = { id: 'l_aaaaaa', visibility: { mode: 'admin' } };
  const s0 = US.unitStamp(it, L1);
  assert.match(s0, /^[0-9a-f]{8}$/);
  assert.equal(US.unitStamp({ ...it, title: 'x', description: 'y', geometry: { type: 'Point', coordinates: [1, 1] }, updatedAt: 5, style: {} }, L1), s0);
  for (const patch of [{ forces: [{ typeId: A, count: 9999 }] }, { repairs: [{ typeId: A, count: 1 }] }, { recovering: [{ typeId: A, count: 1 }] }, { ammo: 5 }, { veterancy: 1 }, { battles: 1 }, { fort: 'trench' },
    { cutOff: true }, { shaken: true }, { status: 'damaged' }, { factionId: 'f_bbbbbb' }, { command: { level: 'army' } }, { commandId: 'i_x' }, { editors: ['p'] }, { intel: { profiles: ['p'], groups: [] } },
    { forcesHidden: true }, { forcesFor: { profiles: [], groups: [] } }, { layerId: 'l_bbbbbb' }, { icon: { ...it.icon, echelon: 'army' } }, { visibility: { mode: 'public' } }]) {
    assert.notEqual(US.unitStamp({ ...it, ...patch }, L1), s0, Object.keys(patch)[0]);
  }
  assert.notEqual(US.unitStamp(it, { id: 'l_aaaaaa', visibility: { mode: 'public' } }), s0, 'katmanin gorunurlugu');
  assert.equal(US.unitStamp({ ...it, icon: { ...it.icon, color: '#123456' } }, L1), s0);
});

test('3.14: openNames; gizli liste, istihbarat ya da disaridan goren giris varsa guvenli degil', () => {
  const own = { id: 'p_own', role: 'delegate', groupIds: [] };
  const mem = { id: 'p_mem', role: 'delegate', groupIds: ['g_own'] };
  const foe = { id: 'p_foe', role: 'delegate', groupIds: [] };
  const st = {
    profiles: [{ id: 'p_adm', role: 'admin', groupIds: [] }, own, mem, foe], groups: [{ id: 'g_own' }], layers: [{ id: 'l_aaaaaa', visibility: { mode: 'admin' } }],
    factions: [{ id: 'f_aaaaaa', parties: { profiles: ['p_own'], groups: ['g_own'] } }], items: [],
  };
  const vis = (...p) => ({ visibility: { mode: 'custom', allowedProfiles: p, allowedGroups: [] } });
  assert.equal(US.openNames(st, base()), true, 'kimse gormuyor');
  assert.equal(US.openNames(st, base(vis('p_own', 'p_mem'))), true);
  assert.equal(US.openNames(st, base(vis('p_own', 'p_foe'))), false);
  assert.equal(US.openNames(st, base({ ...vis('p_own'), forcesHidden: true })), false);
  assert.equal(US.openNames(st, { ...base(vis('p_own')), intel: { profiles: ['p_own'], groups: [] } }), false);
  assert.equal(US.openNames(st, base({ visibility: { mode: 'public' } })), false);
  assert.equal(US.openNames({ ...st, profiles: [own] }, base({ visibility: { mode: 'public' } })), false, 'sunum da gorur');
  assert.equal(US.openNames(st, base({ ...vis('p_own'), createdBy: 'p_foe' })), false);
  assert.equal(US.openNames(st, base({ ...vis('p_own'), factionId: undefined })), false);
  assert.equal(US.openNames(null, null), false);
});

// ---------------------------------------------------------------- 11.1 korunum

test('11.1: rastgele bolmelerde her tur, onarim, iyilesen ve hava grubu toplami korunur', () => {
  let seed = 4242;
  const rnd = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; };
  const tally = (items) => {
    const t = new Map();
    const add = (k, n) => t.set(k, (t.get(k) || 0) + n);
    for (const it of items) {
      for (const x of it.forces || []) { add(`f${x.typeId}`, x.count); for (const e of x.embarked || []) add(`e${x.typeId}${e.typeId}`, e.count); }
      for (const k of ['repairs', 'recovering']) for (const x of it[k] || []) add(`${k}${x.typeId}${x.readyOn || ''}`, x.count);
    }
    return [...t].filter(([, n]) => n).sort(([a], [b]) => (a < b ? -1 : 1));
  };
  let ok = 0;
  for (let k = 0; k < 20000; k++) {
    const forces = [];
    for (const id of [A, B, CC, HQ]) if (rnd(3)) forces.push({ typeId: id, count: rnd(4) ? rnd(5000) : rnd(3) });
    if (rnd(2)) { const n = 1 + rnd(6); forces.push({ typeId: SHIP, count: n, ...(rnd(3) ? { embarked: rnd(4) ? [{ typeId: JET, count: rnd(n * 40 + 1) }] : [] } : {}) }); }
    const src = base({ forces, repairs: [A, B, CC].filter(() => rnd(2)).map((typeId) => ({ typeId, count: 1 + rnd(30), ...(rnd(2) ? { readyOn: `2026-03-0${1 + rnd(9)}` } : {}) })),
      recovering: rnd(2) ? [{ typeId: A, count: 1 + rnd(50) }] : [] });
    const rows = Array.from({ length: 1 + rnd(4) }, () => [eq(1 + rnd(6)), num(1 + rnd(4), 1 + rnd(900)), pct(1 + rnd(3), (1 + rnd(3000)) / 100)][rnd(3)]);
    const p = plan({ rows, rest: ['main', 'last', 'extra'][rnd(3)], keep: ['command', 'unit', 'first'][rnd(3)], keepHq: !!rnd(2), byType: !rnd(8) || undefined });
    const r = US.splitItem(src, p, TYPES, { open: !!rnd(2) });
    if (r.error) continue;
    ok++;
    const all = p.keep === 'first' ? r.parts : [r.main, ...r.parts];
    assert.deepEqual(tally(all), tally([src]), `#${k} ${JSON.stringify(p)}`);
    assert.deepEqual(r.parts.map((x) => sum((x.forces || []).map((f) => f.count))), r.sizes, `#${k} boylar`);
    for (const x of r.parts) assert.ok(sum(x.forces.map((f) => f.count)) >= 1);
    for (const x of all) for (const f of x.forces || []) if (Array.isArray(f.embarked)) assert.ok(sum(f.embarked.map((e) => e.count)) <= f.count * 40, `#${k} kapasite`);
    assert.equal(new Set(r.parts.map((x) => x.title)).size, r.parts.length, `#${k} ad iki kez`);
  }
  assert.ok(ok > 5000, `${ok}`);
});

test('11.9: 200 parca bolme 50 ms altinda', () => {
  const src = base({ forces: MANY.slice(0, 60).map((typeId, i) => ({ typeId, count: 5000 + i })), repairs: MANY.slice(0, 60).map((typeId) => ({ typeId, count: 77 })) });
  let best = Infinity;
  for (let i = 0; i < 5; i++) {
    const t0 = performance.now();
    const r = US.splitItem(src, plan({ rows: [eq(200)] }), MANY_TYPES);
    best = Math.min(best, performance.now() - t0);
    assert.equal(r.parts.length, 200);
  }
  assert.ok(best < 50, `${best} ms`);
});
