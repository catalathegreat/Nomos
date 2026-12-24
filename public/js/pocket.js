// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Cevrilen birlikler (docs/SPEC-v46.md, O11), yalniz Kriz Masasi: hesap
// shared/encircle.js; burada birlik panelindeki ve Savas sekmesindeki oneri ile cevrilme haberi durur. Ikmali kesen hep masanin dugmesidir.
import { store } from './store.js';
import { op } from './api.js';
import { el, guard, toast } from './ui.js';
import { markLocal, markWrite } from './offline.js';
import { focusItem, itemTitle } from './render.js';
import { registerUnitNote } from './unit-registry.js';
import { balanceOf } from './unit-text.js';
import { t } from '/shared/i18n.js';
import { encircled } from '/shared/encircle.js';

const WAIT_MS = 150;
const LIST = 4;

let pocket = new Map(); // ikon -> cevreleyenler
let timer = 0;
let input = null; // son hesabin birlikleri; ayni kaldiysa hesap yinelenmez (iliski ve tur degisince sifirlanir)
let seen = null; // son hesabin { date, applied }: haber yalniz tarih ilerleyince ya da sonuc uygulaninca verilir, ikon tasirken degil

const desk = () => store.isAdmin() && !store.isViewingAs() && !(typeof store.isPreviewing === 'function' && store.isPreviewing());
const moment = () => ({ date: ((store.raw.session || {}).settings || {}).gameDate || '', applied: (store.raw.battles || []).filter((b) => b.applied).length });
const nameOf = (id) => { const it = store.rawItem(id); return it ? itemTitle(it) : ''; };
const namesOf = (ids) => {
  const list = ids.map(nameOf).filter(Boolean);
  return list.length > 3 ? t('{l} ve {n} birlik daha', '{l} and {n} more', { l: list.slice(0, 3).join(', '), n: list.length - 3 }) : list.join(', ');
};
// Cevrilmis ve ikmali hala acik birlikler
export const pocketOpen = () => [...pocket.keys()].filter((id) => { const it = store.rawItem(id); return it && it.cutOff !== true; });
export const pocketSig = () => pocketOpen().map((id) => [id, nameOf(id), pocket.get(id)]);

const cut = (ids) => guard(ids.length === 1 ? op('item:update', { id: ids[0], patch: { cutOff: true } }) : op('items:bulkUpdate', { ids, patch: { cutOff: true } }),
  ids.length === 1 ? t('{n}: ikmali kesildi', '{n}: supply cut', { n: nameOf(ids[0]) }) : t('{n} birliğin ikmali kesildi', 'Supply cut for {n} units', { n: ids.length }));
const cutHint = () => (balanceOf().siegeDrain > 0 ? t('İkmali kesilince cephanesi ve morali oyun tarihiyle erir.', 'Once supply is cut, its ammunition and morale wear down with the game date.')
  : t('İkmali kesilince ateş gücü ve morali düşer.', 'Once supply is cut, its firepower and morale drop.'));

function compute() {
  timer = 0;
  if (!desk()) { pocket = new Map(); input = null; return; }
  const units = (store.raw.items || []).filter((it) => it && it.factionId && it.forces);
  let next = pocket;
  if (!input || input.length !== units.length || units.some((it, i) => it !== input[i])) {
    try { next = encircled(store.raw); } catch (e) { console.error('[cevrilme]', e); next = new Map(); }
  }
  input = units;
  const was = pocket;
  const now = moment();
  const tell = seen && (now.date > seen.date || now.applied > seen.applied);
  const changed = JSON.stringify([...was]) !== JSON.stringify([...next]);
  pocket = next;
  seen = now;
  if (changed) store.emit('siege'); // panel ve Savas sekmesi yeniden cizilir
  const fresh = tell ? pocketOpen().filter((id) => !was.has(id)) : [];
  if (fresh.length) {
    toast(t('Çevrildi: {l}', 'Encircled: {l}', { l: namesOf(fresh) }), 'warn', 12000, { slot: 'pocket', action: { label: t('Haritada göster', 'Show on map'), onClick: () => focusItem(fresh[0]) } });
  }
}

// Birlik paneli: seridin altinda
function note(item) {
  if (item.cutOff === true || !pocket.has(item.id)) return null;
  return el('div.siege-box.pocket-box', { dataset: { field: 'pocket' } },
    el('div.siege-text', {}, el('strong', {}, t('Çevrildi', 'Encircled')),
      el('span', {}, t('Etrafında daha güçlü düşman var: {l}', 'Stronger enemies are all around: {l}', { l: namesOf(pocket.get(item.id)) })), el('span.siege-soft', {}, cutHint())),
    markWrite(el('button.btn.small.primary', { type: 'button', dataset: { field: 'pocket.cut' }, onclick: () => cut([item.id]) }, t('İkmalini kes', 'Cut its supply'))));
}

// Savas sekmesi: cevrilen birlikler. Yoksa null
let all = false;
export function pocketStrip(redraw) {
  const ids = pocketOpen();
  if (!ids.length) return null;
  return el('section.siege-strip.pocket-strip', { 'aria-label': t('Çevrilen birlikler', 'Encircled units') },
    el('strong.siege-head', {}, ids.length === 1 ? t('1 birlik çevrildi', '1 unit is encircled') : t('{n} birlik çevrildi', '{n} units are encircled', { n: ids.length })),
    ...ids.slice(0, all ? ids.length : LIST).map((id) => el('div.siege-hint', {},
      markLocal(el('button.siege-chip', { type: 'button', dataset: { field: `pocket.${id}.show` }, title: t('Haritada göster', 'Show on map'), onclick: () => focusItem(id) }, nameOf(id))),
      markWrite(el('button.btn.sm', { type: 'button', dataset: { field: `pocket.${id}.cut` }, 'aria-label': t('{n}: ikmalini kes', '{n}: cut supply', { n: nameOf(id) }), onclick: () => cut([id]) }, t('İkmalini kes', 'Cut its supply'))))),
    ids.length > LIST && !all ? markLocal(el('button.btn.sm.ghost', { type: 'button', dataset: { field: 'pocket.all' }, onclick: () => { all = true; redraw(); } }, t('{n} birlik daha', '{n} more', { n: ids.length - LIST }))) : null,
    ids.length > 1 ? markWrite(el('button.btn.sm', { type: 'button', dataset: { field: 'pocket.cutAll' }, onclick: () => cut(ids) }, t('Hepsinin ikmalini kes', 'Cut supply for all'))) : null);
}

export function init(c) {
  if (!c || !c.store) return;
  registerUnitNote({ build: note, sig: pocketSig });
  const schedule = () => { if (!timer) timer = setTimeout(compute, WAIT_MS); };
  store.on('change', (d) => {
    if (!d || d.full || d.war) input = null;
    if (!d || !d.meta) schedule();
  });
  store.on('viewAs', schedule);
  store.on('preview', schedule);
  schedule();
}
