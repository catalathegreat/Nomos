// SPEC-v25 bolum 9 testlerinin sahnesi (kurgusal Model BM kriz haritasi; zararsiz egitim yazilimi). Test dosyasi degildir.
// Durum elle kurulur: islem taklidi (raw) realtime.js akisinin aynisidir, 1.6 uzlastirmasi (pruneLinks) dahil. Geri al ve ileri al
// dogrudan server/undo.js'ten gecer ve uzlastirma ARADA YOKTUR: 9.5 degismezi (checkLinks) her adimdan sonra burada denetlenir.
import assert from 'node:assert/strict';
import { newSessionData, makeProfile, upgradeSession, emptyChanged } from '../../server/ops.js';
import { captureState } from '../../server/realtime.js';
import { createHistory, captureHistory } from '../../server/undo.js';
import { pruneLinks } from '../../shared/command.js';
import { newId } from '../../shared/schema.js';

const HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
export const TAB = 'gerialSekmesi_00000001';
export const TAB2 = 'gerialSekmesi_00000002';
export const ser = (v) => JSON.stringify(v);
export const pt = (lng = 35.5, lat = 33.9) => ({ type: 'Point', coordinates: [lng, lat] });
export const custom = (...profiles) => ({ mode: 'custom', allowedProfiles: profiles, allowedGroups: [] });

// 9.5 degismezi: geri al ya da ileri alin ardindan uzlastirma hicbir seyi degistirmez (AYNI dizi)
export function checkLinks(s, msg = '9.5 degismezi') {
  const next = pruneLinks(s.items);
  if (next === s.items) return;
  const bad = s.items.filter((it, i) => it !== next[i]).map((it) => `${it.id} -> ${it.commandId}`);
  assert.fail(`${msg}: gecersiz bag ${bad.join(', ')}`);
}

// Parcali yama: undefined deger alani siler
export function patched(it, patch) {
  const out = { ...it, ...patch };
  for (const k of Object.keys(out)) if (out[k] === undefined) delete out[k];
  return ser(out) === ser(it) ? it : out; // islemler de degismeyen ogeyi yenilemez
}

export function scene({ limits = {} } = {}) {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: HASH });
  const admin2 = makeProfile({ username: 'masa2', displayName: 'İkinci Masa', role: 'admin', passHash: HASH });
  const own = makeProfile({ username: 'kuzey', displayName: 'Kuzey', role: 'delegate', passHash: HASH });
  const foe = makeProfile({ username: 'guney', displayName: 'Güney', role: 'delegate', passHash: HASH });
  let s = newSessionData({ name: 'Geri al v25', admin });
  s.profiles.push(admin2, own, foe);
  s.factions = [
    { id: 'f_kuzey1', name: 'Kuzey', color: '#2563eb', order: 0, parties: { profiles: [own.id], groups: [] } },
    { id: 'f_guney1', name: 'Güney', color: '#f97316', order: 1, parties: { profiles: [foe.id], groups: [] } },
  ];
  s.unitTypes = [{ id: 'u_piyade1', name: 'Piyade', category: 'infantry' }, { id: 'u_tank0001', name: 'Tank', category: 'armor' }];
  s.layers = [{ id: 'l_gizli01', name: 'Gizli', order: 0, visibility: { mode: 'admin' } }, ...s.layers];
  let history = createHistory(limits);
  let clock = 1_000_000;
  let saved = null;
  const tabOf = (by) => (by.id === admin2.id ? TAB2 : TAB);
  const x = {
    get s() { return s; },
    get history() { return history; },
    admin, admin2, own, foe, F: 'f_kuzey1', G: 'f_guney1', L: 'l_gizli01',
    desk2: { by: admin2 },
    // islem taklidi: fn(s) durumu degistirir (varlik yerinde degismez), sonra uzlastirma, sonra kayit
    raw(kind, fn, { by = admin, op = {}, target = '', title = '', wait = 5000, reconcile = true } = {}) {
      const before = captureHistory(s, captureState(s));
      fn(s);
      if (reconcile) s.items = pruneLinks(s.items);
      const res = { log: { action: kind, target, title, titleEn: title }, readOnly: false };
      return history.record(s, { profile: by, tab: tabOf(by), op: { kind, ...op }, res, before, now: (clock += wait) });
    },
    // geri al / ileri al; uzlastirmasiz. Iki degismez denetlenir: baglar gecerli kalir (9.5) ve degisen her bag, adimin bekledigi
    // bagdi (baska masanin sonradan verdigi bag silinmez ya da degismez)
    hist(dir, { by = admin } = {}) {
      const r = { changed: emptyChanged(), broad: false };
      const A = dir === 'undo' ? 'after' : 'before';
      const want = new Map(history.steps(s).map((st) => [st, new Map([...(st.links || []).map((l) => [l.id, l[A]]),
        ...st.ents.filter((e) => e.coll === 'items').map((e) => [e.id, e[A] ? e[A].commandId || '' : null])])]));
      const was = new Map(s.items.map((i) => [i.id, i.commandId || '']));
      const out = history.forTab(s, by, tabOf(by)).run(dir, r, (clock += 5000));
      const what = `${dir} ${out.step ? out.step.action : 'bos'}`;
      checkLinks(s, `${what} sonrasi`);
      const done = history.steps(s).find((st) => st.t === clock);
      for (const i of s.items) {
        if (!was.has(i.id) || was.get(i.id) === (i.commandId || '')) continue;
        assert.equal(done && want.get(done).get(i.id), was.get(i.id), `${what}: ${i.id} bagi baskasinin (${was.get(i.id)} -> ${i.commandId || ''})`);
        assert.ok(r.changed.items.has(i.id), `${what}: ${i.id} yamada yok`);
      }
      return { ...out, changed: r.changed };
    },
    undo: (o) => x.hist('undo', o),
    redo: (o) => x.hist('redo', o),
    it: (id) => s.items.find((i) => i.id === id) || null,
    link: (id) => { const i = s.items.find((y) => y.id === id); return i ? i.commandId || '' : null; },
    info: (by = admin) => history.info(s, by, tabOf(by)),
    steps: () => history.steps(s),
    last: () => history.steps(s)[history.steps(s).length - 1],
    // dogrudan durum kurma (siraya yazilmaz)
    put(...items) { s.items = [...s.items, ...items]; return items.map((i) => i.id); },
    set(id, patch) { s.items = s.items.map((i) => (i.id === id ? patched(i, patch) : i)); },
    unit: (o = {}) => patched({
      id: newId('i'), type: 'marker', layerId: x.L, title: 'Birlik', titleEn: '', geometry: pt(), icon: { key: 'zm:inf', color: '#2563eb' }, visibility: { mode: 'inherit' },
      factionId: x.F, forces: [{ typeId: 'u_piyade1', count: 1000 }], createdAt: 1, updatedAt: 1,
    }, o),
    cmd: (o = {}) => x.unit({ title: 'HQ', command: { level: 'army' }, forces: undefined, ...o }),
    // ---- islem taklitleri (SPEC-v25 5.1, 3, 4; kol 1 bicimi: updatedAt yalniz delegenin gordugu alanda oynar)
    edit(id, patch, o = {}) {
      return x.raw(o.kind || 'item:update', () => { x.set(id, patch); }, { target: id, op: { id, patch }, ...o });
    },
    assign(ids, commandId, { reveal = {}, ...o } = {}) {
      return x.raw('command:assign', () => {
        for (const id of ids) x.set(id, { commandId: commandId || undefined, ...(reveal[id] || {}) });
      }, { target: commandId || '', op: { ids, commandId, ...(Object.keys(reveal).length ? { reveal: { key: 'x' } } : {}) }, ...o });
    },
    create(item, members = [], { reveal = {}, ...o } = {}) {
      return x.raw('command:create', () => {
        if (x.it(item.id)) x.set(item.id, item); else x.put(item);
        for (const id of members) x.set(id, { commandId: item.id, ...(reveal[id] || {}) });
      }, { target: item.id, op: { ...(Object.keys(reveal).length ? { reveal: { key: 'x' } } : {}) }, ...o });
    },
    dissolve(id, { children = 'free', removeItem = false, ...o } = {}) {
      return x.raw('command:dissolve', () => {
        const up = children === 'parent' ? x.it(id).commandId : undefined;
        s.items = s.items.map((i) => (i.commandId === id ? patched(i, { commandId: up }) : i));
        if (removeItem) s.items = s.items.filter((i) => i.id !== id); else x.set(id, { command: undefined });
      }, { target: id, ...o });
    },
    setFaction(id, factionId, o = {}) {
      const tree = new Set([id]);
      for (let n = -1; n !== tree.size;) { n = tree.size; for (const i of s.items) if (tree.has(i.commandId)) tree.add(i.id); }
      return x.raw('command:setFaction', () => {
        s.items = s.items.map((i) => (tree.has(i.id) ? patched(i, { factionId, forcesFor: undefined, ...(i.id === id ? { commandId: undefined } : {}) }) : i));
      }, { target: id, ...o });
    },
    // main'i n esit parcaya boler; main komutanlik olur
    split(id, n, { reveal = null, ...o } = {}) {
      const src = x.it(id);
      const total = src.forces.reduce((a, f) => a + f.count, 0);
      const parts = Array.from({ length: n }, (_, i) => x.unit({
        title: `${src.title} ${i + 1}`, commandId: id, forces: [{ typeId: 'u_piyade1', count: Math.floor(total / n) + (i < total % n ? 1 : 0) }], visibility: src.visibility, ...(reveal || {}),
      }));
      const recorded = x.raw('unit:split', () => {
        x.set(id, { forces: undefined, command: { level: 'division' }, updatedAt: 9, ...(reveal || {}) });
        x.put(...parts);
      }, { target: id, op: { id, ...(reveal ? { reveal: { key: 'x' } } : {}) }, ...o });
      return { ids: parts.map((p) => p.id), recorded };
    },
    merge(ids, into, { patch = {}, reveal = null, ...o } = {}) {
      return x.raw('unit:merge', () => {
        const total = ids.reduce((a, id) => a + (x.it(id).forces || []).reduce((b, f) => b + f.count, 0), 0);
        const gone = new Set(ids.filter((id) => id !== into));
        s.items = s.items.filter((i) => !gone.has(i.id)).map((i) => (gone.has(i.commandId) ? patched(i, { commandId: i.id === into ? undefined : into }) : i));
        x.set(into, { forces: [{ typeId: 'u_piyade1', count: total }], updatedAt: 9, ...patch, ...(reveal || {}) });
      }, { target: into, op: { ids, into, ...(reveal ? { reveal: { key: 'x' } } : {}) }, ...o });
    },
    del(ids, o = {}) {
      return x.raw(ids.length > 1 ? 'items:delete' : 'item:delete', () => { s.items = s.items.filter((i) => !ids.includes(i.id)); }, { target: ids[0], ...o });
    },
    total: () => s.items.reduce((a, i) => a + (i.forces || []).reduce((b, f) => b + f.count, 0), 0),
    link2: (fid, profiles) => { s.factions = s.factions.map((f) => (f.id === fid ? { ...f, parties: { profiles, groups: [] } } : f)); },
    // gecmis dosyasi: degismediyse son yazilan (dump null), bossa yok
    doc: () => {
      const d = history.dump(s);
      if (d) saved = d.text ? JSON.parse(d.text) : null;
      return saved;
    },
    // sunucunun kapanip acilmasi: gecmis dosyadan. upgrade false: oturum oldugu gibi kalir (kol 1'in semasi olmadan da calissin)
    reload({ edit = (d) => d, upgrade = false, log = () => {} } = {}) {
      const doc = edit(x.doc());
      const next = JSON.parse(ser(s));
      if (upgrade) upgradeSession(next, () => {});
      s = next;
      history = createHistory({ ...limits, load: () => doc, log });
    },
  };
  return x;
}

export const whys = (h) => h.skipped.map((k) => k.why);
