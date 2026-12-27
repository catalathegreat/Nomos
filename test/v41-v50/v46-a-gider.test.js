// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v46 bolum 1: birligin gideri. Tablo ve formul, sekiz islem, kur
// soku, onarimda bekleyen, odeyen ulke, eski kartin butcede sayilan payi, takviye, gider defteri (shared/upkeep-view.js) ve baska ulkenin
// kasasi. Butun rakamlar komitenin kurgusudur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { addDays, army, country, legacy, unit, write } from '../yardimcilar/v41-ortak.js';
import { applyOp, makeProfile } from '../../server/ops.js';
import { captureState, buildFullState } from '../../server/realtime.js';
import { captureHistory, createHistory } from '../../server/undo.js';
import { templateFromSession, sessionFromTemplate } from '../../server/template.js';
import { filterStateFor } from '../../shared/visibility.js';
import { trackFor } from '../../shared/gov-track.js';
import { UNIT_CATEGORIES } from '../../shared/units.js';
import { UPKEEP, crewOf, headUsd, heldLeft, unitCost } from '../../shared/upkeep-cost.js';
import { upkeepBook } from '../../shared/upkeep-view.js';
import { reinforcePlans } from '../../shared/reinforce.js';
import { mergePlan } from '../../shared/units-merge.js';

const near = (a, b, e = 1e-9) => Math.abs(a - b) <= e * Math.max(1, Math.abs(a), Math.abs(b));
const cost = (c, id = 'TUR') => c.view(id).money.parts.army || 0;
const type = (category, v = 50) => ({ category, scores: Object.fromEntries(UNIT_CATEGORIES.find((c) => c.key === category).attrs.map((a) => [a, v])) });
const share = (a, b) => Math.abs(a / b - 1);
function desk(c) {
  const history = createHistory();
  let clock = 1e6;
  const tab = 'sekme_masa1_0000001';
  const act = (kind, payload = {}) => {
    const before = captureHistory(c.s, captureState(c.s));
    const op = { kind, ...payload };
    const res = applyOp(c.s, c.admin, op, kind.startsWith('history:') ? { history: history.forTab(c.s, c.admin, tab) } : {});
    history.record(c.s, { profile: c.admin, tab, op, res, before, now: (clock += 5000) });
    return res;
  };
  return { act, undo: () => act('history:undo') };
}
// legacy kart, sonra tarih: kapisi o gun acilir
function opened(n = 400000) {
  const c = country('middle');
  const f = army(c, 'TUR', 'Kol');
  const id = unit(c, f, n);
  legacy(c);
  c.setDate(addDays(c.s.settings.gameDate, 1));
  assert.equal(c.s.govs.TUR.model.anc.up, 1);
  return { c, f, id };
}

// ---------------------------------------------------------------- tablo ve formul

test('tablo: her kategorinin satiri var; SPEC-v46 1 tablosuyla ayni', () => {
  assert.deepEqual(Object.keys(UPKEEP).sort(), UNIT_CATEGORIES.map((c) => c.key).sort());
  const doc = fs.readFileSync(new URL('../docs/SPEC-v46.md', import.meta.url), 'utf8');
  const n = (x) => Number(x.trim().replace(/\./g, '').replace(',', '.'));
  let rows = 0;
  for (const m of doc.matchAll(/^\| ([a-z_]+)(?: \(batarya\))? \| ([\d.,]+) \| ([\d.,]+) \| ([\d.,]+) \| ([\d.,]+) \| ([\d.,]+) \| (.+?) \|$/gm)) {
    const r = UPKEEP[m[1]];
    assert.deepEqual([r.men, r.kit, r.ref, r.pow, r.buy], [m[2], m[3], m[4], m[5], m[6]].map(n), m[1]);
    assert.equal(crewOf(m[1]), m[7].startsWith('bug') ? 1 : n(m[7]), m[1]);
    rows++;
  }
  assert.equal(rows, UNIT_CATEGORIES.length);
  assert.deepEqual(Object.entries(UPKEEP).filter(([, r]) => r.pay !== 1).map(([k, r]) => [k, r.pay]), [['militia', 0.4], ['special_forces', 1.5]]);
});

test('formul: SPEC\'in denenen degerleri (hazir 50 puanli kart, ayda) yuzde birin icinde; puan artinca gider hic dusmez; taban ve tavanlar', () => {
  const heads = { tr: 18599.44, us: 90026.52, sy: 926.51 };
  const want = { infantry: [2366, 10413, 202], militia: [991, 4263, 93], tank: [21425, 74636, 3425], fighter: [179384, 532162, 36204], sam: [342199, 1302873, 45720],
    warship: [1695772, 5793373, 280365], submarine: [1309457, 3774686, 273201] };
  for (const [k, row] of Object.entries(want)) Object.values(heads).forEach((h, i) => assert.ok(share(unitCost(type(k), h).year / 12, row[i]) < 0.01, `${k} ${i}`));
  for (const c of UNIT_CATEGORIES) {
    for (const h of [200, 18600, 90000]) {
      let was = 0;
      for (let v = 1; v <= 100; v++) {
        const x = unitCost(type(c.key, v), h);
        assert.ok(x.year >= was && x.price > 0, `${c.key} ${v}`);
        was = x.year;
      }
    }
  }
  // yoksul ulkede ucretin tabani 600 $, yerel payin tabani 0,12
  assert.equal(unitCost(type('infantry', 66), 100).year, unitCost(type('infantry', 66), 600).year);
  assert.deepEqual(unitCost(null, 1000), { year: 0, price: 0, men: 0 });
  assert.equal(headUsd(null, null), 10000, 'kuru olmayan parada');
});

// ---------------------------------------------------------------- gider hep haritadan

test('onarimda ve iyilesmede bekleyen tam gider yazar (kuvvet satiri kalmasa da); planlanan ve imha edilen yazmaz; gemideki ucak sayilir', () => {
  const c = country('middle');
  const f = army(c, 'TUR');
  const id = unit(c, f, 200000);
  const [inf, ship] = c.s.unitTypes.map((u) => u.id);
  const full = cost(c);
  const set = (patch) => c.act('item:update', { id, patch });
  set({ forces: [{ typeId: inf, count: 100000 }], recovering: [{ typeId: inf, count: 60000, readyOn: '2026-05-01' }], repairs: [{ typeId: inf, count: 40000 }] });
  assert.ok(near(cost(c), full));
  set({ forces: [], recovering: [{ typeId: inf, count: 200000 }], repairs: [] });
  assert.ok(near(cost(c), full));
  for (const status of ['planned', 'destroyed']) { set({ status }); assert.equal(cost(c), 0, status); }
  set({ status: 'active', forces: [], recovering: [], repairs: [] });
  const jet = c.act('unitType:create', { unitType: { name: 'Uçak', category: 'fighter' } }).data.unitType.id;
  const carrier = c.act('unitType:create', { unitType: { name: 'Uçak gemisi', category: 'carrier' } }).data.unitType.id;
  set({ forces: [{ typeId: carrier, count: 1 }] });
  const bare = cost(c);
  set({ forces: [{ typeId: carrier, count: 1, embarked: [{ typeId: jet, count: 40 }] }] });
  const head = headUsd(c.s.govs.TUR, c.s.settings.fx);
  assert.ok(near((cost(c) - bare) / bare, (40 * unitCost(type('fighter'), head).year) / unitCost(type('carrier'), head).year, 1e-6));
  assert.ok(ship);
});

test('kur soku dolarla odenen bakimi pahalandirir; kuru yeniden belirlemek ve yeni referans kisi basi GSYIH\'yi kur kadar oynatir, surekli; geri al birebir', () => {
  const c = country('middle');
  const f = army(c, 'TUR');
  const jet = c.act('unitType:create', { unitType: { name: 'Uçak', category: 'fighter' } }).data.unitType.id;
  c.act('item:create', { item: { type: 'marker', layerId: c.s.layers[0].id, title: 'Us', factionId: f, forces: [{ typeId: jet, count: 400 }], geometry: { type: 'Point', coordinates: [35, 39] } } });
  const head = () => headUsd(c.s.govs.TUR, c.s.settings.fx);
  const [h0, a0] = [head(), cost(c)];
  const d = desk(c);
  const g0 = JSON.stringify(c.s.govs);
  d.act('fx:update', { shock: { code: 'TRY', pct: -50 } });
  assert.ok(near(head(), h0 / 2, 1e-5));
  assert.ok(cost(c) > a0 * 1.2 && cost(c) < a0 * 1.45, `${cost(c) / a0}`);
  const shocked = cost(c);
  d.act('fx:update', { rebase: 'TRY' });
  assert.ok(near(head(), h0 / 2, 1e-5) && near(cost(c), shocked, 1e-5), 'yeni referans gideri geri indirmez');
  d.act('fx:update', { rates: { TRY: 40 } });
  assert.ok(near(head(), h0, 1e-5) && near(cost(c), a0, 1e-5));
  for (let i = 0; i < 3; i++) d.undo();
  assert.equal(JSON.stringify(c.s.govs), g0);
  // ikinci, sonmus sokun ustune kucuk sok: gider dusmez
  c.act('fx:update', { shock: { code: 'TRY', pct: -50 } });
  c.skip(24);
  const before = cost(c) / c.view().card.econ.gdp;
  c.act('fx:update', { shock: { code: 'TRY', pct: -5 } });
  assert.ok(cost(c) / c.view().card.econ.gdp > before);
});

// ---------------------------------------------------------------- eski kart

test('eski kart: butcede sayilan birlik ulkeden ayrilinca satir eksiye dusmez; ekleyip silmek iz birakmaz; geri baglanan tam gider yazar; geri al birebir', () => {
  assert.deepEqual([heldLeft(100, 120, 80), heldLeft(100, 120, 130), heldLeft(-40, 100, 50), heldLeft(-40, 100, 130), heldLeft(5, 0, 0)], [80, 100, -20, -40, 0]);
  const { c, f, id } = opened();
  assert.ok(Math.abs(cost(c)) < 1e-6 * c.view().money.parts.inc, 'acilista satir yok');
  const d = desk(c);
  const g0 = JSON.stringify([c.s.govs, c.s.items, c.s.factions]);
  for (const [op, payload, back] of [['item:update', { id, patch: { payer: '-' } }, { id, patch: { payer: null } }], ['faction:update', { id: f, patch: { country: '-' } }, { id: f, patch: { country: 'TUR' } }]]) {
    d.act(op, payload);
    assert.ok(Math.abs(cost(c)) < 1, `ayrildi ${cost(c)}`);
    assert.ok(!c.s.govs.TUR.model.anc.mil, 'pay da gitti');
    d.act(op, back);
    assert.ok(cost(c) > 1e6, 'sonradan baglanan tam gider');
    d.undo();
    d.undo();
    assert.equal(JSON.stringify([c.s.govs, c.s.items, c.s.factions]), g0, op);
  }
  // ustune birlik ekleyip elle silmek
  const extra = unit(c, f, 50000);
  const full = cost(c);
  assert.ok(full > 1e6);
  c.act('item:delete', { id: extra });
  assert.ok(Math.abs(cost(c)) < 1);
  // silinen birlik ulkeye kazanc dogurmaz
  c.act('item:delete', { id });
  assert.ok(cost(c) >= 0 && cost(c) < 1);
});

test('eski kart: "Yeni denge", uc yil ve sablon Ordu satirini oynatmaz; "Tamamını gidere yaz" butun orduyu yazar, tek geri al', () => {
  const { c, f } = opened();
  unit(c, f, 100000);
  const was = cost(c);
  const at = () => cost(c) / c.view().card.econ.gdp;
  const pay = at();
  c.act('gov:model', { id: 'TUR', action: 'rebase' });
  assert.ok(near(cost(c), was, 0.02), `yeni denge ${cost(c)} / ${was}`);
  c.skip(36);
  assert.ok(near(at(), pay, 0.03), `uc yil ${at()} / ${pay}`);
  c.act('gov:model', { id: 'TUR', action: 'rebase' });
  assert.ok(near(at(), pay, 0.03), 'buyuyen ulkede yeni denge');
  c.act('fx:update', { rates: { TRY: 80 } });
  assert.ok(at() > 0 && near(at(), pay, 0.35));
  const s = sessionFromTemplate(templateFromSession(c.s, { withDates: true }).doc, { name: 'Y', admin: c.admin });
  assert.ok(near(upkeepBook(s).army('TUR').row, cost(c), 1e-6), 'sablon');
  const d = desk(c);
  const g0 = JSON.stringify(c.s.govs);
  const A = upkeepBook(c.s).army('TUR');
  assert.ok(A.held > 0 && near(A.row + A.held, A.sum, 1e-6));
  d.act('gov:model', { id: 'TUR', action: 'army' });
  assert.ok(near(cost(c), A.sum, 1e-6));
  assert.deepEqual([c.s.govs.TUR.model.anc.army, 'mil' in c.s.govs.TUR.model.anc], [0, false]);
  d.undo();
  assert.equal(JSON.stringify(c.s.govs), g0);
});

// ---------------------------------------------------------------- odeyen

test('toplu odeyen tek islem: yalniz birligi olan ikonlara; yeni taraf ulkesiyle ya da ulkesiz dogar; birlestirmede kalanin odeyeni gecer ve onizleme soyler', () => {
  const c = country('middle');
  country('middle', { c, id: 'SYR' });
  const f = army(c, 'TUR');
  const [a, b] = [unit(c, f, 1000), unit(c, f, 2000, [36, 39])];
  const bare = c.act('item:create', { item: { type: 'marker', layerId: c.s.layers[0].id, title: 'Sehir', geometry: { type: 'Point', coordinates: [34, 39] } } }).data.item.id;
  const of = (id) => c.s.items.find((x) => x.id === id);
  c.act('items:bulkUpdate', { ids: [a, b, bare], patch: { payer: 'SYR' } });
  assert.deepEqual([a, b, bare].map((id) => of(id).payer), ['SYR', 'SYR', undefined]);
  assert.equal(cost(c), 0);
  assert.throws(() => c.act('items:bulkUpdate', { ids: [a], patch: { payer: 'QQQ' } }), /bulunamadı/);
  c.act('items:bulkUpdate', { ids: [b], patch: { payer: null } });
  assert.equal('payer' in of(b), false);
  for (const [into, payer] of [[a, 'SYR'], [b, undefined]]) {
    const plan = mergePlan(c.s, [a, b], into);
    assert.deepEqual([plan.item.payer, plan.notes.payer], [payer, 1]);
  }
  const made = (faction) => c.act('party:create', { name: `T${Math.random()}`, faction }).data.faction;
  assert.deepEqual([made({ country: '-' }).country, made({ country: 'SYR' }).country, 'country' in made({})], ['-', 'SYR', false]);
  const n = c.s.factions.length;
  assert.throws(() => made({ country: 'QQQ' }), /bulunamadı/);
  assert.equal(c.s.factions.length, n);
});

test('gider defteri motorla ayni sayi: birlikler toplami Ordu satiri; nedeni olan ulkede tutar yok', () => {
  const c = country('middle');
  const f = army(c, 'TUR');
  const ids = [unit(c, f, 90000), unit(c, f, 3, [30, 36], { category: 'warship' })];
  c.skip(7);
  const of = (id) => c.s.items.find((x) => x.id === id);
  let B = upkeepBook(c.s);
  assert.ok(near(ids.reduce((n, id) => n + B.item(of(id)).monthly, 0), cost(c), 1e-9));
  assert.deepEqual([B.army('TUR').rows.length, near(B.army('TUR').sum, cost(c), 1e-9), B.army('TUR').held], [2, true, 0]);
  assert.ok(near(3 * B.type(c.s.unitTypes[1], 'TUR'), B.item(of(ids[1])).monthly, 1e-9));
  assert.deepEqual([B.item(of(ids[0])).from, B.payer('GRC').why, B.item({ ...of(ids[0]), payer: '-' }).owner], ['party', 'card', '']);
  c.act('session:balance', { patch: { economyImpact: 0 } });
  assert.equal(upkeepBook(c.s).payer('TUR').why, 'off');
  c.act('session:balance', { patch: { economyImpact: 1 } });
  write(c, 'TUR', ({ econ: { gdp: _g, ...econ }, ...g }) => ({ ...g, econ })); // eslint-disable-line no-unused-vars
  assert.equal(upkeepBook(c.s).payer('TUR').why, 'soon'); // SPEC-v49: kasasi ve geliri bilinen ulkede gider ilk ay basinda baslar
  c.act('gov:model', { id: 'TUR', action: 'off' });
  B = upkeepBook(c.s);
  assert.deepEqual([B.payer('TUR').why, B.item(of(ids[0])).monthly], ['closed', 0]);
});

// ---------------------------------------------------------------- takviye ve gizlilik

test('takviye: F-22 puani MiG-15 puanindan pahali; kasasi bos ulkede bedel ic borca gecer, eski kartta dusulmez; tek geri al', () => {
  const c = country('middle');
  const f = army(c, 'TUR');
  const mk = (name, v) => c.act('unitType:create', { unitType: { name, ...type('fighter', v) } }).data.unitType.id;
  const put = (typeId) => c.act('item:create', { item: { type: 'marker', layerId: c.s.layers[0].id, title: 'Us', factionId: f, forces: [{ typeId, count: 100 }], geometry: { type: 'Point', coordinates: [35, 39] } } }).data.item.id;
  const [hi, lo] = [put(mk('A', 88)), put(mk('B', 22))];
  const buy = (id) => reinforcePlans(c.s, [id]).p50.payers[0];
  assert.ok(buy(hi).cost > buy(lo).cost * 3 && buy(hi).monthly > buy(lo).monthly * 3);
  const before = cost(c);
  const want = buy(hi).monthly;
  const d = desk(c);
  d.act('unit:reinforce', { ids: [hi], size: 'p50' });
  assert.ok(near(cost(c) - before, want, 1e-6), 'pencerenin soyledigi aylik artis');
  d.undo();
  // gercek ulkenin bos kasasi
  write(c, 'TUR', ({ econ: { budget: _b, ...econ }, ...g }) => ({ ...g, econ, real: { f: { 'econ.gdp': [1e12, 2025, 0] }, fill: [] } })); // eslint-disable-line no-unused-vars
  const p = buy(hi);
  assert.deepEqual([p.blank, p.debt, p.cost > 0], [true, true, true]);
  const g0 = JSON.stringify(c.s.govs);
  const debt = c.view().calc.totalDebt;
  d.act('unit:reinforce', { ids: [hi], size: 'p50' });
  assert.equal(c.s.govs.TUR.econ.budget, undefined);
  assert.ok(near(c.view().calc.totalDebt - debt, p.cost, 1e-6), 'borc o gun gorunur');
  d.undo();
  assert.equal(JSON.stringify(c.s.govs), g0);
  legacy(c);
  assert.deepEqual([buy(hi).cost, buy(hi).debt], [0, undefined], 'kapisi acilmamis eski kart');
});

test('baska ulkenin kasasi iki anlamli basamakla gider (kart, egilim, gecmis cizgi); delegasyon tam okur', () => {
  const c = country('middle');
  country('middle', { c, id: 'SYR' });
  const mk = (username, role = 'delegate') => makeProfile({ username, displayName: username, role, passHash: 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB' });
  const [mine, rival, press] = [mk('tur'), mk('syr'), mk('basin', 'observer')];
  c.s.profiles.push(mine, rival, press);
  c.act('gov:update', { id: 'TUR', patch: { delegation: { profiles: [mine.id], groups: [] }, econ: { budget: 123456789012 } } });
  const see = (p) => filterStateFor(buildFullState(c.s), p).govs.TUR;
  assert.deepEqual([see(mine), see(rival), see(press)].map((g) => g.econ.budget), [123456789012, 1.2e11, 1.2e11]);
  assert.equal(see(rival).prev['econ.budget'], Number(see(mine).prev['econ.budget'].toPrecision(2)));
  assert.equal(see(rival).econ.gdp, see(mine).econ.gdp, 'oteki sayilar oldugu gibi');
  c.skip(3);
  const { track } = c.s.govs.TUR;
  const cash = (t) => t.slice(1).map((r) => r.split(',')[3]);
  assert.deepEqual(cash(trackFor(track)).map(Number), cash(trackFor(track, { delegation: true })).map((v) => Number(Number(v).toPrecision(2))));
});
