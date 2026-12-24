// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Ulke durumu penceresinde vergi ve kamu harcamasi kaldiraclari
// (docs/SPEC-v41.md 5.1: bes basamak, etkisi basmadan once yazar; yalniz Kriz Masasi degistirir), siyasi sarsinti gostergesi (4.4, 5.3)
// ve barindirilan multeci satiri (5.4). Tarih ilerleyince masaya multeci ozeti de burada kurulur. Butun rakamlar oyun verisidir.
import { el } from './ui.js';
import { markWrite } from './offline.js';
import { t } from '/shared/i18n.js';
import * as M from './gov-model.js';

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const num = (v) => typeof v === 'number' && Number.isFinite(v);

export const POLICY_STEPS = Object.freeze([-2, -1, 0, 1, 2]);
export const POLICY_NAMES = Object.freeze({
  '-2': t('Çok düşük', 'Very low'), '-1': t('Düşük', 'Low'), 0: t('Normal', 'Normal'), 1: t('Yüksek', 'High'), 2: t('Çok yüksek', 'Very high'),
});
const LEVERS = Object.freeze([
  { key: 'tax', icon: 'coin', name: t('Vergi', 'Taxes') },
  { key: 'spend', icon: 'heart', name: t('Kamu harcaması', 'Public spending') },
]);
export const policyStep = (card, key) => (card && isObj(card.policy) && POLICY_STEPS.includes(card.policy[key]) ? card.policy[key] : 0);

const blindLever = (card, key) => isObj(card) && isObj(card.model) && isObj(card.model.anc) && num(card.model.anc.ruin) && !(card[key === 'tax' ? 'baseIncome' : 'baseExpense'] > 0);

// Kapali bolumun ozeti: "Vergi Normal · Kamu harcaması Yüksek"
export const policyHint = (card) => LEVERS.map((L) => `${L.name} ${POLICY_NAMES[policyStep(card, L.key)]}`).join(' · ');

// Kaldirac panosu. o: { card (masada taslak kart), desk, linked (bagli ekonomi acik mi), effect(key, basamak) -> viewEffects sonucu,
// why(key, ad) -> dugme ya da null, icon(ad, sinif), onSet(key, basamak), arrows(key, basamak adi, etki) -> dugum (telefonda) }. Salt okunurda yalniz Normal'den farkli kaldiraclar; yoksa null
export function policyBoard(o) {
  const rows = [];
  for (const L of LEVERS) {
    const now = policyStep(o.card, L.key);
    if (!o.desk && !now) continue;
    const row = el('div.gov-pol', { dataset: { policy: L.key } },
      el('div.gov-pol-head', {}, o.icon(L.icon, 'gov-pol-ico'), el('span.gov-pol-name', {}, L.name), el('b.gov-pol-now', {}, POLICY_NAMES[now]), o.desk ? o.why(`policy.${L.key}`, L.name) : null));
    if (!o.desk) {
      row.append(el('span.gov-pol-track.ro', { 'aria-hidden': 'true' }, ...POLICY_STEPS.map((v) => el(`i${v === now ? '.on' : ''}`))));
      rows.push(row);
      continue;
    }
    // SPEC-v44 3.3: telefonda yazi yerine oklar; sayilar okun actigi sayfada
    const line = el(`div.gov-pol-prev${o.arrows ? '.arrows' : ''}`);
    const text = (v, max) => { const e = M.effectsText(o.effect(L.key, v), { max, withMore: false }); return e.text || t('görünür bir değişiklik yok', 'no visible change'); };
    const tell = (v, max = 4) => el('p', {}, el('b', {}, `${v > now ? '▲' : '▼'} ${POLICY_NAMES[v]}: `), text(v, max));
    // bosta: bir basamak yukari ve asagi, en onemli iki sonuc. Dugmenin ustune gelince ya da odaklaninca o basamagin butun etkisi
    let rest = () => line.replaceChildren(...(o.linked && o.arrows ? [now + 1, now - 1].filter((v) => POLICY_STEPS.includes(v)).map((v) => o.arrows(L.key, POLICY_NAMES[v], o.effect(L.key, v)))
      : o.linked ? [now + 1, now - 1].filter((v) => POLICY_STEPS.includes(v)).map((v) => tell(v, 2))
      : [el('p', {}, t('Bağlı ekonomi kapalı: değiştirmenin etkisi olmaz.', 'The linked economy is off: changing this has no effect.'))]));
    // EK-03: geliri ya da gideri girilmemis ulkede kol islemez (shared/econ-link.js ripen)
    if (o.linked && blindLever(o.card, L.key)) rest = () => line.replaceChildren(el('p', {}, L.key === 'tax' ? t('Aylık gelir girilmedi: bu kol işlemez.', 'The monthly income has not been entered: this lever does nothing.') : t('Aylık gider girilmedi: bu kol işlemez.', 'The monthly spending has not been entered: this lever does nothing.')));
    rest();
    const group = el('div.gov-pol-track', { role: 'group', 'aria-label': L.name }, ...POLICY_STEPS.map((v) => {
      const b = markWrite(el(`button.gov-pol-step${v === now ? '.on' : ''}`, {
        type: 'button', dataset: { field: `gov.policy.${L.key}.${v}` }, 'aria-pressed': v === now ? 'true' : 'false', onclick: () => { if (v !== now) o.onSet(L.key, v); },
      }, POLICY_NAMES[v]));
      const show = () => { if (v !== now && o.linked && !o.arrows && !blindLever(o.card, L.key)) line.replaceChildren(tell(v)); else rest(); };
      b.addEventListener('mouseenter', show);
      b.addEventListener('focus', show);
      return b;
    }));
    group.addEventListener('mouseleave', rest);
    row.append(group, line);
    rows.push(row);
  }
  if (!rows.length) return null;
  return el('section.gov-policy', { dataset: { part: 'policy' }, 'aria-label': t('Vergi ve kamu harcaması', 'Taxes and public spending') }, ...rows);
}

// ---------------------------------------------------------------- kucuk durum satirlari

const SOURCES = Object.freeze({ election: t('seçim', 'election'), fell: t('hükümet düştü', 'the government fell'), land: t('toprak kaybı', 'lost land'), coup: t('darbe girişimi', 'coup attempt') });
// Siyasi sarsinti: econView calc.crisis (0-100) ve calc.crisisSrc; masa ve delegasyon gorur. Yoksa null
export function crisisLine(calc, { date = '', icon, why = null } = {}) {
  const v = calc && num(calc.crisis) ? Math.round(calc.crisis) : 0;
  if (v < 1) return null;
  const src = SOURCES[calc.crisisSrc] || '';
  const tone = v >= 45 ? 'bad' : v >= 15 ? 'warn' : 'neutral';
  const note = [src, date ? t('zamanla söner', 'fades with time') : t('oyun tarihi olmadan sönmez', 'does not fade without a game date')].filter(Boolean).join(', ');
  return el(`div.gov-strip.tone-${tone}`, { role: 'note', dataset: { part: 'crisis' } }, icon('alert', 'gov-strip-ico'),
    el('span.gov-strip-name', {}, t('Siyasi sarsıntı', 'Political turmoil'), why), el('b.gov-strip-val', {}, String(v)),
    el(`span.gov-bar.tone-${tone}`, { 'aria-hidden': 'true' }, el('i', { style: { width: `${Math.max(3, v)}%` } })),
    el('span.gov-strip-note', {}, note));
}
// Barindirilan, henuz uyum saglamamis multeci: calc.guests (kisi). Yoksa null
export function guestsLine(calc, population, { icon } = {}) {
  const n = calc && num(calc.guests) ? calc.guests : 0;
  if (n < 1) return null;
  const share = num(population) && population > 0 ? (n / population) * 100 : null;
  return el('div.gov-strip', { role: 'note', dataset: { part: 'guests' } }, icon('people', 'gov-strip-ico'),
    el('span.gov-strip-name', {}, t('Barındırılan mülteci', 'Refugees hosted')), el('b.gov-strip-val', {}, M.moneyText(n)),
    el('span.gov-strip-note', {}, [share !== null && share >= 0.05 ? t('nüfusa oranı {p}', '{p} of the population', { p: M.percentText(Math.round(share * 10) / 10) }) : '',
      t('kamu giderini artırır', 'raises public spending')].filter(Boolean).join(', ')));
}

// ---------------------------------------------------------------- tarih ilerleyince multeci ozeti (session:update yaniti settle.moves)

// moves: [{ from, to (null: yurt disi), n }]. "Mülteci hareketi. Suriye: 120 Bin kişi (Türkiye 60 Bin, Irak 40 Bin, yurt dışı 20 Bin)".
// En cok uc kaynak ulke yazilir. Bossa ''
// SPEC-v46 O16: en ust derecedeki kitlik ve salginin olumleri: [{ id, kind, n }] -> tek cumle ya da ''
export function tollsText(tolls, nameOf = (x) => x) {
  const by = new Map();
  for (const x of Array.isArray(tolls) ? tolls : []) if (isObj(x) && x.n > 0) by.set(x.id, (by.get(x.id) || 0) + x.n);
  if (!by.size) return '';
  const list = [...by].sort((a, b) => b[1] - a[1]);
  const parts = list.slice(0, 4).map(([id, n]) => t('{c} {n} kişi', '{c} {n} people', { c: nameOf(id), n: M.moneyText(n) }));
  if (list.length > 4) parts.push(t('{n} ülke daha', '{n} more countries', { n: list.length - 4 }));
  return t('Kıtlık ve salgın can aldı: {l}.', 'Famine and epidemic took lives: {l}.', { l: parts.join(', ') });
}
export function movesText(moves, nameOf = (x) => x) {
  const by = new Map();
  for (const x of Array.isArray(moves) ? moves : []) {
    if (!isObj(x) || typeof x.from !== 'string' || !(x.n > 0)) continue;
    if (!by.has(x.from)) by.set(x.from, { n: 0, to: [] });
    const r = by.get(x.from);
    r.n += x.n;
    r.to.push(x);
  }
  if (!by.size) return '';
  const list = [...by].sort((a, b) => b[1].n - a[1].n);
  const parts = list.slice(0, 3).map(([id, r]) => {
    const to = r.to.sort((a, b) => (a.to === null) - (b.to === null) || b.n - a.n);
    const names = to.slice(0, 4).map((x) => `${x.to ? nameOf(x.to) : t('yurt dışı', 'abroad')} ${M.moneyText(x.n)}`);
    if (to.length > 4) names.push(t('{n} yer daha', '{n} more places', { n: to.length - 4 }));
    return t('{c}: {n} kişi ({l})', '{c}: {n} people ({l})', { c: nameOf(id), n: M.moneyText(r.n), l: names.join(', ') });
  });
  if (list.length > 3) parts.push(t('{n} ülke daha', '{n} more countries', { n: list.length - 3 }));
  return `${t('Mülteci hareketi.', 'Refugee movement.')} ${parts.join('; ')}`;
}
