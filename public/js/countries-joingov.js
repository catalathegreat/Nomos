// Zorby Map: kurgusal Model BM kriz haritasi. Birlestirme onayindaki "Ulke durumu da katilsin" kutusu (docs/SPEC-v40.md 4, B-01).
// Hesap shared/gov-join.js'te (sunucuyla ayni kural); o modul para listesini de getirdigi icin yalniz birlestirirken yuklenir.
// Zararsiz arayuz kodu.
import { t } from '/shared/i18n.js';

// SPEC-v40 B-01: ulke durumu tasiyan taraf (ulke ya da devlet) ya da ''
const govKeyOf = (side) => (side.kind === 'country' ? side.id : side.item && side.item.kind === 'state' ? side.id : '');

// auto: katilacak kart ya da tesis yok, yalniz topragin degeri gelir (gonderilecek adim yok; kutu kapaliysa not gider).
// state: store.raw. "Ulke durumu da katilsin" kutusu (acik gelir) ve altinda ne katilacagi. Katilacak bir sey yoksa null (kutu hic cizilmez).
// later: kalkan taraf ulkeyse durumu yayinla katilir. Delege o ulkeyi (kendi degisikligi yalniz Kriz Masasina acik olsa da) yayina kadar
// haritasinda gorur; sayilar hemen toplansaydi birlesmeyi ulke durumundan okurdu. Silinen bolgenin karti ogeyle gider, beklemez.
export async function joinChoice(src, tgt, { ui, state }) {
  const later = tgt.kind === 'country';
  const from = govKeyOf(tgt);
  const into = govKeyOf(src);
  if (!from || !into) return null;
  const { joinInfo } = await import('/shared/gov-join.js');
  const st = state.session && state.session.settings;
  const info = joinInfo(state, from, into, st && st.fx);
  // SPEC-v46 2: kalkan ulkenin durumu yoksa topragi yine de bos degildir: resmi nufus ve GSYIH'siyle katilir (server/land.js)
  const auto = later && !info.cards && !!(state.govs && state.govs[into]);
  // SPEC-v47 A3: yaptirim, ulke durumlarindan biri bos olsa da kalan ulkeye gecer
  const tied = ((st && st.ties) || []).some((x) => x.kind === 'sanction' && [x.a, x.b].includes(from) && ![x.a, x.b].includes(into));
  if (!info.any && !auto && !tied) return null;
  const v = { a: tgt.name, b: src.name, n: info.facilities };
  const lines = [];
  if (auto) lines.push(t('{a} için ülke durumu yok: {b}, bu toprağın resmi verisindeki nüfus ve GSYİH kadar büyür.', 'There is no country status for {a}: {b} grows by the population and GDP this land has in the official data.', v)
    + (info.facilities ? ` ${t('{n} tesis geçer.', info.facilities === 1 ? '1 facility goes over.' : '{n} facilities go over.', v)}` : ''));
  else if (!info.cards && info.facilities) lines.push(t('{b} ülkesine yalnız {n} tesis geçer; ülke durumlarından biri boş.', info.facilities === 1 ? 'Only 1 facility goes to {b}; one of the country statuses is empty.' : 'Only {n} facilities go to {b}; one of the country statuses is empty.', v));
  else if (info.cards && info.noRate) {
    lines.push(t('İki para arasında kur yok: para katılmaz, yalnız nüfus, borç kalemleri ve tesisler geçer. Tesislerin gelir ve gideri aynı sayıyla kalır. Para da katılsın diye önce Kurlar sekmesinden kuru girin.',
      'There is no rate between the two currencies: money is not joined, only population, debt items and facilities go over. Facility income and upkeep keep the same number. To join the money too, set the rate in the Exchange rates tab first.'));
  } else if (info.cards) {
    lines.push(t('Nüfus, GSYİH, kasa, borç, dış ticaret ve aylık gelir gider toplanır; borç kalemleri ve tesisler geçer. Oranlar {b} ülkesininki kalır.',
      'Population, GDP, treasury, debt, foreign trade and monthly income and expenses are added up; debt items and facilities go over. Rates stay those of {b}.', v));
  }
  const x = { ...v, x: info.blank === 'from' ? tgt.name : src.name };
  if (info.gdp === 'est') lines.push(t('{x} için GSYİH girilmemiş: payı gelirinden hesaplanır, {b} kartında "oyun hesabı" yazar.', 'The GDP of {x} is not entered: its part is worked out from its income, and the card of {b} says "game estimate".', x));
  else if (info.gdp === 'part') lines.push(t('{x} için GSYİH de gelir de girilmemiş: toplam GSYİH yalnız öteki ülkeden gelir. Sonra düzeltin.', 'Neither the GDP nor the income of {x} is entered: the total GDP comes only from the other country. Correct it afterwards.', x));
  // SPEC-v50: suren olay iki ulkeden yalniz birine dokunuyorsa (ya da ikisini baska etkiliyorsa) payi birlesik ulkede surer (shared/event-mix.js)
  if (info.money && ((st && st.crises) || []).some((c) => !c.targets.length || c.targets.includes(from) || c.targets.includes(into))) {
    lines.push(t('Süren olayların etkisi {b} ülkesinde kendi payı kadar sürer, olay bitince kalkar.', 'The effect of the ongoing events goes on in {b} by its own share and goes away when the event ends.', v));
  }
  if (tied) lines.push(t('{a} ülkesinin uyguladığı ve gördüğü yaptırımlar {b} ülkesinde sürer.', 'The sanctions {a} imposes and is under go on with {b}.', v));
  if (info.secret) lines.push(t('{a} ekonomisi gizli olduğu için {b} ekonomisi de gizlenir.', 'Because the economy of {a} is hidden, the economy of {b} becomes hidden too.', v));
  if (later) lines.push(t('Ülke durumları birleşme yayınlanınca katılır.', 'The country statuses are joined when the merge is published.'));
  const box = ui.el('input', { type: 'checkbox', dataset: { field: 'merge.gov' } });
  box.checked = true;
  return { box, later, auto: auto && !info.facilities && !tied, node: ui.el('div.merge-gov', {}, ui.el('label.zm-check', {}, box, t('Ülke durumu da katılsın', 'Join the country statuses too')), ui.el('p.hint', {}, lines.join(' '))) };
}
