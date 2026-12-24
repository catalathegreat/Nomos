# Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; duman senaryosu s63: delege ekrani ve bulten kutusu (v49 kol D)
#  - 390 px dokunmatik delege: ilk "Ülkem" basisinda ulke kartin ustunde gorunur; geri tusu pencereyi kapatir, siteden cikarmaz; dugmeyle kapanan
#    pencere gecmiste iz birakmaz; pencere icinden pencere sirayla kapanir; yenilemeden sonra da calisir
#  - gorunurlugu daralan ve yine de gordugu ikon icin haber cikmaz; bultendeki adres baglantidir, isaretleme metin kalir
#  - baglanti kopunca oyun tarihi bandin altinda
#  - 844x390 ve 1024x768 dokunmatik: ust cubuk, katman ve yakinlastirma dugmeleri en az 40 px; yan telefonda iki panel birden acik kalmaz
#  - duzenleme izinli delege: ice aktarma satiri yok, kendi ogesinde kimin gordugu yazar; Ingilizce ekranda anlasmanin tarafi Ingilizce
#  - masa 1366x768: rapor metni kutuya gelince gorunurluk ve yayinla kaydirmadan gorunur; "Ekle" kapali, icine bir sey gelince acik
import ortak
from ortak import SenaryoHatasi
from secici import S, ad, sec

SIFRE = 'Duman-63-Deneme'
ADRES = 'https://example.org/haber/1?a=1&b=2'
METIN = f'Ayrıntı: {ADRES}. <b>kalın</b> <img src=x onerror=alert(1)>'
YENI_ULKE_JS = """() => Promise.all([import('/js/countries.js'), import('/js/map.js')]).then(([C, m]) => { const b = C.countryFocusBounds('TUR'); const map = m.getMap();
  if (!b) return null; const ust = map.getContainer().getBoundingClientRect().top;
  return { y: Math.round(ust + map.latLngToContainerPoint(b.getCenter()).y), kart: Math.round(document.querySelector('#right-panel').getBoundingClientRect().top), ust: Math.round(ust) }; })"""
KUTU_JS = "(sel) => { const e = document.querySelector(sel); if (!e || !e.checkVisibility()) return null; const r = e.getBoundingClientRect(); return [Math.round(r.top), Math.round(r.bottom)]; }"
KUCUK_JS = """() => ({ dar: [...document.querySelectorAll('#topbar .icon-btn, #topbar .lang-opt, #topbar .btn.tb, #left-panel .layer-head > .icon-btn, .leaflet-control-zoom a, #right-panel .insp-close')]
  .filter((e) => e.checkVisibility() && e.getBoundingClientRect().width).map((e) => [e, e.getBoundingClientRect()]).filter(([, r]) => r.width < 39.5 || r.height < 39.5)
  .map(([e, r]) => `${e.className} ${Math.round(r.width)}x${Math.round(r.height)}`) })"""
GECMIS_JS = '() => (history.state && history.state.zmModal) || 0'
MODAL_JS = "(baslik) => { import('/js/ui.js').then((m) => { m.confirmBox(baslik); }); }"


def kapandi(s, n=0, ne='pencere kapandı / the window closed'):
    ortak.bekle(s, lambda: s.locator(S['pencere']).count() == n and s.evaluate(GECMIS_JS) == n, ne=ne)


def menu(s, dokun=False):
    d = s.locator(S['kullanici_dugmesi'])
    d.tap() if dokun else d.click()
    m = s.locator(S['menu'])
    m.wait_for()
    return m


def kur(o):
    tur, suriye, kat = o.hazirla('islemler', {'islemler': [
        {'kind': 'party:create', 'name': 'Türkiye 63', 'color': '#2563eb', 'account': {'username': 'turkiye63', 'password': SIFRE}, 'faction': {}},
        {'kind': 'party:create', 'name': 'Suriye 63', 'color': '#15803d', 'account': {'username': 'suriye63', 'password': SIFRE, 'canEdit': True}, 'faction': {}},
        {'kind': 'layer:create', 'layer': {'name': 'Delege 63', 'visibility': {'mode': 'public'}}},
    ]})
    k = kat['layer']['id']
    out = o.hazirla('islemler', {'islemler': [
        {'kind': 'session:update', 'patch': {'settings': {'gameDate': '2026-03-01'}}},
        {'kind': 'profile:update', 'id': suriye['profile']['id'], 'patch': {'displayNameEn': 'Syria 63', 'canEdit': True}},
        {'kind': 'gov:setup', 'list': [{'id': 'TUR', 'kind': 'real', 'fill': True, 'party': tur['faction']['id']}]},
        {'kind': 'item:create', 'item': {'type': 'marker', 'layerId': k, 'title': 'Karakol 63', 'visibility': {'mode': 'public'}, 'geometry': {'type': 'Point', 'coordinates': [36, 37]}}},
        {'kind': 'bulletin:add', 'text': METIN, 'visibility': {'mode': 'public'}},
        {'kind': 'pact:sign', 'type': 'ceasefire', 'sides': [tur['faction']['id'], suriye['faction']['id']], 'text': '', 'visibility': {'mode': 'public'}},
    ]})
    return {'oge': out[3]['item']['id'], 'tur': tur['profile']['id'], 'sur': suriye['profile']['id']}


def telefon(o, k):
    _, s, _ = o.baglam('telefon', kip='telefon')
    o.giris_ham(s, 'turkiye63', SIFRE, kimim=False)
    p = s.locator(S['pencere'])
    p.wait_for()
    ortak.bekle(s, lambda: 'Türkiye\n' in p.inner_text() + '\n', ne='karşılamada ülke adı / the country name in the welcome window')
    ortak.bekle(s, lambda: s.evaluate(GECMIS_JS) == 1, ne='pencerenin adımı / the step of the window')
    s.go_back()
    kapandi(s, ne='geri tuşu pencereyi kapattı / back closed the window')

    s.locator('.tb-mine-btn').tap()
    s.locator('#modal-root .gov-modal').wait_for()
    s.locator('#modal-root .gov-modal .modal-head .icon-btn').tap()
    kapandi(s, ne='× ile kapanan pencere iz bırakmadı / closing with × left no step')
    yer = ortak.kararli(s, lambda: s.evaluate(YENI_ULKE_JS), ms=8000, ne='duran harita / settled map')
    if not yer['ust'] < yer['y'] < yer['kart']:
        raise SenaryoHatasi(f'ülke kartın arkasında / the country is behind the card: {yer}')
    o.ekran(s, '1-ulkem')

    s.evaluate(MODAL_JS, 'Birinci')
    s.locator(S['pencere']).wait_for()
    s.evaluate(MODAL_JS, 'İkinci')
    ortak.bekle(s, lambda: s.evaluate(GECMIS_JS) == 2, ne='iki pencere iki adım / two windows, two steps')
    s.go_back()
    kapandi(s, 1, 'üstteki pencere kapandı / the upper window closed')
    s.reload()
    ortak.uygulama_hazir(s)
    if s.evaluate(GECMIS_JS) != 1 or s.locator(S['pencere']).count():
        raise SenaryoHatasi('yenilenen sayfada beklenmeyen hal / unexpected state after the reload')
    s.evaluate(MODAL_JS, 'Üçüncü')
    s.locator(S['pencere']).wait_for()
    s.keyboard.press('Escape')
    kapandi(s, ne='yenilemeden kalan adım da kalktı / the step left by the reload is gone too')

    # zaten gordugu ikonun gorunurlugu daraliyor: haber yok
    s.locator(sec('alt_cubuk_dugme', ad='updates')).tap()
    panel = s.locator(S['gelismeler_paneli'])
    panel.locator('.upd-bulletin').first.wait_for()
    once = panel.inner_text()
    o.hazirla('islemler', {'islemler': [
        {'kind': 'item:update', 'id': k['oge'], 'patch': {'visibility': {'mode': 'custom', 'allowedProfiles': [k['tur']]}}},
        {'kind': 'item:update', 'id': k['oge'], 'patch': {'editors': [k['sur']]}},
        {'kind': 'bulletin:add', 'text': 'Sınır işareti 63', 'visibility': {'mode': 'public'}}]})
    ortak.bekle(s, lambda: 'Sınır işareti 63' in panel.inner_text(), ne='sonraki bülten geldi / the later bulletin arrived')
    if 'Karakol 63' in panel.inner_text() and 'Karakol 63' not in once:
        raise SenaryoHatasi('gördüğü ikon için boş haber / empty news for an icon it already sees')
    m = s.locator('.upd-bulletin-text', has_text='Ayrıntı').first
    a = m.locator('a')
    if a.count() != 1 or [a.get_attribute(x) for x in ('href', 'target', 'rel')] != [ADRES, '_blank', 'noopener noreferrer'] or m.inner_text() != METIN or m.locator('img, b').count():
        raise SenaryoHatasi(f'bültendeki adres / the address in the bulletin: {m.inner_html()}')
    o.ekran(s, '2-bulten')
    s.locator(sec('alt_cubuk_dugme', ad='map')).tap()

    s.context.set_offline(True)
    s.locator('#offline-banner:not([hidden])').wait_for()
    bant, tarih = [ortak.kararli(s, lambda: s.evaluate(KUTU_JS, x), ne=x) for x in ('#offline-banner', '.zm-gamedate')]
    if tarih[0] < bant[1] or 'kutulara' in s.locator('#offline-banner').inner_text():
        raise SenaryoHatasi(f'bant {bant}, tarih / date {tarih}')
    o.ekran(s, '3-baglanti-yok')
    s.context.set_offline(False)
    ortak.bekle(s, lambda: s.locator(S['bagli']).count() == 1, ms=20000, ne='yeniden bağlandı / reconnected')


def tablet(o):
    for w, h, dil in ((844, 390, 'tr'), (1024, 768, 'en')):
        _, s, _ = o.baglam(f'dokunmatik{w}', kip='telefon', boyut=(w, h), dil=dil)
        o.giris_ham(s, 'suriye63', SIFRE)
        s.locator(S['oge_satiri']).first.tap()
        s.locator('#right-panel .insp-close').wait_for()
        for adim in ('özellikler açık / properties open', 'sol panel açık / left panel open'):
            kucuk = ortak.kararli(s, lambda: s.evaluate(KUCUK_JS), ne=adim)['dar']
            if kucuk:
                raise SenaryoHatasi(f'{w} px, {adim}: 40 px altında / below 40 px: {kucuk}')
            if 'sol' not in adim and s.evaluate("() => document.body.classList.contains('left-collapsed')"):
                s.locator('#left-toggle').tap()
                ortak.bekle(s, lambda: s.locator('#left-panel').is_visible(), ne='sol panel açıldı / the left panel opened')
        if h < 500 and s.locator('#right-panel').is_visible():
            raise SenaryoHatasi('yan telefonda iki panel birden açık / both panels open on a sideways phone')
        o.ekran(s, f'4-dokunmatik-{w}')


def duzenleyen(o):
    _, s, _ = o.baglam('duzenleyen', dil='en', tema='light', boyut=(1366, 768))
    o.giris_ham(s, 'suriye63', SIFRE)
    if 'KML / GeoJSON' in menu(s).inner_text():
        raise SenaryoHatasi('delegenin menüsünde içe aktarma satırı / an import row in the delegate menu')
    s.keyboard.press('Escape')
    s.evaluate("() => window.zorbyStore.emit('openLeftTab', 'updates')")
    ortak.bekle(s, lambda: s.locator('#panel-updates .pacts-section, #panel-updates [class*=pact]').count() > 0, ne='anlaşmalar bölümü / agreements section')
    bas = s.locator('#panel-updates .hist-toggle', has_text='Agreements')
    if bas.count() and bas.first.get_attribute('aria-expanded') == 'false':
        bas.first.click()
    kart = s.locator('.pact-card').first
    ortak.bekle(s, lambda: 'Syria 63' in kart.inner_text() and 'Suriye' not in kart.inner_text(), ne='tarafın İngilizce adı / the English name of the party')
    s.locator(sec('arac', ad='marker')).click()
    s.locator(S['harita']).click(position={'x': 500, 'y': 400})
    s.locator(S['ikon_secenek']).first.click()
    s.get_by_role('button', name='Select', exact=True).last.click()
    s.locator('#inspector [data-part="who-sees"]').wait_for()
    o.ekran(s, '5-kendi-ogesi')


def masa(o):
    _, s, _ = o.baglam('masa', boyut=(1366, 768))
    o.giris(s, 'kriz_masasi')
    s.locator(S['bulten_metni']).wait_for(state='attached')
    s.evaluate("(m) => window.zorbyStore.emit('bulletin:compose', m)", '\n'.join(f'Satır {i}' for i in range(12)))
    s.locator(S['bulten_gonder']).wait_for()
    ekle = s.locator('#panel-updates details.upd-add')
    alt = s.evaluate(KUTU_JS, '#left-panel')[1]
    for x in ('bulten_gorunurluk', 'bulten_gonder'):
        yer = ortak.kararli(s, lambda: s.evaluate(KUTU_JS, S[x]), ne=x)
        if yer[1] > alt:
            raise SenaryoHatasi(f'{x} ekranın altında / below the fold: {yer}, {alt}')
    if ekle.get_attribute('open') is not None:
        raise SenaryoHatasi('"Ekle" açık geldi / "Add" started open')
    o.ekran(s, '6-bulten-kutusu')
    ekle.locator('summary').click()
    s.locator('.upd-place-centre').click()
    ekle.locator('summary').click()
    s.locator('#panel-updates .upd-composer-row .btn.ghost').first.click()
    ortak.bekle(s, lambda: not s.locator('.upd-place-chip').is_visible(), ne='kutu kapandı / the box closed')


def kos(o):
    k = kur(o)
    telefon(o, k)
    tablet(o)
    duzenleyen(o)
    masa(o)


SENARYO = dict(ad='s63', baslik=('Delege ekranı', 'Delegate screen'), kos=kos)
