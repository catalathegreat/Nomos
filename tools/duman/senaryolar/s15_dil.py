# Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; duman senaryosu s15: dil.
# Giris ekraninda (koyu tema) ve uygulamada (acik tema) TR -> EN -> TR. Olcut: kabuk metinleri (giris karti, sol
# sekmeler, arac cubugu) EN'de Ingilizce; dil tercihi sayfa yenilenince kalir; html lang ozniteligi dile uyar.
import ortak
from ortak import SenaryoHatasi
from secici import S, ad, sec


def dil_bekle(sayfa, dil, kontrol):
    ortak.bekle(sayfa, lambda: sayfa.evaluate('() => document.documentElement.lang') == dil and kontrol(), ne=f'dil {dil}')


def dil_sec(sayfa, dil):
    """Dil degisince sayfa yeniden yuklenir: yeni gezinme beklenir (eski DOM'a bakilmaz)."""
    with sayfa.expect_navigation():
        sayfa.locator(sec('dil_dugmesi', dil=dil)).first.click()


def kos(o):
    # Giris ekrani, koyu tema
    _, g, _ = o.baglam('giris-ekrani', tema='dark')
    g.goto(o.sunucu.adres + '/')
    baslik = g.locator(S['katil_baslik'])
    dil_bekle(g, 'tr', lambda: baslik.inner_text().strip() == ad('oturuma_katil', 'tr'))
    dil_sec(g, 'en')
    dil_bekle(g, 'en', lambda: baslik.inner_text().strip() == ad('oturuma_katil', 'en'))
    g.reload()
    dil_bekle(g, 'en', lambda: baslik.inner_text().strip() == ad('oturuma_katil', 'en'))
    dil_sec(g, 'tr')
    dil_bekle(g, 'tr', lambda: baslik.inner_text().strip() == ad('oturuma_katil', 'tr'))

    # Uygulama, acik tema
    _, m, _ = o.baglam('uygulama', tema='light')
    o.giris(m, 'kriz_masasi')
    sekme = m.locator(sec('sekme', ad='layers'))
    arac = m.locator(sec('arac', ad='select'))

    def kabuk(dil):
        return sekme.inner_text().strip() == ad('harita_sekmesi', dil) and (arac.get_attribute('aria-label') or '').startswith(ad('sec_araci', dil))

    dil_bekle(m, 'tr', lambda: kabuk('tr'))
    dil_sec(m, 'en')
    ortak.uygulama_hazir(m)
    dil_bekle(m, 'en', lambda: kabuk('en'))
    m.reload()
    ortak.uygulama_hazir(m)
    dil_bekle(m, 'en', lambda: kabuk('en'))
    if m.evaluate("() => document.documentElement.getAttribute('data-theme')") != 'light':
        raise SenaryoHatasi('açık tema dil değişiminde kayboldu / the light theme was lost')
    dil_sec(m, 'tr')
    ortak.uygulama_hazir(m)
    dil_bekle(m, 'tr', lambda: kabuk('tr'))

    # v49 T-6: kaydedilmemis is varken "sayfadan cik" sorusuna hayir: ekran tek dilde kalir, depodaki dil geri alinir, dugme yine calisir
    m.evaluate("() => { window.zmDur = (e) => e.preventDefault(); addEventListener('beforeunload', window.zmDur); }")
    sorular = []
    m.once('dialog', lambda d: (sorular.append(d.type), d.dismiss()))
    m.locator(sec('dil_dugmesi', dil='en')).first.click()
    ortak.bekle(m, lambda: sorular == ['beforeunload'], ne='çıkış sorusu / leave question')
    sekme.click()
    ortak.bekle(m, lambda: m.evaluate("() => [document.documentElement.lang, localStorage.getItem('zorby.lang'), window.__zorbyLeaving === true]") == ['tr', 'tr', False],
                ne='dil geri alındı / language restored')
    if not kabuk('tr'):
        raise SenaryoHatasi('iptal edilen dil değişimi ekranı karıştırdı / a cancelled language change mixed the screen')
    m.evaluate("() => removeEventListener('beforeunload', window.zmDur)")
    dil_sec(m, 'en')
    ortak.uygulama_hazir(m)
    dil_bekle(m, 'en', lambda: kabuk('en'))


SENARYO = dict(ad='s15', baslik=('Dil', 'Language'), kos=kos, cekirdek=True)
