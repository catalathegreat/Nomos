// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). v40 birlesik denemesi (gercek kullanim): kollarin birlikte
// yol actigi bildirim ve ekran kusurlari. Butun rakamlar komitenin kurgusudur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { country, scene, D, addM } from '../yardimcilar/v40-ekonomi-ortak.js';

const NOTE = await import('../../public/js/eco-notify.js');
const snap = (c, only = null) => {
  const govs = only ? { [only]: c.s.govs[only] } : c.s.govs;
  return NOTE.econSnapshot({ govs, items: [], session: { settings: structuredClone(c.s.settings) } }, { desk: true });
};
// Alti ulke, alti para: uc kirilgan, iki orta, bir zengin
function six() {
  const c = scene(D);
  for (const [id, kind, cur, perUsd] of [['SYR', 'fragile', 'SYP', 122], ['IRQ', 'fragile', 'IQD', 1300], ['LBN', 'fragile', 'LBP', 89500],
    ['EGY', 'middle', 'EGP', 52], ['TUR', 'middle', 'TRY', 49], ['GRC', 'rich', 'EUR', 0.88]]) country(kind, { c, id, cur, perUsd });
  return c;
}

test('kur bildirimi: cok para kayinca tek cumle, once izleyicinin kendi parasi; dis borc haberi yalniz ilgili parayi yazar', () => {
  const c = six();
  c.act('gov:loan', { id: 'TUR', action: 'record', loan: { cur: 'USD', amount: 1e9, rate: 5 } });
  const before = snap(c);
  const mine = snap(c, 'TUR');
  c.skip(14);
  const desk = NOTE.econEventStep(before, snap(c), { desk: true });
  assert.match(desk.fxText, /^Kendiliğinden değer kaybedenler: [A-Z]{3} \(%\d+(,\d)?\), [A-Z]{3} \(%\d+(,\d)?\), [A-Z]{3} \(%\d+(,\d)?\), [A-Z]{3} \(%\d+(,\d)?\) ve 1 para daha; TUR dış borç yükü \+%/);
  const first = desk.fxText.match(/%(\d+)/)[1];
  assert.ok(Number(first) >= 18, 'en cok kaybeden once');
  const own = NOTE.econEventStep(mine, snap(c, 'TUR'), {});
  assert.match(own.fxText, /^Kendiliğinden değer kaybedenler: TRY \(/);
  const line = desk.lines.find((l) => l.owner === 'TUR' && /dış borç/.test(l.text));
  assert.match(line.text, /^TRY kendiliğinden %\d+(,\d)? değer kaybetti: TUR dış borç yükü/);
});

test('geri alinan tarih ekonomi olayi degildir: "deger kazandi" yazmaz; delege tarihi, Kriz Masasi yalniz geri al bildirimini gorur', () => {
  const c = six();
  c.skip(1);
  const before = snap(c);
  c.skip(12);
  const after = snap(c);
  const del = NOTE.econEventStep(after, before, {});
  assert.deepEqual([del.fxText, del.dateText, del.lines.length], ['', `Oyun tarihi geri alındı: 01/${addM(D, 1).slice(5, 7)}/2026`, 0]);
  const desk = NOTE.econEventStep(after, before, { desk: true });
  assert.deepEqual([desk.fxText, desk.dateText, desk.lines.length], ['', '', 0]);
});

test('tarih ozeti: kuculen ekonomide "GSYİH +%..." yazmaz, ekrandaki buyumeyle ayni yonu soyler', () => {
  const c = six();
  const before = snap(c);
  c.skip(12);
  const r = NOTE.econEventStep(before, snap(c), { desk: true });
  const of = (id) => r.lines.find((l) => l.owner === id && /kasa/.test(l.text)).text;
  assert.ok(c.s.govs.SYR.econ.gdp > before.cards.get('SYR').gdp, 'para olarak artti');
  assert.match(of('SYR'), /ekonomi küçülüyor \(yıllık -%\d/);
  assert.doesNotMatch(of('SYR'), /GSYİH/);
  assert.match(of('TUR'), /ekonomi büyüyor \(yıllık %\d/, 'v47 r2: para olarak %1 ve ustu artista yillik buyume yazar (GSYİH +%2,9 bir ayda enflasyondu)');
});

test('etki bildirimi: ekranda ayni yazilan aylik net degisiklik sayilmaz ("-75,8 Mr -> -75,8 Mr")', async () => {
  const { M } = await import('../yardimcilar/v40-ekonomi-ortak.js');
  const at = (monthly) => new Map([['SYR', { items: new Map(), levels: {}, monthly }]]);
  assert.deepEqual(M.ecoDiff(at(-75_810_000_000), at(-75_790_000_000), { onlyCauses: false }), []);
  assert.equal(M.ecoDiff(at(-75_810_000_000), at(-74_000_000_000), { onlyCauses: false }).length, 1);
});

test('Haritadaki yenilikler: birlesen (gizlenen) ulke "Yeni" ve "Haritada göster" ile gelmez; siniri degisen ulke "Değişti"', async () => {
  const { computeUpdates, snapshotSeen } = await import('../../public/js/updates.js');
  const seen = snapshotSeen({ items: [], countries: {}, bulletins: [] }, 1);
  const view = { items: [], bulletins: [], countries: { SYR: { updatedAt: 5 }, LBN: { updatedAt: 6, hidden: true } } };
  assert.deepEqual(computeUpdates(view, seen).map.map((r) => [r.id, r.status]), [['LBN', 'gone'], ['SYR', 'changed']]);
});

test('kur: "son ay" yazisi yalniz kaymanin oldugu ayda; parayi kimse kullanmayinca eski kayma satirda kalmaz', async () => {
  const { M } = await import('../yardimcilar/v40-ekonomi-ortak.js');
  const FX = await import('../../public/js/fx-panel.js');
  const c = six();
  c.skip(2);
  const row = () => FX.boardRows({ govs: c.s.govs, countries: c.s.countries, session: { settings: c.s.settings } }, c.s.settings.fx).find((r) => r.code === 'LBP');
  assert.ok(row().drift && row().change < 0);
  c.act('gov:reset', { id: 'LBN' });
  c.skip(3);
  assert.deepEqual([row().drift, row().change], ['', null]);
  assert.equal(M.staleDrift({ drift: '2026-04-01' }, '2026-04-30'), false);
  assert.equal(M.staleDrift({ drift: '2026-04-01' }, ''), false, 'tarihsiz komite');
});

test('Excel: bagli ekonomide dosyadaki degerler sok sayilmaz, ekranda dosyadaki gibi gorunur (nufus GSYIH\'yi buyutmez)', async () => {
  const { parsePasted } = await import('../../shared/gov-import.js');
  const I = await import('../../public/js/io/gov-import-ui.js');
  const c = country('fragile', { id: 'IRQ', cur: 'IQD', perUsd: 1300 });
  c.skip(14);
  const file = ['GDP\t60000000000000', 'Inflation\t15', 'Interest rate\t9', 'Treasury\t2500000000000', 'Population\t46000000', 'Exports\t12000000000000', 'Stability\tModerate'].join('\n');
  const take = () => {
    const m = I.mergeImport(c.s.govs.IRQ, parsePasted(file, { kind: 'politics' }).patch, 'replace', 'IRQ');
    c.act('gov:update', { id: 'IRQ', patch: m.patch, import: true, imported: m.fields });
  };
  const near = (a, b, what) => assert.ok(Math.abs(a - b) <= 1e-6 * Math.abs(b), `${what}: ${a} / ${b}`);
  const check = () => {
    const v = c.view('IRQ').card;
    near(v.econ.gdp, 6e13, 'GSYIH');
    near(v.econ.inflation, 15, 'enflasyon');
    near(v.econ.exports, 1.2e13, 'ihracat');
    assert.deepEqual([v.econ.interestRate, v.econ.population, v.econ.budget, v.welfare.stability], [9, 46e6, 2.5e12, 'moderate']);
  };
  take();
  check();
  // elle yazilan nufus yine soktur; dosya yeniden alininca ekran yine dosyadaki gibi olur
  c.put('econ', { population: 20e6 }, 'IRQ');
  assert.ok(c.view('IRQ').card.econ.gdp < 5e13);
  take();
  check();
  c.skip(1);
  const g = c.view('IRQ').card.econ.gdp / 6e13;
  assert.ok(g > 1 && g < 1.02, `bir ay sonra sicrama yok: ${g}`);
});

test('istikrar kadrani: tesis etkisi ve aylarca biriken kayma birlikteyse ikisi de yazar ("taban Düşük, +1" Yetersiz ile celisirdi)', async () => {
  const { M } = await import('../yardimcilar/v40-ekonomi-ortak.js');
  const row = { base: 'low', sum: 1, applied: true, parts: [] };
  const dial = (v) => M.headlineDials({ welfare: { stability: v } }, {}, { 'welfare.stability': row }).find((d) => d.key === 'stability').detail;
  assert.equal(dial('inadequate'), 'taban Düşük, +1, zamanla -2');
  assert.equal(dial('moderate'), 'taban Düşük, +1');
  assert.equal(M.levelDetail('inadequate', row), 'Yetersiz (taban Düşük, +1, zamanla -2)');
  assert.equal(M.levelDetail('veryHigh', { ...row, base: 'veryHigh' }), 'Çok yüksek (taban Çok yüksek, +1)', 'sinirda kirpma kayma degildir');
  assert.equal(M.levelNowNote({ ...row, value: 'moderate' }, 'inadequate'), 'şu an Yetersiz (+1, zamanla -2)');
  assert.equal(M.levelNowNote({ ...row, value: 'moderate' }), 'şu an Orta (+1)');
});

test('kur kadrani: yuvarlaninca %0 olan aylik kayma yazilmaz', async () => {
  const { M } = await import('../yardimcilar/v40-ekonomi-ortak.js');
  const sub = (was) => M.headlineDials({}, {}, {}, { fx: { code: 'EUR', perUsd: 0.8923, was, drift: true, sym: '€' } }).find((d) => d.key === 'fx').sub;
  assert.equal(sub(0.89196), null);
  assert.match(sub(0.88).text, /EUR %1,4 değer kaybetti \(son ay, kendiliğinden\)/);
});

test('tarih ozeti: borcunun vadesi gelen ulke "ve n ülke daha"nin arkasinda kalmaz', () => {
  const c = six();
  c.act('gov:loan', { id: 'GRC', action: 'record', loan: { cur: 'USD', amount: 1e9, rate: 5, due: addM(D, 1) } });
  c.skip(1);
  const before = snap(c);
  c.act('session:update', { patch: { settings: { gameDate: `${addM(D, 1).slice(0, 8)}02` } } });
  const r = NOTE.econEventStep(before, snap(c), { desk: true });
  assert.match(r.dateText, /^02\/04\/2026: GRC kasa [^;]* azaldı[^;]*vadesi gelen borç ödendi: 1/);
  assert.deepEqual(Object.keys(r.lines[0]).sort(), ['owner', 'text']);
});
