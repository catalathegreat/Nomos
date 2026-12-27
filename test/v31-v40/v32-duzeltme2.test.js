// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v32 duzeltme 2: bagimsiz dogrulayici bulgulari.
// R1: dar liste kutusunda (sol panel satiri, komutanlik agaci ve paneli; tasan kirpilir) karargah bayragi kirpilmaz. Igne kap
// sekli kare ikondan 1,25 kat yuksektir; kare oranli kucultme kurali onda bayragin ustunu kutunun disina tasiyordu (%80-86 gorunur).
// Model: kutu C x C, ikon S px (w x h), flex ortalar; scale/translate ikonun merkezine gore (transform-origin: center).
// Gercek tarayici olcusu: tmp-v32/duzelt-2/yer_olc.py (DOM kutulari) ve kanit_ozel.py (piksel), rapor tmp-v32/duzelt-2.md.
// K1: denetcide "Yalniz gorunus" ipucu kutunun etiketinin (label) disinda: tiklamak kutuyu degistirmez, sunucuya yazmaz; tam
// aciklama "?" dugmesiyle acilir (dokunmatikte de okunur).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ROOT, I, L } from '../yardimcilar/v32-ortak.js';

const src = (p) => fs.readFileSync(new URL(p, ROOT), 'utf8').replace(/\r\n/g, '\n');

// .item-ico.marker:has(.zm-ic-hq) > .zm-ic[.zm-shape-X] { scale: s; translate: tx ty; } kurallari; '*' genel kural
function fitRules() {
  const css = src('public/css/icons-io.css');
  const out = {};
  for (const m of css.matchAll(/\.item-ico\.marker:has\(\.zm-ic-hq\) > \.zm-ic(?:\.zm-shape-([\w-]+))? \{([^}]*)\}/g)) {
    const sc = /scale:\s*([\d.]+)/.exec(m[2]);
    const tr = /translate:\s*(-?[\d.]+)(?:px)?\s+(-?[\d.]+)px/.exec(m[2]);
    out[m[1] || '*'] = { s: sc ? Number(sc[1]) : 1, tx: tr ? Number(tr[1]) : 0, ty: tr ? Number(tr[2]) : 0 };
  }
  return out;
}

// Liste kutulari: [ad, kutu C, ikon S]. Kaynaktan dogrulanir (asagidaki ilk test).
const PLACES = [['sol panel satiri', 24, 24], ['komutanlik agaci', 24, 22], ['komutanlik paneli', 22, 22]];
const SHAPES = [
  ['circle', { key: 'zm:carrier', shape: 'circle' }], ['square', { key: 'zm:carrier', shape: 'square' }],
  ['diamond', { key: 'zm:carrier', shape: 'diamond' }], ['pin', { key: 'zm:carrier', shape: 'pin' }],
  ['none', { key: 'zm:carrier', shape: 'none' }], ['square-small', { key: 'mm:1498' }], ['point', { key: 'mm:1739' }],
  ['pin (mm:1899 Igne)', { key: 'mm:1899' }], ['mmo', { key: 'mmo:1' }],
];

test('v32 duzeltme 2 R1: liste kutularinin olcusu kaynakla ayni (C ve S)', () => {
  assert.match(src('public/css/base.css'), /\.item-ico \{ width: 22px; height: 22px;[^}]*overflow: hidden; \}/);
  assert.match(src('public/css/sections.css'), /#left-panel \.item-ico \{ width: 24px; height: 24px; \}/);
  assert.match(src('public/css/command.css'), /\.cmd-member > \.item-ico \{ flex: none; width: 22px; height: 22px; \}/);
  assert.match(src('public/js/panels/layers.js'), /el\('span\.item-ico\.marker', \{ html: icons\.iconHTML\(\{ \.\.\.\(item\.icon \|\| \{\}\), echelon: 'none' \}, \{ size: 24,/);
  assert.match(src('public/js/panels/command-tree.js'), /iconHTML\(\{ \.\.\.d\.icon, echelon: 'none' \}, \{ size: 22,/);
  assert.match(src('public/js/panels/command-panel.js'), /iconHTML\(\{ \.\.\.r\.icon, echelon: 'none' \}, \{ size: 22,/);
  const html = src('public/index.html');
  const left = html.indexOf('id="left-panel"'); const right = html.indexOf('id="right-panel"');
  assert.ok(left > 0 && right > 0, 'paneller');
  // komutanlik agaci main-app.js'te #panel-layers icine kurulur (sol panel, 24 px kutu)
  const layers = html.indexOf('id="panel-layers"'); const insp = html.indexOf('id="inspector"');
  assert.ok(layers > left && layers < right, 'Harita sekmesi sol panelde');
  const app = src('public/js/main-app.js');
  const at = app.indexOf('function ensureMapPane(');
  const ens = app.slice(at, app.indexOf('\n}\n', at));
  assert.match(ens, /const pane = \$\('#panel-layers'\);/);
  assert.match(ens, /pane\.append\(el\('div#command-tree-host'/);
  assert.ok(insp > right, 'komutanlik paneli denetcide, sag panelde (22 px kutu)');
});

test('v32 duzeltme 2 R1 kirmizi: liste kutusunda bayrak ve ikon kirpilmaz, igne dahil butun sekillerde (TR + EN)', () => {
  const rules = fitRules();
  assert.ok(rules['*'], 'genel kucultme kurali');
  const bad = [];
  for (const lang of ['tr', 'en']) {
    L.setLang(lang, { reload: false });
    for (const [name, base] of SHAPES) {
      for (const [place, C, S] of PLACES) {
        const r = I.renderIcon({ ...base, size: S, echelon: 'none', headquarters: true, color: '#2563eb' });
        assert.ok(r.html.includes('class="zm-ic-hq"'), `${name}: bayrak cizildi`);
        const sk = /zm-shape-([\w-]+)/.exec(r.html)[1];
        const f = rules[sk] || rules['*'];
        const g = I.hqFlagGeom(sk, r.w, r.h);
        const ox = (C - r.w) / 2; const oy = (C - r.h) / 2; const cx = r.w / 2; const cy = r.h / 2;
        const X = (x) => ox + cx + f.tx + f.s * (x - cx);
        const Y = (y) => oy + cy + f.ty + f.s * (y - cy);
        const flag = [X(g.box.left), Y(g.box.top), X(g.box.right), Y(g.box.bottom)];
        const icon = [X(0), Y(0), X(r.w), Y(r.h)];
        const out = (q) => Math.max(0, -q[0], -q[1], q[2] - C, q[3] - C);
        if (out(flag) > 0.05) bad.push(`${lang} ${place} ${name}: bayrak ${out(flag).toFixed(2)} px tasiyor (ust ${flag[1].toFixed(2)})`);
        if (out(icon) > 0.05) bad.push(`${lang} ${place} ${name}: ikon ${out(icon).toFixed(2)} px tasiyor`);
        // okunur: bayrak kucultmeyle nokta gibi kaybolmaz (flama en az 5 px genis)
        if (g.fw * f.s < 5) bad.push(`${lang} ${place} ${name}: flama ${(g.fw * f.s).toFixed(2)} px`);
      }
    }
  }
  L.setLang('tr', { reload: false });
  assert.deepEqual(bad, []);
});

test('v32 duzeltme 2 R1: karargahsiz ikona liste kutusunda kucultme uygulanmaz (kural yalniz :has(.zm-ic-hq))', () => {
  const css = src('public/css/icons-io.css');
  for (const m of css.matchAll(/^[^\n{]*\.item-ico\.marker[^\n{]*\{[^}]*(?:scale|translate)[^}]*\}/gm)) {
    assert.match(m[0], /^\.item-ico\.marker:has\(\.zm-ic-hq\) > \.zm-ic/, m[0]);
  }
});

function body(s, name) {
  const at = s.indexOf(`function ${name}(`);
  return s.slice(at, s.indexOf('\n}\n', at));
}

test('v32 duzeltme 2 K1 kirmizi: denetcide ipucu kutunun etiketinin disinda; tam aciklama "?" ile acilir', () => {
  const b = body(src('public/js/panels/inspector.js'), 'styleDetails');
  // checkControl bir <label> doner; icine eklenen etkilesimsiz ogeye tiklama kutuyu degistirir ve sunucuya yazar
  assert.doesNotMatch(b, /hq\.append\(/, 'ipucu label icinde olmamali');
  assert.match(b, /const hqHelp = ui\.helpHint\('icon:headquarters', t\('Karargâh', 'Headquarters'\), icons\.hqHint\(\)\);/);
  assert.match(b, /markLocal\(hqHelp\.button\);/, '"?" sunucuya yazmaz, baglanti yokken de calisir');
  assert.match(b, /rows\.push\(ui\.el\('div\.insp-check-row\.insp-hq-row', \{\}, hq, ui\.el\('span\.insp-hq-hint', \{ title: icons\.hqHint\(\) \}, t\('Yalnız görünüş', 'Visual only'\)\), hqHelp\.button\), hqHelp\.box\);/);
  assert.match(src('public/css/map.css'), /\.insp-hq-row \{[^}]*align-items: center;[^}]*\}/);
});

test('v32 duzeltme 2 K1: "?" kutusu tam aciklamayi TR + EN verir (ui.helpHint)', () => {
  const tr = I.HQ_HINT_TR; const en = I.HQ_HINT_EN;
  assert.match(tr, /yalnız görünüştür/);
  assert.match(tr, /birlik türü Karargâh \/ komuta seçilir/);
  assert.match(en, /it is only visual/);
  assert.match(en, /choose the unit type Headquarters \/ command/);
  for (const [lang, want] of [['tr', tr], ['en', en]]) {
    L.setLang(lang, { reload: false });
    assert.equal(I.hqHint(), want);
  }
  L.setLang('tr', { reload: false });
});
