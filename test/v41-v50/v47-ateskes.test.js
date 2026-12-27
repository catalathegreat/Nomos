// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Ateskes (docs/denetim/v47-2026-12-19/capraz-r2.md, kalan 1 ve 2): ordular yerinde
// durdugu icin isgal surer, barista biter, abluka ateskeste kalkar; delege ateskesi bildirimden de ogrenir.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import '../yardimcilar/v25-komutanlik-ortak.js';
import { scene, PUB } from '../yardimcilar/v46-toprak-ortak.js';
import { heldList } from '../../server/land-occupied.js';
import { sidesOf } from '../../shared/world-inputs.js';

const HATAY = 'TUR-2289';
let P;
before(async () => { P = await import('../../public/js/pacts-panel.js'); });

function war() {
  const c = scene({ countries: ['TUR', 'SYR'], fill: true });
  const type = c.act('unitType:create', { unitType: { name: 'Piyade', category: 'infantry' } }).data.unitType.id;
  const party = (name, country) => { const f = c.act('faction:create', { faction: { name } }).data.faction.id; c.act('faction:update', { id: f, patch: { country } }); return f; };
  const [T, S] = [party('Kuzey', 'TUR'), party('Güney', 'SYR')];
  const rel = (relation) => c.act('faction:relations', { set: [{ a: T, b: S, relation }] });
  rel('hostile');
  c.act('item:create', { item: { type: 'marker', layerId: c.layer, title: 'Birlik', geometry: { type: 'Point', coordinates: [36.17, 36.2] }, factionId: S, forces: [{ typeId: type, count: 9000 }], visibility: PUB } });
  return { ...c, T, S, rel };
}
const held = (c) => heldList(c.s).map((r) => r.code);

test('ateşkeste işgal sürer, barışta biter; yeniden savaşta döner', () => {
  const c = war();
  assert.deepEqual(held(c), [HATAY]);
  const share = heldList(c.s);
  c.act('pact:sign', { type: 'ceasefire', sides: [c.T, c.S] });
  assert.deepEqual(heldList(c.s), share, 'ateşkes işgalin hiçbir sayısını oynatmaz');
  c.act('pact:sign', { type: 'peace', sides: [c.T, c.S] });
  assert.deepEqual(held(c), []);
  c.rel('hostile');
  assert.deepEqual(held(c), [HATAY]);
});

test('abluka yalnız Düşman ilişkisinde; dost taraf ateşkesteki ikinci tarafı yüzünden düşman sayılmaz', () => {
  const c = war();
  const kin = (armed) => sidesOf(c.s).sideOf('TUR').kin(c.S, armed);
  assert.deepEqual([kin(false), kin(true)], ['foe', 'foe']);
  c.rel('ceasefire');
  assert.deepEqual([kin(false), kin(true)], ['foe', '']);
  const second = c.act('faction:create', { faction: { name: 'Kuzey 2' } }).data.faction.id;
  c.act('faction:update', { id: second, patch: { country: 'TUR' } });
  c.act('faction:relations', { set: [{ a: second, b: c.S, relation: 'ally' }] });
  assert.deepEqual([kin(false), kin(true)], ['friend', 'friend']);
});

test('delege bildirimi: yeni ve biten ateşkes; kendi ülkesinin yaptırımı (eco-notify söyler), eski kayıt ve ilk görüntü söylenmez', () => {
  const a = { id: 'pa_aaaaaa', kind: 'ceasefire', sides: [{ n: 'Kuzey', e: 'North' }, { n: 'Güney', e: 'South' }] };
  const tie = { id: 'pa_bbbbbb', kind: 'sanction', sides: ['TUR'], targets: ['SYR'] };
  assert.deepEqual(P.pactNews(null, [a]), []);
  assert.deepEqual(P.pactNews(new Map(), [a, tie], (kind) => kind === 'sanction'), ['Ateşkes: Kuzey, Güney']);
  assert.deepEqual(P.pactNews(new Map([[a.id, false]]), [a]), []);
  assert.deepEqual(P.pactNews(new Map([[a.id, false]]), [{ ...a, over: true }]), ['Ateşkes sona erdi: Kuzey, Güney']);
  assert.deepEqual(P.pactNews(new Map([[a.id, true]]), [{ ...a, over: true }]), []);
  assert.deepEqual(P.pactNews(new Map([[a.id, false]]), []), [], 'geri alınan imza');
  const un = { id: 'pa_cccccc', kind: 'resolution', sides: [], text: 'Karar 1' };
  assert.deepEqual(P.pactNews(new Map(), [un]), ['BM kararı: Karar 1']);
});
