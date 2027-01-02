// Zorby Map: kurgusal Model BM kriz haritasi. SPEC-v17 6 (kol D): cevrimdisi altligin baglantilari. Zararsiz arayuz
// kodu. map.js sahte DOM ile ice aktarilir: PANES.zLand, BASEMAPS sonundaki iki giris, grup; kaynak sozlesmeleri:
// map.js'teki kucuk kancalar, gri doseme isareti, "Oturum varsayılanı yap" pasifligi, CSP degismedi, iki dilli metin,
// em dash yok, CSS degiskenleri, satir sonlari.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';

const ROOT = new URL('../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});
const raw = (rel) => fs.readFileSync(new URL(rel, ROOT), 'utf8');
const read = (rel) => raw(rel).replace(/\r\n/g, '\n');
// v19: countries.js bolundu; giris dosyasi ve sekiz countries-*.js modulu birlikte sinanir
const COUNTRIES_FILES = ['countries', 'countries-core', 'countries-geo', 'countries-draft', 'countries-labels', 'countries-border',
  'countries-transfer', 'countries-splitmerge', 'countries-capitals'].map((n) => `public/js/${n}.js`);
function memoryStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } };
}
globalThis.localStorage = memoryStorage();
globalThis.localStorage.setItem('zorby.lang', 'tr');
globalThis.sessionStorage = memoryStorage();
globalThis.window = globalThis;
globalThis.addEventListener = () => {};
globalThis.removeEventListener = () => {};
globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({}) });
globalThis.document = {
  documentElement: {},
  body: { classList: { contains: () => false, add() {}, remove() {}, toggle() {} }, dataset: {} },
  addEventListener() {}, removeEventListener() {}, querySelector: () => null, getElementById: () => null,
  createElement: () => ({ style: {}, classList: { add() {} }, setAttribute() {}, append() {} }),
};

const { PANES, BASEMAPS } = await import('../public/js/map.js');
const { CSP_POLICY } = await import('../server/index.js');
const NEW_FILES = ['public/js/tile-health.js', 'public/js/offline-base.js', 'public/js/basemap-fallback.js', 'public/css/offline-base.css'];

test('PANES.zLand 250: Leaflet tilePane (200) ustu, zCountries alti; etkilesimsiz bolme', () => {
  assert.equal(PANES.zLand, 250);
  assert.ok(PANES.zLand > 200 && PANES.zLand < PANES.zCountries);
  const m = read('public/js/map.js');
  assert.match(m, /const NON_INTERACTIVE_PANES = new Set\(\['zLabelTiles', 'zPlaces', 'zLand'\]\);/);
});

test('BASEMAPS: iki cevrimdisi giris sonda, temaya bagli cift, kendi grubu; doseme adresi yok', () => {
  const keys = Object.keys(BASEMAPS);
  assert.deepEqual(keys.slice(-2), ['offline-dark', 'offline-light']);
  const d = BASEMAPS['offline-dark']; const l = BASEMAPS['offline-light'];
  assert.equal(d.group, 'offline'); assert.equal(l.group, 'offline');
  assert.equal(d.offline, true); assert.equal(l.offline, true);
  assert.equal(!!d.light, false); assert.equal(l.light, true);
  assert.equal(d.labels, false); assert.equal(l.labels, false, 'yerlesim adlari (yerel) acik kalir');
  assert.equal(d.borders, undefined, 'kendi siniri yok: uyari notu cikmaz');
  assert.match(d.label, /^Çevrimdışı sade/); assert.match(d.labelEn, /^Offline plain/);
  for (const def of [d, l]) {
    assert.match(def.sub, /İnternet istemez, yalnız kara ve deniz/);
    assert.match(def.subEn, /No internet needed; land and sea only/);
    assert.match(def.swatch, /^linear-gradient\(/, 'onizleme CSS gradyani, dis resim yok');
  }
  const m = read('public/js/map.js');
  assert.match(m, /\['offline', 'Çevrimdışı: internet istemez', 'Offline: no internet needed'\],/);
  const block = m.slice(m.indexOf("'offline-dark': {"), m.indexOf('const BASEMAP_GROUPS'));
  assert.equal(/https?:|tileLayer/.test(block), false, 'doseme katmani kurmaz');
  assert.match(block, /base: \(\) => offlineBaseLayers\('dark'\)/);
  assert.match(block, /base: \(\) => offlineBaseLayers\('light'\)/);
});

test('map.js kancalari: setBasemap gerekce alir, denetleyiciden gecer, izlemeyi baslatir; gri doseme isaretlenir', () => {
  const m = read('public/js/map.js');
  assert.match(m, /export async function setBasemap\(key, \{ persist = true, quiet = false, reason = persist \? 'user' : 'auto' \} = \{\}\)/);
  const sb = m.slice(m.indexOf('export async function setBasemap'), m.indexOf('function applyLabels()'));
  assert.match(sb, /key = fallback\.resolve\(key, reason\);/);
  assert.match(sb, /fallback\.watch\(baseLayers, key\);/);
  assert.ok(sb.indexOf('fallback.resolve') < sb.indexOf('def.base()'), 'cozulen anahtarin katmanlari kurulur');
  // Leaflet ilk tileloadstart olaylarini addTo icinde eszamanli atar: izleme eklemeden once kurulmali (tarayicida
  // bulundu; sonra kurulunca askidaki dosemede stall hic tetiklenmiyordu)
  assert.ok(sb.indexOf('fallback.watch(baseLayers, key);') < sb.indexOf('l.addTo(mapRef)'), 'izleme addTo oncesi');
  assert.match(sb, /if \(persist\) lsSet\(LS_BASEMAP, key\);/);
  assert.match(m, /if \(isEsriPlaceholder\(e\.tile\)\) \{ e\.tile\.style\.visibility = 'hidden'; e\.tile\.dataset\.zmEmpty = '1'; \}/);
  // "Temaya gore otomatik" kullanici secimidir
  assert.match(m, /await setBasemap\(sessionChoice\(\) \|\| themeBasemap\(\), \{ persist: false, reason: 'user' \}\);/);
  assert.match(m, /import \{ createFallbackController, sessionDefaultState \} from '\.\/basemap-fallback\.js';/);
  assert.match(m, /import \{ offlineBaseLayers \} from '\.\/offline-base\.js';/);
  assert.equal(/import[^;]*countries\.js/.test(m), false, 'map.js countries.js\'i duragan ice aktarmaz');
});

test('"Oturum varsayılanı yap" gecici durumda pasif, nedeni gorunur ve ekran okuyucuda', () => {
  const m = read('public/js/map.js');
  const adm = m.slice(m.indexOf("if (isAdminNow) {"), m.indexOf('// ---------------------------------------------------------------- durum cubugu'));
  assert.match(adm, /const sd = sessionDefaultState\(fallback\.isActive\(\)\);/);
  assert.match(adm, /disabled: sd\.disabled,/);
  assert.match(adm, /'aria-describedby': sd\.disabled \? 'zm-bm-sd-hint' : undefined,/);
  assert.match(adm, /if \(sd\.disabled\) box\.append\(el\('p#zm-bm-sd-hint\.menu-note', \{\}, sd\.hint\)\);/);
});

test('CSP degismedi: yeni dis kaynak yok', () => {
  assert.match(CSP_POLICY, /connect-src 'self'(;|$)/);
  for (const f of NEW_FILES) assert.equal(/https?:\/\//.test(read(f)), false, `${f} dis adres icermez`);
});

test('yeni dosyalar: baglam notu, em dash yok, her t( iki dizgi, ASCII disi yalniz Turkce harf', () => {
  for (const f of NEW_FILES) {
    const s = read(f);
    assert.match(s.split('\n')[0], /^(\/\/|\/\*) Zorby Map: kurgusal Model BM kriz haritasi\./, f);
    assert.equal(s.includes('—'), false, `${f} em dash`);
    assert.equal(raw(f).includes('\r\n'), false, `${f} LF`);
  }
  for (const f of NEW_FILES.filter((x) => x.endsWith('.js'))) {
    const s = read(f);
    const calls = s.match(/\bt\(\s*'[^']*'\s*(,\s*'[^']*')?/g) || [];
    for (const c of calls) assert.match(c, /,\s*'/, `${f}: ${c}`);
  }
  for (const f of ['public/js/map.js', ...COUNTRIES_FILES, 'public/js/printmap.js']) {
    const s = read(f);
    const added = s.slice(s.indexOf("'offline-dark'") >= 0 ? s.indexOf("'offline-dark'") : 0);
    assert.equal(added.includes('—'), false, f);
  }
});

test('offline-base.css: dort degisken, deniz zemini harita kabinda, bildirim, hareket azaltma', () => {
  const c = read('public/css/offline-base.css');
  assert.match(c.split('\n')[0], /^\/\* Zorby Map: kurgusal Model BM kriz haritasi\. /);
  for (const v of ['--zm-off-dark-sea', '--zm-off-dark-land', '--zm-off-light-sea', '--zm-off-light-land']) assert.match(c, new RegExp(`${v}: #[0-9a-f]{6};`));
  assert.match(c, /body\[data-basemap="offline-dark"\] #map[^{]*\{[^}]*background: var\(--zm-off-dark-sea\)/);
  assert.match(c, /body\[data-basemap="offline-light"\] #map[^{]*\{[^}]*background: var\(--zm-off-light-sea\)/);
  assert.match(c, /\.zm-bm-fallback/);
  assert.match(c, /prefers-reduced-motion: reduce/);
  assert.equal(/url\(/.test(c), false, 'dis resim yok');
});

test('satir sonlari korundu: map.js CRLF, countries.js ve printmap.js LF', () => {
  const m = raw('public/js/map.js');
  assert.equal(m.split('\r\n').length - 1, m.split('\n').length - 1, 'map.js tamamen CRLF');
  for (const f of [...COUNTRIES_FILES, 'public/js/printmap.js']) assert.equal(raw(f).includes('\r\n'), false, f);
});
