# Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; duman senaryosu s13: catisma (masa simulasyonu).
# Kriz Masasi Savas sekmesinden A Ordusu ile B Ordusu arasinda yeni catisma acar, simule eder, raporu haritaya uygular.
# Sunucunun dis istegi kesik oldugu icin arazi duz varsayilir (server/terrain.js unavailable). Olcut: rapor simule
# tiklamasindan 5 sn icinde acilir; uygulama sonrasi B Ordusunun birlik sayilari degisir; Kabine A delegesinin
# cercevelerinde B Ordusu ayrintisi yok. Uygulama canlandirmasi baslatan sekmede atlanir (urunun kendi dugmesi).
import re
import time

import denetim
import ortak
from ortak import SenaryoHatasi
from secici import S, ad, sec

SAYILAR_JS = "(sel) => [...document.querySelectorAll(sel)].map((n) => n.value)"
B_GIZLI = ('B Ordusu', 'Army B')


def sayilar(masa):
    return masa.evaluate(SAYILAR_JS, S['ins_birlik_sayisi'])


def birlik_sec(kolon, baslik):
    satir = kolon.locator(S['catisma_oge']).filter(has=kolon.page.locator(S['catisma_oge_adi'], has_text=re.compile(f'^{re.escape(baslik)}$')))
    satir.locator('input[type=checkbox]').check()


def kos(o):
    _, masa, _ = o.baglam('masa')
    o.giris(masa, 'kriz_masasi')
    _, delege, dk = o.baglam('delege')
    o.giris(delege, 'savunma_bakani')

    masa.locator(S['oge_satiri'] + '[title$=": B Ordusu"]').click()
    masa.locator(S['ins_birlik_sayisi']).first.wait_for()
    once = sayilar(masa)

    masa.locator(sec('sekme', ad='war')).click()
    masa.get_by_role('button', name=ad('yeni_catisma'), exact=True).click()
    p = masa.locator(S['pencere'])
    kolonlar = p.locator(S['catisma_kolon'])
    kolonlar.first.wait_for()
    birlik_sec(kolonlar.nth(0), 'A Ordusu')
    birlik_sec(kolonlar.nth(1), 'B Ordusu')
    t0 = time.perf_counter()
    p.get_by_role('button', name=ad('simule_et'), exact=True).click()
    rapor = masa.locator(S['rapor_penceresi'])
    rapor.wait_for(timeout=15000)
    o.olc('catisma_raporu', (time.perf_counter() - t0) * 1000, hedef=5000)

    rapor.locator(S['rapor_uygula']).click()
    # Uygulama herkese oynatilir; baslatan sekmede canlandirma atlanabilir ("Atla"), atlaninca sonuclar yazilir

    def bitti_mi():
        atla = masa.locator(S['canlandirma_atla'])
        if atla.count() and atla.first.is_visible():
            atla.first.click()
        return sayilar(masa) != once and sayilar(masa)

    ortak.bekle(masa, bitti_mi, ms=30000, ne='B Ordusu birlik sayıları değişti')
    o.olc('uygulama', (time.perf_counter() - t0) * 1000)

    r = denetim.gizli_tara(dk, delege, B_GIZLI)
    if not denetim.gizli_yok_mu(r):
        raise SenaryoHatasi(f'B Ordusu ayrıntısı Kabine A delegesinde / Army B details reached Cabinet A: {r}')


SENARYO = dict(ad='s13', baslik=('Çatışma', 'Battle'), kos=kos, cekirdek=True)
