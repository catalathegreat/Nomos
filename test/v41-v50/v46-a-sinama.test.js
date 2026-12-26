// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Kol A'nin bagimsiz sinamasi (docs/denetim/v46-2026-12-18/kol-a-sinama.md):
// rakibin borctan orduyu okuyamamasi, olayla gelen kur soku, aylar sonra "Yeni denge", toprak ve elle GSYIH'den sonra birligin fiyati, acilmamis
// eski kartin dokumu. Butun rakamlar komitenin kurgusudur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays, army, country, legacy, unit, write } from '../yardimcilar/v41-ortak.js';
import { makeProfile } from '../../server/ops.js';
import { buildFullState } from '../../server/realtime.js';
import { filterStateFor } from '../../shared/visibility.js';
import { headUsd } from '../../shared/upkeep-cost.js';
import { upkeepBook } from '../../shared/upkeep-view.js';
import { perUsd } from '../../shared/fx.js';
import { loadCountryNames } from '../../server/country-names.js';
import { scene } from '../yardimcilar/v41-ortak.js';

loadCountryNames();

const { netParts, militaryNote } = await import('../../public/js/gov-model.js');
const near = (a, b, e = 1e-6) => Math.abs(a - b) <= e * Math.max(1, Math.abs(a), Math.abs(b));
const cost = (c, id = 'TUR') => c.view(id).money.parts.army || 0;
const live = (c, id = 'TUR') => { const e = c.view(id).card.econ; return e.gdp / e.population / perUsd(c.s.settings.fx, c.s.govs[id].currency); };
const head = (c, id = 'TUR') => headUsd(c.s.govs[id], c.s.settings.fx);
const jets = (c, f, n, extra = {}) => {
  const t = c.s.unitTypes.find((u) => u.category === 'fighter') || c.act('unitType:create', { unitType: { name: 'Uçak', category: 'fighter' } }).data.unitType;
  return c.act('item:create', { item: { type: 'marker', layerId: c.s.layers[0].id, title: 'Üs', factionId: f, forces: [{ typeId: t.id, count: n }], geometry: { type: 'Point', coordinates: [35, 39] }, ...extra } }).data.item.id;
};

test('O5: kasasi bos ulkenin ic borcu ve borc toplamlari rakibe yaklasik gider: gizli takviye o an, gizli ordu aylar icinde okunmaz', () => {
  const pass = country('middle').admin.passHash;
  const scene = (hidden) => {
    const c = country('middle');
    const f = army(c, 'TUR');
    const rival = makeProfile({ username: 'rakip', displayName: 'Rakip', role: 'delegate', passHash: pass });
    const own = makeProfile({ username: 'ankara', displayName: 'Ankara', role: 'delegate', passHash: pass });
    c.s.profiles.push(rival, own);
    c.act('gov:update', { id: 'TUR', patch: { delegation: { profiles: [own.id] } } });
    c.act('gov:loan', { id: 'TUR', action: 'record', loan: { cur: 'USD', amount: 5e9, rate: 6 } });
    write(c, 'TUR', (g) => { const { budget: _b, ...econ } = g.econ; return { ...g, real: { f: { 'econ.gdp': [g.econ.gdp, 2024, 0] } }, econ: { ...econ, debt: 123456789012 } }; }); // eslint-disable-line no-unused-vars
    const id = hidden ? jets(c, f, 40, { visibility: { mode: 'admin' } }) : '';
    return { c, id, see: (p = rival) => { const { updatedAt: _u, ...g } = filterStateFor(buildFullState(c.s), p).govs.TUR; return g; }, own }; // eslint-disable-line no-unused-vars
  };
  const a = scene(true);
  const was = a.see();
  assert.equal(was.econ.debt, 123e9);
  assert.ok(Math.abs(was.calc.totalDebt / a.c.view().calc.totalDebt - 1) < 0.005);
  a.c.act('unit:reinforce', { ids: [a.id], size: 'p25' });
  assert.ok(a.c.s.govs.TUR.model.raised > 0, 'bedel ic borca yazilir');
  assert.deepEqual(a.see(), was, 'rakibin kopyasi oynamaz');
  assert.equal(a.see(a.own).calc.totalDebt, a.c.view().calc.totalDebt, 'ulkenin delegasyonu tam okur');
  const [x, y] = [scene(true), scene(false)];
  for (const s of [x, y]) s.c.skip(1);
  assert.equal(x.see().calc.totalDebt, y.see().calc.totalDebt, 'ordulu ve ordusuz ikizde ayni tutar');
});

test('eski kart: olayla baslayan kur soku da dolarla odenen bakimi pahalandirir (elle sokla ayni); soku geri almak satiri geri indirir', () => {
  const make = () => {
    const c = country('middle');
    jets(c, army(c, 'TUR'), 400);
    legacy(c);
    c.setDate(addDays(c.s.settings.gameDate, 1));
    assert.ok(Math.abs(cost(c)) < 1);
    return c;
  };
  const a = make();
  const r0 = a.s.settings.fx.rates.TRY.perUsd;
  a.act('gov:crisis', { start: [{ kind: 'currency', size: 2, targets: ['TUR'] }] });
  const r1 = a.s.settings.fx.rates.TRY.perUsd;
  assert.ok(r1 > r0);
  const b = make();
  b.act('fx:update', { shock: { code: 'TRY', pct: (r0 / r1 - 1) * 100 } });
  assert.ok(cost(a) > 1e6, `olay ${cost(a)}`);
  assert.ok(near(upkeepBook(a.s).army('TUR').held, upkeepBook(b.s).army('TUR').held, 1e-3));
  b.act('fx:update', { rates: { TRY: r0 } });
  assert.ok(Math.abs(cost(b)) < 1e-6 * b.view().money.parts.inc, 'kur eski yerinde: satir da');
});

test('"Yeni denge" aylar sonra da birligi yeniden fiyatlamaz; elle cok degismis deger yeniden fiyatlanir', () => {
  const c = country('middle');
  jets(c, army(c, 'TUR'), 400);
  c.skip(24);
  assert.ok(!near(head(c), live(c), 1e-3), 'kisi basi GSYIH yurumus');
  const was = cost(c);
  c.act('gov:model', { id: 'TUR', action: 'rebase' });
  assert.ok(near(cost(c), was, 1e-6), `${was} ${cost(c)}`);
  c.put('econ', { population: c.s.govs.TUR.econ.population / 4 });
  c.act('gov:model', { id: 'TUR', action: 'rebase' });
  assert.ok(near(head(c), live(c), 1e-3), 'nufus duzeltildi');
});

test('birligin fiyati yeni gelire gore: elle yazilan GSYIH ve katilan toprak', () => {
  const c = country('middle');
  country('rich', { id: 'GRC', c });
  const f = army(c, 'TUR');
  jets(c, f, 100);
  c.put('econ', { gdp: c.s.govs.TUR.econ.gdp / 3 });
  assert.ok(near(head(c), live(c), 1e-6), 'elle GSYIH');
  const [h0, y0] = [head(c), cost(c) / perUsd(c.s.settings.fx, 'TRY')];
  c.act('gov:share', { from: 'GRC', into: 'TUR', share: 0.4 });
  assert.ok(head(c) > h0 * 1.3);
  assert.ok(near(head(c), live(c), 1e-3), `${head(c)} ${live(c)}`);
  // bakim gelirin karekokuyle, ucret bire bir: gider gelirden yavas artar
  const y1 = cost(c) / perUsd(c.s.settings.fx, 'TRY');
  assert.ok(y1 > y0 && y1 / y0 < (head(c) / h0) * 0.95, `${y1 / y0} ${head(c) / h0}`);
});

test('acilmamis eski kartin dokumu aradaki farki soyler; acilan kartta yuvarlama artigi "Ordu" satiri olmaz', () => {
  const c = country('middle');
  const f = army(c, 'TUR');
  unit(c, f, 200000);
  legacy(c);
  unit(c, f, 100000);
  const A = upkeepBook(c.s).army('TUR');
  assert.equal(A.open, false);
  assert.ok(A.row > 0 && near(A.sum - A.held, A.row));
  c.setDate(addDays(c.s.settings.gameDate, 1));
  assert.equal(upkeepBook(c.s).army('TUR').open, true);
  assert.deepEqual(netParts({ inc: 1e12, exp: 9e11, army: 0.07 }).minus.map((x) => x.key), ['exp']);
  assert.deepEqual(netParts({ inc: 10, exp: 4, army: 2 }).minus.map((x) => x.key), ['army', 'exp']);
});

test('O6: gercek veriyle kurulan ulkede savunmanin butcedeki payi yazilir; gideri ya da savunmasi bilinmeyen ulkede satir yok', () => {
  const c = scene();
  c.act('gov:setup', { list: ['TUR', 'SYR', 'CRI'].map((id) => ({ id, kind: 'real' })) });
  const [v, y] = c.s.govs.TUR.real.f.mil;
  assert.ok(v > 0.5 && v < 10 && y >= 2016);
  assert.match(militaryNote(c.s.govs.TUR), /savunmay/);
  for (const id of ['SYR', 'CRI']) assert.equal(militaryNote(c.s.govs[id]), '', id);
});
