// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v28 5-7: denetcinin sabit bolum sirasi ve
// baslikta "Adi degistir"; komutanlik paneli ile agac satir menusunun ad birligi; coklu panelin "Daha fazla" adlari; ad birligi
// (Kimler gorebilir?, Katman gibi, EN troops, Bagi kaldir); yalniz simgeli dugmelerde ipucu ve aria-label (ad + kisayol).
// Denetcinin tam cizimi ulke modullerini ister: sira ve kalem kaynaktan, davranisi duman s30 (kalem adimi) ve ekran goruntusu sinar.
// Komutanlik bolumu sahte DOM'da gercek modulle cizilir (v25-komutanlik-ortak.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { FakeEl } from '../yardimcilar/v18-panel-sahte-dom.js';
import { setWorld, store } from '../yardimcilar/v25-komutanlik-ortak.js';

const read = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const CP = await import('../../public/js/panels/command-panel.js');

function body(src, name) {
  const at = src.indexOf(`function ${name}(`);
  return src.slice(at, src.indexOf('\n}\n', at));
}

test('5.1: masada bolum sirasi sabit: kimlik, sayilar, durum, komutanlik, birlikler, ekonomi (v35), gorunurluk, ad ve gorunum, savas, diger, eylemler', () => {
  const b = body(read('public/js/panels/inspector.js'), 'buildItem');
  const at = (re) => { const m = b.search(re); assert.ok(m > 0, String(re)); return m; };
  const seq = [
    at(/frag\.append\(header\(/),
    at(/frag\.append\(statsBar\)/),
    at(/frag\.append\(ui\.el\('div\.insp-status-sec'/),
    at(/if \(command\) frag\.append\(command\)/),
    at(/if \(forces\) frag\.append\(forces\)/),
    at(/if \(economy\) frag\.append\(economy\)/), // SPEC-v35 4.3: ekonomik tesis birliklerden sonra, gorunurlukten once
    at(/frag\.append\(visibilityBlock\(/),
    at(/if \(look && !lookFirst && !state\) frag\.append\(look\)/), // SPEC-v46 3.5: haritada dogan devlet ulke panelinin sirasini izler
    at(/if \(warState\) frag\.append\(warState\)/),
    at(/if \(det\) frag\.append\(det\)/),
    at(/frag\.append\(actions\)/),
  ];
  assert.deepEqual(seq, [...seq].sort((x, y) => x - y), 'sira');
  // masada "Ad ve gorunum" birligi olan ve olmayan ikonda ayni yerde; yalniz duzenleme izni olan delegede bugunku gibi ustte (8.14)
  assert.match(b, /const lookFirst = ed && !model\.fullAdmin && !statsBar;/);
});

test('5.2: baslikta "Adi degistir" kalem dugmesi; yalniz duzenlenebilir panelde; ad kutusunu acar ve odaklar', () => {
  const src = read('public/js/panels/inspector.js');
  const head = body(src, 'header');
  assert.match(head, /button\.icon-btn\.insp-rename/);
  assert.match(head, /title: t\('Adı değiştir', 'Rename'\), 'aria-label': t\('Adı değiştir', 'Rename'\)/);
  assert.match(head, /h2\.insp-title/, 'baslik sinifi korunur (duman, testler)');
  const b = body(src, 'buildItem');
  assert.match(b, /rename: adminEd \? \(\) => revealInInspector\('name'\) : null/, 'yalniz masa (delege paneli degismez, 8.14)');
  // revealInInspector('name') kapali "Ad ve gorunum" kartini acar ve kutuya odak verir (bugunku yol)
  const rv = body(src, 'revealInInspector');
  assert.match(rv, /if \(card && !card\.open\) card\.open = true;/);
  assert.match(rv, /target\.focus\(\);/);
});

const h = {
  fieldRow: (text, node) => { const n = new FakeEl('div'); n.append(text, ': ', node); return n; },
  readRow: (text, v) => { const n = new FakeEl('div'); n.append(`${text}: `, v instanceof FakeEl ? v : String(v)); return n; },
  selectControl: (name, options, value) => { const n = new FakeEl('select'); n.dataset.field = name; n.value = value; n.opts = options; return n; },
  sendItem: () => {},
};

test('5.3, 6: komutanlik paneli agacla ayni adlar; pencere ya da kip acanlar uc noktali; "Ayir" yerine "Bagi kaldir"; EN troops', () => {
  setWorld();
  const sec = CP.commandSection('kol', h);
  const label = (root, f) => (root.querySelector(`[data-field="${f}"]`) || {}).textContent;
  assert.equal(label(sec, 'command.attachUnits'), 'Birlik bağla…');
  assert.equal(label(sec, 'command.mergeBack'), 'Geri birleştir…');
  assert.equal(label(sec, 'command.placeUnder'), 'Alt komutanlık koy…');
  assert.equal(label(sec, 'command.dissolve'), 'Komutanlığı kaldır…');
  const unit = CP.commandSection('a1', h);
  assert.equal(label(unit, 'command.detach'), 'Bağı kaldır');
  const member = sec.querySelector('[data-field="detach.a1"]');
  assert.equal(member.getAttribute('title'), 'Bağı kaldır');
  assert.equal(member.getAttribute('aria-label'), 'Alfa 10: bağı kaldır');
  const tree = read('public/js/panels/command-tree.js');
  for (const x of ['Birlik bağla…', 'Geri birleştir…', 'Alt komutanlık koy…', 'Komutanlığı kaldır…', 'Bağı kaldır', 'Komutanlık koy…']) assert.ok(tree.includes(`'${x}'`), x);
  assert.equal(/t\('Ayır', 'Detach'\)/.test(tree + read('public/js/panels/command-panel.js')), false, 'Ayir kalmadi');
  assert.equal(/in total/.test(read('public/js/panels/command-panel.js')), false, 'EN troops');
  store.select(null);
});

test('5.4, 6: coklu panel "Daha fazla" adlari; gorunurluk basligi ve secenegi her yerde ayni; EN birim sayisi troops', () => {
  const ms = read('public/js/panels/multisel-panel.js');
  assert.match(ms, /t\('Daha fazla birlik eylemi', 'More unit actions'\)/);
  assert.match(ms, /t\('Daha fazla toplu eylem', 'More bulk actions'\)/);
  assert.equal(/Öteki birlik eylemleri|Öteki toplu eylemler|Katmanınki'/.test(ms), false);
  assert.match(ms, /\['inherit', t\('Katman gibi', 'Same as layer'\)\]/);
  for (const f of ['public/js/panels/multisel-panel.js', 'public/js/contextmenu.js', 'public/js/panels/inspector.js', 'public/js/panels/layers.js', 'public/js/command-dialog.js', 'public/js/merge-dialog.js', 'public/js/panels/party-place.js']) {
    assert.equal(/t\('Kimler görebilir', |Who can see it\?|Kim görecek/.test(read(f)), false, f);
  }
  // birlesim: gizleme ayari birlestirme penceresinde de forces.js'teki cumle ve yon (SPEC-v28 6)
  const merge = read('public/js/merge-dialog.js');
  assert.match(merge, /t\('Birlik listesini delegelerden gizle', 'Hide the unit list from delegates'\)/);
  assert.equal(/gizli kalsın|Kimler görecek/.test(merge + read('public/js/panels/party-place.js')), false);
  const forces = read('public/js/panels/forces.js');
  assert.equal(/t\('(\{n\} )?birim', [^)]*units'/.test(forces), false, 'forces EN units');
  assert.match(forces, /t\('birim', stats\.count === 1 \? 'troop' : 'troops'\)/);
});

test('7: yalniz simgeli dugmelerde title ve aria-label ad + kisayol', () => {
  const ms = read('public/js/panels/multisel-panel.js');
  assert.match(ms, /'aria-label': text\.length > 1 \? null : \(hint \? `\$\{title\} \(\$\{hint\}\)` : title\)/);
  assert.match(ms, /'aria-label': t\('Daha fazla birlik eylemi', 'More unit actions'\), title: t\('Daha fazla birlik eylemi', 'More unit actions'\)/);
  const tree = read('public/js/panels/command-tree.js');
  assert.match(tree, /button\.icon-btn\.cmd-more', \{[^}]*title: /);
  const app = read('public/js/main-app.js');
  assert.match(app, /button#left-toggle[\s\S]{0,80}title: t\('Sol paneli aç\/kapat', 'Show\/hide the left panel'\), 'aria-label': t\('Sol paneli aç\/kapat', 'Show\/hide the left panel'\)/);
  const top = read('public/js/main-topbar.js');
  assert.match(top, /button\.btn\.tb\.viewas-btn[^\n]*title: tip, 'aria-label': tip/);
  const map = read('public/js/map.js');
  assert.match(map, /zoomInTitle: t\('Yakınlaştır \(\+\)', 'Zoom in \(\+\)'\), zoomOutTitle: t\('Uzaklaştır \(-\)', 'Zoom out \(-\)'\)/);
});
