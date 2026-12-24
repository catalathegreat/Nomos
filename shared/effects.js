// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Ikonlarin ulkeye etkisi (docs/SPEC-v36.md 1, 2.1-2.3).
// Etki karta yazilmaz, her gosterimde hesaplanir: etkin = taban + toplam (etki x durum carpani). Kartta Kriz Masasinin yazdigi deger
// taban olarak kalir. Saf modul: DOM, ag ve disk bilmez; sunucu (shared/visibility.js viewOfGov), istemci ve "gozuyle bak" ayni kodu
// kullanir. Bu modul hicbir modulu ice aktarmaz (shared/schema.js -> economy.js -> effects.js zinciri dongu kurmasin); derece ve alan
// anahtarlari shared/gov.js ile aynidir (test/v36-etki-cekirdek.test.js esitligi denetler).

// ---------------------------------------------------------------- dereceler (shared/gov.js LEVELS ile ayni sira)

const LEVEL_KEYS = Object.freeze(['none', 'inadequate', 'low', 'moderate', 'high', 'veryHigh']);
const LEVEL_TOP = LEVEL_KEYS.length - 1;
const levelIndex = (v) => (typeof v === 'string' ? LEVEL_KEYS.indexOf(v) : -1);

// ---------------------------------------------------------------- hedef alanlar (SPEC-v36 2.1)

export const EFFECTS_MAX = 8;
export const EFFECT_LEVEL_STEP_MAX = 3; // derece etkisi -3..+3 basamak
const NUM_MAX = 1e15 - 1; // shared/gov.js GOV_LIMITS.number (|x| < 1e15)
const MONEY_AMOUNT_MAX = 1e15; // para, kisi ve sayi etkisi |x| < 1e15
const POINT_AMOUNT_MAX = 100; // puan etkisi |x| <= 100

const WELFARE_LEVELS = ['landTransport', 'portAccess', 'rail', 'energyProduction', 'energyDistribution', 'water', 'mining', 'socialServices',
  'workingConditions', 'manufacturing', 'agriculture', 'education', 'judiciary', 'drugTrafficking', 'corruption', 'forcedLabour',
  'humanTrafficking', 'communications', 'governmentControl', 'borderSecurity', 'stability'];
const HEALTH_LEVELS = ['epidemicRisk', 'quarantine', 'sanitation', 'housing', 'fireRisk', 'famineRisk', 'cleanWater', 'malnutrition', 'childLabour'];

// type: level | money | count | percent | number. min/max: etkin degerin kirpildigi aralik (derecede 0..5 sira). amountMax: |etki|.
const field = (section, key, type, min, max, amountMax) => Object.freeze({ section, key, type, min, max, amountMax });
const rows = [
  ...WELFARE_LEVELS.map((k) => field('welfare', k, 'level', 0, LEVEL_TOP, EFFECT_LEVEL_STEP_MAX)),
  ...HEALTH_LEVELS.map((k) => field('health', k, 'level', 0, LEVEL_TOP, EFFECT_LEVEL_STEP_MAX)),
  field('econ', 'gdp', 'money', 0, NUM_MAX, MONEY_AMOUNT_MAX),
  field('econ', 'exports', 'money', 0, NUM_MAX, MONEY_AMOUNT_MAX),
  field('econ', 'imports', 'money', 0, NUM_MAX, MONEY_AMOUNT_MAX),
  field('econ', 'unemployed', 'count', 0, NUM_MAX, MONEY_AMOUNT_MAX),
  field('econ', 'employed', 'count', 0, NUM_MAX, MONEY_AMOUNT_MAX),
  field('econ', 'gdpGrowth', 'percent', -100, 1000, POINT_AMOUNT_MAX),
  field('econ', 'inflation', 'percent', -100, 1000, POINT_AMOUNT_MAX),
  field('econ', 'employmentRate', 'percent', 0, 100, POINT_AMOUNT_MAX),
  field('welfare', 'literacy', 'percent', 0, 100, POINT_AMOUNT_MAX),
  field('health', 'infantMortality', 'percent', 0, 100, POINT_AMOUNT_MAX),
  field('health', 'doctors', 'number', 0, NUM_MAX, MONEY_AMOUNT_MAX),
  field('health', 'hospitals', 'number', 0, NUM_MAX, MONEY_AMOUNT_MAX),
];
// 'bolum.alan' -> kayit. Kasa, borc, borc tavani ve vadesi hedef olamaz (para akisiyla degisir, cift sayilirdi).
export const EFFECT_FIELDS = Object.freeze(new Map(rows.map((x) => [`${x.section}.${x.key}`, x])));
export const effectField = (section, key) => EFFECT_FIELDS.get(`${section}.${key}`) || null;

// ---------------------------------------------------------------- durum carpani (SPEC-v36 2.2, tek kaynak)

// Kosul -> { gelir carpani, gider var mi, etki carpani }. shared/economy.js facilityCondition bu modulden gelir.
export const CONDITIONS = Object.freeze({
  ok: Object.freeze({ income: 1, upkeep: true, effect: 1 }),
  damaged: Object.freeze({ income: 0.5, upkeep: true, effect: 0.5 }),
  closed: Object.freeze({ income: 0, upkeep: false, effect: 0 }),
  destroyed: Object.freeze({ income: 0, upkeep: false, effect: 0 }),
  planned: Object.freeze({ income: 0, upkeep: false, effect: 0 }),
  // SPEC-v41 4.5: cevredeki birliklerden hesaplanir (shared/world-inputs.js siegeOf). Isgalde gelir ve etki yok, gider surer (isgal
  // ulkeye yaramasin); ablukada gelir dortte bir, limanin liman erisimi etkisi yok
  occupied: Object.freeze({ income: 0, upkeep: true, effect: 0 }),
  blockaded: Object.freeze({ income: 0.25, upkeep: true, effect: 1 }),
});

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

// SPEC-v36 2.2 tablosu: ikonun kendi status alani ile economy.state'in kotusu. Ayni agirlikta ikonun durumu once (yok edildi, planlanan), sonra kapali.
// economy.state yalniz kayitta damaged/closed olur; delege kopyasindaki economyView.state turetilmis degeri tasiyabilir.
// Cagiran { economy, status } da verebilir (delege kopyasinda economyView ile).
// siege (SPEC-v41 4.5): Map(tesis -> 'occupied' | 'blockaded'), yalniz calisan ya da hasarli tesiste gecer. 'occupied' economy.state'te
// de durabilir (Kriz Masasi "isgal edildi say" der) ve delege kopyasinda turetilmis degerdir.
export function facilityCondition(item, siege = null) {
  const status = item && typeof item.status === 'string' ? item.status : '';
  const e = item && isObj(item.economy) ? item.economy : null;
  const state = e && typeof e.state === 'string' ? e.state : '';
  if (status === 'destroyed' || state === 'destroyed') return 'destroyed';
  if (status === 'planned' || state === 'planned') return 'planned';
  if (state === 'closed') return 'closed';
  if (state === 'occupied') return 'occupied';
  if (siege && item && siege.has(item.id)) return siege.get(item.id);
  if (state === 'blockaded') return 'blockaded';
  if (status === 'damaged' || state === 'damaged') return 'damaged';
  return 'ok';
}

// Etki carpani: calisan 1, hasarli 0,5; kapali, yok edilmis, planlanan ve isgal altindaki 0
export function effectFactor(item, siege = null) {
  return CONDITIONS[facilityCondition(item, siege)].effect;
}

// ---------------------------------------------------------------- normalize (SPEC-v36 2.1)

// Tek satir: gecerliyse { section, key, amount }, degilse null. Derece: tam sayi, 1..3 basamak (isaretli). Kisi: tam sayiya yuvarlanir.
function effectRow(raw) {
  if (!isObj(raw) || typeof raw.section !== 'string' || typeof raw.key !== 'string') return null;
  const f = effectField(raw.section, raw.key);
  if (!f) return null;
  let amount = raw.amount;
  if (typeof amount !== 'number' || !Number.isFinite(amount)) return null;
  if (f.type === 'level' && !Number.isInteger(amount)) return null;
  if (f.type === 'count') amount = Math.round(amount);
  if (!amount) return null;
  // derece ve puan siniri dahil (3, 100); para, kisi ve sayi 1e15'in altinda
  const inclusive = f.type === 'level' || f.type === 'percent';
  if (inclusive ? Math.abs(amount) > f.amountMax : Math.abs(amount) >= f.amountMax) return null;
  return { section: f.section, key: f.key, amount };
}

// item.economy.effects. Dizi degilse ya da bossa null (alan yazilmaz). En cok EFFECTS_MAX satir; ayni hedef iki kez gelirse ilki
// kalir; gecersiz ve 0 olan satir duser.
export function normalizeEffects(raw) {
  if (!Array.isArray(raw)) return null;
  const out = [];
  const seen = new Set();
  for (const x of raw) {
    if (out.length >= EFFECTS_MAX) break;
    const row = effectRow(x);
    if (!row) continue;
    const id = `${row.section}.${row.key}`;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(row);
  }
  return out.length ? out : null;
}

// Iki etki listesi ayni mi (sira dahil; bos ve yok ayni)
export function sameEffects(a, b) {
  const x = normalizeEffects(a) || [];
  const y = normalizeEffects(b) || [];
  return x.length === y.length && x.every((r, i) => r.section === y[i].section && r.key === y[i].key && r.amount === y[i].amount);
}

// ---------------------------------------------------------------- dizin ve hesap (SPEC-v36 2.3)

// Haritadaki ikonlardan sahip -> katkilar: Map(owner -> [{ id, section, key, amount, factor }]). Yalniz isaret ikonunun ham economy
// alani okunur (delegenin kopyasinda economy yoktur: sunucunun hesapladigi etkin kart ikinci kez etkilenmez).
// siege: facilityCondition'in ikinci girdisi (isgal ve abluka).
export function effectsIndex(items, siege = null) {
  const out = new Map();
  for (const it of Array.isArray(items) ? items : []) {
    if (!it || it.type !== 'marker' || !isObj(it.economy)) continue;
    const owner = it.economy.owner;
    if (typeof owner !== 'string' || !owner) continue;
    const list = normalizeEffects(it.economy.effects);
    if (!list) continue;
    const condition = facilityCondition(it, siege);
    const factor = CONDITIONS[condition].effect;
    if (!out.has(owner)) out.set(owner, []);
    const into = out.get(owner);
    for (const e of list) {
      const shut = condition === 'blockaded' && e.section === 'welfare' && e.key === 'portAccess';
      into.push({ id: it.id, section: e.section, key: e.key, amount: e.amount, factor: shut ? 0 : factor });
    }
  }
  return out;
}

// Kayan nokta gurultusu (12,1 + 0,2) gosterime tasinmasin. Yalniz |v| < 1e9'da: daha buyukte v * 1e6 2^53'u asar ve yuvarlama
// deger uydururdu (182430775313181 -> ...181,03); o buyuklukte toplama gurultusu zaten ondalik basamaga inmez.
const tidy = (v) => (Math.abs(v) < 1e9 ? Math.round(v * 1e6) / 1e6 : v);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// card: hukumet karti (ham ya da delege kopyasi); contribs: effectsIndex(...).get(owner). Doner { card, explain }.
//   card     etkin kart: degisen bolumler kopyalanir, girdi degismez. Uygulanan etki yoksa ayni nesne doner.
//   explain  { 'bolum.alan': { base, value, sum, applied, parts: [{ id, amount, factor }], other, reason? } }
//            applied false ise reason 'noBase' (taban yok) ya da 'textBase' (sayi alaninda metin taban); deger uydurulmaz.
// Derece: gosterilen = kirp(taban + trunc(toplam), 0..5) (sifira dogru kesme). Sayi: taban + toplam, alanin sinirina kirpilir
// (sinir disindaki taban oldugu yerde kalir); kisi alaninda yuvarlanir; toplam 0 ise taban aynen. Bolumu olmayan (or. delegeye
// gitmeyen gizli bolum) alanda taban yoktur.
export function applyEffects(card, contribs) {
  const explain = {};
  if (!isObj(card) || !Array.isArray(contribs) || !contribs.length) return { card, explain };
  const byField = new Map();
  for (const c of contribs) {
    const f = c ? effectField(c.section, c.key) : null;
    if (!f || typeof c.amount !== 'number' || !Number.isFinite(c.amount)) continue;
    const id = `${f.section}.${f.key}`;
    if (!byField.has(id)) byField.set(id, { f, parts: [] });
    byField.get(id).parts.push({ id: c.id, amount: c.amount, factor: Number.isFinite(c.factor) ? c.factor : 1 });
  }
  const changed = new Map(); // bolum -> yeni bolum nesnesi
  for (const [id, { f, parts }] of byField) {
    const section = isObj(card[f.section]) ? card[f.section] : null;
    const base = section ? section[f.key] : undefined;
    const sum = tidy(parts.reduce((n, p) => n + p.amount * p.factor, 0));
    const row = { base, value: base, sum, applied: false, parts, other: 0 };
    if (f.type === 'level') {
      const i = levelIndex(base);
      if (i < 0) row.reason = 'noBase';
      else {
        row.applied = true;
        row.value = LEVEL_KEYS[clamp(i + Math.trunc(sum), 0, LEVEL_TOP)];
      }
    } else if (typeof base === 'number' && Number.isFinite(base)) {
      row.applied = true;
      // Toplam 0 (or. yok edilmis tesis) tabana dokunmaz. Kirpma araligi tabani da kapsar: sinir disindaki taban (dosyadan ya da
      // Kriz Masasinin senaryosundan, or. enflasyon 2500) sinira cekilmez; disari dogru etki yok sayilir, iceri dogru etki islenir.
      if (sum) {
        let v = clamp(tidy(base + sum), Math.min(f.min, base), Math.max(f.max, base));
        if (f.type === 'count') v = Math.round(v);
        row.value = v;
      }
    } else {
      row.reason = base === undefined || base === null || base === '' ? 'noBase' : 'textBase';
    }
    if (row.applied && row.value !== base) {
      if (!changed.has(f.section)) changed.set(f.section, { ...section });
      changed.get(f.section)[f.key] = row.value;
    }
    explain[id] = row;
  }
  if (!changed.size) return { card, explain };
  const out = { ...card };
  for (const [sec, obj] of changed) out[sec] = obj;
  return { card: out, explain };
}

// Delegasyona giden dokum (SPEC-v36 3): izleyicinin goremedigi ikonlarin payi tek 'other' toplamidir (kimlik, ad, sayi yok). Yalniz
// gizli ve etkisiz (carpan 0) katkisi olan alan hic yazilmaz (varligi sizmasin). canSeeItem verilmezse hicbir ikon adlandirilmaz.
export function explainForViewer(explain, canSeeItem) {
  const out = {};
  if (!isObj(explain)) return out;
  const sees = (id) => typeof canSeeItem === 'function' && canSeeItem(id) === true;
  for (const [id, row] of Object.entries(explain)) {
    if (!row || !Array.isArray(row.parts)) continue;
    const parts = row.parts.filter((p) => sees(p.id)).map((p) => ({ id: p.id, amount: p.amount, factor: p.factor }));
    const other = tidy(row.parts.filter((p) => !sees(p.id)).reduce((n, p) => n + p.amount * p.factor, 0));
    if (!parts.length && !other) continue;
    const next = { base: row.base, value: row.value, sum: row.sum, applied: row.applied, parts, other };
    if (row.reason) next.reason = row.reason;
    out[id] = next;
  }
  return out;
}
