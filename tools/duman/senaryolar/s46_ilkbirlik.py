# Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; duman senaryosu s46: ilk birlik, katalog ve tesis tutari (SPEC-v42 3).
# Butun sayilar oyun verisidir. Yeni acilmis bos komitede (iki taraf, hic birlik turu yok) dokunuslar sayilir. Olcut:
#  - savasabilen ilk birlik en cok 6 dokunus, ikincisi en cok 2; ikon, tur ve birlik tek Geri al ile birlikte kalkar
#  - bina ikonunda "Birlik" satiri yok; "Birliksiz" tek dokunus ve sonraki ikonda hatirlanir; delegede satir hic yok
#  - ikonun panelinden acilan katalog o kategoriyle suzulu; satira basmak secer, cift tiklama ekler; "Bütün kategoriler" tek dokunus
#  - SPEC-v48 A2: uygulamanin verdigi ad Turkce ve Ingilizce masada kendi dilinde; yazilan ad iki masada da ayni
#  - eski (demo) komitede oneri komitenin kendi turunden; petrol sahasi "Orta" gelirle dogar, dugmeler turun altinda
#  - 375 px telefonda ilk birlik yine en cok 6 dokunus, secici ve katalog yana tasmaz
import re
import secrets

import denetim
import ortak
from ortak import SenaryoHatasi
from secici import S, ad, sec

ALAN = '[data-field="{}"]'
IKON = '.zm-pick-grid .zm-pick-cell[data-key="{}"]'
BIRLIK_ALANI = '.zm-pick-opts .zm-pick-force'
KATALOG = '#modal-root .modal.kat-modal'
OP_JS = "([k, p]) => import('/js/api.js').then((m) => m.op(k, p))"
DURUM_JS = """() => { const r = window.zorbyStore.raw; return { turler: r.unitTypes.map((u) => ({ id: u.id, kat: u.category, katalog: u.catalogId || null })),
  ogeler: r.items.map((i) => ({ id: i.id, taraf: i.factionId || '', birlik: (i.forces || []).map((f) => [f.typeId, f.count]), tesis: i.economy || null })) }; }"""
HARITA_JS = "() => document.querySelector('#map .leaflet-map-pane').style.transform + document.querySelector('#right-panel, #inspector').getBoundingClientRect().left"
SAVASIR_JS = "(id) => import('/js/battle.js').then((m) => m.canFight(window.zorbyStore.raw.items.find((i) => i.id === id)))"
GERI_JS = "() => import('/js/undo.js').then((m) => m.runHistory('undo'))"


class Sayac:
    """Dokunus sayan el: her basma bir artar."""
    def __init__(self, sayfa, dokunmatik=False):
        self.s, self.n, self.d = sayfa, 0, dokunmatik

    def bas(self, secici):
        y = self.s.locator(secici).first
        y.tap() if self.d else y.click()
        self.n += 1

    def harita(self, x, y, sag=False, shift=False):
        # denemede dis istek kesik: altlik bildirimi haritayi orter (sayilmaz)
        self.s.evaluate("() => document.querySelectorAll('#toast-root .toast').forEach((n) => n.remove())")
        ortak.kararli(self.s, lambda: self.s.evaluate(HARITA_JS))  # secilen ikona kayan harita dursun
        k = self.s.locator(S['harita']).bounding_box()
        px, py = k['x'] + k['width'] * x, k['y'] + k['height'] * y
        if self.d:
            self.s.touchscreen.tap(px, py)
        else:
            if shift:
                self.s.keyboard.down('Shift')
            self.s.mouse.click(px, py, button='right' if sag else 'left')
            if shift:
                self.s.keyboard.up('Shift')
        self.n += 1


def bos_komite(o, sayfa):
    sayfa.goto(o.sunucu.adres + '/')
    f = sayfa.locator(S['olustur_form'])
    f.wait_for()
    sifre = 'duman-' + secrets.token_hex(8)
    o.ek_sifreler.append(sifre)
    f.get_by_label(ad('komite_adi'), exact=True).fill('Boş Komite 46')
    f.locator(S['kullanici']).fill('masa46')
    f.locator(S['sifre']).fill(sifre)
    f.locator(S['sifre2']).fill(sifre)
    f.get_by_role('button', name=ad('oturumu_olustur'), exact=True).click()
    sayfa.locator(S['kod_buyuk']).wait_for()
    kod = re.sub(r'\s+', '', sayfa.locator(S['kod_buyuk']).inner_text())
    sayfa.get_by_role('button', name=ad('haritayi_ac'), exact=True).click()
    ortak.uygulama_hazir(sayfa, isaret=False)
    for t, r in (('Türkiye', '#2563eb'), ('Suriye', '#7c2d12')):
        sayfa.evaluate(OP_JS, ['party:create', {'name': t, 'color': r, 'account': {'username': 'giris' + r[1:4], 'password': sifre}, 'faction': {}}])
    ortak.bekle(sayfa, lambda: len(sayfa.evaluate("() => window.zorbyStore.raw.factions")) == 2, ne='iki taraf / two parties')
    return kod, sifre


def durum(sayfa):
    return sayfa.evaluate(DURUM_JS)


def ilk_birlik(sayfa, sayac, x, y):
    sayac.bas(sec('arac', ad='marker'))
    sayac.harita(x, y)
    sayfa.locator(S['secici_taraf']).wait_for()
    sayac.bas(IKON.format('zm:armor'))
    sayac.bas('.zm-pick-party .zm-party-chip:not(.is-neutral)')
    sayfa.locator(BIRLIK_ALANI + ' [data-field^="unit.rec:"]').first.wait_for()
    sayac.bas(BIRLIK_ALANI + ' [data-field^="unit.rec:"]')


def tasma_yok(sayfa, kutu, ne):
    t = sayfa.evaluate("(s) => { const b = document.querySelector(s); const r = b.getBoundingClientRect(); return Math.max(0, Math.ceil(r.right - innerWidth), Math.ceil(-r.left)); }", kutu)
    if t or denetim.yatay_tasma(sayfa) > 0:
        raise SenaryoHatasi(f'375 px {ne} yatay taşıyor / overflows at 375 px: {t}')


AD_JS = "() => { const i = window.zorbyStore.raw.items[0]; window.zorbyStore.select({ kind: 'item', id: i.id }); return i.id; }"
GORUNEN_JS = """() => ({ panel: (document.querySelector('#inspector .insp-title') || {}).textContent || '', katman: (document.querySelector('#left-panel') || {}).textContent || '',
  harita: (document.querySelector('#map') || {}).textContent || '' })"""


def gorunur(sayfa, ad_, yok=''):
    def tamam():
        g = sayfa.evaluate(GORUNEN_JS)
        return g['panel'] == ad_ and ad_ in g['katman'] and ad_ in g['harita'] and (not yok or yok not in ''.join(g.values()))
    sayfa.evaluate(AD_JS)
    ortak.bekle(sayfa, tamam, ne=f'panelde, listede ve haritada "{ad_}" / in the panel, the list and on the map')


def iki_dilde(o, masa, kod, sifre):
    gorunur(masa, 'Türkiye Piyade 1')
    _, en, _ = o.baglam('masa-en', dil='en', tema='light', boyut=(1366, 768))
    ortak.giris(en, o.sunucu.adres, kod, 'masa46', sifre, kimim=False)
    gorunur(en, 'Türkiye Infantry 1', yok='Piyade')
    o.ekran(en, '2b-ingilizce')
    en.evaluate("([id, title]) => import('/js/api.js').then((m) => m.op('item:update', { id, patch: { title } }))", [en.evaluate(AD_JS), 'Piyade Demir'])
    for s in (masa, en):
        gorunur(s, 'Piyade Demir')
    en.evaluate(GERI_JS)
    gorunur(masa, 'Türkiye Piyade 1')
    gorunur(en, 'Türkiye Infantry 1')


def kos(o):
    _, masa, _ = o.baglam('masa', boyut=(1366, 768))
    kod, sifre = bos_komite(o, masa)

    # 1. ilk birlik: araç, harita, ikon, taraf, tur, Sec
    e = Sayac(masa)
    ilk_birlik(masa, e, 0.45, 0.45)
    o.ekran(masa, '1-secici')
    e.bas('#modal-root .modal-foot .btn.primary')
    ortak.bekle(masa, lambda: len(durum(masa)['ogeler']) == 1, ne='ilk birlik / first unit')
    d = durum(masa)
    oge = d['ogeler'][0]
    if e.n > 6 or not masa.evaluate(SAVASIR_JS, oge['id']) or len(d['turler']) != 1 or d['turler'][0]['kat'] != 'tank' or oge['birlik'] != [[d['turler'][0]['id'], 30]]:
        raise SenaryoHatasi(f'ilk birlik {e.n} dokunuş / first unit: {d}')
    o.olc('ilk_birlik_dokunus', e.n, hedef=6, birim='')

    # 2. ikincisi: sag tik, "Aynisini koy"; sonra Shift+tik
    e = Sayac(masa)
    e.harita(0.6, 0.6, sag=True)
    masa.locator(S['sag_tik_menusu']).wait_for()
    o.ekran(masa, '2-sagtik')
    e.bas(S['sag_tik_satiri'] + ':nth-of-type(2)')
    ortak.bekle(masa, lambda: len(durum(masa)['ogeler']) == 2, ne='ikinci birlik / second unit')
    o.olc('ikinci_birlik_dokunus', e.n, hedef=2, birim='')
    e = Sayac(masa)
    e.bas(sec('arac', ad='marker'))
    e.harita(0.3, 0.6, shift=True)
    ortak.bekle(masa, lambda: len(durum(masa)['ogeler']) == 3, ne='Shift+tık / Shift+click')
    d = durum(masa)
    if e.n > 2 or len(d['turler']) != 1 or any(i['birlik'] != oge['birlik'] or i['taraf'] != oge['taraf'] for i in d['ogeler']):
        raise SenaryoHatasi(f'aynı birlik / same unit: {d}')
    masa.locator(sec('arac', ad='select')).click()

    # 3. uc geri al: ikonlar ve tur gider
    for _ in range(3):
        masa.evaluate(GERI_JS)
    ortak.bekle(masa, lambda: durum(masa) == {'turler': [], 'ogeler': []}, ne='geri al: ikon, tür ve birlik birlikte gider / undo removes all three')

    # 4. bina ikonunda satir yok; "Birliksiz" hatirlanir
    masa.locator(sec('arac', ad='marker')).click()
    Sayac(masa).harita(0.5, 0.5)
    alan = masa.locator(BIRLIK_ALANI)
    masa.locator(IKON.format('zm:bunker')).click()
    if alan.is_visible():
        raise SenaryoHatasi('sığınak ikonunda Birlik satırı var / a bunker asks for a unit')
    masa.locator(IKON.format('zm:infantry')).click()
    alan.locator('[data-field^="unit.rec:"]').first.click()
    alan.locator(ALAN.format('unit.none')).click()
    masa.locator('#modal-root .modal-foot .btn.primary').click()
    ortak.bekle(masa, lambda: [i['birlik'] for i in durum(masa)['ogeler']] == [[]], ne='birliksiz ikon / icon without a unit')
    masa.locator(sec('arac', ad='marker')).click()
    Sayac(masa).harita(0.35, 0.35)
    if alan.locator(ALAN.format('unit.none')).get_attribute('aria-pressed') != 'true':
        raise SenaryoHatasi('Birliksiz hatırlanmadı / No unit was not remembered')
    masa.keyboard.press('Escape')
    masa.locator(sec('arac', ad='select')).click()

    # 4b. SPEC-v48 A2: uygulamanin verdigi ad iki dilde okunur; kullanicinin yazdigi ad cevrilmez
    iki_dilde(o, masa, kod, sifre)

    # 5. ikonun panelinden katalog: piyadeyle suzulu, satir secer, cift tiklama ekler
    masa.evaluate("() => window.zorbyStore.select({ kind: 'item', id: window.zorbyStore.raw.items[0].id })")
    masa.locator('#inspector ' + ALAN.format('item.addForces')).click()
    masa.locator('#inspector ' + ALAN.format('forces.fromCatalog')).click()
    pen = masa.locator(KATALOG)
    pen.locator(S['katalog_satir']).first.wait_for()
    kat = pen.locator(S['katalog_kategori'])
    ekle = pen.locator(S['katalog_ekle'])
    if kat.input_value() != 'infantry' or ekle.is_enabled():
        raise SenaryoHatasi(f'katalog ikonun kategorisiyle açılmadı / not filtered by the icon: {kat.input_value()}')
    ad1, ad3 = pen.locator(S['katalog_ana']).nth(0), pen.locator(S['katalog_ana']).nth(2)
    ad1.click()
    if ekle.is_disabled() or pen.locator(S['katalog_ayrinti']).count() != 1:
        raise SenaryoHatasi('satıra basmak seçip ayrıntıyı açmadı / a row press does not select')
    o.ekran(masa, '3-katalog')
    pen.locator(ALAN.format('kat.all')).click()
    if kat.input_value() != '':
        raise SenaryoHatasi('Bütün kategoriler çalışmadı / All categories')
    kat.select_option('infantry')
    hedef = pen.locator(S['katalog_satir']).nth(2).get_attribute('data-id')
    ad3.dblclick()
    pen.wait_for(state='detached')
    ortak.bekle(masa, lambda: [t['katalog'] for t in durum(masa)['turler']] == [hedef] and durum(masa)['ogeler'][0]['birlik'], ne='çift tıklama ekledi / double click added')

    # 6. telefon 375 px, ayni bos komite
    masa.evaluate(GERI_JS)
    masa.evaluate(GERI_JS)
    _, tel, _ = o.baglam('tel', kip='telefon', boyut=(375, 812))
    ortak.giris(tel, o.sunucu.adres, kod, 'masa46', sifre, kimim=False)
    ortak.bekle(tel, lambda: not durum(tel)['turler'], ne='telefonda tür yok / no types on the phone')
    e = Sayac(tel, dokunmatik=True)
    once = len(durum(tel)['ogeler'])
    ilk_birlik(tel, e, 0.4, 0.35)
    tel.locator(BIRLIK_ALANI).scroll_into_view_if_needed()
    o.ekran(tel, '4-telefon-secici')
    tasma_yok(tel, '#modal-root .zm-picker-modal', 'seçici')
    tel.locator(BIRLIK_ALANI + ' ' + ALAN.format('unit.catalog')).tap()
    pen = tel.locator(KATALOG)
    pen.locator(S['katalog_satir']).first.wait_for()
    pen.locator(S['katalog_ana']).first.tap()
    pen.locator(S['katalog_ayrinti']).wait_for()
    o.ekran(tel, '5-telefon-katalog')
    tasma_yok(tel, KATALOG, 'katalog')
    kucuk = pen.evaluate("(p) => [...p.querySelectorAll('.kat-row:first-child :is(.kat-main, .kat-tick), .kat-all')].filter((n) => n.getBoundingClientRect().height < 40).length")
    if kucuk:
        raise SenaryoHatasi(f'40 px altında dokunma alanı / touch target under 40 px: {kucuk}')
    tel.locator(KATALOG + ' ' + S['katalog_ekle']).tap()
    pen.wait_for(state='detached')
    e.bas('#modal-root .modal-foot .btn.primary')
    ortak.bekle(tel, lambda: len(durum(tel)['ogeler']) == once + 1, ne='telefonda birlik / unit on the phone')
    o.olc('telefon_ilk_birlik_dokunus', e.n, hedef=6, birim='')

    # 7. eski demo komitesi: oneri komitenin turunden; tesis Orta ile dogar; delegede satir yok
    _, demo, _ = o.baglam('demo', tema='light')
    o.giris(demo, 'kriz_masasi')
    demo.locator(sec('arac', ad='marker')).click()
    Sayac(demo).harita(0.5, 0.4)
    demo.locator(IKON.format('zm:armor')).click()
    demo.locator('.zm-pick-party .zm-party-chip:not(.is-neutral)').first.click()
    o.ekran(demo, '6-eski-komite')
    secili = demo.locator(BIRLIK_ALANI + ' .zm-force-chip.active[data-field]').first.get_attribute('data-field').removeprefix('unit.')
    if secili not in [t['id'] for t in durum(demo)['turler'] if t['kat'] == 'tank']:
        raise SenaryoHatasi(f'öneri komitenin türünden değil / suggestion is not a committee type: {secili}')
    demo.keyboard.press('Escape')
    demo.locator(sec('arac', ad='select')).click()
    o.hazirla('islemler', {'islemler': [{'kind': 'gov:update', 'id': 'LBN', 'patch': {'currency': 'LBP', 'econ': {'gdp': 1.2e12}}}]})
    katman = demo.evaluate("() => window.zorbyStore.raw.layers[0].id")
    saha = demo.evaluate(OP_JS, ['item:create', {'item': {'type': 'marker', 'layerId': katman, 'title': 'Saha 46', 'icon': {'key': 'zm:oil_field'},
                                                         'geometry': {'type': 'Point', 'coordinates': [35.9, 33.9]}}}])['item']['id']
    demo.evaluate("(id) => window.zorbyStore.select({ kind: 'item', id })", saha)
    demo.locator('#inspector ' + ALAN.format('economy.create')).click()
    orta = demo.locator('#inspector ' + ALAN.format('economy.size.medium'))
    orta.wait_for()
    if not orta.is_visible() or orta.get_attribute('aria-pressed') != 'true' or next(i for i in durum(demo)['ogeler'] if i['id'] == saha)['tesis'].get('income') != 1e9:
        raise SenaryoHatasi('petrol sahası Orta gelirle doğmadı / the oil field was not born with Medium income')
    orta.scroll_into_view_if_needed()
    o.ekran(demo, '7-tesis')

    _, delege, _ = o.baglam('delege')
    o.giris(delege, 'savunma_bakani')
    if delege.locator(sec('arac', ad='marker')).count() and delege.locator(sec('arac', ad='marker')).is_visible():
        delege.locator(sec('arac', ad='marker')).click()
        Sayac(delege).harita(0.5, 0.5)
        delege.locator('.zm-pick-opts').wait_for()
        if delege.locator(BIRLIK_ALANI).count():
            raise SenaryoHatasi('delege seçicide Birlik satırı görüyor / a delegate sees the unit row')


SENARYO = dict(ad='s46', baslik=('İlk birlik, katalog ve tesis tutarı', 'First unit, catalog and facility amount'), kos=kos)
