// Sunum kipi ekrani (SPEC-v14 3): baslik, olcek, bulten karti ve seridi, QR paneli. Kurgusal Model BM kriz haritasi;
// zararsiz arayuz kodu. Sunum ekraninin tek sahibi bu dosyadir; main.js renderPresenting ve installPresentKeys degismez.
//
// Gizlilik: kart ve serit yalniz store.view().bulletins listesinden beslenir; sunumda bu liste PUBLIC_VIEWER suzgecinden
// gecer (visibility alani yok). Sunum disinda yalniz "herkese acik kumeye ne zaman girdi" bilgisi (kimlik + yerel saat)
// tutulur, ayni suzgecle (viewOfBulletin(PUBLIC_VIEWER, b)); metin saklanmaz. Okundu kaydina dokunulmaz.
// Yazdirma: body.zm-printing varken hicbir sey kurulmaz ve hicbir bulten "gosterildi" sayilmaz (3.7).
import { store, PUBLIC_VIEWER } from './store.js';
import { el, clear, fmtTime } from './ui.js';
import { svgIcon, joinInfo } from './map.js';
import { bring } from './late.js';
import { t, pick } from '/shared/i18n.js';
import { viewOfBulletin } from '/shared/visibility.js';
import { isPinned, bulletinSource } from '/shared/bulletins.js';
import { fmtGameDate, conditionsText } from './gamedate.js';
import { loadMedia, cachedUrl, mediaAlt, mediaCountText, bulletinToastText, TEXT } from './mediabox.js';
import { presentSlot, onPresentSlots } from './present-slots.js';
import { inviteQrText, qrKindPolicy, qrMarkup } from './invite-qr-core.js';

export const PRESENT_SCALES = Object.freeze(['1', '1.5', '2']);
export const SCALE_KEY = 'zorby.presentScale';
export const CARD_RECENT_MS = 10 * 60 * 1000; // sunum acilinca son 10 dakikanin karti
export const QUEUE_MAX = 3;
const CARD_MIN_MS = 8000;
const CARD_MAX_MS = 20000;
const CARD_MEDIA_MIN_MS = 12000;
export const CARD_LONG_CHARS = 400;
let idleMs = 3000;
let cardMsOverride = null;

// ---------------------------------------------------------------- saf yardimcilar (Node testinde dogrudan sinanir)

// Olcek tercihi (tarayici basina: salon ve projektor ozelligi). Bozuk ya da okunamayan deger '1'.
export function readPresentScale(storage) {
  try {
    const v = storage ? storage.getItem(SCALE_KEY) : null;
    return PRESENT_SCALES.includes(v) ? v : '1';
  } catch { return '1'; }
}

export function writePresentScale(storage, v) {
  if (!PRESENT_SCALES.includes(v)) return false;
  try { storage.setItem(SCALE_KEY, v); return true; } catch { return false; }
}

// Kartin ekranda kalma suresi: 7 sn + karakter basina 45 ms, 8-20 sn; gorselli bultende en az 12 sn. Kuyrukta bekleyen
// varken 8 sn (gorselde 12 sn).
export function cardDuration(b, { queued = false } = {}) {
  const len = String((b && b.text) || '').length;
  const media = !!(b && Array.isArray(b.media) && b.media.length);
  let ms = Math.min(CARD_MAX_MS, Math.max(CARD_MIN_MS, 7000 + 45 * len));
  if (media) ms = Math.max(ms, CARD_MEDIA_MIN_MS);
  if (queued) ms = Math.min(ms, media ? CARD_MEDIA_MIN_MS : CARD_MIN_MS);
  return ms;
}

const createdOf = (b) => Number(b && b.createdAt) || 0;

// Herkese acik kumenin farki. prev: Map<id, { arrivedAt, updatedAt }> ya da null; list: herkese acik bultenler.
// initial: sayfa acilisinda var olanlar (varis 0, kart olmaz). Doner { known, added (createdAt artan kimlikler), removed,
// edited }. Sabitleme (pinned) degisiklik sayilmaz: updatedAt oynamaz.
export function diffPublic(prev, list, { now = Date.now(), initial = false } = {}) {
  const known = new Map();
  const added = [];
  const edited = [];
  for (const b of Array.isArray(list) ? list : []) {
    if (!b || !b.id || known.has(b.id)) continue;
    const old = prev ? prev.get(b.id) : null;
    if (old) {
      known.set(b.id, { arrivedAt: old.arrivedAt, updatedAt: b.updatedAt });
      if (old.updatedAt !== b.updatedAt) edited.push(b.id);
    } else {
      known.set(b.id, { arrivedAt: initial ? 0 : now, updatedAt: b.updatedAt });
      if (!initial) added.push(b);
    }
  }
  const removed = prev ? [...prev.keys()].filter((id) => !known.has(id)) : [];
  added.sort((a, b) => createdOf(a) - createdOf(b));
  return { known, added: added.map((b) => b.id), removed, edited };
}

// Hangi yeni bultenler kart olur: yalniz sunum acik ve yazdirma yokken; tek yamada QUEUE_MAX'tan fazlasi gelirse hicbiri
// (toplu geri yukleme projeksiyonu kart yagmuruna cevirmesin, serit yine en yeniyi gosterir).
export function planCards(added, { presenting = false, printing = false } = {}) {
  if (!presenting || printing || !Array.isArray(added) || !added.length || added.length > QUEUE_MAX) return [];
  return [...added];
}

// Sunum acilirken: bu sekmede son 10 dakikada herkese acik kumeye girmis, henuz kart olmamis en yeni bulten.
export function catchUpCard(known, list, shown, now = Date.now()) {
  let best = null;
  for (const b of Array.isArray(list) ? list : []) {
    const k = b && known ? known.get(b.id) : null;
    if (!k || !k.arrivedAt || now - k.arrivedAt > CARD_RECENT_MS || (shown && shown.has(b.id))) continue;
    if (!best || createdOf(b) > createdOf(best)) best = b;
  }
  return best ? best.id : null;
}

// Serit: en yeni herkese acik ve sabit olmayan bulten (SPEC-v14 3.4); hepsi sabitse serit yok.
export function stripBulletin(list) {
  let best = null;
  for (const b of Array.isArray(list) ? list : []) {
    if (!b || isPinned(b)) continue;
    if (!best || createdOf(b) > createdOf(best)) best = b;
  }
  return best;
}

// Baslik metinleri: komite adi, oyun tarihi, kosullar (tarih yoksa kosullar da yazilmaz; tarih cipi ile ayni).
export function presentHeadParts(raw) {
  const s = raw && raw.session;
  if (!s) return { name: '', date: '', cond: '' };
  const settings = s.settings || {};
  const date = fmtGameDate(settings.gameDate);
  return { name: String(pick(s, 'name') || '').trim(), date, cond: date ? conditionsText(settings.conditions || {}) : '' };
}

// QR panelinin icerigi. svg yalniz '<svg' ile basliyorsa basilir (saglayici bizim kodumuz, yine de savunma).
export function qrPanelContent({ url = '', show = true, svg = '' } = {}) {
  const s = String(svg || '');
  if (!show) {
    return { url, svg: '', note: t('Bu bilgisayar yalnız kendi adresini biliyor; telefonlar bu adresi açamaz. Sunucuyu ağ adresiyle başlatın.',
      'This computer only knows its own address; phones cannot open it. Start the server with a network address.') };
  }
  if (s.startsWith('<svg')) return { url, svg: s, note: '' };
  return { url, svg: '', note: t('QR hazırlanamadı; adresi elle paylaşın.', 'The QR code could not be prepared; share the address by hand.') };
}

// Kart ve seridin kaynagi. Sunumda: store.view().bulletins (herkese acik suzgec). Sunum disinda kendi gorunumde: ayni
// suzgec bultenlere tek tek uygulanir (yalniz varis saati icin). Taraf gozuyle bakarken izlenmez: null.
// SPEC-v17 K-2: tur onizlemesi "baska goz" degildir (isOtherEye); onizlemede bulten listesi canlidir, takip kor olmaz.
export function presentSource() {
  const list = store.view().bulletins;
  const arr = Array.isArray(list) ? list : [];
  if (store.isPresenting()) return arr;
  if (store.isOtherEye() || !store.isAdmin()) return null;
  return arr.map((b) => viewOfBulletin(PUBLIC_VIEWER, b)).filter(Boolean);
}

// ---------------------------------------------------------------- modul durumu

const S = {
  inited: false,
  known: null, // Map<id, { arrivedAt, updatedAt }>: herkese acik kume
  blind: false, // taraf gozunde izlenemeyen aralik oldu (R2-1)
  shown: new Set(), // kart olarak gosterilmis kimlikler (bu sekme)
  queue: [],
  card: null, // { id, manual, node, timer, endsAt, remaining, paused }
  built: false,
  wrap: null,
  head: null,
  info: null,
  slotEl: null,
  mounted: null,
  scaleBtns: [],
  scale: '1',
  qrBtn: null,
  qrPanel: null,
  qrOpen: false,
  qrSeq: 0,
  qrCode: '',
  strip: null,
  stripRo: null,
  stripId: '',
  live: null,
  announced: 0,
  idleTimer: null,
  observers: [],
  timers: new Set(),
  remoteOpen: false, // v17 duzeltme R4-1: uzaktan komut onizlemeyi kapatirken 'preview' dinleyicisi kart acmaz
};

const printing = () => !!(document.body && document.body.classList && document.body.classList.contains('zm-printing'));
const active = () => store.isPresenting() && !printing();
// SPEC-v17 B: tur onizlemesi surerken bulten karti ve sabit serit bekletilir (eski haritanin ustunde canli bulten yaniltir)
const held = () => !!(store.isPreviewing && store.isPreviewing());

function later(fn, ms) {
  const id = setTimeout(() => { S.timers.delete(id); fn(); }, ms);
  S.timers.add(id);
  return id;
}

function stopTimer(id) {
  if (!id) return;
  clearTimeout(id);
  S.timers.delete(id);
}

// ---------------------------------------------------------------- baslik

function scaleLabel(v) {
  return v === '1.5' ? t('1,5x', '1.5x') : `${v}x`;
}

function buildHead() {
  S.info = el('div.present-info');
  S.slotEl = el('div.present-slot', { dataset: { slot: 'clock' }, hidden: true });
  const group = el('div.present-scale', { role: 'radiogroup', 'aria-label': t('Etiket ve ikon boyutu', 'Label and icon size') });
  S.scaleBtns = PRESENT_SCALES.map((v) => el('button.present-scale-btn', {
    type: 'button', role: 'radio', dataset: { scale: v },
    title: t('Haritadaki etiket ve ikonların boyutu', 'Size of the labels and icons on the map'),
    onclick: () => setScale(v),
  }, scaleLabel(v)));
  group.append(...S.scaleBtns);
  group.addEventListener('keydown', onScaleKey);
  S.qrBtn = el('button.btn.present-qr-btn', {
    type: 'button', 'aria-expanded': 'false', 'aria-controls': 'present-qr',
    title: t('Katılım adresinin QR kodunu göster', 'Show the QR code of the join address'),
    onclick: () => setQr(!S.qrOpen),
  }, el('span.present-qr-label', {}, t('QR', 'QR')));
  const controls = el('div.present-controls', {}, group, S.qrBtn);
  S.head = el('div#present-head.zm-noprint', { role: 'region', 'aria-label': t('Sunum başlığı', 'Presentation header') },
    S.info, S.slotEl, controls);
  S.qrPanel = el('div#present-qr.present-qr.zm-noprint', { role: 'region', 'aria-label': t('Katılım QR kodu', 'Join QR code'), hidden: true });
  renderHeadInfo();
  syncScaleButtons();
}

function renderHeadInfo() {
  if (!S.info) return;
  const p = presentHeadParts(store.view()); // SPEC-v17 U-2: onizlemede turun tarihi
  clear(S.info);
  if (p.name) S.info.append(el('span.present-title', { title: p.name }, p.name));
  if (p.date) {
    S.info.append(el('span.present-date', {}, p.date, p.cond ? el('span.present-cond', {}, ` · ${p.cond}`) : null));
  }
}

// ---------------------------------------------------------------- saat yuvasi (present-slots.js)

function mountSlot() {
  if (!S.built || !S.slotEl) return;
  const p = presentSlot('clock');
  if (!p || p === S.mounted) return;
  if (S.mounted) unmountSlot();
  S.mounted = p;
  S.slotEl.hidden = false;
  try { p.mount(S.slotEl); } catch (e) { console.error('[present] saat yuvasi', e); }
}

function unmountSlot() {
  const p = S.mounted;
  S.mounted = null;
  if (p) { try { p.unmount(); } catch (e) { console.error('[present] saat yuvasi', e); } }
  if (S.slotEl) { clear(S.slotEl); S.slotEl.hidden = true; }
}

// ---------------------------------------------------------------- olcek

function syncScaleButtons() {
  for (const b of S.scaleBtns) {
    const on = b.dataset.scale === S.scale;
    b.setAttribute('aria-checked', on ? 'true' : 'false');
    b.setAttribute('tabindex', on ? '0' : '-1');
  }
}

function setScale(v, { focus = false } = {}) {
  if (!PRESENT_SCALES.includes(v)) return;
  const changed = v !== S.scale;
  S.scale = v;
  writePresentScale(globalThis.localStorage, v);
  if (S.wrap) S.wrap.setAttribute('data-present-scale', v);
  syncScaleButtons();
  if (focus) {
    const b = S.scaleBtns.find((x) => x.dataset.scale === v);
    if (b) b.focus();
  }
  if (changed) store.emit('presentScale', v);
}

// radiogroup kalibi: ok tuslari secimi gezdirir, Tab gruba bir kez girer
function onScaleKey(e) {
  const step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key];
  if (!step) return;
  e.preventDefault();
  const i = PRESENT_SCALES.indexOf(S.scale);
  const next = PRESENT_SCALES[(i + step + PRESENT_SCALES.length) % PRESENT_SCALES.length];
  setScale(next, { focus: true });
}

// ---------------------------------------------------------------- QR paneli

function setQr(open) {
  if (!S.qrPanel || !S.qrBtn) return;
  S.qrOpen = !!open;
  S.qrPanel.hidden = !S.qrOpen;
  S.qrBtn.setAttribute('aria-expanded', S.qrOpen ? 'true' : 'false');
  S.qrBtn.classList.toggle('is-on', S.qrOpen);
  if (S.qrOpen) fillQr();
  else { S.qrSeq++; clear(S.qrPanel); }
}

async function fillQr() {
  const seq = ++S.qrSeq;
  const panel = S.qrPanel;
  if (!panel) return;
  const code = (store.raw.session && store.raw.session.code) || '';
  S.qrCode = code;
  clear(panel);
  panel.append(el('p.present-qr-note', {}, t('Katılım adresi hazırlanıyor…', 'Preparing the join address…')));
  let info = null;
  try { info = await joinInfo({ fresh: true }); } catch { info = null; }
  if (seq !== S.qrSeq || !S.qrOpen || panel !== S.qrPanel) return;
  clear(panel);
  panel.append(el('p.present-qr-title', {}, t('Haritaya katılın', 'Join the map')));
  if (!info || !info.primary) {
    panel.append(el('p.present-qr-note', {}, t('Katılım adresi bulunamadı.', 'The join address could not be found.')));
    return;
  }
  const url = inviteQrText(info.primary, code);
  const show = qrKindPolicy(info.primaryKind).show;
  let svg = '';
  if (show) { try { svg = qrMarkup(url, { quiet: 4 }); } catch (e) { console.error('[present] QR', e); svg = ''; } }
  const c = qrPanelContent({ url, show, svg });
  if (c.svg) panel.append(el('div.present-qr-code', { role: 'img', 'aria-label': t('Katılım adresinin QR kodu', 'QR code of the join address'), html: c.svg }));
  if (c.note) panel.append(el('p.present-qr-note', {}, c.note));
  panel.append(el('p.present-qr-url', {}, url));
}

// ---------------------------------------------------------------- bulten karti ve serit

function listById(list) {
  return new Map((list || []).map((b) => [b.id, b]));
}

function announce(b) {
  if (!S.live) return;
  S.live.textContent = '';
  // bos metinden sonra ayri adimda yazilir: ayni metin ikinci kartta da okunur
  later(() => { if (S.live) { S.live.textContent = bulletinToastText(b); S.announced++; } }, 30);
}

function reducedMotion() {
  try { return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch { return false; }
}

// v14 duzeltme R3-12: metinli ve birden cok gorselli bultende her gorselin alt metni bulten metni olunca ekran okuyucu
// metni gorsel sayisi + 1 kez okuyordu. Tek gorselde ya da metinsiz bultende mediaAlt (SPEC-v11) aynen kalir.
export function cardImageAlt(b, i, n) {
  const text = String((b && b.text) || '').trim();
  if (n > 1 && text) return t('Bülten görseli {n}/{m}', 'Bulletin image {n} of {m}', { n: i + 1, m: n });
  return mediaAlt(b, i);
}

// Kartin gorselleri: loadMedia ile dogrudan img (tiklaninca buyuk gorunum ve "Orijinali indir" acilmaz)
function cardMedia(b) {
  const list = Array.isArray(b.media) ? b.media.slice(0, 4) : [];
  if (!list.length) return null;
  const box = el(`div.present-card-media.present-card-media-${list.length}`);
  list.forEach((m, i) => {
    const preview = !!m.preview;
    const img = el('img.present-card-img', { alt: cardImageAlt(b, i, list.length), decoding: 'async', draggable: 'false' });
    const note = el('span.present-card-note', { hidden: true });
    const fig = el('div.present-card-fig', {}, img, note);
    const say = (text) => { img.hidden = true; note.textContent = text; note.hidden = false; };
    const ready = cachedUrl(m.id, preview);
    if (ready) img.src = ready;
    else if (!preview && m.mime === 'image/gif' && reducedMotion()) say(TEXT.still());
    else {
      loadMedia(m.id, { preview }).then((entry) => { if (entry && entry.url) img.src = entry.url; }, (e) => {
        if (e && e.code === 'released') return;
        if (e && e.status === 404) say(TEXT.missing());
        else if ((e && e.code === 'offline') || !store.connected) say(TEXT.offline());
        else say(TEXT.failed());
      });
    }
    box.append(fig);
  });
  return box;
}

// SPEC-v15 6: haritada yeri olan bultende yalniz kucuk "Konum" yongasi; dugme ve kendiliginden ucus yok (projeksiyonda
// harita beklenmedik anda oynamasin). Kaynak sunum suzgeci: oge bagi yalniz oge herkese aciksa gelir, yoksa yonga yok.
export function placeChip(b) {
  const linked = !!b && ((typeof b.itemId === 'string' && b.itemId) || (b.place && typeof b.place === 'object'));
  if (!linked) return null;
  return el('span.present-card-place', {
    title: t('Bu bültenin haritada bir yeri var; Gelişmeler panelinden gösterilir.', 'This bulletin has a place on the map; it is shown from the Updates panel.'),
  }, svgIcon('target'), el('span', {}, t('Konum', 'Location')));
}

// SPEC-v44 2.3: kaynagi secilmis bultenin basligi ("Gazete haberi"); yoksa ''
const sourceHead = (b) => { const s = bulletinSource(b && b.source); return s ? pick(s, 'head') : ''; };

function fillCard(node, b) {
  clear(node);
  const edited = Number(b.updatedAt) > Number(b.createdAt);
  const meta = [fmtTime(b.createdAt || 0)];
  if (edited) meta.push(t('düzenlendi', 'edited'));
  node.append(el('div.present-card-head', {},
    el(`span.present-card-kicker${b.source ? `.src-${b.source}` : ''}`, {}, sourceHead(b) || t('Kriz bülteni', 'Crisis bulletin')),
    placeChip(b),
    el('span.present-card-time', {}, meta.join(' · ')),
    el('button.icon-btn.present-card-x', {
      type: 'button', title: t('Bülteni kapat', 'Close the bulletin'), 'aria-label': t('Bülteni kapat', 'Close the bulletin'),
      onclick: () => closeCard(),
    }, svgIcon('x'))));
  const media = cardMedia(b);
  if (media) node.append(media);
  const text = String(b.text || '');
  if (text.trim()) node.append(el(`p.present-card-text${text.length > CARD_LONG_CHARS ? '.is-long' : ''}`, {}, text));
  later(() => markCut(node), 0);
}

// v14 duzeltme R3-7: projeksiyonda kimse kaydirmaz. Uzun metin daha kucuk puntoyla yazilir (CARD_LONG_CHARS); yine de
// sigmazsa kartin altinda yapiskan "devami Gelismeler panelinde" notu cikar (kesildigi isaretsiz kalmaz). fillCard karti
// her doldurusta temizler; not yeniden olculur.
function markCut(node) {
  if (!node || !node.isConnected || node.querySelector('.present-card-more')) return;
  if (Number(node.scrollHeight) > Number(node.clientHeight) + 2) {
    node.append(el('p.present-card-more', {}, t('Devamı Gelişmeler panelinde', 'Continued in the Updates panel')));
  }
}

function armCard(ms) {
  const c = S.card;
  if (!c || c.manual) return;
  stopTimer(c.timer);
  c.remaining = ms;
  c.endsAt = Date.now() + ms;
  c.timer = later(() => { if (S.card === c) closeCard(); }, ms);
}

// Fare kartin ustundeyken ya da kartin icinde odak varken sayac durur
function pauseCard() {
  const c = S.card;
  if (!c || c.manual || c.paused) return;
  c.paused = true;
  stopTimer(c.timer);
  c.timer = null;
  c.remaining = Math.max(1000, c.endsAt - Date.now());
}

function resumeCard() {
  const c = S.card;
  if (!c || c.manual || !c.paused) return;
  try { if (c.node.matches(':hover') || c.node.matches(':focus-within')) return; } catch { /* eski tarayici */ }
  c.paused = false;
  armCard(c.remaining);
}

function openCard(b, { manual = false } = {}) {
  if (!S.built || !S.wrap || !b) return;
  if (S.card) closeCard({ next: false });
  const node = el('div.present-card.zm-noprint', { role: 'region', 'aria-label': t('Yeni bülten', 'New bulletin') });
  fillCard(node, b);
  node.addEventListener('mouseenter', pauseCard);
  node.addEventListener('mouseleave', resumeCard);
  node.addEventListener('focusin', pauseCard);
  node.addEventListener('focusout', () => later(resumeCard, 0));
  S.card = { id: b.id, manual, node, timer: null, endsAt: 0, remaining: 0, paused: false };
  S.shown.add(b.id);
  S.wrap.append(node);
  announce(b);
  if (!manual) armCard(cardMsOverride !== null ? cardMsOverride : cardDuration(b, { queued: S.queue.length > 0 }));
}

function closeCard({ next = true } = {}) {
  const c = S.card;
  if (!c) return;
  S.card = null;
  stopTimer(c.timer);
  const a = document.activeElement;
  const hadFocus = !!(a && c.node.contains(a));
  if (hadFocus && typeof a.blur === 'function') a.blur();
  c.node.remove();
  // odak kartin icindeydiyse serite (klavye kullanicisi yerini kaybetmesin)
  if (hadFocus && S.strip && S.strip.isConnected) { try { S.strip.focus({ preventScroll: true }); } catch { /* odak verilemedi */ } }
  if (next) pump();
}

function enqueue(id) {
  if (!id) return false;
  if (S.queue.includes(id) || (S.card && S.card.id === id)) return true;
  if (S.queue.length >= QUEUE_MAX) return false;
  S.queue.push(id);
  return true;
}

function pump() {
  if (S.card || !S.built || !active() || held()) return;
  const byId = listById(presentSource());
  while (S.queue.length) {
    const b = byId.get(S.queue.shift());
    if (b) { openCard(b); return; }
  }
}

function renderStrip(list) {
  const b = active() && !held() ? stripBulletin(list) : null;
  if (!b) {
    if (S.strip) {
      const a = document.activeElement;
      if (a && S.strip.contains(a) && typeof a.blur === 'function') a.blur();
      S.strip.remove();
    }
    // v14 duzeltme R4-11: kalkan seridin gozlemcisi de kesilir (serit her gelip gidiste yeni gozlemci birikiyordu)
    if (S.stripRo) { try { S.stripRo.disconnect(); } catch { /* yok */ } S.observers = S.observers.filter((x) => x !== S.stripRo); }
    S.stripRo = null;
    S.strip = null;
    S.stripId = '';
    if (S.wrap) S.wrap.style.setProperty('--present-strip-h', '0px');
    return;
  }
  const text = String(b.text || '').replace(/\s+/g, ' ').trim();
  const n = Array.isArray(b.media) ? b.media.length : 0;
  const shown = `${sourceHead(b) ? `${sourceHead(b)}: ` : ''}${text || mediaCountText(n)}`;
  if (!S.strip) {
    S.strip = el('button.present-strip.zm-noprint', { type: 'button', onclick: onStripClick });
    S.wrap.append(S.strip);
    S.stripRo = observeSize(S.strip, '--present-strip-h');
  }
  S.stripId = b.id;
  S.strip.setAttribute('aria-label', t('Son bülteni büyüt: {text}', 'Enlarge the latest bulletin: {text}', { text: shown }));
  clear(S.strip);
  S.strip.append(svgIcon('bell', 'present-strip-ico'),
    el('span.present-strip-text', {}, shown),
    el('span.present-strip-time', {}, fmtTime(b.createdAt || 0)));
  if (n && text) S.strip.append(el('span.present-strip-media', {}, svgIcon('image'), el('span', {}, String(n))));
}

// Seride tiklama: kart elle acilir ve kendiliginden kapanmaz; ayni elle acilmis kart aciksa kapanir
function onStripClick() {
  const b = listById(presentSource()).get(S.stripId);
  if (!b) return;
  if (S.card && S.card.id === b.id) {
    if (S.card.manual) { closeCard(); return; }
    stopTimer(S.card.timer);
    S.card.timer = null;
    S.card.manual = true;
    return;
  }
  openCard(b, { manual: true });
}

// Herkese acik kumeyi tazeler. opening: sunum acildi (ya da yazdirma bitti), son 10 dakika karti aranir.
function refreshBulletins({ opening = false } = {}) {
  const list = presentSource();
  // v14 duzeltme R2-1: taraf gozundeyken herkese acik kume izlenemez (ham liste okunmaz). Bu arada gelen bultenin
  // varis saati bilinmez: gozden cikinca ilk tazelemede sayfa acilisindaki gibi varis 0 sayilir, "son 10 dakika" karti
  // olmaz (eskiden cikis ani varis sayiliyordu ve 11 dakikalik bulten projeksiyona yeni diye geliyordu).
  if (!list) { if (S.known !== null) S.blind = true; return; }
  const now = Date.now();
  const d = diffPublic(S.known, list, { now, initial: S.known === null || S.blind });
  S.blind = false;
  S.known = d.known;
  // gizlenen ya da silinen bulten projeksiyonda bir an bile kalmaz
  for (const id of d.removed) {
    S.queue = S.queue.filter((x) => x !== id);
    if (S.card && S.card.id === id) closeCard({ next: false });
  }
  if (!S.built) return;
  const byId = listById(list);
  if (S.card && d.edited.includes(S.card.id) && byId.get(S.card.id)) fillCard(S.card.node, byId.get(S.card.id));
  const planned = new Set(planCards(d.added, { presenting: store.isPresenting(), printing: printing() }).filter(enqueue));
  // sunum acikken gelip kart olamayan (toplu yama, dolu kuyruk) bulten seritte goruldu: sonra "son 10 dakika" karti olmaz
  if (active()) for (const id of d.added) if (!planned.has(id)) S.shown.add(id);
  if (opening && active()) enqueue(catchUpCard(S.known, list, S.shown, now));
  renderStrip(list);
  pump();
}

// ---------------------------------------------------------------- olcu, bosta, Esc

function observeSize(node, prop) {
  const set = () => { if (S.wrap) S.wrap.style.setProperty(prop, `${node.isConnected ? node.offsetHeight : 0}px`); };
  set();
  if (typeof ResizeObserver === 'function') {
    const ro = new ResizeObserver(set);
    ro.observe(node);
    S.observers.push(ro);
    return ro;
  }
  return null;
}

// #present-exit (main.js) sag ustte kalir; baslik onun genisligi kadar yer birakir
function watchExit() {
  const exit = document.getElementById('present-exit');
  if (!exit || !S.built) return;
  const set = () => { if (S.wrap) S.wrap.style.setProperty('--present-exit-w', `${exit.isConnected ? exit.offsetWidth : 0}px`); };
  set();
  if (typeof ResizeObserver === 'function') {
    const ro = new ResizeObserver(set);
    ro.observe(exit);
    S.observers.push(ro);
  }
}

// Fare 3 sn hareketsiz kalinca denetimler soluklasir (present.css #map-wrap.present-idle); tek setTimeout
function wake() {
  if (!S.wrap || !S.built) return;
  S.wrap.classList.remove('present-idle');
  stopTimer(S.idleTimer);
  S.idleTimer = later(() => { S.idleTimer = null; if (S.built && S.wrap) S.wrap.classList.add('present-idle'); }, idleMs);
}

const WAKE_EVENTS = ['pointermove', 'pointerdown', 'keydown'];

function consume(e) {
  e.preventDefault();
  e.stopPropagation();
}

// Esc sirasi (SPEC-v14 3.6): pencere ya da yazdirma varken dokunulmaz; once kart, sonra ulke karti, sonra QR paneli; yoksa main.js cikar.
function onKey(e) {
  if (!e || e.key !== 'Escape' || !S.built || !store.isPresenting()) return;
  if (document.querySelector('.modal-backdrop')) return;
  if (printing()) return;
  if (S.card) { closeCard(); consume(e); return; }
  const gov = document.getElementById('present-gov');
  if (gov) { store.emit('presentPick', null); consume(e); return; }
  if (S.qrOpen) { setQr(false); consume(e); }
}

// ---------------------------------------------------------------- kur ve kaldir

function build() {
  if (S.built || !active()) return;
  const wrap = document.getElementById('map-wrap');
  if (!wrap) return;
  S.wrap = wrap;
  S.built = true;
  S.scale = readPresentScale(globalThis.localStorage);
  wrap.setAttribute('data-present-scale', S.scale);
  buildHead();
  S.live = el('div#present-live.sr-only.zm-noprint', { role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true' });
  // v14 duzeltme R3-11: baslik ve QR paneli harita kabinin basinda (Tab ile once onlar; konum mutlak, gorunum ayni)
  wrap.prepend(S.head, S.qrPanel);
  wrap.append(S.live);
  observeSize(S.head, '--present-head-h');
  mountSlot();
  // #present-exit renderPresenting'te bu dinleyiciden sonra kurulur
  later(watchExit, 0);
  for (const ev of WAKE_EVENTS) document.addEventListener(ev, wake, { passive: true });
  wake();
}

// Kapanis: ogeler gizlenmez, DOM'dan kaldirilir (SPEC-v14 3.1). Odak bu ogelerdeyse once blur: presentExitFocus odagi
// sunumu acan ogeye dondurur (bu dinleyici renderPresenting'den once kosar; moduller wireStore'dan once baslatilir).
function teardown() {
  if (!S.built) return;
  const mine = [S.head, S.qrPanel, S.card && S.card.node, S.strip, S.live].filter(Boolean);
  const a = document.activeElement;
  if (a && mine.some((n) => n.contains(a)) && typeof a.blur === 'function') a.blur();
  unmountSlot();
  for (const id of S.timers) clearTimeout(id);
  S.timers.clear();
  S.idleTimer = null;
  for (const ro of S.observers) { try { ro.disconnect(); } catch { /* yok */ } }
  S.observers = [];
  for (const ev of WAKE_EVENTS) document.removeEventListener(ev, wake, { passive: true });
  for (const n of mine) n.remove();
  S.card = null;
  S.queue = [];
  S.qrOpen = false;
  S.qrSeq++;
  if (S.wrap) {
    S.wrap.classList.remove('present-idle');
    S.wrap.removeAttribute('data-present-scale');
    for (const p of ['--present-head-h', '--present-strip-h', '--present-exit-w']) S.wrap.style.removeProperty(p);
  }
  Object.assign(S, { built: false, head: null, info: null, slotEl: null, scaleBtns: [], qrBtn: null, qrPanel: null, strip: null, stripRo: null, stripId: '', live: null });
}

function onPresenting(on) {
  if (on) {
    // masanin az onceki bildirimleri (gizli ekonominin ay ozeti, geri alinan hamle) perdeye cikmaz
    const toasts = document.getElementById('toast-root');
    if (toasts) clear(toasts);
    build();
  } else teardown();
  refreshBulletins({ opening: !!on });
}

// Yazdirma (D kolu) body.zm-printing sinifini kaldirinca sunum hala aciksa: eksikse kur, son 10 dakika kartina bak
function watchPrinting() {
  if (typeof MutationObserver !== 'function' || !document.body) return;
  let was = printing();
  new MutationObserver(() => {
    const now = printing();
    if (now === was) return;
    was = now;
    if (!now && store.isPresenting()) {
      build();
      refreshBulletins({ opening: true });
    }
  }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
}

export function initPresent() {
  if (S.inited) return;
  S.inited = true;
  // sunum yalniz Kriz Masasinda var; rol degisirse sayfa zaten yeniden yuklenir (main.js)
  if (!store.isAdmin()) return;
  store.on('presenting', onPresenting);
  // D-23: dokunulan ulkenin herkese acik karti (present-gov.js ilk dokunusta iner)
  store.on('presentPick', (sel) => { if (sel || document.getElementById('present-gov')) bring(() => import('./present-gov.js')).then((m) => m.showPresentGov(sel)).catch((e) => console.error('[present] ulke karti', e)); });
  // setViewAs sunumu 'presenting' olayi yaymadan kapatir
  store.on('viewAs', () => { if (!store.isPresenting() && S.built) teardown(); });
  // SPEC-v17 B: onizleme baslayinca acik kart kuyrugun basina doner, serit kalkar; bitince ikisi de geri gelir
  store.on('preview', () => {
    if (!S.built) return;
    if (held()) {
      if (S.card) {
        const id = S.card.id;
        closeCard({ next: false });
        S.queue = [id, ...S.queue.filter((x) => x !== id)].slice(0, QUEUE_MAX);
      }
      renderStrip(presentSource() || []);
      return;
    }
    renderStrip(presentSource() || []);
    if (!S.remoteOpen) pump();
  });
  store.on('change', (d) => {
    if (!d || d.full || d.session) {
      if (S.built) renderHeadInfo();
      const code = (store.raw.session && store.raw.session.code) || '';
      if (S.qrOpen && code !== S.qrCode) fillQr();
    }
    if (!d || d.full || d.bulletins) refreshBulletins();
  });
  onPresentSlots((name) => { if (name === 'clock') mountSlot(); });
  document.addEventListener('keydown', onKey, true);
  watchPrinting();
  if (store.isPresenting()) onPresenting(true); // parca inmeden sunuma gecildi (yavas baglanti)
  else refreshBulletins();
}

export const init = initPresent;

// ---------------------------------------------------------------- yalniz testler icin
export function presentState() {
  return {
    built: S.built, cardId: S.card ? S.card.id : '', manual: !!(S.card && S.card.manual), queue: [...S.queue],
    stripId: S.stripId, qrOpen: S.qrOpen, scale: S.scale, announced: S.announced,
  };
}
export function _setIdleMsForTest(ms) { idleMs = ms; }
export function _setCardMsForTest(ms) { cardMsOverride = ms; }

// ---------------------------------------------------------------- SPEC-v16 4 (kol B): uzaktan komut kancalari
// present-remote.js Kriz Masasinin gonderdigi komutu bu sekmede uygular. Kaynak yine presentSource() (sunumda yalniz
// herkese acik bultenler); odak calinmaz, kart elle acilmis gibi kalir (kendiliginden kapanmaz).

// Bulten kartini kimlikle elle acar. Sunum ekrani degilse ya da bulten bu sekmenin herkese acik listesinde yoksa false.
export function showBulletinCard(id) {
  if (!S.built || !active() || typeof id !== 'string') return false;
  // SPEC-v17 B: uzaktan bulten komutu gelince tur onizlemesi kapanir, sonra kart acilir (oynatici 'preview' ile kapanir).
  // v17 duzeltme R4-1: kapanis kuyruktaki karti kendiliginden acmaz (yoksa acilip hemen kapanir ve kaybolurdu); istenen
  // kart kuyruktan cikar (kapaninca ikinci kez acilmasin), bekleyenler sirasini korur ve istenen kart kapaninca acilir.
  if (held()) {
    S.queue = S.queue.filter((x) => x !== id);
    S.remoteOpen = true;
    try { store.setPreview(null); } finally { S.remoteOpen = false; }
  }
  const b = listById(presentSource()).get(id);
  if (!b) { pump(); return false; }
  if (S.card && S.card.id === id) {
    // ayni kart otomatik aciksa elle kipe gecer (onStripClick ile ayni); duyuru tek satir
    stopTimer(S.card.timer);
    S.card.timer = null;
    S.card.manual = true;
    announce(b);
    return true;
  }
  openCard(b, { manual: true });
  return true;
}

// Acik bulten kartini kapatir (x dugmesi ile ayni yol); kart yoksa false
export function closeBulletinCard() {
  if (!S.card) return false;
  closeCard();
  return true;
}

// Sunum ekraninin canli bolgesine tek satir duyuru (#present-live); sunum kurulu degilse false
export function presentAnnounce(text) {
  if (!S.live || !text) return false;
  S.live.textContent = '';
  later(() => { if (S.live) { S.live.textContent = String(text); S.announced++; } }, 30);
  return true;
}
