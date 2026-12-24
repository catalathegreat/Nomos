# Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; duman senaryosu s45: ulkeleri hizli kurma ve kim oynuyor (SPEC-v42
# bolum 2). Yari dolu eski komite: Urdun'un karti ve elle secilmis delegasyonu var, Irak'ta birlik, Misir'in tesisi, sahnede gizli bir devlet.
# Masa, Turkiye'nin girisleri, 375 px telefonda masa ve Ingilizce masa. Butun rakamlar oyun verisidir. Olcut:
#  - Dunya bolumundeki "Ülkeleri kur…": adaylar kendiliginden (taraf, birlik, tesis, devlet), Urdun "Hazır"; adi tutan taraf secili; "Hepsine
#    uygula"; aramayla ulke eklenir; tek dugme, tek islem; tek Ctrl+Z hepsini geri alir, yeniden yapinca hepsi gelir
#  - Durum ekraninda "Kim oynuyor?" satiri; dolar kalemi borc bolumunde; taraf degisince delegasyon degisir
#  - sonradan eklenen giris ulkeyi kendiliginden oynar: o delege "Neden?" dugmesini gorur; hicbir delege satiri, dugmeyi, gizli devleti gormez
#  - tek ulkenin kurulum ekraninda "Kim oynuyor?" adimi; "Birden çok ülke kur…" ayni pencereyi acar
#  - 375 px: pencere, kurulum ve Durum tasmaz, dokunma hedefleri en az 44 px
import ortak
from ortak import SenaryoHatasi
from senaryolar.s39_kurborc import BOLUM_AC, telefon_denetimi, kart, duz, ALAN, PENCERE, SEC_JS

SIFRE = 'Duman-45-Deneme'
COK = '#modal-root .modal.gov-many-modal'
DUNYA_JS = "() => { localStorage.setItem('zorby.worldOpen', '1'); localStorage.setItem('zorby.worldTab', 'countries'); window.zorbyStore.emit('viewAs', ''); }"
KARTLAR_JS = "() => Object.keys(window.zorbyStore.view().govs || {}).sort().join()"
GIZLI = 'Orfe Emirliği'


def kur(o):
    tr, sy, bos, urdun, kat, tur = o.hazirla('islemler', {'islemler': [
        {'kind': 'party:create', 'name': 'Türkiye', 'color': '#2563eb', 'account': {'username': 'turkiye45', 'password': SIFRE}, 'faction': {}},
        {'kind': 'party:create', 'name': 'Suriye', 'color': '#7c2d12', 'account': {'username': 'suriye45', 'password': SIFRE}, 'faction': {}},
        {'kind': 'party:create', 'name': 'Kuzey İttifakı', 'color': '#14b8a6', 'account': None, 'faction': {}},
        {'kind': 'party:create', 'name': 'Ürdün Elçisi', 'color': '#facc15', 'account': {'username': 'urdun45', 'password': SIFRE}},
        {'kind': 'layer:create', 'layer': {'name': 'Cephe 45', 'visibility': {'mode': 'public'}}},
        {'kind': 'unitType:create', 'unitType': {'name': 'Piyade 45', 'category': 'infantry'}},
    ]})
    katman = kat['layer']['id']
    nokta = lambda x, y: {'type': 'Point', 'coordinates': [x, y]}
    o.hazirla('islemler', {'islemler': [
        {'kind': 'session:update', 'patch': {'settings': {'gameDate': '2026-03-01'}}},
        {'kind': 'gov:update', 'id': 'JOR', 'patch': {'currency': 'JOD', 'econ': {'gdp': 3.5e10, 'population': 1.1e7, 'budget': 1e9, 'inflation': 3}, 'welfare': {'stability': 'moderate'},
                                                      'baseIncome': 6e8, 'baseExpense': 5.8e8, 'delegation': {'profiles': [urdun['profile']['id']], 'groups': []},
                                                      'relations': [{'name': 'Suriye', 'code': 'SYR', 'score': 3}]}},
        {'kind': 'item:create', 'item': {'type': 'marker', 'layerId': katman, 'title': 'Musul Tugayı', 'icon': {'key': 'zm:infantry'}, 'factionId': bos['faction']['id'],
                                         'geometry': nokta(43.1, 36.3), 'forces': [{'typeId': tur['unitType']['id'], 'count': 8000}]}},
        {'kind': 'item:create', 'item': {'type': 'marker', 'layerId': katman, 'title': 'Süveyş Limanı', 'icon': {'key': 'zm:port'}, 'geometry': nokta(32.5, 29.9),
                                         'economy': {'kind': 'port', 'owner': 'EGY', 'income': 1e8, 'upkeep': 1e7}}},
        {'kind': 'item:create', 'item': {'type': 'polygon', 'kind': 'state', 'layerId': katman, 'title': GIZLI, 'visibility': {'mode': 'admin'},
                                         'geometry': {'type': 'Polygon', 'coordinates': [[[38, 25], [41, 25], [41, 28], [38, 28], [38, 25]]]}}},
    ]})
    return {'tr': tr['faction']['id'], 'sy': sy['faction']['id'], 'bos': bos['faction']['id'], 'trp': tr['profile']['id']}


def dunya(sayfa, dokun=False):
    sayfa.evaluate(DUNYA_JS)
    if not dokun:
        sayfa.locator('#left-tabs [data-tab="updates"]').first.click()


def ac(sayfa, id_='TUR', dokun=False):
    sayfa.evaluate(SEC_JS, id_)
    n = sayfa.locator('#inspector ' + ALAN.format('gov.open') + ', #inspector ' + ALAN.format('gov.create'))
    n.tap() if dokun else n.click()
    pen = sayfa.locator(PENCERE)
    pen.wait_for()
    return pen


def delegasyon(sayfa, id_='TUR'):
    return ((kart(sayfa, id_) or {}).get('delegation') or {}).get('profiles') or []


def kos(o):
    o.ek_sifreler.append(SIFRE)
    k = kur(o)
    _, masa, _ = o.baglam('masa', boyut=(1366, 900))
    o.giris(masa, 'kriz_masasi')
    dunya(masa)

    # 1. pencere: adaylar, adi tutan taraf, hepsine uygula, arama
    masa.locator(ALAN.format('world.many')).wait_for()
    o.ekran(masa, '01-dunya')
    masa.locator(ALAN.format('world.many')).click()
    p = masa.locator(COK)
    p.wait_for()
    karo = lambda id_: p.locator(f'[data-many="{id_}"]')
    for u in ('TUR', 'SYR', 'IRQ', 'EGY'):
        karo(u).wait_for()
    if karo('JOR').count() or 'Ürdün' not in duz(p.locator('.gov-many-have').text_content()):
        raise SenaryoHatasi('kartı olan ülke hazır görünmüyor / the country with a card is not listed as ready')
    for u, taraf in (('TUR', 'Türkiye'), ('SYR', 'Suriye'), ('IRQ', 'Kimse')):
        yazi = duz(p.locator(ALAN.format(f'many.party.{u}')).text_content())
        if yazi != taraf:
            raise SenaryoHatasi(f'{u} oynayan taraf {yazi}, beklenen {taraf} / wrong preselected party')
    if GIZLI not in duz(p.inner_text()):
        raise SenaryoHatasi('devlet öğesi aday değil / the state item is not a candidate')
    o.ekran(masa, '02-pencere')
    p.locator(ALAN.format('many.all.kind.middle')).click()  # SPEC-v43: gercek veri secili gelir (s47); bu senaryo hazir tipleri olcer
    p.locator(ALAN.format('many.all.size.s')).click()
    p.locator(ALAN.format('many.kind.SYR')).click()
    ortak.bekle(masa, lambda: 'Kırılgan' in duz(p.locator(ALAN.format('many.kind.SYR')).text_content()), ne='karo tipi değişti / the tile type changed')
    p.locator(ALAN.format('many.party.IRQ')).click()
    masa.locator('.gov-many-menu .menu-item', has_text='Kuzey İttifakı').wait_for()
    o.ekran(masa, '03-taraf-menusu')
    masa.locator('.gov-many-menu .menu-item', has_text='Kuzey İttifakı').click()
    ortak.bekle(masa, lambda: duz(p.locator(ALAN.format('many.party.IRQ')).text_content()) == 'Kuzey İttifakı', ne='taraf seçildi / the party is chosen')
    p.locator(ALAN.format('many.find')).fill('yunan')
    p.locator(ALAN.format('many.add.GRC')).click()
    karo('GRC').wait_for()
    if 'Küçük' not in duz(karo('GRC').text_content()):
        raise SenaryoHatasi('sonradan eklenen ülke hepsine uygulanan seçimle gelmedi / an added country lacks the choice applied to all')
    # SPEC-v49: toplu ekleme ve acik gelen boyama kutusu
    p.locator(ALAN.format('many.near')).click()
    ortak.bekle(masa, lambda: karo('GRC').count() and p.locator(ALAN.format('many.clear')).count() and karo('IRN').count(), ne='komşular eklendi / the neighbours were added')
    p.locator(ALAN.format('many.clear')).click()
    ortak.bekle(masa, lambda: not karo('IRN').count() and not karo('GRC').count(), ne='eklenenler çıktı / the added ones are gone')
    p.locator(ALAN.format('many.find')).fill('yunan')
    p.locator(ALAN.format('many.add.GRC')).click()
    karo('GRC').wait_for()
    if not p.locator(ALAN.format('many.paint')).is_checked():
        raise SenaryoHatasi('taraf renginde boyama açık gelmiyor / painting in party colors is not on')
    renk = lambda u: masa.evaluate("(u) => ((window.zorbyStore.raw.countries[u] || {}).style || {}).color || ''", u)
    o.ekran(masa, '04-secimler')
    once = masa.evaluate(KARTLAR_JS)
    dugme = duz(p.locator(ALAN.format('many.ok')).text_content())  # "7 ülkeyi kur"
    p.locator(ALAN.format('many.ok')).click()
    p.wait_for(state='detached')
    ortak.bekle(masa, lambda: all(x in masa.evaluate(KARTLAR_JS) for x in ('TUR', 'SYR', 'IRQ', 'EGY', 'GRC')), ne='ülkeler kuruldu / the countries are set up')
    sonra = masa.evaluate(KARTLAR_JS)
    masa.locator('.toast', has_text=dugme.split()[0] + ' ülke kuruldu').wait_for()
    o.ekran(masa, '05-kuruldu')
    trk = masa.evaluate("(id) => window.zorbyStore.raw.factions.find((f) => f.id === id).color", k['tr'])
    if renk('TUR') != trk or renk('EGY'):
        raise SenaryoHatasi(f'ülke tarafının renginde değil: {renk("TUR")} / the country is not in the color of its party')
    if delegasyon(masa) != [k['trp']] or kart(masa, 'SYR')['econ']['population'] != 5000000:
        raise SenaryoHatasi(f'seçimler karta yazılmadı / the choices were not written: {delegasyon(masa)}')
    iliski = [x for x in kart(masa, 'JOR')['relations'] if x.get('code') == 'SYR']
    if len(iliski) != 1 or iliski[0]['score'] != 3 or not any(x['score'] == 3 for x in kart(masa, 'SYR')['relations'] if x.get('code') == 'JOR'):
        raise SenaryoHatasi(f'eski ilişki satırı değişti / the old relation row changed: {iliski}')
    masa.keyboard.press('Control+z')
    ortak.bekle(masa, lambda: masa.evaluate(KARTLAR_JS) == once, ne='tek Ctrl+Z hepsini geri aldı / one Ctrl+Z removed them all')
    if renk('TUR'):
        raise SenaryoHatasi('renk geri alınmadı / the color was not undone')
    masa.keyboard.press('Control+y')
    ortak.bekle(masa, lambda: masa.evaluate(KARTLAR_JS) == sonra, ne='yinele hepsini getirdi / redo brought them back')

    # 2. Durum ekrani: kim oynuyor, dolar kalemi
    pen = ac(masa)
    satir = pen.locator('[data-part="player"]')
    satir.wait_for()
    if 'Türkiye · 1 giriş' not in duz(satir.inner_text()):
        raise SenaryoHatasi(f'kim oynuyor satırı / who plays line: {satir.inner_text()}')
    o.ekran(masa, '06-durum')
    pen.locator(BOLUM_AC.format('debt')).click()
    pen.locator('[data-loan="usd1"]').wait_for()
    pen.locator('.gov-debt').scroll_into_view_if_needed()
    o.ekran(masa, '07-dolar-borcu')
    pen.locator(ALAN.format('gov.player.edit')).click()
    pen.locator(ALAN.format(f'gov.player.{k["bos"]}')).wait_for()
    satir.scroll_into_view_if_needed()
    o.ekran(masa, '08-kim-oynuyor')
    pen.locator(ALAN.format(f'gov.player.{k["bos"]}')).click()
    ortak.bekle(masa, lambda: delegasyon(masa) == [] and 'Kuzey İttifakı' in duz(satir.inner_text()), ne='taraf değişti / the party changed')
    masa.keyboard.press('Control+z')
    ortak.bekle(masa, lambda: delegasyon(masa) == [k['trp']], ne='geri al / undo')

    # 3. sonradan eklenen giris
    yeni = o.hazirla('islemler', {'islemler': [{'kind': 'party:create', 'name': 'İkinci temsilci', 'account': {'username': 'ikinci45', 'password': SIFRE}, 'faction': {'id': k['tr']}}]})[0]['profile']['id']
    ortak.bekle(masa, lambda: yeni in delegasyon(masa) and '2 giriş' in duz(satir.inner_text()), ne='yeni giriş ülkeyi oynuyor / the new sign-in plays the country')
    masa.keyboard.press('Escape')
    pen.wait_for(state='detached')
    _, dost, _ = o.baglam('dost', kip='delege', tema='light')
    o.giris_ham(dost, 'ikinci45', SIFRE)
    dp = ac(dost)
    dp.locator('[data-field^="gov.why."]').first.wait_for()
    o.ekran(dost, '09-delege-durum')
    dp.locator(ALAN.format('gov.tab.politics')).click()
    dp.locator('.gov-panel').wait_for()
    metin = duz(dp.inner_text())
    if GIZLI in metin or 'Gizli ülke' in metin or 'ülkeyle ilişki nötr (5/10)' not in metin:
        raise SenaryoHatasi(f'delegenin ilişki listesi / relation list of the delegate: {metin[:400]}')
    o.ekran(dost, '10-delege-iliskiler')
    if dost.locator('[data-part="player"], [data-field^="gov.player"]').count():
        raise SenaryoHatasi('delege "Kim oynuyor?" satırını görüyor / the delegate sees the player line')
    ham = dost.evaluate("() => JSON.stringify(window.zorbyStore.raw)")
    if GIZLI in ham or '"delegation"' in ham:
        raise SenaryoHatasi('delegeye gizli bilgi gitti / hidden data reached the delegate')
    dost.keyboard.press('Escape')
    dunya(dost)
    if dost.locator(ALAN.format('world.many')).count():
        raise SenaryoHatasi('delegede kurulum düğmesi var / the delegate has the set-up button')

    telefon(o)


def telefon(o):
    """4. 375 px: tek ulke kurulumu, toplu pencere, Durum."""
    _, tel, _ = o.baglam('telefon-masa', kip='telefon', tema='light', boyut=(375, 812))
    o.giris(tel, 'kriz_masasi')
    pen = ac(tel, 'CYP', dokun=True)
    pen.locator(ALAN.format('gov.setup.party.none')).wait_for()
    telefon_denetimi(tel, PENCERE, 'kurulum')
    o.ekran(tel, '20-telefon-kurulum')
    pen.locator('[data-step="player"]').scroll_into_view_if_needed()
    o.ekran(tel, '21-telefon-kim')
    pen.locator(ALAN.format('gov.many')).scroll_into_view_if_needed()
    pen.locator(ALAN.format('gov.many')).tap()
    p = tel.locator(COK)
    p.wait_for()
    p.locator('[data-many="CYP"]').wait_for()
    telefon_denetimi(tel, COK, 'toplu kurulum')
    o.ekran(tel, '22-telefon-toplu')
    p.locator(ALAN.format('many.ok')).tap()
    p.wait_for(state='detached')
    ortak.bekle(tel, lambda: kart(tel, 'CYP') is not None, ne='Kıbrıs kuruldu / Cyprus is set up')
    pen = ac(tel, 'CYP', dokun=True)
    pen.locator(ALAN.format('gov.player.edit')).tap()
    telefon_denetimi(tel, PENCERE, 'Durum')
    o.ekran(tel, '23-telefon-durum')
    # dokunulan dugme pencereyi basa almaz (yeniden cizimde bosalan panel kaydirmayi sifirliyordu)
    # SPEC-v44 3.3: telefonda vergi ve harcama kapali bolumdedir
    pen.locator('[data-part="fold.policy"] > summary').tap()
    vergi = pen.locator(ALAN.format('gov.policy.tax.1'))
    vergi.scroll_into_view_if_needed()
    kayma = lambda: tel.evaluate("() => Math.round(document.querySelector('#modal-root .gov-modal .modal-body').scrollTop)")
    once = ortak.kararli(tel, kayma, ne='kaydırma durdu / scrolling settled')
    vergi.tap()
    ortak.bekle(tel, lambda: (kart(tel, 'CYP').get('policy') or {}).get('tax') == 1, ne='vergi yazıldı / the tax was written')
    if not once or kayma() != once:
        raise SenaryoHatasi(f'dokununca pencere kaydı / the window jumped after a tap: {once} -> {kayma()}')

    # 5. Ingilizce
    _, en, _ = o.baglam('masa-en', dil='en', tema='light', boyut=(1366, 900))
    o.giris(en, 'kriz_masasi')
    pen = ac(en, 'FRA')
    pen.locator(ALAN.format('gov.setup.party.none')).wait_for()
    o.ekran(en, '30-en-kurulum')
    pen.locator(ALAN.format('gov.many')).click()
    p = en.locator(COK)
    p.wait_for()
    o.ekran(en, '31-en-toplu')
    metin = duz(p.inner_text())
    for kalinti in ('Hepsine', 'Kimse', 'Orta gelirli', 'Hazır', 'ülkeyi kur'):
        if kalinti in metin:
            raise SenaryoHatasi(f'İngilizce ekranda Türkçe metin / Turkish text on the English screen: {kalinti}')


SENARYO = dict(ad='s45', baslik=('Ülkeleri hızlı kurma ve kim oynuyor', 'Setting up countries and who plays them'), kos=kos)
