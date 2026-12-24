# Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; duman senaryosu s14: telefon.
# 390x844 dokunmatik delege: giris, alt cubukta (data-bb) Gelismeler ve Harita arasinda dokunusla gecis, hesap menusu.
# Olcut: dokunusla gecis (aria-current), yatay kaydirma yok (ortak son denetim), menude Kriz Masasina ait satir yok,
# delegenin "Ben kimim" satiri var.
import ortak
from ortak import SenaryoHatasi
from secici import S, ad, sec


def kos(o):
    _, tel, _ = o.baglam('telefon', kip='telefon')
    o.giris(tel, 'savunma_bakani')
    gel = tel.locator(sec('alt_cubuk_dugme', ad='updates'))
    har = tel.locator(sec('alt_cubuk_dugme', ad='map'))
    gel.tap()
    ortak.bekle(tel, lambda: gel.get_attribute('aria-current') == 'true' and tel.locator(S['gelismeler_paneli']).is_visible(),
                ne='Gelişmeler açıldı')
    har.tap()
    ortak.bekle(tel, lambda: har.get_attribute('aria-current') == 'true', ne='Harita açıldı')
    ortak.bekle(tel, lambda: tel.evaluate("() => document.body.classList.contains('left-collapsed')"), ne='çekmece kapandı')

    tel.locator(S['kullanici_dugmesi']).tap()
    menu = tel.locator(S['menu'])
    menu.wait_for()
    metin = menu.inner_text()
    if ad('ben_kimim') not in metin:
        raise SenaryoHatasi('delegenin menüsünde "Ben kimim" yok / the delegate menu lacks "Who am I"')
    yasak = [ad(k) for k in ('komite_bolumu_sil', 'proje_dosyasi', 'sunum_kipi', 'komiteyi_arsivle') if ad(k) in metin]
    if yasak:
        raise SenaryoHatasi(f'delegenin menüsünde Kriz Masası satırı / Crisis Staff rows in the delegate menu: {yasak}')


SENARYO = dict(ad='s14', baslik=('Telefon', 'Phone'), kos=kos, cekirdek=True)
