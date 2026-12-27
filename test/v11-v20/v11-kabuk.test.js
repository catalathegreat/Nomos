// SPEC-v11 "kabuk" kolu (docs/denetim/analiz-2026-11-14/uygulama-kabuk.md). Kurgusal Model BM kriz haritasi oyunu;
// zararsiz arayuz ve dogrulama isi.
//   YT-1 (karar 8): taraf gozuyle bak kipinde yalniz o tarafin sekmeleri; Gecmis ve Taraflar'in yazan islevleri kapali.
//   YT-2 (karar 9): girisli tarayicida davet adresi: kim olarak girildigini soyleyen satir, "Baska hesapla gir".
//   YT-3 (karar 10): Kriz Masasi (admin) rolu verilirken onay.
//   G-1, G-2, G-3, G-5, G-6, G-7, G-9, G-11 ve G-4 uyarisi.
// Istemci modulleri tarayici icin yazilmis: '/shared/...' yolunu proje klasorune ceviren cozumleme kancasi, depolama
// taslagi ve kucuk bir sahte DOM ile Node'da yuklenir (ogle-istemci.test.js ile ayni kalip). Sekme, menu ve odak
// davranisinin tarayicidaki hali ayrica uctan uca denendi (rapordaki kareler).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import { mainAll } from '../yardimcilar/main-kaynak.js';

const ROOT = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});
// satir sonu CRLF de olabilir (depoda karisik): kaynak sozlesmeleri LF uzerinden sinanir
const read = (rel) => fs.readFileSync(new URL(rel, ROOT), 'utf8').replace(/\r\n/g, '\n');

function memoryStorage() {
  const m = new Map();
  return {
    map: m,
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); },
  };
}
const local = memoryStorage();
local.setItem('nomos.lang', 'tr');
globalThis.localStorage = local;
globalThis.sessionStorage = memoryStorage();
globalThis.window = globalThis;
globalThis.addEventListener = () => {};
globalThis.removeEventListener = () => {};
globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({}) });

// ---------------------------------------------------------------- kucuk sahte DOM
class FakeNode {}
class FakeText extends FakeNode {
  constructor(text) { super(); this.data = String(text); this.parentNode = null; }
  get textContent() { return this.data; }
}
class FakeEl extends FakeNode {
  constructor(tag) {
    super();
    this.tagName = String(tag).toUpperCase();
    this.childNodes = [];
    this.parentNode = null;
    this.attrs = {};
    this.dataset = {};
    this.style = {};
    this.listeners = {};
    this.hidden = false;
    this.disabled = false;
    this.checked = false;
    this.className = '';
    this.value = '';
    this.isConnected = true;
    const cls = new Set();
    this.classList = {
      add: (c) => cls.add(c), remove: (c) => cls.delete(c),
      contains: (c) => cls.has(c) || this.className.split(' ').includes(c),
      toggle: (c, on) => { const want = on === undefined ? !cls.has(c) : !!on; if (want) cls.add(c); else cls.delete(c); return want; },
    };
  }
  get type() { return this.attrs.type || ''; }
  get children() { return this.childNodes.filter((n) => n instanceof FakeEl); }
  get firstChild() { return this.childNodes[0] || null; }
  get textContent() { return this.childNodes.map((n) => n.textContent).join(''); }
  set textContent(v) { this.childNodes = []; if (v !== '') this.append(new FakeText(v)); }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  hasAttribute(k) { return k in this.attrs; }
  removeAttribute(k) { delete this.attrs[k]; }
  addEventListener(ev, fn) { (this.listeners[ev] ||= []).push(fn); }
  removeEventListener(ev, fn) { this.listeners[ev] = (this.listeners[ev] || []).filter((x) => x !== fn); }
  fire(ev, extra = {}) {
    const e = { type: ev, target: this, currentTarget: this, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() {}, ...extra };
    for (const fn of this.listeners[ev] || []) fn(e);
    return e;
  }
  append(...nodes) { for (const n of nodes) { if (n === null || n === undefined) throw new Error('append(null): tarayici ekrana "null" yazar'); n.parentNode = this; this.childNodes.push(n); } }
  removeChild(n) { this.childNodes = this.childNodes.filter((x) => x !== n); n.parentNode = null; return n; }
  remove() { if (this.parentNode) this.parentNode.removeChild(this); }
  scrollIntoView() {}
  getBoundingClientRect() { return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }; }
  get offsetWidth() { return 0; }
  get offsetHeight() { return 0; }
  contains(n) { for (let x = n; x; x = x.parentNode) if (x === this) return true; return false; }
  closest() { return null; }
  matches() { return false; }
  focus() { globalThis.document.activeElement = this; }
  blur() {}
  // yalniz bu testin ihtiyaci: '[data-zm-write]', '[data-field="..."]' ve etiket listesi ('button, select, input')
  querySelectorAll(sel) {
    const out = [];
    const want = sel.split(',').map((s) => s.trim());
    const match = (n) => want.some((w) => {
      if (w === '[data-zm-write]') return !!n.dataset.zmWrite;
      const f = /^\[data-field="([^"]+)"\]$/.exec(w);
      if (f) return n.dataset.field === f[1];
      return n.tagName === w.toUpperCase();
    });
    const walk = (n) => { for (const c of n.children) { if (match(c)) out.push(c); walk(c); } };
    walk(this);
    return out;
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  all() {
    const out = [];
    const walk = (n) => { for (const c of n.children) { out.push(c); walk(c); } };
    walk(this);
    return out;
  }
}
globalThis.Node = FakeNode;
globalThis.Element = FakeEl;
const panelRoots = new Map();
// belge duzeyi dinleyiciler (acilir menunun klavye dinleyicisi): testten pressKey ile tetiklenir
const docListeners = {};
function pressKey(key, extra = {}) {
  const e = {
    type: 'keydown', key, target: globalThis.document.activeElement, shiftKey: false, defaultPrevented: false, stopped: false,
    preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this.stopped = true; }, ...extra,
  };
  for (const fn of [...(docListeners.keydown || [])]) fn(e);
  return e;
}
globalThis.document = {
  documentElement: new FakeEl('html'),
  body: new FakeEl('body'),
  activeElement: null,
  createElement: (tag) => new FakeEl(tag),
  createTextNode: (text) => new FakeText(text),
  getElementById: (id) => panelRoots.get(id) || null,
  querySelector: () => null,
  addEventListener: (ev, fn) => { (docListeners[ev] ||= []).push(fn); },
  removeEventListener: (ev, fn) => { docListeners[ev] = (docListeners[ev] || []).filter((x) => x !== fn); },
};

const i18n = await import('../../shared/i18n.js');
const schema = await import('../../shared/schema.js');
const { store } = await import('../../public/js/store.js');
const shell = await import('../../public/js/shell.js');
const pw = await import('../../public/js/pendingwrites.js');
const mapMod = await import('../../public/js/map.js');
const profiles = await import('../../public/js/panels/profiles.js');
const { applyOp, newSessionData, makeProfile, sanitizeContent } = await import('../../server/ops.js');

function inLang(lang, fn) {
  const prev = i18n.getLang();
  i18n.setLang(lang, { reload: false });
  try { return fn(); } finally { i18n.setLang(prev, { reload: false }); }
}
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

function adminState() {
  return {
    session: { id: 'S-v11', code: 'V11KBK' },
    me: { id: 'adm', role: 'admin', username: 'kriz', displayName: 'Kriz Masası' },
    profiles: [
      { id: 'adm', role: 'admin', username: 'kriz', displayName: 'Kriz Masası' },
      { id: 'd1', role: 'delegate', username: 'savunma', displayName: 'Savunma Bakanlığı', groupIds: ['g1'] },
      { id: 'o1', role: 'observer', username: 'gozlemci', displayName: 'Gözlemci' },
    ],
    groups: [{ id: 'g1', name: 'Kabine', color: '#334155' }],
    layers: [],
    items: [],
    countries: {},
  };
}

const TABS = [
  { key: 'layers', admin: false },
  { key: 'updates', admin: false },
  { key: 'profiles', admin: true },
  { key: 'war', admin: true },
  { key: 'log', admin: true },
];
const keys = (list) => list.map((x) => x.key);

// ================================================================ YT-1 / karar 8: taraf gozuyle bak kipinde sekmeler

test('YT-1: taraf gozuyle bakarken yalniz o tarafin sekmeleri (Harita, Gelismeler); gercek delegeyle ayni kume', () => {
  const own = shell.resolveLeftTabs(TABS, { admin: true, viewing: false, stored: 'layers' });
  assert.deepEqual(keys(own.visible), ['layers', 'updates', 'profiles', 'war', 'log']);
  const viewing = shell.resolveLeftTabs(TABS, { admin: true, viewing: true, stored: 'layers' });
  assert.deepEqual(keys(viewing.visible), ['layers', 'updates'], 'Taraflar, Savas, Gecmis gizli');
  const delegate = shell.resolveLeftTabs(TABS, { admin: false, viewing: false, stored: 'layers' });
  assert.deepEqual(keys(viewing.visible), keys(delegate.visible), 'kip, gercek delege gorunumuyle ayni sekmeleri gosterir');
  for (const key of ['profiles', 'war', 'log']) {
    const tab = TABS.find((x) => x.key === key);
    assert.equal(shell.leftTabAllowed(tab, { admin: true, viewing: true }), false, `${key} kipte acilamaz`);
    assert.equal(shell.leftTabAllowed(tab, { admin: true, viewing: false }), true);
    assert.equal(shell.leftTabAllowed(tab, { admin: false, viewing: false }), false, `${key} delegede hic acilmaz`);
  }
  assert.equal(shell.leftTabAllowed(TABS[1], { admin: true, viewing: true }), true, 'Gelismeler kipte acik');
  assert.equal(shell.leftTabAllowed(null, { admin: true }), false);
});

test('YT-1: kipe girerken acik yonetici sekmesi Harita\'ya doner, kipten cikinca geri gelir', () => {
  for (const tab of ['profiles', 'war', 'log']) {
    const into = shell.resolveLeftTabs(TABS, { admin: true, viewing: true, stored: tab, remembered: null });
    assert.equal(into.active, 'layers', `${tab} acikken kipe girildi: Harita`);
    assert.equal(into.remembered, tab);
    // kipte baska tarafa gecis (sekme artik 'layers' olarak sakli): hatirlanan sekme kaybolmaz
    const again = shell.resolveLeftTabs(TABS, { admin: true, viewing: true, stored: 'layers', remembered: into.remembered });
    assert.equal(again.active, 'layers');
    assert.equal(again.remembered, tab);
    const out = shell.resolveLeftTabs(TABS, { admin: true, viewing: false, stored: 'layers', remembered: again.remembered });
    assert.equal(out.active, tab, 'kipten cikinca eski sekme');
    assert.equal(out.remembered, null);
  }
  // kipteyken Gelismeler'e gecen kullanici cikinca orada kalir; hatirlanan sekme unutulur
  const stay = shell.resolveLeftTabs(TABS, { admin: true, viewing: false, stored: 'updates', remembered: 'log' });
  assert.equal(stay.active, 'updates');
  assert.equal(stay.remembered, null);
  // Harita ya da Gelismeler acikken girilen kipte hatirlanacak sekme yok
  const plain = shell.resolveLeftTabs(TABS, { admin: true, viewing: true, stored: 'updates', remembered: null });
  assert.equal(plain.active, 'updates');
  assert.equal(plain.remembered, null);
  // delegede saklanan yonetici sekmesi (eski tarayici kaydi) Harita'ya duser
  assert.equal(shell.resolveLeftTabs(TABS, { admin: false, stored: 'log' }).active, 'layers');
  assert.equal(shell.resolveLeftTabs(TABS, { admin: true, stored: 'yok' }).active, 'layers');
});

test('YT-1: kabuk kaynak sozlesmesi: sekme, bolme, sekme acma olayi ve "Geçmişi aç" kipte kapali', () => {
  // v19 main.js bolmesi: sol sekmeler main-app.js, kayit kutusu ve yongalar main-topbar.js; "kalmadi" butun bolme dosyalarinda
  const main = read('public/js/main-app.js');
  const topbar = read('public/js/main-topbar.js');
  assert.match(main, /resolveLeftTabs\(TABS, \{ admin, viewing, stored: lsGet\(LS_LEFT_TAB, 'layers'\), remembered: tabBeforeViewAs \}\)/);
  assert.ok(!mainAll(read).includes('noViewAs'), 'yalniz Savas\'i gizleyen eski bayrak kalmadi');
  assert.match(main, /nav\.classList\.toggle\('tabs-inline', !admin \|\| viewing\);/, 'iki sekmeli duzen delegedeki gibi');
  assert.match(main, /if \(pane\) pane\.hidden = !on \|\| !leftTabAllowed\(tab, tabViewer\(\)\);/);
  assert.match(main, /if \(!leftTabAllowed\(def, tabViewer\(\)\)\) return;/, 'openLeftTab yonetici sekmesini kipte acmaz');
  // kayit durumu kutusu kipte o tarafin gorecegi halde: yedek cumlesi, dosya boyutu ve "Geçmişi aç" yok
  assert.match(topbar, /function openSaveInfo\(anchor\) \{\n(?:  \/\/[^\n]*\n)*  const admin = store\.isAdmin\(\) && !store\.isViewingAs\(\);/);
  assert.match(topbar, /\n    admin \? el\('div\.save-info-actions', \{\},\n      el\('button\.btn\.sm', \{\n        type: 'button',\n        onclick: \(\) => \{ closePopupMenu\(\); store\.emit\('openLeftTab', 'log'\); \},/);
  // ust cubuk yongalari (canli taraf sayisi, davet) kipte zaten gizli: degismedi
  assert.match(topbar, /if \(!s \|\| !store\.isAdmin\(\) \|\| store\.isViewingAs\(\)\) \{ box\.hidden = true; return; \}/);
  assert.match(topbar, /if \(!store\.isAdmin\(\) \|\| store\.isViewingAs\(\) \|\| !s \|\| !s\.code\) \{ box\.hidden = true; return; \}/);
});

test('YT-1: Taraflar paneli kipte bos; yazan islevler hicbir sey yapmaz', async () => {
  const root = new FakeEl('div');
  panelRoots.set('panel-profiles', root);
  store.setState(adminState());
  store.setConnected(true);
  store.setViewAs(null);
  profiles.init();
  assert.ok(root.all().some((n) => n.textContent.trim() === 'Taraf ekle'), 'kendi gorunumunde panel dolu');
  store.setViewAs('o1');
  await tick(40);
  assert.equal(root.childNodes.length, 0, 'gozlemci gozuyle bakarken Taraflar paneli bos (gercek gozlemcideki gibi)');
  // pencere acan islevler kipte aninda doner: sahte DOM'da pencere acilsaydi hata verirdi
  assert.equal(await profiles.openNewProfile(), undefined);
  assert.equal(await profiles.openCredentials(), undefined);
  store.setViewAs(null);
  await tick(40);
  assert.ok(root.all().some((n) => n.textContent.trim() === 'Taraf ekle'), 'kipten cikinca panel geri gelir');
  const src = read('public/js/panels/profiles.js');
  for (const fn of ['openNewProfile', 'renameProfile', 'changePassword', 'deleteProfile', 'openBulkAdd', 'runBulk', 'openCredentials', 'addGroup', 'renameGroup', 'deleteGroup']) {
    assert.match(src, new RegExp(`function ${fn}\\([^)]*\\) \\{\\n  if \\(!isAdminNow\\(\\)\\) return[^\\n]*;`), `${fn} kapisi`);
  }
  assert.match(src, /function isAdminNow\(\) \{\n  return store\.isAdmin\(\) && !store\.isViewingAs\(\);\n\}/);
  assert.match(src, /store\.on\('viewAs', \(\) => scheduleRender\(true\)\);/);
});

test('YT-1: Gecmis panelinin yazan islevleri kipte calismaz (kaynak sozlesmesi)', () => {
  const src = read('public/js/panels/log.js');
  for (const fn of ['createSnapshot', 'renameSnapshot', 'restoreSnapshot', 'restoreBackup', 'deleteSnapshot', 'restoreCountry']) {
    assert.match(src, new RegExp(`async function ${fn}\\([^)]*\\) \\{\\n  if \\(!canWriteHistory\\(\\)\\) return;`), `${fn} kapisi`);
  }
  assert.match(src, /const canWriteHistory = \(\) => store\.isAdmin\(\) && !store\.isViewingAs\(\);/);
  // kipte tur ve yedek listesi de istenmez (panel gizli; sunucuya bos yere gitmesin). SPEC-v17 K-2: tur listesi okuma
  // kapisindan gecer (taraf gozu ve sunumda kapali, tur onizlemesinde acik); yazma kapisi degismedi.
  assert.match(src, /const canReadHistory = \(\) => store\.isAdmin\(\) && !\(typeof store\.isOtherEye === 'function' \? store\.isOtherEye\(\) : store\.isViewingAs\(\)\);/);
  assert.match(src, /async function loadSnapshots\(\) \{\n  if \(!canReadHistory\(\) \|\| snapLoading\) return;/);
  assert.match(src, /async function loadBackups\(\) \{\n  if \(!canWriteHistory\(\) \|\| backupsLoading\) return;/);
});

// ================================================================ YT-2 / karar 9: girisli tarayicida davet adresi

test('YT-2: davet adresi girisli tarayicida acilirsa kod doner; giris yoksa ya da kod yoksa bilgi satiri cikmaz', () => {
  const auth = { token: 'tok', code: '5TANL8' };
  assert.equal(shell.signedInInviteCode('?code=5TANL8', auth), '5TANL8');
  assert.equal(shell.signedInInviteCode('?code=5tanl8&x=1', auth), '5TANL8', 'giris kutusuyla ayni temizlik');
  assert.equal(shell.signedInInviteCode('?code=5TANL8', null), '', 'giris yok: giris ekrani zaten kodla acilir');
  assert.equal(shell.signedInInviteCode('?code=5TANL8', { token: '' }), '');
  assert.equal(shell.signedInInviteCode('', auth), '');
  assert.equal(shell.signedInInviteCode('?code=', auth), '');
  assert.equal(shell.signedInInviteCode('?code=%3Cb%3E', auth), '', 'bozuk kod');
  assert.equal(shell.inviteCodeFromSearch('?code=ab-12 cd!'), 'AB12CD');
  assert.equal(shell.inviteCodeFromSearch('?code=ABCDEFGHIJKLMNOP'), 'ABCDEFGHIJKL', 'en cok 12 karakter');
});

test('YT-2: "Baska hesapla gir" adresi giris ekranini ayni kodla acar; kod disinda bir sey tasimaz', () => {
  assert.equal(shell.otherAccountUrl('/', '5TANL8'), '/?code=5TANL8');
  assert.equal(shell.otherAccountUrl('/harita/', '5tanl8'), '/harita/?code=5TANL8');
  assert.equal(shell.otherAccountUrl('/', '"><script>'), '/?code=SCRIPT');
  assert.equal(shell.otherAccountUrl('/', ''), '/');
  assert.equal(shell.otherAccountUrl('', 'x'), '/');
});

test('YT-2: kabuk kaynak sozlesmesi: bilgi satiri, cikis yapip kodla giris ekrani, davet penceresinde gizli pencere notu', () => {
  const main = read('public/js/main-app.js'); // v19: davet bilgi satiri main-app.js; "sekme basina kimlik yok" butun bolme dosyalarinda
  assert.match(main, /inviteNoticeCode = signedInInviteCode\(location\.search, auth\);/, 'acilista adres cubugu temizlenmeden once okunur');
  assert.match(main, /function renderInviteNotice\(\)/);
  assert.match(main, /t\('Başka hesapla gir', 'Sign in with another account'\)/);
  assert.match(main, /if \(ok\) \{ logoutTo = otherAccountUrl\(location\.pathname, code\); logout\(\); \}/);
  assert.match(main, /location\.href = logoutTo \|\| location\.pathname;/);
  assert.match(main, /gizli pencere/);
  assert.match(main, /private window/);
  assert.ok(!mainAll(read).includes('sessionStorage.setItem(\'nomos.auth'), 'sekme basina kimlik yok (karar 9)');
  const css = read('public/css/base.css');
  assert.match(css, /#invite-notice \{ grid-row: 5; \}/);
  assert.match(css, /#workspace \{ grid-row: 6; \}/);
});

// ================================================================ YT-3 / karar 10: Kriz Masasi rolu onayi

test('YT-3: Kriz Masasi rolu verilirken onay sorulur: tekli ekleme, rol degistirme, toplu ekleme', () => {
  const q = inLang('tr', () => profiles.adminRoleQuestion('Savunma Bakanlığı'));
  assert.match(q, /Savunma Bakanlığı/);
  assert.match(q, /Kriz Masası \(admin\)/);
  assert.match(q, /her şeyi görür ve değiştirir/i);
  const en = inLang('en', () => profiles.adminRoleQuestion('Ministry'));
  assert.match(en, /Crisis Staff \(admin\)/);
  assert.match(en, /see and change everything/);
  const src = read('public/js/panels/profiles.js');
  // rol degistirme (menu), tekli ekleme (pencere), toplu ekleme (rol admin gelirse)
  assert.match(src, /if \(next === 'admin' && !await confirmAdminRole\(nameOf\(p\)\)\) return;/);
  assert.match(src, /if \(payload\.role === 'admin' && !await confirmAdminRole\(payload\.displayName \|\| payload\.username\)\) return false;/);
  assert.match(src, /if \(role === 'admin' && !await confirmAdminRole\(/);
});

// ================================================================ G-1: gece-14 belirlenimli

test('G-1: gece-14 testleri disa aktarmadan once bekleyen kaydi bitirir (savedAt yarisi yok)', () => {
  const src = read('test/gece-sunucu.test.js');
  const body = (name) => {
    const at = src.indexOf(`test('${name}`);
    assert.ok(at > 0, name);
    return src.slice(at, src.indexOf('\ntest(', at + 10));
  };
  for (const name of ['gece-14: proje dosyasi akisla yazilir', 'gece-14: siniri asan dosyada uyari basta']) {
    const b = body(name);
    const flush = b.indexOf('await api.srv.db.flush();');
    const exp = b.indexOf('/export`');
    assert.ok(flush > 0 && flush < exp, `${name}: flush disa aktarmadan once`);
  }
});

// ================================================================ G-2: acilir menu klavyeyle

function menuItems(node) {
  return node.querySelectorAll('button').filter((b) => b.classList.contains('menu-item') && !b.disabled);
}
function keyboardAnchor() {
  const a = new FakeEl('button');
  a.matches = (sel) => sel === ':focus-visible'; // klavyeyle odaklanmis dugme
  globalThis.document.activeElement = a;
  return a;
}
const MENU = () => [
  { section: 'Başlık' },
  { label: 'Bir' },
  { label: 'Pasif', disabled: true },
  { sep: true },
  { label: 'İki' },
  { label: 'Üç' },
];

test('G-2: klavyeyle acilan menude odak ilk etkin satira gider; ok, Home, End gezer; pasif satir atlanir', async () => {
  const anchor = keyboardAnchor();
  const h = mapMod.popupMenu(anchor, MENU());
  await tick(5);
  const items = menuItems(h.node);
  assert.equal(items.length, 3);
  assert.equal(document.activeElement, items[0], 'ilk etkin satir odakta');
  assert.equal(anchor.getAttribute('aria-haspopup'), 'menu');
  assert.equal(anchor.getAttribute('aria-expanded'), 'true');
  let e = pressKey('ArrowDown');
  assert.equal(document.activeElement, items[1], 'pasif satir atlandi');
  assert.equal(e.defaultPrevented, true, 'sayfa kaymaz');
  pressKey('ArrowDown');
  assert.equal(document.activeElement, items[2]);
  pressKey('ArrowDown');
  assert.equal(document.activeElement, items[0], 'sondan basa sarar');
  pressKey('ArrowUp');
  assert.equal(document.activeElement, items[2], 'bastan sona sarar');
  pressKey('Home');
  assert.equal(document.activeElement, items[0]);
  pressKey('End');
  assert.equal(document.activeElement, items[2]);
  h.close();
  assert.equal(anchor.getAttribute('aria-expanded'), 'false');
  assert.equal(document.activeElement, anchor, 'kapaninca odak acan dugmede');
});

test('G-2: Tab menuyu kapatir ve odagi acan dugmeye verir; Esc de oyle', async () => {
  for (const key of ['Tab', 'Escape']) {
    const anchor = keyboardAnchor();
    const h = mapMod.popupMenu(anchor, MENU());
    await tick(5);
    assert.ok(h.node.parentNode, 'menu acik');
    const e = pressKey(key);
    assert.equal(h.node.parentNode, null, `${key}: menu kapandi`);
    assert.equal(document.activeElement, anchor, `${key}: odak acan dugmede`);
    if (key === 'Tab') assert.equal(e.defaultPrevented, true, 'odak sayfada baska yere kacmaz');
    assert.equal(anchor.getAttribute('aria-expanded'), 'false');
    assert.equal((docListeners.keydown || []).length, 0, 'dinleyici birakildi');
  }
});

test('menu acilir acilmaz (zamanlayici beklenmeden) basilan Esc menuyu kapatir ve yayilmaz (v35 kapanisi, s30 kararsizligi)', async () => {
  // Chromium girdi olaylarini setTimeout'tan once isler: ertelenmis tus dinleyicisinden once gelen Esc draw.js'e gidip
  // secimi temizliyordu. Tus dinleyicisi menuyle birlikte hemen kurulur; yalniz mousedown (acan tik) ertelenir.
  const anchor = new FakeEl('button');
  globalThis.document.activeElement = anchor;
  const h = mapMod.popupMenu(anchor, MENU());
  assert.equal((docListeners.keydown || []).length, 1, 'tus dinleyicisi hemen kurulu');
  assert.equal((docListeners.mousedown || []).length, 0, 'acan tik icin fare dinleyicisi ertelenir');
  const e = pressKey('Escape');
  assert.equal(h.node.parentNode, null, 'menu kapandi');
  assert.equal(e.stopped, true, 'Esc menude kalir, secimi temizleyen genel isleyiciye gitmez');
  await tick(5);
  assert.equal((docListeners.mousedown || []).length, 0, 'kapanmis menu sonradan fare dinleyicisi kurmaz');
  assert.equal((docListeners.keydown || []).length, 0, 'tus dinleyicisi birakildi');
});

test('G-2: fareyle acilan menude odak menunun kendisinde; ilk ok tusu ilk ya da son satira gider', async () => {
  const anchor = new FakeEl('button'); // :focus-visible degil
  globalThis.document.activeElement = anchor;
  let h = mapMod.popupMenu(anchor, MENU());
  await tick(5);
  assert.equal(document.activeElement, h.node, 'odak menu kutusunda (satir vurgulanmaz)');
  assert.equal(h.node.getAttribute('tabindex'), '-1');
  pressKey('ArrowDown');
  assert.equal(document.activeElement, menuItems(h.node)[0]);
  h.close();
  globalThis.document.activeElement = anchor;
  h = mapMod.popupMenu(anchor, MENU());
  await tick(5);
  pressKey('ArrowUp');
  assert.equal(document.activeElement, menuItems(h.node)[2]);
  h.close();
});

test('G-2: menudeki metin kutusunda ok tuslari kutunundur; form iceren menude Tab kutular arasinda gezer', async () => {
  const anchor = keyboardAnchor();
  const box = new FakeEl('div');
  const input = new FakeEl('input');
  const btn = new FakeEl('button');
  box.append(input, btn);
  const h = mapMod.popupMenu(anchor, box);
  await tick(5);
  assert.equal(document.activeElement, input, 'ilk odaklanabilir denetim');
  let e = pressKey('ArrowDown');
  assert.equal(e.defaultPrevented, false, 'metin kutusundaki ok tusuna dokunulmaz');
  assert.equal(document.activeElement, input);
  e = pressKey('Tab');
  assert.equal(e.defaultPrevented, false, 'ilk denetimden Tab: tarayici sonraki denetime gecirir');
  assert.ok(h.node.parentNode, 'menu acik kaldi');
  btn.focus();
  e = pressKey('Tab');
  assert.equal(h.node.parentNode, null, 'son denetimden Tab: menu kapanir');
  assert.equal(document.activeElement, anchor);
  assert.equal(e.defaultPrevented, true);
  // Shift+Tab ilk denetimden: geri cikar
  globalThis.document.activeElement = anchor;
  const h2 = mapMod.popupMenu(anchor, box);
  await tick(5);
  e = pressKey('Tab', { shiftKey: true });
  assert.equal(h2.node.parentNode, null);
  assert.equal(document.activeElement, anchor);
});

// ================================================================ G-3: odak cikinca kutu sunucudaki guncel degeri gosterir

test('G-3: odak kutudan cikinca kutu sunucu degerine esitlenir; bekleyen ya da reddedilen yazim ezilmez', () => {
  const v = pw.valueAfterBlur;
  // hic yazmadan odakta bekleyen kutu, bu arada baskasi degistirdi
  assert.equal(v({ boxValue: 'A Ordusu', serverValue: 'Yeni Ad (sekme 2)' }), 'Yeni Ad (sekme 2)');
  // kutu zaten guncel: dokunma
  assert.equal(v({ boxValue: 'A Ordusu', serverValue: 'A Ordusu' }), undefined);
  // yazim gitti, sunucu kirpti: kutu sunucudaki hali gosterir
  assert.equal(v({ boxValue: 'A Ordusu x ', serverValue: 'A Ordusu x', sentValue: 'A Ordusu x ' }), 'A Ordusu x');
  // yazim hala bekliyor (baglanti yok, yanit gelmedi): yazilan metin kutuda kalir
  assert.equal(v({ boxValue: 'yazdigim', serverValue: 'eski', sentValue: 'yazdigim', stillPending: true }), undefined);
  // gonderilen yazim sunucuya gecmedi (dogrulama reddetti, gecersiz adres): yazilan metin duzeltilebilsin diye kalir
  assert.equal(v({ boxValue: 'htp://bozuk', serverValue: 'https://eski', sentValue: 'htp://bozuk' }), undefined);
  // varlik artik yok: dokunma
  assert.equal(v({ boxValue: 'x', serverValue: undefined }), undefined);
  assert.equal(v({ boxValue: 'x', serverValue: null }), undefined);
  // bos metin gecerli bir sunucu degeridir
  assert.equal(v({ boxValue: 'eski', serverValue: '' }), '');
});

test('G-3: Ozellikler metin kutusu blur\'da gonderimi bitirip degeri esitler (kaynak sozlesmesi)', () => {
  const src = read('public/js/panels/inspector.js');
  const at = src.indexOf('function textControl(');
  const body = src.slice(at, src.indexOf('\n}\n', at));
  assert.match(body, /node\.addEventListener\('blur', \(\) => \{/);
  assert.match(body, /const sent = queue\.pendingValue\(key\);/);
  assert.match(body, /flush\(key\)\.then\(\(\) => settleAfterBlur\(node, key, liveRead \? read : null, sent\)/);
  assert.match(src, /function settleAfterBlur\(node, key, read, sent\) \{/);
  assert.match(src, /valueAfterBlur\(\{ boxValue: node\.value, serverValue, sentValue: sent, stillPending: queue\.has\(key\) \}\)/);
  // odak kutuya geri donduyse ya da kutu sayfadan kalktiysa dokunulmaz
  assert.match(src, /if \(!read \|\| !node\.isConnected \|\| document\.activeElement === node\) return;/);
});

// ================================================================ G-11: yazarken araya giren degisiklik sessiz kalmaz

test('G-11: baglanti varken araya giren degisiklik bildirilir; yazim yine gider (son yazan kazanir)', async () => {
  let server = 'A Ordusu';
  const sent = [];
  const warned = [];
  const q = pw.createWriteQueue({ delay: 10, onOverwrite: (e, other) => warned.push([e.label, e.value, other]) });
  const entry = (value) => ({ value, read: () => server, send: async (val) => { sent.push(val); server = val; }, label: 'Başlık' });
  q.schedule('k', entry('A Ordusu bir'));
  server = 'A Ordusu (ikinci sekme)'; // 500 ms'lik bekleme icinde baska bir Kriz Masasi sekmesi degistirdi
  await tick(40);
  assert.deepEqual(sent, ['A Ordusu bir'], 'yazim gitti: yazan kisinin metni kaybolmaz');
  assert.deepEqual(warned, [['Başlık', 'A Ordusu bir', 'A Ordusu (ikinci sekme)']], 'ezilen deger bildirildi');
  // araya giren yoksa bildirim yok
  q.schedule('k', entry('A Ordusu iki'));
  await tick(40);
  assert.equal(warned.length, 1);
  assert.deepEqual(sent, ['A Ordusu bir', 'A Ordusu iki']);
});

test('G-11: kendi yazimimiz "baskasi degistirdi" sayilmaz (sunucu kirpar, yanit gecikir, sunucu metni duzeltir)', async () => {
  const warned = [];
  // 1) sunucu sondaki boslugu kirpar
  let server = 'ad';
  let q = pw.createWriteQueue({ delay: 5, onOverwrite: (e, other) => warned.push(other) });
  let mk = (value) => ({ value, read: () => server, send: async (val) => { server = val.trim(); }, label: 'x' });
  q.schedule('k', mk('ad b '));
  await tick(25);
  q.schedule('k', mk('ad b c'));
  await tick(25);
  assert.deepEqual(warned, []);
  // 2) yanit gelmeden ikinci yazim gider; sunucuda o sirada bizim ilk yazimimiz vardir
  server = 'ad';
  const acks = [];
  q = pw.createWriteQueue({ delay: 5, onOverwrite: (e, other) => warned.push(other) });
  mk = (value) => ({ value, read: () => server, send: (val) => new Promise((res) => { server = val; acks.push(res); }), label: 'x' });
  q.schedule('k', mk('ad1'));
  await tick(20); // ilk yazim gitti, yanit bekleniyor; sunucu = 'ad1'
  q.schedule('k', mk('ad12'));
  await tick(20); // ikinci yazim, ilk yanit gelmeden
  assert.deepEqual(warned, [], 'sunucudaki deger bizim gonderdigimiz: baskasi degil');
  for (const res of acks) res();
  await tick(5);
  // 3) sunucu metni duzeltti (ic bosluk): yanit geldikten sonra gorulen deger bizimdir
  server = 'ad';
  q = pw.createWriteQueue({ delay: 5, onOverwrite: (e, other) => warned.push(other) });
  const slow = [];
  mk = (value) => ({ value, read: () => server, send: (val) => new Promise((res) => { slow.push(() => { server = val.replace(/\s+/g, ' '); res(); }); }), label: 'x' });
  q.schedule('k', mk('a  b'));
  await tick(20);
  q.schedule('k', mk('a  b c')); // yanit beklenirken yeni harf: kayit surer
  slow.shift()();                // ilk yanit: sunucu 'a b' yazdi
  await tick(25);
  assert.deepEqual(warned, [], 'sunucunun duzelttigi kendi metnimiz');
  while (slow.length) slow.shift()();
  // geri cagri verilmezse sunucu okunmaz bile (eski davranis)
  let reads = 0;
  q = pw.createWriteQueue({ delay: 5 });
  q.schedule('k', { value: 'v', read: () => { reads++; return 'eski'; }, send: async () => {}, label: 'x' });
  await tick(20);
  assert.equal(reads, 1, 'yalniz taban okumasi');
});

// ================================================================ G-5: gizli panel bastan cizilmez

test('G-5: Gecmis gunlugu sekme gizliyken cizilmez, acilinca bir kez cizilir (kaynak sozlesmesi)', () => {
  const src = read('public/js/panels/log.js');
  assert.match(src, /function renderLog\(\) \{\n  if \(!logBox \|\| !store\.isAdmin\(\)\) return;\n  if \(!panelVisible\(\)\) \{ logDirty = true; return; \}\n  logDirty = false;/);
  assert.match(src, /store\.on\('leftTab', \(key\) => \{\n    if \(key !== 'log'\) return;\n    if \(logDirty\) renderLog\(\);/);
});

// v38: "Renkler bolumu" (panels/palette.js) kalkti; G-5 sozlesmesinin o kolu da testten cikti (renk etiketi arayuzde yok)

// ================================================================ G-6: null stil / ikon / renk

test('G-6: normalizeStyle, normalizeIcon, normalizeColorSpec null ve nesne olmayan girdide varsayilani verir', () => {
  for (const bad of [null, 5, 'x', [], true]) {
    assert.deepEqual(schema.normalizeStyle(bad, 'polygon'), schema.normalizeStyle({}, 'polygon'), `stil ${JSON.stringify(bad)}`);
    assert.deepEqual(schema.normalizeStyle(bad, 'line'), schema.normalizeStyle({}, 'line'));
    assert.deepEqual(schema.normalizeIcon(bad), schema.normalizeIcon({}), `ikon ${JSON.stringify(bad)}`);
    assert.deepEqual(schema.normalizeColorSpec(bad), schema.normalizeColorSpec({}), `renk ${JSON.stringify(bad)}`);
    assert.deepEqual(schema.normalizeColorSpec(bad, '#112233'), schema.normalizeColorSpec({}, '#112233'));
  }
  // gecerli girdi degismedi
  assert.equal(schema.normalizeIcon({ shape: 'square', size: 48 }).shape, 'square');
  assert.equal(schema.normalizeStyle({ weight: 5 }, 'line').weight, schema.normalizeStyle({ weight: 5 }, 'line').weight);
});

test('G-6: style: null ya da icon: null tasiyan oge olusturulur ve guncellenir; ice aktarmada dusmez', () => {
  const admin = makeProfile({ username: 'kriz', passwordHash: 'x', role: 'admin', displayName: 'Kriz Masası' });
  const session = newSessionData({ name: 'G6', admin });
  const run = (kind, payload) => applyOp(session, admin, { kind, ...payload });
  const layerId = session.layers[0] ? session.layers[0].id : run('layer:create', { layer: { name: 'K' } }).data.layer.id;
  const marker = { layerId, type: 'marker', title: 'İkonsuz', geometry: { type: 'Point', coordinates: [35.5, 33.9] } };
  const a = run('item:create', { item: { ...marker, icon: null, style: null } });
  const made = session.items.find((x) => x.id === a.data.item.id);
  assert.deepEqual(made.icon, schema.normalizeIcon({}), 'varsayilan ikon');
  const poly = { layerId, type: 'polygon', title: 'Alan', style: null, geometry: { type: 'Polygon', coordinates: [[[35, 33], [36, 33], [36, 34], [35, 33]]] } };
  const b = run('item:create', { item: poly });
  assert.deepEqual(session.items.find((x) => x.id === b.data.item.id).style, schema.normalizeStyle({}, 'polygon'));
  // guncelleme: null stil ya da ikon beklenmeyen hata vermez
  assert.doesNotThrow(() => run('item:update', { id: b.data.item.id, patch: { style: null } }));
  assert.doesNotThrow(() => run('item:update', { id: a.data.item.id, patch: { icon: null } }));
  // elle duzenlenmis proje dosyasi: null stilli oge sessizce dusmez
  const content = sanitizeContent({
    layers: [{ id: 'l_elle00000001', name: 'Elle' }],
    items: [
      { id: 'i_elle00000001', layerId: 'l_elle00000001', type: 'marker', title: 'Bir', icon: null, style: null, geometry: { type: 'Point', coordinates: [35, 33] } },
      { id: 'i_elle00000002', layerId: 'l_elle00000001', type: 'polygon', title: 'İki', style: null, geometry: { type: 'Polygon', coordinates: [[[35, 33], [36, 33], [36, 34], [35, 33]]] } },
    ],
  });
  assert.equal(content.items.length, 2, 'iki oge de ice aktarildi');
});

// ================================================================ G-7: onaydan sonra odak

test('G-7: "Grup" ve "Taraf ekle" dugmesi panel yeniden kurulunca odagi geri alir', async () => {
  const root = new FakeEl('div');
  panelRoots.set('panel-profiles', root);
  store.setState(adminState());
  store.setConnected(true);
  store.setViewAs(null);
  profiles.init();
  const byField = (f) => root.querySelector(`[data-field="${f}"]`);
  const before = byField('act.addGroup');
  assert.ok(before, 'Grup dugmesi kalici alan adi tasir');
  assert.ok(byField('act.addProfile'), 'Taraf ekle dugmesi de');
  before.focus();
  // onaydan sonra gelen yama paneli bastan kurar
  const st = adminState();
  st.groups = [...st.groups, { id: 'g2', name: 'Muhalefet', color: '#0f766e' }];
  store.setState(st);
  await tick(40);
  const after = byField('act.addGroup');
  assert.notEqual(after, before, 'panel bastan kuruldu');
  assert.equal(document.activeElement, after, 'odak yeni Grup dugmesinde (sayfa govdesine dusmedi)');
  // odak panelin disindaysa calinmaz
  const outside = new FakeEl('input');
  outside.focus();
  store.setState(adminState());
  await tick(40);
  assert.equal(document.activeElement, outside);
});

test('G-7: Savas sekmesinde "Faction ekle" dugmesi kalici alan adi tasir (panelin odak geri yuklemesi tanir)', () => {
  const src = read('public/js/panels/war.js');
  // SPEC-v36 6.6: dugme tek yardimcida (addPartyButton), bolum basligi ve bos durum onu kullanir
  const n = (src.match(/dataset: \{ field: 'act\.addFaction' \}, onclick: addFaction,/g) || []).length;
  assert.equal(n, 1, 'tek yardimci');
  assert.equal((src.match(/addPartyButton\(\)/g) || []).length, 3, 'tanim, bolum basligi ve bos durum');
});

// ================================================================ G-9: toplu eklemede yalniz gorunen ad

test('G-9: toplu taraf ekleme iki nokta icermeyen satiri gorunen ad sayar, kullanici adini turetir', () => {
  store.setState(adminState());
  const { rows, errors } = profiles.parseBulk([
    'Deneme Bir',
    'Dışişleri Bakanlığı',
    'Deneme Bir',            // ayni ad ikinci kez: sonuna sayi
    'Savunma',               // turetilen ad mevcut tarafla (savunma) cakisir
    'hizbullah',             // gecerli kullanici adi: eskisi gibi
    'disisleri2::Dışişleri (yedek):Kabine',
    '# yorum',
    '',
  ].join('\n'));
  assert.deepEqual(errors, []);
  assert.deepEqual(rows.map((r) => [r.username, r.displayName]), [
    ['deneme_bir', 'Deneme Bir'],
    ['disisleri_bakanligi', 'Dışişleri Bakanlığı'],
    ['deneme_bir2', 'Deneme Bir'],
    ['savunma2', 'Savunma'],
    ['hizbullah', 'hizbullah'],
    ['disisleri2', 'Dışişleri (yedek)'],
  ]);
  assert.ok(rows.every((r) => schema.validUsername(r.username)));
  assert.ok(rows.slice(0, 4).every((r) => r.generated), 'sifre uretilir');
  assert.deepEqual(rows[5].groups, ['Kabine']);
  // iki nokta tasiyan satirda eski kurallar aynen: gecersiz kullanici adi reddedilir
  const bad = inLang('tr', () => profiles.parseBulk('Deneme Bir:sifre1:Ad'));
  assert.equal(bad.rows.length, 0);
  assert.match(bad.errors[0], /Satır 1: geçersiz kullanıcı adı "Deneme Bir"/);
  // addan kullanici adi turetilemiyorsa (Latin harfi yok) iki dilli, yol gosteren hata
  const none = inLang('tr', () => profiles.parseBulk('国防部'));
  assert.match(none.errors[0], /Satır 1: "国防部" adından kullanıcı adı türetilemedi/);
  const noneEn = inLang('en', () => profiles.parseBulk('国防部'));
  assert.match(noneEn.errors[0], /Line 1: no username could be derived from "国防部"/);
  // v24: pencere party-bulk.js'te; ad tek basina yeter
  const src = read('public/js/panels/party-bulk.js');
  assert.ok(src.includes('Her satıra bir ad; isterseniz kullanici_adi:sifre:Görünen ad:kabine'));
  assert.ok(src.includes('One name per line; or username:password:Display name:cabinet'));
});

// ================================================================ G-4: isaretler 2B donusumle konumlanir

test('G-4: isaret konumu translate3d yerine 2B translate ile yazilir (ikon basina bilesik katman acilmaz)', () => {
  const calls = [];
  class Marker {
    constructor() { this.options = { zIndexOffset: 7 }; this._icon = { style: {} }; this._shadow = { style: {} }; }
    _resetZIndex() { calls.push(this._zIndex); }
    _setPos() { throw new Error('Leaflet\'in translate3d yolu'); }
  }
  const Lfake = { Marker, Browser: { any3d: true } };
  assert.equal(mapMod.flatMarkerPositions(Lfake), true);
  const m = new Marker();
  const pos = { x: 120, y: -35 };
  m._setPos(pos);
  assert.equal(m._icon.style.transform, 'translate(120px,-35px)');
  assert.equal(m._shadow.style.transform, 'translate(120px,-35px)');
  assert.equal(m._icon._leaflet_pos, pos, 'surukleme ve Leaflet.getPosition ayni noktayi okur');
  assert.deepEqual(calls, [-28], 'z sirasi Leaflet\'teki gibi: y + zIndexOffset');
  // golgesiz, ikonsuz isaret
  const bare = new Marker();
  bare._icon = null; bare._shadow = null;
  assert.doesNotThrow(() => bare._setPos({ x: 1, y: 2 }));
  // ikinci cagri yeniden sarmaz
  const fn = Marker.prototype._setPos;
  assert.equal(mapMod.flatMarkerPositions(Lfake), true);
  assert.equal(Marker.prototype._setPos, fn);
  // 3B donusum desteklemeyen tarayicida (Leaflet left/top kullanir) dokunulmaz; Leaflet yoksa da
  class Old { _setPos() { return 'eski'; } }
  assert.equal(mapMod.flatMarkerPositions({ Marker: Old, Browser: { any3d: false } }), false);
  assert.equal(new Old()._setPos(), 'eski');
  assert.equal(mapMod.flatMarkerPositions(undefined), false);
  assert.match(read('public/js/map.js'), /export function initMap\(ctx\) \{\n(?:  \/\/[^\n]*\n)*  flatMarkerPositions\(window\.L\);/);
});
