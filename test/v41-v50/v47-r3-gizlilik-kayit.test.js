// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Birlesik v47'nin capraz sinamasi: gizlilik ve geri al dosyasi
// (docs/denetim/v47-2026-12-19/capraz-r3.md). Butun rakamlar komitenin kurgusudur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { army, battle, country, delegate, unit } from '../yardimcilar/v41-s-ortak.js';
import { box } from '../yardimcilar/v46-toprak-ortak.js';
import { applyOp } from '../../server/ops.js';
import { buildFullState, captureState, computeViewerPatches } from '../../server/realtime.js';
import { captureHistory, createHistory } from '../../server/undo.js';
import { wireContext } from '../../server/state-wire.js';
import { filterStateFor } from '../../shared/visibility.js';
import { PUBLIC_VIEWER } from '../../shared/public-viewer.js';

const ADM = { mode: 'admin', allowedProfiles: [], allowedGroups: [] };
const copy = (x) => JSON.parse(JSON.stringify(x));

// Kuzey'in birligi kayip verdi; payer: tarafin baglandigi ulke
function fought() {
  const c = country('middle');
  country('middle', { id: 'SYR', c });
  const [a, b] = [army(c, 'TUR', 'Kuzey'), army(c, 'SYR', 'Guney')];
  c.act('faction:relation', { a, b, relation: 'hostile' });
  c.act('layer:update', { id: c.s.layers[0].id, patch: { visibility: { mode: 'public' } } });
  const at = unit(c, a, 20000, [35, 39]);
  const bt = unit(c, b, 20000, [35.02, 39]);
  const own = delegate(c, 'kuzeyli');
  const mate = delegate(c, 'arkadas');
  c.act('faction:update', { id: a, patch: { parties: { profiles: [own.id, mate.id], groups: [] } } });
  const play = (profiles) => c.act('gov:update', { id: 'TUR', patch: { delegation: { profiles, groups: [] } } }); // taraf baglaninca girisleri kendiliginden delegasyona yazilir
  play([]);
  const apply = () => c.act('battle:apply', { id: battle(c, [at], [bt], { [at]: { killed: 1000, wounded: 0, captured: 0 }, [bt]: { killed: 100, wounded: 0, captured: 0 } }, { apply: false }).id });
  const seen = (p, ctx) => filterStateFor(buildFullState(c.s), p, ctx).items.find((x) => x.id === at);
  return { c, a, at, own, mate, play, apply, seen };
}

test('kaybin tutari tarafin gizli bagini ele vermez: bagli oldugu ulkeyi oynamayan giris okumaz; delegasyona girince yamayla gelir, cikinca gider', () => {
  const { c, at, own, mate, play, apply, seen } = fought();
  apply();
  assert.equal(seen(own).ours, true);
  assert.equal('tollView' in seen(own), false, 'tarafin ulkesini yalniz masa biliyor');
  const step = (profiles) => {
    const before = captureState(c.s);
    const res = play(profiles);
    return computeViewerPatches(c.s, before, res, [[own, {}]])[0].items.upsert.find((x) => x.id === at);
  };
  const { cost } = c.s.items.find((x) => x.id === at).toll;
  assert.equal(step([own.id]).tollView.cost, cost);
  assert.equal('tollView' in seen(mate), false, 'ayni tarafin delegasyonda olmayan girisi');
  const ctx = wireContext(buildFullState(c.s)); // paylasilan kopya da kisiye gore
  for (const p of [mate, own, mate]) assert.equal('tollView' in seen(p, ctx), p === own);
  assert.equal('tollView' in step([]), false);
});

test('taraf gizli bir ulkeye bagliysa birligin kaybi o ulkenin parasini soylemez, delegasyonunda olsa bile', () => {
  const { c, a, own, apply, seen } = fought();
  const id = c.act('item:create', { item: { type: 'polygon', kind: 'state', layerId: c.s.layers[0].id, title: 'Gizli', visibility: ADM, geometry: box(60, 10, 62, 12) } }).data.item.id;
  c.act('gov:setup', { list: [{ id, kind: 'middle', currency: 'XAF' }] });
  c.act('gov:update', { id, patch: { delegation: { profiles: [own.id], groups: [] } } });
  c.act('faction:update', { id: a, patch: { country: id } });
  apply();
  assert.equal(c.s.items.find((x) => x.factionId === a).toll.code, 'XAF');
  assert.equal(JSON.stringify(filterStateFor(buildFullState(c.s), own)).includes('XAF'), false);
  c.act('item:update', { id, patch: { visibility: { mode: 'public' } } });
  assert.equal(seen(own).tollView.code, 'XAF', 'ulkeyi gorunce okur');
});

test('gizli ulkeler arasi odeme, dis destek, yaptirim ve gizli birligin teslimi: hicbir izleyicinin kopyasi oynamaz, yama gitmez', () => {
  const c = country('middle');
  const layerId = c.act('layer:create', { layer: { name: 'Katman', visibility: { mode: 'public' } } }).data.layer.id;
  const [x, y] = [0, 1].map((i) => c.act('item:create', { item: { type: 'polygon', kind: 'state', layerId, title: `Gizli ${i}`, visibility: ADM, geometry: box(60 + 10 * i, 10, 62 + 10 * i, 12) } }).data.item.id);
  c.act('gov:setup', { list: [{ id: x, kind: 'middle', currency: 'XAF' }, { id: y, kind: 'rich', currency: 'XOF' }] });
  const [a, b] = [army(c, 'TUR', 'Kuzey'), army(c, x, 'Guney')];
  c.act('session:update', { patch: { settings: { gameDate: '2026-03-01' } } });
  const me = unit(c, b, 3000, [61, 11], { title: 'Kale', cutOff: true, visibility: ADM });
  c.act('session:update', { patch: { settings: { gameDate: '2026-05-10' } } });
  const eyes = [delegate(c, 'kuzeyli'), delegate(c, 'oteki'), PUBLIC_VIEWER];
  c.act('faction:update', { id: a, patch: { parties: { profiles: [eyes[0].id], groups: [] } } });
  c.act('gov:update', { id: 'TUR', patch: { delegation: { profiles: [eyes[0].id], groups: [] } } });
  const views = () => eyes.map((p) => { const { session, ...v } = filterStateFor(buildFullState(c.s), p); return JSON.stringify([v, { ...session, rev: 0, updatedAt: 0 }]); });
  const was = views();
  for (const [kind, p] of [
    ['gov:pay', { from: x, to: y, amount: 5e8, cur: 'USD', mode: 'grant' }],
    ['gov:pay', { from: y, to: x, amount: 5e8, cur: 'XOF', mode: 'loan', rate: 5, due: '2027-01-01' }],
    ['gov:tie', { a: x, b: y, type: 'sanction', on: true }],
    ['unit:surrender', { id: me, to: a }],
    ['faction:prisoners', { id: a, factionId: b, count: 0, to: me }],
  ]) {
    const before = captureState(c.s);
    const res = c.act(kind, p);
    assert.deepEqual(views(), was, kind);
    assert.deepEqual(computeViewerPatches(c.s, before, res, eyes.slice(0, 2).map((e) => [e, {}])).filter(Boolean), [], `${kind}: yama`);
  }
  assert.ok(c.s.items.some((i) => i.id === me), 'birlik geri dondu');
});

test('geri al dosyasinda gorenler listesi bozuksa (null) adim sirayi kilitlemez', () => {
  const c = country('middle');
  const TAB = 'sekmeAnahtari_v47r32';
  let clock = 1e6;
  const go = (h, s, kind, p = {}) => {
    const before = captureHistory(s, captureState(s));
    const res = applyOp(s, s.profiles[0], { kind, ...p }, kind.startsWith('history:') ? { history: h.forTab(s, s.profiles[0], TAB) } : {});
    h.record(s, { profile: s.profiles[0], tab: TAB, op: { kind, ...p }, res, before, now: (clock += 5000) });
    return res;
  };
  delegate(c, 'bakan');
  const layerId = c.act('layer:create', { layer: { name: 'Katman', visibility: { mode: 'public' } } }).data.layer.id;
  const h = createHistory();
  const { id } = go(h, c.s, 'item:create', { item: { type: 'marker', layerId, title: 'Bir', visibility: ADM, geometry: { type: 'Point', coordinates: [35, 39] } } }).data.item;
  go(h, c.s, 'item:update', { id, patch: { title: 'Iki' } });
  const doc = JSON.parse(h.dump(c.s).text);
  const [first, last] = doc.queues[0].undo;
  for (const e of last.ents) { assert.ok('seeB' in e); e.seeB = null; }
  assert.ok(first);
  const s = copy(c.s);
  const disk = createHistory({ load: () => doc });
  go(disk, s, 'history:undo');
  assert.equal(s.items.find((x) => x.id === id).title, 'Bir');
  go(disk, s, 'history:undo');
  assert.equal(s.items.some((x) => x.id === id), false);
});
