// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). v24 gorunum kolu: belirtec karsitliklari
// (docs/tasarim-v24/yonler.md bolum 4, yon-oneri.html), bolum tonlari (data-tone), stil dosyasi sirasi, hesap
// menusunun kapali grubu ve delegeye fazladan oge verilmemesi. Tarayici olcumleri:
// docs/denetim/v24-2026-11-24/gorsel.md
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const ROOT = new URL('../', import.meta.url);
const raw = (rel) => fs.readFileSync(new URL(rel, ROOT), 'utf8');
const read = (rel) => raw(rel).replace(/\r\n/g, '\n');
const noComment = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');

const TONES = ['harita', 'gelisme', 'taraf', 'savas', 'gecmis'];
const THEMES = ['light', 'dark'];

// ---------------------------------------------------------------- renk yardimcilari

const hex = (h) => {
  const m = /^#([0-9a-f]{6})$/i.exec(h.trim());
  assert.ok(m, `hex degil: ${h}`);
  return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16));
};
const lin = (c) => { const v = c / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const unlin = (v) => Math.round(255 * Math.min(1, Math.max(0, v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)));
const lum = (c) => { const [r, g, b] = c.map(lin); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const toLab = (c) => {
  const [r, g, b] = c.map(lin);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
};
const fromLab = ([L, a, b]) => {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s].map(unlin);
};
// color-mix(in oklab, a p%, b)
const mix = (a, p, b) => { const x = toLab(a); const y = toLab(b); return fromLab(x.map((v, i) => v * p + y[i] * (1 - p))); };

// base.css iki tema blogu (koyu: ilk :root; acik: [data-theme="light"])
function baseTokens() {
  const css = noComment(read('public/css/base.css'));
  const body = (sel) => { const i = css.indexOf(sel); assert.ok(i >= 0, sel); return css.slice(css.indexOf('{', i) + 1, css.indexOf('\n}', i)); };
  const parse = (txt) => Object.fromEntries([...txt.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})\s*;/gi)].map((m) => [m[1], m[2]]));
  return { dark: parse(body(':root {')), light: parse(body(':root[data-theme="light"] {')) };
}

// sections.css ton bloklari: koyu varsayilan ([data-tone="x"]), acik :root[data-theme="light"] [data-tone="x"]
function toneTokens() {
  const css = noComment(read('public/css/sections.css'));
  const out = { light: {}, dark: {} };
  for (const tone of TONES) {
    for (const theme of THEMES) {
      const sel = theme === 'light' ? `:root[data-theme="light"] [data-tone="${tone}"] {` : `\n[data-tone="${tone}"] {`;
      const i = css.indexOf(sel);
      assert.ok(i >= 0, `${theme} ${tone} blogu yok`);
      const body = css.slice(i + sel.length, css.indexOf('}', i));
      out[theme][tone] = Object.fromEntries([...body.matchAll(/--s-([\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
    }
  }
  return out;
}

// ---------------------------------------------------------------- dosya sirasi ve sozlesme

test('index.html: sections.css notify.css ile print.css arasinda, print.css sonda', () => {
  const html = read('public/index.html');
  const at = (f) => html.indexOf(`<link rel="stylesheet" href="/css/${f}">`);
  assert.ok(at('sections.css') > at('notify.css'), 'notify.css sonrasi');
  assert.ok(at('print.css') > at('sections.css'), 'print.css oncesi');
  assert.equal(html.match(/sections\.css/g).length, 1);
  assert.ok(html.lastIndexOf('/css/') === html.indexOf('/css/print.css'), 'print.css son stil dosyasi');
});

test('sections.css: sabit renk yalniz belirtec bloklarinda; gradyan, data-sec ve tire tuzaklari yok', () => {
  const css = noComment(read('public/css/sections.css'));
  assert.ok(!raw('public/css/sections.css').startsWith('﻿'));
  const outside = css.replace(/(?:^|\n)(?::root(?:\[data-theme="light"\])?(?: \[data-tone="\w+"\])?|\[data-tone="\w+"\])\s*\{[^}]*\}/g, '\n');
  const hard = outside.match(/#[0-9a-f]{3,8}\b(?=[^{}]*;)|rgba?\(/gi) || [];
  assert.deepEqual(hard, [], 'belirtec disinda sabit renk');
  assert.ok(!/gradient\(/.test(css), 'gradyan yok');
  assert.ok(!/\[data-sec/.test(css), 'data-sec bolum anahtaridir, ton icin kullanilmaz');
  assert.ok(!/url\(/.test(css), 'dis kaynak yok');
});

test('sections.css: :root yazi basamaklari degismez; panel yazilari yalniz kendi kaplarinda buyur', () => {
  const css = noComment(read('public/css/sections.css'));
  const rootBlocks = [...css.matchAll(/(?:^|\n):root[^{]*\{([^}]*)\}/g)].map((m) => m[1]).join('\n');
  assert.ok(!/--fs-/.test(rootBlocks), ':root icinde --fs yok');
  for (const [name, px] of [['label', 12.5], ['small', 13], ['row', 14], ['body', 15]]) {
    assert.match(css, new RegExp(`--fs-${name}: calc\\(${String(px).replace('.', '\\.')}px \\* var\\(--ui-scale\\)\\)`), name);
  }
});

test('sekme dugmeleri ve sol panel ton tasir; ton adlari stil dosyasiyla ayni', () => {
  const main = read('public/js/main-app.js');
  const pairs = [...main.matchAll(/\{ key: '(\w+)', label: \[[^\]]+\], tone: '(\w+)',/g)].map((m) => [m[1], m[2]]);
  assert.deepEqual(pairs, [['layers', 'harita'], ['updates', 'gelisme'], ['profiles', 'taraf'], ['war', 'savas'], ['log', 'gecmis']]);
  assert.match(main, /dataset: \{ tab: tab\.key, tone: tab\.tone \}/);
  assert.match(main, /panel\.dataset\.tone = /, 'etkin sekmenin tonu sol panele yazilir');
});

// ---------------------------------------------------------------- karsitlik

test('belirtec karsitligi: metin 4,5, form kenari ve simge 3, kart cizgisi 1,6 (iki tema)', () => {
  const T = baseTokens();
  for (const theme of THEMES) {
    const k = T[theme];
    const c = (n) => hex(k[n] || T.dark[n]);
    const surfaces = ['surface', 'surface-panel', 'surface-2', 'bg', 'input-bg'];
    for (const s of surfaces) {
      for (const t of ['text', 'text-2', 'text-3']) assert.ok(ratio(c(t), c(s)) >= 4.5, `${theme} ${t}/${s} ${ratio(c(t), c(s)).toFixed(2)}`);
    }
    for (const t of ['text', 'text-2']) assert.ok(ratio(c(t), c('surface-3')) >= 4.5, `${theme} ${t}/surface-3`);
    for (const s of ['surface', 'surface-panel', 'input-bg', 'surface-2']) {
      assert.ok(ratio(c('border-strong'), c(s)) >= 3, `${theme} form kenari/${s} ${ratio(c('border-strong'), c(s)).toFixed(2)}`);
    }
    assert.ok(ratio(c('border'), c('surface')) >= 1.45, `${theme} ic cizgi ${ratio(c('border'), c('surface')).toFixed(2)}`);
    assert.ok(ratio(c('on-accent'), c('accent-strong')) >= 4.5, `${theme} birincil dugme`);
    assert.ok(ratio(c('accent'), c('surface')) >= 4.5 && ratio(c('accent'), c('accent-soft')) >= 4.5, `${theme} vurgu`);
    assert.ok(ratio(c('text-2'), c('accent-soft')) >= 4.5, `${theme} secili zeminde ikincil yazi`);
    assert.ok(ratio(c('danger-text'), c('surface')) >= 4.5 && ratio(c('danger-text'), c('danger-soft')) >= 4.5, `${theme} tehlike yazisi`);
    assert.ok(ratio(c('ok'), c('surface')) >= 3 && ratio(c('ok'), c('surface-panel')) >= 3, `${theme} cevrimici noktasi`);
  }
});

test('bolum tonlari: bantta beyaz yazi, sekme yazisi, panelde yazi 4,5; kart cizgisi 1,6; cizgi/kart en az 2', () => {
  const T = baseTokens();
  const S = toneTokens();
  for (const theme of THEMES) {
    const text2 = hex(T[theme]['text-2']);
    const text3 = hex(T[theme]['text-3'] || T.dark['text-3']);
    const surface = hex(T[theme].surface);
    for (const tone of TONES) {
      const k = Object.fromEntries(Object.entries(S[theme][tone]).map(([n, v]) => [n, hex(v)]));
      const need = (a, b, min, what) => assert.ok(ratio(a, b) >= min, `${theme} ${tone} ${what}: ${ratio(a, b).toFixed(2)} < ${min}`);
      need(k.on, k.band, 4.5, 'bant yazisi');
      need(k.ink, k.soft, 4.5, 'sekme yazisi');
      need(k.ink, k.sel, 4.5, 'sekme uzerine gelince');
      need(k.ink, k.panel, 4.5, 'murekkep/panel');
      for (const [n, bg] of [['panel', k.panel], ['secili satir', k.sel], ['hover', k.hover], ['well', k.well]]) {
        need(text2, bg, 4.5, `ikincil yazi/${n}`);
      }
      need(text3, k.panel, 4.5, 'yer tutucu/panel');
      need(k.edge, surface, 2, 'kart cizgisi/kart');
      need(k.edge, k.panel, 1.6, 'kart cizgisi/panel');
      need(k.solid, surface, 3, 'secili serit/kart');
      // sekme ile bant ayni renk degilken (secili degil) sekme kenari gorunur
      need(k.edge, k.soft, 1.35, 'sekme kenari');
    }
  }
});

test('kimlik tonlu zemin (12 taraf rengi): ikincil yazi 4,5 (denetci %14 / %18, taraf karti %10)', () => {
  const T = baseTokens();
  const tones = ['#2563eb', '#facc15', '#14532d', '#14b8a6', '#312e81', '#f97316', '#64748b', '#e879f9', '#d6c7a1', '#155e75', '#4338ca', '#7c2d12'];
  for (const theme of THEMES) {
    const surface = hex(T[theme].surface);
    for (const id of tones) {
      for (const p of [0.1, theme === 'light' ? 0.14 : 0.18]) {
        const bg = mix(hex(id), p, surface);
        assert.ok(ratio(hex(T[theme]['text-2']), bg) >= 4.5, `${theme} ${id} ${p}: ${ratio(hex(T[theme]['text-2']), bg).toFixed(2)}`);
      }
    }
  }
  const css = noComment(read('public/css/sections.css'));
  // cizgi simgesi metin rengiyle karisir (yonler.md 8): kartta ve tonlu baslikta en az 3 (ornekteki %70 sarida 2,91 idi)
  const shapes = [...css.matchAll(/color-mix\(in oklab, (?:currentColor|var\(--mkc, var\(--text-2\)\)) (\d+)%, var\(--text\)\)/g)].map((m) => Number(m[1]) / 100);
  assert.equal(shapes.length, 2);
  for (const theme of THEMES) {
    const surface = hex(T[theme].surface);
    for (const id of [...tones, '#ffffff', '#ffd600']) {
      for (const q of shapes) {
        const ink = mix(hex(id), q, hex(T[theme].text));
        for (const bg of [surface, mix(hex(id), theme === 'light' ? 0.14 : 0.18, surface)]) {
          assert.ok(ratio(ink, bg) >= 3, `${theme} simge ${id}: ${ratio(ink, bg).toFixed(2)}`);
        }
      }
    }
  }
  assert.match(css, /color-mix\(in oklab, var\(--id\) 14%, var\(--surface\)\)/);
  assert.match(css, /color-mix\(in oklab, var\(--id\) 18%, var\(--surface\)\)/);
  assert.match(css, /color-mix\(in oklab, var\(--id\) 10%, var\(--surface\)\)/);
});

test('eylem rengi murekkep: hicbir taraf tonuna yakin degil (OKLab 0,12)', () => {
  const T = baseTokens();
  const tones = ['#2563eb', '#facc15', '#14b8a6', '#f97316', '#64748b', '#e879f9', '#d6c7a1', '#155e75', '#4338ca', '#7c2d12'];
  for (const theme of THEMES) {
    const a = toLab(hex(T[theme]['accent-strong']));
    for (const id of tones) {
      const b = toLab(hex(id));
      const d = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
      assert.ok(d >= 0.12, `${theme} ${id} ${d.toFixed(3)}`);
    }
  }
});
