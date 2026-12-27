// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v37 2 ve 4.2, 4.5: ikon koyarken renk yerine taraf.
// Secicinin alt cubugunda "Taraf" cipleri (ordulu taraflar + "Tarafsiz"), ana cubukta "Renk" ve hex kodu yok, ozel renk kapali
// "Gelismis: ozel renk" satirinda; secilen tarafla konan ikon factionId ve tarafin rengini tasir, gorunurluk katmandan; son taraf
// hatirlanir, silinen taraf Tarafsiz'a duser; delegeye hicbir sey sorulmaz (rengi kendi rengi). Panelde sade isarette Taraf
// secimi (applyFaction yolu), alan/cizgide tarafin rengi; coklu secimde toplu "Taraf" (items:bulkUpdate { factionId }).
// Gercek moduller sahte DOM'da (v25-komutanlik-ortak.js sahnesi), sunucu kurallari gercek server/ops.js applyOp.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fire, FakeEl } from '../yardimcilar/v18-panel-sahte-dom.js';
import { ctx, dom, map, mapWrap, modalBox, modalRoot, net, store, wait } from '../yardimcilar/v25-komutanlik-ortak.js';

const { op } = await import('../../public/js/api.js');
const I = await import('../../public/js/icons.js');
const PP = await import('../../public/js/panels/party-place.js');
const DR = await import('../../public/js/draw.js');
const INS = await import('../../public/js/panels/inspector.js');
const MP = await import('../../public/js/panels/multisel-panel.js');
const FO = await import('../../public/js/panels/forces.js');
const RD = await import('../../public/js/render.js');
const { applyOp, newSessionData, makeProfile } = await import('../../server/ops.js');
const { buildFullState } = await import('../../server/realtime.js');
const { filterStateFor } = await import('../../shared/visibility.js');

const ROOT = new URL('../../', import.meta.url);
const read = (rel) => fs.readFileSync(new URL(rel, ROOT), 'utf8').replace(/\r\n/g, '\n');
const HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const PW = 'Cok-Gizli-Sifre-9173';
const HEX = /#[0-9a-fA-F]{6}\b/;

// panel ve coklu secim kaplari
const byId = (id) => { const n = new FakeEl('div'); n.id = id; dom.body.append(n); return n; };
const inspEl = byId('inspector');
byId('right-panel');
const mselEl = byId('multisel');
mselEl.hidden = true;

let S = null;
let masa = null;
let viewer = null; // delege kimligi (null: Kriz Masasi)
const act = (kind, payload = {}) => applyOp(S, masa, { kind, ...payload }, { passHash: HASH }).data;
const sync = () => {
  const st = buildFullState(S);
  const me = viewer ? S.profiles.find((p) => p.id === viewer) : masa;
  store.setState({ ...filterStateFor(st, me), ...(viewer ? {} : { profiles: st.profiles }) });
};
// soket: gercek sunucu kurali (items:bulkUpdate toplu taraf alani sunucu kolunda; burada yalniz gonderilen islem denetlenir)
net.answer = (kind, data) => {
  if (kind === 'items:bulkUpdate' && data.patch && 'factionId' in data.patch) return { count: data.ids.length };
  try {
    const by = viewer ? S.profiles.find((p) => p.id === viewer) : masa;
    const out = applyOp(S, by, { kind, ...data }, { passHash: HASH }).data;
    sync();
    return out;
  } catch (e) { return { error: e.message }; }
};
// sahte DOM'da belge parcasi yok: ikon izgarasi parcayla eklenir; parca eklenince cocuklari tasinir
const fragAppend = FakeEl.prototype.append;
FakeEl.prototype.append = function append(...nodes) { return fragAppend.apply(this, nodes.flatMap((n) => (n && n.isFrag ? [...n.childNodes] : [n]))); };
document.createDocumentFragment = () => { const f = new FakeEl('div'); f.isFrag = true; return f; };
map.invalidateSize = () => {};
const C = { ...ctx(), op };
RD.initRender(C);
// ulke modulu yalniz deposunu alir (sahte haritada katman kurulamaz: ilk Leaflet cagrisinda durur, dinleyici baglanmaz)
try { (await import('../../public/js/countries-core.js')).initCountries(C); } catch { /* sahte Leaflet'te tuval yok */ }
DR.initDraw(C);
INS.initInspector(C);
MP.initMultiSelPanel(C);
PP.bindPlacing({ requestTool: (k) => { store.setTool(k); return true; } });

const party = (name, o = {}) => act('party:create', {
  name, color: '#2563eb', account: { username: `u${Math.random().toString(36).slice(2, 10)}`, password: PW }, faction: {}, ...o,
});
let L = '';
const marker = (more = {}) => act('item:create', {
  item: { type: 'marker', layerId: L, title: 'Liman', icon: { key: 'zm:infantry', color: '#2563eb' }, geometry: { type: 'Point', coordinates: [35.5, 33.9] }, ...more },
}).item;
const item = (id) => S.items.find((i) => i.id === id);
const foot = (text) => modalBox().querySelectorAll('.modal-foot button').find((b) => b.textContent.includes(text));
const chipNames = (root) => root.querySelectorAll('.zm-party-chip-name').map((n) => n.textContent);
const chip = (root, fid) => root.querySelector(`.zm-party-chip[data-party="${fid}"]`);
const neutralChip = (root) => root.querySelector('.zm-party-chip.is-neutral');

beforeEach(async () => {
  modalRoot.replaceChildren();
  mapWrap.replaceChildren();
  dom.toasts.replaceChildren();
  for (const n of dom.body.querySelectorAll('.menu-pop')) n.remove();
  localStorage.clear();
  localStorage.setItem('nomos.lang', 'tr');
  viewer = null;
  store.reset();
  store.setViewAs(null);
  masa = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: HASH });
  S = newSessionData({ name: 'Deneme', admin: masa });
  L = act('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).layer.id;
  sync();
  store.setConnected(true);
  store.setTool('select');
  net.sent.length = 0;
  await wait(2);
});

// Seciciyi draw.js'in actigi gibi acar: once placingSpec, sonra placingPicker
function openPicker(prev = null) {
  const spec = PP.placingSpec(prev);
  const pr = I.openIconPicker(spec || undefined, PP.placingPicker());
  return { pr, box: modalBox() };
}

// ---------------------------------------------------------------- 2.1 secici

test('2.1: secicide Taraf alani alt cubugun ilk denetimi; ana cubukta Renk alani ve hex kodu yok; ozel renk kapali Gelismis satirinda', async () => {
  const k = party('Kuzey', { color: '#14b8a6' });
  const g = party('Güney', { color: '#dc2626' });
  party('Basın', { faction: null }); // ordusuz taraf ikona baglanamaz, listede yok
  sync();
  const { pr, box } = openPicker();
  const opts = box.querySelector('.zm-pick-opts');
  assert.ok(opts.children[0].classList.contains('zm-pick-party'), 'ilk denetim Taraf');
  assert.equal(opts.children[0].querySelector('.zm-pick-k').textContent, 'Taraf');
  assert.deepEqual(chipNames(opts), ['Tarafsız', 'Kuzey', 'Güney'], 'v38 kisim 2: Tarafsiz basta');
  assert.equal(chip(opts, k.faction.id).style.props['--id'], '#14b8a6', 'cip tarafin renginde');
  assert.equal(chip(opts, g.faction.id).querySelector('.party-badge').textContent.length > 0, true, 'rozet');
  assert.equal(neutralChip(opts).getAttribute('aria-checked'), 'true', 'son taraf yok: Tarafsiz secili');
  const keys = opts.querySelectorAll('.zm-pick-k').map((n) => n.textContent);
  assert.ok(!keys.includes('Renk'), `ana cubukta Renk yok: ${keys}`);
  assert.doesNotMatch(box.querySelector('.zm-pick-bar').textContent, HEX, 'cubukta hex kodu yok');
  for (const b of box.querySelectorAll('button')) {
    assert.doesNotMatch(b.textContent, HEX, 'dugme metninde hex yok');
    assert.doesNotMatch(b.title || '', HEX, 'dugme ipucunda hex yok');
  }
  const adv = opts.querySelector('details.zm-pick-adv');
  assert.ok(adv, 'Gelismis satiri');
  assert.equal(!!adv.open, false, 'kapali gelir');
  assert.equal(adv.querySelector('summary').textContent, 'Gelişmiş: özel renk');
  assert.ok(adv.querySelector('button.zm-cf-btn'), 'renk dugmesi Gelismis altinda');
  fire(foot('Vazgeç'), 'click');
  assert.equal(await pr, null);
});

// ---------------------------------------------------------------- 2.3 yuk

test('2.3: secilen tarafla ikon yuku factionId ve tarafin rengini tasir; paletteId/color2/fg bos, duz; gorunurluk katmandan; son taraf saklanir', async () => {
  const k = party('Kuzey', { color: '#14b8a6' });
  const g = party('Güney', { color: '#dc2626' });
  sync();
  const prev = { key: 'zm:armor', color: '#111111', color2: '#222222', pattern: 'split', fg: '#ffffff', paletteId: 'c1', border: '#333333', shape: 'square' };
  const { pr, box } = openPicker(prev);
  fire(chip(box, k.faction.id), 'click');
  assert.equal(chip(box, k.faction.id).getAttribute('aria-checked'), 'true');
  assert.equal(localStorage.getItem('nomos.lastParty'), k.faction.id, 'son taraf');
  assert.match(box.querySelector('.zm-pick-preview-label').textContent, /Kuzey/, 'onizlemede taraf adi');
  fire(foot('Seç'), 'click');
  const spec = await pr;
  assert.deepEqual([spec.color, spec.color2, spec.pattern, spec.fg, spec.paletteId, spec.border], ['#14b8a6', '', 'solid', '', '', '']);
  const out = PP.placingItem(spec);
  assert.equal(out.factionId, k.faction.id);
  assert.equal(out.icon.color, '#14b8a6');
  assert.equal('visibility' in out, false, 'olagan aracta gorunurluk katmandan');
  const it = act('item:create', { item: { type: 'marker', layerId: L, title: 'Tugay', geometry: { type: 'Point', coordinates: [1, 1] }, ...out } }).item;
  assert.equal(it.factionId, k.faction.id);
  assert.equal(it.icon.color, '#14b8a6');
  assert.equal(it.icon.paletteId || '', '');
  // factionId gorunurlugu degistirmez: herkese acik katmandaki ikonu oteki taraf da gorur, factionId ona gitmez
  const st = buildFullState(S);
  const seen = filterStateFor(st, S.profiles.find((p) => p.id === g.profile.id)).items.find((x) => x.id === it.id);
  assert.ok(seen, 'katman gibi gorunur');
  assert.equal('factionId' in seen, false, 'delegeye factionId gitmez');
  // taraf rengi degisince ikon kendiliginden boyanir (followsColor)
  act('party:update', { factionId: k.faction.id, patch: { color: '#facc15' } });
  assert.equal(item(it.id).icon.color, '#facc15');
});

test('2.3: secicide bilerek verilen ozel renk kalir (Gelismis); taraf yine yazilir ve sonra taraf rengini izlemez', async () => {
  const k = party('Kuzey', { color: '#14b8a6' });
  sync();
  PP.rememberParty(k.faction.id);
  const spec = PP.placingSpec({ key: 'zm:tank' });
  assert.equal(spec.color, '#14b8a6', 'son tarafin renginde acilir');
  const own = PP.placingItem({ ...spec, color: '#7c2d12' });
  assert.deepEqual([own.icon.color, own.factionId], ['#7c2d12', k.faction.id]);
  const it = act('item:create', { item: { type: 'marker', layerId: L, title: 'Özel', geometry: { type: 'Point', coordinates: [1, 1] }, ...own } }).item;
  act('party:update', { factionId: k.faction.id, patch: { color: '#facc15' } });
  assert.equal(item(it.id).icon.color, '#7c2d12', 'ozel renk taraf rengini izlemez');
});

// ---------------------------------------------------------------- 2.4 tarafsiz, 2.5 taraf yok

test('2.4: Tarafsiz ikon factionId tasimaz, sabit notr gri', async () => {
  const k = party('Kuzey', { color: '#14b8a6' });
  sync();
  PP.rememberParty(k.faction.id);
  const { pr, box } = openPicker({ key: 'zm:port', color: '#123456' });
  assert.equal(chip(box, k.faction.id).getAttribute('aria-checked'), 'true', 'son taraf secili gelir');
  fire(neutralChip(box), 'click');
  assert.equal(localStorage.getItem('nomos.lastParty'), '');
  fire(foot('Seç'), 'click');
  const spec = await pr;
  assert.equal(spec.color, '#64748b');
  const out = PP.placingItem(spec);
  assert.equal('factionId' in out, false);
  assert.equal(out.icon.color, '#64748b');
});

test('2.5: hic ordulu taraf yokken yalniz Tarafsiz ve "Taraf ekle…"; ikon yine konabilir; baglanti Taraflar penceresini acar', async () => {
  party('Basın', { faction: null });
  sync();
  const { pr, box } = openPicker();
  assert.deepEqual(chipNames(box), ['Tarafsız']);
  const add = box.querySelector('.zm-party-add');
  assert.equal(add.textContent, 'Taraf ekle…');
  fire(add, 'click');
  await wait(60);
  assert.ok(modalRoot.children.length >= 2, 'Taraflar penceresi acildi');
  assert.match(modalBox().textContent, /Taraf ekle/);
  // pencere kapanir, secici kalir ve ikon tarafsiz konur
  fire(modalBox().querySelector('.modal-head .icon-btn'), 'click');
  await wait(30);
  fire(foot('Seç'), 'click');
  const spec = await pr;
  assert.ok(spec);
  assert.equal('factionId' in PP.placingItem(spec), false);
});

// ---------------------------------------------------------------- 2.2 son taraf, Shift+tik

test('2.2: son taraf hatirlanir (Shift+tik son ikon + son taraf); silinen taraf Tarafsiz a duser', async () => {
  const k = party('Kuzey', { color: '#14b8a6' });
  sync();
  PP.rememberParty(k.faction.id);
  assert.equal(PP.lastParty(), k.faction.id);
  PP.placingSpec(null); // draw.js sirasi: once acilis hali, sonra secici secenekleri
  assert.equal(PP.placingPicker().party.selected, k.faction.id);
  // Shift+tik: draw.js seciciyi acmadan placingSpec(prev) ile koyar
  const quick = PP.placingItem(PP.placingSpec({ key: 'zm:armor', color: '#000000' }));
  assert.deepEqual([quick.icon.key, quick.icon.color, quick.factionId], ['zm:armor', '#14b8a6', k.faction.id]);
  act('faction:delete', { id: k.faction.id });
  sync();
  assert.equal(PP.lastParty(), '', 'silinen taraf tarafsiza duser');
  const after = PP.placingItem(PP.placingSpec({ key: 'zm:armor', color: '#000000' }));
  assert.equal('factionId' in after, false);
  assert.equal(after.icon.color, '#64748b');
  // draw.js baglantisi: secici taraf secenekleriyle acilir, Shift+tik yolu degismedi
  const src = read('public/js/draw.js');
  assert.ok(src.includes('let spec = placingSpec(prev);'));
  assert.ok(src.includes('if (!(quick && prev)) {'));
  assert.ok(src.includes('icons.openIconPicker(spec || undefined, { ...placingPicker(), unit })'));
  assert.ok(src.includes('const party = placingItem(spec);'));
});

test('2.2: "Birlik koy" ile acilan secicide o taraf secili gelir; gorunurluk yalniz o taraf', async () => {
  const k = party('Kuzey', { color: '#14b8a6' });
  party('Güney', { color: '#dc2626' });
  sync();
  const card = PP.armyCards().find((c) => c.factionId === k.faction.id);
  assert.equal(PP.startPlacing(card), true);
  const { pr, box } = openPicker(null);
  assert.equal(chip(box, k.faction.id).getAttribute('aria-checked'), 'true');
  fire(foot('Seç'), 'click');
  const spec = await pr;
  assert.equal(spec.key, 'zm:infantry', 'son ikon yoksa piyade');
  const out = PP.placingItem(spec);
  assert.equal(out.factionId, k.faction.id);
  assert.equal(out.visibility.mode, 'custom');
  store.setTool('select');
  assert.equal(PP.isPlacing(), false);
});

// ---------------------------------------------------------------- 2.6 delege

test('2.6: delege kipinde secicide taraf ve renk alani yok; ikon ve cizim rengi kendi rengi (me.color); factionId yok', async () => {
  const k = party('Kuzey', { color: '#14b8a6' });
  act('profile:update', { id: k.profile.id, patch: { canEdit: true } });
  viewer = k.profile.id;
  sync();
  const me = store.raw.me;
  assert.equal(store.canAuthor(), true, 'duzenleme izinli delege');
  const mine = String(me.color).toLowerCase();
  assert.deepEqual(PP.placingPicker(), { fixedColor: mine });
  const { pr, box } = openPicker({ key: 'zm:armor', color: '#000000', paletteId: 'c1' });
  assert.equal(box.querySelector('.zm-pick-party'), null, 'taraf alani yok');
  assert.ok(box.querySelector('.zm-pick-adv').classList.contains('is-void'), 'ozel renk satiri gorunmez');
  const keys = box.querySelectorAll('.zm-pick-opts > .zm-pick-field:not(.is-void) > .zm-pick-k').map((n) => n.textContent);
  assert.ok(!keys.some((x) => /Renk|Taraf/.test(x)), `gorunen alanlarda renk ve taraf yok: ${keys}`);
  assert.doesNotMatch(box.querySelector('.zm-pick-bar').textContent, HEX);
  fire(foot('Seç'), 'click');
  const spec = await pr;
  assert.equal(spec.color, mine);
  assert.equal(spec.paletteId || '', '');
  const out = PP.placingItem(spec);
  assert.deepEqual(Object.keys(out), ['icon'], 'delegede factionId yok');
  // Shift+tik da kendi renginde
  assert.equal(PP.placingSpec({ key: 'zm:ship', color: '#000000' }).color, mine);
  // alan, cizgi, ok ve menzil kendi renginde dogar
  for (const kind of ['area', 'line']) assert.equal(DR.lastColorSpec(kind).color, mine, kind);
  viewer = null;
  sync();
  assert.equal(DR.lastColorSpec('area').color, '#a52714', 'masada son renk (kayit yoksa varsayilan)');
});

// ---------------------------------------------------------------- 2.7 panel

const panel = () => inspEl;
async function selectItem(id) {
  store.select({ kind: 'item', id });
  await wait(10);
}

test('2.7: panelde sade isarette Gorunum satirinin altinda Taraf secimi; secim applyFaction yolundan item:update gonderir, renk taraftan', async () => {
  const k = party('Kuzey', { color: '#14b8a6' });
  party('Güney', { color: '#dc2626' });
  const it = marker();
  sync();
  await selectItem(it.id);
  assert.equal(panel().querySelector('.war-forces'), null, 'sade isaret: Birlikler karti yok');
  const row = panel().querySelector('[data-field="item.party"]');
  assert.ok(row, 'Taraf satiri sade isarette de');
  assert.deepEqual(chipNames(row), ['Tarafsız', 'Kuzey', 'Güney'], 'v38 kisim 2: Tarafsiz basta');
  assert.equal(neutralChip(row).getAttribute('aria-checked'), 'true');
  const adv = panel().querySelector('details[data-field="item.advColor"]');
  assert.ok(adv && !adv.open, 'ozel renk kapali Gelismis satirinda');
  assert.ok(adv.querySelector('button.insp-colorbtn'), 'renk dugmesi Gelismis altinda');
  for (const b of panel().querySelectorAll('button')) assert.doesNotMatch(`${b.textContent} ${b.title || ''}`, HEX, 'panel dugmelerinde hex yok');
  net.sent.length = 0;
  fire(chip(row, k.faction.id), 'click');
  await wait(30);
  const up = net.sent.find((x) => x.kind === 'item:update');
  assert.ok(up, 'item:update gitti');
  assert.equal(up.patch.factionId, k.faction.id);
  assert.equal(up.patch.icon.color, '#14b8a6');
  assert.equal(item(it.id).factionId, k.faction.id);
  // Tarafsiz: taraf kalkar, taraf rengindeki ikon notr griye doner; birlik karti hala acilmaz (sade isaret)
  await wait(10);
  const row2 = panel().querySelector('[data-field="item.party"]');
  assert.equal(chip(row2, k.faction.id).getAttribute('aria-checked'), 'true');
  assert.equal(panel().querySelector('.war-forces'), null, 'tarafi olan birliksiz ikon da sade isaret');
  fire(neutralChip(row2), 'click');
  await wait(30);
  assert.equal(item(it.id).factionId || '', '');
  assert.equal(item(it.id).icon.color, '#64748b');
  store.select(null);
});

test('2.7: Birlikler bolumundeki ikinci Taraf listesi salt okunur yaziya indi; komutanlik kurali applyFaction da korunur', async () => {
  const forces = read('public/js/panels/forces.js');
  assert.doesNotMatch(forces, /selectControl\('factionId'/, 'ikinci liste yok');
  assert.match(forces, /h\.readRow\(t\('Taraf', 'Party'\), f \? factionName\(f\) : t\('Taraf seçilmedi', 'No party'\)\)/);
  assert.match(forces, /export async function applyFaction\(id, factionId, h, \{ neutral = false \} = \{\}\) \{\n  \/\/ SPEC-v25 5\.15[^\n]*\n  const \{ changeFactionDialog \} = await import\('\.\.\/command-actions\.js'\);/);
  // komutanlikta pencere sorar; vazgecilirse item:update gitmez
  const k = party('Kuzey', { color: '#14b8a6' });
  const g = party('Güney', { color: '#dc2626' });
  const hq = marker({ factionId: k.faction.id, title: 'Ordu' });
  const alfa = marker({ factionId: k.faction.id, title: 'Alfa' });
  act('command:create', { itemId: hq.id, level: 'army', members: [alfa.id] });
  sync();
  assert.equal(item(alfa.id).commandId, hq.id, 'sahne: bagli birlik');
  net.sent.length = 0;
  const sent = [];
  const pr = FO.applyFaction(hq.id, g.faction.id, { liveItem: (id) => store.rawItem(id), sendItem: (id, patch) => { sent.push(patch); } });
  await wait(30);
  assert.match(modalBox().textContent, /Komutanlığın tarafı değişsin mi\?/);
  fire(foot('Vazgeç'), 'click');
  assert.equal(await pr, false);
  assert.deepEqual(sent, []);
});

test('v38 T5: panelde komutanligin taraf cipi: pencere vazgecilirse cip geri doner ve taraf "son secilen"e yazilmaz; onaylanan secim yazilir', async () => {
  const k = party('Kuzey', { color: '#14b8a6' });
  const g = party('Güney', { color: '#dc2626' });
  const hq = marker({ factionId: k.faction.id, title: 'Ordu' });
  const alfa = marker({ factionId: k.faction.id, title: 'Alfa' });
  act('command:create', { itemId: hq.id, level: 'army', members: [alfa.id] });
  const lone = marker({ title: 'Tek' });
  sync();
  await selectItem(hq.id);
  const row = panel().querySelector('[data-field="item.party"]');
  fire(chip(row, g.faction.id), 'click');
  await wait(30);
  assert.match(modalBox().textContent, /Komutanlığın tarafı değişsin mi\?/);
  fire(foot('Vazgeç'), 'click');
  await wait(30);
  assert.equal(localStorage.getItem('nomos.recentParties'), null, 'vazgecilen secim son secilenlere yazilmaz');
  assert.equal(chip(panel().querySelector('[data-field="item.party"]'), k.faction.id).getAttribute('aria-checked'), 'true', 'cip geri doner');
  assert.equal(item(hq.id).factionId, k.faction.id);
  // onaylanan (pencere sormayan) secim yazilir
  await selectItem(lone.id);
  fire(chip(panel().querySelector('[data-field="item.party"]'), g.faction.id), 'click');
  await wait(30);
  assert.equal(item(lone.id).factionId, g.faction.id);
  assert.deepEqual(JSON.parse(localStorage.getItem('nomos.recentParties')), [g.faction.id]);
  store.select(null);
});

test('v38 T5: partyChips onPick false (ya da false donen soz) donerse son secilenlere yazmaz; aksi halde yazar', async () => {
  const list = [{ factionId: 'k', name: 'Kuzey', color: '#14b8a6' }, { factionId: 'g', name: 'Güney', color: '#dc2626' }];
  const recent = () => JSON.parse(localStorage.getItem('nomos.recentParties') || '[]');
  let c = I.partyChips({ parties: list, selected: '', onPick: () => false });
  fire(chip(c.el, 'k'), 'click');
  assert.deepEqual(recent(), [], 'sync false');
  c = I.partyChips({ parties: list, selected: '', onPick: () => Promise.resolve(false) });
  fire(chip(c.el, 'k'), 'click');
  await wait(5);
  assert.deepEqual(recent(), [], 'soz false');
  c = I.partyChips({ parties: list, selected: '', onPick: () => Promise.resolve({ ok: true }) });
  fire(chip(c.el, 'g'), 'click');
  assert.deepEqual(recent(), [], 'soz cozulmeden yazilmaz');
  await wait(5);
  assert.deepEqual(recent(), ['g'], 'soz basarili: yazar');
  c = I.partyChips({ parties: list, selected: '', onPick: () => undefined });
  fire(chip(c.el, 'k'), 'click');
  assert.deepEqual(recent(), ['k', 'g'], 'sync: hemen yazar');
  c = I.partyChips({ parties: list, selected: '', onPick: () => Promise.reject(new Error('x')) });
  fire(chip(c.el, 'g'), 'click');
  await wait(5);
  assert.deepEqual(recent(), ['k', 'g'], 'reddedilen soz yazmaz');
});

test('v38 T3: coklu secim Taraf menusu ciplerle ayni sira: Tarafsiz ve son secilen en cok 3 taraf onde; onaylanan toplu secim son secilenlere yazilir', async () => {
  const names = ['Kuzey', 'Güney', 'Doğu', 'Batı', 'Orta'];
  const ps = names.map((n, i) => party(n, { color: ['#14b8a6', '#dc2626', '#7c3aed', '#f59e0b', '#0ea5e9'][i] }));
  const a = marker({ title: 'A' });
  const b = marker({ title: 'B' });
  sync();
  const fid = (n) => ps[names.indexOf(n)].faction.id;
  localStorage.setItem('nomos.recentParties', JSON.stringify([fid('Orta'), fid('Doğu')]));
  store.selectMany([a.id, b.id]);
  await wait(10);
  const menuRows = () => {
    fire(mselEl.querySelector('[data-msel-key="party"]'), 'click');
    const menu = dom.body.querySelectorAll('.menu-pop').at(-1);
    return { menu, rows: menu.querySelectorAll('.menu-label').map((n) => n.textContent) };
  };
  let { menu, rows } = menuRows();
  assert.deepEqual(rows, ['Tarafsız', 'Orta', 'Doğu', 'Kuzey', 'Güney', 'Batı']);
  // cip sirasiyla birebir ayni
  const c = I.partyChips({ parties: PP.armyCards().map((x) => ({ factionId: x.factionId, name: x.name, color: x.color, mark: x.mark })) });
  assert.deepEqual(chipNames(c.el), rows);
  net.sent.length = 0;
  fire(menu.querySelectorAll('[role=menuitem]').find((n) => n.textContent.includes('Batı')), 'click');
  await wait(20);
  assert.ok(net.sent.find((x) => x.kind === 'items:bulkUpdate'), 'toplu islem gitti');
  assert.deepEqual(JSON.parse(localStorage.getItem('nomos.recentParties')), [fid('Batı'), fid('Orta'), fid('Doğu')], 'onaylanan secim basa');
  await wait(10);
  ({ menu, rows } = menuRows());
  assert.deepEqual(rows, ['Tarafsız', 'Batı', 'Orta', 'Doğu', 'Kuzey', 'Güney']);
  // basarisiz toplu islem yazmaz
  const stub = net.answer;
  net.answer = (kind, data) => (kind === 'items:bulkUpdate' ? { error: 'Reddedildi' } : stub(kind, data));
  try {
    fire(menu.querySelectorAll('[role=menuitem]').find((n) => n.textContent.includes('Güney')), 'click');
    await wait(20);
  } finally { net.answer = stub; }
  assert.match(dom.toasts.textContent, /Reddedildi/, 'sahne: toplu islem reddedildi');
  assert.deepEqual(JSON.parse(localStorage.getItem('nomos.recentParties')), [fid('Batı'), fid('Orta'), fid('Doğu')], 'reddedilen secim yazilmaz');
  store.select(null);
});

// ---------------------------------------------------------------- 2.8 alan, cizgi

test('2.8: alan panelinde Renk yerine taraf cipleri: tarafin rengi style.color a kopyalanir, factionId yazilmaz; ozel renk Gelismis altinda', async () => {
  const k = party('Kuzey', { color: '#14b8a6' });
  const area = act('item:create', { item: { type: 'polygon', layerId: L, title: 'Bölge', geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] }, style: { color: '#a52714' } } }).item;
  sync();
  await selectItem(area.id);
  const row = panel().querySelector('[data-field="item.partyColor"]');
  assert.ok(row, 'taraf cipleri');
  assert.equal(row.querySelectorAll('.zm-party-chip[aria-checked="true"]').length, 0, 'ozel renkte hicbiri secili degil');
  assert.ok(panel().querySelector('details[data-field="item.advColor"] button.insp-colorbtn'));
  const labels = panel().querySelectorAll('.insp-label').map((n) => n.textContent);
  assert.ok(!labels.includes('Renk'), `Renk satiri yok: ${labels}`);
  fire(chip(row, k.faction.id), 'click');
  await wait(30);
  assert.equal(item(area.id).style.color, '#14b8a6');
  assert.equal('factionId' in item(area.id), false);
  assert.equal(JSON.parse(localStorage.getItem('nomos.lastStyle')).color, '#14b8a6', 'sonraki cizim de bu renkte');
  await wait(10);
  assert.equal(chip(panel().querySelector('[data-field="item.partyColor"]'), k.faction.id).getAttribute('aria-checked'), 'true');
  store.select(null);
});

// ---------------------------------------------------------------- 2.9 coklu secim

test('2.9: coklu secimde Taraf toplu eylemi items:bulkUpdate { factionId } gonderir; renk etiketi yok (v38); komutanlik atlanir ve bildirilir', async () => {
  const k = party('Kuzey', { color: '#14b8a6' });
  const a = marker({ title: 'A' });
  const b = marker({ title: 'B' });
  const hq = marker({ title: 'Karargâh', factionId: k.faction.id });
  const kid = marker({ title: 'Bağlı', factionId: k.faction.id });
  act('command:create', { itemId: hq.id, level: 'army', members: [kid.id] });
  const line = act('item:create', { item: { type: 'line', layerId: L, title: 'Hat', geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] } } }).item;
  sync();
  const note = act('item:create', { item: { type: 'label', layerId: L, title: 'Not', geometry: { type: 'Point', coordinates: [0, 0] } } }).item;
  sync();
  // saf kural (SPEC-v38 Kisim 2): cizgi tarafin rengini alir, metin atlanir, komutanlik ve bagli birlik atlanir
  const r = MP.partyTargets([a, b, hq, kid, line, note].map((x) => store.rawItem(x.id)), k.faction.id);
  assert.deepEqual(r.ids, [a.id, b.id, line.id]);
  assert.equal(r.held, 0, 'zaten o tarafta olanlar sayilmaz');
  assert.equal(r.skipped, 1, 'yalniz metin');
  const r2 = MP.partyTargets([a, hq, kid].map((x) => store.rawItem(x.id)), '');
  assert.deepEqual([r2.ids, r2.held], [[], 2], 'a zaten tarafsiz; komutanlik ve bagli birlik atlanir');
  // panel: Taraf dugmesi, menu ve gonderilen islem
  store.selectMany([a.id, b.id, line.id]);
  await wait(10);
  const labels = mselEl.querySelectorAll('.zm-msel-btn-label').map((n) => n.textContent);
  assert.ok(labels.includes('Taraf') && !labels.includes('Renk etiketi'), labels.join());
  fire(mselEl.querySelector('[data-msel-key="party"]'), 'click');
  const menu = dom.body.querySelectorAll('.menu-pop').at(-1);
  const rows = menu.querySelectorAll('.menu-label').map((n) => n.textContent);
  assert.deepEqual(rows, ['Tarafsız', 'Kuzey'], 'v38 T3: ciplerle ayni sira, Tarafsiz basta');
  assert.match(menu.textContent, /İkonlar tarafa bağlanır; ok, çizgi ve alan tarafın rengini alır/);
  assert.equal(menu.querySelector('.menu-more'), null, 'v38: Gelismis alt grubu ve renk etiketi satirlari yok');
  net.sent.length = 0;
  fire(menu.querySelectorAll('[role=menuitem]').find((n) => n.textContent.includes('Kuzey')), 'click');
  await wait(20);
  const sent = net.sent.find((x) => x.kind === 'items:bulkUpdate');
  assert.deepEqual(sent.ids, [a.id, b.id, line.id]);
  assert.deepEqual(sent.patch, { factionId: k.faction.id });
  // komutanlik iceren secim: atlanir ve bildirilir
  store.selectMany([a.id, hq.id, kid.id]);
  await wait(10);
  fire(mselEl.querySelector('[data-msel-key="party"]'), 'click');
  const menu2 = dom.body.querySelectorAll('.menu-pop').at(-1);
  net.sent.length = 0;
  fire(menu2.querySelectorAll('[role=menuitem]').find((n) => n.textContent.startsWith('Tarafsız')), 'click');
  await wait(20);
  assert.match(dom.toasts.textContent, /2 komutanlık ya da komutanlığa bağlı birlik atlandı/);
  const sent2 = net.sent.find((x) => x.kind === 'items:bulkUpdate');
  assert.equal(sent2, undefined, 'a zaten tarafsiz; gidecek oge yok');
  store.select(null);
});

test('v38 Kisim 2: yalniz ok ve alan seciminde toplu Taraf: rengi taraftan; Tarafsiz yalniz taraf rengindekini griye; tek islem', async () => {
  const k = party('Kuzey', { color: '#14b8a6' });
  const geo = { type: 'LineString', coordinates: [[0, 0], [1, 1]] };
  const sq = { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]] };
  const arrow = act('item:create', { item: { type: 'arrow', layerId: L, title: 'Ok', geometry: geo, style: { color: '#14b8a6' } } }).item;
  const area = act('item:create', { item: { type: 'polygon', layerId: L, title: 'Alan', geometry: sq, style: { color: '#16a34a', weight: 6 } } }).item;
  sync();
  const raw = () => [arrow, area].map((x) => store.rawItem(x.id));
  const r = MP.partyTargets(raw(), k.faction.id);
  assert.deepEqual([r.ids, r.held, r.skipped], [[area.id], 0, 0], 'ok zaten Kuzey renginde');
  const r0 = MP.partyTargets(raw(), '');
  assert.deepEqual(r0.ids, [arrow.id], 'tarafsiz: yalniz taraf renkli ok; ozel renkli alan kalir');
  store.selectMany([arrow.id, area.id]);
  await wait(10);
  const btn = mselEl.querySelector('[data-msel-key="party"]');
  assert.match(btn.textContent, /Karışık/, 'ok Kuzey, alan ozel renk');
  fire(btn, 'click');
  const menu = dom.body.querySelectorAll('.menu-pop').at(-1);
  const items = menu.querySelectorAll('[role=menuitem]');
  assert.ok(items.every((n) => n.getAttribute('aria-disabled') !== 'true' && !n.disabled), 'ikon olmadan da secilebilir');
  net.sent.length = 0;
  // bu testte toplu taraf da gercek sunucu kuralindan gecer (dosyanin soketi onu yalniz kaydeder)
  const stub = net.answer;
  net.answer = (kind, data) => {
    try {
      const out = applyOp(S, masa, { kind, ...data }, { passHash: HASH }).data;
      sync();
      return out;
    } catch (e) { return { error: e.message }; }
  };
  try {
    fire(items.find((n) => n.textContent.includes('Kuzey')), 'click');
    await wait(20);
  } finally { net.answer = stub; }
  const sent = net.sent.filter((x) => x.kind === 'items:bulkUpdate');
  assert.equal(sent.length, 1, 'tek islem, tek geri al adimi');
  assert.deepEqual(sent[0].patch, { factionId: k.faction.id });
  assert.equal(item(area.id).style.color, '#14b8a6');
  assert.equal(item(area.id).style.weight, 6, 'kalinlik korunur');
  assert.equal('factionId' in item(area.id), false);
  await wait(10);
  assert.match(mselEl.querySelector('[data-msel-key="party"]').textContent, /Kuzey/);
  store.select(null);
});

test('2.9 + v38: katman menusunde "Renk etiketine bagla…" yok; Renkler bolumu (palette.js) yok', () => {
  const layers = read('public/js/panels/layers.js');
  assert.doesNotMatch(layers, /Renk etiketine bağla|Link to a color tag|linkLayerToPalette/);
  assert.ok(!fs.existsSync(new URL('public/js/panels/palette.js', ROOT)), 'palette.js kaldirildi');
});

// ---------------------------------------------------------------- 4.2, 4.5 metinler

test('4.2, 4.5: Ben kimim "Bu girişle eklenen öğeler" (sayi yalniz bu girisi sayar); forces.js delegeyi Taraflar sekmesine yonlendirir', async () => {
  const app = read('public/js/main-app.js');
  assert.match(app, /t\('Bu girişle eklenen öğeler', 'Items added with this sign-in'\)/);
  assert.ok(!app.includes("'Eklediğiniz öğeler'"));
  assert.ok(!app.includes("'Tarafınızın eklediği öğeler'"), 'sayi tarafin butun girislerini kapsamiyor; eski ad yaniltirdi');
  // sayi: yalniz bu profilin ekledigi (mine bayragi ya da createdBy), ayni tarafin oteki girisi sayilmaz
  const { whoAmI } = await import('../../public/js/shell.js');
  const w = whoAmI({ me: { id: 'p1', role: 'delegate', canEdit: true }, items: [{ id: 'a', mine: true }, { id: 'b', createdBy: 'p1' }, { id: 'c', createdBy: 'p2' }, { id: 'd' }] });
  assert.equal(w.mine, 2);
  const forces = read('public/js/panels/forces.js');
  assert.match(forces, /t\('Ordusu olan taraf yok\. Taraflar sekmesinden ekleyin\.', 'No party has an army yet\. Add one in the Parties tab\.'\)/);
  assert.ok(!forces.includes('Savaş sekmesinden ekleyin'));
});

test('yeni metinler iki dilli, em dash ve kivrik tirnak yok, gorunen metinde faction/tur/round yok', () => {
  // inspector.js eski bos deger isaretini (readRow) tasir; yeni satirlari ayrica denetlenir
  for (const rel of ['public/js/icons.js', 'public/js/panels/party-place.js', 'public/js/panels/multisel-panel.js', 'public/js/panels/forces.js', 'public/js/colorpicker.js']) {
    const src = read(rel);
    assert.doesNotMatch(src, /[\u2014\u2018\u2019\u201c\u201d]/, `${rel}: em dash ya da kivrik tirnak`);
    for (const m of src.matchAll(/t\('([^']*)', '([^']*)'/g)) {
      if (!/Taraf|taraf|Gelişmiş|özel renk/.test(m[1])) continue;
      assert.doesNotMatch(`${m[1]} ${m[2]}`, /\bfaction\b|\bround\b|\btur\b/i, `${rel}: ${m[1]}`);
    }
  }
  const insp = read('public/js/panels/inspector.js');
  const from = insp.indexOf('// ---------------------------------------------------------------- taraf (SPEC-v37 2.7, 2.8)');
  assert.ok(from > 0);
  assert.doesNotMatch(insp.slice(from, insp.indexOf('// Gorunum satiri:', from)), /[\u2014\u2018\u2019\u201c\u201d]/);
  const icons = read('public/js/icons.js');
  assert.match(icons, /t\('Gelişmiş: özel renk', 'Advanced: custom color'\)/);
  assert.match(icons, /t\('Taraf ekle…', 'Add a party…'\)/);
});

// ---------------------------------------------------------------- v37 inceleme duzeltmeleri (D6, D14, D15, D16, D20)

test('D6: tarafli liman, sehir ve ekonomik tesis birlik sayilmaz; birlik = tarafli ve (birim, komutanlik, bagli ya da askeri glif)', async () => {
  const UA = await import('../../public/js/unit-actions.js');
  const m = (key, more = {}) => ({ id: key, type: 'marker', factionId: 'f1', icon: { key }, ...more });
  assert.equal(UA.isUnit(m('zm:armor')), true, 'askeri glif, gucu girilmemis ("Birlik koy" piyadesi gibi)');
  assert.equal(UA.isUnit(m('zm:infantry')), true);
  assert.equal(UA.isUnit(m('zm:port')), false, 'tarafli liman');
  assert.equal(UA.isUnit(m('mm:1899')), false, 'tarafli My Maps ignesi');
  assert.equal(UA.isUnit(m('zm:field_hospital', { economy: { owner: 'BWA', kind: 'health' } })), false, 'askeri glifli ekonomik tesis');
  assert.equal(UA.isUnit(m('zm:port', { forces: [{ typeId: 't1', count: 5 }] })), true, 'birimi olan');
  assert.equal(UA.isUnit(m('mm:1899', { command: { level: 'army' } })), true, 'komutanlik');
  assert.equal(UA.isUnit(m('mm:1899', { commandId: 'hq' })), true, 'komutanliga bagli');
  assert.equal(UA.isUnit({ ...m('zm:armor'), factionId: '' }), false, 'tarafsiz');
  assert.equal(UA.isUnit({ ...m('zm:armor'), type: 'polygon' }), false);
  // sahne: Kuzey'in yalniz liman ve haber ikonu, Guney'in bir tanki var
  const k = party('Kuzey', { color: '#14b8a6' });
  const g = party('Güney', { color: '#dc2626' });
  const port = marker({ title: 'Liman', factionId: k.faction.id, icon: { key: 'zm:port', color: '#14b8a6' }, geometry: { type: 'Point', coordinates: [10, 10] } });
  const news = marker({ title: 'Haber', factionId: k.faction.id, icon: { key: 'mm:1899', color: '#14b8a6' }, geometry: { type: 'Point', coordinates: [11, 10] } });
  const tank = marker({ title: 'Tank', factionId: g.faction.id, icon: { key: 'zm:armor', color: '#dc2626' }, geometry: { type: 'Point', coordinates: [12, 10] } });
  sync();
  assert.deepEqual(UA.partiesWithUnits().map((p) => [p.id, p.n]), [[g.faction.id, 1]], 'taraf menusunde yalniz birligi olan taraf');
  const rows = (id) => UA.unitRows({ item: store.rawItem(id) }).map((r) => r.label);
  assert.ok(!rows(port.id).includes('Bu tarafın bütün birliklerini seç'), 'limanda sag tik satiri yok');
  assert.ok(!rows(news.id).includes('Bu tarafın bütün birliklerini seç'), 'haber ikonunda da yok');
  assert.ok(rows(tank.id).includes('Bu tarafın bütün birliklerini seç'));
  // Ctrl+A, taraf secimi ve N gezintisi ayni tanimi kullanir
  const bounds = { getWest: () => -180, getEast: () => 180, getSouth: () => -90, getNorth: () => 90 };
  UA.initUnitActions({ ...C, map: Object.assign(Object.create(map), { getBounds: () => bounds }) });
  store.setTool('select');
  assert.equal(UA.selectVisibleUnits(), true);
  assert.deepEqual(store.selectedItemIds(), [tank.id], 'Ctrl+A: ekrandaki birlikler, liman ve haber yok');
  assert.equal(UA.selectPartyUnits(k.faction.id), false, 'Kuzey in birligi yok');
  assert.match(dom.toasts.textContent, /Bu tarafın haritada birliği yok/);
  store.select(null);
  assert.equal(UA.stepUnit(1), true);
  assert.deepEqual(store.selectedItemIds(), [tank.id], 'N: yalniz birlik');
  assert.equal(UA.stepUnit(1), true);
  assert.deepEqual(store.selectedItemIds(), [tank.id], 'tek birlik: N yine ona doner, limana ve habere gitmez');
  store.select(null);
});

test('D14: isaret araci ipucu Kriz Masasinda taraf der, delegede ve gozuyle bakista demez', async () => {
  const k = party('Kuzey', { color: '#14b8a6' });
  act('profile:update', { id: k.profile.id, patch: { canEdit: true } });
  sync();
  const tool = DR.TOOLS.find((x) => x.key === 'marker');
  assert.match(DR.toolHint(tool), /ikonu ve tarafı seçin/);
  store.setViewAs(k.profile.id);
  assert.doesNotMatch(DR.toolHint(tool), /taraf/i, 'gozuyle bakis');
  store.setViewAs(null);
  viewer = k.profile.id;
  sync();
  assert.equal(store.canAuthor(), true);
  assert.equal(DR.toolHint(tool), 'Haritaya tıklayın, ikonu seçin. Shift+tık son ikonu doğrudan koyar. Esc ile çıkın.');
  assert.doesNotMatch(tool.hintDelegate, /taraf|party/i);
  // aracin acilisi ipucunu bu yoldan yazar
  const hint = new FakeEl('div');
  hint.id = 'map-hint';
  dom.body.append(hint);
  store.setTool('marker');
  await wait(5);
  assert.doesNotMatch(hint.textContent, /taraf/i, 'delegenin gordugu ipucu');
  assert.match(hint.textContent, /ikonu seçin/);
  store.setTool('select');
  viewer = null;
  sync();
  store.setTool('marker');
  await wait(5);
  assert.match(hint.textContent, /ikonu ve tarafı seçin/, 'Kriz Masasi');
  store.setTool('select');
  hint.remove();
});

test('D15: delegenin panelden "Degistir" ile actigi secicide taraf ve "Gelismis: ozel renk" yok, renk kendi rengi', async () => {
  const k = party('Kuzey', { color: '#14b8a6' });
  act('profile:update', { id: k.profile.id, patch: { canEdit: true } });
  const by = S.profiles.find((p) => p.id === k.profile.id);
  const own = applyOp(S, by, { kind: 'item:create', item: { type: 'marker', layerId: L, title: 'Benim', icon: { key: 'zm:armor', color: '#000000' }, geometry: { type: 'Point', coordinates: [5, 5] } } }, { passHash: HASH }).data.item;
  viewer = k.profile.id;
  sync();
  const mine = String(store.raw.me.color).toLowerCase();
  await selectItem(own.id);
  const change = panel().querySelectorAll('button').find((b) => b.textContent === 'Değiştir');
  assert.ok(change, 'Degistir dugmesi');
  fire(change, 'click');
  await wait(10);
  const box = modalBox();
  assert.ok(box.querySelector('.zm-pick-opts'), 'ikon secici acik');
  assert.equal(box.querySelector('.zm-pick-party'), null, 'taraf alani yok');
  assert.ok(box.querySelector('.zm-pick-adv').classList.contains('is-void'), 'ozel renk satiri gorunmez');
  net.sent.length = 0;
  fire(foot('Seç'), 'click');
  await wait(30);
  const up = net.sent.find((x) => x.kind === 'item:update');
  assert.equal(up.patch.icon.color, mine, 'renk me.color');
  viewer = null;
  sync();
  // Kriz Masasi: secici bugunku gibi (Gelismis satiri gorunur)
  const it = marker({ title: 'Masa' });
  sync();
  await selectItem(it.id);
  fire(panel().querySelectorAll('button').find((b) => b.textContent === 'Değiştir'), 'click');
  await wait(10);
  assert.equal(modalBox().querySelector('.zm-pick-adv').classList.contains('is-void'), false);
  fire(foot('Vazgeç'), 'click');
  await wait(5);
  store.select(null);
});

test('D16: telefonda (720 px alti) taraf cipleri ve "Taraf ekle…" en az 44 px', () => {
  const css = read('public/css/icons-io.css');
  const at = css.lastIndexOf('@media (max-width: 720px) {');
  assert.ok(at > 0);
  const block = css.slice(at, css.indexOf('\n}\n', at));
  assert.match(block, /\.zm-party-chip,\n\s*\.zm-party-add \{ min-height: 44px; \}/);
  assert.match(block, /\.zm-party-chips \{ max-height: calc\(3 \* \(44px \+ 6px\)\); \}/, 'uc satir sigar');
});

test('D20: Gelismis renk kartinda renk dugmelerinin ipucu ve erisilebilir adi hex degil, renk adi ya da sira adi', async () => {
  const CP = await import('../../public/js/colorpicker.js');
  const { BASE_SWATCHES } = await import('../../shared/colors.js');
  assert.equal(CP.swatchLabel('#123457', 2), 'Renk 3', 'adsiz renk sira adiyla');
  assert.equal(CP.swatchLabel(BASE_SWATCHES[0].hex.toUpperCase(), 7), BASE_SWATCHES[0].label, 'taban renk kendi adiyla');
  party('Kuzey', { color: '#14b8a6' });
  sync();
  const { pr, box } = openPicker();
  fire(box.querySelector('details.zm-pick-adv button.zm-cf-btn'), 'click');
  await wait(20);
  const sws = dom.body.querySelectorAll('.zm-cf-pop .zm-cf-sw');
  assert.ok(sws.length >= 30, `renk dugmeleri: ${sws.length}`);
  for (const b of sws) {
    assert.doesNotMatch(b.title || '', HEX, 'ipucunda hex yok');
    assert.doesNotMatch(b.getAttribute('aria-label') || '', HEX, 'erisilebilir adda hex yok');
    assert.ok((b.getAttribute('aria-label') || '').length > 0, 'adi var');
  }
  for (const n of dom.body.querySelectorAll('.zm-cf-pop')) n.remove();
  fire(foot('Vazgeç'), 'click');
  assert.equal(await pr, null);
});
