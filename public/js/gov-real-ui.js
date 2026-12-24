// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Gercek ulkelerin resmi verisi, ekran (docs/SPEC-v43.md 2.1, 2.2, 4.2):
// "Gerçek veri" karti, bos alan anahtari, kurulmus ulkeyi gercek verilere gecirme, kaynak satirlari ve "Kaynaklar" sayfasi. Veri dosyasi
// (public/data/ulke-verisi.json) ilk kez bir ulke penceresi acilinca iner; indirilemezse ekran hazir tiplerle calisir. Sunucu degeri dosyadan
// kendisi okur: buradaki hesap yalniz onizlemedir. gov-dialog.js ve gov-setup-many.js tembel yukler.
import { asset } from './asset.js';
import { store } from './store.js';
import { api, op } from './api.js';
import { el, modal, toast, errorMessage } from './ui.js';
import { markLocal, markWrite } from './offline.js';
import { t, label } from '/shared/i18n.js';
import { govField, isStateKey } from '/shared/gov.js';
import { formatGameDate } from '/shared/schema.js';
import { perUsd, cardCurrencyCode, suggestedCurrency } from '/shared/fx.js';
import { seedRate } from '/shared/currencies.js';
import { landRow } from '/shared/land-row.js';
import { REAL_INDICATORS, realRow, realSummary, composeReal, takeFill, officialOf, startValue, FILL_CASH } from '/shared/gov-real.js';
import * as M from './gov-model.js';
import { shapesKey } from './gov-land.js';
import { ownerName, govIcon, isDesk, gameDateNow, settleGovWrites } from './gov-dialog.js';

const num = (v) => typeof v === 'number' && Number.isFinite(v);
export const REAL_NAME = t('Gerçek veri', 'Real data');
export const NO_VALUE = t('Resmi değeri yok', 'No official value');

// ---------------------------------------------------------------- veri dosyasi

let data = null;
let loading = null;
function loadFile() {
  if (data) return Promise.resolve(data);
  loading ||= Promise.resolve().then(() => globalThis.fetch(asset('/data/ulke-verisi.json'), { headers: { Accept: 'application/json' } }))
    .then((res) => { if (!res || !res.ok) throw new Error(`HTTP ${res ? res.status : 0}`); return res.json(); })
    .then((d) => { if (!d || !d.ulkeler) throw new Error('format'); data = d; return d; })
    .catch((e) => { loading = null; console.warn('[gov] resmi veriler yuklenemedi', e); return null; }); // sonraki pencerede yeniden denenir
  return loading;
}
// SPEC-v46 3: topragi butun ulkesinden farkli ulkeler ve devletler: { [id]: { home, parts } } (sunucu haritadan bulur). Harita degisince yeniden sorulur
let land = { key: null, of: {} };
let asking = null; // { key, wait }
const mapKey = () => (isDesk() ? shapesKey() : '');
function loadLand() {
  const key = mapKey();
  if (land.key === key) return Promise.resolve();
  if (!key) { land = { key, of: {} }; return Promise.resolve(); }
  if (!asking || asking.key !== key) {
    asking = { key, wait: api.govLandAll().catch((e) => { console.warn('[gov] topragin paylari alinamadi', e); return null; }).then((r) => { land = { key, of: (r && r.land) || {} }; asking = null; }) };
  }
  return asking.wait;
}
export const loadReal = () => Promise.all([loadFile(), loadLand()]).then(([d]) => d);
export const realReady = () => !!data && land.key === mapKey();
// Resmi satir: butun ulke ya da elindeki topraga gore hesaplanmis hali (row.from); devletin topragi bilinmiyorsa null
export function realOf(id) {
  const at = data ? land.of[id] : null;
  if (at) return at.parts ? landRow(id, at.parts, (code) => realRow(data, code)) : null;
  return data && !isStateKey(id) ? realRow(data, id) : null;
}
// Kurulumda onerilen para: ulkenin kendi parasi, yeni devlette topraginin geldigi ulkeninki (server/ops-gov-setup.js homeCurrency ile ayni)
export function homeCurrency(id, fx) {
  const home = isStateKey(id) ? (land.of[id] || {}).home : id;
  const there = home && home !== id ? store.rawGov(home) : null;
  return (there && cardCurrencyCode({ ...there, id: home }, fx)) || (home && suggestedCurrency(home, fx) || { code: '' }).code;
}
const fromNames = (from) => (from || []).map(ownerName).join(', ');

// Verinin yili (nufusun yili her ulkede var) ve oyun tarihi ondan cok eskiyse hazir tip secili gelir (2.1)
export const realYear = (row) => (row ? (row.get('SP.POP.TOTL') || row.get('NY.GDP.MKTP.CD') || [0, 2025])[1] : 2025);
export const oldDate = (date = gameDateNow()) => !!date && date < '2015';
export const oldDateNote = (year = 2025) => t('Oyun tarihi {d}; resmi veriler {y} yılına ait. Hazır tip seçili geldi, isterseniz gerçek veriyi seçin.',
  'The game date is {d}; the official data is from {y}. A ready type comes selected; you can still pick the real data.', { d: formatGameDate(gameDateNow()), y: year });

// "85,9 Mn kişi", "$1,6 Tn" ya da "GSYİH yok"
export function sizeTexts(row) {
  const s = realSummary(row);
  return { people: s.population ? t('{n} kişi', '{n} people', { n: M.moneyText(s.population[0]) }) : '', gdp: s.gdp ? M.moneyText(s.gdp[0], '$') : t('GSYİH yok', 'no GDP') };
}

// ---------------------------------------------------------------- kurulum ekraninin parcalari

// Ulke tipi kartlarinin basindaki "Gerçek veri" karti
export function realCard(row, { on, onPick }) {
  const s = sizeTexts(row);
  const desc = row.from ? t('{l} resmi verisinden, elindeki toprağa göre. Oyun hesabı; sonra hepsi değiştirilebilir.', 'From the official data of {l}, by the land it holds. A game estimate; all can be changed later.', { l: fromNames(row.from) })
    : t('Dünya Bankası\'nın resmi değerleri. Yılı yanında yazar, sonra hepsi değiştirilebilir.', 'Official World Bank values. The year is written next to each, and all can be changed later.');
  return markLocal(el(`button.gov-profile.gov-profile-real${on ? '.on' : ''}`, { type: 'button', dataset: { field: 'gov.profile.real', profile: 'real' }, 'aria-pressed': on ? 'true' : 'false',
    'aria-label': [REAL_NAME, desc, s.people, s.gdp].filter(Boolean).join(', '), onclick: onPick },
  el('span.gov-profile-top', { 'aria-hidden': 'true' }, govIcon('globe', 'gov-profile-ico'), el('span.gov-profile-name', {}, REAL_NAME)),
  el('span.gov-profile-desc', { 'aria-hidden': 'true' }, desc),
  el('span.gov-profile-preview', { 'aria-hidden': 'true' }, el('span.gov-profile-stat', {}, govIcon('people'), el('span', {}, s.people)), el('span.gov-profile-stat', {}, govIcon('chart'), el('span', {}, s.gdp)))));
}

// "Resmi değeri olmayan alanlar" (SPEC-v46 1, K4). cash hazir secim: gider ancak kasa varken sonuc dogurur ve delege parayi gorur. fillOf:
// gov:setup isteginin fill alani. list: gosterilecek secimler (kurulmus ulke resmi veriye gecerken kasa zaten kalir, cash sunulmaz)
export const FILL_MODES = Object.freeze(['cash', 'empty', 'game']);
export const fillOf = (mode) => (mode === 'game' ? { fill: true } : mode === 'cash' ? { fill: [...FILL_CASH] } : {});
export function fillSwitch({ on, n = 0, field, onPick, list = FILL_MODES }) {
  const text = {
    cash: t('Yalnız kasa ve bütçe', 'Treasury and budget only'), empty: t('Boş kalsın', 'Leave empty'),
    game: n ? t('Hepsini doldur ({n})', 'Fill them all ({n})', { n }) : t('Hepsini doldur', 'Fill them all'),
  };
  const hint = {
    cash: t('Kasa, aylık gelir ve gider boşsa oyun değeriyle dolar; ötekiler boş kalır.', 'The treasury, monthly income and spending get game values if they are empty; the rest stay empty.'),
    empty: t('Kasa da boş kalır: aylık açık borca yazılır, delege kasasını boş görür.', 'The treasury stays empty too: a monthly shortfall goes into the debt and delegates see an empty treasury.'),
    game: t('Bütün boş alanlar oyun değeriyle dolar.', 'Every empty field gets a game value.'),
  };
  const lab = t('Resmi değeri olmayan alanlar', 'Fields without an official value');
  return el('div.gov-presets', { role: 'group', 'aria-label': lab }, el('span.gov-presets-lab', {}, `${lab}:`),
    ...list.map((k) => markLocal(el(`button.gov-chip${on === k ? '.on' : ''}`, { type: 'button', dataset: { field: `${field}.${k}` }, 'aria-pressed': on === k ? 'true' : 'false', onclick: () => onPick(k) }, text[k]))),
    el('span.gov-presets-note', {}, hint[on]));
}

// Kurulumun son adimi: ulke hangi degerlerle baslayacak (server/gov-real.js newRealCard ile ayni hesap). fill: FILL_MODES
export function startPreview(row, { cur, rate, unit, fill }) {
  const opts = { currency: rate ? cur : 'USD', perUsd: rate || 1 };
  const born = composeReal(row, { ...opts, fill: fill === 'game' });
  const { card, filled } = fill === 'cash' ? takeFill(born.card, composeReal(row, { ...opts, fill: true }), FILL_CASH, born.dr > 0) : born;
  if (row.from) Object.assign(card.real, { src: 'pay', from: row.from });
  const e = card.econ || {};
  const loans = (card.loans || []).reduce((s, l) => s + l.amount * (rate || 1), 0);
  const debt = num(e.debt) || loans ? (e.debt || 0) + loans : null;
  const tile = (icon, name, key, text) => {
    const src = text ? M.realSource(card, key) : null;
    return el(`div.gov-real-tile${text ? '' : '.none'}`, { dataset: { real: key } }, govIcon(icon), el('span.gov-mrow-lab', {}, name), el('b', {}, text || NO_VALUE),
      src ? el('span.gov-src', {}, M.sourceMark(src)) : null);
  };
  const pct = (v) => (num(v) ? M.percentText(v) : '');
  return { n: filled.length, node: el('div.gov-real-tiles', {},
    tile('people', t('Nüfus', 'Population'), 'econ.population', M.moneyText(e.population)),
    tile('chart', t('GSYİH', 'GDP'), 'econ.gdp', M.moneyText(e.gdp, rate ? unit : '$')),
    tile('percent', t('Enflasyon', 'Inflation'), 'econ.inflation', pct(e.inflation)),
    tile('people', t('İşsizlik oranı', 'Unemployment rate'), 'calc.unemploymentRate', e.laborForce && num(e.unemployed) ? pct((e.unemployed / e.laborForce) * 100) : ''),
    tile('debt', t('Borç / GSYİH', 'Debt / GDP'), 'calc.debtRatio', debt !== null && e.gdp ? pct((debt / e.gdp) * 100) : ''),
    tile('shield', t('İstikrar', 'Stability'), 'welfare.stability', M.levelLabel((card.welfare || {}).stability)),
    tile('coin', t('Kasa', 'Treasury'), 'econ.budget', M.moneyText(e.budget, rate ? unit : '$'))) };
}

// ---------------------------------------------------------------- kaynak satirlari (4.2)

// Ham deger kaynagin biriminde: "$1,6 Tn", "85,9 Mn", "%34,9", "50/100"
function rawText(no, v) {
  const { code } = REAL_INDICATORS[no] || { code: '' };
  if (code.endsWith('.CD')) return M.moneyText(v, '$');
  if (code.startsWith('GOV_WGI')) return `${Math.round(v)}/100`;
  if (/^(SP\.POP\.TOTL|SL\.TLF)/.test(code)) return M.moneyText(v);
  if (/^(SP\.DYN|SH\.MED)/.test(code)) return new Intl.NumberFormat(M.LOCALE, { maximumFractionDigits: 1 }).format(v);
  return M.percentText(v);
}
const gdpShare = (v) => t('GSYİH\'nin {v} kadarı', '{v} of GDP', { v });
const SHARES = Object.freeze({ 'econ.debt': gdpShare, baseIncome: gdpShare, baseExpense: gdpShare, oil: gdpShare, gas: gdpShare, debtRate: (v) => t('faiz giderin {v} kadarı', 'interest takes {v} of spending', { v }),
  loans: (v) => t('dış borç {v}', 'external debt {v}', { v }), 'econ.unemployed': (v) => t('iş gücünün {v} kadarı', '{v} of the workforce', { v }) });

// "Başlangıç: %34,9 · Dünya Bankası, 2025"; oyun degeriyle dolan alanda oyle yazar; kaydi yoksa ''
export function sourceText(card, key) {
  const s = M.realSource(card, key);
  if (!s) return '';
  if (s.fill) return t('Başlangıç: oyun değeri (resmi değeri yok)', 'Start: game value (no official value)');
  if (s.est) return t('Oyun hesabı: GSYİH\'si girilmemiş bir ülkenin gelirinden hesaplanan pay da içinde', 'Game estimate: includes a part worked out from the income of a country whose GDP is not entered');
  const raw = rawText(s.no, s.raw);
  const [sec, k] = s.key.split('.');
  const f = govField(sec, k);
  const v = startValue(s.key, s.raw);
  const { code } = REAL_INDICATORS[s.no] || { code: '' };
  const bank = s.pay ? t('oyun hesabı: {l}, elindeki toprağa göre', 'game estimate: {l}, by the land it holds', { l: fromNames(card.real.from) }) : t('Dünya Bankası, {y}', 'World Bank, {y}', { y: s.year });
  if (f && f.type === 'level') {
    return t('Başlangıç: {v} · {s}', 'Start: {v} · {s}', { v: M.levelLabel(v), s: s.pay ? bank : code.startsWith('GOV_WGI') ? t('Dünya Bankası puanı {r}, {y}', 'World Bank score {r}, {y}', { r: raw, y: s.year })
      : t('{b} (nüfusun {r} kadarı)', '{b} ({r} of the population)', { b: bank, r: raw }) });
  }
  const kind = code === 'FR.INR.LEND' ? t('kredi faizi, {b}', 'lending rate, {b}', { b: bank }) : code === 'FR.INR.DPST' ? t('mevduat faizi, {b}', 'deposit rate, {b}', { b: bank }) : bank;
  const text = SHARES[s.key] ? SHARES[s.key](raw) : v === undefined ? raw : [M.valueText(f, v), sec === 'econ' && f.type === 'percent' ? '' : M.valueSuffix(sec, k)].filter(Boolean).join(' ');
  return t('Başlangıç: {v} · {s}', 'Start: {v} · {s}', { v: text, s: kind });
}

// "Tüm veriler"de satirin altindaki not; empty: alanda deger yok
export function sourceNote(card, key, empty) {
  if (!card || !card.real) return null;
  const text = empty ? NO_VALUE : sourceText(card, key);
  return text ? el('span.gov-src-note', { dataset: { src: key } }, text) : null;
}

// ---------------------------------------------------------------- "Kaynaklar" sayfasi

const LICENCE = 'https://creativecommons.org/licenses/by/4.0/';
const link = (href, text) => el('a', { href, target: '_blank', rel: 'noopener noreferrer' }, text);
// card: o ulkenin degerleri; verilmezse butun gostergeler (kac ulkede, hangi yillar)
export async function openSources({ card = null, owner = '' } = {}) {
  let set = card && card.real ? card.real.set : '';
  let rows;
  if (card && card.real) {
    rows = Object.values(card.real.f || {}).sort((a, b) => a[2] - b[2]).map(([v, y, no]) => [(REAL_INDICATORS[no] || {}).label || '', rawText(no, v), String(y)]);
  } else {
    const d = await loadReal();
    if (!d) { toast(t('Resmi veriler yüklenemedi.', 'The official data could not be loaded.'), 'error'); return undefined; }
    set = d.alindi;
    const all = Object.values(d.ulkeler);
    rows = REAL_INDICATORS.map((x, no) => {
      const years = all.map((r) => r[no + 1]).filter(Array.isArray).map((r) => r[1]);
      const [a, b] = [Math.min(...years), Math.max(...years)];
      return [x.label, t('{n} ülke', '{n} countries', { n: years.length }), a === b ? String(a) : `${a}-${b}`];
    });
  }
  const filled = card && card.real && card.real.fill ? card.real.fill.length : 0;
  return modal({
    title: owner ? t('Kaynaklar: {c}', 'Sources: {c}', { c: ownerName(owner) }) : t('Kaynaklar', 'Sources'), extraClass: 'gov-why-modal', autoFocusInput: false,
    body: el('div.gov-why.gov-sources', {},
      el('p.gov-note', {}, t('Kaynak: Dünya Bankası, World Development Indicators ve Worldwide Governance Indicators.', 'Source: World Bank, World Development Indicators and Worldwide Governance Indicators.'), ' ',
        link('https://data.worldbank.org/', 'data.worldbank.org'), ' · ', link(LICENCE, 'CC BY 4.0'), set ? ` · ${t('{d} tarihinde alındı', 'retrieved on {d}', { d: formatGameDate(set) })}` : ''),
      card && card.real && card.real.src === 'pay' ? el('p.gov-note', {}, t('Bu ülkenin büyüklükleri {l} verisinden, elindeki toprağın payına göre hesaplandı: oyun hesabıdır.', 'The sizes of this country were worked out from the data of {l} by the share of the land it holds: a game estimate.', { l: fromNames(card.real.from) })) : null,
      el('p.gov-note', {}, t('Değerler oyun için çevrildi ve yuvarlandı. Bunlar başlangıç değerleridir; oyunda zamanla değişirler.', 'Values were converted and rounded for the game. They are starting values and change as the game goes on.'),
        filled ? ` ${t('{n} alan resmi değeri olmadığı için oyun değeriyle doldu.', '{n} fields have no official value and hold game values.', { n: filled })}` : ''),
      el('ul.gov-why-list', {}, ...rows.map(([name, v, y]) => el('li.gov-why-line', {}, el('span.gov-why-text', {}, name), el('span.gov-why-val', {}, v, ' ', el('span.gov-src', {}, y)))))),
  });
}
export const sourcesButton = (o = {}) => markLocal(el('button.btn.sm.ghost', { type: 'button', dataset: { field: 'gov.sources' }, onclick: () => openSources(o) }, t('Kaynaklar', 'Sources')));

// ---------------------------------------------------------------- kurulmus ulke

// Kartin parasi ve kuru (sunucuyla ayni sira: server/gov-real.js updateRealCard); kuru yoksa rate null
function moneyOf(owner, card, fx) {
  const code = cardCurrencyCode(card, fx) || (card.currency ? '' : homeCurrency(owner, fx) || 'USD');
  return { code, rate: code ? perUsd(fx, code) || seedRate(code) || null : null };
}
// Kasasi, aylik geliri ya da gideri bos mu
export const cashBlank = (card) => !num((card.econ || {}).budget) || !num(card.baseIncome) || !num(card.baseExpense);
// Oyun degeriyle dolabilecek bos alan sayisi
export function blankCount(owner, card, fx) {
  const row = realOf(owner);
  const { code, rate } = row ? moneyOf(owner, card, fx) : {};
  return rate ? composeReal(row, { base: card, currency: code, perUsd: rate, official: false, fill: true }).filled.length : 0;
}

const MAX = 250; // server/ops-gov-setup.js SETUP_MAX
let busy = false;
async function sendReal(ids, extra, done) {
  if (busy || !isDesk()) return false;
  busy = true;
  try {
    await settleGovWrites();
    const r = await op('gov:setup', { list: ids.map((id) => ({ id, kind: 'real', ...extra })) });
    const n = (r.updated || []).length;
    const left = (r.noRate || []).map(ownerName).join(', ');
    toast([n ? done(n) : t('Değişen bir değer yok.', 'Nothing changed.'), left ? t('Parasının kuru olmayan ülke atlandı: {l}.', 'Skipped for lack of an exchange rate: {l}.', { l: left }) : ''].filter(Boolean).join(' '), left ? 'warn' : 'ok', 7000);
    return true;
  } catch (e) {
    toast(errorMessage(e), 'error', 7000);
    return false;
  } finally { busy = false; }
}
// only: yalniz bu mansetler (shared/gov-real.js FILL_ONE)
export const fillBlanks = (owner, only = null) => sendReal([owner], { fill: only || true }, () => (only ? t('Oyun değeri yazıldı. Ctrl+Z geri alır.', 'The game value was written. Ctrl+Z undoes it.')
  : t('{c}: boş alanlar oyun değeriyle doldu. Ctrl+Z geri alır.', '{c}: empty fields now hold game values. Ctrl+Z undoes it.', { c: ownerName(owner) })));

// Degisecek degerler: bugunku -> resmi
function changeList(owner, fx) {
  const card = store.rawGov(owner);
  const { code, rate } = moneyOf(owner, card, fx);
  if (!rate) return null;
  const now = M.shownCard(card, { state: store.raw, owner, desk: true });
  const off = officialOf(realOf(owner), rate).fields;
  const unit = M.currencyUnit(code, fx);
  const text = (f, v) => (v === undefined || v === '' ? t('boş', 'empty') : M.valueText(f, v, unit));
  const keys = ['econ.population', 'econ.gdp', 'econ.gdpGrowth', 'econ.inflation', 'econ.interestRate', 'econ.debt', 'welfare.stability'].filter((k) => off[k] !== undefined);
  const rows = keys.map((id) => {
    const [s, k] = id.split('.');
    const f = govField(s, k);
    return [id, f, text(f, (now[s] || {})[k]), text(f, off[id])];
  }).filter(([, , a, b]) => a !== b);
  if (!rows.length) return el('p.gov-note', {}, t('Başlıca değerler zaten resmi değerde.', 'The main values already match the official ones.'));
  return el('ul.gov-why-list', {}, ...rows.map(([id, f, a, b]) => el('li.gov-why-line', { dataset: { line: id } }, el('span.gov-why-text', {}, label(f)), el('span.gov-why-val', {}, `${a} → `, el('b', {}, b)))));
}

// "Gerçek verilere geçir": tek ulkede degisecek degerler, cok ulkede secilebilir yongalar; onayla, tek geri al adimi
export function openRealSwitch(ids) {
  const fx = (store.raw.session && store.raw.session.settings && store.raw.session.settings.fx) || null;
  const on = new Set(ids.slice(0, MAX));
  let fill = 'empty';
  let box = null;
  const body = el('div.gov-why.gov-real-switch');
  const single = ids.length === 1 ? changeList(ids[0], fx) : null;
  const paint = (focus = '') => {
    const n = on.size;
    const blocked = ids.length === 1 && !single;
    body.replaceChildren(
      el('p.gov-note', {}, ids.length === 1 ? t('Resmi değeri olan alanlar değişir ve yeni denge yazılır.', 'Fields with an official value change and a new balance is written.')
        : t('Seçili ülkelerde resmi değeri olan alanlar değişir ve yeni denge yazılır.', 'In the chosen countries, fields with an official value change and a new balance is written.'), ' ',
      t('Kasa, listeler, taraf ve para birimi kalır. Resmi değeri olmayan ücret, borç tavanı ve çalışan sayısı gibi değerler ülkenin yeni büyüklüğüne uyar.', 'The treasury, the lists, the party and the currency stay. Values without an official figure, such as wages, the debt limit and the number of employed, follow the new size of the country.'),
      ids.some((id) => !store.rawGov(id).model) ? ` ${t('Bağlı ekonomi kapalıysa açılır.', 'The linked economy is switched on if it is off.')}` : ''),
      blocked ? el('p.gov-reason', {}, t('Bu ülkenin para biriminin kuru yok: önce kuru belirleyin.', 'There is no exchange rate for the currency of this country: set the rate first.')) : single
        || el('div.gov-presets', { role: 'group', 'aria-label': t('Ülkeler', 'Countries') }, ...ids.map((id) => markLocal(el(`button.gov-chip${on.has(id) ? '.on' : ''}`, { type: 'button', dataset: { field: `real.pick.${id}` }, 'aria-pressed': on.has(id) ? 'true' : 'false',
          onclick: () => { if (!on.delete(id) && on.size < MAX) on.add(id); paint(`real.pick.${id}`); } }, ownerName(id))))),
      fillSwitch({ on: fill, field: 'real.fill', list: ['empty', 'game'], onPick: (v) => { fill = v; paint(`real.fill.${v}`); } }),
      el('div.gov-loan-actions', {}, markLocal(el('button.btn', { type: 'button', dataset: { field: 'real.cancel' }, onclick: () => box && box.close(false) }, t('Vazgeç', 'Cancel'))),
        markWrite(el('button.btn.primary', { type: 'button', dataset: { field: 'real.ok' }, disabled: !n || blocked, onclick: async () => {
          const list = [...on];
          const ok = await sendReal(list, { refresh: true, ...fillOf(fill) }, (k) => (list.length === 1 ? t('{c} gerçek verilere geçti. Ctrl+Z geri alır.', '{c} now uses the real data. Ctrl+Z undoes it.', { c: ownerName(list[0]) })
            : t('{n} ülke gerçek verilere geçti. Ctrl+Z hepsini geri alır.', k === 1 ? '1 country now uses the real data. Ctrl+Z undoes it.' : '{n} countries now use the real data. Ctrl+Z undoes them all.', { n: k })));
          if (ok && box) box.close(true);
        } }, ids.length === 1 ? t('Gerçek verilere geçir', 'Switch to the real data') : t('{n} ülkeyi geçir', n === 1 ? 'Switch 1 country' : 'Switch {n} countries', { n })))));
    const f = focus ? body.querySelector(`[data-field="${focus}"]`) : null;
    if (f) { try { f.focus({ preventScroll: true }); } catch { /* odak verilemedi */ } }
  };
  paint();
  return modal({ title: ids.length === 1 ? t('Gerçek verilere geçir: {c}', 'Switch to the real data: {c}', { c: ownerName(ids[0]) }) : t('Gerçek verilere geçir', 'Switch to the real data'),
    body, extraClass: 'gov-why-modal', actions: [], autoFocusInput: false, onOpen: (c) => { box = c; } });
}
export const switchButton = (ids, text, { ghost = false } = {}) => markWrite(el(`button.btn.sm${ghost ? '.ghost' : ''}`, { type: 'button', dataset: { field: 'gov.real.switch' }, onclick: () => openRealSwitch(ids) }, text));

// Durum ekraninin kaynak seridi: degerler nereden geldi, bos alanlari doldurma, gercek verilere gecis. Masa disinda yalniz kaynak
export function realStrip({ owner, card, desk, fx }) {
  const has = !!card.real;
  const row = desk ? realOf(owner) : null;
  if (!has && !row) return null;
  const n = row ? blankCount(owner, card, fx) : 0;
  return el('div.gov-real-strip', { dataset: { part: 'real' } }, govIcon('globe'),
    el('span', {}, has && card.real.src === 'pay' ? t('{l} resmi verisinden, elindeki toprağa göre. Oyun hesabı', 'From the official data of {l}, by the land it holds. Game estimate', { l: fromNames(card.real.from) }) : has ? t('Başlangıç değerleri Dünya Bankası\'ndan', 'Starting values come from the World Bank')
      : row.from ? t('Toprağının geldiği yerin resmi verisi var ({l})', 'Official data exists for the place its land comes from ({l})', { l: fromNames(row.from) }) : t('Bu ülkenin resmi verisi de var (Dünya Bankası, {y})', 'Official data is available for this country (World Bank, {y})', { y: realYear(row) })),
    has ? sourcesButton({ card, owner }) : switchButton([owner], t('Gerçek verilere geçir…', 'Switch to the real data…')),
    n && has && cashBlank(card) ? markWrite(el('button.btn.sm', { type: 'button', dataset: { field: 'gov.real.cash' }, onclick: () => fillBlanks(owner, [...FILL_CASH]) }, t('Yalnız kasa ve bütçeyi doldur', 'Fill only the treasury and budget'))) : null,
    n ? markWrite(el('button.btn.sm', { type: 'button', dataset: { field: 'gov.real.fill' }, onclick: () => fillBlanks(owner) }, t('Boş alanları oyun değeriyle doldur ({n})', 'Fill the empty fields with game values ({n})', { n }))) : null);
}

// Kadrani bos kalan mansetler (masa): "Resmi değeri yok", tek dokunusla oyun degeri ya da elle giris. key -> [simge, ad]
export const EMPTY_DIALS = Object.freeze([['econ.budget', 'coin', t('Kasa', 'Treasury')], ['welfare.stability', 'shield', t('İstikrar', 'Stability')], ['econ.gdp', 'chart', t('GSYİH', 'GDP')], ['econ.inflation', 'percent', t('Enflasyon', 'Inflation')]]);
export function emptyDial(owner, [key, icon, name], { canFill, manual, box = null, real = true }) {
  const none = real ? NO_VALUE : t('Girilmedi', 'Not entered');
  return el('div.gov-dial.gov-dial-empty', { role: 'group', dataset: { stat: key.split('.')[1], empty: '1' }, 'aria-label': `${name}: ${none}` },
    el('div.gov-dial-top', { 'aria-hidden': 'true' }, govIcon(icon, 'gov-dial-ico'), el('span.gov-dial-lab', {}, name)),
    el('div.gov-dial-none', { 'aria-hidden': 'true' }, none),
    box || el('div.gov-steps', {}, canFill ? markWrite(el('button.gov-chip', { type: 'button', dataset: { field: `gov.real.one.${key}` }, 'aria-label': t('{f}: oyun değeriyle doldur', '{f}: fill with a game value', { f: name }), onclick: () => fillBlanks(owner, [key]) },
      t('Oyun değeri ver', 'Use game value'))) : null, manual));
}
