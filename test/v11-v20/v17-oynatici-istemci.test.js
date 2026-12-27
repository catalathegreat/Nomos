// Nomos: kurgusal Model BM kriz haritasi. SPEC-v17 B: tur oynaticisinin istemci kancalari (gercek store.js,
// present.js, gamedate.js ve roundplay-entry.js; en kucuk sahte DOM). Zararsiz arayuz kodu. Sinananlar: U-2 (gameDateOf /
// conditionsOf canli, viewGameDate / viewConditions gorunumden), sunum basligi gorunumden, presentSource onizlemede kor
// degil (K-2), bulten karti ve serit onizlemede bekletilir, uzaktan bulten komutu onizlemeyi kapatir, giris dugmesinin
// pasiflik nedeni; kaynak kancalari: K-2 bes yer isOtherEye okur, K-10 yazdirma, K-18 savas bilgisi, U-3 Savas notu ve
// menzil halkasi, battlefx, Gecmis okuma/yazma ayrimi, serit metinleri iki dilli, CSS 390 px ve 44 px.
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
function memoryStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } };
}
globalThis.localStorage = memoryStorage();
globalThis.localStorage.setItem('nomos.lang', 'tr');
globalThis.sessionStorage = memoryStorage();
globalThis.window = globalThis;
globalThis.addEventListener = () => {};
globalThis.removeEventListener = () => {};
globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({}) });
globalThis.document = {
  documentElement: { lang: 'tr', setAttribute() {}, dataset: {} },
  body: { classList: { contains: () => false } },
  createElement: () => ({ style: {}, setAttribute() {}, append() {}, classList: { add() {} } }),
  addEventListener() {}, removeEventListener() {}, getElementById: () => null, querySelector: () => null,
};

const { store } = await import('../../public/js/store.js');
const present = await import('../../public/js/present.js');
const gamedate = await import('../../public/js/gamedate.js');
const entry = await import('../../public/js/roundplay-entry.js');

const ADMIN = { id: 'p_admin', role: 'admin', username: 'masa' };
const DEL = { id: 'p_del', role: 'delegate', username: 'del' };
function state() {
  return {
    session: { id: 's1', name: 'Komite', settings: { gameDate: '2027-03-01', conditions: { time: 'night', weather: 'rain' } } },
    me: ADMIN, profiles: [ADMIN, DEL], groups: [],
    layers: [{ id: 'l1', name: 'K', order: 0, visibility: { mode: 'public' } }],
    items: [], countries: {}, palette: [],
    bulletins: [
      { id: 'b_pub', text: 'Açık bülten', createdAt: 1, visibility: { mode: 'public' } },
      { id: 'b_adm', text: 'Gizli bülten', createdAt: 2, visibility: { mode: 'admin' } },
    ],
  };
}
const ROUND = { layers: state().layers, items: [], countries: {}, gameDate: '2027-01-15', conditions: { time: 'day', weather: 'fog' } };

test('U-2: gameDateOf ve conditionsOf canli durumu okur; viewGameDate ve viewConditions onizlemede turun tarihini', () => {
  store.reset();
  store.setState(state());
  store.setPreview({ key: 'snap_a', data: ROUND });
  assert.equal(gamedate.gameDateOf(), '2027-03-01', 'duzenleyicilerin girdisi degismedi');
  assert.deepEqual(gamedate.conditionsOf(), { time: 'night', weather: 'rain' });
  assert.equal(gamedate.viewGameDate(), '2027-01-15');
  assert.deepEqual(gamedate.viewConditions(), { time: 'day', weather: 'fog' });
  // sunum basligi gorunumden
  assert.equal(present.presentHeadParts(store.view()).date, '15/01/2027');
  store.setPreview({ key: 'snap_old', data: { layers: [], items: [], countries: {} } });
  assert.equal(gamedate.viewGameDate(), '', 'eski turda tarih yok');
  store.setPreview(null);
  assert.equal(gamedate.viewGameDate(), '2027-03-01');
});

test('K-2: presentSource onizlemede kor degil (yalniz herkese acik), taraf gozunde null, sunumda gorunum listesi', () => {
  store.reset();
  store.setState(state());
  store.setPreview({ key: 'snap_a', data: ROUND });
  assert.deepEqual(present.presentSource().map((b) => b.id), ['b_pub']);
  store.setPreview(null);
  store.setViewAs(DEL.id);
  assert.equal(present.presentSource(), null);
  store.setViewAs(null);
  store.setPresenting(true);
  store.setPreview({ key: 'snap_a', data: ROUND });
  assert.deepEqual(present.presentSource().map((b) => b.id), ['b_pub'], 'sunumda onizleme bultenleri canlidan, suzulmus');
  store.setPreview(null);
  store.setPresenting(false);
});

test('giris dugmesi: pasiflik nedeni (baglanti, tur yok); otomatik ve dosyasiz turlar sayilmaz', () => {
  assert.match(entry.headerReason({ connected: false, rows: [] }), /Bağlantı yok/);
  assert.match(entry.headerReason({ connected: true, rows: [] }), /en az bir kayıt noktası/);
  assert.match(entry.headerReason({ connected: true, rows: [{ id: 'snap_x', name: 'Geri yükleme öncesi' }, { id: 'snap_y', name: 'T', missing: true }] }), /en az bir kayıt noktası/);
  assert.equal(entry.headerReason({ connected: true, rows: [{ id: 'snap_z', name: 'Tur 1' }] }), '');
});

test('kaynak: K-2 bes yer isOtherEye okur; taraf gozu ve sunum kosullari ayni', () => {
  const main = read('public/js/main-topbar.js'); // v19: taraf gozu dugmesi ve bandi main-topbar.js, sol sekmeler main-app.js
  assert.match(main, /const viewing = store\.isOtherEye\(\) && !store\.isPresenting\(\);/, 'taraf gozu dugmesi');
  assert.match(main, /const on = store\.isOtherEye\(\) && !store\.isPresenting\(\);/, 'taraf bandi');
  assert.match(read('public/js/main-app.js'), /const viewing = tabViewerOf\(store\)\.viewing;/, 'sol sekmeler');
  assert.match(read('public/js/shell.js'), /store\.isOtherEye\(\)/);
  assert.match(read('public/js/store.js'), /viewer: this\.isPresenting\(\) \? PUBLIC_VIEWER : this\.isOtherEye\(\)/);
  assert.match(read('public/js/render.js'), /function secretHiddenNow\(\) \{\n  if \(store && typeof store\.isOtherEye === 'function'\) return !!store\.isOtherEye\(\);/, 'K-18');
  assert.match(read('public/js/present.js'), /if \(store\.isOtherEye\(\) \|\| !store\.isAdmin\(\)\) return null;/);
});

test('kaynak: K-10 yazdirma onizlemede pasif ve nedeni yazili; Ctrl+P printmap.js ten once yakalanir', () => {
  const main = read('public/js/main-app.js'); // v19: menu satirlari main-account.js, yazdirma bekcisi ve boot main-app.js
  const account = read('public/js/main-account.js');
  assert.match(account, /disabled: previewing, title: previewing \? PREVIEW_PRINT_REASON\(\) : undefined,/);
  assert.match(account, /previewing && \{ note: PREVIEW_PRINT_REASON\(\) \},/);
  assert.match(main, /Kayıt önizlemesi açıkken yazdırılamaz; önce oynatıcıdan çıkın\./);
  assert.match(main, /Cannot print while previewing a save point; leave the player first\./);
  // SPEC-v33 3.1: kabuk bayraklari ondan once (yalniz sinif koyar)
  assert.match(main, /function boot\(\) \{\n(?:  \/\/[^\n]*\n)?  installShellFlags\(\);\n  installPreviewPrintGuard\(\);/);
  assert.match(main, /window\.addEventListener\('keydown', \(e\) => \{\n    if \(!store\.isPreviewing\(\)[^\n]*\n    e\.preventDefault\(\);\n    e\.stopImmediatePropagation\(\);/);
});

test('kaynak: U-3 Savas paneli notu, menzil halkasi isViewingAs kapisinda; battlefx onizlemede baslamaz', () => {
  const war = read('public/js/panels/war.js');
  assert.match(war, /if \(store\.isPreviewing\(\)\) \{\n    if \(lastSig !== 'preview'\)/);
  assert.match(war, /Savaş paneli canlı durumu gösterir; önizleme yalnız haritadadır\./);
  assert.match(read('public/js/render.js'), /const item = selectedId && store\.isAdmin\(\) && !store\.isViewingAs\(\) \? store\.rawItem\(selectedId\) : null;/);
  assert.match(read('public/js/battlefx.js'), /if \(!view \|\| store\.isPreviewing\(\)\) return;/);
});

test('kaynak: Gecmis okuma ile yazma ayrilir; onizlemede liste yuklenir, yazma kapisi degismez', () => {
  const log = read('public/js/panels/log.js');
  assert.match(log, /const canWriteHistory = \(\) => store\.isAdmin\(\) && !store\.isViewingAs\(\);/);
  assert.match(log, /async function loadSnapshots\(\) \{\n  if \(!canReadHistory\(\) \|\| snapLoading\) return;/);
});

test('kaynak: present.js pump ve serit onizlemede bekler, uzaktan bulten onizlemeyi kapatir', () => {
  const src = read('public/js/present.js');
  assert.match(src, /if \(S\.card \|\| !S\.built \|\| !active\(\) \|\| held\(\)\) return;/);
  assert.match(src, /const b = active\(\) && !held\(\) \? stripBulletin\(list\) : null;/);
  // v17 duzeltme R4-1: kapanis kuyrugu korur (davranis testi v17-duzeltme-dom.test.js)
  assert.match(src, /if \(held\(\)\) \{[\s\S]*?store\.setPreview\(null\);/);
  assert.match(src, /presentHeadParts\(store\.view\(\)\)/);
});

test('kaynak: oynatici serit metinleri iki dilli, uzun tire yok; aria-live ve region; metin stripText ten', () => {
  const src = read('public/js/roundplay.js');
  assert.doesNotMatch(src, /—/);
  assert.match(src, /role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true'/);
  assert.match(src, /role: 'region', 'aria-label': t\('Kayıt oynatıcısı', 'Save point player'\)/);
  assert.match(src, /d\.title\.textContent = text;/);
  assert.match(src, /const text = stripText\(round, \{ presenting: presenting\(\), n, m \}\);/);
  for (const m of src.matchAll(/\bt\('([^']*)'(\s*\))/g)) assert.fail(`tek dilli metin: ${m[1]}`);
  const entrySrc = read('public/js/roundplay-entry.js');
  assert.match(entrySrc, /import\('\.\/roundplay\.js'\)/, 'agir kod tembel');
  assert.doesNotMatch(entrySrc, /from '\.\/roundplay\.js'/);
  assert.match(entrySrc, /store\.on\('preview', \(p\) => setRoundWriteLock\(!!p\)\)/);
});

test('kaynak: roundplay.css 600 px altinda serit altta, 44 px hedef; hareket azaltma ve baski; yalniz belirtec renk', () => {
  const css = read('public/css/roundplay.css');
  assert.match(css, /@media \(max-width: 600px\) \{[\s\S]*bottom: 0;[\s\S]*min-height: 44px; min-width: 44px;/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(css, /@media print \{\n  #round-player \{ display: none !important; \}/);
  assert.doesNotMatch(css, /#[0-9a-fA-F]{3,6}\b(?![\w-])/, 'sabit renk yok');
});
