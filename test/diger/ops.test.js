// ops.js birim testleri: izinler, delege kisitlari, toplu gorunurluk, ulke gizliligi, anlik goruntuler
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyOp, newSessionData, makeProfile, OpError, errorBody, upgradeSession, normalizeSettings, LOG_MAX, SNAPSHOT_MAX, IMPORT_MAX_ITEMS,
} from '../../server/ops.js';
import { createDb } from '../../server/db.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { filterStateFor } from '../../shared/visibility.js';
import { publicProfile, seedLayers } from '../../shared/schema.js';

const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const ctx = { passHash: FAKE_HASH };
const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

function setup() {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Test Krizi', admin });
  s.code = 'TEST01';
  // SPEC-v3 2: yeni oturum bos acilir; testler eski bes katmani kendisi kurar
  s.layers = seedLayers();
  const g = applyOp(s, admin, { kind: 'group:create', group: { name: 'Kabine A' } }).data.group;
  const d1 = s.profiles[s.profiles.push(makeProfile({ username: 'd1', displayName: 'Delege Bir', role: 'delegate', passHash: FAKE_HASH, groupIds: [g.id] })) - 1];
  const d2 = s.profiles[s.profiles.push(makeProfile({ username: 'd2', displayName: 'Delege İki', role: 'delegate', passHash: FAKE_HASH, canEdit: true })) - 1];
  const obs = s.profiles[s.profiles.push(makeProfile({ username: 'gozlem', displayName: 'Gözlemci', role: 'observer', passHash: FAKE_HASH })) - 1];
  const L = Object.fromEntries(s.layers.map((l) => [l.name, l.id]));
  return { s, admin, d1, d2, obs, g, L };
}

const P = (s, id) => s.profiles.find((p) => p.id === id);
const pt = (lng = 35.5, lat = 33.9) => ({ type: 'Point', coordinates: [lng, lat] });
const poly = { type: 'Polygon', coordinates: [[[35, 33], [36, 33], [36, 34], [35, 34], [35, 33]]] };
const viewFor = (s, p) => filterStateFor({
  session: { id: s.id }, me: null, profiles: s.profiles.map(publicProfile), groups: s.groups, layers: s.layers,
  items: s.items, countries: s.countries, palette: s.palette, log: s.log, online: [],
}, p);

function create(s, by, item) {
  return applyOp(s, by, { kind: 'item:create', item }).data.item;
}

test('her op rev artirir ve gunluge yazar; snapshot:list artirmaz', () => {
  const { s, admin, L } = setup();
  const rev0 = s.rev;
  const logN = s.log.length;
  const res = applyOp(s, admin, { kind: 'item:create', item: { type: 'marker', layerId: L['Askeri Birlikler'], title: 'Tugay', geometry: pt() } });
  assert.equal(s.rev, rev0 + 1);
  assert.equal(s.log.length, logN + 1);
  assert.equal(res.log.action, 'item:create');
  assert.equal(res.log.title, 'Tugay');
  assert.ok(res.changed.items.has(res.data.item.id));
  const r2 = applyOp(s, admin, { kind: 'snapshot:list' });
  assert.equal(r2.readOnly, true);
  assert.equal(s.rev, rev0 + 1);
});

test('gunluk en fazla LOG_MAX kayit tutar', () => {
  const { s, admin } = setup();
  for (let i = 0; i < LOG_MAX + 20; i++) applyOp(s, admin, { kind: 'session:update', patch: { name: `Ad ${i}` } });
  assert.equal(s.log.length, LOG_MAX);
  assert.equal(s.log[s.log.length - 1].title, `Ad ${LOG_MAX + 19}`);
});

test('admin olmayan admin op calistiramaz; gozlemci hicbir sey yapamaz', () => {
  const { s, d1, d2, obs, L } = setup();
  for (const kind of ['layer:create', 'country:update', 'profile:create', 'snapshot:list', 'session:update', 'bulk:import', 'items:bulkUpdate']) {
    assert.throws(() => applyOp(s, d2, { kind, code: 'TUR', patch: {} }), OpError, kind);
  }
  assert.throws(() => applyOp(s, obs, { kind: 'item:create', item: { type: 'marker', layerId: L['Siyasi Sınırlar'], geometry: pt() } }), /Gözlemci/);
  assert.throws(() => applyOp(s, d1, { kind: 'item:create', item: { type: 'marker', layerId: L['Siyasi Sınırlar'], geometry: pt() } }), /yetkiniz yok/);
  assert.throws(() => applyOp(s, d2, { kind: 'nope' }), /Bilinmeyen/);
});

test('delege item:create zorlamalari: createdBy, custom gorunurluk, editors bos, yeni id', () => {
  const { s, admin, d1, d2, L } = setup();
  const existing = create(s, admin, { type: 'marker', layerId: L['Siyasi Sınırlar'], geometry: pt() });
  const res = applyOp(s, d2, { kind: 'item:create', item: {
    id: existing.id, type: 'polygon', layerId: L['Siyasi Sınırlar'], title: 'Direktif', geometry: poly,
    createdBy: admin.id, editors: [d1.id], visibility: { mode: 'public' },
  } });
  const raw = s.items.find((i) => i.title === 'Direktif');
  assert.notEqual(raw.id, existing.id);
  assert.equal(raw.createdBy, d2.id);
  assert.deepEqual(raw.editors, []);
  assert.equal(raw.visibility.mode, 'custom');
  assert.deepEqual(raw.visibility.allowedProfiles, [d2.id]);
  // ack verisi redakte
  assert.equal(res.data.item.visibility, undefined);
  assert.equal(res.data.item.createdBy, undefined);
  assert.equal(res.data.item.mine, true);
  // baska delege gormez, admin gorur
  assert.ok(!viewFor(s, d1).items.some((i) => i.id === raw.id));
  assert.ok(viewFor(s, admin).items.some((i) => i.id === raw.id));
});

test('delege gizli ya da kilitli katmana oge koyamaz', () => {
  const { s, admin, d2, L } = setup();
  assert.throws(() => create(s, d2, { type: 'marker', layerId: L['Gizli Operasyonlar'], geometry: pt() }), /Katman bulunamadı/);
  applyOp(s, admin, { kind: 'layer:update', id: L['Cephe Hatları'], patch: { locked: true } });
  assert.throws(() => create(s, d2, { type: 'marker', layerId: L['Cephe Hatları'], geometry: pt() }), /kilitli/);
});

test('delege item:update yalniz izinli alanlari degistirir', () => {
  const { s, admin, d1, d2, L } = setup();
  const it = create(s, admin, { type: 'marker', layerId: L['Gizli Operasyonlar'], title: 'Gizli', geometry: pt(), editors: [d1.id] });
  // d1 editors'ta: duzenleyebilir ama gorunurluk/katman/editors degistiremez
  const r = applyOp(s, d1, { kind: 'item:update', id: it.id, patch: {
    title: 'Yeni ad', geometry: pt(36, 34), visibility: { mode: 'public' }, layerId: L['Siyasi Sınırlar'], editors: [d1.id, d2.id], createdBy: d1.id,
  } });
  const raw = s.items.find((i) => i.id === it.id);
  assert.equal(raw.title, 'Yeni ad');
  assert.deepEqual(raw.geometry.coordinates, [36, 34]);
  assert.equal(raw.visibility.mode, 'inherit');
  assert.equal(raw.layerId, L['Gizli Operasyonlar']);
  assert.deepEqual(raw.editors, [d1.id]);
  assert.equal(raw.createdBy, admin.id);
  assert.equal(r.data.item.editors, undefined);
  assert.equal(r.data.item.canEdit, true);
  // d2 gormuyor: "bulunamadi" (varligi sizmaz)
  assert.throws(() => applyOp(s, d2, { kind: 'item:update', id: it.id, patch: { title: 'x' } }), /bulunamadı/);
  // d2 goruyor ama duzenleyemiyor
  const pub = create(s, admin, { type: 'marker', layerId: L['Siyasi Sınırlar'], geometry: pt() });
  assert.throws(() => applyOp(s, d2, { kind: 'item:update', id: pub.id, patch: { title: 'x' } }), /yetkiniz yok/);
});

test('delege item:delete yalniz kendi olusturdugunu', () => {
  const { s, admin, d1, d2, L } = setup();
  const pub = create(s, admin, { type: 'marker', layerId: L['Siyasi Sınırlar'], geometry: pt(), editors: [d2.id] });
  assert.throws(() => applyOp(s, d2, { kind: 'item:delete', id: pub.id }), /kendi oluşturduğunuz/);
  const mine = create(s, d2, { type: 'label', layerId: L['Siyasi Sınırlar'], title: 'Not', geometry: pt() });
  assert.throws(() => applyOp(s, d1, { kind: 'item:delete', id: mine.id }), /bulunamadı/);
  applyOp(s, d2, { kind: 'item:delete', id: mine.id });
  assert.ok(!s.items.some((i) => i.id === mine.id));
});

test('layer:applyVisibility katmani ayarlar ve ogeleri/ulkeleri inherit yapar', () => {
  const { s, admin, d1, d2, g, L } = setup();
  const lid = L['Askeri Birlikler'];
  const a = create(s, admin, { type: 'marker', layerId: lid, title: 'A', geometry: pt(), visibility: { mode: 'admin' } });
  const b = create(s, admin, { type: 'marker', layerId: lid, title: 'B', geometry: pt(), visibility: { mode: 'public' } });
  applyOp(s, admin, { kind: 'country:update', code: 'ISR', patch: { layerId: lid, name: 'X', visibility: { mode: 'public' } } });
  assert.ok(viewFor(s, d2).items.some((i) => i.id === b.id));
  const res = applyOp(s, admin, { kind: 'layer:applyVisibility', id: lid, visibility: { mode: 'custom', allowedGroups: [g.id] }, resetItems: true });
  assert.equal(res.broad, true);
  assert.equal(res.data.count, 3);
  assert.ok(s.items.filter((i) => i.layerId === lid).every((i) => i.visibility.mode === 'inherit'));
  assert.equal(s.countries.ISR.visibility.mode, 'inherit');
  const v1 = viewFor(s, d1);
  assert.deepEqual(v1.items.map((i) => i.id).sort(), [a.id, b.id].sort());
  assert.ok(v1.countries.ISR);
  const v2 = viewFor(s, d2);
  assert.equal(v2.items.length, 0);
  assert.equal(v2.countries.ISR, undefined);
  assert.ok(!v2.layers.some((l) => l.id === lid));
});

test('ulke degisikligi gizliligi: delege gizli ilhaki gormez, override yalniz izinliye', () => {
  const { s, admin, d1, d2 } = setup();
  applyOp(s, admin, { kind: 'country:update', code: 'lbn', patch: { name: 'Gizli Ilhak', hidden: true, visibility: { mode: 'admin' } } });
  assert.equal(s.countries.LBN.hidden, true);
  assert.equal(viewFor(s, d1).countries.LBN, undefined);
  assert.ok(!JSON.stringify(viewFor(s, d1)).includes('Gizli Ilhak'));
  applyOp(s, admin, { kind: 'country:update', code: 'LBN', patch: { visibility: { mode: 'custom', allowedProfiles: [d1.id] } } });
  assert.equal(s.countries.LBN.name, 'Gizli Ilhak', 'kismi yama adi korur');
  const v1 = viewFor(s, d1);
  assert.equal(v1.countries.LBN.name, 'Gizli Ilhak');
  assert.equal(v1.countries.LBN.visibility, undefined);
  assert.equal(viewFor(s, d2).countries.LBN, undefined);
  applyOp(s, admin, { kind: 'country:reset', code: 'LBN' });
  assert.equal(s.countries.LBN, undefined);
  assert.throws(() => applyOp(s, admin, { kind: 'country:update', code: 'bad code!', patch: {} }), /ülke kodu/);
});

test('snapshot create/restore/delete ve 50 siniri', () => {
  const { s, admin, L } = setup();
  const a = create(s, admin, { type: 'marker', layerId: L['Askeri Birlikler'], title: 'Tur1', geometry: pt() });
  applyOp(s, admin, { kind: 'country:update', code: 'TUR', patch: { name: 'Tur1 Ulke' } });
  const snap = applyOp(s, admin, { kind: 'snapshot:create', name: 'Tur 1 sonu' }).data.snapshot;
  applyOp(s, admin, { kind: 'item:update', id: a.id, patch: { title: 'Tur2' } });
  create(s, admin, { type: 'marker', layerId: L['Askeri Birlikler'], title: 'Yeni', geometry: pt() });
  applyOp(s, admin, { kind: 'country:reset', code: 'TUR' });
  applyOp(s, admin, { kind: 'layer:create', layer: { name: 'Sonradan' } });
  const res = applyOp(s, admin, { kind: 'snapshot:restore', id: snap.id });
  assert.equal(res.broad, true);
  assert.deepEqual(s.items.map((i) => i.title), ['Tur1']);
  assert.equal(s.countries.TUR.name, 'Tur1 Ulke');
  assert.ok(!s.layers.some((l) => l.name === 'Sonradan'));
  const list = applyOp(s, admin, { kind: 'snapshot:list' }).data.snapshots;
  assert.equal(list.length, 2);
  assert.match(list[1].name, /^Geri yükleme öncesi/);
  assert.equal(list[1].itemCount, 2);
  // geri yukleme kopya uzerinden: anlik goruntu degismez
  applyOp(s, admin, { kind: 'item:update', id: a.id, patch: { title: 'Degisti' } });
  assert.equal(s.snapshots[0].data.items[0].title, 'Tur1');
  applyOp(s, admin, { kind: 'snapshot:delete', id: snap.id });
  assert.equal(s.snapshots.length, 1);
  for (let i = 0; i < SNAPSHOT_MAX + 5; i++) applyOp(s, admin, { kind: 'snapshot:create', name: `S${i}` });
  assert.equal(s.snapshots.length, SNAPSHOT_MAX);
  assert.equal(s.snapshots[s.snapshots.length - 1].name, `S${SNAPSHOT_MAX + 4}`);
});

test('profiller: benzersiz kullanici adi, son admin, kendini silme, sifre degisince kick', () => {
  const { s, admin, d1, g } = setup();
  assert.throws(() => applyOp(s, admin, { kind: 'profile:create', username: 'D1', password: 'abcd' }, ctx), /zaten var/);
  assert.throws(() => applyOp(s, admin, { kind: 'profile:create', username: 'yeni', password: 'ab' }, ctx), /Şifre/);
  const r = applyOp(s, admin, { kind: 'profile:create', username: 'yeni', password: 'abcd', role: 'observer', groupIds: [g.id, 'g_yokyokyok01'] }, ctx);
  assert.equal(r.data.profile.passHash, undefined);
  assert.deepEqual(P(s, r.data.profile.id).groupIds, [g.id]);
  assert.throws(() => applyOp(s, admin, { kind: 'profile:delete', id: admin.id }), /Kendi hesabınızı/);
  assert.throws(() => applyOp(s, admin, { kind: 'profile:update', id: admin.id, patch: { role: 'delegate' } }), /Son Kriz Masası/);
  // ikinci admin varken birinci silinebilir ama son kalan silinemez
  // Yeni Kriz Masasi profili en az 8 karakterlik sifre ister (gece O-4); taraf profili 4 ile acilir (yukarida)
  assert.throws(() => applyOp(s, admin, { kind: 'profile:create', username: 'masa2', password: 'abcd', role: 'admin' }, ctx), /Kriz Masası şifresi 8/);
  const a2 = applyOp(s, admin, { kind: 'profile:create', username: 'masa2', password: 'abcd1234', role: 'admin' }, ctx).data.profile;
  assert.throws(() => applyOp(s, P(s, a2.id), { kind: 'profile:update', id: a2.id, patch: { username: 'MASA' } }), /zaten var/);
  applyOp(s, P(s, a2.id), { kind: 'profile:delete', id: admin.id });
  assert.throws(() => applyOp(s, P(s, a2.id), { kind: 'profile:update', id: a2.id, patch: { role: 'observer' } }), /Son Kriz Masası/);
  s.tokens.push({ hash: 'h1', profileId: d1.id, createdAt: 0 }, { hash: 'h2', profileId: a2.id, createdAt: 0 });
  const up = applyOp(s, P(s, a2.id), { kind: 'profile:update', id: d1.id, patch: { password: 'yenisifre' } }, { passHash: 'scrypt$CCCCCCCCCCCCCCCCCCCCCC$DDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDD' });
  assert.deepEqual(up.kick.map((k) => k.profileId), [d1.id]);
  assert.deepEqual(s.tokens.map((tk) => tk.hash), ['h2']);
  assert.match(P(s, d1.id).passHash, /^scrypt\$C/);
  const del = applyOp(s, P(s, a2.id), { kind: 'profile:delete', id: d1.id });
  assert.deepEqual(del.kick.map((k) => k.profileId), [d1.id]);
});

test('group:delete profillerden grubu cikarir', () => {
  const { s, admin, d1, g } = setup();
  const res = applyOp(s, admin, { kind: 'group:delete', id: g.id });
  assert.ok(res.changed.profiles.has(d1.id));
  assert.deepEqual(P(s, d1.id).groupIds, []);
});

test('layer:delete moveItemsTo ogeleri ve ulkeleri tasir; yoksa ogeleri siler, ulkeyi katmansiz birakir', () => {
  const { s, admin, L } = setup();
  const src = L['Cephe Hatları'];
  const dst = L['Siyasi Sınırlar'];
  const it = create(s, admin, { type: 'line', layerId: src, geometry: { type: 'LineString', coordinates: [[35, 33], [36, 34]] } });
  applyOp(s, admin, { kind: 'country:update', code: 'SYR', patch: { layerId: src, name: 'S' } });
  assert.throws(() => applyOp(s, admin, { kind: 'layer:delete', id: src, moveItemsTo: src }), /Hedef/);
  applyOp(s, admin, { kind: 'layer:delete', id: src, moveItemsTo: dst });
  assert.equal(s.items.find((i) => i.id === it.id).layerId, dst);
  assert.equal(s.countries.SYR.layerId, dst);
  applyOp(s, admin, { kind: 'layer:delete', id: dst });
  assert.equal(s.items.length, 0);
  // S Y-5: ulke degisikligi silinmez, katmansiz (yalniz Kriz Masasi) kalir
  assert.equal(s.countries.SYR.layerId, '');
  assert.equal(s.countries.SYR.name, 'S');
});

test('layer:reorder ve bulk:import (katman esleme, gecersiz atlama, sinir)', () => {
  const { s, admin, L } = setup();
  const ids = s.layers.map((l) => l.id).reverse();
  applyOp(s, admin, { kind: 'layer:reorder', ids });
  assert.deepEqual([...s.layers].sort((a, b) => a.order - b.order).map((l) => l.id), ids);
  const res = applyOp(s, admin, { kind: 'bulk:import', layers: [{ id: 'tmp1', name: 'Lübnan KML' }], items: [
    { type: 'marker', layerId: 'tmp1', title: 'K1', geometry: pt() },
    { type: 'marker', layerId: L['Askeri Birlikler'], title: 'K2', geometry: pt() },
    { type: 'marker', layerId: 'tmp1', title: 'bozuk', geometry: { type: 'Point', coordinates: ['x'] } },
    { type: 'marker', layerId: 'yok', title: 'katmansiz', geometry: pt() },
  ] });
  assert.deepEqual(res.data, { layers: 1, items: 2, skipped: 2 });
  const newLayer = s.layers.find((l) => l.name === 'Lübnan KML');
  assert.equal(newLayer.visibility.mode, 'admin');
  assert.equal(s.items.find((i) => i.title === 'K1').layerId, newLayer.id);
  assert.equal(s.items.find((i) => i.title === 'K1').createdBy, admin.id);
  const many = Array.from({ length: IMPORT_MAX_ITEMS + 1 }, () => ({ type: 'marker', layerId: newLayer.id, geometry: pt() }));
  assert.throws(() => applyOp(s, admin, { kind: 'bulk:import', layers: [], items: many }), /en fazla/);
});

test('items:bulkUpdate ve session:update', () => {
  const { s, admin, d1, L } = setup();
  const a = create(s, admin, { type: 'marker', layerId: L['Askeri Birlikler'], geometry: pt() });
  const b = create(s, admin, { type: 'marker', layerId: L['Askeri Birlikler'], geometry: pt() });
  const before = s.items.find((i) => i.id === a.id);
  const r = applyOp(s, admin, { kind: 'items:bulkUpdate', ids: [a.id, b.id], patch: { visibility: { mode: 'custom', allowedProfiles: [d1.id] }, title: 'yok sayilir' } });
  assert.equal(r.data.count, 2);
  assert.notEqual(s.items.find((i) => i.id === a.id), before, 'nesne yerinde degistirilmemeli');
  assert.equal(before.visibility.mode, 'inherit');
  assert.equal(viewFor(s, d1).items.length, 2);
  assert.ok(s.items.every((i) => i.title === ''));
  applyOp(s, admin, { kind: 'session:update', patch: { name: 'Yeni Ad', settings: { zoom: 99, baseLayer: 'osm', places: { minPop: 1000 } } } });
  assert.equal(s.name, 'Yeni Ad');
  assert.equal(s.settings.zoom, 22);
  assert.equal(s.settings.baseLayer, 'osm');
  assert.deepEqual(s.settings.places, { enabled: true, minPop: 1000 });
});

// ---------------------------------------------------------------- v2: iki dil, renk etiketleri, ayarlar, eski dosyalar

// Hata hem Turkce hem Ingilizce mesaj tasimali
function throwsBilingual(fn, trRe, enRe) {
  assert.throws(fn, (e) => {
    assert.ok(e instanceof OpError, 'OpError bekleniyordu');
    assert.match(e.message, trRe);
    assert.equal(typeof e.messageEn, 'string');
    assert.match(e.messageEn, enRe);
    const body = errorBody(e);
    assert.equal(body.error, e.message);
    assert.equal(body.errorEn, e.messageEn);
    return true;
  });
}

test('hatalar iki dilli: OpError.messageEn ve errorBody', () => {
  const { s, admin, d1, d2, L } = setup();
  throwsBilingual(() => applyOp(s, d1, { kind: 'layer:create', layer: {} }), /Kriz Masası/, /Crisis Staff/);
  throwsBilingual(() => applyOp(s, admin, { kind: 'item:update', id: 'i_yokyokyok01', patch: {} }), /Öğe bulunamadı/, /^Item not found$/);
  throwsBilingual(() => applyOp(s, admin, { kind: 'nope' }), /Bilinmeyen işlem/, /Unknown operation/);
  throwsBilingual(() => applyOp(s, admin, { kind: 'profile:create', username: 'x y', password: 'abcd' }, ctx), /Kullanıcı adı/, /Username/);
  // sema hatalari (bilingualError) da iki dilli OpError olur
  throwsBilingual(() => create(s, admin, { type: 'marker', layerId: L['Askeri Birlikler'], geometry: { type: 'Point', coordinates: ['x'] } }),
    /Geçersiz koordinatlar/, /Invalid coordinates/);
  throwsBilingual(() => create(s, d2, { type: 'marker', layerId: L['Gizli Operasyonlar'], geometry: pt() }), /Katman bulunamadı/, /Layer not found/);
  // beklenmeyen hata ayrintisi gitmez
  const body = errorBody(new TypeError('cannot read x of undefined'));
  assert.deepEqual([body.error, body.errorEn], ['İşlem başarısız oldu', 'The operation failed']);
});

test('iki dilli alanlar: oge, katman, grup, ulke, profil, oturum, anlik goruntu', () => {
  const { s, admin, d2, g, L } = setup();
  const it = create(s, d2, { type: 'marker', layerId: L['Siyasi Sınırlar'], title: 'Not', titleEn: 'Note', descriptionEn: 'Desc', geometry: pt() });
  const raw = () => s.items.find((i) => i.id === it.id);
  assert.equal(raw().titleEn, 'Note');
  applyOp(s, d2, { kind: 'item:update', id: it.id, patch: { titleEn: 'Note 2', descriptionEn: 'D2' } });
  assert.equal(raw().titleEn, 'Note 2');
  assert.equal(raw().descriptionEn, 'D2');
  const res = applyOp(s, admin, { kind: 'layer:update', id: L['Cephe Hatları'], patch: { nameEn: 'Frontlines' } });
  assert.equal(res.data.layer.nameEn, 'Frontlines');
  assert.equal(res.log.title, 'Cephe Hatları');
  assert.equal(res.log.titleEn, 'Frontlines');
  assert.equal(applyOp(s, admin, { kind: 'group:update', id: g.id, patch: { nameEn: 'Cabinet A' } }).data.group.nameEn, 'Cabinet A');
  const c = applyOp(s, admin, { kind: 'country:update', code: 'LBN', patch: { name: 'Lübnan HC', nameEn: "Lebanese PR", descriptionEn: 'x' } }).data.country;
  assert.equal(c.nameEn, 'Lebanese PR');
  assert.equal(c.descriptionEn, 'x');
  const p = applyOp(s, admin, { kind: 'profile:create', username: 'savunma', password: 'abcd', displayName: 'Savunma Bakanı', displayNameEn: 'Minister of Defence' }, ctx).data.profile;
  assert.equal(p.displayNameEn, 'Minister of Defence');
  assert.equal(applyOp(s, admin, { kind: 'profile:update', id: p.id, patch: { displayNameEn: 'MoD' } }).data.profile.displayNameEn, 'MoD');
  const sm = applyOp(s, admin, { kind: 'session:update', patch: { nameEn: 'Lebanon Crisis' } }).data.session;
  assert.equal(sm.name, 'Test Krizi');
  assert.equal(sm.nameEn, 'Lebanon Crisis');
  throwsBilingual(() => applyOp(s, admin, { kind: 'session:update', patch: { name: '', nameEn: '' } }), /boş olamaz/, /cannot be empty/);
  applyOp(s, admin, { kind: 'session:update', patch: { name: '' } });
  assert.equal(s.name, '');
  assert.equal(s.nameEn, 'Lebanon Crisis');
  const snap = applyOp(s, admin, { kind: 'snapshot:create', name: 'Tur 1', nameEn: 'Round 1' }).data.snapshot;
  assert.equal(snap.nameEn, 'Round 1');
  const auto = applyOp(s, admin, { kind: 'snapshot:create' }).data.snapshot;
  assert.match(auto.name, /^Kayıt noktası /);
  assert.match(auto.nameEn, /^Save point /);
  assert.deepEqual(applyOp(s, admin, { kind: 'snapshot:list' }).data.snapshots.map((n) => n.nameEn), ['Round 1', auto.nameEn]);
});

test('ayarlar: googleMapsKey atilir (SPEC-v4 9), digerleri korunur', () => {
  const { s, admin } = setup();
  const res = applyOp(s, admin, { kind: 'session:update', patch: { settings: { googleMapsKey: 'AIzaSy_abc-123', baseLayer: 'esri-street' } } });
  assert.equal(hasOwn(s.settings, 'googleMapsKey'), false, 'anahtar saklanmaz');
  assert.equal(hasOwn(res.data.session.settings, 'googleMapsKey'), false, 'anahtar yanitta gonderilmez');
  assert.equal(s.settings.baseLayer, 'esri-street');
  // Gecersiz anahtar artik hata da vermez: yok sayilir
  applyOp(s, admin, { kind: 'session:update', patch: { settings: { googleMapsKey: 'kötü anahtar!', labels: false } } });
  assert.equal(hasOwn(s.settings, 'googleMapsKey'), false);
  assert.equal(s.settings.labels, false);
  assert.equal(s.settings.baseLayer, 'esri-street', 'kismi ayar yamasi digerlerini korur');
  assert.equal(hasOwn(normalizeSettings({ googleMapsKey: 'AIzaSy_abc-123' }), 'googleMapsKey'), false);
  assert.equal(hasOwn(normalizeSettings({}, { googleMapsKey: 'AIzaSy_abc-123' }), 'googleMapsKey'), false, 'eski tabandaki anahtar da atilir');
  assert.equal(hasOwn(normalizeSettings({}), 'googleMapsKey'), false);
  // Eski Google altliklari varsayilana duser
  for (const id of ['google-roadmap', 'google-satellite', 'google-terrain', 'google-clean']) {
    assert.equal(normalizeSettings({ baseLayer: id }).baseLayer, 'carto-dark', id);
  }
});

test('renk etiketleri: create/update/reorder/delete, sinir, admin disi yasak', () => {
  const { s, admin, d2, L } = setup();
  const a = applyOp(s, admin, { kind: 'palette:create', entry: { name: 'Hizbullah', nameEn: 'Hezbollah', color: '#FACC15', color2: '#166534', pattern: 'split' } });
  const A = a.data.entry;
  assert.ok(a.changed.palette.has(A.id));
  assert.equal(A.color, '#facc15');
  assert.equal(A.order, 0);
  assert.equal(a.log.titleEn, 'Hezbollah');
  const B = applyOp(s, admin, { kind: 'palette:create', entry: { name: 'BM UNIFIL', public: true } }).data.entry;
  assert.equal(B.order, 1);
  const unnamed = applyOp(s, admin, { kind: 'palette:create', entry: {} }).data.entry;
  assert.ok(unnamed.name && unnamed.nameEn);
  applyOp(s, admin, { kind: 'palette:update', id: A.id, patch: { color: '#ef4444', public: true, id: 'c_hackhackhack' } });
  assert.equal(s.palette.find((c) => c.id === A.id).color, '#ef4444');
  assert.ok(!s.palette.some((c) => c.id === 'c_hackhackhack'));
  const ro = applyOp(s, admin, { kind: 'palette:reorder', ids: [B.id, A.id] });
  assert.deepEqual([...s.palette].sort((x, y) => x.order - y.order).map((c) => c.id), [B.id, A.id, unnamed.id]);
  assert.ok(ro.changed.palette.has(A.id));
  throwsBilingual(() => applyOp(s, d2, { kind: 'palette:create', entry: { name: 'x' } }), /Kriz Masası/, /Crisis Staff/);
  throwsBilingual(() => applyOp(s, admin, { kind: 'palette:update', id: 'c_yokyokyok01', patch: {} }), /Lejant satırı bulunamadı/, /Legend row not found/);
  // oge ve ulke etikete baglanir; etiket silinince son renkler oge alanina yazilir
  const m = create(s, admin, { type: 'marker', layerId: L['Askeri Birlikler'], geometry: pt(), icon: { key: 'mm:1592', paletteId: A.id } });
  const pg = create(s, admin, { type: 'polygon', layerId: L['Askeri Birlikler'], geometry: poly, style: { paletteId: A.id } });
  applyOp(s, admin, { kind: 'country:update', code: 'SYR', patch: { style: { paletteId: A.id } } });
  throwsBilingual(() => create(s, admin, { type: 'marker', layerId: L['Askeri Birlikler'], geometry: pt(), icon: { paletteId: 'c_yokyokyok01' } }),
    /Lejant satırı bulunamadı/, /Legend row not found/);
  const del = applyOp(s, admin, { kind: 'palette:delete', id: A.id });
  assert.ok(del.changed.palette.has(A.id));
  assert.ok(del.changed.items.has(m.id) && del.changed.items.has(pg.id));
  assert.ok(del.changed.countries.has('SYR'));
  const mi = s.items.find((i) => i.id === m.id);
  assert.equal(mi.icon.paletteId, '');
  assert.equal(mi.icon.color, '#ef4444');
  assert.equal(mi.icon.color2, '#166534');
  assert.equal(mi.icon.pattern, 'split');
  assert.equal(s.items.find((i) => i.id === pg.id).style.color, '#ef4444');
  assert.equal(s.countries.SYR.style.paletteId, '');
  assert.equal(s.countries.SYR.style.color, '#ef4444');
  assert.ok(!s.palette.some((c) => c.id === A.id));
  // sinir
  while (s.palette.length < 300) s.palette.push({ ...B, id: `c_dolgu${String(s.palette.length).padStart(6, '0')}` });
  throwsBilingual(() => applyOp(s, admin, { kind: 'palette:create', entry: { name: 'fazla' } }), /En fazla 300 lejant satırı olabilir/, /At most 300 legend rows are allowed/);
});

test('renk etiketi gizliligi: delege gizli etiketi yalniz gorebildigi oge kullanirsa alir', () => {
  const { s, admin, d1, d2, g, L } = setup();
  const secret = applyOp(s, admin, { kind: 'palette:create', entry: { name: 'GIZLI_FRAKSIYON', nameEn: 'SECRET_FACTION' } }).data.entry;
  const pub = applyOp(s, admin, { kind: 'palette:create', entry: { name: 'ACIK_ETIKET', public: true } }).data.entry;
  const it = create(s, admin, { type: 'marker', layerId: L['Askeri Birlikler'], geometry: pt(), visibility: { mode: 'custom', allowedGroups: [g.id] } });
  for (const p of [d1, d2]) {
    const v = viewFor(s, p);
    assert.deepEqual(v.palette.map((c) => c.id), [pub.id]);
    assert.ok(!JSON.stringify(v).includes('GIZLI_FRAKSIYON'));
  }
  applyOp(s, admin, { kind: 'items:bulkUpdate', ids: [it.id], patch: { icon: { paletteId: secret.id } } });
  assert.deepEqual(viewFor(s, d1).palette.map((c) => c.id).sort(), [secret.id, pub.id].sort());
  assert.ok(!JSON.stringify(viewFor(s, d2)).includes('GIZLI_FRAKSIYON'), 'd2 ogeyi gormuyor, etiketi de gormemeli');
  assert.equal(viewFor(s, admin).palette.length, 2);
  // delege gormedigi bir etiketi kendi ogesine baglayamaz (adini ogrenemesin)
  const mine = create(s, d2, { type: 'label', layerId: L['Siyasi Sınırlar'], title: 'Not', geometry: pt() });
  throwsBilingual(() => applyOp(s, d2, { kind: 'item:update', id: mine.id, patch: { style: { paletteId: secret.id } } }),
    /Lejant satırı bulunamadı/, /Legend row not found/);
  throwsBilingual(() => create(s, d2, { type: 'marker', layerId: L['Siyasi Sınırlar'], geometry: pt(), icon: { paletteId: secret.id } }),
    /Lejant satırı bulunamadı/, /Legend row not found/);
  // herkese acik etiketi kullanabilir
  applyOp(s, d2, { kind: 'item:update', id: mine.id, patch: { style: { paletteId: pub.id } } });
  assert.equal(s.items.find((i) => i.id === mine.id).style.paletteId, pub.id);
});

test('items:bulkUpdate style/icon kismi birlestirme; icon yalniz marker', () => {
  const { s, admin, L } = setup();
  const c = applyOp(s, admin, { kind: 'palette:create', entry: { name: 'Amal', color: '#22c55e' } }).data.entry;
  const m = create(s, admin, { type: 'marker', layerId: L['Askeri Birlikler'], geometry: pt(), icon: { key: 'zm:tank', echelon: 'brigade', size: 48 }, style: { weight: 5 } });
  const ln = create(s, admin, { type: 'line', layerId: L['Askeri Birlikler'], geometry: { type: 'LineString', coordinates: [[35, 33], [36, 34]] }, style: { weight: 7, dashArray: '4 4' } });
  const r = applyOp(s, admin, { kind: 'items:bulkUpdate', ids: [m.id, ln.id], patch: { style: { paletteId: c.id }, icon: { paletteId: c.id } } });
  assert.equal(r.data.count, 2);
  const mi = s.items.find((i) => i.id === m.id);
  const li = s.items.find((i) => i.id === ln.id);
  assert.equal(mi.icon.paletteId, c.id);
  assert.equal(mi.icon.key, 'zm:tank', 'ikonun diger alanlari korunur');
  assert.equal(mi.icon.echelon, 'brigade');
  assert.equal(mi.icon.size, 48);
  assert.equal(mi.style.paletteId, c.id);
  assert.equal(li.style.paletteId, c.id);
  assert.equal(li.style.weight, 7, 'stilin diger alanlari korunur');
  assert.equal(li.style.dashArray, '4 4');
  assert.equal(li.icon, undefined, 'cizgiye ikon eklenmez');
  // yalniz icon yamasi marker olmayanlari degistirmez
  const r2 = applyOp(s, admin, { kind: 'items:bulkUpdate', ids: [m.id, ln.id], patch: { icon: { paletteId: '' } } });
  assert.equal(r2.data.count, 1);
  assert.ok(!r2.changed.items.has(ln.id));
  assert.equal(s.items.find((i) => i.id === m.id).icon.paletteId, '');
  throwsBilingual(() => applyOp(s, admin, { kind: 'items:bulkUpdate', ids: [m.id], patch: { style: { paletteId: 'c_yokyokyok01' } } }),
    /Lejant satırı bulunamadı/, /Legend row not found/);
});

test('anlik goruntu paleti de saklar ve geri yukler', () => {
  const { s, admin } = setup();
  const c = applyOp(s, admin, { kind: 'palette:create', entry: { name: 'Eski' } }).data.entry;
  const snap = applyOp(s, admin, { kind: 'snapshot:create', name: 'T' }).data.snapshot;
  applyOp(s, admin, { kind: 'palette:delete', id: c.id });
  applyOp(s, admin, { kind: 'palette:create', entry: { name: 'Yeni' } });
  const res = applyOp(s, admin, { kind: 'snapshot:restore', id: snap.id });
  assert.deepEqual(s.palette.map((x) => x.name), ['Eski']);
  assert.ok(res.changed.palette.has(c.id));
});

// v1 donemi oturum dosyasi: affiliation, fillColor, palet yok, bir bozuk oge
function legacySession() {
  return {
    id: 's_eskioturum001', name: 'Eski Kriz', code: 'ESKI01', createdAt: 1, updatedAt: 2, rev: 7,
    settings: { center: [33, 35], zoom: 7, baseLayer: 'carto-dark', labels: true, places: { enabled: true, minPop: 50000 }, googleMapsKey: 'AIzaSy_eski-anahtar' },
    profiles: [{ id: 'p_masa00000001', username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH, groupIds: [], canEdit: true, color: '#dc2626', createdAt: 1 }],
    groups: [{ id: 'g_kabine000001', name: 'Kabine A', color: '#f59e0b' }],
    layers: [{ id: 'l_askeri000001', name: 'Askeri Birlikler', order: 1, locked: false, visibility: { mode: 'admin', isPublic: false, allowedProfiles: [], allowedGroups: [] } }],
    items: [
      { id: 'i_tank00000001', type: 'marker', layerId: 'l_askeri000001', title: 'Tugay', geometry: { type: 'Point', coordinates: [35, 33] },
        icon: { key: 'armor', affiliation: 'hostile', echelon: 'brigade', size: 36, color: '', headquarters: false },
        visibility: { mode: 'inherit' }, editors: [], createdBy: 'p_masa00000001', createdAt: 100, updatedAt: 200 },
      { id: 'i_bolge0000001', type: 'polygon', layerId: 'l_askeri000001', title: 'Bölge', geometry: { type: 'Polygon', coordinates: [[[35, 33], [36, 33], [36, 34], [35, 33]]] },
        style: { color: '#111111', fillColor: '#22c55e', fillOpacity: 0.3 }, createdAt: 100, updatedAt: 300 },
      { id: 'i_bozuk0000001', type: 'marker', layerId: 'l_askeri000001', geometry: { type: 'Point', coordinates: ['x', 'y'] } },
    ],
    countries: { LBN: { code: 'LBN', layerId: 'l_askeri000001', name: 'Gizli', style: {}, geometry: null, hidden: false, visibility: { mode: 'admin' }, updatedAt: 400 } },
    snapshots: [], log: [], tokens: [],
  };
}

test('eski oturum dosyasi yuklenince normalize edilir; updatedAt korunur, bozuk oge atlanir', () => {
  const warnings = [];
  const s = upgradeSession(legacySession(), (m) => warnings.push(m));
  assert.deepEqual(s.palette, []);
  assert.equal(s.items.length, 2);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /i_bozuk0000001/);
  const tank = s.items.find((i) => i.id === 'i_tank00000001');
  assert.equal(tank.icon.affiliation, undefined);
  assert.equal(tank.icon.key, 'zm:armor');
  assert.equal(tank.icon.color, '#dc2626', 'eski taraf rengi renge donusur');
  assert.equal(tank.createdAt, 100);
  assert.equal(tank.updatedAt, 200);
  const area = s.items.find((i) => i.id === 'i_bolge0000001');
  assert.equal(area.style.color, '#22c55e');
  assert.equal(area.style.border, '#111111');
  assert.equal(area.updatedAt, 300);
  assert.equal(s.countries.LBN.updatedAt, 400);
  assert.equal(s.layers[0].nameEn, '', 'SPEC-v3 1: sunucu yeni *En alani uretmez');
  assert.equal(s.groups[0].nameEn, '');
  assert.equal(s.nameEn, '');
  assert.equal(hasOwn(s.settings, 'googleMapsKey'), false, 'SPEC-v4 9: eski oturumdaki Google anahtari yuklemede atilir');
  assert.equal(s.profiles[0].displayNameEn, '');
  assert.equal(s.rev, 7);
});

test('db.load eski dosyayi tazeler', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-db-'));
  const origWarn = console.warn;
  console.warn = () => {};
  try {
    fs.mkdirSync(path.join(dir, 'sessions'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'sessions', 's_eskioturum001.json'), JSON.stringify(legacySession()));
    const db = createDb(dir);
    assert.equal(db.load(), 1);
    const s = db.getByCode('eski01');
    assert.ok(s);
    assert.deepEqual(s.palette, []);
    assert.equal(s.items.length, 2);
    assert.ok(!JSON.stringify(s.items).includes('affiliation'));
    // tazelenmis oturumda op'lar calisir
    const admin = s.profiles[0];
    applyOp(s, admin, { kind: 'palette:create', entry: { name: 'Yeni' } });
    assert.equal(s.palette.length, 1);
  } finally {
    console.warn = origWarn;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
