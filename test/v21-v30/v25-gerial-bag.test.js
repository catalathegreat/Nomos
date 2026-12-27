// SPEC-v25 9.2, 9.3, 9.5, 9.6, 9.7: geri alda komutanlik baglari (kurgusal Model BM kriz haritasi; zararsiz egitim yazilimi).
// Ince bag kaydi, serbest alanlar, bag gecerliligi, sonradan baglananlar, kok. Sahne: test/v25-gerial-ortak.js (9.5 degismezi
// her geri al ve ileri alda orada denetlenir).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scene, whys, ser, pt, custom } from '../yardimcilar/v25-gerial-ortak.js';
import { HISTORY_STEP_BYTES } from '../../server/undo.js';
import { deleteStepBytes, undoLinkBytes } from '../../shared/move.js';
import { COMMANDS_MAX, COMMAND_DEPTH_MAX } from '../../shared/command.js';

// iki komutanlik (c, d) ve n birlik
function world(n = 3, o = {}) {
  const x = scene(o);
  const c = x.cmd({ title: 'HQ' });
  const d = x.cmd({ title: 'HQ 2' });
  const u = Array.from({ length: n }, (_, i) => x.unit({ title: `B${i + 1}` }));
  x.put(c, d, ...u);
  return { x, c: c.id, d: d.id, u: u.map((i) => i.id) };
}
const links = (x, ids) => ids.map((id) => x.link(id));

// ---------------------------------------------------------------- 9.2 ince bag kaydi

test('9.2: yalniz bag degisince adim nesne tasimaz; geri al ve ileri al bagi yazar, aradaki tasima ve damga kalir', () => {
  const { x, c, d, u } = world(3);
  x.set(u[2], { commandId: d });
  assert.equal(x.assign(u, c).queued, true);
  const st = x.last();
  assert.deepEqual(st.ents, []);
  assert.deepEqual(st.links, [{ id: u[0], before: '', after: c }, { id: u[1], before: '', after: c }, { id: u[2], before: d, after: c }]);
  x.edit(u[0], { geometry: pt(40, 40), updatedAt: 77 }, x.desk2);
  let h = x.undo();
  assert.deepEqual([h.applied, h.skippedCount], [3, 0]);
  assert.deepEqual(links(x, u), ['', '', d]);
  assert.deepEqual([x.it(u[0]).geometry.coordinates, x.it(u[0]).updatedAt], [[40, 40], 77]);
  assert.equal('commandId' in x.it(u[0]), false, 'bos bag alanla birlikte kalkar');
  assert.deepEqual([...h.changed.items].sort(), [...u].sort());
  h = x.redo();
  assert.deepEqual(links(x, u), [c, c, c]);
  assert.deepEqual([h.applied, h.skippedCount], [3, 0]);
  x.undo();
  assert.deepEqual(links(x, u), ['', '', d]);
});

test('9.2: bagi arada degisen kayit changed, silinen missing; otekiler uygulanir; zaten hedef halde olan catisma degildir', () => {
  const { x, c, d, u } = world(4);
  x.assign(u, c);
  x.assign([u[0]], d, x.desk2);
  x.del([u[1]], x.desk2);
  x.assign([u[2]], null, x.desk2);
  const h = x.undo();
  assert.deepEqual(h.skipped.map((k) => [k.kind, k.name, k.why, k.link]), [['items', 'B1', 'changed', true], ['items', 'Öğe', 'missing', true]]);
  assert.equal(h.skippedCount, 2);
  assert.deepEqual(links(x, [u[0], u[2], u[3]]), [d, '', '']);
  assert.equal(h.applied, 2, 'yazilan ve zaten hedef halde olan');
  assert.deepEqual([...h.changed.items], [u[3]], 'zaten hedef halde olan yamaya girmez');
  const r = x.redo();
  assert.deepEqual(links(x, [u[0], u[2], u[3]]), [d, c, c], 'atlanan kayit ileri almada da yok');
  assert.equal(r.skippedCount, 0);
});

test('9.2: baska alan da degisen oge tam kayittir; yalniz bagi degisen her adimda incedir (uzlastirmanin kaldirdigi bag dahil)', () => {
  const { x, c, u } = world(2);
  x.assign([u[0]], c, { reveal: { [u[0]]: { visibility: custom(x.own.id) } } });
  assert.equal(x.last().ents.length, 1);
  assert.equal(x.last().links, undefined, 'bos liste yazilmaz');
  x.assign([u[1]], c);
  x.del([c]);
  assert.deepEqual(x.last().ents.map((e) => e.id), [c]);
  assert.deepEqual(x.last().links.map((l) => [l.id, l.before, l.after]), [[u[0], c, ''], [u[1], c, '']]);
  x.undo();
  assert.deepEqual(links(x, u), [c, c], 'komutanlik ve baglari birlikte doner');
  x.redo();
  assert.deepEqual(links(x, u), ['', '']);
});

test('9.2: olcu; deleteStepBytes bag kayitlarini sayar ve sunucunun adimiyla bayti bayina aynidir', () => {
  const build = (limits) => {
    const w = world(7, { limits });
    for (const id of w.u.slice(0, 5)) w.x.set(id, { commandId: w.c });
    w.x.set(w.u[5], { commandId: w.d });
    return w;
  };
  const a = build({});
  const all = a.x.s.items;
  const gone = [a.x.it(a.c), a.x.it(a.u[0])];
  const est = deleteStepBytes(gone, 0, all);
  assert.equal(est - deleteStepBytes(gone, 0), [1, 2, 3, 4].reduce((n, i) => n + undoLinkBytes({ id: a.u[i], before: a.c, after: '' }), 0), 'silinenin bagi sayilmaz');
  assert.equal(deleteStepBytes([a.x.it(a.u[6])], 0, all), deleteStepBytes([a.x.it(a.u[6])], 0));
  a.x.del([a.c, a.u[0]]);
  assert.equal(a.x.last().bytes, est);
  // kimlikler yeni sahnede baska ama ayni boyda
  const ok = build({ stepMaxBytes: est });
  assert.equal(ok.x.del([ok.c, ok.u[0]]).tooBig, undefined);
  const big = build({ stepMaxBytes: est - 1 });
  assert.equal(big.x.del([big.c, big.u[0]]).tooBig, true);
});

test('9.2: istemcinin iki silme onayi olcuye komitenin ogelerini verir (bag kayitlari sayilsin)', async () => {
  const fs = await import('node:fs');
  const src = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
  assert.match(src('public/js/render.js'), /deleteStepBytes\(\[raw\], viewers, store\.raw\.items\)/);
  assert.match(src('public/js/multisel.js'), /deleteStepBytes\(list, viewerCount, all\)/);
  assert.match(src('public/js/multisel.js'), /deletePlan\(raws, \{ viewerCount, all: store\.raw\.items,/);
});

test('9.2, 11.2: 2.000 bagli komutanligi sil ve geri al; bellek ve disk tavani icinde, dosyadan yuklenince de', () => {
  const { x, c, u } = world(2000);
  const set = new Set(u);
  x.s.items = x.s.items.map((i) => (set.has(i.id) ? { ...i, commandId: c, forces: Array.from({ length: 10 }, (_, k) => ({ typeId: 'u_piyade1', count: 100 + k })) } : i));
  assert.equal(x.del([c]).queued, true, 'tek adim tavanini asmaz');
  assert.ok(x.last().bytes < HISTORY_STEP_BYTES / 8, String(x.last().bytes));
  assert.equal(x.last().links.length, 2000);
  x.reload();
  const t0 = performance.now();
  const h = x.undo();
  const ms = performance.now() - t0;
  assert.deepEqual([h.applied, h.skippedCount], [2001, 0]);
  assert.ok(u.every((id) => x.link(id) === c));
  assert.ok(ms < 1500, `${ms} ms`);
  x.redo();
  assert.ok(u.every((id) => x.link(id) === ''));
});

test('9.2: birlesen adim bag kaydini zincirler; liste tutmuyorsa birlesmez; basa donen adim duser', () => {
  const { x, c, d, u } = world(1);
  x.set(u[0], { commandId: c });
  // tarafi degisen komutanligin birligi kopar (1.6): ikinci adimda bag kaydi yok
  x.edit(c, { factionId: x.G });
  assert.equal(x.last().links.length, 1);
  x.edit(c, { factionId: x.F }, { wait: 100 });
  assert.equal(x.steps().length, 2);
  x.undo();
  x.undo();
  assert.deepEqual([x.it(c).factionId, x.link(u[0])], [x.F, c]);
  // ayni baglarin devami birlesir (ayni tur ve anahtar)
  const y = world(2);
  const op = { id: y.u[0], patch: { title: 'a' } };
  const step = (id, to) => y.x.raw('item:update', () => y.x.set(id, { commandId: to }), { op, wait: 100 });
  step(y.u[0], y.c);
  assert.equal(step(y.u[0], y.d).merged, true);
  assert.deepEqual([y.x.steps().length, y.x.last().links], [1, [{ id: y.u[0], before: '', after: y.d }]]);
  assert.equal(y.x.last().bytes, 256 + undoLinkBytes({ id: y.u[0], before: '', after: y.d }));
  assert.equal(step(y.u[1], y.d).queued, true, 'baska ogenin bagi ayni adima girmez');
  // ayni sayida ama araya baska masanin yazimi giren bag birlesmez
  const op2 = { id: y.u[1], patch: { title: 'a' } };
  const own = (to) => y.x.raw('item:update', () => y.x.set(y.u[1], { commandId: to }), { op: op2, wait: 100 });
  own(y.c);
  y.x.set(y.u[1], { commandId: y.d });
  assert.equal(own(undefined).queued, true);
  const z = world(1);
  const zop = { id: z.u[0], patch: { title: 'a' } };
  z.x.raw('item:update', () => z.x.set(z.u[0], { commandId: z.c }), { op: zop, wait: 100 });
  const back = z.x.raw('item:update', () => z.x.set(z.u[0], { commandId: undefined }), { op: zop, wait: 100 });
  assert.deepEqual([back.vanished, z.x.steps().length], [true, 0]);
});

test('9.2: birlesen adim diske de yeni haliyle yazilir', () => {
  const { x, c, d, u } = world(1);
  const op = { id: u[0], patch: { title: 'a' } };
  x.raw('item:update', () => x.set(u[0], { commandId: c }), { op, wait: 100 });
  assert.equal(x.doc().queues[0].undo[0].links[0].after, c);
  x.raw('item:update', () => x.set(u[0], { commandId: d }), { op, wait: 100 });
  assert.equal(x.doc().queues[0].undo[0].links[0].after, d);
});

test('9.2, 9.9: dosyaya yazilir ve okunur (yalniz bag tasiyan adim da); bozuk kayit belgeyi gecersiz kilar, fazla alan alinmaz', () => {
  const { x, c, u } = world(2);
  x.assign(u, c);
  x.undo();
  assert.equal(x.doc().queues[0].redo[0].links.length, 2);
  x.reload({ edit: (d) => { d.queues[0].redo[0].links[0].kacak = 1; return d; } });
  assert.equal('kacak' in x.last().links[0], false);
  x.redo();
  assert.deepEqual(links(x, u), [c, c]);
  x.undo();
  for (const bad of [null, {}, 'x', [1], [{ id: '', before: '', after: 'a' }], [{ id: 'a', before: 1, after: 'a' }], [{ id: 'a', before: '' }],
    [{ id: 'a', before: 'b', after: 'b' }], [{ id: 5, before: '', after: 'b' }], [{ id: 'a', before: '', after: 'x'.repeat(200) }], []]) {
    const y = world(1);
    y.x.assign(y.u, y.c);
    const lines = [];
    y.x.reload({ edit: (d) => { d.queues[0].undo[0].links = bad; return d; }, log: (m) => lines.push(m) });
    assert.equal(y.x.steps().length, 0, ser(bad));
    assert.equal(lines.length, 1, ser(bad));
  }
  // elle yazilmis gecersiz hedef uygulanmaz
  const z = world(1);
  z.x.assign(z.u, z.c);
  z.x.reload({ edit: (d) => { d.queues[0].undo[0].links[0].before = 'i_yokyok1'; return d; } });
  const h = z.x.undo();
  assert.deepEqual([h.dropped, whys(h)], [true, ['changed']]);
  assert.equal(z.x.link(z.u[0]), z.c);
});

// ---------------------------------------------------------------- 9.3 serbest alanlar

test('9.3: arada baglanan ya da komutanlik olan ogenin adimi (battle:apply dahil) geri alinir, bag ve komutanlik kalir', () => {
  for (const kind of ['item:update', 'battle:apply', 'items:move', 'item:repair']) {
    const { x, c, u } = world(2);
    x.edit(u[0], { title: 'Yeni', forces: [{ typeId: 'u_piyade1', count: 400 }], updatedAt: 5 }, { kind });
    x.assign([u[0]], c, x.desk2);
    x.edit(u[0], { command: { level: 'corps' } }, x.desk2);
    const h = x.undo();
    assert.deepEqual([h.applied, h.skippedCount], [1, 0], kind);
    assert.deepEqual([x.it(u[0]).title, x.it(u[0]).forces[0].count, x.link(u[0]), x.it(u[0]).command], ['B1', 1000, c, { level: 'corps' }], kind);
    const r = x.redo();
    assert.deepEqual([r.skippedCount, x.it(u[0]).title, x.link(u[0])], [0, 'Yeni', c], kind);
    x.assign([u[0]], null, x.desk2);
    x.undo();
    assert.deepEqual([x.it(u[0]).title, x.link(u[0])], ['B1', ''], `${kind}: ikinci kez de`);
  }
});

test('9.3: adimin degistirdigi command ve commandId karsilastirilir; komutanlik disi adimda oteki alanlar bugunku gibi', () => {
  const { x, c, d, u } = world(1);
  x.edit(u[0], { title: 'Yeni', commandId: c });
  x.assign([u[0]], d, x.desk2);
  assert.deepEqual(whys(x.undo()), ['changed']);
  assert.equal(x.it(u[0]).title, 'Yeni');
  const y = world(1);
  y.x.edit(y.c, { command: { level: 'corps' } });
  y.x.edit(y.c, { command: { level: 'brigade' } }, y.x.desk2);
  assert.deepEqual(whys(y.x.undo()), ['changed']);
  const z = world(1);
  z.x.edit(z.u[0], { title: 'Yeni' });
  z.x.edit(z.u[0], { title: 'elle' }, z.x.desk2);
  assert.deepEqual(whys(z.x.undo()), ['changed']);
});

test('9.3: command:* adiminda degistirmedigi her ust alan serbest: arada tasinan, adi degisen, birimi degisen ikon geri alinir', () => {
  const { x, u } = world(2);
  x.create({ id: u[0], command: { level: 'army' } }, [u[1]]);
  x.edit(u[0], { geometry: pt(41, 41), forces: [{ typeId: 'u_piyade1', count: 5 }], fort: 'trench', updatedAt: 50 }, x.desk2);
  x.edit(u[0], { title: 'Elle' }, x.desk2);
  const h = x.undo();
  assert.deepEqual([h.applied, h.skippedCount], [2, 0]);
  const it = x.it(u[0]);
  assert.deepEqual([it.command, it.geometry.coordinates, it.forces[0].count, it.fort, it.title, it.updatedAt], [undefined, [41, 41], 5, 'trench', 'Elle', 50]);
  assert.equal(x.link(u[1]), '');
  x.edit(u[0], { fort: undefined, description: 'yeni' }, x.desk2);
  const r = x.redo();
  assert.deepEqual([r.skippedCount, x.it(u[0]).command, x.it(u[0]).fort, x.it(u[0]).description, x.link(u[1])], [0, { level: 'army' }, undefined, 'yeni', u[0]]);
  // adim ikonun simgesini degistirdi, oteki masa da: atlanir
  const y = world(1);
  y.x.create({ id: y.u[0], command: { level: 'army' }, icon: { key: 'zm:hq', color: '#2563eb' } });
  y.x.edit(y.u[0], { icon: { key: 'zm:tank', color: '#2563eb' } }, y.x.desk2); // v49: yalniz rengi degisseydi engel olmazdi
  assert.deepEqual(whys(y.x.undo()), ['changed']);
});

test('9.3: command:* adiminin damgasi; arada oynamadiysa eskisi aynen doner, oynadiysa bugunku kalir', () => {
  const { x, u } = world(1);
  x.create({ id: u[0], command: { level: 'army' }, title: 'Ordu', updatedAt: 9 });
  x.undo();
  assert.equal(x.it(u[0]).updatedAt, 1);
  x.redo();
  assert.equal(x.it(u[0]).updatedAt, 9);
  x.edit(u[0], { geometry: pt(1, 1), updatedAt: 33 }, x.desk2);
  x.undo();
  assert.deepEqual([x.it(u[0]).title, x.it(u[0]).updatedAt], ['B1', 33]);
});

test('9.3: gorunurlugu degistirmeyen command:* kaydinda widened sorulmaz; degistirende, oteki adimda ve bir ucu bos kayitta sorulur', () => {
  const a = world(2);
  a.x.create({ id: a.u[0], command: { level: 'army' } }, [a.u[1]]);
  a.x.edit(a.u[0], { visibility: { mode: 'public' } }, a.x.desk2);
  assert.equal(a.x.undo().skippedCount, 0, 'bag ve seviye kimseye bir sey acmaz');
  // gorunurluk adimda degisti, katman arada herkese acildi
  const b = world(1);
  b.x.assign([b.u[0]], b.c, { reveal: { [b.u[0]]: { visibility: custom(b.x.own.id) } } });
  b.x.s.layers = b.x.s.layers.map((l) => ({ ...l, visibility: { mode: 'public' } }));
  assert.deepEqual(whys(b.x.undo()), ['widened']);
  // forcesFor degistiyse de sorulur
  const f = world(1);
  f.x.set(f.u[0], { visibility: custom(f.x.own.id), forcesHidden: true });
  f.x.assign([f.u[0]], f.c, { reveal: { [f.u[0]]: { forcesFor: { profiles: [f.x.own.id], groups: [] } } } });
  f.x.set(f.u[0], { visibility: custom(f.x.own.id, f.x.foe.id) });
  assert.deepEqual(whys(f.x.undo()), ['widened']);
  // komutanlik disi tam kayit: bugunku kural (G-1)
  const g = world(1);
  g.x.raw('item:update', () => g.x.set(g.u[0], { title: 'Yeni' }), { target: g.u[0] });
  g.x.s.layers = g.x.s.layers.map((l) => ({ ...l, visibility: { mode: 'public' } }));
  assert.deepEqual(whys(g.x.undo()), ['widened']);
  // bir ucu bos: silinen komutanlik
  const k = world(1);
  k.x.dissolve(k.c, { removeItem: true });
  k.x.s.layers = k.x.s.layers.map((l) => ({ ...l, visibility: { mode: 'public' } }));
  assert.deepEqual(whys(k.x.undo()), ['widened']);
  assert.equal(k.x.it(k.c), null);
});

test('9.3 (G-1 ruhu): komutanlik kurarken degisen ad, arada daha cok girise acildiysa eskisine donmez', () => {
  const { x, u } = world(1);
  x.create({ id: u[0], command: { level: 'army' }, title: 'Ordu' });
  x.edit(u[0], { visibility: { mode: 'public' } }, x.desk2);
  assert.deepEqual(whys(x.undo()), ['widened']);
  assert.equal(x.it(u[0]).title, 'Ordu');
});

// ---------------------------------------------------------------- 9.5 bag gecerliligi

test('9.5: A B\'ye baglanir, cozulur; Masa 2 B\'yi A\'ya baglar; Masa 1 geri alinca changed, Masa 2\'nin bagi kalir', () => {
  const { x, c: A, d: B } = world(0);
  x.assign([A], B);
  x.assign([A], null);
  x.assign([B], A, x.desk2);
  const h = x.undo();
  assert.deepEqual([h.dropped, whys(h)], [true, ['changed']]);
  assert.deepEqual([x.link(A), x.link(B)], ['', A]);
});

test('9.5: geri yazilacak hedef artik yok, komutanlik degil ya da baska tarafin: kayit changed, bugunku bag kalir', () => {
  for (const spoil of ['del', 'plain', 'faction']) {
    const { x, c, d, u } = world(2);
    x.set(u[0], { commandId: c });
    x.set(u[1], { commandId: d });
    x.assign([u[0]], d);
    if (spoil === 'del') x.del([c], x.desk2);
    else if (spoil === 'plain') x.edit(c, { command: undefined }, x.desk2);
    else x.edit(c, { factionId: x.G }, x.desk2);
    const h = x.undo();
    assert.deepEqual([h.dropped, whys(h)], [true, ['changed']], spoil);
    assert.equal(x.link(u[0]), d, spoil);
  }
});

test('9.5: silinip geri gelen ogenin bagi gecersizse bagsiz yazilir, sayisi bildirilir; ileri al "sonradan degisti" demez', () => {
  const { x, c, u } = world(3);
  for (const id of u) x.set(id, { commandId: c });
  x.del([u[0], u[1]]);
  x.del([c], x.desk2);
  let h = x.undo();
  assert.deepEqual([h.applied, h.skippedCount, h.lostLinks], [2, 0, 2]);
  assert.deepEqual(links(x, u), ['', '', '']);
  h = x.redo();
  assert.deepEqual([h.skippedCount, h.lostLinks, x.it(u[0])], [0, undefined, null]);
  h = x.undo();
  assert.deepEqual([h.skippedCount, h.lostLinks, x.link(u[0])], [0, undefined, '']);
});

test('9.5: komutanlik ve birlikleri birlikte silinip geri gelince baglar tam doner (sira onemsiz)', () => {
  const { x, c, d, u } = world(3);
  x.set(d, { commandId: c });
  for (const id of u) x.set(id, { commandId: d });
  const was = ser(x.s.items);
  x.del([...u, d, c]);
  const h = x.undo();
  assert.equal(ser(x.s.items), was);
  assert.equal(h.lostLinks, undefined);
  x.redo();
  assert.equal(x.s.items.length, 0);
});

const two = (i) => String(i).padStart(2, '0');
const chain = (x, tag, n) => Array.from({ length: n }, (_, i) => x.cmd({ id: `i_${tag}${two(i)}`, title: `${tag}${i}`, ...(i ? { commandId: `i_${tag}${two(i - 1)}` } : {}) }));

test('9.5: derinlik; arada alti uzayan komutanlik geri baglanmaz (zincir 12\'yi asardi), Masa 2\'nin alt bagi durur', () => {
  const x = scene();
  x.put(...chain(x, 'zincir', 8), ...chain(x, 'kuyruk', 5));
  x.set('i_kuyruk04', { commandId: undefined });
  x.assign(['i_kuyruk00'], 'i_zincir07');
  x.assign(['i_kuyruk00'], null);
  x.assign(['i_kuyruk04'], 'i_kuyruk03', x.desk2); // kuyruk 5 kademe oldu: 8 + 5 = 13
  const h = x.undo();
  assert.deepEqual([h.dropped, whys(h)], [true, ['changed']]);
  assert.deepEqual([x.link('i_kuyruk00'), x.link('i_kuyruk04')], ['', 'i_kuyruk03']);
  assert.equal(COMMAND_DEPTH_MAX, 12);
});

test('9.5: derinlik; geri gelen komutanligin kendi bagi ya da cocugunun bagi duser, Masa 2\'nin isi durur', () => {
  // cocuk bagi: kuyruk00 silinince kuyruk01 kok oldu ve alti uzadi
  const y = scene();
  y.put(...chain(y, 'zincir', 8), ...chain(y, 'kuyruk', 5));
  y.set('i_kuyruk04', { commandId: undefined });
  y.set('i_kuyruk00', { commandId: 'i_zincir07' });
  y.del(['i_kuyruk00']);
  y.assign(['i_kuyruk04'], 'i_kuyruk03', y.desk2);
  const k = y.undo();
  assert.deepEqual([y.link('i_kuyruk00'), y.link('i_kuyruk04'), y.link('i_kuyruk01')], ['i_zincir07', 'i_kuyruk03', '']);
  assert.deepEqual([whys(k), k.lostLinks], [['changed'], undefined]);
  // tam kayit: silinip geri gelen komutanligin altina Masa 2 bir sey baglayamaz; ustu derinlesmisse kendi bagi duser
  const z = scene();
  z.put(...chain(z, 'zincir', 12), ...chain(z, 'kuyruk', 1));
  z.set('i_zincir11', { commandId: undefined });
  z.set('i_kuyruk00', { commandId: 'i_zincir10' });
  z.del(['i_kuyruk00']);
  z.raw('command:assign', (s) => { // zincirin basina bir ust eklenir: zincir10 artik 12. kademe
    s.items = [...s.items, z.cmd({ id: 'i_bas00001' })];
    z.set('i_zincir00', { commandId: 'i_bas00001' });
  }, z.desk2);
  const h = z.undo();
  assert.deepEqual([h.applied, h.lostLinks, z.link('i_kuyruk00'), z.link('i_zincir10')], [1, 1, '', 'i_zincir09']);
});

test('9.5: Masa 2\'nin sonradan verdigi bag bozulacaksa tam kayit changed ile atlanir (bag silinmez)', () => {
  const { x, u } = world(1);
  const g = x.cmd({ title: 'Güney HQ', factionId: x.G });
  x.put(g);
  x.edit(u[0], { factionId: x.G });
  x.assign([u[0]], g.id, x.desk2);
  const h = x.undo();
  assert.deepEqual([h.dropped, whys(h)], [true, ['changed']]);
  assert.deepEqual([x.it(u[0]).factionId, x.link(u[0])], [x.G, g.id]);
});

test('9.5: yalniz bagi (ve damgayi) degistiren command:* tam kaydi da changed ile atlanir', () => {
  const { x, c, d, u } = world(1);
  x.set(u[0], { commandId: c });
  x.raw('command:assign', () => x.set(u[0], { commandId: d, updatedAt: 60 }), { target: d });
  assert.equal(x.last().ents.length, 1);
  x.del([c], x.desk2);
  const h = x.undo();
  assert.deepEqual([h.dropped, whys(h), x.link(u[0])], [true, ['changed'], d]);
});

test('9.5: gorunurlugu de degistiren command:assign kaydinda bag duser, gorunurluk geri alinir ve sayisi yazilir', () => {
  const { x, c, d, u } = world(1);
  x.set(u[0], { commandId: c });
  x.assign([u[0]], d, { reveal: { [u[0]]: { visibility: custom(x.own.id) } } });
  x.del([c], x.desk2);
  const h = x.undo();
  assert.deepEqual([h.applied, h.skippedCount, h.lostLinks], [1, 0, 1]);
  assert.deepEqual([x.it(u[0]).visibility.mode, x.link(u[0])], ['inherit', '']);
});

test('1.4: 300 komutanlik siniri; geri al yeni komutanligi limit ile atlar, sayiyi artirmayan adim fazlalikta da olur', () => {
  const full = (x, n) => x.put(...Array.from({ length: n }, (_, i) => x.cmd({ id: `i_dolu${String(i).padStart(4, '0')}` })));
  const { x, c } = world(0);
  x.del([c]);
  full(x, COMMANDS_MAX - 1);
  const h = x.undo();
  assert.deepEqual([h.dropped, whys(h)], [true, ['limit']]);
  assert.equal(x.it(c), null);
  const z = world(0);
  z.x.del([z.c]);
  full(z.x, COMMANDS_MAX - 2);
  assert.equal(z.x.undo().skippedCount, 0, 'tam 300 olur');
  const y = world(1);
  full(y.x, COMMANDS_MAX + 5);
  y.x.edit(y.c, { title: 'Yeni' });
  assert.equal(y.x.undo().skippedCount, 0);
  // fazlalikta sayiyi artirmayan el degistirme (komutanlik birligine gecti, geri donuyor)
  const total = y.x.s.items.filter((i) => i.command).length;
  y.x.merge([y.c, y.u[0]], y.u[0], { patch: { command: { level: 'army' } } });
  assert.equal(y.x.undo().skippedCount, 0);
  assert.equal(y.x.s.items.filter((i) => i.command).length, total);
});

// ---------------------------------------------------------------- 9.6 sonradan baglananlar

test('9.6: komutanlik olmaktan cikacak, silinecek ya da tarafi degisecek kayda sonradan baglanan varsa atlanir; sayi bildirilir', () => {
  // silinecek
  const a = world(3);
  const fresh = a.x.cmd({ title: 'Yeni HQ' });
  a.x.create(fresh, [a.u[0]]);
  a.x.assign([a.u[1], a.u[2]], fresh.id, a.x.desk2);
  const h = a.x.undo();
  assert.deepEqual([h.dropped, h.skipped.map((k) => [k.name, k.why, k.linked])], [true, [['Yeni HQ', 'inUse', 2]]]);
  assert.deepEqual(links(a.x, a.u), [fresh.id, fresh.id, fresh.id], '9.7: kuranin birlikleri kopmaz');
  // komutanlik olmaktan cikacak
  const b = world(2);
  b.x.edit(b.u[0], { command: { level: 'army' } });
  b.x.assign([b.u[1]], b.u[0], b.x.desk2);
  assert.deepEqual(b.x.undo().skipped.map((k) => [k.why, k.linked]), [['inUse', 1]]);
  assert.equal(b.x.link(b.u[1]), b.u[0]);
  // tarafi degisecek
  const c = world(1);
  c.x.set(c.u[0], { factionId: c.x.G });
  c.x.edit(c.c, { factionId: c.x.G });
  c.x.assign([c.u[0]], c.c, c.x.desk2);
  assert.deepEqual(c.x.undo().skipped.map((k) => [k.why, k.linked]), [['inUse', 1]]);
  assert.deepEqual([c.x.it(c.c).factionId, c.x.link(c.u[0])], [c.x.G, c.c]);
  // baglanan yoksa olagan
  const e = world(1);
  e.x.edit(e.u[0], { command: { level: 'army' } });
  assert.equal(e.x.undo().skippedCount, 0);
});

test('9.6: adimin kendi birlikleri engel degildir (taraf silme, setFaction, dissolve iki yonde)', () => {
  const { x, c, d, u } = world(3);
  x.set(d, { commandId: c });
  x.set(u[0], { commandId: c });
  x.set(u[1], { commandId: d });
  const was = ser(x.s.items);
  x.setFaction(c, x.G);
  assert.deepEqual([x.it(u[1]).factionId, x.link(u[1])], [x.G, d]);
  assert.equal(x.undo().skippedCount, 0);
  assert.equal(ser(x.s.items), was);
  x.redo();
  x.undo();
  for (const o of [{ children: 'free' }, { children: 'parent' }, { children: 'parent', removeItem: true }]) {
    x.dissolve(d, o);
    assert.notEqual(ser(x.s.items), was);
    assert.equal(x.undo().skippedCount, 0, ser(o));
    assert.deepEqual(JSON.parse(ser(x.s.items)), JSON.parse(was), ser(o));
    assert.equal(x.redo().skippedCount, 0, ser(o));
    x.undo();
  }
  // taraf silme: komutanlik ve birligi tarafsiz kalir, geri alinca baglarla doner
  x.raw('faction:delete', (s) => {
    s.factions = s.factions.filter((f) => f.id !== x.F);
    s.items = s.items.map((i) => { const { factionId, ...rest } = i; return rest; });
  });
  assert.equal(x.link(u[0]), '');
  assert.equal(x.undo().skippedCount, 0);
  assert.deepEqual(JSON.parse(ser(x.s.items)), JSON.parse(was));
});

// ---------------------------------------------------------------- 9.7 kok

test('9.7: komutanlik kaydi atlaninca kuranin butun kayitlari (gorunurluk dahil) ayni nedenle atlanir; tek bildirim', () => {
  const { x, u } = world(3);
  x.create({ id: u[0], command: { level: 'army' }, title: 'Ordu' }, [u[1], u[2]], { reveal: { [u[1]]: { visibility: custom(x.own.id) } } });
  x.edit(u[0], { command: { level: 'corps' } }, x.desk2);
  const h = x.undo();
  assert.deepEqual([h.dropped, h.applied, h.skipped.map((k) => [k.name, k.why])], [true, 0, [['Ordu', 'changed']]]);
  assert.deepEqual(links(x, u.slice(1)), [u[0], u[0]]);
  assert.equal(x.it(u[1]).visibility.mode, 'custom');
  // kendi bagi da degismis birlik ayrica yazilmaz: neden komutanliktir
  const y = world(3);
  y.x.create({ id: y.u[0], command: { level: 'army' }, title: 'Ordu' }, [y.u[1], y.u[2]]);
  y.x.assign([y.u[1]], y.c, y.x.desk2);
  y.x.edit(y.u[0], { command: { level: 'corps' } }, y.x.desk2);
  const k = y.x.undo();
  assert.deepEqual([k.dropped, k.skipped.map((z) => [z.name, z.why]), k.skippedCount], [true, [['Ordu', 'changed']], 1]);
});

test('9.7: dissolve geri alinirken komutanlik donmezse cozulenler de baglanmaz; cocuk atlaninca komutanlik yine doner', () => {
  const a = world(2);
  a.x.set(a.u[0], { commandId: a.c });
  a.x.dissolve(a.c, { removeItem: true });
  a.x.s.layers = a.x.s.layers.filter((l) => l.id !== a.x.L);
  const h = a.x.undo();
  assert.deepEqual([h.dropped, whys(h), a.x.link(a.u[0])], [true, ['missing'], '']);
  const b = world(2);
  for (const id of b.u) b.x.set(id, { commandId: b.c });
  b.x.dissolve(b.c);
  b.x.assign([b.u[0]], b.d, b.x.desk2);
  const k = b.x.undo();
  assert.deepEqual([whys(k), links(b.x, b.u), b.x.it(b.c).command], [['changed'], [b.d, b.c], { level: 'army' }]);
});

test('9.7: kuranin bir birligi donmuyorsa komutanlik da donmez (birlik bagsiz kalirdi); bildirim o birligi yazar', () => {
  const { x, u } = world(3);
  const n = x.cmd({ title: 'Yeni HQ' });
  x.create(n, [u[0], u[1]], { reveal: { [u[0]]: { visibility: custom(x.own.id) } } });
  x.edit(u[0], { visibility: custom(x.own.id, x.foe.id) }, x.desk2);
  const h = x.undo();
  assert.deepEqual([h.dropped, h.skipped.map((k) => [k.name, k.why, k.linked]), h.skippedCount], [true, [['B1', 'changed', undefined]], 1]);
  assert.deepEqual([links(x, u), !!x.it(n.id)], [[n.id, n.id, ''], true]);
});

test('9.7: assign kayitlari birbirinden bagimsizdir', () => {
  const { x, c, u } = world(2);
  x.assign(u, c, { reveal: { [u[0]]: { visibility: custom(x.own.id) } } });
  x.edit(u[0], { visibility: custom(x.own.id, x.foe.id) }, x.desk2);
  const h = x.undo();
  assert.deepEqual([h.applied, whys(h), links(x, u)], [1, ['changed'], [c, '']]);
});
