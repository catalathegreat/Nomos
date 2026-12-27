// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). v49 kol G, X-5: katman gorunurlugunu geri (ve ileri) almak, katman
// gizliyken konan ya da degisen ogeyi delegeye acmaz; masa bunu "atlandi" bildiriminden okur. O gun gorulmus ogeler eskisi gibi doner.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { J, base, pt, world } from '../yardimcilar/v49-k2-ortak.js';
import { filterStateFor } from '../../shared/visibility.js';
import { buildFullState } from '../../server/realtime.js';
import { makeProfile } from '../../server/ops.js';
import { WAR_ITEM_FIELDS } from '../../server/ops-helpers.js';
import { delegateText } from '../../server/undo-layer.js';
import '../yardimcilar/taraf-dom.mjs';

const { skippedText } = await import('../../public/js/undo.js');

const B = base();
const PUB = { mode: 'public', allowedProfiles: [], allowedGroups: [] };
const ADM = { mode: 'admin', allowedProfiles: [], allowedGroups: [] };
const only = (...ids) => ({ mode: 'custom', allowedProfiles: ids, allowedGroups: [] });
const sees = (w, id = w.ids.del) => J(filterStateFor(buildFullState(w.s), w.s.profiles.find((p) => p.id === id))).items.map((x) => x.title).sort();
const put = (w, title, more = {}) => ['item:create', { item: { type: 'marker', layerId: w.L, title, geometry: pt(35, 35), visibility: { mode: 'inherit' }, ...more } }];
function open() {
  const w = world(B);
  w.L = w.desks[0].act('layer:create', { layer: { name: 'Acik', visibility: PUB } }).data.layer.id;
  w.X = w.desks[0].act(...put(w, 'bilinen')).data.item.id;
  return w;
}
const HIDE = {
  'layer:update': (w, visibility) => ['layer:update', { id: w.L, patch: { visibility } }],
  'layer:applyVisibility': (w, visibility) => ['layer:applyVisibility', { id: w.L, visibility, resetItems: false }],
};
const layer = (w) => w.s.layers.find((l) => l.id === w.L);

for (const [kind, hide] of Object.entries(HIDE)) for (const again of [false, true]) test(`${kind}${again ? ', yeniden acilmis sunucu' : ''}: gizliyken konan ya da degisen oge geri almayla acilmaz, masaya soylenir`, () => {
  const during = {
    yeni: (w) => put(w, 'GIZLI PLAN'),
    'adi degisen': (w) => ['item:update', { id: w.X, patch: { title: 'GIZLI AD' } }],
    'yeri degisen': (w) => ['items:move', { ids: [w.X], dLng: 1, dLat: 0 }],
    'katmana tasinan': (w) => ['item:update', { id: w.other, patch: { layerId: w.L, visibility: { mode: 'inherit' } } }],
  };
  for (const [name, f] of Object.entries(during)) {
    const w = open();
    const [a, b] = w.desks;
    w.other = b.act('item:create', { item: { type: 'marker', layerId: w.L, title: 'ozel', geometry: pt(36, 35), visibility: ADM } }).data.item.id;
    a.act(...hide(w, ADM));
    assert.ok(!sees(w).includes('bilinen'));
    b.act(...f(w));
    const was = sees(w);
    if (again) w.restart();
    const h = a.undo();
    assert.deepEqual([h.applied, h.skippedCount, h.skipped[0].kind, h.skipped[0].why], [0, 1, 'layers', 'unseen'], name);
    assert.deepEqual(sees(w), was, name);
    assert.equal(layer(w).visibility.mode, 'admin', name);
    assert.equal(skippedText(h), 'Acik (gizliyken içindekiler değişti)');
  }
});

// Delegenin kopyasinda yazan her deger (kimligi degil): geri almadan sonra yeni okudugu bir sey kalmamali
const facts = (w, id = w.ids.del) => {
  const f = J(filterStateFor(buildFullState(w.s), w.s.profiles.find((p) => p.id === id)));
  const out = new Set();
  const walk = (x, at) => {
    if (!x || typeof x !== 'object') out.add(`${at}=${JSON.stringify(x)}`);
    else for (const [k, v] of Object.entries(x)) if (!['updatedAt', 'listOrder', 'order'].includes(k)) walk(v, `${at}.${(Array.isArray(x) && v && v.id) || k}`);
  };
  walk({ items: f.items, commands: f.commands, palette: f.palette }, '');
  return out;
};
const oil = (more) => ({ economy: { kind: 'oil', owner: 'TUR', income: 1e9, upkeep: 1e8, note: 'eski not', ...more } });
// Icerigi tarafin girisi, ulkenin delegasyonu ya da istihbarat acilan taraf okuyor
function party() {
  const w = open();
  const [a] = w.desks;
  a.act('gov:update', { id: 'TUR', patch: { delegation: { profiles: [w.ids.del], groups: [] } } });
  a.act('faction:update', { id: w.ids.a, patch: { parties: { profiles: [w.ids.del], groups: [] } } });
  const men = (count) => ({ forces: [{ typeId: w.ids.type, count }] });
  w.U = a.act(...put(w, 'birlik', { factionId: w.ids.a, ...men(1000) })).data.item.id;
  w.F = a.act(...put(w, 'karsi', { factionId: w.ids.b, forcesHidden: true, ...men(1000) })).data.item.id;
  w.E = a.act(...put(w, 'rafineri', oil())).data.item.id;
  w.pal = a.act('palette:create', { entry: { name: 'Ozel etiket', color: '#14b8a6' } }).data.entry.id;
  a.act('palette:update', { id: w.pal, patch: { public: false } });
  a.act('item:update', { id: w.X, patch: { style: { paletteId: w.pal } } });
  return w;
}

for (const [kind, hide] of Object.entries(HIDE)) for (const again of [false, true]) test(`${kind}${again ? ', yeniden acilmis sunucu' : ''}: gizliyken degisen tesis rakami, komutanlik, taraf, gizli guc, tur ve etiket adi da acilmaz`, () => {
  const during = {
    'tesis notu': (w) => ['item:update', { id: w.E, patch: oil({ note: 'GIZLI PLAN' }) }],
    'tesis geliri': (w) => ['item:update', { id: w.E, patch: oil({ income: 7e9 }) }],
    'tesis gideri': (w) => ['item:update', { id: w.E, patch: oil({ upkeep: 3e8 }) }],
    'tesis etkisi': (w) => ['item:update', { id: w.E, patch: oil({ effects: [{ section: 'welfare', key: 'mining', amount: 1 }] }) }],
    komutanlik: (w) => ['command:create', { itemId: w.U, level: 'army', ids: [] }],
    taraf: (w) => ['item:update', { id: w.X, patch: { factionId: w.ids.a } }],
    'gizli guc': (w) => ['item:update', { id: w.F, patch: { forces: [{ typeId: w.ids.type, count: 7777 }] } }],
    'tur adi': (w) => ['unitType:update', { id: w.ids.type, patch: { name: 'GIZLI TUR' } }],
    'etiket adi': (w) => ['palette:update', { id: w.pal, patch: { name: 'GIZLI ETIKET' } }],
  };
  for (const [name, f] of Object.entries(during)) {
    const w = party();
    const [a, b] = w.desks;
    const before = facts(w);
    a.act(...hide(w, ADM));
    b.act(...f(w));
    const was = facts(w);
    if (again) w.restart();
    const h = a.undo();
    assert.deepEqual([...facts(w)].filter((x) => !before.has(x) && !was.has(x)), [], name);
    assert.deepEqual([h.applied, h.skipped.map((x) => x.why)], [0, ['unseen']], name);
    // ayni is geri alininca katman yine acilabilir
    const z = party();
    z.desks[0].act(...hide(z, ADM));
    z.desks[1].act(...f(z));
    z.desks[1].undo();
    if (again) z.restart();
    assert.deepEqual([z.desks[0].undo().skippedCount, sees(z).includes('rafineri')], [0, true], `${name} geri alinmis`);
  }
});

test('ikona eklenen her savas alani ya katman ozetine girer ya da yalniz masanindir', () => {
  const it = { id: 'i_1', type: 'marker', layerId: 'l_1', title: 'a' };
  const own = ['ammo', 'cutOff', 'veterancy', 'battles', 'repairs', 'shaken', 'recovering', 'intelInherit', 'rowOrder', 'siege', 'payer'];
  for (const k of [...WAR_ITEM_FIELDS, 'economy']) {
    assert.equal(delegateText({ ...it, [k]: { x: 1 } }) === delegateText(it), own.includes(k), k);
  }
});

test('ilk adim gizliyse: acma yinelenirken de gizliyken konan oge acilmaz', () => {
  const w = open();
  const [a, b] = w.desks;
  a.act('layer:update', { id: w.L, patch: { visibility: ADM } });
  a.act('layer:update', { id: w.L, patch: { visibility: PUB } });
  assert.equal(a.undo().skippedCount, 0);
  b.act(...put(w, 'GIZLI PLAN'));
  assert.deepEqual(a.redo().skipped.map((x) => x.why), ['unseen']);
  assert.ok(!sees(w).includes('GIZLI PLAN'));
});

test('gereksiz ret yok: degismeyen katman, delegenin gormedigi alan, kendi gorunurlugu olan oge, geri alinmis is ve acikken gorulmus oge', () => {
  const cases = {
    'hicbir sey': () => {},
    'yalniz masanin gordugu alan': (w, b) => b.act('item:update', { id: w.X, patch: { cutOff: true } }),
    'yalniz masaya konan oge': (w, b) => b.act(...put(w, 'not', { visibility: ADM })),
    'konup geri alinan': (w, b) => { b.act(...put(w, 'vazgecilen')); b.undo(); },
    'silinen': (w, b) => b.act('item:delete', { id: w.X }),
    'baska katmana konan': (w, b) => b.act('item:create', { item: { type: 'marker', layerId: w.ids.l2, title: 'ote', geometry: pt(35, 35), visibility: { mode: 'inherit' } } }),
  };
  for (const [name, f] of Object.entries(cases)) for (const again of [false, true]) {
    const w = open();
    const [a, b] = w.desks;
    a.act('layer:update', { id: w.L, patch: { visibility: ADM } });
    f(w, b);
    if (again) w.restart();
    const h = a.undo();
    assert.deepEqual([h.applied, h.skippedCount], [1, 0], name);
    assert.equal(layer(w).visibility.mode, 'public', name);
    assert.equal(a.redo().skippedCount, 0, name);
    assert.equal(a.undo().skippedCount, 0, name);
  }
  // masa katmani arada acti, oge herkese acikken kondu, sonra iki adim da geri alinir: delege ogeyi gormustu
  for (const again of [false, true]) {
    const w = open();
    const [a, b] = w.desks;
    a.act('layer:update', { id: w.L, patch: { visibility: ADM } });
    a.act('layer:update', { id: w.L, patch: { visibility: PUB } });
    b.act(...put(w, 'acikken konan'));
    assert.ok(sees(w).includes('acikken konan'));
    if (again) w.restart();
    assert.equal(a.undo().skippedCount, 0);
    assert.ok(!sees(w).includes('acikken konan'));
    if (again) w.restart();
    assert.equal(a.undo().skippedCount, 0);
    assert.ok(sees(w).includes('acikken konan'));
  }
});

test('bir delegeye acik kalan katmanda konan oge, gormeyen delegeye acilmaz', () => {
  const w = open();
  const [a, b] = w.desks;
  const { id } = w.s.profiles[w.s.profiles.push(makeProfile({ username: 'guney', displayName: 'Guney', role: 'delegate', passHash: w.s.profiles[0].passHash })) - 1];
  a.act('layer:update', { id: w.L, patch: { visibility: only(w.ids.del) } });
  b.act(...put(w, 'KUZEYE'));
  b.act('layer:update', { id: w.L, patch: { visibility: ADM } });
  assert.equal(b.undo().skippedCount, 0, 'kuzey gormustu');
  assert.ok(sees(w).includes('KUZEYE') && !sees(w, id).includes('KUZEYE'));
  assert.deepEqual(a.undo().skipped.map((x) => x.why), ['unseen']);
  assert.ok(!sees(w, id).includes('KUZEYE'));
});
