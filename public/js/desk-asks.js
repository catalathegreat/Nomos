// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v46 Y6: Kriz Masasina iki oneri, ikisi de tek dokunus ve tek geri al:
//   players  adi ulkeyle ayni olan ama o ulkeyi oynamayan taraflar ulkesine baglanir (gov:player list). Gelismeler'in ve Taraflar'in basinda
//   money    kasasi ya da aylik butcesi bos gercek ulkelerde yalniz onlar oyun degeriyle dolar (gov:setup fill). Yalniz Gelismeler'de
// "Hayır" o ulkeler icin oneriyi bu tarayicida kapatir. Masanin bilerek ulkesiz biraktigi taraf onerilmez. Yalniz Kriz Masasinda iner.
import { store } from './store.js';
import { op } from './api.js';
import { el, toast, errorMessage } from './ui.js';
import { markLocal, markWrite } from './offline.js';
import { t } from '/shared/i18n.js';
import { isStateKey, offMap } from '/shared/gov.js';
import { partyNamed, playersOf, handPicked, commonNames } from '/shared/gov-players.js';
import { NO_COUNTRY } from '/shared/party-country.js';
import { FILL_CASH } from '/shared/gov-real.js';
import { partiesOf, partyName } from './gov-player.js';
import { baseNamesOf, isDesk, ownerName } from './gov-names.js';

const num = (v) => typeof v === 'number' && Number.isFinite(v);
const MAX = 250; // server/ops-gov-setup.js SETUP_MAX
const keyOf = (kind) => `zorby.ask.${kind}.${(store.raw.session && store.raw.session.id) || ''}`;
const mem = new Map(); // depolama kapaliysa bu sekmede gecerli
const refused = (kind) => {
  try { const v = JSON.parse(localStorage.getItem(keyOf(kind)) || '[]'); if (Array.isArray(v)) return [...v, ...(mem.get(keyOf(kind)) || [])]; } catch { /* okunamadi */ }
  return mem.get(keyOf(kind)) || [];
};
function refuse(kind, ids) {
  const all = [...new Set([...refused(kind), ...ids])];
  mem.set(keyOf(kind), all);
  try { localStorage.setItem(keyOf(kind), JSON.stringify(all)); } catch { /* bu sekmede gecerli */ }
}

// ---------------------------------------------------------------- saf model

function countryNames(owner) {
  const it = isStateKey(owner) ? store.rawItem(owner) : null;
  const both = it ? null : baseNamesOf(owner);
  return it ? [it.title, it.titleEn] : [ownerName(owner), ...(both ? [both.nameTr, both.name] : [])];
}
const cardsOf = (state, skip) => Object.entries((state && state.govs) || {}).filter(([id, c]) => c && !skip.includes(id) && !offMap(state, id));

// [{ id, party, name }]: girisi olan taraf, kimsenin oynamadigi ulkenin adini tasiyor
export function unplayed(state, namesOf = countryNames, skip = refused('players')) {
  const parties = partiesOf(state).filter((x) => x.members.length && !(x.faction && x.faction.country === NO_COUNTRY));
  if (!parties.length) return [];
  return cardsOf(state, skip).flatMap(([id]) => {
    const party = partyNamed(parties, [...namesOf(id), ...commonNames(id)]);
    return party && !playersOf(state, id).length && !handPicked(state, id, []) ? [{ id, party: party.id, name: partyName(party) }] : [];
  });
}
// Gercek veriyle kurulup kasasi ya da aylik geliri ve gideri bos kalan ulkeler: [id]
export const moneyless = (state, skip = refused('money')) => cardsOf(state, skip)
  .filter(([, c]) => c.real && !(num((c.econ || {}).budget) && num(c.baseIncome) && num(c.baseExpense))).map(([id]) => id);

// ---------------------------------------------------------------- satirlar

const some = (names) => names.slice(0, 3).join(', ') + (names.length > 3 ? t(' ve {n} daha', ' and {n} more', { n: names.length - 3 }) : '');
function row({ kind, where, text, yes, ids, send }) {
  const field = `ask.${where}.${kind}`;
  return el('div.tie-ask', { role: 'note', dataset: { ask: kind } }, el('span.tie-ask-text', {}, text),
    el('span.tie-ask-btns', {},
      markWrite(el('button.btn.sm.primary', { type: 'button', dataset: { field }, onclick: async (e) => {
        e.currentTarget.disabled = true; // odak duser: satir kalkinca draw geri koyar
        pressed = where;
        try { toast(await send(), 'ok', 7000); } catch (err) { toast(errorMessage(err), 'error', 6000); draw(true); }
      } }, yes)),
      markLocal(el('button.btn.sm.ghost', { type: 'button', dataset: { field: `${field}.no` }, 'aria-label': t('Hayır, bir daha sorma', 'No, do not ask again'), onclick: () => { pressed = where; refuse(kind, ids); draw(); } }, t('Hayır', 'No')))));
}
const linkRow = (where, lone) => row({ kind: 'players', where, ids: lone.map((x) => x.id), yes: lone.length === 1 ? t('Ülkesine bağla', 'Link to its country') : t('Ülkelerine bağla', 'Link to their countries'),
  text: lone.length === 1 ? t('{p} tarafı ülkesine bağlı değil: her ay geleni, gideni ve "Neden?" sayfalarını göremiyor.', 'The party {p} is not linked to its country: it cannot see its monthly income and spending or the "Why?" pages.', { p: lone[0].name })
    : t('Ülkesine bağlı olmayan taraflar: {p}. Her ay geleni, gideni ve "Neden?" sayfalarını göremiyorlar.', 'Parties not linked to their countries: {p}. They cannot see their monthly income and spending or the "Why?" pages.', { p: some(lone.map((x) => x.name)) }),
  send: async () => {
    const n = lone.length;
    await op('gov:player', { list: lone.slice(0, MAX).map(({ id, party }) => ({ id, party })) });
    return t('{n} taraf ülkesine bağlandı. Ctrl+Z geri alır.', n === 1 ? '1 party was linked to its country. Ctrl+Z undoes it.' : '{n} parties were linked to their countries. Ctrl+Z undoes it.', { n });
  } });
const moneyRow = (where, poor) => row({ kind: 'money', where, ids: poor, yes: t('Kasa ve bütçeyi doldur', 'Fill the treasury and budget'),
  text: t('Kasası ya da aylık bütçesi boş: {c}. Delege parayı göremez, gider yalnız borcu büyütür.', 'Empty treasury or monthly budget: {c}. Delegates cannot see the money and spending only adds to the debt.', { c: some(poor.map(ownerName)) }),
  send: async () => {
    const list = poor.slice(0, MAX);
    const r = await op('gov:setup', { list: list.map((id) => ({ id, kind: 'real', fill: [...FILL_CASH] })) });
    const done = (r && r.updated) || [];
    refuse('money', list.filter((id) => !done.includes(id))); // parasinin kuru yok: doldurulamaz, oneri tekrar etmesin
    return t('{n} ülkenin kasası ve bütçesi oyun değeriyle doldu. Ctrl+Z geri alır.', done.length === 1 ? 'The treasury and budget of 1 country now hold game values. Ctrl+Z undoes it.' : 'The treasury and budget of {n} countries now hold game values. Ctrl+Z undoes it.', { n: done.length });
  } });

// ---------------------------------------------------------------- yer

const PLACES = [{ id: 'panel-updates', where: 'updates', head: '.upd-head' }, { id: 'panel-profiles', where: 'parties', head: '.prof-head' }];
const hosts = new Map();
let sig = '';
let pressed = ''; // dugmesine basilan onerinin paneli: satir kalkinca odak kaybolmasin
// Basligin hemen altinda (pacts-panel.js bolumlerini bunun altina koyar)
function place() {
  for (const p of PLACES) {
    const root = document.getElementById(p.id);
    const host = hosts.get(p.where);
    const head = root && root.querySelector(p.head);
    if (head && host && host.childNodes.length && head.nextElementSibling !== host) head.after(host);
  }
}
function draw(force = false) {
  const desk = isDesk();
  const lone = desk ? unplayed(store.raw) : [];
  const poor = desk ? moneyless(store.raw) : [];
  const now = JSON.stringify([lone, poor, poor.map(ownerName)]);
  if (force || now !== sig) {
    sig = now;
    for (const p of PLACES) {
      if (!hosts.has(p.where)) hosts.set(p.where, el('div.desk-asks', { dataset: { asks: p.where } }));
      const host = hosts.get(p.where);
      const had = host.contains(document.activeElement) || (pressed === p.where && (!document.activeElement || document.activeElement === document.body));
      host.replaceChildren(...[lone.length ? linkRow(p.where, lone) : null, poor.length && p.where === 'updates' ? moneyRow(p.where, poor) : null].filter(Boolean));
      if (!host.childNodes.length) host.remove();
      if (had) {
        const root = document.getElementById(p.id);
        const to = host.querySelector('button') || (root && root.querySelector(`${p.head} button`));
        if (to) to.focus({ preventScroll: true });
      }
    }
    pressed = '';
  }
  place();
}

export function initDeskAsks(c) {
  if (!c || !c.store) return;
  let timer = null;
  const later = () => { if (!timer) timer = setTimeout(() => { timer = null; draw(); }, 60); };
  store.on('change', (d) => { if (!d || d.full || d.govs || d.profiles || d.groups || d.war || d.items || d.countries) later(); });
  for (const k of ['viewAs', 'preview', 'countriesLoaded']) store.on(k, later);
  // paneller kendi icerigini bastan kurar: satir yerine doner
  if (typeof MutationObserver === 'function') for (const p of PLACES) { const root = document.getElementById(p.id); if (root) new MutationObserver(place).observe(root, { childList: true }); }
  draw();
  import('./countries.js').then(later, () => {}); // ulke adlari onunla gelir (gov-names.js)
}
