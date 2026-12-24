# Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; duman senaryosu s47: gercek ulkeler resmi verilerle (SPEC-v43 2, 4.2).
# Yari dolu eski komite: Lubnan'in elle girilmis birkac alani var, Suriye hazir tiple kurulmus. Veri Dunya Bankasi'nindir (CC BY 4.0, pakete
# gomulu). Masa, Turkiye'nin girisi, 375 px telefonda masa ve Ingilizce masa. Olcut:
#  - veri dosyasi ulke penceresi acilana kadar inmez; "Ülkeleri kur"da verisi olan ulke gercek veriyle secili, nufusu ve GSYIH'si yazili;
#    Tayvan'da secenek yok ve nedeni yazar; tek islem, tek geri al
#  - SPEC-v46 K4: hazir secim "Yalnız kasa ve bütçe" (kasa "oyun değeri" yazar), "Boş kalsın" durur; Y6: adi tutan bagsiz tarafa ve bos kasaya
#    masada tek dokunusluk oneri (tek geri al), delege bos kasada kadrani, her ay geleni, gideni, kalani ve "Ben kimim"de ulkesini gorur
#  - Durum: kadranda yil, "Neden?" basinda "Başlangıç: ... Dünya Bankası, 2025"; bos Kasa "Resmi değeri yok" der, tek dokunusla dolar ya da
#    elle girilir; "Boş alanları oyun değeriyle doldur (n)"; "Tüm veriler"de kaynak notu; "Kaynaklar" sayfasi
#  - eski kart "Gerçek verilere geçir" ile onaydan sonra gecer; toplu pencerede secilerek; tek geri al
#  - tek ulke kurulumunda ilk ve secili kart "Gerçek veri"; bos alan anahtari; oyun tarihi 1973 iken hazir tip secili ve not var
#  - delege yili ve baslangic satirini gorur, hicbir doldurma ya da gecis dugmesi gormez
#  - 375 px: kurulum, toplu pencere, Durum, gecis ve Kaynaklar tasmaz, hedefler en az 44 px
import ortak
from ortak import SenaryoHatasi
from senaryolar.s39_kurborc import telefon_denetimi, kart, duz, ALAN, PENCERE, NEDEN
from senaryolar.s45_ulkekur import COK, KARTLAR_JS, dunya, ac

SIFRE = 'Duman-47-Deneme'
ULKE_KART = '.wld-card[data-owner="{}"]'


def kur(o):
    o.hazirla('islemler', {'islemler': [
        *[{'kind': 'party:create', 'name': ad, 'color': renk, 'account': {'username': giris, 'password': SIFRE} if giris else None, 'faction': {}}
          for ad, renk, giris in (('Türkiye', '#2563eb', 'turkiye47'), ('Çin', '#7c2d12', ''), ('Tayvan', '#14b8a6', ''))],
        {'kind': 'session:update', 'patch': {'settings': {'gameDate': '2026-03-01'}}},
        {'kind': 'gov:update', 'id': 'LBN', 'patch': {'currency': 'LBP', 'econ': {'gdp': 1.2e12, 'population': 4000000, 'budget': 5e10}, 'welfare': {'stability': 'low'}}},
        {'kind': 'gov:setup', 'list': [{'id': 'SYR', 'kind': 'fragile', 'size': 's'}]},
    ]})


def metin(yer):
    return duz(yer.inner_text())


def iste(kosul, tr, en):
    if not kosul:
        raise SenaryoHatasi(f'{tr} / {en}')


def masa_akisi(o):
    _, masa, _ = o.baglam('masa', boyut=(1366, 900))
    inen = []
    masa.on('request', lambda r: inen.append(r.url) if r.url.endswith('ulke-verisi.json') else None)
    o.giris(masa, 'kriz_masasi')
    dunya(masa)
    masa.locator(ALAN.format('world.many')).wait_for()
    iste(not inen, 'resmi veri ilk girişte indi', 'the official data was downloaded at sign-in')

    # 1. toplu pencere
    masa.locator(ALAN.format('world.many')).click()
    p = masa.locator(COK)
    p.wait_for()
    for u in ('TUR', 'CHN', 'TWN'):
        p.locator(f'[data-many="{u}"]').wait_for()
    iste(len(inen) == 1, f'veri {len(inen)} kez indi', 'the data was not downloaded once')
    tr, tw = metin(p.locator('[data-many="TUR"]')), metin(p.locator('[data-many="TWN"]'))
    iste('Gerçek veri' in tr and '85,9 Mn kişi' in tr and '$1,6 Tn' in tr, f'Türkiye karosu: {tr}', 'the tile of Türkiye')
    iste('Orta gelirli' in tw and 'resmi veri yok' in tw, f'Tayvan karosu: {tw}', 'the tile of Taiwan')
    # kisa adli taraf da kendiliginden secilir: haritadaki adlar "Çin Halk Cumhuriyeti" ve "Çin Cumhuriyeti"
    for u, ad in (('CHN', 'Çin'), ('TWN', 'Tayvan')):
        iste(metin(p.locator(ALAN.format(f'many.party.{u}'))).strip() == ad, f'{u} karosunda taraf', f'the party on the tile of {u}')
    o.ekran(masa, '01-toplu')
    p.locator(ALAN.format('gov.sources')).click()
    kay = masa.locator(NEDEN + ' .gov-sources')
    kay.wait_for()
    iste('215 ülke' in metin(kay) or '217 ülke' in metin(kay), 'göstergelerin ülke sayısı', 'the number of countries per indicator')
    o.ekran(masa, '01b-gostergeler')
    masa.keyboard.press('Escape')
    kay.wait_for(state='detached')
    p.locator(ALAN.format('many.all.kind.rich')).click()
    iste('Zengin' in metin(p.locator('[data-many="TUR"]')), 'hepsine uygula: zengin', 'apply to all: rich')
    p.locator(ALAN.format('many.all.kind.real')).click()
    iste('Gerçek veri' in metin(p.locator('[data-many="TUR"]')) and 'Zengin' in metin(p.locator('[data-many="TWN"]')), 'hepsine uygula: gerçek veri', 'apply to all: real data')
    once = masa.evaluate(KARTLAR_JS)
    iste(p.locator(ALAN.format('many.fill.cash')).get_attribute('aria-pressed') == 'true', 'hazır seçim yalnız kasa ve bütçe değil', 'treasury and budget only is not preselected')
    p.locator(ALAN.format('many.ok')).click()
    p.wait_for(state='detached')
    ortak.bekle(masa, lambda: (kart(masa, 'TUR') or {}).get('real') and (kart(masa, 'CHN') or {}).get('real'), ne='gerçek veriyle kuruldu / set up with real data')
    c = kart(masa, 'CHN')
    iste(kart(masa, 'TUR')['real'].get('fill') == ['econ.budget'] and sorted(c['real']['fill']) == ['baseExpense', 'baseIncome', 'econ.budget'] and 'minWage' not in c['econ'], 'yalnız kasa ve bütçe dolmadı', 'not only the treasury and budget were filled')
    o.ekran(masa, '01c-kuruldu')
    masa.keyboard.press('Control+z')
    ortak.bekle(masa, lambda: masa.evaluate(KARTLAR_JS) == once, ne='tek geri al / one undo')
    masa.locator(ALAN.format('world.many')).click()
    p.wait_for()
    p.locator(ALAN.format('many.fill.empty')).click()
    p.locator(ALAN.format('many.ok')).click()
    p.wait_for(state='detached')
    ortak.bekle(masa, lambda: (kart(masa, 'TUR') or {}).get('real') and (kart(masa, 'CHN') or {}).get('real'), ne='boş kasayla kuruldu / set up with an empty treasury')
    iste(not (kart(masa, 'TWN') or {}).get('real') and 'budget' not in kart(masa, 'TUR')['econ'], 'Tayvan ya da boş kasa', 'Taiwan or the empty treasury')
    masa.keyboard.press('Control+z')
    ortak.bekle(masa, lambda: masa.evaluate(KARTLAR_JS) == once, ne='tek geri al / one undo')
    masa.keyboard.press('Control+y')
    ortak.bekle(masa, lambda: kart(masa, 'TUR'), ne='yinele / redo')
    masa.locator(ULKE_KART.format('TUR')).wait_for()
    iste('Kasa: resmi değeri yok' in metin(masa.locator(ULKE_KART.format('TUR'))), 'Dünya listesinde boş kasa', 'the empty treasury in the World list')
    o.ekran(masa, '02-dunya')

    # 2. Durum: yil, Neden?, bos Kasa
    pen = ac(masa)
    pen.locator('[data-stat="inflation"] .gov-src').wait_for()
    iste(metin(pen.locator('[data-stat="inflation"] .gov-src')) == '2025', 'kadranda yıl yok', 'no year on the dial')
    bos = pen.locator('[data-stat="budget"]')
    iste('Resmi değeri yok' in metin(bos), f'boş kasa kadranı: {metin(bos)}', 'the empty treasury dial')
    o.ekran(masa, '03-durum')
    pen.locator(ALAN.format('gov.why.econ.inflation')).first.click()
    bas = masa.locator(NEDEN + ' [data-line="start"]')
    bas.wait_for()
    iste(metin(bas) == 'Başlangıç: %34,9 · Dünya Bankası, 2025', f'başlangıç satırı: {metin(bas)}', 'the start line')
    o.ekran(masa, '04-neden')
    masa.keyboard.press('Escape')
    pen.locator(ALAN.format('gov.real.one.econ.budget')).click()
    ortak.bekle(masa, lambda: kart(masa)['econ'].get('budget') and kart(masa)['real'].get('fill') == ['econ.budget'], ne='kasa oyun değeri / treasury game value')
    ortak.bekle(masa, lambda: 'oyun değeri' in metin(bos), ne='oyun değeri yazar / says game value')
    masa.keyboard.press('Control+z')
    ortak.bekle(masa, lambda: 'budget' not in kart(masa)['econ'] and 'Resmi değeri yok' in metin(bos), ne='geri al / undo')
    pen.locator(ALAN.format('gov.edit.econ.budget')).click()
    kutu = pen.locator(ALAN.format('gov.exact.econ.budget'))
    kutu.fill('900 Mr')
    o.ekran(masa, '05-elle')
    kutu.press('Enter')
    ortak.bekle(masa, lambda: kart(masa)['econ'].get('budget') == 9e11 and not kart(masa)['real'].get('fill'), ne='elle girilen kasa / entered treasury')
    masa.keyboard.press('Control+z')
    ortak.bekle(masa, lambda: 'budget' not in kart(masa)['econ'], ne='geri al / undo')

    # 3. butun bos alanlar, kaynak notlari, Kaynaklar
    doldur = pen.locator(ALAN.format('gov.real.fill'))
    iste('(' in metin(doldur), 'boş alan sayısı yok', 'no count of empty fields')
    doldur.click()
    ortak.bekle(masa, lambda: len(kart(masa)['real'].get('fill') or []) > 10 and kart(masa)['econ'].get('budget'), ne='boş alanlar doldu / empty fields filled')
    doldur.wait_for(state='detached')
    o.ekran(masa, '06-dolu')
    masa.keyboard.press('Control+z')
    ortak.bekle(masa, lambda: 'budget' not in kart(masa)['econ'], ne='geri al / undo')
    pen.locator(ALAN.format('gov.tab.welfare')).click()
    notu = pen.locator('[data-src="welfare.stability"]')
    notu.wait_for()
    iste('Başlangıç: Orta · Dünya Bankası puanı 50/100, 2025' == metin(notu), f'Tüm veriler notu: {metin(notu)}', 'the note in All data')
    o.ekran(masa, '07-toplum')
    pen.locator(ALAN.format('gov.tab.econ')).click()
    iste(metin(pen.locator('[data-src="econ.budget"]')) == 'Resmi değeri yok', 'boş alan notu', 'the note of an empty field')
    o.ekran(masa, '08-ekonomi')
    pen.locator(ALAN.format('gov.tab.summary')).click()
    pen.locator(ALAN.format('gov.sources')).click()
    kay = masa.locator(NEDEN + ' .gov-sources')
    kay.wait_for()
    for parca in ('CC BY 4.0', 'çevrildi ve yuvarlandı', 'Toplam nüfus', '85,9 Mn', '17/12/2026'):
        iste(parca in metin(kay), f'Kaynaklar sayfasında yok: {parca}', 'missing on the Sources page')
    o.ekran(masa, '09-kaynaklar')
    masa.keyboard.press('Escape')
    masa.keyboard.press('Escape')
    pen.wait_for(state='detached')

    # 4. yari dolu eski kart: gecis penceresi, onay, geri al
    pen = ac(masa, 'LBN')
    pen.locator(ALAN.format('gov.real.switch')).wait_for()
    o.ekran(masa, '10-eski-kart')
    eski = kart(masa, 'LBN')
    pen.locator(ALAN.format('gov.real.switch')).click()
    g = masa.locator('.gov-real-switch')
    g.locator('[data-line="econ.gdp"]').wait_for()
    o.ekran(masa, '11-gecis')
    g.locator(ALAN.format('real.ok')).click()
    g.wait_for(state='detached')
    ortak.bekle(masa, lambda: (kart(masa, 'LBN') or {}).get('real'), ne='Lübnan gerçek veride / Lebanon on real data')
    iste(kart(masa, 'LBN')['econ']['budget'] == eski['econ']['budget'] and kart(masa, 'LBN')['econ']['population'] > 5e6, 'kasa değişti ya da nüfus değişmedi', 'treasury changed or population did not')
    o.ekran(masa, '12-gecti')
    masa.keyboard.press('Control+z')
    ortak.bekle(masa, lambda: not kart(masa, 'LBN').get('real') and kart(masa, 'LBN')['econ'] == eski['econ'], ne='geri al / undo')
    masa.keyboard.press('Escape')
    pen.wait_for(state='detached')
    masa.locator(ALAN.format('world.many')).click()
    p.locator(ALAN.format('gov.real.switch')).click()
    g.locator(ALAN.format('real.pick.LBN')).click()
    iste('1 ülkeyi geçir' in metin(g.locator(ALAN.format('real.ok'))), 'seçilen ülke sayısı', 'the number of chosen countries')
    o.ekran(masa, '13-toplu-gecis')
    g.locator(ALAN.format('real.ok')).click()
    ortak.bekle(masa, lambda: kart(masa, 'SYR').get('real') and not kart(masa, 'LBN').get('real'), ne='yalnız Suriye geçti / only Syria switched')
    ortak.bekle(masa, lambda: 'Suriye' in metin(p.locator('.gov-many-have')), ne='toplu pencere açık / the window is still open')
    masa.keyboard.press('Escape')
    p.wait_for(state='detached')

    # 5. tek ulke kurulumu
    pen = ac(masa, 'DEU')
    gercek = pen.locator(ALAN.format('gov.profile.real'))
    gercek.wait_for()
    iste(gercek.get_attribute('aria-pressed') == 'true' and not pen.locator(ALAN.format('gov.setup.size.m')).count(), 'Gerçek veri seçili gelmedi', 'Real data is not preselected')
    iste('oyun değeri' in metin(pen.locator('[data-real="econ.budget"]')), 'kurulumda kasa oyun değeri', 'the treasury game value at set-up')
    pen.locator(ALAN.format('gov.setup.fill.empty')).click()
    ortak.bekle(masa, lambda: 'Resmi değeri yok' in metin(pen.locator('[data-real="econ.budget"]')), ne='boş kasa önizlemesi / empty treasury preview')
    o.ekran(masa, '14-kurulum')
    pen.locator(ALAN.format('gov.setup.fill.game')).click()
    ortak.bekle(masa, lambda: 'oyun değeri' in metin(pen.locator('[data-real="econ.budget"]')), ne='önizleme doldu / the preview is filled')
    pen.locator('[data-real="econ.budget"]').scroll_into_view_if_needed()
    o.ekran(masa, '15-kurulum-dolu')
    pen.locator(ALAN.format('gov.setup.done')).click()
    ortak.bekle(masa, lambda: (kart(masa, 'DEU') or {}).get('econ', {}).get('budget') and kart(masa, 'DEU')['real']['fill'], ne='Almanya dolu kuruldu / Germany is set up filled')
    masa.keyboard.press('Escape')
    pen.wait_for(state='detached')
    # istikrar puani olmayan yer: kadranda derece secilir
    o.hazirla('islemler', {'islemler': [{'kind': 'gov:setup', 'list': [{'id': 'CUW', 'kind': 'real'}]}]})
    ortak.bekle(masa, lambda: kart(masa, 'CUW'), ne='Curaçao')
    pen = ac(masa, 'CUW')
    pen.locator(ALAN.format('gov.edit.welfare.stability')).click()
    pen.locator(ALAN.format('gov.welfare.stability.low')).wait_for()
    o.ekran(masa, '15b-derece')
    pen.locator(ALAN.format('gov.welfare.stability.low')).click()
    ortak.bekle(masa, lambda: (kart(masa, 'CUW').get('welfare') or {}).get('stability') == 'low' and not pen.locator('[data-stat="stability"][data-empty]').count(), ne='derece seçildi / level picked')
    masa.keyboard.press('Escape')
    pen.wait_for(state='detached')
    pen = ac(masa, 'TWN')
    pen.locator('.gov-dials').wait_for()
    iste(not pen.locator('[data-part="real"], .gov-src, .gov-src-note, [data-empty]').count(), 'verisi olmayan ülkede kaynak izi', 'source marks on a country without data')
    masa.keyboard.press('Escape')
    pen.wait_for(state='detached')
    pen = ac(masa, 'VAT')
    pen.locator('[data-part="real-note"]').wait_for()
    iste('resmi veri yok' in metin(pen.locator('[data-part="real-note"]')) and not pen.locator(ALAN.format('gov.profile.real')).count(), 'verisi olmayan ülke', 'a country without data')
    o.ekran(masa, '16-verisiz')
    masa.keyboard.press('Escape')


def oneri_akisi(o):
    """Masanin iki onerisi: adi tutan bagsiz taraf ulkesine baglanir, bos kasa dolar; ikisi de tek geri al. Once delege neyi goremedigini okur."""
    o.hazirla('islemler', {'islemler': [{'kind': 'gov:player', 'id': 'TUR', 'party': None}]})
    _, d, _ = o.baglam('delege-bagsiz', kip='delege', tema='light')
    o.giris_ham(d, 'turkiye47', SIFRE)
    benkim(d, 'Bir ülkeye bağlı değilsiniz')
    o.ekran(d, '17-bagsiz-delege')
    d.keyboard.press('Escape')
    _, masa, _ = o.baglam('masa-oneri', boyut=(1366, 900))
    o.giris(masa, 'kriz_masasi')
    masa.locator('#left-tabs [data-tab="updates"]').click()
    bagla = masa.locator(ALAN.format('ask.updates.players'))
    bagla.wait_for()
    doldur = masa.locator(ALAN.format('ask.updates.money'))
    doldur.wait_for()
    o.ekran(masa, '18-oneriler')
    masa.locator('#left-tabs [data-tab="profiles"]').click()
    masa.locator(ALAN.format('ask.parties.players')).wait_for()
    o.ekran(masa, '18b-taraflar')
    # klavyeyle basinca oneri kalkar, odak kaybolmaz: panelin basindaki dugmeye gecer
    masa.locator(ALAN.format('ask.parties.players')).press('Enter')
    ortak.bekle(masa, lambda: masa.locator(ALAN.format('ask.parties.players')).count() == 0 and masa.evaluate("() => !!document.activeElement.closest('#panel-profiles')"), ne='öneriden sonra odak panelde / focus stays in the panel after the suggestion')
    ortak.bekle(masa, lambda: (kart(masa, 'TUR') or {}).get('delegation') and not masa.locator('[data-field$=".players"]').count(), ne='taraf ülkesine bağlandı / the party is linked')
    masa.keyboard.press('Control+z')
    ortak.bekle(masa, lambda: not (kart(masa, 'TUR') or {}).get('delegation') and masa.locator(ALAN.format('ask.parties.players')).count() == 1, ne='geri al / undo')
    masa.keyboard.press('Control+y')
    ortak.bekle(masa, lambda: (kart(masa, 'TUR') or {}).get('delegation'), ne='yinele / redo')
    benkim(d, 'Türkiye')
    o.ekran(d, '19-bagli-delege')
    d.keyboard.press('Escape')
    pen = ac(d)
    ortak.bekle(d, lambda: 'Kriz Masası henüz girmedi' in metin(pen.locator('[data-stat="budget"]')), ne='delegede boş kasa kadranı / the empty treasury dial')
    ortak.bekle(d, lambda: pen.locator('[data-sum]').count() == 3, ne='delegede gelen, giden, kalan / income, spending and the rest for the delegate')
    o.ekran(d, '19b-bos-kasa')
    masa.locator('#left-tabs [data-tab="updates"]').click()
    doldur.click()
    ortak.bekle(masa, lambda: kart(masa)['econ'].get('budget') and kart(masa, 'CHN').get('baseIncome') and not doldur.count(), ne='kasa ve bütçe doldu / treasury and budget filled')
    ortak.bekle(d, lambda: '₺' in metin(pen.locator('[data-stat="budget"] .gov-dial-val')), ne='delege kasayı gördü / the delegate sees the treasury')
    o.ekran(d, '19c-kasa')
    masa.keyboard.press('Control+z')
    ortak.bekle(masa, lambda: 'budget' not in kart(masa)['econ'], ne='geri al / undo')


def benkim(p, parca):
    p.locator('.user-btn').click()
    p.get_by_role('menuitem', name='Ben kimim, ne görüyorum?').click()
    k = p.locator('.whoami')
    k.wait_for()
    iste(parca in metin(k), f'Ben kimim: {metin(k)}', 'Who am I')


def delege_akisi(o):
    _, d, _ = o.baglam('delege', kip='delege', tema='light')
    o.giris_ham(d, 'turkiye47', SIFRE)
    pen = ac(d)
    pen.locator('[data-stat="inflation"] .gov-src').wait_for()
    pen.locator(ALAN.format('gov.sources')).wait_for()
    o.ekran(d, '20-delege')
    iste(not pen.locator('[data-field^="gov.real."], [data-empty]').count(), 'delegede doldurma ya da geçiş düğmesi', 'a fill or switch button for a delegate')
    pen.locator(ALAN.format('gov.why.econ.inflation')).first.click()
    d.locator(NEDEN + ' [data-line="start"]').wait_for()


def telefon_akisi(o):
    _, tel, _ = o.baglam('telefon-masa', kip='telefon', tema='light', boyut=(375, 812))
    o.giris(tel, 'kriz_masasi')
    pen = ac(tel, 'CHN', dokun=True)
    pen.locator('[data-stat="budget"][data-empty]').wait_for()
    telefon_denetimi(tel, PENCERE, 'Durum')
    o.ekran(tel, '30-telefon-durum')
    pen.locator('[data-part="real"]').scroll_into_view_if_needed()
    o.ekran(tel, '31-telefon-serit')
    pen.locator(ALAN.format('gov.edit.econ.budget')).tap()
    pen.locator(ALAN.format('gov.exact.econ.budget')).wait_for()
    telefon_denetimi(tel, PENCERE, 'elle giriş')
    o.ekran(tel, '32-telefon-elle')
    tel.keyboard.press('Escape')
    pen.locator(ALAN.format('gov.sources')).tap()
    tel.locator(NEDEN + ' .gov-sources').wait_for()
    telefon_denetimi(tel, NEDEN, 'Kaynaklar')
    o.ekran(tel, '33-telefon-kaynaklar')
    tel.keyboard.press('Escape')
    tel.keyboard.press('Escape')
    pen.wait_for(state='detached')
    pen = ac(tel, 'LBN', dokun=True)
    pen.locator(ALAN.format('gov.real.switch')).tap()
    tel.locator('.gov-real-switch').wait_for()
    telefon_denetimi(tel, NEDEN, 'geçiş')
    o.ekran(tel, '34-telefon-gecis')
    tel.keyboard.press('Escape')
    tel.keyboard.press('Escape')
    pen.wait_for(state='detached')
    pen = ac(tel, 'FRA', dokun=True)
    pen.locator(ALAN.format('gov.profile.real')).wait_for()
    telefon_denetimi(tel, PENCERE, 'kurulum')
    pen.locator(ALAN.format('gov.profile.real')).scroll_into_view_if_needed()
    o.ekran(tel, '35-telefon-kurulum')
    pen.locator('[data-real="econ.budget"]').scroll_into_view_if_needed()
    o.ekran(tel, '36-telefon-acilis')
    pen.locator(ALAN.format('gov.many')).scroll_into_view_if_needed()
    pen.locator(ALAN.format('gov.many')).tap()
    tel.locator(COK + ' [data-many="FRA"]').wait_for()
    telefon_denetimi(tel, COK, 'toplu pencere')
    o.ekran(tel, '37-telefon-toplu')


def eski_tarih(o):
    """Oyun tarihi 1973: hazir tip secili, not var, gercek veri yine secilebilir. Ingilizce."""
    o.hazirla('islemler', {'islemler': [{'kind': 'session:update', 'patch': {'settings': {'gameDate': '1973-10-06'}}}]})
    _, en, _ = o.baglam('masa-en', dil='en', tema='light', boyut=(1366, 900))
    o.giris(en, 'kriz_masasi')
    pen = ac(en, 'ITA')
    pen.locator(ALAN.format('gov.profile.real')).wait_for()
    iste(pen.locator(ALAN.format('gov.profile.middle')).get_attribute('aria-pressed') == 'true' and 'from 2025' in metin(pen.locator('[data-part="real-note"]')), 'eski tarihte hazır tip', 'the ready type at an old date')
    o.ekran(en, '40-en-eski-tarih')
    pen.locator(ALAN.format('gov.profile.real')).click()
    pen.locator('[data-real="econ.gdp"]').wait_for()
    o.ekran(en, '41-en-gercek')
    yazi = metin(pen)
    pen.locator(ALAN.format('gov.many')).click()
    p = en.locator(COK)
    p.locator('[data-many="ITA"]').wait_for()
    iste('Middle income' in metin(p.locator('[data-many="ITA"]')), 'eski tarihte toplu pencere', 'the window at an old date')
    o.ekran(en, '42-en-toplu')
    yazi += metin(p)
    for kalinti in ('Gerçek', 'Resmi', 'kişi', 'Boş', 'Kaynak', 'Hazır'):
        iste(kalinti not in yazi, f'İngilizce ekranda Türkçe metin: {kalinti}', 'Turkish text on the English screen')


def kos(o):
    o.ek_sifreler.append(SIFRE)
    kur(o)
    masa_akisi(o)
    oneri_akisi(o)
    delege_akisi(o)
    telefon_akisi(o)
    eski_tarih(o)


SENARYO = dict(ad='s47', baslik=('Gerçek ülkeler resmi verilerle', 'Real countries with official data'), kos=kos)
