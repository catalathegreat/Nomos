// Zorby Map: kurgusal Model BM kriz haritasi. "Etki gozu" (docs/SPEC-v36.md 6.2): harita sag ustte, altlik dugmesinin yaninda tek
// dugme. Acikken ulkeye etkisi olmayan her sey solar (gov.css .zm-eco-lens), etkili ikonlar ve rozetleri parlak kalir; altta kisa
// serit "Etki gozu acik ... [Kapat]". Yalniz gorunum: hicbir sey yazmaz, baglanti yokken de calisir. Dugme yalniz izleyici en az bir
// etki rozeti goruyorsa cikar (Kriz Masasi ve sahibin delegasyonu); rakip delege, sunum ve "Gozuyle bak" rozet gormedigi icin dugme
// de yok. Zararsiz arayuz kodu.
import { store } from './store.js';
import { el } from './ui.js';
import { svgIcon } from './map.js';
import { t } from '/shared/i18n.js';
import { economyBadge } from './render.js';
import { setEcoLegend } from './legend.js';

let on = false;
let btn = null;
let strip = null;
let wrap = null;
let pending = false;
let siege = false;

// Izleyicinin gordugu ogelerden en az biri etki rozeti tasiyor mu (render.js economyBadge ile ayni kural)
export function lensAvailable(items, { secretHidden = false } = {}) {
  if (secretHidden || !Array.isArray(items)) return false;
  // yalniz isgal isareti goren rakip delegede dugme yok (rakam ve etki ona gitmez)
  return items.some((it) => { const b = economyBadge(it, { secretHidden }); return !!b && !!(b.model.money || b.model.stab || b.model.other); });
}

// Haritada isgal ya da abluka isareti goruluyor mu (SPEC-v41 4.5; lejantta anlami yazar, rakip delegede de)
export const siegeSeen = (items, { secretHidden = false } = {}) => !secretHidden && Array.isArray(items)
  && items.some((it) => { const b = economyBadge(it); return !!b && !!b.model.siege; });

function otherEye() {
  return typeof store.isOtherEye === 'function' ? !!store.isOtherEye() : !!(store.isViewingAs && store.isViewingAs());
}

export function setLens(value) {
  const next = !!value && !!btn && !btn.hidden;
  on = next;
  if (wrap) wrap.classList.toggle('zm-eco-lens', on);
  if (btn) {
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    btn.classList.toggle('on', on);
  }
  if (strip) strip.hidden = !on;
  return on;
}

function sync() {
  pending = false;
  if (!btn) return;
  const v = store.view();
  const avail = lensAvailable(v && v.items, { secretHidden: otherEye() });
  const held = siegeSeen(v && v.items, { secretHidden: otherEye() });
  const changed = btn.hidden === avail || held !== siege;
  siege = held;
  btn.hidden = !avail;
  if (wrap && wrap.classList.contains('has-lens-btn') !== avail) wrap.classList.toggle('has-lens-btn', avail); // arac cubugu dugmeye yer birakir (map.css)
  if (!avail && on) setLens(false);
  if (changed) setEcoLegend({ available: () => !!btn && !btn.hidden, siege: () => siege, open: () => setLens(true) }); // lejant satiri da tazelenir
}

function schedule() {
  if (pending) return;
  pending = true;
  setTimeout(sync, 60);
}

// Baglamsiz cagri hicbir sey kurmaz (test ve modul kaydi)
export function initEcoLens(c) {
  if (!c || !c.store || typeof document === 'undefined') return;
  wrap = document.getElementById('map-wrap');
  const host = document.getElementById('basemap-container');
  if (!wrap || !host) return;
  const tip = t('Etki gözü: ülkelere etkisi olan ikonları öne çıkar', 'Effect lens: highlight the icons that affect countries');
  btn = el('button.map-fab.eco-lens-btn', {
    type: 'button', title: tip, 'aria-label': tip, 'aria-pressed': 'false', hidden: true,
    onclick: () => setLens(!on),
  }, svgIcon('eye'), el('span.eco-lens-mark', { 'aria-hidden': 'true' }, '+'));
  host.prepend(btn);
  strip = el('div.eco-lens-strip', { role: 'status', hidden: true },
    el('span', {}, t('Etki gözü açık: yalnız ülkelere etkisi olan ikonlar parlak.', 'Effect lens on: only icons that affect countries stay bright.')),
    el('button.btn.sm', { type: 'button', onclick: () => setLens(false) }, t('Kapat', 'Close')));
  wrap.append(strip);
  store.on('change', (d) => { if (!d || !d.meta) schedule(); });
  store.on('viewAs', schedule);
  store.on('preview', schedule);
  store.on('siege', schedule);
  // lejantta rozetin anlami (SPEC-v36 6.2): satir yalniz rozet gorulurken; tiklayinca etki gozu acilir
  setEcoLegend({ available: () => !!btn && !btn.hidden, siege: () => siege, open: () => setLens(true) });
  sync();
}
export const init = initEcoLens;
