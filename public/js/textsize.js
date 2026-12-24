// Zorby Map: kurgusal Model BM kriz haritasi. Kisisel yazi boyutu tercihi (SPEC-v18 bolum 6, K4); zararsiz arayuz kodu.
// Iki ayri, yerel tercih: arayuz yazisi 1 / 1,15 / 1,3 (zorby.uiScale) ve harita etiketleri 1 / 1,25 / 1,5
// (zorby.labelScale). Tercih yalniz bu tarayicidadir: sunucuya hicbir sey gitmez, baska kullanicinin ekrani degismez.
// Uygulama: html[data-ui-scale] ve html[data-label-scale]; oznitelik yalniz carpan 1 degilken konur (K-5), boylece
// varsayilanda textsize.css'teki hicbir kural eslesmez. Ilk boyamada theme.js ayni oznitelikleri yazar (yazi sicramasi
// yok); bu modul yalniz pencereden gelen secimi uygular.
// Ust cubuk: ikinci sigdirma dongusu kurulmaz (K-3, U-2). sessionclock.js'teki dongu carpan 1 degilken 6 basamaga
// uzar; burada yalniz carpan degisince requestTopbarFit cagrilir. Etiket carpani degisince store 'labelScale' yayar,
// render.js etiket carpismasini yeniden cozer (K-20).
// Sunum kipinde etiketleri sunum olcegi belirler (textsize.css :not(.presenting)); yazdirmada iki tercih de 1.
import { store } from './store.js';
import { el, modal } from './ui.js';
import { registerAccountMenuRows } from './account-menu.js';
import { requestTopbarFit } from './sessionclock.js';
import { t } from '/shared/i18n.js';

export const UI_SCALES = Object.freeze(['1', '1.15', '1.3']);
export const LABEL_SCALES = Object.freeze(['1', '1.25', '1.5']);
export const UI_SCALE_KEY = 'zorby.uiScale';
export const LABEL_SCALE_KEY = 'zorby.labelScale';
const UI_ATTR = 'data-ui-scale';
const LABEL_ATTR = 'data-label-scale';

// ---------------------------------------------------------------- saf yardimcilar (test/v18-yazi-boyutu.test.js)

function readFrom(storage, key, list) {
  try {
    const v = storage ? storage.getItem(key) : null;
    return list.includes(v) ? v : '1';
  } catch { return '1'; }
}

function writeTo(storage, key, list, v) {
  if (!list.includes(v) || !storage) return false;
  try { storage.setItem(key, v); return true; } catch { return false; }
}

export const readUiScale = (storage) => readFrom(storage, UI_SCALE_KEY, UI_SCALES);
export const readLabelScale = (storage) => readFrom(storage, LABEL_SCALE_KEY, LABEL_SCALES);
export const writeUiScale = (storage, v) => writeTo(storage, UI_SCALE_KEY, UI_SCALES, v);
export const writeLabelScale = (storage, v) => writeTo(storage, LABEL_SCALE_KEY, LABEL_SCALES, v);

function setAttr(root, attr, list, v) {
  if (list.includes(v) && v !== '1') root.setAttribute(attr, v);
  else root.removeAttribute(attr);
}

// Verilen tercihi html ogesine yazar; verilmeyen tercihe dokunmaz. 1 ve gecersiz deger ozniteligi kaldirir.
export function applyScales(root, { ui, label } = {}) {
  if (!root || typeof root.setAttribute !== 'function') return;
  if (ui !== undefined) setAttr(root, UI_ATTR, UI_SCALES, ui);
  if (label !== undefined) setAttr(root, LABEL_ATTR, LABEL_SCALES, label);
}

const docRoot = () => (typeof document !== 'undefined' ? document.documentElement : null);
const storage = () => {
  try { return globalThis.localStorage || null; } catch { return null; }
};

// Gecerli tercih sayfadaki oznitelikten okunur: depo kapaliyken de secim bu sayfada gecerlidir
export function currentScales() {
  const root = docRoot();
  const get = (attr, list) => {
    const v = root && typeof root.getAttribute === 'function' ? root.getAttribute(attr) : null;
    return list.includes(v) ? v : '1';
  };
  return { ui: get(UI_ATTR, UI_SCALES), label: get(LABEL_ATTR, LABEL_SCALES) };
}

// ---------------------------------------------------------------- uygulama

export function setUiScale(v) {
  if (!UI_SCALES.includes(v)) return false;
  const changed = currentScales().ui !== v;
  applyScales(docRoot(), { ui: v });
  writeUiScale(storage(), v);
  if (changed) {
    requestTopbarFit();
    store.emit('uiScale', v);
  }
  return changed;
}

export function setLabelScale(v) {
  if (!LABEL_SCALES.includes(v)) return false;
  const changed = currentScales().label !== v;
  applyScales(docRoot(), { label: v });
  writeLabelScale(storage(), v);
  if (changed) store.emit('labelScale', v);
  return changed;
}

export function resetScales() {
  setUiScale('1');
  setLabelScale('1');
}

const STEP_NAMES = () => [t('Normal', 'Normal'), t('Büyük', 'Large'), t('Daha büyük', 'Larger')];

// ---------------------------------------------------------------- hesap menusu satiri

// Herkes gorur: Kriz Masasi, delege, gozlemci; taraf gozunde ve kayit onizlemesinde de (yazma degil, kisisel gorunum)
export function textSizeMenuRows() {
  const { ui, label } = currentScales();
  const step = Math.max(UI_SCALES.indexOf(ui), LABEL_SCALES.indexOf(label));
  return [{
    label: t('Yazı boyutu…', 'Text size…'), icon: 'label',
    hint: step > 0 ? STEP_NAMES()[step] : undefined,
    title: t('Yalnız bu tarayıcıda; başkalarının ekranı değişmez.', 'Only in this browser; nobody else\'s screen changes.'),
    onClick: () => setTimeout(openTextSizeDialog, 0),
  }];
}

// ---------------------------------------------------------------- pencere

let groupSeq = 0;

// radiogroup kalibi (present.js onScaleKey): ok tuslari secimi gezdirir ve uygular, Home ve End uclara gider; Tab
// gruba bir kez girer (yalniz secili dugme tabindex 0)
function scaleGroup({ title, hint, list, get, set }) {
  const id = `ts-group-${++groupSeq}`;
  const btns = [];
  const sync = () => {
    const v = get();
    for (const b of btns) {
      const on = b.dataset.scale === v;
      b.setAttribute('aria-checked', on ? 'true' : 'false');
      b.setAttribute('tabindex', on ? '0' : '-1');
    }
  };
  const choose = (v, focus) => {
    set(v);
    sync();
    if (focus) {
      const b = btns.find((x) => x.dataset.scale === v);
      if (b) b.focus();
    }
  };
  const names = STEP_NAMES();
  list.forEach((v, i) => {
    btns.push(el('button.ts-opt', { type: 'button', role: 'radio', dataset: { scale: v }, onclick: () => choose(v, false) }, names[i]));
  });
  const group = el('div.ts-scale', {
    role: 'radiogroup', 'aria-labelledby': id,
    onkeydown: (e) => {
      const i = list.indexOf(get());
      let next = -1;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = Math.max(0, i - 1);
      else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = Math.min(list.length - 1, i + 1);
      else if (e.key === 'Home') next = 0;
      else if (e.key === 'End') next = list.length - 1;
      if (next < 0) return;
      e.preventDefault();
      choose(list[next], true);
    },
  }, ...btns);
  sync();
  const box = el('div.ts-group', {},
    el('div.ts-group-head', {}, el(`span#${id}.ts-group-title`, {}, title), el('span.ts-group-hint', {}, hint)),
    group);
  return { box, sync };
}

export function openTextSizeDialog() {
  const ui = scaleGroup({
    title: t('Arayüz yazısı', 'Interface text'),
    hint: t('Paneller, menüler ve pencereler', 'Panels, menus and dialogs'),
    list: UI_SCALES, get: () => currentScales().ui, set: setUiScale,
  });
  const labels = scaleGroup({
    title: t('Harita etiketleri', 'Map labels'),
    hint: t('Öğe başlıkları, ülke ve yer adları; ikonlar aynı kalır', 'Item titles, country and place names; icons stay the same'),
    list: LABEL_SCALES, get: () => currentScales().label, set: setLabelScale,
  });
  const body = el('div.ts-body', {},
    el('p.ts-intro', {}, t('Yalnız bu tarayıcıda geçerlidir. Başkalarının ekranı değişmez, sunucuya bir şey gitmez.',
      'Applies only in this browser. Nobody else\'s screen changes and nothing is sent to the server.')),
    ui.box,
    labels.box,
    el('p.ts-note', {}, t('Sunum kipinde harita etiketlerini sunum ölçeği belirler. Yazdırılan sayfa her zaman normal boyuttadır.',
      'In presentation mode the presentation scale sets map label size. Printed pages always use the normal size.')),
    el('p.ts-note', {}, t('Daha da büyütmek için tarayıcının yakınlaştırmasını kullanın (Ctrl + ya da Cmd +).',
      'To go even bigger, use your browser zoom (Ctrl + or Cmd +).')));
  return modal({
    title: t('Yazı boyutu', 'Text size'),
    body,
    extraClass: 'ts-dialog',
    autoFocusInput: false,
    actions: [
      { label: t('Varsayılana dön', 'Reset to default'), onClick: () => { resetScales(); ui.sync(); labels.sync(); return false; } },
      { label: t('Kapat', 'Close'), kind: 'primary', value: null },
    ],
  });
}

// ---------------------------------------------------------------- kurulum

let inited = false;
export function initTextSize() {
  // theme.js ilk boyamada yazdi; depodaki tercih ile sayfa ayni olsun (theme.js'in okuyamadigi durum dahil)
  const s = storage();
  applyScales(docRoot(), { ui: readUiScale(s), label: readLabelScale(s) });
  if (inited) return;
  inited = true;
  registerAccountMenuRows('view', textSizeMenuRows);
}

export const init = initTextSize;
