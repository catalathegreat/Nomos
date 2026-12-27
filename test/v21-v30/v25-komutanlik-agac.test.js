// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v25 5.8, 5.13: Harita sekmesindeki komutanlik agaci
// (public/js/panels/command-tree.js), katman panelinin arama ortagi, taraf kartindaki satir. Gercek store.js, layers.js; sahte DOM.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { fire } from '../yardimcilar/v18-panel-sahte-dom.js';
import {
  BLUE, RED, ctx, delegateWorld, dom, field, map, menuNode, mk, sampleItems, seenOf, setWorld, store, texts, treeHost, wait,
} from '../yardimcilar/v25-komutanlik-ortak.js';

const LP = await import('../../public/js/panels/layers.js');
const T = await import('../../public/js/panels/command-tree.js');
const CA = await import('../../public/js/command-actions.js');
const M = await import('../../public/js/command-model.js');
const MS = await import('../../public/js/multisel.js');

const tree = () => treeHost.querySelector('.cmd-tree');
const rows = () => treeHost.querySelectorAll('.cmd-row');
const row = (key) => rows().find((n) => n.dataset.key === key) || null;
const keys = () => rows().map((n) => n.dataset.key);
const key = (k, extra = {}) => fire(tree(), 'keydown', { key: k, target: document.activeElement, altKey: false, ...extra });
const search = async (q) => {
  const input = dom.host.querySelector('.layer-search');
  input.value = q;
  fire(input, 'input');
  await wait(280);
};

before(() => {
  setWorld();
  LP.init({});
  MS.initMultiSel(ctx());
  CA.initCommandActions(ctx());
  T.initCommandTree(ctx());
});

test('5.8: agac katman listesinin ustunde, arama satirinin altinda; kap layers.js kokune tasinir', () => {
  const kids = dom.host.children.map((n) => n.id || n.className);
  // SPEC-v36 6.6: Kriz Masasinin Baslangic karti (start-card.js) agacin onunde
  assert.deepEqual(kids, ['layers-top', 'start-tasks', 'command-tree-host', 'layer-list']);
});

test('5.8: masada taraf acik, komutanlik kapali, "Bagli olmayan birlikler" kapali; yalniz acik dal DOMda', () => {
  setWorld();
  T.drawTreeNow();
  assert.equal(treeHost.hidden, false);
  assert.deepEqual(keys(), ['party:f_blue', 'cmd:ordu', 'loose:f_blue', 'party:f_red', 'cmd:r_ordu']);
  assert.equal(row('unit:b1'), null);
  fire(row('cmd:ordu').querySelector('.cmd-caret'), 'click');
  assert.deepEqual(keys().slice(0, 5), ['party:f_blue', 'cmd:ordu', 'cmd:kol', 'unit:a3', 'unit:a2']);
  fire(row('loose:f_blue'), 'click');
  assert.ok(row('unit:b1'), 'bagsiz birlik');
  fire(row('loose:f_blue'), 'click');
  assert.match(row('party:f_blue').textContent, /2 komutanlık, 3 bağlı/);
  assert.match(row('cmd:ordu').textContent, /1\. OrduOrdu3/, 'ad, seviye, alt agactaki birlik sayisi');
});

test('5.8 erisilebilirlik: tree, treeitem, aria-level, aria-expanded, aria-multiselectable, aria-selected; tek sekme duragi', () => {
  setWorld();
  T.drawTreeNow();
  assert.equal(tree().getAttribute('role'), 'tree');
  assert.equal(tree().getAttribute('aria-multiselectable'), 'true');
  const n = row('cmd:ordu');
  assert.deepEqual([n.getAttribute('role'), n.getAttribute('aria-level'), n.getAttribute('aria-expanded'), n.getAttribute('aria-selected')], ['treeitem', '2', 'true', 'false']);
  assert.equal(row('unit:a2').getAttribute('aria-expanded'), null);
  assert.equal(row('unit:a2').getAttribute('aria-level'), '3');
  assert.equal(row('party:f_blue').getAttribute('aria-selected'), null, 'taraf satiri secilmez');
  assert.equal(rows().filter((x) => x.getAttribute('tabindex') === '0').length, 1);
  for (const b of treeHost.querySelectorAll('.cmd-more')) assert.equal(b.getAttribute('tabindex'), '-1');
});

test('5.8: tik yalniz secer, hedef ekran disindaysa kayar; Ctrl ekler, Shift aralik; cift tik komutanligin hepsi', async () => {
  setWorld();
  T.drawTreeNow();
  map.panned.length = 0;
  fire(row('unit:a2'), 'click');
  assert.deepEqual(store.selection, { kind: 'item', id: 'a2' });
  assert.equal(map.panned.length, 0, 'ekrandaki birlikte harita oynamaz');
  assert.ok(row('unit:a2').classList.contains('selected'));
  fire(row('unit:a3'), 'click', { ctrlKey: true });
  assert.deepEqual(store.selectedItemIds().sort(), ['a2', 'a3']);
  fire(row('unit:a3'), 'click', { metaKey: true });
  assert.deepEqual(store.selectedItemIds(), ['a2'], 'ikinci Ctrl+tik cikarir');
  fire(row('cmd:kol'), 'click');
  fire(row('unit:a2'), 'click', { shiftKey: true });
  assert.deepEqual(store.selectedItemIds().sort(), ['a2', 'a3', 'kol'], 'aralik');
  fire(row('cmd:ordu'), 'click');
  fire(row('cmd:ordu'), 'click', { detail: 2 });
  await wait(0); // eylem modulu tiklaninca gelir (SPEC-v44 3.4)
  assert.deepEqual(store.selectedItemIds().sort(), ['a1', 'a2', 'a3', 'kol', 'ordu']);
  // ekran disindaki ogede yumusak kayma
  store.applyPatch({ items: { upsert: [mk('a2', 170, { commandId: 'ordu', title: 'Alfa 2' })] } });
  T.drawTreeNow();
  fire(row('unit:a2'), 'click');
  await wait(0);
  assert.equal(map.panned.length, 1);
});

test('5.10: cift tik Ctrl ile ya da coklu secim kipinde secimi silmez, ekler', async () => {
  setWorld();
  T.drawTreeNow();
  store.select({ kind: 'item', id: 'b1' });
  fire(row('cmd:ordu'), 'click', { detail: 2, ctrlKey: true });
  await wait(0);
  assert.deepEqual(store.selectedItemIds().sort(), ['a1', 'a2', 'a3', 'b1', 'kol', 'ordu']);
  store.select({ kind: 'item', id: 'b1' });
  store.setMultiAdd(true);
  T.drawTreeNow();
  fire(row('cmd:ordu'), 'click', { detail: 2 });
  await wait(0);
  assert.ok(store.selectedItemIds().includes('b1') && store.selectedItemIds().length === 6);
  store.setMultiAdd(false);
});

test('5.8: coklu sec kipinde satirlarda onay kutusu; dokunma ekler ve cikarir', () => {
  setWorld();
  T.drawTreeNow();
  assert.equal(treeHost.querySelectorAll('.cmd-check').length, 0);
  store.setMultiAdd(true);
  assert.equal(treeHost.querySelectorAll('.cmd-check').length, rows().filter((n) => n.dataset.id).length);
  fire(row('unit:a2'), 'click');
  fire(row('unit:a3'), 'click');
  assert.deepEqual(store.selectedItemIds().sort(), ['a2', 'a3']);
  assert.equal(row('unit:a2').querySelector('.cmd-check').checked, true);
  fire(row('unit:a2').querySelector('.cmd-check'), 'click');
  assert.deepEqual(store.selectedItemIds(), ['a3']);
  store.setMultiAdd(false);
  assert.equal(treeHost.querySelectorAll('.cmd-check').length, 0);
});

test('5.8 klavye: oklar, Home, End, sag ve sol; Enter secer, Space ekler; oklar yalniz agacin, harf serbest', () => {
  setWorld();
  T.drawTreeNow();
  row('party:f_blue').focus();
  fire(row('party:f_blue'), 'click'); // imlec
  fire(row('party:f_blue'), 'click');
  row('party:f_blue').focus();
  assert.equal(key('ArrowDown').prevented, true);
  assert.equal(document.activeElement.dataset.key, 'cmd:ordu');
  key('End');
  assert.equal(document.activeElement.dataset.key, 'cmd:r_ordu');
  key('Home');
  assert.equal(document.activeElement.dataset.key, 'party:f_blue');
  key('ArrowDown');
  key('ArrowLeft');
  assert.equal(row('cmd:kol'), null, 'sol ok acik dali kapatir');
  assert.equal(document.activeElement.dataset.key, 'cmd:ordu', 'odak satirda kalir');
  key('ArrowRight');
  assert.ok(row('cmd:kol'), 'sag ok acar');
  key('ArrowRight');
  assert.equal(document.activeElement.dataset.key, 'cmd:kol', 'acikken ilk cocuga');
  key('ArrowLeft');
  assert.equal(document.activeElement.dataset.key, 'cmd:ordu', 'kapali satirda uste');
  key('Enter');
  assert.deepEqual(store.selection, { kind: 'item', id: 'ordu' });
  key('ArrowDown');
  key(' ');
  assert.deepEqual(store.selectedItemIds().sort(), ['kol', 'ordu']);
  key(' ');
  assert.deepEqual(store.selectedItemIds(), ['ordu'], 'Space cikarir');
  for (const k of ['m', 'h', 'f', 'v', '1']) assert.equal(key(k).prevented, false, `${k} agacta serbest (8.2b)`);
  assert.equal(key('ArrowUp', { ctrlKey: true }).prevented, false, 'Ctrl+ok haritanin');
});

test('5.8: Shift+F10 ve Menu tusu satir eylemlerini acar; eylemler yalniz masada yazar', () => {
  setWorld();
  T.drawTreeNow();
  fire(row('cmd:ordu').querySelector('.cmd-more'), 'click');
  const labels = texts(menuNode(), '.menu-label');
  for (const want of ['Odaklan', 'Hepsini seç', 'Birlik bağla…', 'Alt komutanlık koy…', 'Komutanlığa bağla…', 'Komutanlığı kaldır…']) assert.ok(labels.includes(want), want);
  assert.ok(labels.some((x) => /^Komutanlığın hepsiyle saldır \(2\)/.test(x)), 'savasabilen sayisi');
  const before2 = dom.body.querySelectorAll('.menu-pop').length;
  row('unit:a2').focus();
  fire(row('unit:a2'), 'click');
  assert.equal(key('F10', { shiftKey: true }).prevented, true);
  assert.ok(dom.body.querySelectorAll('.menu-pop').length >= before2);
  assert.ok(texts(menuNode(), '.menu-label').includes('Bağı kaldır'), 'SPEC-v28 6: Ayir yerine Bagi kaldir');
  row('cmd:kol').focus();
  fire(row('cmd:kol'), 'click');
  assert.equal(key('ContextMenu').prevented, true);
  assert.ok(texts(menuNode(), '.menu-label').includes('Üst komutanlığı seç'));
});

test('5.8 arama: katman panelinin kutusu agaci da suzer; HQ komutanliklari bulur; "eslesen yok" yazmaz', async () => {
  setWorld();
  T.drawTreeNow();
  await search('alfa 10');
  assert.deepEqual(keys(), ['party:f_blue', 'cmd:ordu', 'cmd:kol', 'unit:a1']);
  await search('HQ');
  assert.ok(row('cmd:ordu') && row('cmd:r_ordu') && row('cmd:kol'));
  assert.equal(dom.host.querySelectorAll('.layer-list .empty').length, 0, 'agacta eslesme varken "eslesen yok" yok');
  await search('olmayan bir sey');
  assert.equal(rows().length, 0);
  assert.equal(dom.host.querySelectorAll('.layer-list .empty').length, 1);
  await search('');
  assert.ok(row('cmd:ordu'));
});

test('5.8: 150 satirdan cogu "Daha fazla" ile acilir; DOMda en cok 150', () => {
  const items = [mk('hq', 0, { title: 'Ordu', command: { level: 'army' } })];
  for (let i = 0; i < 400; i++) items.push(mk(`u${i}`, 1 + i / 100, { title: `Birlik ${i}`, commandId: 'hq' }));
  setWorld({ items });
  T.drawTreeNow();
  assert.equal(rows().length, 2);
  fire(row('cmd:hq').querySelector('.cmd-caret'), 'click');
  assert.equal(rows().length, T.TREE_PAGE);
  const more = field(treeHost, 'tree.more');
  assert.match(more.textContent, /252/);
  fire(more, 'click');
  assert.equal(rows().length, 300);
});

test('5.8: masada komutanlik yokken tek satir aciklama ve "Komutanlik koy"; delegede bos ise hic cizilmez', () => {
  setWorld({ items: [mk('b1', 1)] });
  T.drawTreeNow();
  assert.equal(treeHost.hidden, false);
  assert.equal(rows().length, 0);
  assert.equal(treeHost.querySelectorAll('[data-field="tree.place"]').length, 1);
  delegateWorld(RED, { commands: [] });
  T.drawTreeNow();
  assert.equal(treeHost.hidden, true);
  assert.equal(treeHost.children.length, 0);
});

test('5.13: delegede komutanlik > birlik, kok acik, salt okunur; tik secer, cift tik vurgular, coklu secim yazilmaz', async () => {
  delegateWorld();
  T.drawTreeNow();
  assert.deepEqual(keys(), ['cmd:ordu', 'cmd:kol', 'unit:a3', 'unit:a2']);
  assert.equal(row('cmd:ordu').getAttribute('aria-level'), '1');
  assert.equal(tree().getAttribute('aria-multiselectable'), null);
  assert.equal(treeHost.querySelectorAll('[data-field="tree.place"]').length, 0);
  fire(row('unit:a2'), 'click');
  fire(row('unit:a3'), 'click', { ctrlKey: true });
  assert.deepEqual(store.selection, { kind: 'item', id: 'a3' }, 'Ctrl delegede yalniz secer');
  assert.deepEqual(store.multi, []);
  const said = seenOf('multi:announce');
  fire(row('cmd:ordu'), 'click', { detail: 2 });
  await wait(0);
  assert.deepEqual([store.selection.id, store.multi.length], ['ordu', 0]);
  assert.match(said.list.at(-1), /4 birlik vurgulandı/);
  said.off();
  fire(row('cmd:ordu').querySelector('.cmd-more'), 'click');
  assert.deepEqual(texts(menuNode(), '.menu-label'), ['Odaklan', 'Hepsini vurgula']);
  assert.ok(!treeHost.textContent.includes('Mavi'), 'taraf adi yok');
  assert.match(row('unit:a2').textContent, /~480/);
});

test('5.14: "Gozuyle bak"ta salt okunur; onizlemede masa agaci, yazan eylem yok', () => {
  setWorld();
  store.setPreview({ key: 'r1', data: { layers: store.raw.layers, items: sampleItems(), countries: {}, palette: [], factions: store.raw.factions } });
  T.drawTreeNow();
  assert.ok(row('party:f_blue'));
  assert.equal(treeHost.querySelectorAll('[data-field="tree.place"]').length, 0);
  fire(row('cmd:ordu').querySelector('.cmd-more'), 'click');
  assert.ok(!texts(menuNode(), '.menu-label').some((x) => /bağla|kaldır|saldır/i.test(x)));
  store.setPreview(null);
  store.setViewAs(BLUE.id);
  T.drawTreeNow();
  assert.equal(treeHost.hidden, M.commandModel().nodes.size === 0);
  store.setViewAs(null);
  store.setPresenting(true);
  assert.equal(treeHost.hidden, true, 'sunumda yok');
  store.setPresenting(false);
});

test('ilgisiz yamada satir dugumleri yeniden kurulmaz, odak kalir; ilgili yamada odak ayni satirda', async () => {
  setWorld();
  T.drawTreeNow();
  fire(row('cmd:ordu'), 'click');
  const before3 = row('cmd:ordu');
  before3.focus();
  store.applyPatch({ session: { savedAt: 9 } });
  store.applyPatch({ items: { upsert: [mk('b1', 22, { title: 'Bağsız' })] } });
  await wait(50);
  assert.equal(row('cmd:ordu'), before3, 'konum degisikligi agaci yeniden kurmaz');
  store.applyPatch({ items: { upsert: [mk('a2', 16, { title: 'Yeni Ad', commandId: 'ordu' })] } });
  await wait(50);
  assert.notEqual(row('cmd:ordu'), before3);
  assert.equal(document.activeElement.dataset.key, 'cmd:ordu', 'odak ayni satirin yenisinde');
  assert.equal(T.treeNeeds({ meta: true }), false);
  assert.equal(T.treeNeeds({ commands: true }), true);
});

test('5.8: taraf kartindaki satir agacin o tarafina goturur', () => {
  setWorld();
  T.drawTreeNow();
  const tab = seenOf('openLeftTab');
  fire(row('party:f_red'), 'click'); // kapat
  assert.equal(row('cmd:r_ordu'), null);
  T.showCommandTree('f_red');
  assert.deepEqual(tab.list, ['layers']);
  assert.ok(row('cmd:r_ordu'), 'dal acildi');
  assert.equal(document.activeElement.dataset.key, 'party:f_red');
  tab.off();
});

test('saf: ok tusu kurali ve aralik', () => {
  const list = [
    { key: 'party:a', kind: 'party', expandable: true, open: true, parentKey: '' },
    { key: 'cmd:x', kind: 'cmd', id: 'x', expandable: true, open: false, parentKey: 'party:a' },
    { key: 'unit:y', kind: 'unit', id: 'y', expandable: false, parentKey: 'party:a' },
  ];
  assert.deepEqual(T.treeKey(list, 'cmd:x', 'ArrowRight'), { toggle: 'cmd:x' });
  assert.deepEqual(T.treeKey(list, 'cmd:x', 'ArrowLeft'), { go: 'party:a' });
  assert.deepEqual(T.treeKey(list, 'party:a', 'ArrowLeft'), { toggle: 'party:a' });
  assert.equal(T.treeKey(list, 'unit:y', 'ArrowRight'), null);
  assert.equal(T.treeKey(list, 'unit:y', 'ArrowDown'), null);
  assert.deepEqual(T.rangeIds(list, 'unit:y', 'party:a'), ['x', 'y']);
  assert.deepEqual(T.rangeIds(list, 'yok', 'cmd:x'), []);
});

test('K1 (gecis 2): agactan secim katman listesini kaydirmaz (tik, cift tik, Ctrl, Enter, Space, onay kutusu); haritadan secim kaydirir', async () => {
  setWorld();
  T.drawTreeNow();
  LP.renderLayersNow();
  const listRow = (id) => dom.host.querySelectorAll('.item-row').find((n) => n.dataset.id === id) || null;
  // satir kayan panelin gorunen alaninin disinda (sahte DOM'da panel kutusu 0 boyutlu)
  const far = (id) => { const n = listRow(id); assert.ok(n, `listede ${id}`); n.getBoundingClientRect = () => ({ left: 0, right: 10, top: 500, bottom: 520, width: 10, height: 20 }); return n; };
  const a2 = far('a2');
  const a3 = far('a3');
  const ordu = far('ordu');
  store.select(null);
  store.select({ kind: 'item', id: 'a2' });
  assert.equal(a2.scrolledIntoView, 1, 'haritadan ya da listeden secim listeyi secili satira kaydirir (K-15 korunur)');
  store.select(null);
  const before = () => [a2, a3, ordu].map((n) => n.scrolledIntoView);
  const was = before();
  fire(row('unit:a2'), 'click');
  assert.deepEqual(store.selection, { kind: 'item', id: 'a2' });
  fire(row('cmd:ordu'), 'click');
  fire(row('cmd:ordu'), 'click', { detail: 2 });
  await wait(0);
  assert.deepEqual(store.selectedItemIds().sort(), ['a1', 'a2', 'a3', 'kol', 'ordu'], 'cift tik komutanligin hepsi');
  fire(row('unit:a3'), 'click');
  fire(row('unit:a2'), 'click', { ctrlKey: true });
  row('unit:a3').focus();
  fire(row('unit:a3'), 'click', { detail: 0 });
  key('Enter');
  key(' ');
  store.setMultiAdd(true);
  T.drawTreeNow();
  fire(row('unit:a3').querySelector('.cmd-check'), 'click');
  store.setMultiAdd(false);
  await wait(120); // kaydirma duzeltmesi karelerde de denetlenir
  assert.deepEqual(before(), was, 'agactan secim listeyi kaydirmadi');
  store.select({ kind: 'item', id: 'ordu' });
  assert.equal(ordu.scrolledIntoView, was[2] + 1, 'agactan sonra haritadan secim yine kaydirir');
});
