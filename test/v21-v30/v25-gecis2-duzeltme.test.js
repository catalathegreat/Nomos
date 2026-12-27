// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v25 dogrulamasi, gecis 2 duzeltmeleri
// (docs/denetim/v25-2026-11-26/DUZELTME.md). K2: kalabalikta seviye rozetleri cakisma cozumune girer, rozet yazi tipi ve
// kisaltmalari okunur, bolme araligi rozeti sigdirir. Gercek tarayici olcusu: duzeltme kaydindaki once/sonra tablosu.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ROOT } from '../yardimcilar/v25-komutanlik-ortak.js';

const R = await import('../../public/js/render.js');
const { ECHELONS } = await import('../../shared/schema.js');
const SD = await import('../../public/js/split-dialog.js');

const rect = (left, top, w, h) => ({ left, top, right: left + w, bottom: top + h });
const cand = (name, owner, r, fixed = false) => ({ node: { name }, owner, rect: r, fixed });

test('K2: cakisma yerlesimi; sabit engel hep kalir, sonra gelen cakisan rozet ve ad soner, ayni ogenin parcalari birbirini sondurmez', () => {
  const A = rect(0, 44, 36, 36); // ustteki ikon
  const B = rect(0, 88, 36, 36); // 44 px alttaki komsu (eski bolme araligi)
  const out = R.placeCollisions([
    cand('ikonA', 'a', A, true),
    cand('ikonB', 'b', B, true),
    cand('komutanlikRozetiB', 'b', rect(39, 109, 30, 13), true),
    cand('rozetA', 'a', rect(5, 32, 26, 14)), // A'nin ustunde, kendi ikonuna deger: kalir
    cand('rozetB', 'b', rect(5, 76, 26, 14)), // B'nin ustunde, A'nin govdesine biner: soner
    cand('adA', 'a', rect(-10, 81, 56, 16)), // A'nin adi B'nin ikonuna biner: soner
    cand('adC', 'c', rect(40, 110, 50, 16)), // komutanlik rozetinin ustune binerdi: soner
    cand('ekranDisi', 'd', null),
  ]);
  const hidden = out.hide.filter(([, on]) => on).map(([n]) => n.name).sort();
  assert.deepEqual(hidden, ['adA', 'adC', 'rozetB']);
  assert.equal(out.hide.length, 8, 'her aday bir kez yazilir (geri gelen rozetin sinifi kalkar)');
});

test('K2: rozet sirasi; once komutanliklar, sonra buyuk seviyeden kucuge, esitlikte ustteki katman once', () => {
  const e = (id, echelon, command = null) => ({ item: { id, type: 'marker', icon: { echelon }, ...(command ? { command } : {}) } });
  const order = R.badgeQueue([e('takim1', 'platoon'), e('alay1', 'regiment'), e('tumen', 'division', { level: 'division' }), e('takim2', 'platoon'), e('yok', undefined)]);
  assert.deepEqual(order.map((x) => x.item.id), ['tumen', 'alay1', 'takim1', 'takim2', 'yok']);
});

test('K2: rozet yazi tipi orantili (tek aralikli yazida kucuk l buyuk L gibi okunuyordu: "ALay"); kisaltmalar Turkce harfli', () => {
  const css = fs.readFileSync(new URL('public/css/icons-io.css', ROOT), 'utf8');
  const rule = /\.zm-ic-ech \{[^}]*\}/.exec(css)[0];
  assert.match(rule, /font: 700 var\(--zm-ech-fs, 10px\) \/ 1 var\(--zm-font/);
  assert.ok(!/font-mono|monospace|Consolas/.test(rule), rule);
  const short = Object.fromEntries(ECHELONS.map((x) => [x.key, x.short]));
  assert.equal(short.brigade, 'Tuğ', 'Tugay ğ ile');
  assert.equal(short.corps, 'Kol', 'Kolordu komutanlik rozetiyle ayni kok ("Kol.")');
  assert.equal(short.regiment, 'Alay');
  for (const x of ECHELONS) assert.ok(x.short.length <= 4 && !/[.]/.test(x.short), `${x.key}: ${x.short}`);
});

test('K2: bolme araligi onerisi ikonu, ustundeki rozeti ve bir payi sigdirir (altigen dizilimde dikey komsu 60 x sin 60)', () => {
  const ICON = 36;
  const BADGE = 10 + 2 + 2; // yazi, dolgu, kenar
  assert.ok(SD.SPREAD_PX * Math.sin(Math.PI / 3) >= ICON + BADGE, `SPREAD_PX ${SD.SPREAD_PX}`);
  assert.equal(SD.SPREAD_PX, 60);
});

test('gorsel (gecis 2): sol listede uzun ad dar kalip sozcuk sozcuk kirilmaz; yongalar sigmazsa alt satira, saga gecer; liste rozeti haritadakiyle ayni yazi', () => {
  const css = fs.readFileSync(new URL('public/css/sections.css', ROOT), 'utf8');
  const row = /#left-panel \.item-row \{[^}]*\}/.exec(css)[0];
  assert.match(row, /flex-wrap: wrap/);
  assert.match(row, /justify-content: flex-end/);
  const title = /#left-panel \.item-title \{[^}]*\}/.exec(css)[0];
  assert.match(title, /flex: 1 1 10em/);
  assert.match(title, /overflow-wrap: break-word/);
  assert.ok(!/anywhere/.test(title), 'anywhere en dar icerik boyunu tek harfe indiriyordu');
  const ech = /\n\.ech \{[^}]*\}/.exec(css)[0];
  assert.ok(!/font-mono|monospace/.test(ech), ech);
});

test('duman s15 (gecis 2): dil degisimi sayfayi yenilerken kesilen kisayol dagiticisi yuklemesi konsola hata basmaz; sayfa kalirken basar', async () => {
  const S = await import('../../public/js/shortcuts.js');
  const seen = [];
  const was = console.error;
  console.error = (...a) => seen.push(a.join(' '));
  try {
    globalThis.__nomosLeaving = true;
    assert.equal(S.shortcutLoadFailed(new TypeError('Load failed')), false);
    assert.equal(seen.length, 0);
    globalThis.__nomosLeaving = false;
    assert.equal(S.shortcutLoadFailed(new TypeError('boom')), true);
    assert.equal(seen.length, 1);
  } finally { console.error = was; globalThis.__nomosLeaving = false; }
  const src = fs.readFileSync(new URL('public/js/shortcuts.js', ROOT), 'utf8');
  assert.match(src, /import\('\.\/shortcut-keys\.js'\)\.then\(\(m\) => m\.startShortcuts\(c\)\)\.catch\(shortcutLoadFailed\)/);
});

test('coklu panel (gecis 2): birimi olmayan iki komutanlikta Birlestir nedeni dogru; neden metni dugmede kalir, tus ipucu kirilmaz', async () => {
  const UA = await import('../../public/js/unit-actions.js');
  const cmd = (id) => ({ id, type: 'marker', factionId: 'f1', command: { level: 'division' }, forces: [] });
  const unit = (id, n) => ({ id, type: 'marker', factionId: 'f1', forces: [{ typeId: 't', count: n }] });
  assert.deepEqual(UA.mergeCandidates([cmd('c1'), cmd('c2')]).problem, { tr: 'Seçilenlerin hiçbirinde birim yok', en: 'None of the selected has any troops' });
  assert.equal(UA.mergeCandidates([unit('a', 5)]).problem.tr, 'Birleştirmek için en az iki birlik seçin', 'tek birlik: 4.7 metni');
  assert.equal(UA.mergeCandidates([cmd('c1'), unit('a', 5)]).problem, null);
  const css = fs.readFileSync(new URL('public/css/units.css', ROOT), 'utf8');
  assert.match(css, /\.zm-unit-btn\.btn\.sm \{ height: auto; \}/, '.btn.sm sabit yuksekligi neden metnini dugmeden tasiriyordu');
  assert.match(css, /\.zm-unit-btn \.zm-msel-kbd \{[^}]*white-space: nowrap;[^}]*\}/);
  assert.ok(css.includes('  .zm-unit-side:not(.open) { display: none; }\n  .zm-msel-bulk .btn { min-height: 44px; }\n}'), 'telefonda Oteki toplu eylemler 44 px');
});

test('EN metin (gecis 2): birim sayisi "strength" degil "troops"', () => {
  const files = ['public/js/split-dialog.js', 'public/js/merge-dialog.js', 'public/js/panels/multisel-panel.js'];
  const src = files.map((f) => fs.readFileSync(new URL(f, ROOT), 'utf8')).join('\n');
  for (const bad of ["'{n} strength'", 'strength per part', 'Each (strength)', 'Total {n} strength', 'remaining {n} strength', 'keeps {m} strength', "'Strength per part'"]) {
    assert.ok(!src.includes(bad), bad);
  }
  assert.ok(src.includes("'Each (troops)'") && src.includes("'{n} troops per part'"));
});

test('agac (gecis 2): komutanlik adi tek satirda erken kesilmez; iki satira kirilir, ancak sonra kesilir', () => {
  const css = fs.readFileSync(new URL('public/css/command.css', ROOT), 'utf8');
  const rule = /\n\.cmd-name \{[^}]*\}/.exec(css)[0];
  assert.ok(!/white-space: nowrap/.test(rule), rule);
  assert.match(rule, /-webkit-line-clamp: 2/);
  assert.match(rule, /line-clamp: 2/);
  assert.match(rule, /overflow-wrap: break-word/);
});
