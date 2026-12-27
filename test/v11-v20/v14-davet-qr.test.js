// SPEC-v14 bolum 5.2: davet QR arayuzu. Kurgusal Model BM kriz haritasi; katilim adresini telefona tasiyan zararsiz
// arayuz kodu. Saf cekirdek (invite-qr-core.js) dogrudan, DOM modulu (invite-qr.js) kucuk bir sahte DOM ile sinanir;
// QR'in ne tasidigi bagimsiz cozucuyle (test/qr-cozucu.js) geri okunarak gosterilir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { registerHooks } from 'node:module';
import { qrDecode } from '../yardimcilar/qr-cozucu.js';

const ROOT = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});
const src = (p) => readFileSync(fileURLToPath(new URL(p, ROOT)), 'utf8');

// ---------------------------------------------------------------- kucuk sahte DOM (ui.modal ve invite-qr.js icin)

const memory = new Map([['nomos.lang', 'tr']]);
globalThis.localStorage = {
  getItem: (k) => (memory.has(k) ? memory.get(k) : null),
  setItem: (k, v) => { memory.set(k, String(v)); },
  removeItem: (k) => { memory.delete(k); },
};
globalThis.window = globalThis;
globalThis.addEventListener = () => {};
globalThis.removeEventListener = () => {};
globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({}) });

class FakeNode {}
class FakeText extends FakeNode {
  constructor(text) { super(); this.textContent = String(text); this.parentNode = null; }
}
class FakeEl extends FakeNode {
  constructor(tag) {
    super();
    this.tagName = String(tag).toUpperCase();
    this.children = [];
    this.childNodes = [];
    this.parentNode = null;
    this.attrs = {};
    this.dataset = {};
    this.style = {};
    this.listeners = {};
    this.disabled = false;
    this.id = '';
    this.className = '';
    this.innerHTML = '';
    this.classList = {
      add: (c) => { if (!this.classList.contains(c)) this.className = `${this.className} ${c}`.trim(); },
      remove: (c) => { this.className = this.className.split(' ').filter((x) => x !== c).join(' '); },
      contains: (c) => this.className.split(' ').includes(c),
      toggle: (c, on) => { const want = on === undefined ? !this.classList.contains(c) : !!on; if (want) this.classList.add(c); else this.classList.remove(c); return want; },
    };
  }
  get textContent() { return this.childNodes.map((n) => n.textContent).join(''); }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  removeAttribute(k) { delete this.attrs[k]; }
  addEventListener(ev, fn) { (this.listeners[ev] ||= []).push(fn); }
  removeEventListener(ev, fn) { this.listeners[ev] = (this.listeners[ev] || []).filter((x) => x !== fn); }
  dispatch(ev) { for (const fn of [...(this.listeners[ev] || [])]) fn({ target: this, currentTarget: this, preventDefault() {} }); }
  click() { if (!this.disabled) this.dispatch('click'); }
  focus() {}
  contains(n) { for (let p = n; p; p = p.parentNode) if (p === this) return true; return false; }
  _detach(n) {
    if (n.parentNode) {
      const p = n.parentNode;
      p.childNodes = p.childNodes.filter((x) => x !== n);
      p.children = p.children.filter((x) => x !== n);
    }
  }
  append(...nodes) {
    for (const n0 of nodes) {
      const n = n0 instanceof FakeNode ? n0 : new FakeText(n0);
      this._detach(n);
      n.parentNode = this;
      this.childNodes.push(n);
      if (n instanceof FakeEl) this.children.push(n);
    }
  }
  after(...nodes) {
    const p = this.parentNode;
    let at = p.childNodes.indexOf(this) + 1;
    for (const n of nodes) {
      p._detach(n);
      n.parentNode = p;
      p.childNodes.splice(at++, 0, n);
      p.children = p.childNodes.filter((x) => x instanceof FakeEl);
    }
  }
  replaceChildren(...nodes) { for (const c of [...this.childNodes]) c.parentNode = null; this.childNodes = []; this.children = []; this.append(...nodes); }
  removeChild(n) { this._detach(n); n.parentNode = null; return n; }
  get firstChild() { return this.childNodes[0] || null; }
  get lastElementChild() { return this.children[this.children.length - 1] || null; }
  remove() { if (this.parentNode) { this.parentNode._detach(this); this.parentNode = null; } }
  // yalniz ".sinif", "etiket" ve "etiket.sinif" seciciler
  _match(sel) {
    const [tag, ...cls] = sel.split('.');
    if (tag && this.tagName !== tag.toUpperCase()) return false;
    return cls.every((c) => this.classList.contains(c));
  }
  querySelectorAll(sel) {
    const parts = sel.split(',').map((s) => s.trim());
    const out = [];
    const walk = (n) => { for (const c of n.children) { if (parts.some((s) => c._match(s))) out.push(c); walk(c); } };
    walk(this);
    return out;
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
}
globalThis.Node = FakeNode;
const modalRoot = new FakeEl('div');
const body = new FakeEl('body');
globalThis.document = {
  documentElement: new FakeEl('html'),
  body,
  activeElement: null,
  createElement: (tag) => new FakeEl(tag),
  createTextNode: (text) => new FakeText(text),
  getElementById: (id) => (id === 'modal-root' ? modalRoot : null),
  addEventListener: () => {},
  removeEventListener: () => {},
};

const core = await import('../../public/js/invite-qr-core.js');
const ui = await import('../../public/js/ui.js');
const iq = await import('../../public/js/invite-qr.js');
const { joinUrl } = await import('../../public/js/map.js');
const { inviteQrText, qrKindPolicy, qrMarkup } = core;

// qrSvg yolunu (M{x} {y}h{w}v1h-{w}z) modul izgarasina geri cizer.
function svgToModules(svg) {
  const vb = /viewBox="0 0 (\d+) \1"/.exec(svg);
  assert.ok(vb, 'viewBox yok');
  const n = Number(vb[1]);
  const d = /<path[^>]* d="([^"]*)"/.exec(svg)[1];
  const grid = new Uint8Array(n * n);
  const re = /M(\d+) (\d+)h(\d+)v1h-\3z/g;
  let m, used = 0;
  while ((m = re.exec(d))) {
    used += m[0].length;
    const x = Number(m[1]), y = Number(m[2]), w = Number(m[3]);
    for (let k = 0; k < w; k++) grid[y * n + x + k] = 1;
  }
  assert.equal(used, d.length, 'yolda taninmayan komut');
  return { n, grid };
}
function decodeSvg(svg, quiet = 4) {
  const { n, grid } = svgToModules(svg);
  const size = n - 2 * quiet;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    if (x < quiet || y < quiet || x >= n - quiet || y >= n - quiet) assert.equal(grid[y * n + x], 0, 'sessiz bolge koyu');
  }
  const mods = new Uint8Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) mods[y * size + x] = grid[(y + quiet) * n + x + quiet];
  return qrDecode(mods, size);
}

// ---------------------------------------------------------------- saf cekirdek

test('inviteQrText: iki parametre, joinUrl ile ayni sonuc, yalniz adres + kod', () => {
  assert.equal(inviteQrText.length, 2);
  for (const base of ['http://192.168.1.23:3000', 'https://xxxx-xxxx-xxxx.trycloudflare.com', 'http://localhost:3000']) {
    assert.equal(inviteQrText(base, 'K7P2QX'), joinUrl(base, 'K7P2QX'));
    assert.match(inviteQrText(base, 'K7P2QX'), /^https?:\/\/[^?#\s]+\/\?code=[A-Z0-9]{6}$/);
    // 22 Kasim 2026 (R-3): yeni komitelerin 8 karakterli kodu da ayni bicimde tasinir; eski 6 karakterli kod yukarida
    assert.equal(inviteQrText(base, 'K7P2QXM4'), joinUrl(base, 'K7P2QXM4'));
    assert.match(inviteQrText(base, 'K7P2QXM4'), /^https?:\/\/[^?#\s]+\/\?code=[A-Z0-9]{8}$/);
  }
  assert.equal(inviteQrText('http://h:3000///', 'K7P2QX'), 'http://h:3000/?code=K7P2QX');
  // fazladan arguman (sifre, kullanici adi, jeton) ciktiya giremez
  assert.equal(inviteQrText('http://h:3000', 'K7P2QX', 'gizliSifre', { token: 'tok', username: 'km' }), 'http://h:3000/?code=K7P2QX');
  // tabanda sorgu ya da parca varsa (ornegin jeton) atilir: QR yalniz koken + kod tasir
  assert.equal(inviteQrText('http://h:3000/?token=abc&password=x', 'K7P2QX'), 'http://h:3000/?code=K7P2QX');
  assert.equal(inviteQrText('http://h:3000/#token=abc', 'K7P2QX'), 'http://h:3000/?code=K7P2QX');
  assert.equal(inviteQrText('http://h:3000', 'A B&c'), 'http://h:3000/?code=A%20B%26c');
});

test('qrKindPolicy: local QR gostermez, public/lan/page gosterir', () => {
  assert.deepEqual(qrKindPolicy('local'), { show: false });
  for (const k of ['public', 'lan', 'page']) assert.equal(qrKindPolicy(k).show, true, k);
});

test('qrMarkup: <svg ile baslar, betik ve olay ozniteligi yok, 272+ baytta bos', () => {
  const svg = qrMarkup('http://192.168.1.23:3000/?code=K7P2QX');
  assert.ok(svg.startsWith('<svg'), svg.slice(0, 20));
  assert.doesNotMatch(svg, /<script|\son[a-z]+=|javascript:|href=/i);
  assert.match(svg, /fill="#ffffff"/);
  assert.match(svg, /fill="#000000"/);
  assert.match(svg, /class="qr-svg"/);
  assert.equal(qrMarkup('x'.repeat(271)).startsWith('<svg'), true);
  assert.equal(qrMarkup('x'.repeat(272)), '');
  assert.equal(qrMarkup(''), '');
  assert.equal(qrMarkup(null), '');
  assert.equal(qrMarkup(undefined), '');
});

test('qrMarkup uctan uca: SVG yolundan geri okunan metin davet adresinin aynisi', () => {
  for (const [base, quiet] of [['http://192.168.1.23:3000', 4], ['https://kelime-kelime-kelime-kelime.trycloudflare.com', 4], ['http://10.0.0.5:3000', 2]]) {
    const text = inviteQrText(base, 'K7P2QX');
    const out = decodeSvg(qrMarkup(text, { quiet }), quiet);
    assert.equal(out.ok, true, out.reason);
    assert.equal(out.text, text);
    assert.equal(out.syndromesOk, true);
  }
});

test('kaynak: QR modullerinde sifre, kullanici adi, jeton okunmaz', () => {
  for (const f of ['public/js/invite-qr-core.js', 'public/js/invite-qr.js']) {
    // yorumlar ve dizge sabitleri (iki dilli arayuz metni "sifre koda girmez" der) atilir; kalan kod bu verileri okumaz
    const code = src(f).replace(/^\s*\/\/.*$/gm, '').replace(/'(?:[^'\\\n]|\\.)*'/g, "''");
    assert.doesNotMatch(code, /password|token|username|setupKey|\bpw\b|creds/i, f);
  }
  // cekirdek Node'da yuklenir: tek ice aktarimi /shared/qr.js
  const imports = [...src('public/js/invite-qr-core.js').matchAll(/^import .* from '([^']+)'/gm)].map((m) => m[1]);
  assert.deepEqual(imports, ['/shared/qr.js']);
});

test('kaynak: invite-qr.js icindeki her t() cagrisi iki dizgeli; Turkce metinde dogru harfler', () => {
  const code = src('public/js/invite-qr.js');
  const calls = [...code.matchAll(/\bt\(\s*'((?:[^'\\]|\\.)*)'\s*(,\s*'((?:[^'\\]|\\.)*)')?/g)];
  assert.ok(calls.length >= 6);
  for (const c of calls) assert.ok(c[2], `tek dilli: ${c[1]}`);
  assert.match(code, /Büyüt/);
});

// ---------------------------------------------------------------- giris kartlari

test('giris karti: QR yalniz adresten uretilir, sifre QR girdisine gitmez', () => {
  const code = src('public/js/panels/profiles.js');
  const start = code.indexOf('function printCreds(');
  const end = code.indexOf('\nexport async function openCredentials', start);
  const fn = code.slice(start, end);
  const calls = [...fn.matchAll(/qrMarkup\(([^)]*)\)/g)].map((m) => m[1].trim());
  assert.deepEqual(calls, ['url'], 'printCreds icinde tek qrMarkup(url) cagrisi');
  assert.ok(fn.indexOf('qrMarkup(url)') < fn.indexOf('rows.map('), 'QR satirlardan once, sifreden bagimsiz kurulur');
  assert.match(fn, /class="qr"/);
  assert.match(fn, /!isLocalHost\(host\) \? qrMarkup\(url\) : ''/, 'yalniz bu bilgisayarin adresinde QR yok');
  assert.match(code, /^import \{[^}]*\bqrMarkup\b[^}]*\} from '\.\.\/invite-qr-core\.js';/m);
  // betik yok: yazdirma cercevesine yalniz HTML ve stil gider
  assert.doesNotMatch(fn, /<script/i);
});

test('giris karti: karttaki QR cozulunce yalniz adres + kod cikar', () => {
  const url = inviteQrText('http://192.168.1.23:3000', 'K7P2QX');
  const out = decodeSvg(qrMarkup(url));
  assert.equal(out.text, url);
  assert.doesNotMatch(out.text, /password|sifre|şifre|user/i);
});

// ---------------------------------------------------------------- ui.modal extraClass

test('ui.modal: istege bagli extraClass kutuya sinif ekler, yoksa bugunku sinif', async () => {
  const p1 = ui.modal({ title: 'x', extraClass: 'qr-full' });
  let box = modalRoot.lastElementChild.children[0];
  assert.equal(box.className, 'modal qr-full');
  box.querySelector('button').click();
  await p1;
  const p2 = ui.modal({ title: 'y', wide: true });
  box = modalRoot.lastElementChild.children[0];
  assert.equal(box.className, 'modal wide');
  box.querySelector('button').click();
  await p2;
  const p3 = ui.modal({ title: 'z', extraClass: 'qr-full" onclick="x' });
  box = modalRoot.lastElementChild.children[0];
  assert.equal(box.className, 'modal', 'gecersiz sinif adi atilir');
  box.querySelector('button').click();
  await p3;
});

// ---------------------------------------------------------------- attachInviteQr

function addressBox(info, code) {
  const parent = new FakeEl('div');
  const box = ui.el('div.join-addr', { 'aria-live': 'polite' });
  box.append(ui.el('div.join-addr-kind', {}, 'tur'), ui.el('div.join-addr-main', {}, ui.el('span.join-url', {}, joinUrl(info.primary, code))));
  for (const o of info.others) box.append(ui.el('div.join-addr-alt', {}, 'Başka ağ adresi: ', ui.el('span', {}, joinUrl(o, code))));
  parent.append(box);
  return { parent, box };
}
const figSvg = (fig) => fig.querySelector('.qr-box').innerHTML;

test('attachInviteQr: figur aria-live kutusunun ICINE degil ardina; birincil adresi kodlar', () => {
  const info = { primary: 'http://192.168.1.23:3000', primaryKind: 'lan', others: [], local: 'http://localhost:3000' };
  const { parent, box } = addressBox(info, 'K7P2QX');
  iq.attachInviteQr(box, info, 'K7P2QX');
  assert.equal(box.querySelectorAll('.qr-fig').length, 0, 'canli bolgenin icinde QR yok');
  assert.equal(parent.children[0], box);
  const fig = parent.querySelector('.qr-fig');
  assert.ok(fig);
  assert.equal(parent.children.indexOf(fig.parentNode === parent ? fig : fig.parentNode), 1, 'hemen ardinda');
  const qrBox = fig.querySelector('.qr-box');
  assert.equal(qrBox.getAttribute('role'), 'img');
  assert.match(qrBox.getAttribute('aria-label'), /192\.168\.1\.23:3000\/\?code=K7P2QX/);
  assert.equal(decodeSvg(figSvg(fig)).text, 'http://192.168.1.23:3000/?code=K7P2QX');
  assert.ok(fig.querySelector('button.qr-zoom'), 'Büyüt dugmesi');
  // ikinci cagri ikinci figur eklemez
  iq.attachInviteQr(box, info, 'K7P2QX');
  assert.equal(parent.querySelectorAll('.qr-fig').length, 1);
});

test('attachInviteQr: yalniz localhost ise QR yok, iki dilli not', () => {
  const info = { primary: 'http://localhost:3000', primaryKind: 'local', others: [], local: '' };
  const { parent, box } = addressBox(info, 'K7P2QX');
  iq.attachInviteQr(box, info, 'K7P2QX');
  assert.equal(parent.querySelectorAll('.qr-fig').length, 0);
  assert.equal(parent.querySelectorAll('.qr-box').length, 0);
  const note = parent.querySelector('.qr-local');
  assert.ok(note);
  assert.match(note.textContent, /telefon/);
});

test('attachInviteQr: oteki adres satirinda QR gecis dugmesi, aria-pressed', () => {
  const info = { primary: 'https://abc-def.trycloudflare.com', primaryKind: 'public', others: ['http://192.168.1.23:3000'], local: '' };
  const { parent, box } = addressBox(info, 'K7P2QX');
  iq.attachInviteQr(box, info, 'K7P2QX');
  const picks = box.querySelectorAll('button.qr-pick');
  assert.equal(picks.length, 2, 'birincil + bir oteki satir');
  const [mainPick, altPick] = picks;
  assert.equal(mainPick.getAttribute('aria-pressed'), 'true');
  assert.equal(altPick.getAttribute('aria-pressed'), 'false');
  altPick.click();
  assert.equal(mainPick.getAttribute('aria-pressed'), 'false');
  assert.equal(altPick.getAttribute('aria-pressed'), 'true');
  assert.equal(parent.querySelectorAll('.qr-fig').length, 1);
  assert.equal(decodeSvg(figSvg(parent.querySelector('.qr-fig'))).text, 'http://192.168.1.23:3000/?code=K7P2QX');
  mainPick.click();
  assert.equal(decodeSvg(figSvg(parent.querySelector('.qr-fig'))).text, 'https://abc-def.trycloudflare.com/?code=K7P2QX');
});

test('qrFigure: sigmayan adreste QR yerine not', () => {
  const fig = iq.qrFigure('https://' + 'a'.repeat(300) + '/?code=K7P2QX');
  assert.equal(fig.querySelectorAll('.qr-box').length, 0);
  assert.match(fig.textContent, /çok uzun/);
});

test('openQrFull: ui.modal qr-full sinifiyla, tam ekranda Büyüt yok', async () => {
  const p = iq.openQrFull('http://192.168.1.23:3000/?code=K7P2QX');
  const backdrop = modalRoot.lastElementChild;
  const box = backdrop.children[0];
  assert.equal(box.className, 'modal qr-full');
  assert.equal(box.querySelectorAll('button.qr-zoom').length, 0, 'tam ekranda Büyüt yok');
  assert.equal(decodeSvg(figSvg(box.querySelector('.qr-fig'))).text, 'http://192.168.1.23:3000/?code=K7P2QX');
  box.querySelector('button').click();
  await p;
});

// ---------------------------------------------------------------- printQr ve main.js kancalari

test('printQr: gizli iframe, betik yok, window.open yok', () => {
  const code = src('public/js/invite-qr.js');
  assert.doesNotMatch(code, /window\.open\s*\(/);
  assert.match(code, /el\('iframe'/);
  const fn = code.slice(code.indexOf('export function printQr('));
  assert.doesNotMatch(fn.slice(0, fn.indexOf('\n}\n')), /<script/i);
});

test('main.js: joinAddressBlock QR kancasi ve openInvite yonetici korumasi', () => {
  // v19 main.js bolmesi: joinAddressBlock main-landing.js, openInvite main-topbar.js, renderPresenting main-app.js
  const code = src('public/js/main-landing.js');
  const jab = code.slice(code.indexOf('function joinAddressBlock('), code.indexOf('function joinCopyText('));
  assert.match(jab, /withQr = true/);
  assert.match(jab, /if \(withQr\) attachInviteQr\(box, info, code\);/);
  assert.ok(jab.indexOf('attachInviteQr') < jab.indexOf('if (onReady) onReady(main)'));
  const topbar = src('public/js/main-topbar.js');
  const inv = topbar.slice(topbar.indexOf('async function openInvite('));
  const firstLines = inv.split(/\r?\n/).slice(1, 3).join('\n');
  assert.match(firstLines, /if \(!store\.isAdmin\(\) \|\| store\.isViewingAs\(\)\) return;/);
  // sunum kipindeki QR C kolunda: renderPresenting'de QR yok
  const app = src('public/js/main-app.js');
  const rp = app.slice(app.indexOf('function renderPresenting('), app.indexOf('function installPresentKeys('));
  assert.doesNotMatch(rp, /qr/i);
});

test('qr.css: belirtecler yalniz qr.css icinde, yuksek karsitlikta QR korunur', () => {
  const css = src('public/css/qr.css');
  assert.match(css, /--qr-light:\s*#fff/);
  assert.match(css, /--qr-dark:\s*#000/);
  assert.match(css, /forced-color-adjust:\s*none/);
  for (const f of ['public/css/base.css', 'public/css/shell.css']) assert.doesNotMatch(src(f), /--qr-(light|dark)/, f);
});
