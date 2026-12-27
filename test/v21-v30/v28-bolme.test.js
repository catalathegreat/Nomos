// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v28 1-2 (kol A): "Birligi bol" penceresinin iki katli
// duzeni, kipler, "Ikiye bol" hizli yolu, haritada hayalet onizleme, bildirimde "Geri al", birlestirme penceresinin iki kati.
// 8.12: ayni girdide v27 penceresiyle (test/fixtures/v27-bolme, 4929882'deki dosyalar) bayt bayt ayni istek. Istekler GERCEK sunucu
// kurallarindan (server/ops.js applyOp) gecer. Sayilar oyun puanidir.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import { installFakeDom, FakeEl, fire } from '../yardimcilar/v18-panel-sahte-dom.js';

const ROOT = new URL('../../', import.meta.url);
const FIX = new URL('../fixtures/v27-bolme/', import.meta.url).href;
const STUB = {
  './api.js': 'export const op = (...a) => globalThis.__op(...a);',
  './command-actions.js': 'export const revealBlock = (...a) => globalThis.__reveal(...a);',
  './undo.js': 'export const runHistory = (...a) => globalThis.__history(...a);',
};
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    const parent = context.parentURL || '';
    if (STUB[specifier] && /(split|merge)-dialog\.js$/.test(parent)) return { url: `data:text/javascript,${encodeURIComponent(STUB[specifier])}`, shortCircuit: true };
    // v27 kopyasi bugunku modulleri (ayni store) kullanir
    if (parent.startsWith(FIX) && specifier.startsWith('./')) return next(new URL(specifier, new URL('public/js/', ROOT)).href, context);
    return next(specifier, context);
  },
});
const wait = (ms = 5) => new Promise((r) => { setTimeout(r, ms); });
const { body, toasts } = installFakeDom();
const docKeys = [];
document.addEventListener = (ev, fn) => { if (ev === 'keydown') docKeys.push(fn); };
document.removeEventListener = (ev, fn) => { const i = docKeys.indexOf(fn); if (i >= 0) docKeys.splice(i, 1); };
globalThis.innerWidth = 1440;
globalThis.innerHeight = 900;
Object.defineProperty(FakeEl.prototype, 'lastElementChild', { get() { const c = this.children; return c[c.length - 1] || null; }, configurable: true });
FakeEl.prototype.click = function click() { if (!this.disabled) fire(this, 'click'); };
FakeEl.prototype.select = function select() {};
// Tarayicida replaceChildren(null) "null" metni yazar; sahte DOM bunu sessizce atliyordu (1366 ekran goruntusunde yakalandi)
const replaceChildren0 = FakeEl.prototype.replaceChildren;
FakeEl.prototype.replaceChildren = function replaceChildren(...nodes) {
  if (nodes.some((n) => n === null || n === undefined)) throw new Error(`replaceChildren: bos cocuk (${this.className})`);
  return replaceChildren0.apply(this, nodes);
};
// Hayalet katmani icin kucuk sahte Leaflet
globalThis.L = {
  Marker: class {}, Circle: class {}, DomEvent: { stopPropagation() {} },
  layerGroup: () => ({ layers: [], on: false, addLayer(l) { this.layers.push(l); return this; }, addTo(m) { this.on = true; m.groups.push(this); return this; }, remove() { this.on = false; return this; } }),
  marker: (at, opts) => ({ at, opts }),
  divIcon: (o) => o,
};
const fakeMap = { groups: [], panes: {}, getPane(n) { return this.panes[n] || null; }, createPane(n) { this.panes[n] = { style: {} }; return this.panes[n]; } };
const ghostsOn = () => fakeMap.groups.filter((g) => g.on);
const modalRoot = new FakeEl('div');
modalRoot.id = 'modal-root';
body.append(modalRoot);

const { store } = await import('../../public/js/store.js');
const SD = await import('../../public/js/split-dialog.js');
const MD = await import('../../public/js/merge-dialog.js');
const G = await import('../../public/js/split-ghost.js');
const OLD = await import('../fixtures/v27-bolme/split-dialog.js');
const OLDM = await import('../fixtures/v27-bolme/merge-dialog.js');
const { applyOp, newSessionData, makeProfile } = await import('../../server/ops.js');
const { buildFullState } = await import('../../server/realtime.js');
const { filterStateFor } = await import('../../shared/visibility.js');
const { setLang } = await import('../../shared/i18n.js');
G.useGhostMap(fakeMap);

const HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const pt = (lng = 35.5, lat = 33.9) => ({ type: 'Point', coordinates: [lng, lat] });

let S = null;
let masa = null;
let F1 = '';
let LAYER = '';
let OPEN = '';
let T = {};
const sent = [];
let hold = false; // true: sunucu reddeder, hicbir sey yazilmaz (iki pencerenin istegini karsilastirmak icin)
const history = [];
const act = (kind, payload = {}, by = masa) => applyOp(S, by, { kind, ...payload }, { passHash: HASH }).data;
const sync = () => { const st = buildFullState(S); store.setState({ ...filterStateFor(st, masa), profiles: st.profiles }); store.connected = true; };
globalThis.__op = async (kind, payload) => {
  sent.push(JSON.stringify({ kind, ...payload }));
  if (hold) throw new Error('tutuldu');
  const data = act(kind, payload);
  sync();
  return data;
};
let reveal = null;
globalThis.__reveal = () => reveal;
globalThis.__history = async (dir) => { history.push(dir); };

beforeEach(() => {
  while (modalRoot.firstChild) modalRoot.firstChild.remove();
  while (toasts.firstChild) toasts.firstChild.remove();
  masa = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: HASH });
  S = newSessionData({ name: 'Deneme', admin: masa });
  store.reset();
  F1 = act('faction:create', { faction: { name: 'Mavi', color: '#2563eb' } }).faction.id;
  LAYER = act('layer:create', { layer: { name: 'Katman', visibility: { mode: 'admin' } } }).layer.id;
  OPEN = act('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).layer.id;
  T = {};
  for (const [name, category] of [['Asker', 'infantry'], ['Tank', 'tank'], ['Obüs', 'artillery'], ['Karargâh', 'hq']]) {
    T[name] = act('unitType:create', { unitType: { name, category } }).unitType.id;
  }
  sent.length = 0; hold = false; reveal = null; history.length = 0; fakeMap.groups.length = 0;
  for (const k of ['nomos.splitSizes', 'nomos.splitPrefs', 'nomos.mergePrefs']) localStorage.removeItem(k);
  setLang('tr', { reload: false });
});
// kapanis (kod T1): bir test dusup pencere acik kalirsa sonraki testlere tasinmaz; acik pencere "Vazgec" ile kapanir
afterEach(() => {
  const m = modalRoot.querySelector('.modal');
  if (!m) return;
  const c = m.querySelectorAll('button').find((b) => b.textContent.includes('Vazgeç'));
  if (c) c.click();
});
const unit = (title, forces, more = {}) => {
  const id = act('item:create', { item: { type: 'marker', layerId: LAYER, title, factionId: F1, geometry: pt(), icon: { key: 'zm:infantry', color: '#2563eb' }, forces: forces.map(([k, count]) => ({ typeId: T[k], count })), ...more } }).item.id;
  sync();
  return id;
};
const raw = (id) => store.rawItem(id);
const box = () => modalRoot.querySelector('.modal');
const q = (sel) => box().querySelector(sel);
const qa = (sel) => box().querySelectorAll(sel);
const btn = (text) => qa('button').find((b) => b.textContent.includes(text));
const type = (node, value) => { node.value = String(value); fire(node, 'input'); };
const choose = (node, value) => { node.value = value; fire(node, 'change'); };
const check = (node, on = true) => { node.checked = on; fire(node, 'change'); };
const okBtn = () => q('.modal-foot').querySelectorAll('button')[1];
const errorText = () => { const n = q('.zm-split-error'); return n.hidden ? '' : n.textContent; };
const total = (it) => (it.forces || []).reduce((n, x) => n + x.count, 0);
// Doner: { p } (dogrudan p donulse async islev pencerenin kapanmasini beklerdi)
const openWith = async (fn, id, ...rest) => { const p = fn(id, ...rest); await wait(40); return { p }; };
const mode = (m) => check(q(`[data-split-mode="${m}"]`));
const eqParts = (n) => type(q('[data-split="eq"]'), n);
const perPart = (n) => { mode('preset'); type(q('[data-split="per"]'), n); };
const inFirst = (sel) => { const n = q(sel); return !!n && !!n.closest('.zm-split-first') && !n.closest('.zm-split-more'); };
const inSec = (sel, key) => { const n = q(sel); return !!n && !!n.closest(`details[data-sec="${key}"]`) && !!n.closest('.zm-split-more'); };
const pressKey = (key, extra = {}) => { for (const fn of [...docKeys]) fn({ key, defaultPrevented: false, preventDefault() {}, ...extra }); };

// ---------------------------------------------------------------- 8.12: v27 ile bayt bayt ayni istek

async function capture(fn, id, steps) {
  hold = true;
  localStorage.removeItem('nomos.splitPrefs'); // ayni girdi: onceki secim hatirlanmasin
  const { p } = await openWith(fn, id);
  const before = sent.length;
  steps();
  okBtn().click();
  await wait(10);
  const out = sent.slice(before);
  btn('Vazgeç').click();
  await p;
  hold = false;
  assert.equal(out.length, 1, 'tek istek');
  return out[0];
}

test('8.12: ayni bolme plani icin v27 ve v28 pencereleri bayt bayt ayni istegi yollar', async () => {
  const id = unit('Tümen', [['Asker', 10000], ['Tank', 300], ['Karargâh', 12]]);
  const oldEq = () => { type(q('[data-split="eq"]'), q('[data-split="eq"]').value); btn('eşit parça').click(); };
  const plans = [
    ['10 esit, komutanlik', () => {}, () => eqParts(10)],
    ['ikiye, parcalardan biri', () => { type(q('[data-split="eq"]'), 2); oldEq(); check(q('[data-keep="first"]')); }, () => check(q('[data-keep="first"]'))],
    ['parca basina 300, kalan son parcaya', () => { type(q('[data-split="per"]'), 300); btn('Parça başına').click(); check(q('[data-rest="last"]')); },
      () => { perPart(300); check(q('[data-rest="last"]')); }],
    ['hazir boy Alay', () => q('[data-preset="regiment"]').click(), () => { mode('preset'); q('[data-preset="regiment"]').click(); }],
    ['ture gore', () => q('.zm-split-bytype').click(), () => mode('bytype')],
    ['ozel plan: 5 x 1000 + 10 x 300 + 1 x 2000', () => {
      type(q('[data-split="eq"]'), 5); oldEq();
      choose(q('[data-row="0"][data-col="mode"]'), 'number'); type(q('[data-row="0"][data-col="value"]'), 1000);
      btn('Satır ekle').click(); type(q('[data-row="1"][data-col="count"]'), 10); choose(q('[data-row="1"][data-col="mode"]'), 'number'); type(q('[data-row="1"][data-col="value"]'), 300);
      btn('Satır ekle').click(); choose(q('[data-row="2"][data-col="mode"]'), 'number'); type(q('[data-row="2"][data-col="value"]'), 2000);
    }, () => {
      eqParts(5); mode('custom');
      choose(q('[data-row="0"][data-col="mode"]'), 'number'); type(q('[data-row="0"][data-col="value"]'), 1000);
      btn('Satır ekle').click(); type(q('[data-row="1"][data-col="count"]'), 10); choose(q('[data-row="1"][data-col="mode"]'), 'number'); type(q('[data-row="1"][data-col="value"]'), 300);
      btn('Satır ekle').click(); choose(q('[data-row="2"][data-col="mode"]'), 'number'); type(q('[data-row="2"][data-col="value"]'), 2000);
    }],
    ['birlik olarak kalsin, sayiyla', () => {
      check(q('[data-keep="unit"]')); choose(q('[data-row="0"][data-col="mode"]'), 'number'); type(q('[data-row="0"][data-col="count"]'), 3); type(q('[data-row="0"][data-col="value"]'), 2000);
    }, () => {
      check(q('[data-keep="unit"]')); mode('custom'); choose(q('[data-row="0"][data-col="mode"]'), 'number'); type(q('[data-row="0"][data-col="count"]'), 3); type(q('[data-row="0"][data-col="value"]'), 2000);
    }],
    ['komutanlik adi, ozel seviye, karargah dagitilir, uzaklik', () => {
      type(q('[data-split="eq"]'), 4); oldEq();
      type(q('[data-split="mainTitle"]'), 'Görev Kuvveti'); choose(q('[data-split="level"]'), 'custom'); type(q('[data-split="levelText"]'), 'Özel kuvvet');
      check(q('[data-split="keepHq"]'), false); type(q('[data-split="spread"]'), 15.5);
    }, () => {
      eqParts(4);
      type(q('[data-split="mainTitle"]'), 'Görev Kuvveti'); choose(q('[data-split="level"]'), 'custom'); type(q('[data-split="levelText"]'), 'Özel kuvvet');
      check(q('[data-split="keepHq"]'), false); type(q('[data-split="spread"]'), 15.5);
    }],
  ];
  for (const [name, oldSteps, newSteps] of plans) {
    const a = await capture(OLD.openSplitDialog, id, oldSteps);
    const b = await capture(SD.openSplitDialog, id, newSteps);
    assert.equal(b, a, name);
  }
  assert.equal(raw(id).forces.length, 3, 'hicbir sey yazilmadi');
});

test('8.12, 1.1: "Ikiye bol" hizli yolu v27 penceresinde "2 esit, ilk parca yerini alsin" ile ayni istegi yollar', async () => {
  const id = unit('Alay', [['Asker', 1000], ['Tank', 31]]);
  const a = await capture(OLD.openSplitDialog, id, () => { type(q('[data-split="eq"]'), 2); btn('eşit parça').click(); check(q('[data-keep="first"]')); });
  hold = true;
  assert.equal(await SD.splitInHalf(id), false, 'sunucu reddetti');
  hold = false;
  assert.equal(sent.at(-1), a);
  assert.equal(modalRoot.children.length, 0, 'pencere acilmadi');
});

test('8.12: ayni birlestirme secimleri icin v27 ve v28 pencereleri bayt bayt ayni istegi yollar', async () => {
  const foe = makeProfile({ username: 'dusman', displayName: 'Düşman', role: 'delegate', passHash: HASH });
  S.profiles.push(foe);
  const a = unit('A', [['Asker', 100]], { forcesHidden: true });
  const b = unit('B', [['Asker', 50], ['Tank', 4]], { visibility: { mode: 'custom', allowedProfiles: [foe.id], allowedGroups: [] } });
  const c = unit('C', [['Obüs', 7]]);
  const steps = () => {
    check(q(`[data-into="${b}"]`));
    type(q('[data-merge="title"]'), 'Birleşik');
    check(q('[data-merge="hidden"]'), false);
    const ex = q('[data-merge="expose"]');
    if (ex) check(ex);
  };
  const capM = async (fn, pre = () => {}) => {
    hold = true;
    const { p } = await openWith(fn, [a, b, c]);
    const before = sent.length;
    pre();
    steps();
    okBtn().click();
    await wait(10);
    const out = sent.slice(before);
    btn('Vazgeç').click();
    await p;
    hold = false;
    return out;
  };
  const x = await capM(OLDM.openMergeDialog);
  const y = await capM(MD.openMergeDialog);
  assert.equal(x.length, 1);
  assert.deepEqual(y, x);
  assert.match(x[0], /"expose":"[0-9a-f]{8}"/, 'onay ozeti de ayni');
  const common = () => check(q('[data-vis="common"]'));
  const xc = await capM(OLDM.openMergeDialog, common);
  const yc = await capM(MD.openMergeDialog, common);
  assert.deepEqual(yc, xc, 'ortak gorunurluk');
});

// ---------------------------------------------------------------- 1.9: hicbir denetim kaybolmaz

test('1.9: eslesme tablosundaki her denetim yeni yerinde (birinci kat, kip ya da ikinci kat bolumu)', async () => {
  const foe = makeProfile({ username: 'dusman', displayName: 'Düşman', role: 'delegate', passHash: HASH });
  S.profiles.push(foe);
  const id = unit('Karma', [['Asker', 9000], ['Tank', 400], ['Obüs', 52], ['Karargâh', 12]], { layerId: OPEN });
  reveal = { node: Object.assign(new FakeEl('div'), { className: 'ozel-goster' }), value: () => undefined };
  const { p } = await openWith(SD.openSplitDialog, id);
  // 1 Not satiri: basin altinda
  assert.equal(q('.zm-split-head').nextSibling, q('.zm-split-note'));
  // 2 Bas ve yongalar
  assert.ok(inFirst('.zm-split-head .zm-split-chips'));
  assert.equal(qa('.zm-split-chip').length, 4);
  // 3-4 Esit parcalar, "Kac parca?" (canli)
  assert.ok(inFirst('[data-pane="equal"] [data-split="eq"]'));
  assert.equal(q('[data-split-mode="equal"]').checked, true);
  eqParts(3);
  assert.equal(q('[data-row="0"][data-col="count"]').value, '3', 'yazdikca tablo');
  // 5-7 Hazir boy: kutu ve alti yonga
  assert.ok(inFirst('[data-pane="preset"] [data-split="per"]'));
  assert.equal(q('[data-pane="preset"]').querySelectorAll('[data-preset]').length, 6);
  // 8 Hazir boylari duzenle
  assert.equal(qa('details[data-sec="sizes"] [data-size]').length, 6);
  assert.ok(inSec('[data-size="regiment"]', 'sizes'));
  assert.ok(q('details[data-sec="sizes"]').querySelectorAll('button').some((b) => b.textContent === 'Varsayılana dön'));
  // 9-10 Ture gore ve tur adi kutusu (ad guvenli degilken)
  assert.ok(inFirst('[data-split-mode="bytype"]'));
  mode('bytype');
  assert.ok(inFirst('[data-pane="bytype"] [data-split="typeNames"]'));
  assert.equal(q('[data-split="typeNames"]').closest('label').hidden, false);
  assert.deepEqual(q('.zm-split-typelist').querySelectorAll('li').map((n) => n.textContent), ['Asker 9.000 → 1 birlik', 'Tank 400 → 1 birlik', 'Obüs 52 → 1 birlik']);
  // 11-19 Ozel plan: tam tablo
  mode('custom');
  for (const col of ['count', 'pattern', 'mode', 'echelon']) assert.ok(inFirst(`[data-pane="custom"] [data-row="0"][data-col="${col}"]`), col);
  choose(q('[data-row="0"][data-col="mode"]'), 'number');
  assert.ok(inFirst('[data-pane="custom"] [data-row="0"][data-col="value"]'));
  for (const sel of ['.zm-split-out', '.zm-split-apart', '.zm-split-del', '.zm-split-add']) assert.ok(inFirst(`[data-pane="custom"] ${sel}`), sel);
  // 12, 15 basit kiplerde ad kalibi ve rozet ikinci katta
  mode('equal');
  assert.ok(inSec('[data-split="pattern"]', 'names'));
  assert.ok(inSec('[data-split="echelon"]', 'names'));
  assert.equal(q('details[data-sec="names"]').hidden, false);
  // 20 Kalan: ikinci kat ve birinci katta ozet
  perPart(1000);
  assert.ok(inSec('fieldset.zm-split-rest [data-rest="extra"]', 'rest'));
  assert.ok(inFirst('.zm-split-restsum'));
  assert.equal(q('.zm-split-restsum').hidden, false);
  // 21 Ana ikon birinci katta
  for (const k of ['command', 'unit', 'first']) assert.ok(inFirst(`.zm-split-main [data-keep="${k}"]`), k);
  // 22-26 Komutanlik alanlari ikinci katta, ozeti birinci katta
  for (const f of ['mainTitle', 'level', 'levelText', 'keepHq']) assert.ok(inSec(`[data-split="${f}"]`, 'command'), f);
  assert.ok(inSec('.ozel-goster', 'command'), 'kendi tarafina goster blogu');
  assert.ok(inFirst('.zm-split-cmdsum'));
  // 27 Uzaklik
  assert.ok(inSec('[data-split="spread"]', 'place'));
  // 28, 31, 32 Onizleme, cumle, toplam birinci katta
  for (const sel of ['.zm-split-groups', '.zm-split-sentence', '.zm-split-total', '.zm-split-mapline', '.zm-split-strip']) assert.ok(inFirst(`.zm-split-preview ${sel}`), sel);
  // 29 Ayrinti: Parca x tur tablosu
  assert.ok(inSec('.zm-split-table', 'detail'));
  // 30 Uyarilar: sayi ve ilk uyari birinci katta, tam liste ayni yerde acilir
  choose(q('[data-split="echelon"]'), 'regiment');
  assert.ok(qa('.zm-split-warn li').length >= 2, q('.zm-split-warn').textContent);
  assert.ok(inFirst('.zm-split-warnhead'));
  assert.match(q('.zm-split-warnhead').textContent, /^\d+ not: .+Tümünü göster$/);
  assert.equal(q('.zm-split-warn').hidden, true);
  q('.zm-split-warnall').click();
  assert.equal(q('.zm-split-warn').hidden, false);
  assert.equal(q('.zm-split-warnall').getAttribute('aria-expanded'), 'true');
  // 33-34 Hata alanin yaninda ve onizlemede, karargah duzeltmesi
  eqParts(20000);
  assert.ok(inFirst('.zm-split-preview .zm-split-error'));
  assert.equal(q('[data-split="eq"]').getAttribute('aria-invalid'), 'true');
  assert.equal(q('.zm-split-ferr').hidden, false);
  assert.ok(inFirst('.zm-split-preview .zm-split-hqfix'));
  // 35 Vazgec, birincil, kapat
  assert.deepEqual(q('.modal-foot').querySelectorAll('button').map((b) => b.textContent), ['Vazgeç', 'Böl']);
  assert.ok(q('.modal-head .icon-btn'));
  btn('Vazgeç').click();
  await p;
});

test('1.2, 1.5: segmentli secimler radiogroup; ilk odak "Kac parca?"; Shift ile oklar ve eksi/arti 10, duz 1; Enter gonderir', async () => {
  const id = unit('Tümen', [['Asker', 10000]]);
  const { p } = await openWith(SD.openSplitDialog, id);
  assert.equal(qa('.zm-seg[role="radiogroup"]').length, 2);
  assert.equal(document.activeElement, q('[data-split="eq"]'));
  assert.equal(q('[data-split="eq"]').value, '2', 'varsayilan 2');
  const eq = q('[data-split="eq"]');
  fire(eq, 'keydown', { key: 'ArrowUp', shiftKey: true });
  assert.equal(eq.value, '12');
  assert.equal(q('[data-row="0"][data-col="count"]').value, '12');
  const [minus, plus] = q('[data-pane="equal"]').querySelectorAll('button');
  fire(minus, 'click', { shiftKey: true });
  assert.equal(eq.value, '2');
  fire(plus, 'click');
  assert.equal(eq.value, '3');
  fire(minus, 'click', { shiftKey: true });
  assert.equal(eq.value, '2', 'en az 2');
  // Enter metin alaninda gondermez, sayi kutusunda gonderir
  fire(q('.zm-split'), 'keydown', { key: 'Enter', target: q('[data-split="pattern"]') });
  fire(q('.zm-split'), 'keydown', { key: 'Enter', target: btn('Vazgeç') });
  assert.equal(sent.length, 0);
  fire(q('.zm-split'), 'keydown', { key: 'Enter', target: eq });
  assert.equal(await p, true);
  assert.equal(JSON.parse(sent[0]).rows[0].count, 2, '8.3: sec, D, Enter: iki parca');
  assert.equal(store.raw.items.filter((it) => it.commandId === id).length, 2);
});

test('8.3, 8.5: "2" yazip Böl iki parca verir; birincil dugme ve onizleme her degisiklikte; kalan her an yazili', async () => {
  const id = unit('Tümen', [['Asker', 10000]]);
  let { p } = await openWith(SD.openSplitDialog, id);
  assert.equal(okBtn().textContent, '2 birliğe böl');
  assert.equal(q('.zm-split-mapline').textContent, 'Haritada: 1 komutanlık + 2 birlik');
  eqParts(5);
  assert.equal(okBtn().textContent, '5 birliğe böl');
  assert.equal(q('.zm-split-strip').querySelectorAll('.zm-split-slice').map((n) => n.textContent).join('|'), '5 x 2.000');
  check(q('[data-keep="first"]'));
  assert.equal(q('.zm-split-mapline').textContent, 'Haritada: 5 birlik');
  assert.equal(q('.zm-split-keepwhy').textContent, '"Tümen" birinci parça olur; başka ikon kalmaz.');
  check(q('[data-keep="command"]'));
  perPart(3000);
  assert.equal(q('.zm-split-restsum').textContent.startsWith('Kalan 1.000 birim ana ikonda kalır'), true);
  assert.equal(q('.zm-split-strip').querySelectorAll('.zm-split-slice').map((n) => n.textContent).join('|'), '3 x 3.000|Kalan 1.000');
  check(q('[data-rest="last"]'));
  assert.equal(q('.zm-split-restsum').textContent.startsWith('Kalan 1.000 birim son parçaya eklenir'), true);
  check(q('[data-rest="extra"]'));
  assert.equal(okBtn().textContent, '4 birliğe böl');
  perPart(20000);
  assert.equal(okBtn().disabled, true);
  assert.equal(okBtn().textContent, 'Böl');
  assert.equal(errorText(), 'Parça başına sayı toplamdan büyük olamaz.');
  mode('equal');
  eqParts(2);
  okBtn().click();
  assert.equal(await p, true);
  assert.equal(store.raw.items.filter((it) => it.commandId === id).length, 2);
  // hazir boy yongasi birlikten buyukse sonuk ve nedeni ipucunda
  const small = unit('Küçük', [['Asker', 620]]);
  ({ p } = await openWith(SD.openSplitDialog, small));
  mode('preset');
  assert.equal(q('[data-preset="regiment"]').disabled, true);
  assert.equal(q('[data-preset="regiment"]').title, 'Birlik bu boydan küçük.');
  assert.equal(q('[data-preset="battalion"]').disabled, false);
  q('[data-preset="battalion"]').click();
  assert.equal(q('[data-preset="battalion"]').getAttribute('aria-pressed'), 'true');
  type(q('[data-split="per"]'), 200);
  assert.equal(q('[data-preset="battalion"]').getAttribute('aria-pressed'), 'false', 'kutuya yazmak yonga secimini kaldirir');
  // tek turlu birlikte Ture gore sonuk ve nedeni yazili
  assert.equal(q('[data-split-mode="bytype"]').disabled, true);
  assert.equal(q('.zm-split-why').textContent, 'Türe göre: Birlikte tek tür var');
  btn('Vazgeç').click();
  await p;
});

// ---------------------------------------------------------------- 1.4 hayalet

test('1.4, 8.6: hayalet acilista cizilir, plan degisince yenilenir; Vazgec, x, Esc ve Bol ile iz birakmadan kalkar; tiklanmaz', async () => {
  const id = unit('Tümen', [['Asker', 10000]]);
  const closers = [
    ['Vazgeç', () => btn('Vazgeç').click(), false],
    ['x', () => q('.modal-head .icon-btn').click(), false],
    ['Esc', () => pressKey('Escape'), false],
    ['Böl', () => okBtn().click(), true],
  ];
  for (const [name, close, done] of closers) {
    fakeMap.groups.length = 0;
    const { p } = await openWith(SD.openSplitDialog, id);
    assert.equal(ghostsOn().length, 1, `${name}: acilista`);
    const g0 = ghostsOn()[0];
    assert.equal(g0.layers.length, 3, 'halka + 2 parca');
    assert.equal(g0.layers[0].opts.icon.className, 'zm-ghost-ring');
    assert.deepEqual(g0.layers.slice(1).map((l) => l.opts.icon.html), ['<span aria-hidden="true">1</span>', '<span aria-hidden="true">2</span>']);
    assert.ok(g0.layers.every((l) => l.opts.interactive === false && l.opts.keyboard === false && l.opts.pane === 'zmGhost'));
    assert.equal(fakeMap.panes.zmGhost.style.pointerEvents, 'none');
    eqParts(4);
    assert.equal(ghostsOn().length, 1, 'eski kalkti');
    assert.equal(ghostsOn()[0].layers.length, 5);
    check(q('[data-keep="first"]'));
    assert.equal(ghostsOn()[0].layers.length, 4, 'komutanlik yoksa halka yok');
    check(q('[data-keep="command"]'));
    close();
    assert.equal(await p, done, name);
    assert.equal(ghostsOn().length, 0, `${name}: kalkti`);
    assert.equal(G.ghostCount(), 0);
    if (done) break;
  }
  // gecersiz planda hayalet yok
  const other = unit('Küçük', [['Asker', 3]]);
  const { p } = await openWith(SD.openSplitDialog, other);
  eqParts(9);
  assert.equal(ghostsOn().length, 0);
  btn('Vazgeç').click();
  await p;
});

// ---------------------------------------------------------------- 1.1 Ikiye bol

test('1.1, 8.2: "Ikiye bol" sayi sormadan iki ikon uretir, ikisi secili kalir; bildirimde Geri al', async () => {
  const id = unit('Alay', [['Asker', 1000], ['Tank', 31]]);
  assert.equal(await SD.splitInHalf(id), true);
  const req = JSON.parse(sent[0]);
  assert.deepEqual([req.keep, req.rows, req.rest], ['first', [{ count: 2, pattern: '{ad} {n}', mode: 'equal' }], 'main']);
  const parts = [raw(id), ...store.raw.items.filter((it) => it.id !== id && it.title.startsWith('Alay'))];
  assert.equal(parts.length, 2, 'haritada iki ikon');
  assert.deepEqual(parts.map(total).sort(), [515, 516]);
  assert.deepEqual([...store.multi].sort(), parts.map((x) => x.id).sort(), 'iki parca secili');
  const tn = toasts.children.at(-1);
  assert.match(tn.querySelector('.toast-text').textContent, /^2 birliğe bölündü\. Ctrl\+Z geri alır\.$/);
  const undo = tn.querySelector('.toast-action');
  assert.equal(undo.textContent, 'Geri al');
  undo.click();
  await wait();
  assert.deepEqual(history, ['undo'], 'bugunku geri alma yolu');
  assert.equal(tn.isConnected, false, 'bildirim kapandi');
});

test('1.1: plan gecmezse pencere acilmaz ve nedeni yazar; uyari gerektiren birlikte pencere "Esit, 2, Parcalardan biri" ile acilir', async () => {
  const one = unit('Tek', [['Asker', 1]]);
  assert.equal(SD.halfPlan(raw(one), store.raw).why, 'Her parçada en az 1 birim olmalı');
  assert.equal(await SD.splitInHalf(one), false);
  assert.equal(modalRoot.children.length, 0);
  assert.equal(sent.length, 0);
  assert.match(toasts.children.at(-1).textContent, /Her parçada en az 1 birim olmalı/);
  // bilgi notu (gorenler parcalari da gorur) hizli yolu durdurmaz
  const pub = unit('Açık', [['Asker', 10]], { layerId: OPEN });
  assert.deepEqual(SD.splitNotes({ ...SD.halfPlan(raw(pub), store.raw).st }).map((x) => x.key), ['public']);
  assert.equal(SD.halfPlan(raw(pub), store.raw).dialog, undefined);
  // istihbarat (gizlilik) uyarisi pencereyi acar
  const foe = makeProfile({ username: 'dusman', role: 'delegate', passHash: HASH });
  S.profiles.push(foe);
  const spy = unit('Açılmış', [['Asker', 10]], { intel: { profiles: [foe.id], groups: [] } });
  assert.equal(SD.halfPlan(raw(spy), store.raw).dialog, true);
  const p = SD.splitInHalf(spy);
  await wait(40);
  assert.ok(box(), 'pencere acildi');
  assert.equal(q('[data-split-mode="equal"]').checked, true);
  assert.equal(q('[data-split="eq"]').value, '2');
  assert.equal(q('[data-keep="first"]').checked, true);
  assert.ok(q('.zm-split-warn').textContent.includes('istihbaratla açık'));
  assert.equal(sent.length, 0, 'okumadan bolunmez');
  okBtn().click();
  assert.equal(await p, true);
  assert.equal(JSON.parse(sent[0]).keep, 'first');
  // kapanis B4: parca, gorenlerin goremedigi bir ikonun yanina dusuyorsa (yerlesim notu 'secret') pencere acilir
  const seen = unit('Görünen', [['Asker', 10]], { layerId: OPEN, geometry: pt(36.5, 34.5) });
  const before = SD.halfPlan(raw(seen), store.raw);
  assert.equal(before.dialog, undefined, 'gizli ikon yokken hizli yol');
  const land = before.r.parts.at(-1).geometry.coordinates;
  act('item:create', { item: { type: 'marker', layerId: LAYER, title: 'Gizli', geometry: pt(land[0], land[1]), icon: { key: 'zm:infantry', color: '#2563eb' } } });
  sync();
  const hp = SD.halfPlan(raw(seen), store.raw);
  const tm = new Map(store.raw.unitTypes.map((u) => [u.id, u]));
  assert.ok(SD.previewOf(hp.st, tm, store.raw).notes.some((x) => x.key === 'secret'), 'senaryo gizli ikon notu uretir');
  assert.equal(hp.dialog, true, 'secret notu: pencere');
  const free = unit('Serbest', [['Asker', 10]], { layerId: OPEN, geometry: pt(30, 30) });
  assert.equal(SD.halfPlan(raw(free), store.raw).dialog, undefined);
  // kapanis K6: bos yer bulunamayan parca (yerlesim notu 'full') da pencereyi acar
  const crowd = unit('Kalabalık', [['Asker', 100]], { layerId: OPEN, geometry: pt(20, 20) });
  for (let x = -0.4; x <= 0.4 + 1e-9; x += 0.04) for (let y = -0.4; y <= 0.4 + 1e-9; y += 0.04) {
    if (Math.abs(x) < 1e-9 && Math.abs(y) < 1e-9) continue;
    act('item:create', { item: { type: 'marker', layerId: OPEN, title: 'X', geometry: pt(20 + x, 20 + y), icon: { key: 'zm:infantry', color: '#2563eb' } } });
  }
  sync();
  const hc = SD.halfPlan(raw(crowd), store.raw);
  assert.ok(SD.previewOf(hc.st, tm, store.raw).notes.some((x) => x.key === 'full'), 'senaryo bos yer bulunamadi notu uretir');
  assert.equal(hc.dialog, true, 'full notu: pencere');
  assert.deepEqual([...SD.PLACE_DIALOG_NOTES], ['secret', 'full']);
  // kilitli katman
  act('layer:update', { id: LAYER, patch: { locked: true } });
  sync();
  assert.equal(SD.halfPlan(raw(spy), store.raw).why, 'Katman kilitli');
  assert.equal(SD.halfPlan(raw(spy), store.raw, { admin: false }).why, 'Yalnız Kriz Masası bölebilir');
});

// ---------------------------------------------------------------- 0.2, 1.2, 1.6, 8.7: hatirlanan secimler

test('8.7: son kip, ana ikon secimi ve acilir bolumler hatirlanir; Ozel plan hatirlanmaz; ilk kullanim ipucu bir kez', async () => {
  const id = unit('Tümen', [['Asker', 10000]]);
  let { p } = await openWith(SD.openSplitDialog, id);
  assert.ok(q('.zm-split-tip'), 'ilk acilista ipucu');
  assert.match(q('.zm-split-tip').textContent, /Önce nasıl bölüneceğini seçin/);
  btn('Anladım').click();
  assert.equal(q('.zm-split-tip'), null);
  perPart(3000);
  check(q('[data-keep="first"]'));
  check(q('[data-rest="last"]'));
  const sec = q('details[data-sec="place"]');
  sec.open = true;
  fire(sec, 'toggle');
  btn('Vazgeç').click();
  await p;
  ({ p } = await openWith(SD.openSplitDialog, id));
  assert.equal(q('.zm-split-tip'), null, 'ipucu bir daha cikmaz');
  assert.equal(q('[data-split-mode="preset"]').checked, true);
  assert.equal(document.activeElement, q('[data-split="per"]'));
  assert.equal(q('[data-keep="first"]').checked, true);
  assert.equal(q('details[data-sec="place"]').open, true);
  assert.equal(q('details[data-sec="detail"]').open, false);
  mode('custom');
  btn('Vazgeç').click();
  await p;
  ({ p } = await openWith(SD.openSplitDialog, id));
  assert.equal(q('[data-split-mode="preset"]').checked, true, 'Ozel plan hatirlanmaz');
  // "Birlik olarak kalsin" hatirlanir ama kalan yoksa gecersiz: tarafi olan birlikte komutanlik (bugunku kural) degil, secim
  check(q('[data-keep="unit"]'));
  btn('Vazgeç').click();
  await p;
  assert.equal(SD.loadPrefs().keep, 'unit');
  assert.equal(SD.defaultKeep(raw(id), true, 'unit'), 'command', 'Ture gore kipinde birlik olarak kalamaz');
  assert.equal(SD.defaultKeep({ factionId: '' }, false, 'command'), 'first', 'tarafsizda komutanlik olmaz');
});

test('8.7: depo kapaliyken pencere yine calisir', async () => {
  const id = unit('Tümen', [['Asker', 10000]]);
  const real = globalThis.localStorage;
  globalThis.localStorage = { getItem() { throw new Error('kapali'); }, setItem() { throw new Error('kapali'); }, removeItem() {} };
  try {
    const { p } = await openWith(SD.openSplitDialog, id);
    perPart(2500);
    const sec = q('details[data-sec="detail"]');
    sec.open = true;
    fire(sec, 'toggle');
    okBtn().click();
    assert.equal(await p, true);
    assert.equal(store.raw.items.filter((it) => it.commandId === id).length, 4);
  } finally {
    globalThis.localStorage = real;
  }
});

test('1.3: "Degistir" ilgili bolumu acar ve odagi ilk alana tasir; komutanlik ozeti canli', async () => {
  const id = unit('B Ordusu', [['Asker', 4000], ['Karargâh', 10]], { icon: { key: 'zm:infantry', color: '#2563eb', echelon: 'brigade' } });
  const { p } = await openWith(SD.openSplitDialog, id);
  assert.equal(q('.zm-split-cmdsum span').textContent, 'Tugay komutanlığı, adı "B Ordusu"; karargâh birimleri komutanlıkta');
  q('.zm-split-cmdsum button').click();
  assert.equal(q('details[data-sec="command"]').open, true);
  assert.equal(document.activeElement, q('[data-split="mainTitle"]'));
  type(q('[data-split="mainTitle"]'), 'Kuzey Grubu');
  assert.equal(q('.zm-split-cmdsum span').textContent, 'Tugay komutanlığı, adı "Kuzey Grubu"; karargâh birimleri komutanlıkta');
  assert.equal(SD.loadPrefs().open.command, true);
  btn('Vazgeç').click();
  await p;
});

test('8.8: Ingilizcede butun yeni metinler; Turkceyle farkli', async () => {
  setLang('en', { reload: false });
  const id = unit('Division', [['Asker', 10000], ['Tank', 30]]);
  const { p } = await openWith(SD.openSplitDialog, id);
  const segs = qa('.zm-seg-opt').map((n) => n.textContent);
  assert.deepEqual(segs, ['Equal parts', 'Preset size', 'By type', 'Custom plan', 'Becomes a command', 'Stays a unit', 'Becomes one of the parts']);
  assert.equal(q('.zm-split-main legend').textContent, 'What happens to the original icon?');
  assert.equal(okBtn().textContent, 'Split into 2 units');
  assert.equal(q('.zm-split-mapline').textContent, 'On the map: 1 command + 2 units');
  assert.deepEqual(qa('details.zm-split-sec summary').map((n) => n.textContent), ['Command settings', 'Remaining troops', 'Part names and badge', 'Placement', 'Edit preset sizes', 'Part x type table']);
  assert.equal(q('.zm-split-more h4').textContent, 'More settings');
  assert.match(q('.zm-split-tip').textContent, /First choose how to split/);
  btn('Cancel').click();
  await p;
});

// ---------------------------------------------------------------- 2 birlestirme

test('2: birlestirme iki kat: kalacak ikon kart, ad, ozet ve gorunurluk ozeti birinci katta; ayarlar ikinci katta; etiket ve Geri al', async () => {
  const a = unit('A', [['Asker', 100], ['Tank', 5]], { forcesHidden: true });
  const b = unit('B', [['Asker', 50]]);
  const { p } = await openWith(MD.openMergeDialog, [a, b]);
  const first = (sel) => { const n = q(sel); return !!n && !!n.closest('.zm-merge-first'); };
  const sec = (sel, key) => { const n = q(sel); return !!n && !!n.closest(`details[data-sec="${key}"]`) && !!n.closest('.zm-merge-more'); };
  assert.ok(first(`.zm-merge-card [data-into="${a}"]`));
  assert.equal(q('.zm-merge-units legend').textContent, 'Hangi ikon kalsın? (2 birlik birleşiyor)');
  assert.ok(first('[data-merge="title"]'));
  assert.equal(q('.zm-split-total').textContent.startsWith('Toplam 155 birim, 2 tür, değer'), true);
  assert.ok(first('.zm-merge-rows') && first('.zm-merge-state'));
  assert.equal(q('.zm-merge-vissum span').textContent, 'Görünürlük kalan ikonunki gibi kalır');
  assert.ok(sec('[data-vis="keep"]', 'vis') && sec('[data-vis="common"]', 'vis'));
  assert.ok(sec('[data-merge="hidden"]', 'extra'));
  assert.equal(q('.zm-merge-extrasum span').textContent, 'Birlik listesi delegelerden gizli kalır');
  q('.zm-merge-vissum button').click();
  assert.equal(q('details[data-sec="vis"]').open, true);
  assert.equal(document.activeElement, q('[data-vis="keep"]'));
  assert.equal(MD.loadMergeOpen().vis, true);
  check(q('[data-vis="common"]'));
  assert.match(q('.zm-merge-vissum span').textContent, /^Görünürlük: hepsini zaten görenler/);
  assert.equal(okBtn().textContent, '2 birliği birleştir');
  okBtn().click();
  assert.equal(await p, true);
  const tn = toasts.children.at(-1);
  assert.match(tn.textContent, /^2 birlik birleşti\. Ctrl\+Z geri alır\./);
  tn.querySelector('.toast-action').click();
  await wait();
  assert.deepEqual(history, ['undo']);
});

test('ui: bildirim eylem dugmesi bildirimi kapatir; eylemsiz bildirim degismez', async () => {
  const ui = await import('../../public/js/ui.js');
  let hit = 0;
  const n = ui.toast('Deneme', 'ok', 60000, { action: { label: 'Geri al', onClick: () => { hit++; } } });
  assert.ok(n.classList.contains('has-action'));
  n.querySelector('.toast-action').click();
  assert.equal(hit, 1);
  assert.equal(n.isConnected, false);
  const plain = ui.toast('Düz', 'info', 60000);
  assert.equal(plain.querySelector('.toast-action'), null);
  plain.remove();
});

test('kaynak: yeni dosyalar LF, uzun tire ve kivrik tirnak yok; hayalet modulu kayda yazmaz', () => {
  for (const f of ['public/js/split-ghost.js', 'public/js/split-dialog.js', 'public/js/merge-dialog.js', 'public/css/units.css']) {
    const src = fs.readFileSync(new URL(f, ROOT), 'utf8');
    assert.equal(src.includes('\r'), false, f);
    assert.equal(/[—‘’“”]/.test(src), false, f);
  }
  const ghost = fs.readFileSync(new URL('public/js/split-ghost.js', ROOT), 'utf8');
  assert.equal(/\bop\(|api\.js|store\./.test(ghost), false, 'hayalet sunucuya ve kayda dokunmaz');
});

// ---------------------------------------------------------------- gecis 2 (dogrulama arayuz-1 K1, K3, K4; kod-1 N1, N4)

test('gecis 2, K1: Hazir boy (1 parca) sonra Esit parcalar "Kac parca?"yi 1e dusurmez; hata kendiliginden cikmaz', async () => {
  const id = unit('B Ordusu', [['Asker', 1000], ['Tank', 76]]);
  let { p } = await openWith(SD.openSplitDialog, id);
  mode('preset');
  q('[data-preset="regiment"]').click();
  assert.equal(q('.zm-split-strip').querySelectorAll('.zm-split-slice').map((n) => n.textContent).join('|'), '1.000|Kalan 76');
  mode('equal');
  assert.equal(q('[data-split="eq"]').value, '2', 'Esit kipte en az 2');
  assert.equal(errorText(), '');
  assert.equal(q('[data-split="eq"]').getAttribute('aria-invalid'), null);
  assert.equal(okBtn().disabled, false);
  assert.equal(okBtn().textContent, '2 birliğe böl');
  // Ozel planda tek satir adet 1: Esit kipe donunce yine 2
  mode('custom');
  type(q('[data-row="0"][data-col="count"]'), 1);
  mode('equal');
  assert.equal(q('[data-split="eq"]').value, '2');
  assert.equal(errorText(), '');
  // Esit kipte masanin kendi yazdigi 1 ezilmez, hata yazilir (masa yazdi)
  eqParts(1);
  assert.equal(q('[data-split="eq"]').value, '1');
  assert.equal(errorText(), 'En az 2 parça olmalı');
  btn('Vazgeç').click();
  await p;
  // ikinci yol (kapanis Y2): hatirlanan Ture gore + "Parcalardan biri olsun"; Hazir boy kalan birakir. Masa kalan secimini
  // yapmadigi icin kalan hata yerine gecerli ilk secenege gider, ozet birinci katta gorunur
  localStorage.setItem('nomos.splitPrefs', JSON.stringify({ mode: 'bytype', keep: 'first', tipSeen: true, open: {} }));
  ({ p } = await openWith(SD.openSplitDialog, id));
  assert.equal(q('[data-split-mode="bytype"]').checked, true);
  mode('preset');
  assert.equal(errorText(), '', 'acilista ve kip degisiminde masa bir sey yapmadan hata yok');
  assert.equal(q('.zm-split-restfix').hidden, true);
  // 1 x 1.000 + kalan 76: son parcaya eklense tek parca kalirdi (Parcalardan biri olamaz); kalan ayri birlik olur
  assert.equal(q('[data-rest="extra"]').checked, true);
  assert.equal(q('[data-keep="first"]').checked, true, 'ana ikon secimi degismez');
  assert.match(q('.zm-split-restsum').textContent, /Kalan 76 birim ayrı birlik olur|ayrı birlik/);
  assert.equal(okBtn().textContent, '2 birliğe böl');
  mode('equal');
  assert.equal(q('[data-split="eq"]').value, '2');
  assert.equal(errorText(), '');
  btn('Vazgeç').click();
  await p;
  // hatirlanan Hazir boy + "Parcalardan biri olsun" ile acilis da hatasiz
  localStorage.setItem('nomos.splitPrefs', JSON.stringify({ mode: 'preset', keep: 'first', tipSeen: true, open: {} }));
  ({ p } = await openWith(SD.openSplitDialog, id));
  assert.equal(q('[data-split-mode="preset"]').checked, true);
  assert.equal(errorText(), '');
  assert.equal(okBtn().disabled, false);
  btn('Vazgeç').click();
  await p;
  // birden cok parcada kalan son parcaya eklenir
  const big = unit('Tümen', [['Asker', 10000]]);
  ({ p } = await openWith(SD.openSplitDialog, big));
  check(q('[data-keep="first"]'));
  perPart(3000);
  assert.equal(errorText(), '');
  assert.equal(q('[data-rest="last"]').checked, true);
  assert.equal(okBtn().textContent, '3 birliğe böl');
  // masa kalani kendisi "Ana ikonda kalsin" yaparsa hata ve tek tikla duzelten dugme (gecis 2 K1)
  check(q('[data-rest="main"]'));
  assert.equal(errorText(), 'Kalan birim için ana ikon kalmalı');
  const fix = q('.zm-split-restfix');
  assert.ok(fix && !fix.hidden, 'duzeltme dugmesi hatanin yaninda');
  assert.equal(fix.textContent, 'Kalan son parçaya eklensin');
  fix.click();
  assert.equal(q('[data-rest="last"]').checked, true);
  // ana ikon komutanlik olunca kalan, masa secmediyse ana ikona doner; masa sectiyse secimi kalir
  check(q('[data-keep="command"]'));
  assert.equal(q('[data-rest="last"]').checked, true, 'masanin secimi korunur');
  check(q('[data-keep="first"]'));
  okBtn().click();
  assert.equal(await p, true);
  assert.equal(JSON.parse(sent.at(-1)).rest, 'last');
  // masa hic secmediyse: Parcalardan biri -> Komutanlik olsun, kalan ana ikonda
  const big2 = unit('Tümen 2', [['Asker', 10000]]);
  ({ p } = await openWith(SD.openSplitDialog, big2));
  check(q('[data-keep="first"]'));
  perPart(3000);
  assert.equal(q('[data-rest="last"]').checked, true);
  check(q('[data-keep="command"]'));
  assert.equal(q('[data-rest="main"]').checked, true);
  btn('Vazgeç').click();
  await p;
});

test('kapanis Y1: Hazir boy yongasi kutu baska boya gecince basili gorunmez; plan ve yonga hep ayni', async () => {
  const id = unit('B Ordusu', [['Asker', 1000], ['Tank', 76]]);
  const { p } = await openWith(SD.openSplitDialog, id);
  mode('preset');
  q('[data-preset="battalion"]').click();
  assert.equal(q('[data-preset="battalion"]').getAttribute('aria-pressed'), 'true');
  assert.equal(q('[data-split="per"]').value, '500');
  mode('equal');
  mode('preset');
  const per = q('[data-split="per"]').value;
  const pressed = qa('[data-preset]').filter((n) => n.getAttribute('aria-pressed') === 'true').map((n) => n.dataset.preset);
  assert.equal(per, '538', 'kutu Esit kipteki plani izler');
  assert.deepEqual(pressed, [], 'kutu 538 iken Tabur 500 basili gorunmez');
  assert.equal(okBtn().textContent, '2 birliğe böl');
  // yonga yeniden secilince kutu ve plan onun boyunda
  q('[data-preset="battalion"]').click();
  assert.equal(q('[data-split="per"]').value, '500');
  assert.equal(q('.zm-split-strip').querySelectorAll('.zm-split-slice').map((n) => n.textContent).join('|'), '2 x 500|Kalan 76');
  btn('Vazgeç').click();
  await p;
});

test('kapanis N1: "Parcalardan biri olsun" tek parcada genel "plan gecersiz" yerine nedeni yazar', async () => {
  const id = unit('B Ordusu', [['Asker', 1000], ['Tank', 76]]);
  const { p } = await openWith(SD.openSplitDialog, id);
  check(q('[data-keep="first"]'));
  mode('custom');
  type(q('[data-row="0"][data-col="count"]'), 1);
  assert.equal(errorText(), '"Parçalardan biri olsun" seçiliyken en az 2 parça gerekir.');
  assert.equal(okBtn().disabled, true);
  btn('Vazgeç').click();
  await p;
});

test('kapanis K1: Ture gore kipinde kalan secimi onceki kipten istege sizmaz (v27 ile ayni: rest main)', async () => {
  const id = unit('Karma', [['Asker', 1000], ['Tank', 76]]);
  const { p } = await openWith(SD.openSplitDialog, id);
  check(q('[data-keep="first"]'));
  perPart(500);
  assert.equal(q('[data-rest="last"]').checked, true, 'Hazir boyda kalan son parcaya');
  mode('bytype');
  okBtn().click();
  assert.equal(await p, true);
  const body = JSON.parse(sent.at(-1));
  assert.equal(body.byType, true);
  assert.equal(body.rest, 'main');
});

test('kapanis K3: hazir boy duzenlenince basili yonga kalkar, rozet ve ad kalibi da plandan cikar', async () => {
  // acik adli birlik (openNames): yonga parca adina ve rozete gecer
  const id = unit('Ordu', [['Asker', 620]]);
  const { p } = await openWith(SD.openSplitDialog, id);
  mode('preset');
  q('[data-preset="battalion"]').click();
  assert.equal(q('[data-preset="battalion"]').getAttribute('aria-pressed'), 'true');
  assert.match(q('.zm-split-groups').textContent, /Tabur/, 'onkosul: basili yonga plani Tabur adiyla kurar');
  const size = q('[data-size="battalion"]');
  size.value = '400';
  fire(size, 'change');
  assert.equal(q('[data-preset="battalion"]').getAttribute('aria-pressed'), 'false');
  assert.equal(q('[data-split="per"]').value, '500', 'kutu masanin degeri');
  okBtn().click();
  assert.equal(await p, true);
  const body = JSON.parse(sent.at(-1));
  assert.ok(body.rows.every((r) => r.echelon !== "battalion" && !/Tabur/.test(r.pattern)), JSON.stringify(body.rows));
});

test('kapanis K4, B3: aralik gecersizse tek parca metni cikmaz; Ozel planda tek parca hatasi Adet kutusuna bagli', async () => {
  const id = unit('B Ordusu', [['Asker', 1000], ['Tank', 76]]);
  const { p } = await openWith(SD.openSplitDialog, id);
  check(q('[data-keep="first"]'));
  mode('custom');
  type(q('[data-row="0"][data-col="count"]'), 1);
  const count = q('[data-row="0"][data-col="count"]');
  assert.equal(count.getAttribute('aria-invalid'), 'true');
  assert.equal(count.getAttribute('aria-describedby'), q('.zm-split-error').id);
  const spread = q('[data-split="spread"]');
  type(spread, 'abc');
  fire(spread, 'change');
  assert.notEqual(errorText(), '"Parçalardan biri olsun" seçiliyken en az 2 parça gerekir.');
  type(spread, '5');
  fire(spread, 'change');
  type(q('[data-row="0"][data-col="count"]'), 2);
  assert.equal(errorText(), '');
  assert.equal(q('[data-row="0"][data-col="count"]').getAttribute('aria-invalid'), null);
  btn('Vazgeç').click();
  await p;
});

test('kapanis K-3, K-4: aralik hatasi nedenini yazar ve kutuya bagli; boy duzenlenince yonga dugmeleri yerinde kalir', async () => {
  const id = unit('B Ordusu', [['Asker', 1000], ['Tank', 76]]);
  const { p } = await openWith(SD.openSplitDialog, id);
  const spread = q('[data-split="spread"]');
  type(spread, '0');
  assert.equal(errorText(), 'Parçalar arası uzaklık 0,05 ile 2.000 km arasında olmalı.');
  assert.equal(spread.getAttribute('aria-invalid'), 'true');
  assert.equal(spread.getAttribute('aria-describedby'), q('.zm-split-error').id);
  assert.equal(q('[data-split="eq"]').getAttribute('aria-invalid'), null, 'hata Kac parca kutusuna yazilmaz');
  type(spread, '5');
  assert.equal(errorText(), '');
  assert.equal(spread.getAttribute('aria-invalid'), null);
  // K-4: kutudan cikinca gelen change dugmeleri yeniden kurmaz; ayni dugmeye tiklamak ilk seferde calisir
  mode('preset');
  const chip = q('[data-preset="battalion"]');
  const size = q('[data-size="battalion"]');
  size.value = '400';
  fire(size, 'change');
  assert.equal(q('[data-preset="battalion"]'), chip, 'ayni dugme');
  assert.equal(chip.textContent, 'Tabur 400');
  chip.click();
  assert.equal(q('[data-split="per"]').value, '400');
  assert.equal(chip.getAttribute('aria-pressed'), 'true');
  btn('Vazgeç').click();
  await p;
});

test('kapanis O1, O4: aralik, komutanlik adi ve seviye kutusu eski sunucu hatasini siler; sonuk yonga basili gorunmez; EN aralik metni', async () => {
  const id = unit('B Ordusu', [['Asker', 1000], ['Tank', 76]]);
  let { p } = await openWith(SD.openSplitDialog, id);
  hold = true;
  okBtn().click();
  await wait(40);
  assert.ok(errorText().length > 0, 'sunucu hatasi yazili');
  hold = false;
  type(q('[data-split="spread"]'), '0');
  assert.equal(errorText(), 'Parçalar arası uzaklık 0,05 ile 2.000 km arasında olmalı.', 'eski sunucu hatasi aralik nedenini ortmez');
  type(q('[data-split="spread"]'), '5');
  assert.equal(errorText(), '');
  hold = true;
  okBtn().click();
  await wait(40);
  hold = false;
  type(q('[data-split="mainTitle"]'), 'Yeni ad');
  assert.equal(errorText(), '', 'komutanlik adi yazinca eski sunucu hatasi kalkar');
  btn('Vazgeç').click();
  await p;
  // sonuk yonga basili gorunmez: Tabur 500 secili iken boy birlikten buyuk yapilir
  ({ p } = await openWith(SD.openSplitDialog, id));
  mode('preset');
  q('[data-preset="battalion"]').click();
  const size = q('[data-size="battalion"]');
  size.value = '5000';
  fire(size, 'change');
  const chip = q('[data-preset="battalion"]');
  assert.equal(chip.disabled, true);
  assert.equal(chip.getAttribute('aria-pressed'), 'false');
  btn('Vazgeç').click();
  await p;
  setLang('en', { reload: false });
  ({ p } = await openWith(SD.openSplitDialog, id));
  type(q('[data-split="spread"]'), '0');
  assert.equal(errorText(), 'The distance between parts must be between 0.05 and 2,000 km.');
  btn('Cancel').click();
  await p;
  setLang('tr', { reload: false });
});

test('kapanis B5: EN gorunurluk notu tek adda tekil fiil', () => {
  const src = fs.readFileSync(new URL('public/js/split-dialog.js', ROOT), 'utf8');
  assert.match(src, /viewers\.length === 1 \? '\{names\} sees the unit/);
});

test('kapanis N2, N5: sablon satiri ipucu kisa; pencere acikken bildirim kurallari (sol alt, dar ekranda ust)', () => {
  const menu = fs.readFileSync(new URL('public/js/io/template-menu.js', ROOT), 'utf8');
  assert.match(menu, /hint: t\('girişler hariç', 'no sign-ins'\)/);
  const css = fs.readFileSync(new URL('public/css/base.css', ROOT), 'utf8');
  // SPEC-v33 3.1: :has yerine shell-flags.js sinifi
  assert.match(css, /html body\.modal-open\.zm-sf-modal:not\(#zm-pad\) #toast-root \{\r?\n  top: auto; left: 16px; right: auto; bottom: 16px; align-items: flex-start; transition: none;/);
  assert.match(css, /@media \(max-width: 1263px\)/);
  assert.match(css, /@media \(max-width: 899px\) \{\r?\n  html body\.modal-open\.zm-sf-modal:not\(#zm-pad\) #toast-root \{\r?\n    top: 8px; bottom: auto; left: 16px; right: 16px;/);
  // iki blok ayri ayri: 1263 px (yalniz ortadaki pencere) ve 899 px (her pencere); ikisinde de tek gorunur bildirim
  const block = (w) => { const i = css.indexOf(`@media (max-width: ${w}px) {`); return css.slice(i, css.indexOf('\n}', i)); };
  const b1263 = block(1263);
  const b899 = block(899);
  for (const [w, b] of [[1263, b1263], [899, b899]]) {
    assert.match(b, /top: 8px; bottom: auto; left: 16px; right: 16px; align-items: center; max-width: none;/, `${w}`);
    assert.match(b, /#toast-root > \.toast:not\(\.error\):has\(~ \.toast:not\(\.zm-bm-fallback\):not\(\.zm-bm-again\)\) \{ display: none; \}/, `${w}`);
  }
  assert.match(b1263, /:not\(\.zm-sf-side\):not\(#zm-pad\) #toast-root \{/);
  assert.doesNotMatch(b899, /zm-sf-side/);
  assert.match(css, /#toast-root > \.toast:not\(\.error\):nth-last-child\(n\+4\) \{ display: none; \}/);
});

test('gecis 2, K4: Ozel planda ad kalibinin belirtecleri ve Esit pay aciklamali; satir etiketleri 1.7 adlariyla', async () => {
  const id = unit('Tümen', [['Asker', 10000]]);
  const { p } = await openWith(SD.openSplitDialog, id);
  mode('custom');
  const pat = q('[data-row="0"][data-col="pattern"]');
  const hintId = pat.getAttribute('aria-describedby');
  assert.ok(hintId, 'ad kalibi kutusu aciklamaya bagli');
  const hint = qa('.zm-split-rowhint').find((n) => n.id === hintId);
  assert.ok(hint && !hint.hidden, 'aciklama Ozel planda gorunur');
  assert.match(hint.textContent, /\{n\} sıra numarası, \{ad\} birliğin adı/);
  assert.match(q('[data-pane="custom"]').textContent, /"Eşit pay": Sayı ve Yüzde satırlarından kalan/);
  const labels = q('.zm-split-row').querySelectorAll('.zm-split-f-label').map((n) => n.textContent);
  assert.ok(labels.includes('Parça adları'), labels.join('|'));
  assert.ok(labels.includes('Rozet (boy işareti)'), labels.join('|'));
  assert.equal(labels.includes('Ad kalıbı'), false);
  btn('Vazgeç').click();
  await p;
  setLang('en', { reload: false });
  const r = await openWith(SD.openSplitDialog, id);
  mode('custom');
  assert.match(q('.zm-split-rowhint').textContent, /\{n\} is the number, \{name\} is the unit's name/);
  btn('Cancel').click();
  await r.p;
});

test('gecis 2, N1: tek muharip tur + karargahta "Birlik olarak kalsin" secimi Ture gore kipine gecerken kaybolmaz', async () => {
  const id = unit('Milis', [['Asker', 6], ['Karargâh', 59]]);
  const { p } = await openWith(SD.openSplitDialog, id);
  check(q('[data-keep="unit"]'));
  assert.equal(q('[data-keep="unit"]').checked, true);
  const bt = q('[data-split-mode="bytype"]');
  assert.equal(bt.disabled, true, 'Ture gore komutanlikta karargah kalinca tek tur birakir: baştan sonuk');
  assert.equal(q('.zm-split-why').textContent, 'Türe göre: Birlikte tek tür var');
  mode('bytype');
  assert.equal(q('[data-keep="unit"]').checked, true, 'ana ikon secimi korunur');
  assert.equal(q('[data-split-mode="equal"]').checked, true);
  btn('Vazgeç').click();
  await p;
});

test('gecis 2: ilk kullanim ipucunda "Anladim" odagi pencerede birakir; sonuk hazir boylarin nedeni ekranda', async () => {
  const id = unit('Küçük', [['Asker', 620]]);
  const { p } = await openWith(SD.openSplitDialog, id);
  const got = btn('Anladım');
  got.focus();
  got.click();
  assert.equal(document.activeElement, q('[data-split="eq"]'), 'odak body yerine ilk alana');
  mode('preset');
  const why = q('.zm-split-presetwhy');
  assert.ok(why && !why.hidden);
  assert.equal(why.textContent, 'Sönük boylar birlikten büyük.');
  btn('Vazgeç').click();
  await p;
  const big = unit('Büyük', [['Asker', 900000]]);
  const r = await openWith(SD.openSplitDialog, big);
  mode('preset');
  assert.equal(q('.zm-split-presetwhy').hidden, true, 'hepsi basilabilirken yazmaz');
  btn('Vazgeç').click();
  await r.p;
});

test('gecis 2, K3: telefonda bolme ve birlestirme penceresinin "Degistir" ve kapat dugmeleri 44 px kuralinda', () => {
  const css = fs.readFileSync(new URL('public/css/units.css', ROOT), 'utf8');
  const phone = css.slice(css.indexOf('@media (max-width: 720px)'));
  assert.match(phone, /\.zm-split \.btn\.sm\.zm-split-change, \.zm-merge \.btn\.sm\.zm-split-change \{ min-height: 44px;/);
  assert.match(phone, /:is\(\.zm-split-modal, \.zm-merge-modal\) \.modal-head \.icon-btn \{ width: 44px; height: 44px; \}/);
});

test('gecis 2, N2: "Ikiye bol" nedeni (whyOnly) yerlesim taramadan tam hesapla ayni; kalabalik komitede hizli', () => {
  const ids = [unit('Tek', [['Asker', 1]]), unit('İki', [['Asker', 2]]), unit('Tümen', [['Asker', 10000], ['Karargâh', 5]]),
    unit('Açık', [['Asker', 10]], { layerId: OPEN }), unit('Boş', [])];
  const same = () => {
    for (const id of ids) {
      for (const admin of [true, false]) {
        assert.equal(SD.halfPlan(raw(id), store.raw, { admin, whyOnly: true }).why || '', SD.halfPlan(raw(id), store.raw, { admin }).why || '', `${raw(id).title} ${admin}`);
      }
    }
  };
  same();
  act('layer:update', { id: LAYER, patch: { locked: true } });
  sync();
  same();
  act('layer:update', { id: LAYER, patch: { locked: false } });
  // 3.000 ikonluk komite: tam hesap butun ikonlari tarar, neden taramaz
  const crowd = Array.from({ length: 3000 }, (_, i) => ({ type: 'marker', layerId: LAYER, title: `K${i}`, factionId: F1, geometry: pt(35.5 + (i % 60) * 0.0004, 33.9 + Math.floor(i / 60) * 0.0004), icon: { key: 'zm:infantry' }, forces: [{ typeId: T.Asker, count: 10 }] }));
  for (const item of crowd) act('item:create', { item });
  sync();
  const it = raw(ids[2]);
  const time = (opts) => { const t0 = performance.now(); for (let i = 0; i < 20; i++) SD.halfPlan(it, store.raw, opts); return (performance.now() - t0) / 20; };
  time({ whyOnly: true });
  const quick = time({ whyOnly: true });
  const full = time({});
  assert.equal(SD.halfPlan(it, store.raw, { whyOnly: true }).why, '');
  assert.ok(quick < full, `neden ${quick.toFixed(2)} ms, tam ${full.toFixed(2)} ms`);
});
