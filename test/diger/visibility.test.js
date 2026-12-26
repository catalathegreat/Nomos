// Gorunurluk kurali birim testleri (shared/visibility.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  canSeeEntity, canEditEntity, effectiveVisibility, filterStateFor, viewOfItem, viewOfLayer,
} from '../../shared/visibility.js';
import { normalizeItem, normalizeLayer } from '../../shared/schema.js';

const admin = { id: 'p_admin000001', role: 'admin', groupIds: [], username: 'admin', displayName: 'Kriz Masası' };
const d1 = { id: 'p_delegate0001', role: 'delegate', groupIds: ['g_cabinet0001'], canEdit: false, username: 'd1', displayName: 'Delege Bir' };
const d2 = { id: 'p_delegate0002', role: 'delegate', groupIds: [], canEdit: true, username: 'd2', displayName: 'Delege İki' };
const obs = { id: 'p_observer0001', role: 'observer', groupIds: ['g_cabinet0001'], username: 'obs', displayName: 'Gözlemci' };

const pubLayer = normalizeLayer({ id: 'l_public000001', name: 'Açık', visibility: { mode: 'public' } });
const admLayer = normalizeLayer({ id: 'l_secret000001', name: 'Gizli Operasyonlar', visibility: { mode: 'admin' } });
const grpLayer = normalizeLayer({ id: 'l_group0000001', name: 'Kabine', visibility: { mode: 'custom', allowedGroups: ['g_cabinet0001'] } });

const pt = { type: 'Point', coordinates: [35.5, 33.9] };
const mk = (o) => normalizeItem({ type: 'marker', geometry: pt, ...o });

test('admin her seyi gorur', () => {
  const it = mk({ layerId: admLayer.id, visibility: { mode: 'admin' } });
  assert.equal(canSeeEntity(admin, it, admLayer), true);
});

test('public oge herkese, admin oge yalniz admine', () => {
  const pub = mk({ layerId: admLayer.id, visibility: { mode: 'public' } });
  const adm = mk({ layerId: pubLayer.id, visibility: { mode: 'admin' } });
  for (const p of [d1, d2, obs]) {
    assert.equal(canSeeEntity(p, pub, admLayer), true);
    assert.equal(canSeeEntity(p, adm, pubLayer), false);
  }
});

test('custom: profil ve grup uyeligi', () => {
  const byProfile = mk({ layerId: admLayer.id, visibility: { mode: 'custom', allowedProfiles: [d2.id] } });
  assert.equal(canSeeEntity(d2, byProfile, admLayer), true);
  assert.equal(canSeeEntity(d1, byProfile, admLayer), false);
  const byGroup = mk({ layerId: admLayer.id, visibility: { mode: 'custom', allowedGroups: ['g_cabinet0001'] } });
  assert.equal(canSeeEntity(d1, byGroup, admLayer), true);
  assert.equal(canSeeEntity(obs, byGroup, admLayer), true);
  assert.equal(canSeeEntity(d2, byGroup, admLayer), false);
});

test('inherit katmani izler; katman yoksa admin', () => {
  const it = mk({ layerId: grpLayer.id });
  assert.equal(it.visibility.mode, 'inherit');
  assert.equal(canSeeEntity(d1, it, grpLayer), true);
  assert.equal(canSeeEntity(d2, it, grpLayer), false);
  assert.equal(canSeeEntity(d1, it, pubLayer), true);
  assert.equal(canSeeEntity(d1, it, admLayer), false);
  assert.equal(effectiveVisibility(it, null).mode, 'admin');
  assert.equal(canSeeEntity(d1, it, null), false);
});

test('createdBy ve editors her zaman gorur', () => {
  const own = mk({ layerId: admLayer.id, visibility: { mode: 'admin' }, createdBy: d2.id });
  assert.equal(canSeeEntity(d2, own, admLayer), true);
  assert.equal(canSeeEntity(d1, own, admLayer), false);
  const ed = mk({ layerId: admLayer.id, visibility: { mode: 'admin' }, editors: [d1.id] });
  assert.equal(canSeeEntity(d1, ed, admLayer), true);
  assert.equal(canEditEntity(d1, ed), true);
});

test('canEditEntity: gozlemci asla, delege yalniz editors ya da kendi + canEdit', () => {
  const own2 = mk({ layerId: pubLayer.id, createdBy: d2.id });
  assert.equal(canEditEntity(d2, own2), true);
  const own1 = mk({ layerId: pubLayer.id, createdBy: d1.id });
  assert.equal(canEditEntity(d1, own1), false, 'canEdit false delege kendi ogesini de duzenleyemez');
  const ed = mk({ layerId: pubLayer.id, editors: [obs.id] });
  assert.equal(canEditEntity(obs, ed), false);
  assert.equal(canEditEntity(admin, own1), true);
});

test('viewOfItem redaksiyonu ve viewOfLayer', () => {
  const it = mk({ layerId: pubLayer.id, editors: [d1.id], createdBy: admin.id, visibility: { mode: 'custom', allowedProfiles: [d1.id] } });
  const v = viewOfItem(d1, it, pubLayer);
  assert.ok(v);
  assert.equal(v.visibility, undefined);
  assert.equal(v.editors, undefined);
  assert.equal(v.createdBy, undefined);
  assert.equal(v.canEdit, true);
  assert.equal(v.mine, false);
  assert.equal(viewOfItem(d2, it, pubLayer), null);
  assert.equal(viewOfItem(admin, it, pubLayer), it);
  assert.equal(viewOfLayer(d1, admLayer, false), null);
  const lv = viewOfLayer(d1, admLayer, true);
  assert.equal(lv.name, 'Gizli Operasyonlar');
  assert.equal(lv.visibility, undefined);
});

test('filterStateFor: delege yalniz gorebildigini alir, gizli alanlar silinir', () => {
  const visible = mk({ layerId: pubLayer.id, title: 'ACIK_OGE' });
  const hidden = mk({ layerId: admLayer.id, title: 'GIZLI_OGE' });
  const groupOnly = mk({ layerId: grpLayer.id, title: 'KABINE_OGESI' });
  const secretCountry = { code: 'LBN', layerId: pubLayer.id, name: 'GIZLI_ILHAK', visibility: { mode: 'admin', allowedProfiles: [], allowedGroups: [] }, hidden: true };
  const pubCountry = { code: 'SYR', layerId: admLayer.id, name: 'ACIK_ULKE', visibility: { mode: 'public', allowedProfiles: [], allowedGroups: [] } };
  const state = {
    session: { id: 's_test00000001', name: 'T', code: 'ABCDEF', settings: {}, rev: 3, createdAt: 0 },
    me: null,
    profiles: [admin, d1, d2, obs].map((p) => ({ ...p, passHash: 'scrypt$x$y' })),
    groups: [{ id: 'g_cabinet0001', name: 'Kabine A', color: '#f00' }, { id: 'g_other000001', name: 'Diger', color: '#0f0' }],
    layers: [pubLayer, admLayer, grpLayer],
    items: [visible, hidden, groupOnly],
    countries: { LBN: secretCountry, SYR: pubCountry },
    log: [{ t: 1, by: admin.id, byName: 'Kriz Masası', action: 'item:create', target: hidden.id, title: 'GIZLI_OGE' }],
    online: [admin.id, d1.id],
  };
  const v2 = filterStateFor(state, d2);
  const json2 = JSON.stringify(v2);
  assert.deepEqual(v2.items.map((i) => i.title), ['ACIK_OGE']);
  assert.ok(!json2.includes('GIZLI_OGE'));
  assert.ok(!json2.includes('KABINE_OGESI'));
  assert.ok(!json2.includes('GIZLI_ILHAK'));
  assert.ok(!json2.includes('Kabine A'));
  assert.ok(!json2.includes('Delege Bir'));
  assert.ok(!json2.includes('passHash'));
  assert.deepEqual(v2.log, []);
  assert.deepEqual(v2.online, []);
  assert.equal(v2.profiles.length, 1);
  assert.deepEqual(Object.keys(v2.countries), ['SYR']);
  // Gizli Operasyonlar katmani, icinde acik ulke oldugu icin listelenir ama gorunurluk alani yok
  assert.deepEqual(v2.layers.map((l) => l.id).sort(), [pubLayer.id, admLayer.id].sort());
  assert.ok(v2.layers.every((l) => l.visibility === undefined));
  assert.ok(v2.items.every((i) => i.visibility === undefined && i.editors === undefined && i.createdBy === undefined));

  const v1 = filterStateFor(state, d1);
  assert.deepEqual(v1.items.map((i) => i.title).sort(), ['ACIK_OGE', 'KABINE_OGESI']);
  assert.deepEqual(v1.groups.map((g) => g.name), ['Kabine A']);

  const va = filterStateFor(state, admin);
  assert.equal(va.items.length, 3);
  assert.equal(va.log.length, 1);
  assert.equal(va.me.id, admin.id);
  assert.equal(va.me.passHash, undefined);
});
