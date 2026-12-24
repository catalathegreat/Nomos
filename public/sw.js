// Zorby Map: kurgusal Model BM kriz haritasi. Bildirim iscisi (v19 bildirim kolu); zararsiz arayuz kodu.
// Tek isi: yeni bulten icin sistem bildirimi gostermek ve bildirime tiklaninca uygulama sekmesini one getirmek.
// Android Chrome sayfadan `new Notification` acmaz; bildirim bir service worker kaydindan gosterilmelidir.
// Bilerek YOK: fetch dinleyicisi (istekler yakalanmaz, sayfa her zaman sunucudan gelir), onbellek, push aboneligi, depo.
// Sayfa (public/js/notify.js) bu dosyayi yalniz kullanici sistem bildirimine izin verdiyse kaydeder.
'use strict';

const TITLE_MAX = 120;
const BODY_MAX = 300;
const TAG_MAX = 80;
const ID_MAX = 64;

const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');

// Sayfadan gelen secenekler: yalniz bilinen alanlar, turu ve boyu denetlenerek
function cleanOptions(raw, clientId) {
  const o = raw && typeof raw === 'object' ? raw : {};
  const out = { body: str(o.body, BODY_MAX) };
  const tag = str(o.tag, TAG_MAX);
  if (tag) {
    out.tag = tag;
    if (o.renotify === true) out.renotify = true;
  }
  const lang = str(o.lang, 8);
  if (lang) out.lang = lang;
  if (Array.isArray(o.vibrate)) {
    const v = o.vibrate.slice(0, 6).filter((x) => typeof x === 'number' && x >= 0 && x <= 1000);
    if (v.length) out.vibrate = v;
  }
  const d = o.data && typeof o.data === 'object' ? o.data : {};
  out.data = { bulletinId: str(d.bulletinId, ID_MAX), sessionId: str(d.sessionId, ID_MAX), clientId: str(clientId, 128) };
  return out;
}

function sameOrigin(c) {
  try { return new URL(c.url).origin === self.location.origin; } catch { return false; }
}

const windows = () => self.clients.matchAll({ type: 'window', includeUncontrolled: true });

self.addEventListener('install', () => { self.skipWaiting(); });
self.addEventListener('activate', (event) => { event.waitUntil(self.clients.claim()); });

self.addEventListener('message', (event) => {
  const msg = event.data;
  if (!msg || typeof msg !== 'object' || msg.type !== 'zorby:notify') return;
  const from = event.source && typeof event.source.id === 'string' ? event.source.id : '';
  event.waitUntil((async () => {
    // Kullanici uygulamanin bir sekmesine bakiyorsa sistem bildirimi gereksiz (ses ve sayfa ici bildirim yeter)
    const list = (await windows()).filter(sameOrigin);
    if (list.some((c) => c.focused === true && c.visibilityState === 'visible')) return;
    await self.registration.showNotification(str(msg.title, TITLE_MAX) || 'Zorby Map', cleanOptions(msg.options, from));
  })());
});

self.addEventListener('notificationclick', (event) => {
  const n = event.notification;
  const data = n && n.data && typeof n.data === 'object' ? n.data : {};
  if (n && typeof n.close === 'function') n.close();
  event.waitUntil((async () => {
    const list = (await windows()).filter(sameOrigin);
    const target = list.find((c) => data.clientId && c.id === data.clientId)
      || list.find((c) => c.visibilityState === 'visible')
      || list[0];
    if (!target) {
      if (self.clients.openWindow) await self.clients.openWindow('/');
      return;
    }
    try { await target.focus(); } catch { /* odak izni yok: mesaj yine gider */ }
    target.postMessage({ type: 'zorby:open-bulletin', bulletinId: str(data.bulletinId, ID_MAX), sessionId: str(data.sessionId, ID_MAX) });
  })());
});
