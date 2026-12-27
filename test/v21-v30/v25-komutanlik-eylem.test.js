// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v25 5.3, 5.6, 5.7, 5.9, 5.10, 8.4 (H): komutanlik
// eylemleri (public/js/command-actions.js). Secim, H, "Birlik bagla" ve "Komutanlik koy" kipleri, sag tik satirlari, birlik dugmeleri.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { fire } from '../yardimcilar/v18-panel-sahte-dom.js';
import {
  ADMIN, BLUE, at, ctx, delegateWorld, dom, field, map, mapWrap, mk, modalBox, modalRoot, net, sampleItems, seenOf, setWorld, store, texts, wait,
} from '../yardimcilar/v25-komutanlik-ortak.js';

const CA = await import('../../public/js/command-actions.js');
const CD = await import('../../public/js/command-dialog.js');
const P = await import('../../public/js/pick.js');
const MS = await import('../../public/js/multisel.js');
const UA = await import('../../public/js/unit-actions.js');
const CM = await import('../../public/js/contextmenu.js');
const R = await import('../../public/js/render.js');
const DR = await import('../../public/js/draw.js');
const { unitStamp } = await import('../../shared/units-split.js');

const sel = () => store.selectedItemIds().sort();
const toast = () => dom.toasts.textContent;
const bar = () => mapWrap.querySelector('.zm-pickbar');
const labels = (rows) => rows.filter(Boolean).map((r) => r.label || `#${r.head}`);
const stampOf = (id) => { const it = store.rawItem(id); return unitStamp(it, (store.raw.layers || []).find((l) => l.id === it.layerId) || null); };
const click = (id, more = {}) => store.emit('pick:item', { id, latlng: { lat: 10, lng: 10 }, shiftKey: false, ...more });

before(() => {
  setWorld();
  const c = ctx();
  R.initRender(c);
  P.initPick(c);
  DR.initDraw(c);
  MS.initMultiSel(c);
  CM.initContextMenu({ ...c, map: { ...map, getContainer: () => ({ addEventListener() {}, parentElement: null }) } });
  CA.initCommandActions(c);
  CA.initCommandActions(c);
});

// ---------------------------------------------------------------- 5.9, 5.10

test('5.9: hepsini sec alt komutanliklar ve kendisi dahil; add ekler, up bir ust; duyurulur', () => {
  setWorld();
  const said = seenOf('multi:announce');
  assert.equal(CA.selectCommandUnits('ordu'), true);
  assert.deepEqual(sel(), ['a1', 'a2', 'a3', 'kol', 'ordu']);
  assert.equal(said.list.at(-1), '5 birlik seçildi');
  store.select({ kind: 'item', id: 'b1' });
  CA.selectCommandUnits('kol', { add: true });
  assert.deepEqual(sel(), ['a1', 'b1', 'kol']);
  CA.selectCommandUnits('kol', { up: true });
  assert.deepEqual(sel(), ['a1', 'a2', 'a3', 'kol', 'ordu']);
  assert.equal(CA.selectCommandUnits('a1'), false, 'birlik komutanlik degil');
  assert.equal(CA.selectCommandUnits('yok'), false);
  said.off();
});

test('5.9: kilitli katmandakiler ve 500 siniri bildirilir; bos komutanlik tekli secim olur', () => {
  const items = sampleItems();
  items.find((i) => i.id === 'a2').layerId = 'l_kil';
  setWorld({ items });
  CA.selectCommandUnits('ordu');
  assert.deepEqual(sel(), ['a1', 'a3', 'kol', 'ordu']);
  assert.match(toast(), /4 birlik seçildi; 1 kilitli katmanda, 0 sınır dışında/);
  const many = [mk('hq', 0, { command: { level: 'army' } })];
  for (let i = 0; i < 520; i++) many.push(mk(`u${i}`, i / 100, { commandId: 'hq' }));
  setWorld({ items: many });
  CA.selectCommandUnits('hq');
  assert.equal(store.selectedItemIds().length, 500);
  assert.match(toast(), /500 birlik seçildi; 0 kilitli katmanda, 21 sınır dışında/);
  setWorld({ items: [mk('hq', 0, { command: { level: 'army' } })] });
  CA.selectCommandUnits('hq');
  assert.deepEqual(store.selection, { kind: 'item', id: 'hq' });
});

test('5.10: command:activate olayi; add Shift ve coklu kipte ekler; delegede vurgular, store.multi yazilmaz', () => {
  setWorld();
  store.select({ kind: 'item', id: 'b1' });
  store.emit('command:activate', { id: 'kol', add: true });
  assert.deepEqual(sel(), ['a1', 'b1', 'kol']);
  store.emit('command:activate', { id: 'kol', add: false });
  assert.deepEqual(sel(), ['a1', 'kol']);
  delegateWorld();
  store.emit('command:activate', { id: 'ordu', add: true });
  assert.deepEqual(store.selection, { kind: 'item', id: 'ordu' });
  assert.deepEqual(store.multi, []);
});

// ---------------------------------------------------------------- 8.4 H

test('8.4 H: birlikte komutanligi, basildikca bir ust, kokte "En ust komutanlik"; karisik secimde hepsininki', async () => {
  setWorld();
  store.select({ kind: 'item', id: 'a1' });
  assert.equal(CA.selectCommandOfSelection(), true);
  assert.deepEqual(sel(), ['a1', 'kol']);
  await wait(30); // sure siniri yok
  CA.selectCommandOfSelection();
  assert.deepEqual(sel(), ['a1', 'a2', 'a3', 'kol', 'ordu']);
  assert.equal(CA.selectCommandOfSelection(), true);
  assert.match(toast(), /En üst komutanlık/);
  assert.deepEqual(sel(), ['a1', 'a2', 'a3', 'kol', 'ordu'], 'kokte secim degismez');
  // secim degistiyse bastan
  store.select({ kind: 'item', id: 'a2' });
  CA.selectCommandOfSelection();
  assert.deepEqual(sel(), ['a1', 'a2', 'a3', 'kol', 'ordu']);
  store.selectMany(['a1', 'r1']);
  CA.selectCommandOfSelection();
  assert.deepEqual(sel(), ['a1', 'kol', 'r1', 'r_ordu']);
  CA.selectCommandOfSelection();
  assert.deepEqual(sel(), ['a1', 'a2', 'a3', 'kol', 'ordu', 'r1', 'r_ordu'], 'ustu olmayan yerinde kalir');
});

test('8.4 H: secili komutanlikta kendi butunu; bagsizda ve bos secimde kisa neden, false', () => {
  setWorld();
  store.select({ kind: 'item', id: 'kol' });
  CA.selectCommandOfSelection();
  assert.deepEqual(sel(), ['a1', 'kol']);
  store.select({ kind: 'item', id: 'b1' });
  assert.equal(CA.selectCommandOfSelection(), false);
  assert.match(toast(), /komutanlığa bağlı değil/);
  store.select(null);
  assert.equal(CA.selectCommandOfSelection(), false);
});

test('5.13 H delegede: secim komutanliga gecer, yeniden basinca ust; coklu secim yok', () => {
  delegateWorld();
  store.select({ kind: 'item', id: 'a1' });
  CA.selectCommandOfSelection();
  assert.deepEqual([store.selection.id, store.multi.length], ['kol', 0]);
  CA.selectCommandOfSelection();
  assert.equal(store.selection.id, 'ordu');
  CA.selectCommandOfSelection();
  assert.equal(store.selection.id, 'ordu');
  assert.match(toast(), /En üst komutanlık/);
});

test('5.14: "Gozuyle bak" ve onizlemede H coklu secim yapmaz; sunumda hicbir sey', () => {
  setWorld();
  store.setPreview({ key: 'r', data: { layers: store.raw.layers, items: sampleItems(), countries: {}, palette: [], factions: store.raw.factions } });
  store.select({ kind: 'item', id: 'a1' });
  CA.selectCommandOfSelection();
  assert.deepEqual([store.selection.id, store.multi.length], ['kol', 0]);
  store.setPreview(null);
  store.setPresenting(true);
  assert.equal(CA.selectCommandOfSelection(), false);
  assert.equal(CA.selectCommandUnits('ordu'), false);
  store.setPresenting(false);
});

// ---------------------------------------------------------------- 5.7 Birlik bagla kipi

test('5.7: kip birikir; ikinci tik cikarir; kutu ekler, gecersizi sayar; yanlis tikta acik kalir ve nedeni yazar', () => {
  setWorld();
  assert.equal(CA.startAttach('kol'), true);
  assert.deepEqual([store.pick.mode, store.pick.commandId], ['attach', 'kol']);
  click('b1');
  click('a2');
  assert.deepEqual(store.pick.ids, ['b1', 'a2']);
  assert.match(bar().textContent, /1\. Kolordu: 2 birlik işaretli/);
  assert.match(bar().textContent, /1 birlik başka komutanlıktan alınacak/);
  click('b1');
  assert.deepEqual(store.pick.ids, ['a2']);
  click('r1');
  assert.match(bar().textContent, /Bu öğe başka tarafın/);
  assert.deepEqual(store.pick.ids, ['a2'], 'kip acik, isaret degismedi');
  click('ordu');
  assert.match(bar().textContent, /kendi altındaki/, 'dongu');
  click('a1');
  assert.match(bar().textContent, /zaten bu komutanlığa bağlı/);
  click('kol');
  assert.match(bar().textContent, /komutanlığın kendisi/);
  assert.equal(P.pickBox(['b1', 'a3', 'r1', 'a2']), true);
  assert.deepEqual(store.pick.ids, ['a2', 'b1', 'a3']);
  assert.match(bar().textContent, /1 öğe bağlanamaz/);
  store.setPick(null);
});

test('5.7: Enter tek command:assign gonderir, kip kapanir; bos Enter gondermez; hata cubukta, kip acik', async () => {
  setWorld();
  CA.startAttach('kol');
  P.pickConfirm();
  assert.equal(net.sent.length, 0);
  assert.match(bar().textContent, /en az bir birlik/);
  click('b1');
  click('a3');
  net.answer = () => ({ error: 'Birlik bu arada değişti', errorEn: 'The unit changed' });
  P.pickConfirm();
  await wait(10);
  assert.equal(store.pick.mode, 'attach');
  assert.match(bar().textContent, /arada değişti/);
  net.answer = () => ({ changed: 2, revealed: 0 });
  P.pickConfirm();
  await wait(10);
  assert.deepEqual(net.sent.map((x) => [x.kind, x.ids, x.commandId]), [['command:assign', ['b1', 'a3'], 'kol'], ['command:assign', ['b1', 'a3'], 'kol']]);
  assert.equal(store.pick, null);
  assert.match(toast(), /2 birlik bağlandı: 1\. Kolordu\. Ctrl\+Z geri alır/);
});

test('7.4: adaylar yalniz ayni tarafin bagli olmayan isaretleri; Enter vurgulanan adayi isaretler, isaretliyse baglar', async () => {
  setWorld();
  CA.startAttach('kol');
  const spec = store.pick;
  assert.deepEqual(CA.attachMode.candidates(spec).sort(), ['a2', 'a3', 'b1'], 'bagli, ust zincir, kendisi ve dusman aday degil');
  CA.attachMode.onEnter(store.pick, 'b1');
  assert.deepEqual(store.pick.ids, ['b1'], 'isaretli olmayan aday isaretlenir');
  CA.attachMode.onEnter(store.pick, 'r1');
  assert.deepEqual(store.pick.ids, ['b1']);
  CA.attachMode.onEnter(store.pick, 'b1');
  await wait(10);
  assert.deepEqual(net.sent.map((x) => x.ids), [['b1']], 'isaretli adayda Enter baglar');
  store.setPick(null);
  for (const [cmd, me] of [['ordu', BLUE]]) { delegateWorld(me); assert.equal(CA.startAttach(cmd), false, 'delege acamaz'); }
  setWorld();
  assert.equal(CA.startAttach('a1'), false, 'komutanlik degil');
  setWorld({ items: [...sampleItems(), mk('bos', 1, { command: { level: 'army' }, factionId: '' })] });
  assert.equal(CA.startAttach('bos'), false);
  assert.match(toast(), /önce tarafını seçin/);
});

// ---------------------------------------------------------------- 5.6 Komutanlik koy kipi

async function openPlace(opts = {}) {
  const p = CA.startPlaceCommand(opts);
  await wait(40);
  return p;
}

test('5.6: pencere taraf, seviye, ad, ust; yer kipi; Shift+tik surer, ad sayisi ilerler; 5 komutanlik 1 pencere 5 tik', async () => {
  setWorld({ items: [] });
  const done = openPlace({ factionId: 'f_red' });
  await wait(50);
  const box = modalBox();
  assert.equal(field(box, 'cmd.party').value, 'f_red', 'karttan gelen taraf dolu');
  assert.equal(field(box, 'cmd.level').value, 'army', 'son kullanilan yoksa Ordu');
  field(box, 'cmd.name').value = 'Doğu Komutanlığı';
  fire(field(box, 'cmd.name'), 'input');
  fire(box.querySelector('.modal-foot .btn.primary'), 'click');
  await done;
  assert.equal(store.pick.mode, 'place');
  assert.match(bar().textContent, /Doğu Komutanlığı/);
  let n = 0;
  net.answer = (kind) => (kind === 'command:create' ? { id: `yeni${++n}`, linked: 0, revealed: 0 } : {});
  const said = seenOf('multi:announce');
  for (let i = 0; i < 4; i++) store.emit('pick:map', { latlng: { lat: 5, lng: 10 + i }, shiftKey: true });
  assert.equal(store.pick.mode, 'place', 'Shift kipi surdurur');
  store.emit('pick:map', { latlng: { lat: 5, lng: 20 }, shiftKey: false });
  assert.equal(store.pick, null, 'son tik kapatir');
  await wait(30);
  const sent = net.sent.filter((x) => x.kind === 'command:create');
  assert.equal(sent.length, 5);
  assert.deepEqual(sent.map((x) => x.item.geometry.coordinates), [[10, 5], [11, 5], [12, 5], [13, 5], [20, 5]]);
  assert.equal(sent[0].title, 'Doğu Komutanlığı');
  assert.equal(new Set(sent.map((x) => x.reqId)).size, 5, 'her koymanin kendi istek kimligi');
  assert.deepEqual(said.list.filter((t) => /kondu$/.test(t)).length, 4, 'art arda koymada her biri duyurulur');
  said.off();
  assert.ok(sent.every((x) => /^[\w-]{8,64}$/.test(x.reqId) && x.item.type === 'marker' && x.item.factionId === 'f_red' && x.item.layerId === 'l1' && x.level === 'army'));
  assert.ok(sent.every((x) => x.item.icon.key === 'zm:hq' && x.item.icon.color === '#7c2d12'), 'zm:hq tarafin renginde');
});

test('5.6: Enter haritanin ortasina koyar; "Art arda koy" kutusu; yanit gelmezse ayni reqId bir kez daha', async () => {
  setWorld({ items: [] });
  const done = openPlace({ factionId: 'f_blue' });
  await wait(50);
  field(modalBox(), 'cmd.name').value = 'Ada';
  fire(modalBox().querySelector('.modal-foot .btn.primary'), 'click');
  await done;
  const keep = field(bar(), 'place.keep');
  keep.checked = true;
  fire(keep, 'change');
  assert.equal(store.pick.spec.keep, true);
  net.answer = () => ({ id: 'x' });
  assert.equal(P.pickConfirm(), true);
  await wait(15);
  assert.deepEqual(net.sent.at(-1).item.geometry.coordinates, [20, 10], 'harita ortasi');
  assert.equal(store.pick.mode, 'place');
  store.setPick(null);
  // yanit kaybi
  const tries = [];
  const value = { factionId: 'f_blue', level: 'army', levelText: '', title: 'T', parentId: '', icon: { key: 'zm:hq' }, see: 'party' };
  const id = await CD.placeCommandAt(value, { lat: 1, lng: 2 }, 'T', { send: async (kind, payload) => {
    tries.push(payload.reqId);
    if (tries.length === 1) throw Object.assign(new Error('x'), { code: 'timeout' });
    return { id: 'tek', replay: true };
  } });
  assert.equal(id, 'tek');
  assert.deepEqual([tries.length, new Set(tries).size], [2, 1]);
  await assert.rejects(CD.placeCommandAt(value, { lat: 1, lng: 2 }, 'T', { send: async () => { throw new Error('ret'); } }), /ret/);
});

test('5.1: commandSender yuk degismedikce ayni reqId; degisirse ve ret sonrasi yenisi', async () => {
  const seen = [];
  let fail = { code: 'timeout' };
  const send = CD.commandSender(async (kind, p) => { seen.push(p.reqId); if (fail) throw Object.assign(new Error('x'), fail); return { id: 'a' }; });
  await assert.rejects(send({ a: 1 }));
  await assert.rejects(send({ a: 1 }));
  assert.equal(seen[0], seen[1], 'sonuc bilinmiyor: ayni istek');
  await assert.rejects(send({ a: 2 }));
  assert.notEqual(seen[2], seen[1], 'icerik degisti');
  fail = { code: 'ret' };
  await assert.rejects(send({ a: 2 }));
  await assert.rejects(send({ a: 2 }));
  assert.notEqual(seen[4], seen[3], 'sunucu reddetti: yeni istek');
  fail = null;
  await send({ a: 2 });
  await send({ a: 2 });
  assert.notEqual(seen[6], seen[5]);
});

test('0.6: delege, "Gozuyle bak", onizleme hicbir pencere ya da kip acamaz', async () => {
  delegateWorld();
  for (const fn of [() => CA.openCommandDialog({ itemId: 'a1' }), () => CA.openAttachMenu(['a1']), () => CA.startPlaceCommand({}), () => CA.attachTo(['a1'], 'ordu'), () => CA.detach(['a1']),
    () => CA.openDissolveDialog('ordu'), () => CA.openRevealDialog(['a1'], 'ordu')]) assert.equal(await fn(), false);
  setWorld();
  store.setViewAs(BLUE.id);
  assert.equal(await CA.openAttachMenu(['a1']), false);
  assert.equal(CA.startAttach('ordu'), false);
  store.setViewAs(null);
  assert.equal(modalRoot.children.length, 0);
  assert.equal(net.sent.length, 0);
});

// ---------------------------------------------------------------- sag tik, dugmeler

test('5.6, 5.7: sag tik satirlari; komutanlikta secimi bagla; secimin icinde butun secim; harita satiri', () => {
  setWorld();
  const rows = (id) => CM.itemRows(id, { lat: 1, lng: 1 });
  const plain = labels(rows('b1'));
  assert.ok(plain.includes('Komutanlığa bağla…') && plain.includes('Bu ikonu komutanlık yap…'));
  assert.ok(!plain.includes('Komutanlığı kaldır…'));
  store.selectMany(['b1', 'a2']);
  const onCmd = labels(rows('kol'));
  assert.ok(onCmd.includes('Seçili 2 birliği buna bağla'));
  assert.ok(onCmd.includes('Komutanlığın bütün birliklerini seç') && onCmd.includes('Birlik bağla…') && onCmd.includes('Komutanlığı kaldır…'));
  const inSel = labels(rows('b1'));
  assert.ok(inSel.includes('Bu birliklerden komutanlık kur…') && inSel.includes('Komutanlığa bağla…'));
  assert.ok(!inSel.includes('Bu ikonu komutanlık yap…'));
  assert.deepEqual(sel(), ['a2', 'b1'], 'menu secimi degistirmez');
  store.select(null);
  assert.ok(!labels(rows('kol')).some((x) => /buna bağla/.test(x)), 'secim yokken yok');
  setWorld({ items: [mk('n1', 1, { factionId: '' })] });
  const none = rows("n1").find((r) => r && /önce taraf/.test(r.label || ""));
  assert.equal(none.disabled, true);
  const m = CM.mapRows({ lat: 3, lng: 4 });
  assert.ok(labels(m).includes('Buraya komutanlık koy…'));
  delegateWorld();
  assert.ok(!labels(CM.itemRows('a1', { lat: 1, lng: 1 })).some((x) => /komutanlı/i.test(x)), 'delegede satir yok');
});

test('5.7: kapali birlik yokken secim dogrudan baglanir; kural disi secim gonderilmez', async () => {
  setWorld();
  net.answer = () => ({ changed: 1, revealed: 0, skipped: [] });
  assert.equal(await CA.attachTo(['b1'], 'ordu'), true);
  assert.deepEqual(net.sent.map((x) => [x.kind, x.ids, x.commandId, x.reveal]), [['command:assign', ['b1'], 'ordu', undefined]]);
  assert.equal(await CA.attachTo(['r1'], 'ordu'), false);
  assert.match(toast(), /aynı tarafın birlikleri/);
  assert.equal(net.sent.length, 1);
  assert.equal(await CA.detach(['a1']), true);
  assert.equal(net.sent[1].commandId, null);
});

test('7.2, 7.3: birlik dugmeleri; bagla tekli ve coklu, kur yalniz coklu; delegede yok', () => {
  setWorld();
  const nodes = (q) => UA.unitActionNodes(q).map((n) => n.textContent);
  const items = store.raw.items.filter((i) => ['a1', 'b1'].includes(i.id));
  assert.ok(nodes({ ids: ['a1'], items: items.slice(0, 1), place: 'single' }).some((x) => /^Komutanlığa bağlaK$/.test(x)));
  assert.ok(!nodes({ ids: ['a1'], items, place: 'single' }).some((x) => /Komutanlık kur/.test(x)));
  assert.ok(nodes({ ids: ['a1', 'b1'], items, place: 'multi' }).some((x) => /^Komutanlık kurShift\+K$/.test(x)));
  setWorld({ items: [mk('n1', 1, { factionId: '' })] });
  assert.ok(!nodes({ ids: ['n1'], items: [], place: 'single' }).some((x) => /Komutanlığa bağla/.test(x)), 'tarafsiz ikonda yok');
  delegateWorld();
  assert.ok(!nodes({ ids: ['a1'], items: [], place: 'single' }).some((x) => /Komutanlı/.test(x)));
});

// ---------------------------------------------------------------- pencereler (sunucu kuralindan bagimsiz kisim)

test('5.7 pencere: aranir liste taraf ici, kural disi satir kapali ve nedeni yazar, "Bagi kaldir", tek islem', async () => {
  setWorld();
  const done = CA.openAttachMenu(['a2', 'r1']);
  await wait(40);
  let box = modalBox();
  assert.ok(field(box, 'attach.party'), 'karisik tarafta taraf sorulur');
  const party = field(box, 'attach.party');
  party.value = 'f_blue';
  fire(party, 'change');
  assert.deepEqual(texts(box, '.cmd-attach-name'), ['Bağı kaldır', '1. Ordu', '1. Kolordu']);
  assert.match(box.textContent, /1 öğe başka tarafın ya da tarafı yok/);
  assert.equal(field(box, 'attach.go').disabled, true, 'secim yapilmadan kapali');
  const q = field(box, 'attach.q');
  q.value = 'hq';
  fire(q, 'input');
  assert.deepEqual(texts(box, '.cmd-attach-name'), ['1. Ordu', '1. Kolordu'], 'HQ komutanlik satirlarini bulur');
  const kol = field(box, 'attach.to.kol');
  kol.checked = true;
  fire(kol, 'change');
  assert.match(box.textContent, /1 birlik başka komutanlıktan alınacak/);
  net.answer = () => ({ changed: 1, revealed: 0 });
  fire(field(box, 'attach.go'), 'click');
  assert.equal(await done, true);
  assert.deepEqual(net.sent.map((x) => [x.kind, x.ids, x.commandId]), [['command:assign', ['a2'], 'kol']]);
  // dongu ve kendisi kapali
  const d2 = CA.openAttachMenu(['ordu']);
  await wait(40);
  box = modalBox();
  assert.equal(field(box, 'attach.to.kol').disabled, true);
  assert.equal(field(box, 'attach.to.ordu').disabled, true);
  assert.match(box.textContent, /kendi altındaki/);
  fire(field(box, 'attach.no'), 'click');
  assert.equal(await d2, false);
  // bagi kaldir
  const d3 = CA.openAttachMenu(['a1']);
  await wait(40);
  const none = field(modalBox(), 'attach.to.none');
  none.checked = true;
  fire(none, 'change');
  fire(field(modalBox(), 'attach.go'), 'click');
  assert.equal(await d3, true);
  assert.equal(net.sent.at(-1).commandId, null);
});

test('5.15 silme: baglisi olan komutanlikta secenekli pencere (command:dissolve removeItem); baglisizda olagan onay', async () => {
  const items = sampleItems();
  items[1].forces = [{ typeId: 't_inf', count: 40 }];
  setWorld({ items });
  assert.equal(CD.deletePrompt(store.rawItem('a1')), null);
  const done = CD.deletePrompt(store.rawItem('kol'));
  await wait(40);
  const box = modalBox();
  assert.match(box.textContent, /1 birliğin bağı kalkacak/);
  assert.match(box.textContent, /Üst komutanlığa bağla: 1\. Ordu/);
  assert.match(box.textContent, /40 birim/, 'silinecek birim sayisi');
  assert.match(box.textContent, /Ctrl\+Z geri alır/);
  assert.equal(document.activeElement.dataset.field, 'dissolve.no', 'ilk odak Vazgec');
  fire(field(box, 'dissolve.go'), 'click');
  assert.equal(await done, true);
  assert.deepEqual(net.sent, [{ kind: 'command:dissolve', id: 'kol', children: 'parent', removeItem: true, expect: [{ id: 'kol', key: stampOf('kol') }] }]);
  // kaldirma: ikon kalir; kok komutanlikta ust secenegi yok
  const d2 = CA.openDissolveDialog('ordu');
  await wait(40);
  assert.equal(field(modalBox(), 'dissolve.parent'), null);
  fire(field(modalBox(), 'dissolve.go'), 'click');
  await d2;
  assert.deepEqual(net.sent[1], { kind: 'command:dissolve', id: 'ordu', children: 'free' });
  delegateWorld();
  assert.equal(CD.deletePrompt({ id: 'ordu' }), null, 'delegede olagan yol');
  assert.ok(typeof R.registerDeletePrompt === 'function');
});

test('gecis 3: silme penceresi acikken komutanliga birlik eklenirse silme onaysiz gitmez; pencere yeni sayiyi gosterir', async () => {
  setWorld();
  const seen = stampOf('kol');
  const done = CA.openDissolveDialog('kol', { removeItem: true });
  await wait(40);
  const warn = () => modalBox().querySelector('.cmd-warn');
  assert.equal(warn().hidden, true, 'acilista birimsiz: uyari yok');
  // Masa 2 bu arada 10.000'lik birligi bu komutanliga birlestirdi
  store.setState({ ...store.raw, items: store.raw.items.map((it) => (it.id === 'kol' ? { ...it, forces: [{ typeId: 't_inf', count: 10000 }] } : it)) });
  net.answer = () => ({ error: 'Komutanlık bu arada değişti; silinecek birim sayısına yeniden bakıp onaylayın', errorEn: 'The command changed in the meantime' });
  fire(field(modalBox(), 'dissolve.go'), 'click');
  await wait(20);
  assert.deepEqual(net.sent.at(-1).expect, [{ id: 'kol', key: seen }], 'pencerenin gordugu damga gider');
  const box = modalBox();
  assert.ok(box, 'pencere acik kalir');
  assert.match(box.textContent, /Komutanlık bu arada değişti/);
  assert.equal(warn().hidden, false, 'yeni sayi okunur');
  assert.match(warn().textContent, /Bu komutanlığın kendi birlikleri de silinir: 10.000 birim/);
  net.answer = null;
  fire(field(box, 'dissolve.go'), 'click');
  assert.equal(await done, true);
  assert.deepEqual(net.sent.at(-1).expect, [{ id: 'kol', key: stampOf('kol') }], 'ikinci onay guncel damgayla');
  // kutu isaretli degilken (kaldirma) damga gitmez
  setWorld();
  const d2 = CA.openDissolveDialog('kol');
  await wait(40);
  fire(field(modalBox(), 'dissolve.go'), 'click');
  await d2;
  assert.equal('expect' in net.sent.at(-1), false);
});

test('5.15 taraf degistirme: komutanlikta birlikte ya da yalniz; birlikte setFaction expect; bagsizda null', async () => {
  setWorld();
  assert.equal(await CA.changeFactionDialog('b1', 'f_red'), null, 'bagi olmayan birlikte sorulmaz');
  assert.equal(await CA.changeFactionDialog('a1', 'f_blue'), null, 'ayni taraf');
  const d = CA.changeFactionDialog('kol', 'f_red');
  await wait(40);
  const box = modalBox();
  assert.match(box.textContent, /Bağlı birliklerle birlikte değiştir \(1\)/);
  assert.match(box.textContent, /Yalnız komutanlık; 1 birliğin bağı kalkar/);
  assert.match(box.textContent, /Üst komutanlık bağı kalkar: 1\. Ordu/);
  net.answer = () => ({ changed: 2 });
  fire(field(box, 'chparty.go'), 'click');
  assert.equal(await d, true);
  assert.deepEqual([net.sent[0].kind, net.sent[0].id, net.sent[0].factionId, net.sent[0].expect.map((x) => x.id)], ['command:setFaction', 'kol', 'f_red', ['kol', 'a1']]);
  const d2 = CA.changeFactionDialog('ordu', 'f_red');
  await wait(40);
  const one = field(modalBox(), 'chparty.one');
  one.checked = true;
  fire(one, 'change');
  fire(field(modalBox(), 'chparty.go'), 'click');
  assert.equal(await d2, null, 'cagiran bugunku yoluyla surer');
  const d3 = CA.changeFactionDialog('ordu', '');
  await wait(40);
  assert.equal(field(modalBox(), 'chparty.all').disabled, true, 'tarafsiza birlikte gecilmez');
  fire(field(modalBox(), 'chparty.no'), 'click');
  assert.equal(await d3, false);
  const d4 = CA.changeFactionDialog('a1', 'f_red');
  await wait(40);
  assert.match(modalBox().textContent, /1 birliğin bağı kalkar: 1\. Kolordu/);
  fire(field(modalBox(), 'chparty.go'), 'click');
  assert.equal(await d4, null);
});

test('5.6 kurma yardimcilari: ortak ust, orta nokta, baska komutanliktan alinan, tarafsizlar dusulur', () => {
  setWorld();
  assert.equal(CD.commonParent(['a1', 'a2']), 'ordu');
  assert.equal(CD.commonParent(['a1']), 'kol');
  assert.equal(CD.commonParent(['a1', 'b1']), '');
  assert.equal(CD.takenFromOthers(['a1', 'a2', 'b1'], 'ordu'), 1);
  assert.deepEqual(CD.linkable(['a1', 'r1', 'a2', 'yok']), { ids: ['a1', 'r1', 'a2'], dropped: 1, factionId: 'f_blue', parties: ['f_blue', 'f_red'] });
  const p = CD.memberPoint(['a1', 'a2'], map);
  assert.ok(Math.abs(p.lng - 15) < 1e-9 && p.lat > 10, 'uye ikonunun ustune dusmez');
  assert.deepEqual(CD.memberPoint(['a1', 'a2'], null), { lat: 10, lng: 15 });
  assert.equal(CD.memberPoint([], null), null);
  assert.equal(ADMIN.role === 'admin' && at(1).type, 'Point');
});

test('gecis 2: "Komutanliga bagla" secimdeki komutanligi hedef olarak sunmaz (kapali, nedeniyle); sunucunun sessiz skipped dusurmesine gidilmez', async () => {
  setWorld();
  const d = CA.openAttachMenu(['kol', 'b1']);
  await wait(40);
  const box = modalBox();
  assert.equal(field(box, 'attach.to.kol').disabled, true, 'secimdeki komutanlik');
  assert.match(box.textContent, /Seçimin içinde/);
  assert.equal(field(box, 'attach.to.ordu').disabled, false);
  fire(field(box, 'attach.no'), 'click');
  assert.equal(await d, false);
});
