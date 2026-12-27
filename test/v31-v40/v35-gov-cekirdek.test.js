// Nomos: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi. SPEC-v35 asama 1, saf moduller: shared/gov.js (hukumet
// karti normalize, sinirlar, delege kopyasi, hesaplanan degerler) ve shared/economy.js (ekonomik tesis, aylik net, gun
// bolustirme). Rakamlar komitenin kurgusal senaryosudur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  GOV_FIELDS, FIELD_SECTIONS, GOV_SECTIONS, SECRET_SECTIONS, LEVELS, LEVEL_KEYS, levelIndex, GOV_BYTES_MAX, GOVS_MAX, GOVS_TOTAL_BYTES,
  GOV_LIMITS, normalizeGov, normalizeGovs, govBytes, utf8Length, redactGov, computed, isGovKey, formatValue, govField, fitLedger,
  GOV_LOAD_BYTES_MAX,
} from '../../shared/gov.js';
import {
  ECONOMY_KINDS, ECONOMY_KIND_KEYS, normalizeEconomy, facilityNet, facilitiesOf, ownerMonthly, accrue, daysBetween, pending, daysInMonth,
  SETTLE_DAYS_MAX, settleAmount,
} from '../../shared/economy.js';
import { normalizeItem } from '../../shared/schema.js';

const pt = (lng = 25, lat = -22) => ({ type: 'Point', coordinates: [lng, lat] });
const fac = (economy, extra = {}) => ({ id: `i_tesis${Math.random().toString(36).slice(2, 8)}`, type: 'marker', economy, ...extra });

// ---------------------------------------------------------------- katalog

test('katalog: SPEC 1.3 anahtarlari, turler ve iki dilli etiketler; bolumler ve dereceler', () => {
  assert.deepEqual(FIELD_SECTIONS, ['econ', 'welfare', 'health', 'people']);
  const keys = (sec) => GOV_FIELDS[sec].map((x) => x.key);
  assert.deepEqual(keys('econ'), ['gdp', 'gdpGrowth', 'inflation', 'interestRate', 'population', 'minWage', 'avgWage', 'budget', 'exports',
    'imports', 'tariff', 'ownership', 'debtLimit', 'debt', 'debtDue', 'laborForce', 'employmentRate', 'employed', 'subsistence', 'unemployed',
    'dependents', 'foreignOwnership', 'popGrowth']);
  // SPEC-v39 2.4.1: bilincli guncelleme. Yeni alanlar bolum sonuna eklendi (econ 23, welfare 26, health 14, people 3)
  assert.equal(GOV_FIELDS.welfare.length, 26);
  assert.deepEqual(keys('welfare').slice(-2), ['workHours', 'urbanShare']);
  assert.equal(GOV_FIELDS.health.length, 14);
  assert.equal(keys('health').at(-1), 'lifeYears');
  assert.deepEqual(keys('people'), ['age0to14', 'age15to64', 'age65plus']);
  const all = FIELD_SECTIONS.flatMap(keys);
  assert.equal(new Set(all).size, all.length, 'alan anahtarlari tekil');
  for (const sec of FIELD_SECTIONS) {
    for (const fd of GOV_FIELDS[sec]) {
      assert.ok(['money', 'percent', 'count', 'number', 'level', 'text'].includes(fd.type), fd.key);
      assert.ok(fd.label && fd.labelEn, `${fd.key} iki dilli`);
    }
  }
  assert.equal(govField('welfare', 'stability').type, 'level');
  assert.equal(govField('econ', 'budget').type, 'money');
  assert.equal(govField('econ', 'stability'), null);
  assert.deepEqual(LEVEL_KEYS, ['none', 'inadequate', 'low', 'moderate', 'high', 'veryHigh']);
  assert.ok(LEVELS.every((l) => l.label && l.labelEn));
  assert.equal(levelIndex('none'), 0);
  assert.equal(levelIndex('veryHigh'), 5);
  assert.equal(levelIndex('HIGH'), -1);
  assert.deepEqual(SECRET_SECTIONS, ['econ', 'welfare', 'health', 'people', 'relations', 'regions', 'cabinet', 'parties', 'security', 'events', 'ledger']);
  assert.equal(GOV_SECTIONS.find((x) => x.key === 'parties').labelEn, 'Political parties', 'Parties taraflardir');
  assert.equal(GOV_BYTES_MAX, 32 * 1024);
  assert.equal(GOVS_MAX, 600);
  assert.equal(GOVS_TOTAL_BYTES, 6 * 1024 * 1024);
  // SPEC-v36 2.4: bes yeni tur sona eklendi (eski 14 anahtar ve sira korunur)
  // SPEC-v41 4.7: abluka onlarin ardina eklendi
  assert.equal(ECONOMY_KINDS.length, 20);
  assert.deepEqual(ECONOMY_KIND_KEYS.slice(0, 3), ['mine', 'oil', 'gas']);
  assert.equal(ECONOMY_KIND_KEYS[13], 'custom');
  assert.deepEqual(ECONOMY_KIND_KEYS.slice(-2), ['security', 'blockade']);
  assert.ok(ECONOMY_KINDS.every((k) => k.label && k.labelEn));
});

// ---------------------------------------------------------------- normalize

test('normalizeGov: varsayilan ve bos alan yazilmaz; bos kart null; anahtar ulke kodu ya da devlet kimligi', () => {
  assert.equal(normalizeGov({ id: 'BWA' }), null, 'yalniz kimlik: bos kart');
  assert.equal(normalizeGov({ id: 'BWA', updatedAt: 5, visibility: { mode: 'admin' }, econ: {}, regions: [], baseIncome: 0, notes: '  ' }), null);
  assert.equal(normalizeGov({ id: 'bwa', currency: 'Pula' }), null, 'kucuk harfli kod');
  assert.equal(normalizeGov({ id: 'TUR-2289', currency: 'Lira' }), null, 'ilin hukumeti olmaz');
  assert.equal(normalizeGov(null), null);
  assert.equal(normalizeGov([]), null);
  assert.deepEqual(normalizeGov({ id: 'BWA', currency: ' Pula ' }), { id: 'BWA', currency: 'Pula' });
  assert.deepEqual(normalizeGov({ currency: 'Pula' }, 'i_devlet001'), { id: 'i_devlet001', currency: 'Pula' });
  assert.equal(isGovKey('BWA'), true);
  assert.equal(isGovKey('i_devlet001'), true);
  assert.equal(isGovKey('TUR-2289'), false);
  // inherit ve bilinmeyen kip: admin (yazilmaz); public yazilir, listesi bos
  assert.equal('visibility' in normalizeGov({ id: 'BWA', currency: 'x', visibility: { mode: 'inherit' } }), false);
  assert.deepEqual(normalizeGov({ id: 'BWA', currency: 'x', visibility: { mode: 'public', allowedProfiles: ['p_aaaaaa'] } }).visibility,
    { mode: 'public', isPublic: true, allowedProfiles: [], allowedGroups: [] });
  assert.deepEqual(normalizeGov({ id: 'BWA', currency: 'x', visibility: { mode: 'custom', allowedProfiles: ['p_aaaaaa'] } }).visibility,
    { mode: 'custom', isPublic: false, allowedProfiles: ['p_aaaaaa'], allowedGroups: [] });
  // gizli bolumler sabit sirada, bilinmeyen atilir
  assert.deepEqual(normalizeGov({ id: 'BWA', currency: 'x', secret: ['ledger', 'econ', 'nope', 'econ'] }).secret, ['econ', 'ledger']);
  assert.deepEqual(normalizeGov({ id: 'BWA', delegation: { profiles: ['p_aaaaaa', 7], groups: [] } }).delegation, { profiles: ['p_aaaaaa'], groups: [] });
});

test('normalizeGov: alan degerleri turune gore (sayi ya da metin, derece anahtari, metin siniri); bilinmeyen alan atilir', () => {
  const g = normalizeGov({
    id: 'BWA',
    econ: { gdp: 1.5e9, budget: '190 Million Rand', inflation: 12, unemployed: 'çok', ownership: 'x'.repeat(300), bogus: 5, debt: NaN, debtDue: 1e22 }, // SPEC-v39 K-C: para siniri (SPEC-v43: 1e21)
    welfare: { stability: 'high', corruption: 'HIGH', workday: '8 saat', literacy: 0.8 },
    health: { doctors: 3.2, lifeExpectancy: '53–55 Years', epidemicRisk: 'low' },
    people: { age0to14: 33 },
  });
  assert.deepEqual(g.econ, { gdp: 1.5e9, inflation: 12, budget: '190 Million Rand', ownership: 'x'.repeat(200), unemployed: 'çok' });
  assert.deepEqual(g.welfare, { stability: 'high', workday: '8 saat', literacy: 0.8 }, 'gecersiz derece (HIGH) atilir');
  assert.deepEqual(g.health, { doctors: 3.2, lifeExpectancy: '53–55 Years', epidemicRisk: 'low' });
  assert.deepEqual(g.people, { age0to14: 33 });
  assert.equal(normalizeGov({ id: 'BWA', econ: { gdp: 'x'.repeat(100) } }).econ.gdp.length, GOV_LIMITS.value);
});

test('normalizeGov: listeler ve sinirlari (iliski puani 0-10 tam sayi, kod OWNER_RE, kabine, parti, guvenlik, olay, extra, kasa hareketi)', () => {
  const g = normalizeGov({
    id: 'BWA',
    relations: [{ name: 'Güney Afrika', code: 'ZAF', score: 7.6 }, { name: 'X', code: 'zz', score: 99 }, { code: 'NAM', score: -3 }, { score: 5 }, 'bozuk'],
    regions: [{ name: 'Kuzey', level: 'low' }, { name: 'Güney', level: 'bad' }, { level: 'high' }],
    cabinet: [{ role: 'Maliye', name: 'A. B.' }, { role: '', name: '' }],
    parties: [{ name: 'BDP', ideology: 'Merkez', members: 'a, b', inGov: true }, { name: 'UDC', inGov: 'evet' }],
    security: [{ name: 'Polis', effectiveness: 'moderate', politicization: 'low', satisfaction: 'high', note: 'n' }, { effectiveness: 'low' }],
    events: [{ date: '2026-02-30', text: 'Grev' }, { date: '2026-03-01', text: 'Seçim' }, { text: '' }],
    extra: { econ: [{ label: 'Turizm geliri', value: '5' }, { label: '', value: '' }], bogus: [{ label: 'x' }] },
    ledger: [{ date: '2026-01-01', amount: 100, note: 'Vergi' }, { amount: 'x' }, { amount: -5, days: 3 }],
  });
  assert.deepEqual(g.relations, [{ name: 'Güney Afrika', score: 8, code: 'ZAF' }, { name: 'X', score: 10 }, { name: '', score: 0, code: 'NAM' }]);
  assert.deepEqual(g.regions, [{ name: 'Kuzey', level: 'low' }, { name: 'Güney' }]);
  assert.deepEqual(g.cabinet, [{ role: 'Maliye', name: 'A. B.' }]);
  assert.deepEqual(g.parties, [{ name: 'BDP', ideology: 'Merkez', members: 'a, b', inGov: true }, { name: 'UDC', ideology: '', members: '' }]);
  assert.deepEqual(g.security, [{ name: 'Polis', effectiveness: 'moderate', politicization: 'low', satisfaction: 'high', note: 'n' }]);
  assert.deepEqual(g.events, [{ text: 'Grev' }, { date: '2026-03-01', text: 'Seçim' }]);
  assert.deepEqual(g.extra, { econ: [{ label: 'Turizm geliri', value: '5' }] });
  assert.deepEqual(g.ledger, [{ date: '2026-01-01', amount: 100, note: 'Vergi' }, { amount: -5, days: 3 }]);
  // liste tavanlari
  const many = (n, row) => Array.from({ length: n }, (_, i) => row(i));
  const big = normalizeGov({
    id: 'BWA',
    relations: many(300, (i) => ({ name: `U${i}`, score: 5 })),
    events: many(250, (i) => ({ text: `olay ${i}` })),
    ledger: many(350, (i) => ({ amount: i + 1 })),
    parties: many(40, (i) => ({ name: `P${i}`, members: 'm'.repeat(3000) })),
  });
  assert.equal(big.relations.length, GOV_LIMITS.relations);
  assert.equal(big.events.length, GOV_LIMITS.events);
  assert.equal(big.ledger.length, GOV_LIMITS.ledger);
  assert.equal(big.ledger[0].amount, 51, 'kasa hareketlerinde en eskiler duser');
  assert.equal(big.parties.length, GOV_LIMITS.parties);
  assert.equal(big.parties[0].members.length, GOV_LIMITS.members);
});

test('normalizeGovs: gecersiz anahtar ve bos kart atilir; devlet anahtari stateIds kumesinde olmali; kart sayisi tavani', () => {
  const out = normalizeGovs({
    BWA: { currency: 'Pula' },
    bwa: { currency: 'x' },
    'TUR-2289': { currency: 'x' },
    ZAF: { id: 'XXX', currency: 'Rand' },
    NAM: {},
    i_devlet001: { currency: 'Kurgu' },
    i_yok000001: { currency: 'Yok' },
  }, { stateIds: new Set(['i_devlet001']) });
  assert.deepEqual(out, { BWA: { id: 'BWA', currency: 'Pula' }, ZAF: { id: 'ZAF', currency: 'Rand' }, i_devlet001: { id: 'i_devlet001', currency: 'Kurgu' } });
  assert.deepEqual(normalizeGovs(null), {});
  assert.deepEqual(normalizeGovs([1, 2]), {});
  const many = {};
  for (let i = 0; i < GOVS_MAX + 20; i++) many[`i_devlet${String(i).padStart(4, '0')}`] = { currency: 'x' };
  assert.equal(Object.keys(normalizeGovs(many)).length, GOVS_MAX);
});

test('govBytes ve fitLedger: UTF-8 olcu; tavani asan kartta en eski kasa hareketleri duser', () => {
  assert.equal(utf8Length('abc'), 3);
  assert.equal(utf8Length('ğü'), 4);
  assert.equal(utf8Length('€'), 3);
  assert.equal(utf8Length('😀'), 4);
  const card = normalizeGov({ id: 'BWA', currency: 'Pula' });
  assert.equal(govBytes(card), Buffer.byteLength(JSON.stringify(card)));
  const fat = normalizeGov({ id: 'BWA', notes: 'n'.repeat(2000), ledger: Array.from({ length: 300 }, (_, i) => ({ date: '2026-01-01', amount: i + 1, note: 'x'.repeat(120) })) });
  assert.ok(govBytes(fat) > GOV_BYTES_MAX);
  const fit = fitLedger(fat);
  assert.ok(govBytes(fit) <= GOV_BYTES_MAX);
  assert.equal(fit.ledger.at(-1).amount, 300, 'en yeni hareket kalir');
  assert.equal(fit.notes, fat.notes);
  assert.equal(fitLedger(card), card, 'sigan kart ayni nesne');
});

// ---------------------------------------------------------------- delege kopyasi ve hesap

test('redactGov: gizlilik alanlari hic gitmez; delegasyon disinda gizli bolumler, taban gelir/gider ve updatedAt de gitmez', () => {
  const card = normalizeGov({
    id: 'BWA', updatedAt: 9, visibility: { mode: 'public' }, delegation: { profiles: ['p_aaaaaa'] }, secret: ['econ', 'ledger', 'cabinet'],
    settledThrough: '2026-03-01', currency: 'Pula', econ: { budget: 1000 }, welfare: { stability: 'low' }, baseIncome: 50, baseExpense: 20,
    cabinet: [{ role: 'R', name: 'N' }], extra: { econ: [{ label: 'gizli', value: '1' }], welfare: [{ label: 'açık', value: '2' }] },
    ledger: [{ amount: 5 }],
  });
  const own = redactGov(card, { delegation: true });
  for (const k of ['visibility', 'delegation', 'secret', 'settledThrough']) assert.equal(k in own, false, k);
  assert.equal(own.updatedAt, 9);
  assert.deepEqual(own.econ, { budget: 1000 });
  assert.equal(own.baseIncome, 50);
  assert.deepEqual(own.ledger, [{ amount: 5 }]);
  const other = redactGov(card);
  assert.deepEqual(other, { id: 'BWA', currency: 'Pula', welfare: { stability: 'low' }, extra: { welfare: [{ label: 'açık', value: '2' }] } });
  assert.deepEqual(redactGov(card, { delegation: true, publicView: true }), other, 'sunum kipi delegasyon sayilmaz');
  assert.equal(redactGov(null), null);
});

test('computed: dis ticaret dengesi ve issizlik orani; metin degerde hesap yok', () => {
  assert.deepEqual(computed({ econ: { exports: 500, imports: 800, unemployed: 50, laborForce: 1000 } }), { tradeBalance: -300, unemploymentRate: 5 });
  assert.deepEqual(computed({ econ: { exports: '500 mn', imports: 800, unemployed: 5, laborForce: 0 } }), {});
  assert.deepEqual(computed(null), {});
});

test('formatValue: binlik ayirici, yuzde isareti dile gore, derece kaydi, metin oldugu gibi', () => {
  assert.equal(formatValue(govField('econ', 'population'), 1234567, 'tr-TR'), '1.234.567');
  assert.equal(formatValue(govField('econ', 'population'), 1234567, 'en-GB'), '1,234,567');
  assert.equal(formatValue(govField('econ', 'inflation'), 12.5, 'tr-TR'), '%12,5');
  assert.equal(formatValue(govField('econ', 'inflation'), 12.5, 'en-GB'), '12.5%');
  assert.equal(formatValue(govField('econ', 'budget'), '190 Million Rand'), '190 Million Rand');
  assert.equal(formatValue(govField('welfare', 'stability'), 'high').labelEn, 'High');
  assert.equal(formatValue(govField('econ', 'gdp'), undefined), '');
});

// ---------------------------------------------------------------- ekonomik tesis

test('normalizeEconomy: tur bilinmeli; varsayilan yazilmaz; sahip OWNER_RE; negatif ve asiri tutar atilir; semada yalniz ikonda', () => {
  assert.equal(normalizeEconomy({ kind: 'casino' }), null);
  assert.equal(normalizeEconomy(null), null);
  assert.deepEqual(normalizeEconomy({ kind: 'mine' }), { kind: 'mine' });
  assert.deepEqual(normalizeEconomy({ kind: 'mine', owner: 'BWA', income: 2e6, upkeep: 5e5, state: 'damaged', note: ' not ' }),
    { kind: 'mine', owner: 'BWA', income: 2e6, upkeep: 5e5, state: 'damaged', note: 'not' });
  assert.deepEqual(normalizeEconomy({ kind: 'port', owner: 'bwa', income: -5, upkeep: 1e16, state: 'open', note: '' }), { kind: 'port' });
  assert.equal(normalizeEconomy({ kind: 'port', note: 'x'.repeat(300) }).note.length, 200);
  const base = { layerId: 'l_aaaaaa', geometry: pt() };
  assert.deepEqual(normalizeItem({ ...base, type: 'marker', economy: { kind: 'farm', owner: 'BWA', income: 10 } }).economy, { kind: 'farm', owner: 'BWA', income: 10 });
  assert.equal('economy' in normalizeItem({ ...base, type: 'marker' }), false, 'alan yoksa yazilmaz');
  assert.equal('economy' in normalizeItem({ ...base, type: 'marker', economy: { kind: 'x' } }), false);
  assert.equal('economy' in normalizeItem({ ...base, type: 'label', economy: { kind: 'farm' } }), false, 'ikon disinda yok');
});

test('facilityNet ve ownerMonthly: calisan tam gelir, hasarli yari gelir (gider ayni), kapali 0; taban gelir/gider eklenir', () => {
  assert.equal(facilityNet(fac({ kind: 'mine', income: 1000, upkeep: 300 })), 700);
  assert.equal(facilityNet(fac({ kind: 'mine', income: 1000, upkeep: 300, state: 'damaged' })), 200);
  assert.equal(facilityNet(fac({ kind: 'mine', income: 1000, upkeep: 300, state: 'closed' })), 0);
  assert.equal(facilityNet(fac({ kind: 'institution', upkeep: 400 })), -400);
  assert.equal(facilityNet({ type: 'marker' }), 0);
  const state = {
    govs: { BWA: { id: 'BWA', baseIncome: 5000, baseExpense: 1000 } },
    items: [
      fac({ kind: 'mine', owner: 'BWA', income: 1000, upkeep: 300 }),
      fac({ kind: 'port', owner: 'BWA', income: 600, state: 'damaged' }),
      fac({ kind: 'oil', owner: 'BWA', income: 9999, state: 'closed' }),
      fac({ kind: 'oil', owner: 'ZAF', income: 50 }),
      { id: 'i_alan00001', type: 'polygon', economy: { kind: 'mine', owner: 'BWA', income: 77 } },
    ],
  };
  assert.equal(facilitiesOf(state, 'BWA').length, 3, 'ikon olmayan oge tesis sayilmaz');
  assert.equal(ownerMonthly(state, 'BWA'), 5000 - 1000 + 700 + 300 + 0);
  assert.equal(ownerMonthly(state, 'ZAF'), 50, 'karti olmayan sahip: yalniz tesisler');
  assert.equal(ownerMonthly(state, 'NAM'), 0);
});

test('accrue: tam takvim ayi tam aylik; subat 28 ve artik yil 29 gun; kismi ay gun orani; ay sinirindan gecen aralik; yuvarlama', () => {
  assert.equal(daysInMonth(2026, 2), 28);
  assert.equal(daysInMonth(2028, 2), 29);
  assert.equal(daysInMonth(2100, 2), 28);
  assert.equal(daysInMonth(2000, 2), 29);
  assert.equal(accrue(1000, '2026-12-31', '2027-01-31'), 1000, 'ocak');
  assert.equal(accrue(1000, '2026-01-31', '2026-02-28'), 1000, 'subat 28 gun');
  assert.equal(accrue(1000, '2028-01-31', '2028-02-29'), 1000, 'artik yil subati 29 gun');
  assert.equal(accrue(1000, '2028-01-31', '2028-02-28'), Math.round(1000 * 28 / 29), 'artik yilda 28 gun eksik ay');
  assert.equal(accrue(3000, '2026-04-15', '2026-04-30'), 1500, '30 gunluk ayin yarisi');
  assert.equal(accrue(3100, '2026-01-01', '2026-01-02'), 100, 'tek gun');
  // 15 mart - 15 nisan: 16 gun mart (31) + 15 gun nisan (30)
  assert.equal(accrue(3100, '2026-03-15', '2026-04-15'), Math.round(3100 * 16 / 31 + 3100 * 15 / 30));
  assert.equal(accrue(1000, '2025-12-31', '2026-12-31'), 12000, 'tam bir yil = 12 ay');
  assert.equal(accrue(1000, '2027-12-31', '2028-12-31'), 12000, 'artik yil da 12 ay');
  assert.equal(accrue(-3000, '2026-04-15', '2026-04-30'), -1500, 'negatif net');
  assert.equal(accrue(-1, '2026-04-29', '2026-04-30'), 0, 'yarimdan kucuk: 0');
  assert.equal(accrue(1000, '2026-05-01', '2026-05-01'), 0, 'ayni gun');
  assert.equal(accrue(1000, '2026-05-02', '2026-05-01'), 0, 'geri tarih');
  assert.equal(accrue(1000, 'bozuk', '2026-05-01'), 0);
  assert.equal(accrue(0, '2026-01-01', '2026-05-01'), 0);
  assert.equal(daysBetween('2026-01-01', '2026-03-01'), 59);
  assert.equal(daysBetween('2028-01-01', '2028-03-01'), 60);
  assert.equal(daysBetween('2026-03-01', '2026-01-01'), -59);
  assert.equal(daysBetween('2026-02-30', '2026-03-01'), null);
  assert.equal(SETTLE_DAYS_MAX, 3660);
});

test('pending: islenmis gun yoksa bekleyen yok; tarih ileride gun ve tutar; geride ise behind, iade yok', () => {
  const st = (settled) => ({
    govs: { BWA: { id: 'BWA', baseIncome: 3000, ...(settled ? { settledThrough: settled } : {}) } },
    items: [fac({ kind: 'mine', owner: 'BWA', income: 1000, upkeep: 1000 })],
  });
  assert.deepEqual(pending(st(null), 'BWA', '2026-05-01'), { monthly: 3000, amount: 0, days: 0, from: null, to: '2026-05-01', behind: false });
  assert.deepEqual(pending(st('2026-04-15'), 'BWA', '2026-04-30'), { monthly: 3000, amount: 1500, days: 15, from: '2026-04-15', to: '2026-04-30', behind: false });
  assert.equal(pending(st('2026-04-30'), 'BWA', '2026-04-15').behind, true);
  assert.equal(pending(st('2026-04-30'), 'BWA', '2026-04-15').amount, 0);
  assert.equal(pending(st('2026-04-30'), 'BWA', null).amount, 0, 'oyun tarihi yok');
  assert.equal(pending({}, 'BWA', '2026-04-30').amount, 0, 'kart yok');
});

// ---------------------------------------------------------------- asama 1 duzeltmeleri (inceleme A-1, A-4, A-5)

// Gun gun isleme: her gun settleAmount, artik bir sonrakine tasinir. Doner: toplam
function daily(monthly, from, to) {
  let carry = 0;
  let sum = 0;
  for (let d = from; d < to;) {
    const next = new Date(Date.parse(`${d}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
    const r = settleAmount(monthly, d, next, carry);
    assert.ok(Number.isInteger(r.amount), 'islenen tutar tam sayi');
    assert.ok(Math.abs(r.carry) <= 0.5 + 1e-9, 'artik yarimi asmaz');
    sum += r.amount;
    carry = r.carry;
    d = next;
  }
  return { sum, carry };
}

test('A-1 settleAmount: yuvarlama artigi tasinir; gun gun islemenin toplami tek islemle ayni; kucuk tutar kaybolmaz', () => {
  assert.equal(daily(100, '2026-12-31', '2027-01-31').sum, 100, 'aylik 100, ocakta 31 gunluk isleme');
  assert.equal(daily(12, '2026-12-31', '2027-01-31').sum, 12, 'aylik 12 (eskiden 0 kaliyordu)');
  assert.equal(daily(-12, '2026-12-31', '2027-01-31').sum, -12, 'negatif net');
  assert.equal(daily(1, '2026-12-31', '2027-12-31').sum, 12, 'aylik 1, bir yil gun gun');
  assert.equal(daily(1000, '2027-12-31', '2028-12-31').sum, 12000, 'artik yil, gun gun');
  // her uzunlukta parcalara bolunmus isleme tek islemle en cok 1 farkli olabilir (son artik), ara toplamlar kaymaz
  for (const monthly of [7, 13, 333.3, 2999]) {
    const one = settleAmount(monthly, '2026-01-01', '2026-07-19');
    const { sum, carry } = daily(monthly, '2026-01-01', '2026-07-19');
    assert.ok(Math.abs(sum + carry - (one.amount + one.carry)) < 1e-4, `${monthly}: toplam + artik ayni`);
  }
  assert.deepEqual(settleAmount(3100, '2026-01-01', '2026-01-02'), { amount: 100, carry: 0 }, 'tam sayida artik yok');
  assert.deepEqual(settleAmount(1, '2026-01-01', '2026-01-02', 0.4), { amount: 0, carry: 0.432258065 }, 'artik birikir');
  assert.deepEqual(settleAmount(31, '2026-01-01', '2026-01-02', 1e-7), { amount: 1, carry: 0 }, 'milyonda birden kucuk artik yazilmaz');
  assert.deepEqual(settleAmount(0, '2026-01-01', '2026-02-01', 0.3), { amount: 0, carry: 0.3 }, 'tutar yoksa artik oldugu gibi');
  assert.deepEqual(settleAmount(10, '2026-01-01', '2026-02-01', 'x'), settleAmount(10, '2026-01-01', '2026-02-01'), 'bozuk artik 0');
  assert.deepEqual(settleAmount(10, '2026-01-01', '2026-02-01', 5), settleAmount(10, '2026-01-01', '2026-02-01'), 'birden buyuk artik 0');
  // pending islemenin yazacagi tutari gosterir (artik dahil)
  const st = { govs: { BWA: { id: 'BWA', baseIncome: 1, settledThrough: '2026-01-01', settleCarry: 0.49 } }, items: [] };
  assert.equal(pending(st, 'BWA', '2026-01-02').amount, 1, '0,49 + 1/31 = 0,52 -> 1');
});

test('A-1 normalizeGov settleCarry: yalniz islenmis gunle, sifirdan farkli ve |x| < 1; delegeye gitmez', () => {
  assert.equal(normalizeGov({ id: 'BWA', settledThrough: '2026-01-01', settleCarry: -0.25 }).settleCarry, -0.25);
  for (const bad of [0, 1, -1, 'x', NaN, Infinity]) {
    assert.equal('settleCarry' in normalizeGov({ id: 'BWA', settledThrough: '2026-01-01', settleCarry: bad }), false, String(bad));
  }
  assert.equal(normalizeGov({ id: 'BWA', settleCarry: 0.3 }), null, 'islenmis gun olmadan artik yazilmaz (bos kart)');
  const card = normalizeGov({ id: 'BWA', visibility: { mode: 'public' }, settledThrough: '2026-01-01', settleCarry: 0.3, currency: 'Pula' });
  assert.equal('settleCarry' in redactGov(card, { delegation: true }), false);
  assert.equal('settleCarry' in redactGov(card), false);
});

test('A-4 redactGov: ekonomi gizliyse kasa hareketleri de delegasyon disina gitmez; yalniz hareketler gizliyse ekonomi gider', () => {
  const card = normalizeGov({ id: 'BWA', visibility: { mode: 'public' }, secret: ['econ'], econ: { budget: 10 }, currency: 'Pula',
    ledger: [{ date: '2027-03-31', amount: 62000, days: 59 }] });
  assert.deepEqual(redactGov(card), { id: 'BWA', currency: 'Pula' });
  assert.deepEqual(redactGov(card, { delegation: true }).ledger, card.ledger, 'delegasyon gorur');
  const onlyLedger = normalizeGov({ ...card, secret: ['ledger'] });
  assert.deepEqual(redactGov(onlyLedger), { id: 'BWA', currency: 'Pula', econ: { budget: 10 } });
});

test('A-5 normalizeGovs: yukleme yollari kart basina tavana uyar (hareketler once duser, yine sigmayan kart alinmaz); kucuk asim degismez', () => {
  const big = (n) => 'x'.repeat(n);
  const fat = { econ: { budget: 10 }, events: Array.from({ length: 200 }, () => ({ text: big(600) })) };
  const ledgerHeavy = { notes: big(2000), ledger: Array.from({ length: 300 }, (_, i) => ({ date: '2027-01-01', amount: i + 1, note: big(120) })) };
  const out = normalizeGovs({ BWA: fat, ZAF: ledgerHeavy, NAM: { currency: 'Dolar' } });
  assert.deepEqual(Object.keys(out), ['ZAF', 'NAM'], 'elle buyutulmus kart alinmaz');
  assert.ok(govBytes(out.ZAF) <= GOV_BYTES_MAX, 'hareketler kirpilir');
  assert.equal(out.ZAF.ledger.at(-1).amount, 300, 'en yeni hareket kalir');
  assert.equal(out.ZAF.notes, ledgerHeavy.notes);
  // uygulamanin yazabildigi kucuk asim (32 KB + birkac on bayt) yuklemede oldugu gibi kalir
  const edge = normalizeGov({ id: 'BWA', relations: Array.from({ length: 250 }, (_, i) => ({ name: `${big(110)}${i}`, score: 1 })),
    ledger: [{ amount: 5 }] });
  assert.ok(govBytes(edge) > GOV_BYTES_MAX && govBytes(edge) <= GOV_LOAD_BYTES_MAX, `olcu ${govBytes(edge)}`);
  assert.deepEqual(normalizeGovs({ BWA: edge }).BWA, edge);
});
