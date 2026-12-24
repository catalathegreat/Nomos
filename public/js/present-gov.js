// Zorby Map: kurgusal Model BM kriz haritasi. SPEC-v44 3.5 (D-23): sunum ekraninda dokunulan ulkenin herkese acik durumu, buyuk harfli tek kart.
// Veri sunumun goruntuleyicisinden gelir (store.view(), PUBLIC_VIEWER): gizli bolum, aylik net, tesis rakami ve delegasyon burada yoktur.
// Ayni ulkeye, bos yere ya da X'e dokununca (Esc de) kapanir; tarih ilerleyince degerler yenilenir. Salt okunur, zararsiz arayuz kodu.
import { store } from './store.js';
import { el, clear } from './ui.js';
import { svgIcon } from './map.js';
import { t } from '/shared/i18n.js';
import * as M from './gov-model.js';
import { ownerName, ownerColor } from './gov-names.js';
import { dialGrid, dialNode } from './gov-dialog.js';
import { govModel } from './panels/gov-card.js';

const ID = 'present-gov';
let open = ''; // gosterilen ulke

export function closePresentGov() {
  const node = document.getElementById(ID);
  open = '';
  if (node) node.remove();
}

function draw() {
  const wrap = document.getElementById('map-wrap');
  const m = open && store.isPresenting() ? govModel(open) : null;
  const dials = m && m.card ? M.headlineDials(m.view.card, m.sum, m.view.explain) : [];
  if (!wrap || !dials.length) { closePresentGov(); return false; }
  let node = document.getElementById(ID);
  if (!node) { node = el(`section#${ID}.zm-noprint`, { 'aria-live': 'polite' }); wrap.append(node); }
  const name = ownerName(open);
  const color = ownerColor(open);
  node.setAttribute('aria-label', t('{c}: ülke durumu', '{c}: country status', { c: name }));
  clear(node);
  node.append(
    el('div.pgov-head', {}, el('span.pgov-stripe', { 'aria-hidden': 'true', style: color ? { background: color } : undefined }), el('h3.pgov-name', {}, name),
      el('button.icon-btn.pgov-x', { type: 'button', title: t('Kapat', 'Close'), 'aria-label': t('Kapat', 'Close'), onclick: closePresentGov }, svgIcon('x'))),
    dialGrid(dials.map((d) => dialNode(d)), { compact: true }));
  return true;
}

// sel: store.select yuku. Durumu olmayan (ya da herkese acik degeri bulunmayan) ulkede kart cikmaz
export function showPresentGov(sel) {
  const id = sel && (sel.kind === 'country' || sel.kind === 'item') ? sel.id : '';
  open = id && id !== open ? id : '';
  return draw();
}

store.on('change', (d) => { if (open && (!d || !d.meta)) draw(); });
for (const ev of ['fxLib', 'countriesLoaded']) store.on(ev, () => { if (open) draw(); });
for (const ev of ['presenting', 'viewAs']) store.on(ev, () => { if (!store.isPresenting()) closePresentGov(); });
