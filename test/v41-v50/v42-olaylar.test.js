// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v42 1: hazir olaylarin motoru. Olcutler (1.4) gercek
// islemlerle (applyOp), sonum, zaman degismezligi, "Yeni denge" ve onizleme. Butun rakamlar komitenin kurgusudur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { country, scene, read, D, addM, addDays, KINDS, LV, army, unit, facility } from '../yardimcilar/v41-ortak.js';
import { econView, modelAnchors, whySum, whyValue, linkPhrase, LINK_BY_ID } from '../../shared/econ-link.js';
import { CRISIS_KINDS, CRISIS_ONCE, crisisKind, normalizeCrises, normalizeStarts, ageCrises, crisisShare, crisisForces, retargetCrises, oilBalance } from '../../shared/crises.js';
import { previewCrises } from '../../shared/crises-plan.js';
import { shockDay } from '../../shared/shocks.js';

const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps * Math.max(1, Math.abs(a), Math.abs(b));
const start = (c, kind, size = 3, targets = ['TUR']) => c.act('gov:crisis', { start: [{ kind, size, targets: crisisKind(kind).scope === 'all' ? [] : targets }] });
const ALL = CRISIS_KINDS.map((k) => k.key);
const LASTING = CRISIS_KINDS.filter((k) => k.half).map((k) => k.key);
const linkOf = (v, key, id) => (v.why[key] ? v.why[key].links.filter((l) => l.id === id).reduce((n, l) => n + l.v, 0) : 0);

// Uretici: buyuk petrol sahasi olan ulke (geliri dengede sayilir)
function producer(kind, id = 'TUR', c = undefined) {
  const x = country(kind, { id, ...(c ? { c } : {}) });
  if (!x.s.layers.length) x.act('layer:create', { layer: { id: 'l_harita', name: 'Harita' } });
  facility(x, 'oil', id, [35, 39], { income: (x.s.govs[id].econ.gdp / 12) * 0.03, upkeep: 0, effects: [{ section: 'welfare', key: 'energyProduction', amount: 1 }] });
  x.act('gov:model', { id, action: 'rebase' });
  return x;
}

test('katalog: 12 tur, iki dilli ad ve tek cumle; kisitli sozcuk yok; her suren turun bagi ve cumlesi var', () => {
  assert.equal(CRISIS_KINDS.length, 12);
  for (const k of CRISIS_KINDS) {
    for (const x of [k.label, k.labelEn, k.desc, k.descEn]) {
      assert.ok(x && !/[\u2013\u2014\u2018\u2019\u201c\u201d]/.test(x) && !/\b(tur|round|faction)\b/i.test(x), x);
    }
    assert.ok(k.half > 0 || CRISIS_ONCE[k.key], k.key);
    if (k.once) assert.equal(CRISIS_ONCE[k.key].length, 3);
  }
  const c = country('middle');
  for (const k of LASTING) {
    start(c, k);
    const v = c.view();
    const hit = Object.values(v.why).flatMap((r) => r.links).find((l) => linkPhrase(l.id, l.d).label === crisisKind(k).label);
    assert.ok(hit && LINK_BY_ID[hit.id].temporary, k);
    c.act('gov:crisis', { end: c.s.settings.crises[0].id });
  }
});

test('normalize: gecersiz tur, agirlik, hedef ve kimlik duser; bozuk hedef listesi butun dunya olmaz; tavanlar', () => {
  const ok = { id: 'cr_aaaaaa', kind: 'oil', size: 2, targets: [], at: D };
  assert.deepEqual(normalizeCrises([ok, ok, { ...ok, id: 'cr_bbbbbb', at: '2026-02-31', x: 1 }]), [ok, { id: 'cr_bbbbbb', kind: 'oil', size: 2, targets: [] }]);
  for (const bad of [{ kind: 'x' }, { size: 4 }, { size: '2' }, { targets: ['tr'] }, { id: '' }, { kind: 'aid', targets: ['TUR'] }, { kind: 'strike' }]) assert.equal(normalizeCrises([{ ...ok, ...bad }]), null, JSON.stringify(bad));
  assert.equal(normalizeCrises([{ ...ok, kind: 'recession', targets: ['TUR'] }])[0].targets.length, 0, 'durgunluk hep butun ulkeler');
  assert.equal(normalizeCrises(Array.from({ length: 80 }, (_, i) => ({ ...ok, id: `cr_${String(i).padStart(6, '0')}` }))).length, 60);
  assert.equal(normalizeStarts(Array.from({ length: 9 }, () => ({ kind: 'oil', size: 1 }))).length, 5);
  assert.equal(normalizeStarts([]), null);
  assert.deepEqual(retargetCrises([{ ...ok, targets: ['TUR', 'SYR'] }, ok], (id) => (id === 'SYR' ? null : id)).map((x) => x.targets), [['TUR'], []]);
  assert.equal(retargetCrises([{ ...ok, targets: ['SYR'] }], () => null), null, 'hedefi kalmayan olay biter, butun dunyaya yayilmaz');
});

test('sonum: yari omur, tarihsiz sonmez, %5 altinda 0; ayni tur ust uste tavanda kalir', () => {
  const c = { id: 'cr_aaaaaa', kind: 'epidemic', size: 3, targets: [], at: D };
  assert.ok(near(crisisShare(c, addDays(D, 120)), 0.5));
  assert.equal(crisisShare({ ...c, at: undefined }, '2030-01-01'), 1);
  assert.equal(crisisShare(c, addDays(D, 120 * 5)), 0);
  assert.equal(crisisShare(c, '2025-01-01'), 1);
  assert.equal(crisisForces([c, { ...c, size: 3 }], shockDay(D)).epidemic, 1);
  assert.ok(near(crisisForces([{ ...c, size: 1 }, { ...c, size: 1 }], shockDay(D)).epidemic, 5 / 9));
  assert.equal(ageCrises([c], addDays(D, 60))[0], c);
  assert.equal(ageCrises([c], '2029-01-01'), null);
  assert.equal(ageCrises([{ ...c, at: undefined }], D)[0].at, D);
});

// Kirilgan ulkenin kasasi zaten bosalir (SPEC-v40): olay borcunu buyutur, iz kalicidir. Derece olcutleri dengeli iki tip icindir.
const STEADY = ['middle', 'rich'];

test('olcut: hafif olay tek basina istikrari dusurmez (orta ve zengin ulke, 12 ay)', () => {
  for (const kind of STEADY) for (const k of ALL) {
    const a = country(kind);
    const b = country(kind);
    start(b, k, 1);
    for (let m = 1; m <= 12; m++) { a.skip(1); b.skip(1); assert.ok(read(b).stab >= read(a).stab, `${kind} ${k} ${m}. ay`); }
  }
});

test('olcut: agir petrol soku orta ulkede enflasyonu 3-10 puan artirir, buyumeyi 1-4 dusurur; agir salgin buyumeyi en az 2; ureticinin neti ters yonde', () => {
  const c = country('middle');
  const was = read(c);
  const r = start(c, 'oil');
  assert.deepEqual(r.data.started.map((x) => [x.kind, x.n]), [['oil', 1]]);
  const now = read(c);
  assert.ok(now.pi - was.pi >= 3 && now.pi - was.pi <= 10, `${now.pi - was.pi}`);
  assert.ok(was.g - now.g >= 1 && was.g - now.g <= 4, `${was.g - now.g}`);
  assert.ok(now.net < was.net - 2 && now.imports > was.imports);
  const v = c.view();
  assert.ok(linkOf(v, 'econ.inflation', 'B72') > 3);
  for (const [k, row] of Object.entries(v.why)) assert.ok(near(whySum(row), whyValue(row), 1e-9), k);
  for (const kind of KINDS) {
    const p = producer(kind);
    const p0 = read(p);
    start(p, 'oil');
    const p1 = read(p);
    assert.ok(p1.net > p0.net + 2 && p1.g > p0.g && p1.exports > p0.exports, kind);
  }
  assert.ok(oilBalance(3, 0) === -1 && oilBalance(5, 0) > 0 && oilBalance(4, 3) > 0.9);
  const e = country('middle');
  start(e, 'epidemic');
  assert.ok(was.g - read(e).g >= 2);
  assert.equal(e.view().card.health.epidemicRisk, 'veryHigh');
  const guarded = country('middle');
  guarded.put('health', { quarantine: 'veryHigh', sanitation: 'veryHigh' });
  guarded.act('gov:model', { id: 'TUR', action: 'rebase' });
  const g0 = read(guarded);
  start(guarded, 'epidemic');
  assert.ok(g0.g - read(guarded).g < (was.g - read(e).g) * 0.7, 'saglik dereceleri hafifletir');
});

test('olcut: her agir olay gorunur bir sey degistirir, bir yilda belirgin soner, 24 ayda dereceler geri gelir; ikinci baslatma tavanda kalir', () => {
  for (const kind of STEADY) for (const k of ALL) {
    const quiet = country(kind);
    const c = country(kind);
    const was = read(c);
    start(c, k);
    const now = read(c);
    const gap = (a, b) => Math.abs(a.g - b.g) + Math.abs(a.pi - b.pi) / 2;
    assert.ok(gap(now, was) > 0.05 || now.budget !== was.budget || now.pop !== was.pop, `${kind} ${k}`);
    const twice = country(kind);
    start(twice, k);
    start(twice, k);
    const two = read(twice);
    assert.ok(Math.abs(two.g - was.g) <= 8 + 1e-9 && Math.abs(two.pi - was.pi) <= 40 + 1e-9, `${kind} ${k} tavan`);
    if (crisisKind(k).half) assert.ok(near(two.g, now.g, 1e-6) && near(two.pi, now.pi, 1e-6), `${kind} ${k}: agir iki kez ayni`);
    quiet.setDate(addM(D, 12));
    c.setDate(addM(D, 12));
    if (crisisKind(k).half && gap(now, was) > 1) assert.ok(gap(read(c), read(quiet)) < gap(now, was) * 0.55, `${kind} ${k}: bir yil`);
    quiet.setDate(addM(D, 24));
    c.setDate(addM(D, 24));
    for (const x of ['stab', 'soc', 'edu']) assert.equal(read(c)[x], read(quiet)[x], `${kind} ${k} ${x}`);
  }
});

test('olcut: enflasyonu bant sinirinda (%25) duran kirilgan ulkede sonen petrol ya da gida olayi istikrari 24. aya kadar asagida tutmaz', () => {
  for (const k of ['oil', 'food']) for (const size of [1, 3]) {
    const [c, quiet] = [country('fragile'), country('fragile')];
    start(c, k, size);
    c.skip(1);
    quiet.skip(1);
    if (k === 'food') assert.ok(read(c).stab < read(quiet).stab, 'olay surerken duser');
    for (const x of [c, quiet]) x.setDate(addM(D, 24));
    const lv = (x) => { const { card } = x.view(); return [card.welfare, card.health]; };
    assert.deepEqual(lv(c), lv(quiet), `${k} ${size}`);
  }
});

test('gizli taban kaymasi yok: olay sonup gittikten sonra oranlar olaysiz ikizle ayni; olay surerken "Yeni denge" ve acilis da iz birakmaz', () => {
  const rates = (c) => { const r = read(c); return [r.g, r.pi, r.un]; };
  const same = (a, b, text) => rates(a).forEach((x, i) => assert.ok(Math.abs(x - rates(b)[i]) < 0.02, `${text} ${i}: ${x} ${rates(b)[i]}`));
  for (const k of LASTING) {
    const quiet = country('middle');
    const c = country('middle');
    const re = country('middle');
    const opened = country('middle');
    for (const x of [c, re, opened]) start(x, k);
    const shown = read(re);
    re.act('gov:model', { id: 'TUR', action: 'rebase' });
    const after = read(re);
    assert.ok(Math.abs(shown.g - after.g) < 0.05 && Math.abs(shown.pi - after.pi) < 0.05 && Math.abs(shown.net - after.net) < 0.3, `${k}: yeni denge ekrani oynatmaz`);
    opened.act('gov:model', { id: 'TUR', action: 'off' });
    opened.act('gov:model', { id: 'TUR', action: 'on' });
    for (const x of [quiet, c, re, opened]) x.setDate(addM(D, 60));
    assert.equal(c.s.settings.crises, undefined, `${k}: listeden dustu`);
    for (const [x, name] of [[c, 'sonmus'], [re, 'yeni denge'], [opened, 'acilis']]) { same(x, quiet, `${k} ${name}`); assert.equal(read(x).stab, read(quiet).stab, `${k} ${name}`); }
  }
  // capalar olaysiz halden
  const c = country('middle');
  const before = modelAnchors({ ...c.s.govs.TUR, id: 'TUR' }, c.ctx());
  start(c, 'oil');
  assert.deepEqual(modelAnchors({ ...c.s.govs.TUR, id: 'TUR' }, c.ctx()), before);
});

test('"Yeni denge": suren olayin dusurdugu derece tabana yazilmaz, olay sonunce geri gelir', () => {
  const c = country('middle');
  start(c, 'strike');
  c.skip(1);
  assert.equal(read(c).stab, 2);
  c.act('gov:model', { id: 'TUR', action: 'rebase' });
  assert.equal(read(c).stab, 2, 'ekran ayni');
  assert.equal(c.s.govs.TUR.welfare.stability, 'moderate', 'taban ayni');
  c.skip(3);
  assert.equal(read(c).stab, 3);
});

test('olay surerken yazilan alan: ilk kez dolan deger olaysiz denge sayilir, olay ustune biner ve sonunce gider', () => {
  const c = country('middle');
  const { inflation: _i, ...econ } = c.s.govs.TUR.econ; // eslint-disable-line no-unused-vars
  c.top({ econ });
  start(c, 'oil');
  c.put('econ', { inflation: 20 });
  const v = c.view();
  assert.ok(near(v.card.econ.inflation, 20 + linkOf(v, 'econ.inflation', 'B72'), 1e-6));
  c.act('gov:crisis', { end: c.s.settings.crises[0].id });
  assert.ok(near(read(c).pi, 20, 1e-6));
});

// ---------------------------------------------------------------- zaman

const norm = (c) => Object.fromEntries(Object.entries(c.s.govs).map(([id, g]) => {
  const x = structuredClone(g);
  for (const k of ['updatedAt', 'settleCarry', 'prev', 'ledger']) delete x[k];
  if (x.model) delete x.model.last;
  return [id, x];
}));
function same(a, b, path = '') {
  for (const k of new Set([...Object.keys(a || {}), ...Object.keys(b || {})])) {
    const [x, y] = [a[k], b[k]];
    if (x && typeof x === 'object') { same(x, y || {}, `${path}${k}.`); continue; }
    if (typeof x === 'number' && typeof y === 'number') {
      // v41 zaman testiyle ayni tolerans; kasadaki fark 12 haneye yuvarlanan fiyat endeksinden gelir: olcusu ulkenin GSYIH'si (SPEC-v46 Y2 kasayi kucultuyor)
      const tol = k === 'budget' ? Math.max(3, 1e-9 * Math.max(Math.abs(x), a.gdp)) : /population|laborForce|employed|unemployed|subsistence|dependents/.test(k) ? 400 : 1e-6 * Math.max(1, Math.abs(x));
      assert.ok(Math.abs(x - y) <= tol, `${path}${k}: ${x} | ${y}`);
    } else assert.equal(x, y, `${path}${k}`);
  }
}

test('zaman: 365 kez +1 gun = 12 kez +1 ay = bir kez +12 ay; 24 kez +1 ay = +24 ay (butun olaylar, ay ortasinda ve ust uste)', () => {
  const build = () => {
    const c = scene('2026-03-15');
    for (const [id, kind, cur, perUsd] of [['TUR', 'middle', 'TRY', 40], ['SYR', 'fragile', 'SYP', 12000], ['GRC', 'rich', 'EUR', 0.9], ['IRQ', 'fragile', 'IQD', 1300]]) country(kind, { c, id, cur, perUsd });
    unit(c, army(c, 'TUR'), 60000);
    facility(c, 'oil', 'IRQ', [44, 33], { income: (c.s.govs.IRQ.econ.gdp / 12) * 0.02 });
    c.act('gov:crisis', { start: [{ kind: 'oil', size: 3, targets: [] }, { kind: 'strike', size: 3, targets: ['GRC'] }, { kind: 'coup', size: 3, targets: ['TUR'] }, { kind: 'currency', size: 2, targets: ['SYR'] }, { kind: 'exodus', size: 3, targets: ['SYR'] }] });
    c.act('gov:crisis', { start: [{ kind: 'epidemic', size: 2, targets: ['TUR', 'IRQ'] }, { kind: 'food', size: 3, targets: [] }, { kind: 'disaster', size: 3, targets: ['IRQ'] }, { kind: 'route', size: 3, targets: ['TUR'] }, { kind: 'epidemic', size: 1, targets: ['TUR'] }] });
    c.act('gov:crisis', { start: [{ kind: 'boom', size: 1, targets: ['GRC'] }, { kind: 'recession', size: 2, targets: [] }, { kind: 'aid', size: 2, targets: ['SYR'] }] });
    assert.equal(c.s.settings.crises.length, 9);
    return c;
  };
  const [one, months, days] = [build(), build(), build()];
  one.setDate('2027-03-15');
  for (let i = 1; i <= 12; i++) months.setDate(addM('2026-03-15', i));
  for (let i = 1; i <= 365; i++) days.setDate(addDays('2026-03-15', i));
  same(norm(one), norm(months));
  same(norm(one), norm(days));
  const ids = (c) => (c.s.settings.crises || []).map((x) => [x.kind, x.at]);
  assert.deepEqual(ids(one), ids(months));
  assert.deepEqual(ids(one), ids(days));
  assert.ok(ids(one).length > 0 && ids(one).length < 9, 'grev coktan bitti');
  assert.deepEqual(one.s.settings.fx, days.s.settings.fx);
  one.setDate('2028-03-15');
  for (let i = 13; i <= 24; i++) months.setDate(addM('2026-03-15', i));
  same(norm(one), norm(months));
});

test('sonerken dereceler basamak basamak geri gelir: liman -3, -2, -1, 0; tarih ozetinde yazar', () => {
  const c = country('rich');
  start(c, 'route');
  const seen = [];
  for (let i = 0; i < 12; i++) { const x = LV.indexOf(c.view().card.welfare.portAccess); if (x !== seen.at(-1)) seen.push(x); c.skip(1); }
  assert.deepEqual(seen, [1, 2, 3, 4]);
  const d = country('rich');
  start(d, 'epidemic');
  d.skip(6);
  assert.ok(d.s.govs.TUR.model.last.d['health.epidemicRisk'], 'ozet');
});

test('kararlilik: butun olaylar agir ve birlikte 24 ay; hicbir deger sonsuz degil, buyume ve enflasyon paylari tavanda, dereceler -2..+2', () => {
  for (const kind of KINDS) {
    const c = country(kind);
    for (const part of [ALL.slice(0, 5), ALL.slice(5, 10), ALL.slice(10)]) c.act('gov:crisis', { start: part.map((k) => ({ kind: k, size: 3, targets: k === 'recession' ? [] : ['TUR'] })) });
    const base = c.s.govs.TUR.econ;
    for (let m = 0; m < 24; m++) {
      const r = read(c);
      for (const [k, x] of Object.entries(r)) assert.ok(x === undefined || Number.isFinite(x), `${kind} ${m} ${k}`);
      assert.ok(Math.abs(r.g - base.gdpGrowth) <= 8 + 1e-9 && Math.abs(r.pi - base.inflation) <= 40 + 1e-9);
      for (const o of Object.values(c.s.govs.TUR.model.off || {})) assert.ok(Math.abs(o) <= 2);
      c.skip(1);
    }
  }
});

test('etki ayari olayi olceklemez; bagli ekonomisi kapali kartta suren olay sayi oynatmaz', () => {
  const a = country('middle');
  const b = country('middle');
  b.act('session:balance', { patch: { economyImpact: 0 } });
  for (const c of [a, b]) start(c, 'oil');
  assert.ok(near(read(a).pi, read(b).pi) && near(read(a).g, read(b).g));
  const c = country('middle');
  country('rich', { c, id: 'GRC', cur: 'EUR', perUsd: 0.9 });
  c.act('gov:model', { id: 'TUR', action: 'off' });
  const was = JSON.stringify(c.view().card);
  c.act('gov:crisis', { start: [{ kind: 'oil', size: 3, targets: [] }] });
  assert.equal(JSON.stringify(c.view().card), was);
  assert.throws(() => start(c, 'strike'), /bağlı ekonomi kapalı/);
});

test('onizleme: yazmaz; sonrasi gercek sonucla ayni; en cok etkilenen once; ayni paranin otekisi de listede; istemci durumuyla ayni', () => {
  const c = country('middle');
  country('fragile', { c, id: 'SYR' }); // ayni para: TRY
  country('rich', { c, id: 'GRC', cur: 'EUR', perUsd: 0.9 });
  const before = JSON.stringify(c.s);
  const starts = [{ kind: 'oil', size: 3, targets: [] }, { kind: 'currency', size: 2, targets: ['TUR'] }, { kind: 'aid', size: 3, targets: ['GRC'] }, { kind: 'strike', size: 3, targets: ['TUR'] }];
  const { rows, plan } = previewCrises(c.s, starts);
  assert.equal(JSON.stringify(c.s), before);
  assert.deepEqual(rows.map((r) => r.id).sort(), ['GRC', 'SYR', 'TUR']);
  assert.equal(rows[0].id, 'TUR');
  assert.equal(rows.at(-1).id, 'GRC');
  assert.deepEqual(plan.codes, ['TRY']);
  assert.ok(rows.find((r) => r.id === 'GRC').cash > 0);
  const { settings, ...rest } = c.s;
  const client = previewCrises({ ...rest, session: { settings } }, starts);
  assert.deepEqual(client.rows, rows);
  const was = Object.fromEntries(rows.map((r) => [r.id, read(c, r.id)]));
  c.act('gov:crisis', { start: starts });
  for (const r of rows) {
    const now = read(c, r.id);
    assert.ok(near(r.before.inflation, was[r.id].pi) && near(r.after.inflation, now.pi) && near(r.after.growth, now.g) && near(r.after.net, now.netAbs, 1e-6), r.id);
  }
  const tur = rows[0];
  assert.ok(tur.after.stability < tur.before.stability, 'istikrarin varacagi derece');
  c.skip(2);
  assert.ok(read(c).stab <= was.TUR.stab - 1);
});

test('onizlemedeki istikrar gelecek iki ayin en uzak derecesidir: kasasi eriyen kirilgan ulkede afet ve v41 oncesi kartta salgin da gorunur', () => {
  const lowest = (kind, k, size, change = null) => {
    const [c, quiet] = [country(kind), country(kind)];
    if (change) for (const x of [c, quiet]) change(x);
    const { before, after } = previewCrises(c.s, [{ kind: k, size, targets: ['TUR'] }]).rows[0];
    start(c, k, size);
    let far = 0;
    for (let m = 0; m < 2; m++) { c.skip(1); quiet.skip(1); const d = read(c).stab - read(quiet).stab; if (Math.abs(d) > Math.abs(far)) far = d; }
    return [after.stability - before.stability, far];
  };
  for (const [kind, k, size] of [['fragile', 'disaster', 3], ['fragile', 'disaster', 1], ['middle', 'coup', 3], ['middle', 'strike', 3], ['rich', 'currency', 2], ['rich', 'oil', 3]]) {
    const [shown, real] = lowest(kind, k, size);
    assert.equal(shown, real, `${kind} ${k} ${size}`);
  }
  assert.ok(lowest('fragile', 'disaster', 3)[0] < 0);
  const old = (c) => { const { army: _a, ...anc } = c.s.govs.TUR.model.anc; c.s.govs = { TUR: { ...c.s.govs.TUR, model: { ...c.s.govs.TUR.model, anc } } }; }; // eslint-disable-line no-unused-vars
  assert.deepEqual(lowest('middle', 'epidemic', 3, old), [-1, -1]);
  // tarihsiz komitede zaman yoktur: kurallarin bugunku hedefi yazilir
  const c = country('middle');
  c.setDate(null);
  assert.equal(previewCrises(c.s, [{ kind: 'strike', size: 3, targets: ['TUR'] }]).rows[0].after.stability, 2);
});

test('brief gorunum (oteki izleyici) ayni etkin degerleri verir', () => {
  const c = country('middle');
  for (const k of ['food', 'route', 'epidemic', 'disaster', 'coup']) start(c, k);
  const ctx = c.ctx();
  const card = { ...c.s.govs.TUR, id: 'TUR' };
  assert.deepEqual(econView(card, { ...ctx, brief: true }).card, econView(card, ctx).card);
});
