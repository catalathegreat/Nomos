// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v41 bolum 5, sunucu islemleri: yaptirim ve anlasma
// (gov:tie), secim ve hukumetin dusmesi (gov:politics), alacakli ulke (gov:loan), iki yonlu dis iliski puani, tek geri al. Gercek applyOp.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scene, country, D } from '../yardimcilar/v41-ortak.js';
import { conv } from '../../shared/fx.js';
import { shockNow, CRISIS_ELECTION, CRISIS_GOV_FELL } from '../../shared/shocks.js';
import { applyOp, makeProfile } from '../../server/ops.js';
import { createHistory, captureHistory } from '../../server/undo.js';
import { worldInputs } from '../../shared/world-inputs.js';
import { HIDDEN_OWNER, filterStateFor } from '../../shared/visibility.js';
import { buildFullState, captureState } from '../../server/realtime.js';

// Iki ulke: TUR (TRY, 1 $ = 40) ve ZAF (USD)
function pair() {
  const c = country('middle');
  country('rich', { id: 'ZAF', cur: 'USD', perUsd: 1, c });
  return c;
}
const total = (c) => conv(c.s.govs.TUR.econ.budget, 'TRY', 'USD', c.s.settings.fx) + c.s.govs.ZAF.econ.budget;
const near = (a, b, e = 0.02) => assert.ok(Math.abs(a - b) <= e, `${a} ~ ${b}`);
const snap = (c) => JSON.stringify([c.s.govs, c.s.settings]);
// Geri al kaydi tutan islemler (realtime.js'in akisi). by: islemi yapan masa; sirasi kendi sekmesindedir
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
    hist: (dir) => run(by, `history:${dir}`, {}, { history: history.forTab(c.s, by, `sekme_${by.username}_000001`) }),
  });
}

test('yaptirim ve anlasma: ekle, kaldir, celisen bag kalkar, karsilikli, gecersizler', () => {
  const c = pair();
  const r = c.act('gov:tie', { a: 'TUR', b: 'ZAF', type: 'sanction' });
  assert.deepEqual(c.s.settings.ties, [{ a: 'TUR', b: 'ZAF', kind: 'sanction', at: D }]);
  assert.equal(r.changed.session, true);
  assert.ok(worldInputs(c.s).of('ZAF').ties.cut > 0);
  assert.equal(c.act('gov:tie', { a: 'TUR', b: 'ZAF', type: 'sanction' }).readOnly, true, 'ikinci kez: is yok');
  c.act('gov:tie', { a: 'ZAF', b: 'TUR', type: 'trade' });
  assert.deepEqual(c.s.settings.ties.map((t) => [t.kind, t.a, t.b]), [['trade', 'TUR', 'ZAF']], 'anlasma yaptirimi kaldirir');
  c.act('gov:tie', { a: 'TUR', b: 'ZAF', type: 'sanction', both: true });
  assert.deepEqual(c.s.settings.ties.map((t) => [t.kind, t.a, t.b]), [['sanction', 'TUR', 'ZAF'], ['sanction', 'ZAF', 'TUR']]);
  c.act('gov:tie', { a: 'TUR', b: 'ZAF', type: 'sanction', both: true, on: false });
  assert.equal('ties' in c.s.settings, false, 'bosalinca alan kalkar');
  assert.throws(() => c.act('gov:tie', { a: 'TUR', b: 'TUR', type: 'sanction' }), /kendisiyle/);
  assert.throws(() => c.act('gov:tie', { a: 'TUR', b: 'XYZ', type: 'trade' }), /bulunamadı/);
  assert.throws(() => c.act('gov:tie', { a: 'TUR', b: 'ZAF', type: 'war' }), /Geçersiz bağ/);
  const del = makeProfile({ username: 'delege', displayName: 'Delege', role: 'delegate', passHash: c.admin.passHash });
  c.s.profiles.push(del);
  for (const [kind, p] of [['gov:tie', { a: 'TUR', b: 'ZAF', type: 'trade' }], ['gov:politics', { id: 'TUR', event: 'fell' }]]) {
    assert.throws(() => applyOp(c.s, del, { kind, ...p }, {}), /yalnız Kriz Masası/);
  }
});

test('yaptirimin etkisi: hedefin ihracati duser, uygulayan da kucuk pay kaybeder; kaldirinca geri gelir', () => {
  const c = pair();
  const was = [c.view('TUR').card.econ.exports, c.view('ZAF').card.econ.exports];
  c.act('gov:tie', { a: 'ZAF', b: 'TUR', type: 'sanction' });
  const now = [c.view('TUR').card.econ.exports, c.view('ZAF').card.econ.exports];
  assert.ok(now[0] < was[0] * 0.98 && now[1] < was[1] && now[1] > was[1] * 0.94);
  c.act('gov:tie', { a: 'ZAF', b: 'TUR', type: 'sanction', on: false });
  assert.deepEqual([c.view('TUR').card.econ.exports, c.view('ZAF').card.econ.exports], was);
});

test('geri al: yaptirim tek adim; bu arada oteki masa baska bag eklese ve tarih ilerlese de yalniz kendi bagi kalkar', () => {
  const c = pair();
  const b = makeProfile({ username: 'masa2', displayName: 'Masa 2', role: 'admin', passHash: c.admin.passHash });
  c.s.profiles.push(b);
  const desk = desks(c);
  const one = desk();
  const two = desk(b);
  const before = snap(c);
  one.act('gov:tie', { a: 'TUR', b: 'ZAF', type: 'sanction' });
  one.hist('undo');
  assert.equal(snap(c), before);
  one.hist('redo');
  two.act('gov:tie', { a: 'TUR', b: 'BWA', type: 'trade' });
  two.act('session:update', { patch: { settings: { gameDate: '2026-04-01' } } });
  assert.ok(c.s.settings.ties.some((t) => t.w !== undefined), 'buyukluk payi yenilendi');
  const r = one.hist('undo');
  assert.deepEqual(c.s.settings.ties.map((t) => [t.kind, t.a, t.b]), [['trade', 'BWA', 'TUR']]);
  assert.equal((r.data.history.skipped || []).length, 0);
});

test('alacakli ulke: take iki kasada birden (kurla), toplam ayni; repay geri getirir; defter satirlari; tek geri al', () => {
  const c = pair();
  const { act, hist } = desks(c)();
  const t0 = total(c);
  const before = snap(c);
  const r = act('gov:loan', { id: 'TUR', action: 'take', loan: { cur: 'EUR', amount: 1e9, rate: 5, lender: 'ZAF', from: 'IMF' } });
  const k = r.data.k;
  near(total(c), t0);
  const loan = c.s.govs.TUR.loans.find((l) => l.k === k);
  assert.equal(loan.lender, 'ZAF');
  assert.equal('from' in loan, false, 'alacakli ulkeyken metin yok');
  const row = c.s.govs.ZAF.ledger.at(-1);
  assert.equal(row.loan.kind, 'lend');
  assert.ok(row.amount < 0 && row.loan.amt === 1e9);
  hist('undo');
  assert.equal(snap(c), before, 'iki kasa birden doner');
  hist('redo');
  act('gov:loan', { id: 'TUR', action: 'repay', k, amount: 4e8 });
  near(total(c), t0);
  assert.equal(c.s.govs.ZAF.ledger.at(-1).loan.kind, 'back');
  act('gov:loan', { id: 'TUR', action: 'repay', k });
  near(total(c), t0, 0.05);
  assert.equal(c.s.govs.TUR.loans, undefined);
});

test('geri al bolunmez: alacaklinin karti bu arada degistiyse borc iki tarafta da kalir', () => {
  const c = pair();
  const { act, hist } = desks(c)();
  act('gov:loan', { id: 'TUR', action: 'take', loan: { cur: 'USD', amount: 1e9, lender: 'ZAF' } });
  c.act('gov:loan', { id: 'TUR', action: 'lender', k: c.s.govs.TUR.loans[0].k, lender: null, from: 'Banka' });
  const now = snap(c);
  hist('undo');
  assert.equal(snap(c), now);
  // v49: alacakli arada baska para aldiysa (kasa hareketi) borc yine donebilir; iki taraf da yalniz kendi payini duser
  const y = pair();
  const two = desks(y)();
  const cash = () => ['TUR', 'ZAF'].map((id) => y.s.govs[id].econ.budget);
  const was = cash();
  two.act('gov:loan', { id: 'TUR', action: 'take', loan: { cur: 'USD', amount: 1e9, lender: 'ZAF' } });
  y.act('gov:ledger', { id: 'ZAF', amount: 5 });
  two.hist('undo');
  assert.deepEqual([cash(), y.s.govs.TUR.loans], [[was[0], was[1] + 5], undefined]);
});

test('alacaklinin karti yoksa bugunku gibi; kendine borc ve parasi secilmemis alacakli reddedilir, oturum degismez', () => {
  const c = country('middle');
  const b0 = c.s.govs.TUR.econ.budget;
  c.act('gov:loan', { id: 'TUR', action: 'take', loan: { cur: 'USD', amount: 100, lender: 'DEU' } });
  assert.equal(c.s.govs.TUR.econ.budget, b0 + 4000);
  assert.equal(c.s.govs.TUR.loans[0].lender, 'DEU');
  assert.equal(c.s.govs.DEU, undefined);
  c.act('gov:update', { id: 'ZAF', patch: { econ: { budget: 10 } } });
  const was = snap(c);
  assert.throws(() => c.act('gov:loan', { id: 'TUR', action: 'take', loan: { cur: 'USD', amount: 100, lender: 'TUR' } }), /kendine/);
  assert.throws(() => c.act('gov:loan', { id: 'TUR', action: 'take', loan: { cur: 'USD', amount: 100, lender: 'ZAF' } }), /alacaklının para birimini/);
  assert.throws(() => c.act('gov:loan', { id: 'TUR', action: 'take', loan: { cur: 'USD', amount: 100, lender: 'QQQ' } }), /bulunamadı/);
  assert.equal(snap(c), was);
});

test('alacakli degistirme: kasalara dokunmaz, faiz o gunden sonra yeni alacakliya; alacakli metni ulkenin adini ezmez', () => {
  const c = pair();
  const k = c.act('gov:loan', { id: 'TUR', action: 'record', loan: { cur: 'USD', amount: 12e9, rate: 10, from: 'IMF' } }).data.k;
  const money = () => [c.s.govs.TUR.econ.budget, c.s.govs.ZAF.econ.budget];
  const was = money();
  c.act('gov:loan', { id: 'TUR', action: 'lender', k, lender: 'ZAF' });
  assert.deepEqual(money(), was);
  assert.deepEqual([c.s.govs.TUR.loans[0].lender, c.s.govs.TUR.loans[0].from], ['ZAF', undefined]);
  c.act('gov:update', { id: 'TUR', set: { [`loans.${k}.from`]: 'IMF', [`loans.${k}.rate`]: 6 } });
  assert.deepEqual([c.s.govs.TUR.loans[0].lender, c.s.govs.TUR.loans[0].from, c.s.govs.TUR.loans[0].rate], ['ZAF', undefined, 6]);
  c.skip(1);
  assert.ok(c.s.govs.ZAF.ledger.at(-1).src.lend > 5.9e7, 'aylik faiz alacakliya');
  c.act('gov:loan', { id: 'TUR', action: 'lender', k, lender: null });
  assert.equal(c.s.govs.TUR.loans[0].lender, undefined);
  assert.equal(c.act('gov:loan', { id: 'TUR', action: 'lender', k, lender: null }).readOnly, true);
});

test('"Savaşın ülkelere etkisi" 0: borc yine iki kasada oynar, faiz yine gecer (ayar muhasebeyi olceklemez)', () => {
  const run = (impact) => {
    const c = pair();
    c.act('session:balance', { patch: { economyImpact: impact } });
    const was = total(c);
    const { k } = c.act('gov:loan', { id: 'TUR', action: 'take', loan: { cur: 'USD', amount: 1e9, rate: 12, lender: 'ZAF' } }).data;
    near(total(c), was);
    assert.equal(c.view('ZAF').money.parts.lend, 1e7);
    c.skip(2);
    c.act('gov:loan', { id: 'TUR', action: 'repay', k });
    return c.s.govs.ZAF.econ.budget;
  };
  assert.equal(run(0), run(1));
  assert.equal(run(2), run(1));
});

test('secim: yeni hukumet, olay ve sarsinti tek islemde; tek geri al; destek bagi', () => {
  const c = country('middle');
  c.act('gov:update', { id: 'TUR', patch: { parties: [{ name: 'Mavi', inGov: true, support: 55 }, { name: 'Yeşil', support: 30, ideology: 'orta' }, { name: 'Eski satır' }] } });
  const { act, hist } = desks(c)();
  const before = snap(c);
  const g0 = c.view().card.econ.gdpGrowth;
  act('gov:politics', { id: 'TUR', event: 'election', rows: [{ i: 0, name: 'Mavi', inGov: false, support: 30 }, { i: 1, name: 'Yeşil', inGov: true, support: 58 }] });
  const g = c.s.govs.TUR;
  assert.deepEqual(g.parties, [{ name: 'Mavi', ideology: '', members: '', support: 30 }, { name: 'Yeşil', ideology: 'orta', members: '', inGov: true, support: 58 }, { name: 'Eski satır', ideology: '', members: '' }]);
  assert.deepEqual(g.events.at(-1), { date: D, text: 'Seçim: hükümette Yeşil', textEn: 'Election: Yeşil in government' });
  assert.equal(shockNow(g, 'crisis', D), CRISIS_ELECTION);
  assert.equal(g.shocks.crisis.src, 'election');
  assert.ok(c.view().card.econ.gdpGrowth < g0);
  assert.equal(c.view().calc.crisisSrc, 'election');
  hist('undo');
  assert.equal(snap(c), before);
  c.act('gov:politics', { id: 'TUR', event: 'fell' });
  assert.equal(shockNow(c.s.govs.TUR, 'crisis', D), CRISIS_GOV_FELL);
  assert.throws(() => c.act('gov:politics', { id: 'TUR', event: 'election', rows: [{ i: 1, name: 'Mavi', inGov: true }] }), /bu arada değişti/);
  assert.throws(() => c.act('gov:politics', { id: 'TUR', event: 'election', rows: [{ i: 0, name: 'Mavi', support: 130 }] }), /0 ile 100/);
});

test('secim: partiler gizli, olaylar aciksa parti adi olaya yazilmaz; bagli ekonomi kapaliyken sarsinti yazilmaz', () => {
  const c = country('middle');
  c.act('gov:update', { id: 'TUR', patch: { secret: ['parties'], parties: [{ name: 'Mavi', inGov: true }] } });
  c.act('gov:politics', { id: 'TUR', event: 'fell' });
  assert.equal(c.s.govs.TUR.events.at(-1).text, 'Hükümet düştü');
  c.act('gov:model', { id: 'TUR', action: 'off' });
  c.s.govs.TUR = (({ shocks: _s, ...x }) => x)(c.s.govs.TUR);
  c.act('gov:politics', { id: 'TUR', event: 'election' });
  assert.equal(c.s.govs.TUR.shocks, undefined);
});

test('dis iliski puani iki yonlu: degisen puan karsi karta, eksik satir dogar, serbest ad eslenir, silinen satir kalir', () => {
  const c = pair();
  c.act('gov:update', { id: 'ZAF', patch: { relations: [{ name: 'Türkiye', score: 2 }, { name: 'Kurgusal Birlik', score: 9 }] } });
  c.act('gov:update', { id: 'TUR', patch: { relations: [{ name: 'Güney Afrika', code: 'ZAF', score: 7 }, { name: 'Almanya', code: 'DEU', score: 6 }] } });
  assert.deepEqual(c.s.govs.ZAF.relations, [{ name: 'Türkiye', score: 7, code: 'TUR' }, { name: 'Kurgusal Birlik', score: 9 }]);
  assert.equal(c.s.govs.DEU, undefined, 'kartsiz ulkeye kart dogmaz');
  c.act('gov:update', { id: 'ZAF', patch: { relations: [{ name: 'Türkiye', score: 3, code: 'TUR' }] } });
  assert.equal(c.s.govs.TUR.relations[0].score, 3);
  c.act('gov:update', { id: 'TUR', patch: { relations: null } });
  assert.equal(c.s.govs.ZAF.relations.length, 1);
  c.act('gov:update', { id: 'ZAF', patch: { relations: [{ name: 'Türkiye', score: 4, code: 'TUR' }] } });
  assert.deepEqual(c.s.govs.TUR.relations, [{ name: '', score: 4, code: 'ZAF' }], 'satir dogar, adi haritadan okunur');
  // gizli bolum sizmaz
  c.act('gov:update', { id: 'TUR', patch: { secret: ['relations'] } });
  c.act('gov:update', { id: 'TUR', patch: { relations: [{ code: 'ZAF', score: 10 }] } });
  assert.equal(c.s.govs.ZAF.relations[0].score, 4);
});

test('gizli devlet: karsi kartta dogan satirda, borcta ve baglarda adi ve kimligi delegeye gitmez', () => {
  const c = country('middle');
  const layer = c.act('layer:create', { layer: { name: 'Gizli', visibility: { mode: 'admin' } } }).data.layer.id;
  const st = c.act('item:create', { item: { type: 'polygon', kind: 'state', layerId: layer, title: 'Zorbistan', titleEn: 'Zorbistan', geometry: { type: 'Polygon', coordinates: [[[30, 10], [31, 10], [31, 11], [30, 10]]] } } }).data.item.id;
  country('rich', { id: st, cur: 'USD', perUsd: 1, c });
  const del = makeProfile({ username: 'tur', displayName: 'Türkiye', role: 'delegate', passHash: c.admin.passHash });
  c.s.profiles.push(del);
  c.act('gov:update', { id: 'TUR', patch: { delegation: { profiles: [del.id], groups: [] } } });
  c.act('gov:update', { id: st, patch: { relations: [{ name: 'Türkiye', code: 'TUR', score: 1 }] } });
  c.act('gov:loan', { id: 'TUR', action: 'take', loan: { cur: 'USD', amount: 1e9, rate: 3, lender: st } });
  c.act('gov:tie', { a: st, b: 'TUR', type: 'sanction' });
  const view = filterStateFor(buildFullState(c.s), del);
  assert.deepEqual(view.govs.TUR.relations, [{ name: '', score: 1, code: HIDDEN_OWNER }]);
  assert.equal(view.govs.TUR.loans[0].lender, HIDDEN_OWNER);
  const text = JSON.stringify(view);
  assert.ok(!text.includes('Zorbistan') && !text.includes(st));
  assert.equal(view.session.settings.ties, undefined);
});

test('eski kayit: yeni alan yoksa hicbir islem yan kart yazmaz (kalemin alacaklisi, partinin orani yok)', () => {
  const c = scene();
  c.act('gov:update', { id: 'TUR', patch: { currency: 'TRY', econ: { budget: 1000 }, parties: [{ name: 'A', inGov: true }] } });
  c.act('gov:update', { id: 'ZAF', patch: { econ: { budget: 5 } } });
  const z = JSON.stringify(c.s.govs.ZAF);
  const k = c.act('gov:loan', { id: 'TUR', action: 'take', loan: { cur: 'USD', amount: 10, from: 'IMF' } }).data.k;
  c.act('gov:loan', { id: 'TUR', action: 'repay', k });
  assert.equal(JSON.stringify(c.s.govs.ZAF), z);
  assert.equal(c.s.govs.TUR.econ.budget, 1000);
});

// ---------------------------------------------------------------- bagimsiz sinama bulgulari

test('alacakliyi kuruma cevirmek tek islem: kurum adi ayni gov:loan ile yazilir, tek geri al ulkeyi getirir', () => {
  const c = pair();
  const { act, hist } = desks(c)();
  const k = act('gov:loan', { id: 'TUR', action: 'record', loan: { cur: 'USD', amount: 1e9, rate: 5, lender: 'ZAF' } }).data.k;
  const before = snap(c);
  act('gov:loan', { id: 'TUR', action: 'lender', k, lender: null, from: 'IMF' });
  assert.deepEqual([c.s.govs.TUR.loans[0].lender, c.s.govs.TUR.loans[0].from], [undefined, 'IMF']);
  hist('undo');
  assert.equal(snap(c), before);
});

test('gizli devlet: eski kayitta satirda yazili adi da kimligiyle birlikte gider; gorene oldugu gibi kalir', () => {
  const c = country('middle');
  const layer = c.act('layer:create', { layer: { name: 'Gizli', visibility: { mode: 'admin' } } }).data.layer.id;
  const st = c.act('item:create', { item: { type: 'polygon', kind: 'state', layerId: layer, title: 'Zorbistan', geometry: { type: 'Polygon', coordinates: [[[30, 10], [31, 10], [31, 11], [30, 10]]] } } }).data.item.id;
  c.act('gov:update', { id: 'TUR', patch: { relations: [{ name: 'Zorbistan', code: st, score: 2 }, { name: 'Kurgusal Birlik', score: 9 }] } });
  const del = makeProfile({ username: 'tur', displayName: 'Türkiye', role: 'delegate', passHash: c.admin.passHash });
  c.s.profiles.push(del);
  const rows = () => filterStateFor(buildFullState(c.s), del).govs.TUR.relations;
  assert.deepEqual(rows(), [{ name: '', code: HIDDEN_OWNER, score: 2 }, { name: 'Kurgusal Birlik', score: 9 }]);
  c.act('layer:update', { id: layer, patch: { visibility: { mode: 'public' } } });
  c.act('item:update', { id: st, patch: { visibility: { mode: 'public' } } });
  assert.deepEqual(rows()[0], { name: 'Zorbistan', code: st, score: 2 });
});
