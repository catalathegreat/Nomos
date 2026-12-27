// Nomos: kurgusal Model BM kriz haritasi. SPEC-v16 bolum 4 (kol B): sunum ekranini uzaktan yonetmenin ortak saf
// kurallari (shared/present-remote.js). Zararsiz kod. Komut okuma, gorunum adinin hic gitmemesi, herkese acik bulten
// kurali, alan sekmenin karari ve ekran yanitinin okunmasi.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parsePresentCommand, parsePresentState, isPublicBulletin, resolvePresentCommand, readScreenReply,
  PRESENT_PAYLOAD_MAX, PRESENT_KINDS, PRESENT_REASONS,
} from '../../shared/present-remote.js';
import { viewOfBulletin } from '../../shared/visibility.js';

const PUBLIC_VIEWER = Object.freeze({ id: '__public__', role: 'observer', groupIds: [] });
const VIEWS = [
  { id: 'vw_abc123', name: 'Gizli üs', lat: 33.5, lng: 35.5, zoom: 9 },
  { id: 'vw_def456', name: 'Kuzey', lat: 34, lng: 36, zoom: 7.5 },
];
const BULLETINS = [
  { id: 'bl_pub001', text: 'Açık', visibility: { mode: 'public' } },
  { id: 'bl_adm001', text: 'Gizli', visibility: { mode: 'admin' } },
  { id: 'bl_cus001', text: 'Özel', visibility: { mode: 'custom', allowedProfiles: ['pr_x'], allowedGroups: [] } },
  { id: 'bl_none01', text: 'Alansız' },
  { id: 'bl_old001', text: 'Eski', visibility: { isPublic: true } },
];
const ctx = { views: VIEWS, bulletins: BULLETINS };
const isErr = (r) => r && typeof r.error === 'string' && r.error && typeof r.errorEn === 'string' && r.errorEn && !r.cmd;

test('sabitler', () => {
  assert.deepEqual(PRESENT_KINDS, ['view', 'bulletin', 'clear']);
  assert.equal(PRESENT_PAYLOAD_MAX, 512);
  assert.ok(PRESENT_REASONS.includes('timeout') && PRESENT_REASONS.includes('notFound') && PRESENT_REASONS.includes('notActive'));
});

test('parsePresentCommand: gorunum koordinatla; yakinliksiz ret, boylam sarilir, ek anahtar dusar', () => {
  assert.deepEqual(parsePresentCommand({ kind: 'view', view: { lat: 10.123456, lng: 200, zoom: 7.3 }, extra: 'x' }, ctx),
    { cmd: { kind: 'view', view: { lat: 10.1235, lng: -160, zoom: 7.5 } } });
  assert.ok(isErr(parsePresentCommand({ kind: 'view', view: { lat: 10, lng: 20 } }, ctx)), 'yakinlik zorunlu');
  assert.equal(parsePresentCommand({ kind: 'view', view: { lat: 95, lng: 0, zoom: 5 } }, ctx).errorEn, 'Invalid view');
  assert.ok(isErr(parsePresentCommand({ kind: 'view' }, ctx)), 'ikisi de yok');
  assert.ok(isErr(parsePresentCommand({ kind: 'view', viewId: 'vw_abc123', view: { lat: 1, lng: 1, zoom: 5 } }, ctx)), 'ikisi birden');
});

test('parsePresentCommand: kayitli gorunum sunucuda cozulur, AD komutta yok', () => {
  const r = parsePresentCommand({ kind: 'view', viewId: 'vw_abc123' }, ctx);
  assert.deepEqual(r, { cmd: { kind: 'view', view: { lat: 33.5, lng: 35.5, zoom: 9 } } });
  assert.equal(JSON.stringify(r).includes('Gizli'), false);
  assert.equal(JSON.stringify(r).includes('vw_abc123'), false, 'kimlik de gitmez');
  const miss = parsePresentCommand({ kind: 'view', viewId: 'vw_zzz999' }, ctx);
  assert.equal(miss.error, 'Kayıtlı görünüm bulunamadı; liste değişmiş olabilir');
  assert.ok(isErr(parsePresentCommand({ kind: 'view', viewId: 5 }, ctx)));
  assert.ok(isErr(parsePresentCommand({ kind: 'view', viewId: 'vw_abc123' }, { views: null })), 'liste yoksa bulunamaz');
});

test('parsePresentCommand: bulten yalniz herkese acikse ve yalniz kimlik', () => {
  assert.deepEqual(parsePresentCommand({ kind: 'bulletin', id: 'bl_pub001', text: 'x' }, ctx), { cmd: { kind: 'bulletin', id: 'bl_pub001' } });
  assert.deepEqual(parsePresentCommand({ kind: 'bulletin', id: 'bl_old001' }, ctx), { cmd: { kind: 'bulletin', id: 'bl_old001' } }, 'eski bicim isPublic');
  for (const id of ['bl_adm001', 'bl_cus001', 'bl_none01']) {
    const r = parsePresentCommand({ kind: 'bulletin', id }, ctx);
    assert.equal(r.errorEn, 'This bulletin is not public; only public bulletins are shown while presenting', id);
    assert.equal(r.error, 'Bu bülten herkese açık değil; sunumda yalnız herkese açık bültenler gösterilir');
  }
  assert.equal(parsePresentCommand({ kind: 'bulletin', id: 'bl_yok' }, ctx).errorEn, 'Bulletin not found');
  assert.ok(isErr(parsePresentCommand({ kind: 'bulletin', id: 'x'.repeat(65) }, ctx)));
  assert.ok(isErr(parsePresentCommand({ kind: 'bulletin' }, ctx)));
});

test('parsePresentCommand: kapat, bozuk yuk, 512 tavan', () => {
  assert.deepEqual(parsePresentCommand({ kind: 'clear', id: 'x' }, ctx), { cmd: { kind: 'clear' } });
  for (const bad of [null, undefined, 5, 'clear', [], { kind: 'other' }, {}]) {
    const r = parsePresentCommand(bad, ctx);
    assert.equal(r.error, 'Geçersiz sunum komutu');
    assert.equal(r.errorEn, 'Invalid presentation command');
  }
  const big = { kind: 'clear', pad: 'x'.repeat(PRESENT_PAYLOAD_MAX) };
  assert.ok(isErr(parsePresentCommand(big, ctx)));
  const edge = { kind: 'clear', p: '' };
  edge.p = 'x'.repeat(PRESENT_PAYLOAD_MAX - JSON.stringify(edge).length);
  assert.equal(JSON.stringify(edge).length, PRESENT_PAYLOAD_MAX);
  assert.deepEqual(parsePresentCommand(edge, ctx), { cmd: { kind: 'clear' } }, 'tam 512 kabul');
});

test('isPublicBulletin: viewOfBulletin(PUBLIC_VIEWER) ile ayni karar', () => {
  for (const b of [...BULLETINS, null, {}, { id: 'x', visibility: { mode: 'inherit' } }]) {
    assert.equal(isPublicBulletin(b), !!(b && viewOfBulletin(PUBLIC_VIEWER, b)), JSON.stringify(b));
  }
});

test('parsePresentState', () => {
  assert.equal(parsePresentState({ on: true }), true);
  assert.equal(parsePresentState({ on: false }), false);
  for (const bad of [null, {}, { on: 1 }, { on: 'true' }, [true], true]) assert.equal(parsePresentState(bad), null);
});

test('resolvePresentCommand: alan sekmenin karari', () => {
  const list = [{ id: 'bl_pub001' }];
  assert.deepEqual(resolvePresentCommand({ kind: 'clear' }, { active: false, bulletins: list }), { reason: 'notActive' });
  assert.deepEqual(resolvePresentCommand({ kind: 'clear' }, { active: true }), { action: 'clear' });
  assert.deepEqual(resolvePresentCommand({ kind: 'view', view: { lat: 1, lng: 2, zoom: 6 } }, { active: true }), { action: 'view', view: { lat: 1, lng: 2, zoom: 6 } });
  assert.deepEqual(resolvePresentCommand({ kind: 'view', view: { lat: 1, lng: 2 } }, { active: true }), { reason: 'invalid' });
  assert.deepEqual(resolvePresentCommand({ kind: 'bulletin', id: 'bl_pub001' }, { active: true, bulletins: list }), { action: 'bulletin', id: 'bl_pub001' });
  assert.deepEqual(resolvePresentCommand({ kind: 'bulletin', id: 'bl_adm001' }, { active: true, bulletins: list }), { reason: 'notFound' });
  assert.deepEqual(resolvePresentCommand(null, { active: true }), { reason: 'invalid' });
});

test('readScreenReply', () => {
  assert.deepEqual(readScreenReply(new Error('t'), undefined), { acked: false, reason: 'timeout' });
  assert.deepEqual(readScreenReply(null, { ok: true }), { acked: true });
  assert.deepEqual(readScreenReply(null, { ok: false, reason: 'notFound' }), { acked: false, reason: 'notFound' });
  assert.deepEqual(readScreenReply(null, { ok: false, reason: 'timeout' }), { acked: false, reason: 'invalid' }, 'ekran timeout diyemez');
  assert.deepEqual(readScreenReply(null, { ok: false, reason: '<b>x</b>' }), { acked: false, reason: 'invalid' });
  assert.deepEqual(readScreenReply(null, 'ok'), { acked: false, reason: 'invalid' });
});
