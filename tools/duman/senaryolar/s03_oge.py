# Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; duman senaryosu s03: oge ve delege gorunumu.
# Kriz Masasi yeni bir katman acar (once yalniz Kriz Masasi gorur), isaret araciyla (data-tool=marker) haritaya oge
# koyar, basligini yazar, ogeyi herkese acar; Kabine A delegesinin baglami acik. Olcut: katman gizliyken oge delegeye
# gitmez; acilinca delegede 2 sn icinde gorunur (gecikme olculur ve yazilir).
# SPEC-v37 2: secicide renk sorulmaz, taraf sorulur: Taraf alani var, "Tarafsiz" cipi en sonda, ana cubukta hex kodu yok;
# oge Tarafsiz konur (factionId yok, notr gri).
import re
import time

import ortak
from ortak import SenaryoHatasi
from secici import S, ad, sec

KATMAN = 'Duman Katmanı'
BASLIK = 'Duman İşareti'


def kos(o):
    _, masa, _ = o.baglam('masa')
    o.giris(masa, 'kriz_masasi')
    _, delege, dk = o.baglam('delege')
    o.giris(delege, 'savunma_bakani')

    masa.locator(S['yeni_katman']).click()
    p = ortak.pencere(masa)
    p.get_by_label(ad('katman_adi'), exact=True).fill(KATMAN)
    p.get_by_role('button', name=ad('ekle'), exact=True).click()
    p.wait_for(state='detached')

    masa.locator(sec('arac', ad='marker')).click()
    kutu = masa.locator(S['harita']).bounding_box()
    masa.mouse.click(kutu['x'] + kutu['width'] * 0.55, kutu['y'] + kutu['height'] * 0.45)
    masa.locator(S['secici_taraf']).wait_for()
    cubuk = masa.locator('.zm-pick-opts').inner_text()
    if re.search(r'#[0-9a-fA-F]{6}\b', cubuk) or masa.locator(S['secici_gelismis']).get_attribute('open') is not None:
        raise SenaryoHatasi(f'seçicide renk kodu ya da açık Gelişmiş / color code or open Advanced in the picker: {cubuk!r}')
    masa.locator(S['tarafsiz_cip']).click()
    if masa.locator(S['tarafsiz_cip']).get_attribute('aria-checked') != 'true':
        raise SenaryoHatasi('Tarafsız seçilmedi / Unaligned was not picked')
    masa.locator(S['ikon_secenek']).first.dblclick()
    baslik = masa.locator(S['ins_baslik'])
    baslik.wait_for()
    baslik.fill(BASLIK)
    baslik.press('Enter')
    masa.locator(S['oge_satiri'] + f'[title*="{BASLIK}"]').wait_for()

    # Katman yalniz Kriz Masasinda: delegeye gitmemeli (kiyas olayi: asagidaki acma delegeye ulasir)
    sinir = len(dk.cerceve)
    t0 = time.perf_counter()
    masa.locator(S['ins_gorunurluk']).select_option('public')
    ortak.bekle(delege, lambda: delege.locator(S['oge_satiri'] + f'[title*="{BASLIK}"]').count() > 0, ne='yeni öğe delegede')
    o.olc('canli_yayilim', (time.perf_counter() - t0) * 1000, hedef=2000)
    if any(BASLIK in c or KATMAN in c for c in dk.cerceve[:sinir]):
        raise SenaryoHatasi('gizli katmandaki öğe açılmadan delegeye gitti / the item reached the delegate before it was opened')
    if not any(KATMAN in c for c in dk.cerceve[sinir:]):
        raise SenaryoHatasi('öğe katmanıyla delegeye gelmedi / the item did not reach the delegate with its layer')


SENARYO = dict(ad='s03', baslik=('Öğe ve delege görünümü', 'Item and delegate view'), kos=kos, cekirdek=True)
