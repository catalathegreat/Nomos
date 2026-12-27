// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v25 4: birlestirme cekirdegi (shared/units-merge.js).
// Sayilar oyun puanidir. Bol + geri birlestir ilk hali verir (11.2); gorunurluk duzeyleri 0-3 (4.3).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergePlan, mergeExposure, mergedState, MERGE_TEXT } from '../../shared/units-merge.js';
import { splitItem, unitStamp } from '../../shared/units-split.js';
import { pruneLinks } from '../../shared/command.js';
import { normalizeItem } from '../../shared/schema.js';
import { sightOf } from '../../shared/visibility.js';

const TYPES = [
  { id: 'unt_aaaaaa', name: 'Asker', category: 'infantry' }, { id: 'unt_bbbbbb', name: 'Tank', category: 'tank' }, { id: 'unt_cccccc', name: 'Top', category: 'artillery' },
  { id: 'unt_hhhhhh', name: 'Karargah', category: 'hq' }, { id: 'unt_gggggg', name: 'Gemi', category: 'carrier', airWingMax: 40 }, { id: 'unt_jjjjjj', name: 'Jet', category: 'fighter' },
  { id: 'unt_kkkkkk', name: 'Heli', category: 'helicopter' },
];
const [A, B, CC, HQ, SHIP, JET, HELI] = TYPES.map((x) => x.id);
const P = (id, groupIds = [], role = 'delegate') => ({ id, role, groupIds, displayName: id, username: id });
const OWN = P('p_ownown1');
const OWN2 = P('p_ownown2');
const FOE = P('p_foefoe1');
const OTHER = P('p_othero1');
const state = (items, extra = {}) => ({
  items, unitTypes: TYPES, layers: [{ id: 'l_aaaaaa', visibility: { mode: 'admin' }, locked: false }, { id: 'l_public', visibility: { mode: 'public' } }],
  profiles: [P('p_adm001', [], 'admin'), OWN, OWN2, FOE, OTHER], groups: [{ id: 'g_aaaaaa', name: 'Kabine' }],
  factions: [{ id: 'f_aaaaaa', parties: { profiles: [OWN.id, OWN2.id], groups: [] } }, { id: 'f_bbbbbb', parties: { profiles: [FOE.id], groups: [] } }], ...extra,
});
const unit = (id, extra = {}) => normalizeItem({
  id, type: 'marker', layerId: 'l_aaaaaa', title: id, factionId: 'f_aaaaaa', geometry: { type: 'Point', coordinates: [35, 33] }, createdAt: 1000,
  forces: [{ typeId: A, count: 100 }], ...extra,
});
const vis = (...ids) => ({ visibility: { mode: 'custom', allowedProfiles: ids, allowedGroups: [] } });
const merge = (st, ids, into, opts) => mergePlan(st, ids, into, opts);
const err = (st, ids, into, opts) => merge(st, ids, into, opts).error.tr;
const forces = (it) => Object.fromEntries((it.forces || []).map((x) => [x.typeId, x.count]));

test('4.1, 4.2, 4.7: kimlikler, taraf, en az iki birlik, kalacak ikon', () => {
  const st = state([unit('i_birbir1'), unit('i_ikiiki1'), unit('i_baska11', { factionId: 'f_bbbbbb' }), unit('i_bosbos1', { forces: [] }), unit('i_bosbos2', { forces: [] }),
    unit('i_tarsiz1', { factionId: undefined }), unit('i_tarsiz2', { factionId: undefined }), { ...unit('i_cizgi11'), type: 'label' }]);
  for (const ids of [[], ['i_birbir1'], ['i_birbir1', 'i_birbir1'], null, 'x', ['i_birbir1', 5], ['i_birbir1', 'i_yokyok1'], ['i_birbir1', 'i_cizgi11'], ['i_bosbos1', 'i_bosbos2']]) {
    assert.equal(err(st, ids, (ids || [])[0]), 'Birleştirmek için en az iki birlik seçin', JSON.stringify(ids));
  }
  assert.equal(err(st, ['i_birbir1', 'i_baska11'], 'i_birbir1'), 'Yalnız aynı tarafın birlikleri birleşir');
  assert.equal(err(st, ['i_birbir1', 'i_tarsiz1'], 'i_birbir1'), 'Yalnız aynı tarafın birlikleri birleşir');
  assert.equal(err(st, ['i_birbir1', 'i_ikiiki1'], 'i_baska11'), 'Kalacak ikon seçilenlerden biri olmalı');
  assert.equal(merge(st, ['i_tarsiz1', 'i_tarsiz2'], 'i_tarsiz1').error, undefined, 'hepsi tarafsizsa olur');
  assert.equal(err(st, Array.from({ length: 501 }, (_, i) => `i_x${i}`), 'i_x0'), MERGE_TEXT.few.tr);
  for (const t of Object.values(MERGE_TEXT)) if (typeof t === 'object') assert.ok(t.tr && t.en);
});

test('4.2: sayilar tur basina toplanir, into\'nun sifir satiri kalir; tavanlar sessiz kirpmaz', () => {
  const st = state([unit('i_birbir1', { forces: [{ typeId: B, count: 0 }, { typeId: A, count: 5 }] }), unit('i_ikiiki1', { forces: [{ typeId: A, count: 7 }, { typeId: CC, count: 2 }, { typeId: HQ, count: 0 }] })]);
  const r = merge(st, ['i_birbir1', 'i_ikiiki1'], 'i_birbir1');
  assert.deepEqual(r.item.forces, [{ typeId: B, count: 0 }, { typeId: A, count: 12 }, { typeId: CC, count: 2 }]);
  assert.equal(r.item.id, 'i_birbir1');
  const big = state([unit('i_birbir1', { forces: [{ typeId: A, count: 6000000 }] }), unit('i_ikiiki1', { forces: [{ typeId: A, count: 6000000 }] })]);
  assert.deepEqual(merge(big, ['i_birbir1', 'i_ikiiki1'], 'i_birbir1').error, { tr: "Asker: sayı 10.000.000'u aşıyor", en: 'Asker: the count exceeds 10,000,000' });
  const ok = state([unit('i_birbir1', { forces: [{ typeId: A, count: 6000000 }] }), unit('i_ikiiki1', { forces: [{ typeId: A, count: 4000000 }] })]);
  assert.equal(merge(ok, ['i_birbir1', 'i_ikiiki1'], 'i_birbir1').item.forces[0].count, 10000000);
  const ids = Array.from({ length: 61 }, (_, i) => `unt_${'abcdefghjk'[Math.floor(i / 10)]}${'abcdefghjk'[i % 10]}xxxx`);
  const many = state([unit('i_birbir1', { forces: ids.slice(0, 31).map((typeId) => ({ typeId, count: 1 })) }), unit('i_ikiiki1', { forces: ids.slice(31).map((typeId) => ({ typeId, count: 1 })) })]);
  assert.deepEqual(merge(many, ['i_birbir1', 'i_ikiiki1'], 'i_birbir1').error, { tr: 'Birleşik birlikte 61 satır olurdu; en fazla 60', en: 'The merged unit would have 61 rows; the limit is 60' });
});

test('4.2: hava grubu; tanimli ve tanimsiz karisik ret, 12 tur, kapasite toplami', () => {
  const ship = (n, embarked) => ({ forces: [{ typeId: SHIP, count: n, ...(embarked ? { embarked } : {}) }] });
  const st = (a, b) => state([unit('i_birbir1', a), unit('i_ikiiki1', b)]);
  const go = (a, b) => merge(st(a, b), ['i_birbir1', 'i_ikiiki1'], 'i_birbir1');
  assert.deepEqual(go(ship(1, [{ typeId: JET, count: 30 }]), ship(2, [{ typeId: HELI, count: 5 }, { typeId: JET, count: 10 }])).item.forces[0],
    { typeId: SHIP, count: 3, embarked: [{ typeId: HELI, count: 5 }, { typeId: JET, count: 40 }] }); // SPEC-v26 3: ikinci geminin sirasi (Heli, Jet)
  assert.deepEqual(go(ship(1, []), ship(1)).error, { tr: 'Gemi: bazılarında hava grubu tanımlı, bazılarında değil; önce eşitleyin', en: 'Gemi: some have an air group set and some do not; align them first' });
  assert.equal('embarked' in go(ship(1), ship(1)).item.forces[0], false);
  assert.deepEqual(go(ship(1, []), ship(1, [])).item.forces[0].embarked, []);
  assert.equal(go(ship(1, [{ typeId: JET, count: 0 }]), ship(2, [])).item.forces[0].embarked[0].count, 0);
  assert.equal(go(ship(0), ship(2, [{ typeId: JET, count: 3 }])).item.forces[0].embarked[0].count, 3, 'gemisi olmayan satir tanimsiz sayilmaz');
  const thirteen = Array.from({ length: 13 }, (_, i) => `unt_wing${'abcdefghjklmn'[i]}x`);
  const types = [...TYPES, ...thirteen.map((id) => ({ id, name: id, category: 'fighter' }))];
  const t13 = { ...st(ship(5, thirteen.slice(0, 7).map((typeId) => ({ typeId, count: 1 }))), ship(5, thirteen.slice(7).map((typeId) => ({ typeId, count: 1 })))), unitTypes: types };
  assert.equal(merge(t13, ['i_birbir1', 'i_ikiiki1'], 'i_birbir1').error.tr, 'Bir uçak gemisinde en fazla 12 hava aracı türü olabilir');
  assert.equal(go(ship(1, [{ typeId: JET, count: 40 }]), ship(1, [{ typeId: JET, count: 10 }])).error, undefined, 'toplam yeter');
  const over = state([unit('i_birbir1', { forces: [{ typeId: SHIP, count: 1, embarked: [{ typeId: JET, count: 90 }] }] }), unit('i_ikiiki1', ship(1, []))]);
  assert.equal(err(over, ['i_birbir1', 'i_ikiiki1'], 'i_birbir1'), 'Hava grubu gemilerin kapasitesini aşıyor; önce hava grubunu düzeltin');
});

test('4.2: onarim ve iyilesen (tur, tarih) basina toplam, 60 satir; cephane, kidem, catisma agirlikli ortalama asagi', () => {
  const st = state([unit('i_birbir1', { forces: [{ typeId: A, count: 1 }], ammo: 100, veterancy: 3, battles: 10, repairs: [{ typeId: B, count: 2, readyOn: '2026-01-01' }] }),
    unit('i_ikiiki1', { forces: [{ typeId: A, count: 2 }], ammo: 51, veterancy: 2, battles: 1, repairs: [{ typeId: B, count: 3, readyOn: '2026-01-01' }, { typeId: B, count: 1 }], recovering: [{ typeId: A, count: 4 }] })]);
  const { item } = merge(st, ['i_birbir1', 'i_ikiiki1'], 'i_birbir1');
  assert.deepEqual(item.repairs, [{ typeId: B, count: 5, readyOn: '2026-01-01' }, { typeId: B, count: 1 }]);
  assert.deepEqual(item.recovering, [{ typeId: A, count: 4 }]);
  assert.deepEqual([item.ammo, item.veterancy, item.battles], [67, 2, 4]); // 202/3, 7/3, 12/3
  const full = state([unit('i_birbir1', { ammo: 100 }), unit('i_ikiiki1')]);
  for (const k of ['ammo', 'veterancy', 'battles', 'repairs', 'recovering']) assert.equal(k in merge(full, ['i_birbir1', 'i_ikiiki1'], 'i_birbir1').item, false, k);
  const zero = state([unit('i_birbir1', { forces: [{ typeId: A, count: 0 }], veterancy: 3, ammo: 20 }), unit('i_ikiiki1', { forces: [{ typeId: A, count: 0 }], repairs: [{ typeId: A, count: 1 }] })]);
  assert.deepEqual([merge(zero, ['i_birbir1', 'i_ikiiki1'], 'i_birbir1').item.veterancy, merge(zero, ['i_birbir1', 'i_ikiiki1'], 'i_birbir1').item.ammo], [3, 20], 'toplam 0: into');
  const day = (i) => `2026-01-${String(1 + (i % 28)).padStart(2, '0')}`;
  const rows = (n, typeId) => Array.from({ length: n }, (_, i) => ({ typeId, count: 1, readyOn: day(i) }));
  const many = state([unit('i_birbir1', { repairs: [...rows(28, A), ...rows(5, B)] }), unit('i_ikiiki1', { repairs: rows(28, CC) })]);
  assert.match(err(many, ['i_birbir1', 'i_ikiiki1'], 'i_birbir1'), /61 satır/);
});

test('4.2: tahkimat en dusuk, kesik ve sarsilmis herhangi birinde, imha into + birim gelirse hasarli, gizli liste', () => {
  const go = (a, b, opts) => merge(state([unit('i_birbir1', a), unit('i_ikiiki1', b)]), ['i_birbir1', 'i_ikiiki1'], 'i_birbir1', opts).item;
  assert.equal(go({ fort: 'network' }, { fort: 'trench' }).fort, 'trench');
  assert.equal('fort' in go({ fort: 'network' }, {}), false);
  assert.deepEqual([go({}, { cutOff: true }).cutOff, go({}, { shaken: true }).shaken], [true, true]);
  assert.equal(go({ status: 'destroyed', forces: [] }, {}).status, 'damaged');
  assert.equal(go({ status: 'destroyed' }, { forces: [] }).status, 'destroyed');
  assert.equal(go({ status: 'planned' }, { status: 'destroyed' }).status, 'planned');
  assert.equal(go({}, { forcesHidden: true }).forcesHidden, true);
  assert.equal('forcesHidden' in go({}, { forcesHidden: true }, { forcesHidden: false }), false);
  assert.equal('forcesHidden' in go({}, {}, { forcesHidden: true }), false, 'acik liste yalniz istekle kapanir diye bir yol yok');
  const ff = (...p) => ({ forcesHidden: true, forcesFor: { profiles: p, groups: [] } });
  assert.deepEqual(go(ff(OWN.id, OWN2.id), ff(OWN.id)).forcesFor, { profiles: [OWN.id], groups: [] });
  assert.equal('forcesFor' in go(ff(OWN.id), { forcesHidden: true }), false);
  assert.deepEqual(go(ff(OWN.id), {}).forcesFor, { profiles: [OWN.id], groups: [] }, 'yalniz gizli olanlarin kesisimi');
  const t = go({ titleEn: 'x' }, {}, { title: ' Yeni ' });
  assert.deepEqual([t.title, t.titleEn], ['Yeni', '']);
});

test('4.2, 4.4: komutanlik ve baglar; yutulan komutanligin baglilari into\'ya; dongu ve derinlik', () => {
  const st = state([unit('i_ustkom1', { command: { level: 'army' } }), unit('i_orta111', { command: { level: 'corps' }, commandId: 'i_ustkom1' }), unit('i_birlik1', { commandId: 'i_orta111' }),
    unit('i_birlik2', { commandId: 'i_orta111' }), unit('i_serbst1')]);
  const r = merge(st, ['i_serbst1', 'i_orta111'], 'i_serbst1');
  assert.deepEqual([r.item.command, r.item.commandId, r.freed, r.freedIds], [{ level: 'corps' }, undefined, 2, ['i_birlik1', 'i_birlik2']]);
  const r2 = merge(st, ['i_birlik1', 'i_orta111'], 'i_birlik1');
  assert.deepEqual([r2.item.commandId, r2.freedIds], ['i_ustkom1', ['i_birlik2']], 'komutanligi yutulunca bir ust');
  const r3 = merge(st, ['i_birlik1', 'i_orta111', 'i_ustkom1'], 'i_birlik1');
  assert.deepEqual([r3.item.commandId, r3.item.command, r3.freedIds], [undefined, { level: 'army' }, ['i_birlik2']]);
  const r4 = merge(st, ['i_birlik1', 'i_ustkom1'], 'i_birlik1'); // ust yutulur, ara kalir: ara into'nun altina gecer, dongu dogmaz
  assert.deepEqual([r4.item.commandId, r4.freedIds], [undefined, ['i_orta111']]);
  for (const x of [r, r2, r3, r4]) {
    const items = mergedState(st, x).items;
    assert.equal(pruneLinks(items), items, 'butun baglar gecerli');
  }
  const d = merge(st, ['i_orta111', 'i_birlik1', 'i_birlik2'], 'i_orta111', { dissolve: true });
  assert.equal('command' in d.item, false, 'bagli kalmadi: komutanlik kalkar');
  assert.equal(d.item.commandId, 'i_ustkom1');
  const part = merge(st, ['i_orta111', 'i_birlik1'], 'i_orta111', { dissolve: true });
  assert.deepEqual(part.item.command, { level: 'corps' }, 'baglisi kalan komutanlik kalkmaz');
  const keepBig = merge(state([unit('i_birbir1', { command: { level: 'custom', levelText: 'x' } }), unit('i_ikiiki1', { command: { level: 'army' } })]), ['i_birbir1', 'i_ikiiki1'], 'i_birbir1');
  assert.deepEqual(keepBig.item.command, { level: 'custom', levelText: 'x' }, 'into zaten komutanliksa onunki');
  const deep = Array.from({ length: 12 }, (_, i) => unit(`i_kademe${'abcdefghjklm'[i]}`, { command: { level: 'army' }, ...(i ? { commandId: `i_kademe${'abcdefghjklm'[i - 1]}` } : {}) }));
  const st12 = state([...deep, unit('i_altbir1', { commandId: 'i_kademem' }), unit('i_yankom1', { command: { level: 'army' } }), unit('i_yanalt1', { command: { level: 'army' }, commandId: 'i_yankom1' })]);
  assert.match(err(st12, ['i_altbir1', 'i_yankom1'], 'i_altbir1'), /12 kademe/);
});

test('4.6: yutulan ikonun baglari tasinmaz, sayisi uyarilir', () => {
  const st = state([unit('i_birbir1', { linked: [{ kind: 'item', id: 'i_ikiiki1' }] }), unit('i_ikiiki1', { description: 'not' }), unit('i_uc11111', { imageUrl: 'https://x.test/a.png' }), unit('i_dort111', { linked: [{ kind: 'item', id: 'i_ikiiki1' }] })],
    { bulletins: [{ id: 'bl_1', itemId: 'i_ikiiki1' }, { id: 'bl_2', itemId: 'i_birbir1' }], session: { prepared: [{ id: 'pr_1', itemId: 'i_uc11111' }, { id: 'pr_2', reveal: { items: ['i_ikiiki1'] } }, { id: 'pr_3', itemId: 'i_birbir1' }] },
      lastSeen: [{ id: 'ls_1', itemId: 'i_ikiiki1' }], battles: [{ id: 'b_1', sides: [{ units: [{ itemId: 'i_ikiiki1' }] }, { units: [] }] }, { id: 'b_2', applied: true, sides: [{ units: [{ itemId: 'i_ikiiki1' }] }, { units: [] }] }] });
  const r = merge(st, ['i_birbir1', 'i_ikiiki1', 'i_uc11111'], 'i_birbir1');
  assert.deepEqual(r.notes, { described: ['i_ikiiki1', 'i_uc11111'], bulletins: 1, prepared: 2, lastSeen: 1, linked: 2, payer: 0, reports: 1 });
  assert.equal(merge({ ...st, session: undefined, prepared: st.session.prepared }, ['i_birbir1', 'i_ikiiki1'], 'i_birbir1').notes.prepared, 1, 'sunucu durumu');
  assert.deepEqual(r.gone, ['i_ikiiki1', 'i_uc11111']);
});

// ---------------------------------------------------------------- 4.3

test('4.3: keep; kazanan, kaybeden, kendi tarafi, gizli guc, herkese acik; ozet kararli', () => {
  const st = state([unit('i_birbir1', vis(OWN.id, FOE.id)), unit('i_ikiiki1', { ...vis(OWN.id, OWN2.id), forcesHidden: true })]);
  const ex = mergeExposure(st, ['i_birbir1', 'i_ikiiki1'], 'i_birbir1', 'keep');
  assert.deepEqual([ex.gains, ex.losses, ex.ownSideLoses, ex.hiddenPower, ex.isPublic], [[FOE.id], [FOE.id, OWN.id, OWN2.id], [OWN.id, OWN2.id], [], false], 'FOE: 3 ve 0 gorurken 1');
  assert.match(ex.key, /^[0-9a-f]{8}$/);
  assert.equal(mergeExposure(st, ['i_ikiiki1', 'i_birbir1'], 'i_birbir1', 'keep').key, ex.key, 'kimlik sirasindan bagimsiz');
  const open = mergeExposure(st, ['i_birbir1', 'i_ikiiki1'], 'i_birbir1', 'keep', { forcesHidden: false });
  assert.deepEqual([open.gains, open.hiddenPower], [[FOE.id, OWN.id], ['i_ikiiki1']]);
  assert.notEqual(open.key, ex.key);
  const pub = state([unit('i_birbir1', { visibility: { mode: 'public' } }), unit('i_ikiiki1', { visibility: { mode: 'admin' } })]);
  const p = mergeExposure(pub, ['i_birbir1', 'i_ikiiki1'], 'i_birbir1', 'keep');
  assert.deepEqual([p.isPublic, p.gains.length], [true, 4]);
  const common = mergeExposure(pub, ['i_birbir1', 'i_ikiiki1'], 'i_birbir1', 'common');
  assert.deepEqual([common.isPublic, common.gains], [false, []]);
  assert.deepEqual(mergeExposure(st, ['i_birbir1'], 'i_birbir1').key, '', 'gecersiz istek: bos');
});

test('4.3: katman ya da kabine arada degisince ozet degisir', () => {
  const st = state([unit('i_birbir1', { layerId: 'l_public' }), unit('i_ikiiki1')]);
  const key = mergeExposure(st, ['i_birbir1', 'i_ikiiki1'], 'i_birbir1', 'keep').key;
  const other = { ...st, layers: st.layers.map((l) => (l.id === 'l_public' ? { ...l, visibility: { mode: 'admin' } } : l)) };
  assert.notEqual(mergeExposure(other, ['i_birbir1', 'i_ikiiki1'], 'i_birbir1', 'keep').key, key);
  const g = state([unit('i_birbir1', { visibility: { mode: 'custom', allowedProfiles: [], allowedGroups: ['g_aaaaaa'] } }), unit('i_ikiiki1')]);
  const k2 = mergeExposure(g, ['i_birbir1', 'i_ikiiki1'], 'i_birbir1', 'keep').key;
  const joined = { ...g, profiles: g.profiles.map((x) => (x.id === FOE.id ? { ...x, groupIds: ['g_aaaaaa'] } : x)) };
  assert.notEqual(mergeExposure(joined, ['i_birbir1', 'i_ikiiki1'], 'i_birbir1', 'keep').key, k2);
});

test('4.3: common; hepsinde kesin ve hepsinde en az tahmini gorenler giris giris, kimse duzeyini asmaz', () => {
  const intel = (id) => ({ intel: { profiles: [id], groups: [] } });
  const st = state([unit('i_birbir1', { ...vis(OWN.id, OWN2.id, FOE.id), ...intel(FOE.id), editors: [OWN.id, OWN2.id] }), unit('i_ikiiki1', { ...vis(OWN.id, FOE.id), editors: [OWN.id] })]);
  const { item } = merge(st, ['i_birbir1', 'i_ikiiki1'], 'i_birbir1', { visibility: 'common' });
  assert.deepEqual(item.visibility, { mode: 'custom', isPublic: false, allowedProfiles: [OWN.id, FOE.id], allowedGroups: [] });
  assert.deepEqual([item.intel, item.intelNotes, 'intelInherit' in item, item.editors], [{ profiles: [FOE.id], groups: [] }, false, false, [OWN.id]]);
  assert.deepEqual([OWN, OWN2, FOE, OTHER].map((p) => sightOf(p, item, st.layers[0])), [3, 0, 2, 0]);
  assert.deepEqual(mergeExposure(st, ['i_birbir1', 'i_ikiiki1'], 'i_birbir1', 'common').gains, []);
  const hid = state([unit('i_birbir1', { ...vis(OWN.id), forcesHidden: true, forcesFor: { profiles: [OWN.id], groups: [] } }), unit('i_ikiiki1', vis(OWN.id, OWN2.id))]);
  const h = merge(hid, ['i_birbir1', 'i_ikiiki1'], 'i_birbir1', { visibility: 'common' }).item;
  assert.deepEqual([h.forcesHidden, h.forcesFor, sightOf(OWN, h, null), sightOf(OWN2, h, null)], [true, { profiles: [OWN.id], groups: [] }, 3, 0]);
  const none = merge(state([unit('i_birbir1', vis(OWN.id)), unit('i_ikiiki1', vis(OWN2.id))]), ['i_birbir1', 'i_ikiiki1'], 'i_birbir1', { visibility: 'common' }).item;
  assert.deepEqual([none.visibility.mode, none.visibility.allowedProfiles], ['custom', []]);
  const made = state([unit('i_birbir1', { ...vis(OWN.id), createdBy: FOE.id }), unit('i_ikiiki1', vis(OWN.id))]);
  assert.deepEqual(mergeExposure(made, ['i_birbir1', 'i_ikiiki1'], 'i_birbir1', 'common').gains, [FOE.id], 'into\'yu olusturan giris kuralla yine gorur');
});

test('4.3: common listesi 200\'u asarsa ret (sessiz kirpma tahminliyi kesin yapardi)', () => {
  const ps = Array.from({ length: 201 }, (_, i) => P(`p_cok${String(i).padStart(3, '0').replace(/\d/g, (d) => 'abcdefghjk'[d])}`));
  const ids = ps.map((p) => p.id);
  const it = (id, list) => ({ ...unit(id, vis(...list)), intel: { profiles: list, groups: [] } });
  const big = state([it('i_birbir1', ids), it('i_ikiiki1', ids)], { profiles: ps });
  assert.match(err(big, ['i_birbir1', 'i_ikiiki1'], 'i_birbir1', { visibility: 'common' }), /en çok 200/);
  const ok = state([it('i_birbir1', ids.slice(1)), it('i_ikiiki1', ids.slice(1))], { profiles: ps });
  assert.equal(merge(ok, ['i_birbir1', 'i_ikiiki1'], 'i_birbir1', { visibility: 'common' }).error, undefined);
});

test('4.3 degismez: rastgele; common hicbir girise kimsenin en dusugunden fazlasini vermez (olusturan haric), keep\'te fazlasi gains\'tedir', () => {
  let seed = 99;
  const rnd = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; };
  const all = [OWN, OWN2, FOE, OTHER];
  const pick = () => all.filter(() => rnd(2)).map((p) => p.id);
  for (let k = 0; k < 1500; k++) {
    const mk = (id) => {
      const list = pick();
      const mode = ['custom', 'custom', 'admin', 'public', 'inherit'][rnd(5)];
      const hidden = !rnd(3);
      return { ...unit(id, { layerId: rnd(2) ? 'l_aaaaaa' : 'l_public', forcesHidden: hidden, visibility: { mode, allowedProfiles: list, allowedGroups: rnd(3) ? [] : ['g_aaaaaa'] } }),
        ...(rnd(2) ? { intel: { profiles: list.filter(() => rnd(2)), groups: rnd(4) ? [] : ['g_aaaaaa'] } } : {}), ...(hidden && rnd(2) ? { forcesFor: { profiles: pick(), groups: [] } } : {}), editors: rnd(4) ? [] : pick() };
    };
    const st = state([mk('i_birbir1'), mk('i_ikiiki1'), mk('i_uc11111')], { profiles: all.map((p) => ({ ...p, groupIds: rnd(2) ? ['g_aaaaaa'] : [] })) });
    const ids = ['i_birbir1', 'i_ikiiki1', 'i_uc11111'];
    const layer = (it) => st.layers.find((l) => l.id === it.layerId);
    for (const mode of ['keep', 'common']) {
      const opts = { visibility: mode, ...(rnd(3) ? {} : { forcesHidden: false }) };
      const { item } = merge(st, ids, 'i_birbir1', opts);
      const ex = mergeExposure(st, ids, 'i_birbir1', mode, opts);
      for (const p of st.profiles) {
        const before = st.items.map((it) => sightOf(p, it, layer(it)));
        const after = sightOf(p, item, layer(item));
        assert.equal(ex.gains.includes(p.id), after > Math.min(...before), `#${k} ${mode} kazanan`);
        assert.equal(ex.losses.includes(p.id), after < Math.max(...before), `#${k} ${mode} kaybeden`);
        if (mode === 'common' && opts.forcesHidden !== false) assert.ok(after <= Math.min(...before), `#${k} ${p.id} ${before} -> ${after}`);
      }
    }
  }
});

// ---------------------------------------------------------------- 4.5, 11.2

test('4.5, 11.2: bol + geri birlestir ilk hali verir (rastgele; sayi 0 satirlar, onarim, hava grubu, cephane, kidem dahil)', () => {
  let seed = 31;
  const rnd = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; };
  const key = (it) => {
    const f = (it.forces || []).map((x) => [x.typeId, x.count, Array.isArray(x.embarked) ? [...x.embarked].sort((a, b) => (a.typeId < b.typeId ? -1 : 1)) : null]).sort();
    const rows = (k) => (it[k] || []).map((x) => [x.typeId, x.readyOn || '', x.count]).sort();
    return JSON.stringify([f, rows('repairs'), rows('recovering'), it.ammo, it.veterancy, it.battles, it.fort, it.cutOff, it.shaken, it.status]);
  };
  let ok = 0;
  for (let k = 0; k < 1500; k++) {
    const forces2 = [];
    for (const id of [A, B, CC]) if (rnd(4)) forces2.push({ typeId: id, count: rnd(4) ? rnd(3000) : 0 });
    if (rnd(2)) { const n = 1 + rnd(5); forces2.push({ typeId: SHIP, count: n, ...(rnd(3) ? { embarked: [{ typeId: JET, count: rnd(n * 20 + 1) }, { typeId: HELI, count: rnd(3) ? rnd(n * 20 + 1) : 0 }] } : {}) }); }
    const src = unit('i_kaynak1', { forces: forces2, ammo: rnd(101), veterancy: rnd(4), battles: rnd(50), fort: ['', 'trench', 'network'][rnd(3)], cutOff: !rnd(3), shaken: !rnd(3),
      repairs: rnd(2) ? [{ typeId: A, count: 1 + rnd(40), readyOn: '2026-02-03' }, { typeId: HQ, count: 1 + rnd(5) }] : [], recovering: rnd(2) ? [{ typeId: B, count: 1 + rnd(20) }] : [] });
    const r = splitItem(src, { rows: [{ count: 1 + rnd(6), mode: 'equal' }, ...(rnd(2) ? [{ count: 1, mode: 'number', value: 1 + rnd(200) }] : [])], rest: 'main', keep: ['command', 'first'][rnd(2)], command: { level: 'army' }, spreadKm: 1 }, TYPES);
    if (r.error) continue;
    ok++;
    const parts = r.parts.map((p, i) => (p.id ? p : { ...p, id: `i_parca${'abcdefghjk'[i]}x` }));
    const all = r.main.id === parts[0].id ? parts : [r.main, ...parts];
    const st = state(all);
    const back = merge(st, all.map((x) => x.id), src.id, { dissolve: true });
    assert.equal(back.error, undefined, JSON.stringify(back.error));
    assert.equal(key(back.item), key(src), `#${k}`);
    assert.equal('command' in back.item, false);
  }
  assert.ok(ok > 700, `${ok}`);
  assert.equal(unitStamp(unit('i_birbir1'), null), unitStamp(unit('i_birbir1'), null));
});
