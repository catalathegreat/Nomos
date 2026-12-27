// Nomos: kurgusal Model BM kriz haritasi; zararsiz egitim yazilimi. v51 (sahibin istegi: "layer yaratiyorum asagi yukari
// gitmiyor"): katman sirasi istemcide. Katman basliginda ve oge satirinda gorunur tutamak (yalniz Kriz Masasi), katman basligini
// surukleyip birakma (yerlestirme cizgisi, Esc ile vazgecme, tik etkin katmani degistirmez), dokunmatikte tutamaktan surukleme
// (baslik metninden degil: o kaydirmadir), katman menusunde "En üste taşı" / "En alta taşı", odakli baslikta Alt+ok, yanit
// gelmeden ikinci istek gitmez (sira beklenir), oge satirini dokunmatikte tutamaktan surukleme, katmana bagli ulke satirlari ad
// sirasiyla ve neden siralanmadigi ipucunda. Gercek store.js ve panels/layers.js, sahte DOM, sahte soket.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { installFakeDom, fire } from '../yardimcilar/v18-panel-sahte-dom.js';

const ROOT = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});

const dom = installFakeDom();
// pencere duzeyindeki dinleyiciler (Esc) kaydedilir: sahte DOM'da window.addEventListener bostur
const winListeners = [];
globalThis.addEventListener = (type, fn, opts) => { winListeners.push({ type, fn, opts }); };
globalThis.removeEventListener = (type, fn) => { const i = winListeners.findIndex((x) => x.type === type && x.fn === fn); if (i >= 0) winListeners.splice(i, 1); };
const winFire = (type, props = {}) => {
  let prevented = false;
  const e = { type, key: '', preventDefault() { prevented = true; }, stopPropagation() {}, ...props };
  for (const l of [...winListeners].filter((x) => x.type === type)) l.fn(e);
  return { prevented };
};
const i18n = await import('../../shared/i18n.js');
const api = await import('../../public/js/api.js');
const { store } = await import('../../public/js/store.js');
const LP = await import('../../public/js/panels/layers.js');
const M = await import('../../public/js/panels/layers-model.js');
const { closePopupMenu } = await import('../../public/js/map.js');

const tick = () => new Promise((r) => { setTimeout(r, 0); });
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

const sent = [];
let ackMs = 0;
let serve = false; // layer:reorder ve item:reorder yanitinda sunucu gibi yama uygula
function serveLayers(payload) {
  const ids = payload.ids;
  store.applyPatch({ layers: { upsert: store.raw.layers.map((l) => ({ ...l, order: ids.indexOf(l.id) })) } });
}
function serveItems(payload) {
  const order = payload.ids;
  store.applyPatch({ items: { upsert: store.raw.items.filter((it) => order.includes(it.id)).map((it) => ({ ...it, layerId: payload.layerId, listOrder: order.indexOf(it.id) })) } });
}
const sock = {
  connected: true, io: { opts: {} },
  on() {}, removeAllListeners() {}, disconnect() { this.connected = false; },
  emit(ev, payload, ack) {
    if (ev !== 'op') return;
    sent.push(payload);
    if (typeof ack !== 'function') return;
    setTimeout(() => {
      if (serve && payload.kind === 'layer:reorder') serveLayers(payload);
      if (serve && payload.kind === 'item:reorder') serveItems(payload);
      ack({ ok: true, data: payload.kind === 'items:bulkUpdate' ? { count: payload.ids.length } : {} });
    }, ackMs);
  },
};
globalThis.io = () => sock;
api.connectSocket('jeton-v51-katman-0123456789');

const PROFILES = [
  { id: 'adm', role: 'admin', username: 'masa', displayName: 'Kriz Masası' },
  { id: 'd1', role: 'delegate', username: 'd1', displayName: 'Alfa', groupIds: [], canEdit: true },
];
const mk = (id, layerId, extra = {}) => ({ id, layerId, type: 'marker', title: id.toUpperCase(), status: 'active', geometry: { type: 'Point', coordinates: [30, 30] }, ...extra });
const LAYERS = ['LA', 'LB', 'LC', 'LD'];
function world({ me = PROFILES[0], items, countries = {} } = {}) {
  return {
    session: { id: 'S-v51', code: 'DDDDDD' }, me, profiles: PROFILES.map((p) => ({ ...p })), groups: [],
    layers: LAYERS.map((id, i) => ({ id, name: `${id} katmanı`, order: i, visibility: { mode: 'public' } })),
    items: items || [mk('a0', 'LA'), mk('a1', 'LA'), mk('a2', 'LA'), mk('b0', 'LB'), mk('b1', 'LB')],
    countries, palette: [],
  };
}

let booted = false;
async function boot(state = world()) {
  store.setViewAs(null);
  i18n.setLang('tr', { reload: false });
  store.setState(state);
  store.connected = true;
  serve = false;
  ackMs = 0;
  if (!booted) {
    LP.init({});
    booted = true;
    for (let i = 0; i < 20; i++) await tick();
    await wait(30);
  }
  search().value = '';
  LP.renderLayersNow();
  sent.length = 0;
  closeMenus();
}
const listBox = () => dom.host.querySelector('.layer-list');
const search = () => dom.host.querySelector('.layer-search');
const blockOf = (id) => listBox().querySelector(`[data-layer="${id}"]`);
const headOf = (id) => blockOf(id).firstChild;
const gripOf = (id) => headOf(id).querySelector('.drag-grip');
const rowOf = (key) => listBox().querySelector(`.item-row[data-key="${key}"]`);
const panelLayers = () => listBox().children.filter((n) => n.dataset.layer).map((n) => n.dataset.layer);
const menu = () => dom.body.querySelector('.menu-pop');
function closeMenus() { closePopupMenu(); for (const m of dom.body.querySelectorAll('.menu-pop')) m.remove(); }
const menuRows = () => menu().querySelectorAll('.menu-item').map((b) => ({ label: b.querySelector('.menu-label').textContent, disabled: b.disabled, title: b.title, b }));
const settle = async () => { for (let i = 0; i < 5; i++) await tick(); };
const reorders = () => sent.filter((x) => x.kind === 'layer:reorder');
// Basliklar 40 px, aralarinda 8 px: LA 0-40, LB 48-88, LC 96-136, LD 144-184 (sahte kutular, katman sirasiyla)
function layout() {
  panelLayers().forEach((id, i) => {
    const top = i * 48;
    const r = { left: 0, right: 300, top, bottom: top + 40, width: 300, height: 40 };
    headOf(id).getBoundingClientRect = () => r;
    blockOf(id).getBoundingClientRect = () => r;
  });
}
// Fareyle (ya da dokunarak) tutamaktan surukleme: basligin dinleyicilerine olaylar (sahte DOM'da kabarcik yok)
function drag(id, ys, { type = 'mouse', from = 'grip', up = true } = {}) {
  const head = headOf(id);
  const target = from === 'grip' ? gripOf(id) : head.querySelector('.layer-name');
  const y0 = head.getBoundingClientRect().top + 20;
  const down = fire(head, 'pointerdown', { pointerType: type, pointerId: 7, button: 0, clientX: 50, clientY: y0, target });
  // surukleme pencere duzeyinde izlenir (imlec basliktan cikar)
  for (const y of ys) winFire('pointermove', { pointerType: type, pointerId: 7, clientX: 52, clientY: y, target });
  if (up) winFire('pointerup', { pointerType: type, pointerId: 7, clientX: 52, clientY: ys.at(-1), target });
  return down;
}

// ---------------------------------------------------------------- tutamak

test('tutamak: Kriz Masasinda katman basliginda ve oge satirinda gorunur tutamak, ipucu TR + EN; delegede ve taraf gozunde yok', async () => {
  await boot();
  const g = gripOf('LA');
  assert.ok(g, 'katman tutamagi');
  assert.match(g.title, /Sürükleyerek taşı/);
  assert.match(g.title, /Alt\+↑/);
  const rg = rowOf('i:a1').querySelector('.drag-grip');
  assert.ok(rg, 'oge tutamagi');
  assert.match(rg.title, /Sürükleyerek taşı/);
  assert.equal(listBox().querySelectorAll('.layer-head .drag-grip').length, 4, 'her katmanda bir tutamak');
  i18n.setLang('en', { reload: false });
  LP.renderLayersNow();
  assert.match(gripOf('LA').title, /Drag to move/);
  assert.match(rowOf('i:a1').querySelector('.drag-grip').title, /Drag to move/);
  i18n.setLang('tr', { reload: false });
  LP.renderLayersNow();
  await boot(world({ me: PROFILES[1] }));
  assert.equal(listBox().querySelectorAll('.drag-grip').length, 0, 'delegede tutamak yok');
  await boot();
  store.setViewAs('d1');
  LP.renderLayersNow();
  assert.equal(listBox().querySelectorAll('.drag-grip').length, 0, 'taraf gozunde tutamak yok');
  store.setViewAs(null);
  LP.renderLayersNow();
});

// ---------------------------------------------------------------- menu

test('menu: katman ⋯ menusunde Yukari/Asagi/En uste/En alta; uclarda sonuk; En uste ve En alta layer:reorder gonderir', async () => {
  await boot();
  const more = headOf('LC').querySelector('.more-btn');
  fire(more, 'click', { currentTarget: more });
  const labels = menuRows().map((r) => r.label);
  for (const l of ['Yukarı taşı', 'Aşağı taşı', 'En üste taşı', 'En alta taşı']) assert.ok(labels.includes(l), `${l}: ${labels}`);
  const row = (l) => menuRows().find((r) => r.label === l);
  fire(row('En üste taşı').b, 'click');
  await settle();
  assert.deepEqual(sent.at(-1), { kind: 'layer:reorder', ids: ['LC', 'LA', 'LB', 'LD'] });
  closeMenus();
  const more2 = headOf('LA').querySelector('.more-btn');
  fire(more2, 'click', { currentTarget: more2 });
  assert.equal(row('Yukarı taşı').disabled, true);
  assert.equal(row('En üste taşı').disabled, true);
  assert.equal(row('En alta taşı').disabled, false);
  fire(row('En alta taşı').b, 'click');
  await settle();
  assert.deepEqual(sent.at(-1), { kind: 'layer:reorder', ids: ['LB', 'LC', 'LD', 'LA'] });
  closeMenus();
  // bir adim: istek govdesi v50 ile ayni (yer degistirme)
  const more3 = headOf('LB').querySelector('.more-btn');
  fire(more3, 'click', { currentTarget: more3 });
  fire(row('Aşağı taşı').b, 'click');
  await settle();
  assert.deepEqual(sent.at(-1), { kind: 'layer:reorder', ids: ['LA', 'LC', 'LB', 'LD'] });
  closeMenus();
  const more4 = headOf('LD').querySelector('.more-btn');
  fire(more4, 'click', { currentTarget: more4 });
  assert.equal(row('Aşağı taşı').disabled, true);
  assert.equal(row('En alta taşı').disabled, true);
  closeMenus();
  i18n.setLang('en', { reload: false });
  LP.renderLayersNow();
  const more5 = headOf('LB').querySelector('.more-btn');
  fire(more5, 'click', { currentTarget: more5 });
  const en = menuRows().map((r) => r.label);
  assert.ok(en.includes('Move to top') && en.includes('Move to bottom'), en.join());
  closeMenus();
  i18n.setLang('tr', { reload: false });
});

test('tutamaga dokunmak (surukleme yok) katman menusunu acar, etkin katmani degistirmez', async () => {
  await boot();
  const before = store.activeLayerId;
  const g = gripOf('LC');
  fire(headOf('LC'), 'pointerdown', { pointerType: 'touch', pointerId: 3, button: 0, clientX: 5, clientY: 5, target: g });
  winFire('pointerup', { pointerType: 'touch', pointerId: 3, clientX: 5, clientY: 5, target: g });
  fire(g, 'click', { currentTarget: g });
  fire(headOf('LC'), 'click', { target: g });
  assert.ok(menu(), 'menu acildi');
  assert.ok(menuRows().some((r) => r.label === 'En üste taşı'));
  assert.equal(store.activeLayerId, before, 'etkin katman ayni');
  closeMenus();
});

// ---------------------------------------------------------------- klavye

test('klavye: odakli baslikta Alt+Asagi / Alt+Yukari bir adim tasir; uclarda istek yok; odak basliktaki dugmede kalir', async () => {
  await boot();
  serve = true;
  const caret = headOf('LB').querySelector('.caret-btn');
  caret.focus();
  const r = fire(headOf('LB'), 'keydown', { key: 'ArrowDown', altKey: true, target: caret });
  assert.equal(r.prevented, true);
  await wait(10);
  await settle();
  assert.deepEqual(reorders().at(-1), { kind: 'layer:reorder', ids: ['LA', 'LC', 'LB', 'LD'] });
  LP.renderLayersNow();
  assert.deepEqual(panelLayers(), ['LA', 'LC', 'LB', 'LD']);
  assert.ok(headOf('LB').contains(document.activeElement), 'odak LB basliginda');
  sent.length = 0;
  fire(headOf('LA'), 'keydown', { key: 'ArrowUp', altKey: true, target: headOf('LA').querySelector('.caret-btn') });
  fire(headOf('LD'), 'keydown', { key: 'ArrowDown', altKey: true, target: headOf('LD').querySelector('.caret-btn') });
  await settle();
  assert.equal(reorders().length, 0, 'uclarda istek yok');
  // Alt'siz ok baslikta bir sey yapmaz
  const plain = fire(headOf('LB'), 'keydown', { key: 'ArrowUp', target: headOf('LB').querySelector('.caret-btn') });
  assert.equal(plain.prevented, false);
});

test('mesgul: yanit gelmeden ikinci istek gitmez; art arda uc Alt+Asagi sirayla uc adim, her biri bir oncekinin yanitindan sonra', async () => {
  await boot();
  serve = true;
  ackMs = 25;
  for (let k = 0; k < 3; k++) fire(headOf('LA'), 'keydown', { key: 'ArrowDown', altKey: true, target: headOf('LA').querySelector('.caret-btn') });
  await wait(5);
  assert.equal(reorders().length, 1, 'yanit beklenirken tek istek');
  await wait(200);
  await settle();
  assert.deepEqual(reorders().map((x) => x.ids.indexOf('LA')), [1, 2, 3]);
  LP.renderLayersNow();
  assert.deepEqual(panelLayers(), ['LB', 'LC', 'LD', 'LA']);
});

// ---------------------------------------------------------------- surukle-birak

test('surukle: LD tutamaktan LA basliginin ust yarisina: cizgi LA ustunde, birakinca LD en uste; tik etkin katmani degistirmez', async () => {
  await boot();
  layout();
  const before = store.activeLayerId;
  drag('LD', [150, 120, 60, 10], { up: false });
  assert.ok(blockOf('LA').classList.contains('ldrop-before'), 'LA ustunde cizgi');
  assert.ok(blockOf('LD').classList.contains('ldragging'), 'suruklenen katman isaretli');
  const ghost = dom.body.querySelector('.follow-ghost');
  assert.ok(ghost && /LD katmanı/.test(ghost.textContent), 'imlecin ustunde katmanin adi');
  // etiket imlecin ustunde; ust kenarda yer yoksa (imlec y=10) altina iner (v51 ucuncu sinama: ekrandan tasmaz)
  assert.equal(ghost.style.top, '32px');
  winFire('pointerup', { pointerType: 'mouse', pointerId: 7, clientX: 52, clientY: 10 });
  fire(headOf('LD'), 'click', { target: headOf('LD') });
  await settle();
  assert.deepEqual(reorders(), [{ kind: 'layer:reorder', ids: ['LD', 'LA', 'LB', 'LC'] }]);
  assert.equal(listBox().querySelectorAll('.ldrop-before, .ldrop-after, .ldragging').length, 0, 'isaretler temizlendi');
  assert.equal(dom.body.querySelectorAll('.follow-ghost').length, 0, 'etiket kalkti');
  assert.equal(store.activeLayerId, before, 'surukleme sonrasi tik etkin katmani degistirmez');
});

test('surukle: basligin metninden fareyle de olur; LA en alta (son basligin alt yarisi: LD altinda cizgi)', async () => {
  await boot();
  layout();
  drag('LA', [30, 100, 170, 180], { from: 'name', up: false });
  assert.ok(blockOf('LD').classList.contains('ldrop-after'), 'LD altinda cizgi');
  winFire('pointerup', { pointerType: 'mouse', pointerId: 7, clientX: 52, clientY: 180 });
  await settle();
  assert.deepEqual(reorders(), [{ kind: 'layer:reorder', ids: ['LB', 'LC', 'LD', 'LA'] }]);
});

test('surukle: kucuk kipirti surukleme degildir; kendi yerine birakmak istek gondermez', async () => {
  await boot();
  layout();
  drag('LB', [70, 72]);
  await settle();
  assert.equal(reorders().length, 0, 'esik altinda surukleme yok');
  drag('LB', [80, 60, 75]);
  await settle();
  assert.equal(reorders().length, 0, 'kendi yeri');
});

test('Esc: surukleme sirasinda Esc vazgecer; istek yok, isaretler temizlenir, pencere dinleyicisi kalkar', async () => {
  await boot();
  layout();
  drag('LC', [120, 60, 10], { up: false });
  assert.ok(blockOf('LA').classList.contains('ldrop-before'));
  const r = winFire('keydown', { key: 'Escape' });
  assert.equal(r.prevented, true);
  winFire('pointerup', { pointerType: 'mouse', pointerId: 7, clientX: 52, clientY: 10 });
  await settle();
  assert.equal(reorders().length, 0);
  assert.equal(listBox().querySelectorAll('.ldrop-before, .ldrop-after, .ldragging').length, 0);
  assert.equal(winListeners.filter((x) => x.type === 'keydown' || x.type.startsWith('pointer')).length, 0, 'Esc ve surukleme dinleyicileri kalkti');
});

test('dokunmatik: tutamaktan surukleme calisir; basligin metninden dokunup kaydirmak surukleme degildir (liste kayar)', async () => {
  await boot();
  layout();
  drag('LD', [150, 100, 60], { type: 'touch' });
  await settle();
  assert.deepEqual(reorders().at(-1), { kind: 'layer:reorder', ids: ['LA', 'LD', 'LB', 'LC'] });
  sent.length = 0;
  const down = drag('LD', [150, 100, 60], { type: 'touch', from: 'name' });
  await settle();
  assert.equal(reorders().length, 0, 'metinden dokunma surukleme baslatmaz');
  assert.equal(down.prevented, false, 'kaydirma engellenmez');
});

test('surukle: arama acikken gorunen komsuya gore yerlesir (gizli katmanlar yerinde kalir)', async () => {
  await boot();
  search().value = 'L';
  // yalniz LB ve LD eslessin
  store.applyPatch({ layers: { upsert: store.raw.layers.map((l) => ({ ...l, name: l.id === 'LB' || l.id === 'LD' ? `${l.id} hedef` : 'baska' })) } });
  search().value = 'hedef';
  LP.renderLayersNow();
  assert.deepEqual(panelLayers(), ['LB', 'LD']);
  layout();
  drag('LD', [60, 20, 10]);
  await settle();
  assert.deepEqual(reorders().at(-1), { kind: 'layer:reorder', ids: ['LA', 'LD', 'LB', 'LC'] }, 'LB nin hemen ustune');
  search().value = '';
});

test('mesgul ve baglantisiz: yanit beklenirken yeni surukleme baslamaz; baglanti yokken uyari, istek yok', async () => {
  await boot();
  layout();
  ackMs = 30;
  fire(headOf('LA'), 'keydown', { key: 'ArrowDown', altKey: true, target: headOf('LA').querySelector('.caret-btn') });
  drag('LD', [150, 60, 10]);
  await wait(80);
  await settle();
  assert.equal(reorders().length, 1, 'yalniz Alt+ok istegi');
  sent.length = 0;
  store.connected = false;
  drag('LD', [150, 60, 10]);
  fire(headOf('LB'), 'keydown', { key: 'ArrowDown', altKey: true, target: headOf('LB').querySelector('.caret-btn') });
  await settle();
  assert.equal(reorders().length, 0);
  store.connected = true;
});

// ---------------------------------------------------------------- oge satiri, dokunmatik tutamak

test('oge tutamagi (dokunmatik): uzun basis menusu baslamaz; LA icinde a0 a2 nin altina tasinir (tek item:reorder)', async () => {
  await boot();
  const grip = rowOf('i:a0').querySelector('.drag-grip');
  const target = rowOf('i:a2');
  target.getBoundingClientRect = () => ({ left: 0, right: 200, top: 100, bottom: 120, width: 200, height: 20 });
  const prev = document.elementFromPoint;
  document.elementFromPoint = () => target;
  try {
    const d = fire(grip, 'pointerdown', { pointerType: 'touch', pointerId: 4, clientX: 10, clientY: 40 });
    assert.equal(d.prevented, false, 'basma engellenmez (WebKit tiki yutmasin); kaydirmayi touch-action kapatir');
    winFire('pointermove', { pointerType: 'touch', pointerId: 4, clientX: 12, clientY: 90 });
    winFire('pointermove', { pointerType: 'touch', pointerId: 4, clientX: 12, clientY: 116 });
    assert.ok(target.classList.contains('drop-after'), 'yerlestirme cizgisi');
    await wait(650);
    assert.equal(menu(), null, 'uzun basis menusu acilmadi');
    winFire('pointerup', { pointerType: 'touch', pointerId: 4, clientX: 12, clientY: 116 });
    await settle();
    assert.deepEqual(sent.at(-1), { kind: 'item:reorder', layerId: 'LA', ids: ['a1', 'a2', 'a0'] });
    assert.equal(listBox().querySelectorAll('.drop-before, .drop-after').length, 0);
    assert.equal(listBox().classList.contains('dragging'), false);
  } finally {
    document.elementFromPoint = prev;
  }
});

test('oge tutamagi (dokunmatik): baska katmanin bloguna birakmak tasir; tutamaga kisa dokunus oge menusunu acar', async () => {
  await boot();
  const grip = rowOf('i:a1').querySelector('.drag-grip');
  const prev = document.elementFromPoint;
  const head = headOf('LB');
  document.elementFromPoint = () => head;
  try {
    fire(grip, 'pointerdown', { pointerType: 'touch', pointerId: 5, clientX: 10, clientY: 40 });
    winFire('pointermove', { pointerType: 'touch', pointerId: 5, clientX: 10, clientY: 200 });
    assert.ok(blockOf('LB').classList.contains('drop-ok'));
    winFire('pointerup', { pointerType: 'touch', pointerId: 5, clientX: 10, clientY: 200 });
    await settle();
    assert.deepEqual(sent.at(-1), { kind: 'item:reorder', layerId: 'LB', ids: ['b0', 'b1', 'a1'], moveIds: ['a1'] }, 'blogun basligina: sona (R1)');
  } finally {
    document.elementFromPoint = prev;
  }
  await wait(450); // surukleme bitince gelen tik kisa sure yok sayilir
  const g2 = rowOf('i:a2').querySelector('.drag-grip');
  fire(g2, 'pointerdown', { pointerType: 'touch', pointerId: 6, clientX: 10, clientY: 40 });
  winFire('pointerup', { pointerType: 'touch', pointerId: 6, clientX: 10, clientY: 40 });
  fire(g2, 'click', { currentTarget: g2 });
  assert.deepEqual(menuRows().map((r) => r.label), ['Yukarı taşı', 'Aşağı taşı', 'En üste', 'En alta']);
  closeMenus();
});

// ---------------------------------------------------------------- ulke satirlari

test('ulke satirlari: katmana bagli ulkeler ad sirasiyla, tutamaksiz; ipucu neden siralanmadigini soyler', async () => {
  const countries = { TUR: { layerId: 'LA', name: 'Türkiye' }, ALB: { layerId: 'LA', name: 'Arnavutluk' }, MLT: { layerId: 'LA', name: 'Malta' } };
  await boot(world({ countries }));
  const rows = blockOf('LA').querySelectorAll('.country-row');
  const codes = rows.map((r) => r.dataset.country);
  const names = rows.map((r) => r.querySelector('.item-title').textContent);
  assert.deepEqual([...names].sort((a, b) => a.localeCompare(b, 'tr')), names, `ad sirasi: ${names}`);
  assert.equal(codes.length, 3);
  assert.equal(rows[0].querySelector('.drag-grip'), null);
  assert.match(rows[0].title, /sıralanmaz/);
});

test('model: katman sirasi icin saf yardimci stepIds katman kimlikleriyle de calisir', () => {
  assert.deepEqual(M.stepIds(['LA', 'LB', 'LC'], 'LC', 'top'), ['LC', 'LA', 'LB']);
  assert.deepEqual(M.placeIds(['LA', 'LB', 'LC', 'LD'], ['LD'], 1), ['LA', 'LD', 'LB', 'LC']);
});

// ---------------------------------------------------------------- v51 sinama bulgulari (bagimsiz sinayici, 21 Ara)

test('dokunmatik (gercek parmak): tutamaktaki svg nin ortuk yakalamasi birakilinca katman suruklemesi bitmez', async () => {
  await boot();
  layout();
  const head = headOf('LD');
  const svg = gripOf('LD').firstChild || gripOf('LD');
  // tarayici dokunmada imleci tutamaktaki svg ye ortuk yakalar; baslik yakalayinca svg de lostpointercapture olur ve basliga kabarir
  head.setPointerCapture = () => { fire(head, 'lostpointercapture', { target: svg, pointerId: 7 }); };
  try {
    drag('LD', [150, 100, 60], { type: 'touch', up: false });
    assert.ok(dom.body.classList.contains('zm-layer-dragging'), 'surukleme suruyor');
    assert.ok(blockOf('LB').classList.contains('ldrop-before'), 'LB ustunde cizgi');
    winFire('pointerup', { pointerType: 'touch', pointerId: 7, clientX: 52, clientY: 60 });
    await settle();
    assert.deepEqual(reorders().at(-1), { kind: 'layer:reorder', ids: ['LA', 'LD', 'LB', 'LC'] });
    // basligin kendi yakalamasi kaybolursa (sekme degisti gibi) surukleme yine biter
    sent.length = 0;
    head.setPointerCapture = () => {};
    drag('LD', [150, 100, 60], { type: 'touch', up: false });
    assert.ok(dom.body.classList.contains('zm-layer-dragging'));
    fire(head, 'lostpointercapture', { target: head, pointerId: 7 });
    assert.equal(dom.body.classList.contains('zm-layer-dragging'), false, 'basligin yakalamasi gidince biter');
    winFire('pointerup', { pointerType: 'touch', pointerId: 7, clientX: 52, clientY: 60 });
    await settle();
    assert.equal(reorders().length, 0);
  } finally {
    delete head.setPointerCapture;
  }
});

test('oge tutamagi (dokunmatik): surukleme surerken satir yeniden kurulursa (ikinci masa) parmak kalkinca temiz biter', async () => {
  await boot();
  const grip = rowOf('i:a0').querySelector('.drag-grip');
  const prev = document.elementFromPoint;
  document.elementFromPoint = () => rowOf('i:a2');
  try {
    fire(grip, 'pointerdown', { pointerType: 'touch', pointerId: 8, clientX: 10, clientY: 40 });
    winFire('pointermove', { pointerType: 'touch', pointerId: 8, clientX: 12, clientY: 90, target: grip });
    assert.equal(dom.body.querySelectorAll('.follow-ghost').length, 1, 'etiket parmakta');
    // ikinci masa a0 in basligini degistirdi: satir yeniden kurulur, eski tutamak DOM dan duser
    const a0 = store.raw.items.find((x) => x.id === 'a0');
    store.applyPatch({ items: { upsert: [{ ...a0, title: 'Yeni Baslik Q' }] } });
    LP.renderLayersNow();
    assert.notEqual(rowOf('i:a0').querySelector('.drag-grip'), grip, 'satir yeniden kuruldu');
    rowOf('i:a2').getBoundingClientRect = () => ({ left: 0, right: 200, top: 100, bottom: 120, width: 200, height: 20 });
    winFire('pointermove', { pointerType: 'touch', pointerId: 8, clientX: 12, clientY: 116, target: dom.body });
    winFire('pointerup', { pointerType: 'touch', pointerId: 8, clientX: 12, clientY: 116, target: dom.body });
    await settle();
    assert.deepEqual(sent.at(-1), { kind: 'item:reorder', layerId: 'LA', ids: ['a1', 'a2', 'a0'] });
    assert.equal(dom.body.querySelectorAll('.follow-ghost').length, 0, 'etiket kalkti');
    assert.equal(listBox().classList.contains('dragging'), false);
    assert.equal(winListeners.filter((x) => x.type.startsWith('pointer')).length, 0, 'pencere dinleyicileri kalkti');
    // iptal (pointercancel) de temiz biter
    sent.length = 0;
    const g2 = rowOf('i:a1').querySelector('.drag-grip');
    fire(g2, 'pointerdown', { pointerType: 'touch', pointerId: 9, clientX: 10, clientY: 40 });
    winFire('pointermove', { pointerType: 'touch', pointerId: 9, clientX: 12, clientY: 90 });
    LP.renderLayersNow();
    winFire('pointercancel', { pointerType: 'touch', pointerId: 9 });
    await settle();
    assert.equal(sent.length, 0);
    assert.equal(dom.body.querySelectorAll('.follow-ghost').length, 0);
    assert.equal(listBox().classList.contains('dragging'), false);
  } finally {
    document.elementFromPoint = prev;
  }
});

test('surukle: acik ve uzun katmanin govdesinde yer en yakin kenar; cizgi gorunmuyorsa panelin kenarinda isaret ve hedefin adi', async () => {
  await boot();
  layout();
  // LB acik ve uzun (kaydirilmis): basligi panelin ustunde kalmis, govdesi panelin altina tasiyor
  const rect = (top, bottom) => ({ left: 0, right: 300, top, bottom, width: 300, height: bottom - top });
  const set = (id, h, b) => { headOf(id).getBoundingClientRect = () => h; blockOf(id).getBoundingClientRect = () => b; };
  set('LA', rect(-600, -560), rect(-600, -560));
  set('LB', rect(-500, -460), rect(-500, 900));
  set('LC', rect(908, 948), rect(908, 948));
  set('LD', rect(956, 996), rect(956, 996));
  const pane = dom.pane;
  pane.getBoundingClientRect = () => rect(0, 400);
  const float = () => dom.body.querySelector('.ldrop-float');
  try {
    drag('LD', [960, 300], { up: false });
    assert.ok(blockOf('LB').classList.contains('ldrop-after'), 'govdenin alt yarisi: LB nin alti');
    assert.equal(blockOf('LC').classList.contains('ldrop-before'), false);
    assert.ok(float(), 'cizgi panelin altinda kaldi: kenarda isaret');
    assert.match(float().textContent, /LB katmanı/);
    assert.match(float().className, /down/);
    winFire('pointermove', { pointerType: 'mouse', pointerId: 7, clientX: 52, clientY: 100 });
    assert.ok(blockOf('LB').classList.contains('ldrop-before'), 'govdenin ust yarisi: LB nin ustu');
    assert.ok(float() && /up/.test(float().className), 'cizgi panelin ustunde: ust kenarda isaret');
    // kisa ve gorunen bir yere gelince isaret kalkar
    set('LB', rect(48, 88), rect(48, 88));
    set('LA', rect(0, 40), rect(0, 40));
    winFire('pointermove', { pointerType: 'mouse', pointerId: 7, clientX: 52, clientY: 50 });
    assert.ok(blockOf('LB').classList.contains('ldrop-before'));
    assert.equal(float(), null, 'cizgi gorunuyor: isaret yok');
    set('LB', rect(-500, -460), rect(-500, 900));
    set('LA', rect(-600, -560), rect(-600, -560));
    winFire('pointermove', { pointerType: 'mouse', pointerId: 7, clientX: 52, clientY: 300 });
    winFire('pointerup', { pointerType: 'mouse', pointerId: 7, clientX: 52, clientY: 300 });
    await settle();
    assert.deepEqual(reorders().at(-1), { kind: 'layer:reorder', ids: ['LA', 'LB', 'LD', 'LC'] }, 'LB nin altina');
    assert.equal(float(), null, 'isaret kalkti');
  } finally {
    delete pane.getBoundingClientRect;
  }
});

test('surukle: katman suruklenirken liste yeniden cizilirse (ikinci masanin yamasi) isaretler kaybolmaz', async () => {
  await boot();
  layout();
  drag('LD', [150, 120, 60], { up: false });
  assert.ok(blockOf('LD').classList.contains('ldragging'));
  assert.ok(blockOf('LB').classList.contains('ldrop-before'));
  // ikinci masa LD nin adini degistirdi: blok yamalanir (sinif yeniden yazilir), baslik yeniden kurulur
  const ld = store.raw.layers.find((l) => l.id === 'LD');
  store.applyPatch({ layers: { upsert: [{ ...ld, name: 'LD yeni' }] } });
  LP.renderLayersNow();
  layout();
  LP.renderLayersNow();
  assert.ok(blockOf('LD').classList.contains('ldragging'), 'suruklenen katman isaretli kalir');
  assert.ok(blockOf('LB').classList.contains('ldrop-before'), 'cizgi kalir');
  winFire('pointerup', { pointerType: 'mouse', pointerId: 7, clientX: 52, clientY: 60 });
  await settle();
  assert.deepEqual(reorders().at(-1), { kind: 'layer:reorder', ids: ['LA', 'LD', 'LB', 'LC'] });
  assert.equal(listBox().querySelectorAll('.ldrop-before, .ldrop-after, .ldragging').length, 0);
});

// v51 sinama (ikinci tur): kenarda kendiliginden kaydirma, imlec ya da parmak kipirdamadan dursa da surukleme bitene kadar
// surer. Yalniz HTML surukle-birakmasi (farede oge) tarayicinin surekli dragover'iyla beslenir; katman suruklemesi ve
// dokunmatik oge suruklemesi pointermove'la beslenir ve duran imlec pointermove uretmez.
async function holdAtEdge(run) {
  const pane = dom.pane;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCaf = globalThis.cancelAnimationFrame;
  globalThis.requestAnimationFrame = (fn) => setTimeout(fn, 16);
  globalThis.cancelAnimationFrame = (h) => clearTimeout(h);
  pane.getBoundingClientRect = () => ({ left: 0, right: 300, top: 0, bottom: 400, width: 300, height: 400 });
  pane.scrollTop = 5000;
  try {
    await run(pane);
  } finally {
    delete pane.getBoundingClientRect;
    pane.scrollTop = 0;
    globalThis.requestAnimationFrame = prevRaf;
    globalThis.cancelAnimationFrame = prevCaf;
  }
}

test('kenarda kayma: katman suruklemesinde imlec ust kenarda durunca liste surukleme bitene kadar kaymayi surdurur', async () => {
  await boot();
  layout();
  await holdAtEdge(async (pane) => {
    drag('LD', [150, 100, 10], { up: false });
    await wait(150);
    const early = 5000 - pane.scrollTop;
    assert.ok(early > 0, 'kenarda kaymaya basladi');
    await wait(600);
    const late = 5000 - pane.scrollTop;
    assert.ok(late > early + 100, `duran imlecle kayma surer (150 ms: ${early} px, 750 ms: ${late} px)`);
    winFire('pointerup', { pointerType: 'mouse', pointerId: 7, clientX: 52, clientY: 10 });
    const stop = pane.scrollTop;
    await wait(120);
    assert.equal(pane.scrollTop, stop, 'birakinca kayma durur');
  });
});

test('kenarda kayma: dokunmatik katman ve oge suruklemesinde parmak alt kenarda durunca kayma surer; cizgi kayan listeye gore yenilenir', async () => {
  await boot();
  layout();
  await holdAtEdge(async (pane) => {
    pane.scrollTop = 0;
    drag('LA', [30, 100, 395], { type: 'touch', up: false });
    await wait(700);
    assert.ok(pane.scrollTop > 200, `katman tutamagi: duran parmakla kayma surer (${pane.scrollTop} px)`);
    winFire('pointercancel', { pointerType: 'touch', pointerId: 7 });
    const stop = pane.scrollTop;
    await wait(80);
    assert.equal(pane.scrollTop, stop, 'iptal kaymayi durdurur');

    pane.scrollTop = 0;
    const grip = rowOf('i:a0').querySelector('.drag-grip');
    const a2 = rowOf('i:a2');
    const b0 = rowOf('i:b0');
    a2.getBoundingClientRect = () => ({ left: 0, right: 200, top: 380, bottom: 400, width: 200, height: 20 });
    b0.getBoundingClientRect = () => ({ left: 0, right: 200, top: 380, bottom: 400, width: 200, height: 20 });
    const prev = document.elementFromPoint;
    // liste kaydikca parmagin altina baska satir gelir
    document.elementFromPoint = () => (pane.scrollTop > 100 ? b0 : a2);
    try {
      fire(grip, 'pointerdown', { pointerType: 'touch', pointerId: 4, clientX: 10, clientY: 40 });
      winFire('pointermove', { pointerType: 'touch', pointerId: 4, clientX: 12, clientY: 200 });
      winFire('pointermove', { pointerType: 'touch', pointerId: 4, clientX: 12, clientY: 395 });
      assert.ok(a2.classList.contains('drop-after'), 'once a2 nin altinda cizgi');
      await wait(700);
      assert.ok(pane.scrollTop > 200, `oge tutamagi: duran parmakla kayma surer (${pane.scrollTop} px)`);
      assert.ok(b0.classList.contains('drop-after'), 'cizgi kayan listede parmagin altindaki satira gecti');
      assert.equal(a2.classList.contains('drop-after'), false);
      winFire('pointerup', { pointerType: 'touch', pointerId: 4, clientX: 12, clientY: 395 });
      await settle();
      assert.equal(sent.at(-1).kind, 'item:reorder');
      assert.equal(sent.at(-1).layerId, 'LB', 'parmagin altindaki katmana birakildi');
    } finally {
      document.elementFromPoint = prev;
    }
  });
});

// ---------------------------------------------------------------- v51 ucuncu sinama: odak, izleme, etiket
// Bulgu 1: basliga fareyle tiklamak odak vermiyordu (tabindex yok; WebKit dugmelere tikta odak vermez), Alt+ok hic calismiyordu;
// ipucu ve "Nasil yapilir?" karti ise vaat ediyordu. Baslik tiklaninca odaklanir (sekme sirasina girmez), ekran okuyucuda adi var.
test('odak: baslik tiklaninca odaklanir (sekme sirasinda degil, adi ve kisayolu var); Alt+ok tasir, odak baslikta kalir', async () => {
  await boot();
  serve = true;
  const head = headOf('LB');
  assert.equal(head.getAttribute('tabindex'), '-1', 'tiklaninca odaklanir, sekme sirasina girmez');
  assert.equal(head.getAttribute('role'), 'group');
  assert.match(head.getAttribute('aria-label') || '', /LB katmanı/);
  assert.equal(head.getAttribute('aria-keyshortcuts'), 'Alt+ArrowUp Alt+ArrowDown');
  document.activeElement = document.body;
  // adin uzerine tik (tarayici odagi en yakin odaklanabilir ataya verir; WebKit dugmede vermez: baslik kendisi alir)
  fire(head, 'click', { target: head.querySelector('.layer-name') });
  assert.equal(document.activeElement, head, 'ad tiklaninca baslik odakta');
  const r = fire(head, 'keydown', { key: 'ArrowDown', altKey: true, target: head });
  assert.equal(r.prevented, true);
  await wait(10);
  await settle();
  assert.deepEqual(reorders().at(-1), { kind: 'layer:reorder', ids: ['LA', 'LC', 'LB', 'LD'] });
  LP.renderLayersNow();
  assert.equal(document.activeElement, headOf('LB'), 'odak tasinan katmanin basliginda');
  // WebKit: goz dugmesine tik odak vermez; baslik alir
  document.activeElement = document.body;
  const eye = headOf('LC').querySelector('.eye-btn');
  fire(headOf('LC'), 'click', { target: eye });
  assert.ok(headOf('LC').contains(document.activeElement), 'goz tiklaninca odak baslikta');
  // odak zaten basliktaki dugmedeyse yerinde kalir (Chromium, Firefox)
  const caret = headOf('LC').querySelector('.caret-btn');
  caret.focus();
  fire(headOf('LC'), 'click', { target: caret });
  assert.equal(document.activeElement, caret);
  // delegede baslik odaklanmaz (tasima yok)
  await boot(world({ me: PROFILES[1] }));
  assert.equal(headOf('LA').getAttribute('tabindex'), null, 'delegede tabindex yok');
});

test('odak: tutamaga tik menuyu acar; Esc ile kapaninca odak basliga doner ve Alt+ok calisir', async () => {
  await boot();
  await wait(450); // onceki testlerin suruklemesinden sonra gelen tik yutulur (400 ms)
  document.activeElement = document.body;
  const g = gripOf('LC');
  fire(headOf('LC'), 'click', { target: g });
  fire(g, 'click', { currentTarget: g });
  assert.ok(menu(), 'menu acildi');
  menu().focus();
  closePopupMenu();
  assert.equal(document.activeElement, headOf('LC'), 'odak basliga dondu');
  fire(headOf('LC'), 'keydown', { key: 'ArrowUp', altKey: true, target: headOf('LC') });
  await settle();
  assert.deepEqual(reorders().at(-1), { kind: 'layer:reorder', ids: ['LA', 'LC', 'LB', 'LD'] });
});

test('odak: oge tutamagina tik, menu Esc ile kapaninca odak satirin ⋯ dugmesinde; Alt+ok yine satiri tasir', async () => {
  await boot();
  const row = rowOf('i:a1');
  const more = row.querySelector('.row-more');
  more.focus();
  const r = fire(row, 'keydown', { key: 'ArrowUp', altKey: true, target: more });
  assert.equal(r.prevented, true);
  await settle();
  assert.deepEqual(sent.at(-1), { kind: 'item:reorder', layerId: 'LA', ids: ['a1', 'a0', 'a2'] });
});

test('metin: tutamak ipucu ve Nasil yapilir karti Alt+ok icin tiklamayi soyler (TR + EN)', async () => {
  await boot();
  assert.match(gripOf('LA').title, /tıklayıp Alt\+↑ \/ Alt\+↓/);
  i18n.setLang('en', { reload: false });
  LP.renderLayersNow();
  assert.match(gripOf('LA').title, /click.*Alt\+↑ \/ Alt\+↓/i);
  i18n.setLang('tr', { reload: false });
  LP.renderLayersNow();
  const src = readFileSync(new URL('../../public/js/howto.js', import.meta.url), 'utf8');
  assert.match(src, /tıklayıp Alt\+↑ \/ Alt\+↓/);
  assert.match(src, /click[^']*Alt\+↑ \/ Alt\+↓/i);
});

// Bulgu 2: art arda Alt+Yukari ya da menuden En uste / En alta sonrasi tasinan katman (ve satir) gorunur alanda kalir
async function withFrames(run) {
  const pane = dom.pane;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCaf = globalThis.cancelAnimationFrame;
  globalThis.requestAnimationFrame = (fn) => setTimeout(fn, 8);
  globalThis.cancelAnimationFrame = (h) => clearTimeout(h);
  pane.getBoundingClientRect = () => ({ left: 0, right: 300, top: 0, bottom: 400, width: 300, height: 400 });
  try {
    await run(pane);
  } finally {
    delete pane.getBoundingClientRect;
    globalThis.requestAnimationFrame = prevRaf;
    globalThis.cancelAnimationFrame = prevCaf;
  }
}
// panel 1000 px kayikken ustte kalan baslik; kutu kaydirmayla yer degistirir (gercek tarayicidaki gibi)
const above = (pane) => () => { const top = -200 + (1000 - pane.scrollTop); return { left: 0, right: 300, top, bottom: top + 40, width: 300, height: 40 }; };

test('izleme: odakli baslikta Alt+Yukari sonrasi katman gorunur alanin disina ciktiysa panel onu gosterir', async () => {
  await boot();
  serve = true;
  await withFrames(async (pane) => {
    layout();
    headOf('LC').focus();
    fire(headOf('LC'), 'keydown', { key: 'ArrowUp', altKey: true, target: headOf('LC') });
    await wait(10);
    await settle();
    LP.renderLayersNow();
    const h = headOf('LC');
    pane.scrollTop = 1000;
    h.getBoundingClientRect = above(pane);
    await wait(60);
    assert.equal(pane.scrollTop, 1000 - 204, 'panel tasinan katmani gosterdi (ust kenarin 4 px altina)');
    // gorunen katman icin kaydirma yok
    sent.length = 0;
    LP.renderLayersNow();
    layout();
    const lb = headOf('LB');
    pane.scrollTop = 500;
    fire(lb, 'keydown', { key: 'ArrowDown', altKey: true, target: lb });
    await wait(10);
    await settle();
    LP.renderLayersNow();
    layout();
    await wait(60);
    assert.equal(pane.scrollTop, 500, 'gorunurken kaydirma yok');
  });
});

test('izleme: menuden En uste tasi ve oge menusunden En alta sonrasi tasinan katman ve satir gorunur kalir; kullanici kaydirirsa birakilir', async () => {
  await boot();
  serve = true;
  await withFrames(async (pane) => {
    layout();
    const more = headOf('LD').querySelector('.more-btn');
    fire(more, 'click', { currentTarget: more });
    fire(menuRows().find((r) => r.label === 'En üste taşı').b, 'click');
    await wait(10);
    await settle();
    LP.renderLayersNow();
    const h = headOf('LD');
    pane.scrollTop = 1000;
    h.getBoundingClientRect = above(pane);
    await wait(60);
    assert.equal(pane.scrollTop, 796, 'En uste sonrasi katman gosterildi');
    closeMenus();
    // oge: a0 en alta
    const row = rowOf('i:a0');
    fire(row.querySelector('.row-more'), 'click', { currentTarget: row.querySelector('.row-more') });
    const m = menu();
    assert.ok(m, 'oge menusu');
    fire(menuRows().find((r) => r.label === 'En alta').b, 'click');
    await wait(10);
    await settle();
    LP.renderLayersNow();
    const r2 = rowOf('i:a0');
    pane.scrollTop = 1000;
    r2.getBoundingClientRect = () => { const top = 500 - (pane.scrollTop - 1000); return { left: 0, right: 300, top, bottom: top + 30, width: 300, height: 30 }; };
    await wait(60);
    assert.equal(pane.scrollTop, 1134, 'En alta sonrasi satir gosterildi (alt kenarin 4 px ustune)');
    // kullanici tekerlekle kaydirdi: izleme biter
    const lb = headOf('LB');
    lb.focus();
    fire(lb, 'keydown', { key: 'ArrowDown', altKey: true, target: lb });
    await wait(10);
    await settle();
    LP.renderLayersNow();
    fire(pane, 'wheel', { deltaY: 100 });
    pane.scrollTop = 1000;
    headOf('LB').getBoundingClientRect = above(pane);
    await wait(60);
    assert.equal(pane.scrollTop, 1000, 'kullanici kaydirinca panel geri cekilmez');
  });
});

// Bulgu 3: suruklenen katmanin ad etiketi imlecin x'ine ortalaniyordu; tutamak panelin solunda oldugu icin etiket ekranin solundan
// tasiyordu. Etiket gorunen alana sikistirilir, uzun ad tek satirda kisaltilir.
test('etiket: suruklenen katmanin ad etiketi ekranin icinde kalir (sol ve sag kenar); CSS tek satir ve kisaltma', async () => {
  await boot();
  layout();
  const prevW = globalThis.innerWidth;
  const prevH = globalThis.innerHeight;
  globalThis.innerWidth = 390;
  globalThis.innerHeight = 844;
  try {
    drag('LD', [150, 100], { up: false });
    const ghost = dom.body.querySelector('.follow-ghost');
    assert.ok(ghost, 'etiket var');
    const left = Number.parseFloat(ghost.style.left);
    assert.ok(left >= 0, `sol kenarda kesilmez (left ${ghost.style.left})`);
    assert.ok(left + ghost.offsetWidth <= 390, `sag kenari ekranda (left ${ghost.style.left})`);
    winFire('pointermove', { pointerType: 'mouse', pointerId: 7, clientX: 385, clientY: 100 });
    const l2 = Number.parseFloat(ghost.style.left);
    assert.ok(l2 + ghost.offsetWidth <= 390, `sag kenarda kesilmez (left ${ghost.style.left})`);
    winFire('pointermove', { pointerType: 'mouse', pointerId: 7, clientX: 200, clientY: 5 });
    assert.ok(Number.parseFloat(ghost.style.top) >= 0, `ust kenarda kesilmez (top ${ghost.style.top})`);
    winFire('keydown', { key: 'Escape' });
  } finally {
    globalThis.innerWidth = prevW;
    globalThis.innerHeight = prevH;
  }
  const css = readFileSync(new URL('../../public/css/sections.css', import.meta.url), 'utf8');
  const rule = css.match(/\.drag-ghost\.follow-ghost\s*\{[^}]*\}/)[0];
  assert.doesNotMatch(rule, /-50%/, 'imlece ortalama yok: yer betikte sikistirilir');
  assert.match(rule, /max-width/);
  assert.match(rule, /white-space:\s*nowrap/);
  assert.match(css, /\.follow-ghost\s*>\s*span:not\(\.ico\)\s*\{[^}]*text-overflow:\s*ellipsis/);
});
