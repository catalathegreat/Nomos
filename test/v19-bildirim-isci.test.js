// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). v19 bildirim kolu: public/sw.js service
// worker'i, vm icinde sahte `self` ve `clients` ile. Isci yalniz bildirim gosterir ve bildirime tiklaninca uygulama
// sekmesini one getirir; onbellek tutmaz, istekleri yakalamaz (fetch dinleyicisi yok).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const ROOT = new URL('../', import.meta.url);
const SRC = fs.readFileSync(new URL('public/sw.js', ROOT), 'utf8');

function worker({ clients = [] } = {}) {
  const listeners = {};
  const shown = [];
  const opened = [];
  let skipped = 0;
  let claimed = 0;
  const self = {
    location: { origin: 'https://ornek.trycloudflare.com', href: 'https://ornek.trycloudflare.com/sw.js' },
    addEventListener(ev, fn) { (listeners[ev] ||= []).push(fn); },
    skipWaiting() { skipped++; return Promise.resolve(); },
    // vm baglaminin nesneleri baska bir alemden: karsilastirmadan once JSON ile bu aleme alinir
    registration: { showNotification: async (title, opts) => { shown.push({ title, opts: JSON.parse(JSON.stringify(opts)) }); } },
    clients: {
      matchAll: async (o) => { assert.equal(JSON.stringify(o), JSON.stringify({ type: 'window', includeUncontrolled: true })); return clients; },
      claim: async () => { claimed++; },
      openWindow: async (url) => { opened.push(url); return null; },
    },
  };
  const ctx = vm.createContext({ self, URL, console, Promise, Array, String, Number, JSON, Object });
  vm.runInContext(SRC, ctx, { filename: 'sw.js' });
  const fire = async (ev, props) => {
    const waits = [];
    const e = { ...props, waitUntil: (p) => waits.push(p) };
    for (const fn of listeners[ev] || []) fn(e);
    await Promise.all(waits);
    return e;
  };
  return { self, listeners, shown, opened, fire, counts: () => ({ skipped, claimed }) };
}

const client = (id, { focused = false, visibilityState = 'hidden', url = 'https://ornek.trycloudflare.com/' } = {}) => {
  const c = { id, focused, visibilityState, url, posted: [], focusedCalls: 0 };
  c.focus = async () => { c.focusedCalls++; return c; };
  c.postMessage = (m) => { c.posted.push(JSON.parse(JSON.stringify(m))); };
  return c;
};

test('isci kaynagi: fetch dinleyicisi, onbellek ve ice aktarma yok; baglam notu ve em dash yok', () => {
  assert.match(SRC.split('\n')[0], /^\/\/ Zorby Map: kurgusal Model BM kriz haritasi\. /);
  assert.equal(/addEventListener\(\s*['"]fetch['"]/.test(SRC), false, 'fetch yakalanmaz');
  assert.equal(/\bcaches\b|CacheStorage|importScripts|indexedDB/.test(SRC), false, 'onbellek ve depo yok');
  assert.equal(/fetch\(/.test(SRC), false, 'isci aga cikmaz');
  assert.equal(SRC.includes('—'), false);
  const w = worker();
  assert.deepEqual(Object.keys(w.listeners).sort(), ['activate', 'install', 'message', 'notificationclick']);
});

test('kurulum: bekleme yok, acik sekmeler hemen bagli', async () => {
  const w = worker();
  await w.fire('install', {});
  await w.fire('activate', {});
  assert.deepEqual(w.counts(), { skipped: 1, claimed: 1 });
});

test('mesaj: odakta bir uygulama sekmesi yoksa bildirim gosterilir; alanlar suzulur, gonderen sekme veriye yazilir', async () => {
  const sender = client('c_gonderen');
  const w = worker({ clients: [sender, client('c_oteki')] });
  await w.fire('message', {
    source: { id: 'c_gonderen' },
    data: {
      type: 'zorby:notify', title: 'Zorby Map · Konsey',
      options: {
        body: 'Yeni bülten var. Açmak için bildirime dokunun.', tag: 'zorby-bulletin-s_1', renotify: true, lang: 'tr',
        vibrate: [90, 70, 90], data: { bulletinId: 'bn_abcdef', sessionId: 's_1', fazla: 'x' }, icon: 'https://baska.site/x.png',
        actions: [{ action: 'x', title: 'y' }],
      },
    },
  });
  assert.equal(w.shown.length, 1);
  const { title, opts } = w.shown[0];
  assert.equal(title, 'Zorby Map · Konsey');
  assert.deepEqual(opts, {
    body: 'Yeni bülten var. Açmak için bildirime dokunun.', tag: 'zorby-bulletin-s_1', renotify: true, lang: 'tr',
    vibrate: [90, 70, 90], data: { bulletinId: 'bn_abcdef', sessionId: 's_1', clientId: 'c_gonderen' },
  });
  // uzun alanlar kirpilir, tur disi degerler atilir
  await w.fire('message', { source: null, data: { type: 'zorby:notify', title: 'x'.repeat(500), options: { body: 7, tag: {}, vibrate: ['a', 1e6], data: 'x' } } });
  const last = w.shown.at(-1);
  assert.ok(last.title.length <= 120);
  assert.deepEqual(last.opts, { body: '', data: { bulletinId: '', sessionId: '', clientId: '' } });
});

test('mesaj: kullanici uygulamaya bakiyorsa (odakli ve gorunur sekme) bildirim yok; baska tur mesaj yok sayilir', async () => {
  const w = worker({ clients: [client('c_1'), client('c_2', { focused: true, visibilityState: 'visible' })] });
  await w.fire('message', { source: { id: 'c_1' }, data: { type: 'zorby:notify', title: 'T', options: { body: 'B' } } });
  assert.equal(w.shown.length, 0);
  const w2 = worker({ clients: [] });
  await w2.fire('message', { source: null, data: { type: 'baska' } });
  await w2.fire('message', { source: null, data: null });
  assert.equal(w2.shown.length, 0);
});

test('bildirime tiklama: gonderen sekme one gelir ve bulteni acar; o yoksa gorunur ya da ilk uygulama sekmesi; hic yoksa yeni pencere', async () => {
  const closeLog = [];
  const notif = (data) => ({ data, close: () => closeLog.push(1) });
  const a = client('c_a');
  const b = client('c_b', { visibilityState: 'visible' });
  const yabanci = client('c_y', { url: 'https://baska.site/' });
  const w = worker({ clients: [yabanci, a, b] });
  await w.fire('notificationclick', { notification: notif({ bulletinId: 'bn_111111', sessionId: 's_1', clientId: 'c_a' }) });
  assert.equal(closeLog.length, 1);
  assert.equal(a.focusedCalls, 1);
  assert.deepEqual(a.posted, [{ type: 'zorby:open-bulletin', bulletinId: 'bn_111111', sessionId: 's_1' }]);
  assert.equal(b.posted.length, 0);
  // gonderen kapanmis: gorunur sekme
  await w.fire('notificationclick', { notification: notif({ bulletinId: 'bn_222222', sessionId: 's_1', clientId: 'c_gitti' }) });
  assert.equal(b.focusedCalls, 1);
  assert.equal(b.posted.at(-1).bulletinId, 'bn_222222');
  assert.equal(yabanci.posted.length, 0, 'baska kokene mesaj gitmez');
  // hic uygulama sekmesi yok
  const w2 = worker({ clients: [yabanci] });
  await w2.fire('notificationclick', { notification: notif(null) });
  assert.deepEqual(w2.opened, ['/']);
});
