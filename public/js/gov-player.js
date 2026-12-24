// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). "Kim oynuyor?" satiri (docs/SPEC-v42.md 2.3): ulke kurulumunda ve
// kurulmus ulkenin Durum ekraninda taraf yongalari. Tek dokunus tarafin girislerini ulkenin delegasyonuna yazar (gov:setup, gov:player);
// altindaki cumle kimin neyi gorecegini soyler. Yalniz Kriz Masasi. Kurallar shared/gov-players.js'te.
import { store } from './store.js';
import { el } from './ui.js';
import { markLocal, markWrite } from './offline.js';
import { t } from '/shared/i18n.js';
import { partiesOf as allParties, playersOf, handPicked, partyNamed, commonNames } from '/shared/gov-players.js';

export { partyNamed, commonNames };
// Onerilen taraflar: gozlemci girisi ulke oynamaz (zaten secili olan gorunur kalir)
export const partiesOf = (state, on = []) => allParties(state).filter((x) => !x.observer || on.includes(x.id));
const SHOWN = 6; // ilk bakista bu kadar taraf; fazlasi "Öteki taraflar"

export const partyName = (x) => t(x.name, x.nameEn);
export const signInText = (n) => (n ? t('{n} giriş', n === 1 ? '1 sign-in' : '{n} sign-ins', { n }) : t('giriş yok', 'no sign-in'));

// Secimin sonucu. done: kurulmus ulke (simdiki zaman)
export function playerSentence(party, { done = false, extra = 0 } = {}) {
  const more = extra ? ` ${t('Ayrıca elle seçilmiş {n} giriş de görüyor (Ayarlar).', extra === 1 ? '1 more sign-in picked by hand also sees them (Settings).' : '{n} more sign-ins picked by hand also see them (Settings).', { n: extra })}` : '';
  if (!party) {
    if (extra) return more.trim();
    return done ? t('Kasasını ve "Neden?" sayfasını yalnız Kriz Masası görüyor.', 'Only the Crisis Staff sees its treasury and the "Why?" page.')
      : t('Kasasını ve "Neden?" sayfasını yalnız Kriz Masası görecek.', 'Only the Crisis Staff will see its treasury and the "Why?" page.');
  }
  const n = party.members.length;
  const p = partyName(party);
  if (!n) return t('{p} tarafının girişi yok; ekleyeceğiniz giriş bu ülkeyi kendiliğinden oynar.', '{p} has no sign-in; the one you add will play this country by itself.', { p }) + more;
  return (done ? t('{p}: {n} giriş bu ülkenin kasasını ve "Neden?" sayfasını görüyor.', n === 1 ? '{p}: 1 sign-in sees the treasury and the "Why?" page of this country.' : '{p}: {n} sign-ins see the treasury and the "Why?" page of this country.', { p, n })
    : t('{p}: {n} giriş bu ülkenin kasasını ve "Neden?" sayfasını görecek.', n === 1 ? '{p}: 1 sign-in will see the treasury and the "Why?" page of this country.' : '{p}: {n} sign-ins will see the treasury and the "Why?" page of this country.', { p, n })) + more;
}

// Yongalar. o: { field (data-field oneki), parties, on: [secili kimlik], first: once gelecek taraf, all, onAll(), onPick(kimlik | ''), write }
export function partyChips(o) {
  const rank = (x) => (o.on.includes(x.id) ? 0 : o.first && x.id === o.first.id ? 1 : 2);
  const list = o.parties.map((x, i) => [x, i]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map(([x]) => x);
  const shown = o.all || list.length <= SHOWN + 1 ? list : list.slice(0, SHOWN);
  const chip = (id, color, text, hint) => {
    const on = id ? o.on.includes(id) : !o.on.length && !o.mixed;
    const node = el(`button.gov-chip.gov-party${on ? '.on' : ''}`, {
      type: 'button', dataset: { field: `${o.field}.${id || 'none'}` }, 'aria-pressed': on ? 'true' : 'false', onclick: () => o.onPick(id),
    }, color ? el('i.gov-party-dot', { 'aria-hidden': 'true', style: { background: color } }) : null, el('span', {}, text), hint ? el('span.gov-party-n', {}, hint) : null);
    return o.write ? markWrite(node) : markLocal(node);
  };
  return el('div.gov-presets.gov-parties', { role: 'group', 'aria-label': t('Kim oynuyor?', 'Who plays it?') },
    chip('', '', t('Kimse', 'Nobody'), ''),
    ...shown.map((x) => chip(x.id, x.color, partyName(x), signInText(x.members.length))),
    shown.length < list.length ? markLocal(el('button.gov-chip.gov-party-more', { type: 'button', dataset: { field: `${o.field}.more` }, onclick: () => o.onAll() },
      t('Öteki taraflar ({n})', 'Other parties ({n})', { n: list.length - shown.length }))) : null);
}

// Durum ekraninin satiri. s: { open, all } pencerenin bellegi; onChange(): yeniden ciz; onPick(kimlik | '')
export function playerLine({ owner, names, s, onChange, onPick }) {
  const on = playersOf(store.raw, owner);
  const parties = partiesOf(store.raw, on.map((x) => x.id));
  const extra = handPicked(store.raw, owner, on);
  const who = on.length ? on.map((x) => `${partyName(x)} · ${signInText(x.members.length)}`).join(', ') : extra ? t('elle seçilmiş {n} giriş', extra === 1 ? '1 sign-in picked by hand' : '{n} sign-ins picked by hand', { n: extra }) : t('kimse', 'nobody');
  const box = el('section.gov-player', { dataset: { part: 'player' }, 'aria-label': t('Kim oynuyor?', 'Who plays it?') },
    el('div.gov-player-top', {}, el('span.gov-player-lab', {}, t('Kim oynuyor?', 'Who plays it?')), el('b.gov-player-who', {}, who),
      parties.length ? markLocal(el('button.btn.sm.ghost', { type: 'button', dataset: { field: 'gov.player.edit' }, 'aria-expanded': s.open ? 'true' : 'false', onclick: () => { s.open = !s.open; onChange(); } },
        s.open ? t('Kapat', 'Close') : t('Değiştir', 'Change'))) : null));
  if (!parties.length) { box.append(el('p.gov-note', {}, t('Henüz taraf yok: Taraflar sekmesinden ekleyin.', 'No party yet: add one in the Parties tab.'))); return box; }
  if (!s.open) return box;
  box.append(partyChips({ field: 'gov.player', parties, on: on.map((x) => x.id), mixed: extra > 0, first: partyNamed(parties, names), all: s.all, onAll: () => { s.all = true; onChange(); }, onPick, write: true }));
  for (const x of on.length ? on : [null]) box.append(el('p.gov-note', {}, playerSentence(x, { done: true, extra: x === on[on.length - 1] || !x ? extra : 0 })));
  return box;
}
