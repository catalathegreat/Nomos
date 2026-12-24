// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Hazir olaylar (docs/SPEC-v42.md 1), komite geneli:
//   settings.crises: [{ id, kind, size: 1|2|3, targets: [sahip...], at? }]   targets bos: butun ulkeler
// Yalniz suresi olan turler listede durur; etkisi karta yazilmaz, motor (shared/econ-link.js B72-B79) olayin yasina gore sonen payi okur.
// "Bir kez" islenen turler (once) karta, kasaya ya da kura yazilir (shared/crises-plan.js) ve listeye girmez. Afet ikisini de yapar.
// Liste yalniz Kriz Masasina gider. Butun katsayilar oyun verisidir. Saf ve hafif modul: istemci de kullanir.
import { isOwnerValue } from './admin1.js';
import { shockDay } from './shocks.js';

export const CRISES_MAX = 60; // komite basina veri tavani
export const CRISIS_START_MAX = 5; // tek islemde baslatilan olay
export const CRISIS_GONE = 0.05; // payi bunun altina inen olay sayilmaz ve tarih ilerlerken listeden duser

// scope: 'any' butun ulkeler ya da secilenler, 'all' hep butun ulkeler, 'pick' yalniz secilenler. half: payin yariya indigi gun
const kind = (key, label, labelEn, desc, descEn, scope, half, once = false) => Object.freeze({ key, label, labelEn, desc, descEn, scope, half, once });
export const CRISIS_KINDS = Object.freeze([
  kind('oil', 'Petrol şoku', 'Oil shock', 'Petrol alanlar pahalılıkla boğuşur, satanlar kazanır.', 'Buyers struggle with higher prices, producers gain.', 'any', 180),
  kind('food', 'Gıda krizi', 'Food crisis', 'Tarımı zayıf ülkelerde fiyatlar ve kıtlık riski artar.', 'Prices and famine risk rise where farming is weak.', 'any', 180),
  kind('epidemic', 'Salgın', 'Epidemic', 'Salgın riski yükselir, büyüme düşer, sağlık gideri artar.', 'Epidemic risk rises, growth falls, health costs go up.', 'any', 120),
  kind('recession', 'Küresel durgunluk', 'Global recession', 'İhracat, büyüme ve yatırımcı güveni her yerde düşer.', 'Exports, growth and investor confidence fall everywhere.', 'all', 270),
  kind('strike', 'Büyük grev', 'Major strike', 'Üretim durur, istikrar sarsılır.', 'Production stops and stability is shaken.', 'pick', 45),
  kind('route', 'Ticaret yolu kapandı', 'Trade route closed', 'Limanlara ulaşım zorlaşır, ithalat ve ihracat azalır.', 'Ports are harder to reach, imports and exports fall.', 'pick', 90),
  kind('disaster', 'Doğal afet', 'Natural disaster', 'Kasadan yardım gideri çıkar; yollar ve konutlar zarar görür.', 'Relief is paid from the treasury; roads and housing are damaged.', 'pick', 120, true),
  kind('coup', 'Darbe girişimi', 'Coup attempt', 'Siyasi sarsıntı başlar, devlet denetimi geçici olarak düşer.', 'Political turmoil begins and government control drops for a while.', 'pick', 0, true),
  kind('currency', 'Para krizi', 'Currency crisis', 'Ülkenin parası birden değer kaybeder.', 'The currency of the country suddenly loses value.', 'pick', 0, true),
  kind('exodus', 'Göç dalgası', 'Refugee wave', 'Halkın bir bölümü komşu ülkelere geçer.', 'Part of the population leaves for neighbouring countries.', 'pick', 0, true),
  kind('aid', 'Dış yardım', 'Foreign aid', 'Kasaya bir kerelik yardım girer.', 'A one-time grant reaches the treasury.', 'pick', 0, true),
  kind('boom', 'Bereketli yıl', 'Boom year', 'Büyüme ve yatırımcı güveni artar, fiyatlar biraz düşer.', 'Growth and investor confidence rise, prices ease a little.', 'any', 270),
]);
const BY_KEY = new Map(CRISIS_KINDS.map((k) => [k.key, k]));
export const crisisKind = (key) => BY_KEY.get(key) || null;
export const CRISIS_SIZES = Object.freeze([
  Object.freeze({ size: 1, label: 'Hafif', labelEn: 'Light' }), Object.freeze({ size: 2, label: 'Orta', labelEn: 'Medium' }), Object.freeze({ size: 3, label: 'Ağır', labelEn: 'Severe' }),
]);

// Bir kez islenen buyuklukler (hafif, orta, agir)
export const CRISIS_ONCE = Object.freeze({
  aid: Object.freeze([0.005, 0.015, 0.03]), // kasaya, GSYIH'nin payi
  disaster: Object.freeze([-0.003, -0.01, -0.02]),
  exodus: Object.freeze([0.005, 0.01, 0.02]), // nufusun payi
  currency: Object.freeze([-15, -30, -50]), // kur soku, %
  coup: Object.freeze([15, 40, 70]), // siyasi sarsinti, puan
});

// Olayin neden baslamadigi (shared/crises-plan.js failed[].why): sunucunun hatasi ve pencerenin uyarisi ayni cumleyi yazar
export const CRISIS_WHY = Object.freeze({
  card: ['seçilen ülkelerin durumu kurulmamış', 'none of the chosen countries has a status'],
  model: ['seçilen ülkelerde bağlı ekonomi kapalı', 'the linked economy is off in the chosen countries'],
  gdp: ['seçilen ülkelerin GSYİH bilgisi yok', 'the chosen countries have no GDP'],
  rate: ['seçilen ülkeler dolar kullanıyor ya da paralarının kuru yok', 'the chosen countries use the dollar or their currency has no exchange rate'],
  people: ['seçilen ülkelerin nüfus bilgisi yok', 'the chosen countries have no population'],
  limit: ['tutar sınırı aşıyor', 'the amount exceeds the limit'],
});

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const ID_RE = /^[a-z]+_[a-z0-9]{6,24}$/;
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

// { kind, size, targets } ya da null. Yazilmis ama hepsi gecersiz hedef listesi "butun ulkeler" sayilmaz
function normalizeStart(raw) {
  const k = isObj(raw) ? crisisKind(raw.kind) : null;
  if (!k || ![1, 2, 3].includes(raw.size)) return null;
  const given = Array.isArray(raw.targets) ? raw.targets : [];
  const targets = k.scope === 'all' ? [] : [...new Set(given.filter(isOwnerValue))];
  if (!targets.length && (k.scope === 'pick' || (given.length && k.scope !== 'all'))) return null;
  return { kind: k.key, size: raw.size, targets };
}
// Baslatilacak olaylar (hazir guncelleme paketi): gecersiz satir duser, en cok 5. Bossa null
export function normalizeStarts(raw) {
  const out = (Array.isArray(raw) ? raw : []).map(normalizeStart).filter(Boolean).slice(0, CRISIS_START_MAX);
  return out.length ? out : null;
}
// Ayardan okunan liste: gecersiz, bir kerelik ya da kimligi yinelenen satir duser. Bossa null (ayar yazilmaz)
export function normalizeCrises(raw) {
  if (!Array.isArray(raw)) return null;
  const out = [];
  const seen = new Set();
  for (const r of raw) {
    if (out.length >= CRISES_MAX) break;
    const s = normalizeStart(r);
    if (!s || !crisisKind(s.kind).half || typeof r.id !== 'string' || !ID_RE.test(r.id) || seen.has(r.id)) continue;
    seen.add(r.id);
    out.push({ id: r.id, ...s, ...(shockDay(r.at) !== null ? { at: r.at } : {}) });
  }
  return out.length ? out : null;
}

// Hedeflerden dusen (drop) ya da yerine gecen (map: eski -> yeni) sahipler. Hedefi kalmayan olay biter. Doner: degismediyse ayni liste, bossa null
export function retargetCrises(list, next) {
  if (!Array.isArray(list)) return null;
  let moved = false;
  const out = list.map((c) => {
    if (!c.targets.length) return c;
    const targets = [...new Set(c.targets.map(next).filter(Boolean))];
    if (targets.length === c.targets.length && targets.every((t, i) => t === c.targets[i])) return c;
    moved = true;
    return targets.length ? { ...c, targets } : null;
  }).filter(Boolean);
  return moved ? (out.length ? out : null) : list;
}

// ---------------------------------------------------------------- sonum

// Olayin verilen gunde kalan payi (1 -> 0). Tarihi yoksa ya da gun bilinmiyorsa sonmez; baslamadan onceki gun 1; CRISIS_GONE altinda 0
export function crisisShareAt(c, day) {
  const at = shockDay(c.at);
  const days = at !== null && day !== null ? Math.max(0, day - at) : 0;
  const x = days ? 0.5 ** (days / crisisKind(c.kind).half) : 1;
  return x < CRISIS_GONE ? 0 : x;
}
export const crisisShare = (c, date) => crisisShareAt(c, shockDay(date));

// Oyun tarihi ilerleyince: sonmus olay duser, tarihsiz olay bugunden soner. Sonum ayin ilk gunuyle sorulur: motor da o gunun payini
// okur (gun gun ilerlemek ay ay ilerlemekle ayni sonucu versin). pull: ileride kalan baslangic da bugune cekilir (tarih geri yazildi).
// Doner: degismediyse ayni liste, bossa null
export function ageCrises(list, date, { pull = false } = {}) {
  if (!Array.isArray(list) || shockDay(date) === null) return list || null;
  const first = shockDay(`${date.slice(0, 8)}01`);
  const out = list.filter((c) => crisisShareAt(c, first) > 0)
    .map((c) => (shockDay(c.at) === null || (pull && c.at > date) ? { ...c, at: date } : c));
  if (!out.length) return null;
  return out.length === list.length && out.every((c, i) => c === list[i]) ? list : out;
}

// ---------------------------------------------------------------- ulke basina pay

// Bu ulkeye dokunan olaylar ya da null
export function crisesOf(list, owner) {
  const out = (Array.isArray(list) ? list : []).filter((c) => !c.targets.length || c.targets.includes(owner));
  return out.length ? out : null;
}
// Tur basina siddet (0-1) ya da null. Ayni tur birden cok kez baslatildiysa birlikte en cok 1 eder
export function crisisForces(list, day) {
  let out = null;
  for (const c of list || []) {
    const x = (c.size / 3) * crisisShareAt(c, day);
    if (!x) continue;
    out = out || {};
    out[c.kind] = out[c.kind] === undefined ? x : 1 - (1 - out[c.kind]) * (1 - x);
  }
  return out;
}
// SPEC-v50: olayin iki ulkede baska baska islenen etkisi birlesmeyle ya da toprakla karisir. Kartin kaydi (model.mix, shared/event-mix.js):
//   [{ on: { [olay kimligi]: kayit gunundeki payi }, gdp?, ex?, im?, inc?, exp?: olayin ekrandaki etkisinin carpani, till?: olayin sonecegi gun }]
// Carpan, olay sondukce 1'e iner; on'daki olaylardan biri bitince islemez. Kayittan sonra ulkede ayni turden yeni olay baslarsa onun siddeti kadar yer
// acar: ayni tur burada da birlikte en cok 1 eder (crisisForces). Kayitta gecen olay yeni sayilmaz (carpansiz satir bunun icindir). Darbe girisimi
// ('coup') listede durmaz: payi sarsintinin puanidir. crises: worldInputs crisesOn ({ list: ulkeye dokunanlar, mix: kayitta gecenler }), coup: bugunku puan.
// Doner: [{ kind, x: bugunku siddet, gdp?, ... }] ya da null
export const MIX_KEYS = Object.freeze(['gdp', 'ex', 'im', 'inc', 'exp']);
const MIX_LASTS = -Math.log2(CRISIS_GONE); // payin CRISIS_GONE'a inmesi: yari omrun kati
const liveOf = (list, day) => new Map(list.map((c) => [c.id, { kind: c.kind, x: c.size / 3, share: crisisShareAt(c, day) }]));
const leftOf = (m, live, coup) => Math.min(1, ...Object.entries(m.on).map(([id, at]) => (id === 'coup' ? coup : live.has(id) ? live.get(id).share : 0) / at));
export function crisisMix(mix, crises, day, coup = 0) {
  if (!mix) return null;
  const { list = [], mix: named = [] } = crises || {};
  const live = liveOf([...list, ...named], day);
  const noted = new Set(mix.flatMap((m) => Object.keys(m.on)));
  const free = {}; // tur -> yeni olaylarin bos biraktigi yer
  for (const { id, kind: k } of list) if (!noted.has(id)) free[k] = (free[k] ?? 1) * (1 - live.get(id).x * live.get(id).share);
  const out = [];
  for (const m of mix) {
    const keys = MIX_KEYS.filter((k) => m[k]);
    const own = Object.keys(m.on).map((id) => live.get(id));
    const left = keys.length ? leftOf(m, live, coup) * Math.min(1, ...own.map((c) => (c && free[c.kind]) ?? 1)) : 0;
    if (!(left > 0)) continue;
    const [c] = own;
    out.push({ kind: c ? c.kind : 'coup', x: c ? c.x * c.share : coup / 100, ...Object.fromEntries(keys.map((k) => [k, 1 + (m[k] - 1) * left])) });
  }
  return out.length ? out : null;
}
// Kayittaki olaylardan ilk sonenin gunu; biri tarihsizse ya da yalniz darbeyse undefined
export function mixTill(list) {
  const days = list.map((c) => (shockDay(c.at) === null ? NaN : shockDay(c.at) + Math.ceil(crisisKind(c.kind).half * MIX_LASTS)));
  return days.length && days.every(Number.isFinite) ? new Date(Math.min(...days) * 86400000).toISOString().slice(0, 10) : undefined;
}
// Tarih ilerleyince karttan dusmeyen kayitlar: suren olaylarinkiler ve masanin erken bitirdigi olayinki (bitis geri alinirsa olay payiyla surer);
// o da olayin kendiliginden sonecegi gun duser. Doner: liste ya da null
export function keepMix(mix, crises, date, coup = 0) {
  const live = liveOf((crises && crises.mix) || [], shockDay(date));
  const out = mix.filter((m) => leftOf(m, live, coup) > 0 || (m.till > date && Object.keys(m.on).some((id) => id !== 'coup' && !live.has(id))));
  return out.some((m) => MIX_KEYS.some((k) => m[k])) ? out : null;
}
// Silinen devletle birlikte bitmeyen olaylar: yalniz ona dokunan olay onunla biter (retargetCrises)
export const outliving = (list, owner) => (Array.isArray(list) ? list : []).filter((c) => !c.targets.length || c.targets.some((id) => id !== owner));
export const sameForces = (a, b) => a === b || (!!a && !!b && Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((k) => a[k] === b[k]));

const step = (n) => Math.round(Math.abs(n) + 1e-9) * Math.sign(n) || 0; // pay sonerken basamak basamak
// Petrolde ulkenin yeri: -1 tam alici ... +1 buyuk uretici. Enerji uretimi derecesi ve petrol ile gaz tesislerinin yillik geliri (GSYIH %'si)
export const oilBalance = (energy, income) => clamp(-1 + 0.65 * Math.max(0, energy - 3) + 0.5 * income, -1, 1);

// Turlerin etkisi. x: siddet (0-1); at: { level(alan) -> derece sirasi (0-5; bilinmiyorsa 3), open (dis ticaretin GSYIH'ye orani, 0-1), oil (petrol
// ve gaz geliri, GSYIH %'si) }. Doner: { pi, g, fo: puan; ex, im: gercek ihracat ve ithalat carpani; bill: ithalat faturasinin carpani (yalniz
// tutar); inc, exp: gelir ve gider carpani; unrest: istikrar bandina giren puan (0-100); levels: { alan: basamak } }
const EFFECTS = Object.freeze({
  oil(x, at) {
    const b = oilBalance(at.level('welfare.energyProduction'), at.oil);
    const need = Math.max(0, -b) * x;
    const gain = Math.max(0, b) * x;
    return { pi: 6 * need, g: 1.5 * (gain - need), bill: 1 + 0.12 * need, ex: 1 + 0.25 * gain, inc: 1 + 0.1 * gain - 0.06 * need };
  },
  food(x, at) {
    const farm = at.level('welfare.agriculture');
    const need = clamp((4 - farm) / 3, 0, 1) * x;
    return { pi: 7 * need, g: -0.5 * need, unrest: 40 * need, ex: 1 + 0.1 * Math.max(0, farm - 3) * x,
      levels: { 'health.famineRisk': step(3 * need), 'health.malnutrition': step(2 * need) } };
  },
  epidemic(x, at) {
    const guard = ['health.sanitation', 'health.quarantine', 'health.cleanWater'].reduce((n, k) => n + at.level(k) - 3, 0);
    const y = clamp(1 - 0.1 * guard, 0.5, 1.3) * x;
    return { g: -2.5 * y, exp: 1 + 0.08 * y, levels: { 'health.epidemicRisk': step(3 * y) } };
  },
  recession: (x, at) => ({ g: -(1 + 6 * at.open) * x, fo: -8 * x, ex: 1 - 0.2 * x }),
  strike: (x) => ({ g: -2.5 * x, unrest: 35 * x, ex: 1 - 0.1 * x, inc: 1 - 0.04 * x }),
  route: (x) => ({ ex: 1 - 0.15 * x, im: 1 - 0.15 * x, levels: { 'welfare.portAccess': step(-3 * x) } }),
  disaster: (x) => ({ g: -2 * x, levels: { 'welfare.landTransport': step(-2 * x), 'health.housing': step(-2 * x) } }),
  boom: (x) => ({ g: 1.5 * x, fo: 5 * x, pi: -1.5 * x }),
});
// Bir ulkenin olay paylari: [{ kind, x, ...etki }] (katalog sirasiyla)
export const crisisEffects = (forces, at) => CRISIS_KINDS.filter((k) => forces[k.key] && EFFECTS[k.key]).map((k) => ({ kind: k.key, x: forces[k.key], ...EFFECTS[k.key](forces[k.key], at) }));

// Darbe girisiminin sarsintisi surdukce devlet denetimi (basamak); sarsintiyla birlikte soner
export const coupSteps = (score) => step(-score / 30);
