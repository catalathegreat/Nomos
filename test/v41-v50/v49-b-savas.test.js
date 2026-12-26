// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). v49 kol B: savas sonucunun yazimi, uzaktan vurusta karsi ates ve
// ongoru, takviye tutari, kismi esir birakma. Motor ve islemler gercek; butun sayilar soyut oyun verisidir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { realScene, rng } from '../yardimcilar/v25-gerial-gercek-ortak.js';
import { simulateBattle } from '../../shared/combat.js';
import { strikePlan } from '../../shared/strike.js';
import { newsText } from '../../shared/civil.js';
import { missingOf, reinforcePlans, replacementCost } from '../../shared/reinforce.js';
import { partReturn, peopleOf } from '../../shared/prisoners.js';
import { unitTypesOf } from '../../shared/army.js';
import { NEW_SESSION_BALANCE } from '../../shared/schema.js';
import { UNIT_CATEGORIES, defaultScores, unitCategory } from '../../shared/units.js';

const ctx = { simulate: simulateBattle, terrain: {} };
function sahne() {
  const x = realScene();
  x.act('faction:relation', { a: x.F, b: x.G, relation: 'hostile' });
  const T = Object.fromEntries(UNIT_CATEGORIES.map((k) => [k.key, x.act('unitType:create', { unitType: { name: k.label, category: k.key } }).unitType.id]));
  const put = (title, f, lng, rows, lat = 39, extra = {}) => x.act('item:create', { item: {
    type: 'marker', layerId: x.P, geometry: { type: 'Point', coordinates: [lng, lat] }, title, factionId: f, ...extra,
    ...(rows ? { forces: Object.entries(rows).map(([k, c]) => (typeof c === 'object' ? { typeId: T[k], count: c.n, embarked: Object.entries(c.wing).map(([w, n]) => ({ typeId: T[w], count: n })) } : { typeId: T[k], count: c })) } : {}),
  } }).item.id;
  const vur = (shooters, target, o = {}) => x.act('battle:strike', { shooters, target, approach: 'standoff', salvos: 2, seed: 3, ...o }, x.admin, ctx).battle;
  const plan = (shooters, target, approach = 'standoff') => strikePlan({
    items: x.s.items, unitTypes: x.s.unitTypes, relations: x.s.relations, shooterIds: shooters, targetId: target, approach, balance: x.s.balance,
  });
  return { x, T, put, vur, plan };
}
const isAir = (l) => unitCategory(l.category).targetClass === 'air';

test('S-1: vurus ozetindeki dusen ucak, tablo ile hava grubu satirinin toplamidir; karsilayanlarda da', () => {
  let hava = 0;
  let karsi = 0;
  for (let s = 0; s < 40; s++) {
    const r = rng(s * 7 + 1);
    const n = (a, b) => a + Math.floor(r() * (b - a + 1));
    const { x, put, vur } = sahne();
    const a = [put('Gemi', x.F, 35, { carrier: { n: 1, wing: { fighter: n(1, 30), helicopter: n(1, 10) } }, warship: n(1, 3) }), put('Us', x.F, 35.1, { fighter: n(4, 24) })];
    const t = put('Hedef', x.G, 35.4, { warship: n(1, 4), sam: n(1, 3) });
    put('Karsi gemi', x.G, 35.6, { carrier: { n: 1, wing: { fighter: n(2, 20) } }, sam: 1 });
    const d = vur(a, t, { salvos: n(1, 3), seed: s });
    const say = (re, text) => Number((text.match(re) || [0, 0])[1]);
    const lost = (i, role) => d.sides[i].units.filter((u) => !!u.role === role).flatMap((u) => u.lines).filter(isAir).reduce((q, l) => q + l.lost, 0)
      + (d.carrier || []).filter((c) => c.side === d.sides[i].key && !!c.role === role).reduce((q, c) => q + c.lost, 0);
    assert.equal(say(/(\d+) uçak düşürdü/, d.summary.text), lost(0, false), `tohum ${s}: ${d.summary.text}`);
    assert.equal(say(/shot down (\d+) aircraft/, d.summary.textEn), lost(0, false));
    assert.equal(say(/Karşılamaya çıkan (\d+) uçak düştü/, d.summary.text), lost(1, true), `tohum ${s}: ${d.summary.text}`);
    if (d.carrier) hava += lost(0, false);
    karsi += lost(1, true);
  }
  assert.ok(hava > 40 && karsi > 5, `${hava} ${karsi}`);
});

test('S-2: ucakla, hava grubuyla ya da kamikazeyle vurana karsi ates acilmaz; pencere ile motor ayni kurali okur; topcu yine cevap alir', () => {
  const { x, put, vur, plan } = sahne();
  const gemi = put('Gemi', x.F, 35, { carrier: { n: 1, wing: { fighter: 20 } } });
  const us = put('Us', x.F, 35, { fighter: 20, radar: 2 });
  const kam = put('Kamikaze', x.F, 35, { loitering_munition: 40, radar: 2 });
  const top = put('Topcu', x.F, 35.6, { artillery: 40, radar: 2 });
  const karma = put('Karma', x.F, 35.6, { rocket_artillery: 10, radar: 2 });
  const hedef = put('Filo', x.G, 35.7, { missile_ship: 12, warship: 4 });
  const yer = (d, id) => d.sides[0].units.find((u) => u.itemId === id).lines.filter((l) => !isAir(l) && unitCategory(l.category).key !== 'loitering_munition').reduce((n, l) => n + l.lost, 0);
  for (const id of [gemi, us, kam]) {
    assert.equal(plan([id], hedef).counters, undefined);
    for (let seed = 1; seed <= 8; seed++) {
      const d = vur([id], hedef, { salvos: 3, seed });
      assert.equal(yer(d, id), 0, x.it(id).title);
      assert.doesNotMatch(d.summary.text + JSON.stringify(d.notes), /Karşı ateş/);
    }
  }
  assert.deepEqual(plan([top], hedef).counters.map((i) => i.id), [hedef]);
  let cevap = 0;
  for (let seed = 1; seed <= 8; seed++) cevap += yer(vur([top], hedef, { salvos: 3, seed }), top);
  assert.ok(cevap > 0);
  // birlikte vurunca cevap yalniz yerden atan ikona gider
  let ortak = 0;
  for (let seed = 1; seed <= 8; seed++) {
    const d = vur([us, karma], hedef, { salvos: 3, seed });
    assert.equal(yer(d, us), 0);
    ortak += yer(d, karma);
  }
  assert.ok(ortak > 0);
});

test('S-9: ucak rokete karsi kalkmaz: plan karsilama yazmaz; ucak, hava grubu ve kamikaze yolunda yazar', () => {
  const { x, put, vur, plan } = sahne();
  const rok = put('Roket', x.F, 35, { rocket_artillery: 20 });
  const kam = put('Kamikaze', x.F, 35, { loitering_munition: 40 });
  const us = put('Us', x.F, 35, { fighter: 12 });
  const hedef = put('Tank', x.G, 35.3, { tank: 30 });
  const gemi = put('Gemi', x.G, 35.3, { carrier: { n: 1, wing: { fighter: 20 } } });
  const row = (id) => plan([id], hedef).defenders.find((d) => d.item.id === gemi);
  assert.equal(row(rok).fighters, false, 'yakin savunmasi rokete ates eder, ucagi kalkmaz');
  assert.equal(row(kam).fighters, true);
  assert.equal(row(us).fighters, true);
  const d = vur([rok], hedef);
  assert.equal((d.carrier || []).some((c) => c.itemId === gemi && c.lost > 0), false);
  const b = x.s.battles.at(-1);
  assert.equal(b.basis.some((q) => q.itemId === gemi), false, 'kaybi olamayan gemi raporun dayanagi degil');
});

test('S-11: plan hedefin kendi hava savunmasini soyler; uzaktan atista kisa menzilli, cephanesiz ve radar yazilmaz', () => {
  const { x, T, put, vur, plan } = sahne();
  const us = put('Us', x.F, 35, { fighter: 20 });
  const kam = put('Kamikaze', x.F, 35, { loitering_munition: 40 });
  const top = put('Topcu', x.F, 35.2, { artillery: 10 });
  const hedef = put('Hedef', x.G, 35.4, { sam: 2, aa_gun: 6, radar: 1, fighter: 8 });
  const say = (id, ap) => (plan([id], hedef, ap).guard || []).map((r) => [r.typeId, r.count]);
  assert.deepEqual(say(us, 'standoff'), [[T.sam, 2]]);
  assert.deepEqual(say(us, 'sead'), [[T.sam, 2]]);
  assert.deepEqual(say(us, 'close'), [[T.sam, 2], [T.aa_gun, 6]]);
  assert.deepEqual(say(kam, 'standoff'), [[T.sam, 2], [T.aa_gun, 6]]);
  assert.equal(plan([top], hedef).guard, undefined, 'top mermisi onlenmez');
  x.act('item:update', { id: hedef, patch: { ammo: 0 } });
  assert.equal(plan([us], hedef, 'close').guard, undefined, 'cephanesi bitmis');
  x.act('item:update', { id: hedef, patch: { ammo: 100 } });
  // ucak duserse pencerede bir savunan vardi
  for (let seed = 1; seed <= 20; seed++) {
    const r = rng(seed);
    const cats = ['sam', 'aa_gun', 'manpads', 'warship', 'infantry', 'tank'].filter(() => r() < 0.4);
    if (!cats.length) continue;
    const h = put(`H${seed}`, x.G, 35.4 + r() * 0.3, Object.fromEntries(cats.map((c) => [c, 1 + Math.floor(r() * 8)])), 39.2);
    for (const ap of ['standoff', 'close', 'sead']) {
      const p = plan([us], h, ap);
      const d = vur([us], h, { approach: ap, seed, salvos: 3 });
      if (/uçak düşürdü/.test(d.summary.text)) assert.ok(p.guard || p.defenders.length || cats.every((c) => c === 'infantry' || c === 'manpads'), `${seed} ${ap} ${cats} ${d.summary.text}`);
    }
  }
});

test('S-8: tesisin yikim yuzdesi ozette, adim gunlugunde ve hasar puaninda ayni (denge carpani 0,5 ile 3)', () => {
  for (const oran of [0.5, 1, 1.5, 3]) {
    const { x, put, vur } = sahne();
    x.act('session:balance', { patch: { facilityDamage: oran } });
    const top = put('Topcu', x.F, 35, { artillery: 40 });
    const f = put('Rafineri', undefined, 35.1, null, 39, { economy: { kind: 'refinery', owner: 'TUR' } });
    for (const salvos of [1, 3]) {
      const d = vur([top], f, { force: true, salvos, seed: 5 });
      const hasar = (d.facilities.find((q) => q.itemId === f) || { damage: 0 }).damage;
      assert.ok(hasar > 0);
      assert.match(d.summary.text, new RegExp(`tesisin %${hasar} kadarı yıkıldı`));
      assert.match(d.summary.textEn, new RegExp(`${hasar}% of the facility`));
      const adim = d.roundsLog.flatMap((q) => q.events).map((e) => Number((e.tr.match(/tesisin %(\d+) kadarı/) || [0, 0])[1])).reduce((a, b) => a + b, 0);
      assert.equal(adim, hasar, 'adimlarin toplami');
    }
  }
});

test('S-5: sivil kayipli haberde iki yan ve sonuc yazar, masanin ayrintisi yine girmez', () => {
  const report = {
    sides: [{ key: 'A', label: 'Alfa', units: [{ itemId: 'a' }] }, { key: 'B', label: 'Bravo', units: [{ itemId: 'b' }] }],
    summary: { text: 'Alfa üstün geldi. Kayıp oranları: Alfa %12, Bravo %66.', textEn: 'Alfa prevailed. Loss rates: Alfa 12%, Bravo 66%.' },
  };
  const civilians = [{ itemId: 'b', place: 'Kuneytire', placeEn: 'Quneitra', casualties: 1, by: 'A' }];
  const n = newsText({ report, civilians });
  assert.equal(n.tr, 'Alfa ile Bravo arasında Kuneytire yakınlarında çatışma. Alfa üstün geldi. Kayıp oranları: Alfa %12, Bravo %66. Alfa kuvvetlerinin ateşi tahminen 1 sivil kayba yol açtı.');
  assert.equal(n.en, 'Clashes between Alfa and Bravo near Quneitra. Alfa prevailed. Loss rates: Alfa 12%, Bravo 66%. Fire from Alfa forces caused an estimated 1 civilian casualty.');
  const strike = { ...report, mode: 'strike', summary: {
    text: 'Alfa, Liman hedefini uzaktan vurdu: hedefte 4 birlik kaybı. Karşı ateş vuran birliklere 2 kayıp verdirdi. Roket ve füze: 9 atıldı, 1 önlendi, 8 isabet etti.',
    textEn: 'Alfa struck Liman from afar: 4 units lost at the target. Counter-fire cost the striking units 2 losses. Rockets and missiles: 9 fired, 1 intercepted, 8 hit.',
  } };
  const v = newsText({ report: strike, civilians });
  assert.equal(v.tr, 'Kuneytire yakınlarında vuruş. Alfa, Liman hedefini uzaktan vurdu: hedefte 4 birlik kaybı. Alfa kuvvetlerinin ateşi tahminen 1 sivil kayba yol açtı.');
  assert.equal(v.en, 'Strike near Quneitra. Alfa struck Liman from afar: 4 units lost at the target. Fire from Alfa forces caused an estimated 1 civilian casualty.');
});

const TYPES = UNIT_CATEGORIES.map((c) => ({ id: c.key, name: c.label, nameEn: c.labelEn, category: c.key, scores: defaultScores(c.key), multiplier: 1, rangeKm: null, targets: null }));
test('S-6: "Neden böyle bitti" ucak gemisinin hava grubunu sayar; kazananin olmayan sayi ustunlugu tek neden olmaz', () => {
  let n = 0;
  for (let s = 0; s < 120; s++) {
    const r = rng(s + 77);
    const i = (a, b) => a + Math.floor(r() * (b - a + 1));
    const R = simulateBattle({ sides: [
      { key: 'A', posture: 'attack', units: [{ itemId: 'a', title: 'a', factionId: 'fa', lat: 39, lng: 35, lines: [{ typeId: 'carrier', count: 1, embarked: [{ typeId: 'fighter', count: i(12, 40) }, ...(s % 2 ? [{ typeId: 'helicopter', count: 8 }] : [])] }, { typeId: 'warship', count: i(1, 4) }] }] },
      { key: 'B', posture: 'defend', units: [{ itemId: 'b', title: 'b', factionId: 'fb', lat: 39, lng: 35.6, lines: [{ typeId: 'warship', count: i(2, 8) }, { typeId: 'missile_ship', count: i(1, 4) }] }] },
    ], unitTypes: TYPES, factions: [{ id: 'fa', name: 'Kuzey' }, { id: 'fb', name: 'Guney' }], rounds: 6, seed: s, balance: NEW_SESSION_BALANCE, conditions: {} });
    if (R.summary.winner !== 'A') continue;
    n += 1;
    const tr = (R.reasons || []).map((q) => q.tr);
    assert.ok(tr.some((q) => /^Kuzey tarafında belirleyici olan Uçak gemisi hava grubu/.test(q)), JSON.stringify(tr));
    for (const q of tr) if (/^Guney .*kat üstündü/.test(q)) assert.match(q, /, bu yetmedi\.$/);
  }
  assert.ok(n > 100, String(n));
});

test('S-3, S-4: karsilayan ussun ve gemideki ucaklarin kaybi tutara girer; "Eksikleri tamamla" hava grubunu kapasite icinde doldurur', () => {
  const { x, T, put, vur } = sahne();
  x.act('session:update', { patch: { settings: { gameDate: '2026-01-01' } } });
  const us = put('Us', x.F, 35, { fighter: 30, bomber: 10 });
  const hedef = put('Hedef', x.G, 35.4, { tank: 20 });
  const gemi = put('Gemi', x.G, 35.5, { carrier: { n: 1, wing: { fighter: 20, helicopter: 6 } }, warship: 1 });
  const avci = put('Avci ussu', x.G, 35.6, { fighter: 24 });
  let d = null;
  for (let seed = 1; seed < 40; seed++) {
    d = vur([us], hedef, { seed, salvos: 3, approach: 'close' });
    const u = (id) => d.sides[1].units.find((q) => q.itemId === id);
    if (u(avci) && u(avci).lines.some((l) => l.lost - (l.damaged || 0) > 0) && (d.carrier || []).some((c) => c.itemId === gemi && c.lost > 0)) break;
  }
  const avciLine = d.sides[1].units.find((u) => u.itemId === avci).lines[0];
  const gemiLost = d.carrier.find((c) => c.itemId === gemi).lost;
  const hedefLost = d.sides[1].units.find((u) => u.itemId === hedef).lines.reduce((n, l) => n + l.lost - (l.damaged || 0), 0);
  const G = replacementCost(x.s, d).sides.get(d.sides[1].key);
  assert.equal(G.free + G.payers.reduce((n, p) => n + p.count, 0), hedefLost + avciLine.lost - (avciLine.damaged || 0) + gemiLost);
  x.act('battle:apply', { id: d.id });
  const kalan = () => Object.fromEntries(x.it(gemi).forces.find((f) => f.typeId === T.carrier).embarked.map((e) => [e.typeId, e.count]));
  const once = kalan();
  assert.equal(20 + 6 - once[T.fighter] - once[T.helicopter], gemiLost);
  const eksik = missingOf(x.it(gemi), x.s.battles);
  assert.deepEqual(eksik.map((m) => [m.typeId, m.count, m.embarked.reduce((n, e) => n + e.count, 0)]), [[T.carrier, 0, gemiLost]]);
  const plan = reinforcePlans(x.s, [gemi]).full;
  assert.equal(plan.count, gemiLost);
  const out = x.act('unit:reinforce', { ids: [gemi], size: 'full', stamp: plan.stamp });
  assert.equal(out.count, gemiLost);
  assert.deepEqual(kalan(), { [T.fighter]: 20, [T.helicopter]: 6 });
  assert.equal(x.it(gemi).forces.find((f) => f.typeId === T.carrier).count, 1, 'ikinci gemi gelmez');
  assert.deepEqual(missingOf(x.it(gemi), x.s.battles), [], 'ikinci kez istenmez');
  x.undo();
  assert.deepEqual(kalan(), once);
  // kapasite: kart sonradan kuculduyse yalniz sigan kadari
  x.act('unitType:update', { id: T.carrier, patch: { airWingMax: 26 - gemiLost + 1 } });
  assert.equal(reinforcePlans(x.s, [gemi]).full.count, 1);
});

test('S-3: kaybi haritaya yazilan karsilayan us kendi tarafinin okudugu tutari (toll) tasir', () => {
  const base = { itemId: 'u', lines: [{ typeId: 't', count: 24 }] };
  const state = {
    items: [{ id: 'u', type: 'marker', factionId: 'f', forces: [{ typeId: 't', count: 24 }] }], factions: [{ id: 'f', name: 'F', country: 'SYR' }],
    unitTypes: [{ id: 't', name: 'Jet', category: 'fighter', scores: defaultScores('fighter'), multiplier: 1 }], balance: NEW_SESSION_BALANCE, settings: {},
    govs: { SYR: { currency: 'SYP', econ: { gdp: 2e10, population: 2e7 }, model: { v: 1, on: true, price: 1, anc: { up: 1, gdp: 2e10 } } } },
  };
  const report = (role) => ({ sides: [{ key: 'B', units: [{ itemId: 'u', ...(role ? { role } : {}), lines: [{ typeId: 't', lost: 12, damaged: 5 }] }] }], basis: [base] });
  const a = replacementCost(state, report('screen'));
  assert.equal(a.sides.get('B').payers[0].count, 7);
  assert.ok(a.items.get('u').cost > 0);
  assert.deepEqual(a, replacementCost(state, report('')));
  assert.equal(replacementCost(state, { ...report('screen'), basis: [] }).items.size, 0, 'dayanakta olmayan perdeleyen sayilmaz');
});

test('S-7: teslim alinmis birligin kismi donusunde insan ne cogalir ne kaybolur', () => {
  const { x, T, put } = sahne();
  const types = () => unitTypesOf(x.s);
  x.act('session:update', { patch: { settings: { gameDate: '2026-01-01' } } });
  const halk = () => x.s.items.reduce((n, i) => n + peopleOf(i, types()), 0);
  const esir = () => (x.s.factions.find((f) => f.id === x.G).held || []).reduce((n, h) => n + h.count, 0);
  for (const birak of [8, 10, 12, 16, 20, 31, 32]) {
    const u = put(`Kale ${birak}`, x.F, 35 + birak / 10, { sam: 1, tank: 3 });
    x.act('item:update', { id: u, patch: { cutOff: true } });
    const gun = `${2027 + birak}-01-01`;
    x.act('session:update', { patch: { settings: { gameDate: gun } } });
    const [h0, e0] = [halk(), esir()];
    x.act('unit:surrender', { id: u, to: x.G });
    assert.equal(esir() - e0, 32);
    const r = x.act('faction:prisoners', { id: x.G, factionId: x.F, count: esir() - birak, to: u });
    assert.equal(halk() + esir(), h0 + e0, `${birak} esir`);
    assert.equal(r.returned, peopleOf(x.it(u), types()));
    assert.ok(r.returned <= birak && r.returned >= ({ 16: 12 }[birak] || birak - 3), `${birak} -> ${r.returned}`);
    if (birak === 32) assert.deepEqual(x.it(u).forces, [{ typeId: T.sam, count: 1 }, { typeId: T.tank, count: 3 }]);
  }
});

test('S-7: rastgele birliklerde donen insan istenenden cok olmaz, artan hicbir satiri tamamlayamaz; ucak gemisiyle doner', () => {
  const types = new Map(TYPES.map((u) => [u.id, u]));
  for (let s = 0; s < 400; s++) {
    const r = rng(s);
    const i = (a, b) => a + Math.floor(r() * (b - a + 1));
    const rows = UNIT_CATEGORIES.filter(() => r() < 0.2).map((c) => ({ typeId: c.key, count: i(1, c.targetClass === 'infantry' ? 2000 : 12), ...(c.key === 'carrier' ? { embarked: [{ typeId: 'fighter', count: i(0, 30) }, { typeId: 'drone', count: i(0, 10) }] } : {}) }));
    const item = { forces: rows, recovering: r() < 0.3 ? [{ typeId: 'infantry', count: i(1, 300), readyOn: '2026-01-01' }] : undefined };
    const from = peopleOf(item, types);
    if (!from) continue;
    const want = i(1, from);
    const p = partReturn(item, types, want);
    assert.equal(p.people, peopleOf(p, types), `tohum ${s}`);
    assert.ok(p.people <= want);
    const all = (o) => ['forces', 'recovering'].flatMap((k) => (o[k] || []).map((x) => [k, x]));
    for (const [k, x] of all(p)) assert.ok(x.count > 0 && x.count <= item[k].find((y) => y.typeId === x.typeId).count);
    if (item.forces.some((x) => x.typeId === 'infantry') && p.forces.find((x) => x.typeId === 'infantry')?.count < item.forces.find((x) => x.typeId === 'infantry').count) assert.equal(p.people, want, 'piyade varken artik kalmaz');
    const ship = p.forces.find((x) => x.typeId === 'carrier');
    if (ship) assert.ok(ship.embarked.reduce((n, e) => n + e.count, 0) <= 40 * ship.count);
    const { people, ...same } = partReturn(item, types, from);
    assert.equal(people, from);
    assert.deepEqual(same.forces, rows, 'hepsi birakilinca oldugu gibi');
  }
});

test('pencere metni: kismi donuste defterde kalan soylenir', () => {
  const src = readFileSync(new URL('../../public/js/prisoners-ui.js', import.meta.url), 'utf8');
  assert.match(src, /res\.returned/);
  assert.match(src, /Mürettebatı tamamlanamayan \{n\} esir defterde kaldı/);
});
