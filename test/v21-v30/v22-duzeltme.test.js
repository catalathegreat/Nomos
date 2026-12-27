// Nomos: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi. v22 duzeltme (1. gecis): ucak gemisinin hava grubu
// incelemesinin bulgulari (docs/denetim/v22-2026-11-23/inceleme-*.md, kararlar duzeltme.md). Her test bir bulgunun kendi
// senaryosunu sabitler; duzeltme geri alininca dusmesi beklenir (mutasyon tablosu duzeltme.md). Kartlar ve sayilar oyun
// dengesidir, gercek silah verisi yoktur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { registerHooks } from 'node:module';
import { spawnSync } from 'node:child_process';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const ROOT_URL = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT_URL).href, context);
    return next(specifier, context);
  },
});
const { simulateBattle } = await import('../../shared/combat.js');
const { defaultScores } = await import('../../shared/units.js');
const A = await import('../../shared/airwing.js');
const W = await import('../../public/js/panels/airwing-ui.js');
const { viewOfItem } = await import('../../shared/visibility.js');
const { applyOp, newSessionData, makeProfile } = await import('../../server/ops.js');
const { sessionFromProject, PROJECT_FORMAT, PROJECT_VERSION } = await import('../../server/routes.js');

const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const KM = 111.19;
const card = (id, category, scores = {}, over = {}) => ({
  id, name: id, category, scores: { ...defaultScores(category), ...scores }, multiplier: 1, rangeKm: null, targets: null, ...over,
});
const unit = (itemId, km, lines, extra = {}) => ({ itemId, title: itemId, factionId: `f${itemId[0]}`, lat: 0, lng: km / KM, lines, ...extra });
const ship = (count, embarked, typeId = 'cv') => ({ typeId, count, ...(embarked ? { embarked } : {}) });
const rows = (spec) => Object.entries(spec).map(([typeId, count]) => ({ typeId, count }));
const unitOf = (r, itemId) => r.sides.flatMap((s) => s.units).find((u) => u.itemId === itemId);
const lineOf = (r, itemId, typeId) => unitOf(r, itemId).lines.find((l) => l.typeId === typeId);
const deckOf = (r, itemId = 'a0') => (r.carrier || []).find((x) => x.itemId === itemId);
const typeRow = (r, typeId, itemId = 'a0') => deckOf(r, itemId).embarked.find((e) => e.typeId === typeId);

const TYPES = [
  card('cv', 'carrier'), card('cvs', 'carrier', {}, { airWingMax: 10 }), card('cvw', 'carrier', { health: 0, armor: 0 }),
  card('cvt', 'carrier', { health: 0, armor: 0 }, { airWingMax: 1 }),
  card('f35', 'fighter', { damage: 80, accuracy: 80, stealth: 90, countermeasures: 70 }),
  card('su33', 'fighter', { damage: 45, accuracy: 40, stealth: 5, countermeasures: 30 }),
  card('heli', 'helicopter'), card('uav', 'drone'), card('tank', 'tank'), card('inf', 'infantry'), card('sam', 'sam'),
  card('ms', 'missile_ship'), card('jet', 'fighter'),
];
const battle = (Aside, Bside, opts = {}) => simulateBattle({
  sides: [{ key: 'A', posture: 'attack', units: Aside }, { key: 'B', posture: opts.postureB || 'defend', units: Bside }],
  unitTypes: opts.types || TYPES, rounds: opts.rounds ?? 6, seed: opts.seed ?? 1,
});
// Gunlukte bir turun dusen hava araci toplami
const logLost = (r, typeId) => r.roundsLog.flatMap((x) => x.events)
  .map((e) => new RegExp(`hava grubu: ${typeId}: (\\d+) hava aracı düştü`).exec(e.tr)).filter(Boolean).reduce((n, m) => n + Number(m[1]), 0);

// ---------------------------------------------------------------- M-1

test('M-1: menzilde hedefi olmayan ama havada dusurulen hava araci rapora ve kaliciliga girer (gunlukle ayni)', () => {
  // Inceleme girdisi: A'da 2 gemi, gemide 4 su33 ve 13 IHA (menzil 150 km); B 396 km'de 10 fuze gemisi ve 1 savas ucagi
  const r = battle([unit('a0', 0, [ship(2, [{ typeId: 'su33', count: 4 }, { typeId: 'uav', count: 13 }])])],
    [unit('b0', 396, rows({ ms: 10, jet: 1 }))], { seed: 1 });
  const uav = typeRow(r, 'uav');
  assert.ok(uav.lost >= 1, `dusen IHA ${uav.lost}`);
  assert.equal(uav.launched, 13, 'Kriz Masasi kaldirdi ve hedef oldu: kalkan sayilir');
  assert.ok(lineOf(r, 'a0', 'cv').wingAfter.uav <= 12);
  assert.equal(uav.lost, logLost(r, 'uav'), 'rapor ile gunluk ayni');
  assert.equal(lineOf(r, 'a0', 'cv').wingAfter.uav, 13 - uav.lost - (uav.withShip || 0));
  // Genel: 60 tohumda her tur icin raporun dusen sayisi gunlugunkiyle ayni
  for (let seed = 1; seed <= 60; seed++) {
    const x = battle([unit('a0', 0, [ship(1, [{ typeId: 'heli', count: 6 }, { typeId: 'uav', count: 8 }, { typeId: 'su33', count: 4 }])])],
      [unit('b0', 120 + seed * 7, rows({ jet: 3, sam: 2, tank: 5 }))], { seed });
    const d = deckOf(x);
    if (!d) continue;
    for (const e of d.embarked) assert.equal(e.lost, logLost(x, e.typeId), `tohum ${seed} ${e.typeId}`);
  }
});

// ---------------------------------------------------------------- M-2

test('M-2 motor: kapasite ustu hava araci kalkmaz ve raporda not; gemi kaybindan sonra kalan kapasiteye sigar (rapor = kalici)', () => {
  const r = battle([unit('a0', 0, [ship(1, [{ typeId: 'f35', count: 8 }, { typeId: 'heli', count: 6 }], 'cvs')])], [unit('b0', 50, rows({ tank: 20, inf: 100 }))]);
  const d = deckOf(r);
  assert.ok(d.embarked.reduce((n, e) => n + e.launched, 0) <= 10, 'kapasite 10');
  assert.ok(r.notes.some((n) => /Kapasite: a0 \/ cvs hava grubunda 4 hava aracı gemilerin kapasitesini aşıyor/.test(n.tr)
    && /4 aircraft over the ships' capacity/.test(n.en)));
  // Kapasite icinde ayni girdi: not yok, hepsi kalkar
  const ok = battle([unit('a0', 0, [ship(2, [{ typeId: 'f35', count: 8 }, { typeId: 'heli', count: 6 }], 'cvs')])], [unit('b0', 50, rows({ tank: 20, inf: 100 }))]);
  assert.ok(!ok.notes.some((n) => n.tr.startsWith('Kapasite:')));
  // 3 gemi x 1 kapasite, 3 tur birer tane: bir gemi batinca yuvarlama 3 birakirdi, kapasite 2
  let partial = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const x = battle([unit('a0', 0, [ship(3, [{ typeId: 'heli', count: 1, sortie: 0 }, { typeId: 'uav', count: 1, sortie: 0 }, { typeId: 'su33', count: 1, sortie: 0 }], 'cvt')])],
      [unit('b0', 60, rows({ ms: 2 }))], { seed, rounds: 1, postureB: 'attack' });
    const line = lineOf(x, 'a0', 'cvt');
    const left = Object.values(line.wingAfter).reduce((n, v) => n + v, 0);
    assert.ok(left <= line.after * 1, `tohum ${seed}: kalan ${left}, gemi ${line.after}`);
    for (const e of (deckOf(x) || { embarked: [] }).embarked) assert.equal(e.aboard, e.lost + (e.withShip || 0) + line.wingAfter[e.typeId]);
    if (line.after > 0 && line.after < 3) partial += 1;
  }
  assert.ok(partial >= 3, `kismen batan ${partial}`);
});

// ---------------------------------------------------------------- sunucu kurulumu

const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
function setup() {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Hava grubu', admin });
  const run = (kind, payload = {}, ctx) => applyOp(s, admin, { kind, ...payload }, ctx);
  const open = run('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).data.layer;
  const fa = run('faction:create', { faction: { name: 'Mavi' } }).data.faction;
  const fb = run('faction:create', { faction: { name: 'Kızıl' } }).data.faction;
  run('faction:relation', { a: fa.id, b: fb.id, relation: 'hostile' });
  const mkType = (unitType) => run('unitType:create', { unitType }).data.unitType;
  const cv = mkType({ name: 'Görev Gemisi', category: 'carrier', airWingMax: 30 });
  const weak = mkType({ name: 'Zayıf gemi', category: 'carrier', airWingMax: 30, scores: { health: 0, armor: 0, speed: 0, countermeasures: 0 } });
  const f35 = mkType({ name: 'F-35C', category: 'fighter', scores: { damage: 80, accuracy: 80, stealth: 90 } });
  const heli = mkType({ name: 'MH-60R', category: 'helicopter' });
  const tank = mkType({ name: 'Tank', category: 'tank' });
  const ms = mkType({ name: 'Füze gemisi', category: 'missile_ship', scores: { damage: 100, accuracy: 100 } });
  const mk = (extra, km) => run('item:create', { item: { type: 'marker', layerId: open.id, geometry: { type: 'Point', coordinates: [35 + km / 92.2, 33.9] }, ...extra } }).data.item;
  return { s, admin, run, open, fa, fb, cv, weak, f35, heli, tank, ms, mk };
}
const failsWith = (fn, tr, en) => assert.throws(fn, (e) => tr.test(e.message) && en.test(e.messageEn));
const live = (s, id) => s.items.find((x) => x.id === id);

test('M-2 sunucu: kapasite kullanimdaki hava grubunun altina indirilemez; battle:apply yalniz raporun yazdigini uygular', () => {
  const { s, run, fa, fb, cv: weak, f35, heli, ms, mk } = setup();
  const it = mk({ title: 'Görev Grubu', factionId: fa.id, forces: [{ typeId: weak.id, count: 2, embarked: [{ typeId: f35.id, count: 40 }, { typeId: heli.id, count: 20 }] }] }, 0);
  failsWith(() => run('unitType:update', { id: weak.id, patch: { airWingMax: 10 } }),
    /1 ikondaki hava grubuna yetmiyor: gemi başına en az 30 olmalı/, /at least 30 per ship/);
  failsWith(() => run('unitType:update', { id: weak.id, patch: { airWingMax: 29 } }), /en az 30/, /at least 30/);
  run('unitType:update', { id: weak.id, patch: { airWingMax: null } }); // varsayilan 40 yeter
  run('unitType:update', { id: weak.id, patch: { airWingMax: 30 } });
  // Geri alma gibi bir yol kapasiteyi yine de dusurduyse: motor fazlayi kaldirmaz, rapor ile kalici sonuc ayni
  s.unitTypes = s.unitTypes.map((u) => (u.id === weak.id ? { ...u, airWingMax: 10 } : u));
  let checked = 0;
  for (let seed = 1; seed <= 12 && checked < 1; seed++) {
    const navy = mk({ title: `D${seed}`, factionId: fb.id, forces: [{ typeId: ms.id, count: 4 }] }, 80);
    const rep = run('battle:simulate', { sideA: [navy.id], sideB: [it.id], seed, rounds: 1,
      sorties: { [it.id]: { [weak.id]: { [f35.id]: 0, [heli.id]: 0 } } } }, { simulate: simulateBattle }).data.battle;
    const line = rep.sides[1].units[0].lines[0];
    if (line.after !== 1) continue;
    checked += 1;
    const d = rep.carrier.find((x) => x.itemId === it.id);
    for (const e of d.embarked) assert.equal(e.aboard, e.lost + (e.withShip || 0) + line.wingAfter[e.typeId]);
    assert.ok(Object.values(line.wingAfter).reduce((n, v) => n + v, 0) <= 10);
    run('battle:apply', { id: rep.id });
    const after = live(s, it.id).forces.find((x) => x.typeId === weak.id);
    assert.deepEqual(Object.fromEntries(after.embarked.map((e) => [e.typeId, e.count])), line.wingAfter, 'yazilan = rapor');
  }
  assert.equal(checked, 1, 'senaryo: iki gemiden biri batti');
});

// ---------------------------------------------------------------- M-3

test('M-3: kart kategorisi hava grubunu gecersiz kilacaksa reddedilir; ice aktarma hava grubunu temizler; delege ozeti yalniz gemide', () => {
  const { s, run, fa, cv, f35, heli, tank, mk } = setup();
  const it = mk({ title: 'Görev Grubu', factionId: fa.id, forces: [{ typeId: cv.id, count: 1, embarked: [{ typeId: f35.id, count: 10 }, { typeId: heli.id, count: 4 }] }] }, 0);
  failsWith(() => run('unitType:update', { id: cv.id, patch: { category: 'warship' } }),
    /1 ikonda hava grubu taşıyor; kategorisini değiştirmeden önce o ikonlarda "Hava grubunu kaldır"/, /carries an air wing on 1 icon/);
  failsWith(() => run('unitType:update', { id: f35.id, patch: { category: 'bomber' } }), /hava grubunda; bu kategori gemiye binemez/, /cannot embark/);
  run('unitType:update', { id: heli.id, patch: { category: 'drone' } }); // binebilen kategoriler arasi serbest
  run('item:update', { id: it.id, patch: { forces: [{ typeId: cv.id, count: 1, embarked: null }] } });
  run('unitType:update', { id: cv.id, patch: { category: 'warship' } }); // hava grubu kalkinca serbest
  // Ice aktarma: tank satirinda hava grubu, bombardiman ve kapasite ustu temizlenir
  const project = {
    format: PROJECT_FORMAT, version: PROJECT_VERSION,
    profiles: [{ username: 'masa', role: 'admin', passHash: FAKE_HASH }],
    layers: [{ id: 'l_aaaaaa', name: 'A', visibility: { mode: 'public' } }],
    factions: [{ id: 'f_aaaaaa', name: 'Mavi' }],
    unitTypes: [
      { id: 'u_ship0001', name: 'Gemi', category: 'carrier', airWingMax: 30 }, { id: 'u_jet00001', name: 'F35', category: 'fighter' },
      { id: 'u_bomb0001', name: 'B', category: 'bomber' }, { id: 'u_tank0001', name: 'T', category: 'tank' },
    ],
    items: [{ id: 'i_aaaaaa', type: 'marker', layerId: 'l_aaaaaa', factionId: 'f_aaaaaa', geometry: { type: 'Point', coordinates: [35, 34] }, forces: [
      { typeId: 'u_ship0001', count: 1, embarked: [{ typeId: 'u_jet00001', count: 900 }, { typeId: 'u_bomb0001', count: 4 }] },
      { typeId: 'u_tank0001', count: 3, embarked: [{ typeId: 'u_tank0001', count: 5 }] },
    ] }],
  };
  const back = sessionFromProject(project);
  assert.deepEqual(back.items[0].forces, [
    { typeId: 'u_ship0001', count: 1, embarked: [{ typeId: 'u_jet00001', count: 30 }] },
    { typeId: 'u_tank0001', count: 3 },
  ]);
  // Delege ozeti: eski bozuk kayitta tank satiri hava grubu gostermez
  const delegate = makeProfile({ username: 'del', displayName: 'Delege', role: 'delegate', passHash: FAKE_HASH });
  const legacy = { ...live(s, it.id), forces: [{ typeId: tank.id, count: 1, embarked: [{ typeId: f35.id, count: 3 }] }] };
  const view = viewOfItem(delegate, legacy, s.layers[0], s.unitTypes, '');
  assert.deepEqual(view.forcesView, [{ name: 'Tank', category: 'tank', count: 1 }]);
});

// ---------------------------------------------------------------- M-4 ve U-4 (motor)

test('M-4: hic hava araci kalkmadan batan gemi "hava saldirisi" yazmaz; U-4: gemide tutulan hava grubu tabloda ve notta', () => {
  let sunk = 0;
  for (let seed = 1; seed <= 10; seed++) {
    const r = battle([unit('a0', 0, [ship(1, [{ typeId: 'f35', count: 20, sortie: 0 }, { typeId: 'heli', count: 8, sortie: 0 }], 'cvw')])],
      [unit('b0', 100, rows({ ms: 8 }))], { seed, postureB: 'attack' });
    if (lineOf(r, 'a0', 'cvw').after !== 0) continue;
    sunk += 1;
    assert.ok(!r.notes.some((n) => n.tr.startsWith('Uçak gemisi hava saldırısı')), 'saldiri notu yok');
    assert.ok(r.notes.some((n) => n.tr === 'Uçak gemisi battı: a0 / cvw: gemideki 28 hava aracı gemiyle birlikte gitti. Rapor uygulanınca gemideki hava grubundan düşer.'
      && n.en.startsWith('Carrier sunk: a0 / cvw: 28 aircraft aboard went down with the ship.')));
  }
  assert.ok(sunk >= 2, `batan ${sunk}`);
  const held = battle([unit('a0', 0, [ship(1, [{ typeId: 'f35', count: 12, sortie: 0 }, { typeId: 'heli', count: 4, sortie: 0 }])])], [unit('b0', 50, rows({ tank: 20 }))]);
  const d = deckOf(held);
  assert.deepEqual(d.embarked.map((e) => [e.typeId, e.aboard, e.launched, e.lost]), [['f35', 12, 0, 0], ['heli', 4, 0, 0]]);
  assert.equal(d.aircraft, 0);
  assert.ok(held.notes.some((n) => n.tr === 'Uçak gemisi: a0 / cv hava grubu Kriz Masasının seçimiyle gemide kaldı (f35 12, heli 4); gemi saldırmadı.'
    && /stayed aboard by the Crisis Staff's choice \(f35 12, heli 4\)/.test(n.en)));
  assert.ok(!held.notes.some((n) => n.tr.startsWith('Uçak gemisi hava saldırısı')));
  // Kismi secimde eski not kalir
  const part = battle([unit('a0', 0, [ship(1, [{ typeId: 'f35', count: 12, sortie: 6 }])])], [unit('b0', 50, rows({ tank: 20 }))]);
  assert.ok(part.notes.some((n) => n.tr.startsWith('Uçak gemisi hava saldırısı: a0 / cv hava grubu (f35 6 kalktı) saldırdı')));
});

// ---------------------------------------------------------------- U-1 ve U-2

test('U-1/U-2: eski gecersiz durum ikonun birlik listesini kilitlemez; durumu kotulestiren duzenleme reddedilir', () => {
  const { s, run, fa, cv, f35, heli, tank, mk } = setup();
  const it = mk({ title: 'Görev Grubu', factionId: fa.id, forces: [{ typeId: cv.id, count: 1, embarked: [{ typeId: f35.id, count: 20 }, { typeId: heli.id, count: 8 }] }] }, 0);
  // Gecersiz durum geri alma gibi bir yoldan: kart kapasitesi 10 (28/10)
  s.unitTypes = s.unitTypes.map((u) => (u.id === cv.id ? { ...u, airWingMax: 10 } : u));
  const cur = () => live(s, it.id).forces;
  run('item:update', { id: it.id, patch: { forces: [...cur(), { typeId: tank.id, count: 3 }] } });
  run('item:update', { id: it.id, patch: { forces: [{ typeId: cv.id, count: 1, embarked: [{ typeId: f35.id, count: 15 }, { typeId: heli.id, count: 8 }] }, { typeId: tank.id, count: 3 }] } });
  run('item:update', { id: it.id, patch: { forces: [{ typeId: cv.id, count: 2 }, { typeId: tank.id, count: 3 }] } }); // gemi eklemek
  failsWith(() => run('item:update', { id: it.id, patch: { forces: [{ typeId: cv.id, count: 2, embarked: [{ typeId: f35.id, count: 16 }, { typeId: heli.id, count: 8 }] }] } }),
    /kapasiteyi aşıyor: 24\/20/, /24\/20/);
  failsWith(() => run('item:update', { id: it.id, patch: { forces: [{ typeId: cv.id, count: 1 }] } }), /23\/10/, /23\/10/);
  // Gemideki tur sonradan bombardiman oldu (eski kayit): ayni ya da daha az sayi kabul, artis reddedilir
  s.unitTypes = s.unitTypes.map((u) => (u.id === heli.id ? { ...u, category: 'bomber' } : u));
  run('item:update', { id: it.id, patch: { forces: [{ typeId: cv.id, count: 2, embarked: [{ typeId: f35.id, count: 15 }, { typeId: heli.id, count: 6 }] }, { typeId: tank.id, count: 3 }] } });
  failsWith(() => run('item:update', { id: it.id, patch: { forces: [{ typeId: cv.id, count: 2, embarked: [{ typeId: f35.id, count: 15 }, { typeId: heli.id, count: 7 }] }] } }), /binemez/, /cannot embark/);
  s.unitTypes = s.unitTypes.map((u) => (u.id === heli.id ? { ...u, category: 'helicopter' } : u));
  // Kart sonradan savas gemisi oldu (eski kayit): yama kilitlenmez; hava grubunu acikca tasiyan eski istemci de artirmadikca
  // gecer; eski istemcinin alansiz satiri hava grubunu tasimaz
  s.unitTypes = s.unitTypes.map((u) => (u.id === cv.id ? { ...u, category: 'warship' } : u));
  run('item:update', { id: it.id, patch: { forces: [{ typeId: cv.id, count: 2, embarked: [{ typeId: f35.id, count: 15 }, { typeId: heli.id, count: 6 }] }, { typeId: tank.id, count: 5 }] } });
  failsWith(() => run('item:update', { id: it.id, patch: { forces: [{ typeId: cv.id, count: 2, embarked: [{ typeId: f35.id, count: 16 }, { typeId: heli.id, count: 6 }] }] } }),
    /yalnız uçak gemisi/, /only be added to an aircraft carrier/);
  run('item:update', { id: it.id, patch: { forces: [{ typeId: cv.id, count: 3 }, { typeId: tank.id, count: 4 }] } });
  assert.deepEqual(cur(), [{ typeId: cv.id, count: 3 }, { typeId: tank.id, count: 4 }]);
  // Istemci: ucak gemisi olmayan satirin hava grubu acikca kaldirilir
  const types = [{ id: 'w', category: 'warship' }, { id: 'c', category: 'carrier' }];
  assert.deepEqual(W.forcesPatch([{ typeId: 'w', count: 1, embarked: [{ typeId: 'x', count: 2 }] }, { typeId: 'c', count: 1, embarked: [] }], types),
    [{ typeId: 'w', count: 1, embarked: null }, { typeId: 'c', count: 1, embarked: [] }]);
  assert.deepEqual(A.keepEmbarked([{ typeId: 'w', count: 1, embarked: [{ typeId: 'x', count: 2 }] }], [{ typeId: 'w', count: 2 }], types), [{ typeId: 'w', count: 2 }]);
  // Istemcinin kapasite kurali sunucuyla ayni: asim varken gemi eklemek serbest, azaltmak (asimi buyutmek) degil
  const T = [{ id: 'c', category: 'carrier', airWingMax: 10 }, { id: 'j', category: 'fighter' }, { id: 'b', name: 'B', category: 'bomber' }];
  const row = { typeId: 'c', count: 1, embarked: [{ typeId: 'j', count: 28 }] };
  assert.equal(W.countCheck(row, T[0], 2), null);
  assert.match(W.countCheck({ ...row, count: 2 }, T[0], 1).tr, /28\/10/);
  assert.equal(W.wingEdit([row], 0, T, (l) => W.wingSet(l, 'j', 20)).error, null, 'azaltmak serbest');
  assert.match(W.wingEdit([row], 0, T, (l) => W.wingSet(l, 'j', 29)).error.tr, /29\/10/);
  // Bolum durumu cizimde: asim ve gemiye binemeyen tur
  const status = W.wingStatus({ typeId: 'c', count: 1, embarked: [{ typeId: 'j', count: 28 }, { typeId: 'b', count: 2 }] }, T);
  assert.match(status.tr, /"B" artık uçak gemisine binemez.*30\/10.*Kapasitenin üstündeki hava araçları kalkmaz/);
  assert.match(status.en, /"B" can no longer embark.*30\/10.*Aircraft over capacity do not take off/);
  assert.equal(W.wingStatus({ typeId: 'c', count: 1, embarked: [{ typeId: 'j', count: 8 }] }, T), null);
});

// ---------------------------------------------------------------- U-3

test('U-3: hava grubu tanimli geminin erisimi gemideki hava araclarinin en uzun menzili; serit ve halka bu yardimciyi kullanir', () => {
  const T = [{ id: 'c', category: 'carrier', rangeKm: 600 }, { id: 'h', category: 'helicopter', rangeKm: 150 }, { id: 'j', category: 'fighter', rangeKm: 900 }, { id: 'd', category: 'drone' }];
  assert.equal(A.wingReachKm({ typeId: 'c', count: 1 }, T), null, 'soyut hava grubu: kartin menzili');
  assert.equal(A.wingReachKm({ typeId: 'c', count: 1, embarked: [{ typeId: 'h', count: 6 }] }, T), 150);
  assert.equal(A.wingReachKm({ typeId: 'c', count: 1, embarked: [{ typeId: 'h', count: 6 }, { typeId: 'j', count: 0 }] }, T), 150, 'sayisi 0 olan tur sayilmaz');
  assert.equal(A.wingReachKm({ typeId: 'c', count: 1, embarked: [{ typeId: 'd', count: 2 }] }, T) > 0, true, 'kartta menzil yoksa kategorinin');
  assert.equal(A.wingReachKm({ typeId: 'c', count: 1, embarked: [] }, T), 0);
  const renderJs = read('public/js/render.js');
  assert.match(read('public/js/unit-text.js'), /wingReachKm\(line, store\.raw\.unitTypes/);
  assert.match(renderJs, /wingReachKm\(line, store\.raw\.unitTypes/);
  assert.match(renderJs, /t\('hava grubu', 'air wing'\)/);
});

// ---------------------------------------------------------------- U-4 (pencere), U-8, U-9

test('U-4: catisma penceresi hicbir hava araci kalkmayacak gemiyi soyler; U-8: sigmayan oneri tur eklemeden reddedilir; U-9: bos hava grubu notu', () => {
  const wings = [{ itemId: 'i1', shipTypeId: 'c', shipName: 'Nimitz', ships: 1, entries: [{ typeId: 'j', aboard: 10 }, { typeId: 'h', aboard: 4 }] }];
  const picks = new Map([[W.sortieKey('i1', 'c', 'j'), 0], [W.sortieKey('i1', 'c', 'h'), 0]]);
  assert.deepEqual(W.groundedWarnings(wings, picks, () => 'Görev Grubu'), [{
    tr: 'Görev Grubu / Nimitz: hiçbir hava aracı kalkmayacak, gemi saldırmaz.', en: 'Görev Grubu / Nimitz: no aircraft will take off, the ship will not attack.',
  }]);
  picks.set(W.sortieKey('i1', 'c', 'h'), 1);
  assert.deepEqual(W.groundedWarnings(wings, picks, () => 'x'), []);
  assert.match(read('public/js/battle.js'), /groundedWarnings\(/);
  // U-8
  const ship = { id: 'c', category: 'carrier', airWingMax: 90 };
  const row = { typeId: 'c', count: 1, embarked: [{ typeId: 'f16', count: 80 }] };
  const plan = { create: [{ id: 'a' }], entries: [{ catalogId: 'a', count: 40 }, { catalogId: 'b', count: 24 }] };
  assert.deepEqual(W.suggestedOverflow(row, ship, plan), A.capacityText(144, 90));
  assert.equal(W.suggestedOverflow({ ...row, embarked: [] }, ship, plan), null);
  const forcesJs = read('public/js/panels/forces.js');
  assert.ok(forcesJs.indexOf('suggestedOverflow(') < forcesJs.indexOf("op('unitType:create'"), 'kapasite tur eklemeden once');
  // U-9
  assert.match(W.wingHint([]).tr, /^Gemide hava aracı yok: gemi saldırmaz/);
  assert.match(W.wingHint([{ typeId: 'j', count: 0 }]).en, /^No aircraft aboard: the ship does not attack/);
  assert.match(W.wingHint(null).tr, /^Hava grubu seçilmedi/);
  assert.match(W.wingHint([{ typeId: 'j', count: 2 }]).tr, /^Her hava aracı kendi türüyle/);
});

// ---------------------------------------------------------------- U-5, U-6, U-7, U-11 (kaynak ve metin)

test('U-5/U-6/U-7/U-11: odak geri gelir; katalog ayri dugme; rapor sutunlari "Verdirilen kayıp" ve "Uçan"; helikopter etiketi', () => {
  const forcesJs = read('public/js/panels/forces.js');
  const inspector = read('public/js/panels/inspector.js');
  const battleJs = read('public/js/battle.js');
  // U-5: sil dugmeleri data-field tasir; silmede odak bir sonraki ogeye
  assert.match(forcesJs, /field: `forces\.wing\.\$\{line\.typeId\}\.\$\{e\.typeId\}\.remove`/);
  assert.match(forcesJs, /field: `forces\.\$\{i\}\.remove`/);
  assert.match(inspector, /focusNext/);
  // U-6: "Katalogdan sec" hava grubu seçicisinde secenek degil, ayri dugme
  const addSel = forcesJs.slice(forcesJs.indexOf('function wingAddSelect'), forcesJs.indexOf('function wingBlock'));
  assert.ok(!addSel.includes('FROM_CATALOG'), 'secenek degil');
  assert.match(addSel, /Katalogdan seç/);
  // U-7
  assert.ok(!battleJs.includes("'Verilen kayıp"), 'eski baslik yok');
  assert.match(battleJs, /Verdirilen kayıp \(yaklaşık\)/);
  assert.match(battleJs, /t\('Uçan', 'Took off'\)/);
  // U-11
  const units = read('shared/units.js');
  assert.match(units, /mk\('helicopter', 'Helikopter', 'Helicopter',/);
});

// ---------------------------------------------------------------- 2. gecis: D-1 (karsilayan geminin dusen hava araci kalici)

// Vuran gemide guclu F-35C, karsilayan gemide zayif Su-33: karsilayan ikonun kendi satirlari ates etmez ve kayip vermez, yalniz
// gemisinden kalkan savas ucaklari duser. Rapor tablosu (wingAfter) bu ikonu da tasimali; yoksa battle:apply kaybi yazamaz
const SU = card('su33', 'fighter', { stealth: 0, countermeasures: 0, maneuver: 10, health: 20 });
const screenStrike = (seed) => simulateBattle({
  mode: 'strike', approach: 'standoff', unitTypes: [...TYPES.filter((x) => x.id !== 'su33'), SU], rounds: 3, seed,
  sides: [
    { key: 'A', posture: 'attack', units: [unit('a0', 0, [ship(1, [{ typeId: 'f35', count: 30 }])])] },
    { key: 'B', posture: 'defend', units: [unit('b0', 300, rows({ tank: 20 })), unit('c0', 150, [ship(1, [{ typeId: 'su33', count: 20 }])], { role: 'screen' })] },
  ],
});

test('D-1 motor: karsilayan geminin dusen hava araci, gemisi vurulmasa da rapor tablosunda (wingAfter) yer alir', () => {
  let lossy = 0;
  let shipIntact = 0;
  for (let seed = 1; seed <= 30; seed++) {
    const r = screenStrike(seed);
    const d = deckOf(r, 'c0');
    if (!d || !(d.lost > 0)) continue;
    lossy += 1;
    assert.equal(d.role, 'screen');
    const u = unitOf(r, 'c0');
    assert.ok(u, `tohum ${seed}: karsilayan ikon raporun tablosunda`);
    assert.equal(u.role, 'screen');
    const line = lineOf(r, 'c0', 'cv');
    const su = d.embarked.find((e) => e.typeId === 'su33');
    assert.equal(line.wingAfter.su33, su.aboard - su.lost - (su.withShip || 0), `tohum ${seed}: kalan = gemideki - dusen`);
    if (line.after === line.before) shipIntact += 1;
  }
  assert.ok(lossy >= 10, `senaryo: karsilayan Su-33 dustu (${lossy})`);
  assert.ok(shipIntact >= 5, `senaryo: gemisi vurulmamis karsilayan (${shipIntact})`);
});

test('D-1 sunucu: uzaktan vurusta karsilayan geminin dusen hava araclari battle:apply ile gemiden kalici duser', () => {
  let checked = 0;
  let intact = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const { s, run, fa, fb, cv, f35, tank, mk } = setup();
    const su = run('unitType:create', { unitType: { name: 'Su-33', category: 'fighter', scores: { stealth: 0, countermeasures: 0, maneuver: 10, health: 20 } } }).data.unitType;
    const shooter = mk({ title: 'Vuran', factionId: fa.id, forces: [{ typeId: cv.id, count: 1, embarked: [{ typeId: f35.id, count: 30 }] }] }, 0);
    const target = mk({ title: 'Hedef', factionId: fb.id, forces: [{ typeId: tank.id, count: 20 }] }, 300);
    const guard = mk({ title: 'Karşılayan', factionId: fb.id, forces: [{ typeId: cv.id, count: 1, embarked: [{ typeId: su.id, count: 20 }] }] }, 150);
    const rep = run('battle:strike', { shooters: [shooter.id], target: target.id, salvos: 3, seed }, { simulate: simulateBattle }).data.battle;
    const d = (rep.carrier || []).find((x) => x.itemId === guard.id);
    if (!d || !(d.lost > 0)) continue;
    checked += 1;
    const g = rep.sides.flatMap((x) => x.units).find((u) => u.itemId === guard.id);
    if (g && g.lines.every((l) => l.after === l.before)) intact += 1;
    const e = d.embarked[0];
    run('battle:apply', { id: rep.id });
    const left = live(s, guard.id).forces.find((x) => x.typeId === cv.id);
    assert.deepEqual(left.embarked, [{ typeId: su.id, count: e.aboard - e.lost - (e.withShip || 0) }], `tohum ${seed}: rapordaki kayip gemiden duser`);
  }
  assert.ok(checked >= 6, `senaryo: karsilayan hava araci dustu (${checked})`);
  assert.ok(intact >= 1, `senaryo: gemisi saglam karsilayan (${intact})`);
});

// ---------------------------------------------------------------- 2. gecis: D-2 (sabitlenmemis iki kural)

test('D-2a: wingReachKm sayisi pozitif iki turun en uzun menzilidir (helikopter 150, savas ucagi 900)', () => {
  const T = [{ id: 'c', category: 'carrier', rangeKm: 600 }, { id: 'h', category: 'helicopter', rangeKm: 150 }, { id: 'j', category: 'fighter', rangeKm: 900 }];
  assert.equal(A.wingReachKm({ typeId: 'c', count: 1, embarked: [{ typeId: 'h', count: 6 }, { typeId: 'j', count: 4 }] }, T), 900);
  assert.equal(A.wingReachKm({ typeId: 'c', count: 1, embarked: [{ typeId: 'j', count: 4 }, { typeId: 'h', count: 6 }] }, T), 900, 'sira fark etmez');
});

test('D-2b: iki gemiden biri batinca havadaki hava araclarinin payi da gemiyle gider (inecek guverte kalmadi)', () => {
  let checked = 0;
  for (let seed = 1; seed <= 40 && checked < 2; seed++) {
    const r = battle([unit('a0', 0, [ship(2, [{ typeId: 'jet', count: 10 }], 'cvw')])], [unit('b0', 100, rows({ ms: 1, tank: 5 }))], { seed, rounds: 1, postureB: 'attack' });
    const line = lineOf(r, 'a0', 'cvw');
    const jet = typeRow(r, 'jet');
    if (line.after !== 1 || !(jet.launched > 0) || jet.lost >= 10) continue;
    checked += 1;
    assert.equal(jet.withShip, Math.round((10 - jet.lost) / 2), `tohum ${seed}: ucan turun yarisi batan gemiyle gider`);
    assert.ok(jet.withShip > 0);
    assert.equal(line.wingAfter.jet, 10 - jet.lost - jet.withShip);
  }
  assert.ok(checked >= 1, 'senaryo: iki gemiden biri batti, hava araclari ucmustu');
});

// ---------------------------------------------------------------- 3. gecis: D-3 (TurboFan siniri) ve D-4 (kayipsiz karsilayan)

// V8, bayt kodu --max-optimized-bytecode-size'tan (Node 24'te 61440) uzun islevi TurboFan ile eniyilemez. v22 bloklari
// simulateBattle govdesinde iken sinir asildi ve her catisma (hava grubu tanimsiz olanlar da) yaklasik %40 yavasladi; en buyuk
// izinli catisma sunucunun 200 sn tavanina yaklasti. Bekci: govde sinirin altinda kalir, sonraki surum sessizce asamaz
test('D-3: simulateBattle bayt kodu V8 TurboFan sinirinin altinda (eniyilenebilir)', () => {
  const opts = spawnSync(process.execPath, ['--v8-options'], { encoding: 'utf8' }).stdout || '';
  const m = /default: --max-optimized-bytecode-size=(\d+)/.exec(opts);
  const limit = m ? Number(m[1]) : 61440;
  const code = `const { simulateBattle } = await import(${JSON.stringify(new URL('shared/combat.js', ROOT_URL).href)});
simulateBattle({ sides: [{ units: [] }, { units: [] }] });`;
  const out = spawnSync(process.execPath, ['--print-bytecode', '--print-bytecode-filter=simulateBattle', '--input-type=module', '-e', code],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  assert.equal(out.status, 0, out.stderr);
  const len = /\[generated bytecode for function: simulateBattle [^\n]*\n\s*Bytecode length: (\d+)/.exec(out.stdout);
  assert.ok(len, 'V8 simulateBattle bayt kodunu yazdi');
  const n = Number(len[1]);
  assert.ok(n < limit, `simulateBattle bayt kodu ${n}, TurboFan siniri ${limit}: v22 bloklari modul duzeyi islevlerde kalmali`);
});

test('D-4: kayip vermeden ates eden karsilayan geminin hava grubu da rapor tablosunda (wingAfter tam sayi)', () => {
  // Karsilayan F-35'ler kayipsiz ates eder, karsilayan ikonun kendi satiri ates etmez, gemisi vurulmaz. Iki yol: (a) vuran
  // bombardiman ucagina ates (ates dongusu gemi satirini da "ates etti" sayar), (b) kamikaze dalgasini onleme (kamikaze adimi
  // yalniz hava aracini "ates etti" sayar; bunu D-1 kosulunun w.fired kolu tasir). Gemi ucus yolundan 10 km acikta: yakin
  // savunmasi (CARRIER_CIWS_KM) ates etmez
  const T = [...TYPES, card('bomber', 'bomber'), card('lm', 'loitering_munition')];
  const run = (seed, attack, km) => simulateBattle({
    mode: 'strike', approach: 'standoff', unitTypes: T, rounds: 3, seed,
    sides: [
      { key: 'A', posture: 'attack', units: [unit('a0', 0, attack)] },
      { key: 'B', posture: 'defend', units: [unit('b0', km, rows({ tank: 20 })), unit('c0', km / 2, [ship(1, [{ typeId: 'f35', count: 10 }])], { role: 'screen', lat: 10 / KM })] },
    ],
  });
  for (let seed = 1; seed <= 5; seed++) {
    for (const [label, r, fired] of [
      ['bombardiman', run(seed, rows({ bomber: 6 }), 300), (x) => deckOf(x, 'c0').inflicted > 0],
      ['kamikaze', run(seed, rows({ lm: 40 }), 80), (x) => x.kamikaze[0].downed > 0],
    ]) {
      const d = deckOf(r, 'c0');
      assert.equal(d.lost, 0, `${label} tohum ${seed}: senaryo kayipsiz`);
      assert.ok(fired(r), `${label} tohum ${seed}: senaryo: karsilayan ates etti`);
      assert.ok(unitOf(r, 'c0'), `${label} tohum ${seed}: karsilayan ikon tabloda`);
      const line = lineOf(r, 'c0', 'cv');
      assert.equal(line.after, line.before, 'gemi vurulmadi');
      assert.deepEqual(line.wingAfter, { f35: 10 });
    }
  }
});
