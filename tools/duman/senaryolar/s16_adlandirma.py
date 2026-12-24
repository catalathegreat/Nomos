# Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; duman senaryosu s16: adlandirma taramasi.
# Kriz Masasi TR ve EN arayuzde bes sol sekmeyi, hesap menusunu, Gecmis'i, kayit noktasi ve "Tarihi ilerlet"
# pencerelerini ve kayit oynaticisini gezer. Olcut: gorunur metinde ve title, aria-label, placeholder, alt
# ozniteliklerinde v17 yasakli sozcukleri 0 (test/v17-adlandirma.test.js kaliplari); her acilan pencere role=dialog ve
# erisilebilir adli. Kiyas: Kriz Masasinin hesap menusunde komite satirlari var (s14'teki yoklugun anlamli oldugu).
import denetim
import ortak
from ortak import SenaryoHatasi
from secici import S, ad, sec

SEKMELER = ('layers', 'updates', 'profiles', 'war', 'log')

PENCERE_ADI_JS = """(n) => { const id = n.getAttribute('aria-labelledby'); const l = id ? document.getElementById(id) : null;
  return ((l && l.textContent) || n.getAttribute('aria-label') || '').trim(); }"""


def tara(sayfa, yer, bulunan):
    for x in denetim.yasakli_bul(denetim.gorunur_metin(sayfa)):
        bulunan.append(f'{yer}: {x}')


def pencere_denetle(sayfa, yer, bulunan):
    p = sayfa.locator(S['pencere']).last
    p.wait_for()
    adi = p.evaluate(PENCERE_ADI_JS)
    if not adi:
        raise SenaryoHatasi(f'pencerenin erişilebilir adı yok / the dialog has no accessible name: {yer}')
    tara(sayfa, yer, bulunan)
    return p


def kos(o):
    # Oynatici icin bir kayit noktasi (on kosul, soketle)
    o.hazirla('kayitNoktalari', {'adlar': [['Açılış', 'Opening']]})
    bulunan = []
    for dil in ('tr', 'en'):
        _, m, _ = o.baglam(f'masa-{dil}', dil=dil)
        o.giris(m, 'kriz_masasi')
        for sekme in SEKMELER:
            m.locator(sec('sekme', ad=sekme)).click()
            m.locator(f'#panel-{sekme}').wait_for()
            tara(m, f'{dil}/{sekme}', bulunan)

        m.locator(S['kullanici_dugmesi']).click()
        menu = m.locator(S['menu'])
        menu.wait_for()
        # SPEC-v28 4: komiteyi arsivle / sil satirlari "Arsivle / sil" alt menusunde; taranmadan once acilir
        menu.get_by_role('menuitem', name=ad('arsivle_sil', dil)).click()  # erisilebilir ad: metin + satir sayisi (exact degil)
        menu.get_by_role('menuitem', name=ad('komite_bolumu_sil', dil), exact=True).wait_for()
        metin = menu.inner_text()
        for k in ('komite_bolumu_sil', 'proje_dosyasi'):
            if ad(k, dil) not in metin:
                raise SenaryoHatasi(f'Kriz Masası menüsünde {k} yok / the Crisis Staff menu lacks {k}')
        tara(m, f'{dil}/hesap menüsü', bulunan)
        m.keyboard.press('Escape')
        menu.wait_for(state='detached')

        m.locator(sec('sekme', ad='log')).click()
        m.locator(S['kayit_al']).click()
        p = pencere_denetle(m, f'{dil}/kayıt noktası al', bulunan)
        p.get_by_role('button', name=ad('vazgec', dil), exact=True).click()
        p.wait_for(state='detached')

        m.locator(S['tarihi_ilerlet']).click()
        p = pencere_denetle(m, f'{dil}/tarihi ilerlet', bulunan)
        m.keyboard.press('Escape')
        p.wait_for(state='detached')

        m.locator(S['oynat']).click()
        m.locator(S['oynatici_baslik']).wait_for()
        ortak.bekle(m, lambda: m.locator(S['oynatici_baslik']).inner_text().strip() != '', ne='oynatıcı şeridi')
        tara(m, f'{dil}/oynatıcı', bulunan)
        m.locator(S['oynat_cik']).click()
        m.locator(S['oynatici']).wait_for(state='detached')
    o.olc('taranan_yer', 2 * (len(SEKMELER) + 4), birim='')
    if bulunan:
        raise SenaryoHatasi(f'yasaklı sözcük / forbidden word: {bulunan[:5]}')


SENARYO = dict(ad='s16', baslik=('Adlandırma taraması', 'Naming scan'), kos=kos, cekirdek=True)
