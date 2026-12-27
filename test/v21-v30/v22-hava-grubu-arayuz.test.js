// Nomos: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi. SPEC-v22 3: ucak gemisinin hava grubu arayuzu.
// Saf islevler (public/js/panels/airwing-ui.js): birlik listesi yamasi hava grubunu korur, hava grubu duzenleme ve kapasite
// uyarisi, gemi sayisi dusunce kapasite uyarisi, onerilen hava grubu plani, catisma ve uzaktan vurus penceresinin sorti secimi
// (yalniz azalan secim gider), "Yeniden simule et" icin secimin canli hava grubuna sigdirilmasi, rapor tablosunun tur tur
// satirlari. Kaynak denetimi: inspector, pencereler, rapor ve sunucunun rapora yazdigi secim. Tarayicida davranis
// tools/duman/senaryolar/s22_hava_grubu.py'de. Sayilar oyun degeridir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { registerHooks } from 'node:module';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const ROOT_URL = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT_URL).href, context);
    return next(specifier, context);
  },
});
const W = await import('../../public/js/panels/airwing-ui.js');
const { setLang } = await import('../../shared/i18n.js');
const { unitTypeFromRecord } = await import('../../public/js/panels/war-catalog-core.js');
const { simulateBattle } = await import('../../shared/combat.js');
const { applyOp, newSessionData, makeProfile } = await import('../../server/ops.js');

const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
function fnBody(src, head) {
  const at = src.indexOf(head);
  assert.ok(at >= 0, head);
  const end = src.indexOf('\n}\n', at);
  return src.slice(at, end + 2);
}

const TYPES = [
  { id: 'cv', name: 'Nimitz', category: 'carrier', airWingMax: 30 },
  { id: 'cv2', name: 'Kuznetsov', category: 'carrier' },
  { id: 'fa18', name: 'F/A-18E', category: 'fighter' },
  { id: 'heli', name: 'MH-60R', category: 'helicopter' },
  { id: 'uav', name: 'MQ-25', category: 'drone' },
  { id: 'bomb', name: 'B-52', category: 'bomber' },
  { id: 'kam', name: 'Kamikaze', category: 'loitering_munition' },
  { id: 'tank', name: 'Tank', category: 'tank' },
];

// ---------------------------------------------------------------- birlik listesi yamasi

test('yama: hava grubu satirla birlikte gider; alan yoksa satir eskisi gibi { typeId, count }; null kaldirma isaretidir', () => {
  const forces = [
    { typeId: 'tank', count: 5 },
    { typeId: 'cv', count: 1, embarked: [{ typeId: 'fa18', count: 12 }, { typeId: 'heli', count: 4 }] },
    { typeId: 'cv2', count: 1, embarked: null },
  ];
  const out = W.forcesPatch(forces);
  assert.deepEqual(out, [
    { typeId: 'tank', count: 5 },
    { typeId: 'cv', count: 1, embarked: [{ typeId: 'fa18', count: 12 }, { typeId: 'heli', count: 4 }] },
    { typeId: 'cv2', count: 1, embarked: null },
  ]);
  assert.ok(!('embarked' in out[0]), 'hava grubu olmayan satira alan eklenmez');
  out[1].embarked[0].count = 99;
  assert.equal(forces[1].embarked[0].count, 12, 'kopya: yama kaynak satiri degistirmez');
});

test('yama: tur degisince hava grubu ucak gemisinde kalir, baska kategoride acikca kaldirilir (null)', () => {
  const row = { typeId: 'cv', count: 2, embarked: [{ typeId: 'fa18', count: 10 }] };
  assert.deepEqual(W.retypeRow(row, 'cv2', TYPES), { typeId: 'cv2', count: 2, embarked: [{ typeId: 'fa18', count: 10 }] });
  assert.deepEqual(W.retypeRow(row, 'tank', TYPES), { typeId: 'tank', count: 2, embarked: null });
  assert.deepEqual(W.retypeRow({ typeId: 'tank', count: 3 }, 'fa18', TYPES), { typeId: 'fa18', count: 3 });
});

// ---------------------------------------------------------------- hava grubu duzenleme

test('hava grubu: yalniz savas ucagi, helikopter ve IHA secilir; bombardiman ve kamikaze listede yok', () => {
  assert.deepEqual(W.wingTypeList(TYPES).map((u) => u.id), ['fa18', 'heli', 'uav']);
});

test('hava grubu: ekleme alani yoksa acar, ayni turu toplar; kapasite asilirsa iki dilli uyari ve yama yok', () => {
  const forces = [{ typeId: 'tank', count: 5 }, { typeId: 'cv', count: 1 }];
  const r1 = W.wingEdit(forces, 1, TYPES, (list) => W.wingAdd(list, 'fa18', 12));
  assert.equal(r1.error, null);
  assert.deepEqual(r1.forces, [{ typeId: 'tank', count: 5 }, { typeId: 'cv', count: 1, embarked: [{ typeId: 'fa18', count: 12 }] }]);
  assert.deepEqual(r1.load, { used: 12, max: 30, over: false });
  const r2 = W.wingEdit(r1.forces, 1, TYPES, (list) => W.wingAdd(list, 'fa18', 6));
  assert.deepEqual(r2.forces[1].embarked, [{ typeId: 'fa18', count: 18 }]);
  const r3 = W.wingEdit(r2.forces, 1, TYPES, (list) => W.wingSet(W.wingAdd(list, 'heli', 1), 'heli', 13));
  assert.equal(r3.forces, null, 'asan yama gonderilmez');
  assert.match(r3.error.tr, /Hava grubu kapasiteyi aşıyor: 31\/30/);
  assert.match(r3.error.en, /The air wing exceeds capacity: 31\/30/);
  // sil: tur cikar, alan bos dizi olarak kalir (hava grubu tanimli, gemide hava araci yok)
  const r4 = W.wingEdit(r2.forces, 1, TYPES, (list) => W.wingRemove(list, 'fa18'));
  assert.deepEqual(r4.forces[1], { typeId: 'cv', count: 1, embarked: [] });
  // gecersiz sayi 0'a iner, ondalik yuvarlanir
  assert.deepEqual(W.wingSet([{ typeId: 'fa18', count: 4 }], 'fa18', 2.6), [{ typeId: 'fa18', count: 3 }]);
  assert.deepEqual(W.wingSet([{ typeId: 'fa18', count: 4 }], 'fa18', -3), [{ typeId: 'fa18', count: 0 }]);
});

test('hava grubu: tur siniri ve gemiye binemeyen tur reddedilir; ucak gemisi olmayan satir duzenlenmez', () => {
  const many = Array.from({ length: 12 }, (_, i) => ({ typeId: `x${i}`, count: 1 }));
  const types = [...TYPES, ...many.map((m) => ({ id: m.typeId, name: m.typeId, category: 'fighter' })), { id: 'x12', name: 'x12', category: 'fighter' }];
  const r = W.wingEdit([{ typeId: 'cv2', count: 1, embarked: many }], 0, types, (list) => W.wingAdd(list, 'x12', 1));
  assert.equal(r.forces, null);
  assert.match(r.error.tr, /en fazla 12 hava aracı türü/);
  const bad = W.wingEdit([{ typeId: 'cv', count: 1 }], 0, TYPES, (list) => W.wingAdd(list, 'bomb', 1));
  assert.equal(bad.forces, null);
  assert.match(bad.error.tr, /"B-52" uçak gemisine binemez/);
  const notShip = W.wingEdit([{ typeId: 'tank', count: 1 }], 0, TYPES, (list) => W.wingAdd(list, 'fa18', 1));
  assert.equal(notShip.forces, null);
  assert.match(notShip.error.en, /only be added to an aircraft carrier row/);
});

test('kapasite: gemi sayisi dusunce hava grubu sigmiyorsa uyari; gosterge "12/30"', () => {
  const row = { typeId: 'cv', count: 2, embarked: [{ typeId: 'fa18', count: 40 }] };
  assert.equal(W.countCheck(row, TYPES[0], 2), null);
  assert.match(W.countCheck(row, TYPES[0], 1).tr, /40\/30/);
  assert.equal(W.countCheck(row, TYPES[0], 0), null, 'satir 0 olunca gemi ve hava grubu birlikte kalkar (sunucu kurali)');
  assert.equal(W.countCheck({ typeId: 'cv', count: 2 }, TYPES[0], 1), null, 'hava grubu tanimsiz gemide kapasite yok');
  assert.equal(W.loadText({ typeId: 'cv', count: 1, embarked: [{ typeId: 'fa18', count: 12 }] }, TYPES[0]), '12/30');
  assert.equal(W.loadText({ typeId: 'cv2', count: 2, embarked: [] }, TYPES[1]), '0/80');
});

// ---------------------------------------------------------------- onerilen hava grubu

const REC = (id, category, extra = {}) => ({ id, name: id, nameEn: id, category, scores: {}, multiplier: 1, rangeKm: 500, ...extra });
const CATALOG = [
  REC('nimitz', 'carrier', { airWingMax: 64, suggestedWing: [{ catalogId: 'fa-18ef', count: 44 }, { catalogId: 'mh-60r', count: 11 }, { catalogId: 'yok', count: 3 }, { catalogId: 'b-1b', count: 2 }] }),
  REC('fa-18ef', 'fighter'), REC('mh-60r', 'helicopter'), REC('b-1b', 'bomber'), REC('eski', 'carrier'),
];

test('onerilen hava grubu: komitede olmayan turler olusturulacak, olan kullanilir; sayi gemi sayisiyla carpilir; gecersiz giris atlanir', () => {
  const committee = [{ id: 'u1', name: 'F/A-18E/F', category: 'fighter', catalogId: 'fa-18ef' }];
  const plan = W.suggestedPlan(CATALOG[0], CATALOG, committee, 2);
  assert.deepEqual(plan.create.map((r) => r.id), ['mh-60r']);
  assert.deepEqual(plan.entries, [{ catalogId: 'fa-18ef', count: 88 }, { catalogId: 'mh-60r', count: 22 }]);
  assert.equal(W.suggestedPlan(CATALOG[4], CATALOG, committee, 1), null, 'onerisi olmayan kayit: dugme gizli');
  assert.equal(W.suggestedPlan(null, CATALOG, committee, 1), null);
  // birlestirme: katalog kimligi komitedeki ture cevrilir, var olan turle toplanir
  const map = new Map([['fa-18ef', 'u1'], ['mh-60r', 'u2']]);
  assert.deepEqual(W.mergeSuggested([{ typeId: 'u1', count: 4 }], plan.entries, map), [{ typeId: 'u1', count: 92 }, { typeId: 'u2', count: 22 }]);
});

test('katalog: turun girdisi airWingMax tasir (yalniz kayitta varsa); eski kayit girdisi degismez', () => {
  const withMax = unitTypeFromRecord(CATALOG[0], {});
  assert.equal(withMax.airWingMax, 64);
  const plain = unitTypeFromRecord(CATALOG[4], {});
  assert.ok(!('airWingMax' in plain));
  assert.deepEqual(Object.keys(plain), ['name', 'category', 'scores', 'multiplier', 'rangeKm', 'targets', 'notes', 'catalogId']);
});

// ---------------------------------------------------------------- sorti secimi

const ITEMS = [
  { id: 'i1', forces: [{ typeId: 'tank', count: 3 }, { typeId: 'cv', count: 1, embarked: [{ typeId: 'fa18', count: 12 }, { typeId: 'heli', count: 4 }, { typeId: 'uav', count: 0 }] }] },
  { id: 'i2', forces: [{ typeId: 'cv2', count: 2 }] }, // hava grubu tanimsiz: secim yok
  { id: 'i3', forces: [{ typeId: 'cv2', count: 0, embarked: [{ typeId: 'fa18', count: 5 }] }] }, // gemisi kalmamis
];

test('sorti: yalniz hava grubu tanimli gemiler; sayisi 0 olan tur ve gemisi kalmamis satir listede yok; karsilayanda yalniz savas ucagi', () => {
  const wings = W.carrierWings(ITEMS, TYPES);
  assert.equal(wings.length, 1);
  assert.equal(wings[0].itemId, 'i1');
  assert.equal(wings[0].shipTypeId, 'cv');
  assert.equal(wings[0].shipName, 'Nimitz');
  assert.deepEqual(wings[0].entries.map((e) => [e.typeId, e.aboard, e.category]), [['fa18', 12, 'fighter'], ['heli', 4, 'helicopter']]);
  const screen = W.carrierWings(ITEMS, TYPES, { fightersOnly: true });
  assert.deepEqual(screen[0].entries.map((e) => e.typeId), ['fa18']);
});

test('sorti: varsayilan hepsi (istek alani yok); yalniz azalan secim gider; sinira sigdirilir', () => {
  const wings = W.carrierWings(ITEMS, TYPES);
  const picks = new Map();
  assert.equal(W.sortiesParam(wings, picks), null, 'secim yoksa istek bugunkuyle ayni');
  picks.set(W.sortieKey('i1', 'cv', 'fa18'), 12);
  assert.equal(W.sortiesParam(wings, picks), null, 'hepsi secildiyse alan gitmez');
  picks.set(W.sortieKey('i1', 'cv', 'fa18'), 0);
  assert.deepEqual(W.sortiesParam(wings, picks), { i1: { cv: { fa18: 0 } } }, 'yalniz helikopterler kalkar');
  picks.set(W.sortieKey('i1', 'cv', 'heli'), 2.4);
  picks.set(W.sortieKey('i1', 'cv', 'fa18'), 99);
  assert.deepEqual(W.sortiesParam(wings, picks), { i1: { cv: { heli: 2 } } });
  picks.set(W.sortieKey('i1', 'cv', 'heli'), -1);
  assert.deepEqual(W.sortiesParam(wings, picks), { i1: { cv: { heli: 0 } } });
  assert.equal(W.pickOf(picks, 'i1', 'cv', { typeId: 'uav', aboard: 7 }), 7, 'secilmemis tur: hepsi');
  // kutuda gorunen sayi gemidekini asmaz (fazla yazilan 99, gemide 12)
  assert.equal(W.pickOf(new Map([[W.sortieKey('i1', 'cv', 'fa18'), 99]]), 'i1', 'cv', { typeId: 'fa18', aboard: 12 }), 12);
  assert.equal(W.pickOf(new Map([[W.sortieKey('i1', 'cv', 'fa18'), 'x']]), 'i1', 'cv', { typeId: 'fa18', aboard: 12 }), 12);
});

test('sorti: yeniden simule et secimi canli hava grubuna sigdirir; olmayan tur ve gemi atlanir', () => {
  const raw = { i1: { cv: { fa18: 20, heli: 1, yok: 3 } }, i2: { cv2: { fa18: 1 } }, kayip: { cv: { fa18: 1 } } };
  assert.deepEqual(W.clampSorties(raw, ITEMS, TYPES), { i1: { cv: { heli: 1 } } });
  assert.equal(W.clampSorties({ i1: { cv: { fa18: 12 } } }, ITEMS, TYPES), null, 'hepsine esit secim: alan gitmez');
  assert.equal(W.clampSorties(undefined, ITEMS, TYPES), null);
  assert.equal(W.clampSorties('bozuk', ITEMS, TYPES), null);
});

// ---------------------------------------------------------------- rapor tablosu

test('rapor: hava grubu tanimli gemi tur tur satir verir; soyut hava grubu satiri bu tabloya girmez; sayilar temizlenir', () => {
  const report = {
    carrier: [
      { itemId: 'i0', typeId: 'cv2', name: 'Kuznetsov', side: 'A', aircraft: 12, flown: 6, lost: 1, inflicted: 9 },
      { itemId: 'i1', typeId: 'cv', name: 'Nimitz', side: 'A', aircraft: 16, lost: 3, withShip: 2, inflicted: 40,
        embarked: [
          { typeId: 'fa18', name: 'F/A-18E', category: 'fighter', aboard: 12, launched: 12, lost: 3, inflicted: 38.6 },
          { typeId: 'heli', name: 'MH-60R', category: 'helicopter', aboard: 4, launched: 0, lost: 0, withShip: 2, inflicted: 0 },
        ] },
      { itemId: 'i9', typeId: 'cv', name: 'Nimitz', side: 'B', role: 'screen', aircraft: 4, lost: 1, inflicted: 0,
        embarked: [{ typeId: 'fa18', name: 'F/A-18E', category: 'fighter', aboard: 6, launched: 4, lost: -1, inflicted: 'x' }] },
    ],
  };
  const rows = W.deckRows(report, (id) => ({ i1: 'Görev Grubu', i9: 'Savunma' })[id] || id);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows[0], { name: 'Görev Grubu / Nimitz: F/A-18E', screen: false, aboard: 12, launched: 12, lost: 3, withShip: 0, inflicted: 39 });
  assert.deepEqual(rows[1], { name: 'Görev Grubu / Nimitz: MH-60R', screen: false, aboard: 4, launched: 0, lost: 0, withShip: 2, inflicted: 0 });
  assert.deepEqual(rows[2], { name: 'Savunma / Nimitz: F/A-18E', screen: true, aboard: 6, launched: 4, lost: 0, withShip: 0, inflicted: 0 });
  assert.deepEqual(W.deckRows({}, (x) => x), []);
  assert.deepEqual(W.deckRows({ carrier: 'bozuk' }, (x) => x), []);
});

// ---------------------------------------------------------------- dil

test('iki dil: arayuz metinleri Turkce ve Ingilizce', () => {
  setLang('en', { reload: false });
  try {
    assert.equal(W.wingText(W.capacityError({ typeId: 'cv', count: 1, embarked: [{ typeId: 'fa18', count: 31 }] }, TYPES[0])), 'The air wing exceeds capacity: 31/30. Add ships or remove aircraft.');
  } finally {
    setLang('tr', { reload: false });
  }
  assert.match(W.wingText(W.capacityError({ typeId: 'cv', count: 1, embarked: [{ typeId: 'fa18', count: 31 }] }, TYPES[0])), /^Hava grubu kapasiteyi aşıyor/);
  assert.equal(W.capacityError({ typeId: 'cv', count: 1, embarked: [{ typeId: 'fa18', count: 30 }] }, TYPES[0]), null);
});

// ---------------------------------------------------------------- sunucu: secim rapora yazilir (yeniden simule et)

const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
function setup() {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Hava grubu arayüz', admin });
  const run = (kind, payload = {}, ctx) => applyOp(s, admin, { kind, ...payload }, ctx);
  const open = run('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).data.layer;
  const fa = run('faction:create', { faction: { name: 'Mavi' } }).data.faction;
  const fb = run('faction:create', { faction: { name: 'Kızıl' } }).data.faction;
  run('faction:relation', { a: fa.id, b: fb.id, relation: 'hostile' });
  const mkType = (unitType) => run('unitType:create', { unitType }).data.unitType;
  const cv = mkType({ name: 'Görev Gemisi', category: 'carrier', airWingMax: 30 });
  const jet = mkType({ name: 'F/A-18E', category: 'fighter' });
  const heli = mkType({ name: 'MH-60R', category: 'helicopter' });
  const tank = mkType({ name: 'Tank', category: 'tank' });
  const mk = (extra, km) => run('item:create', { item: { type: 'marker', layerId: open.id, geometry: { type: 'Point', coordinates: [35 + km / 92.2, 33.9] }, ...extra } }).data.item;
  const shipIt = mk({ title: 'Görev Grubu', factionId: fa.id, forces: [{ typeId: cv.id, count: 1, embarked: [{ typeId: jet.id, count: 10 }, { typeId: heli.id, count: 4 }] }] }, 0);
  const armor = mk({ title: 'Zırhlı', factionId: fb.id, forces: [{ typeId: tank.id, count: 10 }] }, 40);
  return { s, run, cv, jet, heli, shipIt, armor };
}

test('sunucu: sorti secimi rapora yazilir (yeniden simule et ayni secimle kosar); secim yoksa rapor alani yok', () => {
  const { run, cv, jet, shipIt, armor } = setup();
  const ctx = { simulate: simulateBattle };
  const sel = { [shipIt.id]: { [cv.id]: { [jet.id]: 0 } } };
  const r1 = run('battle:simulate', { sideA: [shipIt.id], sideB: [armor.id], seed: 3, sorties: sel }, ctx).data.battle;
  assert.deepEqual(r1.sorties, sel);
  const r2 = run('battle:simulate', { sideA: [shipIt.id], sideB: [armor.id], seed: 3 }, ctx).data.battle;
  assert.ok(!('sorties' in r2), 'secimsiz rapor eskisiyle ayni alanlari tasir');
  const r3 = run('battle:strike', { shooters: [shipIt.id], target: armor.id, seed: 3, sorties: { [shipIt.id]: { [cv.id]: { [jet.id]: 4 } } } }, ctx).data.battle;
  assert.deepEqual(r3.strike.sorties, { [shipIt.id]: { [cv.id]: { [jet.id]: 4 } } });
  const r4 = run('battle:strike', { shooters: [shipIt.id], target: armor.id, seed: 3 }, ctx).data.battle;
  assert.deepEqual(Object.keys(r4.strike), ['shooters', 'target', 'posture', 'salvos', 'approach']);
});

// ---------------------------------------------------------------- kaynak denetimi (baglantilar)

const FORCES = read('public/js/panels/forces.js');
const BATTLE = read('public/js/battle.js');
const WAR = read('public/js/panels/war.js');
const CATWIN = read('public/js/panels/war-catalog.js');

test('kaynak: inspector birlik listesini hava grubunu koruyarak yollar; ucak gemisi satirinin altinda Hava grubu bolumu', () => {
  const send = fnBody(FORCES, 'function sendForces(id, h, mutate) {');
  assert.match(send, /forcesPatch\(cur\.forces \|\| \[\], unitTypeList\(\)\)/); // duzeltme U-1
  assert.ok(!/\(\{ typeId: x\.typeId, count: x\.count \}\)/.test(send), 'satir yeniden kurulurken hava grubu dusmez');
  assert.match(FORCES, /retypeRow\(/);
  assert.match(FORCES, /countCheck\(/);
  const admin = fnBody(FORCES, 'function adminBody(model, h) {');
  assert.match(admin, /wingBlock\(id, line, i, h\)/);
  const block = fnBody(FORCES, 'function wingBlock(id, line, i, h) {');
  assert.match(block, /t\('Hava grubu', 'Air wing'\)/);
  assert.match(block, /loadText\(/);
  assert.match(block, /role: 'group'/);
  assert.match(FORCES, /t\('Önerilen hava grubunu ekle', 'Add the suggested air wing'\)/);
  assert.match(FORCES, /openCatalogWindow\(\{ single: true, categories: EMBARK_CATEGORIES \}\)/);
  // delege: birlik ozetindeki hava grubu (ad, tur, sayi; tahmini gorende ~)
  const ro = fnBody(FORCES, 'function readOnlyList(item, h) {');
  assert.match(ro, /x\.embarked/);
  // kapasite degisince panel tazelenir
  assert.match(fnBody(FORCES, 'export function forcesSig() {'), /u\.airWingMax/);
});

test('kaynak: pencereler sorti secimini yollar (yalniz azalan); uzaktan vurusta plan secimle kurulur; rapor tur tur tablo', () => {
  const dlg = fnBody(BATTLE, "export async function openBattleDialog({ itemId = null, sideA = [], sideB = [], commandA = null, commandB = null, size = 'small' } = {}) {");
  assert.match(dlg, /sortieBlock\(/);
  assert.match(dlg, /\.\.\.sortiesOf\(st\)/);
  const sdlg = fnBody(BATTLE, 'export async function openStrikeDialog({ shooterId = null, targetId = null, shooterIds = null } = {}) {');
  assert.match(sdlg, /\.\.\.sortiesOf\(st\)/);
  assert.match(fnBody(BATTLE, 'function planOf(shooterIds, targetId, approach, sorties = null) {'), /sorties: sorties \|\| undefined|\.\.\.\(sorties \? \{ sorties \} : \{\}\)/);
  assert.match(fnBody(BATTLE, 'export function carrierRows(report) {'), /!Array\.isArray\(x\.embarked\)/);
  const wing = fnBody(BATTLE, 'function wingBlock(report) {');
  assert.match(wing, /section\.rep-wing/);
  assert.match(wing, /deckRows\(report, \(id\) => unitTitleOf\(report, id\)\)/);
  assert.match(fnBody(BATTLE, 'function reportBody(report, apply = null, again = null) {'), /wingBlock\(report\)/);
  assert.match(fnBody(BATTLE, 'export function paramsOf(report) {'), /clampSorties\(report\.sorties/);
  assert.match(fnBody(BATTLE, 'function rerun(report, extra = {}) {'), /const \{ sorties: picked, \.\.\.rest \} = plan;\n {2}const sorties = clampSorties\(picked, liveItems\(\), store\.raw\.unitTypes\);/);
});

test('kaynak: birlik turu kartinda ucak gemisi kapasitesi (airWingMax); katalog penceresi kategori suzgeci alir', () => {
  const body = fnBody(WAR, 'function typeBody(u, valueNodes) {');
  assert.match(body, /airWingMax/);
  assert.match(body, /t\('Gemi başına hava aracı \(en çok\)', 'Aircraft per ship \(max\)'\)/);
  assert.match(CATWIN, /export async function openCatalogWindow\(\{ single = false, categories = null, category = '', create = true, item = null \} = \{\}\)/);
});

test('sunucu: uzaktan vurusta karsilayan geminin savas ucaklari 0 secilebilir (ikon plandan duser, secim reddedilmez)', () => {
  const { run, cv, jet, shipIt, armor } = setup();
  const s2 = run('item:create', { item: { type: 'marker', layerId: armor.layerId, factionId: armor.factionId, title: 'Savunma Gemisi',
    geometry: { type: 'Point', coordinates: [35 + 20 / 92.2, 33.9] }, forces: [{ typeId: cv.id, count: 1, embarked: [{ typeId: jet.id, count: 8 }] }] } }).data.item;
  const ctx = { simulate: simulateBattle };
  const open = run('battle:strike', { shooters: [shipIt.id], target: armor.id, seed: 2 }, ctx).data.battle;
  const screenOf = (r) => (r.carrier || []).find((x) => x.itemId === s2.id);
  assert.ok(screenOf(open) && screenOf(open).embarked[0].launched > 0, 'senaryo: secimsiz vurusta savunma gemisinin ucaklari karsilar');
  const rep = run('battle:strike', { shooters: [shipIt.id], target: armor.id, seed: 2, sorties: { [s2.id]: { [cv.id]: { [jet.id]: 0 } } } }, ctx).data.battle;
  assert.ok(!screenOf(rep), 'secim 0: savunma gemisinden ucak kalkmaz');
  assert.deepEqual(rep.strike.sorties, { [s2.id]: { [cv.id]: { [jet.id]: 0 } } });
  assert.throws(() => run('battle:strike', { shooters: [shipIt.id], target: armor.id, sorties: { [armor.id]: {} } }, ctx), /çatışmada olmayan/);
});
