// Zorby Map: kurgusal Model BM kriz haritasi. Gelismeler sekmesinde "Dunya" bolumu (docs/SPEC-v38.md kisim 2.1): oyunlardaki
// diplomasi ve dunya ekrani gibi, izleyicinin gorebildigi ulke durumu kartlari karo olarak: ulkenin haritadaki rengi (bayrak),
// ad, istikrar olceri (renk, yazi ve ok), kasanin yonu (artiyor / azaliyor), GSYIH. Siralama istikrar, kasa ya da ad. Karoya
// dokununca harita o ulkeye gider ve ulke durumu penceresi (openGovDialog) acilir. Altinda sessiz haber akisi: herkese acik
// kartlarda istikrari ya da kasasinin yonu degisen ulkeler, tek satir (yalniz bu sekmenin bellegi; bildirim ve ses yok).
// Gizlilik: delege ve gozlemci yalniz sunucunun suzdugu kopyayi okur (shared/visibility.js viewOfGov); gizli bolum, kasa
// hareketleri, tesis rakamlari, taban degerler ve aylik net bu bolumde hic okunmaz. Kriz Masasi butun kartlari etkin degerle gorur.
// SPEC-v39 7.6 ve 13 Asama 2 U3: bolumun iki sekmesi var, "Ülkeler" (karolar) ve "Kurlar" (kur tahtasi, public/js/fx-panel.js).
// Karolarda para birimli yazilir ("₺1 Mr") ve kur varsa altinda "≈ $" satiri; kasa ve GSYIH siralamasi dolar karsiligiyladir (kuru
// olmayan kart sonra, kendi sayisiyla). Bu bolum yalniz okur, hicbir sey yazmaz; kur tahtasi yalniz Kriz Masasinda yazar.
// Butun rakamlar komitenin kurgusal senaryosudur. Zararsiz arayuz kodu.
import { store } from './store.js';
import { el, clear } from './ui.js';
import { markLocal } from './offline.js';
import { svgIcon } from './map.js';
import { bring } from './late.js';
import { t } from '/shared/i18n.js';
import { isGovKey, isLevel, levelIndex, isStateKey, offMap } from '/shared/gov.js';
import * as M from './gov-model.js';
import { ownerName, ownerColor, isDesk, openGovDialog, openSetupMany, govIcon, levelMeter } from './gov-names.js';
import { initGovTies, tiesNow, tieBadges, tieSuggestions, suggestionRow, openTieDialog } from './gov-ties.js';
import { draftReady, writeDateNews } from './date-news.js';
import { moneyLabel, toUsd, usdHint, fxNow, loadFxLib } from './fx-text.js';

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const num = (v) => typeof v === 'number' && Number.isFinite(v);

export const WORLD_SORTS = Object.freeze(['stability', 'budget', 'gdp', 'name']);
export const WORLD_TABS = Object.freeze(['countries', 'fx']);
const SORT_KEY = 'zorby.worldSort';
const OPEN_KEY = 'zorby.worldOpen';
const TAB_KEY = 'zorby.worldTab';
const FIRST = 6; // ilk bakista bu kadar karo; fazlasi "Tümünü göster"
const NEWS_MAX = 8;
const DELAY_MS = 200;

// ---------------------------------------------------------------- saf model

// Izleyicinin gordugu kartlar etkin degerle: [{ owner, raw, card }]. Delegenin kopyasi zaten etkindir (ikonlarda economy yoktur,
// dizin bos kalir); Kriz Masasi ve kayit noktasi onizlemesi ham kart + ikon etkileri, bagli kartta bag paylari ve derece kaymalari da
// (gov-model shownCard: Durum ekrani ve delegenin gordugu deger ile ayni). Ikonlar sahip basina bir kez dizilir.
export function worldCards(state, { desk = false } = {}) {
  const govs = state && isObj(state.govs) ? state.govs : {};
  const out = [];
  const stateOf = M.ownerStates(state);
  for (const [owner, raw] of Object.entries(govs)) {
    if (!isGovKey(owner) || !isObj(raw) || offMap(state, owner)) continue; // SPEC-v40 B-01: haritada gizli ulke listede yok
    out.push({ owner, raw, card: M.shownCard(raw, { state: stateOf(owner), owner, desk }) });
  }
  return out;
}

// Karonun modeli. Yalniz istikrar (welfare.stability), kasa (econ.budget), GSYIH (econ.gdp), para birimi ve egilim (prev) okunur.
// Egilim prev ile tabandaki degerden: Kriz Masasinda ham taban, otekinde gosterilen etkin deger (sunucu prev'i etkin olcekte
// gonderir; gov-dialog trendBase ile ayni kural). Kasanin yonu prev'de yoksa bu sekmenin gozledigi son degisiklikten (memoryDir).
// delegateEye: izleyici delege gozu mu (gercek delege ya da "gozuyle bak"); "Ülkeniz" yalniz orada (inceleme-2 D1: Kriz Masasinin
// kayit noktasi onizlemesinde ham kartlarin hepsinde updatedAt durur).
// fx: komitenin kur tablosu (settings.fx); para birimi kodsa simgeyle yazilir ("₺1 Mr"), eski serbest ad oldugu gibi.
export function worldRow({ owner, raw, card }, { desk = false, delegateEye = true, memoryDir = null, nameOf = (x) => x, colorOf = () => '', fx = null } = {}) {
  const econ = isObj(card.econ) ? card.econ : {};
  const w = isObj(card.welfare) ? card.welfare : {};
  const prev = isObj(raw.prev) ? raw.prev : null;
  const baseOf = (sec, key) => { const src = desk ? raw : card; return isObj(src[sec]) ? src[sec][key] : undefined; };
  const currency = typeof card.currency === 'string' ? card.currency : '';
  const stability = isLevel(w.stability) ? w.stability : '';
  const st = stability ? M.trendOf(prev, 'welfare', 'stability', baseOf('welfare', 'stability')) : null;
  const hasBudget = econ.budget !== undefined && econ.budget !== null && econ.budget !== '';
  const bt = hasBudget ? M.trendOf(prev, 'econ', 'budget', baseOf('econ', 'budget')) : null;
  const budgetDir = bt && bt.dir ? bt.dir : hasBudget && (memoryDir === 'up' || memoryDir === 'down') ? memoryDir : null;
  const hasGdp = econ.gdp !== undefined && econ.gdp !== null && econ.gdp !== '';
  // SPEC-v43: gercek veriyle kurulan ulkede bos deger "resmi değeri yok" yazar; gizli bolumun boslugu ele verilmez (kaynagi da gelmemistir)
  const src = isObj(raw.real) && isObj(raw.real.f) ? Object.keys(raw.real.f) : [];
  const blank = Object.fromEntries([['stability', 'welfare', stability], ['budget', 'econ', hasBudget], ['gdp', 'econ', hasGdp]].filter(([, sec, has]) => !has && src.some((k) => k.startsWith(`${sec}.`))).map(([k]) => [k, true]));
  return {
    owner,
    name: nameOf(owner) || owner,
    color: colorOf(owner) || '',
    mine: !desk && delegateEye && num(raw.updatedAt), // sunucu updatedAt'i yalniz delegasyona birakir (main-topbar myCountryOwner)
    stability,
    ...(isObj(raw.real) ? { real: true } : {}),
    ...(Object.keys(blank).length ? { blank } : {}),
    stabilityTone: stability ? M.fieldTone('welfare', 'stability', stability) : 'neutral',
    stabilityDir: st ? st.dir : null,
    stabilityBetter: st ? st.better : null,
    budget: num(econ.budget) ? econ.budget : null,
    budgetText: !hasBudget ? '' : num(econ.budget) && M.isRough(raw, desk) ? M.near(moneyLabel(econ.budget, currency, fx)) : moneyLabel(econ.budget, currency, fx),
    budgetDir,
    gdp: num(econ.gdp) ? econ.gdp : null,
    gdpText: hasGdp ? moneyLabel(econ.gdp, currency, fx) : '',
  };
}

// Para satirinin dolar karsiligi (worldMoney; kur yoksa null)
// Doner { budgetUsd, gdpUsd, budgetUsdText, gdpUsdText }: kart parasi USD degilse ve kur varsa "≈ $" satiri.
export function worldMoney(row, currency, fx) {
  return {
    budgetUsd: num(row.budget) ? toUsd(row.budget, currency, fx) : null,
    gdpUsd: num(row.gdp) ? toUsd(row.gdp, currency, fx) : null,
    budgetUsdText: num(row.budget) ? usdHint(row.budget, currency, fx) : '',
    gdpUsdText: num(row.gdp) ? usdHint(row.gdp, currency, fx) : '',
  };
}

// Siralama: istikrar (yuksek once), kasa ve GSYIH (buyuk once; SPEC-v39: dolar karsiligi olan kartlar once ve dolarla, kuru olmayan
// kartlar sonra kendi sayisiyla), ad. Degeri olmayan sonda; esitlikte ad.
export function sortRows(rows, by = 'stability') {
  const byName = (a, b) => a.name.localeCompare(b.name, M.LOCALE);
  const desc = (x, y) => (x === y ? 0 : x === null ? 1 : y === null ? -1 : y - x);
  const money = (key) => (a, b) => {
    const ua = num(a[`${key}Usd`]) ? a[`${key}Usd`] : null;
    const ub = num(b[`${key}Usd`]) ? b[`${key}Usd`] : null;
    if ((ua === null) !== (ub === null) && a[key] !== null && b[key] !== null) return ua === null ? 1 : -1;
    return ua !== null && ub !== null ? desc(ua, ub) : desc(a[key], b[key]);
  };
  const list = [...(rows || [])];
  if (by === 'name') return list.sort(byName);
  if (by === 'budget') return list.sort((a, b) => money('budget')(a, b) || byName(a, b));
  if (by === 'gdp') return list.sort((a, b) => money('gdp')(a, b) || byName(a, b));
  const lv = (r) => (r.stability ? levelIndex(r.stability) : null);
  return list.sort((a, b) => desc(lv(a), lv(b)) || desc(a.budget, b.budget) || byName(a, b));
}

// Haber adimi: onceki goruntu (Map owner -> { stability, budget, dir }) ile yeni satirlar. Istikrari degisen ve kasasinin yonu
// degisen (artiyordu, azalmaya basladi) ulke icin tek satir. Ilk gorulen ulkede ve yonun ilk ogrenildigi degisiklikte haber yok;
// yonun baslangici prev'den gelir. Gercek verilere gecen ya da gecisi geri alinan ulkede de haber yok: degerler oyunda degismedi (SPEC-v43).
// Doner { base, lines: [{ owner, kind, text }] }.
// sameDay: oyun tarihi degismedi; bir kerelik giris cikis (toprak, borc, bagis) bilinen yonu cevirmez ("artışa geçti" yazip aylik neti eksi olurdu)
export function worldNewsStep(before, rows, { sameDay = false } = {}) {
  const base = new Map();
  const lines = [];
  for (const r of rows || []) {
    const seen = before ? before.get(r.owner) : null;
    const was = seen && !!seen.real === !!r.real ? seen : null;
    if (before && !seen && isStateKey(r.owner)) lines.push({ owner: r.owner, kind: 'born', text: t('Haritada yeni bir ülke: {c}', 'A new country on the map: {c}', { c: r.name }) });
    let dir = was ? was.dir : r.budgetDir;
    if (was) {
      if (isLevel(was.stability) && isLevel(r.stability) && was.stability !== r.stability) {
        lines.push({ owner: r.owner, kind: 'stability', text: t('{c} istikrarı {a} → {b}', '{c} stability {a} → {b}', { c: r.name, a: M.levelLabel(was.stability), b: M.levelLabel(r.stability) }) });
      }
      if (num(was.budget) && num(r.budget) && was.budget !== r.budget && !M.faint(r.budget - was.budget, was.budget) && !(sameDay && dir)) {
        const d = r.budget > was.budget ? 'up' : 'down';
        // Yalniz BILINEN yon donunce haber: yon ilk kez ogrenildiginde (dir null) haber yok (v38 T1)
        if (dir && d !== dir) {
          lines.push({ owner: r.owner, kind: 'budget', text: d === 'up' ? t('{c} kasası artışa geçti', '{c} treasury started to rise', { c: r.name }) : t('{c} kasası azalmaya başladı', '{c} treasury started to fall', { c: r.name }) });
        }
        dir = d;
      }
    }
    base.set(r.owner, { stability: r.stability, budget: r.budget, dir, ...(r.real ? { real: true } : {}) });
  }
  return { base, lines };
}

// ---------------------------------------------------------------- durum (yalniz bu sekmenin bellegi)

let root = null;
let host = null;
let base = null;
let timer = null;
let baseDate = ''; // tabanin oyun tarihi
let news = []; // [{ owner, text, date }], en yenisi sonda
let showAll = false;
let lastSig = '';
let tab = null; // 'countries' | 'fx' (yalniz bu sekmenin bellegi, localStorage)

// SPEC-v44 3.4: kur tahtasi ilk acilista, "Olay başlat" yalniz masada iner; gelince bolum yeniden cizilir
let context = null;
let board = null; // fx-panel.js
let crises = null; // crisis-ui.js
const late = (load) => load.then((m) => { lastSig = ''; paint(); return m; }, (e) => { console.error('[dunya] parça yüklenemedi', e); return null; });
export const loadBoard = () => late(bring(() => import('./fx-panel.js')).then((m) => {
  if (!board) { board = m; m.setBoardOpener(openForFx); m.initFxPanel(context); }
  return m;
}));
const crisesNow = () => (crises ? crises.crisesNow() : []);
const crisisWorld = (redo) => (crises ? crises.crisisWorld(redo) : '');

const otherEye = () => (typeof store.isOtherEye === 'function' ? !!store.isOtherEye() : false);
const previewing = () => (typeof store.isPreviewing === 'function' ? !!store.isPreviewing() : false);

function sortKey() {
  try { const v = globalThis.localStorage && localStorage.getItem(SORT_KEY); return WORLD_SORTS.includes(v) ? v : 'stability'; } catch { return 'stability'; }
}
function setSort(v) {
  try { if (globalThis.localStorage) localStorage.setItem(SORT_KEY, v); } catch { /* tarayici izin vermedi: bu sekmede gecerli */ }
  lastSig = '';
  paint();
}

function rowsNow() {
  const desk = isDesk();
  const state = desk ? store.raw : store.view();
  // Kriz Masasinin kendi gozu (kayit noktasi onizlemesi dahil): egilim ham tabandan. "Ülkeniz" yalniz delege gozunde (inceleme-2 D1)
  const deskEye = desk || (typeof store.isAdmin === 'function' && store.isAdmin() && !otherEye());
  const viewer = desk ? null : state && state.viewer;
  const delegateEye = !!viewer && viewer.role === 'delegate';
  const memo = base || new Map();
  const fx = fxNow();
  const ties = tiesNow(state); // SPEC-v41 5.4: izleyicinin gordugu yaptirim ve anlasmalar
  return worldCards(state, { desk }).map((e) => {
    const currency = typeof e.card.currency === 'string' ? e.card.currency : '';
    const row = worldRow(e, {
      desk: deskEye, delegateEye, memoryDir: memo.has(e.owner) ? memo.get(e.owner).dir : null, nameOf: ownerName, colorOf: ownerColor, fx,
    });
    return { ...row, ...worldMoney(row, currency, fx), ties: tieBadges(e.owner, ties) };
  });
}

// Haritayi ulkeye ya da devlet ogesine getirir (gec yukleme; main-topbar openMyCountry ile ayni yol). Testler setWorldFocus ile degistirir.
let focusOwner = (owner) => {
  const load = isStateKey(owner)
    ? import('./render.js').then((m) => m.focusItem(owner))
    : import('./countries.js').then((m) => m.focusCountry(owner));
  return load.catch(() => {});
};
export function setWorldFocus(fn) {
  if (typeof fn === 'function') focusOwner = fn;
}

// Karoya dokununca: harita ulkeye, ulke durumu penceresi acilir
export function openWorldCountry(owner) {
  try { focusOwner(owner); } catch { /* odaklanamadi: pencere yine acilir */ }
  return openGovDialog(owner);
}

// ---------------------------------------------------------------- cizim

const DIR_WORD = (d) => (d === 'up' ? t('arttı', 'rose') : d === 'down' ? t('azaldı', 'fell') : '');
const STAB_WORD = (d) => (d === 'up' ? t('yükseldi', 'up') : d === 'down' ? t('düştü', 'down') : '');

function arrow(dir, better) {
  if (dir !== 'up' && dir !== 'down') return null;
  const tone = better === true ? '.tone-good' : better === false ? '.tone-bad' : '';
  return el(`span.gov-arrow.${dir}${tone}`, { 'aria-hidden': 'true' }, dir === 'up' ? '▲' : '▼');
}

// Resmi degeri olmayan satir (SPEC-v43): bos kutu yerine soluk yazi
const BLANK = Object.freeze({ stability: ['shield', t('İstikrar', 'Stability')], budget: ['coin', t('Kasa', 'Treasury')], gdp: ['chart', t('GSYİH', 'GDP')] });
const blankLine = (r, key) => (r.blank && r.blank[key] ? el('span.wld-line.none', { 'aria-hidden': 'true', dataset: { blank: key } }, govIcon(BLANK[key][0]), el('span', {}, t('{f}: resmi değeri yok', '{f}: no official value', { f: BLANK[key][1] }))) : null);

function cardNode(r) {
  const parts = [r.name];
  if (r.mine) parts.push(t('ülkeniz', 'your country'));
  if (r.stability) parts.push([t('İstikrar: {v}', 'Stability: {v}', { v: M.levelLabel(r.stability) }), M.toneText(r.stabilityTone), STAB_WORD(r.stabilityDir)].filter(Boolean).join(' '));
  const usd = (x) => (x ? ` (${x})` : '');
  if (r.budgetText) parts.push([t('Kasa: {v}', 'Treasury: {v}', { v: r.budgetText.replace(/^~(.*)$/, (_, v) => M.near(v, true)) + usd(r.budgetUsdText) }), DIR_WORD(r.budgetDir)].filter(Boolean).join(' '));
  if (r.gdpText) parts.push(t('GSYİH: {v}', 'GDP: {v}', { v: r.gdpText + usd(r.gdpUsdText) }));
  for (const k of Object.keys(BLANK)) if (r.blank && r.blank[k]) parts.push(t('{f}: resmi değeri yok', '{f}: no official value', { f: BLANK[k][1] }));
  for (const b of r.ties || []) parts.push(b.full);
  const tone = M.toneText(r.stabilityTone);
  const card = markLocal(el(`button.wld-card.tone-${r.stabilityTone}`, {
    type: 'button', dataset: { owner: r.owner, field: `world.card.${r.owner}` }, 'aria-label': parts.join(', '),
    style: r.color ? { borderLeftColor: r.color } : undefined,
    onclick: () => openWorldCountry(r.owner),
  },
  el('span.wld-top', { 'aria-hidden': 'true' },
    el(`span.wld-flag${r.color ? '' : '.plain'}`, { style: r.color ? { color: r.color } : undefined }, govIcon('flag')),
    el('span.wld-name', {}, r.name),
    r.mine ? el('span.wld-mine', {}, t('Ülkeniz', 'Yours')) : null),
  r.stability ? el('span.wld-stab', { 'aria-hidden': 'true' },
    levelMeter(r.stability, t('İstikrar', 'Stability'), r.stabilityTone),
    el('span.wld-stab-row', {},
      el('span.wld-stab-val', {}, M.levelLabel(r.stability)),
      arrow(r.stabilityDir, r.stabilityBetter),
      tone ? el(`span.gov-tone.tone-${r.stabilityTone}`, {}, tone) : null)) : blankLine(r, 'stability'),
  r.budgetText ? el('span.wld-line', { 'aria-hidden': 'true' }, govIcon('coin'), el('span.wld-val', { title: r.budgetText[0] === '~' ? M.ROUGH_NOTE : undefined }, r.budgetText),
    arrow(r.budgetDir, r.budgetDir === 'up' ? true : r.budgetDir === 'down' ? false : null),
    r.budgetDir ? el('span.wld-dir', {}, DIR_WORD(r.budgetDir)) : null, r.budgetUsdText ? el('span.wld-usd', {}, r.budgetUsdText) : null) : blankLine(r, 'budget'),
  r.gdpText ? el('span.wld-line', { 'aria-hidden': 'true' }, govIcon('chart'), el('span.wld-lab', {}, t('GSYİH', 'GDP')), el('span.wld-val', {}, r.gdpText), r.gdpUsdText ? el('span.wld-usd', {}, r.gdpUsdText) : null) : blankLine(r, 'gdp'),
  r.ties && r.ties.length ? el('span.wld-ties', { 'aria-hidden': 'true' }, ...r.ties.map((b) => el(`span.wld-tie.tone-${b.tone}`, { dataset: { tie: b.key }, title: b.full }, b.text))) : null));
  if (!isDesk()) return card;
  // SPEC-v41 5.4: masada karonun altinda iki dugme
  const act = (type, text, aria) => markLocal(el('button.wld-act', { type: 'button', dataset: { field: `world.tie.${type}.${r.owner}` }, 'aria-label': aria, title: aria, onclick: () => openTieDialog({ owner: r.owner, type }) }, text));
  return el('div.wld-cell', {}, card, el('div.wld-acts', {},
    act('sanction', t('Yaptırım uygula', 'Impose sanctions'), t('{c}: yaptırım uygula', '{c}: impose sanctions', { c: r.name })),
    act('trade', t('Ticaret anlaşması', 'Trade agreement'), t('{c}: ticaret anlaşması yap', '{c}: make a trade agreement', { c: r.name }))));
}

function sortBar(by) {
  const name = { stability: t('İstikrar', 'Stability'), budget: t('Kasa', 'Treasury'), gdp: t('GSYİH', 'GDP'), name: t('Ad', 'Name') };
  return el('div.wld-sort', { role: 'group', 'aria-label': t('Sırala', 'Sort by') },
    ...WORLD_SORTS.map((k) => markLocal(el(`button.wld-sort-btn${k === by ? '.on' : ''}`, {
      type: 'button', dataset: { field: `world.sort.${k}` }, 'aria-pressed': k === by ? 'true' : 'false', onclick: () => setSort(k),
    }, name[k]))));
}

// SPEC-v42 2.1: "Ülkeleri kur" penceresi (yalniz masa)
const manyButton = (cls) => markLocal(el(`button.btn.sm${cls}`, { type: 'button', dataset: { field: 'world.many' }, onclick: () => openSetupMany() }, t('Ülkeleri kur…', 'Set up the countries…')));

function newsNode() {
  const draft = isDesk() && !!draftReady(); // SPEC-v44 3.2: son ilerleyen tarihin haberleri bulten taslagi olur
  if (!news.length && !draft) return null;
  const list = news.slice(-NEWS_MAX).reverse();
  return el('div.wld-news', {},
    el('h5.wld-news-title', {}, govIcon('news'), el('span', {}, t('Dünyadan haberler', 'World news')), draft ? markLocal(el('button.btn.sm.wld-news-write', {
      type: 'button', dataset: { field: 'world.news.write' }, onclick: () => writeDateNews(),
      title: t('Son ilerleyen tarihin haberlerini bülten kutusuna taslak olarak koyar; göndermez.', 'Puts the news of the last date step into the bulletin box as a draft; it is not sent.'),
    }, t('Bültene yaz', 'Write a bulletin'))) : null),
    el('ul.wld-news-list', { hidden: !list.length }, ...list.map((n) => el('li', {}, markLocal(el('button.wld-news-item', {
      type: 'button', dataset: { owner: n.owner }, onclick: () => openWorldCountry(n.owner),
    }, n.text))))));
}

// Bolum Gelismeler panelinin basligindan hemen sonra durur (okunmamis bulten varsa akistan sonra). panels/updates.js paneli bastan kurdugunda (gozuyle bak) bolum
// yeniden eklenir.
function attach() {
  if (!root) return false;
  if (!host) host = el('section.hist-section.upd-section.wld-section', { 'aria-labelledby': 'wld-title' });
  if (host.parentNode === root) return true;
  // SPEC-v40 5 (D-08): okunmamis bulten varken akis ustte durur (panels/updates.js placeFeed), bolum onun altina eklenir
  const feed = root.dataset.bulletinFirst === '1' ? root.querySelector('.upd-feed-section') : null;
  // masada anlasmalar ve yaklasan isler bu bolumun ustunde kalir (pacts-panel.js place, SPEC-v44 9)
  const head = feed || (isDesk() && [...root.querySelectorAll('.upd-fold')].pop()) || root.querySelector('.upd-head');
  if (head && head.parentNode === root) root.insertBefore(host, head.nextSibling);
  else root.prepend(host);
  lastSig = '';
  return true;
}

// Bolum katlanir: delege ve gozlemcide varsayilan acik, Kriz Masasinda kapali (bulten yazma kutusu ustte kalsin). Secim hatirlanir.
function isOpen() {
  try {
    const v = globalThis.localStorage && localStorage.getItem(OPEN_KEY);
    if (v === '1' || v === '0') return v === '1';
  } catch { /* okunamadi: varsayilan */ }
  return !isDesk();
}
function setOpen(on) {
  try { if (globalThis.localStorage) localStorage.setItem(OPEN_KEY, on ? '1' : '0'); } catch { /* bu sekmede gecerli degil */ }
  lastSig = '';
  paint();
  const b = host ? host.querySelector('[data-field="world.toggle"]') : null;
  if (b && typeof b.focus === 'function') b.focus();
}

// Sekme: "Ülkeler" (karolar) ya da "Kurlar" (kur tahtasi). Secim hatirlanir.
function tabKey() {
  if (tab) return tab;
  try { const v = globalThis.localStorage && localStorage.getItem(TAB_KEY); if (WORLD_TABS.includes(v)) return v; } catch { /* okunamadi */ }
  return 'countries';
}
export function setWorldTab(v, { focus = false } = {}) {
  if (!WORLD_TABS.includes(v)) return;
  if (v !== 'fx' && board) board.flushFxWrites();
  tab = v;
  try { if (globalThis.localStorage) localStorage.setItem(TAB_KEY, v); } catch { /* bu sekmede gecerli */ }
  lastSig = '';
  paint();
  const b = focus && host ? host.querySelector(`[data-field="${v === 'fx' ? 'fx.tab' : 'world.tab.countries'}"]`) : null;
  if (b && typeof b.focus === 'function') b.focus();
}

function tabBar(cur, count) {
  const item = (key, field, text) => markLocal(el(`button.wld-tab${key === cur ? '.on' : ''}`, {
    type: 'button', role: 'tab', id: `wld-tab-${key}`, dataset: { field }, 'aria-selected': key === cur ? 'true' : 'false',
    'aria-controls': 'wld-tabpanel', tabindex: key === cur ? '0' : '-1',
    onclick: () => setWorldTab(key, { focus: true }),
    onkeydown: (ev) => {
      if (ev.key !== 'ArrowRight' && ev.key !== 'ArrowLeft') return;
      ev.preventDefault();
      setWorldTab(key === 'fx' ? 'countries' : 'fx', { focus: true });
    },
  }, text));
  return el('div.wld-tabs', { role: 'tablist', 'aria-label': t('Dünya', 'World') },
    item('countries', 'world.tab.countries', count ? t('Ülkeler ({n})', 'Countries ({n})', { n: count }) : t('Ülkeler', 'Countries')),
    item('fx', 'fx.tab', t('Kurlar', 'Exchange rates')));
}

// Kur tahtasina gotur (fx-panel.js openFxBoard): bolum acilir, Kurlar sekmesi
const openForFx = () => openTab('fx');
// SPEC-v44 2.5: karsilama penceresinin ve yardim kartinin "Dünya" dugmesi
export const openWorld = () => openTab('countries');
function openTab(key) {
  if (!attach()) return;
  try { if (globalThis.localStorage) localStorage.setItem(OPEN_KEY, '1'); } catch { /* bu sekmede gecerli degil */ }
  tab = key;
  try { if (globalThis.localStorage) localStorage.setItem(TAB_KEY, key); } catch { /* bu sekmede gecerli */ }
  lastSig = '';
  paint();
}

const redraw = () => { lastSig = ''; paint(); };
// Bolum bastan cizilince odak ayni dugmeye doner; biten olayin dugmesi kalktiysa "Olay başlat"a
export function paint() {
  const a = document.activeElement;
  const f = a && host && host.contains(a) && a.dataset ? a.dataset.field : '';
  draw();
  if (!f || !host || host.contains(document.activeElement)) return;
  const of = (x) => host.querySelector(`[data-field="${x}"]`);
  const n = of(f) || (f.startsWith('world.crisis.') ? of('world.crisis') : null);
  if (n) n.focus({ preventScroll: true });
}

function draw() {
  if (!attach()) return;
  const by = sortKey();
  const open = isOpen();
  const cur = tabKey();
  const rows = sortRows(rowsNow(), by);
  const lang = t('tr', 'en');
  const asks = cur === 'fx' ? [] : tieSuggestions();
  // Kurlar sekmesinde tahta kendi imzasiyla tazelenir (fx-panel.js); burada yalniz cerceve
  const sig = JSON.stringify(cur === 'fx' ? [cur, open, rows.length, lang, isDesk()] : [cur, by, open, showAll, rows, news, lang, isDesk(), asks.map((x) => x.key), crisesNow(), crisesNow().length ? dateNow() : '', isDesk() ? draftReady() : '']);
  if (sig === lastSig) {
    if (cur === 'fx' && open && board) board.paintFx();
    return;
  }
  lastSig = sig;
  if (board) board.detachFxBoard();
  clear(host);
  const body = el('div#wld-body.wld-body', { hidden: !open });
  host.append(el('div.hist-head', {}, markLocal(el('button.hist-toggle.wld-toggle', {
    type: 'button', dataset: { field: 'world.toggle' }, 'aria-expanded': open ? 'true' : 'false', 'aria-controls': 'wld-body',
    onclick: () => setOpen(!open),
  }, el('span.hist-caret', {}, svgIcon(open ? 'caretDown' : 'caretRight')),
  el('span#wld-title.pane-title.zm-sec-label', {}, t('Dünya', 'World'), rows.length ? el('span.hist-count', {}, String(rows.length)) : null)))), body);
  if (!open) return;
  body.append(tabBar(cur, rows.length));
  if (cur === 'fx') {
    body.append(el('div#wld-tabpanel.wld-tabpanel', { role: 'tabpanel', 'aria-labelledby': 'wld-tab-fx' }, board ? board.fxBoardHost() : el('p.wld-empty', {}, t('Yükleniyor…', 'Loading…'))));
    if (board) board.paintFx(); else loadBoard();
    return;
  }
  const panel = el('div#wld-tabpanel.wld-tabpanel', { role: 'tabpanel', 'aria-labelledby': 'wld-tab-countries' });
  body.append(panel);
  if (!rows.length) {
    panel.append(el('p.wld-empty', {}, isDesk()
      ? t('Henüz ülke durumu yok: hepsini birlikte kurun ya da haritada bir ülke seçip "Ülke durumunu oluştur" ile başlayın.', 'No country status yet: set them all up together, or select a country on the map and start with "Set up the country status".')
      : t('Kriz Masası henüz ülke durumu girmedi.', 'The crisis desk has not entered any country status yet.')));
    if (isDesk()) panel.append(manyButton('.primary.wld-many'));
    if (crisesNow().length) panel.append(crisisWorld(redraw));
    const nn = newsNode();
    if (nn) panel.append(nn);
    return;
  }
  if (asks.length) panel.append(el('div.wld-asks', {}, ...asks.slice(0, 3).map(suggestionRow)));
  if (isDesk()) panel.append(crisisWorld(redraw)); // SPEC-v42 1.6
  const shown = showAll ? rows : rows.slice(0, FIRST);
  panel.append(sortBar(by), el('div.wld-grid', {}, ...shown.map(cardNode)));
  if (rows.length > FIRST) {
    panel.append(markLocal(el('button.btn.sm.ghost.wld-more', {
      type: 'button', dataset: { field: 'world.more' }, 'aria-expanded': showAll ? 'true' : 'false',
      onclick: () => { showAll = !showAll; lastSig = ''; paint(); },
    }, showAll ? t('Daha az göster', 'Show fewer') : t('Tümünü göster ({n})', 'Show all ({n})', { n: rows.length }))));
  }
  if (isDesk()) panel.append(manyButton('.wld-many'));
  const nn = newsNode();
  if (nn) panel.append(nn);
}

// Haberler izleyiciye aittir: giris, Kriz Masasi gozu ya da "gozuyle bak" degisince bellek temizlenir
let viewerKey = '';
function sameViewer() {
  const me = store.raw && store.raw.me;
  const key = `${me ? me.id : ''}|${isDesk() ? 1 : 0}|${store.viewAsId || ''}`;
  if (key === viewerKey) return true;
  viewerKey = key;
  news = [];
  return false;
}

function dateNow() {
  const raw = (isDesk() ? store.raw : store.view()) || {};
  const st = isObj(raw.session) && isObj(raw.session.settings) ? raw.session.settings : {};
  return typeof st.gameDate === 'string' ? st.gameDate : '';
}
const wentBack = (d) => !!(baseDate && d && d < baseDate);

// Tabani sessizce yeniler (haber yok): ilk tam durum, yeniden baglanma, onizleme, gozuyle bak, geri alinan tarih. Tarih geri gittiyse
// o tarihten sonranin haberleri ve ogrenilen kasa yonleri de duser (olmamis sayilir).
function rebase() {
  clearTimeout(timer);
  timer = null;
  sameViewer();
  const d = dateNow();
  if (wentBack(d)) {
    news = news.filter((n) => !n.date || n.date <= d);
    base = null;
  }
  baseDate = d;
  base = otherEye() || previewing() ? null : worldNewsStep(null, rowsNow()).base;
}

function step() {
  timer = null;
  if (otherEye() || previewing()) { base = null; paint(); return; }
  const d = dateNow();
  if (!sameViewer() || wentBack(d)) { rebase(); paint(); return; }
  const sameDay = !!d && d === baseDate;
  baseDate = d;
  const r = worldNewsStep(base, rowsNow(), { sameDay });
  const had = !!base;
  base = r.base;
  news = news.filter((n) => n.kind !== 'born' || base.has(n.owner)); // silinen ulke "yeni" diye kalmaz
  if (had && r.lines.length) {
    news.push(...r.lines.map((l) => ({ owner: l.owner, text: l.text, date: d, kind: l.kind })));
    if (news.length > NEWS_MAX * 2) news = news.slice(-NEWS_MAX * 2);
  }
  paint();
}

// Testler gecikmesiz cagirir
export function flushWorld() {
  if (timer) { clearTimeout(timer); step(); } else paint();
}

// Baglamsiz cagri hicbir sey kurmaz (test ve modul kaydi)
export function initWorldPanel(c) {
  if (!c || !c.store) return;
  root = document.getElementById('panel-updates');
  if (!root) return;
  host = null;
  news = [];
  base = null;
  baseDate = '';
  viewerKey = '';
  showAll = false;
  lastSig = '';
  tab = null;
  context = c;
  loadFxLib();
  if (!store.raw.me || store.isAdmin()) late(import('./crisis-ui.js').then((m) => { crises = m; return m; }));
  initGovTies();
  store.on('tieAsk', () => paint());
  store.on('dateNews', () => paint());
  store.on('openFx', async (code) => { const m = board || await loadBoard(); if (m) m.openFxBoard(code); });
  store.on('fxLib', () => { lastSig = ''; paint(); });
  store.on('change', (d) => {
    if (d && d.meta) return;
    if (!d || d.full || d.preview) { rebase(); paint(); return; }
    if (!base) { rebase(); paint(); return; }
    if (!timer) timer = setTimeout(step, DELAY_MS);
  });
  // izleyici degisti: haberler o izleyicinin degil, temizlenir; panels/updates.js paneli bastan kurdu, bolum yeniden eklenir
  store.on('viewAs', () => { news = []; rebase(); lastSig = ''; setTimeout(paint, 0); });
  store.on('preview', () => { news = []; rebase(); lastSig = ''; paint(); });
  store.on('leftTab', (key) => { if (key === 'updates') paint(); });
  store.on('countriesLoaded', () => { lastSig = ''; paint(); });
  rebase();
  paint();
}
export const init = initWorldPanel;
