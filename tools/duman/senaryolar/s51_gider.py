# Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; duman senaryosu s51: birligin gideri ve odeyen ulke (SPEC-v46 1).
# Yari dolu eski komite: Lubnan'in elle girilmis uc alani var, bagli ekonomisi kapali; Kuzey Kore'nin GSYIH'si yok; Turkiye ve Suriye gercek
# veriyle. Masa, Turkiye'nin girisi, 375 px telefonda masa ve Ingilizce masa. Butun rakamlar oyun verisidir. Olcut:
#  - yeni taraf penceresinde "Ülkesi": ad Lubnan'i bulur, "Ülkesi yok" milisi ulkesiz acar
#  - birlik panelinde besinci sayi "aylık gider" ve "Türkiye öder (tarafının ülkesi)"; Degistir: ulkelerin altinda tutarlari, tek tik, tek Ctrl+Z
#  - odeyen degisince iki ulkenin Ordu satiri degisir; milisin gideri yok; kapali ve GSYIH'siz ulkede nedeni yazar
#  - ulke penceresinde ordunun dokumu yalniz masada; delegede toplam satiri var, dokum ve odeyen yok
#  - birlik "Tesis olarak da işle" ile gelirsiz tesis olur; takviye bedeli ve aylik artisi, katalog satiri ve "Kaç tane?" birim gideri yazar
#  - GSYIH'siz ulkenin geliri girilince gider ilk ay basinda "oyun hesabı" diye yazilir (SPEC-v49)
#  - 375 px: panel, odeyen ve taraf pencereleri tasmaz, hedefler en az 44 px
import ortak
from ortak import SenaryoHatasi
from secici import sec
from senaryolar.s39_kurborc import telefon_denetimi, duz, ALAN, PENCERE
from senaryolar.s45_ulkekur import ac
from senaryolar.s46_ilkbirlik import IKON

SIFRE = 'Duman-51-Deneme'
SEC_OGE = "(id) => window.zorbyStore.select({ kind: 'item', id })"
OGE = "(id) => JSON.parse(JSON.stringify(window.zorbyStore.raw.items.find((i) => i.id === id) || null))"
PANEL = '#inspector '
GIDER = PANEL + '[data-field="cost"] dd'
ODEYEN = PANEL + '.zm-unit-head .ac-payer'
SECIM = '#modal-root .modal:has(.ac-pick)'
TARAF = '#modal-root .modal:has(.party-form)'


def iste(kosul, tr, en):
    if not kosul:
        raise SenaryoHatasi(f'{tr} / {en}')


def metin(yer):
    return duz(yer.inner_text())


def kur(o):
    tr, sy, lb, kp, kat = o.hazirla('islemler', {'islemler': [
        {'kind': 'party:create', 'name': 'Türkiye', 'color': '#2563eb', 'account': {'username': 'turkiye51', 'password': SIFRE}, 'faction': {}},
        {'kind': 'party:create', 'name': 'Suriye', 'color': '#16a34a', 'faction': {}},
        {'kind': 'party:create', 'name': 'Sahil Gücü', 'color': '#7c2d12', 'faction': {'country': 'LBN'}},
        {'kind': 'party:create', 'name': 'Kuzey Gücü', 'color': '#6b21a8', 'faction': {'country': 'PRK'}},
        {'kind': 'layer:create', 'layer': {'name': 'Cephe 51', 'visibility': {'mode': 'public'}}},
    ]})
    o.hazirla('islemler', {'islemler': [
        {'kind': 'session:update', 'patch': {'settings': {'gameDate': '2026-01-15'}}},
        {'kind': 'gov:setup', 'list': [{'id': 'TUR', 'kind': 'real', 'fill': ['econ.budget', 'baseIncome', 'baseExpense'], 'party': tr['faction']['id']}, {'id': 'SYR', 'kind': 'real'}, {'id': 'PRK', 'kind': 'real'}]},
        {'kind': 'gov:update', 'id': 'LBN', 'patch': {'currency': 'LBP', 'econ': {'gdp': 1.2e12, 'budget': 1e10}, 'baseIncome': 9e9, 'baseExpense': 2.4e10}},
    ]})

    def birlik(baslik, taraf, ad, tur, adet, yer):
        return {'kind': 'item:create', 'unitType': {'name': ad, 'nameEn': ad, 'category': tur}, 'count': adet, 'item': {'type': 'marker', 'layerId': kat['layer']['id'], 'title': baslik,
                'icon': {'key': 'zm:armor' if tur == 'tank' else 'zm:fighter' if tur == 'fighter' else 'zm:infantry'}, 'factionId': taraf['faction']['id'], 'geometry': {'type': 'Point', 'coordinates': yer}}}
    son = o.hazirla('islemler', {'islemler': [
        birlik('1. Zırhlı Tugay', tr, 'Tank 51', 'tank', 400, [35.0, 38.9]), birlik('3. Ana Üs', tr, 'Uçak 51', 'fighter', 200, [36.0, 39.4]),
        birlik('Kolordu', tr, 'Piyade 51', 'infantry', 60000, [33.0, 39.4]), birlik('Halep Tümeni', sy, 'Eski tank 51', 'tank', 900, [37.1, 36.2]),
        birlik('Sahil Birliği', lb, 'Muhafız 51', 'infantry', 5000, [35.6, 33.9]), birlik('Kuzey Tümeni', kp, 'Kuzey tankı 51', 'tank', 300, [127.0, 40.0]),
    ]})
    return {k: x['item']['id'] for k, x in zip(('tank', 'ucak', 'piyade', 'suriye', 'lubnan', 'kore'), son)}


def ordu(sayfa, ulke):
    pen = ac(sayfa, ulke)
    satir = pen.locator('.gov-net-item[data-part="army"]')
    pen.locator('.gov-net').first.wait_for()
    deger = metin(satir) if satir.count() else ''
    return pen, deger


def kapat(sayfa, pen):
    sayfa.keyboard.press('Escape')
    pen.wait_for(state='detached')


def odeyen_sec(sayfa, alan, dokun=False):
    d = sayfa.locator(ODEYEN + ' ' + ALAN.format('payer.change'))
    d.tap() if dokun else d.click()
    p = sayfa.locator(SECIM)
    p.wait_for()
    b = p.locator(ALAN.format(alan))
    b.tap() if dokun else b.click()
    p.wait_for(state='detached')


def masa_akisi(o, id_):
    _, masa, _ = o.baglam('masa', boyut=(1366, 900))
    o.giris(masa, 'kriz_masasi')

    # 1. yeni taraf: ulkesi
    masa.locator(sec('sekme', ad='profiles')).click()
    masa.evaluate("() => import('/js/panels/party-dialog.js').then((m) => { m.openPartyDialog(); })")
    p = masa.locator(TARAF)
    p.wait_for()
    p.locator(ALAN.format('np.country') + ' optgroup').first.wait_for(state='attached')
    p.locator(ALAN.format('np.name')).fill('Lübnan')
    ortak.bekle(masa, lambda: 'Lübnan' in metin(p.locator('.party-ctry .hint')), ne='ülke adından bulundu / the country was found by name')
    o.ekran(masa, '01-yeni-taraf')
    p.locator(ALAN.format('np.name')).fill('Dağ Milisi')
    p.locator(ALAN.format('np.country')).select_option('-')
    iste('hiçbir ülkeye' in metin(p.locator('.party-ctry .hint')), 'ülkesiz tarafın notu', 'the note of a party without a country')
    p.locator('.modal-foot .btn', has_text='Ekle ve bitir').click()
    ortak.bekle(masa, lambda: masa.evaluate("() => (window.zorbyStore.raw.factions.find((f) => f.name === 'Dağ Milisi') || {}).country") == '-', ne='milis ülkesiz açıldı / the militia has no country')
    karti = masa.locator('#modal-root .modal', has_text='Giriş kartı')
    karti.wait_for()
    karti.get_by_role('button', name='Kapat').last.click()
    karti.wait_for(state='detached')

    # 2. birlik paneli
    masa.evaluate(SEC_OGE, id_['tank'])
    masa.locator(ODEYEN).wait_for()
    ortak.bekle(masa, lambda: '₺' in metin(masa.locator(GIDER)), ne='aylık gider / the monthly cost')
    iste(metin(masa.locator(ODEYEN)).startswith('Türkiye öder (tarafının ülkesi)'), f'ödeyen: {metin(masa.locator(ODEYEN))}', 'the payer')
    ilk = metin(masa.locator(GIDER))
    o.ekran(masa, '02-panel')
    pen, once = ordu(masa, 'TUR')
    iste('Ordu' in once and '-₺' in once, f'Ordu satırı: {once}', 'the army line')
    dokum = pen.locator('.ac-army')
    dokum.wait_for()
    dokum.locator('summary').click()
    iste(dokum.locator('.ac-row').count() == 3, 'üç türlük döküm', 'a breakdown of three types')
    iste(not dokum.locator('.ac-held').count(), 'yeni kartta bütçede sayılan pay', 'a share in the budget on a new card')
    iste('Resmi gider savunmayı zaten içeriyor' in metin(pen.locator('.gov-net').first), 'savunmanın bütçede olduğu yazmıyor', 'the note that defence is in the budget')
    dokum.scroll_into_view_if_needed()
    o.ekran(masa, '03-dokum')
    kapat(masa, pen)

    # 3. odeyeni degistir: Suriye, kimse, geri al
    masa.evaluate(SEC_OGE, id_['tank'])
    masa.locator(ODEYEN + ' ' + ALAN.format('payer.change')).click()
    p = masa.locator(SECIM)
    p.wait_for()
    iste('ayda ₺' in metin(p.locator(ALAN.format('payer.auto'))), f"tarafının ülkesi: {metin(p.locator(ALAN.format('payer.auto')))}", 'the country of its party')
    iste('ayda' in metin(p.locator(ALAN.format('payer.SYR'))), 'Suriye karosunda tutar yok', 'no amount on the tile of Syria')
    o.ekran(masa, '04-odeyen')
    p.locator(ALAN.format('payer.SYR')).click()
    p.wait_for(state='detached')
    ortak.bekle(masa, lambda: 'Suriye öder (bu birlik için seçildi)' in metin(masa.locator(ODEYEN)), ne='Suriye öder / Syria pays')
    iste(masa.evaluate(OGE, id_['tank'])['payer'] == 'SYR', 'alan yazılmadı', 'the field was not written')
    pen, sonra = ordu(masa, 'TUR')
    iste(sonra and sonra != once, f'Türkiye satırı değişmedi: {sonra}', 'the line of Türkiye did not change')
    kapat(masa, pen)
    masa.evaluate(SEC_OGE, id_['tank'])
    odeyen_sec(masa, 'payer.-')
    ortak.bekle(masa, lambda: metin(masa.locator(GIDER)) == 'yok' and 'Ülkesi yok, gideri yok' in metin(masa.locator(ODEYEN)), ne='milis / militia')
    o.ekran(masa, '05-milis')
    masa.locator('#map').focus()
    masa.keyboard.press('Control+z')
    ortak.bekle(masa, lambda: masa.evaluate(OGE, id_['tank']).get('payer') != '-', ne='geri al / undo')
    if masa.evaluate(OGE, id_['tank']).get('payer'):  # art arda iki degisiklik birkac saniye icindeyse tek adimdir (server/undo.js)
        masa.keyboard.press('Control+z')
    ortak.bekle(masa, lambda: metin(masa.locator(GIDER)) == ilk and 'payer' not in masa.evaluate(OGE, id_['tank']), ne='geri alındı / undone')

    # 4. gider yazilamayan ulkeler
    for k, yazi in (('lubnan', 'bağlı ekonomisi kapalı'), ('kore', 'GSYİH')):
        masa.evaluate(SEC_OGE, id_[k])
        ortak.bekle(masa, lambda y=yazi: masa.locator(ODEYEN).count() and y in metin(masa.locator(ODEYEN)), ne=f'{k} nedeni / the reason')
        o.ekran(masa, f'06-{k}')
    # SPEC-v49: geliri girilince gider ilk ay basinda oyun hesabiyla baslar; panel ve ulke penceresi nedenini yazar
    o.hazirla('islemler', {'islemler': [{'kind': 'gov:update', 'id': 'PRK', 'set': {'baseIncome': 9e11, 'baseExpense': 8e11}}]})
    masa.evaluate(SEC_OGE, id_['kore'])
    ortak.bekle(masa, lambda: 'bir sonraki ay başında' in metin(masa.locator(ODEYEN)), ne='gider ay başında başlar / the cost starts at the month start')
    o.ekran(masa, '06-kore-yakinda')
    o.hazirla('islemler', {'islemler': [{'kind': 'session:update', 'patch': {'settings': {'gameDate': '2026-02-15'}}}]})
    ortak.bekle(masa, lambda: any(c.isdigit() for c in metin(masa.locator(GIDER))), ne='gider yazıyor / the cost is written')
    iste('hesaplanamıyor' not in metin(masa.locator(ODEYEN)), metin(masa.locator(ODEYEN)), 'the reason is gone')
    pen, satir = ordu(masa, 'PRK')
    iste('Ordu (oyun hesabı)' in satir and 'Ordu gideri oyun hesabıdır' in metin(pen.locator('.gov-net').first), f'oyun hesabı: {satir}', 'the game estimate note')
    pen.locator('.gov-net').first.scroll_into_view_if_needed()
    o.ekran(masa, '06-kore-oyun-hesabi')
    kapat(masa, pen)

    # 5. askerli ikon tesis olur: gelirsiz
    masa.evaluate(SEC_OGE, id_['ucak'])
    masa.locator(ODEYEN).wait_for()
    ekle = masa.locator(PANEL + ALAN.format('item.addEconomy'))
    if not masa.locator(PANEL + '.eco-new').count():
        ekle.click()
    kartlar = masa.locator(PANEL + '.eco-new')
    kartlar.wait_for()
    iste(kartlar.locator('.ac-payer').count() == 1, 'bölümün başında ödeyen yok', 'no payer at the top of the section')
    kartlar.locator(ALAN.format('economy.also')).click()
    o.ekran(masa, '07-tesis-olarak')
    kartlar.locator(ALAN.format('economy.create')).click()
    ortak.bekle(masa, lambda: (masa.evaluate(OGE, id_['ucak']) or {}).get('economy'), ne='tesis / the facility')
    e = masa.evaluate(OGE, id_['ucak'])['economy']
    iste(not e.get('income') and not e.get('upkeep'), f'tesis gelirle doğdu: {e}', 'the facility started with income')
    masa.locator('#map').focus()
    masa.keyboard.press('Control+z')

    # coklu secim ozeti: ulke ulke aylik gider
    masa.evaluate("(ids) => window.zorbyStore.selectMany(ids)", [id_['tank'], id_['suriye'], id_['lubnan']])
    toplam = masa.locator('.zm-msel-units-cost')
    ortak.bekle(masa, lambda: 'Türkiye ₺' in metin(toplam) and 'Suriye ' in metin(toplam) and 'Lübnan' not in metin(toplam), ne='seçimin aylık gideri / the cost of the selection')
    o.ekran(masa, '07-coklu')

    # 6. takviye, katalog, "Kac tane?"
    masa.evaluate(SEC_OGE, id_['ucak'])
    masa.locator(PANEL + ALAN.format('unit-reinforce')).click()
    p = masa.locator('#modal-root .modal').last
    p.locator('.rf-cost p').first.wait_for()
    iste('aylık gideri' in metin(p.locator('.rf-cost')) and 'artar' in metin(p.locator('.rf-cost')), f"takviye: {metin(p.locator('.rf-cost'))}", 'the reinforcement lines')
    o.ekran(masa, '08-takviye')
    kapat(masa, p)
    masa.evaluate("(id) => import('/js/panels/war-catalog.js').then((m) => { m.openCatalogWindow({ single: true, category: 'fighter', item: window.zorbyStore.rawItem(id) }); })", id_['ucak'])
    p = masa.locator('#modal-root .modal').last
    p.locator('.kat-row').first.wait_for(timeout=20000)
    iste('ayda ₺' in metin(p.locator('.kat-meta').first), f"katalog satırı: {metin(p.locator('.kat-meta').first)}", 'the catalog row')
    o.ekran(masa, '09-katalog')
    kapat(masa, p)
    masa.keyboard.press('Escape')
    masa.evaluate("() => import('/js/panels/party-place.js').then((p) => { p.startPlacing({ factionId: window.zorbyStore.raw.factions.find((f) => f.name === 'Türkiye').id }); })")
    masa.mouse.click(620, 300)
    masa.locator(IKON.format('zm:armor')).click()
    tutar = masa.locator(ALAN.format('unit.cost'))
    ortak.bekle(masa, lambda: metin(tutar).startswith('Türkiye öder: ayda ₺'), ne='ikon koyarken gider / the cost while placing')
    o.ekran(masa, '10-ikon-koyma')
    masa.keyboard.press('Escape')


def delege_akisi(o, id_):
    _, d, _ = o.baglam('turkiye', kip='delege')
    o.giris_ham(d, 'turkiye51', SIFRE)
    pen, satir = ordu(d, 'TUR')
    iste('Ordu' in satir, 'delege toplamı görmüyor', 'the delegate does not see the total')
    iste(not pen.locator('.ac-army').count() and not d.evaluate("() => window.zorbyStore.raw.items.some((i) => 'payer' in i)"), 'döküm ya da ödeyen delegede', 'the breakdown or the payer reached the delegate')
    o.ekran(d, '20-delege')
    kapat(d, pen)
    iste(not d.locator('.ac-payer').count(), 'ödeyen satırı delegede', 'the payer line on a delegate screen')


def telefon_akisi(o, id_):
    _, tel, _ = o.baglam('telefon-masa', kip='telefon', tema='light', boyut=(375, 812))
    o.giris(tel, 'kriz_masasi')
    tel.evaluate(SEC_OGE, id_['tank'])
    tel.locator(ODEYEN).wait_for()
    ortak.bekle(tel, lambda: '₺' in metin(tel.locator(GIDER)), ne='telefonda gider / the cost on the phone')
    o.ekran(tel, '30-telefon-panel')
    telefon_denetimi(tel, PANEL + '.zm-unit-head', 'birlik paneli')
    tel.locator(ODEYEN + ' ' + ALAN.format('payer.change')).tap()
    tel.locator(SECIM).wait_for()
    telefon_denetimi(tel, SECIM, 'ödeyen penceresi')
    o.ekran(tel, '31-telefon-odeyen')
    tel.locator(SECIM).get_by_role('button', name='Vazgeç').tap()
    tel.locator(SECIM).wait_for(state='detached')
    pen = ac(tel, 'TUR', dokun=True)
    pen.locator('.gov-folds > details:has(.ac-army) > summary').tap()  # telefonda bolumler kapali gelir
    pen.locator('.ac-army').first.wait_for()
    pen.locator('.ac-army summary').first.tap()
    pen.locator('.ac-army').first.scroll_into_view_if_needed()
    telefon_denetimi(tel, '#modal-root .ac-army', 'ordunun dökümü')
    o.ekran(tel, '32-telefon-dokum')


def ingilizce(o, id_):
    _, en, _ = o.baglam('en', dil='en', boyut=(1366, 900))
    o.giris(en, 'kriz_masasi')
    en.evaluate(SEC_OGE, id_['tank'])
    en.locator(ODEYEN).wait_for()
    iste("pays (its party's country)" in metin(en.locator(ODEYEN)), f'EN: {metin(en.locator(ODEYEN))}', 'the English payer line')
    o.ekran(en, '40-en-panel')
    en.locator(ODEYEN + ' ' + ALAN.format('payer.change')).click()
    en.locator(SECIM).wait_for()
    o.ekran(en, '41-en-odeyen')
    _, tel, _ = o.baglam('telefon-en', kip='telefon', dil='en', tema='dark', boyut=(375, 812))
    o.giris(tel, 'kriz_masasi')
    pen = ac(tel, 'PRK', dokun=True)
    pen.locator('.gov-folds > details:has(.gov-net) > summary').first.tap()
    satir = pen.locator('.gov-net-item[data-part="army"]')
    satir.wait_for()
    iste('Army (game estimate)' in metin(satir) and 'The army cost is a game estimate' in metin(pen.locator('.gov-net').first), f'EN: {metin(satir)}', 'the English estimate')
    pen.locator('.gov-net').first.scroll_into_view_if_needed()
    telefon_denetimi(tel, '#modal-root .gov-net', 'oyun hesabı satırı')
    o.ekran(tel, '42-telefon-en-oyun-hesabi')


def kos(o):
    o.ek_sifreler.append(SIFRE)
    id_ = kur(o)
    masa_akisi(o, id_)
    delege_akisi(o, id_)
    telefon_akisi(o, id_)
    ingilizce(o, id_)


SENARYO = dict(ad='s51', baslik=('Birliğin gideri ve ödeyen ülke', 'The cost of a unit and the country that pays'), kos=kos)
