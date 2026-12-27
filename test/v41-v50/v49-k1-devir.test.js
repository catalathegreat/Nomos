// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi), butun sayilar oyun verisidir. Olay surerken devir, GSYIH'si girilmemis
// ulkeyle devir ve birlesme (docs/denetim/v49-2026-12-19/kol-k1.md 4, 7).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scene, provinceGeom, sizes, copy, PUB } from '../yardimcilar/v46-toprak-ortak.js';
import { conv } from '../../shared/fx.js';
import { landSize } from '../../shared/gov-share.js';
import { joinInfo } from '../../shared/gov-join.js';
import { normalizeGov, redactGov } from '../../shared/gov.js';
import { setWorld, ui } from '../yardimcilar/v25-komutanlik-ortak.js';
import { buildFullState } from '../../server/realtime.js';

const IST = 'TUR-2265';
const IDS = ['TUR', 'LBN'];
const usd = (c, id, v) => conv(v || 0, c.s.govs[id].currency, 'USD', c.s.settings.fx);
const inc = (c, id) => usd(c, id, c.view(id).money.parts.inc);
const near = (a, b, e, msg) => assert.ok(Math.abs(a - b) <= Math.abs(b) * e + 1e-6, `${msg}: ${a} ~ ${b}`);
const noGdp = (c, ...ids) => ids.forEach((id) => c.act('gov:update', { id, set: { 'econ.gdp': null } }));
const join = (c, from, into) => c.act('country:batch', { steps: [{ kind: 'country:update', code: from, patch: { hidden: true, visibility: PUB } }, { kind: 'gov:join', from, into }] });

test('olay surerken kucuk ulke kendinden kat kat buyuk parca alinca toplam gelir ayni; geri verince iki ulke de eski gelirine doner', () => {
  let hit = 0;
  for (const kind of ['recession', 'route', 'strike', 'epidemic']) for (const targets of [['TUR'], ['LBN'], IDS, []]) {
    const c = scene({ countries: IDS, fill: true });
    try { c.act('gov:crisis', { start: [{ kind, size: 3, targets }] }); } catch { continue; } // tur o hedefle baslamaz
    hit++;
    const note = `${kind} ${targets.join('+') || 'hepsi'}`;
    const was = IDS.map((id) => inc(c, id));
    c.give('TUR', 'LBN', provinceGeom(IST));
    assert.ok(inc(c, 'LBN') > 20 * was[1], note);
    near(inc(c, 'TUR') + inc(c, 'LBN'), was[0] + was[1], 1e-6, `${note} toplam`);
    c.give('LBN', 'TUR', provinceGeom(IST));
    IDS.forEach((id, i) => near(inc(c, id), was[i], 1e-5, `${note} donus ${id}`));
  }
  assert.ok(hit >= 10, `${hit}`);
});

test('GSYIH\'si girilmemis ulkeyle toprak verip geri almak iki karti da basa dondurur; GSYIH\'si bilinen ulke gelirden olculen pay kadar buyur', () => {
  for (const bare of [['LBN'], ['TUR'], IDS]) {
    const c = scene({ countries: IDS, fill: true });
    noGdp(c, ...bare);
    const read = () => IDS.map((id) => ({ ...sizes(c, id), size: landSize(c.view(id)), load: c.view(id).calc.debtLoad || 0 }));
    const was = read();
    const total = () => IDS.reduce((n, id) => n + usd(c, id, landSize(c.view(id))), 0);
    const all = total();
    c.give('TUR', 'LBN', provinceGeom(IST));
    near(total(), all, 1e-4, `${bare} buyukluk toplami`);
    assert.deepEqual(c.s.govs.LBN.est, bare.join() === 'TUR' ? ['econ.gdp'] : undefined);
    c.give('LBN', 'TUR', provinceGeom(IST));
    read().forEach((x, i) => { for (const [k, v] of Object.entries(was[i])) if (v !== undefined) (k === 'load' ? assert.ok(Math.abs(x[k] - v) < 0.5, `${bare} ${IDS[i]} yuk ${x[k]}`) : assert.ok(Math.abs(x[k] - v) <= Math.abs(v) * 2e-4 + was[i].size * 1e-8, `${bare} ${IDS[i]} ${k}: ${x[k]} ~ ${v}`)); });
  }
});

test('birinin GSYIH\'si girilmemis iki ulke birlesince toplam GSYIH, ikisi de bilinirkenki kadar; "oyun hesabi" diye isaretli; hic para verisi yoksa uydurulmaz', () => {
  for (const [from, into] of [['LBN', 'TUR'], ['TUR', 'LBN']]) {
    const full = scene({ countries: IDS, fill: true });
    join(full, from, into);
    const want = full.gdp(into);
    assert.equal(full.s.govs[into].est, undefined);
    for (const bare of IDS) {
      const c = scene({ countries: IDS, fill: true });
      noGdp(c, bare);
      assert.deepEqual([joinInfo(c.s, from, into, c.s.settings.fx).gdp, joinInfo(c.s, from, into, c.s.settings.fx).blank], ['est', bare === from ? 'from' : 'into']);
      const raw = copy(c.s.govs);
      join(c, from, into);
      near(c.gdp(into), want, 1e-6, `${from}>${into} ${bare}`);
      assert.deepEqual(c.s.govs[into].est, ['econ.gdp']);
      near(c.view(into).calc.debtLoad || 0, 0, 1, 'yuk sicramaz');
      near(c.view(into).money.monthly, full.view(into).money.monthly, 1e-3, 'aylik net');
      c.undo();
      assert.deepEqual(copy(c.s.govs), raw);
    }
    // ne gelir ne gider: bugunku kural
    const z = scene({ countries: IDS, fill: true });
    z.act('gov:update', { id: from, set: { 'econ.gdp': null, baseIncome: null, baseExpense: null } });
    assert.equal(joinInfo(z.s, from, into, z.s.settings.fx).gdp, 'part');
    const was = z.gdp(into);
    join(z, from, into);
    near(z.gdp(into), was, 1e-9, 'uydurulmaz');
    assert.equal(z.s.govs[into].est, undefined);
  }
});

test('"oyun hesabi" isareti: masa GSYIH\'yi yazinca duser, GSYIH silinince kalmaz, gizli ekonomide gitmez, eski kart degismez', () => {
  const c = scene({ countries: IDS, fill: true });
  noGdp(c, 'LBN');
  join(c, 'LBN', 'TUR');
  const card = c.s.govs.TUR;
  assert.deepEqual(redactGov({ ...card, secret: [] }).est, ['econ.gdp']);
  assert.equal(redactGov({ ...card, secret: ['econ'] }).est, undefined);
  assert.equal(normalizeGov({ ...card, econ: { ...card.econ, gdp: undefined } }).est, undefined);
  c.act('gov:update', { id: 'TUR', set: { 'econ.population': card.econ.population + 1 } });
  assert.deepEqual(c.s.govs.TUR.est, ['econ.gdp']);
  c.act('gov:update', { id: 'TUR', set: { 'econ.gdp': card.econ.gdp * 1.1 } });
  assert.equal(c.s.govs.TUR.est, undefined);
  assert.equal(JSON.stringify(normalizeGov(c.s.govs.TUR)), JSON.stringify(c.s.govs.TUR));
});

test('kadranda ve birlestirme penceresinde "oyun hesabi" yazar', async () => {
  const M = await import('../../public/js/gov-model.js');
  const { joinChoice } = await import('../../public/js/countries-joingov.js');
  const c = scene({ countries: IDS, fill: true });
  noGdp(c, 'LBN');
  const st = copy(buildFullState(c.s));
  setWorld({ session: st.session, countries: st.countries, govs: st.govs, items: st.items, layers: st.layers });
  const side = (id, name) => ({ kind: 'country', id, name });
  const box = await joinChoice(side('TUR', 'Türkiye'), side('LBN', 'Lübnan'), { ui, state: st });
  assert.match(box.node.textContent, /Lübnan için GSYİH girilmemiş: payı gelirinden hesaplanır, Türkiye kartında "oyun hesabı" yazar\./);
  join(c, 'LBN', 'TUR');
  const s = M.realSource(c.s.govs.TUR, 'econ.gdp');
  assert.deepEqual([s.est, M.sourceMark(s)], [true, 'oyun hesabı']);
});
