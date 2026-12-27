// SPEC-v15 bolum 6 (kol D): bulteni haritaya ilistirme, ortak modul ve sunucu islemleri. Kurgusal Model BM kriz
// haritasi ve masa oyunu; zararsiz egitim ve oyun yazilimi. Burada sinananlar: normalizeBulletin iki alani tasir ve
// birbirini dislar; bulletin:add / bulletin:update place ve itemId alir (null kaldirir, undefined korur, updatedAt
// oynamaz, iki dilli hatalar); viewOfBulletin suzme kurali (ucuncu argumansiz itemId duser); filterStateFor
// gorunen ogeye bagli bultende itemId verir, gorunmeyende anahtar hic yoktur; eski kayit bayt bayt ayni kalir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOp, newSessionData, makeProfile, upgradeSession } from '../../server/ops.js';
import { buildFullState } from '../../server/realtime.js';
import { sessionFromProject, PROJECT_FORMAT, PROJECT_VERSION } from '../../server/routes.js';
import { viewOfBulletin, filterStateFor } from '../../shared/visibility.js';
import { normalizeBulletin, settleBulletins, bulletinAnchor } from '../../shared/bulletins.js';

const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const ADMIN_ERR = 'Bu işlem yalnız Kriz Masası (admin) içindir';
const ADMIN_ERR_EN = 'This operation is for the Crisis Staff (admin) only';
const VIEW_KEYS = ['createdAt', 'id', 'text', 'updatedAt']; // test/aksam-delege.test.js D-7
const BOTH = ['Bülten ya bir yere ya da bir öğeye bağlanır, ikisine birden değil', 'A bulletin can be linked to a place or to an item, not both'];
const BAD_PLACE = ['Geçersiz konum', 'Invalid location'];
const BAD_LINK = ['Geçersiz öğe bağı', 'Invalid item link'];
const NO_ITEM = ['Bağlanacak öğe bulunamadı', 'The item to link was not found'];
const errorOf = (fn) => { try { fn(); } catch (e) { return e; } return null; };
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

function pureSession() {
  const admin = makeProfile({ username: 'masa', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Konum', admin });
  const d1 = makeProfile({ username: 'dela', role: 'delegate', passHash: FAKE_HASH });
  const d2 = makeProfile({ username: 'delb', role: 'delegate', passHash: FAKE_HASH });
  const obs = makeProfile({ username: 'izle', role: 'observer', passHash: FAKE_HASH });
  s.profiles.push(d1, d2, obs);
  const open = applyOp(s, admin, { kind: 'layer:create', layer: { name: 'Açık', visibility: { mode: 'public' } } }).data.layer;
  const mk = (title, visibility) => applyOp(s, admin, {
    kind: 'item:create', item: { type: 'marker', layerId: open.id, title, geometry: { type: 'Point', coordinates: [36, 33] }, ...(visibility ? { visibility } : {}) },
  }).data.item;
  const shown = mk('GORUNEN');
  const secret = mk('GIZLI_OGE', { mode: 'admin' });
  return { s, admin, d1, d2, obs, open, mk, shown, secret };
}
const add = (s, admin, extra = {}) => applyOp(s, admin, { kind: 'bulletin:add', text: 'Liman kapandı', visibility: { mode: 'public' }, ...extra }).data.bulletin;
const byId = (s, id) => s.bulletins.find((b) => b.id === id);
const expectErr = (fn, [tr, en]) => {
  const e = errorOf(fn);
  assert.equal(e && e.message, tr);
  assert.equal(e.messageEn, en);
};

// ================================================================ ortak modul

test('normalizeBulletin: place ve itemId yalniz doluyken yazilir; ikisi birden gelirse itemId kalir; bozuk deger duser', () => {
  const base = { id: 'bn_abcdef123', text: 'x', createdAt: 5, updatedAt: 5, visibility: { mode: 'public' } };
  const plain = normalizeBulletin(base);
  assert.deepEqual(Object.keys(plain), ['id', 'text', 'createdAt', 'updatedAt', 'visibility']);
  assert.deepEqual(normalizeBulletin({ ...base, place: { lat: 33.123456, lng: 36.5, zoom: 7.3 } }).place, { lat: 33.1235, lng: 36.5, zoom: 7.5 });
  const noZoom = normalizeBulletin({ ...base, place: { lat: 33, lng: 190 } }).place;
  assert.deepEqual(noZoom, { lat: 33, lng: -170 });
  assert.equal(has(noZoom, 'zoom'), false);
  assert.equal(normalizeBulletin({ ...base, itemId: 'it_abcdef12' }).itemId, 'it_abcdef12');
  const both = normalizeBulletin({ ...base, place: { lat: 1, lng: 2 }, itemId: 'it_abcdef12' });
  assert.equal(both.itemId, 'it_abcdef12');
  assert.equal(has(both, 'place'), false);
  // bozuk itemId duser, yaninda gecerli place varsa place kalir
  assert.deepEqual(normalizeBulletin({ ...base, place: { lat: 1, lng: 2 }, itemId: 'TR' }).place, { lat: 1, lng: 2 });
  for (const bad of [{ place: { lat: 99, lng: 0 } }, { place: 'x' }, { place: { lat: 1, lng: 2, zoom: 40 } }, { itemId: 5 }, { itemId: '' }, { itemId: 'bad id' }, { place: null, itemId: null }]) {
    const out = normalizeBulletin({ ...base, ...bad });
    assert.deepEqual(Object.keys(out), Object.keys(plain), JSON.stringify(bad));
  }
  // sabit ve gorselli bultende anahtar sirasi: pinned'den sonra
  assert.deepEqual(Object.keys(normalizeBulletin({ ...base, pinned: true, place: { lat: 1, lng: 2 } })), [...Object.keys(plain), 'pinned', 'place']);
  assert.deepEqual(bulletinAnchor({ place: { lat: 1, lng: 2 } }), { kind: 'place', place: { lat: 1, lng: 2 } });
  assert.deepEqual(bulletinAnchor({ itemId: 'it_abcdef12', place: { lat: 1, lng: 2 } }), { kind: 'item', id: 'it_abcdef12' });
  assert.equal(bulletinAnchor({}), null);
  assert.equal(bulletinAnchor(null), null);
});

test('viewOfBulletin: place bulteni goren herkese; itemId yalniz canSeeItem true iken; ucuncu argumansiz itemId duser', () => {
  const { d1, admin } = pureSession();
  const b = { id: 'bn_abcdef123', text: 'x', createdAt: 1, updatedAt: 1, visibility: { mode: 'public' } };
  const withPlace = { ...b, place: { lat: 33, lng: 36, zoom: 8 } };
  assert.deepEqual(Object.keys(viewOfBulletin(d1, withPlace)).sort(), [...VIEW_KEYS, 'place'].sort());
  assert.deepEqual(viewOfBulletin(d1, withPlace).place, { lat: 33, lng: 36, zoom: 8 });
  const linked = { ...b, itemId: 'it_abcdef12' };
  // (6) ucuncu argumansiz cagri (present.js, routes.js): itemId hic yok
  assert.equal('itemId' in viewOfBulletin(d1, linked), false);
  assert.equal('itemId' in viewOfBulletin(d1, linked, {}), false);
  assert.equal('itemId' in viewOfBulletin(d1, linked, { canSeeItem: () => false }), false);
  assert.equal('itemId' in viewOfBulletin(d1, linked, { canSeeItem: () => 'evet' }), false, 'yalniz true kabul');
  assert.deepEqual(Object.keys(viewOfBulletin(d1, linked, { canSeeItem: (id) => id === 'it_abcdef12' })).sort(), [...VIEW_KEYS, 'itemId'].sort());
  // ikisi birden (bozuk ham kayit): itemId gorunmuyorsa place'e dusulmez
  const both = { ...linked, place: { lat: 1, lng: 2 } };
  assert.deepEqual(Object.keys(viewOfBulletin(d1, both, { canSeeItem: () => false })).sort(), VIEW_KEYS);
  // gorulmeyen bultende hicbir sey
  assert.equal(viewOfBulletin(d1, { ...withPlace, visibility: { mode: 'admin' } }), null);
  // Kriz Masasina ham kayit
  assert.equal(viewOfBulletin(admin, linked), linked);
});

test('filterStateFor: gorunen ogeye bag gider, gizli ogeye bag anahtari ve kimligi hic gecmez; gozlemci ve sunum ayni kural', () => {
  const { s, admin, d1, obs, shown, secret } = pureSession();
  const toShown = add(s, admin, { itemId: shown.id });
  const toSecret = add(s, admin, { itemId: secret.id });
  const toPlace = add(s, admin, { place: { lat: 33.5, lng: 36.3, zoom: 7.5 } });
  const full = buildFullState(s);
  for (const who of [d1, obs, { id: '\u0000public-viewer', role: 'observer', groupIds: [] }]) {
    const st = filterStateFor(full, who);
    const get = (id) => st.bulletins.find((b) => b.id === id);
    assert.equal(get(toShown.id).itemId, shown.id);
    assert.equal('itemId' in get(toSecret.id), false);
    assert.deepEqual(get(toPlace.id).place, { lat: 33.5, lng: 36.3, zoom: 7.5 });
    assert.equal(JSON.stringify(st).includes(secret.id), false, `${who.role}: gizli oge kimligi gecmez`);
  }
  // Kriz Masasi tam kopyayi gorur
  assert.equal(filterStateFor(full, admin).bulletins.find((b) => b.id === toSecret.id).itemId, secret.id);
  // ogeyi yalniz o delegeye acinca o delege bagi alir, oteki almaz
  applyOp(s, admin, { kind: 'item:update', id: secret.id, patch: { visibility: { mode: 'custom', allowedProfiles: [d1.id] } } });
  const full2 = buildFullState(s);
  assert.equal(filterStateFor(full2, d1).bulletins.find((b) => b.id === toSecret.id).itemId, secret.id);
  assert.equal('itemId' in filterStateFor(full2, obs).bulletins.find((b) => b.id === toSecret.id), false);
  // oge silinince bag kayitta kalir (sarkan), kimseye gitmez
  applyOp(s, admin, { kind: 'item:delete', id: shown.id });
  assert.equal(byId(s, toShown.id).itemId, shown.id);
  assert.equal('itemId' in filterStateFor(buildFullState(s), d1).bulletins.find((b) => b.id === toShown.id), false);
});

// ================================================================ islemler

test('bulletin:add place / itemId: yalniz dolu alan yazilir; konumsuz bulten bugunkuyle ayni anahtarlar; r.data ham kayit', () => {
  const { s, admin, shown } = pureSession();
  const plain = add(s, admin);
  assert.deepEqual(Object.keys(plain), ['id', 'text', 'createdAt', 'updatedAt', 'visibility']);
  const nulls = add(s, admin, { place: null, itemId: null });
  assert.deepEqual(Object.keys(nulls), Object.keys(plain));
  const p = add(s, admin, { place: { lat: 33.512471, lng: 36.276521, zoom: 7.5 } });
  assert.deepEqual(byId(s, p.id).place, { lat: 33.5125, lng: 36.2765, zoom: 7.5 });
  const pz = add(s, admin, { place: { lat: 33, lng: 36 } });
  assert.equal(has(byId(s, pz.id).place, 'zoom'), false);
  const it = add(s, admin, { itemId: shown.id });
  assert.equal(byId(s, it.id).itemId, shown.id);
  assert.equal(has(byId(s, it.id), 'place'), false);
});

test('bulletin:add / update dogrulama: iki dilli hatalar, oturum degismez', () => {
  const { s, admin, shown } = pureSession();
  const b = add(s, admin);
  const cases = [
    [{ place: { lat: 1, lng: 2 }, itemId: shown.id }, BOTH],
    [{ place: 'x' }, BAD_PLACE],
    [{ place: { lat: 91, lng: 0 } }, BAD_PLACE],
    [{ place: { lat: 1, lng: 2, zoom: 1 } }, BAD_PLACE],
    [{ place: { lat: 1, lng: 2, zoom: 21 } }, BAD_PLACE],
    [{ place: { lat: '1', lng: 2 } }, BAD_PLACE],
    [{ itemId: 5 }, BAD_LINK],
    [{ itemId: 'TR' }, BAD_LINK],
    [{ itemId: 'it_yokyokyok1' }, NO_ITEM],
  ];
  for (const [extra, err] of cases) {
    const before = JSON.stringify(s);
    expectErr(() => applyOp(s, admin, { kind: 'bulletin:add', text: 'x', visibility: { mode: 'public' }, ...extra }), err);
    expectErr(() => applyOp(s, admin, { kind: 'bulletin:update', id: b.id, ...extra }), err);
    assert.equal(JSON.stringify(s), before, JSON.stringify(extra));
  }
  // kesirli yakinlik (haritanin zoomSnap 0,5) kabul edilir: K-4
  assert.equal(applyOp(s, admin, { kind: 'bulletin:update', id: b.id, place: { lat: 1, lng: 2, zoom: 7.5 } }).readOnly, false);
});

test('bulletin:update: undefined korur, null kaldirir, biri yazilinca oteki kalkar; updatedAt oynamaz; ayni deger readOnly', () => {
  const { s, admin, shown } = pureSession();
  const b = add(s, admin);
  const rev = s.rev;
  applyOp(s, admin, { kind: 'bulletin:update', id: b.id, place: { lat: 33, lng: 36, zoom: 8 } });
  assert.deepEqual(byId(s, b.id).place, { lat: 33, lng: 36, zoom: 8 });
  assert.equal(byId(s, b.id).updatedAt, b.updatedAt, 'konum updatedAt oynatmaz');
  assert.equal(s.rev, rev + 1);
  assert.equal(applyOp(s, admin, { kind: 'bulletin:update', id: b.id, place: { lat: 33, lng: 36, zoom: 8 } }).readOnly, true);
  assert.equal(s.rev, rev + 1);
  // metin degisir, bag korunur (istekte alan yok)
  applyOp(s, admin, { kind: 'bulletin:update', id: b.id, text: 'Liman yeniden açıldı' });
  assert.deepEqual(byId(s, b.id).place, { lat: 33, lng: 36, zoom: 8 });
  // oge bagi yazilinca place kalkar
  applyOp(s, admin, { kind: 'bulletin:update', id: b.id, itemId: shown.id });
  assert.equal(byId(s, b.id).itemId, shown.id);
  assert.equal(has(byId(s, b.id), 'place'), false);
  // place yazilinca itemId kalkar
  applyOp(s, admin, { kind: 'bulletin:update', id: b.id, place: { lat: 1, lng: 2 }, itemId: null });
  assert.deepEqual(byId(s, b.id).place, { lat: 1, lng: 2 });
  assert.equal(has(byId(s, b.id), 'itemId'), false);
  // ikisi null: kalkar, kayit ilk anahtar kumesine doner
  const updatedAt = byId(s, b.id).updatedAt;
  applyOp(s, admin, { kind: 'bulletin:update', id: b.id, place: null, itemId: null });
  assert.deepEqual(Object.keys(byId(s, b.id)), ['id', 'text', 'createdAt', 'updatedAt', 'visibility']);
  assert.equal(byId(s, b.id).updatedAt, updatedAt);
  assert.equal(applyOp(s, admin, { kind: 'bulletin:update', id: b.id, place: null, itemId: null }).readOnly, true);
});

test('bulletin:update sarkan bag: ayni kimlik yeniden gonderilince kabul (duzenleme bagi korur); yeni sarkan kimlik reddedilir', () => {
  const { s, admin, shown, mk } = pureSession();
  const b = add(s, admin, { itemId: shown.id });
  applyOp(s, admin, { kind: 'item:delete', id: shown.id });
  // duzenleme istegi iki alani da gonderir; sarkan ayni bag metin degisikligini engellemez
  applyOp(s, admin, { kind: 'bulletin:update', id: b.id, text: 'Yeni metin', place: null, itemId: shown.id });
  assert.equal(byId(s, b.id).itemId, shown.id);
  assert.equal(byId(s, b.id).text, 'Yeni metin');
  const other = mk('BASKA');
  applyOp(s, admin, { kind: 'item:delete', id: other.id });
  expectErr(() => applyOp(s, admin, { kind: 'bulletin:update', id: b.id, itemId: other.id }), NO_ITEM);
});

test('sabit bulten: bag sabitlemeden bagimsiz; pin / unpin bagi korur', () => {
  const { s, admin } = pureSession();
  const b = add(s, admin, { place: { lat: 33, lng: 36 } });
  applyOp(s, admin, { kind: 'bulletin:pin', id: b.id });
  assert.deepEqual(byId(s, b.id).place, { lat: 33, lng: 36 });
  assert.equal(byId(s, b.id).pinned, true);
  applyOp(s, admin, { kind: 'bulletin:unpin', id: b.id });
  assert.deepEqual(byId(s, b.id).place, { lat: 33, lng: 36 });
});

test('delege ve gozlemci place / itemId gonderemez: yonetici hatasi, oturum degismez', () => {
  const { s, admin, d1, obs, shown } = pureSession();
  const b = add(s, admin);
  for (const who of [d1, obs]) {
    for (const op of [
      { kind: 'bulletin:add', text: 'x', place: { lat: 1, lng: 2 } },
      { kind: 'bulletin:update', id: b.id, place: { lat: 1, lng: 2 } },
      { kind: 'bulletin:update', id: b.id, itemId: shown.id },
    ]) {
      const before = JSON.stringify(s);
      expectErr(() => applyOp(s, who, op), [ADMIN_ERR, ADMIN_ERR_EN]);
      assert.equal(JSON.stringify(s), before);
    }
  }
});

test('(7) eski kayit bayt bayt ayni; yukleme ve proje ice aktarimi alanlari korur', () => {
  const { s, admin, shown } = pureSession();
  add(s, admin);
  upgradeSession(s, () => {});
  const json = JSON.stringify(s);
  upgradeSession(s, () => {});
  settleBulletins(s);
  assert.equal(JSON.stringify(s), json, 'eski kayit degismez');
  assert.equal(json.includes('"place"') || json.includes('"itemId"'), false);
  const p = add(s, admin, { place: { lat: 33, lng: 36, zoom: 9 } });
  const i = add(s, admin, { itemId: shown.id });
  const disk = JSON.parse(JSON.stringify(s));
  upgradeSession(disk, () => {});
  assert.deepEqual(byId(disk, p.id).place, { lat: 33, lng: 36, zoom: 9 });
  assert.equal(byId(disk, i.id).itemId, shown.id);
  const back = sessionFromProject({ format: PROJECT_FORMAT, version: PROJECT_VERSION, ...JSON.parse(JSON.stringify(s)) });
  assert.deepEqual(back.bulletins.find((x) => x.id === p.id).place, { lat: 33, lng: 36, zoom: 9 });
  assert.equal(back.bulletins.find((x) => x.id === i.id).itemId, shown.id);
});
