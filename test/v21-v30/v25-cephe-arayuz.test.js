// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v25 6.5-6.14 ve 8 (kol 4) istemci: catisma penceresinin
// durumu ve secenekleri, saldiri yollari ve sag tik, hedef secme kipleri, rapor gruplari, kisayol tablosu ve dagitici, kontrol
// gruplari, arac cubugu. Sahte DOM: v18-panel-sahte-dom.js. Catisma soyut oyun puanidir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import { installFakeDom, FakeEl } from '../yardimcilar/v18-panel-sahte-dom.js';

const ROOT = new URL('../../', import.meta.url);
registerHooks({ resolve(s, c, n) { return s.startsWith('/shared/') ? n(new URL('.' + s, ROOT).href, c) : n(s, c); } });
const read = (rel) => fs.readFileSync(new URL(rel, ROOT), 'utf8').replace(/\r\n/g, '\n');

const { body } = installFakeDom();
const docCapture = [];
document.addEventListener = (ev, fn, opt) => { if (ev === 'keydown' && opt === true) docCapture.push(fn); };
globalThis.innerWidth = 1440;
globalThis.innerHeight = 900;
globalThis.getSelection = () => ({ isCollapsed: true });
for (const id of ['map-wrap', 'map', 'modal-root', 'screen-app', 'toolbar', 'status-measure']) { const n = new FakeEl('div'); n.id = id; body.append(n); }
const mapEl = document.getElementById('map');
const panned = [];
const zooms = [];
const fakeMap = {
  on() { return this; }, off() {}, fire() {}, getZoom: () => 6, getContainer: () => mapEl, wrapLatLng: (x) => x, getMaxZoom: () => 18,
  getSize: () => ({ x: 0, y: 0 }), panBy: (p) => panned.push(p), zoomIn: () => zooms.push(1), zoomOut: () => zooms.push(-1),
};
globalThis.L = { DomEvent: { stopPropagation() {} }, latLng: (a, b) => ({ lat: a, lng: b }) };

const { store } = await import('../../public/js/store.js');
const ui = await import('../../public/js/ui.js');
const B = await import('../../public/js/battle.js');
const AT = await import('../../public/js/attack.js');
const SH = await import('../../public/js/shortcuts.js');
const SK = await import('../../public/js/shortcut-keys.js');
const CG = await import('../../public/js/control-groups.js');
const P = await import('../../public/js/pick.js');
const API = await import('../../public/js/api.js');
const { setLang } = await import('../../shared/i18n.js');
const inLang = (lang, fn) => { setLang(lang, { reload: false }); try { return fn(); } finally { setLang('tr', { reload: false }); } };

const ADMIN = { id: 'p_admin', role: 'admin', username: 'km', displayName: 'Kriz Masası', groupIds: [] };
const DEL = { id: 'p_del', role: 'delegate', username: 'taraf', displayName: 'Taraf', groupIds: [], canEdit: true };
const toasts = [];
const ctx = { store, map: fakeMap, op: async () => ({}), ui: { ...ui, toast: (text) => toasts.push(text), guard: async (p) => p } };

// Kuzey: ordu > kol (k1, k2), ordu dogrudan u4, serbest s1; Guney: tumen (kendi birligi yok) > g1, g2; bagsiz g3
const at = (x) => ({ type: 'Point', coordinates: [x, 33] });
const unit = (id, f, x, extra = {}) => ({ id, type: 'marker', layerId: 'l1', title: id.toUpperCase(), factionId: f, geometry: at(x), forces: [{ typeId: 'inf', count: 100 }], visibility: { mode: 'inherit' }, ...extra });
const world = () => ({
  session: { id: 's_k4', rev: 1, name: 'Deneme' }, me: ADMIN, profiles: [ADMIN, DEL], groups: [],
  layers: [{ id: 'l1', name: 'Açık', order: 0, visibility: { mode: 'public' } }, { id: 'l2', name: 'Kilitli', order: 1, locked: true, visibility: { mode: 'public' } }],
  factions: [{ id: 'f_n', name: 'Kuzey', color: '#334455' }, { id: 'f_s', name: 'Güney', color: '#556677' }],
  relations: { 'f_n|f_s': 'hostile' },
  unitTypes: [{ id: 'inf', name: 'Piyade', category: 'infantry' }, { id: 'how', name: 'Obüs', category: 'artillery', rangeKm: 30 }],
  items: [
    unit('ordu', 'f_n', 35, { title: '1. Ordu', command: { level: 'army' } }),
    unit('kol', 'f_n', 35.1, { title: 'Kolordu', command: { level: 'corps' }, commandId: 'ordu', forces: [] }),
    unit('k1', 'f_n', 35.2, { commandId: 'kol' }), unit('k2', 'f_n', 35.3, { commandId: 'kol', forces: [{ typeId: 'how', count: 6 }] }),
    unit('u4', 'f_n', 35.4, { commandId: 'ordu' }), unit('s1', 'f_n', 35.45),
    unit('bos', 'f_n', 35.46, { forces: [] }),
    unit('tumen', 'f_s', 36, { title: 'Tümen', command: { level: 'division' }, forces: [] }),
    unit('g1', 'f_s', 35.9, { commandId: 'tumen' }), unit('g2', 'f_s', 36.3, { commandId: 'tumen' }), unit('g3', 'f_s', 36.5),
    unit('kilit', 'f_n', 35.5, { layerId: 'l2' }),
  ],
  countries: {}, palette: [], battles: [],
});
function fresh(me = ADMIN) {
  store.reset();
  store.setState({ ...world(), me });
  store.connected = true;
  toasts.length = 0;
}

// ---------------------------------------------------------------- 6.6-6.10 pencere durumu

test('6.7, 11.7: her acilis yolunda B yani yalniz hedeftir; boy varsayilani Kucuk, komutanlik tohumu', () => {
  fresh();
  const ids = (st) => [[...st.a], [...st.b]];
  assert.deepEqual(ids(B.newBattleState({ itemId: 'k1' })), [['k1'], []], 'bugunku tek ikon');
  const sel = B.newBattleState({ sideA: ['k1', 'k2', 'g3', 'bos'], sideB: ['g1'] });
  assert.deepEqual(ids(sel), [['k1', 'k2'], ['g1']]);
  assert.deepEqual([sel.size, sel.dropped], ['small', { unable: 1, same: 1 }], 'savasamayan ve hedefle ayni taraftaki dusulur');
  const cmd = B.newBattleState({ commandA: 'kol', sideB: ['g1'], size: 'command' });
  assert.equal(cmd.size, 'command');
  assert.deepEqual(ids(cmd), [['k2', 'k1'], ['g1']], 'komutanligin kendi birligi yok: en yakin bagli birlik tohum, kapsam butun birlikleri');
  const tgt = B.newBattleState({ sideA: ['k1'], commandB: 'tumen' });
  assert.deepEqual(ids(tgt), [['k1'], ['g1']], 'hedef komutanlik: A\'ya en yakin savasabilen bagli birlik');
  assert.match(B.scopeNotes(tgt)[0], /Hedef komutanlık Tümen: savaşacak birlik G1/);
  const own = B.newBattleState({ commandA: 'ordu', sideB: ['g1'], size: 'command' });
  assert.deepEqual(ids(own)[0].sort(), ['k1', 'k2', 'ordu', 'u4'], 'ic ice: commandA kademesi; kendi birligi tohum');
  assert.equal(B.newBattleState({ sideA: ['s1'], sideB: ['g1'], size: 'front' }).size, 'small', 'komutanligi olmayan yan cepheye gecemez');
});

test('6.6: boy secenekleri; hicbir yanda komutanlik yoksa grup cizilmez; cephe nedeniyle kapali; TR ve EN', () => {
  fresh();
  assert.deepEqual(B.sizeChoices(B.newBattleState({ sideA: ['s1'], sideB: ['g3'] })), []);
  const st = B.newBattleState({ sideA: ['k1'], sideB: ['g3'] });
  const c = B.sizeChoices(st);
  assert.deepEqual(c.map((x) => [x.key, x.disabled, x.checked]), [['small', false, true], ['command', false, false], ['front', true, false]]);
  assert.equal(c[0].label, 'Küçük: 1 x 1, yalnız seçilenler');
  assert.equal(c[1].label, 'Komutanlıkla saldırı: 2 x 1');
  assert.equal(c[2].why, 'Hedef bir komutanlığa bağlı değil');
  assert.match(c[1].meta, /^Kuvvet A: 2 birlik · değer [\d.]+ · birlik türü 2 \/ 1\.800 · Kuvvet B: 1 birlik · değer [\d.]+ · birlik türü 1 \/ 1\.800 · en yakın uzaklık [\d,]+ km$/);
  const en = inLang('en', () => B.sizeChoices(B.newBattleState({ sideA: ['k1'], sideB: ['g1'] })));
  assert.deepEqual(en.map((x) => x.label), ['Small: 1 x 1, only the selected', 'Command attack: 2 x 1', 'Front battle: all units of both commands, 2 x 2']);
  const noA = B.sizeChoices(B.newBattleState({ sideA: ['s1'], sideB: ['g1'] }));
  assert.equal(noA[1].why, 'Saldıran bir komutanlığa bağlı değil');
});

test('6.6: boy ve yan kapsami gecisi yan etkisiz; cikarilan korunur; fronts yalniz kapsami tek komutanlik olan yanda', () => {
  fresh();
  const st = B.newBattleState({ sideA: ['k1'], sideB: ['g1'] });
  B.chooseSize(st, 'front');
  B.rebuildSides(st);
  assert.deepEqual([[...st.a], [...st.b]], [['k1', 'k2'], ['g1', 'g2']]);
  assert.deepEqual(B.frontsParam(st, [...st.a], [...st.b]), { fronts: { a: 'kol', b: 'tumen' } });
  st.removed.a.add('k2');
  B.chooseSize(st, 'small');
  B.rebuildSides(st);
  assert.deepEqual(B.frontsParam(st, [...st.a], [...st.b]), {}, 'Kucuk cephe gondermez');
  B.chooseSize(st, 'front');
  B.rebuildSides(st);
  assert.deepEqual([...st.a], ['k1'], 'elle cikarilan geri gelmez');
  const up = B.scopeChoices(st, 'a');
  assert.deepEqual(up.map((x) => x.label), ['Yalnız seçilenler', 'Kolordu: bütün birlikleri', 'Bir üst: 1. Ordu']);
  B.chooseScope(st, 'a', 2);
  B.rebuildSides(st);
  assert.equal(st.size, 'separate');
  assert.deepEqual([...st.a].sort(), ['k1', 'ordu', 'u4']);
  assert.deepEqual(B.frontsParam(st, [...st.a], [...st.b]), { fronts: { a: 'ordu', b: 'tumen' } });
  assert.equal(B.sizeChoices(st).at(-1).label, 'Ayrı ayarlandı: 3 x 2');
});

test('6.10, 6.1: tavan sorunu pencereyi kapatir; sayac; 40 ustunde satir yazilir', () => {
  fresh();
  const many = Array.from({ length: 125 }, (_, i) => unit(`m${i}`, 'f_n', 34 + i * 0.001, { commandId: 'kol' }));
  store.applyPatch({ items: { upsert: many } });
  const st = B.newBattleState({ sideA: ['k1'], sideB: ['g1'], size: 'command' });
  assert.equal(st.a.size, 120);
  assert.match(B.scopeNotes(st).join(' '), /Kuvvet A: Karşı yana en yakın 120 birlik alındı, 7 birlik dışarıda \(birlik sınırı\)\./);
  assert.equal(B.sideIssue(st), '');
  st.picked.a.add('m0');
  st.picked.a.add('m1');
  B.rebuildSides(st);
  assert.ok(st.a.size > 120);
  assert.equal(B.sideIssue(st), `Kuvvet A: Bir yanda en fazla 120 birlik olabilir`);
  assert.equal(B.sideCountText(41, 50), '41 / 120 birlik · birlik türü 50 / 1800');
  assert.equal(B.sideCountText(40, 50), '40 / 120 birlik');
});

// ---------------------------------------------------------------- 6.14 rapor

test('6.14: cephe raporu basligi ve gruplari; kayipli grup acik; cephe yoksa bugunku baslik', () => {
  fresh();
  const line = (lost) => ({ typeId: 'inf', name: 'P', category: 'infantry', before: 10, after: 10 - lost, lost });
  const rep = {
    sides: [{ key: 'A', factions: ['f_n'], units: [{ itemId: 'k1', lines: [line(2)] }, { itemId: 'k2', lines: [line(0)] }, { itemId: 's1', lines: [line(0)] }, { itemId: 'x', role: 'screen', lines: [] }] },
      { key: 'B', factions: ['f_s'], units: [{ itemId: 'g1', lines: [line(0)] }] }],
    front: { a: { commandId: 'kol', name: 'Kolordu', level: 'corps', groups: [{ commandId: 'kol', name: 'Kolordu', itemIds: ['k1'] }, { commandId: 'ordu', name: '1. Ordu', itemIds: ['k2'] }] } },
  };
  assert.equal(B.frontTitle(rep), 'Kolordu ile Güney: 3 x 1 birlik');
  assert.equal(inLang('en', () => B.frontTitle(rep)), 'Kolordu against Güney: 3 x 1 units');
  assert.deepEqual(B.frontGroups(rep, rep.sides[0]).map((g) => [g.name, g.units.length, g.lost, g.open]), [['Kolordu', 1, 2, true], ['1. Ordu', 1, 0, false], ['Komutanlığa bağlı olmayanlar', 1, 0, false]]);
  assert.equal(B.frontGroups(rep, rep.sides[1]), null);
  assert.equal(B.frontTitle({ sides: rep.sides }), '');
  // yeniden simule et: cephe alani ayni yanlarla korunur
  assert.deepEqual(B.paramsOf({ ...rep, rounds: 4 }).fronts, { a: 'kol' });
});

// ---------------------------------------------------------------- 6.5 saldiri yollari

test('6.5: secim yokken bugunku uc satir; secim varken dusman ikonda baslik, iki satir ve "Oteki saldiri secenekleri"', () => {
  fresh();
  assert.deepEqual(AT.attackRows('g1').map((r) => r.label), ['Çatışma başlat…']);
  store.selectMany(['k1', 'k2', 'g3']);
  const rows = AT.attackRows('g1');
  assert.deepEqual(rows.map((r) => r.head || r.label), ['Saldır', 'Seçili 2 birlikle saldır', 'Seçili 1 birlikle uzaktan vur', 'Öteki saldırı seçenekleri']);
  assert.deepEqual(rows[3].sub.map((r) => r.label), ['Çatışma başlat…']);
  assert.equal(rows[1].hint, 'F');
  // dost ikon: bugunku satirlar
  store.selectMany(['k1', 'k2']);
  assert.deepEqual(AT.attackRows('u4').map((r) => r.label), ['Çatışma başlat…']);
  // secimin icindeki ikon: satirlar secimin tamamina
  const inside = AT.attackRows('k1');
  assert.deepEqual(inside.map((r) => r.head || r.label), ['Seçili 2 birlik', 'Saldır…', 'Uzaktan vur…', 'Öteki saldırı seçenekleri']);
  inside[1].onClick();
  assert.deepEqual(store.pick, { mode: 'attack', ids: ['k1', 'k2'], commandId: null, spec: null });
  store.setPick(null);
  // tek komutanlik secili
  store.select({ kind: 'item', id: 'kol' });
  assert.equal(AT.attackRows('g1')[1].label, 'Kolordu ile saldır, 2 birlik');
  // savasamayan secim: satir kapali ve nedeni yazar
  store.selectMany(['bos', 's1']);
  store.applyPatch({ items: { upsert: [{ ...store.rawItem('s1'), forces: [] }] } });
  const off = AT.attackRows('g1');
  assert.equal(off[1].disabled, true);
  assert.equal(off[1].label, 'Seçili 0 birlikle saldır (Seçimde savaşacak birlik yok)');
  assert.equal(store.selectedItemIds().length, 2, 'menu secimi degistirmez');
});

test('6.5, 6.7: hedef komutanlik: birliksizse satir kapali; birlik secimi hedef komutanligin birliklerini acmaz', () => {
  fresh();
  store.selectMany(['k1', 'k2']);
  const rows = AT.attackRows('tumen');
  assert.equal(rows[1].disabled, false, 'tumenin bagli birlikleri var');
  store.applyPatch({ items: { upsert: ['g1', 'g2'].map((id) => ({ ...store.rawItem(id), forces: [] })) } });
  const off = AT.attackRows('tumen');
  assert.equal(off[1].disabled, true);
  assert.match(off[1].label, /Bu komutanlığın savaşacak birliği yok/);
});

test('7.4: hedef secme kipleri: gecersiz tikta neden, gecerli tikta pencere; F secimsiz bir sey acmaz; delege acamaz', () => {
  fresh();
  AT.initAttack(ctx);
  P.initPick(ctx);
  assert.equal(AT.openAttackFromSelection(), false);
  assert.match(toasts.at(-1), /Saldırmak için önce birlik seçin/);
  store.selectMany(['k1', 'k2']);
  assert.equal(AT.openAttackFromSelection(), true);
  assert.equal(store.pick.mode, 'attack');
  const bar = () => document.getElementById('map-wrap').querySelector('.zm-pickbar');
  assert.match(bar().textContent, /Hedef seçin: 2 birlik saldıracak/);
  store.emit('pick:item', { id: 'u4' });
  assert.match(bar().textContent, /Hedef aynı tarafta/);
  store.emit('pick:item', { id: 'bos' });
  assert.match(bar().textContent, /Bu ikonda savaşacak birlik yok/);
  assert.equal(store.pick.mode, 'attack', 'gecersiz tikta kip acik');
  store.setPick(null);
  assert.equal(AT.openStrikeFromSelection(), true);
  assert.match(bar().textContent, /1 birlik uzaktan vuracak/);
  store.setPick(null);
  assert.equal(AT.openAttackFromCommand('kol'), true);
  assert.match(bar().textContent, /Kolordu ile saldırı, 2 birlik/);
  store.setPick(null);
  fresh(DEL);
  store.select({ kind: 'item', id: 'k1' });
  assert.equal(AT.openAttackFromSelection(), false);
  assert.deepEqual(AT.attackRows('g1').map((r) => r.label), ['Çatışma başlat…']);
});

test('6.13: secimden vurus: yalniz vurabilen ve menzildekiler; kalanlar nedeniyle; sinir', () => {
  fresh();
  const near = unit('top', 'f_n', 35.8, { forces: [{ typeId: 'how', count: 4 }] });
  store.applyPatch({ items: { upsert: [near] } });
  const r = B.strikeSplit(['k2', 'top', 'k1', 'g3', 'bos'], 'g1');
  assert.deepEqual(r.ids, ['top']);
  assert.deepEqual(r.out.map((x) => [x.id, x.why]).sort(), [['bos', 'unable'], ['g3', 'same'], ['k1', 'weapon'], ['k2', 'range']]);
  assert.deepEqual(B.strikeSplit(['k2', 'top'], null).ids, ['k2', 'top'], 'hedef yokken menzil sorulmaz');
});

// ---------------------------------------------------------------- 8 kisayollar

test('8.1, 8.4: tablo: her tus bir kez (kipine gore), TR ve EN, gruplar gecerli, ipuclari tablodan', () => {
  const seen = new Set();
  for (const r of SH.SHORTCUTS) {
    if (r.mouse) continue;
    for (const k of r.keys) {
      const key = `${r.scope || ''}|${k.join('+')}`;
      assert.equal(seen.has(key), false, `iki kez: ${key}`);
      seen.add(key);
    }
  }
  const groups = new Set(SH.GROUPS.map((g) => g.key));
  for (const r of SH.SHORTCUTS) {
    assert.ok(groups.has(r.group), r.id);
    assert.ok(['all', 'author', 'admin'].includes(r.level), r.id);
    const tr = inLang('tr', () => r.label);
    const en = inLang('en', () => r.label);
    assert.ok(tr && en, r.id);
    if (!r.id.startsWith('tool.')) assert.notEqual(tr, en, r.id);
    assert.equal(/[—‘’“”]/.test(tr + en), false, r.id);
    assert.ok(r.hintOnly || typeof r.run === 'function', `${r.id} dagiticida`);
  }
  assert.deepEqual(['split', 'merge', 'commandAttach', 'commandCreate', 'commandSelect', 'attack', 'strike', 'multiMode', 'focus', 'nextUnit', 'prevUnit', 'commandLinks', 'lastReport', 'selectVisible', 'search', 'home', 'group'].map(SH.hintOf),
    ['D', 'J', 'K', 'Shift+K', 'H', 'F', 'U', 'Q', 'O', 'N', 'Shift+N', 'Y', 'E', 'Ctrl+A', '/', '0', '1..9']);
  assert.equal(SH.hintOf('tool.marker'), 'M');
  assert.equal(SH.hintOf('focusSelection'), 'O', 'kol 3 adi');
  assert.equal(SH.hintOf('yok'), '');
  assert.deepEqual(SH.keyParts(['Mod', 'Shift', 'Z']), ['Ctrl', 'Shift', 'Z']);
  assert.deepEqual(SH.keyParts(['+']), ['+']);
  for (const r of SH.SHORTCUTS) for (const k of r.keys) for (const p of k) assert.equal(/[^ ]\+[^ ]/.test(p) && p.length > 2, false, `${r.id}: tek parca ${p}`);
});

test('8.8: arama Turkce kucuk harfle, tus adinda ve "HQ" ile; sonuc yoksa bos', () => {
  const find = (q) => SH.shortcutRows({ all: true }).filter((r) => SH.shortcutMatches(r, q)).map((r) => r.id);
  assert.ok(find('hq').includes('commandAttach') && find('KARARGÂH').includes('commandSelect'));
  assert.deepEqual(find('ctrl+a'), ['selectVisible']);
  assert.ok(find('İŞARET').includes('tool.marker'));
  assert.ok(find('BİRLEŞTİR').includes('merge'));
  assert.deepEqual(find('zzzz'), []);
  assert.equal(SH.foldText('IŞIK İz'), 'işik iz');
});

const keyEv = (key, extra = {}) => ({
  key, code: extra.code || '', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, repeat: false, isComposing: false, target: document.body,
  defaultPrevented: false, stopped: false, getModifierState: (m) => (m === 'AltGraph' ? !!extra.altGraph : false),
  preventDefault() { this.defaultPrevented = true; }, stopPropagation() {}, stopImmediatePropagation() { this.stopped = true; }, ...extra,
});
const press = (key, extra) => { const e = keyEv(key, extra); SK.onShortcutKey(e); return e; };

test('8.2, 8.6: dagitici: menude harf olu; agacta oklar kapali, harfler acik; rakam 6 Leaflet\'e gecmez; AltGr+7 grup secmez', () => {
  fresh();
  SK.startShortcuts(ctx);
  store.selectMany(['k1', 'k2']);
  const menu = new FakeEl('div');
  menu.className = 'menu-pop';
  const inside = new FakeEl('button');
  menu.append(inside);
  body.append(menu);
  assert.equal(press('f', { target: inside }).defaultPrevented, false, 'menude harf olu');
  menu.remove();
  const tree = new FakeEl('div');
  tree.setAttribute('role', 'tree');
  const node = new FakeEl('div');
  tree.append(node);
  body.append(tree);
  assert.equal(press('ArrowRight', { target: node }).defaultPrevented, false, 'agacin oku agacta');
  const f = press('f', { target: node });
  assert.equal(f.defaultPrevented && f.stopped, true, 'agaca odakliyken F calisir');
  assert.equal(store.pick.mode, 'attack');
  store.setPick(null);
  tree.remove();
  const six = press('6');
  assert.equal(six.defaultPrevented && six.stopped, true, '6 yutulur');
  assert.deepEqual(zooms, [], 'uzaklastirmaz');
  const altgr = press('{', { code: 'Digit7', ctrlKey: true, altKey: true, altGraph: true });
  assert.equal(altgr.defaultPrevented, false, 'AltGr+7 grup atamaz');
  const slash = press('/', { shiftKey: true, code: 'Digit7' });
  assert.equal(slash.defaultPrevented, true, 'TR-Q Shift+7 arar');
  // rakam grup isine yaramadigi yerde de yutulur (delege, baska arac)
  store.setTool('marker');
  assert.equal(press('6').defaultPrevented, true, 'baska aracta 6 yutulur');
  store.setTool('select');
  fresh(DEL);
  assert.equal(press('6').defaultPrevented, true, 'delegede 6 yutulur');
  assert.deepEqual(zooms, []);
  assert.deepEqual(CG.groupIds(7), [], 'grup atanmadi');
});

test('SPEC-v28 1.1, 0.7: Shift+D ikiye boler (Sec aracinda tek birlik secili); tabloda ve "?" penceresinde D satirinin hemen altinda', () => {
  fresh();
  SK.startShortcuts(ctx);
  assert.equal(SH.hintOf('splitHalf'), 'Shift+D');
  const rows = SH.shortcutRows({ all: true });
  const at = rows.findIndex((r) => r.id === 'splitHalf');
  assert.equal(rows[at - 1].id, 'split');
  assert.equal(rows[at].group, 'units');
  assert.equal(rows[at].label, 'İkiye böl (sayı sormadan)');
  assert.equal(inLang('en', () => SH.SHORTCUTS.find((r) => r.id === 'splitHalf').label), 'Split in half (without asking)');
  store.selectMany(['k1', 'k2']);
  assert.equal(press('D', { shiftKey: true }).defaultPrevented, false, 'iki secimde Shift+D yok');
  store.select({ kind: 'item', id: 's1' });
  store.setTool('marker');
  assert.equal(press('D', { shiftKey: true }).defaultPrevented, false, 'baska aracta yok');
  store.setTool('select');
  const e = press('D', { shiftKey: true });
  assert.equal(e.defaultPrevented && e.stopped, true, 'tek birlikte Shift+D tuketilir');
  assert.match(read('public/js/shortcut-keys.js'), /splitHalf: \{\s*match: letter\('d', true\),[\s\S]{0,220}?run: \(\) => splitInHalf\(selected\(\)\[0\]\)/);
  store.select(null);
});

test('8.2c, 8.2d, 8.2e: onizlemede oklar oynaticinin; sunumda N secmez, + calisir; animasyonda yalniz Esc', () => {
  fresh();
  store.selectMany(['k1', 'k2']);
  store.setPreview({ key: 'r1', data: null });
  const right = press('ArrowRight');
  assert.equal(right.defaultPrevented, false, 'oynatici ilerletir');
  assert.deepEqual(panned, [], 'harita oynamaz');
  store.setPreview(null);
  store.setPresenting(true);
  const sel = store.selectedItemIds();
  assert.equal(press('n').defaultPrevented, false);
  assert.deepEqual(store.selectedItemIds(), sel);
  press('+');
  assert.deepEqual(zooms, [1]);
  assert.equal(press('6').defaultPrevented, false, 'sunumda rakamlar homeview.js\'in');
  store.setPresenting(false);
  zooms.length = 0;
});

test('8.3: tek tuslu kisayollar kapaliyken harf ve + calismaz, Ctrl kisayolu ve okla gezdirme calisir', () => {
  fresh();
  SH.setSingleKeys(false);
  try {
    store.selectMany(['k1', 'k2']);
    assert.equal(press('f').defaultPrevented, false);
    assert.equal(store.pick, null);
    const plus = press('+');
    assert.equal(plus.defaultPrevented, true, 'yutulur, Leaflet de yakinlastirmaz');
    assert.deepEqual(zooms, []);
    press('ArrowLeft');
    assert.deepEqual(panned.at(-1), [-80, 0], 'secim varken de ok haritayi gezdirir');
    assert.equal(SH.letterAllowed(keyEv('m')), false);
    assert.equal(press('1', { code: 'Digit1', ctrlKey: true }).defaultPrevented, true, 'Ctrl+1 calisir');
    assert.deepEqual(CG.groupIds(1), ['k1', 'k2']);
  } finally {
    SH.setSingleKeys(true);
    panned.length = 0;
  }
});

test('8.4, 8.7: kontrol gruplari: Ctrl+rakam atar, Ctrl+Shift ekler, rakam secer, iki basis odaklanir; bos grup; cikista silinir', () => {
  fresh();
  store.selectMany(['k1', 'k2']);
  press('3', { code: 'Digit3', ctrlKey: true });
  store.select({ kind: 'item', id: 'u4' });
  press('#', { code: 'Digit3', ctrlKey: true, shiftKey: true });
  assert.deepEqual(CG.groupIds(3), ['k1', 'k2', 'u4']);
  store.select(null);
  assert.equal(CG.selectGroup(3, { now: 1000 }), true);
  assert.deepEqual(store.selectedItemIds(), ['k1', 'k2', 'u4']);
  assert.equal(CG.selectGroup(4), false);
  assert.match(toasts.at(-1), /^Grup 4 boş\. Ctrl\+4 seçimi bu gruba atar\.$/);
  const key = CG.groupsKey('s_k4', 'p_admin');
  assert.ok(localStorage.getItem(key));
  assert.deepEqual([...CG.parseGroups(JSON.stringify({ 1: ['k1', 'yok', 'k1'], 10: ['x'], 2: 'bozuk' }), (id) => id !== 'yok')], [[1, ['k1']]]);
  assert.equal(CG.parseGroups(JSON.stringify({ 1: Array.from({ length: 600 }, (_, i) => `i${i}`) })).get(1).length, 500);
  // cikis: tarayicinin depo arayuzuyle (key, length)
  const keep = globalThis.localStorage;
  const m = new Map([[key, '{}'], ['nomos.lang', 'tr'], ['nomos.ctrlGroups.s_x.p_y', '{}']]);
  globalThis.localStorage = { get length() { return m.size; }, key: (i) => [...m.keys()][i] ?? null, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) };
  try { API.clearAuth(); } finally { globalThis.localStorage = keep; }
  assert.deepEqual([...m.keys()], ['nomos.lang']);
});

test('8.6: homeview rakami yakalama evresinde yakalar ve Leaflet\'e gecirmez (kaynak)', () => {
  const src = read('public/js/homeview.js');
  assert.match(src, /document\.addEventListener\('keydown', onKey, true\)/);
  assert.match(src, /if \(e\.stopImmediatePropagation\) e\.stopImmediatePropagation\(\);/);
});

test('7.1: arac cubugunda Olc\'ten sonra "Coklu sec (Q)"; yalniz masada; Q ve dugme kipi acar, baska aractan Sec\'e gecer', async () => {
  const D = await import('../../public/js/draw.js');
  fresh();
  mapEl.addEventListener = () => {};
  // sahte DOM innerHTML'i ayristirmaz: sinirlar menusu dugmesinin ic dugumleri
  const qs = FakeEl.prototype.querySelector;
  FakeEl.prototype.querySelector = function (sel) { return qs.call(this, sel) || (/^\.tool-menu-(label|ico)$/.test(sel) ? new FakeEl('span') : null); };
  D.initDraw({ ...ctx, map: { ...fakeMap, pm: null, doubleClickZoom: { enable() {}, disable() {} } } });
  const btn = () => document.getElementById('toolbar').querySelector('[data-tool="multi"]');
  assert.ok(btn(), 'masada dugme var');
  const tools = [...document.getElementById('toolbar').querySelectorAll('.tool-btn')].map((b) => b.dataset.tool);
  assert.equal(tools[tools.indexOf('ruler') + 1], 'multi', 'Olc aracindan hemen sonra');
  assert.equal(btn().getAttribute('aria-label'), 'Çoklu seç (Q)');
  store.setTool('ruler');
  D.toggleMultiMode();
  assert.equal(store.tool, 'select');
  assert.equal(store.multiAdd, true);
  assert.equal(btn().getAttribute('aria-pressed'), 'true');
  D.toggleMultiMode();
  assert.equal(store.multiAdd, false);
  const src = read('public/js/draw.js');
  assert.match(src, /if \(tool\.key === 'ruler' && isFullAdmin\(\)\) bar\.append\(multiButton\(\)\);/);
  assert.match(src, /'aria-pressed': String\(on\), dataset: \{ tool: 'multi' \}/);
  // v49 F-2: secim arada degistiyse hizli ikinci basis odaklanma degil, yeniden secimdir
  store.setTool('select');
  store.selectMany(['k1', 'k2', 'u4']);
  CG.assignGroup(5, store.selectedItemIds());
  assert.equal(CG.selectGroup(5, { now: 9000 }), true);
  store.setTool('ruler');
  assert.deepEqual(store.selectedItemIds(), [], 'arac degisince coklu secim kalkar');
  store.setTool('select');
  CG.selectGroup(5, { now: 9200 });
  assert.deepEqual(store.selectedItemIds(), ['k1', 'k2', 'u4']);
});

test('8.1: draw.js shortcutList tablodan; "?" penceresi arama, baslik, anahtar ve Kimler sutunu', async () => {
  const D = await import('../../public/js/draw.js');
  fresh();
  const rows = D.shortcutList();
  assert.equal(rows.length, SH.SHORTCUTS.length);
  assert.ok(rows.every((r) => Array.isArray(r.keys) && r.levelLabel));
  const acc = read('public/js/main-account.js');
  assert.match(acc, /t\('Tek tuşlu kısayollar', 'Single-key shortcuts'\)/);
  assert.match(acc, /t\('Aramayla eşleşen kısayol yok\.', 'No shortcut matches the search\.'\)/);
  assert.match(acc, /full \? el\('th', \{ scope: 'col' \}, t\('Kimler', 'Who'\)\) : null/);
});

test('8.8: "?" penceresinde tus birlesimi satir sonunda bolunmez (yalniz "/" arasinda kirilir)', () => {
  const src = read('public/js/main-account.js');
  const fn = src.slice(src.indexOf('function keyChips'), src.indexOf('function shortcutsBody'));
  assert.match(fn, /el\('span\.kbd-combo'/, 'her birlesim kendi kutusunda');
  assert.match(read('public/css/map.css'), /\.kbd-combo\s*\{[^}]*white-space:\s*nowrap/);
});

test('8.1: kol 3 dugme ipuclari tablodan okunur ("attach", "command" adlari tablo satirlarina gider)', () => {
  assert.equal(SH.hintOf('attach'), SH.hintOf('commandAttach'));
  assert.equal(SH.hintOf('command'), SH.hintOf('commandCreate'));
  assert.equal(SH.hintOf('attach'), 'K');
  assert.equal(SH.hintOf('command'), 'Shift+K');
});
