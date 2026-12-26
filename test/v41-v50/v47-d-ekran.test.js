// Nomos: kurgusal Model BM kriz haritasi (zararsiz masa oyunu). SPEC-v47 D1-D3: telefonda 44 px, buyuk sayinin okunur hali, bildirimin yeri.
// Gercek tarayicida olcum: tools/duman s59.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import '../yardimcilar/v25-komutanlik-ortak.js'; // sahte DOM ve /shared/ yolu

const css = (f) => fs.readFileSync(new URL(`../public/css/${f}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const { bigCount, bigMoney, numEcho } = await import('../../public/js/num-echo.js');
const plain = (s) => s.replace(/\u00a0/g, ' ');

test('sayi ve tutar yazarken okunur: on binden itibaren; gecersiz yazida satir bos', () => {
  assert.deepEqual(['60000', '9999', '', 'abc', '1234567'].map(bigCount), ['60.000', '', '', '', '1.234.567']);
  const tl = bigMoney('₺');
  assert.deepEqual(['1200000000', '1,2 Mr', '60000', '500', '', 'abc', '-2500000'].map((x) => plain(tl(x))), ['= ₺1,2 Mr', '= ₺1,2 Mr', '= ₺60.000', '', '', '', '= -₺2,5 Mn']);
});

test('satir kutuyla birlikte oynar, betigin yazdigi degerde zmPaint ile yenilenir', () => {
  const on = {};
  const box = { value: '60000', addEventListener: (ev, fn) => { on[ev] = fn; } };
  const line = numEcho(box);
  assert.equal(line.textContent, '60.000');
  box.value = '70000'; on.input();
  assert.equal(line.textContent, '70.000');
  box.value = '5'; line.zmPaint();
  assert.equal(line.textContent, '');
});

test('stil: telefonda sag panel 44 px; 1264-1439 px arasinda genis pencere sagda durur, bildirim solda kalan yere sigar', () => {
  const s = css('sections.css');
  const phone = s.slice(s.indexOf('@media (max-width: 720px), (hover: none) and (pointer: coarse) {\n  #left-panel .item-row'));
  assert.match(phone, /#right-panel :is\(\.btn, \.chip-add, \.insp-status, summary\) \{ min-height: 44px; \}/);
  const right = phone.split('\n').filter((l) => /#right-panel|war-force/.test(l));
  assert.deepEqual(right.filter((l) => /\b40px/.test(l)), [], 'sag panelde 40 px kalmadi');
  const band = /@media \(min-width: 1264px\) and \(max-width: 1439px\) \{([\s\S]*?)\n\}/.exec(css('base.css'))[1];
  assert.match(band, /\.gov-modal[^{]*> \.modal-backdrop \{ padding-left: calc\(100vw - 916px\); \}/, 'ustune acilan pencere de ayni alanda ortalanir');
  assert.match(band, /#toast-root \{ max-width: calc\(100vw - 948px\); \}/);
  assert.equal(/top: 8px/.test(band), false, 'bildirim basligin ustune cikmaz');
});
