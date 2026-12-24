# Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; duman senaryosu s09: hazir guncelleme.
# Kriz Masasi Gelismeler'de bir bulten taslagini "Hazir olarak sakla" ile hazir guncellemelere ekler, sonra elle
# yayinlar. Olcut: yayindan once hazir guncellemenin metni Kabine A delegesinin cercevelerinde ve DOM'unda 0; yayindan
# sonra delege bulteni 2 sn icinde gorur.
import time

import denetim
from ortak import SenaryoHatasi
from secici import S, ad, sec

HAZIR = 'Duman hazır güncellemesi: ateşkes görüşmesi başladı.'


def kos(o):
    _, masa, _ = o.baglam('masa')
    o.giris(masa, 'kriz_masasi')
    _, delege, dk = o.baglam('delege')
    o.giris(delege, 'savunma_bakani')
    delege.locator(sec('sekme', ad='updates')).click()
    masa.locator(sec('sekme', ad='updates')).click()

    masa.locator(S['bulten_metni']).fill(HAZIR)
    masa.locator(S['bulten_gorunurluk']).select_option('public')
    masa.locator(S['hazir_sakla']).click()
    yayinla = masa.locator(S['hazir_yayinla'])
    yayinla.first.wait_for()

    sinir = len(dk.cerceve)
    r = denetim.gizli_tara(dk, delege, (HAZIR,))
    if not denetim.gizli_yok_mu(r):
        raise SenaryoHatasi(f'yayından önce hazır güncelleme delegede / prepared update reached the delegate: {r}')

    yayinla.first.click()
    p = masa.locator(S['hazir_onay'])
    t0 = time.perf_counter()
    p.get_by_role('button', name=ad('yayinla'), exact=True).click()
    delege.locator(S['bulten_kart'], has_text=HAZIR).first.wait_for()
    o.olc('canli_yayilim', (time.perf_counter() - t0) * 1000, hedef=2000)
    if any(HAZIR in c for c in dk.cerceve[:sinir]):
        raise SenaryoHatasi('hazır güncelleme yayından önce delegeye gitti / the prepared update reached the delegate early')


SENARYO = dict(ad='s09', baslik=('Hazır güncelleme', 'Prepared update'), kos=kos)
