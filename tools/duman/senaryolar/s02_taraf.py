# Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; duman senaryosu s02: taraf ekleme.
# Kriz Masasi Taraflar sekmesinden bir grup ve "Taraf ekle" penceresinden (Gelismis acilir) o gruba bir taraf ekler; yeni
# delege ikinci baglamda girer.
# Olcut: delege girer, kendi gorunen adi hesap menusu dugmesinde.
import secrets

import ortak
from ortak import SenaryoHatasi
from secici import S, ad, sec

GRUP = 'Duman Grubu'
KULLANICI = 'duman_delege'
GORUNEN = 'Duman Delegesi'


def kos(o):
    _, masa, _ = o.baglam('masa')
    o.giris(masa, 'kriz_masasi')
    masa.locator(sec('sekme', ad='profiles')).click()

    masa.locator(S['kabineler']).click()  # v24: Kabineler bolumu altta kapali gelir
    masa.locator(S['grup_ekle']).click()
    p = ortak.pencere(masa)
    p.get_by_label(ad('grup_adi'), exact=True).fill(GRUP)
    p.get_by_role('button', name=ad('ekle'), exact=True).click()
    p.wait_for(state='detached')
    masa.get_by_role('combobox', name=ad('grup_uye_ekle', g=GRUP)).wait_for()

    sifre = 'duman-' + secrets.token_hex(8)
    o.ek_sifreler.append(sifre)
    masa.locator(S['taraf_ekle']).click()
    p = ortak.pencere(masa)
    p.get_by_label(ad('taraf_adi'), exact=True).fill(GORUNEN)
    masa.locator(sec('taraf_alan', alan='np.adv')).click()
    p.get_by_label(ad('kullanici_adi'), exact=True).fill(KULLANICI)
    p.get_by_label(ad('sifre'), exact=True).fill(sifre)
    p.get_by_label(ad('kabine_grup'), exact=True).fill(GRUP)
    p.get_by_role('button', name=ad('ekle_ve_bitir'), exact=True).click()
    # Giris karti penceresi (sifre yalniz bu sekmede); kapat
    masa.locator(sec('taraf_alan', alan='kart.kapat')).click()
    masa.locator(S['pencere']).wait_for(state='detached')
    masa.locator(S['taraf_karti']).filter(has_text=GORUNEN).wait_for()

    _, delege, _ = o.baglam('yeni-delege')
    o.giris_ham(delege, KULLANICI, sifre)
    metin = delege.locator(S['kullanici_dugmesi']).inner_text()
    if GORUNEN not in metin:
        raise SenaryoHatasi(f'hesap menüsünde görünen ad yok / display name missing in the account menu: {metin!r}')


SENARYO = dict(ad='s02', baslik=('Taraf ekleme', 'Adding a party'), kos=kos, cekirdek=True)
