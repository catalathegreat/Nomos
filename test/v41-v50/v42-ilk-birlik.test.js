// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v42 kol K, saf ve sunucu yarisi: ikonun birlik kategorisi
// (3.2), hazir sayilar ve katalog onerisi (3.3), ikon + tur + birlik tek islemde (item:create { item, unitType, count }), tek geri al,
// delege ayni istekle tur acamaz; tesis "Orta" tutarla dogar ve tur degisince elle yazilan tutar kalir (3.4).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';

const ROOT = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    return next(specifier.startsWith('/shared/') ? new URL('.' + specifier, ROOT).href : specifier, context);
  },
});
const U = await import('../../shared/units.js');
const E = await import('../../shared/economy.js');
const C = await import('../../public/js/panels/war-catalog-core.js');
const { realScene } = await import('../yardimcilar/v25-gerial-gercek-ortak.js');
const { pt } = await import('../yardimcilar/v25-gerial-ortak.js');
const KAT = JSON.parse(fs.readFileSync(new URL('public/data/katalog.json', ROOT), 'utf8'));

test('3.2: her esleme gercek bir kategori; bina ve bilinmeyen ikon bos; katalogda her kategorinin kaydi var', () => {
  for (const [icon, cat] of Object.entries(U.ICON_UNIT_CATEGORY)) {
    assert.ok(U.unitCategory(cat), `kategori var: ${cat}`);
    assert.ok(KAT.records.some((r) => r.category === cat), `katalogda kayit var: ${cat}`);
  }
  assert.equal(U.unitCategoryOfIcon('zm:armor'), 'tank');
  for (const icon of ['zm:bunker', 'zm:airbase', 'zm:oil_field', 'zm:question', 'mm:1899', '', undefined, 'constructor']) assert.equal(U.unitCategoryOfIcon(icon), '', String(icon));
});

test('3.3: hazir sayilar dort tane, artan, turune uygun; standart olan listede', () => {
  for (const c of U.UNIT_CATEGORIES) {
    const { list, standard } = U.unitCountChoices(c.key);
    assert.equal(list.length, 4);
    assert.ok(list.includes(standard) && list.every((n, i) => !i || n > list[i - 1]), c.key);
  }
  assert.deepEqual(U.unitCountChoices('tank').list, [10, 30, 60, 100]);
  assert.ok(U.unitCountChoices('carrier').standard === 1 && U.unitCountChoices('infantry').standard > 100);
});

test('3.3: katalog onerisi o yil hizmette olanlardan, iki bloktan sirayla, en degerliler', () => {
  const now = C.offerRecords(KAT.records, 'tank');
  assert.equal(now.length, 6);
  assert.deepEqual(now.map((r) => r.bloc), ['west', 'east', 'west', 'east', 'west', 'east']);
  assert.ok(now.every((r) => r.category === 'tank' && C.inServiceIn(r, C.YEAR_MAX)));
  assert.ok(now[0].value >= now[2].value && now[1].value >= now[3].value);
  const old = C.offerRecords(KAT.records, 'tank', 1962);
  assert.ok(old.length && old.every((r) => C.inServiceIn(r, 1962)), 'oyun tarihi 1962: o yilin tanklari');
  // bir blokta az kayit varsa oteki tamamlar; kategoride kayit yoksa bos
  const few = [...KAT.records.filter((r) => r.category === 'tank' && r.bloc === 'west').slice(0, 1), ...KAT.records.filter((r) => r.category === 'tank' && r.bloc === 'east')];
  assert.ok(C.offerRecords(few, 'tank').length > 2);
  assert.deepEqual(C.offerRecords(KAT.records, 'yok'), []);
});

const rec = (cat = 'tank', i = 0) => C.unitTypeFromRecord(KAT.records.filter((r) => r.category === cat)[i], KAT.origins);
const marker = (x, extra = {}) => ({ type: 'marker', layerId: x.L, geometry: pt(), title: 'Tank', icon: { key: 'zm:armor' }, factionId: x.F, ...extra });

test('3.3: ikon, tur ve birlik tek islem, tek geri al; ayni katalog kaydi ikinci kez tur acmaz', () => {
  const x = realScene();
  const types = x.s.unitTypes.length;
  const items = x.s.items.length;
  const a = x.act('item:create', { item: marker(x), unitType: rec(), count: 30 });
  assert.equal(x.s.unitTypes.length, types + 1);
  const type = x.s.unitTypes.at(-1);
  assert.deepEqual(a.item.forces, [{ typeId: type.id, count: 30 }]);
  assert.ok(a.res.changed.unitTypes.has(type.id) && a.res.changed.items.has(a.item.id), 'ikisi de yamada');
  const b = x.act('item:create', { item: marker(x), unitType: rec(), count: 10 });
  assert.equal(x.s.unitTypes.length, types + 1, 'iki hizli koyus tek tur');
  assert.deepEqual(b.item.forces, [{ typeId: type.id, count: 10 }]);
  // geri al: ikinci ikon gider tur kalir; birincisi turuyle birlikte gider; ileri al ikisini birlikte getirir
  x.undo();
  assert.deepEqual([x.s.items.length, x.s.unitTypes.length], [items + 1, types + 1]);
  x.undo();
  assert.deepEqual([x.s.items.length, x.s.unitTypes.length], [items, types]);
  x.redo();
  assert.deepEqual(x.it(a.item.id).forces, [{ typeId: type.id, count: 30 }]);
  assert.ok(x.s.unitTypes.some((u) => u.id === type.id));
});

test('3.3: turu baska ikon kullaniyorsa geri al ikonu kaldirir, tur kalir (baska birlik bozulmaz)', () => {
  const x = realScene();
  const a = x.act('item:create', { item: marker(x), unitType: rec(), count: 30 });
  const typeId = a.item.forces[0].typeId;
  const other = x.act('item:create', { item: marker(x, { forces: [{ typeId, count: 5 }] }) }, x.admin2).item.id;
  x.undo();
  assert.equal(x.it(a.item.id), null);
  assert.deepEqual(x.it(other).forces, [{ typeId, count: 5 }]);
  assert.ok(x.s.unitTypes.some((u) => u.id === typeId));
});

test('3.3: yarim yazim yok: gecersiz tur, gecersiz ikon ya da dolu katalog hicbir sey birakmaz', () => {
  const x = realScene();
  const before = JSON.stringify([x.s.unitTypes, x.s.items]);
  const bad = [
    { item: marker(x), unitType: { category: 'yok' }, count: 5 },
    { item: marker(x), unitType: null, count: 5 },
    { item: marker(x, { factionId: 'f_yok00001' }), unitType: rec(), count: 5 },
    { item: marker(x, { layerId: 'l_yok00001' }), unitType: rec(), count: 5 },
    { item: { ...marker(x), type: 'label', title: 'Yazi' }, unitType: rec(), count: 5 },
    { item: null, unitType: rec(), count: 5 },
  ];
  for (const op of bad) assert.throws(() => x.act('item:create', op), undefined, JSON.stringify(op).slice(0, 80));
  assert.equal(JSON.stringify([x.s.unitTypes, x.s.items]), before);
});

test('3.3: delege ayni istekle tur acamaz, ikonu birliksiz dogar; birligi goren delege katalog kaydini ve puani okumaz', () => {
  const x = realScene();
  x.s.profiles = x.s.profiles.map((p) => (p.id === x.own.id ? { ...p, canEdit: true } : p));
  const own = x.s.profiles.find((p) => p.id === x.own.id);
  const types = x.s.unitTypes.length;
  const d = x.act('item:create', { item: marker(x, { layerId: x.P }), unitType: rec(), count: 30 }, own);
  assert.equal(x.s.unitTypes.length, types);
  assert.ok(!x.it(d.item.id).forces && !x.it(d.item.id).factionId);
  const type = rec();
  const a = x.act('item:create', { item: marker(x, { layerId: x.P }), unitType: type, count: 30 });
  const seen = x.see(x.foe);
  const it = seen.items.find((i) => i.id === a.item.id);
  assert.deepEqual(it.forcesView, [{ name: type.name, nameEn: type.nameEn, category: 'tank', count: 30 }]);
  assert.ok(!JSON.stringify(seen).includes(type.catalogId), 'katalog kimligi gitmez');
  assert.ok(!('forces' in it) && !(seen.unitTypes || []).length);
});

const CARD = { econ: { gdp: 12e9 } };

test('3.4: tesis Orta tutarla dogar; kart yoksa 0; ulkeye zarar veren tur para kazandirmaz', () => {
  assert.deepEqual(E.newFacility('oil', 'BWA', CARD), { kind: 'oil', owner: 'BWA', income: 1e7, effects: E.presetEffects('oil') });
  assert.equal(E.newFacility('institution', 'BWA', CARD).upkeep, 1e7, 'kurum gideriyle');
  for (const card of [null, {}, { econ: {} }]) assert.ok(!('income' in E.newFacility('oil', 'BWA', card)));
  for (const kind of ['unrest', 'smuggling', 'pollution', 'blockade']) {
    const f = E.newFacility(kind, 'BWA', CARD);
    assert.ok(!('income' in f) && !('upkeep' in f), kind);
  }
  assert.ok(!('owner' in E.newFacility('oil', '', null)));
});

test('3.4: o anki boy okunur; tur degisince hazir boy yeni turun alanina gecer, elle yazilan ve 0 oldugu gibi kalir', () => {
  const size = (e) => E.amountSize(CARD, { kind: 'oil', ...e });
  assert.deepEqual([size({}), size({ income: 2e6 }), size({ income: 1e7 }), size({ income: 3e7 }), size({ income: 5e6 }), size({ income: 1e7, upkeep: 4 })],
    ['none', 'small', 'medium', 'large', '', '']);
  assert.deepEqual(E.amountsForKindChange(CARD, { kind: 'oil', income: 3e7 }, 'institution'), { income: 0, upkeep: 3e7 });
  assert.deepEqual(E.amountsForKindChange(CARD, { kind: 'oil', income: 3e7 }, 'blockade'), { income: 0, upkeep: 0 });
  assert.deepEqual(E.amountsForKindChange(CARD, { kind: 'oil', income: 5e6, upkeep: 7 }, 'institution'), { income: 5e6, upkeep: 7 }, 'elle yazilmis');
  assert.deepEqual(E.amountsForKindChange(CARD, { kind: 'oil' }, 'mine'), { income: undefined, upkeep: undefined }, 'eski 0 tesis 0 kalir');
  assert.deepEqual(E.amountsForKindChange(null, { kind: 'oil', income: 5 }, 'mine'), { income: 5, upkeep: undefined }, 'kart yok');
});
