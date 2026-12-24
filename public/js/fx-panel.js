// Zorby Map: kurgusal Model BM kriz haritasi. Kur tahtasi (docs/SPEC-v39.md 7.6, 2.3, 4.7, 6.4; ana oturum karari K-B): Gelismeler
// sekmesinin Dunya bolumunde "Kurlar" sekmesi. Komitede kullanilan paralar ustte (kullanan ulke ve borc kalemi sayisi), her para icin
// "1 $ = x" ve ters yon, son degisim ve sonen sok payi. Kriz Masasinin iki ayri eylemi vardir: "Kuru belirle" (fx:update rates; yeni
// deger denge sayilir, ekonomi sarsilmaz) ve "Kur soku" (fx:update shock; enflasyon, ihracat ve ithalat etkilenir, etki 6 ayda yariya
// iner). Cift ayari "1 A = x B" (soldaki para oynar), cevirici (yalniz okur, herkes kullanir), kuru olmayan paraya "Kur belirle",
// resmi baslangic kurunun kaynagi ve tarihi. Delege ve gozlemci tahtayi salt okunur gorur. Ayrica para birimli tutar yazimi
// (moneyLabel: simge onde ya da arkada, "≈ $" ikinci satir) ve kartin para cipi (fxChip: acilir pencere ve Kurlar baglantisi) burada;
// Dunya karolari, yan panel, tesis paneli ve bildirimler kullanir. Para listesi ve kur modulu sayfa acildiktan sonra dinamik yuklenir
// (shared/currencies.js, shared/fx.js); yuklenene kadar kod yazilir. Butun kurlar komitenin kurgusudur. Zararsiz arayuz kodu.
import { store } from './store.js';
import { op } from './api.js';
import { el, clear, toast, errorMessage, onBeforeReload } from './ui.js';
import { markLocal, markWrite } from './offline.js';
import { t } from '/shared/i18n.js';
import { isGovKey, offMap } from '/shared/gov.js';
import { formatGameDate } from '/shared/schema.js';
import * as M from './gov-model.js';
import { isDesk, ownerName, gameDateNow } from './gov-names.js';
import { CUR, FXM, CODE_RE, BASE, codeOf, customOf, listedOf, exactLabel, loadFxLib, fxLibReady, fxNow, rateOf, isFxCode, currencyLabel, currencyName, moneyLabel, convert, rateNum, rateText, inverseText, valueChange, pctText, debtImpact } from './fx-text.js';

// Kur yazimi fx-text.js'te (tahta acilmadan da gerekir, SPEC-v44 3.4); eski ice aktaranlar buradan da alir
export { loadFxLib, fxLibReady, fxNow, rateOf, isFxCode, currencyLabel, currencyName, moneyLabel, signedLabel, shortMoney, convert, toUsd, usdHint, rateNum, rateText, inverseText, valueChange, changeBetween, mergeShock, pctText, debtImpact } from './fx-text.js';

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const num = (v) => typeof v === 'number' && Number.isFinite(v);
export const SHOCK_STEPS = Object.freeze([-20, -10, -5, 5, 10, 20]);
export const CONV_CHIPS = Object.freeze([1, 1000, 1000000, 1000000000]);
const MERGE_MS = 600; // SPEC-v39 10: adim ve sok tiklamalari birlestirilir (tek geri al adimi)
const STEP = 0.01; // kuru belirle: kucuk adim %1, Shift ile %5
const STEP_BIG = 0.05;
const SHOCK_SHOWN = 0.05; // bundan kucuk sok payi yazilmaz

// Tahtanin satirlari: komitede kullanilan paralar ustte (kullanan ulke cok olan once, sonra kalem), sonra kuru olan oteki paralar,
// en sonda bu sekmede eklenen kursuz paralar. state: izleyicinin gordugu durum (kalemler gizli ekonomide gelmez).
export function boardRows(state, fx, { extra = [] } = {}) {
  const govs = state && isObj(state.govs) ? state.govs : {};
  const st = state && isObj(state.session) && isObj(state.session.settings) ? state.session.settings : {};
  const use = new Map();
  const add = (c) => { if (!use.has(c)) use.set(c, { users: [], loans: 0 }); return use.get(c); };
  for (const [owner, card] of Object.entries(govs)) {
    if (!isGovKey(owner) || !isObj(card) || offMap(state, owner)) continue; // SPEC-v40 B-01: haritada gizli ulke sayilmaz
    const c = codeOf(card.currency);
    if (isFxCode(c, fx)) add(c).users.push(owner);
    if (Array.isArray(card.loans)) for (const l of card.loans) if (isObj(l) && isFxCode(l.cur, fx)) add(l.cur).loans++;
  }
  const row = (code) => {
    const u = use.get(code) || { users: [], loans: 0 };
    const e = isObj(fx) && isObj(fx.rates) && isObj(fx.rates[code]) ? fx.rates[code] : null;
    const rec = listedOf(code);
    const old = M.staleDrift(e, st.gameDate);
    return {
      code, name: currencyName(code, fx), label: currencyLabel(code, fx), perUsd: rateOf(fx, code), was: e && num(e.was) ? e.was : null, drift: e && e.drift && !old ? e.drift : '',
      change: old ? null : valueChange(fx, code), users: u.users, loans: u.loans, base: code === BASE, custom: !!customOf(fx, code),
      peg: rec && rec.peg ? rec.peg : null, seed: rec && num(rec.seed) ? rec.seed : null,
    };
  };
  const used = [...use.entries()].sort((a, b) => b[1].users.length - a[1].users.length || b[1].loans - a[1].loans || a[0].localeCompare(b[0])).map(([c]) => row(c));
  const seen = new Set(used.map((r) => r.code));
  const rest = Object.keys(isObj(fx) && isObj(fx.rates) ? fx.rates : {}).filter((c) => !seen.has(c)).sort().map(row);
  rest.forEach((r) => seen.add(r.code));
  const more = extra.filter((c) => CODE_RE.test(c) && !seen.has(c)).map(row);
  return [...used, ...rest, ...more];
}

// ---------------------------------------------------------------- yazim (yalniz Kriz Masasi; birlestirme)

const pendingRate = new Map(); // kod -> hedef perUsd
const pendingShock = new Map(); // kod -> carpan (1 + v/100 carpimi)
let writeTimer = null;

function send(payload) {
  return op('fx:update', payload).catch((e) => { toast(errorMessage(e), 'error'); return null; });
}

function queue() {
  clearTimeout(writeTimer);
  writeTimer = setTimeout(() => { flushFxWrites(); }, MERGE_MS);
}

// Bekleyen adim ve soklari hemen gonderir (testler ve sekme degisimi). Once dogrudan kurlar, sonra soklar.
export function flushFxWrites() {
  clearTimeout(writeTimer);
  writeTimer = null;
  const jobs = [];
  if (pendingRate.size) {
    const rates = Object.fromEntries(pendingRate);
    pendingRate.clear();
    jobs.push(send({ rates }));
  }
  for (const [code, f] of pendingShock) {
    const pct = Math.round((f - 1) * 100 * 1e6) / 1e6;
    if (pct && pct > -100) jobs.push(send({ shock: { code, pct } }));
  }
  pendingShock.clear();
  return Promise.all(jobs);
}

// Bekleyen yazimlarla gorunen tablo (bekleyen deger hemen gorunsun)
function effectiveFx(fx) {
  if (!pendingRate.size && !pendingShock.size) return fx;
  const rates = { ...(isObj(fx) && isObj(fx.rates) ? fx.rates : {}) };
  for (const [code, p] of pendingRate) rates[code] = { ...(rates[code] || {}), perUsd: p };
  for (const [code, f] of pendingShock) {
    const p = isObj(rates[code]) && num(rates[code].perUsd) ? rates[code].perUsd : null;
    if (p !== null) rates[code] = { ...rates[code], perUsd: p / f };
  }
  return { ...(fx || {}), rates };
}

const roundSig = (v, d = 5) => Number(v.toPrecision(d));

function stepRate(code, dir, big) {
  const fx = effectiveFx(fxNow());
  const p = rateOf(fx, code);
  if (p === null) return;
  const usdSide = p >= 1; // gosterilen sayi: 1 $ = p (ya da 1 birim = 1/p $)
  const shown = usdSide ? p : 1 / p;
  const next = roundSig(shown * (1 + dir * (big ? STEP_BIG : STEP)));
  if (!(next > 0)) return;
  pendingRate.set(code, usdSide ? next : 1 / next);
  queue();
  repaint();
}

function queueShock(code, pct) {
  const f = pendingShock.has(code) ? pendingShock.get(code) : 1;
  pendingShock.set(code, f * (1 + pct / 100));
  queue();
  repaint();
}

// ---------------------------------------------------------------- tahta durumu (yalniz bu sekmenin bellegi)

let host = null;
let topEl = null;
let convEl = null;
let convSig = '';
let lastSig = '';
let selected = '';
let editing = null; // { code, kind: 'rate' | 'shock', usd: bool, text, err }
const extra = new Set();
const conv = { text: '1.000', from: BASE, to: '' };
const pair = { a: '', b: '', text: '' };
let opener = null; // world-panel: Dunya bolumunu acar ve Kurlar sekmesine gecer

export function setBoardOpener(fn) {
  opener = typeof fn === 'function' ? fn : null;
}

// Testler: bellek sifirlanir
export function resetFxBoard() {
  clearTimeout(writeTimer);
  writeTimer = null;
  pendingRate.clear();
  pendingShock.clear();
  selected = '';
  editing = null;
  extra.clear();
  conv.text = '1.000';
  conv.from = BASE;
  conv.to = '';
  pair.a = '';
  pair.b = '';
  pair.text = '';
  convSig = '';
  lastSig = '';
}

// Kalici kap: Dunya bolumu her cizimde ayni dugumu ekler (cevirici kutusu odagini kaybetmesin)
export function fxBoardHost() {
  if (!host) {
    host = el('div.fx-board');
    topEl = el('div.fx-top');
    convEl = el('div.fx-conv', { role: 'group', 'aria-label': t('Çevirici', 'Converter') });
    host.append(topEl, convEl);
  }
  return host;
}

// Dunya bolumu yeniden cizilirken kap ayrilir: Ulkeler sekmesinde tahta arka planda cizilmez
export function detachFxBoard() {
  if (host && host.parentNode) host.parentNode.removeChild(host);
}

function repaint() {
  lastSig = '';
  paintFx();
}

// Kart ya da baglanti "Kurlar"a gider: Gelismeler sekmesi, Dunya bolumu acik, Kurlar sekmesi, istenen paranin satiri acik
export function openFxBoard(code = '') {
  const c = codeOf(code);
  if (c) selected = c;
  // Dunya bolumu tahtayi henuz baglamadi (yan panelden ilk acilis): bolum yukler ve buraya geri doner
  if (!opener && !host) { store.emit('openFx', code); return; }
  store.emit('openLeftTab', 'updates');
  if (opener) opener();
  repaint();
  const head = host && c ? host.querySelector(`[data-field="fx.row.${c}"]`) : null;
  if (head) {
    try { if (typeof head.scrollIntoView === 'function') head.scrollIntoView({ block: 'nearest' }); } catch { /* kaydirilamadi */ }
    if (typeof head.focus === 'function') head.focus();
  }
}

// ---------------------------------------------------------------- cizim

const usersText = (r) => {
  const parts = [];
  const n = r.users.length;
  if (n) parts.push(n === 1 ? t('1 ülke', '1 country') : t('{n} ülke', '{n} countries', { n }));
  if (r.loans) parts.push(r.loans === 1 ? t('1 borç kalemi', '1 debt item') : t('{n} borç kalemi', '{n} debt items', { n: r.loans }));
  if (parts.length) return t('Kullanan: {list}', 'Used by: {list}', { list: parts.join(', ') });
  return r.base ? '' : t('Kullanan yok', 'Not in use');
};

function changeNode(r) {
  if (r.change === null || Math.abs(r.change) < SHOCK_SHOWN) return null;
  const down = r.change < 0;
  return el(`span.fx-chg.${down ? 'tone-bad' : 'tone-good'}`, {},
    el('span.gov-arrow', { 'aria-hidden': 'true' }, down ? '▼' : '▲'), ' ',
    pctText(r.change, { signed: true }), ' ',
    r.drift ? t('(son ay, kendiliğinden)', '(last month, by itself)')
      : t('(önce {v})', '(was {v})', { v: rateNum(r.was >= 1 || !num(r.was) ? r.was : 1 / r.was) }));
}

// SPEC-v40 E-08: kurun neden kendiliginden oynadigi. Rakam yazilmaz: kayma tablonun kendisinde gorunur, ulkelerin enflasyonu burada
// soylenmez (gizli ekonomi).
function autoNode(r) {
  if (!r.drift) return null;
  return el('p.fx-note', { dataset: { part: 'fx-auto' } }, t('Her ay başında, bu parayı kullanan ve ekonomisi bağlı ülkelerin enflasyonu ile doların enflasyonu arasındaki fark kadar kayar (son: {d}). Bu kayma şok sayılmaz.',
    'At the start of each month it moves by the gap between the inflation of the linked countries that use it and the inflation of the dollar (last: {d}). This is not a shock.', { d: formatGameDate(r.drift) || r.drift }));
}

function depOf(code, fx, date) {
  if (!FXM || code === BASE) return 0;
  try { return FXM.depreciation(fx, code, date) || 0; } catch { return 0; }
}

function shockNode(dep) {
  if (Math.abs(dep) < SHOCK_SHOWN) return null;
  return el('span.fx-shockstate', {}, dep > 0
    ? t('Şok payı: değer kaybı {v}, 6 ayda yarıya iner', 'Shock share: {v} loss of value, halves in 6 months', { v: pctText(dep) })
    : t('Şok payı: değer kazancı {v}, 6 ayda yarıya iner', 'Shock share: {v} gain in value, halves in 6 months', { v: pctText(dep) }));
}

// Resmi sabit kur bagi (shared/currencies.js PEGS, karar K-E): baslangic kuru bu bagdan; oyunda bag kendiliginden yurumez
function pegText(peg, code) {
  const to = typeof peg === 'string' ? peg : isObj(peg) ? peg.to || peg.code || '' : '';
  if (!CODE_RE.test(to)) return '';
  const x = isObj(peg) && num(peg.ratio) ? peg.ratio : 1;
  return t('Resmi sabit kur bağı: 1 {a} = {x} {b}. Başlangıç kuru bu bağdan; oyunda bağ kendiliğinden yürümez.',
    'Official fixed peg: 1 {a} = {x} {b}. The starting rate comes from this peg; in play the peg does not move by itself.', { a: code, x: rateNum(x), b: to });
}

// Sok ipucu: etkiyi tiklamadan once soyler ("-%10: 1 $ = 44,4 ₺ olur; Türkiye dış borcu +%11,1")
function shockTip(code, pct, fx, govs) {
  const p = rateOf(fx, code);
  if (p === null) return '';
  const next = p / (1 + pct / 100);
  const fx1 = { ...(fx || {}), rates: { ...(fx.rates || {}), [code]: { ...(fx.rates[code] || {}), perUsd: next } } };
  const head = t('{p}: {r} olur', '{p}: becomes {r}', { p: pctText(pct, { signed: true }), r: rateText(code, fx1) });
  const hits = debtImpact(govs, fx, fx1).slice(0, 3).map((x) => t('{c} dış borcu {v}', '{c} external debt {v}', { c: ownerName(x.owner), v: pctText(x.pct, { signed: true }) }));
  return [head, ...hits].join('; ');
}

function fxBtn(spec, attrs, ...kids) {
  return markWrite(el(`button.btn.sm.fx-btn${spec}`, { type: 'button', ...attrs }, ...kids));
}

function editRow(code, fx) {
  const e = editing;
  const inp = el('input.input.fx-input', {
    type: 'text', inputmode: 'decimal', dataset: { field: e.kind === 'shock' ? `fx.shock.${code}.input` : `fx.rate.${code}.input` },
    'aria-label': e.kind === 'shock' ? t('Şok yüzdesi (eksi değer kaybı)', 'Shock percentage (minus is a loss of value)') : t('Kur', 'Rate'),
  });
  inp.value = e.text;
  inp.addEventListener('input', () => { e.text = inp.value; });
  inp.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') { ev.preventDefault(); applyEdit(code); }
    if (ev.key === 'Escape') { ev.preventDefault(); editing = null; repaint(); }
  });
  const lab = currencyLabel(code, fx);
  const usd = currencyLabel(BASE, fx);
  const pre = e.kind === 'shock' ? null : e.usd ? `1 ${usd} =` : `1 ${lab} =`;
  const post = e.kind === 'shock' ? t('%', '%') : e.usd ? lab : usd;
  return el('div.fx-edit', {},
    pre ? el('span.fx-edit-lab', {}, pre) : null, markWrite(inp), el('span.fx-edit-lab', {}, post),
    fxBtn('.primary', { dataset: { field: e.kind === 'shock' ? `fx.shock.${code}.ok` : `fx.rate.${code}.ok` }, onclick: () => applyEdit(code) }, t('Uygula', 'Apply')),
    markLocal(el('button.btn.sm.ghost.fx-btn', { type: 'button', dataset: { field: `fx.edit.${code}.cancel` }, onclick: () => { editing = null; repaint(); } }, t('Vazgeç', 'Cancel'))),
    e.err ? el('p.fx-err', { role: 'alert' }, e.kind === 'shock'
      ? t('Yalnız sayı: -100 ile 1000 arası, sıfır değil (eksi değer kaybı).', 'Numbers only: between -100 and 1000, not zero (minus is a loss of value).')
      : t('Yalnız sayı yazın (sıfırdan büyük).', 'Type a number only (greater than zero).')) : null);
}

function parseNum(text) {
  const s = String(text ?? '').replace(/[%\s]/g, '').replace(/^−/, '-');
  if (!s) return null;
  const n = M.parseAmountText(s);
  return num(n) ? n : null;
}

function applyEdit(code) {
  const e = editing;
  if (!e || e.code !== code) return;
  const n = parseNum(e.text);
  if (e.kind === 'shock') {
    if (n === null || n === 0 || n <= -100 || n > 1000) { e.err = true; repaint(); return; }
    editing = null;
    queueShock(code, n);
    return;
  }
  if (n === null || !(n > 0)) { e.err = true; repaint(); return; }
  editing = null;
  repaint();
  send({ rates: { [code]: e.usd ? n : 1 / n } });
}

function startEdit(code, kind, usd, text = '') {
  selected = code;
  editing = { code, kind, usd, text, err: false };
  repaint();
  const inp = host && host.querySelector(`[data-field="${kind === 'shock' ? `fx.shock.${code}.input` : `fx.rate.${code}.input`}"]`);
  if (inp && typeof inp.focus === 'function') inp.focus();
}

// Satirin acik govdesi: ters yon, kullananlar, sabit bag; Kriz Masasina iki eylem
function rowBody(r, fx, ctx) {
  const body = el('div.fx-row-body', { id: `fx-body-${r.code}` });
  if (r.base) {
    body.append(el('p.fx-note', {}, t('Taban para: bütün kurlar 1 $ karşılığıyla yazılır; ona şok verilmez.', 'Base currency: every rate is written against 1 $; it cannot be shocked.')));
  } else if (r.perUsd !== null) {
    body.append(el('p.fx-inv', {}, inverseText(r.code, fx, r.perUsd)));
  }
  if (r.users.length) body.append(el('p.fx-who', {}, t('Kullanan ülkeler: {list}', 'Countries using it: {list}', { list: r.users.map((o) => ownerName(o)).join(', ') })));
  if (r.loans) body.append(el('p.fx-who', {}, t('Bu parada borç kalemi: {n}', 'Debt items in this currency: {n}', { n: r.loans })));
  const peg = pegText(r.peg, r.code);
  if (peg) body.append(el('p.fx-note', {}, peg));
  const auto = autoNode(r);
  if (auto) body.append(auto);
  if (!ctx.desk || r.base) return body;
  const code = r.code;
  if (r.perUsd === null) {
    if (editing && editing.code === code) body.append(editRow(code, fx));
    return body;
  }
  // Kuru belirle (sessiz)
  const usdSide = r.perUsd >= 1;
  const shown = usdSide ? r.perUsd : 1 / r.perUsd;
  const what = usdSide ? t('1 $ karşılığı', 'per 1 $') : t('1 {c} karşılığı (dolar)', '1 {c} in dollars', { c: r.label });
  const set = el('div.fx-group', { role: 'group', 'aria-label': t('Kuru belirle', 'Set the rate') },
    el('h6.fx-group-title', {}, t('Kuru belirle', 'Set the rate'), el('span.fx-group-sub', {}, t('sessiz', 'quiet'))));
  if (editing && editing.code === code && editing.kind === 'rate') set.append(editRow(code, fx));
  else {
    set.append(el('div.fx-acts', {},
      fxBtn('.fx-step', { dataset: { field: `fx.rate.${code}.down` }, 'aria-label': t('{w}: azalt', '{w}: lower', { w: what }), onclick: (ev) => stepRate(code, -1, !!(ev && ev.shiftKey)) }, '-'),
      fxBtn('.fx-val', {
        dataset: { field: `fx.rate.${code}.exact` }, title: t('Kesin sayı yaz', 'Type an exact number'),
        onclick: () => startEdit(code, 'rate', usdSide, M.inputText(shown)),
      }, rateText(code, fx, r.perUsd)),
      fxBtn('.fx-step', { dataset: { field: `fx.rate.${code}.up` }, 'aria-label': t('{w}: artır', '{w}: raise', { w: what }), onclick: (ev) => stepRate(code, 1, !!(ev && ev.shiftKey)) }, '+')));
  }
  body.append(set);
  // Kur soku (ekonomiyi sarsar)
  const shock = el('div.fx-group', { role: 'group', 'aria-label': t('Kur şoku', 'Currency shock') },
    el('h6.fx-group-title', {}, t('Kur şoku', 'Currency shock'), el('span.fx-group-sub', {}, t('ekonomiyi sarsar', 'shakes the economy'))));
  if (editing && editing.code === code && editing.kind === 'shock') shock.append(editRow(code, fx));
  else {
    shock.append(el('div.fx-acts', {},
      ...SHOCK_STEPS.map((p) => fxBtn(`.fx-shock${p < 0 ? '.down' : '.up'}`, {
        dataset: { field: `fx.shock.${code}.${p}` }, title: shockTip(code, p, fx, ctx.govs), onclick: () => queueShock(code, p),
      }, pctText(p, { signed: true }))),
      fxBtn('.ghost', { dataset: { field: `fx.shock.${code}.custom` }, onclick: () => startEdit(code, 'shock', true, '') }, t('Özel', 'Custom'))));
  }
  body.append(shock);
  if (Math.abs(ctx.dep) >= SHOCK_SHOWN) {
    body.append(el('div.fx-acts', {}, fxBtn('', {
      dataset: { field: `fx.ref.${code}` },
      title: t('Bugünkü kur yeni denge sayılır: kalan şok payı sıfırlanır.', 'The current rate becomes the new balance: the remaining shock share is cleared.'),
      onclick: () => send({ rebase: code }),
    }, t('Yeni denge', 'New balance'))));
  }
  return body;
}

function rowNode(r, fx, ctx) {
  const open = selected === r.code;
  const dep = r.perUsd === null ? 0 : depOf(r.code, fx, ctx.date);
  const rateLine = r.base ? t('Taban para', 'Base currency') : r.perUsd === null ? t('kur yok', 'no rate') : rateText(r.code, fx, r.perUsd);
  const users = usersText(r);
  const head = markLocal(el('button.fx-row-head', {
    type: 'button', dataset: { field: `fx.row.${r.code}` }, 'aria-expanded': open ? 'true' : 'false', 'aria-controls': `fx-body-${r.code}`,
    onclick: () => { selected = open ? '' : r.code; if (editing && editing.code !== selected) editing = null; repaint(); },
  },
  el('span.fx-code', {}, r.code),
  el('span.fx-name', {}, r.name || r.code),
  el(`span.fx-rate${r.perUsd === null && !r.base ? '.none' : ''}`, {}, rateLine),
  changeNode(r),
  shockNode(dep),
  users ? el('span.fx-users', {}, users) : null));
  const li = el('li.fx-row', { dataset: { code: r.code } }, head);
  if (ctx.desk && r.perUsd === null && !r.base && !(editing && editing.code === r.code)) {
    // Asama 3: satir acilmadan tek tikla oneri (v38'den kodu yazili gelen kart); oneri varsa ana eylem odur
    li.append(el('div.fx-acts', {},
      r.seed ? fxBtn('.primary', { dataset: { field: `fx.seed.${r.code}` }, onclick: () => send({ rates: { [r.code]: r.seed } }) },
        t('Resmi başlangıç kuru: {r}', 'Official starting rate: {r}', { r: rateText(r.code, fx, r.seed) })) : null,
      fxBtn(r.seed ? '' : '.primary', { dataset: { field: `fx.set.${r.code}` }, onclick: () => startEdit(r.code, 'rate', true, '') }, t('Kur belirle', 'Set a rate'))));
  }
  if (open || (editing && editing.code === r.code)) li.append(rowBody(r, fx, { ...ctx, dep }));
  return li;
}

// Cift ayari "1 A = x B" (Kriz Masasi): soldaki para oynar; sol USD ise sagdaki
function pairNode(codes, fx) {
  const opts = [BASE, ...codes.filter((c) => c !== BASE)];
  if (opts.length < 2) return null;
  if (!opts.includes(pair.a)) pair.a = opts.find((c) => c !== BASE) || opts[0];
  if (!opts.includes(pair.b) || pair.b === pair.a) pair.b = opts.find((c) => c !== pair.a && c === 'EUR') || opts.find((c) => c !== pair.a) || BASE;
  const cur = convert(1, pair.a, pair.b, fx);
  if (!pair.text) pair.text = cur === null ? '' : M.inputText(roundSig(cur, 6));
  const sel = (which) => {
    const s = el('select.input.fx-sel', { dataset: { field: `fx.pair.${which}` }, 'aria-label': which === 'a' ? t('Soldaki para', 'Left currency') : t('Sağdaki para', 'Right currency') },
      ...opts.map((c) => el('option', { value: c }, c)));
    s.value = pair[which];
    s.addEventListener('change', () => { pair[which] = s.value; pair.text = ''; repaint(); });
    return markLocal(s);
  };
  const x = el('input.input.fx-input', { type: 'text', inputmode: 'decimal', dataset: { field: 'fx.pair.x' }, 'aria-label': t('Kaç birim', 'How many units') });
  x.value = pair.text;
  x.addEventListener('input', () => { pair.text = x.value; });
  const nudge = (dir) => { const n = parseNum(pair.text); if (n === null || !(n > 0)) return; pair.text = M.inputText(roundSig(n * (1 + dir * STEP))); repaint(); };
  const apply = () => {
    const n = parseNum(pair.text);
    if (n === null || !(n > 0) || pair.a === pair.b) { toast(t('Yalnız sayı yazın (sıfırdan büyük).', 'Type a number only (greater than zero).'), 'error'); return; }
    send({ pair: { a: pair.a, b: pair.b, x: n } });
    pair.text = '';
  };
  x.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); apply(); } });
  const moving = pair.a === BASE ? pair.b : pair.a;
  return el('div.fx-pair', { role: 'group', 'aria-label': t('Çift ayarı', 'Pair setting') },
    el('h6.fx-group-title', {}, t('Çift ayarı', 'Pair setting'), el('span.fx-group-sub', {}, t('sessiz', 'quiet'))),
    el('div.fx-acts', {}, el('span.fx-edit-lab', {}, '1'), sel('a'), el('span.fx-edit-lab', {}, '='),
      fxBtn('.fx-step', { dataset: { field: 'fx.pair.down' }, 'aria-label': t('Azalt', 'Lower'), onclick: () => nudge(-1) }, '-'),
      markWrite(x),
      fxBtn('.fx-step', { dataset: { field: 'fx.pair.up' }, 'aria-label': t('Artır', 'Raise'), onclick: () => nudge(1) }, '+'),
      sel('b'),
      fxBtn('.primary', { dataset: { field: 'fx.pair.ok' }, disabled: pair.a === pair.b, onclick: apply }, t('Uygula', 'Apply'))),
    el('p.fx-note', {}, t('Soldaki para oynar (soldaki dolar ise sağdaki): şimdi {c} değişir.', 'The left currency moves (the right one if the left is the dollar): now {c} changes.', { c: moving })));
}

// Para ekle (Kriz Masasi): listeden secilen paraya resmi baslangic kuru; yoksa "Kur belirle" kutusu
function addNode(rows, fx) {
  if (!CUR) return null;
  const have = new Set(rows.map((r) => r.code));
  const list = CUR.CURRENCIES.filter((c) => !have.has(c.code) && c.code !== BASE);
  if (!list.length) return null;
  const s = el('select.input.fx-sel.fx-add', { dataset: { field: 'fx.add' }, 'aria-label': t('Para ekle', 'Add a currency') },
    el('option', { value: '' }, t('+ Para ekle', '+ Add a currency')),
    ...list.map((c) => el('option', { value: c.code }, `${c.code} · ${t(c.name, c.nameEn || c.name)}`)));
  s.value = '';
  s.addEventListener('change', () => {
    const code = s.value;
    const rec = listedOf(code);
    if (!rec) return;
    if (num(rec.seed)) { selected = code; send({ rates: { [code]: rec.seed } }); return; }
    extra.add(code);
    startEdit(code, 'rate', true, '');
  });
  return el('div.fx-addrow', {}, markWrite(s));
}

// Cevirici: tutar ve iki para; yalniz okur
function convOut(fx) {
  const out = convEl && convEl.querySelector('[data-field="fx.conv.out"]');
  if (!out) return;
  const n = parseNum(conv.text);
  const v = n === null ? null : convert(n, conv.from, conv.to, fx);
  out.textContent = n === null ? t('yalnız sayı', 'numbers only') : v === null ? t('kur yok', 'no rate') : `= ${exactLabel(v, conv.to, fx)}`;
}

function paintConv(codes, fx) {
  const opts = [BASE, ...codes.filter((c) => c !== BASE)];
  if (!opts.includes(conv.from)) conv.from = BASE;
  if (!opts.includes(conv.to)) conv.to = opts.find((c) => c !== conv.from) || BASE;
  const sig = JSON.stringify([opts, conv.from, conv.to, t('tr', 'en')]);
  if (sig !== convSig) {
    convSig = sig;
    clear(convEl);
    const amt = el('input.input.fx-input.fx-conv-amt', { type: 'text', inputmode: 'decimal', dataset: { field: 'fx.conv.amount' }, 'aria-label': t('Tutar', 'Amount') });
    amt.value = conv.text;
    amt.addEventListener('input', () => { conv.text = amt.value; convOut(fxNow()); });
    const sel = (which) => {
      const s = el('select.input.fx-sel', { dataset: { field: `fx.conv.${which}` }, 'aria-label': which === 'from' ? t('Bu paradan', 'From') : t('Bu paraya', 'To') },
        ...opts.map((c) => el('option', { value: c }, c)));
      s.value = conv[which];
      s.addEventListener('change', () => { conv[which] = s.value; convOut(fxNow()); });
      return markLocal(s);
    };
    const swap = markLocal(el('button.btn.sm.ghost.fx-btn', {
      type: 'button', dataset: { field: 'fx.conv.swap' }, 'aria-label': t('Yer değiştir', 'Swap'),
      onclick: () => { const a = conv.from; conv.from = conv.to; conv.to = a; convSig = ''; paintConv(codes, fxNow()); },
    }, '⇄'));
    const chips = el('div.fx-acts.fx-conv-chips', {}, ...CONV_CHIPS.map((n) => markLocal(el('button.btn.sm.ghost.fx-btn', {
      type: 'button', dataset: { field: `fx.conv.chip.${n}` },
      onclick: () => { conv.text = M.groupedText(n); amt.value = conv.text; convOut(fxNow()); },
    }, M.moneyText(n)))));
    convEl.append(el('h6.fx-group-title', {}, t('Çevirici', 'Converter')),
      el('div.fx-acts', {}, markLocal(amt), sel('from'), swap, sel('to'), el('span.fx-conv-out', { dataset: { field: 'fx.conv.out' }, 'aria-live': 'polite' })),
      chips);
  }
  convOut(fx);
}

export function paintFx() {
  if (!host) return;
  const desk = isDesk();
  const state = desk ? store.raw : store.view();
  const fx = effectiveFx(fxNow());
  const date = gameDateNow();
  const rows = boardRows(state, fx, { extra: [...extra] });
  const sig = JSON.stringify([desk, fx, date, rows.map((r) => [r.code, r.users, r.loans]), selected, editing && { ...editing, text: '' }, editing ? editing.err : 0, fxLibReady(), t('tr', 'en')]);
  if (sig === lastSig) return;
  lastSig = sig;
  clear(topEl);
  const src = CUR && CUR.FX_SEED
    ? t('Başlangıç kurları: {s}, {d}. Oyundaki kurlar komitenin kurgusudur.', 'Starting rates: {s}, {d}. The rates in play are the fiction of the committee.',
      { s: CUR.FX_SEED.source, d: formatGameDate(CUR.FX_SEED.date) || CUR.FX_SEED.date })
    : t('Oyundaki kurlar komitenin kurgusudur.', 'The rates in play are the fiction of the committee.');
  topEl.append(el('p.fx-src', {}, src));
  if (desk) {
    topEl.append(el('p.fx-howto', {}, t('Kuru belirle: yeni değer olduğu gibi kabul edilir, ekonomi sarsılmaz. Kur şoku: para birden değer kaybeder ya da kazanır; enflasyon, ihracat ve ithalat etkilenir, etki 6 ayda yarıya iner.',
      'Set the rate: the new value is simply accepted and the economy is not shaken. Currency shock: the currency suddenly loses or gains value; inflation, exports and imports react and the effect halves in 6 months.')));
  }
  const govs = Object.fromEntries(Object.entries(state && isObj(state.govs) ? state.govs : {}).filter(([id]) => !offMap(state, id)));
  const ctx = { desk, date, govs };
  if (rows.length) topEl.append(el('ul.fx-list', {}, ...rows.map((r) => rowNode(r, fx, ctx))));
  else topEl.append(el('p.fx-empty', {}, t('Henüz para birimi yok: bir ülke durumunda para birimi seçilince burada görünür.', 'No currency yet: it appears here once a country status picks a currency.')));
  const codes = rows.filter((r) => r.perUsd !== null).map((r) => r.code);
  if (desk) {
    const add = addNode(rows, fx);
    if (add) topEl.append(add);
    const p = pairNode(codes, fx);
    if (p) topEl.append(p);
  }
  paintConv(codes, fx);
}

// ---------------------------------------------------------------- kartin para cipi (yan panel)

// Para cipi: "₺ TRY · 1 $ = 40 ₺"; acilir pencerede son degisim ve "Kurlar" baglantisi. Eski serbest ad ve bos para: null.
export function fxChip(code, { fx = fxNow(), desk = false } = {}) {
  const c = codeOf(code);
  if (!isFxCode(c, fx)) return null;
  const sym = currencyLabel(c, fx);
  const p = rateOf(fx, c);
  const rate = c === BASE ? t('taban para', 'base currency') : p === null ? t('kur yok', 'no rate') : rateText(c, fx, p);
  const chg = valueChange(fx, c);
  const pop = c === BASE
    ? t('Bütün kurlar 1 $ karşılığıyla yazılır.', 'Every rate is written against 1 $.')
    : p === null ? t('Bu paranın kuru belirlenmedi.', 'The rate of this currency is not set.')
      : chg === null ? rate : t('{r}, son değişim {v}', '{r}, last change {v}', { r: rate, v: pctText(chg, { signed: true }) });
  const det = el('details.fx-chip', {});
  det.append(
    markLocal(el('summary.fx-chip-sum', { dataset: { field: `fx.chip.${c}` } }, [sym && sym !== c ? sym : null, c].filter(Boolean).join(' '), ' · ', rate)),
    el('div.fx-chip-pop', {}, el('p', {}, pop), markLocal(el('button.btn.sm.fx-btn', {
      type: 'button', dataset: { field: `fx.chip.${c}.board` }, onclick: () => { det.open = false; openFxBoard(c); },
    }, desk && p === null && c !== BASE ? t('Kur belirle', 'Set a rate') : t('Kurlar', 'Exchange rates')))));
  return det;
}

// Yeniden cizim imzasi parcasi: kartin parasinin kuru ve listenin yuklenmesi (yan panel ve tesis paneli)
export function fxSig(code) {
  const c = codeOf(code);
  const fx = fxNow();
  const e = isObj(fx) && isObj(fx.rates) ? fx.rates[c] || null : null;
  return JSON.stringify([c, e, customOf(fx, c), fxLibReady()]);
}

// ---------------------------------------------------------------- kurulum

let paintTimer = null;
let inited = false;
// Baglamsiz cagri hicbir sey kurmaz (test ve modul kaydi). world-panel.js cagirir.
export function initFxPanel(c) {
  if (!c || !c.store) return;
  loadFxLib();
  if (inited) return;
  inited = true;
  store.on('change', (d) => {
    if (d && d.meta) return;
    if (!host || !host.parentNode) return;
    clearTimeout(paintTimer);
    paintTimer = setTimeout(paintFx, 0);
  });
  store.on('fxLib', () => repaint());
  store.on('countriesLoaded', () => repaint());
  onBeforeReload(() => { flushFxWrites(); }); // birlestirme penceresindeki adim sayfa kapanmadan gider
}
export const init = initFxPanel;
