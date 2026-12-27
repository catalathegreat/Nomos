// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v25 6.1, 6.3, 6.4, 6.15 (kol 4) sunucu: yan tavanlari,
// yuruyus ve sivil satiri sinirlari, fronts istegi ve report.front, "Harita degisti" metni. Catisma soyut oyun puanidir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { applyOp, newSessionData, makeProfile, battleSides, battleInput, strikeSides, BATTLE_SIDE_MAX, OpError } from '../../server/ops.js';
import * as war from '../../server/ops-war.js';
import * as limits from '../../shared/battle-limits.js';
import { readyReport } from '../../server/war-runner.js';
import { simulateBattle } from '../../shared/combat.js';
import { fxTimeline } from '../../shared/battlefx.js';
import { normalizeBattle } from '../../shared/schema.js';

const read = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

function setup({ types = 2 } = {}) {
  const admin = makeProfile({ username: 'masa', role: 'admin', passHash: 'x' });
  const del = makeProfile({ username: 'taraf', role: 'delegate', passHash: 'x' });
  const s = newSessionData({ name: 'Deneme', admin });
  s.profiles.push(del);
  const run = (kind, payload = {}, ctx = {}, who = admin) => applyOp(s, who, { kind, ...payload }, ctx);
  const layer = run('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).data.layer;
  const fa = run('faction:create', { faction: { name: 'Kuzey', color: '#2563eb' } }).data.faction;
  const fb = run('faction:create', { faction: { name: 'Güney', color: '#c2410c' } }).data.faction;
  run('faction:relation', { a: fa.id, b: fb.id, relation: 'hostile' });
  const inf = run('unitType:create', { unitType: { name: 'Piyade', category: 'infantry' } }).data.unitType;
  const art = run('unitType:create', { unitType: { name: 'Obüs', category: 'artillery', rangeKm: 40 } }).data.unitType;
  const more = Array.from({ length: Math.max(0, types - 2) }, (_, i) => run('unitType:create', { unitType: { name: `Tür ${i}`, category: 'infantry' } }).data.unitType);
  const list = [inf, art, ...more];
  let n = 0;
  // dogrudan diziye: buyuk yanlari tek tek islemle kurmak testi yavaslatir; alanlar item:create ciktisiyla ayni bicim
  const mk = (f, extra = {}) => {
    n += 1;
    const it = {
      id: `i_t${String(n).padStart(6, '0')}`, type: 'marker', layerId: layer.id, title: `Birlik ${n}`, factionId: f ? f.id : undefined,
      geometry: { type: 'Point', coordinates: [35 + (n % 20) * 0.01, 33 + Math.floor(n / 20) * 0.01] },
      forces: [{ typeId: inf.id, count: 50 }], visibility: { mode: 'inherit' }, createdAt: 1, updatedAt: 1, ...extra,
    };
    s.items = [...s.items, it];
    return it;
  };
  const many = (f, k, rows = 1) => Array.from({ length: k }, () => mk(f, { forces: list.slice(0, rows).map((x) => ({ typeId: x.id, count: 5 })) }));
  const ids = (x) => x.map((it) => it.id);
  return { s, admin, del, run, layer, fa, fb, inf, art, mk, many, ids };
}
const bad = (fn, tr, en) => assert.throws(fn, (e) => {
  assert.ok(e instanceof OpError, e.stack);
  assert.match(e.message, tr);
  assert.match(e.messageEn, en);
  return true;
});

// ---------------------------------------------------------------- 6.1

test('6.1, 2.4: BATTLE_SIDE_MAX tek sabit; ops-war.js ve ops.js ayni adla disa aktarir', () => {
  assert.equal(BATTLE_SIDE_MAX, 120);
  assert.equal(war.BATTLE_SIDE_MAX, limits.BATTLE_SIDE_MAX);
  assert.equal(/const BATTLE_SIDE_MAX =/.test(read('server/ops-war.js')), false, 'ikinci kopya yok');
});

test('6.1: 40 ve altinda yalniz oge tavani (40 x 60 satir gecer); 41 ogede 1800 satir gecer, 1801 reddedilir; 120 gecer, 121 reddedilir', () => {
  const w = setup({ types: 60 });
  const foe = w.ids(w.many(w.fb, 1));
  const legacy = w.many(w.fa, 40, 60); // 2400 satir
  assert.equal(battleSides(w.s, { sideA: w.ids(legacy), sideB: foe }).a.length, 40);
  const a = [...w.many(w.fa, 36, 50), ...w.many(w.fa, 5, 0).map((x) => x)]; // 36 x 50 = 1800
  for (const it of a.slice(36)) it.forces = [];
  const full = w.many(w.fa, 29, 60); // 1740
  const rest = w.many(w.fa, 12, 5); // 60 -> 1800
  const ids = w.ids([...full, ...rest]);
  assert.equal(ids.length, 41);
  assert.equal(battleSides(w.s, { sideA: ids, sideB: foe }).a.length, 41);
  rest[0].forces = [...rest[0].forces, { typeId: w.s.unitTypes[30].id, count: 1 }];
  bad(() => battleSides(w.s, { sideA: ids, sideB: foe }), /Bu yanda 1801 birlik satırı var; 40'tan çok birlikte en fazla 1800/, /This side has 1801 unit rows; with more than 40 units the limit is 1800/);
  // B yani da ayni kurala tabi
  bad(() => battleSides(w.s, { sideA: foe, sideB: ids }), /1801 birlik satırı/, /1801 unit rows/);
  const big = w.ids(w.many(w.fa, 121));
  assert.equal(battleSides(w.s, { sideA: big.slice(0, 120), sideB: foe }).a.length, 120);
  bad(() => battleSides(w.s, { sideA: big, sideB: foe }), /Bir yanda en fazla 120 birlik olabilir/, /A side can have at most 120 units/);
  assert.equal(battleSides(w.s, { sideA: [...big.slice(0, 120), big[0]], sideB: foe }).a.length, 120, 'yinelenen kimlik sayilmaz');
});

test('6.1: uzaktan vurusta vuran siniri STRIKE_SHOOTERS_MAX', () => {
  const w = setup();
  const target = w.mk(w.fb);
  const guns = Array.from({ length: limits.STRIKE_SHOOTERS_MAX + 1 }, () => w.mk(w.fa, { forces: [{ typeId: w.art.id, count: 4 }] }));
  const ids = w.ids(guns);
  assert.equal(strikeSides(w.s, { shooters: ids.slice(1), target: target.id }).a.length, limits.STRIKE_SHOOTERS_MAX);
  bad(() => strikeSides(w.s, { shooters: ids, target: target.id }), new RegExp(`Bir vuruşta en fazla ${limits.STRIKE_SHOOTERS_MAX} birlik olabilir`), new RegExp(`A strike can have at most ${limits.STRIKE_SHOOTERS_MAX} units`));
});

// ---------------------------------------------------------------- 6.3

test('6.3: 240 yuruyus animasyon cizelgesinde durur (2 x BATTLE_SIDE_MAX)', () => {
  const items = Array.from({ length: 241 }, (_, i) => ({ id: `i${i}`, geometry: { type: 'Point', coordinates: [1, 1] } }));
  const fx = fxTimeline({ id: 'b', moves: items.map((x) => ({ itemId: x.id, from: [1, 1], to: [2, 2] })) }, items);
  assert.equal(fx.moves.length, 2 * BATTLE_SIDE_MAX);
});

test('6.3: sivil satiri 480; sunucu raporu fazlasini keser', () => {
  const w = setup();
  const a = w.mk(w.fa);
  const b = w.mk(w.fb);
  const civil = { civilianEstimate: () => Array.from({ length: 600 }, (_, i) => ({ itemId: `i_${i}`, place: 'x', casualties: 1 })), places: [] };
  const rep = w.run('battle:simulate', { sideA: [a.id], sideB: [b.id], seed: 1 }, { simulate: simulateBattle, civil }).data.battle;
  assert.equal(rep.civilians.length, 480);
});

test('6.3, 11.7: 120 x 120 yuruyuslu rapor dosyadan acilinca 240 yuruyustur; birim tarafi 480', () => {
  const moves = Array.from({ length: 240 }, (_, i) => ({ itemId: `i_${i}`, from: [1, 1], to: [2, 2], km: 5 }));
  const rep = normalizeBattle({
    id: 'b_aaaaaa', sides: [{ key: 'A', units: [] }, { key: 'B', units: [] }], advance: true, moves,
    unitFactions: Object.fromEntries(Array.from({ length: 600 }, (_, i) => [`i_${String(i).padStart(6, '0')}`, 'f_aaaaaa'])),
  });
  assert.equal(rep.moves.length, 240);
  assert.equal(Object.keys(rep.unitFactions).length, 480);
});

test('6.3, 11.7: kirpilan atis satiri (rest) 300 satirdan coksa sivil kayip degismez; once sivil tahminin okudugu efektler tutulur', async () => {
  const { civilianEstimate, VOLUME_FX } = await import('../../shared/civil.js');
  const item = (id, lng) => ({ id, type: 'marker', geometry: { type: 'Point', coordinates: [lng, 33.9] }, forces: [] });
  const places = [{ name: 'X', lat: 33.9, lng: 35.5, pop: 900000 }];
  const items = Array.from({ length: 20 }, (_, i) => item(`i_${String(i).padStart(6, '0')}`, 35.5));
  const other = ['tracer', 'cannon', 'missile', 'flak'];
  const fx = [...VOLUME_FX];
  // sivil tahminin okumadigi satirlar basta: kirpma sirayla yapilsaydi okunanlar duserdi
  const rest = [
    ...Array.from({ length: 1060 }, (_, i) => ({ to: items[i % 20].id, fx: other[i % 4], dmg: 5, pw: 3 })),
    ...Array.from({ length: 900 }, (_, i) => ({ to: items[i % 20].id, fx: fx[i % fx.length], dmg: 7 + (i % 5), pw: 2 })),
  ];
  const report = { id: 'b_aaaaaa', sides: [{ key: 'A', units: [] }, { key: 'B', units: items.map((x) => ({ itemId: x.id, lines: [] })) }], replay: { rounds: [{ shots: [], rest }], ends: [] } };
  const opts = (r) => ({ report: r, items, places, balance: { civilian: 1 }, unitTypes: [] });
  const before = civilianEstimate(opts(report));
  const after = civilianEstimate(opts(normalizeBattle(report)));
  assert.ok(before.length > 0);
  assert.deepEqual(after, before);
  assert.ok(normalizeBattle(report).replay.rounds[0].rest.length <= 1920);
});

// ---------------------------------------------------------------- 6.4

function chain() {
  const w = setup();
  const army = w.mk(w.fa, { title: '1. Ordu', command: { level: 'army' } });
  const corps = w.mk(w.fa, { title: 'Kolordu', command: { level: 'corps' }, commandId: army.id, forces: undefined });
  const special = w.mk(w.fa, { title: 'Özel Kol', command: { level: 'custom', levelText: 'Görev kuvveti' }, commandId: corps.id, forces: undefined });
  const u1 = w.mk(w.fa, { title: 'T1', commandId: corps.id });
  const u2 = w.mk(w.fa, { title: 'T2', commandId: special.id });
  const loose = w.mk(w.fa, { title: 'Serbest' });
  const foeHq = w.mk(w.fb, { title: 'Düşman', command: { level: 'division' } });
  const f1 = w.mk(w.fb, { title: 'D1', commandId: foeHq.id });
  const ctx = { simulate: simulateBattle };
  const sim = (extra = {}, c = ctx) => w.run('battle:simulate', { sideA: [u1.id, u2.id, loose.id, army.id], sideB: [f1.id], seed: 4, rounds: 3, ...extra }, c).data.battle;
  return { ...w, army, corps, special, u1, u2, loose, foeHq, f1, ctx, sim };
}

test('6.4: fronts verilince report.front sunucunun kendi durumundan: ad, seviye, gruplar; verilmeyince alan yok', () => {
  const w = chain();
  assert.equal('front' in w.sim(), false, 'alan yoksa rapor bugunku gibi');
  const rep = w.sim({ fronts: { a: w.army.id, b: w.foeHq.id, baska: 'x' } });
  assert.deepEqual(rep.front, {
    a: {
      commandId: w.army.id, name: '1. Ordu', level: 'army',
      groups: [
        { commandId: w.army.id, name: '1. Ordu', itemIds: [w.army.id] },
        { commandId: w.corps.id, name: 'Kolordu', itemIds: [w.u1.id] },
        { commandId: w.special.id, name: 'Özel Kol', itemIds: [w.u2.id] },
      ],
    },
    b: { commandId: w.foeHq.id, name: 'Düşman', level: 'division', groups: [{ commandId: w.foeHq.id, name: 'Düşman', itemIds: [w.f1.id] }] },
  });
  const one = w.sim({ fronts: { a: w.special.id } });
  assert.deepEqual(Object.keys(one.front), ['a']);
  assert.equal(one.front.a.level, 'custom');
  assert.equal(one.front.a.levelText, 'Görev kuvveti');
  assert.deepEqual(one.front.a.groups.map((g) => g.name), ['Özel Kol', 'Kolordu', '1. Ordu'], 'once secilen komutanlik, sonra otekiler sirayla');
  // gidis donus: kayittan acilinca ayni
  assert.deepEqual(normalizeBattle(JSON.parse(JSON.stringify(rep))).front, rep.front);
});

test('6.4: fronts: olmayan, komutanlik olmayan, yanda birligi olmayan komutanlik ve bozuk bicim reddedilir; rev artmaz', () => {
  const w = chain();
  const rev = w.s.rev;
  const no = [/Komutanlık bulunamadı/, /Command not found/];
  const none = [/Komutanlığın bu yanda birliği yok/, /The command has no units on this side/];
  bad(() => w.sim({ fronts: { a: 'i_yok' } }), ...no);
  bad(() => w.sim({ fronts: { a: w.u1.id } }), ...no);
  bad(() => w.sim({ fronts: { a: 7 } }), ...no);
  bad(() => w.sim({ fronts: [] }), ...no);
  bad(() => w.sim({ fronts: 'x' }), ...no);
  bad(() => w.sim({ fronts: { a: w.foeHq.id } }), ...none);
  bad(() => w.sim({ fronts: { b: w.army.id } }), ...none);
  bad(() => w.sim({ sideA: [w.loose.id], fronts: { a: w.army.id } }), ...none);
  assert.equal('front' in w.sim({ fronts: null }), false);
  assert.equal('front' in w.sim({ fronts: {} }), false);
  assert.equal(w.s.rev, rev + 2, 'yalniz gecen iki istek');
  // komutanligin kendisi yandaysa yeter
  assert.equal(w.sim({ sideA: [w.army.id], fronts: { a: w.army.id } }).front.a.groups[0].itemIds[0], w.army.id);
});

test('6.4, 11.7: motor girdisine, basis\'e komutanlik girmez; bag degisince bekleyen rapor uygulanir; bulten ve gunluk komutanlik adi tasimaz', () => {
  const w = chain();
  const op = { sideA: [w.u1.id, w.u2.id], sideB: [w.f1.id], seed: 4, rounds: 3 };
  const input = (extra) => JSON.stringify(battleInput(w.s, { ...op, ...extra }, battleSides(w.s, { ...op, ...extra }), {}));
  const base = input({});
  assert.equal(input({ fronts: { a: w.army.id } }), base);
  assert.equal(/command/i.test(base), false);
  const news = { civilianEstimate: () => [], newsText: ({ report }) => ({ tr: JSON.stringify(report), en: 'x' }), places: [] };
  const rep = w.sim({ fronts: { a: w.army.id, b: w.foeHq.id } }, { simulate: simulateBattle, civil: news });
  assert.equal(/1\. Ordu Kom|Özel Kol"/.test(rep.news.tr), false);
  assert.equal(JSON.stringify(rep.basis).includes('command'), false);
  assert.equal(rep.news.tr.includes('"front"'), false, 'bulten rapora front yazilmadan once kurulur');
  const log = w.s.log ? JSON.stringify(w.s.log.slice(-1)) : '';
  assert.equal(/1\. Ordu|Özel Kol/.test(log), false);
  // bag arada degisir
  w.s.items = w.s.items.map((it) => (it.id === w.u1.id ? { ...it, commandId: w.special.id } : it));
  const res = w.run('battle:apply', { id: rep.id });
  assert.equal(res.data.battle.applied, true);
  assert.equal(w.s.items.find((x) => x.id === w.u1.id).commandId, w.special.id, 'uygulama bagi degistirmez');
});

test('6.4, 11.4: delege fronts ile de catisma acamaz', () => {
  const w = chain();
  assert.throws(() => w.run('battle:simulate', { sideA: [w.u1.id], sideB: [w.f1.id], fronts: { a: w.army.id } }, w.ctx, w.del), OpError);
  assert.throws(() => w.run('battle:simulate', { sideA: [w.u1.id], sideB: [w.f1.id], fronts: { a: w.army.id } }, w.ctx,
    makeProfile({ username: 'goz', role: 'observer', passHash: 'x' })), OpError);
});

// ---------------------------------------------------------------- 6.15

test('6.15: buyuk catismada "Harita degisti" nedenini soyler; kucukte bugunku metin', () => {
  const input = (n) => ({ sides: [{ units: Array.from({ length: n }, (_, i) => ({ itemId: `a${i}` })) }, { units: [{ itemId: 'b' }] }], seed: 1 });
  const err = (n) => {
    try { readyReport(input(n), {})({ ...input(n), seed: 2 }); } catch (e) { return [e.message, e.messageEn]; }
    return null;
  };
  assert.deepEqual(err(40), ['Harita değişti, yeniden simüle edin', 'The map changed, simulate again']);
  assert.deepEqual(err(41), [
    'Harita değişti. Hesap sürerken komitede bir değişiklik yapıldı; yeniden simüle edin',
    'The map changed. The committee changed while the battle was being calculated; simulate again',
  ]);
});
