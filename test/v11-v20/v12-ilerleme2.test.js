// SPEC-v12 "ilerleme2" kolu (bolum 3 madde 1, 2, 3): destek ikonlari cepheyi izler, denizin cevresinden dolasma,
// "Deniz dogrudan atesi keser" denge ayari.
// Kurgusal Model BM kriz oyunu: birlik kartlari oyun puanidir, gercek dunya silah verisi yoktur.
// Bolumler: saf plan (shared/advance.js 3. gecis), yol arama (server/terrain.js landPath / landRoute; ag yok, sahte su),
// on adim (server/war-runner.js checkAdvancePaths), sunucu raporu, sema, animasyon, motor (deniz kurali ve esdegerlik),
// canli sunucuda delege ve gozlemci gorunumu, istemci.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { registerHooks } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { io as ioc } from 'socket.io-client';
import {
  planAdvance, classifyUnit, advanceOutlook, advanceNotes, seaNotes, advanceExposure, exposureNotes, waterBlocks,
  ADVANCE_MIN_KM, ADVANCE_MAX_KM, ADVANCE_FOLLOW_SHARE, ADVANCE_FOLLOW_BACK_KM, ADVANCE_VIA_MAX, ADVANCE_WATER_KM, STAY_REASONS,
} from '../../shared/advance.js';
import { haversineKm, DEFAULT_BALANCE, BALANCE_LIMITS, BALANCE_INTEGER, normalizeBalance as engineBalance } from '../../shared/strike.js';
import { simulateBattle, SEA_BLOCK_KM } from '../../shared/combat.js';
import { defaultScores } from '../../shared/units.js';
import { fxTimeline, fxView, FX_MARCH_MS } from '../../shared/battlefx.js';
import { normalizeBattle, normalizeBalance, storedBalance, BALANCE_DEFAULTS, BALANCE_LIMITS as SCHEMA_LIMITS } from '../../shared/schema.js';
import { createTerrain, landPath, PATH_ZOOM, ROUTE_CELL_KM } from '../../server/terrain.js';
import { applyOp, newSessionData, makeProfile, battleSides, battleInput } from '../../server/ops.js';
import { createWarRunner, checkAdvancePaths } from '../../server/war-runner.js';
import { terrainForBattle, buildFullState } from '../../server/realtime.js';
import { startServer } from '../../server/index.js';
import { filterStateFor } from '../../shared/visibility.js';
import { bariyer } from '../yardimcilar/bekle.js';
import { v45Rules } from '../yardimcilar/eski-denge.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const KM = 111.19; // ekvatorda bir derece (km)
const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';

const card = (id, category, over = {}) => ({
  id, name: id, category, scores: defaultScores(category), multiplier: 1, rangeKm: null, targets: null, ...over,
});
const TYPES = [
  card('inf', 'infantry'), card('tank', 'tank'), card('how', 'artillery'), card('ship', 'warship'), card('jet', 'fighter'),
  card('sam', 'sam'), card('radar', 'radar'), card('hq', 'hq'), card('log', 'logistics'), card('ew', 'ew'),
  card('post', 'hq', { rangeKm: 1 }),
];
const lines = (spec) => Object.entries(spec).map(([typeId, count]) => ({ typeId, count }));
// Ekvator uzerinde, dogu yonunde km kadar otede bir birim (north: kuzeye kayma, km)
const unit = (itemId, km, spec, extra = {}) => ({
  itemId, title: itemId, factionId: `f${itemId[0]}`, lat: (extra.north || 0) / KM, lng: km / KM, lines: lines(spec),
  ...(extra.fort ? { fort: extra.fort } : {}), ...(extra.reserve ? { reserve: true } : {}),
});
const sidesOf = (a, b, postureA = 'attack', postureB = 'defend') => [{ key: 'A', posture: postureA, units: a }, { key: 'B', posture: postureB, units: b }];
const plan = (a, b, opts = {}) => planAdvance({
  sides: sidesOf(a, b, opts.postureA, opts.postureB), unitTypes: TYPES, blocked: opts.blocked, routes: opts.routes, maxKm: opts.maxKm,
});
const gapOf = (p, id, other) => haversineKm(p.positions.get(id), p.positions.get(other));
const moveOf = (p, id) => p.moves.find((m) => m.itemId === id);

// ================================================================ 1. destek ikonlari cepheyi izler

test('sinif: yalniz karargah, ikmal ya da EH satiri tasiyan ikon izler; karisik ikon bugunku sinifinda kalir', () => {
  const types = new Map(TYPES.map((u) => [u.id, u]));
  const cls = (spec) => classifyUnit(unit('x', 0, spec), types);
  assert.deepEqual([cls({ hq: 1 }).follow, cls({ hq: 1 }).cover, cls({ hq: 1 }).kind], [true, 50, 'fixed']);
  assert.deepEqual([cls({ log: 4 }).follow, cls({ log: 4 }).cover], [true, 30]);
  assert.deepEqual([cls({ ew: 2 }).follow, cls({ ew: 2 }).cover], [true, 80]);
  assert.deepEqual([cls({ hq: 1, log: 3, ew: 1 }).follow, cls({ hq: 1, log: 3, ew: 1 }).cover], [true, 30], 'en kisa kapsama menzili');
  assert.equal(cls({ post: 1 }).cover, 1, 'kartta yazan menzil');
  // Karisik ikonlar: mevcut siniflandirma gecerli, izleme yok
  assert.deepEqual([cls({ inf: 100, hq: 1 }).kind, cls({ inf: 100, hq: 1 }).follow], ['manoeuvre', false]);
  assert.deepEqual([cls({ how: 6, log: 2 }).kind, cls({ how: 6, log: 2 }).follow], ['support', false]);
  for (const spec of [{ hq: 1, sam: 2 }, { ew: 1, radar: 1 }, { hq: 1, jet: 4 }, { log: 2, ship: 1 }, { sam: 4 }, { radar: 1 }, { jet: 8 }, { ship: 2 }]) {
    assert.deepEqual([cls(spec).kind, cls(spec).follow], ['fixed', false], JSON.stringify(spec));
  }
  assert.equal(cls({ hq: 0, inf: 0 }).follow, false, 'sayisi 0 satir sayilmaz');
  assert.equal(cls({ hq: 1, inf: 0 }).follow, true);
});

test('izleme: ilerleyen ikon kapsama disina dusunce karargah menzilin yuzde 80\'ine kadar ilerler; ayri isaret (follow)', () => {
  const p = plan([unit('a1', 0, { inf: 800 }), unit('a2', -10, { hq: 1 })], [unit('b1', 120, { inf: 800 })]);
  assert.deepEqual(p.moves.map((m) => m.itemId), ['a1', 'a2']);
  const hq = moveOf(p, 'a2');
  assert.equal(hq.follow, true);
  assert.equal(hq.targetId, 'a1', 'targetId izledigi dost ikon');
  const keep = 50 * ADVANCE_FOLLOW_SHARE;
  assert.ok(Math.abs(gapOf(p, 'a2', 'a1') - keep) < 0.01, `karargah ile tugay arasi ${gapOf(p, 'a2', 'a1')}`);
  assert.ok(Math.abs(hq.gapKm - keep) < 0.01 && Math.abs(hq.km - (129 - keep)) < 0.2, `${hq.km} km, kalan ${hq.gapKm}`);
  assert.equal('follow' in moveOf(p, 'a1'), false, 'muharebe ikonu isaret tasimaz');
  assert.ok(gapOf(p, 'a2', 'b1') > gapOf(p, 'a1', 'b1') + ADVANCE_FOLLOW_BACK_KM, 'cephenin gerisinde');
  assert.equal(ADVANCE_FOLLOW_SHARE, 0.8);
  // Ayni girdi ayni plan
  const again = plan([unit('a1', 0, { inf: 800 }), unit('a2', -10, { hq: 1 })], [unit('b1', 120, { inf: 800 })]);
  assert.deepEqual(again.moves, p.moves);
  // Ikmal 30 km, EH 80 km menzilli: her biri kendi menzilinin yuzde 80'ine
  const mix = plan([unit('a1', 0, { inf: 800 }), unit('a2', -5, { log: 4 }, { north: 3 }), unit('a3', -5, { ew: 2 }, { north: -3 })], [unit('b1', 150, { inf: 800 })]);
  assert.ok(Math.abs(gapOf(mix, 'a2', 'a1') - 24) < 0.01, `ikmal ${gapOf(mix, 'a2', 'a1')}`);
  assert.ok(Math.abs(gapOf(mix, 'a3', 'a1') - 64) < 0.01, `EH ${gapOf(mix, 'a3', 'a1')}`);
  assert.ok(mix.moves.filter((m) => m.follow).length === 2);
});

test('izleme: ilerleyenler zaten kapsamadaysa, kimse ilerlemediyse ya da kuvvet Taarruzda degilse destek ikonu oynamaz', () => {
  // Tugay 29 km ilerler, karargahla arasi 39 km: 50 km'lik komuta alaninin icinde
  const near = plan([unit('a1', 0, { inf: 800 }), unit('a2', -10, { hq: 1 })], [unit('b1', 30, { inf: 800 })]);
  assert.deepEqual(near.moves.map((m) => m.itemId), ['a1']);
  assert.equal(near.stayed.length, 0, 'gerek yoksa neden de yazilmaz');
  // Kimse ilerlemedi (tugay zaten temasta): karargah ne kadar uzakta olursa olsun kalir
  const still = plan([unit('a1', 0, { inf: 800 }), unit('a2', -200, { hq: 1 })], [unit('b1', 0.8, { inf: 800 })]);
  assert.equal(still.moves.length, 0);
  // Savunan kuvvetin karargahi oynamaz; iki yan da Taarruzdaysa ikisininki de izler
  const def = plan([unit('a1', 0, { inf: 800 })], [unit('b1', 120, { inf: 800 }), unit('b2', 260, { hq: 1 })]);
  assert.deepEqual(def.moves.map((m) => m.itemId), ['a1']);
  const both = plan([unit('a1', 0, { inf: 800 }), unit('a2', -100, { hq: 1 })], [unit('b1', 200, { inf: 800 }), unit('b2', 300, { hq: 1 })], { postureA: 'attack', postureB: 'attack' });
  assert.deepEqual(both.moves.filter((m) => m.follow).map((m) => m.itemId).sort(), ['a2', 'b2']);
  for (const [f, lead, foe] of [['a2', 'a1', 'b1'], ['b2', 'b1', 'a1']]) {
    assert.ok(Math.abs(gapOf(both, f, lead) - 40) < 0.01, `${f} ${gapOf(both, f, lead)}`);
    assert.ok(gapOf(both, f, foe) > gapOf(both, lead, foe) + ADVANCE_FOLLOW_BACK_KM);
  }
});

test('izleme: tahkimatli ikon kalir (fort), hava savunma, radar, gemi, ucak ve karisik ikon sabit; 300 km siniri ve deniz aynen', () => {
  const a = [
    unit('a1', 0, { inf: 800 }), unit('a2', -10, { hq: 1 }, { fort: 'trench' }), unit('a3', -10, { sam: 4 }, { north: 5 }),
    unit('a4', -10, { radar: 1 }, { north: 10 }), unit('a5', -10, { jet: 8 }, { north: 15 }), unit('a6', -10, { hq: 1, sam: 2 }, { north: 20 }),
    unit('a7', -10, { ship: 2 }, { north: 25 }),
  ];
  const p = plan(a, [unit('b1', 150, { inf: 800 })]);
  assert.deepEqual(p.moves.map((m) => m.itemId), ['a1']);
  assert.deepEqual(p.stayed.map((x) => [x.itemId, x.reason]), [['a2', 'fort']], 'yalniz tahkimatli karargah nedeniyle yazilir');
  assert.ok(Math.abs(p.stayed[0].km - 119) < 0.5 && p.stayed[0].targetId === 'a1');
  // 300 km siniri: karargah 380 km geride, 311 km ilerlemesi gerekirdi
  const far = plan([unit('a1', 0, { inf: 800 }), unit('a2', -380, { hq: 1 })], [unit('b1', 30, { inf: 800 })]);
  assert.deepEqual(far.moves.map((m) => m.itemId), ['a1']);
  assert.deepEqual(far.stayed.map((x) => [x.itemId, x.reason]), [['a2', 'far']]);
  assert.ok(far.stayed[0].km > ADVANCE_MAX_KM);
  // Deniz engeli bildirilen destek ikonu ilerlemez (stayed water); dolasma yolu varsa via ile ilerler
  const args = [[unit('a1', 0, { inf: 800 }), unit('a2', -10, { hq: 1 })], [unit('b1', 120, { inf: 800 })]];
  const wet = plan(...args, { blocked: { a2: { waterKm: 7, endWater: false, noRoute: true } } });
  assert.deepEqual(wet.moves.map((m) => m.itemId), ['a1']);
  assert.deepEqual(wet.stayed.map((x) => [x.itemId, x.reason, x.waterKm, x.noRoute]), [['a2', 'water', 7, true]]);
  const to = moveOf(plan(...args), 'a2').to;
  const round = plan(...args, { routes: { a2: { to, via: [{ lat: 0.2, lng: 0.3 }], km: 111.4 } } });
  assert.deepEqual([moveOf(round, 'a2').follow, moveOf(round, 'a2').km, moveOf(round, 'a2').via], [true, 111.4, [{ lat: 0.2, lng: 0.3 }]]);
});

test('izleme: cephenin gerisinde kalir (kisa menzilli karargah one gecmez), iki destek ikonu ust uste konmaz, en uzaktaki ikonu izler', () => {
  // Komuta alani 1 km: yuzde 80 kurali karargahi tugayin 0,8 km gerisine koyardi (karsi ikona 1,8 km). Cephe gerisi
  // kurali kazanir: karsi ikona, en ondeki dost ikondan en az 2 km daha uzak
  const short = plan([unit('a1', 0, { inf: 800 }), unit('a2', -10, { post: 1 })], [unit('b1', 60, { inf: 800 })]);
  const post = moveOf(short, 'a2');
  assert.ok(post && post.follow, 'ilerledi');
  const lead = gapOf(short, 'a1', 'b1');
  assert.ok(gapOf(short, 'a2', 'b1') >= lead + ADVANCE_FOLLOW_BACK_KM - 1e-6, `karsi ikona ${gapOf(short, 'a2', 'b1')} km, tugay ${lead} km`);
  assert.ok(gapOf(short, 'a2', 'b1') < lead + ADVANCE_FOLLOW_BACK_KM + 2, 'gereginden fazla da geride kalmaz');
  // Ayni noktadan cikan iki karargah ayni noktaya konmaz
  const twin = plan([unit('a1', 0, { inf: 800 }), unit('a2', -10, { hq: 1 }), unit('a3', -10, { hq: 1 })], [unit('b1', 120, { inf: 800 })]);
  assert.equal(twin.moves.filter((m) => m.follow).length, 2);
  assert.ok(gapOf(twin, 'a2', 'a3') >= ADVANCE_MIN_KM - 1e-6, `aralik ${gapOf(twin, 'a2', 'a3')}`);
  for (const id of ['a2', 'a3']) assert.ok(gapOf(twin, id, 'a1') <= 50, `${id} tugayi kapsiyor`);
  // Iki ilerleyen ikon: en uzaktaki (dogudaki) menzilde tutulur
  const two = plan(
    [unit('a1', 0, { inf: 800 }), unit('a2', 10, { inf: 800 }, { north: 5 }), unit('a3', -20, { hq: 1 })],
    [unit('b1', 80, { inf: 800 }), unit('b2', 200, { inf: 800 }, { north: 5 })],
  );
  const hq = moveOf(two, 'a3');
  assert.ok(hq.follow);
  const far = ['a1', 'a2'].reduce((best, id) => (haversineKm(two.positions.get(id), unit('a3', -20, {})) > haversineKm(two.positions.get(best), unit('a3', -20, {})) ? id : best), 'a1');
  assert.equal(hq.targetId, far);
  assert.ok(Math.abs(gapOf(two, 'a3', far) - 40) < 0.01);
  // Ihtiyat karsi ikonu cephe sayilmaz (M-1 ile ayni kural), plan cokmez
  const res = plan([unit('a1', 0, { inf: 800 }), unit('a2', -10, { hq: 1 })], [unit('b1', 120, { inf: 800 }), unit('b2', 60, { inf: 800 }, { reserve: true })]);
  assert.ok(moveOf(res, 'a2').follow);
});

test('izleme: onizleme ile sunucu ayni plani kurar; rapor notu ayri satir ("Cepheyi izledi"), iki dilli', () => {
  const a = [unit('a1', 0, { inf: 800 }), unit('a2', -10, { hq: 1 }), unit('a3', -12, { log: 3 }, { north: 4 })];
  const b = [unit('b1', 120, { inf: 800 })];
  const p = plan(a, b);
  const look = advanceOutlook({ sides: sidesOf(a, b), unitTypes: TYPES });
  assert.deepEqual(look.plan.moves, p.moves);
  assert.equal(look.units.get('a2').move.follow, true);
  assert.equal(look.units.get('a2').silent, false, 'karargah "ates edemez" uyarisina girmez');
  const notes = advanceNotes(p, (id) => ({ a1: 'A Tugayı', a2: 'Karargâh', a3: 'İkmal Kolu', b1: 'B Tugayı' })[id]);
  assert.equal(notes.length, 2);
  assert.match(notes[0].tr, /^İlerleme: A Tugayı, 119 km ilerledi; B Tugayı ile arasında 0,9\d km kaldı\.$/, 'muharebe ikonunun notu eskisiyle ayni');
  assert.match(notes[1].tr, /^Cepheyi izledi: Karargâh \(8\d(,\d)? km\), İkmal Kolu \(10\d(,\d)? km\)\. Karargâh, ikmal ve elektronik harp ikonları ilerleyen birlikleri kapsama alanında tutacak kadar ilerler, cephenin gerisinde kalır\.$/);
  assert.match(notes[1].en, /^Followed the front: Karargâh \(8\d(\.\d)? km\), İkmal Kolu \(10\d(\.\d)? km\)\. Headquarters, logistics and electronic warfare icons move up just enough/);
  assert.equal(notes.some((n) => n.warn), false);
  // Gorunurluk uyarisi (GV-2): izleyen ikonu gorup izledigi dost ikonu goremeyen taraf; metin "izledigi" der
  const items = [{ id: 'a1', layerId: 'gizli' }, { id: 'a2', layerId: 'acik' }, { id: 'b1', layerId: 'acik' }];
  const layers = [{ id: 'gizli', visibility: { mode: 'admin' } }, { id: 'acik', visibility: { mode: 'public' } }];
  const profiles = [{ id: 'p1', role: 'delegate', displayName: 'Kabine' }, { id: 'p0', role: 'admin' }];
  const exposed = advanceExposure(p.moves, { items, layers, profiles });
  assert.deepEqual(exposed, [{ itemId: 'a2', targetId: 'a1', viewers: ['p1'], follow: true }]);
  const [warn] = exposureNotes(exposed, (id) => ({ a1: 'A Tugayı', a2: 'Karargâh' })[id], () => 'Kabine');
  assert.ok(warn.warn === true && warn.tr.includes('Karargâh ikonunu Kabine görüyor ama izlediği A Tugayı ikonunu görmüyor'), warn.tr);
  assert.ok(warn.en.includes('Kabine can see Karargâh but not the icon it follows, A Tugayı'), warn.en);
});

// ================================================================ 2. denizin cevresinden dolasma

// Sahte su: ekvatorda bir korfez. Bati-dogu 20-30 km arasi, guneyden kuzeye 40 km'ye kadar deniz; kuzeyi kara
const bay = (p) => { const x = p.lng * KM; const y = p.lat * KM; return x > 20 && x < 30 && y < 40 && y > -200; };
const P = (x, y) => ({ lat: y / KM, lng: x / KM });
const lengthOf = (pts) => pts.slice(1).reduce((n, q, i) => n + haversineKm(pts[i], q), 0);
// Bir yolun butun parcalari ilerleme kuralini (2 km) geciyor mu
function routeDry(pts, wet, approx = false) {
  for (let i = 1; i < pts.length; i++) {
    const km = haversineKm(pts[i - 1], pts[i]);
    const n = Math.max(2, Math.ceil(km / 0.25) + 1);
    let run = 0;
    let best = 0;
    for (let k = 0; k < n; k++) {
      const f = k / (n - 1);
      const w = wet({ lat: pts[i - 1].lat + (pts[i].lat - pts[i - 1].lat) * f, lng: pts[i - 1].lng + (pts[i].lng - pts[i - 1].lng) * f });
      run = w ? run + 1 : 0;
      best = Math.max(best, run);
    }
    if (best * (km / (n - 1)) > (approx ? 5 : ADVANCE_WATER_KM) + 0.5) return false;
  }
  return true;
}

test('landPath: korfezin cevresinden en kisa kara yolu; ayni girdi ayni yol; ara noktalar sinirli ve 6 hane', () => {
  const from = P(5, 0);
  const to = P(45, 0);
  const r = landPath(from, to, bay);
  assert.ok(r, 'yol bulundu');
  assert.ok(r.via.length >= 1 && r.via.length <= ADVANCE_VIA_MAX, `${r.via.length} ara nokta`);
  for (const p of r.via) assert.ok(String(p.lat).split('.')[1].length <= 6 && String(p.lng).split('.')[1].length <= 6);
  const pts = [from, ...r.via, to];
  assert.ok(Math.abs(r.km - lengthOf(pts)) < 0.02, 'km yolun uzunlugu');
  // Kuzey ucundan dolasir: en kisa olasi yol iki koseden gecer (yaklasik 2 x 42,7 + 10 = 95 km); kaba izgara biraz uzatir
  assert.ok(r.km > 90 && r.km < 112, `yol ${r.km} km`);
  assert.ok(Math.max(...r.via.map((p) => p.lat * KM)) >= 38, 'korfezin kuzey ucuna cikar');
  assert.equal(routeDry(pts, bay), true, 'hicbir parcada 2 km\'den uzun su yok');
  assert.deepEqual(landPath(from, to, bay), r, 'belirlenimci');
  assert.deepEqual(landPath({ ...from }, { ...to }, (p) => bay(p)), r);
  assert.equal(ROUTE_CELL_KM, 5);
});

test('landPath: yol yoksa, sinir asilirsa, varis sudaysa ya da butce biterse null; kara yolu zaten aciksa dolasma yok', () => {
  const from = P(5, 0);
  const to = P(45, 0);
  // Bogaz: kuzey-guney boyunca kesintisiz deniz
  const strait = (p) => { const x = p.lng * KM; return x > 20 && x < 30; };
  assert.equal(landPath(from, to, strait), null, 'cevresinden dolasilamaz');
  assert.equal(landPath(from, to, bay, { maxKm: 80 }), null, 'yol 80 km sinirini asiyor');
  assert.ok(landPath(from, to, bay, { maxKm: 120 }), '120 km sinirina sigar');
  assert.equal(landPath(from, P(25, 0), bay), null, 'varis denizde');
  assert.equal(landPath(from, to, () => false), null, 'duz yol zaten kara: ara nokta yok');
  assert.equal(landPath(from, to, bay, { maxExpand: 5 }), null, 'dugum butcesi');
  assert.equal(landPath(from, to, bay, { shouldStop: () => true, maxExpand: 100000 }), null, 'sure butcesi');
  assert.equal(landPath(from, from, bay), null);
  assert.equal(landPath({ lat: NaN, lng: 0 }, to, bay), null);
  assert.equal(landPath(from, to, null), null);
  // 2 km'den dar su engel degildir: dolasmaya gerek yok (duz yol gecer)
  const creek = (p) => { const x = p.lng * KM; return x > 20 && x < 21.5; };
  assert.equal(landPath(from, to, creek), null);
  // Cikis noktasi kiyida suya dusmus olsa da yol aranir
  const shore = landPath(P(20.4, 0), to, bay);
  assert.ok(shore && shore.via.length >= 1, 'cikis suda');
  // Yaklasik denetim (yalniz poligon): esik 5 km, varis "suda" gorunse de aranir
  const wide = landPath(from, to, bay, { approx: true });
  assert.ok(wide && routeDry([from, ...wide.via, to], bay, true));
});

// ---- sahte doseme ve ulke poligonu (ag yok)
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(buf) { let c = 0xffffffff; for (const b of buf) c = CRC[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
const pixelLat = (y, z) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** z))) * 180) / Math.PI;
const pixelLng = (x, z) => (x / 2 ** z) * 360 - 180;
function terrariumTile(z, tx, ty, heightAt) {
  const raw = Buffer.alloc((256 * 3 + 1) * 256);
  for (let py = 0; py < 256; py++) {
    const lat = pixelLat(ty + (py + 0.5) / 256, z);
    const row = py * (256 * 3 + 1) + 1;
    for (let px = 0; px < 256; px++) {
      const v = heightAt(lat, pixelLng(tx + (px + 0.5) / 256, z)) + 32768;
      raw[row + px * 3] = Math.floor(v / 256);
      raw[row + px * 3 + 1] = Math.floor(v % 256);
      raw[row + px * 3 + 2] = Math.floor((v % 1) * 256);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(256, 0);
  ihdr.writeUInt32BE(256, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr), pngChunk('IDAT', zlib.deflateSync(raw)), pngChunk('IEND', Buffer.alloc(0)),
  ]);
}
function fakeFetch(heightAt) {
  const urls = [];
  const fn = async (url) => {
    urls.push(url);
    const m = /\/terrarium\/(\d+)\/(\d+)\/(\d+)\.png$/.exec(url);
    assert.ok(m, url);
    const buf = terrariumTile(Number(m[1]), Number(m[2]), Number(m[3]), heightAt);
    return { status: 200, arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length) };
  };
  fn.urls = urls;
  return fn;
}
// Kuzeyi kapali korfez: 33,00-33,13 boylamlari arasinda, 37,3 enleminin guneyinde deniz; kuzeyde iki yaka birlesir
const GULF = {
  type: 'FeatureCollection',
  features: [{
    type: 'Feature',
    geometry: { type: 'Polygon', coordinates: [[[30, 30], [33, 30], [33, 37.3], [33.13, 37.3], [33.13, 30], [36, 30], [36, 40], [30, 40], [30, 30]]] },
  }],
};
const gulfHeight = (lat, lng) => (lng > 33 && lng < 33.13 && lat < 37.3 ? -40 : 120);
const at = (lng, lat = 37) => ({ lat, lng });

test('landRoute: yukseklik dosemeleriyle korfezin cevresinden dolasir (yakinlik 8); pathWater duz yolu keser', async () => {
  const fetchImpl = fakeFetch(gulfHeight);
  const ter = createTerrain({ fetchImpl, cities: [], countries: GULF });
  const from = at(32.9);
  const to = at(33.25);
  const straight = await ter.pathWater(from, to);
  assert.equal(waterBlocks(straight), true, 'duz yolda 11,5 km deniz');
  const r = await ter.landRoute(from, to);
  assert.ok(r, 'yol bulundu');
  assert.equal(r.approx, false);
  assert.ok(r.via.length >= 1 && r.via.length <= ADVANCE_VIA_MAX);
  assert.ok(Math.max(...r.via.map((p) => p.lat)) > 37.28, 'korfezin kuzey ucundan gecer');
  const direct = haversineKm(from, to);
  assert.ok(r.km > direct + 30 && r.km < 110, `duz ${direct.toFixed(1)} km, dolasarak ${r.km} km`);
  // Bulunan yolun her parcasi ayni su olcusuyle (pathWater) gecilebilir
  const pts = [from, ...r.via, to];
  for (let i = 1; i < pts.length; i++) assert.equal(waterBlocks(await ter.pathWater(pts[i - 1], pts[i])), false, `parca ${i}`);
  assert.ok(fetchImpl.urls.every((u) => u.includes(`/terrarium/${PATH_ZOOM}/`)));
  assert.deepEqual(await ter.landRoute(from, to), r, 'ayni girdi ayni yol');
  // Sinir: 60 km'ye sigmaz
  assert.equal(await ter.landRoute(from, to, { maxKm: 60 }), null);
  assert.equal(await ter.landRoute({ lat: NaN, lng: 0 }, to), null);
});

test('landRoute: ag yokken yalniz ulke poligonu (approx); poligon da yoksa null; boydan boya bogazda yol yok', async () => {
  const down = async () => { throw new Error('ag yok'); };
  const ter = createTerrain({ fetchImpl: down, cities: [], countries: GULF });
  const r = await ter.landRoute(at(32.9), at(33.25));
  assert.ok(r && r.approx === true && r.via.length >= 1, 'poligonla bulundu');
  assert.ok(Math.max(...r.via.map((p) => p.lat)) > 37.28);
  // Dogrudan yaklasik istenirse ag hic denenmez
  const fetchImpl = fakeFetch(gulfHeight);
  const fast = createTerrain({ fetchImpl, cities: [], countries: GULF });
  const quick = await fast.landRoute(at(32.9), at(33.25), { approx: true });
  assert.ok(quick && quick.approx === true);
  assert.equal(fetchImpl.urls.length, 0);
  const none = createTerrain({ fetchImpl: down, cities: [], countriesPath: path.join(os.tmpdir(), 'nomos-yok-boyle-dosya.geojson') });
  assert.equal(await none.landRoute(at(32.9), at(33.25)), null);
  const box = (w, s, e, n) => ({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] } });
  const strait = createTerrain({ fetchImpl: down, cities: [], countries: { type: 'FeatureCollection', features: [box(30, 30, 33, 40), box(33.13, 30, 36, 40)] } });
  assert.equal(await strait.landRoute(at(32.9), at(33.25)), null, 'iki ulke arasinda kara yolu yok');
});

test('checkAdvancePaths: denize takilan yuruyus icin dolasma yolu aranir; bulunursa ikon takilmaz, bulunamazsa noRoute', async () => {
  const a = [unit('a1', 0, { inf: 5 }), unit('a2', -3, { inf: 5 }, { north: 8 })];
  const b = [unit('b1', 40, { inf: 5 })];
  const planOf = (blocked, routes) => plan(a, b, { blocked, routes });
  const clear = { waterKm: 0, endWater: false, approx: false };
  const wetFor = (from) => (from.lng === 0 && from.lat === 0 ? { waterKm: 9, endWater: false, approx: false } : clear);
  const asked = [];
  const found = await checkAdvancePaths({
    planOf,
    pathWater: async (from) => wetFor(from),
    landRoute: async (from, to, opts) => { asked.push({ from, to, opts }); return { via: [{ lat: 0.3, lng: 0.2 }], km: 77.7, approx: false }; },
  });
  assert.deepEqual(found.blocked, {});
  assert.equal(found.approx, false);
  assert.deepEqual(Object.keys(found.routes), ['a1']);
  assert.deepEqual(found.routes.a1.via, [{ lat: 0.3, lng: 0.2 }]);
  assert.equal(asked.length, 1, 'yalniz denize takilan yol icin arandi');
  assert.ok(asked[0].opts.approx === false && asked[0].opts.waitMs > 0 && asked[0].opts.budgetMs > 0 && asked[0].opts.budgetMs <= 1500);
  const final = planOf(found.blocked, found.routes);
  const m = moveOf(final, 'a1');
  assert.deepEqual([m.km, m.via], [77.7, [{ lat: 0.3, lng: 0.2 }]], 'km yol uzunlugu, via ara noktalar');
  assert.deepEqual(found.routes.a1.to, m.to, 'yol planin sectigi varis noktasi icin');
  assert.equal('via' in moveOf(final, 'a2'), false);
  // Yol bulunamadi: bugunku gibi takilir, kayit noRoute tasir
  const none = await checkAdvancePaths({ planOf, pathWater: async (from) => wetFor(from), landRoute: async () => null });
  assert.deepEqual(none.blocked, { a1: { waterKm: 9, endWater: false, noRoute: true } });
  assert.equal('routes' in none, false, 'yol yoksa donen nesne eskisiyle ayni alanlari tasir');
  assert.deepEqual(planOf(none.blocked).stayed.map((x) => [x.itemId, x.reason, x.noRoute]), [['a1', 'water', true]]);
  // Arama hata verirse ikon yine takilir; landRoute verilmezse hic aranmaz (noRoute yok: eski davranis birebir)
  const thrown = await checkAdvancePaths({ planOf, pathWater: async (from) => wetFor(from), landRoute: async () => { throw new Error('bozuk'); } });
  assert.deepEqual(thrown.blocked, { a1: { waterKm: 9, endWater: false, noRoute: true } });
  const old = await checkAdvancePaths({ planOf, pathWater: async (from) => wetFor(from) });
  assert.deepEqual(old, { blocked: { a1: { waterKm: 9, endWater: false } }, approx: false });
  // Varis noktasi kesin olarak suda: dolasmak bir sey degistirmez, aranmaz
  let calls = 0;
  const end = await checkAdvancePaths({ planOf, pathWater: async () => ({ waterKm: 0.4, endWater: true, approx: false }), landRoute: async () => { calls += 1; return null; } });
  assert.equal(calls, 0);
  assert.equal(end.blocked.a1.endWater, true);
  assert.equal('noRoute' in end.blocked.a1, false);
  // 300 km sinirini asan yol kullanilmaz (plan "far" der); yaklasik bulunan yol raporu "yaklasik" yapar
  const long = await checkAdvancePaths({ planOf, pathWater: async (from) => wetFor(from), landRoute: async () => ({ via: [{ lat: 1, lng: 1 }], km: 320, approx: true }) });
  assert.equal(long.approx, true);
  assert.deepEqual(planOf(long.blocked, long.routes).stayed.map((x) => [x.itemId, x.reason]), [['a1', 'far']]);
  // Sure bittiyse arama yapilmaz (yaklasik denetime dusen yol icin de)
  let late = 0;
  const slow = await checkAdvancePaths({
    planOf, waitMs: 20,
    pathWater: (from, to, opts) => (opts && opts.approx ? Promise.resolve({ waterKm: 9, endWater: false, approx: true }) : new Promise(() => {})),
    landRoute: async () => { late += 1; return { via: [{ lat: 0.3, lng: 0.2 }], km: 50 }; },
  });
  assert.equal(late, 0);
  assert.deepEqual(Object.keys(slow.blocked).sort(), ['a1', 'a2']);
});

// ---- sunucu

const r6 = (v) => Math.round(v * 1e6) / 1e6;
const pt = (km, north = 0) => ({ type: 'Point', coordinates: [r6(km / KM), r6(north / KM)] });
const posOf = (it) => ({ lat: it.geometry.coordinates[1], lng: it.geometry.coordinates[0] });
function world() {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'İlerleme 2', admin });
  const run = (kind, payload = {}, ctx = { simulate: simulateBattle }) => applyOp(s, admin, { kind, ...payload }, ctx);
  const layer = run('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).data.layer;
  const fa = run('faction:create', { faction: { name: 'Kuzey', color: '#2563eb' } }).data.faction;
  const fb = run('faction:create', { faction: { name: 'Güney', color: '#c2410c' } }).data.faction;
  run('faction:relation', { a: fa.id, b: fb.id, relation: 'hostile' });
  const type = (name, category) => run('unitType:create', { unitType: { name, category } }).data.unitType;
  const inf = type('Piyade', 'infantry');
  const how = type('Obüs', 'artillery');
  const hq = type('Karargâh', 'hq');
  const ship = type('Firkateyn', 'warship');
  const mk = (title, faction, km, forces, extra = {}) => run('item:create', {
    item: { type: 'marker', layerId: layer.id, title, factionId: faction.id, geometry: pt(km, extra.north || 0), forces, ...(extra.fort ? { fort: extra.fort } : {}) },
  }).data.item;
  const live = (it) => s.items.find((x) => x.id === it.id);
  return { s, admin, run, layer, fa, fb, inf, how, hq, ship, mk, live };
}
const flatRec = (p, q) => ({
  available: true, distanceKm: Math.round(haversineKm(p, q) * 100) / 100, elevA: 100, elevB: 100, slopeDeg: 0, losClear: true, losPartial: false,
  losShare: 1, ruggedA: 0, ruggedB: 0, urbanA: false, urbanB: false, waterA: false, waterB: false, waterKm: 0,
});
const lossOf = (rep, i) => rep.sides[i].units.reduce((n, u) => n + u.lines.reduce((m, l) => m + (l.before - l.after), 0), 0);
const stripped = (rep) => { const { id, createdAt, ...rest } = rep; return rest; };

test('on adim: denizin cevresinden dolasan ikon; rapor via ve yol uzunlugu tasir, karargah cepheyi izler, uygulayinca varis ayni', async () => {
  const w = world();
  const a1 = w.mk('Kıyı Tugayı', w.fa, 0, [{ typeId: w.inf.id, count: 500 }]);
  const hq = w.mk('Kolordu Karargâhı', w.fa, -70, [{ typeId: w.hq.id, count: 1 }]);
  const b = w.mk('B Ordusu', w.fb, 30, [{ typeId: w.inf.id, count: 500 }]);
  const VIA = [{ lat: 0.27, lng: 0.09 }, { lat: 0.27, lng: 0.2 }];
  const calls = { route: [], pair: [] };
  const war = {
    simulateBattle, worker: false,
    pairTerrain: async (p, q) => { calls.pair.push([p, q]); return flatRec(p, q); },
    pathWater: async (from) => (from.lng === 0 && from.lat === 0 ? { distanceKm: 29, waterKm: 11.5, endWater: false, approx: false } : { distanceKm: 40, waterKm: 0, endWater: false, approx: false }),
    landRoute: async (from, to) => { calls.route.push({ from, to }); return { via: VIA, km: 84.2, approx: false }; },
  };
  const op = { kind: 'battle:simulate', sideA: [a1.id, hq.id], sideB: [b.id], rounds: 4, seed: 4, advance: true };
  const ctx = {};
  await createWarRunner().prepare({ s: w.s, sid: 'dolas', op, ctx, war, terrainForBattle });
  assert.deepEqual(ctx.advanceBlocked, {});
  assert.deepEqual(Object.keys(ctx.advanceRoutes), [a1.id]);
  assert.equal(calls.route.length, 1);
  const rep = applyOp(w.s, w.admin, op, ctx).data.battle;
  assert.deepEqual(rep.moves.map((m) => m.itemId), [a1.id, hq.id]);
  const m = rep.moves[0];
  assert.equal(m.km, 84.2, 'km yol uzunlugu');
  assert.deepEqual(m.via, [[0.09, 0.27], [0.2, 0.27]], 'via [lng, lat] sirasinda');
  assert.ok(haversineKm({ lat: m.to[1], lng: m.to[0] }, posOf(b)) <= 1, 'varis noktasi ayni kural: tam menzilde');
  assert.deepEqual([m.to[0], m.to[1]], [ctx.advanceRoutes[a1.id].to.lng, ctx.advanceRoutes[a1.id].to.lat]);
  const f = rep.moves[1];
  assert.equal(f.follow, true);
  assert.equal(f.targetId, a1.id);
  assert.equal('via' in f, false);
  assert.equal('stayed' in rep, false);
  assert.ok(lossOf(rep, 0) > 0 && lossOf(rep, 1) > 0, 'ikon varis noktasindan catisti');
  // Notlar: dolasma cumlesi ve ayri "Cepheyi izledi" satiri, iki dilli
  assert.match(rep.notes[0].tr, /^İlerleme: Kıyı Tugayı, denizin çevresinden 84,2 km dolaşarak ilerledi; B Ordusu ile arasında 0,9\d km kaldı\.$/);
  assert.match(rep.notes[0].en, /^Advance: Kıyı Tugayı went 84\.2 km around the sea and now stands 0\.9\d km from B Ordusu\.$/);
  assert.ok(rep.notes[1].tr.startsWith('Cepheyi izledi: Kolordu Karargâhı ') && rep.notes[1].en.startsWith('Followed the front: Kolordu Karargâhı '), rep.notes[1].tr);
  // Arazi planlanan konumlar icin istendi (tugay ve karargah varis noktasindan)
  for (const mv of rep.moves) assert.ok(calls.pair.some(([p]) => p.lat === mv.to[1] && p.lng === mv.to[0]), `${mv.itemId} icin arazi varis noktasindan`);
  // Handler ayni ctx ile ayni plani kurar (isci yolu esitligi): girdi iki kez ayni
  const again = applyOp(w.s, w.admin, op, { simulate: simulateBattle, terrain: ctx.terrain, advanceBlocked: ctx.advanceBlocked, advanceRoutes: ctx.advanceRoutes }).data.battle;
  assert.deepEqual(stripped(again), stripped(rep));
  // Yol verilmezse ayni istek dumduz yurur (istemci ctx veremez; yol yalniz on adimdan gelir)
  const plain = applyOp(w.s, w.admin, op, { simulate: simulateBattle }).data.battle;
  assert.equal('via' in plain.moves[0], false);
  assert.ok(Math.abs(plain.moves[0].km - 29) < 0.1);
  // Uygula: iki ikon da rapordaki varis noktasina tasinir
  const applied = w.run('battle:apply', { id: rep.id });
  assert.equal(applied.data.moved, 2);
  assert.deepEqual(w.live(a1).geometry.coordinates, m.to);
  assert.deepEqual(w.live(hq).geometry.coordinates, f.to);
});

test('on adim: dolasma yolu bulunamazsa ikon ilerlemez; not aramanin yapildigini soyler (iki dilli)', async () => {
  const w = world();
  const a1 = w.mk('Kıyı Tugayı', w.fa, 0, [{ typeId: w.inf.id, count: 500 }]);
  const b = w.mk('B Ordusu', w.fb, 30, [{ typeId: w.inf.id, count: 500 }]);
  const war = {
    simulateBattle, worker: false, pairTerrain: async (p, q) => flatRec(p, q),
    pathWater: async () => ({ distanceKm: 29, waterKm: 11.5, endWater: false, approx: false }),
    landRoute: async () => null,
  };
  const op = { kind: 'battle:simulate', sideA: [a1.id], sideB: [b.id], rounds: 4, seed: 4, advance: true };
  const ctx = {};
  await createWarRunner().prepare({ s: w.s, sid: 'yok', op, ctx, war, terrainForBattle });
  assert.deepEqual(ctx.advanceBlocked, { [a1.id]: { waterKm: 11.5, endWater: false, noRoute: true } });
  assert.equal('advanceRoutes' in ctx, false);
  const rep = applyOp(w.s, w.admin, op, ctx).data.battle;
  assert.equal('moves' in rep, false);
  assert.deepEqual(rep.stayed.map((x) => [x.reason, x.waterKm, x.noRoute]), [['water', 11.5, true]]);
  const note = rep.notes.find((n) => n.tr.startsWith('İlerlemedi: arada deniz var'));
  assert.ok(note.warn === true && note.tr.includes('Kara üzerinden dolaşan 300 km\'den kısa bir yol da bulunamadı.') && note.tr.includes('elle karşı kıyıya taşıyın'), note.tr);
  assert.ok(note.en.includes('No way around over land shorter than 300 km was found either.'), note.en);
});

test('normalizeBattle: via ve follow dogrulanir (bozuk nokta atilir, en cok 24), noRoute korunur; alani olmayan kayit ayni', () => {
  const base = { sides: [{}, {}], id: 'b1', createdAt: 5, notes: [], roundsLog: [] };
  const good = { itemId: 'i1', from: [1, 2], to: [1.2, 2], km: 84.2, targetId: 'i2', gapKm: 0.98 };
  const n = normalizeBattle({
    ...base, advance: true,
    moves: [
      { ...good, via: [[1.05, 2.2], [999, 2], 'x', [1.1, 95], null, [1.15, 2.2, 7]], follow: 'evet' },
      { ...good, itemId: 'i3', via: 'bozuk', follow: true },
      { ...good, itemId: 'i4', via: Array.from({ length: 60 }, (_, i) => [1 + i / 1000, 2]) },
      { ...good, itemId: 'i5', via: [] },
    ],
    stayed: [{ itemId: 'i7', reason: 'water', waterKm: 9, noRoute: true }, { itemId: 'i8', reason: 'water', noRoute: 'evet' }],
  });
  assert.deepEqual(n.moves[0], { ...good, via: [[1.05, 2.2], [1.15, 2.2]] }, 'bozuk noktalar atildi, follow yalniz true iken');
  assert.deepEqual(n.moves[1], { ...good, itemId: 'i3', follow: true });
  assert.equal(n.moves[2].via.length, 24);
  assert.deepEqual(n.moves[3], { ...good, itemId: 'i5' }, 'bos via yazilmaz');
  assert.deepEqual(n.stayed, [{ itemId: 'i7', reason: 'water', waterKm: 9, noRoute: true }, { itemId: 'i8', reason: 'water' }]);
  assert.deepEqual(normalizeBattle({ ...base, advance: true, moves: [good] }).moves, [good], 'eski kayit birebir');
  // SPEC-v13 M-1: 'engaged' sona eklendi; onceki yedisi ayni sirada
  assert.deepEqual([...STAY_REASONS], ['fort', 'water', 'far', 'unchecked', 'no_anchor', 'ship', 'edge', 'engaged'], 'neden listesi yalniz sona eklendi');
});

// ---- animasyon

const fxItem = (id, lng, lat = 0) => ({ id, geometry: { type: 'Point', coordinates: [lng, lat] } });
const FX_ITEMS = [fxItem('a1', 0), fxItem('a2', -0.5), fxItem('b1', 0.25)];
const fxReport = (moves) => ({
  id: 'b_fx', mode: 'battle',
  replay: { rounds: [{ shots: [{ from: 'a1', to: 'b1', fx: 'tracer', power: 2 }, { from: 'a2', to: 'b1', fx: 'shell', power: 3 }] }], ends: [] },
  moves,
});
const ROUND_A1 = { itemId: 'a1', from: [0, 0], to: [0.24, 0], km: 84.2, targetId: 'b1', gapKm: 0.98, via: [[0.09, 0.27], [0.2, 0.27], ['x', 1]] };

test('fxTimeline / fxView: yuruyus ara noktalari izler ([lat, lng]); gizli ikonun yolu delegeye gitmez; via yoksa cikti ayni', () => {
  const tl = fxTimeline(fxReport([ROUND_A1, { itemId: 'a2', from: [-0.5, 0], to: [0.2, 0.01], km: 78, follow: true }]), FX_ITEMS);
  assert.deepEqual(tl.moves, [
    { itemId: 'a1', from: [0, 0], to: [0, 0.24], via: [[0.27, 0.09], [0.27, 0.2]] },
    { itemId: 'a2', from: [0, -0.5], to: [0.01, 0.2] },
  ], 'bozuk ara nokta atlanir; via tasimayan yuruyuste alan yok');
  assert.equal(tl.marchMs, FX_MARCH_MS);
  // Delege a1'i gormuyor: dolasma yolunun hicbir noktasi gitmez
  const part = fxView(tl, (id) => id !== 'a1');
  assert.deepEqual(part.moves, [{ from: [0, -0.5], to: [0.01, 0.2] }]);
  const text = JSON.stringify(part);
  for (const leak of ['0.27', '0.09', '0.24', 'via', 'itemId', 'a1']) assert.equal(text.includes(leak), false, `sizinti: ${leak}`);
  // a1'i goren delege yolu ara noktalariyla alir, kimlik almaz
  const sees = fxView(tl, (id) => id !== 'a2');
  assert.deepEqual(sees.moves, [{ from: [0, 0], to: [0, 0.24], via: [[0.27, 0.09], [0.27, 0.2]] }]);
  // Kriz Masasi gorunumu ve ikinci suzme ("Taraf gozuyle bak")
  const admin = fxView(tl, () => true, { keepIds: true });
  assert.deepEqual(admin.moves[0], { itemId: 'a1', from: [0, 0], to: [0, 0.24], via: [[0.27, 0.09], [0.27, 0.2]] });
  assert.deepEqual(fxView(admin, (id) => id === 'a2' || id === 'b1').moves, [{ from: [0, -0.5], to: [0.01, 0.2] }]);
  // Hicbir yuruyusu goremeyen: yuruyus suresi de yok
  const blind = fxView(tl, (id) => id === 'b1');
  assert.equal('moves' in blind, false);
  assert.equal(JSON.stringify(blind).includes('0.27'), false);
});

// ================================================================ 3. deniz kurali ("Deniz dogrudan atesi keser")

const water = (km, extra = {}) => ({
  available: true, distanceKm: 11.5, elevA: 10, elevB: 10, slopeDeg: 0, losClear: true, losPartial: false, losShare: 1,
  ruggedA: 0, ruggedB: 0, urbanA: false, urbanB: false, waterA: false, waterB: false, waterKm: km, ...extra,
});
const fight = (a, b, terrain, balance, extra = {}) => simulateBattle({
  sides: sidesOf(a, b), unitTypes: TYPES, terrain, rounds: 4, seed: 11, ...(balance === undefined ? {} : { balance }), ...extra,
});
const lost = (rep, i) => rep.sides[i].units.reduce((n, u) => n + u.lines.reduce((m, l) => m + (l.before - l.after), 0), 0);
const lostBy = (rep, i, typeId) => rep.sides[i].units.flatMap((u) => u.lines).filter((l) => l.typeId === typeId).reduce((n, l) => n + (l.before - l.after), 0);
const ON = { seaBlocks: 1 };

test('denge: seaBlocks 0/1, varsayilan 0, tam sayi; sema ile motor ayni; varsayilanda kayda yazilmaz', () => {
  assert.equal(DEFAULT_BALANCE.seaBlocks, 0);
  assert.deepEqual(BALANCE_LIMITS.seaBlocks, [0, 1]);
  assert.ok(BALANCE_INTEGER.includes('seaBlocks'));
  assert.equal(BALANCE_DEFAULTS.seaBlocks, 0);
  assert.deepEqual(SCHEMA_LIMITS.seaBlocks, [0, 1]);
  assert.deepEqual({ ...BALANCE_DEFAULTS }, { ...DEFAULT_BALANCE });
  assert.equal(engineBalance({ seaBlocks: 0.7 }).seaBlocks, 1);
  assert.equal(engineBalance({ seaBlocks: 'evet' }).seaBlocks, 0);
  assert.equal(normalizeBalance({ seaBlocks: 0.4 }).seaBlocks, 0);
  assert.equal(normalizeBalance({ seaBlocks: 5 }).seaBlocks, 1);
  assert.equal(normalizeBalance({}).seaBlocks, 0, 'eski kayit: kapali');
  assert.equal('seaBlocks' in storedBalance({}), false, 'varsayilanda yeni alan yazilmaz');
  assert.equal(storedBalance({ seaBlocks: 1 }).seaBlocks, 1);
  assert.equal(SEA_BLOCK_KM, ADVANCE_WATER_KM, 'ilerleme ile ayni esik');
});

test('deniz kurali acik: aralarinda 2 km\'den uzun su olan kara ikonlari dogrudan ates edemez; uyari notu iki dilli', () => {
  const a = [unit('a1', 0, { inf: 600, tank: 20 })];
  const b = [unit('b1', 11.5, { inf: 600 })];
  const terrain = { 'a1|b1': water(9.8) };
  const off = fight(a, b, terrain);
  assert.ok(lost(off, 0) > 0 && lost(off, 1) > 0, 'kapaliyken deniz ustunden catisma var (bugunku davranis)');
  assert.equal(off.notes.some((n) => /Deniz doğrudan ateşi keser/.test(n.tr)), false);
  const on = fight(a, b, terrain, ON);
  assert.equal(lost(on, 0) + lost(on, 1), 0, 'acikken dogrudan ates yok');
  const note = on.notes.find((n) => n.tr.startsWith('Arada deniz var: a1 ile b1 (9,8 km su).'));
  assert.ok(note && note.warn === true, 'uyari notu');
  assert.ok(note.tr.includes('"Deniz doğrudan ateşi keser" ayarı açık') && note.tr.includes('Topçu, gemi ve hava etkilenmez'), note.tr);
  assert.ok(note.en.startsWith('Sea in between: a1 and b1 (9.8 km of water). "Sea blocks direct fire" is on'), note.en);
  // Kayit ters yonde verilmis olsa da ayni sonuc
  const flipped = fight(a, b, { 'b1|a1': water(9.8) }, ON);
  assert.equal(lost(flipped, 0) + lost(flipped, 1), 0);
  // Esik: tam 2 km engel degil; 2,1 km engel
  assert.ok(lost(fight(a, b, { 'a1|b1': water(2) }, ON), 1) > 0);
  assert.equal(lost(fight(a, b, { 'a1|b1': water(2.1) }, ON), 1), 0);
  // Uclardan biri sudaysa (kara ikonu degil) ya da kayit su tasimiyorsa kural islemez
  assert.ok(lost(fight(a, b, { 'a1|b1': water(9.8, { waterB: true }) }, ON), 1) > 0);
  const { waterKm, ...old } = water(9.8);
  assert.ok(lost(fight(a, b, { 'a1|b1': old }, ON), 1) > 0, 'waterKm tasimayan (eski) kayit');
  assert.ok(lost(fight(a, b, {}, ON), 1) > 0, 'arazi verisi yok');
  assert.ok(lost(fight(a, b, { 'a1|b1': { ...water(9.8), available: false } }, ON), 1) > 0, 'kullanilamaz kayit');
});

test('deniz kurali acik: dolayli ates ve hava etkilenmez; karadaki gemi ates etmez, denizdeki eder', () => {
  const b = [unit('b1', 11.5, { inf: 600 })];
  // Topcu deniz ustunden vurur; ayni ikonun piyadesi vuramaz
  const mixed = [unit('a1', 0, { inf: 600, how: 12 })];
  const onArt = fight(mixed, b, { 'a1|b1': water(9.8) }, ON);
  assert.ok(lost(onArt, 1) > 0, 'topcu vurdu');
  assert.equal(lost(onArt, 0), 0, 'karsi piyade deniz ustunden karsilik veremedi');
  const offArt = fight(mixed, b, { 'a1|b1': water(9.8) });
  assert.ok(lost(offArt, 1) > lost(onArt, 1), 'kapaliyken piyade de vuruyordu');
  // Ucak etkilenmez
  const jets = [unit('a1', 0, { jet: 12 })];
  const air = { 'a1|b1': water(9.8) };
  assert.deepEqual(stripNotes(fight(jets, b, air, ON)), stripNotes(fight(jets, b, air, { seaBlocks: 0 })));
  assert.ok(lost(fight(jets, b, air, ON), 1) > 0);
  // Karadaki gemi: gemi satirlari ates etmez, ayni ikonun piyadesi (temasta) eder
  const fleet = [unit('a1', 0, { ship: 4 })];
  const ashore = { 'a1|b1': water(0, { distanceKm: 11.5 }) };
  assert.ok(lost(fight(fleet, b, ashore), 1) > 0, 'kapaliyken karadaki gemi ates eder (bugunku davranis)');
  const held = fight(fleet, b, ashore, ON);
  assert.equal(lost(held, 1), 0, 'acikken karadaki gemi ates etmez');
  const note = held.notes.find((n) => n.tr.startsWith('Karadaki gemi: a1 gemi satırı taşıyor ama karada görünüyor.'));
  assert.ok(note && note.warn === true && note.tr.includes('ikonu denize taşıyın'), 'uyari notu');
  assert.ok(note.en.startsWith('Ships ashore: a1 carries ship lines but appears to be on land.'), note.en);
  const afloat = fight(fleet, b, { 'a1|b1': water(9.8, { waterA: true }) }, ON);
  assert.ok(lost(afloat, 1) > 0, 'denizdeki gemi ates eder');
  assert.equal(afloat.notes.some((n) => n.tr.startsWith('Karadaki gemi')), false);
  const both = fight([unit('a1', 0, { ship: 4, inf: 600 })], b, ashore, ON);
  assert.ok(lost(both, 1) > 0, 'karadaki ikonun piyadesi ates eder');
  assert.ok(both.notes.some((n) => n.tr.startsWith('Karadaki gemi')));
  // Arazi kaydi su tasimiyorsa geminin karada oldugu bilinmez: kural islemez
  const { waterKm, ...old } = water(0);
  assert.ok(lost(fight(fleet, b, { 'a1|b1': old }, ON), 1) > 0);
  // Uzaktan vurus: karadaki gemi vuramaz, denizdeki vurur
  const strike = (terrain, balance) => simulateBattle({
    mode: 'strike', approach: 'close', sides: sidesOf(fleet, b), unitTypes: TYPES, terrain, rounds: 1, seed: 3, ...(balance ? { balance } : {}),
  });
  assert.ok(lost(strike(ashore), 1) > 0);
  assert.equal(lost(strike(ashore, ON), 1), 0);
  assert.ok(lost(strike({ 'a1|b1': water(9.8, { waterA: true }) }, ON), 1) > 0);
});
function stripNotes(rep) { const { notes, ...rest } = rep; return rest; }

test('esdegerlik: seaBlocks kapaliyken (0, yok, bozuk) rapor birebir ayni; su tasiyan arazide de', () => {
  // Kucuk belirlenimci uretec: karisik kuvvetler, su tasiyan ve tasimayan kayitlar
  let seedState = 20261115;
  const rnd = () => { seedState = (seedState * 1664525 + 1013904223) >>> 0; return seedState / 4294967296; };
  const pick = (list) => list[Math.floor(rnd() * list.length)];
  const KINDS = [{ inf: 400 }, { inf: 300, tank: 15 }, { how: 10 }, { tank: 25 }, { ship: 3 }, { jet: 8 }, { sam: 4 }, { hq: 1, inf: 200 }, { ship: 2, inf: 150 }];
  let differs = 0;
  for (let round = 0; round < 40; round++) {
    const a = Array.from({ length: 1 + Math.floor(rnd() * 3) }, (_, i) => unit(`a${i}`, rnd() * 6, pick(KINDS), { north: rnd() * 6 }));
    const b = Array.from({ length: 1 + Math.floor(rnd() * 3) }, (_, i) => unit(`b${i}`, 8 + rnd() * 8, pick(KINDS), { north: rnd() * 6 }));
    const terrain = {};
    for (const x of a) {
      for (const y of b) {
        if (rnd() < 0.15) continue; // kaydi olmayan cift
        terrain[`${x.itemId}|${y.itemId}`] = {
          ...water(pick([0, 1.2, 2.6, 7.5]), { waterA: rnd() < 0.2, waterB: rnd() < 0.2 }), distanceKm: Math.round(haversineKm(x, y) * 100) / 100,
        };
      }
    }
    const base = { sides: sidesOf(a, b, pick(['attack', 'defend']), pick(['defend', 'dug_in', 'attack'])), unitTypes: TYPES, terrain, rounds: 3, seed: 100 + round };
    const noKey = { ...DEFAULT_BALANCE };
    delete noKey.seaBlocks;
    const want = simulateBattle({ ...base, balance: noKey });
    assert.deepEqual(simulateBattle({ ...base, balance: { ...noKey, seaBlocks: 0 } }), want, `tur ${round}: 0`);
    assert.deepEqual(simulateBattle({ ...base, balance: { ...noKey, seaBlocks: 'evet' } }), want, `tur ${round}: bozuk deger`);
    assert.deepEqual(simulateBattle({ ...base, balance: { ...noKey, seaBlocks: 0.4 } }), want, `tur ${round}: 0,4 asagi yuvarlanir`);
    // Denge hic verilmeyen (eski) girdi motorun eski kipine duser (input.balance != null genis kipi acar), o yuzden
    // DEFAULT_BALANCE ile kiyaslanmaz; seaBlocks orada da 0 sayilir: acik deger verilmis gibi davranmaz
    assert.deepEqual(simulateBattle(base), simulateBattle({ ...base }), `tur ${round}: denge yok, belirlenimci`);
    if (JSON.stringify(stripNotes(simulateBattle({ ...base, balance: { ...noKey, seaBlocks: 1 } }))) !== JSON.stringify(stripNotes(want))) differs += 1;
  }
  assert.ok(differs >= 5, `senaryolar kurali gercekten sinadi (acikken ${differs} tanesi degisti)`);
});

test('seaNotes: kapaliyken not ayari onerir; acikken yazilmaz (motor kendi notunu yazar)', () => {
  const rec = water(9.8);
  const sides = sidesOf([unit('a1', 0, { inf: 500 }), unit('a2', 0, { ship: 4 })], [unit('b1', 11.5, { inf: 500 })]);
  const terrain = { 'a1|b1': rec, 'a2|b1': rec };
  for (const balance of [undefined, null, {}, { seaBlocks: 0 }, { ...DEFAULT_BALANCE }]) {
    const notes = seaNotes({ sides, unitTypes: TYPES, terrain, balance });
    assert.equal(notes.length, 2);
    assert.ok(notes[0].tr.startsWith('Arada deniz var: a1 ile b1 (9,8 km su). Motor suyu engel saymaz'), notes[0].tr);
    assert.ok(notes[0].tr.includes('Denge ayarlarında "Deniz doğrudan ateşi keser" ayarını açın'), notes[0].tr);
    assert.ok(notes[0].en.includes('turn on "Sea blocks direct fire" in the Balance settings'), notes[0].en);
    assert.ok(notes[1].tr.startsWith('Konum: a2 gemi satırı taşıyor ama karada görünüyor') && notes[1].tr.includes('"Deniz doğrudan ateşi keser" ayarını açın'), notes[1].tr);
    assert.ok(notes[1].en.includes('turn on "Sea blocks direct fire" in the Balance settings'), notes[1].en);
  }
  assert.deepEqual(seaNotes({ sides, unitTypes: TYPES, terrain, balance: { seaBlocks: 1 } }), []);
});

test('sunucu: session:balance seaBlocks; rapor acikken motorun notunu, kapaliyken oneriyi tasir; delege ve gozlemci dengeyi gormez', async () => {
  const w = world();
  v45Rules(w.s); // once kapali hali
  const a = w.mk('Batı Kıyısı', w.fa, 0, [{ typeId: w.inf.id, count: 500 }]);
  const b = w.mk('Doğu Kıyısı', w.fb, 11.5, [{ typeId: w.inf.id, count: 500 }]);
  const war = { simulateBattle, worker: false, pairTerrain: async (p, q) => ({ ...flatRec(p, q), waterKm: 9.8 }) };
  const sim = async () => {
    const op = { kind: 'battle:simulate', sideA: [a.id], sideB: [b.id], rounds: 4, seed: 4 };
    const ctx = {};
    await createWarRunner().prepare({ s: w.s, sid: 'kiyi', op, ctx, war, terrainForBattle });
    return applyOp(w.s, w.admin, op, ctx).data.battle;
  };
  const off = await sim();
  assert.ok(lossOf(off, 0) > 0 && lossOf(off, 1) > 0);
  assert.ok(off.notes[0].warn === true && off.notes[0].tr.includes('"Deniz doğrudan ateşi keser" ayarını açın'), off.notes[0].tr);
  assert.equal('seaBlocks' in w.s.balance, false, 'varsayilanda kayda yazilmaz');
  const res = w.run('session:balance', { patch: { seaBlocks: 1 } });
  assert.equal(res.data.balance.seaBlocks, 1);
  assert.equal(w.s.balance.seaBlocks, 1);
  const on = await sim();
  assert.equal(lossOf(on, 0) + lossOf(on, 1), 0, 'acikken karsi kiyilar birbirine dogrudan ates etmez');
  const warns = on.notes.filter((n) => n.warn === true);
  assert.ok(warns.some((n) => n.tr.startsWith('Arada deniz var: Batı Kıyısı ile Doğu Kıyısı (9,8 km su). "Deniz doğrudan ateşi keser" ayarı açık')), JSON.stringify(warns));
  assert.equal(on.notes.some((n) => n.tr.includes('Motor suyu engel saymaz')), false, 'eski not yazilmaz');
  // Delege ve gozlemci kopyasinda denge ayarlari (dolayisiyla seaBlocks) ve raporlar yok
  for (const role of ['delegate', 'observer']) {
    const p = makeProfile({ username: role, displayName: role, role, passHash: FAKE_HASH });
    w.s.profiles.push(p);
    const view = JSON.stringify(filterStateFor(structuredClone(buildFullState(w.s)), p));
    assert.equal(view.includes('seaBlocks'), false, `${role}: denge gitmez`);
    assert.equal(view.includes('Deniz doğrudan'), false, `${role}: rapor notu gitmez`);
  }
  assert.throws(() => applyOp(w.s, w.s.profiles[w.s.profiles.length - 1], { kind: 'session:balance', patch: { seaBlocks: 0 } }, {}), 'gozlemci dengeyi degistiremez');
  // Kapatilinca alan kayittan duser; "Varsayılana dön" yeni komitenin acik halini verir (SPEC-v46 O10)
  w.run('session:balance', { patch: { seaBlocks: 0 } });
  assert.equal('seaBlocks' in w.s.balance, false);
  w.run('session:balance', { reset: true });
  assert.equal(w.s.balance.seaBlocks, 1);
});

// ================================================================ canli sunucu: delege ve gozlemci gorunumu

async function withServer(war, fn) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-v12-ilerleme2-'));
  const srv = await startServer({ port: 0, host: '127.0.0.1', dataDir, quiet: true, backupIntervalMs: 0, war });
  const base = `http://127.0.0.1:${srv.port}`;
  const socks = [];
  const post = async (url, body) => {
    const res = await fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await res.json();
    assert.ok(res.ok, `${url}: ${data.error}`);
    return data;
  };
  const connect = (token) => new Promise((resolve, reject) => {
    const sock = ioc(base, { auth: { token }, query: { zt: token }, transports: ['websocket'], reconnection: false, forceNew: true });
    const c = { sock, msgs: [] };
    sock.onAny((event, data) => c.msgs.push({ event, data }));
    c.op = (kind, payload = {}) => new Promise((r) => sock.emit('op', { kind, ...payload }, r));
    c.ok = async (kind, payload) => {
      const r = await c.op(kind, payload);
      assert.equal(r.ok, true, `${kind}: ${r.error}`);
      return r.data;
    };
    c.since = (from, event) => c.msgs.slice(from).filter((m) => m.event === event).map((m) => m.data);
    sock.once('state', () => resolve(c));
    sock.once('connect_error', reject);
    socks.push(sock);
  });
  try {
    const created = await post('/api/sessions', { name: 'İlerleme 2 canlı', adminUsername: 'masa', adminPassword: 'v12-sifre-123' });
    const admin = await connect(created.token);
    await admin.ok('profile:create', { username: 'delege', password: 'v12-sifre-456', role: 'delegate' });
    await admin.ok('profile:create', { username: 'gozlemci', password: 'v12-sifre-789', role: 'observer' });
    const delegate = await connect((await post('/api/login', { code: created.code, username: 'delege', password: 'v12-sifre-456' })).token);
    const observer = await connect((await post('/api/login', { code: created.code, username: 'gozlemci', password: 'v12-sifre-789' })).token);
    await fn({ srv, admin, delegate, observer, created });
  } finally {
    for (const sock of socks) sock.disconnect();
    await srv.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

test('canli: dolasma yolu ve izleyen karargah; gizli ikonun yolu delegeye ve gozlemciye sizmaz, gorunenin yolu gider', async () => {
  const VIA_OPEN = [{ lat: 0.31, lng: 0.07 }, { lat: 0.31, lng: 0.19 }];
  const VIA_HIDDEN = [{ lat: -0.37, lng: 0.05 }, { lat: -0.37, lng: 0.21 }];
  const state = { hiddenFrom: null };
  const war = {
    simulateBattle, worker: false,
    pathWater: async (from) => (from.lat === 0 || from.lat === state.hiddenFrom ? { waterKm: 9, endWater: false, approx: false } : { waterKm: 0, endWater: false, approx: false }),
    landRoute: async (from) => ({ via: from.lat === state.hiddenFrom ? VIA_HIDDEN : VIA_OPEN, km: from.lat === state.hiddenFrom ? 91.3 : 84.2, approx: false }),
  };
  await withServer(war, async ({ srv, admin, delegate, observer, created }) => {
    const open = (await admin.ok('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } })).layer;
    const closed = (await admin.ok('layer:create', { layer: { name: 'Gizli', visibility: { mode: 'admin' } } })).layer;
    const fa = (await admin.ok('faction:create', { faction: { name: 'Kuzey' } })).faction;
    const fb = (await admin.ok('faction:create', { faction: { name: 'Güney' } })).faction;
    await admin.ok('faction:relation', { a: fa.id, b: fb.id, relation: 'hostile' });
    const inf = (await admin.ok('unitType:create', { unitType: { name: 'Piyade', category: 'infantry' } })).unitType;
    const hqType = (await admin.ok('unitType:create', { unitType: { name: 'Karargâh', category: 'hq' } })).unitType;
    const mk = async (title, layerId, factionId, km, north, forces) => (await admin.ok('item:create', {
      item: { type: 'marker', title, layerId, factionId, forces, geometry: pt(km, north) },
    })).item;
    const shown = await mk('AçıkTugay', open.id, fa.id, 0, 0, [{ typeId: inf.id, count: 800 }]);
    const hidden = await mk('GizliTugay', closed.id, fa.id, -2, -9, [{ typeId: inf.id, count: 800 }]);
    const hq = await mk('GizliKarargâh', closed.id, fa.id, -90, 2, [{ typeId: hqType.id, count: 1 }]);
    const target = await mk('Hedef', open.id, fb.id, 30, 0, [{ typeId: inf.id, count: 800 }]);
    state.hiddenFrom = hidden.geometry.coordinates[1];
    await bariyer(delegate);
    await bariyer(observer);
    const rep = (await admin.ok('battle:simulate', { sideA: [shown.id, hidden.id, hq.id], sideB: [target.id], rounds: 3, seed: 6, advance: true })).battle;
    const byId = new Map(rep.moves.map((m) => [m.itemId, m]));
    assert.deepEqual(byId.get(shown.id).via, VIA_OPEN.map((p) => [p.lng, p.lat]));
    assert.deepEqual(byId.get(hidden.id).via, VIA_HIDDEN.map((p) => [p.lng, p.lat]));
    assert.equal(byId.get(hq.id).follow, true);
    assert.equal(byId.get(shown.id).km, 84.2);
    // Oynatma: delege ve gozlemci yalniz gorebildikleri ikonun yolunu alir
    const marks = { d: delegate.msgs.length, o: observer.msgs.length, a: admin.msgs.length };
    const applied = await admin.ok('battle:apply', { id: rep.id, play: true });
    assert.equal(applied.moved, 3);
    await bariyer(delegate);
    await bariyer(observer);
    const [viewA] = admin.since(marks.a, 'battlefx');
    assert.equal(viewA.moves.length, 3);
    assert.deepEqual(viewA.moves.find((m) => m.itemId === shown.id).via, VIA_OPEN.map((p) => [p.lat, p.lng]));
    const hiddenTo = byId.get(hidden.id).to;
    const hqTo = byId.get(hq.id).to;
    for (const [name, c, mark] of [['delege', delegate, marks.d], ['gozlemci', observer, marks.o]]) {
      const [view] = c.since(mark, 'battlefx');
      assert.ok(view, `${name} animasyonu aldi`);
      assert.deepEqual(view.moves, [{
        from: [shown.geometry.coordinates[1], shown.geometry.coordinates[0]], to: [byId.get(shown.id).to[1], byId.get(shown.id).to[0]],
        via: VIA_OPEN.map((p) => [p.lat, p.lng]),
      }], `${name}: yalniz gorunen ikonun yolu, ara noktalariyla`);
      const text = JSON.stringify(view);
      for (const leak of [hidden.id, hq.id, shown.id, rep.id, 'GizliTugay', 'GizliKarargâh', '-0.37', String(hiddenTo[0]), String(hqTo[0]), 'follow', 'itemId']) {
        assert.equal(text.includes(leak), false, `${name} animasyonunda sizinti: ${leak}`);
      }
    }
    // Uygulama: gorunen ikonun yeni yeri gider; gizli ikonlar ve rapor alanlari (via, follow, moves) hicbir mesajda yok
    for (const [name, c, mark] of [['delege', delegate, marks.d], ['gozlemci', observer, marks.o]]) {
      const patches = c.since(mark, 'patch');
      const moved = patches.flatMap((p) => (p.items && p.items.upsert) || []).find((x) => x.id === shown.id);
      assert.deepEqual(moved && moved.geometry.coordinates, byId.get(shown.id).to, `${name}: gorunen ikonun yeni yeri`);
      const all = JSON.stringify(c.msgs.slice(mark).filter((m) => m.event !== 'battlefx')); // animasyon mesaji yukarida denetlendi (gorunen ikonun via'si gider)
      for (const leak of [hidden.id, hq.id, 'GizliTugay', 'GizliKarargâh', '"via"', '"follow"', '"moves"', '"battles"', 'seaBlocks', String(hiddenTo[0]), String(hqTo[0])]) {
        assert.equal(all.includes(leak), false, `${name} mesajlarinda sizinti: ${leak}`);
      }
    }
    const s = srv.db.get(created.sessionId);
    assert.deepEqual(s.items.find((x) => x.id === hq.id).geometry.coordinates, hqTo, 'karargah sunucuda yeni yerinde');
  });
});

// ================================================================ istemci (public/js/battle.js Node'da yuklenir)
// Bu bolum dosyanin SONUNDA durur: istemci modulleri window, localStorage ve sahte fetch ister (canli sunucu testi
// gercek fetch kullanir).

let clientMods = null;
async function client() {
  if (clientMods) return clientMods;
  registerHooks({
    resolve(specifier, context, next) {
      if (specifier.startsWith('/shared/')) return next(pathToFileURL(path.join(ROOT, specifier)).href, context);
      return next(specifier, context);
    },
  });
  const memory = new Map([['nomos.lang', 'tr']]);
  globalThis.localStorage = {
    getItem: (k) => (memory.has(k) ? memory.get(k) : null),
    setItem: (k, v) => { memory.set(k, String(v)); },
    removeItem: (k) => { memory.delete(k); },
  };
  globalThis.window = globalThis;
  globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({}) });
  const i18n = await import('../../shared/i18n.js');
  const { store } = await import('../../public/js/store.js');
  const battle = await import('../../public/js/battle.js');
  const inLang = (lang, fn) => {
    const prev = i18n.getLang();
    i18n.setLang(lang, { reload: false });
    try { return fn(); } finally { i18n.setLang(prev, { reload: false }); }
  };
  clientMods = { i18n, store, battle, inLang };
  return clientMods;
}

test('istemci: raporun "Ilerleme" bolumu; dolasan ikon ve cepheyi izleyen ikon ayri metinle (iki dilli)', async () => {
  const { battle, inLang } = await client();
  const report = {
    advance: true,
    sides: [
      { key: 'A', units: [{ itemId: 'a1', title: 'Kıyı Tugayı' }, { itemId: 'a2', title: 'Karargâh' }, { itemId: 'a3', title: 'İkmal' }, { itemId: 'a4', title: 'Ada' }] },
      { key: 'B', units: [{ itemId: 'b1', title: 'B Ordusu' }] },
    ],
    moves: [
      { itemId: 'a1', from: [0, 0], to: [0.26, 0], km: 84.2, targetId: 'b1', gapKm: 0.98, via: [[0.09, 0.27], [0.2, 0.27]] },
      { itemId: 'a2', from: [-0.6, 0], to: [-0.1, 0], km: 49, targetId: 'a1', gapKm: 40, follow: true },
      { itemId: 'a3', from: [-0.7, 0], to: [0, 0.2], km: 96.5, targetId: 'a1', gapKm: 24, follow: true, via: [[0, 0.3]] },
    ],
    stayed: [{ itemId: 'a4', reason: 'water', waterKm: 11.5, targetId: 'b1', noRoute: true }],
  };
  const tr = inLang('tr', () => {
    const rows = battle.advanceRows(report);
    return { rows, verbs: rows.moves.map(battle.advanceVerb) };
  });
  assert.deepEqual(tr.rows.moves, [
    { name: 'Kıyı Tugayı', km: '84,2 km', target: 'B Ordusu', gap: '0,98 km', detour: true },
    { name: 'Karargâh', km: '49 km', target: 'Kıyı Tugayı', gap: '40 km', follow: true },
    { name: 'İkmal', km: '96,5 km', target: 'Kıyı Tugayı', gap: '24 km', detour: true, follow: true },
  ]);
  assert.deepEqual(tr.verbs, [
    'denizin çevresinden 84,2 km dolaşarak ilerledi', 'cepheyi izledi, 49 km ilerledi', 'cepheyi izledi, denizin çevresinden 96,5 km dolaşarak ilerledi',
  ]);
  assert.deepEqual(tr.rows.stayed, [{ name: 'Ada', reason: 'arada deniz var (yolda 11,5 km su), kara üzerinden dolaşan yol da bulunamadı' }]);
  const en = inLang('en', () => {
    const rows = battle.advanceRows(report);
    return { rows, verbs: rows.moves.map(battle.advanceVerb) };
  });
  assert.deepEqual(en.verbs, ['went 84.2 km around the sea', 'followed the front, advanced 49 km', 'followed the front, going 96.5 km around the sea']);
  assert.equal(en.rows.stayed[0].reason, 'sea in the way (11.5 km of water on the route), and no way around over land was found');
  assert.equal(inLang('tr', () => battle.advanceVerb({ km: '24 km' })), '24 km ilerledi', 'duz ilerleme eskisiyle ayni');
  const body = read('public/js/battle.js');
  assert.match(body, /t\('izlediği \{name\} ile arası \{km\}', '\{km\} behind \{name\}, the icon it follows'/);
  assert.match(body, /el\(`li\.rep-advance-move\$\{m\.follow \? '\.rep-advance-follow' : ''\}`/);
});

test('istemci: pencere onizlemesi karargahi "cepheyi izler" diye gosterir; ozet metni dolasmayi soyler (iki dilli)', async () => {
  const { store, battle, inLang } = await client();
  store.raw.unitTypes = [card('inf', 'infantry', { name: 'Piyade' }), card('hq', 'hq', { name: 'Karargâh' })];
  store.raw.factions = [{ id: 'f_a', name: 'Kuzey' }, { id: 'f_b', name: 'Güney' }];
  const mk = (id, title, factionId, km, forces) => ({ id, type: 'marker', title, factionId, geometry: pt(km), forces });
  store.raw.items = [
    mk('a1', 'A Ordusu', 'f_a', 0, [{ typeId: 'inf', count: 1000 }]), mk('a2', 'Karargâh', 'f_a', -10, [{ typeId: 'hq', count: 1 }]),
    mk('b1', 'B Ordusu', 'f_b', 120, [{ typeId: 'inf', count: 1000 }]),
  ];
  try {
    const st = { a: new Set(['a1', 'a2']), b: new Set(['b1']), postureA: 'attack', postureB: 'defend', advance: true };
    st.outlook = battle.battleOutlook(st);
    const hq = st.outlook.units.get('a2');
    assert.ok(hq.move && hq.move.follow === true && Math.abs(hq.move.gapKm - 40) < 0.01 && !hq.silent);
    const tr = inLang('tr', () => battle.advanceAdvice(st));
    assert.deepEqual(tr.map((x) => x.tone), ['info']);
    assert.equal(tr[0].text, '2 ikon ilerleyecek, en uzun yol yaklaşık 119 km. Sonuçlar uygulanınca ikonlar haritada yeni yerlerine taşınır. Yolda deniz varsa ikon kara üzerinden dolaşır; yol bulunamazsa ilerlemez ve rapor nedenini yazar.');
    const en = inLang('en', () => battle.advanceAdvice(st));
    assert.equal(en[0].text, '2 icons will advance, the longest route about 119 km. When the results are applied the icons move to their new positions on the map. If there is sea on the way an icon goes around it over land; if no way is found it does not advance and the report says why.');
  } finally {
    store.raw.unitTypes = [];
    store.raw.factions = [];
    store.raw.items = [];
  }
  const body = read('public/js/battle.js');
  assert.match(body, /t\('≈ \{km\}, cepheyi izler', 'follows the front ≈ \{km\}'/);
  assert.match(body, /Yolda deniz varsa ikon kara üzerinden dolaşır \(yol uzar\)/);
});

test('istemci kaynak: denge panelinde anahtar ve ipucu; animasyon ara noktalari izler; yeni sabit renk yok', () => {
  const panel = read('public/js/panels/war.js');
  assert.match(panel, /\{ key: 'seaBlocks', tr: 'Deniz doğrudan ateşi keser \(0 ya da 1\)', en: 'Sea blocks direct fire \(0 or 1\)', step: 1 \}/);
  assert.match(panel, /seaBlocks: \['Deniz doğrudan ateşi keser', 'Sea blocks direct fire'\]/);
  assert.match(panel, /seaBlocks: \(\) => t\('Kapalıyken deniz ateşi engellemez\./);
  const groups = panel.slice(panel.indexOf('const BALANCE_GROUPS'), panel.indexOf('const SWITCH_LABELS'));
  assert.equal([...groups.matchAll(/'seaBlocks'/g)].length, 1, 'tek grupta');
  // Motor ve sunucu notlarindaki ayar adi panel etiketiyle ayni
  for (const file of ['shared/combat.js', 'shared/advance.js']) {
    const src = read(file);
    assert.ok(src.includes('"Deniz doğrudan ateşi keser"') && src.includes('"Sea blocks direct fire"'), file);
  }
  const fx = read('public/js/battlefx.js');
  assert.match(fx, /const stops = \[from, \.\.\.\(Array\.isArray\(move\.via\)/);
  assert.match(fx, /flatMap\(\(m\) => \[m\.from, m\.to, \.\.\.\(Array\.isArray\(m\.via\) \? m\.via : \[\]\)\]\)/, 'odak sinirina ara noktalar da girer');
  // Bu kolun dokundugu istemci dosyalarinda yeni sabit renk yok (diff yerine satir denetimi: eklenen metinlerde # ya da rgb( yok)
  for (const line of [...panel.split('\n').filter((l) => l.includes('seaBlocks')), ...fx.split('\n').filter((l) => l.includes('via'))]) {
    assert.equal(/#[0-9a-fA-F]{3,8}\b|rgb\(/.test(line), false, line);
  }
  // Sunucu: gercek motor dolasma yolunu da verir
  assert.match(read('server/index.js'), /landRoute: terrain\.landRoute,/);
});
