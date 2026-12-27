// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi), butun sayilar oyun verisidir. v49 kol I: cok buyuk duz degerin cizgisi (Z-5),
// iki dilli catisma haberi (Z-7), il adina ikinci kez "ili" eklenmemesi (Z-8), gunu gelen islerde toplu dugme (Z-9), uzak denizasiri parcalar.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { net } from '../yardimcilar/v25-komutanlik-ortak.js';
import { FakeEl, fire } from '../yardimcilar/v18-panel-sahte-dom.js';

FakeEl.prototype.after = function after(n) { this.parentNode.insertBefore(n, this.nextSibling); };
FakeEl.prototype.click = function click() { fire(this, 'click'); };

const { store } = await import('../../public/js/store.js');
const { newsText } = await import('../../shared/civil.js');
const { joinBilingual, paragraphBudget } = await import('../../shared/bulletin-text.js');
const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const wait = (ms = 30) => new Promise((ok) => setTimeout(ok, ms));
const root = () => document.getElementById('modal-root').parentNode;

test('Z-5: duz cizgi tutarin buyuklugunden bagimsiz ortadadir, yolda NaN yok', async () => {
  const TR = await import('../../public/js/gov-trend.js');
  const days = ['2026-01-01', '2026-02-01', '2026-03-01'];
  for (const y of [0, 3.6, -4, 5e15, 9.1e15, 4.16e16, 1e30, -4.16e16]) {
    const sh = TR.shapeOf(3, days.map((date) => ({ date, y })));
    assert.doesNotMatch(sh.d, /NaN/, String(y));
    assert.deepEqual(sh.pos.map((p) => p.y), [0.5, 0.5, 0.5], String(y));
    assert.deepEqual([sh.lo, sh.hi, sh.zero], [y, y, null]);
  }
  const up = TR.shapeOf(3, [{ date: days[0], y: 4.16e16 }, { date: days[1], y: 4.2e16 }]);
  assert.ok(up.pos[0].y > up.pos[1].y && !/NaN/.test(up.d));
});

const NEWS = { tr: 'ABD ile Suriye arasında Lazkiye yakınlarında çatışma çıktı.', en: 'Clashes between ABD and Suriye near Latakia.' };
test('Z-7: catisma haberi kutuya TR paragraf, bos satir, EN paragraf gider; eklenen yer iki dilde de yazilir', async () => {
  const B = await import('../../public/js/battle.js');
  const raw = store.raw;
  raw.me = { id: 'p_masa', role: 'admin' };
  raw.session = { id: 's', settings: {} };
  const got = [];
  store.on('bulletin:compose', (x) => got.push(x));
  const open = async (news) => {
    B.openReport({ id: 'b_aaaaaa', createdAt: 1, applied: true, sides: [{ key: 'A', name: 'ABD', units: [] }, { key: 'B', name: 'Suriye', units: [] }], summary: { winner: 'A' }, rounds: [], news });
    await wait();
    return root().querySelector('.rep-news');
  };
  const post = (box) => fire(box.querySelectorAll('button').find((b) => /Bültene gönder/.test(b.textContent)), 'click');
  let box = await open(NEWS);
  assert.equal(box.querySelector('.rep-news-text').textContent, NEWS.tr, 'raporda masanin dili');
  post(box);
  assert.deepEqual(got, [`${NEWS.tr}\n\n${NEWS.en}`]);
  box = await open({ ...NEWS, near: { tr: 'Halep', en: 'Aleppo' } });
  fire(box.querySelector('[data-field="news.place"]'), 'click');
  assert.match(box.querySelector('.rep-news-text').textContent, / Yer: Halep yakınları\.$/);
  post(box);
  assert.equal(got[1], `${NEWS.tr} Yer: Halep yakınları.\n\n${NEWS.en} Location: near Aleppo.`);
});

const A4 = ['Amerika Birleşik Devletleri', 'Birleşik Krallık', 'Suudi Arabistan Krallığı', 'Birleşik Arap Emirlikleri'];
const B4 = ['İran İslam Cumhuriyeti', 'Suriye Arap Cumhuriyeti', 'Rusya Federasyonu', 'Kuzey Kore Demokratik Halk Cumhuriyeti'];
const bigNews = (A, B, n, more = {}) => {
  const [a, b] = [A.join(', '), B.join(', ')];
  const held = [{ typeId: 'p', name: 'Piyade', category: 'infantry', captured: 1227 }];
  const report = {
    sides: [[a, A, 'a'], [b, B, 'b']].map(([label, names, id], i) => ({ key: 'AB'[i], label, factions: names.map((name, k) => ({ id: `f_${id}${k}`, name })), units: [{ itemId: id, lines: i ? held : [] }] })),
    summary: { text: `${a} üstün geldi. Kayıp oranları: ${a} %5, ${b} %70.`, textEn: `${a} prevailed. Loss rates: ${a} 5%, ${b} 70%.` },
  };
  const civilians = [['Gaziantep', 'Gaziantep'], ['Halep', 'Aleppo'], ['Lazkiye', 'Latakia'], ['Hama', 'Hama'], ['Humus', 'Homs']].slice(0, n)
    .flatMap(([place, placeEn], i) => ['A', 'B'].map((by, k) => ({ itemId: `i${i}`, place, placeEn, casualties: 400 - i * 50 - k, by })));
  return newsText({ report, civilians, gameDate: '2027-04-15', ...more });
};
test('Z-7: uzun catisma haberi iki dile sigar; toplam, esir ve iki yanin butun uyeleri kalir', () => {
  const x = bigNews(A4, B4, 2);
  for (const [lang, text] of Object.entries(x)) {
    assert.ok(text.length <= paragraphBudget(), `${lang} ${text.length}`);
    assert.doesNotMatch(text, /…|undefined/);
    for (const name of [...A4, ...B4]) assert.ok(text.includes(name), `${lang} ${name}`);
  }
  assert.ok(!joinBilingual(x.tr, x.en).includes('…'));
  assert.match(x.tr, /^15\/04\/2027: .* arasında Gaziantep yakınlarında çatışma\. Amerika Birleşik Devletleri ve müttefikleri üstün geldi\. Kayıp oranları: Amerika Birleşik Devletleri ve müttefikleri %5, İran İslam Cumhuriyeti ve müttefikleri %70\./);
  assert.match(x.tr, /Amerika Birleşik Devletleri ve müttefiklerinin ateşi tahminen 400 sivil kayba, /);
  assert.match(x.tr, /Diğer yerleşimler: Halep \(Amerika Birleşik Devletleri ve müttefikleri 350, .* 349\)\. Toplam tahmini sivil kayıp: 1\.498\. 1\.227 kişi esir alındı\.$/);
  assert.match(x.en, /Fire from Amerika Birleşik Devletleri and its allies caused an estimated 400 civilian casualties and fire from İran İslam Cumhuriyeti and its allies an estimated 399/);
  assert.match(x.en, /Estimated total civilian casualties: 1,498\. 1,227 people were taken prisoner\.$/);
  // Kisa haber oldugu gibi kalir
  const short = bigNews(['ABD', 'Fransa'], ['Rusya', 'Çin'], 2);
  assert.ok(!/müttefik/.test(short.tr) && !/allies/.test(short.en));
});

test('Z-7: yer, isim ve yerlesim ne kadar uzun olursa olsun haber butceye sigar, sonu kesilmez', () => {
  const long = (c, n) => Array.from({ length: n }, (_, i) => `${c}${i} ${'uzun ad '.repeat(13)}`.trim());
  for (const [a, b, n] of [[A4, B4, 5], [long('A', 12), long('B', 9), 5], [long('A', 1), long('B', 1), 5], [['ABD'], long('B', 100), 1], [long('A', 2), long('B', 2), 0]]) {
    for (const spare of [0, 145]) {
      const x = bigNews(a, b, n, { spare });
      for (const k of ['tr', 'en']) {
        assert.ok(x[k].length + spare <= paragraphBudget(), `${a.length}/${b.length}/${n} ${k} ${x[k].length}`);
        assert.match(x[k], k === 'tr' ? / 1\.227 kişi esir alındı\.$/ : / 1,227 people were taken prisoner\.$/);
        if (n > 1) assert.match(x[k], /Toplam tahmini sivil kayıp|Estimated total civilian casualties/);
      }
    }
  }
});

test('Z-7: kisa kalan dilin yeri otekine kalir; eski kaydin sigmayan haberi kesilince masa uyarilir', async () => {
  const [a, b] = ['a'.repeat(700), 'b'.repeat(1250)];
  assert.equal(joinBilingual(a, b), `${a}\n\n${b}`);
  assert.equal(joinBilingual(a, 'b'.repeat(3000)).length, 2000);
  const { openReport } = await import('../../public/js/battle.js');
  const warned = () => root().querySelectorAll('.toast').map((n) => n.textContent).filter((x) => /sonu kesildi/.test(x)).length;
  for (const [len, want] of [[300, 0], [1500, 1]]) {
    openReport({ id: `b_${len}aaa`, createdAt: 1, applied: true, sides: [{ key: 'A', name: 'ABD', units: [] }, { key: 'B', name: 'Suriye', units: [] }], summary: { winner: 'A' }, rounds: [], news: { tr: 'x'.repeat(len), en: 'y'.repeat(len) } });
    await wait();
    fire(root().querySelectorAll('.rep-news button').filter((x) => /Bültene gönder/.test(x.textContent)).at(-1), 'click');
    await wait();
    assert.equal(warned(), want, String(len));
  }
});

test('Z-8: il adinin ardina "ili", onune "Province of" yazilmaz (800 kadar ad bu eklerle biter)', () => {
  let n = 0;
  for (const f of fs.readdirSync(new URL('../../public/data/admin1', import.meta.url))) for (const x of JSON.parse(read(`public/data/admin1/${f}`)).features || []) if (/ (ili|eyaleti|bölgesi)$/i.test(x.properties.nameTr.replace(/İ/g, 'i'))) n++;
  assert.ok(n > 500, `${n} ad`);
  for (const f of ['public/js/province-transfer-ui.js', 'public/js/battle-real.js', 'public/js/land-news.js', 'public/js/held-ui.js']) {
    const src = read(f).split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');
    assert.doesNotMatch(src, /\{(name|p|il)\} ili?(n[ie]|nde|nden)?\b|\$\{names\[0\]\.tr\} il|Province of \$?\{|\{(name|p)\} province/, f);
  }
  assert.match(read('public/js/province-transfer-ui.js'), /label: t\('Ver: \{name\} → \{to\}', 'Give \{name\} to \{to\}'/);
});

test('Z-9: gunu gelen ayni turden iki is tek dugme; tek istek butun birliklere', async () => {
  await import('../../public/js/agenda-panel.js').then((m) => m.initAgendaPanel({ store }));
  const unit = (id, o) => ({ id, type: 'marker', title: id, layerId: 'l', geometry: { type: 'Point', coordinates: [35, 39] }, ...o });
  const wounded = (readyOn) => ({ recovering: [{ typeId: 'ut', count: 5, readyOn }] });
  const set = (items) => {
    Object.assign(store.raw, { me: { id: 'p_masa', role: 'admin' }, session: { id: 's', settings: { gameDate: '2027-01-10' } }, balance: { repairDays: 30 }, items });
    store.emit('change', { items: { upsert: [], remove: [] }, countries: { upsert: [], remove: [] } });
  };
  const btn = (k) => root().querySelector(`[data-field="agenda.all.${k}"]`);
  try { localStorage.setItem('nomos.agendaOpen', '1'); } catch { /* yok */ }
  const pane = document.getElementById('panel-updates') || Object.assign(document.createElement('div'), { id: 'panel-updates' });
  root().append(pane);
  pane.append(Object.assign(document.createElement('div'), { className: 'upd-head' }));
  set([unit('i_a', wounded('2027-01-01')), unit('i_b', wounded('2027-02-01')), unit('i_t', { repairs: [{ typeId: 'ut', count: 1, readyOn: '2027-01-01' }] })]);
  assert.ok(root().querySelector('.ag-list'), 'liste cizildi');
  assert.equal(btn('recover'), null, 'tek is: satirin kendi dugmesi yeter');
  set([unit('i_a', wounded('2027-01-01')), unit('i_b', wounded('2027-01-05')), unit('i_c', wounded('2027-02-01')), ...['i_t', 'i_u', 'i_v'].map((id) => unit(id, { repairs: [{ typeId: 'ut', count: 1, readyOn: '2027-01-01' }] }))]);
  assert.match(btn('recover').textContent, /2 birliğin yaralıları dönsün/);
  assert.match(btn('repair').textContent, /3 birliğin araçları onarılsın/);
  net.sent.length = 0;
  net.answer = () => ({ units: 2, count: 10, waiting: 0, full: 0 });
  fire(btn('recover'), 'click');
  await wait();
  assert.deepEqual(net.sent.filter((x) => /^item:/.test(x.kind)).map((x) => [x.kind, x.ids]), [['item:recover', ['i_a', 'i_b']]]);
});

test('uzak denizasiri parca odaktan cikar, yakin ada ve 180 otesi kalir; ana karasi belirsiz ulke butun kalir', async () => {
  const { mainlandOf, tightBox } = await import('../../public/js/view-copy.js');
  for (const file of ['countries-il', 'countries-50m']) {
    const geo = new Map(JSON.parse(read(`public/data/${file}.geojson`)).features.map((f) => [f.id || f.properties.code, f.geometry]));
    const boxOf = (id) => tightBox(mainlandOf(geo.get(id)).coordinates.map((coordinates) => ({ type: 'Polygon', coordinates })));
    const fr = boxOf('FRA');
    assert.ok(fr[0] > -6 && fr[1] > 41 && fr[2] < 10 && fr[3] < 52, `${file} ${fr}`);
    assert.ok(fr[2] > 9, 'Korsika kalir');
    assert.ok(boxOf('NLD')[0] > 3);
    for (const id of ['RUS', 'KIR', 'IDN', 'ESP', 'PRT', 'MYS', 'TUR', 'GRC', 'DNK']) assert.equal(mainlandOf(geo.get(id)), geo.get(id), `${file} ${id} butun kalir`);
    assert.ok(boxOf('USA')[0] < -160, 'Alaska kalir');
  }
  assert.equal(mainlandOf(null), null);
  const core = read('public/js/countries-core.js');
  assert.match(core, /return geom \? geometryFocusBounds\(mainlandOf\(geom\)\)/);
});
