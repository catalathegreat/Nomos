# Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; duman senaryosu s12: cevrimdisi altlik.
# Tarayicinin butun dis istekleri (doseme sunuculari dahil) kesik. Kriz Masasi koyu ve acik temada girer. Olcut: harita
# girisin gonderilmesinden sonra 2 sn icinde cevrimdisi sade altliga gecer, bildirim tam 1 kez, kayitli altlik tercihi (localStorage) degismez.
import time

import ortak
from ortak import SenaryoHatasi
from secici import S, ad

TERCIH_JS = "() => { try { return localStorage.getItem('zorby.basemap'); } catch (e) { return 'okunamadi'; } }"
# Bildirim sekme basina bir kez: basemap-fallback.js NOTED_KEY kaydi
BILDIRILDI_JS = "() => { try { return JSON.parse(sessionStorage.getItem('zorby.bmFallbackNoted') || '[]').length; } catch (e) { return -1; } }"


def kos(o):
    for tema in ('dark', 'light'):
        _, masa, k = o.baglam(f'masa-{tema}', tema=tema)
        o.giris(masa, 'kriz_masasi')
        t0 = masa.duman_gonderim
        dugme = masa.locator(S['altlik_dugmesi'])
        ortak.bekle(masa, lambda: ad('cevrimdisi_sade') in (dugme.get_attribute('aria-label') or ''), ne=f'çevrimdışı altlık ({tema})')
        o.olc(f'altlik_gecisi_{tema}', (time.perf_counter() - t0) * 1000, hedef=2000)
        bildirim = masa.locator(S['altlik_bildirimi'])
        bildirim.first.wait_for()
        if bildirim.count() != 1:
            raise SenaryoHatasi(f'altlık bildirimi 1 değil / basemap notice is not 1: {bildirim.count()} ({tema})')
        if masa.evaluate(BILDIRILDI_JS) != 1:
            raise SenaryoHatasi(f'bildirim kaydı 1 değil / notice record is not 1 ({tema})')
        tercih = masa.evaluate(TERCIH_JS)
        if tercih is not None:
            raise SenaryoHatasi(f'kayıtlı altlık tercihi değişti / the saved basemap preference changed: {tercih!r} ({tema})')
        if not k.kesilen:
            raise SenaryoHatasi('kesilen dış istek yok; altlık denemesi anlamsız / no blocked request')


SENARYO = dict(ad='s12', baslik=('Çevrimdışı altlık', 'Offline basemap'), kos=kos, cekirdek=True)
