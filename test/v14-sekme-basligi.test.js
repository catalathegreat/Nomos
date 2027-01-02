// SPEC-v14 4.2: sekme basligi "(N) Komite adi · Zorby Map" (public/js/doctitle.js). Kurgusal Model BM kriz haritasi
// oyunu; zararsiz arayuz kodu. Sayinin tek kaynagi Gelismeler rozetidir: panel store.emit('unreadCount', n) yayar,
// doctitle.js dinler. Sunumda sayi yok, giris ekraninda yalniz "Zorby Map". document.title'a yalniz doctitle.js yazar.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import { mainAll } from './main-kaynak.js';

const ROOT = new URL('../', import.meta.url);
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
globalThis.sessionStorage = memoryStorage();
globalThis.window = globalThis;
globalThis.addEventListener = () => {};

// sahte belge: basligin kac kez yazildigi sayilir (ayni deger yeniden yazilmaz)
let writes = 0;
let title = 'Zorby Map';
globalThis.document = {
  documentElement: {},
  get title() { return title; },
  set title(v) { writes++; title = String(v); },
};

const { titleText, setDocTitle } = await import('../public/js/doctitle.js');
const { store } = await import('../public/js/store.js');

test('titleText: giris ekrani, temel bicim, sayi, 99+ ve sunum', () => {
  assert.equal(titleText({ inApp: false, name: 'Lübnan Krizi', count: 5 }), 'Zorby Map');
  assert.equal(titleText({ inApp: true, name: 'Lübnan Krizi', count: 0 }), 'Lübnan Krizi · Zorby Map');
  assert.equal(titleText({ inApp: true, name: 'Lübnan Krizi', count: 2 }), '(2) Lübnan Krizi · Zorby Map');
  assert.equal(titleText({ inApp: true, name: 'Lübnan Krizi', count: 99 }), '(99) Lübnan Krizi · Zorby Map');
  assert.equal(titleText({ inApp: true, name: 'Lübnan Krizi', count: 100 }), '(99+) Lübnan Krizi · Zorby Map');
  assert.equal(titleText({ inApp: true, name: 'Lübnan Krizi', count: 7, presenting: true }), 'Lübnan Krizi · Zorby Map');
  assert.equal(titleText({ inApp: true, name: '', count: 3 }), '(3) Zorby Map');
  assert.equal(titleText({ inApp: true, name: '', count: 0 }), 'Zorby Map');
  for (const bad of [-1, NaN, '3', null, undefined, Infinity]) {
    assert.equal(titleText({ inApp: true, name: 'A', count: bad }), 'A · Zorby Map', `sayi degil: ${String(bad)}`);
  }
  assert.equal(titleText({ inApp: true, name: 'A', count: 2.7 }), '(2) A · Zorby Map');
});

test('setDocTitle parcalari birlestirir; store "unreadCount" olayi sayiyi yazar; sunumda sayi yok; ayni deger yeniden yazilmaz', () => {
  setDocTitle({ inApp: true, name: 'Lübnan Krizi' });
  assert.equal(document.title, 'Lübnan Krizi · Zorby Map');
  store.emit('unreadCount', 2);
  assert.equal(document.title, '(2) Lübnan Krizi · Zorby Map');
  const before = writes;
  store.emit('unreadCount', 2);
  setDocTitle({ name: 'Lübnan Krizi' });
  assert.equal(writes, before, 'degismeyen baslik yeniden yazilmaz');
  // sunum acilinca sayi kalkar, kapaninca geri gelir
  store.emit('presenting', true);
  assert.equal(document.title, 'Lübnan Krizi · Zorby Map');
  store.emit('unreadCount', 4);
  assert.equal(document.title, 'Lübnan Krizi · Zorby Map');
  store.emit('presenting', false);
  assert.equal(document.title, '(4) Lübnan Krizi · Zorby Map');
  // ad degisince sayi korunur
  setDocTitle({ inApp: true, name: 'Yeni Ad' });
  assert.equal(document.title, '(4) Yeni Ad · Zorby Map');
  // giris ekrani: yalniz uygulama adi, sayi sifirlanir
  setDocTitle({ inApp: false, count: 0 });
  assert.equal(document.title, 'Zorby Map');
  setDocTitle({ inApp: true, name: 'Yeni Ad' });
  assert.equal(document.title, 'Yeni Ad · Zorby Map');
});

test('kaynak: main.js document.title atamasi kalmadi, iki yer setDocTitle cagirir; doctitle.js unreadCount dinler', () => {
  const main = mainAll(read); // v19: olumsuz iddia butun bolme dosyalarinda; renderLanding main-landing.js, updateTopbar main-topbar.js
  assert.doesNotMatch(main, /document\.title\s*=/);
  assert.match(read('public/js/main-landing.js'), /function renderLanding[\s\S]{0,400}setDocTitle\(\{ inApp: false, count: 0 \}\)/);
  assert.match(read('public/js/main-topbar.js'), /function updateTopbar\(\) \{[\s\S]{0,400}setDocTitle\(\{ inApp: true, name: pick\(v\.session, 'name'\) \}\)/);
  const dt = read('public/js/doctitle.js');
  assert.match(dt, /store\.on\('unreadCount'/);
  assert.match(dt, /store\.on\('presenting'/);
});
