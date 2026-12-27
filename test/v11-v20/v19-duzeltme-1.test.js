// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). v19 duzeltici 1. gecis: tarayici ve telefon
// bulgularinin kalici sozlesmeleri. U-5 (yenilenen sayfada iptal edilen indirme hata diye basilmaz), U-2 (dokunmatik
// ekranda yazi alanlari en az 16 px; iOS odakta yakinlastirmaz), U-3 (pencere tavanlari dvh yedekli), A-3 (bildirim
// ipucundaki dugme telefonda 44 px). Gercek motorlarda dogrulama: tools/duman s19 (--tarayici chromium|firefox|webkit).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import { mainAll } from '../yardimcilar/main-kaynak.js';

const ROOT = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});
const read = (rel) => fs.readFileSync(new URL(rel, ROOT), 'utf8').replace(/\r\n/g, '\n');

const listeners = {};
globalThis.addEventListener = (ev, fn) => { (listeners[ev] ||= []).push(fn); };
const fire = (ev, e = {}) => { for (const fn of listeners[ev] || []) fn({ type: ev, ...e }); };
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };

const leaving = await import('../../public/js/leaving.js');
const i18n = await import('../../shared/i18n.js');

test('U-5 pageLeaving: pagehide ve uygulamanin kendi yenilemesi isaret koyar; geri-ileri onbellekten donus kaldirir', () => {
  assert.equal(leaving.pageLeaving(), false);
  fire('pagehide');
  assert.equal(leaving.pageLeaving(), true);
  fire('pageshow', { persisted: false });
  assert.equal(leaving.pageLeaving(), true, 'yeni yukleme degil, ayni sayfa: isaret kalir');
  fire('pageshow', { persisted: true });
  assert.equal(leaving.pageLeaving(), false, 'bfcache donusu');
  leaving.markLeaving();
  assert.equal(leaving.pageLeaving(), true);
  globalThis.__nomosLeaving = false;
  // Firefox indirmeyi pagehide'dan once keser: beforeunload da isaret koyar; gezinme iptal edilirse sure dolunca kalkar
  const timers = [];
  const realSet = globalThis.setTimeout;
  globalThis.setTimeout = (fn, ms) => { timers.push({ fn, ms }); return timers.length; };
  try {
    fire('beforeunload');
    assert.equal(leaving.pageLeaving(), true, 'beforeunload');
    assert.equal(timers.at(-1).ms, leaving.LEAVE_GRACE_MS);
    timers.at(-1).fn();
    assert.equal(leaving.pageLeaving(), false, 'iptal edilen gezinme: isaret kalkar');
  } finally {
    globalThis.setTimeout = realSet;
  }
  // dil degisimi yenilemesi (shared/i18n.js setLang) isareti yenilemeden ONCE koyar
  let reloadedWhileLeaving = null;
  globalThis.location = { reload: () => { reloadedWhileLeaving = leaving.pageLeaving(); } };
  try {
    i18n.setLang('en');
    assert.equal(reloadedWhileLeaving, true);
  } finally {
    delete globalThis.location;
    i18n.setLang('tr', { reload: false });
    globalThis.__nomosLeaving = false;
  }
});

test('U-5 yukleyiciler: ulke sinirlari, yerlesim yerleri ve oynatici yuklenemedi hatasini sayfa kapanirken basmaz', () => {
  const guard = /catch(?: \(e\)|\(\(e\) =>) \{\n(?:[^\n]*\n){0,2}\s*if \(pageLeaving\(\)\) return[^\n]*\n(?:[^\n]*\n){0,1}\s*console\.error\('\[(\w+)\]/;
  // v19: countries.js bolundu; yukleyici (load) ve ozgun ice aktarma blogu countries-core.js'te
  for (const [file, tag] of [['public/js/countries-core.js', 'countries'],['public/js/map.js', 'map'], ['public/js/roundplay-entry.js', 'oynatici']]) {
    const m = read(file).match(guard);
    assert.ok(m, `${file}: hata basilmadan once pageLeaving() sorulur`);
    assert.equal(m[1], tag);
    assert.match(read(file), /import \{ pageLeaving \} from '\.\/leaving\.js';/);
  }
  const main = mainAll(read); // v19: iki yenileme main-app.js'te; sayim butun bolme dosyalarinda
  assert.equal((main.match(/markLeaving\(\);\s*location\.reload\(\)/g) || []).length, 2, 'uygulamanin iki yenilemesi isaret koyar');
});

// CSS kurali: @media (pointer: coarse) blogu icinde secici ve bildirim
function coarseBlocks(css) {
  const out = [];
  const re = /@media[^{]*\(pointer: coarse\)[^{]*\{/g;
  let m;
  while ((m = re.exec(css))) {
    let depth = 1;
    let i = re.lastIndex;
    while (depth && i < css.length) { if (css[i] === '{') depth++; else if (css[i] === '}') depth--; i++; }
    out.push(css.slice(re.lastIndex, i - 1));
  }
  return out;
}

test('U-2 dokunmatik ekranda yazi alanlari en az 16 px; maximum-scale ve user-scalable kullanilmaz', () => {
  const blocks = coarseBlocks(read('public/css/base.css')).join('\n');
  const rule = blocks.match(/(input:not\(\[type=checkbox\]\)[^{]*)\{([^}]*)\}/);
  assert.ok(rule, 'base.css (pointer: coarse) icinde input/select/textarea kurali');
  for (const sel of ['select', 'textarea', ':not([type=radio])', ':not([type=range])']) assert.ok(rule[1].includes(sel), sel);
  assert.match(rule[2], /font-size: max\(16px, var\(--fs-body\)\) !important/);
  const html = read('public/index.html');
  const vp = html.match(/<meta name="viewport" content="([^"]*)"/);
  assert.ok(vp);
  assert.doesNotMatch(vp[1], /maximum-scale|user-scalable/);
});

test('U-3 pencere ve acilir kutu tavanlari 100vh ile birlikte 100dvh yedegi tasir (iOS gorunur alan)', () => {
  for (const file of ['public/css/base.css', 'public/css/map.css', 'public/css/icons-io.css', 'public/css/war.css', 'public/css/panels.css', 'public/css/qr.css']) {
    const css = read(file);
    const lines = css.split('\n');
    lines.forEach((ln, i) => {
      if (!/calc\(100vh/.test(ln) || /^\s*\/\*/.test(ln)) return;
      const near = `${ln}\n${lines[i + 1] || ''}\n${lines[i + 2] || ''}`;
      assert.match(near, /100dvh/, `${file}:${i + 1} 100vh tavaninin dvh yedegi yok`);
    });
  }
  assert.match(read('public/css/base.css'), /\.modal \{[^}]*max-height: calc\(100vh - 32px\);[^}]*max-height: calc\(100dvh - 32px\);/);
});
