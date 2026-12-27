// Nomos: kurgusal Model BM kriz haritasi; zararsiz egitim yazilimi. SPEC-v31 (katman icinde oge sirasi), sunucu ve
// paylasilan kod: listOrder alani (normalizeItem), item:reorder islemi (yalniz Kriz Masasi, butun ogelere 0..n-1, degismezlik,
// bos islem yazilmaz, updatedAt oynamaz, kilitli katman), moveIds ile baska katmandan konumlu tasima (tek islem, tek geri al),
// siralanmis katmana gelen yeni ogeye max+1 (olusturma, yapistirma, tasima, katman silme), geri al, eski kayit bayt bayt ayni,
// proje dosyasi ve sablon, delegeye 0..k-1 yeniden numaralama (tam durum ve gercek soket yamalari), basarim.
// Canli sunucular os.tmpdir() altinda, 127.0.0.1 port 0'da acilir; tunel ve ag yok.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { io as ioc } from 'socket.io-client';
import { applyOp, newSessionData, makeProfile, upgradeSession, sessionMeta } from '../../server/ops.js';
import * as RT from '../../server/realtime.js';
import { createHistory, captureHistory, HISTORY_KINDS } from '../../server/undo.js';
import { sessionFromProject, PROJECT_FORMAT } from '../../server/routes.js';
import { scrubTemplate } from '../../server/template.js';
import { startServer } from '../../server/index.js';
import { normalizeItem, publicProfile } from '../../shared/schema.js';
import { filterStateFor } from '../../shared/visibility.js';
import { sortByListOrder, listOrderRanks } from '../../shared/list-order.js';
import { unitStamp } from '../../shared/units-split.js';

const { captureState, SOCKET_TOKEN_PARAM } = RT;

const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const pt = (lng = 35.5, lat = 33.9) => ({ type: 'Point', coordinates: [lng, lat] });
const ser = (x) => JSON.stringify(x);
const TAB = 'sekmeAnahtari_sira0001';

function scene() {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const d = makeProfile({ username: 'delege', displayName: 'Delege', role: 'delegate', passHash: FAKE_HASH, canEdit: true });
  const obs = makeProfile({ username: 'izle', displayName: 'Gözlemci', role: 'observer', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Sıra', admin });
  s.profiles.push(d, obs);
  const history = createHistory();
  let clock = 1_000_000;
  const act = (kind, payload = {}, { by = admin, ctx = {} } = {}) => {
    const before = by.role === 'admin' ? captureHistory(s, captureState(s)) : null;
    const res = applyOp(s, by, { kind, ...payload }, ctx);
    if (before) history.record(s, { profile: by, tab: TAB, op: { kind, ...payload }, res, before, now: (clock += 5000) });
    return res;
  };
  const hist = (dir) => act(dir === 'undo' ? 'history:undo' : 'history:redo', {}, { ctx: { history: history.forTab(s, admin, TAB) } });
  const layer = (name, extra = {}) => act('layer:create', { layer: { name, visibility: { mode: 'public' }, ...extra } }).data.layer;
  const mk = (layerId, title, extra = {}) => act('item:create', { item: { type: 'marker', layerId, title, geometry: pt(), ...extra } }).data.item;
  const itemOf = (id) => s.items.find((x) => x.id === id) || null;
  const lo = (id) => (itemOf(id) || {}).listOrder;
  // panel sirasi (Kriz Masasi): katmanin ogeleri listOrder'a gore
  const order = (layerId) => sortByListOrder(s.items.filter((it) => it.layerId === layerId)).map((it) => it.title);
  return { s, admin, d, obs, act, hist, layer, mk, itemOf, lo, order };
}

const errOf = (fn) => { try { fn(); } catch (e) { return e; } return null; };
const bilingual = (e) => !!e && typeof e.message === 'string' && typeof e.messageEn === 'string' && e.message !== e.messageEn;

// ---------------------------------------------------------------- 2. alan

test('v31 2: normalizeItem listOrder yalniz sonlu sayiysa korur; yoksa ya da gecersizse alan hic yazilmaz', () => {
  const base = { type: 'marker', layerId: 'L1', geometry: pt() };
  assert.equal(normalizeItem({ ...base, listOrder: 3 }).listOrder, 3);
  assert.equal(normalizeItem({ ...base, listOrder: 0 }).listOrder, 0);
  assert.equal(normalizeItem({ ...base, listOrder: -2.5 }).listOrder, -2.5);
  for (const v of [undefined, null, '3', NaN, Infinity, -Infinity, {}, [1], true]) {
    assert.equal('listOrder' in normalizeItem({ ...base, listOrder: v }), false, String(v));
  }
  assert.equal('listOrder' in normalizeItem(base), false, 'eski oge: alan eklenmez');
});

test('v31 2: panel sirasi kurali: listOrder artan, esitlikte dizi sirasi, alansizlar sonra dizi sirasiyla; alansiz katman ayni dizi', () => {
  const a = { id: 'a' }; const b = { id: 'b', listOrder: 2 }; const c = { id: 'c', listOrder: 0 }; const d = { id: 'd' };
  const e = { id: 'e', listOrder: 2 };
  assert.deepEqual(sortByListOrder([a, b, c, d, e]).map((x) => x.id), ['c', 'b', 'e', 'a', 'd']);
  const plain = [a, d];
  assert.equal(sortByListOrder(plain), plain, 'alan yoksa ayni dizi (kopya yok)');
  const ranks = listOrderRanks([{ id: 'x', layerId: 'L' }, { id: 'y', layerId: 'L', listOrder: 9 }, { id: 'z', layerId: 'M' }]);
  assert.deepEqual([...ranks], [['y', 0], ['x', 1]], 'alani olan katmanda herkes numaralanir; alansiz katman hic');
});

// ---------------------------------------------------------------- 3. islem

test('v31 3: item:reorder butun ogelere 0..n-1 verir (gizliler dahil); ids once, kalanlar bugunku sirayla; gecersiz kimlik atlanir', () => {
  const { s, act, layer, mk, lo, order, itemOf } = scene();
  const A = layer('A');
  const B = layer('B');
  const a = mk(A.id, 'a'); const h = mk(A.id, 'h', { visibility: { mode: 'admin' } }); const b = mk(A.id, 'b');
  const c = mk(A.id, 'c'); const x = mk(B.id, 'x');
  const upd = Object.fromEntries([a, h, b, c].map((it) => [it.id, itemOf(it.id).updatedAt]));
  const xObj = itemOf(x.id);
  const rev = s.rev;
  const res = act('item:reorder', { layerId: A.id, ids: [c.id, 'yok', a.id, c.id, x.id, 42] });
  assert.deepEqual(order(A.id), ['c', 'a', 'h', 'b']);
  assert.deepEqual([c, a, h, b].map((it) => lo(it.id)), [0, 1, 2, 3]);
  assert.equal(itemOf(x.id), xObj, 'baska katman degismez');
  assert.equal('listOrder' in xObj, false);
  for (const id of Object.keys(upd)) assert.equal(itemOf(id).updatedAt, upd[id], 'updatedAt oynamaz');
  assert.equal(s.rev, rev + 1);
  assert.equal(s.log.at(-1).action, 'item:reorder');
  assert.equal(s.log.at(-1).title, 'Öğe sırası');
  assert.equal(s.log.at(-1).titleEn, 'Item order');
  assert.deepEqual([...res.changed.items].sort(), [a.id, h.id, b.id, c.id].sort());
});

test('v31 3: degismezlik: degeri zaten dogru oge ayni nesne kalir; hicbir sey degismiyorsa hicbir sey yazilmaz', () => {
  const { s, act, layer, mk, itemOf, order } = scene();
  const A = layer('A');
  const its = ['a', 'b', 'c', 'd', 'e'].map((t) => mk(A.id, t));
  act('item:reorder', { layerId: A.id, ids: its.map((x) => x.id) });
  const objs = its.map((x) => itemOf(x.id));
  // a 1. siradan 4. siraya
  const res = act('item:reorder', { layerId: A.id, ids: [its[1], its[2], its[3], its[0], its[4]].map((x) => x.id) });
  assert.deepEqual(order(A.id), ['b', 'c', 'd', 'a', 'e']);
  assert.equal(itemOf(its[4].id), objs[4], 'yeri degismeyen e ayni nesne');
  assert.deepEqual([...res.changed.items].sort(), [its[0], its[1], its[2], its[3]].map((x) => x.id).sort());
  const rev = s.rev;
  const logLen = s.log.length;
  const same = act('item:reorder', { layerId: A.id, ids: [its[1], its[2], its[3], its[0], its[4]].map((x) => x.id) });
  assert.equal(same.readOnly, true, 'ayni sira: salt okunur');
  assert.equal(s.rev, rev);
  assert.equal(s.log.length, logLen);
  assert.equal(same.changed.items.size, 0);
});

test('v31 3: yalniz Kriz Masasi; delege ve gozlemci reddedilir; bozuk girdi ve kilitli katman iki dilli ret', () => {
  const { s, act, layer, mk, d, obs, admin } = scene();
  const A = layer('A');
  const a = mk(A.id, 'a'); const b = mk(A.id, 'b');
  for (const who of [d, obs]) {
    const e = errOf(() => applyOp(s, who, { kind: 'item:reorder', layerId: A.id, ids: [b.id, a.id] }));
    assert.ok(bilingual(e), who.role);
  }
  assert.ok(bilingual(errOf(() => applyOp(s, admin, { kind: 'item:reorder', layerId: 'l_yok', ids: [] }))));
  assert.ok(bilingual(errOf(() => applyOp(s, admin, { kind: 'item:reorder', layerId: A.id, ids: 'a' }))));
  assert.ok(bilingual(errOf(() => applyOp(s, admin, { kind: 'item:reorder', layerId: A.id, ids: [], moveIds: 'x' }))));
  act('layer:update', { id: A.id, patch: { locked: true } });
  const e = errOf(() => applyOp(s, admin, { kind: 'item:reorder', layerId: A.id, ids: [b.id, a.id] }));
  assert.ok(bilingual(e));
  assert.match(e.message, /kilitli/);
  assert.equal(s.items.some((it) => 'listOrder' in it), false);
});

test('v31 3: siralanmis katmana gelen yeni oge max+1 (olusturma, yapistirma, tasima, katman silme); siralanmamis katmanda alan eklenmez', () => {
  const { act, layer, mk, lo, itemOf, order, s } = scene();
  const A = layer('A'); const B = layer('B'); const C = layer('C');
  const [a, b, c] = ['a', 'b', 'c'].map((t) => mk(A.id, t));
  const p = mk(B.id, 'p');
  act('item:reorder', { layerId: A.id, ids: [c.id, a.id, b.id] });
  // olusturma: istekteki listOrder okunmaz
  const n1 = mk(A.id, 'n1', { listOrder: -50 });
  assert.equal(lo(n1.id), 3);
  const n2 = mk(B.id, 'n2', { listOrder: 7 });
  assert.equal('listOrder' in itemOf(n2.id), false, 'siralanmamis katman: istekten bile gelmez');
  // yapistirma (items:createMany)
  const many = act('items:createMany', { items: [{ type: 'marker', layerId: A.id, title: 'k1', geometry: pt() }, { type: 'marker', layerId: A.id, title: 'k2', geometry: pt() }] }).data.ids;
  assert.deepEqual(many.map(lo), [4, 5]);
  // tasima: siralanmamistan siraliya sona; siralidan siralanmamisa alan duser
  act('items:bulkUpdate', { ids: [p.id], patch: { layerId: A.id } });
  assert.equal(lo(p.id), 6);
  act('items:bulkUpdate', { ids: [b.id], patch: { layerId: B.id } });
  assert.equal('listOrder' in itemOf(b.id), false, 'siralanmamis katmana giden ogenin alani kalkar');
  assert.deepEqual(order(A.id), ['c', 'a', 'n1', 'k1', 'k2', 'p']);
  // denetci yolu (item:update katman degistirme) ve yamadaki listOrder okunmaz
  act('item:update', { id: n2.id, patch: { layerId: A.id, listOrder: -1 } });
  assert.equal(lo(n2.id), 7);
  act('item:update', { id: c.id, patch: { title: 'c2', listOrder: 99 } });
  assert.equal(lo(c.id), 0, 'yamadaki listOrder yazilmaz');
  // katman silme, icerik siraliya
  const q1 = mk(C.id, 'q1'); const q2 = mk(C.id, 'q2');
  act('layer:delete', { id: C.id, moveItemsTo: A.id });
  assert.deepEqual([q1, q2].map((x) => lo(x.id)), [8, 9]);
  assert.deepEqual(order(A.id).slice(-2), ['q1', 'q2']);
  // siralanmamis katmanda hicbir yeni ogeye alan eklenmedi
  assert.equal(s.items.filter((it) => it.layerId === B.id).some((it) => 'listOrder' in it), false);
});

test('v31 3: ice aktarma ve bolme de siralanmis katmanda max+1 verir; birlestirme mevcut degerleri bozmaz; siralanmamis katmanda alan yok', () => {
  const { s, act, layer, mk, lo, itemOf, order } = scene();
  const A = layer('A'); const B = layer('B');
  const F = act('faction:create', { faction: { name: 'Mavi', color: '#2563eb' } }).data.faction.id;
  const T = act('unitType:create', { unitType: { name: 'Asker', category: 'infantry' } }).data.unitType.id;
  const unit = (layerId, title) => mk(layerId, title, { factionId: F, forces: [{ typeId: T, count: 3000 }] });
  const u = unit(A.id, 'u'); const a = mk(A.id, 'a'); const w = unit(A.id, 'w');
  act('item:reorder', { layerId: A.id, ids: [a.id, w.id, u.id] });
  // ice aktarma: istekteki listOrder okunmaz, sona eklenir
  act('bulk:import', { items: [{ type: 'marker', layerId: A.id, title: 'k1', geometry: pt(), listOrder: -9 }, { type: 'marker', layerId: A.id, title: 'k2', geometry: pt() }] });
  assert.deepEqual(order(A.id), ['a', 'w', 'u', 'k1', 'k2']);
  assert.deepEqual(s.items.filter((it) => it.title === 'k1' || it.title === 'k2').map((it) => it.listOrder), [3, 4]);
  // bolme: ana oge yerinde, parcalar sona
  const stamp = unitStamp(itemOf(u.id), s.layers.find((l) => l.id === A.id));
  act('unit:split', { id: u.id, rows: [{ count: 3, mode: 'equal', pattern: '{ad} {n}' }], rest: 'main', keep: 'command', command: { level: 'division' }, spreadKm: 5, expect: stamp });
  const parts = s.items.filter((it) => it.layerId === A.id && it.commandId === u.id);
  assert.equal(parts.length, 3);
  assert.equal(lo(u.id), 2, 'bolunen oge yerinde');
  assert.deepEqual(parts.map((it) => it.listOrder), [5, 6, 7]);
  // birlestirme: hedef yerinde kalir, digeri silinir; kalanlarin degeri degismez
  const keepVals = Object.fromEntries(s.items.filter((it) => it.layerId === A.id).map((it) => [it.id, it.listOrder]));
  act('unit:merge', { ids: [parts[0].id, parts[1].id], into: parts[0].id, visibility: 'keep', expect: [parts[0].id, parts[1].id].map((id) => ({ id, key: unitStamp(itemOf(id), s.layers.find((l) => l.id === A.id)) })) });
  assert.equal(itemOf(parts[1].id), null, 'birlesen silindi');
  for (const it of s.items.filter((x) => x.layerId === A.id)) assert.equal(it.listOrder, keepVals[it.id], `${it.title} degeri ayni`);
  // siralanmamis katmana ice aktarma ve bolme: alan yok
  act('bulk:import', { items: [{ type: 'marker', layerId: B.id, title: 'm', geometry: pt(), listOrder: 4 }] });
  const v = unit(B.id, 'v');
  act('unit:split', { id: v.id, rows: [{ count: 2, mode: 'equal', pattern: '{ad} {n}' }], rest: 'main', keep: 'command', command: { level: 'division' }, spreadKm: 5, expect: unitStamp(itemOf(v.id), s.layers.find((l) => l.id === B.id)) });
  assert.equal(s.items.filter((it) => it.layerId === B.id).some((it) => 'listOrder' in it), false);
});

test('v31 3: moveIds ile baska katmana konumlu tasima tek islem; tek Ctrl+Z katmani ve sirayi geri alir, ileri al yeniden', () => {
  const { s, act, hist, layer, mk, itemOf, order } = scene();
  const A = layer('A'); const B = layer('B');
  const [a1, a2, a3] = ['a1', 'a2', 'a3'].map((t) => mk(A.id, t));
  const [b1, b2, b3] = ['b1', 'b2', 'b3'].map((t) => mk(B.id, t));
  const before = s.items.slice();
  const rev = s.rev;
  // a1, a3 ve b2 (zaten hedefte degil) B'nin 2. satirinin ustune: b1, a1, a3, b2, b3 degil; kendi siralariyla a1, a3
  act('item:reorder', { layerId: B.id, ids: [b1.id, a1.id, a3.id, b2.id, b3.id], moveIds: [a1.id, a3.id, b2.id, 'yok'] });
  assert.equal(s.rev, rev + 1, 'tek islem');
  assert.deepEqual(order(B.id), ['b1', 'a1', 'a3', 'b2', 'b3']);
  assert.deepEqual(order(A.id), ['a2']);
  assert.equal(itemOf(a1.id).visibility.mode, 'inherit', 'katman degistirmenin bugunku kurali: gorunurluk yeni katmandan');
  assert.equal(s.log.at(-1).action, 'item:reorder');
  hist('undo');
  assert.deepEqual(s.items.map((x) => x.id), before.map((x) => x.id));
  s.items.forEach((it, i) => assert.equal(it, before[i], `geri al: ${it.title} ayni nesne`));
  assert.equal(s.items.some((it) => 'listOrder' in it), false, 'alanin hic olmadigi hal');
  hist('redo');
  assert.deepEqual(order(B.id), ['b1', 'a1', 'a3', 'b2', 'b3']);
  // kilitli hedefe tasima reddedilir, hicbir sey degismez
  act('layer:update', { id: A.id, patch: { locked: true } });
  const snap = ser(s.items);
  assert.ok(bilingual(errOf(() => act('item:reorder', { layerId: A.id, ids: [b1.id], moveIds: [b1.id] }))));
  assert.equal(ser(s.items), snap);
  void a2;
});

test('v31 3: geri al tek adimda eski sirayi ve alanin hic olmadigi hali getirir; HISTORY_KINDS undo', () => {
  assert.equal(HISTORY_KINDS['item:reorder'], 'undo');
  const { s, act, hist, layer, mk, order } = scene();
  const A = layer('A');
  ['a', 'b', 'c', 'd'].forEach((t) => mk(A.id, t));
  const plain = ser(s.items);
  const ids = s.items.map((x) => x.id);
  act('item:reorder', { layerId: A.id, ids: [ids[1], ids[2], ids[3], ids[0]] });
  assert.deepEqual(order(A.id), ['b', 'c', 'd', 'a']);
  act('item:reorder', { layerId: A.id, ids: [ids[3], ids[1], ids[2], ids[0]] });
  hist('undo');
  assert.deepEqual(order(A.id), ['b', 'c', 'd', 'a']);
  hist('undo');
  assert.equal(ser(s.items), plain, 'bayt bayt ilk hal');
  hist('redo');
  assert.deepEqual(order(A.id), ['b', 'c', 'd', 'a']);
});

// ---------------------------------------------------------------- eski kayit, proje dosyasi, sablon

test('v31 6.5: hic siralanmamis eski komite acilip kaydedilince bayt bayt ayni; siralamasiz islemler alan eklemez', () => {
  const { s, act, layer, mk } = scene();
  const A = layer('A');
  const a = mk(A.id, 'a'); mk(A.id, 'b');
  act('item:update', { id: a.id, patch: { title: 'a2', layerId: A.id } });
  act('items:bulkUpdate', { ids: [a.id], patch: { status: 'damaged' } });
  const text = ser(s);
  assert.equal(text.includes('listOrder'), false);
  assert.equal(ser(upgradeSession(JSON.parse(text), () => {})), text, 'ac-kaydet bayt bayt ayni');
  // siralanmis komite de kendi degerlerini korur
  const ids = s.items.map((x) => x.id);
  act('item:reorder', { layerId: A.id, ids: [ids[1], ids[0]] });
  const t2 = ser(s);
  assert.equal(ser(upgradeSession(JSON.parse(t2), () => {})), t2);
});

test('v31 6.5: siralanmis komitenin proje dosyasi acilinca sira korunur; sablonda suzulen ogenin boslugu kalmaz', () => {
  const { s, act, layer, mk, d, order } = scene();
  const A = layer('A');
  ['a', 'b', 'c'].forEach((t) => mk(A.id, t));
  const ids = s.items.map((x) => x.id);
  act('item:reorder', { layerId: A.id, ids: [ids[2], ids[0], ids[1]] });
  const want = order(A.id);
  const doc = JSON.parse(ser({ format: PROJECT_FORMAT, version: 1, ...s }));
  const s2 = sessionFromProject(doc);
  assert.deepEqual(sortByListOrder(s2.items.filter((it) => it.layerId === A.id)).map((it) => it.title), want);
  // sablon: tarafin cizdigi oge duser, kalanlar 0..k-1
  s.items[0] = { ...s.items[0], createdBy: d.id }; // 'a' (listOrder 1) taraf cizimi sayilir
  const tpl = scrubTemplate(s, { partyIds: new Set([d.id]) });
  const kept = sortByListOrder(tpl.items.filter((it) => it.layerId === A.id));
  assert.deepEqual(kept.map((it) => it.title), ['c', 'b']);
  assert.deepEqual(kept.map((it) => it.listOrder), [0, 1], 'bosluksuz');
});

// ---------------------------------------------------------------- 4. gizlilik (tam durum)

const stateOf = (s) => ({
  session: sessionMeta(s, { admin: true }), me: null, profiles: s.profiles.map(publicProfile), groups: s.groups, layers: s.layers,
  items: s.items, countries: s.countries, palette: s.palette, log: s.log, online: [],
});

test('v31 4: delege ve gozlemci yalniz gordugu ogeleri 0..k-1 bosluksuz alir; ayni goreli sira; alansiz katmanda alan gitmez', () => {
  const { s, act, layer, mk, d, obs } = scene();
  const A = layer('A'); const B = layer('B');
  const h1 = mk(A.id, 'h1', { visibility: { mode: 'admin' } });
  const a = mk(A.id, 'a'); const h2 = mk(A.id, 'h2', { visibility: { mode: 'admin' } });
  const b = mk(A.id, 'b'); const c = mk(A.id, 'c');
  mk(B.id, 'x');
  act('item:reorder', { layerId: A.id, ids: [h1.id, c.id, h2.id, a.id, b.id] });
  for (const who of [d, obs]) {
    const st = filterStateFor(stateOf(s), who);
    const inA = st.items.filter((it) => it.layerId === A.id);
    assert.deepEqual(sortByListOrder(inA).map((it) => it.title), ['c', 'a', 'b'], who.role);
    assert.deepEqual(sortByListOrder(inA).map((it) => it.listOrder), [0, 1, 2], `${who.role}: bosluksuz`);
    assert.equal(st.items.filter((it) => it.layerId === B.id).some((it) => 'listOrder' in it), false);
    assert.equal(st.items.some((it) => it.title.startsWith('h')), false);
  }
  // Kriz Masasi ham degeri gorur
  assert.deepEqual(filterStateFor(stateOf(s), s.profiles[0]).items.filter((it) => it.layerId === A.id).map((it) => it.listOrder).sort(), [0, 1, 2, 3, 4]);
});

// ---------------------------------------------------------------- 4. gizlilik (yama, gercek soket)

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-v31-sira-'));
const ADMIN_PW = 'gizli-sifre-31';

async function withServer(fn) {
  const dataDir = tmp();
  const srv = await startServer({ port: 0, host: '127.0.0.1', quiet: true, backupIntervalMs: 0, dataDir });
  const base = `http://127.0.0.1:${srv.port}`;
  const socks = [];
  const http = async (method, url, body) => {
    const res = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    return res.json();
  };
  const connect = (token) => new Promise((resolve, reject) => {
    const sock = ioc(base, { auth: { token }, query: { [SOCKET_TOKEN_PARAM]: token }, transports: ['websocket'], reconnection: false, forceNew: true });
    socks.push(sock);
    const c = { sock, msgs: [] };
    sock.onAny((event, data) => c.msgs.push({ event, data }));
    c.opOk = (kind, payload = {}) => new Promise((r) => sock.emit('op', { kind, ...payload }, r)).then((r) => {
      assert.equal(r.ok, true, `${kind}: ${r.error}`);
      return r.data;
    });
    c.op = (kind, payload = {}) => new Promise((r) => sock.emit('op', { kind, ...payload }, r));
    sock.once('state', () => resolve(c));
    sock.once('connect_error', reject);
  });
  try {
    await fn({ http, connect, srv });
  } finally {
    for (const x of socks) { x.removeAllListeners(); x.disconnect(); }
    await srv.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

const settle = () => new Promise((r) => { setTimeout(r, 120); });

// Delegenin kendi aynasi: tam durum + yamalar (istemci store.applyPatch gibi; upsert yerinde degisir)
function mirror(c) {
  const st = c.msgs.find((m) => m.event === 'state').data;
  const items = st.items.map((x) => ({ ...x }));
  let seen = c.msgs.indexOf(c.msgs.find((m) => m.event === 'state')) + 1;
  return {
    sync() {
      const fresh = c.msgs.slice(seen);
      seen = c.msgs.length;
      const patches = fresh.filter((m) => m.event === 'patch').map((m) => m.data);
      for (const p of patches) {
        if (!p.items) continue;
        for (const u of p.items.upsert || []) {
          const i = items.findIndex((x) => x.id === u.id);
          if (i >= 0) items[i] = u; else items.push(u);
        }
        for (const id of p.items.remove || []) {
          const i = items.findIndex((x) => x.id === id);
          if (i >= 0) items.splice(i, 1);
        }
      }
      return patches;
    },
    view: (layerId) => sortByListOrder(items.filter((x) => x.layerId === layerId)),
  };
}

test('v31 4 (soket): gizli ogenin eklenmesi, siralanmasi ve silinmesi delegeye hic gitmez; gorunur olmasi ya da gizlenmesi yalniz gorunen sonucu degistirir', async () => {
  await withServer(async ({ http, connect }) => {
    const created = await http('POST', '/api/sessions', { name: 'Sıra', adminUsername: 'masa', adminPassword: ADMIN_PW });
    const A = await connect(created.token);
    await A.opOk('profile:create', { username: 'dela', password: 'pw-dela', role: 'delegate' });
    const L = (await A.opOk('layer:create', { layer: { name: 'Cephe', visibility: { mode: 'public' } } })).layer;
    const mk = async (title, vis) => (await A.opOk('item:create', { item: { type: 'marker', layerId: L.id, title, geometry: pt(), ...(vis ? { visibility: vis } : {}) } })).item;
    const a = await mk('a'); const b = await mk('b'); const c = await mk('c');
    const h = await mk('h', { mode: 'admin' });
    const login = await http('POST', '/api/login', { code: created.code, username: 'dela', password: 'pw-dela' });
    const D = await connect(login.token);
    const m = mirror(D);
    const titles = () => m.view(L.id).map((x) => x.title);
    const orders = () => m.view(L.id).map((x) => x.listOrder);
    // ilk siralama: h en uste; delege c,a,b'yi 0..2 alir
    await A.opOk('item:reorder', { layerId: L.id, ids: [h.id, c.id, a.id, b.id] });
    await settle();
    m.sync();
    assert.deepEqual(titles(), ['c', 'a', 'b']);
    assert.deepEqual(orders(), [0, 1, 2]);
    // gizli ogeyi sona tasimak: delegeye hicbir cerceve gitmez
    await A.opOk('item:reorder', { layerId: L.id, ids: [c.id, a.id, b.id, h.id] });
    await settle();
    assert.equal(m.sync().length, 0, 'gizli siralama: yama yok');
    // gizli oge eklemek (siralanmis katmanda max+1) ve silmek: yama yok
    const h2 = await mk('h2', { mode: 'admin' });
    await A.opOk('item:delete', { id: h.id });
    await settle();
    assert.equal(m.sync().length, 0, 'gizli ekleme ve silme: yama yok');
    // gizli ogeyi en uste alip gorunur yapmak: yalniz gorunen sonuc degisir
    await A.opOk('item:reorder', { layerId: L.id, ids: [h2.id, c.id, a.id, b.id] });
    await settle();
    assert.equal(m.sync().length, 0);
    await A.opOk('item:update', { id: h2.id, patch: { visibility: { mode: 'public' } } });
    await settle();
    let ps = m.sync();
    assert.equal(ps.length, 1);
    assert.deepEqual(titles(), ['h2', 'c', 'a', 'b']);
    assert.deepEqual(orders(), [0, 1, 2, 3]);
    // gorunen bir ogeyi gizlemek: kalanlar 0..2; giden yama yalniz numarasi degisenleri tasir
    await A.opOk('item:update', { id: c.id, patch: { visibility: { mode: 'admin' } } });
    await settle();
    ps = m.sync();
    assert.equal(ps.length, 1);
    assert.deepEqual(ps[0].items.remove, [c.id]);
    assert.deepEqual(ps[0].items.upsert.map((x) => x.title).sort(), ['a', 'b'], 'h2 numarasi ayni kaldi: gitmez');
    assert.deepEqual(titles(), ['h2', 'a', 'b']);
    assert.deepEqual(orders(), [0, 1, 2]);
    // sunucunun tam durumu ile ayna ayni
    const D2 = await connect(login.token);
    const fresh = D2.msgs.find((x) => x.event === 'state').data.items.filter((x) => x.layerId === L.id);
    assert.deepEqual(sortByListOrder(fresh).map((x) => [x.title, x.listOrder]), m.view(L.id).map((x) => [x.title, x.listOrder]));
    // delege item:reorder'i reddedilir
    const r = await D.op('item:reorder', { layerId: L.id, ids: [b.id, a.id] });
    assert.equal(r.ok, false);
    // Kriz Masasina giden ham deger
    const adminView = A.msgs.filter((x) => x.event === 'patch' && x.data.items).flatMap((x) => x.data.items.upsert || []);
    assert.ok(adminView.some((x) => x.id === h2.id && Number.isFinite(x.listOrder)));
  });
});

// ---------------------------------------------------------------- 6.8 basarim

test('v31 6.8: 2.000 ogeli katmanda item:reorder sunucu adimi 100 ms altinda; 40 delegenin yama hesabi olculur', () => {
  const { s, admin, layer } = scene();
  const A = layer('Büyük');
  const now = Date.now();
  for (let i = 0; i < 2000; i++) {
    s.items.push({ ...normalizeItem({ type: 'marker', layerId: A.id, title: `o${i}`, geometry: pt(30 + (i % 50) / 10, 30 + i / 1000), visibility: i % 7 === 0 ? { mode: 'admin' } : undefined }), id: `i_buyuk${String(i).padStart(5, '0')}`, createdAt: now, updatedAt: now });
  }
  const dels = [];
  for (let i = 0; i < 40; i++) {
    const p = makeProfile({ username: `d${i}`, role: 'delegate', passHash: FAKE_HASH });
    s.profiles.push(p);
    dels.push(p);
  }
  const ids = s.items.filter((it) => it.layerId === A.id).map((it) => it.id);
  // ilk siralama (2.000 ogenin hepsi yazilir) ve tek adim (1. sira 4. siraya)
  const times = [];
  const patchTimes = [];
  let order = ids.slice();
  for (let k = 0; k < 6; k++) {
    // Her adimda gorunen bir oge 3 sira asagi, her seferinde ayri bir pencerede (gizliler 7'nin katlari, pencereye girmez).
    // Ilk adim da gorunen sirayi degistirir: degistirmeyen ilk siralama delegeye hic gitmez (duzeltme 2 B1)
    { const [x] = order.splice(2 + 7 * k, 1); order.splice(5 + 7 * k, 0, x); }
    const beforeState = captureState(s);
    // profilin hatirlanan sirasi tam durumdan (sunucuda emitState kurar)
    const views = dels.map((p) => {
      const memo = new Map();
      for (const it of filterStateFor(stateOf(s), p).items) {
        if (!Number.isFinite(it.listOrder)) continue;
        if (!memo.has(it.layerId)) memo.set(it.layerId, new Map());
        memo.get(it.layerId).set(it.id, it.listOrder);
      }
      return { rev: 0, palette: null, layers: null, commands: null, listOrder: memo };
    });
    const t0 = performance.now();
    const res = applyOp(s, admin, { kind: 'item:reorder', layerId: A.id, ids: order });
    times.push(performance.now() - t0);
    const t1 = performance.now();
    const out = RT.computeViewerPatches(s, beforeState, res, dels.map((p, i) => [p, views[i]]));
    patchTimes.push(performance.now() - t1);
    // her delegeye giden yama yalniz gorunen ogeleri tasir ve numaralar 0..k-1 icinde
    const p0 = out[0];
    assert.ok(p0 && p0.items && p0.items.upsert.length > 0);
    const shown = s.items.filter((it) => it.layerId === A.id && it.visibility.mode !== 'admin').length;
    assert.ok(p0.items.upsert.every((it) => it.listOrder >= 0 && it.listOrder < shown && it.visibility === undefined));
  }
  const med = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
  console.log(`[v31 basarim] item:reorder ilk ${times[0].toFixed(1)} ms, adim medyan ${med(times.slice(1)).toFixed(1)} ms; 40 delege yamasi ilk ${patchTimes[0].toFixed(1)} ms, adim medyan ${med(patchTimes.slice(1)).toFixed(1)} ms`);
  assert.ok(times[0] < 100, `ilk siralama ${times[0]} ms`);
  assert.ok(med(times.slice(1)) < 100, `adim ${med(times.slice(1))} ms`);
  assert.ok(med(patchTimes.slice(1)) < 1000, `40 delege yamasi ${med(patchTimes.slice(1))} ms`);
});

test('v31 6.1: sira diske yazilir; sunucu yeniden baslayinca ayni sira gelir', async () => {
  const dataDir = tmp();
  const boot = () => startServer({ port: 0, host: '127.0.0.1', quiet: true, backupIntervalMs: 0, dataDir });
  const conn = (base, token) => new Promise((resolve, reject) => {
    const sock = ioc(base, { auth: { token }, query: { [SOCKET_TOKEN_PARAM]: token }, transports: ['websocket'], reconnection: false, forceNew: true });
    sock.once('state', (st) => resolve({ sock, st }));
    sock.once('connect_error', reject);
  });
  let srv = await boot();
  try {
    let base = `http://127.0.0.1:${srv.port}`;
    const created = await (await fetch(`${base}/api/sessions`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Kalıcı', adminUsername: 'masa', adminPassword: ADMIN_PW }) })).json();
    let { sock } = await conn(base, created.token);
    const call = (s, kind, payload) => new Promise((r) => s.emit('op', { kind, ...payload }, r));
    const L = (await call(sock, 'layer:create', { layer: { name: 'K', visibility: { mode: 'public' } } })).data.layer;
    const ids = [];
    for (const t of ['a', 'b', 'c', 'd']) ids.push((await call(sock, 'item:create', { item: { type: 'marker', layerId: L.id, title: t, geometry: pt() } })).data.item.id);
    // 1. siradan 4. siraya
    const r = await call(sock, 'item:reorder', { layerId: L.id, ids: [ids[1], ids[2], ids[3], ids[0]] });
    assert.equal(r.ok, true);
    sock.disconnect();
    await srv.close();
    srv = await boot();
    base = `http://127.0.0.1:${srv.port}`;
    const again = await conn(base, created.token);
    const titles = sortByListOrder(again.st.items.filter((it) => it.layerId === L.id)).map((it) => it.title);
    assert.deepEqual(titles, ['b', 'c', 'd', 'a']);
    again.sock.disconnect();
  } finally {
    await srv.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
