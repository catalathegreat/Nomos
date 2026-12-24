# Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; duman senaryosu s56: birlikte silinen ulkeler (SPEC-v47 A1, A2)
#  - Turkiye'den ayrilmis iki ve Irak'tan ayrilmis bir ulke, bir ikonla birlikte secilip silinir: pencere topraklarin nereye donecegini sorar
#    (hazir secim geri doner), tek islem; haritadaki toplam nufus ayni, tek Geri al hepsini getirir
#  - katman silinince "İçerikle birlikte sil" secilirse ayni soru cikar; 375 px'te yana tasmaz
#  - Ctrl+X ve Ctrl+V: ulke topragiyla geri gelir
#  - isgal baslayinca ve bitince masada tek bildirim: il, ulke, tutan
import os

import denetim
import ortak
from ortak import SenaryoHatasi
from secici import S

NUFUS_JS = "() => Object.entries(window.zorbyStore.raw.govs || {}).filter(([k]) => !(window.zorbyStore.raw.countries[k] || {}).hidden).reduce((n, [, g]) => n + ((g.econ && g.econ.population) || 0), 0)"
ULKELER_JS = "() => window.zorbyStore.raw.items.filter((i) => i.kind === 'state').map((i) => i.title).sort()"
YUKLU_JS = "() => import('/js/countries-core.js').then((m) => m.loaded && m.loadedBorderBase())"
GORUNUM_JS = "([lat, lng, z]) => import('/js/map.js').then((m) => { m.getMap().setView([lat, lng], z, { animate: false }); })"
# Ulkeler gercek sinirdan kesilir (bolmenin yaptigi gibi): tek country:batch
KUR_JS = """(katman) => Promise.all([import('/js/countries-core.js'), import('/js/api.js')]).then(async ([c, a]) => {
  const T = window.turf;
  const g = (id) => c.features.get(id).geometry;
  const op2 = (f, x, y) => { const r = T[f](T.featureCollection([T.feature(x), T.feature(y)])); return r.geometry; };
  const kutu = (w, s, e, n) => ({ type: 'Polygon', coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] });
  const pub = { mode: 'public', allowedProfiles: [], allowedGroups: [] };
  const dogu = op2('intersect', g('TUR'), kutu(40, 34, 46, 43));
  const uzak = op2('intersect', dogu, kutu(43, 34, 46, 43));
  const guney = op2('intersect', g('IRQ'), kutu(44, 28, 50, 32));
  const ulke = (title, geometry) => ({ kind: 'item:create', item: { type: 'polygon', kind: 'state', layerId: katman, title, geometry, visibility: pub, style: { color: '#b45309' } } });
  await a.op('country:batch', { title: 'Kurulum', steps: [ulke('Doğu 56', op2('difference', dogu, uzak)), ulke('Uzak 56', uzak), ulke('Güney 56', guney),
    { kind: 'country:update', code: 'TUR', patch: { geometry: op2('difference', g('TUR'), dogu), visibility: pub } },
    { kind: 'country:update', code: 'IRQ', patch: { geometry: op2('difference', g('IRQ'), guney), visibility: pub } }] });
})"""
SEC_JS = "() => window.zorbyStore.selectMany(window.zorbyStore.raw.items.filter((i) => /56$/.test(i.title)).map((i) => i.id))"


def resim(sayfa, ad):
    klasor = os.environ.get('ZORBY_T_RESIM')
    if klasor:
        sayfa.screenshot(path=os.path.join(klasor, f'{ad}.png'))


def iste(kosul, tr, en):
    if not kosul:
        raise SenaryoHatasi(f'{tr} / {en}')


def sinir_ayni(masa, ne):
    """Iki ulkenin kaydinda sinir kalmadi: taban sinirina dondu"""
    ortak.bekle(masa, lambda: masa.evaluate("() => ['TUR', 'IRQ'].every((k) => !(window.zorbyStore.raw.countries[k] || {}).geometry)"), ms=20000, ne=ne)


def katman_sil_ac(sayfa, dokun):
    """Katman satirinin menusunden "Katmanı sil…" """
    satir = sayfa.locator('#left-panel .layer', has_text='Yeni ülkeler 56').locator('.more-btn').first
    if dokun and not satir.is_visible():
        sayfa.locator('#left-toggle').tap()
        satir.wait_for()
    satir.scroll_into_view_if_needed()
    satir.tap() if dokun else satir.click()
    row = sayfa.locator('.menu-pop').last.locator('button', has_text='Delete layer…' if dokun else 'Katmanı sil…')
    row.tap() if dokun else row.click()


def kos(o):
    kat, t, s, tip = o.hazirla('islemler', {'islemler': [
        {'kind': 'layer:create', 'layer': {'name': 'Yeni ülkeler 56', 'visibility': {'mode': 'public'}}},
        {'kind': 'faction:create', 'faction': {'name': 'Kuzey 56'}}, {'kind': 'faction:create', 'faction': {'name': 'Suriye Ordusu 56'}},
        {'kind': 'unitType:create', 'unitType': {'name': 'Piyade 56', 'category': 'infantry'}},
    ]})
    katman = kat['layer']['id']
    a, b = t['faction']['id'], s['faction']['id']
    dolu = ['econ.budget', 'baseIncome', 'baseExpense']
    o.hazirla('islemler', {'islemler': [
        {'kind': 'session:update', 'patch': {'settings': {'gameDate': '2027-01-01'}}},
        {'kind': 'gov:setup', 'list': [{'id': k, 'kind': 'real', 'fill': dolu} for k in ('TUR', 'IRQ', 'SYR')]},
        {'kind': 'faction:update', 'id': a, 'patch': {'country': 'TUR'}}, {'kind': 'faction:update', 'id': b, 'patch': {'country': 'SYR'}},
        {'kind': 'faction:relations', 'set': [{'a': a, 'b': b, 'relation': 'hostile'}]},
        {'kind': 'item:create', 'item': {'type': 'marker', 'layerId': katman, 'title': 'Karakol 56', 'icon': {'key': 'zm:infantry'}, 'geometry': {'type': 'Point', 'coordinates': [41.5, 38.5]}, 'visibility': {'mode': 'public'}}},
    ]})
    _, masa, _ = o.baglam('masa', tema='light', boyut=(1366, 860))
    o.giris(masa, 'kriz_masasi')
    masa.evaluate(GORUNUM_JS, [36.5, 41, 6])
    ortak.bekle(masa, lambda: masa.evaluate(YUKLU_JS) == 'il', ms=20000, ne='sınırlar / borders')
    once = masa.evaluate(NUFUS_JS)
    masa.evaluate(KUR_JS, katman)
    UC = ['Doğu 56', 'Güney 56', 'Uzak 56']
    ortak.bekle(masa, lambda: masa.evaluate(ULKELER_JS) == UC and masa.evaluate(NUFUS_JS) == once, ms=20000, ne='üç ülke kuruldu / three countries')
    resim(masa, '01-kurulu')

    # 1. secimle: soru, hazir secim, tek islem, tek Geri al
    masa.evaluate(SEC_JS)
    masa.locator('#map').focus()
    masa.keyboard.press('Delete')
    p = masa.locator(S['pencere']).last
    ortak.bekle(masa, lambda: p.count() and 'Toprakları geldiği ülkelere dönsün' in p.inner_text(), ms=20000, ne='toprak sorusu / the question on the land')
    metin = p.inner_text()
    iste(all(x in metin for x in ('4 öğe silinsin mi?', 'Doğu 56 → Türkiye', 'Güney 56 → Irak', 'Sahipsiz kalsın')), metin, 'the window')
    iste(p.locator('input[value="back"]').is_checked(), 'hazır seçim geri dönmek', 'give back is the default')
    resim(masa, '02-secimle-sil')
    p.get_by_role('button', name='Sil', exact=True).click()
    ortak.bekle(masa, lambda: masa.evaluate(ULKELER_JS) == [] and 'toprakları geri döndü' in masa.locator(S['bildirim']).inner_text(), ms=20000, ne='silindi / deleted')
    sinir_ayni(masa, 'sınırlar eski hâlinde / the borders are back')
    iste(abs(masa.evaluate(NUFUS_JS) - once) <= 5, f'nüfus {masa.evaluate(NUFUS_JS)} / {once}', 'population total')
    resim(masa, '03-silindi')
    masa.keyboard.press('Control+z')
    ortak.bekle(masa, lambda: masa.evaluate(ULKELER_JS) == UC, ms=20000, ne='tek Geri al / one undo')

    # 2. sahipsiz kalsin: eski davranis
    masa.evaluate(SEC_JS)
    masa.locator('#map').focus()
    masa.keyboard.press('Delete')
    ortak.bekle(masa, lambda: p.count() and 'Sahipsiz kalsın' in p.inner_text(), ms=20000, ne='soru / question')
    p.locator('input[value="none"]').check()
    p.get_by_role('button', name='Sil', exact=True).click()
    ortak.bekle(masa, lambda: masa.evaluate(ULKELER_JS) == [], ms=20000, ne='silindi / deleted')
    iste(masa.evaluate("() => !!window.zorbyStore.raw.countries.TUR.geometry"), 'sınır kesik kalır', 'the border stays cut')
    masa.keyboard.press('Control+z')
    ortak.bekle(masa, lambda: masa.evaluate(ULKELER_JS) == UC, ms=20000, ne='Geri al / undo')

    # 3. Ctrl+X, Ctrl+V: ulkeler topragiyla doner
    masa.evaluate(SEC_JS)
    masa.locator('#map').focus()
    masa.keyboard.press('Control+x')
    ortak.bekle(masa, lambda: p.count() and 'Toprakları geldiği' in p.inner_text(), ms=20000, ne='keserken soru / the question on cut')
    p.get_by_role('button', name='Kes', exact=True).click()
    ortak.bekle(masa, lambda: masa.evaluate(ULKELER_JS) == [], ms=20000, ne='kesildi / cut')
    masa.locator('#map').focus()
    masa.mouse.move(5, 5)
    masa.keyboard.press('Control+v')
    ortak.bekle(masa, lambda: masa.evaluate(ULKELER_JS) == UC and abs(masa.evaluate(NUFUS_JS) - once) <= 5, ms=20000, ne='yapıştırınca ülkeler döndü / pasted back as countries')
    resim(masa, '04-yapistir')
    masa.keyboard.press('Control+z')
    masa.keyboard.press('Control+z')
    ortak.bekle(masa, lambda: masa.evaluate(ULKELER_JS) == UC and masa.evaluate("() => !!window.zorbyStore.raw.countries.TUR.geometry"), ms=20000, ne='iki Geri al / two undos')

    # 4. isgal bildirimi: il, ulke, tutan; bitince de
    tumen = o.hazirla('islemler', {'islemler': [
        {'kind': 'item:create', 'item': {'type': 'marker', 'layerId': katman, 'title': '4. Tümen', 'icon': {'key': 'zm:infantry'}, 'geometry': {'type': 'Point', 'coordinates': [36.3, 36.35]}, 'visibility': {'mode': 'public'}, 'factionId': b, 'forces': [{'typeId': tip['unitType']['id'], 'count': 9000}]}}]})[0]['item']['id']
    ortak.bekle(masa, lambda: 'Hatay işgal altında, tutan Suriye: Türkiye buradan vergi alamıyor' in masa.locator(S['bildirim']).inner_text(), ms=20000, ne='işgal başladı / occupation began')
    resim(masa, '05-isgal')
    o.hazirla('islemler', {'islemler': [{'kind': 'item:delete', 'id': tumen}]})
    ortak.bekle(masa, lambda: 'Hatay (Türkiye): Suriye işgali bitti' in masa.locator(S['bildirim']).inner_text(), ms=20000, ne='işgal bitti / occupation over')

    # 5. telefon, Ingilizce, koyu: katman silme penceresi
    _, tel, _ = o.baglam('telefon', kip='telefon', tema='dark', boyut=(375, 812), dil='en')
    o.giris(tel, 'kriz_masasi')
    ortak.bekle(tel, lambda: tel.evaluate(YUKLU_JS) == 'il', ms=20000, ne='sınırlar / borders')
    for sayfa, ad, birlikte in ((tel, 'Delete together', True), (masa, 'İçerikle birlikte sil', False)):
        katman_sil_ac(sayfa, birlikte)
        w = sayfa.locator(S['pencere']).last
        ortak.bekle(sayfa, lambda: w.count() and ad in w.inner_text(), ms=20000, ne='katman penceresi / layer window')
        iste(not w.locator('.zm-state-opts').is_visible(), 'taşırken toprak sorulmaz', 'no question while moving')
        w.locator('input[value="delete"]').check()
        iste(w.locator('.zm-state-opts').is_visible(), 'silerken sorulur', 'asked on delete')
        resim(sayfa, f'06-katman-{"telefon" if birlikte else "masa"}')
        if birlikte:
            iste(denetim.yatay_tasma(sayfa) <= 0, 'telefonda yana taşıyor', 'overflows on the phone')
            sayfa.keyboard.press('Escape')
    w.get_by_role('button', name='Sil', exact=True).click()
    ortak.bekle(masa, lambda: masa.evaluate(ULKELER_JS) == [] and not masa.evaluate("(id) => window.zorbyStore.raw.layers.some((l) => l.id === id)", katman), ms=20000, ne='katman silindi / layer deleted')
    sinir_ayni(masa, 'katmanla silinince de sınırlar döndü / the borders are back after the layer too')
    iste(abs(masa.evaluate(NUFUS_JS) - once) <= 5, 'nüfus toplamı', 'population total')
    masa.keyboard.press('Control+z')
    ortak.bekle(masa, lambda: masa.evaluate(ULKELER_JS) == UC, ms=20000, ne='katman ve ülkeler tek Geri al ile / one undo brings the layer and the countries')


SENARYO = dict(ad='s56', baslik=('Birlikte silinen ülkelerin toprağı', 'The land of countries deleted together'), kos=kos)
