// Nomos: kurgusal Model BM kriz haritasi. SPEC-v17 A: sablonun istemci tarafi (sunucusuz). Zararsiz bir egitim ve
// oyun yazilimi. Saf islevler (validateProject surum kurali, templateStats, sourceOptions K-11, checkTemplateForm, dosya
// adi, menu satiri U-9), api ekleri, iki pencere kucuk bir sahte DOM ile (v15-tur-sonu-akis kalibi): indirme penceresi
// kaynak secimi, tarih kutusu, sifresiz indirme; acma penceresi ad dolu, kisa sifre istemcide reddedilir, sunucu yaniti
// oldugu gibi doner. Kaynak metni: TR+EN cifti, em dash yok, CSS'te sabit renk yok.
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
const read = (rel) => fs.readFileSync(new URL(rel, ROOT), 'utf8');
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

function memoryStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } };
}
globalThis.localStorage = memoryStorage();
globalThis.localStorage.setItem('nomos.lang', 'tr');
globalThis.sessionStorage = memoryStorage();
globalThis.window = globalThis;
globalThis.addEventListener = () => {};
globalThis.removeEventListener = () => {};
globalThis.innerWidth = 1440;
globalThis.innerHeight = 900;
let fetchLog = [];
let fetchReply = () => ({ ok: true, status: 200, json: async () => ({}) });
globalThis.fetch = async (url, opts = {}) => { fetchLog.push({ url, opts }); return fetchReply(url, opts); };

// ---------------------------------------------------------------- kucuk sahte DOM (v15-tur-sonu-akis kalibi)
class FakeNode {}
class FakeText extends FakeNode {
  constructor(text) { super(); this.data = String(text); this.parentNode = null; }
  get textContent() { return this.data; }
}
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
    this.style = { setProperty() {} };
    this.listeners = {};
    this.hidden = false;
    this.disabled = false;
    this.checked = false;
    this.tabIndex = 0;
    this.id = '';
    this.value = '';
    this.className = '';
  }
  get classList() {
    const self = this;
    const list = () => String(self.className || '').split(/\s+/).filter(Boolean);
    return {
      add: (...c) => { self.className = [...new Set([...list(), ...c])].join(' '); },
      remove: (...c) => { self.className = list().filter((x) => !c.includes(x)).join(' '); },
      contains: (c) => list().includes(c),
      toggle: (c, on) => { const want = on === undefined ? !list().includes(c) : !!on; if (want) self.classList.add(c); else self.classList.remove(c); return want; },
    };
  }
  get isConnected() { let x = this; while (x.parentNode) x = x.parentNode; return x === globalThis.document.body; }
  get children() { return this.childNodes.filter((n) => n instanceof FakeEl); }
  get firstChild() { return this.childNodes[0] || null; }
  get lastElementChild() { const c = this.children; return c[c.length - 1] || null; }
  get textContent() { return this.childNodes.map((n) => n.textContent).join(''); }
  set textContent(v) { this.childNodes = []; if (v !== '') this.append(new FakeText(v)); }
  set innerHTML(v) { this.childNodes = []; const s = String(v).replace(/<[^>]*>/g, ''); if (s) this.append(new FakeText(s)); }
  setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'id') this.id = String(v); }
  getAttribute(k) {
    if (k in this.attrs) return this.attrs[k];
    if (k.startsWith('data-')) { const d = k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase()); return d in this.dataset ? String(this.dataset[d]) : null; }
    return null;
  }
  hasAttribute(k) { return k in this.attrs; }
  removeAttribute(k) { delete this.attrs[k]; }
  addEventListener(ev, fn) { (this.listeners[ev] ||= []).push(fn); }
  removeEventListener(ev, fn) { this.listeners[ev] = (this.listeners[ev] || []).filter((x) => x !== fn); }
  append(...nodes) { for (const n of nodes) { if (n === null || n === undefined) throw new Error('append(null): tarayici ekrana "null" yazar'); if (n.parentNode) n.parentNode.removeChild(n); n.parentNode = this; this.childNodes.push(n); } }
  before(...nodes) { const p = this.parentNode; if (!p) return; const i = p.childNodes.indexOf(this); for (const n of nodes) { n.parentNode = p; p.childNodes.splice(i, 0, n); } }
  removeChild(n) { this.childNodes = this.childNodes.filter((x) => x !== n); n.parentNode = null; return n; }
  remove() { if (this.parentNode) this.parentNode.removeChild(this); }
  contains(n) { for (let x = n; x; x = x.parentNode) if (x === this) return true; return false; }
  focus() { globalThis.document.activeElement = this; }
  click() { return this.fire('click'); }
  select() { this.selected = true; }
  closest() { return null; }
  all() { const out = []; const walk = (n) => { for (const c of n.children) { out.push(c); walk(c); } }; walk(this); return out; }
  querySelectorAll(sel) { const parts = sel.split(',').map((s) => s.trim()); return this.all().filter((n) => parts.some((p) => matchOne(n, p))); }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  fire(ev) { return Promise.all((this.listeners[ev] || []).map((fn) => fn({ type: ev, target: this, preventDefault() {}, stopPropagation() {} }))); }
}
globalThis.Node = FakeNode;
globalThis.Element = FakeEl;
const body = new FakeEl('body');
const docListeners = {};
globalThis.document = {
  documentElement: new FakeEl('html'),
  body,
  activeElement: null,
  visibilityState: 'visible',
  createElement: (tag) => new FakeEl(tag),
  createTextNode: (text) => new FakeText(text),
  getElementById: (id) => body.all().find((n) => n.id === id) || null,
  querySelector: (sel) => body.querySelector(sel),
  addEventListener: (ev, fn) => { (docListeners[ev] ||= []).push(fn); },
  removeEventListener: (ev, fn) => { docListeners[ev] = (docListeners[ev] || []).filter((x) => x !== fn); },
};
document.activeElement = body;
globalThis.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
const modalRoot = new FakeEl('div'); modalRoot.id = 'modal-root';
const toastRoot = new FakeEl('div'); toastRoot.id = 'toast-root';
body.append(modalRoot, toastRoot);

const { store } = await import('../../public/js/store.js');
const i18n = await import('../../shared/i18n.js');
const P = await import('../../public/js/io/project.js');
const TPL = await import('../../public/js/io/template.js');
const MENU = await import('../../public/js/io/template-menu.js');
const { accountMenuRows } = await import('../../public/js/account-menu.js');
const apiMod = await import('../../public/js/api.js');

const admin = { id: 'p_admin1', role: 'admin', username: 'masa' };
const delegate = { id: 'p_del001', role: 'delegate', username: 'lubnan' };
function adminState() {
  store.viewAsId = null;
  store.presenting = false;
  store.setState({
    session: { id: 's_test01', name: 'Lübnan Krizi', settings: {}, views: [{ id: 'v_1' }], prepared: [{ id: 'pr_1' }, { id: 'pr_2' }] },
    me: admin, profiles: [admin, delegate], groups: [], bulletins: [], log: [], online: [],
    layers: [{ id: 'l_1' }, { id: 'l_2' }],
    items: [{ id: 'i_1', createdBy: admin.id }, { id: 'i_2', createdBy: delegate.id }, { id: 'i_3', createdBy: '' }],
    countries: { LB: {} }, palette: [{ id: 'c_1' }], factions: [{ id: 'f_1' }], unitTypes: [{ id: 'u_1' }, { id: 'u_2' }],
  });
  store.connected = true;
}
const ROUNDS = [
  { id: 'n_r2', name: 'Tur 2 sonu', nameEn: 'Round 2 end', createdAt: 200 },
  { id: 'n_auto', name: 'Geri yükleme öncesi 12:00', nameEn: 'Before restore 12:00', createdAt: 250, auto: true },
  { id: 'n_r1', name: 'Tur 1 sonu', nameEn: 'Round 1 end', createdAt: 100 },
  { id: 'n_gone', name: 'Silinmiş tur', nameEn: '', createdAt: 150, missing: true },
  { id: 'n_old', name: 'Before restore 09:00', nameEn: '', createdAt: 50 },
];

// ================================================================ saf islevler

test('validateProject: surum 2 sablon profil istemez; surum 2 sablon degilse TOO_NEW; surum 1 bugunku kurallar (K-12)', () => {
  const tpl = { format: 'zorby-map-project', version: 2, template: true, layers: [], items: [] };
  assert.equal(P.validateProject(tpl), tpl);
  assert.equal(P.isTemplateFile(tpl), true);
  assert.throws(() => P.validateProject({ ...tpl, template: false }), (e) => e.code === 'TOO_NEW');
  assert.throws(() => P.validateProject({ ...tpl, template: undefined }), (e) => e.code === 'TOO_NEW');
  assert.throws(() => P.validateProject({ ...tpl, version: 3 }), (e) => e.code === 'TOO_NEW');
  assert.throws(() => P.validateProject({ format: 'zorby-map-project', version: 1, items: [] }), (e) => e.code === 'NO_ADMIN');
  assert.ok(P.validateProject({ format: 'zorby-map-project', version: 1, profiles: [{ role: 'admin' }] }));
  assert.equal(P.isTemplateFile({ ...tpl, encrypted: true }), false);
});

test('templateStats ve partyItemCount: tarafin cizdigi oge sayilmaz; gorunum ve hazir guncelleme oturum metasindan', () => {
  adminState();
  assert.equal(TPL.partyItemCount(store.raw), 1);
  assert.deepEqual(TPL.templateStats(store.raw), { layers: 2, items: 2, countries: 1, palette: 1, unitTypes: 2, factions: 1, views: 1, prepared: 2, partyItems: 1 });
  const file = { layers: [{}], items: [{}, {}], countries: {}, views: [{}], prepared: [] };
  assert.deepEqual(TPL.templateStats(file), { layers: 1, items: 2, countries: 0, palette: 0, unitTypes: 0, factions: 0, views: 1, prepared: 0, partyItems: 0 });
});

test('sourceOptions (K-11): bugunku hal, elle kaydedilenler eskiden yeniye, sonda (otomatik); icerigi olmayan secilemez; TR ve EN', () => {
  i18n.setLang('tr');
  const o = TPL.sourceOptions(ROUNDS);
  assert.deepEqual(o.map((x) => x.value), ['', 'n_r1', 'n_gone', 'n_r2', 'n_old', 'n_auto']);
  assert.equal(o[0].label, 'Bugünkü hâl');
  assert.equal(o[1].label, 'Tur 1 sonu');
  assert.equal(o[2].disabled, true, 'icerigi olmayan tur secilemez');
  assert.match(o[2].label, /\(içerik yok\)$/);
  assert.equal(o[4].label, 'Before restore 09:00 (otomatik)', 'eski surum otomatik tur adindan taninir');
  assert.equal(o[5].label, 'Geri yükleme öncesi 12:00 (otomatik)');
  assert.deepEqual(o.filter((x) => x.disabled).map((x) => x.value), ['n_gone']);
  i18n.setLang('en');
  const e = TPL.sourceOptions(ROUNDS);
  assert.equal(e[0].label, "Today's state");
  assert.equal(e[1].label, 'Round 1 end');
  assert.equal(e[5].label, 'Before restore 12:00 (automatic)');
  i18n.setLang('tr');
  assert.deepEqual(TPL.sourceOptions(null).map((x) => x.value), ['']);
});

test('checkTemplateForm: sunucu kuraliyla ayni (ad, kullanici adi, en az 8 karakter, eslesme, kurulum anahtari)', () => {
  const ok = { name: 'Yeni', username: 'masa_1', password: '12345678', password2: '12345678' };
  assert.equal(TPL.checkTemplateForm(ok), null);
  assert.equal(TPL.checkTemplateForm({ ...ok, name: '  ' }).field, 'name');
  assert.equal(TPL.checkTemplateForm({ ...ok, username: 'a' }).field, 'username');
  const short = TPL.checkTemplateForm({ ...ok, password: '1234567', password2: '1234567' });
  assert.equal(short.field, 'password');
  assert.match(short.message, /en az 8 karakter/);
  assert.equal(TPL.checkTemplateForm({ ...ok, password2: 'x' }).field, 'password2');
  assert.equal(TPL.checkTemplateForm({ ...ok, needKey: true }).field, 'setupKey');
  assert.equal(TPL.checkTemplateForm({ ...ok, needKey: true, setupKey: 'K' }), null);
});

test('templateFileName: sifresizde komite adi (Turkce harf duzlenir), sifreli dosyada genel ad', () => {
  const d = new Date(2026, 10, 16, 9, 5);
  assert.equal(TPL.templateFileName('Lübnan Krizi JCC', false, d), 'Lubnan-Krizi-JCC-sablon-20261116-0905.nomos');
  assert.equal(TPL.templateFileName('Lübnan Krizi JCC', true, d), 'zorby-map-sablon-20261116-0905.nomos');
});

test('menu satiri (U-9): yalniz admin && !viewing; init iki kez cagrilsa da tek satir; Dosya grubunda', () => {
  const open = () => {};
  assert.equal(MENU.templateMenuRows({ admin: true, viewing: false }, open).filter(Boolean).length, 1);
  assert.equal(MENU.templateMenuRows({ admin: true, viewing: true }, open).filter(Boolean).length, 0, 'taraf gozu, sunum, onizleme');
  assert.equal(MENU.templateMenuRows({ admin: false, viewing: false }, open).filter(Boolean).length, 0, 'delege ve gozlemci');
  assert.equal(MENU.templateMenuRows(undefined, open).filter(Boolean).length, 0);
  MENU.initTemplateMenu(null);
  MENU.initTemplateMenu({});
  assert.equal(accountMenuRows('file', { admin: true, viewing: false }).filter(Boolean).length, 0, 'ctx yokken kayit yok');
  MENU.initTemplateMenu({ store });
  MENU.initTemplateMenu({ store });
  const rows = accountMenuRows('file', { admin: true, viewing: false }).filter(Boolean);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].label, 'Şablon dosyası indir (.nomos)…');
  assert.equal(accountMenuRows('committee', { admin: true, viewing: false }).filter(Boolean).length, 0);
  assert.equal(accountMenuRows('file', { admin: true, viewing: true }).filter(Boolean).length, 0);
  assert.equal(accountMenuRows('file', { admin: false, viewing: false }).filter(Boolean).length, 0);
  i18n.setLang('en');
  assert.equal(MENU.templateMenuRows({ admin: true }, open)[0].label, 'Download template file (.nomos)…');
  i18n.setLang('tr');
});

test('api: exportTemplate sorgusu yalniz tur kimligi ve dates=1; importProject template nesnesini govdeye koyar', async () => {
  adminState();
  fetchLog = [];
  fetchReply = () => ({ ok: true, status: 200, json: async () => ({ version: 2 }) });
  await apiMod.api.exportTemplate();
  await apiMod.api.exportTemplate({ round: 'n_r1', dates: true });
  await apiMod.api.importProject({ format: 'zorby-map-project', version: 2, template: true }, { setupKey: 'K', template: { name: 'Y' } });
  await apiMod.api.importProject({ format: 'zorby-map-project' });
  assert.equal(fetchLog[0].url, '/api/sessions/s_test01/template');
  assert.equal(fetchLog[1].url, '/api/sessions/s_test01/template?round=n_r1&dates=1');
  assert.equal(fetchLog[0].opts.method, 'GET');
  const b = JSON.parse(fetchLog[2].opts.body);
  assert.deepEqual(b, { project: { format: 'zorby-map-project', version: 2, template: true }, template: { name: 'Y' } });
  assert.equal(fetchLog[2].opts.headers['X-Nomos-Setup-Key'], 'K');
  assert.deepEqual(Object.keys(JSON.parse(fetchLog[3].opts.body)), ['project'], 'template yoksa govde bugunku gibi');
});

// ================================================================ pencereler (sahte DOM)

const isOpen = () => modalRoot.children.length > 0;
const topBox = () => modalRoot.lastElementChild && modalRoot.lastElementChild.querySelector('.modal');
const buttons = (box) => box.querySelectorAll('button.btn');

test('indirme penceresi: sayilar, kaynak secimi (turlar gelince), tarih kutusu kapali, sifresiz indirme dogru istegi yapar', async () => {
  adminState();
  const calls = [];
  const downloads = [];
  const fakeApi = { exportTemplate: async (q) => { calls.push(q); return { format: 'zorby-map-project', version: 2, template: true, name: 'Lübnan Krizi' }; } };
  const done = TPL.exportTemplateDialog({ store }, { api: fakeApi, op: async () => ({ snapshots: ROUNDS }), download: (...a) => downloads.push(a) });
  await wait(30);
  const box = topBox();
  assert.ok(box, 'pencere acildi');
  const text = box.textContent;
  assert.match(text, /Katmanlar \(2\)/);
  assert.match(text, /Harita öğeleri \(gizliler gizli kalır\) \(2\)/);
  assert.match(text, /Hazır güncellemeler \(görselsiz\) \(2\)/);
  assert.match(text, /Taraf girişlerinin ve silinmiş girişlerin çizdiği 1 öğe gelmez\./);
  // v17 acik nokta R4-3: "Gelmez" listesinde kuralin satiri ve sayisi
  assert.match(text, /Taraf girişlerinin ve silinmiş girişlerin çizdiği öğeler \(1\)/);
  assert.match(text, /"Seçili taraflar" görünürlüğü olan her şey "Sadece Kriz Masası" olur/);
  assert.match(text, /Tarafların girişleri ve şifreleri/);
  const sel = box.querySelector('select.zm-tpl-source-select');
  assert.deepEqual(sel.querySelectorAll('option').map((o) => o.value), ['', 'n_r1', 'n_gone', 'n_r2', 'n_old', 'n_auto']);
  assert.equal(sel.querySelectorAll('option')[2].disabled, true);
  assert.match(box.querySelector('p.zm-tpl-rounds-note').textContent, /ilk kayıt noktasını seçin/);
  const dates = box.querySelector('input.zm-tpl-dates');
  const enc = box.querySelector('input.zm-tpl-encrypt');
  assert.equal(dates.checked, false, 'tarih varsayilan kapali');
  assert.equal(enc.checked, true, 'sifreleme varsayilan acik');
  // sifre kisa: indirmez, hata kutusu
  box.querySelector('input.zm-tpl-pass1').value = 'kisa';
  await buttons(box).find((b) => b.classList.contains('primary')).click();
  assert.equal(calls.length, 0);
  assert.match(box.querySelector('div.form-error').textContent, /en az 8 karakter/);
  assert.equal(box.querySelector('div.form-error').getAttribute('role'), 'alert');
  // sifresiz, ilk tur, tarihli
  enc.checked = false; await enc.fire('change');
  sel.value = 'n_r1'; await sel.fire('change');
  assert.equal(box.querySelector('p.zm-tpl-counts-note').hidden, false, 'turda sayilar farkli olabilir notu');
  dates.checked = true;
  await buttons(box).find((b) => b.classList.contains('primary')).click();
  const res = await done;
  assert.deepEqual(calls, [{ round: 'n_r1', dates: true }]);
  assert.equal(downloads.length, 1);
  assert.match(downloads[0][0], /^Lubnan-Krizi-sablon-\d{8}-\d{4}\.nomos$/);
  assert.equal(JSON.parse(downloads[0][1]).version, 2);
  assert.equal(res.encrypted, false);
  assert.equal(isOpen(), false);
});

test('indirme penceresi: taraf gozunde ve delegede acilmaz', async () => {
  adminState();
  store.viewAsId = delegate.id;
  assert.equal(store.isViewingAs(), true);
  assert.equal(await TPL.exportTemplateDialog({ store }, { op: async () => ({ snapshots: [] }) }), false);
  assert.equal(isOpen(), false);
  store.viewAsId = null;
  store.setState({ ...store.raw, me: delegate });
  assert.equal(await TPL.exportTemplateDialog({ store }, { op: async () => ({ snapshots: [] }) }), false);
  assert.equal(isOpen(), false);
});

test('acma penceresi: ad dosyadan dolu, kisa sifre istemcide reddedilir, dogru formda sunucu yaniti oldugu gibi doner', async () => {
  const project = { format: 'zorby-map-project', version: 2, template: true, name: 'Geçen yıl', nameEn: '', layers: [{}], items: [{}, {}], tooLargeToImport: { bytes: 1 } };
  const calls = [];
  const reply = { sessionId: 's_yeni01', code: 'ABCDEF', token: 'jeton', profile: { id: 'p_yeni01', username: 'yeni_masa', role: 'admin' }, sessionName: 'Bu yıl', kind: 'template' };
  const fakeApi = { importProject: async (p, o) => { calls.push([p, o]); return reply; } };
  const done = TPL.importTemplateDialog(project, { api: fakeApi, serverInfo: async () => ({ setupKeyRequired: false }) });
  await wait(30);
  const box = topBox();
  assert.ok(box);
  const name = box.querySelector('input.zm-tpl-name');
  assert.equal(name.value, 'Geçen yıl');
  assert.match(box.textContent, /Gelmez: Tarafların girişleri ve şifreleri/);
  const primary = buttons(box).find((b) => b.classList.contains('primary'));
  assert.equal(primary.textContent, 'Komiteyi oluştur');
  name.value = 'Bu yıl';
  box.querySelector('input.zm-tpl-user').value = 'yeni_masa';
  box.querySelector('input.zm-tpl-pass').value = '1234567';
  box.querySelector('input.zm-tpl-pass2').value = '1234567';
  await primary.click();
  assert.equal(calls.length, 0, '7 karakter istemcide reddedildi');
  assert.match(box.querySelector('div.form-error').textContent, /en az 8 karakter/);
  assert.equal(box.querySelector('input.zm-tpl-pass').getAttribute('aria-invalid'), 'true');
  box.querySelector('input.zm-tpl-pass').value = '12345678';
  box.querySelector('input.zm-tpl-pass2').value = '12345678';
  await primary.click();
  const res = await done;
  assert.equal(res, reply, 'sunucu yaniti oldugu gibi');
  assert.equal(calls.length, 1);
  const [file, opts] = calls[0];
  assert.equal(file.version, 2);
  assert.equal(file.template, true);
  assert.equal('tooLargeToImport' in file, false);
  assert.deepEqual(opts, { setupKey: '', template: { name: 'Bu yıl', nameEn: '', adminUsername: 'yeni_masa', adminPassword: '12345678', adminDisplayName: 'yeni_masa', adminDisplayNameEn: '' } });
});

test('acma penceresi: sunucu reddi hata kutusunda; 403 ve gizli alan: kurulum anahtari alani acilir', async () => {
  const project = { format: 'zorby-map-project', version: 2, template: true, name: 'X' };
  let n = 0;
  const fakeApi = { importProject: async () => { n++; const e = new Error('Kurulum anahtarı gerekli'); e.status = 403; throw e; } };
  const done = TPL.importTemplateDialog(project, { api: fakeApi, serverInfo: async (o) => ({ setupKeyRequired: !!(o && o.fresh) }) });
  await wait(30);
  const box = topBox();
  box.querySelector('input.zm-tpl-user').value = 'masa_x';
  box.querySelector('input.zm-tpl-pass').value = '12345678';
  box.querySelector('input.zm-tpl-pass2').value = '12345678';
  const primary = buttons(box).find((b) => b.classList.contains('primary'));
  await primary.click();
  assert.equal(n, 1);
  const keyRow = box.querySelector('input.zm-tpl-key').parentNode;
  assert.equal(keyRow.hidden, false);
  assert.match(box.querySelector('div.form-error').textContent, /kurulum anahtarı istiyor/);
  await buttons(box).find((b) => !b.classList.contains('primary')).click();
  assert.equal(await done, null);
});

// ================================================================ kaynak metni

test('kaynak: arayuz metinleri t(tr, en) cifti; em dash yok; CSS sabit renk tasimaz; project.js sablon dali yaniti oldugu gibi doner', () => {
  for (const rel of ['public/js/io/template.js', 'public/js/io/template-menu.js', 'server/template.js', 'public/css/template.css', 'public/js/io/project.js']) {
    assert.ok(!read(rel).includes('—'), `${rel}: em dash yok`);
  }
  const src = read('public/js/io/template.js');
  // tek argumanli t('...') yok
  assert.doesNotMatch(src, /\bt\('[^']*'\)/);
  const css = read('public/css/template.css');
  assert.match(css.split('\n')[0], /^\/\* Nomos: kurgusal Model BM kriz haritasi\. /);
  assert.doesNotMatch(css.replace(/\/\*[\s\S]*?\*\//g, ''), /#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/, 'sabit renk yok');
  const proj = read('public/js/io/project.js');
  assert.match(proj, /if \(isTemplateFile\(project\)\) \{\s*const mod = await import\('\.\/template\.js'\);\s*return mod\.importTemplateDialog\(project\);/);
  assert.match(read('public/js/io/template-menu.js'), /registerAccountMenuRows\('file'/);
  assert.match(read('public/js/io/template-menu.js'), /import\('\.\/template\.js'\)/, 'agir pencere tembel');
  assert.doesNotMatch(read('public/js/io/template-menu.js'), /from '\.\/template\.js'/);
});
