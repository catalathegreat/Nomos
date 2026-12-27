// Nomos: kurgusal Model BM kriz haritasi (zararsiz masa oyunu). Surum 48'in kollari birlikte (docs/denetim/v48-2026-12-19/capraz-r1.md):
// saklanan ortak kopyalar (D) iki dilli adlarla (A), yaptirimin ikinci yoluyla (B) ve GSYIH'siz kartla (C) bayatlamaz; izleyiciye giden
// yama, hicbir onbellegi paylasmayan taze suzmeyle aynidir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scene, union, PUB } from '../yardimcilar/v46-toprak-ortak.js';
import { makeProfile, applyOp } from '../../server/ops.js';
import { buildFullState, captureState, computeViewerPatches } from '../../server/realtime.js';
import { captureHistory, createHistory } from '../../server/undo.js';
import { wireContext, stateText } from '../../server/state-wire.js';
import { filterStateFor } from '../../shared/visibility.js';

const J = (x) => JSON.parse(JSON.stringify(x));
const TAB = 'sekmeAnahtari_v48r101';

// Islemler geri alinabilir; her islemden sonra her izleyicinin elindeki harita (ilk tam durum + yamalar) taze suzmeyle karsilastirilir
function committee({ countries = ['TUR', 'SYR', 'IRQ'] } = {}) {
  const c = scene({ countries, fill: true });
  const { s } = c;
  const add = (username, role = 'delegate') => { const p = makeProfile({ username, displayName: username, role, passHash: 'x' }); s.profiles.push(p); return p; };
  const [foe, third, watcher] = [add('rakip'), add('ucuncu'), add('gozlem', 'observer')];
  const history = createHistory();
  let clock = 1e6;
  const fresh = (p) => { const x = structuredClone(s); return J(filterStateFor(buildFullState(x), x.profiles.find((q) => q.id === p.id))); };
  const seats = [c.syr, foe, third, watcher].map((p) => ({ p, have: fresh(p), view: { rev: 0, palette: null, layers: null, commands: null, listOrder: null } }));
  const pick = (st) => ({ items: Object.fromEntries(st.items.map(({ updatedAt: _u, ...x }) => [x.id, x])), govs: st.govs || {}, ties: st.session.settings.ties || null }); // eslint-disable-line no-unused-vars
  const act = (kind, payload = {}) => {
    const st = captureState(s);
    const before = captureHistory(s, st);
    const res = applyOp(s, c.admin, { kind, ...payload }, kind.startsWith('history:') ? { history: history.forTab(s, c.admin, TAB) } : {});
    if (!res.readOnly) history.record(s, { profile: c.admin, tab: TAB, op: { kind, ...payload }, res, before, now: (clock += 900000) });
    const patches = computeViewerPatches(s, st, res, seats.map((x) => [x.p, x.view]));
    const full = buildFullState(s);
    const shared = wireContext(full);
    seats.forEach((seat, i) => {
      const want = fresh(seat.p);
      assert.equal(stateText(filterStateFor(full, seat.p, shared)), JSON.stringify(want), `${kind}: ${seat.p.username}, paylasilan tam harita`);
      if (res.broad) { seat.have = want; return; }
      const p = J(patches[i] || {});
      for (const [key, id] of [['items', 'id'], ['govs', 'id']]) {
        for (const x of (p[key] || {}).upsert || []) if (key === 'govs') seat.have.govs = { ...seat.have.govs, [x[id]]: x }; else seat.have.items = [...seat.have.items.filter((y) => y.id !== x.id), x];
        for (const x of (p[key] || {}).remove || []) if (key === 'govs') delete seat.have.govs[x]; else seat.have.items = seat.have.items.filter((y) => y.id !== x);
      }
      if (p.session) seat.have.session = { ...seat.have.session, ...p.session };
      assert.deepEqual(pick(seat.have), pick(want), `${kind}: ${seat.p.username}, yama`);
    });
    return res.data;
  };
  const see = (p) => seats.find((x) => x.p === p).have;
  return { ...c, act, foe, third, watcher, see, undo: () => act('history:undo'), redo: () => act('history:redo') };
}

test('birlik turunun adi degisince, geri alininca ve yinelenince ozetini goren her taraf yeni adi okur: gucu gizli birligi istihbaratla goren ve gemideki hava grubu da', () => {
  const c = committee();
  const type = (name, nameEn, category) => c.act('unitType:create', { unitType: { name, nameEn, category } }).unitType.id;
  const [tank, ship, jet] = [type('Tank', 'Tank EN', 'tank'), type('Uçak gemisi', 'Carrier', 'carrier'), type('Uçak', 'Jet', 'fighter')];
  const party = c.act('faction:create', { faction: { name: 'Rakip', parties: { profiles: [c.foe.id], groups: [] } } }).faction.id;
  const mark = (x) => c.act('item:create', { item: { type: 'marker', layerId: c.layer, title: 'Birlik', geometry: { type: 'Point', coordinates: [36, 35] }, visibility: PUB, ...x } }).item.id;
  const hidden = mark({ forces: [{ typeId: tank, count: 90 }], forcesHidden: true });
  const carrier = mark({ forces: [{ typeId: ship, count: 1, embarked: [{ typeId: jet, count: 20 }] }] });
  c.act('intel:reveal', { itemId: hidden, factionId: party });
  const names = (p, id) => ((c.see(p).items.find((x) => x.id === id) || {}).forcesView || []).flatMap((r) => [r, ...(r.embarked || [])]).map((r) => [r.name, r.nameEn]);
  assert.deepEqual(names(c.foe, hidden), [['Tank', 'Tank EN']]);
  assert.deepEqual(names(c.third, hidden), [], 'acilmayan taraf okumaz');
  for (const [id, item, p, was] of [[tank, hidden, c.foe, [['Tank', 'Tank EN']]], [jet, carrier, c.third, [['Uçak gemisi', 'Carrier'], ['Uçak', 'Jet']]]]) {
    const now = [...was.slice(0, -1), ['Yeni tür', undefined]];
    c.act('unitType:update', { id, patch: { name: 'Yeni tür' } });
    assert.deepEqual(names(p, item), now);
    c.undo();
    assert.deepEqual(names(p, item), was, 'geri al');
    c.redo();
    assert.deepEqual(names(p, item), now, 'yinele');
  }
  assert.deepEqual(names(c.third, hidden), []);
});

test('ikinci yoldan gelen yaptirim, GSYIH\'si silinen kart ve gelir degisimi: saklanan kart bayatlamaz, olcu ve yol kimseye gitmez; geri al ve yinele ayni', () => {
  const c = committee({ countries: ['TUR', 'SYR', 'IRQ', 'GRC'] });
  const join = (from, into) => c.act('country:batch', { steps: [{ kind: 'country:update', code: into, patch: { geometry: union(c.border(into), c.border(from)), visibility: PUB } },
    { kind: 'gov:join', from, into }, { kind: 'country:update', code: from, patch: { hidden: true, visibility: PUB } }] });
  const steps = [
    () => c.act('gov:tie', { a: 'SYR', b: 'GRC', type: 'sanction', on: true }),
    () => c.act('gov:tie', { a: 'TUR', b: 'GRC', type: 'sanction', on: true }),
    () => c.act('gov:update', { id: 'IRQ', set: { 'econ.gdp': null } }),
    () => c.act('gov:update', { id: 'IRQ', set: { baseIncome: Math.round(c.s.govs.IRQ.baseIncome * 1.5) } }),
    () => c.act('session:update', { patch: { settings: { gameDate: '2026-03-15' } } }),
    () => join('SYR', 'IRQ'),
    () => join('TUR', 'IRQ'),
    () => c.act('gov:update', { id: 'IRQ', patch: { secret: ['econ'] } }),
    () => c.act('session:update', { patch: { settings: { gameDate: '2026-05-02' } } }),
    () => c.act('gov:tie', { a: 'IRQ', b: 'GRC', type: 'sanction', on: false }),
  ];
  for (const step of steps) step();
  for (let i = 0; i < steps.length; i++) {
    c.undo();
    if (i === 2) assert.equal((c.s.settings.ties.find((t) => t.a === 'IRQ') || {}).more.length, 1, 'iki yol da kayitta');
  }
  assert.equal(c.s.settings.ties, undefined);
  assert.ok(c.s.govs.IRQ.econ.gdp > 0 && c.s.govs.IRQ.model.anc.inc === undefined);
  for (let i = 0; i < steps.length; i++) {
    c.redo();
    for (const p of [c.syr, c.foe, c.third, c.watcher]) assert.equal(/"(via|more|over|rise|anc|model)":/.exec(JSON.stringify(c.see(p))), null, p.username);
  }
});
