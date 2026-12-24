// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Isgal altindaki illerin ekran parcalari (docs/SPEC-v46.md 2): il panelindeki
// kutu ve "İli aktar" dugmesi, ulke penceresindeki serit, aylik dokumun sayilari. Kriz Masasi sunucunun listesini (held-watch.js), oteki izleyici
// yalniz kendi kopyasini (card.held) okur: birlik adini gormez, tarafi yalniz gordugu ikonun renk etiketinden bilir.
import { store } from './store.js';
import { el } from './ui.js';
import { markWrite, markLocal } from './offline.js';
import { t, pick } from '/shared/i18n.js';
import { provinceCountry } from '/shared/admin1.js';
import { heldTax } from '/shared/world-inputs.js';
import { ensureAdmin1, focusCountry, provinceFeature } from './countries-core.js';
import { getCountryName } from './countries-draft.js';
import { ownerName, settingsNow } from './gov-names.js';
import * as M from './gov-model.js';
import { SIEGE_SVG } from './siege-mark.js';
import { heldRow, heldRowsNow, heldSeen } from './held-watch.js';

const CHIPS = 8;
const flag = () => el('span.siege-ico', { 'aria-hidden': 'true', html: SIEGE_SVG.occupied });
const partyName = (id) => { const f = (store.raw.factions || []).find((x) => x.id === id); return f ? f.name : ''; };
const unitNames = (ids) => {
  const list = ids.map((id) => store.rawItem(id)).filter(Boolean).map((it) => pick(it, 'title') || t('Adsız birlik', 'Untitled unit'));
  return list.slice(0, 3).join(', ') + (list.length > 3 ? ` +${list.length - 3}` : '');
};

// SPEC-v49 P-1: ili gercekte kimse tutmuyor, x.id delegasyonu eksik gordugu icin oyle saniyor (shared/world-inputs.js doubt)
export const doubtText = (x, owner) => {
  const list = x.units.length ? t('. Görmediği: {l}', '. It cannot see: {l}', { l: unitNames(x.units) }) : '';
  return (x.id === owner ? t('{c} bu ili elinden çıkmış sanıyor', '{c} believes this province is lost', { c: ownerName(x.id) })
    : t('{c} kendini burada daha güçlü sanıyor', '{c} believes it is stronger here', { c: ownerName(x.id) })) + list;
};

// Il paneli. give({ province, to }): il aktar penceresi (province-transfer-ui.js) ya da acilamiyorsa null. Isgal yoksa null
export function provinceHeldBox(code, { give = null } = {}) {
  const row = heldRow(code);
  const seen = heldSeen().get(code);
  if (!seen && !(row && row.doubt)) return null;
  const say = [];
  const gains = () => { if (row.gain.length) say.push(t('{by} ilin vergisinin en çok yarısını alıyor.', '{by} gets at most half of these taxes.', { by: row.gain.map(ownerName).join(', ') })); };
  const unpaid = () => {
    const card = store.rawGov(row.owner);
    const tax = M.moneyText(heldTax(store.raw, row), M.currencyUnit((card && card.currency) || '', settingsNow().fx));
    if (row.lost && tax) say.push(t('{owner} bu ilden ayda {v} vergi alamıyor.', '{owner} cannot collect {v} a month in taxes here.', { owner: ownerName(row.owner), v: tax }));
  };
  if (row && row.doubt) {
    say.push(...row.doubt.map((x) => `${doubtText(x, row.owner)}.`));
    unpaid();
    gains();
    return el('div.siege-box.siege-hidden.held-box', { dataset: { siege: 'doubt' }, role: 'status' },
      el('div.siege-text', {}, el('strong', {}, t('İl işgal altında değil', 'The province is not occupied')), ...say.map((x) => el('span', {}, x)),
        el('span.siege-soft', {}, t('Delegasyon o birlikleri görünce kendiliğinden düzelir.', 'It corrects itself once the delegation can see those units.'))));
  }
  if (row) {
    const owner = ownerName(row.owner);
    const by = row.holder ? ownerName(row.holder) : partyName(row.party);
    say.push(t('{by} burada daha güçlü: {list}', '{by} is stronger here: {list}', { by, list: unitNames(row.units) }));
    unpaid();
    if (!row.lost) say.push(t('{owner} delegasyonu birliği görmüyor: kaybı işlenmiyor.', 'The delegation of {owner} cannot see the unit: its loss is not applied.', { owner }));
    gains();
  } else if (seen.owner && seen.by) say.push(t('{by} birlikleri bu ili tutuyor. {owner} buradan vergi alamıyor.', 'Units of {by} hold this province. {owner} cannot collect taxes here.', { by: seen.by, owner: ownerName(seen.owner) }));
  else if (seen.owner) say.push(t('Düşman birlikleri bu ili tutuyor. {owner} buradan vergi alamıyor.', 'Enemy units hold this province. {owner} cannot collect taxes here.', { owner: ownerName(seen.owner) }));
  else say.push(t('{by} birlikleri bu ili tutuyor ve vergisinin en çok yarısını alıyor.', 'Units of {by} hold this province and get at most half of its taxes.', { by: ownerName(seen.holder) }));
  // Aktarma taslakta bekliyorsa dugme ikinci kez cikmaz: isgal, il yayinlaninca biter
  const ov = row && store.raw.countries && store.raw.countries[code];
  const next = (ov && ov.pending && ov.pending.owner) || '';
  const to = row && !next ? row.holder : '';
  return el('div.siege-box.held-box', { dataset: { siege: 'province' }, role: 'status' },
    flag(),
    el('div.siege-text', {},
      el('strong', {}, t('İşgal altında', 'Occupied')),
      ...say.map((x) => el('span', {}, x)),
      el('span.siege-soft', {}, next ? t('{to} ülkesine aktarma hazır: yayınlayınca işgal biter.', 'The transfer to {to} is ready: the occupation ends when you publish it.', { to: ownerName(next) })
        : t('Sınır değişmedi: birlik gidince kendiliğinden biter.', 'The border has not changed: it ends on its own when the unit leaves.'))),
    to && give ? markWrite(el('button.btn.small.primary', { type: 'button', dataset: { field: 'province.give' }, title: t('İl aktar penceresi bu alıcıyla açılır; onaylamadan hiçbir şey değişmez', 'Opens the transfer window with this receiver; nothing changes until you confirm'), onclick: () => give({ province: code, to }) },
      t('İli aktar → {to}', 'Transfer to {to}', { to: ownerName(to) }))) : null);
}

// Panelin yeniden cizim imzasi
export const heldText = (code) => (provinceHeldBox(code) || {}).textContent || '';

// Ulke penceresi: elinden cikan ve tuttugu iller; cipe dokununca harita oraya gider. Gosterilecek sey yoksa null
export function heldStrip({ owner, card, desk, onShow }) {
  const all = desk ? heldRowsNow() : [];
  const rows = all.filter((r) => !r.doubt);
  const doubt = all.flatMap((r) => (r.doubt || []).filter((x) => x.id === owner).map(() => r));
  const own = (card && card.held) || { lost: [], held: [] };
  const lost = desk ? rows.filter((r) => r.lost && r.owner === owner).map((r) => r.code) : own.lost;
  const held = desk ? rows.filter((r) => r.gain.includes(owner)).map((r) => r.code) : own.held;
  const unseen = rows.filter((r) => !r.lost && r.owner === owner);
  if (!lost.length && !held.length && !unseen.length && !doubt.length) return null;
  const names = (list) => list.map((r) => getCountryName(r.code)).join(', ');
  const [gone, taken] = [doubt.filter((r) => r.owner === owner), doubt.filter((r) => r.owner !== owner)];
  const chip = (code) => {
    const name = el('span', {}, getCountryName(code));
    if (!provinceFeature(code)) ensureAdmin1(provinceCountry(code)).then(() => { name.textContent = getCountryName(code); });
    return markLocal(el('button.siege-chip', { type: 'button', dataset: { field: `gov.held.${code}` }, title: t('Haritada göster', 'Show on map'), onclick: () => onShow(code) }, flag(), name));
  };
  const part = (head, codes) => (codes.length ? [el('strong.siege-head', {}, head),
    el('div.siege-chips', {}, ...codes.slice(0, CHIPS).map(chip), codes.length > CHIPS ? el('span.siege-soft', {}, `+${codes.length - CHIPS}`) : null)] : []);
  return el('section.siege-strip', { dataset: { part: 'held' }, 'aria-label': t('İşgal altındaki iller', 'Occupied provinces') },
    ...part(t('{n} il işgal altında', lost.length === 1 ? '1 province occupied' : '{n} provinces occupied', { n: lost.length }), lost),
    ...part(t('{n} ili elinde tutuyor', held.length === 1 ? 'Holds 1 province' : 'Holds {n} provinces', { n: held.length }), held),
    unseen.length ? el('div.siege-hint', {}, el('span', {}, t('Delegasyonun görmediği birlikler {list} içinde: kayıp işlenmiyor.', 'Units the delegation cannot see are in {list}: no loss is applied.', { list: names(unseen) }))) : null,
    taken.length ? el('div.siege-hint', {}, el('span', {}, t('Tutmadığı hâlde tuttuğunu sandığı iller: {list}', 'Provinces it wrongly believes it holds: {list}', { list: names(taken) }))) : null,
    gone.length ? el('div.siege-hint', {}, el('span', {}, t('Elinde olduğu hâlde işgal altında sandığı iller: {list}', 'Its own provinces it wrongly believes are occupied: {list}', { list: names(gone) }))) : null);
}

export const showProvince = (code) => { store.select({ kind: 'country', id: code }); focusCountry(code); };

// Aylik dokum: econView'un tek isgal kalemi, elinden cikan ve tuttugu illerin sayilariyla (gov-model.js netParts okur)
export function withHeld(ev, world, card) {
  const own = card && card.held;
  const land = world && world.land ? { n: world.land.n, held: world.land.held, gain: world.land.gain } : own ? { n: own.lost.length, held: own.held.length, gain: own.gain } : null;
  if (land && ev && ev.money && ev.money.parts && ev.money.parts.occ !== undefined) ev.money = { ...ev.money, parts: { ...ev.money.parts, land } };
  return ev;
}
