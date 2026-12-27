// Nomos: kurgusal Model BM kriz haritasi. SPEC-v17 son dogrulama bulgulari (docs/denetim/paket3b-2026-11-16/
// v17-son-dogrulama.md bolum 9), saf islevler. Zararsiz arayuz kodu.
// - Y-1: oynatici seridinin ortecegi alt kose denetimlerinin yeni yeri (roundplay-core.js planLift). Dikdortgenler
//   640x360 yatay telefonda tarayicida olculen degerler: kaydirilan denetim sag ustteki altlik dugmesiyle, seritle ve
//   birbiriyle kesismez, hepsi harita kabinin icinde kalir.
// - Y-5 c (R3-5b): ust cubuk kayit durumunun karari (save-track.js isWriteChange): kayit onizlemesinin adimi yazim
//   sayilmaz.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

const ROOT = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});
function memStore() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } };
}
globalThis.localStorage = globalThis.localStorage || memStore();
globalThis.localStorage.setItem('nomos.lang', 'tr');

const core = await import('../../public/js/roundplay-core.js');
const ST = await import('../../public/js/save-track.js');

// ---------------------------------------------------------------- Y-1

const R = (left, top, right, bottom) => ({ left, top, right, bottom });
const moved = (r, shift) => R(r.left, r.top - shift, r.right, r.bottom - shift);
const cross = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
const inside = (r, w) => r.left >= w.left && r.right <= w.right && r.top >= w.top && r.bottom <= w.bottom;

// planLift sonucunu dikdortgene cevirir: satir kipi secildiyse rowRect kaydirilir
function finalRects(input, plan) {
  return input.targets.map((t) => {
    const p = plan[t.key];
    return { key: t.key, rect: moved(p.row ? t.rowRect : t.rect, p.shift) };
  });
}

function assertClean(input, plan, label) {
  const rects = finalRects(input, plan);
  for (const { key, rect } of rects) {
    assert.ok(inside(rect, input.wrap), `${label}: ${key} harita kabinin icinde`);
    assert.equal(cross(rect, input.strip), false, `${label}: ${key} seridin altinda degil`);
    for (const o of input.obstacles) assert.equal(cross(rect, o), false, `${label}: ${key} sag ust denetimle kesismiyor`);
  }
  for (let i = 0; i < rects.length; i++) {
    for (let j = i + 1; j < rects.length; j++) {
      assert.equal(cross(rects[i].rect, rects[j].rect), false, `${label}: ${rects[i].key} ile ${rects[j].key} kesismiyor`);
    }
  }
}

// 640x360 yatay dokunmatik, Kriz Masasi, oynatici acik (kaydirmasiz yerler). Sag alt grup: "Kayitli gorunumler" (46 px)
// + kaynaklar dugmesi (40 px); satir kipinde ikisi yan yana.
const WRAP = R(0, 52, 640, 338);
const BASEMAP = R(582, 64, 628, 110);
const LEFT = { key: 'left', rect: R(0, 199, 142, 274), rowRect: R(0, 222, 262, 274) };
const RIGHT = { key: 'right', rect: R(584, 178, 640, 274), rowRect: R(538, 228, 640, 274) };
const TOOLBAR = { key: 'toolbar', rect: R(284, 278, 357, 326) };

test('Y-1: 640x360 yatay telefonda seridin kaldirdigi denetimler altlik dugmesinin altina girmez', () => {
  const input = { wrap: WRAP, strip: R(12, 230, 628, 310), targets: [LEFT, RIGHT, TOOLBAR], obstacles: [BASEMAP], gap: 8 };
  const plan = core.planLift(input);
  assertClean(input, plan, '640x360');
  // "Kayitli gorunumler" dugmesi (sag grubun ust 46 px'i) altlik dugmesinin altinda kalmaz
  const right = finalRects(input, plan).find((x) => x.key === 'right').rect;
  assert.ok(right.top >= BASEMAP.bottom, `sag grup altlik dugmesinin altinda basliyor (${right.top})`);
  // R3-1'in tekdüze kaydirmasi (serit yuksekligi + alt bosluk + 8) bu boyutta kesisirdi: duzeltmenin konusu
  const uniform = 80 + (338 - 310) + 8;
  assert.equal(cross(moved(RIGHT.rect, uniform), BASEMAP), true, 'eski kural altlik dugmesiyle kesisiyordu');
});

test('Y-1: 640x360te hata satiri acikken (serit uc satir) de kesisim yok, hepsi gorunur alanda', () => {
  const input = { wrap: WRAP, strip: R(12, 196, 628, 310), targets: [LEFT, RIGHT, TOOLBAR], obstacles: [BASEMAP], gap: 8 };
  const plan = core.planLift(input);
  assertClean(input, plan, '640x360 hata');
  assert.equal(plan.right.row, true, 'sag grup dikey sigmayinca yan yana dizilir');
  assert.equal(plan.left.row, false, 'sol grup dikey sigiyor');
});

test('Y-1: yer varsa R3-1 kurali aynen kalir (serit yuksekligi kadar kaydirma, satir kipi yok); ortmeyen denetim kaymaz', () => {
  // 390x844 dokunmatik benzeri: alt denetimler seridin altinda, ust bosluk genis
  const wrap = R(0, 52, 390, 786);
  const strip = R(0, 660, 390, 786);
  const input = {
    wrap, strip, gap: 8, obstacles: [R(332, 64, 378, 110)],
    targets: [
      { key: 'left', rect: R(0, 560, 142, 668), rowRect: R(0, 620, 262, 668) },
      { key: 'right', rect: R(334, 560, 390, 668), rowRect: R(288, 622, 390, 668) },
      { key: 'toolbar', rect: R(31, 676, 359, 773) },
      { key: 'float', rect: R(100, 300, 200, 340) },
    ],
  };
  const plan = core.planLift(input);
  const amount = (786 - 660) + 0 + 8;
  assert.deepEqual(plan.left, { shift: amount, row: false, fits: true });
  assert.deepEqual(plan.right, { shift: amount, row: false, fits: true });
  assert.deepEqual(plan.toolbar, { shift: amount, row: false, fits: true });
  assert.deepEqual(plan.float, { shift: 0, row: false, fits: true });
  assertClean(input, plan, '390x844');
});

test('Y-1: hicbir yerlesim sigmazsa serit yine ortmez (fits: false, en az tasan aday); bos ya da sifir boyutlu girdi', () => {
  const input = { wrap: R(0, 52, 640, 200), strip: R(12, 100, 628, 190), targets: [RIGHT], obstacles: [BASEMAP], gap: 8 };
  const plan = core.planLift(input);
  assert.equal(plan.right.fits, false);
  const rect = moved(plan.right.row ? RIGHT.rowRect : RIGHT.rect, plan.right.shift);
  assert.equal(cross(rect, input.strip), false);
  assert.deepEqual(core.planLift({ wrap: WRAP, strip: R(0, 0, 0, 0), targets: [LEFT], obstacles: [] }), { left: { shift: 0, row: false, fits: true } });
  assert.deepEqual(core.planLift({ wrap: WRAP, strip: R(12, 230, 628, 310), targets: [{ key: 'z', rect: R(10, 300, 10, 300) }], obstacles: [] }), { z: { shift: 0, row: false, fits: true } });
  assert.deepEqual(core.planLift(null), {});
});

// ---------------------------------------------------------------- Y-5 c: R3-5b

test('Y-5 c (R3-5b): kayit onizlemesinin adimi yazim sayilmaz; ayni ayrintida gercek oge yamasi yazimdir; meta yama degil', () => {
  // store.setPreview ayrintisi: layers/war/palette/session dolu, preview: true
  const previewDetail = {
    full: false, meta: false, preview: true, items: { upsert: [], remove: [] }, countries: { upsert: [], remove: [] },
    layers: true, profiles: false, groups: false, war: true, palette: true, session: true,
  };
  assert.equal(ST.isWriteChange(previewDetail, false), false, 'onizleme adimi bekleyen yazim degil');
  // ayni ayrinti onizlemesiz (gercek katman ve oturum yamasi) yazimdir: karar yalniz preview bayragina bakiyor
  assert.equal(ST.isWriteChange({ ...previewDetail, preview: false }, false), true);
  // onizleme surerken canli yamayla gelen gercek oge degisikligi (preview yok)
  const itemPatch = { full: false, meta: false, items: { upsert: ['i_aaaaaaaa'], remove: [] }, countries: { upsert: [], remove: [] }, session: false };
  assert.equal(ST.isWriteChange(itemPatch, false), true, 'oge yamasi bekleyen yazim');
  // yalniz meta oturum yamasi (kayit saati) yeni degisiklik degil
  assert.equal(ST.isWriteChange({ full: false, meta: true, session: true, items: { upsert: [], remove: [] } }, false), false);
  // tam durum yazim degil; sunucu kaydi onayladiysa oturum yamasi yeni yazim acmaz
  assert.equal(ST.isWriteChange({ full: true }, false), false);
  assert.equal(ST.isWriteChange({ full: false, meta: false, session: true }, true), false);
  assert.equal(ST.isWriteChange({ full: false, meta: false, session: true }, false), true);
  assert.equal(ST.isWriteChange(null, false), false);
});
