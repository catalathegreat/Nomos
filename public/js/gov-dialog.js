// Zorby Map: kurgusal Model BM kriz haritasi. Ulke durumu penceresi (eski adi hukumet karti; docs/SPEC-v35.md 4.2, 4.4; SPEC-v36
// 6.4; SPEC-v37 3): ilk acilista tek "Durum" ekrani (baslik ve harita rengi serit, dort manset kadrani, en cok uc uyari, grup
// karolari, haber bandi, etkileyenler); altta "Tüm veriler" eski sekmeleri acar (Ekonomi ve kasa, Toplum, Siyaset, Olaylar; Kriz
// Masasinda Ayarlar). Eski sekme anahtarlari (treasury, health, cabinet ...) M.TAB_ALIAS ile sekmeye ve alt bolume yonlenir. Butun
// rakamlar komitenin kendi senaryosudur; gercek ulkenin resmi baslangic degeri kaynagiyla yazar (SPEC-v43). Kriz Masasi duzenler (kadranda ve karoda - / + adimlayici ve kalem;
// bolum bolum, 600 ms sonra tek gov:update; baglanti yokken yazim saklanir), Kriz Masasi disindaki herkes ayni ekrani salt okunur
// gorur (gelmeyen bolum hic cikmaz). Alanlar shared/gov.js GOV_FIELDS'ten uretilir; data-field adlari "gov.<bolum>.<anahtar>"
// kararlidir (test sozlesmesi). Iyi/kotu yonu alanin yonunden (gov-model.js FIELD_DIRECTION) renk, yazi ve okla gosterilir;
// kullaniciya renk sorulmaz. Zararsiz kod.
import { store } from './store.js';
import { op } from './api.js';
import { el, clear, modal, toast, errorMessage, confirmBox, wireTablist, showFieldError, onBeforeReload } from './ui.js';
import { svgIcon } from './map.js';
import { markWrite, markLocal, syncOfflineControls } from './offline.js';
import { createWriteQueue, retryOnReconnect } from './pendingwrites.js';
import { partyVisibilityPicker } from './panels/party-visibility.js';
import { focusItem } from './render.js';
import { registerPickMode } from './pick.js';
import { placeMode } from './command-actions.js';
import { ensureActiveLayer } from './panels/layers.js';
import { requestTool } from './draw.js';
import { t, label, pick } from '/shared/i18n.js';
import { GOV_FIELDS, GOV_SECTIONS, LEVELS, isGovKey, isStateKey, isLevel, levelIndex, computed, govField, offMap, blankCash, eventPair } from '/shared/gov.js';
import { normalizeGameDate, formatGameDate } from '/shared/schema.js';
import { HIDDEN_OWNER } from '/shared/visibility.js';
import { ECONOMY_KINDS, economyKind, newFacility, timeFactors } from '/shared/economy.js';
import { bareGlyphHTML } from './icons.js';
import { isDesk, govCardOf, settingsNow, stateFor, gameDateNow, setGovNames, govNames, ownerName, baseNamesOf, govIcon, ownerColor, levelMeter, openSetupMany, initGovNames, bindGovDialog } from './gov-names.js';
import * as M from './gov-model.js';
import * as ST from './gov-stepper.js';
import { bigMoney, numEcho } from './num-echo.js';
import { unitMeta, SPLITS, moveSplit, splitTotal, completeTo100, ageShares } from '/shared/gov-units.js';
import { neutralRelations } from './gov-relations.js';
import { openGovImport } from './io/gov-import-ui.js';
import { ecoNews } from './eco-notify.js';
import { newSetupState, setupScreen } from './gov-setup.js';
import { siegeStrip } from './siege-ui.js'; // SPEC-v41 4.5
import { landStrip } from './gov-land.js'; // SPEC-v46 2
import { heldStrip, showProvince, withHeld } from './held-ui.js'; // SPEC-v46 2

// Adlar, simge ve kucuk parcalar gov-names.js'te (pencere yuklenmeden de gerekir, SPEC-v44 3.4); eski ice aktaranlar buradan da alir
export { isDesk, govCardOf, gameDateNow, setGovNames, ownerName, baseNamesOf, govIcon, ownerColor, levelMeter, openSetupMany };

const DELAY_MS = 600; // bolum degisikligi bu kadar bekleyip tek gov:update olarak gider (SPEC-v35 4.2)
const FALLBACK_GLYPH = 'zm:factory'; // "Diger" tesisin baslangic glifi (sonra ikon panelinden degisir)
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const num = (v) => typeof v === 'number' && Number.isFinite(v);

let ctx = null;
let cur = null; // acik pencere

// ---------------------------------------------------------------- ortak okuma

// Dis iliski satirinin ulke secicisi: haritadaki ulkeler ve gorunen devletler { code, name, alt }. alt: oteki dildeki ad(lar);
// komite dosyalari cogu kez Ingilizcedir, Turkce arayuzde "Namibia" da Namibya'ya baglanir (inceleme 2a bulgu 4)
function ownerChoices() {
  const out = new Map();
  const alts = new Map();
  try {
    const names = govNames();
    if (names && typeof names.choices === 'function') {
      for (const c of names.choices()) {
        if (!c || !c.code) continue;
        out.set(c.code, c.name || c.code);
        if (Array.isArray(c.alt)) alts.set(c.code, c.alt.filter((x) => typeof x === 'string' && x));
      }
    }
  } catch { /* liste okunamadi */ }
  const v = store.view();
  for (const code of Object.keys(v.countries || {})) if (/^[A-Z]{3}$/.test(code) && !out.has(code)) out.set(code, ownerName(code));
  for (const it of v.items || []) {
    if (!it || it.type !== 'polygon' || it.kind !== 'state' || !isStateKey(it.id)) continue;
    out.set(it.id, pick(it, 'title') || it.id);
    alts.set(it.id, [it.title, it.titleEn].filter((x) => typeof x === 'string' && x));
  }
  return [...out].map(([code, name]) => ({ code, name, alt: alts.get(code) || [] })).sort((a, b) => a.name.localeCompare(b.name, M.LOCALE));
}

// ---------------------------------------------------------------- yazim kuyrugu (inspector textControl kalibi)

const queue = createWriteQueue({
  isConnected: () => !!store.connected,
  delay: DELAY_MS,
  onChange: (counts) => { store.setPending('gov', counts); markUnsent(); },
  onError: (err) => toast(errorMessage(err), 'error', 6000),
  onConflict: (entry, server, why) => {
    const lab = why === 'conflict' && entry.clash ? entry.clash() : entry.label; // alan duzeyi yazimda yalniz cakisan alanlar duser
    toast(why === 'gone'
      ? t('Bağlantı yokken ülke durumuna yazdığınız değişiklik gönderilmedi: ülke durumu artık yok.', 'The change you made to the country status while offline was not sent: the country status no longer exists.')
      : t('Bağlantı yokken "{field}" bölümüne yazdığınız değişiklik gönderilmedi, çünkü bu arada başka biri değiştirdi. Pencere sunucudaki hâli gösteriyor.',
        'The change you made to "{field}" while offline was not sent, because someone else changed it meanwhile. The window shows the server version.', { field: lab || '?' }),
    'warn', 12000);
    refresh(true);
  },
});
retryOnReconnect(store, () => queue.retryAll());
store.on('pendingWrites:discard', () => queue.clear());
if (typeof store.onFlushPending === 'function') store.onFlushPending(() => queue.settleAll());
onBeforeReload(() => queue.flushAll());

const qk = (owner, part) => `gov:${owner}|${part}`;

function sendPatch(owner, patch) {
  return op('gov:update', { id: owner, patch });
}
// SPEC-v40 BR-01: alan duzeyi yazim { 'econ.inflation': 21 } (null siler): sunucu yalniz bu alanlari degistirir, bu arada baskasinin
// yazdigi kasa, borc ya da GSYIH ezilmez
function sendSet(owner, set) {
  return op('gov:update', { id: owner, set });
}

// Ust alanin sunucudaki hali (karsilastirma metinle): bolum ve listeler JSON, metin alanlari duz
function readPart(owner, part, asText = false) {
  const c = store.rawGov(owner);
  const v = c && c[part] !== undefined ? c[part] : null;
  if (asText) return v === null ? '' : String(v);
  return JSON.stringify(v);
}

function schedule(owner, part, value, label, { asText = false, send = null } = {}) {
  queue.schedule(qk(owner, part), {
    value,
    read: () => readPart(owner, part, asText),
    send: send || ((v) => (asText ? sendSet(owner, { [part]: String(v).trim() ? v : null }) : sendPatch(owner, { [part]: JSON.parse(v) }))),
    label,
  });
}

// ---------------------------------------------------------------- bolum yazimi birlestirme (inceleme 2a bulgu 1)

// Kullanicinin degistirdigi parcalar ayri tutulur. Alan bolumunde (econ, welfare, health, people) ve borc kaleminde yalniz degisen
// alanlar gider (SPEC-v40 BR-01, sendSet): birlestirmeyi sunucu yapar, yoldaki yazim baskasinin isini silmez. Liste butun olarak
// yazilir: gidecek deger GONDERIM ANINDA canli listeyle satir satir uc yollu birlestirilir (M.mergeRows; taban yazimin basladigi
// andaki liste). Ayni satiri iki kisi degistirdiyse bu kullanicinin yazdigi gecer ve haber verilir.
// edits: qk -> { fields: Map(anahtar -> deger), bases: Map(anahtar -> yazim basladiginda sunucudaki hal), had (o an kart vardi),
//   lists: Map(liste anahtari -> { base, rows, sent }), warned, tail (siradaki son gonderim) }
const edits = new Map();
const jsonOf = (v) => JSON.stringify(v === undefined ? null : v);

// Yazimin parcalari; kuyrukta bu anahtar yoksa (gonderildi, reddedildi, atildi) eski parcalar unutulur
function editsOf(owner, part) {
  const k = qk(owner, part);
  if (!queue.has(k)) edits.delete(k);
  let e = edits.get(k);
  if (!e) { e = { fields: new Map(), bases: new Map(), had: !!store.rawGov(owner), lists: new Map(), warned: '' }; edits.set(k, e); }
  return e;
}

function liveEdits(owner, part) {
  const k = qk(owner, part);
  return queue.has(k) ? edits.get(k) || null : null;
}

// Degisen alanlarin ortak yazimi (bolum alanlari ve borc kalemleri). keyOf: alan anahtari -> set yolu; live(kart, anahtar):
// sunucudaki deger (karsilastirma metni). Baglanti kopukken yazilan da alan alan karsilastirilir: bu arada baskasinin degistirdigi
// yalniz BASKA alanlarsa yazim gider; ayni alani degistirdiyse yalniz o alan duser ve haber verilir. Sunucunun kabul ettigi alan
// e.fields'ten cikar: ayni kuyruk kaydinda sonra yazilan baska alan, araya giren baskasinin yeni degerini eski degerle ezmez.
function scheduleFields(owner, part, e, lab, spec) {
  const { keyOf, live, clean = (key, v) => v, nameOf } = spec;
  const server = (key) => jsonOf(live(store.rawGov(owner) || {}, key));
  for (const key of e.fields.keys()) if (!e.bases.has(key)) e.bases.set(key, server(key));
  const mine = (key) => jsonOf(clean(key, e.fields.get(key)));
  const clashed = () => [...e.fields.keys()].filter((key) => server(key) !== e.bases.get(key) && server(key) !== mine(key));
  const push = async () => {
    const sent = [...e.fields];
    if (!sent.length) return undefined;
    const r = await sendSet(owner, Object.fromEntries(sent.map(([key, v]) => [keyOf(key), v === undefined ? null : v])));
    for (const [key, v] of sent) {
      e.bases.set(key, jsonOf(clean(key, v)));
      if (e.fields.get(key) === v) e.fields.delete(key);
    }
    e.had = true;
    return r;
  };
  queue.schedule(qk(owner, part), {
    value: JSON.stringify([...e.fields.keys()].map((key) => [key, mine(key)])),
    read: () => '', // karar decide'da, alan alan
    decide: () => {
      if (e.had && !store.rawGov(owner)) return 'gone';
      if (clashed().length) return 'conflict';
      return [...e.fields.keys()].every((key) => server(key) === mine(key)) ? 'done' : 'send';
    },
    // sirayla: yoldaki yazimin yaniti beklenir, kabul edilen alan ikinci istege girmez (dusen yazimin alani girer)
    send: () => (e.tail = (e.tail || Promise.resolve()).then(push, push)),
    label: lab,
  });
  // cakisma: kuyruk yazimi birakti. Cakismayan alanlar yeniden siraya girer, cakisanlarin adi doner
  queue.entry(qk(owner, part)).clash = () => {
    const bad = clashed();
    for (const key of bad) { e.fields.delete(key); e.bases.delete(key); }
    if (e.fields.size) scheduleFields(owner, part, e, lab, spec);
    return bad.map(nameOf).join(', ') || lab;
  };
}

// Alan bolumunun ekrandaki hali: canli kart + bu kullanicinin degistirdigi alanlar (bos bolum null)
function mergedSection(owner, section, e = liveEdits(owner, section)) {
  const c = store.rawGov(owner);
  let cur = c && isObj(c[section]) ? c[section] : {};
  if (!e || !e.fields.size) return isObj(cur) && Object.keys(cur).length ? cur : null;
  for (const [key, value] of e.fields) cur = M.withField(owner, section, cur, key, value) || {};
  return Object.keys(cur).length ? cur : null;
}

// Listenin gidecek hali: gonderim anindaki sunucu listesiyle uc yollu birlestirme
function mergedList(owner, key, ent) {
  const theirs = serverRows(store.rawGov(owner), key);
  const base = ent.sent && jsonOf(theirs) === jsonOf(ent.sent) ? ent.sent : ent.base;
  const r = M.mergeRows(base, ent.rows, theirs);
  const max = M.LIST_MAX[key.startsWith('extra.') ? 'extra' : key] || r.rows.length;
  return { rows: r.rows.slice(0, max), clash: r.clash };
}

function clashToast(e, lab, rows) {
  const sig = jsonOf(rows);
  if (e.warned === sig) return;
  e.warned = sig;
  toast(t('Bu arada başka biri de "{field}" bölümünü değiştirdi; aynı satırlarda sizin yazdığınız onun değişikliğinin yerine geçti.',
    'Meanwhile someone else also changed "{field}"; on the same rows what you wrote replaced their change.', { field: lab }), 'warn', 10000);
}

// Liste yazimi (dis iliskiler, kabine ...): gonderim aninda birlestirilip gider; basariyla gidince taban gonderilen olur
function listSender(owner, key, lab) {
  return async () => {
    const e = edits.get(qk(owner, key));
    const ent = e && e.lists.get(key);
    if (!ent) return undefined; // parca yok: gidecek bir sey yok (liste silinmez)
    const { rows, clash } = mergedList(owner, key, ent);
    if (clash) clashToast(e, lab, rows);
    ent.sent = rows;
    const r = await sendPatch(owner, { [key]: rows.length ? rows : null });
    ent.base = rows;
    return r;
  };
}

// "Komitenin kendi satirlari": yalniz bu kullanicinin degistirdigi alt listeler gider
function extraSender(owner, lab) {
  return async () => {
    const e = edits.get(qk(owner, 'extra'));
    const out = {};
    const done = [];
    let clash = false;
    if (e) {
      for (const [key, ent] of e.lists) {
        const r = mergedList(owner, key, ent);
        clash = clash || r.clash;
        ent.sent = r.rows;
        out[key.slice(6)] = r.rows;
        done.push([ent, r.rows]);
      }
    }
    const next = M.cleanExtra(owner, out) || {};
    if (clash && e) clashToast(e, lab, next);
    const keys = Object.keys(out);
    if (!keys.length) return undefined;
    const res = await sendSet(owner, Object.fromEntries(keys.map((sec) => [`extra.${sec}`, next[sec] || null])));
    for (const [ent, rows] of done) ent.base = rows;
    return res;
  };
}

function markUnsent() {
  if (!cur || !cur.panel) return;
  for (const node of cur.panel.querySelectorAll('[data-wkey]')) {
    const off = queue.isUnsent(node.dataset.wkey);
    node.classList.toggle('gov-unsent', off);
    if (off) node.title = t('Gönderilmedi: bağlantı gelince gönderilecek', 'Not sent: it will be sent when the connection is back');
    else node.removeAttribute('title');
  }
}

// ---------------------------------------------------------------- ortak gosterim (yan panel de kullanir)

const dashIfEmpty = (s) => (s === '' || s === null || s === undefined ? '–' : s);

const GROUP_ICON = Object.freeze({
  budget: 'coin', growth: 'chart', trade: 'trade', debt: 'debt', labour: 'people',
  state: 'shield', infra: 'road', output: 'factory', social: 'heart', crime: 'alert', health: 'cross', people: 'people',
});
const DIAL_ICON = Object.freeze({ war: 'alert', budget: 'coin', stability: 'shield', gdp: 'chart', unemployment: 'people', inflation: 'percent', debtRatio: 'debt', fx: 'trade' });

// ---------------------------------------------------------------- ortak gosterim (yan panel de kullanir)

// Baslikta delegasyonun adi: Kriz Masasinda secili taraflar ve gruplar; delegasyonun kendisinde "Sizin delegasyonunuz" (sunucu
// updatedAt'i yalniz delegasyona birakir); oteki izleyicide yok (delegasyon listesi delegeye gitmez)
function delegationText(card, desk) {
  if (!isObj(card)) return '';
  if (!desk) return num(card.updatedAt) ? t('Sizin delegasyonunuz', 'Your delegation') : '';
  const d = isObj(card.delegation) ? card.delegation : null;
  if (!d) return '';
  const profiles = store.raw.profiles || [];
  const groups = store.raw.groups || [];
  const names = [
    ...(Array.isArray(d.profiles) ? d.profiles : []).map((id) => { const p = profiles.find((x) => x.id === id); return p ? p.displayName || '' : ''; }),
    ...(Array.isArray(d.groups) ? d.groups : []).map((id) => { const g = groups.find((x) => x.id === id); return g ? pick(g, 'name') || '' : ''; }),
  ].filter(Boolean);
  return names.length ? t('Delegasyon: {list}', 'Delegation: {list}', { list: names.join(', ') }) : '';
}

// SPEC-v37 3.2 baslik: harita rengi serit, ulke adi (withName), delegasyon
export function statusHead(owner, card, desk, { withName = true, withDelegation = true } = {}) {
  const color = ownerColor(owner);
  const del = withDelegation ? delegationText(card, desk) : '';
  return el('div.gov-head', {},
    el(`span.gov-stripe${color ? '' : '.plain'}`, { 'aria-hidden': 'true', style: color ? { background: color } : undefined }),
    el('div.gov-head-text', {},
      withName ? el('span.gov-head-name', {}, ownerName(owner)) : null,
      del ? el('span.gov-head-del', {}, del) : null));
}

// Yon oku (renk tek basina kalmaz: ok bicimi ve yazi da var)
function arrowNode(dir, better = null) {
  if (dir !== 'up' && dir !== 'down') return null;
  const tone = better === true ? '.tone-good' : better === false ? '.tone-bad' : '';
  return el(`span.gov-arrow.${dir}${tone}`, { 'aria-hidden': 'true' }, dir === 'up' ? '\u25B2' : '\u25BC');
}

const ARROW_WORD = (dir) => (dir === 'up' ? t('yükseldi', 'up') : dir === 'down' ? t('düştü', 'down') : '');

// Egilimin okunan metni: "yükseldi, önce Orta" (prev yoksa '')
function trendLabel(field, tr, currency = '', at = null) {
  if (!tr) return '';
  return [ARROW_WORD(tr.dir), M.trendText(field, tr, currency, at)].filter(Boolean).join(', ');
}

// Egilim satiri: "▲ önce Orta" (prev yoksa null). Gorseldir: okunan metin (trendLabel) kadranin ve satirin erisilebilir adinda
// (v37 inceleme D18: rolsuz span'in aria-label'i ekran okuyucuya ulasmiyordu)
function trendNode(field, tr, currency = '', at = null) {
  if (!tr) return null;
  return el('span.gov-trend', { 'aria-hidden': 'true' }, arrowNode(tr.dir, tr.better), el('span', {}, M.trendText(field, tr, currency, at)));
}

// Olcer: derecede alti bolme (yone gore renk), yuzdede tek cubuk; olculemeyen deger null
// SPEC-v39 3.2: oran birimi (enflasyon, buyume, faiz) sifir merkezli gosterge: ortadan degere uzanan parca
function gaugeNode(type, value, tone, name, section = '', key = '') {
  if (type === 'level') return levelMeter(value, name, tone);
  const c = section && key ? M.centerGauge(section, key, value) : null;
  if (c) {
    return el(`span.gov-bar.gov-bar-center.tone-${tone || 'neutral'}${c.neg ? '.neg' : ''}`, { 'aria-hidden': 'true' },
      el('i', { style: { left: `${Math.round(c.from * 10) / 10}%`, width: `${Math.round((c.to - c.from) * 10) / 10}%` } }), el('b.gov-bar-zero'));
  }
  const fill = M.gaugeFill(type, value);
  if (fill === null) return null;
  return el(`span.gov-bar.tone-${tone || 'neutral'}`, { 'aria-hidden': 'true' }, el('i', { style: { width: `${Math.round(fill * 100)}%` } }));
}

// Tonun yazisi ("iyi", "dikkat", "risk"); notrde yok
function toneNode(tone) {
  const s = M.toneText(tone);
  return s ? el(`span.gov-tone.tone-${tone}`, {}, s) : null;
}

// SPEC-v37 3.2 manset kadrani: simge, kucuk ad, buyuk sayi, olcer, alt satir (aylik net, buyume) okla, ton yazisi, egilim.
// src: resmi kaynagin kucuk yili (srcTag). spark: gidis cizgisi (gov-trend.js). controls: Kriz Masasinin adimlayicilari (yoksa salt okunur). trendText: egilimin okunan metni (erisilebilir ada girer).
export function dialNode(d, { trend = null, trendText = '', controls = null, extra = null, why = null, src = null, spark = null } = {}) {
  const tone = d.tone || 'neutral';
  // SPEC-v39 3.2: birim eki (donem, kisi) degerin altinda; aria adina da girer
  const unit = d.fieldKey && num(d.value) ? M.valueSuffix(d.section, d.fieldKey) : '';
  const parts = [`${d.label}: ${[d.rough ? M.near(d.text, true) : d.text, unit].filter(Boolean).join(' ')}`];
  if (d.detail) parts.push(d.detail);
  if (d.sub) parts.push(d.sub.label ? `${d.sub.label}: ${d.sub.text}` : d.sub.text);
  if (M.toneText(tone)) parts.push(M.toneText(tone));
  if (trendText) parts.push(trendText);
  if (src) parts.push(src.title);
  return el(`div.gov-dial.tone-${tone}`, { role: 'group', dataset: { stat: d.key }, 'aria-label': parts.join(', ') },
    el('div.gov-dial-top', { 'aria-hidden': 'true' }, govIcon(DIAL_ICON[d.key] || 'flag', 'gov-dial-ico'), el('span.gov-dial-lab', {}, d.label), src, toneNode(tone)),
    el('div.gov-dial-main', {}, el(d.empty ? 'div.gov-dial-none' : 'div.gov-dial-val', { 'aria-hidden': 'true', title: d.rough ? M.ROUGH_NOTE : undefined }, d.rough ? M.near(d.text) : d.text), unit ? el('div.gov-dial-unit', { 'aria-hidden': 'true' }, unit) : null, why),
    gaugeNode(d.type, d.value, tone, d.label, d.section, d.fieldKey),
    d.sub ? el('div.gov-dial-sub', { 'aria-hidden': 'true', title: d.sub.label || undefined }, arrowNode(d.sub.dir, d.sub.tone === 'good' ? true : d.sub.tone === 'bad' ? false : null), el('span', {}, d.sub.text)) : null,
    d.detail ? el('div.gov-dial-detail', { 'aria-hidden': 'true' }, d.detail) : null,
    trend, controls, spark, extra);
}

// SPEC-v43 4.2: kadranin baslangic degerinin yili ("2025"), ondan ayrilinca "oyun hesabı", bos alan dolduysa "oyun değeri"; kaynagi yoksa null
export function srcTag(card, d) {
  const s = M.dialSource(card, d, fxNow());
  return s ? el('span.gov-src', { title: s.fill ? t('başlangıçta oyun değeri (resmi değeri yok)', 'game value at the start (no official value)')
    : s.est ? t('GSYİH\'si girilmemiş bir ülkenin gelirinden hesaplanan pay da içinde', 'includes a part worked out from the income of a country whose GDP is not entered')
    : s.moved ? t('oyunda değişti; başlangıç değeri: Dünya Bankası, {y}', 'changed in the game; starting value: World Bank, {y}', { y: s.year })
    : s.pay ? t('başlangıç değeri: resmi veriden, elindeki toprağa göre', 'starting value: from official data, by the land it holds')
      : t('başlangıç değeri: Dünya Bankası, {y}', 'starting value: World Bank, {y}', { y: s.year }) }, M.sourceMark(s)) : null;
}

// Kadranlar: masaustunde dort yan yana, telefonda ve yan panelde 2x2
export function dialGrid(nodes, { compact = false } = {}) {
  const list = (nodes || []).filter(Boolean);
  if (!list.length) return null;
  return el(`div.gov-dials${compact ? '.compact' : ''}`, {}, ...list);
}

// SPEC-v37 3.2 uyarilar: en cok max rozet, fazlasi "+n uyarı" (dokununca yerinde uzar). Uyariya dokununca onGroup(karo) ya da
// onItem(ikon). Uyari yoksa null.
export function warningList(warnings, { max = 3, onGroup = null, onItem = null } = {}) {
  const all = Array.isArray(warnings) ? warnings : [];
  if (!all.length) return null;
  const list = el('ul.gov-alerts', { 'aria-label': t('Uyarılar', 'Warnings') });
  // agirlik yalniz renkle kalmaz: rozette "dikkat" ya da "risk" yazisi da var (v37 inceleme D19)
  const node = (w) => {
    const tone = w.tone === 'bad' ? 'bad' : 'warn';
    return el('li', {}, markLocal(el(`button.gov-alert.tone-${tone}`, {
      type: 'button', dataset: { field: `gov.alert.${w.key}` }, 'aria-label': `${w.text}, ${M.toneText(tone)}`,
      onclick: () => { if (w.itemId) { if (onItem) onItem(w.itemId); } else if (onGroup && w.group) onGroup(w.group); },
    }, govIcon('alert', 'gov-alert-ico'), el('span.gov-alert-text', {}, w.text), toneNode(tone))));
  };
  for (const w of all.slice(0, max)) list.append(node(w));
  if (all.length > max) {
    const rest = all.length - max;
    const li = el('li.gov-alert-more-li', {});
    const more = markLocal(el('button.gov-alert-more', {
      type: 'button', dataset: { field: 'gov.alert.more' },
      onclick: () => {
        const nodes = all.slice(max).map(node);
        for (const n of nodes) list.insertBefore(n, li);
        li.remove();
        const b = nodes[0] && nodes[0].querySelector('button');
        if (b && typeof b.focus === 'function') b.focus();
      },
    }, t('+{n} uyarı', rest === 1 ? '+1 warning' : '+{n} warnings', { n: rest })));
    li.append(more);
    list.append(li);
  }
  return list;
}

// Derece rozeti: ad, derece adi ve doluluk ("Tüm veriler" salt okunur satirlari)
export function levelBadge(field, value, { main = false } = {}) {
  const i = levelIndex(value);
  const text = M.levelLabel(value);
  const name = field ? label(field) : '';
  return el(`span.gov-badge${main ? '.main' : ''}`, {
    role: 'img', dataset: { level: value || '' },
    'aria-label': t('{name}: {level} (6 dereceden {n}.)', '{name}: {level} (level {n} of 6)', { name, level: text, n: i + 1 }),
  }, el('span.gov-badge-lab', { 'aria-hidden': 'true' }, name), el('span.gov-badge-val', { 'aria-hidden': 'true' }, text),
  el('span.gov-meter', { 'aria-hidden': 'true' }, el('i', { style: { width: `${Math.round(((i + 1) / LEVELS.length) * 100)}%` } })));
}

// "Bu ulkeyi etkileyenler" (SPEC-v36 6.3): glif, ad, etki, durum; tiklayinca haritada gosterir. onShow verilirse once o cagrilir
// (pencere kapanir). Fazlasi "Hepsi (N)": onAll verilirse o (kart penceresinin "Tesisler ve etkiler" tablosu), verilmezse liste
// yerinde uzar. Tabloyu goremeyen izleyicide (rakam gormeyen rakip) onAll verilmez (2A inceleme: dugme hicbir sey yapmiyordu).
// Satir yoksa null.
export function influencerList(rows, { max = 5, currency = '', onAll = null, onShow = null, title = t('Bu ülkeyi etkileyenler', 'Affecting this country') } = {}) {
  if (!Array.isArray(rows) || !rows.length) return null;
  const list = el('ul.gov-inf', { 'aria-label': title });
  const rowNode = (r) => {
    // rakami ve etkisi gelmeyen izleyicide (rakip delege) yalniz tur yazilir: "etkisi yok" demek yanlis olurdu
    const what = M.influenceText(r, currency) || (!r.numbers ? M.KIND_LABEL(r.kind) : r.condition && r.condition !== 'ok' ? t('şu an katkısı yok', 'adds nothing right now') : t('etkisi girilmedi', 'no effect set'));
    const cond = r.condition && r.condition !== 'ok' ? M.conditionLabel(r.condition) : '';
    const name = r.title || M.KIND_LABEL(r.kind);
    const tip = [name, what, cond].filter(Boolean).join(' · ');
    return el('li', {}, markLocal(el(`button.gov-inf-row${cond ? '.off' : ''}`, {
      type: 'button', dataset: { field: `gov.inf.${r.id}`, cond: r.condition || 'ok' }, title: t('{x}: haritada göster', '{x}: show on the map', { x: tip }),
      'aria-label': t('{x}: haritada göster', '{x}: show on the map', { x: tip }),
      onclick: () => { if (onShow) onShow(); focusItem(r.id); },
    }, el('span.gov-inf-ico', { 'aria-hidden': 'true', html: bareGlyphHTML(r.glyph) || bareGlyphHTML(economyKind(r.kind) ? economyKind(r.kind).glyph : '') }),
    el('span.gov-inf-name', {}, name), el('span.gov-inf-what', {}, what), cond ? el('span.gov-inf-cond', {}, cond) : null)));
  };
  for (const r of rows.slice(0, max)) list.append(rowNode(r));
  const box = el('div.gov-inf-box', {}, el('h5.gov-inf-title', {}, title), list);
  if (rows.length > max) {
    const all = markLocal(el('button.btn.sm.gov-inf-all', {
      type: 'button', dataset: { field: 'gov.inf.all' },
      onclick: () => {
        if (onAll) { onAll(); return; }
        // yerinde uzat: kalan satirlar eklenir, dugme kalkar, odak ilk yeni satira
        const more = rows.slice(max).map(rowNode);
        list.append(...more);
        all.remove();
        const first = more[0] && more[0].querySelector('button');
        if (first && typeof first.focus === 'function') first.focus();
      },
    }, t('Hepsi ({n})', 'All ({n})', { n: rows.length })));
    box.append(all);
  }
  return box;
}

// "..." menusu: ikincil ve yedek islemler (elle isleme, kasaya ekle, tesisi kaldir). Acilir <details>: klavyeyle acilir, pencere
// icinde kalir (Esc pencereyi kapatir, ayri menu katmani yok). Dugum yoksa null.
export function moreMenu(field, nodes, { text = t('Diğer işlemler', 'More actions') } = {}) {
  const list = (nodes || []).filter(Boolean);
  if (!list.length) return null;
  const det = el('details.gov-more', { dataset: { field } });
  const sum = el('summary.gov-more-sum', { title: text }, svgIcon('dots', 'gov-more-dots'), el('span.gov-more-text', {}, text));
  // Esc yalniz acik menuyu kapatir, pencereyi degil (2A inceleme): pencerenin Esc dinleyicisi defaultPrevented olayi atlar
  det.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !det.open) return;
    e.preventDefault();
    e.stopPropagation();
    det.open = false;
    try { sum.focus(); } catch { /* odak verilemedi */ }
  });
  det.append(sum, el('div.gov-more-body', {}, ...list));
  return det;
}

export function settleToast(r) {
  const done = r && Array.isArray(r.settled) ? r.settled : [];
  const started = r && Array.isArray(r.started) ? r.started : [];
  if (done.length) {
    const a = done[0];
    return t('Gelir ve giderler kasaya işlendi: {a} ({n} gün). Ctrl+Z ile geri alınır.',
      a.days === 1 ? 'Income and expenses were added to the treasury: {a} (1 day). Ctrl+Z undoes it.' : 'Income and expenses were added to the treasury: {a} ({n} days). Ctrl+Z undoes it.',
      { a: M.signedText(a.amount), n: a.days });
  }
  if (started.length) return t('İşlenmiş gün bugünden başlatıldı; sonraki işlem bugünden sonraki günleri sayar.', 'Processing starts from today; the next run counts the days after today.');
  return t('İşlenecek yeni gün yok.', 'There are no new days to process.');
}

// "Gelir ve giderleri isle" (gov:settle, yalniz bu kart, bugunku oyun tarihine kadar)
export async function settleOwner(owner) {
  const through = gameDateNow();
  if (!through) { toast(M.settleState({}, '', null).reason, 'warn', 6000); return false; }
  try {
    const r = await op('gov:settle', { ids: [owner], through });
    toast(settleToast(r), 'ok', 7000);
    // SPEC-v39 4.6 adim 3 (inceleme A2): kuru eksik kalem islenmediyse ayrica uyari (tarih ilerletmesindeki uyariyla ayni metin)
    if (r && Array.isArray(r.skippedLoans) && r.skippedLoans.length) {
      await import('./gamedate.js').then((m) => m.noticeSettleSkipped({ settle: { skippedLoans: r.skippedLoans } })).catch(() => {});
    }
    return true;
  } catch (e) {
    toast(errorMessage(e), 'error', 6000);
    return false;
  }
}

// ---------------------------------------------------------------- pencere

// SPEC-v37 3.1: ad "Ülke durumu". Durum ekraninda ulkenin adi basliktaki buyuk yazidadir; "Tüm veriler"de pencere basliginda.
function titleFor(owner, status = false) {
  return status ? t('Ülke durumu', 'Country status') : t('Ülke durumu: {name}', 'Country status: {name}', { name: ownerName(owner) });
}

// Pencere icin kartin, tesislerin, etkilerin ve tarihin imzasi: degismediyse yeniden cizilmez
function dialogSig(s, desk, card) {
  const st = stateFor(desk);
  const view = card ? M.cardView(card, { state: st, owner: s.owner, desk }) : null;
  return JSON.stringify([desk, card, fxNow(), !!LZ, settingsNow().ties || 0, settingsNow().crises || 0, M.influencers(st, s.owner, { desk }), view ? view.explain : 0, gameDateNow(), ownerName(s.owner),
    s.active === 'settings' || (s.active === 'summary' && desk) ? [store.raw.profiles.map((p) => [p.id, p.displayName, p.groupIds, p.role]), (store.raw.groups || []).map((g) => [g.id, g.name]), (store.raw.factions || []).map((f) => [f.id, f.name, f.color, f.parties, f.country])] : 0,
    s.active === 'politics' ? ownerChoices().length : 0, s.active === 'summary' ? [ownerColor(s.owner), ecoNews(s.owner), desk && M.siegeNow() ? M.siegeNow().hidden : 0] : 0]);
}

// Odak bir yazi kutusundaysa (yaziliyor) pencere yeniden cizilmez; odak cikinca cizilir (yazilan kutu ezilmez)
function typing(s) {
  const a = document.activeElement;
  if (!a || !s.panel || !s.panel.contains(a)) return false;
  if (a.tagName === 'TEXTAREA' || a.tagName === 'SELECT') return true;
  if (typeof a.closest === 'function' && a.closest('.gov-exact')) return true; // kalem kutusunun olcek cipleri de yazimin parcasidir
  return a.tagName === 'INPUT' && !['checkbox', 'radio', 'range', 'button'].includes(String(a.getAttribute('type') || 'text'));
}

function visibleTabs(desk, card, facilities) {
  if (desk) return M.TABS.map((x) => x.key);
  return M.readOnlyTabs(card, facilities);
}

// SPEC-v39 2.2: para birimi listesi (shared/currencies.js, yaklasik 26 KB), kur ve bag motoru (shared/fx.js, shared/econ-link.js) ve
// onlari kullanan ekran parcalari (Neden?, borc panosu, para secici) pencere ilk acilirken dinamik yuklenir; gelince pencere yeniden
// cizilir. Yuklenmeden once (ya da yuklenemezse) ekran v38 gibidir: kod ya da eski ad, bagsiz etkin deger.
let LZ = null; // { C: currencies, F: fx, L: econ-link, W: gov-why, LN: gov-loans, P: currency-picker, PL: gov-policy, PO: gov-politics, TI: gov-ties, SH: shocks, CR: crisis-ui, GP: gov-player, RE: gov-real-ui, TR: gov-trend }
let lazyAsked = null;
function loadLazy() {
  if (lazyAsked) return lazyAsked;
  lazyAsked = Promise.all([import('/shared/currencies.js'), import('/shared/fx.js'), import('/shared/econ-link.js'), import('./gov-why.js'),
    import('./gov-loans.js'), import('./currency-picker.js'), import('./gov-policy.js'), import('./gov-politics.js'), import('./gov-ties.js'),
    import('/shared/shocks.js'), import('./crisis-ui.js'), import('./gov-player.js'), import('./gov-real-ui.js'), import('./gov-trend.js')])
    .then(([C, F, L, W, LN, P, PL, PO, TI, SH, CR, GP, RE, TR]) => {
      LZ = { C, F, L, W, LN, P, PL, PO, TI, SH, CR, GP, RE, TR };
      askReal();
      TI.loadPartyCountry().then(() => rerender()).catch(() => {});
      M.setCurrencyTable(C);
      L.linkCountryNames(baseNamesOf); // SPEC-v41 1
      M.setLinkView(L.econView, L.worldInputs); // SPEC-v39 4.5: ozet ve kenar panelinin aylik neti bagli kartta econView'dan (inceleme A2)
      rerender();
      return LZ;
    })
    .catch((e) => { lazyAsked = null; console.error('[gov] modul yuklenemedi', e); return null; });
  return lazyAsked;
}
// SPEC-v43 2.1: resmi veri dosyasini yalniz masa ve yalniz ulke penceresi acikken indirir; gelince ekran yeniden cizilir
const askReal = () => (LZ && cur && isDesk() && !LZ.RE.realReady() ? LZ.RE.loadReal().then((d) => { if (d) rerenderSoon(); return d; }) : Promise.resolve(null));
// yazi kutusu acikken pencere ezilmez (refresh ile ayni kural)
const rerenderSoon = () => { if (cur && typing(cur)) cur.deferred = true; else rerender(); };
const loadCurrencies = () => { loadLazy(); };
// Bekleyen alan yazimlari gitsin (gov-real-ui.js islemden once cagirir)
export const settleGovWrites = () => queue.settleAll();
// Testler ve "Bitti" icin: tembel moduller yuklendi (cozulen deger moduller ya da null)
export function govDialogReady() {
  return loadLazy();
}

// Ulke durumu penceresini acar (disa acik imza; "Ülkem" dugmesi ve panel cagirir). Acik pencere varsa o sahip icin sekmeyi one
// getirir. tab: bos ya da 'summary' Durum ekrani; yeni sekme anahtari ya da eski anahtar (M.TAB_ALIAS: sekme ve alt bolum).
// focus: odaklanacak data-field ("gov.tile.<grup>" verilirse o karo acik gelir). Doner: pencere kapaninca cozulen Promise
export function openGovDialog(owner, { tab = '', focus = '' } = {}) {
  if (!isGovKey(owner)) return Promise.resolve(null);
  if (!isDesk() && !govCardOf(owner, false)) return Promise.resolve(null);
  if (cur && cur.owner === owner) { if (tab) selectTab(tab); return cur.done; }
  if (cur && cur.close) cur.close();
  const r = M.resolveTab(tab) || { tab: 'summary', part: '' };
  const s = {
    owner, active: r.tab, part: r.part, sig: '', deferred: false, work: {}, focusHint: focus, tabsKey: '',
    onlyFilled: null, shown: new Set(), openParts: new Map(), editing: '', relEdit: -1,
    // SPEC-v39: acik "Eksik" listeleri (grup)
    missing: new Set(),
    // SPEC-v39 7.1: kart yokken kurulumun secimleri
    setup: newSetupState(),
    player: { open: false, all: false }, // SPEC-v42 2.3: "Kim oynuyor?" satiri
  };
  loadCurrencies();
  ST.bindPress();
  if (typeof focus === 'string' && focus.startsWith('gov.tile.')) {
    s.openParts.set(`tile.${focus.slice(9)}`, true);
    s.part = `tile.${focus.slice(9)}`;
  }
  s.tablist = el('div.gov-tabs', { role: 'tablist', 'aria-label': t('Tüm veriler', 'All data') });
  // "Tüm veriler"de Durum ekranina donus (sekme degil: sekme seridinin disinda)
  s.back = markLocal(el('button.btn.sm.gov-back', { type: 'button', dataset: { field: 'gov.tab.summary' }, onclick: () => selectTab('summary') },
    govIcon('back'), el('span', {}, t('Durum', 'Status'))));
  s.tabwrap = el('div.gov-tabs-wrap', {}, s.tablist);
  s.nav = el('div.gov-nav', {}, s.back, s.tabwrap);
  s.tablist.addEventListener('scroll', () => tabFade(s), { passive: true });
  s.panel = el('div.gov-panel', { role: 'tabpanel', id: 'gov-panel', tabindex: '-1' });
  cur = s;
  askReal();
  const offs = [];
  s.done = modal({
    title: titleFor(owner),
    body: el('div.gov-body', {}, s.nav, s.panel),
    wide: true, extraClass: 'gov-modal', outsideCloses: false, autoFocusInput: false, undo: true, // Ctrl+Z pencere acikken (D-02)
    actions: [{ label: t('Kapat', 'Close'), value: null }],
    onOpen: (mctx) => {
      s.box = mctx.box;
      s.close = () => mctx.close(null);
      refresh(true);
    },
    onDismiss: () => { queue.flushAll(); return true; },
  }).then((v) => {
    queue.flushAll();
    for (const off of offs) off();
    if (cur === s) cur = null;
    return v;
  });
  offs.push(store.on('change', (d) => { if (!d || !d.meta) refresh(); }));
  offs.push(store.on('viewAs', () => refresh(true)));
  offs.push(store.on('connection', () => syncOffline()));
  offs.push(store.on('siege', () => refresh())); // SPEC-v41 4.5
  offs.push(store.on('countriesLoaded', rerenderSoon)); // yavas baglantida adlar pencereden sonra iner (v49 D-3)
  offs.push(store.on('tieAsk', () => { if (s.active === 'summary') refresh(true); }));
  offs.push(store.on('ecoNews', () => { if (s.active === 'summary') refresh(); }));
  wireTablist(s.tablist, (node) => selectTab(node.dataset.tab, { keepFocus: true }));
  // ertelenen cizim: odak yazi kutusundan cikinca. Kisa bekleme: ayni tikla basilan dugme cizimden once tiklansin
  s.panel.addEventListener('focusout', () => {
    setTimeout(() => { if (cur === s && s.deferred && !typing(s)) refresh(true); }, 300);
  });
  return s.done;
}

// Sekmeyi secer; eski anahtar (cabinet, treasury, visibility ...) yeni sekmeyi acar ve o alt bolumu acik getirir
export function selectTab(key, { keepFocus = false } = {}) {
  const s = cur;
  const r = M.resolveTab(key);
  if (!s || !r) return;
  // Durum'a donuste odak "Tüm veriler"deki o sekmenin baglantisina (geri dugmesi Durum'da gizlidir)
  if (r.tab === 'summary' && s.active !== 'summary') s.focusHint = `gov.tab.${s.active}`;
  s.active = r.tab;
  s.part = r.part;
  refresh(true);
  if (keepFocus) {
    const btn = s.tablist.querySelector(`[data-tab="${r.tab}"]`);
    if (btn && document.activeElement !== btn) btn.focus();
  }
}

// Acik pencereyi kapatir (testler ve "Haritada goster")
export function closeGovDialog() {
  if (cur && cur.close) cur.close();
}

export function govDialogOwner() {
  return cur ? cur.owner : '';
}

function refresh(force = false) {
  const s = cur;
  if (!s || !s.panel || !s.box) return;
  const desk = isDesk();
  const card = govCardOf(s.owner, desk);
  if (!desk && !card) {
    toast(t('Bu ülkenin durumu artık size açık değil.', 'This country status is no longer open to you.'), 'info', 5000);
    s.close();
    return;
  }
  const sig = dialogSig(s, desk, card);
  if (!force && sig === s.sig) return;
  if (!force && typing(s)) { s.deferred = true; return; }
  s.deferred = false;
  s.sig = sig;
  render(s, desk, card);
}

// Sekme seridinde tasma varsa kenarda solma (SPEC-v36 6.4): data-more="left right"
function tabFade(s) {
  const n = s.tablist;
  const w = Number(n.scrollWidth) || 0;
  const v = Number(n.clientWidth) || 0;
  const x = Number(n.scrollLeft) || 0;
  const more = [];
  if (w > v + 1 && x > 1) more.push('left');
  if (w > v + 1 && x + v < w - 1) more.push('right');
  s.tabwrap.dataset.more = more.join(' ');
}

function paintTabs(s, keys) {
  const key = keys.join('|');
  if (s.tabsKey !== key) {
    s.tabsKey = key;
    clear(s.tablist);
    for (const k of keys) {
      const tab = M.TABS.find((x) => x.key === k);
      s.tablist.append(el('button.gov-tab', {
        type: 'button', role: 'tab', id: `gov-tab-${k}`, 'aria-controls': 'gov-panel', dataset: { tab: k, field: `gov.tab.${k}` },
        onclick: () => selectTab(k, { keepFocus: true }),
      }, tab.label));
    }
  }
  for (const b of s.tablist.querySelectorAll('[role="tab"]')) {
    const on = b.dataset.tab === s.active;
    b.classList.toggle('on', on);
    b.setAttribute('aria-selected', on ? 'true' : 'false');
    b.setAttribute('tabindex', on ? '0' : '-1');
  }
  tabFade(s);
}

function render(s, desk, card) {
  const st = stateFor(desk);
  const facilities = M.facilityRows(st, s.owner, { desk });
  const keys = visibleTabs(desk, card, facilities);
  if (!keys.includes(s.active)) { s.active = 'summary'; s.part = ''; }
  // SPEC-v37 3.2: ilk ekran Durum (sekme seridi yok); sekmeler "Tüm veriler"de
  const status = s.active === 'summary';
  s.nav.hidden = status;
  if (status) { s.tabsKey = ''; clear(s.tablist); } else paintTabs(s, keys.filter((k) => k !== 'summary'));
  const head = s.box.querySelector('.modal-head h3');
  if (head) head.textContent = titleFor(s.owner, status);
  // odak: ayni data-field'li dugum yeniden cizimde geri gelir; focusHint (yeni satir, tasinan satir) once gelir
  const a = document.activeElement;
  const keep = s.focusHint || (a && s.panel.contains(a) && a.dataset ? a.dataset.field || '' : '');
  s.focusHint = '';
  const view = card ? M.cardView(card, { state: st, owner: s.owner, desk }) : { card: null, explain: {} };
  const x = { s, owner: s.owner, desk, card, st, gameDate: gameDateNow(), facilities, view, inf: M.influencers(st, s.owner, { desk }), tabs: keys };
  x.unit = curOf(card);
  // SPEC-v39 6.1: "Tüm veriler" satirlarinin Neden? dugmesi icin ayni gorunum (Durum ekrani kendisi hesaplar)
  x.ev = LZ && card && s.active !== 'summary' ? econOf(x, draftCard(x)) : null;
  if (s.part) s.openParts.set(s.part, true);
  // Telefonda dokunulan dugme kalkarken yerlesim araya giriyor, bosalan panel kaydirmayi basa aliyordu (her dokunusta en uste ziplama)
  const scroller = s.painted === s.active && typeof s.panel.closest === 'function' ? s.panel.closest('.modal-body') : null;
  const top = scroller ? scroller.scrollTop : 0;
  s.painted = s.active;
  clear(s.panel);
  if (status) {
    s.panel.setAttribute('role', 'region');
    s.panel.removeAttribute('aria-labelledby');
    s.panel.setAttribute('aria-label', t('Durum', 'Status'));
  } else {
    s.panel.setAttribute('role', 'tabpanel');
    s.panel.removeAttribute('aria-label');
    s.panel.setAttribute('aria-labelledby', `gov-tab-${s.active}`);
  }
  let nodes;
  try {
    nodes = TAB_BUILDERS[s.active](x);
  } catch (e) {
    console.error('[gov] sekme kurulamadi', e);
    nodes = [el('p.gov-reason', {}, errorMessage(e))];
  }
  s.panel.append(...nodes.flat().filter(Boolean));
  if (scroller && scroller.scrollTop !== top) scroller.scrollTop = top;
  // eski anahtarla ya da uyariyla gelinen alt bolum: gorunur alana (bir kez)
  if (s.part) {
    const part = s.panel.querySelector(`[data-part="${CSS.escape(s.part)}"]`);
    s.part = '';
    if (part && typeof part.scrollIntoView === 'function') { try { part.scrollIntoView({ block: 'start' }); } catch { /* kaydirilamadi */ } }
  }
  if (keep) {
    let node = s.panel.querySelector(`[data-field="${CSS.escape(keep)}"]`);
    // sinira gelip pasiflesen adim dugmesi: odak ayni gruptaki acik dugmeye (body'ye dusmez; v37 inceleme D4)
    if (node && node.disabled && typeof node.closest === 'function') {
      const grp = node.closest('.gov-steps');
      node = grp ? [...grp.querySelectorAll('button')].find((b) => !b.disabled) || null : null;
    }
    if (node && !node.disabled) { try { node.focus({ preventScroll: true }); } catch { /* odak verilemedi */ } }
  }
  syncOffline();
  markUnsent();
}

function syncOffline() {
  if (cur && cur.box) syncOfflineControls(cur.box, store.connected);
}

function rerender() {
  if (cur) refresh(true);
}

// ---------------------------------------------------------------- denetimler

let seq = 0;
const uid = (p) => `${p}-${++seq}`;

function fieldLine(text, control, { id = '', extra = null, cls = '' } = {}) {
  const lab = id ? el('label.gov-label', { for: id }, text) : el('span.gov-label', {}, text);
  return el(`div.gov-field${cls ? '.' + cls : ''}`, {}, lab, el('div.gov-control', {}, control, extra));
}

function readLine(text, value, cls = '') {
  return el(`div.gov-field.ro${cls ? '.' + cls : ''}`, {}, el('span.gov-label', {}, text),
    el('div.gov-control', {}, value instanceof Node ? value : el('span.gov-value', {}, dashIfEmpty(value))));
}

function note(text, cls = 'gov-note') {
  return el(`p.${cls}`, {}, text);
}

function iconButton(name, text, field, onClick, { write = true, disabled = false } = {}) {
  const b = el('button.icon-btn.gov-icon-btn', { type: 'button', title: text, 'aria-label': text, dataset: { field }, onclick: onClick, disabled }, svgIcon(name));
  return write ? markWrite(b) : b;
}

function button(text, field, onClick, { kind = '', write = true, disabled = false, reason = '' } = {}) {
  const b = el(`button.btn.sm${kind ? '.' + kind : ''}`, { type: 'button', dataset: { field }, onclick: onClick, disabled }, text);
  if (reason) b.title = reason;
  return write ? markWrite(b) : b;
}

// Yazi kutusu (yazim kuyruguna yazar). onValue(metin) her harfte
function textBox(field, value, { max = 200, multiline = false, wkey = '', placeholder = '', aria = '', type = 'text' } = {}, onValue) {
  const id = uid('gov-in');
  const node = multiline
    ? el('textarea.input.gov-area', { id, rows: 2, maxLength: max, placeholder: placeholder || undefined })
    : el('input.input.gov-input', { id, type, maxLength: max, autocomplete: 'off', placeholder: placeholder || undefined });
  node.value = value === undefined || value === null ? '' : String(value);
  node.dataset.field = field;
  if (wkey) node.dataset.wkey = wkey;
  if (aria) node.setAttribute('aria-label', aria);
  node.addEventListener('input', () => onValue(node.value));
  if (!multiline) {
    node.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      if (wkey) queue.flush(wkey);
    });
  }
  return node;
}

// ---------------------------------------------------------------- alan bolumleri (econ, welfare, health, people)

// Bolumun yazilmakta olan hali: canli kart + bekleyen alanlar (x.card cizim anindakidir; yazilirken pencere yeniden cizilmez)
function sectionDraft(x, section) {
  const d = mergedSection(x.owner, section);
  return isObj(d) ? d : {};
}

// Yalniz degisen alan saklanir ve gider (araya giren baska alan silinmez)
function writeField(x, section, key, value) {
  if (x.s && x.s.shown) x.s.shown.add(`${section}.${key}`); // "Yalniz dolu alanlar" acikken yazilan alan gorunur kalir
  const e = editsOf(x.owner, section);
  e.fields.set(key, value);
  const sec = GOV_SECTIONS.find((g) => g.key === section);
  scheduleFields(x.owner, section, e, sec ? label(sec) : section, {
    keyOf: (k) => `${section}.${k}`,
    live: (card, k) => (isObj(card[section]) ? card[section][k] : undefined),
    clean: (k, v) => { const c = M.withField(x.owner, section, {}, k, v); return c ? c[k] : undefined; },
    nameOf: (k) => label(govField(section, k) || {}) || k,
  });
}

// ---------------------------------------------------------------- birimli giris (SPEC-v39 3)

// Komite geneli kur tablosu (settings.fx, SPEC-v39 2.3) ve kartin parasinin gosterimi (simge, kod ya da eski ad)
const fxNow = () => {
  const { fx } = settingsNow();
  return isObj(fx) ? fx : null;
};
const curOf = (card) => M.currencyUnit(card && typeof card.currency === 'string' ? card.currency : '', fxNow());
const perUsdNow = (card) => M.perUsdOf(card && typeof card.currency === 'string' ? card.currency : '', fxNow());

// Adim: yeni deger tiklama aninda taslaktan hesaplanir (v37 inceleme D2). false: sinirda (basili tutma durur)
function stepField(x, section, key, type, dir, big, focus) {
  const now = sectionDraft(x, section)[key];
  const next = M.stepValue(type, now, dir, M.stepRange(section, key, draftCard(x)), { big });
  if (next !== undefined) writeField(x, section, key, next);
  x.s.focusHint = focus;
  rerender();
  return next !== undefined;
}

// Home / End: alanin siniri (sinir yoksa bir sey yapmaz)
function boundField(x, section, key, dir, focus) {
  const r = M.stepRange(section, key, draftCard(x));
  const v = r ? (dir > 0 ? r.max : r.min) : null;
  if (!num(v)) return;
  writeField(x, section, key, v);
  x.s.focusHint = focus;
  rerender();
}

// Tek tikla yazim (hazir cip, metin degerden sayi, eski notu cevirme)
function pickValue(x, section, key, value, focus) {
  writeField(x, section, key, value);
  x.s.focusHint = focus;
  rerender();
}

// Kutunun yanindaki kisa karsilik: para ve kiside "= 12 Mn Pula"; oteki birimde yok
function echoText(f, v, cur = '') {
  if (!num(v)) return '';
  if (f.type === 'money') return t('= {v}', '= {v}', { v: M.moneyText(v, cur) });
  if (f.type === 'count') return t('= {v} kişi', '= {v} people', { v: M.moneyText(v) });
  return '';
}

const minusIcon = () => govIcon('minus');
const plusIcon = () => govIcon('plus');

// Hazir deger cipleri (bos alan): tek tik yazar. base: data-field oneki ("gov.preset.econ.debt")
function presetsFor(x, section, key, name, focus) {
  const p = M.presetChips(section, key, draftCard(x), { perUsd: perUsdNow(x.card) });
  return ST.presetRow({ base: `gov.preset.${section}.${key}`, ...p, name, onPick: (v) => pickValue(x, section, key, v, focus) });
}

// Metin deger rozeti (eski kayit: sayi alaninda "8-12%"): sayi secenekleri ve sil
function textValueFor(x, section, key, text, name, pre, focus) {
  const choices = M.textChoices(section, key, text).map((n) => ({ value: n, text: M.presetText(section, key, n) }));
  return ST.textValueRow({
    base: `${pre}text.${section}.${key}`, text, choices, name,
    onPick: (v) => pickValue(x, section, key, v, focus),
    onClear: () => pickValue(x, section, key, undefined, focus),
  });
}

// Eski metin alaninin notu (SPEC-v39 2.6): "eski not: 72 yıl" + [Sayıya çevir] (okunabiliyorsa) + [Notu sil]. Eski metin silinmez;
// cevirme yalniz sayi kardesini yazar.
function legacyParts(x, section, key, text, { withText = true } = {}) {
  if (typeof text !== 'string' || !text) return [];
  const sib = M.legacySibling(section, key);
  const n = sib ? M.legacyValue(section, key, text) : null;
  const id = `${section}.${key}`;
  return [el('div.gov-legacy', {},
    withText ? el('span.gov-legacy-text', {}, t('eski not: {v}', 'old note: {v}', { v: text })) : null,
    n !== null ? button(t('Sayıya çevir: {v}', 'Turn into a number: {v}', { v: M.presetText(sib.section, sib.key, n) }), `gov.legacy.${id}.adopt`,
      () => pickValue(x, sib.section, sib.key, n, `gov.legacy.${id}.clear`), { kind: 'ghost' }) : null,
    button(t('Notu sil', 'Delete the note'), `gov.legacy.${id}.clear`, () => pickValue(x, section, key, undefined, `gov.edit.${sib ? `${sib.section}.${sib.key}` : id}`), { kind: 'ghost' }))];
}

// Toplami 100 olan tek pay (kentsel nufus, yabanci sahiplik; SPEC-v39 3.4): bos alanda hazir cipler, doluysa iki parcali cubuk
function singleSplit(x, section, key, v, name) {
  const id = `${section}.${key}`;
  const meta = unitMeta(section, key);
  const sp = meta && meta.split ? SPLITS[meta.split] : null;
  if (typeof v === 'string') return textValueFor(x, section, key, v, name, 'gov.', `gov.split.${id}`);
  if (!sp || !num(v)) return presetsFor(x, section, key, name, `gov.split.${id}`);
  const parts = [{ label: label(sp.parts[0]), value: Math.round((100 - v) * 10) / 10 }, { label: label(sp.parts[1]), value: v }];
  return ST.splitBar({
    field: `gov.split.${id}.bar`, name, parts, fmtPct: (n) => M.percentText(n),
    handles: [{ field: `gov.split.${id}`, name: t('{a} / {b} sınırı', '{a} / {b} boundary', { a: parts[0].label, b: parts[1].label }) }],
    onMove: (h, d) => {
      const cur = sectionDraft(x, section)[key];
      if (!num(cur)) return;
      const next = moveSplit([100 - cur, cur], 0, d)[1];
      if (next !== cur) writeField(x, section, key, next);
      x.s.focusHint = `gov.split.${id}`;
      rerender();
    },
  });
}

// Yas dagilimi (iki tutamac, SPEC-v39 3.4): hazirlar (genç, dengeli, yaşlı) her zaman; iki pay doluysa eksik pay hesaplanir. Toplam 100
// degilse "toplam %103" ve "100'e tamamla" (oransal). Uc alan ayni bolumde: tek gov:update.
function ageSplit(x) {
  const sp = SPLITS.age;
  const name = t('Nüfus yapısı', 'Population structure');
  const { values, derived } = ageShares(draftCard(x));
  const writeAll = (vals, focus) => {
    sp.keys.forEach((k, i) => writeField(x, 'people', k, num(vals[i]) ? vals[i] : undefined));
    x.s.focusHint = focus;
    rerender();
  };
  const presets = el('div.gov-presets', { role: 'group', 'aria-label': t('{f}: hazır değerler', '{f}: ready values', { f: name }) },
    el('span.gov-presets-lab', {}, t('hazır:', 'ready:')),
    ...sp.presets.map((p, i) => markWrite(el('button.gov-chip.gov-preset', {
      type: 'button', dataset: { field: `gov.preset.people.age.${i}` },
      title: `${label(p)}: ${p.values.map((v) => M.percentText(v)).join(' / ')}`,
      onclick: () => writeAll([...p.values], `gov.preset.people.age.${i}`),
    }, label(p)))));
  const out = [];
  if (values.every(num)) {
    const parts = values.map((v, i) => ({ label: label(sp.parts[i]), value: v }));
    out.push(ST.splitBar({
      field: 'gov.split.people.age.bar', name, parts, total: splitTotal(values), fmtPct: (n) => M.percentText(n), fixField: 'gov.split.people.age.fix',
      handles: [0, 1].map((h) => ({ field: `gov.split.people.age.${h}`, name: t('{a} / {b} sınırı', '{a} / {b} boundary', { a: parts[h].label, b: parts[h + 1].label }) })),
      onMove: (h, d) => writeAll(moveSplit(ageShares(draftCard(x)).values.map((v) => (num(v) ? v : 0)), h, d), `gov.split.people.age.${h}`),
      onFix: () => writeAll(completeTo100(ageShares(draftCard(x)).values), 'gov.split.people.age.0'),
    }));
    if (derived >= 0) out.push(note(t('{p} payı öteki ikisinden hesaplandı.', 'The {p} share is calculated from the other two.', { p: label(sp.parts[derived]) }), 'gov-note gov-derived-note'));
  } else {
    out.push(note(t('Hazır bir yapı seçin ya da iki payı girin; üçüncüsü hesaplanır.', 'Pick a ready structure or enter two shares; the third is calculated.')));
  }
  out.push(presets);
  return el('div.gov-age', { dataset: { part: 'age' } }, ...out);
}

// "Tüm veriler" karti (SPEC-v39 3.3, 7.3): Durum ekranindaki gibi okunur deger + birim + [-][+] + kalem; yazi kutusu yalniz kaleme (ya
// da degerin kendisine) basinca acilir. Bos alanda hazir cipler ve kalem, metin degerde rozet ve sayi secenekleri, hesaplanan alanda
// rozet ("Elle yaz" kalemi acar). Eski metin alani sayi kardesinin kartinda not olarak durur. Bag ya da tesis payi olan alanda
// gorulen deger etkin degerdir (Durum ile ayni sayi); taban altinda yazar, "?" dokumu acar.
function inputRow(x, section, f, v) {
  const id = `${section}.${f.key}`;
  const meta = unitMeta(section, f.key);
  // SPEC-v39 2.4.2: borc kalemi varken elle girilen borc toplam degildir (borc panosuyla ayni ad)
  const name = id === 'econ.debt' && x.card && Array.isArray(x.card.loans) && x.card.loans.length ? t('Kaleme bölünmemiş borç', 'Debt not split into items') : label(f);
  if (f.type === 'text') return legacyRow(x, section, f, v);
  const src = srcNote(x, id, v);
  if (meta && meta.input === 'split') {
    if (meta.split === 'age') return null;
    // cubuk tabani oynatir; bag payi varsa gorulen (etkin) pay yaninda yazar
    const eff = effectiveOf(x, section, f.key, v);
    const now = num(eff) && num(v) && Math.abs(eff - v) >= 0.05 ? el('span.gov-base-note', {}, t('bağ paylarıyla şu an {v}', 'now {v} with link effects', { v: M.percentText(eff) })) : null;
    return el('div.gov-field.gov-field-split', { dataset: { row: id } }, fieldHead(x, id, name),
      el('div.gov-control', {}, el('div.gov-unitrow', { dataset: { wkey: qk(x.owner, section) } }, singleSplit(x, section, f.key, v, name), now, ...legacyBelow(x, meta), src)));
  }
  const derived = v === undefined ? M.derivedValue(section, f.key, draftCard(x)) : null;
  const extras = [];
  let ctl;
  if (derived !== null && x.s.editing !== `data:${id}`) {
    const manual = button(t('Elle yaz', 'Type by hand'), `gov.manual.${id}`, () => { x.s.editing = `data:${id}`; x.s.focusHint = `gov.${id}`; rerender(); }, { kind: 'ghost', write: false });
    ctl = el('div.gov-steps', {}, ST.derivedBadge(derivedText(x, section, f.key, derived)), manual);
  } else {
    const shown = effectiveOf(x, section, f.key, v);
    ctl = stepControls(x, section, f.key, f.type, v, name, 'data', shown);
    const baseText = num(shown) && num(v) ? M.valueText(f, v, curOf(x.card)) : '';
    if (baseText && baseText !== M.valueText(f, shown, curOf(x.card))) extras.push(el('span.gov-base-note', {}, t('taban {v}', 'baseline {v}', { v: baseText })));
    const pm = M.unitNote(section, f.key, shown);
    if (pm) extras.push(el('span.gov-unit-note', {}, pm));
  }
  extras.push(...legacyBelow(x, meta), derived === null ? src : null);
  return el('div.gov-field', { dataset: { row: id } }, fieldHead(x, id, name),
    el('div.gov-control', {}, el('div.gov-unitrow', { dataset: { wkey: qk(x.owner, section) } }, ctl, ...extras)));
}

// SPEC-v43 4.2: alanin altinda kaynagi ya da "Resmi değeri yok"
const srcNote = (x, key, v) => (LZ ? LZ.RE.sourceNote(x.card, key, v === undefined || v === '') : null);

// Hesaplanan degerin yazisi: "%80", "1,8 Mn kişi", "₺80 Mr /yıl"
const derivedText = (x, section, key, v) => [M.valueText(govField(section, key), v, curOf(x.card)), M.valueSuffix(section, key)].filter(Boolean).join(' ');

// Alan kartinin basi: ad ve (bagli alanda) "?"
function fieldHead(x, id, name, labId = '') {
  return el('div.gov-field-head', {}, el('span.gov-label', labId ? { id: labId } : {}, name), whyBtn(x, { why: whyOf(x, x.ev), ev: x.ev, currency: x.unit }, id, name));
}

// Alanin gorulen (etkin) degeri: taban + tesis + bag paylari (moduller yuklenmediyse yalniz tesis etkisi); metin ve bos alan aynen
function effectiveOf(x, section, key, v) {
  if (!num(v)) return v;
  const c = x.ev && isObj(x.ev.card) ? x.ev.card : null;
  const e = c ? (isObj(c[section]) ? c[section][key] : undefined) : deskEffectiveSection(x, section)[key];
  return num(e) ? e : v;
}

// Sayi kardesinin satirinin altindaki eski not (kardes kendi satirinda cizilir; eski alan ayrica satir olmaz)
function legacyBelow(x, meta) {
  if (!meta || !meta.legacy) return [];
  const [s, k] = meta.legacy.split('.');
  return legacyParts(x, s, k, sectionDraft(x, s)[k]);
}

// Eski metin alani tek basina (sayi kardesi katalogda yoksa): salt okunur not; dolu degilse satir yok (yeni kart dogurmaz)
function legacyRow(x, section, f, v) {
  if (typeof v !== 'string' || !v) return null;
  return el('div.gov-field', {}, el('span.gov-label', {}, label(f)), el('div.gov-control', {}, ...legacyParts(x, section, f.key, v)));
}

// Derece (SPEC-v36 6.4): alti bolmeli tek cubuk. Bolmeler yine button[aria-pressed] ve data-field="gov.<bolum>.<alan>.<derece>";
// yazilari gorsel olarak gizli (aria-label ve ipucunda), secili derecenin adi sagda. Etki varsa "şu an Yüksek (+1)". Secili bolmeye
// yeniden basmak degeri siler; ok tuslari dereceyi bir basamak oynatir.
function levelRow(x, section, f, v) {
  const field = `gov.${section}.${f.key}`;
  const labId = uid('gov-lvl');
  const at = levelIndex(v);
  const pickLevel = (key, focusKey) => {
    writeField(x, section, f.key, key);
    x.s.focusHint = `${field}.${focusKey}`;
    rerender();
  };
  // tek Tab duragi (2A inceleme): secili bolme (yoksa ilk bolme) Tab'la gelinir, oteki bolmeler -1; ok tuslari dereceyi oynatir
  const stop = at >= 0 ? at : 0;
  const group = el('div.gov-lvl-group', { role: 'group', 'aria-labelledby': labId, dataset: { field } },
    ...LEVELS.map((l, i) => {
      const on = v === l.key;
      return markWrite(el(`button.gov-lvl${at >= 0 && i <= at ? '.fill' : ''}`, {
        type: 'button', 'aria-pressed': on ? 'true' : 'false', dataset: { field: `${field}.${l.key}` }, 'aria-label': label(l), tabindex: i === stop ? '0' : '-1',
        title: on ? t('{l}: seçili; yeniden basınca silinir', '{l}: selected; press again to clear', { l: label(l) }) : label(l),
        onclick: () => pickLevel(on ? undefined : l.key, l.key),
      }, el('span.sr-only', {}, label(l))));
    }));
  group.addEventListener('keydown', (e) => {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = Math.min(LEVELS.length - 1, Math.max(0, (at < 0 ? (step > 0 ? -1 : LEVELS.length) : at) + step));
    if (next !== at) pickLevel(LEVELS[next].key, LEVELS[next].key);
  });
  const row = x.desk && x.view && x.view.explain ? x.view.explain[`${section}.${f.key}`] : null;
  const ev = x.ev && isObj(x.ev.why) ? x.ev.why[`${section}.${f.key}`] : null;
  // bag kurali dereceyi oynattiysa gorulen derece tabandan farklidir
  const now = M.levelNowNote(row, ev && isLevel(ev.value) ? ev.value : undefined) || (ev && isLevel(ev.value) && isLevel(v) && ev.value !== v ? t('şu an {l}', 'now {l}', { l: M.levelLabel(ev.value) }) : '');
  return el('div.gov-field.gov-field-level', { dataset: { row: `${section}.${f.key}` } }, fieldHead(x, `${section}.${f.key}`, label(f), labId),
    el('div.gov-control', {}, group, el('span.gov-lvl-name', {}, M.levelLabel(v) || t('girilmedi', 'not set')), now ? el('span.gov-lvl-now', {}, now) : null, srcNote(x, `${section}.${f.key}`, v)));
}

// Baska ulkenin yuvarlanmis gelen alanlari "~" ile yazar (SPEC-v46 O5)
const ROUGH_KEYS = new Set(['econ.budget', 'econ.debt']);
const isNear = (x, section, key, v) => num(v) && ROUGH_KEYS.has(`${section}.${key}`) && M.isRough(x.card, x.desk);

function readField(x, section, f, v) {
  if (f.type === 'level') {
    const row = x.view && x.view.explain ? x.view.explain[`${section}.${f.key}`] : null;
    const detail = row ? M.levelDetail(v, row) : '';
    return readLine(label(f), el('span.gov-ro-level', {}, levelBadge(f, v), detail && detail !== M.levelLabel(v) ? el('span.gov-lvl-now', {}, detail) : null, srcNote(x, `${section}.${f.key}`, v)));
  }
  // SPEC-v39 3.2: birim her zaman gorunur ("%12,5 /yıl", "5 Mn kişi", "8 saat/gün")
  const suffix = num(v) ? M.valueSuffix(section, f.key) : '';
  const shown = f.type === 'money' && num(v) ? M.moneyText(v, curOf(x.card)) : f.type === 'count' && num(v) ? M.moneyText(v) : M.fieldText(f, v);
  const pm = M.unitNote(section, f.key, v);
  const rough = isNear(x, section, f.key, v);
  const text = [rough ? M.near(shown) : shown, suffix, pm ? `· ${pm}` : ''].filter(Boolean).join(' ');
  const why = whyBtn(x, { why: whyOf(x, x.ev), ev: x.ev, currency: x.unit }, `${section}.${f.key}`, label(f));
  const src = srcNote(x, `${section}.${f.key}`, v);
  return readLine(label(f), why || src || rough ? el('span.gov-value', { title: rough ? M.ROUGH_NOTE : undefined }, text, why, src) : text);
}

// Masada bolumun etkin hali: taslak taban (yazilip gitmemis alanlar dahil) ve bagli ikonlarin etkileri
function deskEffectiveSection(x, section) {
  const base = { ...(x.card || {}), [section]: sectionDraft(x, section) };
  const c = M.shownCard(base, { state: x.st, owner: x.owner, desk: true });
  return isObj(c && c[section]) ? c[section] : {};
}

// Salt okunur bolumun gosterilen hali: etkin kart (kayit noktasi onizlemesinde etkiler uygulanmis; delegede sunucunun etkin karti)
function shownSection(x, section) {
  const c = x.view && isObj(x.view.card) ? x.view.card : x.card;
  return isObj(c && c[section]) ? c[section] : {};
}

// Alan satiri; keys verilirse yalniz o alanlar ve o sirayla (grup: "Genel istikrar" basta), yoksa butun bolum
function fieldRows(x, section, keys = null) {
  const src = x.desk ? sectionDraft(x, section) : shownSection(x, section);
  const rows = [];
  const list = keys ? keys.map((k) => GOV_FIELDS[section].find((f) => f.key === k)).filter(Boolean) : GOV_FIELDS[section];
  let ageDone = false;
  for (const f of list) {
    const v = src[f.key];
    if (!x.desk) { if (v !== undefined) rows.push(readField(x, section, f, v)); continue; }
    // SPEC-v39 2.6: eski metin alani sayi kardesinin satirinda not olarak durur (ayri kutu yok)
    if (f.type === 'text' && M.legacySibling(section, f.key)) continue;
    // SPEC-v39 3.4: yas paylari tek bolme cubugu
    if (section === 'people' && SPLITS.age.keys.includes(f.key)) {
      if (!ageDone) rows.push(el('div.gov-field.gov-field-split', {}, fieldHead(x, 'people.age15to64', t('Nüfus yapısı', 'Population structure')), el('div.gov-control', {}, ageSplit(x), srcNote(x, 'people.age15to64', src['age15to64']))));
      ageDone = true;
      continue;
    }
    rows.push(f.type === 'level' ? levelRow(x, section, f, v) : inputRow(x, section, f, v));
  }
  return rows.filter(Boolean);
}

function sectionHead(text) {
  return el('h4.gov-sec-title', {}, text);
}

// Komitenin kendi satirlari (extra.<bolum>): her alan bolumunun sonunda
function extraBlock(x, section) {
  const key = `extra.${section}`;
  const rows = listRows(x, key);
  if (!x.desk && !rows.length) return null;
  return el('div.gov-extra', {}, sectionHead(t('Komitenin kendi satırları', "The committee's own rows")), listEditor(x, key, M.EXTRA_SPEC, rows));
}

// Katlanir alt bolum (Siyaset listeleri, Toplum gruplari, kasa hareketleri). Acik/kapali karari pencere boyunca korunur; eski
// sekme anahtariyla gelinince (s.part) acik gelir.
// cards: govde alan kartlarinin izgarasi (Durum karolari gibi; telefonda tek sutun). icon: grubun simgesi; hint: kapaliyken kisa ozet.
function partBlock(x, key, title, body, { open = false, field = '', cards = false, icon = '', hint = '' } = {}) {
  const det = el('details.gov-part', { dataset: { part: key, ...(field ? { field } : {}) } });
  const saved = x.s.openParts.get(key);
  det.open = saved === undefined ? open : saved;
  det.addEventListener('toggle', () => { x.s.openParts.set(key, det.open); });
  det.append(el('summary.gov-part-sum', {}, icon ? govIcon(icon, 'gov-part-ico') : null, el('span.gov-part-title', {}, title), hint ? el('span.gov-part-hint', {}, hint) : null),
    el(`div.gov-part-body${cards ? '.gov-cards' : ''}`, {}, ...[body].flat().filter(Boolean)));
  return det;
}

// Para birimi satiri (sekmenin basinda): Kriz Masasinda seciciyi acan dugme ve katli kur notu; oteki izleyicide okunur satir
function currencyRows(x) {
  const c = x.card || {};
  if (!x.desk) {
    return [c.currency ? readLine(t('Para birimi', 'Currency'), currencyName(c.currency)) : null, c.currencyNote ? readLine(t('Kur notu', 'Exchange note'), c.currencyNote) : null];
  }
  // SPEC-v39 7.5, 3.5: para birimi listeden secilir; kur notu serbest metindir ve katli durur ("1 A = x B" ise "kura uygula")
  const text = t('Kur notu', 'Exchange note');
  const now = topText(x, 'currencyNote');
  const det = el('details.gov-fold', {}, el('summary', { dataset: { field: 'gov.currencyNote.open' } }, now ? `${text}: ${now}` : t('+ Kur notu', '+ Exchange note')));
  det.open = !!x.s.openParts.get('currencyNote');
  det.addEventListener('toggle', () => { x.s.openParts.set('currencyNote', det.open); });
  det.append(currencyBox(x, 'currencyNote', 80, text));
  return [currencyLine(x), el('div.gov-cur-noterow', {}, det, noteApply(x))];
}

// Grubun kapali karosunda yazan kisa ozet: ilk iki dolu deger ("GSYİH ₺1,2 Tn · Enflasyon %20")
function groupHint(x, g, src) {
  return g.keys.filter((k) => src[k] !== undefined && src[k] !== '').slice(0, 2).map((k) => {
    const f = govField(g.section, k);
    if (k === 'debt' && x.ev && num(x.ev.calc.totalDebt)) return `${label(M.NODE_NAMES['calc.totalDebt'])} ${M.moneyText(x.ev.calc.totalDebt, x.unit)}`; // Durum ekranindaki toplam (kalemler dahil)
    return `${label(f)} ${M.valueText(f, x.desk ? effectiveOf(x, g.section, k, src[k]) : src[k], x.unit)}`;
  }).join(' · ');
}

// Ekonomi alanlari konu karolarinda (Durum'un gruplari): kasa, buyume, ticaret, borc, nufus ve is gucu. Hesaplanan oranlar kendi
// grubunda; kasa grubunda aylik net, tarihle isleme ve taban gelir gider de durur (treasury). Ilk grup acik gelir.
function econGroups(x, treasury = [], foot = null) {
  const src = x.desk ? sectionDraft(x, 'econ') : shownSection(x, 'econ');
  // SPEC-v36 2.3: hesaplanan oranlar etkin kartla (Durum ile ayni deger)
  const comp = computed({ econ: x.ev && x.desk && isObj(x.ev.card) && isObj(x.ev.card.econ) ? x.ev.card.econ : x.desk ? deskEffectiveSection(x, 'econ') : shownSection(x, 'econ') });
  const calc = {
    trade: comp.tradeBalance !== undefined ? readLine(t('Dış ticaret dengesi (hesaplanır)', 'Trade balance (calculated)'), M.signedMoney(comp.tradeBalance, x.unit || '') || M.signedText(0, x.unit || ''), 'calc') : null,
    labour: comp.unemploymentRate !== undefined ? readLine(t('İşsizlik oranı (hesaplanır)', 'Unemployment rate (calculated)'), M.percentText(comp.unemploymentRate), 'calc') : null,
  };
  const out = [];
  for (const g of M.ECON_GROUPS) {
    const rows = fieldRows(x, 'econ', g.keys);
    const body = [...(g.key === 'budget' ? [...rows.slice(0, 1), ...treasury, ...rows.slice(1), foot] : rows), calc[g.key]].filter(Boolean);
    if (!body.length) continue;
    const fill = M.groupFill(g, src);
    out.push(partBlock(x, `group.${g.key}`, x.desk ? t('{g} {a}/{b}', '{g} {a}/{b}', { g: g.label, a: fill.filled, b: fill.total }) : g.label, body,
      { open: !x.desk || g.key === 'budget', cards: true, icon: GROUP_ICON[g.key], hint: groupHint(x, g, src) }));
  }
  return out;
}

// ---------------------------------------------------------------- para birimi (SPEC-v39 2.1, 2.6, 7.3, 7.5)

// Paranin okunan adi: "Türk lirası (TRY)", kurgusal paranin adi ya da eski serbest ad oldugu gibi
function currencyName(code) {
  if (!LZ || typeof code !== 'string' || !code) return code || '';
  const r = LZ.P.recordOf(code, fxNow());
  return r ? `${r.name} (${code})` : code;
}

// Haritadaki ulke adlari (secicide ulke adiyla arama): iso3 -> [ad]
function countryNames(iso3) {
  try { const names = govNames(); if (names) return [names.nameOf(iso3)].filter(Boolean); } catch { /* ad okunamadi */ }
  return [];
}

// Komitede kullanilan kodlar (kart parasi ya da borc kalemi): secicinin "Komitede kullanılanlar" grubu
function usedCodes() {
  const out = new Set();
  const govs = store.raw && isObj(store.raw.govs) ? store.raw.govs : {};
  for (const g of Object.values(govs)) {
    if (!isObj(g)) continue;
    if (typeof g.currency === 'string' && /^[A-Z]{3}$/.test(g.currency)) out.add(g.currency);
    for (const l of Array.isArray(g.loans) ? g.loans : []) if (l && typeof l.cur === 'string') out.add(l.cur);
  }
  return [...out];
}

// Kartin parasini yazar (tek gov:update; sunucu kuru yoksa baslangic kurunu ayni islemde tohumlar, karar K-A). custom: yeni kurgusal
// paranin tanimi; ayni islemde olusturulur ve secilir (tek geri al adimi)
async function writeCurrency(owner, value, custom = null) {
  await queue.settleAll();
  await op('gov:update', { id: owner, patch: { currency: value || null }, ...(custom ? { customCurrency: custom } : {}) });
}

// Henuz sunucuya gitmemis kurgusal paranin da oldugu kur tablosu (kurulum ekrani gosterimi)
function withCustom(fx, def) {
  if (!LZ || !isObj(def)) return fx;
  const { perUsd, ...rec } = def;
  const next = LZ.F.normalizeFx({ ...(fx || {}), custom: [...(isObj(fx) && Array.isArray(fx.custom) ? fx.custom : []), rec] });
  return (num(perUsd) && LZ.F.calibrateRate(next, rec.code, perUsd, '')) || next;
}

// Para secicisini acar; secim karta yazilir (kod, serbest ad ya da once olusturulan kurgusal para)
async function openPicker(x) {
  const lz = await loadLazy();
  if (!lz) return null;
  const owner = x.owner;
  return lz.P.openCurrencyPicker({
    current: topText(x, 'currency'), ownerIso3: isStateKey(owner) ? '' : owner, fx: fxNow(), countryName: countryNames, used: usedCodes(),
    title: t('Para birimi: {name}', 'Currency: {name}', { name: ownerName(owner) }),
    onPick: async (r) => {
      if (r.custom) await writeCurrency(owner, r.custom.code, r.custom);
      else await writeCurrency(owner, r.code || r.free || '');
    },
  });
}

// "Para birimi" satiri: dugme (ad, kod, simge, kur) ve durum cipleri: eski ad icin "listeden seç", kur yoksa "kur belirle"
function currencyLine(x) {
  const raw = topText(x, 'currency');
  const fx = fxNow();
  const info = LZ ? LZ.F.currencyInfo({ currency: raw }, fx) : null;
  let text;
  if (!raw) text = t('Para birimi seçin', 'Choose a currency');
  else if (!info) text = raw;
  else if (info.kind === 'legacy') text = t('{n} (listede olmayan ad)', '{n} (a name not in the list)', { n: raw });
  else {
    const r = LZ.P.recordOf(info.code, fx);
    const sym = r && r.symbol ? ` ${r.symbol}` : '';
    text = `${r ? r.name : info.code} (${info.code})${sym}${info.code !== 'USD' && info.perUsd ? ` · ${M.pairText(info.perUsd, x.unit || info.code)}` : ''}`;
  }
  const btn = markWrite(el('button.btn.sm.gov-cur-btn', { type: 'button', dataset: { field: 'gov.currency' }, 'aria-haspopup': 'dialog', onclick: () => openPicker(x) }, text));
  const extra = [];
  if (info && info.kind === 'legacy') {
    const hit = LZ.C.matchCurrencyName(raw);
    if (hit) {
      extra.push(markWrite(el('button.gov-chip.gov-cur-adopt', { type: 'button', dataset: { field: 'gov.currency.adopt' }, onclick: () => writeCurrency(x.owner, hit).catch((e) => toast(errorMessage(e), 'error', 6000)) },
        t('listeden seç: {c}?', 'pick from the list: {c}?', { c: hit }))));
    }
    extra.push(el('span.gov-presets-note', {}, t('kur ve dövizli borç kapalı', 'exchange rates and foreign debt are off')));
  } else if (info && (info.kind === 'iso' || info.kind === 'custom') && info.code !== 'USD' && info.perUsd === null) {
    extra.push(el('span.gov-cur-rate.none', {}, t('kur yok', 'no rate')),
      markLocal(el('button.gov-chip', { type: 'button', dataset: { field: 'gov.fx.set' }, onclick: () => openFx(info.code) }, t('kur belirle', 'set the rate'))));
  }
  return fieldLine(t('Para birimi', 'Currency'), el('div.gov-unitrow', {}, btn, ...extra));
}

// Kur notu "1 ZAR = 0.054 USD" kalibindaysa "kura uygula" (fx:update pair; kalibrasyon, sok degil: karar K-B)
function noteApply(x) {
  if (!LZ) return null;
  const pr = M.parseFxNote(topText(x, 'currencyNote'));
  if (!pr) return null;
  const fx = fxNow();
  const known = (c) => c === 'USD' || !!LZ.C.currencyByCode(c) || !!LZ.F.customOf(fx, c);
  if (!known(pr.a) || !known(pr.b) || (pr.a !== 'USD' && pr.b !== 'USD' && LZ.F.perUsd(fx, pr.b) === null)) return null;
  return markWrite(el('button.gov-chip', {
    type: 'button', dataset: { field: 'gov.currencyNote.apply' },
    title: t('Kur tablosuna yazar: 1 {a} = {x} {b} (ekonomiyi sarsmaz)', 'Writes it to the rate table: 1 {a} = {x} {b} (does not shake the economy)', { a: pr.a, b: pr.b, x: M.rateNumText(pr.x) }),
    onclick: async () => {
      try {
        await op('fx:update', { pair: pr, forGov: x.owner });
        toast(t('Kur uygulandı: 1 {a} = {x} {b}. Ctrl+Z geri alır.', 'Rate applied: 1 {a} = {x} {b}. Ctrl+Z undoes it.', { a: pr.a, b: pr.b, x: M.rateNumText(pr.x) }), 'ok');
      } catch (e) { toast(errorMessage(e), 'error', 6000); }
    },
  }, t('kura uygula', 'apply to the rate')));
}

// Ust metin alani (para birimi, kur notu, not)
function topText(x, part) {
  const p = queue.pendingValue(qk(x.owner, part));
  if (p !== undefined) return p;
  return x.card && typeof x.card[part] === 'string' ? x.card[part] : '';
}

function currencyBox(x, part, max, aria) {
  return textBox(`gov.${part}`, topText(x, part), { max, wkey: qk(x.owner, part), aria }, (text) => schedule(x.owner, part, text, aria, { asText: true }));
}

// Toplum (SPEC-v36 6.4): refah, saglik ve nufus alanlari katlanir gruplarda ("Altyapı 5/7"). Kriz Masasinda "Yalnız dolu alanlar"
// (dolu kartta varsayilan acik; pencere acikken karar korunur) ve grup sonunda "+ Alan ekle". Genel istikrar her zaman gorunur.
function welfareTab(x) {
  const s = x.s;
  const filledAny = (sec) => { const o = x.desk ? sectionDraft(x, sec) : shownSection(x, sec); return isObj(o) && Object.keys(o).length > 0; };
  if (x.desk && s.onlyFilled === null) s.onlyFilled = ['welfare', 'health', 'people'].some(filledAny);
  const out = [];
  if (x.desk) {
    const cb = el('input', { type: 'checkbox', dataset: { field: 'gov.onlyFilled' } });
    cb.checked = !!s.onlyFilled;
    cb.addEventListener('change', () => { s.onlyFilled = cb.checked; s.focusHint = 'gov.onlyFilled'; rerender(); });
    out.push(el('div.gov-toolbar', {}, el('label.gov-check', {}, markLocal(cb), el('span', {}, t('Yalnız dolu alanlar', 'Only filled fields')))));
  }
  const extraAfter = { crime: 'welfare', health: 'health', people: 'people' };
  for (const g of M.FIELD_GROUPS) {
    const src = x.desk ? sectionDraft(x, g.section) : shownSection(x, g.section);
    const fill = M.groupFill(g, src);
    let keys = g.keys;
    let hidden = [];
    if (x.desk && s.onlyFilled) {
      const filled = (k) => src[k] !== undefined && src[k] !== '';
      // sayi kardesi, eski metin notu doluyken de gorunur (not onun satirinda); eski metin alani "+ Alan ekle"de cikmaz
      const legacyOf = (k) => { const m = unitMeta(g.section, k); return m && m.legacy ? m.legacy.split('.')[1] : ''; };
      const shows = (k) => k === 'stability' || filled(k) || (legacyOf(k) && filled(legacyOf(k))) || s.shown.has(`${g.section}.${k}`);
      hidden = keys.filter((k) => !shows(k) && !M.isLegacyText(g.section, k));
      keys = keys.filter(shows);
    }
    const rows = fieldRows(x, g.section, keys);
    const extra = extraAfter[g.key] ? extraBlock(x, extraAfter[g.key]) : null;
    if (!x.desk && !rows.length && !extra) continue;
    const body = [...rows];
    if (hidden.length) {
      const sel = el('select.input.gov-select.gov-add-field', { dataset: { field: `gov.addField.${g.key}` }, 'aria-label': t('{g}: alan ekle', '{g}: add a field', { g: g.label }) },
        el('option', { value: '' }, t('+ Alan ekle', '+ Add a field')),
        ...hidden.map((k) => el('option', { value: k }, label(GOV_FIELDS[g.section].find((f) => f.key === k)))));
      sel.addEventListener('change', () => {
        if (!sel.value) return;
        s.shown.add(`${g.section}.${sel.value}`);
        const f = GOV_FIELDS[g.section].find((z) => z.key === sel.value);
        s.focusHint = f && f.type === 'level' ? `gov.${g.section}.${sel.value}.moderate` : `gov.${g.section}.${sel.value}`;
        rerender();
      });
      body.push(el('div.gov-add', {}, markLocal(sel)));
    }
    if (extra) body.push(extra);
    const title = x.desk ? t('{g} {a}/{b}', '{g} {a}/{b}', { g: g.label, a: fill.filled, b: fill.total }) : g.label;
    out.push(partBlock(x, g.key === 'health' ? 'health' : `group.${g.key}`, title, body, { open: g.key === 'state' || !x.desk, cards: true, icon: GROUP_ICON[g.key], hint: groupHint(x, g, src) }));
  }
  return out;
}

// ---------------------------------------------------------------- listeler

function serverRows(card, key) {
  if (!card) return [];
  if (key.startsWith('extra.')) {
    const e = isObj(card.extra) ? card.extra : {};
    return Array.isArray(e[key.slice(6)]) ? e[key.slice(6)] : [];
  }
  return Array.isArray(card[key]) ? card[key] : [];
}

const queuePart = (key) => (key.startsWith('extra.') ? 'extra' : key);

// Listenin calisma kopyasi: yazim bekliyorsa ya da sunucuyla ayniysa yerel kopya (bos satirlar dahil); sunucu degistiyse
// sunucunun satirlari ve yerel bos satirlar
function listRows(x, key) {
  if (!x.desk) return serverRows(x.card, key);
  const s = x.s;
  const server = serverRows(x.card, key);
  const w = s.work[key];
  const clean = (rows) => JSON.stringify(key.startsWith('extra.') ? rows.filter((r) => !M.isBlankRow(x.owner, key, r)) : M.cleanList(x.owner, key, rows));
  const e = liveEdits(x.owner, queuePart(key));
  if (w && ((e && e.lists.has(key)) || clean(w) === JSON.stringify(server))) return w;
  const blanks = w ? w.filter((r) => M.isBlankRow(x.owner, key, r)) : [];
  s.work[key] = [...server.map((r) => ({ ...r })), ...blanks];
  return s.work[key];
}

// Listenin sunucunun yazacagi hali (bos satirlar duser)
function cleanRows(owner, key, rows) {
  if (!key.startsWith('extra.')) return M.cleanList(owner, key, rows);
  const sub = key.slice(6);
  const ex = M.cleanExtra(owner, { [sub]: rows.filter((r) => !M.isBlankRow(owner, key, r)) });
  return ex && Array.isArray(ex[sub]) ? ex[sub] : [];
}

function writeList(x, key, rows) {
  x.s.work[key] = rows;
  const lab = key.startsWith('extra.') ? t('Komitenin kendi satırları', "The committee's own rows") : label(GOV_SECTIONS.find((g) => g.key === key));
  const part = queuePart(key);
  const e = editsOf(x.owner, part);
  // taban: bu listenin ilk yazimi basladiginda sunucudaki liste (uc yollu birlestirmenin ortak atasi)
  if (!e.lists.has(key)) e.lists.set(key, { base: serverRows(store.rawGov(x.owner), key), rows: [], sent: null });
  e.lists.get(key).rows = cleanRows(x.owner, key, rows);
  if (key.startsWith('extra.')) {
    const c = store.rawGov(x.owner);
    const out = { ...(c && isObj(c.extra) ? c.extra : {}) };
    for (const [k, ent] of e.lists) out[k.slice(6)] = ent.rows;
    schedule(x.owner, 'extra', JSON.stringify(M.cleanExtra(x.owner, out)), lab, { send: extraSender(x.owner, lab) });
    return;
  }
  const clean = e.lists.get(key).rows;
  schedule(x.owner, key, JSON.stringify(clean.length ? clean : null), lab, { send: listSender(x.owner, key, lab) });
}

// Kod ya da adla secilen sahip: haritadaki ulke ya da devletin adi (iki dilin herhangi birinde) tam yazilirsa baglanir, yoksa
// serbest ad. Karsilastirma buyuk/kucuk harf ve aksan duyarsizdir ("Cote d'Ivoire" = "Côte d'Ivoire"); dilden bagimsiz kucuk
// harf ve noktasiz i katlanir (Turkce arayuzde "SOUTH AFRICA" da "south africa" olur, "afrıca" degil).
export const ownerKey = (s) => String(s || '').trim().toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'i').replace(/\s+/g, ' ');
export function matchOwner(text, choices = ownerChoices()) {
  const q = ownerKey(text);
  if (!q) return null;
  return choices.find((c) => ownerKey(c.name) === q || ownerKey(c.code) === q) || choices.find((c) => (c.alt || []).some((a) => ownerKey(a) === q)) || null;
}

function cellNode(x, key, i, col, row) {
  const field = `gov.${key}.${i}.${col.key}`;
  const v = row[col.key];
  const rows = () => x.s.work[key] || [];
  if (key === 'events' && col.key === 'text') { // uygulamanin yazdigi olay okuyanin dilinde; masa degistirirse metin onundur, tek kutu
    const box = textBox(field, t(...eventPair(row)), { max: col.max, multiline: true, wkey: qk(x.owner, queuePart(key)), aria: col.label },
      (text) => writeList(x, key, M.setCell(M.setCell(rows(), i, 'text', text), i, 'textEn', undefined)));
    return el(`label.gov-cell.gov-cell-${col.kind}`, {}, el('span.gov-cell-lab', {}, col.label), box);
  }
  const set = (value) => writeList(x, key, M.setCell(rows(), i, col.key, value));
  const wkey = qk(x.owner, queuePart(key));
  const wrap = (control, extra = null) => el(`label.gov-cell.gov-cell-${col.kind}`, {}, el('span.gov-cell-lab', {}, col.label), control, extra);
  switch (col.kind) {
    case 'owner': {
      const chip = el('span.gov-owner-chip', { hidden: !row.code }, row.code ? t('Haritada: {name}', 'On the map: {name}', { name: ownerName(row.code) }) : '');
      const box = textBox(field, v || (row.code ? ownerName(row.code) : ''), { max: col.max, wkey, aria: col.label }, (text) => {
        const hit = matchOwner(text);
        // devlet baglaninca ad satirda saklanmaz: gizli devletin adi kimligiyle birlikte gizlensin (ad haritadan okunur)
        let next = M.setCell(rows(), i, 'name', hit && isStateKey(hit.code) ? '' : text);
        next = M.setCell(next, i, 'code', hit ? hit.code : undefined);
        // puan iki yonludur: yeni baglanan ulkenin kartinda bu ulkenin puani varsa satir onunla baslar (5 onu ezmesin)
        const back = hit && hit.code !== (rows()[i] || {}).code ? ((store.rawGov(hit.code) || {}).relations || []).find((r) => r.code === x.owner) : null;
        if (back && num(back.score)) { next = M.setCell(next, i, 'score', back.score); x.s.deferred = true; }
        chip.hidden = !hit;
        chip.textContent = hit ? t('Haritada: {name}', 'On the map: {name}', { name: hit.name }) : '';
        writeList(x, key, next);
      });
      box.setAttribute('list', 'gov-owner-list');
      box.addEventListener('blur', () => { x.s.relEdit = -1; x.s.deferred = true; }); // baglanan satir karoya doner
      return wrap(box, chip);
    }
    case 'score': {
      const n = Number.isFinite(Number(v)) ? Number(v) : 5;
      const out = el('span.gov-score-val', { 'aria-hidden': 'true' }, `${n}/10`);
      const range = el('input.gov-range', { type: 'range', min: '0', max: '10', step: '1', dataset: { field }, 'aria-label': col.label });
      range.value = String(n);
      range.addEventListener('input', () => { out.textContent = `${range.value}/10`; });
      range.addEventListener('change', () => set(Number(range.value)));
      return wrap(markWrite(range), out);
    }
    case 'support': {
      // SPEC-v41 5.3: partinin destegi tek kaydiricidir; girilmemis oran "–", cop kutusu orani siler
      const on = num(v);
      const out = el('span.pol-sup-val', { 'aria-hidden': 'true' }, on ? M.percentText(v) : '–');
      const range = el('input.gov-range', { type: 'range', min: '0', max: '100', step: '1', dataset: { field }, 'aria-label': t('Destek oranı', 'Share of support'), 'aria-valuetext': on ? M.percentText(v) : t('girilmedi', 'not set') });
      range.value = String(on ? v : 0);
      range.addEventListener('input', () => { out.textContent = M.percentText(Number(range.value)); });
      const put = (n) => { set(n); x.s.focusHint = field; rerender(); };
      range.addEventListener('change', () => put(Number(range.value)));
      return el(`div.gov-cell.pol-sup${on ? '' : '.unset'}`, {}, el('span.gov-cell-lab', {}, col.label), markWrite(range), out,
        on ? iconButton('trash', t('Oranı sil', 'Clear the share'), `${field}.clear`, () => put(undefined)) : null);
    }
    case 'level': {
      // SPEC-v39 7.3: liste derecesi (bolge istikrari, kurum dereceleri) alti bolmeli cubuk; secili bolmeye yeniden basmak siler
      const at = levelIndex(v);
      const pickLevel = (key, focusKey) => { set(key); x.s.focusHint = `${field}.${focusKey}`; rerender(); };
      const group = el('div.gov-lvl-group', { role: 'group', 'aria-label': col.label, dataset: { field } }, ...LEVELS.map((l, k) => {
        const on = v === l.key;
        return markWrite(el(`button.gov-lvl${at >= 0 && k <= at ? '.fill' : ''}`, {
          type: 'button', 'aria-pressed': on ? 'true' : 'false', dataset: { field: `${field}.${l.key}` }, 'aria-label': label(l),
          tabindex: k === (at >= 0 ? at : 0) ? '0' : '-1',
          title: on ? t('{l}: seçili; yeniden basınca silinir', '{l}: selected; press again to clear', { l: label(l) }) : label(l),
          onclick: () => pickLevel(on ? undefined : l.key, l.key),
        }, el('span.sr-only', {}, label(l))));
      }));
      group.addEventListener('keydown', (e) => {
        const step = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : 0;
        if (!step) return;
        e.preventDefault();
        const next = Math.min(LEVELS.length - 1, Math.max(0, (at < 0 ? (step > 0 ? -1 : LEVELS.length) : at) + step));
        if (next !== at) pickLevel(LEVELS[next].key, LEVELS[next].key);
      });
      return el('div.gov-cell.gov-cell-level', {}, el('span.gov-cell-lab', {}, col.label), group,
        el('span.gov-lvl-name', {}, isLevel(v) ? label(LEVELS[at]) : t('girilmedi', 'not set')));
    }
    case 'date': {
      const box = el('input.input.gov-input', { type: 'date', dataset: { field }, 'aria-label': col.label });
      box.value = normalizeGameDate(v) || '';
      box.addEventListener('change', () => set(normalizeGameDate(box.value) || undefined));
      return wrap(markWrite(box));
    }
    case 'check': {
      const box = el('input', { type: 'checkbox', dataset: { field } });
      box.checked = v === true;
      box.addEventListener('change', () => set(box.checked ? true : undefined));
      return el('label.gov-cell.gov-cell-check', {}, markWrite(box), el('span', {}, col.label));
    }
    default: {
      const box = textBox(field, v || '', { max: col.max, multiline: col.kind === 'area', wkey, aria: col.label }, (text) => set(text));
      return wrap(box);
    }
  }
}

function readCell(col, row) {
  let v = row[col.key];
  if (col.key === 'text' && v) v = t(...eventPair(row)); // olay satiri
  if (col.kind === 'owner' && !v && row.code) v = ownerName(row.code); // adi saklanmayan bagli ulke (gizliyse "Gizli ülke")
  if (col.kind === 'check') return v === true ? el('span.gov-tag', {}, col.label) : null;
  if (v === undefined || v === '') return null;
  let shown;
  if (col.kind === 'level') shown = isLevel(v) ? levelBadge({ label: col.label, labelEn: col.label }, v) : '';
  else if (col.kind === 'score') shown = el('span.gov-score', {}, `${v}/10`, el('span.gov-meter', { 'aria-hidden': 'true' }, el('i', { style: { width: `${Math.round((Number(v) / 10) * 100)}%` } })));
  else if (col.kind === 'support') shown = M.percentText(v);
  else if (col.kind === 'date') shown = formatGameDate(v) || v;
  else if (col.kind === 'owner') shown = row.code && row.code !== HIDDEN_OWNER && !v ? ownerName(row.code) : v;
  else shown = String(v);
  return el(`div.gov-cell.ro.gov-cell-${col.kind}`, {}, el('span.gov-cell-lab', {}, col.label), shown instanceof Node ? shown : el('span.gov-value', {}, shown));
}

// Dis iliskiler karo olarak: kurulum her ulkeye oteki ulkeleri yazar (SPEC-v42 2.6), yirmi satirlik yazi kutulu liste form gibi duruyordu.
// Haritaya bagli satir ad, puan kaydiricisi ve sil; adina basinca ulke degistirilir. Baglanmamis ad eski satirla yazilir.
function relationTile(x, i, row, spec) {
  const onMap = row.code ? ownerName(row.code) : '';
  const name = (onMap !== row.code && onMap) || row.name || row.code; // adi bulunamayan kodda satirin kendi adi
  const color = row.code ? ownerColor(row.code) : '';
  const col = spec.cols.find((c) => c.key === 'score');
  const style = color ? { borderLeftColor: color } : undefined;
  if (!x.desk) return el('div.gov-rel.ro', { style }, el('span.gov-rel-name', {}, name), readCell(col, row));
  return el('div.gov-rel', { role: 'group', 'aria-label': name, dataset: { row: String(i) }, style },
    markLocal(el('button.gov-rel-name', { type: 'button', dataset: { field: `gov.relations.${i}.edit` }, title: t('Ülkeyi değiştir', 'Change the country'), onclick: () => { x.s.relEdit = i; x.s.focusHint = `gov.relations.${i}.name`; rerender(); } }, name)),
    cellNode(x, 'relations', i, col, row),
    iconButton('trash', t('{c}: satırı sil', '{c}: delete row', { c: name }), `gov.relations.${i}.remove`, () => removeRow(x, 'relations', i)));
}

function listEditor(x, key, spec, rows) {
  const rel = key === 'relations';
  const box = el(`div.gov-list${rel ? '.gov-rels' : ''}`, { dataset: { list: key } });
  if (!x.desk) {
    // SPEC-v37 3.7: salt okunurda satir numarasi ("1. satır") ve satir dugmeleri yok
    rows.forEach((row, i) => box.append(rel ? relationTile(x, i, row, spec) : el('div.gov-row.ro', {}, ...spec.cols.map((c) => readCell(c, row)))));
    return box;
  }
  rows.forEach((row, i) => {
    if (rel && row.code && x.s.relEdit !== i) { box.append(relationTile(x, i, row, spec)); return; }
    box.append(el('div.gov-row', { role: 'group', 'aria-label': t('{n}. satır', 'Row {n}', { n: i + 1 }), dataset: { row: String(i) } },
      el('div.gov-row-cells', {}, ...spec.cols.map((c) => cellNode(x, key, i, c, row))), rowButtons(x, key, i, rows.length)));
  });
  box.append(addRowFoot(x, key, spec, rows));
  return box;
}

// Satirin dugmeleri: yukari, asagi, sil (listeler ve siyaset kartlari)
function rowButtons(x, key, i, count) {
  const base = `gov.${key}.${i}`;
  const move = (dir) => () => {
    writeList(x, key, M.moveRow(x.s.work[key] || [], i, dir));
    x.s.focusHint = `${base.replace(/\.\d+$/, `.${i + dir}`)}.${dir < 0 ? 'up' : 'down'}`;
    rerender();
  };
  return el('div.gov-row-btns', {},
    iconButton('up', t('Yukarı taşı', 'Move up'), `${base}.up`, move(-1), { disabled: i === 0 }),
    iconButton('down', t('Aşağı taşı', 'Move down'), `${base}.down`, move(1), { disabled: i === count - 1 }),
    iconButton('trash', t('Satırı sil', 'Delete row'), `${base}.remove`, () => removeRow(x, key, i)));
}

function removeRow(x, key, i) {
  writeList(x, key, M.removeRow(x.s.work[key] || [], i));
  const n = (x.s.work[key] || []).length;
  x.s.focusHint = n ? `gov.${key}.${Math.min(i, n - 1)}.remove` : `gov.${key}.add`;
  rerender();
}

function addRowFoot(x, key, spec, rows) {
  const max = M.LIST_MAX[key.startsWith('extra.') ? 'extra' : key] || 40;
  const full = rows.length >= max;
  return el('div.gov-list-foot', {}, button(spec.add, `gov.${key}.add`, () => {
    const blank = spec.blank();
    if (key === 'events' && x.gameDate) blank.date = x.gameDate;
    x.s.work[key] = [...(x.s.work[key] || rows), blank];
    x.s.focusHint = `gov.${key}.${x.s.work[key].length - 1}.${spec.cols[0].key}`;
    rerender();
  }, { write: false, disabled: full, reason: full ? t('Satır sınırına ulaşıldı ({n})', 'The row limit was reached ({n})', { n: max }) : '' }));
}

function listBody(x, key) {
  const spec = M.LIST_SPECS[key];
  const rows = listRows(x, key);
  const out = [];
  if (key === 'relations' && x.desk) {
    out.push(note(`${t('Ülke adını yazın ya da listeden seçin: haritadaki bir ülke bağlanır; başka bir ad serbest ad olarak kalır.',
      'Type a country name or pick one from the list: a country on the map gets linked; any other name stays a free name.')} ${t('Puan iki ülkede birden yazılır: karşı ülkenin durumu varsa onun listesinde de aynı olur.', 'The score is written for both countries: if the other country has a status, its list shows the same score.')}`));
    out.push(el('datalist', { id: 'gov-owner-list' }, ...ownerChoices().map((c) => el('option', { value: c.name }))));
  }
  const own = key === 'relations' && x.card && (x.desk || num(x.card.updatedAt)); // masa ve ulkenin delegasyonu: yazilmayan iliski notr (SPEC-v46 O1)
  const rest = own ? neutralRelations({ owner: x.owner, rows, desk: x.desk, open: x.s.openParts.get('relations.neutral'), onOpen: (on) => x.s.openParts.set('relations.neutral', on),
    onScore: (code, score) => { writeList(x, key, [...(x.s.work[key] || rows), { name: '', code, score }]); rerender(); } }) : null;
  if (!rows.length && !x.desk && !rest) out.push(note(t('Bu bölümde satır yok.', 'There are no rows in this section.')));
  if (rows.length || x.desk) out.push(listEditor(x, key, spec, rows));
  if (rest) out.push(rest);
  return { rows, nodes: out, rest };
}

function listTab(key) {
  return (x) => listBody(x, key).nodes;
}

// Siyaset (SPEC-v36 6.4): Kabine, Siyasi partiler, Guvenlik kurumlari, Bolgeler, Dis iliskiler katlanir bloklar; satir sayisi
// baslikta. Salt okunurda yalniz dolu listeler.
// SPEC-v41 5.3: hukumet karti ustte, partiler ve kabine kart olarak (gov-politics.js); moduller yuklenene kadar duz liste
function politicsTab(x) {
  const out = [];
  if (LZ) {
    out.push(LZ.PO.governmentCard({ rows: listRows(x, 'parties'), desk: x.desk, hasCard: !!x.card, icon: govIcon, onEvent: (event) => openGovernment(x, event) }));
    if (x.card) out.push(LZ.PL.crisisLine(calcOf(x), { date: x.gameDate, icon: govIcon }));
  }
  for (const key of LZ ? ['parties', ...M.POLITICS_LISTS.filter((k) => k !== 'parties')] : M.POLITICS_LISTS) {
    const { rows, nodes, rest } = LZ && (key === 'parties' || key === 'cabinet') ? politicsCards(x, key) : listBody(x, key);
    if (!x.desk && !rows.length && !rest) continue;
    out.push(partBlock(x, key, t('{l} ({n})', '{l} ({n})', { l: M.PARTS[key].label, n: rows.length }), nodes, { open: rows.length > 0 || (!x.desk && !!rest) }));
  }
  return out;
}

// Parti kartlari ve kabine koltuklari: kutular cellNode'dan (yazim, birlestirme ve alan adlari listelerle ayni)
function politicsCards(x, key) {
  const spec = M.LIST_SPECS[key];
  const rows = listRows(x, key);
  const col = (k) => spec.cols.find((c) => c.key === k);
  const common = { rows, desk: x.desk, icon: govIcon, cell: (i, k) => cellNode(x, key, i, col(k), rows[i]), buttons: (i) => rowButtons(x, key, i, rows.length), foot: x.desk ? addRowFoot(x, key, spec, rows) : null };
  if (key === 'parties') {
    const at = (i) => `parties.more.${i}`;
    return { rows, nodes: [LZ.PO.partyCards({ ...common, isOpen: (i) => !!x.s.openParts.get(at(i)), onOpen: (i, on) => x.s.openParts.set(at(i), on) })] };
  }
  return { rows, nodes: LZ.PO.cabinetSeats({ ...common, onRole: (role) => {
    writeList(x, key, [...(x.s.work[key] || rows), { role, name: '' }]);
    x.s.focusHint = `gov.cabinet.${x.s.work[key].length - 1}.name`;
    rerender();
  } }) };
}

// "Seçim" ve "Hükümet düştü" (gov:politics): bekleyen parti yazimlari once gider, pencere sunucudaki satirlarla acilir
async function openGovernment(x, event) {
  await queue.settleAll();
  const card = store.rawGov(x.owner);
  if (!card) return;
  const raw = { ...card, id: x.owner };
  const effect = () => {
    if (!card.model) return null;
    const ctx = deskCtx(x, raw);
    const shock = event === 'election' ? LZ.SH.CRISIS_ELECTION : LZ.SH.CRISIS_GOV_FELL;
    return M.viewEffects(LZ.L.econView(raw, ctx), LZ.L.econView(LZ.SH.addShock(raw, 'crisis', shock, x.gameDate), ctx), x.unit, { self: 'calc.crisis' });
  };
  await LZ.PO.openGovernmentDialog({ event, date: x.gameDate, name: ownerName(x.owner), rows: Array.isArray(card.parties) ? card.parties : [], effect, send: (p) => op('gov:politics', { id: x.owner, ...p }) });
}

// Hesaplanan gostergeler (masada motordan, delegasyonda sunucunun gonderdigi calc)
const calcOf = (x) => { const ev = x.ev || econOf(x, draftCard(x)); return ev ? ev.calc : null; };

// ---------------------------------------------------------------- vergi ve kamu harcamasi (SPEC-v41 5.1)

// Kartin politikasi ve yazimi bekleyen basamaklar; hepsi Normal ise null
function policyDraft(owner, card) {
  const out = { ...(card && isObj(card.policy) ? card.policy : {}) };
  const e = liveEdits(owner, 'policy');
  if (e) for (const [k, v] of e.fields) { if (v) out[k] = v; else delete out[k]; }
  return Object.keys(out).length ? out : null;
}
function setPolicy(x, key, v) {
  const e = editsOf(x.owner, 'policy');
  e.fields.set(key, v || undefined);
  const lab = t('Vergi ve kamu harcaması', 'Taxes and public spending');
  scheduleFields(x.owner, 'policy', e, lab, { keyOf: (k) => `policy.${k}`, live: (card, k) => (isObj(card.policy) ? card.policy[k] : undefined), clean: (k, n) => n || undefined, nameOf: () => lab });
  x.s.focusHint = `gov.policy.${key}.${v}`;
  rerender();
}
function policyNode(x, ev, raw, c) {
  if (!LZ || !raw || (x.desk && !ev)) return null;
  const view = (key, v) => LZ.L.econView({ ...raw, id: x.owner, policy: { ...(raw.policy || {}), [key]: v || undefined } }, deskCtx(x, raw));
  return LZ.PL.policyBoard({ card: raw, desk: x.desk, linked: !!(x.card && x.card.model), icon: govIcon, why: (key, name) => whyBtn(x, c, key, name),
    effect: (key, v) => M.viewEffects(ev, view(key, v), x.unit, { self: `policy.${key}` }), onSet: (key, v) => setPolicy(x, key, v),
    arrows: onPhone() ? (key, name, fxd) => effectArrows(x, c, `policy.${key}`, `gov.policy.${key}.fx`, name, fxd) : null });
}

// ---------------------------------------------------------------- Durum ekrani (SPEC-v37 3.2)

// SPEC-v39 7.1 (SPEC-v38 kisim 2.2'nin yerine): kart yokken Kriz Masasinin ilk ekrani adimli kurulumdur (form degil): para birimi (sahip
// ulkenin parasi secili), ulke tipi x buyukluk (hazir profil kartlari ve buyukluk cipleri), kim oynuyor, ince ayar. "Bitti" karti tek gov:setup
// ile dogurur (SPEC-v42 2) ve bagli ekonomiyi acar (tek geri al adimi). Altinda "Boş başla" (Tüm veriler, Ekonomi), "Excel'den al" ve toplu kurma.
// Kurulumun secili parasi: Kriz Masasinin sectigi (st.cur) ya da sahip ulkenin onerisi; kuru (oturum ya da baslangic kuru)
function setupChoice(owner, st) {
  const fx = withCustom(fxNow(), st.custom);
  let cur = st.cur;
  if (cur === null) cur = LZ ? LZ.RE.homeCurrency(owner, fx) : '';
  return { cur, rate: setupRate(cur, fx), unit: cur ? M.currencyUnit(cur, fx) : '' };
}

// "Bitti": moduller yuklenmeden basildiysa once yuklenir (sahip ulkenin parasi ve adi tutan taraf onerilsin)
async function finishSetup(owner, st) {
  const lz = await loadLazy();
  if (lz) await lz.RE.loadReal();
  const { cur } = setupChoice(owner, st);
  const party = setupParty(owner, st);
  const kind = setupKind(owner, st) || 'middle';
  if (kind === 'real') return sendSetup({ id: owner, kind, currency: cur, ...(party ? { party: party.id } : {}), ...lz.RE.fillOf(st.fill), ...(st.custom && st.custom.code === cur ? { customCurrency: st.custom } : {}) });
  return sendSetup({ id: owner, kind, size: st.size || 'm', currency: cur, ...(party ? { party: party.id } : {}),
    ...(Object.keys(st.tune).length ? { tune: st.tune } : {}), ...(st.custom && st.custom.code === cur ? { customCurrency: st.custom } : {}) });
}

// Gecerli tip (SPEC-v43 2.1): secilen; secilmediyse verisi olan ulkede gercek veri, oyun tarihi cok eskiyse orta gelirli; '' (veri yok): secim yok
function setupKind(owner, st) {
  if (st.kind) return st.kind;
  if (!LZ || !LZ.RE.realOf(owner)) return '';
  return LZ.RE.oldDate() ? 'middle' : 'real';
}
// Kurulum ekraninin gercek veri parcalari: { kind, real, note }
function setupReal(x, st, { cur, rate, unit }) {
  if (!LZ) return {};
  const { RE } = LZ;
  const row = RE.realOf(x.owner);
  const kind = setupKind(x.owner, st);
  if (!row) return { kind, note: isStateKey(x.owner) ? t('Bu toprağın resmi verisi yok: hazır bir tip seçin.', 'There is no official data for this land: pick a ready type.') : RE.realReady() ? t('Bu ülke için resmi veri yok: hazır bir tip seçin.', 'There is no official data for this country: pick a ready type.') : '' };
  const on = kind === 'real';
  const start = on ? RE.startPreview(row, { cur, rate, unit, fill: st.fill }) : null;
  const blank = !on || st.fill === 'game' ? 0 : RE.startPreview(row, { cur, rate, unit, fill: 'game' }).n;
  const pick = (patch, focus) => { Object.assign(st, patch); x.s.focusHint = focus; rerender(); };
  return { kind, note: RE.oldDate() ? RE.oldDateNote(RE.realYear(row)) : '', real: {
    on, card: RE.realCard(row, { on, onPick: () => pick({ kind: 'real' }, 'gov.profile.real') }),
    fill: on ? RE.fillSwitch({ on: st.fill, n: st.fill === 'game' ? start.n : blank, field: 'gov.setup.fill', onPick: (v) => pick({ fill: v }, `gov.setup.fill.${v}`) }) : null,
    start: on ? el('div.gov-real-start', {}, start.node, note(rate ? t('Yılı yazan değerler Dünya Bankası\'nın en yeni resmi değeridir; kurduktan sonra değiştirebilirsiniz.', 'Values with a year are the latest official World Bank figures; you can change them after the set-up.')
      : t('Bu paranın kuru yok: ülke dolarla kurulur.', 'There is no rate for this currency: the country is set up in dollars.')), RE.sourcesButton()) : null,
  } };
}

// Ulkenin ve devletin butun adlari (adi tutan tarafi bulmak icin)
export function namesOf(owner) {
  const it = isStateKey(owner) ? store.rawItem(owner) : null;
  const both = it ? null : baseNamesOf(owner);
  const ov = it ? null : store.rawCountry(owner);
  return it ? [it.title, it.titleEn] : [ownerName(owner), ...(ov ? [ov.name, ov.nameEn].filter(Boolean) : []), ...(both ? [both.nameTr, both.name] : []), ...(LZ ? LZ.GP.commonNames(owner) : [])];
}
// Kurulumda oynayan taraf: secilen, secilmediyse adi tutan; null kimse
function setupParty(owner, st, parties = LZ ? LZ.GP.partiesOf(store.raw) : []) {
  return st.party === null ? (LZ ? LZ.GP.partyNamed(parties, namesOf(owner)) : null) : parties.find((x) => x.id === st.party) || null;
}
function setupPlayer(x, st) {
  const parties = LZ ? LZ.GP.partiesOf(store.raw) : [];
  if (!parties.length) return note(t('Henüz taraf yok; taraf ekleyince ülkenin ekranından seçersiniz.', 'No party yet; after adding one, pick it on the screen of this country.'));
  const party = setupParty(x.owner, st, parties);
  return el('div.gov-setup-player', {}, LZ.GP.partyChips({ field: 'gov.setup.party', parties, on: party ? [party.id] : [], first: LZ.GP.partyNamed(parties, namesOf(x.owner)), all: st.all,
    onAll: () => { st.all = true; rerender(); }, onPick: (id) => { st.party = id; x.s.focusHint = `gov.setup.party.${id || 'none'}`; rerender(); } }), note(LZ.GP.playerSentence(party)));
}
// Kurulmus ulkeyi oynayan taraf: tek islem (gov:player)
async function pickPlayer(x, id) {
  x.s.player.open = false;
  x.s.focusHint = 'gov.player.edit';
  try {
    const r = await op('gov:player', { id: x.owner, party: id || null });
    if (r) toast(t('Kim oynuyor değişti. Ctrl+Z geri alır.', 'The playing party changed. Ctrl+Z undoes it.'), 'ok');
  } catch (e) { toast(errorMessage(e), 'error', 6000); }
  rerender();
}
function quickStart(x) {
  const st = x.s.setup;
  const isState = isStateKey(x.owner);
  const fx = withCustom(fxNow(), st.custom);
  const { cur, rate, unit } = setupChoice(x.owner, st);
  let curLine;
  if (!LZ) curLine = { text: t('Para birimi listesi yükleniyor…', 'Loading the currency list…'), note: '' };
  else if (cur) {
    const rec = LZ.P.recordOf(cur, fx);
    const name = rec ? `${rec.name} (${cur})${rec.symbol ? ` ${rec.symbol}` : ''}` : cur;
    curLine = { text: rate ? `${name} · ${M.pairText(rate, unit || cur)}` : name, note: rate ? '' : t('kur yok: tutarlar USD ölçeğinde', 'no rate: amounts on a USD scale') };
  } else {
    curLine = { text: isState ? t('Para birimi yok: kurgusal para oluşturabilirsiniz', 'No currency: you can create a fictional one') : t('Para birimi yok', 'No currency'),
      note: t('tutarlar USD ölçeğinde', 'amounts on a USD scale') };
  }
  return setupScreen({
    ...setupReal(x, st, { cur, rate, unit }), head: statusHead(x.owner, null, true), st, cur, perUsd: rate, unit, isState, curLine, busy: starting.has(x.owner),
    player: setupPlayer(x, st),
    onCur: () => pickSetupCurrency(x, cur, isState),
    onChange: () => rerender(),
    onDone: () => finishSetup(x.owner, st),
    icon: (name, cls) => govIcon(name, cls),
    meter: (v, tone) => levelMeter(v, t('İstikrar', 'Stability'), tone),
    arrow: (dir) => arrowNode(dir, dir === 'up' ? true : dir === 'down' ? false : null),
    alt: [markLocal(el('button.btn.sm.ghost.gov-start-link', {
      type: 'button', dataset: { field: 'gov.blank' }, onclick: () => selectTab('econ', { keepFocus: true }),
    }, t('Boş başla', 'Start blank'))), importButton(x), markLocal(el('button.btn.sm.ghost.gov-start-link', {
      type: 'button', dataset: { field: 'gov.many' }, onclick: () => { closeGovDialog(); openSetupMany(x.owner); },
    }, t('Birden çok ülke kur…', 'Set up several countries…')))],
  });
}

// Kurulumda paranin kuru: oturumdaki kur, yoksa gomulu baslangic kuru (karar K-A: sunucu ayni kuru yazar); yoksa null
function setupRate(code, fx) {
  if (!code) return null;
  const p = M.perUsdOf(code, fx);
  if (p !== null) return p;
  const seed = LZ ? LZ.C.seedRate(code) : null;
  return typeof seed === 'number' && seed > 0 ? seed : null;
}

// Kurulumun para secicisi: secim karta yazilmaz, "Bitti"ye kadar bekler. Yeni kurgusal paranin tanimi da bekler ve "Bitti" ile kartla
// ayni islemde olusur (tek geri al adimi; vazgecilirse kur tablosunda sahipsiz para kalmaz)
async function pickSetupCurrency(x, cur, isState) {
  const lz = await loadLazy();
  if (!lz) return;
  const st = x.s.setup;
  lz.P.openCurrencyPicker({
    current: cur, ownerIso3: isState ? '' : x.owner, fx: withCustom(fxNow(), st.custom), countryName: countryNames, allowFree: false, startNew: isState && !cur,
    title: t('Başlangıç para birimi', 'Starting currency'), used: usedCodes(),
    onPick: async (r) => {
      st.cur = r.custom ? r.custom.code : r.code || '';
      if (r.custom) st.custom = r.custom;
      else if (st.custom && st.custom.code !== st.cur) st.custom = null;
      st.tune = {};
      rerender();
    },
  });
}

// Kurulumu tek gov:setup olarak gonderir (yamayi sunucu ayni cekirdekle kurar). Bekleyen yazim once gider; bu arada kart dogduysa (ikinci sekme)
// ustune yazilmaz.
// Yanit gelmeden ikinci dokunus (cift tik) ikinci islem gondermez.
const starting = new Set();
async function sendSetup(row) {
  const owner = row.id;
  if (!isGovKey(owner) || !isDesk() || starting.has(owner)) return false;
  starting.add(owner);
  let usd = false;
  try {
    await queue.settleAll();
    if (store.rawGov(owner)) {
      toast(t('Bu ülkenin durumu bu arada oluşturuldu; hazır başlangıç uygulanmadı.', 'This country status was created meanwhile; the ready-made start was not applied.'), 'warn', 6000);
      rerender();
      return false;
    }
    const r = await op('gov:setup', { list: [row] });
    usd = !!(r && r.usd);
  } catch (e) {
    toast(errorMessage(e), 'error', 6000);
    return false;
  } finally {
    starting.delete(owner);
  }
  toast(t('{name}: "{p}" ile başladı. Bağlı ekonomi açık; değerleri eksi ve artı düğmeleriyle ayarlayın (Ctrl+Z geri alır).',
    '{name} started as "{p}". The linked economy is on; adjust the values with the minus and plus buttons (Ctrl+Z undoes it).', { name: ownerName(owner), p: row.kind === 'real' ? LZ.RE.REAL_NAME : M.startProfile(row.kind).label })
    + (usd ? ` ${t('Parasının kuru bilinmediği için dolarla kuruldu.', 'It was set up in dollars because its currency has no known rate.')}` : ''), 'ok');
  return true;
}

// Hazir profille tek adimda baslat (disa acik; kurulumun "Bitti"si ile ayni yama: tip key, orta buyukluk, sahip ulkenin parasi)
export async function startFromProfile(owner, key) {
  if (!M.startProfile(key) || !isGovKey(owner) || !isDesk() || starting.has(owner)) return false;
  const lz = await loadLazy();
  const fx = fxNow();
  if (lz) await lz.RE.loadReal();
  return sendSetup({ id: owner, kind: key, size: 'm', currency: lz ? lz.RE.homeCurrency(owner, fx) : '' });
}

// Kasanin durumu (SPEC-v36 5): tarihle kendiliginden islenir; elle isleme ve kasaya ekle "..." altinda yedek. Eski kayittan gelen
// baslamamis kartta "Bugunden baslat" gorunur ana istir. Doner { shown: [gorunen dugumler], menu: ["..." icindekiler] }.
function treasuryParts(x, sum) {
  const p = sum.pending || {};
  const st = M.settleState(x.card, x.gameDate, p);
  const shown = [];
  const frozen = M.frozenText(x.card, x.gameDate, p);
  if (frozen) shown.push(frozenLine(frozen));
  else if (x.card && x.card.settledThrough) {
    // son ilerlemenin ozeti ekrandayken ayni tarih ikinci kez yazilmaz (v41 birlesik)
    if (p.days || !lastSummary(x) || M.blankCashNote(x.card)) shown.push(p.days
      ? note(t('Bekleyen: {a} ({n} gün)', p.days === 1 ? 'Pending: {a} (1 day)' : 'Pending: {a} ({n} days)', { a: M.signedText(p.amount, sum.currency), n: p.days }), 'gov-note gov-auto')
      : M.blankCashNote(x.card) ? note(M.blankCashNote(x.card), 'gov-note gov-auto')
        : note(t('Kasa her tarih ilerleyişinde kendiliğinden güncellenir. Son: {d}', 'The treasury updates by itself every time the date moves on. Last: {d}',
        { d: formatGameDate(x.card.settledThrough) || x.card.settledThrough }), 'gov-note gov-auto'));
  }
  const reasonId = uid('gov-why');
  const settle = button(st.start ? t('Bugünden başlat', 'Start from today') : t('Gelir ve giderleri şimdi işle', 'Process income and expenses now'), 'gov.settle',
    () => settleOwner(x.owner), { kind: st.start ? 'primary' : '', disabled: !st.ok });
  const why = st.reason || (st.start ? t('Bu ülke eski bir kayıttan geldi: bugünden başlayınca kasa tarihle kendiliğinden güncellenir.',
    'This country comes from an old save: once it starts from today the treasury updates with the date by itself.') : '');
  if (why) settle.setAttribute('aria-describedby', reasonId);
  const reason = why ? el('p.gov-reason', { id: reasonId }, why) : null;
  const add = button(t('Kasaya ekle / çıkar…', 'Add to / take from the treasury…'), 'gov.ledgerAdd', () => ledgerDialog(x.owner),
    { disabled: !x.card, reason: x.card ? '' : M.settleState(null, '', null).reason });
  if (st.start) return { shown: [...shown, el('div.gov-actions', {}, settle), reason], menu: [add] };
  return { shown, menu: [add, settle, reason] };
}

// SPEC-v40 BR-02: tarih islenmis gunun gerisine yazildi (ya da 10 yildan uzun atlandi): ekonomi o gune kadar donar. Gorunur satir ve
// cikis dugmesi; dugme donmus butun ulkeleri bugunku halleriyle oyun tarihine ceker (yan panel de kullanir)
export function frozenLine(text) {
  return el('div.gov-frozen', { role: 'note' }, el('p.gov-reason', {}, text),
    markWrite(el('button.btn.sm.primary', { type: 'button', dataset: { field: 'gov.fromHere' }, onclick: () => continueFromHere() }, t('Bugünkü hâlleriyle buradan devam et', 'Continue from here as they are'))));
}
async function continueFromHere() {
  try {
    await queue.settleAll();
    const r = await op('gov:fromHere', {});
    const n = r && Array.isArray(r.fromHere) ? r.fromHere.length : 0;
    toast(t('{n} ülke oyun tarihinden devam ediyor; kasalar değişmedi. Ctrl+Z geri alır.', n === 1 ? '1 country continues from the game date; the treasury did not change. Ctrl+Z undoes it.'
      : '{n} countries continue from the game date; the treasuries did not change. Ctrl+Z undoes it.', { n }), 'ok');
  } catch (e) { toast(errorMessage(e), 'error', 6000); }
}

// Ekonomi sekmesinin kasa satiri: durum notu ve "..." (eski yerlesim)
function treasuryLine(x, sum) {
  const r = treasuryParts(x, sum);
  return [...r.shown, moreMenu('gov.more', r.menu)];
}

// Masada gosterilen kart: canli kart + yazimi bekleyen alanlar (adimlayici ve kalem tikladikca ekran hemen guncellenir)
function draftCard(x) {
  if (!x.desk || !x.card) return x.card;
  const out = { ...x.card };
  for (const sec of ['econ', 'welfare', 'health', 'people']) {
    const d = sectionDraft(x, sec);
    if (Object.keys(d).length) out[sec] = d; else delete out[sec];
  }
  const pol = policyDraft(x.owner, x.card);
  if (pol) out.policy = pol; else delete out.policy;
  const le = loanEditsOf(x.owner);
  if (le.size && Array.isArray(out.loans)) out.loans = withLoanEdits(out.loans, le);
  return out;
}

// Egilimin karsilastirildigi deger: Kriz Masasinda taslak taban (prev ham taban); otekinde (delegasyon dahil) gosterilen etkin
// deger, cunku sunucu prev'i Kriz Masasi disinda etkin olcekte gonderir (v37 inceleme D1: delegasyonda taban ile etkin karisiyordu)
function trendBase(x, section, key, shown) {
  return x.desk ? sectionDraft(x, section)[key] : shown;
}

// Adimlayicinin data-field oneki konuma gore (v37 inceleme D4): ayni alan kadranda ('dial') ve karoda ('row') cizilir; ad ayri
// olmazsa odak ve kalem kutusu ilk eslesmeye (kadrana) gider. Kadran eski adlari korur.
const stepPrefix = (at) => (at === 'row' ? 'gov.row.' : at === 'debt' ? 'gov.debt.' : 'gov.');
// Kalem kutusunun adi: "Tüm veriler"de alanin kendi adi (gov.<bolum>.<alan>), oteki yerlerde gov.exact.* / gov.row.exact.*
const exactField = (at, id) => (at === 'data' ? `gov.${id}` : `${stepPrefix(at)}exact.${id}`);

// Kriz Masasinin adimlayicilari (SPEC-v37 3.5, SPEC-v39 3.3): derecede bir basamak; sayida birimli adimlayici [-] BIRIM [+] (adim ve
// sinir birim tablosundan; Shift ve PageUp/PageDown buyuk adim, basili tutma hizlanir) ve kalem (kesin sayi). Metin olarak saklanan
// sayida adim yok: kalem ve metin degerin sayi secenekleri. Bos alanda hazir cipler. Eski metin alaninda kalem yok: "Sayıya çevir" ve
// "Notu sil". Yeni deger tiklama aninda taslaktan hesaplanir (v37 inceleme D2); disabled cizimdeki degerden. Yazim writeField yolu
// (600 ms birlesme). at: 'dial' | 'row' | 'debt' | 'data' ("Tüm veriler": deger de burada yazar, shown gorulen degerdir). Salt okunurda null.
function stepControls(x, section, key, type, base, name, at = 'dial', shown = base) {
  if (!x.desk || !section || !key) return null;
  const id = `${section}.${key}`;
  const pre = stepPrefix(at);
  const f = govField(section, key);
  if (!f) return null;
  const meta = unitMeta(section, key);
  if (type === 'level') {
    if (!M.canStep(type, base)) return null;
    return el('div.gov-steps', {}, ...[-1, 1].map((dir) => {
      const fld = `${pre}step.${id}.${dir < 0 ? 'down' : 'up'}`;
      return ST.stepButton({
        field: fld, dir, name, disabled: M.stepValue(type, base, dir) === undefined, icon: dir < 0 ? minusIcon() : plusIcon(),
        onStep: () => stepField(x, section, key, type, dir, false, fld),
      });
    }));
  }
  if (f.type === 'text') {
    // karoda deger zaten satirin buyuk yazisidir: yalniz "Sayıya çevir" ve "Notu sil"
    const parts = legacyParts(x, section, key, base, { withText: at !== 'row' });
    return parts.length ? el('div.gov-steps', {}, ...parts) : null;
  }
  if (meta && meta.input === 'split') return meta.split === 'age' ? null : singleSplit(x, section, key, base, name);
  const draft = draftCard(x);
  const range = M.stepRange(section, key, draft);
  const can = M.canStep(type, base);
  const editKey = `${at}:${id}`;
  const open = x.s.editing === editKey;
  const fld = `${pre}edit.${id}`;
  const data = at === 'data' || at === 'debt'; // deger adimlayicinin icinde yazar (yalniz "₺" yazan bos kutu kalmasin)
  const togglePen = () => { x.s.editing = open ? '' : editKey; x.s.focusHint = open ? fld : exactField(at, id); rerender(); };
  const pen = ST.penButton({ field: fld, name, open, icon: govIcon('pencil'), onToggle: togglePen });
  const cur = curOf(x.card);
  const after = [];
  if (open) after.push(exactBox(x, section, f, at));
  if (base === undefined || (meta && meta.input === 'cards')) after.push(presetsFor(x, section, key, name, fld));
  if (typeof base === 'string') after.push(textValueFor(x, section, key, base, name, pre, fld));
  return ST.unitStepper({
    pre, id, name, unit: data ? (num(shown) ? M.valueSuffix(section, key) : '') : M.unitText(section, key, cur), shown: data && num(shown) ? M.valueText(f, shown, cur) : '',
    steps: can, value: base, range, spoken: M.spokenValue(section, key, data ? shown : base, cur),
    down: { disabled: can && M.stepValue(type, base, -1, range) === undefined, tip: M.boundText(range, -1), icon: minusIcon() },
    up: { disabled: can && M.stepValue(type, base, 1, range) === undefined, tip: M.boundText(range, 1), icon: plusIcon() },
    onStep: (dir, o) => stepField(x, section, key, type, dir, o.big, o.key ? `${pre}val.${id}` : `${pre}step.${id}.${dir < 0 ? 'down' : 'up'}`),
    onBound: (dir) => boundField(x, section, key, dir, `${pre}val.${id}`),
    onPen: togglePen, pen, after,
  });
}

// Kalem kutusu (SPEC-v39 3.3, ST.exactEditor): yalniz sayi; birim kutunun disinda sabit; para ve kiside olcek cipleri ve kisaltma
// ("12 Mn"). Enter ya da disari tiklama yazar, Esc vazgecer. Yazilan deger gorulen degerdir: bag ya da tesis payi olan alanda taban geriye
// cozulur ve kutunun yaninda "taban X olarak yazılır" der. Metin olarak saklanan eski deger kutuda gorunur (sayi yazilinca yerine gecer).

// Gorulen degerden taban: motorun formulu bilinmez (bag adi ya da katsayisi burada yazili degildir); taban denenir, econView'un verdigi
// deger istenene esit olana kadar dogrusal duzeltilir. Pay yoksa null (yazilan deger tabandir).
function baseSolver(x, section, key) {
  const row = x.desk && x.ev && isObj(x.ev.why) ? x.ev.why[`${section}.${key}`] : null;
  if (!row || row.derived || !num(row.base) || !num(row.value) || Math.abs(row.value - row.base) <= Math.abs(row.base) * 1e-12) return null;
  const raw = draftCard(x);
  const valueAt = (b) => {
    const ev = econOf(x, { ...raw, [section]: { ...(isObj(raw[section]) ? raw[section] : {}), [key]: b } });
    const v = ev && isObj(ev.card[section]) ? ev.card[section][key] : null;
    return num(v) ? v : null;
  };
  const round = (v) => Math.round(v * 1e6) / 1e6;
  return {
    shown: row.value,
    base: (want) => {
      let b0 = row.base;
      let f0 = row.value;
      let b1 = b0 + (want - f0);
      for (let i = 0; i < 12; i++) {
        const f1 = valueAt(b1);
        if (f1 === null || Math.abs(f1 - want) <= Math.max(1e-7, Math.abs(want) * 1e-12) || f1 === f0) break;
        const next = b1 + ((want - f1) * (b1 - b0)) / (f1 - f0);
        b0 = b1;
        f0 = f1;
        b1 = next;
      }
      return round(b1);
    },
  };
}

function exactBox(x, section, f, at = 'dial') {
  const id = `${section}.${f.key}`;
  const solver = baseSolver(x, section, f.key);
  const v = solver ? boxNumber(solver.shown, f.type === 'money' || f.type === 'count') : sectionDraft(x, section)[f.key];
  const cur = curOf(x.card);
  const close = (e) => {
    if (x.s.editing === `${at}:${id}`) x.s.editing = '';
    closeEditor(x, e, `${stepPrefix(at)}edit.${id}`);
  };
  return ST.exactEditor({
    field: exactField(at, id), scaleBase: `${stepPrefix(at)}scale.${id}`, name: label(f), unit: M.unitText(section, f.key, cur), value: v,
    scale: typeof v === 'string' ? '' : M.defaultScale(section, f.key, v), choices: M.scaleChoices(section, f.key),
    format: (n, scale) => M.unitNumberText(section, f.key, n, scale),
    plain: (text) => M.parseNumber(text),
    parse: (text, scale) => {
      const r = M.parseUnitInput(section, f.key, text, { scale, card: draftCard(x) });
      if (r.error || !solver || !num(r.value)) return r;
      const base = solver.base(r.value);
      const range = M.stepRange(section, f.key, draftCard(x));
      return range && num(range.min) && base < range.min
        ? { value: undefined, error: t('Taban {v} olurdu: en az {m}', 'The baseline would be {v}: at least {m}', { v: M.presetText(section, f.key, base), m: range.min }) } : r;
    },
    echo: (n) => (solver && num(n) && n !== v ? t('taban {v} olarak yazılır', 'saved as baseline {v}', { v: M.valueText(f, solver.base(n), cur) }) : echoText(f, n, cur)),
    onCommit: (n, e) => {
      if (!solver || !sameText(section, f.key, n, v, e.scale)) {
        writeField(x, section, f.key, solver && num(n) ? solver.base(n) : n);
        if (e.enter) queue.flush(qk(x.owner, section));
      }
      close(e);
    },
    onCancel: close,
  });
}

// Kutu kapandi: Enter ve Esc'te hemen (odak kaleme), disari tiklamada basili tus birakilinca cizilir (tiklanan dugme yerinde kalir)
function closeEditor(x, e, focus) {
  if (e.enter || e.esc) { x.s.focusHint = focus; rerender(); return; }
  ST.afterPress(() => { if (cur === x.s) { if (typing(cur)) cur.deferred = true; else refresh(true); } });
}

// Karo icindeki alan: ad, buyuk deger ve birim eki, olcer, ton yazisi, etki dokumu (taban), egilim ve Kriz Masasinda adimlayici
function meterRow(x, c, section, fx) {
  const f = fx.field;
  const name = section === 'econ' && f.key === 'debt' && Array.isArray(c.draft.loans) && c.draft.loans.length ? t('Kaleme bölünmemiş borç', 'Debt not split into items') : label(f);
  const text = M.valueText(f, fx.value, c.currency);
  const rough = isNear(x, section, f.key, fx.value);
  const suffix = num(fx.value) ? M.valueSuffix(section, f.key) : '';
  const row = c.explain ? c.explain[`${section}.${f.key}`] : null;
  const detail = f.type === 'level' && row && num(row.sum) && row.sum && row.applied !== false ? M.levelDetail(fx.value, row) : '';
  const at = { section, key: f.key, now: trendBase(x, section, f.key, fx.value), shown: fx.value, rough };
  const tr = M.trendOf(c.prev, section, f.key, at.now);
  const aria = [`${name}: ${[rough ? M.near(text, true) : text, suffix].filter(Boolean).join(' ')}`, M.toneText(fx.tone), trendLabel(f, tr, c.currency, at)].filter(Boolean).join(', ');
  const pm = M.unitNote(section, f.key, fx.value);
  return el(`div.gov-mrow.tone-${fx.tone}`, { dataset: { row: `${section}.${f.key}` } },
    el('div.gov-mrow-head', { role: 'group', 'aria-label': aria },
      el('span.gov-mrow-lab', { 'aria-hidden': 'true' }, name),
      el('span.gov-mrow-val', { 'aria-hidden': 'true', title: rough ? M.ROUGH_NOTE : undefined }, rough ? M.near(text) : text),
      suffix ? el('span.gov-mrow-unit', { 'aria-hidden': 'true' }, suffix) : null, toneNode(fx.tone)),
    whyBtn(x, c, `${section}.${f.key}`, name),
    gaugeNode(f.type, fx.value, fx.tone, name, section, f.key),
    pm ? el('span.gov-unit-note', {}, pm) : null,
    detail && detail !== M.levelLabel(fx.value) ? el('span.gov-mrow-detail', {}, detail) : null,
    trendNode(f, tr, c.currency, at),
    stepControls(x, section, f.key, f.type, x.desk ? sectionDraft(x, section)[f.key] : undefined, name, 'row'));
}

// Eksik alanin satiri (SPEC-v39 7.2): derecede alti bolmeli cubuk, payda hazir cipler ya da cubuk, sayida hazir cipler ve kalem;
// hesaplanan alanda "hesaplanan" rozeti (giris yok)
function missingRow(x, c, section, key, derived = null) {
  const f = govField(section, key);
  if (!f) return null;
  const name = label(f);
  const id = `${section}.${key}`;
  if (derived !== null) {
    return el('div.gov-mrow.gov-mrow-missing', { dataset: { row: id, missing: 'derived' } },
      el('span.gov-mrow-lab', {}, name), ST.derivedBadge(derivedText(x, section, key, derived)));
  }
  if (f.type === 'level') return el('div.gov-mrow.gov-mrow-missing', { dataset: { row: id, missing: '1' } }, levelRow(x, section, f, undefined));
  return el('div.gov-mrow.gov-mrow-missing', { dataset: { row: id, missing: '1' } },
    el('span.gov-mrow-lab', {}, name), stepControls(x, section, key, f.type, undefined, name, 'row'));
}

// Borc alani yalniz kaleme bolunmemis parcadir: kalemli kartta karo ozeti butun borcu yazar (Borç bolumuyle ayni sayi)
const totalOf = (c, fx) => (fx.field.key === 'debt' && c.ev && num(c.ev.calc.totalDebt) ? c.ev.calc.totalDebt : fx.value);
// Grup karosu: simge, ad, genel durum tek cubukta, "en zayıf: X"; dokununca acilir (icinde alanlar). Kriz Masasinda "Eksik: N" (SPEC-v39
// 7.2): karo acikken cip eksik alanlari hazir degerleriyle acar; Durum ekranindan ayrilmadan kart doldurulur. Bos grup karosu yalniz
// "Boş gruplar" seridinden istenince cizilir.
function tileNode(x, c, gs, name = gs.group.label) {
  const g = gs.group;
  const key = `tile.${g.key}`;
  const det = el(`details.gov-tile.tone-${gs.tone}`, { dataset: { part: key } });
  det.open = !!x.s.openParts.get(key);
  det.addEventListener('toggle', () => { x.s.openParts.set(key, det.open); });
  // olcusuz grupta (Kasa, Ticaret, Borc, Nufus) karo bos kalmasin: ilk iki dolu degerin kisa ozeti
  const weak = gs.weakest ? t('en zayıf: {f}', 'weakest: {f}', { f: label(gs.weakest.field) })
    : gs.score === null ? gs.fields.slice(0, 2).map((fx) => { const s = M.valueText(fx.field, totalOf(c, fx), c.currency); return `${label(fx.field)} ${isNear(x, g.section, fx.field.key, fx.value) ? M.near(s) : s}`; }).join(' · ') : '';
  const bar = gs.score === null ? null
    : el(`span.gov-bar.tone-${gs.tone}`, { 'aria-hidden': 'true' }, el('i', { style: { width: `${Math.max(4, Math.round(gs.score * 100))}%` } }));
  const miss = x.desk ? M.groupMissing(g, c.draft, { calc: c.ev ? c.ev.calc : null }) : { missing: [], derived: [] };
  const n = miss.missing.length;
  det.append(
    el('summary.gov-tile-sum', { dataset: { field: `gov.tile.${g.key}` } },
      govIcon(GROUP_ICON[g.key] || 'flag', 'gov-tile-ico'),
      el('span.gov-tile-name', {}, name),
      bar, toneNode(gs.tone),
      weak ? el('span.gov-tile-weak', {}, weak) : null,
      n ? el('span.gov-tile-miss', {}, t('Eksik: {n}', 'Missing: {n}', { n })) : null));
  const body = el('div.gov-tile-body', {}, ...gs.fields.map((fx) => meterRow(x, c, g.section, fx)));
  if (x.desk && g.key === 'people') body.append(el('div.gov-mrow.gov-mrow-wide', {}, el('span.gov-mrow-lab', {}, t('Nüfus yapısı', 'Population structure')), ageSplit(x)));
  if (x.desk && (n || miss.derived.length)) {
    const shown = x.s.missing.has(g.key);
    body.append(markLocal(el(`button.gov-chip.gov-missing${shown ? '.on' : ''}`, {
      type: 'button', dataset: { field: `gov.missing.${g.key}` }, 'aria-expanded': shown ? 'true' : 'false',
      onclick: () => {
        if (shown) x.s.missing.delete(g.key); else x.s.missing.add(g.key);
        x.s.focusHint = `gov.missing.${g.key}`;
        rerender();
      },
    }, n ? t('Eksik: {n}', 'Missing: {n}', { n }) : t('Hesaplananlar', 'Calculated'))));
    if (shown) {
      const age = SPLITS.age.keys;
      for (const k of miss.missing) if (!(g.key === 'people' && age.includes(k)) && govField(g.section, k)) body.append(missingRow(x, c, g.section, k));
      for (const d of miss.derived) if (!(g.key === 'people' && age.includes(d.key)) && govField(g.section, d.key)) body.append(missingRow(x, c, g.section, d.key, d.value));
    }
  }
  det.append(body);
  return det;
}

// "Boş gruplar" seridi (Kriz Masasi): hic dolu alani olmayan gruplar karo olarak cizilmez; cipe dokununca o grubun karosu eksik alanlari
// acik gelir
function emptyGroups(x, c, shownKeys) {
  const list = M.STATUS_GROUPS.filter((g) => !shownKeys.has(g.key)).map((g) => ({ g, n: M.groupMissing(g, c.draft, { calc: c.ev ? c.ev.calc : null }).missing.length })).filter((e) => e.n > 0);
  if (!list.length) return null;
  return el('div.gov-empty-groups', { role: 'group', 'aria-label': t('Boş gruplar', 'Empty groups') },
    el('span.gov-presets-lab', {}, t('Boş gruplar:', 'Empty groups:')),
    ...list.map(({ g, n }) => markLocal(el('button.gov-chip.gov-missing', {
      type: 'button', dataset: { field: `gov.missing.${g.key}` }, 'aria-expanded': 'false',
      onclick: () => {
        x.s.missing.add(g.key);
        x.s.openParts.set(`tile.${g.key}`, true);
        if (g.key === 'debt') x.s.openParts.set('fold.debt', true);
        x.s.focusHint = `gov.tile.${g.key}`;
        rerender();
      },
    }, t('{g} · Eksik: {n}', '{g} · Missing: {n}', { g: g.label, n })))));
}

// Haber bandi: son etki bildirimleri ve son 3 olay manset dilinde
function newsBand(x) {
  const events = Array.isArray(x.card.events) ? x.card.events.slice(-3).reverse() : [];
  const notes = ecoNews(x.owner, 2);
  if (!events.length && !notes.length) return null;
  return el('section.gov-news', {},
    el('h5.gov-block-title', {}, govIcon('news'), el('span', {}, t('Haberler', 'Headlines'))),
    el('ul.gov-news-list', {},
      ...notes.map((n) => el('li.gov-news-item.eco', {}, el('span.gov-news-text', {}, n))),
      ...events.map((ev) => el('li.gov-news-item', {},
        ev.date ? el('span.gov-news-date', {}, formatGameDate(ev.date) || ev.date) : null,
        el('span.gov-news-text', {}, t(...eventPair(ev)))))));
}

// "Tüm veriler": eski sekmeler (gelmeyen bolumun sekmesi yok). more: Kriz Masasinin "..." menusu (Excel'den al, kasa defteri).
function allData(x, more = null) {
  const keys = (x.tabs || []).filter((k) => k !== 'summary');
  if (!keys.length && !more) return null;
  return el('nav.gov-all', { 'aria-label': t('Tüm veriler', 'All data') },
    el('h5.gov-block-title', {}, t('Tüm veriler', 'All data')),
    el('div.gov-all-links', {}, ...keys.map((k) => markLocal(el('button.btn.sm.gov-all-link', {
      type: 'button', dataset: { field: `gov.tab.${k}` }, onclick: () => selectTab(k, { keepFocus: true }),
    }, M.TABS.find((z) => z.key === k).label))), more));
}

// Uyari karoyu acar ve odaklar; tesis uyarisi haritada gosterir (pencere kapanir)
function openTile(x, group) {
  const s = x.s;
  s.openParts.set(`tile.${group}`, true);
  if (group === 'debt') s.openParts.set('fold.debt', true);
  s.part = `tile.${group}`;
  s.focusHint = `gov.tile.${group}`;
  rerender();
}

// Ic borcu yayimlanmayan ulkede borc oraninin neyi saydigi (SPEC-v46 1: oyunda alinan borc baslangictan beri toplanir)
function debtKnown(x, ev) {
  const v = ev && num(ev.calc.sinceStart) ? M.moneyText(ev.calc.sinceStart, x.unit) : '';
  const since = v ? t('başından beri alınan {v}', '{v} borrowed since the start', { v: M.isRough(x.card, x.desk) ? M.near(v) : v }) : '';
  if ((x.card.loans || []).length) return since ? t('dış borç ve {s}', 'external debt and {s}', { s: since }) : t('yalnız dış borç biliniyor', 'only external debt is known');
  return since ? t('yalnız {s}', 'only {s}', { s: since }) : t('yalnız eksi kasa biliniyor', 'only the overdraft is known');
}

const DIAL_ORDER = ['budget', 'stability', 'war', 'gdp', 'unemployment', 'inflation', 'debtRatio', 'fx'];
// SPEC-v43 4.2: gercek veriyle kurulan ulkede bos manset kadrani: "Resmi değeri yok", tek dokunusla oyun degeri ya da elle giris. Oteki kartta
// (yeni devlet de) yalniz kasa
function emptyDials(x, card) {
  const canFill = !!LZ.RE.realOf(x.owner);
  return LZ.RE.EMPTY_DIALS.filter(([id]) => x.card.real || id === 'econ.budget').filter(([id]) => { const [s, k] = id.split('.'); const v = isObj(card[s]) ? card[s][k] : undefined; return v === undefined || v === ''; }).map((d) => {
    const [s, k] = d[0].split('.');
    const f = govField(s, k);
    const key = `dial:${d[0]}`;
    const field = `gov.edit.${d[0]}`;
    const box = x.s.editing !== key ? null : f.type !== 'level' ? exactBox(x, s, f, 'dial')
      : el('div.gov-presets', { role: 'group', 'aria-label': d[2] }, ...LEVELS.map((l) => markWrite(el('button.gov-chip', { type: 'button', dataset: { field: `gov.${d[0]}.${l.key}` }, onclick: () => { x.s.editing = ''; pickValue(x, s, k, l.key, `gov.step.${d[0]}.up`); } }, label(l)))));
    const open = () => { x.s.editing = key; x.s.focusHint = f.type === 'level' ? `gov.${d[0]}.${LEVELS[0].key}` : exactField('dial', d[0]); rerender(); };
    return LZ.RE.emptyDial(x.owner, d, { canFill, box, real: !!x.card.real, manual: markLocal(el('button.gov-chip', { type: 'button', dataset: { field }, 'aria-label': t('{f}: elle gir', '{f}: enter by hand', { f: d[2] }), onclick: open },
      f.type === 'level' ? t('Derece seç', 'Pick a level') : t('Elle gir', 'Enter'))) });
  });
}

// Aylik gelir ve gider dokumunu masa ve ulkenin kendi delegasyonu okur
const seesNet = (x) => x.desk || (!!x.card && num(x.card.updatedAt));

function statusScreen(x) {
  if (!x.card) return x.desk ? quickStart(x) : [];
  const raw = draftCard(x);
  const view = x.desk ? M.cardView(raw, { state: x.st, owner: x.owner, desk: true }) : x.view;
  const sum = M.summaryOf(raw, { state: x.st, owner: x.owner, gameDate: x.gameDate, desk: x.desk });
  // SPEC-v39 4.1: bagli ekonomi (Kriz Masasinda taslak karttan; oteki izleyicide yalniz borc kimlikleri ve gostergeler)
  const ev = econOf(x, raw);
  x.ev = ev;
  const own = isRaw(x, raw);
  const card = ev && own ? linkedCard(ev) : (view.card || raw);
  const unit = x.unit;
  if (sum) {
    sum.currency = unit;
    if (ev && own) {
      const e = isObj(card.econ) ? card.econ : {};
      sum.inflation = e.inflation;
      sum.unemploymentRate = computed(card).unemploymentRate;
      sum.monthly = M.netNow(ev.money, e.budget);
    } else if (ev && num(sum.monthly)) sum.monthly = M.netNow(ev.money, sum.budget); // delegasyon: dis borc faizi de aylik nete girer (4.5)
  }
  const c = { currency: unit, explain: view.explain || {}, prev: isObj(x.card.prev) ? x.card.prev : null, draft: raw, ev, why: whyOf(x, ev) };
  const head = statusHead(x.owner, x.card, x.desk, { withDelegation: !x.desk || !LZ });
  // SPEC-v42 1.6: ayni olay penceresi, bu ulke secili (haritada gizli ulkeye olay islemez)
  if (x.desk && LZ && !offMap(store.raw, x.owner)) head.append(markWrite(el('button.btn.sm.cr-start', { type: 'button', dataset: { field: 'gov.crisis' }, onclick: () => LZ.CR.openCrisisDialog({ owner: x.owner }) }, govIcon('alert'), t('Olay başlat', 'Start an event'))));
  const out = [head];
  if (x.desk && LZ) out.push(LZ.GP.playerLine({ owner: x.owner, names: namesOf(x.owner), s: x.s.player, onChange: () => rerender(), onPick: (id) => pickPlayer(x, id) }));
  const netAt = out.length; // delegenin ilk aradigi para (gelen, giden, kalan) burada: kadranlarin ve uyarilarin altinda ilk ekrana girmiyordu
  const trend = LZ ? LZ.TR.trendOf({ owner: x.owner, raw: x.card, card, gameDate: x.gameDate, desk: x.desk, onLoad: rerenderSoon }) : null; // SPEC-v44 3.1
  // manset kadranlari (SPEC-v39 7.2: + Borç / GSYİH ve Kur); Kriz Masasinda adimlayici, dokumu olan degerde "Neden?"
  const dials = M.headlineDials(card, sum, c.explain, { netLabel: M.NET_LABEL(x.desk, true), calc: ev ? ev.calc : null, fx: fxDialOf(x), dated: !!x.gameDate }).map((d) => {
    const f = d.fieldKey ? govField(d.section, d.fieldKey) : null;
    const at = f ? { section: d.section, key: d.fieldKey, now: trendBase(x, d.section, d.fieldKey, d.value), shown: d.value, rough: !!d.rough } : null;
    const tr = f ? M.trendOf(c.prev, d.section, d.fieldKey, at.now) : null;
    const base = x.desk && f ? sectionDraft(x, d.section)[d.fieldKey] : undefined;
    const why = whyBtn(x, c, f ? `${d.section}.${d.fieldKey}` : DIAL_NODE[d.key] || '', d.label);
    const extra = d.key === 'fx' && x.desk ? fxDialLink(x) : null;
    // toplam borcu yayimlanmayan ulkede oran yalniz dis borctur: "iyi" denmez
    // (dis borcu da yoksa yalniz eksi kasadir)
    if (d.key === 'debtRatio' && x.card.real && !num((card.econ || {}).debt)) Object.assign(d, { tone: d.tone === 'good' ? 'neutral' : d.tone,
      sub: { text: debtKnown(x, ev), dir: null } });
    return dialNode(d, { trend: trendNode(f, tr, c.currency, at), trendText: trendLabel(f, tr, c.currency, at), controls: f ? stepControls(x, d.section, d.fieldKey, d.type, base, d.label, 'dial') : null, extra, why, src: srcTag(x.card, d),
      spark: LZ ? LZ.TR.trendSpark(trend, d.key, { owner: ownerName(x.owner), unit, rough: M.isRough(x.card, x.desk) }) : null });
  });
  if (x.desk && LZ) {
    dials.push(...emptyDials(x, card));
    dials.sort((a, b) => DIAL_ORDER.indexOf(a.dataset.stat) - DIAL_ORDER.indexOf(b.dataset.stat)); // bos kadran kendi yerinde
  }
  out.push(dialGrid(dials));
  if (!dials.length && x.desk) {
    out.push(note(t('Henüz manşet değeri yok: kasa, istikrar ya da GSYİH "Tüm veriler" altında girilir.',
      'No headline value yet: enter the treasury, stability or GDP under "All data".')));
  }
  let menu = [];
  if (x.desk) {
    const tp = treasuryParts(x, sum);
    out.push(...tp.shown);
    menu = tp.menu;
  }
  if (LZ) out.push(LZ.RE.realStrip({ owner: x.owner, card: x.card, desk: x.desk, fx: fxNow() }));
  // v41 birlesik: uyari, isgal ve abluka, siyasi sarsinti, multeci tek sarilan siradadir (her biri ayri tam satir degil)
  const now = [];
  if (LZ) now.push(LZ.CR.crisisStrip(x.owner));
  now.push(warningList(M.statusWarnings(card, sum, x.inf, { visible: !x.desk, calc: ev ? ev.calc : null, fxNote: x.desk ? fxNoteOf(x) : null }), {
    onGroup: (g) => openTile(x, g),
    onItem: (id) => { closeGovDialog(); focusItem(id); },
  }));
  now.push(siegeStrip({ owner: x.owner, rows: x.facilities, desk: x.desk, onShow: (id) => { closeGovDialog(); focusItem(id); },
    write: (id, state) => { const it = store.rawItem(id); x.s.focusHint = `gov.siege.${id}`; if (it) op('item:update', { id, patch: { economy: { ...it.economy, state } } }).catch((e) => toast(errorMessage(e), 'error')); } }));
  now.push(heldStrip({ owner: x.owner, card: raw, desk: x.desk, onShow: (code) => { closeGovDialog(); showProvince(code); } })); // SPEC-v46 2
  // SPEC-v41: siyasi sarsinti ve barindirilan multeci (masa ve delegasyon)
  if (LZ && ev) {
    now.push(LZ.PL.crisisLine(ev.calc, { date: x.gameDate, icon: govIcon, why: whyBtn(x, c, 'shocks.crisis', t('Siyasi sarsıntı', 'Political turmoil')) }));
    now.push(LZ.PL.guestsLine(ev.calc, isObj(card.econ) ? card.econ.population : null, { icon: govIcon }));
  }
  if (now.some(Boolean)) out.push(el('div.gov-now', {}, ...now));
  // SPEC-v44 3.3: telefonda ikincil bolumler kapali satirdir; ekran en cok uc boy
  const small = onPhone() && !!LZ;
  if (!small) out.push(lastSummary(x));
  // SPEC-v39 7.2: vergi ve harcama, aylik net dokumu, bagli ekonomi kapaliysa seridi; seyrek kullanilan kaldiraclar, borc panosu ve baglar
  // ozeti yazan kapali bolumlerdir (v41 birlesik: hepsi acikken ekran uc kat uzuyordu)
  const policy = !x.desk || x.card.model || policyDraft(x.owner, x.card) ? policyNode(x, ev, raw, c) : null; // bagli ekonomi kapaliyken kollarin etkisi yok
  const blank = !!(ev && ev.money && ev.money.owed) || (x.desk || x.card.model ? M.cashInDebt(x.card) : blankCash(x.card)); // delegeye model gitmez
  const net = ev && seesNet(x) ? netBar(ev, unit, M.NET_LABEL(x.desk, true), { blank, x }) : null;
  if (seesNet(x) && ev && !num(x.card.baseIncome) && !num(x.card.baseExpense)) out.push(note(t('Bu ülkenin aylık geliri ve gideri girilmedi: yalnız bilinen kalemler yazar.', 'The monthly income and spending of this country have not been entered: only the known items are shown.'), 'gov-note gov-nobudget'));
  const money = x.desk && LZ ? moneyRow(x, raw) : null;
  if (!small) out.push(...(x.desk ? [policy, net, money] : [policy]));
  if (!small && !x.desk && net) out.splice(netAt, 0, net);
  if (x.desk && LZ) out.push(modelStrip(x, ev, raw));
  if (x.desk) out.push(landStrip({ owner: x.owner, card: x.card, before: settleGovWrites }));
  // SPEC-v39 7.2: Kriz Masasinin istedigi bos grup da karo olarak (eksik alanlari acik) cizilir
  const empty = (g) => ({ group: g, fields: [], score: null, tone: 'neutral', weakest: null });
  const states = M.STATUS_GROUPS.map((g) => M.groupStatus(g, isObj(card[g.section]) ? card[g.section] : {}) || (x.desk && x.s.missing.has(g.key) ? empty(g) : null)).filter(Boolean);
  // borc alanlari (tavan, yillik vade) "Borç" bolumunun icinde: ekranda iki "Borç" baslikli yer olmasin
  const debtState = LZ && ev ? states.find((gs) => gs.group.key === 'debt') : null;
  const debtTile = debtState ? tileNode(x, c, debtState, t('Borç tavanı ve yıllık vade', 'Debt limit and yearly due')) : null;
  if (LZ) {
    const fold = (key, title, icon, node, hint, open = false) => ([node].flat().some(Boolean) ? partBlock(x, `fold.${key}`, title, node, { icon, hint, open }) : null);
    const world = x.desk && x.evIn && x.evIn.world ? x.evIn.world : {};
    const netFold = small ? fold('net', M.NET_LABEL(x.desk, true), 'coin', [net, money], net ? M.signedMoney(M.netLeft(ev.money, (card.econ || {}).budget, blank), unit) || M.signedText(0, unit) : '', !x.desk) : null;
    if (netFold && !x.desk) out.splice(netAt, 0, el('div.gov-folds', {}, netFold));
    const folds = [
      ...(small ? [
        x.desk ? netFold : null,
        fold('policy', t('Vergi ve harcama', 'Taxes and spending'), 'chart', policy, LZ.PL.policyHint(raw)),
        fold('last', t('Son tarih ilerlemesi', 'Last date step'), 'news', lastSummary(x)),
      ] : []),
      x.desk && ev ? fold('levers', t('Faiz, gümrük, ücret ve kur', 'Interest, tariffs, wages and exchange rate'), 'percent', leverStrip(x, ev, raw, c), leverHint(ev, raw)) : null,
      ev ? fold('debt', t('Borç', 'Debt'), 'debt', [debtBoardOf(x, raw, ev, unit), debtTile], LZ.LN.debtHint(raw, ev, unit, M.isRough(raw, x.desk))) : null,
      fold('ties', t('Yaptırım ve anlaşmalar', 'Sanctions and agreements'), 'trade', LZ.TI.tiesSection({ owner: x.owner, desk: x.desk, shift: world.ties || null, impact: num(world.impact) ? world.impact : null }),
        LZ.TI.tieHint(x.owner), x.desk && LZ.TI.tieSuggestions(x.owner).length > 0),
    ].filter(Boolean);
    if (folds.length) out.push(el('div.gov-folds', {}, ...folds));
  }
  const tiles = states.filter((gs) => gs !== debtState).map((gs) => tileNode(x, c, gs));
  if (tiles.length) out.push(el('div.gov-tiles', {}, ...tiles));
  if (x.desk) out.push(emptyGroups(x, c, new Set(states.map((gs) => gs.group.key))));
  out.push(newsBand(x));
  // Etkileyenler: tiklayinca pencere kapanir, harita ikona gider. "Hepsi": tabloyu goren izleyici "Tesisler ve etkiler"e gider;
  // Ekonomi sekmesi olmayan izleyicide liste yerinde uzar
  const toTable = (x.tabs || []).includes('econ') ? () => selectTab('treasury') : null;
  const inf = influencerList(x.inf, { max: 5, currency: unit, title: t('Etkileyenler', 'Affecting this country'), onAll: toTable, onShow: () => closeGovDialog() });
  if (inf) out.push(inf);
  else if (x.desk) out.push(note(t('Henüz bu ülkeye bağlı tesis yok. Haritadaki bir ikonu seçip "Ülkeye etkisi" bölümünden bağlayabilirsiniz.',
    'No facility is linked to this country yet. Select an icon on the map and link it in its "Effect on a country" section.')));
  if (!x.desk && x.card.notes) out.push(el('p.gov-notes.gov-pre', {}, x.card.notes));
  if (x.desk) {
    const ledger = markLocal(el('button.btn.sm', {
      type: 'button', dataset: { field: 'gov.ledgerOpen' },
      onclick: () => { x.s.openParts.set('ledger', true); x.s.active = 'econ'; x.s.part = 'ledger'; rerender(); },
    }, t('Kasa defteri', 'Treasury ledger')));
    out.push(allData(x, moreMenu('gov.more', [...menu, ledger, importButton(x), x.card.real && LZ && LZ.RE.realOf(x.owner) ? LZ.RE.switchButton([x.owner], t('Gerçek verileri yeniden yükle…', 'Load the real data again…')) : null, modelRebaseButton(x), modelOffButton(x)])));
  } else {
    out.push(allData(x));
  }
  return out;
}

// ---------------------------------------------------------------- bagli ekonomi gorunumu (SPEC-v39 4, 5, 6, 7.2)

// econView: Kriz Masasinda taslak kart, tesis etkileri ve bag paylari; oteki izleyicide sunucunun etkin karti uzerinde yalniz borc
// kimlikleri (B1, B2), turetilmis alanlar ve hesaplanan gostergeler (model gelmez). Moduller yuklenmediyse null (v38 gorunumu).
function econOf(x, raw) {
  if (!LZ || !isObj(raw)) return null;
  try {
    if (isRaw(x, raw)) return withHeld(LZ.L.econView({ ...raw, id: x.owner }, deskCtx(x, raw)), x.evIn.world, null);
    const { model: _m, why: _w, money, calc, ...plain } = raw; // eslint-disable-line no-unused-vars
    const nets = (x.facilities || []).filter((f) => f.numbers && num(f.net)).map((f) => f.net);
    const ev = LZ.L.econView({ ...plain, id: x.owner }, { fx: fxNow(), gameDate: x.gameDate, contribs: [], facilityNets: nets });
    // delegasyon: sunucunun bagli ekonomiyle hesapladigi aylik net dokumu ve gostergeler (SPEC-v39 9; model delegeye gitmez)
    if (isObj(money) && num(money.monthly) && isObj(money.parts)) ev.money = money;
    if (isObj(calc)) ev.calc = { ...ev.calc, ...calc };
    return withHeld(ev, null, raw);
  } catch (e) {
    console.error('[gov] bagli ekonomi hesaplanamadi', e);
    return null;
  }
}

// Ham kart: Kriz Masasi; kayit noktasi onizlemesinde de kart modeli tasir (delegenin kopyasinda model hic yoktur)
const isRaw = (x, raw) => x.desk || (isObj(raw) && isObj(raw.model));

// Kriz Masasinin gorunum baglami: tesis etkileri ve netleri cizim basina bir kez bulunur (kaldirac onizlemeleri ayni girdiyi kullanir)
function deskCtx(x, raw) {
  if (!x.evIn) x.evIn = LZ.L.viewInputs({ ...raw, id: x.owner }, { state: x.st });
  return { fx: fxNow(), gameDate: x.gameDate, contribs: x.evIn.contribs, facilityNets: x.evIn.facilityNets, world: x.evIn.world };
}

// Gosterilen etkin kart: turetilmis (H) alanlar karoya dolu deger olarak girmez (Eksik listesinde "hesaplanan" rozetiyle durur)
const linkedCard = (ev) => M.withoutDerived(ev);

// Neden? dokumu: Kriz Masasinda econView'un why'i; delegasyonda sunucunun gonderdigi why (v36 eff kalibi); oteki izleyicide yok
function whyOf(x, ev) {
  if (x.desk) return ev && isObj(ev.why) ? ev.why : {};
  return x.card && isObj(x.card.why) ? x.card.why : {};
}

// Bagli ekonominin gorundugu kart: Kriz Masasinda modeli acik kart, delegasyonda sunucunun dokumunu tasiyan kart
// Alani olmayan (hesaplanan) kadranlarin dugumu
const DIAL_NODE = Object.freeze({ war: 'calc.warFatigue', unemployment: 'calc.unemploymentRate', debtRatio: 'calc.debtRatio', fx: 'fx' });
const isLinked = (x) => (x.desk ? !!(x.card && x.card.model) : !!(x.card && isObj(x.card.why)));

// "(?)" dugmesi: dokumu olan degerde ve (bagli ekonomi acikken) baska degerleri etkileyen ya da onlardan etkilenen her alanda
function whyBtn(x, c, key, name) {
  if (!LZ || !c.why) return null;
  if (!isObj(c.why[key])) {
    if (!isLinked(x) || !whyPage(x, c, key)) return null;
    const a = LZ.W.affectsOf(key);
    if (!a.to.length && !a.from.length) return null;
  }
  return LZ.W.whyButton(key, name, () => openWhyFor(x, c, key));
}

// Yuzde olarak yazilan hesaplanan gostergeler (oteki calc.* degerleri kartin parasinda tutardir)
const CALC_SCORE = new Set(['warFatigue', 'crisis']); // SPEC-v41: 0-100 puan
const CALC_PCT = new Set(['unemploymentRate', 'debtRatio', 'debtLimitUse', 'interestToIncome', 'realRate', 'foreignShare']);

// SPEC-v43 3: borcun kendi ortalama faiziyle baslayan ulke (model delegasyona gitmez: orada kaynaktan)
const ownRateOf = (x) => (x.card && x.card.model ? num((x.card.model.anc || {}).dr) : !!M.realSource(x.card, 'econ.debt'));

// Bir dugumun Neden? sayfasinin verisi (gov-why.js openWhy pageOf): kart alani, hesaplanan gosterge, aylik net kalemi, kur, borc
// kalemleri, fiyat endeksi, taban gelir ve gider. Gosterilecek degeri yoksa null (adi duz yazi kalir).
function whyPage(x, c, key) {
  const name = LZ.W.nodeName(key);
  if (!name || !key) return null;
  const ev = c.ev;
  const cur = c.currency;
  // kasa ve aylik net: ekrandaki dokum cubuguyla ayni kalemler (ayni goz kurali: Kriz Masasi ve delegasyon)
  const net = (key === 'econ.budget' || key === 'money.monthly') && ev && isObj(ev.money) && num(ev.money.monthly) && seesNet(x)
    ? { monthly: M.netNow(ev.money, isObj(ev.card.econ) ? ev.card.econ.budget : null), ...M.netParts(ev.money.parts) } : null;
  const pg = (o) => ({ name, currency: cur, row: null, shown: '', net, start: LZ.RE.sourceText(x.card, key), ownRate: ownRateOf(x), loadBy: (ev && isObj(ev.calc) && ev.calc.loadBy) || '', ...o });
  if (c.why && isObj(c.why[key])) return pg({ row: c.why[key], eqWhy: ev && ev.eqWhy ? ev.eqWhy[key] : null, eq: ev && ev.eq ? ev.eq[key] : null });
  const [sec, k] = key.split('.');
  if (key === 'fx') {
    const d = fxDialOf(x);
    return d && num(d.perUsd) ? pg({ shown: M.pairText(d.perUsd, d.sym) }) : null;
  }
  const listKey = ['relations', 'regions', 'security'].find((l) => key === l || key.startsWith(`${l}.`));
  if (listKey) {
    const n = x.card && Array.isArray(x.card[listKey]) ? x.card[listKey].length : 0;
    return n ? pg({ shown: t('{n} satırın ortalaması', n === 1 ? '1 row' : 'average of {n} rows', { n }) }) : null;
  }
  if (key === 'loans') {
    const n = x.card && Array.isArray(x.card.loans) ? x.card.loans.length : 0;
    return n ? pg({ shown: t('{n} kalem', n === 1 ? '1 item' : '{n} items', { n }) }) : null;
  }
  if (key === 'model.price') {
    const p = x.desk && x.card && isObj(x.card.model) ? x.card.model.price : null;
    return num(p) ? pg({ shown: `x${M.rateNumText(p)}` }) : null;
  }
  if (key === 'baseIncome' || key === 'baseExpense') {
    const v = x.card ? x.card[key] : null;
    return num(v) ? pg({ shown: `${M.moneyText(v, cur)} ${M.valueSuffix('top', key)}` }) : null;
  }
  if (sec === 'money') {
    const m = ev && isObj(ev.money) ? ev.money : null;
    const v = m ? (k === 'monthly' ? M.netNow(m, isObj(ev.card.econ) ? ev.card.econ.budget : null) : isObj(m.parts) ? m.parts[k] : null) : null;
    return num(v) ? pg({ shown: t('{v} /ay', '{v} /mo', { v: M.moneyText(v, cur) }) }) : null;
  }
  // SPEC-v41: vergi ve harcama basamagi, siyasi sarsinti (0-100 puan)
  if (sec === 'policy') return pg({ shown: LZ.PL.POLICY_NAMES[LZ.PL.policyStep(x.desk ? draftCard(x) : x.card, k)] });
  if (sec === 'shocks' || key === 'calc.crisis' || key === 'calc.warFatigue') {
    const v = ev && isObj(ev.calc) ? ev.calc[sec === 'calc' ? k : k === 'war' ? 'warFatigue' : k] : null;
    return num(v) ? pg({ shown: `${Math.round(v)} / 100` }) : null;
  }
  if (sec === 'calc') {
    const v = ev && isObj(ev.calc) ? ev.calc[k] : null;
    if (!num(v)) return null;
    if (CALC_SCORE.has(k)) return pg({ shown: `${Math.round(v)} / 100` });
    return pg({ shown: CALC_PCT.has(k) ? M.percentText(v) : k === 'purchasingPower' ? M.percentText(v * 100) : M.moneyText(v, cur) });
  }
  const card = x.desk && ev && isObj(ev.card) ? ev.card : x.card;
  const v = card && isObj(card[sec]) ? card[sec][k] : undefined;
  if (!govField(sec, k) || !(num(v) || isLevel(v))) return null;
  return pg({ row: { base: v, fac: 0, links: [], value: v }, eqWhy: ev && ev.eqWhy ? ev.eqWhy[key] : null, eq: ev && ev.eq ? ev.eq[key] : null });
}

// effects: { title, fx } bir kaldirac adiminin butun sonuclari (onizlemedeki "ve n değer daha")
function openWhyFor(x, c, key, effects = null) {
  return LZ.W.openWhy({
    key, pageOf: (k) => whyPage(x, c, k), effects, desk: x.desk, modelOn: !!(x.desk && x.card && x.card.model),
    onPin: (on, k) => modelOp(x.owner, on ? 'pin' : 'unpin', k),
    onRebase: () => modelOp(x.owner, 'rebase'),
  });
}

// Bagli ekonomi islemi (gov:model): on | off | rebase | pin | unpin. Bekleyen alan yazimlari once gider.
async function modelOp(owner, action, key = '') {
  try {
    await queue.settleAll();
    await op('gov:model', { id: owner, action, ...(key ? { key } : {}) });
    const msg = {
      on: t('Bağlı ekonomi açıldı. Ctrl+Z geri alır.', 'The linked economy is on. Ctrl+Z undoes it.'),
      off: t('Bağlı ekonomi kapandı: bağ payları kalktı, tutarlar bugünkü fiyatlarla kaldı. Ctrl+Z geri alır.', 'The linked economy is off: link effects are gone, amounts stay at current prices. Ctrl+Z undoes it.'),
      rebase: t('Yeni denge: ekrandaki değerler artık taban. Ctrl+Z geri alır.', 'New balance: the shown values are now the baseline. Ctrl+Z undoes it.'),
      pin: t('Sabitlendi: bağ payları bu değere uygulanmıyor.', 'Pinned: link effects no longer apply to this value.'),
      unpin: t('Sabitleme kaldırıldı.', 'Unpinned.'),
    }[action];
    if (msg) toast(msg, 'ok');
    return true;
  } catch (e) {
    toast(errorMessage(e), 'error', 6000);
    return false;
  }
}

// Kur kadrani: kartin parasi kod (USD degil) ise { code, perUsd, was, auto, sym }; yoksa null
function fxDialOf(x) {
  if (!LZ || !x.card) return null;
  const fx = fxNow();
  const info = LZ.F.currencyInfo(x.card, fx);
  if (info.kind !== 'iso' && info.kind !== 'custom') return null;
  const e = isObj(fx) && isObj(fx.rates) && isObj(fx.rates[info.code]) ? fx.rates[info.code] : null;
  const old = M.staleDrift(e, gameDateNow());
  return { code: info.code, perUsd: info.perUsd, was: e && !old && num(e.was) ? e.was : null, drift: !!(e && e.drift), sym: x.unit || info.code };
}

// Kriz Masasina kur uyarisi: kuru olmayan kod. Eski serbest ad uyari degildir (v38 kartinin olagan hali): "Tüm veriler"deki para
// satiri "listeden seç" cipini, borc panosu "önce para birimini seçin" notunu gosterir.
function fxNoteOf(x) {
  if (!LZ || !x.card) return null;
  const info = LZ.F.currencyInfo(x.card, fxNow());
  if ((info.kind === 'iso' || info.kind === 'custom') && info.code !== 'USD' && info.perUsd === null) return { kind: 'noRate', code: info.code };
  return null;
}

function fxDialLink(x) {
  const code = LZ ? LZ.F.cardCurrencyCode(x.card, fxNow()) : null;
  if (!code) return null;
  return markLocal(el('button.btn.sm.gov-fx-link', { type: 'button', dataset: { field: 'gov.fx.board' }, onclick: () => openFx(code) }, t('Kurlar', 'Rates')));
}

// SPEC-v39 6.2: son tarih ilerlemesinin ozeti (model.last; delegasyonda sunucunun gonderdigi last): "GSYİH 1,2 Tn -> 1,21 Tn"
function lastSummary(x) {
  const last = x.desk ? (x.card && isObj(x.card.model) ? x.card.model.last : null) : (x.card ? x.card.last : null);
  if (!isObj(last) || !isObj(last.d) || !Object.keys(last.d).length) return null;
  // nufusla birlikte ayni oranda buyuyen kisi sayilari (is gucu, calisan...) tekrar edilmez
  const scaled = isObj(last.d) && last.d['econ.population'] ? new Set(['econ.laborForce', 'econ.employed', 'econ.unemployed', 'econ.subsistence', 'econ.dependents']) : new Set();
  const items = Object.entries(last.d).filter(([k]) => !scaled.has(k)).slice(0, 12).map(([k, pair]) => {
    const [sec, key] = k.split('.');
    const f = govField(sec, key);
    const [a, b] = Array.isArray(pair) ? pair : [];
    return el('li', {}, M.stepText(f, f ? label(f) : k, a, b, x.unit, isObj(x.card[sec]) ? x.card[sec][key] : undefined));
  });
  const d = last.date ? formatGameDate(last.date) || last.date : '';
  return el('section.gov-last', { 'aria-label': t('Son tarih ilerlemesi', 'Last date step') },
    el('h5.gov-block-title', {}, d ? t('Son tarih ilerlemesi ({d})', 'Last date step ({d})', { d }) : t('Son tarih ilerlemesi', 'Last date step')),
    el('ul.gov-last-list', {}, ...items));
}

// ---------------------------------------------------------------- kaldirac seridi (SPEC-v39 7.2, 6.5)

// Kaldiraclar: faiz, gumruk, ucretler (adimlayici), kur (sok cipleri). Borc alma "Borç" bolumundedir. Her adimin etkisi tiklamadan once yazilir: yamali kartla
// econView farki, en etkili uc sonuc once ("Faiz +0,25 puan: enflasyon -0,06 puan, ... ve 2 değer daha; ay başında: istikrar iner").
// "ve n değer daha" o kaldiracin Neden? sayfasini butun sonuclariyla acar. Kart doluysa; deger girilmemis kaldirac cizilmez.
const LEVERS = Object.freeze(['interestRate', 'tariff', 'minWage', 'avgWage']);
export const FX_SHOCKS = Object.freeze([-20, -10, -5, 5, 10]);

// Sonucsuz adimin metni: motorun tablolarinda hic bagi yoksa gercekten hicbir sey degismez; bagi var ama bu adim bir sey oynatmadiysa
// (sinirda, sabitlenmis, veri eksik ya da bagli ekonomi kapali) bunu soyler
function noEffectText(x, key) {
  if (!isLinked(x)) return t('bağlı ekonomi kapalı, başka değer değişmez', 'the linked economy is off, nothing else changes');
  return LZ.W.affectsOf(key).to.length ? t('bu adımda görünür bir değişiklik yok', 'no visible change from this step') : t('başka değer değişmez', 'nothing else changes');
}

// SPEC-v44 3.3 (D-17): telefonda etki uc kucuk okla yazilir ("aylık net ▲ · büyüme ▼"); dokununca sayilar ve nedenleri acilir
const onPhone = () => typeof matchMedia === 'function' && matchMedia('(max-width: 720px)').matches;
function effectArrows(x, c, key, field, head, fxd) {
  const list = [...fxd.rows, ...fxd.month.filter((r) => r.dir)].slice(0, 3);
  const full = `${head}: ${M.effectsText(fxd).text || noEffectText(x, key)}`;
  return markLocal(el('button.gov-fx-arrows', { type: 'button', dataset: { field }, 'aria-label': full, title: full, onclick: () => openWhyFor(x, c, key, { title: head, fx: fxd }) },
    el('b', {}, head), list.length ? list.map((r) => el('span.gov-fx-arrow', {}, r.name, ' ', arrowNode(r.dir > 0 ? 'up' : 'down'))) : el('span', {}, noEffectText(x, key))));
}

// Onizleme satiri: metin ve (yazilmayan sonuc varsa) "ve n değer daha" dugmesi. head: "Faiz oranı +0,25 puan"
function leverPreview(x, c, key, field, head, fxd, lead = '') {
  if (onPhone()) return effectArrows(x, c, key, `${field}.more`, head, fxd);
  const e = M.effectsText(fxd, { withMore: false });
  const month = fxd.month.length ? M.effectsText({ rows: [], month: fxd.month, other: false }).text : '';
  const now = M.effectsText({ ...fxd, month: [] }, { withMore: false }).text;
  return el('span.gov-lever-prev', {}, `${lead}${head}: `, e.text ? now : noEffectText(x, key),
    e.more ? [' ', markLocal(el('button.gov-why-link', {
      type: 'button', dataset: { field: `${field}.more` }, title: t('Bütün sonuçları göster', 'Show every result'), onclick: () => openWhyFor(x, c, key, { title: head, fx: fxd }),
    }, M.moreText(e.more)))] : null,
    month ? `${now ? '; ' : ''}${month}` : null);
}

function leverStrip(x, ev, raw, c) {
  const econ = isObj(raw.econ) ? raw.econ : {};
  const unit = x.unit;
  const rows = [];
  const viewWith = (patchCard, fx = fxNow()) => LZ.L.econView({ ...patchCard, id: x.owner }, { ...deskCtx(x, raw), fx });
  for (const key of LEVERS) {
    const v = econ[key];
    if (!num(v)) continue;
    const f = govField('econ', key);
    const id = `econ.${key}`;
    const name = label(f);
    const range = M.stepRange('econ', key, raw);
    const preview = (dir) => {
      const n = M.stepValue(f.type, v, dir, range);
      if (n === undefined) return null;
      const head = `${name} ${M.deltaText('econ', key, v, n)}`;
      const fxd = M.viewEffects(ev, viewWith({ ...raw, econ: { ...econ, [key]: n } }), unit, { self: id });
      return { head, fx: fxd, tip: `${head}: ${M.effectsText(fxd).text || noEffectText(x, id)}` };
    };
    const up = preview(1);
    const down = preview(-1);
    // ekrandaki (etkin) deger: ucretler fiyatlarla endekslenir; taban yazilirsa ayni pencerede "Kasa ve butce" karosuyla celisirdi
    const eff = ev.card && isObj(ev.card.econ) && num(ev.card.econ[key]) ? ev.card.econ[key] : v;
    const shown = [M.valueText(f, eff, unit), M.valueSuffix('econ', key)].filter(Boolean).join(' ');
    const row = el('div.gov-lever', { dataset: { lever: key } },
      el('span.gov-lever-name', {}, name, whyBtn(x, c, id, name)),
      el('div.gov-steps', {},
        ST.stepButton({ field: `gov.lever.${key}.down`, dir: -1, name, disabled: !down, icon: minusIcon(), onStep: (o) => stepField(x, 'econ', key, f.type, -1, o.big, `gov.lever.${key}.down`) }),
        el('span.gov-lever-val', {}, shown),
        ST.stepButton({ field: `gov.lever.${key}.up`, dir: 1, name, disabled: !up, icon: plusIcon(), onStep: (o) => stepField(x, 'econ', key, f.type, 1, o.big, `gov.lever.${key}.up`) })),
      up || down ? leverPreview(x, c, id, `gov.lever.${key}`, (up || down).head, (up || down).fx) : null);
    rows.push(row);
    for (const [dir, p] of [['down', down], ['up', up]]) {
      const b = row.querySelector(`[data-field="gov.lever.${key}.${dir}"]`);
      if (b && p) b.title = p.tip;
    }
  }
  // kur soku: kartin parasi kod ve USD degilse (USD tabandir: soku yok)
  const fx = fxNow();
  const code = LZ.F.cardCurrencyCode(x.card, fx);
  if (code && code !== 'USD') {
    const name = t('Kur şoku', 'Currency shock');
    if (LZ.F.perUsd(fx, code) === null) {
      rows.push(el('div.gov-lever', { dataset: { lever: 'fx' } }, el('span.gov-lever-name', {}, t('Kur', 'Exchange rate')),
        el('span.gov-lever-prev', {}, t('{c} için kur yok', 'No rate for {c}', { c: code })),
        markLocal(el('button.btn.sm', { type: 'button', dataset: { field: 'gov.fx.set' }, onclick: () => openFx(code) }, t('kur belirle', 'set the rate')))));
    } else {
      const effect = (pct) => {
        const next = LZ.F.applyShock(fx, code, pct, x.gameDate);
        return next ? M.viewEffects(ev, viewWith(raw, next), unit) : { rows: [], month: [], other: false };
      };
      const pctLabel = (pct) => t('{s}%{v}', '{s}{v}%', { s: pct > 0 ? '+' : '-', v: Math.abs(pct) });
      const chips = FX_SHOCKS.map((pct) => {
        const lab = pctLabel(pct);
        const tip = `${code} ${lab}: ${M.effectsText(effect(pct)).text || noEffectText(x, 'fx')}`;
        return markWrite(el(`button.gov-chip.gov-shock${pct < 0 ? '.down' : '.up'}`, {
          type: 'button', dataset: { field: `gov.lever.fx.${pct}` }, title: tip, 'aria-label': tip, onclick: () => shockLever(code, pct),
        }, lab));
      });
      rows.push(el('div.gov-lever.gov-lever-fx', { dataset: { lever: 'fx' } },
        el('span.gov-lever-name', {}, name, whyBtn(x, c, 'fx', t('Kur', 'Exchange rate'))),
        el('div.gov-presets', { role: 'group', 'aria-label': name }, ...chips),
        leverPreview(x, c, 'fx', 'gov.lever.fx', `${code} ${pctLabel(FX_SHOCKS[1])}`, effect(FX_SHOCKS[1]), t('Şok ekonomiyi sarsar, etkisi 6 ayda yarıya iner. ', 'A shock shakes the economy; its effect halves in 6 months. ')),
        markLocal(el('button.btn.sm.ghost', { type: 'button', dataset: { field: 'gov.lever.fx.set' }, title: t('Kuru belirle: ekonomiyi sarsmadan kalibrasyon (kur tahtası)', 'Set the rate: calibration without shaking the economy (rate board)'), onclick: () => openFx(code) },
          t('Kuru belirle', 'Set the rate')))));
    }
  }
  return rows.length ? el('section.gov-levers', { 'aria-label': t('Kaldıraçlar', 'Levers') }, ...rows) : null;
}
// Kapali bolumun ozeti: "Faiz oranı %10 · Gümrük vergisi %8"
function leverHint(ev, raw) {
  const econ = { ...(isObj(raw.econ) ? raw.econ : {}), ...(ev.card && isObj(ev.card.econ) ? ev.card.econ : {}) };
  return LEVERS.slice(0, 2).filter((k) => num(econ[k])).map((k) => `${label(govField('econ', k))} ${M.percentText(econ[k])}`).join(' · ');
}

// Kur soku tiklamalari 600 ms birlestirilir (SPEC-v39 10): -%10 iki kez = tek fx:update (carpimla toplam)
const shockQ = new Map();
function shockLever(code, pct) {
  const q = shockQ.get(code) || { f: 1, timer: 0 };
  q.f *= 1 + pct / 100;
  clearTimeout(q.timer);
  q.timer = setTimeout(async () => {
    shockQ.delete(code);
    const total = Math.round((q.f - 1) * 1e6) / 1e4;
    if (!total) return;
    try {
      await op('fx:update', { shock: { code, pct: total } });
      toast(t('{c}: kur şoku {v}. Ctrl+Z geri alır.', '{c}: currency shock {v}. Ctrl+Z undoes it.', { c: code, v: `${total > 0 ? '+' : '-'}${M.percentText(Math.abs(total))}` }), 'ok');
    } catch (e) {
      toast(errorMessage(e), 'error', 6000);
    }
  }, DELAY_MS);
  shockQ.set(code, q);
}

// ---------------------------------------------------------------- aylik net dokum cubugu (SPEC-v39 4.5)

// Once uc buyuk sayi (gelen, giden, kalan), altinda nereden geldigi. blank: kasasi bos gercek ulke, acik borca girer (SPEC-v46 Y6)
function netBar(ev, unit, title, { blank = false, x } = {}) {
  const military = ev.money.parts.army ? M.militaryNote(x.card) : ''; // SPEC-v46 O6
  const guess = isObj(ev.calc) ? M.armyEstNote(ev.calc.armyEst) : ''; // SPEC-v49
  const parts = M.netParts(blank ? { ...ev.money.parts, fin: ev.money.parts.aid || 0 } : ev.money.parts);
  const all = [...parts.plus, ...parts.minus];
  if (!all.length) return null;
  const total = all.reduce((n, p) => n + Math.abs(p.value), 0) || 1;
  const seg = (p) => el(`span.gov-net-seg.${p.value > 0 ? 'plus' : 'minus'}.p-${p.key}`, { style: { flexGrow: String(Math.max(1, Math.round((Math.abs(p.value) / total) * 1000))) }, title: `${p.label} ${M.netItemText(p.value, ev.money.monthly, unit)}` });
  const army = x.desk ? { onclick: (e) => { const d = e.currentTarget.closest('.gov-net').querySelector('.ac-army'); if (d) d.open = !d.open; } } : null; // SPEC-v46 1: satira basinca dokum
  const item = (p) => el(`li.gov-net-item.${p.value > 0 ? 'plus' : 'minus'}${army && p.key === 'army' ? '.ac-link' : ''}`, { dataset: { part: p.key }, ...(p.key === 'army' ? army : null) }, el('span.gov-net-lab', {}, guess && p.key === 'army' ? t('{x} (oyun hesabı)', '{x} (game estimate)', { x: p.label }) : p.label), el('span.gov-net-val', {}, M.netItemText(p.value, ev.money.monthly, unit)));
  const m = blank ? M.openNet(ev.money) : ev.money.monthly;
  const left = M.netLeft(ev.money, isObj(ev.card.econ) ? ev.card.econ.budget : null, blank);
  const sum = (list) => M.netItemText(Math.round(list.reduce((n, p) => n + p.value, 0)) || 0, m, unit) || M.signedText(0, unit);
  const big = (key, text, value, tone = '') => el(`div.gov-net-sum${tone}`, { dataset: { sum: key } }, el('span.gov-net-lab', {}, text), value);
  const rest = left >= 0 ? t('Ay sonunda kalan', 'Left at the end of the month') : blank ? t('Her ay borca eklenen', 'Added to the debt each month') : t('Ay sonunda eksilen', 'Lost by the end of the month');
  return el('section.gov-net', { dataset: { part: 'net' }, 'aria-label': title },
    el('div.gov-net-sums', {}, big('in', t('Her ay gelen', 'Comes in each month'), el('b', {}, sum(parts.plus)), parts.plus.length ? '.plus' : ''),
      big('out', t('Her ay giden', 'Goes out each month'), el('b', {}, sum(parts.minus)), parts.minus.length ? '.minus' : ''),
      big('left', rest, el('b.gov-net-total', {}, blank && left < 0 ? M.moneyText(-left, unit) : M.signedMoney(left, unit) || M.signedText(0, unit)), left > 0 ? '.plus' : left < 0 ? '.minus' : '')),
    el('div.gov-net-bar', { 'aria-hidden': 'true' }, ...parts.plus.map(seg), ...parts.minus.map(seg)),
    el('ul.gov-net-list', {}, ...parts.plus.map(item), ...parts.minus.map(item)),
    x.desk ? armySlot(x.owner) : null, guess ? note(guess) : null, military ? note(military) : null);
}
// SPEC-v47 B1, B3: baska ulkeye para ver ve dis destek ayari (public/js/gov-pay.js dugmeye basinca iner), yalniz Kriz Masasi
function moneyRow(x, raw) {
  const open = (fn) => () => import('./gov-pay.js').then(fn).catch((e) => toast(errorMessage(e), 'error', 6000));
  const { model } = raw;
  const start = model ? LZ.L.aidOf({ ...model, anc: { ...model.anc, aid: undefined } }) : 0;
  const now = model ? LZ.L.aidOf(model) : 0;
  const pct = M.percentText(Math.round(now * 1000) / 10);
  const bare = !isObj(raw.econ) || !num(raw.econ.gdp); // SPEC-v48
  return el('div.gov-money-row', {},
    start > 0 || now > 0 ? el('p.gov-money-aid', { dataset: { part: 'aid' } }, el('span', {}, now > 0 ? (bare ? t('Dış destek (oyun değeri): yılda {v}. GSYİH girilmediği için gelire göre hesaplanır.', 'Foreign support (game value): {v} a year. GDP is not entered, so it is worked out from income.', { v: pct }) : t('Dış destek (oyun değeri): yılda GSYİH\'nin {v} kadarı', 'Foreign support (game value): {v} of GDP a year', { v: pct })) : t('Dış destek kapalı', 'Foreign support is off')), ' ',
      markWrite(el('button.btn.sm.ghost', { type: 'button', dataset: { field: 'gov.aid' }, onclick: open((m) => m.openAidDialog({ owner: x.owner, now, start })) }, t('Değiştir…', 'Change…')))) : null,
    markWrite(el('button.btn.sm', { type: 'button', dataset: { field: 'gov.pay' }, onclick: open((m) => m.openPayDialog({ owner: x.owner, before: settleGovWrites })) }, t('Başka ülkeye para ver…', 'Give money to another country…'))));
}

// SPEC-v46 1: "Ordu" satirinin dokumu (public/js/army-cost.js), yalniz Kriz Masasi; tembel iner
let COST = null;
function armySlot(owner) {
  if (COST) return COST.armyDetails(owner);
  const slot = el('div');
  import('./army-cost.js').then(async (m) => { await m.ready; COST = m; const node = m.armyDetails(owner); if (node) slot.replaceWith(node); else slot.remove(); }).catch((e) => console.error('[gov] ordu dokumu yuklenemedi', e));
  return slot;
}

// ---------------------------------------------------------------- bagli ekonomi seridi (SPEC-v39 4.2, 7.2)

// "Yeni denge" seyrek kullanilir: "Diğer işlemler" menusundedir, Durum ekraninda surekli bir satir tutmaz (v41 birlesik)
function modelRebaseButton(x) {
  if (!x.card || !x.card.model) return null;
  return markWrite(el('button.btn.sm', {
    type: 'button', dataset: { field: 'gov.model.rebase' }, title: t('Ekrandaki değerler tabana yazılır: bu artık normal.', 'The shown values become the new baseline.'), onclick: () => modelOp(x.owner, 'rebase'),
  }, t('Yeni denge', 'New balance')));
}
// SPEC-v40 5 (D-01): kapatma "Diğer işlemler" menusunde, acik adiyla ve onayli; pencerede "Kapat" yazan tek dugme pencereyi kapatir
function modelOffButton(x) {
  if (!x.card || !x.card.model) return null;
  return button(t('Bağlı ekonomiyi kapat', 'Switch off the linked economy'), 'gov.model.off', async () => {
    const ok = await confirmBox(t('{name} için bağlı ekonomi kapatılsın mı? Faiz, kur, gümrük ve dereceler birbirini etkilemez olur, bağ payları ekrandan kalkar. Gelir, gider, ücretler ve dış ticaret bugünkü fiyatlarla kalır. Ctrl+Z geri alır.',
      'Switch off the linked economy of {name}? Interest, exchange rate, tariffs and levels stop affecting each other and link effects leave the screen. Income, spending, wages and trade stay at current prices. Ctrl+Z undoes it.', { name: ownerName(x.owner) }),
    { okLabel: t('Bağlı ekonomiyi kapat', 'Switch off the linked economy'), danger: true });
    if (ok) await modelOp(x.owner, 'off');
  });
}

function modelStrip(x, ev, raw) {
  if (x.card && x.card.model) return null; // aciksa soylenecek is yok: "Yeni denge" ve kapatma "Diğer işlemler"de
  // kapali: tek bilgi satiri ve [Aç]; aylik netin acilinca ne olacagi (ic borc faizi aylik nete girer)
  let after = null;
  try {
    // sunucu eksik kurlari ayni islemde baslangic kuruyla yazar: onizleme de o kurla
    const ctx = { ...deskCtx(x, raw), fx: LZ.LN.loanFx(fxNow(), raw.currency, ...(Array.isArray(raw.loans) ? raw.loans.map((l) => l && l.cur) : [])) };
    const m = LZ.L.modelAnchors({ ...raw, id: x.owner }, ctx);
    if (m && !raw.real) after = LZ.L.econView({ ...raw, id: x.owner, model: m }, ctx).money.monthly;
  } catch { after = null; }
  const before = ev ? ev.money.monthly : null;
  const net = num(before) && num(after) && Math.round(before) !== Math.round(after)
    ? t(' İç borç faizi ve ordunun gideri aylık nete girer: aylık net {a} → {b}. Taban giderinize bunlar dahilse düşürün.', ' Domestic debt interest and the cost of the army enter the monthly net: monthly net {a} → {b}. If your base spending already includes them, lower it.',
      { a: M.signedMoney(before, x.unit) || '0', b: M.signedMoney(after, x.unit) || '0' }) : '';
  return el('section.gov-model.off', { 'aria-label': t('Bağlı ekonomi', 'Linked economy') },
    el('p.gov-model-text', {}, t('Bağlı ekonomi kapalı.', 'The linked economy is off.'), ' ',
      t('Açınca faiz, kur, gümrük ve dereceler birbirini etkiler; oyun tarihi ilerleyince GSYİH, nüfus, kur ve dereceler kendiliğinden değişir.',
        'Once on, interest, exchange rate, tariffs and levels affect each other; as the game date moves on, GDP, population and levels change by themselves.'), net),
    el('div.gov-model-btns', {},
      markWrite(el('button.btn.sm.primary', { type: 'button', dataset: { field: 'gov.model.on' }, onclick: () => modelOp(x.owner, 'on') }, t('Aç', 'Switch on')))));
}

// ---------------------------------------------------------------- borc panosu ve kalem duzenlemesi (SPEC-v39 7.4)

// Kalemin faiz, vade, alacakli ve not degisikligi: 600 ms birlesir, tek gov:update, yalniz degisen alanlar ('loans.kalem.alan'; kalem
// silinmez: karar K-F). Bekleyen yazim: Map(k -> { alan: deger | undefined })
function loanEditsOf(owner) {
  const e = liveEdits(owner, 'loans');
  const out = new Map();
  if (e) for (const [path, v] of e.fields) { const [k, key] = path.split('.'); out.set(k, { ...(out.get(k) || {}), [key]: v }); }
  return out;
}
function withLoanEdits(loans, edits) {
  return loans.map((l) => {
    const c = l && edits.get(l.k);
    if (!c) return l;
    const n = { ...l };
    for (const [k, v] of Object.entries(c)) { if (v === undefined || v === null || v === '') delete n[k]; else n[k] = v; }
    return n;
  });
}
function editLoan(owner, k, changes) {
  const e = editsOf(owner, 'loans');
  for (const [key, v] of Object.entries(changes)) e.fields.set(`${k}.${key}`, v === '' ? undefined : v);
  scheduleFields(owner, 'loans', e, t('Borç kalemleri', 'Debt items'), {
    keyOf: (path) => `loans.${path}`,
    live: (card, path) => {
      const [id, key] = path.split('.');
      const l = (Array.isArray(card.loans) ? card.loans : []).find((y) => y && y.k === id);
      return l ? l[key] : { gone: true }; // odenip kapanan kalem: yazim gitmez, haber verilir
    },
    nameOf: () => t('Borç kalemleri', 'Debt items'),
  });
}

const loanSend = (owner) => async (payload) => {
  await queue.settleAll();
  return op('gov:loan', { id: owner, ...payload });
};

function debtBoardOf(x, raw, ev, unit) {
  const fx = fxNow();
  const info = LZ.F.currencyInfo(x.card, fx);
  const cardCode = info.kind === 'iso' || info.kind === 'custom' ? info.code : null;
  const e = isObj(raw.econ) ? raw.econ : {};
  return LZ.LN.debtBoard({
    card: raw, ev, fx, load: LZ.L.LOAD, gameDate: x.gameDate, desk: x.desk, rough: M.isRough(x.card, x.desk), unit, cardCode, legacy: info.kind === 'legacy',
    debtControl: x.desk ? stepControls(x, 'econ', 'debt', 'money', e.debt, t('Kaleme bölünmemiş borç', 'Debt not split into items'), 'debt') : null,
    onTake: (mode) => openLoan(x, mode),
    onRepay: (L) => LZ.LN.openRepayDialog({ L, cardCode, fx: fxNow(), unit, budget: e.budget, lender: L.lender ? lenderInfo(L.lender) : null, send: loanSend(x.owner) }),
    onEase: () => LZ.LN.easeDebt({ card: raw, calc: ev ? ev.calc : {}, unit, send: async () => { await queue.settleAll(); return op('gov:ease', { id: x.owner }); } }),
    onRemove: (L) => LZ.LN.removeLoan(L, loanSend(x.owner), L.lender ? ownerName(L.lender) : ''),
    onEdit: (k, changes) => { editLoan(x.owner, k, changes); x.s.focusHint = `gov.loans.${k}.rate`; rerender(); },
    // SPEC-v41 5.4: alacakli ulke; verilen borclar (izleyicinin gordugu kartlardan)
    nameOf: ownerName, lenders: x.desk ? LZ.TI.tieTargets(x.st, x.owner) : [], lends: LZ.LN.lendsOf(x.st, x.owner),
    onLender: async (L, lender, from) => {
      try {
        await loanSend(x.owner)({ action: 'lender', k: L.k, lender, ...(from ? { from } : {}) });
        toast(t('Alacaklı değişti; kasalar değişmedi. Ctrl+Z geri alır.', 'The creditor changed; the treasuries did not. Ctrl+Z undoes it.'), 'ok');
      } catch (e) { toast(errorMessage(e), 'error', 6000); }
    },
    onOpen: (id) => { closeGovDialog(); openGovDialog(id); },
    onFx: (code) => openFx(code),
    onPicker: () => openPicker(x),
  });
}

// Alacakli ulkenin penceredeki ozeti: { name, card (haritada ve karti varsa), unit }; kasasi ancak bu durumda oynar (server lenderCard)
function lenderInfo(id) {
  const card = store.rawGov(id);
  const moves = card && !offMap(store.raw, id);
  return { id, name: ownerName(id), card: moves ? card : null, unit: curOf(card) };
}

function openLoan(x, mode) {
  const fx = fxNow();
  const cardCode = LZ.F.cardCurrencyCode(x.card, fx);
  const raw = draftCard(x);
  const ev = econOf(x, raw);
  return LZ.LN.openLoanDialog({
    mode, lenders: LZ.TI.tieTargets(store.raw, x.owner), lenderOf: lenderInfo, card: ev ? linkedCard(ev) : raw, fxNow, gameDate: x.gameDate, unit: x.unit, cardCode,
    onFx: (code) => openFx(code),
    onPicker: (cb) => LZ.P.openCurrencyPicker({
      current: '', ownerIso3: '', fx: fxNow(), countryName: countryNames, allowFree: false, used: usedCodes(), title: t('Borcun para birimi', 'Debt currency'),
      onPick: async (r) => {
        if (r.custom) { await op('fx:update', { custom: { add: r.custom }, forGov: x.owner }); cb(r.custom.code); } else cb(r.code || '');
      },
    }),
    send: loanSend(x.owner),
  });
}

// ---------------------------------------------------------------- kur tahtasina gecis (U3: public/js/fx-panel.js)

// "kur belirle" ve "Kurlar": pencere kapanir, Dunya panelinin kur tahtasi o parayla acilir. fx-panel.js openFxBoard(kod) disa
// acarsa o cagrilir, yoksa store'a 'openFx' olayi gider. setFxOpener testler ve ana kabuk icindir.
let fxOpener = null;
export function setFxOpener(fn) {
  fxOpener = typeof fn === 'function' ? fn : null;
}
export function openFx(code) {
  closeGovDialog();
  if (fxOpener) { fxOpener(code); return; }
  import('./fx-panel.js')
    .then((m) => { if (m && typeof m.openFxBoard === 'function') m.openFxBoard(code); else store.emit('openFx', code); })
    .catch(() => store.emit('openFx', code));
}

// Excel'den al (SPEC-v35 5, io/gov-import-ui.js): bekleyen yazimlar once gonderilir (birlestirme sunucudaki kartla yapilir);
// ice aktarma tek gov:update'tir, pencere store degisikligiyle kendiliginden tazelenir
function importButton(x) {
  return button(t('Excel\'den al…', 'Import from Excel…'), 'gov.import', async () => {
    await queue.settleAll();
    const choices = ownerChoices(); // bir kez: dosyadaki her ad ayni listeyle eslenir
    await openGovImport(x.owner, { name: ownerName(x.owner), resolveCode: (nm) => { const c = matchOwner(nm, choices); return c ? c.code : null; } });
  });
}

async function resetCard(owner) {
  const ok = await confirmBox(t('{name} için ülke durumu silinsin mi? Bütün alanlar, listeler ve kasa hareketleri gider (Ctrl+Z ile geri alınır).',
    'Delete the country status of {name}? All fields, lists and treasury movements go (Ctrl+Z undoes it).', { name: ownerName(owner) }),
  { okLabel: t('Sil', 'Delete'), danger: true });
  if (!ok) return;
  try { await op('gov:reset', { id: owner }); toast(t('Ülke durumu silindi.', 'The country status was deleted.'), 'ok'); } catch (e) { toast(errorMessage(e), 'error', 6000); }
}

// ---------------------------------------------------------------- ekonomi ve kasa (SPEC-v36 6.4)

function econTab(x) {
  const out = [...currencyRows(x)];
  if (x.card && LZ) { const raw = draftCard(x); out.push(policyNode(x, x.ev, raw, { currency: x.unit, ev: x.ev, why: whyOf(x, x.ev) })); } // SPEC-v41 5.1
  const c = x.card || {};
  const cur0 = x.unit || c.currency || '';
  const sum = x.card ? M.summaryOf(x.card, { state: x.st, owner: x.owner, gameDate: x.gameDate, desk: x.desk }) : null;
  const treasury = [];
  let foot = null; // grubun altinda: tarihle isleme notu ve "..." menusu
  if (x.desk) {
    if (sum) treasury.push(readLine(x.card && x.card.model ? t('Aylık net', 'Monthly net') : t('Aylık net (tesisler ve taban)', 'Monthly net (facilities and base)'), M.signedMoney(Math.round(sum.monthly), cur0) || M.signedText(0)));
    treasury.push(baseRow(x, 'baseIncome', t('Aylık taban gelir (vergi vb.)', 'Monthly base income (taxes etc.)')));
    treasury.push(baseRow(x, 'baseExpense', t('Aylık taban gider (maaşlar vb.)', 'Monthly base expenses (salaries etc.)')));
    foot = el('div.gov-card-wide', {}, ...(sum ? treasuryLine(x, sum).filter(Boolean) : [el('p.gov-reason', {}, M.settleState(null, x.gameDate, null).reason)]));
  } else if (sum && sum.monthly !== null && (num(c.baseIncome) || num(c.baseExpense) || x.facilities.some((f) => f.numbers))) {
    treasury.push(readLine(M.NET_LABEL(false, isObj(c.money)), M.signedText(sum.monthly, cur0)));
  }
  out.push(...econGroups(x, treasury, foot));
  out.push(extraBlock(x, 'econ'));
  out.push(el('div.gov-sub', { dataset: { part: 'treasury' } }, sectionHead(M.PARTS.treasury.label), facilityTable(x, cur0), x.desk ? placeBlock(x) : null));
  const ledger = Array.isArray(c.ledger) ? c.ledger : [];
  if (ledger.length || x.desk) {
    out.push(partBlock(x, 'ledger', t('Kasa hareketleri ({n})', 'Treasury movements ({n})', { n: ledger.length }),
      ledger.length ? ledgerTable(ledger, cur0) : note(t('Henüz kasa hareketi yok.', 'No treasury movements yet.')), { open: false }));
  }
  return out;
}

// Aylik taban gelir ve gider (SPEC-v39 3.5): oteki alanlarla ayni kart ([-] ₺2 Mr /ay [+] kalem); yalniz sifir ya da pozitif sayi. Bos
// alanda GSYIH'ye gore hazir cipler. Ust alan oldugu icin kendi yazim anahtariyla (600 ms) gider.
// SPEC-v49 E-1: gorulen ve yazilan tutar bugunkudur (Durum ekranindaki gelirle ayni sayi); kartta acilis gununun fiyatiyla saklanir, oran econView'dan
function baseRow(x, part, text) {
  const wkey = qk(x.owner, part);
  const rate = baseRate(x, part);
  // bekleyen yazim duz sayi metnidir (String(n))
  const current = () => {
    const q = queue.pendingValue(wkey);
    const b = q !== undefined ? (q === '' ? undefined : Number(q)) : (store.rawGov(x.owner) || {})[part];
    return num(b) && rate !== 1 ? Number((b * rate).toPrecision(12)) : b;
  };
  const value = num(current()) ? current() : undefined;
  const cur = curOf(x.card);
  const send = (val) => sendSet(x.owner, { [part]: String(val).trim() ? Number(val) : null });
  const put = (n) => schedule(x.owner, part, n === undefined ? '' : String(n / rate), text, { asText: true, send });
  const range = M.stepRange('top', part);
  const can = num(value);
  const fld = `gov.edit.${part}`;
  const editKey = `data:${part}`;
  const open = x.s.editing === editKey;
  const toggle = () => { x.s.editing = open ? '' : editKey; x.s.focusHint = open ? fld : `gov.${part}`; rerender(); };
  const step = (dir, o) => {
    const now = current();
    const next = M.stepValue('money', num(now) ? now : undefined, dir, range, { big: !!(o && o.big) });
    if (next !== undefined) put(next);
    x.s.focusHint = o && o.key ? `gov.val.${part}` : `gov.step.${part}.${dir < 0 ? 'down' : 'up'}`;
    rerender();
    return next !== undefined;
  };
  const after = [];
  if (open) {
    const close = (e) => { if (x.s.editing === editKey) x.s.editing = ''; closeEditor(x, e, fld); };
    const typed = boxNumber(value, rate !== 1);
    after.push(ST.exactEditor({
      field: `gov.${part}`, scaleBase: `gov.scale.${part}`, name: text, unit: M.unitText('top', part, cur), value: typed,
      scale: M.defaultScale('top', part, typed), choices: M.scaleChoices('top', part),
      format: (n, scale) => M.unitNumberText('top', part, n, scale),
      plain: (raw) => M.parseNumber(raw),
      parse: (raw, scale) => {
        const r = M.parseUnitInput('top', part, raw, { scale });
        return r.error ? { value: undefined, error: t('Sıfır ya da pozitif bir tutar yazın (ör. 2 Mn).', 'Enter zero or a positive amount (e.g. 2M).') } : r;
      },
      echo: (n) => (num(n) ? t('= {v}', '= {v}', { v: M.moneyText(n, cur) }) : ''),
      onCommit: (n, e) => { if (!sameText('top', part, n, typed, e.scale)) { put(n); if (e.enter) queue.flush(wkey); } close(e); },
      onCancel: close,
    }));
  }
  if (value === undefined) {
    const pc = M.presetChips('top', part, draftCard(x), { perUsd: perUsdNow(x.card) });
    after.push(ST.presetRow({ base: `gov.preset.${part}`, ...pc, name: text, onPick: (v) => { put(v); x.s.focusHint = fld; rerender(); } }));
  }
  const ctl = ST.unitStepper({
    pre: 'gov.', id: part, name: text, shown: can ? M.moneyText(value, cur) : '', unit: can ? M.valueSuffix('top', part) : '', steps: can, value, range,
    spoken: M.spokenValue('top', part, value, cur),
    down: { disabled: can && M.stepValue('money', value, -1, range) === undefined, tip: M.boundText(range, -1), icon: minusIcon() },
    up: { disabled: can && M.stepValue('money', value, 1, range) === undefined, tip: M.boundText(range, 1), icon: plusIcon() },
    onStep: step, onPen: toggle, pen: ST.penButton({ field: fld, name: text, open, icon: govIcon('pencil'), onToggle: toggle }), after,
  });
  return el('div.gov-field', { dataset: { row: part } }, fieldHead(x, part, text), el('div.gov-control', {}, el('div.gov-unitrow', { dataset: { wkey } }, ctl, srcNote(x, part, value))));
}

// Bir birim tabanin bugunku karsiligi (fiyat, buyume, nufus ve suren bag paylari). Bos alanda deneme tutariyla olculur
function baseRate(x, part) {
  if (!x.card || !x.card.model) return 1;
  const k = part === 'baseIncome' ? 'inc' : 'exp';
  const has = num(x.card[part]) && x.card[part] > 0;
  const ev = has ? x.ev : econOf(x, { ...draftCard(x), [part]: 1 });
  const r = ev ? ev.money.parts[k] / (has ? x.card[part] : 1) : timeFactors(x.card)[k];
  return r > 0 && Number.isFinite(r) ? r : 1;
}
// Hesaplanan tutar kutuda alti anlamli basamakla durur: "4,78367" Tn ("4783668,82318" Mn degil)
const boxNumber = (v, on) => (on && num(v) ? Number(v.toPrecision(6)) : v);
// Kutudaki yazi acilistakiyle ayni: yuvarlanmis gosterim yeniden yazilinca deger kaymaz
const sameText = (section, key, n, was, scale) => num(n) && num(was) && M.unitNumberText(section, key, n, scale) === M.unitNumberText(section, key, was, scale);

// "Tesisler ve etkiler" (SPEC-v36 6.4): Ad, Tur, Durum, Aylik net, Etkiler, Haritada goster. Telefonda satirlar kart listesine
// doner (gov.css: hucre basligi data-label'dan). data-facility ve gov.facility.<id>.show sozlesmesi korunur.
function facilityTable(x, currency) {
  const rows = x.inf;
  if (!rows.length && !x.desk) return note(t('Bu ülkeye bağlı, görebildiğiniz tesis yok.', 'No facility you can see is linked to this country.'));
  if (!rows.length) return note(t('Bu ülkeye bağlı ikon yok. Haritadaki bir ikonu seçip "Ülkeye etkisi" bölümünden bağlayın ya da aşağıdan yeni tesis koyun.',
    'No icon is linked to this country. Select an icon on the map and link it in "Effect on a country", or place a new facility below.'));
  const head = [t('Ad', 'Name'), t('Tür', 'Kind'), t('Durum', 'Status'), t('Aylık net', 'Monthly net'), t('Etkiler', 'Effects'), ''];
  const table = el('table.gov-table.gov-fac-table', {},
    el('thead', {}, el('tr', {}, ...head.map((h) => el('th', { scope: 'col' }, h)))),
    el('tbody', {}, ...rows.map((f) => el(`tr${f.condition && f.condition !== 'ok' ? '.off' : ''}`, { dataset: { facility: f.id } },
      el('td', { dataset: { label: head[0] } }, el('span.gov-inf-ico', { 'aria-hidden': 'true', html: bareGlyphHTML(f.glyph) }), f.title || M.KIND_LABEL(f.kind)),
      el('td', { dataset: { label: head[1] } }, M.KIND_LABEL(f.kind)),
      el('td', { dataset: { label: head[2] } }, M.conditionLabel(f.condition)),
      el('td.num', { dataset: { label: head[3] } }, f.net === null ? '–' : M.signedText(f.net, currency)),
      // etkisiz kosulda (yok edildi, kapali, planlanan) nominal etki "etkisiz" notuyla; hasarlida yarim deger
      el('td', { dataset: { label: head[4] } }, f.effects.length
        ? f.effects.map((e) => M.effectText(e, f.factor || 1, currency)).join(', ') + (f.factor ? '' : ` (${t('etkisiz', 'no effect')})`) : '–'),
      el('td', {}, el('button.btn.sm', {
        type: 'button', dataset: { field: `gov.facility.${f.id}.show` },
        onclick: () => { closeGovDialog(); focusItem(f.id); },
      }, t('Haritada göster', 'Show on map')))))));
  return el('div.gov-table-wrap', {}, table);
}

function ledgerTable(ledger, currency) {
  const symOf = (code) => (code ? M.currencyUnit(code, fxNow()) || code : '');
  const rows = ledger.slice().reverse();
  return el('div.gov-table-wrap', {}, el('table.gov-table', {},
    el('thead', {}, el('tr', {}, el('th', { scope: 'col' }, t('Tarih', 'Date')), el('th', { scope: 'col' }, t('Tutar', 'Amount')), el('th', { scope: 'col' }, t('Açıklama', 'Description')))),
    el('tbody', {}, ...rows.map((r) => el('tr', {},
      el('td', {}, r.date ? formatGameDate(r.date) || r.date : '–'),
      el('td.num', {}, M.signedText(r.amount, currency)),
      el('td', {}, M.ledgerText(r, { currency, symOf, nameOf: ownerName })))))));
}

// Kasaya ekle / cikar (SPEC-v36 6.4): pozitif tutar ve iki dugme ("Çıkar", "Ekle"); kisaltma okunur ("250 B")
function ledgerDialog(owner) {
  const amount = el('input.input', { type: 'text', inputmode: 'decimal', id: uid('gov-amt'), autocomplete: 'off', dataset: { field: 'gov.ledger.amount' }, placeholder: t('ör. 250 B', 'e.g. 250K') });
  const noteBox = el('input.input', { type: 'text', id: uid('gov-note'), maxLength: 120, dataset: { field: 'gov.ledger.note' } });
  const err = el('div.form-error', { hidden: true });
  const body = el('div.gov-ledger-form', {},
    el('p.hint', {}, t('Tutarı yazın, sonra "Ekle" ya da "Çıkar" düğmesine basın. Hareket bugünkü oyun tarihiyle yazılır.',
      'Enter the amount, then press "Add" or "Take". The movement is dated with the current game date.')),
    el('label.gov-label', { for: amount.id }, t('Tutar', 'Amount')), amount, numEcho(amount, bigMoney(curOf(govCardOf(owner, true)))),
    el('label.gov-label', { for: noteBox.id }, t('Not', 'Note')), noteBox, err);
  const send = (sign) => async () => {
    const n = M.parseAmountText(amount.value);
    if (n === null || n <= 0) {
      showFieldError(err, t('Sıfırdan büyük bir tutar yazın.', 'Enter an amount above zero.'), amount);
      return false;
    }
    showFieldError(err, '', amount);
    await op('gov:ledger', { id: owner, amount: sign * n, ...(noteBox.value.trim() ? { note: noteBox.value.trim() } : {}) });
    toast(sign > 0 ? t('Kasaya eklendi. Ctrl+Z ile geri alınır.', 'Added to the treasury. Ctrl+Z undoes it.') : t('Kasadan çıkarıldı. Ctrl+Z ile geri alınır.', 'Taken from the treasury. Ctrl+Z undoes it.'), 'ok');
    return true;
  };
  return modal({
    title: t('Kasaya ekle / çıkar', 'Add to / take from the treasury'), body, extraClass: 'gov-ledger-modal',
    actions: [
      { label: t('Vazgeç', 'Cancel'), value: null },
      { label: t('Çıkar', 'Take'), onClick: send(-1) },
      { label: t('Ekle', 'Add'), kind: 'primary', onClick: send(1) },
    ],
  });
}

// "Yeni tesis koy": tur secilir, haritaya tiklayinca ikon konur (sahibi bu kart, turun hazir etkisiyle)
function placeBlock(x) {
  const sel = el('select.input.gov-select', { id: uid('gov-kind'), dataset: { field: 'gov.place.kind' } },
    ...ECONOMY_KINDS.map((k) => el('option', { value: k.key }, label(k))));
  sel.value = x.s.placeKind || 'mine';
  sel.addEventListener('change', () => { x.s.placeKind = sel.value; });
  return el('div.gov-place', {},
    el('label.gov-label', { for: sel.id }, t('Yeni tesisin türü', 'Kind of the new facility')), sel,
    button(t('Haritaya koy', 'Place on the map'), 'gov.place', () => {
      const kind = sel.value;
      closeGovDialog();
      startFacilityPlace(x.owner, kind);
    }));
}

// Ayarlar (SPEC-v36 6.4, SPEC-v37 1.1): delegasyon, gizli bolumler; not; en sonda sil. "Karti kimler gorur?" secicisi yok: ulke
// durumunu Kriz Masasi disindaki herkes salt okunur gorur. Excel'den al Durum ekraninin "..." menusunde.
function settingsTab(x) {
  const out = [el('div.gov-sub', { dataset: { part: 'visibility' } }, ...visibilityTab(x))];
  out.push(sectionHead(t('Not', 'Note')));
  const box = textBox('gov.notes', topText(x, 'notes'), { max: 2000, multiline: true, wkey: qk(x.owner, 'notes'), aria: t('Not', 'Note') },
    (text) => schedule(x.owner, 'notes', text, t('Not', 'Note'), { asText: true }));
  out.push(fieldLine(t('Not (herkes okur)', 'Note (everyone reads it)'), box, { id: box.id, cls: 'grow' }));
  if (x.card) out.push(el('div.gov-actions.gov-danger-zone', {}, button(t('Ülke durumunu sil…', 'Delete the country status…'), 'gov.reset', () => resetCard(x.owner), { kind: 'danger' })));
  return out;
}

// ---------------------------------------------------------------- tesis koyma kipi (pick 'place')

// 'place' kipi komutanlik kolunundur (command-actions.js placeMode). Tesis koyma ayni kipi kullanir: spec.gov tasiyan istek bu
// dosyaya, oteki istekler bugunku placeMode'a gider (kip anahtarlari ayni kalir).
const isGovPlace = (p) => !!(p && p.spec && p.spec.gov === true);
let placeBound = false;
function ensurePlaceMode() {
  if (placeBound) return;
  placeBound = true;
  registerPickMode('place', {
    text: (p) => (isGovPlace(p)
      ? t('{k} tesisini {o} için haritaya tıklayarak koyun; Enter haritanın ortasına koyar, Esc vazgeçer.',
        'Click the map to place the {k} facility for {o}; Enter places it at the map center, Esc cancels.', { k: M.KIND_LABEL(p.spec.kind), o: ownerName(p.spec.owner) })
      : placeMode.text(p)),
    onMap: (p, latlng, e) => (isGovPlace(p) ? placeFacility(p.spec, latlng) : placeMode.onMap(p, latlng, e)),
    onEnter: (p, id) => {
      if (!isGovPlace(p)) return placeMode.onEnter(p, id);
      const map = ctx && ctx.map;
      return map ? placeFacility(p.spec, map.getCenter()) : undefined;
    },
    extra: (p) => (isGovPlace(p) ? [] : placeMode.extra(p)),
  });
}

export function startFacilityPlace(owner, kind) {
  if (!isDesk() || !isGovKey(owner) || !economyKind(kind)) return false;
  ensurePlaceMode();
  if (!store.canMultiSelect()) requestTool('select');
  const on = store.setPick({ mode: 'place', spec: { gov: true, owner, kind } });
  if (on) store.emit('map:reveal');
  else toast(t('Yer seçme kipi açılamadı: önce Seç aracına geçin.', 'The place picking mode could not start: switch to the Select tool first.'), 'warn', 5000);
  return on;
}

const round6 = (v) => Math.round(v * 1e6) / 1e6;

export async function placeFacility(spec, latlng) {
  if (store.pick && isGovPlace(store.pick)) store.setPick(null);
  let layerId = '';
  try { layerId = await ensureActiveLayer(); } catch { layerId = ''; }
  if (!layerId) return null; // ensureActiveLayer nedenini kendisi soyler
  if (!store.isLayerShown(layerId)) store.setLayerShown(layerId, true);
  const kind = economyKind(spec.kind) || economyKind('custom');
  const item = {
    type: 'marker', layerId, status: 'active', title: kind.label, titleEn: kind.labelEn, icon: { key: kind.glyph || FALLBACK_GLYPH },
    geometry: { type: 'Point', coordinates: [round6(latlng.lng), round6(latlng.lat)] },
    economy: newFacility(kind.key, spec.owner, govCardOf(spec.owner, true)),
  };
  try {
    const data = await op('item:create', { item });
    const id = data && data.item ? data.item.id : '';
    toast(t('Tesis kondu: {k} ({o}). Adını ve rakamlarını ikonun panelinden verebilirsiniz.', 'Facility placed: {k} ({o}). You can give its name and figures in the icon panel.',
      { k: label(kind), o: ownerName(spec.owner) }), 'ok', 7000);
    if (id) store.select({ kind: 'item', id });
    return id || null;
  } catch (e) {
    toast(errorMessage(e), 'error', 6000);
    return null;
  }
}

// ---------------------------------------------------------------- delegasyon ve gizli bolumler

// Delegasyon ve gizli bolumler hemen yazilir. Her kutu yeni diziyi CIZIM ANINDAKI degil GUNCEL degerden kurar
// (inceleme 2a bulgu 2): yaniti beklenen yazim varsa onun degeri (iki hizli tik ikisi de kalir), yoksa canli kart.
const nowPending = new Map(); // `${owner}|${alan}` -> { value, n }

function writeNow(owner, patch) {
  const keys = [];
  for (const [part, value] of Object.entries(patch)) {
    const k = `${owner}|${part}`;
    const p = nowPending.get(k);
    nowPending.set(k, { value, n: (p ? p.n : 0) + 1 });
    keys.push(k);
  }
  const done = () => {
    for (const k of keys) {
      const p = nowPending.get(k);
      if (p && --p.n <= 0) nowPending.delete(k);
    }
  };
  return op('gov:update', { id: owner, patch }).then((r) => { done(); return r; }, (e) => { done(); toast(errorMessage(e), 'error', 6000); });
}

// Ust alanin guncel degeri: yolda olan yazim, yoksa canli kart
function currentPart(owner, part) {
  const p = nowPending.get(`${owner}|${part}`);
  if (p) return p.value;
  const c = store.rawGov(owner);
  return c ? c[part] : undefined;
}

function currentDelegation(owner) {
  const d = currentPart(owner, 'delegation');
  return { profiles: isObj(d) && Array.isArray(d.profiles) ? d.profiles : [], groups: isObj(d) && Array.isArray(d.groups) ? d.groups : [] };
}

// Kutunun degisikligi guncel dizinin ustune: eklenen eklenir, cikarilan cikar
const toggled = (list, id, on) => (on ? [...new Set([...list, id])] : list.filter((x) => x !== id));
// Taraf secicisi butun listeyi verir: onceki listesine gore farki guncel dizinin ustune koyar
function applyDiff(current, before, after) {
  const add = after.filter((x) => !before.includes(x));
  const drop = new Set(before.filter((x) => !after.includes(x)));
  return [...new Set([...current.filter((x) => !drop.has(x)), ...add])];
}

function groupChecks(prefix, chosen, onToggle) {
  const groups = store.raw.groups || [];
  if (!groups.length) return null;
  return el('div.gov-checks', { role: 'group', 'aria-label': t('Kabineler (grup)', 'Cabinets (groups)') }, ...groups.map((g) => {
    const box = el('input', { type: 'checkbox', dataset: { field: `${prefix}.g.${g.id}` } });
    box.checked = chosen.includes(g.id);
    box.addEventListener('change', () => onToggle(g.id, box.checked));
    return el('label.gov-check', {}, markWrite(box), el('span', {}, pick(g, 'name') || t('Adsız grup', 'Untitled group')));
  }));
}

function visibilityTab(x) {
  const c = x.card || {};
  const owner = x.owner;
  const out = [];
  out.push(sectionHead(t('Delegasyon', 'Delegation')));
  out.push(note(t('Ülke durumunu Kriz Masası dışında herkes salt okunur görür. Bu ülkenin delegasyonu gizli bölümleri, kasa hareketlerini ve tesis rakamlarını da görür; düzenleyemez.',
    'Everyone outside the Crisis Staff can read the country status. The delegation of this country also sees the secret sections, the treasury movements and the facility figures; it cannot edit.')));
  const del = isObj(c.delegation) ? c.delegation : { profiles: [], groups: [] };
  const sendDel = (profiles, groups) => writeNow(owner, { delegation: profiles.length || groups.length ? { profiles, groups } : null });
  out.push(groupChecks('gov.delegation', del.groups || [], (id, on) => {
    const d = currentDelegation(owner);
    sendDel(d.profiles, toggled(d.groups, id, on));
  }));
  let delShown = [...(del.profiles || [])];
  out.push(partyVisibilityPicker({
    state: store.raw, profileIds: delShown, prefix: 'gov-del', write: true,
    onChange: (ids) => {
      const d = currentDelegation(owner);
      const next = applyDiff(d.profiles, delShown, ids);
      delShown = ids;
      sendDel(next, d.groups);
    },
  }).node);

  out.push(sectionHead(t('Gizli bölümler', 'Secret sections')));
  const secret = Array.isArray(c.secret) ? c.secret : [];
  out.push(el('div.gov-checks', { role: 'group', 'aria-label': t('Gizli bölümler', 'Secret sections') }, ...GOV_SECTIONS.map((g) => {
    const box = el('input', { type: 'checkbox', dataset: { field: `gov.secret.${g.key}` } });
    box.checked = secret.includes(g.key);
    box.addEventListener('change', () => {
      const live = currentPart(owner, 'secret');
      const next = toggled(Array.isArray(live) ? live : [], g.key, box.checked);
      writeNow(owner, { secret: next.length ? GOV_SECTIONS.map((s) => s.key).filter((k) => next.includes(k)) : null });
    });
    return el('label.gov-check', {}, markWrite(box), el('span', {}, label(g)));
  })));
  out.push(note(t('Ekonomi gizliyse taban gelir/gider ve kasa hareketleri de gizlidir.', 'If the economy is secret, the base income/expenses and the treasury movements are secret too.')));
  out.push(note(t('İşaretlenen bölümleri yalnız Kriz Masası ve delegasyon görür. Refah gizli değilse rakipler istikrarın şu anki değerini görür; nedenini (ikonların etkisini) görmez.',
    'Only the Crisis Staff and the delegation see the ticked sections. If welfare is not secret, rivals see the current stability; they do not see why (the effects of the icons).')));
  return out;
}

const TAB_BUILDERS = {
  summary: statusScreen,
  econ: econTab,
  welfare: welfareTab,
  politics: politicsTab,
  events: listTab('events'),
  settings: settingsTab,
};

// ---------------------------------------------------------------- modul kaydi (main-panels.js)

// Pencere ilk acilista yuklenir (gov-names.js openGovDialog). Baglamsiz cagri hicbir sey kurmaz.
export function initGovDialog(c) {
  if (!c || !c.store) return;
  ctx = c;
  initGovNames(c);
}
export const init = initGovDialog;
bindGovDialog({ openGovDialog, closeGovDialog, init: initGovDialog });
