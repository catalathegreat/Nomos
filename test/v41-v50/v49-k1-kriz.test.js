// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi), butun sayilar oyun verisidir. Ust uste para krizi ve borc tavani
// (docs/denetim/v49-2026-12-19/kol-k1.md 10).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays, addM, country, scene } from '../yardimcilar/v41-ortak.js';
import { loadCountryNames } from '../../server/country-names.js';
import { fxForViewer, fxUsage } from '../../shared/visibility.js';
import { previewCrises } from '../../shared/crises-plan.js';
import { normalizeFx, perUsd } from '../../shared/fx.js';

loadCountryNames();
const real = (id) => { const c = scene('2026-01-01'); c.act('gov:setup', { list: [{ id, kind: 'real', fill: true }] }); return c; };
const crash = (c, id) => c.act('gov:crisis', { start: [{ kind: 'currency', size: 3, targets: [id] }] });
const ratio = (c, id) => c.view(id).calc.debtRatio;
const limit = (c, id) => { const v = c.view(id); return v.calc.debtLimitUse / v.calc.debtRatio; };

test('agir para krizi hangi aralikla tekrarlanirsa tekrarlansin borc orani sinirli kalir; tavan kullanimi orandan kopmaz', () => {
  for (const id of ['TUR', 'ARG']) {
    const once = real(id);
    const open = ratio(once, id);
    for (const gap of [0, 1, 7, 12]) {
      const c = real(id);
      const base = limit(c, id);
      for (let i = 0; i < 10; i++) {
        crash(c, id);
        assert.ok(ratio(c, id) < 4 * open + 20, `${id} ${gap} ay arayla ${i + 1}. kriz: %${ratio(c, id)}`);
        if (gap) c.skip(gap);
        assert.ok(Math.abs(limit(c, id) / base - 1) < 0.05, `${id} ${gap} tavan / oran ${limit(c, id)} ${base}`);
      }
    }
  }
});

test('tek kriz, yarim isleyen ikinci kriz ve aradan alti ay gecen ikinci kriz eskisi gibi; sinira dayanan krizde onizleme nedenini yazar', () => {
  const c = real('TUR');
  const rate = () => perUsd(c.s.settings.fx, 'TRY');
  const at = [rate()];
  crash(c, 'TUR'); at.push(rate());
  assert.ok(Math.abs(at[1] / at[0] - 2) < 1e-4);
  crash(c, 'TUR'); at.push(rate());
  assert.ok(Math.abs(at[2] / at[1] - 4 / 3) < 1e-4, 'alti ay icinde yarim');
  const d = real('TUR');
  crash(d, 'TUR');
  d.skip(7);
  const was = perUsd(d.s.settings.fx, 'TRY');
  assert.deepEqual(previewCrises(d.s, [{ kind: 'currency', size: 3, targets: ['TUR'] }]).plan.floor, []);
  crash(d, 'TUR');
  assert.ok(Math.abs(perUsd(d.s.settings.fx, 'TRY') / was - 2) < 1e-4, 'alti ay sonra tam');
  d.skip(7);
  const { plan } = previewCrises(d.s, [{ kind: 'currency', size: 3, targets: ['TUR'] }]);
  assert.deepEqual([plan.floor, plan.again], [['TRY'], []]);
  // masa kuru yeniden belirleyince olcu bastan baslar
  d.act('fx:update', { rates: { TRY: 1.1 * perUsd(d.s.settings.fx, 'TRY') } });
  assert.equal(d.s.settings.fx.rates.TRY.par, undefined);
  assert.deepEqual(previewCrises(d.s, [{ kind: 'currency', size: 3, targets: ['TUR'] }]).plan.floor, []);
});

test('kriz olcusu yalniz masada, alan sirasi dosyadakiyle ayni; geri al eski tabloyu dondurur', () => {
  const c = real('TUR');
  const raw = JSON.stringify(c.s.settings.fx);
  assert.ok(!raw.includes('"par"'));
  crash(c, 'TUR');
  c.skip(2);
  const { fx } = c.s.settings;
  assert.ok(fx.rates.TRY.par > 0);
  assert.equal(JSON.stringify(normalizeFx(JSON.parse(JSON.stringify(fx)))), JSON.stringify(fx));
  const seen = fxForViewer(fx, fxUsage(c.s.govs), { id: 'x', role: 'delegate' }, () => true);
  assert.ok(seen.rates.TRY.perUsd > 0 && seen.rates.TRY.par === undefined);
});

test('borc tavani ay basinda ekonomiyle birlikte buyur: gun gun ilerlemek tek atlayisla ayni, ay ortasinda oynamaz, tavani bos ulkede alan dogmaz', () => {
  const [a, b] = [real('TUR'), real('TUR')];
  const top = (c) => c.s.govs.TUR.econ.debtLimit;
  const was = top(a);
  const go = (c, n) => c.act('session:update', { patch: { settings: { gameDate: addDays(c.s.settings.gameDate, n) } } });
  go(a, 20);
  assert.equal(top(a), was);
  for (let i = 0; i < 50; i++) go(a, 1);
  go(b, 70);
  assert.ok(Math.abs(top(a) / top(b) - 1) < 1e-9 && top(b) > was);
  const g = b.s.govs.TUR;
  assert.equal(g.prev && g.prev['econ.debtLimit'], undefined);
  const z = country('middle', { tune: { debtLimit: undefined } });
  z.act('gov:update', { id: 'TUR', set: { 'econ.debtLimit': null } });
  z.act('session:update', { patch: { settings: { gameDate: addM(z.s.settings.gameDate, 3) } } });
  assert.equal('debtLimit' in z.s.govs.TUR.econ, false);
});
