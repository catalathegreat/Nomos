// Zorby Map: kurgusal Model BM kriz haritasi; zararsiz arayuz kodu. SPEC-v29 2.3: eski komiteyi yeni sinir tabanina
// gecirme. Hesap menusu > Komite > "Sinirlari illere oturt..." (registerAccountMenuRows('committee')), yalniz masada (taraf
// gozuyle bakarken degil) ve yalniz eski tabanda (settings.borderBase yok). Komitede geometrisi degismis ulke kaydi ya da
// devlet ogesi (kind 'state') varsa satir sonuk ve nedeni yazili (shared/border-base.js borderFitBlockers); elle cizilmis
// sinirlar il cizgisine kendiliginden yapistirilmaz. Onay penceresi ne degisecegini soyler (ikinci katta icerik farklari),
// tek istek yollar: session:update { settings: { borderBase: 'il' } } (sunucu yeniden dogrular, geri al kaydi tutar).
// Bildirimde "Geri al". Haritanin yeni dosyaya gecisi countries-core.js'te (ayar degisince kendiliginden).

import { store } from './store.js';
import { op } from './api.js';
import { el, modal } from './ui.js';
import { registerAccountMenuRows } from './account-menu.js';
import { undoToast } from './panels/party-ui.js';
import { t, getLang } from '/shared/i18n.js';
import { BORDER_BASE_IL, borderBaseOf, borderFitBlockers, mapSetOf, MAP_SET_MODERN } from '/shared/border-base.js';

const LIST_MAX = 8;
let namesFn = null; // countries.js getCountryName (tembel; testte nameOf verilir)

const rowLabel = () => t('Sınırları illere oturt…', 'Fit borders to provinces…');

function nameOfCode(code, opts) {
  const fn = opts && typeof opts.nameOf === 'function' ? opts.nameOf : namesFn;
  try { return (fn && fn(code)) || code; } catch { return code; }
}

// Durduran kayitlarin metni ('' = yok)
export function borderFitReason(opts = {}) {
  const raw = store.raw || {};
  const b = borderFitBlockers({ countries: raw.countries, items: raw.items });
  const en = getLang() === 'en';
  const names = [
    ...b.countries.map((c) => nameOfCode(c, opts)),
    ...b.states.map((x) => (en ? x.titleEn || x.title : x.title || x.titleEn) || x.id),
  ];
  if (!names.length) return '';
  const list = names.length > LIST_MAX ? `${names.slice(0, LIST_MAX).join(', ')} (+${names.length - LIST_MAX})` : names.join(', ');
  return t('Sınırı elle değiştirilmiş ülke var: {list}. Bu komite eski sınır verisinde kalır.',
    "A country's border was changed by hand: {list}. This committee stays on the old border data.", { list });
}

function onOldBase() {
  const s = store.raw && store.raw.session;
  return !!s && !borderBaseOf(s.settings) && mapSetOf(s.settings) === MAP_SET_MODERN;
}

// Hesap menusu satirlari. info = { admin, viewing, presenting, connected } (main-account.js)
export function borderFitMenuRows(info, opts = {}) {
  if (!info || !info.admin || info.viewing || !onOldBase()) return [];
  const why = borderFitReason(opts);
  const row = {
    label: rowLabel(), icon: 'globe',
    disabled: !!why || !info.connected,
    title: why || t('İller ülke sınırına tam oturur; tek adım, geri alınabilir.', 'Provinces fit the country borders exactly; one step, can be undone.'),
    onClick: () => setTimeout(() => openBorderFit(opts), 0),
  };
  return why ? [row, { note: why }] : [row];
}

// Ikinci kat: il verisinin 50m'den farkli karar verdigi yerler (docs/denetim/v29-2026-12-04, veri raporu 3.4)
function diffRows() {
  const rows = [
    ['Fas ve Cezayir: sınır çizgisi il verisine göre; yaklaşık 9.500 km² Cezayir\'den Fas\'a geçer.',
      'Morocco and Algeria: the line follows the province data; about 9,500 km² passes from Algeria to Morocco.'],
    ['Demçok ve Çumar: yaklaşık 2.350 km² Çin\'den Hindistan\'a geçer.', 'Demchok and Chumar: about 2,350 km² passes from China to India.'],
    ['Kenya ve Güney Sudan (Ilemi): yaklaşık 6.200 km² Kenya\'dan Güney Sudan\'a geçer.', 'Kenya and South Sudan (Ilemi): about 6,200 km² passes from Kenya to South Sudan.'],
    ['Septe ve Melilla: İspanya\'da (yaklaşık 55 km² Fas\'tan).', 'Ceuta and Melilla: in Spain (about 55 km² from Morocco).'],
    ['Kudüs ili: ilin tamamı İsrail\'de; Doğu Kudüs (yaklaşık 130 km², 50m\'de Filistin\'de) İsrail\'de görünür.', 'Jerusalem province: the whole province is in Israel; East Jerusalem (about 130 km², in Palestine in the 50m data) shows in Israel.'],
    ['Baykonur Kazakistan\'da; Akrotiri ve Dhekelia Kıbrıs\'ta; Guantanamo Küba\'da; Cebelitarık Birleşik Krallık\'ta.',
      'Baikonur is in Kazakhstan; Akrotiri and Dhekelia in Cyprus; Guantanamo in Cuba; Gibraltar in the United Kingdom.'],
    ['Kıyı ve sınır boyunca 0,5-3 km\'lik ölçek farkı.', 'A 0.5-3 km scale difference along coasts and borders.'],
  ];
  return el('ul.zm-bf-diffs', {}, ...rows.map(([tr, en]) => el('li', {}, t(tr, en))));
}

// Onay penceresi. Doner: pencere acildi mi (il tabaninda ya da durduran kayit varken acilmaz)
export function openBorderFit(opts = {}) {
  if (!onOldBase() || borderFitReason(opts)) return false;
  const body = el('div.zm-bf',
    {},
    el('p', {}, t('Ülke sınırları illerinin birleşimine geçer: iller ülke sınırına tam oturur, sınırdaki ili boyayınca boşluk kalmaz.',
      'Country borders become the union of their provinces: provinces fit the country borders exactly, painting a border province leaves no gap.')),
    el('p', {}, t('Sınır çizgileri 1:10m ayrıntıya geçer (dosya daha büyük, ilk açılış biraz daha uzun).',
      'Border lines move to 1:10m detail (a larger file, the first load takes a little longer).')),
    el('p', {}, t('Renkler, adlar, birlikler ve öteki her şey olduğu gibi kalır. Tek adımdır; Geri al ile eski sınırlara dönülür.',
      'Colors, names, units and everything else stay as they are. It is one step; Undo goes back to the old borders.')),
    el('details', {}, el('summary', {}, t('İçerik farkları', 'Content differences')), diffRows()),
  );
  modal({
    title: t('Sınırları illere oturt', 'Fit borders to provinces'),
    body,
    actions: [
      { label: t('Vazgeç', 'Cancel'), value: null },
      {
        label: t('Sınırları illere oturt', 'Fit borders to provinces'), kind: 'primary',
        onClick: async () => {
          await op('session:update', { patch: { settings: { borderBase: BORDER_BASE_IL } } });
          setTimeout(() => undoToast(t('Sınırlar illere oturtuldu', 'Borders fitted to provinces')), 0);
          return true;
        },
      },
    ],
  });
  return true;
}

export function initBorderFit() {
  registerAccountMenuRows('committee', (info) => borderFitMenuRows(info));
  import('./countries.js').then((m) => { namesFn = m.getCountryName; }).catch(() => {});
}
