// Nomos: kurgusal Model BM kriz haritasi; zararsiz egitim yazilimi. SPEC-v31 (katman icinde oge sirasi), istemci:
// panel modeli siralamasi (layers-model.js), saf yerlestirme yardimcilari, satir menusu (Yukari/Asagi/En uste/En alta; uclarda
// sonuk), Alt+ok, surukle-birak yerlestirme cizgisi (ust/alt yari), coklu secim blogu baska katmana konumlu (tek item:reorder),
// kendi yerine birakmak bos, arama acikken ve kilitli katmanda kapali, delegede hicbir siralama denetimi yok, basliga
// birakmak bugunku istek govdesiyle (items:bulkUpdate) ayni. Gercek store.js ve panels/layers.js, sahte DOM, sahte soket.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { installFakeDom, fire, dataTransfer } from '../yardimcilar/v18-panel-sahte-dom.js';

const ROOT = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});

const dom = installFakeDom();
const i18n = await import('../../shared/i18n.js');
const api = await import('../../public/js/api.js');
const { store } = await import('../../public/js/store.js');
const LP = await import('../../public/js/panels/layers.js');
const M = await import('../../public/js/panels/layers-model.js');
const { closePopupMenu } = await import('../../public/js/map.js');

const tick = () => new Promise((r) => { setTimeout(r, 0); });
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

// Sahte socket.io: op'lari kaydeder, basariyla yanitlar
const sent = [];
const sock = {
  connected: true, io: { opts: {} },
  on() {}, removeAllListeners() {}, disconnect() { this.connected = false; },
  emit(ev, payload, ack) {
    if (ev !== 'op') return;
    sent.push(payload);
    if (typeof ack === 'function') setTimeout(() => ack({ ok: true, data: payload.kind === 'items:bulkUpdate' ? { count: payload.ids.length } : {} }), 0);
  },
};
globalThis.io = () => sock;
api.connectSocket('jeton-v31-sira-0123456789');

const PROFILES = [
  { id: 'adm', role: 'admin', username: 'masa', displayName: 'Kriz Masası' },
  { id: 'd1', role: 'delegate', username: 'd1', displayName: 'Alfa', groupIds: [], canEdit: true },
];
const mk = (id, layerId, extra = {}) => ({ id, layerId, type: 'marker', title: id.toUpperCase(), status: 'active', geometry: { type: 'Point', coordinates: [30, 30] }, ...extra });
function world({ me = PROFILES[0], items } = {}) {
  return {
    session: { id: 'S-v31', code: 'CCCCCC' }, me, profiles: PROFILES.map((p) => ({ ...p })), groups: [],
    layers: [{ id: 'LA', name: 'A katmanı', order: 0, visibility: { mode: 'public' } }, { id: 'LB', name: 'B katmanı', order: 1, visibility: { mode: 'public' } }],
    items: items || [
      ...['a0', 'a1', 'a2', 'a3', 'a4', 'a5'].map((id) => mk(id, 'LA')),
      ...['b0', 'b1', 'b2', 'b3'].map((id) => mk(id, 'LB')),
    ],
    countries: {}, palette: [],
  };
}

let booted = false;
async function boot(state = world()) {
  store.setViewAs(null);
  i18n.setLang('tr', { reload: false });
  store.setState(state);
  store.connected = true;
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
const rowOf = (key) => listBox().querySelector(`.item-row[data-key="${key}"]`);
const blockOf = (id) => listBox().querySelector(`[data-layer="${id}"]`);
const keysIn = (id) => blockOf(id).querySelectorAll('.item-row').map((n) => n.dataset.key.slice(2));
const menu = () => dom.body.querySelector('.menu-pop');
function closeMenus() { closePopupMenu(); for (const m of dom.body.querySelectorAll('.menu-pop')) m.remove(); }
const menuRows = () => menu().querySelectorAll('.menu-item').map((b) => ({ label: b.querySelector('.menu-label').textContent, disabled: b.disabled, title: b.title, b }));
const settle = async () => { for (let i = 0; i < 5; i++) await tick(); };
// satirin yuksekligi 20 px: ust yari 0-9, alt yari 10-19 (sahte kutu)
const rect = (row, top = 100) => { row.getBoundingClientRect = () => ({ left: 0, right: 200, top, bottom: top + 20, width: 200, height: 20 }); };

// ---------------------------------------------------------------- model

test('model: katman ogeleri listOrder ile siralanir; esitlikte dizi sirasi, alansizlar sonra; siralanmamis katman dizi sirasinda', () => {
  const items = [mk('x', 'LA'), mk('y', 'LA', { listOrder: 1 }), mk('z', 'LA', { listOrder: 0 }), mk('w', 'LA', { listOrder: 1 }), mk('p', 'LB'), mk('q', 'LB')];
  const view = { items, layers: [{ id: 'LA', order: 0 }, { id: 'LB', order: 1 }], layersById: new Map([['LA', {}], ['LB', {}]]) };
  const model = M.buildPanelModel(view, {
    admin: true, q: '', collapsed: new Set(), showAll: new Set(), shownCountries: [], countryName: (c) => c, countryDraft: () => false,
    compare: (a, b) => a.localeCompare(b), canAuthor: true, isLayerShown: () => true,
  });
  assert.deepEqual(model.blocks[0].rows.map((r) => r.key), ['i:z', 'i:y', 'i:w', 'i:x']);
  assert.deepEqual(model.blocks[1].rows.map((r) => r.key), ['i:p', 'i:q']);
});

test('saf yardimcilar: placeIds blogu kendi sirasiyla koyar, kendi yerine birakmak ayni sira; stepIds uclarda null', () => {
  const o = ['a', 'b', 'c', 'd', 'e'];
  assert.deepEqual(M.placeIds(o, ['a'], 4), ['b', 'c', 'd', 'a', 'e'], '1. sira 4. siraya');
  assert.deepEqual(M.placeIds(o, ['a'], 0), o, 'kendi ustune');
  assert.deepEqual(M.placeIds(o, ['a'], 1), o, 'kendi altina');
  assert.deepEqual(M.placeIds(o, ['b', 'd'], 0), ['b', 'd', 'a', 'c', 'e'], 'blok verilen sirayla (panel sirasini cagiran dizer)');
  assert.deepEqual(M.placeIds(o, ['b', 'd'], 4), ['a', 'c', 'b', 'd', 'e'], 'blok, d ile e arasina');
  assert.deepEqual(M.placeIds(o, ['x', 'y'], 2), ['a', 'b', 'x', 'y', 'c', 'd', 'e'], 'baska katmandan gelen');
  assert.deepEqual(M.placeIds(o, ['e'], 5), o);
  assert.deepEqual(M.stepIds(o, 'c', -1), ['a', 'c', 'b', 'd', 'e']);
  assert.deepEqual(M.stepIds(o, 'c', 1), ['a', 'b', 'd', 'c', 'e']);
  assert.deepEqual(M.stepIds(o, 'c', 'top'), ['c', 'a', 'b', 'd', 'e']);
  assert.deepEqual(M.stepIds(o, 'c', 'bottom'), ['a', 'b', 'd', 'e', 'c']);
  assert.equal(M.stepIds(o, 'a', -1), null);
  assert.equal(M.stepIds(o, 'a', 'top'), null);
  assert.equal(M.stepIds(o, 'e', 1), null);
  assert.equal(M.stepIds(o, 'e', 'bottom'), null);
  assert.equal(M.stepIds(o, 'yok', 1), null);
});

// ---------------------------------------------------------------- satir menusu ve klavye

test('menu: oge satirinda ⋯ (yalniz Kriz Masasi); dort satir TR, uclarda sonuk; Asagi tasi item:reorder gonderir', async () => {
  await boot();
  const btn = rowOf('i:a0').querySelector('.row-more');
  assert.ok(btn, '⋯ dugmesi');
  fire(btn, 'click', { currentTarget: btn });
  assert.ok(menu(), 'menu acildi');
  const rows = menuRows();
  assert.deepEqual(rows.map((r) => r.label), ['Yukarı taşı', 'Aşağı taşı', 'En üste', 'En alta']);
  assert.deepEqual(rows.map((r) => r.disabled), [true, false, true, false], 'ilk satir: yukari ve en uste sonuk');
  fire(rows[1].b, 'click');
  await settle();
  assert.deepEqual(sent.at(-1), { kind: 'item:reorder', layerId: 'LA', ids: ['a1', 'a0', 'a2', 'a3', 'a4', 'a5'] });
  // son satir
  closeMenus();
  const last = rowOf('i:a5').querySelector('.row-more');
  fire(last, 'click', { currentTarget: last });
  assert.deepEqual(menuRows().map((r) => r.disabled), [false, true, false, true]);
  fire(menuRows()[2].b, 'click');
  await settle();
  assert.deepEqual(sent.at(-1).ids, ['a5', 'a0', 'a1', 'a2', 'a3', 'a4'], 'En uste');
  closeMenus();
});

test('menu: sag tik ayni menuyu acar; Ingilizce etiketler', async () => {
  await boot();
  i18n.setLang('en', { reload: false });
  LP.renderLayersNow();
  const r = fire(rowOf('i:a2'), 'contextmenu', { clientX: 10, clientY: 10 });
  assert.equal(r.prevented, true, 'tarayici menusu acilmaz');
  assert.deepEqual(menuRows().map((x) => x.label), ['Move up', 'Move down', 'Move to top', 'Move to bottom']);
  closeMenus();
  i18n.setLang('tr', { reload: false });
  LP.renderLayersNow();
});

test('klavye: Alt+Asagi ve Alt+Yukari bir adim tasir (siralanmis katman), odak satirda kalir; uclarda istek yok', async () => {
  const items = ['a0', 'a1', 'a2'].map((id, i) => mk(id, 'LA', { listOrder: 2 - i }));
  await boot(world({ items }));
  assert.deepEqual(keysIn('LA'), ['a2', 'a1', 'a0'], 'panel listOrder sirasinda');
  const row = rowOf('i:a1');
  row.focus();
  let r = fire(row, 'keydown', { key: 'ArrowDown', altKey: true, target: row });
  assert.equal(r.prevented, true);
  await settle();
  assert.deepEqual(sent.at(-1), { kind: 'item:reorder', layerId: 'LA', ids: ['a2', 'a0', 'a1'] });
  // sunucu yamasi gelir: liste yeni sirada, odak ayni satirda
  store.applyPatch({ items: { upsert: [{ ...store.raw.items.find((x) => x.id === 'a0'), listOrder: 1 }, { ...store.raw.items.find((x) => x.id === 'a1'), listOrder: 2 }] } });
  LP.renderLayersNow();
  assert.deepEqual(keysIn('LA'), ['a2', 'a0', 'a1']);
  assert.equal(document.activeElement, rowOf('i:a1'));
  sent.length = 0;
  r = fire(rowOf('i:a1'), 'keydown', { key: 'ArrowDown', altKey: true, target: rowOf('i:a1') });
  await settle();
  assert.equal(sent.length, 0, 'son satir: istek yok');
  fire(rowOf('i:a2'), 'keydown', { key: 'ArrowUp', altKey: true, target: rowOf('i:a2') });
  await settle();
  assert.equal(sent.length, 0, 'ilk satir: istek yok');
  fire(rowOf('i:a0'), 'keydown', { key: 'ArrowUp', altKey: true, target: rowOf('i:a0') });
  await settle();
  assert.deepEqual(sent.at(-1).ids, ['a0', 'a2', 'a1']);
});

test('kapali: arama acikken menu satirlari sonuk ve nedeni ipucunda; Alt+ok istek gondermez; kilitli katmanda da', async () => {
  await boot();
  search().value = 'A';
  LP.renderLayersNow();
  const btn = rowOf('i:a1').querySelector('.row-more');
  fire(btn, 'click', { currentTarget: btn });
  const rows = menuRows();
  assert.ok(rows.every((x) => x.disabled), 'hepsi sonuk');
  assert.ok(rows.every((x) => /arama/i.test(x.title)), `ipucu: ${rows[0].title}`);
  closeMenus();
  fire(rowOf('i:a1'), 'keydown', { key: 'ArrowDown', altKey: true, target: rowOf('i:a1') });
  await settle();
  assert.equal(sent.length, 0);
  search().value = '';
  store.applyPatch({ layers: { upsert: [{ ...store.raw.layers.find((l) => l.id === 'LA'), locked: true }] } });
  LP.renderLayersNow();
  const b2 = rowOf('i:a1').querySelector('.row-more');
  fire(b2, 'click', { currentTarget: b2 });
  assert.ok(menuRows().every((x) => x.disabled && /kilitli/i.test(x.title)));
  closeMenus();
  fire(rowOf('i:a1'), 'keydown', { key: 'ArrowDown', altKey: true, target: rowOf('i:a1') });
  await settle();
  assert.equal(sent.length, 0);
});

// ---------------------------------------------------------------- surukle-birak

test('surukle: ayni katmanda alt yariya birakmak satirin altina koyar (1. sira 4. siraya); cizgi gorunur ve temizlenir', async () => {
  await boot();
  const dt = dataTransfer();
  const target = rowOf('i:a3');
  rect(target);
  fire(rowOf('i:a0'), 'dragstart', { dataTransfer: dt });
  const r = fire(blockOf('LA'), 'dragover', { dataTransfer: dt, target, clientY: 115 });
  assert.equal(r.prevented, true, 'birakilabilir');
  assert.ok(target.classList.contains('drop-after'), 'alt yari: altinda cizgi');
  fire(blockOf('LA'), 'dragover', { dataTransfer: dt, target, clientY: 103 });
  assert.ok(target.classList.contains('drop-before') && !target.classList.contains('drop-after'), 'ust yari: ustunde');
  fire(blockOf('LA'), 'dragover', { dataTransfer: dt, target, clientY: 115 });
  fire(blockOf('LA'), 'drop', { dataTransfer: dt, target, clientY: 115 });
  await settle();
  assert.deepEqual(sent.at(-1), { kind: 'item:reorder', layerId: 'LA', ids: ['a1', 'a2', 'a3', 'a0', 'a4', 'a5'] });
  assert.equal(listBox().querySelectorAll('.drop-before, .drop-after').length, 0, 'cizgi temizlendi');
  fire(rowOf('i:a0'), 'dragend', { dataTransfer: dt });
});

test('surukle: kendi yerine birakmak hicbir sey yapmaz; arama acikken cizgi yok ve istek yok', async () => {
  await boot();
  const dt = dataTransfer();
  const self = rowOf('i:a2');
  rect(self);
  fire(self, 'dragstart', { dataTransfer: dt });
  fire(blockOf('LA'), 'dragover', { dataTransfer: dt, target: self, clientY: 115 });
  fire(blockOf('LA'), 'drop', { dataTransfer: dt, target: self, clientY: 115 });
  await settle();
  assert.equal(sent.length, 0, 'kendi yeri: istek yok');
  fire(self, 'dragend', { dataTransfer: dt });
  search().value = 'A';
  LP.renderLayersNow();
  const t2 = rowOf('i:a4');
  rect(t2);
  fire(rowOf('i:a0'), 'dragstart', { dataTransfer: dt });
  const r = fire(blockOf('LA'), 'dragover', { dataTransfer: dt, target: t2, clientY: 115 });
  assert.equal(r.prevented, false, 'arama acik: ayni katmanda birakilamaz');
  assert.equal(listBox().querySelectorAll('.drop-before, .drop-after').length, 0);
  fire(blockOf('LA'), 'drop', { dataTransfer: dt, target: t2, clientY: 115 });
  await settle();
  assert.equal(sent.length, 0);
  fire(rowOf('i:a0'), 'dragend', { dataTransfer: dt });
});

test('surukle: coklu secim 3 oge baska katmanin 2. satirinin ustune; tek item:reorder (moveIds), kendi siralariyla', async () => {
  await boot();
  store.emit('multiSelection', []); // onceki testlerin secimi temizlenir
  // a3, a1, a4 secilir (secim sirasi panel sirasindan farkli)
  fire(rowOf('i:a3'), 'click', { ctrlKey: true });
  fire(rowOf('i:a1'), 'click', { ctrlKey: true });
  fire(rowOf('i:a4'), 'click', { ctrlKey: true });
  const dt = dataTransfer();
  const target = rowOf('i:b1');
  rect(target, 300);
  fire(rowOf('i:a1'), 'dragstart', { dataTransfer: dt });
  const r = fire(blockOf('LB'), 'dragover', { dataTransfer: dt, target, clientY: 304 });
  assert.equal(r.prevented, true);
  assert.ok(target.classList.contains('drop-before'));
  fire(blockOf('LB'), 'drop', { dataTransfer: dt, target, clientY: 304 });
  await settle();
  assert.equal(sent.length, 1, 'tek istek');
  assert.deepEqual(sent[0], { kind: 'item:reorder', layerId: 'LB', ids: ['b0', 'a1', 'a3', 'a4', 'b1', 'b2', 'b3'], moveIds: ['a1', 'a3', 'a4'] });
  fire(rowOf('i:a1'), 'dragend', { dataTransfer: dt });
});

test('surukle: katman basligina (satir disi) birakmak sona tasir; oge zaten sona dusuyorsa istek govdesi v30 ile ayni', async () => {
  // b3 dizide A'nin butun ogelerinden sonra: bugunku istek onu zaten sona koyar (duzeltme 2 R1: once dusmeyen hal item:reorder)
  await boot();
  const dt = dataTransfer();
  fire(rowOf('i:b3'), 'dragstart', { dataTransfer: dt });
  const head = blockOf('LA').firstChild;
  fire(blockOf('LA'), 'dragover', { dataTransfer: dt, target: head });
  fire(blockOf('LA'), 'drop', { dataTransfer: dt, target: head });
  await settle();
  assert.deepEqual(sent, [{ kind: 'items:bulkUpdate', ids: ['b3'], patch: { layerId: 'LA' } }]);
  fire(rowOf('i:b3'), 'dragend', { dataTransfer: dt });
});

test('delege: satirda ⋯ yok, surukleme yok, sag tik ve Alt+ok sessiz', async () => {
  await boot(world({ me: PROFILES[1] }));
  const row = rowOf('i:a1');
  assert.equal(row.querySelector('.row-more'), null);
  assert.equal(row.draggable, false);
  const r = fire(row, 'contextmenu', { clientX: 1, clientY: 1 });
  assert.equal(r.prevented, false);
  assert.equal(menu(), null);
  fire(row, 'keydown', { key: 'ArrowDown', altKey: true, target: row });
  await settle();
  assert.equal(sent.length, 0);
  // taraf gozuyle bakan Kriz Masasi da denetim gormez
  await boot();
  store.setViewAs('d1');
  LP.renderLayersNow();
  assert.equal(listBox().querySelectorAll('.row-more').length, 0);
  store.setViewAs(null);
  LP.renderLayersNow();
});

test('artimli cizim: siralama yamasi satir kurmaz, yalniz yer degistiren satir tasinir; harita icin yapisal karsilastirma', async () => {
  const { onlyListOrderDiffers } = await import('../../shared/list-order.js');
  const items = ['a0', 'a1', 'a2', 'a3', 'a4', 'a5'].map((id, i) => mk(id, 'LA', { listOrder: i }));
  await boot(world({ items }));
  const body = blockOf('LA').querySelector('.layer-items');
  const nodes = new Map(keysIn('LA').map((k) => [k, rowOf(`i:${k}`)]));
  const s0 = LP.layersRenderStats();
  let moves = 0;
  const orig = body.insertBefore.bind(body);
  body.insertBefore = (n, ref) => { moves++; return orig(n, ref); };
  // sunucu yamasi: a0 sona (JSON'dan gelmis gibi yeni nesneler)
  const next = ['a1', 'a2', 'a3', 'a4', 'a5', 'a0'];
  store.applyPatch({ items: { upsert: JSON.parse(JSON.stringify(store.raw.items.map((it) => ({ ...it, listOrder: next.indexOf(it.id) })))) } });
  LP.renderLayersNow();
  delete body.insertBefore;
  assert.deepEqual(keysIn('LA'), next);
  assert.equal(moves, 1, 'tek tasima');
  for (const [k, n] of nodes) assert.equal(rowOf(`i:${k}`), n, `${k} ayni dugum`);
  const s1 = LP.layersRenderStats();
  assert.equal(s1.built - s0.built, 0, 'hicbir satir yeniden kurulmadi');
  // harita: yalniz listOrder farki (JSON'dan yeni nesne) yapisal olarak taninir; baska alan farki taninmaz
  const a = { id: 'x', geometry: { type: 'Point', coordinates: [1, 2] }, style: { color: '#fff' }, listOrder: 1 };
  assert.equal(onlyListOrderDiffers(a, JSON.parse(JSON.stringify({ ...a, listOrder: 5 })), true), true);
  assert.equal(onlyListOrderDiffers(a, JSON.parse(JSON.stringify({ ...a, listOrder: 5 }))), false, 'sig karsilastirma (sunucu) nesne kimligine bakar');
  assert.equal(onlyListOrderDiffers(a, { ...a, geometry: { type: 'Point', coordinates: [1, 3] } }, true), false);
  assert.equal(onlyListOrderDiffers(a, { ...a, extra: 1 }, true), false);
});

test('dokunmatik: uzun basis menuyu acar, ardindan gelen fare olaylari yutulur; kisa dokunus ve kayan parmak menu acmaz', async () => {
  await boot();
  const row = rowOf('i:a2');
  fire(row, 'pointerdown', { pointerType: 'touch', clientX: 10, clientY: 10 });
  assert.equal(row.draggable, false, 'dokunmada surukleme kaynagi degil');
  await wait(650);
  assert.ok(menu(), 'uzun basis menuyu acti');
  const end = fire(row, 'touchend', { cancelable: true });
  assert.equal(end.prevented, true, 'parmak kalkinca uretilen mousedown ve tik yutulur');
  fire(row, 'pointerup', { pointerType: 'touch' });
  // tarayicinin geciken menu olayi ikinci kez acip kapatmaz
  const cm = fire(row, 'contextmenu', {});
  assert.equal(cm.prevented, true);
  assert.ok(menu(), 'menu acik kaldi');
  closeMenus();
  // kisa dokunus
  fire(row, 'pointerdown', { pointerType: 'touch', clientX: 10, clientY: 10 });
  await wait(100);
  fire(row, 'pointerup', { pointerType: 'touch' });
  await wait(600);
  assert.equal(menu(), null, 'kisa dokunus menu acmaz');
  // kayan parmak (kaydirma)
  fire(row, 'pointerdown', { pointerType: 'touch', clientX: 10, clientY: 10 });
  fire(row, 'pointermove', { pointerType: 'touch', clientX: 10, clientY: 40 });
  await wait(650);
  assert.equal(menu(), null, 'kaydirma menu acmaz');
  fire(row, 'pointerup', { pointerType: 'touch' });
  // fare: surukleme kaynagi geri gelir
  fire(row, 'pointerdown', { pointerType: 'mouse', clientX: 10, clientY: 10 });
  assert.equal(row.draggable, true);
  fire(row, 'pointerup', { pointerType: 'mouse' });
});

test('otomatik kaydirma: surukleme kapin alt ya da ust kenarina gelince liste kayar; ortada ve birakinca durur', async () => {
  await boot();
  const pane = dom.body.querySelector('#panel-layers');
  const raf = globalThis.requestAnimationFrame;
  const caf = globalThis.cancelAnimationFrame;
  globalThis.requestAnimationFrame = (fn) => setTimeout(fn, 5);
  globalThis.cancelAnimationFrame = (h) => clearTimeout(h);
  pane.getBoundingClientRect = () => ({ left: 0, right: 300, top: 0, bottom: 400, width: 300, height: 400 });
  try {
    const dt = dataTransfer();
    fire(rowOf('i:a0'), 'dragstart', { dataTransfer: dt });
    pane.scrollTop = 100;
    fire(pane, 'dragover', { dataTransfer: dt, clientY: 395 });
    await wait(40);
    const down = pane.scrollTop;
    assert.ok(down > 100, `alt kenar: asagi kayar (${down})`);
    fire(pane, 'dragover', { dataTransfer: dt, clientY: 200 });
    await wait(30);
    const mid = pane.scrollTop;
    await wait(30);
    assert.equal(pane.scrollTop, mid, 'ortada durur');
    fire(pane, 'dragover', { dataTransfer: dt, clientY: 5 });
    await wait(40);
    assert.ok(pane.scrollTop < mid, `ust kenar: yukari kayar (${pane.scrollTop})`);
    fire(rowOf('i:a0'), 'dragend', { dataTransfer: dt });
    const end = pane.scrollTop;
    await wait(30);
    assert.equal(pane.scrollTop, end, 'surukleme bitince durur');
  } finally {
    globalThis.requestAnimationFrame = raf;
    globalThis.cancelAnimationFrame = caf;
  }
});

test('sayfalama: 160 ogeli katmanda yalniz 150 satir cizilir; "En alta" katmanin gercek sonuna goturur', async () => {
  const items = Array.from({ length: 160 }, (_, i) => mk(`p${String(i).padStart(3, '0')}`, 'LA'));
  await boot(world({ items }));
  assert.equal(blockOf('LA').querySelectorAll('.item-row[data-id]').length, M.ITEMS_PAGE);
  const btn = rowOf('i:p000').querySelector('.row-more');
  fire(btn, 'click', { currentTarget: btn });
  const rows = menuRows();
  assert.equal(rows[3].disabled, false);
  fire(rows[3].b, 'click');
  await settle();
  const ids = sent.at(-1).ids;
  assert.equal(ids.length, 160);
  assert.equal(ids.at(-1), 'p000', 'gercek son (cizilmeyen satirlarin da altina)');
  assert.equal(ids[0], 'p001');
  closeMenus();
});

test('WebKit: dragenter de kabul eder (dragover gelmeden birakma calisir); relatedTarget yok ve imlec blokta iken cizgi kalir', async () => {
  await boot();
  const dt = dataTransfer();
  const target = rowOf('i:a3');
  rect(target);
  const block = blockOf('LA');
  block.getBoundingClientRect = () => ({ left: 0, right: 200, top: 50, bottom: 300, width: 200, height: 250 });
  fire(rowOf('i:a0'), 'dragstart', { dataTransfer: dt });
  const r = fire(block, 'dragenter', { dataTransfer: dt, target, clientX: 20, clientY: 115 });
  assert.equal(r.prevented, true, 'dragenter kabul edildi');
  assert.ok(target.classList.contains('drop-after'));
  fire(block, 'dragleave', { dataTransfer: dt, target: rowOf('i:a2'), clientX: 20, clientY: 115 });
  assert.ok(target.classList.contains('drop-after'), 'blok icinde: cizgi kalir');
  fire(block, 'drop', { dataTransfer: dt, target, clientX: 20, clientY: 115 });
  await settle();
  assert.deepEqual(sent.at(-1), { kind: 'item:reorder', layerId: 'LA', ids: ['a1', 'a2', 'a3', 'a0', 'a4', 'a5'] });
  fire(rowOf('i:a0'), 'dragend', { dataTransfer: dt });
  // bloktan cikis (relatedTarget yok, imlec disarida): cizgi temizlenir
  fire(rowOf('i:a0'), 'dragstart', { dataTransfer: dt });
  fire(block, 'dragenter', { dataTransfer: dt, target, clientX: 20, clientY: 115 });
  fire(block, 'dragleave', { dataTransfer: dt, target, clientX: 20, clientY: 400 });
  assert.equal(listBox().querySelectorAll('.drop-before, .drop-after').length, 0);
  fire(rowOf('i:a0'), 'dragend', { dataTransfer: dt });
});
