// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v41 kol S arayuzunun saf parcalari: rapor satiri, takviye
// bedel satirlari, yorgunluk kadrani ve "Neden?" baglari, defter satiri, ulke secenekleri, denge secenekleri. Ekranin kendisi duman s41.
import '../yardimcilar/v25-komutanlik-ortak.js'; // sahte DOM
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { country } from '../yardimcilar/v41-ortak.js';
import { lose } from '../yardimcilar/v41-ortak.js';

const M = await import('../../public/js/gov-model.js');
const W = await import('../../public/js/gov-why.js');
const WI = await import('../../public/js/war-impact.js');
const RF = await import('../../public/js/reinforce.js');
const CH = await import('../../public/js/panels/war-choice.js');
const sp = (v) => String(v).replace(/[  ]/g, ' ');
const read = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');

test('rapor satiri: oluler, yarali, esir; buyume ve istikrar; degismeyen yazilmaz', () => {
  assert.equal(WI.lossText({ dead: 5000, civilians: 400, wounded: 30, captured: 1 }), '5.000 asker ve 400 sivil öldü, 30 yaralı, 1 esir');
  assert.equal(WI.lossText({ civilians: 12 }), '12 sivil öldü');
  assert.equal(WI.lossText({ wounded: 3 }), '3 yaralı');
  assert.equal(sp(WI.effectText({ growth: [4, 3.4], falls: true })), 'büyüme %4 → %3,4; istikrar ay başında düşer');
  assert.equal(WI.effectText({ population: [3, 2], fatigue: [0, 4] }), '');
});

test('takviye: bedel satiri kasayi yazar, yetmeyeni isaretler; bedelsiz birim ayri; kimse odemiyorsa "Bedelsiz"', () => {
  const name = (o) => ({ TUR: 'Türkiye' })[o];
  assert.deepEqual(RF.costLines({ payers: [], free: 10 }, name), [{ text: 'Bedelsiz: kasadan para düşmez', short: false }]);
  const out = RF.costLines({ payers: [{ owner: 'TUR', cost: 3e6, currency: 'TRY', before: 2e6, after: -1e6 }], free: 10 }, name, () => '₺');
  assert.equal(sp(out[0].text), 'Türkiye: ₺3 Mn (kasa ₺2 Mn → -₺1 Mn)');
  assert.deepEqual(out.map((x) => x.short), [true, false]);
  assert.equal(out[1].text, '10 birim bedelsiz gelir');
});

test('yorgunluk kadrani: 0 iken yok, adi ve puani, tarih varsa "sönüyor"; tonu istikrar bandiyla', () => {
  const c = country('middle');
  const dials = (opts = {}) => { const v = c.view(); return M.headlineDials(v.card, { budget: 1, gdp: 1 }, {}, { calc: v.calc, ...opts }); };
  assert.equal(dials().some((d) => d.key === 'war'), false);
  lose(c, { dead: 30000, civilians: 3000 });
  const d = dials().find((x) => x.key === 'war');
  assert.deepEqual([d.label, d.text, d.tone, d.sub.text], ['Savaş yorgunluğu', '51', 'bad', 'sönüyor']);
  assert.equal(dials({ dated: false }).find((x) => x.key === 'war').sub, null);
  const a = W.affectsOf('calc.warFatigue');
  for (const x of ['GSYİH büyümesi', 'Enflasyon', 'Genel istikrar (ay başında)']) assert.ok(a.to.some((y) => y.name.includes(x)), `${x}: ${a.to.map((y) => y.name)}`);
  assert.ok(W.affectsOf('econ.gdpGrowth').from.some((x) => x.key === 'calc.warFatigue'), 'baska sayfadan kadranin sayfasina gidilir');
});

test('aylik net: ordu farki "Ordu" satiri; takviyenin defter satiri kendi adiyla', () => {
  assert.deepEqual(M.netParts({ inc: 10, army: 4 }).minus, [{ key: 'army', label: 'Ordu', value: -4 }]);
  assert.equal(M.netParts({ inc: 10, army: -4 }).plus.at(-1).value, 4);
  assert.equal(M.ledgerText({ amount: -5, src: { army: 5 } }), 'Takviye');
  assert.match(M.ledgerText({ amount: -5, days: 3, src: { army: 5 } }), /^Gelir ve giderler \(3 gün\)/);
});

test('denge secenekleri: dort ad, sunucunun sinirlari icinde; hazir deger 1', () => {
  assert.deepEqual(CH.IMPACT_CHOICES.map((x) => [x.value, x.tr]), [[0, 'Kapalı'], [0.5, 'Az'], [1, 'Hazır'], [2, 'Çok']]);
  const war = read('public/js/panels/war.js');
  assert.match(war, /key: 'economyImpact'.*choices: IMPACT_CHOICES/);
  assert.match(war, /tr: 'Kayıplar'.*'economyImpact'\]/);
});

test('rapor: kutunun hali iki uygulama yolunun hepsinden gider; stil dosyasi bagli; sozcukler', () => {
  const b = read('public/js/battle.js');
  assert.equal(b.match(/op\('battle:apply', \{ id: report\.id, \.\.\.params\(\)(, play: true)? \}\)/g).length, 2); // SPEC-v46 O17: oynatma ve uygulama tek islem
  assert.match(b, /const params = \(\) => \(\{ \.\.\.impact\.params\(\), \.\.\.retreat\.params\(report\) \}\);/); // SPEC-v44 1.2: cekilme kutusu da
  assert.match(read('public/index.html'), /war-economy\.css/);
  for (const f of ['public/js/war-impact.js', 'public/js/reinforce.js', 'public/js/panels/party-country.js', 'public/js/panels/war-choice.js', 'shared/war-impact.js', 'shared/reinforce.js',
    'server/ops-impact.js', 'server/ops-reinforce.js', 'server/country-at.js']) {
    const src = read(f);
    assert.ok(!/—|“|”|’/.test(src), f);
    for (const [, tr, en] of src.matchAll(/t\('((?:[^'\\]|\\.)*)', (?:[^']{0,40}\? )?'((?:[^'\\]|\\.)*)'/g)) assert.ok(!/\btur\b/i.test(tr) && !/\bround|faction/i.test(en), `${f}: ${tr}`);
  }
});
