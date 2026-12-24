// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Ulke penceresinde "Haritaya göre yeniden hesapla" (docs/SPEC-v46.md
// 2, Eski komite): kart, elindeki topragin resmi nufusundan ayrismissa satir gorunur; masa iki sayiyi gorup onaylar. Beklenen deger
// sunucudan sorulur (api.govLand), kendiliginden hicbir sey degismez. Yalniz Kriz Masasi.
import { store } from './store.js';
import { api, op } from './api.js';
import { el, confirmBox, toast, errorMessage } from './ui.js';
import { markWrite } from './offline.js';
import { t } from '/shared/i18n.js';
import { ownerName, settingsNow } from './gov-names.js';
import * as M from './gov-model.js';

const num = (v) => typeof v === 'number' && Number.isFinite(v);
const ASK = [0.01, 0.05]; // bu kadar ayrisan kartta gorunur: eski kart, yeni kurallarla dogmus kart (topragi zaten izlenir; kalan fark goc ve kayiptir)
const answers = new Map(); // ulke -> { key, expected }

const bornNew = (card) => { const a = card.model && card.model.anc; return !!a && a.up === 1 && !a.army && !a.mil; };
// Hazir tiple (ya da elle) kurulmus yeni kartin buyuklugu masanin secimidir: resmi nufusla karsilastirilmaz
const chosen = (card) => bornNew(card) && !card.real;
const gap = (card, want) => Math.abs(card.econ.population / want.population - 1);
// Haritadaki sinirlarin ozeti: cevap bu degismedikce gecerlidir
export function shapesKey() {
  const { countries, items, layers } = store.raw;
  const shapes = [...Object.values(countries || {}).filter((c) => c.geometry || c.hidden), ...(items || []).filter((i) => i.type === 'polygon' && i.kind === 'state')];
  return [...shapes.map((x) => `${x.code || x.id}${x.updatedAt}${x.visibility && x.visibility.mode}`), ...(shapes.length ? (layers || []).map((l) => `${l.id}${l.visibility && l.visibility.mode}`) : [])].join();
}
const keyOf = (owner, card) => [owner, card.econ.population, card.econ.gdp, card.currency, shapesKey()].join();

// Satir hemen doner; cevap gelince dolar (fark yoksa gizli kalir). before: bekleyen alan yazimlari once gitsin
export function landStrip({ owner, card, before }) {
  if (!card || !card.econ || !num(card.econ.population) || card.econ.population <= 0 || chosen(card)) return null;
  const node = el('section.gov-land', { hidden: true, 'aria-label': t('Haritadaki toprak', 'Territory on the map') });
  const key = keyOf(owner, card);
  const paint = (want) => {
    if (!want || gap(card, want) < ASK[bornNew(card) ? 1 : 0]) return;
    node.replaceChildren(
      el('p.gov-land-text', {}, t('Haritadaki toprağının resmi nüfusu', 'Official population of its land on the map'), ' ', el('b', {}, M.amountText(want.population)), t(', kartta ', ', on the card '), el('b', {}, M.amountText(card.econ.population))),
      markWrite(el('button.btn.sm', { type: 'button', dataset: { field: 'gov.remap' }, onclick: () => remap(owner, card, want, before) }, t('Haritaya göre yeniden hesapla', 'Recalculate from the map'))));
    node.hidden = false;
  };
  const known = answers.get(owner);
  if (known && known.key === key) paint(known.expected);
  else {
    api.govLand(owner).then((r) => {
      answers.set(owner, { key, expected: (r && r.expected) || null });
      paint(r && r.expected);
    }).catch(() => {}); // baglanti yok: satir gorunmez, pencere bir sonraki cizimde yeniden sorar
  }
  return node;
}

async function remap(owner, card, want, before) {
  const unit = M.currencyUnit(card.currency || '', settingsNow().fx);
  const line = (label, a, b) => el('p.gov-land-step', {}, el('small', {}, label), el('b', {}, a), el('span', { 'aria-hidden': 'true' }, '→'), el('b', {}, b));
  const money = num(want.gdp) && num(card.econ.gdp);
  const ok = await confirmBox(t('{name}: nüfus ve ekonomi, ülkenin haritadaki toprağının resmi değerine gelsin mi?', '{name}: bring the population and the economy to the official value of its land on the map?', { name: ownerName(owner) }), {
    okLabel: t('Yeniden hesapla', 'Recalculate'),
    extra: el('div.gov-land-steps', {}, line(t('Nüfus', 'Population'), M.amountText(card.econ.population), M.amountText(want.population)),
      money ? line(t('GSYİH', 'GDP'), M.moneyText(card.econ.gdp, unit), M.moneyText(want.gdp, unit)) : null,
      el('p.hint', {}, money ? t('Kasa, borç, ticaret ve aylık gelir gider GSYİH ile aynı oranda değişir; dereceler, oranlar ve borç kalemleri kalır. Ctrl+Z geri alır.',
        'Treasury, debt, trade and monthly income and expenses change in proportion to the GDP; levels, rates and debt items stay. Ctrl+Z undoes it.')
        : t('Yalnız kişi sayıları değişir; para, dereceler ve oranlar kalır. Ctrl+Z geri alır.', 'Only the population figures change; money, levels and rates stay. Ctrl+Z undoes it.'))),
  });
  if (!ok) return;
  try {
    if (before) await before();
    await op('gov:remap', { id: owner });
    toast(t('{name} haritadaki toprağına göre yeniden hesaplandı', '{name} was recalculated from its land on the map', { name: ownerName(owner) }), 'ok');
  } catch (e) { toast(errorMessage(e), 'error'); }
}
