// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v41 birlesik sinama: denge ve kollar arasi etkilesim.
// Savas, toprak, borc, yaptirim, goc ve secim bir arada, gercek applyOp ile. Butun rakamlar komitenin kurgusudur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scene, read, army, unit, lose, shake, facility, country, KINDS, M } from '../yardimcilar/v41-ortak.js';
import { track } from '../yardimcilar/v41-s-ortak.js';
import { linkPhrase } from '../../shared/econ-link.js';
import { conv } from '../../shared/fx.js';
import { countryOfParty } from '../../shared/party-country.js';

const { whyLines } = await import('../../public/js/gov-why.js');

// Hazir profilin oranlariyla istenen nufusta ulke
function land(kind, { id = 'TUR', c = scene(), pop = 30e6, cur = 'USD', perUsd = 1 } = {}) {
  const patch = M.setupPatch({ kind, size: 'm', currency: cur, perUsd });
  const k = pop / patch.econ.population;
  for (const x of ['budget', 'gdp', 'population', 'exports', 'imports', 'debtLimit', 'debt', 'debtDue', 'laborForce', 'employed', 'unemployed', 'subsistence']) patch.econ[x] = Math.round(patch.econ[x] * k);
  patch.baseIncome *= k;
  patch.baseExpense *= k;
  c.act('gov:update', { id, patch });
  if (cur !== 'USD') c.act('fx:update', { rates: { [cur]: perUsd } });
  return c;
}
// Uc ulke: TUR borclu (TRY), DEU alacakli, SYR komsu (SYP)
function three(loan = { cur: 'USD', amount: 10e9, rate: 6, lender: 'DEU' }) {
  const c = land('middle', { cur: 'TRY', perUsd: 40 });
  land('rich', { id: 'DEU', c });
  land('fragile', { id: 'SYR', c, cur: 'SYP', perUsd: 100 });
  if (loan) c.act('gov:loan', { id: 'TUR', action: 'take', loan });
  return c;
}
const usd = (c, id, x) => conv(x, c.s.govs[id].currency, 'USD', c.s.settings.fx);
const cash = (c) => Object.keys(c.s.govs).reduce((n, id) => n + usd(c, id, c.s.govs[id].econ.budget), 0);
const part = (c, id, k) => usd(c, id, c.view(id).money.parts[k] || 0);
const state = (c, title = 'Yeni') => {
  if (!c.s.layers.length) c.act('layer:create', { layer: { name: 'Harita' } });
  return c.act('item:create', { item: { type: 'polygon', kind: 'state', layerId: c.s.layers[0].id, title, geometry: { type: 'Polygon', coordinates: [[[30, 39], [31, 39], [31, 40], [30, 40], [30, 39]]] } } }).data.item.id;
};
const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps, `${msg}: ${a} | ${b}`);
const snap = (c) => JSON.stringify([c.s.govs, c.s.settings, c.s.factions, c.s.items]);

test('borc "Savaşın ülkelere etkisi" ayarindan bagimsiz: her ayarda alacakli ayni faizi ve anaparayi alir, iki kasanin toplami korunur', () => {
  const got = [0, 0.5, 1, 2].map((impact) => {
    const run = (lender) => {
      const c = three(null);
      c.act('session:balance', { patch: { economyImpact: impact } });
      const was = cash(c);
      c.act('gov:loan', { id: 'TUR', action: 'take', loan: { cur: 'USD', amount: 10e9, rate: 6, due: '2027-06-15', ...(lender ? { lender } : {}) } });
      if (lender) near(cash(c), was, 1, 'borc alirken toplam');
      c.skip(24);
      return c.s.govs.DEU.econ.budget;
    };
    return run('DEU') - run('');
  });
  // alacakli 10 milyar verdi, vadesinde geri aldi: kalan yalniz faiz (15,5 ay x 50 milyon)
  for (const x of got) near(x, 50e6 * (30 / 31 + 14 + 15 / 30), 5, 'faiz');
});

test('birlesme: borclu ile alacakli birlesince aralarindaki borc kapanir, disariya faiz sizmaz; ucuncuye olan borc kalir', () => {
  for (const [from, into] of [['DEU', 'TUR'], ['TUR', 'DEU']]) {
    const c = three();
    c.act('gov:loan', { id: 'TUR', action: 'record', loan: { cur: 'USD', amount: 1e9, rate: 6, lender: 'SYR' } });
    const net = ['TUR', 'DEU'].reduce((n, id) => n + usd(c, id, c.view(id).money.monthly), 0);
    c.act('country:batch', { steps: [{ kind: 'country:update', code: from, patch: { hidden: true } }, { kind: 'gov:join', from, into }] });
    assert.deepEqual(c.s.govs[into].loans.map((l) => [l.lender, l.amount]), [['SYR', 1e9]]);
    near(usd(c, into, c.view(into).money.monthly), net, 1e6, 'aylik net iki ulkenin toplami');
  }
  const only = three();
  only.act('gov:join', { from: 'DEU', into: 'TUR' });
  assert.equal(only.s.govs.TUR.loans, undefined);
});

test('butun topragi yeni devlete gecen ulke: alacagi, taraflari, yaptirimlari ve ordu gideri de gecer; tek geri al', () => {
  const c = three();
  const p = army(c, 'DEU', 'Batı');
  unit(c, p, 300000, [10, 51]);
  c.act('gov:tie', { a: 'DEU', b: 'SYR', type: 'sanction' });
  shake(c, 'crisis', 40, 'DEU');
  const st = state(c);
  const v0 = c.view('DEU');
  assert.ok(v0.money.parts.army > 0);
  const syr = read(c, 'SYR').exports;
  const h = track(c);
  const before = snap(c);
  c.act('country:batch', { steps: [{ kind: 'country:update', code: 'DEU', patch: { hidden: true } }, { kind: 'gov:share', from: 'DEU', into: st, share: 1, whole: true, born: true }] });
  const v = c.view(st);
  assert.equal(c.s.govs.TUR.loans[0].lender, st);
  near(v.money.parts.lend, 5e7, 1, 'alacak faizi');
  near(v.money.parts.army, v0.money.parts.army, 1e-6 * v0.money.parts.army, 'ordu gideri');
  near(v.money.monthly, v0.money.monthly, 1e-6 * Math.abs(v0.money.monthly), 'aylik net');
  assert.equal(v.calc.crisis, 40);
  assert.equal(countryOfParty(c.s, p), st);
  assert.ok(c.s.settings.ties.some((t) => t.a === st && t.b === 'SYR' && t.kind === 'sanction'));
  near(read(c, 'SYR').exports, syr, 1e-3 * syr, 'yaptirim surer');
  h.undo();
  assert.equal(snap(c), before);
});

test('toprak karti olmayan ulkeye gecerse borclunun alacakliya borcu eksilmez; kartli ulkeye gecen payda alacakli kalir', () => {
  const c = three();
  c.act('gov:share', { from: 'TUR', into: 'IRQ', share: 0.4 });
  assert.equal(c.s.govs.TUR.loans[0].amount, 10e9);
  near(part(c, 'DEU', 'lend'), 5e7, 1, 'alacakli faizi');
  const d = three();
  const was = cash(d);
  d.act('gov:tie', { a: 'DEU', b: 'TUR', type: 'sanction' });
  d.act('gov:share', { from: 'TUR', into: 'SYR', share: 0.4, shock: true });
  assert.deepEqual(['TUR', 'SYR'].map((id) => d.s.govs[id].loans.map((l) => [l.lender, l.amount])), [[['DEU', 6e9]], [['DEU', 4e9]]]);
  near(cash(d), was, 1, 'kasalar toplami');
  near(part(d, 'TUR', 'fxi') + part(d, 'SYR', 'fxi'), part(d, 'DEU', 'lend'), 1, 'odenen = alinan');
  d.skip(24);
  const r = read(d);
  assert.ok(r.g > 2 && r.stab >= 2, 'yaptirim ve toprak kaybi birlikte coktutmez');
});

test('alacakli devlet silinirse borc alacaklisiz surer (olmayan devlete isaret etmez); geri al geri getirir', () => {
  const c = three(null);
  const st = state(c);
  land('middle', { id: st, c });
  c.act('gov:loan', { id: 'TUR', action: 'take', loan: { cur: 'USD', amount: 1e9, rate: 6, lender: st } });
  const h = track(c);
  const before = snap(c);
  c.act('item:delete', { id: st });
  assert.deepEqual([c.s.govs.TUR.loans.length, c.s.govs.TUR.loans[0].lender, c.s.govs.TUR.loans[0].amount], [1, undefined, 1e9]);
  near(part(c, 'TUR', 'fxi'), 5e6, 1, 'borclu odemeyi surdurur');
  h.undo();
  assert.equal(snap(c), before);
});

test('savas yorgunlugu enflasyon bandindan ikinci kez sayilmaz: kirilgan ulkede kucuk kayip sakin ulkeden fazla cokertmez', () => {
  const run = (dead) => {
    const c = country('fragile');
    if (dead) lose(c, { dead });
    return [6, 12, 24].map((m, i, a) => { c.skip(m - (a[i - 1] || 0)); return read(c).stab; });
  };
  assert.deepEqual(run(5000), run(0));
  // buyuk kayip kendi bandindan yine indirir
  assert.ok(run(60000)[0] < run(0)[0]); // SPEC-v47 B2: 30.000 kayip tek basina yetmez, eskiden bosalan kasa ile birlikte indiriyordu
  const c = country('fragile');
  lose(c, { dead: 5000 });
  assert.ok(!(c.view().eqWhy['welfare.stability'] || []).includes('inf'));
});

test('"Neden?": sonen sarsintidan donen derece icin yanlis neden yazilmaz; hedefin ters yonundeki kayma da aciklanmaz', () => {
  const c = country('middle');
  c.top({ parties: [{ name: 'Mavi', support: 50, inGov: true }, { name: 'Sarı', support: 40 }] });
  lose(c, { dead: 30000, civilians: 3000 });
  c.skip(1);
  assert.deepEqual(c.view().eqWhy['welfare.stability'], ['war']);
  c.top({ parties: [{ name: 'Mavi', support: 55, inGov: true }, { name: 'Sarı', support: 40 }] });
  c.s.govs = { ...c.s.govs, TUR: { ...c.s.govs.TUR, shocks: undefined } };
  const v = c.view();
  assert.equal(v.why['welfare.stability'].off, -1);
  assert.equal(v.eq['welfare.stability'], 0);
  assert.equal(v.eqWhy['welfare.stability'], undefined, 'destek artisi dususun nedeni degildir');
  const off = (eq, eqWhy) => whyLines('welfare.stability', { base: 'moderate', value: 'low', fac: 0, links: [], off: -1 }, { eq, eqWhy }).lines.find((l) => l.key === 'off').note;
  assert.notEqual(off(-1, ['war']), '');
  assert.equal(off(1, ['cash']), '');
});

test('"Neden?": siyasi sarsinti "barışta söner" demez; askere alinan pay ayarla sismez', () => {
  const c = land('middle');
  shake(c, 'crisis', 45);
  const note = (key, id) => whyLines(key, c.view().why[key]).lines.find((l) => l.key === id).note;
  assert.doesNotMatch(note('econ.gdpGrowth', 'B54'), /barış|peace/);
  unit(c, army(c, 'TUR'), 600000);
  const text = () => {
    const { links } = c.view().why['econ.gdpGrowth'];
    const l = links.find((x) => x.id === 'B58');
    return [linkPhrase('B58', l.d).label, l.v];
  };
  const [one, v1] = text();
  c.act('session:balance', { patch: { economyImpact: 2 } });
  const [two, v2] = text();
  assert.match(one, /%4 /);
  assert.equal(two, one, 'ordu ayni: cumle ayni');
  near(v2, 2 * v1, 1e-6, 'pay iki kat');
});

test('goc: kucuk komsu ayda nufusunun binde besinden cogunu almaz, nufusu katlanmaz; toplam korunur', () => {
  const c = land('fragile', { id: 'SYR' });
  land('middle', { id: 'LBN', c, pop: 5e5 });
  land('middle', { id: 'TUR', c });
  for (const id of ['SYR', 'LBN', 'TUR']) {
    c.put('econ', { popGrowth: 0 }, id);
    c.act('gov:model', { id, action: 'pin', key: 'econ.popGrowth' });
  }
  c.put('welfare', { stability: 'none' }, 'SYR');
  const pops = () => ['SYR', 'LBN', 'TUR'].map((id) => c.s.govs[id].econ.population);
  let was = pops();
  for (let i = 0; i < 12; i++) {
    const { moves } = c.act('session:update', { patch: { settings: { gameDate: `${2026 + Math.floor((i + 3) / 12)}-${String(((i + 3) % 12) + 1).padStart(2, '0')}-01` } } }).data.settle;
    const now = pops();
    const abroad = moves.filter((m) => !m.to).reduce((n, m) => n + m.n, 0);
    assert.ok(now[1] - was[1] <= was[1] * 0.005 && now[1] > was[1], `${now[1] - was[1]}`);
    assert.ok(now[2] - was[2] > 4 * (now[1] - was[1]), 'buyuk komsu kendi payini alir');
    assert.equal(now.reduce((a, b) => a + b) + abroad, was.reduce((a, b) => a + b), 'toplam nufus');
    was = now;
  }
  assert.ok(was[1] < 5e5 * 1.07);
});

test('uzun savas: 12 ay agir kayip, sonra 24 ay baris; uc profil, uc buyukluk: sayilar anlamli kalir, orta ve zengin ulke toparlanir', () => {
  for (const kind of KINDS) for (const pop of [5e5, 30e6, 1.4e9]) {
    const label = `${kind} ${pop}`;
    const c = land(kind, { pop });
    const u = unit(c, army(c, 'TUR'), Math.round(pop * 0.005));
    c.act('gov:model', { id: 'TUR', action: 'rebase' });
    const start = read(c);
    const forces = (share) => c.act('item:update', { id: u, patch: { forces: [{ typeId: 'u_piyade', count: Math.round(pop * share) }] } });
    forces(0.01);
    const look = () => {
      const v = c.view();
      const p = v.money.parts;
      assert.ok((p.exp + p.int + p.fxi + (p.army || 0)) / p.inc < 3, `${label} gider/gelir`);
      assert.ok(v.card.econ.gdpGrowth > -8 && v.calc.unemploymentRate < 40, `${label} buyume, issizlik`);
    };
    const one = { dead: pop * 1e-4, wounded: pop * 2e-4, civilians: pop * 2e-5 };
    for (let m = 0; m < 12; m++) { lose(c, one); c.skip(1); look(); }
    const low = read(c);
    assert.ok(c.view().calc.warFatigue > 45 && low.g < start.g - 1.5 && low.stab < start.stab, `${label} savas gorunur`);
    forces(0.005);
    for (let m = 0; m < 4; m++) { c.skip(6); look(); }
    const end = read(c);
    if (kind !== 'fragile') assert.ok(end.stab === start.stab && end.g > start.g - 1.6 && end.real > low.real, `${label} toparlanma ${end.stab} ${end.g}`);
  }
});

test('isgal altindaki tesis isgalciye toprakla gecer: gelir bir kez sayilir, kasalar toplami degismez', () => {
  const c = three(null);
  const a = army(c, 'TUR', 'Kuzey');
  const b = army(c, 'SYR', 'Guney');
  c.act('faction:relation', { a, b, relation: 'hostile' });
  const mine = facility(c, 'mine', 'TUR', [38, 38], { income: 4e9, upkeep: 0 });
  unit(c, b, 20000, [38, 38]);
  assert.equal(part(c, 'TUR', 'fac'), 0);
  const was = cash(c);
  c.act('gov:share', { from: 'TUR', into: 'SYR', share: 0.1, items: [mine], shock: true });
  near(cash(c), was, 1, 'kasalar');
  assert.equal(part(c, 'TUR', 'fac'), 0);
  near(part(c, 'SYR', 'fac'), 1e8, 1, 'gelir yeni sahipte, kuruyla');
});
