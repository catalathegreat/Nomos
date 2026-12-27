// Oyun tarihi cipi (docs/SPEC-v6.md 4): haritanin ust ortasinda "GG/AA/YYYY · Gece · Yagmurlu". Herkes gorur, sunucu
// oturum ayarini (settings.gameDate, settings.conditions) herkese gonderdigi icin anlik guncellenir. Yalniz Kriz Masasi
// cipe tiklayip tarih, saat ve hava secer; delege ve "delege gozuyle bak" duzenleyemez, tarih yoksa cipi hic gormez.
// Tarih her dilde GG/AA/YYYY yazilir; yerel tarih kutusu tarayicinin bicimini dayatmasin diye metin kutusu esastir,
// takvim dugmesi gizli yerel seciciyi acar. SPEC-v37 4.3: kutuda "+1 gun / +1 hafta / +1 ay" hizli dugmeleri (yalniz Kriz Masasi);
// ayni session:update yolundan gider, kasa isleme tarih ilerleyince sunucuda bugunku gibi tetiklenir.
import { store } from './store.js';
import { op } from './api.js';
import { el, clear, guard, toast, modal, confirmBox } from './ui.js';
import { settleSkippedText } from './gov-model.js';
import { t, label, getLang } from '/shared/i18n.js';
import { daysBetween, SETTLE_DAYS_MAX } from '/shared/economy.js';
import { offMap } from '/shared/gov.js';
import { formatGameDate } from '/shared/schema.js';
import { agendaRows, dueBetween } from '/shared/agenda.js';

export const TIMES = [
  { key: 'day', label: 'Gündüz', labelEn: 'Day' },
  { key: 'night', label: 'Gece', labelEn: 'Night' },
];
export const WEATHERS = [
  { key: 'clear', label: 'Açık', labelEn: 'Clear' },
  { key: 'rain', label: 'Yağmurlu', labelEn: 'Rain' },
  { key: 'fog', label: 'Sisli', labelEn: 'Fog' },
  { key: 'storm', label: 'Fırtınalı', labelEn: 'Storm' },
];
const DEFAULT_CONDITIONS = { time: 'day', weather: 'clear' };
const eraOfSettings = (settings) => settings && settings.era === 'ancient' ? 'ancient' : 'modern';
const currentSettings = () => (store.view() && store.view().session && store.view().session.settings) || (store.raw.session && store.raw.session.settings) || {};
const currentEra = () => eraOfSettings(currentSettings());
const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

const CAL_SVG = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>';

let wrap = null;
let chip = null;
let pop = null;
let lastSig = '';

// ---------------------------------------------------------------- ortak yardimcilar (war.js ve battle.js de kullanir)

function validParts(y, m, d, { min = 1000, max = 9999 } = {}) {
  if (!(y >= min && y <= max && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return false;
  const dt = new Date(0);
  dt.setUTCHours(0, 0, 0, 0);
  dt.setUTCFullYear(y, m - 1, d);
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

// "YYYY-MM-DD" gecerli bir gun mu
export function isIsoDate(iso, opts = {}) {
  const m = ISO_RE.exec(String(iso || ''));
  if (!m) return false;
  const era = opts.era || (opts.settings ? eraOfSettings(opts.settings) : currentEra());
  return validParts(Number(m[1]), Number(m[2]), Number(m[3]), era === 'ancient' ? { min: 1, max: 2400 } : undefined);
}

// "YYYY-MM-DD" -> modern "GG/AA/YYYY"; antikte "GG/AA/YYYY BC" / "GG/AA/MÖ YYYY" (gosterim dili currentEra/getLang)
export function fmtGameDate(iso) {
  if (!isIsoDate(iso)) return '';
  const settings = currentSettings();
  return formatGameDate(iso, { era: eraOfSettings(settings), lang: getLang() });
}

// Tarih ayiraclari: bolu, nokta, tire, bosluk ve virgul (TR telefon klavyesinin ondalik tusu virguldur)
const DATE_SEP = '[/.,\\-\\s]';
const DATE_RE = new RegExp(`^\\s*(\\d{1,2})${DATE_SEP}(\\d{1,2})${DATE_SEP}(\\d{4})\\s*$`);
const DATE_DIGITS_RE = /^\s*(\d{2})(\d{2})(\d{4})\s*$/;

// "GG/AA/YYYY" -> "YYYY-MM-DD"; gecersizse null. Tek haneli gun ve ay olur (1/1/2026, 1.1.2026, 01-01-2026), ayiracsiz
// yalniz sekiz rakam (08112026). Antikte "GG/AA/YYYY BC" (EN) ya da "GG/AA/MÖ YYYY" (TR). Cip ve Savas sekmesindeki
// Kosullar kutusu ayni ayristiriciyi kullanir.
export function parseGameDate(text) {
  if (currentEra() === 'ancient') {
    const lang = getLang();
    const re = lang === 'en'
      ? /^\s*(\d{1,2})[\/.,\-\s](\d{1,2})[\/.,\-\s](\d{1,4})\s*BC\s*$/i
      : /^\s*(\d{1,2})[\/.,\-\s](\d{1,2})[\/.,\-\s]MÖ\s*(\d{1,4})\s*$/i;
    const m = re.exec(String(text || ''));
    if (!m) return null;
    const d = Number(m[1]);
    const mo = Number(m[2]);
    const bc = Number(m[3]);
    if (bc < 1 || bc > 2400) return null;
    const y = 2401 - bc;
    const iso = `${String(y).padStart(4, '0')}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    return isIsoDate(iso, { era: 'ancient' }) ? iso : null;
  }
  const s = String(text || '');
  const m = DATE_RE.exec(s) || DATE_DIGITS_RE.exec(s);
  if (!m) return null;
  const d = Number(m[1]);
  const mo = Number(m[2]);
  const y = Number(m[3]);
  if (!validParts(y, mo, d)) return null;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

// Yazarken metin kutusunun temizligi: rakam ve ayirac kalir, art arda ayirac teke iner. typing=true (imlec sonda, karakter
// eklendi) iken iki haneli gun ya da ay bitince ayirac kendiliginden eklenir: "08" -> "08/", "1/12" -> "1/12/". Tek haneli
// gun ya da ay icin kullanici ayiraci kendisi yazar ("1/"); eski maske bunu siliyordu (v6-arayuz bulgu 2).
export function cleanDateInput(raw, { typing = false } = {}) {
  const ancient = currentEra() === 'ancient';
  let s = String(raw ?? '')
    .replace(ancient ? /[^\d/.,\-\sBCMÖbcmö]/g : /[^\d/.,\-\s]/g, '')
    .replace(/^[/.,\-\s]+/, '')
    .replace(/([/.,\-\s])[/.,\-\s]+/g, '$1')
    .slice(0, ancient ? 18 : 10);
  if (typing) {
    const used = /[/.,\-\s]/.exec(s);
    const sep = used ? used[0] : '/';
    if (/^\d{2}$/.test(s) || new RegExp(`^\\d{1,2}${DATE_SEP}\\d{2}$`).test(s)) s += sep;
  }
  return s;
}

// Metin kutusu onaylaninca (Enter, odak cikisi, Tamam) ne olacagi. Bos kutu tarihi SILMEZ: eski degere doner (silme
// "Tarihi kaldir" dugmesiyledir). { action: 'keep' | 'invalid' | 'set', iso, text }
export function dateCommit(raw, currentIso) {
  const cur = isIsoDate(currentIso) ? currentIso : '';
  const s = String(raw ?? '').trim();
  if (!s) return { action: 'keep', iso: cur, text: fmtGameDate(cur) };
  const iso = parseGameDate(s);
  if (!iso) return { action: 'invalid', iso: cur, text: s };
  return { action: iso === cur ? 'keep' : 'set', iso, text: fmtGameDate(iso) };
}

export function dateErrorText() {
  if (currentEra() === 'ancient') {
    return t('Geçerli bir MÖ tarih yazın: GG/AA/MÖ YYYY (ör. 15/01/MÖ 200)', 'Enter a valid BC date: DD/MM/YYYY BC (e.g. 15/01/200 BC)');
  }
  return t('Geçerli bir tarih yazın: GG/AA/YYYY (ör. 15/01/2027 ya da 1.1.2027)', 'Enter a valid date: DD/MM/YYYY (e.g. 15/01/2027 or 1.1.2027)');
}

export function gameDateOf() {
  const s = store.raw.session && store.raw.session.settings;
  return s && isIsoDate(s.gameDate) ? s.gameDate : '';
}

export function conditionsOf(cond) {
  const src = cond !== undefined ? cond : (store.raw.session && store.raw.session.settings && store.raw.session.settings.conditions);
  const c = src && typeof src === 'object' ? src : {};
  return {
    time: TIMES.some((x) => x.key === c.time) ? c.time : DEFAULT_CONDITIONS.time,
    weather: WEATHERS.some((x) => x.key === c.weather) ? c.weather : DEFAULT_CONDITIONS.weather,
  };
}

// SPEC-v17 B (U-2): gosterim icin gorunumden okuyan esler. gameDateOf / conditionsOf duzenleyicilerin girdisidir ve
// canli (ham) durumu okumaya devam eder; tur onizlemesinde yalniz tarih cipi ve sunum basligi turun tarihini gosterir.
export function viewGameDate() {
  const v = store.view();
  const s = v && v.session && v.session.settings;
  return s && isIsoDate(s.gameDate) ? s.gameDate : '';
}

export function viewConditions() {
  const v = store.view();
  const s = v && v.session && v.session.settings;
  return conditionsOf(s && s.conditions && typeof s.conditions === 'object' ? s.conditions : {});
}

export function timeLabel(key) {
  return label(TIMES.find((x) => x.key === key)) || key || '';
}

export function weatherLabel(key) {
  return label(WEATHERS.find((x) => x.key === key)) || key || '';
}

// "Gece · Yağmurlu". all=false iken varsayilan (gunduz, acik) yazilmaz
export function conditionsText(cond, { all = false } = {}) {
  const c = conditionsOf(cond);
  const parts = [];
  if (all || c.time !== DEFAULT_CONDITIONS.time) parts.push(timeLabel(c.time));
  if (all || c.weather !== DEFAULT_CONDITIONS.weather) parts.push(weatherLabel(c.weather));
  return parts.join(' · ');
}

// Tarih ilerleyince sunucu kasalari isler; isleyemedigi kartlari (settle.skipped) kisa uyariyla bildirir (son inceleme).
// data: session:update yaniti ya da { settle }. Doner: gosterilen metin ya da ''. Ad pencere modulunden (dongu olmasin diye gec yukleme).
// SPEC-v39 4.6 adim 3 (inceleme A2): kuru eksik oldugu icin faizi ve vadesi islenmeyen borc kalemleri (settle.skippedLoans) de
// ayni uyariya eklenir: "Türkiye: 1 borç kaleminin faizi ve vadesi işlenmedi (kur yok: KPW)".
export async function noticeSettleSkipped(data) {
  const skipped = data && data.settle && Array.isArray(data.settle.skipped) ? data.settle.skipped : [];
  const loans = data && data.settle && Array.isArray(data.settle.skippedLoans) ? data.settle.skippedLoans : [];
  if (!skipped.length && !loans.length) return '';
  let nameOf = (x) => x;
  try { nameOf = (await import('./gov-dialog.js')).ownerName; } catch { /* ad okunamadi: kod yazilir */ }
  const parts = [];
  if (skipped.length) parts.push(settleSkippedText(skipped, nameOf));
  for (const x of loans.slice(0, 5)) {
    if (!x || typeof x.id !== 'string' || !Array.isArray(x.k) || !x.k.length) continue;
    const card = store.raw && store.raw.govs ? store.raw.govs[x.id] : null;
    const list = card && Array.isArray(card.loans) ? card.loans : [];
    const codes = [...new Set(x.k.map((k) => (list.find((l) => l && l.k === k) || {}).cur).filter(Boolean))];
    const own = card && typeof card.currency === 'string' && /^[A-Z]{3}$/.test(card.currency) ? card.currency : '';
    let name = x.id;
    try { name = nameOf(x.id) || x.id; } catch { /* kod yazilir */ }
    parts.push(t('{c}: {n} borç kaleminin faizi ve vadesi işlenmedi (kur yok{codes}). Kur tahtasından kuru belirleyin.',
      x.k.length === 1 ? '{c}: the interest and due date of 1 debt item were not processed (no rate{codes}). Set the rate on the rate board.'
        : '{c}: the interest and due dates of {n} debt items were not processed (no rate{codes}). Set the rate on the rate board.',
      { c: name, n: x.k.length, codes: (() => { const c = (codes.length ? codes : [own]).filter(Boolean); return c.length ? `: ${c.join(', ')}` : ''; })() }));
  }
  const text = parts.filter(Boolean).join(' ');
  if (text) toast(text, 'warn', 12000);
  return text;
}

// v37 inceleme D5: yoldaki tarih istekleri (metin, takvim, silme, hizli dugme). Sayi sifir degilken hizli dugmeler pasif:
// "+1 hafta" yazilip onaylanmamis tarihin istegiyle yarisip eski tarihten hesaplanmaz (sunucu sirayla isler, kasalar ileri
// tarihe islenip tarih geri donerdi). Sunucu yamayi yanittan once yollar: istek donunce store onaylanan tarihi tasir.
let datePending = 0;

// SPEC-v41 5.4: tarih ilerleyince ulkeler arasinda multeci gectiyse ya da kitlik ve salgin can aldiysa (SPEC-v46 O16) masaya kisa ozet (yalniz istegi gonderen masa; delege ulkesinin
// penceresindeki satiri okur). data: session:update yaniti ya da { settle }. Doner: gosterilen metin ya da ''
export async function noticeMoves(data) {
  const moves = data && data.settle && Array.isArray(data.settle.moves) ? data.settle.moves : [];
  const tolls = data && data.settle && Array.isArray(data.settle.tolls) ? data.settle.tolls : [];
  if (!moves.length && !tolls.length) return '';
  const [P, G] = await Promise.all([import('./gov-policy.js'), import('./gov-dialog.js')]).catch(() => []);
  const text = P ? [P.movesText(moves, G.ownerName), P.tollsText(tolls, G.ownerName)].filter(Boolean).join(' ') : '';
  if (text) toast(text, 'info', 12000, { slot: 'moves' }); // art arda +1 ay: yalniz sonuncusu durur
  return text;
}

// SPEC-v44 1.5: bu ilerlemede teslim sinirina gelen kusatilmis birlikler (yalniz istegi gonderen masa). Doner: gosterilen metin ya da ''
export async function noticeSiege(data) {
  const ids = data && data.siege && Array.isArray(data.siege.surrender) ? data.siege.surrender : [];
  const items = ids.map((id) => store.rawItem(id)).filter(Boolean);
  if (!items.length) return '';
  const { focusItem, itemTitle } = await import('./render.js');
  const rest = items.length - 3;
  const list = items.slice(0, 3).map((it) => itemTitle(it)).join(', ');
  const names = rest > 0 ? t('{l} ve {n} birlik daha', '{l} and {n} more', { l: list, n: rest }) : list;
  const text = t('Teslim olabilir: {l}. Uzun süredir ikmalsiz.', 'May surrender: {l}. Long without supply.', { l: names });
  toast(text, 'warn', 12000, { slot: 'siege', action: { label: t('Haritada göster', 'Show on map'), onClick: () => focusItem(items[0].id) } });
  return text;
}

// ---------------------------------------------------------------- SPEC-v40 BR-02: buyuk atlayis ve geriye yazilan tarih

export const JUMP_ASK_DAYS = 366; // bundan uzun ileri atlayis onay ister

// Tarih degisikliginin ulke durumlarina etkisi (saf). raw: store.raw. Doner { from, to, days, jump: islenecek ulke sayisi (ileri),
// behind: islenmis gunu yeni tarihin ilerisinde kalan ulke sayisi, last: o ulkelerin en ileri islenmis gunu }. Haritada gizli ulke sayilmaz.
export function dateImpact(raw, from, to) {
  const cards = Object.entries((raw && raw.govs) || {}).filter(([id, c]) => c && isIsoDate(c.settledThrough) && !offMap(raw, id)).map(([, c]) => c.settledThrough);
  const start = isIsoDate(from) ? from : cards.slice().sort()[0] || '';
  const ahead = cards.filter((d) => d > to).sort();
  return { from: start, to, days: start ? daysBetween(start, to) : 0, jump: cards.filter((d) => d < to).length, behind: ahead.length, last: ahead.at(-1) || '' };
}

function yearsText(days) {
  const y = Math.round((days / 365.25) * 10) / 10;
  return y.toLocaleString(getLang() === 'en' ? 'en-GB' : 'tr-TR');
}

// Sekmenin sirasinin basindaki adim oyun tarihini ileri aldiysa { from, to } (server/undo.js stepMeta), degilse null
export function lastAdvance(history, now) {
  const g = history && history.undoStep && history.undoStep.gameDate;
  return g && isIsoDate(g.from) && isIsoDate(g.to) && g.from < g.to && g.to === now ? g : null;
}

// Tarih yazilmadan once sorulacaklar. Doner: soru yoksa {} (istek bekletilmez), varsa sozu: istege eklenecek alanlar ya da null
// (vazgecildi ya da is bitti)
function askDate(iso) {
  const now = gameDateOf();
  const im = dateImpact(store.raw, now, iso);
  if ((!now || iso > now) && im.jump && im.days > JUMP_ASK_DAYS) {
    const v = { a: fmtGameDate(im.from), b: fmtGameDate(iso), y: yearsText(im.days), n: im.jump };
    return confirmBox(im.days > SETTLE_DAYS_MAX
      ? t('Oyun tarihi {a} gününden {b} gününe, {y} yıl ileri gidecek. Bir seferde en çok 10 yıl işlenir: {n} ülkenin ekonomisi işlenmez, bugünkü hâliyle kalır. Devam edilsin mi?',
        v.n === 1 ? 'The game date will move {y} years forward, from {a} to {b}. At most 10 years are processed at once: the economy of 1 country will not be processed and stays as it is. Continue?'
          : 'The game date will move {y} years forward, from {a} to {b}. At most 10 years are processed at once: the economies of {n} countries will not be processed and stay as they are. Continue?', v)
      : t('Oyun tarihi {a} gününden {b} gününe, {y} yıl ileri gidecek. {n} ülkenin ekonomisi {y} yıl işlenecek. Devam edilsin mi?',
        v.n === 1 ? 'The game date will move {y} years forward, from {a} to {b}. {y} years will be processed for the economy of 1 country. Continue?'
          : 'The game date will move {y} years forward, from {a} to {b}. {y} years will be processed for the economies of {n} countries. Continue?', v),
    { okLabel: t('Tarihi ilerlet', 'Advance the date') }).then((ok) => (ok ? {} : null));
  }
  if (now && iso < now && im.behind) return askBack(iso, now, im);
  return {};
}

// Tarih islenmis gunun gerisine yaziliyor: "Son ilerlemeyi geri al" (bu sekmenin son adimi tarih ilerletmeyse) ya da "buradan devam et"
async function askBack(iso, now, im) {
  const last = lastAdvance(store.history, now);
  const body = el('div.zm-gd-back', {},
    el('p', {}, t('{n} ülkenin ekonomisi {d} gününe kadar işlendi. Oyun tarihi {b} olunca ülkeler ne olsun?',
      im.behind === 1 ? 'The economy of 1 country was processed up to {d}. What should happen to it when the game date becomes {b}?'
        : 'The economies of {n} countries were processed up to {d}. What should happen to them when the game date becomes {b}?', { n: im.behind, d: fmtGameDate(im.last), b: fmtGameDate(iso) })),
    last ? el('p.hint', {}, t('"Son ilerlemeyi geri al": tarih, kasalar ve bütün değerler {a} gününe döner.', '"Undo the last advance": the date, the treasuries and all values return to {a}.', { a: fmtGameDate(last.from) }),
      iso > last.from ? ` ${t('Sonra {b} gününe kadar yeniden işlenir.', 'Then they are processed again up to {b}.', { b: fmtGameDate(iso) })}` : '') : null,
    el('p.hint', {}, t('"Bugünkü hâlleriyle buradan devam et": kasalar ve değerler olduğu gibi kalır, ekonomi {b} gününden sürer.', '"Continue from here as they are": the treasuries and values stay as they are and the economy goes on from {b}.', { b: fmtGameDate(iso) })));
  const pick = await modal({
    title: t('Tarih geriye alınıyor', 'Moving the date back'), body,
    actions: [
      { label: t('Vazgeç', 'Cancel'), value: null },
      ...(last ? [{ label: t('Son ilerlemeyi geri al', 'Undo the last advance'), value: 'undo' }] : []),
      { label: t('Bugünkü hâlleriyle buradan devam et', 'Continue from here as they are'), value: 'here', kind: last ? '' : 'primary' },
    ],
  });
  if (pick === 'here') return { fromHere: true };
  if (pick === 'undo') {
    await (await import('./undo.js')).runHistory('undo');
    if (gameDateOf() === last.from && iso > last.from) return {}; // dogru tarihe kadar yeniden islenir
  }
  return null;
}

// Tarih yazildi ama ekonomisi ilerideki bir gune kadar islenmis ulkeler kaldi: sessiz durmasin
function noticeBehind(iso) {
  const im = dateImpact(store.raw, '', iso);
  if (!im.behind) return;
  toast(t('{n} ülkenin ekonomisi duruyor: {d} gününe kadar işlenmişti. Ülke durumu penceresindeki "Bugünkü hâlleriyle buradan devam et" düğmesi sürdürür.',
    im.behind === 1 ? 'The economy of 1 country is standing still: it was already processed up to {d}. "Continue from here as they are" in the country status window resumes it.'
      : 'The economies of {n} countries are standing still: they were already processed up to {d}. "Continue from here as they are" in the country status window resumes them.', { n: im.behind, d: fmtGameDate(im.last) }), 'warn', 9000);
}

let asking = false; // onay penceresi acikken ikinci tarih istegi gitmez, tarih kutusu kapanmaz

// iso bos ise tarih kaldirilir (sunucu gecersiz tarihi atar). typing: kutuda secerken olusan ara deger olabilir (tek geri al adimi)
export async function setGameDate(iso, { typing = false } = {}) {
  if ((iso && !isIsoDate(iso)) || asking) return undefined;
  datePending++;
  syncPopover();
  try {
    let extra = {};
    if (iso) {
      extra = askDate(iso);
      if (typeof extra.then === 'function') {
        asking = true;
        try { extra = await extra; } finally { asking = false; }
      }
      if (!extra) return undefined;
    }
    const r = await guard(op('session:update', { patch: { settings: { gameDate: iso || '' } }, ...extra, ...(typing ? { typing: true } : {}) }));
    if (r) await noticeSettleSkipped(r);
    if (r) await noticeMoves(r);
    if (r) await noticeSiege(r);
    if (r && iso && !extra.fromHere) noticeBehind(iso);
    return r;
  } finally {
    datePending--;
    syncPopover();
  }
}

// ---------------------------------------------------------------- hizli ilerletme (SPEC-v37 4.3)

export const QUICK_STEPS = Object.freeze([
  Object.freeze({ key: 'day', days: 1 }),
  Object.freeze({ key: 'week', days: 7 }),
  Object.freeze({ key: 'month', months: 1 }),
]);

export function quickStepLabel(key) {
  if (key === 'day') return t('+1 gün', '+1 day');
  if (key === 'week') return t('+1 hafta', '+1 week');
  if (key === 'month') return t('+1 ay', '+1 month');
  return '';
}

// "YYYY-MM-DD" + { days, months } -> "YYYY-MM-DD" ya da '' (gecersiz giris ya da 9999 sonrasi). Ay eklemede gun ayin son gunune
// kirpilir: 31 Ocak + 1 ay = 28 Subat (artik yilda 29 Subat), 31 Mart + 1 ay = 30 Nisan.
export function shiftGameDate(iso, { days = 0, months = 0 } = {}) {
  const ancient = currentEra() === 'ancient';
  const opts = ancient ? { era: 'ancient' } : undefined;
  if (!isIsoDate(iso, opts)) return '';
  let [y, m, d] = String(iso).split('-').map(Number);
  if (months) {
    const total = y * 12 + (m - 1) + Math.trunc(months);
    y = Math.floor(total / 12);
    m = total - y * 12 + 1;
    const end = new Date(0);
    end.setUTCHours(0, 0, 0, 0);
    end.setUTCFullYear(y, m, 0); // m. ayin son gunu
    const last = end.getUTCDate();
    if (d > last) d = last;
  }
  const dt = new Date(0);
  dt.setUTCHours(0, 0, 0, 0);
  dt.setUTCFullYear(y, m - 1, d);
  dt.setUTCDate(dt.getUTCDate() + Math.trunc(days));
  const out = `${String(dt.getUTCFullYear()).padStart(4, '0')}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
  return isIsoDate(out, opts) ? out : '';
}

// Hizli dugme: onaylanmis tarihi bir adim ileri alir. Tarih yoksa, yetki yoksa ya da bir tarih istegi yoldaysa bir sey
// gondermez (undefined doner). Taban store'daki tarih: istek yokken o son onaylanan tarihtir (D5).
// Kutuda yazilip onaylanmamis bir tarih varsa (popRefs.typed: Enter'a basilmadan dugmeye gecildi; Safari dugmeye odak
// vermedigi icin change gelmez) once o onaylanir ve bu basis onu gonderir; yazilan tarih kaybolmaz, ustune bir adim
// eklenmez. Gecersiz yaziysa hata gorunur, yazi kalir, hicbir sey gitmez.
export async function advanceGameDate(key) {
  const step = QUICK_STEPS.find((x) => x.key === key);
  const base = gameDateOf();
  if (!step || !base || !canEditDate() || datePending) return undefined;
  if (popRefs && popRefs.typed) return commitText();
  const next = shiftGameDate(base, step);
  if (!next) return undefined;
  return setGameDate(next);
}

// Yalniz degisen alan gider: sunucu kismi kosulu eskisiyle birlestirir (normalizeSettings). Butun nesneyi gondermek, ilk
// yama donmeden ikinci secim yapilinca ilkini geri alirdi.
export function setConditions(patch) {
  return guard(op('session:update', { patch: { settings: { conditions: { ...patch } } } }));
}

function canEditDate() {
  return store.isAdmin() && !store.isViewingAs();
}

// ---------------------------------------------------------------- cip

function chipParts() {
  const settings = currentSettings();
  const date = formatGameDate(viewGameDate(), { era: eraOfSettings(settings), lang: getLang() });
  const cond = conditionsText(viewConditions());
  return { date, cond };
}

function render() {
  if (!chip) return;
  const editable = canEditDate();
  const { date, cond } = chipParts();
  const sig = JSON.stringify([editable, date, cond, store.raw.me && store.raw.me.id]);
  if (sig === lastSig) return;
  lastSig = sig;
  const empty = !date && !cond;
  // delege tarih ve kosul yoksa cipi hic gormez; Kriz Masasi "Tarih ekle" gorur
  const shown = editable || !empty;
  chip.hidden = !shown;
  wrap.classList.toggle('has-game-date', shown);
  if (!editable) closePopover();
  clear(chip);
  chip.classList.toggle('editable', editable);
  chip.classList.toggle('add', editable && !date);
  if (editable) {
    chip.setAttribute('role', 'button');
    chip.tabIndex = 0;
    chip.setAttribute('aria-haspopup', 'dialog');
    chip.setAttribute('aria-expanded', pop ? 'true' : 'false');
    chip.title = t('Oyun tarihini ve koşulları değiştir', 'Change the game date and conditions');
  } else {
    chip.removeAttribute('role');
    chip.removeAttribute('tabindex');
    chip.removeAttribute('aria-haspopup');
    chip.removeAttribute('aria-expanded');
    chip.title = t('Oyun tarihi', 'Game date');
  }
  chip.append(el('span.zm-gd-ico', { html: CAL_SVG }));
  const parts = [];
  if (date) parts.push(el('span.zm-gd-date', {}, date));
  else if (editable) parts.push(el('span.zm-gd-add', {}, t('Tarih ekle', 'Add a date')));
  if (cond) parts.push(el('span.zm-gd-cond', {}, cond));
  parts.forEach((p, i) => {
    if (i) chip.append(el('span.zm-gd-sep', { 'aria-hidden': 'true' }, '·'));
    chip.append(p);
  });
  if (pop) syncPopover();
}

// ---------------------------------------------------------------- duzenleme kutusu (yalniz Kriz Masasi)

let popRefs = null;

function selectOf(list, value, aria, onChange) {
  const sel = el('select.input.sm', { 'aria-label': aria, onchange: () => onChange(sel.value) },
    ...list.map((x) => el('option', { value: x.key }, label(x))));
  sel.value = value;
  return sel;
}

function syncPopover() {
  if (!popRefs) return;
  const iso = gameDateOf();
  const c = conditionsOf();
  // yazilmakta olan kutuya dokunulmaz; baska bir Kriz Masasi sekmesinin degisikligi odak yokken gelir. Tarih istegi yoldayken
  // de dokunulmaz: kutu gonderilen tarihi gosterir, store eskisini; istek donunce (finally) onaylanan tarih yazilir. Odakta
  // ama yazilmamis kutu tazelenir: yoksa hizli dugmeden sonra (Safari'de odak kutuda kalir) eski tarihi gosterirdi
  if (!datePending && (document.activeElement !== popRefs.text || !popRefs.typed)) {
    popRefs.text.value = fmtGameDate(iso);
    popRefs.text.classList.remove('invalid');
    popRefs.error.hidden = true;
  }
  popRefs.native.value = iso;
  popRefs.clearBtn.disabled = !iso;
  // hizli dugmeler: tarih yoksa pasif ve nedeni yazili; bir tarih istegi donene kadar da pasif (ikinci tik eski tarihten
  // hesaplanip ayni gunu yeniden gondermesin; D5). Istek surerken disabled degil aria-disabled: odaktaki dugme disabled
  // olunca tarayici odagi govdeye birakir, klavye kullanicisi yerini kaybederdi (D13). Tik advanceGameDate'te yok sayilir.
  const busy = datePending > 0;
  for (const b of popRefs.quick) {
    b.disabled = !iso;
    if (iso && busy) b.setAttribute('aria-disabled', 'true'); else b.removeAttribute('aria-disabled');
    b.style.opacity = iso && busy ? 'var(--disabled-opacity, 0.45)' : '';
    if (iso) b.removeAttribute('title'); else b.title = quickNoDateText();
  }
  popRefs.quickNote.hidden = !!iso;
  if (document.activeElement !== popRefs.time) popRefs.time.value = c.time;
  if (document.activeElement !== popRefs.weather) popRefs.weather.value = c.weather;
  paintDue();
}

// SPEC-v44 2.2: bugunden verilen gune kadar gunu gelecek isler. Yazan modul yalniz is varsa iner. Tarihi ilerlet penceresi
// (roundend.js) de kullanir. Doner { node, show(until) }; until bos ise kutu bosalir
let AG = null;
export function dueBox() {
  const node = el('div.ag-due-host', {});
  let until = '';
  const paint = () => { const x = AG && until ? AG.dueList(until) : null; clear(node); if (x) node.append(x); };
  return { node, show(to) {
    until = to || '';
    if (!AG && until && dueBetween(agendaRows(store.raw), gameDateOf(), until).length) import('./agenda-panel.js').then((m) => { AG = m; paint(); }, () => {});
    paint();
  } };
}
// Cipin kutusu: yazilan gune, yoksa bir aya kadar
function paintDue() {
  if (!popRefs) return;
  const typed = parseGameDate(popRefs.text.value);
  popRefs.due.show(typed && typed > gameDateOf() ? typed : shiftGameDate(gameDateOf(), { months: 1 }));
}

function quickNoDateText() {
  return t('Önce bir oyun tarihi girin; hızlı düğmeler tarihi ondan ileri alır.', 'Enter a game date first; the quick buttons move it forward from there.');
}

// Doner: gonderilen istegin sozu ya da undefined (gecersiz ya da degismemis tarih)
function commitText() {
  if (!popRefs || asking) return undefined;
  const { text, error } = popRefs;
  const res = dateCommit(text.value, gameDateOf());
  if (res.action === 'invalid') {
    text.classList.add('invalid');
    error.hidden = false;
    return undefined;
  }
  text.classList.remove('invalid');
  error.hidden = true;
  text.value = res.text;
  popRefs.typed = false;
  return res.action === 'set' ? setGameDate(res.iso) : undefined;
}

function openPopover() {
  if (pop || !canEditDate()) return;
  const initialSettings = currentSettings();
  const initialAncient = eraOfSettings(initialSettings) === 'ancient';
  const text = el('input.input.sm.zm-gd-text', {
    // decimal: telefon klavyesinde rakamla birlikte nokta ya da virgul de cikar (numeric yalniz rakam verir)
    type: 'text', inputMode: 'decimal', maxLength: initialAncient ? 18 : 10, autocomplete: 'off',
    placeholder: initialAncient ? t('GG/AA/MÖ YYYY', 'DD/MM/YYYY BC') : t('GG/AA/YYYY', 'DD/MM/YYYY'),
    'aria-label': initialAncient ? t('Oyun tarihi (GG/AA/MÖ YYYY)', 'Game date (DD/MM/YYYY BC)') : t('Oyun tarihi (GG/AA/YYYY)', 'Game date (DD/MM/YYYY)'),
    oninput: (e) => {
      const atEnd = text.selectionStart === text.value.length;
      const typing = atEnd && !!e && typeof e.inputType === 'string' && e.inputType.startsWith('insert') && e.inputType !== 'insertFromPaste';
      const cleaned = cleanDateInput(text.value, { typing });
      if (cleaned !== text.value) {
        text.value = cleaned;
        if (atEnd) text.setSelectionRange(cleaned.length, cleaned.length);
      }
      text.classList.remove('invalid');
      popRefs.error.hidden = true;
      popRefs.typed = true; // D5: kullanici yazdi, onaylanana kadar kutu kirli
      paintDue();
    },
    onchange: commitText,
    onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); commitText(); } },
  });
  // yerel takvim: gorunmez kutu, takvim dugmesi acar; secilen gun metin kutusuna GG/AA/YYYY olarak yazilir
  const settings = currentSettings();
  const ancient = eraOfSettings(settings) === 'ancient';
  const native = el('input.zm-gd-native', {
    type: 'date', tabIndex: -1, 'aria-hidden': 'true', min: ancient ? '0001-01-01' : '1000-01-01', max: ancient ? '2400-12-31' : '9999-12-31', hidden: ancient,
    onchange: () => {
      if (!isIsoDate(native.value)) return;
      text.value = fmtGameDate(native.value);
      text.classList.remove('invalid');
      popRefs.error.hidden = true;
      popRefs.typed = false;
      if (native.value !== gameDateOf()) setGameDate(native.value, { typing: true });
    },
  });
  const calBtn = el('button.icon-btn.zm-gd-cal', {
    type: 'button', hidden: ancient, title: t('Takvimden seç', 'Pick from the calendar'), 'aria-label': t('Takvimden seç', 'Pick from the calendar'),
    html: CAL_SVG,
    onclick: () => {
      native.value = gameDateOf() || parseGameDate(text.value) || '';
      try {
        if (typeof native.showPicker === 'function') native.showPicker(); else native.click();
      } catch { native.focus(); }
    },
  });
  const clearBtn = el('button.btn.sm', {
    type: 'button',
    onclick: () => {
      text.value = '';
      text.classList.remove('invalid');
      popRefs.error.hidden = true;
      popRefs.typed = false;
      setGameDate('');
    },
  }, t('Tarihi kaldır', 'Remove the date'));
  const error = el('div.zm-gd-error', { role: 'alert', hidden: true }, dateErrorText());
  const quick = QUICK_STEPS.map((st) => el('button.btn.sm.zm-gd-step', {
    type: 'button', dataset: { step: st.key }, onclick: () => { advanceGameDate(st.key); },
  }, quickStepLabel(st.key)));
  const quickNote = el('p.zm-gd-quick-note', { id: 'zm-gd-quick-note', hidden: true }, quickNoDateText());
  for (const b of quick) b.setAttribute('aria-describedby', 'zm-gd-quick-note');
  const c = conditionsOf();
  const time = selectOf(TIMES, c.time, t('Saat', 'Time of day'), (v) => setConditions({ time: v }));
  const weather = selectOf(WEATHERS, c.weather, t('Hava', 'Weather'), (v) => setConditions({ weather: v }));
  popRefs = { text, native, clearBtn, error, time, weather, quick, quickNote, due: dueBox(), typed: false };
  pop = el('div.zm-gd-pop', { role: 'dialog', 'aria-label': t('Oyun tarihi', 'Game date') },
    el('div.zm-gd-row', {},
      el('span.zm-gd-label', {}, t('Oyun tarihi', 'Game date')),
      el('div.zm-gd-date-row', {}, text, calBtn, native)),
    error,
    el('div.zm-gd-quick', { role: 'group', 'aria-label': t('Tarihi hızlı ilerlet', 'Move the date forward quickly') }, ...quick),
    quickNote,
    popRefs.due.node,
    el('div.zm-gd-grid', {},
      el('label.zm-gd-field', {}, el('span.zm-gd-label', {}, t('Saat', 'Time of day')), time),
      el('label.zm-gd-field', {}, el('span.zm-gd-label', {}, t('Hava', 'Weather')), weather)),
    el('p.zm-gd-note', {}, t('Herkes haritada anlık görür. Saat ve hava çatışmaları etkiler.', 'Everyone sees it on the map right away. Time of day and weather affect battles.')),
    el('div.zm-gd-foot', {}, clearBtn,
      el('button.btn.sm.primary', { type: 'button', onclick: () => { if (document.activeElement === text) commitText(); closePopover(true); } }, t('Tamam', 'Done'))));
  wrap.append(pop);
  syncPopover();
  chip.setAttribute('aria-expanded', 'true');
  setTimeout(() => { text.focus(); text.select(); }, 0);
  document.addEventListener('pointerdown', onOutside, true);
  document.addEventListener('keydown', onKey, true);
}

function closePopover(focusChip = false) {
  if (!pop) return;
  pop.remove();
  pop = null;
  popRefs = null;
  document.removeEventListener('pointerdown', onOutside, true);
  document.removeEventListener('keydown', onKey, true);
  if (chip) {
    chip.setAttribute('aria-expanded', 'false');
    if (focusChip && !chip.hidden) chip.focus({ preventScroll: true });
  }
}

function onOutside(e) {
  if (!pop || asking) return;
  if (pop.contains(e.target) || chip.contains(e.target)) return;
  if (document.activeElement === popRefs.text) commitText();
  closePopover();
}

function onKey(e) {
  if (e.key === 'Escape' && pop && !asking) {
    e.stopPropagation();
    closePopover(true);
  }
}

// Baslangic karti (panels/start-card.js)
export const openGameDate = () => openPopover();

function toggle() {
  if (!canEditDate()) return;
  if (pop) closePopover(); else openPopover();
}

export function initGameDate() {
  wrap = document.getElementById('map-wrap');
  if (!wrap) return;
  chip = el('div.zm-gamedate', {
    hidden: true,
    onclick: toggle,
    onkeydown: (e) => {
      if ((e.key === 'Enter' || e.key === ' ') && canEditDate()) { e.preventDefault(); toggle(); }
    },
  });
  // arac cubugunun hemen ardina: cubuk bosken (delege) CSS cipi yukari alir
  const toolbar = document.getElementById('toolbar');
  if (toolbar && toolbar.parentNode === wrap) toolbar.after(chip); else wrap.append(chip);
  store.on('change', (d) => { if (!d || d.full || ((d.session || d.profiles) && !d.meta)) render(); });
  store.on('viewAs', () => { lastSig = ''; render(); });
  render();
}

export const init = initGameDate;
