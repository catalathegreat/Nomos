// SPEC-v15 2 ve iskelet: Paket 2 kollarinin ortak yardimcilari ve tek satirlik kancalari. Kurgusal Model BM kriz
// haritasi oyunu; zararsiz arayuz ve sunucu kodu. Burada sinananlar: gorunum cekirdegi (shared/views.js), iki dilli
// bulten metni (shared/bulletin-text.js), tur listesi yardimcilari (public/js/rounds.js), bulten kutusuna metin koyma
// kurali (public/js/compose-draft.js), haritadan gorunum okuma (public/js/mapview.js) ve Kriz Masasinin kayitli
// gorunumlerinin delegeye hic gitmemesi.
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
const read = (rel) => fs.readFileSync(new URL(rel, ROOT), 'utf8').replace(/\r\n/g, '\n');

const { parseView, viewSig, wrapLng, VIEWS_MAX, VIEW_NAME_MAX, VIEW_ZOOM_MIN, VIEW_ZOOM_MAX, VIEW_LAT_MAX } = await import('../../shared/views.js');
const { joinBilingual, paragraphBudget } = await import('../../shared/bulletin-text.js');
const { BULLETIN_TEXT_MAX } = await import('../../shared/bulletins.js');
const { isAutoRound, manualRounds, nextRoundNumber, previousRound, AUTO_ROUND_RE } = await import('../../public/js/rounds.js');
const { mergeComposed, draftHasContent } = await import('../../public/js/compose-draft.js');
const { viewFromMap, goToView } = await import('../../public/js/mapview.js');
const { sessionMeta, newSessionData, makeProfile, emptyChanged } = await import('../../server/ops.js');
const { filterStateFor } = await import('../../shared/visibility.js');
const { buildFullState } = await import('../../server/realtime.js');
const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';

test('parseView: sinirlar, yuvarlama, sarma ve siki ret', () => {
  assert.deepEqual([VIEWS_MAX, VIEW_NAME_MAX, VIEW_ZOOM_MIN, VIEW_ZOOM_MAX, VIEW_LAT_MAX], [20, 60, 2, 20, 85]);
  assert.deepEqual(parseView({ lat: 33.123456, lng: 35.987654, zoom: 7 }), { lat: 33.1235, lng: 35.9877, zoom: 7 });
  assert.deepEqual(parseView({ lat: 85, lng: 180, zoom: 2 }), { lat: 85, lng: 180, zoom: 2 });
  assert.deepEqual(parseView({ lat: -85, lng: -180, zoom: 20 }), { lat: -85, lng: -180, zoom: 20 });
  assert.equal(parseView({ lat: 85.0001, lng: 0, zoom: 5 }), null, 'enlem araligi disi');
  assert.equal(parseView({ lat: -86, lng: 0, zoom: 5 }), null);
  // boylam sarilir (Leaflet dunya kopyasi)
  assert.equal(parseView({ lat: 0, lng: 190, zoom: 5 }).lng, -170);
  assert.equal(parseView({ lat: 0, lng: -200, zoom: 5 }).lng, 160);
  assert.equal(wrapLng(540), 180);
  // yakinlik 0,5 adima yuvarlanir; harita 7.5 ve 20 verebilir, ikisi de gecerli
  assert.equal(parseView({ lat: 0, lng: 0, zoom: 7.5 }).zoom, 7.5);
  assert.equal(parseView({ lat: 0, lng: 0, zoom: 7.3 }).zoom, 7.5);
  assert.equal(parseView({ lat: 0, lng: 0, zoom: 1.5 }), null);
  assert.equal(parseView({ lat: 0, lng: 0, zoom: 20.5 }), null);
  // sayi olmayan her sey reddedilir
  for (const bad of [null, undefined, 'x', 5, [], [1, 2, 3], { lat: '33', lng: 35, zoom: 7 }, { lat: 33, lng: NaN, zoom: 7 },
    { lat: 33, lng: 35, zoom: Infinity }, { lat: 33, lng: 35, zoom: '7' }, { lat: 33, lng: 35 }, { lat: 33, zoom: 7 }]) {
    assert.equal(parseView(bad), null, JSON.stringify(bad));
  }
});

test('parseView zoomOptional: yakinlik yoksa anahtar da yok; verilmis ama gecersizse ret', () => {
  assert.deepEqual(parseView({ lat: 33, lng: 35 }, { zoomOptional: true }), { lat: 33, lng: 35 });
  assert.deepEqual(parseView({ lat: 33, lng: 35, zoom: null }, { zoomOptional: true }), { lat: 33, lng: 35 });
  assert.equal(Object.prototype.hasOwnProperty.call(parseView({ lat: 33, lng: 35 }, { zoomOptional: true }), 'zoom'), false);
  assert.equal(parseView({ lat: 33, lng: 35, zoom: 99 }, { zoomOptional: true }), null);
  assert.equal(parseView({ lat: 33, lng: 35, zoom: 'x' }, { zoomOptional: true }), null);
  assert.deepEqual(parseView({ lat: 33, lng: 35, zoom: 9 }, { zoomOptional: true }), { lat: 33, lng: 35, zoom: 9 });
});

test('viewSig: ayni gorunum ayni imza, gecersizde bos', () => {
  assert.equal(viewSig({ lat: 33.5, lng: 35.5, zoom: 8 }), '33.5,35.5,8');
  assert.equal(viewSig({ lat: 33.50001, lng: 35.5, zoom: 8 }), viewSig({ lat: 33.5, lng: 35.5, zoom: 8 }));
  assert.notEqual(viewSig({ lat: 33.5, lng: 35.5, zoom: 8 }), viewSig({ lat: 33.5, lng: 35.5, zoom: 8.5 }));
  assert.equal(viewSig({ lat: 33.5, lng: 35.5 }), '33.5,35.5,');
  assert.equal(viewSig(null), '');
  assert.equal(viewSig({ lat: 99, lng: 0, zoom: 5 }), '');
});

test('joinBilingual: iki paragraf, butce ve tek dil', () => {
  assert.equal(joinBilingual('Merhaba', 'Hello'), 'Merhaba\n\nHello');
  assert.equal(joinBilingual('  Merhaba  ', ''), 'Merhaba');
  assert.equal(joinBilingual('', 'Hello'), 'Hello');
  assert.equal(joinBilingual(null, undefined), '');
  assert.equal(paragraphBudget(), Math.floor((BULLETIN_TEXT_MAX - 2) / 2));
  const long = 'a'.repeat(3000);
  const out = joinBilingual(long, long);
  assert.ok(out.length <= BULLETIN_TEXT_MAX, `uzunluk ${out.length}`);
  const [tr, en] = out.split('\n\n');
  assert.equal(tr.length, paragraphBudget());
  assert.equal(en.length, paragraphBudget());
  assert.ok(tr.endsWith('…') && en.endsWith('…'));
  // kisa taraf kirpilmaz
  const mixed = joinBilingual('kısa', long, 100);
  assert.ok(mixed.startsWith('kısa\n\n'));
  assert.ok(mixed.length <= 100);
  // tek dil tum butceyi kullanir
  assert.equal(joinBilingual(long, '', 50).length, 50);
});

test('rounds: otomatik tur, sayim ve onceki tur', () => {
  const list = [
    { id: 'snp_a', name: 'Tur 1 sonu', createdAt: 100 },
    { id: 'snp_b', name: 'Geri yükleme öncesi (Tur 1 sonu)', createdAt: 150 },
    { id: 'snp_c', name: 'Tur 2 sonu', createdAt: 200, missing: true },
    { id: 'snp_d', name: 'Ara kayit', createdAt: 300, auto: true },
    { id: 'snp_e', name: 'x', nameEn: 'Before restore (x)', createdAt: 400 },
    { id: 'snp_f', name: 'Tur 3 sonu', createdAt: 250 },
  ];
  assert.equal(isAutoRound(list[0]), false);
  assert.equal(isAutoRound(list[1]), true);
  assert.equal(isAutoRound(list[3]), true);
  assert.equal(isAutoRound(list[4]), true);
  assert.equal(isAutoRound(null), false);
  assert.deepEqual(manualRounds(list).map((x) => x.id), ['snp_a', 'snp_c', 'snp_f']);
  assert.equal(nextRoundNumber(list), 4);
  assert.equal(nextRoundNumber([]), 1);
  assert.equal(nextRoundNumber(null), 1);
  // en yeni, elle kaydedilmis, dosyasi duran
  assert.equal(previousRound(list).id, 'snp_f');
  assert.equal(previousRound(list, 'snp_f').id, 'snp_a');
  assert.equal(previousRound(list.slice(1, 5)), null, 'yalniz otomatik ve dosyasi eksik turlar');
  assert.equal(previousRound([]), null);
  // esit zamanda listede sonra gelen
  assert.equal(previousRound([{ id: 'snp_x', name: 'a', createdAt: 5 }, { id: 'snp_y', name: 'b', createdAt: 5 }]).id, 'snp_y');
  // panels/log.js kendi kopyasini tutuyor; ikisi ayni duzenli ifade olmali
  const m = /const AUTO_SNAPSHOT_RE = (\/.+\/i);/.exec(read('public/js/panels/log.js'));
  assert.ok(m, 'log.js AUTO_SNAPSHOT_RE');
  assert.equal(m[1], String(AUTO_ROUND_RE));
});

test('mergeComposed: bos kutu, dolu kutu, duzenleme, konum ve gorsel', () => {
  // bos taslak: metin konur
  assert.deepEqual(mergeComposed({ editingId: null, text: '', media: [] }, '  Yeni metin  ', 2000), { action: 'set', text: 'Yeni metin', truncated: false });
  // yazi var: sona eklenir, araya bos satir
  assert.deepEqual(mergeComposed({ editingId: null, text: 'Taslak\n', media: [] }, 'Ek', 2000), { action: 'append', text: 'Taslak\n\nEk', truncated: false });
  // sinir: toplam max'ta kesilir ve bildirilir
  const cut = mergeComposed({ text: 'a'.repeat(1990) }, 'b'.repeat(50), 2000);
  assert.equal(cut.action, 'append');
  assert.equal(cut.text.length, 2000);
  assert.equal(cut.truncated, true);
  assert.ok(cut.text.startsWith('a'.repeat(1990)), 'eski taslak korunur, kesilen yeni metindir');
  // duzenleme kipinde hicbir sey degismez
  assert.deepEqual(mergeComposed({ editingId: 'bul_abc123', text: 'Duzenlenen' }, 'Ek', 2000), { action: 'blocked', text: 'Duzenlenen', truncated: false });
  // bos gelen metin
  assert.equal(mergeComposed({ text: 'x' }, '   ', 2000).action, 'none');
  assert.equal(mergeComposed({ text: 'x' }, null, 2000).action, 'none');
  // yalniz konum ya da oge bagi olan taslak: metin konur; islev taslaga dokunmaz (konum silinmez)
  const withPlace = { editingId: null, text: '', place: { lat: 1, lng: 2 }, itemId: null, media: [] };
  const frozen = JSON.stringify(withPlace);
  assert.equal(mergeComposed(withPlace, 'Metin', 2000).action, 'set');
  assert.equal(JSON.stringify(withPlace), frozen, 'taslak degismedi');
  assert.equal(draftHasContent(withPlace), true);
  assert.equal(draftHasContent({ text: '', itemId: 'itm_abc123' }), true);
  assert.equal(draftHasContent({ text: '', media: [{ id: 'x' }] }), true);
  assert.equal(draftHasContent({ text: '  ', media: [] }), false);
  assert.equal(draftHasContent(null), false);
  // tek giris: bozuk girdide cokmez
  assert.equal(mergeComposed(null, 'x').action, 'set');
});

test('compose kaynak sozlesmesi: tek kural compose-draft.js, konum ve gorsel silinmez', () => {
  const src = read('public/js/panels/updates.js');
  const body = src.slice(src.indexOf('function compose(text)'), src.indexOf('function compose(text)') + 2600);
  assert.match(body, /mergeComposed\(draft, text, BULLETIN_TEXT_MAX\)/);
  assert.equal(/draft\.editingId = null/.test(body), false, 'duzenleme sessizce birakilmaz');
  assert.equal(/draft\.place = null|draft\.itemId = null|draft\.media = \[\]/.test(body), false, 'ilistirilen konum ve gorsel silinmez');
  assert.match(body, /draft\.vis = \{ mode: 'admin'/, 'gorunurluk her seferinde Yalniz Kriz Masasi');
  assert.match(src, /media: \[\], place: null, itemId: null \}/);
  const reset = src.slice(src.indexOf('function resetDraft()'), src.indexOf('function resetDraft()') + 500);
  assert.match(reset, /draft\.place = null;\n\s*draft\.itemId = null;/);
});

test('viewFromMap ve goToView: ham yakinlik araliga cekilir, hareket azaltmada ucus yok', () => {
  const calls = [];
  const map = {
    c: { lat: 33.888888, lng: 395.5 }, z: 20.5,
    getCenter() { return this.c; }, getZoom() { return this.z; },
    flyTo(ll, z, o) { calls.push(['fly', ll, z, o]); }, setView(ll, z, o) { calls.push(['set', ll, z, o]); },
  };
  assert.deepEqual(viewFromMap(map), { lat: 33.8889, lng: 35.5, zoom: 20 });
  map.c = { lat: 89, lng: 10 }; map.z = 1;
  assert.deepEqual(viewFromMap(map), { lat: 85, lng: 10, zoom: 2 });
  assert.equal(viewFromMap(null), null);
  assert.equal(viewFromMap({ getCenter: () => ({ lat: NaN, lng: 0 }), getZoom: () => 5 }), null);

  globalThis.window = { matchMedia: () => ({ matches: false }) };
  assert.equal(goToView(map, { lat: 10, lng: 20, zoom: 6 }), true);
  assert.deepEqual(calls.pop(), ['fly', [10, 20], 6, { duration: 0.8 }]);
  // yakinlik verilmemis (bulten konumu): haritanin yakinligi kalir
  map.z = 9;
  goToView(map, { lat: 10, lng: 20 });
  assert.deepEqual(calls.pop(), ['fly', [10, 20], 9, { duration: 0.8 }]);
  // hareket azaltma: animasyonsuz setView
  globalThis.window = { matchMedia: (q) => ({ matches: /reduce/.test(q) }) };
  goToView(map, { lat: 10, lng: 20, zoom: 6 });
  assert.deepEqual(calls.pop(), ['set', [10, 20], 6, { animate: false }]);
  globalThis.window = { matchMedia: () => ({ matches: false }) };
  goToView(map, { lat: 10, lng: 20, zoom: 6 }, { animate: false });
  assert.deepEqual(calls.pop(), ['set', [10, 20], 6, { animate: false }]);
  // gecersiz gorunum: hicbir sey yapmaz
  assert.equal(goToView(map, { lat: 99, lng: 0, zoom: 5 }), false);
  assert.equal(calls.length, 0);
  delete globalThis.window;
});

test('kayitli gorunumler: yalniz Kriz Masasi meta\'sinda, delege kopyasinda hic yok', () => {
  const admin = makeProfile({ username: 'masa', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Deneme', admin });
  const delegate = makeProfile({ username: 'tarafa', role: 'delegate', passHash: FAKE_HASH });
  const observer = makeProfile({ username: 'basin', role: 'observer', passHash: FAKE_HASH });
  s.profiles.push(delegate, observer);
  assert.deepEqual(sessionMeta(s, { admin: true }).views, [], 'yokken bos dizi (istemci birlestirmesi eskiyi tutmasin)');
  assert.equal(Object.prototype.hasOwnProperty.call(sessionMeta(s), 'views'), false, 'delege metasinda anahtar yok');
  s.views = [{ id: 'vw_abc123', name: 'Güney cephesi', lat: 33.2, lng: 35.4, zoom: 9 }];
  assert.deepEqual(sessionMeta(s, { admin: true }).views, s.views);
  assert.equal(Object.prototype.hasOwnProperty.call(sessionMeta(s), 'views'), false);
  assert.equal(emptyChanged().views, false);

  // tam durum Kriz Masasi meta'siyla kurulur, sonra suzulur: delege ve gozlemci kopyasinda views kalmamali
  const full = buildFullState(s);
  assert.ok(Array.isArray(full.session.views) && full.session.views.length === 1, 'tam durumda (Kriz Masasi) var');
  assert.equal(filterStateFor(full, admin).session.views.length, 1);
  for (const p of [delegate, observer]) {
    const out = filterStateFor(full, p);
    assert.equal(Object.prototype.hasOwnProperty.call(out.session, 'views'), false, p.role);
    assert.equal(JSON.stringify(out).includes('Güney cephesi'), false, `${p.role}: yer imi adi sizmadi`);
  }
  assert.ok(Array.isArray(full.session.views), 'kaynak nesne degismedi');
});

test('iskelet kaynak sozlesmeleri: moduller, baglantilar, kancalar', () => {
  // v19 main.js bolmesi: MODULES main-panels.js, map:reveal main-app.js, hesap menusu ve kisayollar main-account.js
  const main = read('public/js/main-panels.js');
  const app = read('public/js/main-app.js');
  const account = read('public/js/main-account.js');
  assert.match(main, /key: 'bottombar', path: '\.\/bottombar\.js', fn: 'initBottomBar'/);
  assert.match(main, /key: 'homeview', path: '\.\/homeview\.js', fn: 'initHomeView'/);
  assert.match(app, /store\.on\('map:reveal', \(\) => \{ if \(isNarrow\(\)\) autoCollapseNarrow\(\); \}\);/);
  assert.match(account, /t\('Tarihi ilerlet…', 'Advance the date…'\), icon: 'roundEnd'/);
  assert.match(account, /import\('\.\/roundend\.js'\)\.then\(\(m\) => m\.openRoundEnd && m\.openRoundEnd\(\)\)/);
  // SPEC-v25 8.1: kisayol satirlari tek tabloda
  assert.match(read('public/js/shortcuts.js'), /keys: \[\['1\.\.9'\]\], group: 'present', level: 'admin', scope: 'present' \}, 'Sunumda kayıtlı görünüme git', 'Go to a saved view while presenting'\)/);
  const html = read('public/index.html');
  const order = ['qr.css', 'roundend.css', 'views.css', 'bulletin-place.css', 'bottombar.css', 'print.css'].map((f) => html.indexOf(`/css/${f}`));
  assert.ok(order.every((i) => i > 0), 'dort yeni baglanti var');
  assert.deepEqual([...order].sort((a, b) => a - b), order, 'sira: qr, roundend, views, bulletin-place, bottombar, print');
  for (const f of ['roundend.css', 'views.css', 'bulletin-place.css', 'bottombar.css']) assert.ok(fs.existsSync(new URL(`public/css/${f}`, ROOT)), f);
  assert.match(read('public/js/store.js'), /META_SESSION_KEYS = new Set\(\[[^\]]*'views'\]\)/);
  assert.match(read('server/realtime.js'), /if \(changed\.views\) p\.session = \{ \.\.\.\(p\.session \|\| \{\}\), views:/);
  const viewer = read('server/realtime.js');
  const vp = viewer.slice(viewer.indexOf('function viewerPatch'), viewer.indexOf('function viewerPatch') + 5000);
  assert.equal(/changed\.views/.test(vp), false, 'delege yamasi kayitli gorunumlere hic bakmaz');
  assert.match(read('shared/visibility.js'), /delete session\.views;/);
  const icons = read('public/js/map.js');
  for (const k of ['home', 'bookmark', 'roundEnd', 'table']) assert.match(icons, new RegExp(`\\n  ${k}: '<`), k);
});
