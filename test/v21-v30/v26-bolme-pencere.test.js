// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v26 2: "Birligi bol" penceresinde yerlesim.
// Onizleme sunucunun yazacagi konumlarla ayni (expectSpots), cevre degisince yenilenir, uyarilar iki dilli; "kendi tarafina
// goster" secimi kacinilan ikonlari sunucudaki gibi degistirir. Istekler GERCEK sunucu kurallarindan (server/ops.js) gecer.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { installFakeDom, FakeEl, fire } from '../yardimcilar/v18-panel-sahte-dom.js';

const ROOT = new URL('../../', import.meta.url);
const STUB = {
  './api.js': 'export const op = (...a) => globalThis.__op(...a);',
  './command-actions.js': 'export const revealBlock = (...a) => globalThis.__reveal(...a);',
};
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    if (STUB[specifier] && /(split|merge)-dialog\.js$/.test(context.parentURL || '')) return { url: `data:text/javascript,${encodeURIComponent(STUB[specifier])}`, shortCircuit: true };
    return next(specifier, context);
  },
});
const wait = (ms = 5) => new Promise((r) => { setTimeout(r, ms); });
const { body } = installFakeDom();
globalThis.innerWidth = 1440;
globalThis.innerHeight = 900;
Object.defineProperty(FakeEl.prototype, 'lastElementChild', { get() { const c = this.children; return c[c.length - 1] || null; }, configurable: true });
FakeEl.prototype.click = function click() { if (!this.disabled) fire(this, 'click'); };
FakeEl.prototype.select = function select() {};
globalThis.L = { Marker: class {}, Circle: class {}, DomEvent: { stopPropagation() {} } };
const modalRoot = new FakeEl('div');
modalRoot.id = 'modal-root';
body.append(modalRoot);

const { store } = await import('../../public/js/store.js');
const SD = await import('../../public/js/split-dialog.js');
const { applyOp, newSessionData, makeProfile } = await import('../../server/ops.js');
const { buildFullState } = await import('../../server/realtime.js');
const { filterStateFor } = await import('../../shared/visibility.js');
const { spotsStamp, ringPositions } = await import('../../shared/units-split.js');
const { revealPlan } = await import('../../shared/command.js');
const { setLang } = await import('../../shared/i18n.js');

const HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const LAT = 31;
const dLng = (km) => km / (111.32 * Math.cos((LAT * Math.PI) / 180));
const pt = (lng = 34.75, lat = LAT) => ({ type: 'Point', coordinates: [lng, lat] });
const km = (p, q) => Math.hypot((q[0] - p[0]) * 111.32 * Math.cos((LAT * Math.PI) / 180), (q[1] - p[1]) * 111.32);

let S = null;
let masa = null;
let F1 = '';
let LAYER = '';
let OPEN = '';
let INF = '';
const sent = [];
let beforeOp = null; // istek sunucuya varmadan once (baska bir masanin degisikligi)
const act = (kind, payload = {}, by = masa) => applyOp(S, by, { kind, ...payload }, { passHash: HASH }).data;
const sync = () => { const st = buildFullState(S); store.setState({ ...filterStateFor(st, masa), profiles: st.profiles }); store.connected = true; };
globalThis.__op = async (kind, payload) => {
  sent.push({ kind, ...payload });
  if (beforeOp) { const f = beforeOp; beforeOp = null; f(); }
  const data = act(kind, payload);
  sync();
  return data;
};
let reveal = null;
globalThis.__reveal = () => reveal;

beforeEach(() => {
  while (modalRoot.firstChild) modalRoot.firstChild.remove();
  masa = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: HASH });
  S = newSessionData({ name: 'Deneme', admin: masa });
  store.reset();
  F1 = act('faction:create', { faction: { name: 'Mavi', color: '#2563eb' } }).faction.id;
  LAYER = act('layer:create', { layer: { name: 'Katman', visibility: { mode: 'admin' } } }).layer.id;
  OPEN = act('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).layer.id;
  INF = act('unitType:create', { unitType: { name: 'Asker', category: 'infantry' } }).unitType.id;
  sent.length = 0; beforeOp = null; reveal = null;
  localStorage.removeItem('nomos.splitSizes');
  localStorage.removeItem('nomos.splitPrefs');
  setLang('tr', { reload: false });
});
const unit = (title, lng, more = {}) => {
  const id = act('item:create', { item: { type: 'marker', layerId: LAYER, title, factionId: F1, geometry: pt(lng), icon: { key: 'zm:infantry', color: '#2563eb', echelon: 'division' }, forces: [{ typeId: INF, count: 10000 }], ...more } }).item.id;
  sync();
  return id;
};
const box = () => modalRoot.querySelector('.modal');
const q = (sel) => box().querySelector(sel);
const qa = (sel) => box().querySelectorAll(sel);
const btn = (text) => qa('button').find((b) => b.textContent.includes(text));
const type = (node, value) => { node.value = String(value); fire(node, 'input'); };
const check = (node, on = true) => { node.checked = on; fire(node, 'change'); };
const okBtn = () => q('.modal-foot').querySelectorAll('button')[1];
const errorText = () => { const n = q('.zm-split-error'); return n.hidden ? '' : n.textContent; };
const warnText = () => q('.zm-split-warn').textContent;
// SPEC-v28 1.2: pencere "Esit parcalar, 2" ile acilir; bu testler v26'nin 10 esit parcasini yazar
const openNow = async (id) => { const p = SD.openSplitDialog(id); await wait(40); type(q('[data-split="eq"]'), 10); return { p }; };
const partsOf = (id) => store.raw.items.filter((it) => it.commandId === id);
const spread = (v) => type(q('[data-split="spread"]'), v);

// 3. Tumen 10 parcaya bolunmus, 7. Tumen 23 km doguda
function twoDivisions() {
  const a = unit('3. Tümen', 34.75);
  const b = unit('7. Tümen', Number((34.75 + dLng(23)).toFixed(6)));
  return { a, b };
}

test('2.3, 2.5: kullanicinin ornegi pencereden: 32 x 300 + 1 x 400; uyari iki dilli; sunucu onizlemenin konumlarini yazar', async () => {
  const { a, b } = twoDivisions();
  let { p } = await openNow(a);
  spread(15.5);
  assert.equal(warnText().includes('dışa kaydırıldı'), true, '7. Tümen ilk halkada: 3. Tümenin parcalari kayar');
  okBtn().click();
  assert.equal(await p, true);
  ({ p } = await openNow(b));
  spread(15.5);
  check(q('[data-split-mode="preset"]'));
  type(q('[data-split="per"]'), 300);
  check(q('[data-rest="last"]'));
  assert.equal(q('.zm-split-total').textContent, 'Toplam 10.000 = 10.000');
  assert.match(warnText(), /Parçalar komşu ikonların üstüne düşmesin diye dışa kaydırıldı; en uzak parça merkezden \d+(,\d)? km\./);
  okBtn().click();
  assert.equal(await p, true, 'sunucu reddetmedi, pencere kapandi');
  const last = sent.at(-1);
  assert.match(last.expectSpots, /^[0-9a-f]{8}$/);
  const parts = partsOf(b);
  assert.equal(parts.length, 33);
  assert.equal(last.expectSpots, spotsStamp({ parts }), 'sunucunun yazdigi konumlar onizlemedekiyle ayni');
  const all = store.raw.items.map((it) => it.geometry.coordinates);
  for (const x of parts) for (const y of all) if (x.geometry.coordinates !== y) assert.ok(km(x.geometry.coordinates, y) >= 15.5 * 0.99);
  // Ingilizce
  setLang('en', { reload: false });
  const c = unit('Third', 34.75 + dLng(5));
  ({ p } = await openNow(c));
  spread(15.5);
  assert.match(warnText(), /(moved outward so they do not land on nearby icons|land far from the centre)/);
  btn('Cancel').click();
  assert.equal(await p, false);
});

test('2.3: cevre pencere acikken degisirse onizleme yenilenir; arada degisirse sunucu reddeder, ikinci deneme yazar', async () => {
  const id = unit('Tümen', 34.75);
  const n = act('item:create', { item: { type: 'marker', layerId: LAYER, title: 'Komşu', geometry: pt(36) } }).item.id;
  sync();
  const { p } = await openNow(id);
  spread(15.5);
  assert.equal(warnText().includes('dışa kaydırıldı'), false, 'komsu uzakta');
  // komsu ilk halkanin ilk yerine gelir: pencere yenilenir
  const plain = ringPositions(pt().coordinates, 10, 15.5);
  act('item:update', { id: n, patch: { geometry: pt(...plain[0]) } });
  sync();
  await wait(5);
  assert.equal(warnText().includes('dışa kaydırıldı'), true, 'cevre degisti, uyari geldi');
  // istek giderken komsu bir kez daha tasinir (baska bir masa): sunucu reddeder, pencere acik kalir
  beforeOp = () => { act('item:update', { id: n, patch: { geometry: pt(...plain[4]) } }); };
  okBtn().click();
  await wait(20);
  assert.match(errorText(), /Çevredeki ikonlar bu arada değişti/);
  assert.equal(partsOf(id).length, 0, 'yazilmadi');
  sync();
  await wait(5);
  okBtn().click();
  assert.equal(await p, true);
  const parts = partsOf(id);
  assert.equal(parts.length, 10);
  assert.equal(sent.at(-1).expectSpots, spotsStamp({ parts }));
  for (const x of parts) assert.ok(km(x.geometry.coordinates, plain[4]) >= 15.5 * 0.99);
});

test('2.4, 2.5: herkese acik birligin yanindaki gizli ikondan kacinilmaz; pencere masaya iki dilli soyler', async () => {
  const id = unit('Açık Tümen', 34.75, { layerId: OPEN });
  const plain = ringPositions(pt().coordinates, 10, 15.5);
  act('item:create', { item: { type: 'marker', layerId: LAYER, title: 'Gizli', geometry: pt(...plain[2]) } });
  sync();
  const { p } = await openNow(id);
  spread(15.5);
  assert.match(warnText(), /1 parça, parçaları görecek kişilerin göremediği bir ikonun yanına düşüyor\. Yerleşim o ikondan bilerek kaçmadı; kaçsaydı gizli ikonun yeri belli olurdu\./);
  assert.equal(warnText().includes('dışa kaydırıldı'), false);
  okBtn().click();
  assert.equal(await p, true);
  assert.deepEqual(partsOf(id).map((x) => x.geometry.coordinates), plain, 'konumlar gizli ikon yokmus gibi');
});

test('2.3: "kendi tarafina goster" secimi parcalari gorenleri degistirir; onizleme sunucunun kaynagini kullanir', async () => {
  const ally = makeProfile({ username: 'dost', displayName: 'Dost girişi', role: 'delegate', passHash: HASH });
  S.profiles.push(ally);
  act('faction:update', { id: F1, patch: { parties: { profiles: [ally.id], groups: [] } } });
  const id = unit('Kapalı Tümen', 34.75);
  const plain = ringPositions(pt().coordinates, 10, 15.5);
  // yalniz masanin gordugu komsu: gizli birlik bolunurken engel, tarafa acilinca degil
  act('item:create', { item: { type: 'marker', layerId: LAYER, title: 'Masanın', geometry: pt(...plain[1]) } });
  sync();
  const plan = revealPlan(store.raw, [id], { strength: true });
  assert.equal(plan.changes.length, 1);
  let changed = null;
  reveal = {
    node: new FakeEl('div'),
    value: () => (reveal.on ? { key: plan.key, strength: true } : undefined),
    changes: () => (reveal.on ? plan.changes : []),
    showing: () => reveal.on, state: () => ({}), refresh() {}, on: true,
  };
  globalThis.__reveal = (ids, opts) => { changed = opts && opts.onChange; return reveal; };
  const { p } = await openNow(id);
  spread(15.5);
  assert.equal(typeof changed, 'function', 'secim degisince pencere yenilenir');
  assert.match(warnText(), /göremediği bir ikonun yanına/);
  reveal.on = false;
  changed();
  assert.equal(warnText().includes('göremediği'), false);
  assert.equal(warnText().includes('dışa kaydırıldı'), true, 'yalniz masa gorurken komsudan kacinir');
  reveal.on = true;
  changed();
  okBtn().click();
  assert.equal(await p, true, 'sunucu reddetmedi, pencere kapandi');
  assert.equal(sent.at(-1).reveal.key, plan.key);
  assert.deepEqual(partsOf(id).map((x) => x.geometry.coordinates), plain);
  globalThis.__reveal = () => reveal;
});
