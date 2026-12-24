// Zorby Map: kurgusal Model BM kriz haritasi. SPEC-v18 5 harita paneli testleri icin kucuk sahte DOM (test dosyasi
// degil, yardimci). Zararsiz arayuz test kodu. v17-duzeltme-dom.test.js FakeEl kalibinin genisletilmisi: insertBefore,
// replaceWith, replaceChildren, kardes dugumler, sinif sirasi korunan classList, dataset <-> data-* ve tarayicidaki
// gibi odak duzeltmesi (odakli dugum agactan cikarsa odak govdeye duser). serialize() yapisal dokum verir: sinif ve
// oznitelikler sirali (iki cizim yolunun ayni DOM'u urettigini karsilastirmak icin).

const kebab = (k) => k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
const camel = (k) => k.replace(/-([a-z])/g, (_, c) => c.toUpperCase());

export class FakeNode {
  constructor() { this.parentNode = null; }
  get nextSibling() {
    const p = this.parentNode;
    if (!p) return null;
    const i = p.childNodes.indexOf(this);
    return p.childNodes[i + 1] || null;
  }
  get previousSibling() {
    const p = this.parentNode;
    if (!p) return null;
    const i = p.childNodes.indexOf(this);
    return i > 0 ? p.childNodes[i - 1] : null;
  }
}

export class FakeText extends FakeNode {
  constructor(text) { super(); this.data = String(text); }
  get textContent() { return this.data; }
  set textContent(v) { this.data = String(v); }
}

function splitTop(sel) {
  const out = [];
  let depth = 0;
  let cur = '';
  for (const ch of sel) {
    if (ch === '(' || ch === '[') depth++;
    if (ch === ')' || ch === ']') depth--;
    if (ch === ',' && depth === 0) { out.push(cur.trim()); cur = ''; continue; }
    cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

// Basit bilesik secici: etiket, .sinif, #kimlik, [oznitelik], [oznitelik="deger"], :not(...). Alt secici yok.
function matchCompound(n, sel) {
  if (!(n instanceof FakeEl)) return false;
  let rest = sel;
  const nots = [];
  rest = rest.replace(/:not\(([^()]*)\)/g, (_, inner) => { nots.push(inner); return ''; });
  for (const inner of nots) if (splitTop(inner).some((s) => matchCompound(n, s))) return false;
  const re = /([a-zA-Z][\w-]*)|\.([\w-]+)|#([\w-]+)|\[([\w-]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]/g;
  let m;
  let any = nots.length > 0;
  while ((m = re.exec(rest))) {
    any = true;
    if (m[1] && n.tagName !== m[1].toUpperCase()) return false;
    if (m[2] && !n.classList.contains(m[2])) return false;
    if (m[3] && n.id !== m[3]) return false;
    if (m[4]) {
      const v = n.getAttribute(m[4]);
      if (v === null || v === undefined) return false;
      const want = m[5] ?? m[6] ?? m[7];
      if (want !== undefined && v !== want) return false;
    }
  }
  return any;
}

export class FakeEl extends FakeNode {
  constructor(tag) {
    super();
    this.tagName = String(tag).toUpperCase();
    this.childNodes = [];
    this.attrs = new Map();
    this.dataset = {};
    this.listeners = {};
    this.html = null;
    this.scrollTop = 0;
    this.scrolledIntoView = 0;
    const props = {};
    this.style = { setProperty: (k, v) => { props[k] = v; }, removeProperty: (k) => { delete props[k]; }, getPropertyValue: (k) => props[k] || '', props };
    const tokens = [];
    this._tokens = tokens;
    this.classList = {
      add: (...c) => c.forEach((x) => { if (!tokens.includes(x)) tokens.push(x); }),
      remove: (...c) => c.forEach((x) => { const i = tokens.indexOf(x); if (i >= 0) tokens.splice(i, 1); }),
      contains: (c) => tokens.includes(c),
      toggle: (c, on) => {
        const want = on === undefined ? !tokens.includes(c) : !!on;
        if (want) this.classList.add(c); else this.classList.remove(c);
        return want;
      },
    };
  }
  get className() { return this._tokens.join(' '); }
  set className(v) { this._tokens.splice(0, this._tokens.length, ...String(v).split(/\s+/).filter(Boolean)); }
  get id() { return this.attrs.get('id') || ''; }
  set id(v) { this.attrs.set('id', String(v)); }
  get title() { return this.attrs.get('title') ?? ''; }
  set title(v) { this.attrs.set('title', String(v)); }
  get hidden() { return this.attrs.has('hidden'); }
  set hidden(v) { if (v) this.attrs.set('hidden', ''); else this.attrs.delete('hidden'); }
  get disabled() { return this.attrs.has('disabled'); }
  set disabled(v) { if (v) this.attrs.set('disabled', ''); else this.attrs.delete('disabled'); }
  get draggable() { return this.attrs.get('draggable') === 'true'; }
  set draggable(v) { this.attrs.set('draggable', v ? 'true' : 'false'); }
  get value() { return this._value !== undefined ? this._value : (this.attrs.get('value') ?? ''); }
  set value(v) { this._value = String(v); }
  get isConnected() { let x = this; while (x.parentNode) x = x.parentNode; return x === globalThis.document.body; }
  get children() { return this.childNodes.filter((n) => n instanceof FakeEl); }
  get firstChild() { return this.childNodes[0] || null; }
  get lastChild() { return this.childNodes[this.childNodes.length - 1] || null; }
  get firstElementChild() { return this.children[0] || null; }
  get textContent() { return this.html !== null ? this.html.replace(/<[^>]*>/g, '') : this.childNodes.map((n) => n.textContent).join(''); }
  set textContent(v) {
    for (const n of [...this.childNodes]) this._detach(n);
    this.html = null;
    if (v !== '' && v !== null && v !== undefined) this._attach(new FakeText(v), null);
  }
  set innerHTML(v) { this.textContent = ''; this.html = String(v); }
  get innerHTML() { return this.html ?? ''; }
  setAttribute(k, v) {
    if (k.startsWith('data-')) { this.dataset[camel(k.slice(5))] = String(v); return; }
    if (k === 'class') { this.className = v; return; }
    this.attrs.set(k, String(v));
  }
  getAttribute(k) {
    if (k.startsWith('data-')) { const v = this.dataset[camel(k.slice(5))]; return v === undefined ? null : String(v); }
    if (k === 'class') return this._tokens.length ? this.className : null;
    return this.attrs.has(k) ? this.attrs.get(k) : null;
  }
  hasAttribute(k) { return this.getAttribute(k) !== null; }
  removeAttribute(k) {
    if (k.startsWith('data-')) { delete this.dataset[camel(k.slice(5))]; return; }
    this.attrs.delete(k);
  }
  addEventListener(ev, fn) { (this.listeners[ev] ||= []).push(fn); }
  removeEventListener(ev, fn) { this.listeners[ev] = (this.listeners[ev] || []).filter((x) => x !== fn); }
  // tarayicidaki odak duzeltmesi: odakli dugum (ya da onu iceren dugum) agactan cikinca odak govdeye duser
  _detach(n) {
    const doc = globalThis.document;
    if (n instanceof FakeEl && doc && doc.activeElement && n.contains(doc.activeElement)) doc.activeElement = doc.body;
    const p = n.parentNode;
    if (p) { p.childNodes.splice(p.childNodes.indexOf(n), 1); n.parentNode = null; }
  }
  _attach(n, before) {
    if (n.parentNode) n.parentNode._detach(n);
    n.parentNode = this;
    const i = before ? this.childNodes.indexOf(before) : -1;
    if (i >= 0) this.childNodes.splice(i, 0, n); else this.childNodes.push(n);
  }
  _wrap(n) { return typeof n === 'string' ? new FakeText(n) : n; }
  append(...nodes) { this.html = null; for (const n of nodes) { if (n === null || n === undefined) throw new Error('append(null): tarayici ekrana "null" yazar'); this._attach(this._wrap(n), null); } }
  appendChild(n) { this.append(n); return n; }
  prepend(...nodes) { const first = this.firstChild; for (const n of nodes) { if (n === null || n === undefined) throw new Error('append(null): tarayici ekrana "null" yazar'); this._attach(this._wrap(n), first); } }
  insertBefore(n, ref) {
    if (ref && ref.parentNode !== this) throw new Error('insertBefore: ref bu dugumun cocugu degil');
    if (n === ref) return n;
    this._attach(n, ref);
    return n;
  }
  removeChild(n) { if (n.parentNode !== this) throw new Error('removeChild: cocuk degil'); this._detach(n); return n; }
  remove() { if (this.parentNode) this.parentNode._detach(this); }
  replaceWith(n) {
    const p = this.parentNode;
    if (!p) return;
    const next = this.nextSibling;
    p._detach(this);
    p._attach(n, next);
  }
  replaceChildren(...nodes) {
    for (const n of [...this.childNodes]) this._detach(n);
    this.html = null;
    this.append(...nodes);
  }
  contains(n) { for (let x = n; x; x = x.parentNode) if (x === this) return true; return false; }
  matches(sel) { return splitTop(sel).some((s) => matchCompound(this, s)); }
  closest(sel) { for (let x = this; x instanceof FakeEl; x = x.parentNode) if (x.matches(sel)) return x; return null; }
  focus() { globalThis.document.activeElement = this; }
  blur() { if (globalThis.document.activeElement === this) globalThis.document.activeElement = globalThis.document.body; }
  scrollIntoView() { this.scrolledIntoView++; }
  get offsetHeight() { return 32; }
  get offsetWidth() { return 300; }
  getBoundingClientRect() { return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }; }
  all() { const out = []; const walk = (n) => { for (const c of n.children) { out.push(c); walk(c); } }; walk(this); return out; }
  // Alt secici (bosluk) desteklenir: son bilesik dugume, oncekiler sirayla atalara (bu dugumun icinde) uyar
  querySelectorAll(sel) {
    const parts = splitTop(sel).map((s) => s.replace(/^:scope\s*>\s*/, '').split(/\s+(?![^[(]*[\])])/).filter(Boolean));
    const scope = this;
    const fits = (n, chain) => {
      if (!matchCompound(n, chain[chain.length - 1])) return false;
      let i = chain.length - 2;
      for (let x = n.parentNode; i >= 0 && x && x !== scope; x = x.parentNode) if (matchCompound(x, chain[i])) i--;
      return i < 0;
    };
    return this.all().filter((n) => parts.some((chain) => fits(n, chain)));
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
}

// Yapisal dokum: etiket, sirali oznitelikler (sinif belirteci sirali, data-* dataset'ten), cocuklar ya da innerHTML.
// Odak ve kaydirma dokume girmez.
export function serialize(n, depth = 0) {
  const pad = '  '.repeat(depth);
  if (n instanceof FakeText) return `${pad}#text ${JSON.stringify(n.data)}`;
  const attrs = [];
  if (n._tokens.length) attrs.push(`class="${[...n._tokens].sort().join(' ')}"`);
  for (const [k, v] of n.attrs) attrs.push(`${k}="${v}"`);
  for (const [k, v] of Object.entries(n.dataset)) if (v !== undefined) attrs.push(`data-${kebab(k)}="${v}"`);
  attrs.sort();
  const head = `${pad}<${n.tagName.toLowerCase()}${attrs.length ? ' ' + attrs.join(' ') : ''}>`;
  if (n.html !== null) return `${head} html=${JSON.stringify(n.html)}`;
  return [head, ...n.childNodes.map((c) => serialize(c, depth + 1))].join('\n');
}

// Sahte olay: dinleyiciler dogrudan cagrilir (kabarcik yok). props: key, ctrlKey, shiftKey, dataTransfer, relatedTarget...
export function fire(node, type, props = {}) {
  let prevented = false;
  const e = {
    type, target: props.target || node, currentTarget: node, key: '', ctrlKey: false, metaKey: false, shiftKey: false,
    preventDefault() { prevented = true; }, stopPropagation() {}, ...props,
  };
  for (const fn of [...(node.listeners[type] || [])]) fn(e);
  return { event: e, prevented };
}

export function dataTransfer() {
  return { effectAllowed: '', dropEffect: '', data: {}, setData(k, v) { this.data[k] = v; }, setDragImage() {} };
}

function memoryStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); }, clear: () => m.clear() };
}

// Genel nesneleri kurar; panel kabini (#panel-layers > #layers-host) ve bildirim kokunu govdeye ekler.
export function installFakeDom() {
  globalThis.localStorage = memoryStorage();
  globalThis.localStorage.setItem('zorby.lang', 'tr');
  globalThis.sessionStorage = memoryStorage();
  globalThis.window = globalThis;
  globalThis.addEventListener = () => {};
  globalThis.removeEventListener = () => {};
  globalThis.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  globalThis.location = { origin: 'http://localhost:3000', hostname: 'localhost', search: '', pathname: '/' };
  globalThis.CSS = { escape: (s) => String(s) };
  // ikon katalogu gibi istekler: ag yok, bos yanit
  globalThis.fetch = async () => ({ ok: false, status: 404, json: async () => ({}) });
  globalThis.Node = FakeNode;
  globalThis.Element = FakeEl;
  const body = new FakeEl('body');
  globalThis.document = {
    documentElement: new FakeEl('html'),
    body,
    activeElement: body,
    createElement: (tag) => new FakeEl(tag),
    createElementNS: (_ns, tag) => new FakeEl(tag),
    createTextNode: (text) => new FakeText(text),
    getElementById: (id) => body.all().find((n) => n.id === id) || null,
    querySelector: (sel) => body.querySelector(sel),
    querySelectorAll: (sel) => body.querySelectorAll(sel),
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  const pane = new FakeEl('div');
  pane.id = 'panel-layers';
  const host = new FakeEl('div');
  host.id = 'layers-host';
  pane.append(host);
  const toasts = new FakeEl('div');
  toasts.id = 'toast-root';
  body.append(pane, toasts);
  return { body, pane, host, toasts };
}
