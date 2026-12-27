// Nomos: kurgusal Model BM kriz haritasi. SPEC-v17 C (kronoloji) istemci: public/js/chronicle.js sahte DOM'da.
// Zararsiz arayuz kodu. Sinananlar: PUBLIC_VIEWER tek nesne, menu satiri (yalniz Kriz Masasi ve !viewing, cevrimdisi
// pasif), tek kayit, pencere her acilista "yalniz herkese acik" (K-14, kip saklanmaz), arsiv uyarisi, istek adresi
// (jeton baslikta), is surerken ikinci istek yok, yarim yanit kaydedilmez, hata metni iki dilli, metinlerde uzun tire yok.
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

function memoryStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); }, keys: () => [...m.keys()] };
}
globalThis.localStorage = memoryStorage();
globalThis.localStorage.setItem('nomos.lang', 'tr');
globalThis.sessionStorage = memoryStorage();
globalThis.window = globalThis;
globalThis.addEventListener = () => {};
globalThis.removeEventListener = () => {};

// ---------------------------------------------------------------- en kucuk sahte DOM
class FakeNode {}
class FakeText extends FakeNode {
  constructor(text) { super(); this.data = String(text); }
  get textContent() { return this.data; }
}
class FakeEl extends FakeNode {
  constructor(tag) {
    super();
    this.tagName = String(tag).toUpperCase();
    this.childNodes = []; this.attrs = {}; this.dataset = {}; this.style = {}; this.listeners = {};
    this.hidden = false; this.checked = false; this.disabled = false; this.value = ''; this.className = ''; this.id = '';
  }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  addEventListener(ev, fn) { (this.listeners[ev] ||= []).push(fn); }
  append(...nodes) { for (const n of nodes) { if (n === null || n === undefined) throw new Error('append(null): tarayici ekrana "null" yazar'); this.childNodes.push(n); } }
  get textContent() { return this.childNodes.map((n) => n.textContent).join(''); }
  all() { const out = []; const walk = (n) => { for (const c of n.childNodes) if (c instanceof FakeEl) { out.push(c); walk(c); } }; walk(this); return out; }
  fire(ev) { for (const fn of this.listeners[ev] || []) fn({ type: ev, target: this }); }
}
globalThis.Node = FakeNode;
globalThis.document = {
  createElement: (tag) => new FakeEl(tag),
  createTextNode: (text) => new FakeText(text),
  body: new FakeEl('body'),
  documentElement: new FakeEl('html'),
  getElementById: () => null,
};

const { store, PUBLIC_VIEWER: STORE_PV } = await import('../../public/js/store.js');
const { PUBLIC_VIEWER } = await import('../../shared/public-viewer.js');
const AM = await import('../../public/js/account-menu.js');
const CH = await import('../../public/js/chronicle.js');

const INFO = { admin: true, viewing: false, presenting: false, connected: true };

test('PUBLIC_VIEWER: store.js ve shared ayni nesne (K-13)', () => {
  assert.equal(STORE_PV, PUBLIC_VIEWER);
  assert.equal(read('server/chronicle.js').includes("from '../../shared/public-viewer.js'"), true);
  assert.equal(/PUBLIC_VIEWER\s*=/.test(read('server/chronicle.js')), false, 'ikinci kopya yok');
});

test('menu satiri: yalniz Kriz Masasi ve !viewing; cevrimdisi pasif ve nedeni yazar; tek kayit', () => {
  assert.deepEqual(CH.chronicleRows({ ...INFO, admin: false }), []);
  assert.deepEqual(CH.chronicleRows({ ...INFO, viewing: true }), []);
  assert.deepEqual(CH.chronicleRows(null), []);
  const [row] = CH.chronicleRows(INFO);
  assert.equal(row.label, 'Kronoloji indir (.html)…');
  assert.equal(row.disabled, false);
  const [off] = CH.chronicleRows({ ...INFO, connected: false });
  assert.equal(off.disabled, true);
  assert.equal(off.title, 'Bağlantı yokken kronoloji hazırlanamaz');
  CH.initChronicle(null);
  CH.initChronicle({});
  assert.equal(AM.accountMenuRows('file', INFO).length, 0, 'store yokken kayit yok');
  CH.initChronicle({ store });
  CH.initChronicle({ store });
  assert.equal(AM.accountMenuRows('file', INFO).length, 1, 'iki init tek satir');
  assert.equal(AM.accountMenuRows('file', { ...INFO, viewing: true }).length, 0, 'taraf gozu ve onizlemede yok');
  assert.equal(AM.accountMenuRows('file', { ...INFO, admin: false }).length, 0, 'delege menusunde yok');
});

test('pencere: her acilista herkese acik; saklanan "all" degeri kipi degistirmez; arsiv secilince uyari gorunur', () => {
  localStorage.setItem('zm-chronicle-scope', 'all');
  const a = CH.chronicleBody();
  assert.equal(a.inputs.pub.checked, true);
  assert.equal(a.inputs.all.checked, false);
  assert.equal(a.warn.hidden, true);
  assert.equal(a.read().scope, 'public');
  a.inputs.pub.checked = false; a.inputs.all.checked = true; a.inputs.all.fire('change');
  assert.equal(a.warn.hidden, false);
  assert.equal(a.warn.getAttribute('role'), 'status');
  assert.ok(a.warn.textContent.includes('Gizli içerik var.'));
  assert.equal(a.read().scope, 'all');
  const b = CH.chronicleBody();
  assert.equal(b.read().scope, 'public', 'yeni pencere yine herkese acik');
  localStorage.removeItem('zm-chronicle-scope');
  // gorsel ve dil tercihi saklanir
  localStorage.setItem(CH.LS_MEDIA, '0');
  localStorage.setItem(CH.LS_LANG, 'en');
  const c = CH.chronicleBody();
  assert.deepEqual(c.read(), { scope: 'public', media: false, lang: 'en' });
  localStorage.removeItem(CH.LS_MEDIA); localStorage.removeItem(CH.LS_LANG);
  assert.deepEqual(CH.chronicleBody().read(), { scope: 'public', media: true, lang: 'tr' });
  assert.equal(read('public/js/chronicle.js').includes('zm-chronicle-scope'), false, 'kip anahtari hic yazilmaz (K-14)');
});

function env(over = {}) {
  const calls = { fetch: [], download: [], toast: [] };
  return {
    calls,
    fetch: async (url, opts) => { calls.fetch.push({ url, opts }); return over.res || { ok: true, status: 200, text: async () => '<!doctype html><html></html>\n', headers: { get: () => "attachment; filename=\"a.html\"; filename*=UTF-8''%C5%9Fam-kronoloji.html" } }; },
    token: () => 'jeton-123',
    sid: () => 's_abcdef1',
    download: (name, blob) => calls.download.push({ name, blob }),
    toast: (m, k) => calls.toast.push([m, k]),
    tz: () => 'Europe/Istanbul',
    ...over.env,
  };
}

test('istek: adres scope, media, lang, tz tasir; jeton adreste degil baslikta; ad Content-Dispositiondan', async () => {
  const e = env();
  const r = await CH.downloadChronicle({ scope: 'all', media: false, lang: 'en' }, e);
  assert.equal(r.ok, true);
  const { url, opts } = e.calls.fetch[0];
  assert.equal(url, '/api/sessions/s_abcdef1/chronicle?scope=all&media=0&lang=en&tz=Europe%2FIstanbul');
  assert.equal(url.includes('jeton'), false);
  assert.equal(opts.headers.Authorization, 'Bearer jeton-123');
  assert.equal(opts.cache, 'no-store');
  assert.equal(e.calls.download[0].name, 'şam-kronoloji.html');
  assert.equal(CH.chronicleUrl('s_x', {}), '/api/sessions/s_x/chronicle?scope=public&media=1&lang=tr');
});

test('is surerken ikinci cagri istek atmaz', async () => {
  let release;
  const e = env({ env: { fetch: async (url) => { e.calls.fetch.push({ url }); await new Promise((r) => { release = r; }); return { ok: true, status: 200, text: async () => '</html>', headers: { get: () => '' } }; } } });
  const p1 = CH.downloadChronicle({ scope: 'public' }, e);
  assert.equal(CH.isBusy(), true);
  assert.equal(CH.chronicleRows(INFO)[0].disabled, true, 'satir pasif');
  assert.deepEqual(await CH.downloadChronicle({ scope: 'public' }, e), { skipped: true });
  await new Promise((r) => { setTimeout(r, 0); });
  release();
  assert.equal((await p1).ok, true);
  assert.equal(e.calls.fetch.length, 1);
  assert.equal(CH.isBusy(), false);
});

test('yarim yanit kaydedilmez; govde okunamazsa da; sunucu hatasi iki dilli toast; ag hatasi', async () => {
  const cut = env({ res: { ok: true, status: 200, text: async () => '<!doctype html><html><body><p>yar', headers: { get: () => '' } } });
  const r1 = await CH.downloadChronicle({ scope: 'public' }, cut);
  assert.equal(r1.ok, false);
  assert.equal(cut.calls.download.length, 0, 'eksik dosya indirilmez');
  assert.deepEqual(cut.calls.toast.at(-1), ['Kronoloji yarıda kesildi; yeniden deneyin.', 'error']);
  const broken = env({ res: { ok: true, status: 200, text: async () => { throw new TypeError('terminated'); }, headers: { get: () => '' } } });
  assert.equal((await CH.downloadChronicle({ scope: 'public' }, broken)).ok, false);
  assert.equal(broken.calls.download.length, 0);
  const busy = env({ res: { ok: false, status: 503, json: async () => ({ error: 'Bu komitenin kronolojisi şu anda hazırlanıyor.', errorEn: 'being prepared' }) } });
  const r3 = await CH.downloadChronicle({ scope: 'public' }, busy);
  assert.equal(r3.status, 503);
  assert.match(busy.calls.toast.at(-1)[0], /^Kronoloji indirilemedi: Bu komitenin kronolojisi şu anda hazırlanıyor\./);
  const net = env({ env: { fetch: async () => { throw new TypeError('Failed to fetch'); } } });
  assert.equal((await CH.downloadChronicle({ scope: 'public' }, net)).ok, false);
  assert.equal(net.calls.download.length, 0);
  assert.equal(CH.isCompleteChronicle('x</html>\n'), true);
  assert.equal(CH.isCompleteChronicle('x</html'), false);
  assert.equal(CH.isCompleteChronicle(null), false);
});

test('metinler: her t() cagrisi iki dilli, uzun tire yok; CSS dosyasi baglam notuyla baslar ve yalniz .zm-chron-*', () => {
  const src = read('public/js/chronicle.js');
  assert.equal(src.includes('—'), false);
  for (const m of src.matchAll(/\bt\(\s*(['`])((?:\\.|(?!\1).)*)\1\s*([,)])/g)) assert.equal(m[3], ',', `tek dilli t(): ${m[2]}`);
  const css = read('public/css/chronicle.css');
  assert.ok(css.startsWith('/* Nomos: kurgusal Model BM kriz haritasi. '));
  for (const sel of css.replace(/\/\*[\s\S]*?\*\//g, '').match(/^[^{}]+(?=\{)/gm) || []) {
    for (const part of sel.split(',')) assert.match(part.trim(), /^\.zm-chron-/, part);
  }
  assert.equal(read('server/chronicle-render.js').includes('—'), false);
});
