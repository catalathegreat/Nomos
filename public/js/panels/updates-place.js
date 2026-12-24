// Gelismeler paneli: bultenin harita konumu cizimleri (SPEC-v15 6). Kurgusal Model BM kriz haritasi; zararsiz arayuz
// kodu. panels/updates.js'i kucuk tutmak icin yazma kutusundaki "Konum" satiri, karttaki "Haritada goster" dugmesi ve
// Kriz Masasinin "Bagli oge artik yok" notu burada cizilir. Durum ve istekler updates.js'te kalir; bu dosya yalniz
// verilen durumu cizer ve kancalari cagirir. Haritadan nokta secme kipi yok: sag tik / uzun basis "Bultene ilistir".
import { el, clear } from '../ui.js';
import { svgIcon } from '../map.js';
import { t } from '/shared/i18n.js';
import { fmtPlace, anchorInView } from '../bulletin-place.js';

// Karttaki dugme. Bu gorunumde gidilecek yer yoksa (bag yok, delege ogeyi gormuyor, oge silinmis) hic cizilmez.
export function placeButton(b, view, onShow) {
  if (!anchorInView(b, view)) return null;
  return el('button.btn.sm.ghost.upd-place-btn', {
    type: 'button',
    'aria-label': t('Bülteni haritada göster', 'Show the bulletin on the map'),
    onclick: () => { if (typeof onShow === 'function') onShow(b); },
  }, svgIcon('target'), ` ${t('Haritada göster', 'Show on map')}`);
}

// Yalniz Kriz Masasi: bag var ama oge ham durumda yok (silinmis; geri al getirirse not kendiliginden kalkar)
export function staleNote(b, raw) {
  if (!b || typeof b.itemId !== 'string' || !b.itemId) return null;
  const items = raw && Array.isArray(raw.items) ? raw.items : [];
  if (items.some((it) => it && it.id === b.itemId)) return null;
  return el('p.upd-muted.upd-place-stale', {}, t('Bağlı öğe artık yok', 'The linked item no longer exists'));
}

// Yazma kutusundaki "Konum" satiri. s: {
//   place, itemId, itemLabel (bagli ogenin basligi ya da ''), canLink (secili oge var mi), canShow (onizleme yapilabilir mi),
//   warnings: [metin], onCentre, onLink, onRemove, onShow }
// Uyari satiri (role="status") host basina bir kez kurulur ve yerinde kalir; yeniden cizimde yalniz metni degisir.
// Her secim degisiminde silinip yeniden eklenen canli bolge ekran okuyucuya gore ya her seferinde okunur ya hic
// okunmazdi (inceleme R3-9). Satirlar ayri kutuda (.upd-place-body) yeniden cizilir.
const parts = new WeakMap(); // host -> { body, warn }

export function renderPlaceRow(host, s) {
  if (!host) return;
  let p = parts.get(host);
  if (!p || p.body.parentNode !== host || p.warn.parentNode !== host) {
    clear(host);
    p = { body: el('div.upd-place-body'), warn: el('p.upd-muted.upd-place-warn', { role: 'status' }) };
    host.append(p.body, p.warn);
    parts.set(host, p);
  }
  const body = p.body;
  clear(body);
  const linked = !!(s.place || s.itemId);
  if (!linked) {
    const centre = el('button.btn.sm.ghost.upd-place-centre', {
      type: 'button', onclick: () => s.onCentre && s.onCentre(),
      title: t('Haritanın şu anki merkezini bültene iliştirir', 'Attaches the current centre of the map to the bulletin'),
    }, svgIcon('target'), ` ${t('Harita merkezini kullan', 'Use the map centre')}`);
    const link = el('button.btn.sm.ghost.upd-place-link', {
      type: 'button', disabled: !s.canLink, onclick: () => s.onLink && s.onLink(),
      title: s.canLink ? t('Haritada seçili öğeyi bültene bağlar', 'Links the item selected on the map to the bulletin')
        : t('Önce haritada bir öğe seçin', 'Select an item on the map first'),
    }, t('Seçili öğeyi bağla', 'Link the selected item'));
    body.append(
      el('div.upd-place-row', {}, centre, link),
      el('p.upd-muted.upd-place-hint', {}, t('Haritada sağ tıklayıp (telefonda uzun basıp) Bültene iliştir\'i de seçebilirsiniz.',
        'You can also right-click the map (long-press on a phone) and choose Attach to a bulletin.')));
  } else {
    const text = s.itemId
      ? t('Öğe: {name}', 'Item: {name}', { name: s.itemLabel || t('bağlı öğe artık yok', 'the linked item no longer exists') })
      : t('Konum: {c}', 'Location: {c}', { c: fmtPlace(s.place) });
    const remove = el('button.icon-btn.upd-place-remove', {
      type: 'button', title: t('Konumu kaldır', 'Remove the location'), 'aria-label': t('Konumu kaldır', 'Remove the location'),
      onclick: () => s.onRemove && s.onRemove(),
    }, svgIcon('x'));
    // kaldir dugmesi yonganin hemen yaninda (dar panelde tek basina alt satira dusmesin; inceleme R3-8)
    body.append(el('div.upd-place-row', {},
      el('span.upd-place-chipgroup', {},
        el('span.upd-place-chip', {}, svgIcon('target'), el('span.upd-place-chip-text', {}, text)),
        remove),
      s.canShow ? el('button.btn.sm.ghost.upd-place-show', {
        type: 'button', 'aria-label': t('İliştirilen yeri haritada göster', 'Show the attached place on the map'),
        onclick: () => s.onShow && s.onShow(),
      }, t('Haritada göster', 'Show on map')) : null));
  }
  const warnText = s.warnings && s.warnings.length ? `${t('Uyarı:', 'Warning:')} ${s.warnings.join(' ')}` : '';
  if (p.warn.textContent !== warnText) p.warn.textContent = warnText;
  p.warn.hidden = !warnText;
}
