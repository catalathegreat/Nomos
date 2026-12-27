// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi), sayilar oyun verisidir. v49 F-1: adet kutulari (birlik, hava grubu, sorti,
// esir, bolme) binlik ayracli yazimi dogru okur; "60.000" 60, "1.200.000" 1 okunuyordu.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import '../yardimcilar/v25-komutanlik-ortak.js';
import { fire } from '../yardimcilar/v18-panel-sahte-dom.js';
const { setLang } = await import('../../shared/i18n.js');
const { parseCount } = await import('../../public/js/gov-model.js');
const { bigCount, countBox } = await import('../../public/js/num-echo.js');
const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('okuma: iki ayirici da binlik; duz, bosluklu ve ondalik yazim; sayi olmayan null', () => {
  for (const lang of ['tr', 'en']) {
    setLang(lang, { reload: false });
    const want = { '60.000': 60000, '60,000': 60000, '1.200.000': 1200000, '1,200,000': 1200000, '1 200': 1200, 60000: 60000, 0: 0, 7: 7, ' 12 ': 12, '12,5': 12.5, '12.5': 12.5, '0.125': 0.125 };
    for (const [s, n] of Object.entries(want)) assert.equal(parseCount(s), n, `${lang} ${s}`);
    for (const s of ['', ' ', 'abc', '1.2.3', '12-3', null, undefined]) assert.equal(parseCount(s), null, `${lang} ${s}`);
  }
  setLang('tr', { reload: false });
});

test('kutu: telefonda rakam klavyesi, oklar birer artirir, sinirda durur; altindaki yazi yinelemez', () => {
  const box = countBox('input.input', { min: '0', max: '1201', value: '1.199', dataset: { field: 'x' } });
  box.dispatchEvent = (e) => fire(box, e.type);
  assert.deepEqual([box.getAttribute('type'), box.getAttribute('inputmode')], ['text', 'numeric']);
  let n = 0;
  box.addEventListener('change', () => { n++; });
  const ok = (key, o = {}) => { const e = { key, preventDefault() { this.defaultPrevented = true; }, ...o }; fire(box, 'keydown', e); };
  box.value = '1.199';
  ok('ArrowUp');
  assert.equal(box.value, '1200');
  ok('ArrowUp'); ok('ArrowUp');
  assert.deepEqual([box.value, n], ['1201', 2], 'sinirda durur ve bos yere gondermez');
  ok('ArrowUp', { shiftKey: true });
  assert.equal(box.value, '1201', 'Shift ile ok pencerenin kendi kisayolu');
  box.value = '0';
  ok('ArrowDown');
  assert.equal(box.value, '0');
  assert.deepEqual(['60000', '60,000', '60.000', '60', 'x'].map(bigCount), ['60.000', '60.000', '', '', '']);
});

test('binlik yazilabilen hicbir adet kutusu type="number" degil', () => {
  const left = [];
  for (const p of ['battle.js', 'split-dialog.js', 'prisoners-ui.js', 'panels/war.js', 'panels/forces.js', 'panels/inspector.js']) {
    for (const m of read(`public/js/${p}`).matchAll(/type: 'number'[^\n]*/g)) left.push(m[0]);
  }
  // kalanlar binlik olamaz: adim ve salvo sayisi, kaydirici esi, gemi basina ucak (en cok 200), yuzde, enlem ve boylam
  for (const s of left) assert.match(s, /MAX_ROUNDS|STRIKE_SALVOS_MAX|slider\.min|AIR_WING_MAX_LIMIT|max: '100'|String\(step\)/, s);
  assert.match(read('public/js/panels/forces.js'), /step: 1 \}\);\n  count\.classList/);
});

test('baglanti yokken sayi kutusu kapanir (kuyruga girmez), yazi kutusu acik kalir', async () => {
  const { offlineKeepsEnabled } = await import('../../public/js/panels/inspector.js');
  const { el } = await import('../../public/js/ui.js');
  assert.equal(!!offlineKeepsEnabled(countBox('input.input')), false);
  assert.equal(!!offlineKeepsEnabled(Object.assign(el('input', { type: 'text', inputmode: 'decimal' }), { type: 'text' })), false);
  assert.equal(!!offlineKeepsEnabled(Object.assign(el('input', { type: 'text' }), { type: 'text' })), true);
});
