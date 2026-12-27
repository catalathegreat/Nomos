// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v25 Asama 0: ortak moduller. Sinananlar:
// komutanlik dizini ve bag kurali (1.2, 1.4, 1.5; shared/command.js), yan tavanlari (6.1; shared/battle-limits.js),
// birlik ozeti (1.10), bos govdelerin guvenli donusleri, savas sirri listeleri (1.7), arazi on adiminin tasinmasi (12).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as C from '../../shared/command.js';
import * as BL from '../../shared/battle-limits.js';
import * as US from '../../shared/units-split.js';
import * as UM from '../../shared/units-merge.js';
import { filterStateFor, viewOfItem } from '../../shared/visibility.js';
import { WAR_ITEM_FIELDS, withoutWarFields } from '../../server/ops-helpers.js';
import * as realtime from '../../server/realtime.js';
import { createWarRunner } from '../../server/war-runner.js';
import { newSessionData, makeProfile } from '../../server/ops.js';

const ROOT = new URL('../../', import.meta.url);
const raw = (rel) => fs.readFileSync(new URL(rel, ROOT), 'utf8');

const cmd = (id, commandId, extra = {}) => ({ id, type: 'marker', factionId: 'f1', command: { level: 'army' }, ...(commandId ? { commandId } : {}), ...extra });
const unit = (id, commandId, extra = {}) => ({ id, type: 'marker', factionId: 'f1', ...(commandId ? { commandId } : {}), ...extra });
const ids = (arr) => arr.map((x) => x.id);

// ---------------------------------------------------------------- 1.2 seviyeler

test('1.2: seviyeler sirali, iki dilli; bilinmeyen custom; ozel metin yalniz custom iken ve en cok 60 karakter', () => {
  assert.deepEqual(C.COMMAND_LEVELS.map((x) => x.key), ['armygroup', 'army', 'corps', 'division', 'brigade', 'regiment', 'battalion', 'company', 'platoon', 'custom']);
  for (const l of C.COMMAND_LEVELS) assert.ok(l.label && l.labelEn, l.key);
  assert.deepEqual([C.COMMAND_DEPTH_MAX, C.COMMANDS_MAX, C.LEVEL_TEXT_MAX], [12, 300, 60]);
  assert.deepEqual(C.normalizeCommand({ level: 'corps', levelText: 'x', kacak: 1 }), { level: 'corps' });
  assert.deepEqual(C.normalizeCommand({ level: 'yok', levelText: '  Cephe  ' }), { level: 'custom', levelText: 'Cephe' });
  assert.deepEqual(C.normalizeCommand({}), { level: 'custom' });
  assert.equal(C.normalizeCommand({ level: 'custom', levelText: 'a'.repeat(80) }).levelText.length, 60);
  assert.deepEqual(C.normalizeCommand({ level: 'custom', levelText: 5 }), { level: 'custom' });
  for (const bad of [null, undefined, 'army', [], 3]) assert.equal(C.normalizeCommand(bad), null);
  assert.equal(C.levelOfEchelon('army'), 'army');
  for (const e of ['none', 'team', 'squad', 'custom', undefined]) assert.equal(C.levelOfEchelon(e), null);
});

// ---------------------------------------------------------------- 2.1 dizin

test('2.1: dizin; alt agac onden sirali, ust zincir yakindan koke; gecersiz tekil bag dizine girmez; dongude durur', () => {
  const items = [cmd('c1'), cmd('c2', 'c1'), unit('u1', 'c1'), unit('u2', 'c2'), unit('u3', 'yok'), unit('u4', 'c1', { factionId: 'f2' }), unit('u5', 'u1')];
  const ix = C.commandIndex(items);
  assert.deepEqual(ids(ix.commands), ['c1', 'c2']);
  assert.deepEqual(ids(C.childrenOf(ix, 'c1')), ['c2', 'u1']);
  assert.deepEqual(C.childrenOf(ix, 'yok'), []);
  assert.deepEqual(ids(C.descendantsOf(ix, 'c1')), ['c2', 'u2', 'u1']);
  assert.deepEqual(ids(C.descendantsOf(ix, 'c1', { commands: false })), ['u2', 'u1']);
  assert.deepEqual(ids(C.descendantsOf(ix, 'c1', { units: false })), ['c2']);
  assert.deepEqual(ids(C.ancestorsOf(ix, 'u2')), ['c2', 'c1']);
  assert.deepEqual(C.ancestorsOf(ix, 'u4'), [], 'baska tarafin bagi yok');
  const loop = C.commandIndex([cmd('a', 'b'), cmd('b', 'a')]);
  assert.deepEqual(ids(C.ancestorsOf(loop, 'a')), ['b']);
  assert.deepEqual(ids(C.descendantsOf(loop, 'a')), ['b']);
  C.childrenOf(ix, 'c1').push('kirli');
  assert.equal(C.childrenOf(ix, 'c1').length, 2, 'kopya doner');
});

// ---------------------------------------------------------------- 1.4 bag kurali

const chain = (n, from = 0) => Array.from({ length: n }, (_, i) => cmd(`k${from + i}`, i ? `k${from + i - 1}` : null));

test('1.4: hedef yok, komutanlik degil, taraf farki, tarafsiz, dongu; bagi kaldirmak her zaman olur', () => {
  const s = { items: [cmd('c1'), cmd('c2', 'c1'), cmd('c3', 'c2'), unit('u1'), unit('u2', null, { factionId: 'f2' }), unit('u0', null, { factionId: undefined }),
    cmd('c0', null, { factionId: undefined }), { id: 'l1', type: 'line', factionId: 'f1' }] };
  assert.equal(C.linkProblems(s, ['u1', 'c3'], 'c1'), null);
  assert.equal(C.linkProblems(s, ['u1'], null), null);
  assert.equal(C.linkProblems(s, ['u1'], 'yok'), C.LINK_TEXT.missing);
  assert.equal(C.linkProblems(s, ['u1'], 'u2'), C.LINK_TEXT.missing, 'komutanlik olmayan hedef');
  assert.equal(C.linkProblems(s, ['u1', 'u2'], 'c1'), C.LINK_TEXT.party);
  assert.equal(C.linkProblems(s, ['u0'], 'c0'), C.LINK_TEXT.party, 'iki yan da tarafsizsa da olmaz');
  assert.equal(C.linkProblems(s, ['l1'], 'c1'), C.LINK_TEXT.party, 'yalniz isaret');
  assert.equal(C.linkProblems(s, ['c1'], 'c3'), C.LINK_TEXT.cycle);
  assert.equal(C.linkProblems(s, ['c2', 'u1'], 'c2'), null, 'hedefin kendisi dusulur');
  assert.equal(C.linkProblems(s, ['yok'], 'c1'), null, 'bilinmeyen kimlik yok sayilir');
  assert.deepEqual(C.linkRoots(C.commandIndex(s.items), ['c1', 'c3', 'u1', 'u1'], 'c2'), ['c1', 'u1'], 'ustu de listede olan alt tasinmaz');
  assert.deepEqual(C.linkRoots(C.commandIndex(s.items), ['c2', 'u1', 'yok'], 'c2'), ['u1'], 'hedef ve bilinmeyen dusulur');
  for (const p of Object.values(C.LINK_TEXT)) assert.ok(p.tr && p.en);
});

test('1.4: derinlik 12 kabul, 13 ret; tasinan alt agacin yuksekligi sayilir; birlik kademe degildir', () => {
  const s = { items: [...chain(12), unit('u1'), cmd('n1'), ...chain(3, 20)] };
  assert.equal(C.linkProblems(s, ['u1'], 'k11'), null, 'birlik 12. komutanliga baglanir');
  assert.equal(C.linkProblems(s, ['n1'], 'k10'), null, '12. kademe');
  assert.equal(C.linkProblems(s, ['n1'], 'k11'), C.LINK_TEXT.depth, '13. kademe');
  assert.equal(C.linkProblems(s, ['k20'], 'k8'), null, '9 + 3');
  assert.equal(C.linkProblems(s, ['k20'], 'k9'), C.LINK_TEXT.depth, '10 + 3');
  assert.match(C.LINK_TEXT.depth.tr, /12 kademe/);
});

// ---------------------------------------------------------------- 1.5 uzlastirma

test('1.5: pruneLinks gecerli dizide AYNI diziyi, gecersizde yeni diziyi verir; updatedAt oynamaz, firlatmaz', () => {
  const ok = [cmd('c1'), unit('u1', 'c1', { updatedAt: 5 }), { id: 'x', type: 'line' }];
  assert.equal(C.pruneLinks(ok), ok);
  assert.equal(C.pruneLinks([]).length, 0);
  for (const bad of [null, undefined, 5]) assert.equal(C.pruneLinks(bad), bad);
  const none = [unit('a')];
  assert.equal(C.pruneLinks(none), none);
  const items = [cmd('c1'), unit('u1', 'yok', { updatedAt: 7 }), unit('u2', 'c1', { factionId: 'f2' }), unit('u3', 'u3'), unit('u4', 'u1'),
    unit('u5', 'c1'), { ...unit('u6', 'c1'), commandId: 7 }, { id: 'l1', type: 'line', factionId: 'f1', commandId: 'c1' }, null, 'bozuk'];
  const out = C.pruneLinks(items);
  assert.notEqual(out, items);
  assert.deepEqual(out.map((it) => (it && it.commandId) || null), [null, null, null, null, null, 'c1', null, null, null, null]);
  assert.equal(out[1].updatedAt, 7);
  assert.equal('commandId' in out[1], false);
  assert.equal(out[0], items[0]);
  assert.equal(out[5], items[5], 'dokunulmayan oge ayni nesne');
  assert.equal(items[1].commandId, 'yok', 'girdi degismez');
  assert.equal(C.pruneLinks(out), out, 'ikinci gecis degistirmez');
  const none2 = [cmd('c0', null, { factionId: undefined }), unit('u0', 'c0', { factionId: undefined })];
  assert.equal('commandId' in C.pruneLinks(none2)[1], false, 'tarafsiz komutanliga baglanilmaz');
});

test('1.5: dongude dizideki ilk ogenin bagi kalkar; donguye baglanan birlik kalir', () => {
  const items = [unit('u1', 'c'), cmd('b', 'a'), cmd('a', 'c'), cmd('c', 'b')];
  const out = C.pruneLinks(items);
  assert.deepEqual(out.map((x) => x.commandId || null), ['c', null, 'c', 'b']);
  assert.equal(C.pruneLinks(out), out);
});

test('1.5: derinlik asiminda 13. kademenin bagi kalkar, alti ona bagli kalir; 12 kademe ve altindaki birlik gecer', () => {
  const ok = [...chain(12), unit('u1', 'k11')];
  assert.equal(C.pruneLinks(ok), ok);
  const items = [...chain(15), unit('u1', 'k14')].reverse();
  const out = C.pruneLinks(items);
  assert.deepEqual(out.filter((it, i) => it !== items[i]).map((it) => it.id), ['k12']);
  assert.equal(C.pruneLinks(out), out);
});

test('1.5, 11.9: uzun zincir ve 20.000 bagsiz oge hizli', () => {
  const long = chain(5000).reverse();
  const out = C.pruneLinks(long);
  assert.equal(C.pruneLinks(out), out);
  const flat = Array.from({ length: 20000 }, (_, i) => unit(`u${i}`));
  let best = Infinity;
  for (let i = 0; i < 5; i++) { const t0 = performance.now(); assert.equal(C.pruneLinks(flat), flat); best = Math.min(best, performance.now() - t0); }
  assert.ok(best < 5, `${best} ms`);
});

test('9.5: linkOk pruneLinks ile ayni kural (rastgele): gecerli dizide hep dogru, kalkan her bag yanlisti', () => {
  let seed = 7;
  const rnd = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; };
  let cut = 0;
  for (let k = 0; k < 400; k++) {
    const n = 3 + rnd(25);
    const items = Array.from({ length: n }, (_, i) => {
      const it = { id: `i${i}`, type: 'marker', factionId: rnd(8) ? 'f1' : 'f2' };
      if (rnd(4)) it.command = { level: 'army' };
      if (rnd(3)) it.commandId = `i${rnd(n + 1)}`;
      return it;
    });
    const out = C.pruneLinks(items);
    const before = new Map(items.map((x) => [x.id, x]));
    const after = new Map(out.map((x) => [x.id, x]));
    assert.equal(C.pruneLinks(out), out);
    for (const it of out) {
      assert.equal(C.linkOk(it, after), true, it.id);
      assert.equal(C.linkOk(it, (id) => after.get(id)), true, 'islevle de');
    }
    items.forEach((it, i) => { if (out[i] !== it) { cut++; assert.equal(C.linkOk(it, before), false, it.id); } });
  }
  assert.ok(cut > 500, `${cut}`);
  const deep = new Map(chain(13).map((x) => [x.id, x]));
  assert.equal(C.linkOk(deep.get('k11'), deep), true);
  assert.equal(C.linkOk(deep.get('k12'), deep), false);
});

// ---------------------------------------------------------------- 6.1 yan tavanlari

test('6.1: 40 ve alti yalniz oge tavani; 40 ustu satir tavani; 120/121 ve 1800/1801', () => {
  assert.deepEqual([BL.BATTLE_SIDE_MAX, BL.BATTLE_SIDE_ROWS_MAX, BL.BATTLE_ITEMS_LEGACY], [120, 1800, 40]);
  const types = [{ id: 't1', category: 'infantry' }, ...Array.from({ length: 60 }, (_, i) => ({ id: `x${i}`, category: 'infantry' }))];
  const it = (rows) => ({ forces: Array.from({ length: rows }, (_, i) => ({ typeId: `x${i}`, count: 1 })) });
  const side = (n, rows) => Array.from({ length: n }, () => it(rows));
  assert.equal(BL.sideProblem(side(40, 60), types), null, '40 x 60 bugun gecerli');
  assert.equal(BL.sideProblem(side(120, 15), types), null, '1800');
  assert.equal(BL.sideProblem(side(41, 43), types), null, '1763');
  const over = BL.sideProblem([...side(119, 15), it(16)], types);
  assert.equal(over.tr, "Bu yanda 1801 birlik satırı var; 40'tan çok birlikte en fazla 1800");
  assert.equal(over.en, 'This side has 1801 unit rows; with more than 40 units the limit is 1800');
  assert.deepEqual(BL.sideProblem(side(121, 1), types), { tr: 'Bir yanda en fazla 120 birlik olabilir', en: 'A side can have at most 120 units' });
  assert.equal(BL.sideProblem(null, types), null);
});

test('6.1: satir sayimi; sifir sayi ve katalogda olmayan tur sayilmaz; ucak gemisinin hava grubu sayilir', () => {
  const types = [{ id: 'inf', category: 'infantry' }, { id: 'cv', category: 'carrier' }, { id: 'jet', category: 'fighter' }, { id: 'heli', category: 'helicopter' }];
  const item = { forces: [{ typeId: 'inf', count: 5 }, { typeId: 'inf2', count: 5 }, { typeId: 'inf', count: 0 },
    { typeId: 'cv', count: 1, embarked: [{ typeId: 'jet', count: 4 }, { typeId: 'heli', count: 0 }, { typeId: 'yok', count: 3 }] }] };
  assert.equal(BL.sideRows(item, types), 3);
  assert.equal(BL.sideRows(item, new Map(types.map((u) => [u.id, u]))), 3);
  assert.equal(BL.sideRows(item, types, { wings: false }), 2);
  assert.equal(BL.sideRows({ forces: [{ typeId: 'inf', count: 1, embarked: [{ typeId: 'jet', count: 4 }] }] }, types), 1, 'yalniz ucak gemisi');
  assert.equal(BL.sideRows(null, types), 0);
});

// ---------------------------------------------------------------- 1.10 ve bos govdeler

test('1.10: forcesStamp anahtar sirasindan bagimsiz, satir sirasina ve sayiya duyarli; alan yoksa bos diziyle ayni', () => {
  const a = [{ typeId: 't1', count: 5 }, { typeId: 't2', count: 3 }];
  assert.equal(US.forcesStamp(a), US.forcesStamp([{ count: 5, typeId: 't1' }, { count: 3, typeId: 't2', embarked: undefined }]));
  assert.notEqual(US.forcesStamp(a), US.forcesStamp([a[1], a[0]]));
  assert.notEqual(US.forcesStamp(a), US.forcesStamp([{ typeId: 't1', count: 6 }, a[1]]));
  assert.notEqual(US.forcesStamp([{ typeId: 't1', count: 5, embarked: [] }]), US.forcesStamp([{ typeId: 't1', count: 5 }]), 'bos hava grubu yoktan farkli');
  assert.equal(US.forcesStamp(undefined), US.forcesStamp([]));
  assert.match(US.forcesStamp(a), /^[0-9a-f]{8}$/);
});

test('3.13: seedSiblings kaynagi ve kardes parcalari bulur; tohumsuz oge kardes sayilmaz', () => {
  const items = [{ id: 'k' }, { id: 'p1', intelSeed: 'k' }, { id: 'p2', intelSeed: 'k' }, { id: 'x' }, { id: 'y', intelSeed: 'z' }, null];
  assert.deepEqual(US.seedSiblings(items, ['k']), ['p1', 'p2']);
  assert.deepEqual(US.seedSiblings(items, ['p1']), ['k', 'p2']);
  assert.deepEqual(US.seedSiblings(items, ['p1', 'p2', 'k']), []);
  assert.deepEqual(US.seedSiblings(items, ['x', 'y']), []);
});

test('12: ortak modullerin disa aktarimlari tam; bos govde firlatmaz', () => {
  for (const n of ['normalizeCommand', 'commandIndex', 'linkProblems', 'linkOk', 'pruneLinks', 'childrenOf', 'descendantsOf', 'ancestorsOf', 'ownViewers',
    'ownFactionsOf', 'commandView', 'closedToOwnSide', 'revealPlan', 'remapLinks', 'nextCommandName', 'levelOfEchelon', 'linkRoots']) assert.equal(typeof C[n], 'function', n);
  for (const n of ['unitStamp', 'planSizes', 'splitMatrix', 'splitRows', 'splitWing', 'ringPositions', 'applyPattern', 'openNames', 'splitItem', 'seedSiblings']) assert.equal(typeof US[n], 'function', n);
  for (const n of ['mergePlan', 'mergeExposure']) assert.equal(typeof UM[n], 'function', n);
  assert.deepEqual([US.SPLIT_MAX, US.SPLIT_ROWS_MAX], [200, 20]);
  for (const [name, mod] of Object.entries({ C, US, UM, BL })) {
    for (const [n, fn] of Object.entries(mod)) if (typeof fn === 'function') assert.doesNotThrow(() => fn(), `${name}.${n}`);
  }
  for (const rel of ['command', 'units-split', 'units-merge', 'battle-limits']) {
    const src = raw(`shared/${rel}.js`);
    assert.match(src.split('\n')[0], /^\/\/ Nomos: kurgusal Model BM kriz haritasi/, rel);
    assert.equal(src.includes('\r'), false, `${rel} LF`);
    assert.equal(/[—‘’“”]/.test(src), false, rel);
  }
});

// ---------------------------------------------------------------- 1.7 gizlilik listeleri

test('1.7: dort alan delegenin hicbir kopyasinda yok; ozel alan listesinde ve delege karsilastirmasinin disinda', () => {
  const FIELDS = ['command', 'commandId', 'intelSeed', 'forcesFor'];
  const del = { id: 'p_del', role: 'delegate', groupIds: [] };
  const item = { id: 'itm_aaaaaa', type: 'marker', layerId: 'l1', title: 'x', factionId: 'f1', geometry: { type: 'Point', coordinates: [1, 1] }, visibility: { mode: 'public' },
    command: { level: 'army' }, commandId: 'itm_bbbbbb', intelSeed: 'itm_cccccc', forcesFor: { profiles: ['p_del'], groups: [] } };
  const layer = { id: 'l1', order: 0, visibility: { mode: 'public' } };
  const full = filterStateFor({ session: { id: 's1' }, profiles: [del], groups: [], layers: [layer], items: [item], countries: {} }, del);
  for (const out of [viewOfItem(del, item, layer), full.items[0]]) for (const k of FIELDS) assert.equal(k in out, false, k);
  for (const k of FIELDS) {
    assert.ok(WAR_ITEM_FIELDS.includes(k), k);
    assert.equal(k in withoutWarFields(item), false, k);
  }
  // SPEC-v35 1.5: listenin sonuna ekonomik tesis alanlari eklendi (economy, economyView); dort alan yine listede
  assert.match(raw('shared/visibility.js'), /const WAR_SECRET_FIELDS = \[[^\]]*'command', 'commandId', 'intelSeed', 'forcesFor'(?:, 'economy', 'economyView')?(?:, 'cover')?(?:, 'siege')?(?:, 'payer')?(?:, 'toll', 'tollView')?\]/);
  for (const rel of ['test/araclar-rastgele.test.js', 'test/v6-server.test.js']) {
    const src = raw(rel);
    const at = src.indexOf('const SECRET_KEYS =');
    const block = src.slice(at, src.indexOf(']', at));
    for (const k of FIELDS) assert.ok(block.includes(`'${k}'`) || block.includes(`"${k}"`), `${rel} ${k}`);
  }
});

// ---------------------------------------------------------------- 12 arazi on adimi tasindi

test('12: terrainForBattle server/battle-terrain.js\'te; realtime.js ayni nesneyi disa aktarir', async () => {
  const bt = await import('../../server/battle-terrain.js');
  assert.equal(realtime.terrainForBattle, bt.terrainForBattle);
  assert.equal(realtime.TERRAIN_WAIT_MS, bt.TERRAIN_WAIT_MS);
  assert.equal(bt.TERRAIN_WAIT_MS, 15000);
  const src = raw('server/battle-terrain.js');
  assert.match(src.split('\n')[0], /^\/\/ Nomos: kurgusal Model BM kriz haritasi/);
  assert.equal(src.includes('\r'), false);
  assert.equal(/function terrainForBattle/.test(raw('server/realtime.js')), false, 'govde tek yerde');
});

test('6.2 kapisi: motor farPair ve pointTerrain verirse arazi adimina birlik turleriyle iletilir, vermezse null gider', async () => {
  const admin = makeProfile({ username: 'masa', role: 'admin', passHash: 'x' });
  const s = newSessionData({ name: 'Deneme', admin });
  s.factions = [{ id: 'fac_aaaaaa', name: 'A' }, { id: 'fac_bbbbbb', name: 'B' }];
  s.unitTypes = [{ id: 'unt_aaaaaa', name: 'P', category: 'infantry' }];
  const mk = (id, f) => ({ id, type: 'marker', title: id, factionId: f, geometry: { type: 'Point', coordinates: [35, 33] }, forces: [{ typeId: 'unt_aaaaaa', count: 5 }] });
  s.items = [mk('itm_aaaaaa', 'fac_aaaaaa'), mk('itm_bbbbbb', 'fac_bbbbbb')];
  const run = async (war) => {
    const seen = [];
    await createWarRunner().prepare({
      s, sid: 'x', op: { kind: 'battle:simulate', sideA: ['itm_aaaaaa'], sideB: ['itm_bbbbbb'], force: true }, ctx: {}, war,
      terrainForBattle: async (...a) => { seen.push(a); return {}; },
    });
    return seen[0];
  };
  const base = { simulateBattle: () => ({}), pairTerrain: async () => null };
  assert.equal((await run(base))[3], null);
  assert.equal((await run({ ...base, farPair: () => null }))[3], null, 'ikisi birden gerekir');
  assert.equal((await run({ ...base, pointTerrain: async () => null }))[3], null);
  const helpers = { farPair: () => null, pointTerrain: async () => null };
  const got = (await run({ ...base, ...helpers }))[3];
  assert.equal(got.farPair, helpers.farPair);
  assert.equal(got.pointTerrain, helpers.pointTerrain);
  assert.equal(got.unitTypes, s.unitTypes);
});
