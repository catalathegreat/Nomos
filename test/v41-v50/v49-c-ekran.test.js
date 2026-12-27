// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi), butun sayilar oyun verisidir. Kadranin kaynak etiketi, gidis cizgisi, toplam borc,
// yaklasan isin yili, olay gunlugu, binlik ayrac ve ulkelerin oteki adlari (docs/denetim/v49-2026-12-19/kol-c.md E-2, E-4 ... E-8, E-10).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import '../yardimcilar/v25-komutanlik-ortak.js';
import { scene, provinceGeom } from '../yardimcilar/v46-toprak-ortak.js';
import { econView } from '../../shared/econ-link.js';
import { foldName } from '../../shared/party-country.js';
import { commonNames } from '../../shared/gov-players.js';
import { countryNameOf } from '../../server/country-names.js';
import { trackPoints } from '../../shared/gov-track.js';
import * as CU from '../../shared/currencies.js';

const M = await import('../../public/js/gov-model.js');
const TR = await import('../../public/js/gov-trend.js');
const LOG = await import('../../public/js/panels/log.js');
const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const date = (c, gameDate) => c.act('session:update', { patch: { settings: { gameDate } } });
// Kadranlarin etiketleri: { gdp: '2025', ... }
function marks(c, id) {
  const card = { ...c.s.govs[id], id };
  const v = econView(card, { fx: c.s.settings.fx, gameDate: c.s.settings.gameDate, state: c.s });
  const e = v.card.econ;
  const sum = { budget: e.budget, monthly: 0, gdp: e.gdp, inflation: e.inflation, unemploymentRate: v.calc.unemploymentRate, currency: '' };
  return Object.fromEntries(M.headlineDials(v.card, sum, {}, { calc: v.calc }).map((d) => { const s = M.dialSource(card, d, c.s.settings.fx); return [d.key, s ? M.sourceMark(s) : '']; }));
}

test('E-2: yil yalniz resmi deger ekranda dururken yazar; oyun oynatinca "oyun hesabı", dolan alanda "oyun değeri"', () => {
  for (const seeded of [false, true]) {
    M.setCurrencyTable(seeded ? CU : null);
    const ids = ['TUR', 'DEU', 'USA', 'SYR', 'UKR', 'JPN', 'BRA', 'EGY', 'LBN'];
    const c = scene({ countries: ids, fill: true });
    for (const id of ids) {
      const { f, fill = [] } = c.s.govs[id].real;
      const m = marks(c, id);
      for (const [k, key] of [['gdp', 'econ.gdp'], ['inflation', 'econ.inflation'], ['stability', 'welfare.stability'], ['unemployment', 'econ.unemployed']]) {
        if (m[k] !== undefined) assert.equal(m[k], fill.includes(key) ? 'oyun değeri' : f[key] ? String(f[key][1]) : '', `${id} ${k}`);
      }
      if (m.debtRatio && f['econ.debt']) assert.match(m.debtRatio, /^\d{4}$/, id);
    }
    c.act('gov:crisis', { start: [{ kind: 'currency', size: 3, targets: ['TUR'] }] });
    assert.equal(marks(c, 'TUR').inflation, 'oyun hesabı');
    assert.match(marks(c, 'DEU').inflation, /^\d{4}$/, 'olaysiz ulkede yil kalir');
    c.undo();
    c.act('gov:update', { id: 'TUR', set: { 'econ.inflation': 60, 'welfare.stability': 'none' } });
    assert.deepEqual([marks(c, 'TUR').inflation, marks(c, 'TUR').stability], ['oyun hesabı', 'oyun hesabı']);
    date(c, '2031-01-01');
    for (const id of ids) assert.equal(marks(c, id).gdp, 'oyun hesabı', id);
    assert.equal(marks(c, 'TUR').budget, 'oyun değeri');
  }
});

test('E-2: kurgusal yeni ulkede hicbir kadranda resmi yil yok; kaynak satiri da puanin yilini yazmaz', async () => {
  M.setCurrencyTable(CU);
  const c = scene({ countries: ['TUR', 'SYR'], fill: true });
  const id = c.state(provinceGeom('TUR-2289'), { title: 'Güney Cumhuriyeti' });
  if (!c.s.govs[id]) c.act('gov:setup', { list: [{ id, kind: 'real' }] });
  assert.equal(c.s.govs[id].real.src, 'pay');
  for (const [k, v] of Object.entries(marks(c, id))) assert.ok(['', 'oyun hesabı', 'oyun değeri'].includes(v), `${k}: ${v}`);
  const RE = await import('../../public/js/gov-real-ui.js');
  for (const k of ['welfare.stability', 'econ.unemployed', 'econ.inflation']) assert.doesNotMatch(RE.sourceText({ ...c.s.govs[id], id }, k), /\b20\d\d\b/, k);
});

test('E-4: degismeyen deger duz cizilir; sonmus sokun artigi ucurum olmaz, gercek degisim gorunur', () => {
  const track = ['2032-01-01', '3,34.9,3.6,1e12,1.235e14', '3,34.9,3.6,1e12,1.235e14', '3,34.9,3.6,1e12,1.235e14'];
  const card = (o = {}) => ({ econ: { inflation: 34.8999996, gdpGrowth: 3.59999958, budget: 1.00004e12, gdp: 1.23451e14, ...o }, welfare: { stability: 'moderate' } });
  const pts = TR.pointsOf(track, card(), '2032-03-15');
  assert.equal(trackPoints(track).length, 3);
  for (const i of [1, 2, 3, 4]) {
    const s = pts.map((p) => ({ date: p.date, y: p.v[i] }));
    const sh = TR.shapeOf(i, s);
    assert.equal(sh.lo, sh.hi, `${i} duz`);
    assert.equal(new Set(sh.pos.map((p) => p.y)).size, 1);
  }
  const at = (i, o) => { const s = TR.pointsOf(track, card(o), '2032-03-15').map((p) => ({ date: p.date, y: p.v[i] })); const sh = TR.shapeOf(i, s); return Math.abs(sh.pos.at(-1).y - sh.pos[0].y); };
  assert.ok(at(1, { inflation: 35 }) < 0.15, 'binde uc puan ucurum degil');
  assert.equal(at(1, { inflation: 40 }), 1, 'bes puanlik artis butun yuksekligi kullanir');
  assert.ok(at(4, { gdp: 1.238e14 }) < 0.15);
  assert.equal(at(4, { gdp: 1.4e14 }), 1);
});

test('E-5, E-6: kapali borc grubu Durum ekranindaki toplami yazar; baska yilin isi yiliyla yazar', () => {
  const dlg = read('public/js/gov-dialog.js');
  assert.match(dlg, /k === 'debt' && x\.ev && num\(x\.ev\.calc\.totalDebt\)/);
  assert.match(read('public/js/agenda-panel.js'), /x\.date\.slice\(0, 4\) === today\.slice\(0, 4\) \? fmtGameDate\(x\.date\)\.slice\(0, 5\) : fmtGameDate\(x\.date\)/);
});

test('E-7: gunlukte olay baslatmak ve bitirmek ayri cumle', () => {
  const c = scene({ countries: ['TUR', 'SYR'] });
  const start = c.act('gov:crisis', { start: [{ kind: 'epidemic', size: 1, targets: ['TUR'] }] });
  const end = c.act('gov:crisis', { end: Object.values(c.s.settings.crises).flat()[0].id });
  const say = (r) => LOG.actionLabel('gov:crisis', { action: 'gov:crisis', fields: r.fields || (r.log && r.log.fields) });
  assert.deepEqual([say(start), say(end)], ['olay başlattı', 'olayı bitirdi']);
});

test('E-8: bin trilyonu asan tutar da binlik ayracla yazilir', () => {
  assert.equal(M.moneyText(3348.4e12, '₺').replace(/\s/gu, ' '), '₺3.348,4 Tn');
  assert.equal(M.moneyText(12e6).replace(/\s/gu, ' '), '12 Mn');
});

test('E-10: Model BM adlari ve kisaltmalar haritadaki ulkeyi bulur; hicbir ad iki ulkeye gitmez', () => {
  const ids = JSON.parse(read('public/data/countries-il.geojson')).features.map((f) => f.id);
  const book = new Map();
  for (const id of ids) {
    const n = countryNameOf(id);
    for (const k of new Set([n.name, n.nameTr, ...commonNames(id)].map(foldName))) { assert.ok(!book.has(k), `${k}: ${book.get(k)} ve ${id}`); book.set(k, id); }
  }
  for (const [name, id] of Object.entries({ KKTC: 'CYN', kktc: 'CYN', GKRY: 'CYP', DPRK: 'PRK', 'Republic of Korea': 'KOR', 'Islamic Republic of Iran': 'IRN', 'Syrian Arab Republic': 'SYR', 'Viet Nam': 'VNM', 'State of Palestine': 'PSX',
    'Holy See': 'VAT', 'Lao PDR': 'LAO', 'Ivory Coast': 'CIV', 'Türkiye Cumhuriyeti': 'TUR', 'South Sudan': 'SDS', 'United Republic of Tanzania': 'TZA', 'Russian Federation': 'RUS', ABD: 'USA', 'Büyük Britanya': 'GBR' })) assert.equal(book.get(foldName(name)), id, name);
  assert.equal(book.get('kongo'), undefined, 'iki ulkeye uyan ad yazilmaz');
});

test('P-5: kasanin ya da gelirin milyonda birinden kucuk fark sifirdir: ok, "azaldı" ve tutar yok; buyugu yazar', async () => {
  const WP = await import('../../public/js/world-panel.js');
  const CR = await import('../../public/js/crisis-ui.js');
  const raw = { id: 'ROU', updatedAt: 1, currency: 'RON', econ: { budget: 373e9 }, baseIncome: 4e10, money: { monthly: -6, parts: { inc: 4e10 } } };
  const sum = (monthly) => M.summaryOf({ ...raw, money: { ...raw.money, monthly } }, { owner: 'ROU', state: { items: [], govs: {} } });
  const sub = (monthly) => M.headlineDials({ econ: raw.econ }, sum(monthly), {}, {})[0].sub;
  assert.equal(sub(-6).dir, null);
  assert.equal(sub(-5e6).dir, 'down');
  assert.deepEqual([M.netLeft({ monthly: -6, parts: { inc: 4e10 } }, 373e9), M.netLeft({ monthly: -5e6, parts: { inc: 4e10 } }, 373e9)], [0, -5e6]);
  assert.equal(M.trendOf({ 'econ.budget': 373e9 }, 'econ', 'budget', 373e9 - 1), null);
  assert.equal(M.trendOf({ 'econ.budget': 373e9 }, 'econ', 'budget', 372e9).dir, 'down');
  const row = (budget, budgetDir = null) => ({ owner: 'ROU', name: 'Romanya', stability: '', budget, budgetDir });
  const first = WP.worldNewsStep(null, [row(373e9)], {});
  const same = WP.worldNewsStep(first.base, [row(373e9 - 1)], {});
  assert.equal(same.base.get('ROU').dir, null);
  assert.equal(WP.worldNewsStep(first.base, [row(370e9)], {}).base.get('ROU').dir, 'down');
  const e = (net, share) => ({ inflation: null, growth: null, stability: null, net, share });
  const parts = CR.effectParts({ before: e(-260, -1e-6), after: e(-5e8, -2) }, 'USD', { rates: {} });
  assert.match(parts.find((p) => p.key === 'net').from, /^\$?0/);
});
