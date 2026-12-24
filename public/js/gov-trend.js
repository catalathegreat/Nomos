// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz arayuz kodu). Ulkenin gidisi (docs/SPEC-v44.md 3.1): kadranin altinda kucuk cizgi ve
// baslangic degeri; dokununca buyuk cizgi, "başlangıçtan bu yana" cumlesi ve aylarin dokumu. Bes gosterge: istikrar, enflasyon, buyume, kasa,
// GSYIH. Gecmis pencere acilinca istenir (api.govTrack; sunucu izleyiciye gore suzer), son nokta ekrandaki degerdir. Tek seri, tek renk:
// anlam cizgide degil yazidadir; ok tuslari ve parmak noktalari okutur, ekran okuyucu ayni cumleyi duyar. Butun rakamlar komitenin kurgusudur.
import { store } from './store.js';
import { api } from './api.js';
import { el, modal } from './ui.js';
import { markLocal } from './offline.js';
import { t } from '/shared/i18n.js';
import { LEVELS, govField } from '/shared/gov.js';
import { formatGameDate } from '/shared/schema.js';
import { inParties } from '/shared/visibility.js';
import { TRACK_KEYS, trackFor, trackPoints, trackValue } from '/shared/gov-track.js';
import * as M from './gov-model.js';

const num = (v) => typeof v === 'number' && Number.isFinite(v);
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const NAMES = Object.freeze([t('İstikrar', 'Stability'), t('Enflasyon', 'Inflation'), t('Büyüme', 'Growth'), t('Kasa', 'Treasury'), t('GSYİH', 'GDP')]);
const UNITS = Object.freeze([t('basamak', 'steps'), t('puan', 'points'), t('puan', 'points')]);
const at = (card, key) => { const [s, k] = key.split('.'); return isObj(card) && isObj(card[s]) ? card[s][k] : undefined; };
const levelOf = (v) => LEVELS.findIndex((l) => l.key === v);

// ---------------------------------------------------------------- veri

const cache = new Map(); // ulke -> { key, track, busy }
// Gecmis kart yazilinca eskir. Masada ham kartin gunu ve damgasi: yalniz gune bakilsaydi geri alinip baska kararla ayni gune varan tarihte,
// "gözüyle bak"ta da (o kopyada gun yok) eski cizgi kalirdi. Delegede kart her yamada yeni nesnedir (gizli bolum de boyle kapanir)
const stampOf = (owner, card) => { if (!store.isAdmin()) return card; const g = store.rawGov(owner) || card; return `${g.settledThrough} ${g.updatedAt}`; };
function trackNow(owner, card, onLoad) {
  let e = cache.get(owner);
  if (!e) cache.set(owner, e = { key: undefined, track: null, busy: false });
  const key = stampOf(owner, card);
  if (e.key !== key && !e.busy) {
    e.busy = true;
    api.govTrack(owner).then((r) => {
      const was = e.track;
      e.track = r && Array.isArray(r.track) ? r.track : null;
      e.busy = false;
      e.key = key;
      if (JSON.stringify(was) !== JSON.stringify(e.track)) onLoad(); // karttaki her kayit cizgiyi degistirmez
    }, () => { e.busy = false; }); // baglanti yok: elde ne varsa; sonraki cizimde yeniden
  }
  return e.track;
}

// Bes gostergenin noktalari: gecmis (izleyicinin gordugu) ve ekrandaki degerler bugunun tarihiyle. Cizilecek gecmis yoksa null
export function trendOf({ owner, raw, card, gameDate, desk, onLoad }) {
  if (!raw || (store.isPreviewing && store.isPreviewing())) return null; // kayit onizlemesi: canli komitenin gidisi o gunun degildir
  let track = trackNow(owner, raw, onLoad);
  if (store.isAdmin()) { // masaya ham dizi gelir; "gözüyle bak"ta o girisin okuyacagi
    const who = desk ? null : (store.raw.profiles || []).find((p) => p.id === store.viewAsId);
    const own = store.rawGov(owner) || {};
    track = trackFor(track, desk ? { delegation: true } : { delegation: inParties(own.delegation, who), secret: own.secret });
  }
  return pointsOf(track, card, gameDate);
}
// Saf: gecmis dizisi ve ekrandaki kart -> noktalar
export function pointsOf(track, card, gameDate) {
  const pts = trackPoints(track);
  if (!pts.length) return null;
  const live = TRACK_KEYS.map((k, i) => { const v = at(card, k); return i === 0 ? (levelOf(v) < 0 ? null : levelOf(v)) : num(v) ? v : null; });
  const end = pts[pts.length - 1].date;
  if (gameDate >= end) {
    if (gameDate === end) pts.pop();
    // gecmis yuvarlanmis durur: degismeyen deger son noktada kil payi farkla baslamasin (SPEC-v49 E-4)
    const was = pts.length ? pts[pts.length - 1].v : [];
    pts.push({ date: gameDate, v: live.map((v, i) => (v !== null && trackValue(v, i) === was[i] ? was[i] : v)) });
  }
  return pts.length > 1 ? pts : null;
}
const seriesOf = (pts, i) => pts.map((p) => ({ date: p.date, y: p.v[i] }));
const known = (s) => s.filter((p) => p.y !== null);

// ---------------------------------------------------------------- metin

// Ay basi "Şub 2026", oteki gunler "15/01/2026"
export function dayText(date) {
  if (!date.endsWith('-01')) return formatGameDate(date);
  const [y, m] = date.split('-').map(Number);
  const d = new Date(Date.UTC(2000, m - 1, 1));
  d.setUTCFullYear(y);
  return new Intl.DateTimeFormat(M.LOCALE, { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(d);
}
// rough: baska ulkenin kasasi yuvarlanmis gelir (SPEC-v46 O5): '~', ekran okuyucuda 'yaklaşık' ('say')
const valueOf = (i, y, unit, rough = '') => (i === 0 ? M.levelLabel((LEVELS[y] || {}).key) : i === 3 && rough ? M.near(M.valueText(govField(...TRACK_KEYS[i].split('.')), y, unit), rough === 'say') : M.valueText(govField(...TRACK_KEYS[i].split('.')), y, unit));
const sign = (v) => (v > 0 ? '+' : v < 0 ? '-' : '');
function changeText(i, a, b, unit, rough = '') {
  const d = b - a;
  if (i === 0) return d ? `${sign(d)}${Math.abs(d)} ${Math.abs(d) === 1 ? t('basamak', 'step') : UNITS[0]}` : '';
  if (i < 3) { // ekranda yazan iki yuvarlak degerin farki
    const one = (x) => Math.round(x * 10);
    const r = (one(b) - one(a)) / 10;
    return r ? `${sign(r)}${Math.abs(r).toLocaleString(M.LOCALE)} ${UNITS[i]}` : '';
  }
  if (i === 4 && a > 0) { const p = Math.round((b / a - 1) * 1000) / 10; return p ? `${p > 0 ? '+' : ''}${M.percentText(p)}` : ''; }
  const v = d ? M.signedMoney(Number(d.toPrecision(rough ? 2 : 4)), unit) : '';
  return rough ? M.near(v, rough === 'say') : v;
}
// "Oca 2026'dan bu yana" ozeti: ilk ve son deger, fark, en yuksek ve en dusuk. Ekran okuyucu da bunu okur
export function trendSummary(i, series, unit, rough = '') {
  const s = known(series);
  if (s.length < 2) return '';
  const [a, b] = [s[0], s[s.length - 1]];
  const diff = changeText(i, a.y, b.y, unit, rough);
  const v = { d: formatGameDate(a.date), a: valueOf(i, a.y, unit, rough), b: valueOf(i, b.y, unit, rough), x: diff };
  const head = diff ? t('{d} gününden bu yana: {a} → {b} ({x}).', 'Since {d}: {a} → {b} ({x}).', v) : t('{d} gününden bu yana aynı: {b}.', 'The same since {d}: {b}.', v);
  const hi = s.reduce((x, p) => (p.y > x.y ? p : x));
  const lo = s.reduce((x, p) => (p.y < x.y ? p : x));
  if (hi.y === lo.y || ([hi, lo].every((p) => p === a || p === b))) return head;
  return `${head} ${t('En yüksek {a} ({d}), en düşük {b} ({e}).', 'Highest {a} ({d}), lowest {b} ({e}).', { a: valueOf(i, hi.y, unit, rough), d: dayText(hi.date), b: valueOf(i, lo.y, unit, rough), e: dayText(lo.date) })}`;
}

// ---------------------------------------------------------------- cizim

const dayNo = (d) => Date.parse(`${d}T00:00:00Z`) / 86400000;
// Cizginin en kucuk yuksekligi: derecede bir basamak, oranda bir puan, tutarda en buyuk degerin %2'si. Daha kucuk oynama ucurum gibi cizilmez
const leastSpan = (i, lo, hi) => (i < 3 ? 1 : Math.max(Math.abs(lo), Math.abs(hi)) * 0.02);
// Noktalarin 0-1 konumu; derece basamakli cizilir. Duz cizgi ortadadir; eksen +-1 ile acilmaz (2^53 ustu tutarda bir eklemek sayiyi oynatmaz,
// 0 / 0 cizgiyi yok ederdi; v49 Z-5). Doner { pos: [{ x, y } | null], d: yol, zero: sifir cizgisinin y'si ya da null, lo, hi }
export function shapeOf(i, series) {
  const s = known(series);
  let lo = Math.min(...s.map((p) => p.y));
  let hi = Math.max(...s.map((p) => p.y));
  const flat = hi === lo;
  const gap = leastSpan(i, lo, hi) - (hi - lo);
  if (!flat && gap > 0) { lo -= gap / 2; hi += gap / 2; }
  const [x0, x1] = [dayNo(series[0].date), dayNo(series[series.length - 1].date)];
  const pos = series.map((p) => (p.y === null ? null : { x: (dayNo(p.date) - x0) / (x1 - x0 || 1), y: flat ? 0.5 : 1 - (p.y - lo) / (hi - lo) }));
  const f = (v) => Math.round(v * 1000) / 10;
  let d = '';
  let was = null;
  for (const p of pos) {
    if (p) d += !was ? `M${f(p.x)} ${f(p.y)}` : i === 0 ? `H${f(p.x)}V${f(p.y)}` : `L${f(p.x)} ${f(p.y)}`;
    was = p;
  }
  return { pos, d, zero: !flat && i > 0 && lo < 0 && hi > 0 ? hi / (hi - lo) : null, lo, hi };
}
const svgOf = (sh, cls) => el(`span.gov-line${cls}`, { 'aria-hidden': 'true', html: `<svg viewBox="0 0 100 100" preserveAspectRatio="none">${sh.zero === null ? ''
  : `<path class="zero" d="M0 ${Math.round(sh.zero * 1000) / 10}H100"/>`}<path class="run" d="${sh.d}"/></svg>` });
const dot = (p) => el('i.gov-line-dot', { style: { left: `${p.x * 100}%`, top: `${p.y * 100}%` } });

// Kadranin altindaki cizgi: kadranin alanina gore; gecmisi yoksa null
const DIAL_SERIES = Object.freeze({ stability: 0, inflation: 1, budget: 3, gdp: 4 });
export function trendSpark(pts, key, { owner, unit, rough = false }) {
  const i = DIAL_SERIES[key];
  if (!pts || i === undefined) return null;
  const series = seriesOf(pts, i);
  const s = known(series);
  if (s.length < 2 || pts[pts.length - 1].v[i] === null) return null;
  const sh = shapeOf(i, series);
  const line = svgOf(sh, '');
  line.append(dot(sh.pos[sh.pos.length - 1]));
  return markLocal(el('button.gov-spark', {
    type: 'button', dataset: { field: `gov.trend.${key}` }, title: t('Gidişi aç', 'Open the trend'),
    'aria-label': `${t('{f} gidişi', '{f} trend', { f: NAMES[i] })}. ${trendSummary(i, series, unit, rough ? 'say' : '')}`,
    onclick: () => openTrend(pts, i, { owner, unit, rough }),
  }, line, el('span.gov-spark-from', { 'aria-hidden': 'true' }, `${dayText(s[0].date)}: ${valueOf(i, s[0].y, unit, rough ? 'see' : '')}`)));
}

// Buyuk cizgi: gosterge yongalari, ozet cumlesi, cizgi ve aylarin dokumu
export function openTrend(pts, first, { owner, unit, rough = false }) {
  const body = el('div.gov-trend-page', {});
  const shown = NAMES.map((_, i) => i).filter((i) => known(seriesOf(pts, i)).length > 1);
  let cur = first;
  const paint = (focus = '') => {
    const series = seriesOf(pts, cur);
    const s = known(series);
    const sh = shapeOf(cur, series);
    const say = el('p.gov-trend-read', { role: 'status' });
    const mark = el('span.gov-line-mark', { 'aria-hidden': 'true', hidden: true }, dot({ x: 0, y: 0 }));
    const line = svgOf(sh, '.big');
    line.append(dot(sh.pos[sh.pos.length - 1]), mark);
    let on = -1;
    const read = (k) => {
      const p = sh.pos[k];
      if (!p) return;
      on = k;
      mark.hidden = false;
      mark.style.left = `${p.x * 100}%`;
      mark.firstChild.style.top = `${p.y * 100}%`;
      say.textContent = `${dayText(series[k].date)}: ${valueOf(cur, series[k].y, unit, rough ? 'say' : '')}`;
    };
    const step = (n) => { let k = on < 0 ? (n > 0 ? -1 : series.length) : on; do k += n; while (series[k] && series[k].y === null); if (series[k]) read(k); };
    const near = (e) => {
      const r = line.getBoundingClientRect();
      const x = (e.clientX - r.left) / (r.width || 1);
      let best = -1;
      sh.pos.forEach((p, k) => { if (p && (best < 0 || Math.abs(p.x - x) < Math.abs(sh.pos[best].x - x))) best = k; });
      if (best >= 0) read(best);
    };
    const plot = markLocal(el('div.gov-plot', {
      tabindex: '0', role: 'group', dataset: { field: 'gov.trend.plot' },
      'aria-label': `${trendSummary(cur, series, unit, rough ? 'say' : '')} ${t('Ayları sağ ve sol ok tuşlarıyla okuyun.', 'Read the months with the left and right arrow keys.')}`,
      onpointermove: near, onpointerdown: near,
      onkeydown: (e) => {
        const go = { ArrowRight: () => step(1), ArrowLeft: () => step(-1), Home: () => { on = -1; step(1); }, End: () => { on = -1; step(-1); } }[e.key];
        if (go) { e.preventDefault(); go(); }
      },
    }, line));
    const text = (y) => valueOf(cur, y, unit, rough ? 'see' : '');
    body.replaceChildren(
      el('div.gov-trend-chips', { role: 'group', 'aria-label': t('Gösterge', 'Indicator') }, ...shown.map((i) => markLocal(el(`button.gov-chip${i === cur ? '.on' : ''}`, {
        type: 'button', dataset: { field: `gov.trend.show.${i}` }, 'aria-pressed': i === cur ? 'true' : 'false', onclick: () => { cur = i; paint(`gov.trend.show.${i}`); },
      }, NAMES[i])))),
      el('p.gov-trend-sum', {}, trendSummary(cur, series, unit, rough ? 'say' : '')),
      ...(cur === 3 && rough ? [el('p.gov-note', { dataset: { part: 'rough' } }, M.ROUGH_NOTE)] : []),
      el('div.gov-chart', {},
        el(`div.gov-axis-y${sh.hi === sh.lo ? '.flat' : ''}`, { 'aria-hidden': 'true' }, el('span', {}, text(sh.hi)), sh.hi === sh.lo ? null : el('span', {}, text(sh.lo)),
          sh.zero > 0.15 && sh.zero < 0.85 ? el('span.zero', { style: { top: `${sh.zero * 100}%` } }, '0') : null),
        plot,
        el('div.gov-axis-x', { 'aria-hidden': 'true' }, el('span', {}, dayText(series[0].date)), el('span', {}, dayText(series[series.length - 1].date)))),
      say,
      ...(cur === 4 ? [el('p.gov-note', {}, t('O günün parasıyla: fiyatlar arttıkça GSYİH de büyür.', 'In the money of the day: GDP also grows as prices rise.'))] : []),
      el('details.gov-trend-all', {}, el('summary', { dataset: { field: 'gov.trend.all' } }, t('Bütün aylar ({n})', 'All months ({n})', { n: s.length })),
        el('ul', {}, ...[...s].reverse().map((p) => el('li', {}, el('span', {}, dayText(p.date)), el('b', {}, text(p.y)))))));
    read(series.length - 1 - [...series].reverse().findIndex((p) => p.y !== null));
    const f = focus && body.querySelector(`[data-field="${focus}"]`);
    if (f) f.focus();
  };
  paint();
  return modal({ title: t('Gidiş: {c}', 'Trend: {c}', { c: owner }), body, extraClass: 'gov-trend-modal', wide: true, autoFocusInput: false, actions: [{ label: t('Kapat', 'Close'), value: null }] });
}
