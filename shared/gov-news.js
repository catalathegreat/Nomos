// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Iki an arasinda ulke durumlarinda ne degisti (docs/SPEC-v44.md 3.2):
// kayit karsilastirmasinin ulke satirlari (server/bulletins.js) ve "Bültene yaz" taslagi (public/js/eco-notify.js) ayni hesaptan.
// Bultene giren metin yalniz newsCards'in varsayilan gozunden kurulur: sunum ekraninin gordugu kartlar (PUBLIC_VIEWER). Gizli bolum, gizli
// devlet, ordunun ekonomiye etkisi ve masanin olay listesi oraya hic gelmez. Saf modul.
import { viewOfGov, econContextFor, canSeeEntity } from './visibility.js';
import { PUBLIC_VIEWER } from './public-viewer.js';
import { LEVELS, isStateKey, levelIndex, offMap } from './gov.js';
import { formatGameDate } from './schema.js';
import { joinBilingual } from './bulletin-text.js';

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
export const NEWS_KEYS = Object.freeze(['stability', 'budget', 'gdp', 'inflation', 'growth', 'rate']);
const NEWS_LINES = 6;
const BLOCK_CHARS = 700; // bir dilin satirlari; iki dil ve baslik bulten sinirina (2000) sigar

// Durumdaki kartlarin haberde gecen degerleri: Map(ulke -> { stability (0-5), budget, gdp, inflation, growth, rate (1 $ kac), cur, real }).
// state: { govs, items, layers, countries, factions, ..., settings }. viewOf(card): masanin gozu; verilmezse herkese acik kopya
export function newsCards(state, viewOf = null) {
  const out = new Map();
  const ctx = viewOf ? null : econContextFor(state, PUBLIC_VIEWER);
  const rates = isObj(state.settings) && isObj(state.settings.fx) && isObj(state.settings.fx.rates) ? state.settings.fx.rates : {};
  for (const [id, raw] of Object.entries(isObj(state.govs) ? state.govs : {})) {
    if (!isObj(raw) || offMap(state, id)) continue;
    const card = viewOf ? viewOf({ ...raw, id }) : viewOfGov(PUBLIC_VIEWER, raw, ctx);
    if (!card) continue;
    const E = isObj(card.econ) ? card.econ : {};
    const st = levelIndex(isObj(card.welfare) ? card.welfare.stability : undefined);
    const cur = typeof card.currency === 'string' ? card.currency : '';
    out.set(id, { stability: st < 0 ? null : st, budget: num(E.budget), gdp: num(E.gdp), inflation: num(E.inflation), growth: num(E.gdpGrowth),
      rate: Object.hasOwn(rates, cur) ? num(rates[cur].perUsd) : null, cur, real: isObj(raw.real) });
  }
  return out;
}

// Herkese acik ad { tr, en }: yalniz masada duran yeni ulke adi yazilmaz. baseOf(kod) -> { tr, en }
export function publicName(state, id, baseOf) {
  const ent = isStateKey(id) ? (state.items || []).find((x) => x.id === id) : isObj(state.countries) ? state.countries[id] : null;
  const open = ent && canSeeEntity(PUBLIC_VIEWER, ent, (state.layers || []).find((l) => l.id === ent.layerId));
  const [tr, en] = open ? (isStateKey(id) ? [ent.title, ent.titleEn] : [ent.name, ent.nameEn]) : [];
  return tr || en ? { tr: tr || en, en: en || tr } : baseOf(id) || { tr: id, en: id };
}

const pct = (a, b) => (b / a - 1) * 100;
// Yuvarlanmis ekranda ayni yazacak oynama degisiklik sayilmaz
const moved = (k, a, b) => {
  if (a === null || b === null) return a !== b;
  if (k === 'stability') return a !== b;
  if (k === 'inflation' || k === 'growth') return Math.abs(b - a) >= 0.1;
  return a === 0 || b === 0 ? a !== b : Math.abs(pct(a, b)) >= 0.5;
};
// Onem: derece, kasanin isareti, para, enflasyon, buyumenin isareti. 0: haber degeri yok (yalniz karsilastirma penceresinde yazar)
function weigh(d, x, y) {
  let n = 0;
  if (d.stability && x.stability !== null && y.stability !== null) n += 100 + 10 * Math.abs(y.stability - x.stability);
  if (d.budget && x.budget !== null && y.budget !== null && ((x.budget < 0) !== (y.budget < 0) || ranOut(x.budget, y.budget))) n += 60;
  if (lostPct(x, y) >= 5 || lostPct(x, y) <= -5) n += 30 + Math.min(20, Math.abs(lostPct(x, y)) / 5);
  if (d.inflation && x.inflation !== null && y.inflation !== null && Math.abs(y.inflation - x.inflation) >= 2) n += 20;
  if (turned(x.growth, y.growth)) n += 20;
  return n;
}
const ranOut = (a, b) => a >= 1 && Math.abs(b) < 1; // SPEC-v47 B2: kasasi biten ulke borclanir, eksiye inmez
const turned = (a, b) => a !== null && b !== null && Math.abs(b) >= 0.1 && ((a >= 0 && b < 0) || (a < 0 && b > 0));
// Paranin deger kaybi (%); ayni para ve iki kur da varsa
const lostPct = (x, y) => (x.cur === y.cur && x.rate > 0 && y.rate > 0 ? (1 - x.rate / y.rate) * 100 : 0);

// Degisen ulkeler, onemlisi once: [{ id, weight, from, to, keys } | { id, born: true } | { id, gone: true }]
export function newsDiff(before, after) {
  const out = [];
  for (const [id, to] of after) {
    const from = before.get(id);
    if (!from) { out.push({ id, born: true, weight: 90 }); continue; }
    const d = {};
    for (const k of NEWS_KEYS) if (moved(k, from[k], to[k]) && (k !== 'rate' || from.cur === to.cur)) d[k] = true;
    if (Object.keys(d).length) out.push({ id, from, to, keys: NEWS_KEYS.filter((k) => d[k]), weight: weigh(d, from, to) });
  }
  for (const id of before.keys()) if (!after.has(id)) out.push({ id, gone: true, weight: 80 });
  return out.sort((a, b) => b.weight - a.weight || (a.id < b.id ? -1 : 1));
}

const nf = (v, en) => Math.abs(v).toLocaleString(en ? 'en-GB' : 'tr-TR', { maximumFractionDigits: 1 });
export const newsPct = (v, en) => `${v <= -0.05 ? '-' : ''}${en ? `${nf(v, en)}%` : `%${nf(v, en)}`}`;
const level = (i, en) => (i === null ? (en ? 'unknown' : 'bilinmiyor') : LEVELS[i][en ? 'labelEn' : 'label']);

// Ulkenin haber degeri olan degisiklikleri, tek dilde kisa sozler: ["istikrar Orta → Yok", "kasa eksiye düştü", "para birimi %87 değer yitirdi"]
export function newsParts({ from, to, keys }, en) {
  const out = [];
  if (keys.includes('stability')) out.push(`${en ? 'stability' : 'istikrar'} ${level(from.stability, en)} → ${level(to.stability, en)}`);
  if (from.budget !== null && to.budget !== null && (from.budget < 0) !== (to.budget < 0)) {
    out.push(to.budget < 0 ? (en ? 'the treasury went into the red' : 'kasa eksiye düştü') : (en ? 'the treasury is back in the black' : 'kasa artıya geçti'));
  }
  if (from.budget !== null && to.budget !== null && ranOut(from.budget, to.budget)) out.push(en ? 'the treasury ran out' : 'kasa boşaldı');
  const lost = lostPct(from, to);
  if (Math.abs(lost) >= 5) {
    const gain = (from.rate / to.rate - 1) * 100;
    out.push(lost > 0 ? (en ? `the currency lost ${newsPct(lost, en)} of its value` : `para birimi ${newsPct(lost, en)} değer yitirdi`)
      : (en ? `the currency gained ${newsPct(gain, en)}` : `para birimi ${newsPct(gain, en)} değer kazandı`));
  }
  if (from.inflation !== null && to.inflation !== null && Math.abs(to.inflation - from.inflation) >= 2) {
    out.push(`${en ? 'inflation' : 'enflasyon'} ${newsPct(from.inflation, en)} → ${newsPct(to.inflation, en)}`);
  }
  if (turned(from.growth, to.growth)) out.push(to.growth < 0 ? (en ? 'the economy started to shrink' : 'ekonomi küçülmeye başladı') : (en ? 'the economy is growing again' : 'ekonomi yeniden büyüyor'));
  return out;
}

// Bulten satirlari: herkese acik iki goruntuden [{ tr, en }], onemlisi once. Kurulan ve kalkan ulke durumu, gercek verilere gecis haber degildir.
// Doner { lines, more: sigmayan ulke sayisi }
export function newsLines(before, after, nameOf, max = NEWS_LINES) {
  const rows = newsDiff(before, after).filter((x) => x.from && x.weight > 0 && x.from.real === x.to.real);
  const lines = rows.slice(0, max).map((x) => { const n = nameOf(x.id); return { tr: `${n.tr}: ${newsParts(x, false).join(', ')}.`, en: `${n.en}: ${newsParts(x, true).join(', ')}.` }; });
  return { lines, more: rows.length - lines.length };
}

// Satirlar iki dilde { tr, en }; satir yoksa null. Sigmayan satir atilir, sayisi yazilir
export function newsBlock({ lines, more }) {
  if (!lines.length) return null;
  const long = (n) => ['tr', 'en'].some((k) => lines.slice(0, n).reduce((x, l) => x + l[k].length + 1, 0) > BLOCK_CHARS);
  let n = lines.length;
  while (n > 1 && long(n)) n--;
  const left = more + lines.length - n;
  const tail = left ? { tr: `${left} ülkede daha değişiklik var.`, en: `${left} more ${left === 1 ? 'country' : 'countries'} changed.` } : null;
  return Object.fromEntries(['tr', 'en'].map((k) => [k, [...lines.slice(0, n).map((l) => l[k]), ...(tail ? [tail[k]] : [])].join('\n')]));
}

// Tarih ilerleyince "Bültene yaz" taslagi: iki dil, tek kutu. Masa duzenler, kimin gorecegini secer ve kendi gonderir
export function dateNewsText(news, from, to) {
  const head = (en) => `${en ? 'Around the world' : 'Dünyada neler oldu'}, ${[from, to].map(formatGameDate).filter(Boolean).join(' - ')}`;
  const body = newsBlock(news) || { tr: 'Ülkelerde öne çıkan bir değişiklik yok.', en: 'No major change in the countries.' };
  return joinBilingual(`${head(false)}\n${body.tr}`, `${head(true)}\n${body.en}`);
}
