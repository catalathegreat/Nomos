// Zorby Map: kurgusal Model BM kriz haritasi. SPEC-v17 6 (kol D): doseme sagligi (public/js/tile-health.js). Zararsiz
// arayuz kodu; DOM ve Leaflet yok. Gecis kurali: son 20 sonucta en az 6 hata ve oran en az 0,7 ya da 8 sn boyunca hicbir
// doseme gelmemesi. Leaflet'in 'load' olayi basari sayilmaz (U-18): modulde onu karsilayan bir giris yok, denetleyici
// testi (v17-altlik-gecis) olayi dinlemedigini ayrica sinar. Esri gri dosemesi (empty) oranda yok ama agi kanitlar.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const { createTileHealth, TILE_HEALTH_DEFAULTS } = await import('../public/js/tile-health.js');

test('varsayilanlar SPEC degerleri; disa acik yuz yalniz bes olay ve karar', () => {
  assert.deepEqual({ ...TILE_HEALTH_DEFAULTS }, { windowSize: 20, minErrors: 6, errorRatio: 0.7, stallMs: 8000 });
  assert.ok(Object.isFrozen(TILE_HEALTH_DEFAULTS));
  const h = createTileHealth();
  for (const k of ['reset', 'request', 'load', 'empty', 'error', 'abort', 'verdict', 'stallDueAt']) assert.equal(typeof h[k], 'function', k);
  assert.equal('loaded' in h || 'layerLoad' in h, false, "Leaflet 'load' karsiligi yok");
  assert.deepEqual(h.verdict(0), { fallback: false, reason: null });
});

// [aciklama, olay dizisi (y = load, h = error), beklenen]
const TABLE = [
  ['tek hata', 'h', false],
  ['5 hata 0 basari (esik 6)', 'hhhhh', false],
  ['6 hata 0 basari', 'hhhhhh', true],
  ['30 dosemede 3 hata', 'yyyyyyyyyyhyyyyyyyyyhyyyyyyyyh', false],
  ['6 hata 3 basari (oran 0,67)', 'yyyhhhhhh', false],
  ['7 hata 3 basari (oran 0,70)', 'yyyhhhhhhh', true],
  ['pencere: eski 10 hata sonra 20 basari', 'hhhhhhhhhh' + 'y'.repeat(20), false],
  ['pencere: 14 basari sonra 6 hata (oran 0,3)', 'y'.repeat(14) + 'hhhhhh', false],
  ['20 basari sonra 20 hata', 'y'.repeat(20) + 'h'.repeat(20), true],
  ['seyrek hata: her 4 dosemeden 1', 'yyyh'.repeat(10), false],
];

for (const [name, seq, want] of TABLE) {
  test(`hata kurali: ${name} -> ${want ? 'gecis' : 'gecis yok'}`, () => {
    const h = createTileHealth();
    let t = 0;
    for (const c of seq) {
      h.request(t);
      t += 5;
      if (c === 'y') h.load(t); else h.error(t);
      t += 5;
    }
    const v = h.verdict(t);
    assert.equal(v.fallback, want, JSON.stringify(v));
    if (want) assert.equal(v.reason, 'errors');
  });
}

test('abort: 35 istek 35 hata 40 ms icinde tetikler (olculen tarayici sirasi)', () => {
  const h = createTileHealth();
  for (let i = 0; i < 35; i++) h.request(0);
  let hit = null;
  for (let i = 0; i < 35; i++) {
    h.error(25 + i);
    if (!hit && h.verdict(25 + i).fallback) hit = 25 + i;
  }
  assert.equal(hit, 30, 'altinci hatada');
});

test('askida: 35 istek, hic sonuc yok; 8 sn dolmadan gecis yok, dolunca yalniz stall', () => {
  const h = createTileHealth();
  for (let i = 0; i < 35; i++) h.request(100 + i);
  assert.equal(h.stallDueAt(), 8100, 'saat ilk istekte baslar');
  assert.deepEqual(h.verdict(8099), { fallback: false, reason: null });
  assert.deepEqual(h.verdict(8100), { fallback: true, reason: 'stall' });
  assert.deepEqual(h.verdict(9000), { fallback: true, reason: 'stall' });
});

test('stall saati her sonucta yeniden baslar; bekleyen istek kalmayinca durur', () => {
  const h = createTileHealth();
  h.request(0); h.request(0); h.request(0);
  h.load(3000);
  assert.equal(h.stallDueAt(), 11000, 'gelen doseme saati ileri iter');
  assert.equal(h.verdict(10999).fallback, false);
  assert.equal(h.verdict(11000).reason, 'stall');
  h.load(11001); h.load(11002);
  assert.equal(h.stallDueAt(), null, 'bekleyen yok');
  assert.equal(h.verdict(60000).fallback, false, 'bosta duran harita gecmez');
  // yeni istek yeni saat
  h.request(70000);
  assert.equal(h.stallDueAt(), 78000);
});

test('empty (Esri gri doseme): oranda sayilmaz ama ag calisiyor demektir', () => {
  const h = createTileHealth();
  for (let i = 0; i < 6; i++) h.request(0);
  for (let i = 0; i < 6; i++) h.empty(100);
  assert.equal(h.verdict(100).fallback, false, '6 gri doseme hata degil');
  for (let i = 0; i < 3; i++) { h.request(200); h.error(210); }
  assert.equal(h.verdict(300).fallback, false, 'gri dosemeler hata sayisini sisirmez');
  for (let i = 0; i < 3; i++) { h.request(300); h.error(310); }
  assert.equal(h.verdict(400).reason, 'errors', 'gri dosemeler orani da sulandirmaz: 6/6 hata');
  const s = createTileHealth();
  s.request(0); s.request(0);
  s.empty(7000);
  assert.equal(s.verdict(8000).fallback, false, 'gri doseme stall saatini durdurdu');
  assert.equal(s.stallDueAt(), 15000);
});

test('abort sonuc degildir: orani etkilemez; bekleyen sayisini dusurur', () => {
  const h = createTileHealth();
  h.request(0); h.request(0);
  h.abort(10); h.abort(10);
  assert.equal(h.stallDueAt(), null, 'iptal edilen istekler beklemiyor');
  assert.equal(h.verdict(9000).fallback, false);
  for (let i = 0; i < 6; i++) { h.request(100); h.abort(101); }
  assert.equal(h.verdict(200).fallback, false, 'iptaller hata degil');
});

test('reset: pencere, sayac ve saat sifirlanir', () => {
  const h = createTileHealth();
  for (let i = 0; i < 6; i++) { h.request(0); h.error(1); }
  assert.equal(h.verdict(2).fallback, true);
  h.reset(5);
  assert.deepEqual(h.verdict(5), { fallback: false, reason: null });
  h.request(10);
  assert.equal(h.stallDueAt(), 8010);
  h.reset(20);
  assert.equal(h.stallDueAt(), null);
});

test('secenekler tek yerde degistirilebilir', () => {
  const h = createTileHealth({ windowSize: 4, minErrors: 2, errorRatio: 0.5, stallMs: 1000 });
  h.request(0); h.load(1); h.request(1); h.error(2);
  assert.equal(h.verdict(3).fallback, false, '1 hata');
  h.request(3); h.error(4);
  assert.equal(h.verdict(5).reason, 'errors');
  const s = createTileHealth({ stallMs: 1000 });
  s.request(0);
  assert.equal(s.verdict(1000).reason, 'stall');
});
