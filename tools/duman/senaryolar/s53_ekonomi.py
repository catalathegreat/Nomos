# Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; duman senaryosu s53: buyuk olayin buyuk sonucu (SPEC-v46 Y8, Y9, O12-O16).
# Dort ulke: borcunu odeyemeyen Suriye (alacaklisi Almanya), Almanya, Turkiye ve yari dolu eski kartli Lubnan. Olcut:
#  - Borc bolumu odeyememeyi ve ne olacagini soyler; +1 ay: "Neden?" buyumede ve enflasyonda "Ülke borcunu ödeyemiyor" yazar, alacaklida borc
#    "ödenmiyor"; "Borcu yapılandır" onaydan sonra kasayi sifirlar, faizi yariya indirir; tek geri al, yinele
#  - delege ayni uyariyi ve "Neden?" satirlarini okur, dugme gormez
#  - yikim: GSYİH'nin "Neden?" sayfasi "Yıkım üretimi düşürdü" yazar ve toplam tutar; issizlik de artar
#  - ayni paraya ikinci para krizi: onizleme etkinin kuculdugunu soyler
#  - kabine "yalnız bilgidir"; yari dolu eski kart hatasiz acilir
#  - 375 px: Borc bolumu ve onay tasmaz, hedefler en az 44 px; Ingilizce ekranda Turkce metin kalmaz
import ortak
from ortak import SenaryoHatasi
from senaryolar.s39_kurborc import telefon_denetimi, kart, duz, ALAN, PENCERE, NEDEN, BOLUM_AC
from senaryolar.s45_ulkekur import ac, dunya

SIFRE = 'Duman-53-Deneme'
YIKIK = ('landTransport', 'rail', 'energyProduction', 'manufacturing', 'portAccess')


def metin(yer):
    return duz(yer.inner_text())


def iste(kosul, tr, en):
    if not kosul:
        raise SenaryoHatasi(f'{tr} / {en}')


def kur(o):
    sonuc = o.hazirla('islemler', {'islemler': [
        {'kind': 'party:create', 'name': 'Suriye', 'color': '#b91c1c', 'account': {'username': 'suriye53', 'password': SIFRE}, 'faction': {}},
        {'kind': 'session:update', 'patch': {'settings': {'gameDate': '2026-03-01'}}},
        {'kind': 'gov:update', 'id': 'LBN', 'patch': {'currency': 'LBP', 'econ': {'gdp': 1.2e12, 'population': 4000000}, 'welfare': {'stability': 'low'}}},
        {'kind': 'gov:setup', 'list': [{'id': 'SYR', 'kind': 'middle', 'size': 's'}, {'id': 'DEU', 'kind': 'rich'}, {'id': 'TUR', 'kind': 'middle'}]},
        {'kind': 'gov:loan', 'id': 'SYR', 'action': 'record', 'loan': {'cur': 'USD', 'amount': 6e8, 'rate': 8, 'due': '2027-03-01', 'lender': 'DEU'}},
    ]})
    o.hazirla('islemler', {'islemler': [{'kind': 'gov:player', 'id': 'SYR', 'party': sonuc[0]['faction']['id']}]})


def bolum_ac(pen, dokun=False):
    pen.locator('[data-part="fold.debt"]').wait_for()  # moduller gec iner
    ozet = pen.locator(BOLUM_AC.format('debt'))
    if ozet.count():
        ozet.tap() if dokun else ozet.click()


def borc_ac(pen, dokun=False):
    bolum_ac(pen, dokun)
    kutu = pen.locator('[data-part="default"]')
    kutu.wait_for()
    kutu.scroll_into_view_if_needed()
    return kutu


def neden(sayfa, pen, alan):
    karo = pen.locator('[data-part="tile.growth"]:not([open])')
    if alan == 'econ.gdpGrowth' and karo.count():
        pen.locator(ALAN.format('gov.tile.growth')).click()
    pen.locator(ALAN.format(f'gov.why.{alan}')).first.click()
    n = sayfa.locator(NEDEN)
    n.wait_for()
    return n


def kapat(sayfa, yer):
    sayfa.keyboard.press('Escape')
    yer.wait_for(state='detached')


def odeyememe(o, masa):
    gelir = kart(masa, 'SYR')['baseIncome']
    o.hazirla('islemler', {'islemler': [{'kind': 'gov:update', 'id': 'SYR', 'set': {'econ.budget': round(-11 * gelir)}}]})
    ortak.bekle(masa, lambda: kart(masa, 'SYR')['econ']['budget'] < 0, ne='eksi kasa / negative treasury')
    pen = ac(masa, 'SYR')
    iste('Borcunu ödeyemiyor' in metin(pen), 'uyarı yok', 'no warning')
    kutu = borc_ac(pen)
    iste('ay başında dış ödemeleri durur' in metin(kutu), f'kutu: {metin(kutu)}', 'the note before the month turns')
    o.ekran(masa, '01-odeyemiyor')
    o.hazirla('islemler', {'islemler': [{'kind': 'session:update', 'patch': {'settings': {'gameDate': '2026-05-01'}}}]})
    ortak.bekle(masa, lambda: (kart(masa, 'SYR')['model'] or {}).get('unpaid') and kart(masa, 'SYR')['loans'][-1].get('late'), ne='dış ödeme durdu / foreign payments stopped')
    ortak.bekle(masa, lambda: 'alacaklılar para almıyor' in metin(kutu), ne='kutu değişti / the note changed')
    iste('ödenmeyen faiz' in metin(pen.locator('.gov-loan-late').first), 'kalemde ödenmeyen faiz', 'unpaid interest on the item')
    kutu.scroll_into_view_if_needed()
    o.ekran(masa, '02-ertelendi')
    for alan, ek in (('econ.gdpGrowth', 'Ülke borcunu ödeyemiyor'), ('econ.inflation', 'Ülke borcunu ödeyemiyor')):
        n = neden(masa, pen, alan)
        iste(ek in metin(n), f'{alan} Neden: {metin(n)}', 'the Why page')
        o.ekran(masa, f'03-neden-{alan.split(".")[1]}')
        kapat(masa, n)
    kapat(masa, pen)
    pen = ac(masa, 'DEU')
    bolum_ac(pen)
    ortak.bekle(masa, lambda: 'ödenmiyor' in metin(pen.locator('[data-part="lends"]')), ne='alacaklı: ödenmiyor / lender: not being paid')
    pen.locator('[data-part="lends"]').scroll_into_view_if_needed()
    o.ekran(masa, '04-alacakli')
    kapat(masa, pen)
    # Yaklasan isler, odeyemeyen ulkenin vadesine "odenir" demez
    dunya(masa)
    if masa.locator(ALAN.format('agenda.toggle')).get_attribute('aria-expanded') != 'true':
        masa.locator(ALAN.format('agenda.toggle')).click()
    ortak.bekle(masa, lambda: 'ülke ödeyemiyor: bir yıl ertelenir' in metin(masa.locator('#agenda-section-body')), ne='yaklaşan iş: vade ertelenir / upcoming task: put off')
    o.ekran(masa, '04b-yaklasan-is')


def yapilandir(o, masa):
    pen = ac(masa, 'SYR')
    borc_ac(pen)
    once = kart(masa, 'SYR')
    pen.locator(ALAN.format('gov.loans.ease')).click()
    onay = masa.locator('#modal-root .modal').last
    ortak.bekle(masa, lambda: 'yarıya iner' in metin(onay), ne='onay metni / the confirmation text')
    o.ekran(masa, '05-onay')
    onay.get_by_role('button', name='Borcu yapılandır').click()
    ortak.bekle(masa, lambda: kart(masa, 'SYR')['econ']['budget'] == 0, ne='kasa sıfırdan / treasury from zero')
    yeni = kart(masa, 'SYR')
    iste(yeni['loans'][-1]['rate'] == once['loans'][-1]['rate'] / 2 and yeni['loans'][-1]['due'][:4] == '2032' and 'unpaid' not in yeni['model'], 'faiz, vade', 'rate and due date')
    ortak.bekle(masa, lambda: not pen.locator('[data-part="default"]').count(), ne='uyarı kalktı / the note is gone')
    o.ekran(masa, '06-yapilandi')
    masa.keyboard.press('Control+z')
    ortak.bekle(masa, lambda: kart(masa, 'SYR')['econ']['budget'] == once['econ']['budget'] and kart(masa, 'SYR')['loans'] == once['loans'], ne='tek geri al / one undo')
    kapat(masa, pen)


def yikim(o, masa):
    pen = ac(masa, 'TUR')
    ilk = metin(pen.locator('[data-stat="gdp"] .gov-dial-val')) if pen.locator('[data-stat="gdp"]').count() else ''
    o.hazirla('islemler', {'islemler': [{'kind': 'gov:update', 'id': 'TUR', 'set': {f'welfare.{k}': 'none' for k in YIKIK}}]})
    ortak.bekle(masa, lambda: not ilk or metin(pen.locator('[data-stat="gdp"] .gov-dial-val')) != ilk, ne='GSYİH düştü / GDP fell')
    o.ekran(masa, '07-yikim')
    n = neden(masa, pen, 'econ.gdp')
    iste('Yıkım üretimi düşürdü' in metin(n), f'GSYİH Neden: {metin(n)}', 'the Why page of GDP')
    o.ekran(masa, '08-neden-gsyih')
    kapat(masa, n)
    pen.locator(ALAN.format('gov.tab.politics')).click()
    kabine = pen.locator('[data-part="cabinet"]')
    kabine.locator('summary').first.click()
    iste('yalnız bilgidir' in metin(kabine), 'kabine notu', 'the note on the cabinet')
    kapat(masa, pen)


def para_krizi(o, masa):
    o.hazirla('islemler', {'islemler': [{'kind': 'gov:crisis', 'start': [{'kind': 'currency', 'size': 2, 'targets': ['TUR']}]}]})
    dunya(masa)
    masa.locator(ALAN.format('world.crisis')).first.click()
    p = masa.locator('#modal-root .cr-modal')
    p.wait_for()
    p.locator(ALAN.format('crisis.kind.currency')).click()
    p.locator(ALAN.format('crisis.to.TUR')).click()
    ortak.bekle(masa, lambda: 'TRY son altı ayda zaten değer yitirdi' in metin(p), ne='ikinci şok notu / the note on the second shock')
    o.ekran(masa, '09-para-krizi')
    kapat(masa, p)


def kos(o):
    o.ek_sifreler.append(SIFRE)
    kur(o)
    _, masa, _ = o.baglam('masa', boyut=(1366, 768))
    o.giris(masa, 'kriz_masasi')
    pen = ac(masa, 'LBN')
    pen.locator('.gov-dials').wait_for()
    o.ekran(masa, '00-eski-kart')
    kapat(masa, pen)
    odeyememe(o, masa)

    _, d, _ = o.baglam('delege', kip='delege', tema='light', boyut=(1366, 768))
    o.giris_ham(d, 'suriye53', SIFRE)
    pen = ac(d, 'SYR')
    kutu = borc_ac(pen)
    iste('alacaklılar para almıyor' in metin(kutu) and not pen.locator(ALAN.format('gov.loans.ease')).count(), 'delegede düğme ya da eksik not', 'a button or a missing note for the delegate')
    o.ekran(d, '10-delege')
    n = neden(d, pen, 'econ.gdpGrowth')
    iste('Ülke borcunu ödeyemiyor' in metin(n), 'delegede Neden', 'the Why page for the delegate')
    kapat(d, n)

    _, tel, _ = o.baglam('telefon-masa', kip='telefon', tema='dark', boyut=(375, 812))
    o.giris(tel, 'kriz_masasi')
    pen = ac(tel, 'SYR', dokun=True)
    borc_ac(pen, dokun=True)
    telefon_denetimi(tel, PENCERE, 'Borç bölümü')
    o.ekran(tel, '20-telefon-borc')
    pen.locator(ALAN.format('gov.loans.ease')).tap()
    tel.locator('#modal-root .modal').last.get_by_role('button', name='Borcu yapılandır').wait_for()
    o.ekran(tel, '21-telefon-onay')
    tel.keyboard.press('Escape')

    yapilandir(o, masa)
    yikim(o, masa)
    para_krizi(o, masa)

    _, en, _ = o.baglam('masa-en', dil='en', tema='light', boyut=(1366, 768))
    o.giris(en, 'kriz_masasi')
    pen = ac(en, 'SYR')
    kutu = borc_ac(pen)
    iste('cannot pay its debt' in metin(kutu) and 'Restructure the debt' in metin(kutu), metin(kutu), 'the English note')
    o.ekran(en, '30-en-borc')
    yazi = metin(pen)
    kapat(en, pen)
    pen = ac(en, 'TUR')
    n = neden(en, pen, 'econ.gdp')
    iste('Destruction cut output' in metin(n), metin(n), 'the English Why page')
    o.ekran(en, '31-en-neden')
    yazi += metin(n)
    for kalinti in ('Ülke', 'Yıkım', 'ödenm', 'Borç', 'Kasa'):
        iste(kalinti not in yazi, f'İngilizce ekranda Türkçe metin: {kalinti}', 'Turkish text on the English screen')


SENARYO = dict(ad='s53', baslik=('Ekonomide büyük olayın sonucu', 'What big events do to the economy'), kos=kos)
