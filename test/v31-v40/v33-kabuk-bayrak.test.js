// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v33 3.1 ve 3.2: kabuk bayraklari
// (public/js/shell-flags.js) ve govde sinifi gozlemcisi. Kucuk sahte DOM: dugumler degisince gercek tarayicidaki gibi
// mutasyon kaydi uretir; sahte MutationObserver yalniz izledigi hedefe (ve acildiysa alt agaca) dusen kaydi alir.
// Boylece hem siniflarin dogru konup kalktigi hem de haritanin alt agacinin hicbir gozlemciye dusmedigi sinanir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const ROOT = new URL('../../', import.meta.url);

// ---------------------------------------------------------------- sahte DOM + gozlemci

const REG = [];
const RECORDS = [];
function within(n, anc) { for (let p = n; p; p = p.parentNode) if (p === anc) return true; return false; }
function emit(rec) {
  RECORDS.push(rec);
  for (const r of REG) {
    if (r.obs.dead) continue;
    const { node, opts } = r;
    const near = rec.target === node || (opts.subtree && within(rec.target, node));
    if (!near) continue;
    const hit = (rec.type === 'childList' && opts.childList)
      || (rec.type === 'attributes' && opts.attributes && (!opts.attributeFilter || opts.attributeFilter.includes(rec.attributeName)));
    if (hit && !r.obs.q.includes(rec)) r.obs.q.push(rec);
  }
}
class FakeMO {
  constructor(cb) { this.cb = cb; this.q = []; this.dead = false; FakeMO.all.push(this); }
  observe(node, opts) {
    const i = REG.findIndex((r) => r.obs === this && r.node === node);
    if (i >= 0) REG.splice(i, 1);
    REG.push({ obs: this, node, opts: { ...opts } });
  }
  disconnect() { this.dead = true; }
  takeRecords() { const q = this.q; this.q = []; return q; }
}
FakeMO.all = [];
// mikro gorev benzeri: kuyruklar bosalana kadar geri cagrilari kostur
function flush() {
  for (let guard = 0; guard < 20; guard++) {
    const busy = FakeMO.all.filter((o) => !o.dead && o.q.length);
    if (!busy.length) return;
    for (const o of busy) o.cb(o.takeRecords(), o);
  }
  throw new Error('gozlemci dongusu');
}

class El {
  constructor(tag, { id = '', cls = [], hidden = false } = {}) {
    this.tagName = tag.toUpperCase();
    this.id = id;
    this.children = [];
    this.parentNode = null;
    this._hidden = hidden;
    const set = new Set(cls);
    const self = this;
    this.classList = {
      contains: (c) => set.has(c),
      add: (c) => { set.add(c); emit({ type: 'attributes', target: self, attributeName: 'class' }); },
      remove: (c) => { set.delete(c); emit({ type: 'attributes', target: self, attributeName: 'class' }); },
      toggle: (c, on) => {
        const want = on === undefined ? !set.has(c) : !!on;
        if (want) set.add(c); else set.delete(c);
        emit({ type: 'attributes', target: self, attributeName: 'class' });
        return want;
      },
      [Symbol.iterator]: () => set[Symbol.iterator](),
    };
  }
  get hidden() { return this._hidden; }
  set hidden(v) { this._hidden = !!v; emit({ type: 'attributes', target: this, attributeName: 'hidden' }); }
  setAttribute(k) { emit({ type: 'attributes', target: this, attributeName: k }); }
  append(...ns) { for (const n of ns) { n.parentNode = this; this.children.push(n); emit({ type: 'childList', target: this }); } return this; }
  remove() {
    const p = this.parentNode;
    if (!p) return;
    p.children = p.children.filter((x) => x !== this);
    this.parentNode = null;
    emit({ type: 'childList', target: p });
  }
}
const mk = (tag, o, ...kids) => new El(tag, o).append(...kids);

function buildDoc() {
  REG.length = 0;
  FakeMO.all.length = 0;
  const ids = {};
  const reg = (n) => { if (n.id) ids[n.id] = n; for (const c of n.children) reg(c); return n; };
  const mapPane = mk('div', { cls: ['leaflet-pane', 'leaflet-map-pane'] }, mk('div', { cls: ['leaflet-pane', 'leaflet-marker-pane'] }));
  const map = mk('div', { id: 'map' }, mapPane, mk('div', { cls: ['leaflet-control-container'] }));
  const mapWrap = mk('div', { id: 'map-wrap' }, map, mk('div', { id: 'toolbar' }), mk('div', { id: 'basemap-container' }), mk('div', { id: 'map-hint', hidden: true }));
  const workspace = mk('main', { id: 'workspace' }, mk('aside', { id: 'left-panel' }), mapWrap, mk('aside', { id: 'right-panel', hidden: true }, mk('div', { id: 'inspector' })));
  const app = mk('section', { id: 'screen-app', hidden: true }, mk('header', { id: 'topbar' }), workspace, mk('footer', { id: 'statusbar' }));
  const body = mk('body', {}, mk('section', { id: 'screen-landing' }), app, mk('div', { id: 'modal-root' }), mk('div', { id: 'toast-root' }));
  const html = mk('html', {}, body);
  reg(html);
  return { documentElement: html, body, getElementById: (id) => ids[id] || null, ids, mapPane };
}

const SF = await import('../../public/js/shell-flags.js');

test('SPEC-v33 3.1: gozlemciler dar; alt agac yok, #map yalniz dogrudan cocuk listesi', () => {
  const d = buildDoc();
  const h = SF.installShellFlags({ doc: d, MO: FakeMO });
  assert.ok(h);
  try {
    assert.ok(REG.length > 0);
    for (const r of REG) {
      assert.ok(!r.opts.subtree, `alt agac izleniyor: ${r.node.id || r.node.tagName}`);
      assert.ok(!within(r.node, d.ids.map) || r.node === d.ids.map, `harita icinde gozlenen dugum: ${r.node.tagName}`);
    }
    const onMap = REG.filter((r) => r.node === d.ids.map);
    assert.equal(onMap.length, 1);
    assert.deepEqual(Object.keys(onMap[0].opts).sort(), ['childList']);
    // harita icindeki her degisim hicbir gozlemciye dusmez
    flush();
    const marker = new El('div', { cls: ['leaflet-marker-icon'] });
    d.mapPane.children[0].append(marker);
    marker.classList.add('selected');
    marker.setAttribute('style');
    d.mapPane.setAttribute('style');
    d.mapPane.append(new El('img', { cls: ['leaflet-tile'] }));
    assert.deepEqual(FakeMO.all.filter((o) => o.q.length).length, 0);
  } finally { h.disconnect(); }
});

test('SPEC-v33 3.1: siniflar dogru konup kalkar', () => {
  const d = buildDoc();
  const h = SF.installShellFlags({ doc: d, MO: FakeMO });
  const B = d.body.classList;
  const W = d.ids['map-wrap'].classList;
  try {
    // uygulama ekrani
    assert.ok(!B.contains('zm-sf-app'));
    d.ids['screen-app'].hidden = false; flush();
    assert.ok(B.contains('zm-sf-app'));
    // sag panel: govde ve #workspace
    d.ids['right-panel'].hidden = false; flush();
    assert.ok(B.contains('zm-sf-right') && d.ids.workspace.classList.contains('zm-sf-right'));
    d.ids['right-panel'].hidden = true; flush();
    assert.ok(!B.contains('zm-sf-right') && !d.ids.workspace.classList.contains('zm-sf-right'));
    // pencere: arka plan + .modal; sonra yan pencereye donusur (sinif sonradan eklenir)
    const box = new El('div', { cls: ['modal'] });
    const backdrop = mk('div', { cls: ['modal-backdrop'] }, box);
    d.ids['modal-root'].append(backdrop); flush();
    assert.ok(B.contains('zm-sf-modal') && B.contains('zm-sf-backdrop') && !B.contains('zm-sf-side'));
    backdrop.classList.add('zm-side-backdrop'); flush();
    assert.ok(B.contains('zm-sf-side'));
    backdrop.remove(); flush();
    assert.ok(!B.contains('zm-sf-modal') && !B.contains('zm-sf-backdrop') && !B.contains('zm-sf-side'));
    // acilir menu ve altlik menusu
    const menu = mk('div', { cls: ['menu-pop', 'wide'] }, new El('div', { cls: ['basemap-menu'] }));
    d.body.append(menu); flush();
    assert.ok(B.contains('zm-sf-menu') && B.contains('zm-sf-bmenu'));
    menu.remove(); flush();
    assert.ok(!B.contains('zm-sf-menu') && !B.contains('zm-sf-bmenu'));
    const plain = mk('div', { cls: ['menu-pop'] }, new El('button', { cls: ['menu-item'] }));
    d.body.append(plain); flush();
    assert.ok(B.contains('zm-sf-menu') && !B.contains('zm-sf-bmenu'));
    plain.remove(); flush();
    // yer yongasi: govde ve #map-wrap
    const chip = new El('div', { cls: ['zm-floatbar', 'zm-place-chip'] });
    d.ids['map-wrap'].append(chip); flush();
    assert.ok(B.contains('zm-sf-chip') && W.contains('zm-sf-chip'));
    chip.remove(); flush();
    assert.ok(!B.contains('zm-sf-chip') && !W.contains('zm-sf-chip'));
    // oyun tarihi: once gizli eklenir, sonra gorunur olur
    const gd = new El('div', { cls: ['zm-gamedate'], hidden: true });
    d.ids['map-wrap'].append(gd); flush();
    assert.ok(!W.contains('zm-sf-gamedate'));
    gd.hidden = false; flush();
    assert.ok(W.contains('zm-sf-gamedate'));
    gd.hidden = true; flush();
    assert.ok(!W.contains('zm-sf-gamedate'));
    // tam arac cubugu
    d.ids.toolbar.classList.toggle('tb-full', true); flush();
    assert.ok(W.contains('zm-sf-tbfull'));
    d.ids.toolbar.classList.toggle('tb-full', false); flush();
    assert.ok(!W.contains('zm-sf-tbfull'));
    // savas efekti: tuval #map'in dogrudan cocugu, bant #map-wrap'in
    const canvas = new El('canvas', { cls: ['fx-canvas'] });
    d.ids.map.append(canvas); flush();
    assert.ok(d.ids.map.classList.contains('zm-sf-fx'));
    const banner = new El('div', { cls: ['fx-banner'] });
    d.ids['map-wrap'].append(banner); flush();
    assert.ok(W.contains('zm-sf-fxbanner'));
    canvas.remove(); banner.remove(); flush();
    assert.ok(!d.ids.map.classList.contains('zm-sf-fx') && !W.contains('zm-sf-fxbanner'));
    // sunum QR'i
    const qr = new El('div', { id: 'present-qr', hidden: true });
    d.ids['map-wrap'].append(qr); flush();
    assert.ok(!W.contains('zm-sf-qr'));
    qr.hidden = false; flush();
    assert.ok(W.contains('zm-sf-qr'));
    qr.remove(); flush();
    assert.ok(!W.contains('zm-sf-qr'));
    // yazdirma: :root
    d.body.classList.add('zm-printing'); flush();
    assert.ok(d.documentElement.classList.contains('zm-sf-print'));
    d.body.classList.remove('zm-printing'); flush();
    assert.ok(!d.documentElement.classList.contains('zm-sf-print'));
  } finally { h.disconnect(); }
});

test('SPEC-v33 3.1: degismeyen sinif yeniden yazilmaz (gozlemci dongusu yok)', () => {
  const d = buildDoc();
  const h = SF.installShellFlags({ doc: d, MO: FakeMO });
  try {
    flush();
    RECORDS.length = 0;
    assert.equal(SF.syncShellFlags(d), 0);
    assert.equal(RECORDS.length, 0);
  } finally { h.disconnect(); }
});

test('SPEC-v33 3.2: govde gozlemcisi leaflet-dragging ile cagirmaz, altlik sinifinda cagirir', () => {
  const d = buildDoc();
  let n = 0;
  const obs = SF.watchBodyClasses(() => { n++; }, { target: d.body, MO: FakeMO });
  assert.ok(obs);
  d.body.classList.add('leaflet-dragging'); flush();
  d.body.classList.remove('leaflet-dragging'); flush();
  d.body.classList.add('zm-sf-app'); flush();
  d.body.classList.add('modal-open'); flush();
  assert.equal(n, 0);
  d.body.classList.add('basemap-light'); flush();
  assert.equal(n, 1);
  d.body.classList.add('leaflet-dragging'); flush();
  assert.equal(n, 1);
  d.body.classList.remove('basemap-light'); flush();
  assert.equal(n, 2);
  obs.disconnect();
});

test('SPEC-v33 3.2: countries-labels refreshBaseStyle yalniz watchBaseStyle (watchBodyClasses) ve nomos:theme ile', () => {
  const src = fs.readFileSync(new URL('public/js/countries-labels.js', ROOT), 'utf8');
  assert.doesNotMatch(src, /new MutationObserver\(\(\) => refreshBaseStyle\(\)\)/);
  assert.match(src, /watchBaseStyle\(\);/);
  const core = fs.readFileSync(new URL('public/js/countries-core.js', ROOT), 'utf8');
  assert.match(core, /export function watchBaseStyle\(\) \{\r?\n  return watchBodyClasses\(\(\) => refreshBaseStyle\(\)\);/);
  assert.match(src, /addEventListener\('nomos:theme', \(\) => requestAnimationFrame\(refreshBaseStyle\)\)/);
});
