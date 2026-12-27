// SPEC-v14 bolum 3.3, sunum ekrani olcegi (C kolu). Kurgusal Model BM kriz haritasi oyunu; zararsiz arayuz kodu.
// Olcek yalniz CSS ile (#map-wrap[data-present-scale], --zm-ps); ikon boyutu ve capasi degismez. Rozetlerin kokeni
// capaya gore satir ici yazilir (markerBadgesHtml + badgeOrigin), isaret basligi kaydirmasi --zm-ty ile carpilir.
// Tarayicidaki olcumler raporda (docs/denetim/paket1-2026-11-15/uygulama-c.md).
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
globalThis.document = {
  documentElement: { lang: 'tr', setAttribute() {}, dataset: {} },
  body: { classList: { contains: () => false } },
  createElement: () => ({ style: {}, setAttribute() {}, append() {}, classList: { add() {} } }),
  addEventListener() {}, removeEventListener() {}, getElementById: () => null, querySelector: () => null,
};

const render = await import('../../public/js/render.js');
const present = await import('../../public/js/present.js');

// ---------------------------------------------------------------- rozet kokeni

test('badgeOrigin: tahkimat rozeti (sag alt, right:-8 bottom:-4, 16x16) kokeni capaya gore; daire ve igne', () => {
  // 36x36 daire, capa merkezde: rozet kutusu left=28 top=24; capa (18,18) rozete gore (-10,-6)
  assert.equal(render.badgeOrigin({ w: 36, h: 36, ax: 18, ay: 18 }, 'fort'), '-10px -6px');
  // igne: capa alt ortada (18,36): (-10, 12)
  assert.equal(render.badgeOrigin({ w: 36, h: 36, ax: 18, ay: 36 }, 'fort'), '-10px 12px');
  // sarsilma rozeti sol alt (left:-8): rozet kutusu left=-8 top=24; capa (18,18) -> (26,-6)
  assert.equal(render.badgeOrigin({ w: 36, h: 36, ax: 18, ay: 18 }, 'shaken'), '26px -6px');
  // gecersiz boyut ya da tur: bos (satir ici koken yazilmaz)
  assert.equal(render.badgeOrigin({ w: 36, h: 36, ax: 18 }, 'fort'), '');
  assert.equal(render.badgeOrigin({ w: 36, h: 36, ax: 18, ay: 18 }, 'baska'), '');
  assert.equal(render.badgeOrigin(null, 'fort'), '');
});

test('badgeOrigin: koken capada oldugu icin 2x olcekte rozet merkezi ikonun kosesine gore orantili kalir (0,-4 -> 0,-8)', () => {
  const dims = { w: 36, h: 36, ax: 18, ay: 18 };
  const [ox, oy] = render.badgeOrigin(dims, 'fort').split(' ').map((s) => parseFloat(s));
  const left = dims.w - 8; const top = dims.h - 12; // rozet kutusu
  const center = { x: left + 8, y: top + 8 }; // 1x: (36, 32) = kosenin (36,36) 0,-4 yaninda
  const origin = { x: left + ox, y: top + oy };
  assert.deepEqual(origin, { x: dims.ax, y: dims.ay }, 'koken capa noktasi');
  const s = 2;
  const scaled = { x: origin.x + (center.x - origin.x) * s, y: origin.y + (center.y - origin.y) * s };
  const corner = { x: dims.ax + (dims.w - dims.ax) * s, y: dims.ay + (dims.h - dims.ay) * s };
  assert.deepEqual({ x: scaled.x - corner.x, y: scaled.y - corner.y }, { x: 0, y: -8 });
});

test('markerBadgesHtml: boyut verilmezse bugunku cikti birebir; verilirse rozetlere satir ici transform-origin', () => {
  const item = { type: 'marker', fort: 'trench', shaken: true };
  const plain = render.markerBadgesHtml(item);
  assert.doesNotMatch(plain, /transform-origin/);
  assert.match(plain, /^<span class="zm-fort-badge zm-fort-trench"><svg/);
  assert.match(plain, /<span class="zm-shaken-badge" role="img" aria-label="[^"]+"><svg/);
  const sized = render.markerBadgesHtml(item, { w: 36, h: 36, ax: 18, ay: 36 });
  assert.match(sized, /<span class="zm-fort-badge zm-fort-trench" style="transform-origin:-10px 12px"><svg/);
  assert.match(sized, /<span class="zm-shaken-badge" style="transform-origin:26px 12px" role="img"/);
  // secretHidden hala sarsilmayi kapatir
  assert.doesNotMatch(render.markerBadgesHtml(item, { secretHidden: true, w: 36, h: 36, ax: 18, ay: 18 }), /zm-shaken-badge/);
  // eksik boyut: koken yazilmaz
  assert.equal(render.markerBadgesHtml(item, { w: 36 }), plain);
});

test('render.js markerIcon ikon boyutunu ve capasini Leaflet seceneklerinden okuyup markerBadgesHtml\'e verir', () => {
  const src = read('public/js/render.js');
  const fn = src.slice(src.indexOf('function markerIcon('), src.indexOf('function tagIcon('));
  assert.match(fn, /icon\.options\.iconSize/);
  assert.match(fn, /icon\.options\.iconAnchor/);
  assert.match(fn, /markerBadgesHtml\(item, \{ secretHidden: secretHiddenNow\(\), w, h, ax, ay \}\)/);
});

// ---------------------------------------------------------------- isaret basligi --zm-ty

test('tagIconHtml: ortali etikette cikti bugunku gibi; kaydirmali etikette --zm-ty ayni piksel degeriyle yazilir', () => {
  assert.equal(render.tagIconHtml('A<b>', null), '<span style="transform:translate(-50%, -50%)">A&lt;b&gt;</span>');
  assert.equal(render.tagIconHtml('Kuzey', 20), '<span style="transform:translate(-50%, 20px);--zm-ty:20px">Kuzey</span>');
  assert.equal(render.tagIconHtml('5 km', -8), '<span style="transform:translate(-50%, -8px);--zm-ty:-8px">5 km</span>');
  const src = read('public/js/render.js');
  const fn = src.slice(src.indexOf('function tagIcon('), src.indexOf('function staticMarker('));
  assert.match(fn, /html: tagIconHtml\(text, offsetY\)/);
});

// ---------------------------------------------------------------- cakisma cozumu

test('render.js cakisma cozumu olay listesinde presentScale var', () => {
  const src = read('public/js/render.js');
  assert.match(src, /for \(const ev of \['selection', 'layerToggle', 'viewAs', 'countriesLoaded', 'presentScale'\]\) store\.on\(ev, queueCollisions\);/);
});

// ---------------------------------------------------------------- tercih

test('readPresentScale: gecerli degerler, bozuk deger ve hata firlatan depolama 1 sayilir', () => {
  const st = memoryStorage();
  assert.equal(present.readPresentScale(st), '1');
  for (const v of ['1', '1.5', '2']) { st.setItem('nomos.presentScale', v); assert.equal(present.readPresentScale(st), v); }
  for (const v of ['3', '1,5', '', 'null', '2 ']) { st.setItem('nomos.presentScale', v); assert.equal(present.readPresentScale(st), '1', v); }
  const boom = { getItem() { throw new Error('SecurityError'); }, setItem() { throw new Error('SecurityError'); } };
  assert.equal(present.readPresentScale(boom), '1');
  assert.equal(present.readPresentScale(null), '1');
  assert.equal(present.writePresentScale(boom, '2'), false);
  assert.equal(present.writePresentScale(st, '2'), true);
  assert.equal(st.getItem('nomos.presentScale'), '2');
  assert.equal(present.writePresentScale(st, '7'), false, 'gecersiz deger yazilmaz');
  assert.equal(st.getItem('nomos.presentScale'), '2');
});

// ---------------------------------------------------------------- present.css sozlesmesi

test('present.css: olcek kurallarinin hepsi body.presenting:not(.zm-printing) altinda; --zm-ps uc degeri', () => {
  const css = read('public/css/present.css');
  assert.match(css, /body\.presenting:not\(\.zm-printing\) #map-wrap \{ --zm-ps: 1; \}/);
  assert.match(css, /body\.presenting:not\(\.zm-printing\) #map-wrap\[data-present-scale="1\.5"\] \{ --zm-ps: 1\.5; \}/);
  assert.match(css, /body\.presenting:not\(\.zm-printing\) #map-wrap\[data-present-scale="2"\] \{ --zm-ps: 2; \}/);
  // --zm-ps kullanan her kural (degisken tanimi disinda) ayni onekle baslar
  const rules = css.replace(/\/\*[\s\S]*?\*\//g, '').split('}').map((r) => r.trim()).filter((r) => /var\(--zm-ps\)/.test(r));
  assert.ok(rules.length >= 6, `olcek kurali sayisi ${rules.length}`);
  for (const r of rules) {
    const sel = r.slice(0, r.indexOf('{'));
    // yalniz ust duzey virguller (":is(a, b)" icindekiler degil)
    const parts = [];
    let depth = 0; let cur = '';
    for (const ch of sel) {
      if (ch === '(') depth++;
      if (ch === ')') depth--;
      if (ch === ',' && depth === 0) { parts.push(cur); cur = ''; } else cur += ch;
    }
    parts.push(cur);
    for (const part of parts) assert.match(part.trim(), /^body\.presenting:not\(\.zm-printing\) /, part);
  }
});

test('present.css: ikon ve rozet scale: ozelligi, koken capada; metin etiketi translate+scale; baslik --zm-ty ile itilir', () => {
  const css = read('public/css/present.css').replace(/\s+/g, ' ');
  const P = 'body.presenting:not(.zm-printing)';
  const has = (s) => assert.ok(css.includes(s), s);
  has(`${P} .leaflet-marker-icon.zm-icon > .zm-ic { scale: var(--zm-ps); transform-origin: 50% 50%; }`);
  has(`${P} .leaflet-marker-icon.zm-icon > .zm-ic.zm-shape-pin { transform-origin: 50% 100%; }`);
  has(`${P} .leaflet-marker-icon.zm-icon > :is(.zm-fort-badge, .zm-shaken-badge) { scale: var(--zm-ps); }`);
  has(`${P} .zm-label-icon .zm-text { transform: translate(-50%, -50%) scale(var(--zm-ps)); }`);
  has(`${P} .zm-tag-icon > span { translate: 0 calc((var(--zm-ps) - 1) * var(--zm-ty, 0px)); }`);
  has(`${P} .leaflet-container .zm-cl > :is(.zm-cl-text, .zm-cl-old) { font-size: calc(var(--zm-cl-size, 11px) * var(--zm-ps)); }`);
  // yer adlari: yazi, satir yuksekligi ve ust bosluk birlikte (nokta ile yazi hizasi)
  has(`${P} .zm-place { font-size: calc(11px * var(--zm-ps)); line-height: calc(16px * var(--zm-ps)); margin-top: calc(-8px * var(--zm-ps)); }`);
  has(`${P} .zm-place.big { font-size: calc(12px * var(--zm-ps)); }`);
  // ikon icin transform kullanilmaz ("Haritada goster" titresimiyle carpismasin)
  assert.doesNotMatch(css, /\.zm-ic \{ transform: scale/);
  // ipucu sunumda gizli
  has('body.presenting .leaflet-tooltip.zm-tip { display: none !important; }');
});

test('present.css: kagitta sunum ogeleri yok; tarih cipi sunumda gizli; hareket azaltma', () => {
  const css = read('public/css/present.css').replace(/\s+/g, ' ');
  assert.match(css, /@media print \{ #present-head, #present-qr, \.present-card, \.present-strip(, [^{]+)? \{ display: none !important; \} \}/);
  assert.match(css, /body\.presenting:not\(\.zm-printing\) #map-wrap > :is\(\.zm-gamedate, \.zm-gd-pop\) \{ display: none !important; \}/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{[^@]*\.present-card[^@]*animation: none/);
  // sabit renk yalniz QR zemininde (tarayicinin okuyabilmesi icin her temada acik zemin, koyu modul)
  const colors = css.match(/#[0-9a-fA-F]{3,8}\b(?![\w-])/g) || [];
  const allowed = new Set(['#fff', '#ffffff', '#000', '#000000', '#111']);
  for (const c of colors) assert.ok(allowed.has(c.toLowerCase()), `sabit renk ${c}`);
});
