// Nomos: kurgusal Model BM kriz haritasi. SPEC-v16 3.3 (kol A3): items:createMany (coklu Cogalt ve tek adimli
// yapistirma). Zararsiz masa oyunu kodu; "oge" haritadaki isaret ve cizimdir.
// applyOp duzeyi (gercek server/ops.js) ve realtime.js op akisinin aynisi (captureHistory + history.record).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOp, newSessionData, makeProfile, SESSION_MAX_ITEMS } from '../../server/ops.js';
import { captureState } from '../../server/realtime.js';
import { createHistory, captureHistory, historyClass } from '../../server/undo.js';
import { CREATE_MANY_MAX } from '../../shared/move.js';

const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const pt = (lng = 35.5, lat = 33.9) => ({ type: 'Point', coordinates: [lng, lat] });
const TAB = 'sekmeAnahtari_0000171';
const TAB2 = 'sekmeAnahtari_0000172';

function scene() {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const admin2 = makeProfile({ username: 'masa2', displayName: 'İkinci Masa', role: 'admin', passHash: FAKE_HASH });
  const d = makeProfile({ username: 'delege', displayName: 'Delege', role: 'delegate', passHash: FAKE_HASH, canEdit: true });
  const o = makeProfile({ username: 'izleyici', displayName: 'İzleyici', role: 'observer', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Çoğalt', admin });
  s.profiles.push(admin2, d, o);
  const history = createHistory();
  let clock = 2_000_000;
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
  const itemOf = (id) => s.items.find((x) => x.id === id) || null;
  return { s, admin, admin2, d, o, history, act, hist, open, hidden, itemOf, tick };
}

function rejects(sc, payload, re, by) {
  const before = JSON.stringify(sc.s);
  let err = null;
  try { applyOp(sc.s, by || sc.admin, { kind: 'items:createMany', ...payload }); } catch (e) { err = e; }
  assert.ok(err, 'items:createMany reddedilmeliydi');
  if (re) assert.match(`${err.message} / ${err.messageEn || ''}`, re);
  assert.ok(err.messageEn, 'Ingilizce hata metni var');
  assert.equal(JSON.stringify(sc.s), before, 'reddedilen istek oturumu degistirmedi');
  return err;
}

const strip = (it) => {
  const { id, createdAt, updatedAt, ...rest } = it;
  return rest;
};

test('items:createMany: uc oge eklenir, kimlikler istek sirasiyla doner; tek gunluk satiri "3 öğe"', () => {
  const sc = scene();
  const logBefore = sc.s.log.length;
  const items = [
    { type: 'marker', layerId: sc.open.id, title: 'Bir', geometry: pt(1, 1) },
    { type: 'line', layerId: sc.open.id, title: 'İki', geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] } },
    { type: 'circle', layerId: sc.open.id, title: 'Üç', radiusKm: 12, geometry: pt(3, 3) },
  ];
  const { res, data } = sc.act('items:createMany', { items });
  assert.equal(data.ids.length, 3);
  assert.deepEqual(data.ids.map((id) => sc.itemOf(id).title), ['Bir', 'İki', 'Üç']);
  assert.equal(new Set(data.ids).size, 3);
  assert.equal(sc.s.log.length, logBefore + 1, 'tek gunluk satiri');
  const entry = sc.s.log[sc.s.log.length - 1];
  assert.equal(entry.action, 'items:createMany');
  assert.equal(entry.title, '3 öğe');
  assert.equal(entry.titleEn, '3 items');
  assert.deepEqual([...res.changed.items].sort(), [...data.ids].sort());
});

test('items:createMany: her oge item:create ile ayni temizlikten gecer (normalize, createdBy, editors suzgeci, gorunurluk)', () => {
  const sc = scene();
  const input = [
    { type: 'marker', layerId: sc.hidden.id, title: 'Gizli kopya', visibility: { mode: 'admin' }, editors: [sc.d.id, 'yok_profil'], geometry: pt(5, 5), id: 'i_uydurma', createdBy: 'baskasi' },
    { type: 'polygon', layerId: sc.open.id, title: 'x'.repeat(5000), geometry: { type: 'Polygon', coordinates: [[[0, 0], [2, 0], [2, 2], [0, 0]]] } },
  ];
  const many = sc.act('items:createMany', { items: input }).data.ids.map(sc.itemOf);
  const single = input.map((item) => sc.itemOf(sc.act('item:create', { item }).data.item.id));
  assert.deepEqual(many.map(strip), single.map(strip), 'tekli item:create ile birebir ayni sonuc');
  assert.equal(many[0].visibility.mode, 'admin', 'gizli kopyanin gorunurlugu korunur');
  assert.equal(many[0].createdBy, sc.admin.id);
  assert.deepEqual(many[0].editors, [sc.d.id]);
  assert.notEqual(single[0].id, many[0].id, 'kimlik benzersiz (item:create kurali: dolu kimlik yenilenir)');
});

test('items:createMany: ortadaki oge gecersizse hicbiri eklenmez, oturum ve rev ayni; hata iki dilli', () => {
  const sc = scene();
  rejects(sc, { items: [
    { type: 'marker', layerId: sc.open.id, geometry: pt() },
    { type: 'uzaygemisi', layerId: sc.open.id, geometry: pt() },
    { type: 'marker', layerId: sc.open.id, geometry: pt() },
  ] }, /Bilinmeyen öğe tipi/);
  rejects(sc, { items: [
    { type: 'marker', layerId: sc.open.id, geometry: pt() },
    { type: 'marker', layerId: sc.open.id, title: 42, geometry: pt() },
  ] });
  rejects(sc, { items: [{ type: 'marker', layerId: sc.open.id, geometry: pt() }, 'oge degil'] });
});

test('items:createMany: bos, dizi olmayan ve 500 ustu liste reddedilir', () => {
  const sc = scene();
  rejects(sc, { items: [] }, /boş|empty/i);
  rejects(sc, { items: 'x' }, /boş|empty|geçersiz|invalid/i);
  rejects(sc, {}, /boş|empty|geçersiz|invalid/i);
  const many = Array.from({ length: CREATE_MANY_MAX + 1 }, (_, i) => ({ type: 'marker', layerId: sc.open.id, geometry: pt(i / 10, 1) }));
  rejects(sc, { items: many }, new RegExp(`${CREATE_MANY_MAX}`));
  const ok = sc.act('items:createMany', { items: many.slice(0, CREATE_MANY_MAX) }).data.ids;
  assert.equal(ok.length, CREATE_MANY_MAX);
});

test('items:createMany: 4 MB sinirini sunucu da sinar (v49 H-2)', () => {
  const sc = scene();
  const big = { type: 'marker', layerId: sc.open.id, geometry: pt(), description: 'ş'.repeat(1_200_000) };
  rejects(sc, { items: [big, big] }, /4 MB/);
});

test('items:createMany: oturum oge tavani toplamda denetlenir (tavan asilirsa hicbiri eklenmez)', () => {
  const sc = scene();
  const filler = { type: 'marker', layerId: sc.open.id, geometry: pt(), status: 'active', title: '', titleEn: '' };
  for (let i = sc.s.items.length; i < SESSION_MAX_ITEMS - 2; i++) sc.s.items.push({ ...filler, id: `i_dolgu${i}` });
  const three = [1, 2, 3].map((n) => ({ type: 'marker', layerId: sc.open.id, geometry: pt(n, n) }));
  rejects(sc, { items: three }, new RegExp(`${SESSION_MAX_ITEMS}`));
  assert.equal(sc.act('items:createMany', { items: three.slice(0, 2) }).data.ids.length, 2);
});

test('items:createMany: delege ve gozlemci genel admin hatasi alir; gunluge yazilmaz', () => {
  const sc = scene();
  const items = [{ type: 'marker', layerId: sc.open.id, geometry: pt() }, { type: 'marker', layerId: sc.open.id, geometry: pt() }];
  rejects(sc, { items }, /yalnız Kriz Masası/, sc.d);
  rejects(sc, { items }, /yalnız Kriz Masası/, sc.o);
});

test('geri al: items:createMany undo sinifi, tek adim; geri al hepsini kaldirir, ileri al geri koyar', () => {
  assert.equal(historyClass('items:createMany'), 'undo');
  const sc = scene();
  const items = [1, 2, 3].map((n) => ({ type: 'marker', layerId: sc.open.id, title: `K${n}`, geometry: pt(n, n) }));
  const n0 = sc.s.items.length;
  const steps0 = sc.history.info(sc.s, sc.admin, TAB).undo;
  const { data, recorded } = sc.act('items:createMany', { items });
  assert.ok(recorded && !recorded.tooBig);
  assert.equal(sc.history.info(sc.s, sc.admin, TAB).undo, steps0 + 1, 'tek adim');
  sc.hist('undo');
  assert.equal(sc.s.items.length, n0);
  data.ids.forEach((id) => assert.equal(sc.itemOf(id), null));
  sc.hist('redo');
  assert.deepEqual(data.ids.map((id) => sc.itemOf(id) && sc.itemOf(id).title), ['K1', 'K2', 'K3']);
});

test('geri al atomik degil: arada silinen kopya atlanir, otekiler yine kalkar; baskasinin degistirdigi kopya korunur', () => {
  const sc = scene();
  const items = [1, 2, 3].map((n) => ({ type: 'marker', layerId: sc.open.id, title: `K${n}`, geometry: pt(n, n) }));
  const ids = sc.act('items:createMany', { items }).data.ids;
  sc.act('item:delete', { id: ids[0] }, { by: sc.admin2, tab: TAB2 });
  sc.act('item:update', { id: ids[1], patch: { title: 'Başkası değiştirdi' } }, { by: sc.admin2, tab: TAB2 });
  sc.hist('undo');
  assert.equal(sc.itemOf(ids[0]), null);
  assert.equal(sc.itemOf(ids[1]) && sc.itemOf(ids[1]).title, 'Başkası değiştirdi', 'baskasinin duzenledigi kopya korunur');
  assert.equal(sc.itemOf(ids[2]), null, 'dokunulmayan kopya kalkar');
});
