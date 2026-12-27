// Nomos: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi. SPEC-v36 asama 1A, saf cekirdek: shared/effects.js (hedef
// alanlar, normalize, durum carpani, etkin deger ve dokum), shared/economy.js (facilityCondition, net, yeni turler, hazir etkiler, glif
// eslemesi, tutar dugmeleri) ve public/js/gov-model.js'in etkin kartla ozeti. Rakamlar komitenin kurgusal senaryosudur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import {
  EFFECT_FIELDS, EFFECTS_MAX, normalizeEffects, effectFactor, effectsIndex, applyEffects, explainForViewer, facilityCondition as fcEffects,
  sameEffects,
} from '../../shared/effects.js';
import {
  ECONOMY_KINDS, ECONOMY_KIND_KEYS, EFFECT_PRESETS, GLYPH_KINDS, AMOUNT_PRESETS, normalizeEconomy, facilityCondition, facilityNet, ownerMonthly,
  pending, presetEffects, effectsForKindChange, kindForGlyph, amountPresets,
} from '../../shared/economy.js';
import { GOV_FIELDS, LEVEL_KEYS, computed } from '../../shared/gov.js';
import { normalizeItem } from '../../shared/schema.js';

// public/js modulleri '/shared/...' yolunu kullanir (tarayici): testte depo kokune cozulur
const ROOT = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});
globalThis.localStorage = globalThis.localStorage || (() => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } }; })();

const W = (key, amount) => ({ section: 'welfare', key, amount });
const fac = (id, economy, status) => ({ id, type: 'marker', ...(status ? { status } : {}), economy: { kind: 'institution', owner: 'BWA', ...economy } });
const stab = (card, items) => applyEffects(card, effectsIndex(items).get('BWA'));

// ---------------------------------------------------------------- hedef alanlar

test('EFFECT_FIELDS: welfare ve health bolumlerinin butun derece alanlari ve SPEC 2.1 sayi alanlari; kasa, borc ve tavan yok', () => {
  const levels = (sec) => GOV_FIELDS[sec].filter((f) => f.type === 'level').map((f) => `${sec}.${f.key}`);
  const want = [...levels('welfare'), ...levels('health')];
  assert.equal(want.length, 30, '21 + 9 derece alani');
  const got = [...EFFECT_FIELDS.values()].filter((f) => f.type === 'level').map((f) => `${f.section}.${f.key}`);
  assert.deepEqual(got.sort(), want.sort(), 'shared/gov.js ile ayni derece alanlari');
  const nums = ['econ.gdp', 'econ.exports', 'econ.imports', 'econ.unemployed', 'econ.employed', 'econ.gdpGrowth', 'econ.inflation',
    'econ.employmentRate', 'welfare.literacy', 'health.infantMortality', 'health.doctors', 'health.hospitals'];
  for (const k of nums) assert.ok(EFFECT_FIELDS.has(k), k);
  assert.equal(EFFECT_FIELDS.size, 30 + nums.length);
  for (const k of ['econ.budget', 'econ.debt', 'econ.debtLimit', 'econ.debtDue', 'econ.population', 'econ.tariff', 'econ.ownership', 'people.age0to14']) {
    assert.equal(EFFECT_FIELDS.has(k), false, `${k} hedef olamaz`);
  }
  // alan turleri katalogla ayni
  for (const f of EFFECT_FIELDS.values()) {
    const g = GOV_FIELDS[f.section].find((x) => x.key === f.key);
    assert.ok(g, `${f.section}.${f.key}`);
    assert.equal(g.type, f.type, `${f.section}.${f.key} turu`);
  }
  assert.equal(EFFECTS_MAX, 8);
  assert.deepEqual(LEVEL_KEYS, ['none', 'inadequate', 'low', 'moderate', 'high', 'veryHigh']);
});

test('normalizeEffects: dizi degilse ya da bossa null; en cok 8; ayni hedefte ilki; 0, gecersiz hedef ve sinir disi duser; kisi yuvarlanir', () => {
  for (const bad of [undefined, null, 'x', {}, [], [null], [{ section: 'econ', key: 'budget', amount: 5 }]]) assert.equal(normalizeEffects(bad), null);
  assert.deepEqual(normalizeEffects([W('stability', 1), W('stability', -2), { section: 'welfare', key: 'stability', amount: 0 }]), [W('stability', 1)]);
  assert.deepEqual(normalizeEffects([W('stability', 0), W('stability', -1)]), [W('stability', -1)], '0 olan satir duser, sonraki ayni hedef girer');
  assert.equal(normalizeEffects([W('stability', 4)]), null, 'derece -3..+3');
  assert.equal(normalizeEffects([W('stability', 1.5)]), null, 'derece tam sayi');
  assert.deepEqual(normalizeEffects([W('stability', -3)]), [W('stability', -3)]);
  assert.deepEqual(normalizeEffects([{ section: 'econ', key: 'unemployed', amount: -2000.4, extra: 1 }]), [{ section: 'econ', key: 'unemployed', amount: -2000 }]);
  assert.equal(normalizeEffects([{ section: 'econ', key: 'inflation', amount: 101 }]), null, 'puan |x| <= 100');
  assert.deepEqual(normalizeEffects([{ section: 'econ', key: 'inflation', amount: -100 }]), [{ section: 'econ', key: 'inflation', amount: -100 }]);
  assert.equal(normalizeEffects([{ section: 'econ', key: 'gdp', amount: 1e15 }]), null, 'para |x| < 1e15');
  assert.equal(normalizeEffects([{ section: 'econ', key: 'gdp', amount: NaN }]), null);
  assert.equal(normalizeEffects([{ section: 'econ', key: 'gdp', amount: '5' }]), null);
  const many = GOV_FIELDS.welfare.filter((f) => f.type === 'level').map((f) => W(f.key, 1));
  assert.equal(normalizeEffects(many).length, 8);
  assert.deepEqual(normalizeEffects(many).map((x) => x.key), many.slice(0, 8).map((x) => x.key));
  assert.ok(sameEffects(null, []));
  assert.ok(!sameEffects([W('stability', 1)], [W('stability', 2)]));
});

test('normalizeEconomy: effects normalize edilir, bossa alan yazilmaz; eski tesis bayt bayt ayni; yeni turler gecer', () => {
  const old = { kind: 'mine', owner: 'BWA', income: 5, upkeep: 2, state: 'damaged', note: 'n' };
  assert.equal(JSON.stringify(normalizeEconomy(old)), JSON.stringify(old));
  assert.equal('effects' in normalizeEconomy({ ...old, effects: [] }), false);
  assert.equal('effects' in normalizeEconomy({ ...old, effects: [W('stability', 0)] }), false);
  assert.deepEqual(normalizeEconomy({ ...old, effects: [W('stability', 1), { bozuk: true }] }).effects, [W('stability', 1)]);
  for (const k of ['unrest', 'smuggling', 'pollution', 'health', 'security']) assert.equal(normalizeEconomy({ kind: k }).kind, k);
  // ikonda (normalizeItem) da: yalniz etkili, gelirsiz tesis
  const it = normalizeItem({ id: 'i_aaaa000001', type: 'marker', layerId: 'l_1', geometry: { type: 'Point', coordinates: [25, -22] },
    economy: { kind: 'unrest', owner: 'BWA', effects: [W('stability', -1)] } }, { layerIds: new Set(['l_1']) });
  assert.deepEqual(it.economy, { kind: 'unrest', owner: 'BWA', effects: [W('stability', -1)] });
});

// ---------------------------------------------------------------- durum carpani

test('facilityCondition (SPEC 2.2): status ve economy.state kotusu; etki ve gelir carpani; economy.js ile effects.js ayni islev', () => {
  assert.equal(facilityCondition, fcEffects);
  const c = (status, state) => facilityCondition({ status, economy: { kind: 'mine', ...(state ? { state } : {}) } });
  assert.equal(c(undefined), 'ok');
  for (const s of ['active', 'unverified', 'disorganized']) assert.equal(c(s), 'ok', s);
  assert.equal(c('damaged'), 'damaged');
  assert.equal(c('active', 'damaged'), 'damaged', 'eski economy.state');
  assert.equal(c('active', 'closed'), 'closed');
  assert.equal(c('damaged', 'closed'), 'closed', 'kotusu');
  assert.equal(c('destroyed'), 'destroyed');
  assert.equal(c('destroyed', 'closed'), 'destroyed');
  assert.equal(c('planned', 'damaged'), 'planned');
  assert.equal(facilityCondition({ economy: { kind: 'mine', state: 'destroyed' } }), 'destroyed', 'delege kopyasindaki turetilmis durum');
  const f = (status, state) => effectFactor({ status, economy: { kind: 'mine', ...(state ? { state } : {}) } });
  assert.deepEqual([f(), f('damaged'), f('destroyed'), f('planned'), f('active', 'closed')], [1, 0.5, 0, 0, 0]);
});

test('facilityNet, ownerMonthly, pending (SPEC 7.3): hasarli gelir yarim, gider tam; imha, planlanan ve kapalida gelir ve gider 0', () => {
  const e = { kind: 'mine', owner: 'BWA', income: 1000, upkeep: 100 };
  assert.equal(facilityNet({ economy: e }), 900);
  assert.equal(facilityNet({ economy: e, status: 'damaged' }), 400);
  assert.equal(facilityNet({ economy: { ...e, state: 'damaged' } }), 400);
  for (const status of ['destroyed', 'planned']) assert.equal(facilityNet({ economy: e, status }), 0, status);
  assert.equal(facilityNet({ economy: { ...e, state: 'closed' } }), 0);
  assert.equal(facilityNet({ economy: e, status: 'unverified' }), 900);
  const state = {
    govs: { BWA: { id: 'BWA', baseIncome: 50, settledThrough: '2027-01-31' } },
    items: [
      { id: 'a', type: 'marker', economy: e },
      { id: 'b', type: 'marker', status: 'damaged', economy: e },
      { id: 'c', type: 'marker', status: 'destroyed', economy: e },
      { id: 'd', type: 'marker', status: 'planned', economy: e },
    ],
  };
  assert.equal(ownerMonthly(state, 'BWA'), 50 + 900 + 400);
  assert.equal(pending(state, 'BWA', '2027-02-28').amount, 1350, 'tam subat ayi');
});

// ---------------------------------------------------------------- etkin deger (SPEC 2.3, 7.1)

test('applyEffects (SPEC 7.1): kamu kurumu +1 calisiyor Yuksek, hasarli Orta (+0,5), imha ve silinince Orta; isyan -1 tersi', () => {
  const card = { id: 'BWA', welfare: { stability: 'moderate' } };
  const v = (items) => stab(card, items).card.welfare.stability;
  assert.equal(v([fac('k', { effects: [W('stability', 1)] })]), 'high');
  const half = stab(card, [fac('k', { effects: [W('stability', 1)] }, 'damaged')]);
  assert.equal(half.card.welfare.stability, 'moderate');
  assert.equal(half.explain['welfare.stability'].sum, 0.5);
  assert.deepEqual(half.explain['welfare.stability'].parts, [{ id: 'k', amount: 1, factor: 0.5 }]);
  assert.equal(v([fac('k', { effects: [W('stability', 1)] }, 'destroyed')]), 'moderate');
  assert.equal(v([]), 'moderate', 'silinince');
  assert.equal(v([fac('r', { kind: 'unrest', effects: [W('stability', -1)] })]), 'low');
  assert.equal(v([fac('r', { kind: 'unrest', effects: [W('stability', -1)] }, 'damaged')]), 'moderate', '-0,5 sifira dogru kesilir');
  assert.equal(v([fac('r', { kind: 'unrest', effects: [W('stability', -1)] }, 'destroyed')]), 'moderate');
  // iki yarim bir basamak eder
  assert.equal(v([fac('a', { effects: [W('stability', 1)] }, 'damaged'), fac('b', { effects: [W('stability', 1)] }, 'damaged')]), 'high');
  // taban kart degismez, etki yoksa ayni nesne
  assert.equal(card.welfare.stability, 'moderate');
  assert.equal(stab(card, []).card, card);
});

test('applyEffects: kirpma; sayi alani taban + toplam; kisi yuvarlanir; taban yok ya da metinse deger uydurulmaz', () => {
  const top = stab({ welfare: { stability: 'veryHigh' } }, [fac('k', { effects: [W('stability', 3)] })]);
  assert.equal(top.card.welfare.stability, 'veryHigh');
  assert.equal(stab({ welfare: { stability: 'inadequate' } }, [fac('k', { effects: [W('stability', -3)] })]).card.welfare.stability, 'none');
  const card = { econ: { unemployed: 1000, inflation: 12.1, gdp: 'yaklasik 5 Mr', laborForce: 10000 }, welfare: { literacy: 99 } };
  const items = [fac('k', { effects: [
    { section: 'econ', key: 'unemployed', amount: -2001 }, { section: 'econ', key: 'inflation', amount: 0.2 },
    { section: 'econ', key: 'gdp', amount: 5e6 }, { section: 'welfare', key: 'literacy', amount: 5 }, { section: 'econ', key: 'employed', amount: 7 },
  ] }, 'damaged')];
  const { card: eff, explain } = stab(card, items);
  assert.equal(eff.econ.unemployed, 0, '1000 - 1000,5 alt sinira kirpilir');
  assert.equal(eff.econ.inflation, 12.2, 'kayan nokta gurultusu yok');
  assert.equal(eff.welfare.literacy, 100, '0..100');
  assert.equal(eff.econ.gdp, 'yaklasik 5 Mr', 'metin taban degismez');
  assert.equal(explain['econ.gdp'].applied, false);
  assert.equal(explain['econ.gdp'].reason, 'textBase');
  assert.equal(explain['econ.employed'].reason, 'noBase');
  assert.equal('employed' in eff.econ, false, 'taban yoksa deger uydurulmaz');
  assert.equal(computed(eff).unemploymentRate, 0, 'hesaplanan oran etkin kartla');
  const lvl = stab({ welfare: {} }, [fac('k', { effects: [W('stability', 1)] })]);
  assert.equal(lvl.explain['welfare.stability'].reason, 'noBase');
  assert.equal('stability' in lvl.card.welfare, false);
  assert.equal(card.econ.unemployed, 1000, 'girdi degismez');
});

test('effectsIndex: yalniz isaret ikonunun ham economy alani; sahipsiz ve economyView (delege kopyasi) sayilmaz', () => {
  const idx = effectsIndex([
    fac('a', { effects: [W('stability', 1)] }),
    { id: 'b', type: 'polygon', economy: { kind: 'mine', owner: 'BWA', effects: [W('stability', 1)] } },
    { id: 'c', type: 'marker', economy: { kind: 'mine', effects: [W('stability', 1)] } },
    { id: 'd', type: 'marker', economyView: { kind: 'mine', owner: 'BWA', effects: [W('stability', 1)] } },
    { id: 'e', type: 'marker', economy: { kind: 'mine', owner: 'ZAF', effects: [W('mining', 2)] }, status: 'damaged' },
  ]);
  assert.deepEqual([...idx.keys()], ['BWA', 'ZAF']);
  assert.deepEqual(idx.get('BWA'), [{ id: 'a', section: 'welfare', key: 'stability', amount: 1, factor: 1 }]);
  assert.deepEqual(idx.get('ZAF'), [{ id: 'e', section: 'welfare', key: 'mining', amount: 2, factor: 0.5 }]);
});

test('explainForViewer: gorunmeyen ikonlarin payi tek other; kimlik yok; yalniz gizli ve etkisiz katkili alan hic yazilmaz', () => {
  const card = { welfare: { stability: 'moderate', corruption: 'low' } };
  const items = [
    fac('acik', { effects: [W('stability', 1)] }),
    fac('gizli', { kind: 'unrest', effects: [W('stability', -1), W('corruption', 1)] }, 'damaged'),
    fac('olu', { kind: 'unrest', effects: [{ section: 'health', key: 'housing', amount: -1 }] }, 'destroyed'),
  ];
  const { explain } = stab({ ...card, health: { housing: 'low' } }, items);
  const out = explainForViewer(explain, (id) => id === 'acik');
  assert.deepEqual(out['welfare.stability'].parts, [{ id: 'acik', amount: 1, factor: 1 }]);
  assert.equal(out['welfare.stability'].other, -0.5);
  assert.deepEqual(out['welfare.corruption'].parts, []);
  assert.equal(out['welfare.corruption'].other, 0.5);
  assert.equal('health.housing' in out, false, 'gizli ve etkisiz katki sizmaz');
  assert.doesNotMatch(JSON.stringify(out), /gizli|olu/);
  assert.deepEqual(explainForViewer(explain, undefined)['welfare.stability'].parts, [], 'canSeeItem yoksa hic ad yok');
});

// ---------------------------------------------------------------- turler, hazir etkiler, glifler, tutarlar (SPEC 2.4)

test('ECONOMY_KINDS: eski 14 tur ve sira ayni, bes yeni tur sonda; hazir etkiler SPEC 2.4 tablosu; glifler icons.js\'te var', () => {
  assert.deepEqual(ECONOMY_KIND_KEYS, ['mine', 'oil', 'gas', 'refinery', 'power', 'factory', 'port', 'farm', 'bank', 'market', 'telecom', 'water',
    'institution', 'custom', 'unrest', 'smuggling', 'pollution', 'health', 'security', 'blockade']); // blockade: SPEC-v41 4.7
  const p = (k) => (EFFECT_PRESETS[k] || []).map((e) => `${e.section}.${e.key}${e.amount > 0 ? '+' : ''}${e.amount}`).join(' ');
  assert.equal(p('mine'), 'welfare.mining+1');
  assert.equal(p('oil'), 'welfare.energyProduction+1');
  assert.equal(p('gas'), 'welfare.energyProduction+1');
  assert.equal(p('refinery'), 'welfare.manufacturing+1');
  assert.equal(p('factory'), 'welfare.manufacturing+1');
  assert.equal(p('power'), 'welfare.energyProduction+1 welfare.energyDistribution+1');
  assert.equal(p('port'), 'welfare.portAccess+1');
  assert.equal(p('farm'), 'welfare.agriculture+1 health.famineRisk-1');
  assert.equal(p('telecom'), 'welfare.communications+1');
  assert.equal(p('water'), 'welfare.water+1 health.cleanWater+1');
  assert.equal(p('institution'), 'welfare.stability+1');
  for (const k of ['bank', 'market', 'custom']) assert.equal(p(k), '', k);
  assert.equal(p('unrest'), 'welfare.stability-1 welfare.governmentControl-1');
  assert.equal(p('smuggling'), 'welfare.drugTrafficking+1 welfare.corruption+1');
  assert.equal(p('pollution'), 'health.sanitation-1 health.cleanWater-1');
  assert.equal(p('health'), 'health.epidemicRisk-1 health.quarantine+1');
  assert.equal(p('security'), 'welfare.borderSecurity+1');
  assert.equal(p('blockade'), 'welfare.portAccess-2');
  for (const k of ECONOMY_KINDS) {
    assert.ok(Object.isFrozen(k) && Object.isFrozen(k.effects), `${k.key} dondurulmus`);
    assert.deepEqual(normalizeEffects(k.effects) || [], [...k.effects], `${k.key} hazir etkisi gecerli`);
    assert.ok(k.label && k.labelEn, k.key);
  }
  const labels = Object.fromEntries(ECONOMY_KINDS.map((k) => [k.key, `${k.label} / ${k.labelEn}`]));
  assert.equal(labels.unrest, 'Huzursuzluk odağı / Unrest hotspot');
  assert.equal(labels.smuggling, 'Kaçakçılık ağı / Smuggling network');
  assert.equal(labels.pollution, 'Kirlilik kaynağı / Pollution source');
  assert.equal(labels.health, 'Sağlık kurumu / Health facility');
  assert.equal(labels.security, 'Güvenlik kurumu / Security post');
  const icons = fs.readFileSync(new URL('../../public/js/icons.js', import.meta.url), 'utf8');
  const glyphs = [...ECONOMY_KINDS.map((k) => k.glyph).filter(Boolean), ...Object.keys(GLYPH_KINDS)];
  for (const g of glyphs) assert.ok(icons.includes(`Z('${g.slice(3)}'`), `${g} icons.js'te var`);
  for (const v of Object.values(GLYPH_KINDS)) assert.ok(ECONOMY_KIND_KEYS.includes(v));
});

test('kindForGlyph: tur glifi ve ek esleme; bilinmeyen bos', () => {
  assert.equal(kindForGlyph('zm:mine_site'), 'mine');
  assert.equal(kindForGlyph('zm:riot'), 'unrest');
  assert.equal(kindForGlyph('zm:protest'), 'unrest');
  assert.equal(kindForGlyph('zm:nuclear'), 'power');
  assert.equal(kindForGlyph('zm:wind_farm'), 'power');
  assert.equal(kindForGlyph('zm:pipeline'), 'gas');
  assert.equal(kindForGlyph('zm:tv_station'), 'telecom');
  assert.equal(kindForGlyph('zm:parliament'), 'institution');
  assert.equal(kindForGlyph('zm:field_hospital'), 'health');
  assert.equal(kindForGlyph('zm:checkpoint'), 'security');
  assert.equal(kindForGlyph('zm:border_post'), 'security');
  for (const g of ['', 'zm:yok', null, 5, 'toString', 'zm:toString']) assert.equal(kindForGlyph(g), '');
});

test('presetEffects ve effectsForKindChange: dokunulmamis hazir liste yeni turunkine doner; elle degistirilmis korunur', () => {
  assert.deepEqual(presetEffects('institution'), [W('stability', 1)]);
  assert.equal(presetEffects('bank'), null);
  assert.equal(presetEffects('yok'), null);
  const p = presetEffects('mine');
  p[0].amount = 3;
  assert.equal(EFFECT_PRESETS.mine[0].amount, 1, 'kopya verir, hazir liste degismez');
  assert.deepEqual(effectsForKindChange([W('mining', 1)], 'mine', 'unrest'), presetEffects('unrest'));
  assert.deepEqual(effectsForKindChange(null, 'bank', 'mine'), [W('mining', 1)], 'bos hazir liste de dokunulmamis sayilir');
  assert.equal(effectsForKindChange([W('mining', 1)], 'mine', 'bank'), null);
  const own = [W('mining', 2)];
  assert.deepEqual(effectsForKindChange(own, 'mine', 'unrest'), own, 'elle degistirilmis korunur');
  assert.notEqual(effectsForKindChange(own, 'mine', 'unrest'), own, 'yeni dizi');
  assert.deepEqual(effectsForKindChange([], 'mine', 'unrest'), null, 'elle bosaltilmis liste bos kalir');
});

test('amountPresets: GSYIH varsa aylik GSYIHnin binde 2 / %1 / %3, yoksa taban gelirin %2 / %10 / %30; ikisi de yoksa null; kurum gideri doldurur', () => {
  assert.deepEqual(AMOUNT_PRESETS.sizes, ['small', 'medium', 'large']);
  assert.deepEqual(amountPresets({ econ: { gdp: 12e9 } }, 'mine'), { field: 'income', small: 2e6, medium: 1e7, large: 3e7 });
  assert.deepEqual(amountPresets({ econ: { gdp: 12e9 } }, 'institution').field, 'upkeep');
  for (const k of ['health', 'security']) assert.equal(amountPresets({ econ: { gdp: 12e9 } }, k).field, 'upkeep');
  assert.deepEqual(amountPresets({ baseIncome: 1000 }, 'port'), { field: 'income', small: 20, medium: 100, large: 300 });
  assert.deepEqual(amountPresets({ econ: { gdp: '18 Mr' }, baseIncome: 1000 }, 'port').medium, 100, 'metin GSYIH sayilmaz');
  assert.equal(amountPresets({ econ: { gdp: 18.37e9 } }, 'mine').medium, 15300000, 'uc anlamli basamak');
  for (const c of [null, {}, { econ: { gdp: 0 } }, { baseIncome: -5 }, { econ: { gdp: 'x' } }]) assert.equal(amountPresets(c, 'mine'), null);
});

// ---------------------------------------------------------------- istemci modeli (public/js/gov-model.js, en kucuk degisiklik)

test('gov-model: viewMonthly ve facilityRows ikonun durumunu tasir; summaryOf etkin kartla (ham durumda), delege durumunda ikinci kez etkilemez', async () => {
  const M = await import('../../public/js/gov-model.js');
  const e = { kind: 'mine', owner: 'BWA', income: 1000 };
  const view = { items: [{ id: 'a', type: 'marker', status: 'destroyed', economyView: e }, { id: 'b', type: 'marker', status: 'damaged', economyView: e }] };
  assert.equal(M.viewMonthly(view, 'BWA', {}), 500);
  assert.deepEqual(M.facilityRows(view, 'BWA').map((r) => [r.id, r.condition, r.net]), [['a', 'destroyed', 0], ['b', 'damaged', 500]]);
  const raw = { govs: { BWA: { id: 'BWA', welfare: { stability: 'moderate' } } }, items: [fac('k', { effects: [W('stability', 1)] })] };
  assert.deepEqual(M.facilityRows(raw, 'BWA', { desk: true }).map((r) => r.condition), ['ok']);
  assert.deepEqual(M.summaryOf(raw.govs.BWA, { state: raw, owner: 'BWA', desk: true }).levels, [['stability', 'high']]);
  // delegenin durumu: kart sunucudan etkin gelir, ikonlarda economy yok -> ayni deger
  const del = { items: [{ id: 'k', type: 'marker', economyView: { kind: 'institution', owner: 'BWA', effects: [W('stability', 1)] } }] };
  assert.deepEqual(M.summaryOf({ id: 'BWA', welfare: { stability: 'high' } }, { state: del, owner: 'BWA' }).levels, [['stability', 'high']]);
  assert.equal(M.effectiveCard(raw.govs.BWA, raw, 'BWA').card.welfare.stability, 'high');
});

test('kaynak: effects.js baglam notu, ice aktarma yok (dongu kurmaz), em dash yok, LF, ASCII', () => {
  const src = fs.readFileSync(new URL('../../shared/effects.js', import.meta.url), 'utf8');
  assert.match(src.split('\n')[0], /kurgusal Model BM kriz haritasi/);
  assert.doesNotMatch(src, /^import /m);
  assert.doesNotMatch(src, /\u2014/);
  assert.doesNotMatch(src, /\r\n/);
  assert.ok(/^[\x09\x0a\x20-\x7e]*$/.test(src), 'ASCII');
  for (const rel of ['shared/economy.js', 'shared/visibility.js', 'server/ops-gov.js', 'server/ops.js', 'public/js/gov-model.js']) {
    const s = fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
    assert.doesNotMatch(s, /\u2014/, rel);
    assert.doesNotMatch(s, /\r\n/, rel);
  }
});
