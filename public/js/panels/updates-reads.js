// Gelismeler paneli, bulten okundu bilgisi (v19 okundu kolu). Kurgusal Model BM kriz haritasi; zararsiz arayuz kodu.
// panels/updates.js akisi cizerken bu dosyanin kancalarini cagirir; okundu olcutu ve metinler public/js/bulletin-reads.js,
// kayit bicimi shared/bulletin-reads.js.
//
// Kriz Masasi (kendi gozuyle): her kartin altinda "3/4 taraf okudu" ozeti; tiklaninca (details) taraf taraf durum ve
// saat. Okundu yamasi geldiginde akis bastan kurulmaz: yalniz bu satirlar yerinde tazelenir (acik ayrinti acik kalir,
// odak yerinde kalir). Bulteni gorebilen taraf yoksa (yalniz Kriz Masasi, delege profili yok) satir hic cizilmez.
// Taraf gozuyle bakarken, sunumda ve kayit onizlemesinde satir yoktur (panels/updates.js canWrite).
//
// Delege: kartlar IntersectionObserver ile izlenir; olcutu gecen kart 'bulletin:seen' ile sunucuya bildirilir. Delege
// arayuzunde okundu bilgisi hic gosterilmez (baskalarininki zaten gelmez). Gozlemci ve Kriz Masasi hicbir sey yollamaz.
// SPEC-v40 5 (D-08): ayni olcut bu tarayicinin okunmamis sayisini da dusurur (onRead); gozlemcide yalniz o is yapilir.
import { store } from '../store.js';
import { staffRequest } from '../api.js';
import { el, clear, fmtWhen } from '../ui.js';
import { svgIcon } from '../map.js';
import { partyReads } from '../party-count.js';
import { readSummary, countsAsReader } from '/shared/bulletin-reads.js';
import {
  createReadTracker, entryCountsVisible, READ_TIMING, readSummaryText, readRowName, readRowStatus,
} from '../bulletin-reads.js';

// ---------------------------------------------------------------- Kriz Masasi satiri

const hosts = new Map(); // bulten kimligi -> satir kabi (bu cizimdeki)
const parts = new WeakMap(); // kap -> { details, label, list }
const openIds = new Set(); // ayrintisi acik bultenler (yeniden cizimde korunur)

function paintHost(host, b) {
  const sum = readSummary(b, store.raw.profiles, store.raw.bulletinReads);
  host.hidden = !sum.total;
  if (!sum.total) { clear(host); parts.delete(host); return; }
  let p = parts.get(host);
  if (!p) {
    const label = el('span.upd-reads-label');
    const list = el('ul.upd-reads-list');
    const details = el('details.upd-reads', { open: openIds.has(b.id) },
      el('summary.upd-reads-sum', {}, svgIcon('eye'), label), list);
    details.addEventListener('toggle', () => { if (details.open) openIds.add(b.id); else openIds.delete(b.id); });
    clear(host);
    host.append(details);
    p = { details, label, list };
    parts.set(host, p);
  }
  p.label.textContent = readSummaryText(partyReads(sum.rows, store.raw.factions)); // v24: ozet kart sayar, satirlar girisler
  clear(p.list);
  for (const row of sum.rows) {
    p.list.append(el(`li.upd-reads-row.is-${row.state}`, {},
      el('span.upd-reads-name', { title: readRowName(row) }, readRowName(row)),
      el('span.upd-reads-state', {}, readRowStatus(row, fmtWhen))));
  }
}

// Akis yeniden kurulmadan once
export function resetReadHosts() {
  hosts.clear();
}

// Kartin icine konacak kap (bos olabilir: hidden)
export function readsHost(b) {
  const host = el('div.upd-reads-host', { dataset: { id: b.id } });
  hosts.set(b.id, host);
  paintHost(host, b);
  return host;
}

// Okundu yamasi geldi: cizili satirlar yerinde tazelenir. list: gorunumdeki bultenler
export function paintAllReads(list) {
  if (!hosts.size) return;
  const byId = new Map((Array.isArray(list) ? list : []).map((b) => [b.id, b]));
  for (const [id, host] of hosts) {
    const b = byId.get(id);
    if (b) paintHost(host, b);
  }
}

// ---------------------------------------------------------------- delege: okundu olcutu

let tracker = null;
let trackerKey = '';
let observer; // undefined: henuz kurulmadi; null: tarayici desteklemiyor
let timer = null;
let isHidden = () => false;
let onRead = null;
const cards = new Map(); // kart dugumu -> { id, version }

export function reportsReads() {
  const me = store.raw && store.raw.me;
  return !!me && countsAsReader(me) && !store.isAdmin();
}

// Kartlari ekranda izlenen izleyici: Kriz Masasi disindaki herkes (bildirim yalniz reportsReads ise gider)
const tracksReads = () => !!(store.raw && store.raw.me) && !store.isAdmin();

function keyOf() {
  const raw = store.raw;
  return raw && raw.session && raw.me ? `${raw.session.id}|${raw.me.id}` : '';
}

function active() {
  const doc = typeof document !== 'undefined' ? document : null;
  const visible = !doc || doc.visibilityState === undefined || doc.visibilityState !== 'hidden';
  return visible && !isHidden();
}

function trackerOf() {
  const key = keyOf();
  if (!tracker) {
    tracker = createReadTracker({
      send: async (ids) => { if (reportsReads()) await staffRequest('bulletin:seen', { ids }); },
      onRead: (ids) => { if (onRead) onRead(ids); },
    });
  }
  if (key !== trackerKey) { tracker.reset(); trackerKey = key; }
  if (!timer) {
    timer = setInterval(() => {
      if (!tracker || !tracksReads()) return;
      tracker.setActive(active());
      // cevrimdisiyken de sayilir: gonderim duserse sira korunur, baglanti gelince gider (initReads)
      tracker.tick();
    }, READ_TIMING.tickMs);
    if (timer && typeof timer.unref === 'function') timer.unref();
  }
  return tracker;
}

function onEntries(entries) {
  if (!tracker) return;
  for (const e of entries) {
    const info = cards.get(e.target);
    if (!info) continue;
    if (entryCountsVisible(e)) tracker.show(info.id, info.version); else tracker.hide(info.id);
  }
}

function observerOf() {
  if (observer !== undefined) return observer;
  observer = typeof IntersectionObserver === 'function'
    ? new IntersectionObserver(onEntries, { threshold: [0, 0.25, 0.5, 0.75, 1] })
    : null;
  return observer;
}

// Akis yeniden kurulmadan once: eski kartlar birakilir (izleyicinin sayaci korunur; yeni kartlar ayni sureyi surdurur)
export function unwatchReads() {
  if (observer) observer.disconnect();
  cards.clear();
}

// Akis kuruldu: Kriz Masasi disinda kartlar izlenir. feed: akis kabi, list: cizilen bultenler
export function watchReads(feed, list) {
  if (!feed || !tracksReads()) return;
  const tr = trackerOf();
  const byId = new Map((Array.isArray(list) ? list : []).map((b) => [b.id, b]));
  tr.retain([...byId.keys()]);
  const obs = observerOf();
  for (const card of feed.children || []) {
    const id = card && card.dataset ? card.dataset.id : '';
    const b = id ? byId.get(id) : null;
    if (!b) continue;
    const version = Number.isFinite(b.updatedAt) ? b.updatedAt : (Number(b.createdAt) || 0);
    cards.set(card, { id, version });
    // IntersectionObserver yoksa (cok eski tarayici) panelde cizilen kart gorunur sayilir
    if (obs) obs.observe(card); else tr.show(id, version);
  }
}

// paneHidden: Gelismeler paneli gizli mi; onRead(ids): bu bultenler ekranda okundu (panels/updates.js)
export function initReads({ paneHidden, onRead: read } = {}) {
  if (typeof paneHidden === 'function') isHidden = paneHidden;
  if (typeof read === 'function') onRead = read;
  store.on('connection', () => { if (store.connected && tracker && reportsReads()) tracker.flush(); });
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('visibilitychange', () => { if (tracker) tracker.setActive(active()); });
  }
}
