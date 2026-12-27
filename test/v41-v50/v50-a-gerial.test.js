// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). v50 kol A: iki masada tarafin renk degisikligini geri almak. Cipi bu
// tarafi gosteren her sey tarafla birlikte doner; oteki masanin kendi adimlari da tarafin rengi degisti diye takilmaz.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scene } from '../yardimcilar/v46-toprak-ortak.js';
import { world } from '../yardimcilar/v49-k2-ortak.js';
import { makeProfile } from '../../server/ops.js';
import { stableJson } from '../../server/ops-helpers.js';
import { captureState, computeViewerPatches } from '../../server/realtime.js';
import { partyStyle } from '../../shared/party.js';
import { PLAIN_STYLE } from '../../shared/party-paint.js';

const [BLUE, RED, NEW, CYAN] = ['#2563eb', '#dc2626', '#7c3aed', '#0891b2'];
const [PUB, ADM] = [{ mode: 'public' }, { mode: 'admin' }];

function room() {
  const c = scene({ countries: [] });
  const [p, q] = [['Bir', BLUE], ['Iki', RED]].map(([name, color]) => c.act('party:create', { name, color, account: null, faction: {} }).data.faction.id);
  const [two, del] = [['masa2', 'admin'], ['delege', 'delegate']].map(([username, role]) => makeProfile({ username, displayName: username, role, passHash: c.admin.passHash }));
  c.s.profiles = [...c.s.profiles, two, del];
  const w = world({ s: c.s, ids: { admin: c.admin.id, two: two.id } });
  const [one, other] = w.desks;
  const make = (desk, item) => desk.act('item:create', { item: { layerId: c.layer, visibility: PUB, ...item } }).data.item.id;
  return Object.assign(w, {
    one, other, p, q, del: del.id, layer: c.layer,
    arrow: (desk, color, o = {}) => make(desk, { type: 'arrow', title: 'ok', geometry: { type: 'LineString', coordinates: [[30, 40], [32, 41]] }, style: partyStyle(color), ...o }),
    icon: (desk, color, o = {}) => make(desk, { type: 'marker', title: 'ikon', factionId: p, geometry: { type: 'Point', coordinates: [30, 40] }, icon: { key: 'zm:infantry', color }, ...o }),
    land: (desk, code, color, o = {}) => desk.act('country:update', { code, patch: { style: { ...PLAIN_STYLE, ...partyStyle(color), fillOpacity: 0.4 }, visibility: PUB, ...o } }),
    recolor: (desk, color, id = p) => desk.act('party:update', { factionId: id, patch: { color } }),
    col: (id) => { const x = w.s.items.find((i) => i.id === id) || w.s.countries[id]; return x && (x.type === 'marker' ? x.icon : x.style).color; },
    cols: (...ids) => ids.map(w.col),
    tone: (id = p) => w.s.factions.find((f) => f.id === id).color,
  });
}
const clean = (h) => { assert.deepEqual(h.skipped, []); assert.ok(h.applied > 0); };

test('arada herkese acilan cizim, ikon ve ulke de tarafla birlikte eski renge doner; acik kalir, yalniz renk yazilir', () => {
  for (const restart of [false, true]) {
    const w = room();
    const ids = [w.arrow(w.one, BLUE, { visibility: ADM }), w.icon(w.one, BLUE, { visibility: ADM }), 'SYR'];
    w.land(w.one, 'SYR', BLUE, { visibility: ADM });
    w.recolor(w.one, NEW);
    for (const id of ids.slice(0, 2)) w.other.act('item:update', { id, patch: { visibility: PUB, title: 'Yeni ad' } });
    w.other.act('country:update', { code: 'SYR', patch: { visibility: PUB } });
    if (restart) w.restart();
    clean(w.one.undo());
    assert.deepEqual([w.tone(), ...w.cols(...ids)], Array(4).fill(BLUE));
    const x = w.s.items.find((i) => i.id === ids[0]);
    assert.deepEqual([x.visibility.mode, x.title, w.s.countries.SYR.visibility.mode], ['public', 'Yeni ad', 'public']);
    clean(w.one.redo());
    assert.deepEqual([w.tone(), ...w.cols(...ids)], Array(4).fill(NEW));
  }
});

test('katman arada acildiysa icindeki cizim de doner; renk disinda alan tasiyan adim eskisi gibi atlanir', () => {
  const w = room();
  const layer = w.one.act('layer:create', { layer: { name: 'Gizli', visibility: ADM } }).data.layer.id;
  const x = w.arrow(w.one, BLUE, { layerId: layer, visibility: { mode: 'inherit' } });
  w.recolor(w.one, NEW);
  w.other.act('layer:update', { id: layer, patch: { visibility: PUB } });
  clean(w.one.undo());
  assert.equal(w.col(x), BLUE);
  // gizliyken degisen ad: oteki masa acinca geri gelmez
  const y = w.arrow(w.one, BLUE, { visibility: ADM, title: 'Eski sir' });
  w.one.act('item:update', { id: y, patch: { title: 'Yeni', style: { color: RED } } });
  w.other.act('item:update', { id: y, patch: { visibility: PUB } });
  assert.equal(w.one.undo().skipped[0].why, 'widened');
  assert.equal(w.s.items.find((i) => i.id === y).title, 'Yeni');
});

test('arada tarafin renginde cizilen, konan ve boyanan da doner; yinelemede ayni hale gelir', () => {
  for (const restart of [false, true]) {
    const w = room();
    const x = w.arrow(w.one, BLUE);
    w.one.act('country:update', { code: 'BGR', patch: { visibility: PUB, pending: { style: { ...PLAIN_STYLE, ...partyStyle(BLUE), fillOpacity: 0.4 } } } });
    w.recolor(w.one, NEW);
    const ids = [w.arrow(w.other, NEW), w.icon(w.other, NEW), 'SYR', 'TUR-2289', 'BGR'];
    for (const code of ids.slice(2)) w.land(w.other, code, NEW);
    const keep = [w.arrow(w.other, RED), w.arrow(w.other, NEW, { style: { ...partyStyle(NEW), pattern: 'hatch' } }), w.icon(w.other, NEW, { factionId: w.q })];
    const was = w.cols(...keep);
    if (restart) w.restart();
    const full = stableJson([w.s.items, w.s.countries]); // dosyadan donen kayitta alan sirasi baska olabilir
    clean(w.one.undo());
    assert.deepEqual([w.tone(), ...w.cols(x, ...ids), w.s.countries.BGR.pending.style.color], Array(8).fill(BLUE));
    assert.deepEqual(w.cols(...keep), was);
    if (restart) w.restart();
    clean(w.one.redo());
    assert.ok(stableJson([w.s.items, w.s.countries]) === full);
    // oteki masa kendi cizdigini geri alir: renk yine doner, kalkan cizim "dokunulmadi" diye bildirilmez
    for (let k = 0; k < 8; k++) w.other.undo();
    assert.equal(w.col(ids[0]), undefined);
    clean(w.one.undo());
    assert.deepEqual([w.tone(), w.col(x)], [BLUE, BLUE]);
  }
});

test('yeni rengi renk degisikliginden once tasiyan (baska tarafin ya da elle) ve geri alinmisken eski renkte cizilen karismaz', () => {
  const w = room();
  const [mine, hand, foe] = [w.arrow(w.one, BLUE), w.arrow(w.one, NEW), w.arrow(w.one, RED)];
  w.land(w.one, 'GRC', RED);
  w.recolor(w.one, NEW);
  clean(w.one.undo());
  assert.deepEqual(w.cols(mine, hand), [BLUE, NEW]);
  w.recolor(w.one, RED); // oteki tarafin rengine gecti
  clean(w.one.undo());
  assert.deepEqual([...w.cols(mine, foe, 'GRC'), w.tone(w.q)], [BLUE, RED, RED, RED]);
  // geri alinmisken cizilen mavi ok tarafindir: yinelemede izler. Taraf yeni renkteyken elle mavi cizilen onun degildir
  w.recolor(w.one, CYAN);
  const loose = w.arrow(w.other, BLUE);
  clean(w.one.undo());
  const later = w.arrow(w.other, BLUE);
  clean(w.one.redo());
  assert.deepEqual(w.cols(mine, later, loose), [CYAN, CYAN, BLUE]);
});

test('renkleri degis tokus olan iki taraf: geri alma ve arada cizilenler karismaz', () => {
  const w = room();
  const [pa, pb] = [['a', RED], ['b', BLUE]].map(([username, color]) => {
    const x = { ...makeProfile({ username, displayName: username, role: 'delegate', passHash: w.s.profiles[0].passHash }), color };
    w.s.profiles = [...w.s.profiles, x];
    return x.id;
  });
  const [x, y] = [w.arrow(w.one, BLUE), w.arrow(w.one, RED)];
  w.one.act('party:link', { links: [{ factionId: w.p, profileIds: [pa], take: 'profile' }, { factionId: w.q, profileIds: [pb], take: 'profile' }] });
  assert.deepEqual([w.tone(), w.tone(w.q), ...w.cols(x, y)], [RED, BLUE, RED, BLUE]);
  clean(w.one.undo());
  assert.deepEqual([w.tone(), w.tone(w.q), ...w.cols(x, y)], [BLUE, RED, BLUE, RED]);
});

test('cakisma: arada baska tarafa gecen ikon ve cizim oldugu gibi kalir; taraf atlanirsa arada cizilen de kalir', () => {
  const w = room();
  const [x, i] = [w.arrow(w.one, BLUE), w.icon(w.one, BLUE)];
  w.recolor(w.one, NEW);
  w.recolor(w.other, NEW, w.q);
  w.other.act('item:update', { id: x, patch: { style: { color: RED } } });
  w.other.act('item:update', { id: i, patch: { factionId: w.q } });
  const h = w.one.undo();
  assert.deepEqual([w.tone(), ...w.cols(x, i)], [BLUE, RED, NEW]);
  assert.equal(h.skippedCount, 2);
  const v = room();
  v.recolor(v.one, NEW);
  v.recolor(v.other, CYAN);
  const z = v.arrow(v.other, CYAN);
  assert.equal(v.one.undo().skipped[0].why, 'changed');
  assert.deepEqual([v.tone(), v.col(z)], [CYAN, CYAN]);
});

test('oteki masa kendi cizimini, boyadigini ve gizledigini tarafin rengi degistikten sonra da geri alir', () => {
  for (const back of [false, true]) {
    const w = room();
    const old = w.arrow(w.one, RED);
    const shown = w.arrow(w.one, BLUE);
    const gone = [w.arrow(w.other, BLUE), w.icon(w.other, BLUE)];
    w.other.act('item:update', { id: old, patch: { style: partyStyle(BLUE) } });
    w.other.act('item:update', { id: shown, patch: { visibility: ADM } });
    w.recolor(w.one, NEW);
    w.recolor(w.one, CYAN);
    if (back) w.one.undo();
    const now = back ? NEW : CYAN;
    assert.deepEqual(w.cols(old, shown, ...gone), Array(4).fill(now));
    for (let k = 0; k < 4; k++) clean(w.other.undo());
    assert.deepEqual([...w.cols(old, shown, ...gone), w.s.items.find((x) => x.id === shown).visibility.mode], [RED, now, undefined, undefined, 'public']);
  }
  // rengi taraf degil masa degistirdiyse cizim silinmez
  const w = room();
  const x = w.arrow(w.other, BLUE);
  w.recolor(w.one, NEW);
  w.one.act('item:update', { id: x, patch: { style: partyStyle(RED) } });
  assert.equal(w.other.undo().skipped[0].why, 'changed');
  assert.equal(w.col(x), RED);
});

test('geri almada izleyen gizli cizim delegeye gitmez, gunlukte ve yanitta izi yok', () => {
  const w = room();
  w.recolor(w.one, NEW);
  const [open, hidden] = [w.arrow(w.other, NEW), w.arrow(w.other, NEW, { visibility: ADM, title: 'Gizli ok' })];
  const stamp = w.s.items.map((x) => x.updatedAt);
  const before = captureState(w.s);
  const changed = { items: new Set([open, hidden]), factions: new Set([w.p]) };
  const h = w.one.undo();
  assert.deepEqual([w.cols(open, hidden), w.s.items.map((x) => x.updatedAt)], [[BLUE, BLUE], stamp]);
  assert.ok(!JSON.stringify([h, w.s.log.at(-1)]).includes('Gizli'));
  const del = w.s.profiles.find((x) => x.id === w.del);
  const empty = Object.fromEntries(['layers', 'palette', 'countries', 'govs', 'profiles', 'groups', 'bulletins', 'battles', 'unitTypes', 'lastSeen'].map((k) => [k, new Set()]));
  const [patch] = computeViewerPatches(w.s, before, { changed: { ...empty, ...changed } }, [[del, { rev: 0, palette: null, layers: null, commands: null, listOrder: null }]]);
  const sent = JSON.stringify(patch || {});
  assert.ok(sent.includes(open) && !sent.includes(hidden) && !sent.includes('Gizli'), sent.slice(0, 300));
});

test('yeni rengi onceden tasiyan cok da olsa arada cizilen doner, onceden tasiyan kalir; yeniden acilistan sonra da', () => {
  const w = room();
  const x = w.arrow(w.one, BLUE);
  const id = w.arrow(w.one, NEW);
  const hand = w.s.items.find((i) => i.id === id);
  w.s.items = [...w.s.items, ...Array.from({ length: 700 }, (_, i) => ({ ...hand, id: `i_kopya${i}` }))];
  w.recolor(w.one, NEW);
  const y = w.arrow(w.other, NEW);
  w.restart();
  clean(w.one.undo());
  assert.deepEqual(w.cols(x, y, id, 'i_kopya7'), [BLUE, BLUE, NEW, NEW]);
});

test('arada cizilen, geri alinirken rengi baska bir taraf da tasiyorsa yerinde kalir; yinelenince bagi geri gelir', () => {
  for (const restart of [false, true]) {
    const w = room();
    const [x, i] = [w.arrow(w.one, BLUE), w.icon(w.one, BLUE)];
    w.recolor(w.one, NEW);
    const [y, j] = [w.arrow(w.other, NEW), w.icon(w.other, NEW)];
    w.recolor(w.other, NEW, w.q);
    if (restart) w.restart();
    clean(w.one.undo());
    assert.deepEqual(w.cols(x, i, y, j), [BLUE, BLUE, NEW, BLUE]); // ikonun tarafi yazilidir
    if (restart) w.restart();
    clean(w.one.redo());
    assert.deepEqual(w.cols(x, i, y, j), [NEW, NEW, NEW, NEW]);
    clean(w.other.undo()); // oteki taraf cekildi: belirsizlik kalmadi
    if (restart) w.restart();
    clean(w.one.undo());
    assert.deepEqual([...w.cols(x, i, y, j), w.tone(), w.tone(w.q)], [BLUE, BLUE, BLUE, BLUE, BLUE, RED]);
    clean(w.other.undo());
    clean(w.other.undo());
    assert.deepEqual(w.cols(y, j), [undefined, undefined]);
  }
});
