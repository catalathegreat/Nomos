// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). v50 kol B: catisma penceresindeki "Kabaca güç" cubugu durusu, araziyi
// ve motorun oteki etkenlerini sayar. Sayi motorun kendisinden gelir (server/battle-preview*.js); hicbir sey saklanmaz, yalniz masa sorabilir.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { fire, FakeEl } from '../yardimcilar/v18-panel-sahte-dom.js';
import { modalBox, mk, net, setWorld, store, wait } from '../yardimcilar/v25-komutanlik-ortak.js';
import { rng } from '../yardimcilar/v25-gerial-gercek-ortak.js';
import { land, theatre, KM } from '../yardimcilar/v44-savas-ortak.js';
import { simulateBattle } from '../../shared/combat.js';
import { NEW_SESSION_BALANCE } from '../../shared/schema.js';
import { terrainForBattle } from '../../server/battle-terrain.js';
import { createBattlePreview } from '../../server/battle-preview.js';
import { PREVIEW_UNITS, previewStrength, slimBattle, strengthOf, triesFor } from '../../server/battle-preview-core.js';

const B = await import('../../public/js/battle.js');
const { setLang } = await import('../../shared/i18n.js');
const KAT = JSON.parse(fs.readFileSync(new URL('../../public/data/katalog.json', import.meta.url), 'utf8')).records;
const probe = createBattlePreview({ quickMs: 80, waitMs: 1500 });
after(() => probe.close());
const ask = (x, op, more = {}) => probe.run({ s: x.s, op, war: x.war, terrainForBattle, ...more });

// ---------------------------------------------------------------- olcu

test('oran: kayiplarin kare yasasi; kazananla celisirse kazanan yana yaslanir; kayip yoksa silent', () => {
  const r = (a, b, winner) => ({ sides: [{ key: 'A', lossPct: a }, { key: 'B', lossPct: b }], summary: { winner } });
  assert.equal(strengthOf([r(10, 40, 'A')]).ratio, 2);
  assert.equal(strengthOf([r(40, 10, 'B')]).ratio, 0.5);
  assert.ok(strengthOf([r(30, 25, 'A')]).ratio > 1, 'daha cok kaybetti ama karsi yan kirildi');
  assert.ok(strengthOf([r(0, 100, 'A')]).ratio <= 20);
  assert.deepEqual(strengthOf([r(0, 0, 'draw')]), { ratio: 1, silent: true });
});

test('600 karma catismada (arazi, durus, tahkimat, cephane, tecrube) onizlemenin ustun gosterdigi yan en cok %3 yanilir; kaba deger cok daha sik', () => {
  const of = (c) => KAT.filter((u) => u.category === c);
  const pool = { infantry: [100, 3000], militia: [100, 3000], atgm: [5, 80], tank: [4, 120], ifv: [4, 120], artillery: [4, 60], rocket_artillery: [2, 24], aa_gun: [2, 20], fighter: [4, 40], helicopter: [4, 40], drone: [2, 20] };
  const keys = Object.keys(pool);
  const pick = (r, l) => l[Math.floor(r() * l.length)];
  let [n, old, now] = [0, 0, 0];
  for (let s = 1; s <= 600; s++) {
    const r = rng(s * 31);
    const types = new Map();
    const side = (key, lng) => {
      const units = Array.from({ length: 1 + Math.floor(r() * 3) }, (_, i) => {
        const lines = [...new Set(Array.from({ length: 1 + Math.floor(r() * 4) }, () => pick(r, keys)))].map((k) => {
          const u = pick(r, of(k));
          types.set(u.id, u);
          return { typeId: u.id, count: Math.round(pool[k][0] + r() ** 1.5 * (pool[k][1] - pool[k][0])) };
        });
        return {
          itemId: `${key}${i}`, title: `${key}${i}`, factionId: key, lat: 39 + r() * 0.05, lng: lng + r() * 0.03, lines, ...(r() < 0.25 ? { fort: 'trench' } : {}),
          ...(r() < 0.2 ? { ammo: 25 } : {}), ...(r() < 0.3 ? { veterancy: 2 } : {}), ...(r() < 0.1 ? { cutOff: true } : {}),
        };
      });
      return { key, posture: pick(r, ['attack', 'defend', 'dug_in']), units };
    };
    const sides = [side('A', 35), side('B', 35.06)];
    const ground = new Map(sides.flatMap((x) => x.units).map((u) => [u.itemId, { rugged: r(), urban: r() < 0.2, elev: r() * 800 }]));
    const terrain = {};
    for (const x of sides[0].units) {
      for (const y of sides[1].units) {
        const [p, q, share] = [ground.get(x.itemId), ground.get(y.itemId), pick(r, [1, 1, 0.5, 0])];
        terrain[`${x.itemId}|${y.itemId}`] = { available: true, elevA: p.elev, elevB: q.elev, slopeDeg: 3, losClear: share === 1, losPartial: share === 0.5, losShare: share, ruggedA: p.rugged, ruggedB: q.rugged, urbanA: p.urban, urbanB: q.urban, waterA: false, waterB: false, waterKm: 0 };
      }
    }
    const input = { sides, unitTypes: [...types.values()], factions: [], terrain, rounds: 6, seed: s, balance: NEW_SESSION_BALANCE };
    const won = simulateBattle(input).summary.winner;
    if (won === 'draw') continue;
    n += 1;
    const rough = (x) => { setWorld({ unitTypes: input.unitTypes }); return x.units.reduce((m, u) => m + B.fightValue({ forces: u.lines }), 0); };
    if ((rough(sides[0]) > rough(sides[1])) !== (won === 'A')) old += 1;
    if ((previewStrength(input, simulateBattle).ratio > 1) !== (won === 'A')) now += 1;
  }
  assert.ok(n > 400 && now <= n * 0.03 && now < old / 3, JSON.stringify({ n, old, now }));
});

// ---------------------------------------------------------------- sunucu

test('sunucu: girdi "Simüle et" ile ayni yoldan; durus, arazi, tahkimat ve kosul orani degistirir; oturum degismez; ayni soru ayni sayi', async () => {
  const x = theatre(() => false);
  const a = x.put('A', x.fa, 0, { inf: 1000 });
  const b = x.put('B', x.fb, 3, { inf: 1000 });
  const was = JSON.stringify(x.s);
  const base = { sideA: [a], sideB: [b], postureA: 'attack', postureB: 'defend', rounds: 6 };
  const open = await ask(x, base);
  assert.deepEqual(Object.keys(open).sort(), ['merged', 'ratio', 'silent', 'terrain']);
  assert.equal(open.terrain, true);
  assert.deepEqual(await ask(x, base), open);
  const dug = await ask(x, { ...base, postureB: 'dug_in' });
  assert.ok(dug.ratio < open.ratio, 'mevzideki savunan daha guclu');
  const flat = land();
  const rough = { ...flat, pairTerrain: async (p, q) => ({ ...(await flat.pairTerrain(p, q)), ruggedB: 1, urbanB: true, elevA: 0, elevB: 600 }) };
  const hill = await probe.run({ s: x.s, op: base, war: rough, terrainForBattle });
  assert.ok(hill.ratio < open.ratio, 'sarp ve kentsel savunan daha guclu');
  assert.ok(JSON.stringify(x.s) === was, 'oturum yazilmaz');
  const far = x.put('C', x.fb, 900, { inf: 1000 });
  assert.equal((await ask(x, { ...base, sideB: [far] })).silent, true, 'kimse ulasamiyor');
  const tanks = x.put('D', x.fa, 0, { tank: 60 });
  for (const [side, extra] of [[a, { postureB: 'dug_in' }], [tanks, {}]]) {
    const { winner } = (await x.simulate([side], [b], { ...base, sideA: [side], ...extra })).summary;
    const got = await ask(x, { ...base, sideA: [side], ...extra });
    assert.equal(got.ratio > 1 ? 'A' : 'B', winner, 'gercek simulasyonun kazanani');
  }
});

test('sunucu: arazi gecikirse once arazisiz yanit, wait ile arazili; gecersiz secim ve sahte motor reddedilir; eskiyen istek hesaplanmaz', async () => {
  const x = theatre(() => false);
  const a = x.put('A', x.fa, 0, { inf: 1000 });
  const b = x.put('B', x.fb, 3, { inf: 1000 });
  const op = { sideA: [a], sideB: [b], rounds: 6 };
  const flat = land();
  const slow = { ...flat, pairTerrain: async (p, q) => { await wait(400); return { ...(await flat.pairTerrain(p, q)), ruggedB: 1, elevB: 600 }; } };
  const first = await probe.run({ s: x.s, op, war: slow, terrainForBattle });
  assert.equal(first.terrain, false);
  const later = await probe.run({ s: x.s, op, war: slow, terrainForBattle, wait: true });
  assert.equal(later.terrain, true);
  assert.ok(later.ratio < first.ratio);
  const off = { ...flat, pairTerrain: async (p, q) => ({ available: false, distanceKm: (await flat.pairTerrain(p, q)).distanceKm }) };
  assert.equal((await probe.run({ s: x.s, op, war: off, terrainForBattle, wait: true })).terrain, false, 'alinamayan arazi sayildi denmez');
  await assert.rejects(ask(x, { ...op, sideB: ['yok'] }), /Öğe bulunamadı/);
  await assert.rejects(ask(x, { ...op, sideB: [] }));
  await assert.rejects(probe.run({ s: x.s, op, war: { simulateBattle: () => ({}) }, terrainForBattle }));
  assert.deepEqual(await ask(x, op, { isStale: () => true }), { stale: true });
  assert.equal((await ask(x, { ...op, fronts: { a: 'yok' } })).silent, false, 'cephe alani rapor icindir');
});

test('sunucu: yol denetimi yetismezse arazi sayildi denmez; bekleyen soru yolu sayar', async () => {
  const x = theatre(() => false);
  const a = x.put('A', x.fa, 0, { inf: 600 });
  const b = x.put('B', x.fb, 12, { inf: 1500 });
  const op = { sideA: [a], sideB: [b], postureA: 'attack', postureB: 'defend', rounds: 6, advance: true };
  const sea = land((p) => p.lng > 35 + 4 * KM && p.lng < 35 + 7 * KM); // arada 3 km su: yuruyus ancak dolasarak
  const slow = (ms, f) => async (...q) => { await wait(ms); return f(...q); };
  const via = { via: [{ lat: 39.02, lng: 35 + 5 * KM }], km: 14, approx: false };
  // Gercek landRoute gibi: kendisine taninan surede yukseklik yetismezse yalniz ulke poligonuna bakar, bulamazsa null
  const route = (need) => async (p, q, { waitMs }) => { await wait(Math.min(need, waitMs)); return waitMs < need ? null : via; };
  const pathApprox = (f) => async (p, q, o = {}) => (o.approx ? { ...(await f(p, q)), approx: true } : f(p, q));
  for (const [name, war] of [
    ['dolasma yolu gec', { ...sea, landRoute: route(400) }],
    ['su denetimi gec', { ...sea, pathWater: async (p, q, o = {}) => { if (!o.approx) await wait(400); return pathApprox(sea.pathWater)(p, q, o); }, landRoute: route(0) }],
  ]) {
    const run = (more = {}) => probe.run({ s: x.s, op, war, terrainForBattle, ...more });
    const first = await run();
    assert.equal(first.terrain, false, `${name}: ilk yanit yolu bilmiyor ve bunu soyler`);
    const later = await run({ wait: true });
    assert.deepEqual([later.terrain, later.silent], [true, false], name);
    assert.ok(later.ratio < 1, name);
  }
  // Yukseklik hic gelmiyor: yol yalniz yaklasik, bekleyen yanit da bunu soyler
  const off = { ...land(), pathWater: slow(0, async (p, q) => ({ ...(await land().pathWater(p, q)), approx: true })) };
  assert.equal((await probe.run({ s: x.s, op, war: off, terrainForBattle, wait: true })).terrain, false);
  // Yuruyus yoksa yol sorulmaz
  assert.equal((await probe.run({ s: x.s, op: { ...op, advance: false }, war: off, terrainForBattle })).terrain, true);
});

test('buyuk secim: yakin birlikler birlesir, sayilar ve ihtiyat korunur, oturum ve kucuk secim aynen; oran birlestirilmemise yakin', async () => {
  const x = theatre(() => false);
  const side = (f, at, n, inf) => Array.from({ length: n }, (_, i) => x.put(`${f}${i}`, f, at + (i % 5), { inf: inf + i, tank: i % 3 ? 0 : 4 }, { y: i * 0.6, ...(i % 4 ? {} : { fort: 'trench' }) }));
  const a = side(x.fa, 0, 50, 100);
  const b = side(x.fb, 8, 45, 60);
  const op = { sideA: a, sideB: b, reserveA: a.slice(40), reserveRound: 3, postureA: 'attack', postureB: 'defend', rounds: 6, advance: true };
  const was = JSON.stringify(x.s);
  const got = slimBattle(x.s, op);
  assert.equal(got.merged, true);
  const pick = (s, ids) => ids.map((id) => s.items.find((it) => it.id === id));
  const total = (s, ids, t) => pick(s, ids).reduce((n, it) => n + it.forces.filter((y) => y.typeId === t).reduce((m, y) => m + y.count, 0), 0);
  for (const [k, ids] of [['sideA', a], ['sideB', b], ['reserveA', a.slice(40)]]) {
    assert.ok(got.op[k].length < ids.length && got.op[k].length <= PREVIEW_UNITS + 2, k);
    for (const t of Object.values(x.T)) assert.equal(total(got.s, got.op[k], t), total(x.s, ids, t), k);
  }
  assert.ok(JSON.stringify(x.s) === was, 'oturum yazilmaz');
  const small = { ...op, sideA: a.slice(0, 3), sideB: b.slice(0, 3), reserveA: [] };
  assert.equal(slimBattle(x.s, small).s, x.s);
  assert.equal(triesFor({ sides: [{ units: [{ lines: new Array(300) }] }] }), 1);
  const merged = await ask(x, op);
  assert.equal(merged.merged, true);
  assert.ok(merged.ratio > 1, 'kalabalik yan ustun');
});

// ---------------------------------------------------------------- pencere

const HOSTILE = { 'f_blue|f_red': 'hostile', 'f_red|f_blue': 'hostile' };
const fill = (i) => modalBox().querySelectorAll('.bat-col-bar-fill')[i].style.width;
const num = (i) => Number(modalBox().querySelectorAll('.bat-col-value-num')[i].textContent.replace(/\D/g, ''));
const tip = () => modalBox().querySelector('.bat-col-value').title;
const set = (box, value, ev = 'change') => { box.value = value; fire(box, ev); };

test('pencere: kaba degerle baslar, yanit gelince iki cubuk motorun oranina doner; durus, adim ve hava degisince yeniden sorar; kapaninca birakir', async () => {
  setWorld({ relations: HOSTILE, items: [
    mk('u1', 35, { title: 'Alfa', forces: [{ typeId: 't_inf', count: 300 }] }), mk('e1', 35.02, { title: 'Kızıl', factionId: 'f_red', forces: [{ typeId: 't_inf', count: 300 }] })] });
  const asked = [];
  let res = null;
  net.power = async (m) => { asked.push(m); return res; };
  B.openBattleDialog({ itemId: 'u1', sideB: ['e1'] });
  await wait(5);
  assert.deepEqual([fill(0), fill(1), num(0) === num(1)], ['100%', '100%', true]);
  assert.match(tip(), /henüz sayılmadı/);
  const base = num(0);
  await wait(60);
  assert.equal(asked.length, 1);
  assert.deepEqual([asked[0].op.sideA, asked[0].op.sideB, asked[0].op.postureA, asked[0].op.postureB, asked[0].op.advance], [['u1'], ['e1'], 'attack', 'defend', true]);
  assert.match(tip(), /henüz sayılmadı/, 'yanit yoksa kaba deger kalir');
  const posture = modalBox().querySelectorAll('select').filter((n) => (n.dataset.key || '').startsWith('posture:'));
  res = { ok: true, ratio: 0.5, silent: false, terrain: true, merged: false };
  set(posture[1], 'dug_in');
  await wait(60);
  assert.equal(asked.at(-1).op.postureB, 'dug_in');
  assert.deepEqual([fill(0), fill(1)], ['50%', '100%']);
  assert.ok(num(0) < base && num(1) > base);
  assert.match(tip(), /duruş, tahkimat, cephane.*Arazi de sayıldı/);
  // arazi gecikirse once onsuz, sonra bekleyerek
  res = { ok: true, ratio: 2, silent: false, terrain: false, merged: true };
  set(posture[0], 'defend');
  await wait(60);
  assert.equal(fill(1), '50%');
  assert.match(tip(), /Arazi henüz tam gelmedi/);
  assert.match(tip(), /birlikte denenir/);
  await wait(450);
  assert.equal(asked.at(-1).wait, true);
  assert.match(tip(), /Arazinin bir kısmı alınamadı/);
  const n = asked.length;
  const rounds = modalBox().querySelector('.bat-rounds');
  set(rounds, '9', 'input');
  await wait(60);
  assert.equal(asked.at(-1).op.rounds, 9);
  // bekleyen soru yanitsiz kalirsa sayi durur, ipucu "henuz" demeye devam etmez
  net.power = async (m) => { asked.push(m); return m.wait ? null : res; };
  set(posture[0], 'attack');
  await wait(500);
  assert.deepEqual([asked.at(-1).wait, fill(1)], [true, '50%']);
  assert.match(tip(), /Arazinin bir kısmı alınamadı/);
  net.power = async (m) => { asked.push(m); return res; };
  // kimse ulasamiyor: kaba deger ve durust ipucu
  res = { ok: true, ratio: 1, silent: true, terrain: true, merged: false };
  set(posture[0], 'attack');
  await wait(60);
  assert.equal(num(0), base);
  assert.match(tip(), /kimse kimseye ulaşamıyor.*değişirse/);
  assert.doesNotMatch(tip(), /değiştirmez|tam gelmedi/);
  setLang('en', { reload: false });
  set(posture[0], 'defend');
  await wait(60);
  assert.match(tip(), /nobody can reach or hurt anybody/);
  assert.doesNotMatch(tip(), /do not change|not fully arrived/);
  res = { ...res, terrain: false };
  set(posture[0], 'attack');
  await wait(60);
  assert.match(tip(), /not fully arrived/, 'arazi eksikken kesin konusmaz');
  setLang('tr', { reload: false });
  assert.ok(asked.length > n);
  assert.deepEqual(net.sent, [], 'onizleme islem degildir');
  fire(modalBox().querySelector('.modal-foot .btn'), 'click');
  await wait(10);
  assert.deepEqual(asked.at(-1), { op: null });
  net.power = null;
});

test('pencere: baglanti kopukken degisen durus baglanti gelince kendiliginden sorulur; kapaninca dinlemez', async () => {
  setWorld({ relations: HOSTILE, items: [
    mk('u1', 35, { title: 'Alfa', forces: [{ typeId: 't_inf', count: 300 }] }), mk('e1', 35.02, { title: 'Kızıl', factionId: 'f_red', forces: [{ typeId: 't_inf', count: 300 }] })] });
  const asked = [];
  net.power = async (m) => { asked.push(m); return store.connected ? { ok: true, ratio: 0.5, silent: false, terrain: true, merged: false } : null; };
  B.openBattleDialog({ itemId: 'u1', sideB: ['e1'] });
  await wait(60);
  assert.equal(fill(0), '50%');
  store.setConnected(false);
  set(modalBox().querySelectorAll('select').filter((n) => (n.dataset.key || '').startsWith('posture:'))[1], 'dug_in');
  await wait(60);
  assert.deepEqual([fill(0), fill(1)], ['100%', '100%']);
  assert.match(tip(), /henüz sayılmadı/);
  const n = asked.length;
  store.setConnected(true);
  await wait(60);
  assert.equal(asked.length, n + 1, 'bir kez sorar');
  assert.equal(asked.at(-1).op.postureB, 'dug_in');
  assert.equal(fill(0), '50%');
  assert.match(tip(), /Arazi de sayıldı/);
  fire(modalBox().querySelector('.modal-foot .btn'), 'click');
  await wait(10);
  const end = asked.length;
  store.setConnected(false);
  store.setConnected(true);
  await wait(60);
  assert.equal(asked.length, end, 'kapali pencere sormaz');
  net.power = null;
});

test('cubuk: iki sayinin carpimi korunur; ezici farkta kaba deger daralmaz; onizleme yokken fightValue', () => {
  setWorld({ items: [mk('u1', 35, { forces: [{ typeId: 't_inf', count: 100 }] }), mk('e1', 35.02, { factionId: 'f_red', forces: [{ typeId: 't_inf', count: 400 }] })] });
  const st = B.newBattleState({});
  st.a.add('u1'); st.b.add('e1');
  const raw = B.strengthPair(st);
  assert.equal(raw.b, raw.a * 4);
  const near = (x, y) => assert.ok(Math.abs(x - y) < 1e-6 * Math.max(1, Math.abs(y)), `${x} ${y}`);
  st.power = { ratio: 4, terrain: true };
  const p = B.strengthPair(st);
  near(p.a / p.b, 4);
  near(p.a * p.b, raw.a * raw.b);
  st.power = { ratio: 1 / 12, terrain: true };
  near(B.strengthPair(st).b / B.strengthPair(st).a, 12);
  st.b.clear();
  assert.equal(B.strengthPair(st).a, raw.a, 'karsi yan bosken kaba deger');
});
