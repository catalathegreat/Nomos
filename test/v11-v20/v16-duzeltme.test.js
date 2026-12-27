// Nomos: kurgusal Model BM kriz haritasi ve masa oyunu; zararsiz test kodu. SPEC-v16 bagimsiz inceleme
// duzeltmeleri (docs/denetim/paket3a-2026-11-15/v16-duzeltme.md). Burada sinananlar:
// - R1-1: istemcinin silme onayi sunucunun geri al adim olcusuyle ayni sayiyi bulur (shared/move.js deleteStepBytes)
// - R2-1: sunumdan cikan Kriz Masasi soketi, istemci presence:select'i present:state'ten once yollasa da anlik goruntu alir
// - R1-3: bayat ifUpdatedAt'li yayin icin tur dosyasi on adimda yazilmaz (preparedRoundRequest null)
// - R4-3, R4-4, R2-3, R3-1: birlikte surukleme durum makinesi (sahte harita, gercek store.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { store, fresh, harness, fakeDoc } from '../yardimcilar/v16-surukle-ortak.js';
import { applyOp, newSessionData, makeProfile } from '../../server/ops.js';
import { captureState } from '../../server/realtime.js';
import { createHistory, captureHistory, HISTORY_STEP_BYTES } from '../../server/undo.js';
import { createPresence } from '../../server/presence.js';
import { createPresentRemote } from '../../server/present-remote.js';
import { createStaff, windowRate } from '../../server/staff.js';
import { preparedRoundRequest } from '../../server/prepared.js';
import { isAdmin } from '../../shared/visibility.js';
import { deleteStepBytes, UNDO_STEP_BYTES } from '../../shared/move.js';

const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const TAB = 'sekmeAnahtari_0000901';

// ---------------------------------------------------------------- R1-1

function deleteScene(limits) {
  const admin = makeProfile({ username: 'masa', role: 'admin', passHash: FAKE_HASH });
  const d = makeProfile({ username: 'delege', role: 'delegate', passHash: FAKE_HASH });
  const o = makeProfile({ username: 'izleyici', role: 'observer', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Silme ölçüsü', admin });
  s.profiles.push(d, o);
  const history = createHistory(limits);
  let clock = 1_000_000;
  const act = (kind, payload = {}) => {
    const before = captureHistory(s, captureState(s));
    const res = applyOp(s, admin, { kind, ...payload });
    clock += 5000;
    return { res, recorded: history.record(s, { profile: admin, tab: TAB, op: { kind, ...payload }, res, before, now: clock }) };
  };
  const layer = act('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).res.data.layer;
  return { s, act, layer, viewers: s.profiles.filter((p) => !isAdmin(p)).length };
}

test('R1-1: deleteStepBytes sunucunun items:delete adim olcusuyle bayti bayina ayni (tavanin bir alti siraya girmez)', () => {
  const sc0 = deleteScene();
  const mkItems = (sc) => {
    const ids = [];
    for (let i = 0; i < 12; i++) {
      ids.push(sc.act('item:create', { item: { type: 'marker', layerId: sc.layer.id, title: `Öğe ${i}`, description: 'açıklama '.repeat(40 + i), geometry: { type: 'Point', coordinates: [35 + i / 10, 33.5] } } }).res.data.item.id);
    }
    return ids;
  };
  const ids0 = mkItems(sc0);
  const items0 = ids0.map((id) => sc0.s.items.find((x) => x.id === id));
  // herkese acik ogede sunucu gorenleri tek tek saymaz ('*'); viewerCount ust sinirdir (gizli ogede taraf basina 40)
  const est = deleteStepBytes(items0, 0);
  assert.equal(deleteStepBytes(items0, sc0.viewers), est + 12 * sc0.viewers * 40);
  assert.equal(HISTORY_STEP_BYTES, UNDO_STEP_BYTES, 'tek sabit');
  // tavan tam tahmin: siraya girer; bir bayt eksik: tooBig
  const ok = deleteScene({ stepMaxBytes: est });
  const okIds = mkItems(ok);
  assert.equal(ok.act('items:delete', { ids: okIds }).recorded.tooBig, undefined);
  const big = deleteScene({ stepMaxBytes: est - 1 });
  const bigIds = mkItems(big);
  assert.equal(big.act('items:delete', { ids: bigIds }).recorded.tooBig, true);
});

test('R1-1: 4-6 MB ASCII secimde JSON 6 MB altinda ama sunucu olcusu 8 MB ustunde (onay "geri alinamaz" demeli)', () => {
  const sc = deleteScene();
  const ids = [];
  for (let i = 0; i < 250; i++) {
    ids.push(sc.act('item:create', { item: { type: 'marker', layerId: sc.layer.id, title: `N${i}`, description: 'x'.repeat(18000), geometry: { type: 'Point', coordinates: [35, 33] } } }).res.data.item.id);
  }
  const items = ids.map((id) => sc.s.items.find((x) => x.id === id));
  const json = Buffer.byteLength(JSON.stringify(items));
  assert.ok(json > 4 * 1024 * 1024 && json < 6 * 1024 * 1024, `JSON ${json}`);
  assert.ok(deleteStepBytes(items, sc.viewers) > UNDO_STEP_BYTES);
  assert.equal(sc.act('items:delete', { ids }).recorded.tooBig, true, 'sunucu siraya almaz');
});

// Son dogrulama, kalan risk 5: silinen ogeye bagli bulten olcuyu buyutur mu? Buyutmez: items:delete bultene dokunmaz
// (bag sarkar, SPEC-v15 6) ve bultenler geri al sirasinda degildir. Olcu baglari olan ogelerde de bayti bayina ayni.
test('silme olcusu: ogeye bagli bultenler adimi buyutmez; tahmin yine bayti bayina ayni', () => {
  const build = (limits) => {
    const sc = deleteScene(limits);
    const ids = [];
    for (let i = 0; i < 6; i++) {
      const id = sc.act('item:create', { item: { type: 'marker', layerId: sc.layer.id, title: `Bağlı ${i}`, description: 'not '.repeat(30), geometry: { type: 'Point', coordinates: [35 + i / 10, 33] } } }).res.data.item.id;
      ids.push(id);
      sc.act('bulletin:add', { text: `Gelişme ${i} `.repeat(20), visibility: { mode: 'public' }, itemId: id });
      sc.act('bulletin:add', { text: `Ek ${i}`, visibility: { mode: 'admin' }, itemId: id });
    }
    return { sc, ids };
  };
  const a = build();
  const est = deleteStepBytes(a.ids.map((id) => a.sc.s.items.find((x) => x.id === id)), 0);
  const ok = build({ stepMaxBytes: est });
  const done = ok.sc.act('items:delete', { ids: ok.ids });
  assert.equal(done.recorded.tooBig, undefined, 'tahmin kadar tavan yeter');
  assert.equal(ok.sc.s.bulletins.length, 12);
  assert.equal(ok.sc.s.bulletins.filter((b) => ok.ids.includes(b.itemId)).length, 12, 'baglar yerinde kaldi (sarkar)');
  assert.equal(done.res.changed.bulletins.size, 0, 'bulten degismedi');
  const big = build({ stepMaxBytes: est - 1 });
  assert.equal(big.sc.act('items:delete', { ids: big.ids }).recorded.tooBig, true);
});

// ---------------------------------------------------------------- R2-1

function staffWorld() {
  const session = { id: 's1', profiles: [{ id: 'p_x', role: 'admin' }, { id: 'p_y', role: 'admin' }], items: [] };
  for (let i = 0; i < 10; i++) session.items.push({ id: `item_${i}` });
  const set = new Set();
  let n = 0;
  const sock = (pid) => ({
    id: `sock${++n}`, connected: true, data: { sessionId: 's1', profileId: pid, kicked: false },
    handlers: new Map(), got: [],
    on(ev, fn) { this.handlers.set(ev, fn); },
    emit(ev, data) { this.got.push([ev, data]); },
    send(ev, payload, ack) { const fn = this.handlers.get(ev); if (fn) fn(payload, ack); },
  });
  const db = { get: (sid) => (sid === 's1' ? session : null) };
  const socketsOf = (sid) => (sid === 's1' ? set : new Set());
  const deps = { db, socketsOf, isAdmin, windowRate };
  const staff = createStaff({ db, socketsOf, isAdmin, log: () => {} });
  staff.register(createPresence(staff, deps));
  staff.register(createPresentRemote(staff, deps));
  const join = (s) => { staff.connection(s); set.add(s); staff.ready(s); return s; };
  return { sock, join };
}

test('R2-1: sunumdan cikan soket, presence:select bayrak inmeden gelse de, present:state { on: false } ile anlik goruntu alir', () => {
  const w = staffWorld();
  const x = w.join(w.sock('p_x'));
  const y = w.join(w.sock('p_y'));
  let reply = null;
  x.send('present:state', { on: true }, (r) => { reply = r; });
  assert.equal(reply.ok, true);
  y.send('presence:select', { ids: ['item_1', 'item_2'] });
  // istemci sirasi (inceleme r2): once bos secim (bayrak hala true), sonra sunum durumu
  x.got.length = 0;
  x.send('presence:select', { ids: [] });
  assert.equal(x.got.some(([ev]) => ev === 'presence:snapshot'), false, 'bayrak kalkmadan anlik goruntu yok');
  x.send('present:state', { on: false }, () => {});
  const snaps = x.got.filter(([ev]) => ev === 'presence:snapshot').map(([, d]) => d);
  assert.equal(snaps.length, 1, 'sunumdan donuste tek anlik goruntu');
  assert.deepEqual(snaps[0].entries.map((e) => e.ids), [['item_1', 'item_2']]);
  // sunuma girerken anlik goruntu gitmez; Y'ye presence:snapshot gitmez
  y.got.length = 0;
  x.got.length = 0;
  x.send('present:state', { on: true }, () => {});
  assert.equal(x.got.some(([ev]) => ev === 'presence:snapshot'), false);
  assert.equal(y.got.some(([ev]) => ev === 'presence:snapshot'), false);
});

// ---------------------------------------------------------------- R1-3

test('R1-3: preparedRoundRequest yalniz ifUpdatedAt paketle eslesince tur ister', () => {
  const s = { prepared: [{ id: 'pr_a', updatedAt: 500, saveRound: true, roundName: 'Tur' }, { id: 'pr_b', updatedAt: 7, saveRound: false }] };
  assert.deepEqual(preparedRoundRequest(s, { kind: 'prepared:publish', id: 'pr_a', ifUpdatedAt: 500 }), { name: 'Tur' });
  assert.equal(preparedRoundRequest(s, { kind: 'prepared:publish', id: 'pr_a', ifUpdatedAt: 499 }), null, 'bayat');
  assert.equal(preparedRoundRequest(s, { kind: 'prepared:publish', id: 'pr_a' }), null, 'ifUpdatedAt yok');
  assert.equal(preparedRoundRequest(s, { kind: 'prepared:publish', id: 'pr_b', ifUpdatedAt: 7 }), null, 'tur istenmemis');
  assert.equal(preparedRoundRequest(s, { kind: 'prepared:publish', id: 'yok', ifUpdatedAt: 7 }), null);
});

// ---------------------------------------------------------------- surukleme durum makinesi

function dragging(h) {
  const s = h.at(1, 1);
  h.down(h.nodes.get('i1'), s.x, s.y);
  h.move(s.x + 10, s.y - 10);
  assert.equal(h.api.state.active, true);
  return s;
}

test('R4-3: surukleme surerken sag tus iptal eder; sag tusun birakisi tasimaz, sag tik menusu yutulur, sol birakis tasimaz', async () => {
  fresh();
  store.selectMany(['i1', 'i2']);
  const h = harness();
  const s = dragging(h);
  const rd = h.down(h.container, s.x + 10, s.y - 10, { button: 2, buttons: 3 });
  assert.equal(rd.defaultPrevented, true);
  assert.equal(h.api.state.cancelled, true, 'sag tus suruklemeyi iptal etti');
  h.up(s.x + 10, s.y - 10, { button: 2, buttons: 1 });
  const cm = { target: h.container, defaultPrevented: false, stopped: false, preventDefault() { this.defaultPrevented = true; }, stopImmediatePropagation() { this.stopped = true; } };
  h.api.onContextMenu(cm);
  assert.equal(cm.defaultPrevented && cm.stopped, true, 'sag tik menusu acilmaz');
  h.up(s.x + 20, s.y - 20, { button: 0, buttons: 0 });
  await Promise.resolve();
  assert.deepEqual(h.moves, [], 'hicbir yerde items:move yok');
  assert.equal(h.click().stopped, true, 'birakis tiki yutulur');
  assert.equal(h.api.state, null);
});

// Son dogrulama Y-2: Windows'ta contextmenu sag tusun BIRAKISINDA gelir. Sol tus once birakilirsa basis silinmis olur;
// menu yine de acilmamali. Yutma tek seferliktir: sonraki olagan sag tik menuyu acar.
test('Y-2: sag tusla iptalden sonra once sol tus birakilirsa da sag tik menusu yutulur; sonraki sag tik serbest', async () => {
  fresh();
  store.selectMany(['i1', 'i2']);
  const h = harness();
  const s = dragging(h);
  h.down(h.container, s.x + 10, s.y - 10, { button: 2, buttons: 3 });
  assert.equal(h.api.state.cancelled, true);
  h.up(s.x + 20, s.y - 20, { button: 0, buttons: 2 }); // once sol tus
  assert.equal(h.api.state, null, 'basis silindi');
  const menu = () => ({ target: h.container, defaultPrevented: false, stopped: false, preventDefault() { this.defaultPrevented = true; }, stopImmediatePropagation() { this.stopped = true; } });
  const first = menu();
  h.api.onContextMenu(first); // sag tusun birakisi
  assert.equal(first.defaultPrevented && first.stopped, true, 'iptal edilen suruklemenin sag tik menusu acilmaz');
  const second = menu();
  h.api.onContextMenu(second);
  assert.equal(second.defaultPrevented || second.stopped, false, 'yutma tek seferlik');
  await Promise.resolve();
  assert.deepEqual(h.moves, []);
});

test('Y-2: menusu hic gelmeyen iptalden sonra yeni basis yutmayi sifirlar (bayat bayrak sonraki sag tiki yutmaz)', () => {
  fresh();
  store.selectMany(['i1', 'i2']);
  const h = harness();
  const s = dragging(h);
  h.down(h.container, s.x + 10, s.y - 10, { button: 2, buttons: 3 });
  h.up(s.x + 20, s.y - 20, { button: 0, buttons: 0 });
  // contextmenu gelmedi (sag tus pencere disinda birakildi); kullanici baska yerde olagan sag tik yapar
  h.down(h.container, 5, 5, { button: 2, buttons: 2 });
  const cm = { target: h.container, defaultPrevented: false, stopped: false, preventDefault() { this.defaultPrevented = true; }, stopImmediatePropagation() { this.stopped = true; } };
  h.api.onContextMenu(cm);
  assert.equal(cm.defaultPrevented || cm.stopped, false, 'olagan sag tik menusu acilir');
});

test('R4-4: iptal edilmis basisin birakisi pencere disinda kalinca sonraki basis kutu baslatir, sonraki tik yutulmaz', () => {
  fresh();
  store.selectMany(['i1', 'i2']);
  const h = harness();
  const s = dragging(h);
  h.api.cancel(); // pencere blur
  h.move(s.x + 30, s.y, { buttons: 0 }); // fare bu sayfaya tuslar birakilmis olarak donuyor
  assert.equal(h.api.state, null, 'basis temizlendi');
  h.tick(1000);
  const c = h.click();
  assert.equal(c.stopped, false, 'sonraki tik yutulmaz');
  // yeni Shift basisi kutu baslatir
  const b = h.at(10, -10);
  h.down(h.container, b.x, b.y, { shiftKey: true });
  assert.equal(h.api.state && h.api.state.kind, 'box');
});

test('R4-4: buttons hareketi gelmeden yeni basis gelirse iptal edilmis basis onu engellemez', () => {
  fresh();
  store.selectMany(['i1', 'i2']);
  const h = harness();
  dragging(h);
  h.api.cancel();
  const b = h.at(10, -10);
  h.down(h.container, b.x, b.y, { shiftKey: true });
  assert.equal(h.api.state && h.api.state.kind, 'box');
});

test('R2-3: surukleme surerken secimden oge duserse birakis bildirir (kalanlar tasindi / hic tasinmadi)', async () => {
  fresh();
  store.selectMany(['i1', 'i2', 'i3']);
  let h = harness();
  let s = dragging(h);
  store.applyPatch({ items: { remove: ['i3'] } });
  h.up(s.x + 10, s.y - 10);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(h.moves.length, 1);
  assert.deepEqual(h.moves[0].ids, ['i1', 'i2']);
  assert.match(h.toasts.at(-1).text, /1 öğe bu sırada başka bir sekmede silindi ya da kilitlendi; kalanlar taşındı/);
  // iki ogeden biri duserse secim tekliye iner: tasima yok, neden soylenir
  fresh();
  store.selectMany(['i1', 'i2']);
  h = harness();
  s = dragging(h);
  store.applyPatch({ items: { remove: ['i2'] } });
  h.up(s.x + 10, s.y - 10);
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(h.moves, []);
  assert.match(h.toasts.at(-1).text, /Taşıma yapılmadı/);
});

test('R3-1: surukleme ve Shift+tik basisi tarayici varsayilanini engeller ve odagi haritaya verir; yerel surukleme engellenir', () => {
  fresh();
  store.selectMany(['i1', 'i2']);
  const h = harness();
  const s = h.at(1, 1);
  fakeDoc.activeElement = null; // odak haritanin disinda (ornegin bir metin kutusunda)
  let d;
  try { d = h.down(h.nodes.get('i1'), s.x, s.y); } finally { delete fakeDoc.activeElement; }
  assert.equal(d.defaultPrevented, true, 'metin secimi / yerel surukleme baslamaz');
  assert.equal(h.focused, 1, 'varsayilan engellenince odak elle haritaya verilir');
  const ds = { target: h.nodes.get('i1'), defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
  h.api.onDragStart(ds);
  assert.equal(ds.defaultPrevented, true);
  h.up(s.x, s.y);
  // Shift+tik ogede: toggleMulti tiki kalir (kutu baslamaz) ama metin secimi uzamaz
  const sh = h.down(h.nodes.get('i3'), 30, -30, { shiftKey: true });
  assert.equal(h.api.state, null, 'kutu baslamadi');
  assert.equal(sh.defaultPrevented, true);
  // basis yokken yerel surukleme ve sag tik serbest
  const ds2 = { target: h.container, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
  h.api.onDragStart(ds2);
  assert.equal(ds2.defaultPrevented, false);
  const cm = { target: h.container, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopImmediatePropagation() {} };
  h.api.onContextMenu(cm);
  assert.equal(cm.defaultPrevented, false);
});
