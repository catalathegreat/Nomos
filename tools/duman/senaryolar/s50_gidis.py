# Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; duman senaryosu s50: ulkenin gidisi, ayin haberleri ve kucuk isler (SPEC-v44 3).
# Yari dolu eski komite: Lubnan'in elle girilmis uc alani var, bagli ekonomisi kapali; Misir'in ekonomisi gizli; Turkiye gercek veriyle kurulu.
# Masa, Turkiye'nin ve Misir'in girisi, 375 px telefonda masa ve Ingilizce masa. Butun rakamlar oyun verisidir. Olcut:
#  - tarih ilerlemeden cizgi yok; +1 ayla dort kadranin altinda cizgi ve baslangic degeri; gecmis yamayla gelmez, pencere acilinca bir kez istenir
#  - buyuk cizgi: bes gosterge yongasi, "gününden bu yana" cumlesi, ok tuslari ayi okur; Ctrl+Z ile son ay cizgiden de duser
#  - "Bültene yaz": bildirimden ve Dunya bolumunden; taslak kutuya gelir, gonderilmez; gizli ekonominin haberi yazilmaz
#  - kayit karsilastirmasinda "Ülkelerin durumu"; bulten metninde gizli ulkenin ekonomisi yok
#  - rakip Misir'in ekonomisinin cizgisini gormez, istikrarininkini gorur; Misir hepsini gorur
#  - 375 px: Durum ve buyuk cizgi tasmaz, hedefler en az 44 px; Durum en cok uc ekran boyu, bolumler kapali, kolun etkisi okla
#  - delegenin girisi: butun dosyalar surum damgali adresten; masa panelleri ve ulke penceresi istenmez, dokununca iner
#  - baglanti koptugu anda yapilan ilk dokunus kaybolmaz: parca baglanti gelince iner
#  - sunum: dokunulan ulkenin herkese acik karti (gizli ekonomi yok), Esc once karti kapatir; taraf adi ulke adiyla ayniyken sekme cokmez
#  - uzun kaynak yazisi olcegin ustune binmez; girisi silerken oyuncusuz kalan ulke yazar
import re

import ortak
from ortak import SenaryoHatasi
from senaryolar.s39_kurborc import telefon_denetimi, kart, duz, ALAN, PENCERE, TARIH_JS
from senaryolar.s45_ulkekur import dunya, ac

SIFRE = 'Duman-50-Deneme'
GIDIS = '#modal-root .modal.gov-trend-modal'
# Delegenin ilk girisinde istenmemesi gerekenler
MASA_DOSYASI = re.compile(r'/(panels/(war|log|profiles|inspector|forces)|battle|split-dialog|gov-dialog|fx-panel|draw|present|undo)\.js|leaflet-geoman|shared/combat\.js')
KUTU_JS = "() => { const a = document.querySelector('#panel-updates textarea'); return a ? a.value : ''; }"
CIZGI = ('stability', 'inflation', 'budget', 'gdp')


def kur(o):
    tr, eg = o.hazirla('islemler', {'islemler': [
        {'kind': 'party:create', 'name': 'Türkiye', 'color': '#2563eb', 'account': {'username': 'turkiye50', 'password': SIFRE}, 'faction': {}},
        {'kind': 'party:create', 'name': 'Mısır', 'color': '#7c2d12', 'account': {'username': 'misir50', 'password': SIFRE}, 'faction': {}},
    ]})
    o.hazirla('islemler', {'islemler': [
        {'kind': 'session:update', 'patch': {'settings': {'gameDate': '2026-01-15'}}},
        {'kind': 'gov:setup', 'list': [{'id': 'TUR', 'kind': 'real', 'fill': True, 'party': tr['faction']['id']}, {'id': 'EGY', 'kind': 'real', 'fill': True, 'party': eg['faction']['id']}]},
        {'kind': 'gov:update', 'id': 'EGY', 'patch': {'secret': ['econ']}},
        {'kind': 'gov:update', 'id': 'LBN', 'patch': {'currency': 'LBP', 'econ': {'gdp': 1.2e12, 'budget': 1e10}, 'welfare': {'stability': 'low'}, 'baseIncome': 9e9, 'baseExpense': 2.4e10}},
    ]})


def metin(yer):
    return duz(yer.inner_text())


def iste(kosul, tr, en):
    if not kosul:
        raise SenaryoHatasi(f'{tr} / {en}')


def ay(sayfa, hedef, kez=1):
    for _ in range(kez):
        once = sayfa.evaluate(TARIH_JS)
        if not sayfa.locator('.zm-gd-pop').count():
            sayfa.locator('.zm-gamedate').first.click()
        sayfa.locator('.zm-gd-step[data-step="month"]:not([aria-disabled])').click()
        ortak.bekle(sayfa, lambda: sayfa.evaluate(TARIH_JS) != once, ne='tarih ilerledi / the date moved')
    iste(sayfa.evaluate(TARIH_JS) == hedef, f'oyun tarihi {sayfa.evaluate(TARIH_JS)}', 'the game date')
    sayfa.keyboard.press('Escape')


def cizgi(pen, ad):
    return pen.locator(ALAN.format(f'gov.trend.{ad}'))


def kayit_al(o):
    o.hazirla('islemler', {'islemler': [{'kind': 'snapshot:create', 'name': 'Ocak'}]})


def masa_akisi(o):
    _, masa, _ = o.baglam('masa', boyut=(1366, 900))
    istek = []
    masa.on('request', lambda r: istek.append(r.url) if '/gov-track/' in r.url else None)
    o.giris(masa, 'kriz_masasi')
    pen = ac(masa)
    pen.locator('[data-stat="inflation"]').wait_for()
    ortak.bekle(masa, lambda: istek, ne='gidiş istendi / the trend was requested')
    iste(not pen.locator('.gov-spark').count(), 'tarih ilerlemeden çizgi var', 'a line before the date moved')
    masa.keyboard.press('Escape')
    pen.wait_for(state='detached')

    # ilk ay: bildirimde "Bültene yaz"
    ay(masa, '2026-02-15')
    yaz = masa.locator('.toast .toast-action', has_text='Bültene yaz')
    yaz.wait_for()
    o.ekran(masa, '01-bildirim')
    iste('track' not in (kart(masa) or {}), 'geçmiş durumla geldi', 'the history came with the state')
    yaz.click()
    ortak.bekle(masa, lambda: 'Dünyada neler oldu, 15/01/2026 - 15/02/2026' in masa.evaluate(KUTU_JS), ne='taslak / the draft')
    t = masa.evaluate(KUTU_JS)
    iste('Lübnan: kasa eksiye düştü.' in t and 'Lebanon: the treasury went into the red.' in t, f'Lübnan haberi: {t}', 'the news of Lebanon')
    iste('Mısır' not in t, f'gizli ekonominin haberi: {t}', 'news of a secret economy')
    iste(not masa.evaluate("() => (window.zorbyStore.raw.bulletins || []).length"), 'bülten kendiliğinden gitti', 'the bulletin was sent by itself')
    o.ekran(masa, '02-taslak')

    pen = ac(masa)
    for k in CIZGI:
        cizgi(pen, k).wait_for()
    iste('15/01/2026: %' in metin(cizgi(pen, 'inflation')), f"çizginin başlangıcı: {metin(cizgi(pen, 'inflation'))}", 'the start of the line')
    o.ekran(masa, '03-ilk-ay')
    masa.keyboard.press('Escape')
    pen.wait_for(state='detached')

    ay(masa, '2026-05-15', 3)
    o.hazirla('islemler', {'islemler': [{'kind': 'gov:crisis', 'start': [{'kind': 'oil', 'size': 3, 'targets': []}, {'kind': 'recession', 'size': 3, 'targets': []}]}]})
    ay(masa, '2026-11-15', 6)
    pen = ac(masa)
    cizgi(pen, 'gdp').wait_for()
    o.ekran(masa, '04-on-ay')
    cizgi(pen, 'inflation').click()
    g = masa.locator(GIDIS)
    g.wait_for()
    iste(g.locator('.gov-trend-chips button').count() == 5, 'beş gösterge yok', 'not five indicators')
    iste(metin(g.locator('.gov-trend-sum')).startswith('15/01/2026 gününden bu yana'), f"özet: {metin(g.locator('.gov-trend-sum'))}", 'the summary')
    oku = g.locator('.gov-trend-read')
    iste(metin(oku).startswith('15/11/2026: '), f'son değer: {metin(oku)}', 'the last value')
    g.locator('.gov-plot').focus()
    masa.keyboard.press('ArrowLeft')
    iste(metin(oku).startswith('Kas 2026: '), f'ok tuşu: {metin(oku)}', 'the arrow key')
    masa.keyboard.press('Home')
    iste(metin(oku).startswith('15/01/2026: '), f'Home: {metin(oku)}', 'the Home key')
    for i, ad in ((1, 'enflasyon'), (0, 'istikrar'), (2, 'büyüme'), (3, 'kasa'), (4, 'gsyih')):
        g.locator(ALAN.format(f'gov.trend.show.{i}')).click()
        o.ekran(masa, f'05-{ad}')
    g.locator(ALAN.format('gov.trend.all')).click()
    iste(g.locator('.gov-trend-all li').count() == 12, 'ay dökümü', 'the list of months')
    o.ekran(masa, '06-aylar')
    masa.keyboard.press('Escape')
    g.wait_for(state='detached')
    # geri al: son ay cizgiden de duser
    once = cizgi(pen, 'gdp').get_attribute('aria-label')
    masa.keyboard.press('Control+z')
    ortak.bekle(masa, lambda: masa.evaluate(TARIH_JS) == '2026-10-15' and cizgi(pen, 'gdp').count() and cizgi(pen, 'gdp').get_attribute('aria-label') != once, ne='geri al / undo')
    cizgi(pen, 'gdp').click()
    g.locator(ALAN.format('gov.trend.all')).click()
    ortak.bekle(masa, lambda: 'Kas 2026' not in metin(g.locator('.gov-trend-all')) and g.locator('.gov-trend-all li').count() == 11, ne='son ay düştü / the last month is gone')
    masa.keyboard.press('Escape')
    masa.keyboard.press('Control+y')
    ortak.bekle(masa, lambda: masa.evaluate(TARIH_JS) == '2026-11-15', ne='yinele / redo')
    masa.keyboard.press('Escape')
    pen.wait_for(state='detached')

    # eski kart (bagsiz): kasanin ve istikrarin cizgisi
    pen = ac(masa, 'LBN')
    cizgi(pen, 'budget').wait_for()
    o.ekran(masa, '07-eski-kart')
    cizgi(pen, 'budget').click()
    g.wait_for()
    o.ekran(masa, '08-eski-kasa')
    masa.keyboard.press('Escape')
    masa.keyboard.press('Escape')
    pen.wait_for(state='detached')

    # Dunya bolumunden taslak ve kayit karsilastirmasi
    dunya(masa)
    masa.locator(ALAN.format('world.news.write')).wait_for()
    masa.locator(ALAN.format('world.news.write')).scroll_into_view_if_needed()
    o.ekran(masa, '09-dunya')
    masa.locator('#left-tabs [data-tab="log"]').first.click()
    if not masa.locator('.snap-row').first.is_visible():
        masa.locator('#panel-log .hist-toggle').first.click()
    masa.locator('.snap-row button[aria-label="Karşılaştır"]').first.click()
    ortak.pencere(masa).get_by_role('button', name='Karşılaştır', exact=True).click()
    c = masa.locator('#modal-root .cmp-body')
    c.wait_for()
    bolum = c.locator('.cmp-sec', has_text='Ülkelerin durumu')
    bolum.scroll_into_view_if_needed()
    t = metin(bolum)
    iste('Ülkelerin durumu (3)' in t and 'Lübnan: ' in t and 'kasa ' in t and 'Mısır: ' in t, f'ülke satırları: {t}', 'the country rows')
    o.ekran(masa, '10-karsilastir')
    ortak.pencere(masa).get_by_role('button', name='Bültene gönder', exact=True).click()
    ortak.bekle(masa, lambda: 'Kayıt karşılaştırması' in masa.evaluate(KUTU_JS), ne='karşılaştırma metni / the comparison text')
    t = masa.evaluate(KUTU_JS).split('Kayıt karşılaştırması', 1)[1]
    # paranin kuru kur tahtasinda herkese aciktir; kasa, enflasyon ve buyume gizlidir
    iste('Lübnan: kasa eksiye düştü' in t and not [x for x in t.split('\n') if x.startswith(('Mısır:', 'Egypt:')) and any(y in x for y in ('kasa', 'enflasyon', 'ekonomi', 'inflation', 'treasury'))],
         f'bülten metni: {t}', 'the bulletin text')
    o.ekran(masa, '11-metin')


def delege_akisi(o):
    _, d, _ = o.baglam('delege', kip='delege', tema='light')
    istek = []
    d.on('request', lambda r: istek.append(r.url[len(o.sunucu.adres) + 1:]) if r.url.startswith(o.sunucu.adres) else None)
    o.giris_ham(d, 'turkiye50', SIFRE)
    d.locator('.wld-card').first.wait_for(state='attached')
    fazla = [u for u in istek if MASA_DOSYASI.search(u)]
    iste(not fazla, f'delege masa dosyası indirdi: {fazla[:5]}', 'the delegate downloaded desk files')
    damgasiz = [u for u in istek if not u.startswith(('v/', 'api/', 'socket.io', 'mymaps/')) and u and not u.startswith('?')]
    iste(not damgasiz, f'damgasız adres: {damgasiz[:5]}', 'an address without the version stamp')
    pen = ac(d, 'EGY')
    cizgi(pen, 'stability').wait_for()
    iste(pen.locator('.gov-spark').count() == 1, 'gizli ekonominin çizgisi', 'the line of a secret economy')
    o.ekran(d, '20-rakip')
    cizgi(pen, 'stability').click()
    d.locator(GIDIS).wait_for()
    iste(d.locator(GIDIS + ' .gov-trend-chips button').count() == 1, 'gizli göstergenin yongası', 'the chip of a secret indicator')
    d.keyboard.press('Escape')
    d.keyboard.press('Escape')
    pen.wait_for(state='detached')
    pen = ac(d)
    for k in CIZGI:
        cizgi(pen, k).wait_for()
    o.ekran(d, '21-kendi')
    _, m, _ = o.baglam('misir', kip='delege')
    o.giris_ham(m, 'misir50', SIFRE)
    pen = ac(m, 'EGY')
    for k in CIZGI:
        cizgi(pen, k).wait_for()


def kopuk_dokunus(o):
    """Baglanti koptugu anda yapilan ilk hareket: parca baglanti gelince iner ve acilir (tarayici inemeyen modulu bir daha istemez)"""
    ctx, d, kayit = o.baglam('kopuk', kip='delege')
    o.giris_ham(d, 'turkiye50', SIFRE)
    d.locator('.wld-card').first.wait_for(state='attached')
    ctx.set_offline(True)
    d.evaluate("() => { window.zorbyStore.select({ kind: 'country', id: 'TUR' }); document.querySelector('.wld-card[data-owner=\"TUR\"]').click(); }")
    d.locator('.toast', has_text='bağlantı gelince açılacak').first.wait_for()
    o.ekran(d, '22-kopuk')
    ctx.set_offline(False)
    d.locator(PENCERE).wait_for(timeout=20000)
    ortak.bekle(d, lambda: 'Türkiye' in metin(d.locator('#inspector')), ne='özellikler paneli / the properties panel')
    iste(not d.locator('.toast.error').count(), 'hata bildirimi', 'an error toast')
    kayit.konsol[:] = [k for k in kayit.konsol if 'favicon.svg' not in k[2]]  # kopukken ulasilamadi: beklenen tek satir


def telefon_akisi(o):
    _, tel, _ = o.baglam('telefon-masa', kip='telefon', tema='light', boyut=(375, 812))
    o.giris(tel, 'kriz_masasi')
    pen = ac(tel, dokun=True)
    cizgi(pen, 'inflation').wait_for()
    telefon_denetimi(tel, PENCERE, 'Durum')
    o.ekran(tel, '30-telefon-durum')
    # SPEC-v44 3.3: en cok uc ekran boyu; bolumler kapali, kolun etkisi okla
    boy = tel.evaluate("() => { const b = document.querySelector('#modal-root .gov-modal .modal-body'); return [b.scrollHeight, b.clientHeight]; }")
    iste(boy[0] <= 3 * boy[1], f'Durum {boy[0]} px, ekran {boy[1]} px', 'the status screen is longer than three screens')
    iste(not pen.locator('.gov-folds > details[open]').count(), 'telefonda açık bölüm', 'an open section on the phone')
    pen.locator('[data-part="fold.policy"] > summary').tap()
    ok = pen.locator('[data-policy="tax"] .gov-fx-arrows').first
    ok.wait_for()
    iste(ok.locator('.gov-arrow').count() and 'puan' not in metin(ok), f'etki okla değil: {metin(ok)}', 'the effect is not written with arrows')
    telefon_denetimi(tel, PENCERE, 'Vergi ve harcama')
    ok.scroll_into_view_if_needed()
    o.ekran(tel, '30b-telefon-oklar')
    cizgi(pen, 'gdp').scroll_into_view_if_needed()
    o.ekran(tel, '31-telefon-kadran')
    cizgi(pen, 'gdp').tap()
    tel.locator(GIDIS).wait_for()
    telefon_denetimi(tel, GIDIS, 'büyük çizgi')
    o.ekran(tel, '32-telefon-gidis')
    tel.locator(GIDIS + ' ' + ALAN.format('gov.trend.show.0')).tap()
    tel.locator(GIDIS + ' .gov-plot').tap(position={'x': 60, 'y': 60})
    iste(not metin(tel.locator(GIDIS + ' .gov-trend-read')).startswith('15/11/2026'), 'dokunulan ay okunmadı', 'the tapped month was not read')
    o.ekran(tel, '33-telefon-istikrar')


def ingilizce(o):
    _, en, _ = o.baglam('en', dil='en', boyut=(1366, 900))
    o.giris(en, 'kriz_masasi')
    pen = ac(en)
    cizgi(pen, 'gdp').click()
    g = en.locator(GIDIS)
    g.wait_for()
    iste(metin(g.locator('.gov-trend-sum')).startswith('Since 15/01/2026'), f"İngilizce özet: {metin(g.locator('.gov-trend-sum'))}", 'the English summary')
    o.ekran(en, '40-en')


def sunum_akisi(o):
    _, s, _ = o.baglam('sunum', boyut=(1366, 768))
    o.giris(s, 'kriz_masasi')
    # uzun kaynak yazisi olcegin ustune binmez (D-20)
    s.evaluate("() => import('/js/map.js').then((m) => { m.getMap().attributionControl.addAttribution('Tiles © Esri, Maxar, Earthstar Geographics, GEBCO, NOAA, National Geographic, Garmin, HERE, Geonames.org and other contributors; sources GEBCO, NOAA, NGDC and others, borders Natural Earth'); })")
    s.locator('.zm-attr.fold').wait_for()
    o.ekran(s, '50-kaynak')
    s.evaluate("() => import('/js/ui.js').then((u) => u.toast('Mısır kasa +1 Mr', 'info', 60000))")
    s.locator('.toast', has_text='Mısır kasa').wait_for()
    s.evaluate('() => window.zorbyStore.setPresenting(true)')
    ortak.bekle(s, lambda: not s.locator('.toast', has_text='Mısır kasa').count(), ne='masanın bildirimi sunumdan kalktı / the desk notification left the presentation')
    kart_yeri = s.locator('#present-gov')
    sec = lambda u: s.evaluate("(u) => window.zorbyStore.select({ kind: 'country', id: u })", u)
    sec('TUR')
    kart_yeri.wait_for()
    t = metin(kart_yeri)
    iste('Türkiye' in t and 'Kasa' in t and 'İstikrar' in t and 'ayda' not in t, f'sunum kartı: {t}', 'the presentation card')
    o.ekran(s, '51-sunum')
    sec('EGY')
    ortak.bekle(s, lambda: 'Mısır' in metin(kart_yeri), ne='Mısır kartı / the card of Egypt')
    t = metin(kart_yeri)
    iste('İstikrar' in t and 'Kasa' not in t and 'GSYİH' not in t, f'gizli ekonomi sunumda: {t}', 'a secret economy on the presentation')
    s.keyboard.press('Escape')
    kart_yeri.wait_for(state='detached')
    iste(s.evaluate('() => window.zorbyStore.isPresenting()'), 'Esc kartla birlikte sunumu da kapattı', 'Esc closed the presentation too')
    s.evaluate('() => window.zorbyStore.setPresenting(false)')


def gec_sunum(o):
    # yavas baglanti: sunum parcasi inmeden sunuma gecilirse parca inince perde yine kurulur, masanin bildirimi kalkar
    _, g, _ = o.baglam('gec', boyut=(1366, 768))
    bekleyen = []
    g.route(re.compile(r'/js/present\.js'), lambda r: bekleyen.append(r))
    o.giris(g, 'kriz_masasi')
    ortak.bekle(g, lambda: bekleyen, ne='sunum parçası istendi / the presentation part was requested')
    g.evaluate("() => import('/js/ui.js').then((u) => u.toast('Mısır kasa +1 Mr', 'info', 60000))")
    g.evaluate('() => window.zorbyStore.setPresenting(true)')
    for r in bekleyen:
        r.continue_()
    g.locator('.present-info').wait_for()
    ortak.bekle(g, lambda: not g.locator('.toast', has_text='Mısır kasa').count(), ne='masanın bildirimi sunumdan kalktı / the desk notification left the presentation')


def silme(o):
    _, m, _ = o.baglam('silme', boyut=(1366, 900))
    o.giris(m, 'kriz_masasi')
    ortak.bekle(m, lambda: m.evaluate("() => import('/js/gov-names.js').then((g) => g.ownerName('EGY'))") == 'Mısır', ne='ülke adları / the country names')
    ac_sil = "() => Promise.all([import('/js/panels/party-delete.js'), import('/js/panels/party-ui.js')]).then(([d, u]) => { const c = u.cardsNow().find((x) => x.accounts.some((a) => a.username === 'misir50')); d.openDeleteSignIn(c, c.accounts.find((a) => a.username === 'misir50')); })"
    m.evaluate(ac_sil)
    p = ortak.pencere(m)
    iste('Mısır oyuncusuz kalır' in metin(p), f'silme penceresi: {metin(p)}', 'the delete window')
    o.ekran(m, '60-silme')
    p.locator('[data-field="del.go"]').click()
    b = m.locator('.toast', has_text='Mısır oyuncusuz kaldı')
    b.wait_for()
    o.ekran(m, '61-bildirim')
    iste('delegation' not in (kart(m, 'EGY') or {}), 'ölü kimlik kartta kaldı', 'the dead identity stayed on the card')
    b.locator('.toast-action').click()
    m.locator(PENCERE).wait_for()


def kos(o):
    o.ek_sifreler.append(SIFRE)
    kur(o)
    kayit_al(o)
    masa_akisi(o)
    delege_akisi(o)
    kopuk_dokunus(o)
    telefon_akisi(o)
    ingilizce(o)
    sunum_akisi(o)
    gec_sunum(o)
    silme(o)


SENARYO = dict(ad='s50', baslik=('Ülkenin gidişi ve ayın haberleri', 'The country trend and the news of the month'), kos=kos)
