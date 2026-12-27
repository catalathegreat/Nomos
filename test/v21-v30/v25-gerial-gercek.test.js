// SPEC-v25 9: geri al GERCEK islemlerle (kurgusal Model BM kriz haritasi; zararsiz egitim yazilimi). Sahne:
// test/v25-gerial-gercek-ortak.js; her geri al ve ileri alda 9.5 degismezi uzlastirmadan once denetlenir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HISTORY_DISK_BYTES } from '../../server/undo.js';
import { isCommand, linkProblems } from '../../shared/command.js';
import { deleteStepBytes } from '../../shared/move.js';
import { realScene as scene, snap, rng } from '../yardimcilar/v25-gerial-gercek-ortak.js';
import { checkLinks, ser, pt } from '../yardimcilar/v25-gerial-ortak.js';

test('9.1, 11.2: alti islem gercek kurallarla geri alinir ve ileri alinir; dosyadan yuklenince de; damgalar birebir', () => {
  const run = {
    'unit:split': (x, a) => x.split(a[2], 4),
    'unit:merge': (x, a) => x.merge([a[1], a[2]], a[1]),
    'command:create': (x, a) => x.act('command:create', { itemId: a[2], level: 'corps', title: 'Kolordu', members: [a[1]] }),
    'command:assign': (x, a, c) => x.act('command:assign', { ids: [a[1], a[2]], commandId: c }),
    'command:dissolve': (x, a, c) => x.act('command:dissolve', { id: c, children: 'free', removeItem: true }),
    'command:setFaction': (x, a, c) => x.setFaction(c, x.G),
  };
  for (const [kind, fn] of Object.entries(run)) {
    const x = scene();
    const a = [1, 2, 3].map((i) => x.unit({ title: `B${i}`, forces: [{ typeId: x.T, count: 1000 * i + 3 }, { typeId: x.Z, count: 10 * i }], repairs: [{ typeId: x.Z, count: 7, readyOn: '2026-05-01' }] }));
    const c = x.cmd({}, { members: [a[0]] });
    const was = snap(x.s);
    const total = x.total();
    fn(x, a, c);
    const now = snap(x.s);
    assert.notEqual(now, was, kind);
    for (let i = 0; i < 2; i++) {
      assert.deepEqual([x.undo().skippedCount, snap(x.s) === was, x.total()], [0, true, total], `${kind} geri ${i}`);
      if (i) x.reload();
      assert.deepEqual([x.redo().skippedCount, snap(x.s) === now, x.total()], [0, true, total], `${kind} ileri ${i}`);
    }
  }
});

test('9.2: command:assign gercekten ince kayit yazar (damga oynamaz); 500 baglama 200 KB altinda', () => {
  const x = scene();
  const ids = Array.from({ length: 500 }, (_, i) => x.unit({ title: `B${i}` }));
  const c = x.cmd();
  x.act('command:assign', { ids, commandId: c });
  const st = x.history.steps(x.s).at(-1);
  assert.deepEqual([st.ents.length, st.links.length, st.bytes < 200 * 1024], [0, 500, true]);
  assert.equal(x.undo().applied, 500);
});

test('9.2, 11.2: 2.000 bagli komutanligi gercek islemle sil ve geri al; istemci tahmini sunucuyla ayni; disk tavani icinde', () => {
  const x = scene();
  const c = x.cmd();
  const proto = x.it(x.unit());
  const kids = Array.from({ length: 2000 }, (_, i) => ({ ...proto, id: `i_kid${String(i).padStart(5, '0')}`, commandId: c }));
  x.s.items = [...x.s.items, ...kids];
  const est = deleteStepBytes([x.it(c)], 0, x.s.items);
  x.act('item:delete', { id: c });
  const st = x.history.steps(x.s).at(-1);
  assert.equal(st.bytes, est + st.ents[0].seeB.length * 40);
  assert.ok(kids.every((k) => x.link(k.id) === ''));
  assert.ok(x.history.dump(x.s).bytes < HISTORY_DISK_BYTES / 4);
  x.reload();
  const t0 = performance.now();
  assert.equal(x.undo().skippedCount, 0);
  const ms = performance.now() - t0;
  assert.ok(kids.every((k) => x.link(k.id) === c));
  assert.ok(ms < 1500, `${ms} ms`);
  x.act('command:dissolve', { id: c, children: 'parent', removeItem: true });
  assert.equal(x.undo().skippedCount, 0);
  assert.equal(kids.filter((k) => x.link(k.id) === c).length, 2000);
});

test('9.1, 9.8: iki masa; parcasi degisen bolme geri alinmaz ve siradan duser, sayi ayni kalir; onceki adim alinabilir', () => {
  const x = scene();
  const id = x.unit({ title: 'Ordu', forces: [{ typeId: x.T, count: 10000 }] });
  x.act('item:update', { id, patch: { status: 'damaged' } });
  const { ids } = x.split(id, 10);
  x.act('item:update', { id: ids[0], patch: { forces: [{ typeId: x.T, count: 900 }] } }, x.admin2);
  const total = x.total();
  const h = x.undo();
  assert.deepEqual([h.dropped, h.skipped.map((k) => [k.name, k.why])], [true, [['Ordu 1', 'changed']]]);
  assert.equal(x.total(), total);
  assert.equal(x.info().undoStep.action, 'item:update');
  // Masa 2 kendi yamasini geri alirsa Masa 1 de bolmeyi alabilir
  const y = scene();
  const b = y.unit({ title: 'Ordu', forces: [{ typeId: y.T, count: 10000 }] });
  const p = y.split(b, 10).ids;
  y.act('item:update', { id: p[0], patch: { forces: [{ typeId: y.T, count: 900 }] } }, y.admin2);
  y.undo(y.admin2);
  assert.equal(y.undo().skippedCount, 0);
  assert.deepEqual([y.total(), y.it(b).forces], [10000, [{ typeId: y.T, count: 10000 }]]);
});

test('9.4: gercek reveal; bagla + goster, geri al, girisi baska tarafa tasi, ileri al: giris gormez, agaci da bos', () => {
  const x = scene();
  const u = x.unit({ title: 'Gizli Birlik', forcesHidden: true });
  const c = x.cmd({ visibility: { mode: 'admin' } });
  x.act('command:assign', { ids: [u], commandId: c, reveal: { key: x.key([u, c]), strength: true } });
  let v = x.see(x.own);
  assert.deepEqual([v.items.map((i) => i.id).sort(), v.commands], [[u, c].sort(), [{ id: c, level: 'army', parent: null, units: [u] }]]);
  assert.equal(v.items.find((i) => i.id === u).forcesView[0].count, 1000);
  assert.equal(x.undo().skippedCount, 0);
  v = x.see(x.own);
  assert.deepEqual([v.items, v.commands], [[], undefined]);
  x.act('faction:update', { id: x.F, patch: { parties: null } }, x.admin2);
  x.act('faction:update', { id: x.G, patch: { parties: { profiles: [x.foe.id, x.own.id], groups: [] } } }, x.admin2);
  const r = x.redo();
  assert.ok(r.skipped.every((k) => k.why === 'widened') && r.skippedCount === 2, ser(r));
  v = x.see(x.own);
  assert.deepEqual([v.items, v.commands], [[], undefined], 'baska tarafa gecen giris hicbir sey gormez');
  assert.equal(ser(v).includes(u), false);
});

test('9.4: gosteren bolme; geri al gizler, taraflar degisince ileri al bolunmez olarak reddedilir', () => {
  const x = scene();
  const u = x.unit({ title: 'Gizli', forces: [{ typeId: x.T, count: 100 }] });
  x.split(u, 4, undefined, { reveal: { key: x.key([u]), strength: true } });
  assert.equal(x.see(x.own).items.length, 5);
  x.undo();
  assert.equal(x.see(x.own).items.length, 0);
  x.act('faction:update', { id: x.F, patch: { parties: null } }, x.admin2);
  const r = x.redo();
  assert.deepEqual([r.dropped, x.see(x.own).items.length, x.total()], [true, 0, 100]);
});

test('9.4: gosteren birlestirme ve kurma; geri al gizler, taraf degisince ileri al gostermez', () => {
  for (const kind of ['unit:merge', 'command:create']) {
    const x = scene();
    const u = [x.unit({ title: 'A' }), x.unit({ title: 'B' })];
    // gosterilecek kume: birlestirmede kalan ikon, kurmada ikon ve uye
    const ids = kind === 'unit:merge' ? [u[0]] : u;
    const reveal = () => ({ key: x.key(ids), strength: true });
    if (kind === 'unit:merge') x.merge(u, u[0], undefined, { reveal: reveal() });
    else x.act('command:create', { itemId: u[0], level: 'corps', members: [u[1]], reveal: reveal() });
    assert.equal(x.see(x.own).items.length, ids.length, kind);
    assert.equal(x.undo().skippedCount, 0, kind);
    assert.equal(x.see(x.own).items.length, 0, kind);
    x.act('faction:update', { id: x.F, patch: { parties: null } }, x.admin2);
    x.redo();
    assert.equal(x.see(x.own).items.length, 0, kind);
    assert.equal(x.total(), 2000, kind);
  }
});

test('9.4: ikondan kalan son bilinen konum isareti gosterince kalkar, geri alinca ikonla birlikte doner', () => {
  const x = scene();
  const u = x.unit({ title: 'İzlenen' });
  const c = x.cmd();
  x.act('intel:reveal', { itemId: u, factionId: x.F });
  x.act('intel:conceal', { itemId: u, factionId: x.F, lastSeen: true });
  assert.equal((x.s.lastSeen || []).length, 1);
  x.act('command:assign', { ids: [u], commandId: c, reveal: { key: x.key([u, c]), strength: true } });
  assert.equal((x.s.lastSeen || []).length, 0);
  assert.equal(x.undo().skippedCount, 0);
  assert.deepEqual([x.s.lastSeen.length, x.see(x.own).items.some((i) => i.id === u)], [1, false]);
  x.redo();
  assert.equal((x.s.lastSeen || []).length, 0);
});

test('9.5: A B\'ye, cozulur, Masa 2 B\'yi A\'ya baglar; Masa 1 geri al: changed (gercek islemlerle)', () => {
  const x = scene();
  const A = x.cmd({ title: 'A' });
  const B = x.cmd({ title: 'B' });
  x.act('command:assign', { ids: [A], commandId: B });
  x.act('command:assign', { ids: [A], commandId: null });
  x.act('command:assign', { ids: [B], commandId: A }, x.admin2);
  const h = x.undo();
  assert.deepEqual([h.dropped, h.skipped.map((k) => [k.name, k.why, k.link])], [true, [['A', 'changed', true]]]);
  assert.deepEqual([x.link(A), x.link(B)], ['', A]);
});

test('9.5: katman silme, taraf silme, coklu silme, komutanligin tarafini degistirme: baglar geri alinca tam doner', () => {
  const run = {
    'layer:delete': (x) => x.act('layer:delete', { id: x.P, mode: 'deleteItems' }),
    'faction:delete': (x) => x.act('faction:delete', { id: x.F }),
    'items:delete': (x, c, u) => x.act('items:delete', { ids: [c, u[0]] }),
    'item:update': (x, c) => x.act('item:update', { id: c, patch: { factionId: x.G } }),
  };
  for (const [kind, fn] of Object.entries(run)) {
    const x = scene();
    const u = [1, 2, 3].map((i) => x.unit({ title: `B${i}`, layerId: i === 3 ? x.P : x.L, visibility: { mode: 'admin' } }));
    const c = x.cmd({ layerId: x.P, visibility: { mode: 'admin' } }, { members: u });
    const d = x.cmd({ title: 'Alt' }, { parentId: c });
    const was = snap(x.s, ['updatedAt']);
    fn(x, c, u);
    assert.notEqual(snap(x.s, ['updatedAt']), was, kind);
    x.reload();
    const h = x.undo();
    assert.deepEqual([h.skippedCount, h.lostLinks], [0, undefined], kind);
    assert.equal(snap(x.s, ['updatedAt']), was, kind);
    assert.equal(x.link(d), c, kind);
    assert.equal(x.redo().skippedCount, 0, kind);
  }
});

test('9.6, 9.7: kurulan komutanliga Masa 2 birlik baglar; geri al hicbir seyi koparmaz (gercek islemlerle)', () => {
  const x = scene();
  const u = [1, 2, 3].map((i) => x.unit({ title: `B${i}` }));
  const c = x.cmd({ title: 'Ordu' }, { members: [u[0]] });
  x.act('command:assign', { ids: [u[1], u[2]], commandId: c }, x.admin2);
  const h = x.undo();
  assert.deepEqual([h.dropped, h.skipped.map((k) => [k.name, k.why, k.linked])], [true, [['Ordu', 'inUse', 2]]]);
  assert.deepEqual(u.map((id) => x.link(id)), [c, c, c]);
});

test('9.1, 9.2: birlestirmede tasinan cocugun bagi degisse de sayilar geri doner; yutulan komutanlik cocuklariyla gelir', () => {
  const x = scene();
  const a = x.unit({ title: 'A' });
  const b = x.unit({ title: 'B' });
  x.act('command:create', { itemId: b, level: 'corps' });
  const kids = [1, 2, 3].map((i) => x.unit({ title: `Ç${i}` }));
  x.act('command:assign', { ids: kids, commandId: b });
  const other = x.cmd({ title: 'Başka' });
  x.merge([a, b], a);
  assert.deepEqual(kids.map((k) => x.link(k)), [a, a, a]);
  x.act('command:assign', { ids: [kids[0]], commandId: other }, x.admin2);
  const h = x.undo();
  assert.deepEqual([h.skipped.map((k) => [k.name, k.why, k.link]), kids.map((k) => x.link(k)), x.total()], [[['Ç1', 'changed', true]], [other, b, b], 5000]);
  assert.deepEqual([isCommand(x.it(a)), isCommand(x.it(b))], [false, true]);
});

test('9.3: arada catisma sonucu yazilan ya da onarilan birlik de komutanlik adimini engellemez', () => {
  const x = scene();
  const u = x.unit({ title: 'B' });
  x.act('command:create', { itemId: u, level: 'corps' });
  x.act('item:update', { id: u, patch: { forces: [{ typeId: x.T, count: 400 }], fort: 'trench', title: 'Yeni' } }, x.admin2);
  assert.equal(x.undo().skippedCount, 0);
  assert.deepEqual([isCommand(x.it(u)), x.it(u).forces[0].count, x.it(u).title, x.it(u).fort], [false, 400, 'Yeni', 'trench']);
  assert.equal(x.redo().skippedCount, 0);
  assert.deepEqual([isCommand(x.it(u)), x.it(u).forces[0].count], [true, 400]);
});

test('9.5, 11.2: rastgele iki masa, gercek islemler: baglar uzlastirmadan once gecerli, toplam birim sabit, delegeye sir gitmez', () => {
  const stat = { ops: 0, refused: 0, hist: 0, dropped: 0, skipped: 0 };
  for (let seed = 1; seed <= 70; seed++) {
    const r = rng(seed * 101);
    const int = (n) => Math.floor(r() * n);
    const one = (l) => l[int(l.length)];
    const some = (l, k) => [...l].sort(() => r() - 0.5).slice(0, k);
    const x = scene();
    for (let i = 0; i < 8; i++) x.unit({ title: `B${i}`, factionId: i % 4 === 3 ? x.G : x.F, forces: [{ typeId: x.T, count: 50 + int(900) }, { typeId: x.Z, count: int(30) }] });
    for (let i = 0; i < 3; i++) x.cmd({ title: `HQ${i}`, factionId: i === 2 ? x.G : x.F });
    const total = x.total();
    for (let n = 0; n < 70; n++) {
      const by = r() < 0.5 ? x.admin : x.admin2;
      const items = x.s.items;
      const cmds = items.filter(isCommand);
      const it = one(items);
      const c = one(cmds);
      const k = r();
      const go = (fn) => { try { fn(); stat.ops++; } catch (e) { if (!e.messageEn) throw e; stat.refused++; } };
      if (k < 0.35) {
        const h = x.hist(r() < 0.65 ? 'undo' : 'redo', by);
        if (!h.empty) { stat.hist++; if (h.dropped) stat.dropped++; stat.skipped += h.skippedCount; }
      } else if (k < 0.55) {
        const to = c && r() < 0.8 ? c.id : null;
        const ids = some(items, 1 + int(3)).map((i) => i.id);
        if (to && linkProblems(x.s, ids, to)) continue;
        go(() => x.act('command:assign', { ids, commandId: to, ...(to && r() < 0.3 ? { reveal: { key: x.key([...ids, to]), strength: true } } : {}) }, by));
      } else if (k < 0.63) {
        const members = some(items.filter((i) => i.factionId === it.factionId && !isCommand(i) && i.id !== it.id), int(3)).map((i) => i.id);
        go(() => x.act('command:create', { itemId: it.id, level: 'corps', members }, by));
      } else if (k < 0.70 && c) go(() => x.act('command:dissolve', { id: c.id, children: r() < 0.5 ? 'parent' : 'free', removeItem: !(c.forces || []).length && r() < 0.5 }, by));
      else if (k < 0.75 && c) go(() => x.setFaction(c.id, c.factionId === x.F ? x.G : x.F, by));
      else if (k < 0.84) go(() => x.split(it.id, 2 + int(4), by, one([{}, { keep: 'first' }, { keep: 'unit', rows: [{ count: 2, pattern: '{ad} {n}', mode: 'percent', value: 20 }] }, { byType: true }])));
      else if (k < 0.92) go(() => x.merge([it.id, ...some(items.filter((i) => i.factionId === it.factionId && i.id !== it.id), 1 + int(3)).map((i) => i.id)], it.id, by));
      else go(() => x.act('item:update', { id: it.id, patch: one([{ title: `T${n}` }, { geometry: pt(int(40), int(40)) }, { status: 'damaged' }, { factionId: it.factionId === x.F ? x.G : x.F }]) }, by));
      checkLinks(x.s, `tohum ${seed} adim ${n}`);
      assert.equal(x.total(), total, `tohum ${seed} adim ${n}`);
      if (r() < 0.04) x.reload();
    }
    for (const p of [x.own, x.foe]) {
      const v = x.see(p);
      for (const i of v.items) for (const key of ['command', 'commandId', 'intelSeed', 'forcesFor', 'factionId', 'forces']) assert.equal(key in i, false, `${seed} ${key}`);
      const mine = p.id === x.own.id ? x.F : x.G;
      for (const row of v.commands || []) for (const id of [row.id, ...row.units]) assert.equal(x.it(id).factionId, mine, `tohum ${seed}`);
    }
  }
  assert.ok(stat.hist > 1000 && stat.dropped > 30 && stat.ops > 1500, ser(stat));
});
