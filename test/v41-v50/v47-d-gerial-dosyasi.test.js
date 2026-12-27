// Nomos: kurgusal Model BM kriz haritasi (zararsiz masa oyunu). SPEC-v47 D5: cok birlikli geri al adimi dosyada yalniz degisen alanlarla durur.
// Butun rakamlar kurgudur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { captureState } from '../../server/realtime.js';
import { captureHistory, createHistory } from '../../server/undo.js';
import { stableJson } from '../../server/ops-helpers.js';
import { applyOp, newSessionData, makeProfile } from '../../server/ops.js';

const HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const J = (x) => JSON.parse(JSON.stringify(x));
const [TA, TB] = ['sekme_aaaaaaaaaaaaaaaa', 'sekme_bbbbbbbbbbbbbbbb'];

function army(n) {
  const admin = makeProfile({ username: 'masa', displayName: 'Masa', role: 'admin', passHash: HASH });
  const w = { s: newSessionData({ name: 'K', admin }), h: createHistory(), now: 1e6 };
  w.act = (kind, p = {}, tab = '') => {
    const me = w.s.profiles[0];
    const op = { kind, ...p };
    w.now += 5000;
    const before = captureHistory(w.s, captureState(w.s));
    const res = applyOp(w.s, me, op, kind.startsWith('history:') ? { history: { run: (dir, x) => w.h.forTab(w.s, me, tab).run(dir, x, w.now) } } : {});
    if (tab && !kind.startsWith('history:')) w.h.record(w.s, { profile: me, tab, op, res, before, now: w.now });
    return res.data;
  };
  w.file = () => w.h.dump(w.s).text;
  // sunucu kapanip acilir: oturum ve gecmis dosyadan
  w.restart = (edit = (t) => t, log = (m) => assert.fail(m)) => { const text = edit(w.file()); w.s = J(w.s); w.h = createHistory({ load: () => JSON.parse(text), log }); };
  const layerId = w.act('layer:create', { layer: { name: 'L' } }).layer.id;
  const typeId = w.act('unitType:create', { unitType: { name: 'P', category: 'infantry' } }).unitType.id;
  w.act('session:update', { patch: { settings: { gameDate: '2026-01-01' } } });
  w.act('session:balance', { patch: { siegeDrain: 1 } });
  const one = w.act('item:create', { item: { type: 'marker', layerId, geometry: { type: 'Point', coordinates: [1, 1] }, title: 'B', description: 'Kuzey cephesinin yedek birliği', forces: [{ typeId, count: 10 }, { typeId, count: 500 }] } }).item;
  w.s.items = Array.from({ length: n }, (_, i) => ({ ...J(one), id: `i_${String(i).padStart(12, '0')}`, title: `Birlik ${i}`, updatedAt: 1797669000107 + i * 37, geometry: { type: 'Point', coordinates: [(i % 90) + 0.1234, (i % 45) + 0.4321] },
    cutOff: true, siege: { days: 1, through: '2026-01-01' } }));
  return w;
}
const map = (s) => stableJson(s.items);

test('2.000 birlikli tarih adimi 300 KB altinda; yeniden acilista geri alinca ve yineleyince harita birebir', () => {
  const w = army(2000);
  const was = map(w.s);
  w.act('session:update', { patch: { settings: { gameDate: '2026-02-01' } } }, TA);
  const after = map(w.s);
  assert.notEqual(after, was);
  assert.ok(Buffer.byteLength(w.file()) < 100 * 1024, `${Buffer.byteLength(w.file())} bayt`); // 64 KB'i asan adim ayrica sikisir
  w.act('item:update', { id: w.s.items[0].id, patch: { title: 'Birlik 0' } }, TB); // dosya yeniden yazilsin
  w.restart();
  const u = w.act('history:undo', {}, TA).history;
  assert.deepEqual([u.skippedCount, map(w.s) === was], [0, true]);
  w.act('history:redo', {}, TA);
  assert.equal(map(w.s), after);
});

test('toplu durum: dosyadan donen adim yalniz durumu geri alir; arada durumu degisen birlik atlanir ve adiyla soylenir, baska alani ya da sirasi degisen doner', () => {
  const w = army(60);
  const ids = w.s.items.map((x) => x.id);
  w.act('items:bulkUpdate', { ids, patch: { status: 'destroyed' } }, TA);
  const doc = JSON.parse(w.file()).queues[0].undo[0];
  assert.equal(doc.ents.length, 1, 'ayni alanlari degisen birlikler tek tabloda');
  assert.ok(!JSON.stringify(doc).includes('yedek'), 'degismeyen metin dosyada yok');
  w.restart();
  w.act('item:update', { id: ids[3], patch: { title: 'Yeni ad', status: 'planned' } });
  w.s.items = w.s.items.map((it, i) => (i === 5 ? { ...it, listOrder: 4 } : it)); // oteki masanin panel sirasi
  w.s.items = w.s.items.filter((it) => it.id !== ids[7]);
  w.act('item:update', { id: ids[9], patch: { description: 'Oteki masanın notu' } }); // adimin dokunmadigi alan: engel degil (v49), bellekteki adimla ayni kural
  const h = w.act('history:undo', {}, TA).history;
  assert.equal(h.applied, 58);
  assert.deepEqual(h.skipped.map((x) => [x.name, x.why]).sort(), [['Birlik 3', 'changed'], ['Birlik 7', 'changed']]);
  const at = (id) => w.s.items.find((x) => x.id === id);
  assert.deepEqual([at(ids[5]).status, at(ids[5]).listOrder], ['active', 4]);
  assert.deepEqual([at(ids[3]).title, at(ids[3]).status], ['Yeni ad', 'planned']);
  assert.deepEqual([at(ids[9]).description, at(ids[9]).status], ['Oteki masanın notu', 'active']);
});

test('alanlari farkli birlikler ayri tabloda durur; yuklenince adimdaki sira ve olmayan alan korunur', () => {
  const w = army(60);
  w.s.items = w.s.items.map((it, i) => { if (i % 2) return it; const { status: _s, ...x } = it; return x; }); // eski kayit: alan yok
  const was = map(w.s);
  const ids = w.s.items.map((x) => x.id);
  w.act('items:bulkUpdate', { ids, patch: { status: 'destroyed' } }, TA);
  const order = w.h.steps(w.s)[0].ents.map((e) => e.id);
  assert.equal(JSON.parse(w.file()).queues[0].undo[0].ents.length, 2);
  w.restart();
  assert.deepEqual(w.h.steps(w.s)[0].ents.map((e) => e.id), order);
  w.act('history:undo', {}, TA);
  assert.equal(map(w.s), was);
});

test('eski bicimli dosya okunur; bozuk tablo gecmisi bos acar, komite etkilenmez', () => {
  const w = army(60);
  const was = map(w.s);
  w.act('items:move', { ids: w.s.items.map((x) => x.id), dLng: 0.5, dLat: 0 }, TA);
  const [step] = w.h.steps(w.s);
  const ents = step.ents.map((e) => ({ coll: e.coll, id: e.id, before: e.before, after: e.after, seeB: e.seeB, seeA: e.seeA }));
  w.restart((t) => { const d = JSON.parse(t); Object.assign(d.queues[0].undo[0], { ents, sees: undefined }); return JSON.stringify(d); });
  w.act('history:undo', {}, TA);
  assert.equal(map(w.s), was);

  const b = army(60);
  b.act('items:move', { ids: b.s.items.map((x) => x.id), dLng: 0.5, dLat: 0 }, TA);
  const lines = [];
  b.restart((t) => { const d = JSON.parse(t); d.queues[0].undo[0].ents[0].rest.pop(); return JSON.stringify(d); }, (m) => lines.push(m));
  assert.equal(b.h.info(b.s, b.s.profiles[0], TA).undo, 0);
  assert.match(lines[0], /undo history could not be read/);
});
