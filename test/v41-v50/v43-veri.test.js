// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v43 bolum 1: gomulu resmi veri dosyasi, uretici ve cevirme.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { uret, yaz, KOD, YIL_TABANI } from '../../tools/veri/ulke-verisi.mjs';
import { REAL_INDICATORS, realRow, realSummary, officialOf, composeReal, groupKind, scoreStep, accessStep, hungerStep } from '../../shared/gov-real.js';
import { GOV_FIELDS, LEVEL_KEYS } from '../../shared/gov.js';

const METIN = fs.readFileSync(new URL('../../public/data/ulke-verisi.json', import.meta.url), 'utf8');
const VERI = JSON.parse(METIN);
const HARITA = new Set(JSON.parse(fs.readFileSync(new URL('../../public/data/countries-50m.geojson', import.meta.url), 'utf8')).features.map((f) => f.properties.code));

test('dosya: kaynak, lisans, tarih ve gostergeler yazili; degerler 2016 ve sonrasi, sonlu', () => {
  assert.equal(VERI.lisans, 'CC BY 4.0');
  assert.match(VERI.alindi, /^\d{4}-\d{2}-\d{2}$/);
  assert.deepEqual(VERI.gostergeler.map((x) => x[0]), REAL_INDICATORS.map((x) => x.code), 'gosterge numarasi kartta saklanir: sira degismez');
  assert.equal(new Set(REAL_INDICATORS.map((x) => x.code)).size, REAL_INDICATORS.length);
  assert.ok(METIN.length < 130_000, `${METIN.length} bayt`);
  for (const [id, row] of Object.entries(VERI.ulkeler)) {
    assert.equal(row.length, REAL_INDICATORS.length + 1, id);
    assert.ok(['HIC', 'UMC', 'LMC', 'LIC'].includes(row[0]), `${id} ${row[0]}`);
    for (const x of row.slice(1)) if (x !== 0) assert.ok(Number.isFinite(x[0]) && x[1] >= YIL_TABANI && x[1] <= 2026, `${id} ${x}`);
  }
});

test('kod eslemesi: haritadaki SDS, KOS, PSX; veri vermeyen yerler ve devlet ogesi null', () => {
  for (const [wb, map] of Object.entries(KOD)) { assert.ok(realRow(VERI, map), map); assert.equal(realRow(VERI, wb), null, wb); }
  for (const id of ['TWN', 'VAT', 'SAH', 'SOL', 'CYN', 'KAS', 'itm_abc', 'toString', '', undefined]) assert.equal(realRow(VERI, id), null, String(id));
  assert.deepEqual(Object.keys(VERI.ulkeler).filter((k) => !HARITA.has(k)), ['CHI', 'GIB'], 'haritada olmayan (birlesik ya da kucuk) yer bolusturulmez');
  assert.deepEqual(realSummary(realRow(VERI, 'TUR')), { population: [85878556, 2025, 3], gdp: [1597293229287, 2025, 0], group: 'UMC' });
  assert.equal(realSummary(null), null);
});

// Kucuk ham klasor: uretici kurallari gercek indirme olmadan
function ham(satirlar) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-ham-'));
  const koy = (ad, v) => fs.writeFileSync(path.join(dir, `${ad}.json`), JSON.stringify(v));
  const ulke = (id, iso2Code, region, grup) => ({ id, iso2Code, region: { id: region }, incomeLevel: { id: grup } });
  koy('alma', { tarih: '2026-12-17' });
  koy('country', [{ page: 1 }, [ulke('TUR', 'TR', 'ECS', 'UMC'), ulke('SSD', 'SS', 'SSF', 'LIC'), ulke('WLD', '1W', 'NA', 'NA')]]);
  for (const { code } of REAL_INDICATORS) {
    const seri = ['GC.REV.XGRT.GD.ZS', 'GC.XPN.TOTL.GD.ZS', 'GC.XPN.INTP.ZS'].includes(code);
    koy(seri ? `${code}.seri` : code, [{ lastupdated: '2026-11-11' }, (satirlar[code] || []).map(([iso3, iso2, date, value]) => (
      { indicator: { id: code }, country: { id: iso2, value: '' }, countryiso3code: iso3, date: String(date), value }))]);
  }
  return dir;
}

test('uretici: 2016 oncesi ve toplu kayit alinmaz, butce ucu ayni yildan, kaynagin hatali satirlari elenir, cikti bayt bayt ayni', () => {
  const dir = ham({
    'NY.GDP.MKTP.CD': [['TUR', 'TR', 2025, 100e9], ['SSD', 'SS', 2015, 5e9], ['WLD', '1W', 2025, 1e14]],
    'GOV_WGI_PV.SC': [['TUR', 'TR', 2025, 50.16651], ['TUR', '', 2025, 83]], // Tayvan satiri baska ulkenin uc harfli koduyla geliyor
    'GC.REV.XGRT.GD.ZS': [['TUR', 'TR', 2024, 31], ['TUR', 'TR', 2023, 30], ['TUR', 'TR', 2022, 29], ['SSD', 'SS', 2023, 79265]],
    'GC.XPN.TOTL.GD.ZS': [['TUR', 'TR', 2024, 35], ['TUR', 'TR', 2022, 33], ['SSD', 'SS', 2023, 167202]],
    'GC.XPN.INTP.ZS': [['TUR', 'TR', 2022, 11], ['SSD', 'SS', 2023, 1]],
    'FR.INR.LEND': [['TUR', 'TR', 2025, 0]],
  });
  try {
    const v = uret(dir);
    const al = (id, code) => v.ulkeler[id][REAL_INDICATORS.findIndex((x) => x.code === code) + 1];
    assert.deepEqual(Object.keys(v.ulkeler), ['SDS', 'TUR']);
    assert.deepEqual(al('TUR', 'NY.GDP.MKTP.CD'), [100e9, 2025]);
    assert.equal(al('SDS', 'NY.GDP.MKTP.CD'), 0, '2015 alinmaz');
    assert.deepEqual(al('TUR', 'GOV_WGI_PV.SC'), [50.167, 2025]);
    assert.deepEqual(['GC.REV.XGRT.GD.ZS', 'GC.XPN.TOTL.GD.ZS', 'GC.XPN.INTP.ZS'].map((k) => al('TUR', k)), [[29, 2022], [33, 2022], [11, 2022]]);
    assert.equal(al('SDS', 'GC.REV.XGRT.GD.ZS'), 0, 'GSYIH nin 792 kati gelir: kaynak hatasi');
    assert.equal(al('TUR', 'FR.INR.LEND'), 0, 'sifir kredi faizi bos hucredir');
    assert.equal(yaz(v), yaz(uret(dir)));
    assert.deepEqual(JSON.parse(yaz(v)), v);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('derece esikleri', () => {
  assert.deepEqual([0, 16.6, 16.7, 50, 66.7, 83.4, 100].map(scoreStep), [0, 0, 1, 3, 4, 5, 5]);
  assert.deepEqual([0, 19.9, 20, 40, 60, 80, 94.9, 95, 100].map(accessStep), [0, 0, 1, 2, 3, 4, 4, 5, 5]);
  assert.deepEqual([2.5, 2.6, 5, 15, 25, 35, 56].map(hungerStep), [0, 1, 2, 3, 4, 5, 5]);
  assert.deepEqual(['HIC', 'UMC', 'LMC', 'LIC'].map(groupKind), ['rich', 'middle', 'middle', 'fragile']);
});

test('Turkiye: SPEC tablosundaki ceviriler (kur 40)', () => {
  const o = officialOf(realRow(VERI, 'TUR'), 40);
  const f = o.fields;
  const Y = 63.89e12;
  assert.equal(f['econ.gdp'], Y);
  assert.deepEqual([f['econ.inflation'], f['econ.interestRate'], f['econ.gdpGrowth'], f['econ.population']], [34.9, 57.6, 3.6, 85878556]);
  assert.deepEqual(o.f['econ.interestRate'], [57.604, 2025, 11], 'kredi faizi yok: mevduat faizi, hangisi oldugu numarasindan okunur');
  assert.equal(f['econ.unemployed'], Math.round(36882225 * 0.0852));
  assert.deepEqual([f['people.age0to14'], f['people.age15to64'], f['people.age65plus']], [21, 68.4, 10.6]);
  assert.deepEqual(['stability', 'corruption', 'judiciary', 'governmentControl', 'energyDistribution', 'communications'].map((k) => f[`welfare.${k}`]),
    ['moderate', 'moderate', 'low', 'moderate', 'veryHigh', 'high']);
  assert.deepEqual([f['health.infantMortality'], f['health.doctors'], f['health.lifeYears'], f['health.malnutrition']], [0.8, 22.4, 77.4, 'none']);
  const { card, dr } = composeReal(realRow(VERI, 'TUR'), { currency: 'TRY', perUsd: 40 });
  const [loan] = card.loans;
  assert.deepEqual([loan.cur, loan.amount], ['USD', 188.6e9]);
  const total = Y * 0.25513;
  const outlay = (Y * 0.33028) / 12;
  assert.ok(Math.abs(card.econ.debt + loan.amount * 40 - total) < 1, 'ic borc toplamdan kalandir');
  assert.ok(Math.abs((total * dr) / 1200 - outlay * 0.11042) < outlay * 1e-4 && loan.rate === dr, `${dr}`);
  assert.ok(Math.abs(card.baseExpense + (total * dr) / 1200 - outlay) < 2, 'faiz giderden ayrilir, toplam ayni');
});

test('butun ulkeler: cevrilen alan oyunun alanidir ve kaynaklidir; borcu bilinmeyende faiz ayrilmaz; kaynagi olmayan alan bos', () => {
  const known = new Set(Object.entries(GOV_FIELDS).flatMap(([s, l]) => l.map((x) => `${s}.${x.key}`)));
  for (const id of Object.keys(VERI.ulkeler)) {
    const row = realRow(VERI, id);
    const o = officialOf(row, 1);
    for (const [k, v] of Object.entries(o.fields)) {
      assert.ok(known.has(k) && o.f[k], `${id} ${k}`);
      assert.ok(LEVEL_KEYS.includes(v) || Number.isFinite(v), `${id} ${k} ${v}`);
    }
    const { card, filled, dr } = composeReal(row, { currency: 'USD', perUsd: 1 });
    assert.deepEqual(filled, []);
    assert.equal(card.real.fill, undefined);
    for (const k of ['budget', 'minWage', 'avgWage', 'debtLimit', 'foreignOwnership', 'debtDue']) assert.equal(card.econ[k], undefined, `${id} ${k}`);
    if (card.econ.debt === undefined) {
      assert.equal(dr, null, id);
      assert.ok(!(card.loans || []).some((l) => l.rate), id);
    } else assert.ok(dr >= 0 && dr <= 60 && card.econ.debt >= 0, `${id} ${dr}`);
  }
});

test('doldurma: yalniz bos alanlar, gelir grubunun tipinden, kendi nufusuyla; isaretli', () => {
  const row = realRow(VERI, 'PRK'); // GSYIH si bilinmiyor
  const a = composeReal(row, { currency: 'USD', perUsd: 1 }).card;
  assert.equal(a.econ.gdp, undefined);
  const { card: b, filled } = composeReal(row, { currency: 'USD', perUsd: 1, fill: true });
  assert.equal(b.econ.gdp, Number((b.econ.population * 1000).toPrecision(3)), 'dusuk gelir: kirilgan tipin kisi basi degeri');
  for (const s of ['econ', 'welfare', 'health', 'people']) for (const [k, v] of Object.entries(a[s] || {})) assert.equal(b[s][k], v, `resmi ${k} degismez`);
  assert.deepEqual([...filled].sort(), [...b.real.fill].sort());
  assert.ok(!filled.some((k) => b.real.f[k]), 'resmi alan oyun degeri diye yazilmaz');
  assert.equal(composeReal(row, { base: b, currency: 'USD', perUsd: 1, official: false, fill: true }).filled.length, 0, 'ikinci kez doldurulacak alan yok');
});
