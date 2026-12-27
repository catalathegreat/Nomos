// Nomos: kurgusal Model BM kriz haritasi. SPEC-v18 5 (K3) haritadaki coklu secim: ekran disi ayiklamadan korunmaz
// (M1), vurgu oge haritaya yeniden eklenince geri gelir, grup surukleme suruyorsa soluk gorunum de (K-14); cizili hicbir
// ogeye dokunmayan yamada etiket cakismasi yeniden hesaplanmaz (M2). Zararsiz arayuz test kodu. render.js Leaflet'siz
// kurulamadigi icin saf kararlar ice aktarilarak, kancalar kaynakta (mevcut test kalibi) sinanir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import { installFakeDom } from '../yardimcilar/v18-panel-sahte-dom.js';

const ROOT = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});
installFakeDom();
const read = (rel) => fs.readFileSync(new URL(rel, ROOT), 'utf8').replace(/\r\n/g, '\n');
const render = await import('../../public/js/render.js');
const src = read('public/js/render.js');
const slice = (from, to) => src.slice(src.indexOf(from), src.indexOf(to, src.indexOf(from)));

test('pinnedIds coklu secimi icermez; tekli secim, duzenlenen, menu ve gonderim bekleyen korunur', () => {
  const pinned = slice('function pinnedIds()', '// Tek oge (yeni kurulan)');
  assert.ok(pinned.length > 50, 'dilim bulundu');
  assert.equal(/store\.multi|isInMulti|multiLit/.test(pinned), false, 'coklu secim yok');
  for (const k of ['selectedId', 'editingId', 'menuPinId', 'pendingSend', 'sel.kind === \'item\'']) assert.ok(pinned.includes(k), k);
});

test('applyMultiHighlight ekran disindaki ogeyi haritaya eklemez; yalniz cizili ogenin vurgusuna dokunur', () => {
  const fn = slice('function applyMultiHighlight()', 'function refreshInteractivity()');
  assert.equal(/attachEntry\(/.test(fn), false, 'haritaya ekleme yok');
  assert.equal(/restackItems\(/.test(fn), false);
  assert.match(fn, /if \(e && e\.onMap\) \{ setHighlight\(e, false\); multiDrawnChanged = true; \}/);
  assert.match(fn, /if \(e\.onMap\) \{ setHighlight\(e, true\); multiDrawnChanged = true; \}/);
  assert.match(fn, /multiLit = want;/);
});

test('highlightOnAttach: yol her eklenmede yeniden boyanir, ikon yalniz durum degisince', () => {
  for (const type of ['polygon', 'line', 'arrow', 'circle']) {
    assert.equal(render.highlightOnAttach(type, true, true), true, `${type}: yeni <path> sinifsiz doner`);
    assert.equal(render.highlightOnAttach(type, true, false), true);
    assert.equal(render.highlightOnAttach(type, false, true), true, `${type}: secimden cikmis, kalinlik geri alinir`);
    assert.equal(render.highlightOnAttach(type, false, false), false, `${type}: hic secili degil, is yok`);
  }
  for (const type of ['marker', 'label']) {
    assert.equal(render.highlightOnAttach(type, true, true), false, `${type}: ikon zaten vurgulu`);
    assert.equal(render.highlightOnAttach(type, true, false), true);
    assert.equal(render.highlightOnAttach(type, false, true), true, `${type}: ekran disindayken secimden cikti`);
    assert.equal(render.highlightOnAttach(type, false, false), false);
  }
});

test('groupDragFades: yalniz etkin, engellenmemis, iptal edilmemis grup suruklemesi', () => {
  assert.equal(render.groupDragFades({ kind: 'drag', active: true, blocked: false, cancelled: false }), true);
  assert.equal(render.groupDragFades(null), false, 'basis yok (ya da birakis sonrasi yanit bekleniyor)');
  assert.equal(render.groupDragFades({ kind: 'drag', active: false, blocked: false, cancelled: false }), false, 'esik gecilmedi');
  assert.equal(render.groupDragFades({ kind: 'box', active: true, blocked: false, cancelled: false }), false, 'kutu secimi');
  assert.equal(render.groupDragFades({ kind: 'drag', active: true, blocked: true, cancelled: false }), false);
  assert.equal(render.groupDragFades({ kind: 'drag', active: true, blocked: false, cancelled: true }), false);
});

test('attachEntry: vurguyu yeniden kurar ve surukleme suruyorsa soluk gorunumu ekler (K-14); acilis kap sinifina bagli', () => {
  const fn = slice('function attachEntry(entry)', 'function detachEntry(entry)');
  assert.match(fn, /const lit = isSelected\(id\);/);
  assert.match(fn, /if \(highlightOnAttach\(entry\.item\.type, lit, entry\.lit\)\) setHighlight\(entry, lit\);/);
  assert.match(fn, /groupDragFades\(window\.nomosMultiDrag && window\.nomosMultiDrag\.state\)\) fadeLate\(itemNodes\(id\)\)/);
  const late = slice('function fadeLate(nodes)', 'function attachEntry(entry)');
  assert.match(late, /classList\.add\('zm-multi-moving'\)/);
  assert.match(late, /!box\.classList\.contains\('zm-multi-dragging'\)\) clearLateFade\(\)/);
  assert.match(late, /classList\.remove\('zm-multi-moving'\)/);
  // setHighlight durumu kaydeder; isaret ve metin vurgulu ikonla dogarsa durum dogru baslar
  assert.match(slice('function setHighlight(entry, on)', 'function startEditing('), /entry\.lit = !!on;/);
  assert.match(src, /onMap: false, lit: selected && \(item\.type === 'marker' \|\| item\.type === 'label'\),/);
  // multisel-drag.js disa acik durumu ve kap sinifi hala yerinde (sozlesme)
  const drag = read('public/js/multisel-drag.js');
  assert.match(drag, /window\.nomosMultiDrag = api;/);
  assert.match(drag, /get state\(\) \{ return press \? \{ kind: press\.kind, active: press\.active, blocked: !!press\.blocked, cancelled: !!press\.cancelled \} : null; \}/);
  assert.match(drag, /container\.classList\.add\('zm-multi-dragging'\)/);
  assert.match(drag, /container\.classList\.remove\('zm-multi-dragging', 'zm-boxsel-active'\)/);
});

test('collisionNeeded: cizili oge, ekran disi oge, katman, renk etiketi, taraf, tam ve meta yama', () => {
  const none = () => false;
  const drawn = (set) => (id) => set.has(id);
  const d = (x) => ({ full: false, meta: false, items: { upsert: [], remove: [] }, countries: { upsert: [], remove: [] }, layers: false, ...x });
  assert.equal(render.collisionNeeded(null, none, none), true, 'ayrinti yok: tam');
  assert.equal(render.collisionNeeded({ full: true }, none, none), true);
  assert.equal(render.collisionNeeded(d({ meta: true }), none, none), false);
  assert.equal(render.collisionNeeded(d({ items: { upsert: ['a'], remove: [] } }), none, none), false, 'ekran disinda dogan/degisen');
  assert.equal(render.collisionNeeded(d({ items: { upsert: [], remove: ['a'] } }), none, none), false, 'ekran disinda silinen');
  assert.equal(render.collisionNeeded(d({ items: { upsert: ['a'], remove: [] } }), none, drawn(new Set(['a']))), true, 'gorunumde dogdu');
  assert.equal(render.collisionNeeded(d({ items: { upsert: ['a'], remove: [] } }), drawn(new Set(['a'])), none), true, 'gorunumden cikti');
  assert.equal(render.collisionNeeded(d({ items: { upsert: [], remove: ['b'] } }), drawn(new Set(['b'])), none), true, 'cizili silindi');
  assert.equal(render.collisionNeeded(d({ layers: true }), none, none), true);
  assert.equal(render.collisionNeeded(d({ palette: true }), none, none), true);
  assert.equal(render.collisionNeeded(d({ profiles: true }), none, none), true);
  assert.equal(render.collisionNeeded(d({ war: true }), none, none), false, 'savas yamasi oge degistirmedi');
  assert.equal(render.collisionNeeded(d({ countries: { upsert: ['TUR'], remove: [] } }), none, none), false, 'ulke adi kendi olayiyla');
});

test('dinleyiciler: change yalniz collideDirty iken, multiSelection yalniz cizili vurgu degisince cakisma ister', () => {
  assert.match(src, /store\.on\('change', \(d\) => \{ if \(!d \|\| !d\.meta\) \{ updateRangeRings\(\); if \(collideDirty\) queueCollisions\(\); \} \}\);/);
  assert.match(src, /store\.on\('multiSelection', \(\) => \{ applyMultiHighlight\(\); if \(multiDrawnChanged\) queueCollisions\(\); \}\);/);
  // onChange 'change' dinleyicisinden once takilir (ayni olayda once collideDirty yazilir)
  assert.ok(src.indexOf("store.on('change', onChange);") < src.indexOf('if (collideDirty) queueCollisions()'));
  const on = slice('function onChange(detail)', '// ---------------------------------------------------------------- secim ve duzenleme');
  assert.match(on, /const drawnBefore = new Set\(\[\.\.\.ups, \.\.\.rems\]\.filter\(drawnNow\)\);/);
  assert.match(on, /collideDirty = collisionNeeded\(detail, \(id\) => drawnBefore\.has\(id\), drawnNow\);/);
  // tam yama ve toplu yeniden kurulum cakisma ister (erken donuslerden once true)
  assert.ok(on.indexOf('collideDirty = true;') < on.indexOf('rebuildAll()'));
});
