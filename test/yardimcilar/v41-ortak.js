// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v41 cekirdek senaryolari: hazir profiller gercek applyOp ile
// kurulur (test/v40-ekonomi-ortak.js), ordu ve kayip haritadaki taraftan gelir. Olcum tablosu:
//   node test/v41-ortak.js
// Butun rakamlar komitenin kurgusudur.
import { pathToFileURL } from 'node:url';
import { country, scene, read, D, addM, addDays, LV, KINDS, M } from './v40-ekonomi-ortak.js';
import { normalizeGov } from '../../shared/gov.js';
import { applyLosses } from '../../shared/army.js';
import { addShock } from '../../shared/shocks.js';
import { worldInputs } from '../../shared/world-inputs.js';

export { country, scene, read, D, addM, addDays, LV, KINDS, M };

// Ulkeye bagli taraf ve birlik turleri. Doner: taraf kimligi
export function army(c, owner, name = `Ordu ${owner}`) {
  const { s, act } = c;
  const id = act('faction:create', { faction: { name } }).data.faction.id;
  act('faction:update', { id, patch: { country: owner } });
  if (!s.unitTypes.length) {
    for (const [uid, category] of [['u_piyade', 'infantry'], ['u_gemi', 'warship']]) {
      act('unitType:create', { unitType: { id: uid, name: uid, category } });
    }
    act('layer:create', { layer: { id: 'l_harita', name: 'Harita' } });
  }
  return id;
}
const typeId = (c, category) => c.s.unitTypes.find((u) => u.category === category).id;
export function unit(c, factionId, count, at = [35, 39], { category = 'infantry', ...extra } = {}) {
  return c.act('item:create', { item: { type: 'marker', layerId: c.s.layers[0].id, title: 'Birlik', geometry: { type: 'Point', coordinates: at },
    factionId, forces: [{ typeId: typeId(c, category), count }], ...extra } }).data.item.id;
}
export function facility(c, kind, owner, at, extra = {}) {
  return c.act('item:create', { item: { type: 'marker', layerId: c.s.layers[0].id, title: kind, geometry: { type: 'Point', coordinates: at },
    economy: { kind, owner, income: 1e9, upkeep: 1e8, ...extra } } }).data.item.id;
}
// SPEC-v46 oncesi kart: yeni kurallari acik degil, ordu tabani bugunku ordu (shared/econ-link.js openGate bunu ilk tarih ilerlemesinde acar)
export function legacy(c, id = 'TUR') {
  const army = worldInputs(c.s).of(id).army;
  return write(c, id, (g) => {
    const { up: _u, mil: _m, ruin: _r, dq: _d, fac: _f, ...anc } = g.model.anc; // eslint-disable-line no-unused-vars
    const { debtRef: _b, ...model } = g.model; // eslint-disable-line no-unused-vars
    return { ...g, model: { ...model, anc: { ...anc, army } } };
  });
}
// Karti dogrudan yazar (islemi sonraki kollarda): saf islevin sonucu normalize edilir
export function write(c, id, fn) {
  const g = normalizeGov(fn(c.s.govs[id]), id);
  c.s.govs = { ...c.s.govs, [id]: g };
  return g;
}
export const lose = (c, losses, opts = {}, id = 'TUR') => write(c, id, (g) => applyLosses(g, losses, { date: c.s.settings.gameDate, ...opts }));
export const shake = (c, kind, v, id = 'TUR') => write(c, id, (g) => addShock(g, kind, v, c.s.settings.gameDate));
export const world = (c) => worldInputs(c.s);

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const f = (x, n = 2) => (Number.isFinite(x) ? x.toFixed(n) : '-');
  const line = (c) => { const r = read(c); const v = c.view(); return `yorgun ${f(v.calc.warFatigue ?? 0, 1)} g ${f(r.g)} pi ${f(r.pi, 1)} un ${f(r.un, 1)} net ${f(r.net, 1)} ist ${r.stab} soc ${r.soc} edu ${r.edu}`; };
  const rows = (title, kind, change, months = [0, 1, 2, 6, 12, 24]) => {
    const c = country(kind);
    if (change) change(c);
    let at = 0;
    console.log(title.padEnd(26), months.map((m) => { if (m > at) c.skip(m - at); at = m; return `[${m}] ${line(c)}`; }).join(' | '));
  };
  for (const kind of KINDS) {
    console.log(`\n== ${kind}`);
    rows('sakin', kind, null);
    rows('50 asker', kind, (c) => lose(c, { dead: 50 }));
    rows('5.000 asker', kind, (c) => lose(c, { dead: 5000 }));
    rows('30.000 + 3.000 sivil', kind, (c) => lose(c, { dead: 30000, civilians: 3000 }));
    rows('kur -%50', kind, (c) => c.act('fx:update', { shock: { code: 'TRY', pct: -50 } }));
    rows('kur -%30', kind, (c) => c.act('fx:update', { shock: { code: 'TRY', pct: -30 } }));
    rows('enerji yok', kind, (c) => c.put('welfare', { energyProduction: 'none', energyDistribution: 'none' }));
    rows('salgin', kind, (c) => c.put('health', { epidemicRisk: 'veryHigh' }));
    rows('hukumet dustu', kind, (c) => shake(c, 'crisis', 45));
    for (const [tax, spend] of [[2, 0], [-2, 0], [0, 2], [0, -2], [2, -2], [-2, 2], [2, 2], [-2, -2], [1, -1], [1, 0], [0, -1]]) rows(`vergi ${tax} harcama ${spend}`, kind, (c) => c.top({ policy: { tax, spend } }), [0, 6, 12, 24]);
  }
  console.log('\n== ordu: 80 milyonluk orta ulke');
  for (const n of [0, 10_000, 500_000, 2_000_000]) {
    const c = country('middle');
    c.put('econ', { population: 80e6, laborForce: 38e6, employed: 30e6, unemployed: 3.5e6, subsistence: 4.5e6 });
    c.act('gov:model', { id: 'TUR', action: 'rebase' });
    const id = army(c, 'TUR');
    if (n) unit(c, id, n);
    const v = c.view();
    console.log(String(n).padEnd(9), line(c), `ordu ${f((v.money.parts.army || 0) / v.money.parts.inc * 100, 2)}%`);
  }
}
