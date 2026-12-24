// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Catisma raporunun "Ülkelere etkisi" bolumu (docs/SPEC-v41.md
// 2.2): her ulke bir iki kisa satir. Rakamlar sunucunun battle:impact onizlemesindendir (battle:apply ile ayni hesap); uygulanmis
// raporda raporun tasidigi satirlar yazilir. Rapor yalniz Kriz Masasinda acilir. Butun sayilar oyun verisidir.
import { store } from './store.js';
import { op } from './api.js';
import { el } from './ui.js';
import { markWrite } from './offline.js';
import { t } from '/shared/i18n.js';
import { impactRows } from '/shared/war-impact.js';
import { isItemOwner } from '/shared/admin1.js';
import { levelLabel, percentText, LOCALE } from './gov-model.js';

const n = (v) => new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 0 }).format(v);
// Silinmis devletin eski rapordaki kimligi ekrana yazilmaz
const nameFrom = (ownerName) => (id) => (isItemOwner(id) && !(store.raw.items || []).some((x) => x.id === id) ? t('(silinmiş ülke)', '(deleted country)') : ownerName(id));

// Kayip cumlesi: "5.000 asker ve 400 sivil öldü, 3.000 yaralı, 200 esir"
export function lossText(x) {
  const dead = [x.dead ? t('{n} asker', x.dead === 1 ? '{n} soldier' : '{n} soldiers', { n: n(x.dead) }) : '',
    x.civilians ? t('{n} sivil', x.civilians === 1 ? '{n} civilian' : '{n} civilians', { n: n(x.civilians) }) : ''].filter(Boolean).join(t(' ve ', ' and '));
  return [dead ? t('{d} öldü', '{d} killed', { d: dead }) : '', x.wounded ? t('{n} yaralı', '{n} wounded', { n: n(x.wounded) }) : '',
    x.captured ? t('{n} esir', '{n} captured', { n: n(x.captured) }) : ''].filter(Boolean).join(', ');
}

// Sonuc cumlesi: "büyüme %4 → %3,4; istikrar ay başında düşer". Olenler nufustan duser; ilk satirda yazar
export function effectText(x) {
  return [
    x.growth ? t('büyüme {a} → {b}', 'growth {a} → {b}', { a: percentText(x.growth[0]), b: percentText(x.growth[1]) }) : '',
    x.stability ? t('istikrar {a} → {b}', 'stability {a} → {b}', { a: levelLabel(x.stability[0]), b: levelLabel(x.stability[1]) }) : '',
    x.falls ? t('istikrar ay başında düşer', 'stability falls at the start of the month') : '',
  ].filter(Boolean).join('; ');
}

// Yorgunluk cubugu: eski deger dolu, bu catismanin ekledigi parca taranmis
function fatigueBar([a, b]) {
  return el('div.wi-tired', {},
    el('span', {}, t('Savaş yorgunluğu', 'War fatigue')),
    el('span.wi-bar', { 'aria-hidden': 'true' }, el('i', { style: { width: `${Math.min(a, b)}%` } }), el('i.add', { style: { width: `${Math.max(0, b - a)}%` } })),
    el('b', {}, `${n(a)} → ${n(b)}`));
}

function rowNode(x, name) {
  const effect = effectText(x);
  return el('li.wi-row', { dataset: { owner: x.owner } },
    el('div.wi-head', {}, el('b.wi-name', {}, name(x.owner)), el('span', {}, lossText(x))),
    x.fatigue ? fatigueBar(x.fatigue) : null,
    effect ? el('p.wi-effect', {}, effect.slice(0, 1).toLocaleUpperCase(LOCALE) + effect.slice(1)) : null);
}

// Rapor penceresi basina bir denetim: kutunun hali "Yeniden simüle et" sonrasinda da kalir. node(report): bolum dugumu; refresh(): onizlemeyi
// yeniden ister (geri cekilme kutusu degisince); params(): battle:apply'a eklenecek alanlar (kutu kapaliysa impact: false). on: kutunun ilk
// hali, extra(report): onizleme istegine eklenen alanlar
export function impactControl({ on = true, extra = () => ({}) } = {}) {
  let last = 0;
  const section = (...nodes) => el('section.rep-civ.wi', { 'aria-label': t('Ülkelere etkisi', 'Effect on countries') }, el('h4', {}, t('Ülkelere etkisi', 'Effect on countries')), ...nodes);

  async function fill(report, host) {
    const mine = ++last;
    const [res, { ownerName }] = await Promise.all([
      report.applied ? { rows: impactRows(report) } : op('battle:impact', { id: report.id, ...extra(report) }).catch(() => null), import('./gov-dialog.js')]);
    if (mine !== last || !res || !Array.isArray(res.rows)) return;
    host.replaceChildren();
    const name = nameFrom(ownerName);
    const list = () => el('ul.wi-list', {}, ...impactRows({ impact: res.rows }).map((x) => rowNode(x, name)));
    if (report.applied) {
      if (res.rows.length) host.append(section(list()));
      return;
    }
    if (res.off) {
      host.append(section(el('p.muted.small', {}, t('Denge ayarlarında "Savaşın ülkelere etkisi" kapalı.', '"Effect of war on countries" is off in the balance settings.'))));
      return;
    }
    const parties = (res.stray || []).map((id) => (store.raw.factions || []).find((f) => f.id === id)).filter(Boolean).map((f) => f.name);
    const bare = (res.bare || []).map(name);
    const notes = [
      parties.length ? t('Ülkesi olmayan taraf: {l}. Kaybı hiçbir ülkeden düşmez.', 'Party without a country: {l}. Its losses count for no country.', { l: parties.join(', ') }) : '',
      bare.length ? t('Nüfusu girilmemiş ülke: {l}. Kaybı işlenmez.', 'Country with no population entered: {l}. Its losses are not applied.', { l: bare.join(', ') }) : '',
    ].filter(Boolean).map((x) => el('p.muted.small', {}, x));
    if (!res.rows.length) { // kayipsiz raporda bolum cikmaz
      if (notes.length) host.append(section(...notes));
      return;
    }
    const body = list();
    const box = markWrite(el('input', { type: 'checkbox', dataset: { field: 'rep.impact' }, onchange: () => { on = box.checked; body.classList.toggle('off', !on); } }));
    box.checked = on;
    body.classList.toggle('off', !on);
    host.append(section(el('label.check.wi-check', {}, box, el('span', {}, t('Sonuçlar ülkelere işlensin', 'Apply the results to the countries'))), body, ...notes));
  }

  let shown = null;
  const draw = () => { fill(...shown).catch((e) => console.error('[savas] ulkelere etkisi yazilamadi', e)); };
  return {
    node(report) {
      shown = [report, el('div.wi-slot')];
      draw();
      return shown[1];
    },
    refresh: () => { if (shown) draw(); },
    params: () => (on ? {} : { impact: false }),
  };
}
