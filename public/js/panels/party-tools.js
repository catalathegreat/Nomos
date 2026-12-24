// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). v24: Taraflar sekmesinin ek parcalari tek yerde
// (docs/tasarim-v24/taraf-tasarim.md 8, 10, 11; akis.md 4.7). Sekme bu islevleri cagirir, pencerelerin icini bilmez:
//   notices()      sekme basindaki seritler (girissiz taraflara giris, eslestirme onerisi)
//   headMenu()     ⋯ menusunun satirlari (popupMenu)
//   actions(card)  kart ayrintisinin dugmeleri; cardMenu(card) kart menusunun satirlari
// deps: { send(rows, opts), show(result), password(), remember(girisId, sifre), rerender() }
import { store } from '../store.js';
import { offlineMenuItem } from '../offline.js';
import { t } from '/shared/i18n.js';
import { openPartyBulk, openArmyBulk, armySignInBanner, armySignInLabel, bareArmies } from './party-bulk.js';
import { matchBanner, openMatch, canMatch } from './party-match.js';
import { placeUnitButton } from './party-place.js';
import { legendMenuItem } from './party-legend.js';

export function partyTools({ send, show, password, remember, rerender }) {
  const bulk = async (open) => {
    const out = await open({ send, password, remember });
    if (out) show(out);
  };
  const openBulk = () => bulk(openPartyBulk);
  const openArmySignIns = () => bulk(openArmyBulk);
  const match = async () => { await openMatch(); rerender(); };
  return {
    openBulk,
    openArmySignIns,
    openMatch: match,
    notices: () => [armySignInBanner(openArmySignIns), matchBanner(match)].filter(Boolean),
    headMenu: () => {
      const n = bareArmies().length;
      const w = (item) => offlineMenuItem(item, store.connected);
      return [
        w({ label: t('Toplu taraf ekle…', 'Bulk add parties…'), icon: 'users', onClick: openBulk }),
        n ? w({ label: `${armySignInLabel(n)}…`, icon: 'key', onClick: openArmySignIns }) : null,
        w({ label: t('Orduları ve girişleri eşleştir…', 'Match armies and sign-ins…'), icon: 'link', disabled: !canMatch(), onClick: match }),
      ].filter(Boolean);
    },
    actions: (card) => [placeUnitButton(card)].filter(Boolean),
    cardMenu: (card) => [legendMenuItem(card)].filter(Boolean), // ad, giris ve silme satirlari sekmenin kendisinde
  };
}
