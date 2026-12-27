// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v44 kol W'nin bagimsiz sinamasinda bulunan kusurlarin testleri:
// cekilme yonu gizli dusmani ele vermez, uzaktan bakilan haritada ve kucuk adada da yer bulunur, "Ülkelere etkisi" onizlemesi cekilmeyi sayar,
// toplu onarimda yarim kalan birlik soylenir, silinen toplam satiri yeniden ileri alininca da silinir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { theatre, KM } from '../yardimcilar/v44-savas-ortak.js';
import { army, country, unit, facility } from '../yardimcilar/v41-ortak.js';
import { delegate, track, war, battle } from '../yardimcilar/v41-s-ortak.js';
import { tallyReports } from '../../shared/casualty.js';

const STRONG = { inf: 9000, tank: 300 };
const WEAK = { inf: 1500 };
const only = (...ids) => ({ mode: 'custom', allowedProfiles: ids, allowedGroups: [] });

// Kirilan birlik doguya cekilir; dogudaki ucuncu ikonun gorunurlugu degisir
async function scene(visibility) {
  const w = theatre();
  const south = delegate(w, 'guney1');
  w.act('faction:update', { id: w.fb, patch: { parties: { profiles: [south.id], groups: [] } } });
  const a = w.put('Kazanan', w.fa, 0, STRONG);
  const b = w.put('Kırılan', w.fb, 0.6, WEAK);
  if (visibility) w.put('Doğudaki', w.fa, 14, STRONG, { visibility: visibility(south.id) });
  const r = await w.simulate([a], [b]);
  return { w, a, b, r };
}

test('cekilme yonu: delegenin gormedigi dusman yonu degistirmez, birlik yerinde kalir ve masa nedenini okur; gordugu dusmandan kacar', async () => {
  const free = await scene(null);
  assert.ok(free.r.retreat.moves[0].to[0] > 35 + 8 * KM, 'engelsiz: doguya');
  const dark = await scene(() => ({ mode: 'admin' }));
  assert.deepEqual(dark.r.retreat, { moves: [], stayed: [{ itemId: dark.b, reason: 'hidden' }] });
  const home = JSON.stringify(dark.w.of(dark.b).geometry);
  dark.w.act('battle:apply', { id: dark.r.id, retreat: true });
  assert.equal(JSON.stringify(dark.w.of(dark.b).geometry), home);
  const seen = await scene((id) => only(id));
  const [m] = seen.r.retreat.moves;
  assert.ok(m && Math.abs(m.to[1] - 39) > 0.01, 'gorunen dusman: yana doner');
  // gizli dusman yolun ucunda degilse hicbir sey degismez
  const far = await scene(null);
  far.w.put('Uzaktaki gizli', far.w.fa, -14, STRONG, { visibility: { mode: 'admin' } });
  const again = await far.w.simulate([far.a], [far.b]);
  assert.deepEqual(again.retreat, far.r.retreat);
});

test('uzaktan bakilan haritada (40 km) kucuk adada en kisa cekilme denenir', async () => {
  const w = theatre((p) => Math.hypot((p.lng - 35) / KM, (p.lat - 39) * 111.195) > 18);
  const a = w.put('Kazanan', w.fa, 0, STRONG);
  const b = w.put('Adadaki', w.fb, 0.6, WEAK);
  const r = await w.simulate([a], [b], { retreatKm: 40 });
  assert.equal(r.retreat.moves.length, 1, JSON.stringify(r.retreat));
  w.act('battle:apply', { id: r.id, retreat: true });
  assert.ok(w.kmOf(a, b) >= 10 && w.kmOf(a, b) < 18.1, String(w.kmOf(a, b)));
});

test('cekilen birlik kendi tarafinin catisma disindaki birliginin ustune konmaz', async () => {
  const w = theatre();
  const a = w.put('Kazanan', w.fa, 0, STRONG);
  const b = w.put('Kırılan', w.fb, 0.6, WEAK);
  const first = await w.simulate([a], [b]);
  const mate = w.put('Arkadaki', w.fb, (first.retreat.moves[0].to[0] - 35) / KM, WEAK);
  const r = await w.simulate([a], [b]);
  w.act('battle:apply', { id: r.id, retreat: true });
  assert.ok(w.kmOf(b, mate) >= 1.9, String(w.kmOf(b, mate)));
});

test('"Ülkelere etkisi" onizlemesi kutuyla ayni sonucu verir: cekilen birlik isgali birakir', () => {
  const x = war();
  facility(x.c, 'oil', 'TUR', [35.1, 39.02], { effects: [{ section: 'welfare', key: 'stability', amount: 2 }] });
  x.c.act('gov:model', { id: 'TUR', action: 'rebase' });
  x.c.act('item:update', { id: x.at, patch: { geometry: { type: 'Point', coordinates: [34.5, 39] } } });
  const rep = battle(x.c, [x.at], [x.bt], { [x.at]: { killed: 50 }, [x.bt]: { killed: 40000, wounded: 20000 } }, { apply: false });
  x.c.s.battles = x.c.s.battles.map((b) => (b.id !== rep.id ? b : { ...b, retreat: { moves: [{ itemId: x.bt, from: [35.1, 39], to: [36, 39], km: 78 }], stayed: [] } }));
  const h = track(x.c);
  const pick = (d) => JSON.stringify(d.rows || d);
  const rows = {};
  for (const retreat of [true, false]) {
    rows[retreat] = pick(x.c.act('battle:impact', { id: rep.id, retreat }).data);
    const { battle: done } = x.c.act('battle:apply', { id: rep.id, retreat }).data;
    assert.equal(rows[retreat], pick(done.impact), `onizleme = uygulama (${retreat})`);
    h.undo();
  }
  assert.notEqual(rows.true, rows.false, 'isgalin bitmesi satira yansir');
});

test('toplu onarim: yarisi hazir birlik sayilir ve bildirim bunu soyler', async () => {
  const c = country('middle');
  const a = army(c, 'TUR', 'Kuzey');
  c.act('session:balance', { patch: { repairDays: 30 } });
  const typeId = c.s.unitTypes[0].id;
  const half = unit(c, a, 100, [30, 39], { repairs: [{ typeId, count: 5, readyOn: c.s.settings.gameDate }, { typeId, count: 7, readyOn: '2999-01-01' }] });
  const r = c.act('item:repair', { ids: [half] }).data;
  assert.deepEqual(r, { count: 5, units: 1, waiting: 0, full: 0, part: 1 });
  await import('../yardimcilar/v25-komutanlik-ortak.js');
  localStorage.setItem('nomos.lang', 'tr');
  const U = await import('../../public/js/upkeep.js');
  assert.equal(U.upkeepText('repair', r), '1 birlik: 5 araç onarıldı. 1 birlik kısmen tamamlandı, kalanı bekliyor.');
});

test('silinen toplam satiri: geri al getirir, ileri al yeniden siler; bilanco iki kez saymaz', () => {
  const w = war({ count: 1e6 });
  for (let i = 0; i < 52; i++) battle(w.c, [w.at], [w.bt], { [w.at]: { killed: 10 } });
  const h = track(w.c);
  const id = w.c.s.battles.find((b) => b.total).id;
  const killed = () => tallyReports(w.c.s.battles, { factions: w.c.s.factions }).rows.find((r) => r.factionId === w.a).killed;
  assert.equal(killed(), 520);
  w.c.act('battle:delete', { id });
  assert.equal(killed(), 510);
  h.undo();
  assert.equal(killed(), 520);
  h.redo();
  assert.equal(killed(), 510);
});
