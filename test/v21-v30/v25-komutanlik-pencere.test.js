// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v25 5.3, 5.5, 5.6, 5.7, 5.13, 5.14, 5.15: komutanlik
// pencereleri ve Ozellikler bolumu GERCEK sunucu kurallariyla (server/ops.js applyOp); sahte olan yalniz soket ve sayfadir. Delege
// gorunumleri filterStateFor ile kurulur.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { fire, FakeEl } from '../yardimcilar/v18-panel-sahte-dom.js';
import { ctx, dom, field, modalBox, modalRoot, net, store, texts, wait } from '../yardimcilar/v25-komutanlik-ortak.js';

const CA = await import('../../public/js/command-actions.js');
const CD = await import('../../public/js/command-dialog.js');
const M = await import('../../public/js/command-model.js');
const PK = await import('../../public/js/pick.js');
const CP = await import('../../public/js/panels/command-panel.js');
const PL = await import('../../public/js/panels/party-place.js');
const PV = await import('../../public/js/panels/party-visibility.js');
const PD = await import('../../public/js/panels/party-delete.js');
const { applyOp, newSessionData, makeProfile } = await import('../../server/ops.js');
const { buildFullState } = await import('../../server/realtime.js');
const { filterStateFor, canSeeEntity } = await import('../../shared/visibility.js');
const P = await import('../../shared/party.js');

PK.initPick(ctx());
CA.initCommandActions(ctx());

const HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
let S = null;
let masa = null;
let L = ''; // gizli katman
let seq = 0;
const act = (kind, payload = {}) => applyOp(S, masa, { kind, ...payload }, { passHash: HASH }).data;
const sync = () => { const st = buildFullState(S); store.setState({ ...filterStateFor(st, masa), profiles: st.profiles }); };
const viewOf = (p) => filterStateFor(buildFullState(S), S.profiles.find((x) => x.id === p.id));
const sees = (p, id) => viewOf(p).items.some((i) => i.id === id);
const raw = (id) => S.items.find((i) => i.id === id);
const layerOf = (it) => S.layers.find((l) => l.id === it.layerId);
const party = (name, o = {}) => act('party:create', {
  name, color: '#2563eb', account: { username: `u${(seq += 1)}${name.toLowerCase().replace(/[^a-z]/g, '')}`, password: 'Cok-Gizli-9173' }, faction: {}, ...o,
});
const unit = (title, factionId, more = {}) => {
  const it = act('item:create', { item: { type: 'marker', layerId: L, title, icon: { key: 'zm:infantry' }, factionId, geometry: { type: 'Point', coordinates: [seq += 1, 10] }, ...more } }).item;
  return it.id;
};
const forces = (n, typeId = S.unitTypes[0].id) => [{ typeId, count: n }];
const command = (title, factionId, o = {}) => act('command:create', { item: { type: 'marker', layerId: L, title, icon: { key: 'zm:hq' }, factionId, geometry: { type: 'Point', coordinates: [seq += 1, 11] }, ...(o.vis ? { visibility: o.vis } : {}) }, level: o.level || 'army', title, ...(o.parentId ? { parentId: o.parentId } : {}) }).id;
const ADMIN_VIS = { mode: 'admin' };
const toast = () => dom.toasts.textContent;
const go = (f) => fire(field(modalBox(), f), 'click');
const choose = (f) => { const n = field(modalBox(), f); n.checked = true; fire(n, 'change'); };
const setValue = (f, v) => { const n = field(modalBox(), f); n.value = v; fire(n, 'change'); fire(n, 'input'); };
let A = null;
let B = null;

beforeEach(() => {
  masa = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: HASH });
  S = newSessionData({ name: 'Deneme', admin: masa });
  act('unitType:create', { unitType: { name: 'Piyade', category: 'infantry' } });
  L = act('layer:create', { layer: { name: 'Gizli', visibility: { mode: 'admin' } } }).layer.id;
  A = party('Kuzey');
  B = party('Guney', { color: '#7c2d12' });
  modalRoot.replaceChildren();
  dom.toasts.replaceChildren();
  localStorage.clear();
  net.sent.length = 0;
  net.answer = (kind, data) => {
    let out;
    try { out = act(kind, data); } catch (e) { return { error: e.message, errorEn: e.messageEn || e.message }; }
    sync();
    return out;
  };
  store.setViewAs(null);
  store.setPick(null);
  store.setTool('select');
  sync();
  store.setConnected(true);
});

// ---------------------------------------------------------------- 5.6 dogus gorunurlugu

test('5.6: yeni komutanlik her koyma yolunda yalniz kendi tarafina acik dogar; dusman kopyasinda yok', async () => {
  const done = CA.openCommandDialog({ factionId: A.faction.id, latlng: { lat: 33, lng: 35 } });
  await wait(40);
  assert.match(field(modalBox(), 'cmd.see').querySelector('option').textContent, /Yalnız kendi tarafı: Kuzey/);
  assert.match(field(modalBox(), 'cmd.name').value, /Ordu Komutanlığı/, 'ad onerisi');
  go('cmd.go');
  const id = await done;
  assert.ok(id);
  assert.equal(raw(id).visibility.mode, 'custom');
  assert.deepEqual([sees(A.profile, id), sees(B.profile, id)], [true, false]);
  assert.match(toast(), /Komutanlık kuruldu: .*Ctrl\+Z geri alır/);
  await wait(10);
  assert.deepEqual(store.selection, { kind: 'item', id });
  // yer secme kipi
  const place = CA.startPlaceCommand({ factionId: B.faction.id });
  await wait(40);
  go('cmd.go');
  assert.equal(await place, true);
  store.emit('pick:map', { latlng: { lat: 30, lng: 30 }, shiftKey: false });
  await wait(20);
  const second = S.items.at(-1);
  assert.deepEqual([second.factionId, sees(B.profile, second.id), sees(A.profile, second.id)], [B.faction.id, true, false]);
});

test('5.6: girisi olmayan tarafta yalniz masa; "Katman gibi" acik secim ve goreni yazar', async () => {
  const bare = party('Milis', { account: null });
  const open = act('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).layer.id;
  sync();
  store.activeLayerId = open;
  assert.deepEqual(CD.birthVisibility(bare.faction.id, 'party'), { mode: 'admin' });
  const done = CA.openCommandDialog({ factionId: A.faction.id, latlng: { lat: 33, lng: 35 } });
  await wait(40);
  setValue('cmd.see', 'layer');
  assert.match(modalBox().textContent, /Bu girişler de görecek: Guney/);
  go('cmd.no');
  assert.equal(await done, false);
  assert.equal(S.items.length, 0);
});

// ---------------------------------------------------------------- 5.6 var olan ikon, secimden

test('1.3, 5.6: bu ikonu komutanlik yap: ad ve ikon kendiliginden degismez; "Ad öner" ve secilen ikon gider; seviye rozetten', async () => {
  const u = unit('3. Tümen', A.faction.id, { icon: { key: 'zm:infantry', echelon: 'division' }, visibility: ADMIN_VIS });
  sync();
  let done = CA.openCommandDialog({ itemId: u });
  await wait(40);
  assert.equal(field(modalBox(), 'cmd.name').value, '3. Tümen');
  assert.equal(field(modalBox(), 'cmd.level').value, 'division');
  assert.equal(field(modalBox(), 'cmd.party'), null, 'var olan ikonda taraf sorulmaz');
  assert.match(modalBox().textContent, /Değişmesin/);
  assert.ok(field(modalBox(), 'reveal'), 'kapali ikonda sorulur');
  choose('reveal.keep');
  go('cmd.go');
  assert.equal(await done, u);
  const sent = net.sent.find((x) => x.kind === 'command:create');
  assert.deepEqual([sent.itemId, sent.title, sent.icon, sent.item], [u, undefined, undefined, undefined]);
  assert.equal(raw(u).title, '3. Tümen');
  assert.equal(raw(u).icon.echelon, 'division');
  assert.equal(raw(u).command.level, 'division');
  assert.equal(raw(u).visibility.mode, 'admin', 'gizli birakinca gorunurluk degismez');
  const v = unit('Alfa', A.faction.id);
  sync();
  done = CA.openCommandDialog({ itemId: v });
  await wait(40);
  fire(field(modalBox(), 'cmd.suggest'), 'click');
  const name = field(modalBox(), 'cmd.name').value;
  assert.notEqual(name, 'Alfa');
  go('cmd.go');
  await done;
  assert.equal(raw(v).title, name);
});

test('1.11: delegenin olusturdugu ikonda pencere soyler; tarafi olmayan ikonda pencere acilmaz', async () => {
  const u = unit('Delege', A.faction.id);
  raw(u).createdBy = A.profile.id;
  const n = unit('Yok', '');
  sync();
  const done = CA.openCommandDialog({ itemId: u });
  await wait(40);
  assert.match(modalBox().textContent, /Bu ikonu Kuzey oluşturdu; komutanlık olunca silemez/);
  go('cmd.no');
  await done;
  assert.equal(await CA.openCommandDialog({ itemId: n }), false);
  assert.match(toast(), /Komutanlık için önce taraf seçin/);
});

test('5.6, 5.3f: secimden kur: ust onerisi uyelerin ortak ustu; baska taraf dusulur; kapali birlik varsa sorulur, yoksa hic', async () => {
  const ordu = command('1. Ordu', A.faction.id);
  const open = { mode: 'custom', allowedProfiles: [A.profile.id], allowedGroups: [] };
  const [x, y, z] = [unit('X', A.faction.id, { visibility: open }), unit('Y', A.faction.id, { visibility: open }), unit('Z', B.faction.id)];
  act('command:assign', { ids: [x, y], commandId: ordu });
  sync();
  let done = CA.openCommandDialog({ memberIds: [x, y, z] });
  await wait(40);
  assert.equal(field(modalBox(), 'cmd.parent').value, ordu);
  assert.match(modalBox().textContent, /2 birlik bu komutanlığa bağlanacak/);
  assert.match(modalBox().textContent, /1 öğe başka tarafın/);
  assert.match(modalBox().textContent, /2 birlik başka komutanlıktan alınacak/);
  assert.equal(field(modalBox(), 'reveal'), null, 'kapali yokken sorulmaz');
  go('cmd.go');
  const id = await done;
  assert.deepEqual([raw(x).commandId, raw(y).commandId, raw(id).commandId, raw(z).commandId], [id, id, ordu, undefined]);
  // kapali uye
  const k = unit('Kapalı', A.faction.id, { visibility: ADMIN_VIS });
  sync();
  done = CA.openCommandDialog({ memberIds: [k] });
  await wait(40);
  assert.ok(field(modalBox(), 'reveal'));
  go('cmd.go');
  await done;
  assert.deepEqual([sees(A.profile, k), sees(B.profile, k)], [true, false], '"göster" varsayilan acik, dusmana acilmaz');
});

// ---------------------------------------------------------------- 5.3 secenek

test('5.3: uc durum ayri sayilir; guc kutusu; "Gizli bırak" deger vermez; kapali yoksa null', () => {
  const open = { mode: 'custom', allowedProfiles: [A.profile.id], allowedGroups: [] };
  const gizli = unit('G', A.faction.id, { visibility: ADMIN_VIS });
  const tahmin = unit('T', A.faction.id, { visibility: open, forces: forces(10) });
  raw(tahmin).intel = { profiles: [A.profile.id], groups: [] };
  const guc = unit('P', A.faction.id, { visibility: open, forces: forces(10), forcesHidden: true });
  const acik = unit('O', A.faction.id, { visibility: open });
  sync();
  assert.equal(CA.revealBlock([acik]), null);
  assert.equal(CA.revealBlock([]), null);
  const b = CA.revealBlock([gizli, tahmin, guc, acik]);
  assert.match(b.node.textContent, /1 birliği kendi tarafı görmüyor · 1 birliği yalnız tahminle görüyor · 1 birliğin gücü gizli/);
  assert.match(b.node.textContent, /Kendi tarafına göster: Kuzey/);
  const v = b.value();
  assert.ok(v.key && v.strength === true && v.cabinets === undefined);
  const strength = field(b.node, 'reveal.strength');
  strength.checked = false;
  fire(strength, 'change');
  assert.ok(b.value().key !== v.key && b.value().strength === undefined, 'guc secimi ozete girer');
  const keep = field(b.node, 'reveal.keep');
  keep.checked = true;
  fire(keep, 'change');
  assert.equal(b.value(), undefined);
  assert.equal(b.showing(), false);
  assert.equal(field(b.node, 'reveal.strength'), null);
});

test('5.3c: kabineler ayri kapali kutu; uyeler adiyla, baska tarafin girisi isaretli; girissiz tarafta secenek cikmaz', () => {
  const g = act('group:create', { group: { name: 'Kabine A', color: '#2563eb' } }).group;
  act('profile:update', { id: B.profile.id, patch: { groupIds: [g.id] } });
  act('faction:update', { id: A.faction.id, patch: { parties: { profiles: [A.profile.id], groups: [g.id] } } });
  const bare = party('Milis', { account: null });
  const u = unit('U', A.faction.id, { visibility: ADMIN_VIS });
  const m = unit('M', bare.faction.id, { visibility: ADMIN_VIS });
  sync();
  assert.equal(CA.revealBlock([m]), null);
  const b = CA.revealBlock([u]);
  const cab = field(b.node, 'reveal.cabinets');
  assert.equal(cab.checked, false, 'varsayilan yalniz girisler');
  const k0 = b.value().key;
  cab.checked = true;
  fire(cab, 'change');
  assert.match(b.node.textContent, /Guney \(ayrıca Guney\)/, 'baska tarafa da bagli uye isaretli');
  assert.match(b.node.textContent, /sonradan giren de görür/);
  assert.ok(b.value().cabinets === true && b.value().key !== k0);
  // yalniz kabinesi olan ordu
  act('faction:update', { id: A.faction.id, patch: { parties: { profiles: [], groups: [g.id] } } });
  sync();
  const only = CA.revealBlock([u]);
  assert.equal(field(only.node, 'reveal.cabinets'), null);
  assert.match(only.node.textContent, /sonradan giren de görür/);
});

test('5.3d: gorunurluk arada degisirse islem reddedilir, pencere acik kalir ve yenilenir; ikinci basis gecer', async () => {
  const ordu = command('1. Ordu', A.faction.id);
  const u = unit('U', A.faction.id, { visibility: ADMIN_VIS });
  sync();
  const done = CA.openAttachMenu([u]);
  await wait(40);
  choose(`attach.to.${ordu}`);
  assert.ok(field(modalBox(), 'reveal'));
  // oteki masa birligin tarafina ikinci giris ekler: acilacak kume degisir
  act('party:create', { name: 'Kuzey 2', account: { username: 'ikinci', password: 'Cok-Gizli-9173' }, faction: { id: A.faction.id } });
  go('attach.go');
  await wait(20);
  assert.match(modalBox().textContent, /arada değişti/);
  assert.equal(raw(u).commandId, undefined, 'hicbir sey yazilmadi');
  sync();
  choose(`attach.to.${ordu}`);
  go('attach.go');
  assert.equal(await done, true);
  assert.equal(raw(u).commandId, ordu);
  assert.equal(sees(A.profile, u), true);
  assert.match(toast(), /kendi tarafına açıldı/);
});

test('5.3f: hedef ve butun ustleri kapaliysa "listesinden çıkacak" ve "Önce üst komutanlığı seç"; gosterince uyari kalkar', async () => {
  const open = { mode: 'custom', allowedProfiles: [A.profile.id], allowedGroups: [] };
  const acikOrdu = command('1. Ordu', A.faction.id);
  const gizliOrdu = command('2. Ordu', A.faction.id, { vis: ADMIN_VIS });
  const u = unit('U', A.faction.id, { visibility: open });
  act('command:assign', { ids: [u], commandId: acikOrdu });
  sync();
  const done = CA.openAttachMenu([u]);
  await wait(40);
  choose(`attach.to.${gizliOrdu}`);
  assert.equal(modalBox().querySelector('.cmd-warn').hidden, true, 'goster seciliyken uyari yok');
  choose('reveal.keep');
  assert.match(modalBox().querySelector('.cmd-warn').textContent, /1 birlik kendi tarafının komutanlık listesinden çıkacak/);
  assert.ok(field(modalBox(), 'attach.upFirst'));
  go('attach.go');
  assert.equal(await done, true);
  assert.deepEqual(viewOf(A.profile).commands.map((c) => [c.id, c.units]), [[acikOrdu, []]]);
  assert.equal(sees(A.profile, gizliOrdu), false, 'gizli birak');
});

test('5.3e: "Göster" yalniz gorunurluk acar, bag degismez; koktaki komutanlik tek basina da acilir', async () => {
  const ordu = command('1. Ordu', A.faction.id, { vis: ADMIN_VIS });
  const u = unit('U', A.faction.id, { visibility: ADMIN_VIS });
  act('command:assign', { ids: [u], commandId: ordu });
  sync();
  let done = CA.openRevealDialog([ordu], ordu);
  await wait(40);
  go('reveal.go');
  assert.equal(await done, true);
  assert.deepEqual([sees(A.profile, ordu), sees(A.profile, u), raw(u).commandId], [true, false, ordu]);
  done = CA.openRevealDialog([u], ordu);
  await wait(40);
  go('reveal.go');
  assert.equal(await done, true);
  assert.deepEqual([sees(A.profile, u), sees(B.profile, u)], [true, false]);
  assert.equal(await CA.openRevealDialog([u], ordu), false, 'kapali kalmayinca pencere acilmaz');
});

// ---------------------------------------------------------------- 5.15

test('5.15: birlikte taraf degistirme; arada degisen birlikle reddedilir, pencere yenilenir, ikinci basis gecer', async () => {
  const ordu = command('1. Ordu', A.faction.id);
  const u = unit('U', A.faction.id, { forces: forces(5) });
  act('command:assign', { ids: [u], commandId: ordu });
  sync();
  const done = CA.changeFactionDialog(ordu, B.faction.id);
  await wait(40);
  act('item:update', { id: u, patch: { forces: forces(9) } });
  go('chparty.go');
  await wait(20);
  assert.match(modalBox().textContent, /arada değişti/);
  assert.equal(raw(u).factionId, A.faction.id);
  sync();
  // pencere damgalari hata aninda yeniledi; oteki masanin yamasi geldikten sonra bir kez daha yenilenir
  go('chparty.go');
  await wait(20);
  if (modalBox()) go('chparty.go');
  assert.equal(await done, true);
  assert.deepEqual([raw(ordu).factionId, raw(u).factionId, raw(u).commandId], [B.faction.id, B.faction.id, ordu]);
});

test('5.15: komutanligi kaldir: baglilar uste gecer; tarafi silme penceresi bag sayisini yazar', async () => {
  const ordu = command('1. Ordu', A.faction.id);
  const kol = command('1. Kolordu', A.faction.id, { level: 'corps', parentId: ordu });
  const u = unit('U', A.faction.id);
  act('command:assign', { ids: [u], commandId: kol });
  sync();
  const card = P.partyCards(store.raw).find((c) => c.factionId === A.faction.id);
  assert.equal(PD.deletePlan(card).links, 2);
  const win = PD.openDeleteParty(card);
  await wait(40);
  assert.match(modalBox().textContent, /2 birliğin komutanlık bağı kalkacak/);
  fire(field(modalBox(), 'del.no'), 'click');
  await win;
  const done = CA.openDissolveDialog(kol);
  await wait(40);
  go('dissolve.go');
  assert.equal(await done, true);
  assert.deepEqual([raw(u).commandId, raw(kol).command], [ordu, undefined]);
});

test('0.7: "Birlik koy" gorunurlugu ve komutanlik dogusu ayni kume (ownViewers)', () => {
  const cards = P.partyCards(store.raw);
  for (const c of cards.filter((x) => x.army)) {
    const v = PL.placementVisibility(c);
    const birth = CD.birthVisibility(c.factionId, 'party');
    if (v) assert.deepEqual([v.allowedProfiles, v.allowedGroups], [birth.allowedProfiles, birth.allowedGroups]);
    else assert.equal(birth.mode, 'admin');
  }
});

// ---------------------------------------------------------------- Ozellikler bolumu

const h = {
  fieldRow: (text, node, cls = '') => { const n = new FakeEl('div'); n.className = `row ${cls}`; n.append(text, ': ', node); return n; },
  readRow: (text, v) => { const n = new FakeEl('div'); n.append(`${text}: `, v instanceof FakeEl ? v : String(v)); return n; },
  selectControl: (name, options, value, onChange) => {
    const n = new FakeEl('select');
    n.dataset.field = name;
    n.value = value;
    n.opts = options;
    n.pick = (v) => onChange(v);
    return n;
  },
  sendItem: (id, patch) => { act('item:update', { id, patch }); sync(); },
};

test('5.5: masada seviye, ozel ad, ust, bagli agac, toplam, dugmeler, not; birlikte tek satir', async () => {
  const ordu = command('1. Ordu', A.faction.id);
  const kol = command('1. Kolordu', A.faction.id, { level: 'corps', parentId: ordu });
  const u = unit('U', A.faction.id, { forces: forces(1200) });
  const w = unit('W', A.faction.id);
  act('command:assign', { ids: [u], commandId: kol });
  sync();
  const sec = CP.commandSection(ordu, h);
  const all = sec.textContent;
  assert.match(all, /1 komutanlık, 1 birlik/);
  assert.match(all, /Toplam güç 1 birlik, 1\.200 birim, değer/);
  assert.match(all, /Piyade 1\.200/);
  assert.match(all, /Komutanlık düzen içindir/);
  // SPEC-v28 5.3: agac satir menusuyle ayni adlar, pencere ya da kip acanlar uc noktali
  for (const x of ['Hepsini seç (H)', 'Birlik bağla…', 'Komutanlığın hepsiyle saldır (1) (F)', 'Bağ çizgileri (Y)', 'Geri birleştir…', 'Alt komutanlık koy…', 'Komutanlığı kaldır…']) assert.ok(all.includes(x), x);
  assert.deepEqual(texts(sec, '.cmd-member-name'), ['1. Kolordu Kolordu', 'U']);
  assert.equal(field(sec, 'command.mergeBack').disabled, true, 'dogrudan bagli birlik yok');
  // seviye
  field(sec, 'command.level').pick('custom');
  assert.equal(raw(ordu).command.level, 'custom');
  const s2 = CP.commandSection(ordu, h);
  const text = field(s2, 'command.levelText');
  text.value = 'Cephe';
  fire(text, 'change');
  assert.equal(raw(ordu).command.levelText, 'Cephe');
  // ust secimi: alti secilemez
  const opts = field(CP.commandSection(ordu, h), 'command.parent').opts;
  assert.equal(opts.find((o) => o.value === kol).disabled, true, 'dongu');
  // birlik: tek satir
  const us = CP.commandSection(u, h);
  assert.match(us.textContent, /Bağlı olduğu komutanlık: 1\. Kolordu/);
  assert.match(CP.commandSection(w, h).textContent, /Bağlı değil/);
  fire(field(us, 'command.detach'), 'click');
  await wait(10);
  assert.equal(raw(u).commandId, undefined);
  const r = unit('R', B.faction.id);
  sync();
  assert.equal(CP.commandSection(r, h), null, 'tarafin komutanligi yokken eski komitedeki gibi satir yok');
});

test('5.3e: "Kendi tarafında görenler" ve kapali sayisi; imza gorunurlukle degisir', () => {
  const ordu = command('1. Ordu', A.faction.id);
  const u = unit('U', A.faction.id, { visibility: ADMIN_VIS });
  act('command:assign', { ids: [u], commandId: ordu });
  sync();
  const sig = CP.commandSig(ordu);
  const sec = CP.commandSection(ordu, h);
  assert.match(sec.textContent, /Kendi tarafında görenler: Kuzey/);
  assert.match(sec.textContent, /Kendi tarafına kapalı: 1/);
  assert.equal(field(sec, 'command.reveal'), null, 'kendisi acik');
  assert.ok(field(sec, 'command.revealUnder'));
  act('item:update', { id: ordu, patch: { visibility: ADMIN_VIS } });
  sync();
  assert.notEqual(CP.commandSig(ordu), sig);
  assert.match(CP.commandSection(ordu, h).textContent, /Kendi tarafında kimse görmüyor/);
  assert.ok(field(CP.commandSection(ordu, h), 'command.reveal'));
});

test('5.13: delege bolumu salt okunur; baglilar ve toplam yalniz gordugu kadar; dusman ve bagsiz giris hicbir sey gormez', () => {
  const ordu = command('1. Ordu', A.faction.id);
  const open = { mode: 'custom', allowedProfiles: [A.profile.id], allowedGroups: [] };
  const u = unit('U', A.faction.id, { visibility: open, forces: forces(700) });
  const gizli = unit('Gizli birlik', A.faction.id, { visibility: ADMIN_VIS, forces: forces(9999) });
  act('command:assign', { ids: [u, gizli], commandId: ordu });
  // dusman komutanligi ikonunu goruyor (istihbaratla degil, acik gorunurlukle): bag yine gitmez
  act('item:update', { id: ordu, patch: { visibility: { mode: 'custom', allowedProfiles: [A.profile.id, B.profile.id], allowedGroups: [] } } });
  act('item:update', { id: u, patch: { visibility: { mode: 'custom', allowedProfiles: [A.profile.id, B.profile.id], allowedGroups: [] } } });
  const asDelegate = (p) => { store.setState(viewOf(p)); };
  asDelegate(A.profile);
  const sec = CP.commandSection(ordu, h);
  assert.match(sec.textContent, /Seviye: Ordu/);
  assert.match(sec.textContent, /1 birlik, 700 birim/);
  assert.ok(!sec.textContent.includes('Gizli') && !sec.textContent.includes('9.999') && !sec.textContent.includes('değer'));
  assert.equal(sec.querySelectorAll('[data-zm-write]').length, 0);
  assert.ok(!/saldır|bağla|kaldır|birleştir/i.test(texts(sec, 'button').join(' ')), 'masa eylemi yok');
  assert.match(CP.commandSection(u, h).textContent, /Bağlı olduğu komutanlık: 1\. Ordu/);
  asDelegate(B.profile);
  assert.ok(store.view().itemsById.has(ordu) && store.view().itemsById.has(u), 'dusman ikonlari goruyor');
  assert.equal(CP.commandSection(ordu, h), null, 'komutanlik oldugunu bilmez');
  assert.equal(CP.commandSection(u, h), null);
  assert.deepEqual(M.commandTree(), []);
  assert.ok(!/"command|commandId|factionId/.test(JSON.stringify(store.raw.items)));
});

test('5.14: "Gözüyle bak" girisin kendi durumuyla ayni agac; gozlemci tek tarafa bagliysa gorur', () => {
  const ordu = command('1. Ordu', A.faction.id);
  const kol = command('Gizli Kolordu', A.faction.id, { level: 'corps', parentId: ordu, vis: ADMIN_VIS });
  const open = { mode: 'custom', allowedProfiles: [A.profile.id], allowedGroups: [] };
  const u = unit('U', A.faction.id, { visibility: open });
  act('command:assign', { ids: [u], commandId: kol });
  sync();
  store.setViewAs(A.profile.id);
  const shape = () => M.commandTree().map((g) => g.commands.map((n) => [n.id, n.units]));
  assert.deepEqual(shape(), [[[ordu, [u]]]], 'gizli ara komutanlik atlanir');
  assert.equal(M.canWrite(), false);
  const eye = shape();
  store.setViewAs(null);
  store.setState(viewOf(A.profile));
  assert.deepEqual(shape(), eye);
  store.setState({ ...viewOf(B.profile) });
  assert.deepEqual(shape(), []);
  assert.equal(canSeeEntity(B.profile, raw(u), layerOf(raw(u))), false);
});

test('3.13: bolme kardeslerinde gorunurluk ve "göster" uyarisi; kardes yoksa yok', () => {
  const a = unit('A', A.faction.id, { visibility: ADMIN_VIS, forces: forces(5) });
  const b = unit('B', A.faction.id, { visibility: ADMIN_VIS, forces: forces(5) });
  sync();
  assert.ok(!CA.revealBlock([a]).node.textContent.includes('İstihbaratla açık'));
  raw(a).intelSeed = 'tohum';
  raw(b).intelSeed = 'tohum';
  sync();
  assert.match(CA.revealBlock([a]).node.textContent, /İstihbaratla açık/);
  const pick = PV.partyVisibilityPicker({ state: store.raw, item: PV.intelUnion([store.rawItem(a)]), prefix: 'mvis' });
  assert.match(pick.node.textContent, /İstihbaratla açık/);
  const both = PV.partyVisibilityPicker({ state: store.raw, item: PV.intelUnion([store.rawItem(a), store.rawItem(b)]), prefix: 'mvis' });
  assert.ok(!both.node.textContent.includes('İstihbaratla açık'), 'kardeslerin hepsi secili');
});

test('gecis 2: "Komutanlik koy" penceresi yeni ikonun yazilacagi katmani adiyla soyler', async () => {
  const layer = (store.raw.layers || [])[0];
  store.activeLayerId = layer.id;
  const done = CA.openCommandDialog({ factionId: A.faction.id, latlng: { lat: 33, lng: 35 } });
  await wait(40);
  const line = field(modalBox(), 'cmd.layer');
  assert.ok(line, 'katman satiri');
  assert.ok(line.textContent.includes(`Etkin katmana yazılır: ${layer.name}`), line.textContent);
  go('cmd.no');
  await done;
  const edit = CA.openCommandDialog({ itemId: act('item:create', { item: { type: 'marker', layerId: layer.id, title: 'X', factionId: A.faction.id, geometry: { type: 'Point', coordinates: [35, 33] } } }).item.id });
  await wait(40);
  assert.equal(field(modalBox(), 'cmd.layer'), null, 'var olan ikonda yok');
  go('cmd.no');
  await edit;
});
