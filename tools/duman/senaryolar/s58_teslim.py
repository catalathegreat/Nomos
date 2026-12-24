# Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; duman senaryosu s58: teslim alma, puanin ne yaptigi, kaybin tutari
# (SPEC-v47 C1, C2, C5). s51'in yari dolu komitesi. Butun rakamlar oyun verisidir. Olcut:
#  - "Teslim olabilir" birligin panelinde "Teslim al": kusatan taraf hazir secili, yazilacak esir sayisi gorunur; birlik haritadan kalkar; ayni
#    pencere ikinci masada acik kaldiysa orada nedeni yazar ve kapanir, esir iki kez yazilmaz
#  - "Serbest bırak" birligi yerine getirir; tek Ctrl+Z
#  - SPEC-v48 B1: iki masa art arda birer birlik teslim alir; ilkinin Ctrl+Z'si yalniz kendi birligini dondurur, Ctrl+Y yeniden teslim alir
#  - birlik kartinda her puanin altinda tek cumle
#  - raporda iki yanin kaybini yerine koymanin tutari; uygulaninca birligin kendi tarafi panelinde okur
#  - 375 px: panel, pencere, kart ve rapor tasmaz, hedefler en az 44 px; Ingilizce ekran, koyu tema
import ortak
from secici import S
from senaryolar.s39_kurborc import telefon_denetimi, ALAN
from senaryolar.s51_gider import iste, kur, metin, OGE, PANEL, SEC_OGE, SIFRE
from senaryolar.s52_kayip import bildirimsiz, cephe, op, HAM, PENCERE

AL = PANEL + '[data-field="yield"] ' + ALAN.format('yield.take')
BIRAK_JS = """(ad) => import('/js/prisoners-ui.js').then((m) => { const f = window.zorbyStore.raw.factions; const h = f.find((x) => x.held);
  m.freeDialog(h, f.find((x) => x.id === h.held[0].factionId), h.held[0].count); })"""
RAPOR_JS = "(id) => import('/js/battle.js').then((b) => { b.openReport(id); })"


def kus(sayfa, kale):
    op(sayfa, 'session:balance', {'patch': {'siegeDrain': 1, 'realWar': 1, 'spotShare': 1}})
    op(sayfa, 'item:update', {'id': kale, 'patch': {'cutOff': True}})
    op(sayfa, 'session:update', {'patch': {'settings': {'gameDate': '2026-04-15'}}})


def puan_karti(sayfa, tur):
    sayfa.locator('#left-tabs [data-tab="war"]').click()
    baslik = sayfa.locator(ALAN.format(f'u.{tur}.head'))
    if not baslik.is_visible():
        sayfa.locator('#panel-war details[data-sec="catalog"] > summary').click()
    baslik.scroll_into_view_if_needed()
    baslik.click()
    not_ = sayfa.locator(f'#panel-war [data-hint="{tur}.armor"]')
    ortak.bekle(sayfa, lambda: len(metin(not_)) > 40, ne='puanın cümlesi / the score sentence')
    not_.scroll_into_view_if_needed()
    return not_


def masa_akisi(o):
    _, masa, _ = o.baglam('masa', boyut=(1366, 900))
    o.giris(masa, 'kriz_masasi')
    taraf, kale, kollar = cephe(masa)
    tur = {u['name']: u['id'] for u in masa.evaluate(HAM, 'unitTypes')}

    # 1. teslim alma
    masa.evaluate(SEC_OGE, kale)
    masa.locator(PANEL + '.zm-unit-head').wait_for()
    iste(not masa.locator(AL).count(), 'düğme erken çıktı', 'the button came too early')
    kus(masa, kale)
    masa.locator(AL).wait_for()
    bildirimsiz(masa)
    o.ekran(masa, '01-teslim-olabilir')
    masa.locator(AL).click()
    pen = masa.locator(PENCERE)
    pen.wait_for()
    iste('Türkiye' in metin(pen.locator('.ac-tile.on')) and '3 birliği' in metin(pen.locator('.ac-tile.on')), metin(pen), 'the surrounding party is chosen')
    iste('3.240 esir' in metin(pen), metin(pen), 'the prisoner count')
    o.ekran(masa, '02-teslim-al')
    _, oteki, _ = o.baglam('masa2', dil='en', tema='light', boyut=(1366, 900))  # ayni pencere ikinci masada da acik
    o.giris(oteki, 'kriz_masasi')
    oteki.evaluate(SEC_OGE, kale)
    oteki.locator(AL).click()
    oteki.locator(PENCERE).wait_for()
    bildirimsiz(oteki)
    pen.locator('.btn.primary').click()
    pen.wait_for(state='detached')
    ortak.bekle(masa, lambda: masa.evaluate(OGE, kale) is None, ne='birlik kalktı / the unit left')
    ortak.bekle(oteki, lambda: oteki.evaluate(OGE, kale) is None, ne='ikinci masada da kalktı / it left the second desk too')
    oteki.locator(PENCERE + ' .btn.primary').click()
    oteki.locator('#toast-root .toast', has_text='no longer on the map').wait_for()
    oteki.locator(PENCERE).wait_for(state='detached')
    oteki.close()
    tutan = next(f for f in masa.evaluate(HAM, 'factions') if f['id'] == taraf['Türkiye'])
    iste(tutan['held'][0]['count'] == 3240, str(tutan['held'][0]['count']), 'the prisoner list')

    # 2. serbest birakma: birlik yerine
    masa.locator('#left-tabs [data-tab="war"]').click()
    masa.evaluate("() => { document.querySelector('.war-armies').open = true; }")
    defter = masa.locator('.war-faction-box', has_text='Elindeki esirler: 3').locator('.war-prisoners')
    defter.locator('summary').click()
    defter.get_by_role('button', name='Serbest bırak').click()
    pen.wait_for()
    iste('Kuşatılan Tugay' in metin(pen.locator('.ac-tile.on')) and 'yerine geri gelir' in metin(pen.locator('.ac-tile.on')), metin(pen), 'the unit is offered')
    bildirimsiz(masa)
    o.ekran(masa, '03-serbest')
    pen.locator('.btn.primary').click()
    pen.wait_for(state='detached')
    ortak.bekle(masa, lambda: (masa.evaluate(OGE, kale) or {}).get('cutOff') is None and masa.evaluate(OGE, kale) is not None, ne='birlik döndü / the unit returned')
    masa.locator('#map').focus()
    masa.keyboard.press('Control+z')
    ortak.bekle(masa, lambda: masa.evaluate(OGE, kale) is None, ne='tek geri al / one undo')
    masa.keyboard.press('Control+z')
    ortak.bekle(masa, lambda: (masa.evaluate(OGE, kale) or {}).get('cutOff') is True, ne='teslim geri alındı / the surrender was undone')

    # 3. puanin ne yaptigi
    not_ = puan_karti(masa, tur['Tank 51'])
    iste('puandan sonra' in metin(not_) and '%' in metin(not_), metin(not_), 'the armour sentence')
    iste(masa.locator('#panel-war .war-score-note').count() == 6, 'her puanın cümlesi', 'a sentence for every score')
    bildirimsiz(masa)
    o.ekran(masa, '04-puan')

    # 4. rapor: kaybi yerine koymanin tutari
    r = op(masa, 'battle:simulate', {'sideA': kollar, 'sideB': [kale], 'rounds': 6, 'seed': 4, 'postureA': 'attack', 'postureB': 'defend'})['battle']
    masa.evaluate(RAPOR_JS, r['id'])
    tutar = pen.locator('.rep-replace')
    tutar.wait_for()
    iste('₺' in metin(tutar) and 'SYP' in metin(tutar), metin(tutar), 'the cost of both sides')
    tutar.scroll_into_view_if_needed()
    bildirimsiz(masa)
    o.ekran(masa, '05-rapor')
    masa.keyboard.press('Escape')
    pen.wait_for(state='detached')
    op(masa, 'battle:apply', {'id': r['id'], 'retreat': False})
    return kale, kollar, tur, r['id']


def oteki_ekranlar(o, kale, kollar, tur, rapor):
    kol = kollar[0]
    _, d, _ = o.baglam('turkiye', kip='delege')
    o.giris_ham(d, 'turkiye51', SIFRE)
    d.evaluate(SEC_OGE, kol)
    satir = d.locator(PANEL + '[data-field="toll"]')
    ortak.bekle(d, lambda: satir.count() and '₺' in metin(satir), ne='kendi kaybının tutarı / the cost of its own losses')
    bildirimsiz(d)
    o.ekran(d, '10-delege')
    ham = d.evaluate("() => JSON.stringify(window.zorbyStore.raw.items)")
    iste('"toll"' not in ham and 'toll' not in str(d.evaluate(OGE, kale)), 'rakibin tutarı delegede', 'the cost of the other side on a delegate screen')

    _, tel, _ = o.baglam('telefon', kip='telefon', tema='dark', boyut=(375, 812), dil='en')
    o.giris(tel, 'kriz_masasi')
    op(tel, 'item:update', {'id': kale, 'patch': {'ammo': 0, 'cutOff': True}})
    op(tel, 'session:update', {'patch': {'settings': {'gameDate': '2026-07-01'}}})
    tel.evaluate(SEC_OGE, kale)
    tel.locator(AL).wait_for()
    bildirimsiz(tel)
    tel.locator(AL).scroll_into_view_if_needed()
    o.ekran(tel, '20-tel-panel')
    tel.locator(AL).tap()
    pen = tel.locator(PENCERE)
    pen.wait_for()
    telefon_denetimi(tel, PENCERE, 'teslim alma penceresi')
    iste('Accept surrender' in metin(pen) and 'prisoners are added' in metin(pen), metin(pen), 'the English text')
    o.ekran(tel, '21-tel-teslim')
    pen.locator('.btn.primary').tap()
    pen.wait_for(state='detached')
    ortak.bekle(tel, lambda: tel.evaluate(OGE, kale) is None, ne='birlik kalktı / the unit left')
    tel.evaluate(BIRAK_JS, '')
    pen.wait_for()
    telefon_denetimi(tel, PENCERE, 'serbest bırakma penceresi')
    o.ekran(tel, '22-tel-serbest')
    tel.keyboard.press('Escape')
    pen.wait_for(state='detached')
    tel.evaluate(RAPOR_JS, rapor)
    pen.locator('.rep-replace').wait_for()
    pen.locator('.rep-replace').scroll_into_view_if_needed()
    tasan = tel.evaluate("() => [...document.querySelectorAll('.rep-table')].filter((t) => t.scrollWidth > t.parentElement.clientWidth + 1 || t.getBoundingClientRect().right > window.innerWidth).length")
    iste(not tasan, f'{tasan} rapor tablosu taşıyor', 'a report table overflows')
    bildirimsiz(tel)
    o.ekran(tel, '23-tel-rapor')

    # telefonda birlik karti (Turkce, acik tema) ve Ingilizce genis ekran
    _, tr, _ = o.baglam('telefon-tr', kip='telefon', tema='light', boyut=(375, 812))
    o.giris(tr, 'kriz_masasi')
    tr.locator(S['sol_panel_dugmesi']).tap()
    puan_karti(tr, tur['Tank 51'])
    iste(tr.evaluate("() => [...document.querySelectorAll('.war-score-note')].every((n) => n.getBoundingClientRect().right <= window.innerWidth && n.scrollWidth <= n.clientWidth + 1)"), 'puan cümlesi taşıyor', 'a score sentence overflows')
    bildirimsiz(tr)
    o.ekran(tr, '30-tel-puan')

    _, en, _ = o.baglam('en', dil='en', tema='light', boyut=(1366, 900))
    o.giris(en, 'kriz_masasi')
    not_ = puan_karti(en, tur['Tank 51'])
    iste('From 36 points on' in metin(not_), metin(not_), 'the English sentence')
    en.evaluate(RAPOR_JS, rapor)
    en.locator(PENCERE + ' .rep-replace').wait_for()
    en.locator(PENCERE + ' .rep-replace').scroll_into_view_if_needed()
    bildirimsiz(en)
    o.ekran(en, '31-en-rapor')
    en.keyboard.press('Escape')

    # SPEC-v48 B1: iki masa, art arda iki teslim
    f = {x['name']: x['id'] for x in en.evaluate(HAM, 'factions')}
    katman = en.evaluate(HAM, 'layers')[0]['id']
    piyade = next(u['id'] for u in en.evaluate(HAM, 'unitTypes') if u['name'] == 'Piyade 51')
    iki = [op(en, 'item:create', {'item': {'type': 'marker', 'layerId': katman, 'title': f'Alay {n}', 'factionId': f['Suriye'], 'icon': {'key': 'zm:infantry'}, 'cutOff': True, 'ammo': 0,
                                           'geometry': {'type': 'Point', 'coordinates': [40 + n, 35]}, 'forces': [{'typeId': piyade, 'count': n}]}})['item']['id'] for n in (1, 2)]
    for ikon, n in zip(iki, (700, 400)):
        op(en, 'item:update', {'id': ikon, 'patch': {'cutOff': True, 'ammo': 0, 'forces': [{'typeId': piyade, 'count': n}]}})
    op(en, 'session:update', {'patch': {'settings': {'gameDate': '2026-09-01'}}})
    esir = lambda s: next((h['count'] for x in s.evaluate(HAM, 'factions') if x['id'] == f['Türkiye'] for h in x.get('held') or [] if h['factionId'] == f['Suriye']), 0)
    once = esir(en)
    op(en, 'unit:surrender', {'id': iki[0], 'to': f['Türkiye']})
    op(tr, 'unit:surrender', {'id': iki[1], 'to': f['Türkiye']})
    ortak.bekle(en, lambda: esir(en) == once + 1100, ne='iki teslim defterde / both surrenders in the list')
    en.locator('#map').focus()
    en.keyboard.press('Control+z')
    ortak.bekle(en, lambda: en.evaluate(OGE, iki[0]) is not None and esir(en) == once + 400, ne='ilk masanın geri alması / undo at the first desk')
    iste(en.evaluate(OGE, iki[1]) is None, 'öteki masanın birliği de döndü', 'the unit of the other desk came back too')
    en.keyboard.press('Control+y')
    ortak.bekle(en, lambda: en.evaluate(OGE, iki[0]) is None and esir(en) == once + 1100, ne='yineleme / redo')
    en.keyboard.press('Control+z')
    ortak.bekle(en, lambda: esir(en) == once + 400, ne='yeniden geri al / undo again')


def kos(o):
    o.ek_sifreler.append(SIFRE)
    kur(o)
    oteki_ekranlar(o, *masa_akisi(o))


SENARYO = dict(ad='s58', baslik=('Teslim alma, puanların açıklaması ve kaybın tutarı', 'Surrender, what scores do and the cost of losses'), kos=kos)
