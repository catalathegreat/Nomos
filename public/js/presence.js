// Zorby Map: kurgusal Model BM kriz haritasi. Kriz ekibinde "kim duzenliyor" (SPEC-v16 5, kol C).
// Yalniz haber verir; yazma kilidi yok. Olaylar api.js staffEmit / store 'presence:*'. Zararsiz arayuz kodu.
//
// Gonderme: store.selectedItemIds() (tek ogede [id], cokluda kume) 250 ms geciktirilip presence:select ile gider;
// taraf gozunde ve sunumda [] gider. Her baglantida ilk tam durumdan sonra secim yeniden yollanir (sunucu ilk olaya
// anlik goruntuyle yanit verir). Delege ve gozlemci istemcisi hicbir sey gondermez.
// Gorunum: oteki Kriz Masasi sekmelerinin secimi haritada notr yonga (kendi bolmesi zPresence, render.js'e dokunmaz)
// ve sag panelin tepesindeki #presence-note satiri. Ad kullanici icerigidir: yalniz textContent ile yazilir. Renk
// kullanilmaz (profil rengi yok). Taraf gozunde, sunumda ve baglanti yokken yonga ve satir yok.

import { pick } from '/shared/i18n.js';
import { isAdmin } from '/shared/visibility.js';
import {
  PRESENCE_IDS_MAX, PRESENCE_SEND_DEBOUNCE_MS, sameIds, presenceByItem, presencePeople, presenceChipText,
  presenceNoteText,
} from '/shared/presence.js';
import { labelPoint, predictedGeometry, seenLatLng } from './render.js';
import { renderIcon } from './icons.js';
import { staffEmit } from './api.js';
import { itemShift, drawGeomOf } from './view-copy.js';

export const PRESENCE_PANE = 'zPresence';
export const PRESENCE_PANE_Z = 640; // oge etiketlerinin (620) ustu, olcum araclarinin (700) alti

// Yonganin yeri: { lat, lng, up } (up: noktanin kac piksel ustunde biter). Ogenin kendi etiketini ve rozetlerini
// ortmesin diye ture gore: isaretin ikonunun (kademe rozetinin ve karargah bayraginin) ustu, metin etiketinin ustu, alan ve cizgide
// etiket noktasinin (durum rozeti, devlet adi) ustu, dairede "+" isaretinin ustu. Bozuk geometride null.
export function chipAnchor(item) {
  const g = item && item.geometry;
  if (!g || !Array.isArray(g.coordinates)) return null;
  let p = null;
  let up = 10;
  try {
    switch (item.type) {
      case 'marker': {
        p = g.coordinates;
        const r = renderIcon(item.icon, { status: item.status });
        const ay = Number.isFinite(r && r.ay) ? r.ay : 18;
        const ech = r && typeof r.html === 'string' && r.html.includes('zm-ic-ech') ? 14 : 0;
        // SPEC-v32 duzeltme 3 R2: karargah bayragi ikonun ustune tasar (icons.js hqFlagGeom, box.top < 0); yonga onun da ustunde
        const flag = r && r.hq && r.hq.box ? Math.ceil(-r.hq.box.top) : 0;
        up = ay + Math.max(ech, flag) + 3;
        break;
      }
      case 'label': {
        p = g.coordinates;
        const fs = Math.min(72, Math.max(8, Number(item.style && item.style.fontSize) || 14));
        up = Math.round(fs * 0.58 + 5);
        break;
      }
      case 'circle':
        p = g.coordinates;
        up = 10;
        break;
      case 'polygon':
        p = labelPoint(drawGeomOf(g)); // SPEC-v30: kesik bicimli cokgende dikissiz cizimin etiket noktasi
        up = 12;
        break;
      default:
        p = labelPoint(g);
        up = 12;
    }
  } catch {
    return null;
  }
  if (!Array.isArray(p) || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) return null;
  return { lat: p[1], lng: p[0], up };
}

// Gorunen ad (kullanici icerigi; cagiran textContent ile yazar)
function profileName(p) {
  return (p && (pick(p, 'displayName') || p.username)) || '?';
}

// opts: { L, doc, setTimer, clearTimer, debounceMs, emit } (testler sahtesini verir; emit varsayilan api.js staffEmit;
// main.js baglamindaki api nesnesi REST yardimcilaridir, soket degil). Doner: denetleyici (testler icin).
export function createPresenceClient(ctx, opts = {}) {
  const { store, map } = ctx;
  const emit = typeof opts.emit === 'function' ? opts.emit : staffEmit;
  const L = opts.L || globalThis.L;
  const doc = opts.doc || globalThis.document;
  const setTimer = opts.setTimer || ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = opts.clearTimer || ((h) => clearTimeout(h));
  const debounceMs = Number.isFinite(opts.debounceMs) ? opts.debounceMs : PRESENCE_SEND_DEBOUNCE_MS;

  const remote = new Map(); // key -> { profileId, ids }
  let myKey = null;
  let lastSent = null; // bu baglantida en son gonderilen dizi (null: henuz yok)
  let sentThisConn = false;
  let timer = null;
  let pendingForce = false;
  let lastNote = null;
  let chipSig = '';
  const dragAt = new Map(); // SPEC-v33 3.4: elde suruklenen isaretin son cizim konumu (item:drag)
  const dragEnded = new Set();

  if (map && typeof map.getPane === 'function' && !map.getPane(PRESENCE_PANE)) {
    const pane = map.createPane(PRESENCE_PANE);
    pane.style.zIndex = String(PRESENCE_PANE_Z);
    pane.style.pointerEvents = 'none';
  }
  const group = L.layerGroup();
  if (map) group.addTo(map);

  const active = () => store.isAdmin() && !store.isViewingAs();
  const profileOf = (pid) => (store.raw.profiles || []).find((p) => p && p.id === pid) || null;
  const nameOf = (pid) => profileName(profileOf(pid));

  function desired() {
    return active() ? store.selectedItemIds().slice(0, PRESENCE_IDS_MAX) : [];
  }

  function send(force) {
    if (!store.connected || !store.isAdmin()) return;
    const ids = desired();
    if (!force && lastSent && sameIds(ids, lastSent)) return;
    lastSent = ids;
    emit('presence:select', { ids });
  }

  function schedule(force = false) {
    if (!store.isAdmin()) return;
    if (force) pendingForce = true;
    if (timer) clearTimer(timer);
    timer = setTimer(() => {
      timer = null;
      const f = pendingForce;
      pendingForce = false;
      send(f);
    }, debounceMs);
  }

  function byItemNow(v) {
    if (!active() || !store.connected || !remote.size) return new Map();
    const me = store.raw.me;
    const entries = [...remote].map(([key, e]) => ({ key, profileId: e.profileId, ids: e.ids }));
    return presenceByItem(entries, {
      myKey,
      meId: me ? me.id : null,
      showProfile: (pid) => { const p = profileOf(pid); return !!p && isAdmin(p); },
      exists: (id) => v.itemsById.has(id),
    });
  }

  function chipEl(text, count, up) {
    const pill = doc.createElement('span');
    pill.className = 'zm-presence-pill';
    pill.setAttribute('aria-hidden', 'true');
    pill.style.transform = `translate(-50%, calc(-100% - ${up}px))`;
    const ico = doc.createElement('span');
    ico.className = 'zm-presence-ico';
    const name = doc.createElement('span');
    name.className = 'zm-presence-name';
    name.textContent = text;
    const num = doc.createElement('span');
    num.className = 'zm-presence-count';
    num.textContent = String(count);
    pill.append(ico, name, num);
    return pill;
  }

  function drawChips(byItem, v) {
    const list = [];
    for (const [id, who] of byItem) {
      const item = v.itemsById.get(id);
      if (!item || (typeof store.isLayerShown === 'function' && !store.isLayerShown(item.layerId))) continue;
      // SPEC-v33 3.5: iyimser coklu tasimada tahmin edilen yer
      const pg = predictedGeometry(id);
      const src = pg ? { ...item, geometry: pg } : item;
      const at0 = chipAnchor(src);
      if (!at0) continue;
      // SPEC-v30: yonga ogenin cizildigi dunya kopyasinda (render.js ile ayni kaydirma)
      const s = map ? itemShift(map, src) : 0;
      // SPEC-v33 3.4: elde suruklenen isaretin yongasi ikonun cizim konumunda (arada yeniden cizim olsa da)
      const da = dragAt.get(id);
      const own = s ? { ...at0, lng: at0.lng + s } : at0;
      const seen = da || seenLatLng(id, own); // yan yana acilmis ikonun ustunde
      const at = seen === own ? own : { ...at0, lat: seen.lat, lng: seen.lng };
      list.push({ id, at, text: presenceChipText(who, nameOf), count: presencePeople(who).count });
    }
    const sig = JSON.stringify(list.map((c) => [c.id, c.at.lat, c.at.lng, c.at.up, c.text, c.count]));
    if (sig === chipSig) return;
    chipSig = sig;
    group.clearLayers();
    for (const c of list) {
      const icon = L.divIcon({ className: 'zm-presence-chip zm-noprint', html: chipEl(c.text, c.count, c.at.up), iconSize: [0, 0] });
      const m = L.marker([c.at.lat, c.at.lng], { pane: PRESENCE_PANE, icon, interactive: false, keyboard: false, pmIgnore: true, snapIgnore: true });
      m.zmPresenceId = c.id;
      m.on('add', () => { const el = m.getElement && m.getElement(); if (el) el.setAttribute('aria-hidden', 'true'); });
      group.addLayer(m);
    }
  }

  // Not satiri: yalniz metin degisince yazilir (ekran okuyucu ayni metni yeniden duyurmaz)
  function drawNote(byItem) {
    const el = doc && typeof doc.getElementById === 'function' ? doc.getElementById('presence-note') : null;
    const text = active() && store.connected ? presenceNoteText(store.selectedItemIds(), byItem, nameOf) : '';
    if (text === lastNote || !el) return;
    lastNote = text;
    el.textContent = text;
    el.hidden = !text;
  }

  function render() {
    const v = store.view();
    const byItem = byItemNow(v);
    drawChips(byItem, v);
    drawNote(byItem);
  }

  function clearRemote() {
    remote.clear();
    myKey = null;
  }

  const isIdList = (ids) => Array.isArray(ids) && ids.every((x) => typeof x === 'string');

  const offs = [
    store.on('selection', () => { schedule(); render(); }),
    store.on('multiSelection', () => { schedule(); render(); }),
    store.on('viewAs', () => { schedule(); render(); }),
    // sunumdan cikista zorla: sunucu sunum suresince kacirilan secimler icin anlik goruntu yollar
    store.on('presenting', () => { schedule(true); render(); }),
    store.on('layerToggle', () => render()),
    store.on('connection', (c) => {
      if (!c) {
        if (timer) { clearTimer(timer); timer = null; }
        pendingForce = false;
        lastSent = null;
        sentThisConn = false;
        clearRemote();
      }
      render();
    }),
    store.on('change', (d) => {
      for (const id of dragEnded) dragAt.delete(id); // birakisin yankisi: yonga saklanan (yeni) yerden
      dragEnded.clear();
      // her baglantida ilk tam durumdan sonra secim yeniden yollanir (soket artik sunucuda hazir)
      if (d && d.full && store.connected && store.isAdmin() && !sentThisConn) {
        sentThisConn = true;
        schedule(true);
      }
      render();
    }),
    store.on('presence:snapshot', (m) => {
      const data = m && m.data;
      if (!data || typeof data !== 'object') return;
      clearRemote();
      myKey = typeof data.you === 'string' ? data.you : null;
      for (const e of Array.isArray(data.entries) ? data.entries : []) {
        if (!e || typeof e.key !== 'string' || e.key === myKey || typeof e.profileId !== 'string' || !isIdList(e.ids) || !e.ids.length) continue;
        remote.set(e.key, { profileId: e.profileId, ids: e.ids.slice(0, PRESENCE_IDS_MAX) });
      }
      render();
    }),
    store.on('items:predicted', () => render()),
    store.on('markers:spread', () => render()),
    // SPEC-v33 3.4: isaret ya da metin surukleniyorken yongasi ikonun cizim konumuna gider (yonganin noktasi ikonun noktasi,
    // chipAnchor); ret ya da kesilmede (revert) saklanan yere yeniden cizilir
    store.on('item:drag', (d) => {
      if (!d || typeof d.id !== 'string') return;
      if (d.phase === 'revert') { dragAt.delete(d.id); dragEnded.delete(d.id); chipSig = ''; render(); return; }
      if (d.phase === 'end') { dragEnded.add(d.id); return; } // yanki (change) gelene kadar birakilan yerde
      if (d.phase !== 'move' || !Number.isFinite(d.lat) || !Number.isFinite(d.lng)) return;
      dragAt.set(d.id, { lat: d.lat, lng: d.lng });
      if (typeof group.eachLayer === 'function') group.eachLayer((l) => { if (l.zmPresenceId === d.id) l.setLatLng([d.lat, d.lng]); });
    }),
    store.on('presence:update', (m) => {
      const u = m && m.data;
      if (!u || typeof u.key !== 'string' || u.key === myKey || typeof u.profileId !== 'string' || !isIdList(u.ids)) return;
      if (!u.ids.length) remote.delete(u.key);
      else remote.set(u.key, { profileId: u.profileId, ids: u.ids.slice(0, PRESENCE_IDS_MAX) });
      render();
    }),
  ];

  // SPEC-v30: gorunum 180'i asinca yonga ogeyle birlikte yeni kopyaya gecer (imza ayniysa is yok)
  const onMove = () => render();
  if (map && typeof map.on === 'function') map.on('moveend', onMove);

  // Modul tam durumdan sonra yuklenir: baglanti zaten kuruluysa secimi simdi yolla
  if (store.connected && store.isAdmin() && store.raw.me) {
    sentThisConn = true;
    schedule(true);
  }
  render();

  return {
    remote,
    group,
    get myKey() { return myKey; },
    get lastSent() { return lastSent; },
    render,
    destroy() {
      offs.forEach((off) => off());
      if (map && typeof map.off === 'function') map.off('moveend', onMove);
      if (timer) clearTimer(timer);
      group.clearLayers();
    },
  };
}

export function initPresence(ctx) {
  if (!ctx || !ctx.store || !ctx.map || !globalThis.L) return;
  createPresenceClient(ctx);
}
