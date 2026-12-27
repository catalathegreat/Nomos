// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v33 3.8 ilk iki madde:
// harita suruklenirken oge ipuclari acilmaz; olcek denetimi ve durum cubugu koordinati yalniz deger degisince ve rAF
// ile kisilarak yazilir. Leaflet yerine kucuk sahte siniflar (public/js/map-calm.js yalniz L.Control.Scale.extend,
// L.Layer.prototype.openTooltip ve harita olaylarini kullanir).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const ROOT = new URL('../../', import.meta.url);
const frames = [];
globalThis.requestAnimationFrame = (fn) => { frames.push(fn); return frames.length; };
const runFrames = () => { while (frames.length) frames.shift()(0); };

const MC = await import('../../public/js/map-calm.js');

function fakeLeaflet() {
  const calls = { update: 0, openOn: 0 };
  class Scale {
    constructor(options) { this.options = { maxWidth: 100, ...options }; }
    static extend(props) {
      const Parent = this;
      class Sub extends Parent {}
      Object.assign(Sub.prototype, props);
      Sub.extend = Parent.extend;
      return Sub;
    }
    onAdd(map) { this._map = map; map.on('move', this._update, this); this._update(); return {}; }
    _update() { calls.update++; this._updateScale(this._scaleEl, '50 km', 0.5); }
    _updateScale(scale, text, ratio) { scale.style.width = `${Math.round(this.options.maxWidth * ratio)}px`; scale.innerHTML = text; }
  }
  // Leaflet 1.9.4 akisi: openOn _container'i kurar; openTooltip openOn'dan sonra kosulsuz _container.id okur
  class DivOverlay { openOn() { calls.openOn++; this._container ||= { id: 'tip' }; return this; } }
  class Tooltip extends DivOverlay { constructor(o = {}) { super(); this.options = o; } _prepareOpen() { return true; } }
  class Layer {
    openTooltip() {
      if (this._tooltip) {
        this._tooltip._source = this;
        if (this._tooltip._prepareOpen()) {
          this._tooltip.openOn(this._map);
          this._aria = this._tooltip._container.id; // hic acilmamis ipucunda _container yoksa TypeError
        }
      }
      return this;
    }
  }
  return { L: { Control: { Scale }, Tooltip, DivOverlay, Layer }, calls };
}

function fakeMap() {
  const ev = {};
  let moving = false;
  return {
    dragging: { moving: () => moving },
    setMoving(v) { moving = v; },
    on(type, fn, ctx) { for (const t of type.split(' ')) (ev[t] ||= []).push(ctx ? fn.bind(ctx) : fn); return this; },
    fire(type, e = {}) { for (const fn of ev[type] || []) fn({ type, ...e }); },
    closed: [],
    closeTooltip(t) { this.closed.push(t); this.fire('tooltipclose', { tooltip: t }); },
  };
}

function countingEl() {
  const el = { n: { width: 0, html: 0 }, style: {} };
  let w = ''; let h = '';
  Object.defineProperty(el.style, 'width', { get: () => w, set: (v) => { w = v; el.n.width++; } });
  Object.defineProperty(el, 'innerHTML', { get: () => h, set: (v) => { h = v; el.n.html++; } });
  return el;
}

test('SPEC-v33 3.8: olcek denetimi rAF ile kisilir, degismeyen deger yazilmaz', () => {
  const { L, calls } = fakeLeaflet();
  const Calm = MC.calmScaleClass(L);
  const map = fakeMap();
  const c = new Calm({ maxWidth: 140 });
  c._scaleEl = countingEl();
  c.onAdd(map);
  // ilk cizim esza manli (kare beklemez), sonra her harekette en cok bir kez ve karede
  assert.equal(calls.update, 1);
  for (let i = 0; i < 10; i++) map.fire('move');
  assert.equal(calls.update, 1);
  assert.equal(frames.length, 1);
  runFrames();
  assert.equal(calls.update, 2);
  // ayni metin ve genislik ikinci kez yazilmaz
  assert.equal(c._scaleEl.n.html, 1);
  assert.equal(c._scaleEl.n.width, 1);
  map.fire('move'); runFrames();
  assert.equal(c._scaleEl.n.html, 1);
});

test('SPEC-v33 3.8: harita surukleniyorken ipucu acilmaz, suruklemede acik ipucu kapanir', () => {
  const { L, calls } = fakeLeaflet();
  const map = fakeMap();
  MC.installDragTipGuard(map, L);
  MC.installDragTipGuard(map, L); // ikinci kurulum ikinci sarmal eklemez
  const layer = (o) => { const l = new L.Layer(); l._map = map; l._tooltip = new L.Tooltip(o); return l; };
  const first = layer();
  first.openTooltip();
  assert.equal(calls.openOn, 1);
  map.fire('tooltipopen', { tooltip: first._tooltip });
  map.setMoving(true);
  map.fire('dragstart');
  assert.deepEqual(map.closed, [first._tooltip]);
  // dogrula-kod-a K1: hic acilmamis ipucu suruklemede acilmaya calisinca hata yok, acilmaz
  const other = layer();
  assert.doesNotThrow(() => other.openTooltip());
  assert.doesNotThrow(() => other.openTooltip());
  assert.equal(calls.openOn, 1);
  assert.equal(other._tooltip._container, undefined);
  // kalici ipucu (uygulamada yok) etkilenmez
  layer({ permanent: true }).openTooltip();
  assert.equal(calls.openOn, 2);
  map.setMoving(false);
  other.openTooltip();
  assert.equal(calls.openOn, 3);
  assert.equal(other._aria, 'tip');
});

test('SPEC-v33 3.8: rafThrottle son degeri karede bir kez verir', () => {
  const got = [];
  const f = MC.rafThrottle((v) => got.push(v));
  f(1); f(2); f(3);
  assert.deepEqual(got, []);
  runFrames();
  assert.deepEqual(got, [3]);
  f(4); runFrames();
  assert.deepEqual(got, [3, 4]);
});

test('SPEC-v33 3.8: map.js olcek ve koordinati map-calm ile baglar', () => {
  const src = fs.readFileSync(new URL('public/js/map.js', ROOT), 'utf8');
  assert.match(src, /from '\.\/map-calm\.js'/);
  assert.doesNotMatch(src, /L\.control\.scale\(/);
  assert.match(src, /calmScaleClass\(L\)/);
  assert.doesNotMatch(src, /map\.on\('mousemove', \(e\) => setStatusCoords\(e\.latlng, map\.getZoom\(\)\)\)/);
  const app = fs.readFileSync(new URL('public/js/main-app.js', ROOT), 'utf8');
  assert.match(app, /installDragTipGuard\(map\)/);
});
