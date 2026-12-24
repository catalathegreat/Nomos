// Zorby Map: kurgusal Model BM kriz haritasi. Savas sekmesinde "Bilanco / Tally" bolumu (SPEC-v15 4): masa oyununun
// uygulanmis catisma raporlarindan taraf (faction) basina kurgusal kayip tablosu. Yalniz tam yetkili Kriz Masasi gorur
// (war.js render fullAdmin denetler; taraf gozuyle bakarken ve sunumda yok). Hesap istemcide, Kriz Masasinin elindeki
// store.raw.battles ile (shared/casualty.js); yeni sunucu islemi yok, catisma kayitlari delegeye hic gitmez.
// Aralik kipi yalniz bu tarayicida (zorby.warTally); tur kimlikleri ve tarihler oturuma ozgudur, saklanmaz.
// Yerel denetimler (aralik, "Buyut", "Bultene gonder") sunucuya yazmaz: markLocal, baglanti yokken de calisir.
import { store } from '../store.js';
import { op } from '../api.js';
import { el, modal } from '../ui.js';
import { markLocal } from '../offline.js';
import { t } from '/shared/i18n.js';
import { mapSame, withPointName } from '/shared/given-names.js';
import { LIMITS } from '/shared/schema.js';
import { tallyReports, tallyText, UNKNOWN_FACTION } from '/shared/casualty.js';
import { manualRounds, previousRound } from '../rounds.js';
import { cleanDateInput, parseGameDate, fmtGameDate, dateErrorText } from '../gamedate.js';

export const LS_TALLY = 'zorby.warTally';
export const TALLY_MODES = ['all', 'sinceRound', 'rounds', 'gameDate'];
const TALLY_ERR_ID = 'war-tally-err';

const state = {
  mode: loadMode(),
  fromRound: '', // '' = oturumun basi
  toRound: '', // '' = simdi
  fromDate: '', // kutudaki metin (GG/AA/YYYY)
  toDate: '',
  rounds: null, // snapshot:list basliklari
  roundsState: 'idle', // idle | loading | ready | error
};
let roundsSeq = 0;
let deps = null; // war.js'in verdigi bolum kabugu yardimcilari
let liveDet = null;

export function loadMode() {
  try {
    const v = JSON.parse(globalThis.localStorage.getItem(LS_TALLY) || 'null');
    if (v && TALLY_MODES.includes(v.mode)) return v.mode;
  } catch { /* yerel depo kapali */ }
  return 'all';
}

function saveMode() {
  try { globalThis.localStorage.setItem(LS_TALLY, JSON.stringify({ mode: state.mode })); } catch { /* yerel depo kapali */ }
}

// Testler ve tarayici denetimi icin: ic durumu sifirlar (depodaki kip yeniden okunur)
export function resetTallyState() {
  Object.assign(state, { mode: loadMode(), fromRound: '', toRound: '', fromDate: '', toDate: '', rounds: null, roundsState: 'idle' });
  roundsSeq += 1;
  liveDet = null;
}

const fullAdmin = () => store.isAdmin() && !store.isViewingAs();
const needsRounds = (mode) => mode === 'sinceRound' || mode === 'rounds';
const at = (x) => (x && Number.isFinite(x.createdAt) ? x.createdAt : 0);
// Aralik secicilerindeki turlar: elle kaydedilmis, eskiden yeniye (rounds.js tanimi)
const roundList = () => manualRounds(state.rounds || []).slice().sort((a, b) => at(a) - at(b));
const roundName = (x) => (x ? (t(x.name || x.nameEn || '', x.nameEn || x.name || '') || t('(adsız kayıt)', '(untitled save point)')) : '');

// Secili kipten hesap araligi. { range } ya da { wait: 'rounds' | 'noRound' | 'order' | 'date' }
export function rangeFor(s = state) {
  if (s.mode === 'all') return { range: { kind: 'all' } };
  if (s.mode === 'gameDate') {
    const from = s.fromDate.trim() ? parseGameDate(s.fromDate) : null;
    const to = s.toDate.trim() ? parseGameDate(s.toDate) : null;
    if ((s.fromDate.trim() && !from) || (s.toDate.trim() && !to)) return { wait: 'date' };
    if (from && to && from > to) return { wait: 'dateOrder' };
    return { range: { kind: 'gameDate', from, to } };
  }
  if (!Array.isArray(s.rounds)) return { wait: 'rounds' }; // tazelenirken eski liste kullanilir
  if (s.mode === 'sinceRound') {
    const prev = previousRound(s.rounds);
    return prev ? { range: { kind: 'time', from: at(prev), to: null }, round: prev } : { wait: 'noRound' };
  }
  const list = manualRounds(s.rounds);
  const from = s.fromRound ? list.find((x) => x.id === s.fromRound) : null;
  const to = s.toRound ? list.find((x) => x.id === s.toRound) : null;
  const fromAt = from ? at(from) : null;
  const toAt = to ? at(to) : null;
  if (fromAt !== null && toAt !== null && toAt <= fromAt) return { wait: 'order' };
  return { range: { kind: 'time', from: fromAt, to: toAt } };
}

function itemFactions() {
  return new Map((store.raw.items || []).map((it) => [it.id, it.factionId]));
}

// Secili araliktaki bilanco; aralik hazir degilse null
export function currentTally() {
  const r = rangeFor();
  if (!r.range) return null;
  return tallyReports(store.raw.battles || [], {
    range: r.range, factions: store.raw.factions || [], itemFactions: itemFactions(), locale: t('tr', 'en'),
  });
}

export function tallyTextNow() {
  const tally = currentTally();
  return tally ? tallyText(tally) : '';
}

// war.js signature parcasi: araligi, tur listesini ve damgasiz eski raporlardaki ikonlarin bugunku tarafini izler
export function tallySignature() {
  const battles = store.raw.battles || [];
  const needed = new Set();
  for (const b of battles) {
    if (!b || b.applied !== true) continue;
    for (const x of Array.isArray(b.basis) ? b.basis : []) {
      if (x && (!b.unitFactions || !(x.itemId in b.unitFactions))) needed.add(x.itemId);
    }
  }
  const owners = (store.raw.items || []).filter((it) => needed.has(it.id)).map((it) => [it.id, it.factionId || '']);
  return JSON.stringify([
    state.mode, state.fromRound, state.toRound, state.fromDate, state.toDate, state.roundsState,
    (state.rounds || []).map((x) => [x.id, x.createdAt, x.name, x.nameEn, x.missing === true, x.auto === true]),
    battles.map((b) => [b.id, b.applied, b.appliedAt || 0, b.gameDate || '']), owners,
  ]);
}

// Tur listesi okuyucu (testler sahte okuyucu verir)
let listRounds = () => op('snapshot:list', {});
export function setRoundsLoader(fn) {
  listRounds = typeof fn === 'function' ? fn : () => op('snapshot:list', {});
}

async function loadRounds() {
  if (!needsRounds(state.mode) || state.roundsState === 'loading') return;
  const seq = ++roundsSeq;
  state.roundsState = 'loading';
  refresh();
  try {
    const r = await listRounds();
    if (seq !== roundsSeq) return;
    state.rounds = mapSame((r && Array.isArray(r.snapshots)) ? r.snapshots : [], withPointName);
    state.roundsState = 'ready';
  } catch {
    if (seq !== roundsSeq) return;
    state.roundsState = 'error';
  }
  refresh();
}

// Tur listesi degisti (bu ya da baska bir Kriz Masasi sekmesi turu kaydetti, sildi, geri yukledi; tur sonu penceresi
// dahil): "son kriz turundan beri" araligi yeni turu kullanir (SPEC-v15 2 "onceki tur" tek tanim; inceleme R2-1).
// Bolum ekrandaysa liste hemen tazelenir; degilse bir sonraki acilista (toggle ve ilk cizim zaten tazeler).
export function roundsChanged() {
  if (state.roundsState === 'loading') roundsSeq += 1; // eski istegin sonucu yeni listeyi ezmesin
  state.roundsState = 'idle';
  if (needsRounds(state.mode) && store.connected && liveDet && liveDet.isConnected && fullAdmin()) loadRounds();
}

// Yeni gunluk kaydi tur islemi mi (log.js ile ayni ipucu: kriz turu ve yedek islemleri). Tam durum (yeniden baglanma)
// da listeyi bayat sayar.
let logSeenT = null;
const ROUND_ACTION_RE = /^(snapshot|backup):/;
store.on('change', (d) => {
  if (!d || !(d.full || d.log)) return;
  const log =Array.isArray(store.raw.log) ? store.raw.log : [];
  const newest = log.reduce((m, e) => (e && Number(e.t) > m ? Number(e.t) : m), 0);
  const prev = logSeenT;
  logSeenT = newest;
  if (!store.isAdmin()) return;
  if (d.full) { if (prev !== null) roundsChanged(); return; }
  if (!d.log || prev === null) return;
  if (log.some((e) => e && Number(e.t) > prev && typeof e.action === 'string' && ROUND_ACTION_RE.test(e.action))) roundsChanged();
});

// Yerel degisiklikten sonra yalniz bu bolum yeniden kurulur; odak data-field ile geri verilir (war.js render kalibi)
function refresh() {
  if (!liveDet || !deps || !liveDet.isConnected || !fullAdmin()) return;
  const active = globalThis.document && globalThis.document.activeElement;
  const field = active && liveDet.contains(active) && active.dataset ? active.dataset.field : null;
  const old = liveDet;
  const next = tallySection(deps);
  if (old.parentNode) old.parentNode.replaceChild(next, old);
  if (!field) return;
  const target = next.querySelector(`[data-field="${field}"]`);
  if (target && typeof target.focus === 'function') target.focus({ preventScroll: true });
}

// ---------------------------------------------------------------- tablo

const COLUMNS = [
  { key: 'personnel', short: () => t('Kayıp', 'Casualties'), long: () => t('Kayıp (ölü, yaralı, esir)', 'Casualties (killed, wounded, captured)') },
  { key: 'killed', short: () => t('Ölü', 'Killed'), long: () => t('Ölü', 'Killed') },
  { key: 'wounded', short: () => t('Yaralı', 'Wounded'), long: () => t('Yaralı', 'Wounded') },
  { key: 'captured', short: () => t('Esir', 'Captured'), long: () => t('Esir', 'Captured') },
  { key: 'vehicles', short: () => t('Araç', 'Vehicles'), long: () => t('Araç kaybı (uçak ve gemi dahil)', 'Vehicles lost (incl. aircraft and ships)') },
  { key: 'civilians', short: () => t('Sivil', 'Civilians'), long: () => t('Sivil kayıp (ateşin yol açtığı, tahmini)', 'Civilian casualties (caused by fire, estimated)') },
];

// SPEC-v40 3 (D-03): bastan sona sifir olan sutun cizilmez (dar panelde Arac sutunu disarida kalmasin). Hepsi sifirsa Kayip kalir
function shownColumns(tally) {
  const used = COLUMNS.filter((c) => [...tally.rows, ...(c.key === 'civilians' ? tally.joint : []), tally.totals].some((r) => Number(r[c.key]) > 0));
  return used.length ? used : COLUMNS.slice(0, 1);
}

const fmt = (n) => (Number(n) || 0).toLocaleString(t('tr-TR', 'en-GB'), { maximumFractionDigits: 0 });

export function factionLabel(n) {
  if (!n || n.unknown || n.factionId === UNKNOWN_FACTION) return t('(tarafı belirsiz)', '(no party)');
  if (n.deleted) return n.name ? `${n.name} ${t('(silinmiş)', '(deleted)')}` : t('(silinmiş taraf)', '(deleted party)');
  return n.name || t('(adsız taraf)', '(unnamed party)');
}

function jointLabel(j) {
  const names = j.names.map(factionLabel);
  const and = t('ve', 'and');
  const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} ${and} ${names[names.length - 1]}` : names.join('');
  return `${list} ${t('(ortak)', '(joint)')}`;
}

export function rangeText(r = rangeFor()) {
  if (state.mode === 'all') return t('tüm oturum', 'whole session');
  if (state.mode === 'sinceRound') return r.round ? t('{name} kaydından beri', 'since the save point {name}', { name: roundName(r.round) }) : t('son kayıt noktasından beri', 'since the last save point');
  if (state.mode === 'rounds') {
    const list = manualRounds(state.rounds || []);
    const from = list.find((x) => x.id === state.fromRound);
    const to = list.find((x) => x.id === state.toRound);
    return t('{a} ile {b} arası', 'between {a} and {b}', {
      a: from ? roundName(from) : t('oturumun başı', 'session start'), b: to ? roundName(to) : t('şimdi', 'now'),
    });
  }
  const a = parseGameDate(state.fromDate);
  const b = parseGameDate(state.toDate);
  return t('oyun tarihi {a} - {b}', 'game date {a} - {b}', { a: a ? fmtGameDate(a) : '…', b: b ? fmtGameDate(b) : '…' });
}

// Ayni tablo panelde ve "Buyut" penceresinde (idSuffix kimlik cakismasin diye)
export function tallyTable(tally, { idSuffix = '' } = {}) {
  const capId = `war-tally-cap${idSuffix}`;
  const num = (v) => el('td.num', {}, fmt(v));
  const columns = shownColumns(tally);
  const head = el('tr', {},
    el('th', { scope: 'col' }, t('Taraf', 'Party')),
    ...columns.map((c) => el('th.num', { scope: 'col', title: c.long() },
      el('span', { 'aria-hidden': 'true' }, c.short()), el('span.sr-only', {}, c.long()))));
  const body = el('tbody', {},
    ...tally.rows.map((r) => el('tr', {}, el('th', { scope: 'row' }, factionLabel(r)), ...columns.map((c) => num(r[c.key])))),
    // ortak satirin personel ve arac kaydi yoktur: hucreler bos kalir ("0" yanlis sayi duyururdu)
    ...tally.joint.map((j) => el('tr.war-tally-joint', {}, el('th', { scope: 'row' }, jointLabel(j)),
      ...columns.map((c) => (c.key === 'civilians' ? num(j.civilians) : el('td.num', {}))))));
  const foot = el('tfoot', {}, el('tr', {}, el('th', { scope: 'row' }, t('Toplam', 'Total')), ...columns.map((c) => num(tally.totals[c.key]))));
  const table = el('table.rep-table.war-tally', {},
    el('caption.sr-only', { id: capId }, t('Taraf başına bilanço, {r}', 'Tally by party, {r}', { r: rangeText() })),
    el('thead', {}, head), body, foot);
  table.style.setProperty('--tally-cols', String(columns.length));
  return el('div.war-tally-scroll', { role: 'region', tabindex: '0', 'aria-labelledby': capId }, table);
}

// ---------------------------------------------------------------- bolum

function statusText(tally) {
  const parts = [t('{n} uygulanmış çatışma sayıldı.', tally.counted === 1 ? '1 applied battle counted.' : '{n} applied battles counted.', { n: fmt(tally.counted) })];
  if (tally.unapplied) parts.push(t('{n} uygulanmamış rapor sayılmadı.', tally.unapplied === 1 ? '1 report not applied, not counted.' : '{n} reports not applied, not counted.', { n: fmt(tally.unapplied) }));
  if (tally.noDate) parts.push(t('{n} raporda oyun tarihi yok, bu aralıkta sayılmadı.', tally.noDate === 1 ? '1 report has no game date and was not counted in this range.' : '{n} reports have no game date and were not counted in this range.', { n: fmt(tally.noDate) }));
  if (tally.untypedReports) parts.push(t('{n} eski raporda kayıp türü ayrımı yok; Kayıp sütunu onları da sayar.', tally.untypedReports === 1 ? '1 older report does not break casualties down; the Casualties column still counts them.' : '{n} older reports do not break casualties down; the Casualties column still counts them.', { n: fmt(tally.untypedReports) }));
  return parts.join(' ');
}

function waitText(wait) {
  if (wait === 'rounds') {
    return state.roundsState === 'error' || !store.connected
      ? t('Kayıt noktaları bağlantı gelince yüklenir.', 'Save points load once the connection is back.')
      : t('Kayıt noktaları yükleniyor…', 'Loading save points…');
  }
  if (wait === 'noRound') return t('Kayıt noktası yok: bu aralık için önce bir kayıt noktası alın.', 'There is no save point: take a save point first to use this range.');
  if (wait === 'order') return t('Bitiş kaydı başlangıçtan sonra olmalı.', 'The end save point must come after the start.');
  if (wait === 'dateOrder') return t('Bitiş tarihi başlangıçtan önce olamaz.', 'The end date cannot be before the start.');
  return dateErrorText();
}

function post() {
  const text = tallyTextNow();
  if (text) store.emit('bulletin:compose', text);
}

// SPEC-v22 2.10: Arac sutunundaki hava grubu payinin notu; yalniz pay varken (bolumde ve buyut penceresinde ayni metin)
function airWingNote(tally) {
  if (!(tally && tally.totals && tally.totals.airWing > 0)) return null;
  return el('p.war-note.war-tally-airwing', {}, t('Araç kaybına uçak gemisi hava gruplarından düşürülen ya da batan gemiyle giden {n} hava aracı dahildir. Hava grubu seçilmemiş gemilerin soyut hava grubu kalıcı olmadığından sayılmaz.',
    'Vehicles lost include {n} aircraft from carrier air wings, shot down or lost with their ship. The abstract air wing of a carrier without a chosen air wing is not permanent and is not counted.', { n: fmt(tally.totals.airWing) }));
}

// SPEC-v46 Y1: kisi kaybinin arac, ucak ve gemilerdeki payi
function crewNote(tally) {
  const n = tally && tally.totals ? tally.totals.crew : 0;
  return n > 0 ? el('p.war-note.war-tally-crew', {}, t('Kaybın {n} kişisi yok olan araç, uçak ve gemilerin mürettebatı.', n === 1 ? '1 of the casualties was the crew of a lost vehicle, aircraft or ship.' : '{n} of the casualties were crew of lost vehicles, aircraft and ships.', { n: fmt(n) })) : null;
}

export function openTallyWindow() {
  const tally = currentTally();
  if (!tally) return Promise.resolve(null);
  const body = el('div.war-tally-wide', {},
    el('p.war-note', {}, `${t('Aralık', 'Range')}: ${rangeText()}. ${statusText(tally)}`),
    tallyTable(tally, { idSuffix: '-wide' }));
  body.append(...[crewNote(tally), airWingNote(tally)].filter(Boolean));
  return modal({
    title: t('Bilanço', 'Tally'), body, wide: true, extraClass: 'war-tally-modal',
    actions: [
      // pencere once kapanir ki odak bulten kutusuna gecebilsin (battle.js haber bulteni kalibi)
      { label: t('Bültene gönder', 'Post to bulletin'), onClick: (ctx) => { ctx.close(null); post(); } },
      { label: t('Kapat', 'Close'), value: null },
    ],
  });
}

function select(field, labelText, options, value, onPick) {
  const s = markLocal(el('select.input.sm', {
    dataset: { field },
    onchange: (e) => onPick(e.target.value),
  }, ...options.map((o) => el('option', { value: o.value, disabled: o.disabled || undefined, selected: o.value === value || undefined }, o.label))));
  s.value = value;
  return el('label', {}, el('span', {}, labelText), s);
}

function dateBox(field, labelText, key) {
  const input = markLocal(el('input.input.sm', {
    type: 'text', inputmode: 'numeric', autocomplete: 'off', placeholder: t('GG/AA/YYYY', 'DD/MM/YYYY'), maxlength: '10',
    dataset: { field }, value: state[key],
    oninput: (e) => { const v = cleanDateInput(e.target.value, { typing: true }); if (v !== e.target.value) e.target.value = v; },
    // Tab ile cikinca odak once bir sonraki denetime gecsin; yeniden kurulum odagi oraya geri verir
    onchange: (e) => { state[key] = cleanDateInput(e.target.value); setTimeout(refresh, 0); },
  }));
  input.value = state[key];
  const bad = state[key].trim() && !parseGameDate(state[key]);
  // hata metni bolumdeki uyari satirindadir (war-tally-err); kutuya donen kullanici nedenini duysun (inceleme R3-12)
  if (bad) { input.setAttribute('aria-invalid', 'true'); input.setAttribute('aria-describedby', TALLY_ERR_ID); }
  return el('label', {}, el('span', {}, labelText), input);
}

function rangeControls() {
  const list = roundList();
  const noRound = state.roundsState === 'ready' && !list.length;
  const modes = [
    { value: 'all', label: t('Tüm oturum', 'Whole session') },
    { value: 'sinceRound', label: noRound ? t('Son kayıt noktasından beri (kayıt yok)', 'Since the last save point (no save points)') : t('Son kayıt noktasından beri', 'Since the last save point'), disabled: noRound && state.mode !== 'sinceRound' },
    { value: 'rounds', label: t('İki kayıt arası', 'Between two save points') },
    { value: 'gameDate', label: t('Oyun tarihi aralığı', 'Game date range') },
  ];
  const row = el('div.war-tally-range', {},
    select('tally.mode', t('Aralık', 'Range'), modes, state.mode, (v) => {
      state.mode = TALLY_MODES.includes(v) ? v : 'all';
      saveMode();
      // tur kipine her geciste liste tazelenir (bu arada yeni tur kaydedilmis olabilir); eski liste o sirada kullanilir
      if (needsRounds(state.mode)) { state.roundsState = 'idle'; loadRounds(); } else refresh();
    }));
  if (state.mode === 'rounds' && state.roundsState === 'ready') {
    const from = list.find((x) => x.id === state.fromRound);
    const to = list.find((x) => x.id === state.toRound);
    row.append(
      select('tally.from', t('Başlangıç', 'Start'), [
        { value: '', label: t('Oturumun başı', 'Session start') },
        ...list.map((x) => ({ value: x.id, label: roundName(x), disabled: to ? at(x) >= at(to) : false })),
      ], from ? from.id : '', (v) => { state.fromRound = v; refresh(); }),
      select('tally.to', t('Bitiş', 'End'), [
        ...list.map((x) => ({ value: x.id, label: roundName(x), disabled: from ? at(x) <= at(from) : false })),
        { value: '', label: t('Şimdi', 'Now') },
      ], to ? to.id : '', (v) => { state.toRound = v; refresh(); }));
  }
  if (state.mode === 'gameDate') {
    row.append(dateBox('tally.fromDate', t('Başlangıç', 'Start'), 'fromDate'), dateBox('tally.toDate', t('Bitiş', 'End'), 'toDate'));
  }
  return row;
}

// Bilanco basliginin tek satir ozeti (SPEC-v36 6.6; arac kaybi SPEC-v40 3, D-03): "2 tarafın kayıpları: 34 kişi, 39 araç ·
// 2 çatışma"; sifir olan kisim yazilmaz. Sayilmis catisma yoksa ne oldugunu soyler
export function tallySumText(tally) {
  if (!(tally && tally.counted)) return t('Uygulanan çatışmalardaki kayıplar', 'Losses in applied battles');
  const p = Array.isArray(tally.rows) ? tally.rows.length : 0;
  const { personnel, vehicles } = tally.totals;
  const k = [
    personnel > 0 ? t('{n} kişi', personnel === 1 ? '1 person' : '{n} people', { n: fmt(personnel) }) : null,
    vehicles > 0 ? t('{n} araç', vehicles === 1 ? '1 vehicle' : '{n} vehicles', { n: fmt(vehicles) }) : null,
  ].filter(Boolean).join(', ') || t('yok', 'none');
  const v = { p: fmt(p), k, n: fmt(tally.counted) };
  const one = tally.counted === 1;
  if (!p) return t('Kayıplar: {k} · {n} çatışma', one ? 'Losses: {k} · 1 battle' : 'Losses: {k} · {n} battles', v);
  if (p === 1) return t('{p} tarafın kayıpları: {k} · {n} çatışma', one ? 'Losses of 1 party: {k} · 1 battle' : 'Losses of 1 party: {k} · {n} battles', v);
  return t('{p} tarafın kayıpları: {k} · {n} çatışma', one ? 'Losses of {p} parties: {k} · 1 battle' : 'Losses of {p} parties: {k} · {n} battles', v);
}

// Bolum: war.js render() catismalarin hemen altina koyar (kurulum asamasinda hic eklemez)
export function tallySection(d) {
  deps = d;
  const { sectionBox, emptyState, svgIcon } = d; // "?" ipucu sectionBox'in help alaniyla gelir
  const battles = store.raw.battles || [];
  const anyApplied = battles.some((b) => b && b.applied === true);
  const r = rangeFor();
  const tally = r.range ? tallyReports(battles, { range: r.range, factions: store.raw.factions || [], itemFactions: itemFactions(), locale: t('tr', 'en') }) : null;
  const body = [];
  const icon = typeof svgIcon === 'function' ? svgIcon : () => null;
  if (!anyApplied) {
    body.push(emptyState('table', t('Henüz uygulanmış çatışma yok', 'No applied battles yet'),
      t('Bilanço yalnız haritaya uygulanmış raporları sayar.', 'The tally only counts reports applied to the map.')));
  } else {
    body.push(rangeControls());
    if (!tally) {
      const dateErr = r.wait === 'date' || r.wait === 'dateOrder';
      body.push(el('p.war-note.war-tally-wait', { role: dateErr ? 'alert' : 'status', ...(dateErr ? { id: TALLY_ERR_ID } : {}) }, waitText(r.wait)));
    } else {
      body.push(el('p.war-note.war-tally-status', { 'aria-live': 'polite' }, statusText(tally)));
      // SPEC-v44 1.6: dusen uygulanmis raporun toplami kalir, bilanco eksilmez
      if (battles.filter((b) => !b.total).length >= LIMITS.battles) {
        body.push(el('p.war-note.war-tally-full', {}, t('Kayıt dolu ({n} rapor): yeni simülasyonda en eski raporun ayrıntısı silinir. Uygulanmış çatışmanın tarihi, tarafları ve kayıp toplamı kalır; bilanço onu saymayı sürdürür.',
          'The record is full ({n} reports): a new simulation deletes the details of the oldest report. The date, parties and total losses of an applied battle stay, and the tally keeps counting it.', { n: LIMITS.battles })));
      }
      if (tally.rows.length || tally.joint.length) {
        body.push(tallyTable(tally));
        if (tally.totals.damaged > 0) {
          body.push(el('p.war-note', {}, t('Ayrıca {n} araç onarıma alındı.', tally.totals.damaged === 1 ? '1 more vehicle went to repair.' : '{n} more vehicles went to repair.', { n: fmt(tally.totals.damaged) })));
        }
        // SPEC-v22 2.10: tanimli hava grubunun kalici kaybi Arac sutunundadir; not yalniz varken (hava grupsuz bolum ayni)
        body.push(...[crewNote(tally), airWingNote(tally)].filter(Boolean));
      } else {
        body.push(el('p.war-note.war-tally-none', {}, t('Bu aralıkta uygulanmış çatışma yok.', 'No applied battles in this range.')));
      }
    }
    const has = !!(tally && tally.counted);
    body.push(el('div.war-tally-actions', {},
      markLocal(el('button.btn.sm', { type: 'button', dataset: { field: 'act.tallyPost' }, disabled: !has || undefined, onclick: post }, t('Bültene gönder', 'Post to bulletin'))),
      markLocal(el('button.btn.sm.ghost', { type: 'button', dataset: { field: 'act.tallyWide' }, disabled: !(tally && (tally.rows.length || tally.joint.length)) || undefined, onclick: () => openTallyWindow() },
        icon('table'), ` ${t('Büyüt', 'Enlarge')}`))));
    body.push(el('p.war-note.war-tally-privacy', {},
      t('Taslak "Sadece Kriz Masası" görünürlüğüyle açılır. Sayılar gizli birliklerin kayıplarını, adlar delegelerin görmediği tarafları da içerebilir; yayınlamadan önce kimlerin göreceğini seçin.',
        'The draft opens with "Crisis Staff only" visibility. The counts may include losses of hidden units and the names may include parties delegates cannot see; choose who can see it before publishing.')));
  }
  const det = sectionBox('tally', {
    title: t('Bilanço', 'Tally'),
    count: tally ? tally.counted : null,
    // SPEC-v36 6.6: baslik ne oldugunu kapaliyken de soyler; sayilar varken tek satir sonuc
    sum: tallySumText(tally),
    help: t('Bilanço yalnız haritaya uygulanmış raporları sayar. Kayıp: ölü, yaralı ve esir toplamı. Dönen yaralılar ve serbest bırakılan esirler düşülmez. Araç kaybına uçak ve gemi dahildir; onarıma giden araçlar ayrı yazılır. Sivil kayıp tahminidir ve ateşi açan tarafa yazılır.',
      'The tally only counts reports applied to the map. Casualties: killed, wounded and captured together. Returning wounded and released prisoners are not subtracted. Vehicles lost include aircraft and ships; vehicles sent to repair are listed separately. Civilian casualties are estimates and go to the party that opened fire.'),
  }, ...body);
  det.classList.add('war-tally-sec');
  // Yeniden acilinca tur listesi tazelenir. Tarayici acik kurulan <details> icin de toggle yayar; yalniz kapalidan
  // aciga gecis sayilir (yoksa yeniden kurulum yeni bir toggle dogurur, dongu olur)
  let wasOpen = det.open;
  det.addEventListener('toggle', () => {
    const opened = det.open && !wasOpen;
    wasOpen = det.open;
    if (opened && needsRounds(state.mode) && store.connected) { state.roundsState = 'idle'; loadRounds(); }
  });
  liveDet = det;
  if (det.open && needsRounds(state.mode) && state.roundsState === 'idle' && store.connected) setTimeout(loadRounds, 0);
  return det;
}
