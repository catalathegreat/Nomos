// Nomos: kurgusal Model BM kriz haritasi. SPEC-v16 bolum 2: Paket 3A iskeleti. Zararsiz arayuz ve sunucu kodu.
// Burada sinananlar: istemci secim kumesi (store.multi, selectMany, toggleMulti, olay anlami), applyPatch sessionKeys,
// MODULES satirlari ve bos modul dosyalari, index.html baglantilari ve sag panel kaplari, hazir guncellemelerin delegeye
// hic gitmemesi (filterStateFor, sessionMeta, adminPatch bayragi), sunucu personel cekirdegi (server/staff.js: alici
// kurali, windowRate, kanca hatasi), sag tik ve bulten islem satiri uzatma noktalari, staffEmit ve staffRequest.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';

const ROOT = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});
const read = (rel) => fs.readFileSync(new URL(rel, ROOT), 'utf8').replace(/\r\n/g, '\n');
const exists = (rel) => fs.existsSync(new URL(rel, ROOT));
const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';

// ---------------------------------------------------------------- tarayici yerine kucuk sahte ortam
function memStore() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } };
}
globalThis.localStorage = memStore();
globalThis.localStorage.setItem('nomos.lang', 'tr');
globalThis.sessionStorage = memStore();
globalThis.window = globalThis;
globalThis.addEventListener = () => {};
globalThis.removeEventListener = () => {};
globalThis.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({}) });
class FakeNode {}
class FakeEl extends FakeNode {
  constructor(tag) { super(); this.tagName = String(tag).toUpperCase(); this.childNodes = []; this.attrs = {}; this.dataset = {}; this.style = {}; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  append(...n) { this.childNodes.push(...n); }
  addEventListener() {}
  removeEventListener() {}
}
globalThis.Node = FakeNode;
globalThis.document = {
  documentElement: new FakeEl('html'), body: new FakeEl('body'), activeElement: null,
  createElement: (t) => new FakeEl(t), createTextNode: (t) => ({ textContent: String(t) }),
  getElementById: () => null, querySelector: () => null, addEventListener() {}, removeEventListener() {},
};

const { store } = await import('../../public/js/store.js');
const { MULTI_MAX, CREATE_MANY_MAX } = await import('../../shared/move.js');
const api = await import('../../public/js/api.js');
const BA = await import('../../public/js/bulletin-actions.js');
const { sessionMeta, newSessionData, makeProfile, emptyChanged } = await import('../../server/ops.js');
const { filterStateFor, isAdmin } = await import('../../shared/visibility.js');
const { buildFullState } = await import('../../server/realtime.js');
const { createStaff, windowRate } = await import('../../server/staff.js');
const { STAFF_MODULES } = await import('../../server/staff-modules.js');

// ---------------------------------------------------------------- istemci secim kumesi

const ADMIN = { id: 'p_admin', role: 'admin', username: 'km', displayName: 'Kriz Masası', groupIds: [] };
const DEL = { id: 'p_del', role: 'delegate', username: 'taraf', displayName: 'Taraf', groupIds: [], canEdit: true };
const point = (x, y) => ({ type: 'Point', coordinates: [x, y] });
function baseState(me = ADMIN) {
  return {
    session: { id: 's_v16', rev: 1, name: 'Deneme' },
    me,
    profiles: [ADMIN, DEL],
    groups: [],
    layers: [
      { id: 'l_pub', name: 'Açık', order: 0, visibility: { mode: 'public' } },
      { id: 'l_kil', name: 'Kilitli', order: 1, locked: true, visibility: { mode: 'public' } },
      { id: 'l_adm', name: 'Gizli', order: 2, visibility: { mode: 'admin' } },
    ],
    items: [
      { id: 'i1', layerId: 'l_pub', type: 'marker', title: 'Bir', geometry: point(1, 1), visibility: { mode: 'inherit' } },
      { id: 'i2', layerId: 'l_pub', type: 'marker', title: 'İki', geometry: point(2, 2), visibility: { mode: 'inherit' } },
      { id: 'i3', layerId: 'l_pub', type: 'marker', title: 'Üç', geometry: point(3, 3), visibility: { mode: 'inherit' } },
      { id: 'k1', layerId: 'l_kil', type: 'marker', title: 'Kilitli', geometry: point(4, 4), visibility: { mode: 'inherit' } },
      { id: 'h1', layerId: 'l_adm', type: 'marker', title: 'Gizli', geometry: point(5, 5), visibility: { mode: 'inherit' } },
    ],
    countries: {},
    palette: [],
  };
}
// Olaylari sirasiyla kaydeder: [ad, yuk]
function recordEvents() {
  const seen = [];
  const offs = ['selection', 'multiSelection'].map((ev) => store.on(ev, (p) => seen.push([ev, p])));
  return { seen, off: () => offs.forEach((f) => f()) };
}
function fresh(me = ADMIN) {
  store.reset();
  store.setState(baseState(me));
}

test('sabitler: MULTI_MAX 500, CREATE_MANY_MAX 500 (v49 H-2)', () => {
  assert.equal(MULTI_MAX, 500);
  assert.equal(CREATE_MANY_MAX, 500);
});

test('store: secim kumesi baslangicta bos; selectedItemIds tek, coklu ve ulke', () => {
  fresh();
  assert.deepEqual(store.multi, []);
  assert.equal(store.multiAdd, false);
  assert.equal(store.hasMulti(), false);
  assert.deepEqual(store.selectedItemIds(), []);
  store.select({ kind: 'item', id: 'i1' });
  assert.deepEqual(store.selectedItemIds(), ['i1']);
  store.select({ kind: 'country', id: 'TUR' });
  assert.deepEqual(store.selectedItemIds(), [], 'ulke secimi oge degil');
  store.selectMany(['i1', 'i2']);
  const ids = store.selectedItemIds();
  assert.deepEqual(ids, ['i1', 'i2']);
  ids.push('x');
  assert.deepEqual(store.multi, ['i1', 'i2'], 'kopya doner');
  assert.equal(store.isInMulti('i2'), true);
  assert.equal(store.isInMulti('i3'), false);
});

test('selectMany: 0, 1 ve 2+ kurali; tekrar, gorunmeyen ve kilitli katman atilir', () => {
  fresh();
  assert.deepEqual(store.selectMany(['i1', 'i2', 'i1', 'yok', 'k1', 5, null]), {});
  assert.deepEqual(store.multi, ['i1', 'i2']);
  assert.equal(store.selection, null, 'cokluyken tekli secim bos');
  // tek gecerli kimlik: tekli secim
  store.selectMany(['k1', 'i3', 'yok']);
  assert.deepEqual(store.multi, []);
  assert.deepEqual(store.selection, { kind: 'item', id: 'i3' });
  // hic gecerli kimlik: secim yok
  store.selectMany(['k1', 'yok']);
  assert.deepEqual(store.multi, []);
  assert.equal(store.selection, null);
  store.selectMany('i1');
  assert.equal(store.selection, null, 'dizi olmayan girdi bos sayilir');
});

test('selectMany: MULTI_MAX ile kirpilir ve capped doner', () => {
  const st = baseState();
  for (let i = 0; i < MULTI_MAX + 5; i++) st.items.push({ id: `m${i}`, layerId: 'l_pub', type: 'marker', geometry: point(0, 0), visibility: { mode: 'inherit' } });
  store.reset();
  store.setState(st);
  const ids = ['k1', ...st.items.slice(5).map((x) => x.id)];
  assert.deepEqual(store.selectMany(ids), { capped: true });
  assert.equal(store.multi.length, MULTI_MAX);
  assert.equal(store.multi[0], 'm0', 'gecersiz kimlik sayilmadan once atilir');
  assert.deepEqual(store.selectMany(ids.slice(0, MULTI_MAX)), {}, 'tam sinirda kirpma yok');
});

test('toggleMulti: tekli secimden coklu kumeye, cikarinca tekliye ve bosa', () => {
  fresh();
  store.select({ kind: 'item', id: 'i1' });
  store.toggleMulti('i2');
  assert.deepEqual(store.multi, ['i1', 'i2'], 'taban tekli secili oge');
  store.toggleMulti('i3');
  assert.deepEqual(store.multi, ['i1', 'i2', 'i3']);
  store.toggleMulti('i2');
  assert.deepEqual(store.multi, ['i1', 'i3']);
  store.toggleMulti('i1');
  assert.deepEqual(store.multi, []);
  assert.deepEqual(store.selection, { kind: 'item', id: 'i3' });
  store.toggleMulti('i3');
  assert.equal(store.selection, null);
  // kilitli katmandaki oge eklenmez
  store.select({ kind: 'item', id: 'i1' });
  store.toggleMulti('k1');
  assert.deepEqual(store.multi, []);
  assert.deepEqual(store.selection, { kind: 'item', id: 'i1' });
  // ulke secimi taban olmaz
  store.select({ kind: 'country', id: 'TUR' });
  store.toggleMulti('i1');
  assert.deepEqual(store.selection, { kind: 'item', id: 'i1' });
});

test('select ve reset coklu secimi bosaltir', () => {
  fresh();
  store.selectMany(['i1', 'i2']);
  store.select({ kind: 'item', id: 'i3' });
  assert.deepEqual(store.multi, []);
  assert.deepEqual(store.selection, { kind: 'item', id: 'i3' });
  store.selectMany(['i1', 'i2']);
  store.select(null);
  assert.deepEqual(store.multi, []);
  store.selectMany(['i1', 'i2']);
  store.multiAdd = true;
  store.reset();
  assert.deepEqual(store.multi, []);
  assert.equal(store.multiAdd, false);
});

test('canMultiSelect: yalniz Kriz Masasi, Sec araci, taraf gozu ve sunum disi', () => {
  fresh();
  assert.equal(store.canMultiSelect(), true);
  store.setTool('marker');
  assert.equal(store.canMultiSelect(), false);
  store.setTool('select');
  store.setViewAs('p_del');
  assert.equal(store.canMultiSelect(), false, 'taraf gozunde');
  store.selectMany(['i1', 'i2']);
  assert.deepEqual(store.multi, [], 'taraf gozunde coklu secim kurulmaz');
  store.setViewAs(null);
  store.setPresenting(true);
  assert.equal(store.canMultiSelect(), false, 'sunumda');
  store.setPresenting(false);
  fresh(DEL);
  assert.equal(store.canMultiSelect(), false, 'delege');
  store.selectMany(['i1', 'i2']);
  assert.deepEqual(store.multi, []);
  assert.deepEqual(store.selection, { kind: 'item', id: 'i1' }, 'delege tekli secimde kalir');
  store.select(null);
  store.toggleMulti('i1');
  assert.deepEqual(store.multi, []);
  assert.equal(store.selection, null, 'delegede toggleMulti hicbir sey yapmaz (tekli secim de kurmaz)');
});

test('arac Sec disina gecince ve taraf gozune girince coklu secim bosalir', () => {
  fresh();
  store.selectMany(['i1', 'i2']);
  const { seen, off } = recordEvents();
  store.setTool('marker');
  off();
  assert.deepEqual(store.multi, []);
  assert.deepEqual(seen, [['multiSelection', []]]);
  store.setTool('select');
  store.selectMany(['i1', 'i2']);
  store.setViewAs('p_del');
  assert.deepEqual(store.multi, []);
  store.setViewAs(null);
});

test('_validateSelection: gorunumden cikan ve kilitlenen atilir, 2nin altinda tekliye iner', () => {
  fresh();
  store.selectMany(['i1', 'i2', 'i3']);
  const { seen, off } = recordEvents();
  store.applyPatch({ rev: 2, items: { remove: ['i3'] } });
  assert.deepEqual(store.multi, ['i1', 'i2']);
  assert.deepEqual(seen, [['multiSelection', ['i1', 'i2']]], 'coklu icindeki degisimde selection yayilmaz');
  seen.length = 0;
  // katman kilitlenir: oge atilir, tek kalan tekli secim olur
  const st = baseState();
  store.applyPatch({ rev: 3, items: { upsert: [{ ...st.items[1], layerId: 'l_kil' }] } });
  assert.deepEqual(store.multi, []);
  assert.deepEqual(store.selection, { kind: 'item', id: 'i1' });
  assert.deepEqual(seen, [['multiSelection', []], ['selection', { kind: 'item', id: 'i1' }]]);
  off();
  // katmanin kendisi kilitlenince de
  store.reset();
  store.setState(baseState());
  store.selectMany(['i1', 'i2', 'i3']);
  store.applyPatch({ rev: 4, layers: { upsert: [{ ...baseState().layers[0], locked: true }] } });
  assert.deepEqual(store.multi, []);
  assert.equal(store.selection, null);
});

test('_validateSelection: rol Kriz Masasindan duserse coklu secim bosalir, tekliye inmez', () => {
  fresh();
  store.selectMany(['i1', 'i2']);
  // ayni komite, ayni ogeler delegeye de gorunur; yalniz rol degisti
  store.setState(baseState(DEL));
  assert.deepEqual(store.multi, []);
  assert.equal(store.selection, null);
});

test('olay anlami: tekli <-> coklu geciste selection yayilir, multiSelection yuku dizi', () => {
  fresh();
  store.select({ kind: 'item', id: 'i1' });
  const { seen, off } = recordEvents();
  store.toggleMulti('i2');
  assert.deepEqual(seen, [['selection', null], ['multiSelection', ['i1', 'i2']]]);
  seen.length = 0;
  store.toggleMulti('i3');
  assert.deepEqual(seen, [['multiSelection', ['i1', 'i2', 'i3']]]);
  seen.length = 0;
  store.selectMany(['i1', 'i2', 'i3']);
  assert.deepEqual(seen, [], 'ayni kume: olay yok');
  store.select({ kind: 'item', id: 'i2' });
  assert.deepEqual(seen, [['multiSelection', []], ['selection', { kind: 'item', id: 'i2' }]]);
  seen.length = 0;
  store.selectMany(['i1', 'i3']);
  store.select(null);
  assert.deepEqual(seen.map((x) => x[0]), ['selection', 'multiSelection', 'multiSelection'], 'coklu -> bos: selection zaten null');
  off();
  // yuk kopya: dinleyici degistirse de kume bozulmaz
  store.selectMany(['i1', 'i2']);
  const offB = store.on('multiSelection', (list) => list.push('zzz'));
  store.toggleMulti('i3');
  offB();
  assert.deepEqual(store.multi, ['i1', 'i2', 'i3']);
});

test('applyPatch: olay ayrintisinda sessionKeys; prepared meta anahtari', () => {
  fresh();
  const seen = [];
  const off = store.on('change', (d) => seen.push(d));
  store.applyPatch({ rev: 2, session: { prepared: [{ id: 'prp_a' }], savedAt: 5 } });
  store.applyPatch({ rev: 3, items: { remove: ['i3'] } });
  off();
  assert.deepEqual(seen[0].sessionKeys, ['prepared', 'savedAt']);
  assert.equal(seen[0].meta, true, 'prepared harita verisi degil');
  assert.deepEqual(seen[1].sessionKeys, []);
  assert.match(read('public/js/store.js'), /META_SESSION_KEYS = new Set\(\[[^\]]*'prepared'[^\]]*\]\)/);
});

// ---------------------------------------------------------------- kaynak sozlesmeleri: moduller, baglantilar, kaplar

const NEW_MODULES = [
  ['multisel', './multisel.js', 'initMultiSel'],
  ['multisel-panel', './panels/multisel-panel.js', 'initMultiSelPanel'],
  ['multisel-drag', './multisel-drag.js', 'initMultiSelDrag'],
  ['multisel-copy', './multisel-copy.js', 'initMultiSelCopy'],
  ['presence', './presence.js', 'initPresence'],
  ['present-remote', './present-remote.js', 'initPresentRemote'],
];

test('MODULES: alti yeni satir sonda ve sirali; modul dosyalari var ve init islevi verir', async () => {
  const main = read('public/js/main-panels.js');
  const block = main.slice(main.indexOf('const MODULES = ['), main.indexOf('];', main.indexOf('const MODULES = [')));
  let last = block.indexOf("key: 'homeview'");
  assert.ok(last > 0);
  for (const [key, p, fn] of NEW_MODULES) {
    const re = new RegExp(`\\{ key: '${key}', path: '${p.replace(/[./]/g, (c) => `\\${c}`)}', fn: '${fn}', label: \\['[^']+', '[^']+'\\] \\}`);
    const m = re.exec(block);
    assert.ok(m, key);
    assert.ok(m.index > last, `${key} sirasi`);
    last = m.index;
    const rel = `public/js/${p.slice(2)}`;
    assert.ok(exists(rel), rel);
    assert.match(read(rel).split('\n')[0], /^\/\/ Nomos: kurgusal Model BM kriz haritasi\. /, `${rel} baglam notu`);
    const mod = await import(`../${rel}`);
    assert.equal(typeof mod[fn], 'function', `${rel} ${fn}`);
    assert.equal(mod[fn]({}), undefined, 'baglamsiz cagri hicbir sey kurmaz');
  }
  const prep = await import('../../public/js/panels/prepared.js');
  assert.equal(typeof prep.buildPreparedSection, 'function');
});

test('index.html: dort CSS baglantisi sirada, sag panel kaplari sirada; CSS dosyalari var', () => {
  const html = read('public/index.html');
  const names = ['bottombar.css', 'multisel.css', 'present-remote.css', 'presence.css', 'prepared.css', 'print.css'];
  const order = names.map((f) => html.indexOf(`<link rel="stylesheet" href="/css/${f}">`));
  assert.ok(order.every((i) => i > 0), JSON.stringify(order));
  assert.deepEqual([...order].sort((a, b) => a - b), order);
  for (const f of names.slice(1, 5)) {
    assert.ok(exists(`public/css/${f}`), f);
    assert.match(read(`public/css/${f}`), /^\/\* /, `${f} baslik yorumu`);
  }
  const aside = html.slice(html.indexOf('<aside id="right-panel" hidden>'), html.indexOf('</aside>', html.indexOf('<aside id="right-panel"')));
  assert.match(aside, /<div id="presence-note" class="insp-presence" role="status" aria-live="polite" hidden><\/div>/);
  assert.match(aside, /<div id="multisel" hidden><\/div>/);
  const ids = ['presence-note', 'inspector', 'multisel'].map((id) => aside.indexOf(`id="${id}"`));
  assert.ok(ids.every((i) => i > 0));
  assert.deepEqual([...ids].sort((a, b) => a - b), ids);
});

test('kancalar: inspector, updates, realtime ve ops satirlari yerinde', () => {
  assert.match(read('public/js/panels/inspector.js'), /if \(!sel\) \{\n(?:[^\n]*\n){0,7}\s*setOpen\(store\.hasMulti\(\)\);\n\s*return;/);
  assert.match(read('public/js/panels/inspector.js'), /store\.on\('multiSelection', \(\) => render\(\)\);/, 'coklu -> bos geciste panel kapanir');
  const upd = read('public/js/panels/updates.js');
  assert.match(upd, /import \{ bulletinActionExtras \} from '\.\.\/bulletin-actions\.js';/);
  assert.match(upd, /import \{ buildPreparedSection, NEW_PREPARED \} from '\.\/prepared\.js';/);
  assert.match(upd, /\.\.\.bulletinActionExtras\(b, view\)/);
  const rb = upd.slice(upd.indexOf('function rebuild()'), upd.indexOf('function rebuild()') + 2000);
  assert.match(rb, /buildPreparedSection\(\)/);
  const rt = read('server/realtime.js');
  assert.match(rt, /const staff = createStaff\(/);
  assert.match(rt, /for \(const make of STAFF_MODULES\)/);
  assert.match(rt, /queueState\(socket\);\n\s*staff\.connection\(socket\);/);
  assert.match(rt, /for \(const s of group\) staff\.ready\(s\);/);
  assert.match(rt, /function detach\(socket\) \{\n\s*staff\.leave\(socket\);/);
  assert.match(rt, /res\.changed\.profiles\.size\) staff\.profilesChanged\(sid\);/);
  assert.match(rt, /if \(changed\.prepared\) p\.session = \{ \.\.\.\(p\.session \|\| \{\}\), prepared: Array\.isArray\(session\.prepared\) \? session\.prepared : \[\] \};/);
  const vp = rt.slice(rt.indexOf('function viewerPatch'), rt.indexOf('function viewerPatch') + 5000);
  assert.equal(/changed\.prepared/.test(vp), false, 'delege yamasi hazir guncellemelere hic bakmaz');
  const ops = read('server/ops.js');
  assert.match(ops, /registerMultiOps\(H, \{/);
  assert.match(ops, /registerPreparedOps\(H, \{/);
  assert.match(read('shared/visibility.js'), /delete session\.prepared;/);
  // capalar: A ve D bloklari, araya bos olmayan ayrac
  for (const f of ['server/undo.js', 'public/js/panels/log.js', 'test/araclar-rastgele.test.js']) {
    const src = read(f);
    const m = /\n(\s*)\/\/ SPEC-v16 A: coklu secim \(items:move, items:delete, items:createMany\)\n\s*(\/\/[^\n]*\S)\n\s*\/\/ SPEC-v16 D: hazir guncellemeler \(prepared:\*\)\n/.exec(src);
    assert.ok(m, f);
  }
});

// Kollar bu modulleri doldurur; iskelet yalniz baglantinin yerinde oldugunu sinar (kollar bu testi degistirmez)
test('kol sunucu modulleri bagli: kayit islevleri ve iki personel modulu ureteci', async () => {
  const { registerMultiOps } = await import('../../server/items-multi.js');
  const { registerPreparedOps } = await import('../../server/prepared.js');
  const { createPresence } = await import('../../server/presence.js');
  const { createPresentRemote } = await import('../../server/present-remote.js');
  assert.equal(typeof registerMultiOps, 'function');
  assert.equal(typeof registerPreparedOps, 'function');
  assert.deepEqual(STAFF_MODULES, [createPresence, createPresentRemote], 'sira: kim duzenliyor, sunum uzaktan');
  const { STAFF_ONLY } = await import('../../server/staff.js');
  assert.deepEqual(STAFF_ONLY, { error: 'Bu işlem yalnız Kriz Masası içindir', errorEn: 'This action is for the Crisis Staff only' });
  assert.equal(Object.isFrozen(STAFF_ONLY), true);
});

// ---------------------------------------------------------------- hazir guncellemeler delegeye gitmez

test('hazir guncellemeler: yalniz Kriz Masasi meta\'sinda; delege ve gozlemci kopyasinda hic yok', () => {
  const admin = makeProfile({ username: 'masa', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Deneme', admin });
  const delegate = makeProfile({ username: 'tarafa', role: 'delegate', passHash: FAKE_HASH });
  const observer = makeProfile({ username: 'basin', role: 'observer', passHash: FAKE_HASH });
  s.profiles.push(delegate, observer);
  assert.deepEqual(sessionMeta(s, { admin: true }).prepared, [], 'yokken bos dizi');
  assert.equal(Object.prototype.hasOwnProperty.call(sessionMeta(s), 'prepared'), false, 'delege metasinda anahtar yok');
  assert.equal(emptyChanged().prepared, false);
  s.prepared = [{ id: 'prp_abc123', title: 'Gizli paket başlığı', text: 'Paket notu', reveal: [{ kind: 'item', id: 'itm_x' }], roundName: 'Tur adı gizli' }];
  assert.deepEqual(sessionMeta(s, { admin: true }).prepared, s.prepared);
  const full = buildFullState(s);
  assert.equal(full.session.prepared.length, 1, 'tam durumda (Kriz Masasi) var');
  assert.equal(filterStateFor(full, admin).session.prepared.length, 1);
  for (const p of [delegate, observer]) {
    const out = filterStateFor(full, p);
    assert.equal(Object.prototype.hasOwnProperty.call(out.session, 'prepared'), false, p.role);
    const json = JSON.stringify(out);
    for (const secret of ['Gizli paket başlığı', 'Paket notu', 'Tur adı gizli', 'prp_abc123']) assert.equal(json.includes(secret), false, `${p.role}: ${secret}`);
  }
  assert.equal(full.session.prepared.length, 1, 'kaynak nesne degismedi');
});

// ---------------------------------------------------------------- sunucu personel cekirdegi

function fakeWorld() {
  const admin2 = { id: 'p_adm2', role: 'admin' };
  const session = { id: 's1', profiles: [{ id: 'p_admin', role: 'admin' }, admin2, { id: 'p_del', role: 'delegate' }, { id: 'p_obs', role: 'observer' }] };
  const sock = (pid, extra = {}) => ({ connected: true, data: { sessionId: 's1', profileId: pid, kicked: false }, ...extra });
  const a = sock('p_admin');
  const b = sock('p_adm2');
  const kicked = sock('p_admin'); kicked.data.kicked = true;
  const off = sock('p_admin', { connected: false });
  const del = sock('p_del');
  const obs = sock('p_obs');
  const ghost = sock('p_yok');
  const set = new Set([a, b, kicked, off, del, obs, ghost]);
  const db = { get: (sid) => (sid === 's1' ? session : null) };
  return { session, admin2, a, b, kicked, off, del, obs, ghost, set, db, socketsOf: (sid) => (sid === 's1' ? set : new Set()) };
}

test('staff.adminSockets: atilmis, bagli olmayan, delege, gozlemci ve bilinmeyen profil disarida; except ve filter', () => {
  const w = fakeWorld();
  const staff = createStaff({ db: w.db, socketsOf: w.socketsOf, isAdmin, log: () => {} });
  assert.deepEqual(staff.adminSockets('s1'), [w.a, w.b]);
  assert.deepEqual(staff.adminSockets('s1', { except: w.a }), [w.b]);
  w.b.data.presenting = true;
  assert.deepEqual(staff.adminSockets('s1', { filter: (s) => !s.data.presenting }), [w.a]);
  assert.deepEqual(staff.adminSockets('yok'), []);
  // rol sonradan dustu: her cagrida taze okunur
  w.admin2.role = 'delegate';
  assert.deepEqual(staff.adminSockets('s1'), [w.a]);
  // durumunu almamis (socketsOf disinda) soket alici degil
  w.set.delete(w.a);
  assert.deepEqual(staff.adminSockets('s1'), []);
});

test('staff.isAdminSocket: gelen olayin gondereni icin taze rol denetimi', () => {
  const w = fakeWorld();
  const staff = createStaff({ db: w.db, socketsOf: w.socketsOf, isAdmin, log: () => {} });
  assert.equal(staff.isAdminSocket(w.a), true);
  assert.equal(staff.isAdminSocket(w.b), true);
  for (const s of [w.kicked, w.off, w.del, w.obs, w.ghost]) assert.equal(staff.isAdminSocket(s), false);
  assert.equal(staff.isAdminSocket(null), false);
  assert.equal(staff.isAdminSocket({ connected: true }), false, 'data yok');
  w.admin2.role = 'delegate';
  assert.equal(staff.isAdminSocket(w.b), false, 'rol dustu');
  w.set.delete(w.a);
  assert.equal(staff.isAdminSocket(w.a), false, 'socketsOf disinda');
});

test('staff kancalari: kayitli modullere iletilir, hata atan kanca yutulur ve oteki calisir', () => {
  const w = fakeWorld();
  const logged = [];
  const staff = createStaff({ db: w.db, socketsOf: w.socketsOf, isAdmin, log: (...a) => logged.push(a) });
  const calls = [];
  staff.register({
    connection() { throw new Error('bozuk'); }, ready() { throw new Error('bozuk'); },
    leave() { throw new Error('bozuk'); }, profilesChanged() { throw new Error('bozuk'); },
  });
  staff.register({
    connection: (s) => calls.push(['connection', s]), ready: (s) => calls.push(['ready', s]),
    leave: (s) => calls.push(['leave', s]), profilesChanged: (sid) => calls.push(['profilesChanged', sid]),
  });
  staff.register({}); // kancasiz modul
  staff.register(null); // yok sayilir
  staff.connection(w.a); staff.ready(w.a); staff.leave(w.a); staff.profilesChanged('s1');
  assert.deepEqual(calls, [['connection', w.a], ['ready', w.a], ['leave', w.a], ['profilesChanged', 's1']]);
  assert.equal(logged.length, 4, 'her hata gunluge yazildi');
});

test('windowRate: pencere icinde max, pencere bitince sifirlanir, atilmis sokette false', () => {
  const data = {};
  for (let i = 0; i < 3; i++) assert.equal(windowRate(data, 'r', 3, 1000, 100 + i), true);
  assert.equal(windowRate(data, 'r', 3, 1000, 500), false);
  assert.deepEqual(data.r, { start: 100, n: 3 });
  assert.equal(windowRate(data, 'r', 3, 1000, 1100), true, 'yeni pencere');
  assert.equal(data.r.n, 1);
  assert.equal(windowRate(data, 'baska', 1, 1000, 1100), true, 'anahtarlar ayri');
  data.kicked = true;
  assert.equal(windowRate(data, 'r', 3, 1000, 1101), false);
  assert.equal(windowRate(null, 'r', 3, 1000, 1), false);
});

// ---------------------------------------------------------------- istemci uzatma noktalari

test('bulletinActionExtras: bosken bos dizi; null ve hata atan saglayici atlanir', () => {
  const b = { id: 'bul_a' };
  assert.deepEqual(BA.bulletinActionExtras(b, {}), []);
  const node = { tag: 'button' };
  const got = [];
  BA.registerBulletinAction((bb, view) => { got.push([bb, view]); return null; });
  BA.registerBulletinAction(() => { throw new Error('bozuk'); });
  BA.registerBulletinAction(() => node);
  BA.registerBulletinAction('islev degil');
  const origErr = console.error;
  console.error = () => {};
  try {
    assert.deepEqual(BA.bulletinActionExtras(b, { v: 1 }), [node]);
  } finally { console.error = origErr; }
  assert.deepEqual(got, [[b, { v: 1 }]]);
});

test('registerMenuRows: bosken satir eklemez; dizi olmayan donus ve hata atan saglayici yok sayilir', async () => {
  const src = read('public/js/contextmenu.js');
  assert.match(src, /export function registerMenuRows\(fn\)/);
  for (const [fn, kind] of [['itemRows', 'item'], ['countryRows', 'country'], ['mapRows', 'map']]) {
    const body = src.slice(src.indexOf(`function ${fn}(`), src.indexOf('\n}\n', src.indexOf(`function ${fn}(`)));
    assert.match(body, new RegExp(`extraRows\\('${kind}'`), fn);
  }
  const cm = await import('../../public/js/contextmenu.js');
  assert.deepEqual(cm.extraRows('item', 'i1', null), []);
  const seen = [];
  cm.registerMenuRows((q) => { seen.push(q); return [{ label: 'A' }]; });
  cm.registerMenuRows(() => { throw new Error('bozuk'); });
  cm.registerMenuRows(() => 'dizi degil');
  cm.registerMenuRows(() => null);
  const origErr = console.error;
  console.error = () => {};
  try {
    assert.deepEqual(cm.extraRows('country', 'TUR', { lat: 1, lng: 2 }), [{ label: 'A' }]);
  } finally { console.error = origErr; }
  assert.deepEqual(seen, [{ kind: 'country', id: 'TUR', latlng: { lat: 1, lng: 2 } }]);
});

test('staffEmit bagli degilken sessiz; staffRequest offline, yanit ve zaman asimi; STAFF_EVENTS store\'a gider', async () => {
  assert.deepEqual(api.STAFF_EVENTS, ['present:screens', 'present:command', 'presence:update', 'presence:snapshot']);
  assert.equal(api.staffEmit('presence:select', { ids: [] }), undefined);
  await assert.rejects(api.staffRequest('present:send', {}), (e) => e.code === 'offline');
  const emitted = [];
  const handlers = new Map();
  let answer = true;
  let made = null;
  globalThis.io = () => {
    const sock = made = {
      connected: true, auth: {}, io: { opts: {} },
      on(ev, fn) { handlers.set(ev, fn); return sock; },
      emit(ev, payload, ack) { emitted.push([ev, payload]); if (typeof ack === 'function' && answer) setTimeout(() => ack({ ok: true, n: 2 }), 5); },
      removeAllListeners() {}, disconnect() { sock.connected = false; },
    };
    return sock;
  };
  api.connectSocket('jeton');
  api.staffEmit('presence:select', { ids: ['i1'] });
  assert.deepEqual(emitted.pop(), ['presence:select', { ids: ['i1'] }]);
  assert.deepEqual(await api.staffRequest('present:send', { viewId: 'vw_a' }), { ok: true, n: 2 });
  answer = false;
  await assert.rejects(api.staffRequest('present:send', {}, { timeoutMs: 20 }), (e) => e.code === 'timeout');
  // soket var ama kopuk: hicbir sey gonderilmez (kuyruk yok), istek offline ile duser
  made.connected = false;
  const before = emitted.length;
  api.staffEmit('presence:select', { ids: ['i2'] });
  await assert.rejects(api.staffRequest('present:send', {}), (e) => e.code === 'offline');
  assert.equal(emitted.length, before, 'kopuk sokete emit yok');
  made.connected = true;
  // gelen personel olaylari store olayina { data, ack } olarak gecer
  const got = [];
  const off = store.on('presence:update', (m) => got.push(m));
  const ack = () => {};
  handlers.get('presence:update')({ key: 'k', ids: ['i1'] }, ack);
  handlers.get('presence:update')(null);
  off();
  assert.deepEqual(got, [{ data: { key: 'k', ids: ['i1'] }, ack }, { data: {}, ack: undefined }]);
  for (const ev of api.STAFF_EVENTS) assert.equal(typeof handlers.get(ev), 'function', ev);
  api.disconnectSocket();
});
