// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Birligin gideri ve odeyen ulke, Kriz Masasinin ekrani (docs/SPEC-v46.md
// 1): birlik panelinde "aylik gider" ve "Türkiye öder · Değiştir", odeyeni secme penceresi, takviye, katalog ve "Kac tane?" icin birim gideri,
// ulke penceresinde ordunun dokumu. Sayilar shared/upkeep-view.js'ten (motorla ayni hesap). Yalniz masada ve tembel iner (forces.js ister).
import { store } from './store.js';
import { op } from './api.js';
import { el, guard, modal } from './ui.js';
import { markLocal, markWrite } from './offline.js';
import { baseNamesOf, ownerName } from './gov-names.js';
import { fxNow, loadFxLib, shortMoney } from './fx-text.js';
import { fmtNum, unitTypeById, unitTypeName } from './unit-text.js';
import { countriesReady, forEachBaseFeature, getCountryName, isCountryRemoved } from './countries.js';
import { ownerOptions } from './panels/economy-item.js';
import { countryChoices } from './panels/party-country.js';
import { t } from '/shared/i18n.js';
import { NO_COUNTRY, linkCountryNames, partyCountryIndex } from '/shared/party-country.js';
import { upkeepBook } from '/shared/upkeep-view.js';
import { replacementCost } from '/shared/reinforce.js';

linkCountryNames(baseNamesOf);
export const ready = loadFxLib(); // para simgesi (₺): isteyen bunu bekler, yoksa tutar koduyla yazilip oyle kalirdi

// Durumun defteri bir kez kurulur; her degisiklikte ve ulke adlari sonradan inince (adindan bulunan taraf) yenilenir
let memo = { at: '', book: null };
function book() {
  const at = `${store.version}|${countriesReady()}`;
  if (memo.at !== at || !memo.book) memo = { at, book: upkeepBook(store.raw) };
  return memo.book;
}
// Birligin (ya da yeni konacak birligin: { factionId }) giderini odeyen ulke ya da ''
export const ownerOf = (item) => partyCountryIndex(store.raw).payerOf(item).owner;
export const ownerOfParty = (factionId) => partyCountryIndex(store.raw).of(factionId).owner;

// Kucuk birligin gideri kurusa inebilir: 1'in altinda "<1"
const money = (v, code) => (v > 0 && v < 1 ? `<${shortMoney(1, code, fxNow())}` : shortMoney(v, code, fxNow()));
export const monthText = (v, code) => t('ayda {v}', '{v} a month', { v: money(v, code) });

// Gider yazilmiyorsa nedeni; yaziliyorsa ''
function whyText(p) {
  const o = ownerName(p.owner);
  if (p.why === 'card') return t('{o}: ülke durumu girilmemiş, gider yazılmıyor.', '{o} has no country status yet, so no cost is written.', { o });
  if (p.why === 'closed') return t('{o}: bağlı ekonomisi kapalı, gider yazılmıyor.', 'The linked economy of {o} is off, so no cost is written.', { o });
  if (p.why === 'gdp') return t('{o}: GSYİH\'si, geliri ve kasası girilmemiş, gider hesaplanamıyor.', 'The GDP, income and treasury of {o} are not entered, so the cost cannot be worked out.', { o });
  if (p.why === 'soon') return t('{o}: GSYİH\'si girilmemiş. Gider oyun hesabıyla bir sonraki ay başında yazılmaya başlar.', 'The GDP of {o} is not entered. Its cost starts at the next month start, as a game estimate.', { o });
  if (p.why === 'off') return t('"Savaşın ülkelere etkisi" kapalı: gider yazılmıyor.', '"Effect of war on countries" is off, so no cost is written.');
  return '';
}

// Odeyen penceresinin karosunda, ulkenin adinin altinda
const WHY_SHORT = { card: t('ülke durumu yok', 'no country status'), closed: t('bağlı ekonomisi kapalı', 'linked economy off'), gdp: t('GSYİH\'si, geliri ve kasası girilmemiş', 'GDP, income and treasury not entered'), soon: t('gider ay başında başlar', 'cost starts at the month start'), off: t('gider yazılmıyor', 'no cost is written') };

// Ozet seridinin besinci degeri: { value, title }
export function costCell(item) {
  const c = book().item(item);
  if (!c.owner) return { value: t('yok', 'none'), title: t('Ülkesi yok, gideri yok', 'No country, no cost') };
  if (c.why) return { value: '-', title: whyText(c) };
  return { value: money(c.monthly, c.currency), title: `${t('{o} bu birliğe {v} öder', '{o} pays {v} for this unit', { o: ownerName(c.owner), v: monthText(c.monthly, c.currency) })}${c.est ? ` (${t('oyun hesabı', 'game estimate')})` : ''}` };
}

// "Türkiye öder (tarafının ülkesi) · Değiştir"
export function payerLine(item) {
  const c = book().item(item);
  const text = !c.owner ? t('Ülkesi yok, gideri yok', 'No country, no cost')
    : c.from === 'item' ? t('{o} öder (bu birlik için seçildi)', '{o} pays (chosen for this unit)', { o: ownerName(c.owner) }) : t('{o} öder (tarafının ülkesi)', "{o} pays (its party's country)", { o: ownerName(c.owner) });
  const why = whyText(c);
  return el('div.ac-payer', { dataset: { payer: c.owner || '-', from: c.from } }, el('span', {}, text),
    markWrite(el('button.btn.sm.ghost', { type: 'button', dataset: { field: 'payer.change' }, 'aria-label': t('Giderini ödeyen ülkeyi değiştir', 'Change the country that pays'), onclick: () => openPayer([item.id]) }, t('Değiştir', 'Change'))),
    why ? el('p.hint', {}, why) : null);
}
// Secilen birliklerin toplami, odeyen ulkeye gore (coklu secim ozeti): "Aylık gider: Türkiye ₺1,6 Mr, Suriye 24 Mn SYP"; kimse odemiyorsa "yok"
export function totalText(items) {
  const by = new Map();
  for (const it of items) {
    const c = book().item(it);
    if (c.owner && !c.why) by.set(c.owner, { v: (by.get(c.owner) || { v: 0 }).v + c.monthly, code: c.currency });
  }
  const list = [...by].map(([o, x]) => `${ownerName(o)} ${money(x.v, x.code)}`);
  return t('Aylık gider: {x}', 'Monthly cost: {x}', { x: list.length > 3 ? `${list.slice(0, 3).join(', ')} ${t('ve {n} ülke daha', 'and {n} more', { n: list.length - 3 })}` : list.join(', ') || t('yok', 'none') });
}
export const costSig = (item) => JSON.stringify([costCell(item), book().item(item).from]);

// ---------------------------------------------------------------- odeyeni secme

const COUNTRIES = Object.freeze({ forEachBaseFeature, getCountryName, isCountryRemoved });

// Secilen birliklerin giderini kim odesin: her secenegin altinda o ulkeye aylik tutari. Tek tikla yazilir, tek Ctrl+Z
export async function openPayer(ids) {
  const items = ids.map((id) => store.rawItem(id)).filter((it) => it && it.type === 'marker');
  if (!items.length) return;
  const B = book();
  const sum = (owner) => items.reduce((n, it) => n + B.cost(it, owner), 0);
  const line = (owner) => { const p = B.payer(owner); return p.why ? WHY_SHORT[p.why] : monthText(sum(owner), p.currency); };
  const same = items.every((it) => (it.payer || '') === (items[0].payer || '')) ? items[0].payer || '' : null;
  const owners = [...new Set(items.map((it) => B.item({ ...it, payer: undefined }).owner))];
  const own = owners.length > 1 ? t('her birlik kendi tarafının ülkesinden', 'each unit from the country of its party')
    : owners[0] ? `${ownerName(owners[0])}, ${line(owners[0])}` : t('tarafının ülkesi yok', 'its party has no country');
  const { cards, rest } = countryChoices(ownerOptions({ countries: COUNTRIES }, same && same !== NO_COUNTRY ? same : ''), store.raw.govs, '');
  let close = null;
  const write = async (payer) => {
    close(true);
    const patch = { payer: payer || null };
    await guard(items.length === 1 ? op('item:update', { id: items[0].id, patch }) : op('items:bulkUpdate', { ids: items.map((it) => it.id), patch }));
  };
  const tile = (value, name, sub) => markWrite(el(`button.ac-tile${value === same ? '.on' : ''}`, { type: 'button', 'aria-pressed': String(value === same), dataset: { field: `payer.${value || 'auto'}` }, onclick: () => write(value) },
    el('b', {}, name), el('span', {}, sub)));
  const list = el('div.ac-tiles', {}, ...cards.map((x) => tile(x.value, x.label, line(x.value))));
  const find = cards.length > 12 ? markLocal(el('input.input', { type: 'search', placeholder: t('Ülke ara', 'Find a country'), 'aria-label': t('Ülke ara', 'Find a country'), dataset: { field: 'payer.find' },
    oninput: () => { const q = find.value.trim().toLocaleLowerCase('tr'); for (const n of list.children) n.hidden = !!q && !n.textContent.toLocaleLowerCase('tr').includes(q); } })) : null;
  const other = rest.length ? markWrite(el('select.input', { 'aria-label': t('Başka bir ülke', 'Another country'), dataset: { field: 'payer.other' }, onchange: () => { if (other.value) write(other.value); } },
    el('option', { value: '' }, t('Başka bir ülke…', 'Another country…')), ...rest.map((x) => el('option', { value: x.value }, x.label)))) : null;
  await modal({
    title: t('Giderini kim ödesin?', 'Who pays for it?'),
    body: el('div.ac-pick', {},
      el('div.ac-tiles.ac-first', {}, tile('', t('Tarafının ülkesi', 'Country of its party'), own), tile(NO_COUNTRY, t('Ülkesi yok (milis)', 'No country (militia)'), t('kimse ödemez', 'no one pays'))),
      find, list, other,
      el('p.hint', {}, t('Savaş kaybı ve takviye bedeli de bu ülkeye yazılır. Delegeler seçimi görmez.', 'War losses and reinforcement costs also count for this country. Delegates do not see the choice.'))),
    actions: [{ label: t('Vazgeç', 'Cancel'), value: null }],
    autoFocusInput: false,
    extraClass: 'ac-modal',
    onOpen: (ctx) => { close = ctx.close; const on = ctx.box.querySelector('.ac-tile.on') || ctx.box.querySelector('.ac-tile'); if (on) on.focus({ preventScroll: true }); },
  });
}

// ---------------------------------------------------------------- birim gideri (katalog, "Kac tane?", takviye)

export const payerName = ownerName;
// n birimin aylik gideri o ulkeye: "ayda ₺1,1 Mn" ya da '' (ulkesi yok, hesaplanamiyor)
export function typeCost(type, owner, n = 1) {
  if (!type || !owner) return '';
  const B = book();
  const p = B.payer(owner);
  return p.why ? '' : monthText(n * B.type(type, owner), p.currency);
}

// ---------------------------------------------------------------- ulke penceresi: ordunun dokumu

const TOP = 5;
let open = false;

// Aylik netin altinda: en pahali bes tur ve toplam; eski kartta butcede sayilan pay ve "Tamamını gidere yaz". Birligi olmayan ulkede null
export function armyDetails(owner) {
  const A = book().army(owner);
  const p = book().payer(owner);
  if (p.why || !A.rows.length) return null;
  const text = (v) => money(v, p.currency);
  const top = A.rows.slice(0, TOP);
  const rest = A.rows.slice(TOP);
  const max = top[0].monthly || 1;
  const row = (name, count, v, share) => el('li.ac-row', {}, el('span.ac-name', {}, name), el('span.ac-count', {}, count),
    el('span.ac-bar', { 'aria-hidden': 'true' }, el('i', { style: { width: `${Math.max(2, Math.round(share * 100))}%` } })), el('b', {}, text(v)));
  const held = Math.abs(A.held) > Math.max(1, A.sum * 1e-3); // yuvarlama artigi yazilmaz
  const node = el('details.ac-army', { dataset: { part: 'army' } },
    el('summary', { dataset: { field: 'gov.army' } }, el('b', {}, t('Ordunun dökümü', 'Army breakdown')), el('span', {}, monthText(A.sum, p.currency))),
    el('ul.ac-rows', {}, ...top.map((x) => row(unitTypeName(unitTypeById(x.typeId)) || t('(silinmiş tür)', '(deleted type)'), fmtNum(x.count), x.monthly, x.monthly / max)),
      rest.length ? row(t('{n} tür daha', rest.length === 1 ? '1 more type' : '{n} more types', { n: rest.length }), fmtNum(rest.reduce((n, x) => n + x.count, 0)), rest.reduce((n, x) => n + x.monthly, 0), 0) : null),
    held ? el('div.ac-held', {}, el('p.hint', {}, A.held > 0
      ? t('{v} zaten bütçede: ülke eski kayıttan geldiğinde bu birlikler giderin içindeydi.', '{v} is already in the budget: these units were inside the spending when the country came from an old save.', { v: text(A.held) })
      : t('Ordu satırı eski hesapla {v} fazla yazıyor.', 'The army line still shows {v} more, from the old calculation.', { v: text(-A.held) }),
    A.open ? '' : ` ${t('Tarih ilerleyince yeni hesap başlar; o gün satır oynamaz.', 'The new calculation starts when the date moves on; the line does not jump that day.')}`),
    A.open ? markWrite(el('button.btn.sm', { type: 'button', dataset: { field: 'gov.army.full' }, onclick: () => guard(op('gov:model', { id: owner, action: 'army' })) },
      A.held > 0 ? t('Tamamını gidere yaz', 'Write all of it as spending') : t('Yeni hesaba geç', 'Use the new calculation'))) : null) : null,
    el('p.hint', {}, t('Onarımda ve iyileşmede bekleyenler ile gemideki uçaklar sayılır; planlanan ve imha edilen birlik sayılmaz. Bu döküm yalnız Kriz Masasında.', 'Troops waiting for repair or recovery and aircraft aboard ships count; planned and destroyed units do not. Only the Crisis Staff sees this breakdown.')));
  node.open = open;
  node.addEventListener('toggle', () => { open = node.open; });
  return node;
}

// ---------------------------------------------------------------- savas raporu: kaybi yerine koyma (SPEC-v47 C5)

// nameOf(yan) -> yanin adi. Doner: bolum dugumu ya da null (kimse bir sey yitirmedi)
export function replaceSection(report, nameOf) {
  const { sides } = replacementCost(store.raw, report);
  const rows = (report.sides || []).map((side) => {
    const x = sides.get(side.key);
    if (!x || !(x.payers.length || x.free)) return null;
    const parts = x.payers.filter((p) => p.cost > 0).map((p) => [ownerName(p.owner) === nameOf(side) ? '' : ownerName(p.owner), money(p.cost, p.currency)].filter(Boolean).join(' ')); // ad iki kez yazilmaz
    if (x.free) parts.push(t('{n} birimin bedeli yazılmaz', x.free === 1 ? 'no cost is written for 1 troop' : 'no cost is written for {n} troops', { n: fmtNum(x.free) }));
    return parts.length ? el('li', { dataset: { side: side.key } }, el('b', {}, nameOf(side)), el('span', {}, parts.join(', '))) : null;
  }).filter(Boolean);
  if (!rows.length) return null;
  return el('section.rep-civ.rep-replace', { dataset: { field: 'rep.replace' } },
    el('h4', {}, t('Kaybı yerine koymanın tutarı', 'Cost of replacing the losses')),
    el('ul', {}, ...rows),
    el('p.muted.small', {}, t('Bugünkü fiyatla, "Takviye et" ile aynı hesap (oyun değeri). Onarılacak araçlar ve birliğe dönecek yaralılar sayılmaz.',
      'At today\'s prices, worked out like "Reinforce" (game value). Vehicles that can be repaired and wounded who will return are not counted.')));
}
