// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v25 1.10, 5.3b, 5.15, 7.3 kol 2: Ozellikler'in
// "Birlikler" bolumu (panels/forces.js). Sinananlar: expectForces damgasi ve kendi yamalarinin kuyrugu, taraf degistirme kapisi,
// "Kendi tarafi guc sayilarini goruyor" satiri, tekli birlik eylem satiri. Sahte DOM; islem sahtedir (islem yanitlari testte).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import { installFakeDom, FakeEl, fire } from '../yardimcilar/v18-panel-sahte-dom.js';

const ROOT = new URL('../../', import.meta.url);
const STUB = {
  '../api.js': 'export const op = (...a) => globalThis.__op(...a);',
  '../command-actions.js': 'export const changeFactionDialog = (...a) => globalThis.__faction(...a);',
};
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    if (STUB[specifier] && /panels\/forces\.js$/.test(context.parentURL || '')) return { url: `data:text/javascript,${encodeURIComponent(STUB[specifier])}`, shortCircuit: true };
    return next(specifier, context);
  },
});
const wait = (ms = 5) => new Promise((r) => { setTimeout(r, ms); });
installFakeDom();
globalThis.innerWidth = 1440;
globalThis.innerHeight = 900;
FakeEl.prototype.click = function click() { fire(this, 'click'); };
Object.defineProperty(FakeEl.prototype, 'options', { get() { return this.querySelectorAll('option'); }, configurable: true });
globalThis.L = { Marker: class {}, Circle: class {}, DomEvent: { stopPropagation() {} } };

const { store } = await import('../../public/js/store.js');
const F = await import('../../public/js/panels/forces.js');
const UA = await import('../../public/js/unit-actions.js');
const ui = await import('../../public/js/ui.js');
const { forcesStamp } = await import('../../shared/units-split.js');

const ADMIN = { id: 'p_admin', role: 'admin', username: 'km', displayName: 'Kriz Masası', groupIds: [] };
const TYPES = [{ id: 't_p', name: 'Piyade', category: 'infantry', scores: {}, multiplier: 1 }, { id: 't_t', name: 'Tank', category: 'tank', scores: {}, multiplier: 1 }];
const item = (more = {}) => ({ id: 'a', layerId: 'l', type: 'marker', title: 'A', icon: { key: 'zm:infantry' }, geometry: { type: 'Point', coordinates: [1, 1] }, visibility: { mode: 'inherit' }, factionId: 'f1', forces: [{ typeId: 't_p', count: 10 }, { typeId: 't_t', count: 4 }], ...more });
let sent = [];
let answers = [];
globalThis.__op = async (kind, data) => {
  sent.push({ kind, ...data });
  const a = answers.shift();
  if (a && a.gate) await a.gate;
  if (a && a.fail) throw new Error(a.fail);
  const next = { ...store.rawItem('a'), ...(data.patch || {}) };
  if (!a || !a.noPatch) store.applyPatch({ items: { upsert: [next] } });
  return { item: a && a.item ? a.item : next };
};
let factionAnswer = null;
globalThis.__faction = async (...a) => { factionCalls.push(a); return factionAnswer; };
const factionCalls = [];
const ctl = {}; // alan -> onChange
const hSent = [];
const h = {
  fieldRow: (text, node) => ui.el('div', {}, text, node), readRow: (a, b) => ui.el('div', {}, a, b), section: (text, ...n) => ui.el('div', {}, text, ...n),
  selectControl: (f, o, v, fn) => { ctl[f] = fn; const s = ui.el('select', { dataset: { field: f } }); s.value = v; return s; },
  numberControl: (f, v, fn) => { ctl[f] = fn; const n = ui.el('input', { dataset: { field: f } }); n.value = String(v); return n; },
  checkControl: (f, v, text, fn) => { ctl[f] = fn; return ui.el('label', { dataset: { field: f } }, text); },
  liveItem: (id) => store.rawItem(id), noteChange() {}, focusNext() {},
  sendItem: async (id, patch) => { hSent.push({ id, patch }); return {}; },
};
function fresh(more = {}) {
  store.reset();
  store.setState({
    session: { id: 's', rev: 1 }, me: ADMIN, profiles: [ADMIN, { id: 'p_1', role: 'delegate', username: 'x', displayName: 'Mavi girişi', groupIds: [] }], groups: [{ id: 'g_1', name: 'Mavi kabinesi' }],
    layers: [{ id: 'l', name: 'L', order: 0, visibility: { mode: 'public' } }], items: [item(more)], countries: {}, palette: [],
    factions: [{ id: 'f1', name: 'Mavi', color: '#112233' }, { id: 'f2', name: 'Kırmızı', color: '#445566' }], unitTypes: TYPES, relations: {},
  });
  store.connected = true;
  sent = []; answers = []; hSent.length = 0; factionCalls.length = 0; factionAnswer = null;
}
const model = () => ({ item: store.rawItem('a'), fullAdmin: true });
const build = () => F.forcesSection(model(), h);

test('1.10: birlik yamasi expectForces tasir: gonderilen andaki dizinin damgasi', async () => {
  fresh();
  build();
  ctl['forces.0.count'](12);
  await wait();
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0], { kind: 'item:update', id: 'a', patch: { forces: [{ typeId: 't_p', count: 12 }, { typeId: 't_t', count: 4 }] }, expectForces: forcesStamp([{ typeId: 't_p', count: 10 }, { typeId: 't_t', count: 4 }]) });
  assert.deepEqual(hSent, []);
});

test('1.10: art arda yazim kuyruga girer; ikincisi birincinin yanitindaki diziden kurulur ve onunla damgalanir', async () => {
  fresh();
  build();
  let open;
  const after = item({ forces: [{ typeId: 't_p', count: 12 }, { typeId: 't_t', count: 4 }] });
  answers = [{ gate: new Promise((r) => { open = r; }), noPatch: true, item: after }];
  ctl['forces.0.count'](12);
  ctl['forces.1.count'](7);
  await wait();
  assert.equal(sent.length, 1, 'ilki donmeden ikincisi gitmez');
  open();
  await wait();
  assert.deepEqual(sent[1].patch.forces, [{ typeId: 't_p', count: 12 }, { typeId: 't_t', count: 7 }], 'birincinin yazdigi korunur');
  assert.equal(sent[1].expectForces, forcesStamp(after.forces));
});

test('1.10: kuyruktaki yazim satiri turuyle bulur; silinen satirin ikinci tiki baskasini silmez', async () => {
  fresh();
  const det = build();
  const buttons = det.querySelectorAll('button').filter((b) => b.dataset.field === 'forces.0.remove');
  assert.equal(buttons.length, 1);
  let open;
  answers = [{ gate: new Promise((r) => { open = r; }) }];
  buttons[0].click();
  buttons[0].click();
  open();
  await wait();
  assert.deepEqual(store.rawItem('a').forces, [{ typeId: 't_t', count: 4 }]);
  assert.equal(sent.length, 1, 'yapacak isi kalmayan yazim gonderilmez');
});

test('1.10: reddedilen yazim kuyrugu tikamaz; sonraki guncel diziden kurulur', async () => {
  fresh();
  build();
  answers = [{ fail: 'Birlik bu arada değişti' }];
  const orig = console.error;
  console.error = () => {};
  try {
    ctl['forces.0.count'](12);
    ctl['forces.1.count'](7);
    await wait();
  } finally { console.error = orig; }
  assert.equal(sent.length, 2);
  assert.deepEqual(sent[1].patch.forces, [{ typeId: 't_p', count: 10 }, { typeId: 't_t', count: 7 }]);
  assert.equal(sent[1].expectForces, forcesStamp(item().forces));
});

test('1.10: hava grubu ve tur degisimi de damgali gider; birlik disi alan damgasiz (bugunku yol)', async () => {
  fresh({ forces: [{ typeId: 't_c', count: 1 }] });
  store.applyPatch({ unitTypes: { upsert: [{ id: 't_c', name: 'Uçak gemisi', category: 'carrier', airWingMax: 40, scores: {}, multiplier: 1 }, { id: 't_f', name: 'Jet', category: 'fighter', scores: {}, multiplier: 1 }] } });
  const det = build();
  const add = det.querySelectorAll('select').find((s) => s.dataset.field === 'forces.wing.t_c.add');
  add.value = 't_f';
  fire(add, 'change');
  fire(add, 'blur');
  await wait();
  assert.deepEqual(sent[0].patch.forces, [{ typeId: 't_c', count: 1, embarked: [{ typeId: 't_f', count: 1 }] }]);
  assert.equal(sent[0].expectForces, forcesStamp([{ typeId: 't_c', count: 1 }]));
  F.forcesStateSection(model(), h);
  ctl.shaken(true);
  assert.deepEqual(hSent, [{ id: 'a', patch: { shaken: true } }]);
});

// SPEC-v37 2.7: taraf secimi Birlikler bolumunden Gorunum satirindaki Taraf ciplerine tasindi; ikisi de applyFaction yolundan
test('5.15: taraf secimi once kol 3 penceresine sorar; null ise bugunku yol, true ya da false ise item:update gitmez', async () => {
  fresh();
  build();
  await F.applyFaction('a', 'f2', h);
  await wait();
  assert.deepEqual(factionCalls, [['a', 'f2']]);
  assert.equal(hSent[0].patch.factionId, 'f2');
  assert.equal(hSent[0].patch.icon.color, '#445566');
  hSent.length = 0;
  for (const v of [true, false]) {
    factionAnswer = v;
    await F.applyFaction('a', 'f2', h);
    await wait();
  }
  assert.deepEqual(hSent, []);
});

test('5.15: vazgecilen taraf seciminde applyFaction false doner (cagiran secimi eski tarafa dondurur); Birlikler bolumunde taraf listesi yok', async () => {
  fresh();
  const det = build();
  assert.equal(det.querySelectorAll('select').find((s) => s.dataset.field === 'factionId'), undefined, 'ikinci taraf listesi kalkti (SPEC-v37 2.7)');
  factionAnswer = false;
  assert.equal(await F.applyFaction('a', 'f2', h), false);
  await wait();
  assert.deepEqual(hSent, []);
});

test('5.3b: gizli listede forcesFor varsa "Kendi tarafı güç sayılarını görüyor" satiri adlarla; Kaldir yalniz forcesFor: null yollar', async () => {
  fresh({ forcesHidden: true, forcesFor: { profiles: ['p_1'], groups: ['g_1'] } });
  const det = F.forcesStateSection(model(), h);
  const row = det.querySelector('.war-forces-for');
  assert.ok(row.textContent.includes('Kendi tarafı güç sayılarını görüyor'));
  assert.ok(row.textContent.includes('Mavi girişi') && row.textContent.includes('Mavi kabinesi (grup)'));
  const btn = row.querySelectorAll('button').find((b) => b.textContent === 'Kaldır');
  btn.click();
  await wait();
  assert.deepEqual(hSent, [{ id: 'a', patch: { forcesFor: null } }]);
  fresh({ forcesHidden: true });
  assert.equal(F.forcesStateSection(model(), h).querySelector('.war-forces-for'), null);
  fresh({ forcesFor: { profiles: ['p_1'], groups: [] } });
  assert.equal(F.forcesStateSection(model(), h).querySelector('.war-forces-for'), null, 'liste acikken satir yok');
});

test('7.3: dort sayinin altinda tek satir eylem; delegede ve birliksiz ikonda yok', () => {
  fresh();
  UA.initUnitActions({ store, map: null, ui: { ...ui, toast() {} }, op: async () => ({}) });
  const bar = F.forceStatsBar(model());
  assert.ok(bar.querySelector('.war-force-strip'));
  const acts = bar.querySelector('.zm-unit-row');
  assert.deepEqual(acts.querySelectorAll('.zm-unit-btn-label').map((n) => n.textContent), ['Birliği böl', 'İkiye böl'], 'SPEC-v28 1.1: kucuk Ikiye bol dugmesi bolmenin yaninda');
  assert.ok(acts.querySelector('[data-msel-key="unit-split-half"]').classList.contains('zm-unit-btn-small'));
  assert.equal(bar.children.indexOf(acts) > bar.children.indexOf(bar.querySelector('.war-force-strip')), true);
  assert.equal(F.forceStatsBar({ item: store.rawItem('a'), fullAdmin: false }), null);
  assert.equal(F.forceStatsBar({ item: { ...store.rawItem('a'), forces: [] }, fullAdmin: true }), null);
});

test('kaynak: forces.js butun birlik yamalarini tek kapidan yollar', () => {
  const src = fs.readFileSync(new URL('public/js/panels/forces.js', ROOT), 'utf8');
  assert.equal(src.includes('\r'), false);
  assert.equal(/sendItem\(id, \{ forces:/.test(src), false);
  assert.equal((src.match(/expectForces/g) || []).length >= 1, true);
});
