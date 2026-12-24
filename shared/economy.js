// Zorby Map: kurgusal Model BM kriz haritasi. Ekonomik tesis ve gelir/gider hesabi (docs/SPEC-v35.md 1.5, 1.6, 2). Rakamlar
// komitenin kendi senaryosudur; tesis cesidinin varsayilan rakami yoktur. Saf modul: DOM, ag ve disk bilmez (sunucu, istemci ve "gozuyle
// bak" ayni kodu kullanir). Oyun zamani kendiliginden ilerlemez: gelir/gider tarihe gore birikir; SPEC-v36 5'ten beri oyun tarihi ileri
// alininca sunucu ayni islemde isler (server/ops-gov.js planSettleOnDate), elle isleme yedek olarak kalir.
// SPEC-v36 2: ikonun ulkeye etkisi (economy.effects, shared/effects.js), tek durum carpani (facilityCondition), yeni turler ve hazir etkiler.
import { isOwnerValue } from './admin1.js';
import { normalizeEffects, sameEffects, facilityCondition, CONDITIONS } from './effects.js';

export { facilityCondition };

// Hazir etki satiri (yalniz derece, olcekten bagimsiz; SPEC-v36 2.4)
const fx = (section, key, amount) => Object.freeze({ section, key, amount });
const W = (key, amount) => fx('welfare', key, amount);
const Hl = (key, amount) => fx('health', key, amount);
const kind = (key, glyph, label, labelEn, effects = []) => Object.freeze({ key, glyph, label, labelEn, effects: Object.freeze(effects) });

// Tesis cesitleri: baslangic glifi, etiket ve hazir etki verir; listeye hep sona eklenir (kayitli anahtarlar degismez).
// Glifler public/js/icons.js zm-economy, siyasi ve guvenlik kategorilerinden (yalniz orada gercekten var olan anahtarlar).
// Bilinmeyen yeni tur eski surumde duser (normalizeEconomy null): ileri uyum verilmez.
export const ECONOMY_KINDS = Object.freeze([
  kind('mine', 'zm:mine_site', 'Maden', 'Mine', [W('mining', 1)]),
  kind('oil', 'zm:oil_field', 'Petrol sahası', 'Oil field', [W('energyProduction', 1)]),
  kind('gas', 'zm:gas', 'Doğal gaz', 'Natural gas', [W('energyProduction', 1)]),
  kind('refinery', 'zm:refinery', 'Rafineri', 'Refinery', [W('manufacturing', 1)]),
  kind('power', 'zm:power_plant', 'Enerji santrali', 'Power plant', [W('energyProduction', 1), W('energyDistribution', 1)]),
  kind('factory', 'zm:factory', 'Fabrika', 'Factory', [W('manufacturing', 1)]),
  kind('port', 'zm:port', 'Liman', 'Port', [W('portAccess', 1)]),
  kind('farm', 'zm:grain_silo', 'Tarım', 'Agriculture', [W('agriculture', 1), Hl('famineRisk', -1)]),
  kind('bank', 'zm:central_bank', 'Banka', 'Bank'),
  kind('market', 'zm:stock_exchange', 'Ticaret merkezi', 'Trade centre'),
  kind('telecom', 'zm:telecom', 'İletişim', 'Telecoms', [W('communications', 1)]),
  kind('water', 'zm:water', 'Su tesisi', 'Water works', [W('water', 1), Hl('cleanWater', 1)]),
  kind('institution', 'zm:government', 'Kamu kurumu', 'Public institution', [W('stability', 1)]),
  kind('custom', '', 'Diğer', 'Other'),
  // SPEC-v36 2.4: sona eklenen bes tur
  kind('unrest', 'zm:riot', 'Huzursuzluk odağı', 'Unrest hotspot', [W('stability', -1), W('governmentControl', -1)]),
  kind('smuggling', 'zm:dead_drop', 'Kaçakçılık ağı', 'Smuggling network', [W('drugTrafficking', 1), W('corruption', 1)]),
  kind('pollution', 'zm:chemical', 'Kirlilik kaynağı', 'Pollution source', [Hl('sanitation', -1), Hl('cleanWater', -1)]),
  kind('health', 'zm:field_hospital', 'Sağlık kurumu', 'Health facility', [Hl('epidemicRisk', -1), Hl('quarantine', 1)]),
  kind('security', 'zm:border_post', 'Güvenlik kurumu', 'Security post', [W('borderSecurity', 1)]),
  // SPEC-v41 4.7: abluka ikonu ulkeye baglaninca liman erisimi iki basamak duser
  kind('blockade', 'zm:blockade', 'Abluka', 'Blockade', [W('portAccess', -2)]),
]);
export const ECONOMY_KIND_KEYS = Object.freeze(ECONOMY_KINDS.map((k) => k.key));
export const economyKind = (key) => ECONOMY_KINDS.find((k) => k.key === key) || null;

// SPEC-v36 2.4: tur -> hazir etkiler (dondurulmus). presetEffects yeni bir kopya verir (bos ise null: alan yazilmaz).
export const EFFECT_PRESETS = Object.freeze(Object.fromEntries(ECONOMY_KINDS.map((k) => [k.key, k.effects])));
export function presetEffects(kindKey) {
  const k = economyKind(kindKey);
  return k && k.effects.length ? k.effects.map((e) => ({ section: e.section, key: e.key, amount: e.amount })) : null;
}

// Tur degisince etkiler: eski turun hazir listesine birebir esitse (elle degistirilmemis) yeni turunkine doner; elle degistirilmisse
// oldugu gibi kalir. Doner: yeni etki listesi ya da null (alan yok). Saf; girdi degismez.
export function effectsForKindChange(effects, fromKind, toKind) {
  const current = normalizeEffects(effects);
  if (sameEffects(current, presetEffects(fromKind))) return presetEffects(toKind);
  return current ? current.map((e) => ({ ...e })) : null;
}

// SPEC-v36 2.4: glif -> tur onerisi. Once turlerin kendi glifi, sonra ek esleme (icons.js'te gercekten var olan anahtarlar).
export const GLYPH_KINDS = Object.freeze({
  'zm:nuclear': 'power', 'zm:dam': 'power', 'zm:wind_farm': 'power',
  'zm:pipeline': 'gas',
  'zm:data_center': 'telecom', 'zm:tv_station': 'telecom',
  'zm:parliament': 'institution', 'zm:presidential': 'institution', 'zm:court': 'institution',
  'zm:protest': 'unrest',
  'zm:checkpoint': 'security',
});
export function kindForGlyph(glyph) {
  if (typeof glyph !== 'string' || !glyph) return '';
  const own = ECONOMY_KINDS.find((k) => k.glyph && k.glyph === glyph);
  if (own) return own.key;
  return Object.prototype.hasOwnProperty.call(GLYPH_KINDS, glyph) ? GLYPH_KINDS[glyph] : '';
}

// SPEC-v36 2.4: "Kucuk / Orta / Buyuk" tutar dugmeleri. Para icin tur basina hazir rakam yok (SPEC-v35 kurali); tutar sahibin
// kartindan turetilir: GSYIH sayi ise aylik GSYIH'nin binde 2 / %1 / %3'u, yoksa taban gelirin %2 / %10 / %30'u; ikisi de yoksa null
// (dugme yok). Kamu kurumu, saglik ve guvenlik turlerinde gideri, otekilerde geliri doldurur. Sonuc uc anlamli basamaga yuvarlanir.
export const AMOUNT_PRESETS = Object.freeze({
  sizes: Object.freeze(['small', 'medium', 'large']),
  gdpMonthly: Object.freeze({ small: 0.002, medium: 0.01, large: 0.03 }),
  baseIncome: Object.freeze({ small: 0.02, medium: 0.1, large: 0.3 }),
  upkeepKinds: Object.freeze(['institution', 'health', 'security']),
});
// Bagli ekonomide taban tutarlar acilis gununun fiyatiyla saklanir. O gunden bugune gecen zamanin carpanlari (fiyat, buyume, nufus; bag
// paylari haric): { inc, exp, wage, trade }. Motorun kurali (shared/econ-link.js flowParts, scaleOf), o modulu cagirmadan; model yoksa 1
const real = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);
export function timeFactors(card) {
  const m = card && isObj(card.model) ? card.model : null;
  if (!m) return { inc: 1, exp: 1, wage: 1, trade: 1 };
  const anc = isObj(m.anc) ? m.anc : {};
  const price = real(m.price) || 1;
  const gdp = isObj(card.econ) && typeof card.econ.gdp === 'number' ? card.econ.gdp : null;
  const s = gdp !== null && real(anc.gdp) ? Math.min(4, Math.max(0.25, gdp / anc.gdp / price)) * price : 0;
  const grown = price * (gdp === null ? real(m.rise) || 1 : 1);
  return { inc: s || grown, exp: price * (real(m.pop) || 1) * (real(m.trend) || 1), wage: real(m.wage) || 1, trade: s || (real(anc.tb) ? grown / anc.tb : 1) };
}
// Aylik taban gelirin ('baseIncome') ya da giderin ('baseExpense') bugunku karsiligi
export const baseToday = (card, key) => (card ? real(card[key]) * timeFactors(card)[key === 'baseIncome' ? 'inc' : 'exp'] : 0);
function roundNice(v) {
  if (!(v > 0)) return 0;
  const p = 10 ** Math.max(0, Math.floor(Math.log10(v)) - 2);
  return Math.round(v / p) * p;
}
// Doner: { field: 'income' | 'upkeep', small, medium, large } ya da null
export function amountPresets(card, kindKey) {
  const econ = card && typeof card === 'object' && card.econ && typeof card.econ === 'object' ? card.econ : {};
  const gdp = typeof econ.gdp === 'number' && Number.isFinite(econ.gdp) && econ.gdp > 0 ? econ.gdp : 0;
  const base = baseToday(card, 'baseIncome');
  if (!gdp && !base) return null;
  const from = gdp ? gdp / 12 : base;
  const rates = gdp ? AMOUNT_PRESETS.gdpMonthly : AMOUNT_PRESETS.baseIncome;
  const out = { field: AMOUNT_PRESETS.upkeepKinds.includes(kindKey) ? 'upkeep' : 'income' };
  for (const size of AMOUNT_PRESETS.sizes) {
    const v = roundNice(from * rates[size]);
    out[size] = v > 0 && v < ECONOMY_AMOUNT_MAX ? v : 0;
  }
  return out.large > 0 ? out : null;
}

// SPEC-v42 3.4: tesis "Orta" tutarla dogar (sahibin GSYIH'sinden; kart ya da GSYIH yoksa 0). Ulkeye zarar veren turler (huzursuzluk,
// kacakcilik, kirlilik, abluka) para kazandirmaz: 0
export function newFacility(kindKey, owner, card) {
  const fx = presetEffects(kindKey);
  return normalizeEconomy({ kind: kindKey, ...(owner ? { owner } : {}), ...sizeAmounts(card, kindKey, 'medium'), ...(fx ? { effects: fx } : {}) });
}
function sizeAmounts(card, kindKey, size) {
  const p = NO_SIEGE.has(kindKey) ? null : amountPresets(card, kindKey);
  return p ? { [p.field]: p[size] } : {};
}
// Tutar hangi hazir boya denk: 'none' (gelir ve gider 0), 'small' | 'medium' | 'large', elle yazilmissa ''
export function amountSize(card, e) {
  if (!amount(e.income) && !amount(e.upkeep)) return 'none';
  const p = amountPresets(card, e.kind);
  if (!p || amount(e[p.field === 'upkeep' ? 'income' : 'upkeep'])) return '';
  return AMOUNT_PRESETS.sizes.find((size) => p[size] === e[p.field]) || '';
}
// Tur degisince hazir boy yeni turun alanina ve tutarina gecer; elle yazilmis tutar oldugu gibi kalir
export function amountsForKindChange(card, e, toKind) {
  const size = amountSize(card, e);
  if (!AMOUNT_PRESETS.sizes.includes(size)) return { income: e.income, upkeep: e.upkeep };
  return { income: 0, upkeep: 0, ...sizeAmounts(card, toKind, size) };
}

// Tesis durumu: yoksa calisiyor. Hasarli gelir yariya iner (gider ayni), kapali gelir ve gider 0.
export const FACILITY_STATES = Object.freeze([
  { key: 'damaged', label: 'Hasarlı', labelEn: 'Damaged' },
  { key: 'closed', label: 'Kapalı', labelEn: 'Closed' },
]);
// SPEC-v41 4.5: isgal edilince ulkeye yarayacak (kotu etkili) turler: isgal ve abluka aranmaz
export const NO_SIEGE = new Set(['unrest', 'smuggling', 'pollution', 'blockade']);
// SPEC-v41 4.6: 'occupied' ve 'blockaded' listede secenek degildir; masa gizli birligin tuttugu tesiste "işgal edildi say" (gizli gemilerin
// kapattigi limanda "abluka altında say") deyince yazilir
const STATE_KEYS = [...FACILITY_STATES.map((x) => x.key), 'occupied', 'blockaded'];
export const ECONOMY_NOTE_MAX = 200;
export const ECONOMY_AMOUNT_MAX = 1e15; // aylik gelir ve gider < 1e15
// "Gelir ve giderleri isle" tek islemde en cok bu kadar gun (yazim hatasi korumasi: 2072 yerine 2027)
export const SETTLE_DAYS_MAX = 3660;

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const amount = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 && v < ECONOMY_AMOUNT_MAX ? v : 0);

// item.economy (yalniz marker). Gecersiz ya da turu bilinmeyen null (alan yazilmaz). Varsayilan deger yazilmaz.
export function normalizeEconomy(raw) {
  if (!isObj(raw) || !ECONOMY_KIND_KEYS.includes(raw.kind)) return null;
  const out = { kind: raw.kind };
  if (isOwnerValue(raw.owner)) out.owner = raw.owner;
  const income = amount(raw.income);
  if (income) out.income = income;
  const upkeep = amount(raw.upkeep);
  if (upkeep) out.upkeep = upkeep;
  if (STATE_KEYS.includes(raw.state)) out.state = raw.state;
  const note = typeof raw.note === 'string' ? raw.note.trim().slice(0, ECONOMY_NOTE_MAX) : '';
  if (note) out.note = note;
  // SPEC-v36 2.1: ulkeye etki; bossa alan yazilmaz (eski kayit bayt bayt ayni)
  const effects = normalizeEffects(raw.effects);
  if (effects) out.effects = effects;
  // SPEC-v41 4.5: "Çevredeki birlikler etkilesin" kapatildiysa false; acik (hazir) hali yazilmaz
  if (raw.nearby === false) out.nearby = false;
  return out;
}

// Tesisin aylik neti: gelir x carpan - gider. SPEC-v36 2.2: carpan facilityCondition'dan (ikonun status'u ve economy.state'in kotusu):
// calisan 1, hasarli 0,5 (gider ayni); kapali, yok edilmis ve planlanan 0 (gider de 0). Delege kopyasi { economy: economyView, status }.
// SPEC-v41 4.5: siege (shared/world-inputs.js) ile isgal 0 (gider surer), abluka 0,25.
export function facilityNet(item, siege = null) {
  const e = item && isObj(item.economy) ? item.economy : null;
  if (!e) return 0;
  const c = CONDITIONS[facilityCondition(item, siege)];
  return amount(e.income) * c.income - (c.upkeep ? amount(e.upkeep) : 0);
}

// Sahibin tesisleri (haritadaki ikonlar, dizi sirasiyla)
export function facilitiesOf(state, owner) {
  const items = state && Array.isArray(state.items) ? state.items : [];
  if (!isOwnerValue(owner)) return [];
  return items.filter((it) => it && it.type === 'marker' && isObj(it.economy) && it.economy.owner === owner);
}

// SPEC-v39 4.5: bagli ekonomisi acik (model v1) ya da borc kalemi olan kart. Aylik neti shared/econ-link.js econView hesaplar.
// SPEC-v41 5.4: lends (shared/world-inputs.js) doluysa alacakli ulke de: borc verdiginin faizi aylik netine girer.
export function isLinkedCard(card, lends = null) {
  return isObj(card) && ((Array.isArray(lends) && lends.length > 0) || (isObj(card.model) && card.model.v === 1) || (Array.isArray(card.loans) && card.loans.length > 0));
}

// Sahibin aylik neti: kartin tesis disi geliri - gideri + tesislerin neti (model kapali ve kalemsiz kart: bugunku yol, ayni kod).
// SPEC-v39 4.5: model acik ya da kalemli kartta aylik net gelir x olcek - gider x fiyat + tesis + gumruk - ic faiz - dis faiz;
// view verilirse (shared/econ-link.js econView) o hesaplar: view(kart, { fx, gameDate, state }).money.monthly (kur ve oyun tarihi
// state.settings'ten). Bu modul econ-link'i ice aktarmaz: istemcide acilista yuklenir, para listesi (26 KB) gov penceresiyle
// dinamik gelir (SPEC 2.2). view verilmeyen bagli kartta bugunku formul doner (cagiran sunucu ve gov penceresi view verir).
// SPEC-v41: world (shared/world-inputs.js W.of(sahip)) verilirse isgal, abluka, ordu ve alacaklar da hesaba girer.
export function ownerMonthly(state, owner, view = null, world = null) {
  const govs = state && isObj(state.govs) ? state.govs : {};
  const card = isObj(govs[owner]) ? govs[owner] : {};
  if (typeof view === 'function' && isLinkedCard(card, world && world.lends)) {
    // sunucuda oturum ayarlari state.settings, istemcinin durumunda state.session.settings (inceleme A2)
    const st = state && isObj(state.settings) ? state.settings : state && isObj(state.session) && isObj(state.session.settings) ? state.session.settings : {};
    const v = view(card.id ? card : { ...card, id: owner }, { fx: isObj(st.fx) ? st.fx : null, gameDate: st.gameDate, state, ...(world ? { world } : {}) });
    const m = v && v.money ? v.money.monthly : null;
    if (typeof m === 'number' && Number.isFinite(m)) return m;
  }
  let n = amount(card.baseIncome) - amount(card.baseExpense);
  for (const it of facilitiesOf(state, owner)) n += facilityNet(it);
  return n;
}

// ---------------------------------------------------------------- takvim (shared/schema.js normalizeGameDate kurali)

function parse(d) {
  if (typeof d !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d.trim());
  if (!m) return null;
  const [y, mo, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (y < 1 || mo < 1 || mo > 12 || day < 1 || day > daysInMonth(y, mo)) return null;
  return { y, mo, day };
}
function utc({ y, mo, day }) {
  const dt = new Date(Date.UTC(2000, mo - 1, day));
  dt.setUTCFullYear(y);
  return dt.getTime();
}
export function daysInMonth(y, mo) {
  if (mo === 2) return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 29 : 28;
  return [4, 6, 9, 11].includes(mo) ? 30 : 31;
}
export const isGameDate = (d) => !!parse(d);

// to - from (gun). Gecersiz tarihte null.
export function daysBetween(from, to) {
  const a = parse(from);
  const b = parse(to);
  if (!a || !b) return null;
  return Math.round((utc(b) - utc(a)) / 86400000);
}

// Yarim sifirdan uzaga en yakin tam sayi
function roundAway(x) {
  const r = Math.round(Math.abs(x));
  return x < 0 && r ? -r : r;
}

// Aylik tutarin [from+1 .. to] gunlerine bolustirilmesi: her gun aylik / o takvim ayinin gun sayisi. Tam bir takvim ayi tam
// aylik tutari verir. Yalniz sonuc en yakin tam sayiya yuvarlanir (yarim sifirdan uzaga). to <= from ya da gecersiz tarih 0.
export function accrue(monthly, from, to) {
  return roundAway(accrueExact(monthly, from, to));
}

// Yuvarlama artigi dokuz ondalikla tutulur; milyonda birden kucuk artik sifir sayilir (kayan nokta gurultusu karta yazilmasin,
// tam ayda artik kalmasin)
const CARRY_SCALE = 1e9;
const CARRY_MIN = 1e-6;

// Asama 1 duzeltmesi A-1: islenen tutar tam sayidir; yuvarlama artigi (settleCarry, |x| <= 0,5) kartta tasinir ve bir sonraki
// islemeye eklenir. Boylece gun gun islemenin toplami tek islemle ayni olur; kucuk tutar sessizce kaybolmaz.
// Doner: { amount (tam sayi), carry (yeni artik; 0 ise yazilmaz) }
export function settleAmount(monthly, from, to, carry = 0) {
  const c = typeof carry === 'number' && Number.isFinite(carry) && Math.abs(carry) < 1 ? carry : 0;
  const exact = accrueExact(monthly, from, to);
  if (!exact) return { amount: 0, carry: c };
  const total = exact + c;
  const amount = roundAway(total);
  const rest = Math.round((total - amount) * CARRY_SCALE) / CARRY_SCALE;
  return { amount, carry: Math.abs(rest) >= CARRY_MIN && Math.abs(rest) < 1 ? rest : 0 };
}

// accrue'nun yuvarlanmamis hali
export function accrueExact(monthly, from, to) {
  const a = parse(from);
  const b = parse(to);
  const m = typeof monthly === 'number' && Number.isFinite(monthly) ? monthly : 0;
  if (!a || !b || !m || utc(b) <= utc(a)) return 0;
  let sum = 0;
  // ay ay: from'un ayinda from'dan sonraki gunler, aradaki tam aylar, to'nun ayinda to'ya kadar
  let { y, mo } = a;
  let startDay = a.day; // bu ayda sayilmayan son gun
  for (;;) {
    const dim = daysInMonth(y, mo);
    const last = y === b.y && mo === b.mo ? b.day : dim;
    const count = last - startDay;
    if (count > 0) sum += count === dim ? m : (m * count) / dim;
    if (y === b.y && mo === b.mo) break;
    mo++;
    if (mo > 12) { mo = 1; y++; }
    startDay = 0;
  }
  return sum;
}

// Bekleyen (islenmemis) tutar: { monthly, amount, days, from, to, behind }. settledThrough yoksa bekleyen yok (kart ilk islemde
// bugune cekilir: "Bugunden baslat"). Oyun tarihi islenmis gunun gerisindeyse behind: true (iade yok).
// view: ownerMonthly ile ayni (SPEC-v39 bagli kart). Bagli kartin bekleyen tutari aylik net x gun yaklasigidir; tarih ilerleyince
// sunucu settleCard ile gun gun (GSYIH, fiyat, vade) isler.
export function pending(state, owner, gameDate, view = null, world = null) {
  const govs = state && isObj(state.govs) ? state.govs : {};
  const card = isObj(govs[owner]) ? govs[owner] : null;
  const monthly = ownerMonthly(state, owner, view, world);
  const from = card && typeof card.settledThrough === 'string' && isGameDate(card.settledThrough) ? card.settledThrough : null;
  const to = isGameDate(gameDate) ? gameDate : null;
  const out = { monthly, amount: 0, days: 0, from, to, behind: false };
  if (!from || !to) return out;
  const days = daysBetween(from, to);
  if (days < 0) { out.behind = true; return out; }
  out.days = days;
  out.amount = settleAmount(monthly, from, to, card.settleCarry).amount; // islemenin yazacagi tutarla ayni (artik dahil)
  return out;
}
