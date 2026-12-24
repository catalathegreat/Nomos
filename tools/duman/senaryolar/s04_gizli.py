# Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; duman senaryosu s04: gizli oge.
# Kabine A delegesi (savunma_bakani, 390 dokunmatik) girer; Kriz Masasi bir gizli ogeyi herkese acar, bir acik ogeyi
# yalniz Kriz Masasina ceker. Olcut: delegenin WebSocket cercevelerinde, DOM'unda ve tarayici deposunda gizli baslik 0;
# acilan oge gelir, gizlenen oge delegeden kalkar (tasarim 1.3 yontemi; kiyas: acik ogeler cercevede var).
import time

import denetim
import ortak
from ortak import SenaryoHatasi
from secici import S, DEMO_GIZLI_KABINE_A, DEMO_ACIK

ACILAN = ('Darbe Planlama Evi', 'Coup Planning House')
# Acilan oge kendi katmaninin adini ve renk etiketini de delegeye tasir (urun kurali: gorunen ogenin katmani ve
# lejanti); bu adlar ogeyle birlikte acilmis sayilir
ACILANLA_GELEN = ACILAN + ('Gizli Operasyonlar', 'Gizli Darbe Grubu', 'Secret Coup Group')
GIZLENEN = 'Amal Milis Hücresi'


def gorunurluk_sec(masa, baslik, mod):
    masa.locator(S['oge_satiri'] + f'[title*="{baslik}"]').click()
    secim = masa.locator(S['ins_gorunurluk'])
    secim.wait_for()
    secim.select_option(mod)


def kos(o):
    _, masa, _ = o.baglam('masa')
    o.giris(masa, 'kriz_masasi')
    _, delege, dk = o.baglam('delege', kip='telefon')
    o.giris(delege, 'savunma_bakani')

    # Kiyas: cerceve yakalama calisiyor (acik ogeler delegeye geldi) ve gizliler hicbir yerde yok
    eksik = [b for b in DEMO_ACIK if b not in '\n'.join(dk.cerceve)]
    if eksik:
        raise SenaryoHatasi(f'açık öğe delegenin çerçevesinde yok / open item missing in delegate frames: {eksik}')
    r = denetim.gizli_tara(dk, delege, DEMO_GIZLI_KABINE_A)
    if not denetim.gizli_yok_mu(r):
        raise SenaryoHatasi(f'gizli başlık delegede / hidden title reached the delegate: {r}')

    # Gizliden aciga: delegeye gelir
    t0 = time.perf_counter()
    gorunurluk_sec(masa, ACILAN[0], 'public')
    ortak.bekle(delege, lambda: delege.locator(S['oge_satiri'] + f'[title*="{ACILAN[0]}"]').count() > 0, ne='açılan öğe delegede')
    o.olc('acilan_oge_delegede', (time.perf_counter() - t0) * 1000, hedef=2000)

    # Aciktan gizliye: delegeden kalkar (panel satiri ve DOM)
    t0 = time.perf_counter()
    gorunurluk_sec(masa, GIZLENEN, 'admin')
    ortak.bekle(delege, lambda: GIZLENEN not in delege.content(), ne='gizlenen öğe delegeden kalktı')
    o.olc('gizlenen_oge_kalkti', (time.perf_counter() - t0) * 1000, hedef=2000)

    kalan = tuple(b for b in DEMO_GIZLI_KABINE_A if b not in ACILANLA_GELEN)
    r = denetim.gizli_tara(dk, delege, kalan)
    if not denetim.gizli_yok_mu(r):
        raise SenaryoHatasi(f'gizli başlık delegede / hidden title reached the delegate: {r}')
    # Gizlenen oge acikken gorulmustu: Gelismeler'in "goruldu" kaydi adini "artik gorunmuyor" satiri icin bilerek tutar
    # (public/js/updates.js SEEN_PREFIX); baska hicbir depo anahtarinda ve DOM'da kalmamali
    st = denetim.gizli_tara(dk, delege, (GIZLENEN,))
    depo = [x for x in st['depo'] if ' @ zorby.updatesSeen.' not in x]
    if st['dom'] or depo:
        raise SenaryoHatasi(f'gizlenen öğe delegenin DOM ya da deposunda kaldı / hidden item stayed: {st}')


SENARYO = dict(ad='s04', baslik=('Gizli öğe', 'Hidden item'), kos=kos, cekirdek=True)
