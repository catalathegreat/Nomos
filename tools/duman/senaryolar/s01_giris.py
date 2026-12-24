# Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; duman senaryosu s01: giris.
# Giris ekraninda "Yeni oturum olustur" kartindan komite acilir, kod ekrani, "Haritayi ac"; ayri baglamda demo koduyla
# delege katilir. Olcut: kod 8 karakter (22 Kasim 2026, R-3), uygulama kabugu gorunur, giris 3 sn altinda.
import re
import secrets
import time

import ortak
from ortak import SenaryoHatasi
from secici import S, ad


def kos(o):
    _, masa, _ = o.baglam('yeni-masa')
    t0 = time.perf_counter()
    masa.goto(o.sunucu.adres + '/')
    f = masa.locator(S['olustur_form'])
    f.wait_for()
    f.get_by_label(ad('komite_adi'), exact=True).fill('Duman Komitesi')
    f.locator(S['kullanici']).fill('duman_masa')
    gecici = 'duman-' + secrets.token_hex(8)  # yalniz bu gecici komitenin sifresi; kanitta maskelenir
    o.ek_sifreler.append(gecici)
    f.locator(S['sifre']).fill(gecici)
    f.locator(S['sifre2']).fill(gecici)
    f.get_by_role('button', name=ad('oturumu_olustur'), exact=True).click()
    kod_kutusu = masa.locator(S['kod_buyuk'])
    kod_kutusu.wait_for()
    kod = re.sub(r'\s+', '', kod_kutusu.inner_text())
    if not re.fullmatch(r'[A-Z0-9]{8}', kod):
        raise SenaryoHatasi(f'katılım kodu 8 karakter değil / the join code is not 8 characters: {len(kod)}')
    masa.get_by_role('button', name=ad('haritayi_ac'), exact=True).click()
    ortak.uygulama_hazir(masa, isaret=False)
    masa.locator(S['sol_sekmeler']).locator('[data-tab]').first.wait_for()
    o.olc('olustur_ve_ac', (time.perf_counter() - t0) * 1000)

    _, delege, _ = o.baglam('delege')
    o.giris(delege, 'istihbarat_sefi')
    _, masa2, _ = o.baglam('demo-masa')
    o.giris(masa2, 'kriz_masasi')


SENARYO = dict(ad='s01', baslik=('Giriş', 'Sign in'), kos=kos, cekirdek=True)
