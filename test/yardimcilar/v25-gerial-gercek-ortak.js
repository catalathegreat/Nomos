// SPEC-v25 9 testlerinin GERCEK islemli sahnesi (server/ops.js, server/ops-units.js; kurgusal Model BM kriz haritasi; zararsiz egitim
// yazilimi). Test dosyasi degildir. Geri al ve ileri al applyOp'tan gecer; 9.5 degismezi uzlastirmadan ONCE denetlenir.
import assert from 'node:assert/strict';
import { applyOp, newSessionData, makeProfile, upgradeSession } from '../../server/ops.js';
import { captureState, buildFullState } from '../../server/realtime.js';
import { createHistory, captureHistory } from '../../server/undo.js';
import { filterStateFor } from '../../shared/visibility.js';
import { revealPlan, commandIndex, descendantsOf } from '../../shared/command.js';
import { unitStamp } from '../../shared/units-split.js';
import { mergeExposure } from '../../shared/units-merge.js';
import { checkLinks, ser, pt, TAB, TAB2 } from './v25-gerial-ortak.js';

const HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
export const canon = (v) => (Array.isArray(v) ? v.map(canon)
  : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon(v[k])])) : v);
export const byId = (l) => [...(l || [])].sort((a, b) => (a.id < b.id ? -1 : 1));
// Ogelerin sirasiz, anahtar sirasiz hali
export const snap = (s, skip = []) => ser(byId(s.items).map((i) => { const y = { ...i }; for (const k of skip) delete y[k]; return canon(y); }));
export function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export function realScene({ limits = {} } = {}) {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: HASH });
  const admin2 = makeProfile({ username: 'masa2', displayName: 'İkinci Masa', role: 'admin', passHash: HASH });
  const own = makeProfile({ username: 'kuzey', displayName: 'Kuzey', role: 'delegate', passHash: HASH });
  const foe = makeProfile({ username: 'guney', displayName: 'Güney', role: 'delegate', passHash: HASH });
  let s = newSessionData({ name: 'Geri al', admin });
  s.profiles.push(admin2, own, foe);
  let history = createHistory(limits);
  let clock = 1_000_000;
  let saved = null;
  const tabOf = (by) => (by.id === admin2.id ? TAB2 : TAB);
  const act = (kind, payload = {}, by = admin, ctx = {}) => {
    const before = captureHistory(s, captureState(s));
    const res = applyOp(s, by, { kind, ...payload }, ctx);
    const recorded = history.record(s, { profile: by, tab: tabOf(by), op: { kind, ...payload }, res, before, now: (clock += 5000) });
    return { ...res.data, res, recorded };
  };
  const x = {
    get s() { return s; },
    get history() { return history; },
    admin, admin2, own, foe, act,
    hist(dir, by = admin) {
      const h = history.forTab(s, by, tabOf(by));
      const run = (d, r, n) => {
        const out = h.run(d, r, n);
        checkLinks(s, `${d} ${out.step ? out.step.action : ''}`);
        return out;
      };
      return act(`history:${dir}`, {}, by, { history: { run, info: h.info } }).history;
    },
    undo: (by) => x.hist('undo', by),
    redo: (by) => x.hist('redo', by),
    it: (id) => s.items.find((i) => i.id === id) || null,
    link: (id) => { const i = s.items.find((y) => y.id === id); return i ? i.commandId || '' : null; },
    stamp: (id) => { const i = s.items.find((y) => y.id === id); return unitStamp(i, s.layers.find((l) => l.id === i.layerId)); },
    see: (p) => filterStateFor(buildFullState(s), s.profiles.find((q) => q.id === p.id)),
    // butun birim: satirlar, onarimda, iyilesen, hava grubu
    total: () => s.items.reduce((a, i) => a + ['forces', 'repairs', 'recovering'].reduce((n, k) => n + (i[k] || []).reduce((b, f) => b + f.count
      + (f.embarked || []).reduce((c, e) => c + e.count, 0), 0), 0), 0),
    info: (by = admin) => history.info(s, by, tabOf(by)),
    reload() {
      const d = history.dump(s);
      if (d) saved = d.text ? JSON.parse(d.text) : null;
      const doc = saved;
      const next = JSON.parse(ser(s));
      upgradeSession(next, () => {});
      s = next;
      history = createHistory({ ...limits, load: () => doc, log: (m) => assert.fail(m) });
    },
  };
  x.F = act('faction:create', { faction: { name: 'Kuzey', color: '#2563eb', parties: { profiles: [own.id], groups: [] } } }).faction.id;
  x.G = act('faction:create', { faction: { name: 'Güney', color: '#f97316', parties: { profiles: [foe.id], groups: [] } } }).faction.id;
  x.L = act('layer:create', { layer: { name: 'Gizli', visibility: { mode: 'admin' } } }).layer.id;
  x.P = act('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).layer.id;
  x.T = act('unitType:create', { unitType: { name: 'Piyade', category: 'infantry' } }).unitType.id;
  x.Z = act('unitType:create', { unitType: { name: 'Tank', category: 'tank' } }).unitType.id;
  x.unit = (o = {}) => act('item:create', { item: { type: 'marker', layerId: x.L, geometry: pt(), title: 'Birlik', factionId: x.F, forces: [{ typeId: x.T, count: 1000 }], ...o } }).item.id;
  x.cmd = (o = {}, p = {}) => act('command:create', { item: { type: 'marker', layerId: x.L, geometry: pt(), title: 'HQ', factionId: x.F, ...o }, level: 'army', ...p }).id;
  x.split = (id, n, by, o = {}) => act('unit:split', {
    id, rows: [{ count: n, pattern: '{ad} {n}', mode: 'equal' }], rest: 'main', keep: 'command', command: { level: 'division' }, spreadKm: 5, expect: x.stamp(id), ...o,
  }, by);
  x.merge = (ids, into, by, o = {}) => act('unit:merge', {
    ids, into, visibility: 'keep', expect: ids.map((id) => ({ id, key: x.stamp(id) })), expose: mergeExposure(s, ids, into, 'keep', {}).key, ...o,
  }, by);
  x.setFaction = (id, factionId, by) => act('command:setFaction', {
    id, factionId, expect: [x.it(id), ...descendantsOf(commandIndex(s.items), id)].map((i) => ({ id: i.id, key: x.stamp(i.id) })),
  }, by);
  x.key = (ids, o = {}) => revealPlan(s, ids, { strength: true, ...o }).key;
  return x;
}
