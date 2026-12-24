# Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; duman senaryosu s57: ulkeden ulkeye para, bosalan kasanin borca donmesi ve
# dis destek (SPEC-v47 B1-B4). Turkiye (dolu), Polonya (kasasi bos, ic borcu bilinmiyor), Ukrayna (dis destekli), Lubnan (yari dolu eski kart). Olcut:
#  - "Başka ülkeye para ver…": kime, tur, para, tutar; iki kasa once ve sonra; kasa yetmezse ne olacagi; gonderince iki kasa ve iki defter; tek geri al
#  - borc turu: faiz ve vade; alanin Borc bolumunde alacakli Turkiye; kasasi bos verende "iç borca yazılır", kasasi bos alanda "açılır"
#  - dis destek kapanir, satir kalkar, geri alinir
#  - ek borc yuku Borc bolumunde yazar; kasasi bitmis ulkenin istikrari yerindedir
#  - GSYIH silinince yuk ayni kalir, Borc bolumu ve "Neden?" sayfasi gelire gore olculdugunu yazar (SPEC-v48); delege de kendi ulkesinde okur
#  - GSYIH'siz ulke birlesince toplam "oyun hesabı", grev surerken birlesmede toplam gelir yerinde (SPEC-v50); para krizlerinin toplam siniri onizlemede (SPEC-v49)
#  - aylar gecince taban gelir kutusu bugunku tutari gosterir, yazilan tutar Durum ekranindaki gelir olur; GSYIH kadrani "oyun hesabı" der (SPEC-v49)
#  - Turkiye'nin delegesi satiri okur, dugme gormez; rakibin kasasinin gidisi "yaklaşık" der
#  - 375 px: pencere tasmaz, hedefler en az 44 px; Ingilizce pencerede Turkce kalinti yok
import ortak
from ortak import SenaryoHatasi
from senaryolar.s39_kurborc import telefon_denetimi, kart, duz, ALAN, PENCERE, BORC_PENCERE, BOLUM_AC, NEDEN
from senaryolar.s45_ulkekur import ac

SIFRE = 'Duman-57-Deneme'


def metin(yer):
    return duz(yer.inner_text())


def iste(kosul, tr, en):
    if not kosul:
        raise SenaryoHatasi(f'{tr} / {en}')


def kur(o):
    sonuc = o.hazirla('islemler', {'islemler': [
        {'kind': 'party:create', 'name': 'Türkiye', 'color': '#b91c1c', 'account': {'username': 'turkiye57', 'password': SIFRE}, 'faction': {}},
        {'kind': 'session:update', 'patch': {'settings': {'gameDate': '2026-03-01'}}},
        {'kind': 'gov:update', 'id': 'LBN', 'patch': {'currency': 'LBP', 'econ': {'gdp': 1.2e12, 'population': 4000000}, 'welfare': {'stability': 'low'}}},
        {'kind': 'gov:setup', 'list': [{'id': 'TUR', 'kind': 'real', 'fill': True}, {'id': 'POL', 'kind': 'real', 'fill': False}, {'id': 'UKR', 'kind': 'real', 'fill': True}]},
    ]})
    o.hazirla('islemler', {'islemler': [{'kind': 'gov:player', 'id': 'TUR', 'party': sonuc[0]['faction']['id']}]})


def kapat(sayfa, yer):
    sayfa.keyboard.press('Escape')
    yer.wait_for(state='detached')


def para_bolumu(pen):
    pen.locator('[data-part="fold.net"]').wait_for()  # telefonda kapali bolum; moduller gec iner
    ozet = pen.locator(BOLUM_AC.format('net'))
    if ozet.count():
        ozet.tap()


def pencere(sayfa, pen, dokun=False):
    d = pen.locator(ALAN.format('gov.pay'))
    d.wait_for()
    d.scroll_into_view_if_needed()
    d.tap() if dokun else d.click()
    p = sayfa.locator(BORC_PENCERE)
    p.wait_for()
    return p


def kasa(sayfa, ulke):
    return ((kart(sayfa, ulke) or {}).get('econ') or {}).get('budget')


def hibe(o, masa):
    pen = ac(masa, 'TUR')
    p = pencere(masa, pen)
    iste('Öteki ülkeyi seçin' in metin(p) and p.locator(ALAN.format('gov.pay.ok')).is_disabled(), 'ülke seçilmeden gönderilir', 'sends without a country')
    p.locator(ALAN.format('gov.pay.other')).select_option('LBN')
    p.locator(ALAN.format('gov.pay.cur.USD')).click()
    satir = p.locator('.gov-pay-row')
    iste(satir.count() == 2 and '→' in metin(satir.first), metin(p), 'both treasuries')
    o.ekran(masa, '01-hibe')
    once = [kasa(masa, u) for u in ('TUR', 'LBN')]
    p.locator(ALAN.format('gov.pay.ok')).click()
    p.wait_for(state='detached')
    ortak.bekle(masa, lambda: kasa(masa, 'TUR') < once[0] and (kasa(masa, 'LBN') or 0) > (once[1] or 0), ne='iki kasa oynadı / both treasuries moved')
    iste(kart(masa, 'TUR')['ledger'][-1]['loan']['who'] == 'LBN' and kart(masa, 'LBN')['ledger'][-1]['loan']['kind'] == 'got', 'defter', 'ledger rows')
    masa.keyboard.press('Control+z')
    ortak.bekle(masa, lambda: kasa(masa, 'TUR') == once[0] and kasa(masa, 'LBN') == once[1], ne='tek geri al / one undo')
    masa.keyboard.press('Control+Shift+z')
    ortak.bekle(masa, lambda: kasa(masa, 'TUR') < once[0], ne='yinele / redo')
    kapat(masa, pen)


def bos_kasa(o, masa):
    pen = ac(masa, 'POL')
    p = pencere(masa, pen)
    p.locator(ALAN.format('gov.pay.other')).select_option('TUR')
    ortak.bekle(masa, lambda: p.locator('[data-short="debt"]').count(), ne='boş kasa: borca yazılır / empty treasury: added to the debt')
    o.ekran(masa, '02-bos-veren')
    p.locator(ALAN.format('gov.pay.swap')).click()
    p.locator(ALAN.format('gov.pay.mode.loan')).click()
    p.locator(ALAN.format('gov.pay.rate.5')).click()
    p.locator(ALAN.format('gov.pay.due.5')).click()
    ortak.bekle(masa, lambda: p.locator('[data-part="opens"]').count(), ne='boş kasa açılır / the empty treasury opens')
    o.ekran(masa, '03-borc')
    p.locator(ALAN.format('gov.pay.ok')).click()
    p.wait_for(state='detached')
    ortak.bekle(masa, lambda: (kart(masa, 'POL').get('loans') or [{}])[-1].get('lender') == 'TUR', ne='kalem alacaklısıyla / the item with its lender')
    L = kart(masa, 'POL')['loans'][-1]
    iste(L['rate'] == 5 and L['due'].startswith('2031'), str(L), 'rate and due date')
    ozet = pen.locator(BOLUM_AC.format('debt'))
    if ozet.count():
        ozet.click()
    ortak.bekle(masa, lambda: 'Türkiye' in metin(pen.locator('.gov-loans')), ne='alacaklı Türkiye / lender Türkiye')
    o.ekran(masa, '04-alacakli')
    kapat(masa, pen)


def dis_destek(o, masa):
    pen = ac(masa, 'UKR')
    satir = pen.locator('.gov-net-item[data-part="aid"]')
    satir.wait_for()
    iste('Dış destek (oyun değeri)' in metin(satir), metin(satir), 'the support line')
    pen.locator(ALAN.format('gov.aid')).click()
    p = masa.locator(BORC_PENCERE)
    p.wait_for()
    o.ekran(masa, '05-dis-destek')
    p.locator(ALAN.format('gov.aid.0')).click()
    p.wait_for(state='detached')  # yama yanittan once gelebilir: Esc alttaki pencereye gitsin
    satir.wait_for(state='detached')
    ortak.bekle(masa, lambda: 'Dış destek kapalı' in metin(pen.locator('[data-part="aid"]').first), ne='kapalı yazısı / the off text')
    o.ekran(masa, '06-kapali')
    kapat(masa, pen)
    # kasasi biten ulke: acik borca yazilir, istikrar yerinde; yuk Borc bolumunde
    ilk = kart(masa, 'UKR')['welfare']['stability']
    o.hazirla('islemler', {'islemler': [{'kind': 'session:update', 'patch': {'settings': {'gameDate': '2027-09-01'}}}]})
    ortak.bekle(masa, lambda: abs(kasa(masa, 'UKR')) < 1, ne='kasa bitti / the treasury ran out')
    pen = ac(masa, 'UKR')
    iste(kart(masa, 'UKR')['welfare']['stability'] == ilk and 'unpaid' not in kart(masa, 'UKR')['model'], 'istikrar', 'stability')
    iste('Her ay borca eklenen' in metin(pen), metin(pen)[:600], 'the shortfall goes into the debt')
    ozet = pen.locator(BOLUM_AC.format('debt'))
    if ozet.count():
        ozet.click()
    yuk = pen.locator('[data-part="load"]')
    yuk.wait_for()
    yuk.scroll_into_view_if_needed()
    iste('Ek borç yükü' in metin(yuk), metin(yuk), 'the burden line')
    o.ekran(masa, '07-yuk')
    kapat(masa, pen)


def yuk_satiri(sayfa, pen, yazi, dokun=False):
    pen.locator('[data-part="fold.debt"]').wait_for()  # moduller gec iner
    ozet = pen.locator(BOLUM_AC.format('debt'))
    if ozet.count():
        ozet.tap() if dokun else ozet.click()
    yuk = pen.locator('[data-part="load"]')
    ortak.bekle(sayfa, lambda: yuk.count() and yazi in metin(yuk), ne=f'yük satırı: {yazi} / the burden line')
    yuk.scroll_into_view_if_needed()
    return metin(yuk)


def gsyih_yok(o, masa):
    pen = ac(masa, 'UKR')
    once = yuk_satiri(masa, pen, 'GSYİH\'nin')
    gdp = kart(masa, 'UKR')['econ']['gdp']
    o.hazirla('islemler', {'islemler': [{'kind': 'gov:update', 'id': 'UKR', 'set': {'econ.gdp': None}}]})
    sonra = yuk_satiri(masa, pen, 'gelire göre ölçülür')
    iste('gdp' not in kart(masa, 'UKR')['econ'] and 'GSYİH\'nin' not in sonra, sonra, 'no GDP points')
    iste(f"{once.split('nin ')[1].split(' ')[0]} puan" in sonra, f'{once} -> {sonra}', 'the same burden')
    o.ekran(masa, '08-gelire-gore')
    o.hazirla('islemler', {'islemler': [{'kind': 'gov:aid', 'id': 'UKR', 'share': None}]})
    destek = pen.locator('.gov-money-aid')
    ortak.bekle(masa, lambda: 'gelire göre hesaplanır' in metin(destek) and 'GSYİH\'nin' not in metin(destek), ne='dış destek gelire göre / foreign support without GDP')
    o.hazirla('islemler', {'islemler': [{'kind': 'gov:aid', 'id': 'UKR', 'share': 0}]})
    ortak.bekle(masa, lambda: 'Dış destek kapalı' in metin(destek), ne='destek yine kapalı / support off again')
    pen.locator(ALAN.format('gov.why.econ.budget')).first.click()
    nd = masa.locator(NEDEN)
    nd.wait_for()
    iste('ülkenin gelirine göre ölçülür' in metin(nd), metin(nd)[:600], 'the why page says income')
    o.ekran(masa, '09-neden')
    kapat(masa, nd)
    kapat(masa, pen)
    return gdp


# Ekrandaki aylik gelirlerin toplami (TRY; gumrukle): birlesmede yerinde kalir (SPEC-v50)
def gelir(masa, *ulkeler):
    return masa.evaluate("""async (ids) => {
      const [{ econView }, { conv }] = await Promise.all([import('/shared/econ-link.js'), import('/shared/fx.js')]);
      const st = window.zorbyStore.raw; const { fx, gameDate } = st.session.settings;
      return ids.reduce((n, id) => { const { inc, tar } = econView({ ...st.govs[id], id }, { fx, gameDate, state: st }).money.parts; return n + conv(inc + tar, st.govs[id].currency, 'TRY', fx); }, 0);
    }""", list(ulkeler))


def oyun_hesabi(o, masa):
    # SPEC-v49: GSYIH'si girilmemis Lubnan Turkiye'yle birlesir: pencere soyler, kadranda "oyun hesabı"; ust uste para krizinde onizleme siniri yazar
    o.hazirla('islemler', {'islemler': [{'kind': 'gov:update', 'id': 'LBN', 'set': {'econ.gdp': None, 'baseIncome': 2e11}}]})
    o.hazirla('islemler', {'islemler': [{'kind': 'gov:crisis', 'start': [{'kind': 'strike', 'size': 3, 'targets': ['TUR']}]}]})
    ortak.bekle(masa, lambda: 'gdp' not in kart(masa, 'LBN')['econ'] and masa.evaluate("() => (window.zorbyStore.raw.session.settings.crises || []).length") == 1, ne='LBN GSYİH yok, grev sürüyor / no GDP, the strike is on')
    once = gelir(masa, 'TUR', 'LBN')
    masa.evaluate("() => { const s = window.zorbyStore; s.select({ kind: 'country', id: 'TUR' }); s.setTool('merge'); import('/js/countries-splitmerge.js').then((m) => { m.onPick({ kind: 'country', id: 'LBN' }); }); }")
    p = masa.locator('#modal-root .modal:has(.merge-gov)')
    p.wait_for()
    iste('Lübnan için GSYİH girilmemiş' in metin(p) and '"oyun hesabı"' in metin(p), metin(p), 'the merge window says game estimate')
    iste('Süren olayların etkisi Türkiye ülkesinde kendi payı kadar sürer' in metin(p), metin(p), 'the merge window says the event goes on')
    o.ekran(masa, '40-birlestir')
    p.get_by_role('button', name='Birleştir').click()
    p.wait_for(state='detached')
    ortak.bekle(masa, lambda: masa.evaluate("() => { const c = window.zorbyStore.raw.countries; return !!(c.LBN && (c.LBN.hidden || (c.LBN.pending || {}).hidden)); }"), ne='birleşme taslağı / the merge draft')
    if not kart(masa, 'TUR').get('est'):
        o.hazirla('islemler', {'islemler': [{'kind': 'publish:linked', 'entityKind': 'country', 'id': 'TUR', 'visibility': {'mode': 'public', 'allowedProfiles': [], 'allowedGroups': []}}]})
    ortak.bekle(masa, lambda: kart(masa, 'TUR').get('est') == ['econ.gdp'], ne='işaret / the mark')
    sonra = gelir(masa, 'TUR')
    iste(abs(sonra / once - 1) < 1e-5, f'olay sürerken toplam gelir oynadı: {once} {sonra}', 'the total income moved in the merge')
    pen = ac(masa, 'TUR')
    iste('Büyük grev' in metin(pen.locator('[data-part="crises"]').first), 'süren olay yazmıyor', 'the ongoing event is not shown')
    etiket = pen.locator('[data-stat="gdp"] .gov-src')
    etiket.wait_for()
    iste(metin(etiket) == 'oyun hesabı', metin(etiket), 'the dial mark')
    o.ekran(masa, '41-oyun-hesabi')
    kapat(masa, pen)
    for tarih in ('2028-04-01', '2028-11-01'):
        o.hazirla('islemler', {'islemler': [{'kind': 'gov:crisis', 'start': [{'kind': 'currency', 'size': 3, 'targets': ['TUR']}]}, {'kind': 'session:update', 'patch': {'settings': {'gameDate': tarih}}}]})
    masa.evaluate("() => import('/js/crisis-ui.js').then((m) => { m.openCrisisDialog({ owner: 'TUR' }); })")
    p = masa.locator('#modal-root .modal:has(.cr-prev), #modal-root .modal:has([data-field="crisis.kind.currency"])').last
    p.locator(ALAN.format('crisis.kind.currency')).click()
    p.locator(ALAN.format('crisis.size.3')).click()
    ortak.bekle(masa, lambda: 'beşte dördünde durur' in metin(p), ne='kriz sınırı önizlemede / the limit in the preview')
    p.locator('.cr-prev').scroll_into_view_if_needed()
    o.ekran(masa, '42-kriz-siniri')
    kapat(masa, p)


# SPEC-v49 E-1, E-2: bir yil sonra kutu ile Durum ekrani ayni geliri yazar
def bugunku_gelir(o, masa):
    o.hazirla('islemler', {'islemler': [{'kind': 'session:update', 'patch': {'settings': {'gameDate': '2029-12-01'}}}]})
    ortak.bekle(masa, lambda: masa.evaluate("() => window.zorbyStore.raw.session.settings.gameDate") == '2029-12-01', ne='tarih / the date')
    pen = ac(masa, 'POL')
    etiket = pen.locator('[data-stat="gdp"] .gov-src')
    etiket.wait_for()
    iste(metin(etiket) == 'oyun hesabı', metin(etiket), 'the dial mark after the months')
    pen.locator(ALAN.format('gov.tab.econ')).click()
    kutu = pen.locator('[data-row="baseIncome"]')
    kutu.scroll_into_view_if_needed()
    pen.locator(ALAN.format('gov.edit.baseIncome')).click()
    yazi = pen.locator(ALAN.format('gov.baseIncome'))
    yazi.fill('200 mr')
    o.ekran(masa, '43-bugunku-gelir')
    masa.keyboard.press('Enter')
    ortak.bekle(masa, lambda: '200 Mr' in metin(kutu), ne='yazılan tutar / the typed amount')
    iste(kart(masa, 'POL')['baseIncome'] < 1.95e11, 'taban açılış gününün fiyatında değil', 'the base is not stored at opening prices')
    pen.locator(ALAN.format('gov.tab.summary')).click() if pen.locator(ALAN.format('gov.tab.summary')).count() else pen.get_by_role('button', name='Durum').first.click()
    pen.locator('.gov-net').first.wait_for()
    ortak.bekle(masa, lambda: '200 Mr' in metin(pen.locator('.gov-net').first), ne='Durum ekranı aynı geliri yazar / the status screen shows it')
    kapat(masa, pen)
    masa.keyboard.press('Control+z')


def kos(o):
    o.ek_sifreler.append(SIFRE)
    kur(o)
    _, masa, _ = o.baglam('masa', boyut=(1366, 768))
    o.giris(masa, 'kriz_masasi')
    pen = ac(masa, 'TUR')
    pen.locator(ALAN.format('gov.pay')).wait_for()
    pen.locator(ALAN.format('gov.pay')).scroll_into_view_if_needed()
    o.ekran(masa, '00-dugme')
    kapat(masa, pen)
    hibe(o, masa)
    bos_kasa(o, masa)
    dis_destek(o, masa)
    gdp = gsyih_yok(o, masa)
    _, tel, _ = o.baglam('telefon-gelir', kip='telefon', dil='en', tema='dark', boyut=(375, 812))
    o.giris(tel, 'kriz_masasi')
    pen = ac(tel, 'UKR', dokun=True)
    yazi = yuk_satiri(tel, pen, 'measured against income', dokun=True)
    iste('GSYİH' not in yazi and 'puan' not in yazi, yazi, 'Turkish text in English')
    telefon_denetimi(tel, PENCERE, 'Borç bölümü')
    o.ekran(tel, '12-telefon-gelir')
    o.hazirla('islemler', {'islemler': [{'kind': 'gov:update', 'id': 'UKR', 'set': {'econ.gdp': gdp}}]})

    _, d, _ = o.baglam('delege', kip='delege', tema='light', boyut=(1366, 768))
    o.giris_ham(d, 'turkiye57', SIFRE)
    pen = ac(d, 'TUR')
    pen.locator('.gov-dials').wait_for()
    iste(not pen.locator(ALAN.format('gov.pay')).count() and not pen.locator(ALAN.format('gov.aid')).count(), 'delegede düğme', 'a button for the delegate')
    pen.locator(ALAN.format('gov.tab.econ')).click()
    defter = pen.locator('[data-part="ledger"]')
    defter.locator('summary').first.click()
    ortak.bekle(d, lambda: 'Hibe verildi: Lübnan' in metin(defter) and 'Borç verildi: Polonya' in metin(defter), ne='delegenin defteri / the delegate reads both rows')
    defter.scroll_into_view_if_needed()
    o.ekran(d, '10-delege-defter')
    kapat(d, pen)
    pen = ac(d, 'UKR')
    cizgi = pen.locator(ALAN.format('gov.trend.budget'))
    cizgi.wait_for()
    iste('~' in metin(cizgi) and 'yaklaşık' in (cizgi.get_attribute('aria-label') or ''), metin(cizgi), 'the rival trend says about')
    cizgi.click()
    d.locator('#modal-root .gov-trend-modal [data-part="rough"]').wait_for()
    o.ekran(d, '11-rakip-gidis')
    kapat(d, d.locator('#modal-root .gov-trend-modal'))
    kapat(d, pen)

    for ad, dil, tema in (('telefon', 'tr', 'dark'), ('telefon-en', 'en', 'light')):
        _, tel, _ = o.baglam(ad, kip='telefon', dil=dil, tema=tema, boyut=(375, 812))
        o.giris(tel, 'kriz_masasi')
        pen = ac(tel, 'TUR', dokun=True)
        para_bolumu(pen)
        telefon_denetimi(tel, PENCERE, 'Durum ekranı')
        p = pencere(tel, pen, dokun=True)
        p.locator(ALAN.format('gov.pay.other')).select_option('POL')
        p.locator(ALAN.format('gov.pay.mode.loan')).tap()
        telefon_denetimi(tel, BORC_PENCERE, 'Para penceresi')
        o.ekran(tel, f'20-{ad}')
        p.locator(ALAN.format('gov.pay.ok')).scroll_into_view_if_needed()
        o.ekran(tel, f'21-{ad}-alt')
        if dil == 'en':
            yazi = metin(p)
            for kalinti in ('Ülke', 'Kasa', 'borç', 'Veren', 'Alan', 'kasası'):
                iste(kalinti not in yazi, f'İngilizce pencerede Türkçe: {kalinti}', 'Turkish text in the English dialog')
            kapat(tel, p)
            kapat(tel, pen)
            pen = ac(tel, 'UKR', dokun=True)
            para_bolumu(pen)
            pen.locator(ALAN.format('gov.aid')).tap()
            tel.locator(BORC_PENCERE).wait_for()
            telefon_denetimi(tel, BORC_PENCERE, 'Dış destek')
            o.ekran(tel, '22-telefon-destek')

    oyun_hesabi(o, masa)
    bugunku_gelir(o, masa)

    # delege kendi ulkesinde: GSYIH girilmemis, yuk gelire gore
    gelir = kart(masa, 'TUR')['baseIncome']
    o.hazirla('islemler', {'islemler': [
        {'kind': 'gov:update', 'id': 'TUR', 'set': {'econ.gdp': None}},
        {'kind': 'gov:loan', 'id': 'TUR', 'action': 'take', 'loan': {'cur': 'TRY', 'amount': round(gelir * 12), 'rate': 5, 'due': '2035-01-01'}}]})
    pen = ac(d, 'TUR')
    yuk_satiri(d, pen, 'gelire göre ölçülür')
    o.ekran(d, '30-delege-gelir')


SENARYO = dict(ad='s57', baslik=('Ülkeden ülkeye para ve borcun yükü', 'Money between countries and the burden of debt'), kos=kos)
