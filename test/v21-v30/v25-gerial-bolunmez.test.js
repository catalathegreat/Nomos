// SPEC-v25 9.1, 9.4, 9.8, 9.9: alti islemin sinifi, bolunmezlik, acan yon, dosyadan yuklenen gecmis (kurgusal Model BM kriz
// haritasi; zararsiz egitim yazilimi). Sahne: test/v25-gerial-ortak.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scene, whys, ser, pt, custom, TAB } from '../yardimcilar/v25-gerial-ortak.js';
import { HISTORY_KINDS, historyClass, HISTORY_STEP_BYTES } from '../../server/undo.js';
import { matchesVisibility, effectiveVisibility } from '../../shared/visibility.js';

const KINDS = ['unit:split', 'unit:merge', 'command:create', 'command:assign', 'command:dissolve', 'command:setFaction'];
const mark = (x, itemId, ...profiles) => ({
  id: 'ls_isaret01', itemId, factionId: x.F, for: { profiles, groups: [] }, at: 5,
  view: { geometry: pt(), icon: { key: 'zm:inf' }, title: 'Eski', titleEn: '', status: 'active' },
});

// 10.000 kisilik birlik ve 10 parcasi
function army() {
  const x = scene();
  const u = x.unit({ title: 'Ordu', forces: [{ typeId: 'u_piyade1', count: 10000 }] });
  x.put(u);
  return { x, id: u.id };
}

test('9.1: alti yeni islem geri alinabilir sinifindadir', () => {
  for (const k of KINDS) {
    assert.equal(HISTORY_KINDS[k], 'undo', k);
    assert.equal(historyClass(k), 'undo', k);
  }
});

test('9.1, 11.2: bol, geri al, ileri al: ayni nesneler; toplam her halde 10.000', () => {
  const { x, id } = army();
  const was = x.s.items;
  const { ids } = x.split(id, 10);
  const now = ser(x.s.items);
  assert.equal(x.total(), 10000);
  assert.equal(x.undo().skippedCount, 0);
  assert.deepEqual([x.s.items.length, x.s.items[0] === was[0], x.total()], [1, true, 10000]);
  x.redo();
  assert.equal(ser(x.s.items), now);
  assert.deepEqual([x.total(), ids.every((p) => x.link(p) === id)], [10000, true]);
});

test('9.1: bolme bolunmez; baska masanin degistirdigi parca yuzunden hicbiri geri alinmaz (10.000, 11.000 olmaz)', () => {
  const { x, id } = army();
  const { ids } = x.split(id, 10);
  x.edit(ids[3], { title: 'Öncü' }, x.desk2);
  const was = ser(x.s.items);
  const h = x.undo();
  assert.deepEqual([h.dropped, h.applied, h.skipped.map((k) => [k.name, k.why])], [true, 0, [['Ordu 4', 'changed']]]);
  assert.equal(ser(x.s.items), was);
  assert.equal(x.total(), 10000);
  assert.equal(x.info().undo, 0, '9.8: reddedilen adim siradan duser');
  assert.equal(x.info().redo, 0);
});

test('9.1: parcaya baglanan, parcasi baska komutanliga gecen ya da ana ikonuna birlik baglanan bolme geri alinmaz', () => {
  for (const spoil of ['relink', 'child']) {
    const { x, id } = army();
    const { ids } = x.split(id, 4);
    const other = x.cmd({ title: 'Başka HQ' });
    const extra = x.unit({ title: 'Ek' });
    x.put(other, extra);
    if (spoil === 'relink') x.assign([ids[0]], other.id, x.desk2);
    else x.assign([extra.id], id, x.desk2);
    const was = ser(x.s.items);
    const h = x.undo();
    assert.equal(h.dropped, true, spoil);
    assert.deepEqual(h.skipped.map((k) => [k.why, k.linked]), [spoil === 'relink' ? ['changed', undefined] : ['inUse', 1]], spoil);
    assert.equal(ser(x.s.items), was, spoil);
  }
});

test('9.1: birlestirme bolunmez ama ince bag kayitlari tek tek atlanir: tasinan cocugun bagi arada degisti diye butun geri alma dusmez', () => {
  const x = scene();
  const a = x.unit({ title: 'A' });
  const b = x.cmd({ title: 'B', forces: [{ typeId: 'u_piyade1', count: 500 }] });
  const kids = [1, 2, 3].map((i) => x.unit({ title: `Ç${i}`, commandId: b.id }));
  const other = x.cmd({ title: 'Başka' });
  x.put(a, b, ...kids, other);
  const total = x.total();
  x.merge([a.id, b.id], a.id, { patch: { command: { level: 'army' } } });
  assert.deepEqual(kids.map((k) => x.link(k.id)), [a.id, a.id, a.id]);
  assert.equal(x.last().links.length, 3);
  x.assign([kids[0].id], other.id, x.desk2);
  const h = x.undo();
  assert.deepEqual([h.applied, h.skipped.map((k) => [k.name, k.why, k.link])], [4, [['Ç1', 'changed', true]]]);
  assert.deepEqual([x.it(a.id).forces[0].count, x.it(b.id).forces[0].count, x.total()], [1000, 500, total]);
  assert.deepEqual(kids.map((k) => x.link(k.id)), [other.id, b.id, b.id]);
  x.redo();
  assert.deepEqual([x.it(b.id), x.total(), kids.map((k) => x.link(k.id))], [null, total, [other.id, a.id, a.id]]);
});

test('9.1: birlestirmede cekirdek kayit tutmuyorsa baglar da yazilmaz; bildirimde yalniz engelleyen oge', () => {
  const x = scene();
  const a = x.unit({ title: 'A' });
  const b = x.cmd({ title: 'B', forces: [{ typeId: 'u_piyade1', count: 500 }] });
  const kids = [1, 2].map((i) => x.unit({ title: `Ç${i}`, commandId: b.id }));
  x.put(a, b, ...kids);
  x.merge([a.id, b.id], a.id, { patch: { command: { level: 'army' } } });
  x.edit(a.id, { forces: [{ typeId: 'u_piyade1', count: 1400 }] }, x.desk2);
  x.assign([kids[0].id], null, x.desk2);
  const was = ser(x.s.items);
  const h = x.undo();
  assert.deepEqual([h.dropped, h.skipped.map((k) => [k.name, k.why]), h.skippedCount], [true, [['A', 'changed']], 1]);
  assert.equal(ser(x.s.items), was);
});

test('9.1: geri gelen yutulmus birligin eski komutanligi yoksa birlik bagsiz doner, sayi korunur', () => {
  const x = scene();
  const c = x.cmd({ title: 'HQ' });
  const a = x.unit({ title: 'A' });
  const b = x.unit({ title: 'B', commandId: c.id });
  x.put(c, a, b);
  x.merge([a.id, b.id], a.id);
  x.del([c.id], x.desk2);
  const h = x.undo();
  assert.deepEqual([h.skippedCount, h.lostLinks, x.link(b.id), x.total()], [0, 1, '', 2000]);
  x.redo();
  assert.deepEqual([x.it(b.id), x.total()], [null, 2000]);
});

test('9.1: command:setFaction bolunmez; arada baska tarafa gecen birlik yuzunden hicbiri donmez; tasima engel degildir', () => {
  const mk = () => {
    const x = scene();
    const c = x.cmd({ title: 'HQ' });
    const u = [1, 2].map((i) => x.unit({ title: `B${i}`, commandId: c.id }));
    x.put(c, ...u);
    x.setFaction(c.id, x.G);
    return { x, c: c.id, u: u.map((i) => i.id) };
  };
  const a = mk();
  a.x.edit(a.u[0], { factionId: undefined }, a.x.desk2);
  const was = ser(a.x.s.items);
  const h = a.x.undo();
  assert.deepEqual([h.dropped, whys(h)], [true, ['changed']]);
  assert.equal(ser(a.x.s.items), was);
  const b = mk();
  b.x.edit(b.u[0], { geometry: pt(50, 50), updatedAt: 70 }, b.x.desk2);
  assert.equal(b.x.undo().skippedCount, 0);
  assert.deepEqual([b.x.it(b.u[0]).factionId, b.x.it(b.u[0]).geometry.coordinates, b.x.link(b.u[0])], [b.x.F, [50, 50], b.c]);
  // sonradan baglanan birlik: taraf geri donerse kopardi
  const c = mk();
  const late = c.x.unit({ title: 'Geç', factionId: c.x.G });
  c.x.put(late);
  c.x.assign([late.id], c.c, c.x.desk2);
  const k = c.x.undo();
  assert.deepEqual([k.dropped, k.skipped.map((y) => [y.why, y.linked])], [true, [['inUse', 1]]]);
  assert.equal(c.x.it(c.u[0]).factionId, c.x.G);
});

test('9.1: command:create, assign ve dissolve bolunmez degildir', () => {
  const x = scene();
  const c = x.cmd({ title: 'HQ' });
  const u = [1, 2].map((i) => x.unit({ title: `B${i}` }));
  x.put(c, ...u);
  x.create({ id: u[0].id, command: { level: 'army' } }, [u[1].id]);
  x.assign([u[1].id], c.id, x.desk2);
  const h = x.undo();
  assert.deepEqual([h.applied, whys(h), x.it(u[0].id).command, x.link(u[1].id)], [1, ['changed'], undefined, c.id]);
});

// ---------------------------------------------------------------- 9.4 acan yon

const sees = (x, p, id) => { const it = x.it(id); return matchesVisibility(effectiveVisibility(it, x.s.layers.find((l) => l.id === it.layerId)), p); };

test('9.4: bagla + goster, geri al, girisi baska tarafa tasi, ileri al: giris gormez; gizleyen yon her zaman uygulanir', () => {
  const x = scene();
  const c = x.cmd({ title: 'HQ' });
  const u = [x.unit({ title: 'B1' }), x.unit({ title: 'B2' })];
  x.put(c, ...u);
  x.assign([u[0].id, u[1].id], c.id, { reveal: { [u[0].id]: { visibility: custom(x.own.id) }, [c.id]: { visibility: custom(x.own.id) } } });
  x.set(c.id, { visibility: custom(x.own.id) });
  const st = x.last();
  assert.deepEqual(st.deps.map((d) => d.id), [x.F]);
  assert.equal(sees(x, x.own, u[0].id), true);
  x.undo();
  assert.equal(sees(x, x.own, u[0].id), false);
  x.link2(x.F, [x.foe.id]);
  x.link2(x.G, [x.own.id]);
  const r = x.redo();
  assert.deepEqual([r.applied, whys(r)], [1, ['widened']]);
  assert.equal(sees(x, x.own, u[0].id), false, 'giris gormez');
  assert.deepEqual([x.link(u[0].id), x.link(u[1].id)], ['', c.id], 'yalniz acan kayit atlanir');
  // gizleyen yon: taraflar degisse de geri alinir
  const y = scene();
  const yc = y.cmd({ title: 'HQ' });
  const yu = y.unit();
  y.put(yc, yu);
  y.assign([yu.id], yc.id, { reveal: { [yu.id]: { visibility: custom(y.own.id) } } });
  y.link2(y.F, []);
  assert.equal(y.undo().skippedCount, 0);
  assert.equal(sees(y, y.own, yu.id), false);
});

test('9.4: dort turde de; taraflar ayniysa ileri al olagan; dosyadan yuklenince de', () => {
  const run = {
    'command:create': (x, u, v) => x.create({ id: u, command: { level: 'army' }, visibility: v }, [], { reveal: { [u]: {} } }),
    'command:assign': (x, u, v) => { const c = x.cmd(); x.put(c); x.assign([u], c.id, { reveal: { [u]: { visibility: v } } }); },
    'unit:split': (x, u, v) => x.split(u, 3, { reveal: { visibility: v } }),
    'unit:merge': (x, u, v) => { const b = x.unit(); x.put(b); x.merge([u, b.id], u, { reveal: { visibility: v } }); },
  };
  for (const [kind, fn] of Object.entries(run)) {
    for (const moved of [false, true]) {
      const x = scene();
      const u = x.unit({ title: 'B1' });
      x.put(u);
      fn(x, u.id, custom(x.own.id));
      assert.deepEqual(x.last().deps && x.last().deps.map((d) => d.id), [x.F], kind);
      assert.equal(sees(x, x.own, u.id), true, kind);
      x.undo();
      assert.equal(sees(x, x.own, u.id), false, kind);
      if (moved) x.link2(x.F, [x.foe.id]);
      x.reload();
      const r = x.redo();
      assert.equal(r.skippedCount > 0, moved, kind);
      assert.equal(sees(x, x.own, u.id), !moved, `${kind} ${moved}`);
      if (moved && kind.startsWith('unit:')) assert.equal(r.dropped, true, `${kind}: bolunmez`);
    }
  }
});

test('9.4: forcesFor kimligi de acan yondur; tahminden kesine cikaran (intel listesinden dusuren) ileri al da', () => {
  const x = scene();
  const c = x.cmd();
  const u = x.unit({ forcesHidden: true, visibility: custom(x.own.id) });
  x.put(c, u);
  x.assign([u.id], c.id, { reveal: { [u.id]: { forcesFor: { profiles: [x.own.id], groups: [] } } } });
  x.undo();
  assert.equal(x.it(u.id).forcesFor, undefined);
  x.link2(x.F, [x.foe.id]);
  assert.deepEqual(whys(x.redo()), ['widened']);
  assert.equal(x.it(u.id).forcesFor, undefined);
  const y = scene();
  const yc = y.cmd();
  const yu = y.unit({ visibility: custom(y.own.id), intel: { profiles: [y.own.id], groups: [] } });
  y.put(yc, yu);
  y.assign([yu.id], yc.id, { reveal: { [yu.id]: { intel: undefined } } });
  y.undo();
  assert.deepEqual(y.it(yu.id).intel.profiles, [y.own.id]);
  y.link2(y.F, [y.foe.id]);
  assert.deepEqual(whys(y.redo()), ['widened']);
  assert.deepEqual(y.it(yu.id).intel.profiles, [y.own.id], 'kesin sayiya cikmaz');
});

test('9.4: gosterilmeyen adim taraf bagi tasimaz; yeni dogan ozel gorunurluklu komutanlik tasir (ileri al dusmana dogurmaz)', () => {
  const x = scene();
  const c = x.cmd();
  const u = x.unit();
  x.put(c, u);
  x.assign([u.id], c.id);
  assert.equal(x.last().deps, undefined);
  x.split(x.put(x.unit())[0], 2);
  assert.equal(x.last().deps, undefined);
  const n = x.cmd({ title: 'Yeni', visibility: custom(x.own.id) });
  x.create(n, []);
  assert.deepEqual(x.last().deps.map((d) => d.id), [x.F]);
  x.undo();
  x.link2(x.F, [x.foe.id]);
  assert.deepEqual([whys(x.redo()), x.it(n.id)], [['widened'], null]);
});

test('9.4: ikon ile son bilinen konum isareti birlikte geri gelir; biri atlanirsa oteki de', () => {
  const build = () => {
    const x = scene();
    const c = x.cmd();
    const u = x.unit();
    x.put(c, u);
    x.s.lastSeen = [mark(x, u.id, x.own.id)];
    x.raw('command:assign', (s) => {
      x.set(u.id, { commandId: c.id, visibility: custom(x.own.id) });
      delete s.lastSeen;
    }, { target: c.id, op: { reveal: { key: 'x' } } });
    return { x, u: u.id, c: c.id };
  };
  const a = build();
  assert.equal(a.x.undo().skippedCount, 0);
  assert.deepEqual([a.x.s.lastSeen.length, a.x.it(a.u).visibility.mode, a.x.link(a.u)], [1, 'inherit', '']);
  a.x.redo();
  assert.deepEqual([(a.x.s.lastSeen || []).length, a.x.link(a.u)], [0, a.c]);
  const b = build();
  b.x.edit(b.u, { visibility: custom(b.x.own.id, b.x.foe.id) }, b.x.desk2);
  const h = b.x.undo();
  assert.deepEqual([h.dropped, (b.x.s.lastSeen || []).length], [true, 0], 'ikon atlaninca isaret de');
});

test('9.4: gosteren birlestirmenin geri alinmasi gizleyen yondur: taraflar degisse de yutulan birlik geri gelir', () => {
  const x = scene();
  const a = x.unit({ title: 'A' });
  const b = x.unit({ title: 'B' });
  x.put(a, b);
  x.merge([a.id, b.id], a.id, { reveal: { visibility: custom(x.own.id) } });
  x.link2(x.F, [x.foe.id]);
  assert.equal(x.undo().skippedCount, 0);
  assert.deepEqual([sees(x, x.own, a.id), x.total()], [false, 2000]);
  assert.equal(x.redo().dropped, true);
  assert.equal(x.total(), 2000);
});

// ---------------------------------------------------------------- 9.8, 9.9

test('9.8: reddedilen bolunmez adim onceki adimlari kilitlemez; engelleyenler sirayla yanitta', () => {
  const { x, id } = army();
  x.edit(id, { title: 'Yeni Ordu' });
  const { ids } = x.split(id, 10);
  for (const p of ids.slice(0, 5)) x.edit(p, { status: 'damaged' }, x.desk2);
  const h = x.undo();
  assert.deepEqual([h.dropped, h.skippedCount, h.skipped.slice(0, 3).map((k) => k.name)], [true, 5, ['Yeni Ordu 1', 'Yeni Ordu 2', 'Yeni Ordu 3']]);
  assert.equal(x.info().undo, 1);
});

test('9.8: 200 parca x 60 satir bolme adimi tek adim tavaninin icindedir (aciklama parcaya kopyalanmaz)', () => {
  const x = scene();
  const rows = (n) => Array.from({ length: 60 }, (_, i) => ({ typeId: `u_tur${String(i).padStart(5, '0')}`, count: n }));
  const src = x.unit({ forces: rows(100000), description: 'a'.repeat(5000) });
  x.put(src);
  const parts = Array.from({ length: 200 }, (_, i) => x.unit({ title: `P${i}`, commandId: src.id, forces: rows(500) }));
  const rec = x.raw('unit:split', () => { x.set(src.id, { forces: undefined, command: { level: 'army' } }); x.put(...parts); }, { target: src.id });
  assert.equal(rec.queued, true);
  assert.ok(x.last().bytes < HISTORY_STEP_BYTES / 2, String(x.last().bytes));
});

test('9.9: dosyadan yuklenen gecmiste alti tur okunur; iki yonde uygulanir, toplam ve baglar ayni', () => {
  for (const kind of KINDS) {
    const x = scene();
    const c = x.cmd({ title: 'HQ' });
    const k = x.cmd({ title: 'Alt', commandId: c.id });
    const u = [1, 2, 3].map((i) => x.unit({ title: `B${i}`, commandId: i < 3 ? k.id : undefined }));
    x.put(c, k, ...u);
    const was = ser(x.s.items);
    if (kind === 'unit:split') x.split(u[2].id, 3);
    else if (kind === 'unit:merge') x.merge([u[0].id, u[1].id], u[0].id);
    else if (kind === 'command:create') x.create(x.cmd({ title: 'Yeni' }), [u[2].id]);
    else if (kind === 'command:assign') x.assign([u[2].id], c.id);
    else if (kind === 'command:dissolve') x.dissolve(k.id, { children: 'parent', removeItem: true });
    else x.setFaction(c.id, x.G);
    const now = ser(x.s.items);
    assert.notEqual(now, was, kind);
    x.reload();
    assert.equal(x.info().undo, 1, kind);
    assert.equal(x.undo().skippedCount, 0, kind);
    assert.deepEqual(JSON.parse(ser(x.s.items)), JSON.parse(was), kind);
    x.reload();
    assert.equal(x.redo().skippedCount, 0, kind);
    assert.deepEqual(JSON.parse(ser(x.s.items)), JSON.parse(now), kind);
  }
});

test('9.9: v24 dosyasi (links ve yeni alan yok) acilir ve ayni metinle yazilir', () => {
  const x = scene();
  const u = x.unit({ title: 'A' });
  x.put(u);
  x.edit(u.id, { title: 'B' });
  const text = x.history.dump(x.s).text;
  assert.equal(text.includes('links'), false, 'bag tasimayan adimda alan yok');
  x.reload();
  x.hist('undo');
  x.hist('redo');
  assert.equal(x.it(u.id).title, 'B');
  assert.ok(text.includes(TAB));
});

test('9.9: geri alinan adimda olmayan girise ait forcesFor kimligi yazilmaz (intel ile ayni kural)', () => {
  const x = scene();
  const u = x.unit({ forcesHidden: true, forcesFor: { profiles: [x.own.id, x.foe.id], groups: ['g_yokyok1'] } });
  x.put(u);
  x.edit(u.id, { forcesFor: undefined, title: 'Yeni' });
  x.s.profiles = x.s.profiles.filter((p) => p.id !== x.foe.id);
  assert.equal(x.undo().skippedCount, 0);
  assert.deepEqual(x.it(u.id).forcesFor, { profiles: [x.own.id], groups: [] });
  const y = scene();
  const v = y.unit({ forcesHidden: true, forcesFor: { profiles: [y.foe.id], groups: [] } });
  y.put(v);
  y.edit(v.id, { forcesFor: undefined });
  y.s.profiles = y.s.profiles.filter((p) => p.id !== y.foe.id);
  y.undo();
  assert.equal('forcesFor' in y.it(v.id), false);
});
