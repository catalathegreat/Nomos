# Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; duman senaryosu s44: hazir olaylar (SPEC-v42 1.6, 1.8). Yari dolu eski
# bir komite: delegasyonlu ve petrol tesisli Turkiye, tam Irak ve Suriye, yalniz GSYIH'si yazili (bagli ekonomisi kapali) Lubnan. Olcut:
#  - Dunya bolumunde olay yokken tek dugme; "Petrol şoku" secilince onizleme oklarla yazar, "Başlat" tek islem, kart ve bildirim cikar
#  - "Bülten yaz" metni bulten kutusuna koyar, gondermez; ulke durumunda serit ve "Neden?" satirinda "Petrol şoku"
#  - tarih ilerleyince kalan etki azalir; "Bitir" ve "Başlat" tek Ctrl+Z ile doner
#  - ulke penceresindeki dugme o ulke secili acar; bir kerelik olay (Dış yardım) kasaya girer, listede durmaz
#  - hazir guncelleme: olay ayni pencereden eklenir, yayin onayinda onizlenir, yayinla baslar; delegeye paket de liste de gitmez
#  - 375 px: 12 olay, agirlik, ulkeler ve "Başlat" kaydirmadan gorunur; tasma yok, dokunma alani en az 44 px
import denetim
import ortak
from ortak import SenaryoHatasi
from secici import S, ad, sec
from senaryolar.s39_kurborc import telefon_denetimi, kart, duz, ALAN, PENCERE, SEC_JS, TARIH_JS
from senaryolar.s43_siyaset import ulke, ac, DUNYA_JS

SIFRE = 'Duman-44-Deneme'
OLAY = '#modal-root .modal.cr-modal'
HAZIR = 'Duman 44: petrol sahalarında grev sürüyor.'
LISTE_JS = "() => (window.zorbyStore.raw.session.settings.crises || []).map((c) => c.kind + ':' + c.size + ':' + c.targets.join('+')).join()"
# Pencerenin govdesi kaydirilmadan gorunen alan: olay kartlari, agirlik, ulke yongalari ve "Başlat"
GORUNUR_JS = """(kap) => { const m = document.querySelector(kap); const g = m.querySelector('.modal-body'); const alt = m.querySelector('.modal-foot').getBoundingClientRect();
  const son = (s) => Math.round([...m.querySelectorAll(s)].pop().getBoundingClientRect().bottom);
  return { kaydi: g.scrollTop, ulkeler: son('.cr-countries'), ayak: Math.round(alt.top), ayakAlt: Math.round(alt.bottom), ekran: window.innerHeight }; }"""


def kur(o):
    d = o.hazirla('islemler', {'islemler': [
        {'kind': 'party:create', 'name': 'Türkiye', 'color': '#2563eb', 'account': {'username': 'turkiye44', 'password': SIFRE}, 'faction': {}},
        {'kind': 'session:update', 'patch': {'settings': {'gameDate': '2026-03-01'}}},
        ulke('TUR', 'TRY', 4.8e13, 8.5e7, 'moderate'), ulke('SYR', 'USD', 2.0e10, 2.2e7, 'low'), ulke('IRQ', 'USD', 2.6e11, 4.5e7, 'moderate'),
        {'kind': 'gov:update', 'id': 'LBN', 'patch': {'econ': {'gdp': 2e10}}},
    ]})
    katman = o.hazirla('islemler', {'islemler': [{'kind': 'layer:create', 'layer': {'name': 'Tesisler 44', 'visibility': {'mode': 'public'}}}]})[0]
    kid = (katman.get('layer') or katman)['id']
    o.hazirla('islemler', {'islemler': [
        {'kind': 'gov:update', 'id': 'TUR', 'patch': {'delegation': {'profiles': [d[0]['profile']['id']], 'groups': []}}},
        {'kind': 'item:create', 'item': {'type': 'marker', 'layerId': kid, 'title': 'Kerkük sahası', 'geometry': {'type': 'Point', 'coordinates': [44.4, 35.5]},
                                         'icon': {'key': 'zm:factory', 'color': '#2563eb'}, 'economy': {'kind': 'oil', 'owner': 'IRQ', 'income': 1.5e9, 'state': 'active'}}}]})


def olay_sec(pen, tur, agirlik=None, dokun=False):
    for alan in [f'crisis.kind.{tur}'] + ([f'crisis.size.{agirlik}'] if agirlik else []):
        n = pen.locator(ALAN.format(alan))
        n.tap() if dokun else n.click()


def onizleme(sayfa, pen, *parcalar):
    ortak.bekle(sayfa, lambda: all(p in duz(pen.locator('.cr-prev').text_content() or '') for p in parcalar), ne=f'önizleme / preview: {parcalar}')


def liste(sayfa, beklenen, ne):
    ortak.bekle(sayfa, lambda: sayfa.evaluate(LISTE_JS) == beklenen, ne=f'{ne}: {beklenen or "boş / empty"}')


def kos(o):
    o.ek_sifreler.append(SIFRE)
    kur(o)
    _, dost, dk = o.baglam('dost', kip='delege', tema='light')
    o.giris_ham(dost, 'turkiye44', SIFRE)
    _, masa, _ = o.baglam('masa', boyut=(1366, 900))
    o.giris(masa, 'kriz_masasi')
    masa.evaluate(DUNYA_JS)
    masa.locator(sec('sekme', ad='updates')).click()
    bolum = masa.locator('.cr-world')
    bolum.wait_for()
    if bolum.locator('> *').count() != 1:
        raise SenaryoHatasi('olay yokken tek düğme olmalı / without events there must be a single button')
    o.ekran(masa, '01-dunya-bos')

    # 1. petrol soku: onizleme, baslat, bildirim, bulten
    bolum.locator(ALAN.format('world.crisis')).click()
    pen = masa.locator(OLAY)
    pen.wait_for()
    o.ekran(masa, '02-pencere-bos')
    if pen.locator(ALAN.format('crisis.ok')).is_enabled():
        raise SenaryoHatasi('seçim yokken Başlat açık / Start is enabled without a choice')
    olay_sec(pen, 'oil', 3)
    onizleme(masa, pen, 'Enflasyon%8▲', 'Büyüme%4▼', 'Irak')
    o.ekran(masa, '03-petrol-onizleme')
    olay_sec(pen, 'currency')
    if pen.locator(ALAN.format('crisis.ok')).is_enabled():
        raise SenaryoHatasi('ülkesiz para krizi başlatılabiliyor / a currency crisis can start without a country')
    pen.locator(ALAN.format('crisis.to.SYR')).click()
    onizleme(masa, pen, 'dolar kullanıyor')
    o.ekran(masa, '04-para-krizi')
    pen.locator(ALAN.format('crisis.to.SYR')).click()
    pen.locator(ALAN.format('crisis.to.TUR')).click()
    onizleme(masa, pen, 'Türkiye', 'Kur1 $ = 49 ₺▼1 $ = 98 ₺', 'Enflasyon')
    o.ekran(masa, '04b-para-krizi-tr')
    pen.locator(ALAN.format('crisis.to.TUR')).click()
    olay_sec(pen, 'oil')
    pen.locator(ALAN.format('crisis.ok')).click()
    pen.wait_for(state='detached')
    liste(masa, 'oil:3:', 'petrol şoku sürüyor / the oil shock is running')
    kart_ = bolum.locator('[data-kind="oil"]')
    kart_.wait_for()
    b = masa.locator('.toast', has_text='Petrol şoku başladı')
    o.ekran(masa, '05-dunya-suren')
    b.locator('.toast-action').click()
    ortak.bekle(masa, lambda: 'Petrol fiyatları sıçradı' in masa.locator(S['bulten_metni']).input_value(), ne='bülten kutusunda hazır metin / ready text in the bulletin box')
    ortak.bekle(masa, lambda: masa.evaluate("() => document.activeElement.tagName") == 'TEXTAREA', ne='odak bülten kutusunda / focus in the bulletin box')
    o.ekran(masa, '06-bulten')
    if masa.evaluate("() => window.zorbyStore.raw.bulletins.some((x) => /Petrol fiyat/.test(x.text))"):
        raise SenaryoHatasi('bülten kendiliğinden gitti / the bulletin was sent on its own')
    masa.locator(S['bulten_metni']).fill('')

    # 2. ulke durumu: serit, Neden satiri; dugme o ulke secili acar; bir kerelik yardim
    gov = ac(masa)
    gov.locator('[data-part="crises"]').wait_for()
    o.ekran(masa, '07-ulke-serit')
    gov.locator(ALAN.format('gov.why.econ.inflation')).first.click()
    neden = masa.locator('#modal-root .gov-why-modal')
    neden.wait_for()
    if 'Petrol şoku' not in duz(neden.text_content()):
        raise SenaryoHatasi('"Neden?" sayfasında olay yok / the event is missing from "Why?"')
    o.ekran(masa, '08-neden')
    masa.keyboard.press('Escape')
    neden.wait_for(state='detached')
    kasa0 = kart(masa)['econ']['budget']
    gov.locator(ALAN.format('gov.crisis')).click()
    pen.wait_for()
    olay_sec(pen, 'aid')
    onizleme(masa, pen, 'Türkiye', 'Kasa▲+₺720 Mr')
    if pen.locator(ALAN.format('crisis.to.TUR')).get_attribute('aria-pressed') != 'true':
        raise SenaryoHatasi('ülke seçili gelmedi / the country was not preselected')
    o.ekran(masa, '09-ulkeden-yardim')
    pen.locator(ALAN.format('crisis.ok')).click()
    pen.wait_for(state='detached')
    ortak.bekle(masa, lambda: kart(masa)['econ']['budget'] == kasa0 + 4.8e13 * 0.015, ne='yardım kasada / the aid is in the treasury')
    liste(masa, 'oil:3:', 'yardım listede durmaz / aid does not stay in the list')
    o.ekran(masa, '10-ulke-yardim-sonra')
    masa.keyboard.press('Control+z')
    ortak.bekle(masa, lambda: kart(masa)['econ']['budget'] == kasa0, ne='geri al kasayı döndürdü / undo restored the treasury')
    masa.keyboard.press('Escape')
    gov.wait_for(state='detached')

    # 3. tarih ilerler: kalan etki azalir; bitir ve geri al
    cubuk = lambda: kart_.locator('.cr-left').get_attribute('title')
    if '%100' not in cubuk():
        raise SenaryoHatasi(f'kalan etki tam değil / the effect is not full: {cubuk()}')
    masa.locator('.zm-gamedate').first.click()
    masa.locator('.zm-gd-step[data-step="month"]').click()
    ortak.bekle(masa, lambda: masa.evaluate(TARIH_JS) == '2026-04-01', ne='oyun tarihi +1 ay / the game date moved one month')
    ortak.bekle(masa, lambda: '%89' in cubuk(), ne='kalan etki %89 / the effect left is 89%')
    masa.keyboard.press('Escape')
    o.ekran(masa, '11-bir-ay-sonra')
    # klavyeyle: WebKit (Safari) fareyle tiklanan dugmeye odak vermez
    kart_.locator('button').focus()
    masa.keyboard.press('Enter')
    liste(masa, '', 'olay bitti / the event ended')
    ortak.bekle(masa, lambda: masa.evaluate("() => document.activeElement.dataset.field") == 'world.crisis', ne='odak "Olay başlat"ta / focus on "Start an event"')
    masa.keyboard.press('Control+z')
    liste(masa, 'oil:3:', 'geri al olayı döndürdü / undo brought the event back')
    kart_.locator('button').click()
    liste(masa, '', 'olay yeniden bitti / the event ended again')

    # 4. hazir guncelleme: secici, satir, yayin onayi
    masa.locator(S['bulten_metni']).fill(HAZIR)
    masa.locator(S['bulten_gorunurluk']).select_option('public')
    masa.locator(S['hazir_sakla']).click()
    masa.locator(S['hazir_yayinla']).first.wait_for()
    masa.locator('.prep-settings').first.click()
    ayar = masa.locator('#modal-root .modal.prep-modal')
    ayar.locator('.prep-add-crisis').click()
    pen.wait_for()
    olay_sec(pen, 'strike', 2)
    pen.locator(ALAN.format('crisis.to.IRQ')).click()
    pen.locator(ALAN.format('crisis.to.TUR')).click()
    onizleme(masa, pen, 'Türkiye', 'Irak')
    pen.locator(ALAN.format('crisis.ok')).click()
    pen.wait_for(state='detached')
    ayar.locator('.cr-card').wait_for()
    ayar.locator('.prep-add-crisis').scroll_into_view_if_needed()
    o.ekran(masa, '12-hazir-ayar')
    ayar.locator(S['pencere_birincil']).last.click()
    ayar.wait_for(state='detached')
    masa.locator('.prep-chip', has_text='Büyük grev').wait_for()
    o.ekran(masa, '13-hazir-satir')
    if masa.evaluate(LISTE_JS):
        raise SenaryoHatasi('olay yayından önce başladı / the event started before publishing')
    masa.locator(S['hazir_yayinla']).first.click()
    p = masa.locator(S['hazir_onay'])
    onizleme(masa, p, 'Türkiye', 'Büyüme')
    o.ekran(masa, '14-yayin-onayi')
    p.get_by_role('button', name=ad('yayinla'), exact=True).click()
    liste(masa, 'strike:2:IRQ+TUR', 'yayınla olay başladı / the event started with the update')
    o.ekran(masa, '15-yayin-sonrasi')

    # 5. delege: bulteni gorur; liste, paket, dugme ve serit yok. Kendi "Neden?" sayfasinda olayin payi vardir
    dost.locator(sec('sekme', ad='updates')).click()
    dost.locator(S['bulten_kart'], has_text=HAZIR).first.wait_for()
    dost.evaluate(DUNYA_JS)
    dost.locator('.wld-card').first.wait_for()
    if dost.locator('.cr-world, .cr-start, .cr-card').count():
        raise SenaryoHatasi('delegede olay kartı ya da düğmesi var / the delegate has event cards or buttons')
    if any('"crises"' in c or 'cr_' in c and '"strike"' in c for c in dk.cerceve) or dost.evaluate("() => JSON.stringify(window.zorbyStore.raw).includes('\"crises\"')"):
        raise SenaryoHatasi('olay listesi delegeye gitti / the event list reached the delegate')
    o.ekran(dost, '16-delege-dunya')
    dp = ac(dost)
    if dp.locator('.cr-start, [data-part="crises"]').count():
        raise SenaryoHatasi('delegenin ülke ekranında olay şeridi var / the delegate country screen shows the event strip')
    dp.locator(ALAN.format('gov.tile.growth')).click()
    dp.locator('[data-part="tile.growth"] ' + ALAN.format('gov.why.econ.gdpGrowth')).click()
    nd = dost.locator('#modal-root .gov-why-modal')
    nd.wait_for()
    if 'Büyük grev' not in duz(nd.text_content()):
        raise SenaryoHatasi('delegasyon kendi ülkesinin payını okuyamıyor / the delegation cannot read the share of its own country')
    o.ekran(dost, '17-delege-neden')

    telefon(o)


def telefon(o):
    """6. 375 px dokunmatik: secim ve "Başlat" kaydirmadan gorunur. 7. Ingilizce pencere."""
    _, tel, _ = o.baglam('telefon-masa', kip='telefon', tema='light', boyut=(375, 812))
    o.giris(tel, 'kriz_masasi')
    gov = ac(tel, dokun=True)
    gov.locator('[data-part="crises"]').wait_for()
    telefon_denetimi(tel, PENCERE + ' .gov-head', 'ülke başlığı')
    o.ekran(tel, '20-telefon-ulke')
    # on alti ulke: arama kutusu ve kendi icinde kayan yonga alani da sigar
    o.hazirla('islemler', {'islemler': [ulke(k, 'USD', 2e11, 2e7, 'moderate') for k in ('JOR', 'EGY', 'IRN', 'SAU', 'GRC', 'BGR', 'GEO', 'ARM', 'AZE', 'CYP', 'ISR', 'KWT')]})
    gov.locator(ALAN.format('gov.crisis')).tap()
    pen = tel.locator(OLAY)
    pen.wait_for()
    olay_sec(pen, 'epidemic', 3, dokun=True)
    onizleme(tel, pen, 'Türkiye', 'Büyüme')
    pen.locator(ALAN.format('crisis.find')).wait_for()
    telefon_denetimi(tel, OLAY, 'olay penceresi')
    if pen.locator('.cr-country[data-name]').first.get_attribute('data-v') != 'TUR':
        raise SenaryoHatasi('açıldığı ülke listenin başında değil / the country it was opened from is not first')
    g = tel.evaluate(GORUNUR_JS, OLAY)
    if g['kaydi'] or g['ulkeler'] > g['ayak'] or g['ayakAlt'] > g['ekran'] + 1:
        raise SenaryoHatasi(f'telefonda seçim ya da Başlat görünmüyor / the choice or Start is not visible on the phone: {g}')
    o.ekran(tel, '21-telefon-pencere')
    pen.locator(ALAN.format('crisis.ok')).tap()
    pen.wait_for(state='detached')
    liste(tel, 'strike:2:IRQ+TUR,epidemic:3:TUR', 'telefondan başladı / started from the phone')
    o.ekran(tel, '22-telefon-sonra')
    gov.get_by_role('button', name='Kapat').last.tap()
    gov.wait_for(state='detached')
    tel.evaluate("() => { window.zorbyStore.select(null); window.zorbyStore.emit('openFx', 'TRY'); }")
    tel.locator(ALAN.format('world.tab.countries')).tap()
    tel.locator('.cr-world .cr-card').first.wait_for()
    ortak.kararli(tel, lambda: tel.locator('.wld-section').evaluate('(n) => `${Math.round(n.getBoundingClientRect().left)}`'), ne='çekmece yerleşti / the drawer settled')
    telefon_denetimi(tel, '.cr-world', 'süren olaylar')
    o.ekran(tel, '23-telefon-dunya')

    _, en, _ = o.baglam('masa-en', dil='en', tema='light', boyut=(1366, 900))
    o.giris(en, 'kriz_masasi')
    en.evaluate(DUNYA_JS)
    en.locator(sec('sekme', ad='updates')).click()
    en.locator(ALAN.format('world.crisis')).click()
    pen = en.locator(OLAY)
    olay_sec(pen, 'route', 1)
    pen.locator(ALAN.format('crisis.to.IRQ')).click()
    onizleme(en, pen, 'Iraq')
    o.ekran(en, '30-en-pencere')
    metin = duz(pen.inner_text())
    for kalinti in ('Olay', 'Hafif', 'ülke', 'Başlat', 'yarıya'):
        if kalinti in metin:
            raise SenaryoHatasi(f'İngilizce pencerede Türkçe metin / Turkish text in the English window: {kalinti}')


SENARYO = dict(ad='s44', baslik=('Hazır olaylar', 'Ready-made events'), kos=kos)
