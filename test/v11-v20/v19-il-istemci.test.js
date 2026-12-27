// Nomos: kurgusal Model BM kriz haritasi; zararsiz egitim yazilimi. v19 il / vilayet katmaninin istemci mantigi
// (saf islevler, DOM yok): il dosyasinin ayristirilmasi, tembel yukleyici (ayni ulke bir kez, hata sonrasi yeniden),
// ilin cizilip cizilmeyecegi (acik ulke / boyanmis il / gizli il), yuklenecek ulkeler, ayar yamasi, etiket onceligi,
// delege suzgeci, il taban cizgisi. Ayrica countries.js'in il kodunu ulke listesine katmadigi ve il icin sinir
// eylemlerini kapattigi kaynaktan sinanir (tarayici olmadan modul yuklenemez).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';

const ROOT = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});

const A1 = await import('../../public/js/admin1.js');
const S1 = await import('../../shared/admin1.js');

const fc = (adm0, list) => ({ type: 'FeatureCollection', adm0, features: list });
const sq = { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]] };

test('parseAdmin1: yalniz bu ulkenin gecerli illeri, ozellikler tamamlanir', () => {
  const out = A1.parseAdmin1('TUR', fc('TUR', [
    { type: 'Feature', id: 'TUR-1', properties: { name: 'Sirnak', nameTr: 'Şırnak', nameEn: 'Şırnak', type: 'İl', typeEn: 'Province' }, geometry: sq },
    { type: 'Feature', id: 'SYR-1', properties: { name: 'X' }, geometry: sq }, // baska ulke
    { type: 'Feature', id: 'TUR', properties: { name: 'X' }, geometry: sq }, // ulke kodu
    { type: 'Feature', id: 'TUR-2', properties: { name: 'Y' }, geometry: { type: 'Point', coordinates: [0, 0] } },
    { type: 'Feature', id: 'TUR-3', properties: { name: 'Van' }, geometry: sq },
  ]));
  assert.deepEqual(out.map((f) => f.id), ['TUR-1', 'TUR-3']);
  assert.deepEqual(out[1].properties, { adm0: 'TUR', name: 'Van', nameTr: 'Van', nameEn: 'Van', type: '', typeEn: '' });
  assert.deepEqual(A1.parseAdmin1('TUR', null), []);
});

test('tembel yukleyici: ayni ulke bir kez istenir, hata sonrasi yeniden denenebilir, gecersiz kod istenmez', async () => {
  A1.resetAdmin1Cache();
  const calls = [];
  let fail = true;
  const fetchFn = async (url) => {
    calls.push(url);
    if (url.endsWith('/SYR.json') && fail) return { ok: false, status: 500, json: async () => ({}) };
    if (url.endsWith('index.json')) return { ok: true, json: async () => ({ countries: { TUR: { n: 81, bytes: 1 }, MCO: { n: 1, bytes: 1 } } }) };
    return { ok: true, json: async () => fc('TUR', [{ type: 'Feature', id: 'TUR-1', properties: {}, geometry: sq }]) };
  };
  const [a, b] = await Promise.all([A1.loadAdmin1Country('TUR', fetchFn), A1.loadAdmin1Country('TUR', fetchFn)]);
  assert.equal(a, b);
  assert.equal(calls.filter((u) => u.endsWith('/TUR.json')).length, 1);
  await assert.rejects(A1.loadAdmin1Country('SYR', fetchFn));
  fail = false;
  await A1.loadAdmin1Country('SYR', fetchFn);
  assert.equal(calls.filter((u) => u.endsWith('/SYR.json')).length, 2);
  assert.deepEqual(await A1.loadAdmin1Country('../x', fetchFn), []);
  assert.ok(calls.every((u) => u.startsWith('/data/admin1/')));
  assert.equal(A1.admin1CountOf('TUR'), null, 'dizin istenmeden sayi yok');
  await A1.loadAdmin1Index(fetchFn);
  assert.equal(A1.admin1CountOf('TUR'), 81);
  assert.equal(A1.admin1CountOf('MCO'), 1);
  assert.equal(A1.admin1CountOf('QQQ'), 0);
  A1.resetAdmin1Cache();
});

test('provinceShown: acik ulkenin her ili; kapali ulkede yalniz degisikligi olan il; gizli il hic', () => {
  const open = new Set(['TUR']);
  assert.equal(S1.provinceShown('TUR-1', { open, override: null }), true);
  assert.equal(S1.provinceShown('SYR-1', { open, override: null }), false);
  assert.equal(S1.provinceShown('SYR-1', { open, override: { code: 'SYR-1', style: {} } }), true, 'boyanmis il sinirlar kapaliyken de cizilir');
  assert.equal(S1.provinceShown('TUR-1', { open, override: { hidden: true } }), false);
  assert.equal(S1.provinceShown('TUR', { open, override: null }), false, 'ulke kodu il degil');
});

test('admin1CountriesToLoad: acik ulkeler + il degisikliklerinin ulkeleri; ulke degisikligi dosya istetmez', () => {
  assert.deepEqual(S1.admin1CountriesToLoad({ admin1: { TUR: 'public', SYR: 'admin', bad: 'x' } }, { 'IRQ-12': {}, LBN: {}, 'TUR-5': {} }), ['IRQ', 'SYR', 'TUR']);
  assert.deepEqual(S1.admin1CountriesToLoad(null, null), []);
});

test('delege suzgeci: yalniz herkese acik ulkeler; bos kalirsa alan yok; Kriz Masasi hepsini gorur', () => {
  const st = { zoom: 5, admin1: { TUR: 'public', SYR: 'admin' } };
  assert.deepEqual(S1.settingsForViewer(st, false), { zoom: 5, admin1: { TUR: 'public' } });
  assert.equal(S1.settingsForViewer(st, true), st);
  assert.deepEqual(S1.settingsForViewer({ zoom: 5, admin1: { SYR: 'admin' } }, false), { zoom: 5 });
  assert.equal(st.admin1.SYR, 'admin', 'girdi degismez');
});

test('admin1Patch / admin1ModeOf: secilen ulke degisir, digerleri kalir, kapatma anahtari siler', () => {
  const settings = { admin1: { TUR: 'public', SYR: 'admin' } };
  assert.equal(A1.admin1ModeOf(settings, 'TUR'), 'public');
  assert.equal(A1.admin1ModeOf(settings, 'IRQ'), '');
  assert.deepEqual(A1.admin1Patch(settings, 'IRQ', 'admin'), { settings: { admin1: { TUR: 'public', SYR: 'admin', IRQ: 'admin' } } });
  assert.deepEqual(A1.admin1Patch(settings, 'TUR', ''), { settings: { admin1: { SYR: 'admin' } } });
  assert.deepEqual(settings.admin1, { TUR: 'public', SYR: 'admin' }, 'girdi degismez');
  assert.deepEqual(A1.admin1Patch(null, 'TUR', 'public'), { settings: { admin1: { TUR: 'public' } } });
});

test('etiket onceligi ve yazi boyutu: ayni olcude ulke adi il adinin onunde; boyanmis il degisikliksiz ulkenin onunde', () => {
  const country = A1.labelPriority({ selected: false, changed: false, province: false, s: 40 });
  const prov = A1.labelPriority({ selected: false, changed: false, province: true, s: 400 });
  const provChanged = A1.labelPriority({ selected: false, changed: true, province: true, s: 40 });
  assert.ok(country > prov);
  assert.ok(provChanged > country);
  assert.ok(A1.labelPriority({ selected: true, changed: false, province: true, s: 1 }) > provChanged);
  assert.equal(A1.provinceLabelFont(20), 13);
  assert.equal(A1.provinceLabelFont(10), 9);
});

test('il taban cizgisi: kesik ve ulke cizgisinden ayirt edilir, dolgu tik tutacak kadar', () => {
  const base = { color: '#94a3b8', weight: 0.8, opacity: 0.9, fill: true, fillColor: '#94a3b8', fillOpacity: 0.001, dashArray: null };
  const st = A1.provinceBaseStyle(base);
  assert.ok(st.dashArray, 'kesik cizgi');
  assert.equal(st.color, base.color, 'renk anlam tasimaz: tema rengi');
  assert.ok(st.fillOpacity > 0 && st.fillOpacity < 0.01);
  assert.ok(st.weight >= 0.7);
  assert.equal(base.dashArray, null, 'girdi degismez');
});

test('adlar: etkin dilde asil ad ve tur adi', () => {
  const f = { id: 'TUR-1', properties: { name: 'Sirnak', nameTr: 'Şırnak', nameEn: 'Şırnak', type: 'İl', typeEn: 'Province' } };
  assert.equal(A1.provinceOriginalName(f, 'tr'), 'Şırnak');
  assert.equal(A1.provinceOriginalName({ id: 'X-1', properties: { name: 'Mdina', nameEn: '' } }, 'en'), 'Mdina');
  assert.equal(A1.provinceTypeName(f, 'en'), 'Province');
  assert.equal(A1.provinceTypeName(f, 'tr'), 'İl');
  assert.equal(A1.provinceOriginalName(null, 'tr'), '');
});

test('countries.js: il kodu ulke listelerine girmez, sinir eylemleri il icin kapali, iller ulkelerin ustunde', () => {
  // v19: countries.js bolundu; sayimlar ve islev govdeleri butun countries dosyalarinin birlesiminde (her parca tek dosyada)
  const src = ['countries', 'countries-core', 'countries-geo', 'countries-draft', 'countries-labels', 'countries-border',
    'countries-transfer', 'countries-splitmerge', 'countries-capitals']
    .map((n) => fs.readFileSync(new URL(`public/js/${n}.js`, ROOT), 'utf8').replace(/\r\n/g, '\n')).join('\n');
  // ulke listesi gezen eski kalip (features + degisiklik kodlari) yalniz cizim ve etiket yerlerinde kalir
  const raw = src.match(/new Set\(\[\.\.\.features\.keys\(\), \.\.\.Object\.keys\(/g) || [];
  assert.equal(raw.length, 2, 'applyAll ve etiketler disinda ulke kumesi countryCodesOf ile kurulur');
  assert.ok((src.match(/countryCodesOf\(/g) || []).length >= 5);
  const cco = src.slice(src.indexOf('function countryCodesOf'), src.indexOf('\n}\n', src.indexOf('function countryCodesOf')));
  assert.match(cco, /if \(!isProvinceCode\(code\)\) out\.add\(code\)/, 'countryCodesOf il kodunu atar');
  for (const fn of ['function borderEditTarget', 'function selectedGiverSide', 'function splitTarget', 'function mergeSource', 'export function countryAt']) {
    const body = src.slice(src.indexOf(fn), src.indexOf('\n}\n', src.indexOf(fn)));
    assert.match(body, /isProvinceCode/, `${fn} il kodunu ayirir`);
  }
  assert.match(src, /if \(!prov\) raiseProvinces\(\)/);
});
