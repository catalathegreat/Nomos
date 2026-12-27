// v49 kol H, Z-10 ve Y-6: komutanligi olmayan taraf satirinda sayi yazmaz, taraf adi sozcuk ortasindan bolunmez; yarim cizimi bitiren
// basili Backspace secili birligin silme sorusuna gecmez. Kurgusal Model BM kriz haritasi, zararsiz egitim yazilimi.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ROOT, ctx, sampleItems, setWorld, treeHost } from '../yardimcilar/v25-komutanlik-ortak.js';

const T = await import('../../public/js/panels/command-tree.js');
const row = (key) => treeHost.querySelectorAll('.cmd-row').find((n) => n.dataset.key === key);
before(() => { setWorld(); T.initCommandTree(ctx()); });

test('Z-10: komutanligi olmayan tarafta "0 komutanlik, 0 bagli" yazmaz; olanda sayi ve sozcugu birlikte kalir', () => {
  setWorld({ items: sampleItems().map(({ command, commandId, ...it }) => (it.factionId === 'f_red' ? it : { ...it, ...(command ? { command } : {}), ...(commandId ? { commandId } : {}) })) });
  T.drawTreeNow();
  const red = row('party:f_red');
  assert.equal(red.querySelector('.cmd-count'), null);
  assert.doesNotMatch(red.getAttribute('title'), /0 komutanlık/);
  const blue = row('party:f_blue').querySelector('.cmd-count');
  assert.equal(blue.textContent, '2 komutanlık, 3 bağlı');
  assert.deepEqual(blue.querySelectorAll('.cmd-part').map((n) => n.textContent), ['2 komutanlık, ', '3 bağlı'].map((x) => x.trim()));
});

test('Z-10: yer daralinca sayi ve seviye adin altina iner, ad iki satira kirilabilir (olcu duman s64te, 290 px panelde)', () => {
  const css = fs.readFileSync(new URL('public/css/command.css', ROOT), 'utf8');
  const rule = (re) => re.exec(css)[0];
  assert.match(rule(/\n\.cmd-lead \{[^}]*\}/), /flex-wrap: wrap;[^}]*min-width: 0;/);
  assert.match(css, /\.cmd-cmd > \.cmd-lead > \.cmd-name \{ flex-basis: min-content; \}/);
  assert.match(css, /\.cmd-part \{ white-space: nowrap; \}/);
  assert.match(rule(/\n\.cmd-name \{[^}]*\}/), /white-space: normal[\s\S]*line-clamp: 2/);
  for (const [key, beside] of [['party:f_blue', 'cmd-count'], ['cmd:ordu', 'cmd-level']]) {
    const lead = row(key).querySelector('.cmd-lead');
    assert.deepEqual(lead.children.map((n) => n.className.split(' ')[0]), ['cmd-name', beside], key);
  }
});
