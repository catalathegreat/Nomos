# Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; duman senaryosu s05: bulten.
# Kriz Masasi iki bulten yazar: once yalniz Kabine B'ye, sonra herkese acik. Olcut: Kabine A delegesi acik olani
# 2 sn icinde gorur; Kabine B bulteninin metni onun cercevelerinde ve DOM'unda 0 (kiyas olayi: acik bulten ayni
# baglantidan sonra geldi, yani B bulteni gitseydi once gelmis olurdu). Kiyas: Kabine B delegesi B bultenini gorur.
import time

import denetim
from ortak import SenaryoHatasi
from secici import S, ad, sec

ACIK = 'Duman açık bülteni: sınır kapısı yeniden açıldı.'
B_YALNIZ = 'Duman Kabine B bülteni: gizli görüşme yarın.'


def yaz(masa, metin, mod, grup=None):
    masa.locator(S['bulten_metni']).fill(metin)
    masa.locator(S['bulten_gorunurluk']).select_option(mod)
    if grup:
        masa.locator(S['bulten_secim']).get_by_label(grup, exact=True).check()
    masa.locator(S['bulten_gonder']).click()
    masa.locator(S['bulten_kart'], has_text=metin).first.wait_for()


def kos(o):
    _, masa, _ = o.baglam('masa')
    o.giris(masa, 'kriz_masasi')
    _, delege, dk = o.baglam('delege')
    o.giris(delege, 'savunma_bakani')
    delege.locator(sec('sekme', ad='updates')).click()
    # Kiyas: Kabine B delegesi kendi bultenini gorur (secim gercekten yapildi)
    _, b_delege, _ = o.baglam('kabine-b')
    o.giris(b_delege, 'karsi_komite')
    b_delege.locator(sec('sekme', ad='updates')).click()
    masa.locator(sec('sekme', ad='updates')).click()

    yaz(masa, B_YALNIZ, 'custom', grup=ad('kabine_b'))
    t0 = time.perf_counter()
    yaz(masa, ACIK, 'public')
    delege.locator(S['bulten_kart'], has_text=ACIK).first.wait_for()
    o.olc('canli_yayilim', (time.perf_counter() - t0) * 1000, hedef=2000)
    b_delege.locator(S['bulten_kart'], has_text=B_YALNIZ).first.wait_for()

    r = denetim.gizli_tara(dk, delege, (B_YALNIZ,))
    if not denetim.gizli_yok_mu(r):
        raise SenaryoHatasi(f'Kabine B bülteni Kabine A delegesinde / the Cabinet B bulletin reached Cabinet A: {r}')


SENARYO = dict(ad='s05', baslik=('Bülten', 'Bulletin'), kos=kos, cekirdek=True)
