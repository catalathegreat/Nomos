// SPEC-v16 6 (kol D): hazir kriz guncellemeleri cekirdegi, saf islevler. Kurgusal Model BM kriz haritasi ve masa oyunu;
// zararsiz bir egitim ve oyun yazilimi. normalizePrepared, preparedMediaIds, widenVisibility, revealPlan.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizePrepared, preparedMediaIds, widenVisibility, sameAudience, coversAudience, revealPlan, normalizeReveal,
  PREPARED_MAX, PREPARED_REVEAL_MAX, revealCount,
} from '../../shared/prepared.js';

const V = (mode, allowedProfiles = [], allowedGroups = []) => ({ mode, allowedProfiles, allowedGroups });
const M = (id) => ({ id, mime: 'image/png', bytes: 10, name: 'a.png', w: 8, h: 6 });
const PR = (n) => `pr_${String(n).padStart(8, '0')}`;

test('normalizePrepared: bozuk satir, kimlik tekrari, tavan, bos alanlar yazilmaz', () => {
  const list = normalizePrepared([
    null, 5, { id: 'x' }, { id: PR(1), title: '  Sabah  ', text: ' not ', visibility: V('public') },
    { id: PR(1), title: 'tekrar' },
    { id: PR(2), title: 'y'.repeat(200), text: 'z'.repeat(3000), pinned: 'evet', saveRound: 1, roundName: '   ', reveal: { items: [] }, media: [] },
  ]);
  assert.equal(list.length, 2);
  assert.deepEqual(Object.keys(list[0]).sort(), ['createdAt', 'id', 'text', 'title', 'updatedAt', 'visibility']);
  assert.equal(list[0].title, 'Sabah');
  assert.equal(list[0].text, 'not');
  assert.equal(list[0].visibility.mode, 'public');
  assert.equal(list[1].title.length, 80);
  assert.equal(list[1].text.length, 2000);
  for (const k of ['pinned', 'saveRound', 'roundName', 'reveal', 'media', 'place', 'itemId']) assert.equal(k in list[1], false, k);
  // varsayilan gorunurluk: yalniz Kriz Masasi
  assert.equal(normalizePrepared([{ id: PR(3) }])[0].visibility.mode, 'admin');
  const many = Array.from({ length: PREPARED_MAX + 5 }, (_, i) => ({ id: PR(i + 10) }));
  const cut = normalizePrepared(many);
  assert.equal(cut.length, PREPARED_MAX);
  assert.equal(cut[0].id, PR(10), 'sira korunur, sondan kesilir');
  assert.deepEqual(normalizePrepared(undefined), []);
});

test('normalizePrepared: gorsel tek sahip (bultende ya da onceki pakette olan duser), gorunurluk budanir, bag ve acilis', () => {
  const list = normalizePrepared([
    { id: PR(1), media: [M('md_aaaaaaaaaaaa'), M('md_bbbbbbbbbbbb')], visibility: V('custom', ['p_silindi1', 'p_kalan123'], ['g_yok12345']),
      itemId: 'itm_abcdef12', place: { lat: 1, lng: 2 }, pinned: true, saveRound: true, roundName: ' Tur 3 ',
      reveal: { items: ['itm_abcdef12', 'itm_abcdef12', 'bozuk'], layers: ['ly_abcdef12'], countries: ['lb', 'LB', '!!'] } },
    { id: PR(2), media: [M('md_bbbbbbbbbbbb'), M('md_cccccccccccc')] },
  ], { profileIds: new Set(['p_kalan123']), groupIds: new Set(), bulletins: [{ id: 'bn_x', media: [M('md_aaaaaaaaaaaa')] }] });
  assert.deepEqual(list[0].media.map((m) => m.id), ['md_bbbbbbbbbbbb']);
  assert.deepEqual(list[1].media.map((m) => m.id), ['md_cccccccccccc']);
  assert.deepEqual(list[0].visibility.allowedProfiles, ['p_kalan123']);
  assert.deepEqual(list[0].visibility.allowedGroups, []);
  assert.equal(list[0].itemId, 'itm_abcdef12');
  assert.equal('place' in list[0], false, 'oge bagi kazanir');
  assert.equal(list[0].pinned, true);
  assert.equal(list[0].saveRound, true);
  assert.equal(list[0].roundName, 'Tur 3');
  assert.deepEqual(list[0].reveal, { items: ['itm_abcdef12'], layers: ['ly_abcdef12'], countries: ['LB'] });
  assert.equal(revealCount(list[0]), 3);
  assert.deepEqual(preparedMediaIds({ prepared: list }), ['md_bbbbbbbbbbbb', 'md_cccccccccccc']);
  assert.deepEqual(preparedMediaIds({}), []);
  const big = normalizeReveal({ items: Array.from({ length: 250 }, (_, i) => `itm_${String(i).padStart(8, '0')}`) });
  assert.equal(big.items.length, PREPARED_REVEAL_MAX);
  assert.equal(normalizeReveal({ items: [], layers: 'x' }), null);
});

test('widenVisibility: genisletir, asla daraltmaz', () => {
  const rows = [
    [V('public'), V('custom', ['a']), 'public', []],
    [V('admin'), V('public'), 'public', []],
    [V('admin'), V('custom', ['a'], ['g']), 'custom', ['a'], ['g']],
    [V('custom', ['b']), V('custom', ['a']), 'custom', ['a', 'b']],
    [V('custom', ['b']), V('admin'), 'custom', ['b']],
    [V('admin'), V('admin'), 'admin', []],
    [V('custom', [], ['g1']), V('custom', [], ['g2']), 'custom', [], ['g1', 'g2']],
  ];
  for (const [cur, tgt, mode, ap, ag = []] of rows) {
    const w = widenVisibility(cur, tgt);
    assert.equal(w.mode, mode, JSON.stringify([cur, tgt]));
    assert.deepEqual(w.allowedProfiles, mode === 'custom' ? ap : []);
    if (mode === 'custom') assert.deepEqual(w.allowedGroups, ag);
    assert.equal(w.isPublic, mode === 'public');
    // daraltmaz: eski kitle yenisinin icinde
    assert.ok(coversAudience(w, cur), 'eski kitle korunur');
  }
  assert.ok(sameAudience(V('custom', ['a', 'b']), V('custom', ['b', 'a'])));
  assert.ok(!sameAudience(V('custom', ['a']), V('public')));
});

function world() {
  const L = (id, mode, extra = {}) => ({ id, name: id, visibility: V(mode), ...extra });
  const I = (id, layerId, vis = { mode: 'inherit' }, extra = {}) => ({ id, layerId, type: 'marker', visibility: vis, ...extra });
  return {
    layers: [L('ly_gizli001', 'admin'), L('ly_acik0001', 'public'), L('ly_gizli002', 'admin')],
    items: [
      I('itm_inher001', 'ly_gizli001'), I('itm_kendi001', 'ly_gizli001', V('admin')),
      I('itm_gizli003', 'ly_gizli002', V('admin'), { linked: [{ kind: 'item', id: 'itm_bagli004' }, { kind: 'country', id: 'SY', hide: true }, { kind: 'item', id: 'itm_yok99999' }] }),
      I('itm_bagli004', 'ly_gizli002'), I('itm_acik0005', 'ly_acik0001'),
    ],
    countries: {
      LB: { code: 'LB', layerId: 'ly_gizli001', visibility: V('inherit'), pending: { name: 'Taslak' } },
      SY: { code: 'SY', layerId: 'ly_gizli002', visibility: V('admin') },
      IL: { code: 'IL', layerId: 'ly_acik0001', visibility: V('inherit') },
    },
  };
}

test('revealPlan: once katman, inherit oge ayrica yazilmaz, eksikler atlanir, bag kapanisi, ulke taslagi', () => {
  const s = world();
  const pkg = { reveal: { layers: ['ly_gizli001', 'ly_acik0001', 'ly_silindi1'], items: ['itm_inher001', 'itm_gizli003', 'itm_acik0005', 'itm_silindi2'], countries: ['LB', 'IL', 'JO'] } };
  const plan = revealPlan(s, pkg, V('public'));
  assert.deepEqual(plan.layers.map((x) => x.id), ['ly_gizli001']);
  assert.equal(plan.unchanged.layers, 1);
  assert.deepEqual(plan.skipped.layers, ['ly_silindi1']);
  // inherit oge katmanla acildi; acik oge zaten acik; bagli oge (004) kapanistan geldi
  assert.deepEqual(plan.items.map((x) => x.id).sort(), ['itm_bagli004', 'itm_gizli003']);
  assert.equal(plan.unchanged.items, 2);
  assert.deepEqual(plan.skipped.items, ['itm_silindi2']);
  assert.equal(plan.missingLinks, 1);
  const lb = plan.countries.find((c) => c.code === 'LB');
  assert.equal(lb.applyPending, true, 'taslak once uygulanir');
  const sy = plan.countries.find((c) => c.code === 'SY');
  assert.equal(sy.hide, true, 'hide bagi');
  assert.equal(plan.countries.find((c) => c.code === 'IL'), undefined);
  assert.deepEqual(plan.skipped.countries, ['JO']);
  // katmanda kendi gorunurlugu admin olan oge gizli kalir
  assert.equal(plan.stayHidden, 1);
  assert.equal(plan.tooMany, false);
});

test('revealPlan: kitleyi daraltmaz; custom pakette acik oge acik kalir, custom oge birlesir', () => {
  const s = world();
  s.items.push({ id: 'itm_cust0006', layerId: 'ly_gizli001', type: 'marker', visibility: V('custom', ['p_b1234567']) });
  const plan = revealPlan(s, { reveal: { items: ['itm_acik0005', 'itm_cust0006'] } }, V('custom', ['p_a1234567']));
  assert.equal(plan.items.length, 1);
  assert.deepEqual(plan.items[0].visibility.allowedProfiles, ['p_a1234567', 'p_b1234567']);
  assert.equal(plan.unchanged.items, 1);
});

test('revealPlan: bagli oge uyarisi (K-14) ve silinmis bag', () => {
  const s = world();
  assert.equal(revealPlan(s, { itemId: 'itm_kendi001' }, V('public')).anchorHidden, true);
  assert.equal(revealPlan(s, { itemId: 'itm_kendi001', reveal: { items: ['itm_kendi001'] } }, V('public')).anchorHidden, false);
  assert.equal(revealPlan(s, { itemId: 'itm_acik0005' }, V('custom', ['p_a1234567'])).anchorHidden, false);
  assert.equal(revealPlan(s, { itemId: 'itm_kendi001' }, V('admin')).anchorHidden, false, 'kimse gormez, uyari yok');
  const gone = revealPlan(s, { itemId: 'itm_silindi9' }, V('public'));
  assert.equal(gone.skipped.anchor, true);
  assert.equal(gone.anchorHidden, false);
});

test('revealPlan: bag kapanisi tavani asarsa tooMany', () => {
  const s = { layers: [{ id: 'ly_a0000001', visibility: V('admin') }], items: [], countries: {} };
  for (let i = 0; i < 6; i++) s.items.push({ id: `itm_${String(i).padStart(8, '0')}`, layerId: 'ly_a0000001', visibility: V('admin'), linked: [{ kind: 'item', id: `itm_${String(i + 1).padStart(8, '0')}` }] });
  assert.equal(revealPlan(s, { reveal: { items: ['itm_00000000'] } }, V('public'), { closureMax: 3 }).tooMany, true);
  assert.equal(revealPlan(s, { reveal: { items: ['itm_00000000'] } }, V('public')).tooMany, false);
});
