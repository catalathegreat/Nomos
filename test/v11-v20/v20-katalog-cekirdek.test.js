// Nomos: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; SPEC-v20 3: hazir katalog penceresinin saf
// islevleri (public/js/panels/war-catalog-core.js): yil, donem, blok, ulke, kategori, arama suzgeci; siralama; ekleme
// plani (komitede olan atlanir, "yine de ekle"), tavan uyarisi, turun girdisi ve notu. Gercek katalog dosyasiyla da sinanir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';

const ROOT = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});
const C = await import('../../public/js/panels/war-catalog-core.js');
const { setLang } = await import('../../shared/i18n.js');
const { normalizeUnitType, LIMITS } = await import('../../shared/schema.js');
const KATALOG = JSON.parse(fs.readFileSync(new URL('public/data/katalog.json', ROOT), 'utf8'));

const r = (id, ek = {}) => ({
  id, name: id, nameEn: id, category: 'tank', bloc: 'east', origin: 'SU', serviceFrom: 1970, serviceTo: null,
  scores: { health: 50 }, multiplier: 1, rangeKm: 3, desc: 'Tanım.', descEn: 'Description.', value: 50, rank: 1, klasman: 'C', ...ek,
});
const LIST = [
  r('t-55', { name: 'T-55', nameEn: 'T-55', serviceFrom: 1958, serviceTo: 1990, value: 40, rank: 3 }),
  r('t-72b', { name: 'T-72B', nameEn: 'T-72B', serviceFrom: 1985, value: 60, rank: 2 }),
  r('leopard-2a4', { name: 'Leopard 2A4', nameEn: 'Leopard 2A4', bloc: 'west', origin: 'DE', serviceFrom: 1985, value: 70, rank: 1 }),
  r('stryker', { name: 'Stryker zırhlısı', nameEn: 'Stryker vehicle', category: 'ifv', bloc: 'west', origin: 'US', serviceFrom: 2002, value: 55, rank: 1 }),
  r('ozel-sokol', { name: 'Şahin Özel Kuvvet', nameEn: 'Falcon Special Force', category: 'special_forces', bloc: 'west', origin: 'TR', serviceFrom: 2010, value: 60, rank: 1 }),
];
const ids = (list) => list.map((x) => x.id);

test('suzgec: yil (giris ve cikis yili dahil), donem kesisimi, ters aralik, sinir disi yil', () => {
  assert.deepEqual(ids(C.filterRecords(LIST, { year: 1990 })), ['t-55', 't-72b', 'leopard-2a4']);
  assert.deepEqual(ids(C.filterRecords(LIST, { year: 1991 })), ['t-72b', 'leopard-2a4']);
  assert.deepEqual(ids(C.filterRecords(LIST, { year: 1958 })), ['t-55']);
  assert.deepEqual(ids(C.filterRecords(LIST, { year: '' })), ids(LIST), 'bos yil = hepsi');
  assert.deepEqual(ids(C.filterRecords(LIST, { from: 1995, to: 2005 })), ['t-72b', 'leopard-2a4', 'stryker']);
  assert.deepEqual(ids(C.filterRecords(LIST, { from: 2005, to: 1995 })), ['t-72b', 'leopard-2a4', 'stryker'], 'ters aralik');
  assert.deepEqual(ids(C.filterRecords(LIST, { to: 1960 })), ['t-55']);
  assert.deepEqual(ids(C.filterRecords(LIST, { from: 2005 })), ['t-72b', 'leopard-2a4', 'stryker', 'ozel-sokol']);
  assert.equal(C.cleanYear('1800'), C.YEAR_MIN);
  assert.equal(C.cleanYear(3000), C.YEAR_MAX);
  assert.equal(C.cleanYear('abc'), null);
  assert.equal(C.cleanYear(' 1984.6 '), 1985);
});

test('suzgec: blok, ulke, kategori ve arama (Turkce harften bagimsiz, iki dilde, cok sozcuk)', () => {
  assert.deepEqual(ids(C.filterRecords(LIST, { bloc: 'west' })), ['leopard-2a4', 'stryker', 'ozel-sokol']);
  assert.deepEqual(ids(C.filterRecords(LIST, { bloc: 'east' })), ['t-55', 't-72b']);
  assert.deepEqual(ids(C.filterRecords(LIST, { bloc: 'yok' })), ids(LIST));
  assert.deepEqual(ids(C.filterRecords(LIST, { origin: 'DE' })), ['leopard-2a4']);
  assert.deepEqual(ids(C.filterRecords(LIST, { category: 'ifv' })), ['stryker']);
  assert.deepEqual(ids(C.filterRecords(LIST, { q: 't-72' })), ['t-72b']);
  assert.deepEqual(ids(C.filterRecords(LIST, { q: 'sahin ozel' })), ['ozel-sokol']);
  assert.deepEqual(ids(C.filterRecords(LIST, { q: 'FALCON' })), ['ozel-sokol']);
  assert.deepEqual(ids(C.filterRecords(LIST, { q: 'zirhlisi' })), ['stryker']);
  assert.deepEqual(ids(C.filterRecords(LIST, { q: 't-72 leopard' })), []);
  assert.deepEqual(ids(C.filterRecords(LIST, { bloc: 'west', year: 2000, category: 'tank' })), ['leopard-2a4']);
});

test('siralama: deger azalan varsayilan (esitlikte sira), ad (etkin dil), yil artan', () => {
  setLang('tr', { reload: false });
  assert.deepEqual(ids(C.sortRecords(LIST)), ['leopard-2a4', 'ozel-sokol', 't-72b', 'stryker', 't-55']);
  assert.deepEqual(ids(C.sortRecords(LIST, 'name')), ['leopard-2a4', 'stryker', 'ozel-sokol', 't-55', 't-72b']);
  setLang('en', { reload: false });
  assert.deepEqual(ids(C.sortRecords(LIST, 'name')), ['ozel-sokol', 'leopard-2a4', 'stryker', 't-55', 't-72b']);
  setLang('tr', { reload: false });
  assert.deepEqual(ids(C.sortRecords(LIST, 'year')), ['t-55', 'leopard-2a4', 't-72b', 'stryker', 'ozel-sokol']);
  assert.deepEqual(ids(LIST.slice(0, 2)), ['t-55', 't-72b'], 'girdi dizisi degismez');
  assert.equal(C.normalizeFilter({ sort: 'baska' }).sort, 'value');
});

test('ekleme plani: komitede olan atlanir, "yine de ekle" eklenir; tavan uyarisi iki dilli', () => {
  const types = [{ id: 'u_aaaaaaaaaaaa', catalogId: 't-72b' }, { id: 'u_bbbbbbbbbbbb' }];
  const p = C.addPlan(LIST.slice(0, 3), types);
  assert.deepEqual(ids(p.toAdd), ['t-55', 'leopard-2a4']);
  assert.deepEqual(ids(p.skipped), ['t-72b']);
  assert.deepEqual(ids(C.addPlan(LIST.slice(0, 3), types, new Set(['t-72b'])).toAdd), ['t-55', 't-72b', 'leopard-2a4']);
  assert.equal(C.addedMap(types).get('t-72b'), 'u_aaaaaaaaaaaa');
  setLang('tr', { reload: false });
  assert.equal(C.capWarning(LIMITS.unitTypes - 3, 3), '');
  assert.match(C.capWarning(LIMITS.unitTypes - 2, 3), /en çok 500 birlik türü.*2 türlük yer var, 3 tür seçildi/);
  setLang('en', { reload: false });
  assert.match(C.capWarning(LIMITS.unitTypes - 1, 2), /at most 500 unit types: there is room for 1, 2 were selected/);
  assert.equal(C.capWarning(LIMITS.unitTypes, 1), 'The committee is full (500 unit types). Delete unused types.');
  assert.equal(C.addLabel(4), 'Add selected (4)');
  setLang('tr', { reload: false });
  assert.equal(C.addLabel(4), 'Seçilenleri ekle (4)');
});

// U-8: yer kalmayinca "0 turluk yer" demez
test('tavan: komitede yer kalmadiysa ayri iki dilli metin', () => {
  setLang('tr', { reload: false });
  assert.equal(C.capWarning(LIMITS.unitTypes, 2), 'Komitede yer kalmadı (500 tür). Kullanılmayan türleri silin.');
  assert.equal(C.capWarning(LIMITS.unitTypes + 3, 1), 'Komitede yer kalmadı (500 tür). Kullanılmayan türleri silin.');
  assert.ok(!/0 türlük/.test(C.capWarning(LIMITS.unitTypes, 1)));
});

// U-1, U-2: secim durumu. Tek secimde (radyo) kume en cok bir kayit tutar; "yine de ekle" oteki secimi ve oteki
// "yine de ekle" isaretini kaldirir. Kutu kaldirilinca "yine de ekle" de kalkar. Doner: yeniden cizilecek satirlar
test('secim durumu: tek secimde "yine de ekle" onceki secimi siler; kutu kaldirilinca yeniden ekleme kalkar', () => {
  const sel = new Set();
  const force = new Set();
  C.selectRecord(sel, force, 'tank-leopard-1a5', true, true);
  assert.deepEqual([...sel], ['tank-leopard-1a5']);
  const dokunulan = C.addAgain(sel, force, 'tank-t-55', true);
  assert.deepEqual([...sel], ['tank-t-55']);
  assert.deepEqual([...force], ['tank-t-55']);
  assert.deepEqual([...dokunulan].sort(), ['tank-leopard-1a5', 'tank-t-55']);
  // tek secimde baska radyo secilince oteki satirin "yine de ekle" isareti kalkar
  const d2 = C.selectRecord(sel, force, 'tank-m60', true, true);
  assert.deepEqual([...sel], ['tank-m60']);
  assert.deepEqual([...force], []);
  assert.deepEqual([...d2].sort(), ['tank-m60', 'tank-t-55']);
  // tek secimde art arda iki komite kaydinda "yine de ekle": ilk kaydin isareti kalkar, yalniz ikincisi kalir
  const s1 = new Set();
  const f1 = new Set();
  C.addAgain(s1, f1, 'tank-t-55', true);
  const d3 = C.addAgain(s1, f1, 'tank-m60a3', true);
  assert.deepEqual([...s1], ['tank-m60a3']);
  assert.deepEqual([...f1], ['tank-m60a3']);
  assert.deepEqual([...d3].sort(), ['tank-m60a3', 'tank-t-55']);
  // coklu secim: "yine de ekle" otekine dokunmaz; kutu kaldirilinca force da kalkar
  const s = new Set(['a']);
  const f = new Set();
  assert.deepEqual([...C.addAgain(s, f, 'b', false)], ['b']);
  assert.deepEqual([...s].sort(), ['a', 'b']);
  assert.deepEqual([...f], ['b']);
  assert.deepEqual([...C.selectRecord(s, f, 'b', false, false)], ['b']);
  assert.deepEqual([...s], ['a']);
  assert.deepEqual([...f], []);
  C.selectRecord(s, f, 'c', true, false);
  assert.deepEqual([...s].sort(), ['a', 'c']);
});

// U-3: tek secimde komitedeki tur kullanilacaksa dugme bunu soyler
test('birincil dugme: tek secimde komitede olan kayit icin "Komitedeki türü kullan"', () => {
  setLang('tr', { reload: false });
  const turler = [{ id: 'u1', catalogId: 'tank-t-55' }];
  const t55 = r('tank-t-55');
  const leo = r('tank-leopard-1a5');
  assert.equal(C.primaryLabel(true, [t55], turler, new Set()), 'Komitedeki türü kullan');
  assert.equal(C.primaryLabel(true, [t55], turler, new Set(['tank-t-55'])), 'Türü ekle ve kullan');
  assert.equal(C.primaryLabel(true, [leo], turler, new Set()), 'Türü ekle ve kullan');
  assert.equal(C.primaryLabel(true, [], turler, new Set()), 'Türü ekle ve kullan');
  assert.equal(C.primaryLabel(false, [t55, leo], turler, new Set()), 'Seçilenleri ekle (2)');
  setLang('en', { reload: false });
  assert.equal(C.primaryLabel(true, [t55], turler, new Set()), 'Use the committee type');
  assert.equal(C.primaryLabel(true, [leo], turler, new Set()), 'Add and use the type');
  setLang('tr', { reload: false });
});

// U-9: kategori suzulmemisken sira kategori adiyla yazilir ("Tank #1"), suzulmusken "#1"
test('sira metni: kategori suzulmemisken kategori adiyla', () => {
  setLang('tr', { reload: false });
  const ad = (k) => ({ tank: 'Tank', ifv: 'Zırhlı araç' }[k] || k);
  assert.equal(C.rankText(r('x', { rank: 1 }), 'tank', ad), '#1');
  assert.equal(C.rankText(r('x', { rank: 1 }), '', ad), 'Tank #1');
  assert.equal(C.rankText(r('y', { category: 'ifv', rank: 7 }), '', ad), 'Zırhlı araç #7');
});

test('tur girdisi: sifirdan olusturmayla ayni alanlar + catalogId; not iki dilli tanim ve yil, ulke', () => {
  setLang('tr', { reload: false });
  const origins = { SU: { name: 'Sovyetler Birliği', nameEn: 'Soviet Union' } };
  const u = C.unitTypeFromRecord(LIST[0], origins);
  assert.deepEqual(Object.keys(u), ['name', 'category', 'scores', 'multiplier', 'rangeKm', 'targets', 'notes', 'catalogId']);
  assert.equal(u.catalogId, 't-55');
  assert.equal(u.notes, 'Tanım.\nDescription.\nHazır katalog: 1958-1990, Sovyetler Birliği / Ready catalog: 1958-1990, Soviet Union');
  assert.match(C.catalogNotes(LIST[1], origins), /1985-günümüz, Sovyetler Birliği \/ Ready catalog: 1985-present, Soviet Union$/);
  assert.equal(C.yearsText(LIST[1], 'en'), '1985-present');
  assert.equal(C.originName(origins, 'XX'), 'XX');
  // SPEC-v48 A2: ad masanin dili ne olursa olsun iki dilde yazilir; iki dilde ayniysa (T-55) tek alan
  for (const lang of ['en', 'tr']) {
    setLang(lang, { reload: false });
    const { name, nameEn } = C.unitTypeFromRecord(LIST[4], origins);
    assert.deepEqual([name, nameEn], ['Şahin Özel Kuvvet', 'Falcon Special Force']);
  }
});

test('gercek katalog: her kayit pencereden turu kuruldugunda normalizeUnitType puanlari aynen tutar; ulke secimi iki dilli', () => {
  setLang('tr', { reload: false });
  for (const rec of KATALOG.records) {
    const u = normalizeUnitType(C.unitTypeFromRecord(rec, KATALOG.origins));
    assert.deepEqual(u.scores, rec.scores, rec.id);
    assert.equal(u.catalogId, rec.id);
    assert.ok(u.notes.length <= LIMITS.notes && u.notes.includes('Hazır katalog:'), rec.id);
  }
  const opts = C.originOptions(KATALOG.records, KATALOG.origins);
  assert.ok(opts.length >= 30);
  assert.ok(opts.every((o) => o.name && o.name !== o.code), JSON.stringify(opts.filter((o) => o.name === o.code)));
  assert.ok(opts.some((o) => o.name === 'Sovyetler Birliği'));
  // 1985'te hizmette Dogu tanklari: bos degil, hepsi tank ve dogu
  const d = C.filterRecords(KATALOG.records, { category: 'tank', bloc: 'east', year: 1985 });
  assert.ok(d.length >= 5 && d.every((x) => x.category === 'tank' && x.bloc === 'east' && x.serviceFrom <= 1985));
});
