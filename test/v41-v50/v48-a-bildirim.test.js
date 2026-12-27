// Nomos: kurgusal Model BM kriz haritasi (zararsiz masa oyunu). SPEC-v48 A1: pencere acikken bildirim basligi, alt dugmeleri ve icerideki
// eylem satirini ortmez. Gercek tarayicida olcum: tools/duman s59 (dokuz genislik, yedi pencere).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { toastSpot, installToastPlace, GAP } from '../../public/js/toast-place.js';

const R = (left, top, right, bottom) => ({ left, top, right, bottom, width: right - left, height: bottom - top });
const phone = { top: 0, bottom: 812, width: 375 };
const full = { box: R(0, 0, 375, 812), head: R(0, 0, 375, 60), foot: R(0, 740, 375, 812) };

test('tam ekran pencerede bildirim basligin hemen altina iner; sekme, eylem satiri ve odaktaki kutu atlanir', () => {
  assert.deepEqual(toastSpot({ need: 120, view: phone, ...full }), { top: 68, left: 8, right: 8, max: 0 });
  assert.equal(toastSpot({ need: 120, view: phone, ...full, keep: [R(0, 60, 375, 110)] }).top, 118, 'sekmelerin altinda');
  // sekmelerle eylem satiri arasina sigmiyorsa satirin altina
  assert.equal(toastSpot({ need: 120, view: phone, ...full, keep: [R(200, 180, 360, 224), R(0, 60, 375, 110)] }).top, 232);
});

test('kucuk pencerede bildirim pencerenin ustundeki, yer yoksa altindaki boslukta durur', () => {
  const box = { box: R(16, 300, 359, 480), head: R(16, 300, 359, 350), foot: R(16, 420, 359, 480) };
  assert.deepEqual(toastSpot({ need: 120, view: phone, ...box }), { top: GAP, left: 16, right: 16, max: 0 });
  const high = { box: R(16, 60, 359, 240), head: R(16, 60, 359, 110), foot: R(16, 180, 359, 240) };
  assert.equal(toastSpot({ need: 120, view: phone, ...high }).top, 248);
});

test('telefonda klavye acikken bildirim klavyenin ustunde kalir; kaymis gorunumde de basligin altinda', () => {
  const view = { top: 0, bottom: 440, width: 375 };
  const s = toastSpot({ need: 120, view, ...full, keep: [R(12, 100, 363, 144)] });
  assert.ok(s.top >= 152 && s.top + 120 <= 440, JSON.stringify(s));
  // iOS: sayfa 200 px kaymis, baslik gorunmuyor
  assert.equal(toastSpot({ need: 120, view: { top: 200, bottom: 640, width: 375 }, ...full }).top, 208);
});

test('hicbir aralik yetmezse en genisinde kendi icinde kayar, basliga ve dugmelere binmez', () => {
  const view = { top: 0, bottom: 320, width: 568 };
  const s = toastSpot({ need: 200, view, box: R(44, 16, 524, 304), head: R(44, 16, 524, 70), foot: R(44, 240, 524, 304) });
  assert.deepEqual(s, { top: 78, left: 52, right: 52, max: 154 });
});

// ---------------------------------------------------------------- kurulum: gercek yerlesimin kucuk taklidi

function page({ css, boxRects, keep = [], need = 100, view = { width: 375, height: 812 } }) {
  const raf = [];
  const obs = [];
  class RO { constructor(fn) { this.fn = fn; } observe() {} disconnect() {} }
  class MO { constructor(fn) { this.fn = fn; } observe(node, opts) { obs.push({ fn: this.fn, node, opts }); } disconnect() { for (let i = obs.length; i--;) if (obs[i].fn === this.fn) obs.splice(i, 1); } }
  const node = (cls, rect) => ({ classList: { contains: (c) => c === cls }, getBoundingClientRect: () => (typeof rect === 'function' ? rect() : rect), closest: () => null });
  const kids = [node('modal-head', () => boxRects.head), node('modal-body', null), node('modal-foot', () => boxRects.foot)];
  const box = { children: kids, contains: () => false, getBoundingClientRect: () => boxRects.box, querySelectorAll: () => keep.map((r) => node('', r)) };
  const backdrop = { querySelector: () => box };
  const modals = { lastElementChild: backdrop, addEventListener() {} };
  const root = {
    style: {}, childElementCount: 1, offsetHeight: need,
    getBoundingClientRect() { const top = this.style.top ? parseFloat(this.style.top) : css; return R(16, top, view.width - 16, top + this.offsetHeight); },
  };
  const doc = { getElementById: (id) => (id === 'toast-root' ? root : modals), documentElement: { clientWidth: view.width }, activeElement: null };
  const win = { ResizeObserver: RO, MutationObserver: MO, innerHeight: view.height, requestAnimationFrame: (fn) => raf.push(fn), addEventListener() {} };
  const api = installToastPlace({ doc, win });
  const inBox = () => obs.filter((x) => x.node === box && x.opts.subtree && x.opts.childList).forEach((x) => x.fn()); // pencerenin icerigi degisti
  return { root, modals, api, backdrop, inBox, width: (w) => { doc.documentElement.clientWidth = w; }, flush: () => { while (raf.length) raf.shift()(); } };
}

test('kurulum: basliga binen bildirim tasinir, gecerli yer korunur, pencere kapaninca CSS yerine doner', () => {
  const p = page({ css: 8, boxRects: full });
  p.flush();
  assert.equal(p.root.style.top, '68px');
  p.root.offsetHeight = 60; // bildirimlerden biri kapandi: kalan yerinden oynamaz
  p.api.schedule(); p.flush();
  assert.equal(p.root.style.top, '68px');
  p.modals.lastElementChild = null;
  p.api.schedule(); p.flush();
  assert.equal(p.root.style.top, '');
});

test('kurulum: CSS yeri bossa (kucuk pencere, 1264 px ve ustu) hicbir sey yazilmaz', () => {
  const p = page({ css: 8, boxRects: { box: R(16, 300, 359, 480), head: R(16, 300, 359, 350), foot: R(16, 420, 359, 480) } });
  p.flush();
  assert.equal(p.root.style.top || '', '');
});

test('kurulum: pencerenin boyu degismeden icerik degisince dugme bildirimin altinda kalmaz', () => {
  const keep = [];
  const p = page({ css: 8, boxRects: full, keep });
  p.flush();
  assert.equal(p.root.style.top, '68px');
  keep.push(R(200, 100, 360, 144)); // sekme degisti: ana dugme bildirimin yerine geldi
  p.inBox(); p.flush();
  assert.equal(p.root.style.top, '152px');
});

test('kurulum: ekran genisleyince bildirim CSS yerine doner, dar ekrandaki yerinde kalmaz', () => {
  const view = { width: 375, height: 812 };
  const boxRects = { ...full };
  const p = page({ css: 8, boxRects, view });
  p.flush();
  assert.equal(p.root.style.top, '68px');
  Object.assign(view, { width: 1440 });
  Object.assign(boxRects, { box: R(316, 200, 1216, 780), head: R(316, 200, 1216, 260), foot: R(316, 720, 1216, 780) }); // iki yer de bos: CSS'inki secilir
  p.width(1440);
  p.api.schedule(); p.flush();
  assert.equal(p.root.style.top, '');
});

test('uygulama acilista kurar', () => {
  const src = fs.readFileSync(new URL('../../public/js/main-app.js', import.meta.url), 'utf8');
  assert.match(src, /\n {2}installToastPlace\(\);/);
});
