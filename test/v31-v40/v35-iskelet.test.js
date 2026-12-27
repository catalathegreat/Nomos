// Nomos: kurgusal Model BM kriz haritasi. SPEC-v35 4.4: hukumet karti arayuzunun yeni dosyalari icin kaynak denetimi (baglam
// notu, em dash yok, her t( iki argumanli, satir sonlari, CSS sirasi ve tema belirtecleri, modul kaydi). Zararsiz egitim yazilimi testi.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import '../yardimcilar/v25-komutanlik-ortak.js'; // modul kaydi denetimi istemci modulunu yukler (sahte DOM)

const raw = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const JS = ['public/js/gov-model.js', 'public/js/gov-dialog.js', 'public/js/panels/gov-card.js'];
const CSS = 'public/css/gov.css';

test('yeni JS dosyalari: baglam notu, em dash yok, her t( iki argumanli, LF, "Parties" tek basina yok', () => {
  for (const f of JS) {
    const src = raw(f);
    assert.match(src.split('\n')[0], /^\/\/ Nomos: kurgusal Model BM kriz haritasi\. /, `${f} baglam notu`);
    assert.equal(src.includes('—'), false, `${f}: em dash`);
    assert.equal(src.includes('\r'), false, `${f}: LF`);
    let n = 0;
    for (const m of src.matchAll(/\bt\(\s*'((?:[^'\\]|\\.)*)'\s*([,)])/g)) { n++; assert.equal(m[2], ',', `${f}: tek dilli t('${m[1]}')`); }
    assert.equal(/\bt\(\s*`/.test(src), false, `${f}: t( ilk argumani duz dizgi`);
    assert.ok(n > 10, `${f}: t( cagrisi bulundu (${n})`);
    // siyasi partiler: EN "Political parties" ("Parties" taraflardir)
    assert.equal(/'Parties'/.test(src), false, `${f}: "Parties" taraflarin adidir`);
    // gorunur metinde "tur" ve "round" yok (v17-adlandirma butun kaynagi ayrica tarar)
    const TR_TUR = /(^|[^\p{L}])[Tt]ur(lar)?(ı|u|ın|un|a|da|dan|daki|la|ıyla|uyla|ının|unun|ına|una|ında|unda|ından|undan|ını|unu|lu|suz)?(?![\p{L}])/u;
    // t('tr', 'en') ve t('tr', "en's") ciftleri
    const pairs = [...src.matchAll(/\bt\(\s*'((?:[^'\\]|\\.)*)'\s*,\s*(?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)")/g)];
    assert.ok(pairs.length > 10, `${f}: ${pairs.length} cift`);
    for (const m of pairs) {
      assert.equal(TR_TUR.test(m[1]), false, `${f}: "tur" sozcugu: ${m[1]}`);
      assert.equal(/\b[Rr]ounds?\b/.test(m[2] ?? m[3] ?? ''), false, `${f}: "round" sozcugu: ${m[2] ?? m[3]}`);
    }
  }
  assert.match(raw('public/js/gov-model.js'), /t\('Siyasi partiler', 'Political parties'\)/);
});

test('gov.css: baslik yorumu, em dash yok, LF, sabit renk yok, telefonda tam ekran ve 40 px', () => {
  const src = raw(CSS);
  assert.match(src.split('\n')[0], /^\/\* Nomos: kurgusal Model BM kriz haritasi\. /);
  assert.equal(src.includes('—'), false);
  assert.equal(src.includes('\r'), false);
  const css = src.replace(/\/\*[\s\S]*?\*\//g, '');
  assert.deepEqual(css.match(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/gi) || [], [], 'yalniz tema belirtecleri');
  assert.equal(/gradient\(|url\(/.test(css), false);
  const phone = css.slice(css.indexOf('@media (max-width: 720px)'));
  assert.match(phone, /\.modal\.gov-modal, \.modal\.gov-modal\.wide \{[^}]*width: 100%;[^}]*height: 100dvh;/);
  assert.match(phone, /\.gov-lvl \{ min-height: 44px; \}/); // SPEC-v37 3.6: 44 px dokunma
  assert.match(phone, /\.gov-tab \{ min-height: 44px; \}/);
  assert.match(css, /\.gov-tabs \{[^}]*overflow-x: auto;/, 'sekme listesi yatay kayar');
});

test('index.html: gov.css party-tools.css ile print.css arasinda, print.css sonda', () => {
  const html = raw('public/index.html');
  const at = (f) => html.indexOf(`<link rel="stylesheet" href="/css/${f}">`);
  assert.ok(at('party-tools.css') > 0 && at('gov.css') > at('party-tools.css') && at('print.css') > at('gov.css'));
  assert.equal(html.match(/gov\.css/g).length, 1);
  assert.ok(html.lastIndexOf('/css/') === html.indexOf('/css/print.css'), 'print.css son stil dosyasi');
});

test('satir sonlari korunur: inspector.js ve main-panels.js CRLF; modul kaydi ve baglamsiz init', async () => {
  for (const f of ['public/js/panels/inspector.js', 'public/js/main-panels.js']) {
    const lines = raw(f).split('\n');
    assert.ok(lines.slice(0, -1).every((l) => l.endsWith('\r')), `${f} CRLF`);
  }
  assert.match(raw('public/js/main-panels.js'), /\{ key: 'gov-dialog', path: '\.\/gov-names\.js', fn: 'initGovNames', label: \['Ülke durumu', 'Country status'\] \},/);
  // SPEC-v44 3.4: girista yalniz adlar iner; pencere ilk acilista
  const small = await import('../../public/js/gov-names.js');
  assert.doesNotThrow(() => small.initGovNames({}));
  const mod = await import('../../public/js/gov-dialog.js');
  assert.doesNotThrow(() => mod.initGovDialog({}));
  assert.doesNotThrow(() => mod.initGovDialog());
  // inspector yalniz ozet bolumunu cagirir: kart penceresi ve model dogrudan iceri alinmaz
  const insp = raw('public/js/panels/inspector.js');
  assert.match(insp, /import \{ govSection, govSig, govAudience \} from '\.\/gov-card\.js';/);
  assert.equal(/gov-dialog|gov-model/.test(insp), false);
});
