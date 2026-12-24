// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). "Yaklaşan işler" (docs/SPEC-v44.md 2.2), yalniz Kriz Masasi (modul
// oteki girislerde yuklenmez): Gelismeler sekmesindeki liste, gunu gelince bildirim, "Tarihi ilerlet" kutusundaki ozet (gamedate.js), elle
// hatirlatma ve ikonun "Şuraya kaç günde varır?" secimi. Liste her seferinde durumdan toplanir (shared/agenda.js); hicbir is kendiliginden
// yapilmaz, satirdaki dugmeye masa basar. Gun ve yol oyun olcusudur.
import { store } from './store.js';
import { op } from './api.js';
import { el, toast, modal, guard, errorMessage } from './ui.js';
import { markLocal, markWrite } from './offline.js';
import { svgIcon } from './map.js';
import { t, pick } from '/shared/i18n.js';
import { agendaRows, dueBetween, daysTo, marchPlan, AGENDA_TEXT_MAX } from '/shared/agenda.js';
import { unitCategory } from '/shared/units.js';
import { ownerName, isDesk } from './gov-dialog.js';
import { shortMoney, fxNow } from './fx-panel.js';
import { fmtGameDate, gameDateOf, isIsoDate, shiftGameDate } from './gamedate.js';
import { fmtKm, itemTitle, focusItem } from './render.js';
import { foldSection, daysText, pactName, pactWho, openPacts } from './pacts-panel.js';
import { registerPickMode } from './pick.js';
import { registerItemRows } from './contextmenu.js';
import { runUpkeep } from './upkeep.js';
import { registerUnitAction, unitActionButton, isUnit } from './unit-actions.js';

const FIRST = 6;
const rowsNow = () => agendaRows(store.raw);
const pointItem = (id) => { const it = store.rawItem(id); return it && it.geometry && it.geometry.type === 'Point' ? it : null; };

// ---------------------------------------------------------------- satir

const ICON = { repair: 'settings', recover: 'users', loan: 'table', pact: 'flag', note: 'bell', move: 'arrow' };
const num = (n) => n.toLocaleString(t('tr-TR', 'en-GB'));
const unitName = (id) => { const it = store.rawItem(id); return it ? itemTitle(it) : t('Silinmiş birlik', 'Deleted unit'); };

export function rowText(x) {
  if (x.kind === 'repair') return t('{u}: {n} aracın onarımı', x.n === 1 ? '{u}: repair of {n} vehicle' : '{u}: repair of {n} vehicles', { u: unitName(x.itemId), n: num(x.n) });
  if (x.kind === 'recover') return t('{u}: {n} yaralının dönüşü', x.n === 1 ? '{u}: return of {n} wounded soldier' : '{u}: return of {n} wounded', { u: unitName(x.itemId), n: num(x.n) });
  if (x.kind === 'loan') {
    const p = { c: ownerName(x.owner), v: shortMoney(x.loan.amount, x.loan.cur, fxNow()) };
    const model = (store.rawGov(x.owner) || {}).model;
    // SPEC-v46 Y9: odeyemeyen ulkenin vadesi bir yil ertelenir
    if (model && model.unpaid > 0) return t('{c}: borç vadesi ({v}), ülke ödeyemiyor: bir yıl ertelenir', '{c}: debt due ({v}), the country cannot pay: put off for a year', p);
    return t('{c}: borç vadesi ({v}), kendiliğinden ödenir', '{c}: debt due ({v}), paid on its own', p);
  }
  if (x.kind === 'pact') return t('{k} bitiyor: {w}', '{k} ends: {w}', { k: pactName(x.pact), w: pactWho(x.pact, 3) || x.pact.text });
  if (x.kind === 'move') return (x.due ? t('{u} varış yerinde', '{u} has arrived') : t('{u} yolda', '{u} on its way')).replace('{u}', () => unitName(x.entry.itemId)) + (x.entry.km ? ` (${fmtKm(x.entry.km)})` : '');
  return x.entry.text;
}
const whenOf = (x, today) => (today ? `${fmtGameDate(x.date)}, ${daysText(daysTo(today, x.date))}` : fmtGameDate(x.date));

const done = (kind, payload, text) => guard(op(kind, payload), text);
const undoHint = () => t('Ctrl+Z geri alır.', 'Ctrl+Z undoes it.');
// Gunu gelen isin dugmesi: [etiket, islev] ya da null
function actionOf(x) {
  if (x.kind === 'repair') return [t('Onar', 'Repair'), () => done('item:repair', { id: x.itemId }, `${t('Araçlar birliğe döndü.', 'The vehicles are back in the unit.')} ${undoHint()}`)];
  if (x.kind === 'recover') return [t('Dönsünler', 'Bring back'), () => done('item:recover', { id: x.itemId }, `${t('Yaralılar birliğe döndü.', 'The wounded are back in the unit.')} ${undoHint()}`)];
  if (x.kind === 'pact') return [t('Sona erdir', 'End'), () => import('./pacts-dialog.js').then((m) => m.endPact(x.pact), (e) => toast(errorMessage(e), 'error'))];
  if (x.kind === 'move') return pointItem(x.entry.itemId) ? [t('Taşı', 'Move'), () => done('agenda:move', { id: x.entry.id }, `${t('{u} varış yerine taşındı.', '{u} moved to its destination.', { u: unitName(x.entry.itemId) })} ${undoHint()}`)] : null;
  if (x.kind === 'note') return [t('Tamam', 'Done'), () => done('agenda:remove', { id: x.entry.id }, t('Hatırlatma kalktı. Ctrl+Z geri alır.', 'The reminder is gone. Ctrl+Z undoes it.'))];
  return null;
}
function openRow(x) {
  if (x.kind === 'pact') { openPacts(); return; }
  if (x.kind === 'loan') { import('./world-panel.js').then((m) => m.openWorldCountry(x.owner)); return; }
  const id = x.itemId || x.entry.itemId;
  if (id && store.rawItem(id)) focusItem(id);
}

function rowNode(x, today) {
  const act = x.due ? actionOf(x) : null;
  const text = rowText(x);
  const drop = x.entry && !(x.due && x.kind === 'note');
  return el(`div.ag-row${x.due ? '.due' : ''}`, { role: 'listitem', dataset: { kind: x.kind, key: x.key } }, svgIcon(ICON[x.kind]),
    x.kind === 'note' ? el('span.ag-text', {}, text) : markLocal(el('button.ag-text.ag-open', { type: 'button', dataset: { field: `agenda.open.${x.key}` }, onclick: () => openRow(x) }, text)),
    el('span.ag-when', {}, x.due ? `${t('Günü geldi', 'Due')} · ${fmtGameDate(x.date)}` : whenOf(x, today)),
    act || drop ? el('span.ag-btns', {},
      act ? markWrite(el('button.btn.sm.primary', { type: 'button', dataset: { field: `agenda.do.${x.key}` }, 'aria-label': `${act[0]}: ${text}`, onclick: act[1] }, act[0])) : null,
      drop ? markWrite(el('button.icon-btn.ag-x', { type: 'button', dataset: { field: `agenda.drop.${x.key}` }, title: t('Hatırlatmayı kaldır', 'Remove the reminder'), 'aria-label': t('{x}: hatırlatmayı kaldır', '{x}: remove the reminder', { x: text }),
        onclick: () => done('agenda:remove', { id: x.entry.id }, t('Hatırlatma kalktı. Ctrl+Z geri alır.', 'The reminder is gone. Ctrl+Z undoes it.')) }, '×')) : null) : null);
}

// Ayni turden iki ve daha cok isin gunu geldiyse tek dugme (v49 Z-9): secili birliklerdeki toplu bakimla ayni islem, tek Ctrl+Z
const MANY = [
  ['recover', (n) => t('{n} birliğin yaralıları dönsün', 'Bring back the wounded of {n} units', { n })],
  ['repair', (n) => t('{n} birliğin araçları onarılsın', 'Repair the vehicles of {n} units', { n })],
];
function manyBtns(rows) {
  const out = MANY.map(([kind, text]) => {
    const ids = [...new Set(rows.filter((x) => x.due && x.kind === kind).map((x) => x.itemId))];
    return ids.length < 2 ? null : markWrite(el('button.btn.sm.primary', { type: 'button', dataset: { field: `agenda.all.${kind}` },
      title: t('Yalnız günü gelenler. Ctrl+Z hepsini birden geri alır.', 'Only those that are due. Ctrl+Z undoes them all at once.'), onclick: () => runUpkeep(kind, ids) }, svgIcon(ICON[kind]), text(num(ids.length))));
  }).filter(Boolean);
  return out.length ? el('div.ag-all', {}, ...out) : null;
}

// ---------------------------------------------------------------- bolum

const fold = foldSection({ cls: 'agenda-section', key: 'agenda', title: t('Yaklaşan işler', 'Upcoming tasks'), open: () => rowsNow().some((x) => x.due), after: ['.pact-section', '.wld-section'] });
let showAll = false;

let sig = '';
function paint() {
  if (!isDesk()) { sig = ''; fold.draw(null); return; }
  const rows = rowsNow();
  const today = gameDateOf();
  const now = JSON.stringify([today, showAll, rows.map((x) => [x.key, x.date, rowText(x)])]);
  if (now === sig && fold.host() && fold.host().isConnected) return;
  sig = now;
  const due = rows.filter((x) => x.due).length;
  fold.draw(rows.length, due ? t('{n} işin günü geldi', due === 1 ? '{n} task is due' : '{n} tasks are due', { n: due }) : '', (body) => {
    body.append(markWrite(el('button.btn.sm.cr-start', { type: 'button', dataset: { field: 'agenda.new' }, onclick: () => openReminder() }, svgIcon('plus'), t('Hatırlatma ekle', 'Add a reminder'))));
    if (!rows.length) body.append(el('p.upd-muted', {}, t('Onarımlar, dönecek yaralılar, borç vadeleri, biten anlaşmalar ve yoldaki birlikler burada gün sırasıyla görünür.', 'Repairs, returning wounded, debts due, ending agreements and units on their way appear here by date.')));
    const shown = showAll ? rows : rows.slice(0, FIRST);
    const all = manyBtns(rows);
    if (all) body.append(all);
    if (shown.length) body.append(el('div.ag-list', { role: 'list' }, ...shown.map((x) => rowNode(x, today))));
    if (rows.length > FIRST) {
      body.append(markLocal(el('button.btn.sm.ghost', { type: 'button', dataset: { field: 'agenda.more' }, 'aria-expanded': showAll ? 'true' : 'false', onclick: () => { showAll = !showAll; paint(); } },
        showAll ? t('Daha az göster', 'Show fewer') : t('Tümünü göster ({n})', 'Show all ({n})', { n: rows.length }))));
    }
  });
}
function openAgenda() {
  store.emit('openLeftTab', 'updates');
  fold.setOpen(true);
  const h = fold.host();
  if (h) setTimeout(() => h.scrollIntoView({ block: 'nearest' }), 60);
}

// Oyun tarihi ileri gidince gunu gelenler bir kez bildirilir (butun masalarda; ilk yuklemede ve geri alinan tarihte susar)
let lastDate = null;
function watchDate(quiet) {
  const now = isDesk() ? gameDateOf() : '';
  const was = lastDate;
  lastDate = now;
  if (quiet || !was || !now || now <= was) return;
  const fresh = dueBetween(rowsNow(), was, now);
  if (!fresh.length) return;
  const text = fresh.length === 1 ? t('Günü geldi: {x}', 'Due: {x}', { x: rowText(fresh[0]) }) : t('{n} işin günü geldi.', '{n} tasks are due.', { n: fresh.length });
  toast(text, 'info', 12000, { slot: 'agenda', action: { label: t('Göster', 'Show'), onClick: openAgenda } });
}

// "Tarihi ilerlet" kutusu: today gununden until gununa kadar gunu gelecek isler; yoksa null
export function dueList(until, max = 4) {
  const today = gameDateOf();
  if (!isDesk() || !today) return null;
  const all = dueBetween(rowsNow(), today, until);
  if (!all.length) return null;
  return el('div.ag-due', { role: 'note' }, el('span.zm-gd-label', {}, t('{d} gününe kadar', 'Until {d}', { d: fmtGameDate(until) })),
    ...all.slice(0, max).map((x) => el('p.ag-due-row', { dataset: { kind: x.kind } }, el('b', {}, x.date.slice(0, 4) === today.slice(0, 4) ? fmtGameDate(x.date).slice(0, 5) : fmtGameDate(x.date)), ` ${rowText(x)}`)),
    all.length > max ? el('p.ag-due-row', {}, t('ve {n} iş daha', 'and {n} more', { n: all.length - max })) : null);
}

// ---------------------------------------------------------------- gun secimi (anlasma bitisi de kullanir)

const SPANS = [['week', { days: 7 }, t('1 hafta', '1 week')], ['month', { months: 1 }, t('1 ay', '1 month')], ['quarter', { months: 3 }, t('3 ay', '3 months')], ['year', { months: 12 }, t('1 yıl', '1 year')]];
// o: { field, get() -> iso ya da '', set(iso), none: "Süresiz" etiketi ya da '', label }. Bugunden sonraki gun yongayla ya da takvimden
export function dayPicker(o) {
  const today = gameDateOf();
  const chip = (key, text, iso) => markLocal(el('button.gov-chip', { type: 'button', dataset: { field: `${o.field}.${key}`, iso }, onclick: () => { o.set(iso); paintDay(); } }, text));
  const chips = [...(o.none ? [chip('none', o.none, '')] : []), ...SPANS.map(([key, step, text]) => chip(key, text, shiftGameDate(today, step)))];
  const date = el('input.input.sm', { type: 'date', min: shiftGameDate(today, { days: 1 }), max: '9999-12-31', dataset: { field: `${o.field}.date` }, 'aria-label': o.label, onchange: () => { if (isIsoDate(date.value) && date.value > today) o.set(date.value); paintDay(); } });
  const paintDay = () => {
    const v = o.get();
    for (const c of chips) { const on = c.dataset.iso === v; c.classList.toggle('on', on); c.setAttribute('aria-pressed', on ? 'true' : 'false'); }
    date.value = v;
  };
  paintDay();
  return el('div.day-pick', { role: 'group', 'aria-label': o.label }, ...chips, date);
}
export const noDateText = () => t('Gün için önce oyun tarihini girin (haritanın üstündeki tarih).', 'To set a day, enter the game date first (the date above the map).');

// ---------------------------------------------------------------- elle hatirlatma

function openReminder() {
  const today = gameDateOf();
  let date = today ? shiftGameDate(today, { days: 7 }) : '';
  const text = el('input.input', { type: 'text', maxLength: AGENDA_TEXT_MAX, dataset: { field: 'agenda.text' }, placeholder: t('Örnek: BM toplantısı', 'Example: UN meeting'), 'aria-label': t('Hatırlatma', 'Reminder') });
  const save = async () => {
    if (!text.value.trim() || !date) { text.focus(); return false; }
    return (await guard(op('agenda:add', { date, text: text.value }), t('{d} için hatırlatma eklendi', 'Reminder added for {d}', { d: fmtGameDate(date) }))) !== undefined;
  };
  text.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); text.closest('.modal').querySelector('.btn.primary').click(); } });
  return modal({
    title: t('Hatırlatma', 'Reminder'), extraClass: 'ag-modal',
    body: el('div.cr-form', {}, text, today ? dayPicker({ field: 'agenda.day', get: () => date, set: (v) => { date = v; }, none: '', label: t('Hangi gün?', 'Which day?') }) : el('p.cr-note.warn', {}, noDateText()),
      el('p.cr-note', {}, t('Yalnız Kriz Masası görür. Oyun tarihi o güne gelince haber verilir.', 'Only the Crisis Staff sees it. You are told when the game date reaches that day.'))),
    actions: [{ label: t('Vazgeç', 'Cancel'), value: null }, { label: t('Ekle', 'Add'), kind: 'primary', onClick: save }],
    onOpen: ({ box }) => { const ok = box.querySelector('.btn.primary'); ok.dataset.field = 'agenda.ok'; markWrite(ok).disabled = !today; },
  });
}

// ---------------------------------------------------------------- "Şuraya kaç günde varır?" (pick 'march')

let map = null;
export function startMarch(id) {
  if (!pointItem(id)) return false;
  const on = store.setPick({ mode: 'march', ids: [id] });
  if (on) store.emit('map:reveal');
  else toast(t('Yer seçme kipi açılamadı: önce Seç aracına geçin.', 'The place picking mode could not start: switch to the Select tool first.'), 'warn', 5000);
  return on;
}

function openMarch(id, latlng) {
  store.setPick(null);
  const item = pointItem(id);
  if (!item) return;
  const to = { lat: latlng.lat, lng: latlng.lng };
  const plan = marchPlan(item, to, new Map((store.raw.unitTypes || []).map((u) => [u.id, u])));
  const today = gameDateOf();
  let days = plan.days;
  const big = el('b.march-days', { role: 'status' });
  const arrive = el('p.cr-note', {});
  const step = (dir, name) => markLocal(el('button.gov-step', { type: 'button', dataset: { field: `march.${dir > 0 ? 'more' : 'less'}` }, 'aria-label': name, onclick: () => { days = Math.min(3650, Math.max(1, days + dir)); show(); } }, dir > 0 ? '+' : '−'));
  const less = step(-1, t('Bir gün az', 'One day less'));
  const show = () => {
    big.textContent = t('{n} gün', days === 1 ? '{n} day' : '{n} days', { n: num(days) });
    less.disabled = days <= 1;
    arrive.textContent = today ? t('Varış: {d}', 'Arrival: {d}', { d: fmtGameDate(shiftGameDate(today, { days })) }) : noDateText();
  };
  show();
  const cat = plan.category ? pick(unitCategory(plan.category), 'label') : '';
  modal({
    title: t('{u}: kaç günde varır?', '{u}: how many days?', { u: itemTitle(item) }), extraClass: 'ag-modal', autoFocusInput: false,
    body: el('div.cr-form', {}, el('div.march-line', {}, less, big, step(1, t('Bir gün fazla', 'One day more'))), arrive,
      el('p.cr-note', {}, t('Kuş uçuşu {km}. Öneri: {n} gün', '{km} in a straight line. Suggested: {n} days', { km: fmtKm(plan.km), n: num(plan.days) }), cat ? t(' (en yavaş birlik {c}, günde {p} km).', ' (slowest unit: {c}, {p} km a day).', { c: cat, p: num(plan.pace) }) : '.'),
      el('p.cr-note', {}, t('Birlik kendiliğinden gitmez: günü gelince "Taşı" düğmesi çıkar. Taraflar bunu görmez.', 'The unit does not move on its own: a "Move" button appears on the day. The parties do not see this.'))),
    actions: [{ label: t('Vazgeç', 'Cancel'), value: null }, { label: t('Hatırlat', 'Remind me'), kind: 'primary', onClick: async () => (await guard(op('agenda:add', { date: shiftGameDate(today, { days }), itemId: id, to }),
      t('{u}: {d} günü varır. Yaklaşan işlerde durur.', '{u} arrives on {d}. It is in the upcoming tasks.', { u: itemTitle(item), d: fmtGameDate(shiftGameDate(today, { days })) }))) !== undefined }],
    onOpen: ({ box }) => { const ok = box.querySelector('.btn.primary'); ok.dataset.field = 'march.ok'; markWrite(ok).disabled = !today; },
  });
}

// ---------------------------------------------------------------- kurulum

let bound = false;
export function initAgendaPanel(c) {
  if (!c || !c.store || bound) return;
  bound = true;
  map = c.map;
  const label = t('Şuraya kaç günde varır?', 'How many days to a place?');
  registerPickMode('march', {
    text: (p) => t('{u} nereye gidiyor? Haritaya tıklayın; Enter haritanın ortasını alır, Esc vazgeçer.', 'Where is {u} going? Click the map; Enter takes the map center, Esc cancels.', { u: unitName(p.ids[0]) }),
    onMap: (p, latlng) => openMarch(p.ids[0], latlng),
    onEnter: (p) => { if (map) openMarch(p.ids[0], map.getCenter()); },
  });
  const can = (it) => isDesk() && isUnit(it) && !!pointItem(it.id);
  registerItemRows('units', ({ id, item, inSelection, ids }) => (can(item) && !(inSelection && ids.length > 1) ? [{ label, icon: 'hourglass', onClick: () => startMarch(id) }] : []));
  registerUnitAction({
    id: 'march', order: 150,
    build: ({ items, place }) => (place === 'single' && items.length === 1 && can(items[0]) ? unitActionButton({ key: 'unit-march', text: t('Kaç günde varır?', 'Travel days'), title: label, small: true, onClick: () => startMarch(items[0].id) }) : null),
  });
  const later = () => setTimeout(paint, 0);
  store.on('change', (d) => {
    if (d && d.meta) return;
    paint();
    watchDate(!d || !!d.full);
  });
  store.on('viewAs', later);
  store.on('preview', later);
  store.on('countriesLoaded', later);
  store.on('leftTab', (key) => { if (key === 'updates') paint(); });
  watchDate(true);
  paint();
}
export const init = initAgendaPanel;
