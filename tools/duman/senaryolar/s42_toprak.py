# Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; duman senaryosu s42: toprakla birlikte ulke durumu, isgal (SPEC-v41 4).
#  - Il aktar: Hatay Suriye'ye verilirken "Ülke durumu da paylaşılsın" bolumu payi ve tesisi soyler; kaydirici payi degistirir; Ver'den sonra
#    durum degismez (taslak), delege hicbir sey okumaz; yayinda iki kartin nufusu birlikte degisir, toplam ayni, liman Suriye'nin olur; tek Geri al
#  - isgal: dusman birligi petrol sahasinin yaninda: haritada isaret, panelde "İşgal altında", ulke penceresinde ozet; "Çevredeki birlikler
#    etkilesin" kapaninca biter. Delegasyonun gormedigi birlik sayilmaz, masaya oneri cikar; tek dokunusla sayilir. Suriye girisi isaret gorur
#  - SPEC-v46 3: bolunen devletin paneli ulke panelidir, "Ülkeler" grubundadir; silinince topragi ve nufusu geldigi ulkeye doner
#  - SPEC-v48 B2: ulke durumu olmayan Lubnan il il butunuyle verilince pencere yaptirimi soyler, yayinda alana gecer; tek Geri al
#  - 375 px'te il aktar penceresi ve tesis paneli yana tasmaz
import os

import denetim
import ortak
from ortak import SenaryoHatasi
from secici import S, sec

SIFRE = 'Duman-42-Deneme'
HATAY = 'TUR-2289'
KUVEYT = [f'KWT-{n}' for n in (1663, 1664, 1665, 1666, 1667, 3506)]
LUBNAN = [f'LBN-{n}' for n in (3022, 3023, 3024, 3025, 3059, 3060)]
BAGLAR_JS = "() => (window.zorbyStore.raw.session.settings.ties || []).map((t) => t.kind + ':' + t.a + ':' + t.b).sort().join()"
ISARETLE_JS = """(iller) => { const pen = document.querySelector('#modal-root .modal.zm-pt-modal');
  for (const c of iller) { const n = pen.querySelector(`input[data-code="${c}"]`); if (n && !n.checked) n.click(); } }"""
KILIS = 'TUR-4841'
ALAN = '[data-field="{}"]'
GOV_JS = """(id) => { const g = (window.zorbyStore.raw.govs || {})[id]; return g ? { pop: g.econ && g.econ.population, taslak: !!((window.zorbyStore.raw.countries[id] || {}).pending || {}).geometry } : null; }"""
SAHIP_JS = "(id) => { const it = window.zorbyStore.raw.items.find((i) => i.id === id); return it && it.economy ? it.economy.owner : null; }"
ROZET_JS = "() => document.querySelectorAll('.leaflet-marker-icon .zm-eco-p[data-eco=\"siege\"]').length"
GORUNUM_JS = "([lat, lng, z]) => import('/js/map.js').then((m) => { m.getMap().setView([lat, lng], z, { animate: false }); })"
TABAN_JS = "() => import('/js/countries-core.js').then((m) => m.loadedBorderBase())"
# Isci yavasken (300 ms) alici, ardindan ilk sonuc gelmeden hemen once oteki iller secilir: eski sonuc yeni secime yazilmamali
HIZLI_JS = """(iller) => { const W = Worker.prototype; const eski = W.postMessage; W.postMessage = function (...a) { setTimeout(() => eski.apply(this, a), 300); };
  const pen = document.querySelector('#modal-root .modal.zm-pt-modal'); pen.querySelector('input[value="country:IRQ"]').click();
  setTimeout(() => { for (const c of iller) pen.querySelector(`input[data-code="${c}"]`).click(); }, 390); setTimeout(() => { W.postMessage = eski; }, 2000); }"""
SEC_OGE = "(id) => window.zorbyStore.select({ kind: 'item', id })"
DURUM_AC = "(id) => import('/js/gov-dialog.js').then((m) => { m.openGovDialog(id); })"


def resim(sayfa, ad):
    klasor = os.environ.get('ZORBY_T_RESIM')
    if klasor:
        sayfa.screenshot(path=os.path.join(klasor, f'{ad}.png'))


def kart(kimlik, para, nufus, gsyih, delege=None):
    patch = {'currency': para, 'econ': {'population': nufus, 'gdp': gsyih, 'budget': gsyih / 20, 'debt': gsyih / 3, 'exports': gsyih / 5, 'imports': gsyih / 4,
                                        'inflation': 12, 'interestRate': 14, 'gdpGrowth': 3, 'laborForce': nufus * 0.4, 'unemployed': nufus * 0.04},
             'welfare': {'stability': 'moderate', 'portAccess': 'moderate', 'energyProduction': 'moderate'}, 'baseIncome': gsyih / 60, 'baseExpense': gsyih / 62, 'model': {'on': True}}
    if delege:
        patch['delegation'] = {'profiles': [delege], 'groups': []}
    return {'kind': 'gov:update', 'id': kimlik, 'patch': patch}


def tesis(katman, ad, tur, yer, gelir):
    return {'kind': 'item:create', 'item': {'type': 'marker', 'layerId': katman, 'title': ad, 'icon': {'key': {'port': 'zm:port', 'oil': 'zm:oil_field'}[tur]},
                                           'geometry': {'type': 'Point', 'coordinates': yer}, 'visibility': {'mode': 'public'},
                                           'economy': {'kind': tur, 'owner': 'TUR', 'income': gelir, 'upkeep': gelir / 10,
                                                       'effects': [{'section': 'welfare', 'key': 'portAccess' if tur == 'port' else 'energyProduction', 'amount': 1}]}}}


def kur(o):
    t, s, kat, tip = o.hazirla('islemler', {'islemler': [
        {'kind': 'party:create', 'name': 'Türkiye Heyeti 42', 'color': '#2563eb', 'account': {'username': 'turkiye42', 'password': SIFRE}, 'faction': {}},
        {'kind': 'party:create', 'name': 'Suriye Heyeti 42', 'color': '#7c2d12', 'account': {'username': 'suriye42', 'password': SIFRE}, 'faction': {}},
        {'kind': 'layer:create', 'layer': {'name': 'Toprak 42', 'visibility': {'mode': 'public'}}},
        {'kind': 'unitType:create', 'unitType': {'name': 'Piyade 42', 'category': 'infantry'}},
    ]})
    k = kat['layer']['id']
    a, b = t['faction']['id'], s['faction']['id']
    out = o.hazirla('islemler', {'islemler': [
        {'kind': 'session:update', 'patch': {'settings': {'gameDate': '2027-01-01', 'admin1': {'TUR': 'public', 'SYR': 'public'}}}},
        kart('TUR', 'TRY', 85000000, 4.0e13, t['profile']['id']), kart('SYR', 'SYP', 22000000, 1.2e14, s['profile']['id']),
        {'kind': 'faction:update', 'id': a, 'patch': {'country': 'TUR'}}, {'kind': 'faction:update', 'id': b, 'patch': {'country': 'SYR'}},
        {'kind': 'faction:relations', 'set': [{'a': a, 'b': b, 'relation': 'hostile'}]},
        tesis(k, 'İskenderun Limanı 42', 'port', [36.17, 36.6], 2e9), tesis(k, 'Batman Sahası 42', 'oil', [41.13, 37.88], 3e9),
    ]})
    liman, saha = out[6]['item']['id'], out[7]['item']['id']
    birlik = {'kind': 'item:create', 'item': {'type': 'marker', 'layerId': k, 'title': '4. Suriye Tümeni 42', 'icon': {'key': 'zm:infantry'}, 'geometry': {'type': 'Point', 'coordinates': [41.2, 37.9]},
                                              'visibility': {'mode': 'public'}, 'factionId': b, 'forces': [{'typeId': tip['unitType']['id'], 'count': 9000}]}}
    return liman, saha, birlik


def say(sayfa, n, ne):
    ortak.bekle(sayfa, lambda: sayfa.evaluate(ROZET_JS) == n, ms=15000, ne=f'{ne}: {n} işaret / siege mark')


def kos(o):
    liman, saha, birlik = kur(o)
    _, masa, _ = o.baglam('masa', boyut=(1366, 860))
    o.giris(masa, 'kriz_masasi')
    cs, sur, ks = o.baglam('suriye')
    o.giris_ham(sur, 'suriye42', SIFRE)
    ortak.bekle(masa, lambda: masa.evaluate(GOV_JS, 'TUR') is not None, ne='kartlar masada / cards at the desk')

    # 1. Hatay Suriye'ye: pay, tesis, kaydirici
    masa.evaluate(GORUNUM_JS, [36.6, 37.6, 8])
    masa.evaluate("(il) => import('/js/province-transfer-ui.js').then((m) => { m.openProvinceTransfer({ province: il }); })", HATAY)
    p = masa.locator(S['il_aktar_penceresi'])
    p.wait_for()
    p.locator(sec('alici_satiri', taraf='country:SYR')).locator('input').check()
    satir = p.locator('.shr-line')
    ortak.bekle(masa, lambda: satir.count() == 1 and '1 tesis' in satir.inner_text() and 'Suriye' in satir.inner_text(), ms=20000, ne='pay cümlesi / share sentence')
    if not p.locator(ALAN.format('share.on')).is_checked() or not p.locator(ALAN.format('share.shock')).is_checked():
        raise SenaryoHatasi('kutular açık gelmedi (taraflar düşman) / the boxes did not start ticked (hostile parties)')
    if p.locator('.shr-chip').count() < 3:
        raise SenaryoHatasi('geçen tutarlar yazmıyor / moved amounts are missing')
    p.locator('.shr').scroll_into_view_if_needed()
    resim(masa, 'il-aktar')
    ortak.bekle(masa, lambda: not p.locator(S['pencere_birincil']).is_disabled(), ne='Ver açık / Give enabled')
    p.locator(S['pencere_birincil']).click()
    p.wait_for(state='detached', timeout=20000)
    d = ortak.bekle(masa, lambda: (lambda x: x if x and x['taslak'] else None)(masa.evaluate(GOV_JS, 'TUR')), ne='yeni sınır taslakta / new border in the draft')
    if d['pop'] != 85000000 or masa.evaluate(SAHIP_JS, liman) != 'TUR':
        raise SenaryoHatasi(f'durum yayından önce değişti / the status changed before publishing: {d}')
    if [c for c in ks.cerceve if 'govShare' in c]:
        raise SenaryoHatasi('devir delegeye gitti / the share reached the delegate')
    # 1b. butun iller art arda (ilk hesap surerken) secilince pay son secimin: "tamamı"
    o.hazirla('islemler', {'islemler': [kart('KWT', 'KWD', 4500000, 5.0e10)]})
    masa.evaluate("(il) => import('/js/province-transfer-ui.js').then((m) => { m.openProvinceTransfer({ province: il }); })", KUVEYT[0])
    p.wait_for()
    p.locator(sec('alici_satiri', taraf='country:IRQ')).wait_for()
    masa.evaluate(HIZLI_JS, KUVEYT[1:])
    ortak.bekle(masa, lambda: satir.count() == 1 and 'tamamı' in satir.inner_text(), ms=20000, ne='bütün ülke payı / the whole country share')
    if p.locator('.shr-range').count() or p.locator(ALAN.format('share.shock')).is_visible():
        raise SenaryoHatasi('bütün ülke giderken kaydırıcı ya da sarsıntı duruyor / slider or shake shown for a whole country')
    p.locator('.modal-foot .btn').first.click()
    p.wait_for(state='detached')
    # 2. yayin
    masa.evaluate(f"() => window.zorbyStore.select({{ kind: 'country', id: '{HATAY}' }})")
    masa.locator(S['yayinla_seridi']).click()
    onay = masa.locator(S['pencere']).last
    onay.wait_for()
    onay.locator(S['pencere_birincil']).click()
    onay.wait_for(state='detached')
    ortak.bekle(sur, lambda: (sur.evaluate(GOV_JS, 'SYR') or {}).get('pop', 0) > 22000000, ms=15000, ne='Suriye büyüdü / Syria grew')
    # yama iki istemciye ayni anda varmaz: masanin kendi kopyasi da degisene dek beklenir
    ortak.bekle(masa, lambda: masa.evaluate(GOV_JS, 'SYR')['pop'] > 22000000, ms=15000, ne='masa da gördü / the desk saw it too')
    tur, syr = masa.evaluate(GOV_JS, 'TUR')['pop'], masa.evaluate(GOV_JS, 'SYR')['pop']
    if tur + syr != 107000000 or not 22500000 < syr < 24500000:
        raise SenaryoHatasi(f'nüfus toplamı ya da pay / population total or share: {tur} {syr}')
    if masa.evaluate(SAHIP_JS, liman) != 'SYR':
        raise SenaryoHatasi('liman geçmedi / the port did not go over')
    masa.keyboard.press('Control+z')
    ortak.bekle(masa, lambda: masa.evaluate(GOV_JS, 'SYR')['pop'] == 22000000 and masa.evaluate(SAHIP_JS, liman) == 'TUR', ms=15000, ne='tek Geri al / one undo')

    # 3. isgal: birlik konunca isaret, panel ve ulke penceresi; delege isareti gorur
    b1 = o.hazirla('islemler', {'islemler': [birlik]})[0]['item']['id']
    masa.evaluate(GORUNUM_JS, [37.9, 41.2, 9])
    sur.evaluate(GORUNUM_JS, [37.9, 41.2, 9])
    say(masa, 1, 'masa')
    say(sur, 1, 'Suriye girişi / Syrian sign-in')
    for s_ in (masa, sur):
        ortak.bekle(s_, lambda: s_.locator('.legend-siege').count() > 0, ne='lejantta işaretin anlamı / the legend explains the mark')
    masa.evaluate(SEC_OGE, saha)
    kutu = masa.locator('#inspector .siege-box')
    kutu.wait_for()
    if 'İşgal altında' not in kutu.inner_text() or '4. Suriye Tümeni 42' not in kutu.inner_text():
        raise SenaryoHatasi(f'panelde işgal / occupation in the panel: {kutu.inner_text()!r}')
    kutu.scroll_into_view_if_needed()
    resim(masa, 'isgal-panel')
    masa.evaluate(DURUM_AC, 'TUR')
    serit = masa.locator('.siege-strip[data-part="siege"]')
    serit.wait_for()
    if '1 tesis işgal altında' not in serit.inner_text():
        raise SenaryoHatasi(f'ülke penceresi özeti / country window summary: {serit.inner_text()!r}')
    # pencere ek parcalari inince bir kez yeniden cizilir: "Kim oynuyor?" satiri son cizimin isaretidir
    masa.locator('[data-part="player"]').wait_for()
    serit.scroll_into_view_if_needed()
    resim(masa, 'isgal-ulke')
    masa.keyboard.press('Escape')
    serit.wait_for(state='detached')
    # 4. isaret kapaninca biter, acilinca doner
    masa.locator('#inspector ' + ALAN.format('economy.nearby')).uncheck()
    say(masa, 0, 'işaret kapalı / switch off')
    masa.locator('#inspector ' + ALAN.format('economy.nearby')).check()
    say(masa, 1, 'işaret açık / switch on')
    # 5. birlik gizlenince sayilmaz, masaya oneri; tek dokunus
    o.hazirla('islemler', {'islemler': [{'kind': 'item:update', 'id': b1, 'patch': {'visibility': {'mode': 'admin'}}}]})
    say(masa, 0, 'gizli birlik sayılmaz / hidden unit not counted')
    dugme = masa.locator('#inspector ' + ALAN.format('economy.siege.hand'))
    dugme.wait_for()
    resim(masa, 'isgal-oneri')
    dugme.click()
    say(masa, 1, 'işgal edildi say / counted')
    masa.locator('#inspector ' + ALAN.format('economy.siege.hand')).click()
    say(masa, 0, 'işgal bitti / over')

    # 5b. bolme (EN, acik tema): pencere yeni devletin adini ve payini sorar; yayinda devlet kendi kartiyla dogar
    _, en, _ = o.baglam('masa-en', dil='en', tema='light', boyut=(1366, 860))
    o.giris(en, 'kriz_masasi')
    ortak.bekle(en, lambda: en.evaluate(TABAN_JS) == 'il', ms=15000, ne='EN: il tabanı / il base')
    en.evaluate(GORUNUM_JS, [35, 38, 6])
    en.evaluate("() => { window.zorbyStore.select({ kind: 'country', id: 'SYR' }); import('/js/countries-splitmerge.js').then((m) => { m.splitWithLine({ type: 'LineString', coordinates: [[38.6, 31], [38.6, 38.5]] }); }); }")
    bol = en.locator(S['pencere']).last
    bol.locator(ALAN.format('split.name')).fill('Jazira 42')
    ortak.bekle(en, lambda: 'Jazira 42' in bol.locator('.shr-line').inner_text() and not bol.locator(S['pencere_birincil']).is_disabled(), ms=20000, ne='bölme payı / split share')
    resim(en, 'bol-en')
    if denetim.yatay_tasma(en) > 0:
        raise SenaryoHatasi('bölme penceresi yana taşıyor / the split window overflows')
    bol.locator(ALAN.format('split.name')).press('Enter')
    bol.wait_for(state='detached')
    yeni = ortak.bekle(en, lambda: en.evaluate("() => (window.zorbyStore.raw.items.find((i) => i.title === 'Jazira 42') || {}).id || null"), ms=15000, ne='yeni devlet / new state')
    if en.evaluate(GOV_JS, yeni) is not None or sur.evaluate("(t) => window.zorbyStore.raw.items.some((i) => i.title === t)", 'Jazira 42'):
        raise SenaryoHatasi('yeni devlet yayından önce göründü / the new state showed before publishing')
    en.evaluate("() => import('/js/countries-draft.js').then((m) => m.publishCountry('SYR'))")
    d = ortak.bekle(en, lambda: en.evaluate(GOV_JS, yeni), ms=15000, ne='yeni devletin kartı / card of the new state')
    if d['pop'] + en.evaluate(GOV_JS, 'SYR')['pop'] + en.evaluate(GOV_JS, 'TUR')['pop'] != 107000000:
        raise SenaryoHatasi(f'bölmede nüfus toplamı / population total after the split: {d}')
    # 5c. toprak aktar penceresi: cizilen alanin payi
    en.evaluate("() => { window.zorbyStore.select({ kind: 'country', id: 'TUR' }); import('/js/countries-transfer.js').then((m) => { m.transferWithPolygon({ type: 'Polygon', coordinates: [[[40.5, 37.3], [42.2, 37.3], [42.2, 38.4], [40.5, 38.4], [40.5, 37.3]]] }); }); }")
    tp = en.locator(S['pencere']).last
    ortak.bekle(en, lambda: tp.locator('.shr-line').count() == 1 and '1 facility' in tp.locator('.shr-line').inner_text(), ms=20000, ne='toprak aktar payı / transfer share')
    tp.locator('.shr').scroll_into_view_if_needed()
    resim(en, 'toprak-en')
    tp.locator('.modal-foot .btn').first.click()
    tp.wait_for(state='detached')

    # 5d. SPEC-v46 3: dogan devlet ulke panelini kullanir, "Countries" grubunda durur; silinince topragi ve nufusu Suriye'ye doner
    en.evaluate(SEC_OGE, yeni)
    panel = en.locator('#right-panel')
    ortak.bekle(en, lambda: panel.locator('.insp-head').inner_text().startswith('Jazira 42') and 'Country' in panel.locator('.insp-head').inner_text(), ms=15000, ne='ülke başlığı / country heading')
    if panel.locator('.insp-status').count() or 'Duplicate' in panel.inner_text() or not panel.locator('.gov-card').count():
        raise SenaryoHatasi('devlet paneli ülke paneli değil / the state panel is not the country panel')
    if en.locator(f'.countries-block .item-row[data-id="{yeni}"]').count() != 1:
        raise SenaryoHatasi('devlet "Countries" grubunda değil / the state is not in the "Countries" group')
    resim(en, 'devlet-en')
    panel.locator('.insp-more-btn').click()
    en.locator(S['acilir_satir'], has_text='Delete the country').click()
    onay = en.locator(S['pencere']).last
    ortak.bekle(en, lambda: 'Give its land back: Syria' in onay.inner_text(), ms=20000, ne='silme onayı / delete confirmation')
    resim(en, 'devlet-sil-en')
    onay.locator('.btn.danger').click()
    ortak.bekle(en, lambda: en.evaluate(GOV_JS, yeni) is None and en.evaluate(GOV_JS, 'SYR')['pop'] + en.evaluate(GOV_JS, 'TUR')['pop'] == 107000000, ms=20000, ne='toprak ve nüfus döndü / land and people went back')

    # 5e. SPEC-v48 B2: karti olmayan Lubnan'in butun illeri Suriye'ye; yaptirimi yayinla gecer
    o.hazirla('islemler', {'islemler': [{'kind': 'gov:tie', 'a': 'LBN', 'b': 'IRN', 'type': 'sanction'}]})
    ortak.bekle(masa, lambda: masa.evaluate(BAGLAR_JS) == 'sanction:LBN:IRN', ne='yaptırım masada / the sanction is at the desk')

    def lubnan(sayfa, cumle='yaptırımlar Suriye ülkesinde sürer'):
        sayfa.evaluate("(il) => import('/js/province-transfer-ui.js').then((m) => { m.openProvinceTransfer({ province: il }); })", LUBNAN[0])
        w = sayfa.locator(S['il_aktar_penceresi'])
        w.wait_for()
        w.locator(sec('alici_satiri', taraf='country:SYR')).locator('input').check()
        sayfa.evaluate(ISARETLE_JS, LUBNAN)
        notlar = w.locator('.shr-notes')
        ortak.bekle(sayfa, lambda: notlar.count() and cumle in notlar.inner_text(), ms=20000, ne='yaptırım cümlesi / the sanction sentence')
        if not w.locator(ALAN.format('share.on')).is_checked():
            raise SenaryoHatasi('kutu kapalı geldi / the box starts unticked')
        w.locator('.shr').scroll_into_view_if_needed()
        return w

    p = lubnan(en, 'The sanctions Lebanon imposes and is under go on with Syria.')
    o.ekran(en, '51-yaptirim-en')
    p.locator('.modal-foot .btn').first.click()
    p.wait_for(state='detached')
    p = lubnan(masa)
    resim(masa, 'yaptirim-il-aktar')
    o.ekran(masa, '50-yaptirim')
    ortak.bekle(masa, lambda: not p.locator(S['pencere_birincil']).is_disabled(), ne='Ver açık / Give enabled')
    p.locator(S['pencere_birincil']).click()
    p.wait_for(state='detached', timeout=20000)
    ortak.bekle(masa, lambda: masa.evaluate("() => ((window.zorbyStore.raw.countries.LBN || {}).pending || {}).govInto") == 'SYR', ms=15000, ne='birleşme taslakta / the join is in the draft')
    if masa.evaluate(BAGLAR_JS) != 'sanction:LBN:IRN' or [c for c in ks.cerceve if 'govInto' in c]:
        raise SenaryoHatasi('yaptırım yayından önce oynadı ya da taslak delegeye gitti / moved before publishing')
    masa.evaluate("() => import('/js/countries-draft.js').then((m) => m.publishCountry('SYR'))")
    ortak.bekle(masa, lambda: masa.evaluate(BAGLAR_JS) == 'sanction:LBN:IRN,sanction:SYR:IRN', ms=15000, ne='yaptırım Suriye\'ye geçti / the sanction went over')
    ortak.bekle(sur, lambda: 'sanction:SYR:IRN' in sur.evaluate(BAGLAR_JS), ms=15000, ne='delege yayında gördü / the delegate sees it once published')
    masa.locator('#map').focus()
    masa.keyboard.press('Control+z')
    ortak.bekle(masa, lambda: masa.evaluate(BAGLAR_JS) == 'sanction:LBN:IRN', ms=15000, ne='tek Geri al / one undo')
    masa.keyboard.press('Control+z')
    ortak.bekle(masa, lambda: not masa.evaluate("() => (window.zorbyStore.raw.countries.LBN || {}).pending"), ms=15000, ne='taslak da geri alındı / the draft is undone too')

    # 6. 375 px
    _, tel, _ = o.baglam('telefon', kip='telefon', boyut=(375, 812))
    o.giris(tel, 'kriz_masasi')
    ortak.bekle(tel, lambda: tel.evaluate(TABAN_JS) == 'il', ms=15000, ne='telefon: il tabanı / phone: il base')
    tel.evaluate("(il) => import('/js/province-transfer-ui.js').then((m) => { m.openProvinceTransfer({ province: il }); })", KILIS)
    tp = tel.locator(S['il_aktar_penceresi'])
    tp.wait_for()
    tp.locator(sec('alici_satiri', taraf='country:LBN')).locator('input').check()  # Lubnan'in karti yok: yalniz veren azalir notu
    ortak.bekle(tel, lambda: tp.locator('.shr-line').count() == 1, ms=20000, ne='telefon: pay / phone: share')
    tp.locator('.shr').scroll_into_view_if_needed()
    resim(tel, 'telefon-il-aktar')
    if denetim.yatay_tasma(tel) > 0 or tel.evaluate("() => { const b = document.querySelector('.zm-pt-modal .modal-body'); return b.scrollWidth - b.clientWidth; }") > 0:
        raise SenaryoHatasi('375 px il aktar penceresi yana taşıyor / the transfer window overflows at 375 px')
    tp.locator('.modal-foot .btn').first.click()
    tp.wait_for(state='detached')
    tel.evaluate("() => { document.documentElement.dataset.theme = 'light'; }")
    tp = lubnan(tel)
    o.ekran(tel, '60-tel-yaptirim')
    if denetim.yatay_tasma(tel) > 0 or tel.evaluate("() => { const b = document.querySelector('.zm-pt-modal .modal-body'); return b.scrollWidth - b.clientWidth; }") > 0:
        raise SenaryoHatasi('375 px yaptırım cümlesi yana taşıyor / the sanction sentence overflows at 375 px')
    tp.locator('.modal-foot .btn').first.click()
    _, ten, _ = o.baglam('telefon-en', kip='telefon', dil='en', boyut=(375, 812))
    o.giris(ten, 'kriz_masasi')
    ortak.bekle(ten, lambda: ten.evaluate(TABAN_JS) == 'il', ms=15000, ne='telefon EN: il tabanı / phone EN: il base')
    tp = lubnan(ten, 'The sanctions Lebanon imposes and is under go on with Syria.')
    o.ekran(ten, '61-tel-yaptirim-en')
    if denetim.yatay_tasma(ten) > 0 or ten.evaluate("() => { const b = document.querySelector('.zm-pt-modal .modal-body'); return b.scrollWidth - b.clientWidth; }") > 0:
        raise SenaryoHatasi('375 px İngilizce pencere yana taşıyor / the English window overflows at 375 px')


SENARYO = dict(ad='s42', baslik=('Toprakla ülke durumu ve işgal', 'Country status with territory, occupation'), kos=kos)
