// v34 telefon girisi: devam karti yokken kartlar alt alta dizilince (telefon) Katil karti once gelir. Kurgusal Model BM
// kriz haritasi oyunu; zararsiz arayuz testi. Neden: telefonda Yeni oturum formu Katil formunu ilk ekranin altina
// itiyordu (390x844'te Katil dugmesi 1290 px'te); kodla katilan delege once kaydirmak zorundaydi.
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
const { landingCardOrder, LANDING_STACK_QUERY } = await import('../../public/js/shell.js');

test('v34: alt alta dizilince Katil once, masaustunde sira degismez', () => {
  assert.deepEqual(landingCardOrder({ stacked: true }), ['join', 'create']);
  assert.deepEqual(landingCardOrder({ stacked: false }), ['create', 'join']);
  assert.deepEqual(landingCardOrder(), ['create', 'join']);
});

test('v34: sorgu, kartlari tek sutuna indiren CSS kirilimiyla ayni', () => {
  const css = read('public/css/base.css');
  const m = /max-width:\s*(\d+)px/.exec(LANDING_STACK_QUERY);
  assert.ok(m, 'sorgu bir max-width tasir');
  // .landing-cards { grid-template-columns: 1fr; } kuralini iceren @media blogunun esigi
  const idx = css.indexOf('.landing-cards { grid-template-columns: 1fr; }');
  assert.ok(idx > 0, 'tek sutun kurali var');
  const before = css.slice(0, idx);
  const at = before.lastIndexOf('@media');
  const media = before.slice(at, before.indexOf('{', at));
  // arada blok kapanmamis olmali: @media blogunun icinde
  const between = before.slice(at);
  let depth = 0;
  for (const ch of between) { if (ch === '{') depth++; else if (ch === '}') depth--; }
  assert.equal(depth, 1, 'kural @media blogunun icinde');
  assert.match(media, new RegExp(`max-width:\\s*${m[1]}px`), `CSS kirilimi ${media} sorguyla ayni olmali`);
});

test('v34: giris ekrani kart sirasini landingCardOrder ve matchMedia ile secer; devam kartli sekmeli hal ayni', () => {
  const src = read('public/js/main-landing.js');
  assert.match(src, /const cards = recent \? tabbedCards\(prefill\) : stackedCards\(prefill\);/);
  const fn = src.slice(src.indexOf('function stackedCards('), src.indexOf('export function renderLanding('));
  assert.match(fn, /window\.matchMedia\(LANDING_STACK_QUERY\)\.matches/);
  assert.match(fn, /landingCardOrder\(\{ stacked \}\)/);
  // eski tarayicida (matchMedia yok) masaustu sirasi
  assert.match(fn, /let stacked = false;\s*\n\s*try \{/);
});

test('v34: telefonda ve dokunmatikte giris radari durgun; masaustu canlandirmasi ve hareket azaltma korunur', () => {
  const css = read('public/css/base.css');
  const at = css.indexOf('@media (max-width: 720px), (hover: none) and (pointer: coarse) {\n  .radar-sweep'); // ayni kosul v49 D-6'da dokunma olculerinde de var
  assert.ok(at > 0, 'telefon/dokunmatik blogu var');
  const block = css.slice(at, css.indexOf('\n}', at));
  assert.match(block, /\.radar-sweep, \.blip \{ animation: none; \}/);
  assert.match(block, /\.blip \{ opacity: 0\.6; \}/);
  // temel kuralin ARDINDAN gelmeli (ayni ozgulluk: sonraki kazanir)
  assert.ok(at > css.indexOf('.radar-sweep { position: absolute;'), 'temel radar kuralindan sonra');
  assert.match(css, /\.radar-sweep \{[^}]*animation: spin 8s linear infinite;/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\n  \.radar-sweep, \.blip,/);
});
