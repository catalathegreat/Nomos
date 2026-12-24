# Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; duman senaryosu s10: sablon.
# Kriz Masasi hesap menusunden sablon dosyasini sifresiz indirir; dosya taranir; ayri bir tarayicida giris ekranindan
# "Proje dosyasindan ac" ile sablondan yeni komite acilir. Olcut: dosyada sifre ozeti, kullanici adi, katilim kodu,
# jeton 0; yeni komite acilir ve sablonun haritasini tasir. Indirilen dosya senaryonun gecici klasorune yazilir.
import json
import os
import re
import secrets

import ortak
from ortak import SenaryoHatasi
from secici import S, ad


def kos(o):
    _, masa, _ = o.baglam('masa')
    o.giris(masa, 'kriz_masasi')
    masa.locator(S['kullanici_dugmesi']).click()
    ortak.dosya_grubu(masa)
    masa.locator(S['menu']).get_by_role('menuitem', name=re.compile('^' + re.escape(ad('sablon_indir')))).click()
    p = ortak.pencere(masa)
    p.locator(S['sablon_sifrele']).uncheck()
    with masa.expect_download() as indirme:
        p.get_by_role('button', name=ad('indir'), exact=True).click()
    klasor = os.path.join(o.sunucu.klasor, 'indirilen')
    os.makedirs(klasor, exist_ok=True)
    yol = os.path.join(klasor, 'sablon.zorby')
    indirme.value.save_as(yol)
    metin = open(yol, encoding='utf-8').read()
    json.loads(metin)
    yasak = {
        'şifre özeti / password hash': 'scrypt$' in metin or '"passHash"' in metin,
        'jeton / token': '"token"' in metin,
        'katılım kodu / join code': o.kod in metin,
        'kullanıcı adı / username': any(re.search(rf'(?<![A-Za-z0-9_]){re.escape(u)}(?![A-Za-z0-9_])', metin) for u in o.hesaplar),
    }
    bulunan = [k for k, v in yasak.items() if v]
    if bulunan:
        raise SenaryoHatasi(f'şablon dosyasında / in the template file: {bulunan}')
    o.olc('sablon_bayt', len(metin.encode('utf-8')), birim='B')

    _, yeni, _ = o.baglam('giris-ekrani')
    yeni.goto(o.sunucu.adres + '/')
    yeni.locator(S['giris_ekrani']).wait_for()
    with yeni.expect_file_chooser() as secici:
        yeni.get_by_role('button', name=ad('proje_dosyasindan_ac')).click()
    secici.value.set_files(yol)
    p = ortak.pencere(yeni)
    sifre = 'duman-' + secrets.token_hex(8)
    o.ek_sifreler.append(sifre)
    p.locator(S['sablon_gorunen']).fill('Duman Masası')
    p.locator(S['sablon_kullanici']).fill('duman_sablon')
    p.locator(S['sablon_sifre']).fill(sifre)
    p.locator(S['sablon_sifre2']).fill(sifre)
    p.get_by_role('button', name=ad('komiteyi_olustur'), exact=True).click()
    yeni.locator(S['kod_buyuk']).wait_for()
    yeni.get_by_role('button', name=ad('haritayi_ac'), exact=True).click()
    ortak.uygulama_hazir(yeni)
    yeni.locator(S['oge_satiri'] + '[title*="Beyrut"]').wait_for()


SENARYO = dict(ad='s10', baslik=('Şablon', 'Template'), kos=kos)
