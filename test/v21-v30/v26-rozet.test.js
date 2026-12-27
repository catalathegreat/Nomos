// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v26 1 (rozet): kalabalikta seviye rozeti
// sonmeden once ikonun dort kosesini dener; ikonlar gercek sekilleriyle (daire, yuvarlak kose kare, elmas, igne) engeldir;
// rozet kendi adini, kendi komutanlik rozetini ve kendi durum rozetlerini ortmez. Gercek tarayici olcusu: docs/SPEC-v26.md 1.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ROOT } from '../yardimcilar/v25-komutanlik-ortak.js';

const R = await import('../../public/js/render.js');

const rect = (left, top, w, h) => ({ left, top, right: left + w, bottom: top + h, width: w, height: h });
const hidden = (out) => out.hide.filter(([, on]) => on).map(([n]) => n.name).sort();
const posOf = (out, name) => (out.spots.find(([n]) => n.name === name) || [])[1];

test('rozet 1: dairesel ikon yalniz dairesiyle engel; komsu dairenin bos kosesine degen ad ve rozet sonmez', () => {
  const ic = rect(100, 100, 36, 36);
  const g = R.iconShape('circle', ic);
  assert.equal(g.left, 118);
  assert.equal(g.top, 118);
  assert.ok(g.rr > 15.9 && g.rr < 17.5, `daire yaricapi ${g.rr}`);
  // kutunun sag ust kosesine 3 px giren etiket: kutu olcusunde degerdi, dairede degmez
  const kose = rect(133, 89, 30, 14);
  const out = R.placeCollisions([
    { node: { name: 'ikon' }, owner: 'a', rect: ic, shape: g, fixed: true },
    { node: { name: 'kose' }, owner: 'b', rect: kose, fixed: false },
    { node: { name: 'orta' }, owner: 'c', rect: rect(110, 95, 16, 10), fixed: false }, // dairenin tepesine biner
  ]);
  assert.deepEqual(hidden(out), ['orta']);
});

test('rozet 1: ikon sekilleri; kare yuvarlak koseli, elmas ve igne dairesel, glif kutusu tam kutu', () => {
  const ic = rect(0, 0, 24, 24);
  const kare = R.iconShape('square', ic);
  assert.deepEqual([kare.left, kare.top, kare.right, kare.bottom], [6.5, 6.5, 17.5, 17.5]);
  assert.equal(kare.rr, 4.5 + R.ICON_PAD);
  const elmas = R.iconShape('diamond', ic);
  assert.equal(elmas.rr, 11 + R.ICON_PAD);
  const igne = R.iconShape('pin', rect(0, 0, 24, 30));
  assert.deepEqual([igne.left, igne.right], [12, 12]);
  assert.ok(Math.abs(igne.top - 11.2) < 1e-9 && Math.abs(igne.bottom - 19.4) < 1e-9, JSON.stringify(igne));
  const yok = R.iconShape('none', ic);
  assert.deepEqual([yok.left, yok.top, yok.right, yok.bottom, yok.rr], [0, 0, 24, 24, 0]);
  assert.equal(R.iconShape('bilinmeyen', ic).rr, 0);
});

test('rozet 1: aday konumlar; ust orta (bugunku yer), sonra ust sag, ust sol, alt sag, alt sol; karargahta sol ust bayrak icin yok', () => {
  const ic = rect(100, 200, 40, 40);
  const s = R.badgeSpots(ic, 30, 14);
  assert.deepEqual(s.map((x) => x.pos), ['top', 'tr', 'tl', 'br', 'bl']);
  const at = Object.fromEntries(s.map((x) => [x.pos, x.rect]));
  assert.deepEqual([at.top.left, at.top.bottom], [105, 202], 'ust orta: ortali, ikona 2 px biner (translate(-50%, 2px))');
  assert.deepEqual([at.tr.left, at.tr.bottom], [134, 206], 'ust sag: sol alt kose ikon kutusunun %85, %15 noktasinda');
  assert.deepEqual([at.tl.right, at.tl.bottom], [106, 206]);
  assert.deepEqual([at.br.left, at.br.top], [134, 234]);
  assert.deepEqual([at.bl.right, at.bl.top], [106, 234]);
  for (const x of s) assert.deepEqual([x.rect.right - x.rect.left, x.rect.bottom - x.rect.top], [30, 14]);
  // SPEC-v32: karargahta ust rozet flamanin sagindan baslar (hqX, --zm-hq-x); bayragin kosesi (sol ust) aday degil, ust sag var
  const hq = R.badgeSpots(ic, 30, 14, { hq: true, hqX: 22.5 });
  assert.deepEqual(hq.map((x) => x.pos), ['top', 'tr', 'br', 'bl']);
  assert.deepEqual([hq[0].rect.left, hq[0].rect.bottom], [122.5, 202], 'karargah: left var(--zm-hq-x) (icons-io.css .zm-ic-ech.hq)');
  // sunum olcegi: 2 px ve 4 px de buyur
  assert.deepEqual([R.badgeSpots(ic, 30, 14, { s: 2 })[0].rect.bottom], [204]);
});

test('rozet 1: ust kapaliysa siradaki bos koseye gecer; hepsi kapaliysa soner ve yeri sifirlanir', () => {
  const A = rect(0, 100, 36, 36);
  const spots = R.badgeSpots(A, 26, 14);
  const ustEngel = rect(8, 80, 20, 12); // ust ortayi kapatan komsu ad (sabit), koselere degmez
  const out = R.placeCollisions([
    { node: { name: 'engel' }, owner: 'x', rect: ustEngel, fixed: true },
    { node: { name: 'rozet' }, owner: 'a', rect: spots[0].rect, spots, fixed: false },
  ]);
  assert.deepEqual(hidden(out), []);
  assert.equal(posOf(out, 'rozet'), 'tr');
  // her koseyi kapatan sabit engel: soner, yeri 'top'a doner
  const blk = { node: { name: 'duvar' }, owner: 'x', rect: rect(-60, 40, 160, 160), fixed: true };
  const out2 = R.placeCollisions([blk, { node: { name: 'rozet' }, owner: 'a', rect: spots[0].rect, spots, fixed: false }]);
  assert.deepEqual(hidden(out2), ['rozet']);
  assert.equal(posOf(out2, 'rozet'), 'top');
});

test('rozet 1: rozet kendi adini, komutanlik rozetini ve durum rozetini ortmez (sahibi ayni olsa da); kendi ikonuna biner', () => {
  const A = rect(0, 100, 36, 36);
  const spots = R.badgeSpots(A, 26, 14);
  const out = R.placeCollisions([
    { node: { name: 'ikonA' }, owner: 'a', rect: A, shape: R.iconShape('circle', A), fixed: true },
    { node: { name: 'komsuAd' }, owner: 'b', rect: rect(8, 82, 20, 12), fixed: true }, // ust orta kapali, ust koseler bos
    { node: { name: 'rozet' }, owner: 'a', rect: spots[0].rect, spots, fixed: false,
      avoid: [rect(28, 92, 14, 14), rect(-14, 92, 14, 14)] }, // kendi hasar kosesi (ust sag) ve bayragi (ust sol)
  ]);
  assert.equal(posOf(out, 'rozet'), 'br', 'ust sag ve ust sol kendi rozetleriyle dolu: alt saga');
  assert.deepEqual(hidden(out), []);
});

test('rozet 1: alt koseler ikinci geciste; adi gorunen ogede ad kalir, adi sonen ogede rozet alt koseye iner', () => {
  const A = rect(0, 100, 36, 36);
  const spots = R.badgeSpots(A, 26, 14);
  assert.deepEqual(spots.filter((x) => x.late).map((x) => x.pos), ['br', 'bl']);
  const run = (komsu) => R.placeCollisions([
    { node: { name: 'ikonA' }, owner: 'a', rect: A, shape: R.iconShape('circle', A), fixed: true },
    { node: { name: 'tavan' }, owner: 'x', rect: rect(-40, 80, 116, 26), fixed: true }, // ust ve ust koseler kapali
    ...(komsu ? [{ node: { name: 'komsu' }, owner: 'y', rect: rect(-20, 150, 40, 6), fixed: true }] : []),
    { node: { name: 'rozet' }, owner: 'a', rect: spots[0].rect, spots, fixed: false, avoid: [rect(-12, 137, 60, 16)] },
    { node: { name: 'adA' }, owner: 'a', rect: rect(-12, 137, 60, 16), fixed: false },
  ]);
  const acik = run(false);
  assert.deepEqual(hidden(acik), ['rozet'], 'ad yerlesti, alt koseler onun ustunde: rozet soner');
  assert.equal(posOf(acik, 'rozet'), 'top');
  const kapali = run(true);
  assert.deepEqual(hidden(kapali), ['adA'], 'ad komsuya degip sondu, rozet alt koseye indi');
  assert.equal(posOf(kapali, 'rozet'), 'br');
  assert.equal(kapali.hide.length, 5, 'her aday bir kez yazilir');
  assert.equal(kapali.spots.length, 1);
});

test('rozet 1: kose yerindeki rozet komsu ikona kendi ikonundan yakin dusmez (komsunun sanilmasin)', () => {
  const A = rect(0, 100, 36, 36);
  const spots = R.badgeSpots(A, 26, 14);
  assert.deepEqual(spots[1].home, [18, 118]);
  assert.equal(spots[0].home, undefined, 'ust orta bugunku yer, denetlenmez');
  const B = rect(50, 72, 24, 24); // ust sag yakininda kucuk nokta ikon; dairesine degmez ama rozete A'dan yakin
  const run = (withB) => R.placeCollisions([
    { node: { name: 'ikonA' }, owner: 'a', rect: A, shape: R.iconShape('circle', A), fixed: true },
    ...(withB ? [{ node: { name: 'ikonB' }, owner: 'b', rect: B, shape: R.iconShape('point', B), fixed: true }] : []),
    { node: { name: 'engel' }, owner: 'x', rect: rect(8, 82, 20, 12), fixed: true },
    { node: { name: 'rozet' }, owner: 'a', rect: spots[0].rect, spots, fixed: false },
  ]);
  assert.equal(posOf(run(false), 'rozet'), 'tr');
  assert.equal(posOf(run(true), 'rozet'), 'tl');
  assert.deepEqual(hidden(run(true)), []);
});

test('rozet 1: secili ogenin rozeti sabit, hep ust ortada ve gorunur', () => {
  const A = rect(0, 100, 36, 36);
  const spots = R.badgeSpots(A, 26, 14);
  const out = R.placeCollisions([
    { node: { name: 'engel' }, owner: 'x', rect: rect(8, 82, 20, 12), fixed: true }, // ust ortada sabit engel olsa da
    { node: { name: 'secili' }, owner: 'a', rect: spots[0].rect, spots, fixed: true },
    { node: { name: 'sonraki' }, owner: 'b', rect: spots[0].rect, fixed: false },
  ]);
  assert.equal(posOf(out, 'secili'), 'top');
  assert.deepEqual(hidden(out), ['sonraki']);
});

test('rozet 1: CSS konumlari JS adaylariyla ayni (%85 / %15) ve karargah kuralindan sonra gelir', () => {
  const css = fs.readFileSync(new URL('public/css/icons-io.css', ROOT), 'utf8');
  assert.equal(R.SPOT_IN, 0.15);
  const want = {
    tr: /left: 85%; right: auto; top: auto; bottom: 85%;/,
    tl: /left: auto; right: 85%; top: auto; bottom: 85%;/,
    br: /left: 85%; right: auto; top: 85%; bottom: auto;/,
    bl: /left: auto; right: 85%; top: 85%; bottom: auto;/,
  };
  for (const [pos, re] of Object.entries(want)) {
    const rule = new RegExp(`\\.zm-ic-ech\\[data-pos="${pos}"\\] \\{[^}]*\\}`).exec(css);
    assert.ok(rule, pos);
    assert.match(rule[0], re, pos);
  }
  assert.match(css, /\.zm-ic-ech\[data-pos\] \{ transform: none; \}/);
  assert.ok(css.indexOf('.zm-ic-ech[data-pos]') > css.indexOf('.zm-ic-ech.hq'), 'ayni ozgullukte sonra gelen kazanir');
});

test('rozet 1: sekil adi ikonun sinifindan okunur (icons.js renderIcon sinif dizisi)', () => {
  assert.equal(R.iconKind('zm-ic zm-shape-circle zm-kind-zm st-active'), 'circle');
  assert.equal(R.iconKind('zm-ic zm-shape-pin zm-kind-mm st-planned'), 'pin');
  assert.equal(R.iconKind('zm-shape-square'), 'square');
  assert.equal(R.iconKind('zm-ic xzm-shape-circle'), '');
  assert.equal(R.iconKind(undefined), '');
  const src = fs.readFileSync(new URL('public/js/icons.js', ROOT), 'utf8');
  assert.match(src, /class="zm-ic zm-shape-\$\{shapeKey\} zm-kind-/);
});
