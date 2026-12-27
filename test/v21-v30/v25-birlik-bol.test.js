// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v25 3, 4, 7.5, 7.6 kol 2: "Birligi bol" ve "Birlikleri
// birlestir" pencereleri. Saf islevler ve sahte DOM'da pencere; istekler GERCEK sunucu kurallarindan (server/ops.js applyOp) gecer.
// Sayilar oyun puanidir.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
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
const MD = await import('../../public/js/merge-dialog.js');
const { applyOp, newSessionData, makeProfile } = await import('../../server/ops.js');
const { buildFullState } = await import('../../server/realtime.js');
const { filterStateFor } = await import('../../shared/visibility.js');
const { splitItem, unitStamp, openNames } = await import('../../shared/units-split.js');

const HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const pt = (lng = 35.5, lat = 33.9) => ({ type: 'Point', coordinates: [lng, lat] });

// ---------------------------------------------------------------- sahne: gercek oturum, sahte sayfa
let S = null;
let masa = null;
let F1 = '';
let F2 = '';
let LAYER = '';
let T = {}; // ad -> tur kimligi
const sent = [];
let failNext = null;
let announced = [];
store.on('multi:announce', (x) => announced.push(x));
const act = (kind, payload = {}, by = masa) => applyOp(S, by, { kind, ...payload }, { passHash: HASH }).data;
const sync = () => { const st = buildFullState(S); store.setState({ ...filterStateFor(st, masa), profiles: st.profiles }); store.connected = true; };
globalThis.__op = async (kind, payload) => {
  sent.push({ kind, ...payload });
  if (failNext) { const m = failNext; failNext = null; throw new Error(m); }
  const data = act(kind, payload);
  sync();
  return data;
};
let reveal = null; // revealBlock'un donecegi
globalThis.__reveal = () => reveal;

beforeEach(() => {
  while (modalRoot.firstChild) modalRoot.firstChild.remove();
  masa = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: HASH });
  S = newSessionData({ name: 'Deneme', admin: masa });
  store.reset();
  F1 = act('faction:create', { faction: { name: 'Mavi', color: '#2563eb' } }).faction.id;
  F2 = act('faction:create', { faction: { name: 'Kırmızı', color: '#dc2626' } }).faction.id;
  LAYER = act('layer:create', { layer: { name: 'Katman', visibility: { mode: 'admin' } } }).layer.id;
  T = {};
  for (const [name, category] of [['Asker', 'infantry'], ['Tank', 'tank'], ['Obüs', 'artillery'], ['Karargâh', 'hq']]) {
    T[name] = act('unitType:create', { unitType: { name, category } }).unitType.id;
  }
  sent.length = 0; failNext = null; reveal = null; announced = [];
  localStorage.removeItem('nomos.splitSizes');
  localStorage.removeItem('nomos.splitPrefs');
});
// v28 kapanis: bir test dusup pencere acik kalirsa sonraki testlere tasinmaz; acik pencere "Vazgec" ile kapanir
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
async function open(id) { const p = SD.openSplitDialog(id); await wait(40); return p; }
const openNow = async (id) => { const p = SD.openSplitDialog(id); await wait(40); return { p }; };
// SPEC-v28 1.2: kipler. Esit parcalar ve Parca basina kutulari yazildikca plani kurar (dugme beklemez)
const mode = (m) => check(q(`[data-split-mode="${m}"]`));
const eqParts = (n) => type(q('[data-split="eq"]'), n);
const perPart = (n) => { mode('preset'); type(q('[data-split="per"]'), n); };

// ---------------------------------------------------------------- saf islevler

test('7.5: hazir boyutlar tarayicida saklanir; bozuk kayit varsayilana doner', () => {
  assert.deepEqual(SD.loadSizes(), { corps: 30000, division: 10000, brigade: 3000, regiment: 1000, battalion: 500, platoon: 300 });
  SD.saveSizes({ ...SD.SIZE_DEFAULTS, regiment: 1200 });
  assert.equal(SD.loadSizes().regiment, 1200);
  localStorage.setItem('nomos.splitSizes', '{"regiment":-5,"platoon":"x","battalion":600}');
  assert.deepEqual([SD.loadSizes().regiment, SD.loadSizes().platoon, SD.loadSizes().battalion], [1000, 300, 600]);
  localStorage.setItem('nomos.splitSizes', 'bozuk');
  assert.equal(SD.loadSizes().corps, 30000);
});

test('3.14: ad kalibi: guvenli ve boyut seciliyse boyutlu, degilse {ad} {n}; elle yazilan kalip korunur', () => {
  assert.equal(SD.defaultPattern('regiment', true), '{n}. Alay ({ad})');
  assert.equal(SD.defaultPattern('regiment', false), '{ad} {n}');
  assert.equal(SD.defaultPattern('', true), '{ad} {n}');
  const rows = SD.withPatterns([SD.newRow({ echelon: 'regiment' }), SD.newRow({ echelon: 'regiment', pattern: 'Özel', auto: false })], true);
  assert.deepEqual(rows.map((r) => r.pattern), ['{n}. Alay ({ad})', 'Özel']);
});

test('7.5: parca basina, "Birini ayir", seviye onerisi', () => {
  assert.deepEqual(SD.perPartRows(10000, 300).map((r) => [r.count, r.mode, r.value]), [[33, 'number', 300]]);
  assert.equal(SD.perPartRows(100, 300), null);
  const rows = SD.setApart([SD.newRow({ count: 10, pattern: 'x' })], 0, [Array(10).fill(1000)]);
  assert.deepEqual(rows.map((r) => [r.count, r.mode, r.value, r.pattern]), [[9, 'equal', null, 'x'], [1, 'number', 1000, 'x']]);
  assert.equal(SD.setApart(rows, 1, null), rows, 'tek parcali satir ayrilmaz');
  const full = Array.from({ length: 20 }, () => SD.newRow({ count: 2 }));
  assert.equal(SD.setApart(full, 0, null), full, 'satir tavani');
  const s = SD.SIZE_DEFAULTS;
  assert.equal(SD.suggestLevel({ icon: { echelon: 'brigade' } }, 10000, s), 'brigade');
  assert.equal(SD.suggestLevel({ icon: { echelon: 'squad' } }, 10000, s), 'division', 'karsiligi olmayan rozet');
  assert.equal(SD.suggestLevel({ icon: {} }, 12000, s), 'division');
  assert.equal(SD.suggestLevel({ icon: {} }, 200, s), 'custom');
  assert.equal(SD.suggestLevel({ icon: { echelon: 'brigade' }, command: { level: 'army' } }, 5, s), 'army');
});

test('7.5: sonuc metinleri', () => {
  assert.equal(SD.rowResult(Array(10).fill(1000), 10000), '10 x 1.000 = 10.000, %100');
  assert.equal(SD.rowResult([1167, 1167, 1166], 10000), '3 x 1.166-1.167 = 3.500, %35');
  assert.equal(SD.rowResult([], 10), '');
});

// ---------------------------------------------------------------- pencere

test('kapi: delege, gozuyle bak, birliksiz ikon ve kilitli katman acamaz', async () => {
  const id = unit('A', [['Asker', 10]]);
  const empty = unit('B', []);
  assert.equal(await SD.openSplitDialog(empty), false);
  assert.equal(await SD.openSplitDialog('yok'), false);
  store.setPresenting(true);
  assert.equal(await SD.openSplitDialog(id), false);
  store.setPresenting(false);
  act('layer:update', { id: LAYER, patch: { locked: true } });
  sync();
  assert.equal(await SD.openSplitDialog(id), false);
  assert.equal(box(), null);
});

test('3.3, 7.5: 10.000 asker 10 esit: acilista hazir, tek cumle, toplam; Böl tek islem, komutanlik secilir', async () => {
  const id = unit('3. Tümen', [['Asker', 10000]], { icon: { key: 'zm:infantry', color: '#2563eb', echelon: 'division' } });
  const { p } = await openNow(id);
  assert.equal(document.activeElement, q('[data-split="eq"]'), 'ilk odak ilk alanda');
  eqParts(10);
  assert.equal(q('[data-out="0"]').textContent, '10 x 1.000 = 10.000, %100');
  assert.equal(q('.zm-split-sentence').textContent, '"3. Tümen" Tümen komutanlığı olur, 10 birlik ona bağlanır.');
  assert.equal(q('.zm-split-total').textContent, 'Toplam 10.000 = 10.000');
  assert.equal(q('.zm-split-rest').hidden, true, 'kalan yokken secim yok');
  assert.equal(errorText(), '');
  const stamp = unitStamp(raw(id), store.rawLayer(LAYER));
  okBtn().click();
  assert.equal(await p, true);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].expect, stamp);
  assert.match(sent[0].expectSpots, /^[0-9a-f]{8}$/, 'SPEC-v26 2.3 onizleme damgasi');
  assert.deepEqual({ ...sent[0], expect: 0, spreadKm: 0, expectSpots: 0 }, {
    kind: 'unit:split', id, rest: 'main', keep: 'command', spreadKm: 0, rows: [{ count: 10, pattern: '{ad} {n}', mode: 'equal' }], command: { level: 'division' }, expect: 0, expectSpots: 0,
  });
  assert.deepEqual(store.selection, { kind: 'item', id });
  const kids = store.raw.items.filter((it) => it.commandId === id);
  assert.deepEqual(kids.map((it) => total(it)), Array(10).fill(1000));
  assert.equal(raw(id).title, '3. Tümen', 'ad dokunulmaz');
  assert.equal(announced.at(-1), '10 birliğe bölündü. Ctrl+Z geri alır.');
});

test('3.3, 7.5: parca basina 300: kalan 100 icin uc secenek; "Ayrı birlik olsun" 34 parca; kullanicinin karma ornegi', async () => {
  const id = unit('Tümen', [['Asker', 10000]]);
  const { p } = await openNow(id);
  perPart(300);
  assert.equal(q('[data-out="0"]').textContent, '33 x 300 = 9.900, %99');
  assert.equal(q('.zm-split-rest').hidden, false);
  assert.ok(q('.zm-split-rest').textContent.includes('Kalan 100 birim'));
  assert.equal(q('.zm-split-total').textContent, 'Toplam 10.000 = 100 + 9.900');
  check(q('[data-rest="extra"]'));
  assert.equal(q('.zm-split-sentence').textContent.includes('34 birlik'), true);
  check(q('[data-rest="last"]'));
  assert.equal(q('.zm-split-groups').textContent.includes('400'), true);
  // 5 x 1000 + 10 x 300 + 1 x 2000
  eqParts(5);
  mode('custom');
  choose(q('[data-row="0"][data-col="mode"]'), 'number');
  type(q('[data-row="0"][data-col="value"]'), 1000);
  btn('Satır ekle').click();
  type(q('[data-row="1"][data-col="count"]'), 10);
  choose(q('[data-row="1"][data-col="mode"]'), 'number');
  type(q('[data-row="1"][data-col="value"]'), 300);
  btn('Satır ekle').click();
  choose(q('[data-row="2"][data-col="mode"]'), 'number');
  type(q('[data-row="2"][data-col="value"]'), 2000);
  assert.equal(q('.zm-split-total').textContent, 'Toplam 10.000 = 10.000');
  okBtn().click();
  assert.equal(await p, true);
  const sizes = store.raw.items.filter((it) => it.commandId === id).map(total).sort((a, b) => b - a);
  assert.deepEqual(sizes, [2000, ...Array(5).fill(1000), ...Array(10).fill(300)]);
});

test('7.5: "Birini ayır" tek tik: (n-1)+1, yeni satir Sayi kipinde ve odak degerde; silinen satirda odak komsuda', async () => {
  const id = unit('Tümen', [['Asker', 10000]]);
  const { p } = await openNow(id);
  eqParts(10);
  mode('custom');
  assert.equal(q('[data-pane="custom"]').hidden, false, 'Ozel plan tam tabloyu acar');
  q('.zm-split-apart').click();
  assert.equal(qa('.zm-split-row').length, 2);
  assert.equal(document.activeElement, q('[data-row="1"][data-col="value"]'));
  assert.equal(document.activeElement.value, '1000');
  type(document.activeElement, 2500);
  assert.equal(q('[data-out="0"]').textContent, '9 x 833-834 = 7.500, %75');
  const dels = qa('.zm-split-del');
  dels[1].click();
  assert.equal(document.activeElement, q('[data-row="0"][data-col="count"]'));
  assert.equal(q('.zm-split-del').disabled, true, 'son satir silinmez');
  btn('Vazgeç').click();
  assert.equal(await p, false);
  assert.equal(sent.length, 0);
});

test('3.2e, 3.11: hatali plan tek satir role=alert, Böl kapali; duzelince acilir', async () => {
  const id = unit('Küçük', [['Asker', 7]]);
  const { p } = await openNow(id);
  eqParts(10);
  assert.equal(q('.zm-split-error').getAttribute('role'), 'alert');
  assert.equal(q('[data-split="eq"]').getAttribute('aria-invalid'), 'true', 'hata alanin yaninda');
  assert.equal(errorText(), 'Her parçada en az 1 birim olmalı');
  assert.equal(okBtn().disabled, true);
  type(q('[data-row="0"][data-col="count"]'), 201);
  assert.equal(errorText(), 'Bir seferde en fazla 200 parça olabilir');
  type(q('[data-row="0"][data-col="count"]'), '');
  assert.equal(errorText(), 'Bölme planı geçersiz');
  type(q('[data-row="0"][data-col="count"]'), 7);
  assert.equal(errorText(), '');
  assert.equal(okBtn().disabled, false);
  btn('Vazgeç').click();
  await p;
});

test('7.5, 3.14: hazir boyut: guvenli birlikte ad ve rozet, degilse yalniz sayi ve uyari', async () => {
  const id = unit('1. Tümen', [['Asker', 10000]]);
  let d = await openNow(id);
  q('[data-preset="regiment"]').click();
  assert.equal(q('[data-row="0"][data-col="pattern"]').value, '{n}. Alay ({ad})');
  assert.equal(q('[data-row="0"][data-col="echelon"]').value, 'regiment');
  assert.ok(q('.zm-split-groups').textContent.includes('1. Alay (1. Tümen) ... 10. Alay (1. Tümen): 10 x 1.000'));
  choose(q('[data-row="0"][data-col="echelon"]'), 'battalion');
  assert.equal(q('[data-row="0"][data-col="pattern"]').value, '{n}. Tabur ({ad})', 'elle yazilmamis kalip rozeti izler');
  btn('Vazgeç').click();
  await d.p;
  // dusman girisi goruyor: guvenli degil
  const foe = makeProfile({ username: 'dusman', role: 'delegate', passHash: HASH });
  S.profiles.push(foe);
  act('item:update', { id, patch: { visibility: { mode: 'custom', allowedProfiles: [foe.id], allowedGroups: [] } } });
  sync();
  assert.equal(openNames(store.raw, raw(id)), false);
  d = await openNow(id);
  q('[data-preset="regiment"]').click();
  assert.equal(q('[data-row="0"][data-col="pattern"]').value, '{ad} {n}');
  assert.equal(q('[data-row="0"][data-col="echelon"]').value, '');
  assert.equal(q('.zm-split-warn').textContent.includes('bu adları ve rozetleri görecek'), false);
  assert.ok(q('.zm-split-warn').textContent.includes('parçaları da görür'));
  choose(q('[data-row="0"][data-col="echelon"]'), 'regiment');
  assert.ok(q('.zm-split-warn').textContent.includes('1 giriş bu adları ve rozetleri görecek.'));
  btn('Vazgeç').click();
  await d.p;
});

test('7.5: boyutlar pencerede duzenlenir ve saklanir', async () => {
  const id = unit('A', [['Asker', 10000]]);
  const { p } = await openNow(id);
  const input = q('[data-size="regiment"]');
  input.value = '1250';
  fire(input, 'change');
  assert.ok(q('[data-preset="regiment"]').textContent.includes('1.250'));
  assert.equal(SD.loadSizes().regiment, 1250);
  const bad = q('[data-size="regiment"]');
  bad.value = '0';
  fire(bad, 'change');
  assert.equal(SD.loadSizes().regiment, 1250);
  btn('Varsayılana dön').click();
  assert.equal(SD.loadSizes().regiment, 1000);
  btn('Vazgeç').click();
  await p;
});

test('3.5: "Her türü ayrı birlik yap": her tur bir parca; tek turde kapali; unit kipi kullanilmaz', async () => {
  const id = unit('Karma', [['Asker', 900], ['Tank', 40], ['Obüs', 12]]);
  let d = await openNow(id);
  mode('bytype');
  assert.equal(q('[data-pane="custom"]').hidden, true);
  assert.ok(q('.zm-split-groups').textContent.includes('Asker: 900'));
  assert.equal(q('[data-keep="unit"]').disabled, true);
  okBtn().click();
  assert.equal(await d.p, true);
  assert.equal(sent[0].byType, true);
  assert.equal('rows' in sent[0], false);
  assert.equal('pattern' in sent[0], false, 'guvenli birlikte sunucunun kurali');
  assert.deepEqual(store.raw.items.filter((it) => it.commandId === id).map((it) => [it.title, total(it)]), [['Asker', 900], ['Tank', 40], ['Obüs', 12]]);
  const one = unit('Tek', [['Asker', 5]]);
  d = await openNow(one);
  assert.equal(q('.zm-split-bytype').disabled, true);
  btn('Vazgeç').click();
  await d.p;
});

test('3.6: keepHq: karargah komutanlikta kalir; plan yalniz bu yuzden tutmazsa duzelten dugme', async () => {
  const id = unit('Ordu', [['Asker', 10000], ['Karargâh', 12]]);
  let d = await openNow(id);
  eqParts(10);
  assert.equal(q('[data-split="keepHq"]').checked, true, 'varsayilan acik');
  assert.equal(q('.zm-split-total').textContent, 'Toplam 10.012 = 12 + 10.000');
  assert.equal(q('[data-out="0"]').textContent, '10 x 1.000 = 10.000, %100');
  okBtn().click();
  assert.equal(await d.p, true);
  assert.equal(sent[0].keepHq, true);
  assert.deepEqual(raw(id).forces, [{ typeId: T.Karargâh, count: 12 }]);
  const small = unit('Küçük', [['Asker', 4], ['Karargâh', 2]]);
  d = await openNow(small);
  eqParts(6);
  assert.equal(errorText(), 'Her parçada en az 1 birim olmalı');
  const fix = q('.zm-split-hqfix');
  assert.equal(fix.hidden, false);
  fix.click();
  assert.equal(errorText(), '');
  assert.equal(q('[data-split="keepHq"]').checked, false);
  okBtn().click();
  assert.equal(await d.p, true);
  assert.equal('keepHq' in sent.at(-1), false);
  const onlyHq = unit('Yalnız', [['Karargâh', 5]]);
  d = await openNow(onlyHq);
  assert.equal(q('[data-split="keepHq"]'), null, 'dagitilacak baska birim yoksa kutu yok');
  btn('Vazgeç').click();
  await d.p;
});

test('3.6, 7.5: ana ikon secenekleri: unit, first; tarafsizda komutanlik kapali ve nedeni yazar; ad ve seviye', async () => {
  const id = unit('A', [['Asker', 100]]);
  let d = await openNow(id);
  check(q('[data-keep="unit"]'));
  assert.equal(errorText(), 'Ana ikonda kalan birim yok; komutanlık yapın ya da ilk parça yerini alsın');
  choose(q('[data-row="0"][data-col="mode"]'), 'number');
  type(q('[data-row="0"][data-col="count"]'), 3);
  type(q('[data-row="0"][data-col="value"]'), 20);
  assert.equal(q('.zm-split-sentence').textContent, '"A" 40 birimle kalır, 3 yeni birlik kurulur.');
  check(q('[data-keep="first"]'));
  // v28 kapanis (Y2): masa kalan secimini yapmadigindan kalan hata yerine son parcaya gider
  assert.equal(errorText(), '');
  assert.equal(q('[data-rest="last"]').checked, true);
  check(q('[data-rest="last"]'));
  assert.equal(errorText(), '');
  okBtn().click();
  assert.equal(await d.p, true);
  assert.equal(sent[0].keep, 'first');
  assert.equal('command' in sent[0], false);
  assert.equal(store.multi.length, 3, 'parcalar secilir');
  assert.ok(store.multi.includes(id), 'ilk parca ana ikonun yerini aldi');
  const free = unit('Tarafsız', [['Asker', 10]], { factionId: '' });
  d = await openNow(free);
  assert.equal(q('[data-keep="command"]').disabled, true);
  assert.ok(q('.zm-split-main').textContent.includes('Komutanlık için önce taraf seçin'));
  assert.equal(q('[data-keep="first"]').checked, true);
  btn('Vazgeç').click();
  await d.p;
  const named = unit('Eski ad', [['Asker', 10]]);
  d = await openNow(named);
  assert.equal(q('[data-keep="first"]').checked, true, 'SPEC-v28 1.2.3: son secim hatirlanir');
  check(q('[data-keep="command"]'));
  eqParts(10);
  type(q('[data-split="mainTitle"]'), '1. Ordu Komutanlığı');
  choose(q('[data-split="level"]'), 'custom');
  assert.equal(q('[data-split="levelText"]').hidden, false);
  type(q('[data-split="levelText"]'), 'Görev kuvveti');
  assert.equal(q('.zm-split-sentence').textContent, '"1. Ordu Komutanlığı" Görev kuvveti komutanlığı olur, 10 birlik ona bağlanır.');
  okBtn().click();
  assert.equal(await d.p, true);
  assert.deepEqual([raw(named).title, raw(named).command], ['1. Ordu Komutanlığı', { level: 'custom', levelText: 'Görev kuvveti' }]);
});

test('5.3: kendi tarafina kapali birlikte revealBlock dugumu gorunur ve degeri istege girer; yalniz komutanlik kipinde', async () => {
  const id = unit('A', [['Asker', 100]]);
  let value = { key: 'k1', strength: true };
  reveal = { node: Object.assign(new FakeEl('div'), { className: 'ozel-goster' }), value: () => value };
  failNext = 'x';
  const d = await openNow(id);
  assert.ok(q('.ozel-goster'));
  okBtn().click();
  await wait();
  assert.deepEqual(sent[0].reveal, { key: 'k1', strength: true });
  assert.equal(errorText(), 'x', 'sunucu reddi pencerede yazar');
  check(q('[data-keep="first"]'));
  assert.equal(q('.ozel-goster'), null);
  assert.equal(errorText(), '');
  okBtn().click();
  assert.equal(await d.p, true);
  assert.equal('reveal' in sent[1], false);
  value = undefined;
});

test('7.5, 3.12: veri arada degisirse onizleme yenilenir ve bildirilir; silinirse Böl kapanir', async () => {
  const id = unit('A', [['Asker', 100]]);
  const { p } = await openNow(id);
  act('item:update', { id, patch: { forces: [{ typeId: T.Asker, count: 60 }] } });
  sync();
  assert.equal(q('.zm-split-total').textContent, 'Toplam 60 = 60');
  assert.equal(q('.zm-split-note').textContent, 'Birlik bu arada değişti; önizleme yenilendi.');
  okBtn().click();
  assert.equal(await p, true, 'yeni damgayla gecer');
  const b = unit('B', [['Asker', 100]]);
  const d = await openNow(b);
  act('item:delete', { id: b });
  sync();
  assert.equal(okBtn().disabled, true);
  assert.equal(errorText(), 'Birlik silindi');
  btn('Vazgeç').click();
  await d.p;
});

test('3.13: uyarilar: rapor, hazir guncelleme, bulten, birlikte yayin, istihbarat, olusturan giris', () => {
  const item = { id: 'a', layerId: 'l', type: 'marker', factionId: 'f', title: 'A', forces: [{ typeId: 't', count: 5 }], createdBy: 'p1', intel: { profiles: ['p1'], groups: [] }, linked: [{ kind: 'country', id: 'LB' }], visibility: { mode: 'custom', allowedProfiles: ['p1'], allowedGroups: [] } };
  const state = {
    items: [item, { id: 'b', linked: [{ kind: 'item', id: 'a' }] }], countries: { LB: { linked: [{ kind: 'item', id: 'a' }] } }, layers: [{ id: 'l', visibility: { mode: 'admin' } }],
    profiles: [{ id: 'p1', role: 'delegate', username: 'x', displayName: 'Delege X', groupIds: [] }], groups: [], factions: [{ id: 'f' }],
    battles: [{ basis: [{ itemId: 'a' }] }, { basis: [{ itemId: 'a' }], applied: true }, { basis: [{ itemId: 'z' }] }],
    bulletins: [{ itemId: 'a' }, { itemId: 'z' }], lastSeen: [], session: { prepared: [{ reveal: { items: ['a'] } }, { itemId: 'a' }] },
  };
  const w = SD.splitWarnings({ item, keep: 'command', byType: false, typeNames: false, safe: false, rows: [SD.newRow({ pattern: '{ad} {n}' })] }, state);
  for (const want of ['1 uygulanmamış rapor', '2 hazır güncelleme', '1 bülten', '3 varlık', 'Delege X parçaları da görür', 'istihbaratla açık', 'Delege X oluşturdu']) assert.ok(w.some((x) => x.includes(want)), `${want}: ${w.join('|')}`);
  assert.equal(w.some((x) => x.includes('adları ve rozetleri')), false);
  const named = SD.splitWarnings({ item, keep: 'command', byType: true, typeNames: true, safe: false, rows: [] }, state);
  assert.ok(named.some((x) => x.includes('adları ve rozetleri')));
});

test('onizleme ve sunucu ayni: penceredeki ayrinti tablosu yazilan parcalarla birebir', async () => {
  const id = unit('Karma', [['Asker', 8000], ['Tank', 400], ['Obüs', 50]]);
  const { p } = await openNow(id);
  eqParts(3);
  const det = q('.zm-split-detail');
  det.open = true;
  fire(det, 'toggle');
  const table = qa('.zm-split-table tr').map((tr) => tr.querySelectorAll('td').map((c) => c.textContent));
  assert.deepEqual(table.slice(2), [['2.667', '133', '17', '2.817'], ['2.667', '133', '17', '2.817'], ['2.666', '134', '16', '2.816']]);
  const plan = { ...SD.splitRequest({ item: raw(id), rest: 'main', keep: 'command', spreadKm: 5, rows: [SD.newRow({ count: 3, pattern: '{ad} {n}' })], level: 'custom', levelText: '', mainTitle: 'Karma', keepHq: false }) };
  const r = splitItem(raw(id), plan, store.raw.unitTypes, { open: openNames(store.raw, raw(id)) });
  okBtn().click();
  assert.equal(await p, true);
  assert.deepEqual(store.raw.items.filter((it) => it.commandId === id).map((it) => it.forces), r.parts.map((x) => x.forces));
});

// ---------------------------------------------------------------- birlestirme

async function openMerge(ids, opts) { const p = MD.openMergeDialog(ids, opts); await wait(40); return { p }; }

test('7.6: kalacak ikon onerisi: istenen, komutanlik, en buyuk', () => {
  const mk = (id, n, more = {}) => ({ id, forces: [{ typeId: 't', count: n }], ...more });
  assert.equal(MD.suggestInto([mk('a', 5), mk('b', 9), mk('c', 1)]), 'b');
  assert.equal(MD.suggestInto([mk('a', 5), mk('b', 9), mk('c', 1, { command: { level: 'army' } })]), 'c');
  assert.equal(MD.suggestInto([mk('a', 5), mk('b', 9)], 'a'), 'a');
});

test('4.1, 7.6: birlestirme: liste, ad, tur tur toplam, durum; tek islem, kalan secilir', async () => {
  const a = unit('A', [['Asker', 100], ['Tank', 5]]);
  const b = unit('B', [['Asker', 50]], { ammo: 40 });
  const c = unit('C', [['Obüs', 7]]);
  const { p } = await openMerge([a, b, c]);
  assert.equal(qa('[data-into]').length, 3);
  assert.equal(q(`[data-into="${a}"]`).checked, true);
  assert.equal(q('[data-merge="title"]').value, 'A');
  assert.ok(q('.zm-split-total').textContent.startsWith('Toplam 162 birim'));
  assert.deepEqual(qa('.zm-merge-rows li').map((n) => n.textContent), ['Asker: 150', 'Tank: 5', 'Obüs: 7']);
  assert.ok(q('.zm-merge-state').textContent.includes('Cephane%81'));
  check(q(`[data-into="${b}"]`));
  assert.equal(q('[data-merge="title"]').value, 'B', 'elle yazilmamis ad kalan ikonunki');
  type(q('[data-merge="title"]'), 'Birleşik');
  check(q(`[data-into="${a}"]`));
  assert.equal(q('[data-merge="title"]').value, 'Birleşik', 'elle yazilan korunur');
  okBtn().click();
  assert.equal(await p, true);
  assert.deepEqual(Object.keys(sent[0]).sort(), ['expect', 'ids', 'into', 'kind', 'title', 'visibility']);
  assert.deepEqual([sent[0].into, sent[0].title, sent[0].visibility, sent[0].expect.length], [a, 'Birleşik', 'keep', 3]);
  assert.deepEqual([raw(b), raw(c), total(raw(a)), raw(a).title], [null, null, 162, 'Birleşik']);
  assert.deepEqual(store.selection, { kind: 'item', id: a });
  assert.equal(announced.at(-1), '3 birlik birleşti. Ctrl+Z geri alır.');
});

test('4.7: taraf farki, kilitli katman ve tavan pencerede yazar, Birleştir kapali', async () => {
  const a = unit('A', [['Asker', 100]]);
  const b = unit('B', [['Asker', 50]], { factionId: F2 });
  let d = await openMerge([a, b]);
  assert.equal(errorText(), 'Yalnız aynı tarafın birlikleri birleşir');
  assert.equal(okBtn().disabled, true);
  btn('Vazgeç').click();
  await d.p;
  const x = unit('X', [['Asker', 6000000]]);
  const y = unit('Y', [['Asker', 6000000]]);
  d = await openMerge([x, y]);
  assert.equal(errorText(), 'Asker: sayı 10.000.000\'u aşıyor');
  btn('Vazgeç').click();
  await d.p;
  act('layer:update', { id: LAYER, patch: { locked: true } });
  sync();
  d = await openMerge([x, y]);
  assert.match(errorText(), /^"X" kilitli katmanda/);
  btn('Vazgeç').click();
  await d.p;
  assert.equal(await MD.openMergeDialog([a]), false);
});

test('4.3: gizli gucu acan birlestirme onay ister (expose ozeti); ortak gorunurluk istemez; kazanan ve kaybeden adiyla', async () => {
  const foe = makeProfile({ username: 'dusman', displayName: 'Düşman girişi', role: 'delegate', passHash: HASH });
  const ally = makeProfile({ username: 'dost', displayName: 'Dost girişi', role: 'delegate', passHash: HASH });
  S.profiles.push(foe, ally);
  act('faction:update', { id: F1, patch: { parties: { profiles: [ally.id], groups: [] } } });
  const vis = (...ids) => ({ visibility: { mode: 'custom', allowedProfiles: ids, allowedGroups: [] } });
  const a = unit('Açık', [['Asker', 100]], vis(foe.id, ally.id));
  const b = unit('Gizli', [['Asker', 50]], vis(ally.id));
  let d = await openMerge([a, b]);
  assert.ok(q('.zm-merge-confirm').textContent.includes('Yeni görecek ya da daha kesin görecek: Düşman girişi'), 'SPEC-v28 2: onay ve kazanan adlari birinci katta');
  assert.equal(q('.zm-merge-confirm').closest('.zm-merge-first') !== null, true);
  assert.equal(okBtn().disabled, true, 'onaysiz kapali');
  const box1 = q('[data-merge="expose"]');
  assert.ok(box1);
  check(box1);
  assert.equal(okBtn().disabled, false);
  check(q('[data-vis="common"]'));
  assert.equal(q('[data-merge="expose"]'), null);
  assert.equal(okBtn().disabled, false);
  assert.ok(q('.zm-merge-vis').textContent.includes('Artık göremeyecek ya da daha az görecek: Düşman girişi'));
  check(q('[data-vis="keep"]'));
  assert.equal(okBtn().disabled, true, 'secim degisince onay sifirlanir');
  check(q('[data-merge="expose"]'));
  okBtn().click();
  assert.equal(await d.p, true);
  assert.match(sent[0].expose, /^[0-9a-f]{8}$/);
  assert.equal(total(raw(a)), 150);
  const c = unit('Ortak', [['Asker', 10]], vis(foe.id));
  const e = unit('Hiç', [['Asker', 10]], vis(ally.id));
  d = await openMerge([c, e]);
  check(q('[data-vis="common"]'));
  assert.ok(q('.zm-merge-vis').textContent.includes('Kendi tarafına göster'), 'kendi tarafi kaybediyor');
  assert.equal(q('[data-merge="reveal"]').checked, true, 'varsayilan acik');
  check(q('[data-merge="reveal"]'), false);
  assert.ok(q('.zm-merge-vis').textContent.includes('Birleşik birliği hiçbir giriş görmeyecek'));
  check(q('[data-merge="reveal"]'), true);
  okBtn().click();
  assert.equal(await d.p, true);
  assert.match(sent[1].reveal.key, /^[0-9a-f]{8}$/);
  const left = raw(c) || raw(e);
  assert.deepEqual(left.visibility.allowedProfiles, [ally.id]);
});

test('4.5, 7.6: bolunmusleri geri birlestir: kalan komutanlik, "Komutanlık kalksın" acik; sonuc ilk hal', async () => {
  const id = unit('Tümen', [['Asker', 1003], ['Tank', 17]], { ammo: 70, veterancy: 1, battles: 2 });
  const before = { ...raw(id) };
  const d = await openNow(id);
  okBtn().click();
  assert.equal(await d.p, true);
  const kids = store.raw.items.filter((it) => it.commandId === id).map((it) => it.id);
  const m = await openMerge([id, ...kids], { into: id, dissolve: true });
  assert.equal(q(`[data-into="${id}"]`).checked, true);
  assert.equal(q('[data-merge="dissolve"]').checked, true);
  okBtn().click();
  assert.equal(await m.p, true);
  assert.equal(sent.at(-1).dissolve, true);
  for (const k of ['forces', 'ammo', 'veterancy', 'battles', 'command', 'title', 'geometry']) assert.deepEqual(raw(id)[k], before[k], k);
  // bagli baska oge varken komutanlik kalkamaz
  const id2 = unit('Kalan', [['Asker', 100]]);
  const d2 = await openNow(id2);
  okBtn().click();
  await d2.p;
  const kids2 = store.raw.items.filter((it) => it.commandId === id2).map((it) => it.id);
  const m2 = await openMerge([id2, kids2[0]], { into: id2, dissolve: true });
  assert.equal(q('[data-merge="dissolve"]').disabled, true);
  btn('Vazgeç').click();
  await m2.p;
});

test('4.2, 4.6: gizli liste kutusu forcesHidden: false yollar; uyarilar; arada degisince yenilenir', async () => {
  const a = unit('A', [['Asker', 100]], { forcesHidden: true });
  const b = unit('B', [['Asker', 50]], { description: 'not' });
  const d = await openMerge([a, b]);
  assert.ok(q('.zm-split-warn').textContent.includes('Açıklaması ya da görseli silinecek birlikler: B'));
  assert.equal(q('[data-merge="hidden"]').checked, true);
  check(q('[data-merge="hidden"]'), false);
  const ex = q('[data-merge="expose"]');
  assert.ok(ex, 'gizli guc aciliyor: onay');
  check(ex);
  act('item:update', { id: b, patch: { forces: [{ typeId: T.Asker, count: 70 }] } });
  sync();
  assert.equal(q('.zm-split-note').textContent, 'Birlikler bu arada değişti; önizleme yenilendi.');
  assert.ok(q('.zm-split-total').textContent.startsWith('Toplam 170 birim'));
  assert.equal(okBtn().disabled, true, 'onay yeniden istenir');
  check(q('[data-merge="expose"]'));
  okBtn().click();
  assert.equal(await d.p, true);
  assert.equal(sent[0].forcesHidden, false);
  assert.equal('forcesHidden' in raw(a), false);
});

test('kaynak: iki pencere LF, iki dilli, uzun tire ve kivrik tirnak yok', () => {
  for (const f of ['split-dialog', 'merge-dialog']) {
    const src = fs.readFileSync(new URL(`public/js/${f}.js`, ROOT), 'utf8');
    assert.equal(src.includes('\r'), false, f);
    assert.equal(/[—‘’“”]/.test(src), false, f);
    for (const m of src.matchAll(/\bt\(('(?:[^'\\]|\\.)*')\s*\)/g)) assert.fail(`${f}: tek dilli metin ${m[1]}`);
  }
  assert.equal(typeof open, 'function');
});

test('gecis 2: hazir boyut ve hizli alanlar birbirini izler; birlikten buyuk "parca basina" onerilmez', async () => {
  const id = unit('9. Tümen', [['Asker', 10000]]);
  let d = await openNow(id);
  q('[data-preset="platoon"]').click();
  assert.equal(q('[data-row="0"][data-col="count"]').value, '33');
  assert.deepEqual([q('[data-split="eq"]').value, q('[data-split="per"]').value], ['33', '300'], 'Takim (300): 33 parca, parca basina 300');
  perPart(2000);
  assert.equal(q('[data-split="eq"]').value, '5', 'parca basina 2000: 5 parca');
  eqParts(8);
  assert.equal(q('[data-split="per"]').value, '1250', '8 esit parca: 1250');
  btn('Vazgeç').click();
  await d.p;
  const small = unit('Küçük Birlik', [['Asker', 620]]);
  d = await openNow(small);
  assert.equal(q('[data-split="per"]').value, '500', '620lik birlikte ilk oneri birlikten kucuk en buyuk hazir boyut');
  btn('Vazgeç').click();
  await d.p;
});

test('gecis 3: Birini ayir, satir silme ve tablo duzeltmesi hizli alanlari tablodan gunceller; karisik tabloda parca basina bos', async () => {
  const pure = (rows) => SD.quickValues(rows.map((r) => SD.newRow(r)), 10000);
  assert.deepEqual(pure([{ count: 32, mode: 'number', value: 300 }, { count: 1, mode: 'number', value: 300 }]), { eq: 33, per: 300 });
  assert.deepEqual(pure([{ count: 32, mode: 'number', value: 300 }, { count: 1, mode: 'number', value: 400 }]), { eq: 33, per: null });
  assert.deepEqual(pure([{ count: 8 }]), { eq: 8, per: 1250 });
  assert.deepEqual(pure([{ count: 3, mode: 'percent', value: 20 }]), { eq: 3, per: null }, 'yuzde satiri parca basina sayi degil');
  const id = unit('9. Tümen', [['Asker', 10000]]);
  const d = await openNow(id);
  const quick = () => [q('[data-split="eq"]').value, q('[data-split="per"]').value];
  q('[data-preset="platoon"]').click();
  btn('Birini ayır').click();
  assert.deepEqual([q('[data-row="0"][data-col="count"]').value, q('[data-row="1"][data-col="count"]').value], ['32', '1']);
  assert.deepEqual(quick(), ['33', '300'], '32 + 1 parca, hepsi 300');
  type(q('[data-row="1"][data-col="value"]'), 400);
  assert.deepEqual(quick(), ['33', ''], 'ayrilan parca 400: parca basina tek sayi yok');
  type(q('[data-row="0"][data-col="count"]'), 20);
  assert.deepEqual(quick(), ['21', ''], 'adet duzeltmesi parca sayisina yansir');
  qa('.zm-split-del')[1].click();
  assert.deepEqual(quick(), ['20', '300'], 'satir silinince yeniden tek boy');
  btn('Satır ekle').click();
  assert.deepEqual(quick(), ['21', ''], 'kendi denemem: satir ekleyince parca sayisi toplam adeti izler, karisik tabloda parca basina bos');
  qa('.zm-split-del')[1].click();
  assert.deepEqual(quick(), ['20', '300']);
  perPart('');
  assert.match(errorText(), /Parça başına birim sayısını yazın/);
  assert.equal(okBtn().disabled, true);
  btn('Vazgeç').click();
  await d.p;
});
