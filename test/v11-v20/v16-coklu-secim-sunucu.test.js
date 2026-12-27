// Nomos: kurgusal Model BM kriz haritasi. SPEC-v16 3.1 (kol A1): items:move, items:delete, items:bulkUpdate
// keepVisibility ve geri al siniflari. Zararsiz masa oyunu kodu; "oge" haritadaki isaret ve cizimdir.
// applyOp duzeyi (gercek server/ops.js) ve realtime.js op akisinin aynisi (captureHistory + history.record).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOp, newSessionData, makeProfile } from '../../server/ops.js';
import { captureState } from '../../server/realtime.js';
import { createHistory, captureHistory, historyClass } from '../../server/undo.js';
import { effectiveVisibility } from '../../shared/visibility.js';
import { MULTI_MAX } from '../../shared/move.js';

const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const pt = (lng = 35.5, lat = 33.9) => ({ type: 'Point', coordinates: [lng, lat] });
const TAB = 'sekmeAnahtari_0000161';
const TAB2 = 'sekmeAnahtari_0000162';

function scene(limits) {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const admin2 = makeProfile({ username: 'masa2', displayName: 'İkinci Masa', role: 'admin', passHash: FAKE_HASH });
  const d = makeProfile({ username: 'delege', displayName: 'Delege', role: 'delegate', passHash: FAKE_HASH, canEdit: true });
  const o = makeProfile({ username: 'izleyici', displayName: 'İzleyici', role: 'observer', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Çoklu seçim', admin });
  s.profiles.push(admin2, d, o);
  const history = createHistory(limits);
  let clock = 1_000_000;
  const tick = (ms = 5000) => { clock += ms; return clock; };
  const act = (kind, payload = {}, { by = admin, tab = TAB, ctx = {}, at = tick() } = {}) => {
    const before = by.role === 'admin' ? captureHistory(s, captureState(s)) : null;
    const res = applyOp(s, by, { kind, ...payload }, ctx);
    const recorded = before ? history.record(s, { profile: by, tab, op: { kind, ...payload }, res, before, now: at }) : null;
    return { res, recorded, data: res.data };
  };
  const hist = (dir, { by = admin, tab = TAB, at } = {}) => {
    const kind = dir === 'undo' ? 'history:undo' : 'history:redo';
    return act(kind, {}, { by, tab, at, ctx: { history: history.forTab(s, by, tab) } });
  };
  const open = act('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).data.layer;
  const hidden = act('layer:create', { layer: { name: 'Gizli', visibility: { mode: 'admin' } } }).data.layer;
  const mk = (extra = {}) => act('item:create', { item: { type: 'marker', layerId: open.id, geometry: pt(), ...extra } }).data.item;
  const itemOf = (id) => s.items.find((x) => x.id === id) || null;
  const info = (tab = TAB, by = admin) => history.info(s, by, tab);
  return { s, admin, admin2, d, o, history, act, hist, open, hidden, mk, itemOf, info, tick };
}

// Reddedilen istek oturumu degistirmez: hata metni iki dilli, rev ayni
function rejects(sc, kind, payload, re, by) {
  const before = JSON.stringify(sc.s);
  let err = null;
  try { applyOp(sc.s, by || sc.admin, { kind, ...payload }); } catch (e) { err = e; }
  assert.ok(err, `${kind} reddedilmeliydi`);
  if (re) assert.match(`${err.message} / ${err.messageEn || ''}`, re);
  assert.ok(err.messageEn, 'Ingilizce hata metni var');
  assert.equal(JSON.stringify(sc.s), before, 'reddedilen istek oturumu degistirmedi');
  return err;
}

// ---------------------------------------------------------------- items:move

test('items:move: her geometri turunde ayni fark, 6 ondalik; menzil yaricapi aynen; updatedAt tazelenir; yeni nesne', () => {
  const sc = scene();
  const { act, mk, itemOf, open } = sc;
  const a = mk({ title: 'Nokta', geometry: pt(10.1234561, 20) });
  const line = act('item:create', { item: { type: 'line', layerId: open.id, geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] } } }).data.item;
  const poly = act('item:create', { item: { type: 'polygon', layerId: open.id, geometry: { type: 'Polygon', coordinates: [[[0, 0], [2, 0], [2, 2], [0, 0]]] } } }).data.item;
  const circle = act('item:create', { item: { type: 'circle', layerId: open.id, radiusKm: 42, geometry: pt(5, 5) } }).data.item;
  const arrow = act('item:create', { item: { type: 'arrow', layerId: open.id, geometry: { type: 'LineString', coordinates: [[3, 3], [4, 4]] } } }).data.item;
  const ids = [a.id, line.id, poly.id, circle.id, arrow.id];
  const olds = ids.map(itemOf);
  const { res, data } = act('items:move', { ids, dLng: 0.5, dLat: -0.25 });
  assert.equal(data.count, 5);
  assert.deepEqual(itemOf(a.id).geometry.coordinates, [10.623456, 19.75]);
  assert.deepEqual(itemOf(line.id).geometry.coordinates, [[0.5, -0.25], [1.5, 0.75]]);
  assert.deepEqual(itemOf(poly.id).geometry.coordinates[0][2], [2.5, 1.75]);
  assert.equal(itemOf(circle.id).radiusKm, 42);
  assert.deepEqual(itemOf(circle.id).geometry.coordinates, [5.5, 4.75]);
  assert.deepEqual(itemOf(arrow.id).geometry.coordinates[1], [4.5, 3.75]);
  ids.forEach((id, i) => {
    assert.notEqual(itemOf(id), olds[i], 'varlik yerinde degistirilmez, yenisi konur');
    assert.ok(itemOf(id).updatedAt >= olds[i].updatedAt);
    assert.equal(itemOf(id).title, olds[i].title);
    assert.ok(res.changed.items.has(id));
  });
  assert.equal(res.log.action, 'items:move');
  assert.equal(res.log.title, '5 öğe');
  assert.equal(res.log.titleEn, '5 items');
});

test('items:move: dunya sarmasi (merkez 179 + 5 -> -176); tarih cizgisini kesen cizgi bolunmez', () => {
  const sc = scene();
  const { act, mk, itemOf, open } = sc;
  const a = mk({ geometry: pt(179, 10) });
  const b = act('item:create', { item: { type: 'line', layerId: open.id, geometry: { type: 'LineString', coordinates: [[178, 0], [182, 0]] } } }).data.item;
  act('items:move', { ids: [a.id], dLng: 5, dLat: 0 });
  assert.deepEqual(itemOf(a.id).geometry.coordinates, [-176, 10]);
  act('items:move', { ids: [b.id], dLng: 2, dLat: 0 });
  assert.deepEqual(itemOf(b.id).geometry.coordinates, [[-180, 0], [-176, 0]], 'iki uc birlikte kayar, aradaki fark 4 derece kalir');
});

test('items:move: gecersiz fark, sinir disi, olmayan kimlik, kilitli katman, 501 kimlik: butunuyle ret, oturum ayni', () => {
  const sc = scene();
  const { act, mk } = sc;
  const a = mk({ title: 'A', geometry: pt(1, 80) });
  const b = mk({ title: 'B', geometry: pt(2, 0) });
  for (const [dLng, dLat] of [[0, 0]]) rejects(sc, 'items:move', { ids: [a.id], dLng, dLat }, /sıfır/);
  for (const [dLng, dLat] of [[NaN, 1], ['1', 1], [1, null], [361, 0], [0, 181], [Infinity, 0]]) {
    rejects(sc, 'items:move', { ids: [a.id], dLng, dLat }, /geçersiz/);
  }
  rejects(sc, 'items:move', { ids: [a.id, b.id], dLng: 0, dLat: 15 }, /kuzey ya da güney/);
  rejects(sc, 'items:move', { ids: [b.id, 'i_yokyokyok12'], dLng: 1, dLat: 0 }, /bulunamadı/);
  rejects(sc, 'items:move', { ids: [], dLng: 1, dLat: 0 }, /boş/);
  rejects(sc, 'items:move', { ids: 'x', dLng: 1, dLat: 0 }, /boş/);
  rejects(sc, 'items:move', { ids: [b.id, 5], dLng: 1, dLat: 0 }, /geçersiz/);
  const many = Array.from({ length: MULTI_MAX + 1 }, (_, i) => `i_${String(i).padStart(12, '0')}`);
  rejects(sc, 'items:move', { ids: many, dLng: 1, dLat: 0 }, /500/);
  const locked = act('layer:create', { layer: { name: 'Kilit', visibility: { mode: 'public' } } }).data.layer;
  const c = sc.act('item:create', { item: { type: 'marker', layerId: locked.id, title: 'Kilitli öğe', geometry: pt(3, 3) } }).data.item;
  act('layer:update', { id: locked.id, patch: { locked: true } });
  rejects(sc, 'items:move', { ids: [b.id, c.id], dLng: 1, dLat: 0 }, /"Kilitli öğe" kilitli katmanda/);
  // tekrarli kimlik tek sayilir
  const { data } = act('items:move', { ids: [b.id, b.id], dLng: 1, dLat: 0 });
  assert.equal(data.count, 1);
  assert.deepEqual(sc.itemOf(b.id).geometry.coordinates, [3, 0]);
});

test('items:move ve items:delete: delege ve gozlemci genel admin hatasi alir; gunluge yazilmaz', () => {
  const sc = scene();
  const a = sc.mk();
  for (const by of [sc.d, sc.o]) {
    const err = rejects(sc, 'items:move', { ids: [a.id], dLng: 1, dLat: 1 }, /yalnız Kriz Masası/, by);
    assert.ok(!String(err.message).includes(a.id));
    rejects(sc, 'items:delete', { ids: [a.id] }, /yalnız Kriz Masası/, by);
  }
});

// ---------------------------------------------------------------- items:delete

test('items:delete: atomik (bir kimlik yoksa hicbiri silinmez); hepsi tek suzmeyle; kilitli katman reddedilir', () => {
  const sc = scene();
  const { act, mk, itemOf } = sc;
  const a = mk({ title: 'A' });
  const b = mk({ title: 'B' });
  const c = mk({ title: 'C' });
  rejects(sc, 'items:delete', { ids: [a.id, 'i_yokyokyok12'] }, /bulunamadı/);
  assert.ok(itemOf(a.id));
  const { res, data } = act('items:delete', { ids: [a.id, c.id, a.id] });
  assert.equal(data.count, 2);
  assert.equal(itemOf(a.id), null);
  assert.equal(itemOf(c.id), null);
  assert.ok(itemOf(b.id));
  assert.ok(res.changed.items.has(a.id) && res.changed.items.has(c.id));
  assert.equal(res.log.title, '2 öğe');
  const locked = act('layer:create', { layer: { name: 'Kilit' } }).data.layer;
  const k = act('item:create', { item: { type: 'marker', layerId: locked.id, title: 'K', geometry: pt() } }).data.item;
  act('layer:update', { id: locked.id, patch: { locked: true } });
  rejects(sc, 'items:delete', { ids: [b.id, k.id] }, /kilitli katmanda/);
});

// ---------------------------------------------------------------- geri al

test('geri al siniflari: items:move ve items:delete undo', () => {
  assert.equal(historyClass('items:move'), 'undo');
  assert.equal(historyClass('items:delete'), 'undo');
});

test('items:move tek adim: geri al geometriyi ve nesneyi birebir geri koyar, ileri al yeniden tasir', () => {
  const sc = scene();
  const { act, hist, mk, itemOf, info } = sc;
  const a = mk({ title: 'A' });
  const b = mk({ title: 'B', geometry: pt(36, 34) });
  const oa = itemOf(a.id);
  const ob = itemOf(b.id);
  const n0 = info().undo;
  act('items:move', { ids: [a.id, b.id], dLng: 1, dLat: 1 });
  assert.equal(info().undo, n0 + 1);
  assert.equal(info().undoStep.action, 'items:move');
  hist('undo');
  assert.equal(itemOf(a.id), oa);
  assert.equal(itemOf(b.id), ob);
  hist('redo');
  assert.deepEqual(itemOf(b.id).geometry.coordinates, [37, 35]);
});

test('items:move atomik: arada baska sekme bir ogeyi oynatirsa adimin hicbiri uygulanmaz', () => {
  const sc = scene();
  const { act, hist, mk, itemOf } = sc;
  const a = mk({ title: 'A' });
  const b = mk({ title: 'B' });
  act('items:move', { ids: [a.id, b.id], dLng: 1, dLat: 0 });
  const movedA = itemOf(a.id).geometry.coordinates;
  act('items:move', { ids: [b.id], dLng: 1, dLat: 0 }, { by: sc.admin2, tab: TAB2 });
  const u = hist('undo');
  assert.deepEqual(itemOf(a.id).geometry.coordinates, movedA, 'a da yerinde kalir (atomik)');
  assert.equal(u.data.history.applied, 0);
  assert.ok(u.data.history.skippedCount >= 1);
});

test('Kaydir birlesmesi: nudge ile 1,5 sn icinde iki tasima tek adim (300 ogede de); nudgesiz ve farkli kume iki adim', () => {
  const sc = scene({ maxSteps: 1000 });
  const { act, hist, mk, itemOf, info, tick } = sc;
  const ids = [];
  for (let i = 0; i < 300; i++) ids.push(mk({ geometry: pt(10 + (i % 50) * 0.01, 10 + Math.floor(i / 50) * 0.01) }).id);
  const first = itemOf(ids[0]);
  const n0 = info().undo;
  let at = tick();
  act('items:move', { ids, dLng: 0.1, dLat: 0, nudge: true }, { at });
  at += 500;
  act('items:move', { ids: [...ids].reverse(), dLng: 0.1, dLat: 0, nudge: true }, { at });
  at += 500;
  act('items:move', { ids, dLng: 0, dLat: 0.1, nudge: true }, { at });
  assert.equal(info().undo, n0 + 1, '300 ogede uc Kaydir tek adim');
  hist('undo');
  assert.equal(itemOf(ids[0]), first, 'tek Ctrl+Z uc basisi birden geri alir');
  // nudge yok: iki adim
  const n1 = info().undo;
  at = tick();
  act('items:move', { ids: ids.slice(0, 3), dLng: 1, dLat: 0 }, { at });
  act('items:move', { ids: ids.slice(0, 3), dLng: 1, dLat: 0 }, { at: at + 200 });
  assert.equal(info().undo, n1 + 2);
  // farkli kume: iki adim
  at = tick();
  act('items:move', { ids: ids.slice(0, 3), dLng: 1, dLat: 0, nudge: true }, { at });
  act('items:move', { ids: ids.slice(0, 4), dLng: 1, dLat: 0, nudge: true }, { at: at + 200 });
  assert.equal(info().undo, n1 + 4);
  // 1,5 sn'den uzun ara: iki adim
  at = tick();
  act('items:move', { ids: ids.slice(0, 3), dLng: 1, dLat: 0, nudge: true }, { at });
  act('items:move', { ids: ids.slice(0, 3), dLng: 1, dLat: 0, nudge: true }, { at: at + 1600 });
  assert.equal(info().undo, n1 + 6);
});

test('items:delete geri al: hepsi doner; arada katmani silinen oge atlanir, otekiler yine doner (atomik degil)', () => {
  const sc = scene();
  const { act, hist, mk, itemOf } = sc;
  const a = mk({ title: 'A' });
  const b = mk({ title: 'B' });
  const oa = itemOf(a.id);
  act('items:delete', { ids: [a.id, b.id] });
  hist('undo');
  assert.equal(itemOf(a.id), oa);
  assert.ok(itemOf(b.id));
  hist('redo');
  assert.equal(itemOf(a.id), null);
  // ikinci senaryo: biri baska katmanda, o katman silinir
  const other = act('layer:create', { layer: { name: 'Geçici' } }).data.layer;
  const c = mk({ title: 'C' });
  const e = act('item:create', { item: { type: 'marker', layerId: other.id, title: 'E', geometry: pt() } }).data.item;
  act('items:delete', { ids: [c.id, e.id] });
  act('layer:delete', { id: other.id }, { by: sc.admin2, tab: TAB2 });
  hist('undo');
  assert.ok(itemOf(c.id), 'katmani duran oge geri gelir');
  assert.equal(itemOf(e.id), null, 'katmani silinen oge atlanir');
});

test('buyuk silme: adim tavanini asan items:delete siraya girmez, yanit tooBig', () => {
  const sc = scene({ stepMaxBytes: 4000 });
  const { act, mk } = sc;
  const ids = [];
  for (let i = 0; i < 30; i++) ids.push(mk({ title: `Öğe ${i}`, description: 'x'.repeat(200) }).id);
  const { recorded } = act('items:delete', { ids });
  assert.equal(recorded.tooBig, true);
});

// ---------------------------------------------------------------- items:bulkUpdate keepVisibility (K-1)

test('keepVisibility: tasimadan onceki etkin gorunurluk acik deger olarak yazilir; bayraksiz eski davranis', () => {
  const sc = scene();
  const { act, itemOf, open, hidden } = sc;
  const g1 = act('item:create', { item: { type: 'marker', layerId: hidden.id, title: 'G1', geometry: pt() } }).data.item;
  const g2 = act('item:create', { item: { type: 'marker', layerId: hidden.id, title: 'G2', geometry: pt(), visibility: { mode: 'custom', allowedProfiles: [sc.d.id] } } }).data.item;
  const g3 = act('item:create', { item: { type: 'marker', layerId: hidden.id, title: 'G3', geometry: pt() } }).data.item;
  act('items:bulkUpdate', { ids: [g1.id, g2.id], patch: { layerId: open.id }, keepVisibility: true });
  assert.equal(itemOf(g1.id).layerId, open.id);
  assert.equal(itemOf(g1.id).visibility.mode, 'admin', 'inherit iken katmanin o anki gorunurlugu kopyalanir');
  assert.equal(itemOf(g2.id).visibility.mode, 'custom');
  assert.deepEqual(itemOf(g2.id).visibility.allowedProfiles, [sc.d.id]);
  const lay = (it) => sc.s.layers.find((l) => l.id === it.layerId);
  assert.equal(effectiveVisibility(itemOf(g1.id), lay(itemOf(g1.id))).mode, 'admin');
  // bayraksiz: inherit (bugunku davranis)
  act('items:bulkUpdate', { ids: [g3.id], patch: { layerId: open.id } });
  assert.equal(itemOf(g3.id).visibility.mode, 'inherit');
  // bayrak true degilse yok sayilir
  const g4 = act('item:create', { item: { type: 'marker', layerId: hidden.id, title: 'G4', geometry: pt() } }).data.item;
  act('items:bulkUpdate', { ids: [g4.id], patch: { layerId: open.id }, keepVisibility: 'evet' });
  assert.equal(itemOf(g4.id).visibility.mode, 'inherit');
  // ayni istekte gorunurluk gonderilirse o gecerli
  const g5 = act('item:create', { item: { type: 'marker', layerId: hidden.id, title: 'G5', geometry: pt() } }).data.item;
  act('items:bulkUpdate', { ids: [g5.id], patch: { layerId: open.id, visibility: { mode: 'public' } }, keepVisibility: true });
  assert.equal(itemOf(g5.id).visibility.mode, 'public');
  // katman degismeyen oge: gorunurluk dokunulmaz
  const g6 = mk2(sc, open.id);
  act('items:bulkUpdate', { ids: [g6.id], patch: { layerId: open.id }, keepVisibility: true });
  assert.equal(itemOf(g6.id).visibility.mode, 'inherit');
});

function mk2(sc, layerId) {
  return sc.act('item:create', { item: { type: 'marker', layerId, title: 'Aynı katman', geometry: pt() } }).data.item;
}
