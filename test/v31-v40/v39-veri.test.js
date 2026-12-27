// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v39 2.4, 2.5, 9: kartin yeni istege bagli alanlari
// (5 bolum alani, loans, model, kasa satirinin src ve loan alanlari), anahtar sirasi, delege kopyasi ve v35-v38 bicimindeki kart ve
// oturum fiksturlerinin bayt bayt ayni yuklenmesi. Butun rakamlar komitenin kurgusal senaryosudur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  GOV_FIELDS, govField, normalizeGov, normalizeGovs, normalizeLoans, normalizeModel, redactGov, GOV_LIMITS, TREND_KEYS,
} from '../../shared/gov.js';
import { normalizeSettings, TYPED_SETTINGS } from '../../server/ops-helpers.js';
import { applyOp, newSessionData, makeProfile, upgradeSession } from '../../server/ops.js';

const ser = (x) => JSON.stringify(x);
const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';

const ORDER = ['id', 'updatedAt', 'visibility', 'delegation', 'secret', 'currency', 'currencyNote', 'econ', 'welfare', 'health', 'people',
  'extra', 'relations', 'regions', 'cabinet', 'parties', 'security', 'events', 'baseIncome', 'baseExpense', 'loans', 'settledThrough',
  'settleCarry', 'ledger', 'model', 'notes', 'prev'];

// v38 ve oncesinin yazdigi bicimde, butun alanlari dolu bir kart (yeni alan yok)
function v38Card() {
  return {
    id: 'ZAF',
    updatedAt: 1765000000000,
    visibility: { mode: 'public', isPublic: true, allowedProfiles: [], allowedGroups: [] },
    secret: ['health', 'ledger'],
    currency: 'Rand',
    currencyNote: '1 ZAR = 0.054 USD',
    econ: { gdp: 4e11, gdpGrowth: '8-12%', inflation: 6.5, interestRate: 8.25, population: 6e7, budget: -12500.5, ownership: '%80 yerli', debt: 2.5e11, laborForce: 2.5e7, unemployed: 8e6 },
    welfare: { landTransport: 'moderate', stability: 'low', workday: '9 saat', ruralUrban: '%30 / %70', literacy: 87 },
    health: { doctors: 9.1, infantMortality: 2.6, lifeExpectancy: '64 yıl', sanitation: 'inadequate' },
    people: { age0to14: 28, age15to64: 66, age65plus: 6 },
    extra: { econ: [{ label: 'Altın rezervi', value: '125 ton' }] },
    relations: [{ name: 'Botsvana', score: 7, code: 'BWA' }],
    regions: [{ name: 'Gauteng', level: 'high' }],
    cabinet: [{ role: 'Maliye', name: 'Bakan A' }],
    parties: [{ name: 'Parti A', ideology: 'Merkez', members: 'A, B', inGov: true }],
    security: [{ name: 'Polis', effectiveness: 'moderate', note: 'Not' }],
    events: [{ date: '2026-02-01', text: 'Grev' }, { text: 'Tarihsiz olay' }],
    baseIncome: 2.5e9,
    baseExpense: 2.7e9,
    settledThrough: '2026-03-01',
    settleCarry: 0.25,
    ledger: [{ date: '2026-02-01', amount: -200000000, days: 31 }, { amount: 5000, note: 'Yardım' }],
    notes: 'Kriz Masası notu',
    prev: { 'econ.inflation': 5.5, 'welfare.stability': 'moderate' },
  };
}

test('5 yeni bolum alani: bolum sonunda, turleri ve iki dilli etiketleri; yalniz doluyken yazilir; metin saklayabilir', () => {
  assert.deepEqual(GOV_FIELDS.econ.slice(-2).map((x) => [x.key, x.type]), [['foreignOwnership', 'percent'], ['popGrowth', 'percent']]);
  assert.deepEqual(GOV_FIELDS.welfare.slice(-2).map((x) => [x.key, x.type]), [['workHours', 'number'], ['urbanShare', 'percent']]);
  assert.deepEqual(GOV_FIELDS.health.slice(-1).map((x) => [x.key, x.type]), [['lifeYears', 'number']]);
  for (const k of ['econ.foreignOwnership', 'econ.popGrowth', 'welfare.workHours', 'welfare.urbanShare', 'health.lifeYears']) {
    const [sec, key] = k.split('.');
    const fd = govField(sec, key);
    assert.ok(fd && fd.label && fd.labelEn && fd.label !== fd.labelEn, k);
    assert.ok(!/\u2014/.test(fd.label + fd.labelEn), 'em dash yok');
    assert.ok(TREND_KEYS.includes(k), `${k} egilim anahtari`);
  }
  // eski metin alanlari silinmez, turu degismez
  assert.equal(govField('econ', 'ownership').type, 'text');
  assert.equal(govField('welfare', 'workday').type, 'text');
  assert.equal(govField('welfare', 'ruralUrban').type, 'text');
  assert.equal(govField('health', 'lifeExpectancy').type, 'text');
  const card = normalizeGov({ id: 'TUR', econ: { gdp: 1, popGrowth: 1.5, foreignOwnership: 20 }, welfare: { workHours: 8, urbanShare: 'yaklaşık 70' }, health: { lifeYears: 72 } });
  assert.deepEqual(card.econ, { gdp: 1, foreignOwnership: 20, popGrowth: 1.5 }, 'katalog sirasi');
  assert.deepEqual(card.welfare, { workHours: 8, urbanShare: 'yaklaşık 70' }, 'sayi alani metin saklayabilir (eski kural)');
  assert.deepEqual(card.health, { lifeYears: 72 });
  assert.equal('popGrowth' in normalizeGov({ id: 'TUR', econ: { gdp: 1, popGrowth: '' } }).econ, false, 'bos deger yazilmaz');
});

test('loans: kural ve sinirlar; bozuk kalem duser; kimlik benzersiz; en cok 40', () => {
  const ok = { k: 'd7q2', cur: 'USD', amount: 100000, rate: 6, due: '2031-03-01', from: 'IMF', note: 'Liman kredisi' };
  assert.deepEqual(normalizeLoans([ok]), [ok]);
  assert.deepEqual(Object.keys(normalizeLoans([{ note: 'n', from: 'f', due: '2031-03-01', rate: 1, amount: 5, cur: 'EUR', k: 'a1b9' }])[0]),
    ['k', 'cur', 'amount', 'rate', 'due', 'from', 'note'], 'anahtar sirasi');
  const bad = [
    null, 'x', [], { k: 'D7Q2', cur: 'USD', amount: 1 }, { k: 'd7q', cur: 'USD', amount: 1 }, { k: 'd7q2', cur: 'usd', amount: 1 },
    { k: 'd7q2', cur: 'USD', amount: 0 }, { k: 'd7q2', cur: 'USD', amount: -5 }, { k: 'd7q2', cur: 'USD', amount: 1e21 }, // K-C: para siniri (SPEC-v43: 1e21)
    { k: 'd7q2', cur: 'USD', amount: '100' }, { k: 'd7q2', amount: 1 }, { cur: 'USD', amount: 1 },
  ];
  for (const b of bad) assert.equal(normalizeLoans([b]), null, ser(b));
  const lean = normalizeLoans([{ k: 'abcd', cur: 'XDR', amount: 5, rate: 101, due: '2031-02-30', from: '  ', note: 'x'.repeat(500) }])[0];
  assert.deepEqual(lean, { k: 'abcd', cur: 'XDR', amount: 5, note: 'x'.repeat(GOV_LIMITS.loanNote) }, 'gecersiz istege bagli alan duser');
  assert.equal(normalizeLoans([{ k: 'abcd', cur: 'USD', amount: 1, from: 'y'.repeat(200) }])[0].from.length, GOV_LIMITS.loanFrom);
  const dup = normalizeLoans([{ k: 'abcd', cur: 'USD', amount: 1 }, { k: 'abcd', cur: 'EUR', amount: 2 }]);
  assert.deepEqual(dup, [{ k: 'abcd', cur: 'USD', amount: 1 }]);
  const many = Array.from({ length: 50 }, (_, i) => ({ k: `k${String(i).padStart(3, '0')}`, cur: 'USD', amount: i + 1 }));
  assert.equal(normalizeLoans(many).length, GOV_LIMITS.loans);
  assert.equal(GOV_LIMITS.loans, 40);
  assert.equal(normalizeLoans([]), null);
  assert.equal(normalizeLoans({}), null);
});

test('model: v 1 disi kapali; sinirlar ve bozuk girdi; anahtar sirasi; price varsayilani 1', () => {
  const full = {
    v: 1, since: '2026-03-01',
    anc: { i: 45, pi: 20, tar: 10, gdp: 1.2e12, stab: 3, cor: 2, wage: 30000,
      lv: { 'health.malnutrition': 2, 'health.sanitation': 3, 'health.cleanWater': 3 }, b: { inf: 1, un: 1, cash: 0, wage: 0, debt: 0 } },
    price: 1.0831,
    off: { 'welfare.stability': -1 },
    pin: ['econ.inflation'],
    last: { date: '2026-04-01', d: { 'econ.gdp': [1.2e12, 1.21e12], 'welfare.stability': ['moderate', 'low'] } },
  };
  assert.deepEqual(normalizeModel(full), full);
  assert.equal(ser(normalizeModel(full)), ser(full), 'anahtar sirasi SPEC 2.4.3');
  for (const v of [undefined, 0, 2, '1', true]) assert.equal(normalizeModel({ ...full, v }), null, `v=${v}`);
  assert.equal(normalizeModel(null), null);
  assert.equal(normalizeModel([]), null);
  assert.deepEqual(normalizeModel({ v: 1 }), { v: 1, price: 1 });
  for (const price of [0, -1, 1e-4, 2e9, NaN, '1.2']) assert.equal(normalizeModel({ v: 1, price }).price, 1, `price=${price}`);
  // SPEC-v40 E-05, E-06: taban gider capasi, ic borcun ortalama faizi, kasa bandi 3
  const v40 = { v: 1, anc: { i: 12, exp: 5e9 }, price: 1, pop: 1.01, debtRate: 12.5, off: { 'welfare.stability': -1 } };
  assert.equal(ser(normalizeModel(v40)), ser(v40));
  for (const debtRate of [-1, 101, '5', NaN]) assert.equal('debtRate' in normalizeModel({ v: 1, debtRate }), false);
  const messy = normalizeModel({
    v: 1, since: '2026-02-30', extra: 1,
    anc: { i: Infinity, pi: '20', stab: 6, cor: -1, wage: 1e22, x: 5, lv: { 'health.malnutrition': 9, 'welfare.stability': 2 }, b: { inf: 5, un: 3, cash: 3, debt: -1, zz: 1 } },
    off: { 'welfare.stability': 5, 'health.malnutrition': 0, 'econ.inflation': 1, 'welfare.education': 1.5, 'welfare.corruption': -2 },
    pin: ['econ.inflation', 'econ.inflation', 'econ.ownership', 'bilinmeyen', 5, ...TREND_KEYS],
    last: { date: 'dun', d: { 'econ.gdp': [1, 'x'], 'welfare.stability': ['moderate', 'low'], 'econ.ownership': ['a', 'b'], zz: [1, 2] } },
  });
  assert.deepEqual(messy.anc, { b: { un: 3, cash: 3 } }, 'gecersiz capa yazilmaz');
  assert.deepEqual(messy.off, { 'welfare.corruption': -2 }, 'yalniz derece alani, -4..+4 tam sayi (SPEC-v46 O14; motor en cok 2 yazar), sifir yazilmaz');
  assert.equal(messy.pin.length, GOV_LIMITS.modelPin);
  assert.equal(messy.pin[0], 'econ.inflation');
  assert.equal(new Set(messy.pin).size, messy.pin.length);
  assert.ok(!messy.pin.includes('econ.ownership'), 'metin alani sabitlenmez');
  assert.deepEqual(messy.last, { d: { 'welfare.stability': ['moderate', 'low'] } });
  assert.equal('since' in messy, false);
  const lastMany = { date: '2026-04-01', d: Object.fromEntries(TREND_KEYS.slice(0, 30).map((k) => [k, govField(...k.split('.')).type === 'level' ? ['low', 'high'] : [1, 2]])) };
  assert.equal(Object.keys(normalizeModel({ v: 1, last: lastMany }).last.d).length, GOV_LIMITS.modelLast);
});

test('kasa satiri: src ve loan yalniz doluyken; eski satirlar aynen kalir', () => {
  const card = normalizeGov({ id: 'TUR', ledger: [
    { date: '2026-04-01', amount: -4100000, days: 31, src: { inc: 5e6, exp: -4e6, fac: 0, tar: 12.4, int: -3.7e6, fxi: -2.5e4, zz: 5 } },
    { date: '2026-04-02', amount: 4e6, loan: { k: 'd7q2', kind: 'take', cur: 'USD', amt: 100000, perUsd: 40, zz: 1 } },
    { amount: 1, loan: { k: 'd7q2', kind: 'steal', cur: 'USD', amt: 1 }, src: { inc: 0 } },
    { amount: 2, loan: { k: 'd7q2', kind: 'due', cur: 'USD', amt: 5, perUsd: -1 } },
    { amount: 5000, note: 'Yardım' },
  ] });
  assert.deepEqual(card.ledger, [
    { date: '2026-04-01', amount: -4100000, days: 31, src: { inc: 5000000, exp: -4000000, tar: 12, int: -3700000, fxi: -25000 } },
    { date: '2026-04-02', amount: 4e6, loan: { k: 'd7q2', kind: 'take', cur: 'USD', amt: 100000, perUsd: 40 } },
    { amount: 1 },
    { amount: 2, loan: { k: 'd7q2', kind: 'due', cur: 'USD', amt: 5 } },
    { amount: 5000, note: 'Yardım' },
  ]);
});

test('anahtar sirasi SPEC 2.5: loans baseExpense ile settledThrough arasinda, model ledger ile notes arasinda, prev sonda', () => {
  const raw = v38Card();
  raw.loans = [{ k: 'd7q2', cur: 'USD', amount: 100000 }];
  raw.model = { v: 1, price: 1 };
  raw.econ = { ...raw.econ, popGrowth: 1.2 };
  // giris sirasi karisik
  const shuffled = Object.fromEntries(Object.entries(raw).reverse());
  const card = normalizeGov(shuffled);
  const keys = Object.keys(card);
  assert.deepEqual(keys, ORDER.filter((k) => keys.includes(k)));
  assert.ok(keys.includes('loans') && keys.includes('model') && keys.at(-1) === 'prev');
  assert.equal(keys.indexOf('loans'), keys.indexOf('baseExpense') + 1);
  assert.equal(keys.indexOf('model'), keys.indexOf('ledger') + 1);
  // yalniz loans ya da model tasiyan kart bos sayilmaz
  assert.deepEqual(normalizeGov({ id: 'TUR', loans: [{ k: 'abcd', cur: 'USD', amount: 1 }] }), { id: 'TUR', loans: [{ k: 'abcd', cur: 'USD', amount: 1 }] });
  assert.deepEqual(normalizeGov({ id: 'TUR', model: { v: 1 } }), { id: 'TUR', model: { v: 1, price: 1 } });
  assert.equal(normalizeGov({ id: 'TUR', loans: [], model: { v: 2 } }), null);
});

test('v35-v38 bicimindeki kartlar bayt bayt ayni normalize edilir; yeni alan dogmaz', () => {
  const fixtures = [
    v38Card(),
    { id: 'BWA', currency: 'Pula' },
    { id: 'TUR', updatedAt: 5, econ: { budget: 0.5 }, settledThrough: '2026-01-01' },
    { id: 'USA', currency: 'USD', econ: { gdp: 2.5e13, inflation: 3 }, welfare: { stability: 'high' }, prev: { 'econ.gdp': 2.4e13 } },
    { id: 'i_devlet0001', notes: 'Devlet' }, // varsayilan (admin) gorunurluk hic yazilmaz
  ];
  for (const c of fixtures) {
    const text = ser(c);
    const once = normalizeGov(JSON.parse(text));
    assert.equal(ser(once), text, `kart ayni: ${c.id}`);
    assert.equal(ser(normalizeGov(JSON.parse(ser(once)))), text, `ikinci kez de ayni: ${c.id}`);
    for (const k of ['loans', 'model']) assert.equal(k in once, false);
  }
  const govs = Object.fromEntries(fixtures.slice(0, 4).map((c) => [c.id, c]));
  assert.equal(ser(normalizeGovs(JSON.parse(ser(govs)))), ser(govs));
});

test('v35-v38 bicimindeki oturum: ac-kaydet bayt bayt ayni; settings.fx yok; bos ya da bozuk fx kalkar', () => {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Ekonomi Krizi', admin });
  applyOp(s, admin, { kind: 'session:update', patch: { settings: { gameDate: '2026-03-01', conditions: { time: 'night' }, admin1: { TUR: 'public' } } } });
  applyOp(s, admin, { kind: 'gov:update', id: 'ZAF', patch: { currency: 'Rand', currencyNote: '1 ZAR = 0.054 USD', econ: { gdp: 4e11, budget: 1e6 }, baseIncome: 2e6 } });
  // v38 kart fikstur (yeni alansiz) dogrudan kayitta
  s.govs.BWA = v38Card();
  s.govs.BWA.id = 'BWA';
  const text = ser(s);
  assert.equal(text.includes('"fx"'), false);
  assert.equal(text.includes('"loans"'), false);
  assert.equal(text.includes('"model"'), false);
  assert.equal(ser(upgradeSession(JSON.parse(text), () => {})), text, 'ac-kaydet bayt bayt ayni');
  for (const bad of [null, {}, [], 'x', 5, { rates: {} }, { rates: { USD: { perUsd: 1 } } }, { rates: { TRY: { perUsd: -1 } } }, { custom: [] }]) {
    const o = JSON.parse(text);
    o.settings.fx = bad;
    assert.equal(ser(upgradeSession(o, () => {})), text, `bos/bozuk fx kalkar: ${ser(bad)}`);
  }
});

test('settings.fx: TYPED_SETTINGS icinde; borderBase sonrasinda yazilir; yalniz doluyken', () => {
  assert.ok(TYPED_SETTINGS.has('fx'));
  const st = normalizeSettings({ fx: { rates: { TRY: { perUsd: 40 } } }, borderBase: 'il', gameDate: '2026-03-01', extraFlag: true });
  const keys = Object.keys(st);
  assert.deepEqual(st.fx, { rates: { TRY: { perUsd: 40 } } });
  assert.equal(keys.indexOf('fx'), keys.indexOf('borderBase') + 1);
  assert.equal(keys.at(-1), 'extraFlag', 'serbest ek ayarlar sonda');
  assert.equal('fx' in normalizeSettings({ fx: { rates: {} } }), false);
  assert.equal('fx' in normalizeSettings({}), false);
  // base'deki tablo yamada fx yoksa kalir
  assert.deepEqual(normalizeSettings({ zoom: 3 }, { fx: { rates: { TRY: { perUsd: 40 } } } }).fx, { rates: { TRY: { perUsd: 40 } } });
});

test('delege kopyasi (SPEC 9): model hic gitmez; loans ekonomi gizliyse delegasyon disina gitmez, degilse gider', () => {
  const card = normalizeGov({ ...v38Card(), secret: ['econ'], loans: [{ k: 'abcd', cur: 'USD', amount: 5 }], model: { v: 1 } });
  const dlg = redactGov(card, { delegation: true });
  assert.equal('model' in dlg, false, 'delegasyona model gitmez');
  assert.deepEqual(dlg.loans, card.loans, 'delegasyon kalemleri gorur');
  const other = redactGov(card, { delegation: false });
  for (const k of ['model', 'loans', 'econ', 'baseIncome', 'baseExpense', 'ledger']) assert.equal(k in other, false, k);
  const pub = redactGov(card, { delegation: true, publicView: true });
  assert.equal('loans' in pub, false, 'sunum kipi oteki izleyici kuralini izler');
  const open = normalizeGov({ ...v38Card(), secret: [], loans: [{ k: 'abcd', cur: 'USD', amount: 5 }], model: { v: 1 } });
  const o2 = redactGov(open, { delegation: false });
  assert.deepEqual(o2.loans, open.loans, 'ekonomi acikken oteki izleyici kalemleri gorur');
  assert.equal('model' in o2, false);
  assert.equal('model' in open, true, 'girdi degismez');
});
