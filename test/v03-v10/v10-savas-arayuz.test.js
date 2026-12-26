// SPEC-v10 asama 2, Savas sekmesi (docs/denetim/arayuz-2026-11-09/asama2-savas.md): bolum sirasi ve varsayilan acikliklar,
// baslik ozetleri, "?" ipuclari, denge ayarlarinin bes alt basligi ve anahtarlari, zorunlu oyun dengesi beyani, Birlikler ozet
// seridi, "Taraflar ve iliskileri" basligi (v24). Kurgusal Model BM kriz oyunu; zararsiz arayuz duzeni. Cizim tarayicida denendi; burada kaynak sinanir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');

test('Savas: catismalar once, yalniz catismalar ve factionlar acik gelir; kayitli tercih korunur', () => {
  const panel = src('public/js/panels/war.js');
  assert.match(panel, /const SECTION_DEFAULTS = \{ battles: true, factions: true, intel: false, conditions: false, catalog: false, balance: false \};/);
  // kayitli tercih okunur (yalniz ilk acilis degisir)
  assert.match(panel, /out\[k\] = typeof v\[k\] === 'boolean' \? v\[k\] : def;/);
  assert.match(panel, /root\.append\(\.\.\.\(setupStage\(\) \? \[factions, battles\] : \[battles, factions\]\),\n    intelSection\(\), conditionsSection\(\), catalogSection\(use\), balanceSection\(\)\);/);
});

test('Savas: bolum basligi "Taraflar ve ilişkileri" (v24: Faction sozcugu kalkti); iki dilli ozet ve ipucu', () => {
  const panel = src('public/js/panels/war.js');
  // SPEC-v10 karar 3 degisti (docs/tasarim-v24/KARAR.md 2): Ingilizce terim ve lang="en" parcasi yok
  assert.match(panel, /title: t\('Taraflar ve ilişkileri', 'Parties and relations'\), count: list\.length/);
  assert.doesNotMatch(panel, /lang: 'en'/);
  assert.match(panel, /t\('Sensörlerle tara', 'Scan with sensors'\)/);
  assert.match(panel, /t\('tarih yok', 'no date'\)/);
  // ortak "?" kalibi ui.js helpHint (asama 2 duzeltme G2-3); Savas acik ipuclarini kendi kumesinde tutar
  const ui = src('public/js/ui.js');
  assert.match(ui, /'aria-expanded': open\.has\(key\) \? 'true' : 'false', 'aria-controls': id/);
  assert.match(ui, /if \(e\.key === 'Escape' && open\.has\(key\)\)/, 'Esc ipucunu kapatir');
  assert.match(panel, /uiHelpHint\(key, about, text, \{ open: openHints, buttonClass: 'war-help', boxClass: 'war-hint'/);
  // ipucu sunucuya yazmaz: baglanti yokken de acik
  assert.match(panel, /markLocal\(hint\.button\);/);
});

test('Denge ayarlari: her alan bes alt basliktan birinde bir kez; 0/1 ayarlar anahtar; zorunlu beyan panelde ve raporda', () => {
  const panel = src('public/js/panels/war.js');
  const fields = [...panel.slice(panel.indexOf('const BALANCE_FIELDS'), panel.indexOf('function sendBalance')).matchAll(/\{ key: '(\w+)'/g)].map((m) => m[1]);
  const groups = panel.slice(panel.indexOf('const BALANCE_GROUPS'), panel.indexOf('const SWITCH_LABELS'));
  const grouped = [...groups.matchAll(/keys: \[([^\]]*)\]/g)].flatMap((m) => [...m[1].matchAll(/'(\w+)'/g)].map((x) => x[1]));
  assert.equal([...groups.matchAll(/\{ tr: '[^']+', en: '[^']+', keys:/g)].length, 5);
  assert.deepEqual([...grouped].sort(), [...fields].sort(), 'her ayar bir grupta, tekrar yok');
  for (const k of ['veteranRule', 'supplyRange', 'airSuperiority']) assert.match(panel, new RegExp(`${k}: \\['[^']+', '[^']+'\\]`), k);
  assert.match(panel, /el\('label\.switch\.war-switch', \{\}, box, el\('span\.switch-track'/);
  const line = 'oyun dengesidir, gerçek istatistik değildir';
  assert.ok(panel.includes(line) && panel.includes('game balance, not real statistics'));
  const battle = src('public/js/battle.js');
  assert.ok(battle.includes(line) && battle.includes('game balance, not real statistics'), 'rapor altinda da');
  assert.match(battle, /el\('p\.rep-foot\.rep-balance-note'/);
});

test('Ozellikler > Birlikler: ozet seridi formun ustunde; "satir" yerine tur', () => {
  const forces = src('public/js/panels/forces.js');
  // v24 (docs/tasarim-v24/yonler.md 4): serit denetcinin basinda dort sayidir; birlik satirlari ve form altta kalir
  assert.match(forces, /return Array\.isArray\(item\.forces\) && item\.forces\.length \? forceStrip\(item\) : null;/);
  const insp = src('public/js/panels/inspector.js');
  // SPEC-v28 5.1: sabit bolum sirasi; sayilar yine formdan once
  assert.ok(insp.indexOf('if (statsBar) frag.append(statsBar);') > 0);
  assert.ok(insp.indexOf('if (statsBar) frag.append(statsBar);') < insp.indexOf('if (forces) frag.append(forces);'), 'sayilar formdan once');
  assert.match(forces, /t\('Birlikler \(\{n\} tür\)', kinds === 1 \? 'Units \(1 type\)' : 'Units \(\{n\} types\)', \{ n: kinds \}\)/);
  assert.ok(!forces.includes("'Birlikler ({n} satır)'"));
  assert.ok(!forces.includes("t('Satırı sil'"));
});
