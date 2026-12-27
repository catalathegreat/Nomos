// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v39 4.3, 4.4, 4.9, 14.18-14.21: butun alanlar bagli.
// Bekci: hicbir alan oksuz kalmaz, degisen her alan baska bir seyi oynatir; kucuk sok soner ve tersine cevrilince dereceler geri gelir;
// uc hazir profil kendi halinde makul kalir. Butun rakamlar komitenin kurgusudur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../yardimcilar/v25-komutanlik-ortak.js'; // sahte DOM (hazir profiller public/js/gov-model.js'te)
import {
  econView, modelAnchors, rebaseCard, scaleOf, whySum, whyValue, linkPhrase, LINKS, LINK_BY_ID, LINK_ORDER, RULES, RULE_TARGETS, BAND_NAMES,
  DRIVER_NAMES, PINNABLE, PIN_MAX, UNLINKED,
} from '../../shared/econ-link.js';
import { settleCard } from '../../shared/econ-time.js';
import { normalizeFx, applyShock } from '../../shared/fx.js';
import { normalizeGov, normalizeModel, GOV_FIELDS, FIELD_SECTIONS, LEVEL_KEYS, govField, redactGov } from '../../shared/gov.js';
import { applyOp, newSessionData, makeProfile } from '../../server/ops.js';

const M = await import('../../public/js/gov-model.js');
const D = '2026-03-01';
const FX = normalizeFx({ rates: { TRY: { perUsd: 40 } } });
const addM = (d, n) => { const [y, m] = d.split('-').map(Number); const t = y * 12 + m - 1 + n; return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}-01`; };
const addDays = (d, n) => { const t = new Date(`${d}T00:00:00Z`); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps * Math.max(1, Math.abs(a), Math.abs(b));
const view = (c, date = D, fx = FX) => econView(c, { fx, gameDate: date });
const open = (c) => normalizeGov({ ...c, model: modelAnchors(c, { fx: FX, gameDate: D }) }, 'TUR');
const run = (c, to, fx = FX) => { const r = settleCard(c, { to, fx }); assert.ok(r && r.card, JSON.stringify(r)); return normalizeGov(r.card, 'TUR'); };
const at = (c, k) => { const [s, f] = k.split('.'); return c[s] ? c[s][f] : undefined; };
const put = (c, k, v) => { const [s, f] = k.split('.'); return { ...c, [s]: { ...c[s], [f]: v } }; };
const ALL = FIELD_SECTIONS.flatMap((s) => GOV_FIELDS[s].map((f) => `${s}.${f.key}`));
const LEVELS = ALL.filter((k) => govField(...k.split('.')).type === 'level');

// Hazir profilden bagli kart
function profile(kind, size = 'm') {
  const { model: _m, ...patch } = M.setupPatch({ kind, size, currency: 'TRY', perUsd: 40 });
  return open(normalizeGov({ id: 'TUR', ...patch, settledThrough: D }, 'TUR'));
}
// Her alani dolu kart: orta profil + kurulumun yazmadiklari ve listeler
function full() {
  const { model: _m, ...c } = profile('middle');
  return open({
    ...c,
    econ: { ...c.econ, employmentRate: 78, dependents: 10_500_000 },
    relations: [{ name: 'A', score: 7 }, { name: 'B', score: 5 }],
    regions: [{ name: 'Kuzey', level: 'moderate' }, { name: 'Güney', level: 'high' }],
    security: [{ name: 'Polis', effectiveness: 'moderate', politicization: 'low', satisfaction: 'moderate' }],
    loans: [{ k: 'a1b2', cur: 'USD', amount: 1e8, rate: 5 }],
  });
}

// ---------------------------------------------------------------- bekciler

test('bekci: 66 alanin hepsi bir bagda ya da kuralda surucu ya da hedef; istisna yalniz gerekceli liste', () => {
  assert.equal(ALL.length, 66);
  const linked = new Set([...LINKS.flatMap((l) => [...l.from, ...l.to]), ...RULES.flatMap((r) => [...r.uses, r.target])]);
  const bands = { cash: 'econ.budget' }; // kasa yalniz bant uzerinden okunur
  for (const r of RULES) for (const u of r.uses) if (bands[u]) linked.add(bands[u]);
  assert.deepEqual(ALL.filter((k) => !linked.has(k)).sort(), Object.keys(UNLINKED).sort());
  for (const [k, why] of Object.entries(UNLINKED)) {
    assert.ok(why.label && why.labelEn, `${k}: gerekce`);
    assert.ok(govField(...k.split('.')).type === 'text' || k === 'econ.debtLimit', `${k}: yalniz eski metin ve tavan istisna olabilir`);
  }
  for (const k of ['relations', 'regions', 'security.effectiveness', 'security.politicization', 'security.morale']) assert.ok(linked.has(k), k);
  // tablodaki her alan adi gercektir
  for (const l of LINKS) for (const k of [...l.from, ...l.to]) if (FIELD_SECTIONS.includes(k.split('.')[0])) assert.ok(ALL.includes(k), `${l.id}: ${k}`);
});

// Karsilastirilan her sey: alanlar, gostergeler, aylik net, derece hedefleri
function numbers(v) {
  const o = {};
  for (const k of ALL) if (at(v.card, k) !== undefined) o[k] = at(v.card, k);
  for (const [k, x] of Object.entries(v.calc)) o[`calc.${k}`] = x;
  for (const [k, x] of Object.entries(v.eq)) o[`eq.${k}`] = x;
  for (const [k, x] of Object.entries(v.money.parts)) o[`money.${k}`] = x;
  return o;
}
const changedKeys = (a, b, self) => Object.keys(b).filter((k) => k !== self && (typeof b[k] === 'number' && typeof a[k] === 'number' ? !near(a[k], b[k], 1e-9) : a[k] !== b[k]));

test('bekci: Kriz Masasinin degistirdigi her alan (ve liste) en az bir baska degeri oynatir: hemen ya da iki ay icinde', () => {
  const card = full();
  const base0 = numbers(view(card));
  const base2 = numbers(view(run(card, addM(D, 2)), addM(D, 2)));
  const bumps = [];
  for (const k of ALL) {
    if (UNLINKED[k]) continue;
    const v = at(card, k);
    assert.notEqual(v, undefined, `${k} fiksturde bos`);
    const type = govField(...k.split('.')).type;
    // derecede bir basamak; sayida kucuk ama gorunur bir degisim
    if (k === 'econ.budget') { bumps.push([k, put(card, k, -1)]); continue; } // kasa esikle calisir (kac aylik acik): bos kasa
    const next = type === 'level' ? LEVEL_KEYS[Math.max(0, LEVEL_KEYS.indexOf(v) - 1)] : type === 'percent' ? v + 2 : v * 1.1;
    bumps.push([k, put(card, k, next)]);
  }
  bumps.push(['relations', { ...card, relations: [{ name: 'A', score: 4 }, card.relations[1]] }]);
  bumps.push(['regions', { ...card, regions: [{ name: 'Kuzey', level: 'low' }, card.regions[1]] }]);
  for (const f of ['effectiveness', 'politicization', 'satisfaction']) bumps.push([`security ${f}`, { ...card, security: [{ ...card.security[0], [f]: 'none' }] }]);
  bumps.push(['baseIncome', { ...card, baseIncome: card.baseIncome * 1.1 }], ['baseExpense', { ...card, baseExpense: card.baseExpense * 1.1 }]);
  for (const [k, c] of bumps) {
    const now = changedKeys(base0, numbers(view(c)), k);
    const later = changedKeys(base2, numbers(view(run(c, addM(D, 2)), addM(D, 2))), k);
    assert.ok(now.length || later.length, `${k} degisince baska hicbir sey oynamiyor`);
  }
});

test('dongusuz: anlik baglar sirali, anlik bag derece yazmaz, derece -> derece zinciri cevrimsiz', () => {
  assert.deepEqual([...LINK_ORDER].sort(), LINKS.map((l) => l.id).sort());
  for (const l of LINKS) for (const k of l.to) assert.ok(!LEVELS.includes(k), `${l.id} derece yazar: ${k}`);
  assert.equal(new Set(RULE_TARGETS).size, RULES.length, 'derece basina tek kural');
  const edges = new Map(RULES.map((r) => [r.target, r.uses.filter((u) => RULE_TARGETS.includes(u))]));
  const state = new Map();
  const visit = (k, path) => {
    if (state.get(k) === 2) return;
    assert.notEqual(state.get(k), 1, `cevrim: ${[...path, k].join(' <- ')}`);
    state.set(k, 1);
    for (const u of edges.get(k) || []) visit(u, [...path, k]);
    state.set(k, 2);
  };
  for (const k of edges.keys()) visit(k, []);
});

test('metinler: suruculu basliklar iki dilli adlarla; her kural nedeninin adi var; sabitlenebilir alanlar sinirin altinda', () => {
  assert.deepEqual(linkPhrase('B22', { x: -2, of: ['welfare.rail', 'welfare.energyProduction'] }),
    { label: 'Altyapı zayıfladı: demiryolu, enerji üretimi', labelEn: 'Infrastructure weaker: rail, energy production' });
  assert.deepEqual(linkPhrase('B32', { x: 0, of: [] }), { label: 'Yatırımcı güveni arttı', labelEn: 'Investor confidence up' });
  assert.deepEqual(linkPhrase('B27', 5), { label: 'Asgari ücret %5 arttı: işe alım yavaşladı', labelEn: 'Minimum wage up 5%: slower hiring' });
  for (const r of RULES) for (const u of r.uses) assert.ok(BAND_NAMES[u] && BAND_NAMES[u].label && BAND_NAMES[u].labelEn, `${r.id}: ${u}`);
  for (const l of LINKS) for (const t of l.terms || []) assert.ok(DRIVER_NAMES[t.key], `${l.id}: ${t.key}`);
  for (const p of [...LINKS.flatMap((l) => [l.up, l.down]).filter(Boolean), ...Object.values(BAND_NAMES), ...Object.values(UNLINKED)]) {
    for (const s of [p.label, p.labelEn]) {
      assert.ok(!/[\u2014\u2013']/.test(s), s);
      assert.ok(!/\b(tur|turu|round|faction)\b/iu.test(s), s);
    }
  }
  assert.ok(PINNABLE.length <= PIN_MAX);
  const targets = new Set(LINKS.flatMap((l) => l.to).filter((k) => ALL.includes(k)));
  assert.deepEqual([...targets].sort(), [...PINNABLE].sort(), 'bag payi alan her sayi sabitlenebilir');
});

// ---------------------------------------------------------------- capa ve dokum

test('acilis: her alani dolu kartta hicbir deger degismez, hicbir derece hedefi kaymaz', () => {
  const card = full();
  const { model: _m, ...plain } = card;
  const a = view(plain);
  const b = view(card);
  for (const k of ALL) assert.equal(at(b.card, k), at(a.card, k), k);
  for (const r of Object.values(b.why)) for (const l of r.links) assert.equal(l.v, 0, l.id);
  for (const [k, e] of Object.entries(b.eq)) assert.equal(e, 0, k);
  assert.ok(near(b.money.monthly, a.money.monthly - b.money.parts.int));
  assert.equal(Object.keys(b.eq).length, RULES.length);
});

test('Neden?: butun suruculer oynamisken satir toplami ekrandaki deger; suruculer toplamla ayni yonde', () => {
  let c = full();
  LEVELS.forEach((k, i) => { c = put(c, k, LEVEL_KEYS[(LEVEL_KEYS.indexOf(at(c, k)) + (i % 3) + 1) % 6]); });
  for (const [k, f] of [['econ.minWage', 1.3], ['econ.avgWage', 0.9], ['econ.debtDue', 1.4], ['econ.gdp', 1.2], ['health.doctors', 0.6], ['econ.subsistence', 1.2],
    ['econ.population', 1.05], ['econ.dependents', 1.1], ['econ.interestRate', 1.5]]) c = put(c, k, at(c, k) * f);
  c = put(put(put(c, 'people.age15to64', 60), 'people.age0to14', 30), 'welfare.workHours', 11);
  c = { ...c, relations: [{ name: 'A', score: 1 }, { name: 'B', score: 2 }], regions: [{ name: 'Kuzey', level: 'none' }, { name: 'Güney', level: 'low' }],
    model: { ...c.model, price: 1.3, wage: 1.25, pop: 1.02, slow: { 'welfare.literacy': -2.4 }, off: { 'welfare.stability': -1 } } };
  const v = view(c, D, applyShock(FX, 'TRY', -25, D));
  assert.ok(Object.keys(v.why).length >= PINNABLE.length);
  for (const [k, r] of Object.entries(v.why)) {
    assert.ok(near(whySum(r), whyValue(r)), `${k}: ${whySum(r)} != ${whyValue(r)}`);
    assert.equal(r.value, at(v.card, k), k);
  }
  const g = v.why['econ.gdpGrowth'].links.find((l) => l.id === 'B22');
  assert.ok(g.d.of.length && g.d.of.every((k) => LINK_BY_ID.B22.from.includes(k)));
});

test('gizlilik: gizli bolumun suruculeri duser, bag kalan suruculerle hesaplanir ya da noData olur', () => {
  const c = put(put({ ...full(), secret: ['welfare', 'relations'] }, 'welfare.agriculture', 'none'), 'health.childLabour', 'high');
  const red = { ...redactGov(c), model: c.model };
  const v = view(red);
  for (const id of ['B11', 'B12', 'B21', 'B22', 'B23', 'B28', 'B29']) assert.equal(v.skip[id], 'noData', id);
  assert.equal(v.card.econ.exports, c.econ.exports, 'gizli tarim ihracattan okunmaz');
  assert.equal('welfare.stability' in v.eq, false);
});

// ---------------------------------------------------------------- tek tek baglar

test('asgari ucret: ortalama ucret, enflasyon, issizlik ve calisma kosullari (hedef)', () => {
  const c = full();
  const a = view(c);
  const b = view(put(c, 'econ.minWage', c.econ.minWage * 1.2));
  assert.ok(near(b.card.econ.avgWage / a.card.econ.avgWage, 1.06));
  assert.ok(near(b.card.econ.inflation - a.card.econ.inflation, 0.6));
  assert.ok(Math.abs(b.calc.unemploymentRate - a.calc.unemploymentRate - 1) < 1e-5);
  assert.equal(b.eq['welfare.workingConditions'], 1);
  assert.ok(near(b.calc.purchasingPower, 1.06));
});

test('ucretler alisilmis enflasyonla artar; beklenmedik enflasyon alim gucunu dusurur, sonunda dengelenir', () => {
  const calm = run(profile('middle'), addM(D, 60));
  assert.ok(near(view(calm, addM(D, 60)).calc.purchasingPower, 1, 1e-6), 'sapma yokken alim gucu sabit');
  assert.ok(view(calm, addM(D, 60)).card.econ.avgWage > 1.4 * calm.econ.avgWage, 'ekrandaki ucret fiyatla buyur, taban yazilmaz');
  const hot = put(profile('middle'), 'econ.inflation', 60);
  const w = [12, 60, 120].map((m) => view(run(hot, addM(D, m)), addM(D, m)).calc.purchasingPower);
  assert.ok(w[0] < 0.9 && w[0] > 0.6, `12 ay ${w[0]}`);
  assert.ok(w[2] > 0.5 && Math.abs(w[2] - w[1]) < 0.05, `dengelenir ${w}`);
});

test('olcek siniri gercek buyumeye uygulanir: yuksek enflasyonda gelir 4 katta donmaz', () => {
  assert.equal(scaleOf(10, 1), 4);
  assert.equal(scaleOf(0.1, 1), 0.25);
  assert.equal(scaleOf(10, 8), 10);
  const v = view(run(put(profile('middle'), 'econ.inflation', 60), addM(D, 60)), addM(D, 60));
  assert.ok(v.money.parts.inc / v.money.parts.exp > 0.8, 'gelir fiyatlarin gerisinde kalip coker gibi gorunmez');
});

test('okuryazarlik yavas: egitim bir basamak duserse ayda 0,1 puan, hedef -3; egitim duzelince geri gelir', () => {
  const c = put(profile('middle'), 'welfare.education', 'low');
  assert.equal(view(c).card.welfare.literacy, 90, 'hemen degismez');
  const a = run(c, addM(D, 12));
  assert.ok(near(view(a, addM(D, 12)).card.welfare.literacy, 88.8));
  assert.equal(a.welfare.literacy, 90, 'taban yazilmaz');
  const b = run(a, addM(D, 60));
  assert.ok(near(view(b, addM(D, 60)).card.welfare.literacy, 87));
  const z = run(put(b, 'welfare.education', 'moderate'), addM(D, 100));
  assert.equal(z.model.slow, undefined);
});

// ---------------------------------------------------------------- sonme ve benzetim

const worse = (k) => (M.fieldDirection(...k.split('.')) === 'bad' ? 1 : -1);
const shift = (c, k, d) => { const i = LEVEL_KEYS.indexOf(at(c, k)) + d; return i < 0 || i > 5 ? null : put(c, k, LEVEL_KEYS[i]); };

test('kucuk sok soner: her derece bir basamak kotulesir, 24 ay sonra etki sinirli; geri cevrilince 24 ayda butun dereceler geri gelir', () => {
  for (const kind of ['rich', 'middle', 'fragile']) {
    const base = profile(kind);
    const b1 = run(base, addM(D, 24));
    const v1 = view(b1, addM(D, 24));
    const v2 = view(run(b1, addM(D, 48)), addM(D, 48));
    for (const k of LEVELS) {
      const c = shift(base, k, worse(k));
      if (!c) continue;
      const a = run(c, addM(D, 24));
      const v = view(a, addM(D, 24));
      const moved = LEVELS.filter((x) => x !== k && at(v.card, x) !== at(v1.card, x));
      assert.ok(moved.length <= 3, `${kind} ${k}: ${moved}`);
      for (const x of moved) assert.equal(Math.abs(LEVEL_KEYS.indexOf(at(v.card, x)) - LEVEL_KEYS.indexOf(at(v1.card, x))), 1, `${kind} ${k} -> ${x}`);
      const gap = (f) => Math.abs(at(v.card, f) - at(v1.card, f));
      assert.ok(gap('econ.gdpGrowth') <= 1, `${kind} ${k}: buyume ${gap('econ.gdpGrowth')}`);
      assert.ok(gap('econ.inflation') <= 1, `${kind} ${k}: enflasyon`);
      assert.ok(gap('econ.foreignOwnership') <= 5 && gap('welfare.literacy') <= 3 && gap('health.lifeYears') <= 1.5, `${kind} ${k}: yavas alanlar`);
      assert.ok(Math.abs(v.card.econ.gdp / v1.card.econ.gdp - 1) < 0.03, `${kind} ${k}: GSYIH`);
      // geri cevir
      const z = view(run(shift(a, k, -worse(k)), addM(D, 48)), addM(D, 48));
      for (const x of LEVELS) assert.equal(at(z.card, x), at(v2.card, x), `${kind} ${k}: ${x} geri gelmedi`);
      assert.ok(Math.abs(z.card.econ.gdpGrowth - v2.card.econ.gdpGrowth) < 0.05 && Math.abs(z.card.welfare.literacy - v2.card.welfare.literacy) < 0.05);
    }
  }
});

test('benzetim: uc profil x uc buyukluk, 1, 12, 60 ay; zengin ve orta sakin, kirilgan makul kriz; sacma deger yok', () => {
  for (const size of ['s', 'm', 'l']) {
    for (const kind of ['rich', 'middle']) {
      const c = run(profile(kind, size), addM(D, 60));
      assert.equal(c.model.off, undefined, `${kind} ${size}: sapma yokken derece oynamaz`);
      assert.equal(c.model.slow, undefined);
      const v = view(c, addM(D, 60));
      assert.ok(v.money.monthly > 0 && v.calc.debtRatio < 80);
    }
    const f0 = profile('fragile', size);
    assert.ok(f0.econ.debtLimit > f0.econ.debt, 'borc tavani borcun ustunde dogar');
    const v1 = view(run(f0, addM(D, 1)), addM(D, 1));
    assert.ok(v1.card.econ.budget > 0, 'ilk ay kasa bos degil');
    const c12 = run(f0, addM(D, 12));
    const v12 = view(c12, addM(D, 12));
    assert.ok(v12.card.econ.budget < 0, 'bir yilda kasa tukenir');
    assert.ok(c12.model.off['welfare.stability'] < 0 && c12.model.off['welfare.socialServices'] < 0, 'kriz derecelere yansir');
    for (const [m, v] of [[12, v12], [60, view(run(f0, addM(D, 60)), addM(D, 60))]]) {
      const e = v.card.econ;
      assert.ok(e.gdpGrowth > -6 && e.gdpGrowth < 3, `${m} ay buyume ${e.gdpGrowth}`);
      assert.ok(e.inflation > 10 && e.inflation < 60, `${m} ay enflasyon ${e.inflation}`);
      assert.ok(v.calc.unemploymentRate > 15 && v.calc.unemploymentRate < 30);
      assert.ok(e.budget > -0.25 * e.gdp, `${m} ay kasa GSYIH'nin ${e.budget / e.gdp} kati`);
      assert.ok(e.popGrowth > 1 && e.popGrowth < 4 && v.card.health.lifeYears > 55);
    }
  }
});

test('30 kez +1 gun = bir kez +1 ay: her alani dolu, suruculeri oynamis kart (endeksler ve yavas pay dahil)', () => {
  let c = put(put(put(put(full(), 'welfare.education', 'none'), 'econ.minWage', 20000), 'health.famineRisk', 'high'), 'econ.inflation', 40);
  c = { ...c, settledThrough: '2026-03-15' };
  const fx = applyShock(FX, 'TRY', -25, '2026-03-10');
  const once = run(c, '2026-05-20', fx);
  let daily = c;
  for (let i = 1; i <= 66; i++) daily = run(daily, addDays('2026-03-15', i), fx);
  assert.ok(Math.abs(once.econ.budget - daily.econ.budget) <= 2, `${once.econ.budget} ${daily.econ.budget}`);
  for (const k of ['price', 'wage', 'pop']) assert.ok(near(once.model[k], daily.model[k], 1e-6), k);
  assert.deepEqual(once.model.off, daily.model.off);
  assert.deepEqual(once.model.slow, daily.model.slow);
  assert.ok(near(once.econ.gdp, daily.econ.gdp, 1e-6));
});

// ---------------------------------------------------------------- Yeni denge, bos alanin dolmasi, normalize

test('Yeni denge: ekrandaki degerler ve aylik net ayni kalir, butun paylar sifirlanir, endeksler silinir', () => {
  let c = put(put(put(full(), 'welfare.judiciary', 'none'), 'econ.tariff', 20), 'econ.minWage', 15000);
  c = run(put(c, 'health.fireRisk', 'veryHigh'), addM(D, 18));
  const d = addM(D, 18);
  const a = view(c, d);
  const n = normalizeGov(rebaseCard(c, { fx: FX, gameDate: d }), 'TUR');
  const b = view(n, d);
  for (const k of ALL) {
    const [x, y] = [at(a.card, k), at(b.card, k)];
    assert.ok(typeof x === 'number' ? near(x, y, 1e-6) : x === y, `${k}: ${x} -> ${y}`);
  }
  assert.ok(near(a.money.monthly, b.money.monthly, 1e-6) || Math.abs(a.money.monthly - b.money.monthly) < 1e-6 * a.money.parts.inc, `${a.money.monthly} ${b.money.monthly}`);
  for (const r of Object.values(b.why)) for (const l of r.links) assert.ok(Math.abs(l.v) < 1e-6, l.id);
  for (const e of Object.values(b.eq)) assert.equal(e, 0);
  for (const k of ['off', 'slow', 'wage', 'pop']) assert.equal(k in n.model, false, k);
});

test('sunucu: bagli ekonomi acikken bos alani doldurmak ve listeye satir eklemek sok degildir; var olan degeri degistirmek soktur', () => {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB' });
  const s = newSessionData({ name: 'Deneme', admin });
  const act = (patch) => applyOp(s, admin, { kind: 'gov:update', id: 'TUR', patch });
  applyOp(s, admin, { kind: 'session:update', patch: { settings: { gameDate: D } } });
  act({ econ: { gdp: 1e12, gdpGrowth: 3, inflation: 20, interestRate: 10, laborForce: 3e7, unemployed: 3e6 }, welfare: { stability: 'moderate' }, baseIncome: 2e10, baseExpense: 1.9e10, model: { on: true } });
  const G = () => s.govs.TUR;
  const v = () => econView(G(), { fx: s.settings.fx, gameDate: D });
  act({ econ: { ...G().econ, interestRate: 20 } }); // sapma: enflasyon 17,5, buyume 1,5 puan duser
  const before = v();
  // bos alanlar: capa o an yazilir
  act({ welfare: { ...G().welfare, rail: 'high', agriculture: 'low', education: 'none' }, econ: { ...G().econ, exports: 2e11, minWage: 10000, foreignOwnership: 30 } });
  const after = v();
  assert.equal(after.card.econ.inflation, before.card.econ.inflation);
  assert.equal(after.card.econ.gdpGrowth, before.card.econ.gdpGrowth);
  assert.ok(near(after.card.econ.exports, 2e11) && after.card.econ.minWage === 10000, 'yazilan deger ekranda aynen');
  assert.equal(G().model.anc.lv['welfare.rail'], 4);
  for (const e of Object.values(after.eq)) assert.equal(e, 0);
  // liste: satir eklemek ortalamayi degistirir ama sok degildir; puan degistirmek soktur
  act({ relations: [{ name: 'A', score: 8 }] });
  act({ relations: [{ name: 'A', score: 8 }, { name: 'B', score: 2 }] });
  assert.ok(near(v().card.econ.exports, 2e11));
  act({ relations: [{ name: 'A', score: 8 }, { name: 'B', score: 6 }] });
  assert.ok(near(v().card.econ.exports, 2e11 * 1.06), 'ortalama +2: ihracat x1,06');
  act({ relations: [{ name: 'A', score: 8 }, { name: 'B', score: 6 }, { name: 'C', score: 1 }] });
  assert.ok(near(v().card.econ.exports, 2e11 * 1.06, 1e-5), 'yeni satir kazanilan farki silmez');
  const g0 = v().card.econ.gdpGrowth; // ihracat artisi buyumeye de gecti (B40: 12 milyar, GSYIH'nin 1,2 puani)
  assert.ok(near(g0, before.card.econ.gdpGrowth + 0.12, 1e-5), `${g0}`);
  act({ welfare: { ...G().welfare, rail: 'low' } });
  assert.ok(near(v().card.econ.gdpGrowth, g0 - 0.4), 'dolu alanin degismesi sapmadir');
  // hicbir sey degistirmeyen yama yazmaz
  assert.equal(act({ baseIncome: G().baseIncome }).readOnly, true);
});

test('normalizeModel: yeni capalar ve endeksler gidis donus ayni; bozuk girdi duser', () => {
  const c = run(put(full(), 'welfare.education', 'low'), addM(D, 3));
  assert.ok(c.model.wage > 1 && c.model.pop > 1 && c.model.slow);
  assert.equal(JSON.stringify(normalizeModel(c.model)), JSON.stringify(c.model));
  assert.deepEqual(normalizeModel({ v: 1, wage: 1, pop: -2, slow: { 'welfare.literacy': 50, x: 1 }, anc: { n: { 'econ.minWage': 'x', zz: 3 }, m: { relations: 12, regions: 2 } } }),
    { v: 1, anc: { m: { regions: 2 } }, price: 1 });
  assert.ok(JSON.stringify(full().model).length < 2500, 'model kart basina birkac KB');
});
