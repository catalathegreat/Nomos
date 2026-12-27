// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v25 5.3, 5.4, 3.7, 11.3: kendi tarafin gorenleri,
// delege agaci, "kendi tarafina goster" plani, tahmin tohumu ve forcesFor (saf islevler).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../../shared/command.js';
import { approxCount, approxOf, filterStateFor, sightOf, viewOfItem } from '../../shared/visibility.js';
import { PUBLIC_VIEWER } from '../../shared/public-viewer.js';
import { normalizeItem, normalizeBattle } from '../../shared/schema.js';
import { sameForDelegates } from '../../server/ops-helpers.js';
import { splitItem } from '../../shared/units-split.js';
import { cleanItemCopy, copyArgs, copyIdsOf, clipArgs, WAR_HISTORY_FIELDS } from '../../public/js/itemcopy.js';

const SECRET = ['command', 'commandId', 'intelSeed', 'forcesFor', 'factionId', 'forces', 'forcesHidden', 'intel', 'visibility', 'editors', 'createdBy', 'parties', 'relation'];
const findSecret = (v, path = '') => {
  if (!v || typeof v !== 'object') return null;
  for (const [k, x] of Object.entries(v)) {
    if (!Array.isArray(v) && SECRET.includes(k)) return `${path}.${k}`;
    const r = findSecret(x, `${path}.${k}`);
    if (r) return r;
  }
  return null;
};
const P = (id, role = 'delegate', groupIds = []) => ({ id, role, groupIds, username: id, displayName: `ad ${id}`, displayNameEn: '' });
const ADM = P('p_masa001', 'admin');
const OWN = P('p_kuzey01');
const OWN2 = P('p_kuzey02');
const MEM = P('p_uyeuye1', 'delegate', ['g_kuzey01']);
const FOE = P('p_guney01');
const BOTH = P('p_ikiyan1');
const OBS = P('p_gozlem1', 'observer');
const LOOSE = P('p_bagsiz1');
const ALL = [ADM, OWN, OWN2, MEM, FOE, BOTH, OBS, LOOSE];
const TYPES = [{ id: 'unt_aaaaaa', name: 'Asker', category: 'infantry' }, { id: 'unt_gggggg', name: 'Gemi', category: 'carrier' }, { id: 'unt_jjjjjj', name: 'Jet', category: 'fighter' }];
const SALT = 'a'.repeat(32);
const vis = (...ids) => ({ visibility: { mode: 'custom', allowedProfiles: ids, allowedGroups: [] } });
const it = (id, extra = {}) => normalizeItem({
  id, type: 'marker', layerId: 'l_gizli01', title: id, factionId: 'f_kuzey01', geometry: { type: 'Point', coordinates: [35, 33] }, createdAt: 1000,
  forces: [{ typeId: 'unt_aaaaaa', count: 1234 }], ...vis(OWN.id, OWN2.id), ...extra,
});
const cmd = (id, extra = {}) => it(id, { command: { level: 'army' }, forces: [], ...extra });
const state = (items, extra = {}) => ({
  session: { id: 's_x', intelSalt: SALT, settings: {} }, items, countries: {}, palette: [], profiles: ALL, groups: [{ id: 'g_kuzey01', name: 'Kabine' }], unitTypes: TYPES,
  layers: [{ id: 'l_gizli01', order: 0, visibility: { mode: 'admin' } }, { id: 'l_acik001', order: 1, visibility: { mode: 'public' } }],
  factions: [{ id: 'f_kuzey01', name: 'Kuzey', parties: { profiles: [OWN.id, OWN2.id, BOTH.id, 'p_silinmis', ADM.id], groups: ['g_kuzey01', 'g_silinmis'] } },
    { id: 'f_guney01', name: 'Guney', parties: { profiles: [FOE.id, BOTH.id, OBS.id], groups: [] } }, { id: 'f_kabine1', name: 'Kabineli', parties: { profiles: [], groups: ['g_kuzey01'] } }, { id: 'f_bosbos1', name: 'Bos' }],
  ...extra,
});
const view = (st, p) => C.commandView(st, p);
const row = (st, p, id) => view(st, p).find((x) => x.id === id);

// ---------------------------------------------------------------- 0.7

test('0.7: ownViewers; dogrudan girisler, yoksa kabineler, yoksa bos; silinmis kimlik ve masa sayilmaz', () => {
  const st = state([]);
  assert.deepEqual(C.ownViewers(st, 'f_kuzey01'), { profiles: [OWN.id, OWN2.id, BOTH.id], groups: [] });
  assert.deepEqual(C.ownViewers(st, 'f_kabine1'), { profiles: [], groups: ['g_kuzey01'] });
  for (const f of ['f_bosbos1', 'f_yok', '', null, undefined]) assert.deepEqual(C.ownViewers(st, f), { profiles: [], groups: [] });
  assert.deepEqual(C.ownViewers(null, 'f_kuzey01'), { profiles: [], groups: [] });
  const onlyAdmin = { ...st, factions: [{ id: 'f_x', parties: { profiles: [ADM.id], groups: ['g_kuzey01'] } }] };
  assert.deepEqual(C.ownViewers(onlyAdmin, 'f_x'), { profiles: [], groups: ['g_kuzey01'] });
});

test('2.1: ownFactionsOf; dogrudan ve kabine uyesi; masa, sunum, bagsiz bos', () => {
  const st = state([]);
  const of = (p) => [...C.ownFactionsOf(st, p)];
  assert.deepEqual([of(OWN), of(MEM), of(BOTH), of(OBS), of(LOOSE), of(ADM), of(PUBLIC_VIEWER), of(null)],
    [['f_kuzey01'], ['f_kuzey01', 'f_kabine1'], ['f_kuzey01', 'f_guney01'], ['f_guney01'], [], [], [], []]);
});

// ---------------------------------------------------------------- 5.4

const tree = () => state([
  cmd('i_ordu001'), cmd('i_kolordu', { command: { level: 'custom', levelText: 'Cephe' }, commandId: 'i_ordu001' }), it('i_birlik1', { commandId: 'i_kolordu' }),
  it('i_birlik2', { commandId: 'i_ordu001' }), it('i_bagsiz1'), cmd('i_dusman1', { factionId: 'f_guney01', ...vis(FOE.id, OWN.id) }), it('i_dbirlik', { factionId: 'f_guney01', commandId: 'i_dusman1', ...vis(FOE.id, OWN.id) }),
]);

test('5.4a, c: kendi tarafi; dusman, oteki taraf, bagsiz, gozlemci, sunum, koalisyon, masa; bagsiz birlik yok; taraf kimligi yok', () => {
  const st = tree();
  assert.deepEqual(view(st, OWN), [{ id: 'i_ordu001', level: 'army', parent: null, units: ['i_birlik2'] },
    { id: 'i_kolordu', level: 'custom', levelText: 'Cephe', parent: 'i_ordu001', units: ['i_birlik1'] }], 'gordugu dusman komutanligi listede yok');
  assert.deepEqual(view(st, FOE), [{ id: 'i_dusman1', level: 'army', parent: null, units: ['i_dbirlik'] }]);
  for (const p of [MEM, LOOSE, OBS, ADM, PUBLIC_VIEWER]) assert.deepEqual(view(st, p), [], p.id);
  assert.deepEqual(view(st, BOTH), []);
  const seenByAll = state(tree().items.map((x) => ({ ...x, visibility: { mode: 'public' } })));
  assert.deepEqual(view(seenByAll, BOTH).map((x) => x.id), ['i_ordu001', 'i_kolordu', 'i_dusman1'], 'ortak tarafli giris iki agaci da gorur');
  assert.deepEqual(view(seenByAll, OBS).map((x) => x.id), ['i_dusman1']);
  assert.deepEqual(view(seenByAll, MEM).map((x) => x.id), ['i_ordu001', 'i_kolordu'], 'bagli kabinenin uyesi');
  for (const p of [LOOSE, ADM, PUBLIC_VIEWER]) assert.deepEqual(view(seenByAll, p), []);
  for (const p of ALL.slice(1)) {
    const full = filterStateFor(seenByAll, p);
    assert.equal(findSecret(full), null, p.id);
    assert.equal('commands' in full, view(seenByAll, p).length > 0, p.id);
  }
  assert.equal('commands' in filterStateFor(seenByAll, ADM), false);
});

test('5.4b: gizli ara komutanlik atlanir; araya takmak ve gizli birlik baglamak delegenin yukunu bayt bayt degistirmez', () => {
  const st = tree();
  const before = JSON.stringify(filterStateFor(st, OWN));
  const hiddenCmd = cmd('i_gizlik1', { ...vis(), commandId: 'i_ordu001' });
  const inserted = state([hiddenCmd, ...st.items.map((x) => (['i_birlik2', 'i_kolordu'].includes(x.id) ? { ...x, commandId: 'i_gizlik1' } : x)), it('i_gizlib1', { ...vis(), commandId: 'i_ordu001' })]);
  assert.equal(JSON.stringify(filterStateFor(inserted, OWN)), before);
  const many = state([...st.items.slice(0, 2), ...['a', 'b', 'c', 'd'].map((x) => it(`i_sira${x}01`, { commandId: 'i_ordu001' }))]);
  const order = row(many, OWN, 'i_ordu001').units;
  const mixed = state([...many.items.map((x) => (['i_sirab01', 'i_sirad01'].includes(x.id) ? { ...x, commandId: 'i_gizlik1' } : x)), hiddenCmd]);
  assert.deepEqual(row(mixed, OWN, 'i_ordu001').units, order, 'sira da ayni');
  const rootless = state([...st.items, cmd('i_gizlik2', vis()), it('i_birlik9', { commandId: 'i_gizlik2' })]);
  assert.equal(JSON.stringify(view(rootless, OWN)), JSON.stringify(view(st, OWN)), 'ustu olmayan gizli komutanliga bagli birlik listede yok');
  const top = state(st.items.map((x) => (x.id === 'i_ordu001' ? { ...x, visibility: { mode: 'admin' } } : x)));
  assert.deepEqual(view(top, OWN), [{ id: 'i_kolordu', level: 'custom', levelText: 'Cephe', parent: null, units: ['i_birlik1'] }], 'kok gizlenince gorunen komutanlik kok olur');
  const broken = state([...st.items, it('i_bozuk01', { factionId: 'f_guney01', commandId: 'i_ordu001' }), it('i_bozuk02', { commandId: 'i_yokyok1' })]);
  assert.equal(JSON.stringify(view(broken, OWN)), JSON.stringify(view(st, OWN)), 'gecersiz bag dizine girmez');
});

test('5.4: gozuyle bak sunucuyla ayni; parcalar onceden kurulunca sonuc ayni; firlatmaz', () => {
  const st = tree();
  const parts = C.commandParts(st);
  for (const p of ALL) assert.deepEqual(C.commandView(st, p, parts), C.commandView(st, p), p.id);
  assert.equal(C.commandParts(state([it('i_birlik1')])), null);
  for (const bad of [null, undefined, {}, { items: 'x' }, { items: [null, 5], factions: [null] }]) assert.deepEqual(C.commandView(bad, OWN), []);
});

test('5.3f: treeLosses; gizli kokteki komutanliga baglamak delegenin agacindan dusurur', () => {
  const st = state([...tree().items, cmd('i_gizlik2', vis()), cmd('i_gizlik3', { ...vis(), commandId: 'i_ordu001' })]);
  assert.deepEqual(C.treeLosses(st, ['i_birlik2', 'i_bagsiz1'], 'i_gizlik2'), ['i_birlik2'], 'bagsiz birlik zaten agacta yoktu');
  assert.deepEqual(C.treeLosses(st, ['i_birlik2'], 'i_gizlik3'), [], 'gorunen ust var');
  assert.deepEqual(C.treeLosses(st, ['i_birlik2'], null), ['i_birlik2']);
  assert.deepEqual(C.treeLosses(st, ['i_kolordu'], 'i_gizlik2'), [], 'gorunen komutanlik koke cikar, birligi onunla kalir');
  assert.deepEqual(C.treeLosses(null, null, null), []);
});

// ---------------------------------------------------------------- 5.3

test('5.3a: closedToOwnSide; gormeyen, yalniz tahminle goren, gucu gizli; herkese acik ve girissiz taraf sayilmaz', () => {
  const st = state([it('i_acik001', vis(OWN.id, OWN2.id, BOTH.id)), it('i_yarim01', vis(OWN.id)), it('i_kapali1', vis()), it('i_tahmin1', { ...vis(OWN.id, OWN2.id, BOTH.id), intel: { profiles: [OWN.id], groups: [] } }),
    it('i_gizlig1', { ...vis(OWN.id, OWN2.id, BOTH.id), forcesHidden: true }), it('i_gizlib2', { ...vis(OWN.id, OWN2.id, BOTH.id), forcesHidden: true, forces: [] }),
    it('i_gorenl1', { ...vis(OWN.id, OWN2.id, BOTH.id), forcesHidden: true, forcesFor: { profiles: [OWN.id, OWN2.id, BOTH.id], groups: [] } }),
    it('i_herkes1', { visibility: { mode: 'public' } }), it('i_girsiz1', { ...vis(), factionId: 'f_bosbos1' }), it('i_kabine1', { ...vis(), factionId: 'f_kabine1' }), it('i_tarsiz1', { ...vis(), factionId: undefined })]);
  assert.deepEqual(C.closedToOwnSide(st, st.items.map((x) => x.id)), { hidden: ['i_yarim01', 'i_kapali1', 'i_kabine1'], approx: ['i_tahmin1'], strength: ['i_gizlig1'] });
  assert.deepEqual(C.closedToOwnSide(st, ['i_acik001']), { hidden: [], approx: [], strength: [] });
  assert.deepEqual(C.closedToOwnSide(null, null), { hidden: [], approx: [], strength: [] });
});

test('5.3b: revealPlan; yalniz kendi girisleri eklenir, herkese acik ogenin gorunurlugu degismez, miras acik listeye doner', () => {
  const st = state([it('i_kapali1', vis(FOE.id)), it('i_miras01', { layerId: 'l_gizli01', visibility: { mode: 'inherit' } }), it('i_herkes1', { visibility: { mode: 'public' } }), it('i_zaten01', vis(OWN.id, OWN2.id, BOTH.id)),
    it('i_grupla1', { visibility: { mode: 'custom', allowedProfiles: [], allowedGroups: ['g_kuzey01'] } })]);
  const { changes, names, key } = C.revealPlan(st, st.items.map((x) => x.id), {});
  assert.deepEqual(changes.map((c) => c.id), ['i_kapali1', 'i_miras01', 'i_grupla1']);
  const next = (id) => changes.find((c) => c.id === id).next;
  assert.deepEqual(next('i_kapali1').visibility, { mode: 'custom', isPublic: false, allowedProfiles: [FOE.id, OWN.id, OWN2.id, BOTH.id], allowedGroups: [] });
  assert.equal(next('i_miras01').visibility.mode, 'custom');
  assert.deepEqual(next('i_grupla1').visibility.allowedGroups, ['g_kuzey01']);
  assert.equal(next('i_kapali1').updatedAt, st.items[0].updatedAt);
  assert.deepEqual(names.map((n) => [n.kind, n.id, n.also]), [['profile', OWN.id, []], ['profile', OWN2.id, []], ['profile', BOTH.id, ['f_guney01']]]);
  assert.equal(names[0].name, `ad ${OWN.id}`);
  assert.match(key, /^[0-9a-f]{8}$/);
  for (const c of changes) for (const p of [OWN, OWN2, BOTH]) assert.equal(sightOf(p, c.next, st.layers[0]), 3);
  assert.deepEqual(C.revealPlan(st, ['i_zaten01', 'i_herkes1', 'i_yokyok1'], { strength: true, cabinets: false }).changes, []);
  assert.deepEqual(C.revealPlan(null, null).changes, []);
});

test('5.3b: istihbaratla goren kendi girisi listeden cikar, aciklama ayari tutarli, intelInherit kalkar, dusmanin tahmini kalir', () => {
  const src = it('i_tahmin1', { ...vis(OWN.id, FOE.id), intel: { profiles: [OWN.id, FOE.id], groups: [] }, intelNotes: false, intelNotesFor: { profiles: [OWN.id], groups: [] }, intelInherit: true });
  const st = state([src]);
  const { next } = C.revealPlan(st, ['i_tahmin1'], {}).changes[0];
  assert.deepEqual([next.intel, next.intelNotes, next.intelNotesFor, next.intelInherit], [{ profiles: [FOE.id], groups: [] }, false, undefined, undefined]);
  assert.deepEqual([sightOf(OWN, next), sightOf(FOE, next)], [3, 2]);
  const alone = state([it('i_tahmin1', { ...vis(OWN.id, OWN2.id, BOTH.id), intel: { profiles: [OWN.id], groups: [] }, intelNotes: false })]);
  const a = C.revealPlan(alone, ['i_tahmin1'], {}).changes[0];
  assert.deepEqual([a.visibility, 'intel' in a.next, 'intelNotes' in a.next], [false, false, false]);
  const cab = state([it('i_tahmin1', { factionId: 'f_kabine1', visibility: { mode: 'custom', allowedProfiles: [], allowedGroups: ['g_kuzey01'] }, intel: { profiles: [], groups: ['g_kuzey01'] } })]);
  assert.equal(sightOf(MEM, C.revealPlan(cab, ['i_tahmin1'], {}).changes[0].next), 3, 'yalniz kabinesi olan ordu');
});

test('5.3b: guc; forcesFor yalniz eksik olanlara, guc istenmeyince gizli listede tahmin kaybolmaz', () => {
  const st = state([it('i_gizlig1', { ...vis(OWN.id, FOE.id), forcesHidden: true, intel: { profiles: [OWN.id], groups: [] } })]);
  const soft = C.revealPlan(st, ['i_gizlig1'], {}).changes[0].next;
  assert.deepEqual([soft.intel, 'forcesFor' in soft, sightOf(OWN, soft), sightOf(OWN2, soft)], [{ profiles: [OWN.id], groups: [] }, false, 2, 1]);
  const hard = C.revealPlan(st, ['i_gizlig1'], { strength: true }).changes[0];
  assert.deepEqual(hard.next.forcesFor, { profiles: [OWN.id, OWN2.id, BOTH.id], groups: [] });
  assert.deepEqual([OWN, OWN2, BOTH, FOE].map((p) => sightOf(p, hard.next)), [3, 3, 3, 1]);
  const again = C.revealPlan(state([hard.next]), ['i_gizlig1'], { strength: true });
  assert.deepEqual(again.changes, []);
  const pub = state([it('i_herkes1', { visibility: { mode: 'public' }, forcesHidden: true })]);
  const p = C.revealPlan(pub, ['i_herkes1'], { strength: true }).changes[0];
  assert.deepEqual([p.visibility, p.next.visibility.mode, p.next.forcesFor.profiles.length], [false, 'public', 3]);
});

test('5.3c, d: kabine ayri kutu, uyeleri adiyla; ozet acilacak kumeyle degisir (arada katman acilir, girise kabine eklenir)', () => {
  const st = state([it('i_kapali1', { visibility: { mode: 'inherit' } })]);
  const base = C.revealPlan(st, ['i_kapali1'], {});
  const cab = C.revealPlan(st, ['i_kapali1'], { cabinets: true });
  assert.deepEqual(base.changes[0].next.visibility.allowedGroups, []);
  assert.deepEqual(cab.changes[0].next.visibility.allowedGroups, ['g_kuzey01']);
  const g = cab.names.find((n) => n.kind === 'group');
  assert.deepEqual([g.id, g.name, g.also, g.members.map((m) => m.id)], ['g_kuzey01', 'Kabine', ['f_kabine1'], [MEM.id]]);
  assert.notEqual(base.key, cab.key);
  const key = (s, o = {}) => C.revealPlan(s, ['i_kapali1'], o).key;
  assert.equal(key(structuredClone(st)), base.key, 'kararli');
  const opened = { ...st, layers: st.layers.map((l) => ({ ...l, visibility: { mode: 'custom', allowedProfiles: [OWN.id], allowedGroups: [] } })) };
  assert.notEqual(key(opened), base.key);
  const joined = { ...st, profiles: st.profiles.map((p) => (p.id === LOOSE.id ? { ...p, groupIds: ['g_kuzey01'] } : p)) };
  assert.equal(key(joined), base.key, 'acilmayan kabine ozeti degistirmez');
  assert.notEqual(key(joined, { cabinets: true }), cab.key, 'acilacak kabineye giris eklendi');
  const more = { ...st, factions: st.factions.map((f) => (f.id === 'f_kuzey01' ? { ...f, parties: { ...f.parties, profiles: [...f.parties.profiles, LOOSE.id] } } : f)) };
  assert.notEqual(key(more), base.key);
  assert.deepEqual([C.revealScope('unit:merge', { into: 'i_a' }), C.revealScope('command:create', { members: ['i_a', 'i_b'], itemId: 'i_c', parentId: 'i_a' }), C.revealScope('x', null)], [['i_a'], ['i_a', 'i_b', 'i_c'], []]);
});

test('11.3 degismez: rastgele; plan kendi tarafinin duzeyini dusurmez, baska hicbir girisinkini yukseltmez', () => {
  let seed = 5;
  const rnd = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; };
  const some = () => ALL.slice(1).filter(() => rnd(3) === 0).map((p) => p.id);
  let changed = 0;
  for (let k = 0; k < 3000; k++) {
    const list = some();
    const hidden = !rnd(3);
    const x = { ...it('i_rastge1', { layerId: rnd(2) ? 'l_gizli01' : 'l_acik001', visibility: { mode: ['custom', 'custom', 'admin', 'inherit', 'public'][rnd(5)], allowedProfiles: list, allowedGroups: rnd(3) ? [] : ['g_kuzey01'] } }),
      factionId: ['f_kuzey01', 'f_kabine1'][rnd(2)], forcesHidden: hidden, ...(rnd(2) ? { intel: { profiles: list.filter(() => rnd(2)), groups: rnd(4) ? [] : ['g_kuzey01'] } } : {}), editors: rnd(4) ? [] : some(),
      ...(hidden && !rnd(3) ? { forcesFor: { profiles: some(), groups: [] } } : {}) };
    const st = state([x]);
    const layer = st.layers.find((l) => l.id === x.layerId);
    const opts = { strength: !!rnd(2), cabinets: !!rnd(2) };
    const plan = C.revealPlan(st, [x.id], opts);
    const next = plan.changes.length ? plan.changes[0].next : x;
    if (plan.changes.length) changed++;
    const own = C.ownViewers(st, x.factionId);
    for (const p of ALL.slice(1)) {
      const a = sightOf(p, x, layer);
      const b = sightOf(p, next, layer);
      assert.ok(b >= a, `#${k} ${p.id} ${a} -> ${b} ${JSON.stringify(opts)}`);
      const isOwn = own.profiles.includes(p.id) || own.groups.some((g) => p.groupIds.includes(g)) || (opts.cabinets && p.groupIds.includes('g_kuzey01'));
      if (!isOwn) assert.equal(b, a, `#${k} ${p.id} ${a} -> ${b}`);
      if (own.profiles.includes(p.id)) assert.equal(b >= (hidden ? (opts.strength ? 3 : 1) : 3), true, `#${k} ${p.id} acilmali ${b}`);
    }
    assert.deepEqual(C.revealPlan(state([next]), [x.id], opts).changes, [], `#${k} ikinci plan bos`);
  }
  assert.ok(changed > 1000, `${changed}`);
});

// ---------------------------------------------------------------- 3.7 tahmin tohumu, 5.3b forcesFor

test('3.7, 11.3: tohumlu parcanin tahmini ve hava grubu kaynagin sapmasinda; sir degisince degisir, sirsiz hesap tutmaz', () => {
  const src = it('i_kaynak1', { ...vis(FOE.id), intel: { profiles: [FOE.id], groups: [] }, forces: [{ typeId: 'unt_aaaaaa', count: 8000 }, { typeId: 'unt_gggggg', count: 4, embarked: [{ typeId: 'unt_jjjjjj', count: 120 }] }] });
  const r = splitItem(src, { rows: [{ count: 4, mode: 'equal' }], rest: 'main', keep: 'command', command: { level: 'army' }, spreadKm: 1 }, TYPES);
  const ids = ['i_parcaaa', 'i_parcabb', 'i_parcacc', 'i_parcadd'];
  let wings = 0;
  for (const [i, part] of r.parts.entries()) {
    const p = { ...part, id: ids[i] };
    const seen = viewOfItem(FOE, p, null, TYPES, SALT);
    assert.equal(findSecret(seen), null);
    for (const f of seen.forcesView) {
      const row2 = p.forces.find((x) => TYPES.find((t) => t.id === x.typeId).name === f.name);
      assert.equal(f.count, approxCount(row2.count, 'i_kaynak1', SALT));
      for (const e of f.embarked || []) { wings++; assert.equal(e.count, approxCount(row2.embarked[0].count, 'i_kaynak1', SALT)); }
    }
    assert.equal(approxOf(p, SALT)(1000), approxCount(1000, 'i_kaynak1', SALT));
  }
  assert.ok(wings > 0);
  const big = { ...r.parts[0], id: 'i_parcaaa', forces: [{ typeId: 'unt_aaaaaa', count: 123456 }] };
  const salts = ['', 'b'.repeat(32), 'c'.repeat(32), 'd'.repeat(32)].map((s) => viewOfItem(FOE, big, null, TYPES, s).forcesView[0].count);
  assert.ok(new Set([...salts, viewOfItem(FOE, big, null, TYPES, SALT).forcesView[0].count]).size > 2, 'sir karisir');
  const own = { ...big };
  delete own.intelSeed;
  assert.equal(viewOfItem(FOE, own, null, TYPES, SALT).forcesView[0].count, approxCount(123456, 'i_parcaaa', SALT), 'tohumsuz oge kendi kimligiyle');
});

test('5.3b, 1.7: forcesFor yalniz o kimliklere kesin sayi ve tahkimat; dusmanin kopyasi ve updatedAt bayt bayt ayni', () => {
  const x = it('i_gizlig1', { ...vis(OWN.id, OWN2.id, FOE.id, MEM.id), forcesHidden: true, fort: 'trench' });
  const y = { ...x, forcesFor: { profiles: [OWN.id], groups: ['g_kuzey01'] } };
  const look = (p, e) => viewOfItem(p, e, null, TYPES, SALT);
  for (const p of [OWN, MEM]) {
    assert.deepEqual(look(p, y).forcesView, [{ name: 'Asker', category: 'infantry', count: 1234 }]);
    assert.equal(look(p, y).fortView, 'trench');
    assert.equal('forcesView' in look(p, x), false);
  }
  for (const p of [OWN2, FOE]) assert.equal(JSON.stringify(look(p, y)), JSON.stringify(look(p, x)), p.id);
  for (const p of [OWN, OWN2, FOE, MEM]) assert.equal(findSecret(look(p, y)), null);
  const z = { ...y, forces: [{ typeId: 'unt_aaaaaa', count: 50 }] };
  assert.equal(sameForDelegates(y, z, SALT), true, 'forcesFor bilerek updatedAt disinda');
  assert.equal(sameForDelegates(x, { ...x, command: { level: 'army' }, commandId: 'i_x', intelSeed: 'i_y' }, SALT), true);
  const intel = { ...y, intel: { profiles: [FOE.id], groups: [] } };
  assert.equal(look(FOE, intel).forcesView[0].approx, true, 'istihbaratla goren bugunku gibi tahmini');
  assert.equal('approx' in look(OWN, intel).forcesView[0], false);
});

test('5.3b cift tarafli kabine: forcesFor grup ise uyesi de gorur, istihbarat grubu kendi girisini tahmine dusurmez', () => {
  const x = { ...it('i_gizlig1', { visibility: { mode: 'custom', allowedProfiles: [OWN.id], allowedGroups: ['g_kuzey01'] }, forcesHidden: true }), intel: { profiles: [], groups: ['g_kuzey01'] }, forcesFor: { profiles: [OWN.id], groups: [] } };
  const dual = { ...OWN, groupIds: ['g_kuzey01'] };
  assert.deepEqual([sightOf(dual, x), sightOf(MEM, x)], [3, 2]);
  assert.equal(sightOf(MEM, { ...x, forcesFor: { profiles: [], groups: ['g_kuzey01'] } }), 3);
});

test('11.3: gizli liste + byType; delege kopyasinda tur adi yok', () => {
  const src = it('i_kaynak1', { ...vis(OWN.id, FOE.id), forcesHidden: true, forces: [{ typeId: 'unt_aaaaaa', count: 5 }, { typeId: 'unt_jjjjjj', count: 6 }] });
  const r = splitItem(src, { byType: true, rest: 'main', keep: 'command', command: { level: 'army' }, spreadKm: 1 }, TYPES, { open: false });
  for (const [i, part] of r.parts.entries()) {
    const text = JSON.stringify(viewOfItem(FOE, { ...part, id: `i_parcaa${'ab'[i]}` }, null, TYPES, SALT));
    for (const t of TYPES) assert.equal(text.includes(t.name), false, t.name);
  }
});

// ---------------------------------------------------------------- 5.6, 5.15 kucuk isler

test('5.6: nextCommandName; seviye ve tarafin sayisina gore, kullanilan ad atlanir, iki dil', () => {
  const items = [cmd('i_a11111', { title: '1. Ordu Komutanlığı' }), cmd('i_b11111', { title: 'Baska', command: { level: 'corps' } }), cmd('i_c11111', { factionId: 'f_guney01' })];
  assert.equal(C.nextCommandName(items, 'f_kuzey01', 'army', 'tr'), '2. Ordu Komutanlığı');
  assert.equal(C.nextCommandName(items, 'f_kuzey01', 'army', 'en'), 'Army Command 2');
  assert.equal(C.nextCommandName([], 'f_kuzey01', 'armygroup', 'tr'), '1. Ordular Grubu Komutanlığı');
  assert.equal(C.nextCommandName([], 'f_kuzey01', 'armygroup', 'en'), 'Army Group Command 1');
  assert.equal(C.nextCommandName([], 'f_x', 'custom', 'tr'), '1. Komutanlık');
  assert.equal(C.nextCommandName([], 'f_x', 'custom', 'en', 'Front'), 'Front Command 1');
  assert.equal(C.nextCommandName([cmd('i_a11111', { title: '2. Ordu Komutanlığı' })], 'f_kuzey01', 'army', 'tr'), '3. Ordu Komutanlığı');
  assert.equal(C.nextCommandName(null, null, 'yok', 'tr'), '1. Komutanlık');
});

test('5.15: remapLinks ve kopya yardimcilari; pano kimlikleri tutmazsa bag tasinmaz', () => {
  const items = [it('i_yeni111', { commandId: 'i_eskiust' }), it('i_yeni222', { commandId: 'i_baska11' }), it('i_yeni333')];
  const out = C.remapLinks([{ from: 'i_eskiust', to: 'i_yeniust' }, { from: 'i_eskiust', to: 'i_ikinci1' }, null], items);
  assert.deepEqual(out.map((x) => x.commandId), ['i_yeniust', 'i_baska11', undefined]);
  assert.equal(C.remapLinks([], items), items);
  assert.equal(C.remapLinks(null, null), null);
  const copy = cleanItemCopy({ ...it('i_kaynak1', { commandId: 'i_eskiust', command: { level: 'army' } }), intelSeed: 'i_x', forcesFor: { profiles: ['p'], groups: [] } });
  assert.deepEqual([copy.commandId, copy.command, 'intelSeed' in copy, 'forcesFor' in copy], ['i_eskiust', { level: 'army' }, false, false]);
  for (const k of ['intelSeed', 'forcesFor']) assert.ok(WAR_HISTORY_FIELDS.includes(k));
  const clip = { v: 1, items: [{}, {}], ids: ['i_a', 'i_b'], sid: 's_1' };
  assert.deepEqual([copyIdsOf(clip), clipArgs(clip)], [['i_a', 'i_b'], { copyOf: ['i_a', 'i_b'], copySid: 's_1' }]);
  for (const bad of [null, {}, { ...clip, ids: ['i_a'] }, { ...clip, ids: ['i_a', 5] }, { ...clip, ids: undefined }]) assert.deepEqual([copyIdsOf(bad), clipArgs(bad)], [null, {}]);
  assert.deepEqual([clipArgs({ ...clip, sid: undefined }), copyArgs(['i_a'], ''), copyArgs([], 's')], [{}, {}, {}]);
});

test('6.3, 6.4: rapor sinirlari ve cephe kaydi; 120 yuruyus gidis donus, rest 1920 (once sivil efektler), bozuk front atilir', () => {
  const base = { id: 'b_aaaaaa', sides: [{ units: [] }, { units: [] }] };
  const moves = Array.from({ length: 240 }, (_, i) => ({ itemId: `i${i}`, from: [0, 0], to: [1, 1], km: 1 }));
  assert.equal(normalizeBattle({ ...base, moves }).moves.length, 240);
  assert.equal(normalizeBattle(normalizeBattle({ ...base, moves: moves.slice(0, 120) })).moves.length, 120);
  const rest = Array.from({ length: 2000 }, (_, i) => ({ to: `i${i}`, fx: i < 100 ? 'missile' : ['shell', 'tracer'][i % 2], dmg: 1 }));
  const out = normalizeBattle({ ...base, replay: { rounds: [{ shots: [], rest }], ends: [] } }).replay.rounds[0].rest;
  assert.equal(out.length, 1920);
  assert.equal(out.filter((x) => x.fx === 'shell').length, 950, 'sivil tahminin okudugu hepsi kalir');
  const civil = Array.from({ length: 1990 }, (_, i) => ({ to: `i${i}`, fx: 'rocket', dmg: 1 }));
  assert.equal(normalizeBattle({ ...base, replay: { rounds: [{ shots: [], rest: [{ to: 'x', fx: 'missile', dmg: 1 }, ...civil] }], ends: [] } }).replay.rounds[0].rest.length, 1920);
  const few = [{ to: 'i1', fx: 'missile', dmg: 2, pw: 3 }];
  assert.deepEqual(normalizeBattle({ ...base, replay: { rounds: [{ shots: [], rest: few }], ends: [] } }).replay.rounds[0].rest, few);
  const front = { a: { commandId: 'i_ordu001', name: '1. Ordu', level: 'army', groups: [{ commandId: 'i_kolordu', name: 'Kol', itemIds: ['i_1', 'i_1', 5, 'i_2'] }, { commandId: null, name: 'x', itemIds: ['i_3'] }, { itemIds: [] }, 'x'], kacak: 1 }, b: 'x', c: {} };
  assert.deepEqual(normalizeBattle({ ...base, front }).front, { a: { commandId: 'i_ordu001', name: '1. Ordu', level: 'army',
    groups: [{ commandId: 'i_kolordu', name: 'Kol', itemIds: ['i_1', 'i_2'] }, { commandId: '', name: 'x', itemIds: ['i_3'] }] } });
  for (const bad of [null, 'x', [], {}, { a: {} }, { a: { commandId: 5 } }]) assert.equal('front' in normalizeBattle({ ...base, front: bad }), false);
  assert.equal('front' in normalizeBattle(base), false);
});

// ---------------------------------------------------------------- 11.9

test('11.9: delege commands hesabi 40 delege x 2.000 oge', async () => {
  const ps = Array.from({ length: 40 }, (_, i) => P(`p_del${'abcdefghjkmnpqrstuvw'[i % 20]}${i < 20 ? 'a' : 'b'}xx`));
  const items = Array.from({ length: 2000 }, (_, i) => (i < 100
    ? cmd(`i_kom${i}aaaa`, { factionId: i % 2 ? 'f_1' : 'f_2', commandId: i >= 10 ? `i_kom${i % 10}aaaa` : undefined, visibility: { mode: 'public' } })
    : it(`i_bir${i}aaaa`, { factionId: i % 2 ? 'f_1' : 'f_2', commandId: `i_kom${i % 100}aaaa`, ...(i % 3 ? { visibility: { mode: 'inherit' }, layerId: 'l_acik001' } : vis(...ps.slice(0, 20).map((p) => p.id))) })))
    .map((x) => ({ ...x, factionId: Number(x.id.match(/\d+/)[0]) % 2 ? 'f_1aaaaaa' : 'f_2aaaaaa' }));
  const st = { items, layers: state([]).layers, groups: [], profiles: ps, factions: [{ id: 'f_1aaaaaa', parties: { profiles: ps.slice(0, 20).map((p) => p.id), groups: [] } }, { id: 'f_2aaaaaa', parties: { profiles: ps.slice(20).map((p) => p.id), groups: [] } }] };
  // gecis 2: tek basina en iyi olcum 7-8 ms; paralel tam takimda (cekirdekler dolu) 6 olcumun hepsi 19-25 ms cikip dusuyordu. Olcu
  // en iyi olcumdur: 6 olcumden sonra sinir asilmissa araliklarla yeni olcum alinir (yuk dalgalanir), sinir ayni. Gecis 3: 2 sn
  // yuklu makinede yetmedi (uc tam kosunun birinde en iyi 16,3 ve 17,0 ms); pencere 6 sn, olcu ve sinir degismedi
  let best = Infinity;
  const until = performance.now() + 6000;
  for (let k = 0; k < 6 || (best >= 15 && performance.now() < until); k++) {
    if (k >= 6) await new Promise((r) => { setTimeout(r, 25); });
    const t0 = performance.now();
    const parts = C.commandParts(st);
    const rows = ps.map((p) => C.commandView(st, p, parts));
    best = Math.min(best, performance.now() - t0);
    assert.ok(rows.every((r) => r.length === 50), `${rows.map((r) => r.length)}`);
    assert.ok(rows[0].reduce((n, r) => n + r.units.length, 0) === 950);
  }
  assert.ok(best < 15, `${best} ms`);
});
