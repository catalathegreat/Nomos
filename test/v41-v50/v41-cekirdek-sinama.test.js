// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v41 cekirdeginin bagimsiz sinamasinda bulunanlar
// (docs/denetim/v41-2026-12-16/cekirdek-sinama.md): v41 oncesi kartta ilk gun sicramasi, goc esigi, sablonda ordu capasi, kayittan
// sablon ve oynaticida yaptirimlar, silinen devletin baglari. Butun rakamlar komitenin kurgusudur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { country, scene, army, unit, facility, write, addDays, D } from '../yardimcilar/v41-ortak.js';
import { makeProfile, applyOp, roundContent } from '../../server/ops.js';
import { captureHistory, createHistory } from '../../server/undo.js';
import { captureState, buildFullState } from '../../server/realtime.js';
import { templateFromSession, sessionFromTemplate } from '../../server/template.js';
import { econView } from '../../shared/econ-link.js';
import { normalizeGov } from '../../shared/gov.js';
import { normalizeTies } from '../../shared/ties.js';
import { armyOf } from '../../shared/army.js';
import { worldInputs } from '../../shared/world-inputs.js';

// '/shared/' yollari v41-ortak.js'in kancasiyla cozulur: ondan sonra yuklenir
const { composeRoundState, publicRoundView } = await import('../../public/js/roundplay-core.js');
const HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const gov = (c, id = 'TUR') => c.s.govs[id];
// v41 oncesi kart: yeni capalar yok
const old = (c, id = 'TUR') => write(c, id, (g) => { const { army: _a, up: _u, ruin: _r, dq: _d, fac: _f, ...anc } = g.model.anc; return { ...g, model: { ...g.model, anc } }; }); // eslint-disable-line no-unused-vars
const shown = (v) => ({ econ: v.card.econ, welfare: v.card.welfare, health: v.card.health });
const close = (a, b, rel, label) => assert.ok(Math.abs(a - b) <= rel * Math.max(1, Math.abs(a)), `${label}: ${a} -> ${b}`);

test('v41 oncesi kart: coktan oynamis liman, salgin ve enerji dereceleri ilk tarih ilerlemesinde ikinci kez sok olmaz', () => {
  for (const kind of ['middle', 'rich', 'fragile']) {
    const c = country(kind);
    c.put('welfare', { portAccess: 'none', energyProduction: 'none' });
    c.put('health', { epidemicRisk: 'veryHigh' });
    old(c);
    const a = c.view();
    c.setDate(addDays(D, 1));
    const b = c.view();
    assert.equal(typeof gov(c).model.anc.army, 'number');
    for (const k of ['exports', 'imports', 'gdpGrowth', 'inflation', 'unemployed', 'foreignOwnership']) close(a.card.econ[k], b.card.econ[k], 2e-3, `${kind} ${k}`);
    close(a.money.monthly / a.money.parts.inc, b.money.monthly / b.money.parts.inc, 2e-3, `${kind} aylik net`);
    assert.deepEqual([shown(a).welfare, shown(a).health], [shown(b).welfare, shown(b).health], kind);
    assert.deepEqual(gov(c).model.anc.lv1, { 'welfare.portAccess': 0, 'health.epidemicRisk': 5, 'welfare.energyProduction': 0 });
    assert.deepEqual(normalizeGov(structuredClone(gov(c)), 'TUR').model.anc, gov(c).model.anc, 'kayittan ayni okunur');
    // sonraki degisiklik o gunden olculur; alan bosalip yeniden dolunca yeni deger denge
    c.put('welfare', { portAccess: 'low' });
    assert.ok(c.view().card.econ.imports > b.card.econ.imports * 1.1);
    c.put('welfare', { portAccess: null });
    c.put('welfare', { portAccess: 'high' });
    assert.equal('welfare.portAccess' in gov(c).model.anc.lv1, false);
    assert.equal(c.view().why['econ.imports']?.links.some((l) => l.id === 'B59') ?? false, false);
    c.act('gov:model', { id: 'TUR', action: 'rebase' });
    assert.equal(gov(c).model.anc.lv1, undefined, 'yeni denge tek capa birakir');
  }
  // oynamamis kartta alan hic yazilmaz
  const c = country('middle');
  old(c);
  c.setDate(addDays(D, 1));
  assert.equal(gov(c).model.anc.lv1, undefined);
});

test('v41 oncesi kart: limanin onundeki dusman gemisi ilk ilerlemede abluka olur ve ithalati da dusurur (o derece denge sayilmaz)', () => {
  const c = country('middle');
  country('middle', { c, id: 'GRC' });
  const a = army(c, 'TUR');
  const b = army(c, 'GRC');
  c.act('faction:relation', { a, b, relation: 'hostile' });
  facility(c, 'port', 'TUR', [35, 36.5]);
  unit(c, b, 5, [35, 36.2], { category: 'warship' });
  old(c);
  const was = c.view().card.econ.imports;
  assert.equal(worldInputs(c.s).siege.map.size, 0);
  c.setDate(addDays(D, 1));
  assert.equal(gov(c).model.anc.lv1, undefined);
  const now = c.view();
  assert.ok(now.why['econ.imports'].links.some((l) => l.id === 'B59' && l.v < 0));
  assert.ok(now.card.econ.imports < was * 0.95);
});

test('goc: tesis etkisi istikrari Yok un altina itse de isler; etki ayari 0 iken barinan multeci gider yazmaz', () => {
  const c = country('middle');
  country('middle', { c, id: 'SYR' });
  c.put('welfare', { stability: 'inadequate' });
  c.act('item:create', { item: { type: 'marker', layerId: c.act('layer:create', { layer: { name: 'H' } }).data.layer.id, title: 'x', geometry: { type: 'Point', coordinates: [35, 39] },
    economy: { kind: 'unrest', owner: 'TUR', effects: [{ section: 'welfare', key: 'stability', amount: -3 }] } } });
  assert.equal(c.view().card.welfare.stability, 'none');
  const moves = c.act('session:update', { patch: { settings: { gameDate: '2026-04-01' } } }).data.settle.moves || [];
  assert.ok(moves.some((m) => m.from === 'TUR' && m.n > 0), 'istikrar Yok: goc var');
  assert.ok(gov(c, 'SYR').model.guests > 0);
  write(c, 'SYR', (g) => ({ ...g, model: { ...g.model, guests: 3e6 } }));
  const exp = () => c.view('SYR').money.parts.exp;
  const on = exp();
  c.act('session:balance', { patch: { economyImpact: 0 } });
  assert.ok(exp() < on * 0.95);
  const x = structuredClone(c.s);
  const netOf = (n) => { c.setDate('2026-04-11'); const row = gov(c, 'SYR').ledger.at(-1); c.s.govs = x.govs; return row.src.exp / n; };
  close(exp() / 30, netOf(10), 5e-3, 'zaman katmani ekranla ayni');
});

test('sablon: giris gelmeyince taraf ulkesinden kopar; ordu capasi kayar, yeni komitede gider ya da kazanc dogmaz ve baglaninca da dogmaz', () => {
  const c = country('middle');
  const p = makeProfile({ username: 'tr', displayName: 'tr', role: 'delegate', passHash: HASH });
  c.s.profiles.push(p);
  c.act('gov:update', { id: 'TUR', patch: { delegation: { profiles: [p.id], groups: [] } } });
  army(c, 'GRC'); // birlik turleri ve katman
  const f = c.act('faction:create', { faction: { name: 'Ordu', parties: { profiles: [p.id], groups: [] } } }).data.faction.id;
  unit(c, f, 400000);
  c.act('gov:model', { id: 'TUR', action: 'rebase' });
  unit(c, f, 50000); // sonradan askere alinan: gider
  const cost = c.view().money.parts.army;
  assert.ok(cost > 0);
  const { doc } = templateFromSession(c.s);
  assert.equal('profiles' in doc, false);
  const admin = makeProfile({ username: 'm2', displayName: 'm2', role: 'admin', passHash: HASH });
  const s = sessionFromTemplate(JSON.parse(JSON.stringify(doc)), { name: 'y', nameEn: 'y', admin });
  const part = () => econView({ ...s.govs.TUR, id: 'TUR' }, { fx: s.settings.fx, gameDate: '', state: s }).money.parts.army || 0;
  assert.equal(armyOf(s, 'TUR'), 0);
  assert.equal(part(), 0);
  applyOp(s, admin, { kind: 'faction:update', id: f, patch: { country: 'TUR' } }, {});
  assert.equal(armyOf(s, 'TUR'), 450000);
  assert.ok(part() >= 0 && part() <= cost, `${part()}`);
});

test('kayittan sablon ve oynatici o gunun yaptirimlarini kullanir; sonradan gizlenen devletin bagi sunumda gorunmez', () => {
  const c = country('middle');
  country('rich', { c, id: 'GRC' });
  const layerId = c.act('layer:create', { layer: { name: 'H' } }).data.layer.id;
  const SQ = { type: 'Polygon', coordinates: [[[20, -25], [24, -25], [24, -21], [20, -21], [20, -25]]] };
  const st = c.act('item:create', { item: { type: 'polygon', kind: 'state', layerId, title: 'Yeni Devlet', geometry: SQ, visibility: { mode: 'public' } } }).data.item.id;
  const set = (ties) => { const { ties: _t, ...rest } = c.s.settings; c.s.settings = ties ? { ...rest, ties: normalizeTies(ties) } : rest; }; // eslint-disable-line no-unused-vars
  set([{ a: 'GRC', b: 'TUR', kind: 'sanction' }, { a: st, b: 'TUR', kind: 'trade' }]);
  const data = JSON.parse(JSON.stringify(roundContent(c.s)));
  const empty = (() => { set(null); return JSON.parse(JSON.stringify(roundContent(c.s))); })();
  const now = [{ a: 'TUR', b: 'GRC', kind: 'trade' }];
  set(now);
  const live = buildFullState(c.s);
  assert.equal(composeRoundState(live, data).session.settings.ties.length, 2);
  assert.equal(composeRoundState(live, empty).session.settings.ties, undefined, 'o gun bag yoktu');
  const { ties: _x, ...before } = data; // eslint-disable-line no-unused-vars
  assert.deepEqual(composeRoundState(live, before).session.settings.ties, normalizeTies(now), 'v41 oncesi kayitta bugunku');
  assert.equal(publicRoundView(live, data).session.settings.ties.length, 2);
  const tpl = (d) => templateFromSession(c.s, { round: { data: d, rawKeys: Object.keys(d) } }).doc.settings.ties;
  assert.equal(tpl(data).length, 2);
  assert.equal(tpl(empty), undefined);
  c.act('item:update', { id: st, patch: { visibility: { mode: 'admin' } } });
  const view = publicRoundView(buildFullState(c.s), data);
  assert.deepEqual(view.session.settings.ties.map((t) => [t.a, t.b]), [['GRC', 'TUR']]);
  assert.equal(JSON.stringify(view).includes(st), false);
});

test('silinen devletin yaptirim ve anlasmalari da kalkar; geri al ikisini birlikte getirir', () => {
  const c = scene();
  const layerId = c.act('layer:create', { layer: { name: 'H' } }).data.layer.id;
  const st = c.act('item:create', { item: { type: 'polygon', kind: 'state', layerId, title: 'Yeni Devlet', geometry: { type: 'Polygon', coordinates: [[[20, -25], [24, -25], [24, -21], [20, -25]]] } } }).data.item.id;
  const ties = normalizeTies([{ a: st, b: 'TUR', kind: 'sanction' }, { a: 'GRC', b: 'TUR', kind: 'trade' }]);
  c.s.settings = { ...c.s.settings, ties };
  const history = createHistory();
  const op = { kind: 'item:delete', id: st };
  const before = captureHistory(c.s, captureState(c.s));
  const res = applyOp(c.s, c.admin, op, {});
  history.record(c.s, { profile: c.admin, tab: 'sekmeAnahtari_v41sin01', op, res, before, now: 1e6 });
  assert.equal(res.changed.session, true);
  assert.deepEqual(c.s.settings.ties, [{ a: 'GRC', b: 'TUR', kind: 'trade' }]);
  applyOp(c.s, c.admin, { kind: 'history:undo' }, { history: history.forTab(c.s, c.admin, 'sekmeAnahtari_v41sin01') });
  assert.ok(c.s.items.some((x) => x.id === st));
  assert.deepEqual(c.s.settings.ties, ties);
});
