// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v32: karargah bayragi duzgun gorunur.
// Bayrak (direk + flama) hicbir seviye rozetiyle, hicbir rozet yerinde ve durum isaretleriyle anlamini kaybedecek kadar
// ortusmez (cizili alaninin en az %90'i acik); en kucuk boyutta da okunur; karargahsiz ikonun HTML'i v31 ile bayt bayt ayni.
// Gercek tarayici olcusu (chromium, firefox, webkit): tmp-v32/uygula/olc/izgara.js, rapor tmp-v32/uygula.md.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ROOT, I, L, S, groups } from '../yardimcilar/v32-ortak.js';

const R = await import('../../public/js/render.js');
const src = (p) => fs.readFileSync(new URL(p, ROOT), 'utf8');

// v31 (master 137dce8) ciktisinin ozetleri: dil + ikon anahtari basina, butun sekil x boyut x seviye x durum x renk ornekleri
const PINNED = {
  "tr zm:carrier": "b8f9eab8cc87afcdf8c0784b",
  "tr zm:infantry": "01fa0d9b7d4efbbd6599e0fd",
  "tr zm:hq": "b468ace8f0bf2f08a5e4e0bc",
  "tr mm:1899": "23fc0220eeb2cec7eaca541b",
  "tr mm:1739": "2add83409e7636aa72ef8b06",
  "tr mm:1498": "3e7293d36992c5846c3a1992",
  "tr mm:1500": "c410c766e5cd3bbb38227a84",
  "tr mm:1502": "a495b35b6058b4d4fba4231c",
  "tr mmo:1": "9867e3ee723ebc6deea1a142",
  "en zm:carrier": "ba6fa708fa9a7b4450a85b2c",
  "en zm:infantry": "5450327375f03e53b3055275",
  "en zm:hq": "8129feec157ddc5217c8a737",
  "en mm:1899": "c19225e85fc64b9a690c92d6",
  "en mm:1739": "df1a69e5393c12473b8f577a",
  "en mm:1498": "c8b8689c51114827bc2837e5",
  "en mm:1500": "d9fb2c78ec0939888343893d",
  "en mm:1502": "feaa08ad51ca07cf8074fa43",
  "en mmo:1": "2d7ec9d3f712bfc750736ad1",
};
// uc ornek tam haliyle (EN, durum: hasarli)
const FULL = [
  {"html": "<span class=\"zm-ic zm-shape-circle zm-kind-zm st-damaged\" style=\"width:36px;height:36px;--zm-ech-fs:11px\"><svg class=\"zm-ic-bg\" xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 24 24\" width=\"36\" height=\"36\" overflow=\"visible\" aria-hidden=\"true\"><path d=\"M12 1.4a10.6 10.6 0 1 1 0 21.2a10.6 10.6 0 1 1 0-21.2z\" fill=\"#2563eb\"/><path d=\"M12 1.4a10.6 10.6 0 1 1 0 21.2a10.6 10.6 0 1 1 0-21.2z\" fill=\"none\" stroke=\"#143681\" stroke-width=\"1.5\" stroke-linejoin=\"round\" vector-effect=\"non-scaling-stroke\"/></svg><span class=\"zm-ic-g\" style=\"left:7.5px;top:7.5px;width:21px;height:21px;--zm-cut:#2563eb\"><svg class=\"zm-zg\" viewBox=\"0 0 24 24\" fill=\"#ffffff\" stroke=\"#ffffff\" stroke-width=\"0\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M2.4 14.6h19.4l-2.4 4.2H4.8z\"/><rect x=\"1\" y=\"12.8\" width=\"22\" height=\"1.8\" rx=\"0.4\"/><path d=\"M15.2 12.8V8.6h3.2v4.2z\"/><path d=\"M16.8 8.6V5.4M15.4 6.6h2.8\" fill=\"none\" stroke-width=\"1.2\"/><path class=\"zcs\" d=\"M4 13.7h2.4M7.8 13.7h2.4\" fill=\"none\" stroke-width=\"0.7\"/></svg></span><span class=\"zm-ic-ech\">Army</span><span class=\"zm-ic-badge zm-ic-dmg\" title=\"Damaged\"></span></span>", "w": 36, "h": 36, "ax": 18, "ay": 18},
  {"html": "<span class=\"zm-ic zm-shape-pin zm-kind-zm st-damaged\" style=\"width:16px;height:20px;--zm-ech-fs:8px\"><svg class=\"zm-ic-bg\" xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 24 30\" width=\"16\" height=\"20\" overflow=\"visible\" aria-hidden=\"true\"><path d=\"M12 29.2S2.2 18.6 2.2 11.2a9.8 9.8 0 0 1 19.6 0c0 7.4-9.8 18-9.8 18z\" fill=\"#dc2626\"/><path d=\"M18.93 4.27A9.8 9.8 0 0 1 5.07 18.13Z\" fill=\"#facc15\"/><path d=\"M12 29.2S2.2 18.6 2.2 11.2a9.8 9.8 0 0 1 19.6 0c0 7.4-9.8 18-9.8 18z\" fill=\"none\" stroke=\"#791515\" stroke-width=\"1.5\" stroke-linejoin=\"round\" vector-effect=\"non-scaling-stroke\"/></svg><span class=\"zm-ic-g\" style=\"left:4px;top:3.47px;width:8px;height:8px;--zm-cut:#dc2626\"><svg class=\"zm-zg\" viewBox=\"0 0 24 24\" fill=\"#ffffff\" stroke=\"#ffffff\" stroke-width=\"0\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M2.4 14.6h19.4l-2.4 4.2H4.8z\"/><rect x=\"1\" y=\"12.8\" width=\"22\" height=\"1.8\" rx=\"0.4\"/><path d=\"M15.2 12.8V8.6h3.2v4.2z\"/><path d=\"M16.8 8.6V5.4M15.4 6.6h2.8\" fill=\"none\" stroke-width=\"1.2\"/><path class=\"zcs\" d=\"M4 13.7h2.4M7.8 13.7h2.4\" fill=\"none\" stroke-width=\"0.7\"/></svg></span><span class=\"zm-ic-ech\">Corps</span><span class=\"zm-ic-badge zm-ic-dmg\" title=\"Damaged\"></span></span>", "w": 16, "h": 20, "ax": 8, "ay": 20},
  {"html": "<span class=\"zm-ic zm-shape-point zm-kind-mm st-damaged\" style=\"width:48px;height:48px;--zm-ech-fs:13px\"><svg class=\"zm-ic-bg\" xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 24 24\" width=\"48\" height=\"48\" overflow=\"visible\" aria-hidden=\"true\"><path d=\"M12 4a8 8 0 1 1 0 16a8 8 0 1 1 0-16z\" fill=\"#16a34a\"/><path d=\"M12 4a8 8 0 1 1 0 16a8 8 0 1 1 0-16z\" fill=\"none\" stroke=\"#0c5a29\" stroke-width=\"1.5\" stroke-linejoin=\"round\" vector-effect=\"non-scaling-stroke\"/></svg><span class=\"zm-ic-ech\">Bn</span><span class=\"zm-ic-badge zm-ic-dmg\" title=\"Damaged\"></span></span>", "w": 48, "h": 48, "ax": 24, "ay": 24},
];
const FULL_SPECS = [
  { key: 'zm:carrier', shape: 'circle', size: 36, color: '#2563eb', echelon: 'army' },
  { key: 'zm:carrier', shape: 'pin', size: 16, color: '#dc2626', color2: '#facc15', pattern: 'split', echelon: 'corps' },
  { key: 'mm:1739', size: 96, color: '#16a34a', echelon: 'battalion' },
];

// Bayrak geometrisi, ikon kutusuna gore px. Duzeltmesiz kodda (v31) hqFlagGeom yoktur: bayrak 24 birimlik kutuda sabit
// cizilirdi (HQ_FLAG: direk x 3.2, y 3.4 .. -5.2, kontur 2.6; flama 3.6..9.2 x -5.4..-1.8, kontur .8; ignede (1.2, 1.4) kayik)
// ve rozet saga yaslanirdi (badgeX yok). Kirmizi kosu bu eski geometriyi olcer.
function flagGeom(shapeKey, w, h) {
  if (typeof I.hqFlagGeom === 'function') return I.hqFlagGeom(shapeKey, w, h);
  const u = w / 24;
  const [ox, oy] = shapeKey === 'pin' ? [1.2, 1.4] : [0, 0];
  return {
    pole: { left: (1.9 + ox) * u, right: (4.5 + ox) * u, top: (-6.5 + oy) * u, bottom: (4.7 + oy) * u },
    pennant: { left: (3.2 + ox) * u, right: (9.6 + ox) * u, top: (-5.8 + oy) * u, bottom: (-1.4 + oy) * u },
    badgeX: null,
  };
}

// Kutularin birlesimi icindeki orneklerden kaci ortulu (0.1 px adim)
function covered(rects, occ) {
  const l = Math.min(...rects.map((q) => q.left)); const r = Math.max(...rects.map((q) => q.right));
  const t = Math.min(...rects.map((q) => q.top)); const b = Math.max(...rects.map((q) => q.bottom));
  const inn = (x, y, q) => x >= q.left && x < q.right && y >= q.top && y < q.bottom;
  let all = 0; let hid = 0;
  for (let y = t + 0.05; y < b; y += 0.1) {
    for (let x = l + 0.05; x < r; x += 0.1) {
      if (!rects.some((q) => inn(x, y, q))) continue;
      all++;
      if (occ.some((q) => inn(x, y, q))) hid++;
    }
  }
  return all ? hid / all : 0;
}

const SHAPES = [
  ['circle', { key: 'zm:carrier', shape: 'circle' }], ['square', { key: 'zm:carrier', shape: 'square' }],
  ['diamond', { key: 'zm:carrier', shape: 'diamond' }], ['pin', { key: 'zm:carrier', shape: 'pin' }],
  ['none', { key: 'zm:carrier', shape: 'none' }], ['square-small', { key: 'mm:1498' }], ['point', { key: 'mm:1739' }],
];
const SIZES = [16, 36, 96];
const shapeOf = (html) => /zm-shape-([a-z-]+)/.exec(html)[1];

// Rozet kutusu: kalin yazi, harf basina en fazla 0.7 em (genis tahmin), yatay 3 px dolgu + 1 px kenar, yukseklik fs + 4
function badgeBox(html) {
  const fs = Number(/--zm-ech-fs:(\d+)px/.exec(html)[1]);
  const m = /class="zm-ic-ech[^"]*">([^<]+)</.exec(html);
  if (!m) return null;
  return { bw: Math.ceil([...m[1]].length * 0.7 * fs) + 8, bh: fs + 4 };
}

function eachCell(fn) {
  for (const lang of ['tr', 'en']) {
    L.setLang(lang, { reload: false });
    for (const e of S.ECHELONS) for (const [sk, base] of SHAPES) for (const size of SIZES) {
      const out = I.renderIcon({ ...base, echelon: e.key, headquarters: true, color: '#2563eb', size });
      fn({ lang, ech: e.key, sk, size, out });
    }
  }
  L.setLang('tr', { reload: false });
}

test('v32 koruma: karargahsiz ikonun HTML\'i ve olcusu v31 ile bayt bayt ayni (sabitlenmis ozetler)', () => {
  assert.deepEqual(groups(), PINNED);
  L.setLang('en', { reload: false });
  FULL_SPECS.forEach((spec, i) => assert.deepEqual(I.renderIcon(spec, { status: 'damaged' }), FULL[i], JSON.stringify(spec)));
  L.setLang('tr', { reload: false });
});

test('v32 kirmizi: bayrak hicbir seviye rozetiyle hicbir rozet yerinde %10\'dan fazla ortusmez (TR + EN, 7 sekil, 16/36/96)', () => {
  const bad = [];
  let n = 0;
  eachCell(({ lang, ech, sk, size, out }) => {
    const bb = badgeBox(out.html);
    if (!bb) return;
    const g = flagGeom(shapeOf(out.html), out.w, out.h);
    const r = { left: 0, top: 0, right: out.w, bottom: out.h, width: out.w, height: out.h };
    for (const spot of R.badgeSpots(r, bb.bw, bb.bh, { hq: true, hqX: g.badgeX, s: 1 })) {
      n++;
      const c = covered([g.pole, g.pennant], [spot.rect]);
      if (c > 0.1) bad.push(`${lang} ${ech} ${sk} ${size} ${spot.pos} ${(c * 100).toFixed(0)}%`);
    }
  });
  assert.ok(n > 1000, `hucre ${n}`);
  assert.deepEqual(bad.slice(0, 12), [], `${bad.length} ortusme`);
});

test('v32 kirmizi: durum isaretleri (hasarli kosesi, ???) bayragi ortmez', () => {
  const bad = [];
  eachCell(({ lang, ech, sk, size, out }) => {
    if (ech !== 'army' && ech !== 'none') return;
    const g = flagGeom(shapeOf(out.html), out.w, out.h);
    const w = out.w;
    // icons-io.css: .zm-ic-dmg top -2, right -2, 11 x 11; .zm-ic-unv top -7, right -10, ~25 x 13 (karargahta bayragin sagindan)
    const dmgLeft = g.badgeX == null ? w + 2 - 11 : Math.max(g.badgeX, w - 9);
    const dmg = { left: dmgLeft, right: dmgLeft + 11, top: -2, bottom: 9 };
    const unvLeft = g.badgeX == null ? w + 10 - 25 : Math.max(g.badgeX, w - 14);
    const unv = { left: unvLeft, right: unvLeft + 25, top: -7, bottom: 6 };
    for (const [name, q] of [['dmg', dmg], ['unv', unv]]) {
      const c = covered([g.pole, g.pennant], [q]);
      if (c > 0.1) bad.push(`${lang} ${ech} ${sk} ${size} ${name} ${(c * 100).toFixed(0)}%`);
    }
  });
  assert.deepEqual(bad.slice(0, 12), [], `${bad.length} ortusme`);
  const css = src('public/css/icons-io.css');
  assert.match(css, /\.zm-ic-hq ~ \.zm-ic-unv \{[^}]*left: max\(var\(--zm-hq-x\), calc\(100% - 14px\)\);[^}]*right: auto;/);
  assert.match(css, /\.zm-ic-hq ~ \.zm-ic-dmg \{[^}]*left: max\(var\(--zm-hq-x\), calc\(100% - 9px\)\);[^}]*right: auto;/);
});

test('v32 kirmizi: okunur bayrak; en kucuk boyutta flama nokta gibi kaybolmaz, 36 px\'te v31\'in en az iki kati alan', () => {
  let minW = Infinity; let minH = Infinity;
  eachCell(({ sk, size, out }) => {
    const p = flagGeom(shapeOf(out.html), out.w, out.h).pennant;
    minW = Math.min(minW, p.right - p.left);
    minH = Math.min(minH, p.bottom - p.top);
    if (sk === 'circle' && size === 36) {
      const area = (p.right - p.left) * (p.bottom - p.top);
      assert.ok(area >= 2 * (6.4 * 1.5) * (4.4 * 1.5), `36 px flama alani ${area.toFixed(1)}`);
    }
  });
  assert.ok(minW >= 7 && minH >= 4.5, `en kucuk flama ${minW.toFixed(2)} x ${minH.toFixed(2)} px`);
});

test('v32 kirmizi: rozet yerleri; karargahta ust rozet bayragin sagindan baslar, bayragin kosesi (sol ust) aday degil', () => {
  const ic = { left: 100, top: 200, right: 136, bottom: 236, width: 36, height: 36 };
  const g = flagGeom('circle', 36, 36);
  assert.ok(g.badgeX != null, 'hqFlagGeom rozetin sol kenarini verir');
  const hq = R.badgeSpots(ic, 30, 14, { hq: true, hqX: g.badgeX });
  assert.deepEqual(hq.map((x) => x.pos), ['top', 'tr', 'br', 'bl']);
  assert.equal(hq[0].rect.left, 100 + g.badgeX);
  assert.equal(hq[0].rect.bottom, 202, 'ikona 2 px biner (translate(0, 2px))');
  assert.ok(hq[0].rect.left > 100 + g.pennant.right + 1, 'rozetle flama arasinda carpisma payindan genis aralik');
  // sunum olcegi
  assert.equal(R.badgeSpots(ic, 30, 14, { hq: true, hqX: g.badgeX, s: 2 })[0].rect.left, 100 + 2 * g.badgeX);
  // karargahsiz: degismedi
  assert.deepEqual(R.badgeSpots(ic, 30, 14).map((x) => x.pos), ['top', 'tr', 'tl', 'br', 'bl']);
  const css = src('public/css/icons-io.css');
  const rule = /\.zm-ic-ech\.hq \{[^}]*\}/.exec(css)[0];
  assert.match(rule, /left: var\(--zm-hq-x\)/);
  assert.match(rule, /right: auto/);
  assert.ok(css.indexOf('.zm-ic-ech[data-pos]') > css.indexOf('.zm-ic-ech.hq'), 'kose kurallari karargah kuralindan sonra');
  assert.match(css, /\.zm-ic-ech\.hq\[data-pos="tr"\] \{ left: max\(85%, var\(--zm-hq-x\)\); \}/);
  // cok kucuk ikon (nokta, 10 px): ust sag flamanin sagindan
  const p = I.renderIcon({ key: 'mm:1739', size: 16, echelon: 'army', headquarters: true });
  const gp = I.hqFlagGeom('point', p.w, p.h);
  const tr = R.badgeSpots({ left: 0, top: 0, right: p.w, bottom: p.h, width: p.w, height: p.h }, 30, 12, { hq: true, hqX: gp.badgeX }).find((x) => x.pos === 'tr');
  assert.equal(tr.rect.left, gp.badgeX);
});

test('v32 kirmizi: bayrak ayri katman (.zm-ic-hq), glif ve imha X\'inin ustunde; bagla noktasi ve kutu degismez', () => {
  L.setLang('en', { reload: false });
  for (const [sk, base] of SHAPES) {
    for (const size of SIZES) {
      for (const status of ['active', 'destroyed', 'unverified']) {
        const a = I.renderIcon({ ...base, echelon: 'army', size, color: '#2563eb' }, { status });
        const b = I.renderIcon({ ...base, echelon: 'army', size, color: '#2563eb', headquarters: true }, { status });
        assert.deepEqual([b.w, b.h, b.ax, b.ay], [a.w, a.h, a.ax, a.ay], `${sk} ${size}`);
        const i = b.html.indexOf('class="zm-ic-hq"');
        assert.ok(i > 0, `${sk} ${size}: bayrak katmani`);
        assert.ok(!/class="zm-ic-bg"[^]*?<\/svg>/.exec(b.html)[0].includes('M3.2 3.4'), 'kap SVG\'sinde eski bayrak yok');
        const gi = b.html.indexOf('class="zm-ic-g');
        if (gi > 0) assert.ok(gi < i, `${sk} ${size}: glif bayragin altinda`);
        const xi = b.html.indexOf('class="zm-ic-x"');
        if (xi > 0) assert.ok(xi < i, 'imha X\'i bayragin altinda');
        assert.match(b.html, /--zm-hq-x:[\d.]+px/);
        // SVG kutusu geometriyle ayni
        const g = I.hqFlagGeom(sk, b.w, b.h);
        const m = /class="zm-ic-hq"[^>]*style="left:([-\d.]+)px;top:([-\d.]+)px;width:([\d.]+)px;height:([\d.]+)px"/.exec(b.html);
        assert.ok(m, 'bayrak kutusu');
        const [l, t, w, h] = m.slice(1).map(Number);
        assert.ok(Math.abs(l - g.box.left) < 0.01 && Math.abs(t - g.box.top) < 0.01 && Math.abs(l + w - g.box.right) < 0.01 && Math.abs(t + h - g.box.bottom) < 0.01, `${sk} ${size} kutu`);
        assert.ok(g.badgeX >= g.box.right + 2, 'rozet bayrak kutusunun en az 2 px sagindan baslar');
      }
    }
  }
  L.setLang('tr', { reload: false });
});

test('v32 kirmizi: harita cakisma cozumu bayragi ikonun kendi isareti sayar, karargah rozetinin yerini --zm-hq-x\'ten okur', () => {
  const r = src('public/js/render.js');
  assert.match(r, /const OWN_MARKS = '[^']*\.zm-ic-hq/);
  assert.match(r, /--zm-hq-x/);
  // duzeltme 3: secenekler badgeOpts'ta (davranis testi test/v32-duzeltme3.test.js)
  assert.match(r, /badgeSpots\(r, bw, bh, badgeOpts\(ech, ic, r\)\)/);
  assert.match(r, /getPropertyValue\('--zm-hq-x'\)/);
});

test('v32 kirmizi: secici ve denetcide karargah kutusunun anlami yazili (title + gorunur ipucu, TR + EN)', () => {
  const tr = 'Simgeye karargâh bayrağı ekler; yalnız görünüştür. Savaşta ve komutanlıkta karargâh sayılması için birlik türü Karargâh / komuta seçilir.';
  const en = 'Adds a headquarters flag to the symbol; it is only visual. For combat and the command tree to count it as a headquarters, choose the unit type Headquarters / command.';
  const ico = src('public/js/icons.js');
  assert.ok(ico.includes(tr) && ico.includes(en), 'icons.js metni');
  assert.match(ico, /zm-pick-hq-hint/);
  const insp = src('public/js/panels/inspector.js');
  assert.match(insp, /hq\.title = icons\.hqHint\(\);/, 'denetci: title tam metin (icons.js hqHint)');
  assert.match(insp, /'span\.insp-hq-hint', \{ title: icons\.hqHint\(\) \}, t\('Yalnız görünüş', 'Visual only'\)/);
  assert.match(ico, /export function hqHint\(\) \{\n  return t\(HQ_HINT_TR, HQ_HINT_EN\);/);
  assert.match(insp, /insp-hq-hint/);
});
