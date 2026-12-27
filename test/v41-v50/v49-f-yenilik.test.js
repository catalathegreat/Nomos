// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). v49 F-10: tek islemde boyanan ulkeler delegenin "Haritadaki yenilikler"
// listesinde tek satir; az sayida degisen ulke, oge ve giden kayit ayri kalir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../yardimcilar/v25-komutanlik-ortak.js';
import { scene } from '../yardimcilar/v46-toprak-ortak.js';
import { buildFullState } from '../../server/realtime.js';
import { filterStateFor } from '../../shared/visibility.js';
import { PLAIN_STYLE, paintSteps } from '../../shared/party-paint.js';
const { GROUP_MIN, computeUpdates, markSeen, snapshotSeen } = await import('../../public/js/updates.js');

const ONIKI = ['TUR', 'GRC', 'BGR', 'ROU', 'RUS', 'UKR', 'SYR', 'IRQ', 'IRN', 'GEO', 'ARM', 'ISR'];

test('kurulumda ve sonradan boyanan ulkeler ayni damgayi tasir ve tek satirdir', () => {
  for (const paint of [true, false]) {
    const c = scene({ countries: [] });
    const f = c.act('party:create', { name: 'Taraf', color: '#2563eb', account: { username: 'taraf1', password: 'gizli-sifre' }, faction: {} }, { ctx: { passHash: c.admin.passHash } }).data;
    const p = c.s.profiles.find((x) => x.id === f.profile.id);
    const view = () => filterStateFor(buildFullState(c.s), p);
    const seen = snapshotSeen(view());
    c.act('gov:setup', { list: ONIKI.map((id) => ({ id, kind: 'middle', party: f.faction.id })), paint });
    if (!paint) c.act('country:batch', { steps: paintSteps(buildFullState(c.s)), title: 'x', titleEn: 'x' });
    assert.equal(new Set(Object.values(c.s.countries).map((x) => x.updatedAt)).size, 1);
    const u = computeUpdates(view(), seen);
    assert.equal(u.count, 1);
    assert.deepEqual([u.map[0].kind, u.map[0].status, [...u.map[0].ids].sort()], ['countries', 'changed', [...ONIKI].sort()]);
    assert.equal(computeUpdates(view(), markSeen(seen, view(), u.map[0].keys)).count, 0, 'satira basinca hepsi okunur');
    // sonradan tek ulke degisirse o ayri satirdir
    c.act('country:update', { code: 'TUR', patch: { name: 'Yeni ad' } });
    if (c.s.countries.TUR.updatedAt !== c.s.countries.GRC.updatedAt) assert.deepEqual(computeUpdates(view(), seen).map.map((r) => r.kind).sort(), ['countries', 'country']);
  }
});

test('gruplama: ayni damgali en az dort ulke; oge, farkli damga, gizlenen ve giden kayit ayri', () => {
  const style = { ...PLAIN_STYLE };
  const ov = (updatedAt, o = {}) => ({ updatedAt, style, ...o });
  const seen = { v: 1, at: 1, e: { 'c:ESP': [5, 'İspanya'] } };
  const codes = ONIKI.slice(0, GROUP_MIN);
  const view = {
    items: [{ id: 'i_1', title: 'Birlik', updatedAt: 100 }, { id: 'i_2', title: 'B2', updatedAt: 100 }, { id: 'i_3', title: 'B3', updatedAt: 100 }, { id: 'i_4', title: 'B4', updatedAt: 100 }],
    countries: { ...Object.fromEntries(codes.map((x) => [x, ov(100)])), ISR: ov(100, { hidden: true }), IRN: ov(90), GEO: ov(90), ARM: ov(90) },
  };
  const u = computeUpdates(view, seen);
  const by = (k) => u.map.filter((r) => r.kind === k);
  assert.deepEqual([by('item').length, by('countries').length, by('countries')[0].ids, by('country').map((r) => r.id).sort()], [4, 1, codes, ['ARM', 'ESP', 'GEO', 'IRN', 'ISR']]);
  assert.equal(u.count, u.map.length);
});
