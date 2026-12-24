// Baglanti yokken yazan denetimlerin pasiflestirilmesi (gece 9 Kas O4 kalibi, ogle turu: sol panel ve Ozellikler).
// DOM'a yalniz verilen dugumler uzerinden dokunur; Node testinde sahte dugumlerle sinanir (test/ogle-istemci.test.js).
// Kural: yalniz burada kapatilan denetim (data-zm-offline) baglanti gelince geri acilir; zaten kapali olana (ornek
// dosyasi olmayan kriz turunun Geri don dugmesi) dokunulmaz.
// Isaretler:
//   data-zm-write = sunucuya yazan denetim (sol panelde Harita, Taraflar, Gecmis sekmeleri). Isaretsiz denetim
//                   (arama, daraltma, goz, suzgec, "Haritada goster") baglanti yokken de calisir.
//   data-zm-local = yazmayan denetim. Ozellikler panelinde varsayilan "metin kutusu disi hepsi pasif" kuralinin
//                   istisnasi (ornek "Haritada goster", "Gorseli yukle").
import { t } from '/shared/i18n.js';

export const WRITE_SELECTOR = '[data-zm-write]';

export function offlineWriteText() {
  return t('Bağlantı yok: bu işlem bağlantı gelince açılır.', 'Offline: this action comes back when the connection returns.');
}

function dataOf(node) {
  if (!node) return null;
  if (!node.dataset) node.dataset = {};
  return node.dataset;
}

// Dugumu "yazan" olarak isaretler; ayni dugumu dondurur (el(...) cagrisina sarilabilsin)
export function markWrite(node) {
  const d = dataOf(node);
  if (d) d.zmWrite = '1';
  return node;
}

// Dugumu "yazmayan" olarak isaretler (Ozellikler panelinde baglanti yokken de acik kalir)
export function markLocal(node) {
  const d = dataOf(node);
  if (d) d.zmLocal = '1';
  return node;
}

export function isLocalControl(node) {
  return !!(node && node.dataset && node.dataset.zmLocal);
}

// Tek denetim. Doner: true = bu cagri durumu degistirdi
export function setOfflineDisabled(node, offline) {
  if (!node) return false;
  const d = dataOf(node);
  if (offline) {
    if (node.disabled) return false;
    node.disabled = true;
    d.zmOffline = '1';
    return true;
  }
  if (!d.zmOffline) return false;
  node.disabled = false;
  delete d.zmOffline;
  return true;
}

export function syncOfflineNodes(nodes, connected) {
  let n = 0;
  for (const node of nodes || []) if (setOfflineDisabled(node, !connected)) n++;
  return n;
}

// Kok altindaki yazan denetimler (data-zm-write). Panel her cizimden sonra ve 'connection' olayinda cagirir.
export function syncOfflineControls(root, connected, selector = WRITE_SELECTOR) {
  if (!root || typeof root.querySelectorAll !== 'function') return 0;
  return syncOfflineNodes(root.querySelectorAll(selector), connected);
}

// Acilir menu satiri: yazan satir baglanti yokken pasif ve ipucu iki dilli (popupMenu disabled/title destekler)
export function offlineMenuItem(item, connected) {
  if (!item || connected) return item;
  return { ...item, disabled: true, title: offlineWriteText() };
}
