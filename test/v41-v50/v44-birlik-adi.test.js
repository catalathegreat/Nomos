// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v44 1.7, D-18: yeni birlik ikonu "Türkiye Tank 1" gibi dogar.
// Ordu adi
// delegeye gitmez; numarayi masa ve birligin kendi tarafi okur; oteki taraf kac birlik oldugunu, kendi tarafi gizli birligi sayamaz.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOp, makeProfile, newSessionData } from '../../server/ops.js';
import { buildFullState, captureState, computeViewerPatches } from '../../server/realtime.js';
import { filterStateFor } from '../../shared/visibility.js';
import { autoUnitName, unitNoun } from '../../shared/unit-names.js';
import { splitItem } from '../../shared/units-split.js';

const HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
function scene() {
  const admin = makeProfile({ username: 'masa', displayName: 'Masa', role: 'admin', passHash: HASH });
  const s = newSessionData({ name: 'K', admin });
  const act = (kind, p = {}) => applyOp(s, admin, { kind, ...p }, { passHash: HASH });
  const open = act('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).data.layer.id;
  const shut = act('layer:create', { layer: { name: 'Masa', visibility: { mode: 'admin' } } }).data.layer.id;
  const party = (name) => act('party:create', { name, color: '#2563eb', account: { username: name.toLowerCase().replace(/[^a-z]/g, 'x'), password: 'sifre-123456' }, faction: {} }).data;
  party('Türkiye');
  party('Suriye');
  const [tr, sy] = s.factions.map((f) => f.id);
  const who = (fid) => s.profiles.find((p) => s.factions.find((f) => f.id === fid).parties.profiles.includes(p.id));
  const only = (fid) => ({ mode: 'custom', allowedProfiles: [who(fid).id], allowedGroups: [] });
  const put = (factionId, { layerId = open, visibility, label = 'Zırhlı / Tank' } = {}) => act('item:create', { item: {
    type: 'marker', layerId, icon: { key: 'zm:armor' }, geometry: { type: 'Point', coordinates: [35, 39] }, factionId, ...(visibility ? { visibility } : {}),
    ...autoUnitName(s, { factionId, visibility, layerId, label }),
  } }).data.item;
  const titles = (p) => filterStateFor(buildFullState(s), p).items.map((i) => i.title);
  return { s, admin, act, open, shut, tr, sy, who, only, put, titles };
}

test('adlar: numara taraf ve tur basina 1den; silinen numara dolar; kisa ad', () => {
  const x = scene();
  const names = [x.put(x.tr), x.put(x.tr), x.put(x.sy), x.put(x.tr, { label: 'Piyade' })].map((i) => i.title);
  assert.deepEqual(names, ['Türkiye Tank 1', 'Türkiye Tank 2', 'Suriye Tank 1', 'Türkiye Piyade 1']);
  x.act('item:delete', { id: x.s.items[0].id });
  assert.equal(x.put(x.tr).title, 'Türkiye Tank 1');
  assert.deepEqual(['Zırhlı / Tank', 'Hava Savunma Füzesi (SAM)', 'Piyade', 'Milis / Gerilla'].map(unitNoun), ['Tank', 'Hava Savunma Füzesi', 'Piyade', 'Gerilla']);
  assert.equal(autoUnitName(x.s, { factionId: 'yok', layerId: x.open, label: 'Tank' }), null);
});

test('numarayi masa ve kendi tarafi okur; oteki taraf, istihbaratla goren ve gozlemci ikonun kendi adini', () => {
  const x = scene();
  const a = x.put(x.tr, { visibility: x.only(x.tr) });
  const b = x.put(x.tr, { visibility: x.only(x.tr) });
  x.put(x.tr);
  assert.deepEqual(x.titles(x.who(x.tr)), ['Tank 1', 'Tank 2', 'Tank 3']);
  assert.deepEqual(x.titles(x.who(x.sy)), ['Zırhlı / Tank']);
  x.act('intel:reveal', { itemId: b.id, factionId: x.sy });
  assert.deepEqual(x.titles(x.who(x.sy)), ['Zırhlı / Tank', 'Zırhlı / Tank']);
  assert.ok(!JSON.stringify(filterStateFor(buildFullState(x.s), x.who(x.sy)).items).match(/cover|Türkiye/));
  assert.ok(!JSON.stringify(filterStateFor(buildFullState(x.s), x.who(x.tr)).items).match(/cover|Türkiye/), 'ordu adi kendi delegesine de gitmez');
  // elle ad: herkes yazilani gorur, sonraki numara etkilenmez
  x.act('item:update', { id: b.id, patch: { title: 'Türkiye Tank 2 Demir' } });
  assert.ok(x.titles(x.who(x.sy)).includes('Türkiye Tank 2 Demir'));
  assert.equal(x.s.items.find((i) => i.id === b.id).cover, undefined);
  // taraf degisince yeni taraf numarayi ogrenmez
  x.act('item:update', { id: a.id, patch: { factionId: x.sy, visibility: { mode: 'public' } } });
  assert.ok(x.titles(x.who(x.sy)).every((n) => !/ 1$/.test(n)));
});

test('gizli birlik kendi tarafina bosluk birakmaz; sonradan acilsa da numarasi yalniz masadadir', () => {
  const x = scene();
  x.put(x.tr);
  const h1 = x.put(x.tr, { layerId: x.shut });
  const h2 = x.put(x.tr, { layerId: x.shut });
  x.put(x.tr);
  assert.deepEqual([h1.title, h2.title], ['Türkiye Tank 2', 'Türkiye Tank 3'], 'masada gizliler ayri numarali');
  assert.deepEqual(x.titles(x.who(x.tr)), ['Tank 1', 'Tank 2']);
  x.act('item:update', { id: h2.id, patch: { layerId: x.open } });
  assert.deepEqual(x.titles(x.who(x.tr))
    .sort(), ['Tank 1', 'Tank 2', 'Zırhlı / Tank']);
});

test('taraf girisi degisince yama numarayi getirir ya da goturur; kopya, bolme ve kayit kurali tasir', () => {
  const x = scene();
  const it = x.put(x.tr);
  const sy = x.who(x.sy);
  const before = captureState(x.s);
  const f = x.s.factions.find((k) => k.id === x.tr);
  const res = x.act('faction:update', { id: x.tr, patch: { parties: { profiles: [...f.parties.profiles, sy.id], groups: [] } } });
  const [patch] = computeViewerPatches(x.s, before, res, [[sy, {}]]);
  assert.deepEqual(patch.items.upsert.map((i) => i.title), ['Tank 1']);
  const type = x.act('unitType:create', { unitType: { name: 'T', category: 'tank' } }).data.unitType.id;
  x.act('item:update', { id: it.id, patch: { forces: [{ typeId: type, count: 30 }] } });
  const { parts, error } = splitItem(x.s.items[0], { rows: [{ mode: 'equal', value: 0, count: 2 }], keep: 'first', spreadKm: 5 }, x.s.unitTypes);
  assert.ok(parts && parts.every((p) => p.cover && p.cover.party === 'Türkiye' && p.title.startsWith('Türkiye Tank 1')), JSON.stringify(parts ? parts.map((p) => p.title) : error));
});
