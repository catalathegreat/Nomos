// Bulten gorselleri (SPEC-v11 karar 11; tasarim docs/denetim/analiz-2026-11-14/yetki.md 5.6). Kurgusal Model BM kriz
// haritasi oyunu: Gelismeler sekmesindeki haber gorsellerinin tarayici tarafi.
//
// - Gorsel <img src="/api/..."> ile alinamaz (kimlik Authorization basliginda, jeton adrese yazilmaz): baytlar
//   fetch ile gelir, URL.createObjectURL ile gosterilir. Kimlik basina bellekte tek blob; bulten akistan kalkinca
//   adres birakilir (retain).
// - Kartta kucuk gorunum (varsa), buyuk gorunumde ve indirmede orijinal. Orijinal baytlara dokunulmaz: indirilen
//   dosya yuklenenle bayt bayt aynidir. (SPEC-v12 madde 8: yukleyen "konum ve cihaz bilgisini sil" dediyse yuklenen
//   dosya zaten ayiklanmis olandir; media.clean bunu soyler ve indirme ipucu ona gore yazilir.)
// - Kart gorunur alana yaklasinca yuklenir (IntersectionObserver), ayni anda en cok THUMB_PARALLEL istek.
// - Baglanti yokken yuklenmis gorseller gorunmeye devam eder; yuklenmemis olan yer tutucu gosterir ve baglanti
//   gelince kendiliginden yeniden dener. Dosyasi olmayan gorsel (404) kalici yer tutucu gosterir.
// - Buyuk gorunum ui.modal ustundedir: Esc kapatir, ok tuslari gezer, odak pencerede kalir, kapaninca karta doner.
// - Kucuk gorunumu yukleyen tarayici uretir (makePreview): tuval, uzun kenar 1280 piksel, WebP (olmazsa JPEG).
// Delege ve gozlemci icin de ayni kod: yukleme, silme ya da yanit alani yoktur (yalniz gor, buyut, indir).
import { store } from './store.js';
import { fetchMedia } from './api.js';
import { el, modal, download, toast, errorMessage, fmtTime } from './ui.js';
import { t, getLang, pick } from '/shared/i18n.js';
import { bulletinSource } from '/shared/bulletins.js';

export const THUMB_PARALLEL = 3;
export const PREVIEW_SIDE = 1280;
export const PREVIEW_MAX_BYTES = 1024 * 1024;
// Bundan kucuk orijinal icin kucuk gorunum uretilmez (kart orijinali kullanir)
export const PREVIEW_MIN_ORIGINAL = 300 * 1024;
// Bellekte tutulan orijinal (buyuk gorunum) sayisi; fazlasi en eskiden birakilir
const ORIGINALS_KEPT = 6;
const ALT_CHARS = 140;

// ---------------------------------------------------------------- metinler

// 1536 -> "2 KB", 1258291 -> "1,2 MB" (EN: "1.2 MB")
export function fmtBytes(n) {
  const v = Number(n);
  if (!Number.isFinite(v) || v <= 0) return '';
  if (v < 1024 * 1024) return `${Math.max(1, Math.round(v / 1024))} KB`;
  const mb = v / (1024 * 1024);
  const text = mb < 10 ? String(Math.round(mb * 10) / 10) : String(Math.round(mb));
  return `${getLang() === 'tr' ? text.replace('.', ',') : text} MB`;
}

// "1 görsel" / "3 görsel"; EN "1 image" / "3 images"
export function mediaCountText(n) {
  return t('{n} görsel', n === 1 ? '{n} image' : '{n} images', { n });
}

// Gorselin alt metni: notun ilk 140 karakteri; not yoksa "Bülten görseli 2/4, 14.11 09:30". Her zaman dolu.
export function mediaAlt(bulletin, index) {
  const b = bulletin || {};
  const text = String(b.text || '').replace(/\s+/g, ' ').trim();
  if (text) return text.length > ALT_CHARS ? `${text.slice(0, ALT_CHARS - 1)}…` : text;
  const total = Array.isArray(b.media) ? b.media.length : 1;
  return t('Bülten görseli {n}/{m}, {time}', 'Bulletin image {n}/{m}, {time}', { n: index + 1, m: total, time: fmtTime(b.createdAt || 0) });
}

// Yeni bulten bildirimi: not varsa notun basi, yoksa "2 görsel"
export function bulletinToastText(b, maxChars = 90) {
  const text = String((b && b.text) || '').replace(/\s+/g, ' ').trim();
  const n = b && Array.isArray(b.media) ? b.media.length : 0;
  const short = text.length > maxChars ? `${text.slice(0, maxChars - 1)}…` : text;
  const src = bulletinSource(b && b.source); // SPEC-v44 2.3
  if (src) return `${pick(src, 'head')}: ${short || mediaCountText(n)}`;
  return t('Yeni bülten: {text}', 'New bulletin: {text}', { text: short || mediaCountText(n) });
}

export const TEXT = {
  loading: () => t('Görsel yükleniyor…', 'Loading the image…'),
  offline: () => t('Bağlantı yok: görsel bağlantı gelince yüklenir', 'Offline: the image loads when the connection returns'),
  missing: () => t('Bu görsel artık sunucuda yok', 'This image is no longer on the server'),
  failed: () => t('Görsel yüklenemedi', 'The image could not be loaded'),
  still: () => t('Hareketli görsel: oynatmak için açın', 'Animated image: open it to play'),
};

// ---------------------------------------------------------------- blob onbellegi

// anahtar "<kimlik>|p" (kucuk gorunum) ya da "<kimlik>|o" (orijinal) -> { id, kind, url, blob, promise, at }
const cache = new Map();
let running = 0;
const waiting = [];
let useSeq = 0;

const keyOf = (id, preview) => `${id}|${preview ? 'p' : 'o'}`;

function slot() {
  if (running < THUMB_PARALLEL) { running++; return Promise.resolve(); }
  return new Promise((resolve) => waiting.push(resolve));
}
function release() {
  const next = waiting.shift();
  if (next) next(); else running--;
}

function revoke(entry) {
  if (entry && entry.url) {
    try { URL.revokeObjectURL(entry.url); } catch { /* adres zaten birakilmis */ }
    entry.url = '';
    entry.blob = null;
  }
}

// Fazla orijinalleri (buyuk gorunum icin indirilenler) en eskiden birakir
function trimOriginals() {
  const originals = [...cache.entries()].filter(([, e]) => e.kind === 'o' && e.url && e.spare).sort((a, b) => a[1].at - b[1].at);
  while (originals.length > ORIGINALS_KEPT) {
    const [key, entry] = originals.shift();
    revoke(entry);
    cache.delete(key);
  }
}

// Gorselin blob adresi (onbellekten ya da sunucudan). spare: yalniz buyuk gorunum icin (fazlasi birakilabilir).
// Doner: Promise<{ url, blob }>. Hata: fetchMedia hatasi (e.status 404, e.code 'offline').
export function loadMedia(id, { preview = false, spare = false, queue = true } = {}) {
  const key = keyOf(id, preview);
  let entry = cache.get(key);
  if (entry && (entry.url || entry.promise)) {
    entry.at = ++useSeq;
    if (!spare) entry.spare = false;
    return entry.url ? Promise.resolve(entry) : entry.promise;
  }
  entry = { id, kind: preview ? 'p' : 'o', url: '', blob: null, promise: null, at: ++useSeq, spare };
  cache.set(key, entry);
  entry.promise = (async () => {
    if (queue) await slot();
    try {
      const blob = await fetchMedia(id, { preview });
      // bu arada birakildiysa (bulten silindi) adres uretilmez
      if (cache.get(key) !== entry) throw Object.assign(new Error('birakildi'), { code: 'released' });
      entry.blob = blob;
      entry.url = URL.createObjectURL(blob);
      entry.promise = null;
      if (entry.kind === 'o') trimOriginals();
      return entry;
    } catch (e) {
      if (cache.get(key) === entry) cache.delete(key);
      throw e;
    } finally {
      if (queue) release();
    }
  })();
  return entry.promise;
}

// Yuklenmis adres (yoksa ''). Yeniden cizimde gorsel beklemeden yerine konur.
export function cachedUrl(id, preview) {
  const entry = cache.get(keyOf(id, preview));
  return entry && entry.url ? entry.url : '';
}

// Akista artik olmayan gorsellerin adreslerini birakir. ids: yasayan gorsel kimlikleri (dizi ya da Set)
export function retain(ids) {
  const live = ids instanceof Set ? ids : new Set(ids || []);
  let n = 0;
  for (const [key, entry] of [...cache.entries()]) {
    if (live.has(entry.id)) continue;
    if (entry.url) n++;
    revoke(entry);
    cache.delete(key);
  }
  return n;
}

// Yalniz testler ve cikis: her seyi birak
export function resetMedia() {
  retain([]);
  retry.clear();
  clearTimeout(retryTimer);
  retryTimer = null;
  retryDelay = 4000;
}

export function cacheStats() {
  return { entries: cache.size, urls: [...cache.values()].filter((e) => e.url).length };
}

// ---------------------------------------------------------------- baglanti gelince yeniden deneme

// Soket baglantisi geri gelince ('connection'), tarayici "cevrimici" deyince ve (soket acikken yalniz gorsel istegi
// dustuyse) artan araliklarla zamanlayicidan: 4, 8, 16, 30 sn.
const retry = new Set(); // () => void
let wired = false;
let retryTimer = null;
let retryDelay = 4000;
function runRetries() {
  clearTimeout(retryTimer);
  retryTimer = null;
  if (!retry.size) return;
  const list = [...retry];
  retry.clear();
  for (const fn of list) { try { fn(); } catch { /* dugum gitmis */ } }
}
function retryLater(fn) {
  retry.add(fn);
  if (retryTimer || !store.connected) return;
  retryTimer = setTimeout(runRetries, retryDelay);
  retryDelay = Math.min(30000, retryDelay * 2);
}
function wire() {
  if (wired) return;
  wired = true;
  store.on('connection', () => { if (store.connected) { retryDelay = 4000; runRetries(); } });
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('online', () => { retryDelay = 4000; runRetries(); });
  }
}

const reducedMotion = () => {
  try { return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
};

// ---------------------------------------------------------------- kart gorseli

let observer = null;
const pending = new WeakMap(); // dugum -> yukleme islevi
function observe(node, start) {
  if (typeof IntersectionObserver !== 'function') { start(); return; }
  if (!observer) {
    observer = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        observer.unobserve(e.target);
        const fn = pending.get(e.target);
        pending.delete(e.target);
        if (fn) fn();
      }
    }, { rootMargin: '300px 0px' });
  }
  pending.set(node, start);
  observer.observe(node);
}

// Karttaki tek gorsel: <button> icinde <img> ve yer tutucu metni. Tiklaninca onOpen(). Doner: dugme
// media: { id, mime, bytes, name, w, h, preview? }   alt: alt metni (her zaman dolu)
export function thumb(media, { alt = '', onOpen = null } = {}) {
  wire();
  const usePreview = !!media.preview;
  const img = el('img.upd-media-img', { alt, decoding: 'async', draggable: 'false', hidden: true });
  const note = el('span.upd-media-note', { role: 'status' });
  const btn = el('button.upd-media-btn', {
    type: 'button', title: t('Görseli büyüt', 'Enlarge the image'),
    'aria-label': t('Görseli büyüt: {alt}', 'Enlarge image: {alt}', { alt }),
    dataset: { mediaId: media.id },
    onclick: () => { if (typeof onOpen === 'function') onOpen(btn); },
  }, img, note);
  // yer tutucu orani bastan ayrilir: gorsel gelince liste ziplamaz
  if (media.w > 0 && media.h > 0) btn.style.aspectRatio = `${media.w} / ${media.h}`;
  const show = (url) => {
    img.src = url;
    img.hidden = false;
    note.textContent = '';
    note.hidden = true;
    btn.classList.remove('is-waiting');
  };
  const say = (text) => { note.textContent = text; note.hidden = false; btn.classList.add('is-waiting'); };
  const ready = cachedUrl(media.id, usePreview);
  if (ready) { show(ready); return btn; }
  // Hareket azaltma tercihi: kucuk gorunumu (duragan kare) olmayan GIF kartta oynatilmaz
  if (!usePreview && media.mime === 'image/gif' && reducedMotion()) { say(TEXT.still()); return btn; }
  const start = () => {
    say(TEXT.loading());
    loadMedia(media.id, { preview: usePreview }).then((entry) => { retryDelay = 4000; show(entry.url); }, (e) => {
      if (e && e.code === 'released') return;
      if (e && e.status === 404) { say(TEXT.missing()); btn.classList.add('is-missing'); return; }
      if ((e && e.code === 'offline') || !store.connected) {
        say(TEXT.offline());
        retryLater(() => { if (btn.isConnected !== false) start(); });
        return;
      }
      say(TEXT.failed());
    });
  };
  if (!store.connected) {
    say(TEXT.offline());
    retryLater(() => { if (btn.isConnected !== false) observe(btn, start); });
  } else {
    observe(btn, start);
  }
  return btn;
}

// Bultenin gorsel izgarasi (1 gorsel tam genislik, 2-4 gorsel iki sutun). Gorseli olmayan bultende null.
export function mediaGrid(bulletin) {
  const list = bulletin && Array.isArray(bulletin.media) ? bulletin.media : [];
  if (!list.length) return null;
  const box = el(`div.upd-media.upd-media-${Math.min(list.length, 4)}`);
  list.forEach((m, i) => {
    box.append(thumb(m, { alt: mediaAlt(bulletin, i), onOpen: () => openViewer(bulletin, i) }));
  });
  return box;
}

// ---------------------------------------------------------------- buyuk gorunum

let viewerOpen = false;

// Bultenin gorsellerini buyuk gosterir: onceki / sonraki, sayac, not, "Orijinali indir (boyut)".
export function openViewer(bulletin, index = 0) {
  const list = bulletin && Array.isArray(bulletin.media) ? bulletin.media : [];
  if (!list.length || viewerOpen) return Promise.resolve(null);
  viewerOpen = true;
  let at = Math.min(Math.max(0, index), list.length - 1);
  let seq = 0;
  let box = null;
  const img = el('img.zm-lightbox-img', { alt: '', hidden: true });
  const status = el('p.zm-lightbox-status', { role: 'status' });
  const stage = el('div.zm-lightbox-stage', {}, img, status);
  const count = el('span.zm-lightbox-count', { 'aria-live': 'polite' });
  const name = el('span.zm-lightbox-name');
  const prev = el('button.btn.sm.zm-lightbox-prev', { type: 'button', onclick: () => go(at - 1) }, t('‹ Önceki', '‹ Previous'));
  const next = el('button.btn.sm.zm-lightbox-next', { type: 'button', onclick: () => go(at + 1) }, t('Sonraki ›', 'Next ›'));
  const dl = el('button.btn.sm.primary.zm-lightbox-dl', { type: 'button', onclick: () => save() });
  const text = String(bulletin.text || '').trim();
  const body = el('div.zm-lightbox', {},
    stage,
    // indirme dugmesi solda, gezinmenin yaninda: sag alt kosede acilan bildirimlerin altinda kalmaz
    el('div.zm-lightbox-bar', {},
      el('div.zm-lightbox-nav', {}, prev, count, next),
      dl,
      name),
    text ? el('p.zm-lightbox-note', {}, text) : null);

  const say = (msg) => { status.textContent = msg; status.hidden = !msg; };

  function paint() {
    const m = list[at];
    const mine = ++seq;
    const alt = mediaAlt(bulletin, at);
    img.alt = alt;
    count.textContent = `${at + 1} / ${list.length}`;
    name.textContent = m.name || '';
    name.title = m.name || '';
    const single = list.length < 2;
    prev.hidden = single; next.hidden = single; count.hidden = single;
    prev.disabled = at <= 0;
    next.disabled = at >= list.length - 1;
    const size = fmtBytes(m.bytes);
    dl.textContent = size ? t('Orijinali indir ({size})', 'Download original ({size})', { size }) : t('Orijinali indir', 'Download original');
    // SPEC-v12 madde 8: yuklerken ust bilgi silindiyse ipucu bunu soyler (indirilen dosya yuklenenle yine ayni)
    dl.title = m.clean
      ? t('Görüntü kalitesi aynı, konum ve cihaz bilgisi silinmiş: {name}', 'Same image quality, location and device details removed: {name}', { name: m.name || '' })
      : t('Dosya yüklendiği haliyle iner: {name}', 'The file downloads exactly as it was uploaded: {name}', { name: m.name || '' });
    dl.disabled = false;
    // once elde ne varsa (orijinal, yoksa kucuk gorunum), sonra orijinal arkada yuklenip yerine gecer (GIF burada oynar)
    const have = cachedUrl(m.id, false) || cachedUrl(m.id, true);
    if (have) { img.src = have; img.hidden = false; say(''); } else { img.hidden = true; img.removeAttribute('src'); say(TEXT.loading()); }
    if (cachedUrl(m.id, false)) return;
    loadMedia(m.id, { preview: false, spare: !!m.preview, queue: false }).then((entry) => {
      if (mine !== seq) return;
      img.src = entry.url;
      img.hidden = false;
      say('');
    }, (e) => {
      if (mine !== seq || (e && e.code === 'released')) return;
      const msg = e && e.status === 404 ? TEXT.missing() : ((e && e.code === 'offline') || !store.connected) ? TEXT.offline() : TEXT.failed();
      // kucuk gorunum ekrandaysa kalir; altina neden orijinalin gelmedigi yazilir
      say(msg);
      if (e && e.status === 404) dl.disabled = true;
    });
  }

  function go(i) {
    const to = Math.min(Math.max(0, i), list.length - 1);
    if (to === at) return;
    at = to;
    paint();
    // gezinme dugmesi uca gelince pasiflesir: odak pencerede kalsin
    const a = typeof document !== 'undefined' ? document.activeElement : null;
    if (box && a && a.disabled && typeof box.focus === 'function') box.focus();
  }

  // Orijinal baytlar: buyuk gorunum icin indirilen blob varsa o (ayni baytlar), yoksa sunucudan indirme basligiyla
  async function save() {
    const m = list[at];
    dl.disabled = true;
    const label = dl.textContent;
    dl.textContent = t('İndiriliyor…', 'Downloading…');
    try {
      const hit = cache.get(keyOf(m.id, false));
      const blob = hit && hit.blob ? hit.blob : await fetchMedia(m.id, { download: true });
      download(m.name || 'gorsel', blob, m.mime);
    } catch (e) {
      toast(e && e.status === 404 ? TEXT.missing() : (e && e.code === 'offline') ? TEXT.offline() : errorMessage(e), 'error', 5000);
    } finally {
      dl.textContent = label;
      dl.disabled = false;
    }
  }

  const onKey = (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === 'ArrowLeft') { e.preventDefault(); go(at - 1); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); go(at + 1); }
    else if (e.key === 'Home') { e.preventDefault(); go(0); }
    else if (e.key === 'End') { e.preventDefault(); go(list.length - 1); }
  };

  const openerId = list[at].id;
  return modal({
    title: t('Bülten görseli', 'Bulletin image'),
    body,
    wide: true,
    actions: [{ label: t('Kapat', 'Close'), value: null }],
    onOpen: (ctx) => {
      box = ctx.box;
      box.classList.add('zm-lightbox-modal');
      box.addEventListener('keydown', onKey);
      paint();
    },
  }).then((v) => {
    viewerOpen = false;
    seq++;
    // akis bu arada yeniden cizildiyse acan dugme sayfada degildir: ayni gorselin yeni dugmesine don
    try {
      const a = document.activeElement;
      if (!a || a === document.body) {
        const again = document.querySelector(`.upd-media-btn[data-media-id="${list[at] ? list[at].id : openerId}"]`) || document.querySelector(`.upd-media-btn[data-media-id="${openerId}"]`);
        if (again && typeof again.focus === 'function') again.focus({ preventScroll: true });
      }
    } catch { /* odak verilemedi */ }
    return v;
  });
}

// ---------------------------------------------------------------- kucuk gorunum uretimi (yalniz yukleyen tarayici)

function canvasBlob(canvas, type, quality) {
  return new Promise((resolve) => {
    try { canvas.toBlob((b) => resolve(b || null), type, quality); } catch { resolve(null); }
  });
}

// Dosyanin olcusu ve (gerekiyorsa) kucuk gorunumu. Orijinal dosyaya dokunulmaz.
// Doner: { w, h, blob } (blob null: uretilmedi; kart orijinali kullanir). Bozuk ya da cok buyuk gorselde w = h = 0.
export async function makePreview(file, { side = PREVIEW_SIDE, maxBytes = PREVIEW_MAX_BYTES, minOriginal = PREVIEW_MIN_ORIGINAL } = {}) {
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') return { w: 0, h: 0, blob: null };
  let bmp = null;
  try { bmp = await createImageBitmap(file); } catch { return { w: 0, h: 0, blob: null }; }
  const w = bmp.width;
  const h = bmp.height;
  try {
    if (!(w > 0 && h > 0) || file.size <= minOriginal) return { w, h, blob: null };
    const scale = Math.min(1, side / Math.max(w, h));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return { w, h, blob: null };
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    let blob = await canvasBlob(canvas, 'image/webp', 0.82);
    if (!blob || blob.type !== 'image/webp') {
      // WebP yazamayan tarayici: JPEG (saydam yerler beyaz zemine oturur)
      ctx.globalCompositeOperation = 'destination-over';
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      blob = await canvasBlob(canvas, 'image/jpeg', 0.85);
      if (blob && blob.type !== 'image/jpeg') blob = null;
    }
    if (blob && blob.size > maxBytes) blob = await canvasBlob(canvas, blob.type, 0.6);
    if (!blob || blob.size > maxBytes || blob.size >= file.size) return { w, h, blob: null };
    return { w, h, blob };
  } catch {
    return { w, h, blob: null };
  } finally {
    try { bmp.close(); } catch { /* eski tarayici */ }
  }
}
