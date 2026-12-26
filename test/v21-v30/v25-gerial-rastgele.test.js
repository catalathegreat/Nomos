// SPEC-v25 9.5 degismezi ve 11.2: rastgele iki masa (kurgusal Model BM kriz haritasi; zararsiz egitim yazilimi). Her geri al ve
// ileri aldan sonra pruneLinks AYNI diziyi doner (test/v25-gerial-ortak.js checkLinks, uzlastirma olmadan); bolme, birlestirme ve
// taraf degistirmede toplam birim hicbir sirada artmaz ya da azalmaz; gecmis ara sira dosyadan yuklenir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scene, pt, custom, checkLinks, patched } from '../yardimcilar/v25-gerial-ortak.js';
import { linkProblems, isCommand, commandIndex, descendantsOf, COMMAND_DEPTH_MAX } from '../../shared/command.js';

function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

function play(seed, { steps = 120, remove = false, deep = 0 } = {}) {
  const r = rng(seed);
  const x = scene();
  const int = (n) => Math.floor(r() * n);
  const one = (list) => list[int(list.length)];
  const some = (list, k) => [...list].sort(() => r() - 0.5).slice(0, k);
  for (let i = 0; i < 10; i++) x.put(x.unit({ title: `B${i}`, factionId: i % 4 === 3 ? x.G : x.F, forces: [{ typeId: 'u_piyade1', count: 100 + int(900) }] }));
  for (let i = 0; i < 4; i++) x.put(x.cmd({ title: `HQ${i}`, factionId: i === 3 ? x.G : x.F }));
  let up;
  for (let i = 0; i < deep; i++) { const c = x.cmd({ title: `Z${i}`, commandId: up }); x.put(c); up = c.id; }
  const total = x.total();
  const stat = { undo: 0, dropped: 0, skipped: 0, lost: 0, linked: 0 };
  for (let n = 0; n < steps; n++) {
    const by = r() < 0.5 ? x.admin : x.admin2;
    const items = x.s.items;
    const cmds = items.filter(isCommand);
    const k = r();
    if (k < 0.34) {
      const h = x.hist(r() < 0.65 ? 'undo' : 'redo', { by });
      if (!h.empty) {
        stat.undo++;
        if (h.dropped) stat.dropped++;
        stat.skipped += h.skippedCount;
        stat.lost += h.lostLinks || 0;
        stat.linked += h.skipped.filter((y) => y.linked).length;
      }
    } else if (k < 0.54) {
      const target = cmds.length && r() < 0.85 ? one(cmds).id : null;
      const ids = some(items, 1 + int(4)).map((i) => i.id).filter((id) => id !== target);
      if (ids.length && !linkProblems(x.s, ids, target)) {
        const reveal = r() < 0.3 ? { [ids[0]]: { visibility: custom(x.own.id) } } : {};
        x.assign(ids, target, { by, reveal });
      }
    } else if (k < 0.62) {
      const it = one(items);
      if (it && !isCommand(it)) {
        const members = some(items.filter((i) => i.factionId === it.factionId && i.id !== it.id && !isCommand(i)), int(3)).map((i) => i.id);
        x.create({ id: it.id, command: { level: 'corps' } }, members.filter((m) => !linkProblems({ items: x.s.items.map((i) => (i.id === it.id ? { ...i, command: { level: 'corps' } } : i)) }, [m], it.id)), { by });
      } else {
        const c = x.cmd({ title: `Yeni${n}` });
        const members = some(items.filter((i) => i.factionId === x.F && !isCommand(i)), 2).map((i) => i.id);
        if (members.length) x.create(c, members, { by });
      }
    } else if (k < 0.70 && cmds.length) {
      x.dissolve(one(cmds).id, { by, children: r() < 0.5 ? 'parent' : 'free', removeItem: remove && r() < 0.4 });
    } else if (k < 0.75 && cmds.length) {
      const c = one(cmds);
      x.setFaction(c.id, c.factionId === x.F ? x.G : x.F, { by });
    } else if (k < 0.82) {
      const src = one(items.filter((i) => (i.forces || []).some((f) => f.count >= 4)));
      if (src) x.split(src.id, 2 + int(3), { by });
    } else if (k < 0.89) {
      const a = one(items);
      const rest = a ? some(items.filter((i) => i.factionId === a.factionId && i.id !== a.id), 1 + int(2)) : [];
      if (a && rest.length && [a, ...rest].some((i) => i.forces)) {
        const gone = new Set(rest.map((i) => i.id));
        let up2 = a.commandId;
        for (let g = 0; up2 && gone.has(up2) && g < 20; g++) up2 = (x.it(up2) || {}).commandId;
        const lvl = a.command || (rest.find((i) => i.command) || {}).command;
        x.merge([a.id, ...gone], a.id, { by, patch: { command: lvl, commandId: up2 === a.id ? undefined : up2 } });
      }
    } else if (k < 0.96 || !remove) {
      const it = one(items);
      if (it) {
        x.edit(it.id, one([{ geometry: pt(int(50), int(50)), updatedAt: n + 100 }, { title: `T${n}`, updatedAt: n + 100 }, { status: 'damaged' },
          { factionId: it.factionId === x.F ? x.G : x.F }, ...(isCommand(it) ? [{ command: { level: 'brigade' } }] : [])]), { by });
      }
    } else if (items.length) {
      x.del(some(items, 1 + int(3)).map((i) => i.id), { by });
    }
    checkLinks(x.s, `tohum ${seed} adim ${n}`);
    if (!remove) assert.equal(x.total(), total, `tohum ${seed} adim ${n}: toplam`);
    const ids = new Set(x.s.items.map((i) => i.id));
    assert.equal(ids.size, x.s.items.length, `tohum ${seed} adim ${n}: yinelenen kimlik`);
    if (r() < 0.03) x.reload();
  }
  return stat;
}

const sum = (list) => list.reduce((a, b) => Object.fromEntries(Object.keys(a).map((k) => [k, a[k] + b[k]])));

test('9.5, 11.2: rastgele iki masa; baglar hep gecerli, toplam birim hic degismez (bol, birlestir, bagla, kur, kaldir, taraf)', () => {
  const stat = sum(Array.from({ length: 250 }, (_, i) => play(1000 + i)));
  assert.ok(stat.undo > 5000 && stat.dropped > 200 && stat.skipped > 500, JSON.stringify(stat));
  assert.ok(stat.linked > 20, `9.6 gercekten denendi ${JSON.stringify(stat)}`);
});

test('9.5: silmeli rastgele iki masa; baglar hep gecerli, geri gelmeyen baglar sayilir', () => {
  const stat = sum(Array.from({ length: 250 }, (_, i) => play(5000 + i, { remove: true })));
  assert.ok(stat.undo > 5000 && stat.lost > 20, JSON.stringify(stat));
});

test('9.5: derin zincirli rastgele iki masa (derinlik siniri zorlanir)', () => {
  const stat = sum(Array.from({ length: 150 }, (_, i) => play(9000 + i, { remove: true, deep: COMMAND_DEPTH_MAX })));
  assert.ok(stat.undo > 2000, JSON.stringify(stat));
});

test('11.2: tek masa; n adim geri al, n adim ileri al: her durum birebir doner', () => {
  for (let seed = 1; seed <= 60; seed++) {
    const r = rng(seed * 77);
    const x = scene();
    const int = (n) => Math.floor(r() * n);
    for (let i = 0; i < 8; i++) x.put(x.unit({ title: `B${i}`, forces: [{ typeId: 'u_piyade1', count: 100 + int(900) }] }));
    for (let i = 0; i < 3; i++) x.put(x.cmd({ title: `HQ${i}` }));
    const snap = () => JSON.stringify(x.s.items.map((i) => Object.fromEntries(Object.entries(patched(i, {})).sort())));
    const states = [snap()];
    for (let n = 0; n < 15; n++) {
      const items = x.s.items;
      const cmds = items.filter(isCommand);
      const before = snap();
      const pick = items[int(items.length)];
      const c = cmds[int(cmds.length)];
      const k = int(6);
      if (k === 0 && c && !linkProblems(x.s, [pick.id], c.id) && pick.id !== c.id) x.assign([pick.id], c.id);
      else if (k === 1 && pick.forces) x.split(pick.id, 3);
      else if (k === 2 && c) x.dissolve(c.id, { children: 'parent', removeItem: r() < 0.5 && !c.forces });
      else if (k === 3 && c) x.setFaction(c.id, c.factionId === x.F ? x.G : x.F);
      else if (k === 4) x.del([pick.id]);
      else if (k === 5 && c && descendantsOf(commandIndex(items), c.id).length) x.merge([c.id, ...descendantsOf(commandIndex(items), c.id, { commands: false }).filter((i) => i.commandId === c.id).map((i) => i.id)], c.id);
      if (snap() !== before) states.push(snap());
    }
    const n = states.length - 1;
    assert.equal(x.info().undo, n, `tohum ${seed}`);
    for (let i = n - 1; i >= 0; i--) { assert.equal(x.undo().skippedCount, 0, `tohum ${seed}`); assert.equal(snap(), states[i], `tohum ${seed} geri ${i}`); }
    x.reload();
    for (let i = 1; i <= n; i++) { assert.equal(x.redo().skippedCount, 0, `tohum ${seed}`); assert.equal(snap(), states[i], `tohum ${seed} ileri ${i}`); }
  }
});
