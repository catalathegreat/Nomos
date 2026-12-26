// SPEC-v15 5 (kol C): acilis gorunumu ve kayitli gorunumlerin saf cekirdegi (shared/views.js). Kurgusal Model BM kriz
// haritasi oyunu; zararsiz arayuz ve sunucu kodu. Iskeletin parseView/viewSig testleri test/v15-iskelet.test.js'te;
// burada C kolunun ekledigi islevler sinanir: eski kayit okuma, liste temizligi, ilk gorunum secimi, yerel depo anahtari,
// sunum kisayolu.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const {
  normalizeHomeView, normalizeViews, cleanViewName, chooseInitialView, viewStorageKey, legacyViewKey, readSavedView,
  savedViewRecord, homeTargetView, viewsListSig, presentViewIndex, viewSig, VIEWS_MAX, VIEW_NAME_MAX,
} = await import('../../shared/views.js');

const FALLBACK = { lat: 33.5, lng: 35.7, zoom: 6 };

test('normalizeHomeView: gecerli gorunum duzeltilir (sarma, yuvarlama), bozuk olan null', () => {
  assert.deepEqual(normalizeHomeView({ lat: 33.123456, lng: 395.5, zoom: 7.3 }), { lat: 33.1235, lng: 35.5, zoom: 7.5 });
  assert.deepEqual(normalizeHomeView({ lat: 33, lng: 35, zoom: 8, extra: 'x' }), { lat: 33, lng: 35, zoom: 8 }, 'fazla alan duser');
  for (const bad of [null, undefined, 'x', 7, [], {}, { lat: 33, lng: 35 }, { lat: 90, lng: 0, zoom: 5 }, { lat: '33', lng: 35, zoom: 8 },
    { lat: 33, lng: 35, zoom: 1 }, { lat: 33, lng: 35, zoom: 21 }, { lat: NaN, lng: 35, zoom: 8 }]) {
    assert.equal(normalizeHomeView(bad), null, JSON.stringify(bad));
  }
});

test('cleanViewName: denetim karakterleri silinir, kirpilir; metin olmayan null', () => {
  assert.equal(cleanViewName('  Güney\u0007 cephesi \n'), 'Güney cephesi');
  assert.equal(cleanViewName('   '), '');
  for (const bad of [null, undefined, 5, {}, [], { toString: () => 'x' }]) assert.equal(cleanViewName(bad), null);
});

test('normalizeViews: bozuk satir, tekrar eden kimlik, bos ad atilir; ad 60 karakterde kesilir; 20 sinir', () => {
  const ok = { id: 'v_abcdef123456', name: ' Beyrut ', lat: 33.9, lng: 35.5, zoom: 9 };
  const out = normalizeViews([
    ok,
    { ...ok }, // ayni kimlik
    { id: 'kotu kimlik', name: 'x', lat: 1, lng: 1, zoom: 5 },
    { id: 'v_aaaaaa', name: '', lat: 1, lng: 1, zoom: 5 },
    { id: 'v_bbbbbb', name: 'Uzak', lat: 99, lng: 1, zoom: 5 },
    { id: 'v_cccccc', name: 'y'.repeat(80), lat: 10, lng: 190, zoom: 4.2, junk: true },
    null, 'x', [1],
  ]);
  assert.deepEqual(out, [
    { id: 'v_abcdef123456', name: 'Beyrut', lat: 33.9, lng: 35.5, zoom: 9 },
    { id: 'v_cccccc', name: 'y'.repeat(VIEW_NAME_MAX), lat: 10, lng: -170, zoom: 4 },
  ]);
  const many = Array.from({ length: 25 }, (_, i) => ({ id: `v_${String(i).padStart(6, 'a')}`, name: `G${i}`, lat: i, lng: i, zoom: 5 }));
  const cut = normalizeViews(many);
  assert.equal(cut.length, VIEWS_MAX);
  assert.equal(cut[0].name, 'G0', 'sira korunur, fazlasi sondan duser');
  for (const bad of [null, undefined, {}, 'x', 5]) assert.deepEqual(normalizeViews(bad), []);
});

test('yerel depo anahtari profil basina; eski anahtar yalniz oturum', () => {
  assert.equal(viewStorageKey('s_abc123', 'p_def456'), 'nomos.view.s_abc123.p_def456');
  assert.equal(legacyViewKey('s_abc123'), 'nomos.view.s_abc123');
  assert.equal(viewStorageKey('', 'p_def456'), '');
  assert.equal(viewStorageKey('s_abc123', ''), '');
  assert.equal(legacyViewKey(null), '');
});

test('readSavedView ve savedViewRecord: kayit bicimi { c, z, hv }', () => {
  assert.deepEqual(readSavedView({ c: [33.12345, 35.5], z: 7.5, hv: '1,2,3' }), { lat: 33.12345, lng: 35.5, zoom: 7.5, hv: '1,2,3' });
  assert.deepEqual(readSavedView({ c: [33, 35], z: 7 }), { lat: 33, lng: 35, zoom: 7, hv: '' }, 'eski kayitta imza yok');
  for (const bad of [null, 'x', {}, { c: [1], z: 5 }, { c: [1, 'a'], z: 5 }, { c: [1, 2] }, { c: [1, 2], z: NaN }]) {
    assert.equal(readSavedView(bad), null, JSON.stringify(bad));
  }
  assert.deepEqual(savedViewRecord({ lat: 33, lng: 35, zoom: 7 }, '33,35,8'), { c: [33, 35], z: 7, hv: '33,35,8' });
  assert.deepEqual(savedViewRecord({ lat: 33, lng: 35, zoom: 7 }, ''), { c: [33, 35], z: 7 }, 'imza yoksa alan yazilmaz');
  assert.equal(savedViewRecord(null, 'x'), null);
});

test('homeTargetView: dar ekranda bir basamak uzak (en az 2)', () => {
  const hv = { lat: 33, lng: 35, zoom: 8 };
  assert.deepEqual(homeTargetView(hv, false), hv);
  assert.deepEqual(homeTargetView(hv, true), { lat: 33, lng: 35, zoom: 7 });
  assert.deepEqual(homeTargetView({ lat: 1, lng: 2, zoom: 2.5 }, true), { lat: 1, lng: 2, zoom: 2 });
  assert.equal(homeTargetView(null, true), null);
  assert.equal(homeTargetView({ lat: 99, lng: 0, zoom: 5 }, false), null);
});

test('chooseInitialView: tablo (acilis, kayit, imza, eski anahtar, oturum ayari, varsayilan)', () => {
  const hv = { lat: 33.9, lng: 35.5, zoom: 9 };
  const sig = viewSig(hv);
  const saved = { c: [35, 33], z: 7 };
  const settings = { center: [34, 36], zoom: 5 };
  const base = { settings: {}, fallback: FALLBACK, narrow: false, isAdmin: false };
  const pick = (o) => { const r = chooseInitialView({ ...base, ...o }); return [r.source, r.lat, r.lng, r.zoom]; };

  // 1. acilis var, kayit yok
  assert.deepEqual(pick({ homeView: hv }), ['home', 33.9, 35.5, 9]);
  // acilis var, kayitta imza farkli ya da yok: bir kez acilisa
  assert.deepEqual(pick({ homeView: hv, saved }), ['home', 33.9, 35.5, 9]);
  assert.deepEqual(pick({ homeView: hv, saved: { ...saved, hv: '1,2,3' } }), ['home', 33.9, 35.5, 9]);
  // imza ayni: son gezilen yer
  assert.deepEqual(pick({ homeView: hv, saved: { ...saved, hv: sig } }), ['saved', 35, 33, 7]);
  // dar ekran yalniz acilisi uzaklastirir
  assert.deepEqual(pick({ homeView: hv, narrow: true }), ['home', 33.9, 35.5, 8]);
  assert.deepEqual(pick({ homeView: hv, saved: { ...saved, hv: sig }, narrow: true }), ['saved', 35, 33, 7]);
  // 2. acilis yok: kayit
  assert.deepEqual(pick({ saved }), ['saved', 35, 33, 7]);
  // 3. oturum ayari, 4. varsayilan
  assert.deepEqual(pick({ settings }), ['settings', 34, 36, 5]);
  assert.deepEqual(pick({ settings: { center: [34, 36] } }), ['settings', 34, 36, 6]);
  assert.deepEqual(pick({}), ['default', 33.5, 35.7, 6]);
  assert.deepEqual(pick({ settings: { center: [1, 'x'], zoom: 'y' } }), ['default', 33.5, 35.7, 6]);
  // bozuk acilis yok sayilir
  assert.deepEqual(pick({ homeView: { lat: 99, lng: 0, zoom: 5 }, saved }), ['saved', 35, 33, 7]);

  // K-14: eski anahtar delege ve gozlemci icin okunmaz
  const legacy = { c: [10, 20], z: 4 };
  assert.deepEqual(pick({ legacy }), ['default', 33.5, 35.7, 6]);
  assert.deepEqual(pick({ legacy, settings }), ['settings', 34, 36, 5]);
  assert.deepEqual(pick({ legacy, homeView: hv }), ['home', 33.9, 35.5, 9]);
  // Kriz Masasi: eski anahtar yedek, acilis hic kullanilmaz
  assert.deepEqual(pick({ isAdmin: true, legacy }), ['legacy', 10, 20, 4]);
  assert.deepEqual(pick({ isAdmin: true, legacy, saved }), ['saved', 35, 33, 7], 'yeni anahtar once');
  assert.deepEqual(pick({ isAdmin: true, homeView: hv }), ['default', 33.5, 35.7, 6]);
  assert.deepEqual(pick({ isAdmin: true, homeView: hv, settings }), ['settings', 34, 36, 5]);

  // donen imza: kayda yazilacak "uygulanmis" acilis imzasi
  assert.equal(chooseInitialView({ ...base, homeView: hv }).hv, sig);
  assert.equal(chooseInitialView({ ...base, homeView: hv, saved: { ...saved, hv: sig } }).hv, sig);
  assert.equal(chooseInitialView({ ...base, saved }).hv, '');
  assert.equal(chooseInitialView({ ...base, isAdmin: true, homeView: hv }).hv, '');
  // girdisiz cagri cokmez
  assert.equal(chooseInitialView().source, 'default');
});

test('viewsListSig: kimlik, ad ve konum degisince degisir; sira da sayilir', () => {
  const a = [{ id: 'v_aaaaaa', name: 'A', lat: 1, lng: 2, zoom: 5 }, { id: 'v_bbbbbb', name: 'B', lat: 3, lng: 4, zoom: 6 }];
  const s0 = viewsListSig(a);
  assert.equal(viewsListSig(structuredClone(a)), s0);
  assert.notEqual(viewsListSig([{ ...a[0], name: 'A2' }, a[1]]), s0);
  assert.notEqual(viewsListSig([{ ...a[0], lat: 1.5 }, a[1]]), s0);
  assert.notEqual(viewsListSig([a[1], a[0]]), s0);
  assert.notEqual(viewsListSig([a[0]]), s0);
  assert.equal(viewsListSig(null), viewsListSig([]));
});

test('presentViewIndex: yalniz sunumda, pencere kapaliyken, tekrar ve degistirici yokken, metin kutusu disinda', () => {
  const ok = { presenting: true, modalOpen: false, typing: false };
  const key = (k, extra = {}) => ({ key: k, repeat: false, ctrlKey: false, altKey: false, metaKey: false, shiftKey: false, ...extra });
  assert.equal(presentViewIndex(key('1'), ok), 0);
  assert.equal(presentViewIndex(key('9'), ok), 8);
  assert.equal(presentViewIndex(key('0'), ok), -1);
  assert.equal(presentViewIndex(key('a'), ok), -1);
  assert.equal(presentViewIndex(key('12'), ok), -1);
  assert.equal(presentViewIndex(key('1', { repeat: true }), ok), -1, 'tus tekrari');
  for (const m of ['ctrlKey', 'altKey', 'metaKey', 'shiftKey']) assert.equal(presentViewIndex(key('1', { [m]: true }), ok), -1, m);
  assert.equal(presentViewIndex(key('1'), { ...ok, presenting: false }), -1, 'sunum disinda');
  assert.equal(presentViewIndex(key('1'), { ...ok, modalOpen: true }), -1, 'pencere acik');
  assert.equal(presentViewIndex(key('1'), { ...ok, typing: true }), -1, 'metin kutusu odakta');
  assert.equal(presentViewIndex(null, ok), -1);
  assert.equal(presentViewIndex(key('1')), -1);
});
