// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Kriz Masasinin baslangic karti (SPEC-v36 6.6, SPEC-v46 AR-13): dort is:
// taraflari ekleyin, ulkeleri kurun, oyun tarihini verin, haritaya birlik koyun. Isaretler komitenin durumundan okunur: yeni tarayicida da,
// oteki masada da ayni. Gorevler tek yerde (startTasks): bos komitenin ilk acilisinda haritanin ustundeki kart (main-app.js #start-card) da
// bunlari cizer; o kart varken bu kart beklemede, o kart kapatilinca bu da gelmez. Hepsi tamamken hic gorunmez. Kapatilinca bu tarayicida
// bir daha cikmaz (yerel ayar). Yalniz Kriz Masasinin kendi gorunumunde. Hicbir sey yazmaz; dugmeler var olan araclari acar.
import { store } from '../store.js';
import { el, clear } from '../ui.js';
import { svgIcon } from '../map.js';
import { LS_START } from '../main-common.js'; // haritanin ustundeki kart bu oturumda kapatildi mi
import { t, getLang } from '/shared/i18n.js';

export const LS_START_TASKS = 'zorby.startTasks.closed';

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const list = (v) => (Array.isArray(v) ? v : []);

function lsGet(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}
function lsSet(key, value) {
  try { localStorage.setItem(key, value); } catch { /* yerel depo kapali: kart bu oturumda kapali kalir */ }
}

// telefonda sol panel haritayi orter: haritada yapilacak iste kapanir
function showMap() {
  if (narrow() && typeof document !== 'undefined' && document.body) document.body.classList.add('left-collapsed');
}

// Yapildi mi: komitenin ham durumundan (saf)
export function startTaskState(raw) {
  const r = raw || {};
  return {
    parties: list(r.profiles).some((p) => p && p.role !== 'admin') || list(r.factions).length > 0,
    countries: isObj(r.govs) && Object.keys(r.govs).length > 0,
    date: !!(r.session && r.session.settings && r.session.settings.gameDate),
    units: list(r.items).some((it) => it && it.type === 'marker' && list(it.forces).some((f) => f && f.count > 0)),
  };
}

// Kartin satirlari: { key, done, title, text, action, run }
export function startTasks(state) {
  return [
    {
      key: 'parties', done: !!state.parties,
      title: t('Tarafları ekleyin', 'Add the parties'),
      text: t('Adını yazmanız yeter; girişi ve ordusu birlikte hazırlanır. Bir tarafın girişini istediğiniz kadar delege aynı anda kullanır. Sonra "Davet et" ile kodu paylaşın.',
        'Its name is enough; its sign-in and army are prepared together. Any number of delegates of a party can use its sign-in at once. Then share the code with "Invite".'),
      action: t('Taraf ekle', 'Add party'),
      run: async () => { store.emit('openLeftTab', 'profiles'); (await import('./party-dialog.js')).openPartyDialog(); },
    },
    {
      key: 'countries', done: !!state.countries,
      title: t('Ülkeleri kurun', 'Set up the countries'),
      text: t('Kasa, istikrar, ordu gideri ve toprak hesabı kurulan ülkelerde işler. Gerçek ülkeler resmi nüfus ve ekonomi değerleriyle gelir.',
        'Treasury, stability, army costs and territory are worked out for the countries you set up. Real countries come with official population and economy figures.'),
      action: t('Ülkeleri kur…', 'Set up the countries…'),
      run: async () => { (await import('../gov-names.js')).openSetupMany(); },
    },
    {
      key: 'date', done: !!state.date,
      title: t('Oyun tarihini verin', 'Set the game date'),
      text: t('Tarih ilerledikçe kasalar, borçlar ve onarımlar işler. Tarih haritanın üstündeki kutuda durur.',
        'As the date moves on, treasuries, debts and repairs run. The date lives in the box above the map.'),
      action: t('Tarihi ver…', 'Set the date…'),
      run: async () => { showMap(); (await import('../gamedate.js')).openGameDate(); },
    },
    {
      key: 'units', done: !!state.units,
      title: t('Haritaya birlik koyun', 'Put a unit on the map'),
      text: t('Askerî bir ikon koyun; tarafını, birliğini ve sayısını aynı pencerede seçin. Katman yoksa kendiliğinden açılır.',
        'Place a military icon and pick its party, unit and number in the same window. If there is no layer, one is created.'),
      action: t('İşaret aracını seç', 'Pick the marker tool'),
      run: async () => { showMap(); (await import('../draw.js')).requestTool('marker'); },
    },
  ].map((x) => ({ ...x, run: () => x.run().catch((e) => console.error('[zorby] baslangic karti', e)) })); // dosya inmediyse
}

// Acik adim (aciklamasi ve dugmesi gorunen): masanin basligina bastigi, o yoksa ya da bittiyse ilk yapilmamis adim. Iki kart da buradan okur
let picked = '';
export const openTask = (tasks) => (tasks.find((x) => x.key === picked && !x.done) || tasks.find((x) => !x.done) || { key: '' }).key;
// Adimin basligi: yapilmamis ve kapali adimda dugme (SPEC-v49 E-11), otekilerde yazi
export function taskTitle(task, isOpen, cls, redraw) {
  if (task.done || isOpen) return el(`div.${cls}`, {}, task.title);
  return el(`button.${cls}.start-pick`, { type: 'button', dataset: { field: `start.pick.${task.key}` }, 'aria-expanded': 'false', onclick: () => { picked = task.key; redraw(); } }, task.title);
}

// Kart gorunur mu (saf): Kriz Masasinin kendi gorunumu, kapatilmamis, ilk acilis karti yok
export function startCardShown({ admin, viewing, presenting, previewing, closed, firstRunCard }) {
  return !!admin && !viewing && !presenting && !previewing && !closed && !firstRunCard;
}

// Dugmesi acilan adimda odak eylem dugmesine gecer (klavye ve ekran okuyucu)
export function focusAct(box, key) {
  const b = box && box.querySelector(`[data-task="${key}"] .btn`);
  if (b) { try { b.focus({ preventScroll: true }); } catch { /* odak verilemedi */ } }
}

let card = null;
let sig = '';
let onShown = null; // gorunurluk degisince (command-tree.js tanitimi yeniden cizer)
let shownNow = false;

// Sol panelin haritayi orttugu genislik (layers.js, war.js ile ayni esik)
function narrow() {
  try { return typeof globalThis.matchMedia === 'function' && globalThis.matchMedia('(max-width: 720px)').matches; } catch { return false; }
}

// Kart su an gorunuyor mu (command-tree.js: gorunurken Komutanliklar tanitimi cizilmez, kart onun yerine)
export function startCardVisible() {
  return !!card && !card.hidden;
}

function setShown(on) {
  if (on === shownNow) return;
  shownNow = on;
  if (onShown) onShown(on);
}

function place() {
  if (!card) return;
  const tree = document.getElementById('command-tree-host');
  const anchor = tree && tree.parentNode ? tree : document.getElementById('layers-host');
  if (anchor && anchor.parentNode && card.nextSibling !== anchor) anchor.parentNode.insertBefore(card, anchor);
}

function closeCard() {
  lsSet(LS_START_TASKS, '1');
  sig = '';
  if (card) { clear(card); card.hidden = true; }
  setShown(false);
}

export function renderStartCard() {
  if (!card) return;
  const tasks = startTasks(startTaskState(store.raw));
  const done = tasks.filter((x) => x.done).length;
  const all = done === tasks.length;
  const sid = (store.raw.session && store.raw.session.id) || '';
  const shown = startCardShown({
    admin: store.isAdmin(), viewing: store.isViewingAs(), presenting: store.isPresenting(), previewing: store.isPreviewing(),
    closed: lsGet(LS_START_TASKS) === '1' || lsGet(LS_START + sid) === 'closed', firstRunCard: !!document.getElementById('start-card'),
  }) && !(all && card.hidden); // isi bitmis komitede hic cikmaz; gozunuzun onunde bitince "Hepsi tamam" der
  if (!shown) {
    if (!card.hidden) { card.hidden = true; clear(card); sig = ''; }
    setShown(false);
    return;
  }
  const open = openTask(tasks);
  const next = `${tasks.map((x) => (x.done ? 1 : 0)).join('')}|${open}|${getLang()}`;
  place();
  if (next === sig && !card.hidden) return;
  sig = next;
  card.hidden = false;
  setShown(true);
  clear(card);
  const rows = el('ol.st-list');
  for (const task of tasks) {
    const isNext = task.key === open;
    rows.append(el(`li.st-task${task.done ? '.done' : ''}${isNext ? '.next' : ''}`, { dataset: { task: task.key } },
      el('span.st-mark', { 'aria-hidden': 'true' }, task.done ? svgIcon('check') : String(tasks.indexOf(task) + 1)),
      el('div.st-body', {},
        task.done ? el('span.st-title', {}, task.title, el('span.sr-only', {}, ` (${t('tamamlandı', 'done')})`)) : taskTitle(task, isNext, 'st-title', () => { renderStartCard(); focusAct(card, task.key); }),
        isNext ? el('p.st-text', {}, task.text) : null,
        isNext && task.action ? el('button.btn.sm.primary.st-act', { type: 'button', dataset: { field: `start.${task.key}` }, onclick: task.run }, task.action) : null)));
  }
  const closeLabel = t('Başlangıç kartını kapat', 'Close the getting-started card');
  card.append(
    el('div.st-head', {},
      el('div.st-head-text', {},
        el('span.st-kicker', {}, t('BAŞLANGIÇ · {n}/{m}', 'GETTING STARTED · {n}/{m}', { n: done, m: tasks.length })),
        el('h4.st-heading', {}, all ? t('Hepsi tamam: kriz oynanmaya hazır', 'All done: the crisis is ready to play') : t('Kriz Masası görevleri', 'Crisis Staff tasks'))),
      el('button.icon-btn.st-close', { type: 'button', title: closeLabel, 'aria-label': closeLabel, dataset: { field: 'start.close' }, onclick: closeCard }, svgIcon('x'))),
    rows);
  if (all) card.append(el('div.st-foot', {}, el('button.btn.sm', { type: 'button', dataset: { field: 'start.done' }, onclick: closeCard }, t('Tamam, kapat', 'Done, close'))));
}

// Sol panelden (command-tree.js initCommandTree) bir kez kurulur. shownChange(on): kart gorunur ya da gizli oldu
export function initStartCard({ shownChange = null } = {}) {
  if (card || typeof document === 'undefined') return;
  onShown = typeof shownChange === 'function' ? shownChange : null;
  card = el('section#start-tasks.start-tasks', { role: 'region', 'aria-label': t('Başlangıç görevleri', 'Getting-started tasks'), hidden: true });
  const tree = document.getElementById('command-tree-host');
  const anchor = tree && tree.parentNode ? tree : document.getElementById('layers-host');
  if (!anchor || !anchor.parentNode) { card = null; return; }
  anchor.parentNode.insertBefore(card, anchor);
  store.on('change', (d) => { if (!d || !d.meta) renderStartCard(); });
  for (const ev of ['viewAs', 'presenting', 'preview']) store.on(ev, renderStartCard);
  renderStartCard();
}
