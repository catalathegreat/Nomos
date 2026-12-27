// Nomos: kurgusal Model BM kriz haritasi (zararsiz masa oyunu). v49 kol K2, kusur 2: eski komitenin gecmis satirlari, numarali bolme adlari
// ve kayit noktasi adlari. Adi uygulama verdiyse yalniz gorunuste iki dillidir; kayit ve kullanicinin yazdigi ad degismez.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { store } from '../yardimcilar/v25-komutanlik-ortak.js'; // sahte DOM ve /shared/ yolu
import { givenPair, loggedPair, pointPair, typedName, withGivenName, withPointName } from '../../shared/given-names.js';
const { getIconDef } = await import('../../public/js/icons.js'); // ikon adlarini kaydeder
const { shownEntry, stepPair } = await import('../../public/js/panels/log.js');

const TOP = ['Çekili Topçu', 'Towed artillery'];
const marker = (title, extra = {}) => ({ id: 'i_1', type: 'marker', title, titleEn: '', icon: { key: 'zm:artillery', echelon: 'none' }, geometry: { type: 'Point', coordinates: [35, 39] }, ...extra });
const names = (x) => [x.title, x.titleEn];
const me = { id: 'p', role: 'admin' };
const put = (items, unitTypes = []) => store.setState({ session: { id: 's', settings: {} }, me, profiles: [me], items, unitTypes, layers: [] });
const row = (action, title, target = 'i_1', extra = {}) => Object.freeze({ t: 1, by: 'p', action, target, title, titleEn: title, ...extra });

test('numarali eski bolme adlari: "... 1", "... 1-2" ve "1. Tabur (...)" gorunuste iki dilli; uygulamanin vermedigi ad kalir', () => {
  assert.deepEqual([getIconDef('zm:artillery').label, getIconDef('zm:artillery').labelEn], TOP);
  const both = (tr, en, extra) => {
    for (const t of [tr, en]) assert.deepEqual(names(withGivenName(marker(t, extra))), [tr, en], t);
  };
  both('Çekili Topçu 1', 'Towed artillery 1');
  both('Çekili Topçu 2-1', 'Towed artillery 2-1');
  both('Çekili Topçu 2 (kopya)', 'Towed artillery 2 (copy)');
  both('1. Tabur (Çekili Topçu)', '1. Battalion (Towed artillery)');
  both('2. Tabur (Çekili Topçu 3)', '2. Battalion (Towed artillery 3)');
  both('1. Kolordu Komutanlığı', 'Corps Command 1', { command: { level: 'corps' } });
  both('3. Ordular Grubu Komutanlığı', 'Army Group Command 3', { command: { level: 'armygroup' } });
  for (const it of [marker('Topçu 1'), marker('Demir Tugay 2'), marker('1. Tabur (Demir Tugay)'), marker('1. Alay Topçusu (Çekili Topçu)'), marker('Çekili Topçu iki'), marker('Çekili Topçu 12345'),
    marker('1. Kolordu Komutanlığı'), marker('1. Kolordu Komutanlığı', { command: { level: 'army' } }), marker('Çekili Topçu 1', { titleEn: 'Çekili Topçu 1' })]) {
    assert.equal(withGivenName(it), it, it.title);
  }
  // simdi elle yazilan ayni ad kullanicinindir: iki dilde de yazildigi gibi kalir
  assert.deepEqual(names(typedName(marker('x'), 'Çekili Topçu 4')), ['Çekili Topçu 4', 'Çekili Topçu 4']);
  assert.equal(givenPair(marker('x'), 'Batarya 4'), null);
});

test('gecmis satiri: ogenin eski tek dilli adi okuyanin dilinde; ogesi silinmis satirda da; kullanicinin adi ve kayit degismez', () => {
  put([marker('Çekili Topçu')]);
  const read = (e) => (e.of ? stepPair({ ...shownEntry(e), action: e.of.action, hint: e.of.hint }) : names(shownEntry(e)));
  const e = row('item:create', 'Çekili Topçu');
  assert.deepEqual(read(e), TOP);
  assert.deepEqual(read(row('item:create', 'Towed artillery')), TOP, 'hangi dilde yazildiysa');
  assert.deepEqual([e.title, e.titleEn], ['Çekili Topçu', 'Çekili Topçu']);
  assert.deepEqual(read(row('unit:split', 'Çekili Topçu 2')), ['Çekili Topçu 2', 'Towed artillery 2']);
  // oge silinmis: uygulamanin butun adlari
  assert.deepEqual(read(row('item:delete', 'Çekili Topçu', 'i_yok')), TOP);
  assert.deepEqual(read(row('item:create', 'Menzil 1.250 km', 'i_yok')), ['Menzil 1.250 km', 'Range 1,250 km']);
  assert.deepEqual(read(row('item:create', 'New area', 'i_yok')), ['Yeni alan', 'New area']);
  // geri alma satiri
  assert.deepEqual(read(row('history:undo', 'Çekili Topçu', 'i_1', { of: { action: 'item:update', hint: 'move' } })), ['Çekili Topçu taşındı', 'Towed artillery moved']);
  // kullanicinin adi, baska ikonun adi, taraf ve ulke satiri
  assert.equal(shownEntry(row('item:create', 'Demir Tugay')).title, 'Demir Tugay');
  for (const x of [row('item:create', 'Demir Tugay'), row('item:create', 'Demir Tugay', 'i_yok'), row('faction:create', 'Çekili Topçu', 'f_1'), row('country:update', 'Türkiye', 'TUR'),
    row('item:create', getIconDef('zm:infantry').label), row('session:update', 'Yeni alan', '')]) assert.equal(shownEntry(x), x, x.title);
  put([marker('Çekili Topçu', { titleEn: 'Çekili Topçu' })]); // elle yazilmis
  assert.equal(shownEntry(e), e);
});

test('gecmis satiri: birlik turu, kayit noktasi ve geri al dugmesinin etiketi', () => {
  put([marker('Çekili Topçu')], [{ id: 'u_1', name: 'Piyade', category: 'infantry' }]);
  assert.deepEqual(names(shownEntry(row('unitType:create', 'Piyade', 'u_1'))), ['Piyade', 'Infantry']);
  assert.deepEqual(names(shownEntry(row('unitType:delete', 'Infantry', 'u_yok'))), ['Piyade', 'Infantry']);
  assert.deepEqual(names(shownEntry(row('unitType:create', 'Komando', 'u_2'))), ['Komando', 'Komando']);
  assert.deepEqual(names(shownEntry(row('snapshot:create', 'Kayıt 3', 'r_1'))), ['Kayıt 3', 'Save point 3']);
  assert.deepEqual(stepPair({ action: 'item:update', target: 'i_1', title: 'Çekili Topçu', titleEn: 'Çekili Topçu', hint: 'move' }), ['Çekili Topçu taşındı', 'Towed artillery moved']);
  assert.deepEqual(stepPair({ action: 'item:update', target: 'i_1', title: 'Batarya', titleEn: 'Batarya', was: 'Çekili Topçu', wasEn: 'Çekili Topçu', fields: ['title', 'titleEn'] }),
    ['Batarya: adı değiştirildi (önceki ad: Çekili Topçu)', 'Batarya: name changed (was: Towed artillery)']);
  assert.equal(loggedPair('item:create', ''), null);
});

test('kayit noktasi: pencerenin onerdigi eski ad iki dilli, kullanicinin verdigi ve cift yazilmis ad oldugu gibi', () => {
  assert.deepEqual(pointPair('Kayıt 12'), ['Kayıt 12', 'Save point 12']);
  assert.deepEqual([pointPair('End of round 2'), pointPair('Tur 7 sonu')], [['Kayıt 2', 'End of round 2'], ['Tur 7 sonu', 'Save point 7']], 'ilk surumlerin adi oteki dilde bugunku karsiligiyla');
  assert.deepEqual(withPointName(Object.freeze({ id: 'r', name: 'Save point 4', nameEn: '' })), { id: 'r', name: 'Kayıt 4', nameEn: 'Save point 4' });
  for (const x of [{ name: 'Kayıt 4', nameEn: 'Save point 4' }, { name: 'Ateşkes öncesi', nameEn: '' }, { name: 'Kayıt 4 (yeni)', nameEn: '' }, { name: '', nameEn: '' }]) assert.equal(withPointName(x), x);
});
