# Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; duman senaryosu s20: hazir birlik katalogu
# (SPEC-v20 3). Puanlar soyut 0-100 oyun degeridir. Kriz Masasi 1280 px'te:
#  - sifirdan olusturma ("Kategoriden baslat") bugunku gibi calisir; tur katalog bagi tasimaz
#  - katalog verisi pencere acilmadan indirilmez (tembel), pencere 3 sn icinde listeyi gosterir
#  - kategori, blok, yil ve arama suzgeci; varsayilan siralama deger azalan; satir ayrintisi klavyeyle acilir
#  - iki kayit tek istekte eklenir; yeniden acilista "eklendi" ve secilemez; "yine de ekle" ikinciyi ekler; "yine de
#    ekle" denip kutu kaldirilinca satir "eklendi" ve kapali kutuya doner
#  - ikonun birlik satiri seciciliginde "Katalogdan sec": komitedeki kayit secilince dugme "Komitedeki türü kullan" der;
#    baska radyo secilip komitedeki kayitta "Yine de ekle" denince yalniz o kayit secili kalir ve o kayit eklenir;
#    sonra yeni bir tur eklenir ve satir o turle acilir
#  - SPEC-v21: Kamikaze IHA ve Ucak gemisi kategorileri Bati ve Doguda gorunur; iki bloktan birer kayit eklenir
#  - tavan: komitede 1 turluk yer kalinca iki kayit secilince iki dilli uyari, ekleme dugmesi kapali
# Telefonda (375 px dokunmatik) pencere acilir, yatay tasma yok, bir kayit eklenir. Delegeye catalogId gitmez.
import re

import ortak
import denetim
from ortak import SenaryoHatasi
from secici import S, ad, sec

TURLER_JS = '() => (window.zorbyStore.raw.unitTypes || []).map((u) => ({ id: u.id, catalogId: u.catalogId || null, name: u.name }))'
TASMA_JS = """(sel) => { const b = document.querySelector(sel); if (!b) return -1;
  const r = b.getBoundingClientRect(); return Math.max(0, Math.ceil(r.right - window.innerWidth), Math.ceil(-r.left), b.scrollWidth - b.clientWidth); }"""


# Katalog dosyasinin istenip istenmedigi Playwright istek kaydindan okunur (katalog_izle). Onceden
# performance.getEntriesByType('resource') okunuyordu; tarayicinin kaynak zamanlama tamponu 250 kayitta dolar ve v29
# birlesiminde (dort yeni modul) acilis bu siniri doldurdu, katalog.json kaydi tampona hic girmedi. Davranis ayni, olcum
# yontemi degisti.
def katalog_izle(p):
    istek = []
    p.on('request', lambda r: istek.append(r.url) if '/data/katalog.json' in r.url else None)
    return istek


def turler(p):
    return p.evaluate(TURLER_JS)


def savas_katalogu(p):
    p.locator(sec('sekme', ad='war')).click()
    bolum = p.locator(sec('savas_bolum', ad='catalog'))
    bolum.wait_for()
    if bolum.get_attribute('open') is None:
        bolum.locator('summary').click()
    p.locator(S['katalog_ac']).wait_for()


def pencereyi_ac(o, p, olcum=None):
    import time
    t0 = time.perf_counter()
    p.locator(S['katalog_ac']).click()
    p.locator(S['katalog_satir']).first.wait_for(timeout=10000)
    if olcum:
        o.olc(olcum, (time.perf_counter() - t0) * 1000, hedef=3000)
    return p.locator(S['katalog_pencere'])


def bildirimleri_kapat(p):
    for x in p.locator(S['bildirim_kapat']).all():
        try:
            x.click(timeout=1000)
        except Exception:  # noqa: BLE001 bildirim kendiliginden kapandi
            pass


def degerler(pen):
    return [float(x.replace('.', '').replace(',', '.')) for x in pen.locator(S['katalog_deger']).all_inner_texts()]


def kos(o):
    _, masa, _ = o.baglam('masa', boyut=(1280, 860))
    katalog_istekleri = katalog_izle(masa)
    o.giris(masa, 'kriz_masasi')
    _, delege, dk = o.baglam('delege')
    o.giris(delege, 'savunma_bakani')
    savas_katalogu(masa)
    ilk = turler(masa)

    # 1. sifirdan olusturma ayni
    masa.locator(S['kategoriden_baslat']).select_option('tank')
    ortak.bekle(masa, lambda: len(turler(masa)) == len(ilk) + 1, ne='sıfırdan tür eklendi / from-scratch type added')
    yeni = [u for u in turler(masa) if u['id'] not in {x['id'] for x in ilk}][0]
    if yeni['catalogId']:
        raise SenaryoHatasi('sıfırdan oluşturulan türde katalog bağı var / from-scratch type carries a catalog link')
    if katalog_istekleri:
        raise SenaryoHatasi('katalog verisi pencere açılmadan indi / catalog data loaded before the window opened')

    # 2. pencere, suzgec, siralama, klavye
    pen = pencereyi_ac(o, masa, 'katalog_liste')
    if not katalog_istekleri:
        raise SenaryoHatasi('katalog verisi pencereyle inmedi / catalog data did not load with the window')
    d = degerler(pen)
    if d != sorted(d, reverse=True):
        raise SenaryoHatasi('varsayılan sıralama değer azalan değil / default sort is not value descending')
    # suzgecsiz listede sira sutunu yok; sira meta satirinda kategori adiyla ("Tank #1 · ABD · ...", U-9). En degerli
    # kayit kendi kategorisinin birincisidir
    if pen.locator(S['katalog_sira']).count():
        raise SenaryoHatasi('süzgeçsiz listede sıra sütunu var / rank column shown without a category filter')
    meta = pen.locator(S['katalog_satir']).first.locator(S['katalog_meta']).inner_text()
    if not re.match(r'^\S.* #1 · ', meta):
        raise SenaryoHatasi(f'süzgeçsiz ilk satırda kategori sırası yok / no category rank on the first unfiltered row: {meta}')
    pen.locator(S['katalog_kategori']).select_option('tank')
    pen.locator(S['katalog_blok'].format(deger='east')).check()
    yil = pen.locator(S['katalog_yil'])
    yil.fill('1985')
    yil.dispatch_event('change')
    pen.locator(S['katalog_ara']).fill('T-72')
    ortak.bekle(masa, lambda: pen.locator(S['katalog_satir']).count() >= 2
                and all('T-72' in a for a in pen.locator(S['katalog_ad']).all_inner_texts()), ne='T-72 süzgeci / T-72 filter')
    satirlar = pen.locator(S['katalog_satir'])
    o.olc('suzulen', satirlar.count(), birim='')
    # SPEC-v42 3.1: cok secimde ayrinti kucuk dugmede, satirin kendisi (klavyede Bosluk, farede tik) isaretler
    satirlar.first.locator(S['katalog_bilgi']).focus()
    masa.keyboard.press('Enter')
    ortak.bekle(masa, lambda: pen.locator(S['katalog_satir']).first.locator(S['katalog_ayrinti']).count() == 1, ne='ayrıntı açıldı / details opened')
    masa.keyboard.press('Shift+Tab')
    masa.keyboard.press('Space')
    satirlar.nth(1).locator(S['katalog_ana']).click()
    ekle = pen.locator(S['katalog_ekle'])
    ortak.bekle(masa, lambda: ekle.inner_text() == ad('secilenleri_ekle', n=2), ne='seçim sayısı / selection count')
    secilen = [satirlar.nth(i).get_attribute('data-id') for i in range(2)]
    once = len(turler(masa))
    ekle.click()
    pen.wait_for(state='detached')
    ortak.bekle(masa, lambda: len(turler(masa)) == once + 2, ne='iki tür eklendi / two types added')
    bagli = sorted(u['catalogId'] for u in turler(masa) if u['catalogId'])
    if bagli != sorted(secilen):
        raise SenaryoHatasi(f'katalog bağları / catalog links: {bagli} != {secilen}')

    # 3. yeniden acilis: suzgec korunur, eklenenler "eklendi", "yine de ekle"
    pen = pencereyi_ac(o, masa)
    ortak.bekle(masa, lambda: pen.locator(S['katalog_eklendi']).count() >= 2, ne='eklendi işareti / added mark')
    ilk_satir = pen.locator(f'{S["katalog_satir"]}[data-id="{secilen[0]}"]')
    if not ilk_satir.locator(S['katalog_sec']).is_disabled():
        raise SenaryoHatasi('eklenen kayıt yeniden seçilebiliyor / an added record can be selected again')
    ilk_satir.locator(S['katalog_yine']).click()
    ortak.bekle(masa, lambda: pen.locator(S['katalog_ekle']).inner_text() == ad('secilenleri_ekle', n=1), ne='yine de ekle seçimi / add anyway selection')
    # kutu kaldirilinca "yeniden eklenecek" kalkar, satir "eklendi" ve kapali kutuya doner
    ilk_satir.locator(S['katalog_sec']).uncheck()
    ortak.bekle(masa, lambda: ilk_satir.locator(S['katalog_eklendi']).inner_text() == ad('eklendi')
                and ilk_satir.locator(S['katalog_sec']).is_disabled()
                and pen.locator(S['katalog_ekle']).inner_text() == ad('secilenleri_ekle', n=0), ne='yine de ekle geri alındı / add anyway undone')
    ilk_satir.locator(S['katalog_yine']).click()
    ortak.bekle(masa, lambda: pen.locator(S['katalog_ekle']).inner_text() == ad('secilenleri_ekle', n=1), ne='yine de ekle yeniden / add anyway again')
    pen.locator(S['katalog_ekle']).click()
    pen.wait_for(state='detached')
    ortak.bekle(masa, lambda: sum(1 for u in turler(masa) if u['catalogId'] == secilen[0]) == 2, ne='yine de eklendi / added anyway')

    # 4. ikonun birlik satiri: Katalogdan sec
    masa.locator(sec('sekme', ad='layers')).click()
    masa.locator(S['oge_satiri'] + '[title$=": A Ordusu"]').click()
    masa.locator(S['ins_birlik_ekle']).wait_for()
    satir_once = masa.locator(S['ins_birlik_sayisi']).count()
    masa.locator(S['ins_birlik_ekle']).select_option('__katalog')
    pen = masa.locator(S['katalog_pencere'])
    pen.locator(S['katalog_satir']).first.wait_for()
    # 4a. tek secim: komitedeki kayit secilince dugme var olan turu kullanir; baska radyo secilip komitedeki kayitta
    # "Yine de ekle" denince yalniz o kayit secili kalir ve eklenen tur o kayittir (oteki degil)
    ekli = pen.locator(f'{S["katalog_satir"]}[data-id="{secilen[1]}"]')
    ekli.locator(S['katalog_sec']).check()
    ekle = pen.locator(S['katalog_ekle'])
    ortak.bekle(masa, lambda: ekle.inner_text() == ad('komitedeki_turu_kullan'), ne='komitedeki tür düğmesi / committee type button')
    serbest = pen.locator(f'{S["katalog_satir"]}:not(.added)').first
    serbest_id = serbest.get_attribute('data-id')
    serbest.locator(S['katalog_sec']).check()
    ortak.bekle(masa, lambda: ekle.inner_text() == ad('turu_ekle_kullan'), ne='türü ekle düğmesi / add type button')
    ekli.locator(S['katalog_yine']).click()
    sayac = pen.locator(S['katalog_sayac'])
    ortak.bekle(masa, lambda: sayac.inner_text().endswith(ad('katalog_sayac', n=0, k=1).split(' · ')[1])
                and ekle.inner_text() == ad('turu_ekle_kullan'), ne='tek seçim / single selection')
    secili = [x.get_attribute('data-id') for x in pen.locator(S['katalog_sec'] + ':checked').all()]
    if secili != [secilen[1]]:
        raise SenaryoHatasi(f'yine de ekle tek seçimde / add anyway in single mode: {secili}')
    ayni_once = sum(1 for u in turler(masa) if u['catalogId'] == secilen[1])
    ekle.click()
    pen.wait_for(state='detached')
    ortak.bekle(masa, lambda: sum(1 for u in turler(masa) if u['catalogId'] == secilen[1]) == ayni_once + 1, ne='seçili kayıt eklendi / selected record added')
    if any(u['catalogId'] == serbest_id for u in turler(masa)):
        raise SenaryoHatasi(f'seçili olmayan kayıt eklendi / an unselected record was added: {serbest_id}')
    ortak.bekle(masa, lambda: masa.locator(S['ins_birlik_sayisi']).count() == satir_once + 1, ne='birlik satırı açıldı / unit row opened')
    satir_once = masa.locator(S['ins_birlik_sayisi']).count()

    # 4b. yeni kayit: tur eklenir, satir o turle acilir
    masa.locator(S['ins_birlik_ekle']).select_option('__katalog')
    pen = masa.locator(S['katalog_pencere'])
    pen.locator(S['katalog_satir']).first.wait_for()
    pen.locator(S['katalog_kategori']).select_option('tank')
    pen.locator(S['katalog_blok'].format(deger='west')).check()
    pen.locator(S['katalog_ara']).fill('Leopard')
    ortak.bekle(masa, lambda: pen.locator(S['katalog_satir']).count() >= 1
                and all('Leopard' in a for a in pen.locator(S['katalog_ad']).all_inner_texts()), ne='Leopard süzgeci / Leopard filter')
    hedef = pen.locator(S['katalog_satir']).first.get_attribute('data-id')
    pen.locator(S['katalog_satir']).first.locator(S['katalog_sec']).check()
    pen.locator(S['katalog_ekle']).click()
    pen.wait_for(state='detached')
    ortak.bekle(masa, lambda: masa.locator(S['ins_birlik_sayisi']).count() == satir_once + 1, ne='birlik satırı açıldı / unit row opened')
    ok = masa.evaluate("""(hedef) => { const s = window.zorbyStore.raw;
      const it = s.items.find((i) => i.title === 'A Ordusu'); const u = s.unitTypes.find((x) => x.catalogId === hedef);
      return !!(it && u && it.forces.some((f) => f.typeId === u.id)); }""", hedef)
    if not ok:
        raise SenaryoHatasi('ikonda katalog türüyle satır yok / no row with the catalog type on the icon')

    # 4c. SPEC-v21: kamikaze IHA ve ucak gemisi katalogta; her biri Bati ve Dogu blokunda gorunur, iki bloktan birer
    # kayit tek istekte eklenir ve tur o kategoriyle gelir. Pencere suzgeci sonra eski haline doner (5. adim ona dayanir)
    savas_katalogu(masa)
    pen = pencereyi_ac(o, masa)
    kat_sec = pen.locator(S['katalog_kategori'])
    yil = pen.locator(S['katalog_yil'])
    ara = pen.locator(S['katalog_ara'])
    eski = dict(kategori=kat_sec.input_value(), yil=yil.input_value(), ara=ara.input_value(),
                blok=next(b for b in ('', 'west', 'east') if pen.locator(S['katalog_blok'].format(deger=b)).is_checked()))
    # pencere hatirlanan (eski) suzgecle acilir: suzgec geri donunce liste bu satirlara doner
    def satir_kimlikleri():
        return pen.locator(S['katalog_satir']).evaluate_all('(l) => l.map((e) => e.dataset.id)')
    ilk_liste = satir_kimlikleri()
    yil.fill('')
    yil.dispatch_event('change')
    ara.fill('')
    ara.dispatch_event('input')
    yeni_kayit = {}
    for kat, onek in (('loitering_munition', 'loitering-munition-'), ('carrier', 'carrier-')):
        if not pen.locator(f'{S["katalog_kategori"]} option[value="{kat}"]').count():
            raise SenaryoHatasi(f'kategori seçeneği yok / no category option: {kat}')
        kat_sec.select_option(kat)
        for blok in ('west', 'east'):
            pen.locator(S['katalog_blok'].format(deger=blok)).check()
            ortak.bekle(masa, lambda: pen.locator(S['katalog_satir']).count() >= 1
                        and all((x or '').startswith(onek) for x in pen.locator(S['katalog_satir']).evaluate_all('(l) => l.map((e) => e.dataset.id)')),
                        ne=f'{kat} {blok} süzgeci / filter')
            satir = pen.locator(f'{S["katalog_satir"]}:not(.added)').first
            yeni_kayit[satir.get_attribute('data-id')] = kat
            satir.locator(S['katalog_sec']).check()
    ekle = pen.locator(S['katalog_ekle'])
    ortak.bekle(masa, lambda: ekle.inner_text() == ad('secilenleri_ekle', n=4), ne='dört seçim / four selections')
    kat_sec.select_option(eski['kategori'])
    pen.locator(S['katalog_blok'].format(deger=eski['blok'])).check()
    yil.fill(eski['yil'])
    yil.dispatch_event('change')
    ara.fill(eski['ara'])
    ara.dispatch_event('input')
    # arama kutusu 120 ms gecikmeyle suzer: liste eski satirlara donmeden tiklanirsa yeniden cizim pencereyi kucultur,
    # dugme mousedown ile mouseup arasinda yer degistirir ve tik arka plana duser (Firefox tam kosuda gorulen kopma)
    ortak.bekle(masa, lambda: ekle.inner_text() == ad('secilenleri_ekle', n=4) and satir_kimlikleri() == ilk_liste,
                ne='süzgeç dönünce liste ve seçim korunur / list and selection kept after filter restore')
    once = len(turler(masa))
    ekle.click()
    pen.wait_for(state='detached')
    ortak.bekle(masa, lambda: len(turler(masa)) == once + 4, ne='kamikaze ve uçak gemisi eklendi / loitering munitions and carriers added')
    gelen = masa.evaluate("""(ids) => window.zorbyStore.raw.unitTypes.filter((u) => ids.includes(u.catalogId))
      .map((u) => [u.catalogId, u.category])""", list(yeni_kayit))
    if dict(gelen) != yeni_kayit or len(gelen) != 4:
        raise SenaryoHatasi(f'yeni kategori türleri / new category types: {gelen} != {yeni_kayit}')
    o.olc('v21_kategori_eklenen', len(gelen), birim='')

    # 5. tavan: bir turluk yer kalinca iki secim uyari verir
    kalan = 500 - len(turler(masa)) - 1
    o.hazirla('islemler', {'islemler': [{'kind': 'unitType:create', 'unitTypes': [{'name': f'Dolgu {i}', 'category': 'infantry'} for i in range(kalan)]}]})
    ortak.bekle(masa, lambda: len(turler(masa)) == 499, ne='499 tür / 499 types')
    savas_katalogu(masa)
    pen = pencereyi_ac(o, masa)
    pen.locator(S['katalog_ara']).fill('')
    pen.locator(S['katalog_ara']).dispatch_event('input')
    ortak.bekle(masa, lambda: pen.locator(S['katalog_satir']).count() > 10, ne='liste / list')
    serbest = pen.locator(f'{S["katalog_satir"]}:not(.added)')
    serbest.nth(0).locator(S['katalog_sec']).check()
    serbest.nth(1).locator(S['katalog_sec']).check()
    uyari = pen.locator(S['katalog_uyari'])
    ortak.bekle(masa, lambda: uyari.is_visible() and '500' in uyari.inner_text(), ne='tavan uyarısı / cap warning')
    if not pen.locator(S['katalog_ekle']).is_disabled():
        raise SenaryoHatasi('tavan aşılırken ekleme düğmesi açık / add button enabled over the cap')
    masa.keyboard.press('Escape')
    pen.wait_for(state='detached')

    r = denetim.gizli_tara(dk, delege, tuple(secilen) + (hedef,))
    if not denetim.gizli_yok_mu(r):
        raise SenaryoHatasi(f'katalog kimliği delegede / catalog id reached the delegate: {r}')

    # 6. telefon 375 px
    _, tel, _ = o.baglam('telefon-masa', kip='telefon', boyut=(375, 812))
    o.giris(tel, 'kriz_masasi')
    tel.locator(S['sol_panel_dugmesi']).tap()
    tel.locator(sec('sekme', ad='war')).tap()
    bolum = tel.locator(sec('savas_bolum', ad='catalog'))
    bolum.wait_for()
    if bolum.get_attribute('open') is None:
        bolum.locator('summary').tap()
    tel.locator(S['katalog_ac']).tap()
    pen = tel.locator(S['katalog_pencere'])
    pen.locator(S['katalog_satir']).first.wait_for()
    tasma = tel.evaluate(TASMA_JS, S['katalog_pencere'])
    o.olc('telefon_pencere_tasma', tasma, birim='px')
    if tasma != 0:
        raise SenaryoHatasi(f'telefonda pencere taşıyor / the window overflows on a phone: {tasma} px')
    if denetim.yatay_tasma(tel) > 0:
        raise SenaryoHatasi('telefonda yatay kaydırma / horizontal scroll on a phone')
    pen.locator(S['katalog_ara']).fill('Stinger')
    # arama gecikmeli suzer: liste Stinger'e inmeden dokunulursa satir ve dugme dokunus sirasinda yeniden cizilir
    ortak.bekle(tel, lambda: pen.locator(f'{S["katalog_satir"]}:not(.added)').count() >= 1
                and all('Stinger' in a for a in pen.locator(S['katalog_ad']).all_inner_texts()), ne='telefonda süzgeç / filter on a phone')
    bildirimleri_kapat(tel)  # altlik bildirimi dar ekranda satirin ustune biner
    pen.locator(f'{S["katalog_satir"]}:not(.added)').first.locator(S['katalog_sec']).tap()
    pen.locator(S['katalog_ekle']).tap()
    pen.wait_for(state='detached')
    ortak.bekle(tel, lambda: len(turler(tel)) == 500, ne='telefonda eklendi / added on a phone')

SENARYO = dict(ad='s20', baslik=('Hazır katalog', 'Ready catalog'), kos=kos)
