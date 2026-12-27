// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v32 duzeltme 4: bagimsiz arayuz dogrulamasi 3
// R1. Karargahli secici onizlemesi 208 px'e genisliyordu, ama secici cubugunun ilk sutunu 180 px kaliyordu: ad metni
// ("Naval mine · Army · Headquarters", "Deniz Ussu · Ordu · Karargah") 12 px'e kadar "Renk / Color" alanina biniyordu.
// Cubukta 28 px bos yer yok (1440 px'te alanlar 870 px'in 859'unu kullaniyor), sutun genisletilemez; karargah kutusu
// isaretlenince denetimler de yer degistirmemeli. Cozum: onizleme 180 px'te kalir, ad karargahliyken dort satira kadar
// kirilir (kutu 64 px, dort satir 62 px; cubugun yuksekligi degismez). Gercek tarayici olcusu: tmp-v32/benim/olc.py.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ROOT } from '../yardimcilar/v32-ortak.js';

const css = fs.readFileSync(new URL('public/css/icons-io.css', ROOT), 'utf8').replace(/\r\n/g, '\n');
const px = (re) => { const m = re.exec(css); assert.ok(m, String(re)); return Number(m[1]); };

test('v32 duzeltme 4 R1 kirmizi: karargahli onizleme cubugun ilk sutunundan genis degil', () => {
  const col = px(/\.zm-pick-bar \{[^}]*grid-template-columns: (\d+)px minmax\(0, 1fr\);/);
  const base = px(/\.zm-pick-preview \{[^}]*width: (\d+)px;/);
  const hq = /\.zm-pick-preview:has\(\.zm-ic-hq\) \{([^}]*)\}/.exec(css);
  const hqW = hq && /width: (\d+)px/.exec(hq[1]) ? Number(/width: (\d+)px/.exec(hq[1])[1]) : base;
  assert.ok(base <= col, `onizleme ${base} > sutun ${col}`);
  assert.ok(hqW <= col, `karargahli onizleme ${hqW} > sutun ${col}`);
});

test('v32 duzeltme 4 R1: karargahli onizlemede ad dort satira kadar kirilir, kutu 92 px kalir', () => {
  assert.match(css, /\.zm-pick-preview:has\(\.zm-ic-hq\) \.zm-pick-preview-label \{[^}]*-webkit-line-clamp: 4;/);
  assert.match(css, /\.zm-pick-preview-icon:has\(\.zm-ic-hq\) \{[^}]*width: 92px;/);
  assert.match(css, /\.zm-pick-preview-icon \{[^}]*height: 64px;/);
});

test('v32 duzeltme 4: onizleme adinda ayirici nokta onceki sozcuge bagli, tek basina satira dusmez', () => {
  const js = fs.readFileSync(new URL('public/js/icons.js', ROOT), 'utf8');
  assert.match(js, /previewLabel\.textContent = parts\.filter\(Boolean\)\.join\('\\u00a0· '\);/);
});
