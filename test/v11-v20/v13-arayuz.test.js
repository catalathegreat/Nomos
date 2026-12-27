// SPEC-v13 bolum 2.3, arayuz kolu (docs/denetim/analiz-2026-11-15b/arayuz.md ve arayuz-dogrulama.md). Kurgusal Model BM
// kriz haritasi oyunu; zararsiz arayuz ve erisilebilirlik duzeltmeleri.
//   A-1: kapali sol panel Tab sirasindan ve erisilebilirlik agacindan cikar; ac/kapa dugmesi aria-expanded/aria-controls.
//   A-2: dar ekranda kendi oynatmasinda cekmece kapanir; yerel ve atlanabilir oynatmada Escape atlar, odak Atla'ya gider.
//   A-3: form penceresinde dogrulama hatasindan sonra odak hatali alana (yoksa dugmeye) doner; hata kutusu role="alert".
//   A-4, A-5, A-6: menu ipucu kisalir; "Oturum hazir" basligi satir kirar; reddedilen ekte notr dosya simgesi.
// Istemci modulleri tarayici icin yazilmis: '/shared/...' yolunu proje klasorune ceviren cozumleme kancasi ve kucuk bir
// sahte DOM ile Node'da yuklenir (v11-kabuk.test.js ile ayni kalip). Tarayicidaki hali raporda (uygulama-arayuz.md).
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
// satir sonu CRLF de olabilir (depoda karisik): kaynak sozlesmeleri LF uzerinden sinanir
const read = (rel) => fs.readFileSync(new URL(rel, ROOT), 'utf8').replace(/\r\n/g, '\n');
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

function memoryStorage() {
  const m = new Map();
  return {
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
// basit secici: etiket, .sinif, #kimlik, [ad] ve [ad="deger"]; virgullu liste
function matchOne(n, sel) {
  const re = /([a-zA-Z][\w-]*)|\.([\w-]+)|#([\w-]+)|\[([\w-]+)(?:="([^"]*)")?\]/g;
  let m;
  let any = false;
  while ((m = re.exec(sel))) {
    any = true;
    if (m[1] && n.tagName !== m[1].toUpperCase()) return false;
    if (m[2] && !n.classList.contains(m[2])) return false;
    if (m[3] && n.id !== m[3]) return false;
    if (m[4]) {
      const v = n.getAttribute(m[4]);
      if (v === null) return false;
      if (m[5] !== undefined && v !== m[5]) return false;
    }
  }
  return any;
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
    this.id = '';
    this.value = '';
    const cls = new Set();
    this.classList = {
      add: (c) => cls.add(c), remove: (c) => cls.delete(c),
      contains: (c) => cls.has(c) || String(this.className || '').split(' ').includes(c),
      toggle: (c, on) => { const want = on === undefined ? !cls.has(c) : !!on; if (want) cls.add(c); else cls.delete(c); return want; },
    };
    this.className = '';
  }
  get isConnected() { let x = this; while (x.parentNode) x = x.parentNode; return x === globalThis.document.body; }
  get children() { return this.childNodes.filter((n) => n instanceof FakeEl); }
  get firstChild() { return this.childNodes[0] || null; }
  get lastElementChild() { const c = this.children; return c[c.length - 1] || null; }
  get textContent() { return this.childNodes.map((n) => n.textContent).join(''); }
  set textContent(v) { this.childNodes = []; if (v !== '') this.append(new FakeText(v)); }
  set innerHTML(v) { this.textContent = String(v).replace(/<[^>]*>/g, ''); }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  hasAttribute(k) { return k in this.attrs; }
  removeAttribute(k) { delete this.attrs[k]; }
  addEventListener(ev, fn) { (this.listeners[ev] ||= []).push(fn); }
  removeEventListener(ev, fn) { this.listeners[ev] = (this.listeners[ev] || []).filter((x) => x !== fn); }
  append(...nodes) { for (const n of nodes) { if (n === null || n === undefined) throw new Error('append(null): tarayici ekrana "null" yazar'); if (n.parentNode) n.parentNode.removeChild(n); n.parentNode = this; this.childNodes.push(n); } }
  removeChild(n) { this.childNodes = this.childNodes.filter((x) => x !== n); n.parentNode = null; return n; }
  remove() { if (this.parentNode) this.parentNode.removeChild(this); }
  contains(n) { for (let x = n; x; x = x.parentNode) if (x === this) return true; return false; }
  closest(sel) { for (let x = this; x instanceof FakeEl; x = x.parentNode) if (sel.split(',').some((s) => matchOne(x, s.trim()))) return x; return null; }
  focus() { globalThis.document.activeElement = this; }
  blur() { if (globalThis.document.activeElement === this) globalThis.document.activeElement = globalThis.document.body; }
  getClientRects() { return [1]; }
  getBoundingClientRect() { return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }; }
  scrollIntoView() {}
  all() { const out = []; const walk = (n) => { for (const c of n.children) { out.push(c); walk(c); } }; walk(this); return out; }
  querySelectorAll(sel) { const parts = sel.split(',').map((s) => s.trim()); return this.all().filter((n) => parts.some((p) => matchOne(n, p))); }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
}
globalThis.Node = FakeNode;
globalThis.Element = FakeEl;
globalThis.HTMLInputElement = FakeEl;
const body = new FakeEl('body');
const roots = new Map();
const docListeners = {};
globalThis.document = {
  documentElement: new FakeEl('html'),
  body,
  activeElement: null,
  createElement: (tag) => new FakeEl(tag),
  createTextNode: (text) => new FakeText(text),
  getElementById: (id) => roots.get(id) || body.all().find((n) => n.id === id) || null,
  querySelector: (sel) => body.querySelector(sel),
  addEventListener: (ev, fn) => { (docListeners[ev] ||= []).push(fn); },
  removeEventListener: (ev, fn) => { docListeners[ev] = (docListeners[ev] || []).filter((x) => x !== fn); },
};
document.activeElement = body;
const modalRoot = new FakeEl('div');
modalRoot.id = 'modal-root';
body.append(modalRoot);

const i18n = await import('../../shared/i18n.js');
const ui = await import('../../public/js/ui.js');
const { store } = await import('../../public/js/store.js');
const fx = await import('../../public/js/battlefx.js');
const profiles = await import('../../public/js/panels/profiles.js');
const updates = await import('../../public/js/panels/updates.js');

function inLang(lang, fn) {
  const prev = i18n.getLang();
  i18n.setLang(lang, { reload: false });
  try { return fn(); } finally { i18n.setLang(prev, { reload: false }); }
}
const click = (b) => b.listeners.click[0]({ preventDefault() {}, stopPropagation() {} });

// ================================================================ A-1 kapali sol panel

test('A-1: kapali sol panel gecis bitince visibility hidden (Tab ve erisilebilirlik agacindan cikar), acilirken hemen gorunur', () => {
  const css = read('public/css/base.css');
  // masaustu kurali: acik halde visibility gecikmesiz
  const base = /#left-panel \{[^}]*\}/.exec(css)[0];
  assert.match(base, /transition: margin-left 0\.2s ease, transform 0\.2s ease, visibility 0s linear 0s;/, base);
  // kapali hal: kayma bitince (0.2 sn) gizlenir; ayni kural 720 px altindaki cekmeceyi de kapsar (orada yalniz transform degisir)
  assert.match(css, /body\.left-collapsed #left-panel \{\n?\s*margin-left: calc\(-1 \* var\(--left-w\)\);\s*visibility: hidden;\s*transition: margin-left 0\.2s ease, transform 0\.2s ease, visibility 0s linear 0\.2s;/);
  const narrow = /@media \(max-width: 720px\) \{[\s\S]*?body\.left-collapsed #left-panel \{ transform: translateX\(-102%\); box-shadow: none; \}/.exec(css);
  assert.ok(narrow, 'dar ekran kurali yalniz transform ve golge; visibility ana kuraldan gelir');
  assert.doesNotMatch(narrow[0].slice(narrow[0].lastIndexOf('body.left-collapsed')), /visibility: visible/);
  // hareket azaltma: gorunurluk gecise girmez, acilista ve kapanista ayni karede degisir
  const calm = /@media \(prefers-reduced-motion: reduce\) \{[^@]*?\n\}/.exec(css.slice(css.indexOf('@media (prefers-reduced-motion: reduce) {\n  .radar-sweep')))[0];
  assert.match(calm, /#left-panel, body\.left-collapsed #left-panel \{ transition-property: margin-left, transform !important; \}/);
});

test('A-1: syncPanelToggle aria-expanded ve aria-controls yazar; kapaninca icerideki odak dugmeye tasinir', () => {
  const toggle = new FakeEl('button');
  const panel = new FakeEl('aside');
  panel.id = 'left-panel';
  const row = new FakeEl('button');
  panel.append(row);
  const outside = new FakeEl('button');
  body.append(toggle, panel, outside);
  // acik
  row.focus();
  assert.equal(ui.syncPanelToggle(toggle, panel, true), false);
  assert.equal(toggle.getAttribute('aria-expanded'), 'true');
  assert.equal(toggle.getAttribute('aria-controls'), 'left-panel');
  assert.equal(document.activeElement, row, 'acikken odak yerinde');
  // kapali, odak panelde: dugmeye
  assert.equal(ui.syncPanelToggle(toggle, panel, false), true);
  assert.equal(toggle.getAttribute('aria-expanded'), 'false');
  assert.equal(document.activeElement, toggle);
  // kapali, odak disarida: dokunulmaz
  outside.focus();
  assert.equal(ui.syncPanelToggle(toggle, panel, false), false);
  assert.equal(document.activeElement, outside);
  // dugme yoksa (giris ekrani) hata vermez
  assert.equal(ui.syncPanelToggle(null, panel, false), false);
  toggle.remove(); panel.remove(); outside.remove();
});

test('A-1: main.js ac/kapa dugmesi aria-controls tasir; sinifi degistiren butun yerler tek yardimcidan (body sinifini izleyen gozlemci) gecer', () => {
  const main = read('public/js/main-app.js');
  assert.match(main, /el\('button#left-toggle\.icon-btn\.tb-icon', \{\n\s*type: 'button',[^\n]*\n\s*'aria-controls': 'left-panel', 'aria-expanded': document\.body\.classList\.contains\('left-collapsed'\) \? 'false' : 'true',/);
  assert.match(main, /function syncLeftPanel\(\) \{\n\s*ui\.syncPanelToggle\(\$\('#left-toggle'\), \$\('#left-panel'\), !document\.body\.classList\.contains\('left-collapsed'\)\);\n\}/);
  assert.match(main, /new MutationObserver\(\(\) => \{[^\n]*syncLeftPanel\(\);[^\n]*\}\)\.observe\(document\.body, \{ attributes: true, attributeFilter: \['class'\] \}\)/);
  // uygulamaya girerken kurulur
  assert.match(main, /watchNarrow\(\);\n\s*watchLeftPanel\(\);/);
});

// ================================================================ A-2 Haritada izle

test('A-2: Escape yalniz yerel ve atlanabilir oynatmada atlar; pencere, sunum, cizim araci, metin kutusu ve kisayol tuslariyla karismaz', () => {
  const esc = (extra = {}) => ({ key: 'Escape', defaultPrevented: false, target: null, ...extra });
  const base = { local: true, skippable: true, modalOpen: false, presenting: false, tool: 'select' };
  assert.equal(fx.fxEscapeSkips(esc(), base), true);
  // delegenin izledigi ya da herkese giden oynatma: Escape hicbir sey yapmaz
  assert.equal(fx.fxEscapeSkips(esc(), { ...base, local: false }), false, 'yayin');
  assert.equal(fx.fxEscapeSkips(esc(), { ...base, skippable: false }), false, 'atlanamaz');
  assert.equal(fx.fxEscapeSkips(esc(), { ...base, local: false, skippable: false }), false, 'delege');
  // acik pencere once kapanir; sunum kendi Esc'ini kullanir; cizim araci Esc ile birakilir
  assert.equal(fx.fxEscapeSkips(esc(), { ...base, modalOpen: true }), false);
  assert.equal(fx.fxEscapeSkips(esc(), { ...base, presenting: true }), false);
  assert.equal(fx.fxEscapeSkips(esc(), { ...base, tool: 'ruler' }), false);
  assert.equal(fx.fxEscapeSkips(esc(), { ...base, tool: 'polygon' }), false);
  // baska tus ya da degistirici (geri al Ctrl+Z ile karismaz), onceden islenmis olay
  assert.equal(fx.fxEscapeSkips(esc({ key: 'z', ctrlKey: true }), base), false);
  assert.equal(fx.fxEscapeSkips(esc({ ctrlKey: true }), base), false);
  assert.equal(fx.fxEscapeSkips(esc({ shiftKey: true }), base), false);
  assert.equal(fx.fxEscapeSkips(esc({ defaultPrevented: true }), base), false);
  // metin kutusundaki Esc yazanin
  const input = new FakeEl('input');
  assert.equal(fx.fxEscapeSkips(esc({ target: input }), base), false);
  const btn = new FakeEl('button');
  assert.equal(fx.fxEscapeSkips(esc({ target: btn }), base), true);
  assert.equal(fx.fxEscapeSkips(null, base), false);
});

test('A-2: dar ekranda oynatma cekmeceyi kapatir, bitince eski haline dondurur; genis ekranda ve zaten kapaliysa dokunmaz', () => {
  const b = new FakeEl('body');
  let restore = fx.collapseDrawerForFx(b, true);
  assert.equal(b.classList.contains('left-collapsed'), true, 'dar ekran: kapandi');
  restore();
  assert.equal(b.classList.contains('left-collapsed'), false, 'bitince acik haline dondu');
  restore = fx.collapseDrawerForFx(b, false);
  assert.equal(b.classList.contains('left-collapsed'), false, 'genis ekran: dokunulmaz');
  restore();
  b.classList.add('left-collapsed');
  restore = fx.collapseDrawerForFx(b, true);
  restore();
  assert.equal(b.classList.contains('left-collapsed'), true, 'zaten kapaliydi: kapali kalir');
});

test('A-2: playFx Escape dinleyicisini yalniz yerel ve atlanabilir oynatmada yakalama evresinde kurar; stop kaldirir, cekmeceyi ve odagi geri verir', () => {
  const src = read('public/js/battlefx.js');
  const play = src.slice(src.indexOf('export function playFx('), src.indexOf('export function initBattleFx('));
  assert.match(play, /const keys = local && skippable;/);
  assert.match(play, /if \(keys\) \{[\s\S]*?window\.addEventListener\('keydown', onKey, true\);/);
  assert.match(play, /const restoreDrawer = focus && skippable \? collapseDrawerForFx\(\) : null;/);
  assert.match(play, /e\.preventDefault\(\);\s*e\.stopImmediatePropagation\(\);\s*stop\(\);/);
  // odak Atla dugmesine
  assert.match(play, /if \(keys && skipBtn\) \{[^\n]*skipBtn\.focus\(/);
  const stopSrc = src.slice(src.indexOf('function stop('), src.indexOf('export const isFxPlaying'));
  assert.match(stopSrc, /if \(run\.onKey\) window\.removeEventListener\('keydown', run\.onKey, true\);/);
  assert.match(stopSrc, /if \(run\.restoreDrawer\) run\.restoreDrawer\(\);/);
  assert.match(stopSrc, /run\.opener/);
  // Atla dugmesi kisayolu duyurur (iki dilli ipucu)
  assert.match(src, /'aria-keyshortcuts': local \? 'Escape' : undefined/);
  assert.match(src, /t\('Animasyonu atla \(Esc\)', 'Skip the animation \(Esc\)'\)/);
  // izleme ve uygulama ayni playFx yolunu kullanir (battle.js'te ilerleme tablosuna dokunulmaz)
  const battle = read('public/js/battle.js');
  assert.match(battle, /await playFx\(fxView\(fx, \(\) => true, \{ keepIds: true \}\), \{ focus: true, skippable: true, local: true \}\);/);
  assert.match(src, /playFx\(shown, \{ focus: applied, skippable: mine \}\);/); // v49 Z-2: yalniz uygulayan oturum
});

// ================================================================ A-3 form hatalari

test('A-3: showFieldError hata kutusunu role="alert" yapar, alani aria-invalid ve aria-describedby ile baglar; temizlerken geri alir', () => {
  const box = new FakeEl('div');
  const input = new FakeEl('input');
  input.setAttribute('aria-describedby', 'zf-1-hint');
  ui.showFieldError(box, 'Görünen adı yazın.', input);
  assert.equal(box.getAttribute('role'), 'alert');
  assert.ok(box.id, 'kutuya kimlik verildi');
  assert.equal(box.hidden, false);
  assert.equal(box.textContent, 'Görünen adı yazın.');
  assert.equal(input.getAttribute('aria-invalid'), 'true');
  assert.equal(input.getAttribute('aria-describedby'), `zf-1-hint ${box.id}`, 'ipucu baglantisi korunur');
  // baska alana gecince eskisi temizlenir
  const other = new FakeEl('input');
  ui.showFieldError(box, 'Başka hata', other);
  assert.equal(input.getAttribute('aria-invalid'), null);
  assert.equal(input.getAttribute('aria-describedby'), 'zf-1-hint');
  assert.equal(other.getAttribute('aria-describedby'), box.id);
  // alansiz hata (sunucu): kutu gorunur, alan isareti yok
  ui.showFieldError(box, 'Sunucu hatası', null);
  assert.equal(other.getAttribute('aria-invalid'), null);
  assert.equal(other.getAttribute('aria-describedby'), null);
  assert.equal(box.hidden, false);
  ui.showFieldError(box, '');
  assert.equal(box.hidden, true);
});

async function openTestModal(onClick) {
  const input = new FakeEl('input');
  const err = new FakeEl('div');
  const content = new FakeEl('div');
  content.append(input, err);
  const opener = new FakeEl('button');
  body.append(opener);
  opener.focus();
  const p = ui.modal({ title: 'Deneme', body: content, actions: [{ label: 'Vazgeç', value: null }, { label: 'Ekle', kind: 'primary', onClick: (ctx) => onClick({ ctx, input, err }) }] });
  await wait(50);
  const box = modalRoot.lastElementChild.children[0];
  const primary = box.querySelectorAll('button').find((b) => b.textContent === 'Ekle');
  return { p, box, input, err, primary, opener };
}

test('A-3: dogrulama hatasinda (onClick false) odak hatali alana doner; fareyle tiklayinca body\'ye dusmez', async () => {
  const m = await openTestModal(({ input, err }) => { ui.showFieldError(err, 'Taraf adını yazın.', input); return false; });
  // fareyle tik: dugme kilitlenince tarayici odagi body'ye birakir
  document.activeElement = body;
  await click(m.primary);
  assert.equal(document.activeElement, m.input, 'odak hatali alanda');
  assert.equal(m.input.getAttribute('aria-invalid'), 'true');
  assert.equal(m.err.getAttribute('role'), 'alert');
  document.activeElement = body;
  // Esc ile kapat
  for (const fn of [...(docListeners.keydown || [])]) fn({ key: 'Escape', defaultPrevented: false, preventDefault() {} });
  assert.equal(await m.p, null);
  assert.equal(document.activeElement, m.opener, 'kapaninca acan ogeye');
  m.opener.remove();
});

test('A-3: alansiz hata (sunucu reddi) ya da false donen islem dugmesinde odak basilan dugmeye doner', async () => {
  const m = await openTestModal(({ err }) => { ui.showFieldError(err, 'Sunucu hatası', null); return false; });
  document.activeElement = body;
  await click(m.primary);
  assert.equal(document.activeElement, m.primary);
  assert.equal(m.primary.disabled, false);
  // odak kutudaki baska bir ogedeyse (Enter ile gonderim) yerinde kalir
  m.input.focus();
  await click(m.primary);
  assert.equal(document.activeElement, m.input);
  for (const fn of [...(docListeners.keydown || [])]) fn({ key: 'Escape', defaultPrevented: false, preventDefault() {} });
  await m.p;
  m.opener.remove();
});

test('A-3: Taraf ekle once gorunen adi denetler (bos pencerede kullanici adi hatasi gelmez); hata hangi alanda soylenir', () => {
  store.raw.profiles = [{ id: 'p1', username: 'savunma', role: 'delegate' }];
  const v = (p) => profiles.validateProfile({ username: '', displayName: '', password: 'abcd1234', ...p });
  inLang('tr', () => {
    assert.deepEqual(v({}), { field: 'displayName', message: 'Görünen adı yazın.' });
    assert.equal(v({ displayName: 'Savunma', username: 'x' }).field, 'username');
    assert.equal(v({ displayName: 'Savunma', username: 'SAVUNMA' }).field, 'username');
    assert.equal(v({ displayName: 'Savunma', username: 'savunma2', password: 'ab' }).field, 'password');
    assert.equal(v({ displayName: 'Savunma', username: 'savunma2' }), null);
  });
  inLang('en', () => assert.equal(v({}).message, 'Enter the display name.'));
  const src = read('public/js/panels/profiles.js');
  assert.match(src, /if \(problem\) \{ showFieldError\(err, problem\.message, \{ displayName: display\.input, username, password: pass \}\[problem\.field\]\); return false; \}/);
});

// v38: renk etiketi penceresi (panels/palette.js) kalkti; kalan uc kutu
test('A-3: hata kutulari role="alert" ile kurulur ve hatayi showFieldError ile alana baglar', () => {
  const prof = read('public/js/panels/profiles.js');
  const map = read('public/js/map.js');
  assert.equal((prof.match(/const err = el\('div\.form-error', \{ role: 'alert', hidden: true \}\);/g) || []).length, 1, 'profiles.js bir kutu (toplu ekleme v24 party-bulk.js)');
  const bulk = read('public/js/panels/party-bulk.js');
  assert.match(bulk, /const err = el\('div\.form-error', \{ role: 'alert', hidden: true \}\);/);
  assert.match(map, /const err = el\('div\.form-error', \{ role: 'alert', hidden: true \}\);/);
  assert.match(map, /showFieldError\(err, emptyError \|\| t\('Bir ad girin\.', 'Enter a name\.'\), box\.input\);/);
  assert.match(bulk, /showFieldError\(err, out\.relationError\);/);
  for (const s of [prof, map, bulk]) assert.doesNotMatch(s, /el\('div\.form-error', \{ hidden: true \}\)/);
});

// ================================================================ A-4, A-5 saf CSS

test('A-4: menu ipucu kisalir (en fazla %45, uc nokta); Gozuyle bak satiri tam adi ipucunda (title) tasir', () => {
  const css = read('public/css/base.css');
  assert.match(css, /\.menu-hint \{ font-size: var\(--fs-label\); color: var\(--text-2\); flex: 0 1 auto; min-width: 0; max-width: 45%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; \}/);
  const main = read('public/js/main-topbar.js');
  assert.match(main, /items\.push\(\{ label: pick\(x, 'displayName'\) \|\| x\.username, hint: `@\$\{x\.username\}`, title: `\$\{pick\(x, 'displayName'\) \|\| x\.username\} \(@\$\{x\.username\}\)`, icon: 'eye',/);
});

test('A-5: "Oturum hazir" kartinda uzun ad satir kirar', () => {
  const css = read('public/css/base.css');
  assert.match(css, /\.code-reveal h2 \{ overflow-wrap: anywhere; \}/);
});

// ================================================================ A-6 reddedilen ek

test('A-6: hatali ekte gorsel gosterilmez, notr dosya simgesi iki dilli adla gorunur; cozulemeyen gorsel de simgeye doner', () => {
  inLang('tr', () => {
    const t1 = updates.attachmentThumb({ status: 'error', localUrl: 'blob:x', name: 'notimage.png' });
    assert.equal(t1.img.hidden, true, 'kirik gorsel yok');
    assert.equal(t1.file.hidden, false);
    assert.equal(t1.file.getAttribute('role'), 'img');
    assert.equal(t1.file.getAttribute('aria-label'), 'Önizlemesi olmayan dosya');
    // yukleniyor: yerel onizleme, ama tarayici cozemezse (onerror) simge
    const t2 = updates.attachmentThumb({ status: 'uploading', localUrl: 'blob:y', name: 'a.png' });
    assert.equal(t2.img.hidden, false);
    assert.equal(t2.img.src, 'blob:y');
    assert.equal(t2.file.hidden, true);
    t2.img.listeners.error[0]({});
    assert.equal(t2.img.hidden, true);
    assert.equal(t2.file.hidden, false);
  });
  inLang('en', () => {
    assert.equal(updates.attachmentThumb({ status: 'error', name: 'x' }).file.getAttribute('aria-label'), 'File without a preview');
  });
  const css = read('public/css/panels.css');
  assert.match(css, /\.upd-attach-file \{[^}]*color: var\(--text-2\)/);
  assert.match(css, /\.upd-attach-file\[hidden\] \{ display: none; \}/);
});
