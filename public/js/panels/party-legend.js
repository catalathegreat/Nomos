// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). v24: "Lejantta goster" (docs/tasarim-v24/
// taraf-tasarim.md 8). Tarafin adi ve rengi herkese acik bir renk etiketi olur; hicbir ikon etikete baglanmaz. Acarken
// ne gorulecegi yazar ve onay ister, kapatmak sormaz (ikisi de geri alinir). Yalniz Kriz Masasinin kendi gorunumunde.
import { el, guard, modal } from '../ui.js';
import { op } from '../api.js';
import { store } from '../store.js';
import { t, pick } from '/shared/i18n.js';

const canWrite = () => store.isAdmin() && !store.isViewingAs();

export function legendWarning() {
  return t('Adı ve rengi herkesin lejantında yazar; o renkteki ikonu gören, kime ait olduğunu anlar.',
    'Its name and color are shown in everyone\'s legend; whoever sees an icon of that color knows whose it is.');
}

// Doner: islem gonderildi mi
export async function setPartyLegend(card, on) {
  if (!canWrite() || !card || !card.factionId) return false;
  const name = pick(card, 'name');
  if (on) {
    const v = await modal({
      title: t('Lejantta göster · {name}', 'Show in the legend · {name}', { name }),
      body: el('p', {}, legendWarning()),
      autoFocusInput: false,
      onOpen: (m) => { const cancel = m.box.querySelector('.modal-foot .btn'); if (cancel) cancel.focus(); },
      actions: [{ label: t('Vazgeç', 'Cancel'), value: null }, { label: t('Lejantta göster', 'Show in the legend'), kind: 'primary', value: 'ok' }],
    });
    if (v !== 'ok') return false;
  }
  const r = await guard(op('party:legend', { factionId: card.factionId, on }),
    on ? t('{name} lejantta', '{name} is in the legend', { name }) : t('{name} lejanttan kalktı', '{name} was removed from the legend', { name }));
  return r !== undefined;
}

// Kart menusunun satiri (popupMenu); ordusuz tarafta null
export function legendMenuItem(card) {
  if (!card || !card.army) return null;
  return { label: t('Lejantta göster', 'Show in the legend'), icon: 'legend', checked: !!card.legend, onClick: () => setPartyLegend(card, !card.legend) };
}
