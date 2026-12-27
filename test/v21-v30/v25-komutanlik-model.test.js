// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v25 kol 3: komutanlik agacinin istemci modeli
// (public/js/command-model.js), bag cizgileri (commandlinks.js) ve silme sayimi (command-lost.js).
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  ROOT, ADMIN, BLUE, RED, ctx, delegateWorld, drawn, map, mk, panes, sampleItems, seenOf, setWorld, store,
} from '../yardimcilar/v25-komutanlik-ortak.js';

const M = await import('../../public/js/command-model.js');
const CL = await import('../../public/js/commandlinks.js');
const LOST = await import('../../public/js/command-lost.js');
const { filterStateFor } = await import('../../shared/visibility.js');

const shape = (g) => ({ f: g.factionId, commands: g.commands.map(function walk(n) { return { id: n.id, units: n.units, children: n.children.map(walk) }; }), loose: g.loose });

// ---------------------------------------------------------------- masa modeli

test('5.8: masada taraf > komutanlik > birlik; adlar dogal sirali, bagsizlar ayri, taraf sirasi korunur', () => {
  setWorld();
  assert.deepEqual(M.commandTree().map(shape), [
    { f: 'f_blue', commands: [{ id: 'ordu', units: ['a3', 'a2'], children: [{ id: 'kol', units: ['a1'], children: [] }] }], loose: ['b1'] },
    { f: 'f_red', commands: [{ id: 'r_ordu', units: ['r1'], children: [] }], loose: [] },
  ]);
  assert.equal(M.commandOf('a1'), 'kol');
  assert.deepEqual(M.commandChain('a1'), ['kol', 'ordu']);
  assert.deepEqual([...M.commandMembers('ordu')].sort(), ['a1', 'a2', 'a3', 'kol']);
  assert.deepEqual(M.commandUnits('ordu').sort(), ['a1', 'a2', 'a3']);
  assert.equal(M.commandOf('b1'), null);
});

test('5.15: gecersiz bag agaca girmez (baska taraf, komutanlik olmayan hedef); tarafi olmayan komutanlik en sonda', () => {
  const items = sampleItems();
  items.push(mk('x1', 1, { factionId: 'f_red', commandId: 'ordu' }), mk('x2', 2, { commandId: 'b1' }), mk('yok', 3, { command: { level: 'army' }, factionId: '' }),
    mk('silik', 4, { command: { level: 'army' }, factionId: 'f_yok' }));
  setWorld({ items });
  const tree = M.commandTree();
  assert.deepEqual(tree.map((g) => g.factionId), ['f_blue', 'f_red', null]);
  assert.ok(tree[1].loose.includes('x1') && tree[0].loose.includes('x2'));
  assert.deepEqual(tree[2].commands.map((n) => n.id).sort(), ['silik', 'yok']);
  assert.equal(M.partyLabel(''), 'Tarafı yok');
});

test('gorunum degismedikce model ayni nesne; yama sonrasi yenisi; siralama yalniz okununca', () => {
  setWorld();
  const a = M.commandModel();
  assert.equal(M.commandModel(), a);
  store.applyPatch({ items: { upsert: [mk('a2', 16, { title: 'Zulu', commandId: 'kol' })] } });
  const b = M.commandModel();
  assert.notEqual(b, a);
  assert.deepEqual(M.commandNode('kol').units, ['a1', 'a2']);
  assert.equal(M.commandNode('kol').units, M.commandNode('kol').units, 'sirali dizi bir kez kurulur');
});

// ---------------------------------------------------------------- delege, gozuyle bak, sunum

test('5.4, 5.13: delegede yalniz store.view().commands; gorunmeyen kimlik atilir; ham alan okunmaz', () => {
  delegateWorld();
  assert.deepEqual(M.commandTree().map(shape), [{ f: null, commands: [{ id: 'ordu', units: ['a3', 'a2'], children: [{ id: 'kol', units: ['a1'], children: [] }] }], loose: [] }]);
  store.applyPatch({ commands: { upsert: [{ id: 'ordu', level: 'army', parent: 'gizli_ust', units: ['a2', 'gizli', 'a3'] }, { id: 'gizli_k', level: 'army', parent: null, units: ['b1'] }] } });
  assert.deepEqual([...M.commandModel().nodes.keys()], ['ordu', 'kol'], 'gorunmeyen komutanlik yok');
  assert.equal(M.commandNode('ordu').parent, null, 'gorunmeyen uste baglanmaz');
  assert.deepEqual(M.commandNode('ordu').units, ['a3', 'a2']);
  assert.equal(M.commandOf('b1'), null);
  // delegenin kopyasinda bir sekilde ham alan kalsa da agac ondan kurulmaz
  store.applyPatch({ items: { upsert: [mk('b1', 20, { commandId: 'ordu', command: { level: 'army' } })] } });
  assert.equal(M.commandOf('b1'), null);
  assert.equal(M.commandNode('b1'), null);
});

test('5.4c: agaci bos giris ve masa disi bos liste: hicbir grup yok; sunum bos', () => {
  delegateWorld(RED, { commands: [] });
  assert.deepEqual(M.commandTree(), []);
  setWorld();
  store.setPresenting(true);
  assert.deepEqual(M.commandTree(), []);
  store.setPresenting(false);
  assert.equal(M.commandTree().length, 2);
});

test('5.14: "Gozuyle bak" masada ham agaci degil o girisin gorunumunu okur', () => {
  setWorld();
  store.setViewAs(BLUE.id);
  const view = filterStateFor(store.raw, BLUE).commands || [];
  assert.deepEqual([...M.commandModel().nodes.keys()].sort(), view.map((c) => c.id).sort());
  assert.equal(M.deskEye(), false);
  assert.equal(M.canWrite(), false);
  assert.ok(!M.commandNode('r_ordu'), 'dusman komutanligi yok');
  store.setViewAs(null);
  assert.equal(M.deskEye(), true);
});

test('5.14: kayit onizlemesinde agac o kaydin ogelerinden, salt okunur', () => {
  setWorld();
  store.setPreview({ key: 'r1', data: { layers: store.raw.layers, items: [mk('eski', 1, { title: 'Eski Ordu', command: { level: 'army' } }), mk('e1', 2, { commandId: 'eski' })], countries: {}, palette: [], factions: store.raw.factions } });
  assert.deepEqual([...M.commandModel().nodes.keys()], ['eski']);
  assert.deepEqual([M.deskEye(), M.canWrite()], [true, false]);
  store.setPreview(null);
  assert.ok(M.commandNode('ordu'));
});

// ---------------------------------------------------------------- seviye ve toplam

test('1.2, 5.12: seviye adi ve rozet; ozel metin ilk 6 karakter; nazik not yalniz esit ya da buyukte', () => {
  assert.equal(M.levelLabel({ level: 'custom', levelText: ' Cephe grubu ' }), 'Cephe grubu');
  assert.equal(M.levelLabel({ level: 'custom' }), 'Özel');
  assert.equal(M.levelLabel({ level: 'corps' }), 'Kolordu');
  assert.deepEqual([M.levelShort({ level: 'army' }), M.levelShort({ level: 'corps' }), M.levelShort({ level: 'custom', levelText: 'Cephe grubu' })], ['Ordu', 'Kol.', 'Cephe']);
  assert.equal(M.levelNote({ level: 'corps' }, { level: 'army' }), '');
  assert.match(M.levelNote({ level: 'army' }, { level: 'army' }), /Ordu/);
  assert.match(M.levelNote({ level: 'army' }, { level: 'corps' }), /küçük değil/);
  assert.equal(M.levelNote({ level: 'custom' }, { level: 'army' }), '');
  assert.equal(M.levelNote({ level: 'army' }, null), '');
});

test('5.5: masada toplam birlik, birim, deger, tur; bos komutanlik birlik sayilmaz, birlik tasiyan sayilir', () => {
  const items = sampleItems();
  items[0].forces = [{ typeId: 't_inf', count: 12 }];
  setWorld({ items });
  const t = M.commandTotals('ordu');
  assert.equal(t.units, 4, 'a1, a2, a3 ve birlik tasiyan ordu; bos kolordu sayilmaz');
  assert.equal(t.count, 1512);
  assert.ok(t.value > 0);
  assert.deepEqual(t.types.map((x) => [x.name, x.count]), [['Piyade', 1512]]);
  assert.equal(t.hidden, 0);
});

test('5.4d: delegede toplam gorulen satirlardan; tahmin "~", gorunmeyen ayri sayilir, deger yok', () => {
  delegateWorld();
  const t = M.commandTotals('ordu');
  assert.deepEqual([t.units, t.count, t.value, t.hidden, t.approx], [3, 1480, 0, 1, true]);
  assert.deepEqual(t.types, [{ name: 'Piyade', count: 1480, approx: true }]);
  assert.equal(M.commandTotals('kol').approx, false);
});

test('5.4d: delegede imha olmus birligin bos satiri "gucu gorunmuyor" sayilmaz (durum delegeye zaten gider)', () => {
  delegateWorld();
  const a3 = store.view().itemsById.get('a3');
  store.applyPatch({ items: { upsert: [{ ...a3, status: 'destroyed', updatedAt: a3.updatedAt + 1 }] } });
  const t = M.commandTotals('ordu');
  assert.deepEqual([t.units, t.hidden], [3, 0]);
});

// ---------------------------------------------------------------- arama ve silme sayimi

test('0.3, 5.8: arama ad, seviye, HQ ve karargah ile komutanlik satirini bulur; birlik HQ ile bulunmaz', () => {
  setWorld();
  assert.equal(M.searchCommands('  '), null);
  const hq = M.searchCommands('HQ');
  assert.deepEqual([...hq.hits].sort(), ['kol', 'ordu', 'r_ordu']);
  assert.deepEqual([...hq.open], ['ordu'], 'bulunan alt komutanligin ustu acilir');
  assert.deepEqual([...M.searchCommands('karargâh').hits].sort(), ['kol', 'ordu', 'r_ordu']);
  assert.deepEqual([...M.searchCommands('cephe').hits], ['r_ordu'], 'ozel seviye metni');
  const a = M.searchCommands('alfa 10');
  assert.deepEqual([...a.hits], ['a1']);
  assert.deepEqual([...a.open].sort(), ['kol', 'ordu']);
  assert.deepEqual([...M.searchCommands('bağsız').hits], ['b1']);
  assert.equal(M.searchCommands('h').hits.has('a1'), false, 'kisa sozcuk HQ sayilmaz');
});

test('5.15: silinince bagi kalkacak sayi; birlikte silinen sayilmaz; taraf silinince hepsi; kart sayilari', () => {
  const items = sampleItems();
  assert.equal(LOST.linksLost(items, ['ordu']), 3);
  assert.equal(LOST.linksLost(items, ['ordu', 'a2', 'kol']), 2, 'a3 ve kolordunun a1i');
  assert.equal(LOST.linksLost(items, ['a1', 'b1']), 0);
  assert.equal(LOST.partyLinks(items, 'f_blue'), 4);
  assert.equal(LOST.partyLinks(items, 'yok'), 0);
  assert.deepEqual(LOST.partyCommandCounts(items, 'f_blue'), { commands: 2, linked: 3 });
  assert.equal(LOST.linksLostLine(0), '');
  assert.match(LOST.linksLostLine(3), /^3 birliğin komutanlık bağı kalkacak/);
});

// ---------------------------------------------------------------- bag cizgileri

const liveLines = (cls) => drawn.lines.filter((l) => l.on_ && l.options.className === cls);
const linkCount = () => liveLines('zm-cmd-line').reduce((s, l) => s + l.at.length, 0);
const ringCount = () => liveLines('zm-cmd-ring').reduce((s, l) => s + l.at.length, 0);
// K2 (gecis 2): rozet kendi bolmesinde, isaretlerin ustunde (kalabalikta komsu ikonun altinda kaybolmaz)
const badges = () => drawn.markers.filter((m) => m.on_ && m.options.pane === 'zCommandBadge');
const badgeText = () => badges().map((m) => m.getElement().textContent).sort();

before(() => { setWorld(); CL.initCommandLinks(ctx()); CL.initCommandLinks(ctx()); });

test('5.11: kendi bolmesi z 580, tiklamaz; isaretlerin altinda', () => {
  assert.equal(panes.zCommand.style.zIndex, '580');
  assert.equal(panes.zCommand.style.pointerEvents, 'none');
  assert.equal(panes.zCommandBadge.style.zIndex, '610', 'K2: rozet bolmesi isaretlerin (600) ustu, oge adlarinin (620) alti');
  assert.equal(panes.zCommandBadge.style.pointerEvents, 'none');
  for (const l of drawn.lines) assert.deepEqual([l.options.pane, l.options.interactive, l.options.pmIgnore], ['zCommand', false, true]);
});

test('5.11: varsayilan yalniz secimin dali; birlikte ust komutanligina; tek cok parcali cizgi; halka', () => {
  setWorld();
  assert.deepEqual([linkCount(), ringCount()], [0, 0]);
  store.select({ kind: 'item', id: 'ordu' });
  assert.equal(linkCount(), 4);
  assert.equal(liveLines('zm-cmd-line').length, 1, 'tek polyline');
  assert.equal(ringCount(), 5, 'komutanlik ve dort bagli');
  store.select({ kind: 'item', id: 'a1' });
  assert.deepEqual([linkCount(), ringCount()], [1, 2]);
  store.select({ kind: 'item', id: 'b1' });
  assert.deepEqual([linkCount(), ringCount()], [0, 0]);
});

test('5.11: imza ayniyken yeniden cizilmez; ilgisiz ve meta yama is yapmaz', () => {
  setWorld();
  store.select({ kind: 'item', id: 'ordu' });
  const n = drawn.lines.length;
  const line = liveLines('zm-cmd-line')[0];
  const sets = line.sets || 0;
  store.applyPatch({ items: { upsert: [mk('b1', 21)] } });
  store.applyPatch({ session: { savedAt: 5 } });
  assert.equal(drawn.lines.length, n);
  assert.equal(line.sets || 0, sets);
  store.applyPatch({ items: { upsert: [mk('a2', 17, { commandId: 'ordu' })] } });
  assert.equal(line.sets, sets + 1, 'tasinan ucta ayni cizgi guncellenir');
  assert.equal(CL.linksTouched({ meta: true }), false);
  assert.equal(CL.linksTouched({ items: { upsert: [], remove: [] }, palette: true }), false);
  assert.equal(CL.linksTouched({ commands: true }), true);
});

test('5.11: Y hepsini acar, yalniz bu tarayicida saklar; masada taraf suzulur', () => {
  setWorld();
  const s = seenOf('commandLinks');
  assert.equal(CL.toggleLinks(), true);
  assert.equal(linkCount(), 5);
  assert.equal(ringCount(), 0, 'hepsi acikken halka yalniz secimde');
  CL.setPartyLinks('f_red', false);
  assert.equal(linkCount(), 4);
  assert.deepEqual(JSON.parse(localStorage.getItem('nomos.commandLinks')), { all: true, off: ['f_red'] });
  CL.setPartyLinks('f_red', true);
  assert.equal(CL.linkMenuRows().filter((r) => r.label).length, 3);
  assert.equal(CL.toggleLinks(), false);
  assert.equal(linkCount(), 0);
  assert.deepEqual(s.list, [true, true, true, false]);
  s.off();
});

test('5.11: gizli katmandaki (yerel goz) ogeye cizgi, halka ve rozet cizilmez', () => {
  const items = sampleItems();
  items.find((i) => i.id === 'a2').layerId = 'l2';
  setWorld({ items, layers: [{ id: 'l1', name: 'Bir', order: 0 }, { id: 'l2', name: 'Iki', order: 1 }] });
  store.select({ kind: 'item', id: 'ordu' });
  assert.deepEqual([linkCount(), ringCount()], [4, 5]);
  store.setLayerShown('l2', false);
  assert.deepEqual([linkCount(), ringCount()], [3, 4]);
  store.setLayerShown('l2', true);
});

test('5.11, 5.12: sunumda hicbir sey; delegede yalniz kendi listesi; rozet kisa seviye', () => {
  setWorld();
  assert.deepEqual(badgeText(), ['Cephe', 'Kol.', 'Ordu']);
  assert.deepEqual(badges().map((m) => m.getElement().querySelector('.zm-cmd-badge').dataset.id).sort(), ['kol', 'ordu', 'r_ordu'], 'K2: rozet sahibini tasir (cakisma cozumu)');
  store.setPresenting(true);
  assert.deepEqual([linkCount(), ringCount(), badges().length], [0, 0, 0]);
  assert.equal(CL.toggleLinks(), false, 'sunumda Y calismaz');
  store.setPresenting(false);
  delegateWorld();
  assert.deepEqual(badgeText(), ['Kol.', 'Ordu']);
  store.select({ kind: 'item', id: 'a2' });
  assert.equal(linkCount(), 1);
  delegateWorld(RED, { commands: [] });
  store.select({ kind: 'item', id: 'ordu' });
  assert.deepEqual([linkCount(), ringCount(), badges().length], [0, 0, 0], 'agaci olmayan giris hicbir bag gormez');
});

test('5.12: rozet ikonun sag altinda, kutusunun disinda; tahkimat rozetini ortmez', () => {
  const [x, y] = CL.badgeOffset({ icon: { key: 'zm:hq', size: 36 } });
  const [fx] = CL.badgeOffset({ icon: { key: 'zm:hq', size: 36 }, fort: 'trench' });
  assert.ok(x >= 18, 'ikonun sag kenarindan sonra');
  assert.ok(y < 18 && y > 0, 'adin ustunde kalir');
  assert.ok(fx > x, 'tahkimat rozetine yer birakir');
});

test('5.7: "Birlik bagla" kipinde isaretliler halkayla; kip kapaninca kalkar', () => {
  setWorld();
  store.setPick({ mode: 'attach', commandId: 'ordu', ids: ['b1'] });
  assert.equal(ringCount(), 2);
  store.setPick(null);
  assert.equal(ringCount(), 0);
});

test('11.9: 500 uclu bag cizgisi 10 ms alti', () => {
  const items = [mk('hq', 0, { command: { level: 'army' } })];
  for (let i = 0; i < 500; i++) items.push(mk(`u${i}`, 1 + (i % 90) / 10, { commandId: 'hq' }));
  setWorld({ items });
  store.select({ kind: 'item', id: 'hq' });
  const times = [];
  for (let i = 0; i < 12; i++) {
    store.applyPatch({ items: { upsert: [mk('u0', 2 + i / 10, { commandId: 'hq' })] } });
    const t0 = performance.now();
    CL.redraw();
    times.push(performance.now() - t0);
  }
  times.sort((a, b) => a - b);
  assert.ok(times[6] < 10, `medyan ${times[6].toFixed(1)} ms`);
  assert.equal(linkCount(), 500);
});

test('5.11: yazdirmada ve animasyonda bolme CSS ile gizli; stil renk anlami tasimaz', () => {
  const css = fs.readFileSync(new URL('public/css/command.css', ROOT), 'utf8');
  assert.match(css, /body\.zm-printing \.leaflet-zCommand-pane[^{]*#map\.zm-sf-fx \.leaflet-zCommand-pane \{ display: none !important; \}/);
  assert.match(css, /body\.zm-printing \.leaflet-zCommandBadge-pane[^{]*#map\.zm-sf-fx \.leaflet-zCommandBadge-pane \{ display: none !important; \}/);
  assert.match(css, /\.leaflet-zCommandBadge-pane \* \{ pointer-events: none !important; \}/);
  assert.ok(!/var\(--(danger|warn|ok|accent-danger)/.test(css));
  assert.equal(ADMIN.role, 'admin');
  assert.ok(map.getPane('zCommand'));
});

test('5.15: taraf silme onayi kalkacak bag sayisini yazar; SPEC-v36 6.6 silme yalniz Taraflar sekmesinde (party-delete)', () => {
  const src = fs.readFileSync(new URL('public/js/panels/war.js', ROOT), 'utf8');
  assert.ok(!src.includes('removeFaction') && !src.includes("'faction:delete'"), 'Savas sekmesinde ikinci silme yolu yok');
  const del = fs.readFileSync(new URL('public/js/panels/party-delete.js', ROOT), 'utf8');
  assert.match(del, /linksLostLine\(/);
});
