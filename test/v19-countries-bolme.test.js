// Zorby Map: kurgusal Model BM kriz haritasi. v19: public/js/countries.js bolmesinin kalici bekcisi. Zararsiz arayuz
// kodu. Giris dosyasi (countries.js) ozgun 68 adi ayni nesne olarak yeniden disa aktarir; yeni modullerde baglam notu ve
// LF; hicbir modul giris dosyasini ice aktarmaz; dis modullerin degerlendirme sirasini countries-core.js'in ozgun ice
// aktarma blogu belirler; ust duzey yan etki (beforeunload dinleyicisi) bir kez. Bayt bayt tasima denetimi bir kerelik
// betiktir: docs/denetim/v19-2026-11-22/bolme-betikleri/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';

const ROOT = new URL('../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});
const memory = new Map([['zorby.lang', 'tr']]);
globalThis.localStorage = { getItem: (k) => (memory.has(k) ? memory.get(k) : null), setItem: (k, v) => { memory.set(k, String(v)); }, removeItem: (k) => { memory.delete(k); } };
globalThis.window = globalThis;
const winAdds = [];
globalThis.addEventListener = (ev) => { winAdds.push({ ev, stack: String(new Error().stack) }); };
globalThis.removeEventListener = () => {};
globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({}) });
globalThis.document = {
  documentElement: {}, body: {}, head: {}, createElement: () => ({ style: {}, classList: { add() {}, remove() {} } }),
  getElementById: () => null, addEventListener: () => {}, removeEventListener: () => {},
};

const read = (rel) => fs.readFileSync(new URL(rel, ROOT), 'utf8');
const MODS = ['core', 'geo', 'draft', 'labels', 'border', 'transfer', 'splitmerge', 'capitals'];
const NEW = MODS.map((m) => `public/js/countries-${m}.js`);
const ALL = ['public/js/countries.js', ...NEW];

// Bolmeden once countries.js'in disa aktardigi adlar ve simdi geldikleri modul
const FROM = {
  core: ['NEUTRAL_OVERRIDE_STYLE', 'NEW_OVERRIDE_VISIBILITY', 'getCountryFeature', 'isProvinceCode', 'provinceInfo', 'trNameOf',
    'getOriginalName', 'admin1Count', 'admin1Mode', 'setAdmin1Mode', 'selectProvinceCountry', 'admin1Debug', 'countryAt',
    'focusCountry', 'geometryFocusBounds', 'countryFocusBounds', 'initCountries', 'init', 'forEachBaseFeature', 'countriesReady'],
  geo: ['geoErrorText', 'countPositions', 'splitGeometry', 'mergeGeometries', 'validatePolygonGeometry', 'runGeo'],
  draft: ['countryView', 'isCountryRemoved', 'hasCountryDraft', 'visibilityReachesOutside', 'getCountryNames', 'getCountryName',
    'effectiveCountryGeometry', 'pickCountryLayerId', 'defaultCountryLayerId', 'updateCountry', 'countryUpdateOp', 'outsideViewers',
    'chainHasDraft', 'discardDrafts', 'draftKeptItems', 'pendingRelatedItem', 'pendingRelated', 'linkedChangesEn', 'publishCountry',
    'publishItem'],
  labels: ['poleOfInaccessibility', 'countryLabelInfo', 'countryLabelDebug'],
  border: ['VIEW_VERTEX_LIMIT', 'beginBorderEdit', 'isBorderEditDirty', 'confirmLeaveBorderEdit', 'endBorderEdit'],
  capitals: ['capitalFor', 'capitalsSnapshot', 'capitalsDebug', 'openCapitalPicker'],
};

// SPEC-v44 3.4: bolme, birlestirme ve aktarma masanin isidir; giris dosyasindan verilmez ki delegeye inmesin
const DESK = {
  transfer: ['canTransfer', 'transferGiverName', 'nextReceiverKey', 'transferDialog', 'transferWithPolygon'],
  splitmerge: ['restoreOverlaps', 'restoreCountry', 'canSplit', 'splitWithLine', 'canMerge', 'onPick'],
};

const countries = await import('../public/js/countries.js');
const mods = {};
for (const m of MODS) mods[m] = await import(`../public/js/countries-${m}.js`);

test('v19 countries bolmesi: giris dosyasi ozgun adlardan herkese gereken 58 adi ayni nesne olarak verir, fazlasini vermez', () => {
  const expected = Object.values(FROM).flat();
  assert.equal(expected.length, 58);
  for (const [m, names] of Object.entries(DESK)) for (const n of names) assert.equal(typeof mods[m][n], 'function', `countries-${m}.js ${n}`);
  assert.deepEqual(Object.keys(countries).sort(), [...expected].sort(), 'disa aktarim kumesi');
  for (const [m, names] of Object.entries(FROM)) {
    for (const n of names) {
      assert.ok(Object.hasOwn(mods[m], n), `countries-${m}.js ${n} disa aktarir`);
      assert.notEqual(countries[n], undefined, `countries.js ${n} disa aktarir`);
      assert.equal(countries[n], mods[m][n], `${n} ayni nesne`);
      assert.deepEqual(MODS.filter((o) => Object.hasOwn(mods[o], n)), [m], `${n} tek modulden`);
    }
  }
  assert.equal(countries.init, countries.initCountries);
});

test('v19 countries bolmesi: baglam notu, LF; giris dosyasi yalniz export-from, ilk satiri countries-core.js', () => {
  for (const rel of ALL) {
    const s = read(rel);
    assert.match(s.split('\n')[0], /^\/\/ Zorby Map: kurgusal Model BM kriz haritasi\. /, `${rel} baglam notu`);
    assert.equal(s.includes('\r'), false, `${rel} LF`);
  }
  assert.equal(read('test/v19-countries-bolme.test.js').includes('\r'), false);
  const facade = read('public/js/countries.js').split('\n').filter((l) => l && !l.startsWith('//'));
  for (const l of facade) assert.match(l, /^(export \{.*|\s+[\w$, ]+,|\} from '\.\/countries-\w+\.js';)$/, `giris dosyasinda yalniz yeniden disa aktarim: ${l}`);
  assert.equal(read('public/js/countries.js').match(/from '(\.\/[\w-]+\.js)'/)[1], './countries-core.js', 'ilk istenen modul cekirdek');
});

test('v19 countries bolmesi: ice aktarma grafi; dis modullerin sirasi cekirdekte, geo saf, giris dosyasina geri donus yok', () => {
  const specs = (rel) => [...read(rel).matchAll(/^(?:import|export) [^;]*? from '([^']+)';/gms)].map((m) => m[1]);
  const coreSpecs = specs('public/js/countries-core.js');
  const external = coreSpecs.filter((s) => !s.startsWith('./countries-'));
  // ozgun countries.js'in ice aktarma blogu, ayni sirayla ve yeni modullerden once
  // SPEC-v29 2.2 (kol A): cekirdek komitenin sinir tabanina gore tek ulke dosyasini yukler; dosya adlari ve taban kurali
  // shared/border-base.js'te (sunucu ayni kurali kullanir). Ozgun bloktan sonra, countries-* modullerinden once.
  // SPEC-v30 (kol A): 180. meridyen dikisi (public/js/world-seam.js, saf, ice aktarmasi yok) cekirdekte de ice aktarilir;
  // countries-* modulleri (baskent, etiket, aktarma) ayni kurali kullanir. Ayni yerde: ozgun bloktan sonra.
  // SPEC-v30 son duzeltme: surukleme ici yeniden konumlama denetimi (public/js/world-jump.js, ice aktarmasi yok).
  // SPEC-v33 3.2: govde sinifi gozlemcisi (public/js/shell-flags.js, ice aktarmasi yok).
  // SPEC-v33 3.7: ad olcegi okumasi (public/js/map-calm.js, ice aktarmasi yok).
  // SPEC-v44 3.4: kisa sinir verisi ve damgali adres (ikisi de ice aktarmasiz). Cekirdek draw.js'i ve masanin iki modulunu (DESK)
  // istemez; draw.js'i yalniz onlar ister.
  // SPEC-v46 3.6: ilin sahibi haritadan (public/js/province-owner.js, saf, ice aktarmasi yok).
  // v49 kol I: odaklamanin ana karasi (public/js/view-copy.js mainlandOf; render.js ve map.js zaten once ice aktarir, siralama degismez).
  assert.deepEqual(external, ['./render.js', '/shared/i18n.js', '/shared/colors.js', '/shared/visibility.js',
    '/shared/schema.js', './map.js', './leaving.js', '/shared/admin1.js', './admin1.js', '/shared/border-base.js', '/shared/ring-pack.js', './asset.js', './world-seam.js', './view-copy.js', './world-jump.js', './shell-flags.js', './map-calm.js', './province-owner.js']);
  assert.equal(coreSpecs.findIndex((s) => s.startsWith('./countries-')), external.length, 'yeni moduller ozgun bloktan sonra');
  for (const rel of NEW) {
    const list = specs(rel);
    assert.equal(list.includes('./countries.js'), false, `${rel} giris dosyasini ice aktarmaz`);
    assert.equal(/import\(/.test(read(rel).replace(/^\s*\/\/.*$/gm, '')), false, `${rel} dinamik ice aktarma yok`);
    for (const s of list.filter((x) => !x.startsWith('./countries-') && !(x === './draw.js' && /-(transfer|splitmerge)\.js$/.test(rel)))) assert.ok(external.includes(s), `${rel}: ${s} cekirdekte de ice aktarilir (degerlendirme sirasi)`);
  }
  for (const rel of ALL.filter((x) => !/-(transfer|splitmerge)\.js$/.test(x))) assert.equal(specs(rel).some((x) => /countries-(transfer|splitmerge)\.js$/.test(x)), false, `${rel} masa modullerini istemez`);
  assert.equal(specs('public/js/countries-geo.js').some((s) => s.startsWith('./countries-')), false, 'geometri modulu baska countries modulune dayanmaz');
});

test('v19 countries bolmesi: ust duzey beforeunload dinleyicisi bir kez ve countries-border.js\'ten', () => {
  const mine = winAdds.filter((a) => /countries(-\w+)?\.js/.test(a.stack));
  assert.deepEqual(mine.map((a) => a.ev), ['beforeunload']);
  assert.match(mine[0].stack, /countries-border\.js/);
});
