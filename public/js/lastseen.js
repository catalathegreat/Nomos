// Zorby Map: kurgusal Model BM kriz haritasi. Son bilinen konum isaretleri (v19, 22 Kasim 2026 karari; shared/lastseen.js).
// Istihbarat acilisi geri alinirken Kriz Masasi "Son bilinen konumu birak" sectiyse, ikonu artik goremeyen taraf o ana
// kadar gordugu konumu ve gorunumu soluk, hareketsiz bir isaret olarak gorur. Isaret store.view().lastSeen'den cizilir:
// delege yalniz kendi isaretlerini alir (sunucu suzer), Kriz Masasi hepsini gorur, kimin icin oldugunu okur ve
// kaldirabilir. "Taraf gozuyle bak" o tarafin isaretlerini, sunum (herkese acik gorunum) hicbirini gostermez.
// Isaret surukelenmez, secilmez; tiklayinca kucuk bir bilgi kutusu acilir.
import * as icons from './icons.js';
import { el, guard, fmtWhen, confirmBox } from './ui.js';
import { t, pick } from '/shared/i18n.js';
import { formatGameDate } from '/shared/schema.js';
import { nearLng } from './view-copy.js';

export const LAST_SEEN_PANE = 'zLastSeen';
const LAST_SEEN_PANE_Z = 590; // canli ikonlarin (zMarkers 600) hemen altinda: ikon yeniden acilirsa ustte durur

let ctx = null;
let map = null;
let store = null;
let group = null;
let sig = '';
const drawn = new Map(); // isaret kimligi -> Leaflet marker
const stored = new Map(); // isaret kimligi -> saklanan boylam (SPEC-v30: cizim gorunum merkezine en yakin kopyada)

// "son goruldu" metni: oyun tarihi (varsa) ve gercek saat
export function seenText(mark) {
  const parts = [];
  const gd = mark && mark.gameDate ? formatGameDate(mark.gameDate) : '';
  if (gd) parts.push(t('oyun tarihi {d}', 'game date {d}', { d: gd }));
  const real = mark && mark.at ? fmtWhen(mark.at) : '';
  if (real) parts.push(t('gerçek saat {t}', 'real time {t}', { t: real }));
  return parts.length ? t('Son görüldü: {when}', 'Last seen: {when}', { when: parts.join(' · ') }) : t('Son görüldü', 'Last seen');
}

// Isaretin kimin icin oldugu (yalniz Kriz Masasi; delegenin kopyasinda for alani yoktur)
export function ownerNames(mark) {
  const who = mark && mark.for && typeof mark.for === 'object' ? mark.for : null;
  if (!who || !store) return [];
  const groups = (store.raw.groups || []).filter((g) => (who.groups || []).includes(g.id))
    .map((g) => t('{name} (grup)', '{name} (group)', { name: pick(g, 'name') }));
  const profiles = (store.raw.profiles || []).filter((p) => (who.profiles || []).includes(p.id))
    .map((p) => pick(p, 'displayName') || p.username || '');
  return [...groups, ...profiles].filter(Boolean);
}

// Geri alma onayinda "Son bilinen konumu birak" kutusu sunulur mu: ikonu kaybeden biri var ve oge nokta (sunucu yalniz
// nokta ogeye isaret birakir, shared/lastseen.js lastSeenView). effect: shared/intel.js concealEffect sonucu.
export function offersLastSeen(item, effect, loseCount) {
  const g = item && item.geometry;
  return !!g && g.type === 'Point' && !(effect && effect.stays) && loseCount > 0;
}

export function markTitle(mark) {
  const v = (mark && mark.view) || {};
  return pick(v, 'title') || t('Adsız ikon', 'Untitled icon');
}

function factionLabel(mark) {
  const f = mark && mark.factionId ? (store.raw.factions || []).find((x) => x.id === mark.factionId) : null;
  return f ? (pick(f, 'name') || f.name || '') : '';
}

// Kriz Masasi kendi gozuyle mi bakiyor (taraf gozu, sunum ve onizleme salt okunur)
const staffEye = () => !!store && store.isAdmin() && !store.isViewingAs();

export async function removeMarks(ids, { ask = true } = {}) {
  const list = (Array.isArray(ids) ? ids : []).filter((x) => typeof x === 'string');
  if (!list.length || !ctx) return;
  if (ask) {
    const ok = await confirmBox(list.length === 1
      ? t('Bu son bilinen konum işareti kaldırılsın mı? Gören girişler onu artık görmez. Geri al ile geri getirilebilir.',
        'Remove this last known position mark? The sign-ins that see it lose it. Undo brings it back.')
      : t('{n} son bilinen konum işareti kaldırılsın mı? Gören girişler onları artık görmez. Geri al ile geri getirilebilir.',
        'Remove {n} last known position marks? The sign-ins that see them lose them. Undo brings them back.', { n: list.length }),
    { okLabel: t('Kaldır', 'Remove') });
    if (!ok) return;
  }
  await guard(ctx.op('lastSeen:delete', { ids: list }),
    list.length === 1 ? t('İşaret kaldırıldı', 'The mark was removed') : t('{n} işaret kaldırıldı', '{n} marks were removed', { n: list.length }));
}

function popupNode(mark) {
  const v = mark.view || {};
  const rows = Array.isArray(v.forcesView) ? v.forcesView : [];
  const node = el('div.zm-lastseen-pop', {},
    el('div.zm-lastseen-pop-title', {}, markTitle(mark)),
    el('div.zm-lastseen-pop-kind', {}, t('Son bilinen konum', 'Last known position')),
    el('div', {}, seenText(mark)),
    rows.length ? el('ul.zm-lastseen-pop-forces', {}, ...rows.map((r) => el('li', {},
      `${r.approx ? '~' : ''}${Number(r.count).toLocaleString(t('tr-TR', 'en-GB'))} ${pick(r, 'name')}`))) : null,
    el('div.zm-lastseen-pop-note', {}, t('Bu işaret hareket etmez; o anki görüntüdür.', 'This mark does not move; it is the picture from that moment.')));
  if (staffEye() && mark.for) {
    const names = ownerNames(mark);
    const fac = factionLabel(mark);
    node.append(
      el('div.zm-lastseen-pop-who', {}, t('Kimin için: {list}', 'For: {list}', { list: names.join(', ') || t('(giriş yok)', '(no sign-in)') })),
      ...(fac ? [el('div.zm-lastseen-pop-who', {}, t('İkonun tarafı: {name}', 'Party of the icon: {name}', { name: fac }))] : []),
      el('button.btn.sm', { type: 'button', dataset: { lastseenRemove: mark.id }, onclick: () => { map.closePopup(); removeMarks([mark.id]); } },
        t('İşareti kaldır', 'Remove the mark')));
  }
  return node;
}

// Saat rozeti sag ustte (map.css .zm-lastseen-clock: right -6 px, 14 px genis). Kucuk karargahli ikonda flama o koseye
// kadar uzanir: saat flamanin sagindan baslar (rozetin yeri --zm-hq-x, golgesi icin 1 px pay; SPEC-v32 duzeltme 3 R1).
const CLOCK_RIGHT = -6;
const CLOCK_W = 14;
function clockStyle(r) {
  if (!r.hq) return '';
  const left = Math.round((r.hq.badgeX + 1) * 100) / 100;
  return left > r.w - CLOCK_RIGHT - CLOCK_W ? ` style="left:${left}px;right:auto"` : '';
}

export function markIcon(mark) {
  const v = mark.view || {};
  const r = icons.renderIcon(v.icon || {}, { status: v.status || 'active' });
  const tag = `<span class="zm-lastseen-tag">${escapeText(markTitle(mark))}</span>`;
  return window.L.divIcon({
    html: `<span class="zm-lastseen-glyph">${r.html}</span><span class="zm-lastseen-clock"${clockStyle(r)} aria-hidden="true"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="8" cy="8" r="6"/><path d="M8 4.8V8l2.2 1.6"/></svg></span>${tag}`,
    className: 'zm-icon zm-lastseen',
    iconSize: [r.w, r.h],
    iconAnchor: [r.ax, r.ay],
    tooltipAnchor: [Math.round(r.w / 2 - r.ax), Math.round(-r.ay)],
    popupAnchor: [Math.round(r.w / 2 - r.ax), Math.round(-r.ay)],
  });
}

function escapeText(s) {
  return String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function tooltipText(mark) {
  const bits = [markTitle(mark), seenText(mark)];
  if (staffEye() && mark.for) bits.push(t('Kimin için: {list}', 'For: {list}', { list: ownerNames(mark).join(', ') }));
  return bits.join(' · ');
}

function listOf() {
  const v = store.view();
  return Array.isArray(v.lastSeen) ? v.lastSeen.filter((m) => m && m.view && m.view.geometry) : [];
}

function signatureOf(list) {
  const names = staffEye() ? JSON.stringify([(store.raw.profiles || []).map((p) => [p.id, p.displayName, p.displayNameEn]),
    (store.raw.groups || []).map((g) => [g.id, g.name, g.nameEn]), (store.raw.factions || []).map((f) => [f.id, f.name])]) : '';
  return `${staffEye() ? 'a' : 'd'}|${t('tr', 'en')}|${names}|${JSON.stringify(list)}`;
}

export function redraw(force = false) {
  if (!map || !group) return;
  const list = listOf();
  const next = signatureOf(list);
  if (!force && next === sig) return;
  sig = next;
  group.clearLayers();
  drawn.clear();
  stored.clear();
  for (const m of list) {
    const [lng, lat] = m.view.geometry.coordinates;
    const mk = window.L.marker([lat, nearLng(map, lng)], {
      pane: LAST_SEEN_PANE, icon: markIcon(m), keyboard: false, riseOnHover: true, pmIgnore: true, snapIgnore: true,
      title: '', alt: t('Son bilinen konum: {name}', 'Last known position: {name}', { name: markTitle(m) }),
    });
    // dugum verilir: Leaflet duz metni HTML olarak basar, adi kullanici yazar (v49 T-1)
    mk.bindTooltip(el('span', {}, tooltipText(m)), { direction: 'top', className: 'zm-lastseen-tip' });
    mk.bindPopup(() => popupNode(m), { className: 'zm-lastseen-popup', maxWidth: 280, autoPan: true });
    mk.addTo(group);
    drawn.set(m.id, mk);
    stored.set(m.id, lng);
  }
}

// SPEC-v30: gorunum 180'i asinca isaret yeni kopyaya tasinir (yalniz kaydirmasi degisen)
function reshift() {
  for (const [id, mk] of drawn) {
    const want = nearLng(map, stored.get(id));
    const ll = mk.getLatLng();
    if (ll && Number.isFinite(want) && ll.lng !== want) mk.setLatLng([ll.lat, want]);
  }
}

// Isarete git (Kriz Masasinin Savas sekmesindeki listesi)
export function flyToMark(id) {
  const mk = drawn.get(id);
  if (!mk || !map) return;
  map.flyTo(mk.getLatLng(), Math.max(map.getZoom(), 7), { duration: 0.6 });
  setTimeout(() => mk.openPopup(), 650);
}

export function initLastSeen(c) {
  ctx = c;
  map = c.map;
  store = c.store;
  if (!map || typeof map.getPane !== 'function') return;
  if (!map.getPane(LAST_SEEN_PANE)) {
    const pane = map.createPane(LAST_SEEN_PANE);
    pane.style.zIndex = String(LAST_SEEN_PANE_Z);
  }
  group = window.L.layerGroup().addTo(map);
  if (typeof map.on === 'function') map.on('moveend', reshift);
  store.on('change', (d) => { if (!d || !d.meta || d.full) redraw(); });
  for (const ev of ['viewAs', 'preview', 'presentScale']) store.on(ev, () => redraw(true));
  redraw(true);
}
