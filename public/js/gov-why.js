// Zorby Map: kurgusal Model BM kriz haritasi. Ulke durumunun "Neden?" sayfasi (docs/SPEC-v39.md 6.1, 7.2, 7.7): bir degerin dokumu
// (Kriz Masasi tabani, tesis etkisi, bag paylari, toplam tavan, zamanla kayma, sinira kirpma) ve satirlarin toplami ekrandaki degerdir.
// Satirlar shared/econ-link.js LINKS tablosundaki iki dilli cumlelerden uretilir; "Neyi etkiler / neyden etkilenir" ayni tablodan
// okunur (ayri bag haritasi cizilmez). Kriz Masasi "Sabitle" ve "Yeni denge" der; delegasyon sunucunun gonderdigi dokumu salt okunur
// gorur; oteki izleyiciye dokum gitmez. Butun katsayilar ve ornekler komitenin kurgusudur. Zararsiz kod.
import { el, modal } from './ui.js';
import { markLocal, markWrite } from './offline.js';
import { t, label } from '/shared/i18n.js';
import { govField, LEVELS } from '/shared/gov.js';
import {
  LINK_BY_ID, LINKS, WHY_TEXT, TARGET_CAPS, PINNABLE, RULES, BAND_NAMES, linkPhrase, linksFrom, linksTo, whySum, whyValue,
} from '/shared/econ-link.js';
import * as EL from '/shared/econ-link.js';
import * as M from './gov-model.js';

const num = (v) => typeof v === 'number' && Number.isFinite(v);
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const fmt = (o) => new Intl.NumberFormat(M.LOCALE, o);

// Dugum adi (alan disi baglar dahil; tablo gov-model.js'te, kaldirac onizlemesi de ayni adlari yazar)
export function nodeName(key) {
  const n = M.nodeName(key);
  if (n) return n;
  // liste suruculeri (dis iliskiler, bolgeler, guvenlik kurumlari): adi motorun tablosunda, cumle icinde kucuk harfle
  const d = isObj(EL.DRIVER_NAMES) && EL.DRIVER_NAMES[key] ? label(EL.DRIVER_NAMES[key]) : '';
  return d ? d.slice(0, 1).toLocaleUpperCase(M.LOCALE) + d.slice(1) : String(key);
}

// Derece kurallarinin bantlari hangi degerden okunur: bant -> Neden? sayfasi acilacak dugum
const BAND_NODE = Object.freeze({
  inf: 'econ.inflation', un: 'calc.unemploymentRate', cash: 'econ.budget', wage: 'calc.purchasingPower', debt: 'calc.interestToIncome', lv: 'health.cleanWater',
  war: 'calc.warFatigue', crisis: 'calc.crisis', unrest: 'crises', cut: 'ties.sanction', // SPEC-v41, SPEC-v42, SPEC-v46 O15
});
// SPEC-v41 2.3: gostergenin baglardaki adi (kadranin Neden? sayfasi ayni baglari yazar)
const SHOCK_OF = Object.freeze({ 'calc.warFatigue': 'shocks.war', 'calc.crisis': 'shocks.crisis' });
const SCORE_OF = Object.freeze({ 'shocks.war': 'calc.warFatigue', 'shocks.crisis': 'calc.crisis' });
// Bantlarin suruculeri: alan -> bantlar ("Neyi etkiler: istikrar (ay başında)")
const BAND_DRIVERS = Object.freeze({
  inf: ['econ.inflation'], un: ['calc.unemploymentRate', 'econ.unemployed', 'econ.laborForce'], cash: ['econ.budget', 'money.monthly'],
  wage: ['calc.purchasingPower', 'econ.avgWage', 'econ.minWage', 'model.price'],
  debt: ['calc.interestToIncome', 'econ.interestRate', 'econ.debt', 'loans', 'money.int', 'money.fxi'], lv: ['health.sanitation', 'health.cleanWater'],
  unrest: ['crises'], war: ['shocks.war'], crisis: ['shocks.crisis'], // SPEC-v41: sarsintinin sayfasi bag tablosundaki dugumuyle acilir
});

// Oyun tarihi ilerledikce zaman katmaninin (shared/econ-time.js) yuruttugu degerler: alan -> onu yuruten dugumler
const TIME_FROM = Object.freeze({
  'econ.budget': ['money.monthly'],
  'econ.gdp': ['econ.gdpGrowth', 'econ.inflation'],
  ...Object.fromEntries(['population', 'laborForce', 'employed', 'unemployed', 'subsistence', 'dependents'].map((k) => [`econ.${k}`, ['econ.popGrowth']])),
});

// "Neyi etkiler / neyden etkilenir": { to: [{ key, name }], from: [...] }. Motorun LINKS ve RULES tablolarindan okunur (bag adi ve
// sayisi burada yazili degildir); yinelenmez, derece kurallari "ay başında" notuyla. key: adi tiklaninca acilacak Neden? sayfasi.
export function affectsOf(key) {
  const to = [];
  const from = [];
  const add = (list, k, name) => { if (name && k !== key && !list.some((x) => x.name === name)) list.push({ key: k, name }); };
  for (const id of linksFrom(SHOCK_OF[key] || key)) for (const k of LINK_BY_ID[id].to) add(to, k, nodeName(k));
  for (const id of linksTo(key)) for (const k of LINK_BY_ID[id].from) add(from, SCORE_OF[k] || k, nodeName(k));
  const inTime = (k) => t('{f} (tarih ilerledikçe)', '{f} (as the date moves on)', { f: nodeName(k) });
  for (const k of TIME_FROM[key] || []) add(from, k, inTime(k));
  for (const [k, src] of Object.entries(TIME_FROM)) if (src.includes(key)) add(to, k, inTime(k));
  for (const r of RULES) {
    if (r.target === key) {
      // surucu bir bant ("inf") ya da dogrudan bir alan / liste adidir ("welfare.judiciary", "regions")
      for (const u of r.uses) {
        if (BAND_NODE[u]) add(from, BAND_NODE[u], nodeName(BAND_NODE[u]));
        else if (u.includes('.') || !BAND_NAMES[u] || isObj(EL.DRIVER_NAMES && EL.DRIVER_NAMES[u])) add(from, u, nodeName(u));
        else add(from, '', label(BAND_NAMES[u]));
      }
    } else if (r.uses.some((u) => u === key || (SHOCK_OF[key] && BAND_NODE[u] === key) || (BAND_DRIVERS[u] || []).includes(key))) {
      add(to, r.target, t('{f} (ay başında)', '{f} (at the start of the month)', { f: nodeName(r.target) }));
    }
  }
  return { to, from };
}

// Alanin turu: 'level' | 'percent' | 'money' | 'count' | 'number'
function kindOf(key) {
  const [sec, k] = String(key).split('.');
  const f = govField(sec, k);
  return f ? f.type : 'number';
}

const levelName = (i) => (i >= 0 && i < LEVELS.length ? label(LEVELS[i]) : '');
const levelIdx = (v) => LEVELS.findIndex((l) => l.key === v);

// Degerin gosterimi (toplam ve taban) ve isaretli pay
function shownValue(kind, v, currency) {
  if (kind === 'level') return typeof v === 'string' ? M.levelLabel(v) : levelName(v);
  if (!num(v)) return '';
  if (kind === 'percent') return t('%{n}', '{n}%', { n: fmt({ maximumFractionDigits: 2 }).format(v) });
  if (kind === 'money') return M.moneyText(v, currency);
  if (kind === 'count') return M.moneyText(Math.round(v));
  return fmt({ maximumFractionDigits: 2 }).format(v);
}
function shownDelta(kind, v, currency) {
  if (!num(v)) return '';
  if (kind === 'level') return t('{v} basamak', Math.abs(v) === 1 ? '{v} step' : '{v} steps', { v: fmt({ signDisplay: 'exceptZero' }).format(v) });
  if (kind === 'percent') return t('{v} puan', '{v} pts', { v: fmt({ maximumFractionDigits: 2, minimumFractionDigits: 2, signDisplay: 'exceptZero' }).format(v) });
  if (kind === 'money') return M.signedMoney(v, currency) || '0';
  if (kind === 'count') return fmt({ maximumFractionDigits: 0, signDisplay: 'exceptZero' }).format(Math.round(v));
  return fmt({ maximumFractionDigits: 2, signDisplay: 'exceptZero' }).format(v);
}

// Bag satirinin cumlesi: "Kur %20 değer kaybetti" (+ gecici notu)
function linkText(l) {
  const p = linkPhrase(l.id, l.d);
  return p ? label(p) : l.id;
}

// SPEC-v48: GSYIH'si girilmemis ulkede borc yuku neye gore olculdu (econView calc.loadBy)
const LOAD_TAG = Object.freeze({ income: t(' (gelire göre)', ' (against income)'), expense: t(' (gidere göre)', ' (against spending)') });
// Dokum satirlari. row: econView why satiri ({ base, fac, links, cap, off, clip, pinned, held, derived, value }). eqWhy: derece kaymasinin
// bant nedenleri. Doner { kind, lines: [{ key, text, v, shown, note }], value, shown, sum }. sum (satir toplami) === value.
export function whyLines(key, row, { currency = '', eqWhy = null, eq = null, loadBy = '' } = {}) {
  if (!isObj(row)) return null;
  const kind = typeof row.base === 'string' || typeof row.value === 'string' ? 'level' : kindOf(key);
  const lines = [];
  const baseV = kind === 'level' ? levelIdx(row.base) : row.base;
  lines.push({ key: 'base', text: label(row.derived ? WHY_TEXT.derived : WHY_TEXT.base), v: baseV, shown: shownValue(kind, kind === 'level' ? row.base : row.base, currency) });
  const effects = []; // etki satirlari: en etkilisi once (esitlikte motorun sirasi)
  if (row.fac) effects.push({ key: 'fac', text: label(WHY_TEXT.fac), v: row.fac, shown: shownDelta(kind, row.fac, currency) });
  for (const l of row.links || []) {
    if (num(l.v) && Math.abs(l.v) < 1e-9) continue; // surucusu oynamamis bag satir degildir ("Faiz 0 puan yükseldi" yazilmaz)
    const def = LINK_BY_ID[l.id];
    effects.push({ key: l.id, text: linkText(l), v: l.v, shown: shownDelta(kind, l.v, currency), note: [def && def.note ? label(def.note) : '', l.blank ? t('başlangıç derecesi bilinmiyor', 'its starting level is unknown') : ''].filter(Boolean).join(', ') });
  }
  if (row.off) {
    // nedenler hedefin nedenleridir: kayma ters yonde kalmissa (etken degisti) onu aciklamaz
    const why = Array.isArray(eqWhy) && eqWhy.length && !(num(eq) && eq * row.off < 0) ? eqWhy.map((b) => (BAND_NAMES[b] ? label(BAND_NAMES[b]) : b) + (b === 'cash' ? LOAD_TAG[loadBy] || '' : '')).join(', ') : '';
    effects.push({ key: 'off', text: label(WHY_TEXT.off), v: row.off, shown: shownDelta(kind, row.off, currency), note: why });
  }
  effects.sort((p, q) => Math.abs(q.v) - Math.abs(p.v));
  lines.push(...effects);
  // tavan ve sinir duzeltmeleri hep sonda ve acikta: "bu kadar etki vardi, su kadari sayildi"
  if (row.cap) {
    const cap = TARGET_CAPS[key];
    lines.push({ key: 'cap', text: label(WHY_TEXT.cap).replace('{d}', num(cap) ? String(cap) : ''), v: row.cap, shown: shownDelta(kind, row.cap, currency) });
  }
  if (row.clip) lines.push({ key: 'clip', text: label(WHY_TEXT.clip), v: row.clip, shown: shownDelta(kind, row.clip, currency) });
  const held = row.pinned && Array.isArray(row.held) ? row.held.map((l) => ({ key: `held.${l.id}`, text: linkText(l), v: 0, shown: shownDelta(kind, l.v, currency), note: label(WHY_TEXT.pinned), held: true })) : [];
  lines.push(...held);
  const value = kind === 'level' ? levelIdx(row.value) : row.value;
  let sum = whySum(row);
  if (kind === 'level' && sum !== null) sum = Math.round(sum);
  return { kind, lines, value, sum, shown: shownValue(kind, kind === 'level' ? row.value : row.value, currency), pinned: !!row.pinned };
}

// Satir toplami ekrandaki degere esit mi (kabul 7): sayida 1e-6 goreli, derecede tam
export function whyAddsUp(row) {
  const s = whySum(row);
  const v = whyValue(row);
  if (!num(s) || !num(v)) return false;
  return Math.abs(s - v) <= Math.max(1e-9, Math.abs(v) * 1e-6);
}

// (?) dugmesi: data-field gov.why.<bolum>.<alan>
export function whyButton(key, name, onOpen) {
  const text = t('{f}: neden bu değer?', '{f}: why this value?', { f: name });
  return markLocal(el('button.gov-why-btn', {
    type: 'button', dataset: { field: `gov.why.${key}` }, title: text, 'aria-label': text,
    onclick: (e) => { if (e && typeof e.stopPropagation === 'function') e.stopPropagation(); onOpen(); },
  }, '?'));
}

// SPEC-v39 6.1: cok bag olunca sayfa okunur kalsin. Taban ve en etkili satirlar acikta, kucukler "Öteki etkiler (n)" altinda katli;
// katli satirin yaninda toplami yazar, boylece acik satirlar + katli toplam yine ekrandaki degerdir. Tek satir katlanmaz.
export const WHY_OPEN_MAX = 5;
const FIXED_LINES = new Set(['base', 'cap', 'clip']);
export function foldWhy(w, max = WHY_OPEN_MAX) {
  const effects = w.lines.filter((l) => !FIXED_LINES.has(l.key) && !l.held);
  if (effects.length <= max + 1) return { open: w.lines, folded: [], sum: 0 };
  const folded = effects.slice(max);
  const drop = new Set(folded);
  return { open: w.lines.filter((l) => !drop.has(l)), folded, sum: folded.reduce((n, l) => n + (num(l.v) ? l.v : 0), 0) };
}

function lineNode(ln) {
  return el(`li.gov-why-line${ln.held ? '.held' : ''}`, { dataset: { line: ln.key } },
    el('span.gov-why-text', {}, ln.text, ln.note ? el('span.gov-why-note', {}, ln.note) : null),
    el('span.gov-why-val', {}, ln.shown));
}

// Dokumun listesi: taban, en etkili satirlar, katli "öteki etkiler", duzeltmeler ve toplam
function whyList(w, currency) {
  const f = foldWhy(w);
  const list = el('ul.gov-why-list', {});
  const tail = [];
  for (const ln of f.open) {
    if (FIXED_LINES.has(ln.key) && ln.key !== 'base') tail.push(ln); else if (!ln.held) list.append(lineNode(ln)); else tail.push(ln);
  }
  if (f.folded.length) {
    list.append(el('li.gov-why-rest', { dataset: { line: 'rest' } }, el('details', {},
      el('summary', { dataset: { field: 'gov.why.rest' } }, el('span.gov-why-text', {}, t('Öteki etkiler ({n})', 'Other effects ({n})', { n: f.folded.length })),
        el('span.gov-why-val', {}, shownDelta(w.kind, w.kind === 'level' ? Math.round(f.sum) : f.sum, currency) || '0')),
      el('ul.gov-why-list', {}, ...f.folded.map(lineNode)))));
  }
  for (const ln of tail) list.append(lineNode(ln));
  list.append(el('li.gov-why-line.total', { dataset: { line: 'total' } },
    el('span.gov-why-text', {}, t('Ekrandaki değer', 'Shown value')), el('span.gov-why-val', {}, w.shown)));
  return list;
}

// Su an degeri oynatan suruculer (dokumdeki baglarin surucusu ve ay basi hedefinin nedeni): listede once onlar yazar
const bandNode = (u) => BAND_NODE[u] || u;
function activeDrivers(pg) {
  const out = new Set();
  const row = isObj(pg.row) ? pg.row : {};
  for (const l of [...(row.links || []), ...(row.held || [])]) {
    if (!num(l.v) || Math.abs(l.v) < 1e-9) continue;
    for (const k of isObj(l.d) && Array.isArray(l.d.of) ? l.d.of : (LINK_BY_ID[l.id] || { from: [] }).from) out.add(k);
  }
  for (const u of Array.isArray(pg.eqWhy) ? pg.eqWhy : []) out.add(bandNode(u));
  return out;
}

// "Neyden etkilenir: [Kur] [Faiz oranı] ve 9 değer daha": adi tiklaninca o degerin Neden? sayfasi ayni pencerede acilir (acilamayan ad
// duz yazidir). Uzun liste katlanir; su an etkili olanlar once.
const AFF_MAX = 6;
function affLine(title, items, canGo, onGo, side, first = new Set()) {
  if (!items.length) return null;
  const list = [...items.filter((x) => first.has(x.key)), ...items.filter((x) => !first.has(x.key))];
  const names = (a) => a.flatMap((x, i) => [i ? ', ' : '', x.key && canGo(x.key)
    ? markLocal(el('button.gov-why-link', { type: 'button', dataset: { field: `gov.why.go.${x.key}` }, onclick: () => onGo(x.key) }, x.name)) : x.name]);
  const cut = list.length > AFF_MAX + 1 ? AFF_MAX : list.length;
  return el('div.gov-why-aff', { dataset: { aff: side } }, el('b', {}, title), ' ', ...names(list.slice(0, cut)),
    cut < list.length ? el('details.gov-why-more', {}, el('summary', { dataset: { field: `gov.why.${side}.more` } }, M.moreText(list.length - cut)), ...names(list.slice(cut))) : null);
}

// Bir adimin butun sonuclari (kaldirac onizlemesinin "ve n değer daha" dugmesi): { title, fx: M.viewEffects sonucu }
function effectsBlock(e) {
  if (!e || !isObj(e.fx)) return null;
  const rows = [...e.fx.rows.map((r) => [r.name, r.text]), ...e.fx.month.map((r) => [t('{f} (ay başında)', '{f} (at the start of the month)', { f: r.name }), r.text])];
  return el('section.gov-why-effects', { dataset: { part: 'effects' } }, el('h5.gov-block-title', {}, e.title),
    rows.length ? el('ul.gov-why-list', {}, ...rows.map(([n, v]) => el('li.gov-why-line', {}, el('span.gov-why-text', {}, n), el('span.gov-why-val', {}, v)))) : null);
}

// Kasanin ve aylik netin kalemleri: gelir, tesisler, gider, faizler ve toplam
function netList(net, currency) {
  const line = (text, v, cls = '') => el(`li.gov-why-line${cls}`, {}, el('span.gov-why-text', {}, text), el('span.gov-why-val', {}, v));
  return el('section.gov-why-effects', { dataset: { part: 'net' } }, el('h5.gov-block-title', {}, t('Her ay', 'Every month')),
    el('ul.gov-why-list', {}, ...[...net.plus, ...net.minus].map((p) => line(p.label, M.netItemText(p.value, net.monthly, currency))),
      line(t('Aylık net', 'Monthly net'), M.signedMoney(Math.round(net.monthly), currency) || '0', '.total')));
}

// Tabloda formulu olmayan kurallar tek cumleyle (SPEC-v40 D-04, E-05, E-08, E-10): sayfanin degerinin altinda yazar
const PAGE_NOTES = Object.freeze({
  'econ.debtDue': t('Kaleme bölünmemiş borcun bu yılki payı. Yenilenir: kasadan düşmez, borç aynı kalır.', 'The share of the debt not split into items that falls due this year. It is renewed: nothing leaves the treasury and the debt stays the same.'),
  'calc.dueThisYear': t('Yalnız anapara; faiz ayrı yazar. Kalemlerin vadesi gelince kasadan düşer, kaleme bölünmemiş borcun payı yenilenir.', 'Principal only; interest is shown separately. Items are paid from the treasury when due; the share of the debt not split into items is renewed.'),
  'calc.renewThisYear': t('Yenilenir: kasadan düşmez, borç aynı kalır.', 'It is renewed: nothing leaves the treasury and the debt stays the same.'),
  'calc.totalDebt': t('Kaleme bölünmemiş borç, borç kalemleri ve (kasa eksiyse) eksi kasa birlikte. İç borcu bilinmeyen ülkede yalnız komite başından beri alınan borç sayılır.', 'Debt not split into items, debt items and, if the treasury is negative, the negative treasury. Where the domestic debt is unknown, only what was borrowed since the committee began is counted.'),
  'money.int': t('Politika faizi değişince borcun ortalama faizi ona her yıl yaklaşık dörtte bir yaklaşır. Eksi kasa da faiz işletir. Borç oranı açılıştakini 25 puandan çok aşınca yeni borç daha pahalıdır.', 'When the interest rate changes, the average rate on the debt moves about a quarter of the way to it each year. A negative treasury also costs interest. Once the debt ratio passes its starting level by more than 25 points, new debt is dearer.'),
  'welfare.stability': t('Kasanın boşalması istikrarı tek başına indirmez: açık iç borca yazılır. Borcun GSYİH\'ye oranı alışılmışın 15 puan üstüne çıkınca bir, 40 puan üstüne çıkınca iki basamak iner; faiz yükü de ayrıca sayılır. Enflasyon %10\'u aşarken kasanın ya da borç yükünün düzelmesi istikrarı artırmaz.', 'An empty treasury does not lower stability by itself: the shortfall becomes domestic debt. Once the debt ratio is 15 points above what is usual for the country it drops one step, at 40 points two; the interest burden counts as well. While inflation is above 10%, a better treasury or lighter debt does not raise stability.'),
  'econ.gdpGrowth': t('Düşük faizin büyümeye katkısı ekonomi ona alıştıkça yaklaşık 15 ayda söner. Düşük faiz, düşük vergi ve harcama büyümeyi birlikte en çok 1,5 puan artırır.', 'The boost from a low interest rate fades in about 15 months as the economy gets used to it. A low interest rate, low taxes and spending together add at most 1.5 points to growth.'),
  'econ.budget': t('Kasa boşalınca aylık açık iç borca yazılır. Ek borç GSYİH\'nin 60 puanını aşarsa ya da faiz gelirin yarısını geçerse borç veren kalmaz ve kasa eksiye iner. Eksi kasa altı aylık geliri aşınca ülke ay başında dış ödemelerini durdurur: parası değer yitirir, fiyatlar artar, büyüme düşer. Eksi kasa 24 aylık gelirden büyümez, üstü ödenmeyen giderdir.', 'Once the treasury is empty, the monthly shortfall becomes domestic debt. If the extra debt passes 60 points of GDP or interest takes more than half of income, nobody lends and the treasury goes negative. When the negative treasury passes six months of income, the country stops foreign payments at the start of the month: its currency loses value, prices rise and growth falls. The negative treasury stops at 24 months of income; anything above that is unpaid spending.'),
  'money.fac': t('Tesislerin neti GSYİH\'nin %15\'ini (ya da başlangıçtaki payını) aşınca üstü yarım sayılır.', 'When the net income of facilities passes 15% of GDP (or its starting share), the part above it counts half.'),
  'econ.foreignOwnership': t('Borç oranı açılıştakini 25 puandan çok aşınca yatırımcı çekilir; borç tavanı da aşıldıysa iki kat.', 'Investors pull back when the debt ratio passes its starting level by more than 25 points, twice as fast if the debt limit is exceeded too.'),
  'calc.warFatigue': t('Çatışmalarda ölen, yaralanan ve esir düşen askerler ile sivil kayıp yorar. Her altı oyun ayında yarıya iner.', 'Soldiers killed, wounded or captured in battle and civilian losses tire the country. It halves every six game months.'),
  fx: t('Her ay başında enflasyon farkı kadar kendiliğinden kayar. Reel faizi düşen, istikrarı azalan ya da borcunu ödeyemeyen ülkede biraz daha hızlı değer yitirir (para başka ülkeyle ortak değilse). Kriz Masası kuru her zaman değiştirebilir.', 'It moves by itself with the inflation gap at the start of each month. It loses value a little faster when real interest falls, stability drops or the country cannot pay its debt (unless the currency is shared). The Crisis Staff can change the rate at any time.'),
});

// SPEC-v48: ayni iki kural, GSYIH'si girilmemis ulkede ({m}: gelir ya da aylik gider)
const LOAD_NOTES = Object.freeze({
  'welfare.stability': (m) => t('Kasanın boşalması istikrarı tek başına indirmez: açık iç borca yazılır. {m} Alışılmış borcun üstü 15 puanı geçince bir, 40 puanı geçince iki basamak iner; faiz yükü de ayrıca sayılır. Enflasyon %10\'u aşarken kasanın ya da borç yükünün düzelmesi istikrarı artırmaz.', 'An empty treasury does not lower stability by itself: the shortfall becomes domestic debt. {m} Once the debt above what is usual for the country passes 15 points it drops one step, at 40 points two; the interest burden counts as well. While inflation is above 10%, a better treasury or lighter debt does not raise stability.', { m }),
  'econ.budget': (m) => t('Kasa boşalınca aylık açık iç borca yazılır. {m} Yük 60 puanı aşarsa ya da faiz gelirin yarısını geçerse borç veren kalmaz ve kasa eksiye iner. Eksi kasa altı aylık geliri aşınca ülke ay başında dış ödemelerini durdurur. Eksi kasa 24 aylık gelirden büyümez, üstü ödenmeyen giderdir.', 'Once the treasury is empty, the monthly shortfall becomes domestic debt. {m} If the burden passes 60 points or interest takes more than half of income, nobody lends and the treasury goes negative. When the negative treasury passes six months of income, the country stops foreign payments at the start of the month. The negative treasury stops at 24 months of income; anything above that is unpaid spending.', { m }),
});
const LOAD_BY = Object.freeze({
  income: t('GSYİH girilmediği için borç yükü ülkenin gelirine göre ölçülür.', 'GDP is not entered, so the debt burden is measured against income.'),
  expense: t('GSYİH ve gelir girilmediği için borç yükü aylık gidere göre ölçülür.', 'GDP and income are not entered, so the debt burden is measured against monthly spending.'),
});

// SPEC-v43: borcu gercek ortalama faiziyle baslayan ulke
const OWN_RATE_NOTE = t('Borcun ortalama faizi politika faizinden ayrıdır. Politika faizi kaç puan oynarsa borcunki de zamanla o kadar oynar, her yıl yaklaşık dörtte biri. Eksi kasa da faiz işletir.', 'The average rate on the debt is separate from the interest rate. When the interest rate moves, the rate on the debt moves by the same number of points over time, about a quarter of it each year. A negative treasury also costs interest.');

// Neden? sayfasi. pageOf(key) -> { name, row, shown, currency, eqWhy, eq, pinnable, start (baslangic kaynagi), ownRate, loadBy } ya da null (o dugumun gosterilecek degeri yok).
// row yoksa yalniz deger ve bag listesi yazilir (kur, aylik net kalemi, surucu alan). effects: ilk sayfanin ustunde bir adimin butun
// sonuclari. desk: Kriz Masasi (Sabitle, Yeni denge). Doner: kapaninca cozulen Promise.
export function openWhy({ key, pageOf, effects = null, desk = false, modelOn = false, onPin = null, onRebase = null }) {
  if (!pageOf(key)) return Promise.resolve(null);
  const body = el('div.gov-why', {});
  const trail = []; // geri donulecek sayfalar
  let cur = key;
  let box = null;
  let close = () => {};
  const canGo = (k) => k !== cur && !!pageOf(k);
  const go = (k) => { trail.push(cur); cur = k; paint(true); };
  function paint(moved = false) {
    const pg = pageOf(cur);
    const w = pg.row ? whyLines(cur, pg.row, { currency: pg.currency, eqWhy: pg.eqWhy, eq: pg.eq, loadBy: pg.loadBy }) : null;
    const dir = M.fieldDirection(...cur.split('.'));
    const aff = affectsOf(cur);
    body.replaceChildren();
    const back = trail.length ? markLocal(el('button.btn.sm.ghost.gov-why-back', {
      type: 'button', dataset: { field: 'gov.why.back' }, onclick: () => { cur = trail.pop(); paint(true); },
    }, t('Geri: {f}', 'Back: {f}', { f: (pageOf(trail[trail.length - 1]) || {}).name || '' }))) : null;
    const add = (...nodes) => { for (const n of nodes) if (n) body.append(n); };
    add(back, el('p.gov-why-head', {}, el('b', {}, pg.name), ' ', w ? w.shown : pg.shown || '', dir !== 'neutral'
      ? el('span.gov-why-dir', {}, dir === 'good' ? t('(yüksek iyi)', '(higher is better)') : t('(yüksek kötü)', '(higher is worse)')) : null));
    if (pg.start) add(el('p.gov-src-note', { dataset: { line: 'start' } }, pg.start)); // SPEC-v43 4.2
    if (cur === key) add(effectsBlock(effects));
    if (w && (w.lines.length > 1 || pg.row.derived)) add(whyList(w, pg.currency));
    else if (w) {
      add(el('p.gov-note', { dataset: { line: 'plain' } }, TIME_FROM[cur] && !linksTo(cur).length
        ? t('Başlangıcını Kriz Masası yazar; oyun tarihi ilerledikçe kendiliğinden değişir.', 'The Crisis Staff sets the starting value; it changes by itself as the game date moves on.')
        : aff.from.length ? t('Şu an bu değere etki eden bir pay yok: değer tabanın kendisi.', 'Nothing adds to this value right now: it is the baseline itself.')
        : t('Bu değeri Kriz Masası belirler.', 'The Crisis Staff sets this value.')));
    }
    const rule = cur === 'money.int' && pg.ownRate ? OWN_RATE_NOTE : LOAD_BY[pg.loadBy] && LOAD_NOTES[cur] ? LOAD_NOTES[cur](LOAD_BY[pg.loadBy]) : PAGE_NOTES[cur];
    if (rule) add(el('p.gov-note', { dataset: { line: 'rule' } }, rule));
    if (pg.net && (pg.net.plus.length || pg.net.minus.length)) add(netList(pg.net, pg.currency));
    if (w && w.pinned) add(el('p.gov-note', {}, t('Sabitlendi: bağ payları bu değere uygulanmıyor.', 'Pinned: link effects are not applied to this value.')));
    // derecede hedef ve yon (SPEC-v39 4.4): "hedef Düşük: ay başında bir basamak iner"
    if (w && w.kind === 'level' && num(pg.eq)) {
      const off = num(pg.row.off) ? pg.row.off : 0;
      if (pg.eq !== off) {
        const target = levelName(Math.max(0, Math.min(LEVELS.length - 1, w.value + (pg.eq - off))));
        add(el('p.gov-why-eq', {}, pg.eq < off
          ? t('Hedef {l}: ay başında bir basamak iner.', 'Target {l}: it moves down one step at the start of the month.', { l: target })
          : t('Hedef {l}: ay başında bir basamak çıkar.', 'Target {l}: it moves up one step at the start of the month.', { l: target }),
        Array.isArray(pg.eqWhy) && pg.eqWhy.length && (pg.eq - off) * pg.eq > 0 ? ` ${t('Nedeni: {l}.', 'Because of: {l}.', { l: pg.eqWhy.map((u) => nodeName(bandNode(u))).join(', ') })}` : ''));
      }
    }
    add(affLine(t('Neyden etkilenir:', 'Affected by:'), aff.from, canGo, go, 'from', activeDrivers(pg)), affLine(t('Neyi etkiler:', 'Affects:'), aff.to, canGo, go, 'to'));
    if (desk && modelOn) {
      const btns = el('div.gov-why-actions', {});
      const at = cur;
      if (w && PINNABLE.includes(cur) && onPin) {
        btns.append(markWrite(el('button.btn.sm', {
          type: 'button', dataset: { field: `gov.pin.${cur}` },
          onclick: async () => { close(); await onPin(!w.pinned, at); },
        }, w.pinned ? t('Sabitlemeyi kaldır', 'Unpin') : t('Sabitle', 'Pin'))));
      }
      if (onRebase) {
        btns.append(markWrite(el('button.btn.sm', {
          type: 'button', dataset: { field: 'gov.model.rebase' }, title: t('Ekrandaki değerler tabana yazılır: bu artık normal.', 'The shown values become the new baseline.'),
          onclick: async () => { close(); await onRebase(); },
        }, t('Yeni denge', 'New balance'))));
      }
      if (btns.childNodes.length) body.append(btns);
    }
    if (!moved || !box) return;
    const h = box.querySelector('.modal-head h3');
    if (h) h.textContent = t('Neden? {f}', 'Why? {f}', { f: pg.name });
    const scroller = box.querySelector('.modal-body');
    if (scroller) scroller.scrollTop = 0;
    const first = body.querySelector('[data-field="gov.why.back"]') || body.querySelector('.gov-why-link') || box;
    try { first.focus(); } catch { /* odak verilemedi */ }
  }
  paint();
  return modal({
    title: t('Neden? {f}', 'Why? {f}', { f: pageOf(key).name }), body, extraClass: 'gov-why-modal',
    actions: [{ label: t('Kapat', 'Close'), value: null }],
    onOpen: (ctx) => { box = ctx.box; close = () => ctx.close(null); },
  });
}

export { LINKS };
