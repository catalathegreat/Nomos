// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi), butun sayilar oyun verisidir. SPEC-v47 C1 (teslim alma, esir defteri,
// birligin yerine donmesi) ve C5 (kaybi yerine koymanin tutari: masa raporda, birligin kendi tarafi panelinde).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { army, battle, country, delegate, track, unit } from '../yardimcilar/v41-s-ortak.js';
import { applyOp, upgradeSession } from '../../server/ops.js';
import { buildFullState, captureState } from '../../server/realtime.js';
import { captureHistory, createHistory } from '../../server/undo.js';
import { filterStateFor } from '../../shared/visibility.js';
import { normalizeFaction, normalizeItem } from '../../shared/schema.js';
import { captorsOf, peopleOf, prisonerHomes } from '../../shared/prisoners.js';
import { reinforcePlans, replacementCost } from '../../shared/reinforce.js';
import { upkeepBook } from '../../shared/upkeep-view.js';
import { unitStamp } from '../../shared/units-split.js';
import { unitTypesOf } from '../../shared/army.js';
import { templateFromSession } from '../../server/template.js';

const KM = 1 / 111.19;
const item = (c, id) => c.s.items.find((x) => x.id === id);
const held = (c, id) => (c.s.factions.find((f) => f.id === id).held || []);
// Guney'in birligi (3.000 piyade, 10 tank, 50 iyilesen) uc yandan cevrili ve ikmalsiz; Dogu da dusman ama uzakta
function scene({ days = '2026-05-10', extra = {} } = {}) {
  const c = country('middle');
  country('middle', { id: 'SYR', c });
  c.act('session:update', { patch: { settings: { gameDate: '2026-03-01' } } });
  const a = army(c, 'TUR', 'Kuzey');
  const b = army(c, 'SYR', 'Guney');
  const d = c.act('faction:create', { faction: { name: 'Dogu' } }).data.faction.id;
  for (const x of [a, d]) c.act('faction:relation', { a: x, b, relation: 'hostile' });
  c.act('unitType:create', { unitType: { id: 'u_tanklar', name: 'Tank', category: 'tank' } });
  const at = ([x, y]) => [35 + (x * KM) / Math.cos((39 * Math.PI) / 180), 39 + y * KM];
  const me = unit(c, b, 3000, at([0, 0]), { title: 'Kale 1', cutOff: true, ...extra });
  c.act('item:update', { id: me, patch: { forces: [{ typeId: 'u_piyade', count: 3000 }, { typeId: 'u_tanklar', count: 10 }], recovering: [{ typeId: 'u_piyade', count: 50 }], veterancy: 2 } });
  for (const p of [[0, 10], [12, 0], [0, -14]]) unit(c, a, 9000, at(p));
  unit(c, d, 9000, at([60, 60]));
  if (days) c.act('session:update', { patch: { settings: { gameDate: days } } });
  return { c, a, b, d, me };
}
const PEOPLE = 3000 + 50 + 10 * 4; // piyade, iyilesen, tank murettebati

test('C1: kusatan taraf basta, sonra yakin dusman; esir sayisi askerle murettebatin toplami', () => {
  const { c, a, d, me } = scene();
  assert.deepEqual(captorsOf(c.s, item(c, me)).map((x) => [x.id, x.around, x.hostile]), [[a, 3, true], [d, 0, true]]);
  assert.equal(peopleOf(item(c, me), unitTypesOf(c.s)), PEOPLE);
  c.act('faction:create', { faction: { name: 'Seyirci' } });
  assert.equal(captorsOf(c.s, item(c, me)).at(-1).hostile, false, 'dusman olmayan en sonda');
});

test('C1: teslim alma defteri yazar, birlik haritadan kalkar, gideri durur, gunluk adiyla yazar; tek geri al', () => {
  const { c, a, b, me } = scene();
  const h = track(c);
  const before = JSON.stringify([c.s.items, c.s.factions]);
  assert.ok(upkeepBook(c.s).army('SYR').sum > 0);
  const r = c.act('unit:surrender', { id: me, to: a });
  assert.equal(r.data.count, PEOPLE);
  assert.equal(item(c, me), undefined);
  assert.deepEqual(held(c, a).map((x) => [x.factionId, x.count, x.units.map((u) => u.id)]), [[b, PEOPLE, [me]]]);
  assert.equal(upkeepBook(c.s).army('SYR').sum, 0, 'gideri durdu');
  assert.match(r.log.title, /^Kale 1 teslim oldu: 3\.090 esir \(Kuzey\)$/);
  assert.match(r.log.titleEn, /^Kale 1 surrendered: 3,090 prisoners \(Kuzey\)$/);
  h.undo();
  assert.equal(JSON.stringify([c.s.items, c.s.factions]), before);
  h.redo();
  assert.equal(held(c, a)[0].count, PEOPLE);
});

test('C1: direnci bitmemis, tarafsiz, kendi tarafina ya da delegece teslim reddedilir', () => {
  const { c, a, b, me } = scene({ days: '2026-03-20' });
  assert.throws(() => c.act('unit:surrender', { id: me, to: a }), /teslim olacak durumda değil/);
  c.act('session:update', { patch: { settings: { gameDate: '2026-05-10' } } });
  assert.throws(() => c.act('unit:surrender', { id: me, to: b }), /kendi insanlarını esir tutamaz/);
  assert.throws(() => c.act('unit:surrender', { id: me, to: 'yok' }), /Taraf bulunamadı/);
  assert.throws(() => c.act('unit:surrender', { id: 'yok', to: a }), /artık haritada değil/);
  c.act('item:update', { id: me, patch: { cutOff: false } });
  assert.throws(() => c.act('unit:surrender', { id: me, to: a }), /teslim olacak durumda değil/, 'ikmal yeniden acildi');
  assert.equal(held(c, a).length, 0);
});

test('C1: esirlerin hepsi birakilinca birlik yerine, araclariyla ve ikmalli doner; tek geri al', () => {
  const { c, a, b, me } = scene();
  const was = item(c, me);
  c.act('unit:surrender', { id: me, to: a });
  const [home] = prisonerHomes(c.s, a, b);
  assert.deepEqual([home.id, home.from, home.back], [me, PEOPLE, true]);
  const h = track(c);
  const before = JSON.stringify([c.s.items, c.s.factions]);
  c.act('faction:prisoners', { id: a, factionId: b, count: 0, to: me });
  const back = item(c, me);
  for (const k of ['forces', 'recovering', 'geometry', 'title', 'veterancy', 'factionId', 'layerId', 'visibility', 'icon', 'ammo']) assert.deepEqual(back[k], was[k], k);
  assert.equal('cutOff' in back || 'siege' in back, false, 'ikmal hatti acik baslar');
  assert.equal(held(c, a).length, 0);
  h.undo();
  assert.equal(JSON.stringify([c.s.items, c.s.factions]), before, 'birlik ve defter birlikte geri');
});

test('C1: bir kismi birakilinca o oranda doner, kalan esir sayi olarak durur; insanindan cogu reddedilir', () => {
  const { c, a, b, me } = scene();
  c.act('unit:surrender', { id: me, to: a });
  const other = unit(c, b, 500, [38, 39], { title: 'Baska' });
  c.act('faction:prisoners', { id: a, factionId: b, count: PEOPLE + 400 }); // masa catismadan gelen 400 esiri elle ekledi
  assert.throws(() => c.act('faction:prisoners', { id: a, factionId: b, count: 0, to: me }), /en çok 3\.090 esir dönebilir/);
  c.act('faction:prisoners', { id: a, factionId: b, count: PEOPLE + 400 - PEOPLE / 2, to: me });
  assert.deepEqual(item(c, me).forces, [{ typeId: 'u_piyade', count: 1500 }, { typeId: 'u_tanklar', count: 5 }]);
  assert.deepEqual(held(c, a), [{ factionId: b, count: PEOPLE / 2 + 400 }], 'saklanan hal kullanildi');
  // kalanlar secilen birlige katilir
  c.act('faction:prisoners', { id: a, factionId: b, count: 400, to: other });
  assert.equal(item(c, other).recovering.reduce((n, x) => n + x.count, 0), PEOPLE / 2);
});

test('C1: tesis ve sehir haritada kalir, birlik yerine ayni ikona doner; yer doluysa ayri birlik olur', () => {
  const { c, a, b, me } = scene();
  c.act('item:update', { id: me, patch: { economy: { kind: 'factory', owner: 'SYR', income: 1e9, upkeep: 1e8 } } });
  c.act('unit:surrender', { id: me, to: a });
  const left = item(c, me);
  assert.ok(left.economy, 'tesis duruyor');
  for (const k of ['forces', 'recovering', 'cutOff', 'siege', 'veterancy']) assert.equal(k in left, false, k);
  const saved = JSON.stringify(c.s);
  c.act('faction:prisoners', { id: a, factionId: b, count: 0, to: me });
  assert.equal(item(c, me).forces[0].count, 3000);
  assert.equal(item(c, me).veterancy, 2);
  assert.ok(item(c, me).economy);
  Object.assign(c.s, JSON.parse(saved));
  c.act('item:update', { id: me, patch: { forces: [{ typeId: 'u_piyade', count: 700 }] } });
  const n = c.s.items.length;
  c.act('faction:prisoners', { id: a, factionId: b, count: 0, to: me });
  assert.equal(c.s.items.length, n + 1);
  assert.equal(item(c, me).forces[0].count, 700);
  assert.equal('economy' in c.s.items.at(-1), false, 'tesis ikilenmez');
});

test('C1: yer bu arada dolduysa donen birlik sehri, komutanligi ve iyilesenleri bozmaz', () => {
  const back = (patch, meanwhile) => {
    const { c, a, b, me } = scene();
    c.act('item:update', { id: me, patch });
    c.act('unit:surrender', { id: me, to: a });
    c.act('item:update', { id: me, patch: meanwhile });
    c.act('faction:prisoners', { id: a, factionId: b, count: 0, to: me });
    assert.equal(c.s.items.at(-1).forces[0].count, 3000);
    return [item(c, me), c.s.items.at(-1)];
  };
  const fresh = { forces: [{ typeId: 'u_piyade', count: 700 }] };
  const [town, unitOfTown] = back({ icon: { key: 'zm:capital' } }, fresh);
  assert.deepEqual([town.icon.key, unitOfTown.icon.key], ['zm:capital', 'zm:infantry'], 'ikinci bir baskent dogmaz');
  const [post, unitOfPost] = back({ command: { level: 'brigade' } }, fresh);
  assert.ok(post.command);
  assert.equal('command' in unitOfPost, false, 'ikinci bir komutanlik dogmaz');
  const [works] = back({ economy: { kind: 'factory', owner: 'SYR', income: 1e9, upkeep: 1e8 } }, { recovering: [{ typeId: 'u_piyade', count: 400 }] });
  assert.equal(works.recovering[0].count, 400, 'garnizonun iyilesenleri silinmez');
});

test('C1: odeyen ulke bu arada kalktiysa donen birlik kendi tarafinin giderine yazilir', () => {
  const { c, a, b, me } = scene();
  const ring = [[50, 50], [51, 50], [51, 51], [50, 51], [50, 50]];
  const state = c.act('item:create', { item: { type: 'polygon', kind: 'state', title: 'Gecici Devlet', geometry: { type: 'Polygon', coordinates: [ring] }, layerId: c.s.layers[0].id } }).data.item.id;
  c.act('item:update', { id: me, patch: { payer: state } });
  c.act('unit:surrender', { id: me, to: a });
  c.act('item:delete', { id: state });
  c.act('faction:prisoners', { id: a, factionId: b, count: 0, to: me });
  assert.equal('payer' in item(c, me), false);
  assert.ok(upkeepBook(c.s).army('SYR').sum > 0);
});

test('C1: insansiz birlik teslim olunca gunluk "0 esir" demez; geri al kayittan sonra da calisir', () => {
  const { c, a, me } = scene();
  c.act('unitType:create', { unitType: { id: 'u_ihalar', name: 'IHA', category: 'loitering_munition' } });
  c.act('item:update', { id: me, patch: { forces: [{ typeId: 'u_ihalar', count: 20 }], recovering: null } });
  const r = c.act('unit:surrender', { id: me, to: a });
  assert.deepEqual([r.data.count, r.log.title, r.log.titleEn], [0, 'Kale 1 teslim oldu (Kuzey)', 'Kale 1 surrendered (Kuzey)']);
  assert.equal(held(c, a).length, 0);
  // sunucu yeniden acilir: gecmis dosyadan okunur, teslim tek adimda geri gelir
  const x = scene();
  const before = JSON.stringify([x.c.s.items, x.c.s.factions]);
  const first = createHistory();
  const tab = 'sekmeAnahtari_v47c01';
  const was = captureHistory(x.c.s, captureState(x.c.s));
  const op = { kind: 'unit:surrender', id: x.me, to: x.a };
  first.record(x.c.s, { profile: x.c.admin, tab, op, res: applyOp(x.c.s, x.c.admin, op, {}), before: was, now: 1e6 });
  const doc = JSON.parse(first.dump(x.c.s).text);
  const s2 = upgradeSession(JSON.parse(JSON.stringify(x.c.s)), () => {});
  const admin = s2.profiles.find((p) => p.id === x.c.admin.id);
  const second = createHistory({ load: () => doc });
  applyOp(s2, admin, { kind: 'history:undo' }, { history: second.forTab(s2, admin, tab) });
  assert.equal(s2.items.find((i) => i.id === x.me).forces[0].count, 3000);
  const sorted = (list) => [...list].sort((p, q) => (p.id < q.id ? -1 : 1));
  const [items, factions] = JSON.parse(before);
  assert.deepEqual(sorted(JSON.parse(JSON.stringify(s2.items))), sorted(items));
  assert.deepEqual(JSON.parse(JSON.stringify(s2.factions)), factions);
});

test('C1: saklanan birlik kayittan ayni gecer, bozugu dusup sayisi kalir; turu silinemez; delege ve sablon gormez', () => {
  const { c, a, b, me } = scene();
  const who = delegate(c, 'kuzeyli');
  c.act('faction:update', { id: a, patch: { parties: { profiles: [who.id], groups: [] } } });
  c.act('unit:surrender', { id: me, to: a });
  const raw = JSON.parse(JSON.stringify(c.s));
  const again = upgradeSession(JSON.parse(JSON.stringify(raw)), () => {});
  assert.deepEqual(JSON.parse(JSON.stringify(again.factions)), raw.factions, 'acilista degismez');
  const f = normalizeFaction({ ...raw.factions.find((x) => x.id === a), held: [{ factionId: b, count: 9, units: [{ type: 'marker', factionId: a, id: 'i_baska' }, 5, null, { type: 'yok', factionId: b }] }] });
  assert.deepEqual(f.held, [{ factionId: b, count: 9 }]);
  assert.throws(() => c.act('unitType:delete', { id: 'u_tanklar' }), /teslim olan "Kale 1" birliğinde/);
  assert.equal(JSON.stringify(filterStateFor(buildFullState(c.s), who)).includes('Kale 1'), false);
  assert.equal(JSON.stringify(templateFromSession(c.s)).includes('Kale 1'), false);
});

test('C1: saklanan birligin katmani ya da istihbarat girisi bu arada silindiyse birlik yine doner', () => {
  const { c, a, b, me } = scene();
  const who = delegate(c, 'casus');
  const l2 = c.act('layer:create', { layer: { name: 'Gecici' } }).data.layer.id;
  c.act('item:update', { id: me, patch: { layerId: l2, visibility: { mode: 'admin' } } });
  c.act('faction:update', { id: a, patch: { parties: { profiles: [who.id], groups: [] } } });
  c.act('intel:reveal', { itemId: me, factionId: a });
  assert.ok(item(c, me).intel);
  c.act('unit:surrender', { id: me, to: a });
  c.act('layer:delete', { id: l2 });
  c.act('profile:delete', { id: who.id });
  unit(c, b, 10, [39, 39]);
  c.act('faction:prisoners', { id: a, factionId: b, count: 0, to: me });
  assert.ok(c.s.layers.some((l) => l.id === item(c, me).layerId));
  assert.equal('intel' in item(c, me), false);
});

// ---------------------------------------------------------------- C5

function fought({ payer = null, woundedReturn = 0.6, loss = { killed: 1000, wounded: 1000, captured: 0 } } = {}) {
  const c = country('middle');
  country('middle', { id: 'SYR', c });
  const a = army(c, 'TUR', 'Kuzey');
  const b = army(c, 'SYR', 'Guney');
  c.act('faction:relation', { a, b, relation: 'hostile' });
  c.act('session:balance', { patch: { woundedReturn } });
  c.act('layer:update', { id: c.s.layers[0].id, patch: { visibility: { mode: 'public' } } });
  const at = unit(c, a, 20000, [35, 39]);
  const bt = unit(c, b, 20000, [35.02, 39]);
  if (payer) c.act('item:update', { id: at, patch: { payer } });
  const r = battle(c, [at], [bt], { [at]: loss, [bt]: { killed: 100, wounded: 0, captured: 0 } }, { apply: false });
  return { c, a, b, at, bt, r };
}

test('C5: iki yanin tutari ayri; donecek yarali ve onarilacak arac sayilmaz, harcanan ve gemideki ucak sayilir', () => {
  const { c, at, r } = fought();
  const { sides, items } = replacementCost(c.s, r);
  const [x] = sides.get('A').payers;
  assert.deepEqual([x.owner, x.count], ['TUR', 1000 + 400], '1.000 olu ve donmeyen 400 yarali');
  assert.deepEqual([sides.get('B').payers[0].owner, sides.get('B').payers[0].count], ['SYR', 100]);
  assert.equal(items.get(at).cost, x.cost);
  // "Takviye et" ile ayni birim fiyat
  const plan = reinforcePlans(c.s, [at], [{ key: 'p25', share: 0.25 }]).p25;
  const ratio = x.cost / x.count / (plan.payers[0].cost / plan.payers[0].count);
  assert.ok(Math.abs(ratio - 1) < 1e-6, String(ratio));
  // gercek rapor satirlari: tank onarimi, kamikaze harcamasi, ucak gemisinin hava grubu
  for (const [id, category] of [['u_tanklar', 'tank'], ['u_kamikaze', 'loitering_munition'], ['u_gemiler', 'carrier'], ['u_ucaklar', 'fighter']]) c.act('unitType:create', { unitType: { id, name: id, category } });
  const line = (typeId, o) => ({ typeId, before: 50, after: 50 - o.lost, ...o });
  const rep = { ...r, basis: [{ itemId: at, lines: [{ typeId: 'u_gemiler', count: 2, embarked: [{ typeId: 'u_ucaklar', count: 60 }] }] }],
    sides: [{ key: 'A', units: [{ itemId: at, lines: [line('u_tanklar', { lost: 10, damaged: 4 }), line('u_kamikaze', { lost: 30, spent: 30 }), line('u_gemiler', { lost: 0, wingAfter: { u_ucaklar: 45 } })] }] }] };
  assert.equal(replacementCost(c.s, rep).sides.get('A').payers[0].count, 6 + 30 + 15);
});

test('C5: odeyeni olmayan birimin bedeli yazilmaz ama sayisi soylenir; "Savaşın ülkelere etkisi" 0 iken tutar yok', () => {
  const { c, r } = fought({ payer: '-' });
  const x = replacementCost(c.s, r).sides.get('A');
  assert.deepEqual([x.payers, x.free], [[], 1400]);
  const y = fought();
  y.c.act('session:balance', { patch: { economyImpact: 0 } });
  assert.deepEqual(replacementCost(y.c.s, y.r).sides.get('A'), { payers: [], free: 1400 });
});

test('C5: uygulaninca tutari yalniz birligin kendi tarafi okur; rakip, gizli guc, taraf degisimi ve elle odeyende gitmez', () => {
  const { c, a, b, at, r } = fought();
  const own = delegate(c, 'kuzeyli');
  const foe = delegate(c, 'guneyli');
  c.act('faction:update', { id: a, patch: { parties: { profiles: [own.id], groups: [] } } });
  c.act('faction:update', { id: b, patch: { parties: { profiles: [foe.id], groups: [] } } });
  const { cost } = replacementCost(c.s, r).items.get(at);
  const seen = (p) => filterStateFor(buildFullState(c.s), p).items.find((x) => x.id === at);
  c.act('battle:apply', { id: r.id });
  assert.equal(item(c, at).toll.cost, cost);
  assert.equal(seen(own).tollView.cost, cost);
  for (const p of [own, foe]) assert.equal('toll' in seen(p), false);
  assert.equal('tollView' in seen(foe), false);
  assert.deepEqual(normalizeItem(item(c, at)).toll, item(c, at).toll, 'kayittan gecer');
  c.act('item:update', { id: at, patch: { toll: { cost: 5, code: 'X', f: a } } });
  assert.equal(item(c, at).toll.cost, cost, 'yamadan yazilmaz');
  c.act('item:update', { id: at, patch: { forcesHidden: true } });
  assert.equal('tollView' in seen(own), false, 'gucu gizlenmis birlik');
  c.act('item:update', { id: at, patch: { forcesHidden: false, factionId: b } });
  assert.equal('tollView' in seen(foe), false, 'yeni tarafi eski kaybi okumaz');
  // elle odeyen: para birimi odeyeni ele verirdi
  const x = fought({ payer: 'SYR' });
  x.c.act('battle:apply', { id: x.r.id });
  assert.equal('toll' in item(x.c, x.at), false);
  // "Eksikleri tamamla" tutari kaldirir; sonraki kayipsiz catisma da
  c.act('item:update', { id: at, patch: { factionId: a } });
  c.act('unit:reinforce', { ids: [at], size: 'full' });
  assert.equal('toll' in item(c, at), false);
});

test('C5: kayipsiz eski birlikte alan yok; bolununce tutar ana birlikte kalir', () => {
  const { c, at, bt, r } = fought({ loss: { killed: 0, wounded: 0, captured: 0 } });
  c.act('battle:apply', { id: r.id });
  assert.equal('toll' in item(c, at), false);
  assert.ok(item(c, bt).toll.cost > 0);
  const n = c.s.items.length;
  c.act('unit:split', { id: bt, rows: [{ count: 2, pattern: '{n}. Alay', mode: 'equal' }], rest: 'main', keep: 'first', spreadKm: 5, expect: unitStamp(item(c, bt), c.s.layers[0]) });
  assert.ok(c.s.items.length > n);
  assert.equal(c.s.items.filter((x) => x.toll).length, 1);
});
