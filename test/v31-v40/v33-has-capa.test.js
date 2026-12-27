// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v33 3.1 statik denetim.
//
// Kuralin nedeni: atasi harita olan bir capaya (html, :root, body, #workspace, #map-wrap, #map) yazilmis `:has()`
// kurali, Chromium'da haritanin icine eklenen ya da stili degisen her dugumde (karo, isaret, ipucu, ad) o capada `:has`
// gecersizlestirmesi baslatir ve tam belge stil hesabina yol acar (olcu: docs/denetim/v33-2026-12-07/
// inceleme-kaydirma.md K1, inceleme-tasima.md 8.4). Bu kosullar public/js/shell-flags.js'in koydugu siniflarla yazilir.
// Bu test CSS dosyalarinda boyle bir `:has(` kalmadigini, CSS'teki her `zm-sf-*` sinifinin shell-flags.js'te
// tanimli oldugunu ve cevrilen her kuralin ozgullugunun eskisiyle ayni oldugunu denetler.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const ROOT = new URL('../../', import.meta.url);
const CSS_DIR = new URL('public/css/', ROOT);
const cssFiles = fs.readdirSync(CSS_DIR).filter((f) => f.endsWith('.css'));
const readCss = (f) => fs.readFileSync(new URL(f, CSS_DIR), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

// Kural secicileri (yorumsuz); @media gibi gruplarin icine de girer
function selectors(css) {
  const out = [];
  const re = /([^{}]+)\{/g;
  let m;
  while ((m = re.exec(css))) {
    const head = m[1].trim();
    if (!head || head.startsWith('@')) continue;
    out.push(head.replace(/\s+/g, ' '));
  }
  return out;
}

// Ust duzey virgulle bolme (parantez icindeki virgul bolmez)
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

// Her `:has(` icin capa bilesigi: geriye dogru, parantez disindaki ilk birlestiriciye kadar (`:not(:has(` icinde
// dis bilesige cikar)
export function hasAnchors(sel) {
  const out = [];
  let i = sel.indexOf(':has(');
  while (i >= 0) {
    let depth = 0;
    let j = i - 1;
    for (; j >= 0; j--) {
      const ch = sel[j];
      if (ch === ')' || ch === ']') depth++;
      else if (ch === '(' || ch === '[') { if (depth > 0) depth--; } // derinlik 0'da: islevden (:not) disari cikildi
      else if (depth === 0 && (ch === ' ' || ch === '>' || ch === '+' || ch === '~' || ch === ',')) break;
    }
    out.push(sel.slice(j + 1, i));
    i = sel.indexOf(':has(', i + 1);
  }
  return out;
}

const ANCESTOR = /^(html|body)(?![\w-])|:root(?![\w-])|#(workspace|map-wrap|map)(?![\w-])/;

test('SPEC-v33 3.1: CSS dosyalarinda atasi harita olan capaya :has( yazilmaz', () => {
  const bad = [];
  for (const f of cssFiles) {
    for (const sel of selectors(readCss(f))) {
      for (const one of splitTop(sel)) {
        for (const a of hasAnchors(one)) if (ANCESTOR.test(a)) bad.push(`${f}: ${one}`);
      }
    }
  }
  assert.deepEqual(bad, []);
});

test('SPEC-v33 3.1: capa ayrisimi dogru (kendi denetimi)', () => {
  assert.deepEqual(hasAnchors('body:has(#screen-app:not([hidden])) #toast-root'), ['body']);
  assert.deepEqual(hasAnchors('html body.modal-open:has(#m .modal):not(:has(#m .x)) #t'), ['body.modal-open', 'body.modal-open:has(#m .modal):not(']);
  assert.deepEqual(hasAnchors('#left-panel .zm-pane-head:not(:has(> .a)) > .b'), ['.zm-pane-head:not(']);
  assert.deepEqual(hasAnchors(':root[data-ui-scale]:has(> body.zm-printing)'), [':root[data-ui-scale]']);
  assert.ok(ANCESTOR.test('#map-wrap') && ANCESTOR.test('#map') && ANCESTOR.test('#workspace') && ANCESTOR.test('body.zm-bb'));
  assert.ok(!ANCESTOR.test('#map-hint') && !ANCESTOR.test('.toast') && !ANCESTOR.test('#map-wrap-x'));
});

// ---------------------------------------------------------------- ozgulluk

function specificity(sel) {
  let a = 0; let b = 0; let c = 0;
  let s = sel;
  // islevli sozde siniflar: :is/:not/:has en ozgul argumani, :where sifir
  const fnRe = /:(is|not|has|where)\(/;
  let m;
  while ((m = fnRe.exec(s))) {
    const start = m.index;
    let depth = 0;
    let k = start + m[0].length - 1;
    for (; k < s.length; k++) {
      if (s[k] === '(') depth++;
      else if (s[k] === ')') { depth--; if (depth === 0) break; }
    }
    const inner = s.slice(start + m[0].length, k);
    if (m[1] !== 'where') {
      let best = [0, 0, 0];
      for (const part of splitTop(inner)) {
        const sp = specificity(part.replace(/^[>+~]\s*/, ''));
        if (sp[0] > best[0] || (sp[0] === best[0] && (sp[1] > best[1] || (sp[1] === best[1] && sp[2] > best[2])))) best = sp;
      }
      a += best[0]; b += best[1]; c += best[2];
    }
    s = s.slice(0, start) + ' ' + s.slice(k + 1);
  }
  s = s.replace(/\[[^\]]*\]/g, () => { b++; return ' '; });
  s = s.replace(/#[\w-]+/g, () => { a++; return ' '; });
  s = s.replace(/\.[\w-]+/g, () => { b++; return ' '; });
  s = s.replace(/::[\w-]+/g, () => { c++; return ' '; });
  s = s.replace(/:[\w-]+/g, () => { b++; return ' '; });
  s = s.replace(/(^|[\s>+~])([a-zA-Z][\w-]*)/g, (x, p) => { c++; return p; });
  return [a, b, c];
}

// Eski -> yeni (rapor: docs/denetim/v33-2026-12-07/uygula-a.md). Yeni secici CSS'te aynen bulunur, ozgulluk ayni.
export const MAP = [
  ['base.css', 'body:has(#screen-app:not([hidden])) #toast-root', 'body.zm-sf-app:not(#zm-pad) #toast-root'],
  ['base.css', 'body:has(#right-panel:not([hidden])) #toast-root', 'body.zm-sf-right:not(#zm-pad) #toast-root'],
  ['base.css', 'html body.modal-open:has(#modal-root .modal) #toast-root', 'html body.modal-open.zm-sf-modal:not(#zm-pad) #toast-root'],
  ['base.css', 'html body.modal-open:has(#modal-root .zm-side-backdrop) #toast-root', 'html body.modal-open.zm-sf-side:not(#zm-pad) #toast-root'],
  ['base.css', 'html body.modal-open:has(#modal-root .modal):not(:has(#modal-root .zm-side-backdrop)) #toast-root',
    'html body.modal-open.zm-sf-modal:not(#zm-pad):not(.zm-sf-side):not(#zm-pad) #toast-root'],
  ['base.css', 'html body.modal-open:has(#modal-root .modal):not(:has(#modal-root .zm-side-backdrop)) #toast-root > .toast:not(.error):has(~ .toast:not(.zm-bm-fallback):not(.zm-bm-again))',
    'html body.modal-open.zm-sf-modal:not(#zm-pad):not(.zm-sf-side):not(#zm-pad) #toast-root > .toast:not(.error):has(~ .toast:not(.zm-bm-fallback):not(.zm-bm-again))'],
  ['base.css', 'html body.modal-open:has(#modal-root .modal) #toast-root > .toast:not(.error):has(~ .toast:not(.zm-bm-fallback):not(.zm-bm-again))',
    'html body.modal-open.zm-sf-modal:not(#zm-pad) #toast-root > .toast:not(.error):has(~ .toast:not(.zm-bm-fallback):not(.zm-bm-again))'],
  ['base.css', '#map-wrap:has(> .zm-gamedate:not([hidden])) > .start-card:not(.compact)', '#map-wrap.zm-sf-gamedate:not(.zm-pad) > .start-card:not(.compact)'],
  ['base.css', '#workspace:has(> #right-panel:not([hidden])) #map-wrap > #offline-banner', '#workspace.zm-sf-right:not(#zm-pad) #map-wrap > #offline-banner'],
  ['bottombar.css', 'body.zm-bb:has(#screen-app:not([hidden])) #toast-root', 'body.zm-bb.zm-sf-app:not(#zm-pad) #toast-root'],
  ['bottombar.css', 'body.zm-bb:has(#right-panel:not([hidden])) #toast-root', 'body.zm-bb.zm-sf-right:not(#zm-pad) #toast-root'],
  ['command.css', '#map:has(> .fx-canvas) .leaflet-zCommand-pane', '#map.zm-sf-fx .leaflet-zCommand-pane'],
  ['command.css', '#map:has(> .fx-canvas) .leaflet-zCommandBadge-pane', '#map.zm-sf-fx .leaflet-zCommandBadge-pane'],
  ['map.css', '#workspace:has(> #right-panel:not([hidden])) #map-wrap .leaflet-right', '#workspace.zm-sf-right:not(#zm-pad) #map-wrap .leaflet-right'],
  ['map.css', '#workspace:has(> #right-panel:not([hidden])) #map-wrap > #basemap-container', '#workspace.zm-sf-right:not(#zm-pad) #map-wrap > #basemap-container'],
  ['map.css', '#workspace:has(> #right-panel:not([hidden])) #map-wrap > :is(#toolbar, #map-hint, .zm-busy, .zm-floatbar)', '#workspace.zm-sf-right:not(#zm-pad) #map-wrap > :is(#toolbar, #map-hint, .zm-busy, .zm-floatbar)'],
  ['map.css', '#workspace:has(> #right-panel:not([hidden])) #map-wrap > #toolbar', '#workspace.zm-sf-right:not(#zm-pad) #map-wrap > #toolbar'],
  ['map.css', 'body.offline #workspace:has(> #right-panel:not([hidden])) #map-wrap > #basemap-container', 'body.offline #workspace.zm-sf-right:not(#zm-pad) #map-wrap > #basemap-container'],
  ['map.css', 'body:not(.left-collapsed) #workspace:has(> #right-panel:not([hidden])) #map-wrap > #toolbar', 'body:not(.left-collapsed) #workspace.zm-sf-right:not(#zm-pad) #map-wrap > #toolbar'],
  ['map.css', 'body:not(.left-collapsed) #workspace:has(> #right-panel:not([hidden])) #toolbar .tool-btn', 'body:not(.left-collapsed) #workspace.zm-sf-right:not(#zm-pad) #toolbar .tool-btn'],
  ['map.css', 'body:not(.left-collapsed) #workspace:has(> #right-panel:not([hidden])) #toolbar .tool-menu', 'body:not(.left-collapsed) #workspace.zm-sf-right:not(#zm-pad) #toolbar .tool-menu'],
  ['map.css', 'body:not(.left-collapsed) #workspace:has(> #right-panel:not([hidden])) #toolbar .tool-sep', 'body:not(.left-collapsed) #workspace.zm-sf-right:not(#zm-pad) #toolbar .tool-sep'],
  ['map.css', 'body:not(.left-collapsed) #workspace:has(> #right-panel:not([hidden])) #toolbar .tool-menu-label', 'body:not(.left-collapsed) #workspace.zm-sf-right:not(#zm-pad) #toolbar .tool-menu-label'],
  ['map.css', '#workspace:has(> #right-panel:not([hidden])) #toolbar .tool-btn', '#workspace.zm-sf-right:not(#zm-pad) #toolbar .tool-btn'],
  ['map.css', '#workspace:has(> #right-panel:not([hidden])) #toolbar .tool-menu', '#workspace.zm-sf-right:not(#zm-pad) #toolbar .tool-menu'],
  ['map.css', '#workspace:has(> #right-panel:not([hidden])) #toolbar .tool-sep', '#workspace.zm-sf-right:not(#zm-pad) #toolbar .tool-sep'],
  ['map.css', '#workspace:has(> #right-panel:not([hidden])) #toolbar .tool-menu-label', '#workspace.zm-sf-right:not(#zm-pad) #toolbar .tool-menu-label'],
  ['map.css', '#map-wrap:has(> #toolbar.tb-full) .leaflet-bottom', '#map-wrap.zm-sf-tbfull:not(#zm-pad) .leaflet-bottom'],
  ['map.css', '#map-wrap:has(> #toolbar.tb-full) > .zm-floatbar', '#map-wrap.zm-sf-tbfull:not(#zm-pad) > .zm-floatbar'],
  ['map.css', '#map-wrap:has(> #toolbar.tb-full) > .start-card', '#map-wrap.zm-sf-tbfull:not(#zm-pad) > .start-card'],
  ['map.css', '#map-wrap:has(> #toolbar.tb-full):has(> .zm-gamedate:not([hidden])) > .start-card:not(.compact)', '#map-wrap.zm-sf-tbfull:not(#zm-pad).zm-sf-gamedate:not(.zm-pad) > .start-card:not(.compact)'],
  ['map.css', '#map-wrap:has(> .fx-banner) > .zm-gamedate', '#map-wrap.zm-sf-fxbanner > .zm-gamedate'],
  ['map.css', '#workspace:has(> #right-panel:not([hidden])) #map-wrap > :is(.zm-gamedate, .zm-gd-pop)', '#workspace.zm-sf-right:not(#zm-pad) #map-wrap > :is(.zm-gamedate, .zm-gd-pop)'],
  ['map.css', '#workspace:has(> #right-panel:not([hidden])) #map-wrap > .zm-gamedate', '#workspace.zm-sf-right:not(#zm-pad) #map-wrap > .zm-gamedate'],
  ['multisel.css', '#workspace:has(> #right-panel:not([hidden])) #map-wrap > .zm-multi-addbar', '#workspace.zm-sf-right:not(#zm-pad) #map-wrap > .zm-multi-addbar'],
  ['offline-base.css', 'body:has(.menu-pop .basemap-menu) #toast-root > :is(.zm-bm-fallback, .zm-bm-again)', 'body.zm-sf-bmenu:not(.zm-pad) #toast-root > :is(.zm-bm-fallback, .zm-bm-again)'],
  ['offline-base.css', 'body:has(#modal-root .modal-backdrop) #toast-root > :is(.zm-bm-fallback, .zm-bm-again)', 'body.zm-sf-backdrop:not(#zm-pad) #toast-root > :is(.zm-bm-fallback, .zm-bm-again)'],
  ['offline-base.css', 'body:has(#map-wrap > .zm-place-chip) #toast-root > :is(.zm-bm-fallback, .zm-bm-again)', 'body.zm-sf-chip:not(#zm-pad) #toast-root > :is(.zm-bm-fallback, .zm-bm-again)'],
  ['party-tools.css', '#map-wrap:has(> .zm-place-chip) > #map-hint', '#map-wrap.zm-sf-chip > #map-hint'],
  ['present.css', '#map-wrap:has(> #present-qr:not([hidden])) > .present-card', '#map-wrap.zm-sf-qr:not(#zm-pad) > .present-card'],
  ['sections.css', 'body:has(> .menu-pop) #toast-root', 'body.zm-sf-menu #toast-root'],
  ['shell.css', '#map-wrap:has(> .zm-gamedate:not([hidden])) > .tb-clock-float', '#map-wrap.zm-sf-gamedate:not(.zm-pad) > .tb-clock-float'],
  ['shell.css', 'body.offline #map-wrap:has(> .zm-gamedate:not([hidden])) > .tb-clock-float', 'body.offline #map-wrap.zm-sf-gamedate:not(.zm-pad) > .tb-clock-float'],
  ['textsize.css', ':root[data-ui-scale]:has(> body.zm-printing)', ':root[data-ui-scale].zm-sf-print:not(zm-pad)'],
  ['units.css', '#workspace:has(> #right-panel:not([hidden])) #map-wrap > .zm-pickbar', '#workspace.zm-sf-right:not(#zm-pad) #map-wrap > .zm-pickbar'],
];

test('SPEC-v33 3.1: her cevrilen kural CSS\'te ve ozgullugu eskisiyle ayni', () => {
  assert.deepEqual(specificity('body:has(#screen-app:not([hidden])) #toast-root'), [2, 1, 1]);
  assert.deepEqual(specificity(':root[data-ui-scale]:has(> body.zm-printing)'), [0, 3, 1]);
  for (const [file, oldSel, newSel] of MAP) {
    assert.deepEqual(specificity(newSel), specificity(oldSel), `${file}: ${newSel}`);
    const all = selectors(readCss(file)).flatMap(splitTop);
    assert.ok(all.includes(newSel), `${file}: yeni secici yok: ${newSel}`);
    assert.ok(!all.includes(oldSel), `${file}: eski secici duruyor: ${oldSel}`);
  }
});

test('SPEC-v33 3.1: CSS\'teki her zm-sf-* sinifi shell-flags.js FLAGS tablosunda ve dogru capada', async () => {
  const { FLAGS } = await import('../../public/js/shell-flags.js');
  const byCls = new Map(FLAGS.map((f) => [f.cls, f]));
  const anchorKey = { body: 'body', html: 'root', ':root': 'root', '#workspace': 'workspace', '#map-wrap': 'map-wrap', '#map': 'map' };
  let seen = 0;
  for (const f of cssFiles) {
    for (const one of selectors(readCss(f)).flatMap(splitTop)) {
      const re = /(body|:root(?:\[[^\]]*\])?|#workspace|#map-wrap|#map)((?:\.[\w-]+|:not\([^()]*\))*)/g;
      let m;
      while ((m = re.exec(one))) {
        for (const cls of m[2].match(/\.zm-sf-[\w-]+/g) || []) {
          const flag = byCls.get(cls.slice(1));
          assert.ok(flag, `${f}: tanimsiz bayrak ${cls}`);
          const key = anchorKey[m[1].replace(/\[.*$/, '')];
          assert.ok(flag.on.includes(key), `${f}: ${cls} ${m[1]} capasinda konmuyor`);
          seen++;
        }
      }
      if (/zm-sf-/.test(one)) assert.ok(/(body|:root|#workspace|#map-wrap|#map)[^ ]*\.zm-sf-/.test(one), `${f}: zm-sf- capa disinda: ${one}`);
    }
  }
  assert.ok(seen >= MAP.length, `en az ${MAP.length} kullanim, bulunan ${seen}`);
});

test('SPEC-v33 3.1: shell-flags uygulamanin acilisinda kurulur', () => {
  const app = fs.readFileSync(new URL('public/js/main-app.js', ROOT), 'utf8');
  assert.match(app, /import \{[^}]*installShellFlags[^}]*\} from '\.\/shell-flags\.js'/);
  const boot = app.slice(app.indexOf('export function boot()'));
  assert.match(boot.slice(0, boot.indexOf('\n}')), /installShellFlags\(\)/);
});
