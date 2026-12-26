// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). v44 birlesik gercek kullanim turunda ekranda bulunan kusurlar:
// sehir vurusunun kronolojide ve kayit karsilastirmasinda adsiz kalan hedefi, adim gunlugunde "Tesis yapısı", numarali adin yanina yapisan
// sayi ("Türkiye Tank 1 11 km"), simgesiz menu satiri, menude olmayan satiri soyleyen yardim karti. Sayilar kurgudur.
import '../yardimcilar/v25-komutanlik-ortak.js'; // sahte DOM
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { battleTitle } from '../../server/bulletins.js';
import { simulateBattle } from '../../shared/combat.js';
import { structureLine, structureType } from '../../shared/facility-damage.js';
import { applyPattern } from '../../shared/units-split.js';
import { coverTitle } from '../../shared/visibility.js';
import { defaultScores } from '../../shared/units.js';

const read = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const { distanceText } = await import('../../public/js/battle.js');
const { deskCards } = await import('../../public/js/howto.js');

const strike = (target) => simulateBattle({
  mode: 'strike', approach: 'standoff', seed: 7, rounds: 1, factions: [{ id: 'a', name: 'Kuzey' }],
  unitTypes: [{ id: 'obus', name: 'Obüs', category: 'artillery', scores: defaultScores('artillery'), multiplier: 1, rangeKm: 30, targets: null }, structureType(target)],
  sides: [{ key: 'A', posture: 'attack', units: [{ itemId: 'i1', title: 'Topçu', factionId: 'a', lat: 0, lng: 0, lines: [{ typeId: 'obus', count: 400 }] }] },
    { key: 'B', posture: 'defend', units: [{ itemId: target.id, title: target.title, lat: 0, lng: 0.1, lines: [structureLine(target)] }] }],
});
const logText = (r) => r.roundsLog.flatMap((x) => x.events).map((e) => `${e.tr} | ${e.en}`).join('\n');

test('tarafi olmayan hedefin adi basliga yazilir: kronoloji ve kayit karsilastirmasi "Türkiye → " diye bitmez', () => {
  const r = (label, factions = []) => ({ mode: 'strike', sides: [{ factions: [{ id: 'a', name: 'Türkiye' }], label: 'Türkiye' }, { factions, label }] });
  assert.equal(battleTitle(r('Halep Merkezi'), [{ id: 'a', name: 'Türkiye' }]), 'Türkiye → Halep Merkezi');
  assert.equal(battleTitle(r('Eski yan', [{ id: 'b', name: 'Suriye' }]), []), 'Türkiye → Suriye', 'tarafi olan yanda bugunku gibi');
});

test('adim gunlugu: sehir "vuruldu", tesis yuzdeyle; "Tesis yapısı" satir adi iki dilde de yazmaz', () => {
  const city = logText(strike({ id: 'c', type: 'marker', title: 'Halep Merkezi', icon: { key: 'mm:1546' } }));
  assert.equal(city, 'Halep Merkezi: vuruldu | Halep Merkezi: hit');
  const plant = logText(strike({ id: 'p', type: 'marker', title: 'Rafineri', icon: { key: 'zm:refinery' }, economy: { kind: 'power', owner: 'TUR' } }));
  assert.match(plant, /^Rafineri: tesisin %\d+ kadarı yıkıldı \| Rafineri: \d+% of the facility was destroyed$/);
});

test('mesafe ozeti sifir olan parcayi yazmaz', () => {
  const st = (units) => ({ a: new Set(['x', 'y']), b: new Set(['z']), outlook: { units: new Map(units.map((u, i) => [i, u])) } });
  assert.equal(distanceText(st([{ move: {} }, { move: {} }, {}])), '2 birlik ilerleyecek, 1 birlik yerinde kalır.');
  assert.equal(distanceText(st([{ silent: true }, {}, {}])), '1 birlik bu mesafeden ateş edemez, 3 birlik yerinde kalır.');
});

test('"Şuraya kaç günde varır?" satirinin simgesi menude var; numarali addan sonra sayi ayrilir', () => {
  const key = /registerItemRows\('units'.*?icon: '(\w+)'/.exec(read('public/js/agenda-panel.js'))[1];
  assert.match(read('public/js/contextmenu.js'), new RegExp(`^ {2}${key}: '<path`, 'm'));
  assert.match(read('public/js/agenda-panel.js'), /'\{u\}: \{d\} günü varır\./);
});

test('"Çatışma çıkar" karti, secimsiz sag tikta gercekten cikan satiri soyler', () => {
  const step = deskCards().find((c) => c.key === 'battle').steps[0];
  const said = /"([^"]+…)"/.exec(step)[1];
  const plain = /function plainRows\(id\) \{[\s\S]*?\n\}/.exec(read('public/js/attack.js'))[0];
  assert.ok(plain.includes(`t('${said}'`), said);
});

test('numarali birlik bolununce parcalar "1-1", "1-2" adini alir; numarasiz ad ve elle kalip eskisi gibi; kendi tarafi numarayi okur', () => {
  const name = 'Türkiye Tank 1';
  assert.deepEqual([1, 2].map((n) => applyPattern('{ad} {n}', { n, name, count: 2 })), ['Türkiye Tank 1-1', 'Türkiye Tank 1-2']);
  assert.equal(applyPattern('{ad} {n}', { n: 2, name: 'Kuzey Alayı', count: 2 }), 'Kuzey Alayı 2');
  assert.equal(applyPattern('{n}. Alay ({ad})', { n: 2, name, count: 2 }), '2. Alay (Türkiye Tank 1)');
  assert.equal(coverTitle({ title: 'Türkiye Tank 1-2', factionId: 'f', cover: { name: 'Zırhlı / Tank', party: 'Türkiye', f: 'f' } }, () => true), 'Tank 1-2');
});

test('bolum basligindaki uyari sayfanin yazi tipiyle yazilir (dugmenin kendi yazi tipi Safari ve Chrome\'da baska)', () => {
  assert.match(read('public/css/pacts.css'), /\.upd-fold \.hist-toggle \{[^}]*font-family: inherit/);
});

test('gidis ozeti: yazilan fark, yazilan iki degerin farkidir', async () => {
  const { trendSummary } = await import('../../public/js/gov-trend.js');
  const line = (a, b) => trendSummary(1, [{ date: '2026-03-01', y: a }, { date: '2026-06-01', y: b }], '');
  assert.match(line(38.96, 37.74), /%39 → %37,7 \(-1,3 puan\)/);
  assert.match(line(3.04, 3.01), /yana aynı: %3\./);
});
