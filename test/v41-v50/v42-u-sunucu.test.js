// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v42 bolum 2, sunucu: gov:setup (tek ve toplu kurulum ayni kart,
// dovizli borc, iliski satirlari, tavanlar, tek geri al), gov:player (kim oynuyor) ve taraf girislerinin delegasyonu izlemesi. Gercek applyOp.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scene, M, D } from '../yardimcilar/v41-ortak.js';
import { applyOp, makeProfile } from '../../server/ops.js';
import { createHistory, captureHistory } from '../../server/undo.js';
import { buildFullState, captureState } from '../../server/realtime.js';
import { filterStateFor } from '../../shared/visibility.js';
import { seedRate } from '../../shared/currencies.js';
import { playersOf, partyNamed, partiesOf } from '../../shared/gov-players.js';
import { countryOfParty } from '../../shared/party-country.js';
import { countryNameOf, loadCountryNames, COUNTRIES_GEOJSON } from '../../server/country-names.js';
import { govBytes, govsBytes, GOV_BYTES_MAX, GOVS_TOTAL_BYTES, GOVS_MAX } from '../../shared/gov.js';
import { headUsd, unitCost } from '../../shared/upkeep-cost.js';
import fs from 'node:fs';

loadCountryNames();
const CODES = JSON.parse(fs.readFileSync(COUNTRIES_GEOJSON, 'utf8')).features.map((f) => f.id || f.properties.code).filter((c) => /^[A-Z]{3}$/.test(c) && countryNameOf(c));
const plain = (card) => { const { updatedAt: _u, ...rest } = card; return rest; };
const copy = (x) => JSON.parse(JSON.stringify(x));
const state = (c) => JSON.stringify([c.s.govs, c.s.factions, c.s.settings, c.s.relations]);
const close = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) <= Math.abs(b) * e + 1, `${a} ~ ${b}`);
const PASS = 'gizli-sifre-1';

// Geri al kaydi tutan masalar (realtime.js'in akisi)
function desks(c) {
  const history = createHistory();
  let now = 1_000_000;
  const run = (by, kind, payload, ctx = {}) => {
    const before = captureHistory(c.s, captureState(c.s));
    const op = { kind, ...payload };
    const res = applyOp(c.s, by, op, ctx);
    history.record(c.s, { profile: by, tab: `sekme_${by.username}_000001`, op, res, before, now: (now += 5000) });
    return res;
  };
  return (by = c.admin) => ({
    act: (kind, payload = {}) => run(by, kind, payload),
    hist: (dir) => { const r = run(by, `history:${dir}`, {}, { history: history.forTab(c.s, by, `sekme_${by.username}_000001`) }); assert.deepEqual(r.data.history.skipped || [], [], dir); return r; },
  });
}
let seq = 0;
const person = (c, name = `Delege ${++seq}`, extra = {}) => {
  const p = makeProfile({ username: `u${++seq}`, displayName: name, role: 'delegate', passHash: c.admin.passHash, ...extra });
  c.s.profiles = [...c.s.profiles, p];
  return p;
};
const army = (act, name, profiles = []) => {
  const id = act('faction:create', { faction: { name } }).data.faction.id;
  if (profiles.length) act('faction:update', { id, patch: { parties: { profiles: profiles.map((p) => p.id), groups: [] } } });
  return id;
};
const del = (c, id = 'TUR') => (c.s.govs[id].delegation ? c.s.govs[id].delegation.profiles : []);
const viewAs = (c, p) => filterStateFor(buildFullState(c.s), p);

test('tek ve toplu kurulum ayni karti dogurur; eski gov:update bicimi de calisir', () => {
  const rows = [{ id: 'TUR', kind: 'middle', size: 'l' }, { id: 'SYR', kind: 'fragile', size: 's' }, { id: 'DEU', kind: 'rich', size: 'm' },
    { id: 'EGY', kind: 'middle', size: 'm', tune: { inflation: 20, debtRatio: 80, stability: 'low' } }];
  const many = scene();
  many.act('gov:setup', { list: rows });
  const bare = (card) => { const x = plain(card); delete x.relations; x.model = copy(x.model); if (x.model.anc.m) delete x.model.anc.m; return x; };
  for (const x of rows) {
    const one = scene();
    one.act('gov:setup', { list: [x] });
    assert.deepEqual(bare(one.s.govs[x.id]), bare(many.s.govs[x.id]), x.id);
    const { currency } = one.s.govs[x.id];
    const old = scene();
    old.act('gov:update', { id: x.id, patch: M.setupPatch({ kind: x.kind, size: x.size, currency, perUsd: seedRate(currency), tune: x.tune }) });
    const a = copy(one.s.govs[x.id]);
    const b = copy(old.s.govs[x.id]);
    delete a.loans;
    delete a.econ.debt;
    delete b.econ.debt;
    assert.deepEqual(plain(a), plain(b), `${x.id}: gov:update ile ayni`);
    assert.deepEqual(one.s.settings, old.s.settings, 'ayni kur tohumu');
  }
  assert.equal(many.s.govs.TUR.settledThrough, D);
  assert.equal(many.s.govs.TUR.currency, 'TRY');
});

test('para birimi: verilmezse ulkenin kendi parasi, bos para birimsiz, kurgusal para ayni islemde; devlet ogesi', () => {
  const c = scene();
  const layer = c.act('layer:create', { layer: { name: 'H' } }).data.layer.id;
  const st = c.act('item:create', { item: { type: 'polygon', kind: 'state', layerId: layer, title: 'Orfe', geometry: { type: 'Polygon', coordinates: [[[10, 10], [12, 10], [12, 12], [10, 10]]] } } }).data.item.id;
  c.act('gov:setup', { list: [{ id: 'TUR', currency: '' }, { id: 'SYR', currency: 'USD' }, { id: st, currency: 'QOR', customCurrency: { code: 'QOR', name: 'Orfe lirası', symbol: 'Ø', perUsd: 4 } }, { id: 'ZAF' }] });
  assert.equal('currency' in c.s.govs.TUR, false);
  assert.equal('loans' in c.s.govs.TUR, false, 'para birimi yok: dolar kalemi yok');
  assert.equal('loans' in c.s.govs.SYR, false, 'parasi dolar: kalem yok');
  assert.equal(c.s.govs[st].currency, 'QOR');
  assert.equal(c.s.govs[st].loans.length, 1);
  assert.equal(c.s.settings.fx.custom[0].code, 'QOR');
  assert.equal(c.s.govs.ZAF.currency, 'ZAR');
  assert.throws(() => c.act('gov:setup', { list: [{ id: 'FRA', currency: 'EUR', customCurrency: { code: 'QAB', name: 'X', perUsd: 1 } }] }), /aynı işlemde/);
});

test('dovizli borc: toplam borc, faiz ve kasa dengesi ayni; %50 deger kaybinda borc yuku agirlasir (2.5)', () => {
  for (const [kind, share] of [['middle', 40], ['fragile', 30], ['rich', 0]]) {
    const a = scene();
    a.act('gov:setup', { list: [{ id: 'TUR', kind }] });
    const b = scene();
    b.act('gov:update', { id: 'TUR', patch: M.setupPatch({ kind, currency: 'TRY', perUsd: seedRate('TRY') }) });
    const [va, vb] = [a.view(), b.view()];
    close(va.calc.totalDebt, vb.calc.totalDebt);
    close(va.money.monthly, vb.money.monthly, 1e-6);
    assert.ok(Math.abs((va.calc.foreignShare || 0) - share) < 1, `${kind}: ${va.calc.foreignShare}`);
    assert.deepEqual(a.s.govs.TUR.loans ? a.s.govs.TUR.loans.map((l) => [l.cur, l.rate, 'from' in l]) : [], share ? [['USD', a.s.govs.TUR.econ.interestRate, false]] : []);
    if (kind !== 'middle') continue;
    close(va.money.monthly, 0);
    for (const c of [a, b]) c.act('fx:update', { shock: { code: 'TRY', pct: -50 } });
    assert.ok(a.view().calc.debtRatio > va.calc.debtRatio + 10, `borc yuku ${va.calc.debtRatio} -> ${a.view().calc.debtRatio}`);
    assert.ok(a.view().calc.debtRatio > b.view().calc.debtRatio + 10, 'dolar kalemi olmayan karttan belirgin agir');
    assert.ok(a.view().money.monthly < b.view().money.monthly, 'faizi de agirlasir');
  }
});

test('sakin ulke: dolar kalemi ve iliski satirlari uc yil boyunca hicbir dereceyi, buyumeyi ya da enflasyonu oynatmaz; kimse borcunu odeyemez hale dusmez', () => {
  for (const kind of ['fragile', 'middle', 'rich']) {
    const a = scene();
    a.act('gov:setup', { list: [{ id: 'TUR', kind }, { id: 'GRC', kind: 'rich' }] });
    const b = scene();
    b.act('gov:update', { id: 'TUR', patch: M.setupPatch({ kind, currency: 'TRY', perUsd: seedRate('TRY') }) });
    for (let m = 1; m <= 36; m++) {
      a.skip(1);
      b.skip(1);
      const [va, vb] = [a.view(), b.view()];
      assert.deepEqual([va.card.welfare, va.card.health], [vb.card.welfare, vb.card.health], `${kind} ${m}. ay dereceler`);
      assert.ok(Math.abs(va.card.econ.gdpGrowth - vb.card.econ.gdpGrowth) < 0.01 && Math.abs(va.card.econ.inflation - vb.card.econ.inflation) < 0.01, `${kind} ${m}. ay`);
      assert.equal(va.calc.defaultMonths, undefined, `${kind} ${m}. ay`);
    }
  }
});

test('iliski: notr satir yazilmaz ve soksuz; eski satir degismez, karsi kartin puani alinir (2.6, SPEC-v46 O1)', () => {
  const c = scene();
  c.act('gov:setup', { list: [{ id: 'SYR' }, { id: 'EGY' }, { id: 'IRQ' }] });
  c.act('gov:update', { id: 'SYR', patch: { relations: [{ name: 'Türkiye', score: 2 }, { name: '', code: 'EGY', score: 8 }, { name: '', code: 'IRQ', score: 5 }] } });
  c.act('gov:update', { id: 'EGY', patch: { secret: ['relations'], relations: [{ name: '', code: 'TUR', score: 1 }, { name: '', code: 'SYR', score: 8 }] } });
  const was = ['SYR', 'EGY', 'IRQ'].map((id) => JSON.stringify([c.view(id).card.econ, c.view(id).card.welfare, c.view(id).money]));
  const rows = copy(c.s.govs.SYR.relations);
  c.act('gov:setup', { list: [{ id: 'TUR' }, { id: 'GRC', kind: 'rich' }] });
  const rel = (id, code) => (c.s.govs[id].relations || []).filter((x) => x.code === code);
  assert.deepEqual(c.s.govs.SYR.relations, rows, 'eski satirlar ve adla yazilmis Türkiye satiri ayni; satir dogmaz');
  assert.equal(rel('TUR', 'SYR')[0].score, 2, 'karsi kartin puani');
  assert.deepEqual(c.s.govs.TUR.relations, [{ name: '', score: 2, code: 'SYR' }], 'gizli bolumun puani acik karta yazilmaz');
  assert.equal(rel('EGY', 'TUR')[0].score, 1);
  for (const id of ['GRC', 'IRQ']) assert.equal(c.s.govs[id].relations, undefined, id);
  assert.deepEqual(['SYR', 'EGY', 'IRQ'].map((id) => JSON.stringify([c.view(id).card.econ, c.view(id).card.welfare, c.view(id).money])), was, 'sok degil: hicbir sayi oynamaz');
});

test('iliskinin puani: yazilmayan satir notrdur; etkisi butun ulkelere bolunur ve geri donunce silinir (SPEC-v46 O1)', () => {
  const c = scene();
  c.act('gov:setup', { list: ['TUR', 'SYR', 'EGY', 'IRQ', 'GRC'].map((id) => ({ id })) });
  const exp = () => c.view('TUR').card.econ.exports;
  const was = exp();
  const write = (relations) => c.act('gov:update', { id: 'TUR', patch: { relations } });
  const near = (a, b) => assert.ok(Math.abs(a / b - 1) < 1e-6, `${a / b}`);
  write([{ name: '', code: 'SYR', score: 9 }]);
  near(exp(), was * 1.03); // dort ulkenin birinde +4: ortalama +1 puan
  write([{ name: '', code: 'SYR', score: 1 }]);
  near(exp(), was * 0.97);
  write([{ name: '', code: 'SYR', score: 1 }, { name: '', code: 'EGY', score: 9 }]);
  near(exp(), was);
  write([{ name: '', code: 'EGY', score: 9 }]);
  near(exp(), was * 1.03); // silinen satir notre doner
  write(null);
  near(exp(), was);
});

test('tek geri al ve yinele: kartlar, iliski satirlari, kur, delegasyon ve taraf bagi birlikte', () => {
  const c = scene();
  const d = desks(c)();
  const p = person(c, 'Temsilci');
  const f = army(d.act, 'Mavi Koalisyon', [p]);
  const lone = army(d.act, 'Kuzey');
  d.act('gov:setup', { list: [{ id: 'SYR' }] });
  const before = state(c);
  d.act('gov:setup', { list: [{ id: 'TUR', party: f }, { id: 'GRC', party: lone }, { id: 'EGY' }] });
  const after = state(c);
  assert.deepEqual(del(c), [p.id]);
  assert.equal(c.s.factions.find((x) => x.id === lone).country, 'GRC', 'girisi olmayan tarafa ulkesi yazilir');
  assert.equal(c.s.factions.find((x) => x.id === f).country, undefined, 'delegasyondan zaten bulunuyor');
  assert.equal(countryOfParty(c.s, f), 'TUR');
  d.hist('undo');
  assert.equal(state(c), before);
  d.hist('redo');
  assert.equal(state(c), after);
});

test('geri al: bu arada tarih ilerlese ve taraf eklense de oteki ulkelerin satirlari doner', () => {
  const c = scene();
  const b = makeProfile({ username: 'masa2', displayName: 'Masa 2', role: 'admin', passHash: c.admin.passHash });
  c.s.profiles.push(b);
  const desk = desks(c);
  const one = desk();
  const two = desk(b);
  one.act('gov:setup', { list: [{ id: 'SYR' }] });
  const f = army(one.act, 'Türkiye', [person(c)]);
  one.act('gov:setup', { list: [{ id: 'TUR', party: f }] });
  // geri alinmayan islem karta dokunur: kurulumun ve alan yaziminin geri alinmasini engellemez
  two.act('party:create', { name: 'x', account: { username: 'yeni1', password: PASS }, faction: { id: f } });
  assert.equal(del(c).length, 2);
  one.act('gov:update', { id: 'TUR', set: { 'econ.inflation': 30 } });
  two.act('party:create', { name: 'y', account: { username: 'yeni2', password: PASS }, faction: { id: f } });
  one.hist('undo');
  assert.equal(c.s.govs.TUR.econ.inflation, 8);
  assert.equal(del(c).length, 3, 'arada eklenen giris delegasyonda kalir');
  one.hist('undo');
  assert.equal(c.s.govs.TUR, undefined);
  assert.equal('relations' in c.s.govs.SYR, false);
  one.hist('redo');
  assert.equal(del(c).length, 3);
});

test('iki masa ayri ayri ulke kurar: her biri yalniz kendi satirlarini geri alir ve yineler', () => {
  const c = scene();
  const b = makeProfile({ username: 'masa2', displayName: 'Masa 2', role: 'admin', passHash: c.admin.passHash });
  c.s.profiles.push(b);
  const desk = desks(c);
  const [one, two] = [desk(), desk(b)];
  one.act('gov:setup', { list: [{ id: 'SYR' }] });
  one.act('gov:setup', { list: [{ id: 'TUR' }] });
  two.act('gov:setup', { list: [{ id: 'EGY' }] });
  const codes = (id) => (c.s.govs[id].relations || []).map((x) => x.code).sort();
  two.act('gov:update', { id: 'SYR', set: { notes: 'arada' } });
  one.hist('undo');
  assert.equal(c.s.govs.TUR, undefined, 'oteki masanin ekledigi satir kartin dogusunu tutmaz');
  assert.deepEqual(codes('SYR'), [], 'notr satir yazilmaz (SPEC-v46 O1)');
  assert.equal(c.s.govs.SYR.notes, 'arada');
  one.hist('redo');
  assert.deepEqual([codes('SYR'), codes('TUR')], [[], []]);
  // masanin yazdigi bir deger ise dogusu geri aldirmaz: kart oldugu gibi kalir ve soylenir
  two.act('gov:update', { id: 'TUR', set: { notes: 'el yazisi' } });
  assert.throws(() => one.hist('undo'));
  assert.equal(c.s.govs.TUR.notes, 'el yazisi');
});

test('tavanlar ve gecersiz istek: ya hepsi ya hicbiri, oturum bayt bayt ayni', () => {
  const c = scene();
  c.act('gov:setup', { list: [{ id: 'SYR' }] });
  const bad = (list, re) => { const was = JSON.stringify(c.s); assert.throws(() => c.act('gov:setup', { list }), re); assert.equal(JSON.stringify(c.s), was); };
  bad(undefined, /geçersiz/);
  bad([], /geçersiz/);
  bad(Array.from({ length: 251 }, () => ({ id: 'TUR' })), /en çok 250/);
  bad([{ id: 'TUR' }, { id: 'TUR' }], /iki kez/);
  bad([{ id: 'TUR' }, { id: 'XXX' }], /Ülke bulunamadı/);
  bad([{ id: 'TUR' }, { id: 'GRC', kind: 'huge' }], /tipi geçersiz/);
  bad([{ id: 'TUR' }, { id: 'GRC', size: 'xl' }], /büyüklüğü geçersiz/);
  bad([{ id: 'TUR' }, { id: 'GRC', party: 'yok' }], /Taraf bulunamadı/);
  bad([{ id: 'TUR' }, { id: 'GRC', tune: { inflation: 1e6 } }], /Enflasyon/);
  bad([{ id: 'TUR', party: c.admin.id }], /Taraf bulunamadı/);
  bad([{ id: 'SYR' }], /zaten var/);
  const r = c.act('gov:setup', { list: [{ id: 'SYR', kind: 'rich' }, { id: 'TUR' }] });
  assert.deepEqual([r.data.created, r.data.skipped], [['TUR'], ['SYR']]);
  assert.equal(c.s.govs.SYR.econ.gdpGrowth, 4, 'karti olan ulke degismedi');
  // toplam boyut
  const full = { ...c.s.govs.SYR, notes: 'x'.repeat(2000), ledger: Array.from({ length: 290 }, (_, i) => ({ date: D, amount: i + 1, note: 'y'.repeat(60) })) };
  const n = Math.floor((GOVS_TOTAL_BYTES - govsBytes(c.s.govs)) / govBytes(full));
  for (let i = 0; i < n; i++) { const id = `i_${String(i).padStart(8, '0')}`; c.s.govs[id] = { ...full, id }; }
  assert.ok(n < GOVS_MAX);
  bad([{ id: 'GRC' }, { id: 'EGY' }, { id: 'IRQ' }, { id: 'FRA' }, { id: 'ITA' }, { id: 'ESP' }, { id: 'PRT' }, { id: 'DEU' }, { id: 'POL' }, { id: 'AUT' }], /toplam en fazla/);
});

test('kim oynuyor: degistirme, kimse, elle eklenen giris kalir, ordusuz giris; tek geri al (2.3)', () => {
  const c = scene();
  const d = desks(c)();
  const [a, b, x, solo] = [person(c), person(c), person(c), person(c, 'Suriye')];
  const tr = army(d.act, 'Türkiye', [a, b]);
  const gr = army(d.act, 'Yunan Ordusu', [x]);
  const g = d.act('group:create', { group: { name: 'Kabine' } }).data.group.id;
  assert.equal(partyNamed(partiesOf(c.s), ['Türkiye', 'Turkey']).id, tr);
  assert.equal(partyNamed(partiesOf(c.s), ['Suriye']).id, solo.id, 'ordusu olmayan giris de taraftir');
  d.act('gov:setup', { list: [{ id: 'TUR', party: tr }, { id: 'SYR', party: solo.id }] });
  assert.deepEqual(del(c, 'SYR'), [solo.id]);
  assert.deepEqual(playersOf(c.s, 'TUR').map((y) => y.id), [tr]);
  const extra = person(c);
  d.act('gov:update', { id: 'TUR', patch: { delegation: { profiles: [a.id, b.id, extra.id], groups: [g] } } });
  const before = state(c);
  const stamp = c.s.govs.TUR.updatedAt;
  d.act('gov:player', { id: 'TUR', party: gr });
  assert.deepEqual(c.s.govs.TUR.delegation, { profiles: [extra.id, x.id], groups: [g] });
  assert.equal(c.s.govs.TUR.updatedAt, stamp, 'yalniz masanin alani: delegenin kopyasi yeni sayilmaz');
  assert.equal(d.act('gov:player', { id: 'TUR', party: gr }).readOnly, true);
  d.hist('undo');
  assert.equal(state(c), before);
  d.act('gov:player', { id: 'TUR', party: null });
  assert.equal('delegation' in c.s.govs.TUR, false, 'kimse: yalniz Kriz Masasi');
  assert.throws(() => d.act('gov:player', { id: 'FRA', party: tr }), /bulunamadı/);
  for (const [kind, p] of [['gov:setup', { list: [{ id: 'FRA' }] }], ['gov:player', { id: 'TUR', party: tr }]]) assert.throws(() => applyOp(c.s, a, { kind, ...p }, {}), /yalnız Kriz Masası/);
});

test('bir taraf iki ulkeyi oynarsa ordusunun ulkesi ilki kalir', () => {
  const c = scene();
  const f = army(c.act, 'Birlik', [person(c)]);
  c.act('gov:setup', { list: [{ id: 'TUR', party: f }, { id: 'GRC', party: f }] });
  assert.deepEqual([del(c).length, del(c, 'GRC').length], [1, 1]);
  assert.equal(countryOfParty(c.s, f), 'TUR');
  // girisi olmayan taraf yeni secildigi ulkeye gecer
  const lone = army(c.act, 'Kuzey');
  c.act('gov:setup', { list: [{ id: 'SYR', party: lone }, { id: 'IRQ' }] });
  c.act('gov:player', { id: 'IRQ', party: lone });
  assert.deepEqual([playersOf(c.s, 'SYR').length, playersOf(c.s, 'IRQ').map((x) => x.id)], [0, [lone]]);
});

test('ordu kurulumda gideriyle gelir (SPEC-v46 1): ada gore baglanan tarafin ordusu iki kurulum yolunda da ayni gideri yazar', () => {
  for (const make of [(c) => c.act('gov:setup', { list: [{ id: 'TUR' }] }), (c) => c.act('gov:update', { id: 'TUR', patch: M.setupPatch({ currency: 'TRY', perUsd: 49 }) })]) {
    const c = scene();
    const f = army(c.act, 'Türkiye');
    const typeId = c.act('unitType:create', { unitType: { name: 'Piyade', category: 'infantry' } }).data.unitType.id;
    const layerId = c.act('layer:create', { layer: { name: 'H' } }).data.layer.id;
    c.act('item:create', { item: { type: 'marker', layerId, title: 'Kolordu', geometry: { type: 'Point', coordinates: [35, 39] }, factionId: f, forces: [{ typeId, count: 90000 }] } });
    make(c);
    assert.deepEqual([c.s.govs.TUR.model.anc.army, c.s.govs.TUR.model.anc.up], [0, 1]);
    const { card: { econ }, money } = c.view();
    const head = headUsd(c.s.govs.TUR, c.s.settings.fx);
    const heads = (90000 * unitCost(c.s.unitTypes.find((u) => u.id === typeId), head).year) / head;
    assert.ok(Math.abs(money.parts.army / ((heads * econ.gdp) / econ.population / 12) - 1) < 1e-3);
  }
});

// ---------------------------------------------------------------- 2.4: sonradan eklenen ve tasinan giris

test('yeni ve tasinan giris delegasyonu izler: her yol (taraf ekleme, baglama, giris duzenleme, kabine, rol)', () => {
  const c = scene();
  const d = desks(c)();
  const [a, b] = [person(c), person(c)];
  const tr = army(d.act, 'Türkiye', [a]);
  const sy = army(d.act, 'Suriye', [b]);
  d.act('gov:setup', { list: [{ id: 'TUR', party: tr }, { id: 'SYR', party: sy }] });
  // 1 giris ekle (party:create)
  const p1 = d.act('party:create', { name: 'Yeni', account: { username: 'yeni', password: PASS }, faction: { id: tr } }).data.profile.id;
  assert.deepEqual(del(c), [a.id, p1]);
  // 2 var olan giris baglanir (party:link), geri al tek adim
  const free = person(c);
  const s0 = state(c);
  d.act('party:link', { links: [{ factionId: tr, profileIds: [free.id] }] });
  assert.deepEqual(del(c), [a.id, p1, free.id]);
  d.hist('undo');
  assert.equal(state(c), s0);
  d.hist('redo');
  // 3 tasima: tek islem degil iki islem olsa da (cikar, ekle) ve tek islemde (parties butun liste)
  d.act('faction:update', { id: tr, patch: { links: { remove: { profiles: [p1] } } } });
  assert.deepEqual(del(c), [a.id, free.id]);
  d.act('faction:update', { id: sy, patch: { links: { add: { profiles: [p1] } } } });
  assert.deepEqual(del(c, 'SYR'), [b.id, p1]);
  d.hist('undo');
  assert.deepEqual(del(c, 'SYR'), [b.id]);
  // 4 kabineyle gelen giris
  const g = d.act('group:create', { group: { name: 'Kabine' } }).data.group.id;
  d.act('faction:update', { id: tr, patch: { links: { add: { groups: [g] } } } });
  const late = person(c);
  d.act('profile:update', { id: late.id, patch: { groupIds: [g] } });
  assert.deepEqual(del(c), [a.id, free.id, late.id]);
  d.act('profile:update', { id: late.id, patch: { groupIds: [] } });
  assert.deepEqual(del(c), [a.id, free.id]);
  // 5 Kriz Masasi olan giris cikar
  d.act('profile:update', { id: free.id, patch: { role: 'admin', password: 'uzun-bir-sifre-1' } });
  assert.deepEqual(del(c), [a.id]);
  // 6 silinen taraf: girisleri delegasyonda kalir
  d.act('faction:delete', { id: tr });
  assert.deepEqual(del(c), [a.id]);
  // 7 tek girisini baska tarafa tasimak eski ulkeden cikarir
  d.act('faction:update', { id: sy, patch: { parties: { profiles: [], groups: [] } } });
  assert.equal('delegation' in c.s.govs.SYR, false);
});

test('taraf elle bagli ve delegasyon bossa yeni giris girer; elle kurulmus delegasyona ve kabineye dokunulmaz', () => {
  const c = scene();
  const { act } = c;
  act('gov:setup', { list: [{ id: 'TUR' }, { id: 'SYR' }, { id: 'GRC' }] });
  const tr = army(act, 'Mavi');
  act('faction:update', { id: tr, patch: { country: 'TUR' } });
  const add = (f, n) => act('party:create', { name: n, account: { username: n, password: PASS }, faction: { id: f } }).data.profile.id;
  const one = add(tr, 'bir');
  const two = add(tr, 'iki');
  assert.deepEqual(del(c), [one, two]);
  // delegasyonda tarafin yalniz lideri var (elle): bagli olmayan tarafta yeni giris girmez
  const [lead, aide] = [person(c), person(c)];
  const sy = army(act, 'Yesil', [lead, aide]);
  act('gov:update', { id: 'SYR', patch: { delegation: { profiles: [lead.id], groups: [] } } });
  add(sy, 'uc');
  assert.deepEqual(del(c, 'SYR'), [lead.id]);
  // kabineyle verilen delegasyon: kabine kalir, yeni giris ayrica eklenir
  const g = act('group:create', { group: { name: 'Bakanlar' } }).data.group.id;
  const min = person(c, 'Bakan', { groupIds: [g] });
  const gr = army(act, 'Beyaz', [min]);
  act('gov:update', { id: 'GRC', patch: { delegation: { profiles: [], groups: [g] } } });
  const four = add(gr, 'dort');
  assert.deepEqual(c.s.govs.GRC.delegation, { profiles: [four], groups: [g] });
  act('faction:update', { id: gr, patch: { links: { remove: { profiles: [min.id] } } } });
  assert.deepEqual(c.s.govs.GRC.delegation.groups, [g]);
  // "Ülkesi yok" denen tarafa ulke gelmez
  act('faction:update', { id: tr, patch: { country: '-' } });
  add(tr, 'bes');
  assert.deepEqual(del(c), [one, two]);
});

test('100+ girisli taraf: hepsi delegasyona girer, sonraki de', () => {
  const c = scene();
  const people = Array.from({ length: 150 }, () => person(c));
  const f = army(c.act, 'Türkiye', people);
  c.act('gov:setup', { list: [{ id: 'TUR', party: f }] });
  assert.equal(del(c).length, 150);
  c.act('party:create', { name: 'Son', account: { username: 'son', password: PASS }, faction: { id: f } });
  assert.equal(del(c).length, 151);
});

// ---------------------------------------------------------------- gizlilik

test('gizlilik: gizli devletin adi, kimligi ve varligi delegeye hicbir karttan gitmez; gorunur olunca satir gelir', () => {
  const c = scene();
  const p = person(c);
  const f = army(c.act, 'Türkiye', [p]);
  const layer = c.act('layer:create', { layer: { name: 'H', visibility: { mode: 'public' } } }).data.layer.id;
  const st = c.act('item:create', { item: { type: 'polygon', kind: 'state', layerId: layer, title: 'Gizli Orfe', visibility: { mode: 'admin' }, geometry: { type: 'Polygon', coordinates: [[[10, 10], [12, 10], [12, 12], [10, 10]]] } } }).data.item.id;
  c.act('gov:setup', { list: [{ id: 'TUR', party: f }, { id: 'SYR' }, { id: st }] });
  const v = viewAs(c, p);
  const text = JSON.stringify(v);
  assert.ok(!text.includes(st) && !text.includes('Orfe'));
  assert.equal(Object.keys(v.govs).length, 2);
  assert.ok(!text.includes('"delegation"') && !(v.factions || []).length);
  c.act('item:update', { id: st, patch: { visibility: { mode: 'public' } } });
  assert.ok(viewAs(c, p).govs[st], 'gorunur olunca karti gelir (iliskisi notr)');
  // puani masanin degistirdigi satir v41'deki gibi "Gizli devlet" olarak gider
  c.act('item:update', { id: st, patch: { visibility: { mode: 'admin' } } });
  c.act('gov:update', { id: 'TUR', patch: { relations: [{ name: '', code: st, score: 2 }] } });
  const w = viewAs(c, p);
  assert.equal(w.govs.TUR.relations.length, 1);
  assert.ok(!JSON.stringify(w).includes(st));
});

// ---------------------------------------------------------------- sure

test('20 ve 200 ulkelik kurulum: sure, boyut ve tek geri al', () => {
  for (const [n, ms] of [[20, 400], [200, 4000]]) {
    const c = scene();
    const d = desks(c)();
    d.act('gov:setup', { list: [{ id: 'TUR' }] });
    const before = state(c);
    const t0 = performance.now();
    const r = applyOp(structuredClone(c.s), c.admin, { kind: 'gov:setup', list: CODES.filter((x) => x !== 'TUR').slice(0, n).map((id, i) => ({ id, kind: ['rich', 'middle', 'fragile'][i % 3] })) }, {});
    const took = performance.now() - t0;
    assert.equal(r.data.created.length, n);
    assert.ok(took < ms, `${n} ulke ${Math.round(took)} ms`);
    d.act('gov:setup', { list: CODES.filter((x) => x !== 'TUR').slice(0, n).map((id) => ({ id })) });
    assert.equal(c.s.govs.TUR.relations, undefined, 'notr satir yazilmaz');
    for (const id of Object.keys(c.s.govs)) assert.ok(govBytes(c.s.govs[id]) < GOV_BYTES_MAX / 2);
    console.log(`# ${n} ulke: ${Math.round(took)} ms, kartlar ${Math.round(govsBytes(c.s.govs) / 1024)} KB`);
    d.hist('undo');
    assert.equal(state(c), before, `${n} ulke tek geri al`);
  }
});
