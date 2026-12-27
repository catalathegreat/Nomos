// Nomos: kurgusal Model BM kriz haritasi; zararsiz egitim yazilimi. SPEC-v29 3 (il sahipligi) ve 4.1 (country:batch
// bolunmez). Ilin istege bagli `owner` alani: sema, sunucu dogrulamasi, taban sahibi, taslak ve yayin, delege suzgeci,
// gunluk adi, eski kayit bayt uyumu, sifirlama; geri almada toprak islemi tek ve bolunmez adim.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { applyOp, newSessionData, makeProfile, upgradeSession } from '../../server/ops.js';
import { buildFullState, captureState } from '../../server/realtime.js';
import { createHistory, captureHistory } from '../../server/undo.js';
import { filterStateFor } from '../../shared/visibility.js';
import { normalizeCountryOverride, normalizeCountryPending } from '../../shared/schema.js';
import {
  BASE_OWNER_PROVINCES, baseOwnerOf, ownerOf, isIlBase, provinceShown, admin1CountriesToLoad, baseExceptionsOf,
} from '../../shared/admin1.js';

const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const HATAY = (() => {
  const fc = JSON.parse(fs.readFileSync(new URL('../../public/data/admin1/TUR.json', import.meta.url), 'utf8'));
  return fc.features.find((f) => f.properties.nameEn === 'Hatay').id;
})();
const KUDUS = 'ISR-3058';
const TAB = 'sekmeAnahtari_v29_0001';
const TAB2 = 'sekmeAnahtari_v29_0002';
const square = (x = 36, y = 36, w = 1) => ({ type: 'Polygon', coordinates: [[[x, y], [x + w, y], [x + w, y + w], [x, y + w], [x, y]]] });

function setup({ il = true } = {}) {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const admin2 = makeProfile({ username: 'masa2', displayName: 'İkinci Masa', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'İl sahipliği', admin });
  // Taban ayari Kol A'nin isidir (SPEC-v29 2.2); burada durumda elle kurulur, yoksa eski taban
  if (il) s.settings = { ...s.settings, borderBase: 'il' };
  else { s.settings = { ...s.settings }; delete s.settings.borderBase; }
  const d = makeProfile({ username: 'd1', displayName: 'Delege', role: 'delegate', passHash: FAKE_HASH });
  s.profiles.push(admin2, d);
  s.layers = [{ id: 'l_acik00001', name: 'Açık', nameEn: 'Open', order: 0, visibility: { mode: 'public', isPublic: true, allowedProfiles: [], allowedGroups: [] }, locked: false }];
  const history = createHistory();
  let clock = 1_000_000;
  const act = (kind, payload = {}, { by = admin, tab = TAB } = {}) => {
    const before = captureHistory(s, captureState(s));
    const res = applyOp(s, by, { kind, ...payload }, {});
    history.record(s, { profile: by, tab, op: { kind, ...payload }, res, before, now: (clock += 5000) });
    return res;
  };
  const hist = (dir, { by = admin, tab = TAB } = {}) => applyOp(s, by, { kind: dir === 'undo' ? 'history:undo' : 'history:redo' }, { history: history.forTab(s, by, tab) });
  return { s, admin, admin2, d, act, hist };
}

const view = (s, p) => filterStateFor(buildFullState(s), p);

// ---------------------------------------------------------------- ortak kurallar

test('taban sahiplik tablosu owners.json ile birebir; okuma kurali yalniz yeni tabanda', () => {
  const owners = JSON.parse(fs.readFileSync(new URL('../../public/data/admin1/owners.json', import.meta.url), 'utf8'));
  assert.deepEqual({ ...BASE_OWNER_PROVINCES }, owners.provinces);
  const il = { borderBase: 'il' };
  assert.equal(isIlBase(il), true);
  assert.equal(isIlBase({}), false);
  assert.equal(isIlBase(null), false);
  assert.equal(baseOwnerOf(KUDUS, il), 'ISR', 'Kudus ili il verisinin kararini alir (istisna degil)');
  assert.equal(baseOwnerOf(KUDUS, {}), 'ISR', 'eski tabanda kod onegi (eski davranis)');
  assert.equal(Object.keys(BASE_OWNER_PROVINCES).length, 16, 'istisna: yalniz yetimler');
  assert.equal(baseOwnerOf('KAB-X0', il), 'KAZ');
  assert.equal(baseOwnerOf('PGA-X0', il), '', 'Spratly hicbir ulkenin degil');
  assert.equal(baseOwnerOf(HATAY, il), 'TUR');
  assert.equal(baseOwnerOf('TUR', il), '', 'ulke kodu il degil');
  assert.equal(ownerOf(HATAY, { owner: 'SYR' }, il), 'SYR');
  assert.equal(ownerOf(HATAY, { owner: 'gecersiz' }, il), 'TUR');
  assert.equal(ownerOf(HATAY, null, {}), 'TUR');
  assert.equal(ownerOf(HATAY, { owner: 'i_abcdef123456' }, il), 'i_abcdef123456');
  assert.deepEqual(baseExceptionsOf('CYP', il), ['ESB-5132', 'WSB-5133']);
  assert.deepEqual(baseExceptionsOf('CYP', {}), []);
});

test('il katmani sahibin il sinirlariyla cizilir; yalniz sahiplik tasiyan kayit ili tek basina cizdirmez', () => {
  const open = new Set(['SYR']);
  assert.equal(provinceShown(HATAY, { open, override: null }), false, 'eski cagri: kod onegi');
  assert.equal(provinceShown(HATAY, { open, override: { owner: 'SYR' }, owner: 'SYR', bare: true }), true, 'Suriye acik: Hatay Suriye ili olarak cizilir');
  assert.equal(provinceShown(HATAY, { open: new Set(['TUR']), override: { owner: 'SYR' }, owner: 'SYR', bare: true }), false, 'Turkiye izgarasinda artik yok');
  assert.equal(provinceShown(HATAY, { open: new Set(), override: { owner: 'SYR', name: 'Iskenderun' }, owner: 'SYR', bare: false }), true, 'boyanmis il her zaman');
  // yeni tabanda acik ulkenin baska dosyadaki taban ili de yuklenir
  assert.deepEqual(admin1CountriesToLoad({ borderBase: 'il', admin1: { KAZ: 'public' } }, {}), ['KAB', 'KAZ']);
  assert.deepEqual(admin1CountriesToLoad({ admin1: { KAZ: 'public' } }, {}), ['KAZ'], 'eski taban degismez');
  assert.deepEqual(admin1CountriesToLoad({ borderBase: 'il', admin1: { SYR: 'admin' } }, { [HATAY]: { owner: 'SYR' } }), ['SYR', 'TUR']);
});

// ---------------------------------------------------------------- sema

test('sema: owner yalniz il kaydinda ve gecerli degerde tutulur; taslakta null anlam tasir; ulke kaydinda atilir', () => {
  assert.equal(normalizeCountryOverride({ code: HATAY, owner: 'SYR' }).owner, 'SYR');
  assert.equal(normalizeCountryOverride({ code: HATAY, owner: 'i_abcdef123456' }).owner, 'i_abcdef123456');
  for (const bad of ['syr', 'SYRIA', '', 42, null, { a: 1 }]) assert.equal('owner' in normalizeCountryOverride({ code: HATAY, owner: bad }), false, String(bad));
  assert.equal('owner' in normalizeCountryOverride({ code: 'TUR', owner: 'SYR' }), false, 'ulkenin sahibi olmaz');
  assert.equal('owner' in (normalizeCountryOverride({ code: 'TUR', pending: { owner: 'SYR', name: 'x' } }).pending), false);
  assert.deepEqual(normalizeCountryPending({ owner: 'SYR' }), { owner: 'SYR' });
  assert.deepEqual(normalizeCountryPending({ owner: null }), { owner: null });
  assert.deepEqual(normalizeCountryPending({ owner: 'bozuk' }), { owner: null });
  // eski kayit: alan yok, varsayilan yazilmaz
  const old = normalizeCountryOverride({ code: HATAY, name: 'Eski', visibility: { mode: 'public' } });
  assert.equal('owner' in old, false);
});

test('eski kayit: il kayitli eski oturum acilip kaydedilince bayt bayt ayni (owner alani yazilmaz)', () => {
  const { s, admin } = setup({ il: false });
  applyOp(s, admin, { kind: 'country:update', code: HATAY, patch: { name: 'Hatay Valiliği', visibility: { mode: 'public' } } });
  applyOp(s, admin, { kind: 'country:update', code: 'TUR', patch: { style: { color: '#22c55e' } } });
  const disk = JSON.stringify(s);
  const again = upgradeSession(JSON.parse(disk));
  assert.equal(JSON.stringify(again), disk);
  assert.equal(disk.includes('"owner"'), false);
});

// ---------------------------------------------------------------- sunucu dogrulamasi

test('country:update owner: il kodunda gecerli ulke ya da var olan devlet; ulke kodunda, bilinmeyen ulkede, olmayan ogede reddedilir', () => {
  const { s, admin } = setup();
  const tryUp = (code, patch) => { try { applyOp(s, admin, { kind: 'country:update', code, patch }); return ''; } catch (e) { return e.message; } };
  assert.match(tryUp('TUR', { owner: 'SYR' }), /yalnız il/);
  assert.match(tryUp('TUR', { pending: { owner: 'SYR' } }), /yalnız il/);
  assert.match(tryUp(HATAY, { owner: 'XQZ' }), /Ülke bulunamadı/);
  assert.match(tryUp(HATAY, { owner: 'syr' }), /geçersiz/);
  assert.match(tryUp(HATAY, { owner: 'i_yokbuoge0001' }), /sahibi olan ülke bulunamadı/);
  assert.equal(s.countries[HATAY], undefined, 'reddedilen yama kayit acmaz');
  assert.match(tryUp(HATAY, { owner: 'SYR', geometry: square() }), /sınırı ve başkenti/, 'ilin siniri hala reddedilir');
  assert.equal(tryUp(HATAY, { owner: 'SYR' }), '');
  assert.equal(s.countries[HATAY].owner, 'SYR');
  // devlet ogesi
  const st = applyOp(s, admin, { kind: 'item:create', item: { type: 'polygon', kind: 'state', title: 'Yeni Devlet', geometry: square(), layerId: 'l_acik00001' } }).data.item;
  assert.equal(tryUp(HATAY, { owner: st.id }), '');
  assert.equal(s.countries[HATAY].owner, st.id);
  const marker = applyOp(s, admin, { kind: 'item:create', item: { type: 'marker', title: 'İşaret', geometry: { type: 'Point', coordinates: [36, 36] }, layerId: 'l_acik00001' } }).data.item;
  assert.match(tryUp(HATAY, { owner: marker.id }), /sahibi olan ülke bulunamadı/, 'devlet olmayan oge sahip olamaz');
});

test('taban sahibine donen il: owner alani silinir (null ya da taban sahibi); Kudus iki tabanda da ISR', () => {
  const { s, admin } = setup();
  applyOp(s, admin, { kind: 'country:update', code: HATAY, patch: { owner: 'SYR', visibility: { mode: 'public' } } });
  applyOp(s, admin, { kind: 'country:update', code: HATAY, patch: { owner: 'TUR' } });
  assert.equal('owner' in s.countries[HATAY], false);
  applyOp(s, admin, { kind: 'country:update', code: HATAY, patch: { owner: 'SYR' } });
  applyOp(s, admin, { kind: 'country:update', code: HATAY, patch: { owner: null } });
  assert.equal('owner' in s.countries[HATAY], false);
  applyOp(s, admin, { kind: 'country:update', code: KUDUS, patch: { owner: 'ISR' } });
  assert.equal('owner' in (s.countries[KUDUS] || {}), false, 'yeni tabanda Kudus ilinin taban sahibi ISR');
  applyOp(s, admin, { kind: 'country:update', code: KUDUS, patch: { owner: 'PSX' } });
  assert.equal(s.countries[KUDUS].owner, 'PSX');
  const old = setup({ il: false });
  applyOp(old.s, old.admin, { kind: 'country:update', code: KUDUS, patch: { owner: 'ISR' } });
  assert.equal('owner' in old.s.countries[KUDUS], false, 'eski tabanda taban sahibi kod onegi');
});

test('taslak: pending.owner Kriz Masasinda, delege yayina kadar ne sahibi ne taslagi gorur; yayin uygular; null geri verir', () => {
  const { s, admin, d } = setup();
  applyOp(s, admin, { kind: 'country:update', code: HATAY, patch: { pending: { owner: 'SYR' }, visibility: { mode: 'public' }, draftOnly: true } });
  assert.deepEqual(s.countries[HATAY].pending, { owner: 'SYR' });
  assert.equal(view(s, d).countries[HATAY], undefined, 'yalniz taslak tasiyan kayit delegeye gitmez');
  // kayit gercek olunca (ad) delege kaydi gorur ama sahibi ve taslagi gormez
  applyOp(s, admin, { kind: 'country:update', code: HATAY, patch: { name: 'Hatay' } });
  const seen = view(s, d).countries[HATAY];
  assert.ok(seen);
  assert.equal('owner' in seen, false);
  assert.equal('pending' in seen, false);
  applyOp(s, admin, { kind: 'publish:linked', entityKind: 'country', id: HATAY, visibility: { mode: 'public' } });
  assert.equal(s.countries[HATAY].owner, 'SYR');
  assert.equal(view(s, d).countries[HATAY].owner, 'SYR', 'yayinlanan sahip delegeye gider');
  // geri verme taslakta: taban sahibi null olur, yayinda alan silinir
  applyOp(s, admin, { kind: 'country:update', code: HATAY, patch: { pending: { owner: 'TUR' } } });
  assert.deepEqual(s.countries[HATAY].pending, { owner: null });
  assert.equal(view(s, d).countries[HATAY].owner, 'SYR', 'delege yayina kadar eski sahibi gorur');
  applyOp(s, admin, { kind: 'publish:linked', entityKind: 'country', id: HATAY, visibility: { mode: 'public' } });
  assert.equal('owner' in s.countries[HATAY], false);
});

test('gunluk: aktarilmis ilin degisikligi "Hatay (Suriye)" yazar; devlete verilmis ilde devletin adi', () => {
  const { s, admin } = setup();
  applyOp(s, admin, { kind: 'country:update', code: HATAY, patch: { owner: 'SYR' } });
  applyOp(s, admin, { kind: 'country:update', code: HATAY, patch: { style: { color: '#22c55e' } } });
  const last = s.log[s.log.length - 1];
  assert.equal(last.title, 'Hatay (Suriye)');
  assert.equal(last.titleEn, 'Hatay (Syria)');
  const st = applyOp(s, admin, { kind: 'item:create', item: { type: 'polygon', kind: 'state', title: 'Güney Cumhuriyeti', titleEn: 'Southern Republic', geometry: square(), layerId: 'l_acik00001' } }).data.item;
  applyOp(s, admin, { kind: 'country:update', code: HATAY, patch: { owner: st.id } });
  const l2 = s.log[s.log.length - 1];
  assert.equal(l2.title, 'Hatay (Güney Cumhuriyeti)');
  assert.equal(l2.titleEn, 'Hatay (Southern Republic)');
});

test('Degisiklikleri sifirla: aktarilmis ilin adi ve rengi silinir, yayinlanmis sahiplik kalir; sahipsiz il kaydi silinir', () => {
  const { s, admin } = setup();
  applyOp(s, admin, { kind: 'country:update', code: HATAY, patch: { owner: 'SYR', name: 'Iskenderun', visibility: { mode: 'public' }, style: { color: '#22c55e', fillOpacity: 0.5 } } });
  applyOp(s, admin, { kind: 'country:reset', code: HATAY });
  const ov = s.countries[HATAY];
  assert.equal(ov.owner, 'SYR');
  assert.equal(ov.name, '');
  assert.equal(ov.visibility.mode, 'public');
  assert.equal(ov.style.fillOpacity, 0);
  applyOp(s, admin, { kind: 'country:update', code: 'TUR-2229', patch: { name: 'Ege' } });
  applyOp(s, admin, { kind: 'country:reset', code: 'TUR-2229' });
  assert.equal(s.countries['TUR-2229'], undefined);
});

// ---------------------------------------------------------------- geri alma (SPEC-v29 4.1)

test('country:batch bolunmez: arada baska masa alicinin kaydina dokunduysa geri alma hicbir seyi yarim birakmaz', () => {
  const { s, admin, admin2, act, hist } = setup();
  const before = JSON.stringify(s.countries);
  act('country:batch', {
    title: 'Hatay ili el değiştirdi: Türkiye → Suriye', titleEn: 'Province of Hatay changed hands: Türkiye → Syria',
    steps: [
      { kind: 'country:update', code: 'SYR', patch: { geometry: square(36, 35, 2) } },
      { kind: 'country:update', code: 'TUR', patch: { geometry: square(30, 37, 3) } },
      { kind: 'country:update', code: HATAY, patch: { owner: 'SYR' } },
    ],
  });
  assert.equal(s.countries[HATAY].owner, 'SYR');
  act('country:update', { code: 'SYR', patch: { name: 'Büyük Suriye' } }, { by: admin2, tab: TAB2 });
  const was = JSON.stringify(s.countries);
  const r = hist('undo');
  assert.equal(JSON.stringify(s.countries), was, 'hicbiri geri alinmadi (Turkiye ve Hatay da)');
  assert.deepEqual([r.data.history.dropped, r.data.history.applied], [true, 0], JSON.stringify(r.data));
  // ikinci masa kendi adimini geri alinca toprak islemi tek adimda geri alinir
  hist('undo', { by: admin2, tab: TAB2 });
  const st = setup();
  st.act('country:batch', { steps: [
    { kind: 'country:update', code: 'SYR', patch: { geometry: square(36, 35, 2) } },
    { kind: 'country:update', code: HATAY, patch: { owner: 'SYR' } },
  ] });
  st.hist('undo');
  assert.equal(st.s.countries[HATAY], undefined);
  assert.equal(st.s.countries.SYR, undefined);
  assert.equal(JSON.stringify(st.s.countries), '{}');
  assert.ok(before);
});
