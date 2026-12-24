# Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; duman senaryosu s43: siyaset ve ulkeler arasi baglar (SPEC-v41
# bolum 5). Uc baglam: masa, Turkiye delegasyonu ve 375 px telefonda acik temali Kriz Masasi. Butun rakamlar oyun verisidir. Olcut:
#  - vergi kolu: etkisi basmadan yazar; "Yüksek" karta policy.tax 1 yazar, tek Ctrl+Z Normal'e doner
#  - siyaset sayfasi: destek kaydiricisi hukumet destegini degistirir; hazir gorev dugmesi bos koltuk acar; "Seçim" tek islemde hukumeti,
#    olayi ve siyasi sarsintiyi yazar, tek Ctrl+Z ucunu birden geri alir
#  - "Borç al": alacakli ulke secilir, para iki kasada birden oynar; odeme ve geri al da
#  - taraflar Dusman olunca bildirim bir kez cikar; tek dokunusla karsilikli yaptirim; Dunya listesinde rozet, pencerede kaldirma
#  - +1 ay: coken ulkeden multeci hareketi masaya kisa ozet, ulke ekraninda barindirilan multeci satiri
#  - delegasyon hepsini salt okunur gorur: dugme, kol, kaydirici yok
#  - 375 px: Durum, siyaset, yaptirim ve secim pencereleri ile Dunya listesi tasmaz, dokunma hedefleri en az 44 px
import ortak
from ortak import SenaryoHatasi
from senaryolar.s39_kurborc import BOLUM_AC, telefon_denetimi, kart, duz, yakin, ALAN, PENCERE, SEC_JS, TARIH_JS, TELEFON_JS

SIFRE = 'Duman-42-Deneme'
SIYASET = '#modal-root .modal.pol-modal'
BAG = '#modal-root .modal.gov-tie-modal'
BORC = '#modal-root .modal.gov-loan-modal'
BAGLAR_JS = "() => (window.zorbyStore.view().session.settings.ties || []).map((t) => t.kind + ':' + t.a + ':' + t.b).sort().join()"
DUNYA_JS = "() => { localStorage.setItem('zorby.worldOpen', '1'); localStorage.setItem('zorby.worldTab', 'countries'); window.zorbyStore.emit('viewAs', ''); }"


def ulke(id_, para, gsyih, nufus, istikrar, **ek):
    return {'kind': 'gov:update', 'id': id_, 'patch': {
        'currency': para, 'model': {'on': True}, 'baseIncome': gsyih * 0.02, 'baseExpense': gsyih * 0.019,
        'econ': {'gdp': gsyih, 'gdpGrowth': 4, 'inflation': 8, 'interestRate': 7, 'population': nufus, 'budget': gsyih * 0.05, 'exports': gsyih * 0.2, 'imports': gsyih * 0.22,
                 'laborForce': round(nufus * 0.45), 'unemployed': round(nufus * 0.04), 'debt': gsyih * 0.3, 'tariff': 5},
        'welfare': {'stability': istikrar, 'socialServices': 'moderate', 'education': 'moderate', 'governmentControl': 'moderate', 'portAccess': 'high', 'corruption': 'low'}, **ek}}


def kur(o):
    d = o.hazirla('islemler', {'islemler': [
        {'kind': 'party:create', 'name': 'Türkiye', 'color': '#2563eb', 'account': {'username': 'turkiye42', 'password': SIFRE}, 'faction': {}},
        {'kind': 'party:create', 'name': 'Suriye', 'color': '#16a34a', 'account': {'username': 'suriye42', 'password': SIFRE}, 'faction': {}},
        {'kind': 'session:update', 'patch': {'settings': {'gameDate': '2026-03-01'}}},
        ulke('TUR', 'TRY', 4.8e13, 8.5e7, 'moderate', parties=[
            {'name': 'Mavi Birlik', 'ideology': 'merkez', 'members': '', 'inGov': True, 'support': 41}, {'name': 'Yeşil Yol', 'ideology': '', 'members': '', 'support': 33},
            {'name': 'Eski satır', 'ideology': 'oransız', 'members': 'A. Kaya'}], cabinet=[{'role': 'Başbakan', 'name': 'D. Arslan'}],
            relations=[{'name': 'Suriye', 'code': 'SYR', 'score': 6}]),
        ulke('SYR', 'USD', 2.0e10, 2.2e7, 'moderate'),
        ulke('USA', 'USD', 2.9e13, 3.4e8, 'high'),
        ulke('IRQ', 'USD', 2.6e11, 4.5e7, 'low'),
    ]})
    heyet = d[0]['profile']['id']
    o.hazirla('islemler', {'islemler': [{'kind': 'gov:update', 'id': 'TUR', 'patch': {'delegation': {'profiles': [heyet], 'groups': []}}}]})
    return [x['faction']['id'] for x in d[:2]]


def ac(sayfa, id_='TUR', dokun=False):
    sayfa.evaluate(SEC_JS, id_)
    n = sayfa.locator('#inspector ' + ALAN.format('gov.open'))
    n.tap() if dokun else n.click()
    pen = sayfa.locator(PENCERE)
    pen.wait_for()
    return pen


def kasalar(sayfa):
    return [(kart(sayfa, u) or {}).get('econ', {}).get('budget') for u in ('TUR', 'USA')]


def kos(o):
    o.ek_sifreler.append(SIFRE)
    taraflar = kur(o)
    _, masa, _ = o.baglam('masa', boyut=(1366, 900))
    o.giris(masa, 'kriz_masasi')
    alan = lambda f: masa.locator('#modal-root ' + ALAN.format(f)).first

    # 1. vergi kolu
    pen = ac(masa)
    kol = pen.locator('[data-policy="tax"]')
    kol.wait_for()
    if 'Yüksek:' not in duz(kol.locator('.gov-pol-prev').text_content()) or 'aylık net' not in duz(kol.locator('.gov-pol-prev').text_content()).lower():
        raise SenaryoHatasi(f'vergi kolu etkisini yazmıyor / the tax lever lacks its effect: {kol.locator(".gov-pol-prev").text_content()}')
    kol.scroll_into_view_if_needed()
    o.ekran(masa, '01-durum')
    alan('gov.policy.tax.1').click()
    ortak.bekle(masa, lambda: (kart(masa).get('policy') or {}).get('tax') == 1, ne='vergi Yüksek yazıldı / taxes are High')
    o.ekran(masa, '02-vergi-yuksek')
    alan('gov.why.policy.tax').click()
    masa.locator('#modal-root .gov-why-modal').wait_for()
    o.ekran(masa, '02b-vergi-neden')
    masa.keyboard.press('Escape')
    masa.keyboard.press('Control+z')
    ortak.bekle(masa, lambda: 'policy' not in kart(masa), ne='geri al vergiyi döndürdü / undo restored the taxes')

    # 2. siyaset
    pen.locator(ALAN.format('gov.tab.politics')).first.click()
    toplam = alan('gov.support.total')
    ortak.bekle(masa, lambda: duz(toplam.text_content()) == '%41', ne='hükümet desteği %41 / government support 41%')
    alan('gov.parties.1.inGov').check()
    ortak.bekle(masa, lambda: kart(masa)['parties'][1].get('inGov') is True, ne='ortak hükümete girdi / a partner joined the government')
    ortak.bekle(masa, lambda: duz(toplam.text_content()) == '%74', ne='hükümet desteği %74 / government support 74%')
    if kart(masa)['parties'][2].get('members') != 'A. Kaya':
        raise SenaryoHatasi('eski parti satırı değişti / the old party row changed')
    o.ekran(masa, '03-siyaset')
    pen.locator(ALAN.format('gov.cabinet.role.3')).click()
    ortak.bekle(masa, lambda: any(x['role'] == 'Savunma Bakanı' and not x['name'] for x in kart(masa).get('cabinet') or []), ne='boş koltuk / a vacant seat')
    pen.locator('.pol-seats').scroll_into_view_if_needed()
    o.ekran(masa, '04-kabine')
    once = kart(masa)
    alan('gov.politics.election').press('Enter')  # klavyeyle: WebKit tiklanan dugmeye odak vermez
    sp = masa.locator(SIYASET)
    sp.wait_for()
    sp.locator(ALAN.format('pol.gov.0')).click()
    sp.locator(ALAN.format('pol.support.1')).fill('52')
    ortak.bekle(masa, lambda: '%52' in duz(sp.locator('.pol-form-total').text_content()), ne='yeni hükümetin desteği / support of the new government')
    o.ekran(masa, '05-secim')
    sp.locator(ALAN.format('pol.ok')).click()
    sp.wait_for(state='detached')
    ortak.bekle(masa, lambda: (kart(masa).get('shocks') or {}).get('crisis', {}).get('v') == 20, ne='siyasi sarsıntı başladı / the turmoil started')
    ortak.bekle(masa, lambda: masa.evaluate("() => document.activeElement.dataset.field") == 'gov.politics.election', ne='odak açan düğmede / focus back on the opener')
    k = kart(masa)
    if k['parties'][0].get('inGov') or k['parties'][1].get('support') != 52 or 'Yeşil Yol' not in k['events'][-1]['text']:
        raise SenaryoHatasi(f'seçim karta yazılmadı / the election was not written: {k["parties"]} {k.get("events")}')
    alan('gov.tab.summary').click()
    masa.locator('[data-part="crisis"]').wait_for()
    masa.locator('[data-part="crisis"]').scroll_into_view_if_needed()
    o.ekran(masa, '06-sarsinti')
    masa.keyboard.press('Control+z')
    ortak.bekle(masa, lambda: kart(masa) == once, ne='geri al seçimi bütünüyle aldı / undo removed the whole election')

    # 3. alacakli ulke
    kasa0 = kasalar(masa)
    pen.locator(BOLUM_AC.format('debt')).click()
    alan('gov.loans.take').click()
    bp = masa.locator(BORC)
    bp.wait_for()
    bp.locator(ALAN.format('gov.loan.lender')).select_option('USA')
    ortak.bekle(masa, lambda: 'kasasından' in duz(bp.locator('.gov-loan-preview').text_content()), ne='alacaklının kasası önizlemede / the lender treasury in the preview')
    o.ekran(masa, '07-borc-alacakli')
    bp.locator(ALAN.format('gov.loan.ok')).click()
    ortak.bekle(masa, lambda: len(kart(masa).get('loans') or []) == 1, ne='borç kalemi / the debt item')
    L = kart(masa)['loans'][0]
    kasa1 = kasalar(masa)
    if L.get('lender') != 'USA' or not yakin(kasa0[1] - kasa1[1], L['amount']) or not kasa1[0] > kasa0[0]:
        raise SenaryoHatasi(f'para iki kasada oynamadı / the money did not move in both treasuries: {L} {kasa0} {kasa1}')
    pen.locator('.gov-debt').scroll_into_view_if_needed()
    o.ekran(masa, '08-borc-panosu')
    masa.keyboard.press('Control+z')
    ortak.bekle(masa, lambda: kasalar(masa) == kasa0, ne='geri al iki kasayı döndürdü / undo restored both treasuries')
    masa.keyboard.press('Escape')
    pen.wait_for(state='detached')

    # 4. taraflar dusman: oneri, yaptirim, Dunya listesi
    o.hazirla('islemler', {'islemler': [{'kind': 'faction:relation', 'a': taraflar[0], 'b': taraflar[1], 'relation': 'hostile'}]})
    b = masa.locator('.toast', has_text='artık düşman')
    b.wait_for()
    masa.evaluate(DUNYA_JS)
    masa.locator('#left-tabs [data-tab="updates"]').first.click()
    masa.locator('.wld-asks .tie-ask').wait_for()
    o.ekran(masa, '09-oneri')
    b.locator('.toast-action').click()
    ortak.bekle(masa, lambda: masa.evaluate(BAGLAR_JS) == 'sanction:SYR:TUR,sanction:TUR:SYR', ne='karşılıklı yaptırım / mutual sanctions')
    ortak.bekle(masa, lambda: masa.locator('.wld-asks, .toast:has-text("artık düşman")').count() == 0, ne='öneri ve bildirimi kalktı / the suggestion and its notice are gone')
    masa.locator(ALAN.format('world.tie.trade.USA')).click()
    tp = masa.locator(BAG)
    tp.wait_for()
    tp.locator(ALAN.format('tie.to.TUR')).click()
    ortak.bekle(masa, lambda: '+%' in duz(tp.locator('.gov-loan-preview').text_content()), ne='anlaşmanın etkisi / the effect of the agreement')
    o.ekran(masa, '10-anlasma-penceresi')
    tp.locator(ALAN.format('tie.ok')).click()
    ortak.bekle(masa, lambda: 'trade:TUR:USA' in masa.evaluate(BAGLAR_JS), ne='ticaret anlaşması / the trade agreement')
    masa.locator('.wld-tie').first.wait_for()
    o.ekran(masa, '11-dunya')
    pen = ac(masa)
    pen.locator(BOLUM_AC.format('ties')).click()
    bolum = pen.locator('[data-part="ties"]')
    bolum.scroll_into_view_if_needed()
    o.ekran(masa, '12-baglar')
    bolum.locator(ALAN.format('gov.tie.by.SYR.off')).click()
    ortak.bekle(masa, lambda: 'sanction:TUR:SYR' not in masa.evaluate(BAGLAR_JS), ne='yaptırım kalktı / the sanctions were lifted')
    masa.keyboard.press('Escape')
    pen.wait_for(state='detached')

    # 5. +1 ay: multeci (SPEC-v46 O14: goc acilistaki istikrardan dusunce baslar)
    o.hazirla('islemler', {'islemler': [{'kind': 'gov:update', 'id': 'SYR', 'set': {'welfare.stability': 'none'}}]})
    masa.locator('.zm-gamedate').first.click()
    masa.locator('.zm-gd-step[data-step="month"]').click()
    ortak.bekle(masa, lambda: masa.evaluate(TARIH_JS) == '2026-04-01', ne='oyun tarihi +1 ay / the game date moved one month')
    masa.locator('.toast', has_text='Mülteci hareketi').wait_for()
    o.ekran(masa, '13-multeci-ozeti')
    masa.keyboard.press('Escape')
    pen = ac(masa)
    pen.locator('[data-part="guests"]').wait_for()
    o.ekran(masa, '14-multeci-satiri')
    alan('gov.tab.politics').click()
    alan('gov.politics.fell').click()
    sp.wait_for()
    sp.locator(ALAN.format('pol.gov.1')).click()
    o.ekran(masa, '15-hukumet-dustu')
    sp.locator(ALAN.format('pol.ok')).click()
    sp.wait_for(state='detached')
    masa.keyboard.press('Escape')

    # 6. delegasyon salt okunur
    o.hazirla('islemler', {'islemler': [{'kind': 'gov:update', 'id': 'TUR', 'patch': {'policy': {'tax': 1}}}]})
    _, dost, _ = o.baglam('dost', kip='delege', tema='light')
    o.giris_ham(dost, 'turkiye42', SIFRE)
    dp = ac(dost)
    dp.locator(BOLUM_AC.format('ties')).click()
    for parca in ('crisis', 'guests', 'policy', 'ties'):
        dp.locator(f'[data-part="{parca}"]').wait_for()
    o.ekran(dost, '16-delege-durum')
    dp.locator('[data-part="ties"]').scroll_into_view_if_needed()
    o.ekran(dost, '16b-delege-baglar')
    dp.locator(ALAN.format('gov.tab.politics')).click()
    dp.locator('.pol-gov').wait_for()
    o.ekran(dost, '17-delege-siyaset')
    for yasak in ('input', 'select', '.gov-pol-step', '.gov-tie-x', '[data-field^="gov.tie."]', '[data-field^="gov.politics."]', '.gov-chip'):
        if dp.locator(yasak).count():
            raise SenaryoHatasi(f'delegenin siyaset ekranı düzenlenebilir / the delegate politics screen is editable: {yasak}')
    dost.keyboard.press('Escape')
    dost.evaluate(DUNYA_JS)
    if dost.locator('.wld-acts, .wld-asks').count():
        raise SenaryoHatasi('delegede yaptırım düğmesi var / the delegate has sanction buttons')

    telefon(o)


def telefon(o):
    """7. 375 px dokunmatik, acik tema Kriz Masasi: tasma ve dokunma hedefi denetimi."""
    _, tel, _ = o.baglam('telefon-masa', kip='telefon', tema='light', boyut=(375, 812))
    o.giris(tel, 'kriz_masasi')
    pen = ac(tel, dokun=True)
    telefon_denetimi(tel, PENCERE, 'Durum')
    pen.locator(BOLUM_AC.format('policy')).tap()  # SPEC-v44 3.3: telefonda kapali bolum, etki okla
    pen.locator('[data-policy="tax"] .gov-fx-arrows').first.wait_for()
    telefon_denetimi(tel, PENCERE, 'Vergi ve harcama')
    pen.locator('.gov-policy').scroll_into_view_if_needed()
    o.ekran(tel, '20-telefon-kol')
    pen.locator(BOLUM_AC.format('ties')).tap()
    pen.locator('[data-part="ties"]').scroll_into_view_if_needed()
    o.ekran(tel, '21-telefon-baglar')
    pen.locator(ALAN.format('gov.tie.sanction')).tap()
    tp = tel.locator(BAG)
    tp.wait_for()
    tp.locator(ALAN.format('tie.to.IRQ')).tap()
    telefon_denetimi(tel, BAG, 'yaptırım penceresi')
    o.ekran(tel, '22-telefon-yaptirim')
    tp.locator(ALAN.format('tie.cancel')).tap()
    tp.wait_for(state='detached')
    pen.locator(ALAN.format('gov.tab.politics')).first.tap()
    pen.locator('.pol-gov').wait_for()
    r = tel.evaluate(TELEFON_JS, PENCERE + ' .gov-panel')
    kucuk = [x for x in r['kucuk'] if '.inGov ' not in x]  # kutunun dokunma hedefi 44 px'lik etiketidir
    if r['tasan'] or kucuk:
        raise SenaryoHatasi(f'Siyaset 375 px: {r["tasan"]} {kucuk}')
    o.ekran(tel, '23-telefon-siyaset')
    pen.locator('.pol-seats').scroll_into_view_if_needed()
    o.ekran(tel, '23b-telefon-kabine')
    pen.locator(ALAN.format('gov.politics.election')).tap()
    sp = tel.locator(SIYASET)
    sp.wait_for()
    telefon_denetimi(tel, SIYASET, 'seçim penceresi')
    o.ekran(tel, '24-telefon-secim')
    sp.locator(ALAN.format('pol.cancel')).tap()
    sp.wait_for(state='detached')
    pen.get_by_role('button', name='Kapat').last.tap()
    pen.wait_for(state='detached')
    # Kriz Masasinin telefonunda alt cubuk yok: kur tahtasina gecis cekmeceyi acar, sonra "Ülkeler" sekmesi
    tel.evaluate("() => { window.zorbyStore.select(null); window.zorbyStore.emit('openFx', 'TRY'); }")
    tel.locator(ALAN.format('world.tab.countries')).tap()
    tel.locator('.wld-acts').first.wait_for()
    ortak.kararli(tel, lambda: tel.locator('.wld-section').evaluate('(n) => `${Math.round(n.getBoundingClientRect().left)}`'), ne='çekmece yerleşti / the drawer settled')
    o.ekran(tel, '25-telefon-dunya')
    telefon_denetimi(tel, '.wld-section .wld-grid', 'Dünya listesi')

    # 8. Ingilizce arayuz: ayni ekranlar, Turkce kalinti yok
    _, en, _ = o.baglam('masa-en', dil='en', tema='light', boyut=(1366, 900))
    o.giris(en, 'kriz_masasi')
    pen = ac(en)
    pen.locator('[data-policy="tax"]').wait_for()
    o.ekran(en, '30-en-durum')
    pen.locator(ALAN.format('gov.tab.politics')).first.click()
    pen.locator('.pol-seats').wait_for()
    o.ekran(en, '31-en-siyaset')
    metin = duz(pen.inner_text())
    for kalinti in ('Hükümet desteği', 'Boş koltuk', 'Seçim', 'Savunma Bakanı\n'):
        if kalinti in metin:
            raise SenaryoHatasi(f'İngilizce ekranda Türkçe metin / Turkish text on the English screen: {kalinti}')


SENARYO = dict(ad='s43', baslik=('Siyaset ve ülkeler arası bağlar', 'Politics and ties between countries'), kos=kos)
