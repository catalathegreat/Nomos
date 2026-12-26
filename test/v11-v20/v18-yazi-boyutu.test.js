// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v18 bolum 6, K4: kisisel yazi boyutu
// tercihi. Saf yardimcilar, theme.js ilk boyama davranisi (vm ile, sahte belge), CSS sozlesmeleri (K-3, K-4, K-5, K-20),
// tek sigdirma dongusu kurali (U-2) ve kayit noktalari. Pencere ve sigdirma davranisi: v18-yazi-boyutu-dom.test.js.
// Tarayici olcumleri: docs/denetim/teknik-saglik-2026-11-16/uygulama-k4.md
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { registerHooks } from 'node:module';
import { MAIN_FILES, mainAll } from '../yardimcilar/main-kaynak.js';

const ROOT = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});
const read = (rel) => fs.readFileSync(new URL(rel, ROOT), 'utf8').replace(/\r\n/g, '\n');
const raw = (rel) => fs.readFileSync(new URL(rel, ROOT), 'utf8');

function memoryStorage(init = {}) {
  const m = new Map(Object.entries(init));
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); },
    map: m,
  };
}
// textsize.js ice aktarimi icin en kucuk tarayici ortami (modul ust duzeyinde DOM'a dokunulmaz)
globalThis.window = globalThis;
globalThis.localStorage = memoryStorage({ 'nomos.lang': 'tr' });
globalThis.sessionStorage = memoryStorage();
globalThis.addEventListener = () => {};
globalThis.document = { documentElement: { getAttribute: () => null, setAttribute() {}, removeAttribute() {} }, getElementById: () => null, addEventListener() {} };

const TS = await import('../../public/js/textsize.js');
const clock = await import('../../public/js/sessionclock.js');

const throwing = { getItem() { throw new Error('kapali'); }, setItem() { throw new Error('kapali'); } };

// ================================================================ saf yardimcilar

test('UI_SCALES ve LABEL_SCALES: uc basamak, anahtarlar nomos.uiScale ve nomos.labelScale', () => {
  assert.deepEqual([...TS.UI_SCALES], ['1', '1.15', '1.3']);
  assert.deepEqual([...TS.LABEL_SCALES], ['1', '1.25', '1.5']);
  assert.ok(Object.isFrozen(TS.UI_SCALES) && Object.isFrozen(TS.LABEL_SCALES));
  assert.equal(TS.UI_SCALE_KEY, 'nomos.uiScale');
  assert.equal(TS.LABEL_SCALE_KEY, 'nomos.labelScale');
});

test('readUiScale / readLabelScale: gecerli deger aynen, bozuk, eksik, null depo ve atan depo icin 1', () => {
  for (const v of ['1', '1.15', '1.3']) assert.equal(TS.readUiScale(memoryStorage({ 'nomos.uiScale': v })), v);
  for (const v of ['1', '1.25', '1.5']) assert.equal(TS.readLabelScale(memoryStorage({ 'nomos.labelScale': v })), v);
  for (const bad of ['1.5', '2', '', ' 1.3', '1.30', 'null', '{}']) assert.equal(TS.readUiScale(memoryStorage({ 'nomos.uiScale': bad })), '1', bad);
  for (const bad of ['1.3', '2', '1.15', 'x']) assert.equal(TS.readLabelScale(memoryStorage({ 'nomos.labelScale': bad })), '1', bad);
  assert.equal(TS.readUiScale(memoryStorage()), '1');
  assert.equal(TS.readUiScale(null), '1');
  assert.equal(TS.readUiScale(throwing), '1');
  assert.equal(TS.readLabelScale(throwing), '1');
  // iki anahtar birbirine karismaz
  assert.equal(TS.readLabelScale(memoryStorage({ 'nomos.uiScale': '1.3' })), '1');
});

test('writeUiScale / writeLabelScale: gecersiz degeri reddeder, atan depoda false, gecerliyi yazar', () => {
  const s = memoryStorage();
  assert.equal(TS.writeUiScale(s, '1.3'), true);
  assert.equal(s.getItem('nomos.uiScale'), '1.3');
  assert.equal(TS.writeUiScale(s, '1.5'), false);
  assert.equal(s.getItem('nomos.uiScale'), '1.3', 'gecersiz deger yazilmaz');
  assert.equal(TS.writeLabelScale(s, '1.5'), true);
  assert.equal(s.getItem('nomos.labelScale'), '1.5');
  assert.equal(TS.writeLabelScale(s, '1.3'), false);
  assert.equal(TS.writeUiScale(throwing, '1.15'), false);
  assert.equal(TS.writeLabelScale(null, '1.25'), false);
});

test('applyScales: oznitelik yalniz carpan 1 degilken konur (K-5), 1 ve gecersiz deger ozniteligi kaldirir', () => {
  const attrs = {};
  const root = { setAttribute: (k, v) => { attrs[k] = String(v); }, removeAttribute: (k) => { delete attrs[k]; }, getAttribute: (k) => (k in attrs ? attrs[k] : null) };
  TS.applyScales(root, { ui: '1.3', label: '1.25' });
  assert.deepEqual(attrs, { 'data-ui-scale': '1.3', 'data-label-scale': '1.25' });
  TS.applyScales(root, { ui: '1' });
  assert.deepEqual(attrs, { 'data-label-scale': '1.25' }, 'verilmeyen tercih dokunulmaz');
  TS.applyScales(root, { label: '9' });
  assert.deepEqual(attrs, {});
  assert.doesNotThrow(() => TS.applyScales(null, { ui: '1.3' }));
});

// ================================================================ theme.js: ilk boyamada uygulama

function runThemeJs(storage) {
  const attrs = {};
  const sandbox = {
    localStorage: storage,
    window: { matchMedia: () => ({ matches: false }) },
    document: { documentElement: { setAttribute: (k, v) => { attrs[k] = String(v); }, removeAttribute: (k) => { delete attrs[k]; } } },
  };
  sandbox.window.localStorage = storage;
  vm.runInNewContext(read('public/js/theme.js'), sandbox);
  return attrs;
}

test('theme.js: kayitli tercihi DOM cizilmeden html ozniteligine yazar; 1, bozuk ve okunamayan depo icin oznitelik yok', () => {
  assert.deepEqual(runThemeJs(memoryStorage({ 'nomos.theme': 'light', 'nomos.uiScale': '1.3', 'nomos.labelScale': '1.5' })),
    { 'data-theme': 'light', 'data-ui-scale': '1.3', 'data-label-scale': '1.5' });
  assert.deepEqual(runThemeJs(memoryStorage({ 'nomos.uiScale': '1.15', 'nomos.labelScale': '1.25' })),
    { 'data-theme': 'dark', 'data-ui-scale': '1.15', 'data-label-scale': '1.25' });
  assert.deepEqual(runThemeJs(memoryStorage({ 'nomos.uiScale': '1', 'nomos.labelScale': '1' })), { 'data-theme': 'dark' });
  assert.deepEqual(runThemeJs(memoryStorage({ 'nomos.uiScale': '1.5', 'nomos.labelScale': '1.3' })), { 'data-theme': 'dark' });
  // atan depo: tema yine kurulur, olcek yok, betik hata atmaz
  assert.deepEqual(runThemeJs(throwing), { 'data-theme': 'dark' });
});

test('theme.js deger listeleri textsize.js ile ayni; theme.js modul degil, index.html basinda ertelenmeden yuklenir', () => {
  const src = read('public/js/theme.js');
  const lists = [...src.matchAll(/\[('1'(?:, '[\d.]+')+)\]/g)].map((m) => m[1].split(', ').map((x) => x.slice(1, -1)));
  assert.deepEqual(lists, [[...TS.UI_SCALES], [...TS.LABEL_SCALES]]);
  assert.match(src, /'nomos\.uiScale'/);
  assert.match(src, /'nomos\.labelScale'/);
  assert.doesNotMatch(src, /\bimport\b|\bexport\b/);
  const html = read('public/index.html');
  assert.ok(html.indexOf('<script src="/js/theme.js"></script>') < html.indexOf('<link rel="stylesheet"'), 'stillerden once');
});

// ================================================================ CSS sozlesmeleri

test('base.css 27-32: alti --fs-* degiskeni calc(<eski px> * var(--ui-scale)), --ui-scale: 1 kokte; satir sonu CRLF', () => {
  const css = read('public/css/base.css');
  const want = [['label', '11.5'], ['small', '12.5'], ['row', '13'], ['body', '14'], ['heading', '14'], ['title', '17']];
  for (const [k, px] of want) assert.ok(css.includes(`  --fs-${k}: calc(${px}px * var(--ui-scale));\n`), k);
  assert.match(css, /:root \{[^}]*\n {2}--ui-scale: 1;[^\n]*\n {2}--fs-label:/);
  const lines = css.split('\n');
  const first = lines.findIndex((l) => l.startsWith('  --fs-label:'));
  assert.ok(first >= 26 && first <= 31, `--fs-label satiri ${first + 1}`);
  const rawCss = raw('public/css/base.css');
  assert.equal((rawCss.match(/\r\n/g) || []).length, (rawCss.match(/\n/g) || []).length, 'base.css tamamen CRLF');
});

const P = ':root[data-label-scale] body:not(.presenting):not(.zm-printing)';

// Secici listesini yalniz en dis duzeydeki virgullerden boler (:is(a, b) ve :not(...) icindeki virguller kalir)
function topLevelSelectors(sel) {
  const out = [];
  let depth = 0;
  let cur = '';
  for (const c of sel) {
    if (c === '(') depth++;
    if (c === ')') depth--;
    if (c === ',' && depth === 0) { out.push(cur.trim()); cur = ''; continue; }
    cur += c;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

test('textsize.css: her --zm-ls kurali :root[data-label-scale] onekli (K-5), sunum ve yazdirma disinda; --zm-ps yok', () => {
  const css = read('public/css/textsize.css');
  assert.match(css.split('\n')[0], /^\/\* Nomos: kurgusal Model BM kriz haritasi\. /);
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ sel: m[1].replace(/\/\*[\s\S]*?\*\//g, '').trim(), body: m[2] }));
  const uses = rules.filter((r) => r.body.includes('var(--zm-ls'));
  assert.ok(uses.length >= 8, `etiket kurali sayisi ${uses.length}`);
  for (const r of uses) {
    for (const s of topLevelSelectors(r.sel)) assert.ok(s.startsWith(P), `onek: ${s}`);
  }
  // degeri koyan kurallar yalniz gecerli basamaklarda
  assert.match(css, /:root\[data-label-scale="1\.25"\] \{ --zm-ls: 1\.25; \}/);
  assert.match(css, /:root\[data-label-scale="1\.5"\] \{ --zm-ls: 1\.5; \}/);
  assert.match(css, /:root\[data-ui-scale="1\.15"\] \{ --ui-scale: 1\.15; \}/);
  assert.match(css, /:root\[data-ui-scale="1\.3"\] \{ --ui-scale: 1\.3; \}/);
  assert.doesNotMatch(css, /--zm-ps/, 'sunum sozlesmesine dokunulmaz');
  // kapsam: oge basligi, devlet ve ulke degisikligi, rozet ve yaricap, ulke adi, yer adi, metin ogesi
  for (const s of ['.zm-item-title > span', ':is(.zm-state-label, .zm-country-label:not(.zm-cl)) > span', ':is(.zm-status-badge, .zm-radius-label) > span',
    '.leaflet-container .zm-cl > :is(.zm-cl-text, .zm-cl-old)', '.zm-place', '.zm-place.big', '.zm-place .pl-star', '.zm-label-icon .zm-text']) {
    assert.ok(uses.some((r) => r.sel === `${P} ${s}`), s);
  }
});

test('textsize.css K-4: "buyuyen ikonun altina it" kurali kopyalanmaz; ikon ve rozet buyumez', () => {
  const css = read('public/css/textsize.css');
  assert.doesNotMatch(css, /zm-tag-icon/);
  assert.doesNotMatch(css, /--zm-ty/);
  assert.doesNotMatch(css, /\btranslate:/);
  assert.doesNotMatch(css, /\.zm-ic\b|zm-fort-badge|zm-shaken-badge/);
  assert.doesNotMatch(css, /\bscale:\s*var/);
});

test('textsize.css yazdirma: iki carpan kagitta 1 (hazirlik kipi ve @media print); zoom ve rem yok', () => {
  const css = read('public/css/textsize.css');
  // SPEC-v33 3.1: :has yerine shell-flags.js sinifi
  assert.match(css, /:root\[data-ui-scale\]\.zm-sf-print:not\(zm-pad\) \{ --ui-scale: 1 !important; \}/);
  assert.match(css, /@media print \{[^}]*:root\[data-ui-scale\] \{ --ui-scale: 1 !important; \}/);
  assert.match(css, /@media print \{[\s\S]*:root\[data-label-scale\] \{ --zm-ls: 1 !important; \}/);
  assert.doesNotMatch(css, /(^|[^-\w])zoom\s*:/m, 'U-15: zoom kullanilmaz');
  assert.doesNotMatch(css, /\d\s*rem\b/);
});

test('index.html: textsize.css baglantisi offline-base.css ile print.css arasinda', () => {
  const html = read('public/index.html');
  const a = html.indexOf('<link rel="stylesheet" href="/css/offline-base.css">');
  const b = html.indexOf('<link rel="stylesheet" href="/css/textsize.css">');
  const c = html.indexOf('<link rel="stylesheet" href="/css/print.css">');
  assert.ok(a > 0 && b > a && c > b, JSON.stringify([a, b, c]));
});

test('shell.css: sigdirma merdiveninin 4-8. basamaklari #topbar[data-clock-fit] ile; 1-3 kurallari aynen', () => {
  const css = read('public/css/shell.css');
  // var olan v14 kurali degismez (test/v14-saat-istemci.test.js de arar)
  assert.match(css, /#topbar:is\(\[data-clock-fit="1"\], \[data-clock-fit="2"\], \[data-clock-fit="3"\]\) #tb-clock \.tb-clock-label \{ display: none; \}/);
  const F456 = '#topbar:is([data-clock-fit="4"], [data-clock-fit="5"], [data-clock-fit="6"], [data-clock-fit="7"], [data-clock-fit="8"])';
  const F56 = '#topbar:is([data-clock-fit="5"], [data-clock-fit="6"], [data-clock-fit="7"], [data-clock-fit="8"])';
  const F6 = '#topbar:is([data-clock-fit="6"], [data-clock-fit="7"], [data-clock-fit="8"])';
  // birikimli: 4-8 basamaklari 1-3'un sikistirmasini da tasir
  assert.ok(css.includes(`${F456} #tb-clock .tb-clock-label`));
  assert.ok(css.includes(`${F456} #session-info .save-status:not(.offline) .save-text`));
  assert.ok(css.includes(`${F456} #tb-clock .tb-clock :is(.tb-clock-time, .tb-clock-ico, .tb-clock-sep)`));
  // base.css 1280 / 1100 / 900 px kurallarinin aynisi
  assert.ok(css.includes(`${F456} .session-name { max-width: 240px; }`));
  assert.ok(css.includes(`${F456} .user-role { display: none; }`));
  assert.ok(css.includes(`${F56} .brand-name { display: none; }`));
  assert.ok(css.includes(`${F56} .tb-label { max-width: 100px; }`));
  assert.ok(css.includes(`${F6} :is(.invite-btn, .viewas-btn) .tb-label, ${F6} .user-text { display: none; }`));
  assert.ok(css.includes(`${F6} .session-name { max-width: 180px; }`));
  // 7: logo gizli (base.css 560 px alti telefon kurali); 8'de de
  assert.ok(css.includes('#topbar:is([data-clock-fit="7"], [data-clock-fit="8"]) #brand .logo { display: none; }'));
  // 8 (duzeltme I-1): saat haneli geri sayimda yonganin kum saati gizlenir, yalniz kalan sure
  assert.ok(css.includes('#topbar[data-clock-fit="8"] #tb-clock .tb-clock.has-count .tb-clock-ico-count { display: none; }'));
  // 9 ve ustu yok
  assert.doesNotMatch(css, /data-clock-fit="9"/);
});

// ================================================================ tek sigdirma dongusu (K-3, U-2)

test('U-2: textsize.js kendi ResizeObserver / MutationObserver / requestAnimationFrame dongusunu kurmaz; sessionclock ister', () => {
  const src = read('public/js/textsize.js');
  assert.match(src.split('\n')[0], /^\/\/ Nomos: kurgusal Model BM kriz haritasi\. /);
  for (const w of ['ResizeObserver', 'MutationObserver', 'requestAnimationFrame', 'setInterval']) assert.ok(!src.includes(w), w);
  assert.match(src, /import \{[^}]*\brequestTopbarFit\b[^}]*\} from '\.\/sessionclock\.js';/);
  const clockSrc = read('public/js/sessionclock.js');
  assert.equal((clockSrc.match(/new ResizeObserver\(/g) || []).length, 1, 'tek ResizeObserver');
  assert.equal((clockSrc.match(/new MutationObserver\(/g) || []).length, 1, 'tek MutationObserver');
});

// v19 teknik: carpan 1'in ust siniri da 8 (SPEC-v18 10.5); TOPBAR_FIT_MAX_SCALED geriye uyum icin ayni deger
test('pickFitLevel: her carpanda ust sinir 8; en cok max+1 olcum', () => {
  assert.equal(clock.TOPBAR_FIT_MAX, 8);
  assert.equal(clock.TOPBAR_FIT_MAX_SCALED, 8);
  assert.deepEqual(clock.pickFitLevel(() => false), { level: 8, clip: true });
  assert.deepEqual(clock.pickFitLevel(() => false, clock.TOPBAR_FIT_MAX_SCALED), { level: 8, clip: true });
  assert.deepEqual(clock.pickFitLevel((l) => l >= 5, clock.TOPBAR_FIT_MAX_SCALED), { level: 5, clip: false });
  const seen = [];
  clock.pickFitLevel((l) => { seen.push(l); return false; }, clock.TOPBAR_FIT_MAX_SCALED);
  assert.deepEqual(seen, [0, 1, 2, 3, 4, 5, 6, 7, 8]);
});

// ================================================================ kayit noktalari

test('account-menu.js: view bolumu kayitli; accountMenuRows(view) textsize satirini doner', async () => {
  const AM = await import('../../public/js/account-menu.js');
  assert.match(read('public/js/account-menu.js'), /const SECTIONS = \['file', 'committee', 'view'\];/);
  const row = { label: 'deneme' };
  AM.registerAccountMenuRows('view', () => [row]);
  assert.ok(AM.accountMenuRows('view', {}).includes(row));
});

test('main.js: en cok iki satir; view satirlari Altlik ayarlari satirindan once, modul listesinde textsize', () => {
  // v19 main.js bolmesi: hesap menusu main-account.js, MODULES main-panels.js; tek satir sayimi ve CRLF butun bolme dosyalarinda
  const main = read('public/js/main-account.js');
  assert.equal(mainAll(read).split("accountMenuRows('view', rowInfo)").length - 1, 1);
  const at = main.indexOf("accountMenuRows('view', rowInfo)");
  assert.ok(at > main.indexOf("{ section: t('Görünüm', 'View'), group: true }"));
  assert.ok(at < main.indexOf("label: t('Altlık ayarları…', 'Basemap settings…')"));
  assert.match(read('public/js/main-panels.js'), /\{ key: 'textsize', path: '\.\/textsize\.js', fn: 'initTextSize', label: \['Yazı boyutu', 'Text size'\] \}/);
  for (const rel of MAIN_FILES) {
    const rawMain = raw(rel);
    assert.equal((rawMain.match(/\r\n/g) || []).length, (rawMain.match(/\n/g) || []).length, `${rel} tamamen CRLF`);
  }
});

// K-20 olay listesine tek sozcuk onermisti; o satiri test/v14-sunum-olcek.test.js birebir sabitliyor ve sunum testine bu
// kol dokunmaz. Bu yuzden dinleyici listenin hemen altinda ayri tek satir (uygulama-k4.md, sapma 1).
test('render.js K-20: etiket carpismasi labelScale olayinda da yeniden cozulur; olay listesi satiri aynen', () => {
  const src = read('public/js/render.js');
  const list = "  for (const ev of ['selection', 'layerToggle', 'viewAs', 'countriesLoaded', 'presentScale']) store.on(ev, queueCollisions);\n";
  assert.ok(src.includes(`${list}  store.on('labelScale', queueCollisions);`));
  assert.equal(src.split("'labelScale'").length - 1, 1, 'labelScale yalniz bu satirda');
});

// ================================================================ metin ve gizlilik

test('textsize.js metinleri: iki dil dolu, em dash yok, Ctrl ve Cmd birlikte (K-25), yalniz bu tarayici', () => {
  const src = read('public/js/textsize.js');
  const pairs = [...src.matchAll(/t\('((?:\\.|[^'\\])*)',\s*'((?:\\.|[^'\\])*)'\)/g)];
  assert.ok(pairs.length >= 14, `ciftler ${pairs.length}`);
  for (const [, tr, en] of pairs) {
    assert.ok(tr.trim() && en.trim(), `${tr} / ${en}`);
    assert.ok(!tr.includes('\u2014') && !en.includes('\u2014'), `em dash: ${tr}`);
  }
  assert.ok(pairs.some(([, tr, en]) => tr.includes('Ctrl + ya da Cmd +') && en.includes('Ctrl + or Cmd +')));
  assert.ok(pairs.some(([, tr]) => tr === 'Yazı boyutu…'));
  assert.ok(pairs.some(([, tr]) => tr === 'Varsayılana dön'));
  assert.ok(pairs.some(([, tr]) => /Yalnız bu tarayıcıda/.test(tr)));
});

test('SPEC 8.8: textsize.js sunucuya istek atmaz (api.js, fetch, soket ve op yok)', () => {
  const src = read('public/js/textsize.js');
  assert.doesNotMatch(src, /from '\.\/api\.js'/);
  assert.doesNotMatch(src, /\bfetch\(|\bop\(|socket|XMLHttpRequest|sendBeacon|WebSocket/);
});
