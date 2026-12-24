// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Taraf kartinda "Ülkesi: Türkiye (kendiliğinden)" satiri ve degistirme
// (docs/SPEC-v41.md 1). Savas kaybi, ordu gideri ve takviye bedeli bu ulkeye yazilir. Kendiliginden bulma shared/party-country.js'te.
// Yalniz Kriz Masasi: taraf listesi ve bu bag delegeye hic gitmez.
import { store } from '../store.js';
import { op } from '../api.js';
import { el, guard } from '../ui.js';
import { svgIcon } from '../map.js';
import { markLocal, markWrite } from '../offline.js';
import { baseNamesOf, openGovDialog, ownerName } from '../gov-dialog.js';
import { t } from '/shared/i18n.js';
import { NO_COUNTRY, foldName, linkCountryNames, partyCountryIndex } from '/shared/party-country.js';
import { forEachBaseFeature, getCountryName, isCountryRemoved } from '../countries.js';
import { ownerOptions } from './economy-item.js';

const COUNTRIES = Object.freeze({ forEachBaseFeature, getCountryName, isCountryRemoved });

let editing = '';

// Secenekler: kendiliginden, ulkesi yok, ulke durumu olanlar, otekiler. all: [{ value, label }] (economy-item.js ownerOptions)
export function countryChoices(all, govs, autoName) {
  const has = (x) => Object.hasOwn(govs || {}, x.value);
  const list = all.filter((x) => x.value);
  return {
    top: [{ value: '', label: autoName ? t('Kendiliğinden ({n})', 'Automatic ({n})', { n: autoName }) : t('Kendiliğinden', 'Automatic') },
      { value: NO_COUNTRY, label: t('Ülkesi yok (örneğin milis)', 'No country (a militia, for example)') }],
    cards: list.filter(has), rest: list.filter((x) => !has(x)),
  };
}

const option = (x) => el('option', { value: x.value }, x.label);
// Secim listesinin icerigi. current: listede yoksa da gorunecek sahip; autoName: kendiliginden bulunan ulkenin adi
export function countryOptions(current = '', autoName = '') {
  const opts = countryChoices(ownerOptions({ countries: COUNTRIES }, current && current !== NO_COUNTRY ? current : ''), store.raw.govs, autoName);
  return [...opts.top.map(option), opts.cards.length ? el('optgroup', { label: t('Ülke durumu olanlar', 'With a country status') }, ...opts.cards.map(option)) : null,
    opts.rest.length ? el('optgroup', { label: t('Öteki ülkeler', 'Other countries') }, ...opts.rest.map(option)) : null].filter(Boolean);
}
// Bu adla acilacak tarafin kendiliginden baglanacagi ulke ya da ''
export function countryByName(name) {
  linkCountryNames(baseNamesOf);
  return name ? partyCountryIndex({ ...store.raw, factions: [{ id: 'f_yeni', name }] }).of('f_yeni').owner : '';
}
// Ulkesi henuz kurulmamis adin haritadaki ulkesi ya da '': "Türkiye kurulunca ona bağlanır" (taraflar cogunlukla ulkelerden once eklenir)
export function plannedCountry(name) {
  const key = foldName(name);
  let hit = '';
  if (key) forEachBaseFeature((f, code) => { const n = !hit && /^[A-Z]{3}$/.test(code) && !isCountryRemoved(code) ? baseNamesOf(code) : null; if (n && [n.nameTr, n.name].some((x) => foldName(x) === key)) hit = code; });
  return hit && !(store.raw.govs && store.raw.govs[hit]) ? hit : '';
}
export { ownerName };

// Satir kendini yerinde yeniler (odak kaybolmaz: duzenlemede listeye, sonra "Değiştir"e gecer)
export function partyCountryRow(factionId) {
  linkCountryNames(baseNamesOf);
  const f = (store.raw.factions || []).find((x) => x.id === factionId);
  if (!f) return null;
  const { owner, auto } = partyCountryIndex(store.raw).of(factionId);
  const name = owner ? ownerName(owner) : '';
  const text = owner ? (auto ? t('{n} (kendiliğinden)', '{n} (automatic)', { n: name }) : name) : auto ? t('belli değil', 'not known') : t('yok', 'none');
  const row = el('div.party-country', { dataset: { owner: owner || '-' } }, svgIcon('flag'), el('span', {}, t('Ülkesi: ', 'Country: '), el('b', {}, text)));
  const turn = (open) => {
    editing = open ? factionId : '';
    const next = partyCountryRow(factionId);
    if (!next || !row.isConnected) return;
    row.replaceWith(next);
    next.querySelector(open ? 'select' : 'button').focus({ preventScroll: true });
  };
  const button = (field, label, onclick, attrs = {}) => el('button.btn.sm.ghost', { type: 'button', dataset: { field: `ctry.${factionId}${field}` }, onclick, ...attrs }, label);
  if (editing !== factionId) {
    row.append(markWrite(button('', t('Değiştir', 'Change'), () => turn(true), { 'aria-label': t('{p}: ülkesini değiştir', '{p}: change its country', { p: f.name }) })));
    if (owner && store.raw.govs && store.raw.govs[owner]) row.append(markLocal(button('.open', t('Ülke durumu', 'Country status'), () => openGovDialog(owner))));
    else if (owner) row.append(el('p.hint', {}, t('Bu ülkenin durumu girilmemiş: savaşın etkisi işlenmez.', 'This country has no status yet, so the effect of war is not applied.')));
    return row;
  }
  const { country: _c, ...free } = f; // eslint-disable-line no-unused-vars
  const found = partyCountryIndex({ ...store.raw, factions: [free] }).of(factionId).owner;
  // Kapali listede oklar her adimda "change" uretir: klavyeyle secilen deger Enter'da ya da listeden cikinca yazilir
  let keys = false;
  const save = async () => {
    const country = sel.value || null;
    if (editing !== factionId || (f.country || null) === country) return;
    editing = '';
    await guard(op('faction:update', { id: factionId, patch: { country } }));
    turn(false);
  };
  const sel = markWrite(el('select.input.sm', {
    dataset: { field: `ctry.${factionId}.pick` }, 'aria-label': t('{p} tarafının ülkesi', 'Country of {p}', { p: f.name }),
    onkeydown: (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); turn(false); return; }
      keys = e.key !== 'Enter' && !e.altKey;
      if (!keys) save();
    },
    onpointerdown: () => { keys = false; },
    onchange: () => { if (!keys) save(); },
    onblur: (e) => { if (!row.contains(e.relatedTarget)) save(); }, // "Vazgeç" yazmaz
  }, ...countryOptions(f.country, found ? ownerName(found) : '')));
  sel.value = f.country || '';
  row.append(sel, markLocal(button('.cancel', t('Vazgeç', 'Cancel'), () => turn(false))));
  row.append(el('p.hint', {}, t('Savaş kaybı, ordu gideri ve takviye bedeli bu ülkeye yazılır.', 'War losses, army costs and reinforcement costs count for this country.')));
  return row;
}
