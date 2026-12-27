// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v44 3.1, 3.2, ekran: kadranin altindaki cizgi, buyuk cizgi, masa,
// delege ve "gozuyle bak"; "Bültene yaz" taslagi; kayit karsilastirmasinin metni. GERCEK sunucu kurallari; sahte olan yalniz ag ve sayfadir.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fire } from '../yardimcilar/v18-panel-sahte-dom.js';
import { dom, field, modalBox, modalRoot, net, store, wait } from '../yardimcilar/v25-komutanlik-ortak.js';

let S = null;
let masa = null;
let viewer = null;
let asked = [];
let online = true;
const { fetch: noFetch } = globalThis;
globalThis.fetch = async (url, ...a) => {
  const m = /\/gov-track\/(.+)$/.exec(String(url));
  if (!m) return noFetch(url, ...a);
  asked.push(m[1]);
  if (!online) throw new TypeError('Failed to fetch');
  const track = trackOf(S, viewer || masa, m[1]);
  return track === undefined ? { ok: false, status: 404, json: async () => ({ error: 'yok', errorEn: 'none' }) } : { ok: true, json: async () => JSON.parse(JSON.stringify({ track })) };
};
const { trackOf } = await import('../../server/gov-track.js');
const GD = await import('../../public/js/gov-dialog.js');
const T = await import('../../public/js/gov-trend.js');
const DN = await import('../../public/js/date-news.js');
const N = await import('../../shared/gov-news.js');
const M = await import('../../public/js/gov-model.js');
const { trackPoints } = await import('../../shared/gov-track.js');
const { applyOp, newSessionData, makeProfile } = await import('../../server/ops.js');
const { roundContent } = await import('../../server/ops-helpers.js');
const { compareRounds } = await import('../../server/bulletins.js');
const { compareBulletinText } = await import('../../public/js/updates.js');
const { buildFullState } = await import('../../server/realtime.js');
const { filterStateFor } = await import('../../shared/visibility.js');

const NAMES = { TUR: ['Türkiye', 'Turkey'], SYR: ['Suriye', 'Syria'], EGY: ['Mısır', 'Egypt'] };
GD.setGovNames({ nameOf: (c) => (NAMES[c] || [c])[0], both: (c) => (NAMES[c] ? { tr: NAMES[c][0], en: NAMES[c][1] } : null), choices: () => [] });
const HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const act = (kind, payload = {}) => applyOp(S, masa, { kind, ...payload }, { passHash: HASH }).data;
const sync = () => { const st = buildFullState(S); store.setState({ ...filterStateFor(st, viewer || masa), ...(viewer ? {} : { profiles: st.profiles }) }); };
const date = (d) => { act('session:update', { patch: { settings: { gameDate: d } } }); sync(); };
const spark = (k) => field(modalRoot.childNodes[0], `gov.trend.${k}`);
const open = async (id) => { GD.openGovDialog(id); await wait(40); };
const shut = async () => { GD.closeGovDialog(); await wait(5); };
const setup = () => {
  act('gov:setup', { list: [{ id: 'TUR', kind: 'middle', size: 'm' }, { id: 'SYR', kind: 'fragile', size: 's' }] });
  act('gov:update', { id: 'EGY', patch: { currency: 'EGP', econ: { budget: 1e9, gdp: 4e11 }, welfare: { stability: 'low' }, baseExpense: 2e9 } });
  sync();
};

beforeEach(async () => {
  for (let i = 0; i < 4 && modalRoot.childNodes.length; i++) { GD.closeGovDialog(); await wait(5); }
  modalRoot.replaceChildren();
  dom.toasts.replaceChildren();
  masa = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: HASH });
  S = newSessionData({ name: 'Gidiş', admin: masa });
  viewer = null;
  online = true;
  asked = [];
  net.answer = (kind, data) => { const r = act(kind, data); sync(); return r || {}; };
  date('2026-01-15');
  await GD.govDialogReady();
});

test('çizgi ilk ilerlemeden sonra gelir; başlangıç değeri, özet cümlesi ve beş gösterge; geçmiş kartta durmaz', async () => {
  setup();
  await open('TUR');
  assert.equal(spark('budget'), null);
  await shut();
  date('2026-04-01');
  assert.ok(!('track' in store.raw.govs.TUR));
  await open('TUR');
  for (const k of ['stability', 'inflation', 'budget', 'gdp']) assert.ok(spark(k), k);
  assert.match(spark('gdp').textContent, /^15\/01\/2026: /);
  assert.match(spark('gdp').getAttribute('aria-label'), /^GSYİH gidişi\. 15\/01\/2026 gününden bu yana: .+ → .+ \(\+%[\d,]+\)\./);
  const n = asked.length;
  fire(spark('inflation'), 'click');
  await wait(10);
  const big = modalBox();
  assert.equal(big.querySelectorAll('.gov-trend-chips button').length, 5);
  assert.match(big.querySelector('.gov-trend-read').textContent, /^Nis 2026: %/);
  const plot = field(big, 'gov.trend.plot');
  fire(plot, 'keydown', { key: 'ArrowLeft' });
  assert.match(big.querySelector('.gov-trend-read').textContent, /^Mar 2026: %/);
  fire(plot, 'keydown', { key: 'Home' });
  fire(plot, 'keydown', { key: 'ArrowLeft' });
  assert.match(big.querySelector('.gov-trend-read').textContent, /^15\/01\/2026: %/, 'ilk ayın önüne geçmez');
  assert.equal(big.querySelectorAll('.gov-trend-all li').length, 4);
  assert.equal(asked.length, n, 'pencere içinde yeniden istenmez');
});

test('bağlantı yoksa çizgi yok, ekran çalışır; sonraki açılışta gelir', async () => {
  setup();
  date('2026-03-01');
  online = false;
  await open('SYR');
  assert.equal(spark('budget'), null);
  assert.ok(modalBox().querySelector('[data-stat="budget"]'));
  online = true;
  await shut();
  await open('SYR');
  assert.ok(spark('budget'));
});

test('rakip gizli göstergenin çizgisini görmez; "gözüyle bak" aynı sonucu verir', async () => {
  setup();
  const rival = makeProfile({ username: 'rakip', displayName: 'Rakip', role: 'delegate', passHash: HASH });
  S.profiles.push(rival);
  act('gov:update', { id: 'TUR', patch: { secret: ['econ'] } });
  date('2026-04-01');
  viewer = rival;
  sync();
  await open('TUR');
  assert.ok(spark('stability'));
  for (const k of ['inflation', 'budget', 'gdp']) assert.equal(spark(k), null, k);
  await shut();
  viewer = null;
  sync();
  store.setViewAs(rival.id);
  await open('TUR');
  assert.ok(spark('stability'));
  assert.equal(spark('gdp'), null);
  store.setViewAs(null);
});

test('saf: noktalar, yassı çizgi, boşluk, sıfır çizgisi, özet', () => {
  const track = ['2026-01-15', '3,10,2,-5e9,1e12', '3,12,,1e9,1.1e12', '2,11,-1,2e9,1.2e12'];
  const card = { welfare: { stability: 'inadequate' }, econ: { inflation: 11.4, gdpGrowth: -1.2, budget: 2.5e9, gdp: 1.25e12 } };
  const p = T.pointsOf(track, card, '2026-03-09');
  assert.deepEqual(p.map((x) => x.date), ['2026-01-15', '2026-02-01', '2026-03-01', '2026-03-09']);
  assert.deepEqual(p.at(-1).v, [1, 11.4, -1.2, 2.5e9, 1.25e12]);
  assert.deepEqual(T.pointsOf(track, card, '2026-03-01').at(-1).v, [1, 11.4, -1.2, 2.5e9, 1.25e12], 'bugünün noktası ekrandaki değerdir');
  assert.equal(T.pointsOf(track, card, '2026-02-10').length, 3, 'geri alınan tarihte kart işlenmiş günündedir');
  assert.equal(T.pointsOf(null, card, '2026-03-01'), null);
  const s = (i) => p.map((x) => ({ date: x.date, y: x.v[i] }));
  assert.ok(T.shapeOf(3, s(3)).zero > 0.2);
  assert.equal(T.shapeOf(4, s(4)).zero, null);
  assert.equal((T.shapeOf(2, s(2)).d.match(/M/g) || []).length, 2, 'bilinmeyen ayda çizgi kesilir');
  assert.match(T.shapeOf(0, s(0)).d, /^M0 0H[\d.]+V/, 'derece basamaklı');
  assert.ok(!/NaN/.test(T.shapeOf(0, [{ date: '2026-01-01', y: 3 }, { date: '2026-02-01', y: 3 }]).d));
  assert.equal(T.trendSummary(0, s(0), ''), '15/01/2026 gününden bu yana: Orta → Yetersiz (-2 basamak).');
  assert.equal(T.trendSummary(1, s(1), ''), '15/01/2026 gününden bu yana: %10 → %11,4 (+1,4 puan). En yüksek %12 (Şub 2026), en düşük %10 (15/01/2026).');
  assert.equal(T.trendSummary(1, [{ date: '2026-01-01', y: 5 }, { date: '2026-02-01', y: 5 }], ''), '01/01/2026 gününden bu yana aynı: %5.');
});

// ---------------------------------------------------------------- ayin haberleri

test('"Bültene yaz": herkese açık haberler iki dilde, gönderilmez; gün gün ilerlerken bir aya kadar birikir', async () => {
  setup();
  act('gov:update', { id: 'SYR', patch: { secret: ['econ', 'welfare'] } });
  sync();
  const said = [];
  store.on('bulletin:compose', (x) => said.push(x));
  DN.keepState(store.raw);
  assert.equal(DN.draftReady(), '');
  date('2026-01-16');
  DN.keepState(store.raw);
  date('2026-01-25');
  act('gov:update', { id: 'TUR', set: { 'welfare.stability': 'none', 'econ.inflation': 45 } });
  act('gov:update', { id: 'SYR', set: { 'welfare.stability': 'none' } });
  sync();
  DN.keepState(store.raw);
  assert.equal(DN.draftReady(), '2026-01-25');
  const text = await DN.writeDateNews();
  assert.deepEqual(said, [text]);
  assert.match(text, /^Dünyada neler oldu, 15\/01\/2026 - 25\/01\/2026\nTürkiye: istikrar .+ → Yok, (para birimi .+, )?enflasyon %[\d,]+ → %[\d,]+\.\n\nAround the world, 15\/01\/2026 - 25\/01\/2026\nTurkey: stability .+ → None/);
  assert.ok(!/Suriye|Syria/.test(text), 'gizli bölümün haberi yazıldı');
  assert.equal((S.bulletins || []).length, 0);
  date('2026-02-25');
  DN.keepState(store.raw);
  date('2026-03-25');
  DN.keepState(store.raw);
  assert.match(await DN.writeDateNews(), /^Dünyada neler oldu, 25\/02\/2026 - 25\/03\/2026\n/, 'bir aydan eski pencere yenilenir');
  date('2026-02-25');
  DN.keepState(store.raw);
  assert.equal(DN.draftReady(), '', 'geri alınan tarihin haberi olmaz');
});

test('haber metni: gizli devlet, masada duran yeni ad ve gerçek verilere geçiş yazılmaz; haber yoksa söyler; uzun liste sığar', () => {
  setup();
  act('layer:create', { layer: { name: 'Gizli', visibility: { mode: 'admin' } } });
  const at = () => ({ ...S, items: [...S.items], countries: { ...S.countries }, govs: { ...S.govs } });
  const a = at();
  act('country:update', { code: 'EGY', patch: { name: 'Gizli Ad', visibility: { mode: 'admin' } } });
  act('gov:setup', { list: [{ id: 'SYR', kind: 'real', refresh: true }] });
  act('gov:update', { id: 'EGY', set: { 'welfare.stability': 'high' } });
  const b = at();
  const base = (c) => ({ tr: (NAMES[c] || [c])[0], en: (NAMES[c] || [c, c])[1] });
  const news = N.newsLines(N.newsCards(a), N.newsCards(b), (id) => N.publicName(b, id, base));
  assert.deepEqual(news, { lines: [{ tr: 'Mısır: istikrar Düşük → Yüksek.', en: 'Egypt: stability Low → High.' }], more: 0 });
  assert.match(N.dateNewsText({ lines: [], more: 0 }, '2026-01-15', '2026-02-15'), /\nÜlkelerde öne çıkan bir değişiklik yok\.\n\n.+\nNo major change in the countries\.$/);
  const long = N.dateNewsText({ lines: Array.from({ length: 6 }, () => ({ tr: 'ç'.repeat(300), en: 'e'.repeat(300) })), more: 3 }, '2026-01-15', '2026-02-15');
  assert.ok(long.length < 2000 && long.includes('7 ülkede daha değişiklik var.') && !long.includes('…'));
});

test('B-03: kayıt karşılaştırmasında ülke satırları; bülten metnine gizli ekonomi girmez', () => {
  setup();
  act('gov:update', { id: 'EGY', patch: { secret: ['econ'] } });
  const was = roundContent(S);
  act('gov:update', { id: 'EGY', set: { 'welfare.stability': 'none', 'econ.budget': -900e9 } });
  act('gov:update', { id: 'TUR', set: { 'econ.budget': -1e9 } });
  act('gov:reset', { id: 'SYR' });
  act('fx:update', { rates: { EGP: 400 } });
  const cmp = compareRounds(was, S, { profiles: S.profiles, groups: S.groups });
  const row = (id) => cmp.govs.rows.find((x) => x.id === id);
  assert.equal(cmp.govs.total, 3);
  assert.equal(cmp.govs.rows[0].id, 'EGY', 'önemlisi önce');
  assert.deepEqual([row('EGY').from.budget, row('EGY').to.budget, row('EGY').keys], [1e9, -900e9, ['stability', 'budget', 'rate']]);
  assert.equal(row('SYR').gone, true);
  const text = compareBulletinText({ from: { name: 'Ocak' }, to: { current: true }, ...cmp });
  assert.match(text, /Mısır: istikrar Düşük → Yok, para birimi %[\d,]+ değer yitirdi\.\nTürkiye: kasa eksiye düştü\./);
  assert.match(text, /\n\nSave point comparison .+\nEgypt: stability Low → None, the currency lost [\d.]+% of its value\.\nTurkey: the treasury went into the red\.$/);
  assert.ok(!('govs' in compareRounds({ items: [] }, { items: [] })), 'ülke durumu olmayan komitede alan yok');
  assert.equal(compareRounds(was, was).govs.total, 0);
  assert.equal(compareRounds(was, was).news, null);
});

test('geri alınıp başka kararla aynı güne varan tarihte ve "gözüyle bak"ta eski çizgi kalmaz', async () => {
  setup();
  const rival = makeProfile({ username: 'rakip', displayName: 'Rakip', role: 'delegate', passHash: HASH });
  S.profiles.push(rival);
  date('2026-03-01');
  const back = structuredClone(S.govs);
  date('2026-06-01');
  const first = () => spark('budget').getAttribute('aria-label');
  await open('TUR');
  const was = first();
  await shut();
  S.govs = back; // Ctrl+Z
  S.settings = { ...S.settings, gameDate: '2026-03-01' };
  act('gov:update', { id: 'TUR', patch: { baseExpense: S.govs.TUR.baseExpense * 3 } });
  date('2026-05-01');
  act('gov:update', { id: 'TUR', patch: { baseExpense: S.govs.TUR.baseExpense / 3 } });
  date('2026-06-01');
  await open('TUR');
  assert.notEqual(first(), was);
  assert.match(first(), /en düşük/);
  const pts = trackPoints(S.govs.TUR.track);
  fire(spark('budget'), 'click');
  await wait(5);
  assert.ok(modalRoot.textContent.includes(M.valueText({ type: 'money' }, pts[3].v[3], 'TRY').slice(0, 4)), 'mayıs satırı yeni gidişten');
  store.setViewAs(rival.id);
  await open('SYR');
  const n = asked.length;
  date('2026-08-01');
  await wait(40);
  assert.ok(asked.length > n, 'taraf gözünde tarih ilerleyince çizgi yeniden istenir');
  store.setViewAs(null);
});

test('kaynak: bağlam notu, LF, em dash yok, her t( iki dilli', () => {
  for (const f of ['public/js/gov-trend.js', 'public/js/date-news.js', 'shared/gov-track.js', 'shared/gov-news.js', 'server/gov-track.js']) {
    const src = fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
    assert.match(src.split('\n')[0], /Nomos: kurgusal Model BM kriz haritasi/, f);
    assert.ok(!src.includes('\u2014') && !src.includes('\r'), f);
    for (const m of src.matchAll(/\bt\(\s*'((?:[^'\\]|\\.)*)'\s*([,)])/g)) assert.equal(m[2], ',', `${f}: ${m[1]}`);
  }
});
