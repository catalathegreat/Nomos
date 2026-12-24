// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). v24: "Secili taraflar" listesi (docs/tasarim-v24/
// taraf-tasarim.md 5). Tarafin tek satiri kendi girislerini birlikte isaretler (uc durumlu kutu), oku acinca girisler tek
// tek secilir. Kurallar shared/party.js visibilityRows'ta; burada yalniz cizim. Kayitta yine giris kimlikleri durur.
// Istisnalar: ogede istihbaratla acilmis girisi olan tarafin toplu kutusu kapalidir (kardes giris kesin sayi gormesin);
// karti baska orduda olan giris burada salt okunurdur; sonradan eklenen giris kendiliginden isaretlenmez.
// Kullananlar: ozellikler paneli, katman penceresi, coklu secim penceresi, bulten yazma kutusu.
import { el, clear } from '../ui.js';
import { cardBadge } from '../idbadge.js';
import { svgIcon } from '../map.js';
import { store } from '../store.js';
import { markLocal, markWrite, syncOfflineControls } from '../offline.js';
import { t, pick, label, getLang } from '/shared/i18n.js';
import { ROLE_LABELS } from '/shared/schema.js';
import { visibilityRows, togglePartyVisibility } from '/shared/party.js';
import { seedSiblings } from '/shared/seed-siblings.js';

const openRows = new Set(); // "onek:kart": acik girisler (panel yeniden cizilince acik kalir)

const ids = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);

// SPEC-v25 3.13: bolme kardesleri ayni tahmin sapmasini tasir; biri kesin sayiyla acilinca oteki parcalarin sayisi da hesaplanir
export const seedWarning = () => t('İstihbaratla açık: bu birliklerden birinin kesin sayısını gören taraf, birlikte bölünen öteki parçaların sayısını da hesaplayabilir.',
  'Revealed by intelligence: a party that sees the exact count of one of these units can also work out the counts of the other parts of the same split.');

// Coklu secim: ogelerin istihbarat listelerinin birlesimi (tek ogeymis gibi)
export function intelUnion(items) {
  const out = { profiles: new Set(), groups: new Set() };
  for (const it of Array.isArray(items) ? items : []) {
    const intel = (it && it.intel) || {};
    ids(intel.profiles).forEach((id) => out.profiles.add(id));
    ids(intel.groups).forEach((id) => out.groups.add(id));
  }
  return { intel: { profiles: [...out.profiles], groups: [...out.groups] }, seedIds: (Array.isArray(items) ? items : []).map((it) => it && it.id).filter(Boolean) };
}

// "Tumunu sec" icin gruplar: istihbaratla acilmis grup ve istihbaratli giris tasiyan grup atlanir
export function selectableGroupIds(state, item = null) {
  const intel = (item && item.intel) || {};
  const ps = new Set(ids(intel.profiles));
  const gs = new Set(ids(intel.groups));
  const held = new Set(state.profiles.filter((p) => ps.has(p.id)).flatMap((p) => ids(p.groupIds)));
  return (state.groups || []).map((g) => g.id).filter((id) => !gs.has(id) && !held.has(id));
}

// Doner: { node, ids(), selectAll() (isaretlenenlerle birlikte yeni liste), clear() }.
// onChange(kimlikler) her degisiklikten sonra; liste kendini hemen yeniden cizer. write: kutular sunucuya yazar
// (baglanti yokken pasif). lang testlerde verilir.
export function partyVisibilityPicker({ state, profileIds = [], item = null, prefix, onChange, write = false, lang = getLang() }) {
  let cur = ids(profileIds);
  const box = el('div.pv-list', { role: 'group', 'aria-label': t('Taraflar', 'Parties') });
  const rows = () => visibilityRows(state, { profileIds: cur, item, lang });
  const names = new Map(visibilityRows(state, { lang }).map((r) => [r.card.id, pick(r.card, 'name')]));

  function apply(next) {
    cur = next;
    paint();
    if (onChange) onChange([...cur]);
  }

  function checkbox(field, checked, onToggle) {
    const cb = el('input', { type: 'checkbox', dataset: { field } });
    cb.checked = checked;
    cb.addEventListener('change', () => onToggle(cb.checked));
    return write ? markWrite(cb) : cb;
  }

  const one = (id, on) => apply(on ? [...new Set([...cur, id])] : cur.filter((x) => x !== id));

  function accountRow(row, a) {
    const p = state.profiles.find((x) => x.id === a.id);
    const cb = checkbox(`${prefix}-p-${a.id}${a.readOnly ? `-${row.card.id}` : ''}`, a.checked, (on) => one(a.id, on));
    cb.disabled = !!a.readOnly;
    const home = a.readOnly ? row.card.alsoSees.find((x) => x.id === a.id) : null;
    return el('label.pv-account', {}, cb, el('span.pv-account-name', {}, pick(a, 'name')),
      el('small', {}, home
        ? t('{name} kartında seçilir', 'selected on the {name} card', { name: names.get(home.homeFactionId) || '' })
        : `@${(p && p.username) || ''} · ${label(ROLE_LABELS[p && p.role]) || ''}`));
  }

  function noteOf(row) {
    if (row.locked === 'elsewhere') {
      const home = row.card.alsoSees[0];
      return t('Girişi {name} kartında', 'Its sign-in is on the {name} card', { name: names.get(home && home.homeFactionId) || '' });
    }
    if (row.locked === 'intel' && row.total > 1) return t('İstihbaratla açıldı; girişleri tek tek seçin', 'Revealed by intelligence; select its sign-ins one by one');
    if (row.total > 1) return t('{n}/{m} giriş', '{n} of {m} sign-ins', { n: row.on, m: row.total });
    const role = row.card.accounts[0] && row.card.accounts[0].role;
    return role === 'observer' ? label(ROLE_LABELS.observer) : '';
  }

  function partyRow(row) {
    const card = row.card;
    const single = row.total === 1; // tek giris: kutu dogrudan o giristir
    const main = checkbox(`${prefix}-c-${card.id}`, row.state === 'all', (on) => {
      if (single) { one(card.accounts[0].id, on); return; }
      if (row.canToggle) apply(togglePartyVisibility(cur, row, on));
    });
    main.indeterminate = row.state === 'some';
    main.disabled = !single && !row.canToggle;
    const many = row.accounts.length > 1 || row.locked === 'elsewhere';
    const key = `${prefix}:${card.id}`;
    const open = many && openRows.has(key);
    const note = noteOf(row);
    const listId = `${prefix}-l-${card.id}`;
    const head = el('div.pv-head', {},
      el('label.pv-main', { title: card.accounts.map((a) => `${pick(a, 'name')} (@${a.username})`).join(', ') || null },
        main, cardBadge(card), el('span.pv-text', {}, el('span.pv-name', {}, pick(card, 'name')), note ? el('small.pv-note', {}, note) : null)),
      many ? markLocal(el('button.icon-btn.pv-more', {
        type: 'button', dataset: { field: `${prefix}-x-${card.id}` }, 'aria-expanded': open ? 'true' : 'false', 'aria-controls': listId,
        title: t('{name}: girişleri göster', '{name}: show the sign-ins', { name: pick(card, 'name') }),
        'aria-label': t('{name}: girişleri göster', '{name}: show the sign-ins', { name: pick(card, 'name') }),
        onclick: () => { if (open) openRows.delete(key); else openRows.add(key); paint(); },
      }, svgIcon(open ? 'caretUp' : 'caretDown'))) : null);
    return el('div.pv-row', { dataset: { card: card.id } }, head,
      open ? el('div.pv-accounts', { id: listId }, ...row.accounts.map((a) => accountRow(row, a))) : null);
  }

  function paint() {
    const a = document.activeElement;
    const keep = a && a !== box && box.contains(a) && a.dataset ? a.dataset.field : '';
    clear(box);
    const list = rows();
    if (!list.length) box.append(el('div.insp-muted', {}, t('Henüz taraf yok. Taraflar sekmesinden ekleyin.', 'There are no parties yet. Add them in the Parties tab.')));
    for (const row of list) box.append(partyRow(row));
    // coklu secim penceresi (intelUnion); tek ogede uyariyi ozellikler paneli yazar
    if (item && Array.isArray(item.seedIds) && seedSiblings(state.items, item.seedIds).length) box.append(el('p.hint.pv-seed', {}, seedWarning()));
    if (write) syncOfflineControls(box, store.connected);
    const target = keep ? box.querySelector(`[data-field="${CSS.escape(keep)}"]`) : null;
    if (target && !target.disabled) { try { target.focus({ preventScroll: true }); } catch { /* odak verilemedi */ } }
  }

  paint();
  return {
    node: box,
    ids: () => [...cur],
    // Istihbaratli taraf atlanir (toplu isaret kapali), oteki girisler eklenir
    selectAll() {
      const add = rows().filter((r) => r.locked !== 'intel').flatMap((r) => r.accounts.filter((x) => !x.readOnly).map((x) => x.id));
      cur = [...new Set([...cur, ...add])];
      paint();
      return [...cur];
    },
    clear() { cur = []; paint(); },
  };
}
