# Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; duman senaryosu s55: topragim (SPEC-v46 2, 3)
#  - isgal: Suriye tumeni Hatay'da: il uc girisin haritasinda taranir; il paneli kimin tuttugunu ve alinamayan vergiyi soyler; iki ulkenin
#    penceresinde serit ve dokum satiri. Delegasyonun gormedigi birlik onun haritasinda ve parasinda gorunmez. Bir ay gecince kasaya yansir
#  - il panelindeki "İli aktar → Suriye" pencereyi hazir aliciyla acar; yayinda nufus ve ekonomi toprakla gecer, tarama kalkar; tek Geri al
#    ikisini de geri getirir
#  - "Yeni ülke kur": uc ilden kurulan ulke yayinla kartiyla dogar, haritadaki toplam nufus ayni kalir; Geri al
#  - 375 px, Ingilizce: il paneli ve ulke penceresi yana tasmaz
import os

import denetim
import ortak
from ortak import SenaryoHatasi
from secici import S, sec

SIFRE = 'Duman-55-Deneme'
HATAY = 'TUR-2289'
ALAN = '[data-field="{}"]'
NUFUS_JS = "() => Object.fromEntries(Object.entries(window.zorbyStore.raw.govs || {}).map(([k, g]) => [k, (g.econ && g.econ.population) || 0]))"
KASA_JS = "(id) => window.zorbyStore.raw.govs[id].econ.budget"
TASLAK_JS = "() => Object.values(window.zorbyStore.raw.countries || {}).some((c) => c.pending)"
TARAMA_JS = "() => document.querySelectorAll('path.zm-held').length"
GORUNUM_JS = "([lat, lng, z]) => import('/js/map.js').then((m) => { m.getMap().setView([lat, lng], z, { animate: false }); })"
TABAN_JS = "() => import('/js/countries-core.js').then((m) => m.loadedBorderBase())"
SEC_JS = "(id) => window.zorbyStore.select({ kind: 'country', id })"
DURUM_AC = "(id) => import('/js/gov-dialog.js').then((m) => { m.openGovDialog(id); })"
DOGU_JS = "() => import('/js/countries-core.js').then(async (m) => { await m.ensureAdmin1('TUR'); return m.allLoadedProvinces().filter((f) => ['Van', 'Hakkari', 'Hakkâri', 'Bitlis'].includes(f.properties.name) || ['Van', 'Hakkari', 'Hakkâri', 'Bitlis'].includes(f.properties.nameTr)).map((f) => f.id); })"


def resim(sayfa, ad):
    klasor = os.environ.get('ZORBY_T_RESIM')
    if klasor:
        sayfa.screenshot(path=os.path.join(klasor, f'{ad}.png'))


def kur(o):
    t, s, kat, tip = o.hazirla('islemler', {'islemler': [
        {'kind': 'party:create', 'name': 'Türkiye Heyeti 55', 'color': '#2563eb', 'account': {'username': 'turkiye55', 'password': SIFRE}, 'faction': {}},
        {'kind': 'party:create', 'name': 'Suriye Heyeti 55', 'color': '#7c2d12', 'account': {'username': 'suriye55', 'password': SIFRE}, 'faction': {}},
        {'kind': 'layer:create', 'layer': {'name': 'Toprağım 55', 'visibility': {'mode': 'public'}}},
        {'kind': 'unitType:create', 'unitType': {'name': 'Piyade 55', 'category': 'infantry'}},
    ]})
    a, b = t['faction']['id'], s['faction']['id']
    dolu = ['econ.budget', 'baseIncome', 'baseExpense']
    out = o.hazirla('islemler', {'islemler': [
        {'kind': 'session:update', 'patch': {'settings': {'gameDate': '2027-01-01'}}},
        {'kind': 'gov:setup', 'list': [{'id': 'TUR', 'kind': 'real', 'fill': dolu}, {'id': 'SYR', 'kind': 'real', 'fill': dolu}]},
        {'kind': 'gov:update', 'id': 'TUR', 'patch': {'delegation': {'profiles': [t['profile']['id']], 'groups': []}}},
        {'kind': 'gov:update', 'id': 'SYR', 'patch': {'delegation': {'profiles': [s['profile']['id']], 'groups': []}}},
        {'kind': 'faction:update', 'id': a, 'patch': {'country': 'TUR'}}, {'kind': 'faction:update', 'id': b, 'patch': {'country': 'SYR'}},
        {'kind': 'faction:relations', 'set': [{'a': a, 'b': b, 'relation': 'hostile'}]},
        {'kind': 'item:create', 'item': {'type': 'marker', 'layerId': kat['layer']['id'], 'title': '4. Suriye Tümeni 55', 'icon': {'key': 'zm:infantry'}, 'geometry': {'type': 'Point', 'coordinates': [36.3, 36.35]},
                                         'visibility': {'mode': 'public'}, 'factionId': b, 'forces': [{'typeId': tip['unitType']['id'], 'count': 9000}]}},
    ]})
    return out[-1]['item']['id'], s['profile']['id']


def tarama(sayfa, n, ne):
    ortak.bekle(sayfa, lambda: sayfa.evaluate(TARAMA_JS) == n, ms=20000, ne=f'{ne}: {n} taralı il / hatched provinces')


def pencere(sayfa, ulke, *sozler):
    """Ulke penceresini acar, dokumu bekler; metni doner. Kapatmaz."""
    sayfa.evaluate(DURUM_AC, ulke)
    d = sayfa.locator(S['pencere']).last
    ortak.bekle(sayfa, lambda: all(x in d.inner_text() for x in sozler), ms=20000, ne=f'{ulke} penceresi / window: {sozler}')
    return d


def yayinla(masa):
    masa.locator(S['yayinla_seridi']).click()
    onay = masa.locator(S['pencere']).last
    onay.wait_for()
    onay.locator(S['pencere_birincil']).click()
    onay.wait_for(state='detached')


def kos(o):
    tumen, suriyeli = kur(o)
    _, masa, _ = o.baglam('masa', boyut=(1366, 860))
    o.giris(masa, 'kriz_masasi')
    _, tur, _ = o.baglam('turkiye')
    o.giris_ham(tur, 'turkiye55', SIFRE)
    _, sur, _ = o.baglam('suriye')
    o.giris_ham(sur, 'suriye55', SIFRE)
    for s_ in (masa, tur, sur):
        s_.evaluate(GORUNUM_JS, [36.6, 36.4, 8])
    ortak.bekle(masa, lambda: masa.evaluate(TABAN_JS) == 'il', ms=15000, ne='il tabanı / il base')

    # 1. isgal: uc haritada tarama, lejant; il paneli ve iki ulke penceresi
    for s_, ad in ((masa, 'masa'), (tur, 'Türkiye girişi / Turkish sign-in'), (sur, 'Suriye girişi / Syrian sign-in')):
        tarama(s_, 1, ad)
    ortak.bekle(tur, lambda: tur.locator('.legend-held').count() == 1, ne='lejant taramayı açıklar / the legend explains the hatching')
    masa.evaluate(SEC_JS, HATAY)
    kutu = masa.locator('#inspector .held-box')
    ortak.bekle(masa, lambda: kutu.count() == 1 and '4. Suriye Tümeni 55' in kutu.inner_text() and 'vergi alamıyor' in kutu.inner_text(), ms=15000, ne='il panelinde işgal / occupation in the province panel')
    resim(masa, 'isgal-il')
    pencere(masa, 'TUR', '1 il işgal altında', 'İşgal altındaki 1 il')
    resim(masa, 'isgal-ulke')
    masa.keyboard.press('Escape')
    pencere(tur, 'TUR', '1 il işgal altında', 'İşgal altındaki 1 il')
    tur.keyboard.press('Escape')
    pencere(sur, 'SYR', '1 ili elinde tutuyor', 'Elde tutulan 1 il')
    resim(sur, 'isgal-tutan')
    sur.keyboard.press('Escape')
    # 1b. Turkiye'nin gormedigi birlik onun haritasinda ve parasinda yok; masa nedenini okur
    o.hazirla('islemler', {'islemler': [{'kind': 'item:update', 'id': tumen, 'patch': {'visibility': {'mode': 'custom', 'allowedProfiles': [suriyeli], 'allowedGroups': []}}}]})
    tarama(tur, 0, 'gizli birlik / hidden unit')
    ortak.bekle(masa, lambda: 'görmüyor: kaybı işlenmiyor' in kutu.inner_text(), ms=15000, ne='masa nedenini okur / the desk reads why')
    if tur.evaluate("() => JSON.stringify(window.zorbyStore.raw.govs.TUR)").count('"held"') or sur.evaluate(TARAMA_JS) != 1:
        raise SenaryoHatasi('gizli işgal sızdı ya da tutan görmüyor / the hidden occupation leaked or its holder cannot see it')
    o.hazirla('islemler', {'islemler': [{'kind': 'item:update', 'id': tumen, 'patch': {'visibility': {'mode': 'public'}}}]})
    tarama(tur, 1, 'yeniden açık / public again')
    ortak.bekle(tur, lambda: 'işgal altında: Türkiye buradan vergi alamıyor' in tur.locator(S['bildirim']).inner_text(), ms=15000, ne='işgal bildirimi / the occupation notice')
    # 1c. bir ay: kayip kasaya yansir
    kasa = {k: masa.evaluate(KASA_JS, k) for k in ('TUR', 'SYR')}
    o.hazirla('islemler', {'islemler': [{'kind': 'session:update', 'patch': {'settings': {'gameDate': '2027-02-01'}}}]})
    ortak.bekle(masa, lambda: masa.evaluate(KASA_JS, 'TUR') < kasa['TUR'] and masa.evaluate(KASA_JS, 'SYR') > kasa['SYR'], ms=15000, ne='bir ayda kasa / the treasury after a month')

    # 2. "İli aktar → Suriye": hazir alici, yayin, tek Geri al
    once = masa.evaluate(NUFUS_JS)
    masa.evaluate(SEC_JS, HATAY)
    masa.locator('#inspector ' + ALAN.format('province.give')).click()
    p = masa.locator(S['il_aktar_penceresi'])
    p.wait_for()
    ortak.bekle(masa, lambda: 'Hatay → Suriye' in p.locator(S['pencere_birincil']).inner_text() and not p.locator(S['pencere_birincil']).is_disabled(), ms=25000, ne='hazır alıcı Suriye / Syria is ready as the receiver')
    resim(masa, 'ili-aktar')
    p.locator(S['pencere_birincil']).click()
    p.wait_for(state='detached', timeout=20000)
    tarama(masa, 1, 'taslakta sınır değişmedi / the border has not changed in the draft')
    yayinla(masa)
    ortak.bekle(masa, lambda: masa.evaluate(NUFUS_JS)['SYR'] > once['SYR'], ms=20000, ne='nüfus toprakla geçti / people moved with the land')
    # bildirim: iki delege ilin el degistirdigini adiyla okur, yalniz "aylık neti" degil
    for s_ in (tur, sur):
        ortak.bekle(s_, lambda: 'Hatay artık Suriye toprağı' in s_.locator(S['bildirim']).inner_text(), ms=15000, ne='toprak bildirimi / the land notice')
    sonra = masa.evaluate(NUFUS_JS)
    if sonra['TUR'] + sonra['SYR'] != once['TUR'] + once['SYR']:
        raise SenaryoHatasi(f'nüfus toplamı / population total: {once} {sonra}')
    for s_, ad in ((masa, 'masa'), (tur, 'Türkiye'), (sur, 'Suriye')):
        tarama(s_, 0, f'{ad}: il artık Suriye\'nin / the province is Syrian now')
    masa.keyboard.press('Control+z')
    ortak.bekle(masa, lambda: masa.evaluate(NUFUS_JS) == once, ms=20000, ne='tek Geri al / one undo')
    tarama(tur, 1, 'işgal geri geldi / the occupation is back')
    masa.keyboard.press('Control+z')  # yayindan once taslak vardi: ikinci Geri al onu da kaldirir
    ortak.bekle(masa, lambda: not masa.evaluate(TASLAK_JS), ms=15000, ne='taslak da kalktı / the draft is gone too')

    # 3. yeni ulke: uc ilden, toplam nufus ayni
    iller = masa.evaluate(DOGU_JS)
    if len(iller) != 3:
        raise SenaryoHatasi(f'Van, Hakkâri, Bitlis bulunamadı / not found: {iller}')
    masa.evaluate("(il) => import('/js/province-transfer-ui.js').then((m) => { m.openProvinceTransfer({ province: il, fresh: true }); })", iller[0])
    p.wait_for()
    for kod in iller[1:]:
        p.locator(f'input[data-code="{kod}"]').check()
    p.locator('.zm-pt-newname').fill('Van Cumhuriyeti 55')
    ortak.bekle(masa, lambda: '3 il → Van Cumhuriyeti 55' in p.locator(S['pencere_birincil']).inner_text() and not p.locator(S['pencere_birincil']).is_disabled(), ms=25000, ne='üç ilden yeni ülke / a new country from three provinces')
    p.locator(S['pencere_birincil']).click()
    p.wait_for(state='detached', timeout=20000)
    yeni = ortak.bekle(masa, lambda: masa.evaluate("() => (window.zorbyStore.raw.items.find((i) => i.title === 'Van Cumhuriyeti 55') || {}).id || null"), ms=15000, ne='yeni ülke / new country')
    yayinla(masa)
    ortak.bekle(tur, lambda: yeni in tur.evaluate(NUFUS_JS) or tur.evaluate("(i) => window.zorbyStore.raw.items.some((x) => x.id === i)", yeni), ms=20000, ne='delege yeni ülkeyi görür / the delegate sees the new country')
    ortak.bekle(sur, lambda: 'Haritada yeni bir ülke: Van Cumhuriyeti 55' in sur.locator(S['bildirim']).inner_text(), ms=15000, ne='yeni ülke bildirimi / the new country notice')
    simdi = ortak.bekle(masa, lambda: (lambda x: x if x.get(yeni) else None)(masa.evaluate(NUFUS_JS)), ms=20000, ne='kartıyla doğdu / born with its card')
    if simdi['TUR'] + simdi[yeni] != once['TUR'] or not 500000 < simdi[yeni] < 5000000:
        raise SenaryoHatasi(f'yeni ülkenin nüfusu / population of the new country: {simdi}')
    resim(masa, 'yeni-ulke')
    pencere(masa, yeni, 'Her ay gelen', 'Vergi', 'Kamu harcaması')  # kurulu ülkeyle aynı pencere
    resim(masa, 'yeni-ulke-pencere')
    masa.keyboard.press('Escape')
    masa.keyboard.press('Control+z')
    ortak.bekle(masa, lambda: masa.evaluate(NUFUS_JS) == once, ms=20000, ne='yeni ülke geri alındı / the new country was undone')

    # 4. 375 px, Ingilizce
    _, tel, _ = o.baglam('telefon', kip='telefon', boyut=(375, 812), dil='en')
    o.giris(tel, 'kriz_masasi')
    tarama(tel, 1, 'telefon / phone')
    tel.evaluate(SEC_JS, HATAY)
    tk = tel.locator('#inspector .held-box')
    ortak.bekle(tel, lambda: tk.count() == 1 and 'Transfer to Syria' in tk.inner_text(), ms=15000, ne='telefonda il paneli / province panel on the phone')
    resim(tel, 'telefon-il')
    if denetim.yatay_tasma(tel) > 0:
        raise SenaryoHatasi('il paneli 375 px\'te yana taşıyor / the province panel overflows at 375 px')
    pencere(tel, 'TUR', '1 province occupied')
    if denetim.yatay_tasma(tel) > 0:
        raise SenaryoHatasi('ülke penceresi 375 px\'te yana taşıyor / the country window overflows at 375 px')
    resim(tel, 'telefon-ulke')


SENARYO = dict(ad='s55', baslik=('Toprağım: işgal, il aktarma, yeni ülke', 'My land: occupation, transfer, new country'), kos=kos)
