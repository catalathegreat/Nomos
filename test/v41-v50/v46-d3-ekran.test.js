// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v46 O17: catismanin sonucu hemen yazilir, harita animasyon
// bitene dek ikonlarin eski halini gosterir; O19, Y4 ve AR-19...25 ekran isleri.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { store } from '../yardimcilar/v25-komutanlik-ortak.js';
import { govField } from '../../shared/gov.js';

const marker = (id, lng, count) => ({ id, type: 'marker', title: id, layerId: 'l', forces: [{ typeId: 'p', count }], geometry: { type: 'Point', coordinates: [lng, 33] } });
const shown = (id) => { const it = store.view().itemsById.get(id); return it && [it.geometry.coordinates[0], it.forces[0].count]; };
const patch = (...upsert) => store.applyPatch({ rev: 2, items: { upsert, remove: [] } });
const scene = () => {
  store.setState({ ...store.raw, me: { id: 'm', role: 'admin' }, layers: [{ id: 'l', order: 1, visibility: { mode: 'public' } }], items: [marker('a', 35, 100), marker('b', 36, 80), marker('c', 37, 60)] });
  store.holdItems(new Set(['35,33', '36,33']));
};

test('O17: oynayan ikonlar eski halinde cizilir, ham durum yeni; bitince yalniz onlar yeniden cizilir', () => {
  scene();
  patch(marker('a', 35.5, 70), marker('c', 38, 60));
  assert.deepEqual([shown('a'), shown('b'), shown('c')], [[35, 100], [36, 80], [38, 60]], 'catismada olmayan ikon beklemez');
  assert.equal(store.rawItem('a').forces[0].count, 70);
  const seen = [];
  const off = store.on('change', (d) => seen.push(d));
  store.releaseHeld();
  store.releaseHeld();
  off();
  assert.deepEqual(shown('a'), [35.5, 70]);
  assert.deepEqual(seen.map((d) => [d.full, d.items.upsert]), [[false, ['a']]]);
});

test('O17: ayni ikona gelen ikinci yama (geri al, elle tasima) beklemez; silinen ikon durmaz; tam durum hepsini birakir', () => {
  scene();
  patch(marker('a', 35.5, 70), marker('b', 36, 20));
  patch(marker('a', 35, 100.5));
  assert.deepEqual([shown('a'), shown('b')], [[35, 100.5], [36, 80]]);
  store.applyPatch({ rev: 3, items: { upsert: [], remove: ['b'] } });
  assert.equal(shown('b'), undefined);
  scene();
  patch(marker('b', 36, 20));
  store.setState({ ...store.raw });
  assert.deepEqual(shown('b'), [36, 20]);
});

test('O17: taraf gozunde eski hal de suzulur: gizli katmandaki ikon animasyon surerken de gorunmez', () => {
  scene();
  store.raw.profiles = [{ id: 'd', role: 'delegate', username: 'd', displayName: 'D' }];
  store.raw.layers = [{ id: 'l', order: 1, visibility: { mode: 'admin' } }];
  store.setViewAs('d');
  patch(marker('a', 35.5, 70));
  assert.equal(shown('a'), undefined);
  store.setViewAs(null);
  store.releaseHeld();
});

test('AR-19: ilerlemeden sonra deger oynadiysa ozet yalniz degisimi yazar; oynamadiysa son deger ve fark', async () => {
  const M = await import('../../public/js/gov-model.js');
  const gdp = govField('econ', 'gdp');
  const flat = (x) => x.replace(/\u00a0/g, ' ');
  assert.equal(flat(M.stepText(gdp, 'GSYİH', 2.87e12, 2.9e12, '₺', 2.9e12)), 'GSYİH: ₺2,9 Tn (+₺30 Mr)');
  assert.equal(flat(M.stepText(gdp, 'GSYİH', 2.87e12, 2.9e12, '₺', 1.7e12)), 'GSYİH: +₺30 Mr');
});

test('AR-18: "Ben kimim" ulke ve il sayisini ayri verir', async () => {
  const { whoAmI } = await import('../../public/js/shell.js');
  const w = whoAmI({ me: { id: 'a' }, countries: { TUR: {}, 'SYR-138': { owner: 'TUR' }, 'SYR-139': { owner: 'TUR' } } });
  assert.deepEqual([w.countryCount, w.provinceCount], [1, 2]);
});
