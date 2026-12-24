// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). v24: eski komitede ayri duran giris ve ordular
// (docs/tasarim-v24/taraf-tasarim.md 11). Acilista hicbir sey yazilmaz: sekme basinda kapatilabilir oneri, "Eslestir"
// penceresi (tek party:link, tek geri al adimi). Ayirma party-delete.js'te. Oneri kurali shared/party.js matchSuggestions.
// Bag kurmak hicbir ikonu acmaz: girisler yalniz istihbarat acilirken okunur. Yalniz Kriz Masasinin kendi gorunumunde.
import { el, guard, modal } from '../ui.js';
import { op } from '../api.js';
import { store } from '../store.js';
import { svgIcon } from '../map.js';
import { markWrite } from '../offline.js';
import { cardBadge } from '../idbadge.js';
import { t, pick, getLang } from '/shared/i18n.js';
import { matchSuggestions, partyCards } from '/shared/party.js';

const LS_LATER = 'zorby.matchLater.';
const canWrite = () => store.isAdmin() && !store.isViewingAs();

// '' hic kapatilmadi | 'later' kapatildi | 'again' bir kayit noktasina donus girisleri ayirdi (oneri yeniden cikar)
function banner(next) {
  const key = LS_LATER + ((store.raw.session && store.raw.session.id) || '');
  try {
    if (next !== undefined) localStorage.setItem(key, next);
    return localStorage.getItem(key) || '';
  } catch { return ''; }
}

const none = { show: false, signIns: [], armies: 0, rows: [] };
const suggestions = () => (canWrite() ? matchSuggestions(store.raw) : none);

// ⋯ menusundeki "Eslestir" satiri her zaman durur; eslesecek bir sey yoksa pasif
export const canMatch = () => suggestions().show;

// Seridin tek cumlesi (SPEC-v36 6.6): ne gorundugu ve eslestirince ne olacagi. m: matchSuggestions sonucu
export function matchBannerText(m) {
  const pairs = m.rows.filter((r) => r.profileId).length;
  const a = m.signIns.length;
  if (pairs) {
    return t('{n} taraf iki ayrı kartta görünüyor: eşleştirin, girişi ve ordusu tek kartta toplansın.',
      pairs === 1 ? '1 party shows up as two cards: match them to put its sign-in and army on one card.' : '{n} parties show up as two cards: match them to put each sign-in and army on one card.', { n: pairs });
  }
  // 2B inceleme: "N giris ve M ordu ayri duruyor" ilk kullaniciya bir sey anlatmiyordu; neyin eksik oldugu ve sonucu
  if (m.armies) {
    return t('{o} ordunun girişi yok, {a} girişin ordusu yok: eşleştirince her taraf tek kartta toplanır.',
      '{o} {w} without a sign-in, {a} {s} without an army: match them and each party sits on one card.',
      { a, o: m.armies, s: a === 1 ? 'sign-in' : 'sign-ins', w: m.armies === 1 ? 'army' : 'armies' });
  }
  return t('{a} giriş hiçbir orduya bağlı değil: eşleştirin, istihbarattan açılanları da görsünler.',
    a === 1 ? '1 sign-in is not linked to any army: match it so it also sees what intelligence reveals.' : '{a} sign-ins are not linked to any army: match them so they also see what intelligence reveals.', { a });
}

// Sekme basindaki oneri seridi ya da null. Girissiz ordu ya da adi uyan bir ordu yoksa (or. yalniz basin girisi) serit
// cikmaz; bagi kopan giris varsa cikar. onOpen: "Eslestir" dugmesi
export function matchBanner(onOpen) {
  const m = suggestions();
  const state = banner();
  if (!m.show || state === 'later') return null;
  if (state !== 'again' && !m.armies && !m.rows.some((r) => r.profileId)) return null;
  const node = el('div.party-note', { role: 'region', 'aria-label': t('Eşleştirme önerisi', 'Matching suggestion') }, svgIcon('link'),
    el('div.party-note-main', {},
      el('b', {}, matchBannerText(m)),
      el('div.party-note-btns', {},
        markWrite(el('button.btn.sm.primary', {
          type: 'button', dataset: { field: 'act.match' }, onclick: onOpen,
          title: t('Önce eşleşmeleri gösterir; siz onaylamadan hiçbir şey değişmez.', 'Shows the matches first; nothing changes unless you confirm.'),
        }, t('Eşleştir…', 'Match…'))),
        el('button.btn.sm.ghost', { type: 'button', dataset: { field: 'act.matchLater' }, onclick: () => { banner('later'); node.remove(); } }, t('Şimdi değil', 'Not now')))));
  return node;
}

// Geri yukleme bildiriminin eki (E10); ayrilan giris varsa oneri yeniden cikar
export function restoredText(data) {
  const n = Number(data && data.unlinked) || 0;
  if (!n) return '';
  banner('again');
  return ` ${t('{n} giriş tarafından ayrıldı.', n === 1 ? '1 sign-in was separated from its party.' : '{n} sign-ins were separated from their parties.', { n })}`;
}

const reasonText = (r) => (r === 'same' ? t('aynı ad', 'same name') : r === 'similar' ? t('ad benziyor', 'similar name') : t('öneri yok', 'no suggestion'));

// party:link yuku. rows: matchSuggestions satirlari; chosen: { [factionId]: giris kimligi ya da '' }; take: 'faction' |
// 'profile' (yalniz ordunun tek girisi oluyorsa; cok girisli orduda ordunun adi ve rengi kalir)
export function linksFrom(rows, chosen, take) {
  return rows.filter((r) => chosen[r.factionId]).map((r) => ({
    factionId: r.factionId, profileIds: [chosen[r.factionId]], take: take === 'profile' && !r.accounts ? 'profile' : 'faction',
  }));
}

// Doner: bag kuruldu mu
export async function openMatch() {
  if (!canWrite()) return false;
  const m = suggestions();
  if (!m.show) return false;
  const cards = new Map(partyCards(store.raw, { lang: getLang() }).map((c) => [c.id, c]));
  const selects = new Map();
  const rows = m.rows.map((r) => {
    const sel = el('select.select.sm', { dataset: { field: `match.${r.factionId}` }, 'aria-label': t('{name} için giriş', 'Sign-in for {name}', { name: r.name }) },
      el('option', { value: '' }, t('Bağlama', 'Do not link')),
      ...m.signIns.map((s) => el('option', { value: s.id }, `${pick(s, 'name')} (@${s.username})`)));
    sel.value = r.profileId;
    sel.addEventListener('change', () => { // bir giris tek orduya
      if (sel.value) for (const [id, other] of selects) if (id !== r.factionId && other.value === sel.value) other.value = '';
    });
    selects.set(r.factionId, sel);
    const n = r.accounts;
    return el('tr', {},
      el('td.pb-party', {}, el('span.party-cell', {}, cardBadge(cards.get(r.factionId) || { name: r.name, color: r.color }), el('span.pb-name', {}, r.name)),
        n ? el('small.muted', {}, t('{n} girişi var', n === 1 ? 'has 1 sign-in' : 'has {n} sign-ins', { n })) : null),
      el('td', { dataset: { label: t('İkon', 'Icons') } }, String(r.icons)),
      el('td', { dataset: { label: t('Giriş', 'Sign-in') } }, sel),
      el('td.pm-why', { dataset: { label: t('Neden', 'Why') } }, reasonText(r.reason)));
  });
  const radio = (value, text, on) => {
    const r = el('input', { type: 'radio', name: 'match-take', value, dataset: { field: `match.take.${value}` } });
    r.checked = on;
    return { r, node: el('label.check', {}, r, el('span', {}, text)) };
  };
  const keep = radio('faction', t('Ordunun adı ve rengi kalsın (harita değişmez)', 'Keep the name and color of the army (the map does not change)'), true);
  const own = radio('profile', t('Girişin adı ve rengi alınsın (ordunun ikonları da boyanır)', 'Take the name and color of the sign-in (the army\'s icons are repainted too)'), false);
  const err = el('p.form-error', { role: 'alert', hidden: true });
  const body = el('div.stack', {},
    el('p', {}, t('Yalnız bağ kurulur; kimseye yeni bir şey açılmaz.', 'Only links are made; nothing new is opened to anyone.')),
    el('div.table-wrap', {}, el('table.cred-table.pb-table', {},
      el('thead', {}, el('tr', {}, ...[t('Ordu', 'Army'), t('İkon', 'Icons'), t('Giriş', 'Sign-in'), t('Neden', 'Why')].map((h) => el('th', {}, h)))),
      el('tbody', {}, ...rows))),
    el('fieldset.pm-take', {}, el('legend', {}, t('Ad ve renk', 'Name and color')), keep.node, own.node,
      el('small.muted', {}, t('Girişi olan orduda ordununki kalır.', 'An army that already has a sign-in keeps its own.'))),
    el('p.muted.small', {}, t('Eşleşmeyen giriş ve ordular kendi kartında kalır. Bundan sonra bu tarafa istihbaratla açacağınız ikonları bağlanan giriş de görür.',
      'Sign-ins and armies left unmatched keep their own card. From now on, the linked sign-in also sees the icons you reveal to this party by intelligence.')),
    err);
  const v = await modal({
    title: t('Girişleri ve orduları eşleştir', 'Match sign-ins and armies'),
    body,
    wide: true,
    extraClass: 'pb-modal',
    actions: [
      { label: t('Vazgeç', 'Cancel'), value: null },
      {
        label: t('Eşleştir', 'Match'), kind: 'primary',
        onClick: async () => {
          const links = linksFrom(m.rows, Object.fromEntries([...selects].map(([id, s]) => [id, s.value])), own.r.checked ? 'profile' : 'faction');
          err.hidden = links.length > 0;
          if (!links.length) { err.textContent = t('En az bir satırda giriş seçin.', 'Select a sign-in in at least one row.'); return false; }
          const r = await guard(op('party:link', { links }), t('{n} taraf birleştirildi', links.length === 1 ? '1 party joined' : '{n} parties joined', { n: links.length }));
          return r === undefined ? false : 'ok';
        },
      },
    ],
  });
  return v === 'ok';
}
