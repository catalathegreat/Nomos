// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v25 3-5: sunucu islemleri (server/ops-units.js),
// oge islemlerinin yeni kurallari (1.4-1.11), uzlastirma (1.6), kopya esleme (5.15). Her ret oturumu bayt bayt ayni birakir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOp, newSessionData, makeProfile, pruneWarRefs, sanitizeContent, upgradeSession, OP_KINDS } from '../../server/ops.js';
import { COMMANDS_MAX, pruneLinks, revealPlan, revealScope } from '../../shared/command.js';
import { forcesStamp, unitStamp } from '../../shared/units-split.js';
import { mergeExposure, mergePlan, mergedState } from '../../shared/units-merge.js';
import { sightOf } from '../../shared/visibility.js';
import { scrubTemplate, sessionFromTemplate, templateFromSession } from '../../server/template.js';
import { compareRounds } from '../../server/bulletins.js';

const HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const at = (lng = 35, lat = 33) => ({ type: 'Point', coordinates: [lng, lat] });
const ser = (s) => JSON.stringify(s);

function world() {
  const admin = makeProfile({ username: 'kriz', role: 'admin', passHash: HASH });
  const s = newSessionData({ name: 'Deneme', admin });
  const run = (kind, payload = {}, who = admin) => applyOp(s, who, { kind, ...payload }, { passHash: HASH });
  const mkP = (username) => {
    const { id } = run('profile:create', { username, password: 'abcd1234', canEdit: true }).data.profile;
    return s.profiles.find((p) => p.id === id);
  };
  const own = mkP('kuzey');
  const own2 = mkP('kuzey2');
  const foe = mkP('guney');
  const layer = run('layer:create', { layer: { name: 'Gizli', visibility: { mode: 'admin' } } }).data.layer;
  const open = run('layer:create', { layer: { name: 'Acik', visibility: { mode: 'public' } } }).data.layer;
  const fa = run('faction:create', { faction: { name: 'Kuzey' } }).data.faction;
  const fb = run('faction:create', { faction: { name: 'Guney' } }).data.faction;
  run('faction:update', { id: fa.id, patch: { parties: { profiles: [own.id, own2.id], groups: [] } } });
  run('faction:update', { id: fb.id, patch: { parties: { profiles: [foe.id], groups: [] } } });
  const inf = run('unitType:create', { unitType: { name: 'Asker', category: 'infantry' } }).data.unitType;
  const tank = run('unitType:create', { unitType: { name: 'Tank', category: 'tank' } }).data.unitType;
  const mk = (extra = {}) => run('item:create', { item: { type: 'marker', layerId: layer.id, geometry: at(), title: 'Birlik', factionId: fa.id, forces: [{ typeId: inf.id, count: 100 }], ...extra } }).data.item;
  const cmd = (extra = {}) => mk({ title: 'Komutanlik', forces: [], command: { level: 'army' }, ...extra });
  const get = (id) => s.items.find((it) => it.id === id);
  const layerOf = (it) => s.layers.find((l) => l.id === it.layerId);
  const stamp = (id) => unitStamp(get(id), layerOf(get(id)));
  const no = (kind, payload, re, who = admin) => {
    const before = ser(s);
    let err = null;
    try { run(kind, payload, who); } catch (e) { err = e; }
    assert.ok(err, `${kind} reddedilmeliydi`);
    assert.match(err.message, re);
    assert.ok(err.messageEn && err.messageEn !== '', 'Ingilizce metin');
    assert.equal(ser(s), before, `${kind}: reddedilen istek oturumu degistirmez`);
  };
  const total = () => s.items.reduce((n, it) => n + (it.forces || []).reduce((m, x) => m + x.count, 0), 0);
  return { s, admin, run, no, own, own2, foe, layer, open, fa, fb, inf, tank, mk, cmd, get, stamp, layerOf, total };
}

const split = (w, id, extra = {}) => ({ id, rows: [{ count: 10, pattern: '{n}. Alay ({ad})', mode: 'equal' }], rest: 'main', keep: 'command', command: { level: 'division' }, spreadKm: 5, expect: w.stamp(id), ...extra });
const expectOf = (w, ids) => ids.map((id) => ({ id, key: w.stamp(id) }));

// ---------------------------------------------------------------- 3 unit:split

test('3: bolme; parcalar, baglar, adlar, yanit, gunluk; yeniden gonderilen istek ikinci kez bolmez (3.12)', () => {
  const w = world();
  const u = w.mk({ title: '1. Tümen', forces: [{ typeId: w.inf.id, count: 9007 }, { typeId: w.tank.id, count: 993 }] });
  const op = split(w, u.id);
  const r = w.run('unit:split', op);
  assert.deepEqual([r.data.ids.length, r.data.main, r.data.sizes], [10, u.id, Array(10).fill(1000)]);
  assert.equal(w.total(), 10000);
  for (const [i, id] of r.data.ids.entries()) {
    const p = w.get(id);
    assert.deepEqual([p.title, p.commandId, p.createdBy, p.layerId], [`${i + 1}. Alay (1. Tümen)`, u.id, w.admin.id, w.layer.id]);
    assert.notDeepEqual(p.geometry, w.get(u.id).geometry);
  }
  assert.deepEqual(w.get(u.id).command, { level: 'division' });
  assert.deepEqual([r.log.action, r.log.title, r.log.target], ['unit:split', '1. Tümen', u.id]);
  assert.deepEqual([...r.changed.items].sort(), [u.id, ...r.data.ids].sort());
  w.no('unit:split', op, /Yalnız birliği olan/);
  const u2 = w.mk();
  const op2 = split(w, u2.id, { rows: [{ count: 2, mode: 'number', value: 10 }], keep: 'unit' });
  w.run('unit:split', op2);
  w.no('unit:split', op2, /arada değişti/);
  assert.equal(w.total(), 10100);
});

test('3.11: kilitli katman, damga, plan, tavan ve 300 komutanlik reddi', () => {
  const w = world();
  const u = w.mk();
  w.no('unit:split', split(w, u.id, { expect: 'yanlis' }), /arada değişti/);
  w.no('unit:split', split(w, u.id, { expect: undefined }), /arada değişti/);
  w.no('unit:split', split(w, u.id, { rows: [] }), /geçersiz/);
  w.no('unit:split', split(w, u.id, { rows: [{ count: 201, mode: 'equal' }] }), /en fazla 200/);
  w.no('unit:split', { ...split(w, u.id), id: 'i_yokyok1' }, /bulunamadı/);
  w.no('unit:split', split(w, u.id), /yalnız Kriz Masası/, w.own);
  w.run('layer:update', { id: w.layer.id, patch: { locked: true } });
  w.no('unit:split', split(w, u.id), /"Birlik" kilitli katmanda; önce katmanın kilidini açın/);
  w.run('layer:update', { id: w.layer.id, patch: { locked: false } });
  const c = w.cmd();
  for (let i = 1; i < COMMANDS_MAX; i++) w.s.items.push({ ...w.get(c.id), id: `i_kom${String(i).padStart(4, '0')}x` });
  w.no('unit:split', split(w, u.id), /en fazla 300 komutanlık/);
  const free = split(w, u.id, { keep: 'first', rows: [{ count: 2, mode: 'equal' }] });
  assert.equal(w.run('unit:split', free).data.main, u.id, 'komutanlik dogurmayan bolme serbest');
});

test('3.6: first; kimlik, yer, bulten bagi kalir; ids ilk parcayi da tasir', () => {
  const w = world();
  const u = w.mk({ description: 'not' });
  w.run('bulletin:add', { text: 'haber', visibility: { mode: 'public' }, itemId: u.id });
  const r = w.run('unit:split', split(w, u.id, { keep: 'first', rows: [{ count: 4, mode: 'equal' }] }));
  assert.deepEqual([r.data.ids[0], r.data.main, r.data.ids.length], [u.id, u.id, 4]);
  assert.equal(w.get(u.id).description, 'not');
  assert.equal(w.s.bulletins[0].itemId, u.id);
  assert.equal(w.total(), 100);
});

test('11.1 iki masa yarisi: bolme ile forces yamasi iki sirayla da toplami korur (expectForces)', () => {
  const w = world();
  const u = w.mk();
  const seen = forcesStamp(w.get(u.id).forces);
  w.run('unit:split', split(w, u.id));
  w.no('item:update', { id: u.id, patch: { forces: [{ typeId: w.inf.id, count: 90 }] }, expectForces: seen }, /arada değişti/);
  const v = w.mk();
  const op = split(w, v.id);
  w.run('item:update', { id: v.id, patch: { forces: [{ typeId: w.inf.id, count: 90 }] }, expectForces: forcesStamp(w.get(v.id).forces) });
  w.no('unit:split', op, /arada değişti/);
  assert.equal(w.total(), 190);
  w.run('item:update', { id: v.id, patch: { forces: [{ typeId: w.inf.id, count: 80 }] } });
  w.run('item:update', { id: v.id, patch: { title: 'ad' }, expectForces: 'bayat' }); // forces yoksa sorulmaz
  assert.equal(w.get(v.id).title, 'ad');
});

test('3, 5.3: bolmede kendi tarafina goster; ana ikon ve parcalar ayni adimda, yalniz kendi girisleri', () => {
  const w = world();
  const u = w.mk({ forcesHidden: true, visibility: { mode: 'custom', allowedProfiles: [w.foe.id], allowedGroups: [] } });
  const plan = revealPlan(w.s, revealScope('unit:split', { id: u.id }), { strength: true });
  w.no('unit:split', split(w, u.id, { reveal: { key: 'yanlis', strength: true } }), /arada değişti/);
  w.no('unit:split', split(w, u.id, { reveal: { key: plan.key } }), /arada değişti/);
  w.no('unit:split', split(w, u.id, { reveal: 'evet' }), /Görünürlük seçeneği/);
  const r = w.run('unit:split', split(w, u.id, { reveal: { key: plan.key, strength: true } }));
  for (const id of [u.id, ...r.data.ids]) {
    const it = w.get(id);
    assert.deepEqual([w.own, w.own2, w.foe].map((p) => sightOf(p, it, w.layerOf(it))), [3, 3, 1], id);
  }
});

// ---------------------------------------------------------------- 4 unit:merge

test('4: birlestirme; kalan ikon, yutulanlar silinir, baglilar gecer; damga eksik ya da bayatsa ret', () => {
  const w = world();
  const a = w.mk({ title: 'A' });
  const b = w.mk({ title: 'B' });
  const c = w.cmd({ title: 'C' });
  const kid = w.mk({ title: 'Cocuk' });
  w.run('command:assign', { ids: [kid.id], commandId: c.id });
  const ids = [a.id, b.id, c.id];
  w.no('unit:merge', { ids, into: a.id, visibility: 'keep', expect: expectOf(w, [a.id, b.id]) }, /arada değişti/);
  w.no('unit:merge', { ids, into: a.id, visibility: 'keep', expect: [...expectOf(w, [a.id, b.id]), { id: c.id, key: 'x' }] }, /arada değişti/);
  w.no('unit:merge', { ids, into: kid.id, expect: expectOf(w, ids) }, /Kalacak ikon/);
  w.no('unit:merge', { ids: [a.id], into: a.id, expect: [] }, /en az iki/);
  w.no('unit:merge', { ids: [a.id, 'i_yokyok1'], into: a.id, expect: [] }, /arada değişti/);
  w.no('unit:merge', { ids, into: a.id, visibility: 'x', expect: expectOf(w, ids) }, /Görünürlük seçeneği/);
  w.no('unit:merge', { ids, into: a.id, expect: expectOf(w, ids) }, /yalnız Kriz Masası/, w.foe);
  const r = w.run('unit:merge', { ids, into: a.id, visibility: 'keep', title: 'Birlesik', expect: expectOf(w, ids) });
  assert.deepEqual(r.data, { id: a.id, merged: 2, freed: 1 });
  assert.deepEqual([w.get(a.id).forces[0].count, w.get(a.id).title, w.get(a.id).command], [200, 'Birlesik', { level: 'army' }]);
  assert.equal(w.get(kid.id).commandId, a.id);
  assert.equal(w.get(b.id), undefined);
  assert.deepEqual([...r.changed.items].sort(), [a.id, b.id, c.id, kid.id].sort());
});

test('4.3: gizli birligin gucunu acan birlestirme ozetsiz reddedilir; arada katman acilirsa ya da kabine eklenirse hicbir sey yazilmaz', () => {
  const w = world();
  const a = w.mk({ visibility: { mode: 'custom', allowedProfiles: [w.foe.id], allowedGroups: [] } });
  const b = w.mk();
  const ids = [a.id, b.id];
  const base = { ids, into: a.id, visibility: 'keep' };
  w.no('unit:merge', { ...base, expect: expectOf(w, ids) }, /gücünü 1 girişe açıyor; onaylayın/);
  const key = mergeExposure(w.s, ids, a.id, 'keep').key;
  w.no('unit:merge', { ...base, expose: 'yanlis', expect: expectOf(w, ids) }, /arada değişti/);
  const g = w.run('group:create', { group: { name: 'Kabine' } }).data.group;
  w.run('item:update', { id: a.id, patch: { visibility: { mode: 'custom', allowedProfiles: [w.foe.id], allowedGroups: [g.id] } } });
  const k2 = mergeExposure(w.s, ids, a.id, 'keep').key;
  assert.equal(k2, key, 'bos kabine kimseye acmaz');
  const stamps = expectOf(w, ids);
  w.run('profile:update', { id: w.own.id, patch: { groupIds: [g.id] } });
  w.no('unit:merge', { ...base, expose: k2, expect: stamps }, /arada değişti/);
  const ok = w.run('unit:merge', { ...base, expose: mergeExposure(w.s, ids, a.id, 'keep').key, expect: stamps });
  assert.equal(ok.data.merged, 1);
  const c = w.mk({ visibility: { mode: 'custom', allowedProfiles: [w.foe.id], allowedGroups: [] } });
  const d = w.mk({ layerId: w.open.id });
  const e2 = expectOf(w, [c.id, d.id]);
  w.run('unit:merge', { ids: [c.id, d.id], into: c.id, visibility: 'common', expect: e2 });
  assert.deepEqual([w.own, w.foe].map((p) => sightOf(p, w.get(c.id), w.layer)), [0, 3], 'ortak gorunurlukte onay istenmez');
});

test('4.3: katman arada acilirsa damga tutmaz; birlestirmede kendi tarafina goster', () => {
  const w = world();
  const a = w.mk();
  const b = w.mk({ visibility: { mode: 'custom', allowedProfiles: [w.own.id], allowedGroups: [] } });
  const ids = [a.id, b.id];
  const stamps = expectOf(w, ids);
  w.run('layer:update', { id: w.layer.id, patch: { visibility: { mode: 'public' } } });
  w.no('unit:merge', { ids, into: a.id, visibility: 'keep', expect: stamps }, /arada değişti/);
  w.run('layer:update', { id: w.layer.id, patch: { visibility: { mode: 'admin' } } });
  const merged = mergedState(w.s, mergePlan(w.s, ids, a.id, { visibility: 'keep' }));
  const key = revealPlan(merged, revealScope('unit:merge', { into: a.id }), {}).key;
  w.run('unit:merge', { ids, into: a.id, visibility: 'keep', expect: expectOf(w, ids), reveal: { key } });
  assert.deepEqual([w.own, w.own2, w.foe].map((p) => sightOf(p, w.get(a.id), w.layer)), [3, 3, 0]);
});

// ---------------------------------------------------------------- 5 komutanlik

test('5.1: command:create yeni ikonla; taraf zorunlu, dogus gorunurlugu kendi tarafi, reqId ikinci komutanlik dogurmaz', () => {
  const w = world();
  const u = w.mk();
  const item = { type: 'marker', layerId: w.open.id, geometry: at(36, 34), factionId: w.fa.id, icon: { key: 'zm:hq' } };
  w.no('command:create', { reqId: 'kotu', item, level: 'army' }, /İstek kimliği/);
  w.no('command:create', { item: { ...item, factionId: '' }, level: 'army' }, /önce taraf seçin/);
  w.no('command:create', { item: { ...item, factionId: 'f_yokyok' }, level: 'army' }, /Taraf bulunamadı/);
  w.no('command:create', { level: 'army' }, /Komutanlık bilgisi/);
  w.no('command:create', { item, itemId: u.id, level: 'army' }, /Komutanlık bilgisi/);
  w.no('command:create', { item: { ...item, type: 'label' }, level: 'army' }, /Komutanlık bilgisi/);
  w.no('command:create', { item, level: 'army' }, /yalnız Kriz Masası/, w.own);
  w.no('command:create', { item, level: 'army', members: ['i_yokyok1'] }, /bulunamadı/);
  w.no('command:create', { item, level: 'army', parentId: u.id }, /Komutanlık bulunamadı/);
  const op = { reqId: 'req-12345678', item, level: 'corps', title: '1. Kolordu', members: [u.id] };
  const r = w.run('command:create', op);
  assert.deepEqual([r.data.linked, r.data.revealed], [1, 0]);
  const c = w.get(r.data.id);
  assert.deepEqual([c.title, c.command, w.get(u.id).commandId], ['1. Kolordu', { level: 'corps' }, c.id]);
  assert.deepEqual([w.own, w.own2, w.foe].map((p) => sightOf(p, c, w.open)), [3, 3, 0], 'herkese acik katmanda bile dusmana gitmez');
  const before = ser(w.s);
  assert.deepEqual(w.run('command:create', op).data, { ...r.data, replay: true });
  assert.equal(ser(w.s), before);
  w.run('item:delete', { id: c.id });
  assert.notEqual(w.run('command:create', { ...op, members: [] }).data.id, r.data.id, 'komutanlik durmuyorsa yeniden kurulur');
  const as = w.run('command:create', { item: { ...item, visibility: { mode: 'inherit' } }, level: 'army' }).data.id;
  assert.equal(w.get(as).visibility.mode, 'inherit', '"Katman gibi" acik secimdir');
  const fc = w.run('faction:create', { faction: { name: 'Girissiz' } }).data.faction;
  assert.equal(w.get(w.run('command:create', { item: { ...item, factionId: fc.id }, level: 'x' }).data.id).visibility.mode, 'admin');
});

test('1.3, 5.1: var olan ikon; title verilmezse basliga dokunulmaz, updatedAt oynamaz; icon istege bagli, rozet degismez', () => {
  const w = world();
  const u = w.mk({ title: 'Kuzey', titleEn: 'North', icon: { key: 'zm:tank', echelon: 'army', headquarters: true } });
  const old = w.get(u.id);
  const r = w.run('command:create', { itemId: u.id, level: 'custom', levelText: 'Cephe' });
  assert.deepEqual([r.data.id, w.get(u.id).title, w.get(u.id).titleEn, w.get(u.id).icon, w.get(u.id).updatedAt], [u.id, 'Kuzey', 'North', old.icon, old.updatedAt]);
  assert.deepEqual(w.get(u.id).command, { level: 'custom', levelText: 'Cephe' });
  w.run('command:create', { itemId: u.id, level: 'army', title: 'Yeni', icon: { key: 'zm:hq', echelon: 'corps' } });
  assert.deepEqual([w.get(u.id).title, w.get(u.id).titleEn, w.get(u.id).icon.key, w.get(u.id).icon.echelon, w.get(u.id).icon.headquarters], ['Yeni', '', 'zm:hq', 'army', true]);
  const free = w.mk({ factionId: undefined });
  w.no('command:create', { itemId: free.id, level: 'army' }, /önce taraf seçin/);
  w.run('layer:update', { id: w.layer.id, patch: { locked: true } });
  const v = w.mk();
  w.no('command:create', { itemId: v.id, level: 'army', title: 'Ad' }, /kilitli katmanda/);
  assert.equal(w.run('command:create', { itemId: v.id, level: 'army' }).data.id, v.id, 'yalniz bag: kilit sorulmaz');
});

test('5.1, 1.4: command:assign; dongu, derinlik, taraf, hedef listede, ustuyle birlikte tasinan alt, bagi kaldirma', () => {
  const w = world();
  const [c1, c2] = [w.cmd(), w.cmd()];
  const u = w.mk();
  const foe = w.mk({ factionId: w.fb.id });
  w.no('command:assign', { ids: [u.id], commandId: foe.id }, /Komutanlık bulunamadı/);
  w.no('command:assign', { ids: [foe.id], commandId: c1.id }, /aynı tarafın/);
  w.no('command:assign', { ids: [], commandId: c1.id }, /liste/);
  w.no('command:assign', { ids: 'x', commandId: c1.id }, /liste/);
  w.no('command:assign', { ids: ['i_yokyok1'], commandId: c1.id }, /bulunamadı/);
  w.no('command:assign', { ids: [u.id] }, /Komutanlık bulunamadı/);
  assert.deepEqual(w.run('command:assign', { ids: [c2.id, u.id], commandId: c1.id }).data, { changed: 2, revealed: 0, skipped: 0 });
  const stampU = w.get(u.id).updatedAt;
  assert.deepEqual(w.run('command:assign', { ids: [u.id, c2.id], commandId: c2.id }).data, { changed: 1, revealed: 0, skipped: 1 });
  assert.equal(w.get(u.id).updatedAt, stampU);
  w.no('command:assign', { ids: [c1.id], commandId: c2.id }, /kendi altındaki/);
  const again = w.run('command:assign', { ids: [u.id], commandId: c2.id });
  assert.deepEqual([again.readOnly, again.data.changed], [true, 0]);
  const c3 = w.cmd();
  assert.deepEqual(w.run('command:assign', { ids: [c2.id, u.id], commandId: c3.id }).data.changed, 1, 'u ustuyle birlikte tasinir');
  assert.equal(w.get(u.id).commandId, c2.id);
  let top = c3.id;
  for (let i = 0; i < 10; i++) { const n = w.cmd(); w.run('command:assign', { ids: [top], commandId: n.id }); top = n.id; }
  const n = w.cmd();
  w.no('command:assign', { ids: [top], commandId: n.id }, /en fazla 12 kademe/);
  const deep = w.mk();
  w.run('command:assign', { ids: [deep.id], commandId: c2.id }); // c2 zincirin 12. kademesi
  w.no('item:update', { id: deep.id, patch: { command: { level: 'army' } } }, /en fazla 12 kademe/, w.admin);
  w.no('command:create', { itemId: deep.id, level: 'army' }, /en fazla 12 kademe/);
  w.no('unit:split', split(w, deep.id), /en fazla 12 kademe/);
  w.run('unit:split', split(w, deep.id, { keep: 'unit', rows: [{ count: 2, mode: 'number', value: 10 }] }));
  w.run('command:create', { itemId: deep.id, level: 'army', parentId: c3.id });
  assert.equal(w.get(deep.id).commandId, c3.id, 'ust secilince kademe sigar');
  const off = w.run('command:assign', { ids: [u.id], commandId: null });
  assert.deepEqual([off.data.changed, off.log.fields, 'commandId' in w.get(u.id)], [1, ['detach'], false]);
  w.no('command:assign', { ids: [u.id], commandId: c1.id }, /yalnız Kriz Masası/, w.own);
});

test('5.3: assign + goster; kapsam hedefi de kapsar, kilitli katman ret, isaretler kalkar, updatedAt oynamaz', () => {
  const w = world();
  const c = w.cmd();
  const u = w.mk({ layerId: w.open.id, visibility: { mode: 'admin' } });
  w.s.lastSeen = [{ id: 'ls_aaaaaaa', itemId: u.id, for: { profiles: [w.own.id, w.foe.id], groups: [] }, at: 1, view: { geometry: at(), icon: {}, title: 'x', titleEn: '', status: 'active' } }];
  const scope = revealScope('command:assign', { ids: [u.id], commandId: c.id });
  assert.deepEqual(scope, [u.id, c.id]);
  const plan = revealPlan(w.s, scope, {});
  assert.deepEqual(plan.changes.map((x) => x.id).sort(), [u.id, c.id].sort());
  w.run('layer:update', { id: w.layer.id, patch: { locked: true } });
  w.no('command:assign', { ids: [u.id], commandId: c.id, reveal: { key: plan.key } }, /kilitli katmanda/);
  w.run('layer:update', { id: w.layer.id, patch: { locked: false } });
  const old = w.get(u.id).updatedAt;
  const r = w.run('command:assign', { ids: [u.id], commandId: c.id, reveal: { key: plan.key } });
  assert.deepEqual(r.data, { changed: 1, revealed: 2, skipped: 0 });
  assert.equal(w.get(u.id).updatedAt, old);
  assert.equal(w.get(u.id).commandId, c.id);
  assert.deepEqual([w.own, w.own2, w.foe].map((p) => sightOf(p, w.get(u.id), w.open)), [3, 3, 0]);
  assert.deepEqual(w.s.lastSeen[0].for.profiles, [w.foe.id]);
  assert.deepEqual([...r.changed.lastSeen], ['ls_aaaaaaa']);
  const only = w.mk();
  w.run('command:assign', { ids: [only.id], commandId: c.id });
  const p2 = revealPlan(w.s, [only.id, c.id], {});
  assert.deepEqual(w.run('command:assign', { ids: [only.id], commandId: c.id, reveal: { key: p2.key } }).data, { changed: 0, revealed: 1, skipped: 0 }, 'zaten bagli: yalniz gorunurluk');
});

test('5.1: command:dissolve; baglilar uste ya da bagsiz, istenirse ikon da silinir', () => {
  const w = world();
  const [c1, c2] = [w.cmd(), w.cmd()];
  const u = w.mk();
  w.run('command:assign', { ids: [c2.id], commandId: c1.id });
  w.run('command:assign', { ids: [u.id], commandId: c2.id });
  w.no('command:dissolve', { id: u.id, children: 'free' }, /Komutanlık bulunamadı/);
  w.no('command:dissolve', { id: c2.id }, /Komutanlık bilgisi/);
  assert.deepEqual(w.run('command:dissolve', { id: c2.id, children: 'parent' }).data, { changed: 1 });
  assert.deepEqual([w.get(u.id).commandId, w.get(c2.id).command, w.get(c2.id).commandId], [c1.id, undefined, c1.id]);
  assert.deepEqual(w.run('command:dissolve', { id: c1.id, children: 'parent', removeItem: true }).data, { changed: 2 });
  assert.equal(w.get(c1.id), undefined);
  assert.equal('commandId' in w.get(u.id), false);
});

test('gecis 3: command:dissolve removeItem expect; pencere acikken komutanliga birlik birlestirildiyse silme reddedilir', () => {
  const w = world();
  const c = w.cmd();
  const seen = expectOf(w, [c.id]); // Masa 1 silme penceresini acti: birimsiz
  const u = w.mk({ forces: [{ typeId: w.inf.id, count: 10000 }] });
  w.run('unit:merge', { ids: [c.id, u.id], into: c.id, expect: expectOf(w, [c.id, u.id]) }); // Masa 2
  assert.equal(w.total(), 10000);
  w.no('command:dissolve', { id: c.id, children: 'free', removeItem: true, expect: seen }, /Komutanlık bu arada değişti/);
  w.no('command:dissolve', { id: c.id, children: 'free', removeItem: true, expect: [] }, /Komutanlık bu arada değişti/);
  w.no('command:dissolve', { id: c.id, children: 'free', removeItem: true, expect: 'x' }, /Komutanlık bu arada değişti/);
  w.no('command:dissolve', { id: c.id, children: 'free', removeItem: true, expect: [{ id: u.id, key: seen[0].key }] }, /Komutanlık bu arada değişti/);
  // kaldirmada ikon ve birlikler kalir: damga aranmaz
  w.run('command:dissolve', { id: c.id, children: 'free', expect: seen });
  assert.equal(w.total(), 10000);
  const c2 = w.cmd();
  w.run('command:dissolve', { id: c2.id, children: 'free', removeItem: true, expect: expectOf(w, [c2.id]) });
  assert.equal(w.get(c2.id), undefined, 'guncel damgayla silinir');
  const c3 = w.cmd();
  w.run('command:dissolve', { id: c3.id, children: 'free', removeItem: true });
  assert.equal(w.get(c3.id), undefined, 'expect gondermeyen eski sekme eskisi gibi (SPEC 1.10 kurali)');
});

test('5.1: command:setFaction; alt agac birlikte, baglar korunur, ust bagi ve forcesFor kalkar; damga ve kilit', () => {
  const w = world();
  const [top, c, sub] = [w.cmd(), w.cmd(), w.cmd()];
  const u = w.mk({ forcesHidden: true });
  w.run('command:assign', { ids: [c.id], commandId: top.id });
  w.run('command:assign', { ids: [sub.id], commandId: c.id });
  w.run('command:assign', { ids: [u.id], commandId: sub.id });
  const idx = w.s.items.findIndex((it) => it.id === u.id);
  w.s.items[idx] = { ...w.s.items[idx], forcesFor: { profiles: [w.own.id], groups: [] } };
  const all = [c.id, sub.id, u.id];
  w.no('command:setFaction', { id: c.id, factionId: 'f_yokyok', expect: expectOf(w, all) }, /Taraf bulunamadı/);
  w.no('command:setFaction', { id: u.id, factionId: w.fb.id, expect: expectOf(w, [u.id]) }, /Komutanlık bulunamadı/);
  w.no('command:setFaction', { id: c.id, factionId: w.fb.id, expect: expectOf(w, [c.id, sub.id]) }, /arada değişti/);
  w.run('layer:update', { id: w.layer.id, patch: { locked: true } });
  w.no('command:setFaction', { id: c.id, factionId: w.fb.id, expect: expectOf(w, all) }, /kilitli katmanda/);
  w.run('layer:update', { id: w.layer.id, patch: { locked: false } });
  const stamps = all.map((id) => w.get(id).updatedAt);
  assert.deepEqual(w.run('command:setFaction', { id: c.id, factionId: w.fb.id, expect: expectOf(w, all) }).data, { changed: 3 });
  assert.deepEqual(all.map((id) => w.get(id).factionId), Array(3).fill(w.fb.id));
  assert.deepEqual([w.get(c.id).commandId, w.get(sub.id).commandId, w.get(u.id).commandId, 'forcesFor' in w.get(u.id)], [undefined, c.id, sub.id, false]);
  assert.deepEqual(all.map((id) => w.get(id).updatedAt), stamps);
  const same = w.run('command:setFaction', { id: c.id, factionId: w.fb.id, expect: expectOf(w, all) });
  assert.equal(same.readOnly, true);
});

test('5.1: 500 oge birlikte taraf degistirir, 501 reddedilir', () => {
  const w = world();
  const c = w.cmd();
  const base = w.mk();
  for (let i = 0; i < 499; i++) w.s.items.push({ ...w.get(base.id), id: `i_bag${String(i).padStart(4, '0')}x`, commandId: c.id });
  const ids = [c.id, ...w.s.items.filter((it) => it.commandId === c.id).map((it) => it.id)];
  assert.equal(ids.length, 500);
  w.s.items.push({ ...w.get(base.id), id: 'i_fazla01', commandId: c.id });
  w.no('command:setFaction', { id: c.id, factionId: w.fb.id, expect: expectOf(w, [...ids, 'i_fazla01']) }, /En fazla 500 birlik/);
  w.s.items = w.s.items.filter((it) => it.id !== 'i_fazla01');
  assert.equal(w.run('command:setFaction', { id: c.id, factionId: w.fb.id, expect: expectOf(w, ids) }).data.changed, 500);
});

// ---------------------------------------------------------------- 1.4 ile 1.11

test('1.8: item:update; command yazilir, bag ve tohum yazilmaz, forcesFor yalniz kaldirilir; baglisi olan komutanlik kaldirilamaz', () => {
  const w = world();
  const c = w.cmd();
  const u = w.mk({ forcesHidden: true });
  w.run('command:assign', { ids: [u.id], commandId: c.id });
  w.run('item:update', { id: u.id, patch: { commandId: null, intelSeed: 'i_kacak01', forcesFor: { profiles: [w.foe.id], groups: [] }, title: 'x' } });
  assert.deepEqual([w.get(u.id).commandId, w.get(u.id).intelSeed, w.get(u.id).forcesFor], [c.id, undefined, undefined]);
  w.no('item:update', { id: c.id, patch: { command: null } }, /Komutanlığı kaldır/);
  w.no('item:update', { id: c.id, patch: { command: 'army' } }, /Komutanlık bilgisi/);
  w.run('item:update', { id: c.id, patch: { command: { level: 'custom', levelText: 'Cephe' } } });
  assert.deepEqual(w.get(c.id).command, { level: 'custom', levelText: 'Cephe' });
  w.run('item:update', { id: c.id, patch: { title: 'ad', command: undefined } });
  assert.deepEqual(w.get(c.id).command, { level: 'custom', levelText: 'Cephe' });
  const free = w.mk({ factionId: undefined });
  w.no('item:update', { id: free.id, patch: { command: { level: 'army' } } }, /önce taraf seçin/);
  w.run('item:update', { id: u.id, patch: { command: { level: 'army' } } });
  w.run('item:update', { id: u.id, patch: { command: null } });
  assert.equal('command' in w.get(u.id), false, 'baglisi yoksa kaldirilir');
  const i = w.s.items.findIndex((it) => it.id === u.id);
  w.s.items[i] = { ...w.s.items[i], forcesFor: { profiles: [w.own.id], groups: [] } };
  w.run('item:update', { id: u.id, patch: { title: 'y' } });
  assert.deepEqual(w.get(u.id).forcesFor, { profiles: [w.own.id], groups: [] });
  w.run('item:update', { id: u.id, patch: { forcesFor: null } });
  assert.equal('forcesFor' in w.get(u.id), false);
  w.s.items[i] = { ...w.s.items[i], forcesFor: { profiles: [w.own.id], groups: [] } };
  w.run('item:update', { id: u.id, patch: { forcesHidden: false } });
  assert.equal('forcesFor' in w.get(u.id), false, 'liste acilinca silinir');
});

test('1.4: 300 / 301 komutanlik; oge yollarinin hepsi sorar, dosyadan gelen fazlasi kesilmez', () => {
  const w = world();
  const u = w.mk();
  for (let i = 0; i < COMMANDS_MAX - 1; i++) w.s.items.push({ ...w.get(u.id), id: `i_kom${String(i).padStart(4, '0')}x`, command: { level: 'army' } });
  const last = w.cmd();
  assert.equal(w.s.items.filter((it) => it.command).length, 300);
  const item = { type: 'marker', layerId: w.layer.id, geometry: at(), factionId: w.fa.id, command: { level: 'army' } };
  w.no('item:create', { item }, /en fazla 300/);
  w.no('items:createMany', { items: [item] }, /en fazla 300/);
  w.no('item:update', { id: u.id, patch: { command: { level: 'army' } } }, /en fazla 300/);
  w.no('command:create', { itemId: u.id, level: 'army' }, /en fazla 300/);
  w.no('command:create', { item: { type: 'marker', layerId: w.layer.id, geometry: at(), factionId: w.fa.id }, level: 'army' }, /en fazla 300/);
  w.run('item:update', { id: last.id, patch: { command: { level: 'corps' } } });
  w.s.items.push({ ...w.get(last.id), id: 'i_dosyadan' });
  const content = sanitizeContent(w.s, { checkLayers: false });
  assert.equal(content.items.filter((it) => it.command).length, 301);
});

test('1.6: uzlastirma; silme, katman silme, coklu silme, taraf silme ve degistirme bagi kaldirir, updatedAt oynamaz, yamaya girer', () => {
  const w = world();
  const c = w.cmd();
  const u = w.mk();
  const link = (cid) => w.run('command:assign', { ids: [u.id], commandId: cid });
  const check = (kind, payload) => {
    const t = w.get(u.id).updatedAt;
    const r = w.run(kind, payload);
    assert.equal('commandId' in w.get(u.id), false, kind);
    assert.ok(r.changed.items.has(u.id), `${kind} yamaya girer`);
    assert.equal(w.get(u.id).updatedAt, t, kind);
    assert.equal(pruneLinks(w.s.items), w.s.items);
  };
  link(c.id);
  check('item:delete', { id: c.id });
  const c2 = w.cmd({ layerId: w.open.id });
  link(c2.id);
  check('layer:delete', { id: w.open.id });
  const c3 = w.cmd();
  link(c3.id);
  check('items:delete', { ids: [c3.id] });
  const c4 = w.cmd();
  link(c4.id);
  check('item:update', { id: c4.id, patch: { factionId: w.fb.id } });
  const c5 = w.cmd();
  link(c5.id);
  check('faction:delete', { id: w.fa.id });
  assert.deepEqual([w.get(c5.id).command, w.get(c5.id).factionId], [{ level: 'army' }, undefined], 'tarafsiz komutanlik komutanlik kalir');
  w.run('item:update', { id: u.id, patch: { factionId: w.fb.id } });
  link(c4.id);
  w.run('item:update', { id: u.id, patch: { title: 'x' } });
  assert.equal(w.get(u.id).commandId, c4.id, 'ilgisiz islem dokunmaz');
});

test('1.9, 5.15: kopya; copyOf ve copySid yoksa bag duser; ustu de kopyalandiysa kopyaya (once ve sonra), kopyalanmadiysa eski uste', () => {
  const w = world();
  const c = w.cmd({ title: 'C' });
  const u = w.mk({ title: 'U' });
  w.run('command:assign', { ids: [u.id], commandId: c.id });
  const strip = (it) => { const { id, createdBy, createdAt, updatedAt, ...x } = it; return { ...x, intelSeed: 'i_kacak01', forcesHidden: true, forcesFor: { profiles: [w.foe.id], groups: [] } }; };
  const copies = [u.id, c.id].map((id) => strip(w.get(id)));
  const many = (payload) => w.run('items:createMany', payload).data.ids.map(w.get);
  for (const x of many({ items: copies })) assert.equal('commandId' in x, false, 'eski sekme: bag duser');
  for (const x of many({ items: copies, copyOf: [u.id, c.id], copySid: 's_baska1' })) assert.equal('commandId' in x, false, 'baska komite');
  const [u1, c1] = many({ items: copies, copyOf: [u.id, c.id], copySid: w.s.id });
  assert.deepEqual([u1.commandId, c1.command, 'commandId' in c1], [c1.id, { level: 'army' }, false], 'alt once');
  const [c2, u2] = many({ items: [...copies].reverse(), copyOf: [c.id, u.id], copySid: w.s.id });
  assert.equal(u2.commandId, c2.id, 'ust once');
  const [u3] = many({ items: [copies[0]], copyOf: [u.id], copySid: w.s.id });
  assert.equal(u3.commandId, c.id);
  for (const x of [u1, u3]) assert.deepEqual([x.intelSeed, x.forcesFor], [undefined, undefined]);
  const [foe] = many({ items: [{ ...copies[0], factionId: w.fb.id }], copyOf: [u.id], copySid: w.s.id });
  assert.equal('commandId' in foe, false, 'gecersiz bag sessizce duser');
  w.no('items:createMany', { items: copies, copyOf: [u.id], copySid: w.s.id }, /kaynak listesi/);
  w.no('items:createMany', { items: copies, copyOf: 'x', copySid: w.s.id }, /kaynak listesi/);
  w.no('item:create', { item: copies[0], copyOf: [u.id, c.id], copySid: w.s.id }, /kaynak listesi/);
  const one = w.run('item:create', { item: copies[0], copyOf: [u.id], copySid: w.s.id });
  assert.equal(w.get(one.data.item.id).commandId, c.id);
  const bare = w.run('item:create', { item: copies[0] });
  assert.deepEqual(['commandId' in bare.data.item, 'intelSeed' in bare.data.item, 'forcesFor' in bare.data.item], [false, false, false]);
  const cc = w.run('item:create', { item: { ...copies[1], factionId: undefined } });
  assert.deepEqual(cc.data.item.command, { level: 'army' }, 'tarafsiz komutanlik korunur');
  assert.equal('commandId' in w.run('item:create', { item: { ...copies[0], factionId: w.fb.id }, copyOf: [u.id], copySid: w.s.id }).data.item, false, 'yanitta da yok');
});

test('1.7, 1.11: delege yeni alanlari yazamaz; komutanlik olan kendi ikonunu silemez', () => {
  const w = world();
  w.run('profile:update', { id: w.own.id, patch: { canEdit: true } });
  const me = () => w.s.profiles.find((p) => p.id === w.own.id);
  const r = w.run('item:create', { item: { type: 'marker', layerId: w.open.id, geometry: at(), title: 'delege', command: { level: 'army' }, commandId: 'i_aaaaaa', intelSeed: 'i_aaaaaa', forcesFor: { profiles: [w.own.id], groups: [] } } }, me());
  const id = r.data.item.id;
  for (const k of ['command', 'commandId', 'intelSeed', 'forcesFor']) assert.equal(k in w.get(id), false, k);
  w.run('item:update', { id, patch: { title: 'y', command: { level: 'army' }, commandId: 'i_aaaaaa' } }, me());
  assert.equal('command' in w.get(id), false);
  w.run('item:update', { id, patch: { factionId: w.fa.id } });
  w.run('command:create', { itemId: id, level: 'army' });
  w.no('item:delete', { id }, /yalnız Kriz Masası silebilir/, me());
  w.run('command:dissolve', { id, children: 'free' });
  w.run('item:delete', { id }, me());
  const own = w.run('item:create', { item: { type: 'marker', layerId: w.open.id, geometry: at(), title: 'delege' } }, me()).data.item.id;
  w.run('item:update', { id: own, patch: { factionId: w.fa.id, forces: [{ typeId: w.inf.id, count: 10 }] } });
  const parts = w.run('unit:split', split(w, own, { rows: [{ count: 2, mode: 'equal' }] })).data.ids;
  for (const pid of parts) {
    assert.equal(w.get(pid).createdBy, w.admin.id);
    w.no('item:delete', { id: pid }, /kendi oluşturduğunuz/, me());
  }
});

test('1.7: bulk:import bag, komutanlik, tohum ve listeyi almaz', () => {
  const w = world();
  const r = w.run('bulk:import', { items: [{ type: 'marker', layerId: w.layer.id, geometry: at(), title: 'KML', command: { level: 'army' }, commandId: 'i_aaaaaa', intelSeed: 'i_aaaaaa', forcesHidden: true, forcesFor: { profiles: [w.own.id], groups: [] } }] });
  assert.equal(r.data.items, 1);
  const it = w.s.items.find((x) => x.title === 'KML');
  for (const k of ['command', 'commandId', 'intelSeed', 'forcesFor']) assert.equal(k in it, false, k);
});

// ---------------------------------------------------------------- 1.5, 5.15 kalicilik

test('1.5: pruneWarRefs; bag, forcesFor kimlikleri; upgradeSession bozuk bagi kaldirir, gecerliyi korur', () => {
  const w = world();
  const c = w.cmd();
  const u = w.mk({ forcesHidden: true });
  w.run('command:assign', { ids: [u.id], commandId: c.id });
  const i = w.s.items.findIndex((it) => it.id === u.id);
  w.s.items[i] = { ...w.s.items[i], forcesFor: { profiles: [w.own.id, 'p_silindi1'], groups: ['g_silindi1'] } };
  assert.equal(pruneWarRefs(w.s), 1);
  assert.deepEqual(w.get(u.id).forcesFor, { profiles: [w.own.id], groups: [] });
  w.run('profile:delete', { id: w.own.id });
  assert.equal('forcesFor' in w.get(u.id), false);
  const items = w.s.items;
  assert.equal(pruneWarRefs(w.s), 0);
  assert.deepEqual(w.s.items, items);
  const again = upgradeSession(structuredClone(w.s), () => {});
  assert.equal(again.items.find((it) => it.id === u.id).commandId, c.id);
  const broken = structuredClone(w.s);
  broken.items = broken.items.filter((it) => it.id !== c.id);
  assert.equal('commandId' in upgradeSession(broken, () => {}).items.find((it) => it.id === u.id), false);
});

test('1.1, 11.5: eski komite ac, kaydet, bayt bayt ayni; yeni alan hicbir yolda kendiliginden yazilmaz', () => {
  const w = world();
  w.mk({ forcesHidden: true });
  w.run('intel:reveal', { itemId: w.mk().id, factionId: w.fb.id });
  const text = ser(w.s);
  const s2 = upgradeSession(JSON.parse(text), () => {});
  assert.equal(ser(s2), text);
  for (const k of ['"command"', '"commandId"', '"intelSeed"', '"forcesFor"']) assert.equal(text.includes(k), false, k);
});

test('5.15: sablon; komutanlik ve bag gelir, tohum ve forcesFor silinir, taraf cizimi ust dusunce bag duser', () => {
  const w = world();
  const c = w.cmd();
  const u = w.mk({ forcesHidden: true });
  w.run('command:assign', { ids: [u.id], commandId: c.id });
  const i = w.s.items.findIndex((it) => it.id === u.id);
  w.s.items[i] = { ...w.s.items[i], forcesFor: { profiles: [w.own.id], groups: [] }, intelSeed: c.id };
  const { doc } = templateFromSession(w.s);
  const it = doc.items.find((x) => x.id === u.id);
  assert.deepEqual([it.commandId, doc.items.find((x) => x.id === c.id).command, 'intelSeed' in it, 'forcesFor' in it], [c.id, { level: 'army' }, false, false]);
  const fresh = sessionFromTemplate(doc, { name: 'Yeni', admin: w.admin });
  assert.equal(fresh.items.find((x) => x.id === u.id).commandId, c.id);
  const raw = scrubTemplate({ ...doc, items: doc.items.map((x) => (x.id === c.id ? { ...x, createdBy: w.foe.id } : x)) }, { partyIds: new Set([w.foe.id]) });
  assert.equal('commandId' in raw.items.find((x) => x.id === u.id), false);
});

test('5.15, 7.7: kayit noktasina donus baglari geri getirir; karsilastirmada tohum yazilmaz, komutanlik alanlari yazilir', () => {
  const w = world();
  const c = w.cmd();
  const u = w.mk();
  w.run('command:assign', { ids: [u.id], commandId: c.id });
  const snap = w.run('snapshot:create', { name: 'k1' }).data.snapshot;
  w.run('item:delete', { id: c.id });
  assert.equal('commandId' in w.get(u.id), false);
  w.run('snapshot:restore', { id: snap.id });
  assert.equal(w.get(u.id).commandId, c.id);
  const a = { items: [{ id: 'i_x', type: 'marker' }], layers: [] };
  const b = { items: [{ id: 'i_x', type: 'marker', command: { level: 'army' }, commandId: 'i_y', intelSeed: 'i_z', forcesFor: { profiles: ['p'], groups: [] } }], layers: [] };
  assert.deepEqual(compareRounds(a, b).items.changed.rows[0].fields, ['command', 'commandId', 'forcesFor']);
  assert.equal(compareRounds(a, { items: [{ id: 'i_x', type: 'marker', intelSeed: 'i_z' }], layers: [] }).items.changed.total, 0);
});

test('11.2: 2.000 bagli komutanlik; silme ve dissolve hepsinin bagini kaldirir', () => {
  const w = world();
  const c = w.cmd();
  const base = w.mk();
  for (let i = 0; i < 2000; i++) w.s.items.push({ ...w.get(base.id), id: `i_cok${String(i).padStart(4, '0')}x`, commandId: c.id });
  const t0 = performance.now();
  const r = w.run('item:delete', { id: c.id });
  assert.ok(performance.now() - t0 < 400);
  assert.equal(r.changed.items.size, 2001);
  assert.equal(w.s.items.some((it) => it.commandId), false);
});

test('5.1: OP_KINDS 119 (v47: unit:surrender, gov:pay, gov:aid; v46: battle:play kalkti, battle:apply { play }; gov:land, gov:remap, gov:ease; v44: pact:* 4, agenda:* 3; v42: gov:crisis, gov:setup, gov:player; v31: item:reorder; v35: gov:*; v39: gov:loan, gov:model, fx:update; v40: gov:fromHere, gov:join; v41: battle:impact, unit:reinforce, gov:share, gov:tie, gov:politics); alti islem yalniz masanin, sirasi party ile hukumet karti arasinda', () => {
  const six = ['unit:split', 'unit:merge', 'command:create', 'command:assign', 'command:dissolve', 'command:setFaction'];
  assert.equal(OP_KINDS.length, 119); // v47: unit:surrender, gov:pay, gov:aid; SPEC-v46 O17: battle:play yok; SPEC-v44: pact:sign, pact:update, pact:end, pact:delete, agenda:add, agenda:remove, agenda:move; SPEC-v42: gov:crisis, gov:setup, gov:player; SPEC-v41: battle:impact, unit:reinforce, gov:share, gov:tie, gov:politics; SPEC-v31: item:reorder; SPEC-v35: gov:update, gov:reset, gov:settle, gov:ledger; SPEC-v39: gov:loan, gov:model, fx:update; SPEC-v40: gov:fromHere, gov:join
  const at0 = OP_KINDS.indexOf(six[0]);
  assert.deepEqual(OP_KINDS.slice(at0 - 1, at0 + 23), ['faction:relations', ...six, 'gov:update', 'gov:reset', 'gov:settle', 'gov:fromHere', 'gov:ledger', 'gov:loan', 'gov:model', 'gov:join', 'gov:share', 'gov:tie', 'gov:politics', 'gov:crisis', 'gov:ease', 'gov:pay', 'gov:aid', 'fx:update', 'history:undo']);
  const w = world();
  for (const kind of six) {
    w.no(kind, {}, /yalnız Kriz Masası/, w.own);
    w.no(kind, {}, /./, w.admin);
  }
});

test('11.9: islem olarak 200 parca bolme 50 ms altinda', () => {
  let best = Infinity;
  for (let k = 0; k < 4; k++) {
    const w = world();
    const u = w.mk({ forces: [{ typeId: w.inf.id, count: 9999 }, { typeId: w.tank.id, count: 5000 }] });
    const op = split(w, u.id, { rows: [{ count: 200, mode: 'equal' }] });
    const t0 = performance.now();
    w.run('unit:split', op);
    best = Math.min(best, performance.now() - t0);
  }
  assert.ok(best < 50, `${best} ms`);
});
